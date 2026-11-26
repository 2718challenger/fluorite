/* Fluorite 데스크톱 앱 – Electron 메인 프로세스 */
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ICON = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const CONFIG = () => path.join(app.getPath('userData'), 'fluorite.json');
const TITLEBAR_H = 32;

/* ---------------- 설정 파일 ---------------- */
function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG(), 'utf8')); } catch (e) { return {}; }
}
function writeConfig(patch) {
  const next = Object.assign(readConfig(), patch);
  try {
    fs.mkdirSync(path.dirname(CONFIG()), { recursive: true });
    fs.writeFileSync(CONFIG(), JSON.stringify(next, null, 2));
  } catch (e) { /* 설정 저장 실패는 앱 동작을 막지 않는다 */ }
  return next;
}

/* ---------------- 보관함 경로 검사 ----------------
 * 렌더러는 사용자가 고른 폴더(또는 기본 보관함) 안의 .md 파일만 다룰 수 있다. */
const allowedRoots = new Set();
function allowRoot(root) {
  const r = path.resolve(root);
  allowedRoots.add(r);
  return r;
}
function resolveInVault(root, rel) {
  const r = path.resolve(root);
  if (!allowedRoots.has(r)) throw new Error('허용되지 않은 보관함입니다.');
  const full = path.resolve(r, rel || '');
  if (full !== r && !full.startsWith(r + path.sep)) throw new Error('보관함 밖의 경로입니다.');
  return full;
}
function checkNote(rel) {
  if (!/\.(md|markdown)$/i.test(rel)) throw new Error('마크다운 파일만 다룰 수 있습니다.');
}
function rememberVault(root) {
  const cfg = readConfig();
  const recent = [root].concat((cfg.recentVaults || []).filter((p) => p !== root)).slice(0, 8);
  writeConfig({ lastVault: root, recentVaults: recent });
}

const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|mp4|webm)$/i;
async function loadVault(root, assets) {
  const out = [];
  async function walk(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(full, prefix + ent.name + '/');
      else if (assets && ent.isFile() && ASSET_RE.test(ent.name)) assets.push(prefix + ent.name);
      else if (ent.isFile() && /\.(md|markdown)$/i.test(ent.name)) {
        const [content, st] = await Promise.all([fsp.readFile(full, 'utf8'), fsp.stat(full)]);
        out.push({ path: prefix + ent.name, content, mtime: st.mtimeMs });
      }
    }
  }
  await walk(root, '');
  return out;
}

// 이름 바꾸기. Windows 처럼 대소문자를 가리지 않는 디스크에서 “abc → ABC” 만 바꾸는 경우도 처리한다
async function renameSafe(a, b, existsMsg) {
  const sameFile = a.toLowerCase() === b.toLowerCase();
  if (!sameFile && fs.existsSync(b)) throw new Error(existsMsg);
  await fsp.mkdir(path.dirname(b), { recursive: true });
  if (sameFile && a !== b) {
    const tmp = a + '.fluorite-rename';
    await fsp.rename(a, tmp);
    await fsp.rename(tmp, b);
  } else {
    await fsp.rename(a, b);
  }
}

/* ---------------- IPC ---------------- */
function registerIpc() {
  ipcMain.handle('vault:initial', async () => {
    const cfg = readConfig();
    (cfg.recentVaults || []).forEach((p) => { if (fs.existsSync(p)) allowRoot(p); });
    if (cfg.lastVault && fs.existsSync(cfg.lastVault)) return { root: allowRoot(cfg.lastVault), created: false };
    const def = path.join(app.getPath('documents'), 'Fluorite');
    const created = !fs.existsSync(def);
    await fsp.mkdir(def, { recursive: true });
    return { root: allowRoot(def), created };
  });

  ipcMain.handle('vault:pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showOpenDialog(win, {
      title: '보관함으로 쓸 폴더 선택',
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return allowRoot(res.filePaths[0]);
  });

  ipcMain.handle('vault:load', async (e, root) => {
    const r = resolveInVault(root, '');
    const assets = [];
    const notes = await loadVault(r, assets);
    rememberVault(r);
    return { notes, assets };
  });

  ipcMain.handle('vault:write', async (e, root, rel, content) => {
    checkNote(rel);
    const full = resolveInVault(root, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    // 임시 파일에 쓴 뒤 바꿔치기해서, 쓰는 도중 꺼져도 원래 파일이 깨지지 않게 한다
    const tmp = full + '.fluorite-tmp';
    await fsp.writeFile(tmp, content, 'utf8');
    await fsp.rename(tmp, full);
  });

  ipcMain.on('vault:writeSync', (e, root, rel, content) => {
    try {
      checkNote(rel);
      const full = resolveInVault(root, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
      e.returnValue = true;
    } catch (err) { e.returnValue = false; }
  });

  ipcMain.handle('vault:remove', async (e, root, rel) => {
    checkNote(rel);
    const full = resolveInVault(root, rel);
    // 영구 삭제 대신 휴지통으로 보낸다
    try { await shell.trashItem(full); } catch (err) { await fsp.rm(full, { force: true }); }
  });

  ipcMain.handle('vault:rename', async (e, root, from, to) => {
    checkNote(from); checkNote(to);
    const a = resolveInVault(root, from);
    const b = resolveInVault(root, to);
    await renameSafe(a, b, '같은 이름의 파일이 이미 있습니다.');
  });

  ipcMain.handle('vault:renameDir', async (e, root, from, to) => {
    const a = resolveInVault(root, from);
    const b = resolveInVault(root, to);
    if (a === path.resolve(root)) throw new Error('보관함 폴더 자체는 옮길 수 없습니다.');
    await renameSafe(a, b, '같은 이름의 폴더가 이미 있습니다.');   // 그림 등 다른 파일도 함께 옮겨진다
  });

  ipcMain.handle('vault:removeDir', async (e, root, rel) => {
    const full = resolveInVault(root, rel);
    if (full === path.resolve(root)) throw new Error('보관함 폴더 자체는 지울 수 없습니다.');
    if (!fs.existsSync(full)) return;
    // 파일이 하나도 남지 않은 빈 폴더일 때만 지운다 (그림 같은 다른 파일은 절대 지우지 않는다)
    async function onlyDirs(dir) {
      for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
        if (!ent.isDirectory() || !(await onlyDirs(path.join(dir, ent.name)))) return false;
      }
      return true;
    }
    if (await onlyDirs(full)) await fsp.rm(full, { recursive: true });
  });

  ipcMain.handle('reveal', async (e, root, rel) => {
    const full = resolveInVault(root, rel || '');
    if (rel && fs.existsSync(full)) shell.showItemInFolder(full);
    else await shell.openPath(full);
  });

  ipcMain.handle('config:get', () => readConfig());
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('save-file', async (e, name, content) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const ext = path.extname(name).slice(1) || 'txt';
    const res = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });
    if (res.canceled || !res.filePath) return null;
    await fsp.writeFile(res.filePath, content, 'utf8');
    return res.filePath;
  });

  ipcMain.on('titlebar', (e, colors) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || process.platform === 'darwin') return;
    try { win.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: TITLEBAR_H - 1 }); } catch (err) { /* 지원 안 함 */ }
    win.setBackgroundColor(colors.color);
  });
}

/* ---------------- 창 ---------------- */
let mainWindow = null;
function createWindow() {
  const cfg = readConfig();
  const b = cfg.bounds || {};
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    width: b.width || 1280,
    height: b.height || 820,
    x: b.x, y: b.y,
    minWidth: 480,
    minHeight: 360,
    title: 'Fluorite',
    icon: ICON,
    show: false,
    backgroundColor: dark ? '#1e1e1e' : '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : {
      color: dark ? '#212121' : '#fcfcfc',
      symbolColor: dark ? '#bababa' : '#5c5c5c',
      height: TITLEBAR_H - 1
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  if (cfg.maximized) mainWindow.maximize();
  mainWindow.setMenu(null);
  mainWindow.loadFile(path.join(__dirname, '..', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 링크는 기본 브라우저로 연다
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url !== mainWindow.webContents.getURL()) {
      e.preventDefault();
      if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    }
  });
  // 개발자 도구 (Ctrl+Shift+I)
  mainWindow.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      mainWindow.webContents.toggleDevTools();
      e.preventDefault();
    }
  });

  const saveBounds = () => {
    if (!mainWindow) return;
    const maximized = mainWindow.isMaximized();
    writeConfig(maximized ? { maximized } : { maximized, bounds: mainWindow.getBounds() });
  };
  mainWindow.on('close', saveBounds);
  mainWindow.on('closed', () => { mainWindow = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.setAppUserModelId('app.fluorite.notes');
  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
