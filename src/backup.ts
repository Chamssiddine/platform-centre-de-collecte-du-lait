import { db } from './db.js';
import { triggerFileDownload } from './export.js';
import type { AppSnapshot, BackupRecord } from './types.js';

let schedulerTimer: number | null = null;

function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function localTimeHm(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function formatBackupTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function listBackups(): Promise<BackupRecord[]> {
  const all = await db.backups.getAll();
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Creates a full JSON snapshot in the internal Backup Vault (with retention cleanup),
 * writes directly to disk when running inside Electron desktop, and optionally triggers
 * an immediate browser file download.
 */
export async function createBackupSnapshot(opts?: {
  trigger?: 'manual' | 'daily_auto' | 'pre_reset';
  downloadFile?: boolean;
  label?: string;
  nowDate?: Date;
}): Promise<{ record: BackupRecord; diskPath?: string }> {
  const nowDate = opts?.nowDate || new Date();
  const trigger = opts?.trigger || 'manual';
  const dateKey = localDateKey(nowDate);
  const snap = await db.loadSnapshot();
  const payloadJson = JSON.stringify(snap, null, 2);
  const sizeBytes = new TextEncoder().encode(payloadJson).byteLength;

  const defaultLabel =
    trigger === 'daily_auto'
      ? `Sauvegarde auto quotidienne (${dateKey})`
      : trigger === 'pre_reset'
        ? `Sécurité avant réinitialisation (${dateKey})`
        : `Sauvegarde manuelle (${dateKey} ${localTimeHm(nowDate)})`;

  const recInput: Omit<BackupRecord, 'id'> = {
    createdAt: nowDate.getTime(),
    dateKey,
    trigger,
    label: opts?.label || defaultLabel,
    producersCount: snap.producers.length,
    deliveriesCount: snap.deliveries.length,
    salesCount: snap.sales.length,
    sizeBytes,
    payloadJson,
  };

  const id = await db.backups.add(recInput);
  const record: BackupRecord = { id, ...recInput };

  // Enforce retention limit (keep latest N backups)
  const retention = Math.max(3, Math.min(90, snap.settings.backupRetentionDays ?? 14));
  const all = await listBackups();
  if (all.length > retention) {
    const stale = all.slice(retention);
    for (const s of stale) {
      if (s.id) await db.backups.delete(s.id);
    }
  }

  const stamp = `${dateKey}_${localTimeHm(nowDate).replace(':', 'h')}`;
  const filename = `horizon-lait-backup-${stamp}.json`;
  let diskPath: string | undefined;

  // In Electron desktop: silently write to configured backup folder (or Documents\HorizonLait-Backups)
  const api = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  if (api?.writeBackupFile) {
    try {
      const res = await api.writeBackupFile({
        folder: snap.settings.backupFolder || '',
        filename,
        content: payloadJson,
      });
      if (res?.saved) diskPath = res.filePath;
    } catch { /* non-fatal; vault snapshot is already persisted */ }
  } else if (opts?.downloadFile && typeof document !== 'undefined') {
    triggerFileDownload(payloadJson, filename, 'application/json;charset=utf-8');
  }

  return { record, diskPath };
}

export function downloadBackupRecord(record: BackupRecord): void {
  const filename = `horizon-lait-backup-${record.dateKey}-${record.id || 'snap'}.json`;
  triggerFileDownload(record.payloadJson, filename, 'application/json;charset=utf-8');
}

export async function restoreFromBackupId(backupId: number): Promise<AppSnapshot> {
  const rec = await db.backups.get(backupId);
  if (!rec) throw new Error('Sauvegarde introuvable.');
  const snap = JSON.parse(rec.payloadJson) as AppSnapshot;
  if (!snap || !Array.isArray(snap.producers)) throw new Error('Contenu de sauvegarde invalide.');
  await db.restoreSnapshot(snap);
  return snap;
}

/**
 * Checks whether today's scheduled daily backup is due and runs it once per day.
 * Never runs while in isolated Demo Mode, and skips completely empty databases.
 */
export async function checkAndRunDailyBackup(nowDate = new Date()): Promise<BackupRecord | null> {
  if (db.isDemoMode()) return null;

  const snap = await db.loadSnapshot();
  const s = snap.settings;
  if (s.autoBackupEnabled === false) return null;

  // Skip backing up a completely empty brand-new database
  const hasRealData =
    snap.collectors.length > 0 ||
    snap.producers.length > 0 ||
    snap.clients.length > 0 ||
    snap.deliveries.length > 0 ||
    snap.sales.length > 0;
  if (!hasRealData) return null;

  const todayKey = localDateKey(nowDate);
  if (s.lastAutoBackupDate === todayKey) return null;

  const scheduledHm = s.autoBackupTime || '18:00';
  const currentHm = localTimeHm(nowDate);

  // Run if we've reached/passed today's scheduled time, OR if no backup has ever been taken / yesterday was missed
  const missedPriorDay = !s.lastAutoBackupDate || s.lastAutoBackupDate < todayKey;
  const pastScheduledTime = currentHm >= scheduledHm;
  const alreadyHaveTodayInVault = (await db.backups.getAll()).some(
    b => b.dateKey === todayKey && b.trigger === 'daily_auto'
  );
  if (alreadyHaveTodayInVault) return null;

  if (!pastScheduledTime && !(missedPriorDay && !s.lastAutoBackupDate)) {
    return null;
  }

  const { record } = await createBackupSnapshot({
    trigger: 'daily_auto',
    downloadFile: false,
    nowDate,
  });

  await db.settings.save({
    ...s,
    lastAutoBackupDate: todayKey,
  });

  return record;
}

export function startDailyBackupScheduler(onAutoBackup?: (rec: BackupRecord) => void): void {
  if (schedulerTimer !== null) return;
  const tick = async () => {
    try {
      const rec = await checkAndRunDailyBackup();
      if (rec && onAutoBackup) onAutoBackup(rec);
    } catch { /* silent background check */ }
  };
  // Initial check shortly after boot, then every 5 minutes
  window.setTimeout(() => { void tick(); }, 2500);
  schedulerTimer = window.setInterval(() => { void tick(); }, 5 * 60 * 1000);
}
