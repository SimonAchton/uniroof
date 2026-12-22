'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('camera', { tell: m => ipcRenderer.send('camera', m), on: fn => ipcRenderer.on('camera', (_, m) => fn(m)) });
