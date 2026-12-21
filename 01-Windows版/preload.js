const { contextBridge, ipcRenderer } = require('electron');

const versionPrefix = '--wusiyu-version=';
contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.argv.find(arg => arg.startsWith(versionPrefix))?.slice(versionPrefix.length) || '',
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates')
});
