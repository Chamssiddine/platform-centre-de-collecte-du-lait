import type {
  AppSettings,
  AppSnapshot,
  BackupRecord,
  Client,
  ClientPayment,
  Collector,
  Producer,
  ProducerPayout,
  Delivery,
  DockMeasurement,
  AccountTx,
  MilkSale,
} from './types.js';

const DB_NAME_PROD = 'LaitCollecteDB';
const DB_NAME_DEMO = 'LaitCollecteDB_DEMO';
const DB_VERSION = 4;
const DEMO_SESSION_KEY = 'horizon_lait_demo_mode';

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'main',
  centerName: 'STE EL AMAL SIDI AMMAR',
  supplierCode: '5005774',
  address: 'Tunisie',
  phone: '',
  pricePerLiter: 1.34,
  priceBag5n: 68,
  priceBag7n: 72,
  feedCost5n: 63,
  feedCost7n: 67,
  sellPricePerLiter: 1.48,
  tankCapacity: 15000,
  pulseCalibrationFactor: 0.00238,
  defaultPdfLang: 'ar',
  autoBackupEnabled: true,
  autoBackupTime: '18:00',
  backupRetentionDays: 14,
  backupFolder: '',
  lastAutoBackupDate: '',
  autoUpdateCheck: true,
};

const DATA_STORE_NAMES = [
  'settings',
  'collectors',
  'producers',
  'deliveries',
  'dockMeasurements',
  'txs',
  'sales',
  'clients',
  'clientPayments',
  'payouts',
] as const;

let demoModeActive = (() => {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DEMO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
})();

let dbInstance: IDBDatabase | null = null;
let openedDbName: string | null = null;

function activeDbName(): string {
  return demoModeActive ? DB_NAME_DEMO : DB_NAME_PROD;
}

export function openDB(): Promise<IDBDatabase> {
  const targetName = activeDbName();
  if (dbInstance && openedDbName === targetName) return Promise.resolve(dbInstance);
  if (dbInstance) {
    try { dbInstance.close(); } catch { /* ignore */ }
    dbInstance = null;
    openedDbName = null;
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(targetName, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = (ev.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('collectors')) {
        db.createObjectStore('collectors', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('producers')) {
        const st = db.createObjectStore('producers', { keyPath: 'id', autoIncrement: true });
        st.createIndex('collectorId', 'collectorId', { unique: false });
        st.createIndex('code', 'code', { unique: false });
      }
      if (!db.objectStoreNames.contains('deliveries')) {
        const st = db.createObjectStore('deliveries', { keyPath: 'id', autoIncrement: true });
        st.createIndex('producerId', 'producerId', { unique: false });
        st.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('dockMeasurements')) {
        const st = db.createObjectStore('dockMeasurements', { keyPath: 'id', autoIncrement: true });
        st.createIndex('collectorId', 'collectorId', { unique: false });
        st.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('txs')) {
        const st = db.createObjectStore('txs', { keyPath: 'id', autoIncrement: true });
        st.createIndex('producerId', 'producerId', { unique: false });
        st.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('sales')) {
        const st = db.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
        st.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('clients')) {
        db.createObjectStore('clients', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('clientPayments')) {
        const st = db.createObjectStore('clientPayments', { keyPath: 'id', autoIncrement: true });
        st.createIndex('clientId', 'clientId', { unique: false });
        st.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('backups')) {
        const st = db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        st.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('payouts')) {
        const st = db.createObjectStore('payouts', { keyPath: 'id', autoIncrement: true });
        st.createIndex('producerId', 'producerId', { unique: false });
        st.createIndex('month', 'month', { unique: false });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      openedDbName = targetName;
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function getByKey<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function addItem<T>(storeName: string, value: T): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).add(value);
    req.onsuccess = () => resolve(req.result as number);
    req.onerror = () => reject(req.error);
  });
}

async function addMany<T>(storeName: string, values: T[]): Promise<void> {
  if (values.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const v of values) store.add(v);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteMany(storeName: string, keys: IDBValidKey[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const k of keys) store.delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putItem<T>(storeName: string, value: T): Promise<IDBValidKey> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deleteItem(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function clearStore(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  init: openDB,

  isDemoMode(): boolean {
    return demoModeActive;
  },

  async setDemoMode(enabled: boolean): Promise<void> {
    if (demoModeActive === enabled && dbInstance && openedDbName === activeDbName()) return;
    demoModeActive = enabled;
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (enabled) sessionStorage.setItem(DEMO_SESSION_KEY, '1');
        else sessionStorage.removeItem(DEMO_SESSION_KEY);
      }
    } catch { /* ignore */ }
    if (dbInstance) {
      try { dbInstance.close(); } catch { /* ignore */ }
      dbInstance = null;
      openedDbName = null;
    }
    await openDB();
  },

  settings: {
    async get(): Promise<AppSettings> {
      const saved = await getByKey<AppSettings>('settings', 'main');
      return saved ? { ...DEFAULT_SETTINGS, ...saved } : { ...DEFAULT_SETTINGS };
    },
    async save(s: AppSettings): Promise<void> {
      await putItem('settings', { ...DEFAULT_SETTINGS, ...s, id: 'main' });
    },
  },

  collectors: {
    getAll: () => getAll<Collector>('collectors'),
    get: (id: number) => getByKey<Collector>('collectors', id),
    add: (c: Omit<Collector, 'id'>) => addItem('collectors', c),
    put: (c: Collector) => putItem('collectors', c),
    delete: (id: number) => deleteItem('collectors', id),
  },

  producers: {
    getAll: () => getAll<Producer>('producers'),
    get: (id: number) => getByKey<Producer>('producers', id),
    add: (p: Omit<Producer, 'id'>) => addItem('producers', p),
    put: (p: Producer) => putItem('producers', p),
    delete: (id: number) => deleteItem('producers', id),
  },

  deliveries: {
    getAll: () => getAll<Delivery>('deliveries'),
    add: (d: Omit<Delivery, 'id'>) => addItem('deliveries', d),
    addMany: (ds: Omit<Delivery, 'id'>[]) => addMany('deliveries', ds),
    put: (d: Delivery) => putItem('deliveries', d),
    delete: (id: number) => deleteItem('deliveries', id),
    deleteMany: (ids: number[]) => deleteMany('deliveries', ids),
  },

  dockMeasurements: {
    getAll: () => getAll<DockMeasurement>('dockMeasurements'),
    add: (m: Omit<DockMeasurement, 'id'>) => addItem('dockMeasurements', m),
    put: (m: DockMeasurement) => putItem('dockMeasurements', m),
    delete: (id: number) => deleteItem('dockMeasurements', id),
  },

  txs: {
    getAll: () => getAll<AccountTx>('txs'),
    add: (t: Omit<AccountTx, 'id'>) => addItem('txs', t),
    addMany: (ts: Omit<AccountTx, 'id'>[]) => addMany('txs', ts),
    put: (t: AccountTx) => putItem('txs', t),
    delete: (id: number) => deleteItem('txs', id),
    deleteMany: (ids: number[]) => deleteMany('txs', ids),
  },

  sales: {
    getAll: () => getAll<MilkSale>('sales'),
    add: (s: Omit<MilkSale, 'id'>) => addItem('sales', s),
    put: (s: MilkSale) => putItem('sales', s),
    delete: (id: number) => deleteItem('sales', id),
  },

  clients: {
    getAll: () => getAll<Client>('clients'),
    get: (id: number) => getByKey<Client>('clients', id),
    add: (c: Omit<Client, 'id'>) => addItem('clients', c),
    put: (c: Client) => putItem('clients', c),
    delete: (id: number) => deleteItem('clients', id),
  },

  clientPayments: {
    getAll: () => getAll<ClientPayment>('clientPayments'),
    add: (p: Omit<ClientPayment, 'id'>) => addItem('clientPayments', p),
    put: (p: ClientPayment) => putItem('clientPayments', p),
    delete: (id: number) => deleteItem('clientPayments', id),
  },

  payouts: {
    getAll: () => getAll<ProducerPayout>('payouts'),
    add: (p: Omit<ProducerPayout, 'id'>) => addItem('payouts', p),
    put: (p: ProducerPayout) => putItem('payouts', p),
    delete: (id: number) => deleteItem('payouts', id),
  },

  backups: {
    getAll: () => getAll<BackupRecord>('backups'),
    get: (id: number) => getByKey<BackupRecord>('backups', id),
    add: (b: Omit<BackupRecord, 'id'>) => addItem('backups', b),
    delete: (id: number) => deleteItem('backups', id),
  },

  async loadSnapshot(): Promise<AppSnapshot> {
    const [settings, collectors, producers, deliveries, dockMeasurements, txs, sales, clients, clientPayments, payouts] = await Promise.all([
      this.settings.get(),
      this.collectors.getAll(),
      this.producers.getAll(),
      this.deliveries.getAll(),
      this.dockMeasurements.getAll(),
      this.txs.getAll(),
      this.sales.getAll(),
      this.clients.getAll(),
      this.clientPayments.getAll(),
      this.payouts.getAll(),
    ]);
    return { settings, collectors, producers, deliveries, dockMeasurements, txs, sales, clients, clientPayments, payouts };
  },

  async clearAll(): Promise<void> {
    // Deliberately preserves the `backups` store so emergency snapshots are never lost on reset
    for (const s of DATA_STORE_NAMES) {
      await clearStore(s);
    }
  },

  async restoreSnapshot(snap: AppSnapshot): Promise<void> {
    await this.clearAll();
    if (snap.settings) await this.settings.save(snap.settings);
    for (const c of snap.collectors || []) await putItem('collectors', c);
    for (const p of snap.producers || []) await putItem('producers', p);
    for (const d of snap.deliveries || []) await putItem('deliveries', d);
    for (const m of snap.dockMeasurements || []) await putItem('dockMeasurements', m);
    for (const t of snap.txs || []) await putItem('txs', t);
    for (const s of snap.sales || []) await putItem('sales', s);
    for (const cl of snap.clients || []) await putItem('clients', cl);
    for (const cp of snap.clientPayments || []) await putItem('clientPayments', cp);
    for (const po of snap.payouts || []) await putItem('payouts', po);
  },
};
