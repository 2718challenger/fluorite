/* 빠른 메모 창 – 글을 메인 프로세스로 보내기만 한다 */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('quick', {
  add: (text) => ipcRenderer.send('quick:add', String(text || '')),
  close: () => ipcRenderer.send('quick:close'),
  onOpen: (cb) => ipcRenderer.on('quick:open', () => cb())
});
