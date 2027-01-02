// Android 앱(Capacitor) 동작 테스트 – 실제 기기 대신 같은 모양의 가짜 Filesystem·App 플러그인을 넣고
// 휴대폰 화면(Pixel 7)에서 보관함 만들기·저장·이름 바꾸기·그림·뒤로 단추·백그라운드 저장을 확인한다.
// 실행: node test/mobile.test.js
'use strict';
const { chromium, devices } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

// 앱 안에서처럼 http 로 띄운다. file:// 로 열면 맨 먼저 도는 스크립트(아래 가짜 플러그인)가 저장소를 건드릴 때
// Chromium 이 localStorage 를 통째로 비우는 일이 가끔 있다 (새로고침 네 번에 한 번쯤 – 앱과는 상관없다)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const root = path.join(__dirname, '..'), full = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

// 브라우저 안에서 실행될 가짜 Capacitor (localStorage 에 파일을 둔다 → 새로고침해도 남는다)
function fakeCapacitor(opts) {
  const KEY = '__fakefs';
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const save = (fs) => localStorage.setItem(KEY, JSON.stringify(fs));
  const key = (o) => o.directory + ':' + o.path.replace(/\/+$/, '');
  const fail = (msg) => Promise.reject(new Error(msg));
  const listeners = {};
  window.__events = listeners;
  window.__fsLog = [];
  // denyDocuments: 문서 폴더가 아예 안 됨 / denyWrite: 읽기는 되는데 쓰기·폴더 만들기는 EACCES (Android 11+ 의 실제 모습)
  // 둘 다 window.__allowDocs 가 true 가 되면(“모든 파일 접근” 허용) 풀린다
  const deny = (o) => !window.__allowDocs && opts.denyDocuments && o.directory === 'DOCUMENTS';
  const denyW = (o) => !window.__allowDocs && (opts.denyWrite || opts.denyDocuments) && o.directory === 'DOCUMENTS';
  const EACCES = (o) => fail(o.path + ': open failed: EACCES (Permission denied)');
  // foreign: 예전 설치(다른 서명)가 문서/Fluorite 에 남긴 파일 – 목록에 안 보이고 읽기·덮어쓰기는 EACCES, 새 파일 쓰기는 된다
  if (opts.seed && !localStorage.getItem(KEY)) save(opts.seed);
  const hidden = (e) => e && e.foreign && !window.__allowDocs;
  // 휴대폰의 저장소처럼 대소문자를 가리지 않는다 – 있는 파일이면 그 이름으로
  const real = (fs, k) => { if (fs[k]) return k; const low = k.toLowerCase(); return Object.keys(fs).find((x) => x.toLowerCase() === low) || k; };
  const gone = (o, what) => fail("'" + what + "' failed because file at '" + o.path + "' does not exist.");
  // window.__fsFail(일, 경로) → 오류 글이면 그 일을 실패시킨다. 'half' 면 반만 쓰고 앱이 꺼진 것처럼
  const trip = (op, path) => window.__fsFail && window.__fsFail(op, path);
  const Filesystem = {
    async checkPermissions() { return { publicStorage: opts.denyDocuments ? 'denied' : 'granted' }; },
    async requestPermissions() { return { publicStorage: opts.denyDocuments ? 'denied' : 'granted' }; },
    async readdir(o) {
      if (deny(o)) return fail('Permission denied');
      const fs = load(), k = real(fs, key(o));
      if (!fs[k] || fs[k].type !== 'directory') return fail('Directory does not exist');
      const out = [];
      for (const [p, e] of Object.entries(fs)) {
        if (!p.startsWith(k + '/')) continue;
        const rest = p.slice(k.length + 1);
        if (rest.includes('/') || hidden(e)) continue;
        out.push({ name: rest, type: e.type, size: (e.data || '').length, mtime: e.mtime, uri: 'file:///storage/' + p.replace(':', '/') });
      }
      return { files: out };
    },
    async stat(o) { const fs = load(), e = fs[real(fs, key(o))]; return !e || hidden(e) ? gone(o, 'stat') : { name: o.path.split('/').pop(), type: e.type, size: (e.data || '').length, mtime: e.mtime }; },
    async mkdir(o) {
      if (deny(o) || denyW(o)) return EACCES(o);
      const fs = load(), k = real(fs, key(o));
      if (fs[k]) return fail('Directory exists');
      const parts = k.split('/');
      for (let i = 1; i <= parts.length; i++) { const d = real(fs, parts.slice(0, i).join('/')); parts.splice(0, i, ...d.split('/')); if (!fs[d]) fs[d] = { type: 'directory', mtime: Date.now() }; }
      save(fs);
    },
    async readFile(o) {
      const fs = load(), e = fs[real(fs, key(o))];
      if (hidden(e)) return EACCES(o);
      if (!e || e.type !== 'file') return gone(o, 'readFile');
      return { data: e.data };
    },
    async writeFile(o) {
      if (deny(o) || denyW(o)) return EACCES(o);
      const why = trip('write', o.path);
      if (why && why !== 'half') return fail(why);
      const fs = load(), parts = key(o).split('/');
      for (let i = 1; i < parts.length; i++) {
        const d = real(fs, parts.slice(0, i).join('/'));
        parts.splice(0, i, ...d.split('/'));
        if (!fs[d]) { if (!o.recursive) return fail('Parent missing'); fs[d] = { type: 'directory', mtime: Date.now() }; }
      }
      const k = real(fs, parts.join('/'));
      if (hidden(fs[k])) return EACCES(o);
      fs[k] = { type: 'file', data: why ? o.data.slice(0, o.data.length >> 1) : o.data, binary: !o.encoding, mtime: Date.now() };
      save(fs);
      if (why) return new Promise(() => {});
      window.__fsLog.push('write ' + o.path.replace(/\.fluorite-tmp$/, ''));
      return { uri: 'file:///storage/' + k.replace(':', '/') };
    },
    async appendFile(o) {
      if (deny(o) || denyW(o)) return EACCES(o);
      const fs = load(), k = real(fs, key(o));
      if (!fs[k]) return gone(o, 'appendFile');
      fs[k].data = o.encoding ? fs[k].data + o.data : btoa(atob(fs[k].data) + atob(o.data));
      save(fs);
    },
    async deleteFile(o) { const fs = load(), k = real(fs, key(o)); if (!fs[k]) return gone(o, 'deleteFile'); if (hidden(fs[k])) return EACCES(o); delete fs[k]; save(fs); },
    async rmdir(o) { const fs = load(), k = real(fs, key(o)); for (const p of Object.keys(fs)) if (p === k || p.startsWith(k + '/')) delete fs[p]; save(fs); },
    // 실제 플러그인(IONFILELocalFilesHelper)처럼: 폴더는 받는 쪽이 있으면 거절하고, 파일은 받는 쪽을 먼저 지우고 옮긴다
    async rename(o) {
      if (trip('rename', o.from)) return fail(trip('rename', o.from));
      const fs = load(), from = real(fs, o.directory + ':' + o.from), at = (o.toDirectory + ':' + o.to).split('/'), name = at.pop(), to = (at.length ? real(fs, at.join('/')) + '/' : '') + name, there = real(fs, to);
      if (!fs[from]) return gone({ path: o.from }, 'rename');
      if (at.length && !fs[real(fs, at.join('/'))]) return fail("Unable to copy/rename because the destination's parent directory does not exist");
      if (fs[from].type === 'directory' && fs[there]) return fail("'rename' failed because '" + o.to + "' already exists, cannot be overwritten.");
      if (hidden(fs[there])) return EACCES({ path: o.to });
      if (fs[there]) { delete fs[there]; save(fs); }
      if (!fs[from]) return fail("'rename' failed: unable to rename");
      for (const p of Object.keys(fs)) if (p === from || p.startsWith(from + '/')) { fs[to + p.slice(from.length)] = fs[p]; delete fs[p]; }
      save(fs);
      if (!/\.fluorite-tmp$/.test(o.from)) window.__fsLog.push('rename ' + o.from + ' → ' + o.to);
    }
  };
  window.FluoriteMobile = {
    platform: 'android',
    Filesystem,
    Directory: { Documents: 'DOCUMENTS', External: 'EXTERNAL', Data: 'DATA' },
    Encoding: { UTF8: 'utf8' },
    Capacitor: { convertFileSrc: (u) => u.replace('file://', 'https://localhost/_capacitor_file_') },
    SystemBars: { setStyle: async (s) => { window.__barStyle = s.style; } },
    StorageAccess: {
      status: async () => ({ sdk: 34, allFiles: !!window.__allowDocs || !(opts.denyWrite || opts.denyDocuments || opts.foreign) }),
      openSettings: async () => { window.__openedSettings = (window.__openedSettings || 0) + 1; }
    },
    WindowBackground: { setColor: async (o) => { (window.__bgLog = window.__bgLog || []).push(o.color); } },
    // 앱 업데이트 (android/…/AppUpdatePlugin.java) – opts.update 가 있을 때만
    AppUpdate: opts.update ? {
      status: async () => ({ canInstall: !!window.__canInstall, sdk: 34 }),
      addListener: async (n, fn) => { window.__updProgress = fn; return { remove() { window.__updProgress = null; } }; },
      download: async (o) => {
        (window.__dl = window.__dl || []).push(o);
        if (window.__updProgress) window.__updProgress({ percent: 42 });
        return { path: '/data/user/0/app.fluorite.notes/cache/updates/' + o.name, versionName: '10.0.0', versionCode: 100000, newer: true, signerKnown: true, sameSigner: !opts.update.otherSigner };
      },
      install: async (o) => { (window.__inst = window.__inst || []).push(o.path.split('/').pop() + (window.__canInstall ? ' 설치 화면' : ' 허용 필요')); return window.__canInstall ? { started: true } : { needsPermission: true }; },
      clear: async () => { window.__cleared = (window.__cleared || 0) + 1; return { removed: 0 }; }
    } : undefined,
    App: {
      getInfo: async () => ({ version: '9.9.9' }),
      addListener: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); return { remove() {} }; },
      minimizeApp: async () => { window.__minimized = (window.__minimized || 0) + 1; }
    }
  };
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = await chromium.launch();
  const ok = (m) => console.log('  ✓ ' + m);
  const page = async (opts = {}, setup) => {
    const dev = { ...devices['Pixel 7'] };
    if (opts.land) dev.viewport = { width: dev.viewport.height, height: dev.viewport.width };   // 가로로 돌린 휴대폰
    const ctx = await b.newContext({ ...dev, locale: 'ko-KR' });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(fakeCapacitor, opts);
    if (setup) await setup(p);
    await p.goto('http://127.0.0.1:' + server.address().port + '/index.html');
    await p.waitForFunction(() => window.fluorite && window.fluorite.current, null, { timeout: 15000 });
    await p.waitForTimeout(200);
    return { p, ctx, errs };
  };
  const fsGet = (p, k) => p.evaluate((k) => (JSON.parse(localStorage.getItem('__fakefs') || '{}')[k] || {}).data, k);
  const fire = (p, name, arg) => p.evaluate(([n, a]) => (window.__events[n] || []).forEach((f) => f(a || {})), [name, arg]);

  // 1. 첫 실행: 문서/Fluorite 에 안내 노트
  const { p, ctx, errs } = await page();
  const st = await p.evaluate(() => ({ mobile: document.body.classList.contains('is-mobile'), cur: fluorite.current }));
  assert.ok(st.mobile, 'is-mobile');
  assert.strictEqual(st.cur, 'Fluorite에 오신 것을 환영합니다.md');
  assert.ok((await fsGet(p, 'DOCUMENTS:Fluorite/Fluorite 문법 안내.md')).includes('Fluorite'), '안내 노트 파일');
  assert.ok(await fsGet(p, 'DOCUMENTS:Fluorite/광물 노트/형석.md'));
  ok('첫 실행 시 문서/Fluorite 보관함과 안내 노트 생성, 휴대폰 화면(is-mobile)');

  // 1-1. 창 바탕색(상태 표시줄 뒤)이 앱 테마와 같다 → 폰이 라이트 모드여도 다크 앱의 위쪽에 흰 띠가 없다
  const bg = await p.evaluate(() => ({ log: window.__bgLog, bar: window.__barStyle, theme: document.documentElement.dataset.theme, css: getComputedStyle(document.documentElement).getPropertyValue('--bg-secondary-alt').trim() }));
  assert.ok(bg.log && /^#[0-9a-f]{6}$/.test(bg.log[bg.log.length - 1]), JSON.stringify(bg));
  await p.evaluate(() => fluorite.runCommand('app:toggle-theme')); await p.waitForTimeout(150);
  const bg2 = await p.evaluate(() => ({ log: window.__bgLog, bar: window.__barStyle, theme: document.documentElement.dataset.theme }));
  assert.notStrictEqual(bg2.log[bg2.log.length - 1], bg.log[bg.log.length - 1], '테마를 바꾸면 창 바탕색도 바뀜');
  assert.strictEqual(bg2.bar, bg2.theme === 'dark' ? 'DARK' : 'LIGHT');
  await p.evaluate(() => fluorite.runCommand('app:toggle-theme')); await p.waitForTimeout(100);
  ok('Android 창 바탕색이 테마를 따라 바뀜 (' + bg.theme + ' ' + bg.log[bg.log.length - 1] + ' → ' + bg2.theme + ' ' + bg2.log[bg2.log.length - 1] + '), 상태 표시줄 글자색도 함께');

  // 2. 새 노트 · 입력 · 저장
  await p.evaluate(async () => { await fluorite.createFile('휴대폰 메모.md', ''); fluorite.open('휴대폰 메모.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(150);
  await p.evaluate(() => fluorite.editor.view.focus());
  await p.keyboard.type('지하철에서 쓴 메모 ==중요==');
  await p.waitForTimeout(900);
  assert.strictEqual(await fsGet(p, 'DOCUMENTS:Fluorite/휴대폰 메모.md'), '지하철에서 쓴 메모 ==중요==');
  ok('새 노트를 만들고 쓰면 파일로 저장');

  // 3. 키보드 위 편집 도구: 눌러도 키보드(포커스)가 닫히지 않음
  assert.ok(await p.isVisible('#mobile-toolbar'), '편집 중 편집 도구 보임');
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }); });
  await p.tap('#mobile-toolbar [data-cmd="fmt:bold"]');
  await p.waitForTimeout(100);
  assert.strictEqual(await p.evaluate(() => fluorite.editor.getText()), '**지하철에서 쓴 메모 ==중요==**');
  assert.ok(await p.evaluate(() => fluorite.editor.view.hasFocus), '도구를 눌러도 편집기 포커스 유지');
  await p.tap('#mobile-toolbar [data-cmd="editor:undo"]');
  assert.strictEqual(await p.evaluate(() => fluorite.editor.getText()), '지하철에서 쓴 메모 ==중요==');
  await p.tap('#mobile-toolbar [data-cmd="editor:hide-keyboard"]');
  await p.waitForTimeout(100);
  assert.ok(!(await p.isVisible('#mobile-toolbar')), '키보드 닫기 → 편집 도구 숨김');
  ok('키보드 위 편집 도구: 굵게·실행 취소, 눌러도 포커스 유지, 키보드 닫기');

  const prevNote = await p.evaluate(() => fluorite.current);
  // 3-0. 넓은 표 · 넓은 $$ 수식이 있어도 편집 화면이 휴대폰 폭을 넘지 않고, 표 칸을 고칠 때도 편집 도구가 보이며 그 칸에 작동
  await p.evaluate(async () => {
    await fluorite.createFile('폰 넓은 표.md', '# 휴대폰 화면 폭에서 감싸져야 하는 아주 긴 제목 줄입니다 가나다라마바사\n\n| 열1 | 열2 | 열3 | 열4 | 열5 | 열6 | 열7 |\n|---|---|---|---|---|---|---|\n| 가나다라마바사 | 가나다라마바사 | 가나다라마바사 | 가나다라마바사 | 가나다라마바사 | 가나다라마바사 | 가나다라마바사 |\n\n$$\n\\sum_{k=1}^{n} k^2 = \\frac{n(n+1)(2n+1)}{6} = \\int_0^1 x^2\\,dx + a + b + c + d + e + f\n$$\n\n| 가 | 나 |\n| - | - |\n| 사과 | 배 |\n');
    fluorite.open('폰 넓은 표.md'); fluorite.runCommand('view:edit');
  });
  await p.waitForTimeout(700);
  const fit = await p.evaluate(() => { const pane = document.querySelector('#editor-pane'); return { pane: pane.scrollWidth - pane.clientWidth, content: Math.round(document.querySelector('.cm-content').getBoundingClientRect().right - innerWidth) }; });
  assert.ok(fit.pane <= 1 && fit.content <= 0, '넓은 표 · 수식이 편집 화면을 넓히지 않음 ' + JSON.stringify(fit));
  await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid')[1].scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
  await p.tap('.cm-fl-tgrid >> nth=1 >> .cm-fl-tcell[data-r="1"][data-c="0"]'); await p.waitForTimeout(250);
  assert.ok(await p.isVisible('#mobile-toolbar'), '표 칸을 고칠 때도 편집 도구 보임');
  await p.evaluate(() => { const el = document.querySelector('.cm-fl-tcell.is-editing'); const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.tap('#mobile-toolbar [data-cmd="fmt:highlight"]'); await p.waitForTimeout(250);
  assert.ok((await p.evaluate(() => fluorite.editor.getText())).includes('| ==사과== | 배 |'), '편집 도구의 형광펜이 그 칸에');
  await p.tap('#mobile-toolbar [data-cmd="editor:indent"]'); await p.waitForTimeout(250);
  assert.strictEqual(await p.evaluate(() => { const c = document.querySelector('.cm-fl-tcell.is-editing'); return c && c.dataset.c; }), '1', '들여쓰기 → 다음 칸');
  await p.tap('#mobile-toolbar [data-cmd="editor:hide-keyboard"]'); await p.waitForTimeout(150);
  assert.ok(!(await p.isVisible('#mobile-toolbar')), '표 칸에서 키보드 닫기');
  ok('휴대폰 편집 화면: 넓은 표 · 수식이 화면 폭을 넘지 않음, 표 칸에서 편집 도구(형광펜 · 다음 칸 · 키보드 닫기)');
  await p.evaluate((n) => { fluorite.open(n); fluorite.runCommand('view:edit'); }, prevNote); await p.waitForTimeout(300);

  // 3-0-1. 그래프 보기는 손가락으로: 화면에 맞춰 열리고, 끌어 옮기기 · 두 손가락 확대 · 짧게 눌러 열기
  await p.evaluate(() => fluorite.runCommand('graph:open')); await p.waitForTimeout(4500);
  const gfit = await p.evaluate(() => {
    const g = fluorite.graph, r = document.querySelector('.graph-view canvas').getBoundingClientRect();
    const xs = g.nodes.map((n) => r.left + g.view.x + n.x * g.view.k), ys = g.nodes.map((n) => r.top + g.view.y + n.y * g.view.k);
    return Math.min(...xs) >= r.left && Math.max(...xs) <= r.right && Math.min(...ys) >= r.top && Math.max(...ys) <= r.bottom;
  });
  assert.ok(gfit, '그래프의 모든 점이 화면 안');
  const touch = (steps) => p.evaluate((steps) => {
    const c = document.querySelector('.graph-view canvas');
    for (const [type, id, x, y] of steps) c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
  }, steps);
  const gv = () => p.evaluate(() => ({ ...fluorite.graph.view }));
  const g0 = await gv();
  await touch([['pointerdown', 1, 30, 650], ['pointermove', 1, 40, 660], ['pointermove', 1, 90, 700], ['pointerup', 1, 90, 700]]);
  const g1 = await gv();
  assert.deepStrictEqual([Math.round(g1.x - g0.x), Math.round(g1.y - g0.y)], [60, 50], '손가락으로 끌어 옮기기');
  await touch([['pointerdown', 1, 150, 500], ['pointerdown', 2, 250, 500], ['pointermove', 1, 100, 500], ['pointermove', 2, 300, 500], ['pointerup', 1, 100, 500], ['pointerup', 2, 300, 500]]);
  assert.ok(Math.abs((await gv()).k / g1.k - 2) < 0.01, '두 손가락으로 벌리면 두 배');
  const gat = await p.evaluate(() => {
    const g = fluorite.graph, n = g.nodes.find((x) => x.p === '광물 노트/형석.md'), r = document.querySelector('.graph-view canvas').getBoundingClientRect();
    return { x: r.left + g.view.x + n.x * g.view.k, y: r.top + g.view.y + n.y * g.view.k };
  });
  await touch([['pointerdown', 1, gat.x + 4, gat.y + 3], ['pointermove', 1, gat.x + 6, gat.y + 4], ['pointerup', 1, gat.x + 6, gat.y + 4]]);
  await p.waitForTimeout(300);
  assert.deepStrictEqual([!!(await p.$('.graph-view')), await p.evaluate(() => fluorite.current)], [false, '광물 노트/형석.md'], '점을 짧게 누르면(손가락 떨림 포함) 그 노트');
  ok('그래프 보기 (휴대폰): 화면에 맞춰 열림 · 손가락 끌기 · 두 손가락 확대 · 짧게 눌러 열기');

  // 3-0-2. 닫힌 서랍의 보관함 단추를 기준으로 열던 보관함 메뉴가 화면 밖에 떴다 · 공부 기록 잔디는 최근 달이 보이게 · 창 아래 단추
  await p.evaluate(() => fluorite.runCommand('vault:menu')); await p.waitForTimeout(300);
  const vm = await p.evaluate(() => { const r = document.querySelector('#menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && r.width > 100; });
  assert.ok(vm, '보관함 메뉴가 화면 안');
  await p.keyboard.press('Escape'); await p.mouse.click(5, 300); await p.waitForTimeout(200);
  await p.evaluate(() => fluorite.runCommand('study:open')); await p.waitForTimeout(400);
  assert.ok(await p.evaluate(() => { const g = document.querySelector('.study-graph'); return g.scrollWidth > g.clientWidth && g.scrollLeft + g.clientWidth >= g.scrollWidth - 2; }), '잔디: 오른쪽 끝(최근)');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.evaluate(() => fluorite.runCommand('palette:open')); await p.waitForTimeout(250);
  assert.strictEqual(await p.textContent('#modal-help'), '닫기', '명령 팔레트: 키 안내 대신 닫기 단추');
  await p.tap('#modal-help [data-act="close"]'); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.querySelector('#modal').hidden), '닫기 단추로 닫힘');
  await p.evaluate(() => fluorite.runCommand('folder:new')); await p.waitForTimeout(250);
  await p.fill('#modal-input', '폰 폴더');
  await p.tap('#modal-help [data-act="ok"]'); await p.waitForTimeout(400);
  assert.ok(await p.evaluate(() => !!(JSON.parse(localStorage.getItem('__fakefs') || '{}')['DOCUMENTS:Fluorite/폰 폴더'])), '묻는 창의 확인 단추 → 폴더 만듦');
  await p.evaluate(() => { if (!document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); }); await p.waitForTimeout(400);
  ok('휴대폰: 보관함 메뉴가 화면 안, 공부 기록 잔디는 최근 달부터, 창 아래 닫기 · 취소 · 확인 단추');
  await p.evaluate((n) => { fluorite.open(n); fluorite.runCommand('view:edit'); }, prevNote); await p.waitForTimeout(300);

  // 3-1. 휴대폰 키보드는 글자를 조합 입력으로 넣어 스니펫이 바로 안 바뀔 수 있으므로, 도구 막대의 “스니펫 펼치기” 로 바꾼다
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '$sum$' }, selection: { anchor: 4 } }); });
  await p.tap('#mobile-toolbar [data-cmd="latex:expand"]'); await p.waitForTimeout(100);
  assert.strictEqual(await p.evaluate(() => fluorite.editor.getText()), '$\\sum_{n=1}^{\\infty} $');
  assert.ok(await p.evaluate(() => fluorite.editor.view.hasFocus), '단추를 눌러도 키보드 유지');
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '지하철에서 쓴 메모 ==중요==' } }); });
  ok('편집 도구의 “수식 스니펫 펼치기” 단추: sum → \\sum_{…}, 키보드 유지');

  // 4. 앱이 백그라운드로 가면(pause) 바로 저장
  await p.evaluate(() => fluorite.editor.view.focus());
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.keyboard.type(' 끝');
  await fire(p, 'pause');
  await p.waitForTimeout(150);
  assert.strictEqual(await fsGet(p, 'DOCUMENTS:Fluorite/휴대폰 메모.md'), '지하철에서 쓴 메모 ==중요== 끝');
  ok('앱이 뒤로 가면(pause) 기다리지 않고 바로 저장');

  // 5. 이름 바꾸기 → 파일 이동
  await p.evaluate(() => fluorite.rename('휴대폰 메모.md', '메모/휴대폰 메모 2.md'));
  await p.waitForTimeout(200);
  assert.strictEqual(await fsGet(p, 'DOCUMENTS:Fluorite/메모/휴대폰 메모 2.md'), '지하철에서 쓴 메모 ==중요== 끝');
  assert.strictEqual(await fsGet(p, 'DOCUMENTS:Fluorite/휴대폰 메모.md'), undefined);
  ok('이름 바꾸기·폴더로 옮기기 → 파일 이동');

  // 6. 그림 붙여넣기 → 첨부 폴더, 화면에는 앱 주소(convertFileSrc)로 표시
  await p.evaluate(async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.length } });
    await fluorite.attachFiles([new File([png], '사진.png', { type: 'image/png' })], null, false);
    fluorite.runCommand('view:read');
  });
  await p.waitForTimeout(300);
  assert.ok(await fsGet(p, 'DOCUMENTS:Fluorite/첨부/사진.png'), '그림 파일');
  const src = await p.$eval('#preview img', (i) => i.getAttribute('src'));
  assert.ok(src.startsWith('https://localhost/_capacitor_file_/storage/DOCUMENTS/Fluorite/'), src);
  ok('그림 첨부 → 첨부/사진.png 저장, 앱 안 주소로 표시');

  // 7. 뒤로 단추: 서랍 닫기 → 명령 팔레트 닫기 → 이전 노트 → 앱 내리기
  await p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar'));
  assert.ok(await p.isVisible('#left'));
  await fire(p, 'backButton');
  await p.waitForTimeout(300);                       // 서랍이 미끄러져 닫히는 시간(0.2초)
  assert.ok(!(await p.isVisible('#left')), '뒤로 → 서랍 닫힘');
  await p.evaluate(() => fluorite.runCommand('palette:open'));
  await fire(p, 'backButton');
  assert.ok(await p.evaluate(() => document.querySelector('#modal').classList.contains('is-closing') || document.querySelector('#modal').hidden), '뒤로 → 바로 닫히기 시작');
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.querySelector('#modal').hidden), '뒤로 → 팔레트 닫힘');
  await p.evaluate(() => { fluorite.open('Fluorite 문법 안내.md'); });
  await p.waitForTimeout(100);
  await fire(p, 'backButton');
  await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => fluorite.current), '메모/휴대폰 메모 2.md', '뒤로 → 이전 노트');
  const before = await p.evaluate(() => window.__minimized || 0);
  for (let i = 0; i < 6; i++) { await fire(p, 'backButton'); await p.waitForTimeout(60); }
  assert.ok((await p.evaluate(() => window.__minimized || 0)) > before, '더 갈 곳이 없으면 앱을 내린다');
  ok('뒤로 단추: 서랍·팔레트 닫기, 이전 노트, 마지막엔 앱 내리기');

  // 8. 서랍: 어두운 곳을 누르면 닫히고, 노트를 고르면 닫힘
  await p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar'));
  await p.mouse.click(400, 500);
  await p.waitForTimeout(300);
  assert.ok(!(await p.isVisible('#left')), '바깥을 누르면 서랍이 닫힘');
  await p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar'));
  await p.click('#tree .tree-item.is-file >> text=Fluorite 문법 안내');
  await p.waitForTimeout(350);
  assert.ok(!(await p.isVisible('#left')) && (await p.evaluate(() => fluorite.current)) === 'Fluorite 문법 안내.md');
  ok('서랍: 바깥을 누르거나 노트를 고르면 닫힘');

  // 9. 내보내기는 보관함의 내보내기 폴더로, PDF·인쇄는 숨김
  await p.evaluate(() => fluorite.runCommand('export:md'));
  await p.waitForTimeout(200);
  assert.ok((await fsGet(p, 'DOCUMENTS:Fluorite/내보내기/Fluorite 문법 안내.md')).includes('Fluorite'));
  const cmds = await p.evaluate(() => fluorite.commands.filter((c) => !c.when || c.when()).map((c) => c.id));
  assert.ok(!cmds.includes('export:pdf') && !cmds.includes('export:print') && !cmds.includes('vault:open-folder'), JSON.stringify(cmds.filter((c) => /export|vault/.test(c))));
  // Word · 한글 문서도 휴대폰에서 만든다 (열어서 글 · 수식 · 표가 든 ZIP 인지), 두 번 저장하면 덮어쓴다
  for (const [id, ext, part, said] of [['export:docx', 'docx', 'word/document.xml', 'Word 문서로 저장했습니다: '], ['export:hwpx', 'hwpx', 'Contents/section0.xml', '한글 문서로 저장했습니다: '], ['export:docx', 'docx', 'word/document.xml', 'Word 문서로 저장했습니다: ']]) {
    await p.evaluate((x) => { document.querySelectorAll('.notice').forEach((n) => n.remove()); fluorite.runCommand(x); }, id);
    await p.waitForFunction((t) => [...document.querySelectorAll('.notice')].some((n) => n.textContent.includes(t)), said + '문서/Fluorite/내보내기/Fluorite 문법 안내.' + ext, { timeout: 15000 });
    const z = Buffer.from(await fsGet(p, 'DOCUMENTS:Fluorite/내보내기/Fluorite 문법 안내.' + ext), 'base64');
    assert.ok(z.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && z.includes(part) && z.length > 20000, id + ' ' + z.length);
  }
  ok('내보내기 → 문서/Fluorite/내보내기 (마크다운 · Word · 한글), Android 에서 안 되는 명령(PDF·인쇄·폴더 열기) 숨김');

  // 9-1. 백업은 보관함 바깥(휴대폰의 문서 폴더)에 zip 으로, 새로 깐 앱에서 가져온다. 큰 것은 나누어 쓴다
  {
    const zipOf = (buf, args) => { const at = path.join(require('os').tmpdir(), 'fluorite-mobile-' + process.pid + '.zip'); fs.writeFileSync(at, buf); try { return [at, require('child_process').execFileSync('unzip', [...args, at]).toString()]; } catch (e) { return [at, '실패 ' + e.stdout + e.stderr]; } };
    const said = (pg, re) => pg.waitForFunction((src) => [...document.querySelectorAll('.notice')].some((n) => new RegExp(src).test(n.textContent)), re.source, { timeout: 6000 });
    await p.evaluate(async () => { await fluorite.vault().writeBinary('첨부/점.png', Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))); await fluorite.createFile('과제/백업 시험.md', '그림 ![[점.png]]\n'); });
    await p.evaluate(() => fluorite.runCommand('vault:backup')); await said(p, /첨부 \d+개를 백업했습니다: 문서\/Fluorite 백업 \d{8}-\d{4}\.zip$/);
    const at = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('__fakefs'))).filter((k) => /\.zip$/.test(k)));
    assert.ok(at.length === 1 && /^DOCUMENTS:Fluorite 백업 /.test(at[0]), '보관함 바깥에 하나: ' + at);
    const [zipAt, list] = zipOf(Buffer.from(await fsGet(p, at[0]), 'base64'), ['-t']);
    assert.ok(/No errors detected/.test(list), '성한 zip: ' + list.slice(-300));
    const fresh = await page();
    await fresh.p.evaluate(() => { fluorite.runCommand('app:settings'); }); await fresh.p.waitForTimeout(200);
    const [pick] = await Promise.all([fresh.p.waitForEvent('filechooser'), fresh.p.click('.setting-item:has(.setting-name:text-is("백업")) button:has-text("가져오기")')]);
    await pick.setFiles(zipAt); await said(fresh.p, /가져왔습니다/);
    assert.deepStrictEqual([await fsGet(fresh.p, 'DOCUMENTS:Fluorite/과제/백업 시험.md'), (await fsGet(fresh.p, 'DOCUMENTS:Fluorite/첨부/점.png') || '').slice(0, 12), fresh.errs], ['그림 ![[점.png]]\n', 'iVBORw0KGgoA', []], '새로 깐 앱에서 되돌림');
    await fresh.ctx.close();
    await p.evaluate(() => {
      const F = FluoriteMobile.Filesystem, w = F.writeFile, a = F.appendFile, v = fluorite.vault(), r = v.readBinary;
      window.__zip = null; document.querySelectorAll('.notice').forEach((n) => n.remove());
      v.assets.set('첨부/큰 책.pdf', ''); v.assets.set('첨부/없어진.pdf', ''); v.readBinary = (k) => (k === '첨부/큰 책.pdf' ? Promise.resolve(new Uint8Array(7 << 20).fill(65)) : k === '첨부/없어진.pdf' ? Promise.reject(new Error('없음')) : r.call(v, k));
      F.writeFile = (o) => (/\.zip$/.test(o.path) ? (window.__zip = { at: o.path, parts: [o.data] }, Promise.resolve({})) : w(o));
      F.appendFile = async (o) => { if (!window.__zip || window.__zip.at !== o.path) throw new Error('엉뚱한 파일에 이어 씀'); window.__zip.parts.push(o.data); };
      window.__undo = () => { F.writeFile = w; F.appendFile = a; delete v.readBinary; v.assets.delete('첨부/큰 책.pdf'); v.assets.delete('첨부/없어진.pdf'); };
      fluorite.runCommand('vault:backup');
    });
    await said(p, /읽지 못한 파일 1개는 빠졌습니다: 첨부\/없어진\.pdf/);
    const parts = await p.evaluate(() => { window.__undo(); return window.__zip.parts; });
    const big = zipOf(Buffer.concat(parts.map((x) => Buffer.from(x, 'base64'))), ['-t'])[1];
    assert.ok(parts.length === 3 && /큰 책\.pdf|No errors detected/.test(big) && /No errors detected/.test(big), '나누어 쓴 zip: ' + parts.length + '조각 ' + big.slice(-300));
    fs.rmSync(zipAt, { force: true });
    await p.evaluate(async () => { await fluorite.deletePath('과제/백업 시험.md', { confirm: false }); }).catch(() => {});
    ok('백업: 휴대폰의 문서 폴더에 zip 으로(큰 것은 나누어, 읽지 못한 것은 알림) → 새로 깐 앱의 설정에서 가져오기');
  }

  // 10. 다른 앱이 바꾼 파일은 앱으로 돌아올 때(resume) 반영, 설정에 버전·위치
  await p.evaluate(() => { const fs = JSON.parse(localStorage.getItem('__fakefs')); fs['DOCUMENTS:Fluorite/동기화로 생긴 노트.md'] = { type: 'file', data: '다른 기기에서 씀', mtime: Date.now() }; localStorage.setItem('__fakefs', JSON.stringify(fs)); });
  await fire(p, 'resume');
  await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => fluorite.files().has('동기화로 생긴 노트.md')));
  await p.evaluate(() => fluorite.runCommand('app:settings'));
  const general = await p.$eval('.settings-body', (e) => e.textContent);
  assert.ok(/Fluorite 9\.9\.9 · Android 앱/.test(general) && /문서\/Fluorite/.test(general) && !/null/.test(general), general.slice(0, 200));
  ok('앱으로 돌아오면(resume) 바뀐 파일 반영, 설정에 버전·보관함 위치');

  // 11. 다시 켜면 같은 보관함·노트
  await p.reload();
  await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => fluorite.files().has('메모/휴대폰 메모 2.md')));
  ok('다시 켜면 같은 보관함과 노트');
  assert.deepStrictEqual(errs, []);
  await ctx.close();

  // 12. 문서 폴더가 아예 안 되면 앱 전용 폴더(External)에 보관함
  const q = await page({ denyDocuments: true });
  assert.ok(await q.p.evaluate(() => fluorite.files().size > 0));
  assert.ok(await fsGet(q.p, 'EXTERNAL:Fluorite/Fluorite 문법 안내.md'));
  ok('문서 폴더에 쓸 수 없으면 앱 전용 폴더(Android/data)에 보관함');
  assert.deepStrictEqual(q.errs, []);
  await q.ctx.close();

  // 13. Android 11+ 의 실제 모습: 문서/Fluorite 는 읽기만 되고 새 파일은 EACCES → 오류 알림 없이 앱 전용 폴더, 안내와 “옮기기” 길 제공
  const w = await page({ denyWrite: true });
  const wInfo = await w.p.evaluate(() => ({ notes: fluorite.files().size, cur: fluorite.current, notices: Array.from(document.querySelectorAll('.notice')).map((n) => n.textContent) }));
  assert.ok(wInfo.notes >= 3 && wInfo.cur, JSON.stringify(wInfo));
  assert.ok(await fsGet(w.p, 'EXTERNAL:Fluorite/광물 노트/형석.md'), '안내 노트가 앱 전용 폴더에 생김');
  assert.ok(wInfo.notices.some((t) => /앱 전용 폴더에 저장합니다/.test(t)) && !wInfo.notices.some((t) => /EACCES|만들지 못했습니다/.test(t)), JSON.stringify(wInfo.notices));
  // 새 노트도 저장된다 (예전에는 writeFile EACCES 알림이 겹겹이 떴다)
  await w.p.evaluate(async () => { await fluorite.createFile('폰 메모.md', '쓰기 시험'); }); await w.p.waitForTimeout(150);
  assert.strictEqual(await fsGet(w.p, 'EXTERNAL:Fluorite/폰 메모.md'), '쓰기 시험');
  // 설정에 저장 위치와 이유, 옮기기 단추
  await w.p.evaluate(() => fluorite.runCommand('app:settings')); await w.p.waitForTimeout(150);
  const where = await w.p.$eval('.settings-body', (e) => e.textContent);
  assert.ok(/앱 전용 폴더/.test(where) && /모든 파일 접근/.test(where) && /문서\/Fluorite 로 옮기기/.test(where), where.slice(0, 300));
  // 문서 폴더에 쓸 수 없으면 백업은 앱 전용 폴더에 두되, 앱과 함께 지워진다고 알린다
  await w.p.evaluate(() => fluorite.runCommand('vault:backup')); await w.p.waitForFunction(() => [...document.querySelectorAll('.notice')].some((n) => /백업했습니다: 앱 전용 폴더.*내보내기\/Fluorite 백업.*앱을 지우면 이 파일도 지워지니/.test(n.textContent)), null, { timeout: 5000 });
  assert.ok(await w.p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('__fakefs'))).some((k) => /^EXTERNAL:Fluorite\/내보내기\/Fluorite 백업 .*\.zip$/.test(k))), '백업 파일');
  // 예전 설치가 문서/Fluorite 에 남긴 같은 이름의 다른 그림 – 옮길 때 덮지 않는다
  await w.p.evaluate(async () => {
    await fluorite.vault().writeBinary('첨부/점.png', new Uint8Array([1, 2, 3])); await fluorite.vault().writeBinary('첨부/같은.png', new Uint8Array([7]));
    await fluorite.createFile('그림 노트.md', '![[점.png]] ![[같은.png]]');
    const f = JSON.parse(localStorage.getItem('__fakefs')); for (const d of ['DOCUMENTS:Fluorite', 'DOCUMENTS:Fluorite/첨부']) f[d] = f[d] || { type: 'directory', mtime: 1 };
    f['DOCUMENTS:Fluorite/첨부/점.png'] = { type: 'file', data: btoa('예전'.length + 'old'), binary: true, mtime: 1 }; f['DOCUMENTS:Fluorite/첨부/같은.png'] = { type: 'file', data: btoa('\x07'), binary: true, mtime: 1 };
    localStorage.setItem('__fakefs', JSON.stringify(f));
  });
  // 옮기기 → 권한이 없으면 설정 열기를 묻는다 → 허용 뒤 다시 누르면 옮겨짐
  await w.p.click('.settings-body button:has-text("문서/Fluorite 로 옮기기")'); await w.p.waitForTimeout(200);
  assert.ok(await w.p.evaluate(() => !document.querySelector('#modal').hidden), '모든 파일 접근 안내');
  await w.p.click('#modal-list .suggestion >> nth=0'); await w.p.waitForTimeout(150);
  assert.strictEqual(await w.p.evaluate(() => window.__openedSettings), 1, '시스템 설정 화면 열기');
  await w.p.evaluate(() => { window.__allowDocs = true; });                       // 사용자가 허용함
  await w.p.evaluate(() => { fluorite.files(); (window.__events.resume || []).forEach((f) => f({})); }); await w.p.waitForTimeout(500);
  assert.ok(await w.p.evaluate(() => /허용되었습니다/.test(document.body.textContent)), '돌아오면 안내');
  await w.p.click('.settings-body button:has-text("문서/Fluorite 로 옮기기")').catch(() => {});
  await w.p.evaluate(() => fluorite.runCommand('app:settings')).catch(() => {});
  await w.p.waitForTimeout(100);
  if (!(await fsGet(w.p, 'DOCUMENTS:Fluorite/폰 메모.md'))) {
    await w.p.evaluate(() => fluorite.runCommand('app:settings')); await w.p.waitForTimeout(150);
    await w.p.click('.settings-body button:has-text("문서/Fluorite 로 옮기기")'); await w.p.waitForTimeout(800);
  }
  assert.strictEqual(await fsGet(w.p, 'DOCUMENTS:Fluorite/폰 메모.md'), '쓰기 시험', '노트가 문서/Fluorite 로 옮겨짐');
  assert.ok(await fsGet(w.p, 'DOCUMENTS:Fluorite/광물 노트/형석.md'));
  assert.deepStrictEqual(await w.p.evaluate(() => { const f = JSON.parse(localStorage.getItem('__fakefs')), at = (k) => (f['DOCUMENTS:Fluorite/' + k] || {}).data; return [atob(at('첨부/점.png')), at('첨부/점 (앱 보관함).png'), at('첨부/같은 (앱 보관함).png') || null, at('그림 노트.md')]; }),
    ['2old', 'AQID', null, '![[점 (앱 보관함).png]] ![[같은.png]]'], '같은 이름의 다른 그림은 둘 다, 노트는 제 그림을');
  const after = await w.p.evaluate(() => ({ loc: JSON.parse(localStorage.getItem('fluorite.settings')).mobileLocation, count: fluorite.files().size }));
  assert.strictEqual(after.loc, 'documents');
  assert.ok(after.count >= 4, JSON.stringify(after));
  assert.deepStrictEqual(w.errs, []);
  ok('문서/Fluorite 가 쓰기 금지(EACCES)인 휴대폰: 오류 알림 없이 앱 전용 폴더로 시작, 이유·안내 표시, 권한 허용 후 문서/Fluorite 로 옮기기 (' + after.count + '개)');
  await w.ctx.close();

  // 14. 사용자가 겪은 상황: 앱을 지우고 다시 깔아 문서/Fluorite 에 예전 설치의 파일이 남아 있음 (보이지 않고 덮어쓰기 EACCES)
  //     → 오류 없이 앱 전용 폴더에 안내 노트, 다시 켜도 노트가 그대로 (예전에는 매번 사라졌다)
  const now = Date.now();
  const seed = {
    'DOCUMENTS:Fluorite': { type: 'directory', mtime: now },
    'DOCUMENTS:Fluorite/Fluorite에 오신 것을 환영합니다.md': { type: 'file', data: '예전', mtime: now, foreign: true },
    'DOCUMENTS:Fluorite/Fluorite 문법 안내.md': { type: 'file', data: '예전', mtime: now, foreign: true }
  };
  const f = await page({ foreign: true, seed });
  const fInfo = async () => f.p.evaluate(() => ({ where: fluorite.vault && fluorite.vault.where, cur: fluorite.current, n: fluorite.files().size,
    notices: Array.from(document.querySelectorAll('.notice')).map((n) => n.textContent) }));
  let fi = await fInfo();
  assert.ok(fi.n >= 3 && fi.cur === 'Fluorite에 오신 것을 환영합니다.md', JSON.stringify(fi));
  assert.ok(!fi.notices.some((t) => /EACCES|열지 못했습니다|만들지 못했습니다/.test(t)), JSON.stringify(fi.notices));
  assert.ok((await fsGet(f.p, 'EXTERNAL:Fluorite/Fluorite 문법 안내.md')).includes('Fluorite'), '안내 노트는 앱 전용 폴더에');
  assert.strictEqual(await fsGet(f.p, 'DOCUMENTS:Fluorite/Fluorite 문법 안내.md'), '예전', '예전 파일은 건드리지 않음');
  await f.p.evaluate(async () => { await fluorite.createFile('남아야 할 메모.md', '지워지면 안 됨'); }); await f.p.waitForTimeout(150);
  const firstN = (await fInfo()).n;
  // 다시 켜기 전에 모든 노트가 (가짜) 파일에 쓰였는지 기다린다 – 쓰기는 비동기라 바로 새로고침하면 가끔 하나가 덜 쓰였다
  await f.p.evaluate(() => fluorite.flushAll());
  await f.p.waitForFunction((n) => Object.entries(JSON.parse(localStorage.getItem('__fakefs') || '{}')).filter(([k, e]) => k.startsWith('EXTERNAL:Fluorite/') && e.type === 'file' && /\.md$/.test(k)).length >= n, firstN, { timeout: 10000 });
  await f.p.reload();
  await f.p.waitForFunction(() => window.fluorite && window.fluorite.current, null, { timeout: 15000 }); await f.p.waitForTimeout(200);
  fi = await fInfo();
  assert.strictEqual(fi.n, firstN, '다시 켜도 노트 수 그대로 ' + JSON.stringify(fi));
  assert.strictEqual(await fsGet(f.p, 'EXTERNAL:Fluorite/남아야 할 메모.md'), '지워지면 안 됨');
  assert.ok(!fi.notices.some((t) => /EACCES|열지 못했습니다|앱 전용 폴더에 저장합니다/.test(t)), '두 번째 실행에는 알림 없음 ' + JSON.stringify(fi.notices));
  assert.deepStrictEqual(f.errs, []);
  ok('예전 설치의 파일이 문서/Fluorite 에 남은 휴대폰: 오류 없이 앱 전용 폴더에서 시작, 다시 켜도 노트 유지 (' + fi.n + '개)');
  await f.ctx.close();

  // 15. 1.7.2 가 문서/Fluorite 에 만든(읽을 수 있는) 노트는 앱 전용 폴더로 가져온다
  const g = await page({ denyWrite: true, seed: {
    'DOCUMENTS:Fluorite': { type: 'directory', mtime: now },
    'DOCUMENTS:Fluorite/내 노트.md': { type: 'file', data: '1.7.2 에서 쓴 노트', mtime: now }
  } });
  assert.strictEqual(await fsGet(g.p, 'EXTERNAL:Fluorite/내 노트.md'), '1.7.2 에서 쓴 노트');
  assert.ok(await g.p.evaluate(() => fluorite.files().has('내 노트.md')));
  assert.deepStrictEqual(g.errs, []);
  ok('예전 판이 문서/Fluorite 에 쓴 노트를 앱 전용 폴더로 가져옴');
  await g.ctx.close();

  // 16. 가로로 돌린 휴대폰도 휴대폰 화면 (예전에는 폭 839px 이라 데스크톱 화면: 목록이 열려 본문을 덮고 상태 표시줄 · 편집 도구 막대 없음)
  const h = await page({ land: true });
  const land = await h.p.evaluate(() => ({ open: !document.querySelector('.app').classList.contains('no-left'), status: getComputedStyle(document.querySelector('.status-bar')).display, w: innerWidth, hgt: innerHeight }));
  assert.deepStrictEqual([land.open, land.status], [false, 'none'], '가로: 목록 닫힘 · 상태 표시줄 없음 ' + JSON.stringify(land));
  await h.p.evaluate(() => { fluorite.runCommand('view:edit'); fluorite.editor.view.focus(); }); await h.p.waitForTimeout(300);
  assert.ok(await h.p.isVisible('#mobile-toolbar'), '가로: 편집 도구 막대');
  await h.p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar')); await h.p.waitForTimeout(500);
  const dr = await h.p.evaluate(() => { const s = document.querySelector('.sidebar-left').getBoundingClientRect(); return { left: Math.round(s.left), w: Math.round(s.width), fixed: getComputedStyle(document.querySelector('.sidebar-left')).position }; });
  assert.strictEqual(dr.fixed, 'fixed', '가로: 목록은 서랍처럼 ' + JSON.stringify(dr));
  assert.deepStrictEqual(h.errs, []);
  ok('가로로 돌린 휴대폰 (' + land.w + '×' + land.hgt + '): 휴대폰 화면 – 목록은 서랍, 편집 도구 막대, 상태 표시줄 없음');
  await h.ctx.close();

  // 17. 앱 자동 업데이트: 켤 때 GitHub Releases 에서 새 APK 를 찾아 내려받고, “설치” → (처음엔 설치 허용 설정) → Android 설치 화면
  const release = (tag, apk = true) => JSON.stringify({ tag_name: tag, assets: apk ? [{ name: 'Fluorite-' + tag.slice(1) + '.apk', size: 7000000, browser_download_url: 'https://github.com/2718challenger/fluorite/releases/download/' + tag + '/Fluorite-' + tag.slice(1) + '.apk' }] : [] });
  let relBody = release('v10.0.0');
  const routeRel = async (pp) => pp.route('https://api.github.com/repos/2718challenger/fluorite/releases/latest', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: relBody }));
  const u = await page({ update: {} }, async (pp) => {
    await routeRel(pp);
    await pp.addInitScript(() => { if (!sessionStorage.getItem('__seenVer')) { sessionStorage.setItem('__seenVer', '1'); localStorage.setItem('fl-last-version', '9.9.8'); } });
  });
  const notes = () => u.p.$$eval('#notices .notice', (ns) => ns.map((n) => n.textContent));
  assert.ok((await notes()).some((t) => t.includes('Fluorite 9.9.9로 업데이트했습니다.')), '새 버전으로 처음 켜면 알림 ' + JSON.stringify(await notes()));
  await u.p.waitForFunction(() => window.__dl && window.__dl.length, null, { timeout: 12000 });
  assert.deepStrictEqual(await u.p.evaluate(() => window.__dl), [{ url: 'https://github.com/2718challenger/fluorite/releases/download/v10.0.0/Fluorite-10.0.0.apk', name: 'Fluorite-10.0.0.apk' }], '켤 때 새 APK 를 내려받음');
  await u.p.waitForTimeout(200);
  assert.ok((await notes()).some((t) => t.includes('새 버전 10.0.0을 받았습니다.')), '받았다는 알림');
  await u.p.tap('#notices .notice-action:has-text("설치")'); await u.p.waitForTimeout(300);
  assert.deepStrictEqual(await u.p.evaluate(() => window.__inst), ['Fluorite-10.0.0.apk 허용 필요'], '처음에는 설치 허용 설정으로');
  assert.ok((await notes()).some((t) => t.includes('이 출처의 앱 허용')), '허용 안내');
  await u.p.evaluate(() => { window.__canInstall = true; });
  await fire(u.p, 'resume'); await u.p.waitForTimeout(400);
  assert.deepStrictEqual(await u.p.evaluate(() => window.__inst), ['Fluorite-10.0.0.apk 허용 필요', 'Fluorite-10.0.0.apk 설치 화면'], '허용하고 돌아오면 이어서 Android 설치 화면');
  await u.p.evaluate(() => fluorite.runCommand('app:settings')); await u.p.waitForTimeout(300);
  const ust = await u.p.evaluate(() => { const s = document.querySelector('.update-status'); return s && s.textContent; });
  assert.ok(ust && ust.includes('10.0.0 준비됨'), '설정 → 업데이트 상태 ' + ust);
  assert.ok(await u.p.isVisible('.settings-group button:has-text("설치")'), '설정의 설치 단추');
  await u.p.keyboard.press('Escape'); await u.p.waitForTimeout(200);
  // 최신이면 받아 둔 APK 정리, 릴리스에 APK 가 아직 없으면 기다림
  relBody = release('v9.9.9');
  await u.p.evaluate(() => { window.__cleared = 0; });
  const u2 = await page({ update: {} }, routeRel);
  await u2.p.evaluate(() => fluorite.runCommand('app:update-check')); await u2.p.waitForTimeout(500);
  assert.ok((await u2.p.$$eval('#notices .notice', (ns) => ns.map((n) => n.textContent))).some((t) => t.includes('최신 버전입니다')), '최신 버전 알림');
  assert.ok(await u2.p.evaluate(() => window.__cleared >= 1), '최신이면 예전 APK 정리');
  assert.strictEqual(await u2.p.evaluate(() => (window.__dl || []).length), 0, '최신이면 내려받지 않음');
  await u2.ctx.close();
  // 다른 키로 서명한 APK (예전에 다른 곳에서 받은 앱) → 설치가 실패할 것을 미리 알림
  relBody = release('v10.0.0');
  const u3 = await page({ update: { otherSigner: true } }, routeRel);
  await u3.p.evaluate(() => fluorite.runCommand('app:update-check')); await u3.p.waitForTimeout(500);
  assert.ok((await u3.p.$$eval('#notices .notice', (ns) => ns.map((n) => n.textContent))).some((t) => t.includes('서명이 달라')), '서명이 다르면 알림');
  assert.strictEqual(await u3.p.evaluate(() => (window.__inst || []).length), 0, '서명이 다르면 설치 화면을 열지 않음');
  // 앱을 지우라는 안내이므로 백업부터 – 백업하지 못했으면 내려받는 곳을 열지 않는다
  const tryBackup = (fail) => u3.p.evaluate(async (bad) => {
    window.__opened = []; window.open = (x) => { window.__opened.push(x); }; window.__fsFail = bad ? (op, at) => /\.zip/.test(at) && 'ENOSPC (No space left on device)' : null;
    document.querySelectorAll('.notice').forEach((n) => n.remove()); fluorite.runCommand('app:update-check');
    const until = async (f) => { for (let i = 0; i < 80 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); return f(); };
    const say = (re) => [...document.querySelectorAll('.notice')].find((n) => re.test(n.textContent));
    (await until(() => { const n = say(/서명이 달라/); return n && n.querySelector('.notice-action'); })).click();
    const done = (await until(() => say(/백업했습니다|백업하지 못했습니다/))).textContent; await new Promise((r) => setTimeout(r, 50));
    return [/백업했습니다: 문서\/Fluorite 백업/.test(done), window.__opened.length, Object.keys(JSON.parse(localStorage.getItem('__fakefs'))).filter((k) => /^DOCUMENTS:Fluorite 백업.*\.zip$/.test(k)).length];
  }, fail);
  assert.deepStrictEqual([await tryBackup(true), await tryBackup(false)], [[false, 0, 0], [true, 1, 1]], '서명이 다를 때의 백업하기 [됨, 릴리스를 엶, 백업 파일]');
  assert.deepStrictEqual([...u.errs, ...u2.errs, ...u3.errs], []);
  await u3.ctx.close();
  await u.ctx.close();
  ok('앱 자동 업데이트: 켤 때 새 APK 내려받기 → 설치(처음엔 설치 허용 → 돌아오면 이어서 설치 화면), 최신이면 정리, 다른 서명이면 알림, 업데이트 뒤 첫 실행 알림');

  // 18. 많은 노트를 휴대폰에서 관리: 목록을 길게 누르면 메뉴(아이폰은 contextmenu 가 오지 않는다), 끌기 대신 “다른 폴더로 옮기기…”
  {
    const m = await page();
    await m.p.evaluate(async () => { for (let i = 0; i < 30; i++) await fluorite.createFile('보관/상자 ' + (i % 3) + '/메모 ' + i + '.md', '메모 ' + i, { batch: i < 29 }); });
    await m.p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar')); await m.p.waitForTimeout(500);
    const cdp = await m.ctx.newCDPSession(m.p);
    const longPress = async (sel) => {
      await m.p.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel); await m.p.waitForTimeout(150);
      const bb = await (await m.p.$(sel)).boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + 60, y: bb.y + bb.height / 2 }] });
      await m.p.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await m.p.waitForTimeout(250);
    };
    const menu = () => m.p.$$eval('#menu .menu-item', (b) => b.map((x) => x.textContent.trim()));
    assert.strictEqual(await m.p.$eval('.tree-item.is-file', (x) => x.getAttribute('draggable')), 'false', '손가락 화면: 끌기 대신 길게 누르기');
    const before = await m.p.evaluate(() => fluorite.current);
    await longPress('.tree-item.is-file[data-path="광물 노트/형석.md"]');
    assert.ok((await menu()).includes('다른 폴더로 옮기기…'), '노트를 길게 누르면 메뉴 ' + JSON.stringify(await menu()));
    assert.strictEqual(await m.p.evaluate(() => fluorite.current), before, '메뉴를 연 손가락을 떼도 노트가 열리지 않음');
    await m.p.tap('#menu .menu-item:has-text("다른 폴더로 옮기기")'); await m.p.waitForTimeout(250);
    await m.p.keyboard.type('상자 2'); await m.p.waitForTimeout(150);
    await m.p.tap('#modal-list .suggestion >> nth=0'); await m.p.waitForTimeout(500);
    assert.ok(await m.p.evaluate(() => fluorite.files().has('보관/상자 2/형석.md') && !fluorite.files().has('광물 노트/형석.md')), '노트를 다른 폴더로 옮김');
    assert.ok(await fsGet(m.p, 'DOCUMENTS:Fluorite/보관/상자 2/형석.md'), '파일도 옮겨짐');
    await m.p.evaluate(() => { if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); }); await m.p.waitForTimeout(400);
    await longPress('.tree-item.is-folder[data-folder="보관/상자 1"]');
    assert.ok((await menu()).includes('다른 폴더로 옮기기…'), '폴더를 길게 누르면 메뉴');
    await m.p.tap('#menu .menu-item:has-text("다른 폴더로 옮기기")'); await m.p.waitForTimeout(250);
    const opts = await m.p.$$eval('#modal-list .suggestion', (b) => b.map((x) => x.textContent.trim()));
    assert.ok(!opts.includes('보관/상자 1') && !opts.includes('보관'), '자기 자신 · 지금 있는 폴더는 고를 수 없음 ' + JSON.stringify(opts));
    await m.p.tap('#modal-list .suggestion:has-text("맨 위")'); await m.p.waitForTimeout(600);
    assert.strictEqual(await m.p.evaluate(() => [...fluorite.files().keys()].filter((k) => k.startsWith('상자 1/')).length), 10, '폴더째 맨 위로');
    // 길게 누르다 움직이면(스크롤) 메뉴가 뜨지 않는다
    await m.p.evaluate(() => { if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); }); await m.p.waitForTimeout(400);
    await m.p.evaluate(() => { const mm = document.querySelector('#menu'); if (mm) mm.hidden = true; });
    const bb = await (await m.p.$('.tree-item.is-folder')).boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + 60, y: bb.y + 10 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bb.x + 60, y: bb.y + 60 }] });
    await m.p.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.ok(!(await m.p.isVisible('#menu')), '움직이면(스크롤) 메뉴를 열지 않음');
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('휴대폰에서 노트 · 폴더 관리: 길게 누르면 메뉴(떼도 노트가 열리지 않음 · 스크롤하면 취소), 다른 폴더로 옮기기(노트 · 폴더째 맨 위로, 자기 안은 고를 수 없음)');
  }

  // 19. 휴대폰 검색: 결과를 눌러도 편집기에 초점을 주지 않는다(키보드가 올라와 화면을 덮지 않게), 읽기 보기에서 찾기 막대
  {
    const m = await page();
    await m.p.evaluate(async () => { await fluorite.createFile('긴 글.md', Array.from({ length: 300 }, (_, i) => '줄 ' + i + (i === 250 ? ' 반딧불이 빛' : '')).join('\n')); fluorite.runCommand('view:edit'); });
    await m.p.waitForTimeout(300);
    await m.p.evaluate(() => fluorite.runCommand('search:vault')); await m.p.waitForTimeout(200);
    await m.p.keyboard.type('반딧불이'); await m.p.waitForTimeout(250);
    await m.p.tap('#modal-list .suggestion >> nth=0'); await m.p.waitForTimeout(600);
    assert.strictEqual(await m.p.evaluate(() => fluorite.current), '긴 글.md');
    assert.ok(!(await m.p.evaluate(() => fluorite.editor.view.hasFocus)), '편집기에 초점 없음 (키보드가 올라오지 않음)');
    assert.ok(await m.p.evaluate(() => { const l = [...document.querySelectorAll('.cm-line')].find((x) => x.textContent.includes('반딧불이')); if (!l) return false; const r = l.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; }), '찾은 줄이 화면에');
    await m.p.evaluate(() => fluorite.runCommand('view:read')); await m.p.waitForTimeout(300);
    assert.ok(await m.p.evaluate(() => { const c = fluorite.commands.find((x) => x.id === 'editor:find'); return c.when(); }), '읽기 보기에서도 찾기 명령');
    await m.p.evaluate(() => fluorite.runCommand('editor:find')); await m.p.waitForTimeout(200);
    await m.p.keyboard.type('반딧불이'); await m.p.waitForTimeout(250);
    assert.strictEqual(await m.p.$eval('.preview-find-count', (x) => x.textContent), '1 / 1', '읽기 보기 찾기');
    await m.p.tap('.preview-find [data-pf="close"]'); await m.p.waitForTimeout(150);
    assert.ok(!(await m.p.isVisible('.preview-find')));
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('휴대폰 검색: 결과를 눌러도 키보드가 올라오지 않고 찾은 줄이 화면에, 읽기 보기에서 찾기 막대');
  }

  // 20. 가로 휴대폰 · 깊은 폴더: 위에 붙는 폴더 이름은 세 줄까지 – 지금 노트를 가리지 않는다. 빈 곳을 길게 눌러도 메뉴
  {
    const m = await page({ land: true });
    await m.p.evaluate(async () => { for (let i = 0; i < 40; i++) await fluorite.createFile('1단/2단/3단/4단/5단/6단/7단/8단/노트 ' + i + '.md', '노트', { batch: i < 39 }); fluorite.open('1단/2단/3단/4단/5단/6단/7단/8단/노트 20.md'); fluorite.runCommand('explorer:reveal'); });
    await m.p.waitForTimeout(500);
    const deep = await m.p.evaluate(() => {
      const t = document.querySelector('#tree'), r = t.getBoundingClientRect(), b = t.querySelector('.is-active').getBoundingClientRect();
      const c = document.elementFromPoint(b.left + 70, b.top + b.height / 2);
      return { 가림: Math.round(Math.max(...[...t.querySelectorAll('.is-folder.is-open')].map((x) => x.getBoundingClientRect()).filter((x) => x.top < r.bottom).map((x) => x.bottom)) - r.top), 보임: !!(c && c.closest('.is-active')) };
    });
    assert.ok(deep.가림 <= 120 && deep.보임, '깊은 폴더 ' + JSON.stringify(deep));
    await m.p.evaluate(() => fluorite.runCommand('explorer:collapse')); await m.p.waitForTimeout(300);
    const tb = await (await m.p.$('#tree')).boundingBox(), cdp = await m.ctx.newCDPSession(m.p);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tb.x + 100, y: tb.y + tb.height - 8 }] }); await m.p.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await m.p.waitForTimeout(200);
    assert.deepStrictEqual(await m.p.$$eval('#menu .menu-item', (b) => b.map((x) => x.textContent.trim())), ['새 노트', '새 폴더'], '빈 곳을 길게 누르면');
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('가로 휴대폰 · 8단 폴더: 붙은 폴더 이름이 지금 노트를 가리지 않음, 빈 곳 길게 누르기 메뉴');
  }

  // 21. 저장이 어긋날 때: 대소문자만 바꾸기 · 저장 공간 부족 · 쓰는 도중에 앱이 꺼짐 · 옮기기가 안 되는 저장소
  {
    const m = await page(), R = 'DOCUMENTS:Fluorite/';
    const disk = () => m.p.evaluate((R) => Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('__fakefs'))).filter(([k, e]) => k.startsWith(R) && e.type === 'file').map(([k, e]) => [k.slice(R.length), e.data])), R);
    const mine = async () => { const d = await disk(); return Object.fromEntries(Object.entries(d).filter(([k]) => /글|note|study/i.test(k) && !/Fluorite|광물/.test(k))); };
    const fail = (src) => m.p.evaluate((s) => { window.__fsWhy = s; window.__fsFail = s ? (op, path) => { const w = window.__fsWhy[op]; return w && /글/.test(path) ? w : ''; } : null; }, src);
    const reopen = async () => { await m.p.reload(); await m.p.waitForFunction(() => window.fluorite && window.fluorite.current); await m.p.waitForTimeout(200); };
    const put = (t) => m.p.evaluate((t) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: t } }); }, t);
    const state = () => m.p.evaluate(() => ({ 못씀: fluorite.unsaved(), 알림: [...document.querySelectorAll('.notice')].map((n) => n.textContent) }));
    await m.p.evaluate(async () => { await fluorite.createFile('note.md', '소중한 글'); await fluorite.createFile('study/글.md', '폴더 속 글 [[note]]'); await fluorite.rename('note.md', 'Note.md'); await fluorite.flushAll(); });
    assert.deepStrictEqual(await mine(), { 'Note.md': '소중한 글', 'study/글.md': '폴더 속 글 [[Note]]' }, '대소문자만 바꿔도 노트가 남는다');
    await m.p.evaluate(() => fluorite.runCommand('explorer:reveal')); await m.p.evaluate(() => { const r = document.querySelector('.is-folder[data-folder="study"]').getBoundingClientRect(); document.querySelector('.is-folder[data-folder="study"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 20, clientY: r.top + 5 })); });
    await m.p.tap('#menu .menu-item:has-text("이름 바꾸기")'); await m.p.fill('#modal-input', 'Study'); await m.p.keyboard.press('Enter'); await m.p.waitForTimeout(500);
    assert.deepStrictEqual(await mine(), { 'Note.md': '소중한 글', 'Study/글.md': '폴더 속 글 [[Note]]' }, '폴더도');

    await m.p.evaluate(() => { fluorite.open('Study/글.md'); fluorite.runCommand('view:edit'); });
    await fail({ write: 'ENOSPC (No space left on device)' }); await put('\n공간이 없을 때 쓴 줄'); await m.p.waitForTimeout(900);
    let st = await state();
    assert.ok(st.못씀.length === 1 && st.알림.some((n) => /“글” 노트를 저장하지 못했습니다: 남은 저장 공간이 없습니다/.test(n)), JSON.stringify(st));
    assert.deepStrictEqual((await mine())['Study/글.md'], '폴더 속 글 [[Note]]', '원래 파일은 그대로 (빈 노트가 되지 않는다)');
    await fail(null); await m.p.waitForFunction(() => !fluorite.unsaved().length, null, { timeout: 8000 });
    const two = '폴더 속 글 [[Note]]\n공간이 없을 때 쓴 줄';
    assert.deepStrictEqual(await mine(), { 'Note.md': '소중한 글', 'Study/글.md': two }, '공간이 생기면 저절로');

    await fail({ write: 'half' }); await put('\n쓰는 도중에 꺼짐'); await m.p.waitForTimeout(700); await reopen();
    assert.deepStrictEqual([await mine(), await m.p.evaluate(() => fluorite.files().get('Study/글.md').content)], [{ 'Note.md': '소중한 글', 'Study/글.md': two + '\n쓰는 도중에 꺼짐' }, two + '\n쓰는 도중에 꺼짐'], '반만 쓴 임시 파일은 버리고, 따로 적어 둔 글로 마저 쓴다');
    // 다 쓴 임시 파일을 제자리로 옮기는 사이에 꺼짐 – 옛 파일은 이미 지워졌다
    await m.p.evaluate((R) => { const fs = JSON.parse(localStorage.getItem('__fakefs')); fs[R + 'Study/글.md.fluorite-tmp'] = Object.assign({}, fs[R + 'Study/글.md'], { data: '새로 쓴 판' }); delete fs[R + 'Study/글.md']; localStorage.setItem('__fakefs', JSON.stringify(fs)); }, R); await reopen();
    assert.deepStrictEqual([await mine(), await m.p.evaluate(() => fluorite.files().get('Study/글.md').content)], [{ 'Note.md': '소중한 글', 'Study/글.md': '새로 쓴 판' }, '새로 쓴 판'], '임시 파일에서 되살린다');

    await m.p.evaluate(() => { fluorite.open('Study/글.md'); fluorite.runCommand('view:edit'); });
    await fail({ rename: "'rename' failed: not supported" }); await put(' 더'); await m.p.waitForTimeout(700); await m.p.evaluate(() => fluorite.rename('Study/글.md', 'Study/다른 글.md'));
    assert.deepStrictEqual([await mine(), (await state()).못씀], [{ 'Note.md': '소중한 글', 'Study/다른 글.md': '새로 쓴 판 더' }, []], '옮기기가 안 되는 저장소에서도 쓰고 이름을 바꾼다');
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('저장이 어긋날 때: 대소문자만 바꾼 이름, 저장 공간 부족(원본 그대로 · 나중에 저절로), 쓰는 도중에 꺼짐, 옮기기가 안 되는 저장소');
  }

  // 22. 뒤로 단추는 떠 있는 것부터 하나씩 닫는다 (앱을 내리지 않는다) · 잠금 노트의 기록
  {
    const m = await page(), back = async () => { await fire(m.p, 'backButton'); await m.p.waitForTimeout(250); };
    const open = async (cmd, sel) => { await m.p.evaluate((c) => { fluorite.runCommand(c); }, cmd); await m.p.waitForSelector(sel, { timeout: 5000 }); await m.p.waitForTimeout(200); };
    await m.p.evaluate(async () => { await fluorite.createFile('비밀.md', '# 비밀\n첫째 판'); fluorite.open('비밀.md'); fluorite.runCommand('view:edit'); });
    for (const [cmd, sel] of [['note:history', '.history-backdrop'], ['study:open', '.study-backdrop'], ['ink:new', '.ink-overlay'], ['note:quick', '.quick-text'], ['note:lock', '.lock-dialog'], ['app:settings', '#settings'], ['graph:open', '.graph-view'], ['editor:find', '.cm-search'], ['switcher:open', '#modal']]) {
      await open(cmd, sel); await back();
      assert.ok(!(await m.p.isVisible(sel)), cmd + ' 가 뒤로 단추로 닫힘');
    }
    assert.ok(!(await m.p.evaluate(() => window.__minimized)), '앱을 내리지 않음');

    await open('note:lock', '.lock-dialog'); await m.p.fill('.lock-dialog [name=p1]', 'pass1234'); await m.p.fill('.lock-dialog [name=p2]', 'pass1234'); await m.p.tap('.lock-dialog .mod-cta');
    await m.p.waitForFunction(() => /fluorite-lock/.test(fluorite.files().get('비밀.md').content), null, { timeout: 15000 });
    for (const t of ['둘째 판', '셋째 판']) {
      await m.p.evaluate((t) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '# 비밀\n' + t } }); }, t);
      await m.p.evaluate(async () => { await fluorite.flushAll(); await fluorite.noteHistory.add('비밀.md', fluorite.files().get('비밀.md').content, true); });
    }
    await m.p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '# 비밀\n넷째 판' } }); });
    await open('note:history', '.history-item');
    const seen = await m.p.evaluate(() => ({ 판: document.querySelectorAll('.history-item').length, 글: document.querySelector('.history-body').textContent }));
    assert.ok(/셋째 판/.test(seen.글) && /넷째 판/.test(seen.글) && !/fluorite-lock/.test(seen.글), JSON.stringify(seen));
    await m.p.tap('.history-restore'); await m.p.waitForTimeout(700);
    assert.strictEqual(await m.p.evaluate(() => fluorite.editor.getText()), '# 비밀\n셋째 판', '되돌리기');
    await m.p.evaluate(() => fluorite.flushAll());
    assert.ok(/fluorite-lock/.test(await fsGet(m.p, 'DOCUMENTS:Fluorite/비밀.md')) && !/셋째/.test(await fsGet(m.p, 'DOCUMENTS:Fluorite/비밀.md')), '되돌린 뒤에도 파일에는 암호문만');
    await open('note:history', '.history-item'); await m.p.evaluate(() => fluorite.runCommand('note:relock')); await m.p.waitForTimeout(300);
    assert.ok(!(await m.p.isVisible('.history-backdrop')), '다시 잠그면 풀어 보이던 기록도 닫힘');
    assert.deepStrictEqual(await m.p.evaluate(() => { const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (/째 판/.test(w.currentNode.data)) { let e = w.currentNode.parentElement, at = []; for (; e && at.length < 5; e = e.parentElement) at.push(e.id ? '#' + e.id : '.' + e.className); out.push(at.join(' < ')); } return out; }), [], '풀린 글이 화면에 남지 않음');
    await m.p.evaluate(() => fluorite.runCommand('note:history')); await m.p.waitForTimeout(400);
    assert.ok(!(await m.p.isVisible('.history-backdrop')) && (await m.p.$$eval('.notice', (n) => n.map((x) => x.textContent))).some((t) => /잠긴 노트입니다/.test(t)), '잠긴 채로는 기록을 열지 않는다');
    // 잠금 화면이 떠 있는 동안, 그리고 여는 동안 이름을 바꿔도 비밀번호를 넣으면 열린다
    const unlock = async (during) => { await m.p.fill('.lock-input', 'pass1234'); await m.p.tap('.lock-card .mod-cta'); if (during) await during(); await m.p.waitForFunction(() => !document.querySelector('.lock-screen:not([hidden])') && /셋째 판/.test(fluorite.editor.getText()), null, { timeout: 15000 }); };
    await m.p.evaluate(() => fluorite.rename('비밀.md', '숨긴 글.md')); assert.strictEqual(await m.p.textContent('.lock-name'), '숨긴 글'); await unlock();
    await m.p.evaluate(() => fluorite.runCommand('note:relock')); await unlock(() => m.p.evaluate(() => fluorite.rename('숨긴 글.md', '비밀.md')));
    await m.p.evaluate(() => fluorite.runCommand('note:relock'));
    await m.p.evaluate(async () => { await fluorite.deletePath('비밀.md', { quiet: true }); fluorite.runCommand('file:trash'); }); await m.p.waitForSelector('#modal .suggestion'); await m.p.waitForTimeout(200);
    const tr = await m.p.textContent('#modal .suggestion'); await m.p.tap('#modal .suggestion'); await m.p.waitForTimeout(300);
    const q = await m.p.evaluate(() => document.querySelector('#modal-question').textContent || document.querySelector('#modal-input').value);
    assert.ok(!/fluorite-lock|[A-Za-z0-9+/]{30}/.test(tr + q) && /잠긴 노트/.test(q), '휴지통에 암호문이 보이지 않음: ' + tr + ' | ' + q);
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('뒤로 단추: 기록 · 공부 기록 · 손글씨 · 빠른 메모 · 비밀번호 창 · 설정 · 그래프 · 찾기를 차례로 닫음 / 잠금 노트의 기록은 열어 둔 동안에만 풀어서 보이고 되돌린 뒤에도 암호문으로 저장, 잠금 화면에서 이름을 바꿔도 열림');
  }

  // 23. 알림이 누를 것을 가리지 않는다 – 메뉴는 알림 위에, 창을 열면 그 전의 알림은 비킴, 누르면 바로 치움, 쌓이지 않음
  {
    const m = await page(), shown = () => m.p.$$eval('#notices .notice:not(.is-leaving)', (l) => l.filter((n) => n.offsetParent).map((n) => n.textContent));
    await m.p.evaluate(async () => { await fluorite.createFile('과목/수학.md', '가'); await fluorite.createFile('과목/물리.md', '[[수학]]'); fluorite.open('과목/물리.md'); });
    await m.p.evaluate(async () => { fluorite.runCommand('pane:side-open'); await fluorite.rename('과목/수학.md', '과목/미적분.md'); fluorite.runCommand('note:save'); }); await m.p.waitForTimeout(400);
    assert.ok((await shown()).length === 2, '휴대폰에서는 두 개까지: ' + JSON.stringify(await shown()));
    await m.p.evaluate(() => { if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); }); await m.p.waitForTimeout(350);
    await m.p.evaluate(() => { const r = document.querySelector('#tree .is-folder[data-folder="과목"]'), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 4 })); }); await m.p.waitForTimeout(250);
    const under = await m.p.$$eval('#menu .menu-item', (l) => l.filter((x) => { const b = x.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !e || !e.closest('#menu'); }).map((x) => x.textContent));
    assert.ok((await shown()).length && !under.length, '알림에 가린 메뉴: ' + JSON.stringify([under, await shown()]));
    await fire(m.p, 'backButton'); await m.p.waitForTimeout(600);
    await m.p.evaluate(() => fluorite.runCommand('switcher:open')); await m.p.waitForTimeout(200);
    assert.deepStrictEqual(await shown(), [], '창을 열면 비킨다');
    await fire(m.p, 'backButton'); await m.p.waitForTimeout(250);
    await m.p.evaluate(() => fluorite.runCommand('pane:side-open')); await m.p.waitForTimeout(150); const n0 = (await shown()).length;
    assert.ok(n0 >= 1, '닫으면 다시'); await m.p.tap('#notices .notice:last-child'); await m.p.waitForTimeout(300);
    assert.strictEqual((await shown()).length, n0 - 1, '누르면 바로 치운다');
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('알림: 메뉴를 가리지 않음, 창을 열면 비킴, 누르면 치움, 두 개까지만');
  }

  // 24. 좁은 화면의 설정 분류 줄 · 찾기 막대 · 그래프 이름
  {
    const m = await page(), back = async () => { await fire(m.p, 'backButton'); await m.p.waitForTimeout(250); };
    await m.p.evaluate(async () => { await fluorite.createFile('아주 길고 긴 이름을 가진 노트 – 화면보다 넓어질 만큼 길게 적은 이름.md', '[[형석]]'); await fluorite.createFile('찾기.md', '가 나 가'); fluorite.open('찾기.md'); fluorite.runCommand('view:edit'); });
    // 분류를 고르면 그 분류가 보이는 자리에 그대로 (맨 앞으로 튀지 않는다), 바로 열 때도 보인다
    const on = () => m.p.evaluate(() => { const n = document.querySelector('.settings-nav-item.is-active'), r = n.getBoundingClientRect(), b = document.querySelector('#settings-nav').getBoundingClientRect(), c = document.querySelector('.settings-close').getBoundingClientRect(); return [n.dataset.section, r.left >= b.left && r.right <= c.left]; });
    await m.p.evaluate(() => fluorite.runCommand('app:hotkeys')); await m.p.waitForTimeout(300); assert.deepStrictEqual(await on(), ['hotkeys', true], '단축키로 바로 열기');
    await m.p.tap('.settings-nav-item[data-section="features"]'); await m.p.waitForTimeout(150); const at = await m.p.$eval('#settings-nav', (n) => n.scrollLeft);
    assert.deepStrictEqual(await on(), ['features', true]); assert.ok(at > 300, '보던 자리 그대로: ' + at);
    for (const id of ['general', 'about', 'latex']) { await m.p.evaluate((id) => document.querySelector('.settings-nav-item[data-section="' + id + '"]').click(), id); await m.p.waitForTimeout(80); assert.deepStrictEqual(await on(), [id, true]); }
    await back();
    await m.p.evaluate(() => fluorite.runCommand('editor:find')); await m.p.waitForSelector('.cm-search');
    const bar = await m.p.$$eval('.cm-search > :is(input, button, label)', (x) => { const b = x[0].parentElement.getBoundingClientRect(), close = document.querySelector('.cm-search [name=close]').getBoundingClientRect(), hit = (r) => r.left < close.right && r.right > close.left && r.top < close.bottom && r.bottom > close.top, rs = x.filter((n) => n.name !== 'close').map((n) => n.getBoundingClientRect()); return { 높이: b.height, 밖: rs.filter((r) => r.left < b.left || r.right > b.right).length, 겹침: rs.filter(hit).length, 작음: rs.filter((r) => r.height < 34).length }; });
    assert.ok(bar.높이 < 150 && !bar.밖 && !bar.겹침 && !bar.작음, '찾기 막대: ' + JSON.stringify(bar)); await back();
    // 그래프: 이름까지 화면 안에, 다 자리 잡으면 더 그리지 않는다
    await m.p.evaluate(() => { window.__draws = 0; const real = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { window.__draws++; return real.apply(this, a); }; fluorite.runCommand('graph:open'); });
    await m.p.waitForFunction(() => window.__draws > 50); await m.p.waitForFunction(() => { const n = window.__draws, same = n === window.__last; window.__last = n; return same; }, null, { polling: 400, timeout: 30000 });
    const g = await m.p.evaluate(() => { const g = fluorite.graph, w = document.querySelector('.graph-view canvas').getBoundingClientRect().width; return { 밖: g.nodes.filter((n) => { const x = g.view.x + n.x * g.view.k; return x - n.half < 0 || x + n.half > w; }).map((n) => n.name), 폭: g.nodes.every((n) => n.half > 5), 줄임: g.nodes.filter((n) => /…$/.test(n.tag)).length }; });
    assert.deepStrictEqual(g, { 밖: [], 폭: true, 줄임: 1 }, '그래프 이름'); await m.p.evaluate(() => { window.__draws = 0; }); await m.p.waitForTimeout(300); assert.strictEqual(await m.p.evaluate(() => window.__draws), 0, '가만히 있으면 그리지 않음');
    await back(); await m.p.evaluate(() => fluorite.runCommand('note:quick')); await m.p.waitForSelector('.quick-text'); assert.strictEqual(await m.p.$('.quick-hint'), null, '손가락 화면에는 키 안내 없음');
    assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('좁은 화면: 설정 분류 줄은 보던 자리에, 찾기 막대 세 줄, 그래프는 이름까지 화면 안 · 가만히 있으면 쉼');
  }

  // 25. 안드로이드의 글 넣기(EditContext): 노트를 바꾼 직후 화면을 짚지 않고 친 글자도 그 노트의 커서 자리에, 창을 열면 자판이 내려가고 닫아도 튀어 오르지 않음
  {
    const m = await page(), doc = () => m.p.evaluate(() => fluorite.editor.view.state.doc.toString());
    const ime = () => m.p.evaluate(() => { const c = fluorite.editor.view.contentDOM.editContext; return c ? [c.text, c.selectionStart, c.selectionEnd] : null; });
    await m.p.evaluate(async () => { await fluorite.createFile('긴 글.md', '하나 둘 셋 넷 다섯 여섯 일곱'); await fluorite.createFile('짧은 글.md', '가나'); fluorite.open('긴 글.md'); fluorite.runCommand('view:edit'); });
    await m.p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await m.p.keyboard.type('끝'); await m.p.waitForTimeout(80);
    assert.deepStrictEqual(await ime(), ['하나 둘 셋 넷 다섯 여섯 일곱끝', 18, 18]);
    await m.p.evaluate(() => fluorite.open('짧은 글.md')); await m.p.waitForTimeout(150); assert.deepStrictEqual(await ime(), ['가나', 0, 0], '자판이 아는 글도 새 노트로');
    await m.p.keyboard.type('다라'); await m.p.waitForTimeout(80); assert.strictEqual(await doc(), '다라가나', '바꾸자마자 친 글자');
    await m.p.evaluate(() => fluorite.open('긴 글.md')); await m.p.waitForTimeout(150); await m.p.keyboard.type('!'); await m.p.waitForTimeout(80); assert.strictEqual(await doc(), '하나 둘 셋 넷 다섯 여섯 일곱끝!', '돌아오면 쓰던 자리에');
    for (const id of ['ink:new', 'app:settings', 'study:open', 'graph:open']) {
      await m.p.evaluate(() => fluorite.editor.view.focus()); await m.p.evaluate((c) => fluorite.runCommand(c), id); await m.p.waitForTimeout(200);
      assert.ok(!(await m.p.evaluate(() => document.activeElement.isContentEditable)), id + ': 자판이 내려감'); await fire(m.p, 'backButton'); await m.p.waitForTimeout(200);
      assert.ok(!(await m.p.evaluate(() => document.activeElement.isContentEditable)), id + ': 닫아도 자판이 튀어 오르지 않음');
    }
    assert.strictEqual(await doc(), '하나 둘 셋 넷 다섯 여섯 일곱끝!'); assert.deepStrictEqual(m.errs, []);
    await m.ctx.close();
    ok('안드로이드 글 넣기: 노트를 바꾼 직후 친 글자도 그 노트에, 창을 여닫아도 자판이 튀지 않음');
  }

  // 26. 휴대폰 자판으로 목록 · 인용 · 표 바로 아래에 쓰기: 글쇠 이름이 오지 않아도(keyCode 229) 빈 줄을 두고, 이어 치는 기호와 지우기에는 끼어들지 않음. 예전 WebView(EditContext 없음)도 같게
  for (const old of [false, true]) {
    const m = await page({}, old ? (p) => p.addInitScript(() => { delete window.EditContext; }) : null), cdp = await m.ctx.newCDPSession(m.p);
    await m.p.evaluate(async () => { await fluorite.createFile('자판.md', ''); fluorite.open('자판.md'); fluorite.runCommand('view:edit'); }); await m.p.waitForTimeout(200);
    const KEY = { windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229, key: 'Unidentified', code: '' }, press = async (run, more) => { await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...KEY, ...more }); if (run) await run(); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...KEY }); await m.p.waitForTimeout(40); };
    const T = '| 가 | 나 |\n|---|---|\n| 1 | 2 |\n';
    for (const [doc, text, want] of [
      ['- 가\n', ['ㄱ', '그', '글'], '- 가\n\n글▮'], ['> 글\n', ['ㅂ', '바', '밖'], '> 글\n\n밖▮'], [T, ['ㄱ', '그', '글'], T + '\n글▮'], ['> - 가\n> ', ['ㄱ', '글'], '> - 가\n> \n> 글▮'],
      ['- 가\n', '-', '- 가\n-▮'], ['1. 가\n', '2', '1. 가\n2▮'], ['> 글\n', '>', '> 글\n>▮'], ['- 가\n', ' ', '- 가\n ▮'], [T, '|', T + '|▮'], ['- 가\n', 'hello', '- 가\n\nhello▮'], ['- 가\n', { do: 'deleteBackward' }, '- 가▮'], ['> 글\n', { do: 'deleteBackward' }, '> 글▮'], ['- 가\n', { do: 'insertNewline' }, '- 가\n\n▮'], ['가\n', { do: 'deleteBackward' }, '가▮']
    ]) {
      await m.p.evaluate((d) => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: d }, selection: { anchor: d.length } }); }, doc); await m.p.waitForTimeout(60);
      if (Array.isArray(text)) { for (const t of text) await press(() => cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length })); await press(() => cdp.send('Input.insertText', { text: text[text.length - 1] })); }
      else if (text.do) { await press(null, { commands: [text.do] }); await m.p.waitForTimeout(100); } else await press(() => cdp.send('Input.insertText', { text }));
      await m.p.waitForTimeout(40);
      assert.strictEqual(await m.p.evaluate(() => { const s = fluorite.editor.view.state, h = s.selection.main.head, d = s.doc.toString(); return d.slice(0, h) + '▮' + d.slice(h); }), want, (old ? '예전 WebView: ' : '') + JSON.stringify([doc, text]));
    }
    // 편집 도구: 굵게를 켜고 쓰다가 끄기, 빈 줄에서 할 일
    const put = (d) => m.p.evaluate((d) => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: d }, selection: { anchor: d.length } }); }, d), src = () => m.p.evaluate(() => fluorite.editor.getText());
    await put('앞 '); await m.p.tap('#mobile-toolbar [data-cmd="fmt:bold"]'); await m.p.keyboard.type('굵게'); await m.p.tap('#mobile-toolbar [data-cmd="fmt:bold"]'); await m.p.keyboard.type(' 뒤'); assert.strictEqual(await src(), '앞 **굵게** 뒤', '굵게 켜고 끄기');
    await put('앞\n\n'); await m.p.tap('#mobile-toolbar [data-cmd="fmt:task"]'); await m.p.keyboard.type('할 일'); assert.strictEqual(await src(), '앞\n\n- [ ] 할 일', '빈 줄에서 할 일 단추');
    assert.deepStrictEqual(m.errs, []); await m.ctx.close();
  }
  ok('휴대폰 자판: 목록 · 인용 · 표 아래에 쓰면 빈 줄을 두고(한글 조합도), 이어 치는 기호 · 지우기는 그대로, 굵게 · 할 일 단추');

  // 27. 손가락으로 굴리기: 튕겨 굴리는 동안 글이 튀지 않고, 표의 + 막대 · 그림 손잡이에서 굴리기를 시작해도 노트가 바뀌지 않음
  {
    const m = await page(), cdp = await m.ctx.newCDPSession(m.p), text = () => m.p.evaluate(() => fluorite.editor.getText()), top = () => m.p.evaluate(() => document.querySelector('#editor-pane').scrollTop);
    const swipe = async (x, y, dx, dy) => { const at = (type, k) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * k, y: y + dy * k }] }); await at('touchStart', 0); for (let k = 1; k <= 7; k++) { await m.p.waitForTimeout(9); await at('touchMove', k / 7); } await at('touchEnd', 1); };
    const show = async (name, t) => { await m.p.evaluate(async ([n, t]) => { await fluorite.createFile(n, t); fluorite.open(n); fluorite.runCommand('view:edit'); document.querySelector('#editor-pane').scrollTop = 0; if (document.activeElement) document.activeElement.blur(); }, [name, t]); await m.p.waitForTimeout(500); };
    // 다이어그램은 처음 그릴 때 높이가 바뀌므로 뺀다
    await show('굴리기.md', fs.readFileSync(path.join(__dirname, '..', 'Fluorite 문법 정리.md'), 'utf8').replace(/```mermaid[\s\S]*?```/g, ''));
    await m.p.evaluate(() => {
      const v = fluorite.editor.view, pane = document.querySelector('#editor-pane'), P = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'), get = () => P.get.call(pane);
      let fixed = 0, ref = null, at = null, top = 0, s = 0, f = 0; window.__jumps = []; window.__frames = 0;
      Object.defineProperty(pane, 'scrollTop', { configurable: true, get, set(x) { const b = get(); P.set.call(pane, x); fixed += get() - b; } });      // 편집기가 자리를 맞추려고 굴린 양은 따로 센다
      const rows = () => [...v.contentDOM.children].filter((e) => !e.classList.contains('cm-gap'));
      const pick = () => { const r = pane.getBoundingClientRect(); ref = rows().find((e) => { const q = e.getBoundingClientRect(); return q.top >= r.top && q.top < r.bottom; }); at = ref && v.posAtDOM(ref); top = ref && ref.getBoundingClientRect().top; s = get(); f = fixed; };
      // 프레임마다: 글이 움직인 양 = 손가락이 굴린 양
      const tick = () => { window.__frames++; const e = ref && (ref.isConnected ? ref : rows().find((x) => v.posAtDOM(x) === at)); if (e) { const d = e.getBoundingClientRect().top - top + (get() - s) - (fixed - f); if (Math.abs(d) > 4) window.__jumps.push(Math.round(d) + 'px ' + v.state.doc.lineAt(at).number + '줄'); } pick(); if (!window.__quit) requestAnimationFrame(tick); };
      pick(); requestAnimationFrame(tick);
    });
    for (let i = 0; i < 12; i++) { await swipe(180, 600, 0, -440); await m.p.waitForTimeout(450); } const far = await top(); for (let i = 0; i < 12; i++) { await swipe(180, 180, 0, 440); await m.p.waitForTimeout(450); }
    const rolled = await m.p.evaluate(() => { window.__quit = true; delete document.querySelector('#editor-pane').scrollTop; return [window.__frames, window.__jumps]; });
    assert.ok(far > 6000 && rolled[0] > 300, '실제로 굴러감 ' + far); assert.ok(rolled[1].length <= 2, '튕겨 굴리는 동안 글이 튐: ' + rolled[1].join(', '));
    // + 막대와 그림 손잡이는 휴대폰에서 늘 보인다 – 거기서 굴리기를 시작해도 그대로, 톡 누르거나 옆으로 끌면 제 일을 한다
    await m.p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 220; c.height = 120; c.getContext('2d').fillRect(0, 0, 220, 120); await fluorite.vault().writeBinary('첨부/그림.png', Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), (x) => x.charCodeAt(0))); await fluorite.rescan(); });
    const P = '굴리기에 쓰는 문단입니다. 여러 줄로 이어집니다. '.repeat(4) + '\n\n', T = '| 가 | 나 |\n|---|---|\n| 1 | 2 |\n\n', doc = P + P + P + T + P + '![[그림.png]]\n\n' + P.repeat(12);
    await show('손.md', doc); const spot = (sel) => m.p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    for (const sel of ['.cm-fl-tadd.is-row', '.cm-fl-tadd.is-col', '.cm-fl-img-handle']) {
      await m.p.evaluate(() => { document.querySelector('#editor-pane').scrollTop = 0; }); await m.p.waitForTimeout(120); const [x, y] = await spot(sel); await swipe(x, y, 4, -200); await m.p.waitForTimeout(400);
      assert.strictEqual(await text(), doc, sel + ' 에서 굴리기 시작'); if (sel !== '.cm-fl-img-handle') assert.ok(await top() > 100, sel + ' 위에서도 굴러감');
    }
    await m.p.waitForTimeout(1200); await m.p.evaluate(() => { document.querySelector('#editor-pane').scrollTop = 0; }); await m.p.waitForTimeout(150);      // 튕긴 것이 멎은 뒤에 (구르는 동안의 톡은 멈추기다)
    let at = await spot('.cm-fl-tadd.is-row'); await m.p.touchscreen.tap(at[0], at[1]); await m.p.waitForTimeout(200); assert.match(await text(), /\| 1 +\| 2 +\|\n\| +\| +\|\n\n/, '톡 누르면 행이 는다');
    await m.p.evaluate(() => { document.activeElement.blur(); document.querySelector('.cm-fl-img-handle').scrollIntoView({ block: 'center' }); }); await m.p.waitForTimeout(300);
    at = await spot('.cm-fl-img-handle'); await swipe(at[0], at[1], -70, 10); await m.p.waitForTimeout(200); assert.match(await text(), /!\[\[그림\.png\|\d+\]\]/, '옆으로 끌면 크기가 바뀐다');
    // 설정의 슬라이더: 굴리려고 짚은 것으로는 값이 바뀌지 않고, 톡 누르기 · 옆으로 밀기는 된다 (짚은 자리로 값이 튀어 글자 크기가 바뀌었다)
    await m.p.evaluate(() => { fluorite.runCommand('app:settings'); [...document.querySelectorAll('#settings [data-section]')].find((e) => e.dataset.section === 'fonts').click(); }); await m.p.waitForTimeout(400);
    const size = () => m.p.evaluate(() => { const r = document.querySelector('input[type=range][data-key=fontSize]'); return [+r.value, parseInt(r.nextElementSibling.textContent, 10), JSON.parse(localStorage.getItem('fluorite.settings')).fontSize].join(' '); });
    const slide = async (dx, dy) => { await m.p.$eval('input[type=range][data-key=fontSize]', (e) => e.scrollIntoView({ block: 'center' })); await m.p.waitForTimeout(150); const [x, y] = await spot('input[type=range][data-key=fontSize]'); if (dx || dy) await swipe(x + 30, y, dx, dy); else await m.p.touchscreen.tap(x + 30, y); await m.p.waitForTimeout(500); return size(); };
    const was = await size(); for (const [dx, dy] of [[0, -160], [0, 160], [40, -130]]) assert.strictEqual(await slide(dx, dy), was, '슬라이더에서 굴리기 시작');
    const tapped = await slide(0, 0), slid = await slide(-90, 4); assert.ok(tapped !== was && new Set(tapped.split(' ')).size === 1, '톡 누르기 ' + tapped); assert.ok(slid !== tapped && new Set(slid.split(' ')).size === 1, '옆으로 밀기 ' + slid);
    assert.deepStrictEqual(m.errs, []); await m.ctx.close();
    ok('손가락으로 굴리기: 튕겨 굴려도 글이 튀지 않고, 표의 + 막대 · 그림 손잡이 · 설정의 슬라이더에서 시작해도 노트와 설정이 그대로');
  }

  console.log('  페이지 오류 없음');
  await b.close(); server.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
