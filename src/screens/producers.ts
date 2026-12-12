import { db } from '../db.js';
import {
  computeProducerMonthStatement,
  computeProducerProfileTimeline,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  shiftMonth,
} from '../engine.js';
import { buildMonthlyStatementPDFHTML, openPdfPreview } from '../export.js';
import { icon } from '../icons.js';
import { openCollectorProfile, reloadSnapshot, state } from '../state.js';
import {
  esc,
  openFeedAdvanceModal,
  openPayDebtModal,
  openPayoutModal,
  openProducerFormModal,
  showConfirm,
  showToast,
} from '../ui.js';

let searchQuery = '';
let statusFilter: 'all' | 'debtors' | 'active' | 'inactive_debt' = 'all';

export function renderProducersScreen(container: HTMLElement): void {
  if (state.profileProducerId !== null) {
    renderProducerProfile(container, state.profileProducerId);
    return;
  }
  renderProducerDirectory(container);
}

function renderProducerDirectory(container: HTMLElement): void {
  const { snapshot, month, selectedCollectorId } = state;
  const colById = new Map(snapshot.collectors.map(c => [c.id!, c]));

  const allStatements = snapshot.producers.map(p =>
    computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings)
  );

  const q = searchQuery.trim().toLowerCase();
  const filtered = allStatements.filter(st => {
    if (selectedCollectorId !== null && st.producer.collectorId !== selectedCollectorId) return false;
    if (q) {
      const hay = `${st.producer.name} ${st.producer.code} ${st.producer.phone || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (statusFilter === 'debtors' && st.credit <= 0.005 && st.effectiveDebt <= 0.005) return false;
    if (statusFilter === 'active' && st.liters <= 0) return false;
    if (statusFilter === 'inactive_debt' && !(st.liters === 0 && st.credit > 0.005)) return false;
    return true;
  }).sort((a, b) => b.credit - a.credit || b.liters - a.liters);

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Producteurs</h1>
          <p class="screen-sub">${filtered.length} producteur(s) affichés · Cliquez sur un nom pour ouvrir son profil complet &amp; historique complet</p>
        </div>
        <button type="button" class="btn btn-primary" id="btnNewProducerDir">${icon('plus', 15)} Nouveau Producteur</button>
      </div>

      <div class="filter-bar">
        <div class="search-wrap">
          ${icon('search', 15)}
          <input type="search" id="prodSearchInput" value="${esc(searchQuery)}" placeholder="Rechercher par nom, code ou téléphone..." />
        </div>
        <select id="prodColFilter" style="width:auto;min-width:170px">
          <option value="all">Tous les collecteurs</option>
          ${snapshot.collectors.map(c => `<option value="${c.id}" ${selectedCollectorId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <div class="segmented">
          <button type="button" class="seg-btn ${statusFilter === 'all' ? 'active' : ''}" data-st-filter="all">Tous</button>
          <button type="button" class="seg-btn ${statusFilter === 'debtors' ? 'active' : ''}" data-st-filter="debtors">Avec Dette/Crédit</button>
          <button type="button" class="seg-btn ${statusFilter === 'active' ? 'active' : ''}" data-st-filter="active">Actifs</button>
          <button type="button" class="seg-btn ${statusFilter === 'inactive_debt' ? 'active' : ''}" data-st-filter="inactive_debt">Inactifs Débiteurs</button>
        </div>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table class="data-table" id="producersDirTable">
            <thead>
              <tr>
                <th class="num" style="width:68px">Code</th>
                <th>Producteur</th>
                <th>Collecteur</th>
                <th class="num">Lait (${esc(formatMonthLabel(month))})</th>
                <th class="num">5N / 7N</th>
                <th class="num">Avance</th>
                <th class="num">Dette</th>
                <th class="num">Reste</th>
                <th class="num">Crédit → M+1</th>
                <th class="num" style="width:160px">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="10" class="empty-cell">Aucun producteur ne correspond aux filtres.</td></tr>
              ` : filtered.map(st => {
                const col = st.producer.collectorId ? colById.get(st.producer.collectorId) : null;
                return `
                  <tr>
                    <td class="num muted">${esc(st.producer.code || '—')}</td>
                    <td>
                      <a href="#" class="link-strong" data-open-prof="${st.producer.id}">${esc(st.producer.name)}</a>
                      ${st.producer.phone ? `<div class="sub-cell">${esc(st.producer.phone)}</div>` : ''}
                    </td>
                    <td>${col ? `<span class="badge badge-slate">${icon('truck', 11)} ${esc(col.name)}</span>` : '<span class="muted">Direct</span>'}</td>
                    <td class="num"><strong>${fmtL(st.liters)} L</strong></td>
                    <td class="num">${st.bags5n || st.bags7n ? `${st.bags5n} / ${st.bags7n}` : '—'}</td>
                    <td class="num">${st.avanceAmount > 0 ? fmtTnd(st.avanceAmount) : '—'}</td>
                    <td class="num text-amber">${st.effectiveDebt > 0 ? fmtTnd(st.effectiveDebt) : '—'}</td>
                    <td class="num text-emerald"><strong>${st.reste > 0 ? fmtTnd(st.reste) : '—'}</strong></td>
                    <td class="num ${st.credit > 0 ? 'cell-credit' : ''}">${st.credit > 0 ? fmtTnd(st.credit) : '—'}</td>
                    <td class="num actions-cell">
                      <button type="button" class="btn btn-secondary btn-xs" data-open-prof="${st.producer.id}">${icon('user', 12)} Profil</button>
                      <button type="button" class="btn btn-success btn-xs" data-dir-pay="${st.producer.id}">${icon('wallet', 12)} Payer</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  (container.querySelector('#btnNewProducerDir') as HTMLElement).onclick = () => {
    openProducerFormModal(undefined, selectedCollectorId);
  };

  const sInp = container.querySelector('#prodSearchInput') as HTMLInputElement;
  sInp.oninput = () => {
    searchQuery = sInp.value;
    renderProducerDirectory(container);
    const nextInp = container.querySelector('#prodSearchInput') as HTMLInputElement | null;
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
    }
  };

  (container.querySelector('#prodColFilter') as HTMLSelectElement).onchange = (e) => {
    const v = (e.target as HTMLSelectElement).value;
    state.selectedCollectorId = v === 'all' ? null : parseInt(v, 10);
    renderProducerDirectory(container);
  };

  container.querySelectorAll('[data-st-filter]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      statusFilter = ((btn as HTMLElement).dataset.stFilter as any) || 'all';
      renderProducerDirectory(container);
    };
  });

  container.querySelectorAll('[data-open-prof]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      state.profileProducerId = parseInt((el as HTMLElement).dataset.openProf || '', 10);
      renderProducersScreen(container);
    };
  });

  container.querySelectorAll('[data-dir-pay]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.dirPay || '', 10);
      if (id) openPayDebtModal(id, month);
    };
  });
}

function renderProducerProfile(container: HTMLElement, producerId: number): void {
  const { snapshot, month } = state;
  const prod = snapshot.producers.find(p => p.id === producerId);
  if (!prod) {
    state.profileProducerId = null;
    renderProducerDirectory(container);
    return;
  }

  const col = prod.collectorId ? snapshot.collectors.find(c => c.id === prod.collectorId) : null;
  const payouts = snapshot.payouts || [];
  const currentSt = computeProducerMonthStatement(prod, month, snapshot.deliveries, snapshot.txs, snapshot.settings, payouts);
  const nextMonth = shiftMonth(month, 1);
  const nextSt = computeProducerMonthStatement(prod, nextMonth, snapshot.deliveries, snapshot.txs, snapshot.settings, payouts);
  const timeline = computeProducerProfileTimeline(prod, month, null, snapshot.deliveries, snapshot.txs, snapshot.settings, payouts);

  // Activity ledger for selected month
  type LedgerRow = { date: string; time: string; badge: string; badgeCls: string; desc: string; qty: string; amount: string; kind: 'delivery' | 'tx'; id: number };
  const ledger: LedgerRow[] = [];

  for (const d of snapshot.deliveries) {
    if (d.producerId !== prod.id || !d.date.startsWith(month)) continue;
    const amt = d.amountOverride ?? (d.liters * (d.pricePerLiter ?? snapshot.settings.pricePerLiter));
    ledger.push({
      date: d.date,
      time: d.time || (d.shift === 'matin' ? '07:45' : '17:30'),
      badge: d.shift === 'matin' ? `${icon('sun', 11)} Matin` : `${icon('moon', 11)} Soir`,
      badgeCls: d.shift === 'matin' ? 'badge-amber' : 'badge-indigo',
      desc: d.note || 'Livraison lait',
      qty: `${fmtL(d.liters)} L`,
      amount: `+${fmtTnd(amt)} TND`,
      kind: 'delivery',
      id: d.id!,
    });
  }

  for (const t of snapshot.txs) {
    if (t.producerId !== prod.id || !t.date.startsWith(month)) continue;
    const map: Record<string, { label: string; cls: string; sign: string }> = {
      feed: { label: 'Aliment 5N/7N', cls: 'badge-slate', sign: '-' },
      advance: { label: 'Avance', cls: 'badge-amber', sign: '-' },
      payment: { label: 'Paiement Dette', cls: 'badge-emerald', sign: '+' },
      debt_adj: { label: 'Ajust. Dette', cls: 'badge-rose', sign: t.amount >= 0 ? '-' : '+' },
    };
    const meta = map[t.kind] || map.feed;
    ledger.push({
      date: t.date,
      time: '',
      badge: meta.label,
      badgeCls: meta.cls,
      desc: t.note || (t.kind === 'feed' ? `${t.bags5n || 0}×5N, ${t.bags7n || 0}×7N` : t.kind),
      qty: t.kind === 'feed' ? `${t.bags5n || 0}×5N / ${t.bags7n || 0}×7N` : '—',
      amount: `${meta.sign}${fmtTnd(Math.abs(t.amount))} TND`,
      kind: 'tx',
      id: t.id!,
    });
  }
  ledger.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const initials = prod.name.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || 'P';

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="profile-topbar">
        <button type="button" class="btn btn-ghost btn-sm" id="btnBackToProds">${icon('arrowLeft', 14)} Tous les producteurs</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${currentSt.resteUnpaid > 0.005 ? `<button type="button" class="btn btn-primary btn-sm" id="profPayoutResteBtn">${icon('check', 14)} Payer Reste (${fmtTnd(currentSt.resteUnpaid)})</button>` : ''}
          <button type="button" class="btn btn-success btn-sm" id="profPayBtn">${icon('wallet', 14)} Encaisser Dette</button>
          <button type="button" class="btn btn-secondary btn-sm" id="profFeedBtn">${icon('wheat', 14)} + 5N / 7N</button>
          <button type="button" class="btn btn-secondary btn-sm" id="profAvanceBtn">${icon('plus', 14)} Avance</button>
          <button type="button" class="btn btn-secondary btn-sm" id="profPdfBtn">${icon('printer', 14)} Relevé PDF</button>
          <button type="button" class="btn btn-ghost btn-sm" id="profEditBtn">${icon('edit', 14)} Modifier</button>
          <button type="button" class="btn btn-ghost btn-sm text-rose" id="profDeleteBtn" aria-label="Supprimer">${icon('trash', 14)}</button>
        </div>
      </div>

      <!-- Profile Hero Header -->
      <div class="profile-hero">
        <div class="profile-avatar">${esc(initials)}</div>
        <div class="profile-info">
          <div class="profile-title-row">
            <h1 id="profileProdName">${esc(prod.name)}</h1>
            <span class="badge badge-slate">Code #${esc(prod.code || '—')}</span>
            ${col ? `<button type="button" class="badge badge-teal clickable-badge" id="profGoCollector">${icon('truck', 12)} Collecteur : ${esc(col.name)}</button>` : '<span class="badge badge-slate">Direct</span>'}
          </div>
          <div class="profile-meta">
            ${prod.phone ? `<span>${icon('phone', 13)} ${esc(prod.phone)}</span>` : ''}
            ${prod.address ? `<span>${icon('mapPin', 13)} ${esc(prod.address)}</span>` : ''}
            <span>${icon('scale', 13)} Dette initiale : <strong>${fmtTnd(prod.initialDebt)} TND</strong></span>
            ${prod.notes ? `<span>${esc(prod.notes)}</span>` : ''}
          </div>
        </div>
        <div class="profile-balance-box ${currentSt.credit > 0 ? 'box-rose' : 'box-emerald'}">
          <div class="pbb-label">${currentSt.credit > 0 ? `Crédit reporté vers ${formatMonthLabel(nextMonth)}` : `Reste à payer (${formatMonthLabel(month)})`}</div>
          <div class="pbb-val" id="profileMainBalance">
            ${currentSt.credit > 0 ? `${fmtTnd(currentSt.credit)} TND` : `${fmtTnd(currentSt.reste)} TND`}
          </div>
          <div class="pbb-sub">Dette reportée en ${esc(formatMonthLabel(nextMonth))} : <strong id="profileNextMonthDebt">${fmtTnd(nextSt.carriedDebt)} TND</strong></div>
        </div>
      </div>

      <!-- 4 Profile KPIs for Selected Month -->
      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label">${icon('milk', 14)} Lait (${esc(formatMonthLabel(month))})</div>
          <div class="kpi-value">${fmtL(currentSt.liters)} L</div>
          <div class="kpi-meta">
            <span class="badge badge-amber">${icon('sun', 11)} ${fmtL(currentSt.matinLiters)} L</span>
            <span class="badge badge-indigo">${icon('moon', 11)} ${fmtL(currentSt.soirLiters)} L</span>
          </div>
          <div class="kpi-foot">Montant : <strong>${fmtTnd(currentSt.milkAmount)} TND</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('wheat', 14)} Aliments & Avances</div>
          <div class="kpi-value">${fmtTnd(currentSt.alimentAmount + currentSt.avanceAmount)} TND</div>
          <div class="kpi-meta">
            <span>5N: <strong>${currentSt.bags5n}</strong> · 7N: <strong>${currentSt.bags7n}</strong></span>
          </div>
          <div class="kpi-foot">Aliment : ${fmtTnd(currentSt.alimentAmount)} · Avance : ${fmtTnd(currentSt.avanceAmount)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('scale', 14)} Dette Reportée (Début Mois)</div>
          <div class="kpi-value text-amber" id="profileCarriedDebt">${fmtTnd(currentSt.carriedDebt)} TND</div>
          <div class="kpi-meta">
            <span>Payé ce mois : <strong class="text-emerald">${fmtTnd(currentSt.paymentsAmount)} TND</strong></span>
          </div>
          <div class="kpi-foot">Dette effective : <strong>${fmtTnd(currentSt.effectiveDebt)} TND</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('arrowRight', 14)} Transfert Mois Suivant</div>
          <div class="kpi-value ${nextSt.carriedDebt > 0 ? 'text-rose' : 'text-emerald'}">${fmtTnd(nextSt.carriedDebt)} TND</div>
          <div class="kpi-meta">
            <span>${nextSt.carriedDebt > 0 ? 'Report automatique du Crédit' : 'Compte soldé à fin de mois'}</span>
          </div>
          <div class="kpi-foot">Mois suivant : <strong>${esc(formatMonthLabel(nextMonth))}</strong></div>
        </div>
      </div>

      <!-- Complete Financial Rollover Timeline -->
      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>${icon('calendar', 15)} Historique Financier Complet (${timeline.length} mois) — Transfert Automatique Crédit → Dette</h3>
            <span class="card-sub">Tout l’historique est conservé sans suppression · Chaque Crédit impayé en fin de mois devient automatiquement la Dette du mois suivant</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" id="profileTimelineTable">
            <thead>
              <tr>
                <th>Mois</th>
                <th class="num">Litres (M / S)</th>
                <th class="num">Montant Lait</th>
                <th class="num">5N / 7N</th>
                <th class="num">Aliment</th>
                <th class="num">Avance</th>
                <th class="num">Dette Entrante</th>
                <th class="num">Payé</th>
                <th class="num">Reste</th>
                <th class="num">Crédit → M+1</th>
              </tr>
            </thead>
            <tbody>
              ${timeline.map(st => `
                <tr class="${st.month === month ? 'row-highlight' : ''}">
                  <td><strong>${esc(formatMonthLabel(st.month))}</strong>${st.month === month ? ' <span class="badge badge-teal">Actuel</span>' : ''}</td>
                  <td class="num"><strong>${fmtL(st.liters)} L</strong> <span class="muted">(${fmtL(st.matinLiters)}/${fmtL(st.soirLiters)})</span></td>
                  <td class="num">${fmtTnd(st.milkAmount)}</td>
                  <td class="num">${st.bags5n} / ${st.bags7n}</td>
                  <td class="num">${fmtTnd(st.alimentAmount)}</td>
                  <td class="num">${fmtTnd(st.avanceAmount)}</td>
                  <td class="num text-amber"><strong>${fmtTnd(st.carriedDebt)}</strong></td>
                  <td class="num text-emerald">${st.paymentsAmount > 0 ? fmtTnd(st.paymentsAmount) : '—'}</td>
                  <td class="num text-emerald"><strong>${st.reste > 0 ? fmtTnd(st.reste) : '—'}</strong></td>
                  <td class="num ${st.credit > 0 ? 'cell-credit' : ''}">${st.credit > 0 ? fmtTnd(st.credit) : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Detailed Monthly Ledger -->
      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>Journal des Opérations — ${esc(formatMonthLabel(month))} (${ledger.length})</h3>
            <span class="card-sub">Livraisons Matin/Soir, achats 5N/7N, avances et paiements</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Détail</th>
                <th class="num">Quantité</th>
                <th class="num">Montant</th>
                <th class="num"></th>
              </tr>
            </thead>
            <tbody>
              ${ledger.length === 0 ? `
                <tr><td colspan="6" class="empty-cell">Aucune opération enregistrée sur ${esc(formatMonthLabel(month))}.</td></tr>
              ` : ledger.map(item => `
                <tr>
                  <td>${esc(item.date)} <span class="muted">${esc(item.time)}</span></td>
                  <td><span class="badge ${item.badgeCls}">${item.badge}</span></td>
                  <td>${esc(item.desc)}</td>
                  <td class="num">${esc(item.qty)}</td>
                  <td class="num"><strong>${esc(item.amount)}</strong></td>
                  <td class="num"><button type="button" class="btn btn-ghost btn-xs" data-del-ledger="${item.kind}:${item.id}" title="Supprimer" aria-label="Supprimer">${icon('trash', 13)}</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  (container.querySelector('#btnBackToProds') as HTMLElement).onclick = () => {
    state.profileProducerId = null;
    renderProducersScreen(container);
  };
  (container.querySelector('#profPayBtn') as HTMLElement).onclick = () => openPayDebtModal(prod.id!, month);
  const payoutResteBtn = container.querySelector('#profPayoutResteBtn') as HTMLElement | null;
  if (payoutResteBtn) payoutResteBtn.onclick = () => openPayoutModal(prod.id!, month);
  (container.querySelector('#profFeedBtn') as HTMLElement).onclick = () => openFeedAdvanceModal(prod.id!, 'feed', month);
  (container.querySelector('#profAvanceBtn') as HTMLElement).onclick = () => openFeedAdvanceModal(prod.id!, 'advance', month);
  (container.querySelector('#profEditBtn') as HTMLElement).onclick = () => openProducerFormModal(prod);
  (container.querySelector('#profPdfBtn') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Relevé — ${prod.name} (${formatMonthLabel(month)})`,
      `releve_${prod.code || prod.id}_${month}.pdf`,
      (lang) => buildMonthlyStatementPDFHTML([currentSt], { month, collectorName: col?.name, settings: snapshot.settings, lang }),
      snapshot.settings.defaultPdfLang || 'ar'
    );
  };
  (container.querySelector('#profDeleteBtn') as HTMLElement).onclick = async () => {
    if (await showConfirm('Supprimer Producteur', `Supprimer définitivement ${prod.name} ?`)) {
      await db.producers.delete(prod.id!);
      state.profileProducerId = null;
      await reloadSnapshot();
      showToast('Producteur supprimé.');
    }
  };
  const goCol = container.querySelector('#profGoCollector') as HTMLElement | null;
  if (goCol && col?.id) goCol.onclick = () => openCollectorProfile(col.id!);

  container.querySelectorAll('[data-del-ledger]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const [kind, idStr] = ((btn as HTMLElement).dataset.delLedger || '').split(':');
      const id = parseInt(idStr || '', 10);
      if (!id) return;
      if (!await showConfirm('Supprimer ligne', 'Supprimer cette opération du compte producteur ?')) return;
      if (kind === 'delivery') await db.deliveries.delete(id);
      else await db.txs.delete(id);
      await reloadSnapshot();
      showToast('Opération supprimée.');
    };
  });
}
