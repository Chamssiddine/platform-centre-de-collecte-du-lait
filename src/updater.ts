import { createBackupSnapshot } from './backup.js';
import { db } from './db.js';
import { notify } from './state.js';

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'rolling-back'
  | 'error';

export interface ReleaseEntry {
  tag: string;
  version: string;
  name: string;
  publishedAt: string;
  notes: string;
  downloadUrl: string;
  filename: string;
  sizeBytes: number;
  relation: 'current' | 'newer' | 'older';
}

export interface UpdaterState {
  supported: boolean;
  currentVersion: string;
  status: UpdatePhase;
  availableVersion?: string;
  releaseDate?: string;
  downloadUrl?: string;
  filename?: string;
  percent: number;
  message: string;
  releases: ReleaseEntry[];
  releasesLoaded: boolean;
  releasesError?: string;
}

export const updaterState: UpdaterState = {
  supported: false,
  currentVersion: '1.0.0',
  status: 'idle',
  percent: 0,
  message: '',
  releases: [],
  releasesLoaded: false,
};

function getApi(): any {
  return typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
}

let initialized = false;

export async function initUpdater(autoCheck = true): Promise<void> {
  if (initialized) return;
  initialized = true;
  const api = getApi();
  if (!api?.checkForUpdates) {
    updaterState.supported = false;
    return;
  }

  updaterState.supported = true;

  if (api.onUpdateStatus) {
    api.onUpdateStatus((payload: Partial<UpdaterState>) => {
      Object.assign(updaterState, payload);
      notify();
    });
  }

  try {
    if (api.getAppVersion) {
      updaterState.currentVersion = await api.getAppVersion();
      notify();
    }
  } catch { /* fallback 1.0.0 */ }

  if (autoCheck) {
    window.setTimeout(() => {
      if (updaterState.status === 'idle') {
        void checkForUpdates();
      }
    }, 3500);
  }
}

export async function checkForUpdates(): Promise<void> {
  const api = getApi();
  if (!api?.checkForUpdates) return;
  if (updaterState.status === 'downloading' || updaterState.status === 'rolling-back') return;
  updaterState.status = 'checking';
  updaterState.message = 'Recherche de mises à jour...';
  notify();
  try {
    await api.checkForUpdates();
  } catch (err: any) {
    updaterState.status = 'error';
    updaterState.message = `Erreur : ${err?.message || err}`;
    notify();
  }
}

export async function downloadAndPrepareUpdate(): Promise<{ ok: boolean; error?: string }> {
  const api = getApi();
  if (!api?.downloadUpdate) return { ok: false, error: 'Non supporté hors Desktop.' };

  // Create automatic safety backup of real data before updating
  if (!db.isDemoMode()) {
    try {
      await createBackupSnapshot({ trigger: 'pre_reset', label: `Sécurité avant mise à jour v${updaterState.availableVersion || ''}`, downloadFile: false });
    } catch { /* non-fatal */ }
  }

  updaterState.status = 'downloading';
  updaterState.percent = 0;
  updaterState.message = 'Démarrage du téléchargement...';
  notify();

  const res = await api.downloadUpdate();
  if (res && res.ok === false && updaterState.downloadUrl && api.rollbackToRelease) {
    // Fallback for dev/direct download via installer asset URL
    return await api.rollbackToRelease({
      version: updaterState.availableVersion,
      downloadUrl: updaterState.downloadUrl,
      filename: updaterState.filename,
    });
  }
  return res || { ok: true };
}

export async function installDownloadedUpdate(): Promise<void> {
  const api = getApi();
  if (!api?.installUpdateNow) return;
  if (!db.isDemoMode()) {
    try {
      await createBackupSnapshot({ trigger: 'pre_reset', label: `Sécurité avant installation v${updaterState.availableVersion || ''}`, downloadFile: false });
    } catch { /* non-fatal */ }
  }
  await api.installUpdateNow();
}

export async function loadAvailableReleases(): Promise<ReleaseEntry[]> {
  const api = getApi();
  if (!api?.listReleases) return [];
  const res = await api.listReleases();
  updaterState.releasesLoaded = true;
  if (res?.currentVersion) updaterState.currentVersion = res.currentVersion;
  if (res?.ok) {
    updaterState.releases = res.releases || [];
    updaterState.releasesError = undefined;
  } else {
    updaterState.releases = [];
    updaterState.releasesError = res?.error || 'Impossible de contacter GitHub Releases (hors-ligne ?)';
  }
  notify();
  return updaterState.releases;
}

export async function rollbackToVersion(rel: ReleaseEntry): Promise<{ ok: boolean; error?: string }> {
  const api = getApi();
  if (!api?.rollbackToRelease) {
    return { ok: false, error: 'Le rollback est disponible uniquement dans l’application Windows Desktop.' };
  }

  // Always protect real client data before rolling back to an older version
  if (!db.isDemoMode()) {
    try {
      await createBackupSnapshot({
        trigger: 'pre_reset',
        label: `Sécurité avant rollback vers v${rel.version}`,
        downloadFile: false,
      });
    } catch { /* non-fatal */ }
  }

  updaterState.status = 'rolling-back';
  updaterState.availableVersion = rel.version;
  updaterState.percent = 0;
  updaterState.message = `Téléchargement de v${rel.version}...`;
  notify();

  const res = await api.rollbackToRelease({
    version: rel.version,
    downloadUrl: rel.downloadUrl,
    filename: rel.filename,
  });
  if (!res?.ok) {
    updaterState.status = 'error';
    updaterState.message = res?.error || 'Échec du rollback';
    notify();
  }
  return res || { ok: false };
}
