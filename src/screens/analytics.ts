import {
  computeMonthlyAnalytics,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round2,
} from '../engine.js';
import { icon } from '../icons.js';
import { openGuidesMenuModal } from '../guides.js';
import { enterDemoMode } from '../seed.js';
import {
  navigate,
  openClientProfile,
  openCollectorProfile,
  openProducerProfile,
  reloadSnapshot,
  state,
} from '../state.js';
import {
  esc,
  openImportExcelModal,
  openPayDebtModal,
  showToast,
} from '../ui.js';
import type { DailySeriesPoint } from '../types.js';

function renderDailySvgChart(series: DailySeriesPoint[]): string {
  const maxVal = Math.max(10, ...series.map(d => Math.max(d.totalLiters, d.dockLiters)));
  const width = 760;
  const height = 212;
  const padL = 42;
  const padR = 12;
  const padT = 14;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const step = plotW / Math.max(1, series.length);
  const barW = Math.max(6, Math.min(18, step * 0.66));

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(frac => {
    const y = padT + plotH * (1 - frac);
    const val = Math.round(maxVal * frac);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E6E9E2" stroke-dasharray="3,3" />
      <text x="${padL - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#5C6B66">${val}</text>
    `;
  }).join('');

  const bars = series.map((pt, i) => {
    const cx = padL + i * step + step / 2;
    const x = cx - barW / 2;
    const matinH = (pt.matinLiters / maxVal) * plotH;
    const soirH = (pt.soirLiters / maxVal) * plotH;
    const matinY = padT + plotH - matinH;
    const soirY = matinY - soirH;
    const showLabel = pt.day === 1 || pt.day % 3 === 0 || pt.day === series.length;

    return `
      <g class="chart-bar-group">
        <title>Jour ${pt.day} (${pt.date}) · Matin: ${fmtL(pt.matinLiters)} L · Soir: ${fmtL(pt.soirLiters)} L · Total: ${fmtL(pt.totalLiters)} L${pt.dockLiters > 0 ? ` · Débitmètre: ${fmtL(pt.dockLiters)} L` : ''}</title>
        ${matinH > 0 ? `<rect x="${x.toFixed(1)}" y="${matinY.toFixed(1)}" width="${barW.toFixed(1)}" height="${matinH.toFixed(1)}" rx="2" fill="#D97706" />` : ''}
        ${soirH > 0 ? `<rect x="${x.toFixed(1)}" y="${soirY.toFixed(1)}" width="${barW.toFixed(1)}" height="${soirH.toFixed(1)}" rx="2" fill="#4F46E5" />` : ''}
        ${showLabel ? `<text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10.5" fill="#5C6B66">${pt.day}</text>` : ''}
      </g>
    `;
  }).join('');

  const dockPts = series
    .map((pt, i) => {
      if (pt.dockLiters <= 0) return null;
      const cx = padL + i * step + step / 2;
      const y = padT + plotH - (pt.dockLiters / maxVal) * plotH;
      return `${cx.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean) as string[];

  const dockOverlay = dockPts.length >= 2
    ? `<polyline fill="none" stroke="#0D6E64" stroke-width="2" points="${dockPts.join(' ')}" />
       ${dockPts.map(p => {
         const [cx, cy] = p.split(',');
         return `<circle cx="${cx}" cy="${cy}" r="3" fill="#0D6E64" stroke="#FFFFFF" stroke-width="1.3" />`;
       }).join('')}`
    : '';

  return `
    <svg viewBox="0 0 ${width} ${height}" class="analytics-svg" role="img" aria-label="Collecte quotidienne Matin et Soir">
      ${gridLines}
      ${bars}
      ${dockOverlay}
    </svg>
  `;
}

export function renderAnalyticsScreen(container: HTMLElement): void {
  const { snapshot, month, selectedCollectorId } = state;

  if (snapshot.collectors.length === 0 && snapshot.producers.length === 0) {
    container.innerHTML = `
      <div class="empty-hero">
        <div class="empty-hero-icon">${icon('milk', 28)}</div>
        <h2>Bienvenue dans Horizon Lait</h2>
        <p>
          Démarrez en important directement votre classeur Excel (ex: <strong>Novembre 2026-.xlsx</strong>)
          ou chargez le jeu de données de démonstration pour explorer les analyses, la saisie par 3 jours et les profils.
        </p>
        <div class="empty-hero-actions">
          <button type="button" class="btn btn-primary btn-lg" id="heroImportBtn">${icon('upload', 15)} Importer Excel (.xlsx)</button>
          <button type="button" class="btn btn-secondary btn-lg" id="heroDemoBtn">${icon('sparkles', 15)} Essayer le Mode Démo</button>
          <button type="button" class="btn btn-ghost btn-lg" id="heroGuideBtn">${icon('bookOpen', 15)} Guides</button>
          <button type="button" class="btn btn-ghost btn-lg" id="heroSettingsBtn">${icon('settings', 15)} Paramètres</button>
        </div>
      </div>
    `;
    (container.querySelector('#heroImportBtn') as HTMLElement).onclick = () => openImportExcelModal();
    (container.querySelector('#heroDemoBtn') as HTMLElement).onclick = async () => {
      await enterDemoMode(state.month, true);
      await reloadSnapshot();
      showToast('Mode Démo activé — vos données réelles restent intactes !');
    };
    (container.querySelector('#heroGuideBtn') as HTMLElement).onclick = () => openGuidesMenuModal();
    (container.querySelector('#heroSettingsBtn') as HTMLElement).onclick = () => navigate('settings');
    return;
  }

  const a = computeMonthlyAnalytics(month, snapshot, selectedCollectorId);
  const matinPct = a.totalLiters > 0 ? round2((a.matinLiters / a.totalLiters) * 100) : 0;
  const soirPct = a.totalLiters > 0 ? round2((a.soirLiters / a.totalLiters) * 100) : 0;
  const diffTone = Math.abs(a.dockVsProducerPct) >= 5
    ? 'text-rose'
    : Math.abs(a.dockVsProducerPct) >= 2
      ? 'text-amber'
      : 'text-emerald';

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Tableau Analytique</h1>
          <p class="screen-sub">${esc(formatMonthLabel(month))} · ${a.activeProducers} producteurs actifs sur ${a.totalProducers}</p>
        </div>
        <div class="pill-bar">
          <button type="button" class="pill ${selectedCollectorId === null ? 'active' : ''}" data-an-col="all">Tous (${snapshot.collectors.length})</button>
          ${snapshot.collectors.map(c => `
            <button type="button" class="pill ${selectedCollectorId === c.id ? 'active' : ''}" data-an-col="${c.id}">${esc(c.name)}</button>
          `).join('')}
        </div>
      </div>

      <!-- 6 KPI Cards -->
      <div class="kpi-grid">
        <div class="kpi-card kpi-teal">
          <div class="kpi-label">${icon('milk', 14)} Lait Collecté (Producteurs)</div>
          <div class="kpi-value" id="kpiTotalLiters">${fmtL(a.totalLiters)} L</div>
          <div class="kpi-meta">
            <span class="badge badge-amber">${icon('sun', 12)} ${fmtL(a.matinLiters)} L (${matinPct}%)</span>
            <span class="badge badge-indigo">${icon('moon', 12)} ${fmtL(a.soirLiters)} L (${soirPct}%)</span>
          </div>
          <div class="kpi-foot">Valeur achat : <strong>${fmtTnd(a.totalMilkCost)} TND</strong></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">${icon('gauge', 14)} Débitmètre vs Déclaré</div>
          <div class="kpi-value" id="kpiDockLiters">${fmtL(a.dockFlowmeterLiters)} L</div>
          <div class="kpi-meta">
            <span>Déclaré : <strong>${fmtL(a.collectorDeclaredLiters)} L</strong></span>
            <span class="${diffTone}" style="font-weight:700">Écart : ${a.dockVsProducerDiff >= 0 ? '+' : ''}${fmtL(a.dockVsProducerDiff)} L (${a.dockVsProducerPct}%)</span>
          </div>
          <div class="kpi-foot">
            <a href="#" class="link-inline" id="goQuaiLink">Ouvrir Quai & Débitmètre ${icon('arrowRight', 13)}</a>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">${icon('factory', 14)} Lait Vendu Usines</div>
          <div class="kpi-value" id="kpiSoldLiters">${fmtL(a.soldLiters)} L</div>
          <div class="kpi-meta">
            <span>CA : <strong>${fmtTnd(a.soldRevenue)} TND</strong></span>
            <span class="text-emerald" style="font-weight:700">Marge : +${fmtTnd(a.milkGrossMargin)} TND</span>
            ${a.rejectedSoldLiters > 0 ? `<span class="badge badge-rose">Rejeté: ${fmtL(a.rejectedSoldLiters)} L</span>` : ''}
          </div>
          <div class="tank-bar-wrap">
            <div class="tank-bar-label">
              <span>Cuve : ${fmtL(a.tankRemainingLiters)} L (${a.tankFillPct}%)</span>
              <a href="#" class="link-inline" id="goClientsLink">À encaisser : ${fmtTnd(a.totalClientReceivable)} TND ${icon('arrowRight', 12)}</a>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${a.tankFillPct}%"></div></div>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">${icon('wheat', 14)} Aliments 5N & 7N</div>
          <div class="kpi-value" id="kpiFeedTotal">${a.bags5n + a.bags7n} sacs</div>
          <div class="kpi-meta">
            <span class="badge badge-slate">5N : ${a.bags5n}</span>
            <span class="badge badge-slate">7N : ${a.bags7n}</span>
          </div>
          <div class="kpi-foot">CA : <strong>${fmtTnd(a.feedRevenue)} TND</strong> · Profit : <strong class="text-emerald">+${fmtTnd(a.feedProfit)} TND</strong></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">${icon('wallet', 14)} Reste à Payer (Producteurs)</div>
          <div class="kpi-value text-emerald" id="kpiReste">${fmtTnd(a.totalReste)} TND</div>
          <div class="kpi-meta">
            <span>Payé : <strong>${fmtTnd(a.totalRestePaid)}</strong> (${a.producersPaidCount}/${a.producersToPayCount})</span>
            <span>Caisse : <strong class="text-amber">${fmtTnd(a.totalResteUnpaid)} TND</strong></span>
          </div>
          <div class="kpi-foot">
            <a href="#" class="link-inline" id="goBilanLink">Ouvrir Paie & Émargement ${icon('arrowRight', 13)}</a>
          </div>
        </div>

        <div class="kpi-card kpi-rose">
          <div class="kpi-label">${icon('scale', 14)} Crédits → Mois Suivant</div>
          <div class="kpi-value text-rose" id="kpiCreditNext">${fmtTnd(a.totalCreditNextMonth)} TND</div>
          <div class="kpi-meta">
            <span>Dettes début mois : <strong>${fmtTnd(a.totalCarriedDebt)} TND</strong></span>
          </div>
          <div class="kpi-foot">Encaissé ce mois : <strong class="text-emerald">${fmtTnd(a.totalPayments)} TND</strong></div>
        </div>
      </div>

      <!-- Daily Chart + Business Alerts -->
      <div class="dashboard-2col">
        <div class="card">
          <div class="card-head">
            <div>
              <h3>Évolution Quotidienne — Matin vs Soir</h3>
              <span class="card-sub">Litres saisis par jour (1 → ${a.dailySeries.length}) et courbe Débitmètre Quai</span>
            </div>
            <div class="chart-legend">
              <span><i class="dot dot-amber"></i>Matin</span>
              <span><i class="dot dot-indigo"></i>Soir</span>
              <span><i class="dot dot-teal"></i>Débitmètre</span>
            </div>
          </div>
          <div class="chart-wrap">
            ${renderDailySvgChart(a.dailySeries)}
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3>Alertes & Points d'Attention</h3>
              <span class="card-sub">Écarts débitmètre, qualité usine, créances inactives</span>
            </div>
            <span class="badge ${a.alerts.length ? 'badge-rose' : 'badge-emerald'}">${a.alerts.length}</span>
          </div>
          <div class="alert-list" id="analyticsAlertsList">
            ${a.alerts.length === 0 ? `
              <div class="empty-inline">${icon('check', 15, 'text-emerald')} Aucune anomalie détectée sur ce mois.</div>
            ` : a.alerts.map(al => `
              <div class="alert-item alert-${al.severity}" ${al.targetId ? `data-alert-type="${al.actionType}" data-alert-id="${al.targetId}" style="cursor:pointer"` : ''}>
                <span class="alert-ico">${icon(al.severity === 'info' ? 'info' : 'alert', 16)}</span>
                <div>
                  <div class="alert-title">${esc(al.title)}</div>
                  <div class="alert-detail">${esc(al.detail)}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- Owner Executive Insights: Profitability, Lab Quality & Volume Forecast + Top 5 Producers -->
      <div class="dashboard-2col">
        <div class="card" id="ownerProfitCard">
          <div class="card-head">
            <div>
              <h3>${icon('chart', 15)} Rentabilité Direction & Qualité Usine</h3>
              <span class="card-sub">Marge nette combinée (Lait + Aliments − Rejets), cadence quotidienne et labo usine</span>
            </div>
            <span class="badge ${a.ownerMetrics.combinedNetProfit >= 0 ? 'badge-emerald' : 'badge-rose'}" id="ownerNetProfitBadge">
              ${a.ownerMetrics.combinedNetProfit >= 0 ? '+' : ''}${fmtTnd(a.ownerMetrics.combinedNetProfit)} TND
            </span>
          </div>
          <div class="kpi-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:0">
            <div class="kpi-card" style="padding:12px">
              <div class="kpi-label">Profit Net Combiné</div>
              <div class="kpi-value ${a.ownerMetrics.combinedNetProfit >= 0 ? 'text-emerald' : 'text-rose'}" style="font-size:20px" id="kpiOwnerNetProfit">
                ${a.ownerMetrics.combinedNetProfit >= 0 ? '+' : ''}${fmtTnd(a.ownerMetrics.combinedNetProfit)} TND
              </div>
              <div class="kpi-foot">
                Marge / L : <strong>${a.ownerMetrics.netMarginPerLiter >= 0 ? '+' : ''}${fmtTnd(a.ownerMetrics.netMarginPerLiter)} TND/L</strong>
              </div>
            </div>

            <div class="kpi-card" style="padding:12px">
              <div class="kpi-label">Cadence & Projection Mois</div>
              <div class="kpi-value" style="font-size:20px" id="kpiOwnerDailyAvg">${fmtL(a.ownerMetrics.avgDailyLiters)} L/j</div>
              <div class="kpi-foot">
                Projection (${a.dailySeries.length}j) : <strong>${fmtL(a.ownerMetrics.projectedMonthLiters)} L</strong> (${a.ownerMetrics.activeDays}j actifs)
              </div>
            </div>

            <div class="kpi-card" style="padding:12px">
              <div class="kpi-label">${icon('flask', 13)} Qualité Labo Usines</div>
              <div class="kpi-value" style="font-size:18px" id="kpiOwnerLabRate">
                ${a.ownerMetrics.labPassRatePct !== undefined ? `${a.ownerMetrics.labPassRatePct}% conforme` : '—'}
              </div>
              <div class="kpi-foot">
                ${a.ownerMetrics.avgFactoryDensity !== undefined ? `DS <strong>${a.ownerMetrics.avgFactoryDensity.toFixed(4)}</strong>` : 'DS —'} ·
                ${a.ownerMetrics.avgFactoryFat !== undefined ? `MG <strong>${a.ownerMetrics.avgFactoryFat}</strong>` : 'MG —'} ·
                ${a.ownerMetrics.avgFactoryWater !== undefined ? `H2O <strong>${a.ownerMetrics.avgFactoryWater}%</strong>` : 'H2O —'}
              </div>
            </div>

            <div class="kpi-card" style="padding:12px">
              <div class="kpi-label">Pertes Rejets & Trésorerie</div>
              <div class="kpi-value ${a.ownerMetrics.rejectedCostTnd > 0 ? 'text-rose' : 'text-emerald'}" style="font-size:18px" id="kpiOwnerRejectLoss">
                ${a.ownerMetrics.rejectedCostTnd > 0 ? `-${fmtTnd(a.ownerMetrics.rejectedCostTnd)} TND` : '0.000 TND'}
              </div>
              <div class="kpi-foot">
                Rejets : <strong>${a.ownerMetrics.rejectionRatePct}%</strong> · Flux net : <strong>${a.ownerMetrics.realizedCashFlow >= 0 ? '+' : ''}${fmtTnd(a.ownerMetrics.realizedCashFlow)} TND</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="card" id="topProducersCard">
          <div class="card-head">
            <div>
              <h3>${icon('users', 15)} Top 5 Producteurs du Mois</h3>
              <span class="card-sub">Principaux fournisseurs de volume et part de collecte du centre</span>
            </div>
            <span class="badge badge-teal">${a.topProducers.reduce((s, p) => s + p.sharePct, 0).toFixed(1)}% du volume</span>
          </div>
          <div class="table-wrap">
            <table class="data-table compact">
              <thead>
                <tr>
                  <th>Producteur</th>
                  <th>Collecteur</th>
                  <th class="num">Volume</th>
                  <th class="num">Part</th>
                  <th class="num">Montant</th>
                </tr>
              </thead>
              <tbody>
                ${a.topProducers.length === 0 ? `
                  <tr><td colspan="5" class="empty-cell">Aucune livraison enregistrée sur ce mois.</td></tr>
                ` : a.topProducers.map((tp, idx) => `
                  <tr>
                    <td>
                      <span class="badge badge-slate" style="margin-right:4px">#${idx + 1}</span>
                      <a href="#" class="link-strong" data-open-prod="${tp.producer.id}">${esc(tp.producer.name)}</a>
                    </td>
                    <td class="muted">${esc(tp.collectorName)}</td>
                    <td class="num"><strong>${fmtL(tp.liters)} L</strong></td>
                    <td class="num"><span class="badge badge-teal">${tp.sharePct}%</span></td>
                    <td class="num">${fmtTnd(tp.milkAmount)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Collector Reconciliation Table + Top Debtors (compact columns — zero horizontal cut-off) -->
      <div class="dashboard-2col">
        <div class="card">
          <div class="card-head">
            <div>
              <h3>Réconciliation par Collecteur</h3>
              <span class="card-sub">Débitmètre Quai vs Déclaré vs Saisi Producteurs</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btnAllCollectors">Profils ${icon('arrowRight', 13)}</button>
          </div>
          <div class="table-wrap">
            <table class="data-table compact">
              <thead>
                <tr>
                  <th>Collecteur</th>
                  <th class="num">Débitmètre</th>
                  <th class="num">Producteurs</th>
                  <th class="num">Écart</th>
                  <th class="num">Crédit</th>
                </tr>
              </thead>
              <tbody>
                ${a.collectorStats.map(cs => {
                  const pctCls = Math.abs(cs.dockVsProducerPct) >= 5 ? 'badge-rose' : Math.abs(cs.dockVsProducerPct) >= 2 ? 'badge-amber' : 'badge-emerald';
                  return `
                    <tr class="clickable-row" data-open-col="${cs.collector.id}">
                      <td>
                        <strong>${esc(cs.collector.name)}</strong>
                        <div class="sub-cell">${cs.activeProducerCount}/${cs.producerCount} actifs${cs.collector.zone ? ` · ${esc(cs.collector.zone)}` : ''}</div>
                      </td>
                      <td class="num">
                        <strong>${fmtL(cs.dockFlowmeterLiters)} L</strong>
                        <div class="sub-cell">Décl: ${fmtL(cs.collectorDeclaredLiters)} L</div>
                      </td>
                      <td class="num"><strong>${fmtL(cs.producerLiters)} L</strong></td>
                      <td class="num">
                        ${cs.dockFlowmeterLiters > 0
                          ? `<span class="badge ${pctCls}">${cs.dockVsProducerDiff >= 0 ? '+' : ''}${fmtL(cs.dockVsProducerDiff)} L (${cs.dockVsProducerPct}%)</span>`
                          : '<span class="muted">—</span>'}
                      </td>
                      <td class="num text-rose">${cs.totalCredit > 0 ? fmtTnd(cs.totalCredit) : '—'}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3>Suivi Dettes & Crédits (Report M+1)</h3>
              <span class="card-sub">Producteurs débiteurs — encaissement 1-clic</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btnAllProducers">Tous ${icon('arrowRight', 13)}</button>
          </div>
          <div class="table-wrap">
            <table class="data-table compact">
              <thead>
                <tr>
                  <th>Producteur</th>
                  <th class="num">Lait</th>
                  <th class="num">Dette</th>
                  <th class="num">Crédit → M+1</th>
                  <th class="num">Action</th>
                </tr>
              </thead>
              <tbody>
                ${a.topDebtors.length === 0 ? `
                  <tr><td colspan="5" class="empty-cell">Aucun producteur débiteur sur ce mois.</td></tr>
                ` : a.topDebtors.map(st => `
                  <tr>
                    <td>
                      <a href="#" class="link-strong" data-open-prod="${st.producer.id}">${esc(st.producer.name)}</a>
                      <div class="sub-cell">Code ${esc(st.producer.code || '—')}</div>
                    </td>
                    <td class="num">${fmtL(st.liters)} L</td>
                    <td class="num text-amber">${st.effectiveDebt > 0 ? fmtTnd(st.effectiveDebt) : '—'}</td>
                    <td class="num"><strong class="text-rose">${st.credit > 0 ? fmtTnd(st.credit) : '—'}</strong></td>
                    <td class="num">
                      <button type="button" class="btn btn-success btn-xs" data-pay-prod="${st.producer.id}">${icon('wallet', 12)} Payer</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-an-col]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const val = (btn as HTMLElement).dataset.anCol;
      state.selectedCollectorId = val === 'all' ? null : parseInt(val || '', 10);
      renderAnalyticsScreen(container);
    };
  });

  container.querySelectorAll('[data-open-col]').forEach(row => {
    (row as HTMLElement).onclick = () => {
      const id = parseInt((row as HTMLElement).dataset.openCol || '', 10);
      if (id) openCollectorProfile(id);
    };
  });

  container.querySelectorAll('[data-open-prod]').forEach(link => {
    (link as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const id = parseInt((link as HTMLElement).dataset.openProd || '', 10);
      if (id) openProducerProfile(id);
    };
  });

  container.querySelectorAll('[data-pay-prod]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = parseInt((btn as HTMLElement).dataset.payProd || '', 10);
      if (id) openPayDebtModal(id, month);
    };
  });

  container.querySelectorAll('[data-alert-id]').forEach(item => {
    (item as HTMLElement).onclick = () => {
      const t = (item as HTMLElement).dataset.alertType;
      const id = parseInt((item as HTMLElement).dataset.alertId || '', 10);
      if (t === 'collector' && id) openCollectorProfile(id);
      if (t === 'producer' && id) openProducerProfile(id);
      if (t === 'client' && id) openClientProfile(id);
    };
  });

  const qLink = container.querySelector('#goQuaiLink') as HTMLElement | null;
  if (qLink) qLink.onclick = (e) => { e.preventDefault(); navigate('quai'); };

  const clLink = container.querySelector('#goClientsLink') as HTMLElement | null;
  if (clLink) clLink.onclick = (e) => { e.preventDefault(); state.profileClientId = null; navigate('clients'); };

  const bLink = container.querySelector('#goBilanLink') as HTMLElement | null;
  if (bLink) bLink.onclick = (e) => {
    e.preventDefault();
    navigate('rapport');
  };

  const cBtn = container.querySelector('#btnAllCollectors') as HTMLElement | null;
  if (cBtn) cBtn.onclick = () => { state.profileCollectorId = null; navigate('collectors'); };

  const pBtn = container.querySelector('#btnAllProducers') as HTMLElement | null;
  if (pBtn) pBtn.onclick = () => { state.profileProducerId = null; navigate('producers'); };
}
