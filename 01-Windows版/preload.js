const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame && location.origin === 'http://127.0.0.1:5980' && location.pathname === '/') {
  const prefix = '--wusiyu-version=';
  const version = process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? '';

  contextBridge.exposeInMainWorld('electronAPI', {
    platform: process.platform,
    checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
    getApiConfig: () => ipcRenderer.invoke('desktop-ai', 'get'),
    saveApiConfig: config => ipcRenderer.invoke('desktop-ai', 'save', config),
    testApiConfig: config => ipcRenderer.invoke('desktop-ai', 'test', config),
    translateWord: data => ipcRenderer.invoke('desktop-ai', 'word', data),
    translateSentence: data => ipcRenderer.invoke('desktop-ai', 'sentence', data),
    version
  });
}
