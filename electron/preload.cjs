const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  reloadApp: () => ipcRenderer.send('app-reload'),
  savePdf: (opts) => ipcRenderer.invoke('save-pdf', opts),
  getDefaultBackupFolder: () => ipcRenderer.invoke('get-default-backup-folder'),
  chooseBackupFolder: () => ipcRenderer.invoke('choose-backup-folder'),
  writeBackupFile: (opts) => ipcRenderer.invoke('write-backup-file', opts),
});
