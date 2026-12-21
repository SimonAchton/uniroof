'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', {
  mac: process.platform === 'darwin', win: process.platform === 'win32',
  call: async (name, ...args) => { const r = await ipcRenderer.invoke('api', name, args); if (r.error) throw Object.assign(new Error(r.error), { code: r.code }); return r.value; },
  onEvent: fn => ipcRenderer.on('event', (_, e) => fn(e)),
  pathFor: file => webUtils.getPathForFile(file),
});
