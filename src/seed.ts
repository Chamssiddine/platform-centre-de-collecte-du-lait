import { db, DEFAULT_SETTINGS } from './db.js';
import { shiftMonth, round3 } from './engine.js';

/**
 * Activates the completely isolated Demo Sandbox DB (`LaitCollecteDB_DEMO`) and seeds
 * sample data inside it. Real production data in `LaitCollecteDB` is NEVER touched.
 */
export async function enterDemoMode(anchorMonth?: string, forceReseed = true): Promise<void> {
  await db.setDemoMode(true);
  if (forceReseed) {
    await seedDemoData(anchorMonth);
  } else {
    const existing = await db.collectors.getAll();
    if (existing.length === 0) await seedDemoData(anchorMonth);
  }
}

/** Exits Demo Mode and returns immediately to the untouched real production DB. */
export async function exitDemoMode(): Promise<void> {
  await db.setDemoMode(false);
}

/**
 * Seeds a realistic, rich Tunisian milk collection center dataset spanning 3 months
 * (previous month, current month, and earlier month) with Matin/Soir deliveries,
 * flowmeter vs collector-declared dock measurements, 5N/7N feed sales, advances,
 * cash debt payments, dairy factory milk sales, and live month-to-month debt rollover.
 */
export async function seedDemoData(anchorMonth?: string): Promise<void> {
  await db.clearAll();
  const now = Date.now();
  const currentMonth = anchorMonth || new Date().toISOString().slice(0, 7);
  const prevMonth = shiftMonth(currentMonth, -1);

  await db.settings.save({
    ...DEFAULT_SETTINGS,
    centerName: 'STE EL AMAL SIDI AMMAR',
    supplierCode: '5005774',
    address: 'Sidi Ammar, Nord Tunisie',
    phone: '71 420 800 / 98 220 450',
    pricePerLiter: 1.34,
    priceBag5n: 68,
    priceBag7n: 72,
    feedCost5n: 63,
    feedCost7n: 67,
    sellPricePerLiter: 1.48,
    tankCapacity: 15000,
    defaultPdfLang: 'ar',
  });

  // 3 Collectors
  const colWalid = await db.collectors.add({
    name: 'Walid',
    phone: '98 410 220',
    truckPlate: '185-TN-4412',
    zone: 'Secteur Nord',
    notes: 'Tournée matin 06h30 & soir 16h30',
    active: true,
    createdAt: now,
  });
  const colKaled = await db.collectors.add({
    name: 'Kaled',
    phone: '55 302 119',
    truckPlate: '210-TN-7830',
    zone: 'Secteur Ouest',
    notes: 'Camion citerne réfrigéré 2500L',
    active: true,
    createdAt: now,
  });
  const colMehrez = await db.collectors.add({
    name: 'Mehrez',
    phone: '22 890 341',
    truckPlate: '164-TN-9021',
    zone: 'Secteur Est',
    active: true,
    createdAt: now,
  });

  // Producers linked exclusively to their collector
  const pFawzi = await db.producers.add({ code: '230', name: 'فوزي بن احمد', phone: '98 111 230', collectorId: colKaled, initialDebt: 0, active: true, createdAt: now });
  const pNawfel = await db.producers.add({ code: '236', name: 'نوفل بن الهادي', phone: '52 236 100', collectorId: colKaled, initialDebt: 70.56, active: true, createdAt: now });
  const pMohamed = await db.producers.add({ code: '241', name: 'محمد بن الهادي', phone: '24 241 900', collectorId: colKaled, initialDebt: 182.04, active: true, createdAt: now });
  const pTawfik = await db.producers.add({ code: '245', name: 'توفيق بن جيلاني', phone: '99 245 001', collectorId: colKaled, initialDebt: 145, active: true, createdAt: now });

  const pRidha = await db.producers.add({ code: '374', name: 'رضا بن عبد العزيز', phone: '55 374 880', collectorId: colWalid, initialDebt: 0, active: true, createdAt: now });
  const pJilani = await db.producers.add({ code: '377', name: 'جيلاني النهدي', phone: '22 377 120', collectorId: colWalid, initialDebt: 191.88, active: true, createdAt: now });
  const pKamel = await db.producers.add({ code: '380', name: 'كمال جندوبي', phone: '97 380 450', collectorId: colWalid, initialDebt: 0, active: true, createdAt: now });

  const pTarek = await db.producers.add({ code: '1', name: 'طارق بولاهمي', phone: '50 100 001', collectorId: colMehrez, initialDebt: 0, active: true, createdAt: now });
  const pSalouha = await db.producers.add({ code: '3', name: 'صلوحة بن حسن', phone: '54 100 003', collectorId: colMehrez, initialDebt: 40, active: true, createdAt: now });
  const pBachir = await db.producers.add({ code: '2', name: 'بشير بن حسن', phone: '21 100 002', collectorId: colMehrez, initialDebt: 0, active: true, createdAt: now });

  // === PREVIOUS MONTH DATA (creates real Crédit -> rolls into currentMonth Dette!) ===
  // Nawfel (Kaled): 568 L (761.12) - 12x7N (864) - initial 70.56 = -173.44 => carries 173.44 into currentMonth!
  await db.deliveries.add({ producerId: pNawfel, collectorId: colKaled, date: `${prevMonth}-10`, shift: 'matin', time: '07:45', liters: 300, pricePerLiter: 1.34, createdAt: now });
  await db.deliveries.add({ producerId: pNawfel, collectorId: colKaled, date: `${prevMonth}-20`, shift: 'soir', time: '17:30', liters: 268, pricePerLiter: 1.34, createdAt: now });
  await db.txs.add({ producerId: pNawfel, collectorId: colKaled, date: `${prevMonth}-12`, kind: 'feed', bags5n: 0, bags7n: 12, amount: 864, note: '12 sacs 7N', createdAt: now });

  // Fawzi (Kaled): 1171 L (1569.14) - 15x7N (1080) = +489.14 Reste => carries 0 into currentMonth!
  await db.deliveries.add({ producerId: pFawzi, collectorId: colKaled, date: `${prevMonth}-15`, shift: 'matin', time: '07:30', liters: 650, pricePerLiter: 1.34, createdAt: now });
  await db.deliveries.add({ producerId: pFawzi, collectorId: colKaled, date: `${prevMonth}-22`, shift: 'soir', time: '17:15', liters: 521, pricePerLiter: 1.34, createdAt: now });
  await db.txs.add({ producerId: pFawzi, collectorId: colKaled, date: `${prevMonth}-14`, kind: 'feed', bags5n: 0, bags7n: 15, amount: 1080, note: '15 sacs 7N', createdAt: now });

  // Mohamed (Kaled): 62 L (83.08) - 4x7N (288) - initial 182.04 = -386.96 => carries 386.96 into currentMonth!
  await db.deliveries.add({ producerId: pMohamed, collectorId: colKaled, date: `${prevMonth}-18`, shift: 'matin', time: '08:00', liters: 62, pricePerLiter: 1.34, createdAt: now });
  await db.txs.add({ producerId: pMohamed, collectorId: colKaled, date: `${prevMonth}-18`, kind: 'feed', bags5n: 0, bags7n: 4, amount: 288, note: '4 sacs 7N', createdAt: now });

  // === CURRENT MONTH DAILY 3-DAY MATIN / SOIR DELIVERIES ===
  const activeProds = [
    { id: pFawzi, col: colKaled, mBase: 22, sBase: 16 },
    { id: pNawfel, col: colKaled, mBase: 14, sBase: 10 },
    { id: pMohamed, col: colKaled, mBase: 8, sBase: 6 },
    { id: pRidha, col: colWalid, mBase: 18, sBase: 14 },
    { id: pKamel, col: colWalid, mBase: 26, sBase: 18 },
    { id: pTarek, col: colMehrez, mBase: 35, sBase: 24 },
    { id: pSalouha, col: colMehrez, mBase: 28, sBase: 20 },
    { id: pBachir, col: colMehrez, mBase: 16, sBase: 11 },
  ];

  // Fill Days 1..9 (3 full 3-day blocks!) with realistic Matin & Soir milk deliveries
  for (let day = 1; day <= 9; day++) {
    const dateStr = `${currentMonth}-${String(day).padStart(2, '0')}`;
    const colTotals = new Map<number, { matin: number; soir: number }>();

    for (const ap of activeProds) {
      const mL = ap.mBase + ((day + ap.id) % 5);
      const sL = ap.sBase + ((day * 2 + ap.id) % 4);
      await db.deliveries.add({
        producerId: ap.id,
        collectorId: ap.col,
        date: dateStr,
        shift: 'matin',
        time: '07:45',
        liters: mL,
        pricePerLiter: 1.34,
        density: 1.031,
        fatPercent: 3.8,
        temperature: 4.3,
        ph: 6.7,
        grade: 'A',
        createdAt: now,
      });
      await db.deliveries.add({
        producerId: ap.id,
        collectorId: ap.col,
        date: dateStr,
        shift: 'soir',
        time: '17:30',
        liters: sL,
        pricePerLiter: 1.34,
        density: 1.030,
        fatPercent: 3.7,
        temperature: 4.6,
        ph: 6.7,
        grade: 'A',
        createdAt: now,
      });
      const prev = colTotals.get(ap.col) || { matin: 0, soir: 0 };
      prev.matin += mL;
      prev.soir += sL;
      colTotals.set(ap.col, prev);
    }

    // Matching Dock Flowmeter vs Collector-Declared measurements (Walid balanced, Kaled slight -3.5% shrinkage alert, Mehrez +0.5% balanced)
    for (const [colId, tot] of colTotals.entries()) {
      const factor = colId === colKaled ? 0.965 : (colId === colMehrez ? 1.005 : 1.0);
      await db.dockMeasurements.add({
        collectorId: colId,
        date: dateStr,
        shift: 'matin',
        time: '08:10',
        flowmeterLiters: round3(tot.matin * factor),
        collectorDeclaredLiters: tot.matin,
        density: 1.031,
        temperature: 4.4,
        source: 'flowmeter',
        createdAt: now,
      });
      await db.dockMeasurements.add({
        collectorId: colId,
        date: dateStr,
        shift: 'soir',
        time: '18:00',
        flowmeterLiters: round3(tot.soir * factor),
        collectorDeclaredLiters: tot.soir,
        density: 1.030,
        temperature: 4.8,
        source: 'flowmeter',
        createdAt: now,
      });
    }
  }

  // Feed 5N/7N, Advances & Cash Debt Payments in currentMonth
  await db.txs.add({ producerId: pFawzi, collectorId: colKaled, date: `${currentMonth}-03`, kind: 'feed', bags5n: 2, bags7n: 3, amount: 2 * 68 + 3 * 72, note: '2×5N + 3×7N', createdAt: now });
  await db.txs.add({ producerId: pNawfel, collectorId: colKaled, date: `${currentMonth}-04`, kind: 'payment', amount: 50, note: 'Versement espèce dette', createdAt: now });
  await db.txs.add({ producerId: pTarek, collectorId: colMehrez, date: `${currentMonth}-05`, kind: 'advance', amount: 200, note: 'Avance mensuelle', createdAt: now });
  await db.txs.add({ producerId: pSalouha, collectorId: colMehrez, date: `${currentMonth}-06`, kind: 'feed', bags5n: 3, bags7n: 2, amount: 3 * 68 + 2 * 72, note: '3×5N + 2×7N', createdAt: now });
  await db.txs.add({ producerId: pRidha, collectorId: colWalid, date: `${currentMonth}-07`, kind: 'feed', bags5n: 1, bags7n: 1, amount: 140, note: '1×5N + 1×7N', createdAt: now });

  // Clients (Dairy Factories we sell milk to)
  const clCLN = await db.clients.add({
    name: 'Centrale Laitière du Nord',
    shortCode: 'CLN',
    supplierCode: '5005774',
    defaultPricePerLiter: 1.48,
    phone: '71 380 120',
    address: 'Bousalem / Nord Tunisie',
    contactPerson: 'Service Réception Lait Cru',
    notes: 'Règlement par virement bancaire fin de quinzaine',
    active: true,
    createdAt: now,
  });
  const clDelice = await db.clients.add({
    name: 'Délice Danone',
    shortCode: 'DELICE',
    supplierCode: '4002190',
    defaultPricePerLiter: 1.50,
    phone: '72 440 500',
    address: 'Soliman, Cap Bon',
    contactPerson: 'Responsable Approvisionnement',
    active: true,
    createdAt: now,
  });
  const clVitalait = await db.clients.add({
    name: 'Centrale Laitière Vitalait',
    shortCode: 'VITALAIT',
    supplierCode: '3008812',
    defaultPricePerLiter: 1.48,
    phone: '73 610 900',
    address: 'Mahdia',
    active: true,
    createdAt: now,
  });

  // Milk Sales / Bons de Réception Lait Frais (modeled directly on real CLN Bon de Réception)
  await db.sales.add({
    clientId: clCLN,
    date: `${currentMonth}-03`,
    issueDate: `${currentMonth}-04`,
    issueTime: '00:38:45',
    bonNumber: '2',
    olNumber: '26008507',
    unloadStartTime: '23:10',
    unloadEndTime: '23:40',
    supplierCode: '5005774',
    supplierName: 'STE EL AMAL SIDI AMMAR',
    transporterName: 'STE EL AMAL SIDI AMMAR',
    buyerName: 'Centrale Laitière du Nord',
    liters: 950,
    rejectedLiters: 0,
    tank: 'USINE',
    pricePerLiter: 1.48,
    totalAmount: round3(950 * 1.48),
    truckPlate: '167-TN-3102',
    density: 1.0255,
    densityStatus: 'F',
    fatPercent: 35.25,
    fatStatus: 'P',
    waterPercent: 10.57,
    waterStatus: 'P',
    fullCleaning: true,
    rinsing: true,
    dockBay: '1',
    tankFillLevel: 'P',
    note: 'Bon de Réception CLN #2',
    createdAt: now,
  });
  await db.sales.add({
    clientId: clDelice,
    date: `${currentMonth}-06`,
    issueDate: `${currentMonth}-06`,
    issueTime: '14:15:00',
    bonNumber: '14',
    olNumber: '26009112',
    unloadStartTime: '13:30',
    unloadEndTime: '14:05',
    supplierCode: '4002190',
    supplierName: 'STE EL AMAL SIDI AMMAR',
    transporterName: 'STE EL AMAL SIDI AMMAR',
    buyerName: 'Délice Danone',
    liters: 1120,
    rejectedLiters: 0,
    tank: 'TANK 2',
    pricePerLiter: 1.50,
    totalAmount: round3(1120 * 1.50),
    truckPlate: '198-TN-8840',
    density: 1.031,
    densityStatus: 'P',
    fatPercent: 37.1,
    fatStatus: 'P',
    waterPercent: 0,
    waterStatus: 'P',
    fullCleaning: true,
    rinsing: true,
    dockBay: '2',
    tankFillLevel: 'P',
    createdAt: now,
  });
  await db.sales.add({
    clientId: clVitalait,
    date: `${currentMonth}-09`,
    issueDate: `${currentMonth}-09`,
    issueTime: '19:20:00',
    bonNumber: '8',
    olNumber: '26009450',
    unloadStartTime: '18:45',
    unloadEndTime: '19:15',
    supplierCode: '3008812',
    supplierName: 'STE EL AMAL SIDI AMMAR',
    transporterName: 'STE EL AMAL SIDI AMMAR',
    buyerName: 'Centrale Laitière Vitalait',
    liters: 680,
    rejectedLiters: 0,
    tank: 'USINE',
    pricePerLiter: 1.48,
    totalAmount: round3(680 * 1.48),
    truckPlate: '167-TN-3102',
    density: 1.030,
    densityStatus: 'P',
    fatPercent: 36.8,
    fatStatus: 'P',
    waterPercent: 0,
    waterStatus: 'P',
    fullCleaning: true,
    rinsing: false,
    dockBay: '1',
    tankFillLevel: 'NP',
    createdAt: now,
  });

  // Client payments received from dairy factories
  await db.clientPayments.add({
    clientId: clCLN,
    date: `${currentMonth}-08`,
    amount: 1000,
    method: 'virement',
    reference: 'VIR-CLN-8810',
    note: 'Acompte livraison CLN',
    createdAt: now,
  });
  await db.clientPayments.add({
    clientId: clDelice,
    date: `${currentMonth}-09`,
    amount: 1680,
    method: 'cheque',
    reference: 'CHQ-449021',
    note: 'Règlement intégral Bon #14',
    createdAt: now,
  });

  // Note: pTawfik (code 245) & pJilani (code 377) have 0 L this month with carried debt -> triggers realistic "inactifs avec dette" alert!
  void pTawfik;
  void pJilani;
}
