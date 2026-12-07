import { db } from './db.js';
import {
  computeProducerMonthStatement,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round3,
} from './engine.js';
import {
  importWorkbookToDB,
  parseExcelFile,
  type ParsedWorkbook,
} from './excel-import.js';
import { icon } from './icons.js';
import { reloadSnapshot, setMonth, state } from './state.js';
import type { Client, Collector, LabStatus, MilkSale, Producer, ProducerMonthStatement } from './types.js';

export function esc(s: string | number | undefined | null): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(msg: string, type: 'success' | 'error' | 'info' = 'success'): void {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const icoName = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check';
  el.innerHTML = `${icon(icoName, 15)}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

export function openModal(html: string, size: 'sm' | 'md' | 'lg' = 'md'): {
  overlay: HTMLDivElement;
  close: () => void;
} {
  const root = document.getElementById('modalRoot') || document.body;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal modal-${size}">${html}</div>`;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  root.appendChild(overlay);
  overlay.querySelectorAll('[data-close-modal]').forEach(btn => {
    (btn as HTMLElement).onclick = close;
  });
  return { overlay, close };
}

export function showConfirm(title: string, message: string, confirmLabel = 'Confirmer'): Promise<boolean> {
  return new Promise((resolve) => {
    const { overlay, close } = openModal(`
      <div class="modal-header">
        <span>${esc(title)}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
      </div>
      <div class="modal-body">
        <p style="margin:0;color:var(--text-muted);line-height:1.5">${esc(message)}</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" id="confirmCancel">Annuler</button>
        <button type="button" class="btn btn-danger" id="confirmOk">${esc(confirmLabel)}</button>
      </div>
    `, 'sm');
    (overlay.querySelector('#confirmCancel') as HTMLElement).onclick = () => { close(); resolve(false); };
    (overlay.querySelector('#confirmOk') as HTMLElement).onclick = () => { close(); resolve(true); };
    overlay.addEventListener('click', (e) => { if (e.target === overlay) resolve(false); });
  });
}

export function openPayDebtModal(producerId: number, month = state.month): void {
  const prod = state.snapshot.producers.find(p => p.id === producerId);
  if (!prod) return;
  const st = computeProducerMonthStatement(
    prod,
    month,
    state.snapshot.deliveries,
    state.snapshot.txs,
    state.snapshot.settings
  );

  const suggested = st.effectiveDebt > 0 ? st.effectiveDebt : (st.credit > 0 ? st.credit : 0);
  const defaultDate = state.selectedDate.startsWith(month) ? state.selectedDate : `${month}-15`;

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>💵 Encaisser Paiement Dette — ${esc(prod.name)}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="mini-kpi-row">
        <div class="mini-kpi">
          <span class="mini-kpi-label">Dette reportée (${esc(formatMonthLabel(month))})</span>
          <strong class="text-amber">${fmtTnd(st.carriedDebt)} TND</strong>
        </div>
        <div class="mini-kpi">
          <span class="mini-kpi-label">Déjà payé ce mois</span>
          <strong class="text-emerald">${fmtTnd(st.paymentsAmount)} TND</strong>
        </div>
        <div class="mini-kpi">
          <span class="mini-kpi-label">Dette restante / Crédit</span>
          <strong class="text-rose">${fmtTnd(Math.max(st.effectiveDebt, st.credit))} TND</strong>
        </div>
      </div>

      <div class="form-grid" style="margin-top:14px">
        <div class="field">
          <label>Montant encaissé (TND)</label>
          <input type="number" id="payAmountInput" step="0.001" min="0" value="${suggested > 0 ? suggested.toFixed(3) : ''}" placeholder="0.000" />
          <div class="chip-row" style="margin-top:6px">
            <button type="button" class="chip" data-pay-amt="50">50 TND</button>
            <button type="button" class="chip" data-pay-amt="100">100 TND</button>
            <button type="button" class="chip" data-pay-amt="200">200 TND</button>
            ${st.effectiveDebt > 0 ? `<button type="button" class="chip chip-primary" data-pay-amt="${st.effectiveDebt.toFixed(3)}">Solder Dette (${fmtTnd(st.effectiveDebt)})</button>` : ''}
            ${st.credit > 0 && Math.abs(st.credit - st.effectiveDebt) > 0.01 ? `<button type="button" class="chip chip-rose" data-pay-amt="${st.credit.toFixed(3)}">Solder Crédit (${fmtTnd(st.credit)})</button>` : ''}
          </div>
        </div>
        <div class="field">
          <label>Date du versement</label>
          <input type="date" id="payDateInput" value="${esc(defaultDate)}" />
        </div>
        <div class="field field-full">
          <label>Note (optionnel)</label>
          <input type="text" id="payNoteInput" placeholder="Ex: Paiement espèces au centre" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="paySaveBtn">✅ Valider le Paiement</button>
    </div>
  `, 'md');

  const amtInput = overlay.querySelector('#payAmountInput') as HTMLInputElement;
  overlay.querySelectorAll('[data-pay-amt]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      amtInput.value = (btn as HTMLElement).dataset.payAmt || '';
      amtInput.focus();
    };
  });

  (overlay.querySelector('#paySaveBtn') as HTMLElement).onclick = async () => {
    const amount = round3(parseFloat(amtInput.value || '0'));
    const date = (overlay.querySelector('#payDateInput') as HTMLInputElement).value || defaultDate;
    const note = (overlay.querySelector('#payNoteInput') as HTMLInputElement).value.trim() || 'Paiement dette';
    if (!amount || amount <= 0) {
      showToast('Veuillez saisir un montant valide (> 0).', 'error');
      return;
    }
    await db.txs.add({
      producerId: prod.id!,
      collectorId: prod.collectorId,
      date,
      kind: 'payment',
      amount,
      note,
      createdAt: Date.now(),
    });
    close();
    await reloadSnapshot();
    showToast(`Paiement de ${fmtTnd(amount)} TND enregistré pour ${prod.name}.`);
  };
}

export function openFeedAdvanceModal(
  producerId: number,
  defaultKind: 'feed' | 'advance' | 'debt_adj' = 'feed',
  month = state.month
): void {
  const prod = state.snapshot.producers.find(p => p.id === producerId);
  if (!prod) return;
  const s = state.snapshot.settings;
  const defaultDate = state.selectedDate.startsWith(month) ? state.selectedDate : `${month}-15`;

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>🧾 Opération Compte — ${esc(prod.name)}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="segmented" style="margin-bottom:14px">
        <button type="button" class="seg-btn ${defaultKind === 'feed' ? 'active' : ''}" data-tx-kind="feed">🌾 Aliments 5N / 7N</button>
        <button type="button" class="seg-btn ${defaultKind === 'advance' ? 'active' : ''}" data-tx-kind="advance">💸 Avance (السلفة)</button>
        <button type="button" class="seg-btn ${defaultKind === 'debt_adj' ? 'active' : ''}" data-tx-kind="debt_adj">⚖️ Ajust. Dette</button>
      </div>

      <div id="txFeedFields" style="display:${defaultKind === 'feed' ? 'grid' : 'none'}" class="form-grid">
        <div class="field">
          <label>Sacs 5N (${fmtTnd(s.priceBag5n)} TND/sac)</label>
          <input type="number" id="tx5n" min="0" step="1" value="0" />
        </div>
        <div class="field">
          <label>Sacs 7N (${fmtTnd(s.priceBag7n)} TND/sac)</label>
          <input type="number" id="tx7n" min="0" step="1" value="0" />
        </div>
      </div>

      <div class="form-grid" style="margin-top:10px">
        <div class="field">
          <label id="txAmountLabel">${defaultKind === 'feed' ? 'Montant Aliment (TND)' : defaultKind === 'advance' ? 'Montant Avance (TND)' : 'Ajustement Dette (+/- TND)'}</label>
          <input type="number" id="txAmount" step="0.001" value="0" />
        </div>
        <div class="field">
          <label>Date</label>
          <input type="date" id="txDate" value="${esc(defaultDate)}" />
        </div>
        <div class="field field-full">
          <label>Note / Libellé</label>
          <input type="text" id="txNote" placeholder="Ex: 2 sacs 5N + 1 sac 7N" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="txSaveBtn">✅ Enregistrer</button>
    </div>
  `, 'md');

  let kind: 'feed' | 'advance' | 'debt_adj' = defaultKind;
  const feedBox = overlay.querySelector('#txFeedFields') as HTMLElement;
  const lbl = overlay.querySelector('#txAmountLabel') as HTMLElement;
  const in5 = overlay.querySelector('#tx5n') as HTMLInputElement;
  const in7 = overlay.querySelector('#tx7n') as HTMLInputElement;
  const inAmt = overlay.querySelector('#txAmount') as HTMLInputElement;

  const recalcFeed = () => {
    const b5 = Math.max(0, parseInt(in5.value || '0', 10) || 0);
    const b7 = Math.max(0, parseInt(in7.value || '0', 10) || 0);
    inAmt.value = round3(b5 * s.priceBag5n + b7 * s.priceBag7n).toFixed(3);
  };
  in5.oninput = recalcFeed;
  in7.oninput = recalcFeed;

  overlay.querySelectorAll('[data-tx-kind]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      kind = ((btn as HTMLElement).dataset.txKind as any) || 'feed';
      overlay.querySelectorAll('[data-tx-kind]').forEach(b => b.classList.toggle('active', b === btn));
      feedBox.style.display = kind === 'feed' ? 'grid' : 'none';
      lbl.textContent =
        kind === 'feed' ? 'Montant Aliment (TND)' :
        kind === 'advance' ? 'Montant Avance (TND)' :
        'Ajustement Dette (+/- TND)';
      if (kind !== 'feed') inAmt.value = '';
      else recalcFeed();
    };
  });

  (overlay.querySelector('#txSaveBtn') as HTMLElement).onclick = async () => {
    const date = (overlay.querySelector('#txDate') as HTMLInputElement).value || defaultDate;
    const note = (overlay.querySelector('#txNote') as HTMLInputElement).value.trim();
    const amount = round3(parseFloat(inAmt.value || '0'));

    if (kind === 'feed') {
      const bags5n = Math.max(0, parseInt(in5.value || '0', 10) || 0);
      const bags7n = Math.max(0, parseInt(in7.value || '0', 10) || 0);
      const finalAmt = amount > 0 ? amount : round3(bags5n * s.priceBag5n + bags7n * s.priceBag7n);
      if (bags5n === 0 && bags7n === 0 && finalAmt <= 0) {
        showToast('Saisissez au moins un sac ou un montant.', 'error');
        return;
      }
      await db.txs.add({
        producerId: prod.id!,
        collectorId: prod.collectorId,
        date,
        kind: 'feed',
        bags5n,
        bags7n,
        amount: finalAmt,
        note: note || `${bags5n ? `${bags5n}×5N` : ''}${bags5n && bags7n ? ' + ' : ''}${bags7n ? `${bags7n}×7N` : ''}`,
        createdAt: Date.now(),
      });
    } else if (kind === 'advance') {
      if (amount <= 0) {
        showToast('Saisissez un montant d\'avance > 0.', 'error');
        return;
      }
      await db.txs.add({
        producerId: prod.id!,
        collectorId: prod.collectorId,
        date,
        kind: 'advance',
        amount,
        note: note || 'Avance',
        createdAt: Date.now(),
      });
    } else {
      if (!amount) {
        showToast('Saisissez un ajustement non nul.', 'error');
        return;
      }
      await db.txs.add({
        producerId: prod.id!,
        collectorId: prod.collectorId,
        date,
        kind: 'debt_adj',
        amount,
        note: note || 'Ajustement dette',
        createdAt: Date.now(),
      });
    }
    close();
    await reloadSnapshot();
    showToast(`Opération enregistrée pour ${prod.name}.`);
  };
}

export function openProducerFormModal(existing?: Producer, defaultCollectorId?: number | null): void {
  const cols = state.snapshot.collectors;
  const selCol = existing ? existing.collectorId : (defaultCollectorId ?? (cols[0]?.id ?? null));

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${existing ? '✏️ Modifier Producteur' : '➕ Nouveau Producteur'}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="form-grid">
        <div class="field">
          <label>Code / الرمز</label>
          <input type="text" id="prodCode" value="${esc(existing?.code || '')}" placeholder="Ex: 230" />
        </div>
        <div class="field">
          <label>Nom & Prénom *</label>
          <input type="text" id="prodName" value="${esc(existing?.name || '')}" placeholder="Ex: فوزي بن احمد" />
        </div>
        <div class="field">
          <label>Collecteur assigné</label>
          <select id="prodCollector">
            <option value="">— Producteur Direct (sans collecteur) —</option>
            ${cols.map(c => `<option value="${c.id}" ${c.id === selCol ? 'selected' : ''}>${esc(c.name)}${c.zone ? ` (${esc(c.zone)})` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Téléphone</label>
          <input type="text" id="prodPhone" value="${esc(existing?.phone || '')}" placeholder="Ex: 98 000 000" />
        </div>
        <div class="field">
          <label>Dette initiale (TND)</label>
          <input type="number" id="prodInitDebt" step="0.001" min="0" value="${existing?.initialDebt ?? 0}" />
        </div>
        <div class="field">
          <label>Adresse / Localité</label>
          <input type="text" id="prodAddr" value="${esc(existing?.address || '')}" placeholder="Ex: Secteur Nord" />
        </div>
        <div class="field field-full">
          <label>Notes</label>
          <input type="text" id="prodNotes" value="${esc(existing?.notes || '')}" placeholder="Remarques..." />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="prodSaveBtn">💾 Enregistrer</button>
    </div>
  `, 'md');

  (overlay.querySelector('#prodSaveBtn') as HTMLElement).onclick = async () => {
    const name = (overlay.querySelector('#prodName') as HTMLInputElement).value.trim();
    if (!name) {
      showToast('Le nom du producteur est obligatoire.', 'error');
      return;
    }
    const code = (overlay.querySelector('#prodCode') as HTMLInputElement).value.trim();
    const colVal = (overlay.querySelector('#prodCollector') as HTMLSelectElement).value;
    const collectorId = colVal ? parseInt(colVal, 10) : null;
    const phone = (overlay.querySelector('#prodPhone') as HTMLInputElement).value.trim();
    const address = (overlay.querySelector('#prodAddr') as HTMLInputElement).value.trim();
    const initialDebt = Math.max(0, round3(parseFloat((overlay.querySelector('#prodInitDebt') as HTMLInputElement).value || '0')));
    const notes = (overlay.querySelector('#prodNotes') as HTMLInputElement).value.trim();

    if (existing?.id) {
      await db.producers.put({
        ...existing,
        code,
        name,
        collectorId,
        phone,
        address,
        initialDebt,
        notes,
      });
      showToast(`Producteur ${name} mis à jour.`);
    } else {
      await db.producers.add({
        code,
        name,
        collectorId,
        phone,
        address,
        initialDebt,
        notes,
        active: true,
        createdAt: Date.now(),
      });
      showToast(`Producteur ${name} ajouté.`);
    }
    close();
    await reloadSnapshot();
  };
}

export function openCollectorFormModal(existing?: Collector): void {
  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${existing ? '✏️ Modifier Collecteur' : '🚚 Nouveau Collecteur'}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="form-grid">
        <div class="field">
          <label>Nom du Collecteur *</label>
          <input type="text" id="colName" value="${esc(existing?.name || '')}" placeholder="Ex: Walid" />
        </div>
        <div class="field">
          <label>Téléphone</label>
          <input type="text" id="colPhone" value="${esc(existing?.phone || '')}" placeholder="Ex: 98 410 220" />
        </div>
        <div class="field">
          <label>Matricule Camion</label>
          <input type="text" id="colPlate" value="${esc(existing?.truckPlate || '')}" placeholder="Ex: 185-TN-4412" />
        </div>
        <div class="field">
          <label>Zone / Tournée</label>
          <input type="text" id="colZone" value="${esc(existing?.zone || '')}" placeholder="Ex: Secteur Nord" />
        </div>
        <div class="field field-full">
          <label>Notes</label>
          <input type="text" id="colNotes" value="${esc(existing?.notes || '')}" placeholder="Horaires, capacité citerne..." />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="colSaveBtn">💾 Enregistrer</button>
    </div>
  `, 'md');

  (overlay.querySelector('#colSaveBtn') as HTMLElement).onclick = async () => {
    const name = (overlay.querySelector('#colName') as HTMLInputElement).value.trim();
    if (!name) {
      showToast('Le nom du collecteur est obligatoire.', 'error');
      return;
    }
    const phone = (overlay.querySelector('#colPhone') as HTMLInputElement).value.trim();
    const truckPlate = (overlay.querySelector('#colPlate') as HTMLInputElement).value.trim();
    const zone = (overlay.querySelector('#colZone') as HTMLInputElement).value.trim();
    const notes = (overlay.querySelector('#colNotes') as HTMLInputElement).value.trim();

    if (existing?.id) {
      await db.collectors.put({ ...existing, name, phone, truckPlate, zone, notes });
      showToast(`Collecteur ${name} mis à jour.`);
    } else {
      await db.collectors.add({ name, phone, truckPlate, zone, notes, active: true, createdAt: Date.now() });
      showToast(`Collecteur ${name} créé.`);
    }
    close();
    await reloadSnapshot();
  };
}

export function openImportExcelModal(): void {
  let parsed: ParsedWorkbook | null = null;

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>📥 Importer un Fichier Excel (.xlsx / .xls / .csv)</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <p style="margin:0 0 12px;color:var(--text-muted);font-size:13px">
        Importez directement votre classeur mensuel (ex: <strong>Novembre 2026-.xlsx</strong>).
        Chaque onglet collecteur, ses producteurs, saisies Matin/Soir, 5N/7N, Avances, Dettes et Crédits sont détectés automatiquement et reportés au mois suivant.
      </p>
      <div class="upload-zone" id="excelDropZone">
        <input type="file" id="excelFileInput" accept=".xlsx,.xls,.csv" />
        <div style="font-size:26px">📊</div>
        <div style="font-weight:600;margin-top:4px">Cliquez pour choisir un fichier Excel (.xlsx, .xls, .csv)</div>
        <div style="font-size:12px;color:var(--text-muted)">Traitement 100% hors-ligne sur votre ordinateur</div>
      </div>

      <div id="excelPreviewArea" style="display:none;margin-top:14px">
        <div class="form-grid" style="margin-bottom:12px">
          <div class="field">
            <label>Mois cible</label>
            <input type="month" id="excelTargetMonth" value="${esc(state.month)}" />
          </div>
          <div class="field" style="justify-content:flex-end">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:18px">
              <input type="checkbox" id="excelApplyPrice" checked />
              <span id="excelPriceLabel">Appliquer le prix détecté</span>
            </label>
          </div>
        </div>
        <div class="table-wrap" style="max-height:260px">
          <table class="data-table">
            <thead>
              <tr>
                <th><input type="checkbox" id="excelCheckAll" checked /></th>
                <th>Collecteur (Onglet)</th>
                <th class="num">Producteurs</th>
                <th class="num">Litres</th>
                <th class="num">Saisies M/S</th>
                <th class="num">Dettes</th>
                <th class="num">Crédits</th>
              </tr>
            </thead>
            <tbody id="excelSheetsTbody"></tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="excelConfirmBtn" disabled>📥 Importer dans Horizon Lait</button>
    </div>
  `, 'lg');

  const fileInput = overlay.querySelector('#excelFileInput') as HTMLInputElement;
  const previewArea = overlay.querySelector('#excelPreviewArea') as HTMLElement;
  const tbody = overlay.querySelector('#excelSheetsTbody') as HTMLElement;
  const monthInput = overlay.querySelector('#excelTargetMonth') as HTMLInputElement;
  const priceCheck = overlay.querySelector('#excelApplyPrice') as HTMLInputElement;
  const priceLabel = overlay.querySelector('#excelPriceLabel') as HTMLElement;
  const confirmBtn = overlay.querySelector('#excelConfirmBtn') as HTMLButtonElement;
  const checkAll = overlay.querySelector('#excelCheckAll') as HTMLInputElement;

  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      parsed = await parseExcelFile(file.name, buf);
      if (!parsed.sheets.length) {
        showToast('Aucune feuille collecteur reconnue dans ce fichier.', 'error');
        return;
      }
      if (parsed.detectedMonth) monthInput.value = parsed.detectedMonth;
      if (parsed.detectedPricePerLiter) {
        priceLabel.textContent = `Appliquer le prix détecté (${parsed.detectedPricePerLiter.toFixed(3)} TND/L)`;
        priceCheck.checked = true;
      } else {
        priceLabel.textContent = `Conserver le tarif actuel (${state.snapshot.settings.pricePerLiter.toFixed(3)} TND/L)`;
        priceCheck.checked = false;
      }

      tbody.innerHTML = parsed.sheets.map((sh, idx) => `
        <tr>
          <td><input type="checkbox" class="excel-sheet-cb" data-idx="${idx}" checked /></td>
          <td><strong>${esc(sh.collectorName)}</strong></td>
          <td class="num">${sh.rows.length}</td>
          <td class="num">${fmtL(sh.totalLiters)} L</td>
          <td class="num">${sh.dailyEntryCount > 0 ? `<span class="badge badge-emerald">${sh.dailyEntryCount}</span>` : '<span class="muted">Mensuel</span>'}</td>
          <td class="num text-amber">${fmtTnd(sh.totalDette)}</td>
          <td class="num text-rose">${fmtTnd(sh.totalCredit)}</td>
        </tr>
      `).join('');

      previewArea.style.display = 'block';
      confirmBtn.disabled = false;
    } catch (err: any) {
      showToast(`Erreur lecture fichier : ${err?.message || err}`, 'error');
    }
  };

  checkAll.onchange = () => {
    overlay.querySelectorAll('.excel-sheet-cb').forEach(cb => {
      (cb as HTMLInputElement).checked = checkAll.checked;
    });
  };

  confirmBtn.onclick = async () => {
    if (!parsed) return;
    const selectedSheets = parsed.sheets.filter((_s, idx) => {
      const cb = overlay.querySelector(`.excel-sheet-cb[data-idx="${idx}"]`) as HTMLInputElement | null;
      return cb?.checked;
    });
    if (!selectedSheets.length) {
      showToast('Sélectionnez au moins un onglet à importer.', 'error');
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.textContent = '⏳ Importation...';
    const targetMonth = monthInput.value || state.month;
    const res = await importWorkbookToDB({
      sheets: selectedSheets,
      targetMonth,
      applyDetectedPrice: priceCheck.checked,
      detectedPricePerLiter: parsed.detectedPricePerLiter,
    });
    close();
    await reloadSnapshot(false);
    setMonth(res.targetMonth);
    showToast(
      `Import réussi : ${res.collectorsCreated + res.collectorsMatched} collecteur(s), ${res.producersCreated + res.producersMatched} producteur(s), ${res.deliveriesImported} livraison(s).`
    );
  };
}

export function openClientFormModal(existing?: Client): void {
  const s = state.snapshot.settings;
  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${existing ? '✏️ Modifier Client (Laiterie)' : '🏭 Nouveau Client (Société / Laiterie)'}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="form-grid">
        <div class="field field-full">
          <label>Nom de la Société / Laiterie *</label>
          <input type="text" id="clName" value="${esc(existing?.name || '')}" placeholder="Ex: Centrale Laitière du Nord" />
        </div>
        <div class="field">
          <label>Sigle / Abréviation</label>
          <input type="text" id="clShort" value="${esc(existing?.shortCode || '')}" placeholder="Ex: CLN" />
        </div>
        <div class="field">
          <label>Notre Code Fournisseur (Code Frn)</label>
          <input type="text" id="clSupCode" value="${esc(existing?.supplierCode || s.supplierCode || '')}" placeholder="Ex: 5005774" />
        </div>
        <div class="field">
          <label>Prix de vente négocié (TND/L)</label>
          <input type="number" id="clPrice" step="0.005" min="0" value="${existing?.defaultPricePerLiter ?? s.sellPricePerLiter}" />
        </div>
        <div class="field">
          <label>Téléphone</label>
          <input type="text" id="clPhone" value="${esc(existing?.phone || '')}" placeholder="Ex: 71 380 120" />
        </div>
        <div class="field">
          <label>Contact / Service</label>
          <input type="text" id="clContact" value="${esc(existing?.contactPerson || '')}" placeholder="Ex: Service Réception Lait Cru" />
        </div>
        <div class="field">
          <label>Adresse / Usine</label>
          <input type="text" id="clAddr" value="${esc(existing?.address || '')}" placeholder="Ex: Bousalem, Nord Tunisie" />
        </div>
        <div class="field field-full">
          <label>Notes (conditions de paiement, contrat...)</label>
          <input type="text" id="clNotes" value="${esc(existing?.notes || '')}" placeholder="Ex: Virement fin de quinzaine" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="clSaveBtn">💾 Enregistrer Client</button>
    </div>
  `, 'md');

  (overlay.querySelector('#clSaveBtn') as HTMLElement).onclick = async () => {
    const name = (overlay.querySelector('#clName') as HTMLInputElement).value.trim();
    if (!name) { showToast('Le nom du client est obligatoire.', 'error'); return; }
    const payload = {
      name,
      shortCode: (overlay.querySelector('#clShort') as HTMLInputElement).value.trim(),
      supplierCode: (overlay.querySelector('#clSupCode') as HTMLInputElement).value.trim(),
      defaultPricePerLiter: parseFloat((overlay.querySelector('#clPrice') as HTMLInputElement).value) || s.sellPricePerLiter,
      phone: (overlay.querySelector('#clPhone') as HTMLInputElement).value.trim(),
      contactPerson: (overlay.querySelector('#clContact') as HTMLInputElement).value.trim(),
      address: (overlay.querySelector('#clAddr') as HTMLInputElement).value.trim(),
      notes: (overlay.querySelector('#clNotes') as HTMLInputElement).value.trim(),
      active: existing ? existing.active : true,
      createdAt: existing ? existing.createdAt : Date.now(),
    };
    if (existing?.id) {
      await db.clients.put({ ...existing, ...payload });
      showToast(`Client ${name} mis à jour.`);
    } else {
      await db.clients.add(payload);
      showToast(`Client ${name} créé.`);
    }
    close();
    await reloadSnapshot();
  };
}

export function openClientPaymentModal(clientId: number, suggestedBalance = 0): void {
  const client = state.snapshot.clients.find(c => c.id === clientId);
  if (!client) return;
  const defaultDate = state.selectedDate.startsWith(state.month) ? state.selectedDate : `${state.month}-15`;

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>💰 Encaisser Paiement Client — ${esc(client.name)}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="form-grid">
        <div class="field">
          <label>Montant reçu (TND) *</label>
          <input type="number" id="cpAmount" step="0.001" min="0" value="${suggestedBalance > 0 ? suggestedBalance.toFixed(3) : ''}" placeholder="0.000" />
          ${suggestedBalance > 0 ? `
            <div class="chip-row" style="margin-top:6px">
              <button type="button" class="chip chip-primary" id="cpFullChip">Solder tout (${fmtTnd(suggestedBalance)} TND)</button>
            </div>` : ''}
        </div>
        <div class="field">
          <label>Date d'encaissement</label>
          <input type="date" id="cpDate" value="${esc(defaultDate)}" />
        </div>
        <div class="field">
          <label>Mode de règlement</label>
          <select id="cpMethod">
            <option value="virement">🏦 Virement bancaire</option>
            <option value="cheque">📝 Chèque</option>
            <option value="especes">💵 Espèces</option>
            <option value="autre">Autre</option>
          </select>
        </div>
        <div class="field">
          <label>Référence (N° chèque / virement)</label>
          <input type="text" id="cpRef" placeholder="Ex: VIR-CLN-8820" />
        </div>
        <div class="field field-full">
          <label>Note</label>
          <input type="text" id="cpNote" placeholder="Ex: Règlement quinzaine 1" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-success" id="cpSaveBtn">✅ Valider l'Encaissement</button>
    </div>
  `, 'md');

  const amtInp = overlay.querySelector('#cpAmount') as HTMLInputElement;
  const fullChip = overlay.querySelector('#cpFullChip') as HTMLElement | null;
  if (fullChip) fullChip.onclick = () => { amtInp.value = suggestedBalance.toFixed(3); };

  (overlay.querySelector('#cpSaveBtn') as HTMLElement).onclick = async () => {
    const amount = round3(parseFloat(amtInp.value || '0'));
    if (!amount || amount <= 0) { showToast('Saisissez un montant valide (> 0).', 'error'); return; }
    await db.clientPayments.add({
      clientId,
      date: (overlay.querySelector('#cpDate') as HTMLInputElement).value || defaultDate,
      amount,
      method: ((overlay.querySelector('#cpMethod') as HTMLSelectElement).value as any) || 'virement',
      reference: (overlay.querySelector('#cpRef') as HTMLInputElement).value.trim(),
      note: (overlay.querySelector('#cpNote') as HTMLInputElement).value.trim(),
      createdAt: Date.now(),
    });
    close();
    await reloadSnapshot();
    showToast(`Encaissement de ${fmtTnd(amount)} TND enregistré pour ${client.name}.`);
  };
}

export function openBonReceptionModal(opts?: { existing?: MilkSale; defaultClientId?: number | null }): void {
  const existing = opts?.existing;
  const clients = state.snapshot.clients;
  const s = state.snapshot.settings;
  const initClientId = existing?.clientId ?? opts?.defaultClientId ?? (clients[0]?.id ?? null);
  const initClient = clients.find(c => c.id === initClientId) || null;
  const defaultDate = existing?.date || (state.selectedDate.startsWith(state.month) ? state.selectedDate : `${state.month}-01`);

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>🧾 ${existing ? `Modifier Bon de Réception #${esc(existing.bonNumber || existing.id)}` : 'Nouveau Bon de Réception Lait Frais'}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
    </div>
    <div class="modal-body">
      <div class="form-section-title">1. Client, Identification & Dépotage</div>
      <div class="form-grid">
        <div class="field">
          <label>Client / Laiterie *</label>
          <select id="brClientSelect">
            ${clients.map(c => `<option value="${c.id}" ${c.id === initClientId ? 'selected' : ''}>${esc(c.name)}${c.shortCode ? ` (${esc(c.shortCode)})` : ''}</option>`).join('')}
            <option value="__custom" ${!initClient ? 'selected' : ''}>— Saisie libre —</option>
          </select>
        </div>
        <div class="field" id="brCustomBuyerWrap" style="display:${!initClient ? 'flex' : 'none'}">
          <label>Nom du Client *</label>
          <input type="text" id="brCustomBuyer" value="${esc(existing?.buyerName || '')}" placeholder="Ex: Centrale Laitière du Nord" />
        </div>
        <div class="field">
          <label>N° Bon & N° OL</label>
          <div style="display:flex;gap:6px">
            <input type="text" id="brBonNum" value="${esc(existing?.bonNumber || '')}" placeholder="N° (ex: 2)" style="width:90px" />
            <input type="text" id="brOlNum" value="${esc(existing?.olNumber || '')}" placeholder="N° OL (ex: 26008507)" style="flex:1" />
          </div>
        </div>
        <div class="field">
          <label>Date Récept. *</label>
          <input type="date" id="brDate" value="${esc(defaultDate)}" />
        </div>
        <div class="field">
          <label>Date & Heure Émission (Date le)</label>
          <div style="display:flex;gap:6px">
            <input type="date" id="brIssueDate" value="${esc(existing?.issueDate || defaultDate)}" style="flex:1" />
            <input type="time" id="brIssueTime" step="1" value="${esc(existing?.issueTime || '')}" style="width:110px" />
          </div>
        </div>
        <div class="field">
          <label>Heure Début / Fin Dépotage</label>
          <div style="display:flex;gap:6px">
            <input type="time" id="brStart" value="${esc(existing?.unloadStartTime || '')}" style="flex:1" />
            <input type="time" id="brEnd" value="${esc(existing?.unloadEndTime || '')}" style="flex:1" />
          </div>
        </div>
        <div class="field">
          <label>Code Frn & Nom Fournisseur</label>
          <div style="display:flex;gap:6px">
            <input type="text" id="brSupCode" value="${esc(existing?.supplierCode || initClient?.supplierCode || s.supplierCode || '')}" placeholder="Code Frn" style="width:105px" />
            <input type="text" id="brSupName" value="${esc(existing?.supplierName || s.centerName)}" placeholder="Fournisseur" style="flex:1" />
          </div>
        </div>
        <div class="field">
          <label>Transporteur & Matricule</label>
          <div style="display:flex;gap:6px">
            <input type="text" id="brTransporter" value="${esc(existing?.transporterName || s.centerName)}" placeholder="Nom Transporteur" style="flex:1" />
            <input type="text" id="brPlate" value="${esc(existing?.truckPlate || '')}" placeholder="Matricule" style="width:115px" />
          </div>
        </div>
      </div>

      <div class="form-section-title" style="margin-top:14px">2. Quantités & Facturation</div>
      <div class="form-grid">
        <div class="field">
          <label>Qté Acceptée / CLN (L) *</label>
          <input type="number" id="brLiters" step="1" min="0" value="${existing?.liters ?? ''}" placeholder="Ex: 15017" />
        </div>
        <div class="field">
          <label>Qté Rejetée (L)</label>
          <input type="number" id="brRejected" step="1" min="0" value="${existing?.rejectedLiters ?? 0}" placeholder="0" />
        </div>
        <div class="field">
          <label>Prix Vente (TND/L) & TANK</label>
          <div style="display:flex;gap:6px">
            <input type="number" id="brPrice" step="0.005" min="0" value="${(existing?.pricePerLiter ?? initClient?.defaultPricePerLiter ?? s.sellPricePerLiter).toFixed(3)}" style="flex:1" />
            <input type="text" id="brTank" value="${esc(existing?.tank || 'USINE')}" placeholder="TANK" style="width:110px" />
          </div>
        </div>
        <div class="field">
          <label>Montant Facturé Estimé</label>
          <div id="brTotalPreview" class="live-diff-box text-emerald"><strong>${fmtTnd((existing?.liters || 0) * (existing?.pricePerLiter ?? initClient?.defaultPricePerLiter ?? s.sellPricePerLiter))} TND</strong></div>
        </div>
      </div>

      <div class="form-section-title" style="margin-top:14px">3. Contrôle Qualité Laboratoire & Citerne</div>
      <div class="form-grid">
        <div class="field">
          <label>DS — Densité & Statut</label>
          <div style="display:flex;gap:6px">
            <input type="number" id="brDens" step="0.0001" value="${existing?.density ?? ''}" placeholder="Ex: 1.0255" style="flex:1" />
            <select id="brDensSt" style="width:82px">
              <option value="">—</option>
              <option value="P" ${existing?.densityStatus === 'P' ? 'selected' : ''}>P (OK)</option>
              <option value="F" ${existing?.densityStatus === 'F' ? 'selected' : ''}>F (Fail)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>MG — Matière grasse & Statut</label>
          <div style="display:flex;gap:6px">
            <input type="number" id="brFat" step="0.01" value="${existing?.fatPercent ?? ''}" placeholder="Ex: 35.25" style="flex:1" />
            <select id="brFatSt" style="width:82px">
              <option value="">—</option>
              <option value="P" ${existing?.fatStatus === 'P' ? 'selected' : ''}>P (OK)</option>
              <option value="F" ${existing?.fatStatus === 'F' ? 'selected' : ''}>F (Fail)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>H2O — % Eau & Statut</label>
          <div style="display:flex;gap:6px">
            <input type="number" id="brWater" step="0.01" value="${existing?.waterPercent ?? ''}" placeholder="Ex: 10.57" style="flex:1" />
            <select id="brWaterSt" style="width:82px">
              <option value="">—</option>
              <option value="P" ${existing?.waterStatus === 'P' ? 'selected' : ''}>P (OK)</option>
              <option value="F" ${existing?.waterStatus === 'F' ? 'selected' : ''}>F (Fail)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>Quai & Niveau Remplissage Citerne</label>
          <div style="display:flex;gap:6px">
            <select id="brDockBay" style="flex:1">
              <option value="">Quai —</option>
              <option value="1" ${existing?.dockBay === '1' ? 'selected' : ''}>Quai 1</option>
              <option value="2" ${existing?.dockBay === '2' ? 'selected' : ''}>Quai 2</option>
            </select>
            <select id="brFillLevel" style="flex:1">
              <option value="">Niveau —</option>
              <option value="P" ${existing?.tankFillLevel === 'P' ? 'selected' : ''}>P (Plein)</option>
              <option value="NP" ${existing?.tankFillLevel === 'NP' ? 'selected' : ''}>NP (Non Plein)</option>
            </select>
          </div>
        </div>
        <div class="field field-full" style="flex-direction:row;gap:20px;align-items:center;padding-top:4px">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="brClean" ${existing?.fullCleaning ? 'checked' : ''} /> Nettoyage complet
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="brRinse" ${existing?.rinsing ? 'checked' : ''} /> Rinçage
          </label>
        </div>
        <div class="field field-full">
          <label>Note / Observation</label>
          <input type="text" id="brNote" value="${esc(existing?.note || '')}" placeholder="Observations éventuelles..." />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-primary" id="brSaveBtn">💾 Enregistrer Bon de Réception</button>
    </div>
  `, 'lg');

  const clSelect = overlay.querySelector('#brClientSelect') as HTMLSelectElement;
  const customWrap = overlay.querySelector('#brCustomBuyerWrap') as HTMLElement;
  const supCodeInp = overlay.querySelector('#brSupCode') as HTMLInputElement;
  const priceInp = overlay.querySelector('#brPrice') as HTMLInputElement;
  const litersInp = overlay.querySelector('#brLiters') as HTMLInputElement;
  const totalPreview = overlay.querySelector('#brTotalPreview') as HTMLElement;

  const updateTotal = () => {
    const l = parseFloat(litersInp.value || '0') || 0;
    const p = parseFloat(priceInp.value || '0') || 0;
    totalPreview.innerHTML = `<strong>${fmtTnd(l * p)} TND</strong>`;
  };
  litersInp.oninput = updateTotal;
  priceInp.oninput = updateTotal;

  clSelect.onchange = () => {
    if (clSelect.value === '__custom') {
      customWrap.style.display = 'flex';
    } else {
      customWrap.style.display = 'none';
      const cid = parseInt(clSelect.value, 10);
      const c = clients.find(x => x.id === cid);
      if (c) {
        if (c.supplierCode) supCodeInp.value = c.supplierCode;
        if (c.defaultPricePerLiter) priceInp.value = c.defaultPricePerLiter.toFixed(3);
        updateTotal();
      }
    }
  };

  const optNum = (sel: string): number | undefined => {
    const raw = (overlay.querySelector(sel) as HTMLInputElement).value.trim();
    if (raw === '') return undefined;
    const n = parseFloat(raw);
    return isFinite(n) ? n : undefined;
  };

  (overlay.querySelector('#brSaveBtn') as HTMLElement).onclick = async () => {
    const isCustom = clSelect.value === '__custom';
    const clientId = isCustom ? null : parseInt(clSelect.value, 10);
    const matchedClient = clientId ? clients.find(c => c.id === clientId) : null;
    const buyerName = isCustom
      ? (overlay.querySelector('#brCustomBuyer') as HTMLInputElement).value.trim()
      : (matchedClient?.name || '');

    const liters = round3(parseFloat(litersInp.value || '0'));
    const pricePerLiter = round3(parseFloat(priceInp.value || '0'));
    if (!buyerName) { showToast('Sélectionnez ou saisissez un client.', 'error'); return; }
    if (!liters || liters <= 0) { showToast('Saisissez la quantité acceptée (L) > 0.', 'error'); return; }

    const payload: Omit<MilkSale, 'id'> = {
      clientId,
      buyerName,
      date: (overlay.querySelector('#brDate') as HTMLInputElement).value || defaultDate,
      issueDate: (overlay.querySelector('#brIssueDate') as HTMLInputElement).value || undefined,
      issueTime: (overlay.querySelector('#brIssueTime') as HTMLInputElement).value || undefined,
      bonNumber: (overlay.querySelector('#brBonNum') as HTMLInputElement).value.trim() || undefined,
      olNumber: (overlay.querySelector('#brOlNum') as HTMLInputElement).value.trim() || undefined,
      unloadStartTime: (overlay.querySelector('#brStart') as HTMLInputElement).value || undefined,
      unloadEndTime: (overlay.querySelector('#brEnd') as HTMLInputElement).value || undefined,
      supplierCode: supCodeInp.value.trim() || undefined,
      supplierName: (overlay.querySelector('#brSupName') as HTMLInputElement).value.trim() || undefined,
      transporterName: (overlay.querySelector('#brTransporter') as HTMLInputElement).value.trim() || undefined,
      truckPlate: (overlay.querySelector('#brPlate') as HTMLInputElement).value.trim() || undefined,
      liters,
      rejectedLiters: round3(Math.max(0, parseFloat((overlay.querySelector('#brRejected') as HTMLInputElement).value || '0') || 0)),
      tank: (overlay.querySelector('#brTank') as HTMLInputElement).value.trim() || 'USINE',
      pricePerLiter,
      totalAmount: round3(liters * pricePerLiter),
      density: optNum('#brDens'),
      densityStatus: ((overlay.querySelector('#brDensSt') as HTMLSelectElement).value as LabStatus) || '',
      fatPercent: optNum('#brFat'),
      fatStatus: ((overlay.querySelector('#brFatSt') as HTMLSelectElement).value as LabStatus) || '',
      waterPercent: optNum('#brWater'),
      waterStatus: ((overlay.querySelector('#brWaterSt') as HTMLSelectElement).value as LabStatus) || '',
      dockBay: ((overlay.querySelector('#brDockBay') as HTMLSelectElement).value as '1' | '2' | '') || '',
      tankFillLevel: ((overlay.querySelector('#brFillLevel') as HTMLSelectElement).value as 'P' | 'NP' | '') || '',
      fullCleaning: (overlay.querySelector('#brClean') as HTMLInputElement).checked,
      rinsing: (overlay.querySelector('#brRinse') as HTMLInputElement).checked,
      note: (overlay.querySelector('#brNote') as HTMLInputElement).value.trim() || undefined,
      createdAt: existing ? existing.createdAt : Date.now(),
    };

    if (existing?.id) {
      await db.sales.put({ ...existing, ...payload });
      showToast('Bon de Réception mis à jour.');
    } else {
      await db.sales.add(payload);
      showToast(`Bon de Réception (${fmtL(liters)} L — ${buyerName}) enregistré.`);
    }
    close();
    await reloadSnapshot();
  };
}


export function openPayoutModal(producerId: number, month = state.month): void {
  const prod = state.snapshot.producers.find(p => p.id === producerId);
  if (!prod) return;
  const st = computeProducerMonthStatement(
    prod,
    month,
    state.snapshot.deliveries,
    state.snapshot.txs,
    state.snapshot.settings,
    state.snapshot.payouts || []
  );
  if (st.reste <= 0.005) {
    showToast(`${prod.name} n'a aucun Reste positif à payer sur ${formatMonthLabel(month)}.`, 'info');
    return;
  }

  const remaining = st.resteUnpaid > 0 ? st.resteUnpaid : st.reste;
  const todayIso = new Date().toISOString().slice(0, 10);

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${icon('wallet', 16)} Payer Reste (الباقي) — ${esc(prod.name)}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Fermer">${icon('x', 15)}</button>
    </div>
    <div class="modal-body">
      <div class="mini-kpi-row">
        <div class="mini-kpi">
          <span class="mini-kpi-label">Reste (${esc(formatMonthLabel(month))})</span>
          <strong class="text-emerald">${fmtTnd(st.reste)} TND</strong>
        </div>
        <div class="mini-kpi">
          <span class="mini-kpi-label">Déjà payé</span>
          <strong>${fmtTnd(st.payoutsPaid)} TND</strong>
        </div>
        <div class="mini-kpi">
          <span class="mini-kpi-label">Reste à remettre</span>
          <strong class="text-amber">${fmtTnd(st.resteUnpaid)} TND</strong>
        </div>
      </div>

      <div class="form-grid" style="margin-top:14px">
        <div class="field">
          <label>Montant remis (TND) *</label>
          <input type="number" id="poAmount" step="0.001" min="0" value="${remaining.toFixed(3)}" />
          <div class="chip-row" style="margin-top:6px">
            <button type="button" class="chip chip-primary" data-po-amt="${remaining.toFixed(3)}">Solder tout (${fmtTnd(remaining)})</button>
            ${remaining >= 20 ? `<button type="button" class="chip" data-po-amt="${round3(remaining / 2).toFixed(3)}">50% (${fmtTnd(remaining / 2)})</button>` : ''}
          </div>
        </div>
        <div class="field">
          <label>Date de paiement</label>
          <input type="date" id="poDate" value="${esc(todayIso)}" />
        </div>
        <div class="field">
          <label>Mode de règlement</label>
          <select id="poMethod">
            <option value="especes">Espèces (Caisse)</option>
            <option value="cheque">Chèque</option>
            <option value="virement">Virement</option>
          </select>
        </div>
        <div class="field">
          <label>Référence / N° Chèque (optionnel)</label>
          <input type="text" id="poRef" placeholder="Ex: CHQ-1042 ou Reçu #12" />
        </div>
        <div class="field field-full">
          <label>Note</label>
          <input type="text" id="poNote" placeholder="Ex: Remis en main propre / via collecteur" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-success" id="poSaveBtn">${icon('check', 15)} Marquer Payé</button>
    </div>
  `, 'md');

  const amtInp = overlay.querySelector('#poAmount') as HTMLInputElement;
  overlay.querySelectorAll('[data-po-amt]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      amtInp.value = (btn as HTMLElement).dataset.poAmt || '';
      amtInp.focus();
    };
  });

  (overlay.querySelector('#poSaveBtn') as HTMLElement).onclick = async () => {
    const amount = round3(parseFloat(amtInp.value || '0'));
    if (!amount || amount <= 0) {
      showToast('Veuillez saisir un montant valide (> 0).', 'error');
      return;
    }
    await db.payouts.add({
      producerId: prod.id!,
      collectorId: prod.collectorId,
      month,
      date: (overlay.querySelector('#poDate') as HTMLInputElement).value || todayIso,
      amount,
      method: ((overlay.querySelector('#poMethod') as HTMLSelectElement).value as any) || 'especes',
      reference: (overlay.querySelector('#poRef') as HTMLInputElement).value.trim() || undefined,
      note: (overlay.querySelector('#poNote') as HTMLInputElement).value.trim() || undefined,
      createdAt: Date.now(),
    });
    close();
    await reloadSnapshot();
    showToast(`Paie de ${fmtTnd(amount)} TND enregistrée pour ${prod.name}.`);
  };
}

export function openBatchPayoutModal(
  unpaidRows: ProducerMonthStatement[],
  collectorLabel: string,
  month = state.month
): void {
  if (unpaidRows.length === 0) {
    showToast('Tous les producteurs de cette sélection sont déjà payés !', 'info');
    return;
  }
  const totalUnpaid = round3(unpaidRows.reduce((s, r) => s + r.resteUnpaid, 0));
  const todayIso = new Date().toISOString().slice(0, 10);

  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${icon('check', 16)} Clôture Paie — ${esc(collectorLabel)}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Fermer">${icon('x', 15)}</button>
    </div>
    <div class="modal-body">
      <div class="alert-item alert-info" style="margin-bottom:14px">
        <span class="alert-ico">${icon('wallet', 16)}</span>
        <div>
          <div class="alert-title">${unpaidRows.length} producteur(s) à solder (${esc(formatMonthLabel(month))})</div>
          <div class="alert-detail">Montant total à marquer payé : <strong>${fmtTnd(totalUnpaid)} TND</strong></div>
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>Date de paiement</label>
          <input type="date" id="bpDate" value="${esc(todayIso)}" />
        </div>
        <div class="field">
          <label>Mode de règlement</label>
          <select id="bpMethod">
            <option value="especes">Espèces (Caisse)</option>
            <option value="cheque">Chèque</option>
            <option value="virement">Virement</option>
          </select>
        </div>
        <div class="field field-full">
          <label>Note commune (optionnel)</label>
          <input type="text" id="bpNote" placeholder="Ex: Paie groupée fin de mois via ${esc(collectorLabel)}" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-success" id="bpConfirmBtn">${icon('check', 15)} Tout Marquer Payé (${fmtTnd(totalUnpaid)} TND)</button>
    </div>
  `, 'md');

  (overlay.querySelector('#bpConfirmBtn') as HTMLElement).onclick = async () => {
    const date = (overlay.querySelector('#bpDate') as HTMLInputElement).value || todayIso;
    const method = ((overlay.querySelector('#bpMethod') as HTMLSelectElement).value as any) || 'especes';
    const note = (overlay.querySelector('#bpNote') as HTMLInputElement).value.trim() || `Paie groupée ${collectorLabel}`;
    const now = Date.now();
    for (const r of unpaidRows) {
      if (r.resteUnpaid <= 0.005) continue;
      await db.payouts.add({
        producerId: r.producer.id!,
        collectorId: r.producer.collectorId,
        month,
        date,
        amount: r.resteUnpaid,
        method,
        note,
        createdAt: now,
      });
    }
    close();
    await reloadSnapshot();
    showToast(`${unpaidRows.length} producteurs marqués payés (${fmtTnd(totalUnpaid)} TND).`);
  };
}
