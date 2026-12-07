const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let mainWindow = null;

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

  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
