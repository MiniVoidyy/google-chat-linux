'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Minimal, read-only bridge. The page stays fully sandboxed and gets no Node access.
contextBridge.exposeInMainWorld('gchatDesktop', {
  getInfo: () => ipcRenderer.invoke('gchat:info')
});
