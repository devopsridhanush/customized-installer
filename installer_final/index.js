const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  goToScreen: (screenName) => ipcRenderer.send('go-to-screen', screenName),
  minimize: () => ipcRenderer.send('minimize-window'),
  close: () => ipcRenderer.send('close-window'),
  chooseDirectory: () => ipcRenderer.invoke('choose-directory'),
  getDiskFreeSpace: (folderPath) => ipcRenderer.invoke('get-disk-free-space', folderPath),
  startInstall: (path) => ipcRenderer.invoke('start-installation-process', path),

  // ✅ new: progress and error listeners
  onInstallProgress: (callback) => ipcRenderer.on('install-progress', callback),
  onInstallError: (callback) => ipcRenderer.on('install-error', callback),
  runOfficeSideload: (manifestPath) => ipcRenderer.invoke('runOfficeSideload', manifestPath),
  onFinishButtonClick: (callback) => ipcRenderer.on('finish-btn-click', callback),
  checkInstalled: () => ipcRenderer.invoke('check-installed'),
  startRepair:   () => ipcRenderer.invoke('start-repair'),
  // uninstall (in-app)
  startUninstall: () => ipcRenderer.invoke('start-uninstall'),
  onUninstallProgress: (cb) => ipcRenderer.on('uninstall-progress', cb),
  onUninstallError: (cb) => ipcRenderer.on('uninstall-error', cb),
  finishAndCleanup: (installDir) => ipcRenderer.invoke('finish-and-cleanup', installDir),
  onInstallError: (callback) => ipcRenderer.on('install-error', callback),
});
