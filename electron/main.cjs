const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const https = require('https');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const GITHUB_OWNER = 'Chamssiddine';
const GITHUB_REPO = 'platform-centre-de-collecte-du-lait';

function getCurrentAppVersion() {
  if (!app.isPackaged) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
      if (pkg && pkg.version) return String(pkg.version);
    } catch {}
  }
  return app.getVersion();
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('-')[0].split('.').map(Number);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `Horizon-Lait/${getCurrentAppVersion()}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 15000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          resolve(httpsGetJson(res.headers.location));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GitHub API HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try { resolve(JSON.parse(body)); }
          catch (err) { reject(err); }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Délai dépassé')); });
  });
}

function downloadFileWithProgress(url, destPath, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('Trop de redirections'));
      return;
    }
    const req = https.get(
      url,
      { headers: { 'User-Agent': `Horizon-Lait/${getCurrentAppVersion()}` }, timeout: 60000 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          resolve(downloadFileWithProgress(res.headers.location, destPath, onProgress, redirects + 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Téléchargement échoué (HTTP ${res.statusCode})`));
          return;
        }
        const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let received = 0;
        const out = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          received += chunk.length;
          if (total > 0 && onProgress) {
            onProgress(Math.min(100, Math.round((received / total) * 100)));
          }
        });
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve(destPath)));
        out.on('error', (err) => {
          try { fs.unlinkSync(destPath); } catch {}
          reject(err);
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Téléchargement interrompu (timeout)')); });
  });
}

async function fetchGitHubReleases() {
  const raw = await httpsGetJson(
    `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=12`
  );
  const current = getCurrentAppVersion();
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((r) => !r.draft)
    .map((r) => {
      const version = String(r.tag_name || r.name || '').replace(/^v/i, '').trim();
      const assets = Array.isArray(r.assets) ? r.assets : [];
      const exeAsset =
        assets.find((a) => /\.exe$/i.test(a.name) && !/no-password/i.test(a.name)) ||
        assets.find((a) => /\.exe$/i.test(a.name));
      const cmp = compareSemver(version, current);
      return {
        tag: r.tag_name || `v${version}`,
        version,
        name: r.name || r.tag_name || version,
        publishedAt: r.published_at || r.created_at || '',
        notes: String(r.body || '').slice(0, 400),
        downloadUrl: exeAsset ? exeAsset.browser_download_url : '',
        filename: exeAsset ? exeAsset.name : '',
        sizeBytes: exeAsset ? exeAsset.size : 0,
        relation: cmp === 0 ? 'current' : cmp > 0 ? 'newer' : 'older',
      };
    })
    .filter((r) => r.version);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let mainWindow = null;

  function emitUpdateStatus(payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-status', {
        currentVersion: getCurrentAppVersion(),
        ...payload,
      });
    }
  }

  let autoUpdaterHasUpdate = false;

  function setupAutoUpdater() {
    if (!autoUpdater) return;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = true;
    try {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: GITHUB_OWNER,
        repo: GITHUB_REPO,
      });
    } catch { /* fallback to app-update.yml if present */ }

    autoUpdater.on('checking-for-update', () => {
      emitUpdateStatus({ status: 'checking', message: 'Recherche de mises à jour...' });
    });
    autoUpdater.on('update-available', (info) => {
      autoUpdaterHasUpdate = true;
      emitUpdateStatus({
        status: 'available',
        availableVersion: info.version,
        releaseDate: info.releaseDate || '',
        message: `Nouvelle version v${info.version} disponible.`,
      });
    });
    autoUpdater.on('update-not-available', () => {
      autoUpdaterHasUpdate = false;
      emitUpdateStatus({
        status: 'not-available',
        message: `Vous utilisez déjà la dernière version (v${getCurrentAppVersion()}).`,
      });
    });
    autoUpdater.on('download-progress', (prog) => {
      emitUpdateStatus({
        status: 'downloading',
        percent: Math.round(prog.percent || 0),
        message: `Téléchargement : ${Math.round(prog.percent || 0)}%`,
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      emitUpdateStatus({
        status: 'downloaded',
        availableVersion: info.version,
        percent: 100,
        message: `Version v${info.version} prête à être installée.`,
      });
    });
    autoUpdater.on('error', (err) => {
      autoUpdaterHasUpdate = false;
      emitUpdateStatus({
        status: 'error',
        message: `Vérification impossible : ${err && err.message ? err.message : 'Hors-ligne'}`,
      });
    });
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  function createWindow() {
    const win = new BrowserWindow({
      width: 1400,
      height: 880,
      minWidth: 1024,
      minHeight: 680,
      title: 'Horizon Lait — Centre de Collecte',
      icon: path.join(__dirname, '..', 'horizon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    mainWindow = win;
    win.maximize();
    win.loadFile(path.join(__dirname, '..', 'index.html'));

    ipcMain.on('app-reload', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reloadIgnoringCache();
    });

    ipcMain.handle('get-app-version', () => getCurrentAppVersion());

    ipcMain.handle('check-for-updates', async () => {
      autoUpdaterHasUpdate = false;
      if (autoUpdater && app.isPackaged) {
        try {
          const res = await autoUpdater.checkForUpdates();
          const remoteVer = res?.updateInfo?.version || '';
          if (remoteVer && compareSemver(remoteVer, getCurrentAppVersion()) > 0) {
            autoUpdaterHasUpdate = true;
            // Also fetch direct GitHub release URL as fallback in case blockmap/latest.yml download fails
            try {
              const releases = await fetchGitHubReleases();
              const match = releases.find((r) => r.version === remoteVer) || releases.find((r) => r.relation === 'newer');
              if (match) {
                emitUpdateStatus({
                  status: 'available',
                  availableVersion: match.version,
                  releaseDate: match.publishedAt,
                  downloadUrl: match.downloadUrl,
                  filename: match.filename,
                  message: `Nouvelle version v${match.version} disponible.`,
                });
              }
            } catch { /* autoUpdater event already emitted */ }
            return { ok: true, version: remoteVer };
          }
        } catch {
          // Fall through to GitHub Releases API check below
        }
      }
      // Always verify via GitHub Releases API (works in dev AND as guaranteed fallback on packaged installs)
      emitUpdateStatus({ status: 'checking', message: 'Recherche sur GitHub Releases...' });
      try {
        const releases = await fetchGitHubReleases();
        const newer = releases.find((r) => r.relation === 'newer');
        if (newer) {
          emitUpdateStatus({
            status: 'available',
            availableVersion: newer.version,
            releaseDate: newer.publishedAt,
            downloadUrl: newer.downloadUrl,
            filename: newer.filename,
            message: `Nouvelle version v${newer.version} disponible.`,
          });
        } else {
          emitUpdateStatus({
            status: 'not-available',
            message: `Application à jour (v${getCurrentAppVersion()}).`,
          });
        }
        return { ok: true, releases };
      } catch (err) {
        emitUpdateStatus({ status: 'error', message: `Vérification impossible : ${err?.message || 'Hors-ligne'}` });
        return { ok: false, error: String(err?.message || err) };
      }
    });

    ipcMain.handle('download-update', async () => {
      if (autoUpdater && app.isPackaged && autoUpdaterHasUpdate) {
        try {
          await autoUpdater.downloadUpdate();
          return { ok: true };
        } catch (err) {
          return { ok: false, error: String(err?.message || err) };
        }
      }
      return { ok: false, error: 'Bascule vers le téléchargement direct de l’installateur...' };
    });

    ipcMain.handle('install-update-now', () => {
      if (autoUpdater && app.isPackaged) {
        autoUpdater.quitAndInstall(false, true);
        return { ok: true };
      }
      return { ok: false, error: 'Installation OTA disponible uniquement dans l’application Windows installée.' };
    });

    ipcMain.handle('list-releases', async () => {
      try {
        const releases = await fetchGitHubReleases();
        return { ok: true, currentVersion: getCurrentAppVersion(), releases };
      } catch (err) {
        return { ok: false, currentVersion: getCurrentAppVersion(), releases: [], error: String(err?.message || err) };
      }
    });

    ipcMain.handle('rollback-to-release', async (_event, { version, downloadUrl, filename }) => {
      if (!downloadUrl) {
        return { ok: false, error: 'Aucun installateur Windows (.exe) trouvé pour cette version.' };
      }
      try {
        const safeFile = path.basename(filename || `Horizon-Lait-${version}.exe`);
        const dest = path.join(os.tmpdir(), `hl-rollback-${Date.now()}-${safeFile}`);
        emitUpdateStatus({
          status: 'rolling-back',
          availableVersion: version,
          percent: 0,
          message: `Téléchargement de la version v${version}...`,
        });
        await downloadFileWithProgress(downloadUrl, dest, (percent) => {
          emitUpdateStatus({
            status: 'rolling-back',
            availableVersion: version,
            percent,
            message: `Téléchargement v${version} : ${percent}%`,
          });
        });
        const stat = fs.statSync(dest);
        if (!stat.size) throw new Error('Fichier téléchargé vide');

        // Launch NSIS installer silently (/S) to install target version & relaunch Horizon Lait
        const child = spawn(dest, ['/S'], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true, installerPath: dest };
      } catch (err) {
        emitUpdateStatus({
          status: 'error',
          message: `Échec du rollback v${version} : ${err?.message || err}`,
        });
        return { ok: false, error: String(err?.message || err) };
      }
    });

    ipcMain.handle('get-default-backup-folder', () => {
      return path.join(app.getPath('documents'), 'HorizonLait-Backups');
    });

    ipcMain.handle('choose-backup-folder', async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: 'Choisir le dossier de sauvegarde automatique',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (canceled || !filePaths || !filePaths[0]) return { chosen: false };
      return { chosen: true, folder: filePaths[0] };
    });

    ipcMain.handle('write-backup-file', async (_event, { folder, filename, content }) => {
      const targetDir = folder && folder.trim()
        ? folder.trim()
        : path.join(app.getPath('documents'), 'HorizonLait-Backups');
      fs.mkdirSync(targetDir, { recursive: true });
      const safeName = path.basename(filename || `horizon-lait-backup-${Date.now()}.json`);
      const fullPath = path.join(targetDir, safeName);
      fs.writeFileSync(fullPath, content, 'utf8');
      return { saved: true, filePath: fullPath };
    });

    ipcMain.handle('save-pdf', async (_event, { html, defaultFilename, landscape }) => {
      const tmpFile = path.join(os.tmpdir(), `hl-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.html`);
      fs.writeFileSync(tmpFile, html, 'utf8');
      const hidden = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
      try {
        await hidden.loadFile(tmpFile);
        const pdfData = await hidden.webContents.printToPDF({
          printBackground: true,
          landscape: !!landscape,
          pageSize: 'A4',
          margins: { top: 0.25, bottom: 0.25, left: 0.25, right: 0.25 },
        });
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          defaultPath: defaultFilename || 'document.pdf',
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (canceled || !filePath) return { saved: false };
        fs.writeFileSync(filePath, pdfData);
        return { saved: true, filePath };
      } finally {
        hidden.destroy();
        try { fs.unlinkSync(tmpFile); } catch {}
      }
    });
  }

  app.whenReady().then(() => {
    setupAutoUpdater();
    createWindow();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
