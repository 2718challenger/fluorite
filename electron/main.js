/* Fluorite 데스크톱 앱 – Electron 메인 프로세스 */
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, globalShortcut, screen } = require('electron');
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

const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
async function loadVault(root, assets, folders) {
  const out = [];
  async function walk(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (folders) folders.push(prefix + ent.name); await walk(full, prefix + ent.name + '/'); }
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

// 저장할 곳 묻기 (자동 테스트에서는 FLUORITE_TEST_SAVE_DIR 에 바로 저장)
async function askSavePath(win, name) {
  if (process.env.FLUORITE_TEST_SAVE_DIR) return path.join(process.env.FLUORITE_TEST_SAVE_DIR, name);
  const ext = path.extname(name).slice(1) || 'txt';
  const res = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  return res.canceled || !res.filePath ? null : res.filePath;
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };
async function inlineFileImages(html) {
  const jobs = [];
  html.replace(/src="(file:\/\/[^"]+)"/g, (m, url) => { jobs.push(url); return m; });
  const map = new Map();
  for (const url of jobs) {
    try {
      const file = require('url').fileURLToPath(url);
      const ext = path.extname(file).slice(1).toLowerCase();
      if (!MIME[ext]) continue;
      map.set(url, 'data:' + MIME[ext] + ';base64,' + (await fsp.readFile(file)).toString('base64'));
    } catch (err) { /* 못 읽은 그림은 그대로 */ }
  }
  return html.replace(/src="(file:\/\/[^"]+)"/g, (m, url) => (map.has(url) ? 'src="' + map.get(url) + '"' : m));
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
    const assets = [], folders = [];
    const notes = await loadVault(r, assets, folders);
    rememberVault(r);
    return { notes, assets, folders };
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

  // 그림 등 첨부 파일 (붙여넣기·끌어다 놓기)
  // 첨부 파일 읽기 (PDF 보기)
  ipcMain.handle('vault:readBinary', async (e, root, rel) => {
    if (!ASSET_RE.test(rel)) throw new Error('첨부 파일만 읽을 수 있습니다.');
    return fsp.readFile(resolveInVault(root, rel));
  });
  ipcMain.handle('vault:writeBinary', async (e, root, rel, data) => {
    if (!ASSET_RE.test(rel)) throw new Error('그림·PDF·소리·영상 파일만 넣을 수 있습니다.');
    const full = resolveInVault(root, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, Buffer.from(data));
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

  // 빈 폴더 만들기 (빈 폴더의 이름을 바꿀 때)
  ipcMain.handle('vault:makeDir', async (e, root, rel) => {
    const full = resolveInVault(root, rel);
    if (full === path.resolve(root)) return;
    await fsp.mkdir(full, { recursive: true });
  });

  // 폴더 지우기(앱의 “폴더 삭제”): 노트는 이미 휴지통으로 갔다. 남은 그림 · PDF 도 휴지통으로 보내고,
  // 그 밖의 파일(문서 등)이 없으면 폴더째 휴지통으로. 있으면 폴더는 남기고 그 개수를 돌려준다
  ipcMain.handle('vault:trashDir', async (e, root, rel) => {
    const full = resolveInVault(root, rel);
    if (full === path.resolve(root)) throw new Error('보관함 폴더 자체는 지울 수 없습니다.');
    if (!fs.existsSync(full)) return { removed: true, others: 0 };
    const assets = [], others = [];
    async function scan(dir) {
      for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) await scan(p);
        else if (ASSET_RE.test(ent.name) || /\.(md|markdown)$/i.test(ent.name)) assets.push(p);
        else others.push(p);
      }
    }
    await scan(full);
    const trash = async (p, dir) => { try { await shell.trashItem(p); } catch (err) { await fsp.rm(p, { recursive: !!dir, force: true }); } };
    if (!others.length) { await trash(full, true); return { removed: true, others: 0 }; }
    for (const a of assets) await trash(a, false);
    return { removed: false, others: others.length };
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

  ipcMain.handle('config:get', () => { const c = readConfig(); return Object.assign({}, c, { githubToken: c.githubToken ? '••••' : '', syncToken: c.syncToken ? '••••' : '', quickRegistered }); });
  // 화면에서 바꿀 수 있는 설정만 받는다
  ipcMain.handle('config:set', (e, patch) => {
    const allowed = {};
    if ('autoUpdate' in patch) allowed.autoUpdate = !!patch.autoUpdate;
    if ('githubToken' in patch) allowed.githubToken = String(patch.githubToken || '').trim();
    if ('syncToken' in patch) allowed.syncToken = String(patch.syncToken || '').trim();
    if ('quickGlobal' in patch) allowed.quickGlobal = !!patch.quickGlobal;
    writeConfig(allowed);
    if ('quickGlobal' in allowed) setupQuickShortcut();
    if ('githubToken' in allowed) applyUpdateFeed();
    return true;
  });
  // 동기화: GitHub API 요청 – 토큰은 메인 프로세스에만 두고 화면에는 주지 않는다. 저장소(/repos/…) 요청만 받는다
  ipcMain.handle('sync:request', async (e, method, apiPath, body) => {
    if (!/^\/repos\/[\w.-]+\/[\w.-]+(\/|$|\?)/.test(String(apiPath)) || !/^(GET|POST|PUT|PATCH)$/.test(method)) return { status: 400, data: { message: '허용하지 않는 요청' } };
    const token = readConfig().syncToken;
    if (!token) return { status: 401, data: { message: '토큰이 없습니다' } };
    try {
      const res = await fetch('https://api.github.com' + apiPath, {
        method,
        headers: Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Fluorite' },
          body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined
      });
      let data = null;
      try { data = await res.json(); } catch (err) { /* 빈 응답 */ }
      return { status: res.status, data };
    } catch (err) { return { status: 0, data: { message: err.message } }; }
  });
  ipcMain.handle('update:state', () => updateState);
  ipcMain.handle('update:check', async () => {
    if (!updater) return updateState;
    try { await updater.checkForUpdates(); } catch (err) { sendUpdate({ state: 'error', message: String(err.message || err).split('\n')[0] }); }
    return updateState;
  });
  ipcMain.handle('update:install', () => { if (updater && updateState.state === 'ready') updater.quitAndInstall(); });
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('save-file', async (e, name, content) => {
    const target = await askSavePath(BrowserWindow.fromWebContents(e.sender), name);
    if (!target) return null;
    // 글(문자열)이면 UTF-8, 한글 문서 같은 바이트(Uint8Array)면 그대로
    if (typeof content === 'string') await fsp.writeFile(target, content, 'utf8');
    else await fsp.writeFile(target, Buffer.from(content));
    return target;
  });

  // PDF 로 바로 저장 – 보이지 않는 창에서 내보낸 HTML 을 인쇄한다
  ipcMain.handle('export-pdf', async (e, html, name) => {
    const target = await askSavePath(BrowserWindow.fromWebContents(e.sender), name);
    if (!target) return null;
    const tmp = path.join(app.getPath('temp'), 'fluorite-export-' + Date.now() + '.html');
    await fsp.writeFile(tmp, html, 'utf8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await win.loadFile(tmp);
      const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
      await fsp.writeFile(target, pdf);
    } finally {
      win.destroy();
      fsp.rm(tmp, { force: true }).catch(() => {});
    }
    return target;
  });

  // Word(.docx) 로 저장
  ipcMain.handle('export-docx', async (e, html, name, math) => {
    const target = await askSavePath(BrowserWindow.fromWebContents(e.sender), name);
    if (!target) return null;
    // 보관함 그림(file://)은 문서 안에 넣을 수 있게 data URI 로
    const inlined = await inlineFileImages(html);
    const htmlToDocx = require('html-to-docx');
    const make = (h) => htmlToDocx(h, null, {
      title: path.basename(name, '.docx'), creator: 'Fluorite', lang: 'ko-KR',
      font: 'Malgun Gothic', fontSize: 22, table: { row: { cantSplit: true } }, footer: false, pageNumber: false
    });
    let buf = await make(inlined);
    // 수식: 자리표시 ⟦M번호⟧ 를 Word 수식(OMML)으로. 실패하면 LaTeX 글자로 다시 만든다
    if (Array.isArray(math) && math.length) {
      try {
        buf = require('./docx-math').injectMath(buf, math.map((m) => m.omml));
      } catch (err) {
        const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        buf = await make(inlined.replace(/⟦M(\d+)⟧/g, (m0, n) => (math[+n] ? '<code>' + esc(math[+n].tex) + '</code>' : m0)));
      }
    }
    await fsp.writeFile(target, buf);
    return target;
  });

  ipcMain.on('titlebar', (e, colors) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || process.platform === 'darwin') return;
    try { win.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: TITLEBAR_H - 1 }); } catch (err) { /* 지원 안 함 */ }
    win.setBackgroundColor(colors.color);
  });
}

/* ---------------- 자동 업데이트 (GitHub Releases) ----------------
 * main 에 병합되면 워크플로가 Release 를 만들고, 앱은 시작할 때 새 버전을 확인한다.
 * 저장소가 비공개면 설정에 GitHub 토큰(읽기 권한)을 넣어야 받을 수 있다. */
const UPDATE_REPO = { provider: 'github', owner: '2718challenger', repo: 'fluorite' };
let updater = null;
let updateState = { state: 'idle' };
function sendUpdate(s) {
  updateState = s;
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update-status', s);
}
function setupUpdater() {
  if (!app.isPackaged) { updateState = { state: 'unavailable', message: '개발 모드에서는 업데이트를 확인하지 않습니다.' }; return; }
  if (process.env.PORTABLE_EXECUTABLE_DIR) { updateState = { state: 'unavailable', message: '휴대용 실행 파일은 자동 업데이트를 지원하지 않습니다. 설치판을 쓰거나 Releases 에서 새 파일을 받으세요.' }; return; }
  try { updater = require('electron-updater').autoUpdater; } catch (e) { updateState = { state: 'unavailable', message: e.message }; return; }
  if (typeof updater.isUpdaterActive === 'function' && !updater.isUpdaterActive()) {
    updater = null;
    updateState = { state: 'unavailable', message: '이 설치 방식에서는 자동 업데이트를 지원하지 않습니다.' };
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  applyUpdateFeed();
  updater.on('checking-for-update', () => sendUpdate({ state: 'checking' }));
  updater.on('update-available', (i) => sendUpdate({ state: 'downloading', version: i.version, percent: 0 }));
  updater.on('download-progress', (p) => sendUpdate({ state: 'downloading', version: updateState.version, percent: Math.round(p.percent) }));
  updater.on('update-not-available', () => sendUpdate({ state: 'latest', version: app.getVersion() }));
  updater.on('update-downloaded', (i) => sendUpdate({ state: 'ready', version: i.version }));
  updater.on('error', (err) => sendUpdate({ state: 'error', message: String(err && err.message || err).split('\n')[0] }));
  if (readConfig().autoUpdate !== false) setTimeout(() => updater.checkForUpdates().catch(() => {}), 4000);
}
function applyUpdateFeed() {
  if (!updater) return;
  const token = readConfig().githubToken;
  updater.setFeedURL(token ? Object.assign({ private: true, token }, UPDATE_REPO) : UPDATE_REPO);
}

/* ---------------- 창 ---------------- */
let mainWindow = null;

// 빠른 메모 – 앱이 뒤에 있어도 Ctrl+Alt+N 으로 작은 창을 띄워 적고, 오늘의 노트에 덧붙인다(화면 쪽 appendQuick)
const QUICK_KEY = 'CommandOrControl+Alt+N';
let quickWindow = null, quickRegistered = false;
function showQuick() {
  if (!mainWindow) return;
  if (!quickWindow) {
    quickWindow = new BrowserWindow({
      width: 460, height: 230, show: false, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false,
      title: '빠른 메모', backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'quick-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    quickWindow.setMenu(null);
    quickWindow.loadFile(path.join(__dirname, 'quick.html'));
    quickWindow.on('blur', () => { if (quickWindow && !quickWindow.webContents.isDevToolsOpened()) quickWindow.hide(); });
    quickWindow.on('closed', () => { quickWindow = null; });
  }
  // 마우스가 있는 화면의 위쪽 가운데
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  quickWindow.setPosition(Math.round(d.x + (d.width - 460) / 2), Math.round(d.y + d.height * 0.18));
  quickWindow.show(); quickWindow.focus();
  quickWindow.webContents.send('quick:open');
}
function setupQuickShortcut() {
  try { globalShortcut.unregister(QUICK_KEY); } catch (e) { /* 없음 */ }
  quickRegistered = false;
  if (readConfig().quickGlobal === false) return;
  try { quickRegistered = globalShortcut.register(QUICK_KEY, showQuick); } catch (e) { quickRegistered = false; }
}
ipcMain.on('quick:add', (e, text) => {
  if (quickWindow) quickWindow.hide();
  if (mainWindow && typeof text === 'string' && text.trim()) mainWindow.webContents.send('quick-note', text.slice(0, 20000));
});
ipcMain.on('quick:close', () => { if (quickWindow) quickWindow.hide(); });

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
  mainWindow.on('closed', () => { mainWindow = null; if (quickWindow) { quickWindow.destroy(); quickWindow = null; } });   // 숨은 빠른 메모 창 때문에 앱이 안 꺼지지 않게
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
    setupUpdater();
    setupQuickShortcut();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) { /* 그대로 */ } });
}
