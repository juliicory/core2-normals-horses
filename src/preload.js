// All of the Node.js APIs are available in the preload process.
// It has the same sandbox as a Chrome extension.
window.addEventListener('DOMContentLoaded', () => {
  // Example: Replace text in the HTML
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector);
    if (element) element.innerText = text;
  };
  replaceText('info', 'Electron App Loaded');
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  analyzeDepth:      (payload) => ipcRenderer.invoke('analyze-depth',      payload),
  generateMarigold:  (payload) => ipcRenderer.invoke('generate-marigold',  payload),
});
