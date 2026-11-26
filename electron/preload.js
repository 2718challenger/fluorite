/* Fluorite 데스크톱 앱 – 화면(렌더러)에 꼭 필요한 기능만 연다 */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fluoriteNative', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app:version'),
  vault: {
    initial: () => ipcRenderer.invoke('vault:initial'),
    pick: () => ipcRenderer.invoke('vault:pick'),
    load: (root) => ipcRenderer.invoke('vault:load', root),
    write: (root, rel, content) => ipcRenderer.invoke('vault:write', root, rel, content),
    writeSync: (root, rel, content) => ipcRenderer.sendSync('vault:writeSync', root, rel, content),
    remove: (root, rel) => ipcRenderer.invoke('vault:remove', root, rel),
    rename: (root, from, to) => ipcRenderer.invoke('vault:rename', root, from, to),
    renameDir: (root, from, to) => ipcRenderer.invoke('vault:renameDir', root, from, to),
    removeDir: (root, rel) => ipcRenderer.invoke('vault:removeDir', root, rel)
  },
  config: { get: () => ipcRenderer.invoke('config:get') },
  reveal: (root, rel) => ipcRenderer.invoke('reveal', root, rel),
  saveFile: (name, content) => ipcRenderer.invoke('save-file', name, content),
  setTitleBar: (colors) => ipcRenderer.send('titlebar', colors)
});
