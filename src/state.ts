import { db, DEFAULT_SETTINGS } from './db.js';
import type { AppSnapshot } from './types.js';
import { getThreeDayBlocks } from './engine.js';

export type ScreenId =
  | 'analytics'
  | 'collecte'
  | 'history'
  | 'rapport'
  | 'quai'
  | 'clients'
  | 'producers'
  | 'collectors'
  | 'settings';
export type EntryMode = '3day' | '1day' | 'month';

export interface AppState {
  screen: ScreenId;
  month: string; // YYYY-MM
  selectedCollectorId: number | null;
  entryMode: EntryMode;
  blockIdx: number;
  selectedDate: string; // YYYY-MM-DD
  profileProducerId: number | null;
  profileCollectorId: number | null;
  profileClientId: number | null;
  snapshot: AppSnapshot;
  listeners: Set<() => void>;
}

const todayIso = new Date().toISOString().slice(0, 10);
const currentMonth = todayIso.slice(0, 7);

export const state: AppState = {
  screen: 'analytics',
  month: currentMonth,
  selectedCollectorId: null,
  entryMode: '3day',
  blockIdx: 0,
  selectedDate: todayIso,
  profileProducerId: null,
  profileCollectorId: null,
  profileClientId: null,
  snapshot: {
    settings: { ...DEFAULT_SETTINGS },
    collectors: [],
    producers: [],
    deliveries: [],
    dockMeasurements: [],
    txs: [],
    sales: [],
    clients: [],
    clientPayments: [],
    payouts: [],
  },
  listeners: new Set(),
};

export function subscribe(fn: () => void): () => void {
  state.listeners.add(fn);
  return () => state.listeners.delete(fn);
}

export function notify(): void {
  for (const fn of state.listeners) fn();
}

export async function reloadSnapshot(triggerRender = true): Promise<AppSnapshot> {
  state.snapshot = await db.loadSnapshot();
  // Ensure selectedCollectorId still exists
  if (
    state.selectedCollectorId !== null &&
    !state.snapshot.collectors.some(c => c.id === state.selectedCollectorId)
  ) {
    state.selectedCollectorId = null;
  }
  // Ensure selectedDate stays within selected month
  if (!state.selectedDate.startsWith(state.month)) {
    state.selectedDate = `${state.month}-01`;
  }
  const blocks = getThreeDayBlocks(state.month);
  if (state.blockIdx >= blocks.length) state.blockIdx = 0;

  if (triggerRender) notify();
  return state.snapshot;
}

export function setMonth(newMonth: string): void {
  if (!/^\d{4}-\d{2}$/.test(newMonth)) return;
  state.month = newMonth;
  if (!state.selectedDate.startsWith(newMonth)) {
    state.selectedDate = `${newMonth}-01`;
  }
  const blocks = getThreeDayBlocks(newMonth);
  if (state.blockIdx >= blocks.length) state.blockIdx = 0;
  notify();
}

export function navigate(screen: ScreenId, opts?: { collectorId?: number | null; producerId?: number | null }): void {
  state.screen = screen;
  if (opts && 'collectorId' in opts) {
    if (screen === 'collectors') {
      state.profileCollectorId = opts.collectorId ?? null;
    } else {
      state.selectedCollectorId = opts.collectorId ?? null;
    }
  }
  if (opts && 'producerId' in opts) {
    state.profileProducerId = opts.producerId ?? null;
  }
  if (screen !== 'producers' && !(opts && 'producerId' in opts)) {
    // Keep or clear? Keeping profile IDs clear when switching via sidebar feels cleaner
  }
  notify();
}

export function openProducerProfile(producerId: number): void {
  state.profileProducerId = producerId;
  state.screen = 'producers';
  notify();
}

export function openCollectorProfile(collectorId: number): void {
  state.profileCollectorId = collectorId;
  state.screen = 'collectors';
  notify();
}

export function openClientProfile(clientId: number): void {
  state.profileClientId = clientId;
  state.screen = 'clients';
  notify();
}
