// preload_uninstall.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // NAV + window controls (kept)
  goToScreen: (name) => ipcRenderer.send('go-to-screen', name),
  minimize:   () => ipcRenderer.send('minimize-window'),
  close:      () => ipcRenderer.send('close-window'),

  // Uninstall lifecycle
  startUninstall: () => ipcRenderer.invoke('start-uninstall'),
  getStateInfo:   () => ipcRenderer.invoke('get-state-info'),

  // Uninstall events -> renderer
  onUninstallProgress: (handler) => ipcRenderer.on('uninstall-progress', (_e, p) => handler(_e, p)),
  onUninstallError:    (handler) => ipcRenderer.on('uninstall-error', (_e, msg) => handler(_e, msg)),
  onUninstallDone:     (handler) => ipcRenderer.on('uninstall-done', (_e, payload) => handler(_e, payload)),
  // NEW: ask main to delete the install dir (in background) and then close
  finishAndCleanup: () => ipcRenderer.invoke('finish-and-cleanup'),
});
