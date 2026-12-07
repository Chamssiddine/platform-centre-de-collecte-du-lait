import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { db, DEFAULT_SETTINGS } from '../db.js';
import {
  checkAndRunDailyBackup,
  createBackupSnapshot,
  listBackups,
  restoreFromBackupId,
} from '../backup.js';
import {
  computeMonthlyAnalytics,
  computeProducerMonthStatement,
  computeProducerProfileTimeline,
  getThreeDayBlocks,
  round3,
} from '../engine.js';
import { importWorkbookToDB, parseExcelFile } from '../excel-import.js';
import {
  buildEmargementPDFHTML,
  buildMonthlyStatementPDFHTML,
  buildMultiSheetWorkbookExcelXML,
} from '../export.js';
import { enterDemoMode, exitDemoMode, seedDemoData } from '../seed.js';

describe('collecte-lait engine — rollover, payments & analytics', () => {
  beforeEach(async () => {
    await db.clearAll();
  });

  it('builds 10 clean 3-day blocks (J1–3 through J28–31) matching Excel structure', () => {
    const nov = getThreeDayBlocks('2026-11');
    expect(nov.length).toBe(10);
    expect(nov[0].label).toBe('J1–3');
    expect(nov[9].label).toBe('J28–30');
    expect(nov.flatMap(b => b.days).length).toBe(30);

    const dec = getThreeDayBlocks('2026-12');
    expect(dec.length).toBe(10);
    expect(dec[9].label).toBe('J28–31');
    expect(dec.flatMap(b => b.days).length).toBe(31);
  });

  it('carries unpaid Crédit automatically to next month Dette, reduces via 1-click payment, and resets positive Reste', async () => {
    const colId = await db.collectors.add({ name: 'Kaled', active: true, createdAt: 1 });
    const prodId = await db.producers.add({
      code: '236',
      name: 'نوفل بن الهادي',
      collectorId: colId,
      initialDebt: 70.56,
      active: true,
      createdAt: 1,
    });

    // Month 1 (2026-10): 568 L * 1.34 = 761.12; 12 bags 7N = 864; initialDebt = 70.56
    // Net = 761.12 - 864 - 70.56 = -173.44 => Crédit 173.44!
    await db.deliveries.add({
      producerId: prodId, collectorId: colId, date: '2026-10-10',
      shift: 'matin', time: '07:45', liters: 300, pricePerLiter: 1.34, createdAt: 1,
    });
    await db.deliveries.add({
      producerId: prodId, collectorId: colId, date: '2026-10-20',
      shift: 'soir', time: '17:30', liters: 268, pricePerLiter: 1.34, createdAt: 1,
    });
    await db.txs.add({
      producerId: prodId, collectorId: colId, date: '2026-10-12',
      kind: 'feed', bags5n: 0, bags7n: 12, amount: 864, createdAt: 1,
    });

    // Month 2 (2026-11): Producer pays 50 TND cash & delivers 50 L (67.00 TND)
    // carriedDebt = 173.44, payment = 50 -> effectiveDebt = 123.44
    // net = 67.00 - 123.44 = -56.44 => Crédit 56.44 carries into 2026-12!
    await db.deliveries.add({
      producerId: prodId, collectorId: colId, date: '2026-11-05',
      shift: 'matin', time: '07:45', liters: 50, pricePerLiter: 1.34, createdAt: 2,
    });
    await db.txs.add({
      producerId: prodId, collectorId: colId, date: '2026-11-06',
      kind: 'payment', amount: 50, note: 'Espèces', createdAt: 2,
    });

    // Month 3 (2026-12): Delivers 200 L (268.00 TND) -> covers 56.44 debt => Reste = 211.56, Crédit = 0
    await db.deliveries.add({
      producerId: prodId, collectorId: colId, date: '2026-12-03',
      shift: 'matin', time: '07:45', liters: 200, pricePerLiter: 1.34, createdAt: 3,
    });

    const snap = await db.loadSnapshot();
    const prod = snap.producers[0];

    const stOct = computeProducerMonthStatement(prod, '2026-10', snap.deliveries, snap.txs, DEFAULT_SETTINGS);
    expect(stOct.carriedDebt).toBe(70.56);
    expect(stOct.credit).toBe(173.44);
    expect(stOct.reste).toBe(0);

    const stNov = computeProducerMonthStatement(prod, '2026-11', snap.deliveries, snap.txs, DEFAULT_SETTINGS);
    expect(stNov.carriedDebt).toBe(173.44);
    expect(stNov.paymentsAmount).toBe(50);
    expect(stNov.effectiveDebt).toBe(123.44);
    expect(stNov.credit).toBe(56.44);

    const stDec = computeProducerMonthStatement(prod, '2026-12', snap.deliveries, snap.txs, DEFAULT_SETTINGS);
    expect(stDec.carriedDebt).toBe(56.44);
    expect(stDec.reste).toBe(211.56);
    expect(stDec.credit).toBe(0);

    // Month 4 (2027-01): Positive Reste from Dec was settled -> carriedDebt resets to 0!
    const stJan = computeProducerMonthStatement(prod, '2027-01', snap.deliveries, snap.txs, DEFAULT_SETTINGS);
    expect(stJan.carriedDebt).toBe(0);
    expect(stJan.credit).toBe(0);

    const timeline = computeProducerProfileTimeline(prod, '2027-01', 4, snap.deliveries, snap.txs, DEFAULT_SETTINGS);
    expect(timeline.map(t => t.month)).toEqual(['2027-01', '2026-12', '2026-11', '2026-10']);
  });

  it('computes full monthly analytics including flowmeter variance, milk margin, feed profit & alerts', async () => {
    await seedDemoData('2026-12');
    const snap = await db.loadSnapshot();
    const a = computeMonthlyAnalytics('2026-12', snap);

    expect(a.totalLiters).toBeGreaterThan(2000);
    expect(a.matinLiters).toBeGreaterThan(0);
    expect(a.soirLiters).toBeGreaterThan(0);
    expect(round3(a.matinLiters + a.soirLiters)).toBe(a.totalLiters);
    expect(a.dockFlowmeterLiters).toBeGreaterThan(0);
    expect(a.collectorDeclaredLiters).toBeGreaterThan(0);
    expect(a.soldLiters).toBe(2750);
    expect(a.milkGrossMargin).toBeGreaterThan(0);
    expect(a.bags5n).toBeGreaterThan(0);
    expect(a.bags7n).toBeGreaterThan(0);
    expect(a.feedProfit).toBeGreaterThan(0);
    expect(a.collectorStats.length).toBe(3);

    // Kaled has -3.5% shrinkage -> triggers warning alert; Tawfik & Jilani inactive with debt -> triggers warning alert
    expect(a.alerts.some(al => al.title.includes('Kaled'))).toBe(true);
    expect(a.alerts.some(al => al.title.includes('inactif'))).toBe(true);

    // Clients & Bons de Réception stats (CLN has DS=F lab alert & 406 TND receivable balance)
    expect(a.clientStats.length).toBe(3);
    const cln = a.clientStats.find(c => c.client.shortCode === 'CLN');
    expect(cln).toBeDefined();
    expect(cln!.acceptedLiters).toBe(950);
    expect(cln!.totalBilled).toBeCloseTo(1406, 2);
    expect(cln!.totalPaid).toBe(1000);
    expect(cln!.receivableBalance).toBeCloseTo(406, 2);
    expect(cln!.failChecksCount).toBe(1);
    expect(a.alerts.some(al => al.actionType === 'client' && al.title.includes('Centrale Laitière du Nord'))).toBe(true);
  });

  it('parses and imports the real Novembre 2026-.xlsx client workbook and rolls Credits into Décembre 2026', async () => {
    const candidates = [
      path.resolve(process.cwd(), 'Novembre 2026-.xlsx'),
      path.resolve(process.cwd(), '..', 'Novembre 2026-.xlsx'),
    ];
    const xlsxPath = candidates.find(p => fs.existsSync(p));
    if (!xlsxPath) return; // Skip gracefully if client file not present in CI

    const buf = fs.readFileSync(xlsxPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const parsed = await parseExcelFile('Novembre 2026-.xlsx', ab);

    expect(parsed.detectedMonth).toBe('2026-11');
    expect(parsed.detectedPricePerLiter).toBeCloseTo(1.34, 2);
    expect(parsed.sheets.length).toBeGreaterThanOrEqual(10);

    const res = await importWorkbookToDB({
      sheets: parsed.sheets,
      targetMonth: parsed.detectedMonth || '2026-11',
      applyDetectedPrice: true,
      detectedPricePerLiter: parsed.detectedPricePerLiter,
    });
    expect(res.collectorsCreated).toBeGreaterThanOrEqual(10);
    expect(res.producersCreated).toBeGreaterThan(50);

    const snap = await db.loadSnapshot();
    const novAnalytics = computeMonthlyAnalytics('2026-11', snap);
    const decAnalytics = computeMonthlyAnalytics('2026-12', snap);

    expect(novAnalytics.totalLiters).toBeGreaterThan(10000);
    expect(novAnalytics.totalCreditNextMonth).toBeGreaterThan(0);
    // Every unpaid Crédit from Novembre 2026 appears automatically as Décembre 2026 carriedDebt!
    expect(decAnalytics.totalCarriedDebt).toBeCloseTo(novAnalytics.totalCreditNextMonth, 1);
  }, 15000);

  it('isolates Demo Mode in a separate DB so real production data is never altered or lost', async () => {
    await db.setDemoMode(false);
    await db.clearAll();
    const realCol = await db.collectors.add({ name: 'Collecteur Réel', active: true, createdAt: 1 });
    await db.producers.add({
      code: '901',
      name: 'Producteur Réel Intact',
      collectorId: realCol,
      initialDebt: 120,
      active: true,
      createdAt: 1,
    });

    // Enter Demo Mode -> seeds LaitCollecteDB_DEMO only
    await enterDemoMode('2026-12', true);
    expect(db.isDemoMode()).toBe(true);
    const demoSnap = await db.loadSnapshot();
    expect(demoSnap.collectors.some(c => c.name === 'Walid')).toBe(true);
    expect(demoSnap.producers.some(p => p.name === 'Producteur Réel Intact')).toBe(false);

    // Exit Demo Mode -> real production data is 100% untouched!
    await exitDemoMode();
    expect(db.isDemoMode()).toBe(false);
    const realSnap = await db.loadSnapshot();
    expect(realSnap.collectors.map(c => c.name)).toEqual(['Collecteur Réel']);
    expect(realSnap.producers.map(p => p.name)).toEqual(['Producteur Réel Intact']);
  });

  it('creates 1-click and daily scheduled backups in Vault and restores data after reset', async () => {
    await db.setDemoMode(false);
    await db.clearAll();
    // Clean any previous backup records in test DB
    for (const b of await db.backups.getAll()) {
      if (b.id) await db.backups.delete(b.id);
    }

    const colId = await db.collectors.add({ name: 'Collecteur Backup', active: true, createdAt: 1 });
    await db.producers.add({
      code: '777',
      name: 'Fermier Sauvegardé',
      collectorId: colId,
      initialDebt: 55,
      active: true,
      createdAt: 1,
    });

    // Daily scheduled backup runs once after scheduled time (18:00), and does not duplicate on same day
    const d1 = new Date('2026-12-07T18:15:00');
    const autoRec = await checkAndRunDailyBackup(d1);
    expect(autoRec).not.toBeNull();
    expect(autoRec!.trigger).toBe('daily_auto');
    expect(autoRec!.producersCount).toBe(1);

    const dupRec = await checkAndRunDailyBackup(new Date('2026-12-07T19:00:00'));
    expect(dupRec).toBeNull();

    // 1-Click manual backup
    const { record: manualRec } = await createBackupSnapshot({ trigger: 'manual', downloadFile: false });
    expect(manualRec.trigger).toBe('manual');
    const vault = await listBackups();
    expect(vault.length).toBe(2);

    // Wipe production data (backups store survives!) and restore from vault
    await db.clearAll();
    expect((await db.producers.getAll()).length).toBe(0);
    await restoreFromBackupId(manualRec.id!);
    const restored = await db.producers.getAll();
    expect(restored.map(p => p.name)).toEqual(['Fermier Sauvegardé']);
  });

  it('generates Excel-faithful Bilan PDF and multi-sheet Excel workbook matching Novembre 2026-.xlsx styles', async () => {
    await db.setDemoMode(false);
    await seedDemoData('2026-12');
    const snap = await db.loadSnapshot();
    const walid = snap.collectors.find(c => c.name === 'Walid')!;
    const walidRows = snap.producers
      .filter(p => p.collectorId === walid.id)
      .map(p => computeProducerMonthStatement(p, '2026-12', snap.deliveries, snap.txs, snap.settings));

    const pdfHtml = buildMonthlyStatementPDFHTML(walidRows, {
      month: '2026-12',
      collectorName: walid.name,
      settings: snap.settings,
      lang: 'ar',
    });
    expect(pdfHtml).toContain('#00B0F0');
    expect(pdfHtml).toContain('#FFFF00');
    expect(pdfHtml).toContain('#FF0000');
    expect(pdfHtml).toContain('الكريدي');

    const sheets = snap.collectors.map(c => ({
      name: c.name,
      rows: snap.producers
        .filter(p => p.collectorId === c.id)
        .map(p => computeProducerMonthStatement(p, '2026-12', snap.deliveries, snap.txs, snap.settings)),
    }));
    const xls = buildMultiSheetWorkbookExcelXML(sheets, { month: '2026-12', lang: 'ar' });
    expect(xls).toContain('ss:Name="Walid"');
    expect(xls).toContain('ss:Name="Kaled"');
    expect(xls).toContain('ss:Name="Mehrez"');
    expect(xls).toContain('ss:Color="#00B0F0"');
    expect(xls).toContain('ss:Color="#FFFF00"');
    expect(xls).toContain('ss:Color="#FF0000"');
  });

  it('tracks partial & full monthly producer payouts (Clôture & Paie) and generates Feuille d’Émargement PDF without affecting debt rollover', async () => {
    await db.setDemoMode(false);
    await seedDemoData('2026-12');
    const snap0 = await db.loadSnapshot();
    const fawzi = snap0.producers.find(p => p.code === '230')!;
    const stBefore = computeProducerMonthStatement(fawzi, '2026-12', snap0.deliveries, snap0.txs, snap0.settings, snap0.payouts);
    expect(stBefore.reste).toBeGreaterThan(100);
    expect(stBefore.payoutStatus).toBe('unpaid');
    expect(stBefore.resteUnpaid).toBeCloseTo(stBefore.reste, 3);

    // Partial payout of 50 TND
    await db.payouts.add({
      producerId: fawzi.id!,
      collectorId: fawzi.collectorId,
      month: '2026-12',
      date: '2026-12-30',
      amount: 50,
      method: 'especes',
      createdAt: Date.now(),
    });
    const snap1 = await db.loadSnapshot();
    const stPartial = computeProducerMonthStatement(fawzi, '2026-12', snap1.deliveries, snap1.txs, snap1.settings, snap1.payouts);
    expect(stPartial.payoutStatus).toBe('partial');
    expect(stPartial.payoutsPaid).toBe(50);
    expect(stPartial.resteUnpaid).toBeCloseTo(stBefore.reste - 50, 3);

    // Final payout settling exact remaining amount
    await db.payouts.add({
      producerId: fawzi.id!,
      collectorId: fawzi.collectorId,
      month: '2026-12',
      date: '2026-12-31',
      amount: stPartial.resteUnpaid,
      method: 'cheque',
      reference: 'CHQ-901',
      createdAt: Date.now(),
    });
    const snap2 = await db.loadSnapshot();
    const stPaid = computeProducerMonthStatement(fawzi, '2026-12', snap2.deliveries, snap2.txs, snap2.settings, snap2.payouts);
    expect(stPaid.payoutStatus).toBe('paid');
    expect(stPaid.resteUnpaid).toBe(0);

    // Analytics reflects reduced caisse remaining & Feuille d'Émargement PDF contains signature box & name
    const an = computeMonthlyAnalytics('2026-12', snap2);
    expect(an.totalRestePaid).toBeCloseTo(stBefore.reste, 2);
    expect(an.totalResteUnpaid).toBeCloseTo(an.totalReste - stBefore.reste, 2);
    expect(an.producersPaidCount).toBe(1);

    const emargAr = buildEmargementPDFHTML([stPaid], {
      month: '2026-12',
      collectorName: 'Kaled',
      settings: snap2.settings,
      payouts: snap2.payouts,
      lang: 'ar',
    });
    expect(emargAr).toContain('الإمضاء');
    expect(emargAr).toContain('فوزي بن احمد');
    expect(emargAr).toContain('مدفوع ✓');
  });

  it('computes Factory Owner Executive Analytics (combined net profit, margin/L, daily projection, lab quality, top 5 producers)', async () => {
    await db.setDemoMode(false);
    await seedDemoData('2026-12');
    const snap = await db.loadSnapshot();
    const an = computeMonthlyAnalytics('2026-12', snap);

    expect(an.ownerMetrics.activeDays).toBeGreaterThan(0);
    expect(an.ownerMetrics.avgDailyLiters).toBeGreaterThan(0);
    expect(an.ownerMetrics.projectedMonthLiters).toBeGreaterThanOrEqual(an.totalLiters);
    expect(an.ownerMetrics.combinedNetProfit).toBeCloseTo(
      an.milkGrossMargin + an.feedProfit - an.ownerMetrics.rejectedCostTnd,
      3
    );
    expect(an.ownerMetrics.bonsWithLabCount).toBeGreaterThan(0);
    expect(an.ownerMetrics.avgFactoryDensity).toBeGreaterThan(1);
    expect(an.topProducers.length).toBeGreaterThan(0);
    expect(an.topProducers.length).toBeLessThanOrEqual(5);
    // Top producers are sorted descending by liters
    for (let i = 1; i < an.topProducers.length; i++) {
      expect(an.topProducers[i - 1].liters).toBeGreaterThanOrEqual(an.topProducers[i].liters);
    }
  });
});
