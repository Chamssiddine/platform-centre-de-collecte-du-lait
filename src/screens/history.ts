import { db } from '../db.js';
import {
  computeProducerMonthStatement,
  fmtL,
  fmtTnd,
  round3,
} from '../engine.js';
import {
  buildBonReceptionPDFHTML,
  buildHistoryCSV,
  buildHistoryExcelXML,
  buildHistoryPDFHTML,
  buildMonthlyStatementPDFHTML,
  openPdfPreview,
  triggerFileDownload,
  type HistoryExportRow,
} from '../export.js';
import { icon } from '../icons.js';
import {
  openClientProfile,
  openCollectorProfile,
  openProducerProfile,
  reloadSnapshot,
  state,
} from '../state.js';
import { esc, showConfirm, showToast } from '../ui.js';

export type HistoryCategory =
  | 'all'
  | 'delivery'
  | 'dock'
  | 'feed'
  | 'advance'
  | 'payment'
  | 'payout'
  | 'sale'
  | 'client_payment';

interface HistoryItem {
  uid: string;
  recordId: number;
  store: 'delivery' | 'dock' | 'tx' | 'sale' | 'client_payment' | 'payout';
  category: Exclude<HistoryCategory, 'all'>;
  categoryLabel: string;
  badgeCls: string;
  date: string;
  time: string;
  shift: 'matin' | 'soir' | '';
  partyName: string;
  partyCode?: string;
  partyType: 'producer' | 'collector' | 'client';
  partyId?: number;
  collectorId: number | null;
  collectorName: string;
  detail: string;
  liters: number;
  amount: number;
}

/** Persisted across screen switches just like the legacy Historique screen. */
export const historyFilters = {
  dateFrom: '',
  dateTo: '',
  shift: '' as '' | 'matin' | 'soir',
  category: 'all' as HistoryCategory,
  collectorId: 'all' as string,
  search: '',
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildUnifiedHistory(): HistoryItem[] {
  const { snapshot } = state;
  const prodById = new Map(snapshot.producers.map(p => [p.id!, p]));
  const colById = new Map(snapshot.collectors.map(c => [c.id!, c]));
  const clientById = new Map(snapshot.clients.map(c => [c.id!, c]));
  const items: HistoryItem[] = [];

  for (const d of snapshot.deliveries) {
    const p = prodById.get(d.producerId);
    const colId = d.collectorId ?? p?.collectorId ?? null;
    const col = colId ? colById.get(colId) : null;
    const amt = d.amountOverride ?? round3(d.liters * (d.pricePerLiter ?? snapshot.settings.pricePerLiter));
    const extras = [
      d.temperature ? `${d.temperature}°C` : '',
      d.density ? `D:${d.density}` : '',
      d.note || '',
    ].filter(Boolean).join(' · ');

    items.push({
      uid: `del-${d.id}`,
      recordId: d.id!,
      store: 'delivery',
      category: 'delivery',
      categoryLabel: 'Collecte Lait',
      badgeCls: 'badge-teal',
      date: d.date,
      time: d.time || (d.shift === 'matin' ? '07:45' : '17:30'),
      shift: d.shift,
      partyName: p?.name || `Producteur #${d.producerId}`,
      partyCode: p?.code,
      partyType: 'producer',
      partyId: d.producerId,
      collectorId: colId,
      collectorName: col?.name || 'Direct',
      detail: extras || 'Livraison lait',
      liters: d.liters,
      amount: amt,
    });
  }

  for (const m of snapshot.dockMeasurements) {
    const col = colById.get(m.collectorId);
    const diff = m.collectorDeclaredLiters !== undefined ? round3(m.flowmeterLiters - m.collectorDeclaredLiters) : null;
    const detail = [
      m.collectorDeclaredLiters !== undefined ? `Déclaré: ${fmtL(m.collectorDeclaredLiters)} L` : '',
      diff !== null ? `Écart: ${diff >= 0 ? '+' : ''}${fmtL(diff)} L` : '',
      m.note || '',
    ].filter(Boolean).join(' · ');

    items.push({
      uid: `dock-${m.id}`,
      recordId: m.id!,
      store: 'dock',
      category: 'dock',
      categoryLabel: 'Quai Débitmètre',
      badgeCls: 'badge-indigo',
      date: m.date,
      time: m.time || (m.shift === 'matin' ? '08:00' : '18:00'),
      shift: m.shift,
      partyName: col?.name || `Collecteur #${m.collectorId}`,
      partyType: 'collector',
      partyId: m.collectorId,
      collectorId: m.collectorId,
      collectorName: col?.name || '—',
      detail: detail || 'Mesure débitmètre quai',
      liters: m.flowmeterLiters,
      amount: 0,
    });
  }

  for (const t of snapshot.txs) {
    const p = prodById.get(t.producerId);
    const colId = t.collectorId ?? p?.collectorId ?? null;
    const col = colId ? colById.get(colId) : null;
    const cat: Exclude<HistoryCategory, 'all'> =
      t.kind === 'feed' ? 'feed' : t.kind === 'advance' ? 'advance' : 'payment';
    const label =
      t.kind === 'feed' ? 'Aliment 5N/7N' :
      t.kind === 'advance' ? 'Avance' :
      t.kind === 'payment' ? 'Paiement Dette' :
      'Ajust. Dette';
    const badgeCls =
      t.kind === 'feed' ? 'badge-slate' :
      t.kind === 'advance' ? 'badge-amber' :
      t.kind === 'payment' ? 'badge-emerald' :
      'badge-rose';

    const detail = t.kind === 'feed'
      ? `${t.bags5n || 0}×5N, ${t.bags7n || 0}×7N${t.note ? ` · ${t.note}` : ''}`
      : (t.note || label);

    items.push({
      uid: `tx-${t.id}`,
      recordId: t.id!,
      store: 'tx',
      category: cat,
      categoryLabel: label,
      badgeCls,
      date: t.date,
      time: '12:00',
      shift: '',
      partyName: p?.name || `Producteur #${t.producerId}`,
      partyCode: p?.code,
      partyType: 'producer',
      partyId: t.producerId,
      collectorId: colId,
      collectorName: col?.name || 'Direct',
      detail,
      liters: 0,
      amount: t.amount,
    });
  }

  for (const s of snapshot.sales) {
    const cl = s.clientId ? clientById.get(s.clientId) : undefined;
    const detail = [
      s.bonNumber ? `Bon N°${s.bonNumber}` : '',
      s.olNumber ? `OL ${s.olNumber}` : '',
      s.rejectedLiters ? `Rejeté: ${fmtL(s.rejectedLiters)} L` : '',
      s.note || '',
    ].filter(Boolean).join(' · ');

    items.push({
      uid: `sale-${s.id}`,
      recordId: s.id!,
      store: 'sale',
      category: 'sale',
      categoryLabel: 'Vente Usine',
      badgeCls: 'badge-emerald',
      date: s.date,
      time: s.unloadStartTime || s.issueTime || '14:00',
      shift: '',
      partyName: cl?.name || s.buyerName,
      partyType: 'client',
      partyId: cl?.id,
      collectorId: null,
      collectorName: s.tank || 'USINE',
      detail: detail || 'Bon de Réception Lait Frais',
      liters: s.liters,
      amount: s.totalAmount,
    });
  }

  for (const cp of snapshot.clientPayments) {
    const cl = clientById.get(cp.clientId);
    items.push({
      uid: `cp-${cp.id}`,
      recordId: cp.id!,
      store: 'client_payment',
      category: 'client_payment',
      categoryLabel: 'Règlement Client',
      badgeCls: 'badge-emerald',
      date: cp.date,
      time: '12:00',
      shift: '',
      partyName: cl?.name || `Client #${cp.clientId}`,
      partyType: 'client',
      partyId: cp.clientId,
      collectorId: null,
      collectorName: cp.method,
      detail: [cp.reference, cp.note].filter(Boolean).join(' · ') || `Paiement (${cp.method})`,
      liters: 0,
      amount: cp.amount,
    });
  }

  for (const po of snapshot.payouts || []) {
    const p = prodById.get(po.producerId);
    const colId = po.collectorId ?? p?.collectorId ?? null;
    const col = colId ? colById.get(colId) : null;
    items.push({
      uid: `po-${po.id}`,
      recordId: po.id!,
      store: 'payout',
      category: 'payout',
      categoryLabel: 'Paie Producteur',
      badgeCls: 'badge-emerald',
      date: po.date,
      time: '12:00',
      shift: '',
      partyName: p?.name || `Producteur #${po.producerId}`,
      partyCode: p?.code,
      partyType: 'producer',
      partyId: po.producerId,
      collectorId: colId,
      collectorName: col?.name || 'Direct',
      detail: [`Paie ${po.month}`, po.method, po.reference, po.note].filter(Boolean).join(' · '),
      liters: 0,
      amount: po.amount,
    });
  }

  return items.sort((a, b) => (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time));
}

function applyFilters(all: HistoryItem[]): HistoryItem[] {
  const q = historyFilters.search.trim().toLowerCase();
  const colFilter = historyFilters.collectorId === 'all' ? null : parseInt(historyFilters.collectorId, 10);

  return all.filter(it => {
    if (historyFilters.dateFrom && it.date < historyFilters.dateFrom) return false;
    if (historyFilters.dateTo && it.date > historyFilters.dateTo) return false;
    if (historyFilters.shift) {
      if (it.shift) {
        if (it.shift !== historyFilters.shift) return false;
      } else {
        const hour = parseInt((it.time || '12').slice(0, 2), 10);
        if (historyFilters.shift === 'matin' && hour >= 13) return false;
        if (historyFilters.shift === 'soir' && hour < 13) return false;
      }
    }
    if (historyFilters.category !== 'all' && it.category !== historyFilters.category) return false;
    if (colFilter !== null && it.collectorId !== colFilter) return false;
    if (q) {
      const hay = `${it.partyName} ${it.partyCode || ''} ${it.collectorName} ${it.detail} ${it.categoryLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function toExportRows(items: HistoryItem[]): HistoryExportRow[] {
  return items.map(it => ({
    date: it.date,
    time: it.time,
    shift: it.shift === 'matin' ? 'Matin' : it.shift === 'soir' ? 'Soir' : '—',
    category: it.categoryLabel,
    party: it.partyCode ? `${it.partyName} (#${it.partyCode})` : it.partyName,
    collector: it.collectorName,
    detail: it.detail,
    liters: it.liters,
    amount: it.amount,
  }));
}

export function renderHistoryScreen(container: HTMLElement): void {
  const { snapshot, month } = state;
  const allItems = buildUnifiedHistory();
  const filtered = applyFilters(allItems);

  const milkCollectedL = round3(filtered.filter(x => x.category === 'delivery').reduce((s, x) => s + x.liters, 0));
  const matinL = round3(filtered.filter(x => x.category === 'delivery' && x.shift === 'matin').reduce((s, x) => s + x.liters, 0));
  const soirL = round3(filtered.filter(x => x.category === 'delivery' && x.shift === 'soir').reduce((s, x) => s + x.liters, 0));
  const dockL = round3(filtered.filter(x => x.category === 'dock').reduce((s, x) => s + x.liters, 0));
  const feedAvAmt = round3(filtered.filter(x => x.category === 'feed' || x.category === 'advance').reduce((s, x) => s + x.amount, 0));
  const salesL = round3(filtered.filter(x => x.category === 'sale').reduce((s, x) => s + x.liters, 0));
  const salesAmt = round3(filtered.filter(x => x.category === 'sale').reduce((s, x) => s + x.amount, 0));

  const filterSummary = [
    historyFilters.dateFrom || historyFilters.dateTo
      ? `Période: ${historyFilters.dateFrom || '...'} → ${historyFilters.dateTo || '...'}`
      : 'Toutes les dates',
    historyFilters.shift ? `Créneau: ${historyFilters.shift === 'matin' ? 'Matin' : 'Soir'}` : '',
    historyFilters.category !== 'all' ? `Type: ${historyFilters.category}` : '',
  ].filter(Boolean).join(' · ');

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Historique Complet</h1>
          <p class="screen-sub">${filtered.length} opération(s) affichée(s) sur ${allItems.length} · Journal unifié collecte, quai, aliments, avances, paiements & ventes usines</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary btn-sm" id="btnHistPdf">${icon('printer', 14)} PDF (AR/FR)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btnHistExcel">${icon('fileSpreadsheet', 14)} Excel</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnHistCsv">${icon('download', 14)} CSV</button>
        </div>
      </div>

      <!-- Quick Period Presets & Multi-Filter Bar -->
      <div class="card" style="margin-bottom:14px">
        <div class="pill-bar" style="margin-bottom:10px">
          <span class="sub-cell" style="font-weight:700;margin-right:4px">Raccourcis :</span>
          <button type="button" class="btn btn-secondary btn-xs" id="hPresetToday">${icon('calendar', 12)} Aujourd'hui</button>
          <button type="button" class="btn btn-xs badge-amber" id="hPresetMorning">${icon('sun', 12)} Ce Matin</button>
          <button type="button" class="btn btn-xs badge-indigo" id="hPresetEvening">${icon('moon', 12)} Ce Soir</button>
          <button type="button" class="btn btn-secondary btn-xs" id="hPresetMonth">Mois actif (${esc(month)})</button>
          <button type="button" class="btn btn-secondary btn-xs" id="hPreset7Days">7 derniers jours</button>
          <button type="button" class="btn btn-ghost btn-xs" id="hPresetClear">Tout effacer</button>
        </div>

        <div class="history-filter-grid">
          <div class="field">
            <label>Du</label>
            <input type="date" id="hfDateFrom" value="${esc(historyFilters.dateFrom)}" />
          </div>
          <div class="field">
            <label>Au</label>
            <input type="date" id="hfDateTo" value="${esc(historyFilters.dateTo)}" />
          </div>
          <div class="field">
            <label>Tournée / Créneau</label>
            <select id="hfShift">
              <option value="" ${!historyFilters.shift ? 'selected' : ''}>Toute la journée</option>
              <option value="matin" ${historyFilters.shift === 'matin' ? 'selected' : ''}>Matin (00h–13h)</option>
              <option value="soir" ${historyFilters.shift === 'soir' ? 'selected' : ''}>Soir (13h–23h59)</option>
            </select>
          </div>
          <div class="field">
            <label>Type d'opération</label>
            <select id="hfCategory">
              <option value="all" ${historyFilters.category === 'all' ? 'selected' : ''}>Tous les types</option>
              <option value="delivery" ${historyFilters.category === 'delivery' ? 'selected' : ''}>Collecte Lait (Producteurs)</option>
              <option value="dock" ${historyFilters.category === 'dock' ? 'selected' : ''}>Quai Débitmètre</option>
              <option value="feed" ${historyFilters.category === 'feed' ? 'selected' : ''}>Aliments 5N / 7N</option>
              <option value="advance" ${historyFilters.category === 'advance' ? 'selected' : ''}>Avances (السلفة)</option>
              <option value="payment" ${historyFilters.category === 'payment' ? 'selected' : ''}>Paiements Dettes</option>
              <option value="payout" ${historyFilters.category === 'payout' ? 'selected' : ''}>Paie Producteurs (الباقي)</option>
              <option value="sale" ${historyFilters.category === 'sale' ? 'selected' : ''}>Ventes Usines (Bons)</option>
              <option value="client_payment" ${historyFilters.category === 'client_payment' ? 'selected' : ''}>Règlements Clients</option>
            </select>
          </div>
          <div class="field">
            <label>Collecteur</label>
            <select id="hfCollector">
              <option value="all">Tous</option>
              ${snapshot.collectors.map(c => `<option value="${c.id}" ${historyFilters.collectorId === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Recherche</label>
            <input type="search" id="hfSearch" value="${esc(historyFilters.search)}" placeholder="Nom, code, N° Bon, note..." />
          </div>
        </div>
      </div>

      <!-- Live Filtered Totals Strip -->
      <div class="kpi-grid kpi-grid-4" style="margin-bottom:14px">
        <div class="kpi-card">
          <div class="kpi-label">${icon('milk', 14)} Lait Collecté (filtré)</div>
          <div class="kpi-value" id="histSumMilk">${fmtL(milkCollectedL)} L</div>
          <div class="kpi-meta">
            <span class="badge badge-amber">${icon('sun', 11)} ${fmtL(matinL)} L</span>
            <span class="badge badge-indigo">${icon('moon', 11)} ${fmtL(soirL)} L</span>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('gauge', 14)} Quai Débitmètre (filtré)</div>
          <div class="kpi-value">${fmtL(dockL)} L</div>
          <div class="kpi-foot">${filtered.filter(x => x.category === 'dock').length} réception(s) quai</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('wheat', 14)} Aliments & Avances</div>
          <div class="kpi-value">${fmtTnd(feedAvAmt)} TND</div>
          <div class="kpi-foot">${filtered.filter(x => x.category === 'feed' || x.category === 'advance').length} opération(s)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('factory', 14)} Ventes Usines (filtré)</div>
          <div class="kpi-value text-emerald">${fmtL(salesL)} L</div>
          <div class="kpi-foot">CA : <strong>${fmtTnd(salesAmt)} TND</strong></div>
        </div>
      </div>

      <!-- Unified History Table -->
      <div class="card">
        <div class="table-wrap" style="max-height:540px">
          <table class="data-table compact" id="historyTable">
            <thead>
              <tr>
                <th>Date & Heure</th>
                <th>Créneau</th>
                <th>Type</th>
                <th>Producteur / Client</th>
                <th>Collecteur / Tank</th>
                <th>Détail</th>
                <th class="num">Litres</th>
                <th class="num">Montant (TND)</th>
                <th class="num" style="width:96px">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="9" class="empty-cell">Aucune opération ne correspond aux filtres sélectionnés.</td></tr>
              ` : filtered.slice(0, 400).map(it => `
                <tr>
                  <td><strong>${esc(it.date)}</strong> <span class="muted">${esc(it.time)}</span></td>
                  <td>
                    ${it.shift === 'matin'
                      ? `<span class="badge badge-amber">${icon('sun', 11)} Matin</span>`
                      : it.shift === 'soir'
                        ? `<span class="badge badge-indigo">${icon('moon', 11)} Soir</span>`
                        : '<span class="muted">—</span>'}
                  </td>
                  <td><span class="badge ${it.badgeCls}">${esc(it.categoryLabel)}</span></td>
                  <td>
                    ${it.partyId
                      ? `<a href="#" class="link-strong" data-hist-jump="${it.partyType}:${it.partyId}">${esc(it.partyName)}</a>`
                      : `<strong>${esc(it.partyName)}</strong>`}
                    ${it.partyCode ? `<span class="sub-cell" style="margin-left:5px">#${esc(it.partyCode)}</span>` : ''}
                  </td>
                  <td class="muted">${esc(it.collectorName)}</td>
                  <td class="muted">${esc(it.detail)}</td>
                  <td class="num">${it.liters > 0 ? `<strong>${fmtL(it.liters)} L</strong>` : '—'}</td>
                  <td class="num">${it.amount > 0 ? `<strong>${fmtTnd(it.amount)}</strong>` : '—'}</td>
                  <td class="num actions-cell">
                    ${it.store === 'sale' || (it.partyType === 'producer' && it.partyId)
                      ? `<button type="button" class="btn btn-ghost btn-xs" data-hist-print="${it.uid}" title="Réimprimer PDF" aria-label="Réimprimer">${icon('printer', 13)}</button>`
                      : ''}
                    <button type="button" class="btn btn-ghost btn-xs" data-hist-del="${it.store}:${it.recordId}" title="Supprimer" aria-label="Supprimer">${icon('trash', 13)}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${filtered.length > 400 ? `<div class="sub-cell" style="margin-top:8px">Affichage limité aux 400 opérations les plus récentes (toutes les ${filtered.length} lignes sont incluses dans les exports PDF/Excel/CSV).</div>` : ''}
      </div>
    </div>
  `;

  // Wire Presets
  (container.querySelector('#hPresetToday') as HTMLElement).onclick = () => {
    const t = todayIso();
    historyFilters.dateFrom = t;
    historyFilters.dateTo = t;
    historyFilters.shift = '';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hPresetMorning') as HTMLElement).onclick = () => {
    const t = todayIso();
    historyFilters.dateFrom = t;
    historyFilters.dateTo = t;
    historyFilters.shift = 'matin';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hPresetEvening') as HTMLElement).onclick = () => {
    const t = todayIso();
    historyFilters.dateFrom = t;
    historyFilters.dateTo = t;
    historyFilters.shift = 'soir';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hPresetMonth') as HTMLElement).onclick = () => {
    historyFilters.dateFrom = `${month}-01`;
    historyFilters.dateTo = `${month}-31`;
    historyFilters.shift = '';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hPreset7Days') as HTMLElement).onclick = () => {
    const now = new Date();
    const past = new Date(now.getTime() - 6 * 86400000);
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    historyFilters.dateFrom = iso(past);
    historyFilters.dateTo = iso(now);
    historyFilters.shift = '';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hPresetClear') as HTMLElement).onclick = () => {
    historyFilters.dateFrom = '';
    historyFilters.dateTo = '';
    historyFilters.shift = '';
    historyFilters.category = 'all';
    historyFilters.collectorId = 'all';
    historyFilters.search = '';
    renderHistoryScreen(container);
  };

  // Wire Filters
  (container.querySelector('#hfDateFrom') as HTMLInputElement).onchange = (e) => {
    historyFilters.dateFrom = (e.target as HTMLInputElement).value;
    renderHistoryScreen(container);
  };
  (container.querySelector('#hfDateTo') as HTMLInputElement).onchange = (e) => {
    historyFilters.dateTo = (e.target as HTMLInputElement).value;
    renderHistoryScreen(container);
  };
  (container.querySelector('#hfShift') as HTMLSelectElement).onchange = (e) => {
    historyFilters.shift = ((e.target as HTMLSelectElement).value as any) || '';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hfCategory') as HTMLSelectElement).onchange = (e) => {
    historyFilters.category = ((e.target as HTMLSelectElement).value as HistoryCategory) || 'all';
    renderHistoryScreen(container);
  };
  (container.querySelector('#hfCollector') as HTMLSelectElement).onchange = (e) => {
    historyFilters.collectorId = (e.target as HTMLSelectElement).value || 'all';
    renderHistoryScreen(container);
  };
  const sInput = container.querySelector('#hfSearch') as HTMLInputElement;
  sInput.oninput = () => {
    historyFilters.search = sInput.value;
    renderHistoryScreen(container);
    const next = container.querySelector('#hfSearch') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  };

  // Wire Exports
  (container.querySelector('#btnHistPdf') as HTMLElement).onclick = () => {
    const expRows = toExportRows(filtered);
    openPdfPreview(
      `Historique (${filtered.length} opérations)`,
      `historique_${month}.pdf`,
      (lang) => buildHistoryPDFHTML(expRows, { subtitle: filterSummary, settings: snapshot.settings, lang }),
      snapshot.settings.defaultPdfLang || 'fr'
    );
  };
  (container.querySelector('#btnHistExcel') as HTMLElement).onclick = () => {
    triggerFileDownload(buildHistoryExcelXML(toExportRows(filtered)), `historique_${month}.xls`);
    showToast('Export Excel Historique téléchargé.');
  };
  (container.querySelector('#btnHistCsv') as HTMLElement).onclick = () => {
    triggerFileDownload(buildHistoryCSV(toExportRows(filtered)), `historique_${month}.csv`, 'text/csv;charset=utf-8');
    showToast('Export CSV Historique téléchargé.');
  };

  // Wire Row Actions (Jump to Profile, Reprint PDF, Delete)
  const itemByUid = new Map(filtered.map(it => [it.uid, it]));
  container.querySelectorAll('[data-hist-jump]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const [type, idStr] = ((el as HTMLElement).dataset.histJump || '').split(':');
      const id = parseInt(idStr || '', 10);
      if (!id) return;
      if (type === 'producer') openProducerProfile(id);
      else if (type === 'collector') openCollectorProfile(id);
      else if (type === 'client') openClientProfile(id);
    };
  });

  container.querySelectorAll('[data-hist-print]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const it = itemByUid.get((btn as HTMLElement).dataset.histPrint || '');
      if (!it) return;
      if (it.store === 'sale') {
        const sale = snapshot.sales.find(s => s.id === it.recordId);
        if (!sale) return;
        const client = sale.clientId ? snapshot.clients.find(c => c.id === sale.clientId) : undefined;
        openPdfPreview(
          `Bon de Réception N° ${sale.bonNumber || sale.id}`,
          `bon_reception_${sale.bonNumber || sale.id}.pdf`,
          (lang) => buildBonReceptionPDFHTML(sale, { client, settings: snapshot.settings, lang }),
          'fr'
        );
      } else if (it.partyType === 'producer' && it.partyId) {
        const prod = snapshot.producers.find(p => p.id === it.partyId);
        if (!prod) return;
        const mKey = it.date.slice(0, 7);
        const st = computeProducerMonthStatement(prod, mKey, snapshot.deliveries, snapshot.txs, snapshot.settings);
        const col = prod.collectorId ? snapshot.collectors.find(c => c.id === prod.collectorId) : undefined;
        openPdfPreview(
          `Relevé — ${prod.name} (${mKey})`,
          `releve_${prod.code || prod.id}_${mKey}.pdf`,
          (lang) => buildMonthlyStatementPDFHTML([st], { month: mKey, collectorName: col?.name, settings: snapshot.settings, lang }),
          snapshot.settings.defaultPdfLang || 'ar'
        );
      }
    };
  });

  container.querySelectorAll('[data-hist-del]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const [store, idStr] = ((btn as HTMLElement).dataset.histDel || '').split(':');
      const id = parseInt(idStr || '', 10);
      if (!id || !await showConfirm('Supprimer opération', 'Supprimer définitivement cette ligne de l’historique ?')) return;
      if (store === 'delivery') await db.deliveries.delete(id);
      else if (store === 'dock') await db.dockMeasurements.delete(id);
      else if (store === 'tx') await db.txs.delete(id);
      else if (store === 'sale') await db.sales.delete(id);
      else if (store === 'client_payment') await db.clientPayments.delete(id);
      else if (store === 'payout') await db.payouts.delete(id);
      await reloadSnapshot();
      showToast('Opération supprimée.');
    };
  });
}
