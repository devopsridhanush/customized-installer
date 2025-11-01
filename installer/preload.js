const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  startInstallation: () => ipcRenderer.invoke('start-install'), // ✅ correct name
  onLog: (callback) => ipcRenderer.on('log', (_, line) => callback(line)) // ✅ match index.html
});
