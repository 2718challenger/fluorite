/* ==========================================================================
   Fluorite — 앱 본체
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  const native = window.fluoriteNative || null;   // 데스크톱 앱(Electron)에서만 있다
  let APP_VERSION = window.FL_VERSION || '';
  let nativeConfig = {};                       // 메인 프로세스 설정 (토큰은 가려서 온다)
  let updateStatus = { state: 'idle' };
  if (native) document.body.classList.add('is-native');
  const mobile = window.FluoriteMobile || null;   // Android 앱(Capacitor)에서만 있다
  if (mobile) document.body.classList.add('is-mobile');
  const web = !native && !mobile && !!window.FL_WEB;   // 웹 앱(아이폰 등, npm run build:web) – 노트를 IndexedDB 에 둔다
  if (web) document.body.classList.add('is-web');
  // 실제로 보이는 높이(--app-h)와, 아이패드 홈 화면 앱이 상태 표시줄 밑까지 깔릴 때의 위쪽 여백(--safe-t-min)
  //  일부 아이패드는 env(safe-area-inset-top) 을 0 으로 알려 줘서 위쪽(탭 막대)이 상태 표시줄에 가린다
  const IS_IPAD = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const IS_IOS = IS_IPAD || /iPhone|iPod/.test(navigator.userAgent);
  function measureViewport() {
    const de = document.documentElement;
    de.style.setProperty('--app-h', window.innerHeight + 'px');
    let standalone = false;
    try { standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch (e) { /* 그대로 */ }
    const screenH = window.innerWidth > window.innerHeight ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    const underBar = web && IS_IPAD && standalone && window.innerHeight >= screenH - 2;   // Stage Manager 창처럼 작은 창은 아님
    de.style.setProperty('--safe-t-min', underBar ? '24px' : '0px');
    document.body.classList.toggle('is-standalone', standalone);
    document.body.classList.toggle('is-ipad', IS_IPAD);
  }
  measureViewport();
  window.addEventListener('resize', measureViewport);
  window.addEventListener('orientationchange', () => setTimeout(measureViewport, 300));

  const codeHighlight = (code, lang) => codeCache.get(lang + '\n' + code) || '';
  // 마크다운 파서 (표 켜고 끄기 설정이 바뀌면 다시 만든다)
  let md, mdExport;
  function makeParsers() {
    const tables = settings.tables !== false;
    md = FluoriteSyntax.createParser({ sourceMap: true, codeLabels: true, codeLabel: (l) => codeLabel(l), tables });
    if (window.FluoriteHwp && FluoriteSyntax.expandTexMacros) window.FluoriteHwp.expand = (t) => FluoriteSyntax.expandTexMacros(t);   // 한글 수식으로 바꾸기 전에 매크로를 펼친다
    md.set({ highlight: codeHighlight, breaks: !!settings.breaks, imageLines: true });
    mdExport = FluoriteSyntax.createParser({ codeLabels: true, codeLabel: (l) => codeLabel(l), tables });
    mdExport.set({ highlight: codeHighlight, breaks: !!settings.breaks, imageLines: true });
  }

  /* ------------------------------------------------------------------
   * 저장소 (localStorage 는 막혀 있을 수 있으므로 늘 try/catch)
   * ------------------------------------------------------------------ */
  // 낱말 끝소리에 맞는 조사: josa('국어', '을') → 국어를, josa('“수학” 폴더', '로') → “수학” 폴더로
  //   영어 낱말은 읽는 법을 알 수 없으므로 “을(를)” 처럼 둘 다 적는다
  const JOSA = { 은: ['은', '는'], 이: ['이', '가'], 을: ['을', '를'], 과: ['과', '와'], 로: ['으로', '로'] };
  function josa(word, kind) {
    const [a, b] = JOSA[kind], c = String(word).replace(/[”"’')\]}>.\s]+$/, '').slice(-1), k = c.charCodeAt(0);
    let end = -1;                                                  // 받침: 0 없음, 1 있음, 2 ㄹ
    if (k >= 0xac00 && k <= 0xd7a3) { const t = (k - 0xac00) % 28; end = t === 8 ? 2 : t ? 1 : 0; }
    else if (/\d/.test(c)) end = { 1: 2, 7: 2, 8: 2, 0: 1, 3: 1, 6: 1 }[c] || 0;
    if (end < 0) return word + (kind === '로' ? '(으)로' : a + '(' + b + ')');
    return word + (kind === '로' ? (end === 1 ? a : b) : end ? a : b);
  }
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
  };

  const SETTING_DEFAULTS = {
    theme: null,
    mode: 'split',
    lastEditMode: 'split',
    left: true,
    right: true,
    rightTab: 'outline',
    fontSize: 16,
    readable: true,
    collapsed: [],
    recentCmds: [],
    recentFiles: [],
    lastOpen: null,
    livePreview: true
    ,
    accent: 'green', lineHeight: 1.5, fontText: '', fontMono: '', lineNumbers: false, indent: 'tab', autocomplete: true,
    spellcheck: false, autoPair: true, newNoteLocation: 'current', newNoteFolder: '', updateLinks: true, confirmDelete: true,
    highlightColor: '',
    attachmentLocation: 'folder',
    attachmentFolder: '첨부',
    dailyFormat: 'YYYY-MM-DD', dailyFolder: '', dailyTemplate: '', restoreTabs: true, hotkeys: {}
  };
  const settings = Object.assign({}, SETTING_DEFAULTS, store.get('fluorite.settings', {}));
  // 창(탭)이 둘이면 설정도 함께 쓴다 – 이 창에서 바꾼 항목만 적어, 다른 창에서 바꾼 것(내 스니펫 · 북마크 …)을 옛 값으로 덮지 않는다
  const jsonOf = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));
  let settingsWere = jsonOf(settings);
  const saveSettings = () => {
    const disk = store.get('fluorite.settings', {}) || {}, now = jsonOf(settings), out = {};
    for (const k of Object.keys(settings)) out[k] = now[k] === settingsWere[k] && k in disk ? disk[k] : settings[k];
    for (const k of Object.keys(disk)) if (!(k in settings) && !(k in settingsWere)) out[k] = disk[k];
    if (!store.set('fluorite.settings', out)) return false;
    settingsWere = now;
    return true;
  };
  // 다른 창에서 바꾼 설정을 이 창에도. 창마다 다른 것(보기 · 사이드바 · 열어 둔 탭 …)은 빼고
  const WINDOW_KEYS = ['mode', 'lastEditMode', 'left', 'right', 'rightTab', 'side', 'collapsed', 'recentFiles', 'recentCmds', 'lastOpen', 'lastOpenByVault', 'tabsByVault', 'graphLocal', 'unlinkedOpen', 'pdfScale', 'syncLastAt'];
  function takeSettings() {
    const now = jsonOf(settings), got = [];
    for (const [k, v] of Object.entries(store.get('fluorite.settings', {}) || {})) {
      const j = JSON.stringify(v);
      if (WINDOW_KEYS.includes(k) || j === now[k] || now[k] !== settingsWere[k]) continue;
      settings[k] = v; settingsWere[k] = j; got.push(k);
    }
    if (got.length) redrawSettings();
  }
  // 8비트 모드(숨은 기능): 노트 아이콘이 도트로 그린 형석 결정이 된다
  const PIXEL_GEM = ['...oo...', '..oaao..', '.oaabbo.', 'oaaabbbo', 'occcdddo', '.occddo.', '..ocdo..', '...oo...'];
  const PIXEL_COLORS = { o: '#0b3b26', a: '#c4ffe2', b: '#5fe3a1', c: '#2fb874', d: '#17784a' };
  function pixelSvg(size) {
    let r = '';
    PIXEL_GEM.forEach((row, y) => row.split('').forEach((ch, x) => { if (PIXEL_COLORS[ch]) r += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + PIXEL_COLORS[ch] + '"/>'; }));
    return '<svg class="svg-icon pixel-icon" width="' + size + '" height="' + size + '" viewBox="0 0 8 8" shape-rendering="crispEdges">' + r + '</svg>';
  }
  const flIconBase = window.flIcon;
  window.flIcon = function (name, size) { return settings.pixelMode && name === 'file' ? pixelSvg(size || 16) : flIconBase(name, size); };
  // 예전 판의 “내 스니펫” 글(latexCustom)을 목록 모양으로 한 번 옮긴다
  if (!Array.isArray(settings.latexSnippets)) {
    const lib = window.FluoriteEditor;
    settings.latexSnippets = settings.latexCustom && lib && lib.parseSnippetText ? lib.parseSnippetText(settings.latexCustom) : [];
  }
  makeParsers();

  /* ------------------------------------------------------------------
   * 보관함 – 노트와 첨부를 두는 곳. 종류가 달라도 하는 일은 같다
   *   load()               열기 (비어 있으면 안내 노트를 넣는다). 돌려주는 것은 scan 과 같다
   *   scan(known)          → { notes: [{ path, mtime, sig, content }], assets: [[경로, sig, 주소]], folders: [경로], unread: [[경로 또는 '폴더/', 까닭]] }
   *                          known { 경로: sig } 에 있는 노트가 그대로면 content 없이 준다
   *   write(경로, 글, was)  → { sig } 또는 { changed: { text, sig } }
   *                          was { sig, text }: 앱이 마지막으로 본 판 (새 노트면 null). 보관함의 판이 그것과 다르면
   *                          (다른 프로그램 · 다른 탭이 고침) 덮지 않고 그 판을 돌려준다
   *   rename · remove · renameFolder · removeFolder · makeFolder · readBinary · writeBinary · removeAsset
   * ------------------------------------------------------------------ */
  const NOTE_RE = /\.(md|markdown)$/i;
  const ATTACH_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
  const MIME_BY_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif',
    pdf: 'application/pdf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', heic: 'image/heic' };
  const mimeOf = (p) => MIME_BY_EXT[(String(p).match(/\.(\w+)$/) || [])[1]?.toLowerCase()] || 'application/octet-stream';

  // 오류를 읽을 수 있는 말로 – Electron 은 “Error invoking remote method 'vault:write': Error: EPERM: operation not permitted…” 처럼 준다
  const ERR_WORDS = [
    [/ENOSPC|Quota/i, '남은 저장 공간이 없습니다'],
    [/EBUSY/, '다른 프로그램이 그 파일을 쓰고 있습니다'],
    [/EPERM|EACCES|NotAllowedError|NoModificationAllowed/, '권한이 없거나 다른 프로그램이 그 파일을 쓰고 있습니다'],
    [/SecurityError/, '브라우저가 저장을 막았습니다 (시크릿 창 · 사이트 데이터 차단)'],
    [/EROFS/, '읽기만 되는 디스크입니다'],
    [/ENAMETOOLONG/, '이름이 너무 깁니다'],
    [/ENOENT|NotFoundError|does not exist/i, '파일이나 폴더가 없습니다 (지워졌거나 드라이브가 빠졌습니다)'],
    [/\bEIO\b|NotReadableError/, '디스크에서 읽거나 쓰지 못했습니다'],
    [/\bUNKNOWN\b/, '파일을 열 수 없습니다 (OneDrive 에만 있는 파일이면 탐색기에서 “이 디바이스에 항상 유지” 를 고르세요)']
  ];
  function errText(e) {
    const raw = String((e && e.message) || e || '알 수 없는 오류').replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
    const hit = ERR_WORDS.find(([re]) => re.test(((e && e.name) || '') + ' ' + raw));
    return hit ? hit[1] : raw;
  }
  const isGone = (e) => /ENOENT|NotFoundError|does not exist/i.test(((e && e.name) || '') + ' ' + ((e && e.message) || e));
  // 목록을 n 개씩 나란히 처리한다 (결과는 목록 차례대로)
  async function pool(list, n, fn) {
    const out = new Array(list.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
    return out;
  }
  const welcomeNotes = () => { const now = Date.now(); return Object.entries(window.FL_WELCOME || {}).map(([p, c], i) => [p, { c, t: now - i * 1000 }]); };
  const under = (folder) => (p) => p.startsWith(folder + '/');

  // 보관함 v 가 들고 있는 첨부 목록(주소 · 지문)에서: 옮긴 폴더의 것은 새 경로로, 지운 것은 뺀다
  function movedAssets(v, from, to, url = (u) => u) {
    for (const k of [...v.assets.keys()].filter(under(from))) {
      const nk = to + k.slice(from.length);
      v.assets.set(nk, url(v.assets.get(k), k, nk)); v.assets.delete(k);
      if (v.sigs && v.sigs.has(k)) { v.sigs.set(nk, v.sigs.get(k)); v.sigs.delete(k); }
    }
  }
  function goneAsset(v, k) {
    const url = v.assets.get(k);
    if (/^blob:/.test(url || '')) URL.revokeObjectURL(url);
    v.assets.delete(k);
    if (v.sigs) v.sigs.delete(k);
  }
  const SAME_NAME = '같은 이름의 노트가 이미 있습니다';

  // 브라우저에서 파일 하나로 열었을 때 – localStorage. 창 두 개가 같은 저장소를 쓸 수 있으므로 쓸 때마다 지금 저장된 것에 그 노트만 바꿔 넣는다
  class LocalVault {
    constructor() { this.kind = 'local'; this.name = 'Fluorite 보관함'; this.last = {}; }
    // 저장된 노트 { 경로: { c: 글, t: 고친 시각 } } (없으면 null)
    read() {
      let raw = null;
      try { raw = localStorage.getItem('fluorite.vault'); } catch (e) { /* 막힌 저장소 */ }
      if (raw !== this.raw) { this.raw = raw; try { this.notes = JSON.parse(raw).files || null; } catch (e) { this.notes = null; } }
      if (this.notes) this.last = this.notes;
      return this.notes || null;
    }
    put(change) {
      const notes = Object.assign({}, this.read() || this.last);        // 저장소가 통째로 비워졌으면 알고 있던 것을 모두 다시 쓴다
      change(notes);
      const raw = JSON.stringify({ version: 1, files: notes });
      localStorage.setItem('fluorite.vault', raw);
      this.raw = raw; this.notes = this.last = notes;
    }
    async load() {
      if (!this.read()) {
        const first = Object.fromEntries(welcomeNotes());
        try { this.put((n) => Object.assign(n, first)); }
        catch (e) { this.last = first; notice('브라우저 저장소에 쓸 수 없습니다. 이 창을 닫으면 내용이 사라집니다.', 6000); }
      }
      return this.scan();
    }
    async scan() { return { notes: Object.entries(this.read() || this.last).map(([path, f]) => ({ path, mtime: f.t, sig: f.t, content: f.c })) }; }
    writeSync(path, text, was) {
      const cur = (this.read() || {})[path];
      if (was !== undefined && cur && cur.c !== text && (was === null || cur.c !== was.text)) return { changed: { text: cur.c, sig: cur.t } };
      const t = Date.now();
      this.put((n) => { n[path] = { c: text, t }; });
      return { sig: t };
    }
    async write(path, text, was) { return this.writeSync(path, text, was); }
    async newer(path, was) { const cur = (this.read() || {})[path]; return cur && cur.c !== was.text ? cur.c : null; }
    async remove(path) { this.put((n) => { delete n[path]; }); }
    async rename(from, to) { let had = false; this.put((n) => { if (!n[from]) return; if (n[to]) throw new Error(SAME_NAME); had = true; n[to] = n[from]; delete n[from]; }); return had; }
    async renameFolder(from, to) { this.put((n) => { for (const p of Object.keys(n).filter(under(from))) { n[to + p.slice(from.length)] = n[p]; delete n[p]; } }); }
    async removeFolder(folder) { this.put((n) => { for (const p of Object.keys(n).filter(under(folder))) delete n[p]; }); return { removed: true, others: 0 }; }
  }

  // IndexedDB 하나. 연결이 끊기면(아이폰은 뒤로 간 앱의 연결을 끊는다 · 브라우저가 저장소를 정리함) 다음에 쓸 때 다시 연다
  function openDb(name, upgrade) {
    let db = null;
    const open = () => db || (db = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('이 환경에서는 브라우저 저장소를 쓸 수 없습니다')); return; }
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => upgrade(req.result);
      req.onsuccess = () => { const d = req.result; d.onclose = () => { db = null; }; d.onversionchange = () => { d.close(); db = null; }; resolve(d); };
      req.onerror = () => reject(req.error || new Error('저장소를 열지 못했습니다'));
    }).catch((e) => { db = null; throw e; }));
    return {
      req: (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }),
      // fn(저장소) 안에서 부른 일이 모두 끝나야 끝난다. 저장소를 여럿 쓰면 배열로 – 하나라도 안 되면 모두 없던 일이 된다
      async run(stores, mode, fn, again = true) {
        const d = await open();
        try {
          return await new Promise((resolve, reject) => {
            const tx = d.transaction(stores, mode);
            let out, err = null;
            tx.oncomplete = () => resolve(out);
            tx.onabort = tx.onerror = () => reject(err || tx.error || new Error('저장소 오류'));
            let job;
            try { job = fn(Array.isArray(stores) ? stores.map((s) => tx.objectStore(s)) : tx.objectStore(stores)); } catch (e) { job = Promise.reject(e); }
            Promise.resolve(job).then((v) => { out = v; }, (e) => { err = e; try { tx.abort(); } catch (e2) { reject(e); } });
          });
        } catch (e) {
          if (!again || !/InvalidState|UnknownError/.test(e && e.name)) throw e;
          try { d.close(); } catch (e2) { /* 이미 닫힘 */ }
          db = null;
          return this.run(stores, mode, fn, false);
        }
      }
    };
  }
  const inFolder = (folder) => IDBKeyRange.bound(folder + '/', folder + '/\uffff');

  // 웹 앱(아이폰 등): 노트·그림을 브라우저의 IndexedDB 에 둔다 (localStorage 는 5MB 남짓이라 그림을 못 담는다)
  //  kind 는 'local' 그대로 – 다른 프로그램이 고칠 일은 없고, 다른 탭이 고치면 localStorage 의 표시(REV_KEY)로 안다
  const idb = openDb('fluorite', (d) => { d.createObjectStore('notes'); d.createObjectStore('assets'); });
  const REV_KEY = 'fluorite.rev';
  class WebVault {
    constructor() { this.kind = 'local'; this.web = true; this.name = 'Fluorite 보관함'; this.assets = new Map(); this.rev = store.get(REV_KEY, ''); }
    // missed: 다른 탭이 바꿨는데 아직 다시 읽지 않았다 – 이 탭도 저장하면 표시가 덮여, 표시만 견주면 다른 탭에서 바꾼 것을 끝내 보지 못했다
    changedElsewhere() { return this.missed || store.get(REV_KEY, '') !== this.rev; }
    touch() {
      if (store.get(REV_KEY, '') !== this.rev) this.missed = true;
      this.rev = Date.now() + '-' + Math.random().toString(36).slice(2, 8); store.set(REV_KEY, this.rev);
    }
    async load() {
      // 처음: 예전 브라우저 보관함(localStorage)이 있으면 옮기고, 없으면 안내 노트를 넣는다
      const old = store.get('fluorite.vault', null);
      const first = old && old.files ? Object.entries(old.files) : welcomeNotes();
      await idb.run('notes', 'readwrite', async (os) => { if (!(await idb.req(os.count()))) for (const [p, f] of first) os.put({ c: f.c, t: f.t }, p); });
      // 저장 공간이 모자랄 때 브라우저가 지우지 않도록 부탁한다 (홈 화면에 추가한 앱은 대개 허락됨)
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 그대로 */ }
      return this.scan();
    }
    async scan() {
      this.rev = store.get(REV_KEY, ''); this.missed = false;
      try { return await this.readAll(); } catch (e) { this.missed = true; throw e; }
    }
    async readAll() {
      const [keys, recs] = await idb.run('notes', 'readonly', (os) => Promise.all([idb.req(os.getAllKeys()), idb.req(os.getAll())]));
      const [names, blobs] = await idb.run('assets', 'readonly', (os) => Promise.all([idb.req(os.getAllKeys()), idb.req(os.getAll())]));
      return {
        notes: keys.map((path, i) => ({ path, mtime: recs[i].t, sig: recs[i].t, content: recs[i].c })),
        assets: names.map((k, i) => { const sig = WebVault.sig(blobs[i]); return [k, sig, this.assets.has(k) && this.sigs && this.sigs.get(k) === sig ? undefined : URL.createObjectURL(blobs[i])]; })
      };
    }
    static sig(blob) { return (blob.lastModified || 0) + ':' + blob.size; }      // 고친 시각을 함께 두려고 File 로 넣는다 (1.34 까지는 Blob)
    async write(path, text, was) {
      const t = Date.now();
      let changed = null;
      await idb.run('notes', 'readwrite', async (os) => {
        const cur = was === undefined ? null : await idb.req(os.get(path));
        if (cur && cur.c !== text && (was === null || cur.c !== was.text)) { changed = { text: cur.c, sig: cur.t }; return; }
        os.put({ c: text, t }, path);
      });
      if (changed) return { changed };
      this.touch();
      return { sig: t };
    }
    async newer(path, was) { const cur = await idb.run('notes', 'readonly', (os) => idb.req(os.get(path))); return cur && cur.c !== was.text ? cur.c : null; }
    async remove(path) { await idb.run('notes', 'readwrite', (os) => { os.delete(path); }); this.touch(); }
    async rename(from, to) {
      const had = await idb.run('notes', 'readwrite', async (os) => {
        const [r, there] = await Promise.all([idb.req(os.get(from)), idb.req(os.get(to))]);
        if (!r) return false;
        if (there) throw new Error(SAME_NAME);        // 다른 탭에서 방금 만들었다
        os.put(r, to); os.delete(from);
        return true;
      });
      this.touch();
      return had;
    }
    async writeBinary(path, data) {
      const blob = new File([data], path.split('/').pop(), { type: mimeOf(path) });
      await idb.run('assets', 'readwrite', (os) => { os.put(blob, path); });
      if (this.assets.has(path)) URL.revokeObjectURL(this.assets.get(path));
      this.assets.set(path, URL.createObjectURL(blob));
      if (this.sigs) this.sigs.set(path, WebVault.sig(blob));
      this.touch();
    }
    async readBinary(path) {
      const blob = await idb.run('assets', 'readonly', (os) => idb.req(os.get(path)));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    }
    async renameFolder(from, to) {   // 노트와 그림을 한 번에 – 도중에 멈추면 아무것도 옮겨지지 않는다
      await idb.run(['notes', 'assets'], 'readwrite', (all) => Promise.all(all.map(async (os) => {
        const [keys, recs] = await Promise.all([idb.req(os.getAllKeys(inFolder(from))), idb.req(os.getAll(inFolder(from)))]);
        os.delete(inFolder(from));
        keys.forEach((k, i) => os.put(recs[i], to + k.slice(from.length)));
      })));
      movedAssets(this, from, to);
      this.touch();
    }
    async removeAsset(path) {
      await idb.run('assets', 'readwrite', (os) => { os.delete(path); });
      goneAsset(this, path);
      this.touch();
    }
    async removeFolder(folder) {
      await idb.run(['notes', 'assets'], 'readwrite', (all) => { all.forEach((os) => os.delete(inFolder(folder))); });
      for (const k of [...this.assets.keys()].filter(under(folder))) goneAsset(this, k);
      this.touch();
      return { removed: true, others: 0 };
    }
  }

  // 브라우저에서 연 컴퓨터의 폴더 (File System Access API)
  class FsVault {
    constructor(handle) { this.kind = 'fs'; this.handle = handle; this.name = handle.name; this.assets = new Map(); this.folders = new Set(); }
    load() { return this.scan(); }
    async scan(known = {}) {
      const jobs = [], folders = [], unread = [];
      const walk = async (dir, prefix) => {
        const list = [];
        try { for await (const ent of dir.entries()) list.push(ent); }
        catch (e) { if (!prefix) throw e; if (!isGone(e)) unread.push([prefix, errText(e)]); return; }
        for (const [name, h] of list) {
          if (name.startsWith('.') || name === 'node_modules') continue;
          if (h.kind === 'directory') { folders.push(prefix + name); await walk(h, prefix + name + '/'); }
          else if (NOTE_RE.test(name) || ATTACH_RE.test(name)) jobs.push([prefix + name, h]);
        }
      };
      await walk(this.handle, '');
      const notes = [], assets = [];
      const read = await pool(jobs, 8, async ([path, h]) => {
        try {
          const file = await h.getFile(), sig = FsVault.sig(file);
          if (!NOTE_RE.test(path)) return { asset: [path, sig, this.assets.has(path) && this.sigs && this.sigs.get(path) === sig ? undefined : URL.createObjectURL(file)] };
          return { note: { path, mtime: file.lastModified, sig, content: known[path] === sig ? undefined : FluoriteText.decode(new Uint8Array(await file.arrayBuffer())) } };
        } catch (e) { if (!isGone(e)) unread.push([path, errText(e)]); return {}; }
      });
      for (const r of read) { if (r.note) notes.push(r.note); else if (r.asset) assets.push(r.asset); }
      return { notes, assets, folders, unread };
    }
    static sig(file) { return file.lastModified + ':' + file.size; }
    async makeFolder(rel) { let dir = this.handle; for (const part of rel.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create: true }); }
    async dirFor(path, create) {
      const parts = path.split('/');
      const name = parts.pop();
      let dir = this.handle;
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
      return { dir, name };
    }
    async fileAt(path) {      // 없으면 null
      try { const { dir, name } = await this.dirFor(path, false); return await (await dir.getFileHandle(name)).getFile(); }
      catch (e) { if (isGone(e)) return null; throw e; }
    }
    async put(path, data) {
      const { dir, name } = await this.dirFor(path, true);
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();         // 닫을 때 바꿔치기된다 – 쓰다 멈춰도 원래 파일은 그대로
      try { await w.write(data); await w.close(); } catch (e) { try { await w.abort(); } catch (e2) { /* 이미 닫힘 */ } throw e; }
      return FsVault.sig(await fh.getFile());
    }
    async write(path, text, was) {
      const cur = was === undefined ? null : await this.fileAt(path);
      if (cur && (was === null || (was.sig !== undefined && FsVault.sig(cur) !== was.sig))) return { changed: { text: FluoriteText.decode(new Uint8Array(await cur.arrayBuffer())), sig: FsVault.sig(cur) } };
      return { sig: await this.put(path, text) };
    }
    async newer(path, was) { const cur = await this.fileAt(path); return cur && FsVault.sig(cur) !== was.sig ? FluoriteText.decode(new Uint8Array(await cur.arrayBuffer())) : null; }
    async remove(path) {
      try { const { dir, name } = await this.dirFor(path, false); await dir.removeEntry(name); } catch (e) { if (!isGone(e)) throw e; }
    }
    // 새 이름으로 베낀 뒤 옛것을 지운다 (이 API 에는 이름 바꾸기가 없다)
    async rename(from, to) {
      const src = await this.fileAt(from);
      if (!src) return false;
      const data = await src.arrayBuffer();
      if (from.toLowerCase() === to.toLowerCase()) {
        // 대소문자만 – Windows · macOS 는 둘을 같은 파일로 본다. 그냥 쓰고 지우면 방금 쓴 것을 지우므로 다른 이름을 거친다
        const mid = to.replace(NOTE_RE, '') + ' (이름 바꾸는 중).md';
        await this.put(mid, data);
        await this.remove(from);
        const sig = await this.put(to, data);
        await this.remove(mid);
        return { sig };
      }
      if (await this.fileAt(to)) throw new Error('같은 이름의 파일이 이미 있습니다.');
      const sig = await this.put(to, data);
      try { await this.remove(from); } catch (e) { await this.remove(to).catch(() => { /* 사본이 남는다 */ }); throw e; }
      return { sig };
    }
    async writeBinary(path, data) {
      const sig = await this.put(path, data);
      if (this.assets.has(path)) URL.revokeObjectURL(this.assets.get(path));
      this.assets.set(path, URL.createObjectURL(new Blob([data], { type: mimeOf(path) })));
      if (this.sigs) this.sigs.set(path, sig);
    }
    async readBinary(path) { const f = await this.fileAt(path); return f ? new Uint8Array(await f.arrayBuffer()) : null; }
    async removeAsset(path) {
      await this.remove(path);
      goneAsset(this, path);
    }
    // 폴더째 옮기기 – 노트뿐 아니라 그림·PDF 등 모든 파일을 새 폴더로 복사한 뒤 옛 폴더를 지운다
    async renameFolder(from, to) {
      let exists = true;
      try { await this.dirFor(to + '/_', false); } catch (e) { exists = false; }
      if (exists) throw new Error('같은 이름의 폴더가 이미 있습니다.');
      const src = (await this.dirFor(from + '/_', false)).dir;
      const copy = async (dir, rel) => {
        for await (const [name, h] of dir.entries()) {
          const r = rel + '/' + name;
          if (h.kind === 'directory') { await this.makeFolder(to + r); await copy(h, r); continue; }
          await this.put(to + r, await (await h.getFile()).arrayBuffer());
        }
      };
      const drop = async (folder) => { const { dir, name } = await this.dirFor(folder, false); await dir.removeEntry(name, { recursive: true }); };
      await this.makeFolder(to);          // 빈 폴더 · 빈 하위 폴더도 새 이름으로 (파일만 복사하면 사라진다)
      try { await copy(src, ''); } catch (e) { await drop(to).catch(() => { /* 그대로 */ }); throw e; }        // 베끼다 멈추면 원래대로
      movedAssets(this, from, to);
      await drop(from);
    }
    // 빈 폴더만 지운다 (그림 같은 다른 파일이 남아 있으면 그대로 둔다)
    //   deep: 앱의 “폴더 삭제” – 노트 · 그림 · PDF 도 지우고, 그 밖의 파일이 없으면 폴더도 지운다
    async removeFolder(folder, { deep = false } = {}) {
      let target, dir, name;
      try { ({ dir, name } = await this.dirFor(folder, false)); target = await dir.getDirectoryHandle(name); } catch (e) { return { removed: true, others: 0 }; }
      let others = 0;
      const clean = async (d, pre) => {
        for await (const [n, h] of d.entries()) {
          if (h.kind === 'directory') await clean(h, pre + n + '/');
          else if (deep && (ATTACH_RE.test(n) || NOTE_RE.test(n))) {
            await d.removeEntry(n);
            goneAsset(this, folder + '/' + pre + n);
          } else if (!/^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(n)) others++;
        }
      };
      await clean(target, '');
      if (others) return { removed: false, others };
      await dir.removeEntry(name, { recursive: true });
      return { removed: true, others: 0 };
    }
  }

  // 데스크톱 앱: 실제 폴더를 보관함으로 쓴다 (파일 읽기·쓰기는 preload 를 거쳐 electron/disk.js 가)
  class NativeVault {
    constructor(root, passing = false) {        // passing: 잠깐 대신 연 것 – 다음에 켤 때는 원래 보관함을 다시 찾는다
      this.kind = 'native';
      this.passing = passing;
      this.root = root;
      this.name = root.split(/[\\/]/).filter(Boolean).pop() || root;
      this.assets = new Map(); this.folders = new Set();
    }
    load() { return native.vault.load(this.root, { remember: !this.passing }); }
    scan(known) { return native.vault.load(this.root, { known, remember: false }); }
    write(path, text, was) { return native.vault.write(this.root, path, text, was ? was.sig : was); }
    writeSync(path, text, was) { return native.vault.writeSync(this.root, path, text, was ? was.sig : was); }
    remove(path) { return native.vault.remove(this.root, path); }
    rename(from, to) { return native.vault.rename(this.root, from, to); }
    async renameFolder(from, to) {
      await native.vault.renameDir(this.root, from, to);
      movedAssets(this, from, to);
    }
    makeFolder(rel) { return native.vault.makeDir(this.root, rel); }
    async readBinary(path) { return new Uint8Array(await native.vault.readBinary(this.root, path)); }
    async writeBinary(path, data) {
      const r = await native.vault.writeBinary(this.root, path, data);
      this.assets.set(path, null);
      if (this.sigs && r) this.sigs.set(path, r.sig);
    }
    async removeAsset(path) { await native.vault.removeAsset(this.root, path); goneAsset(this, path); }
    async removeFolder(folder, { deep = false } = {}) {
      if (!deep) return native.vault.removeDir(this.root, folder);
      const r = await native.vault.trashDir(this.root, folder);
      for (const k of [...this.assets.keys()].filter(under(folder))) goneAsset(this, k);
      return r;
    }
  }
  // Android 앱: 문서/Fluorite 폴더 (권한이 없으면 앱 전용 저장소)를 보관함으로 쓴다
  const TMP = '.fluorite-tmp';        // 쓰는 중인 파일 이름의 끝
  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  class MobileVault {
    constructor(directory, root) {
      this.kind = 'mobile';
      this.dir = directory;
      this.root = root;
      this.name = 'Fluorite';
      this.where = directory === mobile.Directory.Documents ? '문서/' + root
        : directory === mobile.Directory.External ? '앱 전용 폴더 (Android/data/app.fluorite.notes/files/' + root + ')' : '앱 내부 저장소/' + root;
      this.isDocuments = directory === mobile.Directory.Documents;
      this.assets = new Map(); this.folders = new Set();
      this.busy = new Set();            // 지금 쓰고 있는 파일
    }
    get fs() { return mobile.Filesystem; }
    full(p) { return p ? this.root + '/' + p : this.root; }
    opts(p, extra) { return Object.assign({ path: this.full(p), directory: this.dir }, extra); }
    load() { return this.scan(); }
    async scan(known = {}) {
      const jobs = [], assets = [], folders = [], unread = [];
      const walk = async (rel) => {
        let list;
        try {
          const ls = async () => (await this.fs.readdir(this.opts(rel))).files;
          list = await ls();
          const cut = list.map((ent) => ent.name).filter((n) => n.endsWith(TMP) && !this.busy.has((rel ? rel + '/' : '') + n.slice(0, -TMP.length)));
          if (cut.length) { await this.mend(rel, cut, list); list = await ls(); }
        } catch (e) { if (!rel) throw e; if (!isGone(e)) unread.push([rel + '/', errText(e)]); return; }
        for (const ent of list) {
          const name = ent.name;
          if (name.startsWith('.')) continue;
          const p = rel ? rel + '/' + name : name, sig = ent.mtime ? ent.mtime + ':' + ent.size : undefined;
          if (ent.type === 'directory') { folders.push(p); await walk(p); }
          else if (NOTE_RE.test(name)) jobs.push({ path: p, mtime: ent.mtime || Date.now(), sig });
          else if (ATTACH_RE.test(name)) assets.push([p, sig, ent.uri]);
        }
      };
      await walk('');
      await pool(jobs, 8, async (n) => {
        if (n.sig !== undefined && known[n.path] === n.sig) return;
        try { n.content = await this.readText(n.path); } catch (e) { n.failed = true; if (!isGone(e)) unread.push([n.path, errText(e)]); }
      });
      return { notes: jobs.filter((n) => !n.failed), assets, folders, unread };
    }
    // 쓰다가 앱이 꺼져 남은 임시 파일: 제자리 파일이 없으면 다 쓰고 옮기던 것이므로 돌려놓고, 있으면 쓰다 만 것이므로 지운다
    async mend(rel, cut, list) {
      const names = new Set(list.map((ent) => ent.name.toLowerCase()));
      for (const n of cut) {
        const tmp = (rel ? rel + '/' : '') + n;
        try { if (names.has(n.slice(0, -TMP.length).toLowerCase())) await this.remove(tmp); else await this.step(tmp, tmp.slice(0, -TMP.length)); } catch (e) { /* 다음에 */ }
      }
    }
    async readText(p) {
      const t = (await this.fs.readFile(this.opts(p, { encoding: mobile.Encoding.UTF8 }))).data;
      // UTF-8 이 아닌 노트(옛 메모장의 CP949 등)는 바이트로 다시 읽는다
      return t.includes('\uFFFD') ? FluoriteText.decode(await this.readRaw(p)) : FluoriteText.lf(t.replace(/^\uFEFF/, ''));
    }
    async readRaw(p) {
      const bin = atob((await this.fs.readFile(this.opts(p))).data), out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    // 파일의 지금 지문. 없으면 null, 알 수 없으면 undefined
    async sigAt(path) { try { const s = await this.fs.stat(this.opts(path)); return s.mtime ? s.mtime + ':' + s.size : undefined; } catch (e) { return isGone(e) ? null : undefined; } }
    async write(path, text, was) {
      const cur = was === undefined ? null : await this.sigAt(path);
      if (cur && (was === null || (was.sig !== undefined && cur !== was.sig))) return { changed: { text: await this.readText(path), sig: cur } };
      await this.put(path, { data: text, encoding: mobile.Encoding.UTF8, recursive: true });
      return { sig: (await this.sigAt(path)) || undefined };
    }
    async newer(path, was) { const cur = await this.sigAt(path); return cur && cur !== was.sig ? this.readText(path) : null; }
    // 임시 파일에 다 쓴 뒤 제자리로 옮긴다 – 그 자리에 바로 쓰면 저장 공간이 모자라거나 도중에 앱이 꺼졌을 때 빈 노트만 남는다 → 주소
    async put(path, what) {
      const tmp = path + TMP;
      this.busy.add(path);
      try {
        let uri;
        try { uri = (await this.fs.writeFile(this.opts(tmp, what))).uri; } catch (e) { await this.remove(tmp).catch(() => { /* 다음에 열 때 지운다 */ }); throw e; }
        try { await this.step(tmp, path); return uri && uri.slice(0, -TMP.length); }
        catch (e) {                                                    // 옮기기가 안 되는 저장소 – 그 자리에 바로 쓴다
          const drop = () => this.remove(tmp).catch(() => { /* 다음에 열 때 지운다 */ });
          try { uri = (await this.fs.writeFile(this.opts(path, what))).uri; } catch (e2) { if (await this.sigAt(path)) await drop(); throw e2; }      // 제자리 파일이 없어졌으면 임시 파일이 하나뿐인 글이다
          await drop();
          return uri;
        }
      } finally { this.busy.delete(path); }
    }
    step(from, to) { return this.fs.rename({ from: this.full(from), to: this.full(to), directory: this.dir, toDirectory: this.dir }); }
    // 저장소는 대소문자를 가리지 않는데 플러그인의 옮기기는 받는 쪽에 있는 파일을 먼저 지운다 – note.md → Note.md 를 그대로 시키면
    // 그 노트가 지워진다 (폴더는 “이미 있다” 며 거절한다). 대소문자만 바꿀 때는 다른 이름을 거쳐 두 번에 옮긴다
    async move(from, to) {
      if (from.toLowerCase() !== to.toLowerCase()) return this.step(from, to);
      const stem = to.replace(NOTE_RE, '') + ' (이름 바꾸는 중', ext = NOTE_RE.test(to) ? '.md' : '';
      let mid = stem + ')' + ext;
      for (let n = 2; (await this.sigAt(mid)) !== null; n++) { if (n > 20) throw new Error('이름을 바꿀 수 없는 저장소입니다'); mid = stem + ' ' + n + ')' + ext; }
      await this.step(from, mid);
      try { await this.step(mid, to); } catch (e) { await this.step(mid, from); throw e; }
    }
    async remove(path) { try { await this.fs.deleteFile(this.opts(path)); } catch (e) { if (!isGone(e)) throw e; } }
    async makeFolder(rel) { if (rel) try { await this.fs.mkdir(this.opts(rel, { recursive: true })); } catch (e) { /* 이미 있음 */ } }
    async rename(from, to) {
      const onlyCase = from.toLowerCase() === to.toLowerCase();        // 이때는 to 가 “있는 이름” 으로 나온다
      if (!onlyCase && (await this.sigAt(to))) throw new Error('같은 이름의 파일이 이미 있습니다.');        // 옮기기가 있던 파일을 말없이 덮는다
      await this.makeFolder(folderOf(to));
      try { await this.move(from, to); }
      catch (e) {
        if (onlyCase || isGone(e)) throw e;
        // 옮기기가 안 되는 저장소 – 새로 쓰고 나서 옛것을 지운다
        const text = await this.readText(from);
        await this.fs.writeFile(this.opts(to, { data: text, encoding: mobile.Encoding.UTF8, recursive: true }));
        try { await this.fs.deleteFile(this.opts(from)); } catch (e2) { await this.remove(to).catch(() => { /* 사본이 남는다 */ }); throw e2; }
      }
    }
    async renameFolder(from, to) {
      await this.makeFolder(folderOf(to));
      await this.move(from, to);
      const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
      // 주소의 끝(보관함 안 경로)도 새 이름으로 – 기기에 따라 %로 적혀 있거나 글자 그대로다
      movedAssets(this, from, to, (url, k, nk) => { const u = String(url || ''); return u.endsWith('/' + enc(k)) ? u.slice(0, -enc(k).length) + enc(nk) : u.endsWith('/' + k) ? u.slice(0, -k.length) + nk : u; });
    }
    async writeBinary(path, data) {
      this.assets.set(path, await this.put(path, { data: toBase64(data), recursive: true }));
      if (this.sigs) this.sigs.set(path, await this.sigAt(path));
    }
    async readBinary(path) {
      // 큰 PDF 는 다리를 거쳐 글자로 받으면 느리고 메모리를 많이 쓴다 – 주소로 바로 읽고, 안 되면 다리로
      try { const r = await fetch(this.assetUrl(path), { cache: 'no-store' }); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) { /* 아래로 */ }
      return this.readRaw(path);
    }
    async removeAsset(path) { await this.remove(path); goneAsset(this, path); }
    async removeFolder(folder, { deep = false } = {}) {
      let others = 0;
      const clean = async (rel) => {
        let list;
        try { list = (await this.fs.readdir(this.opts(rel))).files; } catch (e) { if (isGone(e)) return; throw e; }
        for (const ent of list) {
          const p = rel + '/' + ent.name;
          if (ent.type === 'directory') await clean(p);
          else if (ent.name.endsWith(TMP) || (deep && (ATTACH_RE.test(ent.name) || NOTE_RE.test(ent.name)))) { await this.fs.deleteFile(this.opts(p)); goneAsset(this, p); }
          else others++;
        }
      };
      await clean(folder);
      if (others) return { removed: false, others };
      try { await this.fs.rmdir(this.opts(folder, { recursive: true })); } catch (e) { if (!isGone(e)) throw e; }
      return { removed: true, others: 0 };
    }
    assetUrl(path) { const u = this.assets.get(path); return u ? mobile.Capacitor.convertFileSrc(u) : ''; }
  }
  // 보관함을 아직 열지 않았거나 열지 못했을 때 – 아무 데도 쓰지 않는다 (엉뚱한 곳에 쓰면 다음에 켰을 때 사라진 것처럼 보인다)
  //   그동안 쓴 글은 “저장 안 됨” 으로 남고, 보관함을 열면 그리로 옮긴다
  class NoVault {
    constructor() { this.kind = 'none'; this.name = '열린 보관함 없음'; }
    async load() { return { notes: [] }; }
    async scan() { return { notes: [] }; }
    async write() { throw new Error('열린 보관함이 없습니다'); }
    async rename() { return false; }
    async remove() { /* 둔 곳이 없다 */ }
    async renameFolder() { /* 둔 곳이 없다 */ }
    async removeFolder() { return { removed: true, others: 0 }; }
  }
  // 폴더에 실제로 쓸 수 있는지 파일을 하나 써 보고 지워서 확인한다. 쓸 수 있으면 null, 아니면 오류 글
  async function mobileProbe(directory) {
    const { Filesystem, Encoding } = mobile;
    try {
      await Filesystem.mkdir({ path: 'Fluorite', directory, recursive: true }).catch(() => { /* 이미 있음 */ });
      await Filesystem.writeFile({ path: 'Fluorite/.probe', data: 'ok', directory, encoding: Encoding.UTF8 });
      await Filesystem.deleteFile({ path: 'Fluorite/.probe', directory }).catch(() => { /* 지우지 못해도 쓰기는 된 것 */ });
      return null;
    } catch (e) { return String((e && e.message) || e); }
  }
  let mobileWhy = '';        // 문서 폴더를 쓰지 않고 앱 전용 폴더로 온 이유
  // 휴대폰의 저장소 접근 상태 { sdk, allFiles } (플러그인이 없으면 null)
  async function mobileStorageStatus() {
    try { return await mobile.StorageAccess.status(); } catch (e) { return null; }
  }
  // 문서/Fluorite 를 믿고 쓸 수 있는가: Android 11+ 는 “모든 파일 접근”이 있어야 한다.
  // (없으면 예전 설치가 만든 파일이 보이지 않고 덮어쓸 수도 없어 EACCES 가 난다 – 새 파일 시험 쓰기만으로는 알 수 없다)
  async function documentsUsable() {
    const { Filesystem, Directory } = mobile;
    const st = await mobileStorageStatus();
    if (st && st.sdk >= 30 && !st.allFiles) return '“모든 파일 접근”이 허용되지 않았습니다';
    if (!st || st.sdk < 30) {
      try {                                                    // Android 10 이하는 저장소 권한을 요청
        const perm = await Filesystem.checkPermissions().catch(() => ({ publicStorage: 'granted' }));
        if (perm.publicStorage !== 'granted') await Filesystem.requestPermissions().catch(() => null);
      } catch (e) { /* 그대로 */ }
    }
    return mobileProbe(Directory.Documents);
  }
  // 노트를 둘 곳을 정한다: 문서/Fluorite (모든 파일 접근이 있을 때) → 앱 전용 폴더 → 앱 내부 저장소.
  // 비어 있으면 (1.7.2 이전에 문서/Fluorite 에 만든 노트를 읽을 수 있으면 가져오고) 안내 노트를 넣는다.
  async function openMobileVault() {
    const { Filesystem, Directory } = mobile;
    let chosen = null;
    mobileWhy = '';
    if (settings.mobileLocation !== 'app') {
      const err = await documentsUsable();
      if (!err) chosen = Directory.Documents; else mobileWhy = err;
    }
    for (const d of chosen ? [] : [Directory.External, Directory.Data].filter(Boolean)) {
      const err = await mobileProbe(d);
      if (!err) { chosen = d; break; }
      mobileWhy = mobileWhy || err;
    }
    if (!chosen) throw new Error(mobileWhy || '노트를 저장할 수 있는 폴더가 없습니다');
    const v = new MobileVault(chosen, 'Fluorite');
    let list = [];
    try { list = (await Filesystem.readdir(v.opts(''))).files; } catch (e) { /* 새로 만든 폴더 */ }
    if (!list.some((f) => !f.name.startsWith('.'))) {
      let imported = 0;
      if (!v.isDocuments) {                                    // 예전 판이 문서/Fluorite 에 만든 노트 중 읽히는 것은 가져온다
        try {
          for (const n of (await new MobileVault(Directory.Documents, 'Fluorite').load()).notes) { try { await v.write(n.path, n.content, null); imported++; } catch (e) { /* 하나 실패해도 계속 */ } }
        } catch (e) { /* 읽을 수 없음 */ }
      }
      if (!imported) {
        for (const [p, c] of Object.entries(window.FL_WELCOME || {})) {
          try { await v.write(p, c); } catch (e) { console.warn('안내 노트를 만들지 못함', p, e); }
        }
        settings.lastOpenByVault = Object.assign({}, settings.lastOpenByVault, { ['mobile:Fluorite']: 'Fluorite에 오신 것을 환영합니다.md' });
        saveSettings();
      }
    }
    return v;
  }
  // 앱 전용 폴더의 노트를 문서/Fluorite 로 옮긴다 (같은 이름이 이미 있으면 덮어쓰지 않고 “(앱 보관함)” 사본으로)
  async function moveMobileToDocuments() {
    const { Directory } = mobile;
    const err = await documentsUsable();
    if (err) {
      const st = await mobileStorageStatus();
      if (st && st.sdk >= 30 && !st.allFiles) {
        confirmAsk('문서/Fluorite 에 저장하려면 이 앱에 “모든 파일 접근”을 허용해야 합니다. 설정 화면을 열까요?', '설정 열기', () => {
          mobileAskedAllFiles = true;
          mobile.StorageAccess.openSettings().catch((e) => notice(errText(e), 5000));
        });
      } else notice('문서 폴더에 쓸 수 없습니다: ' + err, 7000);
      return;
    }
    if (!(await flushAll())) { tellUnsaved(); return; }
    const dst = new MobileVault(Directory.Documents, 'Fluorite');
    const there = await dst.load().catch(() => ({ notes: [], assets: [] }));
    const existing = new Map(there.notes.map((n) => [n.path, n]));
    dst.assets = new Map(there.assets.map(([p, , uri]) => [p, uri]));
    let moved = 0, renamed = 0;
    const failed = [], renamedAssets = [];
    for (const rel of vault.assets ? Array.from(vault.assets.keys()) : []) {
      try {
        const data = await vault.readBinary(rel), have = (n) => Array.from(dst.assets.keys()).find((k) => k.toLowerCase() === n.toLowerCase());
        let to = rel;
        if (have(rel)) {                                       // 예전 설치가 남긴 같은 이름의 그림 – 다르면 덮지 않고 이름을 바꿔 둘 다 남긴다
          const old = await dst.readBinary(have(rel)).catch(() => null);
          if (old && sameBytes(old, data)) continue;
          const dot = rel.lastIndexOf('.');
          for (let n = 1; have(to); n++) to = rel.slice(0, dot) + ' (앱 보관함' + (n > 1 ? ' ' + n : '') + ')' + rel.slice(dot);
          renamedAssets.push([rel, to]); renamed++;
        }
        await dst.writeBinary(to, data);
      } catch (e) { failed.push(rel.split('/').pop()); }
    }
    for (const [p, f] of Array.from(files)) {
      const text = pointToAssets(f.content, p, renamedAssets);
      let to = p;
      if (existing.has(p) && existing.get(p).content !== text) { to = uniqueIn(existing, folderOf(p), baseName(p) + ' (앱 보관함)'); renamed++; }
      if (existing.has(to)) continue;
      try { await dst.write(to, text, null); moved++; } catch (e) { failed.push(baseName(p)); }
    }
    // 하나라도 옮기지 못했으면 지금 폴더를 계속 쓴다 (옮긴 것은 사본으로 남는다)
    if (failed.length) { notice('파일 ' + failed.length + '개를 옮기지 못해 지금 저장 위치를 그대로 씁니다: ' + failed.slice(0, 3).join(', '), 9000); return; }
    settings.mobileLocation = 'documents';
    saveSettings();
    await switchVault(await openMobileVault());
    notice('노트 ' + moved + '개를 문서/Fluorite 로 옮겼습니다.' + (renamed ? ' (이름이 겹친 ' + renamed + '개는 “(앱 보관함)” 사본으로)' : ''), 7000);
  }
  function uniqueIn(map, folder, name) {
    for (let n = 0; ; n++) {
      const p = (folder ? folder + '/' : '') + name + (n ? ' ' + n : '') + '.md';
      if (!map.has(p)) return p;
    }
  }
  let mobileAskedAllFiles = false;
  let opened, opening = true;
  const vaultReady = new Promise((res) => { opened = res; });      // 켜고 나서 보관함을 연 뒤 (열지 못했어도)
  function doneOpening() { if (opening) { opening = false; el.app.classList.remove('is-opening'); } }
  const vaultKey = (v) => v.kind + ':' + (v.root || v.name);

  /* ------------------------------------------------------------------
   * 상태
   * ------------------------------------------------------------------ */
  let vault = web ? new WebVault() : native || mobile ? new NoVault() : new LocalVault();      // 켜는 동안(보관함을 열기 전)에는 NoVault
  let files = new Map();
  let nameIndex = new Map();        // 정규화한 이름 → 경로
  let current = null;               // 지금 탭에 열린 노트 경로
  const scrollMemo = new Map();
  const pending = new Map();        // 경로 → 저장 타이머
  const memoMap = new Map();        // 라이브 프리뷰 위젯 렌더 결과

  // 탭: 탭마다 열린 노트와 뒤로/앞으로 기록을 따로 가진다
  let tabSeq = 0;
  const newTabObj = (path = null) => ({ id: ++tabSeq, path, history: { stack: path ? [path] : [], i: path ? 0 : -1 } });
  let tabs = [newTabObj()];
  let activeTab = 0;
  const tab = () => tabs[activeTab];

  const el = {
    app: $('#app'), tree: $('#tree'), view: $('#view'), title: $('#title'), titleRead: $('#title-read'),
    editorHost: $('#editor'), preview: $('#preview'), editorPane: $('#editor-pane'), tabBar: $('#tabs'),
    previewPane: $('#preview-pane'), crumb: $('#crumb'), status: $('#status'), rpane: $('#rpane'),
    vaultName: $('#vault-name'), modal: $('#modal'), modalInput: $('#modal-input'), modalQuestion: $('#modal-question'), modalHint: $('#modal-hint'),
    modalList: $('#modal-list'), modalHelp: $('#modal-help'), menu: $('#menu'), notices: $('#notices')
  };

  const baseName = (p) => p.split('/').pop().replace(/\.(md|markdown)$/i, '');
  const folderOf = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
  const normName = (s) => s.trim().replace(/\.(md|markdown)$/i, '').normalize('NFC').toLowerCase();

  // 속성(YAML 머리말) – Obsidian Properties
  const fmOf = (text) => FluoriteSyntax.scanFrontmatter(text);
  const listOf = (v) => (v == null ? [] : Array.isArray(v) ? v : String(v).split(/\s*,\s*/)).map((x) => String(x).trim()).filter(Boolean);
  const aliasesOf = (text) => { const fm = text && text.startsWith('---') ? fmOf(text) : null; return fm ? listOf(fm.get(/^(aliases|alias|별칭)$/i)) : []; };
  const propTagsOf = (text) => { const fm = text && text.startsWith('---') ? fmOf(text) : null; return fm ? listOf(fm.get(/^(tags?|태그)$/i)).map((t) => t.replace(/^#/, '')) : []; };
  const aliasSig = new Map();         // 경로 → 별칭 목록 (바뀌면 색인을 다시 만든다)

  // 수식의 \newcommand · \def 정의를 보관함 전체에서 모은다 – 어느 노트를 먼저 보든 같은 결과 (정의가 바뀌었을 때만 다시)
  const TEX_DEF_RE = /\\(newcommand|renewcommand|providecommand|DeclareMathOperator|gdef|def)(?![A-Za-z])/;
  let texDefSig = null, texDefTimer = null;
  function refreshTexMacros() {
    if (!FluoriteSyntax.setVaultMacros) return false;
    const texts = [];
    for (const f of files.values()) if (f && typeof f.content === 'string' && TEX_DEF_RE.test(f.content)) texts.push(f.content);
    const sig = texts.map((t) => FluoriteSyntax.texDefs(t).map((d) => d.src).join('\n')).join('\n');
    if (sig === texDefSig) return false;
    texDefSig = sig;
    FluoriteSyntax.setVaultMacros(texts);
    memoMap.clear();
    return true;
  }
  function rebuildIndex() {
    nameIndex = new Map();
    memoMap.clear();                 // 링크 색·임베드가 낡지 않게
    refreshTexMacros();
    aliasSig.clear();
    for (const p of files.keys()) {
      const full = normName(p);
      nameIndex.set(full, p);
      const b = normName(baseName(p));
      if (!nameIndex.has(b)) nameIndex.set(b, p);
    }
    // 별칭(aliases): [[별칭]] 도 그 노트로 (같은 이름의 노트가 있으면 노트가 먼저)
    for (const [p, f] of files) {
      const al = aliasesOf(f.content);
      if (!al.length) continue;
      aliasSig.set(p, al.join('\n'));
      for (const a of al) { const k = normName(a); if (!nameIndex.has(k)) nameIndex.set(k, p); }
    }
  }
  const resolve = (name) => nameIndex.get(normName(name)) || null;
  const linkResolve = (name) => resolve(name);

  // 대소문자만 다른 경로가 이미 있는지 (except 는 빼고)
  function hasPathCI(p, except) {
    const low = p.toLowerCase();
    for (const k of files.keys()) if (k !== except && k.toLowerCase() === low) return true;
    if (vault.unread) for (const k of vault.unread.keys()) if (k.toLowerCase() === low) return true;        // 읽지 못한 노트도 그 자리에 있다
    return false;
  }
  function uniquePath(folder, name) {
    const prefix = folder ? folder + '/' : '';
    let p = prefix + name + '.md';
    for (let n = 1; files.has(p) || hasPathCI(p); n++) p = prefix + name + ' ' + n + '.md';
    return p;
  }
  // 파일 이름으로 쓸 수 없는 글자를 고친다 (Windows 의 CON·PRN 같은 예약 이름, 끝의 마침표 포함)
  const cleanName = (s) => {
    let n = s.replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
    n = n.replace(/^[. ]+/, '');      // 점으로 시작하면 숨김 파일이 되어 다음에 켤 때 보이지 않는다
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n += '_';
    return n.slice(0, 180);
  };

  /* 첨부 파일 저장 – 붙여넣은 그림, 끌어다 놓은 파일 */
  // 아직 쓰지 않은 이름: name(1) 부터 차례로. Windows · Android 는 대소문자만 다른 이름을 같은 파일로 보므로 그것도 피한다 (Photo.png 를 넣으면 photo.png 가 덮였다)
  function freeAsset(name) {
    const have = new Set(Array.from(vault.assets ? vault.assets.keys() : [], (k) => k.toLowerCase()));
    for (let n = 1; ; n++) if (!have.has(name(n).toLowerCase())) return name(n);
  }
  const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/avif': 'avif', 'application/pdf': 'pdf' };
  const ATTACH_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
  // 붙여 넣은 큰 그림(화면 캡처·사진)은 긴 변을 설정한 크기로 줄인다. 줄여도 작아지지 않으면 원본 그대로
  async function shrinkImage(f) {
    const limit = +(settings.pasteMaxSize == null ? 1920 : settings.pasteMaxSize);
    if (!limit || !/^image\/(png|jpeg|webp)$/.test(f.type) || !window.createImageBitmap) return null;
    let bmp;
    try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (e) { return null; }
    const big = Math.max(bmp.width, bmp.height);
    if (big <= limit) { bmp.close && bmp.close(); return null; }
    const k = limit / big, w = Math.round(bmp.width * k), hgt = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, hgt);
    bmp.close && bmp.close();
    const blob = await new Promise((res) => c.toBlob(res, f.type, f.type === 'image/png' ? undefined : 0.88));
    if (!blob || blob.size >= f.size) return null;
    return { data: new Uint8Array(await blob.arrayBuffer()), w, h: hgt };
  }
  // 노트 하나의 첨부 폴더 (설정 → 새 노트 · 첨부)
  function attachDirFor(notePath) {
    const sub = String(settings.attachmentFolder == null ? '첨부' : settings.attachmentFolder).split('/').map(cleanName).filter(Boolean).join('/');
    return settings.attachmentLocation === 'note' ? folderOf(notePath)
      : settings.attachmentLocation === 'noteSub' ? [folderOf(notePath), sub || '첨부'].filter(Boolean).join('/')
      : sub;
  }
  const canAttach = () => { if (!vault.writeBinary) notice('브라우저 보관함에는 그림을 넣을 수 없습니다. “다른 폴더를 보관함으로 열기”로 폴더 보관함을 여세요.', 6000); return !!vault.writeBinary; };
  // own: 글 사이가 아니라 제 줄에 넣는다, cell: 고치던 표 칸에, shrink: 큰 그림을 줄인다, path · before: 부른 때의 노트와 그 글 (파일을 고르는 동안 바뀔 수 있다)
  async function attachFiles(list, pos, pasted, E = ed(), { own, cell = pos == null ? activeCell() : null, shrink = pasted, path = E === editor ? current : E.path, before } = {}) {
    if (!path) { notice('먼저 노트를 여세요.'); return; }
    if (!canAttach()) return;
    if (before == null) before = noteText(path);
    const note = files.get(path), noteName = baseName(path);
    const where = attachDirFor(path), start = pos == null ? E.view.state.selection.main.head : pos;
    const inserts = [];
    let shrunk = 0;
    for (const f of list) {
      let name = f.name && !/^image\.\w+$/i.test(f.name) && !pasted ? f.name : '';
      const ext = (name && (name.match(/\.(\w+)$/) || [])[1]) || MIME_EXT[f.type] || '';
      if (!name) {
        const d = new Date(), z = (n) => String(n).padStart(2, '0');
        // 이름: 날짜(기본) 또는 노트 이름 + 번호
        name = (settings.pasteName === 'note' ? noteName + ' 그림' : '붙여넣은 그림 ' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds())) + '.' + ext;
      }
      if (!ATTACH_EXT.test(name)) { notice(josa('“' + f.name + '”', '은') + ' 넣을 수 없는 종류입니다. 그림·PDF·소리·영상만 됩니다.'); continue; }
      const dot = name.lastIndexOf('.');
      const stem = cleanName(name.slice(0, dot)) || '첨부', suffix = name.slice(dot);
      const rel = freeAsset((n) => (where ? where + '/' : '') + stem + (n > 1 ? ' ' + (n - 1) : '') + suffix);
      try {
        const small = shrink ? await shrinkImage(f) : null;
        if (small) shrunk++;
        await vault.writeBinary(rel, small ? small.data : new Uint8Array(await f.arrayBuffer()));
      } catch (e) { notice('첨부 파일을 저장하지 못했습니다: ' + errText(e), 6000); continue; }
      // 같은 이름이 보관함에 하나뿐이면 이름만, 아니면 경로로
      const base = rel.split('/').pop();
      const dup = Array.from(vault.assets.keys()).filter((k) => k.split('/').pop() === base).length > 1;
      inserts.push('![[' + (dup ? rel : base) + ']]');
    }
    if (!inserts.length) return;
    const told = () => notice((inserts.length === 1 ? '첨부했습니다: ' + inserts[0] : '파일 ' + inserts.length + '개를 첨부했습니다.') + (shrunk ? ' (큰 그림은 긴 변 ' + (settings.pasteMaxSize == null ? 1920 : settings.pasteMaxSize) + 'px 로 줄임)' : ''));
    if (cell && cellPut(cell, inserts.join(' '))) { memoMap.clear(); told(); return; }
    const target = files.get(path) === note ? path : (Array.from(files).find(([, f]) => f === note) || [])[0];
    if (!target) { notice('첨부 파일은 보관함에 넣었지만, 넣을 노트가 없어졌습니다: ' + inserts.join(' '), 7000); return; }
    const text = inserts.join('\n'), now = noteText(target);
    // 저장하는 동안 더 쓴 글만큼 자리를 옮긴다
    let at = start;
    for (const c of FluoriteText.changes(before, now)) if (c.from <= start) at += c.insert.length - (Math.min(c.to, start) - c.from);
    at = Math.max(0, Math.min(at, now.length));
    const into = [E, editor, sideEditor].find((x) => x && x.path === target);
    if (into) {
      if (own) { into.view.dispatch({ selection: { anchor: at } }); into.run('insertOwn', text); }
      else into.view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
      if (!touchScreen() && !topLayer()) into.focus();          // 손가락 화면: 손글씨를 넣은 뒤 자판이 튀어 오르지 않게
    } else setNoteText(target, now.slice(0, at) + text + now.slice(at));
    memoMap.clear();
    told();
  }

  /* 그림 등 첨부 파일 – 이름만으로도 찾는다 (Obsidian 과 같다) */
  const assetBust = new Map();      // 다시 쓴 첨부(손글씨 고치기) – 주소 뒤에 ?v= 를 붙여 낡은 그림이 보이지 않게
  // 상대 경로(img/그림.png)는 그 링크가 적힌 노트의 폴더부터 찾는다 – 옆 창 · 임베드 · 미리보기 창처럼 주 창의 노트가 아닐 때는 within 으로 정한다
  let linkBase = null;
  const baseNote = () => linkBase || current;
  function within(path, fn) { const was = linkBase; linkBase = path; try { return fn(); } finally { linkBase = was; } }
  // 링크 → 보관함 안의 첨부 경로 (없으면 null)
  function findAsset(link) {
    if (!link || /^(https?:|data:|blob:|file:)/i.test(link)) return null;
    let rel;
    try { rel = decodeURI(link).replace(/^\.\//, ''); } catch (e) { rel = link; }
    const assets = vault.assets || new Map();
    const from = baseNote() && folderOf(baseNote()), near = (from ? from + '/' : '') + rel;
    if (assets.has(near)) return near;
    if (assets.has(rel)) return rel;
    const name = rel.split('/').pop().toLowerCase();
    for (const p of assets.keys()) if (p.split('/').pop().toLowerCase() === name) return p;
    return null;
  }
  function resolveAsset(link) {
    if (!link) return '';
    if (/^(https?:|data:|blob:|file:)/i.test(link)) return link;
    const url = resolveAssetRaw(link);
    const hit = assetBust.size ? findAsset(link) : null;
    return hit && assetBust.has(hit) && !/^blob:/.test(url) ? url + (url.includes('?') ? '&' : '?') + 'v=' + assetBust.get(hit) : url;
  }
  function resolveAssetRaw(link) {
    const hit = findAsset(link);
    if (!hit) return link;
    if (vault.assetUrl) return vault.assetUrl(hit);
    const v = vault.assets.get(hit);
    if (typeof v === 'string') return v;   // 브라우저 폴더: blob URL
    const root = vault.root.replace(/\\/g, '/').replace(/\/+$/, '');
    return 'file://' + (root.startsWith('/') ? '' : '/') + root.split('/').map(encodeURIComponent).join('/').replace(/^\/?([A-Za-z])%3A/, '/$1:') +
      '/' + hit.split('/').map(encodeURIComponent).join('/');
  }

  /* ------------------------------------------------------------------
   * 저장
   *   노트 f = { content, mtime, disk, sig, at, seq }
   *     content 앱의 글 · disk 보관함에 있다고 아는 글 (아직 쓴 적 없으면 undefined) · sig 그 판의 지문 · at 보관함에서의 경로
   *   content 와 disk 가 다르면 쓸 것이 남은 노트다. 쓰지 못해도 글은 들고 있다가 다시 쓰고,
   *   다른 프로그램 · 다른 탭 · 동기화 폴더가 그사이 고친 글 위에 덮지 않는다 (takeIn: 합치거나 두 판을 모두 남긴다)
   * ------------------------------------------------------------------ */
  let editSeq = 0;                  // 노트가 바뀐 차례 – 보관함을 다시 읽는 동안 바뀐 노트를 가려낸다
  const stamp = (f) => (f.seq = ++editSeq);
  const goneAt = new Map();         // 경로 → 앱이 그 자리를 비운 차례 (옮기거나 지움)
  const unsaved = new Map();        // 경로 → { n: 해 본 횟수, why } 쓰지 못한 노트
  let writing = 0;                  // 지금 쓰고 있는 노트 수 (상태 표시줄)
  const isDirty = (p, f) => f.content !== f.disk || !!(unlocked.has(p) && (unlocked.get(p).dirty || unlocked.get(p).job));

  // 같은 노트의 보관함 일을 한 줄로 세운다 – 쓰는 도중에 옮기거나 지우면 옛 파일이 되살아나거나 글이 사라졌다
  const lanes = new WeakMap();      // 보관함 → Map(경로 → 마지막 일)
  function lane(v, paths, job) {
    if (!lanes.has(v)) lanes.set(v, new Map());
    const m = lanes.get(v), keys = Array.from(new Set(paths.filter((p) => p != null).map((p) => p.toLowerCase())));
    const run = Promise.all(keys.map((k) => m.get(k))).then(job);
    const done = run.then(() => {}, () => {});
    keys.forEach((k) => m.set(k, done));
    done.then(() => keys.forEach((k) => { if (m.get(k) === done) m.delete(k); }));
    return run;
  }
  const laneBusy = (v, p) => lanes.has(v) && lanes.get(v).has(p.toLowerCase());
  const lanesDone = (v) => Promise.all(lanes.has(v) ? [...lanes.get(v).values()] : []);
  // 옮기기 · 지우기 · 보관함 바꾸기는 한 번에 하나씩. 앞의 것이 없으면 그 자리에서 시작한다
  let moving = null;
  function oneByOne(job) {
    const run = moving ? moving.then(job) : job();
    const done = run.then(() => {}, () => {}).then(() => { if (moving === done) moving = null; });
    moving = done;
    return run;
  }

  function scheduleSave(path, delay) {
    if (delay == null) delay = settings.autosaveMs || 450;
    clearTimeout(pending.get(path));
    pending.set(path, setTimeout(() => flush(path), delay));
    renderStatus();
  }
  // 노트 하나를 쓴다 → 썼으면 true
  function flush(path) {
    clearTimeout(pending.get(path));
    pending.delete(path);
    const v = vault, f = files.get(path);
    if (!f || f.content === f.disk) return Promise.resolve(true);
    writing++;
    return lane(v, [path, f.at], async () => {
      if (vault !== v || files.get(path) !== f) return true;      // 기다리는 동안 옮기거나 지웠다 – 그쪽에서 마저 쓴다
      await writeNow(v, path, f);
      saveWorked(path, f);
      return true;
    }).catch((e) => { if (vault === v && files.get(path) === f) saveFailed(path, e); return false; })
      .finally(() => { writing--; renderStatus(); });
  }
  async function writeNow(v, path, f) {
    for (let k = 0; k < 6; k++) {
      const text = f.content;
      if (f.disk === text) return;
      const r = (await v.write(path, text, f.disk === undefined ? null : { sig: f.sig, text: f.disk })) || {};
      if (r.changed) { await takeIn(path, f, r.changed); continue; }
      if (!r.stale) { f.disk = text; f.sig = r.sig; f.at = path; f.saves = (f.saves || 0) + 1; stamp(f); }
      return;
    }
    throw new Error('다른 프로그램이 이 노트를 계속 고치고 있습니다');
  }
  const RETRY_MS = [1000, 2000, 5000, 10000, 30000, 60000];
  function saveFailed(path, e) {
    const u = unsaved.get(path) || { n: 0 }, first = !unsaved.size;
    u.n++; u.why = errText(e);
    unsaved.set(path, u);
    if (!pending.has(path)) pending.set(path, setTimeout(() => flush(path), RETRY_MS[Math.min(u.n, RETRY_MS.length) - 1]));
    if (first) tellUnsaved();
  }
  function tellUnsaved() {
    const [path, u] = unsaved.entries().next().value, n = unsaved.size;
    notice('“' + baseName(path) + '” ' + (n > 1 ? '등 노트 ' + n + '개를' : '노트를') + ' 저장하지 못했습니다: ' + u.why + '. 쓴 글은 앱에 그대로 있고 계속 다시 시도합니다.', 12000, { label: '지금 다시', run: saveNow });
  }
  function saveWorked(path, f) {
    noteHistory.afterSave(path, f.disk);
    syncSoon();
    if (jotted) jot();
    if (unsaved.delete(path) && !unsaved.size) notice('저장하지 못했던 글을 모두 저장했습니다.', 3000);
  }
  // 남은 글을 모두 쓴다. 다 썼으면 true
  async function flushAll() {
    for (let k = 0; k < 6; k++) {
      await sealAll();
      const left = Array.from(files).filter(([p, f]) => isDirty(p, f));
      if (!left.length) return true;
      if ((await Promise.all(left.map(([p]) => flush(p)))).includes(false)) return false;
    }
    return !Array.from(files).some(([p, f]) => isDirty(p, f));
  }
  /* 창을 닫거나 새로고침할 때, 휴대폰이 뒤로 간 앱을 끌 때는 저장(비동기)이 끝나기를 기다려 주지 않는다. 그 자리에서 쓸 수 있는
   * localStorage 에 쓸 것을 적어 두고, 저장이 끝나면 지운다. 다음에 그 보관함을 열 때 남아 있으면 이어서 저장한다 (takeJots)
   *   잠금 노트는 암호문만 적는다. 탭마다 따로 적고, 살아 있는 탭은 Web Locks 로 제 것임을 알린다 – 그 글은 그 탭이 저장하므로 가져가지 않는다
   *   (새로고침한 탭이 다른 탭의 기록까지 가져가 합치고, 그 탭도 제 글을 합쳐 같은 줄이 두 번 들어갔다). 저장하지 못하고 닫히면 그때 이어받는데,
   *   새로고침이면 그 탭 스스로(JOT_BEFORE) 먼저 – 다른 탭은 가려져 있어 늦게 움직일 수 있다 */
  const JOT = 'fluorite.unsaved:', JOT_KEY = JOT + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const jotWaits = new Set();
  let locks = (!native && navigator.locks) || null, JOT_BEFORE = null, jotted = false, disownJot = () => {};
  try { JOT_BEFORE = sessionStorage.getItem('fluorite.jot'); sessionStorage.setItem('fluorite.jot', JOT_KEY); } catch (e) { /* 쓸 수 없는 환경 */ }
  function ownJot() { if (locks) locks.request(JOT_KEY, () => new Promise((res) => { disownJot = res; })).catch(() => { locks = null; }); }        // 쓸 수 없는 환경이면 기록만
  ownJot();
  function jot() {
    if (vault.kind === 'none' || vault.writeSync) return;
    const list = Array.from(files).filter(([, f]) => f.content !== f.disk).map(([p, f]) => [p, f.content, f.disk, f.at]);
    if (list.length) jotted = store.set(JOT_KEY, { vault: vaultKey(vault), notes: list });
    else if (jotted) { jotted = false; try { localStorage.removeItem(JOT_KEY); } catch (e) { /* 그대로 */ } }
  }
  async function takeJots() {
    let keys = [];
    try { keys = Object.keys(localStorage).filter((k) => k.startsWith(JOT) && k !== JOT_KEY); } catch (e) { return; }
    for (const key of keys) {
      try {
        if (!locks) await takeJot(key);
        else if (!(await locks.request(key, { ifAvailable: true }, async (got) => { if (got) await takeJot(key); return !!got; }))) watchJot(key);
      } catch (e) { console.warn('저장하지 못하고 닫힌 창의 글을 이어받지 못함 – 다음에 다시', e); }
    }
  }
  // 아직 살아 있는 탭의 기록 – 그 탭이 닫히기를 기다린다 (Web Locks 는 탭이 닫히거나 죽으면 풀린다)
  function watchJot(key) {
    if (!locks || key === JOT_KEY || jotWaits.has(key)) return;
    jotWaits.add(key);
    const own = key === JOT_BEFORE, take = () => oneByOne(() => takeJot(key));
    locks.request(key, own ? take : () => {}).then(async () => {
      if (!own) { await new Promise((res) => setTimeout(res, 2000)); await rescan(); }
      jotWaits.delete(key);
      if (!own) await oneByOne(takeJots);
    }).catch((e) => { jotWaits.delete(key); console.warn('저장하지 못하고 닫힌 창의 글을 이어받지 못함 – 다음에 다시', e); });
  }
  async function takeJot(key) {
    const j = store.get(key, null);
    if (!j || j.vault !== vaultKey(vault)) return;
    for (const [path, text, was, at] of j.notes) {
      const base = was == null ? undefined : was;
      let p = path;
      if (!files.has(p) && at && files.has(at) && files.get(at).disk === base) await renameInner(at, p, { updateLinks: false });        // 이름을 바꾸던 중이었다
      if (!files.has(p) && base && base.trim()) { const there = Array.from(files).filter(([q, g]) => g.disk === base && baseName(q) === baseName(path)); if (there.length === 1) p = there[0][0]; }        // 그사이 다른 탭이 다른 폴더로 옮겼다
      const f = files.get(p);
      if (f && f.content === text) continue;                  // 그때 저장을 마쳤다
      if (!f) { if (text.trim()) await createFile(p, text); continue; }
      if (isDirty(p, f)) {                                    // 이 탭에서도 고치는 중이다 – 지금 글에 더한다 (아직 저장하지 않은 글을 저장된 것으로 여기면 그 글이 사라진다)
        const plain = ![base, f.content, text].some((t) => t && window.FluoriteLock && FluoriteLock.isLocked(t));
        const m = plain && base !== undefined ? FluoriteText.merge3(base, f.content, text) : null;
        if (m && m.clean) setContent(p, m.text, { external: true }); else await keepOther(p, text);
        continue;
      }
      const now = { text: f.content, sig: f.sig };
      f.disk = base;
      putText(p, f, text);
      await takeIn(p, f, now);                                // 그사이 다른 탭 · 다른 프로그램이 고쳤으면 합치거나 두 판을 남긴다
      scheduleSave(p, 50);
    }
    jot();
    try { localStorage.removeItem(key); } catch (e) { /* 다음에 */ }
  }
  // 명령 “지금 저장” – 정말로 저장했을 때만 그렇게 말한다
  async function saveNow() {
    const ok = await flushAll();
    if (ok) notice('저장했습니다.'); else if (unsaved.size) tellUnsaved();
    return ok;
  }

  // 앱 안팎에서 바뀐 글을 노트에 넣는다. 편집기는 바뀐 곳만 바꿔 커서를 지킨다 (external: 바깥에서 온 글 – 되돌리기 기록에는 넣지 않는다)
  function putText(path, f, text, external = true) {
    f.content = text; f.mtime = Date.now(); stamp(f);
    const u = unlocked.get(path);
    if (!u) { editor.replaceText(path, text, external); if (sideEditor) sideEditor.replaceText(path, text, external); return; }
    // 열어 둔 잠금 노트 – 같은 열쇠로 풀리면 그대로 이어서 보이고(다른 기기에서 고친 것), 아니면 다시 잠근다
    const mine = () => unlocked.get(path) === u;
    FluoriteLock.reopen(text, u.ctx).then((plain) => {
      if (!mine()) return;
      if (f.content !== text || u.dirty || u.job) { keepOther(path, text); return; }        // 푸는 사이에 또 썼다
      u.plain = plain;
      editor.replaceText(path, plain, external); if (sideEditor) sideEditor.replaceText(path, plain, external);
      refreshSoon();
    }, () => {
      if (!mine()) return;
      unlocked.delete(path); editor.forget(path); if (sideEditor) sideEditor.forget(path);
      if (path === current) activateTab(activeTab);
    });
  }
  let refreshT = 0;
  function refreshSoon() { clearTimeout(refreshT); refreshT = setTimeout(() => { rebuildIndex(); renderAll(); }, 30); }
  // 보관함의 노트가 앱이 아는 판과 다르다 – theirs { text, sig } 를 앱의 글과 합친다
  async function takeIn(path, f, { text, sig }) {
    const base = f.disk, ours = f.content, dirty = isDirty(path, f);
    f.disk = text; f.sig = sig; f.at = path;
    if (text === base || text === ours) return;
    if (!dirty || (base === undefined && !ours.trim())) {          // 앱에서는 고치지 않았다 (막 만든 빈 노트도) – 바깥 글을 따른다
      noteHistory.add(path, ours, true);
      putText(path, f, text); refreshSoon();
      return;
    }
    if (!text.trim()) return;                                       // 바깥에서 비우기만 했다 – 앱에서 고친 글을 남긴다
    const plain = ![base, ours, text].some((t) => t && window.FluoriteLock && FluoriteLock.isLocked(t));
    const m = plain && base !== undefined ? FluoriteText.merge3(base, ours, text) : null;
    if (m && m.clean) {
      noteHistory.add(path, ours, true);
      putText(path, f, m.text); refreshSoon();
      notice('“' + baseName(path) + '”: 다른 곳에서 고친 글과 합쳤습니다.', 3500);
      return;
    }
    await keepOther(path, text);
  }
  // 합칠 수 없는 글은 “(충돌 날짜)” 사본으로 – 이미 같은 사본이 있으면 또 만들지 않는다
  //   (그 사본이 정말 그대로인지는 보관함에서 본다 – 다른 탭이 방금 그 사본을 고쳤으면 이 글은 아무 데도 남지 않는다)
  async function keepOther(path, text) {
    const stem = FluoriteSync.conflictStem(path) + ' (충돌 ';
    let copy = null;
    for (const [p, g] of Array.from(files)) {
      if (!p.startsWith(stem) || g.content !== text || g.disk !== text || g.at !== p) continue;
      const now = vault.newer ? await vault.newer(p, { sig: g.sig, text }).catch(() => '') : null;
      if (now == null || now === text) { copy = p; break; }
    }
    if (!copy) { copy = FluoriteSync.conflictName(path, hasPathCI); await createFile(copy, text); }
    notice('“' + baseName(path) + '” 노트를 다른 곳에서도 고쳐서 두 판을 모두 남겼습니다. 다른 곳의 글: “' + baseName(copy) + '”', 9000, { label: '열기', run: () => open(copy) });
    return copy;
  }

  async function createFile(path, content = '', { batch = false } = {}) {
    const f = { content, mtime: Date.now(), disk: undefined };
    stamp(f);
    files.set(path, f);
    goneAt.delete(path);
    if (!batch) rebuildIndex();          // 한꺼번에 많이 만들 때(가져오기)는 끝에 한 번만
    await flush(path);
    if (!batch) renderTree();
    return path;
  }

  // 노트 내용이 앱 안에서 바뀌었을 때 (링크 고치기, 체크박스 등)
  function setContent(path, text, { external = false } = {}) {
    const f = files.get(path);
    if (!f || f.content === text) return;
    if (external) noteHistory.add(path, f.content, true); else noteHistory.beforeEdit(path, f.content);
    putText(path, f, text, external);
    scheduleSave(path, 50);
  }

  // 화면 쪽의 이름 바꾸기 – 노트 목록 · 탭 · 최근 · 북마크 · 편집기 · 기록이 새 경로를 따라간다 (보관함의 파일은 부르는 쪽이)
  function movePath(from, to) {
    const f = files.get(from), waiting = pending.has(from);
    clearTimeout(pending.get(from)); pending.delete(from);
    if (unsaved.has(from)) { unsaved.set(to, unsaved.get(from)); unsaved.delete(from); }
    files.delete(from);
    files.set(to, f);
    goneAt.set(from, stamp(f)); goneAt.delete(to);
    moveTreeStyle(from, to, false);
    settings.recentFiles = settings.recentFiles.map((p) => (p === from ? to : p));
    tabs.forEach((tb) => {
      if (tb.path === from) tb.path = to;
      tb.history.stack = tb.history.stack.map((p) => (p === from ? to : p));
    });
    if (scrollMemo.has(from)) { scrollMemo.set(to, scrollMemo.get(from)); scrollMemo.delete(from); }
    studyLog.rename(from, to);
    if (bmList().some((x) => x.path === from)) setBookmarks(bmList().map((x) => (x.path === from ? Object.assign({}, x, { path: to }) : x)));
    if (current === from) {
      current = to;
      if (document.activeElement !== el.title) el.title.value = baseName(to);
      el.titleRead.textContent = baseName(to);
    }
    editor.rename(from, to);
    if (unlocked.has(from)) { unlocked.set(to, unlocked.get(from)); unlocked.get(to).path = to; unlocked.delete(from); }
    if (lockEl && lockEl.dataset.path === from) { lockEl.dataset.path = to; lockEl.querySelector('.lock-name').textContent = baseName(to); }        // 떠 있는 잠금 화면도 새 이름의 노트를 연다
    if (sideEditor) sideEditor.rename(from, to);
    if (sideState && sideState.path === from) { sideState.path = to; saveSide(); }
    noteHistory.rename(from, to);
    if (waiting) scheduleSave(to, 50);
    if (jotted) jot();
  }
  function renamePath(from, to, opts) { return from === to ? Promise.resolve(to) : oneByOne(() => renameInner(from, to, opts)); }
  //   batch: 한꺼번에 여럿(동기화) – 색인과 화면은 부르는 쪽이 끝에 한 번, 실패는 알림 대신 오류로
  async function renameInner(from, to, { updateLinks = true, batch = false } = {}) {
    const f = files.get(from);
    if (!f) return null;
    // Windows · macOS 는 대소문자만 다른 이름을 같은 파일로 본다 (Note.md 가 있으면 note.md 로 바꿀 수 없다)
    if (files.has(to) || hasPathCI(to, from)) { if (!batch) notice('같은 이름의 노트가 이미 있습니다.'); return null; }
    const v = vault;
    movePath(from, to);
    keepFolder(folderOf(from));          // 노트만 옮기면 원래 폴더는 그대로 남는다
    if (!batch) rebuildIndex();
    let why = null;
    await lane(v, [f.at, from, to], async () => {
      if (f.at === undefined) return;      // 아직 쓴 적 없는 노트 – 새 자리에 쓰기만 하면 된다
      try {
        const r = await v.rename(f.at, to);
        if (r === false) throw new Error('ENOENT');
        f.at = to; if (r && r.sig !== undefined) f.sig = r.sig;
      } catch (e) {
        if (isGone(e)) { f.at = undefined; f.disk = undefined; } else why = e;       // 바깥에서 지운 노트 – 새 이름으로 다시 쓴다
      }
      goneAt.set(from, stamp(f));
    });
    if (why) {
      // 옮기지 못했다 – 화면도 원래 이름으로 (링크는 아직 고치지 않았다)
      if (files.has(from)) { f.at = undefined; f.disk = undefined; scheduleSave(to, 50); }      // 그사이 그 이름의 노트를 새로 만들었다 – 새 자리에 따로 쓴다
      else { movePath(to, from); rebuildIndex(); if (f.content !== f.disk) scheduleSave(from, 50); }
      saveTabs(); renderAll();
      if (batch) throw why;
      notice('이름을 바꾸지 못했습니다: ' + errText(why), 6000);
      return null;
    }
    syncSoon();
    if (f.content !== f.disk) scheduleSave(to, 50);
    const count = updateLinks ? relink(from, to) : 0;
    if (count) notice(`링크 ${count}개를 새 이름으로 바꿨습니다.`);
    saveTabs();
    return to;
  }
  // 옮긴 노트를 가리키던 다른 노트의 [[링크]]와 [글](노트.md) 링크를 고친다 → 고친 수
  function relink(from, to, folderMap = null) {
    let count = 0;
    const oldN = normName(baseName(from));
    const oldFull = normName(from);
    const newName = baseName(to);
    const nameChanged = baseName(from) !== baseName(to);
    const toNoExt = to.replace(/\.md$/i, '');
    for (const p of Array.from(files.keys())) {
      const text = noteText(p);              // 열어 둔 잠금 노트 안의 링크도
      // 바뀔 수 없는 노트는 건너뛴다 – 폴더째 옮기면 노트마다 보관함 전체를 글자 단위로 훑어 노트가 수천 개면 몇 초씩 걸렸다
      //   [글](…) 링크가 없고, [[…]] 도 없거나 (이름은 그대로이고 [[폴더/노트]] 꼴도 없으면) 이 노트의 링크는 바뀌지 않는다
      if (p !== to && !text.includes('](') && !(text.includes('[[') && (nameChanged || /\[\[[^\]\n]*\//.test(text)))) continue;
      // 코드 블록 · `코드` 안의 링크는 글자 그대로 둔다
      const next = outsideCode(text, (part) => {
        const t = rewriteMdLinks(part, p === to ? folderOf(from) : folderOf(p), p === to ? folderOf(to) : folderOf(p), from, to, () => count++, folderMap);
        return t.replace(/(!?)\[\[([^\[\]\n]+?)\]\]/g, (m, bang, inner) => {
          const bar = inner.indexOf('|');
          const target = bar < 0 ? inner : inner.slice(0, bar);
          const hash = target.indexOf('#');
          const note = hash < 0 ? target : target.slice(0, hash);
          if (!note) return m;
          let nu;
          if (note.includes('/')) {                     // [[폴더/노트]] – 폴더를 적은 링크는 새 경로로 (옮겨도 고친다)
            if (normName(note) !== oldFull) return m;
            nu = toNoExt + (/\.md$/i.test(note.trim()) ? '.md' : '');
          } else {
            if (!nameChanged || normName(note) !== oldN) return m;
            nu = newName;
          }
          count++;
          return bang + '[[' + nu + (hash < 0 ? '' : target.slice(hash)) + (bar < 0 ? '' : inner.slice(bar)) + ']]';
        });
      });
      if (next !== text) setNoteText(p, next);
    }
    return count;
  }

  // 글을 코드(``` 블록 · ~~~ 블록 · `코드`)와 나머지로 나눠, 나머지에만 fn 을 적용한다
  function outsideCode(text, fn) {
    const lines = text.split('\n');
    const out = [];
    let buf = [], fence = null;
    const flush = () => { if (buf.length) { out.push(inlineOutside(buf.join('\n'), fn)); buf = []; } };
    for (const line of lines) {
      const f = /^\s{0,3}(?:>\s*)*(`{3,}|~{3,})/.exec(line);
      if (fence) { out.push(line); if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.slice(f.index + f[0].length).trim()) fence = null; continue; }
      if (f) { flush(); fence = f[1]; out.push(line); continue; }
      buf.push(line);
    }
    flush();
    return out.join('\n');
  }
  function inlineOutside(text, fn) {
    let res = '', i = 0, plain = '';
    while (i < text.length) {
      if (text[i] === '\\') { plain += text.slice(i, i + 2); i += 2; continue; }
      if (text[i] === '`') {
        let n = 1; while (text[i + n] === '`') n++;
        const tick = '`'.repeat(n);
        let j = text.indexOf(tick, i + n);
        while (j >= 0 && text[j + n] === '`') { let e = j; while (text[e] === '`') e++; j = text.indexOf(tick, e); }
        if (j >= 0) { res += fn(plain) + text.slice(i, j + n); plain = ''; i = j + n; continue; }
        plain += tick; i += n; continue;
      }
      plain += text[i++];
    }
    return res + fn(plain);
  }

  /* [글](경로.md) 링크 – 상대 경로를 계산해 고친다 */
  function resolveRel(dir, url) {
    const parts = url.startsWith('/') ? [] : (dir ? dir.split('/') : []);
    for (const seg of url.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg && seg !== '.') parts.push(seg);
    }
    return parts.join('/');
  }
  function relPath(fromDir, toPath) {
    const a = fromDir ? fromDir.split('/') : [];
    const b = toPath.split('/');
    while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
    return '../'.repeat(a.length) + b.join('/');
  }
  // text 안의 마크다운 링크 중 oldPath 를 가리키는 것을 newPath 로. oldDir/newDir: 링크를 가진 노트의 옛/새 폴더
  //  folderMap { from, to }: 폴더째 옮길 때 – 그 폴더 안을 가리키는 링크는 함께 옮겨진 자리로
  function rewriteMdLinks(text, oldDir, newDir, oldPath, newPath, onHit, folderMap) {
    if (!/\]\(/.test(text)) return text;
    return text.replace(/(\]\()(?:(<)([^<>\n]+?)(>)|()([^)\s>]+?)())((?:\s+"[^"]*")?\))/g, (m, open, lt1, url1, gt1, lt2, url2, gt2, tail) => {
      const lt = lt1 || lt2 || '', url = url1 || url2, gt = gt1 || gt2 || '';
      if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#')) return m;
      const hashAt = url.indexOf('#');
      const pathPart = hashAt < 0 ? url : url.slice(0, hashAt);
      const frag = hashAt < 0 ? '' : url.slice(hashAt);
      let dec;
      try { dec = decodeURI(pathPart); } catch (e) { return m; }
      const target = resolveRel(oldDir, dec);
      let dest = null;
      const moved = folderMap && target.startsWith(folderMap.from + '/') ? folderMap.to + target.slice(folderMap.from.length) : target;
      if (target === oldPath) dest = newPath;
      else if (oldDir !== newDir && !dec.startsWith('/')) dest = moved;       // 노트 자신이 옮겨졌으면 상대 경로를 다시 계산
      else if (moved !== target) dest = moved;
      if (dest == null) return m;
      let nu = dec.startsWith('/') ? '/' + dest : relPath(newDir, dest);
      if (nu === dec) return m;
      // 원래 링크가 한글까지 %인코딩했으면 똑같이, 아니면 공백·괄호만 (Obsidian 과 같은 방식)
      if (/%[89a-f][0-9a-f]/i.test(pathPart)) nu = encodeURI(nu);
      else if (!lt) nu = nu.replace(/[ ()]/g, (c) => ({ ' ': '%20', '(': '%28', ')': '%29' })[c]);
      onHit();
      return open + lt + nu + frag + gt + tail;
    });
  }

  // 화면 쪽의 지우기 – 탭 · 최근 · 북마크 · 편집기에서 뺀다 (보관함의 파일은 부르는 쪽이)
  function dropPath(path) {
    clearTimeout(pending.get(path)); pending.delete(path);
    unsaved.delete(path);
    files.delete(path);
    goneAt.set(path, ++editSeq);
    moveTreeStyle(path, null, false);
    editor.forget(path); unlocked.delete(path); scrollMemo.delete(path); if (sideEditor) sideEditor.forget(path);
    if (sideState && sideState.path === path) setTimeout(closeSide, 0);
    settings.recentFiles = settings.recentFiles.filter((p) => p !== path);
    if (bmList().some((x) => x.path === path)) setBookmarks(bmList().filter((x) => x.path !== path));
    tabs.forEach((tb) => {
      const h = tb.history;
      h.stack = h.stack.filter((p) => p !== path);
      h.i = Math.min(h.i, h.stack.length - 1);
      if (tb.path === path) tb.path = h.stack[h.i] || null;
    });
    if (jotted) jot();
  }
  function deletePath(path, opts) { return oneByOne(() => deleteInner(path, opts)); }
  async function deleteInner(path, { quiet = false, batch = false } = {}) {
    const f = files.get(path), v = vault;
    if (!f) return false;
    if (unlocked.has(path)) await seal(unlocked.get(path));      // 잠금 노트: 방금 고친 것까지 암호문으로 휴지통에
    const text = f.content;
    let kept = null;
    try { kept = await trash.put(path, text); } catch (e) { /* 휴지통을 못 쓰는 환경 – 지우기는 그대로 */ }
    const shown = path === current;
    dropPath(path);
    keepFolder(folderOf(path));
    if (!batch) rebuildIndex();
    if (!batch || shown) activateTab(activeTab);
    try {
      await lane(v, [path, f.at], async () => {
        if (f.at !== undefined) {
          // 다른 탭 · 다른 프로그램이 방금 고친 글이면 그 글도 휴지통에 – 앱이 아는 글만 남기고 지우면 사라진다 (Windows 앱은 파일이 그대로 Windows 휴지통으로 간다)
          const other = v.newer ? await v.newer(f.at, { sig: f.sig, text: f.disk }).catch(() => null) : null;
          if (other && other !== text) await trash.put(path, other).catch(() => { /* 휴지통을 못 쓰는 환경 */ });
          await v.remove(f.at);
        }
        goneAt.set(path, ++editSeq);
      });
    } catch (e) {
      // 지우지 못했다 – 목록에서만 사라지면 다음에 켤 때 되살아난 것처럼 보인다
      if (!files.has(path)) { f.content = text; stamp(f); files.set(path, f); goneAt.delete(path); rebuildIndex(); renderAll(); }
      if (kept != null) trash.remove(kept).catch(() => { /* 30일 뒤 비워진다 */ });
      if (batch) throw e;
      notice('“' + baseName(path) + '” 노트를 지우지 못했습니다: ' + errText(e), 6000);
      return false;
    }
    syncSoon();
    if (kept != null && !quiet) {
      notice('“' + baseName(path) + '” 노트를 휴지통으로 옮겼습니다.', 6000, {
        label: '되살리기',
        run: async () => { const r = (await trash.list()).find((x) => x.id === kept); if (r) trash.restore(r); }
      });
    }
    return true;
  }

  /* ------------------------------------------------------------------
   * 휴지통 · 노트 기록 – 이 기기 앱의 저장소(IndexedDB)에 보관함마다 따로 둔다
   *   휴지통: 지운 노트를 30일 동안 보관하고 되살린다
   *   노트 기록: 고치기 전 내용과 몇 분마다의 내용을 남겨 이전 판을 보고 되돌린다
   * ------------------------------------------------------------------ */
  const TRASH_DAYS = 30, HISTORY_KEEP = 100, DAY = 86400000;
  const side = openDb('fluorite-side', (d) => {
    const tr = d.createObjectStore('trash', { keyPath: 'id', autoIncrement: true });
    tr.createIndex('vault', 'vault');
    const hi = d.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
    hi.createIndex('note', ['vault', 'path']);
    hi.createIndex('vault', 'vault');
  });
  side.byIndex = (store, index, key) => side.run(store, 'readonly', (os) => side.req(os.index(index).getAll(key)));
  const sideKey = () => vaultKey(vault);

  const trash = {
    // → 휴지통에서의 번호 (빈 노트는 남기지 않으므로 null)
    async put(path, content) {
      if (!content || !content.trim()) return null;
      return (await this.putAll([[path, content]]))[0];
    },
    // 한꺼번에 여럿. group: 폴더째 지운 노트들 – 휴지통에서 한 번에 되살린다 (이름만 적어 둔 빈 노트도 남긴다)
    putAll(list, group) {
      const vaultId = sideKey(), deletedAt = Date.now();
      return side.run('trash', 'readwrite', (os) => Promise.all(list.map(([path, content]) => side.req(os.add(Object.assign({ vault: vaultId, path, content: content || '', deletedAt }, group ? { group } : {}))))));
    },
    async list() {
      const all = await side.byIndex('trash', 'vault', sideKey());
      return all.sort((a, b) => b.deletedAt - a.deletedAt);
    },
    remove(id) { return side.run('trash', 'readwrite', (os) => { os.delete(id); }); },
    async purge() {   // 30일이 지난 것 비우기 (켤 때 한 번)
      const old = Date.now() - TRASH_DAYS * DAY;
      const all = await side.byIndex('trash', 'vault', sideKey());
      const gone = all.filter((r) => r.deletedAt < old);
      if (gone.length) await side.run('trash', 'readwrite', (os) => { gone.forEach((r) => os.delete(r.id)); });
    },
    async restore(rec) {
      let target = rec.path;
      if (hasPathCI(target)) target = uniquePath(folderOf(rec.path), baseName(rec.path) + ' (되살림)');
      expandTo(target);
      await createFile(target, rec.content);
      const saved = !isDirty(target, files.get(target) || {});
      if (saved) await this.remove(rec.id);          // 아직 쓰지 못했으면 휴지통에도 그대로 둔다
      rebuildIndex(); renderAll();
      open(target);
      if (saved) notice('되살렸습니다: ' + baseName(target));
      return target;
    },
    // 폴더째 지운 노트들을 한 번에 – 노트마다 화면을 다시 그리지 않고 끝에 한 번
    async restoreMany(recs) {
      let renamed = 0, first = null;
      const done = [];
      for (const rec of recs) {
        let target = rec.path;
        if (hasPathCI(target)) { target = uniquePath(folderOf(rec.path), baseName(rec.path) + ' (되살림)'); renamed++; }
        await createFile(target, rec.content, { batch: true });
        if (!isDirty(target, files.get(target) || {})) done.push(rec.id);
        first = first || target;
      }
      await side.run('trash', 'readwrite', (os) => { done.forEach((id) => os.delete(id)); });
      if (first) expandTo(first);
      rebuildIndex(); renderAll();
      if (done.length === recs.length) notice('노트 ' + recs.length + '개를 되살렸습니다.' + (renamed ? ' 같은 이름이 있던 ' + renamed + '개는 “(되살림)”을 붙였습니다.' : ''), 5000);
    }
  };

  const noteHistory = {
    touched: new Set(),            // 이번에 켠 뒤 고치기 시작한 노트 – 고치기 전 내용을 한 번 남긴다
    last: new Map(),               // 경로 → { t, hash } 마지막으로 남긴 판
    reset() { this.touched = new Set(); this.last = new Map(); },       // 보관함을 바꿀 때
    intervalMs() { return Math.max(1, +settings.historyMinutes || 5) * 60000; },
    on() { return settings.history !== false; },
    async lastOf(key, last, path) {
      if (last.has(path)) return last.get(path);
      const recs = await side.byIndex('history', 'note', [key, path]);
      const top = recs.sort((a, b) => b.t - a.t)[0];
      const v = top ? { t: top.t, hash: FluoriteText.hash(top.content) } : { t: 0, hash: '' };
      last.set(path, v);
      return v;
    },
    async add(path, content, force) {
      if (!this.on() || content == null) return;
      const key = sideKey(), last = this.last;      // 기다리는 동안 보관함을 바꿔도 이 보관함의 기록으로
      // 잠금 노트의 평문은 남기지 않는다 (잠그는 도중에 온 것도)
      const leaks = () => key === sideKey() && (unlocked.has(path) || isLockedNote(path)) && !FluoriteLock.isLocked(content);
      try {
        const prev = await this.lastOf(key, last, path);
        const hash = FluoriteText.hash(content);
        if (prev.hash === hash || leaks()) return;
        if (!force && Date.now() - prev.t < this.intervalMs()) return;
        const t = Date.now();
        last.set(path, { t, hash });
        await side.run('history', 'readwrite', (os) => { if (!leaks()) os.add({ vault: key, path, t, content }); });
        this.trim(key, path);
      } catch (e) { /* 기록은 덤 – 실패해도 글쓰기는 그대로 */ }
    },
    // 고치기 직전: 이번에 처음 고치는 노트면 그 전 내용을 남긴다
    beforeEdit(path, oldContent) {
      if (this.touched.has(path)) return;
      this.touched.add(path);
      this.add(path, oldContent, true);
    },
    afterSave(path, content) { if (this.touched.has(path)) this.add(path, content, false); },
    async list(path, key = sideKey()) {
      const recs = await side.byIndex('history', 'note', [key, path]);
      return recs.sort((a, b) => b.t - a.t);
    },
    async trim(key, path) {
      const extra = (await this.list(path, key)).slice(HISTORY_KEEP);
      if (extra.length) await side.run('history', 'readwrite', (os) => { extra.forEach((r) => os.delete(r.id)); });
    },
    async purge(path) {
      const last = this.last, touched = this.touched;
      try {
        const recs = await side.byIndex('history', 'note', [sideKey(), path]);
        if (recs.length) await side.run('history', 'readwrite', (os) => { recs.forEach((r) => os.delete(r.id)); });
        last.delete(path); touched.delete(path);
      } catch (e) { /* 그대로 */ }
    },
    async rename(from, to) {
      const key = sideKey();
      if (this.last.has(from)) { this.last.set(to, this.last.get(from)); this.last.delete(from); }
      if (this.touched.delete(from)) this.touched.add(to);
      try {
        const recs = await side.byIndex('history', 'note', [key, from]);
        if (recs.length) await side.run('history', 'readwrite', (os) => { recs.forEach((r) => { r.path = to; os.put(r); }); });
      } catch (e) { /* 그대로 */ }
    }
  };

  // 줄 단위 차이 (앞뒤 같은 줄을 빼고 가운데만 LCS)
  function lineDiff(a, b) {
    const A = a.split('\n'), B = b.split('\n');
    let s0 = 0;
    while (s0 < A.length && s0 < B.length && A[s0] === B[s0]) s0++;
    let e0 = 0;
    while (e0 < A.length - s0 && e0 < B.length - s0 && A[A.length - 1 - e0] === B[B.length - 1 - e0]) e0++;
    const a1 = A.slice(s0, A.length - e0), b1 = B.slice(s0, B.length - e0);
    const out = A.slice(0, s0).map((t) => [' ', t]);
    if (a1.length * b1.length > 4e6) {        // 너무 크면 통째로 바뀐 것으로
      a1.forEach((t) => out.push(['-', t])); b1.forEach((t) => out.push(['+', t]));
    } else {
      const n = a1.length, m = b1.length, L = [];
      for (let i = 0; i <= n; i++) L.push(new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a1[i] === b1[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (a1[i] === b1[j]) { out.push([' ', a1[i]]); i++; j++; }
        else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', a1[i++]]);
        else out.push(['+', b1[j++]]);
      }
      while (i < n) out.push(['-', a1[i++]]);
      while (j < m) out.push(['+', b1[j++]]);
    }
    A.slice(A.length - e0).forEach((t) => out.push([' ', t]));
    return out;
  }
  function whenLabel(t) {
    const d = new Date(t), now = new Date(), z = (n) => String(n).padStart(2, '0');
    const hm = z(d.getHours()) + ':' + z(d.getMinutes());
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
    if (days === 0) return '오늘 ' + hm;
    if (days === 1) return '어제 ' + hm;
    return (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '년 ') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm;
  }

  /* 휴지통 창 (명령 팔레트 모양) */
  async function openTrash() {
    let list;
    try { await trash.purge(); list = await trash.list(); } catch (e) { notice('휴지통을 열지 못했습니다: ' + errText(e), 5000); return; }
    modal.open({
      placeholder: '휴지통에서 찾기…',
      emptyText: '휴지통이 비었습니다. 지운 노트는 ' + TRASH_DAYS + '일 동안 여기에 남습니다.',
      help: [['↑ ↓', '이동'], ['↵', '고르기'], ['esc', '닫기']],
      items: (q) => {
        // 폴더째 지운 노트는 한 줄로 묶어 보인다 (노트 수백 개가 목록을 덮지 않게). 찾는 말이 있으면 폴더 이름이 맞는 묶음과, 이름이 맞는 노트를 낱개로
        const groups = new Map();
        for (const r of list) if (r.group) { const g = groups.get(r.group) || []; g.push(r); groups.set(r.group, g); }
        const grouped = [...groups.values()].filter((g) => g.length > 1 && (!q.trim() || fuzzy(q, g[0].group.split('\u0000')[0])));
        const inGroup = new Set(q.trim() ? [] : grouped.flat());
        const groupRows = grouped.map((g) => {
          const folder = g[0].group.split('\u0000')[0];
          const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - g[0].deletedAt) / DAY));
          return { html: esc('“' + folder + '” 폴더 – 노트 ' + g.length + '개 모두 되살리기'), icon: 'folder', note: esc(whenLabel(g[0].deletedAt) + ' 삭제 · ' + left + '일 뒤 비움'),
            run: () => trash.restoreMany(g).catch((e) => notice('되살리지 못했습니다: ' + errText(e), 5000)) };
        });
        const rows = groupRows.concat(list.filter((r) => !inGroup.has(r)).map((r) => ({ r, m: q.trim() ? fuzzy(q, baseName(r.path)) : { idx: [] } })).filter((x) => x.m).map(({ r, m }) => {
          const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - r.deletedAt) / DAY));
          return {
            html: markHits(baseName(r.path), m.idx), icon: 'file',
            note: esc((folderOf(r.path) ? folderOf(r.path) + ' · ' : '') + whenLabel(r.deletedAt) + ' 삭제 · ' + left + '일 뒤 비움'),
            run: () => setTimeout(() => trashActions(r), 0)
          };
        }));
        if (!q.trim() && list.length) rows.push({ html: '휴지통 비우기 (' + list.length + '개)', icon: 'trash', run: () => setTimeout(emptyTrash, 0) });
        return rows;
      }
    });
  }
  function trashActions(r) {
    modal.open({
      value: '“' + baseName(r.path) + '” – ' + (FluoriteLock.isLocked(r.content) ? '잠긴 노트' : r.content.trim() ? r.content.replace(/\s+/g, ' ').trim().slice(0, 80) : '빈 노트'),
      readOnly: true,
      items: () => [
        { html: '되살리기', icon: 'restore', run: () => trash.restore(r).catch((e) => notice('되살리지 못했습니다: ' + errText(e), 5000)) },
        { html: '내용을 새 노트로 열어 보기', icon: 'file', run: async () => { const p = uniquePath('', baseName(r.path) + ' (휴지통 사본)'); await createFile(p, r.content); open(p); } },
        { html: '영원히 지우기', icon: 'trash', run: () => trash.remove(r.id).then(() => notice('영원히 지웠습니다.')) },
        { html: '돌아가기', icon: 'arrow-left', run: () => setTimeout(openTrash, 0) }
      ],
      help: [['↑ ↓', '이동'], ['↵', '선택'], ['esc', '닫기']]
    });
  }
  function emptyTrash() {
    confirmAsk('휴지통의 노트를 모두 영원히 지울까요?', '모두 지우기', async () => {
      const list = await trash.list();
      await side.run('trash', 'readwrite', (os) => { list.forEach((r) => os.delete(r.id)); });
      notice('휴지통을 비웠습니다.');
    });
  }

  /* 노트 기록 창 */
  let historyBox = null;
  /* ------------------------------------------------------------------
   * 공부 기록 (잔디) – 날마다 글을 쓴 시간(분)과 글자 수를 이 기기에 모아 달력 무늬로 보인다
   *   fluorite.study = { [보관함]: { 'YYYY-MM-DD': { m: 분, c: 글자, n: { 경로: 글자 } } } }
   * ------------------------------------------------------------------ */
  const studyLog = (() => {
    const KEY = 'fluorite.study';
    let all = store.get(KEY, {}), dirty = false, lastMin = null, saveT = null;
    const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const days = () => all[vaultKey(vault)] || (all[vaultKey(vault)] = {});
    function save() { if (!dirty) return; dirty = false; store.set(KEY, all); }
    function record(path, before, after) {
      if (settings.studyLog === false) return;
      const now = new Date(), k = dayKey(now), d = days()[k] || (days()[k] = { m: 0, c: 0, n: {} });
      const delta = Math.max(1, Math.abs(after.length - before.length));
      d.c += delta;
      d.n[path] = (d.n[path] || 0) + delta;
      // 고친 분(分)마다 1분 – 한 번에 몇 분씩 띄엄띄엄 써도 실제로 쓴 분만 센다
      const minute = Math.floor(now.getTime() / 60000);
      if (minute !== lastMin) { d.m++; lastMin = minute; }
      dirty = true;
      clearTimeout(saveT); saveT = setTimeout(save, 4000);
    }
    function rename(from, to) {
      Object.values(days()).forEach((d) => { if (d.n && d.n[from] != null) { d.n[to] = (d.n[to] || 0) + d.n[from]; delete d.n[from]; dirty = true; } });
      save();
    }
    window.addEventListener('beforeunload', save);
    document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
    return { record, rename, days, dayKey, save, clear() { all[vaultKey(vault)] = {}; dirty = true; save(); } };
  })();
  let studyBox = null;
  function studyLevel(m) { return !m ? 0 : m < 10 ? 1 : m < 30 ? 2 : m < 60 ? 3 : 4; }
  function openStudyLog() {
    studyLog.save();
    if (!studyBox) {
      studyBox = document.createElement('div');
      studyBox.className = 'modal-backdrop study-backdrop';
      studyBox.hidden = true;
      studyBox.innerHTML = '<div class="study-modal" role="dialog" aria-modal="true" aria-labelledby="study-title">' +
        '<div class="history-head"><div class="history-title" id="study-title">공부 기록</div>' +
        '<button class="icon-btn study-close" title="닫기 (Esc)" aria-label="닫기">' + flIcon('x', 18) + '</button></div>' +
        '<div class="study-body"></div>' +
        '<div class="history-foot">노트를 고친 분(分)과 글자 수를 이 기기에만 남깁니다. 설정 → 휴지통 · 노트 기록에서 끌 수 있습니다.</div></div>';
      document.body.appendChild(studyBox);
      const close = () => { hideNode(studyBox); leaveLayer(studyBox); };
      studyBox.addEventListener('mousedown', (e) => { if (e.target === studyBox) close(); });
      studyBox.querySelector('.study-close').addEventListener('click', close);
      studyBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
      studyBox.addEventListener('click', (e) => {
        const cell = e.target.closest('[data-day]');
        if (cell) { renderStudy(cell.dataset.day); return; }
        const note = e.target.closest('[data-note]');
        if (note && files.has(note.dataset.note)) { close(); open(note.dataset.note); }
      });
    }
    renderStudy(studyLog.dayKey(new Date()));
    showNode(studyBox);
    // 좁은 화면에서는 잔디가 옆으로 넘친다 → 최근(오른쪽 끝)이 보이게. 숨긴 채로는 폭이 0 이라 보인 뒤에 민다
    const graph = studyBox.querySelector('.study-graph');
    graph.scrollLeft = graph.scrollWidth;
    enterLayer(studyBox, studyBox.querySelector('.study-close'));
  }
  function renderStudy(selected) {
    const old = studyBox.querySelector('.study-graph'), keep = old ? old.scrollLeft : null;   // 날짜를 눌러 다시 그릴 때 보던 자리 그대로
    const data = studyLog.days(), today = new Date(), key = studyLog.dayKey;
    today.setHours(0, 0, 0, 0);
    // 53주 전 일요일부터 오늘까지
    const start = new Date(today); start.setDate(start.getDate() - 52 * 7 - start.getDay());
    let cells = '', lastMonth = -1, col = 0, total = 0, active = 0;
    const heads = [];                     // [칸, 달]
    for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const k = key(d), v = data[k], m = v ? v.m : 0;
      if (d.getDay() === 0) {
        if (d.getMonth() !== lastMonth) { heads.push([col + 1, d.getMonth() + 1]); lastMonth = d.getMonth(); }
        col++;
      }
      if (m) { total += m; active++; }
      cells += '<button class="study-cell lv' + studyLevel(m) + (k === selected ? ' is-selected' : '') + '" style="grid-column:' + col + ';grid-row:' + (d.getDay() + 1) + '" data-day="' + k + '" title="' +
        escAttr(k + ' · ' + (v ? v.m + '분 · ' + v.c.toLocaleString() + '자' : '기록 없음')) + '" aria-label="' + escAttr(k + ' ' + (v ? v.m + '분' : '기록 없음')) + '"></button>';
    }
    if (heads.length > 1 && heads[1][0] - heads[0][0] < 3) heads.shift();       // 첫 주만 걸친 달은 다음 달 이름과 겹친다
    const months = heads.map(([c, m]) => '<span style="grid-column:' + c + '">' + m + '월</span>').join('');
    // 연속 일수 (오늘 아직 안 썼으면 어제부터)
    let streak = 0;
    const s0 = new Date(today);
    if (!data[key(s0)]) s0.setDate(s0.getDate() - 1);
    while (data[key(s0)] && data[key(s0)].m) { streak++; s0.setDate(s0.getDate() - 1); }
    let best = 0, run = 0;
    for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) { if (data[key(d)] && data[key(d)].m) { run++; best = Math.max(best, run); } else run = 0; }
    const t = data[key(today)];
    const sel = data[selected];
    const notes = sel ? Object.entries(sel.n || {}).sort((a, b) => b[1] - a[1]).slice(0, 12) : [];
    const hm = (m) => m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60 ? (m % 60) + '분' : '') : m + '분';
    studyBox.querySelector('.study-body').innerHTML =
      '<div class="study-stats">' +
        '<div><b>' + (t ? hm(t.m) : '0분') + '</b><span>오늘</span></div>' +
        '<div><b>' + streak + '일</b><span>연속</span></div>' +
        '<div><b>' + best + '일</b><span>가장 길게 연속</span></div>' +
        '<div><b>' + active + '일 · ' + hm(total) + '</b><span>지난 1년</span></div>' +
      '</div>' +
      '<div class="study-graph"><div class="study-months" style="grid-template-columns:repeat(' + col + ',var(--cell))">' + months + '</div>' +
        '<div class="study-days"><span>일</span><span></span><span>화</span><span></span><span>목</span><span></span><span>토</span></div>' +
        '<div class="study-grid" style="grid-template-columns:repeat(' + col + ',var(--cell))">' + cells + '</div></div>' +
      '<div class="study-legend">적게 <i class="study-cell lv0"></i><i class="study-cell lv1"></i><i class="study-cell lv2"></i><i class="study-cell lv3"></i><i class="study-cell lv4"></i> 많이</div>' +
      '<div class="study-day"><div class="study-day-title">' + esc(selected) + (sel ? ' · ' + hm(sel.m) + ' · ' + sel.c.toLocaleString() + '자' : ' · 기록 없음') + '</div>' +
        (notes.length ? '<ul>' + notes.map(([p, c]) => '<li><button class="study-note" data-note="' + escAttr(p) + '"' + (files.has(p) ? '' : ' disabled') + '>' + esc(baseName(p)) + '</button><span>' + c.toLocaleString() + '자</span></li>').join('') + '</ul>' : '') +
      '</div>';
    const grid = studyBox.querySelector('.study-graph');
    grid.scrollLeft = keep == null ? grid.scrollWidth : keep;
  }

  function historyDom() {
    if (historyBox) return historyBox;
    const b = document.createElement('div');
    b.className = 'modal-backdrop history-backdrop';
    b.hidden = true;
    b.innerHTML = '<div class="history-modal" role="dialog" aria-modal="true" aria-labelledby="history-title">' +
      '<div class="history-head"><div class="history-title" id="history-title">노트 기록</div>' +
      '<button class="icon-btn history-close" title="닫기 (Esc)" aria-label="닫기">' + flIcon('x', 18) + '</button></div>' +
      '<div class="history-main"><div class="history-list" role="listbox" aria-label="저장된 판"></div>' +
      '<div class="history-view"><div class="history-bar"><span class="history-when"></span><span class="history-stat"></span>' +
      '<div class="history-seg" role="group" aria-label="보기"><button data-hv="diff" aria-pressed="true">바뀐 곳</button><button data-hv="text" aria-pressed="false">그 판 전체</button></div>' +
      '<button class="mod-button mod-cta history-restore">이 판으로 되돌리기</button></div>' +
      '<div class="history-body" tabindex="0"></div></div></div>' +
      '<div class="history-foot">고치기 시작할 때와 그 뒤 ' + '<span class="history-int"></span>' + '분마다 이 기기에 남깁니다. 노트마다 ' + HISTORY_KEEP + '개까지.</div></div>';
    document.body.appendChild(b);
    b.addEventListener('mousedown', (e) => { if (e.target === b) closeHistory(); });
    b.querySelector('.history-close').addEventListener('click', closeHistory);
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closeHistory(); return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && b._list && b._list.length && !e.target.closest('.history-body')) {
        e.preventDefault();
        selectHistory(Math.max(0, Math.min(b._list.length - 1, b._sel + (e.key === 'ArrowDown' ? 1 : -1))));
      }
    });
    b.querySelector('.history-list').addEventListener('click', (e) => { const it = e.target.closest('[data-hi]'); if (it) selectHistory(+it.dataset.hi); });
    b.querySelectorAll('[data-hv]').forEach((btn) => btn.addEventListener('click', () => {
      b._view = btn.dataset.hv;
      b.querySelectorAll('[data-hv]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
      selectHistory(b._sel);
    }));
    b.querySelector('.history-restore').addEventListener('click', () => {
      const r = b._list && b._list[b._sel];
      if (!r) return;
      const path = b._path, f = files.get(path);
      if (!f) return;
      noteHistory.add(path, f.content, true).then(() => {   // 되돌리기 전 지금 내용도 남긴다
        if (b._secret && !unlocked.has(path)) return;
        setNoteText(path, r.content);
        closeHistory();
        notice(whenLabel(r.t) + ' 판으로 되돌렸습니다. 되돌리기 전 내용도 기록에 있습니다.', 5000);
      });
    });
    historyBox = b;
    return b;
  }
  function closeHistory() {
    if (!historyBox || historyBox.hidden) return;
    hideNode(historyBox);
    leaveLayer(historyBox);
  }
  async function openHistory(path = current) {
    if (!path || !files.has(path)) return;
    await flushAll();
    const b = historyDom(), u = unlocked.get(path);
    if (isLockedNote(path) && !u) { notice('잠긴 노트입니다. 비밀번호를 넣어 연 뒤에 볼 수 있습니다.', 4000); return; }
    let list;
    try { list = await noteHistory.list(path); } catch (e) { notice('노트 기록을 열지 못했습니다: ' + errText(e), 5000); return; }
    // 잠금 노트의 기록에는 암호문만 있다 – 열어 둔 동안에만 풀어서 보인다 (다른 비밀번호로 잠갔던 판은 뺀다)
    if (u) list = (await pool(list, 4, async (r) => { try { return Object.assign({}, r, { content: await FluoriteLock.reopen(r.content, u.ctx) }); } catch (e) { return null; } })).filter(Boolean);
    if (!files.has(path) || (u && unlocked.get(path) !== u)) return;
    b._secret = !!u;
    const cur = noteText(path);
    list = list.filter((r, i) => !(i === 0 && r.content === cur) || list.length === 1);   // 맨 위가 지금과 같으면 빼고
    b._path = path; b._list = list; b._sel = 0; b._view = b._view || 'diff';
    b.querySelector('.history-title').textContent = '노트 기록 – ' + baseName(path);
    b.querySelector('.history-int').textContent = String(Math.max(1, +settings.historyMinutes || 5));
    const L = b.querySelector('.history-list');
    b.classList.toggle('is-empty', !list.length);        // 되돌릴 판이 없으면 비교 칸 · 되돌리기 단추도 보이지 않는다
    if (!list.length) {
      L.innerHTML = '<div class="history-empty">아직 남은 판이 없습니다. 노트를 고치면 고치기 전 내용부터 여기에 쌓입니다.</div>';
      b.querySelector('.history-when').textContent = '';
      b.querySelector('.history-stat').textContent = '';
      b.querySelector('.history-body').innerHTML = '';
      b.querySelector('.history-restore').disabled = true;
    } else {
      L.innerHTML = list.map((r, i) => {
        let add = 0, del = 0;
        if (i < 30) lineDiff(r.content, cur).forEach(([k]) => { if (k === '+') add++; else if (k === '-') del++; });
        return '<button class="history-item" role="option" data-hi="' + i + '"><span class="history-item-when">' + esc(whenLabel(r.t)) + '</span>' +
          '<span class="history-item-meta">' + (i < 30 ? '<span class="d-add">+' + add + '</span> <span class="d-del">−' + del + '</span> · ' : '') + r.content.length + '자</span></button>';
      }).join('');
      b.querySelector('.history-restore').disabled = false;
    }
    showNode(b);
    enterLayer(b, b.querySelector('.history-item') || b.querySelector('.history-close'));
    if (list.length) selectHistory(0);
  }
  function selectHistory(i) {
    const b = historyBox;
    const r = b._list[i];
    if (!r) return;
    b._sel = i;
    b.querySelectorAll('.history-item').forEach((n, k) => { n.classList.toggle('is-selected', k === i); n.setAttribute('aria-selected', String(k === i)); });
    const item = b.querySelector('.history-item.is-selected');
    if (item) { item.scrollIntoView({ block: 'nearest' }); if (!b.contains(document.activeElement) || document.activeElement.classList.contains('history-item')) item.focus({ preventScroll: true }); }
    const cur = noteText(b._path);
    b.querySelector('.history-when').textContent = whenLabel(r.t) + ' 판';
    const body = b.querySelector('.history-body');
    if (b._view === 'text') {
      b.querySelector('.history-stat').textContent = r.content.length + '자';
      body.innerHTML = '<pre class="history-text">' + esc(r.content) + '</pre>';
      return;
    }
    // 그 판 → 지금: - 는 그 판에만, + 는 지금에만 있는 줄. 바뀌지 않은 곳은 앞뒤 2줄만
    const d = lineDiff(r.content, cur);
    const add = d.filter((x) => x[0] === '+').length, del = d.filter((x) => x[0] === '-').length;
    b.querySelector('.history-stat').textContent = add || del ? '지금과 비교: 더해진 줄 ' + add + ' · 빠진 줄 ' + del : '지금과 같습니다';
    const keep = new Array(d.length).fill(false);
    d.forEach((x, k) => { if (x[0] !== ' ') for (let j = Math.max(0, k - 2); j <= Math.min(d.length - 1, k + 2); j++) keep[j] = true; });
    let html = '', gap = false;
    d.forEach((x, k) => {
      if (!keep[k]) { if (!gap) { html += '<div class="d-gap">⋯</div>'; gap = true; } return; }
      gap = false;
      html += '<div class="d-line ' + (x[0] === '+' ? 'is-add' : x[0] === '-' ? 'is-del' : '') + '"><span class="d-mark">' + (x[0] === ' ' ? '' : x[0] === '+' ? '+' : '−') + '</span>' + (esc(x[1]) || '&nbsp;') + '</div>';
    });
    body.innerHTML = html || '<div class="history-empty">지금 내용과 같습니다.</div>';
  }

  /* ------------------------------------------------------------------
   * PDF 보기 – 형광펜·메모·노트로 인용
   *  형광펜과 메모는 PDF 옆의 메모 노트 “<PDF 이름> 메모.md” 에 글로 남는다 (다른 앱에서도 읽힌다).
   *  한 항목은  > [!quote] [[파일.pdf#page=3|3쪽]]  다음 줄부터 > 고른 글, 빈 줄 하나 뒤의 문단은 메모.
   *  다시 열면 메모 노트의 글을 쪽 글자에서 찾아 형광펜을 다시 그린다.
   * ------------------------------------------------------------------ */
  const PDF_RE = /\.pdf$/i;
  let pdfLibP = null;
  function loadPdfLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfLibP) return pdfLibP;
    const add = (src) => new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('앱 파일을 읽지 못했습니다: ' + src.split('/').pop()));
      document.head.appendChild(s);
    });
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'js/vendor/pdfjs/text-layer.css';
    document.head.appendChild(css);
    pdfLibP = add('js/vendor/pdfjs/pdf.min.js').then(async () => {
      const lib = window.pdfjsLib;
      // 일꾼(Worker)을 쓸 수 있으면 따로, 아니면(file:// 브라우저 등) 화면 쪽에서 돌린다
      const workerUrl = new URL('js/vendor/pdfjs/pdf.worker.min.js', location.href).href;
      let port = null;
      try { if (!/^file:/.test(location.protocol) || window.fluoriteNative) port = new Worker(workerUrl); } catch (e) { port = null; }
      if (port) lib.GlobalWorkerOptions.workerPort = port;
      else { await add('js/vendor/pdfjs/pdf.worker.min.js'); lib.GlobalWorkerOptions.workerSrc = workerUrl; }
      return lib;
    }).catch((e) => { pdfLibP = null; throw e; });
    return pdfLibP;
  }
  function pdfPath(target) {
    const name = decodeURI(String(target).split('#')[0]).replace(/^\.\//, '');
    const assets = vault.assets || new Map();
    if (assets.has(name)) return name;
    if (current) { const near = (folderOf(current) ? folderOf(current) + '/' : '') + name; if (assets.has(near)) return near; }
    const low = name.split('/').pop().toLowerCase();
    for (const p of assets.keys()) if (p.split('/').pop().toLowerCase() === low) return p;
    return null;
  }
  async function pdfBytes(path) {
    if (vault.readBinary) { const d = await vault.readBinary(path); if (d) return d; }
    const url = resolveAsset(path);
    const r = await fetch(url);
    if (!r.ok) throw new Error('파일을 읽지 못했습니다 (' + r.status + ')');
    return new Uint8Array(await r.arrayBuffer());
  }
  const pdfName = (p) => p.split('/').pop();
  // 메모 노트는 PDF 옆에. 다만 PDF 가 첨부 폴더(…/첨부) 안이면 그 바깥(첨부 폴더를 품은 곳)에 둔다
  function pdfMemoPath(p) {
    let f = folderOf(p);
    const sub = String(settings.attachmentFolder == null ? '첨부' : settings.attachmentFolder).split('/').map(cleanName).filter(Boolean).join('/') || '첨부';
    if (f === sub || f.endsWith('/' + sub)) f = f.slice(0, -sub.length).replace(/\/$/, '');
    return (f ? f + '/' : '') + cleanName(pdfName(p).replace(PDF_RE, '')) + ' 메모.md';
  }
  const pdfNorm = (s) => String(s).replace(/\s+/g, '');
  // 메모 노트의 항목들: [{ page, text, memo }]
  function pdfNotes(memoText, file) {
    const out = [];
    const lines = String(memoText || '').split('\n');
    const low = file.toLowerCase();
    for (let i = 0; i < lines.length; i++) {
      const m = /^>\s*\[!quote\][^\n]*?\[\[([^\]|#]+)#page=(\d+)/i.exec(lines[i]);
      if (!m || m[1].split('/').pop().toLowerCase() !== low) continue;
      const quote = [];
      let j = i + 1;
      for (; j < lines.length && /^>/.test(lines[j]); j++) quote.push(lines[j].replace(/^>\s?/, ''));
      // 메모: 빈 줄 하나 다음의 문단 (인용 줄에 바로 붙이면 마크다운에서 인용 안으로 딸려 들어간다)
      const memo = [];
      if (j + 1 < lines.length && !lines[j].trim() && lines[j + 1].trim() && !/^(>|#)/.test(lines[j + 1])) {
        for (j = j + 1; j < lines.length && lines[j].trim() && !/^>/.test(lines[j]); j++) memo.push(lines[j]);
      }
      out.push({ page: +m[2], text: quote.join(' ').replace(/==/g, ''), memo: memo.join('\n') });
      i = j - 1;
    }
    return out;
  }

  let pdfBox = null;
  const pdfState = { doc: null, path: null, scale: 1.3, pages: [], from: null, sel: null, io: null };
  function pdfDom() {
    if (pdfBox) return pdfBox;
    const b = document.createElement('div');
    b.className = 'modal-backdrop pdf-backdrop';
    b.hidden = true;
    b.innerHTML = '<div class="pdf-modal" role="dialog" aria-modal="true" aria-labelledby="pdf-title">' +
      '<div class="pdf-head"><span class="pdf-title" id="pdf-title"></span>' +
      '<div class="pdf-tools">' +
      '<button class="icon-btn" data-pa="prev" title="앞 쪽" aria-label="앞 쪽">' + flIcon('arrow-left', 18) + '</button>' +
      '<label class="pdf-page"><input type="number" min="1" value="1" aria-label="쪽"> / <span class="pdf-count">0</span></label>' +
      '<button class="icon-btn" data-pa="next" title="다음 쪽" aria-label="다음 쪽">' + flIcon('arrow-right', 18) + '</button>' +
      '<button class="icon-btn" data-pa="out" title="작게" aria-label="작게">−</button>' +
      '<span class="pdf-zoom">130%</span>' +
      '<button class="icon-btn" data-pa="in" title="크게" aria-label="크게">+</button>' +
      '<button class="mod-button" data-pa="memo-note" title="형광펜·메모가 모인 노트를 엽니다">메모 노트</button>' +
      '<button class="icon-btn pdf-close" title="닫기 (Esc)" aria-label="닫기">' + flIcon('x', 18) + '</button></div></div>' +
      '<div class="pdf-hint">글자를 끌어 고르면 형광펜 · 메모 · 인용 단추가 나옵니다.</div>' +
      '<div class="pdf-pages" tabindex="0"></div>' +
      '<div class="pdf-pop" hidden><button data-pa="hl">형광펜</button><button data-pa="memo">메모</button><button data-pa="quote" title="열려 있던 노트의 커서 자리에 넣습니다">노트에 인용</button></div>' +
      '<div class="pdf-memo-box" hidden><textarea rows="3" placeholder="메모를 적으세요 (Ctrl+Enter 저장)"></textarea>' +
      '<div class="pdf-memo-actions"><button class="mod-button" data-pa="memo-cancel">취소</button><button class="mod-button mod-cta" data-pa="memo-save">저장</button></div></div>' +
      '</div>';
    document.body.appendChild(b);
    const pages = b.querySelector('.pdf-pages');
    b.addEventListener('mousedown', (e) => { if (e.target === b) closePdf(); });
    b.querySelector('.pdf-close').addEventListener('click', closePdf);
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!b.querySelector('.pdf-memo-box').hidden) { hideMemoBox(); return; }
        closePdf();
      }
    });
    b.querySelector('.pdf-page input').addEventListener('change', (e) => pdfGo(+e.target.value));
    b.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pa]');
      if (!btn) return;
      const a = btn.dataset.pa;
      if (a === 'prev') pdfGo(pdfCurrentPage() - 1);
      else if (a === 'next') pdfGo(pdfCurrentPage() + 1);
      else if (a === 'in' || a === 'out') pdfZoom(a === 'in' ? 1.2 : 1 / 1.2);
      else if (a === 'memo-note') openPdfMemoNote();
      else if (a === 'hl') pdfAnnotate('');
      else if (a === 'memo') showMemoBox();
      else if (a === 'memo-cancel') hideMemoBox();
      else if (a === 'memo-save') { const t = b.querySelector('.pdf-memo-box textarea').value.trim(); hideMemoBox(); pdfAnnotate(t || ''); }
      else if (a === 'quote') pdfQuote();
    });
    b.querySelector('.pdf-memo-box textarea').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); b.querySelector('[data-pa="memo-save"]').click(); }
    });
    // 글자를 고르면 단추를 고른 곳 위에 띄운다
    const showPop = () => {
      const s = window.getSelection();
      const pop = b.querySelector('.pdf-pop');
      if (!s || s.isCollapsed || !s.rangeCount || !pages.contains(s.anchorNode)) { if (b.querySelector('.pdf-memo-box').hidden) pop.hidden = true; return; }
      const text = s.toString().replace(/\s+/g, ' ').trim();
      const pageEl = (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.pdf-pg');
      if (!text || !pageEl) { pop.hidden = true; return; }
      pdfState.sel = { text, page: +pageEl.dataset.page };
      const r = s.getRangeAt(0).getBoundingClientRect(), box = b.querySelector('.pdf-modal').getBoundingClientRect();
      pop.hidden = false;
      pop.style.left = Math.max(8, Math.min(box.width - pop.offsetWidth - 8, r.left - box.left + r.width / 2 - pop.offsetWidth / 2)) + 'px';
      pop.style.top = Math.max(48, r.top - box.top - pop.offsetHeight - 8) + 'px';
    };
    pages.addEventListener('mouseup', () => setTimeout(showPop, 0));
    pages.addEventListener('keyup', (e) => { if (e.shiftKey) showPop(); });
    document.addEventListener('selectionchange', () => { if (!b.hidden && pdfState.isTouch) showPop(); });
    pages.addEventListener('touchend', () => { pdfState.isTouch = true; setTimeout(showPop, 300); }, { passive: true });
    pages.addEventListener('scroll', () => {
      const n = pdfCurrentPage();
      const inp = b.querySelector('.pdf-page input');
      if (document.activeElement !== inp) inp.value = n;
      // 단추는 고른 글을 따라간다 (고른 글이 없으면 숨는다)
      if (!b.querySelector('.pdf-pop').hidden && b.querySelector('.pdf-memo-box').hidden) showPop();
    }, { passive: true });
    pdfBox = b;
    return b;
  }
  function showMemoBox() {
    if (!pdfState.sel) return;
    const b = pdfBox, box = b.querySelector('.pdf-memo-box'), pop = b.querySelector('.pdf-pop');
    box.hidden = false;
    box.style.left = pop.style.left;
    box.style.top = (parseFloat(pop.style.top) || 60) + 'px';
    pop.hidden = true;
    const ta = box.querySelector('textarea');
    ta.value = '';
    ta.focus();
  }
  function hideMemoBox() { if (pdfBox) { pdfBox.querySelector('.pdf-memo-box').hidden = true; pdfBox.querySelector('.pdf-pages').focus({ preventScroll: true }); } }
  function pdfCurrentPage() {
    const pages = pdfBox.querySelector('.pdf-pages');
    const top = pages.getBoundingClientRect().top + 40;
    let n = 1;
    for (const p of pdfState.pages) { if (p.el.getBoundingClientRect().top <= top) n = p.n; else break; }
    return n;
  }
  function pdfGo(n, smooth) {
    const p = pdfState.pages[Math.max(1, Math.min(pdfState.pages.length, n || 1)) - 1];
    if (!p) return;
    const pages = pdfBox.querySelector('.pdf-pages');
    pages.scrollTo({ top: p.el.offsetTop - 8, behavior: smooth ? 'smooth' : 'auto' });
    pdfBox.querySelector('.pdf-page input').value = p.n;
  }
  function pdfZoom(f) {
    const keep = pdfCurrentPage();
    pdfState.scale = Math.max(0.5, Math.min(4, pdfState.scale * f));
    settings.pdfScale = pdfState.scale; saveSettings();
    pdfLayout();
    pdfGo(keep);
  }
  // 쪽 자리만 먼저 잡고, 보일 때 그린다
  function pdfLayout() {
    const b = pdfBox, holder = b.querySelector('.pdf-pages');
    b.querySelector('.pdf-zoom').textContent = Math.round(pdfState.scale * 100) + '%';
    if (pdfState.io) pdfState.io.disconnect();
    holder.innerHTML = '';
    const io = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) pdfDraw(pdfState.pages[+en.target.dataset.page - 1]); }), { root: holder, rootMargin: '600px 0px' });
    pdfState.io = io;
    for (const p of pdfState.pages) {
      const w = p.vp.width * pdfState.scale, h = p.vp.height * pdfState.scale;
      p.el = document.createElement('div');
      p.el.className = 'pdf-pg';
      p.el.dataset.page = p.n;
      p.el.style.width = w + 'px'; p.el.style.height = h + 'px';
      p.el.style.setProperty('--scale-factor', pdfState.scale);
      p.el.style.setProperty('--total-scale-factor', pdfState.scale);
      p.drawn = false;
      holder.appendChild(p.el);
      io.observe(p.el);
    }
  }
  function pdfDraw(p) {
    if (!p || p.drawn) return;
    p.drawn = true;
    const doc = pdfState.doc;
    // 그리는 도중에 창을 닫거나 크기를 바꾸면 pdf.js 가 취소 오류를 낸다 – 그때는 조용히 넘긴다
    pdfDrawPage(p, doc).catch((e) => { if (pdfState.doc === doc && document.contains(p.el)) notice('PDF 쪽을 그리지 못했습니다: ' + errText(e), 4000); });
  }
  async function pdfDrawPage(p, doc) {
    const lib = window.pdfjsLib;
    const page = await doc.getPage(p.n);
    if (!document.contains(p.el)) return;
    const vp = page.getViewport({ scale: pdfState.scale });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
    canvas.style.width = vp.width + 'px'; canvas.style.height = vp.height + 'px';
    const hl = document.createElement('div'); hl.className = 'pdf-hl-layer';
    const tl = document.createElement('div'); tl.className = 'textLayer pdf-text';
    p.el.append(canvas, hl, tl);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
    const layer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp });
    await layer.render();
    p.text = tl;
    pdfMarks(p);
  }
  // 메모 노트의 형광펜을 이 쪽에 그린다 (글자 맞추기)
  function pdfMarks(p) {
    if (!p.text) return;
    const hl = p.el.querySelector('.pdf-hl-layer');
    hl.innerHTML = '';
    const memoPath = pdfMemoPath(pdfState.path);
    const items = files.has(memoPath) ? pdfNotes(noteText(memoPath), pdfName(pdfState.path)).filter((x) => x.page === p.n) : [];
    if (!items.length) return;
    // 쪽 글자를 빈칸 빼고 한 줄로 → (텍스트 노드, 위치) 표
    const map = [];
    let flat = '';
    const walker = document.createTreeWalker(p.text, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.nodeValue;
      for (let i = 0; i < t.length; i++) if (!/\s/.test(t[i])) { flat += t[i]; map.push([n, i]); }
    }
    const base = p.el.getBoundingClientRect();
    for (const it of items) {
      const want = pdfNorm(it.text);
      if (!want) continue;
      const at = flat.indexOf(want);
      if (at < 0) continue;
      const r = document.createRange();
      r.setStart(map[at][0], map[at][1]);
      const end = map[at + want.length - 1];
      r.setEnd(end[0], end[1] + 1);
      for (const rect of r.getClientRects()) {
        if (rect.width < 1) continue;
        const d = document.createElement('div');
        d.className = 'pdf-hl' + (it.memo ? ' has-memo' : '');
        d.style.cssText = 'left:' + (rect.left - base.left) + 'px;top:' + (rect.top - base.top) + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px';
        if (it.memo) d.title = it.memo;
        hl.appendChild(d);
      }
    }
  }
  function pdfRedrawMarks() { pdfState.pages.forEach((p) => p.drawn && pdfMarks(p)); }

  async function openPdf(path, page) {
    const b = pdfDom();
    const p = pdfPath(path) || path;
    if (pdfState.path === p && pdfState.doc && !b.hidden) { pdfGo(page || 1, true); return; }
    let lib;
    try { lib = await loadPdfLib(); } catch (e) { notice('PDF 보기를 준비하지 못했습니다: ' + errText(e), 6000); return; }
    let data;
    try { data = await pdfBytes(p); } catch (e) { notice('PDF “' + pdfName(p) + '” 파일을 열지 못했습니다: ' + errText(e), 6000); return; }
    if (pdfState.doc) { try { pdfState.doc.destroy(); } catch (e) { /* 무시 */ } }
    let doc;
    try { doc = await lib.getDocument({ data, isEvalSupported: false, enableXfa: false }).promise; }
    catch (e) { notice('PDF 를 읽지 못했습니다: ' + errText(e), 6000); return; }
    pdfState.doc = doc; pdfState.path = p; pdfState.from = pdfState.from && b.hidden === false ? pdfState.from : current;
    pdfState.scale = +settings.pdfScale || 1.3;
    const pages = [];
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n);
        pages.push({ n, vp: pg.getViewport({ scale: 1 }) });
      }
    } catch (e) { if (pdfState.doc === doc) notice('PDF 를 읽지 못했습니다: ' + errText(e), 6000); return; }
    if (pdfState.doc !== doc) return;
    pdfState.pages = pages;
    b.querySelector('.pdf-title').textContent = pdfName(p);
    b.querySelector('.pdf-count').textContent = doc.numPages;
    b.querySelector('.pdf-page input').max = doc.numPages;
    b.querySelector('.pdf-pop').hidden = true;
    b.querySelector('.pdf-memo-box').hidden = true;
    showNode(b);
    pdfLayout();
    pdfGo(page || 1);
    enterLayer(b, b.querySelector('.pdf-pages'));
  }
  function closePdf() {
    if (!pdfBox || pdfBox.hidden) return;
    hideNode(pdfBox);
    if (pdfState.io) pdfState.io.disconnect();
    if (pdfState.doc) { try { pdfState.doc.destroy(); } catch (e) { /* 무시 */ } }
    pdfState.doc = null; pdfState.path = null; pdfState.pages = [];
    pdfBox.querySelector('.pdf-pages').innerHTML = '';
    leaveLayer(pdfBox);
  }
  const pdfLink = (p, n) => '[[' + pdfName(p) + '#page=' + n + '|' + n + '쪽]]';
  // 형광펜(메모는 있으면) → 메모 노트 끝에 더한다
  async function pdfAnnotate(memo) {
    const sel = pdfState.sel;
    if (!sel || !pdfState.path) return;
    // 고른 것과 단추는 먼저 치운다 (저장을 기다리는 동안 새로 고른 글을 지우지 않도록)
    pdfState.sel = null;
    window.getSelection().removeAllRanges();
    pdfBox.querySelector('.pdf-pop').hidden = true;
    const memoPath = pdfMemoPath(pdfState.path);
    if (isLockedNote(memoPath) && !unlocked.has(memoPath)) { notice('“' + baseName(memoPath) + '” 노트가 잠겨 있어 넣지 못했습니다. 그 노트를 먼저 열어 비밀번호를 넣으세요.', 6000); return; }
    const entry = '> [!quote] ' + pdfLink(pdfState.path, sel.page) + '\n> ' + sel.text + (memo ? '\n\n' + memo.split('\n').filter((l) => l.trim()).join('\n') : '') + '\n';
    if (!files.has(memoPath)) {
      await createFile(memoPath, '# ' + pdfName(pdfState.path).replace(PDF_RE, '') + ' 메모\n\n원본: ' + '[[' + pdfName(pdfState.path) + ']]\n\n' + entry);
    } else {
      setNoteText(memoPath, noteText(memoPath).replace(/\s*$/, '') + '\n\n' + entry);
    }
    pdfRedrawMarks();
    notice((memo ? '메모를' : '형광펜을') + ' “' + baseName(memoPath) + '” 에 남겼습니다.', 3000);
  }
  // 열려 있던 노트의 커서 자리에 인용을 넣는다
  function pdfQuote() {
    const sel = pdfState.sel;
    if (!sel) return;
    const target = pdfState.from && files.has(pdfState.from) ? pdfState.from : current;
    if (!target) { notice('인용을 넣을 노트가 열려 있지 않습니다.'); return; }
    if (isLockedNote(target) && !unlocked.has(target)) { notice('“' + baseName(target) + '” 노트가 잠겨 있어 넣지 못했습니다. 비밀번호를 먼저 넣으세요.', 5000); return; }
    const text = '> ' + sel.text + '\n> — ' + pdfLink(pdfState.path, sel.page) + '\n\n';
    if (editor.path === target) {
      const v = editor.view;
      const at = v.state.selection.main.head;
      const line = v.state.doc.lineAt(at);
      const pre = line.text.trim() ? (at === line.to ? '\n\n' : '\n') : '';
      const ins = pre + text;
      v.dispatch({ changes: { from: at, insert: ins }, selection: { anchor: at + ins.length } });
    } else {
      setNoteText(target, noteText(target).replace(/\s*$/, '') + '\n\n' + text);
    }
    window.getSelection().removeAllRanges();
    pdfBox.querySelector('.pdf-pop').hidden = true;
    notice('“' + baseName(target) + '” 에 인용을 넣었습니다.', 3000);
  }
  async function openPdfMemoNote() {
    if (!pdfState.path) return;
    const memoPath = pdfMemoPath(pdfState.path);
    if (!files.has(memoPath)) await createFile(memoPath, '# ' + pdfName(pdfState.path).replace(PDF_RE, '') + ' 메모\n\n원본: [[' + pdfName(pdfState.path) + ']]\n');
    closePdf();
    open(memoPath);
  }
  function openPdfPicker() {
    const list = Array.from((vault.assets || new Map()).keys()).filter((p) => PDF_RE.test(p)).sort((a, z) => a.localeCompare(z, 'ko'));
    if (!list.length) {
      notice('보관함에 PDF 가 없습니다. “그림 · 파일 넣기…” 로 노트에 넣' + (touchScreen() ? '' : '거나 노트로 끌어다 놓') + '으면 여기에서 열 수 있습니다.', 7000, current ? { label: 'PDF 넣기', run: () => runCommand('file:attach') } : undefined);
      return;
    }
    modal.open({
      placeholder: '열 PDF 고르기…',
      emptyText: '맞는 PDF 가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['esc', '닫기']],
      items: (q) => list.map((p) => ({ p, m: q.trim() ? fuzzy(q, pdfName(p)) : { idx: [] } })).filter((x) => x.m).map(({ p, m }) => ({
        html: markHits(pdfName(p), m.idx), note: esc(folderOf(p)), icon: 'pdf', run: () => setTimeout(() => openPdf(p), 0)
      }))
    });
  }

  /* ------------------------------------------------------------------
   * 탭
   * ------------------------------------------------------------------ */
  // 보던 자리 { a: 편집기에서 보던 곳, s: 읽기 화면에서 보던 곳 – 보이는 쪽만, c: 커서 }. 픽셀 위치(e)는 돌아와서 첫 화면이 번쩍이지 않게 할 때만 쓴다
  function placeNow() {
    const mine = editor.path === current, p = el.previewPane.scrollTop;
    return { e: el.editorPane.scrollTop, a: editorVisible() && mine ? editor.anchor(el.editorPane) : null,
      s: !previewVisible() ? null : p < 4 ? 'top' : previewSpot(p), c: mine ? editor.view.state.selection.main.head : null };
  }
  // 떠날 때와 다른 보기로 돌아와도 보던 곳이 나온다
  function goPlace({ e = 0, a = null, s = null }, path = current) {
    if (previewVisible() && (s || a) && s !== 'top') holdScroll(el.previewPane, () => (s ? previewTopOf(s) : e < 4 ? 0 : previewTopFor(a.line) - a.top));
    if (editorVisible() && (a || s)) {
      const n = editor.moves;
      requestAnimationFrame(() => {
        if (current !== path || !editorVisible() || editor.moves !== n) return;
        if (a) editor.restoreAnchor(a, el.editorPane); else if (s !== 'top') editor.showSpot(s, el.editorPane);
      });
    }
  }
  function saveScroll() { if (current) scrollMemo.set(current, placeNow()); }
  function restoreScroll(path) {
    const m = scrollMemo.get(path) || {};
    el.editorPane.scrollTop = m.e || 0;
    el.previewPane.scrollTop = 0; holding.delete(el.previewPane);
    goPlace(m, path);
    noteSeen();
  }
  /* 너비 · 글꼴이 바뀌면(휴대폰 돌리기 · 창 크기 · 사이드바 · 옆 창 · 글자 크기) 줄이 다시 나뉜다 → 굴리거나 쓰기를 멈췄을 때 적어 둔 자리로
   *  (브라우저는 문단 맨 위만 붙들어 두어 긴 문단을 읽던 자리를 놓치고, 아이폰은 아예 붙들지 않는다)
   *  잇따라 바뀌는 동안에는 처음 자리를 지킨다 – 사람이 손대거나(stirred) 1초쯤 잠잠해진 뒤에 움직인 것만 새로 적는다 */
  const keepers = [];
  let stirred = true, calm = 0;
  const still = () => { stirred = false; clearTimeout(calm); calm = setTimeout(() => { stirred = true; }, 1000); };
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, (e) => { if (t !== 'wheel' || !(e.ctrlKey || e.metaKey)) stirred = true; }, { capture: true, passive: true }));
  //  panes: 굴리는 창, boxes: 너비를 잴 바깥 상자(글 상자는 넓은 표가 그려지면 함께 넓어진다), id: 무엇을 보고 있나(노트 · 보기 · 글), read · go: 자리를 적기 · 그리로 가기
  function keepPlaceOf(panes, boxes, id, read, go) {
    const width = () => boxes.map((x) => x.clientWidth).join(' ');
    let seen = null, was = null, timer = 0, w = width();
    const take = () => { was = id(); seen = was && read(); };
    const same = () => { const now = id(); return !!seen && !!now && now.every((x, i) => x === was[i]); };
    const back = () => { if (same()) { still(); go(seen); } };
    const me = {
      note() { if (!stirred) return; seen = null; clearTimeout(timer); timer = setTimeout(take, 150); },
      hold() { if (!same()) take(); still(); requestAnimationFrame(back); }
    };
    // 너비가 달라진 뒤 아래의 알림보다 먼저 온 스크롤은 브라우저가 스스로 맞춘 것이다
    panes.forEach((x) => x.addEventListener('scroll', () => { if (width() === w) me.note(); }, { passive: true }));
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { const n = width(); if (n !== w) { w = n; back(); } });
      boxes.forEach((x) => ro.observe(x));
    }
    keepers.push(me);
  }
  const noteSeen = () => keepers.forEach((k) => k.note());
  const holdPlaces = () => keepers.forEach((k) => k.hold());         // 글꼴 · 글자 크기를 바꾸기 바로 앞에 부른다
  // 열어 둔 탭과 탭마다 보던 자리 (다시 켤 때 그 자리부터)
  function saveTabs() {
    const r = (n) => Math.round(n * 10) / 10;
    const at = tabs.map(({ path }) => { const m = path && scrollMemo.get(path), { a, s, c } = m || {}; return m ? { e: r(m.e), c, a: a && { pos: a.pos, off: r(a.off), line: a.line, top: r(a.top) }, s } : null; });
    settings.tabsByVault = Object.assign({}, settings.tabsByVault, {
      [vaultKey(vault)]: { paths: tabs.map((tb) => tb.path), active: activeTab, at }
    });
    saveSettings();
  }
  const keepPlace = () => { if (!current) return; saveScroll(); if (sideState) settings.side = { path: sideState.path, mode: sideState.mode, at: sideState.at || sidePlace() }; saveTabs(); };
  // 탭 내용을 화면에 보여 준다
  function activateTab(i) {
    if (document.activeElement === el.title && current && el.title.value !== baseName(current)) commitTitle();
    closeGraph();
    saveScroll();
    activeTab = Math.max(0, Math.min(tabs.length - 1, i));
    const path = tab().path && files.has(tab().path) ? tab().path : null;
    tab().path = path;
    current = path;
    const lockedView = !!path && isLockedNote(path) && !unlocked.has(path);
    el.view.classList.toggle('is-locked', lockedView);
    if (lockedView) { editor.close(); showLockScreen(path); }
    else hideLockScreen();
    if (path && !lockedView) {
      editor.open(path, noteText(path), (scrollMemo.get(path) || {}).c);
      el.title.value = baseName(path);
      el.titleRead.textContent = baseName(path);
    } else if (path) {
      el.title.value = baseName(path);
      el.titleRead.textContent = baseName(path);
    } else {
      editor.close();
    }
    renderAll();
    sizeTitle();
    if (path) restoreScroll(path);
    saveTabs();
  }
  function newTab(path = null) {
    saveScroll();
    tabs.splice(activeTab + 1, 0, newTabObj());
    activeTab++;
    if (path) open(path, { push: true });
    else activateTab(activeTab);
  }
  function closeTab(i = activeTab) {
    if (tabs.length === 1) { tabs[0] = newTabObj(); activateTab(0); return; }
    tabs.splice(i, 1);
    if (i < activeTab || activeTab >= tabs.length) activeTab--;
    activateTab(activeTab);
  }
  function cycleTab(d) { if (tabs.length > 1) activateTab((activeTab + d + tabs.length) % tabs.length); }

  function renderTabs() {
    el.tabBar.innerHTML = tabs.map((tb, i) =>
      '<div class="tab' + (i === activeTab ? ' is-active' : '') + '" data-tab="' + i + '" draggable="true" title="' + escAttr(tb.path || '새 탭') + '">' +
      (() => { const st = tb.path ? treeStyleOf(tb.path, false) : null; return '<span class="tab-icon"' + (st && st.c ? ' data-tc="' + st.c + '"' : '') + '>' + flIcon(st && st.i ? st.i : tb.path ? 'file' : 'file-plus', 14) + '</span>'; })() +
      '<span class="tab-title">' + esc(tb.path ? baseName(tb.path) : '새 탭') + '</span>' +
      '<button class="tab-close" data-close="' + i + '" title="탭 닫기">' + flIcon('x', 12) + '</button></div>').join('') +
      '<button class="tab-new icon-btn" data-cmd="tab:new" title="새 탭">' + flIcon('plus', 16) + '</button>';
  }

  /* ------------------------------------------------------------------
   * 노트 열기 / 탐색
   * ------------------------------------------------------------------ */
  function open(path, { push = true, line = null, heading = null, newTab: inNewTab = false } = {}) {
    if (!files.has(path)) return;
    usePane(false);
    if (inNewTab) { saveScroll(); tabs.splice(activeTab + 1, 0, newTabObj()); activeTab++; }
    saveScroll();
    const tb = tab();
    if (push) {
      const h = tb.history;
      h.stack = h.stack.slice(0, h.i + 1);
      if (h.stack[h.stack.length - 1] !== path) h.stack.push(path);
      h.i = h.stack.length - 1;
    }
    tb.path = path;
    settings.recentFiles = [path].concat(settings.recentFiles.filter((p) => p !== path)).slice(0, 30);
    activateTab(activeTab);
    if (heading) {
      const h = outline.find((o) => normName(o.text) === normName(heading));
      if (h) line = h.line;
      else {
        const block = /^\^(.+)$/.exec(heading);
        if (block) {
          const idx = noteText(path).split('\n').findIndex((l) => new RegExp('\\s\\^' + block[1].replace(/[^\w-]/g, '') + '\\s*$').test(l));
          if (idx >= 0) line = idx;
        }
      }
    }
    if (line != null) requestAnimationFrame(() => scrollToLine(line));
  }

  function navigate(target, { newNote = true, newTab: inNewTab = false } = {}) {
    const hash = target.indexOf('#');
    const note = hash < 0 ? target : target.slice(0, hash);
    const heading = hash < 0 ? null : target.slice(hash + 1);
    if (!note) { if (heading) scrollToHeading(heading); return; }   // [[#제목]] · [[#^블록]] – 지금 노트 안
    if (PDF_RE.test(note) && pdfPath(note)) {   // [[책.pdf#page=3]] → PDF 보기
      const pm = /^page=(\d+)$/i.exec(heading || '');
      openPdf(pdfPath(note), pm ? +pm[1] : 1);
      return;
    }
    let path = resolve(note);
    if (!path) {
      if (!newNote) return;
      const low = '/' + note.replace(NOTE_RE, '').toLowerCase(), stuck = vault.unread && Array.from(vault.unread).find(([p]) => ('/' + p.replace(NOTE_RE, '').toLowerCase()).endsWith(low));
      if (stuck) { notice('“' + baseName(stuck[0]) + '” 노트를 읽지 못했습니다: ' + errText(stuck[1]) + '.', 8000, { label: '다시 읽기', run: () => rescan() }); return; }      // 새로 만들면 진짜 노트를 가린다
      const parts = note.split('/').map(cleanName).filter(Boolean);
      const name = parts.pop() || '제목 없음';
      path = uniquePath(parts.length ? parts.join('/') : newNoteFolder(), name);
      expandTo(path);
      createFile(path, '').then(() => { open(path, { newTab: inNewTab }); notice('새 노트 ' + josa('“' + name + '”', '을') + ' 만들었습니다' + (folderOf(path) ? ` (${folderOf(path)} 폴더)` : '') + '.'); });
      return;
    }
    open(path, { heading, newTab: inNewTab });
  }

  // 설정 → 링크 · 파일 목록 → 검색에서 뺄 폴더 (한 줄에 하나). 파일 목록에는 보이지만 검색·빠른 전환·그래프·링크 후보에서 뺀다
  function isExcluded(p) {
    const list = String(settings.excluded || '').split(/\r?\n/).map((x) => x.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    return list.some((f) => p === f || p.startsWith(f + '/') || (/\.(md|markdown)$/i.test(f) && p === f));
  }
  function recentPaths() {
    const seen = new Set();
    const out = [];
    settings.recentFiles.forEach((p) => { if (files.has(p) && !seen.has(p)) { seen.add(p); out.push(p); } });
    Array.from(files.entries()).sort((a, b) => b[1].mtime - a[1].mtime).forEach(([p]) => {
      if (!seen.has(p)) { seen.add(p); out.push(p); }
    });
    return out;
  }

  /* ------------------------------------------------------------------
   * 렌더링 도우미 (수식·임베드·코드 강조) – 편집기와 미리보기가 함께 쓴다
   * ------------------------------------------------------------------ */
  const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
  const codeCache = new Map();      // "언어\n코드" → 강조된 HTML
  const editorLib = window.FluoriteEditor;
  const codeLabel = (lang) => (editorLib ? editorLib.languageLabel(lang) : lang);

  function renderMath(tex, display, scope) {
    if (!window.katex) return '<code>' + esc(tex) + '</code>';
    try { return FluoriteSyntax.renderTex(tex, display, undefined, scope || null); }
    catch (e) { return '<code>' + esc(tex) + '</code>'; }
  }
  // 편집기 문서 → 그 노트의 정의($a = 3$ …). 문서가 바뀔 때마다 새로 (처음 쓸 때 모은다)
  const calcScopes = new WeakMap();
  function calcScopeOf(doc) {
    if (!doc || !FluoriteSyntax.calcScope) return null;
    let sc = calcScopes.get(doc);
    if (!sc) { sc = FluoriteSyntax.calcScope(doc.toString()); calcScopes.set(doc, sc); }
    return sc;
  }
  // 그림이 든 글은 노트의 폴더에 따라 결과가 다르다 (폴더마다 img/그림.png 가 있을 때)
  const hereKey = (src) => (src.includes('![') || /<img/i.test(src) ? folderOf(baseNote() || '') + '\u0001' + src : src);
  // 그린 글에 적어 두는 첨부의 자리 (보관함 안의 경로 – 나중에 어느 노트에서 읽어도 같은 파일)
  const assetName = (target) => findAsset(target.split('#')[0]) || target.split('#')[0];
  let embedDepth = 0;
  function renderEmbed(target, alias) {
    if (FluoriteSyntax.IMAGE_EXT.test(target.split('#')[0])) {
      // ![[그림.png|300]] 폭, ![[그림.png|300|설명]] · ![[그림.png|설명]] 그림 아래 설명
      const im = FluoriteSyntax.imageAlias(alias);
      const size = im.size;
      const tag = '<img src="' + escAttr(resolveAsset(target)) + '" alt="' + escAttr(im.caption || target) + '" data-asset="' + escAttr(assetName(target)) + '"' +
        (size ? ' width="' + size[0] + '"' + (size[1] ? ' height="' + size[1] + '"' : '') : '') + '>';
      return im.caption && settings.imageCaption !== false ? '<span class="fl-figure">' + tag + '<span class="fl-figcaption">' + esc(im.caption) + '</span></span>' : tag;
    }
    // 소리 · 영상 첨부 – 재생기로
    const media = /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(target.split('#')[0]) ? 'audio' : /\.(mp4|webm|mov|ogv|m4v)$/i.test(target.split('#')[0]) ? 'video' : '';
    if (media) return '<' + media + ' class="media-embed" controls preload="metadata" src="' + escAttr(resolveAsset(target.split('#')[0])) + '" data-asset="' + escAttr(assetName(target)) + '" title="' + escAttr(alias || target) + '"></' + media + '>';
    if (PDF_RE.test(target.split('#')[0])) {
      return '<div class="markdown-embed pdf-embed" data-href="' + escAttr(target) + '"><div class="markdown-embed-title">' + flIcon('pdf', 15) + ' ' + esc(alias || target.split('#')[0].split('/').pop()) +
        (/#page=\d+/i.test(target) ? ' · ' + esc(target.split('#page=')[1]) + '쪽' : '') + ' <span class="pdf-embed-open">열기</span></div></div>';
    }
    const hash = target.indexOf('#');
    const note = hash < 0 ? target : target.slice(0, hash);
    const path = resolve(note);
    if (!path || embedDepth > 1) {
      return '<span class="embed is-unresolved" data-href="' + escAttr(target) + '">' + esc(target) + '</span>';
    }
    if (isLockedNote(path) && !unlocked.has(path)) return '<div class="markdown-embed is-locked" data-href="' + escAttr(target) + '"><div class="markdown-embed-title">' + esc(alias || baseName(path)) + '</div><div class="markdown-embed-content locked-msg">' + flIcon('lock', 15) + '<span>잠긴 노트입니다.</span></div></div>';
    let text = noteText(path);
    if (hash >= 0) text = sectionOf(text, target.slice(hash + 1));
    embedDepth++;
    let body;
    try {
      body = within(path, () => { const html = md.render(text, { resolve: linkResolve, embed: renderEmbed, embedded: true }); return /<img/i.test(html) ? sanitize(html) : html; });
    } finally { embedDepth--; }
    return '<div class="markdown-embed" data-href="' + escAttr(target) + '"><div class="markdown-embed-title">' + esc(alias || baseName(path)) +
      '</div><div class="markdown-embed-content">' + body + '</div></div>';
  }
  // [[노트#제목]] → 그 제목부터 같은 수준의 다음 제목 전까지
  function sectionOf(text, heading) {
    const lines = text.split('\n');
    if (heading.startsWith('^')) {
      const id = heading.slice(1);
      const l = lines.find((x) => new RegExp('\\s\\^' + id.replace(/[^\w-]/g, '') + '\\s*$').test(x));
      return l ? l.replace(/\s\^[\w-]+\s*$/, '') : '';
    }
    const start = lines.findIndex((l) => { const m = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l); return m && normName(m[2]) === normName(heading); });
    if (start < 0) return text;
    const level = /^ {0,3}(#{1,6})/.exec(lines[start])[1].length;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) { const m = /^ {0,3}(#{1,6})\s/.exec(lines[i]); if (m && m[1].length <= level) { end = i; break; } }
    return lines.slice(start, end).join('\n');
  }
  // 코드 블록 구문 강조를 미리 받아 둔다 → 끝나면 다시 그린다
  function warmCode(text) {
    if (!editorLib) return Promise.resolve(false);
    const jobs = [];
    // 파서로 코드 블록을 찾는다 (인용문·콜아웃·목록 안의 코드 블록도)
    let tokens;
    try { tokens = mdExport.parse(text, {}); } catch (e) { return Promise.resolve(false); }
    for (const t of tokens) {
      if (t.type !== 'fence') continue;
      const lang = (t.info || '').trim().split(/\s+/)[0];
      if (!lang) continue;
      const key = lang + '\n' + t.content;
      if (codeCache.has(key)) continue;
      codeCache.set(key, '');
      jobs.push(editorLib.highlightCode(t.content, lang).then((html) => { codeCache.set(key, html || ''); }).catch(() => {}));
    }
    if (codeCache.size > 500) codeCache.clear();
    return jobs.length ? Promise.all(jobs).then(() => true) : Promise.resolve(false);
  }

  /* ------------------------------------------------------------------
   * 편집기 (CodeMirror 6 · 라이브 프리뷰)
   * ------------------------------------------------------------------ */
  const editorOpts = {
    parent: el.editorHost,
    livePreview: settings.livePreview !== false,
    placeholder: '여기에 쓰기 시작하세요…',
    resolveLink: (name) => !!linkResolve(name),
    resolveImage: resolveAsset,
    // 라이브 프리뷰 위젯은 커서가 움직일 때마다 다시 만들어지므로, 같은 입력이면 결과를 다시 쓴다
    renderEmbed: (target, alias) => {
      const path = resolve(target.split('#')[0]);
      const stamp = path && files.get(path) ? files.get(path).mtime : 0;
      return memo('e', target + '|' + alias + '|' + stamp + '|' + folderOf(baseNote() || ''), () => sanitize(renderEmbed(target, alias)));
    },
    renderMath: (tex, display, doc) => {
      // = 로 끝난 수식은 노트의 정의에 따라 답이 달라지므로, 보이는 정의까지 열쇠에 넣는다
      if (!/(=|\\approx)\s*$/.test(tex)) return memo(display ? 'M' : 'm', tex, () => renderMath(tex, display));
      const sc = calcScopeOf(doc), built = sc && sc.get();
      return memo(display ? 'M' : 'm', tex + '\u0001' + (built ? built.key(tex) : ''), () => renderMath(tex, display, sc));
    },
    renderProperties: (src) => {
      const mode = settings.propertiesView || 'visible';
      if (mode === 'source') return '';
      const fm = fmOf(src);
      if (!fm) return '';
      return memo('p', mode + '\u0000' + src, () => mode === 'hidden'
        ? '<div class="fl-properties is-collapsed"><div class="fl-properties-title">속성 ' + fm.entries.length + '개 (숨김 · 누르면 편집)</div></div>'
        : sanitize(FluoriteSyntax.renderProperties(fm, { resolve: linkResolve })));
    },
    fillDrawn: (root) => fillMermaid(root),
    renderInline: (src) => memo('i', hereKey(src), () => sanitize(md.renderInline(src, { resolve: linkResolve }))),
    renderBlock: (src) => memo('b', hereKey(src), () => sanitize(md.render(src, { resolve: linkResolve, embed: renderEmbed }))),
    highlightColor: FluoriteSyntax.highlightColor,
    calloutInfo: FluoriteSyntax.calloutInfo,
    calloutIcon: FluoriteSyntax.calloutIconSvg,
    noteNames: () => Array.from(files.keys()).filter((p) => !isExcluded(p)).map(baseName),
    linkTargets,
    noteHeadings: (name) => headingsOf(name ? resolve(name) : current),
    noteBlocks: (name) => blocksOf(name ? resolve(name) : current),
    tags: () => allTags(),
    fuzzy: (q, t) => fuzzy(q, t), byWords: (q, t) => byWords(q, t),
    textChanges: FluoriteText.changes,
    autoPair: settings.autoPair !== false,
    lineNumbers: !!settings.lineNumbers,
    indent: settings.indent || 'tab',
    autocomplete: settings.autocomplete !== false,
    spellcheck: !!settings.spellcheck,
    tables: settings.tables !== false,
    tableGrid: settings.tableGrid !== false,
    showMenu: (x, y, items) => showMenu(x, y, items),
    plannerItems: (grid, r) => plannerMenuItems({ model: grid.model, row: r == null || r < 1 ? null : r - 1, apply: (fn, focus) => grid.edit(fn, focus), grid }),
    onChange: (path, text) => edited(path, text, sideEditor),
    onLink({ type, target, newTab: nt }) {
      if (type === 'internal') navigate(target, { newTab: nt || !!settings.linkNewTab });
      else openExternal(target);
    },
    onTag: (tag) => showTag(tag),
    // / 명령에 띄울 명령들 (서식·노트·편집기 쪽)
    slashCommands: () => commands.filter((c) => (['서식', '노트', '편집기', '북마크', '내보내기'].includes(c.group) || c.id === 'planner:insert') && (!c.when || c.when()) &&
      !['editor:hide-keyboard', 'editor:undo', 'editor:redo', 'editor:complete', 'note:save', 'editor:indent', 'editor:outdent'].includes(c.id))
      .sort((a, z) => (a.group === '서식' ? 0 : 1) - (z.group === '서식' ? 0 : 1)),
    runCommand: (id) => runCommand(id),
    onFiles: (list, pos, pasted) => attachFiles(list, pos, pasted),
    // 글자를 고르거나 풀면 상태 표시줄의 단어·글자 수를 고른 부분 기준으로 (잦은 호출은 묶는다)
    onSelection: (() => { let t = 0, was = false; return (r) => { const now = !r.empty; if (!now && !was) return; was = now; clearTimeout(t); t = setTimeout(renderStatus, 120); }; })()
  };
  // 편집기에서 글이 바뀌었다 (주 창 · 옆 창이 같이 쓴다). other: 그 노트를 기억하고 있을 수 있는 다른 편집기
  function edited(path, text, other) {
    const f = files.get(path);
    if (!f) return;
    if (other) other.replaceText(path, text);
    noteSeen();
    if (unlocked.has(path)) lockedEdit(path, text);
    else {
      if (f.content !== text) { noteHistory.beforeEdit(path, f.content); studyLog.record(path, f.content, text); }
      const hadDef = TEX_DEF_RE.test(f.content);
      f.content = text;
      f.mtime = Date.now(); stamp(f);
      scheduleSave(path);
      if ((text.startsWith('---') || aliasSig.has(path)) && aliasesOf(text).join('\n') !== (aliasSig.get(path) || '')) rebuildIndex();
      // 수식 정의를 고치는 중이면 잠시 뒤 보관함의 정의를 다시 모은다
      if (hadDef || TEX_DEF_RE.test(text)) { clearTimeout(texDefTimer); texDefTimer = setTimeout(() => { if (refreshTexMacros()) { editor.refresh && editor.refresh(); if (sideState) scheduleSide(); } }, 900); }
      if (path === current && (!!rain) !== MATRIX_RE.test(text)) updateRain();
    }
    if (path === current) schedulePreview();
    if (sideState && sideState.path === path) scheduleSide();
  }
  const editor = editorLib.create(editorOpts);
  const isShut = (path) => isLockedNote(path) && !unlocked.has(path);
  keepPlaceOf([el.editorPane, el.previewPane], [el.editorPane, el.previewPane].map((x) => x.querySelector('.sizer')), () => (current && !isShut(current) ? [current, settings.mode, noteText(current)] : null), placeNow, goPlace);
  // 두 번째 편집기(화면 나누기)에도 같은 설정이 가도록
  ['setOptions', 'setLivePreview', 'setAutoPair', 'refresh'].forEach((m) => {
    const orig = editor[m];
    if (typeof orig !== 'function') return;
    editor[m] = function () { const r = orig.apply(editor, arguments); if (sideEditor && typeof sideEditor[m] === 'function') sideEditor[m].apply(sideEditor, arguments); return r; };
  });
  /* 화면을 나누었을 때 지금 글을 쓰는 쪽 – 마지막으로 누르거나 커서를 둔 창.
   *   편집기 명령(단축키 · 팔레트 · / 메뉴) · 붙여 넣기 · 템플릿은 그 창의 노트에 먹는다 (예전에는 옆 창에서 누른 Ctrl+B · Ctrl+Z 가 왼쪽 노트를 바꿨다) */
  let inSide = false;
  const ed = () => (inSide && sideEditor && sideEditor.path ? sideEditor : editor);
  const edPath = () => (ed() === editor ? current : sideEditor.path);
  const inSideEl = (n) => !!sideEl && sideEl.contains(n);
  function usePane(side) {
    if (inSide === side || (!side && !sideEl.hidden && inSideEl(document.activeElement))) return;      // 커서가 옆 창에 있으면 옆 창을 쓰는 것이다
    inSide = side;
    if (sideEl) sideEl.classList.toggle('is-active', side);
    renderStatus();
  }
  // 누른 곳 · 초점이 간 곳이 어느 창인가 (단추 · 상태 표시줄 · 사이드바 · 떠 있는 창은 쓰던 창을 바꾸지 않는다)
  document.addEventListener('focusin', (e) => {
    if (inSideEl(e.target)) usePane(true); else if (inSide && el.view.contains(e.target)) usePane(false);
  });
  document.addEventListener('mousedown', (e) => {
    if (inSideEl(e.target)) usePane(true); else if (inSide && e.target.closest('#view, .tab-bar')) setTimeout(() => usePane(false), 0);      // 초점이 옮겨 간 뒤에
  }, true);
  const run = (name, ...args) => ed().run(name, ...args);
  // 렌더 결과 기억 (오래된 것부터 지운다)
  function memo(kind, key, make) {
    const k = kind + '\u0000' + key;
    if (memoMap.has(k)) return memoMap.get(k);
    const v = make();
    memoMap.set(k, v);
    if (memoMap.size > 800) memoMap.delete(memoMap.keys().next().value);
    return v;
  }

  /* 자동완성 자료 */
  function linkTargets(embed) {
    const count = new Map();
    for (const p of files.keys()) { const b = baseName(p).toLowerCase(); count.set(b, (count.get(b) || 0) + 1); }
    const recent = new Map(recentPaths().map((p, i) => [p, i]));
    // 최근에 연 순서, 지금 쓰는 노트 자신은 맨 뒤 (자동완성은 filter:false 라 이 순서 그대로 보인다)
    const notes = Array.from(files.keys()).sort((a, b) => (a === current) - (b === current) || (recent.get(a) ?? 1e9) - (recent.get(b) ?? 1e9)).map((p) => ({
      label: count.get(baseName(p).toLowerCase()) > 1 ? p.replace(/\.(md|markdown)$/i, '') : baseName(p),
      detail: folderOf(p), type: 'text'
    }));
    for (const [p, f] of files) for (const a of aliasesOf(f.content)) notes.push({ label: a, detail: '별칭 → ' + baseName(p), type: 'text' });
    if (!embed || !vault.assets) return notes;
    const assets = Array.from(vault.assets.keys()).map((p) => ({ label: p.split('/').pop(), detail: folderOf(p), type: 'variable' }));
    return assets.concat(notes);
  }
  function codeFree(text) {
    // 코드 블록 안의 # 줄은 제목이 아니다
    //  %% 주석 %% 과 $$ 수식 $$ 안도 (줄 수는 그대로 둔다)
    const blank = (m) => m.replace(/[^\n]/g, ' ');
    return text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, blank)
      .replace(/^ {0,3}%%[\s\S]*?%%/gm, blank)
      .replace(/^ {0,3}\$\$[ \t]*\n[\s\S]*?\$\$/gm, blank);
  }
  function headingsOf(path) {
    if (!path || !files.has(path)) return [];
    const out = [];
    // 속성(YAML 머리말)의 # 주석 줄은 제목이 아니다
    codeFree(noteText(path).replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*$/m, (m, off) => (off === 0 ? m.replace(/[^\n]/g, ' ') : m))).split('\n').forEach((l, line) => {
      const m = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
      if (m && m[2]) out.push({ level: m[1].length, text: m[2], line });
    });
    return out;
  }
  function blocksOf(path) {
    if (!path || !files.has(path)) return [];
    const out = [];
    noteText(path).split('\n').forEach((l) => {
      const m = /\s\^([A-Za-z0-9-]+)\s*$/.exec(l);
      if (m) out.push({ id: m[1], text: l.slice(0, m.index).replace(/^[\s>*+-]+/, '').slice(0, 40) });
    });
    return out;
  }
  function openExternal(url) {
    if (url && typeof url === 'object') url = url.baseVal || '';     // SVG 안의 <a> 는 href 가 문자열이 아니다
    url = String(url || '').trim();
    if (!url || /^(javascript|vbscript|data):/i.test(url.replace(/[\s\u0000-\u001f]/g, ''))) return;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
    window.open(url, '_blank', 'noopener');
  }

  /* ------------------------------------------------------------------
   * 미리보기
   * ------------------------------------------------------------------ */
  let outline = [];
  function sanitize(html) { return sanitizeTemplate(html).innerHTML; }
  // 정리한 조각 그대로 – 문자열로 바꿨다 다시 읽지 않아 긴 문서의 읽기 보기가 빨라진다
  function sanitizeTemplate(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    // SVG 의 animate · set 은 href 를 javascript: 로 바꿀 수 있어 뺀다
    t.content.querySelectorAll('script,iframe,object,embed,style,link,meta,base,form,animate,set,animateMotion,animateTransform,discard').forEach((n) => n.remove());
    t.content.querySelectorAll('*').forEach((n) => {
      for (const a of Array.from(n.attributes)) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on')) n.removeAttribute(a.name);
        else if (/^(href|src|xlink:href|action|formaction|srcset)$/.test(name)) {
          const val = a.value.replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
          if (/^(javascript|vbscript):/.test(val) || (val.startsWith('data:') && !(n.tagName === 'IMG' && val.startsWith('data:image/')))) n.removeAttribute(a.name);
        }
      }
      // 보관함 안의 그림은 실제 위치로
      if (n.tagName === 'IMG' && n.getAttribute('src') && !/^(https?:|data:|blob:|file:)/i.test(n.getAttribute('src'))) {
        const src = n.getAttribute('src'), hit = findAsset(src);
        if (hit && !n.dataset.asset) n.dataset.asset = hit;
        n.setAttribute('src', resolveAsset(src));
      }
    });
    return t;
  }

  // 긴 문서에서 읽기 화면이 안 보일 때의 개요 – 전체를 파싱하지 않고 제목 줄만 (코드 블록 · 수식 블록 · 속성 안은 빼고)
  function quickOutline(text) {
    const out = [];
    // `코드` 안은 글자 그대로, 나머지는 서식 기호를 뺀다 (읽기 보기의 개요와 같게)
    const strip = (t) => t.replace(/\s+#+\s*$/, '').split(/(`+[^`]*?`+)/).map((part, i) => (i % 2 ? part.replace(/^`+\s?|\s?`+$/g, '') : stripFmt(part))).join('').trim();
    const stripFmt = (t) => t.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\{([^{}|]+)\|[^{}]*\}/g, '$1').replace(/(\*\*|__|==|~~|\*|`)/g, '');
    const lines = codeFree(text.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*$/m, (m, off) => (off === 0 ? m.replace(/[^\n]/g, ' ') : m))).split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const m = /^ {0,3}(?:>\s?)*(#{1,6})[ \t]+(.*)$/.exec(l);
      if (m && m[2].trim()) { out.push({ level: m[1].length, text: strip(m[2]), line: i }); continue; }
      // 밑줄 제목 (글 줄 + === / ---)
      if (i > 0 && /^ {0,3}(=+|-+)[ \t]*$/.test(l) && lines[i - 1].trim() && !/^ {0,3}([-*+]|\d+[.)]|>|#|\|)/.test(lines[i - 1]) && (l.trim()[0] === '=' || l.trim().length >= 2)) {
        out.push({ level: l.trim()[0] === '=' ? 1 : 2, text: strip(lines[i - 1]), line: i - 1 });
      }
    }
    return out;
  }
  function renderPreview() {
    updateRain();
    if (!current) return;
    const text = noteText(current);
    if (!previewVisible() && text.length > 100000) {
      outline = quickOutline(text);
      renderRight();
      return;
    }
    const env = { resolve: linkResolve, embed: renderEmbed, properties: settings.propertiesView || 'visible' };
    const tokens = md.parse(text, env);
    outline = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'heading_open' && t.map) {
        const inl = tokens[i + 1];
        const txt = (inl.children || []).filter((c) => /text|code_inline|fl_ruby|fl_wikilink/.test(c.type))
          .map((c) => c.type === 'fl_ruby' ? (c.meta.text || c.meta.base) : c.type === 'fl_wikilink' ? (c.meta.alias || c.meta.target) : c.content).join('');
        outline.push({ level: +t.tag.slice(1), text: txt.trim() || inl.content, line: t.map[0] });
      }
    }
    if (previewVisible()) {
      el.preview.replaceChildren(sanitizeTemplate(md.renderer.render(tokens, md.options, env)).content);
      // 긴 문서: 화면 밖 블록은 배치 · 그리기를 미룬다 (수천 개 블록을 한꺼번에 배치하느라 몇 초씩 멈추던 것)
      el.preview.classList.toggle('is-long', el.preview.childElementCount > 300);
      dressPreview(el.preview);
      if (pfind && !pfind.bar.hidden) previewFindRun(false);
      // 강조가 아직 없는 코드 블록은 받아서 다시 그린다
      const path = current;
      if (settings.foldHeadings !== false) addHeadingFolds();
      warmCode(text).then((changed) => { if (changed && path === current) renderPreview(); });
    }
    renderRight();
  }
  // 그린 글에 덧붙이는 것: 코드 블록의 복사 단추 · 계획표 표시 (주 창 · 옆 창)
  function dressPreview(root) {
    $$('.fl-code', root).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'fl-code-copy';
      btn.textContent = '복사';
      b.appendChild(btn);
    });
    plannerDecorate(root);
  }
  /* ```mermaid 다이어그램 – mermaid(5MB 남짓)는 다이어그램이 처음 보일 때만 불러온다 */
  let mermaidLoad = null, mermaidTheme = '', mermaidSeq = 0;
  const mermaidCache = new Map();          // "테마\n원문" → SVG
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (!mermaidLoad) {
      mermaidLoad = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = 'js/vendor/mermaid.min.js';
        sc.onload = () => (window.mermaid ? resolve(window.mermaid) : reject(new Error('mermaid 가 없습니다')));
        sc.onerror = () => { mermaidLoad = null; reject(new Error('다이어그램 도구를 불러오지 못했습니다')); };
        document.head.appendChild(sc);
      });
    }
    return mermaidLoad;
  }
  function mermaidInit(m, theme) {
    if (mermaidTheme === theme) return;
    // htmlLabels 를 끄면 글자가 순수 SVG 라서 그림(PNG)으로 바꿔 Word 에 넣을 수 있다
    m.initialize({ startOnLoad: false, theme, securityLevel: 'strict', htmlLabels: false, flowchart: { htmlLabels: false }, fontFamily: getComputedStyle(document.body).fontFamily });
    mermaidTheme = theme;
  }
  async function mermaidSvg(src, theme) {
    const key = theme + '\n' + src;
    if (mermaidCache.has(key)) return mermaidCache.get(key);
    const m = await loadMermaid();
    mermaidInit(m, theme);
    const id = 'fl-mm-' + (++mermaidSeq);
    try {
      const { svg } = await m.render(id, src);
      if (mermaidCache.size > 80) mermaidCache.clear();
      mermaidCache.set(key, svg);
      return svg;
    } finally { const junk = document.getElementById('d' + id); if (junk) junk.remove(); }
  }
  let mermaidBusy = false, mermaidAgain = false;
  const mermaidNow = () => (document.documentElement.dataset.theme === 'light' ? 'default' : 'dark');
  const mermaidSource = (box) => { const e = box.querySelector('.fl-mermaid-src'); return e ? e.textContent : box.dataset.src || ''; };
  // 한 번 그려 본 다이어그램은 바로 채운다 (원문이 한 프레임 보였다가 높이가 바뀌면 굴리던 글이 흔들린다)
  function fillMermaid(root) {
    for (const box of root.querySelectorAll('.fl-mermaid:not([data-done])')) {
      const src = mermaidSource(box), svg = mermaidCache.get(mermaidNow() + '\n' + src);
      if (!svg) continue;
      box.dataset.done = '1'; box.dataset.src = src; box.innerHTML = svg; box.classList.add('is-drawn');
    }
  }
  async function drawMermaid() {
    if (mermaidBusy) { mermaidAgain = true; return; }
    mermaidBusy = true;
    try {
      const theme = mermaidNow();
      for (const box of $$('.fl-mermaid:not([data-done])')) {
        box.dataset.done = '1';
        const src = mermaidSource(box);
        box.dataset.src = src;
        try {
          const svg = await mermaidSvg(src, theme);
          if (!box.dataset.done) continue;                 // 그리는 사이 테마가 바뀌었다 – 아래에서 다시 그린다
          box.innerHTML = svg; box.classList.add('is-drawn');
        } catch (e) {
          box.innerHTML = '<div class="fl-mermaid-error">다이어그램을 그리지 못했습니다: ' + esc(String(e.message || e).split('\n')[0]) + '</div><pre class="fl-mermaid-src">' + esc(src) + '</pre>';
        }
      }
    } finally {
      mermaidBusy = false;
      if (mermaidAgain) { mermaidAgain = false; drawMermaid(); }
    }
  }
  // 읽기 보기·라이브 프리뷰·떠 보기 어디서든 다이어그램 자리가 생기면 그린다
  let mermaidRaf = 0;
  //  (문서 전체를 매번 찾지 않고, 새로 붙은 노드 안에서만 – 긴 문서를 칠 때 프레임마다 전체를 찾느라 느려졌다)
  new MutationObserver((records) => {
    if (mermaidRaf) return;
    let found = false;
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType === 1 && (n.classList.contains('fl-mermaid') || (n.firstElementChild && n.querySelector('.fl-mermaid')))) { found = true; break; }
      }
      if (found) break;
    }
    if (!found) return;
    if (mermaidCache.size) { fillMermaid(document); if (!document.querySelector('.fl-mermaid:not([data-done])')) return; }
    mermaidRaf = requestAnimationFrame(() => { mermaidRaf = 0; if (document.querySelector('.fl-mermaid:not([data-done])')) drawMermaid(); });
  }).observe(document.body, { childList: true, subtree: true });
  // 테마를 바꾸면 다시 그린다
  function redrawMermaid() {
    $$('.fl-mermaid[data-done]').forEach((box) => {
      const src = box.dataset.src || '';
      box.removeAttribute('data-done');
      box.classList.remove('is-drawn');
      box.innerHTML = '<pre class="fl-mermaid-src">' + esc(src) + '</pre>';
    });
    drawMermaid();                       // 위의 지켜보기는 새로 붙은 자리만 본다 – 여기서 부르지 않아 테마를 바꾸면 모두 원문으로 남았다
  }

  /* 내보내기용 그림: 다이어그램은 밝은 테마 SVG 로, Word·한글에는 PNG 그림으로 */
  function svgToPng(svgEl) {
    return new Promise((resolve) => {
      try {
        const vb = (svgEl.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
        let w = vb.length === 4 ? vb[2] : parseFloat(svgEl.getAttribute('width')) || 600;
        let h = vb.length === 4 ? vb[3] : parseFloat(svgEl.getAttribute('height')) || 400;
        const scale = Math.min(1, 900 / w);
        w = Math.round(w * scale); h = Math.round(h * scale);
        const clone = svgEl.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', w); clone.setAttribute('height', h);
        clone.removeAttribute('style');
        // currentColor 는 그림 밖에서 정해지므로 짙은 회색으로 박아 둔다
        const xml = new XMLSerializer().serializeToString(clone).replace(/currentColor/g, '#333333').replace(/var\(--bg-primary, (#[0-9a-f]+)\)/gi, '$1');
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = w * 2; c.height = h * 2;
            const g = c.getContext('2d');
            g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
            g.drawImage(img, 0, 0, c.width, c.height);
            resolve({ src: c.toDataURL('image/png'), w, h });
          } catch (e) { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
      } catch (e) { resolve(null); }
    });
  }
  async function exportDiagrams(html, raster) {
    if (!/fl-mermaid|fl-graph/.test(html)) return html;
    const t = document.createElement('template');
    t.innerHTML = html;
    for (const box of t.content.querySelectorAll('.fl-mermaid')) {
      const src = (box.querySelector('.fl-mermaid-src') || box).textContent;
      try { box.innerHTML = await mermaidSvg(src, 'default'); box.classList.add('is-drawn'); }
      catch (e) { /* 그리지 못하면 원문 그대로 */ }
    }
    if (raster) {
      // 바깥 문서에서 크기를 재야 하므로 잠깐 화면 밖에 붙인다
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;color:#333';
      host.appendChild(t.content.cloneNode(true));
      document.body.appendChild(host);
      try {
        const live = host.querySelectorAll('.fl-mermaid svg, .fl-graph svg');
        const dead = t.content.querySelectorAll('.fl-mermaid svg, .fl-graph svg');
        for (let i = 0; i < live.length; i++) {
          const png = await svgToPng(live[i]);
          const label = live[i].getAttribute('aria-label') || (live[i].closest('.fl-mermaid') ? '다이어그램' : '그래프');
          if (!png) { dead[i].replaceWith(document.createTextNode('[' + label + ']')); continue; }
          const img = document.createElement('img');
          img.src = png.src; img.width = png.w; img.height = png.h; img.alt = label;
          dead[i].replaceWith(img);
        }
      } finally { host.remove(); }
    }
    mermaidTheme = '';   // 화면용 테마로 다시 맞추게
    return t.innerHTML;
  }

  // 읽기 보기 제목 접기 (Obsidian 의 Fold heading) – 접은 제목은 노트마다 기억
  const foldedHeads = new Map();         // 경로 → Set('수준|제목')
  const headKey = (h) => h.tagName + '|' + h.textContent.trim();
  function addHeadingFolds() {
    const set = foldedHeads.get(current) || new Set();
    for (const h of el.preview.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6')) {
      const btn = document.createElement('span');
      btn.className = 'heading-fold';
      btn.setAttribute('role', 'button');
      btn.setAttribute('aria-label', '접기');
      h.prepend(btn);
      h.classList.toggle('is-folded', set.has(headKey(h)));
    }
    applyHeadingFolds();
  }
  function applyHeadingFolds() {
    const kids = Array.from(el.preview.children);
    kids.forEach((k) => k.classList.remove('fl-fold-hidden'));
    for (let i = 0; i < kids.length; i++) {
      const h = kids[i];
      if (!/^H[1-6]$/.test(h.tagName) || !h.classList.contains('is-folded')) continue;
      const lv = +h.tagName[1];
      for (let j = i + 1; j < kids.length; j++) {
        if (/^H[1-6]$/.test(kids[j].tagName) && +kids[j].tagName[1] <= lv) break;
        kids[j].classList.add('fl-fold-hidden');
      }
    }
  }
  function toggleHeadingFold(h, on) {
    const set = foldedHeads.get(current) || new Set();
    const k = headKey(h);
    const fold = on == null ? !set.has(k) : on;
    if (fold) set.add(k); else set.delete(k);
    foldedHeads.set(current, set);
    h.classList.toggle('is-folded', fold);
  }
  // 접고 펼 때: 새로 보이는 것은 내려오며 나타나고, 감출 것은 짧게 사라진 뒤 감춘다
  function toggleHeadingFoldAnimated(h) {
    const kids = Array.from(el.preview.children);
    const before = new Set(kids.filter((k) => k.classList.contains('fl-fold-hidden')));
    toggleHeadingFold(h);
    applyHeadingFolds();
    if (!animOn()) return;
    const hiding = kids.filter((k) => k.classList.contains('fl-fold-hidden') && !before.has(k));
    kids.filter((k) => before.has(k) && !k.classList.contains('fl-fold-hidden')).forEach((k) => flash(k, 'fl-unfolding', 220));
    if (!hiding.length) return;
    hiding.forEach((k) => { k.classList.remove('fl-fold-hidden'); k.classList.add('fl-folding'); });
    setTimeout(() => { hiding.forEach((k) => k.classList.remove('fl-folding')); applyHeadingFolds(); }, 110);
  }
  function foldAllHeadings(on) {
    for (const h of el.preview.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6')) toggleHeadingFold(h, on);
    applyHeadingFolds();
  }

  /* ```matrix – 노트에 matrix 코드 블록이 있으면 편집기 뒤로 초록 글자가 비처럼 내린다 (숨은 기능) */
  const MATRIX_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*matrix[ \t]*$/im;
  let rain = null;
  function updateRain() {
    const want = !!current && files.has(current) && MATRIX_RE.test(noteText(current)) && !document.hidden;
    if (want && !rain) rain = startRain();
    else if (!want && rain) { rain.stop(); rain = null; }
  }
  function startRain() {
    const host = el.view;
    const cv = document.createElement('canvas');
    cv.className = 'matrix-rain';
    host.prepend(cv);
    document.body.classList.add('matrix-on');
    const ctx = cv.getContext('2d');
    const CH = '01ΣπλΔ∫∂√∞≈∑∏e2718ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ'.split('');
    const fs = 15;
    let drops = [], w = 0, h = 0, raf = 0, last = 0;
    const size = () => {
      const r = host.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cols = Math.ceil(w / fs);
      drops = Array.from({ length: cols }, (_, i) => drops[i] != null ? drops[i] : Math.random() * -h / fs);
    };
    size();
    const ro = new ResizeObserver(size); ro.observe(host);
    const bg = () => getComputedStyle(document.body).getPropertyValue('--bg-primary').trim() || '#1e1e1e';
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 50) return;                            // 초당 20장이면 충분
      last = t;
      ctx.globalAlpha = 0.14; ctx.fillStyle = bg(); ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
      ctx.font = fs + 'px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      for (let i = 0; i < drops.length; i++) {
        const y = drops[i] * fs;
        ctx.fillStyle = Math.random() < 0.06 ? '#d8ffec' : '#3ddc84';
        ctx.fillText(CH[(Math.random() * CH.length) | 0], i * fs, y);
        drops[i] = y > h && Math.random() > 0.975 ? 0 : drops[i] + 1;
      }
    };
    if (animOn()) raf = requestAnimationFrame(frame);
    else { for (let k = 0; k < 60; k++) frame(k * 60); cancelAnimationFrame(raf); }   // 움직임 줄이기: 멈춘 한 장
    return { stop() { cancelAnimationFrame(raf); ro.disconnect(); cv.remove(); document.body.classList.remove('matrix-on'); } };
  }
  document.addEventListener('visibilitychange', () => updateRain());

  let previewTimer = 0;
  const schedulePreview = (ms = 120) => { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, ms); };

  const editorVisible = () => !!current && settings.mode !== 'read';
  const previewVisible = () => !!current && (settings.mode === 'read' || (settings.mode === 'split' && window.innerWidth > 900));

  /* 스크롤 동기화 / 이동 */
  function previewBlocks(root = el.preview) {
    return $$('[data-line]', root).filter((n) => n.parentElement === root || n.parentElement.classList.contains('fl-block'));
  }
  function previewTopFor(line, root = el.preview, pane = el.previewPane) {
    const blocks = previewBlocks(root);
    if (!blocks.length) return 0;
    const base = pane.getBoundingClientRect().top - pane.scrollTop;
    let prev = null, next = null;
    for (const b of blocks) {
      const l = +b.dataset.line;
      if (l <= line) prev = { l, y: b.getBoundingClientRect().top - base };
      else { next = { l, y: b.getBoundingClientRect().top - base }; break; }
    }
    if (!prev) return 0;
    if (!next) return prev.y;
    return prev.y + (next.y - prev.y) * ((line - prev.l) / (next.l - prev.l));
  }
  /* 두 화면(편집기 · 읽기 화면)의 자리 잇기: 줄 번호가 같은 블록의 위쪽끼리 짝짓고, 블록 안은 비율로 나눈다
   *   spot { line, next, part } – line 줄 블록과 다음 블록(next, 없으면 글의 끝) 사이의 part(0~1)인 곳
   *        { line, above }      – 첫 블록(line)보다 위(제목 · 속성): 첫 블록에서 올라간 거리 */
  const shownBlocks = (root) => previewBlocks(root).filter((b) => b.offsetParent);        // 접힌 제목 아래의 숨은 블록은 높이가 없다
  const lastUpTo = (n, ok) => { let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ok(m)) lo = m; else hi = m - 1; } return lo; };
  const partOf = (y, a, z) => (z > a ? Math.min(1, Math.max(0, (y - a) / (z - a))) : 0);
  function spotAmong(lines, topOf, y) {
    if (!lines.length) return null;
    if (y < topOf(0)) return { line: lines[0], above: topOf(0) - y };
    const i = lastUpTo(lines.length, (m) => topOf(m) <= y + 1), last = i + 1 >= lines.length;
    return { line: lines[i], next: last ? null : lines[i + 1], part: partOf(y, topOf(i), topOf(i + 1)) };
  }
  const previewTops = (list, pane) => {
    const base = pane.getBoundingClientRect().top - pane.scrollTop;
    return (i) => (i < list.length ? list[i].getBoundingClientRect().top : list[list.length - 1].getBoundingClientRect().bottom) - base;
  };
  // 읽기 화면의 높이 y(스크롤한 만큼 더한 값)인 곳
  function previewSpot(y = el.previewPane.scrollTop, root = el.preview, pane = el.previewPane) {
    const list = shownBlocks(root);
    return spotAmong(list.map((b) => +b.dataset.line), previewTops(list, pane), y);
  }
  // 편집기의 높이 h(글 맨 위가 0)인 곳 – 읽기 화면의 블록으로 나눈다
  function editorSpot(E, h, list = shownBlocks(el.preview)) {
    const lines = list.map((b) => +b.dataset.line);
    return spotAmong(lines, (i) => E.heightOf(i < lines.length ? lines[i] : null), h);
  }
  function previewTopOf(s, list = shownBlocks(el.preview), pane = el.previewPane) {
    const topOf = previewTops(list, pane);
    if (!s || !list.length) return 0;
    const i = lastUpTo(list.length, (m) => +list[m].dataset.line <= s.line), a = topOf(i);
    return s.above != null ? a - s.above : a + (topOf(i + 1) - a) * s.part;
  }
  // 편집기를 그곳이 창 맨 위에 오게 굴릴 scrollTop
  function editorTopOf(s, E = editor, pane = el.editorPane) {
    const a = E.heightOf(s.line), h = s.above != null ? a - s.above : a + (E.heightOf(s.next) - a) * s.part;
    return Math.max(0, pane.scrollTop + E.view.documentTop + h - pane.getBoundingClientRect().top);
  }
  // 읽기 화면을 target() 자리에 둔다. 긴 문서는 화면 밖 블록을 어림한 높이로 두었다가 화면 가까이 오면 실제 높이로 그리므로
  //  (그림 · 다이어그램도 뒤늦게 그려진다) 몇 번 다시 맞춘다. 그사이 사람이 스크롤하거나 다른 곳으로 가면 그만둔다
  const holding = new WeakMap();
  function holdScroll(pane, target, each) {
    const me = {}, stir = ['wheel', 'touchstart', 'keydown', 'mousedown'], quit = () => { if (holding.get(pane) === me) holding.delete(pane); };
    holding.set(pane, me);
    stir.forEach((t) => document.addEventListener(t, quit, { capture: true, passive: true }));
    const fix = () => {
      if (holding.get(pane) !== me || !pane.clientHeight) return;
      const t = Math.max(0, target());
      if (Math.abs(pane.scrollTop - t) > 1) pane.scrollTop = t;
      if (each) each();
    };
    fix();
    requestAnimationFrame(() => requestAnimationFrame(fix));
    [80, 200, 400, 700].forEach((ms) => setTimeout(fix, ms));
    setTimeout(() => { quit(); stir.forEach((t) => document.removeEventListener(t, quit, { capture: true })); }, 800);
  }
  let syncLock = '';
  function syncFromEditor() {
    if (settings.mode !== 'split' || syncLock === 'preview' || !previewVisible()) return;
    syncLock = 'editor';
    const pane = el.editorPane, list = shownBlocks(el.preview);
    el.previewPane.scrollTop = pane.scrollTop <= 0 ? 0 : Math.max(0, previewTopOf(editorSpot(editor, pane.getBoundingClientRect().top - editor.view.documentTop, list), list));
    clearTimeout(syncFromEditor.t);
    syncFromEditor.t = setTimeout(() => { syncLock = ''; }, 80);
  }
  function syncFromPreview() {
    if (settings.mode !== 'split' || syncLock === 'editor') return;
    syncLock = 'preview';
    const spot = el.previewPane.scrollTop < 4 ? null : previewSpot();
    el.editorPane.scrollTop = spot ? editorTopOf(spot) : 0;
    clearTimeout(syncFromPreview.t);
    syncFromPreview.t = setTimeout(() => { syncLock = ''; }, 80);
  }

  function scrollToLine(line) {
    if (previewVisible()) {
      syncLock = 'editor';
      const pane = el.previewPane, target = () => Math.max(0, previewTopFor(line) - 16);
      // 멀리 갈 때는 바로 – 긴 문서에서 부드럽게 가면 끝나지 않고, 지나는 동안 그려진 블록의 높이가 바뀌어 다른 곳에 선다
      if (Math.abs(target() - pane.scrollTop) > pane.clientHeight * 2) holdScroll(pane, target);
      else { holding.delete(pane); pane.scrollTo({ top: target(), behavior: 'smooth' }); }
      setTimeout(() => { syncLock = ''; }, 800);
    }
    if (editorVisible()) {
      editor.scrollToLine(line, true);
      if (!touchScreen()) editor.focus();
    }
  }
  function scrollToHeading(text) {
    if (text.startsWith('^') && current) {
      const id = text.slice(1).replace(/[^\w-]/g, '');
      const idx = noteText(current).split('\n').findIndex((l) => new RegExp('\\s\\^' + id + '\\s*$').test(l));
      if (idx >= 0) scrollToLine(idx);
      return;
    }
    const h = outline.find((o) => normName(o.text) === normName(text));
    if (h) scrollToLine(h.line);
  }

  /* ------------------------------------------------------------------
   * 보관함 전체 검색 (Ctrl+Shift+F)
   *   여러 단어 → 모두 들어 있는 노트,  "구절" → 그대로,  /정규식/,  tag:태그,  path:폴더
   * ------------------------------------------------------------------ */
  function parseQuery(q) {
    const out = { terms: [], tags: [], paths: [], re: null };
    const re = /"([^"]+)"|\/(.+?)\/([i]?)(?=\s|$)|(\S+)/g;
    let m;
    while ((m = re.exec(q))) {
      if (m[1]) out.terms.push(m[1].normalize('NFC').toLowerCase());
      else if (m[2]) { try { out.re = new RegExp(m[2], 'i'); } catch (e) { /* 잘못된 정규식은 무시 */ } }
      else if (/^tag:/i.test(m[4])) { const t = m[4].slice(4).replace(/^#/, '').toLowerCase(); if (t) out.tags.push(t); }
      else if (/^path:/i.test(m[4])) { const t = m[4].slice(5).toLowerCase(); if (t) out.paths.push(t); }
      else out.terms.push(m[4].normalize('NFC').toLowerCase());
    }
    return out;
  }
  function searchVault(q, limit = 200) {
    const pq = parseQuery(q);
    if (!pq.terms.length && !pq.re && !pq.tags.length && !pq.paths.length) return [];
    const hits = [];
    const recent = new Map(recentPaths().map((p, i) => [p, i]));
    const order = Array.from(files.keys()).filter((p) => !isExcluded(p)).sort((a, b) => (recent.get(a) ?? 1e9) - (recent.get(b) ?? 1e9));
    const tagged = pq.tags.map((t) => new Set(notesWithTag(t)));     // 태그마다 한 번만 센다
    for (const p of order) {
      const text = files.get(p).content;
      if (window.FluoriteLock && FluoriteLock.isLocked(text)) { if (pq.terms.length && pq.terms.every((t) => baseName(p).toLowerCase().includes(t)) && !pq.re && !pq.tags.length) hits.push({ path: p, line: null, text: '잠긴 노트 (내용은 찾지 않습니다)', locked: true }); continue; }
      const low = (baseName(p) + '\n' + text).normalize('NFC').toLowerCase();
      if (pq.paths.some((x) => !p.toLowerCase().includes(x))) continue;
      if (tagged.some((set) => !set.has(p))) continue;
      if (pq.terms.some((t) => !low.includes(t))) continue;
      if (pq.re && !pq.re.test(text) && !pq.re.test(baseName(p))) continue;
      // 맞는 줄 (없으면 이름만 맞은 것)
      const lines = text.split('\n');
      const lineHits = [];
      lines.forEach((l, i) => {
        const ll = l.normalize('NFC').toLowerCase();
        if ((pq.terms.length && pq.terms.some((t) => ll.includes(t))) || (pq.re && pq.re.test(l))) lineHits.push(i);
      });
      if (!lineHits.length) hits.push({ path: p, line: null, text: lines.find((l) => l.trim()) || '' });
      lineHits.slice(0, 5).forEach((i) => hits.push({ path: p, line: i, text: lines[i], more: lineHits.length > 5 && i === lineHits[4] ? lineHits.length - 5 : 0 }));
      if (hits.length >= limit) break;
    }
    return hits.map((h) => Object.assign(h, { pq }));
  }
  // 글에서 맞는 곳들 [[시작, 끝)…] – NFD(맥) 글 · 정규식도. 겹치면 하나로
  function hitSpans(raw, pq) {
    const spans = [], f = foldText(raw);
    for (const t of pq.terms) for (let i = f.s.indexOf(t); t && i >= 0; i = f.s.indexOf(t, i + t.length)) spans.push(f.at ? [f.at[i][0], f.at[i + t.length - 1][1]] : [i, i + t.length]);
    if (pq.re) { const re = new RegExp(pq.re.source, 'gi'); for (let m; (m = re.exec(raw)) && spans.length < 200;) { if (m[0]) spans.push([m.index, m.index + m[0].length]); else re.lastIndex++; } }
    const out = [];
    for (const [a, z] of spans.sort((x, y) => x[0] - y[0] || y[1] - x[1])) { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], z); else out.push([a, z]); }
    return out;
  }
  function snippetHtml(line, pq) {
    const s = line.trim(), spans = hitSpans(s, pq);
    let from = 0, to = s.length;
    if (s.length > 160) { from = Math.max(0, (spans.length ? spans[0][0] : 0) - 40); to = Math.min(s.length, from + 160); }
    // 글자를 둘로 쪼개지 않는다 (이모지의 반쪽은 깨진 글자로 보인다)
    if (/[\uDC00-\uDFFF]/.test(s[from] || '')) from++;
    if (/[\uDC00-\uDFFF]/.test(s[to] || '')) to++;
    let html = from > 0 ? '…' : '', at = from;
    for (const [a, z] of spans) {
      if (z <= from || a >= to) continue;
      const x = Math.max(a, from), y = Math.min(z, to);
      html += esc(s.slice(at, x)) + '<span class="s-hit">' + esc(s.slice(x, y)) + '</span>'; at = y;
    }
    return html + esc(s.slice(at, to)) + (to < s.length ? '…' : '');
  }
  function openSearch(initial) {
    // 지난 검색어를 골라 둔 채로 연다 – 휴대폰에서 다시 치지 않게 (치면 바뀐다)
    let last = '';
    try { last = sessionStorage.getItem('fl-last-search') || ''; } catch (e) { /* 그대로 */ }
    modal.open({
      placeholder: '보관함 전체 검색…  (여러 단어, "구절", /정규식/, tag:태그, path:폴더)',
      value: initial || last,
      selectAll: true,
      emptyText: '찾는 내용이 있는 노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['Ctrl ↵', '새 탭'], ['esc', '닫기']],
      items: (q) => {
        const hits = searchVault(q);
        return hits.map((h) => ({
          html: esc(baseName(h.path)) + (folderOf(h.path) ? ' <span class="s-group s-where">' + esc(folderOf(h.path)) + '</span>' : ''),
          note: (h.line != null ? '<span class="s-line">' + (h.line + 1) + '</span> ' : '') + snippetHtml(h.text, h.pq) + (h.more ? ' <span class="s-group">… ' + h.more + '줄 더</span>' : ''),
          icon: h.locked ? 'lock' : 'file',
          keepFocus: touchScreen(),          // 손가락 화면: 창을 닫으며 편집기에 초점을 돌려주면 키보드가 올라와 찾은 곳을 덮는다
          run: (e) => {
            if (touchScreen() && document.activeElement && document.activeElement.blur) document.activeElement.blur();
            try { sessionStorage.setItem('fl-last-search', q); } catch (err) { /* 그대로 */ }
            open(h.path, { line: h.line, newTab: !!(e && (e.ctrlKey || e.metaKey)) });
            if (h.line != null) setTimeout(() => flashHits(h.line, h.pq.terms.concat(h.pq.re ? hitSpans(h.text, h.pq).map(([a, z]) => h.text.slice(a, z)) : [])), 250);
          }
        }));
      }
    });
  }
  /* 찾은 낱말을 잠깐 칠한다 – 검색 결과를 눌러 그 줄로 갔을 때 어디인지 보이게
   *   CSS Highlight API(글자 모양을 바꾸지 않는 칠)로, 없으면 그 줄 전체를 잠깐 */
  const canHighlight = () => typeof CSS !== 'undefined' && !!CSS.highlights && typeof Highlight === 'function';
  // 문단 · 목록 칸 · 표 칸 같은 블록마다 글자 노드를 이어 붙여 찾는다 – 노드마다 찾으면 “**굵은** 글자” 처럼 서식이 섞인 글을 못 찾는다
  const FIND_BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, pre, blockquote, summary, figcaption, div, .cm-line';
  // NFD(맥) 글: 글자 뭉치마다 NFC 로 모으고, 모은 글자가 원래 어디였는지 기억한다
  function foldText(raw) {
    const low = raw.toLowerCase();
    if (low.length === raw.length && raw.normalize('NFC') === raw) return { s: low, at: null };
    let out = ''; const at = [];
    const re = /[^\u0300-\u036f\u1160-\u11ff][\u0300-\u036f\u1160-\u11ff]*|[\u0300-\u036f\u1160-\u11ff]+/g;
    for (let m; (m = re.exec(raw));) {
      const c = m[0].normalize('NFC').toLowerCase();
      for (let i = 0; i < c.length; i++) at.push([m.index, m.index + m[0].length]);
      out += c;
    }
    return { s: out, at };
  }
  function textRanges(root, terms, limit = 1000) {
    const out = [];
    const want = [...new Set(terms.map((t) => t.normalize('NFC').toLowerCase()).filter(Boolean))];
    if (!root || !want.length) return out;
    let parts = [], text = '', block = null;
    const spot = (i, end) => {            // 이어 붙인 글의 i 번째 → (글자 노드, 자리)
      let lo = 0, hi = parts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (parts[mid].from <= i) lo = mid; else hi = mid - 1; }
      const q = parts[lo], k = i - q.from;
      return [q.node, q.at ? q.at[k][end ? 1 : 0] : k + (end ? 1 : 0)];
    };
    const flushBlock = () => {
      for (const t of want) {
        for (let i = text.indexOf(t); i >= 0 && out.length < limit; i = text.indexOf(t, i + t.length)) {
          const r = document.createRange(), a = spot(i, false), z = spot(i + t.length - 1, true);
          r.setStart(a[0], a[1]); r.setEnd(z[0], z[1]); out.push(r);
        }
      }
      parts = []; text = '';
    };
    const add = (n) => { const f = foldText(n.nodeValue); if (!f.s) return; parts.push({ node: n, from: text.length, at: f.at }); text += f.s; };
    const readings = [];                  // 루비의 읽기(rt)는 본문 사이에 끼지 않게 따로 찾는다
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (n.matches('.katex-mathml, script, style, .preview-find, .heading-fold, rp')) return NodeFilter.FILTER_REJECT;
        if (n.localName === 'rt') { readings.push(n); return NodeFilter.FILTER_REJECT; }
        return n.localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    for (let n = tw.nextNode(); n && out.length < limit; n = tw.nextNode()) {
      if (n.nodeType === 1) { flushBlock(); continue; }                 // <br> 은 줄을 나눈다
      const b = n.parentElement && n.parentElement.closest(FIND_BLOCK);
      if (b !== block) { flushBlock(); block = b; }
      add(n);
    }
    flushBlock();
    for (const rt of readings) {
      if (out.length >= limit) break;
      for (const n of rt.childNodes) if (n.nodeType === 3) add(n);
      flushBlock();
    }
    return out.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
  }
  let hitTimer = 0;
  function flashHits(line, terms) {
    let box = null;
    if (previewVisible() && !editorVisible()) {
      const blocks = previewBlocks();
      for (const b of blocks) { if (+b.dataset.line <= line) box = b; else break; }
    } else if (editor.view) {
      try {
        const v = editor.view, pos = v.state.doc.line(Math.min(line + 1, v.state.doc.lines)).from;
        const at = v.domAtPos(pos).node;
        box = (at.nodeType === 1 ? at : at.parentElement).closest('.cm-line');
      } catch (e) { box = null; }
    }
    if (!box) return;
    const ranges = canHighlight() ? textRanges(box, terms) : [];
    clearTimeout(hitTimer);
    if (ranges.length) {
      CSS.highlights.set('fl-hit', new Highlight(...ranges));
      hitTimer = setTimeout(() => CSS.highlights.delete('fl-hit'), 2600);
    } else {
      box.classList.add('is-flash');
      hitTimer = setTimeout(() => box.classList.remove('is-flash'), 1400);
    }
  }

  /* 읽기 보기에서 찾기 – 편집 화면은 CodeMirror 찾기 막대, 읽기 보기(휴대폰에서 많이 쓴다)에는 없었다 */
  let pfind = null;
  const FIND_MAX = 5000;
  function openPreviewFind() {
    if (!pfind) {
      const bar = document.createElement('div');
      bar.className = 'preview-find';
      bar.hidden = true;
      bar.innerHTML = '<input class="preview-find-input" type="search" placeholder="이 노트에서 찾기" enterkeyhint="search" autocomplete="off" spellcheck="false" aria-label="이 노트에서 찾기">' +
        '<span class="preview-find-count" aria-live="polite"></span>' +
        '<button class="icon-btn" data-pf="prev" title="이전 (Shift+Enter)" aria-label="이전">' + flIcon('arrow-up', 16) + '</button>' +
        '<button class="icon-btn" data-pf="next" title="다음 (Enter)" aria-label="다음">' + flIcon('arrow-down', 16) + '</button>' +
        '<button class="icon-btn" data-pf="close" title="닫기 (Esc)" aria-label="닫기">' + flIcon('x', 16) + '</button>';
      el.previewPane.querySelector('.sizer').prepend(bar);
      pfind = { bar, input: bar.querySelector('input'), count: bar.querySelector('.preview-find-count'), ranges: [], i: 0 };
      pfind.input.addEventListener('input', () => previewFindRun(true));
      pfind.input.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); previewFindStep(e.shiftKey ? -1 : 1); }
        else if (e.key === 'Escape') { e.preventDefault(); closePreviewFind(); }
      });
      bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });   // 휴대폰: 단추를 눌러도 키보드가 닫히지 않게
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pf]');
        if (!b) return;
        if (b.dataset.pf === 'close') closePreviewFind(); else previewFindStep(b.dataset.pf === 'prev' ? -1 : 1);
      });
    }
    pfind.bar.hidden = false;
    const sel = String(getSelection() || '').trim();
    if (sel && sel.length < 80 && !sel.includes('\n')) pfind.input.value = sel;
    pfind.input.focus(); pfind.input.select();
    previewFindRun(true);
  }
  function previewFindRun(reset) {
    if (!pfind || pfind.bar.hidden) return;
    const q = pfind.input.value.trim();
    pfind.ranges = q ? textRanges(el.preview, [q], FIND_MAX) : [];
    if (reset) {
      pfind.i = firstShown(pfind.ranges);
    } else pfind.i = Math.min(pfind.i, Math.max(0, pfind.ranges.length - 1));
    previewFindShow(reset);
  }
  function previewFindStep(d) {
    if (!pfind || !pfind.ranges.length) return;
    pfind.i = (pfind.i + d + pfind.ranges.length) % pfind.ranges.length;
    previewFindShow(true);
  }
  // 지금 화면에 보이는 곳부터의 첫 번째 (접힌 제목 · 콜아웃 속은 건너뛴다 – 다음으로 넘기면 펼쳐서 간다)
  //   찾은 곳마다 자리를 재지 않는다: 긴 문서는 화면 밖 블록의 배치를 미뤄 두어(content-visibility), 재는 만큼 배치를 새로 해 몇 초가 걸렸다
  function firstShown(ranges) {
    const top = el.previewPane.getBoundingClientRect().top + 40;
    const at = Array.from(el.preview.children).find((k) => { const r = k.getBoundingClientRect(); return r.height && r.bottom > top; });
    const open = (r) => { const e = r.startContainer.parentElement; return !e.closest('.fl-fold-hidden, details:not([open]) > :not(summary)'); };
    let first = -1;
    for (let i = 0; i < ranges.length; i++) {
      const node = ranges[i].startContainer;
      const inside = at && at.contains(node);
      const after = at && (inside || (at.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (after || first < 0) {
        if (!open(ranges[i])) continue;
        if (first < 0) first = i;
        if (after && (!inside || ranges[i].getBoundingClientRect().top >= top)) return i;
      }
    }
    return Math.max(0, first);
  }
  // 접힌 콜아웃 · 접힌 제목 속이면 펼친다
  function revealInPreview(node) {
    const from = node.nodeType === 1 ? node : node.parentElement;
    for (let d = from && from.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) d.open = true;
    const top = Array.from(el.preview.children).find((k) => k.contains(from));
    if (!top || !top.classList.contains('fl-fold-hidden')) return;
    let lv = 7;                                          // 위로 올라가며 이 자리를 접고 있는 제목만
    for (let h = top; h && lv > 1; h = h.previousElementSibling) {
      if (!/^H[1-6]$/.test(h.tagName) || h === top && !h.classList.contains('fl-fold-hidden')) continue;
      const l = +h.tagName[1];
      if (h !== top && l < lv && h.classList.contains('is-folded')) toggleHeadingFold(h, false);
      lv = Math.min(lv, l);
    }
    applyHeadingFolds();
  }
  function previewFindShow(scroll) {
    const n = pfind.ranges.length, q = pfind.input.value.trim();
    pfind.count.textContent = !q ? '' : n ? (pfind.i + 1) + ' / ' + n + (n >= FIND_MAX ? '+' : '') : '없음';
    pfind.bar.classList.toggle('is-none', !!q && !n);
    if (canHighlight()) {
      if (n) { CSS.highlights.set('fl-find', new Highlight(...pfind.ranges)); CSS.highlights.set('fl-find-cur', new Highlight(pfind.ranges[pfind.i])); }
      else { CSS.highlights.delete('fl-find'); CSS.highlights.delete('fl-find-cur'); }
    }
    if (!n || !scroll) return;
    if (!pfind.ranges[pfind.i].getBoundingClientRect().height) revealInPreview(pfind.ranges[pfind.i].startContainer);
    const r = pfind.ranges[pfind.i].getBoundingClientRect(), pr = el.previewPane.getBoundingClientRect();
    const barH = pfind.bar.offsetHeight + 12;
    if (r.top < pr.top + barH || r.bottom > pr.bottom - 20) el.previewPane.scrollTop += r.top - pr.top - Math.max(barH, el.previewPane.clientHeight / 3);
    if (!canHighlight()) { const b = pfind.ranges[pfind.i].startContainer.parentElement; b.classList.add('is-flash'); setTimeout(() => b.classList.remove('is-flash'), 1200); }
  }
  function closePreviewFind() {
    if (!pfind) return;
    pfind.bar.hidden = true;
    pfind.ranges = [];
    if (canHighlight()) { CSS.highlights.delete('fl-find'); CSS.highlights.delete('fl-find-cur'); }
  }

  /* ------------------------------------------------------------------
   * 그래프 보기 – 노트(점)와 링크(선)
   * ------------------------------------------------------------------ */
  const graphPos = new Map();      // 경로 → {x, y} (다시 열어도 자리를 기억)
  let graph = null;
  function graphData() {
    const ids = Array.from(files.keys()).filter((p) => !isExcluded(p));
    const edges = new Set();
    const add = (a, b) => { if (a && b && a !== b) edges.add(a < b ? a + '\u0000' + b : b + '\u0000' + a); };
    for (const p of ids) {
      const text = files.get(p).content;
      for (const m of text.matchAll(/!?\[\[([^\[\]\n|#]+)(?:[#|][^\[\]\n]*)?\]\]/g)) add(p, resolve(m[1]));
      for (const m of text.matchAll(/\]\(<?([^)\s>]+?\.(?:md|markdown))>?(?:\s+"[^"]*")?\)/g)) {
        let dec; try { dec = decodeURI(m[1]); } catch (e) { continue; }
        const t = resolveRel(folderOf(p), dec);
        if (files.has(t)) add(p, t);
      }
    }
    let nodes = ids;
    let links = Array.from(edges).map((k) => k.split('\u0000'));
    if (settings.graphLocal && current) {
      const keep = new Set([current]);
      for (let depth = 0; depth < 2; depth++) for (const [a, b] of links) { if (keep.has(a)) keep.add(b); else if (keep.has(b)) keep.add(a); }
      nodes = ids.filter((p) => keep.has(p));
      links = links.filter(([a, b]) => keep.has(a) && keep.has(b));
    }
    return { nodes, links };
  }
  function openGraph() {
    closeGraph();
    const wrap = document.createElement('div');
    wrap.className = 'graph-view';
    wrap.innerHTML = '<div class="graph-bar"><span class="graph-title">' + flIcon('graph', 16) + ' 그래프 보기</span>' +
      '<label class="graph-opt"><input type="checkbox" class="graph-local"' + (settings.graphLocal ? ' checked' : '') + '> 지금 노트 주변만</label>' +
      '<span class="graph-count"></span><button class="icon-btn graph-close" title="닫기 (Esc)">' + flIcon('x', 16) + '</button></div><canvas></canvas>' +
      '<div class="graph-hint">끌어서 움직이기 · 휠로 확대 · 누르면 열기 (Ctrl+클릭: 새 탭)</div>';
    const uiFont = getComputedStyle(document.documentElement).getPropertyValue('--font-interface').trim();
    el.view.appendChild(wrap);
    const canvas = wrap.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const { nodes, links } = graphData();
    wrap.querySelector('.graph-count').textContent = '노트 ' + nodes.length + ' · 링크 ' + links.length;
    const deg = new Map(nodes.map((p) => [p, 0]));
    links.forEach(([a, b]) => { deg.set(a, deg.get(a) + 1); deg.set(b, deg.get(b) + 1); });
    const N = nodes.map((p, i) => {
      const saved = graphPos.get(p);
      const ang = i * 2.399963, r = 30 * Math.sqrt(i + 1);       // 해바라기 배치로 시작
      return { p, name: baseName(p), x: saved ? saved.x : Math.cos(ang) * r, y: saved ? saved.y : Math.sin(ang) * r, vx: 0, vy: 0, deg: deg.get(p), r: 4 + Math.sqrt(deg.get(p)) * 2 };
    });
    // 이름표: 아주 긴 이름은 줄여서(그 점을 가리키면 다 보인다). 늘 보이는 이름의 폭은 화면에 맞출 때 쓴다
    const tagAll = N.length < 40;
    ctx.font = '12px ' + uiFont;
    N.forEach((n) => { n.tag = n.name.length > 28 ? n.name.slice(0, 27) + '…' : n.name; n.half = tagAll || n.p === current ? ctx.measureText(n.tag).width / 2 : 0; });
    const byPath = new Map(N.map((n) => [n.p, n]));
    const L = links.map(([a, b]) => [byPath.get(a), byPath.get(b)]);
    const neighbors = new Map(N.map((n) => [n, new Set()]));
    L.forEach(([a, b]) => { neighbors.get(a).add(b); neighbors.get(b).add(a); });
    const view = { k: 1, x: 0, y: 0 };
    let alpha = 1, hover = null, drag = null, moved = false, raf = 0, drawn = '', fitView = () => {};
    const cs = getComputedStyle(document.documentElement);
    const col = (v) => cs.getPropertyValue(v).trim();
    const colors = { edge: col('--border-focus'), node: col('--text-faint'), cur: col('--accent'), text: col('--text-muted'), hi: col('--text-accent') };

    function size() {
      const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = r.width * dpr; canvas.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!view.x && !view.y) { view.x = r.width / 2; view.y = r.height / 2; }
    }
    function tick() {
      if (alpha > 0.005 || drag) {
        const a = Math.max(alpha, drag ? 0.3 : 0);
        for (let i = 0; i < N.length; i++) {
          const u = N[i];
          for (let j = i + 1; j < N.length; j++) {
            const v = N[j];
            let dx = u.x - v.x, dy = u.y - v.y, d2 = dx * dx + dy * dy || 0.01;
            if (d2 > 160000) continue;
            const f = 900 * a / d2;
            u.vx += dx * f; u.vy += dy * f; v.vx -= dx * f; v.vy -= dy * f;
          }
          const g = u.deg ? 0.008 : 0.03;          // 링크 없는 노트는 더 세게 가운데로 (멀리 밀려나지 않게)
          u.vx -= u.x * g * a; u.vy -= u.y * g * a;
        }
        for (const [u, v] of L) {
          const dx = v.x - u.x, dy = v.y - u.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
          const f = (d - 80) * 0.05 * a / d;
          u.vx += dx * f; u.vy += dy * f; v.vx -= dx * f; v.vy -= dy * f;
        }
        for (const n of N) {
          if (n === drag) { n.vx = n.vy = 0; continue; }
          n.vx *= 0.6; n.vy *= 0.6; n.x += n.vx; n.y += n.vy;
        }
        alpha *= 0.985;
        if (alpha > 0.02) fitView();
        drawn = '';
      }
      // 다 자리 잡은 뒤에는 달라진 것이 있을 때만 다시 그린다 (열어 두기만 해도 계속 그려 배터리를 썼다)
      const now = [view.k, view.x, view.y, hover && hover.p, canvas.width, canvas.height, current].join('|');
      if (now !== drawn) { draw(); drawn = alpha > 0.005 || drag ? '' : now; }
      raf = requestAnimationFrame(tick);
    }
    function draw() {
      const w = canvas.width / (window.devicePixelRatio || 1), h = canvas.height / (window.devicePixelRatio || 1);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(view.x, view.y); ctx.scale(view.k, view.k);
      const focus = hover || drag;
      const near = focus ? neighbors.get(focus) : null;
      ctx.lineWidth = 1 / view.k;
      for (const [u, v] of L) {
        const lit = focus && (u === focus || v === focus);
        ctx.strokeStyle = lit ? colors.hi : colors.edge;
        ctx.globalAlpha = focus && !lit ? 0.25 : 0.8;
        ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(v.x, v.y); ctx.stroke();
      }
      for (const n of N) {
        const lit = !focus || n === focus || near.has(n);
        ctx.globalAlpha = lit ? 1 : 0.3;
        ctx.fillStyle = n.p === current ? colors.cur : n === focus ? colors.hi : colors.node;
        if (settings.pixelMode) {
          const r = n.r * 1.7;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(pixelSprite(), n.x - r, n.y - r, r * 2, r * 2);
          if (n.p === current || n === focus) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5 / view.k; ctx.strokeRect(n.x - r - 2 / view.k, n.y - r - 2 / view.k, r * 2 + 4 / view.k, r * 2 + 4 / view.k); }
        } else { ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.font = 12 / view.k + 'px ' + uiFont;
      ctx.textAlign = 'center';
      for (const n of N) {
        const show = n === focus || (near && near.has(n)) || view.k > 1.1 || n.p === current || tagAll;
        if (!show) continue;
        ctx.globalAlpha = !focus || n === focus || near.has(n) ? 1 : 0.3;
        ctx.fillStyle = n === focus ? colors.hi : colors.text;
        ctx.fillText(n === focus ? n.name : n.tag, n.x, n.y + n.r + 13 / view.k);
      }
      ctx.restore();
    }
    const toWorld = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };
    const pick = (e) => { const q = toWorld(e), slop = (e.pointerType === 'touch' ? 14 : 6) / view.k; let best = null, bd = Infinity; for (const n of N) { const d = Math.hypot(n.x - q.x, n.y - q.y); if (d < n.r + slop && d < bd) { best = n; bd = d; } } return best; };
    // 마우스 · 손가락 모두 포인터 이벤트로 – 예전에는 mousedown/move 만 들어 휴대폰에서 끌기 · 옮기기 · 확대가 안 됐다
    //   한 손가락(마우스): 점 끌기 · 바탕 끌어 옮기기 · 짧게 누르면 열기, 두 손가락: 벌리고 오므려 확대 · 축소
    let panFrom = null, downAt = null, pinch = null, userMoved = false;
    const pts = new Map();
    const zoomAt = (mx, my, k2) => { k2 = Math.min(4, Math.max(0.15, k2)); view.x = mx - (mx - view.x) * k2 / view.k; view.y = my - (my - view.y) * k2 / view.k; view.k = k2; };
    const pinchState = () => {
      const [a, b] = [...pts.values()], r = canvas.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 그대로 */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { drag = null; panFrom = null; moved = true; pinch = pinchState(); return; }
      if (pts.size > 2) return;
      moved = false; downAt = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      const n = pick(e);
      if (n) { drag = n; alpha = Math.max(alpha, 0.3); } else panFrom = { x: e.clientX - view.x, y: e.clientY - view.y };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const q = pinchState();
        view.x += q.mx - pinch.mx; view.y += q.my - pinch.my;          // 두 손가락 가운데를 따라 옮기고
        zoomAt(q.mx, q.my, view.k * q.d / pinch.d);                     // 벌린 만큼 확대
        pinch = q; userMoved = true; return;
      }
      if (downAt && !moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < (downAt.touch ? 8 : 3)) return;   // 손가락 떨림은 누름으로
      if (drag) { const q = toWorld(e); drag.x = q.x; drag.y = q.y; moved = true; userMoved = true; }
      else if (panFrom) { view.x = e.clientX - panFrom.x; view.y = e.clientY - panFrom.y; moved = true; userMoved = true; }
      else if (e.pointerType === 'mouse') { hover = pick(e); canvas.style.cursor = hover ? 'pointer' : 'grab'; }
    });
    const up = (e) => {
      const had = pts.delete(e.pointerId);
      if (pinch) {
        if (pts.size < 2) pinch = null;
        if (pts.size === 1) { const [a] = [...pts.values()]; panFrom = { x: a.x - view.x, y: a.y - view.y }; }   // 남은 손가락으로 이어서 옮기기
        else panFrom = null;
        return;
      }
      if (had && e.type === 'pointerup' && drag && !moved) { const p = drag.p; const nt = e.ctrlKey || e.metaKey; closeGraph(); open(p, { newTab: nt }); return; }
      drag = null; panFrom = null; downAt = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !drag) hover = null; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, view.k * Math.exp(-e.deltaY * 0.0015));
      userMoved = true;
    }, { passive: false });
    // 처음 자리 잡는 동안에는 모든 점(+이름)이 화면에 들어오게 맞춘다 (줄이기만) – 좁은 휴대폰에서 점 · 이름이 화면 밖으로 나갔다
    fitView = () => {
      if (userMoved || !N.length) return;
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      // 이름은 줄여도 크기가 그대로라, 배율마다 차지하는 자리를 새로 잰다
      const box = (k) => {
        const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
        for (const n of N) {
          const x = n.x * k, y = n.y * k, rr = n.r * k, w = Math.max(n.half, rr);
          b.x0 = Math.min(b.x0, x - w); b.x1 = Math.max(b.x1, x + w); b.y0 = Math.min(b.y0, y - rr - 4); b.y1 = Math.max(b.y1, y + rr + 18);
        }
        return b;
      };
      const fits = (b) => b.x1 - b.x0 <= r.width - 24 && b.y1 - b.y0 <= r.height - 24;
      let k = 1;
      if (!fits(box(1))) { let hi = 1; k = 0.15; for (let i = 0; i < 10; i++) { const m = (k + hi) / 2; if (fits(box(m))) k = m; else hi = m; } }
      const b = box(k);
      view.k = k; view.x = r.width / 2 - (b.x0 + b.x1) / 2; view.y = r.height / 2 - (b.y0 + b.y1) / 2;
    };
    wrap.querySelector('.graph-close').addEventListener('click', closeGraph);
    wrap.querySelector('.graph-local').addEventListener('change', (e) => { settings.graphLocal = e.target.checked; saveSettings(); openGraph(); graph.wrap.querySelector('.graph-local').focus(); });
    const ro = new ResizeObserver(size);
    ro.observe(canvas);
    size();
    raf = requestAnimationFrame(tick);
    graph = { wrap, stop() { cancelAnimationFrame(raf); ro.disconnect(); N.forEach((n) => graphPos.set(n.p, { x: n.x, y: n.y })); }, nodes: N, view };
    enterLayer(wrap);
  }
  let pixelCanvas = null;
  function pixelSprite() {
    if (pixelCanvas) return pixelCanvas;
    pixelCanvas = document.createElement('canvas');
    pixelCanvas.width = pixelCanvas.height = 8;
    const c = pixelCanvas.getContext('2d');
    PIXEL_GEM.forEach((row, y) => row.split('').forEach((ch, x) => { if (PIXEL_COLORS[ch]) { c.fillStyle = PIXEL_COLORS[ch]; c.fillRect(x, y, 1, 1); } }));
    return pixelCanvas;
  }
  function closeGraph() {
    if (!graph) return;
    const { wrap } = graph;
    graph.stop();
    wrap.remove();
    graph = null;
    leaveLayer(wrap);
  }
  window.addEventListener('keydown', (e) => { if (graph && e.key === 'Escape' && topLayer() === graph.wrap) { e.preventDefault(); closeGraph(); } }, true);

  /* 태그 – 같은 태그가 있는 노트 목록 */
  // 노트의 태그 (본문 #태그 + 속성 tags). 코드 안은 빼고, 대소문자만 다른 것은 하나로. 값은 처음 나온 표기
  const HTML_TAG = /<!--[\s\S]*?-->|<[a-z][a-z0-9-]*(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/gi;
  function noteTags(content) {
    const found = new Map();
    const add = (t) => { t = t.replace(/^#/, '').replace(/\/+$/, ''); if (t && !/^\d+$/.test(t) && !found.has(t.toLowerCase())) found.set(t.toLowerCase(), t); };
    const body = content.startsWith('---') ? content.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '') : content;
    // HTML 태그 안의 것은 태그가 아니다 (style="color: #44cf6e" 의 색 값이 태그 목록에 끼던 것)
    outsideCode(body.replace(/%%[\s\S]*?%%/g, ''), (part) => { part = part.replace(HTML_TAG, ''); const re = /(^|\s)#([\p{L}\p{N}_\/-]+)/gu; let m; while ((m = re.exec(part))) add(m[2]); return part; });
    propTagsOf(content).forEach(add);
    return found;
  }
  // tag 가 있는 노트 – #과목 을 고르면 #과목/수학 같은 하위 태그가 있는 노트도 (Obsidian 과 같게)
  function notesWithTag(tag) {
    const low = tag.replace(/^#/, '').toLowerCase();
    return Array.from(files.keys()).filter((p) => { if (isExcluded(p)) return false; for (const k of noteTags(files.get(p).content).keys()) if (k === low || k.startsWith(low + '/')) return true; return false; });
  }
  function showTag(tag) {
    const list = notesWithTag(tag);
    modal.open({
      placeholder: '#' + tag + ' 태그가 있는 노트 ' + list.length + '개',
      readOnly: false,
      emptyText: '이 태그가 있는 노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['Ctrl ↵', '새 탭'], ['esc', '닫기']],
      items: (q) => list.filter((p) => !q.trim() || fuzzy(q, baseName(p))).map((p) => ({
        html: esc(baseName(p)), note: folderOf(p) ? esc(folderOf(p)) + ' /' : '', icon: 'file',
        run: (e) => open(p, { newTab: !!(e && (e.ctrlKey || e.metaKey)) })
      }))
    });
  }
  // 모든 태그와 그 태그가 있는 노트 수
  function allTags() {
    const counts = new Map(), shown = new Map();
    for (const [p, f] of files) if (!isExcluded(p)) for (const [k, t] of noteTags(f.content)) { counts.set(k, (counts.get(k) || 0) + 1); if (!shown.has(k)) shown.set(k, t); }
    return Array.from(counts).map(([k, n]) => [shown.get(k), n]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
  }
  function openTags() {
    const tagsList = allTags();
    modal.open({
      placeholder: '태그 검색…',
      emptyText: '태그가 없습니다. 본문에 #태그 를 써 보세요.',
      help: [['↑ ↓', '이동'], ['↵', '노트 보기'], ['esc', '닫기']],
      items: (q) => tagsList.map(([tagName, n]) => ({ tagName, n, m: q.trim() ? fuzzy(q, tagName) : { idx: [] } }))
        .filter((x) => x.m).map((x) => ({
          html: '#' + markHits(x.tagName, x.m.idx), aux: '<span class="s-badge">' + x.n + '</span>', icon: 'hash',
          run: () => setTimeout(() => showTag(x.tagName), 0)
        }))
    });
  }

  /* ------------------------------------------------------------------
   * 화면 그리기
   * ------------------------------------------------------------------ */
  function renderAll() {
    renderTabs();
    renderTree();
    renderHeader();
    renderView();
    renderPreview();
    renderStatus();
    renderSide();
  }

  function renderView() {
    el.view.dataset.mode = settings.mode;
    requestAnimationFrame(sizeTitle);
    el.view.classList.toggle('is-empty', !current);
    el.view.classList.toggle('full-width', !settings.readable);
    applyCss();
    el.app.classList.toggle('no-left', !settings.left);
    el.app.classList.toggle('no-right', !settings.right);
    $$('button[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === settings.mode));
  }

  function renderHeader() {
    if (!current) { el.crumb.innerHTML = ''; }
    else {
      const parts = current.replace(/\.(md|markdown)$/i, '').split('/');
      el.crumb.innerHTML = parts.map((p, i) => '<span class="' + (i === parts.length - 1 ? 'leaf' : '') + '">' + esc(p) + '</span>')
        .join('<span class="sep">/</span>');
    }
    const h = tab().history;
    $('[data-cmd="nav:back"]').disabled = h.i <= 0;
    $('[data-cmd="nav:forward"]').disabled = h.i >= h.stack.length - 1;
    el.vaultName.innerHTML = flIcon('vault', 15) + '<span>' + esc(vault.name) + '</span>' + flIcon('collapse', 14);
    const t = (current ? baseName(current) + ' - ' : '') + vault.name + ' - Fluorite';
    document.title = t;
    $('#titlebar-text').textContent = t;
  }

  // 파일 목록에서 마지막으로 누른 노트·폴더 – 목록에 포커스가 있을 때 Delete 키로 지운다
  let treeTarget = null;     // { path } 또는 { folder }
  function markTreeTarget() {
    el.tree.querySelectorAll('.tree-item.is-target').forEach((n) => n.classList.remove('is-target'));
    if (!treeTarget) return;
    const n = treeTarget.path != null ? el.tree.querySelector('.tree-item[data-path="' + CSS.escape(treeTarget.path) + '"]')
      : el.tree.querySelector('.tree-item[data-folder="' + CSS.escape(treeTarget.folder) + '"]');
    if (n) n.classList.add('is-target');
  }
  function renderTree() {
    const root = { folders: new Map(), files: [] };
    for (const p of files.keys()) {
      const parts = p.split('/');
      let node = root;
      let acc = '';
      for (let i = 0; i < parts.length - 1; i++) {
        acc = acc ? acc + '/' + parts[i] : parts[i];
        if (!node.folders.has(parts[i])) node.folders.set(parts[i], { path: acc, folders: new Map(), files: [] });
        node = node.folders.get(parts[i]);
      }
      node.files.push(p);
    }
    for (const fp of emptyTreeFolders()) {
      let node = root, acc = '';
      for (const part of fp.split('/')) {
        acc = acc ? acc + '/' + part : part;
        if (!node.folders.has(part)) node.folders.set(part, { path: acc, folders: new Map(), files: [] });
        node = node.folders.get(part);
      }
    }
    const collapsed = new Set(settings.collapsed);
    const cmp = treeCollator.compare;
    // 휴대폰: 끌기 대신 길게 누르기 → 메뉴(다른 폴더로 옮기기). 둘이 같은 몸짓(길게 누르기)을 두고 다퉜다
    //   (아이패드 같은 큰 손가락 화면은 화면 안 끌어 놓기가 되므로 그대로 둔다)
    const treeDrag0 = isPhone() && touchScreen() ? 'false' : 'true';
    const draw = (node, depth) => {
      let html = '';
      Array.from(node.folders.keys()).sort(cmp).forEach((name) => {
        const f = node.folders.get(name);
        const isOpen = !collapsed.has(f.path);
        const fst = treeStyleOf(f.path, true);
        html += '<div class="tree-item is-folder' + (isOpen ? ' is-open' : '') + '" role="treeitem" draggable="' + treeDrag0 + '" style="--depth:' + depth +
          '" data-folder="' + escAttr(f.path) + '"' + (fst && fst.c ? ' data-tc="' + fst.c + '"' : '') + '>' + flIcon('chevron', 14).replace('svg-icon', 'svg-icon chev') +
          (fst && fst.i ? '<span class="tree-icon">' + flIcon(fst.i, 14) + '</span>' : '') +
          '<span class="name">' + esc(name) + '</span></div>';
        if (isOpen) html += '<div class="tree-children" style="--depth:' + depth + '">' + draw(f, depth + 1) + '</div>';
      });
      const fs = settings.fileSort || 'name';
      const mt = (x) => (files.get(x) || {}).mtime || 0;
      node.files.sort((a, b) => fs === 'name-desc' ? cmp(baseName(b), baseName(a)) : fs === 'mtime' ? mt(b) - mt(a) : fs === 'mtime-asc' ? mt(a) - mt(b) : cmp(baseName(a), baseName(b))).forEach((p) => {
        const pst = treeStyleOf(p, false);
        html += '<div class="tree-item is-file" role="treeitem" draggable="' + treeDrag0 + '" style="--depth:' + depth +
          '" data-path="' + escAttr(p) + '" title="' + escAttr(p) + '"' + (pst && pst.c ? ' data-tc="' + pst.c + '"' : '') + '>' + (pst && pst.i ? '<span class="tree-icon">' + flIcon(pst.i, 14) + '</span>' : '') + '<span class="name">' + esc(baseName(p)) + '</span>' + (isLockedNote(p) ? '<span class="tree-lock" title="잠긴 노트" aria-label="잠긴 노트">' + flIcon('lock', 12) + '</span>' : '') + '</div>';
      });
      return html;
    };
    const html = files.size || root.folders.size ? draw(root, 0) : '<div class="tree-empty">노트가 없습니다.<br>새 노트를 만들어 보세요.</div>';
    // 목록이 그대로면(노트를 열거나 글을 고칠 때 등) DOM 을 다시 만들지 않는다 – 노트가 수천 개면 다시 만들고 배치를 다시 계산하는 데 수십~수백 ms 씩 걸렸다
    if (el.tree._html !== html || !el.tree.firstChild) { el.tree.innerHTML = html; el.tree._html = html; el.tree._active = null; }
    // 지금 노트 표시는 따로 (목록 HTML 에 넣으면 노트를 열 때마다 목록 전체를 다시 그려야 한다)
    const act = current ? el.tree.querySelector('.tree-item.is-file[data-path="' + CSS.escape(current) + '"]') : null;
    if (el.tree._active !== act) {
      el.tree.querySelectorAll('.tree-item.is-active').forEach((n) => n.classList.remove('is-active'));
      if (act) act.classList.add('is-active');
      el.tree._active = act;
    }
    markTreeTarget();
  }
  const treeCollator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });   // localeCompare(…, 옵션) 은 부를 때마다 비교기를 새로 만들어 느렸다

  function renderRight() {
    $$('[data-rtab]').forEach((b) => b.classList.toggle('is-active', b.dataset.rtab === settings.rightTab));
    if (settings.rightTab !== 'outline') el.rpane._olKey = null;
    if (settings.rightTab === 'bookmarks') { renderBookmarks(); return; }
    if (!current) { el.rpane._olKey = null; el.rpane.innerHTML = '<div class="pane-empty">열린 노트가 없습니다.</div>'; return; }
    if (settings.rightTab === 'outgoing') { renderOutgoing(); return; }
    if (settings.rightTab === 'outline') {
      if (!outline.length) { el.rpane._olKey = null; el.rpane.innerHTML = '<div class="pane-title">개요</div><div class="pane-empty">제목(#)이 없습니다.</div>'; return; }
      // 제목(수준 · 글)이 그대로면 줄 번호만 고친다 – 제목이 수천 개인 긴 문서에서 칠 때마다 목록 전체를 다시 그리면 화면 배치가 수십 ms 씩 걸린다
      const key = current + '\u0003' + outline.map((o) => o.level + '\u0001' + o.text).join('\u0002');
      const items = el.rpane._olKey === key ? el.rpane.querySelectorAll('.outline-item') : null;
      if (items && items.length === outline.length) {
        outline.forEach((o, i) => { if (items[i].dataset.line !== String(o.line)) items[i].dataset.line = o.line; });
        return;
      }
      el.rpane._olKey = key;
      const min = Math.min(...outline.map((o) => o.level));
      el.rpane.innerHTML = '<div class="pane-title">개요</div>' + outline.map((o) =>
        '<button class="outline-item lvl-' + (o.level - min) + '" style="--lvl:' + (o.level - min) + '" data-line="' + o.line + '">' + esc(o.text) + '</button>').join('');
    } else {
      el.rpane._olKey = null;
      const links = backlinks();
      el.rpane.innerHTML = '<div class="pane-title"><span>백링크</span><span>' + links.length + '</span></div>' +
        (links.length ? links.map((b) =>
          '<div class="backlink" data-path="' + escAttr(b.path) + '" data-line="' + b.line + '"><div class="backlink-name">' + flIcon('file', 13) +
          esc(baseName(b.path)) + '</div><div class="backlink-snippet">' + b.snippet + '</div></div>').join('')
          : '<div class="pane-empty">이 노트를 [[링크]]하는 노트가 없습니다.</div>') +
        '<details class="unlinked"' + (settings.unlinkedOpen ? ' open' : '') + '><summary>링크되지 않은 언급</summary><div class="unlinked-list"></div></details>';
      if (settings.unlinkedOpen) fillUnlinked();
    }
  }

  /* 나가는 링크 (Obsidian Outgoing links) – 이 노트가 가리키는 노트, 아직 없는 노트 */
  function outgoingLinks(path) {
    const text = codeFree(files.get(path).content);
    const found = new Map(), missing = new Map();
    const add = (target, embed) => {
      if (embed && FluoriteSyntax.IMAGE_EXT.test(target.split('#')[0])) return;
      const note = target.split('#')[0].trim();
      if (!note) return;
      const p = resolve(note);
      if (p) { if (p !== path && !found.has(p)) found.set(p, target); }
      else if (!missing.has(normName(note))) missing.set(normName(note), note);
    };
    for (const m of text.matchAll(/(!?)\[\[([^\[\]\n|]+)(?:\|[^\[\]\n]*)?\]\]/g)) add(m[2].trim(), !!m[1]);
    for (const m of text.matchAll(/\]\(<?([^)\s>]+?\.(?:md|markdown))>?(?:\s+"[^"]*")?\)/g)) {
      let dec; try { dec = decodeURI(m[1]); } catch (e) { continue; }
      const t = resolveRel(folderOf(path), dec);
      if (t && files.has(t) && t !== path && !found.has(t)) found.set(t, t);
    }
    return { found: Array.from(found), missing: Array.from(missing.values()) };
  }
  function renderOutgoing() {
    const { found, missing } = outgoingLinks(current);
    el.rpane.innerHTML = '<div class="pane-title"><span>나가는 링크</span><span>' + found.length + '</span></div>' +
      (found.length ? found.map(([p, t]) => '<div class="outlink" data-href="' + escAttr(t) + '">' + flIcon('file', 13) + '<span>' + esc(baseName(p)) + '</span>' +
        (t.includes('#') ? '<span class="outlink-sub">› ' + esc(t.slice(t.indexOf('#') + 1)) + '</span>' : '') + '</div>').join('')
        : '<div class="pane-empty">이 노트에는 다른 노트로 가는 링크가 없습니다.</div>') +
      (missing.length ? '<div class="pane-title"><span>아직 없는 노트</span><span>' + missing.length + '</span></div>' +
        missing.map((n) => '<div class="outlink is-unresolved" data-href="' + escAttr(n) + '" title="누르면 새로 만듭니다">' + flIcon('file-plus', 13) + '<span>' + esc(n) + '</span></div>').join('') : '');
  }

  /* 링크되지 않은 언급 (Obsidian Unlinked mentions) – 이 노트 이름(별칭)이 글자로만 나오는 곳 */
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function unlinkedMentions() {
    if (!current) return [];
    const names = [baseName(current)].concat(aliasesOf(files.get(current).content)).filter((n) => n.trim().length >= 2);
    if (!names.length) return [];
    const re = new RegExp('(^|[^\\p{L}\\p{N}_])(' + names.map(escRe).sort((a, b) => b.length - a.length).join('|') + ')', 'giu');
    const out = [];
    for (const [p, f] of files) {
      if (p === current || isExcluded(p)) continue;
      let code = false;
      const fm = fmOf(f.content);
      f.content.split('\n').forEach((line, i) => {
        if (fm && i <= fm.endLine) return;
        if (/^\s{0,3}(```|~~~)/.test(line)) { code = !code; return; }
        if (code || out.length >= 200) return;
        // [[링크]], `코드`, [글](주소), 주소 안은 빼고 찾는다
        const masked = line.replace(/!?\[\[[^\]]*\]\]|`[^`]*`|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g, (m) => ' '.repeat(m.length));
        re.lastIndex = 0;
        const m = re.exec(masked);
        if (!m) return;
        const at = m.index + m[1].length, len = m[2].length;
        const a = Math.max(0, at - 40), z = Math.min(line.length, at + len + 60);
        out.push({ path: p, line: i, at, len, word: line.slice(at, at + len),
          snippet: (a > 0 ? '…' : '') + esc(line.slice(a, at)) + '<b>' + esc(line.slice(at, at + len)) + '</b>' + esc(line.slice(at + len, z)) + (z < line.length ? '…' : '') });
      });
    }
    return out;
  }
  function fillUnlinked() {
    const box = el.rpane.querySelector('.unlinked-list');
    if (!box) return;
    const list = unlinkedMentions();
    box.innerHTML = list.length ? list.map((u, k) => '<div class="backlink unlinked-item" data-path="' + escAttr(u.path) + '" data-line="' + u.line + '"><div class="backlink-name">' + flIcon('file', 13) +
      esc(baseName(u.path)) + '<button class="mod-button unlinked-link" data-k="' + k + '" title="[[링크]]로 바꾸기">링크</button></div><div class="backlink-snippet">' + u.snippet + '</div></div>').join('')
      : '<div class="pane-empty">이 노트 이름이 글자로만 나오는 곳이 없습니다.</div>';
    box._list = list;
  }
  function linkMention(u) {
    const f = files.get(u.path);
    if (!f) return;
    const lines = f.content.split('\n');
    const line = lines[u.line] || '';
    if (line.slice(u.at, u.at + u.len) !== u.word) return;
    const name = baseName(current);
    const link = normName(u.word) === normName(name) ? '[[' + u.word + ']]' : '[[' + name + '|' + u.word + ']]';
    lines[u.line] = line.slice(0, u.at) + link + line.slice(u.at + u.len);
    setContent(u.path, lines.join('\n'));
    notice('“' + baseName(u.path) + '” 의 언급을 링크로 바꿨습니다.', 2000);
    renderRight();
    renderStatus();
  }

  /* 빈 폴더 – 노트가 하나도 없어도 파일 목록에 남긴다
     디스크 보관함(데스크톱 · 휴대폰 · 폴더 열기)은 실제 폴더를 읽고, 브라우저 보관함은 비게 된 폴더를 설정에 기억한다 */
  const savedFolders = () => ((settings.emptyFolders || {})[vaultKey(vault)] || []);
  function knownFolders() {
    const out = new Set(savedFolders());
    if (vault.folders) for (const f of vault.folders) out.add(f);
    return out;
  }
  function saveFolders(list) {
    settings.emptyFolders = Object.assign({}, settings.emptyFolders, { [vaultKey(vault)]: Array.from(new Set(list)).sort() });
    saveSettings();
  }
  // 폴더(와 그 위 폴더들)를 기억한다 – 마지막 노트를 지우거나 옮겨도 폴더가 남게
  function keepFolder(folder) {
    if (!folder) return;
    const chain = [];
    folder.split('/').reduce((acc, part) => { const p = acc ? acc + '/' + part : part; chain.push(p); return p; }, '');
    if (vault.folders) chain.forEach((f) => vault.folders.add(f));
    if (!vault.folders || vault.kind === 'local') saveFolders(savedFolders().concat(chain));
  }
  // 폴더 이름 바꾸기 · 옮기기 · 지우기를 따라간다 (to 가 null 이면 지움)
  function moveKnownFolder(from, to) {
    const map = (f) => (f === from || f.startsWith(from + '/') ? (to == null ? null : to + f.slice(from.length)) : f);
    if (vault.folders) vault.folders = new Set(Array.from(vault.folders).map(map).filter(Boolean));
    const saved = savedFolders();
    if (saved.length) saveFolders(saved.map(map).filter(Boolean));
    if (to != null) keepFolder(to);
    keepFolder(folderOf(from));        // 빠져나간 뒤 비게 된 위 폴더도 디스크에 그대로 있으니 목록에 남긴다
  }
  // 파일 목록에 보일 빈 폴더: 숨은 폴더와, 노트 없이 그림만 든 첨부 폴더는 뺀다
  function emptyTreeFolders() {
    const attachName = String(settings.attachmentFolder == null ? '첨부' : settings.attachmentFolder).split('/').filter(Boolean).pop() || '첨부';
    const out = [];
    for (const f of knownFolders()) {
      const parts = f.split('/');
      if (parts.some((x) => x.startsWith('.'))) continue;
      if (parts[parts.length - 1] === attachName) continue;
      out.push(f);
    }
    return out;
  }

  /* 폴더 · 노트 색과 아이콘 – 보관함마다 따로 { 경로: { c: 색, i: 아이콘 } } (폴더는 "폴더/" 처럼 끝에 /) */
  const TREE_COLORS = [['red', '빨강'], ['orange', '주황'], ['yellow', '노랑'], ['green', '초록'], ['cyan', '청록'], ['blue', '파랑'], ['purple', '보라'], ['pink', '분홍'], ['gray', '회색']];
  const TREE_ICONS = ['folder', 'file', 'book', 'bookmark', 'star', 'heart', 'pencil', 'sigma', 'calculator', 'flask', 'atom', 'globe', 'languages', 'music', 'palette',
    'lightbulb', 'graduation', 'briefcase', 'calendar', 'check-square', 'code', 'image', 'graph', 'table', 'history', 'leaf', 'lock', 'hash'];
  const tsKey = (path, isFolder) => (isFolder ? path + '/' : path);
  const treeStyles = () => ((settings.treeStyle || {})[vaultKey(vault)] || {});
  const treeStyleOf = (path, isFolder) => treeStyles()[tsKey(path, isFolder)] || null;
  function setTreeStyles(map) {
    settings.treeStyle = Object.assign({}, settings.treeStyle, { [vaultKey(vault)]: map });
    saveSettings();
    renderTree(); renderTabs();
  }
  function setTreeStyle(path, isFolder, patch) {
    const map = Object.assign({}, treeStyles()), k = tsKey(path, isFolder);
    const next = Object.assign({}, map[k], patch);
    Object.keys(next).forEach((x) => { if (!next[x]) delete next[x]; });
    if (Object.keys(next).length) map[k] = next; else delete map[k];
    setTreeStyles(map);
  }
  // 이름 바꾸기 · 옮기기 · 지우기를 따라간다 (폴더면 안의 항목 모두)
  function moveTreeStyle(from, to, isFolder) {
    const map = treeStyles();
    if (!Object.keys(map).length) return;
    const k = tsKey(from, isFolder), out = {};
    let changed = false;
    for (const [key, v] of Object.entries(map)) {
      if (key === k || (isFolder && key.startsWith(k))) { changed = true; if (to != null) out[tsKey(to, isFolder) + key.slice(k.length)] = v; }
      else out[key] = v;
    }
    if (changed) { settings.treeStyle = Object.assign({}, settings.treeStyle, { [vaultKey(vault)]: out }); saveSettings(); }
  }
  // 색 · 아이콘 고르기 (파일 목록 오른쪽 클릭 → “색 · 아이콘”)
  function pickTreeStyle(path, isFolder, x, y) {
    document.querySelectorAll('.ts-pop').forEach((n) => n.remove());
    const pop = document.createElement('div');
    pop.className = 'ts-pop menu';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '색 · 아이콘');
    const draw = () => {
      const st = treeStyleOf(path, isFolder) || {};
      const a = pop.contains(document.activeElement) ? document.activeElement : null;      // 다시 그려도 누른 단추에 초점이 남게
      const at = !a ? '' : a.dataset.c != null ? '[data-c="' + a.dataset.c + '"]' : a.dataset.i != null ? '[data-i="' + a.dataset.i + '"]' : a.classList.contains('ts-reset') ? '.ts-reset' : '';
      pop.innerHTML = '<div class="ts-title">' + flIcon(st.i || (isFolder ? 'folder' : 'file'), 14) + '<span>' + esc(isFolder ? path.split('/').pop() : baseName(path)) + '</span></div>' +
        '<div class="menu-label">색</div><div class="ts-colors">' +
        '<button class="ts-color is-none' + (!st.c ? ' is-on' : '') + '" data-c="" title="색 없음" aria-label="색 없음">' + flIcon('x', 12) + '</button>' +
        TREE_COLORS.map(([c, ko]) => '<button class="ts-color' + (st.c === c ? ' is-on' : '') + '" data-c="' + c + '" data-tc="' + c + '" title="' + ko + '" aria-label="' + ko + '"></button>').join('') + '</div>' +
        '<div class="menu-label">아이콘</div><div class="ts-icons">' +
        '<button class="ts-icon' + (!st.i ? ' is-on' : '') + '" data-i="" title="기본" aria-label="기본 아이콘">' + flIcon('x', 14) + '</button>' +
        TREE_ICONS.map((i) => '<button class="ts-icon' + (st.i === i ? ' is-on' : '') + '" data-i="' + i + '" title="' + i + '" aria-label="' + i + '"' + (st.c ? ' data-tc="' + st.c + '"' : '') + '>' + flIcon(i, 16) + '</button>').join('') + '</div>' +
        '<div class="ts-foot"><button class="mod-button ts-reset">모두 지우기</button><button class="mod-button mod-cta ts-done">닫기</button></div>';
      if (at) pop.querySelector(at).focus({ preventScroll: true });
    };
    draw();
    pop.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]'), i = e.target.closest('[data-i]');
      if (c) { setTreeStyle(path, isFolder, { c: c.dataset.c }); draw(); return; }
      if (i) { setTreeStyle(path, isFolder, { i: i.dataset.i }); draw(); return; }
      if (e.target.closest('.ts-reset')) { setTreeStyle(path, isFolder, { c: '', i: '' }); draw(); return; }
      if (e.target.closest('.ts-done')) close();
    });
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); leaveLayer(pop); };
    const outside = (e) => { if (!pop.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.body.appendChild(pop);
    const r = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    enterLayer(pop);
    setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', onKey, true); }, 0);
    return pop;
  }

  /* 북마크 (Obsidian Bookmarks) – 보관함마다 따로, 노트와 제목 */
  const bmKey = () => vaultKey(vault);
  const bmList = () => ((settings.bookmarks || {})[bmKey()] || []);
  const bookmarks = () => bmList().filter((x) => files.has(x.path));
  function setBookmarks(list) {
    settings.bookmarks = Object.assign({}, settings.bookmarks, { [bmKey()]: list });
    saveSettings();
    if (settings.rightTab === 'bookmarks') renderRight();
    renderTabs();
  }
  const isBookmarked = (p, h) => bmList().some((x) => x.path === p && (x.heading || '') === (h || ''));
  function toggleBookmark(p, heading) {
    if (!p) return;
    const list = bmList().slice();
    const i = list.findIndex((x) => x.path === p && (x.heading || '') === (heading || ''));
    if (i >= 0) { list.splice(i, 1); notice('북마크를 지웠습니다.', 1500); }
    else { list.push(heading ? { path: p, heading } : { path: p }); notice('북마크에 넣었습니다: ' + baseName(p) + (heading ? ' › ' + heading : ''), 1800); }
    setBookmarks(list);
  }
  // 읽기 보기에는 커서가 없다 – 화면 맨 위에 있는 제목으로 (아직 제목 앞이면 첫 제목)
  function headingAtCursor() {
    if (!current) return null;
    if (!canEdit()) { const list = headingsOf(current), top = previewLineAtTop(el.preview, el.previewPane); return list.filter((o) => o.line <= top + 1).pop() || list[0] || null; }
    const st = ed().view.state, line = st.doc.lineAt(st.selection.main.head).number - 1;
    let h = null;
    for (const o of headingsOf(edPath())) if (o.line <= line) h = o;
    return h;
  }
  function renderBookmarks() {
    const list = bookmarks();
    el.rpane.innerHTML = '<div class="pane-title"><span>북마크</span><span>' + list.length + '</span></div>' +
      (list.length ? list.map((x, i) => '<div class="bookmark-item' + (x.path === current && !x.heading ? ' is-active' : '') + '" data-bm="' + i + '">' + flIcon(x.heading ? 'hash' : 'file', 13) +
        '<span class="bookmark-name">' + esc(x.heading ? x.heading : baseName(x.path)) + '</span>' + (x.heading ? '<span class="outlink-sub">' + esc(baseName(x.path)) + '</span>' : '') +
        '<button class="bookmark-del" data-bmdel="' + i + '" title="북마크 지우기" aria-label="북마크 지우기">' + flIcon('x', 12) + '</button></div>').join('')
        : '<div class="pane-empty">북마크가 없습니다.<br>명령 팔레트의 “북마크”나 파일 목록 오른쪽 클릭으로 넣으세요.</div>');
  }
  function openBookmarkAt(x, newTab) { if (x) open(x.path, { heading: x.heading || null, newTab: !!newTab }); }
  function openBookmarkList() {
    const list = bookmarks();
    modal.open({
      placeholder: '북마크 ' + list.length + '개…',
      emptyText: '북마크가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['Ctrl ↵', '새 탭'], ['esc', '닫기']],
      items: (q) => list.filter((x) => !q.trim() || fuzzy(q, (x.heading || '') + ' ' + baseName(x.path))).map((x) => ({
        html: esc(x.heading || baseName(x.path)), note: x.heading ? esc(baseName(x.path)) : esc(folderOf(x.path)), icon: x.heading ? 'hash' : 'bookmark',
        run: (e) => openBookmarkAt(x, e && (e.ctrlKey || e.metaKey))
      }))
    });
  }

  // 노트마다 [[링크]] 를 한 번만 찾아 둔다 – 글이 바뀐 노트만 다시 찾는다
  // (상태 표시줄의 백링크 수를 글자를 칠 때마다 세는데, 그때마다 보관함 전체를 훑으면 노트 3000개에서 한 글자에 30ms 쯤 걸렸다)
  const linkCache = new WeakMap();
  function wikiLinksOf(f) {
    const had = linkCache.get(f);
    if (had && had.text === f.content) return had.links;
    const text = f.content, links = [], re = /\[\[([^\[\]\n]+?)\]\]/g;
    let m, line = 0, at = 0;
    while ((m = re.exec(text))) {
      const target = m[1].split('|')[0].split('#')[0];
      if (!target) continue;
      for (let nl = text.indexOf('\n', at); nl >= 0 && nl < m.index; nl = text.indexOf('\n', at)) { line++; at = nl + 1; }
      links.push({ key: normName(target), line, start: at, from: m.index, to: m.index + m[0].length });
    }
    linkCache.set(f, { text, links });
    return links;
  }
  // 이 노트를 가리키는 다른 노트의 줄들 (한 줄에 여러 번 있어도 하나)
  function eachBacklink(fn) {
    if (!current) return;
    const a = normName(baseName(current)), b = normName(current);
    for (const [p, f] of files) {
      if (p === current) continue;
      let last = -1;
      for (const k of wikiLinksOf(f)) {
        if ((k.key !== a && k.key !== b) || k.line === last) continue;
        last = k.line;
        fn(p, k, f.content);
      }
    }
  }
  function backlinkCount() { let n = 0; eachBacklink(() => n++); return n; }
  function backlinks() {
    const out = [];
    eachBacklink((p, k, text) => {
      const nl = text.indexOf('\n', k.to), line = text.slice(k.start, nl < 0 ? text.length : nl), from = k.from - k.start, to = k.to - k.start;
      const a = Math.max(0, from - 40), b = Math.min(line.length, to + 60);
      const snippet = (a > 0 ? '…' : '') + esc(line.slice(a, from)) + '<b>' + esc(line.slice(from, to)) + '</b>' + esc(line.slice(to, b)) + (b < line.length ? '…' : '');
      out.push({ path: p, line: k.line, snippet });
    });
    return out;
  }

  // 글의 단어 · 글자 수 – 한 번 훑어 센다 (match 로 큰 배열을 만들면 긴 문서에서 칠 때마다 수백 ms)
  function textStats(s) {
    let words = 0, chars = 0, hangul = 0, latin = 0, inWord = false, inLatin = false;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      const ws = c === 32 || c === 10 || c === 9 || c === 13 || c === 12 || c === 11 || c === 160 || c === 0x3000 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0xfeff || c === 0x1680 || c === 0x85;
      if (ws) { inWord = false; inLatin = false; continue; }
      chars++;
      if (!inWord) { words++; inWord = true; }
      if (c >= 0x3131 && c <= 0xd79d) { hangul++; inLatin = false; continue; }
      const al = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
      if (al && !inLatin) latin++;
      inLatin = al;
    }
    return { words, chars, hangul, latin };
  }
  let statCache = { text: null, stats: null }, statTimer = 0;
  function statsOf(text) {
    if (statCache.text !== text) statCache = { text, stats: textStats(text) };
    return statCache.stats;
  }
  function renderStatus() {
    el.status.classList.toggle('is-unsaved', unsaved.size > 0);          // 휴지통 · 휴대폰처럼 상태 표시줄을 숨긴 화면에서도 이것만은 보인다
    const failed = unsaved.size ? '<button data-cmd="note:save" class="is-error" title="' + escAttr('저장하지 못한 이유: ' + unsaved.values().next().value.why + ' – 누르면 다시 저장합니다') + '">저장 안 됨' + (unsaved.size > 1 ? ' ' + unsaved.size : '') + '</button>' : '';
    if (!current) { el.status.innerHTML = failed; el.status.hidden = !failed; return; }
    el.status.hidden = false;
    const E = ed(), path = edPath(), text = noteText(path);
    const sel = canEdit() && E.view ? E.view.state.selection.main : null;
    const picked = sel && !sel.empty ? E.view.state.sliceDoc(sel.from, sel.to) : '';
    // 긴 문서(10만 자 넘게)는 치는 동안 세지 않고 멈춘 뒤에 센다 – 그동안은 지난 수를 보인다
    let st;
    if (!picked && text.length > 100000 && statCache.text !== text && statCache.stats) {
      st = statCache.stats;
      clearTimeout(statTimer); statTimer = setTimeout(() => { statsOf(noteText(path) || ''); renderStatus(); }, 600);
    } else st = picked ? textStats(picked) : statsOf(text);
    const whole = picked ? statsOf(text) : st;
    const words = st.words, chars = st.chars;
    // 읽는 시간: 한글 1분에 약 500자, 로마자 낱말 1분에 약 230개
    const minutes = Math.max(1, Math.round(whole.hangul / 500 + whole.latin / 230));
    const dirty = pending.size > 0 || writing > 0;
    const bl = backlinkCount();
    el.status.innerHTML =
      (editorVisible() ? '<button data-cmd="editor:toggle-live" title="라이브 프리뷰 ↔ 소스 모드">' + (settings.livePreview !== false ? '라이브 프리뷰' : '소스 모드') + '</button>' : '') +
      '<button data-cmd="view:backlinks">백링크 ' + bl + '</button>' +
      (picked ? '<span class="status-picked">고른 글</span>' : '') +
      (settings.statusWords === false ? '' : '<span>단어 ' + words.toLocaleString('ko-KR') + '</span>') +
      (settings.statusChars === false ? '' : '<span>글자 ' + chars.toLocaleString('ko-KR') + '</span>') +
      (settings.statusReading ? '<span title="한글 1분 500자, 영어 1분 230낱말 기준">읽는 시간 ' + minutes + '분</span>' : '') +
      (failed || '<span class="' + (dirty ? 'is-dirty' : '') + '">' + (dirty ? '저장 중…' : '저장됨') + '</span>') +
      (syncOn() ? '<button data-cmd="sync:now" class="status-sync' + (syncLastError ? ' is-error' : '') + '" title="' + escAttr(syncLastError ? '동기화 실패: ' + syncLastError : settings.syncLastAt ? '마지막 동기화 ' + formatDate(new Date(settings.syncLastAt), 'MM-DD HH:mm') : '지금 동기화') + '">' +
        (syncBusy ? esc(syncStatus || '동기화 중…') : syncLastError ? '동기화 실패' : syncOffline ? '동기화 (오프라인)' : '동기화') + '</button>' : '');
  }

  function applyTheme() {
    let t = settings.theme;
    if (!t) { try { t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { t = 'dark'; } }
    const was = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = t;
    if (was && was !== t) redrawMermaid();
    $$('[data-icon="theme"]').forEach((b) => { b.innerHTML = flIcon('theme'); });
    if (mobile && mobile.SystemBars) mobile.SystemBars.setStyle({ style: t === 'dark' ? 'DARK' : 'LIGHT' }).catch(() => {});
    if (mobile && mobile.WindowBackground) {
      // 상태 표시줄 뒤 창 바탕색을 탭 막대 색에 맞춘다 (폰이 라이트 모드여도 앱이 다크면 흰 띠가 보이지 않게)
      const probe = document.createElement('i');
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--bg-secondary-alt').trim() || '#1e1e1e';
      document.body.appendChild(probe);
      const m = /(\d+)[, ]+(\d+)[, ]+(\d+)/.exec(getComputedStyle(probe).color);
      probe.remove();
      if (m) mobile.WindowBackground.setColor({ color: '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('') }).catch(() => {});
    }
    if (native) {
      const cs = getComputedStyle(document.documentElement);
      native.setTitleBar({ color: cs.getPropertyValue('--bg-secondary-alt').trim(), symbolColor: cs.getPropertyValue('--text-muted').trim() });
    }
  }

  /* ------------------------------------------------------------------
   * 알림 · 메뉴 · 모달
   * ------------------------------------------------------------------ */
  /* 애니메이션 – 여닫을 때 짧게 (Obsidian 정도). 설정에서 끄거나 운영체제의 ‘동작 줄이기’를 따른다 */
  function animOn() { return !document.body.classList.contains('no-anim'); }
  function showNode(node) { clearTimeout(node._hideT); node.classList.remove('is-closing'); node.hidden = false; tuckNotices(node, true); }
  // 닫을 때: 바로 눌리지 않게 하고(is-closing), 짧게 사라진 뒤 hidden
  function hideNode(node, ms = 110) {
    if (node.hidden) return;
    clearTimeout(node._hideT);
    tuckNotices(node, false);
    if (!animOn()) { node.classList.remove('is-closing'); node.hidden = true; return; }
    node.classList.add('is-closing');
    node._hideT = setTimeout(() => { node.classList.remove('is-closing'); node.hidden = true; }, ms);
  }
  function isShown(node) { return !node.hidden && !node.classList.contains('is-closing'); }
  // 좁은 화면에서 창(물음 · 설정 · 기록 …)을 열면 그 전에 떠 있던 알림을 감춘다 – 알림이 입력 칸과 첫 항목을 덮어 누를 수 없었다
  // (창이 닫히면 남은 시간만큼 다시 보인다. 창을 연 뒤에 뜬 알림은 그대로 보인다)
  const noticeCovers = new Set();
  function tuckNotices(node, on) {
    if (node === el.menu) return;                      // 메뉴는 알림보다 위에 뜬다
    if (on) noticeCovers.add(node); else noticeCovers.delete(node);
    for (const c of noticeCovers) if (c.hidden || !c.isConnected) noticeCovers.delete(c);
    if (on ? innerWidth >= 1000 : noticeCovers.size) return;
    for (const n of el.notices.children) if (!on || Date.now() - (n._at || 0) > 600) n.classList.toggle('is-tucked', on);
  }

  /* ------------------------------------------------------------------
   * 떠 있는 창과 글쇠 – 창이 떠 있는 동안 글쇠는 그 창의 것이다
   *   열면 초점이 창으로 가고, Tab 은 창 안에서만 돌고, 닫으면 쓰던 자리(편집기 · 고치던 표 칸 · 글 칸)로 돌아간다
   *   (예전에는 손글씨 · 그래프 · 공부 기록 · 빠른 메모를 띄운 채 친 글자나 Ctrl+Z 가 뒤에 가려진 노트를 바꿨다)
   * ------------------------------------------------------------------ */
  // 위에 뜨는 것부터 – Esc 와 뒤로 가기 단추가 닫는 차례
  const LAYERS = ['.lock-dialog-wrap, .img-zoom, .ink-overlay, .ts-pop', '#menu', '#modal', '#settings', '.pdf-backdrop, .history-backdrop, .study-backdrop'];
  function topLayer() {
    let top = null, rank = LAYERS.length;
    for (const n of document.body.children) {
      if (n === el.app || n.hidden) continue;
      const k = LAYERS.findIndex((s) => n.matches(s));
      if (k >= 0 && k <= rank && isShown(n)) { top = n; rank = k; }
    }
    return top || (graph ? graph.wrap : null);                 // 그래프는 창이 아니라 편집 영역을 덮는 보기 – 맨 아래
  }
  function closeTopLayer() {
    const n = topLayer();
    if (!n) return false;
    if (n === el.menu) hideMenu();
    else if (n === el.modal) modal.close();
    else if (n === sEl.root) closeSettings();
    else if (graph && n === graph.wrap) closeGraph();
    else n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));      // 나머지는 그 창에 Esc 를 누른 것처럼
    return true;
  }
  const editsText = (n) => !!n && (n.isContentEditable || (/^(INPUT|TEXTAREA)$/.test(n.tagName) && !n.readOnly && !/^(checkbox|radio|button|range|color|file)$/.test(n.type)));
  // 창을 열 때: 쓰던 자리를 적어 두고 초점을 창(to)으로. 마우스로 누른 단추는 쓰던 자리로 치지 않는다 (닫은 뒤 Enter · 스페이스에 또 눌린다)
  function enterLayer(node, to = node) {
    const a = document.activeElement;
    if (!node._home) node._home = { el: a && a !== document.body && !node.contains(a) && (editsText(a) || a === el.tree || a.matches(':focus-visible')) ? a : null, cell: activeCell() };
    if (!to) return;
    if (to === node) node.tabIndex = -1;
    to.focus({ preventScroll: true });
    // 초점만 옮기면 고른 자리는 뒤의 편집기에 남아 Ctrl+X 가 가려진 글을 잘랐다 (닫으면 편집기가 제 자리를 되살린다)
    const sel = getSelection(), at = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (at && at.closest('.cm-editor')) sel.removeAllRanges();
  }
  // 닫을 때: 초점이 그 창에 있었으면 쓰던 자리로. 손가락 화면에서는 글 칸으로 돌려놓지 않는다 (자판이 튀어 오른다)
  function leaveLayer(node) {
    const a = document.activeElement, home = node._home;
    node._home = null;
    if (a && a !== document.body) { if (!node.contains(a)) return; a.blur(); }
    if (!home || !home.el || (touchScreen() && (home.cell || editsText(home.el)))) return;
    if (!(home.cell && backToCell(home.cell)) && home.el.isConnected) home.el.focus({ preventScroll: true });
  }
  // 고치던 표 칸으로 – 초점을 잃으면 칸 편집이 끝나므로 다시 열고 고른 자리를 되살린다
  function backToCell(cell) {
    const g = cell.grid;
    if (!g.dom.isConnected || !g.startEdit(cell.r, cell.c, 'end')) return false;
    if (cell.range) g.setCaret(g.cellEl(cell.r, cell.c), cell.range.start, cell.range.end);
    return true;
  }
  const tabStops = (box) => $$('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]', box)
    .filter((n) => !n.disabled && n.tabIndex >= 0 && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !e.isTrusted || e.isComposing || (e.key !== 'Tab' && e.key !== 'Escape')) return;
    const top = topLayer(), a = document.activeElement;
    if (!top || (graph && top === graph.wrap)) return;
    const inside = top.contains(a);
    if (e.key === 'Escape') { if (!inside) { e.preventDefault(); closeTopLayer(); } return; }      // 창의 빈 곳을 눌러 초점이 없어도 닫힌다
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const list = tabStops(top), way = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    if (inside && a !== top && list.some((n) => n !== a && (a.compareDocumentPosition(n) & way))) return;      // 창 안에 다음 칸이 있으면 브라우저에 맡긴다
    e.preventDefault();
    const to = e.shiftKey ? list[list.length - 1] : list[0];
    if (to) to.focus();
  });
  // 잠깐 붙였다 떼는 애니메이션 표시 (is-opening 등)
  function flash(node, cls, ms = 260) {
    if (!node || !animOn()) return;
    node.classList.add(cls);
    clearTimeout(node['_t' + cls]);
    node['_t' + cls] = setTimeout(() => node.classList.remove(cls), ms);
  }

  function notice(msg, ms = 3200, action) {
    for (const old of el.notices.children) if (old.firstChild && old.firstChild.textContent === msg && !old.classList.contains('is-leaving')) return;   // 같은 알림이 이미 떠 있으면 또 띄우지 않는다
    const n = document.createElement('div');
    n.className = 'notice';
    const span = document.createElement('span');
    span.textContent = msg;
    n.appendChild(span);
    // 알림 안의 단추 (예: 지운 노트 되살리기)
    if (action) {
      const btn = document.createElement('button');
      btn.className = 'notice-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { n.remove(); action.run(); });
      n.appendChild(btn);
    }
    n._at = Date.now();
    el.notices.appendChild(n);
    let t = 0;
    const leave = () => { clearTimeout(t); if (n.classList.contains('is-leaving')) return; n.classList.add('is-leaving'); setTimeout(() => n.remove(), 220); };
    t = setTimeout(leave, ms);
    // 누르면 바로 치운다. 마우스를 올려 둔 동안은 사라지지 않는다 (긴 안내를 읽거나 단추를 누를 시간)
    n.addEventListener('click', leave);
    n.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') clearTimeout(t); });
    n.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') t = setTimeout(leave, 1500); });
    // 여러 개가 쌓여 화면을 덮지 않게 – 오래된 것부터 치운다 (단추가 있는 알림 · 진행 상황은 남긴다)
    if (action || ms > 60000) n.classList.add('is-kept');
    const live = [...el.notices.children].filter((x) => !x.matches('.is-leaving, .is-kept'));
    for (const old of live.slice(0, Math.max(0, live.length - (innerWidth <= 700 ? 2 : 4)))) { old.classList.add('is-leaving'); setTimeout(() => old.remove(), 220); }
    return n;
  }

  function showMenu(x, y, items) {
    const anyIcon = items.some((it) => it && it.icon);
    el.menu.innerHTML = items.map((it, i) => {
      if (it === '-') return '<div class="menu-sep" role="separator"></div>';
      if (it.label && !it.run) return '<div class="menu-label">' + esc(it.label) + '</div>';
      return '<button role="menuitem" class="menu-item' + (it.danger ? ' is-danger' : '') + '" data-i="' + i + '">' + (it.icon ? flIcon(it.icon, 15) : anyIcon ? '<span class="menu-icon-gap"></span>' : '') +
        '<span>' + esc(it.title) + '</span>' + (it.checked ? '<span class="check">' + flIcon('check', 14) + '</span>' : '') + '</button>';
    }).join('');
    enterLayer(el.menu, null);                          // 마우스 · 손가락으로 연 메뉴는 초점을 옮기지 않는다 (↓ 를 누르면 옮긴다)
    showNode(el.menu);
    // 크기는 offsetWidth/Height 로 – 나타나는 애니메이션(작게 시작)의 크기로 재면 화면 아래로 몇 px 넘쳤다
    // 왼쪽 · 위도 막는다 – 닫힌 휴대폰 서랍의 단추처럼 화면 밖에 있는 것을 기준으로 열면 메뉴가 통째로 화면 밖에 떴다
    const w = el.menu.offsetWidth, h = el.menu.offsetHeight;
    el.menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    el.menu.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    el.menu.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      hideMenu();
      items[+b.dataset.i].run();
    };
  }
  function hideMenu() { hideNode(el.menu, 90); leaveLayer(el.menu); }
  el.menu.addEventListener('mousedown', (e) => e.preventDefault());      // 메뉴를 눌러도 편집기 · 표 칸의 초점이 그대로 있게
  // 메뉴가 떠 있을 때의 글쇠: ↑ ↓ Home End Tab 으로 고르고 Enter 로 누른다. 글자를 치면 메뉴를 닫고 하던 일로
  function menuKey(e) {
    const items = $$('.menu-item', el.menu), n = items.length, at = items.indexOf(document.activeElement), plain = !(e.ctrlKey || e.metaKey || e.altKey);
    const up = at < 0 ? n - 1 : at - 1, to = { ArrowDown: at + 1, ArrowUp: up, Home: 0, End: n - 1, Tab: e.shiftKey ? up : at + 1 }[e.key];
    if (e.key === 'Escape') hideMenu();
    else if (to != null && plain) { if (n) items[(to + n) % n].focus(); }
    else if ((e.key === 'Enter' || e.key === ' ') && plain) { if (at >= 0) items[at].click(); }
    else { if (e.key.length === 1 || /^(Backspace|Delete|Process)$/.test(e.key)) hideMenu(); return false; }
    e.preventDefault(); e.stopPropagation();
    return true;
  }

  /* 퍼지 검색 (한글 초성 지원) */
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const choOf = (ch) => {
    const c = ch.charCodeAt(0);
    return c >= 0xac00 && c <= 0xd7a3 ? CHO[Math.floor((c - 0xac00) / 588)] : null;
  };
  function fuzzy(query, text) {
    const q = Array.from(query.replace(/\s+/g, '').toLowerCase().normalize('NFC'));
    if (!q.length) return { score: 0, idx: [] };
    const t = Array.from(text.normalize('NFC'));
    const lower = t.map((c) => c.toLowerCase());
    // 1) 그대로 포함되면 가장 높은 점수
    const joined = lower.join('');
    const qs = q.join('');
    const at = joined.indexOf(qs);
    if (at >= 0) {
      const startIdx = Array.from(joined.slice(0, at)).length;
      const idx = q.map((_, i) => startIdx + i);
      const wordStart = startIdx === 0 || /[\s:/\-_(]/.test(t[startIdx - 1]);
      return { score: 100 + (wordStart ? 20 : 0) - startIdx * 0.3 - t.length * 0.05, idx };
    }
    // 2) 순서대로 흩어져 있는 글자 (초성 포함)
    const idx = [];
    let score = 0, ti = 0, prev = -2;
    for (const qc of q) {
      const isCho = CHO.includes(qc);
      let found = -1;
      for (; ti < t.length; ti++) {
        if (lower[ti] === qc || (isCho && choOf(t[ti]) === qc)) { found = ti; ti++; break; }
      }
      if (found < 0) return null;
      const wordStart = found === 0 || /[\s:/\-_(]/.test(t[found - 1]);
      score += 1 + (found === prev + 1 ? 4 : 0) + (wordStart ? 3 : 0) - Math.min(3, (found - prev - 1) * 0.08);
      prev = found;
      idx.push(found);
    }
    return { score: score - t.length * 0.03, idx };
  }
  /**
   * 명령에 달아 둔 찾는 말(동의어)에 맞는가 → 점수 또는 null. 영어는 이름처럼 느슨하게, 우리말은 낱말의 처음부터 –
   * 글자가 흩어져 있어도 맞는 것으로 치면 “표” 에 “글머리표” 가, “기준” 에 엉뚱한 명령이 줄줄이 나온다
   */
  function byWords(query, words) {
    const q = query.toLowerCase().normalize('NFC').trim().split(/\s+/), all = q.join(''); if (!all || !words) return null;
    if (/^[\x21-\x7e]+$/.test(all)) { const k = fuzzy(query, words); return k && k.score - 30; }
    const list = words.toLowerCase().normalize('NFC').split(/\s+/), cho = [...all].every((c) => CHO.includes(c));
    const starts = (t, x) => t.startsWith(x) || (cho && [...t].map((c) => choOf(c) || c).join('').startsWith(x));
    // 이어 쓴 것(“할일”)과 띄어 쓴 것(“할 일” · “자동 완성”)을 같게, 여러 낱말이면 모두 들어 있을 때
    const whole = list.findIndex((w, i) => starts(list.slice(i, i + 3).join(''), all));
    if (whole >= 0) return 70 + (list[whole] === all ? 15 : 0) - whole * 0.1;
    return q.length > 1 && q.every((x) => list.some((w) => starts(w, x))) ? 60 : null;
  }
  function markHits(text, idx) {
    const set = new Set(idx);
    return Array.from(text).map((c, i) => (set.has(i) ? '<span class="s-hit">' + esc(c) + '</span>' : esc(c))).join('');
  }

  const modal = {
    cfg: null, items: [], sel: 0, returnFocus: null, returnCell: null,
    open(cfg) {
      if (!this.cfg) { this.returnFocus = document.activeElement; this.returnCell = activeCell(); } else if (this.cfg.onClose) this.cfg.onClose();
      this.cfg = cfg;
      showNode(el.modal);
      el.modalInput.value = cfg.value || '';
      el.modalInput.placeholder = cfg.placeholder || '';
      el.modalInput.readOnly = !!cfg.readOnly;
      el.modalInput.classList.toggle('is-question', !!cfg.readOnly);
      el.modalInput.classList.toggle('has-label', !!cfg.label);
      el.modal.classList.toggle('is-wrapping', !!cfg.wrap);
      // 무엇을 묻는지 · 무엇을 적는지는 칸 위에 늘 보인다 (칸 안의 흐린 안내는 처음 값이 들어 있으면 보이지 않았다)
      const label = cfg.label || (cfg.readOnly ? cfg.value : '');
      el.modalInput.setAttribute('aria-label', label || cfg.placeholder || '');
      el.modalQuestion.hidden = !label;
      el.modalQuestion.textContent = label;
      this.hint(cfg.hint);
      // 손가락 화면에는 ↵ · esc 같은 키 안내 대신 누를 수 있는 단추 (예전에는 닫거나 확인할 단추가 없었다)
      el.modalHelp.innerHTML = touchScreen()
        ? (cfg.onSubmit && !cfg.items ? '<button type="button" class="prompt-btn" data-act="close">취소</button><button type="button" class="prompt-btn mod-cta" data-act="ok">확인</button>'
          : '<button type="button" class="prompt-btn" data-act="close">닫기</button>')
        : (cfg.help || []).map(([k, t]) => '<span>' + k.split(' ').map((x) => '<kbd>' + esc(x) + '</kbd>').join('') + esc(t) + '</span>').join('');
      el.modalHelp.classList.toggle('is-touch', touchScreen());
      this.update();
      el.modalInput.focus();
      if (cfg.readOnly) el.modalInput.setSelectionRange(0, 0);
      if (cfg.selectAll) el.modalInput.select();
    },
    hint(text, bad = false) {
      el.modalHint.hidden = !text;
      el.modalHint.textContent = text || '';
      el.modalHint.classList.toggle('is-bad', bad);
      el.modalInput.setAttribute('aria-invalid', String(bad));
    },
    close(restore = true) {
      const cfg = this.cfg;
      if (!cfg) return;
      hideNode(el.modal);
      this.cfg = null;
      if (cfg.onClose) cfg.onClose();
      if (restore && !(this.returnCell && backToCell(this.returnCell)) && this.returnFocus && document.contains(this.returnFocus)) this.returnFocus.focus({ preventScroll: true });
      // 돌아갈 곳이 없으면 초점이 사라지는 입력 칸에 남아, 바로 친 글자가 그 칸으로 들어갔다
      if (document.activeElement === el.modalInput) el.modalInput.blur();
    },
    update() {
      if (!this.cfg) return;
      const q = el.modalInput.value;
      this.items = this.cfg.items ? this.cfg.items(q) : [];
      this.sel = 0;
      if (!this.items.length && this.cfg.items) {
        el.modalList.innerHTML = '<div class="prompt-empty">' + esc(this.cfg.emptyText || '일치하는 항목이 없습니다.') + '</div>';
        return;
      }
      el.modalList.innerHTML = this.items.map((it, i) =>
        '<div class="suggestion' + (it.create ? ' is-create' : '') + '" role="option" data-i="' + i + '">' +
        (it.icon ? '<span class="s-icon">' + flIcon(it.icon, 16) + '</span>' : '') +
        '<div class="s-main"><div class="s-title">' + it.html + '</div>' + (it.note ? '<div class="s-note">' + it.note + '</div>' : '') + '</div>' +
        (it.aux ? '<div class="s-aux">' + it.aux + '</div>' : '') + '</div>').join('');
      this.highlight();
    },
    highlight() {
      $$('.suggestion', el.modalList).forEach((n, i) => n.classList.toggle('is-selected', i === this.sel));
      const s = el.modalList.children[this.sel];
      if (s) s.scrollIntoView({ block: 'nearest' });
    },
    choose(evt) {
      const cfg = this.cfg;
      if (!cfg) return;
      if (!cfg.items) {
        const v = el.modalInput.value, bad = cfg.check && cfg.check(v);
        if (bad) { this.hint(bad, true); el.modalInput.focus(); el.modalInput.select(); return; }      // 잘못 적었으면 닫지 않고 그 자리에서 알린다
        this.close(); cfg.onSubmit(v); return;
      }
      const it = this.items[this.sel];
      if (cfg.onShiftEnter && evt && evt.shiftKey) { const v = el.modalInput.value; this.close(false); cfg.onShiftEnter(v); return; }
      if (!it) return;
      this.close(!it.keepFocus);
      it.run(evt);
    }
  };
  el.modalInput.addEventListener('input', () => { if (el.modalHint.classList.contains('is-bad')) modal.hint(modal.cfg && modal.cfg.hint); modal.update(); });
  el.modalInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const n = modal.items.length;
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) { e.preventDefault(); if (n) { modal.sel = (modal.sel + 1) % n; modal.highlight(); } }
    else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) { e.preventDefault(); if (n) { modal.sel = (modal.sel - 1 + n) % n; modal.highlight(); } }
    else if (e.key === 'Enter') { e.preventDefault(); modal.choose(e); }
    else if (e.key === 'Escape') { e.preventDefault(); modal.close(); }
  });
  el.modalList.addEventListener('mousemove', (e) => {
    const s = e.target.closest('.suggestion');
    if (s && +s.dataset.i !== modal.sel) { modal.sel = +s.dataset.i; modal.highlight(); }
  });
  el.modalList.addEventListener('click', (e) => {
    const s = e.target.closest('.suggestion');
    if (s) { modal.sel = +s.dataset.i; modal.choose(e); }
  });
  // 창 안의 어디를 눌러도 입력칸의 초점(휴대폰 키보드)을 지킨다
  el.modal.addEventListener('mousedown', (e) => { if (e.target === el.modal) modal.close(); else if (e.target !== el.modalInput) e.preventDefault(); });
  el.modalHelp.addEventListener('click', (e) => {
    const b = e.target.closest('.prompt-btn');
    if (!b) return;
    if (b.dataset.act === 'ok') modal.choose(e); else modal.close();
  });

  function ask(label, value, onSubmit, { hint = '', check = null } = {}) {
    modal.open({ label, value, hint, check, selectAll: true, onSubmit, help: [['↵', '확인'], ['esc', '취소']] });
  }
  function confirmAsk(title, okLabel, onOk, icon = 'trash') {
    modal.open({
      value: title,
      items: () => [
        { html: esc(okLabel), icon, run: onOk },
        { html: '취소', icon: 'arrow-left', run: () => {} }
      ],
      help: [['↑ ↓', '이동'], ['↵', '선택'], ['esc', '취소']],
      readOnly: true, wrap: true
    });
  }

  // 몇 가지 가운데 하나 고르기 → 고른 차례 (그냥 닫으면 -1)
  function askChoice(title, choices) {
    return new Promise((res) => {
      let got = -1;
      modal.open({
        value: title, readOnly: true, wrap: true, onClose: () => setTimeout(() => res(got), 0),
        items: () => choices.map((c, i) => ({ html: esc(c.text), note: c.note && esc(c.note), icon: c.icon, run: () => { got = i; } })),
        help: [['↑ ↓', '이동'], ['↵', '선택'], ['esc', '취소']]
      });
    });
  }

  /* ------------------------------------------------------------------
   * 명령
   * ------------------------------------------------------------------ */
  const canEdit = () => ed() !== editor || editorVisible();     // 지금 쓰는 창이 편집 보기인가
  const hasEditor = () => canEdit() && !graph;                  // 그래프가 덮고 있으면 편집기 명령은 쉰다 (보이지 않는 노트를 바꾸지 않게)
  const C = (id, group, name, run, opt = {}) => Object.assign({ id, group, name, run }, opt);
  // 표 편집: 커서가 표 안에 있어야 한다
  const tableOp = (op) => { ed().focus(); if (!run('tableOp', op)) notice('커서를 표 안에 두고 실행하세요.', 2200); };

  const commands = [
    C('palette:open', '명령 팔레트', '열기', openPalette, { hotkey: 'Mod+KeyP', icon: 'command', keywords: 'command palette' }),
    C('switcher:open', '빠른 전환기', '노트 열기', openSwitcher, { hotkey: 'Mod+KeyO', icon: 'search', keywords: 'quick switcher open file 노트 찾기 이동 파일' }),
    C('note:new', '노트', '새 노트 만들기', () => newNote(), { hotkey: native ? 'Mod+KeyN' : 'Alt+KeyN', icon: 'file-plus', keywords: 'new note create 노트 추가 만들기 생성 쓰기' }),
    C('note:daily', '노트', '오늘의 노트 열기', dailyNote, { icon: 'calendar', keywords: 'daily note today 일기 하루 오늘' }),
    C('note:rename', '노트', '이름 바꾸기', () => focusTitle(), { hotkey: 'F2', icon: 'rename', when: () => !!current, keywords: 'rename 이름 변경 수정 제목 고치기' }),
    C('note:add-property', '노트', '속성 추가 (YAML 머리말)', addProperty, { when: () => !!current, icon: 'list', keywords: 'property properties frontmatter yaml metadata 속성 머리말 태그 별칭' }),
    C('note:move', '노트', '현재 노트를 다른 폴더로 옮기기…', () => pickMoveTarget({ path: current }), { icon: 'folder-open', when: () => !!current, keywords: 'move file folder 이동 옮기기 폴더' }),
    C('note:delete', '노트', '현재 노트 삭제', () => askDelete(current), { icon: 'trash', hotkey: IS_MAC ? 'Mod+Alt+Backspace' : 'Alt+Delete', when: () => !!current, keywords: 'delete remove 지우기 삭제' }),
    C('file:pdf', '노트', 'PDF 열기 (형광펜·메모)', () => openPdfPicker(), { icon: 'pdf', keywords: 'pdf open highlight annotate 형광펜 메모 인용 읽기' }),
    C('study:open', '보관함', '공부 기록 보기 (잔디)', () => openStudyLog(), { icon: 'activity', keywords: 'study log streak heatmap 잔디 공부 기록 연속 통계 시간' }),
    C('note:history', '노트', '노트 기록 보기 (이전 판으로 되돌리기)', () => openHistory(), { icon: 'history', when: () => !!current, keywords: 'history version revision snapshot 버전 되돌리기 이전 판 기록' }),
    C('file:trash', '노트', '휴지통 (지운 노트 되살리기)', openTrash, { icon: 'restore', keywords: 'trash restore deleted undelete 휴지통 되살리기 복구 삭제' }),
    C('note:save', '노트', '지금 저장', () => saveNow(), { hotkey: 'Mod+KeyS', when: () => !!current, keywords: 'save 저장' }),
    C('folder:new', '노트', '새 폴더 만들기', () => newFolder(), { icon: 'folder-plus', keywords: 'new folder 폴더 추가 만들기 생성' }),

    C('view:toggle-mode', '보기', '편집 ↔ 읽기 전환', toggleMode, { hotkey: 'Mod+KeyE', icon: 'book', when: () => !!current, keywords: 'toggle reading view preview 미리보기 바꾸기' }),
    C('view:edit', '보기', '편집 보기', () => (sideTurns() ? setSideMode('edit') : setMode('edit')), { icon: 'pencil', when: () => !!current, keywords: 'source edit 쓰기 고치기 소스 원문' }),
    C('view:split', '보기', '분할 보기 (편집 + 미리보기)', () => setMode('split'), { icon: 'columns', when: () => !!current, keywords: 'split side by side 나란히 미리보기 나누기' }),
    C('view:read', '보기', '읽기 보기', () => (sideTurns() ? setSideMode('read') : setMode('read')), { icon: 'book', when: () => !!current, keywords: 'reading preview 미리보기 보기 전용' }),
    C('view:outline', '보기', '개요 보기', () => showRight('outline'), { icon: 'list', keywords: 'outline toc 목차 차례 제목' }),
    C('view:backlinks', '보기', '백링크 보기', () => showRight('backlinks'), { icon: 'link', keywords: 'backlinks unlinked mentions 링크되지 않은 언급 역링크 나를 가리키는' }),
    C('view:outgoing', '보기', '나가는 링크 보기', () => showRight('outgoing'), { icon: 'link-out', keywords: 'outgoing links' }),
    C('view:bookmarks', '보기', '북마크 보기', () => showRight('bookmarks'), { icon: 'bookmark', keywords: 'bookmarks starred' }),
    C('bookmark:toggle', '북마크', '현재 노트 북마크 넣기/지우기', () => toggleBookmark(current), { when: () => !!current, icon: 'bookmark', keywords: 'bookmark star 즐겨찾기 별표 고정' }),
    C('bookmark:heading', '북마크', '지금 보는 제목 북마크', () => { const hd = headingAtCursor(); if (!hd) { notice(canEdit() ? '커서 위에 제목(#)이 없습니다.' : '이 노트에는 제목(#)이 없습니다.', 2500); return; } toggleBookmark(canEdit() ? edPath() : current, hd.text); }, { when: () => !!current, icon: 'hash', keywords: 'bookmark heading' }),
    C('bookmark:list', '북마크', '북마크 목록', openBookmarkList, { icon: 'bookmark', keywords: 'bookmarks list 즐겨찾기' }),
    C('template:insert', '노트', '템플릿 넣기', openTemplates, { when: () => !!current, icon: 'template', keywords: 'template insert 템플릿 양식' }),
    C('app:toggle-left-sidebar', '보기', '왼쪽 사이드바 열기/닫기', () => { settings.left = !settings.left; saveSettings(); renderView(); }, { icon: 'panel-left', keywords: 'left sidebar' }),
    C('app:toggle-right-sidebar', '보기', '오른쪽 사이드바 열기/닫기', () => { settings.right = !settings.right; saveSettings(); renderView(); }, { icon: 'panel-right', keywords: 'right sidebar' }),
    C('app:settings', '설정', '설정 열기', () => (settingsOpen() ? closeSettings() : openSettings()), { hotkey: 'Mod+Comma', icon: 'settings', keywords: 'settings preferences options 환경설정 옵션 환경 설정' }),
    C('app:hotkeys', '설정', '단축키 바꾸기', () => openSettings('hotkeys'), { icon: 'command', keywords: 'hotkeys shortcuts keyboard 키보드 글쇠 핫키' }),
    C('app:toggle-theme', '모양', '다크 ↔ 라이트 테마 전환', toggleTheme, { icon: 'theme', keywords: 'theme dark light 어두운 밝은 다크 라이트 모드 야간 검은 흰 배경 색' }),
    C('app:readable', '모양', '읽기 폭 제한 켜기/끄기', () => { settings.readable = !settings.readable; saveSettings(); renderView(); }, { keywords: 'readable line length width 너비 넓게 좁게 가운데' }),
    C('app:font-up', '모양', '글자 크게 (확대)', () => setFont(1), { hotkey: 'Mod+Equal', keywords: 'font zoom in bigger 확대 글자 폰트 글씨 크기' }),
    C('app:font-down', '모양', '글자 작게 (축소)', () => setFont(-1), { hotkey: 'Mod+Minus', keywords: 'font zoom out smaller 축소 글자 폰트 글씨 크기' }),
    C('app:font-reset', '모양', '글자 크기 기본값', () => setFont(0), { hotkey: 'Mod+Digit0', keywords: 'font reset 폰트 글씨 크기 처음' }),
    C('app:zoom-in', '모양', '화면 확대', () => setUiZoom(1), { hotkey: 'Mod+Shift+Equal', when: () => !!(native && native.zoom), keywords: 'zoom in 확대 크게 화면' }),
    C('app:zoom-out', '모양', '화면 축소', () => setUiZoom(-1), { hotkey: 'Mod+Shift+Minus', when: () => !!(native && native.zoom), keywords: 'zoom out 축소 작게 화면' }),
    C('app:zoom-reset', '모양', '화면 크기 원래대로', () => setUiZoom(0), { hotkey: 'Mod+Shift+Digit0', when: () => !!(native && native.zoom), keywords: 'zoom reset 화면 크기' }),

    C('tab:new', '탭', '새 탭', () => newTab(), { hotkey: native ? 'Mod+KeyT' : 'Alt+KeyT', icon: 'plus', keywords: 'new tab' }),
    C('tab:close', '탭', '현재 탭 닫기', () => closeTab(), { hotkey: native ? 'Mod+KeyW' : 'Alt+KeyW', icon: 'x', keywords: 'close tab 창 닫기' }),
    C('tab:next', '탭', '다음 탭', () => cycleTab(1), { hotkey: native ? 'Mod+Tab' : 'Mod+PageDown', keywords: 'next tab' }),
    C('tab:prev', '탭', '이전 탭', () => cycleTab(-1), { hotkey: native ? 'Mod+Shift+Tab' : 'Mod+PageUp', keywords: 'previous tab' }),
    C('tab:close-others', '탭', '다른 탭 모두 닫기', () => { tabs = [tab()]; activateTab(0); }, { when: () => tabs.length > 1, keywords: 'close other tabs' }),
    C('tab:split-open', '탭', '현재 노트를 새 탭에서 열기', () => newTab(current), { when: () => !!current, keywords: 'duplicate tab' }),
    C('nav:back', '탐색', '뒤로', back, { hotkey: 'Alt+ArrowLeft', icon: 'arrow-left', keywords: 'back' }),
    C('nav:forward', '탐색', '앞으로', forward, { hotkey: 'Alt+ArrowRight', icon: 'arrow-right', keywords: 'forward' }),
    C('nav:random', '탐색', '무작위 노트 열기', () => { const a = Array.from(files.keys()).filter((p) => p !== current); if (a.length) open(a[Math.floor(Math.random() * a.length)]); else notice('열 다른 노트가 없습니다.', 2500); }, { keywords: 'random 랜덤 아무 노트 우연' }),
    C('explorer:collapse', '탐색', '파일 탐색기 모두 접기', collapseAll, { icon: 'collapse', keywords: 'collapse folders' }),
    C('explorer:reveal', '탐색', '파일 탐색기에서 현재 노트 보기', reveal, { when: () => !!current, keywords: 'reveal' }),
    C('nav:tags', '탐색', '태그 목록', openTags, { icon: 'hash', keywords: 'tags list 해시태그 꼬리표' }),
    C('graph:open', '탐색', '그래프 보기', () => (graph ? closeGraph() : openGraph()), { hotkey: 'Mod+Shift+KeyG', icon: 'graph', keywords: 'graph view network links 관계도 연결 지도 네트워크' }),
    C('search:vault', '검색', '보관함 전체 검색', () => { const st = ed().view.state, sel = st.selection.main; openSearch(ed().hasFocus() ? st.sliceDoc(sel.from, Math.min(sel.to, sel.from + 80)) : ''); }, { hotkey: 'Mod+Shift+KeyF', icon: 'search', keywords: 'search find in files full text 찾기 모든 노트 내용 검색' }),
    C('editor:toggle-pair', '편집기', '괄호·기호 자동 짝 맞추기 켜기/끄기', () => {
      settings.autoPair = settings.autoPair === false;
      saveSettings();
      editor.setAutoPair(settings.autoPair);
      notice('자동 짝 맞추기 ' + (settings.autoPair ? '켬' : '끔'), 1200);
    }, { keywords: 'auto pair brackets close' }),
    C('editor:undo', '편집기', '실행 취소', () => run('undo'), { hotkey: 'Mod+KeyZ', when: hasEditor, icon: 'undo', keywords: 'undo 되돌리기 취소' }),
    C('editor:redo', '편집기', '다시 실행', () => run('redo'), { hotkey: 'Mod+Shift+KeyZ', when: hasEditor, icon: 'redo', keywords: 'redo 되돌리기 취소 다시' }),
    C('editor:indent', '편집기', '들여쓰기', () => run('indent'), { when: hasEditor, icon: 'indent', keywords: 'indent tab' }),
    C('editor:outdent', '편집기', '내어쓰기', () => run('outdent'), { when: hasEditor, icon: 'outdent', keywords: 'outdent' }),
    C('editor:hide-keyboard', '편집기', '키보드 닫기', () => { const a = document.activeElement; if (editsText(a)) a.blur(); }, { when: () => !!mobile, icon: 'keyboard', keywords: 'keyboard hide' }),
    C('latex:symbols', '편집기', '수식 기호 넣기 (기호 팔레트)', () => openSymbols(), { hotkey: 'Mod+Alt+KeyM', when: hasEditor, icon: 'sigma', keywords: 'latex math symbol palette greek 기호 그리스 수식 적분 화살표 특수 문자 레이텍 라텍스' }),
    C('latex:expand', '편집기', '수식 스니펫 펼치기', () => { ed().focus(); if (!run('latexExpand', latexOptions())) notice('커서 앞에 펼칠 스니펫(예: sum, @a, mk)이 없습니다.', 2200); },
      { when: hasEditor, icon: 'wand', keywords: 'latex suite snippet expand 스니펫 수식' }),
    C('editor:complete', '편집기', '자동완성 열기', () => { ed().focus(); run('complete'); }, { hotkey: 'Mod+Space', when: hasEditor, keywords: 'autocomplete suggest 자동 완성 추천' }),
    C('editor:toggle-live', '편집기', '라이브 프리뷰 ↔ 소스 모드 전환', toggleLive, { icon: 'pencil', keywords: 'live preview source mode toggle 원문 보기 마크다운' }),
    C('editor:toggle-focus', '편집기', '집중 모드 켜기/끄기', () => { changed('focusMode', !settings.focusMode); notice('집중 모드 ' + (settings.focusMode ? '켬' : '끔'), 1500); }, { icon: 'book', keywords: 'focus mode dim zen 몰입' }),
    C('editor:toggle-typewriter', '편집기', '타자기 스크롤 켜기/끄기', () => { changed('typewriter', !settings.typewriter); notice('타자기 스크롤 ' + (settings.typewriter ? '켬' : '끔'), 1500); }, { icon: 'keyboard', keywords: 'typewriter scroll center' }),
    C('editor:find', '편집기', '이 노트에서 찾기 / 바꾸기', () => { if (!canEdit() && previewVisible()) openPreviewFind(); else { ed().focus(); run('find'); } }, { hotkey: 'Mod+KeyF', when: () => canEdit() || previewVisible(), icon: 'search', keywords: 'find replace search 찾기 바꾸기 읽기' }),

    C('fmt:bold', '서식', '굵게', () => run('wrap', '**'), { cell: ['**'], hotkey: 'Mod+KeyB', when: hasEditor, keywords: 'bold strong 볼드 진하게 두껍게' }),
    C('fmt:italic', '서식', '기울임', () => run('wrap', '*'), { cell: ['*'], hotkey: 'Mod+KeyI', when: hasEditor, keywords: 'italic emphasis 이탤릭 비스듬히' }),
    C('fmt:highlight', '서식', '형광펜', () => highlight(settings.highlightColor || ''), { cell: () => hlMarks(settings.highlightColor || ''), hotkey: 'Mod+Shift+KeyH', icon: 'highlighter', when: hasEditor, keywords: 'highlight mark 하이라이트 강조 마커' }),
    C('fmt:highlight-color', '서식', '형광펜 색 고르기…', pickHighlight, { cell: 'pick', hotkey: 'Mod+Alt+KeyH', icon: 'highlighter', when: hasEditor, keywords: 'highlight color mark' }),
    C('fmt:underline', '서식', '밑줄  ++ ++', () => run('wrap', '++'), { cell: ['++'], hotkey: 'Mod+KeyU', when: hasEditor, keywords: 'underline 언더라인' }),
    C('fmt:strike', '서식', '취소선', () => run('wrap', '~~'), { cell: ['~~'], hotkey: 'Mod+Shift+KeyX', when: hasEditor, keywords: 'strikethrough 가운데줄 줄 긋기 삭제선' }),
    C('fmt:code', '서식', '인라인 코드', () => run('wrap', '`'), { cell: ['`'], hotkey: 'Mod+Backquote', when: hasEditor, keywords: 'inline code 코드 글꼴' }),
    C('fmt:ruby', '서식', '읽기 표기 넣기 (위)  {漢字|한자}', () => run('insertRuby'), { hotkey: 'Alt+KeyR', when: hasEditor, keywords: 'ruby furigana hanja reading 루비 위' }),
    C('fmt:ruby-under', '서식', '읽기 표기 넣기 (아래)  {漢字||한자}', () => run('insertRubyUnder'), { hotkey: 'Alt+Shift+KeyR', when: hasEditor, keywords: 'ruby under below reading 루비 아래 밑' }),
    C('fmt:link', '서식', '링크 넣기', () => run('insertLink'), { hotkey: 'Mod+KeyK', icon: 'link', when: hasEditor, keywords: 'link url 하이퍼링크 주소 웹' }),
    C('fmt:wikilink', '서식', '내부 링크 넣기  [[ ]]', () => run('wrap', '[[', ']]'), { cell: ['[[', ']]'], when: hasEditor, keywords: 'wikilink internal link 노트 연결 위키링크' }),
    C('fmt:task', '서식', '할 일 체크 전환', () => run('toggleTask'), { hotkey: 'Mod+Enter', icon: 'check', when: hasEditor, keywords: 'task todo checkbox 체크박스 체크리스트 할일 투두' }),
    C('fmt:quote', '서식', '인용문', () => run('toggleQuote'), { when: hasEditor, keywords: 'quote blockquote 인용구' }),
    C('fmt:bullet', '서식', '글머리 목록', () => run('toggleList', 'bullet'), { when: hasEditor, icon: 'list', keywords: 'bullet list unordered 목록 불릿 점 글머리표 리스트' }),
    C('fmt:numbered', '서식', '번호 목록', () => run('toggleList', 'number'), { when: hasEditor, keywords: 'numbered ordered list 번호 숫자 순서 리스트' }),
    C('fmt:table', '서식', '표 넣기', () => run('insertTable', 2, 1), { when: hasEditor, keywords: 'table insert 표' }),
    C('planner:insert', '계획표', '계획표 넣기 (틀)…', () => insertPlanner(), { when: hasEditor, icon: 'clock', keywords: 'planner schedule daily plan timetable 계획표 일정 하루 시간표 틀 템플릿' }),
    C('planner:shift', '계획표', '모든 시간 밀기 · 당기기…', () => plannerCommand('shift'), { when: hasEditor, icon: 'clock', keywords: 'planner shift time delay 계획표 시간 밀기 당기기 미루기 분' }),
    C('planner:shift-from', '계획표', '이 행부터 밀기 · 당기기…', () => plannerCommand('from'), { when: hasEditor, icon: 'clock', keywords: 'planner shift from here 계획표 여기부터 밀기 늦어짐' }),
    C('planner:next-row', '계획표', '다음 시간 행 넣기', () => plannerCommand('row'), { when: hasEditor, icon: 'row-insert-bottom', keywords: 'planner add row 계획표 행 추가' }),
    C('planner:done', '계획표', '끝낸 일 표시 켜기 · 끄기', () => plannerCommand('done'), { when: hasEditor, icon: 'check', keywords: 'planner done complete strike 계획표 완료 끝 취소선' }),
    C('planner:summary', '계획표', '시간 요약', () => plannerCommand('summary'), { when: hasEditor, icon: 'chart', keywords: 'planner summary total 계획표 합계 요약 공부 시간' }),
    C('fmt:hr', '서식', '가로줄 넣기  ---', () => run('insertRule'), { when: hasEditor, keywords: 'horizontal rule divider 구분선' }),
    C('table:rowAbove', '표', '위에 행 넣기', () => tableOp('rowAbove'), { when: hasEditor, icon: 'table', keywords: 'table 표 row insert above 행 추가' }),
    C('table:rowBelow', '표', '아래에 행 넣기', () => tableOp('rowBelow'), { when: hasEditor, icon: 'table', keywords: 'table 표 row insert below 행 추가' }),
    C('table:delRow', '표', '이 행 지우기', () => tableOp('delRow'), { when: hasEditor, icon: 'table', keywords: 'table 표 row delete remove 행 삭제' }),
    C('table:colLeft', '표', '왼쪽에 열 넣기', () => tableOp('colLeft'), { when: hasEditor, icon: 'table', keywords: 'table 표 column insert left 열 추가' }),
    C('table:colRight', '표', '오른쪽에 열 넣기', () => tableOp('colRight'), { when: hasEditor, icon: 'table', keywords: 'table 표 column insert right 열 추가' }),
    C('table:delCol', '표', '이 열 지우기', () => tableOp('delCol'), { when: hasEditor, icon: 'table', keywords: 'table 표 column delete remove 열 삭제' }),
    C('table:rowUp', '표', '행을 위로 옮기기', () => tableOp('rowUp'), { when: hasEditor, icon: 'table', keywords: 'table 표 row move up 행 이동' }),
    C('table:rowDown', '표', '행을 아래로 옮기기', () => tableOp('rowDown'), { when: hasEditor, icon: 'table', keywords: 'table 표 row move down 행 이동' }),
    C('table:colPrev', '표', '열을 왼쪽으로 옮기기', () => tableOp('colPrev'), { when: hasEditor, icon: 'table', keywords: 'table 표 column move left 열 이동' }),
    C('table:colNext', '표', '열을 오른쪽으로 옮기기', () => tableOp('colNext'), { when: hasEditor, icon: 'table', keywords: 'table 표 column move right 열 이동' }),
    C('table:alignLeft', '표', '열 왼쪽 정렬', () => tableOp('alignLeft'), { when: hasEditor, icon: 'table', keywords: 'table 표 align left 정렬' }),
    C('table:alignCenter', '표', '열 가운데 정렬', () => tableOp('alignCenter'), { when: hasEditor, icon: 'table', keywords: 'table 표 align center 정렬' }),
    C('table:alignRight', '표', '열 오른쪽 정렬', () => tableOp('alignRight'), { when: hasEditor, icon: 'table', keywords: 'table 표 align right 정렬' }),
    C('table:format', '표', '칸 너비 맞추기 (정리)', () => tableOp('format'), { when: hasEditor, icon: 'table', keywords: 'table 표 format tidy align 정리 맞추기' }),
    C('editor:fold-toggle', '편집기', '접기/펼치기 전환', () => run('foldToggle'), { when: hasEditor, keywords: 'fold unfold toggle collapse 접기' }),
    C('editor:fold-all', '편집기', '모두 접기', () => { if (canEdit()) run('foldAll'); if (ed() === editor && previewVisible()) foldAllHeadings(true); }, { when: () => !!current, keywords: 'fold all collapse 접기' }),
    C('editor:unfold-all', '편집기', '모두 펼치기', () => { if (canEdit()) run('unfoldAll'); if (ed() === editor && previewVisible()) foldAllHeadings(false); }, { when: () => !!current, keywords: 'unfold all expand 펼치기' }),
    C('note:extract', '노트', '고른 글을 새 노트로 옮기기', extractSelection, { when: hasEditor, icon: 'file-plus', keywords: 'extract selection note composer split 추출 나누기' }),
    C('note:merge', '노트', '현재 노트를 다른 노트에 합치기', mergeInto, { when: () => !!current, keywords: 'merge note composer 합치기' }),
    C('fmt:codeblock', '서식', '코드 블록 넣기', () => run('insertCodeBlock'), { when: hasEditor, keywords: 'code block fence 프로그램 소스 코드' }),
    C('fmt:h1', '서식', '제목 1', () => run('setHeading', 1), { when: hasEditor, keywords: 'heading 1 큰 제목 헤딩' }),
    C('fmt:h2', '서식', '제목 2', () => run('setHeading', 2), { when: hasEditor, keywords: 'heading 2 중간 제목 헤딩' }),
    C('fmt:h3', '서식', '제목 3', () => run('setHeading', 3), { when: hasEditor, keywords: 'heading 3 작은 제목 헤딩' }),
    C('fmt:h0', '서식', '본문으로 (제목 없애기)', () => run('setHeading', 0), { when: hasEditor, keywords: 'paragraph normal text' }),
    C('fmt:sup', '서식', '위첨자  ^ ^', () => run('wrap', '^'), { cell: ['^'], when: hasEditor, keywords: 'superscript 제곱 지수' }),
    C('fmt:sub', '서식', '아래첨자  ~ ~', () => run('wrap', '~'), { cell: ['~'], when: hasEditor, keywords: 'subscript' }),
    C('fmt:kbd', '서식', '키 표시  {{Ctrl+C}}', () => run('wrap', '{{', '}}'), { cell: ['{{', '}}'], when: hasEditor, keywords: 'keyboard key kbd 단축키 글쇠' }),
    C('fmt:comment', '서식', '주석  %% %%', () => run('wrap', '%%'), { cell: ['%%'], hotkey: 'Mod+Slash', when: hasEditor, keywords: 'comment hide 메모 숨기기' }),
    C('fmt:math', '서식', '수식  $ $', () => run('wrap', '$'), { cell: ['$'], hotkey: 'Mod+KeyM', when: hasEditor, keywords: 'math latex katex inline 레이텍 라텍 라텍스' }),
    C('fmt:mathblock', '서식', '수식 블록  $$', () => run('insertMathBlock'), { when: hasEditor, keywords: 'math block latex display 레이텍 라텍 라텍스 수식' }),
    C('fmt:callout', '서식', '콜아웃 넣기  > [!note]', () => insertCallout(), { when: hasEditor, icon: 'info', keywords: 'callout admonition note 상자 박스 알림 강조' }),

    C('vault:menu', '보관함', '보관함 관리…', () => vaultMenu(), { icon: 'vault', keywords: 'vault switch manage 보관함 바꾸기 전환' }),
    C('vault:open-folder', '보관함', '다른 폴더를 보관함으로 열기', openFolder, { icon: 'folder-open', when: () => !mobile, keywords: 'open folder directory disk vault' }),
    C('vault:backup', '보관함', '보관함 백업하기 (.zip 파일로)', backupVault, { icon: 'download', when: () => vault.kind !== 'none', keywords: 'backup export zip 백업 내보내기 아이폰 안드로이드' }),
    C('note:style', '노트', '이 노트의 색 · 아이콘 바꾸기', () => { const r = el.tree.querySelector('.tree-item.is-active'); const b = r ? r.getBoundingClientRect() : { right: 300, top: 120 }; pickTreeStyle(current, false, b.right + 4, b.top); }, { icon: 'palette', when: () => !!current, keywords: 'color icon folder style 색 아이콘 색깔 꾸미기 iconize' }),
    C('import:hwpx', '파일', '한글 문서(.hwpx) 가져오기', importHwpx, { icon: 'upload', when: () => !!window.FluoriteHwpxImport, keywords: 'import hwp hwpx hangul hancom 한글 한컴 아래아 가져오기 변환' }),
    C('vault:import', '보관함', '백업·노트 가져오기 (.zip / .md / .hwpx)', importVault, { icon: 'upload', when: () => vault.kind !== 'none', keywords: 'import restore zip 복원 가져오기 아이폰 안드로이드' }),
    C('vault:local', '보관함', '브라우저 보관함으로 돌아가기', useLocalVault, { icon: 'database', when: () => !native && !mobile && vault.kind !== 'local', keywords: 'browser local' }),
    C('vault:reveal', '보관함', '탐색기에서 현재 노트 위치 열기', () => native.reveal(vault.root, current || ''), { icon: 'external', when: () => !!native && vault.kind === 'native', keywords: 'show in explorer folder system' }),

    C('export:html', '내보내기', 'HTML 파일로 내보내기', exportHTML, { icon: 'download', when: () => !!current, keywords: 'export html 웹 페이지 저장' }),
    C('export:md', '내보내기', '마크다운 파일 내려받기', exportMD, { icon: 'download', when: () => !!current, keywords: 'download markdown md 저장 내보내기' }),
    C('export:copy-html', '내보내기', 'HTML 복사', copyHTML, { when: () => !!current, keywords: 'copy html clipboard' }),
    C('export:pdf', '내보내기', 'PDF 파일로 저장', exportPDF, { icon: 'download', when: () => !!current && !mobile, keywords: 'export pdf save 피디에프 내보내기' }),
    C('export:docx', '내보내기', 'Word 문서(.docx)로 저장', exportDOCX, { icon: 'download', when: () => !!current && !!window.FluoriteDocx, keywords: 'export word docx 워드 내보내기 마이크로소프트' }),
    C('note:quick', '노트', '빠른 메모 (오늘의 노트에 덧붙이기)', () => quickMemo(), { hotkey: 'Mod+Alt+KeyN', icon: 'pencil', keywords: 'quick note capture memo 빠른 메모 적기 오늘' }),
    C('pane:side-open', '보기', '옆에 열기 (화면 나누기)', () => pickSide(), { hotkey: 'Mod+Backslash', icon: 'columns', keywords: 'split side by side 화면 나누기 나란히 옆 창 두 노트' }),
    C('pane:side-current', '보기', '지금 노트를 옆 창에서 읽기', () => openSide(current, 'read'), { icon: 'columns', when: () => !!current, keywords: 'split side 화면 나누기 옆 창' }),
    C('pane:side-swap', '보기', '옆 창과 주 창 바꾸기', () => swapSide(), { icon: 'columns', when: () => !!sideState && !!current, keywords: 'split swap 화면 나누기 바꾸기' }),
    C('pane:side-close', '보기', '옆 창 닫기', () => closeSide(), { icon: 'x', when: () => !!sideState, keywords: 'split close 화면 나누기 닫기' }),
    C('note:lock', '노트', '노트 잠그기 (비밀번호)', () => lockNote(), { icon: 'lock', when: () => !!current && !!window.FluoriteLock && !isLockedNote(current), keywords: 'lock encrypt password 잠금 암호 비밀번호 잠그기 일기' }),
    C('note:unlock', '노트', '잠금 풀기 (비밀번호 없애기)', () => unlockForever(), { icon: 'unlock', when: () => !!current && unlocked.has(current), keywords: 'unlock decrypt 잠금 풀기 해제' }),
    C('note:lock-password', '노트', '잠긴 노트 비밀번호 바꾸기', () => changeLockPassword(), { icon: 'key', when: () => !!current && unlocked.has(current), keywords: 'lock password change 비밀번호 바꾸기' }),
    C('note:relock', '노트', '잠금 노트 모두 다시 잠그기', () => relockAll(), { icon: 'lock', when: () => unlocked.size > 0, keywords: 'lock again relock 다시 잠그기' }),
    C('sync:now', '동기화', '지금 동기화 (GitHub)', () => syncNow(), { icon: 'refresh', keywords: 'sync github 동기화 맞추기 백업 다른 기기' }),
    C('sync:settings', '동기화', '동기화 설정 열기', () => openSettings('sync'), { icon: 'settings', keywords: 'sync settings github 동기화 설정' }),
    C('file:attach', '서식', '그림 · 파일 넣기…', pickAttach, { icon: 'image', when: () => !!current, keywords: 'image picture photo file attach insert 사진 이미지 그림 갤러리 카메라 첨부 파일 삽입 올리기 동영상 영상 소리 pdf' }),
    C('ink:new', '편집기', '손글씨 넣기 (펜 · 마우스로 그리기)', () => newInk(), { icon: 'pencil', when: () => !!current && !!window.FluoriteInk, keywords: 'ink draw pen handwriting sketch 필기 그리기 그림판 펜' }),
    C('ink:edit', '편집기', '커서 위의 손글씨 고치기', () => editInkAtCursor(), { icon: 'pencil', when: () => !!current && !!window.FluoriteInk && hasEditor(), keywords: 'ink edit 필기 고치기' }),
    C('export:tex', '내보내기', 'LaTeX 파일(.tex)로 저장 (Overleaf · XeLaTeX)', exportTEX, { icon: 'download', when: () => !!current && !!window.FluoriteTex, keywords: 'export latex tex overleaf xelatex 레이텍 라텍 오버리프 라텍스' }),
    C('export:hwpx', '내보내기', '한글 문서(.hwpx)로 저장', exportHWPX, { icon: 'download', when: () => !!current && !!window.FluoriteHwp, keywords: 'export hwp hwpx hangul hancom 한글 한컴 아래아' }),
    C('edit:copy-hwp-eq', '편집', '수식을 한글 수식으로 복사', copyHwpEquation, { when: () => !!current && !!window.FluoriteHwp && hasEditor(), keywords: 'hwp hancom equation latex 한글 수식 복사' }),
    C('export:print', '내보내기', '인쇄', printNote, { when: () => !!current && !mobile, keywords: 'print 프린트 출력 종이' }),
    C('app:update-check', '앱', '업데이트 확인', () => { if (native && native.update) { openSettings('general'); native.update.check(); } else checkMobileUpdate({ manual: true }); }, { when: () => !!(native && native.update) || !!(mobile && mobile.AppUpdate), keywords: 'update 업데이트 새 버전 apk 최신' }),
    C('app:update-install-mobile', '앱', '받아 둔 새 버전 설치', () => installMobileUpdate(), { when: () => !!(mobile && mobile.AppUpdate) && mUpdate.state === 'ready', keywords: 'update install apk 업데이트 설치' }),
    C('app:update-install', '앱', '업데이트 설치하고 다시 시작', () => installUpdate(), { when: () => !!(native && native.update) && updateStatus.state === 'ready', keywords: 'update install' }),

    C('help:syntax', '도움말', 'Fluorite 문법 안내 열기', () => navigate('Fluorite 문법 안내'), { icon: 'help', keywords: 'help syntax guide 마크다운 문법 도움말' }),
    C('help:manual', '도움말', '사용 설명서 열기 (처음 쓰는 분께)', openManual, { icon: 'help', keywords: 'help manual guide tutorial beginner 사용법 설명서 처음 초보 도움말' }),
    C('help:restore', '도움말', '안내 노트 최신판으로 바꾸기', restoreWelcome, { keywords: 'welcome restore update guide' }),
    C('help:about', '도움말', 'Fluorite 버전 보기', showAbout, { icon: 'info', keywords: 'about version 정보' })
  ];
  // 아이콘을 따로 적지 않은 명령 – 명령 팔레트 · / 명령 목록에 ⌘ 대신 하는 일에 맞는 선 아이콘
  const CMD_ICONS = {
    'note:save': 'check', 'editor:toggle-pair': 'brackets', 'editor:complete': 'list', 'fmt:bold': 'bold', 'fmt:italic': 'italic', 'fmt:underline': 'underline',
    'fmt:strike': 'strike', 'fmt:code': 'code', 'fmt:ruby': 'type', 'fmt:ruby-under': 'type', 'fmt:wikilink': 'link', 'fmt:quote': 'quote', 'fmt:numbered': 'list-ordered',
    'fmt:table': 'table', 'fmt:hr': 'minus', 'editor:fold-toggle': 'fold', 'editor:fold-all': 'fold', 'editor:unfold-all': 'fold', 'note:merge': 'file-plus',
    'fmt:codeblock': 'code', 'fmt:h1': 'heading', 'fmt:h2': 'heading', 'fmt:h3': 'heading', 'fmt:h0': 'type', 'fmt:sup': 'superscript', 'fmt:sub': 'subscript',
    'fmt:kbd': 'keyboard', 'fmt:comment': 'eye-off', 'fmt:math': 'sigma', 'fmt:mathblock': 'sigma', 'export:copy-html': 'copy', 'export:print': 'printer'
  };
  commands.forEach((c) => { if (!c.icon && CMD_ICONS[c.id]) c.icon = CMD_ICONS[c.id]; });
  const cmdById = new Map(commands.map((c) => [c.id, c]));

  /* 핵심 기능 (Obsidian 의 Core plugins) – 쓰지 않는 기능은 끄면 명령·단추·패널이 사라진다 */
  const FEATURES = [
    ['graph', '그래프 보기', '노트와 링크를 점과 선으로 보여 줍니다.', ['graph:open']],
    ['outline', '개요', '오른쪽 사이드바의 제목 목록입니다.', ['view:outline'], 'outline'],
    ['backlinks', '백링크', '이 노트를 가리키는 노트와 링크되지 않은 언급을 보여 줍니다.', ['view:backlinks'], 'backlinks'],
    ['outgoing', '나가는 링크', '이 노트가 가리키는 노트와 아직 없는 노트를 보여 줍니다.', ['view:outgoing'], 'outgoing'],
    ['bookmarks', '북마크', '자주 여는 노트와 제목을 모아 둡니다.', ['view:bookmarks', 'bookmark:toggle', 'bookmark:heading', 'bookmark:list'], 'bookmarks'],
    ['daily', '오늘의 노트', '날짜 이름의 노트를 한 번에 엽니다.', ['note:daily']],
    ['templates', '템플릿', '템플릿 폴더의 노트를 커서 자리에 넣습니다.', ['template:insert']],
    ['composer', '노트 합치기 · 나누기', '고른 글을 새 노트로 옮기거나 노트를 다른 노트에 합칩니다.', ['note:extract', 'note:merge']],
    ['tags', '태그 목록', '보관함의 태그와 노트 수를 보여 줍니다.', ['nav:tags']],
    ['random', '무작위 노트', '아무 노트나 하나 엽니다.', ['nav:random']],
    ['symbols', '수식 기호 팔레트', '기호를 이름으로 찾아 넣습니다 (Ctrl+Alt+M).', ['latex:symbols']],
    ['export', '내보내기', 'PDF · Word · 한글 · LaTeX · HTML · 마크다운으로 내보내기와 인쇄.', ['export:html', 'export:md', 'export:copy-html', 'export:pdf', 'export:docx', 'export:hwpx', 'export:tex', 'export:print']]
  ];
  const featureOn = (id) => !(settings.features && settings.features[id] === false);
  const featureOfCmd = new Map();
  for (const [fid, , , ids] of FEATURES) for (const id of ids) {
    const c = cmdById.get(id);
    if (!c) continue;
    featureOfCmd.set(id, fid);
    const w = c.when;
    c.when = () => featureOn(fid) && (!w || w());
  }
  function applyFeatures() {
    $$('[data-cmd]').forEach((n) => { const f = featureOfCmd.get(n.dataset.cmd); if (f) n.hidden = !featureOn(f); });
    $$('[data-rtab]').forEach((n) => { const f = FEATURES.find((x) => x[4] === n.dataset.rtab); if (f) n.hidden = !featureOn(f[0]); });
    const cur = FEATURES.find((x) => x[4] === settings.rightTab);
    if (cur && !featureOn(cur[0])) { const first = FEATURES.find((x) => x[4] && featureOn(x[0])); settings.rightTab = first ? first[4] : 'outline'; }
  }
  applyFeatures();

  function hotkeyLabel(hk) {
    return hk.split('+').map((k) => ({
      Mod: IS_MAC ? '⌘' : 'Ctrl', Shift: IS_MAC ? '⇧' : 'Shift', Alt: IS_MAC ? '⌥' : 'Alt',
      ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Enter: '↵', Backquote: '`', Equal: '=', Minus: '-',
      Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Space: 'Space'
    }[k] || k.replace(/^Key|^Digit/, '')));
  }
  function matchHotkey(e, hk) {
    const parts = hk.split('+');
    const code = parts[parts.length - 1];
    const mod = parts.includes('Mod'), shift = parts.includes('Shift'), alt = parts.includes('Alt');
    const isMod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (isMod !== mod || e.shiftKey !== shift || e.altKey !== alt) return false;
    if (code === 'Equal' && (e.code === 'NumpadAdd' || e.key === '+')) return true;
    if (code === 'Minus' && e.code === 'NumpadSubtract') return true;
    return e.code === code || (code === 'Enter' && e.key === 'Enter');
  }
  // 보이는 노트에 대고 하는 일 – 그래프가 덮고 있으면 먼저 걷는다 (제목 칸 · 찾기 막대가 가려진 채 글쇠를 받았다)
  const ON_NOTE = /^(view:(toggle-mode|edit|split|read)|note:(rename|add-property)|template:insert|editor:(find|fold-all|unfold-all)|latex:expand|ink:)/;
  function runCommand(id) {
    const c = cmdById.get(id);
    // 아직 보관함을 여는 중 – 다 연 뒤에 한다 (노트가 없는 줄 알고 오늘의 노트 같은 것을 새로 만들지 않게)
    if (c && opening && !/^(app|view):/.test(id)) { vaultReady.then(() => runCommand(id)); return true; }
    if (!c || (c.when && !c.when())) return false;
    if (graph && ON_NOTE.test(id)) closeGraph();
    settings.recentCmds = [id].concat(settings.recentCmds.filter((x) => x !== id)).slice(0, 6);
    saveSettings();
    // 표 칸(격자)을 고치는 중 – 단축키 · 휴대폰 편집 도구 막대에서 온 편집기 명령은 그 칸에 (편집기 쪽 커서 자리를 바꾸지 않게)
    const cell = c.when === hasEditor ? activeCell() : null;
    if (cell) { cellCommand(c, cell); return true; }
    c.run();
    return true;
  }
  // 표 명령을 고치던 칸(r: 0 은 머리 행)에 – 편집기 쪽 커서는 표 밖에 있어 tableOp 이 닿지 않는다
  const CELL_OPS = {
    rowAbove: (g, r) => r > 0 && g.insertRow(r), rowBelow: (g, r) => g.insertRow(r + 1), delRow: (g, r) => g.delRow(r),
    rowUp: (g, r) => r > 1 && g.moveRow(r, r - 1), rowDown: (g, r) => r > 0 && r < g.rows() - 1 && g.moveRow(r, r + 1),
    colLeft: (g, r, c) => g.insertCol(c), colRight: (g, r, c) => g.insertCol(c + 1), delCol: (g, r, c) => g.delCol(c),
    colPrev: (g, r, c) => g.moveCol(c, c - 1), colNext: (g, r, c) => g.moveCol(c, c + 1),
    alignLeft: (g, r, c) => g.alignCol(c, 'left'), alignCenter: (g, r, c) => g.alignCol(c, 'center'), alignRight: (g, r, c) => g.alignCol(c, 'right'),
    format: (g) => g.tidy()
  };
  function cellCommand(c, cell) {
    if (c.cell === 'pick') { pickHighlight(); return; }
    if (c.cell) { cellWrap(cell, typeof c.cell === 'function' ? c.cell() : c.cell); return; }
    // 들여쓰기 · 내어쓰기 → 다음 · 이전 칸 (Tab · Shift+Tab 과 같게)
    if (c.id === 'editor:indent' || c.id === 'editor:outdent') { cell.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: c.id === 'editor:outdent', bubbles: true, cancelable: true })); return; }
    // 되돌리기: 칸에 친 글은 바로 문서에 들어가 있어 편집기의 되돌리기가 칸에도 맞다
    if (c.id === 'editor:undo' || c.id === 'editor:redo') { c.run(); return; }
    if (/^planner:(?!insert)/.test(c.id)) { c.run(); return; }
    const op = /^table:(\w+)$/.exec(c.id);
    if (op) { if (!CELL_OPS[op[1]](cell.grid, cell.r, cell.c)) notice('이 칸에서는 할 수 없습니다.', 2200); return; }
    notice('표 칸 안에서는 쓸 수 없는 명령입니다 – 칸 밖에서 써 주세요.', 2600);
  }

  function openPalette() {
    const restoreTarget = ed().hasFocus() ? ed() : null;
    modal.open({
      placeholder: '명령을 입력하세요…  (초성 검색 가능: ㅎㄱㅍ)',
      emptyText: '일치하는 명령이 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '실행'], ['esc', '닫기']],
      items: (q) => {
        const avail = commands.filter((c) => c.id !== 'palette:open' && (!c.when || c.when()));
        let list;
        if (!q.trim()) {
          const recent = settings.recentCmds.map((id) => avail.find((c) => c.id === id)).filter(Boolean);
          list = recent.map((c) => ({ c, idx: null, recent: true }))
            .concat(avail.filter((c) => !recent.includes(c)).map((c) => ({ c, idx: null })));
        } else {
          list = [];
          for (const c of avail) {
            const label = c.group + ': ' + c.name;
            let m = fuzzy(q, label);
            if ((!m || m.score < 60) && c.keywords) { const k = byWords(q, c.keywords); if (k != null && (!m || k > m.score)) m = { score: k, idx: m ? m.idx : [] }; }
            if (m) list.push({ c, idx: m.idx, score: m.score + (c.name.toLowerCase().startsWith(q.trim().toLowerCase()) ? 40 : 0) });
          }
          list.sort((a, b) => b.score - a.score);
        }
        return list.map(({ c, idx, recent }) => {
          const label = c.group + ': ' + c.name;
          const g = c.group.length + 2;
          const titleHtml = idx
            ? '<span class="s-group">' + markHits(label.slice(0, g), idx.filter((i) => i < g)) + '</span>' + markHits(label.slice(g), idx.filter((i) => i >= g).map((i) => i - g))
            : '<span class="s-group">' + esc(c.group) + ': </span>' + esc(c.name);
          return {
            html: titleHtml,
            icon: c.icon || null,
            aux: (recent ? '<span class="s-badge">최근</span>' : '') + (hotkeyOf(c) ? hotkeyLabel(hotkeyOf(c)).map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : ''),
            keepFocus: !!restoreTarget && touchScreen(),      // 손가락 화면은 편집기 명령일 때만 초점(자판)을 돌려준다
            run: () => {
              if (restoreTarget && c.when === hasEditor) restoreTarget.focus();
              runCommand(c.id);
            }
          };
        });
      }
    });
  }

  function openSwitcher() {
    modal.open({
      placeholder: '노트 이름을 입력하세요…',
      emptyText: '노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['Shift ↵', '새로 만들기'], ['esc', '닫기']],
      onShiftEnter: (q) => q.trim() && navigate(q.trim()),
      items: (q) => {
        const paths = recentPaths().filter((p) => !isExcluded(p));
        let list;
        if (!q.trim()) list = paths.map((p) => ({ p, idx: [] }));
        else {
          list = [];
          for (const p of paths) {
            const label = p.replace(/\.(md|markdown)$/i, '');
            const b = baseName(p);
            const mb = fuzzy(q, b);
            const mp = mb ? null : fuzzy(q, label);
            if (mb) list.push({ p, idx: mb.idx, score: mb.score + 5 });
            else if (mp) list.push({ p, idx: null, pathIdx: mp.idx, score: mp.score });
            else {
              // 별칭(aliases)으로도 찾는다 (Obsidian 과 같게)
              let best = null;
              for (const al of aliasesOf(files.get(p).content)) { const ma = fuzzy(q, al); if (ma && (!best || ma.score > best.m.score)) best = { al, m: ma }; }
              if (best) list.push({ p, idx: null, alias: best.al, aliasIdx: best.m.idx, score: best.m.score });
            }
          }
          list.sort((a, b) => b.score - a.score);
        }
        const items = list.slice(0, 60).map(({ p, idx, pathIdx, alias, aliasIdx }) => {
          const folder = folderOf(p);
          return {
            html: alias ? markHits(alias, aliasIdx) + ' <span class="s-group">↳ ' + esc(baseName(p)) + '</span>' : idx ? markHits(baseName(p), idx) : esc(baseName(p)),
            note: folder ? (pathIdx ? markHits(p.replace(/\.(md|markdown)$/i, ''), pathIdx) : esc(folder) + ' /') : '',
            icon: 'file',
            run: () => open(p)
          };
        });
        const name = q.trim();
        if (name && !resolve(name)) {
          items.push({ html: '새 노트 만들기: <b>' + esc(name) + '</b>', icon: 'file-plus', create: true, run: () => navigate(name) });
        }
        return items;
      }
    });
  }

  /* 템플릿 (Obsidian Templates) – 템플릿 폴더의 노트를 커서 자리에 넣는다
   *  {{title}} 노트 이름, {{date}} {{time}} 지금 날짜·시각, {{date:YYYY년 M월 D일}} 처럼 형식도.  속성은 없는 키만 합친다 */
  const templateFolder = () => (settings.templateFolder == null ? '템플릿' : settings.templateFolder).split('/').map(cleanName).filter(Boolean).join('/');
  function templatePaths() {
    const f = templateFolder();
    return f ? Array.from(files.keys()).filter((p) => p.startsWith(f + '/')).sort((a, z) => a.localeCompare(z, 'ko')) : [];
  }
  function fillTemplate(text, title) {
    const now = new Date();
    return text.replace(/\{\{\s*(date|time|title)(?::([^{}]+))?\s*\}\}/gi, (m, k, f) => {
      k = k.toLowerCase();
      if (k === 'title') return title || '';
      return formatDate(now, (f || (k === 'date' ? settings.templateDateFormat || 'YYYY-MM-DD' : settings.templateTimeFormat || 'HH:mm')).trim());
    });
  }
  function openTemplates() {
    if (!current) return;
    const list = templatePaths();
    if (!list.length) {
      notice('템플릿 폴더 “' + (templateFolder() || '(정하지 않음)') + '” 에 노트가 없습니다. 설정 → 템플릿에서 폴더를 정하거나 “예시 템플릿 만들기”를 누르세요.', 7000);
      return;
    }
    modal.open({
      placeholder: '넣을 템플릿 고르기…',
      emptyText: '맞는 템플릿이 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '넣기'], ['esc', '닫기']],
      items: (q) => list.filter((p) => !q.trim() || fuzzy(q, baseName(p))).map((p) => ({
        html: esc(baseName(p)), note: esc((files.get(p).content.replace(/^---[\s\S]*?\n---\n?/, '').trim().split('\n')[0] || '').slice(0, 60)), icon: 'template',
        keepFocus: true, run: () => insertTemplate(p)
      }))
    });
  }
  function insertTemplate(tplPath) {
    if (!current || !files.has(tplPath)) return;
    if (!canEdit()) setMode(settings.lastEditMode && settings.lastEditMode !== 'read' ? settings.lastEditMode : 'split');
    const raw = fillTemplate(files.get(tplPath).content, baseName(edPath()));
    const E = ed(), v = E.view;
    const changes = [];
    let body = raw;
    const tfm = fmOf(raw);
    if (tfm) {
      const rl = raw.split('\n');
      body = rl.slice(tfm.endLine + 1).join('\n');
      const doc = v.state.doc.toString();
      const cfm = fmOf(doc);
      if (!cfm) changes.push({ from: 0, insert: rl.slice(0, tfm.endLine + 1).join('\n') + '\n' });
      else {
        const have = new Set(cfm.entries.map((e) => e[0].toLowerCase()));
        const add = [];
        let take = false;
        for (const l of rl.slice(1, tfm.endLine)) {
          const m = /^([^\s#:\-][^:]*):/.exec(l);
          if (m) take = !have.has(m[1].trim().toLowerCase());
          if (take) add.push(l);
        }
        if (add.length) {
          const dl = doc.split('\n');
          let at = 0;
          for (let k = 0; k < cfm.endLine; k++) at += dl[k].length + 1;
          changes.push({ from: at, insert: add.join('\n') + '\n' });
        }
      }
    }
    const sel = v.state.selection.main;
    changes.push({ from: sel.from, to: sel.to, insert: body });
    const cs = v.state.changes(changes);
    v.dispatch({ changes: cs, selection: { anchor: cs.mapPos(sel.to, 1) }, scrollIntoView: true, userEvent: 'input' });
    E.focus();
  }
  async function makeSampleTemplates() {
    const f = templateFolder() || '템플릿';
    if (settings.templateFolder == null || !settings.templateFolder) { settings.templateFolder = f; saveSettings(); }
    const samples = {
      '회의록.md': '---\ntags: [회의]\n날짜: {{date}}\n---\n# {{title}}\n\n- 참석: \n- 안건: \n\n## 정리\n\n- [ ] \n',
      '공부 노트.md': '---\ntags: [공부]\n만든 날: {{date}} {{time}}\n---\n# {{title}}\n\n## 핵심\n\n\n## 예제\n\n$$\n\n$$\n\n## 질문\n\n- \n'
    };
    let n = 0;
    for (const [name, body] of Object.entries(samples)) {
      const p = f + '/' + name;
      if (!files.has(p)) { await createFile(p, body); n++; }
    }
    notice(n ? '“' + f + '” 폴더에 예시 템플릿 ' + n + '개를 만들었습니다.' : '예시 템플릿이 이미 있습니다.', 3000);
  }

  /* 페이지 미리보기 (Obsidian Page preview) – 링크에 마우스를 올리면 그 노트를 작은 창으로.
   *  편집기에서는 Ctrl(⌘)을 누른 채 올린다 (설정에서 바꿀 수 있음) */
  const hover = { el: null, timer: 0, hideTimer: 0, last: null };
  function hoverContent(target) {
    const hash = target.indexOf('#');
    const note = hash < 0 ? target : target.slice(0, hash);
    const path = note.trim() ? resolve(note) : current;
    if (!path) return { title: note, path: null, html: '<div class="hover-empty">아직 없는 노트입니다. 누르면 새로 만듭니다.</div>' };
    if (isLockedNote(path) && !unlocked.has(path)) return { title: baseName(path), path, html: '<div class="hover-empty locked-msg">' + flIcon('lock', 15) + '<span>잠긴 노트입니다.</span></div>' };
    let text = noteText(path);
    if (hash >= 0) text = sectionOf(text, target.slice(hash + 1));
    if (text.length > 30000) text = text.slice(0, 30000);
    let body;
    embedDepth++;
    try { body = within(path, () => sanitize(md.render(text, { resolve: linkResolve, embed: renderEmbed, properties: settings.propertiesView || 'visible' }))); } finally { embedDepth--; }
    return { title: baseName(path) + (hash >= 0 ? ' › ' + target.slice(hash + 1) : ''), path, html: sanitize(body) || '<div class="hover-empty">빈 노트입니다.</div>' };
  }
  function hideHover() {
    clearTimeout(hover.timer); clearTimeout(hover.hideTimer);
    const old = hover.el;
    hover.el = null;
    if (!old) return;
    if (!animOn()) { old.remove(); return; }
    old.classList.add('is-closing');
    setTimeout(() => old.remove(), 110);
  }
  const scheduleHideHover = () => { clearTimeout(hover.hideTimer); hover.hideTimer = setTimeout(hideHover, 300); };
  function showHover(anchor, target) {
    if (settings.hoverPreview === false || !target || !document.contains(anchor)) return;
    hideHover();
    const c = hoverContent(target);
    const pop = document.createElement('div');
    pop.className = 'hover-popover';
    pop.innerHTML = '<div class="hover-title" data-href="' + escAttr(target) + '">' + esc(c.title) + '</div><div class="hover-body markdown-preview">' + c.html + '</div>';
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = Math.min(480, window.innerWidth - 16);
    pop.style.width = w + 'px';
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    pop.addEventListener('mouseenter', () => clearTimeout(hover.hideTimer));
    pop.addEventListener('mouseleave', scheduleHideHover);
    pop.addEventListener('click', (e) => {
      const t = e.target.closest('.hover-title, a.internal-link');
      const tg = e.target.closest('a.tag');
      if (tg) { e.preventDefault(); hideHover(); showTag(tg.dataset.tag); return; }
      if (t) { e.preventDefault(); hideHover(); navigate(t.dataset.href, { newTab: e.ctrlKey || e.metaKey }); return; }
      const a = e.target.closest('a[href]');
      if (a && !a.getAttribute('href').startsWith('#')) { e.preventDefault(); openExternal(a.href); }
    });
    hover.el = pop;
  }
  const hoverLinkOf = (t) => (t && t.closest ? t.closest('a.internal-link, .cm-fl-wikilink') : null);
  if (!mobile) {
    document.addEventListener('mouseover', (e) => {
      const a = hoverLinkOf(e.target);
      if (!a || (hover.el && hover.el.contains(a))) return;
      const inEditor = !!a.closest('.cm-editor');
      hover.last = a;
      if (inEditor && settings.hoverEditorMod !== false && !(e.ctrlKey || e.metaKey)) return;
      clearTimeout(hover.timer); clearTimeout(hover.hideTimer);
      hover.timer = setTimeout(() => showHover(a, a.dataset.href || a.dataset.flHref), inEditor ? 150 : 450);
    });
    document.addEventListener('mouseout', (e) => {
      const a = hoverLinkOf(e.target);
      if (!a || (e.relatedTarget && a.contains(e.relatedTarget))) return;
      if (hover.last === a) hover.last = null;
      clearTimeout(hover.timer);
      scheduleHideHover();
    });
    // 링크 위에 마우스를 둔 채 Ctrl 을 누르면 바로
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Control' || e.key === 'Meta') && hover.last && hover.last.matches(':hover') && !hover.el) showHover(hover.last, hover.last.dataset.href || hover.last.dataset.flHref);
      else if (e.key === 'Escape' && hover.el) hideHover();
    });
    document.addEventListener('scroll', (e) => { if (hover.el && !hover.el.contains(e.target)) hideHover(); }, true);
  }

  /* 노트 합치기 · 고른 글 옮기기 (Obsidian 의 Note composer) */
  function extractSelection() {
    if (!current || !canEdit()) return;
    const E = ed(), v = E.view;
    const sel = v.state.selection.main;
    if (sel.empty) { notice('새 노트로 옮길 글을 먼저 고르세요.', 2500); return; }
    const text = v.state.sliceDoc(sel.from, sel.to);
    const first = text.split('\n').find((l) => l.trim()) || '';
    const hm = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(first);
    const guess = cleanName(hm ? hm[1] : first.replace(/^[\s>#*-]+/, '').slice(0, 40)) || '새 노트';
    const src = edPath();
    ask('새 노트 이름', guess, async (name) => {
      name = cleanName(name || '');
      if (!name || E.path !== src || v.state.sliceDoc(sel.from, sel.to) !== text) return;
      const path = uniquePath(folderOf(src), name);
      // 첫 줄이 제목이고 그 제목을 이름으로 썼으면 본문에서는 뺀다
      const body = hm && cleanName(hm[1]) === name ? text.replace(/^\s*\s{0,3}#{1,6}\s+.+(\n|$)/, '') : text;
      await createFile(path, body.replace(/^\n+/, ''));
      const link = (settings.extractEmbed ? '!' : '') + '[[' + baseName(path) + ']]';
      v.dispatch({ changes: { from: sel.from, to: sel.to, insert: link }, selection: { anchor: sel.from + link.length }, userEvent: 'input' });
      E.focus();
      notice('“' + baseName(path) + '” 노트로 옮기고 그 자리에 링크를 남겼습니다.', 2500);
    }, { hint: '고른 글을 이 이름의 노트로 옮기고, 그 자리에는 링크를 남깁니다.' });
  }
  function mergeInto() {
    if (!current) return;
    const src = current;
    if (isLockedNote(src)) { notice('잠긴 노트는 합칠 수 없습니다. 먼저 “잠금 풀기” 를 하세요.', 4000); return; }        // 암호화한 글이 평문으로 나가거나, 평문이 암호문 뒤에 붙는다
    modal.open({
      placeholder: josa('“' + baseName(src) + '”', '을') + ' 어느 노트 끝에 합칠까요?',
      emptyText: '합칠 다른 노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '고르기'], ['esc', '닫기']],
      items: (q) => recentPaths().filter((p) => p !== src && !isLockedNote(p) && (!q.trim() || fuzzy(q, baseName(p)))).slice(0, 60).map((p) => ({
        html: esc(baseName(p)), note: folderOf(p) ? esc(folderOf(p)) + ' /' : '', icon: 'file',
        run: () => setTimeout(() => confirmAsk('“' + baseName(src) + '” 의 내용을 “' + baseName(p) + '” 끝에 붙이고 ' + josa('“' + baseName(src) + '”', '은') + ' 지울까요? 이 노트를 가리키던 링크도 바꿉니다.', '합치기', () => mergeNotes(src, p)), 0)
      }))
    });
  }
  async function mergeNotes(src, dst) {
    if (!files.has(src) || !files.has(dst) || isLockedNote(src) || isLockedNote(dst)) return;
    const sText = files.get(src).content;
    let dText = files.get(dst).content;
    const sfm = fmOf(sText);
    const body = (sfm ? sText.split('\n').slice(sfm.endLine + 1).join('\n') : sText).replace(/^\s+/, '');
    // 속성: 받는 노트에 없는 키만 합친다
    if (sfm) {
      const dfm = fmOf(dText);
      const have = new Set(dfm ? dfm.entries.map((e) => e[0].toLowerCase()) : []);
      const add = [];
      let take = false;
      for (const l of sText.split('\n').slice(1, sfm.endLine)) { const m = /^([^\s#:\-][^:]*):/.exec(l); if (m) take = !have.has(m[1].trim().toLowerCase()); if (take) add.push(l); }
      if (add.length) {
        if (dfm) { const dl = dText.split('\n'); dl.splice(dfm.endLine, 0, ...add); dText = dl.join('\n'); }
        else dText = '---\n' + add.join('\n') + '\n---\n' + dText;
      }
    }
    setContent(dst, dText.replace(/\s*$/, '') + '\n\n' + body.replace(/\s*$/, '') + '\n');
    // [[원래 노트]] → [[받는 노트]] (제목·별칭 부분은 그대로)
    const oldN = normName(baseName(src)), oldFull = normName(src), newName = baseName(dst);
    let relinked = 0;
    for (const p of Array.from(files.keys())) {
      if (p === src) continue;
      const text = noteText(p);
      const next = text.replace(/(!?\[\[)([^\[\]\n|#]+)([#|][^\[\]\n]*)?(\]\])/g, (m, a, t, rest, z) => {
        const n = normName(t);
        if (n !== oldN && n !== oldFull) return m;
        relinked++;
        return a + newName + (rest || '') + z;
      });
      if (next !== text) setNoteText(p, next);
    }
    if (!(await flushAll())) { notice('합친 글을 아직 저장하지 못해 ' + josa('“' + baseName(src) + '”', '은') + ' 지우지 않았습니다.', 6000); return; }
    await deletePath(src, { quiet: true });
    open(dst);
    notice(josa('“' + baseName(src) + '”', '을') + ' “' + newName + '” 노트에 합쳤습니다.' + (relinked ? ' 링크 ' + relinked + '개를 바꿨습니다.' : ''), 3500);
  }

  /* 코나미 커맨드 – 그래프 보기나 설정 창에서 ↑ ↑ ↓ ↓ ← → ← → B A : 8비트 모드 켜고 끄기 (숨은 기능)
   *  한글 자판이어도 되도록 글자 대신 키 위치(code)로 본다 */
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
  let konamiAt = 0;
  window.addEventListener('keydown', (e) => {
    if (!graph && !settingsOpen()) { konamiAt = 0; return; }
    if (e.code === KONAMI[konamiAt]) {
      konamiAt++;
      if (konamiAt === KONAMI.length) { konamiAt = 0; togglePixelMode(); }
    } else konamiAt = e.code === KONAMI[0] ? 1 : 0;
  }, true);
  function togglePixelMode() {
    settings.pixelMode = !settings.pixelMode;
    saveSettings();
    document.body.classList.toggle('pixel-mode', !!settings.pixelMode);
    renderTabs(); renderTree(); renderRight();
    if (settingsOpen()) renderSettings();
    notice(settings.pixelMode ? '★ 8비트 모드 ★  노트가 도트 형석이 되었습니다' : '8비트 모드를 껐습니다', 3000);
  }

  /* 버전 번호 일곱 번 – 설정의 버전 글자를 연달아 일곱 번 누르면 만든 사람의 감사 편지가 보관함에 생긴다 (숨은 기능) */
  let versionTaps = 0, versionTapT = 0;
  function tapVersion() {
    clearTimeout(versionTapT);
    versionTapT = setTimeout(() => { versionTaps = 0; }, 1500);
    versionTaps++;
    if (versionTaps >= 4 && versionTaps < 7) notice('비밀까지 ' + (7 - versionTaps) + '번', 900);
    if (versionTaps < 7) return;
    versionTaps = 0;
    makeSecretNote();
  }
  async function makeSecretNote() {
    const path = '비밀 노트 – 2718challenger.md';
    if (!files.has(path)) {
      const today = formatDate(new Date(), 'YYYY-MM-DD');
      await createFile(path, [
        '---', 'tags: [비밀]', 'from: 2718challenger', '찾은 날: ' + today, '---',
        '# 고마워요', '',
        '> [!quote] 2718challenger 가 보내는 짧은 편지',
        '> 버전 번호를 일곱 번이나 눌러 본 그 호기심이, 좋은 노트의 시작이라고 생각합니다.', '',
        'Fluorite 를 써 주셔서 고맙습니다.', '',
        '이 앱은 수식을 편하게 쓰고 싶은 마음에서 시작했습니다. 밤마다 고치고, 테스트를 돌리고, 또 고쳤습니다.',
        '형석이 자외선을 받아 스스로 빛나듯, 여기에 적은 생각들도 언젠가 빛나기를 바랍니다.', '',
        '제 이름의 2718 은 이 수에서 왔습니다.', '',
        '$$', 'e = \\sum_{n=0}^{\\infty} \\frac{1}{n!} = 2.718281828\\ldots', '$$', '',
        '앞으로도 잘 부탁합니다.', '',
        '— 2718challenger', ''
      ].join('\n'));
    }
    if (settingsOpen()) closeSettings();
    open(path);
    notice('✦ 비밀 노트를 찾았습니다 ✦', 3000);
  }

  // 속성 추가: 머리말이 없으면 만들고, 있으면 끝에 새 줄. 새 키 이름을 골라 둔다
  function addProperty() {
    if (!current) return;
    if (!canEdit()) setMode('edit');
    const E = ed(), v = E.view, text = noteText(edPath());
    const fm = fmOf(text);
    let at = 0;
    if (!fm) {
      v.dispatch({ changes: { from: 0, insert: '---\n속성: \n---\n' }, selection: { anchor: 4, head: 6 }, scrollIntoView: true, userEvent: 'input' });
    } else {
      const lines = text.split('\n');
      for (let i = 0; i < fm.endLine; i++) at += lines[i].length + 1;
      v.dispatch({ changes: { from: at, insert: '속성: \n' }, selection: { anchor: at, head: at + 2 }, scrollIntoView: true, userEvent: 'input' });
    }
    E.focus();
  }

  // 수식 기호 팔레트: 찾아서 고르면 커서 자리에 넣는다 (수식 밖이면 $ $ 로 감싸서)
  const symbolHtml = new Map();
  function openSymbols() {
    const list = (editorLib && editorLib.SYMBOLS) || [];
    const shown = (tpl) => {
      if (!symbolHtml.has(tpl)) symbolHtml.set(tpl, renderMath(editorLib.symbolPreview(tpl), false));
      return symbolHtml.get(tpl);
    };
    modal.open({
      placeholder: '기호 찾기… (예: 알파, 적분, 화살표, subset, 행렬)',
      emptyText: '맞는 기호가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '넣기'], ['esc', '닫기']],
      items: (q) => {
        const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return list.filter(([tpl, name, group]) => { const hay = (tpl + ' ' + name + ' ' + group).toLowerCase(); return terms.every((t) => hay.includes(t)); })
          .slice(0, 80).map(([tpl, name, group]) => ({
            html: '<span class="sym-preview">' + shown(tpl) + '</span><span class="sym-name">' + esc(name.replace(/\s+[A-Za-z][\w ]*$/, '') || name) + '</span>',
            note: '<code class="sym-tex">' + esc(editorLib.symbolPreview(tpl, '…')) + '</code>',
            aux: esc(group),
            keepFocus: true,
            run: () => { run('insertSymbol', tpl); }
          }));
      }
    });
  }

  // 새 노트를 만들 폴더 (설정 → 새 노트 · 첨부 → 새 노트 위치)
  function newNoteFolder() {
    const loc = settings.newNoteLocation || 'current';
    const fixed = (settings.newNoteFolder || '').split('/').map(cleanName).filter(Boolean).join('/');
    return loc === 'root' ? '' : loc === 'folder' ? fixed : (current ? folderOf(current) : '');
  }
  // 파일 목록에서 그 경로가 보이게 위 폴더들을 펼친다 (새로 만들거나 옮긴 노트가 접힌 폴더 속에 숨지 않게)
  function expandTo(path, { self = false } = {}) {
    const parts = path.split('/');
    const upto = self ? parts.length : parts.length - 1;
    const open = new Set(); for (let i = 1; i <= upto; i++) open.add(parts.slice(0, i).join('/'));
    const next = settings.collapsed.filter((f) => !open.has(f));
    if (next.length !== settings.collapsed.length) { settings.collapsed = next; saveSettings(); }
  }
  function newNote(folder) {
    const where = folder != null ? folder : newNoteFolder();
    const path = uniquePath(where, newNoteName());
    expandTo(path);
    createFile(path, '').then(() => { open(path); focusTitle(); });
  }
  // 새 노트 이름: {{YYYYMMDDHHmm}} 처럼 중괄호 안의 날짜 형식을 지금 시각으로 (Obsidian 의 고유 노트 · Zettelkasten)
  function newNoteName() {
    const now = new Date();
    const name = String(settings.newNoteName || '제목 없음').replace(/\{\{([^{}]+)\}\}/g, (m, f) => formatDate(now, f.trim()));
    return cleanName(name) || '제목 없음';
  }
  // 새 폴더: 빈 폴더를 만든다 (Obsidian 처럼 – 노트는 만들지 않는다)
  // 적은 폴더 이름 → 경로. “위/아래” 처럼 / 를 쓰면 하위 폴더까지
  const folderName = (v) => String(v || '').split('/').map(cleanName).filter(Boolean).join('/');
  const underFolder = (parent, name) => name && (parent ? parent + '/' : '') + name;
  const noName = (v) => (v.trim() ? '폴더 이름으로 쓸 수 있는 글자를 넣어 주세요.' : '');        // 빈 칸이면 그냥 닫는다
  function newFolder(parent = '') {
    ask('새 폴더 이름', '', async (name) => {
      const folder = underFolder(parent, folderName(name));
      if (!folder) return;
      if (vault.makeFolder) { try { await vault.makeFolder(folder); } catch (e) { notice('폴더를 만들지 못했습니다: ' + errText(e), 6000); return; } }
      keepFolder(folder);
      expandTo(folder, { self: true });
      settings.left = true; saveSettings();
      renderView(); renderTree();
      revealFolder(folder);
      notice('폴더 “' + folder + '”를 만들었습니다. ' + (touchScreen() ? '길게 누르면 이 폴더에 새 노트를 만들 수 있습니다.' : '노트를 끌어다 놓거나, 오른쪽 클릭 → 이 폴더에 새 노트.'), 5000);
    }, {
      hint: (parent ? '“' + parent + '” 안에 만듭니다. ' : '') + '“위/아래” 처럼 / 를 쓰면 하위 폴더까지 만듭니다.',
      check: (v) => {
        const folder = underFolder(parent, folderName(v));
        return !folder ? noName(v) : knownFolders().has(folder) || folderExists(folder) ? '같은 이름의 폴더가 이미 있습니다.' : '';
      }
    });
  }
  function revealFolder(folder) {
    const n = el.tree.querySelector('.tree-item.is-folder[data-folder="' + CSS.escape(folder) + '"]');
    if (!n) return;
    treeTarget = { folder }; markTreeTarget();
    n.scrollIntoView({ block: 'nearest' });          // 위에 붙은 폴더 이름에 가리지 않게: css 의 scroll-padding-top
    n.classList.add('is-flash'); setTimeout(() => n.classList.remove('is-flash'), 1200);
  }
  // 오늘의 노트 경로 (없으면 만든다) → Promise<경로>
  async function dailyPath() {
    // 형식에 / 가 있으면 폴더로 나눈다 (YYYY/MM/YYYY-MM-DD → 2026/12/2026-12-06, Obsidian 과 같게)
    const parts = formatDate(new Date(), settings.dailyFormat || 'YYYY-MM-DD').split('/').map(cleanName).filter(Boolean);
    const name = parts.pop() || formatDate(new Date(), 'YYYY-MM-DD');
    const folder = (settings.dailyFolder || '').split('/').concat(parts).map(cleanName).filter(Boolean).join('/');
    const full = (folder ? folder + '/' : '') + name + '.md';
    if (files.has(full)) return full;
    if (!folder && resolve(name)) return resolve(name);
    const tpl = settings.dailyTemplate ? resolve(settings.dailyTemplate) : null;
    const body = tpl ? fillTemplate(files.get(tpl).content.replace(/\{\{date\}\}/g, name), name) : '';
    return createFile(full, body);
  }
  function dailyNote() { dailyPath().then((p) => { expandTo(p); open(p); editor.focus(); }); }

  /* 빠른 메모 – 쓰던 일을 멈추지 않고 한 줄 적어 오늘의 노트 끝에 “- 시각 내용” 으로 덧붙인다
   *   앱 안: Ctrl+Alt+N. Windows 앱은 앱이 뒤에 있어도 같은 단축키로 작은 창이 뜬다 (electron/quick.html) */
  async function appendQuick(text) {
    text = String(text || '').replace(/\s+$/, '');
    if (!text.trim()) return null;
    await vaultReady;                 // 켜자마자 적으면 보관함이 아직 없다
    let path = await dailyPath();
    if (isLockedNote(path) && !unlocked.has(path)) path = files.has('빠른 메모.md') ? '빠른 메모.md' : await createFile('빠른 메모.md', '# 빠른 메모\n');
    const t = formatDate(new Date(), 'HH:mm');
    const lines = text.split(/\r?\n/);
    const entry = '- ' + t + ' ' + lines[0] + lines.slice(1).map((l) => '\n  ' + l).join('');
    const cur = noteText(path);
    setNoteText(path, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + entry + '\n');
    await flushAll();
    return path;
  }
  function quickMemo() {
    const box = document.createElement('div');
    box.className = 'lock-dialog-wrap quick-wrap';
    box.innerHTML = '<form class="lock-dialog quick-dialog" role="dialog" aria-label="빠른 메모"><h3>' + flIcon('pencil', 18) + ' 빠른 메모</h3>' +
      '<textarea class="text-input quick-text" rows="4" placeholder="떠오른 것을 적으세요. 오늘의 노트 끝에 시각과 함께 붙습니다."></textarea>' +
      '<div class="lock-dialog-btns">' + (touchScreen() ? '' : '<span class="quick-hint">Ctrl+Enter 넣기 · Esc 닫기</span>') + '<button type="button" class="mod-button" data-x>취소</button><button type="submit" class="mod-button mod-cta">넣기</button></div></form>';
    const form = box.querySelector('form'), ta = box.querySelector('textarea');
    const close = () => { document.removeEventListener('keydown', onKey, true); box.remove(); leaveLayer(box); };
    const submit = async () => {
      const v = ta.value; close();
      const p = await appendQuick(v);
      if (p) notice('“' + baseName(p) + '” 에 넣었습니다.', 2500, { label: '열기', run: () => open(p) });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); submit(); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    box.querySelector('[data-x]').addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(box);
    enterLayer(box, ta);
  }
  // Windows 앱: 앱 밖에서 띄운 빠른 메모 창에서 온 글
  if (native && native.onQuickNote) native.onQuickNote(async (text) => {
    const p = await appendQuick(text);
    if (p) notice('빠른 메모를 “' + baseName(p) + '” 에 넣었습니다.', 3000, { label: '열기', run: () => open(p) });
  });
  function focusTitle() {
    if (!current) return;
    if (settings.mode === 'read') setMode(settings.lastEditMode || 'split');
    // 설정에서 노트 제목을 숨겼으면 제목 칸에 커서를 둘 수 없으므로 이름 입력 창으로 바꾼다
    if (getComputedStyle(el.title).display === 'none') {
      ask('노트 이름', baseName(current), (name) => { el.title.value = name; commitTitle(); });
      return;
    }
    el.title.focus();
    el.title.select();
  }
  async function commitTitle() {
    if (!current) return;
    // “과목/국어” 처럼 / 를 쓰면 지금 폴더 아래의 하위 폴더로 옮긴다 (폴더 이름 바꾸기 · 새 폴더와 같게)
    const parts = el.title.value.split('/').map(cleanName).filter(Boolean);
    const name = parts.pop() || '';
    const sub = parts.join('/');
    if (!name || (name === baseName(current) && !sub)) { el.title.value = baseName(current); return; }
    const folder = folderOf(current);
    const dir = [folder, sub].filter(Boolean).join('/');
    const to = (dir ? dir + '/' : '') + name + '.md';
    const from = current;
    if (sub) expandTo(to);
    const bad = Array.from(new Set(el.title.value.match(/[\\:*?"<>|#^\[\]]/g) || []));
    const pr = renamePath(from, to, { updateLinks: settings.updateLinks !== false });
    if (bad.length && current === to) notice('파일 이름에 쓸 수 없는 글자 ' + bad.join(' ') + ' 는 빼고 ' + josa('“' + name + '”', '로') + ' 했습니다.', 5000);
    if (current === to) { el.title.value = name; el.titleRead.textContent = name; sizeTitle(); afterPointer(renderAll); }
    else el.title.value = baseName(current);
    await pr;
    // 옮기지 못했거나(파일이 잠겨 있음) 앞의 옮기기를 기다렸으면 지금 이름으로 다시 맞춘다
    if (current && document.activeElement !== el.title && el.title.value !== baseName(current)) { el.title.value = baseName(current); el.titleRead.textContent = baseName(current); sizeTitle(); renderAll(); }
  }
  // 마우스 · 손가락을 누르고 있는 동안 목록을 다시 그리면 누른 항목이 바뀌어 그 누름(click)이 사라진다 – 뗀 뒤에 그린다
  let pointerIsDown = false;
  document.addEventListener('pointerdown', () => { pointerIsDown = true; }, true);
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => setTimeout(() => { pointerIsDown = false; }, 0), true));
  function afterPointer(fn) {
    if (!pointerIsDown) { fn(); return; }
    let done = false;
    const go = () => { if (done) return; done = true; document.removeEventListener('pointerup', go, true); document.removeEventListener('pointercancel', go, true); setTimeout(fn, 0); };
    document.addEventListener('pointerup', go, true);
    document.addEventListener('pointercancel', go, true);
    setTimeout(go, 2000);
  }
  function askDelete(path) {
    if (!path) return;
    if (settings.confirmDelete === false) { deletePath(path); return; }
    confirmAsk('“' + baseName(path) + '” 노트를 삭제할까요?', '삭제', () => deletePath(path));
  }

  function previewLineAtTop(root = el.preview, pane = el.previewPane) {
    const blocks = previewBlocks(root);
    const base = pane.getBoundingClientRect().top - pane.scrollTop;
    const top = pane.scrollTop;
    let line = 0;
    for (let i = 0; i < blocks.length; i++) {
      const y = blocks[i].getBoundingClientRect().top - base;
      if (y <= top + 2) line = +blocks[i].dataset.line; else break;
    }
    return line;
  }
  // 보기 방식을 바꿔도 보던 자리를 그대로 둔다: 커서가 보이면 커서 줄이 같은 높이에, 아니면 맨 위에 보이던 곳이 맨 위에
  //  그대로 오갔으면 두 자리를 기억했다가 똑같이 되돌린다 { path, a: 편집기에서 떠난 곳, s: 그때 읽기 화면이 선 곳 } (조금씩 밀리지 않게)
  let modePair = null;
  function setMode(m) {
    if (!current) return;
    const same = settings.mode === m, wasRead = settings.mode === 'read', ePane = el.editorPane, rPane = el.previewPane, doc = () => editor.view.state.doc;
    const a = editorVisible() && editor.path === current ? editor.anchor(ePane) : null, eTop = ePane.scrollTop;
    const readTop = wasRead && previewVisible() ? rPane.scrollTop : null, spot = readTop == null || readTop < 4 ? null : previewSpot(readTop);      // 다시 그리기 전에 읽기 화면이 보던 곳
    const pair = modePair && modePair.path === current ? modePair : null, back = pair && pair.a && readTop != null && (pair.s ? Math.abs(previewTopOf(pair.s) - readTop) : readTop) < 4;
    if (m !== 'read') settings.lastEditMode = m;
    settings.mode = m;
    saveSettings();
    renderView();
    renderPreview();
    renderStatus();
    if (m !== 'read') editor.focus();
    if (same) return;
    noteSeen();
    modePair = null;
    if (a && m === 'read') {
      // 편집 → 읽기. 읽기 화면에서 온 뒤로 글도 자리도 그대로면 그때 읽던 곳으로
      const s = pair && pair.doc === doc() && Math.abs(pair.eTop - eTop) < 3 ? pair.s : null, from = s || (eTop < 4 ? null : editorSpot(editor, a.h));
      holdScroll(rPane, () => (!from ? 0 : previewTopOf(from) - (s ? 0 : a.at)), () => { modePair = { path: current, a, s: rPane.scrollTop < 4 ? null : previewSpot() }; });
    } else if (m !== 'read' && (wasRead || a)) {
      // 읽기 → 편집 (편집 ↔ 나란히 보기도: 너비가 바뀌어 줄이 다시 나뉜다)
      const done = () => { if (wasRead) modePair = { path: current, s: spot, eTop: ePane.scrollTop, doc: doc() }; syncLock = ''; syncFromEditor(); };
      if (!wasRead) editor.restoreAnchor(a, ePane, done);
      else if (back) editor.restoreAnchor(pair.a, ePane, done);
      else if (spot) editor.showSpot(spot, ePane, done);
      else { ePane.scrollTop = 0; done(); }
    }
  }
  function toggleLive() {
    const a = editorVisible() && editor.path === current ? editor.anchor(el.editorPane) : null;
    settings.livePreview = settings.livePreview === false;
    saveSettings();
    editor.setLivePreview(settings.livePreview);
    if (settings.mode === 'read') setMode(settings.lastEditMode || 'edit');
    else if (a) editor.restoreAnchor(a, el.editorPane, syncFromEditor);
    renderStatus();
    notice(settings.livePreview ? '라이브 프리뷰' : '소스 모드', 1200);
  }
  // 형광펜: 색이 있으면 =={색}…==
  const hlMarks = (color) => (!color || color === 'yellow' ? ['=='] : ['=={' + color + '}', '==']);
  function highlight(color) {
    ed().focus();
    run('wrap', ...hlMarks(color));
  }
  // 표 칸(격자)을 고치는 중이면 그 칸 · 표 · 고른 범위 – 칸은 편집기가 아니라 편집기 명령(굵게 · 형광펜 …)이 닿지 않는다
  function activeCell() {
    const a = document.activeElement;
    const cell = a && a.closest && a.closest('.cm-fl-tcell.is-editing');
    const grid = cell && cell.closest('.cm-fl-tgrid');
    return grid && grid._flGrid ? { el: cell, grid: grid._flGrid, r: +cell.dataset.r, c: +cell.dataset.c, range: grid._flGrid.caret(cell) } : null;
  }
  // 색 고르기 창 등에 다녀오면 칸 편집이 끝나 칸에는 그려진 글이 들어 있다 → 원문으로 다시 연다
  function cellBack(cell) {
    if (!cell || !cell.grid.dom.isConnected) return null;
    if (cell.el.isConnected && cell.el.classList.contains('is-editing')) { cell.el.focus({ preventScroll: true }); return cell.el; }
    return cell.grid.startEdit(cell.r, cell.c, 'end') ? cell.grid.cellEl(cell.r, cell.c) : null;
  }
  function cellWrap(cell, marks) {
    const el = cellBack(cell); if (!el) return false;
    cell.grid.wrap(el, marks[0], marks[1] == null ? marks[0] : marks[1], cell.range);
    return true;
  }
  // 칸의 커서 자리에 글을 넣는다
  function cellPut(cell, text) {
    const el = cellBack(cell); if (!el) return false;
    const s = el.textContent, a = cell.range ? Math.min(cell.range.start, s.length) : s.length, z = cell.range ? Math.min(cell.range.end, s.length) : a;
    el.textContent = s.slice(0, a) + text + s.slice(z); cell.grid.setCaret(el, a + text.length, a + text.length); cell.grid.commit(el);
    return true;
  }
  /* ------------------------------------------------------------------
   * 계획표 – 한 열에 시각이 이어지는 표 (| 2026-12-12 | 과제 | 확인 | / | 10:00~10:15 | … | / | ~11:25 | … |)
   *   표의 일종이지만 따로 다룬다: 시간 밀기 · 당기기(모두 / 이 행부터), 다음 시간 행, 끝낸 일, 지금 행, 시간 요약, 틀 넣기
   * ------------------------------------------------------------------ */
  // 휴대폰 화면인가 – 좁은 화면, 또는 가로로 돌린 휴대폰(손가락 · 높이 500px 이하). css/fluorite.css 의 휴대폰 @media 와 같은 조건
  function touchScreen() {
    try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
  }
  function isPhone() {
    try { return matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)').matches; } catch (e) { return window.innerWidth <= 640; }
  }
  const PL = () => editorLib.planner;
  // 계획표 대상: 고치는 중인 표 격자 칸, 편집기 커서가 있는 원문 표, 아니면 화면에 하나뿐인 계획표 (행은 고르지 않은 것으로)
  function plannerTarget() {
    if (!PL()) return null;
    const cell = activeCell();
    if (cell) return cell.grid.planner ? { model: cell.grid.model, row: cell.r > 0 ? cell.r - 1 : null, apply: (fn, focus) => cell.grid.edit(fn, focus), grid: cell.grid } : null;
    if (!canEdit() || !ed().view) return null;
    const t = run('tableInfo');
    if (t && PL().isPlanner(t)) return { model: t, row: t.row >= 2 ? t.row - 2 : null, apply: (fn) => run('tableEdit', fn) };
    const box = ed() === editor ? el.editorPane : sideEl.querySelector('.side-body'), pane = box.getBoundingClientRect();
    const seen = $$('.cm-fl-tgrid.is-planner', box).filter((d) => { const r = d.getBoundingClientRect(); return r.height && r.bottom > pane.top && r.top < pane.bottom; });
    const grid = seen.length === 1 && seen[0]._flGrid;
    return grid ? { model: grid.model, row: null, apply: (fn, focus) => grid.edit(fn, focus), grid } : null;
  }
  function askMinutes(title, then) {
    ask(title, '10', (v) => then(PL().parseMinutes(v)), {
      hint: '당기려면 앞에 - 를 붙입니다. 예: 10 · -15 · 1:30 · 1.5시간',
      check: (v) => (PL().parseMinutes(v) ? '' : '분을 알아보지 못했습니다. 10 · -15 · 1:30 처럼 쓰세요.')
    });
  }
  const signed = (n) => (n > 0 ? '+' : '−') + PL().formatDuration(Math.abs(n));
  function plannerMenuItems(t) {
    const P = PL(), row = t.row, done = row != null && P.isDone(t.model, row);
    return [
      { title: '모든 시간 밀기 · 당기기…', icon: 'clock', run: () => askMinutes('모든 시각을 몇 분 밀까요?', (n) => { t.apply((m) => { P.shiftTimes(m, n); }); notice('모든 시각을 ' + signed(n) + ' 옮겼습니다.', 2500); }) },
      row != null && { title: '이 행부터 밀기 · 당기기…', icon: 'clock', run: () => askMinutes((row + 1) + '번째 행부터 몇 분 밀까요?', (n) => { t.apply((m) => { P.shiftTimes(m, n, row); }); notice((row + 1) + '번째 행부터 ' + signed(n) + ' 옮겼습니다.', 2500); }) },
      { title: row != null && row < t.model.body.length - 1 ? '아래에 빈 시간 행 넣기' : '다음 시간 행 넣기', icon: 'row-insert-bottom', run: () => {
        let at = null;
        t.apply((m) => { at = P.addRow(m, row == null ? m.body.length - 1 : row); }, t.grid ? { r: (row == null ? t.model.body.length : row + 1) + 1, c: Math.max(0, P.taskColumn(t.model)), caret: 'end' } : undefined);
      } },
      row != null && { title: done ? '끝낸 일 표시 지우기' : '끝낸 일로 표시 (취소선)', icon: 'check', run: () => { let ok = true; t.apply((m) => { ok = P.toggleDone(m, row); }); if (!ok) notice('이 행에는 적은 일이 없습니다. 할 일을 적은 뒤에 표시하세요.', 3000); } },
      { title: '시간 요약', icon: 'chart', run: () => plannerSummary(t.model) }
    ].filter(Boolean);
  }
  // 명령 팔레트 · 단축키 · / 메뉴에서
  function plannerCommand(kind) {
    const t = plannerTarget();
    if (!t) { notice('계획표(한 열에 10:00~11:00 · ~12:30 처럼 시각이 이어지는 표) 안에 커서를 두고 쓰세요.', 4000); return; }
    const item = plannerMenuItems(t).find((x) => ({ shift: /^모든 시간/, from: /^이 행부터/, row: /시간 행 넣기$/, done: /끝낸 일/, summary: /^시간 요약/ })[kind].test(x.title));
    if (item) item.run(); else notice('행 안에 커서를 두고 쓰세요.', 2500);
  }
  function plannerSummary(model) {
    const P = PL(), sm = P.summary(model), info = P.readTimes(model);
    const fmt = (a) => (a == null ? '?' : P.formatTime(a, info));
    const items = [
      { html: '<b>전체 ' + P.formatDuration(sm.total) + '</b> <span class="s-group">' + fmt(sm.from) + ' ~ ' + fmt(sm.to) + '</span>', icon: 'clock', run: () => {} },
      { html: '끝낸 일 ' + P.formatDuration(sm.done) + ' · 남은 일 ' + P.formatDuration(sm.left), icon: 'check', run: () => {} }
    ].concat(sm.items.filter((x) => x.task || x.minutes).map((x) => ({
      html: (x.done ? '<s>' : '') + esc(x.task || '(빈 칸)') + (x.done ? '</s>' : '') + ' <span class="s-group">' + fmt(x.start) + '~' + fmt(x.end) + (x.minutes != null ? ' · ' + P.formatDuration(x.minutes) : '') + '</span>',
      icon: x.done ? 'check' : 'file', run: () => {}
    })));
    modal.open({ value: '계획표 시간 요약', items: () => items, help: [['esc', '닫기']], readOnly: true });
  }
  // 계획표 틀 넣기
  const planRange = (v) => {
    const m = /(\d{1,2})(?::(\d{2}))?\s*[~\-–\s]\s*(\d{1,2})(?::(\d{2}))?(?:\s+(\d{1,3}))?/.exec(v || '');
    return m && +m[1] < 24 && +m[3] <= 36 && (+m[2] || 0) < 60 && (+m[4] || 0) < 60 ? m : null;
  };
  function insertPlanner() {
    const P = PL();
    if (!P || !editor.view) return;
    const today = new Date(), tomorrow = new Date(Date.now() + 86400000);
    const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const kinds = [
      { title: '오늘 계획표 – 12시간 표기 (~2:00)', note: '날짜 · 과제 · 확인', date: ymd(today), h12: true },
      { title: '오늘 계획표 – 24시간 표기 (~14:00)', note: '날짜 · 과제 · 확인', date: ymd(today), h12: false },
      { title: '내일 계획표 – 12시간 표기', note: ymd(tomorrow), date: ymd(tomorrow), h12: true }
    ];
    modal.open({
      placeholder: '계획표 틀…',
      help: [['↑ ↓', '이동'], ['↵', '고르기'], ['esc', '닫기']],
      items: (q) => kinds.filter((k) => !q.trim() || fuzzy(q, k.title)).map((k) => ({
        html: esc(k.title), note: esc(k.note), icon: 'clock',
        run: () => setTimeout(() => ask('계획표의 시작 · 끝 · 간격(분)', '9:00 23:00 60', (v) => {
          const m = planRange(v);
          // 입력은 24시간 기준: 끝이 시작보다 이르면(예: 9:00 1:00) 자정을 넘긴 다음 날 – template 이 1440 을 더한다
          const start = +m[1] * 60 + (+m[2] || 0), end = +m[3] * 60 + (+m[4] || 0);
          const text = P.template({ date: k.date, start, end, step: +m[5] || 60, h12: k.h12 });
          const v2 = ed().view, st = v2.state, line = st.doc.lineAt(st.selection.main.head);
          const before = line.text.trim() ? '\n\n' : (line.number > 1 && st.doc.line(line.number - 1).text.trim() ? '\n' : '');
          const at = line.text.trim() ? line.to : line.from;
          v2.dispatch({ changes: { from: at, insert: before + text + '\n' }, selection: { anchor: at + before.length + text.length + 1 }, scrollIntoView: true, userEvent: 'input' });
          ed().focus();
          notice('계획표를 넣었습니다. 표의 “계획표” 단추나 칸 오른쪽 클릭으로 시간을 한꺼번에 밀 수 있습니다.', 5000);
        }, {
          hint: '24시간으로 적습니다. 끝이 시작보다 이르면 다음 날까지입니다. 예: 9:00 1:00 60',
          check: (v) => (planRange(v) ? '' : '시각을 알아보지 못했습니다. 9:00 23:00 60 처럼 쓰세요.')
        }), 0)
      }))
    });
  }
  // 읽기 보기의 계획표: 시각 열 · 끝낸 행 · 지금 행 표시
  function plannerDecorate(root) {
    const P = PL();
    if (!P || !root) return;
    root.querySelectorAll('table').forEach((tb) => {
      const head = [...tb.querySelectorAll('thead th')], trs = [...tb.querySelectorAll('tbody tr')];
      const cols = head.length;
      if (!cols || trs.length < 2) return;
      const model = { header: head.map((x) => x.textContent), align: [], body: trs.map((tr) => [...tr.children].map((td) => td.textContent)), cols };
      const tc = P.timeColumn(model);
      tb.classList.toggle('fl-planner', tc >= 0);
      if (tc < 0) return;
      const task = P.taskColumn(model, tc), now = P.nowRow(model);
      trs.forEach((tr, i) => {
        if (tr.children[tc]) tr.children[tc].classList.add('fl-planner-time');
        const td = tr.children[task];
        const s = td && td.querySelector('s, del');
        tr.classList.toggle('is-done', !!(s && s.textContent.trim() === td.textContent.trim() && td.textContent.trim()));
        tr.classList.toggle('is-now', i === now);
      });
      if (head[tc]) head[tc].classList.add('fl-planner-time');
    });
  }
  // 지금 행은 1분마다 다시
  setInterval(() => {
    document.querySelectorAll('.cm-fl-tgrid.is-planner').forEach((d) => d._flGrid && d._flGrid.markNow());
    if (previewVisible()) plannerDecorate(el.preview);
  }, 60000);
  function pickHighlight() {
    const cell = activeCell();          // 색 고르기 창을 열면 칸이 초점을 잃으므로 미리 기억해 둔다
    const colors = Object.entries(FluoriteSyntax.HL_COLORS);
    modal.open({
      placeholder: '형광펜 색…',
      help: [['↑ ↓', '이동'], ['↵', '칠하기'], ['esc', '닫기']],
      items: (q) => colors.map(([name, c]) => ({ name, c, m: q.trim() ? fuzzy(q, name + ' ' + c.ko) : { idx: [] } })).filter((x) => x.m).map((x) => ({
        html: '<span class="hl-chip" style="background: rgba(' + x.c.rgb + ', .45)"></span>' + esc(x.c.ko) + ' <span class="s-group">' + x.name + '</span>',
        keepFocus: true,
        run: () => { if (!(cell && cellWrap(cell, hlMarks(x.name)))) highlight(x.name); }
      }))
    });
  }
  function insertCallout() {
    const types = [['note', '메모'], ['info', '정보'], ['tip', '팁'], ['success', '성공'], ['question', '질문'], ['warning', '주의'],
      ['danger', '위험'], ['bug', '버그'], ['example', '예시'], ['quote', '인용'], ['abstract', '요약'], ['todo', '할 일'], ['failure', '실패']];
    modal.open({
      placeholder: '콜아웃 종류…',
      help: [['↑ ↓', '이동'], ['↵', '넣기'], ['esc', '닫기']],
      items: (q) => types.map(([type, ko]) => ({ type, ko, m: q.trim() ? (fuzzy(q, type + ' ' + ko)) : { idx: [] } })).filter((x) => x.m).map((x) => {
        const info = FluoriteSyntax.calloutInfo(x.type);
        return {
          html: '<span class="callout-chip" style="--callout-color:' + info.color + '">' + FluoriteSyntax.calloutIconSvg(x.type) + '</span>' + esc(x.ko) + ' <span class="s-group">' + x.type + '</span>',
          keepFocus: true,
          run: () => { ed().focus(); run('insertCallout', x.type); }
        };
      })
    });
  }
  // 쓰고 있는 창의 보기를 바꾼다 (위쪽 단추 세 개는 늘 주 창)
  const sideTurns = () => inSide && !!sideState && !sideEl.querySelector('[data-side="mode"]').disabled;
  function toggleMode() {
    if (sideTurns()) setSideMode(sideState.mode === 'edit' ? 'read' : 'edit');
    else setMode(settings.mode === 'read' ? (settings.lastEditMode || 'split') : 'read');
  }
  function showRight(name) { settings.rightTab = name; settings.right = true; saveSettings(); renderView(); renderRight(); }
  function toggleTheme() {
    settings.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    saveSettings();
    applyTheme();
  }
  const FONT_MIN = 10, FONT_MAX = 36;
  function setFont(d) {
    settings.fontSize = d === 0 ? 16 : Math.max(FONT_MIN, Math.min(FONT_MAX, settings.fontSize + d));
    saveSettings();
    renderView();
    zoomBadge('글자 ' + settings.fontSize + 'px');
  }
  // 확대·축소할 때 화면 가운데 위에 잠깐 뜨는 작은 표시 (알림이 쌓이지 않게 하나만)
  let badgeEl = null, badgeT = 0;
  function zoomBadge(text) {
    if (!badgeEl) { badgeEl = document.createElement('div'); badgeEl.className = 'zoom-badge'; badgeEl.setAttribute('role', 'status'); document.body.appendChild(badgeEl); }
    badgeEl.textContent = text;
    badgeEl.classList.add('is-on');
    clearTimeout(badgeT); badgeT = setTimeout(() => badgeEl.classList.remove('is-on'), 900);
  }
  // 손가락·휠로 글자 크기를 바꾸는 동안은 저장하지 않고 화면만, 끝나면 한 번 저장
  let fontSaveT = 0;
  function liveFont(px) {
    px = Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(px)));
    if (px === settings.fontSize) return;
    settings.fontSize = px;
    holdPlaces();
    document.documentElement.style.setProperty('--font-size', px + 'px');
    document.documentElement.style.setProperty('--font-k', String(px / 16));
    zoomBadge('글자 ' + px + 'px');
    clearTimeout(fontSaveT); fontSaveT = setTimeout(() => { saveSettings(); renderView(); editor.refresh(); }, 350);
  }
  // 화면 전체 크기 (데스크톱 앱 – Electron 자체 확대라 편집기 위치 계산이 어긋나지 않는다)
  const UI_ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  function applyUiZoom() { if (native && native.zoom) native.zoom.set(+settings.uiZoom || 1); }
  function setUiZoom(d) {
    const cur = +settings.uiZoom || 1;
    let i = UI_ZOOMS.findIndex((z) => Math.abs(z - cur) < 0.001); if (i < 0) i = UI_ZOOMS.indexOf(1);
    settings.uiZoom = d === 0 ? 1 : UI_ZOOMS[Math.max(0, Math.min(UI_ZOOMS.length - 1, i + d))];
    saveSettings(); applyUiZoom();
    zoomBadge('화면 ' + Math.round(settings.uiZoom * 100) + '%');
  }
  function back() { const h = tab().history; if (h.i > 0) { h.i--; open(h.stack[h.i], { push: false }); } }
  function forward() { const h = tab().history; if (h.i < h.stack.length - 1) { h.i++; open(h.stack[h.i], { push: false }); } }
  function collapseAll() {
    const folders = new Set();
    for (const p of files.keys()) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/')); }
    settings.collapsed = Array.from(folders);
    saveSettings();
    renderTree();
  }
  function reveal() {
    if (!current) return;
    const parts = current.split('/');
    const opened = new Set(); for (let i = 1; i < parts.length; i++) opened.add(parts.slice(0, i).join('/'));
    settings.collapsed = settings.collapsed.filter((f) => !opened.has(f));
    settings.left = true;
    saveSettings(); renderView(); renderTree();
    const n = el.tree.querySelector('.is-active');
    if (n) n.scrollIntoView({ block: 'center' });
  }

  /* 보관함 전환 */
  async function vaultMenu() {
    const r = el.vaultName.getBoundingClientRect();
    const items = [{ label: '보관함' }];
    if (mobile) {
      items.push({ title: vault.where || 'Fluorite', icon: 'vault', checked: true, run: () => {} });
    } else if (native) {
      const cfg = await native.config.get();
      const roots = [vault.root].concat((cfg.recentVaults || []).filter((p) => p !== vault.root)).slice(0, 6);
      roots.forEach((root) => items.push({
        title: root.split(/[\\/]/).filter(Boolean).pop() || root, icon: 'vault', checked: root === vault.root,
        run: () => root !== vault.root && openNativeVault(root)
      }));
      items.push('-',
        { title: '다른 폴더를 보관함으로 열기…', icon: 'folder-open', run: openFolder },
        { title: '탐색기에서 보관함 폴더 열기', icon: 'external', run: () => native.reveal(vault.root, '') });
    } else {
      items.push(
        { title: 'Fluorite 보관함 (브라우저)', icon: 'database', checked: vault.kind === 'local', run: useLocalVault },
        { title: vault.kind === 'fs' ? '폴더: ' + vault.name : '컴퓨터의 폴더 열기…', icon: 'folder-open', checked: vault.kind === 'fs', run: openFolder });
    }
    if (vault.kind !== 'none') items.push('-', { title: '보관함 백업하기…', icon: 'download', run: backupVault }, { title: '백업 · 노트 가져오기…', icon: 'upload', run: importVault });
    items.push('-', { title: '설정', icon: 'settings', run: () => openSettings() },
      { title: '안내 노트 최신판으로 바꾸기', icon: 'help', run: restoreWelcome },
      { label: 'Fluorite ' + APP_VERSION });
    // 아래쪽 버튼에서 위로 펼친다. 단추가 화면에 없으면(휴대폰 서랍이 닫힘 · 명령 팔레트에서 부름) 화면 아래 가운데에서
    const shown = r.width > 0 && r.right > 0 && r.left < innerWidth;
    showMenu(shown ? r.left : 8, shown ? r.top - 8 : innerHeight, items);
    const mh = el.menu.offsetHeight;
    if (shown) el.menu.style.top = Math.max(8, r.top - mh - 4) + 'px';
    else el.menu.style.left = Math.max(8, (innerWidth - el.menu.offsetWidth) / 2) + 'px';
  }
  /* 보관함 백업 – 노트와 그림을 폴더 구조 그대로 ZIP 하나로. 어느 기기의 Fluorite 에서든 “백업 · 노트 가져오기” 로 되돌린다 */
  let backingUp = false;
  async function backupVault() {                 // → 앱을 지워도 남는 곳에 만들었으면 true
    if (backingUp) return false;
    backingUp = true;
    let busy = null;
    const slow = setTimeout(() => { busy = notice('백업 파일을 만드는 중입니다…', 600000); }, 700), done = () => { backingUp = false; clearTimeout(slow); if (busy) busy.remove(); };
    try {
      await flushAll();
      const v = vault, entries = Array.from(files, ([p, f]) => ({ name: p, data: f.content })), notes = entries.length, lost = Array.from(v.unread ? v.unread.keys() : []);
      if (v.readBinary) for (const p of Array.from(v.assets.keys())) { const d = await v.readBinary(p).catch(() => null); if (d) entries.push({ name: p, data: d }); else lost.push(p); }
      const d = new Date(), z = (n) => String(n).padStart(2, '0');
      const name = 'Fluorite 백업 ' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + '.zip';
      const bytes = FluoriteHwp.zip(entries), what = '노트 ' + notes + '개' + (entries.length > notes ? '·첨부 ' + (entries.length - notes) + '개' : '') + '를 백업했습니다: ';
      const tell = (where, warn) => notice(what + (where || name) + (lost.length ? '. 읽지 못한 파일 ' + lost.length + '개는 빠졌습니다: ' + lost.slice(0, 3).join(', ') : '') + (warn || ''), lost.length || warn ? 12000 : 7000);
      if (mobile && v.kind === 'mobile') {
        // 보관함 바깥, 휴대폰의 문서 폴더에 – 앱 전용 폴더에 두면 앱을 지울 때 백업까지 지워진다
        let where = '', warn = '';
        try { where = await saveToDocuments(name, bytes); }
        catch (e) {
          await v.writeBinary('내보내기/' + name, bytes); v.assets.delete('내보내기/' + name);
          where = v.where + '/내보내기/' + name;
          if (!v.isDocuments) warn = '. 앱을 지우면 이 파일도 지워지니 파일 관리자로 다른 곳에 복사해 두세요.';
        }
        tell(where, warn);
        return !warn;
      }
      saveBinary(name, bytes, 'application/zip', (where) => tell(where));
      return true;
    } catch (e) { notice('백업하지 못했습니다: ' + errText(e), 7000); return false; }
    finally { done(); }
  }
  // Android 의 문서 폴더에 저장. 통째로 넘기면 큰 보관함에서 메모리가 모자라므로 나누어 이어 붙인다
  async function saveToDocuments(name, bytes) {
    const at = { path: name, directory: mobile.Directory.Documents }, STEP = 3 << 20;
    try {
      for (let i = 0; i === 0 || i < bytes.length; i += STEP) {
        const o = Object.assign({ data: toBase64(bytes.subarray(i, i + STEP)), recursive: true }, at);
        await (i ? mobile.Filesystem.appendFile(o) : mobile.Filesystem.writeFile(o));
      }
    } catch (e) { await mobile.Filesystem.deleteFile(at).catch(() => { /* 만들지 못했다 */ }); throw e; }
    return '문서/' + name;
  }
  const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  // ZIP 읽기 (압축 안 함 · deflate) – 중앙 디렉터리를 따라 읽는다
  async function unzip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('ZIP 파일이 아닙니다');
    const count = dv.getUint16(end + 10, true);
    let pos = dv.getUint32(end + 16, true);
    // 이름: UTF-8 표시가 없어도 UTF-8 로 읽히면 UTF-8 (macOS·리눅스 zip), 아니면 한국어 Windows 의 CP949
    const out = [], utf8 = new TextDecoder(), strict = new TextDecoder('utf-8', { fatal: true }), legacy = (() => { try { return new TextDecoder('euc-kr'); } catch (e) { return utf8; } })();
    const nameOf = (b, flagged) => { if (flagged) return utf8.decode(b); try { return strict.decode(b); } catch (e) { return legacy.decode(b); } };
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('ZIP 목록이 깨졌습니다');
      const flags = dv.getUint16(pos + 8, true), method = dv.getUint16(pos + 10, true), csize = dv.getUint32(pos + 20, true);
      const nlen = dv.getUint16(pos + 28, true), xlen = dv.getUint16(pos + 30, true), clen = dv.getUint16(pos + 32, true), off = dv.getUint32(pos + 42, true);
      const name = nameOf(bytes.subarray(pos + 46, pos + 46 + nlen), flags & 0x800);
      pos += 46 + nlen + xlen + clen;
      if (name.endsWith('/')) continue;
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const raw = bytes.subarray(start, start + csize);
      let data;
      if (method === 0) data = raw;
      else if (method === 8 && typeof DecompressionStream === 'function') data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else continue;   // 모르는 압축 방식은 건너뛴다
      out.push({ name, data });
    }
    return out;
  }
  /* 한글 문서(.hwpx) 가져오기 – 노트 하나로, 그림은 첨부 폴더에 (js/hwpx-import.js) */
  async function importHwpxFile(f, { quiet = false } = {}) {
    if (/\.hwp$/i.test(f.name)) { notice('“' + f.name + '” 파일은 옛 한글 형식(.hwp)입니다. 한글에서 “다른 이름으로 저장 → 파일 형식: HWPX”로 저장한 뒤 가져오세요.', 9000); return null; }
    const ents = await unzip(new Uint8Array(await f.arrayBuffer()));
    const loc = settings.newNoteLocation || 'current';
    const fixed = (settings.newNoteFolder || '').split('/').map(cleanName).filter(Boolean).join('/');
    const where = loc === 'root' ? '' : loc === 'folder' ? fixed : (current ? folderOf(current) : '');
    const path = uniquePath(where, cleanName(f.name.replace(/\.hwpx$/i, '')) || '가져온 한글 문서');
    const dir = attachDirFor(path), stem = baseName(path);
    const canImg = !!vault.writeBinary;
    const res = FluoriteHwpxImport.toMarkdown(ents, {
      title: f.name.replace(/\.hwpx$/i, ''), pictureInfo: FluoriteHwp.pictureInfo,
      imageName: (i, ext) => freeAsset((n) => (dir ? dir + '/' : '') + stem + ' 그림 ' + i + (n > 1 ? '-' + n : '') + '.' + ext)
    });
    let md = res.markdown;
    if (canImg) {
      for (const im of res.images) { if (!ATTACH_EXT.test(im.name)) continue; await vault.writeBinary(im.name, im.data); }
    } else if (res.images.length) {
      md = md.replace(/!\[\[([^\]|\\]+)[^\]]*\]\]/g, '[그림: $1]');
    }
    await createFile(path, md, { batch: quiet });
    const s = res.stats, bits = [];
    if (s.headings) bits.push('제목 ' + s.headings);
    if (s.tables) bits.push('표 ' + s.tables);
    if (s.equations) bits.push('수식 ' + s.equations);
    if (s.images) bits.push('그림 ' + s.images + (canImg ? '' : '(브라우저 보관함이라 넣지 못함)'));
    if (s.footnotes) bits.push('각주 ' + s.footnotes);
    notice('한글 문서를 노트로 가져왔습니다: ' + baseName(path) + (bits.length ? ' (' + bits.join(' · ') + ')' : '') + (s.failed.length ? ' · 바꾸지 못한 수식 ' + s.failed.length + '개는 코드로 남김' : ''), 7000);
    if (!quiet) { rebuildIndex(); renderAll(); open(path); }
    return path;
  }
  function importHwpx() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (!mobile) input.accept = '.hwpx,.hwp,application/hwp+zip';        // Android 는 모르는 확장자의 파일을 아예 고를 수 없게 한다
    input.addEventListener('change', async () => {
      let last = null;
      for (const f of Array.from(input.files || [])) {
        try { last = (await importHwpxFile(f, { quiet: true })) || last; } catch (e) { notice('“' + f.name + '” 파일을 가져오지 못했습니다: ' + errText(e), 7000); }
      }
      rebuildIndex(); renderAll();
      if (last) open(last);
    });
    input.click();
  }
  function importVault() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (!mobile) input.accept = '.zip,.md,.markdown,.txt,.hwpx,application/zip,text/markdown,text/plain';
    input.addEventListener('change', async () => {
      const list = Array.from(input.files || []);
      let notes = 0, assets = 0, skipped = 0, both = 0, last = null;
      const addNote = async (path, text, moved = []) => {
        if (files.has(path) && files.get(path).content === text) { skipped++; return; }
        text = pointToAssets(text, path, moved);
        if (hasPathCI(path)) path = uniquePath(folderOf(path), baseName(path) + ' (가져옴)');
        last = await createFile(path, text, { batch: true }); notes++;
      };
      // 이름이 같은 첨부가 이미 있으면 내용을 견준다 – 같으면 건너뛰고, 다르면 “(가져옴)” 을 붙여 둘 다 남긴다 (말없이 덮으면 백업한 뒤에 고친 손글씨 · PDF 가 옛것이 된다)
      const addAsset = async (rel, data, moved) => {
        const there = Array.from(vault.assets.keys()).find((k) => k.toLowerCase() === rel.toLowerCase());
        if (there) {
          const old = await vault.readBinary(there).catch(() => null);
          if (old && sameBytes(old, data)) return;
          const dot = rel.lastIndexOf('.'), to = freeAsset((n) => rel.slice(0, dot) + ' (가져옴' + (n > 1 ? ' ' + n : '') + ')' + rel.slice(dot));
          moved.push([rel, to]); rel = to; both++;
        }
        await vault.writeBinary(rel, data); assets++;
      };
      for (const f of list) {
        try {
          if (/\.hwpx?$/i.test(f.name)) { const pth = await importHwpxFile(f, { quiet: true }); if (pth) { last = pth; notes++; } continue; }
          if (/\.zip$/i.test(f.name) || f.type === 'application/zip') {
            const ents = await unzip(new Uint8Array(await f.arrayBuffer()));
            // 모든 항목이 같은 폴더 하나 안에 있으면(“백업/노트.md”) 그 폴더는 벗긴다
            const tops = new Set(ents.map((e) => e.name.split('/')[0]));
            const strip = tops.size === 1 && ents.every((e) => e.name.includes('/')) ? [...tops][0].length + 1 : 0;
            const inner = ents.map((e) => [e.name.slice(strip).split('/').filter((x) => x && x !== '..' && !x.startsWith('.') && x !== '__MACOSX').join('/'), e])
              .filter(([rel, e]) => rel && rel.split('/').length === e.name.slice(strip).split('/').filter(Boolean).length);
            const moved = [];          // 이름을 바꿔 넣은 첨부 – 함께 가져온 노트의 링크가 그쪽을 가리키게
            if (vault.writeBinary) for (const [rel, e] of inner) if (!NOTE_RE.test(rel) && ATTACH_RE.test(rel)) await addAsset(rel, e.data, moved);
            for (const [rel, e] of inner) if (/\.(md|markdown)$/i.test(rel)) await addNote(rel, FluoriteText.decode(e.data), moved);
          } else {
            await addNote(uniquePath('', cleanName(f.name.replace(/\.(md|markdown|txt)$/i, '')) || '가져온 노트'), FluoriteText.decode(new Uint8Array(await f.arrayBuffer())));
          }
        } catch (e) { notice('“' + f.name + '” 파일을 가져오지 못했습니다: ' + errText(e), 6000); }
      }
      rebuildIndex();
      renderAll();
      memoMap.clear();
      notice('노트 ' + notes + '개' + (assets ? '·첨부 ' + assets + '개' : '') + '를 가져왔습니다.' + (skipped ? ' (내용이 같은 노트 ' + skipped + '개는 건너뜀)' : '') +
        (both ? ' 이름은 같고 내용이 다른 첨부 ' + both + '개는 “(가져옴)”을 붙여 따로 두었습니다.' : ''), both ? 9000 : 6000);
      if (last) open(last);
    });
    input.click();
  }
  // 글 안의 첨부 링크(![[그림.png]] · ![](첨부/그림.png))를 새 이름으로 – moved: [[예전 경로, 새 경로]…]
  function pointToAssets(text, path, moved) {
    if (!moved.length) return text;
    const dir = folderOf(path), name = (p) => p.split('/').pop();
    return outsideCode(text, (part) => {
      for (const [from, to] of moved) {
        part = rewriteMdLinks(part, dir, dir, from, to, () => {});
        part = part.replace(/(\[\[)([^\[\]\n|#]+)/g, (m, open, t) => { const x = t.trim().toLowerCase(); return x === from.toLowerCase() ? open + to : x === name(from).toLowerCase() ? open + name(to) : m; });
      }
      return part;
    });
  }
  async function openFolder() {
    if (mobile) { notice('Android 앱은 ' + (vault.where || '문서/Fluorite') + ' 폴더를 보관함으로 씁니다.', 5000); return; }
    if (native) {
      const root = await native.vault.pick();
      if (root) await openNativeVault(root);
      return;
    }
    if (!window.showDirectoryPicker) {
      notice('이 브라우저는 폴더 열기를 지원하지 않습니다. Chrome 또는 Edge 에서 열어 주세요.', 5000);
      return;
    }
    let handle;
    try { handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'fluorite-vault' }); } catch (e) { return; }
    const v = new FsVault(handle);
    try { await switchVault(v); notice('“' + v.name + '” 폴더를 보관함으로 열었습니다. 노트 ' + files.size + '개'); }
    catch (e) { notice('폴더를 읽지 못했습니다: ' + errText(e), 6000); }
  }
  async function openNativeVault(root) {
    try {
      await switchVault(new NativeVault(root));
      notice('“' + vault.name + '” 보관함을 열었습니다. 노트 ' + files.size + '개');
    } catch (e) { notice('폴더를 열지 못했습니다: ' + errText(e), 6000); }
  }
  async function useLocalVault() {
    if (vault.kind === 'local') return;
    await switchVault(web ? new WebVault() : new LocalVault());
  }
  // 읽어 온 노트 → 앱의 노트
  const noteFrom = (n) => ({ content: n.content, disk: n.content, mtime: n.mtime || Date.now(), sig: n.sig, at: n.path, seq: 0 });
  // 읽어 온 첨부 · 폴더 목록을 보관함에 적는다 → 바뀐 것이 있으면 true
  //   was: 읽기 시작할 때의 목록 – 읽는 동안 앱이 넣거나 지운 것은 앱의 것이 맞다
  function takeLists(v, r, was) {
    let changed = false;
    if (r.assets) {
      const old = v.assets || new Map(), oldSigs = v.sigs || new Map(), next = new Map(), sigs = new Map();
      const mine = (k) => !!was && (old.has(k) !== was.assets.has(k) || old.get(k) !== was.assets.get(k) || oldSigs.get(k) !== was.sigs.get(k));
      const drop = (url) => { if (/^blob:/.test(url || '')) URL.revokeObjectURL(url); };
      for (const [k, sig, url] of r.assets) {
        if (mine(k)) { drop(url); continue; }
        const had = old.has(k);
        next.set(k, url !== undefined ? url : had ? old.get(k) : null);
        sigs.set(k, sig);
        if (!had) changed = true;
        else if (sig !== oldSigs.get(k) && oldSigs.get(k) !== undefined) { changed = true; assetBust.set(k, Date.now()); }        // 다른 프로그램에서 고친 그림
        if (had && url !== undefined && old.get(k) !== url) drop(old.get(k));
      }
      for (const [k, url] of old) {
        if (mine(k)) { next.set(k, url); sigs.set(k, oldSigs.get(k)); } else if (!next.has(k)) { changed = true; drop(url); }
      }
      v.assets = next; v.sigs = sigs;
    }
    if (r.folders) {
      const now = v.folders || new Set(), next = new Set(r.folders);
      if (was) { for (const f of now) if (!was.folders.has(f)) next.add(f); for (const f of was.folders) if (!now.has(f)) next.delete(f); }
      if (next.size !== now.size || [...next].some((f) => !now.has(f))) changed = true;
      v.folders = next;
    }
    v.unread = new Map(r.unread || []);
    return changed;
  }
  function switchVault(v) { return oneByOne(() => switchInner(v)); }
  async function switchInner(v) {
    let telling = null, r;
    const slow = opening ? 0 : setTimeout(() => { telling = notice('“' + v.name + '” 보관함을 읽는 중입니다…', 600000); }, 600);
    try { r = await v.load(); }               // 못 열면 여기서 그친다 – 지금 보관함은 그대로
    finally { clearTimeout(slow); if (telling) telling.remove(); }
    // 지금 보관함에 남은 글을 마저 쓴다. 끝내 쓰지 못한 글은 그 보관함의 휴지통에 남긴다
    const left = (await flushAll()) ? [] : Array.from(files).filter(([p, f]) => isDirty(p, f)).map(([p, f]) => [p, f.content]);
    const from = vault, carry = from.kind === 'none' ? left : [];
    if (left.length && !carry.length) await trash.putAll(left).catch(() => { /* 아래에서 알린다 */ });
    await lanesDone(from);
    keepPlace();
    // 앞 보관함의 것은 모두 내려놓는다 – 같은 이름의 노트가 있으면 앞 보관함의 글이 보이거나 덮어쓰였다
    for (const t of pending.values()) clearTimeout(t);
    for (const u of unlocked.values()) clearTimeout(u.timer);
    [pending, unsaved, goneAt, unlocked, scrollMemo, assetBust].forEach((m) => m.clear());
    noteHistory.reset();
    editor.reset(); if (sideEditor) sideEditor.reset();
    closePdf(); closeHistory();
    current = null;
    tabs = [newTabObj()]; activeTab = 0;
    vault = v;
    files = new Map(r.notes.map((n) => [n.path, noteFrom(n)]));
    takeLists(v, r, null);
    await upgradeWelcome();
    rebuildIndex();
    doneOpening();
    settings.recentFiles = settings.recentFiles.filter((p) => files.has(p));
    // 보관함마다 열어 둔 탭을 되살린다
    const saved = (settings.tabsByVault || {})[vaultKey(vault)];
    const paths = saved && saved.paths && settings.restoreTabs !== false ? saved.paths.filter((p) => p == null || files.has(p)) : [];
    if (paths.length) {
      saved.paths.forEach((p, i) => { const m = (saved.at || [])[i]; if (p && m && files.has(p)) scrollMemo.set(p, m); });
      tabs = paths.map((p) => newTabObj(p));
      activateTab(Math.min(saved.active || 0, tabs.length - 1));
    } else {
      const last = (settings.lastOpenByVault || {})[vaultKey(vault)];
      const first = last && files.has(last) ? last : recentPaths()[0];
      tabs = [newTabObj(first || null)];
      activateTab(0);
    }
    for (const [p, text] of carry) if (text.trim()) await createFile(uniquePath(folderOf(p), baseName(p)), text);
    await takeJots();
    if (left.length && !carry.length) notice('“' + from.name + '” 보관함에 저장하지 못한 노트 ' + left.length + '개는 그 보관함의 휴지통에 남겼습니다: ' + left.slice(0, 3).map(([p]) => baseName(p)).join(', '), 12000);
    if (v.unread.size) {
      const names = Array.from(v.unread, ([p, why]) => p.replace(/\/$/, '') + ' (' + errText(why) + ')');
      notice('읽지 못한 노트 · 폴더가 ' + names.length + '개 있습니다: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? ' …' : '') + '. 파일은 그대로 두었습니다.', 12000);
    }
  }

  // 다른 프로그램(다른 탭)에서 고치고 옮기고 지운 것을 창으로 돌아올 때 반영한다
  let rescanning = null, rescanAgain = false, vaultLost = false;
  function rescan() {
    if (vault.changedElsewhere && !vault.changedElsewhere()) return Promise.resolve();
    if (rescanning) { rescanAgain = true; return rescanning; }
    rescanning = readAgain().catch((e) => { console.warn('보관함을 다시 읽지 못함', e); }).then(() => {
      rescanning = null;
      if (rescanAgain) { rescanAgain = false; return rescan(); }
      return undefined;
    });
    return rescanning;
  }
  async function readAgain() {
    const v = vault, start = editSeq, known = {};
    goneAt.clear();
    for (const f of files.values()) if (f.sig !== undefined && f.at !== undefined) known[f.at] = f.sig;
    const was = { assets: new Map(v.assets), sigs: new Map(v.sigs), folders: new Set(v.folders) };
    let r;
    try { r = await v.scan(known); }
    catch (e) {        // 폴더가 없어졌다 (USB 를 빼거나 네트워크 드라이브가 끊김) – 노트를 지운 것이 아니다
      if (vault === v && !vaultLost) { vaultLost = true; notice('“' + v.name + '” 보관함을 읽을 수 없습니다: ' + errText(e) + '. 화면의 글은 그대로 있습니다.', 9000); }
      return;
    }
    if (vault !== v) return;
    vaultLost = false;
    const listsChanged = takeLists(v, r, was);
    const hidden = (p) => v.unread.has(p) || Array.from(v.unread.keys()).some((k) => k.endsWith('/') && p.startsWith(k));
    const mine = (p, f) => (f && f.seq > start) || laneBusy(v, p) || goneAt.has(p);         // 읽는 동안 앱에서 바뀐 노트 – 읽어 온 것이 옛것이다
    const disk = new Set(), edited = [];
    let added = [], lost = [];
    for (const n of r.notes) {
      const f = files.get(n.path);
      disk.add(n.path);
      if (n.content === undefined || mine(n.path, f)) continue;
      if (!f) added.push(n);
      else if (n.content === f.disk) f.sig = n.sig;
      else edited.push([n, f]);
    }
    for (const [p, f] of files) {
      if (disk.has(p) || f.at !== p || mine(p, f) || hidden(p)) continue;
      lost.push([p, f]);
    }
    // 바깥에서 옮기거나 이름을 바꾼 노트: 글이 같은 것끼리 짝지어 탭 · 북마크 · 기록이 따라가게 한다
    const moved = [];
    const pair = (keyOf) => {
      const a = new Map(), b = new Map();
      const put = (m, k, x) => { if (k != null) m.set(k, m.has(k) ? null : x); };
      lost.forEach((x) => put(a, keyOf(x[0], x[1].disk), x));
      added.forEach((n) => put(b, keyOf(n.path, n.content), n));
      const hits = Array.from(a).filter(([k, x]) => x && b.get(k)).map(([k, x]) => [x, b.get(k)]);
      if (!hits.length) return;
      const gone = new Set(hits.map(([x]) => x)), come = new Set(hits.map(([, n]) => n));
      lost = lost.filter((x) => !gone.has(x)); added = added.filter((n) => !come.has(n));
      moved.push(...hits);
    };
    pair((p, text) => baseName(p) + '\n' + text);
    pair((p, text) => (text.trim() ? text : null));
    for (const [[p, f], n] of moved) { movePath(p, n.path); f.at = n.path; f.sig = n.sig; if (isDirty(n.path, f)) scheduleSave(n.path, 50); }
    for (const n of added) files.set(n.path, noteFrom(n));
    for (const [p, f] of lost.filter(([p, f]) => isDirty(p, f))) { f.disk = f.sig = f.at = undefined; scheduleSave(p, 50); }        // 바깥에서 지웠지만 앱에서 고치던 노트 – 다시 쓴다
    lost = lost.filter(([, f]) => f.at !== undefined);
    const openLost = lost.some(([p]) => p === current) ? current : null;
    if (lost.length) trash.putAll(lost.filter(([, f]) => f.content.trim()).map(([p, f]) => [p, f.content])).catch(() => { /* 휴지통을 못 쓰는 환경 */ });
    lost.forEach(([p]) => dropPath(p));
    if (moved.length || added.length || lost.length) {
      rebuildIndex();
      if (current !== tab().path) activateTab(activeTab); else renderAll();
      if (openLost) notice('“' + baseName(openLost) + '” 노트가 다른 프로그램에서 지워졌습니다. 글은 앱의 휴지통에 남겨 두었습니다.', 7000, { label: '휴지통 열기', run: openTrash });
    } else if (listsChanged) renderTree();
    for (const [n, f] of edited) {
      if (files.get(n.path) !== f || mine(n.path, f)) continue;
      await takeIn(n.path, f, { text: n.content, sig: n.sig });
      if (vault !== v) return;
      if (isDirty(n.path, f)) scheduleSave(n.path, 50); else f.mtime = n.mtime;
    }
    if (listsChanged) { memoMap.clear(); renderPreview(); if (editor.refresh) editor.refresh(); if (sideState) renderSide(); }
  }
  window.addEventListener('focus', rescan);
  // 브라우저 보관함: 다른 탭에서 고치면 곧바로
  let elsewhereT = 0;
  window.addEventListener('storage', (e) => {
    if (e.key && e.key.startsWith(JOT) && e.newValue) watchJot(e.key);
    if (e.key === 'fluorite.settings' && e.newValue) takeSettings();
    if (e.key !== REV_KEY && e.key !== 'fluorite.vault') return;
    if (vault.web) vault.missed = true;
    clearTimeout(elsewhereT); elsewhereT = setTimeout(rescan, 250);
  });

  /* 안내 노트 – 앱이 업데이트되면 새 판으로 */
  const isOldWelcome = (p, text) => ((window.FL_WELCOME_OLD || {})[p] || []).includes(FluoriteText.hash(text));
  // 손대지 않은 예전 판 안내 노트는 조용히 최신판으로 바꾼다 (보관함을 열 때)
  async function upgradeWelcome() {
    let n = 0;
    for (const [p, c] of Object.entries(window.FL_WELCOME || {})) {
      const f = files.get(p);
      if (!f || f.content === c || !isOldWelcome(p, f.content)) continue;
      f.content = c;
      f.mtime = Date.now(); stamp(f);
      if (await flush(p)) n++;
    }
    if (n) notice('안내 노트 ' + n + '개를 최신판(' + APP_VERSION + ')으로 바꿨습니다.', 4000);
  }
  // 사용 설명서: 보관함에 없으면 만들어서 연다
  async function openManual() {
    const p = window.FL_MANUAL_PATH;
    if (!p || !window.FL_MANUAL) return;
    if (!files.has(p)) { await createFile(p, window.FL_MANUAL); renderAll(); }
    open(p);
  }
  // 명령: 안내 노트를 최신판으로. 직접 고친 노트는 “(이전 판)” 사본을 남긴다
  async function restoreWelcome() {
    let made = 0;
    const kept = [];
    for (const [p, c] of Object.entries(window.FL_WELCOME || {})) {
      const f = files.get(p);
      if (!f) { await createFile(p, c); made++; continue; }
      if (f.content === c) continue;
      if (!isOldWelcome(p, f.content)) {
        const backup = uniquePath(folderOf(p), baseName(p) + ' (이전 판)');
        await createFile(backup, f.content);
        kept.push(baseName(backup));
      }
      setContent(p, c);
      await flush(p);
      made++;
    }
    renderAll();
    notice(made ? '안내 노트 ' + made + '개를 최신판으로 바꿨습니다.' + (kept.length ? ' 고친 내용은 “' + kept.join('”, “') + '”에 남겼습니다.' : '')
      : '안내 노트가 이미 최신판입니다.', 5000);
    navigate('Fluorite 문법 안내');
  }
  function showAbout() {
    notice('Fluorite ' + APP_VERSION + (vault.root ? ' · 보관함: ' + vault.root : ''), 5000);
  }

  /* 내보내기 */
  function download(name, text, type) {
    const sh = webShare(name, text, type), done = (where) => notice('저장했습니다: ' + (where || name), 5000), failed = (e) => notice('저장하지 못했습니다: ' + errText(e), 6000);
    const save = () => { anchorSave(name, new Blob([text], { type })); done(); };
    if (sh) sh.then(() => done(), (e) => { if (!e || e.name !== 'AbortError') save(); });
    else if (mobile && vault.kind === 'mobile') { const rel = '내보내기/' + name; vault.write(rel, text).then(() => done(vault.where + '/' + rel), failed); }
    else if (native) native.saveFile(name, text).then((saved) => { if (saved) done(saved); }).catch(failed);
    else save();
  }
  let katexCssLoad = null;
  function loadKatexCss() {
    if (window.FL_KATEX_CSS) return Promise.resolve(window.FL_KATEX_CSS);
    if (!katexCssLoad) katexCssLoad = new Promise((res) => {
      const sc = document.createElement('script');
      sc.src = 'js/vendor/katex/katex-css.js';
      sc.onload = () => res(window.FL_KATEX_CSS || ''); sc.onerror = () => { katexCssLoad = null; res(''); };
      document.head.appendChild(sc);
    });
    return katexCssLoad;
  }
  // 다른 곳에서 열 HTML: 그림 · 소리 · 영상을 글 안에 넣는다 (이 기기에서만 통하는 blob: · file: 주소로 두어, 보내 준 파일에는 그림이 비어 있었다)
  async function embedAssets(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    for (const n of t.content.querySelectorAll('[data-asset]')) {
      const path = findAsset(n.dataset.asset);
      n.removeAttribute('data-asset');
      const data = path && vault.readBinary ? await vault.readBinary(path).catch(() => null) : null;
      if (!data) continue;
      if (n.tagName !== 'IMG' && data.length > 20e6) { const p = document.createElement('em'); p.textContent = '[' + path.split('/').pop() + ' – 파일이 커서 넣지 않았습니다]'; n.replaceWith(p); continue; }
      n.setAttribute('src', await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(new Blob([data], { type: mimeOf(path) })); }));
    }
    return t.innerHTML;
  }
  // 한글 · LaTeX · Word 문서에 넣을 그림 { data, ext, w, h }. 그 프로그램이 여는 형식(ok)이면 그대로,
  //   아니면(손글씨 svg · webp · avif) PNG 로, 돌려 찍은 사진은 바로 세워 다시 그린다
  async function docPicture(data, type, ok) {
    const info = FluoriteHwp.pictureInfo(data);
    if (info && !info.turned && ok.includes(info.ext)) return Object.assign({ data }, info);
    const url = URL.createObjectURL(new Blob([data], { type }));
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      const w = im.naturalWidth || 600, h = im.naturalHeight || 400, k = /svg/.test(type) ? Math.min(2, 4000 / Math.max(w, h)) : 1;      // 선 그림은 종이에서 흐리지 않게 두 배로
      const c = document.createElement('canvas'), g = c.getContext('2d'), jpg = !!info && info.ext === 'jpg';
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      g.drawImage(im, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, jpg ? 'image/jpeg' : 'image/png', 0.92));
      return blob ? { data: new Uint8Array(await blob.arrayBuffer()), ext: jpg ? 'jpg' : 'png', w, h } : null;
    } finally { URL.revokeObjectURL(url); }
  }
  const dataUrlBytes = (u) => { const i = u.indexOf(','), b = /;base64$/i.test(u.slice(0, i)); const s = b ? atob(u.slice(i + 1)) : decodeURIComponent(u.slice(i + 1)); return b ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : new TextEncoder().encode(s); };
  // 그림 하나: 보관함의 경로 또는 data: 주소. 못 읽으면 null
  async function loadDocPicture(src, ok) {
    try {
      const inline = /^data:(image\/[\w.+-]+)/i.exec(src), data = inline ? dataUrlBytes(src) : vault.readBinary ? await vault.readBinary(src) : null;
      return data && data.length ? await docPicture(data, inline ? inline[1] : mimeOf(src), ok) : null;
    } catch (e) { return null; }
  }
  // 인터넷 그림 → { data, type }. 다른 사이트의 파일은 화면에서 읽을 수 없어 데스크톱은 메인 프로세스가, 휴대폰은 앱이 받는다
  async function webPicture(url) {
    const get = native && native.fetchPicture || mobile && mobile.fetchPicture;
    if (get) return get(url);
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) }), type = (r.headers.get('content-type') || '').split(';')[0].trim();
    return r.ok && /^image\//i.test(type) ? { data: new Uint8Array(await r.arrayBuffer()), type } : null;
  }
  // 여러 개를 한꺼번에 받는다 (못 받은 것은 빠진다)
  async function webPictures(urls) {
    const out = new Map(), list = Array.from(new Set(urls));
    // 그림이 있는 곳이 느리면 몇 초 걸린다 – 멈춘 것처럼 보이지 않게
    let wait = null;
    const t = setTimeout(() => { wait = notice('인터넷 그림을 받는 중입니다…', 20000); }, 900);
    await Promise.all(list.map(async (u) => { const got = await webPicture(u).catch(() => null); if (got && got.data && got.data.length) out.set(u, got); }));
    clearTimeout(t);
    if (wait) wait.remove();
    return out;
  }
  // 내보낼 HTML 의 그림을 모아 <img data-pic="번호"> 로 잇는다 (못 읽는 것은 그대로 둔다)
  async function docPictures(html, ok) {
    const list = [], at = new Map();
    if (!/<img/i.test(html)) return { html, list };
    const t = document.createElement('template');
    t.innerHTML = html;
    const imgs = Array.from(t.content.querySelectorAll('img')), isWeb = (n) => !n.dataset.asset && /^https?:/i.test(n.getAttribute('src') || '');
    const web = await webPictures(imgs.filter(isWeb).map((n) => n.getAttribute('src')));
    for (const n of imgs) {
      const src = n.getAttribute('src') || '', key = n.dataset.asset ? findAsset(n.dataset.asset) : /^data:image\//i.test(src) || web.has(src) ? src : null;
      if (!key) continue;
      if (!at.has(key)) { const pic = web.has(key) ? await docPicture(web.get(key).data, web.get(key).type, ok).catch(() => null) : await loadDocPicture(key, ok); at.set(key, pic ? list.push(pic) - 1 : -1); }
      if (at.get(key) >= 0) n.dataset.pic = at.get(key);
    }
    return { html: t.innerHTML, list };
  }
  // 내보낼 글: 노트가 제 이름과 같은 큰 제목(# 보고서)으로 시작하면 그 줄은 뺀다 – 이름이 문서 제목으로 들어가 제목이 두 번 나왔다
  function exportText(path) {
    const text = noteText(path), fm = fmOf(text), lines = text.split('\n');
    let i = fm ? fm.endLine + 1 : 0;
    while (i < lines.length && !lines[i].trim()) i++;
    const m = /^ {0,3}#[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(lines[i] || '');
    if (!m || normName(m[1].replace(/[*_=~`]+/g, '')) !== normName(baseName(path))) return text;
    lines.splice(i, 1);
    return lines.join('\n');
  }
  async function htmlDocument(opts = {}) {
    const name = baseName(current);
    const text = exportText(current);
    await warmCode(text);
    let body = sanitize(mdExport.render(text, { resolve, embed: renderEmbed }));
    body = await exportDiagrams(body);
    if (opts.alone) body = await embedAssets(body);
    // PDF 는 앱 안의 KaTeX 글꼴을 쓰고(오프라인), HTML 파일은 CDN 을 쓴다
    let katexCss = '';
    if (/class="katex/.test(body)) {
      if (opts.localKatex) katexCss = '<link rel="stylesheet" href="' + new URL('js/vendor/katex/katex.min.css', location.href).href + '">\n';
      else {
        // HTML 파일: KaTeX 스타일을 파일 안에 넣는다 (글꼴만 CDN). 못 읽으면 예전처럼 CDN 링크
        const css = await loadKatexCss();
        katexCss = css ? '<style>' + css + '</style>\n' : '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min.css">\n';
      }
    }
    return '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + esc(name) + '</title>\n<meta name="generator" content="Fluorite">\n' + katexCss + '<style>' + window.FL_EXPORT_CSS + '</style>\n</head>\n<body>\n<main>\n' +
      '<h1 class="fl-title">' + esc(name) + '</h1>\n<article class="markdown-preview">\n' + body + '</article>\n</main>\n</body>\n</html>\n';
  }
  async function exportPDF() {
    if (!native) { printNote(); return; }
    try {
      const name = baseName(current), html = await htmlDocument({ localKatex: true });
      const saved = await native.exportPdf(html, name + '.pdf');
      if (saved) notice('PDF 로 저장했습니다: ' + saved, 5000);
    } catch (e) { notice('PDF 로 저장하지 못했습니다: ' + errText(e), 6000); }
  }
  // 한글 · Word 문서의 재료: 내보내기용 HTML 과 그 안의 그림
  async function documentSource(ok) {
    const name = baseName(current), text = exportText(current);
    await warmCode(text);
    return Object.assign({ name }, await docPictures(await exportDiagrams(sanitize(mdExport.render(text, { resolve, embed: renderEmbed })), true), ok));
  }
  // Word(.docx): 한글 문서처럼 앱 안에서 바로 만든다 (Windows · Android · 브라우저 모두)
  async function exportDOCX() {
    try {
      const src = await documentSource(['png', 'jpg', 'gif']);
      const r = FluoriteDocx.build(src.html, { title: src.name, pictures: src.list });
      saveBinary(src.name + '.docx', r.bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        (where) => notice('Word 문서로 저장했습니다' + (where ? ': ' + where : '') + (r.missing ? ' · 그림 ' + r.missing + '개는 읽지 못해 [그림: 이름] 으로 자리만 표시했습니다. Word 에서 넣어 주세요' : ''), 6000));
    } catch (e) { notice('Word 문서로 저장하지 못했습니다: ' + errText(e), 6000); }
  }
  // 한글(.hwpx): 앱 안에서 바로 만든다 (Windows · Android · 브라우저 모두). 수식은 한글 수식 개체로.
  /* ------------------------------------------------------------------
   * 기기 간 동기화 (GitHub 비공개 저장소) – 맞추는 일은 js/sync.js 가, 여기서는 보관함 · 화면과 잇는다
   *   토큰: 데스크톱은 메인 프로세스 설정 파일에(화면에는 주지 않음), 휴대폰·웹 앱은 이 기기 저장소(localStorage)에
   * ------------------------------------------------------------------ */
  const SYNC_TOKEN_KEY = 'fluorite.syncToken';
  // 저장소 칸에는 “나/노트” 대신 주소(https://github.com/나/노트.git)를 통째로 붙여 넣어도 된다
  const syncRepo = () => String(settings.syncRepo || '').trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/*$/i, '');
  const syncOn = () => !!(window.FluoriteSync && /^[\w.-]+\/[\w.-]+$/.test(syncRepo()));
  const syncStateKey = () => 'fluorite.sync|' + vaultKey(vault) + '|' + syncRepo().toLowerCase() + '|' + (settings.syncDir || '');
  // 저장소는 하나인데 보관함은 여럿일 수 있다. 다른 보관함을 맞추던 저장소면 저절로는 맞추지 않고, 눌렀을 때 묻는다 – 두 보관함의 노트가 섞인다
  function syncStranger() {
    const key = syncStateKey(), tail = key.slice(('fluorite.sync|' + vaultKey(vault)).length);
    try { return localStorage.getItem(key) === null && Object.keys(localStorage).some((k) => k.startsWith('fluorite.sync|') && k.endsWith(tail)); } catch (e) { return false; }
  }
  // var: 켜는 중 renderStatus 가 먼저 불려도 되게
  var syncBusy = null, syncStatus = '', syncLastError = '', syncOffline = false;
  var syncLoud = false;             // 사용자가 눌러서 하는 동기화 – 결과를 알리고, 확인할 것이 있으면 묻는다
  var syncTold = '', syncRepeat = 0;
  const syncLive = new Map();       // 상태 열쇠 → 저장소에는 올렸지만 디스크에 아직 쓰지 못한 노트 (js/sync.js 의 live)
  const syncStop = (msg, more) => Object.assign(new Error(msg), { stop: true }, more);

  async function syncRequest(method, path, body) {
    let status = 0, data = null, again;
    if (native && native.sync) ({ status, data, retryAfter: again } = await native.sync.request(method, path, body));
    else {
      const token = store.get(SYNC_TOKEN_KEY, '');
      if (!token) throw Object.assign(new Error('GitHub 토큰이 없습니다. 설정 → 동기화에서 넣으세요.'), { status: 401 });
      const json = body ? JSON.stringify(body) : undefined, quit = new AbortController(), timer = setTimeout(() => quit.abort(), FluoriteSync.patience(path, json));
      try {
        const res = await fetch('https://api.github.com' + path, {
          method, cache: 'no-store', signal: quit.signal,
          // 브라우저에서는 CORS 허용 목록에 확실히 있는 머리글만 (Authorization · Content-Type)
          headers: Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, body ? { 'Content-Type': 'application/json' } : {}),
          body: json
        });
        status = res.status;
        try { data = await res.json(); } catch (e) { data = null; }
        again = FluoriteSync.retryAfter(status, (h) => res.headers.get(h), data);
      } catch (e) { status = 0; } finally { clearTimeout(timer); }
    }
    if (status >= 200 && status < 300) { if (data) return data; status = 0; }        // 답을 받다가 끊겼다
    const msg = (data && data.message) || '';
    const why = status === 0 ? '인터넷에 연결할 수 없습니다'
      : again !== undefined ? 'GitHub 사용량 한도에 걸렸습니다. ' + (again > 90 ? Math.ceil(again / 60) + '분' : Math.ceil(again) + '초') + ' 뒤에 이어서 할 수 있습니다'
      : status === 401 ? '토큰이 맞지 않거나 기간이 끝났습니다. 설정 → 동기화에서 새 토큰을 넣으세요'
      : status === 403 && /archived/i.test(msg) ? '보관된(archived) 저장소라 올릴 수 없습니다'
      : status === 403 ? '권한이 없습니다 (토큰의 Contents 권한을 “Read and write” 로)'
      : status === 404 ? '저장소를 찾을 수 없습니다 (이름 · 토큰 권한 확인)'
      : status >= 500 ? 'GitHub 가 잠시 답하지 않습니다 (' + status + ')' : msg || 'HTTP ' + status;
    throw Object.assign(new Error(why), { status, retryAfter: again });
  }
  function syncDevice() {
    if (native) return native.platform === 'win32' ? 'Windows' : native.platform === 'darwin' ? 'Mac' : 'PC';
    if (mobile) return 'Android';
    return /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone 웹 앱' : '웹 앱';
  }
  const isUnread = (v, p) => !!v.unread && (v.unread.has(p) || Array.from(v.unread.keys()).some((k) => k.endsWith('/') && p.startsWith(k)));

  // 엔진이 쓰는 이 기기 쪽 (js/sync.js 의 opts.local). 맞추는 동안에도 글을 쓰고 옮길 수 있으므로, 시작할 때의 글 · 첨부와 달라진 것은 건드리지 않는다
  //   did: 한 일을 적는다 { touched, left: 비었을 수 있는 폴더 → 함께 옮겨 간 폴더 }
  function syncLocal(v, did) {
    let snap = new Map(), pics = new Map(), painted = Date.now();
    const kept = new Set(), saves = new Map(), low = new Set(), picLow = new Set();      // 디스크에 있는 글 · 그때까지 쓴 횟수 · 소문자 이름들
    const welcome = (p, text) => (window.FL_WELCOME || {})[p] === text;
    const mine = () => { if (vault !== v) throw syncStop('보관함을 바꿔 동기화를 멈췄습니다'); };
    const same = (p) => { const f = files.get(p), u = unlocked.get(p); return !(u && (u.dirty || u.job)) && (snap.has(p) ? f.content === snap.get(p) : welcome(p, f.content)); };
    const wrote = () => { did.touched = true; if (Date.now() - painted > 2000) { painted = Date.now(); rebuildIndex(); renderTree(); } };
    const stillOk = (p) => { if (unsaved.size > 20) throw syncStop('이 기기에 저장하지 못해 멈췄습니다: ' + (unsaved.get(p) || unsaved.values().next().value).why); };
    return {
      // 앱에 들어 있는 안내 노트는 고치지 않았으면 맞추지 않는다 (판이 다른 기기끼리 충돌 사본이 생기지 않게)
      notes(known) {
        mine();
        snap = new Map(); kept.clear(); saves.clear(); low.clear();
        for (const [p, f] of files) {
          low.add(p.toLowerCase());
          if (!known[p] && welcome(p, f.content)) continue;
          snap.set(p, f.content);
          if (f.disk === f.content) kept.add(p); else saves.set(p, f.saves || 0);
        }
        return new Map(snap);
      },
      saved: (p) => { const f = files.get(p); return !f || kept.has(p) || (f.saves || 0) > (saves.get(p) || 0); },
      unread: (p) => isUnread(v, p),
      folders: () => Array.from(knownFolders()),
      async writeNote(p, text) {
        mine();
        const f = files.get(p);
        if (f ? !same(p) : low.has(p.toLowerCase())) return false;
        if (f) { noteHistory.add(p, f.content, true); putText(p, f, text); } else await createFile(p, text, { batch: true });
        snap.set(p, text); low.add(p.toLowerCase());
        const ok = await flush(p);
        if (ok) kept.add(p); else { kept.delete(p); saves.set(p, (files.get(p) || {}).saves || 0); stillOk(p); }
        wrote();
        return ok;
      },
      async moveNote(a, b) {
        mine();
        const la = a.toLowerCase(), lb = b.toLowerCase(), text = snap.get(a);
        if (!files.has(a) || !same(a) || (la !== lb && low.has(lb)) || !(await renamePath(a, b, { updateLinks: false, batch: true }))) return false;
        snap.delete(a); snap.set(b, text); low.delete(la); low.add(lb);
        if (kept.delete(a)) kept.add(b); else saves.set(b, saves.get(a) || 0);
        if (folderOf(a) !== folderOf(b)) did.left.set(folderOf(a), folderOf(b));
        wrote();
        return true;
      },
      async removeNote(p) {
        mine();
        if (!files.has(p)) return true;
        if (!same(p)) return false;
        await deletePath(p, { quiet: true, batch: true });
        low.delete(p.toLowerCase());
        if (!did.left.has(folderOf(p))) did.left.set(folderOf(p), null);
        wrote();
        return true;
      },
      assets() {
        mine();
        if (!v.assets || !v.readBinary || !v.writeBinary) return null;
        pics = new Map(v.sigs); picLow.clear();
        for (const p of v.assets.keys()) picLow.add(p.toLowerCase());
        return Array.from(v.assets.keys());
      },
      assetSig: (p) => v.sigs && v.sigs.get(p),
      assetSize: (p) => +String((v.sigs && v.sigs.get(p)) || '').split(':').pop() || 0,
      readAsset(p) { mine(); return v.readBinary(p); },
      async writeAsset(p, bytes) {
        mine();
        if (v.assets.has(p) ? v.sigs.get(p) !== pics.get(p) : picLow.has(p.toLowerCase())) return false;
        try { await v.writeBinary(p, bytes); } catch (e) { if (/ENOSPC|Quota/i.test(e.name + e.message)) throw syncStop('이 기기에 저장하지 못해 멈췄습니다: ' + errText(e)); throw e; }
        assetBust.set(p, Date.now());
        pics.set(p, v.sigs.get(p)); picLow.add(p.toLowerCase());
        did.touched = true;
        return v.sigs.get(p) || true;
      },
      async removeAsset(p) {
        mine();
        if (!v.assets.has(p)) return true;
        if (v.sigs.get(p) !== pics.get(p)) return false;
        await v.removeAsset(p);
        picLow.delete(p.toLowerCase());
        if (!did.left.has(folderOf(p))) did.left.set(folderOf(p), null);
        did.touched = true;
        return true;
      },
      // 맞춘 뒤에 이 기기에서 또 바뀐 것이 있는지
      changed: () => Array.from(files).some(([p, f]) => (snap.has(p) ? f.content !== snap.get(p) : !welcome(p, f.content))) || Array.from(snap.keys()).some((p) => !files.has(p)) ||
        (!!v.sigs && !!v.assets && Array.from(v.assets.keys()).some((p) => v.sigs.get(p) !== pics.get(p)))
    };
  }
  // 다른 기기에서 폴더째 옮기거나 지웠으면: 비게 된 폴더를 치우고, 폴더의 색 · 아이콘 · 접어 둔 상태는 새 폴더로
  async function tidyFolders(v, left) {
    const all = new Map(), last = (p) => p.slice(p.lastIndexOf('/') + 1);
    for (const [from, to] of left) {
      for (let a = from, b = to; a; b = b && last(a) === last(b) ? folderOf(b) : null, a = folderOf(a)) if (!all.get(a)) all.set(a, b);        // ‘수학/1장’ → ‘Math/1장’ 이면 ‘수학’ 도 ‘Math’ 로
    }
    for (const [a, b] of Array.from(all).sort((x, y) => y[0].length - x[0].length)) {
      const inside = under(a);
      if ([files.keys(), v.assets ? v.assets.keys() : [], knownFolders(), v.unread ? v.unread.keys() : []].some((list) => Array.from(list).some(inside))) continue;
      try { const r = v.removeFolder && await v.removeFolder(a); if (r && r.removed === false) continue; } catch (e) { continue; }
      if (b && b !== a && !treeStyleOf(b, true)) moveTreeStyle(a, b, true);
      if (b && settings.collapsed.includes(a)) settings.collapsed = settings.collapsed.map((c) => (c === a ? b : c));
      moveKnownFolder(a, null);
    }
  }

  function syncNow({ quiet = false } = {}) {
    if (!syncOn()) { if (!quiet) { notice('동기화할 저장소를 먼저 정하세요: 설정 → 동기화', 5000); openSettings('sync'); } return Promise.resolve(null); }
    if (vault.kind === 'none') { if (!quiet) notice('열린 보관함이 없습니다.'); return Promise.resolve(null); }
    if (!quiet) syncLoud = true;                 // 저절로 하던 중에 눌렀으면 그 결과를 알려 준다
    if (!syncBusy) syncBusy = syncAlone().finally(() => { syncBusy = null; syncLoud = false; syncStatus = ''; renderStatus(); paintSync(); });
    if (!quiet) syncShow('동기화 중…');
    return syncBusy;
  }
  // 웹 앱을 탭 두 개로 열어 두었으면 한쪽에서만 (받은 것은 다른 탭도 곧 읽는다)
  function syncAlone() {
    if (!web || !navigator.locks) return syncRun();
    return navigator.locks.request('fluorite.sync', { ifAvailable: true }, (lock) => {
      if (lock) return syncRun();
      if (syncLoud) notice('다른 탭에서 동기화하고 있습니다.');
      return null;
    });
  }
  // 눌러서 하는 동기화는 어디까지 했는지 알림으로 보여 준다 (휴대폰에는 상태 표시줄이 없다)
  let syncToast = null, syncShownAt = 0;
  function syncShow(text) {
    syncStatus = text;
    if (syncLoud && !syncToast) syncToast = notice(text, 3600000);
    if (syncToast) syncToast.firstChild.textContent = text;
    if (Date.now() - syncShownAt < 200) return;
    syncShownAt = Date.now();
    renderStatus(); paintSync();
  }
  // 맞추다가 물어볼 것. 저절로 하던 중이면 창을 띄우는 대신 멈추고 알림으로 (눌러서 다시 하면 묻는다) → 고른 차례
  async function syncAsk(why, title, choices) {
    if (!syncLoud) throw syncStop(why, { ask: true });
    if (syncToast) syncToast.hidden = true;               // 휴대폰에서는 알림이 물음을 가린다
    const k = await askChoice(title, choices);
    if (syncToast) syncToast.hidden = false;
    if (k < 0 || choices[k].stop) throw syncStop(why, { quit: true });
    return k;
  }
  // 설정 창의 동기화 상태 – 통째로 다시 그리면 치던 토큰이 지워진다
  const syncState = () => (syncBusy ? syncStatus || '동기화 중…' : syncLastError ? '마지막 시도 실패: ' + syncLastError : syncOffline ? '인터넷에 연결되면 맞춥니다'
    : settings.syncLastAt ? '마지막 동기화: ' + formatDate(new Date(settings.syncLastAt), 'YYYY-MM-DD HH:mm') : '아직 동기화하지 않았습니다');
  function paintSync() {
    const s = document.querySelector('[data-sync="state"]'), b = document.querySelector('[data-sync="now"]');
    if (s) s.textContent = syncState();
    if (b) { b.textContent = syncBusy ? '동기화 중…' : '지금 동기화'; b.disabled = !!syncBusy; }
  }
  async function syncRun() {
    const v = vault, key = syncStateKey(), did = { touched: false, left: new Map() }, local = syncLocal(v, did);
    let r = null, err = null;
    syncStatus = '동기화 중…'; renderStatus(); paintSync();
    try {
      if (navigator.onLine === false) throw Object.assign(new Error('인터넷에 연결되어 있지 않습니다'), { status: 0 });
      if (syncStranger()) await syncAsk('다른 보관함과 맞추던 저장소입니다', '이 저장소는 다른 보관함과 맞추고 있습니다. “' + v.name + '” 보관함도 맞출까요?', [
        { text: '그만두기', icon: 'arrow-left', stop: true, note: '보관함마다 따로 맞추려면 설정 → 동기화에서 다른 저장소나 “저장소 안 폴더” 를 정하세요' },
        { text: '이 보관함도 맞추기', icon: 'refresh', note: '두 보관함의 노트가 한데 모입니다. 보관함 폴더를 옮겼거나 이름을 바꾼 것이라면 이것을 고르세요' }]);
      await rescan();                            // 다른 프로그램에서 고치고 옮긴 것까지
      if (vault !== v) return null;
      if (vaultLost) throw syncStop('보관함 폴더를 읽을 수 없습니다');
      await flushAll();
      if (!syncLive.has(key)) syncLive.set(key, new Map());
      const wifi = !(navigator.connection && navigator.connection.type === 'cellular');
      r = await FluoriteSync.run({
        request: syncRequest, repo: syncRepo(), branch: String(settings.syncBranch || '').trim(), dir: settings.syncDir || '', device: syncDevice(),
        local, live: syncLive.get(key), state: store.get(key, null), assets: settings.syncAssets !== false,
        merge: (base, ours, theirs) => {
          if ([base, ours, theirs].some((t) => t && FluoriteLock.isLocked(t))) return null;
          const m = FluoriteText.merge3(base, ours, theirs);
          return m.clean ? m.text : null;
        },
        confirmPublic: () => syncAsk('저장소가 누구나 볼 수 있게 공개(Public)되어 있습니다', '저장소가 공개(Public)되어 있어 노트를 누구나 볼 수 있습니다. 그래도 맞출까요?', [
          { text: '그만두기', icon: 'arrow-left', stop: true, note: 'GitHub 저장소의 Settings → General → Change visibility 에서 Private 로 바꾼 뒤 다시 하세요' },
          { text: '공개되어도 괜찮습니다', icon: 'globe', note: '모든 노트와 첨부가 인터넷에 공개됩니다' }]),
        confirmDeletes: async (n, total, here) => 1 === await syncAsk('파일을 한꺼번에 많이 지우게 되어 확인이 필요합니다', (here ? '이 기기에서' : '저장소에서') + ' 파일 ' + n + '개를 지우게 됩니다 (모두 ' + total + '개 가운데)', [
          { text: '지우지 않고 되돌려 놓기', icon: 'rotate', note: here ? '다른 기기에서 지운 것을 저장소에 다시 올립니다' : '이 기기에 없는 것을 저장소에서 다시 받습니다. 다른 폴더를 잘못 열었거나 파일을 옮겨 둔 것이라면 이것을 고르세요' },
          { text: n + '개 지우기', icon: 'trash', note: here ? '노트는 휴지통에 30일 동안 남습니다' : '다른 기기에서도 지워집니다' },
          { text: '그만두기', icon: 'arrow-left', stop: true }]),
        bigBytes: (wifi ? 200 : 20) * 1048576,
        confirmBig: async ({ up, down }) => {
          const size = (x) => x.count + '개 (' + Math.max(1, Math.round(x.bytes / 1048576)) + 'MB)';
          const k = await syncAsk('첨부 파일이 많아 확인이 필요합니다', '첨부 파일 ' + [up.count && size(up) + '를 올리', down.count && size(down) + '를 받'].filter(Boolean).join('고 ') + '게 됩니다', [
            { text: '모두 맞추기', icon: 'refresh', note: wifi ? '시간이 걸릴 수 있습니다. 도중에 멈춰도 다음에 이어서 합니다' : '지금 모바일 데이터를 쓰고 있습니다' },
            { text: '노트만 맞추기', icon: 'file', note: '첨부 파일은 맞추지 않습니다. 설정 → 동기화에서 다시 켤 수 있습니다' },
            { text: '그만두기', icon: 'arrow-left', stop: true }]);
          if (k === 1) { settings.syncAssets = false; saveSettings(); }
          return k === 0;
        },
        onState: (st) => store.set(key, st),
        onProgress: syncShow
      });
    } catch (e) { err = e; }
    if (r || (err && err.state)) store.set(key, r ? r.state : err.state);
    if (syncToast) { syncToast.remove(); syncToast = null; }
    if (did.touched && vault === v) {
      if (did.left.size) await tidyFolders(v, did.left);
      rebuildIndex(); memoMap.clear();
      if (current !== tab().path) activateTab(activeTab); else renderAll();
      if (editor.refresh) editor.refresh();
      if (sideState) renderSide();
      saveTabs();
    }
    syncOffline = !!err && err.status === 0;
    if (err) {
      if (vault !== v) return null;
      if (err.quit) notice('동기화를 멈췄습니다.', 2500);
      else if (syncLoud || (!syncOffline && err.message !== syncLastError)) {
        notice('동기화하지 못했습니다: ' + err.message, err.ask ? 20000 : 7000, err.ask ? { label: '확인하기', run: () => syncNow() } : undefined);
      }
      syncLastError = syncOffline ? '' : err.message;
      return null;
    }
    syncLastError = '';
    settings.syncLastAt = Date.now(); saveSettings();
    tellSync(r);
    syncDirty = vault === v && local.changed();
    if (r.again && syncRepeat < 3) { syncRepeat++; setTimeout(() => syncNow({ quiet: true }), 3000); } else { syncRepeat = 0; if (syncDirty) syncSoon(); }
    return r;
  }
  function tellSync(r) {
    const names = (list) => list.slice(0, 3).map(baseName).join(', ') + (list.length > 3 ? ' …' : '');
    const parts = [[r.down, '받음'], [r.up, '올림'], [r.moved, '이름 바꿈'], [r.merged.length, '합침'], [r.removedLocal, '지움(휴지통)'], [r.removedRemote, '저장소에서 지움']].filter(([n]) => n).map(([n, t]) => t + ' ' + n);
    if (r.conflicts.length) {
      const p = r.conflicts[0], stem = FluoriteSync.conflictStem(p) + ' (충돌 ', copy = Array.from(files.keys()).filter((k) => k.startsWith(stem)).sort().pop();
      notice('양쪽에서 같은 곳을 고친 파일 ' + r.conflicts.length + '개는 두 판을 모두 남겼습니다 (“(충돌 …)” 사본): ' + names(r.conflicts), 9000,
        files.has(p) && copy ? { label: '견줘 보기', run: () => { open(p); if (window.innerWidth < 700) open(copy); else openSide(copy); } } : undefined);
    } else if (syncLoud || r.down || r.removedLocal || r.merged.length) notice(parts.length ? '동기화했습니다: ' + parts.join(' · ') : '이미 맞춰져 있습니다.', 3000);       // 저절로 올리기만 한 것은 알리지 않는다
    // 맞추지 못한 것은 눌러서 했을 때와, 지난번과 달라졌을 때만
    const left = [];
    if (r.assetsOff) left.push('첨부 파일은 맞추지 않았습니다 (설정 → 동기화에서 켤 수 있습니다)');
    if (r.skipped.length) left.push('30MB 를 넘는 첨부 ' + r.skipped.length + '개는 GitHub 에 올릴 수 없어 그대로 두었습니다: ' + names(r.skipped));
    if (r.held.length) left.push('예전 판 Fluorite 가 저장소에서 지운 첨부 ' + r.held.length + '개를 이 기기에 남겨 두었습니다. 다른 기기의 앱도 업데이트하세요');
    if (r.failed.length) left.push('맞추지 못한 파일 ' + r.failed.length + '개: ' + r.failed.slice(0, 3).map(([p, why]) => baseName(p) + ' (' + errText(why) + ')').join(', '));
    const text = left.join('. ');
    if (text && (syncLoud || text !== syncTold)) notice(text + '.', 10000);
    syncTold = text;
  }

  // 저절로 맞추기: 켤 때 · 정한 간격마다 · 글쓰기를 멈추고 30초 뒤 · 앱을 떠날 때와 돌아올 때 · 인터넷이 다시 될 때
  var syncTimer = 0, syncEditT = 0, lastAutoSync = 0;
  var syncDirty = false;            // 아직 맞추지 않은, 이 기기에서 바뀐 것이 있다
  const autoSyncOn = () => syncOn() && settings.syncAuto !== false && vault.kind !== 'none' && !syncStranger();
  function scheduleAutoSync() {
    clearInterval(syncTimer); syncTimer = 0;
    if (!autoSyncOn()) return;
    const min = Math.max(1, +settings.syncInterval || 5);
    syncTimer = setInterval(() => { if (!document.hidden) autoSync(); }, min * 60000);
  }
  function autoSync(gap = 20000) {
    if (!autoSyncOn() || syncBusy || Date.now() - lastAutoSync < gap) return;
    lastAutoSync = Date.now();
    syncNow({ quiet: true });
  }
  function syncSoon() {
    syncDirty = true;
    if (syncBusy || !autoSyncOn() || settings.syncOnEdit === false) return;
    clearTimeout(syncEditT);
    syncEditT = setTimeout(autoSync, Math.max(30000, lastAutoSync + 60000 - Date.now()));
  }
  document.addEventListener('visibilitychange', () => autoSync(document.hidden && syncDirty ? 2000 : 20000));
  window.addEventListener('online', () => autoSync(2000));
  // PC 에서 창을 닫을 때: 방금 쓴 것을 마저 올린다 (잠깐만 기다린다)
  const syncLeft = () => autoSyncOn() && syncDirty && settings.syncOnEdit !== false && navigator.onLine !== false && !!nativeConfig.syncToken;
  const syncLast = () => Promise.race([syncNow({ quiet: true }), new Promise((res) => setTimeout(res, 8000))]);

  /* ------------------------------------------------------------------
   * 화면 나누기 – 오른쪽에 두 번째 노트 (교재 노트를 보며 정리 노트 쓰기)
   *   옆 창도 편집할 수 있다. 같은 노트를 양쪽에서 고쳐 내용이 갈라지지 않게, 주 창과 같은 노트면 읽기만
   * ------------------------------------------------------------------ */
  var sideState = settings.side && settings.side.path ? Object.assign({}, settings.side) : null;   // { path, mode: 'edit' | 'read', at: 처음 보여 줄 자리 }
  var sideEl = null, sideTimer = 0;            // var: 위쪽 함수들이 먼저 불러도 되게
  function saveSide() { settings.side = sideState ? { path: sideState.path, mode: sideState.mode } : null; saveSettings(); }
  function ensureSide() {
    if (sideEl) return sideEl;
    sideEl = document.createElement('section');
    sideEl.className = 'pane pane-side';
    sideEl.innerHTML = '<div class="side-head"><button class="side-name" title="다른 노트 고르기"></button>' +
      '<div class="side-acts"><button class="icon-btn" data-side="mode"></button>' +
      '<button class="icon-btn" data-side="swap" title="주 창과 바꾸기">' + flIcon('columns', 15) + '</button>' +
      '<button class="icon-btn" data-side="close" title="옆 창 닫기">' + flIcon('x', 15) + '</button></div></div>' +
      '<div class="side-body"><div class="sizer"><div class="editor-host side-editor"></div><article class="markdown-preview side-preview"></article><p class="side-note"></p></div></div>';
    el.view.appendChild(sideEl);
    sideEl.querySelector('.side-name').addEventListener('click', () => pickSide());
    sideEl.querySelector('.side-acts').addEventListener('click', (e) => {
      const b2 = e.target.closest('[data-side]'); if (!b2 || !sideState) return;
      if (b2.dataset.side === 'close') closeSide();
      else if (b2.dataset.side === 'swap') swapSide();
      else setSideMode(sideState.mode === 'edit' ? 'read' : 'edit');
    });
    const pv = sideEl.querySelector('.side-preview');
    sideEl.querySelector('.side-body').tabIndex = -1;            // 읽기 보기에서도 글쇠로 넘길 수 있게
    pv.addEventListener('click', (e) => previewClick(e, pv, sideState.path, renderSide, sideGo));
    sideEl.querySelector('.side-body').addEventListener('mousedown', (e) => { if (sideEditor && sideEditor.path) marginDown(e, e.currentTarget, sideEditor); });
    keepPlaceOf([sideEl.querySelector('.side-body')], [sideEl.querySelector('.sizer')], () => (sideState && !sideEl.hidden && !isShut(sideState.path) ? [sideState.path, sideState.mode, noteText(sideState.path)] : null), sidePlace, goSide);
    return sideEl;
  }
  // 옆 창 읽기 보기의 링크: 옆 창에서 연다 (Ctrl 은 주 창). [[#제목]] 은 그 노트 안에서
  function sideGo(href, e) {
    const hash = href.indexOf('#'), heading = hash < 0 ? '' : href.slice(hash + 1);
    if (!hash) { sideTo(heading); return; }
    const path = resolve(hash < 0 ? href : href.slice(0, hash));
    if (e.ctrlKey || e.metaKey || !path) { navigate(href); return; }
    openSide(path, sideState.mode);
    if (heading) sideTo(heading); else sideEl.querySelector('.side-body').scrollTop = 0;
  }
  // 옆 창의 노트에서 그 제목 · ^블록 으로
  function sideTo(heading) {
    const path = sideState && sideState.path, block = /^\^([\w-]+)/.exec(heading);
    const hd = block ? null : headingsOf(path).find((o) => normName(o.text) === normName(heading));
    const line = block ? noteText(path).split('\n').findIndex((l) => new RegExp('\\s\\^' + block[1] + '\\s*$').test(l)) : hd ? hd.line : -1;
    if (line < 0) return;
    if (sideEditor && sideEditor.path === path) { sideEditor.scrollToLine(line, true); if (!touchScreen()) sideEditor.focus(); return; }
    const body = sideEl.querySelector('.side-body');
    body.scrollTo({ top: Math.max(0, previewTopFor(line, sideEl.querySelector('.side-preview'), body) - 16), behavior: 'smooth' });
  }
  // 보기를 바꿔도 보던 줄이 그대로 있고, 그 창에서 이어서 쓴다
  function setSideMode(mode) {
    if (!sideState || sideState.mode === mode) return;
    const at = sidePlace();
    sideState.mode = mode; saveSide(); renderSide();
    if (!touchScreen()) { if (sideEditor && sideEditor.path) sideEditor.focus(); else sideEl.querySelector('.side-body').focus({ preventScroll: true }); }
    requestAnimationFrame(() => { if (at && sideState) goSide(at); });
  }
  // 옆 창에서 보던 자리 – 주 창의 placeNow · goPlace 와 같은 모양이라 두 창을 바꿀 때 서로 넘겨준다
  function sidePlace() {
    if (!sideState || !sideEl || sideEl.hidden) return null;
    const body = sideEl.querySelector('.side-body'), e = body.scrollTop, E = sideEditor && sideEditor.path ? sideEditor : null;
    return { e, a: E ? E.anchor(body) : null, s: E ? null : e < 4 ? 'top' : previewSpot(e, sideEl.querySelector('.side-preview'), body), c: E ? E.view.state.selection.main.head : null };
  }
  function goSide({ e = 0, a = null, s = null }) {
    const body = sideEl.querySelector('.side-body'), pv = sideEl.querySelector('.side-preview');
    holding.delete(body);
    if (e < 4) body.scrollTop = 0;
    else if (!pv.hidden) holdScroll(body, () => (s ? previewTopOf(s, shownBlocks(pv), body) : a ? previewTopFor(a.line, pv, body) - a.top : 0));
    else if (sideEditor && sideEditor.path) { if (a) sideEditor.restoreAnchor(a, body); else if (s) sideEditor.showSpot(s, body); }
  }
  function ensureSideEditor() {
    if (sideEditor) return sideEditor;
    sideEditor = editorLib.create(Object.assign({}, editorOpts, {
      parent: sideEl.querySelector('.side-editor'),
      placeholder: '',
      onChange: (path, text) => edited(path, text, editor),          // 주 편집기에 남은 그 노트 상태도 맞춘다
      onFiles: (list, pos, pasted) => attachFiles(list, pos, pasted, sideEditor),
      // 링크 · 제목 후보 · 그림은 옆 창의 노트를 기준으로
      onLink: (link) => { if (link.type === 'internal' && link.target.startsWith('#')) sideTo(link.target.slice(1)); else editorOpts.onLink(link); },
      noteHeadings: (name) => headingsOf(name ? resolve(name) : sideEditor.path),
      noteBlocks: (name) => blocksOf(name ? resolve(name) : sideEditor.path)
    }, Object.fromEntries(['resolveImage', 'renderEmbed', 'renderInline', 'renderBlock'].map((k) => [k, (...a) => within(sideState && sideState.path, () => editorOpts[k](...a))]))));
    sideEditor.setOptions(editorSettings());
    sideEditor.setLivePreview(settings.livePreview !== false);
    sideEditor.setAutoPair(settings.autoPair !== false);
    return sideEditor;
  }
  function scheduleSide() { clearTimeout(sideTimer); sideTimer = setTimeout(() => { if (sideState && (sideState.mode === 'read' || sideState.path === current)) renderSide(); }, 200); }
  function renderSide() {
    const on = !!(sideState && files.has(sideState.path));
    if (!on && sideState) { sideState = null; saveSide(); }
    el.view.classList.toggle('has-side', on);
    if (!on) { if (sideEl) sideEl.hidden = true; usePane(false); return; }
    ensureSide().hidden = false;
    const path = sideState.path, same = path === current;
    const locked = isLockedNote(path) && !unlocked.has(path);
    const mode = same || locked ? 'read' : sideState.mode;
    sideEl.querySelector('.side-name').textContent = baseName(path);
    const mb = sideEl.querySelector('[data-side="mode"]');
    mb.innerHTML = flIcon(sideState.mode === 'edit' ? 'book' : 'pencil', 15);
    mb.title = sideState.mode === 'edit' ? '읽기 보기로' : '편집 보기로';
    mb.disabled = same || locked;
    const note = sideEl.querySelector('.side-note');
    note.innerHTML = locked ? flIcon('lock', 14) + '<span>잠긴 노트입니다. 주 창에서 열어 비밀번호를 넣으세요.</span>' : same ? '<span>주 창과 같은 노트라 여기서는 읽기만 합니다.</span>' : '';
    note.classList.toggle('locked-msg', !!locked);
    note.hidden = !note.textContent;
    const host = sideEl.querySelector('.side-editor'), pv = sideEl.querySelector('.side-preview');
    if (mode === 'edit') {
      host.hidden = false; pv.hidden = true;
      const se = ensureSideEditor();
      if (se.path !== path) se.open(path, noteText(path), sideState.at ? sideState.at.c : null);
    } else {
      host.hidden = true; pv.hidden = false;
      if (sideEditor && sideEditor.path) sideEditor.close();
      if (locked) { pv.innerHTML = ''; return; }
      const text = noteText(path);
      within(path, () => pv.replaceChildren(sanitizeTemplate(md.render(text, { resolve: linkResolve, embed: renderEmbed, properties: settings.propertiesView || 'visible' })).content));
      pv.classList.toggle('is-long', pv.childElementCount > 300);
      dressPreview(pv);
      warmCode(text).then((changed) => { if (changed && sideState && sideState.path === path) renderSide(); });
    }
    if (sideState.at) { const at = sideState.at; sideState.at = null; goSide(at); }          // 앱을 다시 켰을 때 · 주 창과 바꿨을 때
  }
  function openSide(path, mode) {
    if (!path || !files.has(path)) return;
    if (tooNarrow()) return;
    sideState = { path, mode: mode || (sideState && sideState.mode) || 'edit' };
    saveSide(); renderSide();
  }
  function closeSide() {
    const here = inSide;
    if (sideEditor && sideEditor.path) sideEditor.close();
    sideState = null; saveSide(); renderSide();
    if (here && editorVisible() && !touchScreen()) editor.focus();       // 쓰던 창이 닫혔으면 주 창에서 이어서
  }
  function swapSide() {
    if (!sideState || !current) return;
    const other = current, next = sideState.path, mine = placeNow(), theirs = sidePlace();
    sideState.path = other; saveSide();
    if (sideEditor && sideEditor.path) sideEditor.close();
    if (theirs) scrollMemo.set(next, theirs);
    open(next);
    sideState.at = mine;
    renderSide();
  }
  function tooNarrow() {
    if (window.innerWidth >= 700) return false;
    notice('화면이 좁아 나란히 볼 수 없습니다. 가로로 돌리거나 더 넓은 화면에서 쓰세요.', 4000);
    return true;
  }
  function pickSide() {
    if (tooNarrow()) return;                 // 노트를 고른 뒤가 아니라 고르기 전에 알린다
    modal.open({
      placeholder: '옆에 열 노트…',
      emptyText: '노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '옆에 열기'], ['esc', '닫기']],
      items: (q) => recentPaths().filter((p) => !isExcluded(p) && (!q.trim() || fuzzy(q, baseName(p)))).slice(0, 60)
        .map((p) => ({ html: esc(baseName(p)), note: folderOf(p) ? esc(folderOf(p)) + ' /' : '', icon: 'columns', run: () => openSide(p) }))
    });
  }

  /* ------------------------------------------------------------------
   * 잠금 노트 – js/lock.js (PBKDF2 + AES-256-GCM)
   *   파일 · 동기화 · 노트 기록에는 늘 암호문만. 평문은 연 동안 이 기기 메모리(unlocked)에만 둔다
   * ------------------------------------------------------------------ */
  var unlocked = new Map();       // 경로 → { plain, ctx, f, path, dirty, job, timer }   (var: 위쪽 함수들이 먼저 불러도 되게)
  var sideEditor = null;          // 화면 나누기의 두 번째 편집기 (아래에서 만든다)
  var lockEl = null;              // 잠금 화면 (showLockScreen)
  function isLockedNote(path) { const f = files.get(path); return !!(f && window.FluoriteLock && FluoriteLock.isLocked(f.content)); }
  // 화면에 보일 노트 글 (열어 둔 잠금 노트는 평문, 그 밖에는 파일 내용)
  function noteText(path) { const u = unlocked.get(path); if (u) return u.plain; const f = files.get(path); return f ? f.content : ''; }
  // 노트 글을 앱 안에서 바꿀 때 (체크 상자 등) – 잠금 노트면 다시 암호화해서 저장
  function setNoteText(path, text) {
    if (!unlocked.has(path)) { setContent(path, text); return; }
    editor.replaceText(path, text); if (sideEditor) sideEditor.replaceText(path, text);
    lockedEdit(path, text);
  }
  const keepOpen = (path, plain, ctx) => { const u = { plain, ctx, f: files.get(path), path, dirty: false, job: null, timer: 0 }; unlocked.set(path, u); return u; };
  const sealing = new Set();      // 다시 암호화하는 중인 노트 – 그사이 화면에서 잠가도 마저 저장한다
  function lockedEdit(path, text) {
    const u = unlocked.get(path);
    if (!u) return;
    u.plain = text; u.dirty = true;
    clearTimeout(u.timer);
    u.timer = setTimeout(() => seal(u), 150);
  }
  // 고친 잠금 노트를 다시 암호화해 저장할 글로 만든다
  function seal(u) {
    clearTimeout(u.timer);
    if (u.job || !u.dirty) return u.job || Promise.resolve();
    sealing.add(u);
    u.job = (async () => {
      try {
        for (;;) {
          const plain = u.plain, ctx = u.ctx, text = await FluoriteLock.reseal(plain, ctx);
          if (u.plain !== plain || u.ctx !== ctx) continue;        // 그사이 더 썼거나 비밀번호를 바꿨다
          const path = files.get(u.path) === u.f ? u.path : (Array.from(files).find(([, f]) => f === u.f) || [])[0];
          u.dirty = false;
          if (path == null) return;                                // 지운 노트
          u.f.content = text; u.f.mtime = Date.now(); stamp(u.f);
          scheduleSave(path, 50);
          return;
        }
      } catch (e) { notice('잠금 노트를 암호화하지 못했습니다: ' + errText(e), 6000); }
      finally { u.job = null; sealing.delete(u); }
    })();
    return u.job;
  }
  const sealAll = () => Promise.all([...new Set([...unlocked.values(), ...sealing])].map(seal));
  // 비밀번호 묻기 – { confirm: 두 번 넣기 } → Promise<문자열 | null>
  function askPassword({ title, text, confirm = false, okLabel = '확인' }) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'lock-dialog-wrap';
      box.innerHTML = '<form class="lock-dialog" role="dialog" aria-label="' + escAttr(title) + '"><h3><span class="lock-dialog-icon">' + flIcon('lock', 16) + '</span>' + esc(title) + '</h3>' +
        (text ? '<p class="lock-dialog-text">' + text + '</p>' : '') +
        '<input type="password" class="text-input" name="p1" autocomplete="new-password" placeholder="비밀번호" required>' +
        (confirm ? '<input type="password" class="text-input" name="p2" autocomplete="new-password" placeholder="비밀번호 한 번 더" required>' : '') +
        '<p class="lock-dialog-err" role="alert"></p><div class="lock-dialog-btns"><button type="button" class="mod-button" data-x>취소</button><button type="submit" class="mod-button mod-cta">' + esc(okLabel) + '</button></div></form>';
      const form = box.querySelector('form'), err = box.querySelector('.lock-dialog-err');
      const done = (v) => { document.removeEventListener('keydown', onKey, true); box.remove(); leaveLayer(box); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const a = form.p1.value, b2 = confirm ? form.p2.value : a;
        if (a.length < 4) { err.textContent = '비밀번호는 4글자 이상으로 정하세요.'; return; }
        if (a !== b2) { err.textContent = '두 비밀번호가 다릅니다.'; return; }
        done(a);
      });
      box.querySelector('[data-x]').addEventListener('click', () => done(null));
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(box);
      enterLayer(box, form.p1);
    });
  }
  async function lockNote() {
    if (!current || !window.FluoriteLock) return;
    if (isLockedNote(current)) { notice('이미 잠긴 노트입니다.', 2000); return; }
    const f = files.get(current);
    const pw = await askPassword({ title: '노트 잠그기', confirm: true, okLabel: '잠그기',
      text: '이 노트를 비밀번호로 암호화합니다. <b>비밀번호를 잊으면 아무도 되살릴 수 없습니다.</b> 노트 기록에 남은 예전 판도 지웁니다.' });
    if (!pw) return;
    const plain = f.content;
    const { text, ctx } = await FluoriteLock.lock(plain, pw);
    const path = (Array.from(files).find(([, g]) => g === f) || [])[0];
    if (path == null || isLockedNote(path)) return;
    const now = f.content;                      // 잠그는 동안 더 쓴 글
    f.content = text; f.mtime = Date.now(); stamp(f);
    const u = keepOpen(path, now, ctx);         // 잠근 뒤에도 이번에는 계속 쓸 수 있게
    u.dirty = now !== plain;
    scheduleSave(path, 0);
    await noteHistory.purge(path);              // 평문이 담긴 예전 판을 남기지 않는다
    const ok = await flushAll();
    renderTree(); renderStatus();
    if (ok) notice('노트를 잠갔습니다. 다시 열 때 비밀번호를 묻습니다.' + (syncOn() ? ' (이미 동기화한 예전 판은 GitHub 저장소 기록에 남아 있습니다)' : ''), 6000);
  }
  async function unlockForever() {
    if (!current || !unlocked.has(current)) { notice('먼저 노트를 열어(비밀번호) 주세요.', 2500); return; }
    const u = unlocked.get(current);
    confirmAsk('“' + baseName(u.path) + '” 의 잠금을 풀까요? 다시 평범한 노트로 저장됩니다.', '잠금 풀기', async () => {
      await seal(u);
      const path = u.path;
      if (unlocked.get(path) !== u) return;
      clearTimeout(u.timer); u.dirty = false;
      unlocked.delete(path);
      u.f.content = u.plain; u.f.mtime = Date.now(); stamp(u.f);
      editor.forget(path); activateTab(activeTab); renderTree();
      if (await flush(path)) notice('잠금을 풀었습니다.', 2500);
    }, 'unlock');
  }
  async function changeLockPassword() {
    if (!current || !unlocked.has(current)) { notice('먼저 노트를 열어(비밀번호) 주세요.', 2500); return; }
    const u = unlocked.get(current);
    const pw = await askPassword({ title: '비밀번호 바꾸기', confirm: true, okLabel: '바꾸기', text: '새 비밀번호를 정하세요.' });
    if (!pw || unlocked.get(u.path) !== u) return;
    const { ctx } = await FluoriteLock.lock('', pw);        // 새 열쇠
    if (unlocked.get(u.path) !== u) return;
    u.ctx = ctx; u.dirty = true;
    await seal(u);
    if (await flushAll()) notice('비밀번호를 바꿨습니다.', 2500);
  }
  function relockAll(quiet) {
    if (!unlocked.size) return;
    for (const [p, u] of unlocked) { seal(u); editor.forget(p); if (sideEditor) sideEditor.forget(p); }       // 방금 고친 것은 마저 암호화해 저장한다
    unlocked.clear();
    if (historyBox && historyBox._secret) { closeHistory(); historyBox.querySelector('.history-body').innerHTML = ''; historyBox._list = []; }        // 풀어서 보이던 옛 판도 닫는다
    if (current) activateTab(activeTab);
    if (sideState) renderSide();
    if (!quiet) notice('잠금 노트를 모두 다시 잠갔습니다.', 2000);
  }
  // 앱을 5분 넘게 떠나 있으면 열어 둔 잠금 노트를 다시 잠근다
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 5 * 60000) relockAll(true);
  });
  // 잠금 화면 (노트 자리에)
  function showLockScreen(path) {
    if (!lockEl) {
      lockEl = document.createElement('div');
      lockEl.className = 'lock-screen';
      lockEl.innerHTML = '<form class="lock-card"><div class="lock-icon">' + flIcon('lock', 30) + '</div><h2 class="lock-name"></h2><p class="lock-sub">잠긴 노트입니다. 비밀번호를 넣으세요.</p>' +
        '<input type="password" class="text-input lock-input" autocomplete="current-password" placeholder="비밀번호" aria-label="비밀번호">' +
        '<p class="lock-err" role="alert"></p><button type="submit" class="mod-button mod-cta">열기</button></form>';
      el.view.appendChild(lockEl);
      lockEl.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = files.get(lockEl.dataset.path), inp = lockEl.querySelector('.lock-input'), err = lockEl.querySelector('.lock-err');
        if (!f || !inp.value) return;
        err.textContent = '여는 중…';
        try {
          let text, got;
          do { text = f.content; got = await FluoriteLock.unlock(text, inp.value); } while (f.content !== text);      // 푸는 동안 동기화로 바뀌었으면 새 글을 다시 푼다
          const p = (Array.from(files).find(([, g]) => g === f) || [])[0];        // 푸는 동안 이름을 바꿨을 수 있다
          if (p == null) return;
          keepOpen(p, got.plain, got.ctx);
          inp.value = ''; err.textContent = '';
          editor.forget(p);
          if (current === p) activateTab(activeTab);
          if (sideState) renderSide();
        } catch (ex) { err.textContent = ex.message; inp.select(); }
      });
    }
    if (lockEl.dataset.path !== path) lockEl.querySelector('.lock-input').value = '';        // 다른 노트에 넣던 비밀번호를 남기지 않는다
    lockEl.dataset.path = path;
    lockEl.querySelector('.lock-name').textContent = baseName(path);
    lockEl.querySelector('.lock-err').textContent = '';
    lockEl.hidden = false;
    setTimeout(() => { if (!lockEl.hidden) lockEl.querySelector('.lock-input').focus(); }, 0);
  }
  function hideLockScreen() { if (lockEl) lockEl.hidden = true; }

  // 손글씨 창 – 초점을 창으로 옮기고(휴대폰은 자판도 내려간다) 닫으면 돌려준다
  function openInk(opts) {
    const box = FluoriteInk.open(Object.assign({ onClose: () => leaveLayer(box) }, opts)).element;
    enterLayer(box);
  }
  /* 손글씨 블록 – 그린 것을 PNG(획 정보 포함)로 첨부하고 ![[손글씨 ….png]] 를 넣는다 */
  const toEdit = () => { if (!canEdit()) setMode(settings.lastEditMode && settings.lastEditMode !== 'read' ? settings.lastEditMode : 'split'); };
  /* 그림 · 파일 넣기 – 휴대폰에서는 갤러리 · 카메라에서 고른다. 부를 때의 노트와 커서 자리(표 칸이면 그 칸)에 넣는다 */
  function pickAttach() {
    if (!canAttach()) return;
    const cell = activeCell(); if (!cell) toEdit();
    const E = ed(), path = E === editor ? current : E.path, pos = E.view.state.selection.main.head, before = noteText(path), input = document.createElement('input');
    Object.assign(input, { type: 'file', multiple: true, accept: 'image/*,application/pdf,audio/*,video/*', hidden: true });
    document.body.append(input);                                // 문서에 붙어 있지 않으면 고른 것을 알려 주지 않는 iPhone 이 있다
    input.addEventListener('cancel', () => input.remove());
    input.addEventListener('change', () => { const list = Array.from(input.files || []); input.remove(); if (list.length) attachFiles(list, pos, false, E, { own: true, cell, path, before, shrink: touchScreen() }); });
    input.click();
  }
  function newInk() {
    if (!canAttach()) return;
    toEdit();
    const E = ed(), pos = E.view.state.selection.main.head;
    openInk({
      title: '손글씨 넣기',
      onCancel: () => { if (!touchScreen()) E.focus(); },
      onSave: async (bytes) => {
        const d = new Date(), z = (n) => String(n).padStart(2, '0');
        const name = '손글씨 ' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds()) + '.png';
        await attachFiles([new File([bytes], name, { type: 'image/png' })], Math.min(pos, E.view.state.doc.length), false, E, { own: true });
      }
    });
  }
  // 손글씨 그림(경로)을 다시 그리기 창으로 연다. 손글씨가 아닌 그림이면 false
  async function editInk(path) {
    if (!path || !vault.readBinary || !vault.writeBinary) return false;
    const data = await vault.readBinary(path);
    const ink = data && FluoriteInk.read(data);
    if (!ink) return false;
    openInk({
      ink, title: '손글씨 고치기 – ' + path.split('/').pop(),
      onSave: async (bytes) => {
        try { await vault.writeBinary(path, bytes); } catch (e) { notice('저장하지 못했습니다: ' + errText(e), 6000); return; }
        assetBust.set(path, Date.now());
        syncSoon();
        memoMap.clear(); renderPreview(); editor.refresh();
        notice('손글씨를 고쳤습니다.', 1500);
      }
    });
    return true;
  }
  async function editInkAtCursor() {
    const v = ed().view, head = v.state.selection.main.head, line = v.state.doc.lineAt(head);
    const re = /!\[\[([^\]|#]+\.png)(?:[|#][^\]]*)?\]\]|!\[[^\]]*\]\(<?([^)>]+\.png)>?\)/gi;
    let m, best = null;
    while ((m = re.exec(line.text))) { best = best || m; if (head - line.from >= m.index && head - line.from <= m.index + m[0].length) { best = m; break; } }
    const link = best && (best[1] || best[2]);
    if (!link || !(await editInk(within(edPath(), () => findAsset(link))))) notice('커서가 있는 줄에 손글씨 그림이 없습니다.', 2500);
  }

  // LaTeX(.tex) – Overleaf 에 올려 XeLaTeX 로 컴파일. 그림이 있으면 .tex 와 그림을 묶은 .zip (Overleaf “Upload Project” 로 바로)
  async function exportTEX() {
    try {
      const name = baseName(current);
      const env = { resolve };
      const tokens = mdExport.parse(exportText(current), env);
      const embed = (target) => {
        const hash = target.indexOf('#');
        const path = resolve(hash < 0 ? target : target.slice(0, hash));
        if (!path) return null;
        if (isLockedNote(path) && !unlocked.has(path)) return null;
        let text = noteText(path);
        if (hash >= 0) text = sectionOf(text, target.slice(hash + 1));
        const e = { resolve };
        return { tokens: mdExport.parse(text, e), env: e };
      };
      const urls = [];
      (function walk(list) { for (const t of list || []) { if (t.type === 'image') urls.push(t.attrGet('src') || ''); else if (/^html_/.test(t.type)) t.content.replace(/<img\b[^>]*?\ssrc\s*=\s*["']?(https?:[^"'\s>]+)/gi, (m, u) => urls.push(u)); walk(t.children); } })(tokens);
      const web = await webPictures(urls.filter((u) => /^https?:/i.test(u)));
      const scope = FluoriteSyntax.calcScope(exportText(current));
      const r = FluoriteTex.toLatex(tokens, env, { title: name, find: findAsset, web: (u) => web.has(u), embed, captions: settings.imageCaption !== false, breaks: !!settings.breaks, macros: FluoriteSyntax.vaultMacroDefs ? FluoriteSyntax.vaultMacroDefs() : null,
        answer: settings.mathCalc === false ? null : (tex) => FluoriteSyntax.calcSuffix(tex, scope), pu: FluoriteHwp.puToLatex,
        // 화면에서 그려 보아 잘못 쓴 수식과 KaTeX 가 모르는 명령을 가려낸다 (그대로 옮기면 컴파일이 멈춘다)
        check: (tex, display) => FluoriteTex.readCheck(FluoriteSyntax.renderTex(tex, display)),
        color: (css) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = '#000'; c.fillStyle = css; return c.fillStyle; } });
      // 글에서 부르는 그림: 보관함의 파일은 LaTeX 가 여는 형식으로, 다이어그램 · 함수 그래프는 그려서
      const found = [], missing = [];
      let tex = r.tex;
      for (const f of r.files) {
        let src = f.src && (/^data:/i.test(f.src) ? f.src : findAsset(f.src)), w = 0;
        if (f.fence) {
          const img = (/<img\b[^>]*>/.exec(await exportDiagrams(sanitize(mdExport.render(f.fence)), true)) || [''])[0];
          src = (/\ssrc="(data:image\/png[^"]+)"/.exec(img) || [])[1]; w = +(/\swidth="(\d+)"/.exec(img) || [])[1] || 0;
        }
        const pdf = src && /\.pdf$/i.test(src), data = pdf ? await vault.readBinary(src).catch(() => null) : null;
        const pic = pdf ? data && { data } : f.src && web.has(f.src) ? await docPicture(web.get(f.src).data, web.get(f.src).type, ['png', 'jpg']).catch(() => null) : src && await loadDocPicture(src, ['png', 'jpg']);
        if (!pic) { missing.push(f.name); continue; }
        found.push({ name: f.name, data: pic.data });
        // 크기를 적지 않은 그림은 화면에서와 같은 크기로 (1px = 1/96 인치)
        w = w || pic.w;
        if (w) tex = tex.split('[max width=').map((part, i) => (i && part.slice(part.indexOf(']') + 1).startsWith('{' + f.name + '}') ? '[width=' + Math.round(w * 7.5) / 10 + 'bp, max width=' : i ? '[max width=' : '') + part).join('');
      }
      if (!found.length) {
        download(name + '.tex', tex, 'application/x-tex;charset=utf-8');
        if (missing.length) notice('그림 ' + missing.length + '개는 Overleaf 에 따로 올려 주세요: ' + missing.join(', '), 7000);
        return;
      }
      const entries = [{ name: 'main.tex', data: tex }].concat(found);
      saveBinary(name + ' (LaTeX).zip', FluoriteHwp.zip(entries), 'application/zip', (where) => notice('LaTeX 파일과 그림 ' + found.length + '개를 묶어 저장했습니다' + (where ? ': ' + where : '') + '. Overleaf → New Project → Upload Project 로 올리고 Compiler 를 XeLaTeX 로 고르세요.' + (missing.length ? ' 찾지 못한 그림 ' + missing.length + '개는 따로 올려 주세요: ' + missing.join(', ') : ''), 8000));
    } catch (e) { notice('LaTeX 로 저장하지 못했습니다: ' + errText(e), 6000); }
  }
  async function exportHWPX() {
    try {
      const { name, html, list } = await documentSource(['png', 'jpg', 'gif', 'bmp']);
      const r = FluoriteHwp.build(html, { title: name, pictures: list });
      const extra = (r.failed.length ? ' · 수식 ' + r.failed.length + '개는 한글 수식으로 바꾸지 못해 LaTeX 글자로 넣었습니다' : '') +
        (r.missing ? ' · 그림 ' + r.missing + '개는 읽지 못해 [그림: 이름] 으로 자리만 표시했습니다. 한글에서 넣어 주세요' : '');
      saveBinary(name + '.hwpx', r.bytes, 'application/hwp+zip', (where) => notice('한글 문서로 저장했습니다' + (where ? ': ' + where : '') + extra, 6000));
    } catch (e) { notice('한글 문서로 저장하지 못했습니다: ' + errText(e), 6000); }
  }
  // 커서가 있는 $수식$(또는 고른 LaTeX)을 한글 수식 편집기 문법으로 바꿔 복사한다
  function copyHwpEquation() {
    const view = ed().view;
    if (!view) return;
    const sel = view.state.selection.main;
    let tex = view.state.sliceDoc(sel.from, sel.to);
    if (!tex.trim()) {
      const doc = view.state.doc.toString(), pos = sel.head, re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
      let m;
      while ((m = re.exec(doc))) { if (m.index <= pos && pos <= m.index + m[0].length) { tex = m[1] || m[2]; break; } }
    }
    tex = tex.trim().replace(/^\$\$?|\$\$?$/g, '').trim();
    if (!tex) { notice('수식($…$) 안에 커서를 두거나 LaTeX 를 고르세요.'); return; }
    let script;
    try {
      const drawn = document.createElement('div');       // 규칙에 없는 명령(보관함 매크로 등)은 그려 놓은 수식에서 읽는다
      drawn.innerHTML = FluoriteSyntax.renderTex(tex, false) || '';
      script = FluoriteHwp.equationScript(tex, drawn).trim();
    } catch (e) { notice('한글 수식으로 바꾸지 못했습니다: ' + errText(e), 5000); return; }
    copyText(script).then(() => notice('한글 수식을 복사했습니다: ' + script, 5000), (e) => notice(e.message));
  }
  // 글을 클립보드에. 브라우저가 클립보드 기능을 막거나 모르면 예전 방식(숨은 칸을 골라 복사)으로
  function copyText(text) {
    const old = () => {
      const was = document.activeElement, t = h('textarea', { readonly: 'readonly', 'aria-hidden': 'true', style: 'position:fixed;top:0;left:0;opacity:0' });
      t.value = text; document.body.appendChild(t); t.focus({ preventScroll: true }); t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* 막힘 */ }
      t.remove();
      if (was && was.focus) was.focus({ preventScroll: true });
      if (!ok) throw new Error('브라우저가 복사를 막아 클립보드에 넣지 못했습니다');
    };
    return navigator.clipboard ? navigator.clipboard.writeText(text).catch(old) : new Promise((res) => { old(); res(); });
  }
  // 아이폰 홈 화면 앱에서는 a[download] 가 잘 안 되므로 공유 시트(파일에 저장 등)를 먼저 쓴다
  function webShare(name, data, type) {
    if (!web || !navigator.canShare || !/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) || !('ontouchend' in document)) return null;
    const file = new File([data], name, { type });
    if (!navigator.canShare({ files: [file] })) return null;
    return navigator.share({ files: [file] });
  }
  function saveBinary(name, bytes, type, done) {
    const sh = webShare(name, bytes, type);
    if (sh) { sh.then(() => done(''), (e) => { if (e && e.name === 'AbortError') return; anchorSave(name, new Blob([bytes], { type })); done(''); }); return; }
    if (mobile && vault.kind === 'mobile') {
      const rel = '내보내기/' + name;
      vault.writeBinary(rel, bytes).then(() => done(vault.where + '/' + rel), (e) => notice('저장하지 못했습니다: ' + errText(e), 6000));
      return;
    }
    if (native) { native.saveFile(name, bytes).then((saved) => { if (saved) done(saved); }).catch((e) => notice('저장하지 못했습니다: ' + errText(e), 6000)); return; }
    anchorSave(name, new Blob([bytes], { type }));
    done('');
  }
  function anchorSave(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function exportHTML() {
    const name = baseName(current);
    try { download(name + '.html', await htmlDocument({ alone: true }), 'text/html;charset=utf-8'); }
    catch (e) { notice('HTML 파일로 내보내지 못했습니다: ' + errText(e), 6000); }
  }
  function exportMD() { download(baseName(current) + '.md', noteText(current), 'text/markdown;charset=utf-8'); }
  function copyHTML() {
    const html = sanitize(mdExport.render(noteText(current), { resolve, embed: renderEmbed })), whole = embedAssets(html), clip = navigator.clipboard;
    // 그림을 읽는 동안 기다리면 Safari 는 복사를 막는다 – 그림이 없으면 바로, 있으면 나중에 채우는 항목으로
    (!/data-asset=/.test(html) ? copyText(html) : clip && window.ClipboardItem && IS_IOS ? clip.write([new ClipboardItem({ 'text/plain': whole.then((h) => new Blob([h], { type: 'text/plain' })) })]) : whole.then(copyText))
      .then(() => notice('HTML 을 클립보드에 복사했습니다.'), (e) => notice('HTML 을 복사하지 못했습니다: ' + e.message, 5000));
  }
  async function printNote() {
    const was = settings.mode, path = current, until = Date.now() + 6000, wait = (ms) => new Promise((res) => setTimeout(res, ms));
    if (was !== 'read') setMode('read');
    // 종이에는 밝은 테마로 (어두운 테마의 다이어그램 · 코드 색은 흰 종이에서 까맣거나 흐렸다)
    const dark = document.documentElement.dataset.theme !== 'light';
    if (dark) { document.documentElement.dataset.theme = 'light'; redrawMermaid(); }
    // 코드 색 · 다이어그램 · 그림을 다 그린 뒤에 (바로 찍으면 다이어그램이 원문으로 나왔다)
    await Promise.race([warmCode(noteText(path)), wait(3000)]);
    await wait(60);
    const undone = () => $$('.fl-mermaid, img', el.preview).some((n) => (n.tagName === 'IMG' ? !n.complete : !n.matches('.is-drawn') && !n.querySelector('.fl-mermaid-error')));
    while (undone() && Date.now() < until) await wait(80);
    // 인쇄하고 나면 보던 테마 · 보기로
    const back = () => { if (dark) applyTheme(); if (was !== 'read' && settings.mode === 'read' && current === path) setMode(was); };
    if (current !== path) { back(); return; }
    window.addEventListener('afterprint', back, { once: true });
    window.print();
  }
  window.addEventListener('beforeprint', () => { if (current) el.previewPane.classList.toggle('is-same-title', exportText(current) !== noteText(current)); });

  /* ------------------------------------------------------------------
   * 설정 창 (Ctrl+,)
   * ------------------------------------------------------------------ */
  const ACCENTS = [
    ['green', '형석 그린', 152], ['teal', '형석 청록', 176], ['blue', '형석 파랑', 212],
    ['violet', '형석 보라', 262], ['pink', '형석 분홍', 330], ['yellow', '형석 노랑', 44]
  ];
  const DEFAULT_TEXT_FONT = '"Segoe UI", -apple-system, BlinkMacSystemFont, "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "맑은 고딕", sans-serif';
  // 끝의 monospace 는 한국어 Windows 에서 굴림체가 되어 \ 가 ₩ 로 보인다 → 그 앞에 맑은 고딕을 둔다
  const DEFAULT_MONO_FONT = 'ui-monospace, "Cascadia Mono", "D2Coding", Consolas, "SF Mono", Menlo, "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", monospace';
  const quoteFont = (name) => name.split(',').map((f) => f.trim()).filter(Boolean).map((f) => (/^["']|^[a-z-]+$/.test(f) ? f : '"' + f + '"')).join(', ');

  // 모양·편집기 설정을 화면에 반영
  function applySettings() {
    applyCss();
    if (FluoriteSyntax.setCalc) FluoriteSyntax.setCalc(settings.mathCalc !== false);
    applyUiZoom();
    if (typeof editor !== 'undefined') editor.setOptions(editorSettings());
  }
  function editorSettings() {
    return { lineNumbers: !!settings.lineNumbers, indent: settings.indent || 'tab', autocomplete: settings.autocomplete !== false,
      spellcheck: !!settings.spellcheck, tables: settings.tables !== false, tableGrid: settings.tableGrid !== false,
      wrap: settings.wrap !== false, activeLine: !!settings.activeLine, latex: latexOptions(),
      focusMode: !!settings.focusMode, typewriter: !!settings.typewriter, pasteLink: settings.pasteLink !== false, tabSize: +settings.tabSize || 4,
      foldGutter: settings.foldGutter !== false, slash: settings.slash !== false };
  }
  // LaTeX Suite 설정 → 편집기
  function latexOptions() {
    return {
      suite: settings.latexSuite !== false, autoFraction: settings.latexFraction !== false, subscript: settings.latexSubscript !== false,
      functions: settings.latexFunctions !== false, postfix: settings.latexPostfix !== false, tabout: settings.latexTabout !== false, matrix: settings.latexMatrix !== false,
      tip: settings.mathTip !== false, tipDelay: settings.mathTipDelay || 400,
      custom: editorLib && editorLib.normalizeSnippets ? editorLib.normalizeSnippets(settings.latexSnippets) : [],
      disabled: settings.latexDisabled || []
    };
  }
  const LOOK_KEYS = ['fontSize', 'lineHeight', 'fontText', 'fontMono', 'paragraphSpacing', 'mathScale', 'readableWidth', 'tabSize', 'showTitle', 'headingNumbers', 'codeLabel',
    'lineNumbers', 'foldGutter', 'tables', 'tableGrid', 'wrap', 'userCssOn', 'userCss'];
  let lookWas = null;
  function applyCss() {
    const look = JSON.stringify(LOOK_KEYS.map((k) => settings[k]));
    if (look !== lookWas) { if (lookWas) holdPlaces(); lookWas = look; }
    const root = document.documentElement.style;
    const accent = ACCENTS.find((a) => a[0] === settings.accent);
    root.setProperty('--accent-h', String(settings.accent === 'custom' && settings.accentHue != null ? settings.accentHue : (accent ? accent[2] : 152)));
    root.setProperty('--font-size', settings.fontSize + 'px');
    root.setProperty('--font-k', String(settings.fontSize / 16));
    root.setProperty('--line-width', (settings.readableWidth || 700) + 'px');
    root.setProperty('--math-scale', String((settings.mathScale || 100) / 100));
    document.body.classList.toggle('no-inline-title', settings.showTitle === false);
    document.body.classList.toggle('no-code-label', settings.codeLabel === false);
    document.body.classList.toggle('no-mobile-toolbar', settings.mobileToolbar === false);
    document.body.classList.toggle('fl-heading-numbers', !!settings.headingNumbers);
    document.body.classList.toggle('pixel-mode', !!settings.pixelMode);
    let reduce = false;
    try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* 그대로 */ }
    document.body.classList.toggle('no-anim', settings.animations === false || reduce);
    root.setProperty('--p-spacing', (settings.paragraphSpacing == null ? 1 : settings.paragraphSpacing) + 'em');
    root.setProperty('--tab-size', String(+settings.tabSize || 4));
    const ui = +settings.uiFontSize || 13;
    root.setProperty('--font-ui-small', ui + 'px');
    root.setProperty('--font-ui-smaller', (ui - 1) + 'px');
    root.setProperty('--font-ui-medium', (ui + 2) + 'px');
    if (!isPhone()) { root.setProperty('--left-w', (+settings.leftWidth || 260) + 'px'); root.setProperty('--right-w', (+settings.rightWidth || 260) + 'px'); }
    document.body.classList.toggle('no-ribbon', settings.showRibbon === false);
    document.body.classList.toggle('no-status', settings.showStatus === false);
    document.body.classList.toggle('no-tabbar', settings.showTabs === false);
    let userCss = document.getElementById('fl-user-css');
    if (!userCss) { userCss = document.createElement('style'); userCss.id = 'fl-user-css'; document.head.append(userCss); }
    userCss.textContent = settings.userCssOn === false ? '' : (settings.userCss || '');
    root.setProperty('--line-height', String(settings.lineHeight || 1.5));
    root.setProperty('--font-text', settings.fontText ? quoteFont(settings.fontText) + ', ' + DEFAULT_TEXT_FONT : DEFAULT_TEXT_FONT);
    root.setProperty('--font-mono', settings.fontMono ? quoteFont(settings.fontMono) + ', ' + DEFAULT_MONO_FONT : DEFAULT_MONO_FONT);
  }
  const hotkeyOf = (c) => (settings.hotkeys && Object.prototype.hasOwnProperty.call(settings.hotkeys, c.id) ? settings.hotkeys[c.id] : c.hotkey) || '';

  const sEl = { root: $('#settings'), nav: $('#settings-nav'), body: $('#settings-body') };
  let settingsTab = 'general';
  let recording = null;            // 단축키 녹화 중인 명령 id
  const settingsOpen = () => isShown(sEl.root);

  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'html') n.innerHTML = v;
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  }
  const changed = (key, value, after) => {
    settings[key] = value;
    saveSettings();
    applySettings();
    if (after) after();
  };
  function item(name, desc, control) {
    // 여러 줄 입력칸은 설명 아래로 내려 전체 폭을 쓴다 (옆에 두면 설명이 한 글자 폭으로 눌림)
    const stack = control && control.tagName === 'TEXTAREA', onOff = control && control.classList && control.classList.contains('toggle');
    return h('div', { class: 'setting-item' + (stack ? ' setting-stack' : onOff ? ' is-toggle' : '') },
      h('div', { class: 'setting-info' }, h('div', { class: 'setting-name' }, name), desc ? h('div', { class: 'setting-desc', html: desc }) : null),
      h('div', { class: 'setting-control' }, control));
  }
  function toggle(key, def, after) {
    const on = settings[key] === undefined ? def : !!settings[key];
    const t = h('button', { class: 'toggle' + (on ? ' is-on' : ''), role: 'switch', 'aria-checked': String(on), 'data-key': key });
    t.addEventListener('click', () => {
      const v = !t.classList.contains('is-on');
      t.classList.toggle('is-on', v);
      t.setAttribute('aria-checked', String(v));
      changed(key, v, after);
    });
    return t;
  }
  function dropdown(key, options, def, after) {
    const cur = settings[key] == null ? def : settings[key];
    const sel = h('select', { class: 'dropdown', 'data-key': key }, options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(cur) }, label)));
    sel.addEventListener('change', () => changed(key, sel.value === 'null' ? null : sel.value, after));
    return sel;
  }
  function slider(key, min, max, step, def, fmt, after) {
    const val = settings[key] == null ? def : settings[key];
    const out = h('span', { class: 'slider-value' }, fmt(val));
    const r = h('input', { type: 'range', min, max, step, value: val, 'data-key': key });
    // 손가락으로 화면을 굴리려고 슬라이더를 짚으면 값이 짚은 자리로 튄다. 그래서 톡 눌렀는지 · 옆으로 미는지 굴리는지 정해질 때까지 적용을 미루고, 굴리기였으면(pointercancel) 되돌린다
    let touch = null;
    const apply = () => { touch = null; out.textContent = fmt(+r.value); if (+r.value !== +(settings[key] == null ? def : settings[key])) changed(key, +r.value, after); };
    r.addEventListener('pointerdown', (e) => { touch = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, v: r.value } : null; });
    r.addEventListener('pointermove', (e) => { const dx = touch ? Math.abs(e.clientX - touch.x) : 0; if (dx >= 8 && dx > Math.abs(e.clientY - touch.y)) apply(); });
    r.addEventListener('pointerup', () => { if (touch) apply(); });
    r.addEventListener('pointercancel', () => { if (!touch) return; r.value = touch.v; out.textContent = fmt(+r.value); touch = null; });
    r.addEventListener('input', () => { if (!touch) apply(); });
    return h('div', { class: 'slider' }, r, out);
  }
  function textArea(key, placeholder, after, rows) {
    const ta = h('textarea', { class: 'text-input text-area', placeholder, rows: rows || 6, spellcheck: 'false', 'data-key': key });
    ta.value = settings[key] || '';
    let t = 0;
    ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => changed(key, ta.value, after), 300); });
    return ta;
  }
  function textInput(key, placeholder, after, listId) {
    const inp = h('input', { type: 'text', class: 'text-input', placeholder, value: settings[key] || '', spellcheck: 'false', 'data-key': key, list: listId || null });
    let t = 0;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => changed(key, inp.value.trim(), after), 250); });
    return inp;
  }
  const button = (label, fn, cls) => h('button', { class: 'mod-button' + (cls ? ' ' + cls : ''), onclick: fn }, label);
  const heading = (text) => h('div', { class: 'setting-heading' }, text);

  // [id, 이름, 아이콘, 묶음, 한 줄 설명]
  const SECTIONS = [
    ['general', '일반', 'settings', '기본', '보관함 · 백업 · 업데이트 · 설정 옮기기'],
    ['appearance', '모양', 'sun', '기본', '테마 · 강조색 · 사이드바 · 상태 표시줄 · 내 CSS'],
    ['fonts', '글꼴 · 글자 크기', 'type', '기본', '본문 · 코드 글꼴, 글자 크기, 줄 간격, 화면 크기'],
    ['editor', '편집 화면', 'pencil', '쓰기', '보기 방식 · 라이브 프리뷰 · 줄 번호 · 집중 모드 · 자동 저장'],
    ['input', '입력 · 자동 완성', 'keyboard', '쓰기', '자동 완성 · / 명령 · 괄호 짝 · 들여쓰기 · 표'],
    ['latex', '수식 · LaTeX', 'sigma', '쓰기', 'LaTeX Suite · 스니펫 · 수식 계산 · 수식 미리보기'],
    ['reading', '읽기 보기', 'book', '보기', '읽기 폭 · 줄바꿈 · 제목 번호 · 속성 · 링크 미리보기'],
    ['files', '새 노트 · 첨부', 'file-plus', '노트와 파일', '새 노트를 만들 곳과 이름, 그림을 넣을 곳'],
    ['links', '링크 · 파일 목록', 'link', '노트와 파일', '링크 고치기 · 새 탭 · 정렬 · 검색에서 뺄 폴더'],
    ['history', '휴지통 · 노트 기록', 'history', '노트와 파일', '지우기 전 확인 · 휴지통 · 이전 판 · 공부 기록'],
    ['templates', '템플릿', 'template', '노트와 파일', '템플릿 폴더와 날짜 · 시간 형식'],
    ['daily', '오늘의 노트 · 빠른 메모', 'calendar', '노트와 파일', '날짜 형식 · 폴더 · 빠른 메모'],
    ['sync', '동기화', 'refresh', '연결 · 기능', 'GitHub 로 여러 기기 맞추기'],
    ['features', '핵심 기능', 'check-square', '연결 · 기능', '쓰지 않는 기능 끄기'],
    ['hotkeys', '단축키', 'command', '연결 · 기능', '모든 명령의 단축키 바꾸기'],
    ['about', '정보', 'info', '연결 · 기능', '']
  ];
  const sectionFn = () => ({ general, appearance, fonts: fontsSection, editor: editorSection, input: inputSection, latex: latexSection, reading: readingSection,
    files: filesSection, links: linksSection, history: historySection, templates: templatesSection, daily, sync: syncSection, features: featuresSection, hotkeys: hotkeySection, about: aboutSection });
  let settingsQuery = '';
  // 다시 그려도 분류 목록은 보던 자리에, 고른 분류는 보이게 (휴대폰은 가로 한 줄 – 오른쪽 끝의 분류를 누르면 처음으로 튀었다)
  function keepNav(x, y) {
    const nav = sEl.nav, on = nav.querySelector('.settings-nav-item.is-active');
    nav.scrollLeft = x; nav.scrollTop = y;
    if (!on) return;
    const a = on.getBoundingClientRect(), b = nav.getBoundingClientRect(), side = nav.scrollWidth > nav.clientWidth ? 56 : 0;      // 오른쪽 끝은 닫기 단추가 덮는다
    if (a.left < b.left || a.right > b.right - side) nav.scrollLeft += a.left - b.left - Math.max(8, (b.width - side - a.width) / 2);
    if (a.top < b.top || a.bottom > b.bottom) nav.scrollTop += a.top - b.top - (b.height - a.height) / 2;
  }
  function renderSettings() {
    const navX = sEl.nav.scrollLeft, navY = sEl.nav.scrollTop;
    sEl.nav.innerHTML = '';
    sEl.nav.append(h('div', { class: 'settings-nav-title' }, '설정'));
    // 설정 찾기 (모든 분류에서)
    const search = h('input', { type: 'search', class: 'text-input settings-search', placeholder: '설정 찾기…', spellcheck: 'false', value: settingsQuery, 'aria-label': '설정 찾기' });
    let st = 0;
    search.addEventListener('input', () => { clearTimeout(st); st = setTimeout(() => { settingsQuery = search.value; renderSettings(); }, 120); });
    sEl.nav.append(search);
    let group = null;
    SECTIONS.forEach(([id, name, icon, grp]) => {
      if (grp !== group) { group = grp; sEl.nav.append(h('div', { class: 'settings-nav-group' }, grp)); }
      sEl.nav.append(h('button', {
      class: 'settings-nav-item' + (id === settingsTab && !settingsQuery.trim() ? ' is-active' : ''), 'data-section': id,
      onclick: () => { settingsTab = id; settingsQuery = ''; recording = null; renderSettings(); }
    }, h('span', { class: 'settings-nav-icon', html: flIcon(icon, 16) }), name));
    });
    keepNav(navX, navY);
    const body = sEl.body;
    body.innerHTML = '';
    body.scrollTop = 0;
    const q = settingsQuery.trim().toLowerCase();
    if (q) {
      body.append(h('h2', { class: 'settings-title' }, '“' + settingsQuery.trim() + '” 찾기'));
      let n = 0;
      for (const [id, name] of SECTIONS) {
        if (id === 'about') continue;
        const tmp = h('div');
        sectionFn()[id](tmp);
        const hits = Array.from(tmp.querySelectorAll('.setting-item, .hotkey-row')).filter((it) => it.textContent.toLowerCase().includes(q) || (fuzzy(settingsQuery.trim(), (it.querySelector('.setting-name, .hotkey-name') || it).textContent) || {}).score > 0);
        if (!hits.length) continue;
        const sec = SECTIONS.find((x) => x[0] === id);
        body.append(h('button', { class: 'setting-heading settings-hit-head', onclick: () => { settingsTab = id; settingsQuery = ''; renderSettings(); } }, sec[3] + ' › ' + name));
        hits.forEach((it) => body.append(it));
        n += hits.length;
      }
      if (!n) body.append(h('p', { class: 'settings-note' }, '맞는 설정이 없습니다.'));
      requestAnimationFrame(() => { const s = sEl.nav.querySelector('.settings-search'); if (s && document.activeElement !== s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } });
      return;
    }
    const sec = SECTIONS.find((s) => s[0] === settingsTab) || SECTIONS[0];
    body.append(h('div', { class: 'settings-crumb' }, sec[3]), h('h2', { class: 'settings-title' }, sec[1]));
    if (sec[4]) body.append(h('p', { class: 'settings-sub' }, sec[4]));
    sectionFn()[settingsTab](body);
  }

  function featuresSection(b) {
    b.append(h('p', { class: 'settings-note' }, 'Obsidian 의 “핵심 플러그인”처럼, 쓰지 않는 기능을 끄면 그 명령과 단추, 사이드바 패널이 사라집니다. 노트는 그대로입니다.'));
    for (const [fid, name, desc] of FEATURES) {
      const on = featureOn(fid);
      const t = h('button', { class: 'toggle' + (on ? ' is-on' : ''), role: 'switch', 'aria-checked': String(on), 'data-key': 'feature-' + fid });
      t.addEventListener('click', () => {
        const v = !t.classList.contains('is-on');
        t.classList.toggle('is-on', v); t.setAttribute('aria-checked', String(v));
        settings.features = Object.assign({}, settings.features, { [fid]: v });
        saveSettings(); applyFeatures(); renderRight();
        if (!v && fid === 'graph' && graph) closeGraph();
      });
      b.append(item(name, desc, t));
    }
    b.append(heading('기능 안의 옵션'),
      item('LaTeX Suite', '수식을 짧게 쳐서 쓰는 자동 완성 (설정 → 수식 · LaTeX).', toggle('latexSuite', true)),
      item('/ 명령', '줄 처음이나 띄어쓰기 뒤의 / 로 명령 목록.', toggle('slash', true)),
      item('페이지 미리보기', '링크에 마우스를 올리면 그 노트를 작은 창으로.', toggle('hoverPreview', true)));
  }

  function aboutSection(b) {
    b.append(
      h('div', { class: 'about-card' },
        h('img', { src: 'build/icon.svg', alt: '', class: 'about-logo' }),
        h('div', {}, h('div', { class: 'about-name' }, 'Fluorite'), h('div', { class: 'about-ver' }, h('span', { class: 'version-tap' }, '버전 ' + (APP_VERSION || '')), (native ? ' · 데스크톱' : mobile ? ' · Android' : ' · 브라우저')),
          h('div', { class: 'about-tag' }, '생각이 빛나는 마크다운 노트'))),
      item('만든 사람', '2718challenger — 이름의 2718 은 자연상수 <i>e</i> = 2.718… 의 앞자리입니다.', null),
      item('새 소식', '새 버전과 변경 내역은 GitHub 릴리스에 있습니다.', button('릴리스 열기', () => openExternal('https://github.com/2718challenger/fluorite/releases'))),
      item('만든 재료', 'CodeMirror 6 (편집기) · markdown-it (읽기 보기) · KaTeX (수식) · Electron (Windows) · Capacitor (Android) — 모두 MIT 라이선스. CommonMark 0.31.2 명세 예제 652개를 모두 통과합니다.', null)
    );
  }

  function mobileStorageItem() {
    if (vault.isDocuments) return item('저장 위치', '노트는 휴대폰의 <code>문서/Fluorite</code> 폴더에 <code>.md</code> 파일로 있습니다. 파일 관리자나 Drive 동기화 앱으로 볼 수 있습니다.', null);
    const why = mobileWhy ? '<br><span class="setting-warn">문서 폴더에 쓸 수 없었던 이유: ' + esc(mobileWhy.slice(0, 160)) + '</span>' : '';
    return item('저장 위치', '지금은 <b>앱 전용 폴더</b>에 저장하고 있습니다(' + esc(vault.where) + '). 앱을 지우면 노트도 함께 지워집니다. 문서/Fluorite 로 옮기려면 “모든 파일 접근”을 허용해야 합니다.' + why,
      h('div', { class: 'control-col' }, button('문서/Fluorite 로 옮기기', () => { closeSettings(); moveMobileToDocuments(); }, 'mod-cta')));
  }
  function general(b) {
    b.append(...[
      item('버전', '<span class="version-tap">Fluorite ' + esc(APP_VERSION || '') + '</span>' + (native ? ' · 데스크톱 앱' : mobile ? ' · Android 앱' : ' · 브라우저'), button('안내 노트 최신판으로', restoreWelcome)),
      mobile && vault.kind === 'mobile' ? mobileStorageItem() : null,
      item('보관함', esc(vault.where || vault.root || vault.name) + '<br>노트 ' + files.size + '개',
        mobile ? null : h('div', { class: 'control-row' }, native ? button('폴더 열기', () => native.reveal(vault.root, '')) : null, button('다른 보관함…', () => { closeSettings(); openFolder(); }))),
      vault.kind === 'none' ? null : item('백업', '모든 노트와 그림을 폴더째 <code>.zip</code> 파일 하나로 저장합니다. 다른 기기나 새로 설치한 앱에서 “가져오기”로 되돌립니다. 이미 있는 노트는 덮지 않습니다.',
        h('div', { class: 'control-row' }, button('백업하기', backupVault), button('가져오기', () => { closeSettings(); importVault(); }))),
      item('시작 화면', '앱을 켤 때 마지막으로 열어 둔 탭을 보던 자리 그대로 다시 엽니다.', toggle('restoreTabs', true)),
      item('설정 초기화', '모든 설정을 처음 값으로 되돌립니다. 노트와 내 스니펫 · 내 CSS 는 그대로 둡니다.', button('초기화', () => {
        confirmAsk('설정을 모두 처음 값으로 되돌릴까요?', '초기화', () => {
          // 노트처럼 직접 만든 것(내 스니펫 · 끈 기본 스니펫 · 내 CSS)은 남긴다
          const keep = { tabsByVault: settings.tabsByVault, recentFiles: settings.recentFiles, lastOpenByVault: settings.lastOpenByVault,
            latexSnippets: settings.latexSnippets, latexDisabled: settings.latexDisabled, userCss: settings.userCss };
          for (const k of Object.keys(settings)) delete settings[k];
          Object.assign(settings, SETTING_DEFAULTS, keep);
          saveSettings(); applySettings(); applyTheme(); editor.setLivePreview(true); editor.setAutoPair(true); renderAll();
          openSettings('general');
          notice('설정을 처음 값으로 되돌렸습니다.');
        });
      }, 'mod-warning')),
      item('설정 내보내기 · 가져오기', '모든 설정(단축키 · 내 스니펫 · 내 CSS 포함)을 JSON 파일로 저장하거나, 저장해 둔 파일에서 불러옵니다. 다른 컴퓨터로 옮길 때 씁니다.',
        h('div', { class: 'control-row' }, button('내보내기', exportSettings), button('가져오기', importSettings))),
      native && native.update ? updateSection() : mobile && mobile.AppUpdate ? mobileUpdateSection() : null
    ].filter(Boolean));
  }
  // 설정이 한꺼번에 바뀌었을 때 (가져오기 · 다른 창에서 바꿈)
  function redrawSettings() {
    makeParsers(); memoMap.clear(); applySettings(); applyTheme(); applyFeatures(); editor.setLivePreview(settings.livePreview !== false); editor.setAutoPair(settings.autoPair !== false);
    renderAll(); if (settingsOpen()) renderSettings();
  }
  const PRIVATE_KEYS = ['tabsByVault', 'recentFiles', 'lastOpenByVault', 'lastOpen', 'recentCmds', 'bookmarks', 'collapsed', 'side', 'syncLastAt'];
  function exportSettings() {
    const out = {};
    for (const [k, v] of Object.entries(settings)) if (!PRIVATE_KEYS.includes(k)) out[k] = v;
    download('fluorite-설정.json', JSON.stringify({ app: 'Fluorite', version: APP_VERSION, settings: out }, null, 2), 'application/json');
  }
  function importSettings() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const src = data && data.settings && typeof data.settings === 'object' ? data.settings : data;
        if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('설정 파일이 아닙니다');
        let n = 0;
        for (const [k, v] of Object.entries(src)) if (/^[a-zA-Z][A-Za-z0-9]*$/.test(k) && !PRIVATE_KEYS.includes(k)) { settings[k] = v; n++; }
        saveSettings(); redrawSettings();
        notice('설정 ' + n + '개를 불러왔습니다.', 2500);
      } catch (e) { notice('불러오지 못했습니다: ' + errText(e), 4000); }
    });
    inp.click();
  }

  /* 자동 업데이트 – 설정은 메인 프로세스의 fluorite.json 에만 저장한다 (토큰은 화면으로 돌아오지 않는다) */
  function updateSection() {
    const box = h('div', { class: 'settings-group' });
    const status = h('div', { class: 'update-status', html: updateLabel(updateStatus) });
    const autoOn = nativeConfig.autoUpdate !== false;
    const auto = h('button', { class: 'toggle' + (autoOn ? ' is-on' : ''), role: 'switch', 'aria-checked': String(autoOn), 'data-key': 'autoUpdate' });
    auto.addEventListener('click', () => {
      nativeConfig.autoUpdate = nativeConfig.autoUpdate === false;
      auto.classList.toggle('is-on', nativeConfig.autoUpdate);
      auto.setAttribute('aria-checked', String(nativeConfig.autoUpdate));
      native.config.set({ autoUpdate: nativeConfig.autoUpdate });
    });
    const checkBtn = button('업데이트 확인', () => {
      status.innerHTML = updateLabel({ state: 'checking' });
      native.update.check().then((st) => { updateStatus = st || updateStatus; status.innerHTML = updateLabel(updateStatus); });
    });
    const installBtn = button('다시 시작해서 설치', () => installUpdate(), 'mod-cta');
    installBtn.hidden = updateStatus.state !== 'ready';
    const token = h('input', { type: 'password', class: 'text-input', placeholder: nativeConfig.githubToken ? '저장됨 (바꾸려면 새로 입력)' : 'github_pat_…', spellcheck: 'false', autocomplete: 'off', 'data-key': 'githubToken' });
    const saveToken = () => {
      native.config.set({ githubToken: token.value }).then(() => {
        nativeConfig.githubToken = token.value ? '••••' : '';
        token.value = '';
        token.placeholder = nativeConfig.githubToken ? '저장됨 (바꾸려면 새로 입력)' : 'github_pat_…';
        notice(nativeConfig.githubToken ? '토큰을 저장했습니다.' : '토큰을 지웠습니다.');
      });
    };
    token.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveToken(); });
    box.append(
      heading('업데이트'),
      item('새 버전 확인', '앱을 켤 때 GitHub Releases 에서 새 버전을 찾아 내려받고, 앱을 끌 때 설치합니다.', auto),
      item('지금 버전', 'Fluorite ' + esc(APP_VERSION || ''), h('div', { class: 'control-col' }, status, h('div', { class: 'control-row' }, installBtn, checkBtn))),
      item('GitHub 토큰', '저장소가 비공개일 때만 필요합니다. <code>Contents: Read</code> 권한만 준 토큰을 넣고 <code>Enter</code>. 토큰은 이 PC 의 설정 파일에만 저장되고 보관함이나 저장소에는 들어가지 않습니다. 비우고 <code>Enter</code> 를 누르면 지웁니다.',
        h('div', { class: 'control-row' }, token, button('저장', saveToken)))
    );
    updateSection.refresh = () => {
      if (!status.isConnected) return;
      status.innerHTML = updateLabel(updateStatus);
      installBtn.hidden = updateStatus.state !== 'ready';
    };
    return box;
  }
  /* ------------------------------------------------------------------
   * Android 앱 업데이트 – GitHub Releases 의 새 APK 를 내려받아 Android 설치 화면을 연다 (android/…/AppUpdatePlugin.java)
   *   Play 스토어 밖의 앱은 사용자 확인 없이 바꿀 수 없다: 처음 한 번 “이 출처의 앱 허용”을 켜고, 업데이트마다 “업데이트” 를 한 번 누른다
   *   앱을 켤 때 · 다시 돌아올 때(3시간마다) 확인하고, 모바일 데이터 절약 중이 아니면 바로 내려받아 둔다
   * ------------------------------------------------------------------ */
  const RELEASES_API = 'https://api.github.com/repos/2718challenger/fluorite/releases/latest';
  const mUpdate = { state: 'idle', version: '', percent: 0, path: '', url: '', name: '', size: 0, message: '' };
  let mUpdateWaitPermission = false;
  const verParts = (v) => String(v || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  function newerVersion(a, b) {
    const x = verParts(a), y = verParts(b);
    for (let i = 0; i < Math.max(x.length, y.length, 3); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }
  function setMUpdate(patch) {
    Object.assign(mUpdate, patch);
    if (mobileUpdateSection.refresh) mobileUpdateSection.refresh();
  }
  const mobileUpdateDue = () => Date.now() - (+localStorage.getItem('fl-update-checked') || 0) > 3 * 3600 * 1000;
  async function checkMobileUpdate({ manual = false } = {}) {
    if (!mobile || !mobile.AppUpdate) return;
    if (mUpdate.state === 'checking' || mUpdate.state === 'downloading') return;
    if (mUpdate.state === 'ready' && newerVersion(mUpdate.version, APP_VERSION)) {         // 이미 받아 둠
      if (manual) offerMobileInstall();
      return;
    }
    setMUpdate({ state: 'checking', message: '' });
    try {
      const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!res.ok) throw new Error('GitHub 응답 ' + res.status + (res.status === 403 ? ' (잠시 뒤 다시)' : ''));
      const rel = await res.json();
      try { localStorage.setItem('fl-update-checked', String(Date.now())); } catch (e) { /* 그대로 */ }
      const version = String(rel.tag_name || '').replace(/^v/, '');
      const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name || ''));
      if (!version || !newerVersion(version, APP_VERSION)) {
        setMUpdate({ state: 'latest', version });
        mobile.AppUpdate.clear().catch(() => {});                // 설치를 마친 예전 APK 정리
        if (manual) notice('최신 버전입니다 (' + APP_VERSION + ').', 2500);
        return;
      }
      if (!apk) {                                                // 릴리스는 생겼는데 APK 는 아직 올리는 중
        setMUpdate({ state: 'latest', version: APP_VERSION, message: '' });
        if (manual) notice('새 버전 ' + version + ' 의 Android 파일을 준비하는 중입니다. 조금 뒤 다시 확인하세요.', 5000);
        return;
      }
      setMUpdate({ state: 'available', version, url: apk.browser_download_url, name: apk.name, size: apk.size || 0 });
      const conn = navigator.connection || {};
      if (manual || (settings.autoUpdate !== false && !conn.saveData)) await downloadMobileUpdate();
      else notice('새 버전 ' + josa(version, '이') + ' 있습니다 (' + Math.round(mUpdate.size / 1048576) + ' MB).', 12000, { label: '내려받기', run: () => downloadMobileUpdate() });
    } catch (e) {
      setMUpdate({ state: 'error', message: (e && e.message) || String(e) });
      if (manual) notice('업데이트를 확인하지 못했습니다: ' + mUpdate.message, 5000);
    }
  }
  async function downloadMobileUpdate() {
    if (!mUpdate.url || mUpdate.state === 'downloading') return;
    setMUpdate({ state: 'downloading', percent: 0, message: '' });
    let sub = null;
    try {
      sub = await mobile.AppUpdate.addListener('progress', (p) => { if (mUpdate.state === 'downloading') setMUpdate({ percent: p.percent || 0 }); });
      const r = await mobile.AppUpdate.download({ url: mUpdate.url, name: mUpdate.name });
      if (r.signerKnown && !r.sameSigner) {
        // 다른 키로 서명한 APK 는 Android 가 “앱이 설치되지 않음”으로 거절한다 (예전에 다른 곳에서 받은 APK 를 깔았을 때)
        setMUpdate({ state: 'error', message: '지금 앱과 서명이 달라 덮어 설치할 수 없습니다. 보관함을 백업한 뒤 앱을 지우고 새 APK 를 설치하세요.' });
        notice(mUpdate.message, 12000, { label: '백업하기', run: async () => { if (await backupVault()) openExternal('https://github.com/2718challenger/fluorite/releases/latest'); } });
        return;
      }
      if (!r.newer) { setMUpdate({ state: 'latest' }); return; }
      setMUpdate({ state: 'ready', path: r.path, version: r.versionName || mUpdate.version, percent: 100 });
      offerMobileInstall();
    } catch (e) {
      setMUpdate({ state: 'error', message: (e && e.message) || String(e) });
    } finally {
      if (sub && sub.remove) sub.remove();
    }
  }
  function offerMobileInstall() {
    notice('새 버전 ' + josa(mUpdate.version, '을') + ' 받았습니다.', 15000, { label: '설치', run: () => installMobileUpdate() });
  }
  async function installMobileUpdate() {
    if (mUpdate.state !== 'ready' || !mUpdate.path) return;
    if (!(await flushAll())) { if (unsaved.size) tellUnsaved(); return; }        // 설치하면 앱이 꺼진다 – 고치던 노트를 먼저 저장
    try {
      const r = await mobile.AppUpdate.install({ path: mUpdate.path });
      if (r && r.needsPermission) {
        mUpdateWaitPermission = true;
        notice('“이 출처의 앱 허용”을 켜고 돌아오면 설치 화면이 열립니다.', 9000);
      }
    } catch (e) {
      setMUpdate({ state: 'error', message: (e && e.message) || String(e) });
      notice(mUpdate.message, 6000);
    }
  }
  async function installUpdate() {
    if (!(await flushAll())) { if (unsaved.size) tellUnsaved(); return; }
    if (syncLeft()) await syncLast();
    closeNow = true;
    native.update.install();
  }
  // 앱으로 돌아올 때: 설치 허용을 켜고 왔으면 이어서 설치, 아니면 3시간마다 확인
  async function mobileUpdateOnResume() {
    if (!mobile || !mobile.AppUpdate) return;
    if (mUpdateWaitPermission) {
      mUpdateWaitPermission = false;
      let st = null;
      try { st = await mobile.AppUpdate.status(); } catch (e) { /* 그대로 */ }
      if (st && st.canInstall) installMobileUpdate();
      else notice('설치가 허용되지 않았습니다. 설정 → 일반 → 업데이트에서 다시 누를 수 있습니다.', 6000);
      return;
    }
    if (settings.autoUpdate !== false && mobileUpdateDue()) checkMobileUpdate();
  }
  function mobileUpdateLabel(s) {
    switch (s.state) {
      case 'checking': return '확인하는 중…';
      case 'available': return esc('새 버전 ' + josa(s.version, '이') + ' 있습니다' + (s.size ? ' (' + Math.round(s.size / 1048576) + ' MB)' : '') + '.');
      case 'downloading': return esc('새 버전 ' + s.version + ' 내려받는 중… ' + (s.percent || 0) + '%');
      case 'ready': return esc('새 버전 ' + s.version + ' 준비됨 – “설치”를 누르면 Android 설치 화면이 열립니다.');
      case 'latest': return '최신 버전입니다.';
      case 'error': return esc('업데이트하지 못했습니다: ' + (s.message || ''));
      default: return '아직 확인하지 않았습니다.';
    }
  }
  function mobileUpdateSection() {
    const box = h('div', { class: 'settings-group' });
    const status = h('div', { class: 'update-status', html: mobileUpdateLabel(mUpdate) });
    const checkBtn = button('업데이트 확인', () => checkMobileUpdate({ manual: true }));
    const getBtn = button('내려받기', () => downloadMobileUpdate());
    const installBtn = button('설치', () => installMobileUpdate(), 'mod-cta');
    const sync = () => {
      status.innerHTML = mobileUpdateLabel(mUpdate);
      installBtn.hidden = mUpdate.state !== 'ready';
      getBtn.hidden = mUpdate.state !== 'available' && !(mUpdate.state === 'error' && mUpdate.url);
      checkBtn.disabled = mUpdate.state === 'checking' || mUpdate.state === 'downloading';
    };
    sync();
    box.append(
      heading('업데이트'),
      item('자동 업데이트', '앱을 켤 때 GitHub Releases 에서 새 버전을 찾아 내려받아 둡니다. 설치는 Android 설치 화면에서 “업데이트”를 한 번 누르면 됩니다 (처음 한 번은 “이 출처의 앱 허용”을 켜야 합니다). 노트는 그대로 남습니다.', toggle('autoUpdate', true)),
      item('지금 버전', 'Fluorite ' + esc(APP_VERSION || ''), h('div', { class: 'control-col' }, status, h('div', { class: 'control-row' }, installBtn, getBtn, checkBtn)))
    );
    mobileUpdateSection.refresh = () => { if (status.isConnected) sync(); };
    return box;
  }
  function updateLabel(s) {
    switch (s && s.state) {
      case 'checking': return '확인하는 중…';
      case 'downloading': return esc('새 버전 ' + (s.version || '') + ' 내려받는 중… ' + (s.percent || 0) + '%');
      case 'ready': return esc('새 버전 ' + s.version + ' 준비됨 – 앱을 끄거나 다시 시작하면 설치됩니다.');
      case 'latest': return '최신 버전입니다.';
      case 'error': return esc('확인하지 못했습니다: ' + (s.message || '')) + (/404|401|403/.test(s.message || '') ? '<br>저장소가 비공개라면 아래에 토큰을 넣으세요.' : '');
      case 'unavailable': return esc(s.message || '이 실행 방식에서는 업데이트를 쓸 수 없습니다.');
      default: return '아직 확인하지 않았습니다.';
    }
  }

  function editorSection(b) {
    b.append(...[
      item('보기 방식', '노트를 보여 주는 방식입니다. <code>Ctrl+E</code> 로 편집과 읽기를 오갑니다.', dropdown('mode', [['edit', '편집'], ['split', '분할 (편집 + 미리보기)'], ['read', '읽기']], 'split', () => setMode(settings.mode))),
      item('라이브 프리뷰', '편집하면서 서식을 바로 그립니다. 끄면 마크다운 원문만 보이는 소스 모드가 됩니다.',
        toggle('livePreview', true, () => { editor.setLivePreview(settings.livePreview); renderStatus(); })),
      heading('편집기 모양'),
      item('줄 번호', '편집기 왼쪽에 줄 번호를 보여 줍니다.', toggle('lineNumbers', false)),
      item('긴 줄 바꿈', '화면보다 긴 줄을 다음 줄로 넘겨 보여 줍니다. 끄면 옆으로 스크롤합니다.', toggle('wrap', true)),
      item('현재 줄 강조', '커서가 있는 줄의 바탕을 살짝 밝게 합니다.', toggle('activeLine', false)),
      item('노트 제목 보이기', '본문 위에 노트 제목(파일 이름)을 크게 보여 줍니다. 끄면 이름은 상단 경로에서 바꿉니다.', toggle('showTitle', true, () => renderView())),
      item('코드 블록 언어 이름', '코드 블록 오른쪽 위에 언어 이름(Python, C++ …)을 붙입니다.', toggle('codeLabel', true)),
      item('접기 화살표', '편집기 왼쪽에 제목·목록·코드 블록을 접는 화살표를 보입니다. <code>Ctrl+Shift+[</code> 접기, <code>Ctrl+Shift+]</code> 펼치기, <code>Ctrl+Alt+[</code> 모두 접기.', toggle('foldGutter', true)),
      heading('쓰는 동안'),
      item('집중 모드', '커서가 있는 문단만 또렷하게 보이고 나머지는 흐려집니다 (iA Writer · Typora). 명령 팔레트에서도 켜고 끕니다.', toggle('focusMode', false)),
      item('타자기 스크롤', '글을 칠 때 커서 줄이 늘 화면 가운데에 오도록 스크롤합니다. 마우스로 누를 때는 움직이지 않습니다.', toggle('typewriter', false)),
      item('자동 저장 간격', '글을 고친 뒤 파일로 저장하기까지 기다리는 시간입니다. 앱을 닫거나 다른 앱으로 가면 바로 저장합니다.',
        dropdown('autosaveMs', [['200', '빠르게 (0.2초)'], ['450', '보통 (0.45초)'], ['1500', '느리게 (1.5초)'], ['4000', '아주 느리게 (4초)']], '450', () => { settings.autosaveMs = +settings.autosaveMs; saveSettings(); })),
      mobile ? item('편집 도구 막대', '키보드 위에 서식 단추(굵게·형광펜·수식 …)를 보입니다.', toggle('mobileToolbar', true)) : null
    ].filter(Boolean));
  }

  function inputSection(b) {
    b.append(...[
      item('자동완성', '<code>[[</code> 노트, <code>#</code> 태그, <code>> [!</code> 콜아웃, <code>```</code> 언어, 수식의 <code>\\</code> 명령 후보를 띄웁니다.', toggle('autocomplete', true)),
      item('/ 명령', '줄 처음이나 띄어쓰기 뒤에서 <code>/</code> 를 치면 표·콜아웃·제목·템플릿 같은 명령 목록이 뜹니다 (Obsidian 의 슬래시 명령).', toggle('slash', true)),
      item('괄호·기호 짝 맞추기', '괄호를 자동으로 닫고, 글자를 고른 채 <code>*</code> <code>=</code> 등을 치면 감쌉니다.',
        toggle('autoPair', true, () => editor.setAutoPair(settings.autoPair))),
      item('주소를 붙여 넣으면 링크로', '글자를 고른 채 <code>https://…</code> 주소를 붙여 넣으면 <code>[고른 글](주소)</code> 링크가 됩니다.', toggle('pasteLink', true)),
      item('맞춤법 검사', '입력하는 글의 맞춤법을 밑줄로 표시합니다 (운영체제 사전 사용).', toggle('spellcheck', false)),
      heading('들여쓰기'),
      item('들여쓰기', '<code>Tab</code> 키로 넣는 들여쓰기입니다.', dropdown('indent', [['tab', '탭 문자'], ['2', '공백 2칸'], ['4', '공백 4칸']], 'tab')),
      item('탭 너비', '탭 문자 하나를 몇 칸 너비로 보여 줄지 정합니다 (편집기·미리보기의 코드).', dropdown('tabSize', [['2', '2칸'], ['4', '4칸'], ['8', '8칸']], '4')),
      heading('서식'),
      item('기본 형광펜 색', '<code>Ctrl+Shift+H</code> 로 칠하는 색입니다. 다른 색은 <code>Ctrl+Alt+H</code> 또는 <code>=={색}글자==</code>.',
        dropdown('highlightColor', [['', '노랑 (기본)']].concat(Object.entries(FluoriteSyntax.HL_COLORS).filter(([k]) => k !== 'yellow').map(([k, c]) => [k, c.ko])), '')),
      item('표', '<code>| 가 | 나 |</code> 와 <code>|---|---|</code> 로 표를 만듭니다 (GitHub 식 표, CommonMark 밖의 확장).',
        toggle('tables', true, () => { makeParsers(); memoMap.clear(); renderPreview(); })),
      item('표 칸에서 바로 고치기', '편집 보기에서도 표를 격자로 보이고, 칸을 눌러 바로 고칩니다 (Obsidian 처럼). <code>Tab</code> 다음 칸, <code>Enter</code> 아래 칸, 행·열 손잡이를 누르면 메뉴, 끌면 순서 바꾸기. 끄면 커서를 넣을 때 마크다운 원문이 보입니다.',
        toggle('tableGrid', true, () => { editor.setOptions(editorSettings()); editor.refresh(); }))
    ].filter(Boolean));
  }

  function readingSection(b) {
    b.append(...[
      item('읽기 폭 제한', '글 줄이 너무 길어지지 않게 가운데 좁게 보여 줍니다.', toggle('readable', true, renderView)),
      item('읽기 폭', '“읽기 폭 제한”이 켜져 있을 때 글이 차지하는 가로 길이입니다 (글자 16px 기준). 글자를 키우면 폭도 같은 비율로 넓어집니다.', slider('readableWidth', 500, 1100, 20, 700, (v) => v + 'px', () => renderView())),
      item('줄바꿈 그대로 보이기', '엔터 한 번으로 바꾼 줄도 미리보기에서 줄을 바꿔 보여 줍니다. 끄면 CommonMark 규칙대로 빈 줄이 있어야 문단이 나뉩니다 (Obsidian 의 “엄격한 줄바꿈”을 끈 것과 같음).',
        toggle('breaks', false, () => { makeParsers(); memoMap.clear(); renderPreview(); })),
      item('제목 번호 매기기', '미리보기의 <code>##</code> 제목부터 1, 1.1, 1.1.1 처럼 번호를 붙여 보여 줍니다. 파일 내용은 바뀌지 않습니다 (Typora).', toggle('headingNumbers', false)),
      item('문단 간격', '미리보기에서 문단·목록 사이의 간격입니다.', slider('paragraphSpacing', 0.4, 2, 0.1, 1, (v) => (+v).toFixed(1) + '줄')),
      item('읽기 보기 제목 접기', '읽기 보기에서 제목 앞의 화살표를 누르면 그 아래를 접습니다.', toggle('foldHeadings', true, () => renderPreview())),
      item('그림 설명 보이기', '<code>![[그림.png|300|설명]]</code> · <code>![[그림.png|설명]]</code> 처럼 그림 뒤에 적은 글을 그림 아래에 설명으로 보입니다. 끄면 설명은 그림의 대체 글로만 씁니다.', toggle('imageCaption', true, () => { memoMap.clear(); renderPreview(); editor.refresh(); })),
      heading('속성'),
      item('속성 보기', '노트 맨 앞의 <code>---</code> 사이 YAML 속성(<code>tags</code>, <code>aliases</code> …)을 어떻게 보일지 정합니다. <code>aliases</code> 에 적은 별칭으로도 <code>[[링크]]</code> 할 수 있고, <code>tags</code> 는 태그 목록·검색에 들어갑니다.',
        dropdown('propertiesView', [['visible', '표로 보이기'], ['hidden', '숨기기'], ['source', '원문(YAML) 그대로']], 'visible', () => { memoMap.clear(); renderPreview(); editor.refresh(); })),
      heading('페이지 미리보기'),
      item('링크 미리보기', '<code>[[링크]]</code> 에 마우스를 올리면 그 노트를 작은 창으로 보여 줍니다 (Obsidian 의 페이지 미리보기).', toggle('hoverPreview', true)),
      item('편집기에서는 Ctrl 누른 채', '편집 중에는 <code>Ctrl</code>(⌘)을 누른 채 링크에 올렸을 때만 띄웁니다. 끄면 그냥 올려도 뜹니다.', toggle('hoverEditorMod', true))
    ].filter(Boolean));
  }

  /* 수식 · LaTeX Suite */
  // 템플릿 → 사람이 읽는 모양 (${1} → ▢, 줄바꿈 → ↵)
  const snippetShow = (r) => esc(String(r)).replace(/\$\{0\}/g, '<span class="snip-field is-end" title="마지막 커서 자리">|</span>')
    .replace(/\$\{(\d+)(?::([^{}]*))?\}/g, (m, n, d) => '<span class="snip-field" title="' + n + '번째 칸 (Tab)">' + (d || n) + '</span>').replace(/\\\\([{}])/g, '\\$1').replace(/\n\t?/g, '\n  ');
  // 기본 스니펫 목록: 누르면 그 스니펫을 끄고 켠다
  function builtinSnippetList() {
    const lib = editorLib || {};
    const all = (lib.MATH_SNIPPETS || []).map((x) => [x[0], x[1], '수식']).concat((lib.TEXT_SNIPPETS || []).map((x) => [x[0], x[1], '글']));
    const off = () => new Set(settings.latexDisabled || []);
    const sum = h('summary', {});
    const setSum = () => { const n = off().size; sum.textContent = '기본 스니펫 ' + all.length + '개 보기' + (n ? ' · ' + n + '개 꺼짐' : ''); };
    setSum();
    const ref = h('details', { class: 'latex-ref' }, sum);
    const filter = h('input', { type: 'search', class: 'text-input latex-ref-filter', placeholder: '찾기 (예: frac, @a, 행렬)', spellcheck: 'false' });
    const grid = h('div', { class: 'latex-ref-grid' });
    const rows = [];
    for (const [t, r, where] of all) {
      const key = h('button', { class: 'latex-ref-key', title: '눌러서 이 기본 스니펫을 끄고 켭니다', 'data-trigger': t }, t);
      const val = h('code', { class: 'latex-ref-val', html: snippetShow(r) + (where === '글' ? ' <span class="snip-where">글</span>' : '') });
      const paint = () => { const d = off().has(t); key.classList.toggle('is-off', d); val.classList.toggle('is-off', d); key.setAttribute('aria-pressed', String(!d)); };
      key.addEventListener('click', () => {
        const set = off();
        if (set.has(t)) set.delete(t); else set.add(t);
        changed('latexDisabled', Array.from(set));
        paint(); setSum(); if (snippetEditor.refresh) snippetEditor.refresh();
      });
      paint();
      rows.push([t + ' ' + r, key, val]);
      grid.append(key, val);
    }
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      for (const [text, k, v] of rows) { const show = !q || text.toLowerCase().includes(q); k.hidden = !show; v.hidden = !show; }
    });
    const allOn = button('모두 켜기', () => { changed('latexDisabled', []); renderSettings(); });
    ref.append(h('div', { class: 'latex-ref-tools' }, filter, allOn), h('p', { class: 'setting-desc' }, '트리거를 누르면 그 스니펫을 끕니다(줄이 그어짐). 다시 누르면 켜집니다.'), grid);
    return ref;
  }

  // 내 스니펫 편집기 – 한 줄에 스니펫 하나: 트리거 · 범위 · 펼치는 방법 · 바꿀 글(여러 줄) · 미리보기 · 문제 알림
  const snippetEditor = {};
  function snippetEditorBox() {
    const box = h('div', { class: 'snippet-editor' });
    const list = h('div', { class: 'snippet-list' });
    const empty = h('p', { class: 'settings-note snippet-empty' }, '아직 만든 스니펫이 없습니다. 아래 “스니펫 추가”를 누르세요.');
    let timer = 0;
    const data = () => settings.latexSnippets || (settings.latexSnippets = []);
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { saveSettings(); applySettings(); }, 200);
    };
    function refresh() {
      const probs = editorLib && editorLib.snippetProblems ? editorLib.snippetProblems(data(), { disabled: settings.latexDisabled || [], functions: settings.latexFunctions !== false }) : [];
      list.querySelectorAll('.snippet-row').forEach((row, i) => {
        const msgs = probs[i] || [];
        const pb = row.querySelector('.snippet-problems');
        pb.innerHTML = '';
        for (const m of msgs) pb.append(h('div', { class: 'snippet-msg is-' + m.level }, m.text));
        row.classList.toggle('has-error', msgs.some((m) => m.level === 'error'));
        row.classList.toggle('has-warn', msgs.some((m) => m.level === 'warn'));
        const sn = data()[i];
        const pv = row.querySelector('.snippet-preview');
        if (sn && sn.replacement && sn.scope !== 'text' && window.katex) {
          // 칸 → □, 마지막 자리($0)는 지움. ${1} 와 $1 을 따로 바꿔야 \vec{$1} 의 닫는 } 를 먹지 않는다
          const box = (n) => '{\\color{gray}\\boxed{\\scriptsize ' + n + '}}';
          const tex = editorLib.fillVars(sn.replacement).replace(/\$\{\d+:([^{}]*)\}/g, '$1').replace(/\$\{0\}|\$0/g, '').replace(/\$\{(\d+)\}/g, (m, n) => box(n)).replace(/\$(\d)/g, (m, n) => box(n));
          pv.innerHTML = renderMath(tex, /\n/.test(tex) || /\\begin/.test(tex));
          pv.hidden = false;
        } else { pv.innerHTML = ''; pv.hidden = true; }
        row.querySelector('.snippet-num').textContent = String(i + 1);
      });
      empty.hidden = data().length > 0;
    }
    function rowFor(sn) {
      const trig = h('input', { type: 'text', class: 'text-input snippet-trigger', placeholder: '트리거', spellcheck: 'false', value: sn.trigger || '', 'aria-label': '트리거' });
      const scope = h('select', { class: 'dropdown snippet-scope', 'aria-label': '쓰는 곳' },
        [['math', '수식 안'], ['text', '글 안'], ['both', '둘 다']].map(([v, l]) => h('option', { value: v, selected: (sn.scope || 'math') === v }, l)));
      const auto = h('select', { class: 'dropdown snippet-auto', 'aria-label': '펼치는 방법' },
        [['auto', '바로 펼치기'], ['tab', 'Tab 으로 펼치기']].map(([v, l]) => h('option', { value: v, selected: (sn.auto === false ? 'tab' : 'auto') === v }, l)));
      const repl = h('textarea', { class: 'text-input snippet-repl', placeholder: '바꿀 글 (예: \\frac{$1}{$2}$0)', spellcheck: 'false', rows: Math.max(1, String(sn.replacement || '').split('\n').length) });
      repl.value = sn.replacement || '';
      const del = h('button', { class: 'clickable-icon snippet-del', title: '이 스니펫 지우기', 'aria-label': '지우기', html: flIcon('trash') });
      const up = h('button', { class: 'clickable-icon snippet-up', title: '위로', 'aria-label': '위로', html: flIcon('arrow-left') });
      const row = h('div', { class: 'snippet-row' },
        h('div', { class: 'snippet-head' }, h('span', { class: 'snippet-num' }), trig, h('span', { class: 'snippet-arrow' }, '→'), scope, auto, up, del),
        repl,
        h('div', { class: 'snippet-preview', hidden: true }),
        h('div', { class: 'snippet-problems' }));
      const idx = () => Array.from(list.children).indexOf(row);
      const upd = (patch) => { Object.assign(data()[idx()], patch); save(); refresh(); };
      trig.addEventListener('input', () => upd({ trigger: trig.value.trim() }));
      repl.addEventListener('input', () => { repl.rows = Math.max(1, repl.value.split('\n').length); upd({ replacement: repl.value }); });
      // 바꿀 글 칸에서 Tab 은 칸 이동이 아니라 글자로 (여러 줄 환경의 들여쓰기)
      repl.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        const a = repl.selectionStart;
        repl.setRangeText('\t', a, repl.selectionEnd, 'end');
        repl.dispatchEvent(new Event('input'));
      });
      scope.addEventListener('change', () => upd({ scope: scope.value }));
      auto.addEventListener('change', () => upd({ auto: auto.value !== 'tab' }));
      del.addEventListener('click', () => { const i = idx(); data().splice(i, 1); row.remove(); save(); refresh(); });
      up.addEventListener('click', () => {
        const i = idx();
        if (i <= 0) return;
        const arr = data(); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
        list.insertBefore(row, row.previousSibling); save(); refresh();
      });
      return row;
    }
    const add = (sn) => { data().push(sn); const row = rowFor(sn); list.append(row); save(); refresh(); return row; };
    for (const sn of data()) list.append(rowFor(sn));

    // 글로 가져오기 · 내보내기 (예전 형식, 다른 사람과 나눌 때)
    const io = h('textarea', { class: 'text-input text-area snippet-io', rows: 5, spellcheck: 'false', placeholder: '[옵션] 트리거 => 바꿀 글\n예: bbR => \\mathbb{R}\n[글, Tab] sig => 홍길동 드림' });
    const ioBox = h('details', { class: 'snippet-io-box' }, h('summary', {}, '글로 가져오기 · 내보내기'),
      h('p', { class: 'setting-desc', html: '한 줄에 <code>[옵션] 트리거 => 바꿀 글</code>. 옵션은 생략하거나 <code>글</code> · <code>둘 다</code> · <code>Tab</code> 을 쉼표로 적습니다. 바꿀 글의 줄바꿈은 <code>⏎</code> 로 씁니다. <code>//</code> 로 시작하는 줄은 건너뜁니다.' }),
      io,
      h('div', { class: 'control-row' },
        button('지금 목록 내보내기', () => { io.value = editorLib.formatSnippetText(data()); io.focus(); io.select(); }),
        button('목록 뒤에 붙이기', () => {
          const got = editorLib.parseSnippetText(io.value);
          if (!got.length) { notice('읽을 수 있는 줄이 없습니다. “트리거 => 바꿀 글” 모양인지 보세요.', 4000); return; }
          got.forEach((sn) => add(sn));
          notice('스니펫 ' + got.length + '개를 붙였습니다.', 2500);
        })));
    box.append(list, empty,
      h('div', { class: 'control-row snippet-tools' },
        button('스니펫 추가', () => { const row = add({ trigger: '', replacement: '', scope: 'math', auto: true }); row.querySelector('.snippet-trigger').focus(); }, 'mod-cta'),
        button('예시 넣기', () => {
          [{ trigger: 'bbR', replacement: '\\mathbb{R}', scope: 'math', auto: true },
            { trigger: 'set', replacement: '\\{ $1 \\mid $2 \\}$0', scope: 'math', auto: true },
            { trigger: 'dd', replacement: '\\frac{d$1}{d$2}$0', scope: 'math', auto: true },
            { trigger: 'eqs', replacement: '\\begin{aligned}\n\t$1 &= $2 \\\\\n\t&= $0\n\\end{aligned}', scope: 'math', auto: false },
            { trigger: ';today', replacement: '{{date:YYYY년 M월 D일 (ddd)}}', scope: 'text', auto: true }
          ].forEach((sn) => add(sn));
        })),
      ioBox);
    snippetEditor.refresh = refresh;
    refresh();
    return box;
  }

  function latexSection(b) {
    const ref = builtinSnippetList();
    b.append(...[
      h('p', { class: 'settings-note', html: 'Obsidian 의 LaTeX Suite 플러그인처럼, 수식 <code>$ $</code> 안에서 짧은 글자를 치면 LaTeX 로 바뀝니다. 글 안에서는 <code>mk</code> → <code>$ $</code>, <code>dm</code> → <code>$$ $$</code>.' }),
      item('LaTeX Suite', '수식을 빠르게 쓰는 자동 완성 전체를 켜고 끕니다.', toggle('latexSuite', true, () => renderSettings())),
      settings.latexSuite === false ? null : heading('자동 완성'),
      settings.latexSuite === false ? null : item('스니펫', '<code>@a</code> → <code>\\alpha</code>, <code>sr</code> → <code>^{2}</code>, <code>sum</code> → <code>\\sum_{n=1}^{\\infty}</code>, <code>pmat</code> → 행렬 … 아래 목록을 보세요.', ref),
      settings.latexSuite === false ? null : item('자동 분수', '분자 뒤에 <code>/</code> 를 치면 <code>\\frac{분자}{ }</code> 가 됩니다. <code>(a+b)/</code> 처럼 괄호도 됩니다.', toggle('latexFraction', true)),
      settings.latexSuite === false ? null : item('글자 아래첨자', '<code>x1</code> → <code>x_{1}</code>, 이어서 <code>2</code> → <code>x_{12}</code>.', toggle('latexSubscript', true)),
      settings.latexSuite === false ? null : item('함수 이름 앞의 \\', '<code>sin</code> → <code>\\sin </code>, <code>arcsin</code>, <code>log</code>, <code>exp</code>, <code>alpha</code>, <code>theta</code> … 를 쳐도 \\ 가 붙습니다.', toggle('latexFunctions', true)),
      settings.latexSuite === false ? null : item('접미 악센트', '글자 뒤에 붙여 칩니다: <code>xhat</code> → <code>\\hat{x}</code>, <code>ybar</code> → <code>\\overline{y}</code>, <code>vvec</code> · <code>adot</code> · <code>addot</code> · <code>ntilde</code> · <code>xund</code>.', toggle('latexPostfix', true)),
      settings.latexSuite === false ? null : heading('이동'),
      settings.latexSuite === false ? null : item('Tab 으로 괄호 밖으로', '닫는 괄호·<code>\\right)</code>·<code>$</code> 바로 앞에서 <code>Tab</code> 을 누르면 그 밖으로 나갑니다.', toggle('latexTabout', true)),
      settings.latexSuite === false ? null : item('행렬 · cases 단축키', '<code>\\begin{pmatrix}</code>·<code>cases</code>·<code>aligned</code> 안에서 <code>Tab</code> → <code>&</code>, <code>Enter</code> → <code>\\\\</code> 와 줄바꿈.', toggle('latexMatrix', true)),
      settings.latexSuite === false ? null : item('고른 글자 감싸기', '수식 안에서 글자를 고르고 <code>/</code> (분수), <code>U</code> (밑괄호), <code>O</code> (윗괄호), <code>B</code> (상자), <code>S</code> (제곱근) 를 칩니다.', null),
      heading('수식 계산'),
      item('= 로 끝난 수식의 값', '<code>$2^{10}=$</code> 처럼 <code>=</code> (또는 <code>\\approx</code>) 로 끝난 수식 뒤에 답을 초록 글자로 보입니다. <code>\\frac</code> · <code>\\sqrt</code> · 삼각함수(<code>30^\\circ</code> 는 도) · <code>\\log</code> · <code>!</code>, 노트에서 정한 값(<code>$a = 3$</code>, <code>$f(x) = x^2$</code>), 미분 <code>\\frac{d}{dx}</code>, 적분 <code>\\int … dx</code>, <code>\\text{인수분해}( )</code> · <code>\\text{전개}( )</code>, 방정식 <code>… = 0 \\Rightarrow x =</code> 를 씁니다. 읽기 보기 · PDF · HTML 에 답이 들어갑니다.', toggle('mathCalc', true, () => { FluoriteSyntax.setCalc(settings.mathCalc !== false); memoMap.clear(); renderPreview(); editor.refresh(); })),
      heading('수식 미리보기'),
      item('말풍선 미리보기', '인라인 수식 <code>$ $</code> 에 커서를 잠시 두면 위에 작게 그려진 결과를 보여 줍니다. ($$ 블록은 아래에 바로 그려집니다)', toggle('mathTip', true)),
      item('말풍선이 뜨기까지', '커서를 두고 기다리는 시간입니다.', slider('mathTipDelay', 150, 1500, 50, 400, (v) => v + 'ms')),
      item('수식 크기', '화면에 그려지는 수식의 글자 크기 비율입니다.', slider('mathScale', 80, 150, 5, 100, (v) => v + '%')),
      settings.latexSuite === false ? null : heading('내 스니펫'),
      settings.latexSuite === false ? null : h('p', { class: 'settings-note', html: '트리거를 치면 바꿀 글로 바뀝니다. <code>$1</code> <code>$2</code> 는 <code>Tab</code> 으로 옮겨 다니는 칸, <code>${1:기본 글}</code> 은 기본 글이 들어간 칸, <code>$0</code> 은 마지막 커서 자리입니다. 바꿀 글은 여러 줄이어도 됩니다.<br><b>쓰는 곳</b>: 수식 안 · 글 안(수식 밖, 코드 제외) · 둘 다. <b>펼치기</b>: 바로(트리거를 다 치는 순간) · Tab(트리거 뒤에서 <code>Tab</code>). 흔한 낱말이나 한글 트리거는 Tab 이 안전합니다.<br><code>{{date}}</code> <code>{{time}}</code> <code>{{date:YYYY년 M월 D일}}</code> 은 펼치는 순간의 날짜·시각으로 바뀝니다. 펼친 직후 <code>Ctrl+Z</code> 를 누르면 친 글자 그대로 돌아갑니다.<br>내 스니펫은 기본 스니펫·자동 아래첨자·자동 분수보다 먼저 적용됩니다.' }),
      settings.latexSuite === false ? null : snippetEditorBox()
    ].filter(Boolean));
  }

  function appearance(b) {
    const accentRow = h('div', { class: 'swatches' });
    ACCENTS.forEach(([id, name, hue]) => accentRow.append(h('button', {
      class: 'swatch' + (settings.accent === id || (!settings.accent && id === 'green') ? ' is-active' : ''), title: name, 'aria-label': name,
      style: '--swatch: hsl(' + hue + ', 58%, 46%)',
      onclick: () => { changed('accent', id); renderSettings(); }
    })));
    const picker = h('input', { type: 'color', class: 'swatch-custom', title: '직접 고르기', value: settings.accentColor || '#2fb874' });
    picker.addEventListener('input', () => {
      settings.accentColor = picker.value;
      settings.accentHue = hexToHue(picker.value);
      changed('accent', 'custom');
      accentRow.querySelectorAll('.swatch').forEach((s) => s.classList.remove('is-active'));
    });
    accentRow.append(picker);
    b.append(
      item('테마', '시스템을 고르면 Windows 의 다크/라이트 설정을 따릅니다.',
        dropdown('theme', [['null', '시스템 설정 따르기'], ['dark', '다크'], ['light', '라이트']], 'null', applyTheme)),
      item('강조색', '체크박스·링크·태그·활성 탭 등에 쓰는 색입니다. 기본은 형석 그린입니다.', accentRow),
      item('애니메이션', '창·메뉴·사이드바·콜아웃을 열고 닫을 때 짧게(0.1~0.2초) 움직입니다. 끄면 바로 나타나고 사라집니다. 운영체제에서 “동작 줄이기”를 켜 두면 저절로 꺼집니다.', toggle('animations', true)),
      heading('인터페이스'),
      item('왼쪽 사이드바 너비', '', slider('leftWidth', 180, 420, 10, 260, (v) => v + 'px')),
      item('오른쪽 사이드바 너비', '', slider('rightWidth', 180, 420, 10, 260, (v) => v + 'px')),
      item('리본 보이기', '맨 왼쪽의 아이콘 줄입니다. 끄면 명령 팔레트(<code>Ctrl+P</code>)로 씁니다.', toggle('showRibbon', true)),
      item('탭 막대 보이기', '끄면 탭 막대를 숨기고 노트 하나만 보입니다 (탭은 그대로, <code>Ctrl+Tab</code> 으로 오갑니다).', toggle('showTabs', true)),
      item('상태 표시줄 보이기', '오른쪽 아래의 단어 수 · 저장 상태 줄입니다.', toggle('showStatus', true)),
      heading('상태 표시줄'),
      item('단어 수', '아래 상태 표시줄에 단어 수를 보여 줍니다. 글자를 고르면 고른 부분만 셉니다.', toggle('statusWords', true, renderStatus)),
      item('글자 수', '공백을 뺀 글자 수입니다.', toggle('statusChars', true, renderStatus)),
      item('읽는 시간', '한글 1분 500자, 영어 1분 230낱말을 기준으로 어림합니다.', toggle('statusReading', false, renderStatus)),
      heading('내 CSS'),
      item('내 CSS 쓰기', 'Obsidian 의 CSS 스니펫처럼, 아래에 적은 CSS 를 앱 전체에 덧붙입니다. 끄면 지우지 않고 잠시 멈춥니다.', toggle('userCssOn', true)),
      h('div', { class: 'setting-item setting-wide' }, textArea('userCss', '/* 예: 미리보기 제목 색 */\n.markdown-preview h2 { color: hsl(200 70% 55%); }\n/* 편집기 글꼴 크기 */\n.cm-content { font-size: 17px; }', null, 8))
    );
  }

  function fontsSection(b) {
    const fonts = h('datalist', { id: 'font-list' }, ['Pretendard', '맑은 고딕', '나눔고딕', '나눔명조', '바탕', 'Noto Sans KR', 'Noto Serif KR', 'Segoe UI', 'Arial', 'Georgia'].map((f) => h('option', { value: f })));
    const monos = h('datalist', { id: 'mono-list' }, ['D2Coding', 'Consolas', 'Cascadia Code', 'JetBrains Mono', 'Fira Code', '나눔고딕코딩'].map((f) => h('option', { value: f })));
    b.append(...[fonts, monos,
      item('글자 크기', '본문 글자 크기입니다. <code>Ctrl+=</code> <code>Ctrl+-</code>, <code>Ctrl</code>+마우스 휠, 트랙패드·터치 화면에서 두 손가락을 벌리거나 모아도 바뀝니다.', slider('fontSize', FONT_MIN, FONT_MAX, 1, 16, (v) => v + 'px')),
      native && native.zoom ? item('화면 크기', '메뉴·사이드바까지 화면 전체를 키우거나 줄입니다. <code>Ctrl+Shift+=</code> <code>Ctrl+Shift+-</code> <code>Ctrl+Shift+0</code>.', dropdown('uiZoom', UI_ZOOMS.map((z) => [String(z), Math.round(z * 100) + '%']), '1', () => applyUiZoom())) : null,
      item('줄 간격', '', slider('lineHeight', 1.2, 2.2, 0.05, 1.5, (v) => (+v).toFixed(2))),
      item('본문 글꼴', '비워 두면 기본 글꼴(Segoe UI · 맑은 고딕)을 씁니다. 쉼표로 여러 개를 적을 수 있습니다.', textInput('fontText', '기본', null, 'font-list')),
      item('코드 글꼴', '코드 블록과 <code>인라인 코드</code> 에 씁니다.', textInput('fontMono', '기본', null, 'mono-list')),
      item('인터페이스 글자 크기', '사이드바·메뉴·설정 같은 화면 글자 크기입니다 (본문은 위 “글자 크기”).', slider('uiFontSize', 11, 17, 1, 13, (v) => v + 'px'))
    ].filter(Boolean));
  }

  function filesSection(b) {
    const folderInput = textInput('newNoteFolder', '예: 받은 편지함');
    const attachInput = textInput('attachmentFolder', '첨부');
    const nnPreview = h('span', { class: 'setting-preview' }, newNoteName());
    attachInput.value = settings.attachmentFolder == null ? '첨부' : settings.attachmentFolder;
    attachInput.disabled = settings.attachmentLocation === 'note';
    folderInput.disabled = settings.newNoteLocation !== 'folder';
    b.append(
      item('새 노트 위치', '새 노트(<code>Ctrl+N</code>)를 만들 폴더입니다.', dropdown('newNoteLocation',
        [['current', '지금 노트와 같은 폴더'], ['root', '보관함 최상위'], ['folder', '아래에 지정한 폴더']], 'current',
        () => { folderInput.disabled = settings.newNoteLocation !== 'folder'; })),
      item('새 노트 폴더', '“지정한 폴더”를 골랐을 때 씁니다. 없으면 만듭니다.', folderInput),
      item('새 노트 이름', '새 노트의 처음 이름입니다. <code>{{YYYYMMDDHHmm}}</code> 처럼 중괄호 안에 날짜 형식을 쓰면 만든 시각이 들어갑니다 (고유 노트 · Zettelkasten). <code>HH</code> 시 · <code>mm</code> 분 · <code>ss</code> 초.',
        h('div', { class: 'control-col' }, textInput('newNoteName', '제목 없음', () => { nnPreview.textContent = newNoteName(); }), nnPreview)),
      item('첨부 파일 위치', '붙여 넣거나 끌어다 놓은 그림을 저장할 곳입니다.', dropdown('attachmentLocation',
        [['folder', '아래에 지정한 폴더'], ['note', '지금 노트와 같은 폴더'], ['noteSub', '지금 노트 폴더 안의 하위 폴더 (아래 이름)']], 'folder', () => { attachInput.disabled = settings.attachmentLocation === 'note'; })),
      item('첨부 폴더', '“지정한 폴더”면 보관함 안의 경로, “하위 폴더”면 노트 옆에 만들 폴더 이름입니다. 비워 두면 보관함 최상위에 저장합니다.', attachInput),
      item('붙여 넣은 그림 줄이기', '화면 캡처·사진을 붙여 넣으면 긴 변을 이 크기로 줄여 저장합니다. 노트가 가벼워지고 내보내기도 빨라집니다. 끌어다 놓은 파일은 원본 그대로 둡니다.',
        dropdown('pasteMaxSize', [['0', '줄이지 않기'], ['2560', '2560px'], ['1920', '1920px'], ['1280', '1280px'], ['1024', '1024px']], '1920')),
      item('붙여 넣은 그림 이름', '이름 없이 붙여 넣은 그림의 파일 이름입니다. 같은 이름이 있으면 뒤에 번호를 붙입니다.',
        dropdown('pasteName', [['date', '붙여넣은 그림 20261206-143005'], ['note', '노트 이름 + 그림 (예: 단진동 정리 그림 1)']], 'date'))
    );
  }

  function linksSection(b) {
    b.append(
      item('링크 자동 고치기', '노트 이름을 바꾸면 다른 노트의 <code>[[링크]]</code> 도 새 이름으로 고칩니다.', toggle('updateLinks', true)),
      item('링크를 누르면 새 탭에서', '켜면 <code>[[링크]]</code> 를 누를 때마다 새 탭에서 엽니다. 끄면 지금 탭에서 열고 <code>Ctrl+클릭</code> 으로 새 탭.', toggle('linkNewTab', false)),
      heading('파일 목록 · 검색'),
      item('파일 목록 정렬', '왼쪽 파일 목록에서 노트를 늘어놓는 순서입니다 (폴더는 늘 이름순).', dropdown('fileSort', [['name', '이름 (가 → 하)'], ['name-desc', '이름 (하 → 가)'], ['mtime', '고친 날 (최근 먼저)'], ['mtime-asc', '고친 날 (오래된 먼저)']], 'name', () => renderTree())),
      item('검색에서 뺄 폴더', '한 줄에 폴더(또는 노트) 경로 하나. 파일 목록에는 그대로 보이지만 전체 검색 · 빠른 전환 · 그래프 · <code>[[</code> 링크 후보에서 빠집니다 (Obsidian 의 “제외된 파일”).',
        textArea('excluded', '보관소\n템플릿', null, 3))
    );
  }

  function historySection(b) {
    b.append(
      item('삭제 전에 묻기', '노트를 지우기 전에 확인합니다.', toggle('confirmDelete', true)),
      item('휴지통', '지운 노트는 ' + TRASH_DAYS + '일 동안 앱의 휴지통에 남아 되살릴 수 있습니다.' + (native ? ' 파일은 Windows 휴지통으로도 갑니다.' : ''), button('휴지통 열기', () => { closeSettings(); openTrash(); })),
      heading('노트 기록'),
      item('노트 기록 남기기', '노트를 고치기 시작할 때의 내용과 그 뒤 몇 분마다의 내용을 이 기기에 남깁니다. <code>Ctrl+P</code> → “노트 기록 보기”에서 이전 판과 비교하고 되돌립니다.', toggle('history', true)),
      item('기록 간격', '고치는 동안 몇 분마다 판을 남길지 정합니다. 노트마다 ' + HISTORY_KEEP + '개까지 남기고 오래된 것부터 지웁니다.', dropdown('historyMinutes', [['1', '1분'], ['5', '5분'], ['15', '15분'], ['30', '30분']], '5')),
      heading('공부 기록'),
      item('공부 기록 (잔디) 모으기', '노트를 고친 분(分)과 글자 수를 날마다 이 기기에 모아, <code>Ctrl+P</code> → “공부 기록 보기”에서 달력 무늬로 보여 줍니다. 다른 기기와 맞추지는 않습니다. 끄면 더 모으지 않습니다.', toggle('studyLog', true)),
      item('공부 기록 지우기', '이 보관함의 공부 기록을 모두 지웁니다.', button('지우기', () => { if (confirm('이 보관함의 공부 기록을 모두 지울까요?')) { studyLog.clear(); notice('공부 기록을 지웠습니다.', 2000); } }))
    );
  }

  function templatesSection(b) {
    b.append(
      item('템플릿 폴더', '이 폴더의 노트를 “템플릿 넣기” 명령으로 커서 자리에 넣습니다. <code>{{title}}</code> 노트 이름, <code>{{date}}</code> <code>{{time}}</code> 지금 날짜·시각, <code>{{date:YYYY년 M월 D일}}</code> 처럼 형식도 씁니다. 템플릿의 속성은 노트에 없는 키만 합칩니다.',
        h('div', { class: 'control-col' }, textInput('templateFolder', '템플릿'), button('예시 템플릿 만들기', () => { makeSampleTemplates(); }))),
      item('템플릿 날짜 형식', '<code>{{date}}</code> 에 쓰는 형식입니다.', textInput('templateDateFormat', 'YYYY-MM-DD')),
      item('템플릿 시간 형식', '<code>{{time}}</code> 에 쓰는 형식입니다.', textInput('templateTimeFormat', 'HH:mm'))
    );
  }

  function daily(b) {
    const preview = h('span', { class: 'setting-preview' }, formatDate(new Date(), settings.dailyFormat || 'YYYY-MM-DD'));
    const fmt = textInput('dailyFormat', 'YYYY-MM-DD', () => { preview.textContent = formatDate(new Date(), settings.dailyFormat || 'YYYY-MM-DD'); });
    b.append(...[
      item('날짜 형식', '<code>YYYY</code> 연 · <code>MM</code> 월 · <code>DD</code> 일 · <code>ddd</code> 요일(월) · <code>dddd</code> 요일(월요일)',
        h('div', { class: 'control-col' }, fmt, preview)),
      item('폴더', '오늘의 노트를 만들 폴더입니다. 비워 두면 보관함 최상위입니다.', textInput('dailyFolder', '예: 일기')),
      item('템플릿 노트', '새 오늘의 노트에 넣을 내용을 가져올 노트 이름입니다. <code>{{date}}</code> 는 날짜로 바뀝니다.', textInput('dailyTemplate', '예: 일기 템플릿')),
      heading('빠른 메모'),
      item('빠른 메모', '<code>Ctrl+Alt+N</code> 으로 작은 입력창을 열어 적으면, 오늘의 노트 끝에 <code>- 시각 내용</code> 으로 덧붙습니다. 오늘의 노트가 잠겨 있으면 “빠른 메모” 노트에 넣습니다.', button('지금 적기', () => { closeSettings(); quickMemo(); })),
      native && native.config ? item('앱 밖에서도', '다른 프로그램을 쓰는 중에도 <code>Ctrl+Alt+N</code> 으로 작은 창을 띄웁니다.' + (nativeConfig.quickGlobal !== false && nativeConfig.quickRegistered === false ? ' <b>다른 프로그램이 이 단축키를 쓰고 있어 켜지 못했습니다.</b>' : ''), (() => {
        const on = nativeConfig.quickGlobal !== false;
        const t = h('button', { class: 'toggle' + (on ? ' is-on' : ''), role: 'switch', 'aria-checked': String(on), 'data-key': 'quickGlobal' });
        t.addEventListener('click', async () => {
          const v = !t.classList.contains('is-on');
          t.classList.toggle('is-on', v); t.setAttribute('aria-checked', String(v));
          await native.config.set({ quickGlobal: v });
          nativeConfig = (await native.config.get()) || nativeConfig;
        });
        return t;
      })()) : null
    ].filter(Boolean));
  }

  function syncSection(b) {
    const after = () => { scheduleAutoSync(); };
    const tokenSaved = native ? !!nativeConfig.syncToken : !!store.get(SYNC_TOKEN_KEY, '');
    const token = h('input', { type: 'password', class: 'text-input', placeholder: tokenSaved ? '저장됨 (바꾸려면 새로 입력)' : 'github_pat_…', spellcheck: 'false', autocomplete: 'off', 'data-key': 'syncToken' });
    token.addEventListener('change', async () => {
      const v = token.value.trim();
      if (native) { await native.config.set({ syncToken: v }); nativeConfig.syncToken = v ? '••••' : ''; }
      else store.set(SYNC_TOKEN_KEY, v);
      token.value = ''; token.placeholder = v ? '저장됨 (바꾸려면 새로 입력)' : 'github_pat_…';
      notice(v ? '토큰을 이 기기에 저장했습니다.' : '토큰을 지웠습니다.', 2500);
    });
    b.append(
      h('p', { class: 'settings-note', html: 'PC · 휴대폰 · 웹 앱의 노트를 <b>GitHub 비공개 저장소</b> 하나로 맞춥니다. 기기마다 같은 저장소와 토큰을 넣으세요. 같은 노트를 양쪽에서 고쳐도 서로 다른 줄이면 하나로 합치고, 같은 줄이면 두 판을 모두 남깁니다(“(충돌 …)” 사본). 다른 기기에서 지운 노트는 이 기기의 휴지통으로 옮깁니다.' }),
      item('저장소', '<code>내아이디/저장소이름</code> 처럼 씁니다. GitHub 에서 <b>Private</b> 저장소를 하나 만들어 두세요 (비어 있어도 됩니다).', textInput('syncRepo', '예: 2718challenger/my-notes', after)),
      item('토큰', 'GitHub → Settings → Developer settings → <b>Fine-grained tokens</b> → Generate new token. Repository access 는 <b>이 저장소만</b>, Permissions → Repository permissions → <b>Contents: Read and write</b>. 토큰은 이 기기에만 저장되고 노트에는 들어가지 않습니다.', token),
      item('저장소 안 폴더', '비워 두면 저장소 맨 위에 노트를 둡니다. 다른 파일과 섞이지 않게 하려면 <code>Fluorite</code> 처럼 폴더 이름을 넣으세요.', textInput('syncDir', '예: Fluorite', after)),
      item('가지(branch)', '비워 두면 저장소의 기본 가지(보통 main)를 씁니다.', textInput('syncBranch', 'main', after)),
      item('첨부 파일도', '그림 · PDF · 소리 · 영상도 맞춥니다 (하나에 30MB 까지). 끄면 노트(.md)만 맞춥니다.', toggle('syncAssets', true)),
      heading('자동 동기화'),
      item('자동으로 맞추기', '앱을 켤 때, 다른 앱으로 넘어가거나 돌아올 때, 아래 간격마다 맞춥니다.', toggle('syncAuto', true, after)),
      item('고친 뒤에도', '글쓰기를 멈추고 30초가 지나면 올립니다. PC 에서는 창을 닫을 때도 마저 올립니다.', toggle('syncOnEdit', true)),
      item('간격', '켜 둔 동안 이 간격마다 맞춥니다.', dropdown('syncInterval', [['1', '1분'], ['5', '5분'], ['15', '15분'], ['60', '1시간']], '5', after)),
      item('지금 맞추기', '<span data-sync="state"></span>', h('button', { class: 'mod-button mod-cta', 'data-sync': 'now', onclick: () => syncNow() }))
    );
    setTimeout(paintSync, 0);
  }

  function hotkeySection(b) {
    const search = h('input', { type: 'search', class: 'text-input hotkey-search', placeholder: '명령 검색…', spellcheck: 'false' });
    const list = h('div', { class: 'hotkey-list' });
    const draw = () => {
      list.innerHTML = '';
      const q = search.value.trim();
      commands.filter((c) => !q || fuzzy(q, c.group + ': ' + c.name) || byWords(q, c.keywords) != null).forEach((c) => {
        const hk = hotkeyOf(c);
        const custom = settings.hotkeys && Object.prototype.hasOwnProperty.call(settings.hotkeys, c.id);
        const chip = recording === c.id
          ? h('span', { class: 'hotkey-chip is-recording' }, '키를 누르세요… (Esc 취소)')
          : hk ? h('span', { class: 'hotkey-chip' }, hotkeyLabel(hk).map((k) => h('kbd', {}, k))) : h('span', { class: 'hotkey-none' }, '없음');
        list.append(h('div', { class: 'hotkey-row' + (custom ? ' is-custom' : '') },
          h('div', { class: 'hotkey-name' }, h('span', { class: 's-group' }, c.group + ': '), c.name),
          chip,
          h('button', { class: 'icon-btn', title: '단축키 지정', html: flIcon('pencil', 15), onclick: () => { recording = c.id; draw(); } }),
          hk ? h('button', { class: 'icon-btn', title: '단축키 지우기', html: flIcon('x', 15), onclick: () => { setHotkey(c.id, ''); draw(); } }) : null,
          custom ? h('button', { class: 'icon-btn', title: '기본값으로', html: flIcon('rotate', 15), onclick: () => { delete settings.hotkeys[c.id]; saveSettings(); refreshHotkeyHints(); draw(); } }) : null));
      });
    };
    search.addEventListener('input', draw);
    hotkeySection.redraw = draw;
    b.append(h('p', { class: 'settings-note' }, '연필 단추를 누르고 원하는 키 조합을 누르면 바뀝니다. 다른 명령과 겹치면 그쪽 단축키는 지워집니다.'), search, list);
    draw();
  }
  function setHotkey(id, hk) {
    settings.hotkeys = Object.assign({}, settings.hotkeys);
    if (hk) {
      for (const c of commands) {
        if (c.id !== id && hotkeyOf(c) === hk) { settings.hotkeys[c.id] = ''; notice('“' + c.group + ': ' + c.name + '”의 같은 단축키를 지웠습니다.', 4000); }
      }
    }
    const c = cmdById.get(id);
    if (c && (c.hotkey || '') === hk) delete settings.hotkeys[id];
    else settings.hotkeys[id] = hk;
    saveSettings();
    refreshHotkeyHints();
  }
  // 단축키 녹화
  window.addEventListener('keydown', (e) => {
    if (!recording) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { recording = null; hotkeySection.redraw && hotkeySection.redraw(); return; }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key) || e.isComposing) return;
    const parts = [];
    if (IS_MAC ? e.metaKey : e.ctrlKey) parts.push('Mod');
    if (e.shiftKey) parts.push('Shift');
    if (e.altKey) parts.push('Alt');
    parts.push(e.code || e.key);
    const id = recording;
    recording = null;
    setHotkey(id, parts.join('+'));
    hotkeySection.redraw && hotkeySection.redraw();
  }, true);

  function openSettings(section) {
    if (section) settingsTab = section;
    modal.close(false);
    hideMenu();
    showNode(sEl.root);
    renderSettings();
    enterLayer(sEl.root, sEl.root.querySelector('.settings-close'));
  }
  function closeSettings() {
    recording = null;
    hideNode(sEl.root, 120);
    renderAll();
    leaveLayer(sEl.root);
  }
  sEl.root.addEventListener('mousedown', (e) => { if (e.target === sEl.root) closeSettings(); });
  sEl.body.addEventListener('click', (e) => { if (e.target.closest('.version-tap')) tapVersion(); });
  sEl.root.querySelector('.settings-close').addEventListener('click', closeSettings);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !recording && topLayer() === sEl.root) { e.preventDefault(); e.stopPropagation(); closeSettings(); }
  }, true);

  function hexToHue(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 0;
    let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round((hue * 60 + 360) % 360);
  }
  function formatDate(d, fmt) {
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    return fmt.replace(/YYYY|YY|MM|M|DD|D|dddd|ddd|HH|mm|ss/g, (t) => ({
      HH: String(d.getHours()).padStart(2, '0'), mm: String(d.getMinutes()).padStart(2, '0'), ss: String(d.getSeconds()).padStart(2, '0'),
      YYYY: d.getFullYear(), YY: String(d.getFullYear()).slice(2), MM: String(d.getMonth() + 1).padStart(2, '0'), M: d.getMonth() + 1,
      DD: String(d.getDate()).padStart(2, '0'), D: d.getDate(), dddd: days[d.getDay()] + '요일', ddd: days[d.getDay()]
    }[t]));
  }
  function refreshHotkeyHints() {
    $$('[data-cmd][title]').forEach((n) => {
      const cmd = cmdById.get(n.dataset.cmd);
      if (!cmd) return;
      if (!n.dataset.baseTitle) n.dataset.baseTitle = n.title.replace(/ \(.*\)$/, '');
      const hk = hotkeyOf(cmd);
      n.title = n.dataset.baseTitle + (hk ? ' (' + hotkeyLabel(hk).join('+') + ')' : '');
    });
    $$('[data-hk]').forEach((n) => {
      const c = cmdById.get(n.dataset.hk);
      const hk = c ? hotkeyOf(c) : '';
      n.innerHTML = hk ? hotkeyLabel(hk).map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : '';
    });
  }

  /* ------------------------------------------------------------------
   * 이벤트
   * ------------------------------------------------------------------ */
  el.title.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      editor.toStart();
    } else if (e.key === 'Escape') { el.title.value = baseName(current); editor.focus(); }
  });
  el.title.addEventListener('blur', commitTitle);
  // 휴대폰: 편집기에 커서가 있을 때만 키보드 위 편집 도구를 보인다 (도구를 눌러도 키보드가 닫히지 않게)
  const mobileToolbar = $('#mobile-toolbar');
  ['pointerdown', 'mousedown'].forEach((t) => mobileToolbar.addEventListener(t, (e) => e.preventDefault()));
  // 편집 중: 편집기(주 창 · 옆 창)나 표 칸(격자)에 커서가 있는 동안 – 휴대폰 편집 도구 막대가 보인다
  const writesIn = (n) => !!(n && n.closest) && (n.classList.contains('cm-content') || !!n.closest('.cm-fl-tcell'));
  document.addEventListener('focusin', (e) => { if (writesIn(e.target)) document.body.classList.add('is-editing'); });
  document.addEventListener('focusout', (e) => { if (writesIn(e.target) && !writesIn(e.relatedTarget)) document.body.classList.remove('is-editing'); });
  // 마우스로 단추를 눌러도 편집기의 커서가 그대로 있게 – 누른 뒤 바로 이어서 쓴다 (예전에는 단추가 초점을 가져가 다시 눌러야 했다)
  el.app.addEventListener('mousedown', (e) => {
    const b = e.button === 0 && e.target.closest('button'), a = document.activeElement;
    if (b && a && a.closest('.cm-editor') && !b.closest('.cm-editor, [draggable="true"]') && !touchScreen()) e.preventDefault();
  });
  // 휴대폰: 열린 사이드바 바깥(어둡게 덮인 곳)을 누르면 닫는다
  el.app.addEventListener('click', (e) => {
    if (e.target === el.app && isPhone() && settings.left) { settings.left = false; saveSettings(); renderView(); }
  });
  // 제목은 여러 줄로 감싸 보이지만 줄바꿈은 넣지 않는다
  function sizeTitle() { el.title.style.height = 'auto'; el.title.style.height = el.title.scrollHeight + 'px'; }
  el.title.addEventListener('input', () => {
    if (/\n/.test(el.title.value)) el.title.value = el.title.value.replace(/\n/g, '');
    sizeTitle();
  });

  el.editorPane.addEventListener('scroll', syncFromEditor, { passive: true });
  el.previewPane.addEventListener('scroll', syncFromPreview, { passive: true });
  // 편집기 둘레의 빈 곳을 눌렀을 때 (주 창 · 옆 창): 누른 높이에 맞춰 커서를 둔다. 그대로 끌면 글이 골라진다
  //  - 제목 높이(위쪽 여백 포함) → 제목 편집
  //  - 글 옆 여백 · 접는 화살표가 없는 왼쪽 칸 → 그 줄 (여러 줄로 감싼 문단이면 누른 높이의 줄)
  //  - 글 아래 빈 곳 → 글 끝
  //  접는 화살표를 누르면 접기만 하고 초점은 글에 그대로 (접고 나서 바로 이어 쓸 수 있게)
  function marginDown(e, box, E, title) {
    if (e.button !== 0) return;
    const cell = e.target.closest('.cm-gutterElement'), gutter = !!e.target.closest('.cm-gutters');
    if (!(e.target === box || e.target.classList.contains('sizer') || gutter)) return;
    e.preventDefault();
    if (cell && cell.querySelector('.cm-fl-fold-marker')) return;
    const v = E.view, rect = () => v.contentDOM.getBoundingClientRect();
    if (title && e.clientY < rect().top) {
      const at = e.clientX <= title.getBoundingClientRect().left ? 0 : title.value.length;
      title.focus(); title.setSelectionRange(at, at);
      return;
    }
    const posAt = (x, y) => {
      const r = rect(), doc = v.state.doc;
      if (y > r.bottom) return doc.length;
      if (y < r.top) return 0;
      const hit = v.posAtCoords({ x: Math.min(Math.max(x, r.left + 1), r.right - 1), y }, false);
      if (hit == null) return doc.length;
      if (x >= r.left && x <= r.right) return hit;
      // 숨은 표시(# · >)까지 그 줄의 맨 앞 · 맨 뒤로. 감싼 문단의 가운데 줄이면 그 줄만
      const edge = doc.lineAt(hit)[x < r.left ? 'from' : 'to'], c = v.coordsAtPos(edge, x < r.left ? 1 : -1);
      return !c || (y > c.top - 6 && y < c.bottom + 6) ? edge : hit;
    };
    E.focus();
    const from = posAt(e.clientX, e.clientY), anchor = e.shiftKey ? v.state.selection.main.anchor : from;
    v.dispatch({ selection: { anchor, head: from }, scrollIntoView: false, userEvent: 'select.pointer' });
    const move = (ev) => {
      if (!(ev.buttons & 1)) { stop(ev); return; }
      const head = posAt(ev.clientX, ev.clientY);
      if (head !== v.state.selection.main.head) v.dispatch({ selection: { anchor, head }, scrollIntoView: true, userEvent: 'select.pointer' });
    };
    const stop = (ev) => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', stop);
      if (ev.type === 'mouseup' && !e.shiftKey && v.state.selection.main.empty) E.enterTable(e.clientX, e.clientY);       // 표 옆을 눌렀으면 그 줄의 칸으로
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', stop);
  }
  el.editorPane.addEventListener('mousedown', (e) => { if (current) marginDown(e, el.editorPane, editor, el.title); });

  // 손글씨 그림을 두 번 누르면 다시 그리기 (읽기 보기 · 편집기)
  document.addEventListener('dblclick', (e) => {
    const img = e.target.closest && e.target.closest('img[data-asset]');
    if (!img || !window.FluoriteInk || !/\.png$/i.test(img.dataset.asset) || !el.view.contains(img)) return;
    e.preventDefault();
    editInk(findAsset(img.dataset.asset));
  });
  // 읽기 보기에서 누르기 (주 창 · 옆 창). root: 그 창의 글, path: 그 노트, redraw: 고친 뒤 다시 그리기, go: 안쪽 링크 열기
  el.preview.addEventListener('click', (e) => previewClick(e, el.preview, current, renderPreview, (href, ev) => navigate(href, { newTab: ev.ctrlKey || ev.metaKey || !!settings.linkNewTab })));
  function previewClick(e, root, path, redraw, go) {
    const fold = e.target.closest('.heading-fold');
    if (fold) { e.preventDefault(); toggleHeadingFoldAnimated(fold.parentElement); return; }
    // 접는 콜아웃: 펼칠 때는 내용이 살짝 내려오며 나타나고, 접을 때는 짧게 사라진 뒤 닫힌다
    const sum = e.target.closest('details > summary');
    if (sum && !e.target.closest('a') && animOn()) {
      const d = sum.parentElement;
      if (!d.open) flash(d, 'is-opening', 240);
      else if (!d.classList.contains('is-closing')) {
        e.preventDefault();
        d.classList.add('is-closing');
        setTimeout(() => { d.classList.remove('is-closing'); d.open = false; }, 120);
      }
      return;
    }
    const box = e.target.closest('.task-list-item-checkbox');
    if (box) {
      e.preventDefault();
      const line = +box.dataset.line;
      const lines = noteText(path).split('\n');
      // 인용문·콜아웃 안의 할 일(> - [ ] …)도 바꿀 수 있게 > 표시를 떼고 본다
      const quote = /^(\s{0,3}>[ \t]?)*/.exec(lines[line] || '')[0];
      const rest = (lines[line] || '').slice(quote.length);
      const m = LIST_RE.exec(rest);
      if (m && m[4]) {
        lines[line] = quote + m[1] + m[2] + m[3] + (/x/i.test(m[4]) ? '[ ]' : '[x]') + m[4].slice(3) + rest.slice(m[0].length);
        setNoteText(path, lines.join('\n'));
        redraw();
        renderStatus();
      }
      return;
    }
    const copy = e.target.closest('.fl-code-copy');
    if (copy) {
      const code = copy.parentElement.querySelector('code');
      if (code) copyText(code.textContent).then(() => { copy.textContent = '복사됨'; setTimeout(() => { copy.textContent = '복사'; }, 1200); }, (e) => notice(e.message, 4000));
      return;
    }
    const tagEl = e.target.closest('a.tag');
    if (tagEl) { e.preventDefault(); showTag(tagEl.dataset.tag); return; }
    const embed = e.target.closest('.markdown-embed-title, .embed.is-unresolved');
    if (embed) { const host = embed.closest('[data-href]'); if (host) go(host.dataset.href, e); return; }
    const im = e.target.closest('img');
    if (im && !im.closest('a, .katex') && im.naturalWidth && !im.classList.contains('callout-icon')) { e.preventDefault(); openImageZoom(im.currentSrc || im.src, im.alt, im.dataset.asset); return; }
    const a = e.target.closest('a');
    if (!a) return;
    if (a.classList.contains('internal-link')) { e.preventDefault(); go(a.dataset.href, e); return; }
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      // 각주·되돌아가기: 주소(#fn1)를 바꾸지 않고 미리보기 안에서만 옮겨 간다
      const target = href.length > 1 && root.querySelector('[id="' + CSS.escape(decodeURIComponent(href.slice(1))) + '"]');
      if (target) { e.preventDefault(); target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.classList.add('is-flash'); setTimeout(() => target.classList.remove('is-flash'), 1200); }
      return;
    }
    e.preventDefault();
    openExternal(a.href);
  }
  el.preview.addEventListener('auxclick', (e) => {
    const a = e.target.closest('a.internal-link');
    if (a && e.button === 1) { e.preventDefault(); navigate(a.dataset.href, { newTab: true }); }
  });

  // 탭 막대
  el.tabBar.addEventListener('mousedown', (e) => {
    const close = e.target.closest('[data-close]');
    const t = e.target.closest('[data-tab]');
    if (close) { e.preventDefault(); e.stopPropagation(); closeTab(+close.dataset.close); return; }
    if (!t) return;
    if (e.button === 1) { e.preventDefault(); closeTab(+t.dataset.tab); return; }
    if (e.button === 0 && +t.dataset.tab !== activeTab) activateTab(+t.dataset.tab);
  });
  el.tabBar.addEventListener('dblclick', (e) => { if (e.target === el.tabBar) newTab(); });
  el.tabBar.addEventListener('contextmenu', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    e.preventDefault();
    const i = +t.dataset.tab;
    showMenu(e.clientX, e.clientY, [
      { title: '닫기', icon: 'x', run: () => closeTab(i) },
      { title: '다른 탭 모두 닫기', icon: 'x', run: () => { tabs = [tabs[i]]; activateTab(0); } },
      { title: '오른쪽 탭 모두 닫기', icon: 'x', run: () => { tabs = tabs.slice(0, i + 1); activateTab(Math.min(activeTab, i)); } }
    ]);
  });
  let dragTab = -1;
  el.tabBar.addEventListener('dragstart', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    dragTab = +t.dataset.tab;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'tab');
  });
  el.tabBar.addEventListener('dragover', (e) => { if (dragTab >= 0) { e.preventDefault(); e.stopPropagation(); } });
  el.tabBar.addEventListener('drop', (e) => {
    if (dragTab < 0) return;
    e.preventDefault(); e.stopPropagation();
    const t = e.target.closest('[data-tab]');
    const to = t ? +t.dataset.tab : tabs.length - 1;
    const activeObj = tab();
    const [moved] = tabs.splice(dragTab, 1);
    tabs.splice(to, 0, moved);
    activeTab = tabs.indexOf(activeObj);
    dragTab = -1;
    renderTabs();
    saveTabs();
  });
  el.tabBar.addEventListener('dragend', () => { dragTab = -1; });

  el.tree.addEventListener('mousedown', (e) => {
    const item = e.target.closest('.tree-item');
    if (item && item.dataset.path && e.button === 1) { e.preventDefault(); open(item.dataset.path, { newTab: true }); }
  });
  el.tree.addEventListener('click', (e) => {
    const item = e.target.closest('.tree-item');
    if (!item) return;
    treeTarget = item.dataset.path ? { path: item.dataset.path } : item.dataset.folder ? { folder: item.dataset.folder } : null;
    markTreeTarget();
    if (!isPhone()) el.tree.focus({ preventScroll: true });
    if (item.dataset.path) {
      open(item.dataset.path, { newTab: e.ctrlKey || e.metaKey });
      if (isPhone()) { settings.left = false; renderView(); }
    } else if (item.dataset.folder) {
      const f = item.dataset.folder;
      const set = new Set(settings.collapsed);
      const opening = set.has(f);
      opening ? set.delete(f) : set.add(f);
      settings.collapsed = Array.from(set);
      saveSettings();
      const kids = item.nextElementSibling && item.nextElementSibling.classList.contains('tree-children') ? item.nextElementSibling : null;
      const redraw = () => {
        // 접히는 동안(110ms) 다시 눌러 뒤집혔으면 앞의 것은 그만둔다 – 펼쳐 놓고 접힌 모양으로 남았다
        if (settings.collapsed.includes(f) === opening) return;
        el.tree._html = null;             // 접는 애니메이션이 목록을 직접 고쳤으므로 같은 내용이어도 다시 만든다
        renderTree();
        const it = el.tree.querySelector('.tree-item.is-folder[data-folder="' + CSS.escape(f) + '"]');
        if (!it) return;
        if (!opening) {
          // 위에 붙어 있던 폴더를 접으면 그 폴더는 원래 자리(한참 위)로 돌아가 화면에서 사라진다 → 눌렀던 자리에 보이게
          const up = el.tree.getBoundingClientRect().top + Math.min(+it.style.getPropertyValue('--depth') || 0, 2) * it.offsetHeight - it.getBoundingClientRect().top;
          if (up > 0) el.tree.scrollTop -= up;
        }
        if (!animOn()) return;
        // 화살표가 돌아가도록 이전 상태에서 시작
        it.classList.toggle('is-open', !opening);
        void it.offsetWidth;
        it.classList.toggle('is-open', opening);
        if (opening && it.nextElementSibling && it.nextElementSibling.classList.contains('tree-children')) flash(it.nextElementSibling, 'is-opening', 220);
      };
      if (!opening && kids && animOn()) { kids.classList.add('is-closing'); item.classList.remove('is-open'); setTimeout(redraw, 110); }
      else redraw();
    }
  });
  /* 파일 목록에서 끌어서 옮기기 – 노트·폴더를 다른 폴더 위(또는 목록의 빈 곳 = 맨 위)에 놓는다 */
  let treeDrag = null;   // { path } 또는 { folder }
  let treeDropEl = null;
  const treeDropMark = (node) => {
    if (treeDropEl === node) return;
    if (treeDropEl) treeDropEl.classList.remove('is-drop-target');
    treeDropEl = node;
    if (node) node.classList.add('is-drop-target');
  };
  // 놓을 곳: 폴더 줄이면 그 폴더, 노트 줄이면 그 노트가 든 폴더, 빈 곳이면 맨 위('')
  function treeDropFolder(e) {
    const item = e.target.closest('.tree-item');
    if (!item) return '';
    return item.dataset.folder != null ? item.dataset.folder : folderOf(item.dataset.path);
  }
  function treeCanDrop(folder) {
    if (!treeDrag) return false;
    if (treeDrag.path != null) return folderOf(treeDrag.path) !== folder;
    const f = treeDrag.folder;
    return folder !== f && !folder.startsWith(f + '/') && folderOf(f) !== folder;
  }
  async function moveIntoFolder(drag, folder) {
    const where = folder ? '“' + folder + '” 폴더' : '맨 위';
    if (drag.path != null) {
      const to = (folder ? folder + '/' : '') + drag.path.split('/').pop();
      if (files.has(to) || hasPathCI(to, drag.path)) { notice(where + '에 같은 이름의 노트가 이미 있습니다.'); return; }
      if (await renamePath(drag.path, to)) { expandTo(to); renderAll(); notice('“' + baseName(to) + '” 노트를 ' + josa(where, '로') + ' 옮겼습니다.'); }
      return;
    }
    const from = drag.folder, to = (folder ? folder + '/' : '') + from.split('/').pop();
    if (folderExists(to)) { notice(where + '에 같은 이름의 폴더가 이미 있습니다.'); return; }
    const r = await moveFolder(from, to);
    if (r) notice('“' + from.split('/').pop() + '” 폴더를 ' + josa(where, '로') + ' 옮겼습니다.' + (r.links ? ' 링크 ' + r.links + '개도 새 경로로 고쳤습니다.' : ''));
  }
  const folderExists = (f) => knownFolders().has(f) || Array.from(files.keys()).some(under(f));
  // 폴더째 옮기기 · 이름 바꾸기 – 그림 등 다른 파일도 함께 간다 → { links } (옮기지 못했으면 null)
  function moveFolder(from, to) {
    return oneByOne(async () => {
      const v = vault;
      await flushAll();
      const list = Array.from(files.keys()).filter(under(from)), there = (p) => to + p.slice(from.length);
      try {
        await lane(v, list.concat(list.map(there)), async () => {
          await v.renameFolder(from, to);
          for (const p of list) {
            const f = files.get(p);
            if (!f) continue;
            movePath(p, there(p));
            if (f.at === p) f.at = there(p);
            if (f.content !== f.disk) scheduleSave(there(p), 50);         // 옮기는 동안 더 쓴 글
          }
        });
      } catch (e) { notice('폴더를 옮기지 못했습니다: ' + errText(e), 6000); rescan(); return null; }
      rebuildIndex();
      let links = 0;
      for (const p of list) links += relink(p, there(p), { from, to });
      fixFolderAssetLinks(from, to);
      moveKnownFolder(from, to);
      moveTreeStyle(from, to, true);           // 노트가 없는 빈 폴더도 색 · 아이콘을 그대로
      // 접어 둔 폴더 상태도 새 경로로, 옮겨 간 곳은 펼친다
      settings.collapsed = settings.collapsed.map((c) => (c === from || c.startsWith(from + '/') ? to + c.slice(from.length) : c));
      saveSettings(); saveTabs();
      expandTo(to);
      if (editor.refresh) editor.refresh();
      if (sideEditor && sideEditor.refresh) sideEditor.refresh();
      renderAll();
      return { links };
    });
  }
  // Delete: 파일 목록에서 고른 노트·폴더 지우기 (Windows 탐색기처럼). 글을 고치는 중에는 Delete 가 글자를 지우므로 목록에 포커스가 있을 때만
  el.tree.addEventListener('keydown', (e) => {
    if (e.key !== 'Delete' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !treeTarget) return;
    if (treeTarget.path != null) { if (files.has(treeTarget.path)) { e.preventDefault(); askDelete(treeTarget.path); } }
    else if (treeTarget.folder) { e.preventDefault(); deleteFolder(treeTarget.folder); }
  });
  el.tree.addEventListener('dragstart', (e) => {
    const item = e.target.closest('.tree-item');
    if (!item) return;
    treeDrag = item.dataset.path != null ? { path: item.dataset.path } : { folder: item.dataset.folder };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', treeDrag.path != null ? baseName(treeDrag.path) : treeDrag.folder);
    item.classList.add('is-drag-source');
  });
  el.tree.addEventListener('dragover', (e) => {
    if (!treeDrag) return;
    const folder = treeDropFolder(e);
    if (!treeCanDrop(folder)) { treeDropMark(null); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    treeDropMark(folder ? el.tree.querySelector('.tree-item.is-folder[data-folder="' + CSS.escape(folder) + '"]') : el.tree);
  });
  el.tree.addEventListener('dragleave', (e) => { if (!el.tree.contains(e.relatedTarget)) treeDropMark(null); });
  el.tree.addEventListener('drop', (e) => {
    if (!treeDrag) return;
    e.preventDefault();
    e.stopPropagation();
    const drag = treeDrag, folder = treeDropFolder(e), ok = treeCanDrop(folder);
    treeDrag = null;
    treeDropMark(null);
    if (ok) moveIntoFolder(drag, folder);
  });
  el.tree.addEventListener('dragend', () => {
    treeDrag = null;
    treeDropMark(null);
    $$('.tree-item.is-drag-source', el.tree).forEach((n) => n.classList.remove('is-drag-source'));
  });
  el.tree.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (Date.now() - treeLongPressAt < 1200) return;      // Android: 길게 누르기로 이미 연 메뉴 – 브라우저의 contextmenu 는 무시
    treeMenu(e.target.closest('.tree-item'), e.clientX, e.clientY);
  });
  /* 손가락: 목록을 길게 누르면 같은 메뉴 (아이폰 Safari · 홈 화면 앱은 길게 눌러도 contextmenu 가 오지 않는다) */
  let treeLongPressAt = 0, treePress = null, treeMenuTouch = false;
  el.tree.addEventListener('touchstart', (e) => {
    treeMenuTouch = false;
    if (e.touches.length !== 1) { cancelPress(); return; }
    const t = e.touches[0];
    const item = e.target.closest('.tree-item');
    clearTimeout(treePress && treePress.timer);
    treePress = { x: t.clientX, y: t.clientY, item, timer: setTimeout(() => {
      if (!treePress) return;
      treeLongPressAt = Date.now(); treeMenuTouch = true;
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* 그대로 */ }
      treeMenu(treePress.item, treePress.x, treePress.y);
      treePress = null;
    }, 520) };
  }, { passive: true });
  const cancelPress = () => { if (treePress) { clearTimeout(treePress.timer); treePress = null; } };
  el.tree.addEventListener('touchmove', (e) => {
    if (!treePress) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - treePress.x, t.clientY - treePress.y) > 10) cancelPress();      // 스크롤하면 취소
  }, { passive: true });
  el.tree.addEventListener('touchend', (e) => {
    cancelPress();
    if (treeMenuTouch) { treeMenuTouch = false; e.preventDefault(); }       // 메뉴를 연 손가락을 뗄 때 노트가 열리지 않게
  });
  el.tree.addEventListener('touchcancel', cancelPress, { passive: true });
  el.tree.addEventListener('dragstart', cancelPress);
  function treeMenu(item, x, y) {
    if (!item) {
      showMenu(x, y, [
        { title: '새 노트', icon: 'file-plus', run: () => newNote('') },
        { title: '새 폴더', icon: 'folder-plus', run: () => newFolder('') }
      ]);
      return;
    }
    if (item.dataset.path) {
      const p = item.dataset.path;
      showMenu(x, y, [
        { title: '열기', icon: 'file', run: () => open(p) },
        { title: '새 탭에서 열기', icon: 'plus', run: () => open(p, { newTab: true }) },
        { title: '옆에 열기 (화면 나누기)', icon: 'columns', run: () => openSide(p) },
        { title: '이름 바꾸기', icon: 'rename', run: () => { open(p); focusTitle(); } },
        { title: '같은 폴더에 새 노트', icon: 'file-plus', run: () => newNote(folderOf(p)) },
        { title: '다른 폴더로 옮기기…', icon: 'folder-open', run: () => pickMoveTarget({ path: p }) },
        { title: isBookmarked(p) ? '북마크 지우기' : '북마크', icon: 'bookmark', run: () => toggleBookmark(p) },
        { title: '색 · 아이콘…', icon: 'palette', run: () => pickTreeStyle(p, false, x, y) },
        { title: '노트 기록 보기', icon: 'history', run: () => openHistory(p) },
        '-',
        { title: '삭제', icon: 'trash', danger: true, run: () => askDelete(p) }
      ]);
    } else {
      const f = item.dataset.folder;
      showMenu(x, y, [
        { title: '이 폴더에 새 노트', icon: 'file-plus', run: () => newNote(f) },
        { title: '하위 폴더 만들기', icon: 'folder-plus', run: () => newFolder(f) },
        { title: '폴더 이름 바꾸기', icon: 'rename', run: () => renameFolder(f) },
        { title: '다른 폴더로 옮기기…', icon: 'folder-open', run: () => pickMoveTarget({ folder: f }) },
        { title: '색 · 아이콘…', icon: 'palette', run: () => pickTreeStyle(f, true, x, y) },
        '-',
        { title: '폴더 삭제', icon: 'trash', danger: true, run: () => deleteFolder(f) }
      ]);
    }
  }
  /* 다른 폴더로 옮기기 – 끌어 놓기 대신 폴더를 골라서 (휴대폰은 끌어 놓기가 안 된다) */
  function pickMoveTarget(drag) {
    const src = drag.path != null ? drag.path : drag.folder;
    const here = folderOf(src);
    const all = new Set(knownFolders());
    for (const p of files.keys()) { let f = folderOf(p); while (f) { all.add(f); f = folderOf(f); } }
    const targets = [''].concat([...all].sort(treeCollator.compare)).filter((f) => f !== here &&
      !(drag.folder != null && (f === drag.folder || f.startsWith(drag.folder + '/'))));       // 폴더는 자기 안으로 옮길 수 없다
    modal.open({
      placeholder: '“' + baseName(src) + '” ' + (drag.folder != null ? '폴더를' : '노트를') + ' 옮길 곳…',
      help: [['↑ ↓', '이동'], ['↵', '옮기기'], ['esc', '닫기']],
      items: (q) => targets.map((f) => ({ f, m: q.trim() ? fuzzy(q, f || '맨 위') : { idx: [] } })).filter((x) => x.m)
        .sort((a, b) => (b.m.score || 0) - (a.m.score || 0)).slice(0, 200)
        .map(({ f, m }) => ({ html: f ? markHits(f, m.idx) : '맨 위 (보관함)', icon: f ? 'folder' : 'vault', run: () => moveIntoFolder(drag, f) }))
    });
  }
  function renameFolder(folder) {
    const dest = (v) => underFolder(folderOf(folder), folderName(v));
    ask('폴더의 새 이름', folder.split('/').pop(), async (name) => {
      const to = dest(name);
      if (!to || to === folder) return;
      const r = await moveFolder(folder, to);
      if (r && r.links) notice('폴더 이름을 바꾸고, 그 안의 노트를 가리키던 링크 ' + r.links + '개도 새 경로로 고쳤습니다.');
    }, {
      hint: '“위/아래” 처럼 / 를 쓰면 하위 폴더로 옮깁니다.',
      check: (v) => {
        const to = dest(v);
        if (!to) return noName(v);
        if (to.startsWith(folder + '/')) return '폴더를 자기 안으로 옮길 수 없습니다.';
        return to.toLowerCase() !== folder.toLowerCase() && folderExists(to) ? '같은 이름의 폴더가 이미 있습니다.' : '';       // 대소문자만 바꾸는 것은 된다
      }
    });
  }
  // 폴더를 옮긴 뒤: 그 폴더 안의 그림·PDF 를 경로로 가리키던 링크 (![](폴더/그림.png), ![[폴더/그림.png]])
  function fixFolderAssetLinks(from, to) {
    const map = { from, to };
    for (const p of Array.from(files.keys())) {
      const text = noteText(p);
      const next = outsideCode(text, (part) => rewriteMdLinks(part, folderOf(p), folderOf(p), null, null, () => {}, map)
        .replace(/(!?\[\[)([^\[\]|#\n]+\/[^\[\]|#\n]+)(?=[\]|#])/g, (m, open, target) => (/\.[a-z][a-z0-9]{1,4}$/i.test(target.trim()) && !/\.(md|markdown)$/i.test(target.trim()) && target.startsWith(from + '/') ? open + to + target.slice(from.length) : m)));   // 그림 · PDF 등 확장자가 있는 파일만 (확장자 없는 노트 링크는 노트를 옮길 때 고친다 – 휴지통에 있는 노트를 가리키는 링크까지 바꾸면 되살렸을 때 끊어진다)
      if (next !== text) setNoteText(p, next);
    }
  }
  function deleteFolder(folder) {
    const inside = Array.from(files.keys()).filter(under(folder));
    // 폴더 안의 그림 · PDF 도 함께 지운다 – 데스크톱은 Windows 휴지통으로, 그 밖에는 되살릴 수 없다
    const assets = vault.assets ? [...vault.assets.keys()].filter(under(folder)).length : 0;
    const where = vault.kind === 'native' ? ' (그림 · PDF 는 Windows 휴지통으로)' : ' (그림 · PDF 는 되살릴 수 없습니다)';
    const question = inside.length || assets ? '“' + folder + '” 폴더와 노트 ' + inside.length + '개' + (assets ? ', 그림 · PDF ' + assets + '개' : '') + '를 삭제할까요?' + (assets ? where : '') : '빈 폴더 “' + folder + '”를 삭제할까요?';
    confirmAsk(question, inside.length || assets ? '모두 삭제' : '삭제', () => oneByOne(() => deleteFolderInner(folder, assets)));
  }
  async function deleteFolderInner(folder, assets) {
    const v = vault;
    if (!native) await rescan();           // 다른 탭 · 다른 프로그램이 방금 넣거나 고친 노트까지 휴지통에 (Windows 앱은 폴더가 그대로 Windows 휴지통으로 간다)
    await flushAll();
    const list = Array.from(files).filter(([p]) => p.startsWith(folder + '/')), group = folder + '\u0000' + Date.now();          // 휴지통에서 폴더째 되살리기
    let ids = [];
    if (list.length) { try { ids = await trash.putAll(list.map(([p, f]) => [p, f.content]), group); } catch (e) { /* 휴지통을 못 쓰는 환경 – 지우기는 그대로 */ } }
    let r;
    try { r = v.removeFolder ? await lane(v, list.map(([p]) => p), () => v.removeFolder(folder, { deep: true })) : null; }
    catch (e) {
      // 다 지우지 못했다 – 실제로 지워진 것만 목록에서 빼고, 남은 노트의 휴지통 사본은 치운다
      notice('폴더를 지우지 못했습니다: ' + errText(e), 6000);
      await rescan();
      const left = list.map(([p], i) => (files.has(p) ? ids[i] : null)).filter((id) => id != null);
      if (left.length) side.run('trash', 'readwrite', (os) => { left.forEach((id) => os.delete(id)); }).catch(() => { /* 30일 뒤 비워진다 */ });
      return;
    }
    list.forEach(([p, f]) => { if (files.get(p) === f) dropPath(p); });
    rebuildIndex();
    activateTab(activeTab);
    const kept = r && r.removed === false;
    if (list.length || assets) notice('노트 ' + list.length + '개' + (assets ? '와 그림 · PDF ' + assets + '개' : '') + '를 지웠습니다.' + (kept ? ' 다른 파일 ' + r.others + '개가 있어 폴더는 남겼습니다.' : ''), 7000, list.length ? { label: '휴지통 열기', run: openTrash } : undefined);
    else if (kept) notice('다른 파일 ' + r.others + '개가 있어 폴더는 남겼습니다.', 6000);
    if (!kept) { moveTreeStyle(folder, null, true); moveKnownFolder(folder, null); }
    settings.collapsed = settings.collapsed.filter((c) => c !== folder && !c.startsWith(folder + '/'));
    saveSettings();
    memoMap.clear();
    renderAll();
  }

  el.rpane.addEventListener('click', (e) => {
    const o = e.target.closest('.outline-item');
    if (o) { scrollToLine(+o.dataset.line); return; }
    const ul = e.target.closest('.unlinked-link');
    if (ul) { e.stopPropagation(); const box = ul.closest('.unlinked-list'); if (box && box._list) linkMention(box._list[+ul.dataset.k]); return; }
    const del = e.target.closest('[data-bmdel]');
    if (del) { const x = bookmarks()[+del.dataset.bmdel]; if (x) toggleBookmark(x.path, x.heading); return; }
    const bm = e.target.closest('[data-bm]');
    if (bm) { openBookmarkAt(bookmarks()[+bm.dataset.bm], e.ctrlKey || e.metaKey); return; }
    const ol = e.target.closest('.outlink');
    if (ol) { navigate(ol.dataset.href, { newTab: e.ctrlKey || e.metaKey }); return; }
    const b = e.target.closest('.backlink');
    if (b) open(b.dataset.path, { line: +b.dataset.line });
  });
  $$('[data-rtab]').forEach((b) => b.addEventListener('click', () => showRight(b.dataset.rtab)));
  el.rpane.addEventListener('toggle', (e) => {
    if (!e.target.classList || !e.target.classList.contains('unlinked')) return;
    settings.unlinkedOpen = e.target.open; saveSettings();
    if (e.target.open) fillUnlinked();
  }, true);
  // 보기 단추만 (#view 도 data-mode 를 가지므로 button 으로 한정 – 아니면 화면 어디를 눌러도 편집기로 포커스가 간다)
  $$('button[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cmd]');
    if (c && !c.closest('#menu')) { e.preventDefault(); runCommand(c.dataset.cmd); }
  });
  document.addEventListener('mousedown', (e) => { if (isShown(el.menu) && !e.target.closest('#menu')) hideMenu(); });
  window.addEventListener('blur', hideMenu);

  // 그 단축키에 브라우저가 대신 하는 일: 인쇄 · 파일 열기 · 쪽 저장 · 앱을 떠나는 뒤로 / 앞으로 · 가려진 글 되돌리기
  const STARTLING = /^(palette:open|switcher:open|note:save|nav:back|nav:forward|editor:undo|editor:redo)$/;
  document.addEventListener('keydown', (e) => {
    let top = topLayer();
    if (top && top === el.menu) { if (menuKey(e)) return; top = topLayer(); }
    if (recording) return;
    const busy = top && !(graph && top === graph.wrap);
    for (const c of commands) {
      const hk = hotkeyOf(c);
      if (hk && matchHotkey(e, hk)) {
        // 창이 떠 있으면 하지 않는다 (설정은 제 단축키로 닫힌다). 브라우저가 대신 하면 놀라운 일만 막는다
        if (busy && !(top === sEl.root && c.id === 'app:settings')) {
          if (STARTLING.test(c.id) && !(editsText(e.target) && (c.when === hasEditor || (IS_MAC && /^Arrow/.test(e.key))))) e.preventDefault();
          return;
        }
        // 표 칸을 고치는 중: 서식 명령(굵게 · 형광펜 · 밑줄 …)은 그 칸의 글을 감싸고, 그 밖의 편집기 명령은 칸이 처리한다 (되돌리기 · 칸 이동 등)
        if (c.when === hasEditor && document.activeElement && document.activeElement.closest && document.activeElement.closest('.cm-fl-tcell')) {
          if (c.cell && activeCell()) { e.preventDefault(); e.stopPropagation(); runCommand(c.id); }
          return;
        }
        if (c.when === hasEditor && !ed().hasFocus()) {
          if (!hasEditor() || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) continue;      // 제목 · 찾기 칸에서 누른 Ctrl+Z 는 그 칸의 것
          ed().focus();
        }
        if (runCommand(c.id)) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
    }
  }, true);

  /* ------------------------------------------------------------------
   * 확대 · 축소
   *   편집기·읽기 보기에서 Ctrl+휠 · 트랙패드 모으기(Ctrl+휠로 온다) · 터치 두 손가락 → 글자 크기
   *   웹 앱에서는 페이지 전체가 확대되어 화면이 어긋나지 않게 브라우저 확대를 막는다
   * ------------------------------------------------------------------ */
  let wheelAcc = 0;
  document.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return;
    if (!el.view.contains(e.target) || (pdfBox && isShown(pdfBox))) return;
    e.preventDefault();
    wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    if (Math.abs(wheelAcc) < 40) return;
    liveFont(settings.fontSize + (wheelAcc < 0 ? 1 : -1));
    wheelAcc = 0;
  }, { passive: false });
  let pinch = null;
  const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.view.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) pinch = { d: touchDist(e.touches), size: settings.fontSize };
  }, { passive: true });
  el.view.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();                       // 페이지 확대 대신 글자 크기
    liveFont(pinch.size * touchDist(e.touches) / pinch.d);
  }, { passive: false });
  el.view.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
  // iOS Safari 의 페이지 확대(두 손가락 · 두 번 톡)를 막는다 – 앱 화면이 잘리거나 어긋나지 않게
  if (IS_IOS) {
    ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => { if (!e.target.closest || !e.target.closest('.img-zoom')) e.preventDefault(); }, { passive: false }));
  }

  /* 그림 크게 보기 – 읽기 보기에서 그림을 누르면 화면 가득. 휠 · 두 손가락 · 단추로 확대, 끌어서 옮기기 */
  function openImageZoom(src, alt, asset) {
    const box = document.createElement('div');
    box.className = 'img-zoom';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '그림 크게 보기');
    box.innerHTML = '<div class="img-zoom-bar"><span class="img-zoom-pct">100%</span>' +
      '<button class="icon-btn" data-z="out" title="축소" aria-label="축소">−</button><button class="icon-btn" data-z="in" title="확대" aria-label="확대">+</button>' +
      '<button class="icon-btn img-zoom-fit" data-z="fit" title="화면에 맞추기">맞춤</button><button class="icon-btn" data-z="close" title="닫기 (Esc)" aria-label="닫기">' + flIcon('x', 18) + '</button></div>' +
      '<div class="img-zoom-stage"><img alt=""></div>';
    const img = box.querySelector('img'), stage = box.querySelector('.img-zoom-stage'), pct = box.querySelector('.img-zoom-pct');
    img.src = src; img.alt = alt || '';
    let k = 1, fit = 1, x = 0, y = 0;
    const show = () => { img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')'; pct.textContent = Math.round(k * 100) + '%'; };
    const fitIn = () => {
      const r = stage.getBoundingClientRect(), w = img.naturalWidth || 1, h = img.naturalHeight || 1;
      fit = Math.min(1, (r.width - 32) / w, (r.height - 32) / h);
      k = fit; x = (r.width - w * k) / 2; y = (r.height - h * k) / 2; show();
    };
    // 화면의 점 (cx, cy) 을 중심으로 배율을 바꾼다
    const zoomAt = (nk, cx, cy) => {
      nk = Math.max(fit * 0.5, Math.min(8, nk));
      const r = stage.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
      x = px - (px - x) * nk / k; y = py - (py - y) * nk / k; k = nk; show();
    };
    const center = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    img.addEventListener('load', fitIn);
    if (img.complete) setTimeout(fitIn, 0);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(k * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), e.clientX, e.clientY); }, { passive: false });
    // 끌기(마우스·펜·손가락 하나)와 두 손가락 확대
    const pts = new Map(); let last = null, startD = 0, startK = 1;
    stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; if (pts.size === 2) { const [a, b2] = [...pts.values()]; startD = Math.hypot(a[0] - b2[0], a[1] - b2[1]); startK = k; } });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b2] = [...pts.values()]; const d = Math.hypot(a[0] - b2[0], a[1] - b2[1]); zoomAt(startK * d / startD, (a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2); return; }
      x += e.clientX - last[0]; y += e.clientY - last[1]; last = [e.clientX, e.clientY]; show();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size === 1) last = [...pts.values()][0]; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('dblclick', (e) => { if (k > fit * 1.05) fitIn(); else zoomAt(Math.max(1, fit * 2), e.clientX, e.clientY); });
    const close = () => { document.removeEventListener('keydown', onKey, true); box.remove(); leaveLayer(box); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(k * 1.25, ...center()); }
      else if (e.key === '-') { e.preventDefault(); zoomAt(k / 1.25, ...center()); }
      else if (e.key === '0') { e.preventDefault(); fitIn(); }
    };
    box.querySelector('.img-zoom-bar').addEventListener('click', (e) => {
      const b2 = e.target.closest('[data-z]'); if (!b2) return;
      if (b2.dataset.z === 'close') close(); else if (b2.dataset.z === 'fit') fitIn();
      else zoomAt(k * (b2.dataset.z === 'in' ? 1.25 : 0.8), ...center());
    });
    stage.addEventListener('click', (e) => { if (e.target === stage && k <= fit * 1.01) close(); });   // 빈 곳을 누르면 닫기
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(box);
    enterLayer(box);
    // 손글씨 그림이면 “고치기” 단추
    const path = asset && findAsset(asset);
    if (path && window.FluoriteInk && vault.readBinary && /\.png$/i.test(path)) {
      vault.readBinary(path).then((data) => {
        if (!data || !FluoriteInk.read(data) || !box.isConnected) return;
        const eb = document.createElement('button');
        eb.className = 'mod-button img-zoom-edit'; eb.textContent = '손글씨 고치기';
        eb.addEventListener('click', () => { close(); editInk(path); });
        box.querySelector('.img-zoom-bar').prepend(eb);
      }).catch(() => { /* 그대로 */ });
    }
    return box;
  }

  // 파일 끌어다 놓기
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) { dragDepth++; el.app.classList.add('is-dragging'); } });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; el.app.classList.remove('is-dragging'); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    dragDepth = 0;
    el.app.classList.remove('is-dragging');
    const list = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
    if (!list.length) return;
    e.preventDefault();
    let last = null;
    for (const f of list) {
      const path = uniquePath('', cleanName(f.name.replace(/\.(md|markdown|txt)$/i, '')) || '가져온 노트');
      last = await createFile(path, FluoriteText.decode(new Uint8Array(await f.arrayBuffer())));
    }
    notice('노트 ' + list.length + '개를 가져왔습니다.');
    if (last) open(last);
  });

  // 창을 닫을 때: 남은 글을 쓰고 닫는다. 그 자리에서 쓸 수 없는 것(옮기는 중 · 암호화하는 중 · 디스크가 막힘)은 닫기를 미루고 마저 쓴 뒤 스스로 닫는다
  let closeNow = false, closing = false;
  window.addEventListener('beforeunload', (e) => {
    if (closeNow) return;
    const v = vault, left = () => Array.from(files).filter(([p, f]) => isDirty(p, f));
    const titleEdit = !!current && document.activeElement === el.title && el.title.value.trim() !== '' && el.title.value !== baseName(current);
    if (v.writeSync && !moving) {
      for (const [p, f] of left()) {
        if (f.content === f.disk || laneBusy(v, p)) continue;
        try {
          const r = v.writeSync(p, f.content, f.disk === undefined ? null : { sig: f.sig, text: f.disk });
          if (r && !r.changed && !r.error) { f.disk = f.content; f.sig = r.sig; f.at = p; stamp(f); syncDirty = true; }
        } catch (err) { /* 아래에서 */ }
      }
    }
    const rest = left();
    if (native) {
      if (!rest.length && !moving && !titleEdit && !syncLeft()) return;
      e.preventDefault(); e.returnValue = '';
      finishAndClose(titleEdit);
      return;
    }
    if (!rest.length) return;
    flushAll(); jot();
    // 웹 앱은 적어 둔 것(jot)이 있으니 그냥 닫는다 – 이미 쓰지 못하고 있는 글이나 아직 암호화하지 못한 글이 있을 때만 붙잡는다
    if (v.web && jotted && !unsaved.size && !rest.some(([p]) => unlocked.has(p))) return;
    e.preventDefault();
    e.returnValue = '';
  });
  async function finishAndClose(titleEdit) {
    if (closing) return;
    closing = true;
    try {
      if (titleEdit) await commitTitle();
      const save = () => Promise.race([(async () => { if (moving) await moving; return flushAll(); })(), new Promise((res) => setTimeout(() => res(false), 15000))]);
      let ok = await save();
      if (ok && syncLeft()) { notice('동기화하고 닫는 중…', 9000); await syncLast(); ok = await save(); }      // 맞추는 동안 받은 글 · 더 쓴 글까지
      if (ok) { closeNow = true; window.close(); return; }
      const left = Array.from(files).filter(([p, f]) => isDirty(p, f)), why = (unsaved.values().next().value || {}).why;
      confirmAsk('저장하지 못한 노트가 ' + left.length + '개 있습니다 (' + left.slice(0, 3).map(([p]) => baseName(p)).join(', ') + ')' + (why ? ': ' + why : '') + '. 저장하지 않고 닫을까요?', '글을 앱의 휴지통에 남기고 닫기', async () => {
        try { await trash.putAll(left.map(([p, f]) => [p, f.content])); } catch (e) { notice('휴지통에도 남기지 못했습니다: ' + errText(e) + '. 글을 복사해 두고 닫으세요.', 9000); return; }
        closeNow = true; window.close();
      }, 'x');
    } finally { closing = false; }
  }
  // 다른 앱 · 다른 탭으로 넘어갈 때도 바로 쓴다 (휴대폰은 뒤로 간 앱을 말없이 끈다)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { flushAll(); jot(); keepPlace(); } });
  window.addEventListener('pagehide', () => { flushAll(); jot(); disownJot(); keepPlace(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) ownJot(); });        // 뒤로 가기로 그대로 되살아난 탭
  window.addEventListener('resize', () => { clearTimeout(window.__flr); window.__flr = setTimeout(() => { renderPreview(); }, 150); });
  try {
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (!settings.theme) applyTheme(); });
  } catch (e) { /* 오래된 브라우저 */ }

  /* ------------------------------------------------------------------
   * 시작
   * ------------------------------------------------------------------ */
  $$('[data-icon]').forEach((n) => { n.innerHTML = flIcon(n.dataset.icon); });
  refreshHotkeyHints();
  applySettings();
  if (isPhone()) settings.left = false;
  applyTheme();
  renderView();             // 보관함을 여는 동안에도 사이드바 · 보기 방식은 설정대로

  // Android 앱 시작: 문서/Fluorite 보관함, 뒤로 단추, 앱이 뒤로 갈 때 저장
  async function startMobile() {
    try { APP_VERSION = (await mobile.App.getInfo()).version || APP_VERSION; } catch (e) { /* 그대로 */ }
    mobile.App.addListener('pause', () => { flushAll(); jot(); keepPlace(); });
    mobile.App.addListener('resume', async () => {
      rescan();
      mobileUpdateOnResume();
      if (mobileAskedAllFiles && vault.kind === 'mobile' && !vault.isDocuments) {      // 설정에서 허용하고 돌아왔는지
        mobileAskedAllFiles = false;
        if (!(await documentsUsable())) { notice('허용되었습니다. 설정 → 일반 → “문서/Fluorite 로 옮기기”를 누르세요.', 9000); openSettings('general'); }
      }
    });
    mobile.App.addListener('backButton', onBackButton);
    try {
      await switchVault(await openMobileVault());
      if (!vault.isDocuments && settings.mobileLocation === 'documents') notice('“모든 파일 접근”이 꺼져 있어 앱 전용 폴더에 저장합니다. 설정 → 일반에서 다시 옮길 수 있습니다.', 9000);
      else if (!vault.isDocuments && settings.mobileLocation !== 'app' && !settings.mobileToldApp) {   // 처음 한 번만 알린다
        settings.mobileToldApp = true; saveSettings();
        notice('노트를 앱 전용 폴더에 저장합니다. 문서/Fluorite 에 두려면 설정 → 일반 → 저장 위치에서 옮기세요.', 9000);
      }
    } catch (e) {
      console.warn(e);
      try { await switchVault(new MobileVault(mobile.Directory.External || mobile.Directory.Data, 'Fluorite')); }
      catch (e2) { notice('보관함을 열지 못했습니다: ' + errText(e2 || e) + '. 앱을 껐다 켜거나 설정 → 일반 → 저장 위치를 확인하세요.', 15000); renderAll(); }
    }
    announceUpdated();
    if (mobile.AppUpdate && settings.autoUpdate !== false) setTimeout(() => checkMobileUpdate(), 6000);
  }
  // 새 버전으로 처음 켰을 때 한 번 알린다 (Android 앱 · 웹 앱)
  function announceUpdated() {
    let last = '';
    try { last = localStorage.getItem('fl-last-version') || ''; if (APP_VERSION) localStorage.setItem('fl-last-version', APP_VERSION); } catch (e) { /* 그대로 */ }
    if (last && APP_VERSION && newerVersion(APP_VERSION, last)) {
      notice('Fluorite ' + josa(APP_VERSION, '로') + ' 업데이트했습니다.', 7000, { label: '새 소식', run: () => openExternal('https://github.com/2718challenger/fluorite/releases/tag/v' + APP_VERSION) });
    }
  }
  /* 웹 앱(아이폰 홈 화면 등): 서비스 워커가 새 버전을 받으면 (js/web.js 가 fl-sw-updated 를 보낸다)
   *   – 앱을 보고 있지 않으면 저장하고 바로 다시 불러오고, 보고 있으면 “다시 불러오기” 단추를 띄운다
   *   예전에는 새 버전을 받아 두기만 해서 앱을 한 번 더 껐다 켜야 바뀌었다 */
  let swUpdatePending = false;
  const reloadForUpdate = async () => {
    if (!(await flushAll())) { if (unsaved.size) tellUnsaved(); return; }        // 저장하지 못한 글이 있으면 다시 불러오지 않는다
    swUpdatePending = false;
    location.reload();
  };
  window.addEventListener('fl-sw-updated', () => {
    if (!web) return;
    swUpdatePending = true;
    if (document.hidden) { reloadForUpdate(); return; }
    notice('새 버전을 받았습니다. 다시 불러오면 바뀝니다.', 20000, { label: '다시 불러오기', run: reloadForUpdate });
  });
  document.addEventListener('visibilitychange', () => { if (web && swUpdatePending && document.hidden) reloadForUpdate(); });
  // 뒤로 가기 단추: 위에 떠 있는 것부터 하나씩 닫고, 닫을 것이 없으면 앞에 보던 노트로, 그것도 없으면 앱을 내린다
  function onBackButton() {
    if (closeTopLayer()) return;
    // 찾기 막대 – 거기에 Esc 를 누른 것처럼
    const esc = (sel) => {
      const n = $$(sel).reverse().find((x) => isShown(x) && x.getClientRects().length);
      if (n) n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return !!n;
    };
    if (esc('.preview-find-input, .cm-search input')) return;
    if (isPhone() && settings.left) { settings.left = false; saveSettings(); renderView(); return; }
    const hist = tab() && tab().history;
    if (hist && hist.i > 0) { runCommand('nav:back'); return; }
    flushAll().then(() => mobile.App.minimizeApp());
  }

  async function start() {
    if (native && native.version) { try { APP_VERSION = await native.version(); } catch (e) { /* 그대로 */ } }
    if (native && native.update) {
      try { nativeConfig = (await native.config.get()) || {}; updateStatus = (await native.update.state()) || updateStatus; } catch (e) { /* 그대로 */ }
      native.update.onStatus((st) => {
        const was = updateStatus.state;
        updateStatus = st;
        if (updateSection.refresh) updateSection.refresh();
        if (st.state === 'ready' && was !== 'ready') notice('새 버전 ' + josa(st.version, '을') + ' 내려받았습니다. 앱을 끄면 설치됩니다. (명령: 업데이트 설치)', 8000);
      });
    }
    if (mobile) { await startMobile(); return; }
    if (!native) { await switchVault(vault); if (web) announceUpdated(); return; }
    // 데스크톱: 마지막 보관함 → 없으면 문서\Fluorite 를 만들고 안내 노트를 넣는다
    try {
      const v = await native.vault.initial();
      if (v.created) {
        for (const [p, c] of Object.entries(window.FL_WELCOME || {})) await native.vault.write(v.root, p, c, null);
        settings.lastOpenByVault = Object.assign({}, settings.lastOpenByVault, { ['native:' + v.root]: 'Fluorite에 오신 것을 환영합니다.md' });
      }
      await switchVault(new NativeVault(v.root, !!v.missing));
      if (v.missing) notice('지난번 보관함 폴더가 없습니다: ' + v.missing + ' – 대신 “' + vault.name + '” 보관함을 열었습니다.', 15000, { label: '다른 폴더 열기', run: openFolder });
    } catch (e) {
      notice('보관함을 열지 못했습니다: ' + errText(e), 15000, { label: '다른 폴더 열기', run: openFolder });
      renderAll();
    }
  }
  const starting = start();
  starting.catch(() => { /* 아래에서 */ }).then(() => { doneOpening(); opened(); });
  starting.then(() => { scheduleAutoSync(); setTimeout(autoSync, 2500); return trash.purge(); }).catch(() => { /* 휴지통 정리 · 동기화는 다음에 */ });

  // 디버그·테스트용
  window.fluorite = {
    commands, runCommand, open, navigate, editor, files: () => files, fuzzy, attachFiles, searchVault, createFile, rename: renamePath, get graph() { return graph; },
    deletePath, trash, noteHistory, openHistory, flushAll, openPdf, closePdf, pdfNotes, sync: (o) => syncNow(o), rescan, unsaved: () => [...unsaved.keys()], vault: () => vault,
    get current() { return current; }, get tabs() { return tabs.map((t) => t.path); }, get activeTab() { return activeTab; }
  };
})();
