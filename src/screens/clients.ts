import { db } from '../db.js';
import {
  computeMonthlyAnalytics,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round3,
} from '../engine.js';
import {
  buildBonReceptionPDFHTML,
  buildClientMonthlyPDFHTML,
  openPdfPreview,
} from '../export.js';
import { icon } from '../icons.js';
import { reloadSnapshot, state } from '../state.js';
import type { Client, MilkSale } from '../types.js';
import {
  esc,
  openBonReceptionModal,
  openClientFormModal,
  openClientPaymentModal,
  showConfirm,
  showToast,
} from '../ui.js';

function renderLabPill(label: string, val?: number, status?: string): string {
  if (val === undefined && !status) return '';
  const cls = status === 'F' ? 'badge-rose' : status === 'P' ? 'badge-emerald' : 'badge-slate';
  return `<span class="badge ${cls}">${label}: ${val !== undefined ? val : '—'}${status ? ` (${status})` : ''}</span>`;
}

export function renderClientsScreen(container: HTMLElement): void {
  if (state.profileClientId !== null) {
    renderClientProfile(container, state.profileClientId);
    return;
  }
  renderClientsDirectory(container);
}

function renderClientsDirectory(container: HTMLElement): void {
  const { snapshot, month } = state;
  const a = computeMonthlyAnalytics(month, snapshot, null);
  const clientById = new Map(snapshot.clients.map(c => [c.id!, c]));
  const monthSales = snapshot.sales
    .filter(s => s.date.startsWith(month))
    .sort((x, y) => y.date.localeCompare(x.date));

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Clients & Bons de Réception</h1>
          <p class="screen-sub">${snapshot.clients.length} client(s) laiterie · ${esc(formatMonthLabel(month))} · Suivi livraisons usines, contrôle labo (DS / MG / H2O) & encaissements</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary" id="btnNewClient">${icon('factory', 15)} Nouveau Client</button>
          <button type="button" class="btn btn-primary" id="btnNewBonReception">${icon('receipt', 15)} + Bon de Réception</button>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card kpi-teal">
          <div class="kpi-label">${icon('milk', 14)} Lait Vendu (Accepté)</div>
          <div class="kpi-value" id="clientsKpiSold">${fmtL(a.soldLiters)} L</div>
          <div class="kpi-foot">${monthSales.length} Bon(s) de Réception ce mois</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('alert', 14)} Qté Rejetée Usines</div>
          <div class="kpi-value ${a.rejectedSoldLiters > 0 ? 'text-rose' : 'text-emerald'}">${fmtL(a.rejectedSoldLiters)} L</div>
          <div class="kpi-foot">Contrôle qualité DS / MG / H2O</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('receipt', 14)} Facturé (${esc(formatMonthLabel(month))})</div>
          <div class="kpi-value">${fmtTnd(a.soldRevenue)} TND</div>
          <div class="kpi-foot">Encaissé ce mois : <strong class="text-emerald">${fmtTnd(a.clientPaymentsMonth)} TND</strong></div>
        </div>
        <div class="kpi-card ${a.totalClientReceivable > 0 ? 'kpi-rose' : ''}">
          <div class="kpi-label">${icon('wallet', 14)} Solde Clients à Encaisser</div>
          <div class="kpi-value ${a.totalClientReceivable > 0 ? 'text-amber' : 'text-emerald'}" id="clientsKpiReceivable">${fmtTnd(a.totalClientReceivable)} TND</div>
          <div class="kpi-foot">Créances cumulées sur les laiteries</div>
        </div>
      </div>

      ${snapshot.clients.length === 0 ? `
        <div class="card" style="padding:32px;text-align:center;margin-bottom:16px">
          <p class="muted">Aucun client (laiterie) enregistré. Ajoutez vos sociétés clientes (ex: Centrale Laitière du Nord, Vitalait, Délice).</p>
          <button type="button" class="btn btn-primary" id="btnEmptyNewClient">${icon('factory', 15)} Créer un Client</button>
        </div>
      ` : `
        <div class="collector-cards-grid" style="margin-bottom:18px">
          ${a.clientStats.map(cs => `
            <div class="collector-card" data-open-client="${cs.client.id}">
              <div class="col-card-head">
                <div>
                  <h3>${icon('factory', 15, 'muted')} ${esc(cs.client.name)}</h3>
                  <div class="sub-cell">
                    ${cs.client.shortCode ? `${esc(cs.client.shortCode)} · ` : ''}Code Frn: <strong>${esc(cs.client.supplierCode || '—')}</strong>
                    · ${(cs.client.defaultPricePerLiter ?? snapshot.settings.sellPricePerLiter).toFixed(3)} TND/L
                  </div>
                </div>
                <span class="badge badge-slate">${cs.bonsCount} bon(s)</span>
              </div>
              <div class="col-card-metrics">
                <div>
                  <span class="cm-label">Accepté / Rejeté</span>
                  <strong>${fmtL(cs.acceptedLiters)} L</strong>
                  ${cs.rejectedLiters > 0 ? `<span class="text-rose" style="font-size:11px"> (-${fmtL(cs.rejectedLiters)} L)</span>` : ''}
                </div>
                <div>
                  <span class="cm-label">Facturé Mois</span>
                  <strong>${fmtTnd(cs.totalBilled)} TND</strong>
                </div>
                <div>
                  <span class="cm-label">Encaissé Mois</span>
                  <strong class="text-emerald">${fmtTnd(cs.totalPaid)} TND</strong>
                </div>
                <div>
                  <span class="cm-label">Reste à Encaisser</span>
                  <strong class="${cs.receivableBalance > 0 ? 'text-amber' : 'text-emerald'}">${fmtTnd(cs.receivableBalance)} TND</strong>
                </div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${cs.avgDensity !== undefined ? `<span class="badge badge-slate">DS: ${cs.avgDensity}</span>` : ''}
                ${cs.avgFat !== undefined ? `<span class="badge badge-slate">MG: ${cs.avgFat}</span>` : ''}
                ${cs.avgWater !== undefined ? `<span class="badge badge-slate">H2O: ${cs.avgWater}%</span>` : ''}
                ${cs.failChecksCount > 0 ? `<span class="badge badge-rose">${icon('alert', 11)} ${cs.failChecksCount} F</span>` : ''}
              </div>
              <div class="col-card-foot">
                <button type="button" class="btn btn-secondary btn-xs" data-open-client-btn="${cs.client.id}">${icon('factory', 12)} Profil Client</button>
                <button type="button" class="btn btn-primary btn-xs" data-client-add-bon="${cs.client.id}">${icon('plus', 12)} Bon</button>
                <button type="button" class="btn btn-success btn-xs" data-client-pay="${cs.client.id}" data-client-bal="${cs.receivableBalance}">${icon('wallet', 12)} Encaisser</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}

      <div class="card">
        <div class="card-head">
          <div>
            <h3>${icon('receipt', 15)} Bons de Réception Lait Frais — ${esc(formatMonthLabel(month))} (${monthSales.length})</h3>
            <span class="card-sub">Imprimez le Bon de Réception officiel (AR / FR) depuis chaque ligne</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" id="bonsReceptionTable">
            <thead>
              <tr>
                <th>Date Récept.</th>
                <th>Client / Laiterie</th>
                <th>N° Bon / N° OL</th>
                <th>Dépotage</th>
                <th class="num">Accepté (L)</th>
                <th class="num">Rejeté (L)</th>
                <th>Labo (DS / MG / H2O)</th>
                <th>Citerne</th>
                <th class="num">Montant (TND)</th>
                <th class="num" style="width:130px">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${monthSales.length === 0 ? `
                <tr><td colspan="10" class="empty-cell">Aucun Bon de Réception enregistré sur ce mois.</td></tr>
              ` : monthSales.map(s => renderBonRow(s, s.clientId ? clientById.get(s.clientId) : undefined)).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  (container.querySelector('#btnNewClient') as HTMLElement).onclick = () => openClientFormModal();
  const emptyBtn = container.querySelector('#btnEmptyNewClient') as HTMLElement | null;
  if (emptyBtn) emptyBtn.onclick = () => openClientFormModal();
  (container.querySelector('#btnNewBonReception') as HTMLElement).onclick = () => openBonReceptionModal();

  container.querySelectorAll('[data-open-client]').forEach(el => {
    (el as HTMLElement).onclick = () => {
      state.profileClientId = parseInt((el as HTMLElement).dataset.openClient || '', 10);
      renderClientsScreen(container);
    };
  });
  container.querySelectorAll('[data-open-client-btn]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      state.profileClientId = parseInt((el as HTMLElement).dataset.openClientBtn || '', 10);
      renderClientsScreen(container);
    };
  });
  container.querySelectorAll('[data-client-add-bon]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      const id = parseInt((el as HTMLElement).dataset.clientAddBon || '', 10);
      openBonReceptionModal({ defaultClientId: id });
    };
  });
  container.querySelectorAll('[data-client-pay]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      const id = parseInt((el as HTMLElement).dataset.clientPay || '', 10);
      const bal = parseFloat((el as HTMLElement).dataset.clientBal || '0') || 0;
      openClientPaymentModal(id, bal);
    };
  });

  wireBonRowActions(container, monthSales, clientById);
}

function renderBonRow(s: MilkSale, client?: Client): string {
  const lab = [
    renderLabPill('DS', s.density, s.densityStatus),
    renderLabPill('MG', s.fatPercent, s.fatStatus),
    renderLabPill('H2O', s.waterPercent, s.waterStatus),
  ].filter(Boolean).join(' ');

  const flags = [
    s.dockBay ? `Quai ${s.dockBay}` : '',
    s.tankFillLevel ? `Niv:${s.tankFillLevel}` : '',
    s.fullCleaning ? 'Nett.✓' : '',
    s.rinsing ? 'Rinç.✓' : '',
  ].filter(Boolean).join(' · ');

  return `
    <tr>
      <td><strong>${esc(s.date)}</strong>${s.tank ? `<div class="sub-cell">${esc(s.tank)}</div>` : ''}</td>
      <td>
        ${client
          ? `<a href="#" class="link-strong" data-jump-client="${client.id}">${esc(client.name)}</a>`
          : `<strong>${esc(s.buyerName)}</strong>`}
        ${s.supplierCode ? `<div class="sub-cell">Frn: ${esc(s.supplierCode)}</div>` : ''}
      </td>
      <td>
        <strong>${s.bonNumber ? `N° ${esc(s.bonNumber)}` : '—'}</strong>
        ${s.olNumber ? `<div class="sub-cell">OL: ${esc(s.olNumber)}</div>` : ''}
      </td>
      <td class="muted">${s.unloadStartTime || s.unloadEndTime ? `${esc(s.unloadStartTime || '?')} → ${esc(s.unloadEndTime || '?')}` : '—'}</td>
      <td class="num"><strong>${fmtL(s.liters)} L</strong></td>
      <td class="num ${s.rejectedLiters ? 'text-rose' : 'muted'}">${s.rejectedLiters ? `${fmtL(s.rejectedLiters)} L` : '—'}</td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap">${lab || '<span class="muted">—</span>'}</div></td>
      <td class="sub-cell">${esc(flags || '—')}</td>
      <td class="num text-emerald"><strong>${fmtTnd(s.totalAmount)}</strong></td>
      <td class="num actions-cell">
        <button type="button" class="btn btn-secondary btn-xs" data-print-bon="${s.id}" title="Imprimer Bon de Réception PDF" aria-label="Imprimer Bon">${icon('printer', 13)}</button>
        <button type="button" class="btn btn-ghost btn-xs" data-edit-bon="${s.id}" title="Modifier" aria-label="Modifier">${icon('edit', 13)}</button>
        <button type="button" class="btn btn-ghost btn-xs" data-del-bon="${s.id}" title="Supprimer" aria-label="Supprimer">${icon('trash', 13)}</button>
      </td>
    </tr>
  `;
}

function wireBonRowActions(
  container: HTMLElement,
  sales: MilkSale[],
  clientById: Map<number, Client>
): void {
  const byId = new Map(sales.map(s => [s.id!, s]));

  container.querySelectorAll('[data-jump-client]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      state.profileClientId = parseInt((el as HTMLElement).dataset.jumpClient || '', 10);
      renderClientsScreen(container);
    };
  });

  container.querySelectorAll('[data-print-bon]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.printBon || '', 10);
      const sale = byId.get(id);
      if (!sale) return;
      const client = sale.clientId ? clientById.get(sale.clientId) : undefined;
      openPdfPreview(
        `Bon de Réception N° ${sale.bonNumber || sale.id} — ${client?.name || sale.buyerName}`,
        `bon_reception_${sale.bonNumber || sale.id}_${sale.date}.pdf`,
        (lang) => buildBonReceptionPDFHTML(sale, { client, settings: state.snapshot.settings, lang }),
        'fr'
      );
    };
  });

  container.querySelectorAll('[data-edit-bon]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.editBon || '', 10);
      const sale = byId.get(id);
      if (sale) openBonReceptionModal({ existing: sale });
    };
  });

  container.querySelectorAll('[data-del-bon]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const id = parseInt((btn as HTMLElement).dataset.delBon || '', 10);
      if (id && await showConfirm('Supprimer Bon', 'Supprimer définitivement ce Bon de Réception ?')) {
        await db.sales.delete(id);
        await reloadSnapshot();
        showToast('Bon de Réception supprimé.');
      }
    };
  });
}

function renderClientProfile(container: HTMLElement, clientId: number): void {
  const { snapshot, month } = state;
  const client = snapshot.clients.find(c => c.id === clientId);
  if (!client) {
    state.profileClientId = null;
    renderClientsDirectory(container);
    return;
  }

  const a = computeMonthlyAnalytics(month, snapshot, null);
  const cs = a.clientStats.find(x => x.client.id === clientId);
  const clientSales = snapshot.sales
    .filter(s =>
      (s.clientId === clientId || (!s.clientId && s.buyerName.trim().toLowerCase() === client.name.trim().toLowerCase())) &&
      s.date.startsWith(month)
    )
    .sort((x, y) => y.date.localeCompare(x.date));

  const clientPays = snapshot.clientPayments
    .filter(p => p.clientId === clientId && p.date.startsWith(month))
    .sort((x, y) => y.date.localeCompare(x.date));

  const clientById = new Map([[client.id!, client]]);
  const receivable = cs?.receivableBalance || 0;

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="profile-topbar">
        <button type="button" class="btn btn-ghost btn-sm" id="btnBackToClients">${icon('arrowLeft', 14)} Tous les clients</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="clProfNewBonBtn">${icon('receipt', 14)} + Bon de Réception</button>
          <button type="button" class="btn btn-success btn-sm" id="clProfPayBtn">${icon('wallet', 14)} Encaisser Paiement</button>
          <button type="button" class="btn btn-secondary btn-sm" id="clProfPdfBtn">${icon('printer', 14)} Relevé Mensuel PDF</button>
          <button type="button" class="btn btn-ghost btn-sm" id="clProfEditBtn">${icon('edit', 14)} Modifier</button>
          <button type="button" class="btn btn-ghost btn-sm text-rose" id="clProfDelBtn" aria-label="Supprimer">${icon('trash', 14)}</button>
        </div>
      </div>

      <div class="profile-hero">
        <div class="profile-avatar">${icon('factory', 24)}</div>
        <div class="profile-info">
          <div class="profile-title-row">
            <h1 id="profileClientName">${esc(client.name)}</h1>
            ${client.shortCode ? `<span class="badge badge-teal">${esc(client.shortCode)}</span>` : ''}
            ${client.supplierCode ? `<span class="badge badge-slate">Code Frn: ${esc(client.supplierCode)}</span>` : ''}
          </div>
          <div class="profile-meta">
            <span>${icon('wallet', 13)} Tarif négocié : <strong>${(client.defaultPricePerLiter ?? snapshot.settings.sellPricePerLiter).toFixed(3)} TND/L</strong></span>
            ${client.contactPerson ? `<span>${icon('user', 13)} ${esc(client.contactPerson)}</span>` : ''}
            ${client.phone ? `<span>${icon('phone', 13)} ${esc(client.phone)}</span>` : ''}
            ${client.address ? `<span>${icon('mapPin', 13)} ${esc(client.address)}</span>` : ''}
            ${client.notes ? `<span>${esc(client.notes)}</span>` : ''}
          </div>
        </div>
        <div class="profile-balance-box ${receivable > 0 ? 'box-amber' : 'box-emerald'}">
          <div class="pbb-label">Solde à Encaisser (Créance Client)</div>
          <div class="pbb-val" id="profileClientReceivable">${fmtTnd(receivable)} TND</div>
          <div class="pbb-sub">Facturé mois : <strong>${fmtTnd(cs?.totalBilled || 0)}</strong> · Reçu : <strong>${fmtTnd(cs?.totalPaid || 0)}</strong></div>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label">${icon('milk', 14)} Lait Livré (${esc(formatMonthLabel(month))})</div>
          <div class="kpi-value">${fmtL(cs?.acceptedLiters || 0)} L</div>
          <div class="kpi-meta">
            <span>${cs?.bonsCount || 0} Bon(s)</span>
            ${(cs?.rejectedLiters || 0) > 0 ? `<span class="badge badge-rose">Rejeté: ${fmtL(cs!.rejectedLiters)} L (${cs!.rejectionPct}%)</span>` : '<span class="badge badge-emerald">0 L rejeté</span>'}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('receipt', 14)} Facturé ce Mois</div>
          <div class="kpi-value">${fmtTnd(cs?.totalBilled || 0)} TND</div>
          <div class="kpi-foot">Marge estimée : <strong class="text-emerald">+${fmtTnd(round3((cs?.totalBilled || 0) - (cs?.acceptedLiters || 0) * snapshot.settings.pricePerLiter))} TND</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('wallet', 14)} Paiements Reçus</div>
          <div class="kpi-value text-emerald">${fmtTnd(cs?.totalPaid || 0)} TND</div>
          <div class="kpi-foot">${clientPays.length} règlement(s) sur ${esc(formatMonthLabel(month))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('flask', 14)} Moyennes Labo Usine</div>
          <div class="kpi-value" style="font-size:17px">
            DS ${cs?.avgDensity ?? '—'} · MG ${cs?.avgFat ?? '—'}
          </div>
          <div class="kpi-meta">
            <span>H2O moy: <strong>${cs?.avgWater !== undefined ? `${cs.avgWater}%` : '—'}</strong></span>
            ${(cs?.failChecksCount || 0) > 0 ? `<span class="badge badge-rose">${cs!.failChecksCount} contrôle(s) F</span>` : '<span class="badge badge-emerald">Labo conforme</span>'}
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>${icon('receipt', 15)} Bons de Réception — ${esc(formatMonthLabel(month))} (${clientSales.length})</h3>
            <span class="card-sub">Contrôle complet quantités, dépotage et analyses DS / MG / H2O</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" id="clientProfileBonsTable">
            <thead>
              <tr>
                <th>Date Récept.</th>
                <th>Client</th>
                <th>N° Bon / OL</th>
                <th>Dépotage</th>
                <th class="num">Accepté</th>
                <th class="num">Rejeté</th>
                <th>Labo (DS / MG / H2O)</th>
                <th>Citerne</th>
                <th class="num">Montant</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${clientSales.length === 0 ? `
                <tr><td colspan="10" class="empty-cell">Aucun Bon de Réception pour ${esc(client.name)} sur ce mois.</td></tr>
              ` : clientSales.map(s => renderBonRow(s, client)).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>${icon('wallet', 15)} Règlements Reçus — ${esc(formatMonthLabel(month))} (${clientPays.length})</h3>
            <span class="card-sub">Virements, chèques et espèces encaissés de ${esc(client.name)}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Mode</th>
                <th>Référence</th>
                <th>Note</th>
                <th class="num">Montant (TND)</th>
                <th class="num"></th>
              </tr>
            </thead>
            <tbody>
              ${clientPays.length === 0 ? `
                <tr><td colspan="6" class="empty-cell">Aucun paiement enregistré sur ce mois.</td></tr>
              ` : clientPays.map(p => `
                <tr>
                  <td>${esc(p.date)}</td>
                  <td><span class="badge badge-slate">${esc(p.method)}</span></td>
                  <td><strong>${esc(p.reference || '—')}</strong></td>
                  <td class="muted">${esc(p.note || '')}</td>
                  <td class="num text-emerald"><strong>${fmtTnd(p.amount)}</strong></td>
                  <td class="num"><button type="button" class="btn btn-ghost btn-xs" data-del-cp="${p.id}" aria-label="Supprimer">${icon('trash', 13)}</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  (container.querySelector('#btnBackToClients') as HTMLElement).onclick = () => {
    state.profileClientId = null;
    renderClientsScreen(container);
  };
  (container.querySelector('#clProfNewBonBtn') as HTMLElement).onclick = () => openBonReceptionModal({ defaultClientId: clientId });
  (container.querySelector('#clProfPayBtn') as HTMLElement).onclick = () => openClientPaymentModal(clientId, receivable);
  (container.querySelector('#clProfEditBtn') as HTMLElement).onclick = () => openClientFormModal(client);
  (container.querySelector('#clProfPdfBtn') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Relevé Client — ${client.name} (${formatMonthLabel(month)})`,
      `releve_client_${client.shortCode || client.id}_${month}.pdf`,
      (lang) => buildClientMonthlyPDFHTML(client, clientSales, clientPays, { month, settings: snapshot.settings, lang }),
      'fr'
    );
  };
  (container.querySelector('#clProfDelBtn') as HTMLElement).onclick = async () => {
    if (await showConfirm('Supprimer Client', `Supprimer ${client.name} ? Les bons existants resteront dans l'historique.`)) {
      await db.clients.delete(clientId);
      state.profileClientId = null;
      await reloadSnapshot();
      showToast('Client supprimé.');
    }
  };

  container.querySelectorAll('[data-del-cp]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const id = parseInt((btn as HTMLElement).dataset.delCp || '', 10);
      if (id && await showConfirm('Supprimer règlement', 'Supprimer ce paiement client ?')) {
        await db.clientPayments.delete(id);
        await reloadSnapshot();
        showToast('Règlement supprimé.');
      }
    };
  });

  wireBonRowActions(container, clientSales, clientById);
}
