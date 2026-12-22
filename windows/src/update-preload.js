// The bridge of the update screen (update.html): how the update is going, and what the listener chose.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('axdioUpdate', {
  get: () => ipcRenderer.invoke('axdio:update-story'),
  on: fn => ipcRenderer.on('axdio:update', (e, s) => fn(s)),
  cmd: c => ipcRenderer.send('axdio:update-cmd', String(c)),
});
