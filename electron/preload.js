/* Fluorite 데스크톱 앱 – 화면(렌더러)에 꼭 필요한 기능만 연다 */
'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('fluoriteNative', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app:version'),
  vault: {
    initial: () => ipcRenderer.invoke('vault:initial'),
    pick: () => ipcRenderer.invoke('vault:pick'),
    load: (root, opts) => ipcRenderer.invoke('vault:load', root, opts),
    write: (root, rel, content, was) => ipcRenderer.invoke('vault:write', root, rel, content, was),
    writeSync: (root, rel, content, was) => ipcRenderer.sendSync('vault:writeSync', root, rel, content, was),
    writeBinary: (root, rel, data) => ipcRenderer.invoke('vault:writeBinary', root, rel, data),
    readBinary: (root, rel) => ipcRenderer.invoke('vault:readBinary', root, rel),
    removeAsset: (root, rel) => ipcRenderer.invoke('vault:removeAsset', root, rel),
    remove: (root, rel) => ipcRenderer.invoke('vault:remove', root, rel),
    rename: (root, from, to) => ipcRenderer.invoke('vault:rename', root, from, to),
    renameDir: (root, from, to) => ipcRenderer.invoke('vault:renameDir', root, from, to),
    removeDir: (root, rel) => ipcRenderer.invoke('vault:removeDir', root, rel),
    makeDir: (root, rel) => ipcRenderer.invoke('vault:makeDir', root, rel),
    trashDir: (root, rel) => ipcRenderer.invoke('vault:trashDir', root, rel)
  },
  config: { get: () => ipcRenderer.invoke('config:get'), set: (patch) => ipcRenderer.invoke('config:set', patch) },
  // 화면 전체 확대 · 축소 (Chromium 자체 확대라 편집기 위치 계산이 어긋나지 않는다)
  zoom: { get: () => webFrame.getZoomFactor(), set: (f) => webFrame.setZoomFactor(Math.max(0.5, Math.min(3, +f || 1))) },
  onQuickNote: (cb) => ipcRenderer.on('quick-note', (e, text) => cb(text)),
  sync: { request: (method, path, body) => ipcRenderer.invoke('sync:request', method, path, body) },
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (cb) => ipcRenderer.on('update-status', (e, s) => cb(s))
  },
  reveal: (root, rel) => ipcRenderer.invoke('reveal', root, rel),
  saveFile: (name, content) => ipcRenderer.invoke('save-file', name, content),
  exportPdf: (html, name) => ipcRenderer.invoke('export-pdf', html, name),
  exportDocx: (html, name, math) => ipcRenderer.invoke('export-docx', html, name, math),
  setTitleBar: (colors) => ipcRenderer.send('titlebar', colors)
});
