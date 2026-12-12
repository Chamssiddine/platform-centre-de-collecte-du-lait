import type {
  AppSettings,
  AppSnapshot,
  BusinessAlert,
  ClientMonthStats,
  CollectorMonthStats,
  DailySeriesPoint,
  Delivery,
  DockMeasurement,
  MonthlyAnalytics,
  Producer,
  ProducerMonthStatement,
  ProducerPayout,
  AccountTx,
} from './types.js';

export function round3(n: number): number {
  return Math.round((isFinite(n) ? n : 0) * 1000) / 1000;
}

export function round2(n: number): number {
  return Math.round((isFinite(n) ? n : 0) * 100) / 100;
}

export function fmtTnd(n: number): string {
  return round3(n).toFixed(3);
}

export function fmtL(n: number): string {
  const r = round2(n);
  return Number.isInteger(r) ? `${r}` : r.toFixed(2);
}

export function monthKeyToNum(yyyyMm: string): number {
  const [y, m] = yyyyMm.split('-').map(Number);
  return (y || 2026) * 12 + ((m || 1) - 1);
}

export function numToMonthKey(num: number): string {
  const y = Math.floor(num / 12);
  const m = (num % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function shiftMonth(yyyyMm: string, delta: number): string {
  return numToMonthKey(monthKeyToNum(yyyyMm) + delta);
}

export function daysInMonth(yyyyMm: string): number {
  const [y, m] = yyyyMm.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function getThreeDayBlocks(yyyyMm: string): Array<{ label: string; days: number[]; dates: string[] }> {
  const total = daysInMonth(yyyyMm);
  const blocks: Array<{ label: string; days: number[]; dates: string[] }> = [];
  for (let start = 1; start <= total; start += 3) {
    // Keep day 31 merged with 28-30 or as 28-31 so there are 10 clean blocks (just like their Excel)
    const end = start === 28 ? total : Math.min(start + 2, total);
    const days: number[] = [];
    const dates: string[] = [];
    for (let d = start; d <= end; d++) {
      days.push(d);
      dates.push(`${yyyyMm}-${String(d).padStart(2, '0')}`);
    }
    blocks.push({ label: `J${start}–${end}`, days, dates });
    if (end === total) break;
  }
  return blocks;
}

export const MONTH_NAMES_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

export const MONTH_NAMES_AR = [
  'جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان',
  'جويلية', 'أوت', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function formatMonthLabel(yyyyMm: string, lang: 'fr' | 'ar' = 'fr'): string {
  const [yStr, mStr] = yyyyMm.split('-');
  const mIdx = (parseInt(mStr, 10) || 1) - 1;
  const name = (lang === 'ar' ? MONTH_NAMES_AR : MONTH_NAMES_FR)[mIdx] || mStr;
  return `${name} ${yStr}`;
}

function txMonth(t: AccountTx): string {
  return (t.date || '').slice(0, 7);
}

function deliveryMonth(d: Delivery): string {
  return (d.date || '').slice(0, 7);
}

function deliveryAmount(d: Delivery, settings: AppSettings): number {
  if (d.amountOverride !== undefined && isFinite(d.amountOverride)) {
    return round3(d.amountOverride);
  }
  const price = d.pricePerLiter ?? settings.pricePerLiter;
  return round3((d.liters || 0) * price);
}

function txFeedAmount(t: AccountTx, settings: AppSettings): number {
  if (isFinite(t.amount) && t.amount > 0) return round3(t.amount);
  return round3((t.bags5n || 0) * settings.priceBag5n + (t.bags7n || 0) * settings.priceBag7n);
}

/**
 * Computes a producer's exact monthly statement for `targetMonth` using chronological
 * month-by-month debt rollover:
 *  - Starts from `producer.initialDebt`.
 *  - Walks every month strictly before `targetMonth` that has activity:
 *      endNet = milkAmount - alimentAmount - avanceAmount - effectiveDebt + surplusPayment
 *      if endNet < 0 -> next month's carriedDebt = |endNet| (unpaid Crédit!)
 *      if endNet >= 0 -> next month's carriedDebt = 0 (positive Reste settled!)
 *  - Inside `targetMonth`:
 *      - Any `debt_adj` entries adjust carriedDebt at the start of that month (never eaten by prior positive months).
 *      - Any `payment` entries immediately reduce `carriedDebt` -> `effectiveDebt` (and overflow into `surplusPayment`).
 */
export function computeProducerMonthStatement(
  producer: Producer,
  targetMonth: string,
  allDeliveries: Delivery[],
  allTxs: AccountTx[],
  settings: AppSettings,
  allPayouts: ProducerPayout[] = []
): ProducerMonthStatement {
  const pid = producer.id!;
  const targetNum = monthKeyToNum(targetMonth);
  const payoutsPaid = round3(
    allPayouts
      .filter(po => po.producerId === pid && po.month === targetMonth)
      .reduce((s, po) => s + Math.max(0, po.amount || 0), 0)
  );

  const pDeliveries = allDeliveries.filter(d => d.producerId === pid && d.date);
  const pTxs = allTxs.filter(t => t.producerId === pid && t.date);

  const monthSet = new Set<number>();
  for (const d of pDeliveries) {
    const mn = monthKeyToNum(deliveryMonth(d));
    if (mn <= targetNum) monthSet.add(mn);
  }
  for (const t of pTxs) {
    const mn = monthKeyToNum(txMonth(t));
    if (mn <= targetNum) monthSet.add(mn);
  }
  monthSet.add(targetNum);

  const sortedMonths = Array.from(monthSet).sort((a, b) => a - b);
  let carriedDebt = Math.max(0, round3(producer.initialDebt || 0));

  for (const mNum of sortedMonths) {
    const mKey = numToMonthKey(mNum);
    const mDeliv = pDeliveries.filter(d => deliveryMonth(d) === mKey);
    const mTxs = pTxs.filter(t => txMonth(t) === mKey);

    // Apply any manual debt adjustments anchored to this month
    let debtAdj = 0;
    let bags5n = 0;
    let bags7n = 0;
    let alimentAmount = 0;
    let avanceAmount = 0;
    let paymentsAmount = 0;

    for (const t of mTxs) {
      if (t.kind === 'debt_adj') {
        debtAdj += isFinite(t.amount) ? t.amount : 0;
      } else if (t.kind === 'feed') {
        bags5n += Math.max(0, Math.round(t.bags5n || 0));
        bags7n += Math.max(0, Math.round(t.bags7n || 0));
        alimentAmount += txFeedAmount(t, settings);
      } else if (t.kind === 'advance') {
        avanceAmount += Math.max(0, isFinite(t.amount) ? t.amount : 0);
      } else if (t.kind === 'payment') {
        paymentsAmount += Math.max(0, Math.abs(isFinite(t.amount) ? t.amount : 0));
      }
    }

    const startDebt = Math.max(0, round3(carriedDebt + debtAdj));
    const afterPayments = round3(startDebt - paymentsAmount);
    const effectiveDebt = afterPayments > 0 ? afterPayments : 0;
    const surplusPayment = afterPayments < 0 ? Math.abs(afterPayments) : 0;

    let liters = 0;
    let matinLiters = 0;
    let soirLiters = 0;
    let milkAmount = 0;
    for (const d of mDeliv) {
      const l = Math.max(0, d.liters || 0);
      liters += l;
      if (d.shift === 'matin') matinLiters += l;
      else soirLiters += l;
      milkAmount += deliveryAmount(d, settings);
    }

    liters = round3(liters);
    matinLiters = round3(matinLiters);
    soirLiters = round3(soirLiters);
    milkAmount = round3(milkAmount);
    alimentAmount = round3(alimentAmount);
    avanceAmount = round3(avanceAmount);
    paymentsAmount = round3(paymentsAmount);

    const net = round3(milkAmount - alimentAmount - avanceAmount - effectiveDebt + surplusPayment);
    const reste = net > 0 ? net : 0;
    const credit = net < 0 ? Math.abs(net) : 0;

    if (mNum === targetNum) {
      const resteUnpaid = Math.max(0, round3(reste - payoutsPaid));
      const payoutStatus: ProducerMonthStatement['payoutStatus'] =
        reste <= 0.005 ? 'none' :
        resteUnpaid <= 0.005 ? 'paid' :
        payoutsPaid > 0.005 ? 'partial' : 'unpaid';
      return {
        producer,
        month: targetMonth,
        liters,
        matinLiters,
        soirLiters,
        deliveriesCount: mDeliv.length,
        milkAmount,
        bags5n,
        bags7n,
        alimentAmount,
        avanceAmount,
        carriedDebt: startDebt,
        paymentsAmount,
        effectiveDebt,
        surplusPayment,
        reste,
        payoutsPaid,
        resteUnpaid,
        payoutStatus,
        credit,
      };
    }

    // Carry unpaid end-of-month Crédit into next month; positive Reste resets to 0
    carriedDebt = credit > 0 ? credit : 0;
  }

  return {
    producer,
    month: targetMonth,
    liters: 0,
    matinLiters: 0,
    soirLiters: 0,
    deliveriesCount: 0,
    milkAmount: 0,
    bags5n: 0,
    bags7n: 0,
    alimentAmount: 0,
    avanceAmount: 0,
    carriedDebt,
    paymentsAmount: 0,
    effectiveDebt: carriedDebt,
    surplusPayment: 0,
    reste: 0,
    payoutsPaid: 0,
    resteUnpaid: 0,
    payoutStatus: 'none',
    credit: carriedDebt,
  };
}

/**
 * Multi-month statement history for a Producer Profile (newest first).
 * Pass `monthsBack = null` to return the complete history (all months from the
 * producer's earliest recorded activity up to the latest, never truncating older data).
 */
export function computeProducerProfileTimeline(
  producer: Producer,
  anchorMonth: string,
  monthsBack: number | null,
  allDeliveries: Delivery[],
  allTxs: AccountTx[],
  settings: AppSettings,
  allPayouts: ProducerPayout[] = []
): ProducerMonthStatement[] {
  const result: ProducerMonthStatement[] = [];
  if (monthsBack !== null && monthsBack > 0) {
    for (let i = 0; i < monthsBack; i++) {
      const m = shiftMonth(anchorMonth, -i);
      result.push(computeProducerMonthStatement(producer, m, allDeliveries, allTxs, settings, allPayouts));
    }
    return result;
  }

  // Full history mode: include every month from earliest recorded activity to latest (minimum 6 months context)
  const pid = producer.id;
  let earliest = shiftMonth(anchorMonth, -5);
  let latest = anchorMonth;

  const consider = (m: string | undefined) => {
    if (!m || m.length < 7) return;
    const ym = m.slice(0, 7);
    if (ym < earliest) earliest = ym;
    if (ym > latest) latest = ym;
  };

  for (const d of allDeliveries) {
    if (d.producerId === pid) consider(d.date);
  }
  for (const t of allTxs) {
    if (t.producerId === pid) consider(t.date);
  }
  for (const p of allPayouts) {
    if (p.producerId === pid) consider(p.month);
  }

  let cur = latest;
  while (cur >= earliest) {
    result.push(computeProducerMonthStatement(producer, cur, allDeliveries, allTxs, settings, allPayouts));
    cur = shiftMonth(cur, -1);
  }
  return result;
}

/** Full Monthly Analytics computation across collectors, producers, flowmeter, feed & sales. */
export function computeMonthlyAnalytics(
  month: string,
  snapshot: AppSnapshot,
  filterCollectorId: number | null = null
): MonthlyAnalytics {
  const { settings, collectors, producers, deliveries, dockMeasurements, txs, sales, clients = [], clientPayments = [], payouts = [] } = snapshot;

  const scopedCollectors = filterCollectorId
    ? collectors.filter(c => c.id === filterCollectorId)
    : collectors;

  const scopedProducers = filterCollectorId
    ? producers.filter(p => p.collectorId === filterCollectorId)
    : producers;

  const scopedProducerIds = new Set(scopedProducers.map(p => p.id!));
  const statements = scopedProducers.map(p =>
    computeProducerMonthStatement(p, month, deliveries, txs, settings, payouts)
  );

  // Per-collector stats
  const monthDock = dockMeasurements.filter(m => m.date.startsWith(month));
  const collectorStats: CollectorMonthStats[] = scopedCollectors.map(col => {
    const colProds = statements.filter(st => st.producer.collectorId === col.id);
    const colDocks = monthDock.filter(m => m.collectorId === col.id);

    const producerLiters = round3(colProds.reduce((s, r) => s + r.liters, 0));
    const matinLiters = round3(colProds.reduce((s, r) => s + r.matinLiters, 0));
    const soirLiters = round3(colProds.reduce((s, r) => s + r.soirLiters, 0));
    const dockFlowmeterLiters = round3(colDocks.reduce((s, m) => s + (m.flowmeterLiters || 0), 0));
    const collectorDeclaredLiters = round3(colDocks.reduce((s, m) => s + (m.collectorDeclaredLiters ?? 0), 0));
    const dockVsProducerDiff = round3(dockFlowmeterLiters - producerLiters);
    const dockVsProducerPct = dockFlowmeterLiters > 0 ? round2((dockVsProducerDiff / dockFlowmeterLiters) * 100) : 0;
    const dockVsDeclaredDiff = round3(dockFlowmeterLiters - collectorDeclaredLiters);

    return {
      collector: col,
      producerCount: colProds.length,
      activeProducerCount: colProds.filter(r => r.liters > 0).length,
      producerLiters,
      matinLiters,
      soirLiters,
      dockFlowmeterLiters,
      collectorDeclaredLiters,
      dockVsProducerDiff,
      dockVsProducerPct,
      dockVsDeclaredDiff,
      totalMilkAmount: round3(colProds.reduce((s, r) => s + r.milkAmount, 0)),
      bags5n: colProds.reduce((s, r) => s + r.bags5n, 0),
      bags7n: colProds.reduce((s, r) => s + r.bags7n, 0),
      totalAliment: round3(colProds.reduce((s, r) => s + r.alimentAmount, 0)),
      totalAvance: round3(colProds.reduce((s, r) => s + r.avanceAmount, 0)),
      totalDette: round3(colProds.reduce((s, r) => s + r.effectiveDebt, 0)),
      totalPayments: round3(colProds.reduce((s, r) => s + r.paymentsAmount, 0)),
      totalReste: round3(colProds.reduce((s, r) => s + r.reste, 0)),
      totalCredit: round3(colProds.reduce((s, r) => s + r.credit, 0)),
    };
  }).sort((a, b) => b.producerLiters - a.producerLiters);

  // Totals across scoped producers
  const totalLiters = round3(statements.reduce((s, r) => s + r.liters, 0));
  const matinLiters = round3(statements.reduce((s, r) => s + r.matinLiters, 0));
  const soirLiters = round3(statements.reduce((s, r) => s + r.soirLiters, 0));
  const totalMilkCost = round3(statements.reduce((s, r) => s + r.milkAmount, 0));

  const scopedDocks = filterCollectorId
    ? monthDock.filter(m => m.collectorId === filterCollectorId)
    : monthDock;
  const dockFlowmeterLiters = round3(scopedDocks.reduce((s, m) => s + (m.flowmeterLiters || 0), 0));
  const collectorDeclaredLiters = round3(scopedDocks.reduce((s, m) => s + (m.collectorDeclaredLiters ?? 0), 0));
  const dockVsProducerDiff = round3(dockFlowmeterLiters - totalLiters);
  const dockVsProducerPct = dockFlowmeterLiters > 0 ? round2((dockVsProducerDiff / dockFlowmeterLiters) * 100) : 0;

  // Milk sales to dairy factories (Clients / Bons de Réception)
  const monthSales = sales.filter(s => s.date.startsWith(month));
  const soldLiters = round3(monthSales.reduce((s, x) => s + (x.liters || 0), 0));
  const rejectedSoldLiters = round3(monthSales.reduce((s, x) => s + (x.rejectedLiters || 0), 0));
  const soldRevenue = round3(monthSales.reduce((s, x) => s + (x.totalAmount || (x.liters * x.pricePerLiter)), 0));
  const milkGrossMargin = round3(soldRevenue - soldLiters * settings.pricePerLiter);
  const tankRemainingLiters = Math.max(0, round3(totalLiters - soldLiters));
  const tankFillPct = settings.tankCapacity > 0
    ? Math.min(100, round2((tankRemainingLiters / settings.tankCapacity) * 100))
    : 0;

  // Per-client stats (billed, rejected, payments received, cumulative receivable, quality averages)
  const targetNum = monthKeyToNum(month);
  const monthClientPayments = clientPayments.filter(p => p.date.startsWith(month));
  const clientPaymentsMonth = round3(monthClientPayments.reduce((s, p) => s + (p.amount || 0), 0));

  const clientStats: ClientMonthStats[] = clients.map(cl => {
    const clMonthSales = monthSales.filter(s =>
      s.clientId === cl.id || (!s.clientId && s.buyerName.trim().toLowerCase() === cl.name.trim().toLowerCase())
    );
    const clAllSalesToMonth = sales.filter(s =>
      (s.clientId === cl.id || (!s.clientId && s.buyerName.trim().toLowerCase() === cl.name.trim().toLowerCase())) &&
      monthKeyToNum(s.date.slice(0, 7)) <= targetNum
    );
    const clMonthPays = monthClientPayments.filter(p => p.clientId === cl.id);
    const clAllPaysToMonth = clientPayments.filter(p =>
      p.clientId === cl.id && monthKeyToNum(p.date.slice(0, 7)) <= targetNum
    );

    const acceptedLiters = round3(clMonthSales.reduce((s, x) => s + (x.liters || 0), 0));
    const rejectedLiters = round3(clMonthSales.reduce((s, x) => s + (x.rejectedLiters || 0), 0));
    const totalShipped = acceptedLiters + rejectedLiters;
    const rejectionPct = totalShipped > 0 ? round2((rejectedLiters / totalShipped) * 100) : 0;
    const totalBilled = round3(clMonthSales.reduce((s, x) => s + (x.totalAmount || (x.liters * x.pricePerLiter)), 0));
    const totalPaid = round3(clMonthPays.reduce((s, p) => s + (p.amount || 0), 0));

    const cumBilled = round3(clAllSalesToMonth.reduce((s, x) => s + (x.totalAmount || (x.liters * x.pricePerLiter)), 0));
    const cumPaid = round3(clAllPaysToMonth.reduce((s, p) => s + (p.amount || 0), 0));
    const receivableBalance = round3(Math.max(0, cumBilled - cumPaid));

    const densVals = clMonthSales.map(s => s.density).filter((v): v is number => v !== undefined && v > 0);
    const fatVals = clMonthSales.map(s => s.fatPercent).filter((v): v is number => v !== undefined && v > 0);
    const h2oVals = clMonthSales.map(s => s.waterPercent).filter((v): v is number => v !== undefined && v >= 0);

    const failChecksCount = clMonthSales.reduce((cnt, s) => {
      return cnt +
        (s.densityStatus === 'F' ? 1 : 0) +
        (s.fatStatus === 'F' ? 1 : 0) +
        (s.waterStatus === 'F' ? 1 : 0);
    }, 0);

    return {
      client: cl,
      bonsCount: clMonthSales.length,
      acceptedLiters,
      rejectedLiters,
      rejectionPct,
      totalBilled,
      totalPaid,
      receivableBalance,
      avgDensity: densVals.length ? round3(densVals.reduce((a, b) => a + b, 0) / densVals.length) : undefined,
      avgFat: fatVals.length ? round2(fatVals.reduce((a, b) => a + b, 0) / fatVals.length) : undefined,
      avgWater: h2oVals.length ? round2(h2oVals.reduce((a, b) => a + b, 0) / h2oVals.length) : undefined,
      failChecksCount,
    };
  }).sort((a, b) => b.acceptedLiters - a.acceptedLiters);

  const totalClientReceivable = round3(clientStats.reduce((s, cs) => s + cs.receivableBalance, 0));

  // Feed 5N / 7N
  const bags5n = statements.reduce((s, r) => s + r.bags5n, 0);
  const bags7n = statements.reduce((s, r) => s + r.bags7n, 0);
  const feedRevenue = round3(statements.reduce((s, r) => s + r.alimentAmount, 0));
  const feedCost = round3(bags5n * (settings.feedCost5n ?? 63) + bags7n * (settings.feedCost7n ?? 67));
  const feedProfit = round3(feedRevenue - feedCost);

  const totalAvance = round3(statements.reduce((s, r) => s + r.avanceAmount, 0));
  const totalCarriedDebt = round3(statements.reduce((s, r) => s + r.carriedDebt, 0));
  const totalPayments = round3(statements.reduce((s, r) => s + r.paymentsAmount, 0));
  const totalEffectiveDebt = round3(statements.reduce((s, r) => s + r.effectiveDebt, 0));
  const totalReste = round3(statements.reduce((s, r) => s + r.reste, 0));
  const totalRestePaid = round3(statements.reduce((s, r) => s + Math.min(r.reste, r.payoutsPaid), 0));
  const totalResteUnpaid = round3(statements.reduce((s, r) => s + r.resteUnpaid, 0));
  const producersToPayCount = statements.filter(r => r.reste > 0.005).length;
  const producersPaidCount = statements.filter(r => r.payoutStatus === 'paid').length;
  const totalCreditNextMonth = round3(statements.reduce((s, r) => s + r.credit, 0));

  // Daily 1..N series
  const totalDays = daysInMonth(month);
  const dailySeries: DailySeriesPoint[] = [];
  const monthDeliveries = deliveries.filter(d => d.date.startsWith(month) && scopedProducerIds.has(d.producerId));

  for (let day = 1; day <= totalDays; day++) {
    const dateStr = `${month}-${String(day).padStart(2, '0')}`;
    let mL = 0;
    let sL = 0;
    for (const d of monthDeliveries) {
      if (d.date !== dateStr) continue;
      if (d.shift === 'matin') mL += d.liters || 0;
      else sL += d.liters || 0;
    }
    const dL = scopedDocks
      .filter(m => m.date === dateStr)
      .reduce((s, m) => s + (m.flowmeterLiters || 0), 0);
    dailySeries.push({
      day,
      date: dateStr,
      matinLiters: round2(mL),
      soirLiters: round2(sL),
      totalLiters: round2(mL + sL),
      dockLiters: round2(dL),
    });
  }

  // Top debtors (producers who will carry unpaid Crédit into next month or currently owe effectiveDebt)
  const topDebtors = statements
    .filter(st => st.credit > 0.005 || st.effectiveDebt > 0.005)
    .sort((a, b) => Math.max(b.credit, b.effectiveDebt) - Math.max(a.credit, a.effectiveDebt))
    .slice(0, 12);

  // Top 5 producers by milk volume & share of center collection
  const collectorNameById = new Map(collectors.map(c => [c.id!, c.name]));
  const topProducers = statements
    .filter(st => st.liters > 0)
    .sort((a, b) => b.liters - a.liters)
    .slice(0, 5)
    .map(st => ({
      producer: st.producer,
      collectorName: st.producer.collectorId != null ? (collectorNameById.get(st.producer.collectorId) || '—') : '—',
      liters: st.liters,
      matinLiters: st.matinLiters,
      soirLiters: st.soirLiters,
      sharePct: totalLiters > 0 ? round2((st.liters / totalLiters) * 100) : 0,
      milkAmount: st.milkAmount,
    }));

  // Factory / Center Owner Executive Metrics
  const rejectedCostTnd = round3(rejectedSoldLiters * settings.pricePerLiter);
  const combinedNetProfit = round3(milkGrossMargin + feedProfit - rejectedCostTnd);
  const marginBaseLiters = soldLiters > 0 ? soldLiters : totalLiters;
  const netMarginPerLiter = marginBaseLiters > 0 ? round3(combinedNetProfit / marginBaseLiters) : 0;
  const activeDays = dailySeries.filter(d => d.totalLiters > 0).length;
  const avgDailyLiters = activeDays > 0 ? round2(totalLiters / activeDays) : 0;
  const projectedMonthLiters = round2(avgDailyLiters * totalDays);
  const totalShippedLiters = soldLiters + rejectedSoldLiters;
  const rejectionRatePct = totalShippedLiters > 0 ? round2((rejectedSoldLiters / totalShippedLiters) * 100) : 0;
  const realizedCashFlow = round3(clientPaymentsMonth + totalPayments - totalRestePaid - totalAvance);

  const allDens = monthSales.map(s => s.density).filter((v): v is number => v !== undefined && v > 0);
  const allFat = monthSales.map(s => s.fatPercent).filter((v): v is number => v !== undefined && v > 0);
  const allWater = monthSales.map(s => s.waterPercent).filter((v): v is number => v !== undefined && v >= 0);
  const bonsWithLab = monthSales.filter(
    s => s.densityStatus !== undefined || s.fatStatus !== undefined || s.waterStatus !== undefined
  );
  const bonsPassed = bonsWithLab.filter(
    s => s.densityStatus !== 'F' && s.fatStatus !== 'F' && s.waterStatus !== 'F'
  );
  const ownerMetrics = {
    rejectedCostTnd,
    combinedNetProfit,
    netMarginPerLiter,
    activeDays,
    avgDailyLiters,
    projectedMonthLiters,
    rejectionRatePct,
    realizedCashFlow,
    avgFactoryDensity: allDens.length ? round3(allDens.reduce((a, b) => a + b, 0) / allDens.length) : undefined,
    avgFactoryFat: allFat.length ? round2(allFat.reduce((a, b) => a + b, 0) / allFat.length) : undefined,
    avgFactoryWater: allWater.length ? round2(allWater.reduce((a, b) => a + b, 0) / allWater.length) : undefined,
    labPassRatePct: bonsWithLab.length ? round2((bonsPassed.length / bonsWithLab.length) * 100) : undefined,
    bonsWithLabCount: bonsWithLab.length,
  };

  // Actionable business alerts
  const alerts: BusinessAlert[] = [];
  for (const cs of collectorStats) {
    if (cs.dockFlowmeterLiters > 0 && Math.abs(cs.dockVsProducerPct) >= 2) {
      alerts.push({
        severity: Math.abs(cs.dockVsProducerPct) >= 5 ? 'danger' : 'warning',
        title: `Écart Débitmètre — ${cs.collector.name}`,
        detail: `Quai: ${fmtL(cs.dockFlowmeterLiters)} L vs Producteurs: ${fmtL(cs.producerLiters)} L (${cs.dockVsProducerDiff >= 0 ? '+' : ''}${fmtL(cs.dockVsProducerDiff)} L · ${cs.dockVsProducerPct}%)`,
        actionType: 'collector',
        targetId: cs.collector.id,
      });
    }
  }

  const inactiveDebtors = statements.filter(st => st.liters === 0 && st.credit > 50);
  if (inactiveDebtors.length > 0) {
    const sumInactive = round3(inactiveDebtors.reduce((s, r) => s + r.credit, 0));
    alerts.push({
      severity: 'warning',
      title: `${inactiveDebtors.length} producteur(s) inactif(s) avec dette`,
      detail: `Aucune livraison ce mois pour ${fmtTnd(sumInactive)} TND de créances cumulées.`,
      actionType: 'producer',
      targetId: inactiveDebtors[0].producer.id,
    });
  }

  const highTempDeliveries = monthDeliveries.filter(d => d.temperature !== undefined && d.temperature > 8);
  if (highTempDeliveries.length > 0) {
    alerts.push({
      severity: 'info',
      title: `${highTempDeliveries.length} livraison(s) température > 8°C`,
      detail: `Contrôle chaîne de froid recommandé sur les réceptions récentes.`,
    });
  }

  for (const cs of clientStats) {
    if (cs.rejectedLiters > 0 || cs.failChecksCount > 0) {
      alerts.push({
        severity: cs.rejectedLiters > 0 ? 'danger' : 'warning',
        title: `Contrôle Qualité Usine — ${cs.client.name}`,
        detail: `${cs.rejectedLiters > 0 ? `Qté rejetée : ${fmtL(cs.rejectedLiters)} L (${cs.rejectionPct}%)` : ''}${cs.rejectedLiters > 0 && cs.failChecksCount > 0 ? ' · ' : ''}${cs.failChecksCount > 0 ? `${cs.failChecksCount} contrôle(s) labo non conforme (F)` : ''}`,
        actionType: 'client',
        targetId: cs.client.id,
      });
    }
  }

  return {
    month,
    totalLiters,
    matinLiters,
    soirLiters,
    totalMilkCost,
    dockFlowmeterLiters,
    collectorDeclaredLiters,
    dockVsProducerDiff,
    dockVsProducerPct,
    soldLiters,
    rejectedSoldLiters,
    soldRevenue,
    clientPaymentsMonth,
    totalClientReceivable,
    milkGrossMargin,
    tankRemainingLiters,
    tankFillPct,
    bags5n,
    bags7n,
    feedRevenue,
    feedProfit,
    totalAvance,
    totalCarriedDebt,
    totalPayments,
    totalEffectiveDebt,
    totalReste,
    totalRestePaid,
    totalResteUnpaid,
    producersToPayCount,
    producersPaidCount,
    totalCreditNextMonth,
    activeProducers: statements.filter(st => st.liters > 0).length,
    totalProducers: statements.length,
    dailySeries,
    collectorStats,
    clientStats,
    topDebtors,
    topProducers,
    ownerMetrics,
    alerts,
  };
}
