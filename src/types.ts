export type MilkShift = 'matin' | 'soir';

export interface Collector {
  id?: number;
  name: string;
  phone?: string;
  truckPlate?: string;
  zone?: string;
  notes?: string;
  active: boolean;
  createdAt: number;
}

export interface Producer {
  id?: number;
  code: string;
  name: string;
  phone?: string;
  address?: string;
  /** Foreign key to Collector.id; null/undefined means direct producer (no collector). */
  collectorId: number | null;
  /** Starting debt before any recorded monthly activity (TND). */
  initialDebt: number;
  active: boolean;
  notes?: string;
  createdAt: number;
}

export interface Delivery {
  id?: number;
  producerId: number;
  collectorId: number | null;
  /** YYYY-MM-DD */
  date: string;
  shift: MilkShift;
  /** HH:MM */
  time: string;
  liters: number;
  /** Optional unit price snapshot (defaults to settings.pricePerLiter) */
  pricePerLiter?: number;
  /** Optional manual amount override (e.g. exact imported Excel amount) */
  amountOverride?: number;
  density?: number;
  fatPercent?: number;
  temperature?: number;
  ph?: number;
  grade?: 'A' | 'B' | 'C' | '';
  note?: string;
  createdAt: number;
}

export interface DockMeasurement {
  id?: number;
  collectorId: number;
  /** YYYY-MM-DD */
  date: string;
  shift: MilkShift;
  /** HH:MM */
  time: string;
  /** Volume measured physically by the flowmeter (Débitmètre) */
  flowmeterLiters: number;
  /** Volume declared / written on paper by the collector */
  collectorDeclaredLiters?: number;
  truckPlate?: string;
  temperature?: number;
  density?: number;
  source: 'flowmeter' | 'manual';
  note?: string;
  createdAt: number;
}

export type AccountTxKind = 'feed' | 'advance' | 'payment' | 'debt_adj';

export interface AccountTx {
  id?: number;
  producerId: number;
  collectorId: number | null;
  /** YYYY-MM-DD */
  date: string;
  kind: AccountTxKind;
  bags5n?: number;
  bags7n?: number;
  /** Positive TND amount for feed/advance/payment; signed TND for debt_adj */
  amount: number;
  note?: string;
  createdAt: number;
}

export interface Client {
  id?: number;
  /** Company / Dairy factory name (e.g. "Centrale Laitière du Nord") */
  name: string;
  /** Short abbreviation shown on receipts (e.g. "CLN") */
  shortCode?: string;
  /** Our collection center's supplier code at this client ("Code Frn", e.g. "5005774") */
  supplierCode?: string;
  /** Default selling price per liter negotiated with this client (TND/L) */
  defaultPricePerLiter?: number;
  phone?: string;
  address?: string;
  contactPerson?: string;
  notes?: string;
  active: boolean;
  createdAt: number;
}

export interface ClientPayment {
  id?: number;
  clientId: number;
  /** YYYY-MM-DD */
  date: string;
  amount: number;
  method: 'virement' | 'cheque' | 'especes' | 'autre';
  reference?: string;
  note?: string;
  createdAt: number;
}

export interface ProducerPayout {
  id?: number;
  producerId: number;
  collectorId: number | null;
  /** Target billing month YYYY-MM whose Reste (الباقي) is being paid out */
  month: string;
  /** Actual payout date YYYY-MM-DD */
  date: string;
  amount: number;
  method: 'especes' | 'cheque' | 'virement';
  reference?: string;
  note?: string;
  createdAt: number;
}

export type LabStatus = 'P' | 'F' | '';

export interface MilkSale {
  id?: number;
  /** Link to Client.id (optional for backwards compatibility with older records) */
  clientId?: number | null;
  /** YYYY-MM-DD (Date Récept.) */
  date: string;
  /** Date le (receipt issue date, optional) */
  issueDate?: string;
  /** Heure (receipt issue time, e.g. 00:38:45) */
  issueTime?: string;
  /** Bon de Réception N° */
  bonNumber?: string;
  /** Ordre de Livraison N° OL (e.g. 26008507) */
  olNumber?: string;
  /** Heure Début Dépotage (e.g. 23:10) */
  unloadStartTime?: string;
  /** Heure Fin Dépotage (e.g. 23:40) */
  unloadEndTime?: string;
  /** Code Frn (e.g. 5005774) */
  supplierCode?: string;
  /** Nom Fournisseur (our center name) */
  supplierName?: string;
  /** Nom Transporteur */
  transporterName?: string;
  buyerName: string;
  /** Qté Acceptée / Qté CLN (L) */
  liters: number;
  /** Qté Rejetée (L) */
  rejectedLiters?: number;
  /** TANK (e.g. USINE, Tank 1) */
  tank?: string;
  pricePerLiter: number;
  totalAmount: number;
  truckPlate?: string;
  /** DS Densité (e.g. 1.0255 or 1025.5) */
  density?: number;
  densityStatus?: LabStatus;
  /** MG Matière grasse (g/L e.g. 35.25 or %) */
  fatPercent?: number;
  fatStatus?: LabStatus;
  /** H2O Pourcentage d'eau */
  waterPercent?: number;
  waterStatus?: LabStatus;
  /** Nettoyage complet */
  fullCleaning?: boolean;
  /** Rinçage */
  rinsing?: boolean;
  /** Quai 1 or 2 */
  dockBay?: '1' | '2' | '';
  /** Niveau remplissage camion citerne: P (Plein) / NP (Non Plein) */
  tankFillLevel?: 'P' | 'NP' | '';
  note?: string;
  createdAt: number;
}

export interface ClientMonthStats {
  client: Client;
  bonsCount: number;
  acceptedLiters: number;
  rejectedLiters: number;
  rejectionPct: number;
  totalBilled: number;
  totalPaid: number;
  /** Cumulative billed minus cumulative paid across all time up to end of selected month */
  receivableBalance: number;
  avgDensity?: number;
  avgFat?: number;
  avgWater?: number;
  failChecksCount: number;
}

export interface BackupRecord {
  id?: number;
  createdAt: number;
  /** YYYY-MM-DD */
  dateKey: string;
  trigger: 'manual' | 'daily_auto' | 'pre_reset';
  label: string;
  producersCount: number;
  deliveriesCount: number;
  salesCount: number;
  sizeBytes: number;
  payloadJson: string;
}

export interface AppSettings {
  id: 'main';
  centerName: string;
  /** Default supplier code (Code Frn) printed on Bons de Réception */
  supplierCode?: string;
  address: string;
  phone: string;
  pricePerLiter: number;
  priceBag5n: number;
  priceBag7n: number;
  feedCost5n: number;
  feedCost7n: number;
  sellPricePerLiter: number;
  tankCapacity: number;
  pulseCalibrationFactor: number;
  defaultPdfLang: 'ar' | 'fr';
  /** Scheduled daily backup settings */
  autoBackupEnabled?: boolean;
  /** HH:MM local time after which the daily automatic backup runs (default 18:00) */
  autoBackupTime?: string;
  /** Number of snapshots kept in local Backup Vault (default 14) */
  backupRetentionDays?: number;
  /** Optional custom backup folder path (Electron desktop only) */
  backupFolder?: string;
  /** YYYY-MM-DD of the last completed daily auto-backup */
  lastAutoBackupDate?: string;
  /** Automatically check GitHub Releases for OTA updates on startup (Electron desktop) */
  autoUpdateCheck?: boolean;
}

export interface ProducerMonthStatement {
  producer: Producer;
  month: string; // YYYY-MM
  liters: number;
  matinLiters: number;
  soirLiters: number;
  deliveriesCount: number;
  milkAmount: number;
  bags5n: number;
  bags7n: number;
  alimentAmount: number;
  avanceAmount: number;
  /** Unpaid Crédit carried in automatically from previous months */
  carriedDebt: number;
  /** Cash debt payments recorded during this month */
  paymentsAmount: number;
  /** Effective debt after subtracting this month's cash payments */
  effectiveDebt: number;
  /** Extra cash payment above carriedDebt (credits the producer's account) */
  surplusPayment: number;
  /** Net cash to pay producer at month end (>= 0) */
  reste: number;
  /** Amount of this month's Reste already paid out to the producer (cash/check/virement) */
  payoutsPaid: number;
  /** Remaining cash still owed to the producer for this month (max(0, reste - payoutsPaid)) */
  resteUnpaid: number;
  /** Month-end payout status for Reste */
  payoutStatus: 'none' | 'unpaid' | 'partial' | 'paid';
  /** Unpaid balance owed by producer -> automatically transfers as next month's carriedDebt */
  credit: number;
}

export interface CollectorMonthStats {
  collector: Collector;
  producerCount: number;
  activeProducerCount: number;
  producerLiters: number;
  matinLiters: number;
  soirLiters: number;
  dockFlowmeterLiters: number;
  collectorDeclaredLiters: number;
  /** dockFlowmeterLiters - producerLiters */
  dockVsProducerDiff: number;
  dockVsProducerPct: number;
  /** dockFlowmeterLiters - collectorDeclaredLiters */
  dockVsDeclaredDiff: number;
  totalMilkAmount: number;
  bags5n: number;
  bags7n: number;
  totalAliment: number;
  totalAvance: number;
  totalDette: number;
  totalPayments: number;
  totalReste: number;
  totalCredit: number;
}

export interface DailySeriesPoint {
  day: number;
  date: string;
  matinLiters: number;
  soirLiters: number;
  totalLiters: number;
  dockLiters: number;
}

export interface BusinessAlert {
  severity: 'danger' | 'warning' | 'info';
  title: string;
  detail: string;
  actionType?: 'collector' | 'producer' | 'client';
  targetId?: number;
}

export interface TopProducerShare {
  producer: Producer;
  collectorName: string;
  liters: number;
  matinLiters: number;
  soirLiters: number;
  sharePct: number;
  milkAmount: number;
}

export interface OwnerAnalytics {
  /** Direct purchase cost lost on factory-rejected liters */
  rejectedCostTnd: number;
  /** Milk gross margin + Feed profit - Rejected milk loss */
  combinedNetProfit: number;
  /** Combined net profit divided by sold (or collected) liters (TND/L) */
  netMarginPerLiter: number;
  /** Number of collection days with > 0 L */
  activeDays: number;
  /** Average liters collected per active day */
  avgDailyLiters: number;
  /** Projected end-of-month collection volume based on current daily run-rate */
  projectedMonthLiters: number;
  /** Rejection percentage out of total shipped factory liters */
  rejectionRatePct: number;
  /** Realized monthly cashflow (Client inflows + Debt collections - Producer payouts - Advances) */
  realizedCashFlow: number;
  /** Lab quality averages across factory delivery slips */
  avgFactoryDensity?: number;
  avgFactoryFat?: number;
  avgFactoryWater?: number;
  labPassRatePct?: number;
  bonsWithLabCount: number;
}

export interface MonthlyAnalytics {
  month: string;
  totalLiters: number;
  matinLiters: number;
  soirLiters: number;
  totalMilkCost: number;
  dockFlowmeterLiters: number;
  collectorDeclaredLiters: number;
  dockVsProducerDiff: number;
  dockVsProducerPct: number;
  soldLiters: number;
  rejectedSoldLiters: number;
  soldRevenue: number;
  clientPaymentsMonth: number;
  totalClientReceivable: number;
  milkGrossMargin: number;
  tankRemainingLiters: number;
  tankFillPct: number;
  bags5n: number;
  bags7n: number;
  feedRevenue: number;
  feedProfit: number;
  totalAvance: number;
  totalCarriedDebt: number;
  totalPayments: number;
  totalEffectiveDebt: number;
  totalReste: number;
  totalRestePaid: number;
  totalResteUnpaid: number;
  producersToPayCount: number;
  producersPaidCount: number;
  totalCreditNextMonth: number;
  activeProducers: number;
  totalProducers: number;
  dailySeries: DailySeriesPoint[];
  collectorStats: CollectorMonthStats[];
  clientStats: ClientMonthStats[];
  topDebtors: ProducerMonthStatement[];
  topProducers: TopProducerShare[];
  ownerMetrics: OwnerAnalytics;
  alerts: BusinessAlert[];
}

export interface AppSnapshot {
  settings: AppSettings;
  collectors: Collector[];
  producers: Producer[];
  deliveries: Delivery[];
  dockMeasurements: DockMeasurement[];
  txs: AccountTx[];
  sales: MilkSale[];
  clients: Client[];
  clientPayments: ClientPayment[];
  payouts?: ProducerPayout[];
}
