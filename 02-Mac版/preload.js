const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame && location.origin === 'http://127.0.0.1:5980') {
  const prefix = '--wusiyu-version=';
  const version = process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? '';

  contextBridge.exposeInMainWorld('electronAPI', {
    checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
    version
  });
}
