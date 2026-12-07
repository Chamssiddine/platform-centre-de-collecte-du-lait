import { db } from '../db.js';
import {
  computeMonthlyAnalytics,
  computeProducerMonthStatement,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round2,
} from '../engine.js';
import {
  buildEmargementPDFHTML,
  buildMonthlyStatementPDFHTML,
  buildRouteSheetPDFHTML,
  openPdfPreview,
} from '../export.js';
import { icon } from '../icons.js';
import {
  navigate,
  openProducerProfile,
  reloadSnapshot,
  state,
} from '../state.js';
import {
  esc,
  openCollectorFormModal,
  openPayDebtModal,
  openProducerFormModal,
  showConfirm,
  showToast,
} from '../ui.js';

export function renderCollectorsScreen(container: HTMLElement): void {
  if (state.profileCollectorId !== null) {
    renderCollectorProfile(container, state.profileCollectorId);
    return;
  }
  renderCollectorDirectory(container);
}

function renderCollectorDirectory(container: HTMLElement): void {
  const { snapshot, month } = state;
  const analytics = computeMonthlyAnalytics(month, snapshot, null);
  const statsById = new Map(analytics.collectorStats.map(cs => [cs.collector.id!, cs]));

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Collecteurs & Tournées</h1>
          <p class="screen-sub">${snapshot.collectors.length} collecteur(s) · ${esc(formatMonthLabel(month))} · Cliquez sur un collecteur pour son profil complet</p>
        </div>
        <button type="button" class="btn btn-primary" id="btnNewCollectorDir">${icon('plus', 15)} Nouveau Collecteur</button>
      </div>

      ${snapshot.collectors.length === 0 ? `
        <div class="card" style="padding:40px;text-align:center">
          <p class="muted">Aucun collecteur enregistré. Ajoutez-en un ou importez votre fichier Excel.</p>
          <button type="button" class="btn btn-primary" id="btnEmptyAddCol">${icon('truck', 15)} Ajouter un Collecteur</button>
        </div>
      ` : `
        <div class="collector-cards-grid">
          ${snapshot.collectors.map(col => {
            const cs = statsById.get(col.id!);
            const pct = cs?.dockVsProducerPct || 0;
            const badgeCls = Math.abs(pct) >= 5 ? 'badge-rose' : Math.abs(pct) >= 2 ? 'badge-amber' : 'badge-emerald';
            return `
              <div class="collector-card" data-open-col-card="${col.id}">
                <div class="col-card-head">
                  <div>
                    <h3>${icon('truck', 15, 'muted')} ${esc(col.name)}</h3>
                    <div class="sub-cell">${esc(col.zone || 'Tournée générale')}${col.truckPlate ? ` · ${esc(col.truckPlate)}` : ''}</div>
                  </div>
                  <span class="badge badge-slate">${cs?.activeProducerCount || 0}/${cs?.producerCount || 0} prod.</span>
                </div>
                <div class="col-card-metrics">
                  <div>
                    <span class="cm-label">Lait Producteurs</span>
                    <strong>${fmtL(cs?.producerLiters || 0)} L</strong>
                  </div>
                  <div>
                    <span class="cm-label">Débitmètre Quai</span>
                    <strong>${fmtL(cs?.dockFlowmeterLiters || 0)} L</strong>
                  </div>
                  <div>
                    <span class="cm-label">Écart</span>
                    ${cs && cs.dockFlowmeterLiters > 0
                      ? `<span class="badge ${badgeCls}">${cs.dockVsProducerDiff >= 0 ? '+' : ''}${fmtL(cs.dockVsProducerDiff)} L (${pct}%)</span>`
                      : '<span class="muted">—</span>'}
                  </div>
                  <div>
                    <span class="cm-label">Crédits → M+1</span>
                    <strong class="text-rose">${fmtTnd(cs?.totalCredit || 0)} TND</strong>
                  </div>
                </div>
                <div class="col-card-foot">
                  <button type="button" class="btn btn-secondary btn-xs" data-open-col-prof="${col.id}">${icon('user', 12)} Profil Complet</button>
                  <button type="button" class="btn btn-ghost btn-xs" data-go-col-saisie="${col.id}">${icon('clipboard', 12)} Saisie 3J</button>
                  <button type="button" class="btn btn-ghost btn-xs" data-col-route-pdf="${col.id}">${icon('printer', 12)} Feuille 3J</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;

  const addBtn = container.querySelector('#btnNewCollectorDir') as HTMLElement | null;
  if (addBtn) addBtn.onclick = () => openCollectorFormModal();
  const emptyAdd = container.querySelector('#btnEmptyAddCol') as HTMLElement | null;
  if (emptyAdd) emptyAdd.onclick = () => openCollectorFormModal();

  container.querySelectorAll('[data-open-col-prof]').forEach(btn => {
    (btn as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      state.profileCollectorId = parseInt((btn as HTMLElement).dataset.openColProf || '', 10);
      renderCollectorsScreen(container);
    };
  });

  container.querySelectorAll('[data-open-col-card]').forEach(card => {
    (card as HTMLElement).onclick = () => {
      state.profileCollectorId = parseInt((card as HTMLElement).dataset.openColCard || '', 10);
      renderCollectorsScreen(container);
    };
  });

  container.querySelectorAll('[data-go-col-saisie]').forEach(btn => {
    (btn as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      const id = parseInt((btn as HTMLElement).dataset.goColSaisie || '', 10);
      state.selectedCollectorId = id;
      state.entryMode = '3day';
      navigate('collecte');
    };
  });

  container.querySelectorAll('[data-col-route-pdf]').forEach(btn => {
    (btn as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      const id = parseInt((btn as HTMLElement).dataset.colRoutePdf || '', 10);
      const col = snapshot.collectors.find(c => c.id === id);
      if (!col) return;
      const prods = snapshot.producers.filter(p => p.collectorId === id);
      openPdfPreview(
        `Feuille de Route 3 Jours — ${col.name}`,
        `feuille_route_${col.name}.pdf`,
        (lang) => buildRouteSheetPDFHTML(col, prods, snapshot.settings, lang),
        snapshot.settings.defaultPdfLang || 'ar'
      );
    };
  });
}

function renderCollectorProfile(container: HTMLElement, collectorId: number): void {
  const { snapshot, month } = state;
  const col = snapshot.collectors.find(c => c.id === collectorId);
  if (!col) {
    state.profileCollectorId = null;
    renderCollectorDirectory(container);
    return;
  }

  const analytics = computeMonthlyAnalytics(month, snapshot, collectorId);
  const cs = analytics.collectorStats[0];
  const colProds = snapshot.producers
    .filter(p => p.collectorId === collectorId)
    .sort((a, b) => {
      const na = parseInt(a.code || '', 10);
      const nb = parseInt(b.code || '', 10);
      if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
      return a.name.localeCompare(b.name);
    });
  const statements = colProds.map(p =>
    computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings, snapshot.payouts || [])
  );
  const colDocks = snapshot.dockMeasurements
    .filter(m => m.collectorId === collectorId && m.date.startsWith(month))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const pct = cs?.dockVsProducerPct || 0;
  const pctClass = Math.abs(pct) >= 5 ? 'box-rose' : Math.abs(pct) >= 2 ? 'box-amber' : 'box-emerald';

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="profile-topbar">
        <button type="button" class="btn btn-ghost btn-sm" id="btnBackToCols">${icon('arrowLeft', 14)} Tous les collecteurs</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="colProfSaisieBtn">${icon('clipboard', 14)} Saisie 3 Jours</button>
          <button type="button" class="btn btn-secondary btn-sm" id="colProfRouteBtn">${icon('printer', 14)} Feuille Route 3J</button>
          <button type="button" class="btn btn-secondary btn-sm" id="colProfEmargBtn">${icon('wallet', 14)} Feuille d'Émargement</button>
          <button type="button" class="btn btn-secondary btn-sm" id="colProfPdfBtn">${icon('fileSpreadsheet', 14)} Relevé Mensuel (AR/FR)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="colProfAddProdBtn">${icon('plus', 14)} Producteur</button>
          <button type="button" class="btn btn-ghost btn-sm" id="colProfEditBtn">${icon('edit', 14)} Modifier</button>
          <button type="button" class="btn btn-ghost btn-sm text-rose" id="colProfDelBtn" aria-label="Supprimer">${icon('trash', 14)}</button>
        </div>
      </div>

      <div class="profile-hero">
        <div class="profile-avatar">${icon('truck', 24)}</div>
        <div class="profile-info">
          <div class="profile-title-row">
            <h1 id="profileColName">${esc(col.name)}</h1>
            ${col.zone ? `<span class="badge badge-teal">${icon('mapPin', 11)} ${esc(col.zone)}</span>` : ''}
            ${col.truckPlate ? `<span class="badge badge-slate">${esc(col.truckPlate)}</span>` : ''}
          </div>
          <div class="profile-meta">
            ${col.phone ? `<span>${icon('phone', 13)} ${esc(col.phone)}</span>` : ''}
            <span>${icon('users', 13)} <strong>${colProds.length}</strong> producteurs rattachés (${cs?.activeProducerCount || 0} actifs)</span>
            ${col.notes ? `<span>${esc(col.notes)}</span>` : ''}
          </div>
        </div>
        <div class="profile-balance-box ${pctClass}">
          <div class="pbb-label">Réconciliation Quai (${esc(formatMonthLabel(month))})</div>
          <div class="pbb-val">${cs && cs.dockFlowmeterLiters > 0 ? `${cs.dockVsProducerDiff >= 0 ? '+' : ''}${fmtL(cs.dockVsProducerDiff)} L (${pct}%)` : 'Aucune mesure'}</div>
          <div class="pbb-sub">Débitmètre : <strong>${fmtL(cs?.dockFlowmeterLiters || 0)} L</strong> · Producteurs : <strong>${fmtL(cs?.producerLiters || 0)} L</strong></div>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label">${icon('milk', 14)} Lait Producteurs</div>
          <div class="kpi-value">${fmtL(cs?.producerLiters || 0)} L</div>
          <div class="kpi-meta">
            <span class="badge badge-amber">${icon('sun', 11)} ${fmtL(cs?.matinLiters || 0)} L</span>
            <span class="badge badge-indigo">${icon('moon', 11)} ${fmtL(cs?.soirLiters || 0)} L</span>
          </div>
          <div class="kpi-foot">Valeur : <strong>${fmtTnd(cs?.totalMilkAmount || 0)} TND</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('gauge', 14)} Débitmètre vs Déclaré</div>
          <div class="kpi-value">${fmtL(cs?.dockFlowmeterLiters || 0)} L</div>
          <div class="kpi-meta">
            <span>Déclaré collecteur : <strong>${fmtL(cs?.collectorDeclaredLiters || 0)} L</strong></span>
          </div>
          <div class="kpi-foot">${colDocks.length} réception(s) au quai ce mois</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('wheat', 14)} Aliments & Avances</div>
          <div class="kpi-value">${(cs?.bags5n || 0) + (cs?.bags7n || 0)} sacs</div>
          <div class="kpi-meta">
            <span>5N: ${cs?.bags5n || 0} · 7N: ${cs?.bags7n || 0}</span>
          </div>
          <div class="kpi-foot">Aliment : ${fmtTnd(cs?.totalAliment || 0)} · Avance : ${fmtTnd(cs?.totalAvance || 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${icon('wallet', 14)} Reste & Crédits Tournée</div>
          <div class="kpi-value text-emerald">${fmtTnd(cs?.totalReste || 0)} TND</div>
          <div class="kpi-meta">
            <span>Crédits → M+1 : <strong class="text-rose">${fmtTnd(cs?.totalCredit || 0)} TND</strong></span>
          </div>
          <div class="kpi-foot">Encaissé : <strong>${fmtTnd(cs?.totalPayments || 0)} TND</strong></div>
        </div>
      </div>

      <!-- Collector's Producers Table -->
      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>${icon('users', 15)} Producteurs de ${esc(col.name)} (${statements.length})</h3>
            <span class="card-sub">Bilan mensuel individuel sur ${esc(formatMonthLabel(month))}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="num">Code</th>
                <th>Producteur</th>
                <th class="num">Litres</th>
                <th class="num">5N / 7N</th>
                <th class="num">Avance</th>
                <th class="num">Dette</th>
                <th class="num">Reste</th>
                <th class="num">Crédit → M+1</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${statements.length === 0 ? `
                <tr><td colspan="9" class="empty-cell">Aucun producteur rattaché à ce collecteur.</td></tr>
              ` : statements.map(st => `
                <tr>
                  <td class="num muted">${esc(st.producer.code || '—')}</td>
                  <td><a href="#" class="link-strong" data-cp-prod="${st.producer.id}">${esc(st.producer.name)}</a></td>
                  <td class="num"><strong>${fmtL(st.liters)} L</strong></td>
                  <td class="num">${st.bags5n || st.bags7n ? `${st.bags5n}/${st.bags7n}` : '—'}</td>
                  <td class="num">${st.avanceAmount > 0 ? fmtTnd(st.avanceAmount) : '—'}</td>
                  <td class="num text-amber">${st.effectiveDebt > 0 ? fmtTnd(st.effectiveDebt) : '—'}</td>
                  <td class="num text-emerald"><strong>${st.reste > 0 ? fmtTnd(st.reste) : '—'}</strong></td>
                  <td class="num ${st.credit > 0 ? 'cell-credit' : ''}">${st.credit > 0 ? fmtTnd(st.credit) : '—'}</td>
                  <td class="num actions-cell">
                    <button type="button" class="btn btn-secondary btn-xs" data-cp-prod="${st.producer.id}">${icon('user', 12)} Profil</button>
                    <button type="button" class="btn btn-success btn-xs" data-cp-pay="${st.producer.id}" title="Payer dette">${icon('wallet', 12)}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Dock Measurements History for this Collector -->
      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>${icon('gauge', 15)} Réceptions Quai — Débitmètre vs Déclaré (${colDocks.length})</h3>
            <span class="card-sub">Contrôle des quantités livrées au centre par ${esc(col.name)}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Créneau</th>
                <th class="num">Débitmètre (L)</th>
                <th class="num">Déclaré (L)</th>
                <th class="num">Écart</th>
                <th class="num">Temp / Densité</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              ${colDocks.length === 0 ? `
                <tr><td colspan="7" class="empty-cell">Aucune mesure au quai pour ce collecteur sur ce mois.</td></tr>
              ` : colDocks.map(m => {
                const diff = m.collectorDeclaredLiters !== undefined ? round2(m.flowmeterLiters - m.collectorDeclaredLiters) : null;
                const dPct = diff !== null && m.collectorDeclaredLiters ? round2((diff / m.collectorDeclaredLiters) * 100) : 0;
                const cls = diff === null ? '' : Math.abs(dPct) >= 5 ? 'badge-rose' : Math.abs(dPct) >= 2 ? 'badge-amber' : 'badge-emerald';
                return `
                  <tr>
                    <td>${esc(m.date)} <span class="muted">${esc(m.time)}</span></td>
                    <td><span class="badge ${m.shift === 'matin' ? 'badge-amber' : 'badge-indigo'}">${icon(m.shift === 'matin' ? 'sun' : 'moon', 11)} ${m.shift === 'matin' ? 'Matin' : 'Soir'}</span></td>
                    <td class="num"><strong>${fmtL(m.flowmeterLiters)} L</strong></td>
                    <td class="num">${m.collectorDeclaredLiters !== undefined ? `${fmtL(m.collectorDeclaredLiters)} L` : '—'}</td>
                    <td class="num">${diff !== null ? `<span class="badge ${cls}">${diff >= 0 ? '+' : ''}${fmtL(diff)} L (${dPct}%)</span>` : '—'}</td>
                    <td class="num muted">${m.temperature ? `${m.temperature}°C` : '—'} ${m.density ? `· ${m.density}` : ''}</td>
                    <td class="muted">${esc(m.note || '')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  (container.querySelector('#btnBackToCols') as HTMLElement).onclick = () => {
    state.profileCollectorId = null;
    renderCollectorsScreen(container);
  };
  (container.querySelector('#colProfSaisieBtn') as HTMLElement).onclick = () => {
    state.selectedCollectorId = collectorId;
    state.entryMode = '3day';
    navigate('collecte');
  };
  (container.querySelector('#colProfRouteBtn') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Feuille de Route 3 Jours — ${col.name}`,
      `feuille_route_${col.name}.pdf`,
      (lang) => buildRouteSheetPDFHTML(col, colProds, snapshot.settings, lang),
      snapshot.settings.defaultPdfLang || 'ar'
    );
  };
  (container.querySelector('#colProfEmargBtn') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Feuille d'Émargement — ${col.name} (${formatMonthLabel(month)})`,
      `emargement_${month}_${col.name}.pdf`,
      (lang) => buildEmargementPDFHTML(statements, { month, collectorName: col.name, settings: snapshot.settings, payouts: snapshot.payouts || [], lang }),
      snapshot.settings.defaultPdfLang || 'ar'
    );
  };
  (container.querySelector('#colProfPdfBtn') as HTMLElement).onclick = () => {
    openPdfPreview(
      `Relevé Mensuel — ${col.name} (${formatMonthLabel(month)})`,
      `releve_${month}_${col.name}.pdf`,
      (lang) => buildMonthlyStatementPDFHTML(statements, { month, collectorName: col.name, settings: snapshot.settings, lang }),
      snapshot.settings.defaultPdfLang || 'ar'
    );
  };
  (container.querySelector('#colProfAddProdBtn') as HTMLElement).onclick = () => openProducerFormModal(undefined, collectorId);
  (container.querySelector('#colProfEditBtn') as HTMLElement).onclick = () => openCollectorFormModal(col);
  (container.querySelector('#colProfDelBtn') as HTMLElement).onclick = async () => {
    if (await showConfirm('Supprimer Collecteur', `Supprimer ${col.name} ? Ses producteurs deviendront "Direct".`)) {
      for (const p of colProds) {
        await db.producers.put({ ...p, collectorId: null });
      }
      await db.collectors.delete(collectorId);
      state.profileCollectorId = null;
      await reloadSnapshot();
      showToast('Collecteur supprimé.');
    }
  };

  container.querySelectorAll('[data-cp-prod]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const id = parseInt((el as HTMLElement).dataset.cpProd || '', 10);
      if (id) openProducerProfile(id);
    };
  });
  container.querySelectorAll('[data-cp-pay]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.cpPay || '', 10);
      if (id) openPayDebtModal(id, month);
    };
  });
}
