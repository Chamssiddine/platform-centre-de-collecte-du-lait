const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  reloadApp: () => ipcRenderer.send('app-reload'),
  savePdf: (opts) => ipcRenderer.invoke('save-pdf', opts),
  getDefaultBackupFolder: () => ipcRenderer.invoke('get-default-backup-folder'),
  chooseBackupFolder: () => ipcRenderer.invoke('choose-backup-folder'),
  writeBackupFile: (opts) => ipcRenderer.invoke('write-backup-file', opts),

  // OTA Auto-Update & Version Rollback API
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdateNow: () => ipcRenderer.invoke('install-update-now'),
  listReleases: () => ipcRenderer.invoke('list-releases'),
  rollbackToRelease: (opts) => ipcRenderer.invoke('rollback-to-release', opts),
  onUpdateStatus: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
});
