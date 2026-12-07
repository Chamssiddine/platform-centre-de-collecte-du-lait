import { db } from '../db.js';
import {
  computeMonthlyAnalytics,
  computeProducerMonthStatement,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round3,
} from '../engine.js';
import {
  buildEmargementPDFHTML,
  buildMonthlyExcelXML,
  buildMonthlyStatementPDFHTML,
  buildMultiSheetWorkbookExcelXML,
  openPdfPreview,
  triggerFileDownload,
} from '../export.js';
import { icon } from '../icons.js';
import { openProducerProfile, reloadSnapshot, state } from '../state.js';
import type { ProducerMonthStatement, ProducerPayout } from '../types.js';
import {
  esc,
  openBatchPayoutModal,
  openPayoutModal,
  showConfirm,
  showToast,
} from '../ui.js';

let rapportTab: 'bilan' | 'paie' = 'bilan';
let sheetLang: 'ar' | 'fr' = 'ar';
let onlyActiveOrBalance = false;
let paieStatusFilter: 'all' | 'unpaid' | 'partial' | 'paid' = 'all';

function sortByExcelOrder(rows: ProducerMonthStatement[]): ProducerMonthStatement[] {
  return [...rows].sort((a, b) => {
    const na = parseInt(a.producer.code || '', 10);
    const nb = parseInt(b.producer.code || '', 10);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    return a.producer.name.localeCompare(b.producer.name);
  });
}

export function renderRapportScreen(container: HTMLElement): void {
  const { snapshot, month } = state;
  const collectors = snapshot.collectors;
  const allPayouts = snapshot.payouts || [];
  const colById = new Map(collectors.map(c => [c.id!, c]));

  const activeColId = state.selectedCollectorId;
  const activeCol = activeColId !== null ? collectors.find(c => c.id === activeColId) || null : null;

  const scopedProducers = activeColId !== null
    ? snapshot.producers.filter(p => p.collectorId === activeColId)
    : snapshot.producers;

  const allStatements = sortByExcelOrder(
    scopedProducers.map(p =>
      computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings, allPayouts)
    )
  );

  let rows = allStatements;
  if (onlyActiveOrBalance) {
    rows = rows.filter(r =>
      r.liters > 0 || r.alimentAmount > 0 || r.avanceAmount > 0 || r.effectiveDebt > 0 || r.credit > 0 || r.reste > 0
    );
  }

  const isAr = sheetLang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const headers = isAr
    ? ['الاسم و اللقب', 'الرّمز', 'الكمية الجملية (ل)', 'المبلغ الجملي (د)', '5N', '7N', 'العلف (د)', 'السلفة (د)', 'الدين (د)', 'الباقي (د)', 'الكريدي']
    : ['Nom & Prénom', 'Code', 'Quantité (L)', 'Montant (TND)', '5N', '7N', 'Aliment', 'Avance', 'Dette', 'Reste', 'Crédit'];

  const sumLiters = round3(rows.reduce((s, r) => s + r.liters, 0));
  const sumAmount = round3(rows.reduce((s, r) => s + r.milkAmount, 0));
  const sum5n = rows.reduce((s, r) => s + r.bags5n, 0);
  const sum7n = rows.reduce((s, r) => s + r.bags7n, 0);
  const sumAliment = round3(rows.reduce((s, r) => s + r.alimentAmount, 0));
  const sumAvance = round3(rows.reduce((s, r) => s + r.avanceAmount, 0));
  const sumDette = round3(rows.reduce((s, r) => s + r.effectiveDebt, 0));
  const sumReste = round3(rows.reduce((s, r) => s + r.reste, 0));
  const sumCredit = round3(rows.reduce((s, r) => s + r.credit, 0));

  // Payout rows (only producers with positive Reste > 0)
  const payableRowsAll = allStatements.filter(r => r.reste > 0.005);
  const unpaidOrPartialRows = payableRowsAll.filter(r => r.resteUnpaid > 0.005);
  const paieFiltered = payableRowsAll.filter(r => {
    if (paieStatusFilter === 'unpaid') return r.payoutStatus === 'unpaid';
    if (paieStatusFilter === 'partial') return r.payoutStatus === 'partial';
    if (paieStatusFilter === 'paid') return r.payoutStatus === 'paid';
    return true;
  });

  const sumPaieReste = round3(payableRowsAll.reduce((s, r) => s + r.reste, 0));
  const sumPaiePaid = round3(payableRowsAll.reduce((s, r) => s + Math.min(r.reste, r.payoutsPaid), 0));
  const sumPaieUnpaid = round3(payableRowsAll.reduce((s, r) => s + r.resteUnpaid, 0));
  const paidCount = payableRowsAll.filter(r => r.payoutStatus === 'paid').length;

  const payoutsByProd = new Map<number, ProducerPayout[]>();
  for (const po of allPayouts) {
    if (po.month !== month) continue;
    const list = payoutsByProd.get(po.producerId) || [];
    list.push(po);
    payoutsByProd.set(po.producerId, list);
  }

  const analytics = computeMonthlyAnalytics(month, snapshot, null);

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Rapport Mensuel & Paie</h1>
          <p class="screen-sub">${esc(formatMonthLabel(month))} · ${activeCol ? `Feuille Collecteur : ${esc(activeCol.name)}` : `Synthèse Tous Collecteurs (${collectors.length})`}</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <div class="segmented">
            <button type="button" class="seg-btn ${rapportTab === 'bilan' ? 'active' : ''}" data-rap-tab="bilan">${icon('fileText', 13)} Bilan Style Excel</button>
            <button type="button" class="seg-btn ${rapportTab === 'paie' ? 'active' : ''}" data-rap-tab="paie">${icon('wallet', 13)} Paie & Émargement <span class="pill-cnt">(${paidCount}/${payableRowsAll.length})</span></button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btnEmargementPdf">${icon('printer', 14)} Feuille d'Émargement</button>
          ${rapportTab === 'bilan' ? `
            <button type="button" class="btn btn-primary btn-sm" id="btnRapportPdf">${icon('printer', 14)} PDF Bilan</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnRapportExcelSingle">${icon('fileSpreadsheet', 14)} Excel</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnRapportExcelAll" title="Classeur complet avec 1 onglet par collecteur">${icon('download', 14)} Classeur (.xls)</button>
          ` : `
            <button type="button" class="btn btn-success btn-sm" id="btnBatchPayout" ${unpaidOrPartialRows.length === 0 ? 'disabled' : ''}>
              ${icon('check', 14)} Tout Marquer Payé (${unpaidOrPartialRows.length})
            </button>
          `}
        </div>
      </div>

      <!-- Collector Workbook Sheet Tabs -->
      <div class="toolbar-row" style="margin-bottom:14px">
        <div class="pill-bar">
          <button type="button" class="pill ${activeColId === null ? 'active' : ''}" data-rap-col="all">
            Tous <span class="pill-cnt">${snapshot.producers.length}</span>
          </button>
          ${collectors.map(c => {
            const cnt = snapshot.producers.filter(p => p.collectorId === c.id).length;
            return `<button type="button" class="pill ${activeColId === c.id ? 'active' : ''}" data-rap-col="${c.id}">
              ${icon('truck', 12)} ${esc(c.name)} <span class="pill-cnt">${cnt}</span>
            </button>`;
          }).join('')}
        </div>

        ${rapportTab === 'bilan' ? `
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <div class="segmented-sm">
              <button type="button" class="seg-btn ${sheetLang === 'ar' ? 'active' : ''}" data-rap-lang="ar">العربية (RTL)</button>
              <button type="button" class="seg-btn ${sheetLang === 'fr' ? 'active' : ''}" data-rap-lang="fr">Français</button>
            </div>
            <label class="toggle-row" style="font-size:12.5px">
              <input type="checkbox" id="rapOnlyActive" ${onlyActiveOrBalance ? 'checked' : ''} />
              <span>Masquer lignes à 0</span>
            </label>
          </div>
        ` : `
          <div class="segmented-sm">
            <button type="button" class="seg-btn ${paieStatusFilter === 'all' ? 'active' : ''}" data-paie-filter="all">Tous (${payableRowsAll.length})</button>
            <button type="button" class="seg-btn ${paieStatusFilter === 'unpaid' ? 'active' : ''}" data-paie-filter="unpaid">À payer (${payableRowsAll.filter(r => r.payoutStatus === 'unpaid').length})</button>
            <button type="button" class="seg-btn ${paieStatusFilter === 'partial' ? 'active' : ''}" data-paie-filter="partial">Partiel (${payableRowsAll.filter(r => r.payoutStatus === 'partial').length})</button>
            <button type="button" class="seg-btn ${paieStatusFilter === 'paid' ? 'active' : ''}" data-paie-filter="paid">Payé (${paidCount})</button>
          </div>
        `}
      </div>

      ${rapportTab === 'bilan' ? `
        <!-- Executive Financial Strip -->
        <div class="kpi-grid kpi-grid-4" style="margin-bottom:14px">
          <div class="kpi-card kpi-teal">
            <div class="kpi-label">${icon('milk', 14)} Total Lait & Montant</div>
            <div class="kpi-value" id="rapSumLiters">${fmtL(sumLiters)} L</div>
            <div class="kpi-foot">Montant : <strong>${fmtTnd(sumAmount)} TND</strong></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${icon('wheat', 14)} Aliments 5N / 7N & Avances</div>
            <div class="kpi-value">${fmtTnd(sumAliment + sumAvance)} TND</div>
            <div class="kpi-foot">5N: <strong>${sum5n}</strong> · 7N: <strong>${sum7n}</strong> · Avances: ${fmtTnd(sumAvance)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${icon('wallet', 14)} Reste à Payer (الباقي)</div>
            <div class="kpi-value text-emerald" id="rapSumReste">${fmtTnd(sumReste)} TND</div>
            <div class="kpi-foot">Payé : <strong>${fmtTnd(sumPaiePaid)}</strong> · Reste caisse : <strong class="text-amber">${fmtTnd(sumPaieUnpaid)}</strong></div>
          </div>
          <div class="kpi-card kpi-rose">
            <div class="kpi-label">${icon('scale', 14)} Crédits → Mois Suivant (الكريدي)</div>
            <div class="kpi-value text-rose" id="rapSumCredit">${fmtTnd(sumCredit)} TND</div>
            <div class="kpi-foot">${rows.filter(r => r.credit > 0).length} producteur(s) en crédit (report auto M+1)</div>
          </div>
        </div>

        <!-- Exact Novembre 2026-.xlsx Styled Bilan Sheet -->
        <div class="card excel-bilan-card">
          <div class="excel-sheet-banner" dir="${dir}">
            <div class="excel-sheet-center">
              <strong>${esc(snapshot.settings.centerName)}</strong>
              <span>${activeCol ? `${isAr ? 'المجمّع :' : 'Collecteur :'} ${esc(activeCol.name)}` : (isAr ? 'كشف جميع المجمّعين' : 'Tous les Collecteurs')}</span>
            </div>
            <div class="excel-month-pill">${esc(formatMonthLabel(month, sheetLang))}</div>
          </div>

          <div class="table-wrap excel-table-wrap">
            <table class="excel-bilan-table" id="excelBilanTable" dir="${dir}">
              <thead>
                <tr>
                  <th class="ex-col-name">${headers[0]}</th>
                  <th class="ex-col-code-hdr">${headers[1]}</th>
                  <th>${headers[2]}</th>
                  <th>${headers[3]}</th>
                  <th>${headers[4]}</th>
                  <th>${headers[5]}</th>
                  <th>${headers[6]}</th>
                  <th>${headers[7]}</th>
                  <th class="ex-hdr-dette">${headers[8]}</th>
                  <th>${headers[9]}</th>
                  <th class="ex-hdr-credit">${headers[10]}</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length === 0 ? `
                  <tr><td colspan="11" class="empty-cell">${isAr ? 'لا توجد بيانات لهذا الشهر' : 'Aucune donnée pour cette sélection'}</td></tr>
                ` : rows.map(r => `
                  <tr>
                    <td class="ex-col-name">
                      <a href="#" class="link-strong" data-rap-prod="${r.producer.id}">${esc(r.producer.name)}</a>
                    </td>
                    <td class="ex-code-cell">${esc(r.producer.code || '—')}</td>
                    <td class="ex-num">${r.liters > 0 ? fmtL(r.liters) : '0'}</td>
                    <td class="ex-num">${r.milkAmount > 0 ? fmtTnd(r.milkAmount) : '0'}</td>
                    <td class="ex-num">${r.bags5n || ''}</td>
                    <td class="ex-num">${r.bags7n || ''}</td>
                    <td class="ex-num">${r.alimentAmount > 0 ? fmtTnd(r.alimentAmount) : '0'}</td>
                    <td class="ex-num">${r.avanceAmount > 0 ? fmtTnd(r.avanceAmount) : ''}</td>
                    <td class="ex-num ex-dette-cell">${r.effectiveDebt > 0 ? fmtTnd(r.effectiveDebt) : ''}</td>
                    <td class="ex-num ex-reste-cell">${r.reste > 0 ? fmtTnd(r.reste) : ''}${r.payoutStatus === 'paid' ? ' ✓' : ''}</td>
                    <td class="ex-num ${r.credit > 0 ? 'ex-credit-cell' : ''}">${r.credit > 0 ? fmtTnd(r.credit) : ''}</td>
                  </tr>
                `).join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="2" class="ex-col-name"><strong>${isAr ? 'المجموع' : 'TOTAL'} (${rows.length})</strong></td>
                  <td class="ex-num"><strong>${fmtL(sumLiters)}</strong></td>
                  <td class="ex-num"><strong>${fmtTnd(sumAmount)}</strong></td>
                  <td class="ex-num"><strong>${sum5n || ''}</strong></td>
                  <td class="ex-num"><strong>${sum7n || ''}</strong></td>
                  <td class="ex-num"><strong>${fmtTnd(sumAliment)}</strong></td>
                  <td class="ex-num"><strong>${fmtTnd(sumAvance)}</strong></td>
                  <td class="ex-num ex-dette-cell"><strong>${fmtTnd(sumDette)}</strong></td>
                  <td class="ex-num ex-reste-cell"><strong>${fmtTnd(sumReste)}</strong></td>
                  <td class="ex-num ${sumCredit > 0 ? 'ex-credit-cell' : ''}"><strong>${sumCredit > 0 ? fmtTnd(sumCredit) : ''}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        ${activeColId === null && analytics.collectorStats.length > 0 ? `
          <div class="card" style="margin-top:16px">
            <div class="card-head">
              <div>
                <h3>${icon('truck', 15)} Récapitulatif par Feuille Collecteur — ${esc(formatMonthLabel(month))}</h3>
                <span class="card-sub">Cliquez sur un collecteur pour ouvrir son Bilan individuel style Excel</span>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data-table compact">
                <thead>
                  <tr>
                    <th>Collecteur</th>
                    <th class="num">Producteurs</th>
                    <th class="num">Litres (L)</th>
                    <th class="num">Montant Lait</th>
                    <th class="num">5N / 7N</th>
                    <th class="num">Aliment</th>
                    <th class="num">Avance</th>
                    <th class="num">Dette</th>
                    <th class="num">Reste</th>
                    <th class="num">Crédit → M+1</th>
                  </tr>
                </thead>
                <tbody>
                  ${analytics.collectorStats.map(cs => `
                    <tr class="clickable-row" data-rap-col="${cs.collector.id}">
                      <td><strong>${esc(cs.collector.name)}</strong></td>
                      <td class="num">${cs.activeProducerCount}/${cs.producerCount}</td>
                      <td class="num"><strong>${fmtL(cs.producerLiters)} L</strong></td>
                      <td class="num">${fmtTnd(cs.totalMilkAmount)}</td>
                      <td class="num">${cs.bags5n} / ${cs.bags7n}</td>
                      <td class="num">${fmtTnd(cs.totalAliment)}</td>
                      <td class="num">${fmtTnd(cs.totalAvance)}</td>
                      <td class="num text-amber">${fmtTnd(cs.totalDette)}</td>
                      <td class="num text-emerald"><strong>${fmtTnd(cs.totalReste)}</strong></td>
                      <td class="num ${cs.totalCredit > 0 ? 'cell-credit' : ''}">${cs.totalCredit > 0 ? fmtTnd(cs.totalCredit) : '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      ` : `
        <!-- PAIE & ÉMARGEMENT TAB -->
        <div class="kpi-grid kpi-grid-4" style="margin-bottom:14px">
          <div class="kpi-card kpi-teal">
            <div class="kpi-label">${icon('wallet', 14)} Total Reste (الباقي)</div>
            <div class="kpi-value" id="paieTotalReste">${fmtTnd(sumPaieReste)} TND</div>
            <div class="kpi-foot">${payableRowsAll.length} producteur(s) créditeur(s)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${icon('check', 14)} Déjà Payé (Distribué)</div>
            <div class="kpi-value text-emerald" id="paieTotalPaid">${fmtTnd(sumPaiePaid)} TND</div>
            <div class="kpi-foot"><strong>${paidCount} / ${payableRowsAll.length}</strong> producteurs soldés</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${icon('clock', 14)} Reste en Caisse à Payer</div>
            <div class="kpi-value ${sumPaieUnpaid > 0.005 ? 'text-amber' : 'text-emerald'}" id="paieTotalUnpaid">${fmtTnd(sumPaieUnpaid)} TND</div>
            <div class="kpi-foot">${unpaidOrPartialRows.length} producteur(s) en attente</div>
          </div>
          <div class="kpi-card kpi-rose">
            <div class="kpi-label">${icon('scale', 14)} Crédits → Mois Suivant</div>
            <div class="kpi-value text-rose">${fmtTnd(sumCredit)} TND</div>
            <div class="kpi-foot">Reporté automatiquement en Dette M+1</div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3>${icon('wallet', 15)} Clôture & Suivi de Paie — ${esc(formatMonthLabel(month))}</h3>
              <span class="card-sub">Marquez chaque producteur payé (espèces, chèque ou partiel) et imprimez la Feuille d'Émargement avec signatures</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table compact" id="paieTable">
              <thead>
                <tr>
                  <th class="num" style="width:62px">Code</th>
                  <th>Producteur</th>
                  <th>Collecteur</th>
                  <th class="num">Lait (L)</th>
                  <th class="num">الباقي (Reste)</th>
                  <th class="num">Payé</th>
                  <th class="num">Reste Caisse</th>
                  <th>Statut</th>
                  <th>Dernier Règlement</th>
                  <th class="num" style="width:155px">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${paieFiltered.length === 0 ? `
                  <tr><td colspan="10" class="empty-cell">Aucun producteur dans cette catégorie de paie.</td></tr>
                ` : paieFiltered.map(r => {
                  const col = r.producer.collectorId ? colById.get(r.producer.collectorId) : null;
                  const pList = payoutsByProd.get(r.producer.id!) || [];
                  const lastPo = pList[pList.length - 1];
                  const statusBadge =
                    r.payoutStatus === 'paid'
                      ? `<span class="badge badge-emerald">${icon('check', 11)} Payé</span>`
                      : r.payoutStatus === 'partial'
                        ? '<span class="badge badge-amber">Partiel</span>'
                        : '<span class="badge badge-slate">À payer</span>';
                  return `
                    <tr data-paie-pid="${r.producer.id}">
                      <td class="num"><span class="badge" style="background:#00B0F0;color:#0F172A">${esc(r.producer.code || '—')}</span></td>
                      <td><a href="#" class="link-strong" data-rap-prod="${r.producer.id}">${esc(r.producer.name)}</a></td>
                      <td class="muted">${col ? esc(col.name) : 'Direct'}</td>
                      <td class="num">${fmtL(r.liters)} L</td>
                      <td class="num text-emerald"><strong>${fmtTnd(r.reste)}</strong></td>
                      <td class="num">${r.payoutsPaid > 0 ? `<strong>${fmtTnd(r.payoutsPaid)}</strong>` : '—'}</td>
                      <td class="num ${r.resteUnpaid > 0.005 ? 'text-amber' : 'muted'}"><strong>${fmtTnd(r.resteUnpaid)}</strong></td>
                      <td>${statusBadge}</td>
                      <td class="sub-cell">${lastPo ? `${esc(lastPo.date)} · ${esc(lastPo.method)}${lastPo.reference ? ` (${esc(lastPo.reference)})` : ''}` : '—'}</td>
                      <td class="num actions-cell">
                        ${r.resteUnpaid > 0.005
                          ? `<button type="button" class="btn btn-success btn-xs" data-pay-reste="${r.producer.id}">${icon('check', 12)} Payer</button>`
                          : ''}
                        ${pList.length > 0
                          ? `<button type="button" class="btn btn-ghost btn-xs" data-undo-payout="${r.producer.id}" title="Annuler paiement">${icon('rotateCcw', 12)}</button>`
                          : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>
  `;

  // Wire Tab Switcher
  container.querySelectorAll('[data-rap-tab]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      rapportTab = (btn as HTMLElement).dataset.rapTab === 'paie' ? 'paie' : 'bilan';
      renderRapportScreen(container);
    };
  });

  // Wire Collector Tabs
  container.querySelectorAll('[data-rap-col]').forEach(el => {
    (el as HTMLElement).onclick = () => {
      const v = (el as HTMLElement).dataset.rapCol;
      state.selectedCollectorId = v === 'all' ? null : parseInt(v || '', 10);
      renderRapportScreen(container);
    };
  });

  // Wire Bilan controls
  container.querySelectorAll('[data-rap-lang]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      sheetLang = (btn as HTMLElement).dataset.rapLang === 'fr' ? 'fr' : 'ar';
      renderRapportScreen(container);
    };
  });

  const onlyActiveCb = container.querySelector('#rapOnlyActive') as HTMLInputElement | null;
  if (onlyActiveCb) {
    onlyActiveCb.onchange = () => {
      onlyActiveOrBalance = onlyActiveCb.checked;
      renderRapportScreen(container);
    };
  }

  // Wire Paie filters & buttons
  container.querySelectorAll('[data-paie-filter]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      paieStatusFilter = ((btn as HTMLElement).dataset.paieFilter as any) || 'all';
      renderRapportScreen(container);
    };
  });

  container.querySelectorAll('[data-pay-reste]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.payReste || '', 10);
      if (id) openPayoutModal(id, month);
    };
  });

  container.querySelectorAll('[data-undo-payout]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const pid = parseInt((btn as HTMLElement).dataset.undoPayout || '', 10);
      const list = payoutsByProd.get(pid) || [];
      if (!list.length) return;
      if (!await showConfirm('Annuler paiement', `Annuler les ${list.length} paiement(s) de paie enregistrés pour ce producteur sur ${formatMonthLabel(month)} ?`)) return;
      for (const po of list) {
        if (po.id) await db.payouts.delete(po.id);
      }
      await reloadSnapshot();
      showToast('Paiement annulé.');
    };
  });

  const batchBtn = container.querySelector('#btnBatchPayout') as HTMLElement | null;
  if (batchBtn) {
    batchBtn.onclick = () => {
      openBatchPayoutModal(unpaidOrPartialRows, activeCol?.name || 'Tous les collecteurs', month);
    };
  }

  // Producer profile jump links
  container.querySelectorAll('[data-rap-prod]').forEach(a => {
    (a as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const id = parseInt((a as HTMLElement).dataset.rapProd || '', 10);
      if (id) openProducerProfile(id);
    };
  });

  // Feuille d'Émargement PDF (available from both tabs!)
  (container.querySelector('#btnEmargementPdf') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Feuille d'Émargement — ${activeCol?.name || 'Tous'} (${formatMonthLabel(month)})`,
      `emargement_${month}_${activeCol?.name || 'tous'}.pdf`,
      (lang) => buildEmargementPDFHTML(allStatements, {
        month,
        collectorName: activeCol?.name,
        settings: snapshot.settings,
        payouts: allPayouts,
        lang,
      }),
      sheetLang
    );
  };

  // Bilan Exports
  const pdfBtn = container.querySelector('#btnRapportPdf') as HTMLElement | null;
  if (pdfBtn) {
    pdfBtn.onclick = () => {
      openPdfPreview(
        `Bilan Mensuel — ${activeCol?.name || 'Tous'} (${formatMonthLabel(month)})`,
        `bilan_${month}_${activeCol?.name || 'tous'}.pdf`,
        (lang) => buildMonthlyStatementPDFHTML(rows, { month, collectorName: activeCol?.name, settings: snapshot.settings, lang }),
        sheetLang
      );
    };
  }

  const xlSingleBtn = container.querySelector('#btnRapportExcelSingle') as HTMLElement | null;
  if (xlSingleBtn) {
    xlSingleBtn.onclick = () => {
      const xml = buildMonthlyExcelXML(rows, { month, collectorName: activeCol?.name || 'Bilan', lang: sheetLang });
      triggerFileDownload(xml, `bilan_${month}_${activeCol?.name || 'tous'}.xls`);
      showToast('Feuille Excel (style Novembre 2026) téléchargée.');
    };
  }

  const xlAllBtn = container.querySelector('#btnRapportExcelAll') as HTMLElement | null;
  if (xlAllBtn) {
    xlAllBtn.onclick = () => {
      const sheets = collectors.map(col => ({
        name: col.name,
        rows: sortByExcelOrder(
          snapshot.producers
            .filter(p => p.collectorId === col.id)
            .map(p => computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings, allPayouts))
        ),
      }));
      const directProds = snapshot.producers.filter(p => p.collectorId === null);
      if (directProds.length > 0) {
        sheets.push({
          name: 'Direct',
          rows: sortByExcelOrder(
            directProds.map(p => computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings, allPayouts))
          ),
        });
      }
      if (sheets.length === 0) {
        showToast('Aucune donnée à exporter.', 'info');
        return;
      }
      const xml = buildMultiSheetWorkbookExcelXML(sheets, { month, lang: sheetLang });
      triggerFileDownload(xml, `Classeur_Collecte_${month}.xls`);
      showToast(`Classeur Excel complet (${sheets.length} onglets collecteurs) téléchargé !`);
    };
  }
}
