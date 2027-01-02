// 웹 앱(아이폰 등) 테스트 – npm run build:web 으로 만든 dist/web 을 작은 서버로 띄우고
// 아이폰 화면에서 IndexedDB 저장·새로고침 뒤 유지·그림·오프라인 실행·백업/가져오기·예전 브라우저 보관함 옮기기를 확인한다.
// 실행: node test/web.test.js
'use strict';
const { chromium, devices } = require('playwright');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist/web-test');
execFileSync(process.execPath, [path.join(root, 'tools/build-web.js'), 'dist/web-test'], { stdio: 'inherit' });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const full = path.join(out, rel);
  if (!full.startsWith(out) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  if (rel === 'sw.js' && swExtra) { res.end(fs.readFileSync(full, 'utf8') + swExtra); return; }   // 새 버전을 올린 것처럼
  fs.createReadStream(full).pipe(res);
});
let swExtra = '';
const ok = (m) => console.log('  ✓ ' + m);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mNk+M9Qz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC';

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [];
  const iphone = devices['iPhone 13'];
  const ctx = await b.newContext({ ...iphone, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  const ready = () => p.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  await p.goto(base); await ready();

  // 첫 실행: 웹 앱 표시, 안내 노트·사용 설명서, IndexedDB 에 저장
  assert.ok(await p.evaluate(() => document.body.classList.contains('is-web') && window.FL_WEB === true), '웹 앱 모드');
  assert.ok(await p.evaluate(() => fluorite.files().has('Fluorite에 오신 것을 환영합니다.md') && fluorite.files().has('Fluorite 사용 설명서.md')), '안내 노트');
  assert.ok(await p.$('link[rel="manifest"]') && await p.$('link[rel="apple-touch-icon"]'), '홈 화면 추가용 정보');
  const mf = await (await p.request.get(base + 'manifest.webmanifest')).json();
  assert.strictEqual(mf.display, 'standalone');
  assert.ok(await p.evaluate(() => !document.querySelector('script[src*="mobile.bundle"]')), 'Android 묶음은 빠짐');
  ok('웹 앱으로 열림 (is-web, 홈 화면 추가 정보 · manifest standalone), 안내 노트·사용 설명서');

  // 노트 저장 → 새로고침해도 남음 (IndexedDB)
  await p.evaluate(async () => { await fluorite.createFile('아이폰/첫 노트.md', '# 안녕\n\n$x^2$'); fluorite.open('아이폰/첫 노트.md'); });
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\n\n고친 줄' } }); });
  await p.waitForTimeout(1500);
  await p.reload(); await ready();
  assert.ok(/고친 줄/.test(await p.evaluate(() => (fluorite.files().get('아이폰/첫 노트.md') || {}).content)), '새로고침 뒤에도 노트와 고친 내용이 남음');
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('fluorite.vault')), null, '노트는 localStorage 가 아니라 IndexedDB 에');
  ok('노트 만들기·고치기 → 새로고침해도 유지 (IndexedDB)');

  // 노트 제목은 편집 · 읽기 화면에서 같은 크기 (아이폰의 자동 확대를 막는 입력 칸 16px 이 편집 화면 제목까지 줄여 놓았다)
  const titles = []; for (const mode of ['view:edit', 'view:read']) { await p.evaluate((m) => fluorite.runCommand(m), mode); await p.waitForTimeout(150); titles.push(await p.evaluate(() => { const e = [...document.querySelectorAll('.inline-title')].find((x) => x.offsetWidth), s = getComputedStyle(e); return [s.fontSize, s.lineHeight, s.fontWeight, Math.round(e.getBoundingClientRect().top)].join(' '); })); }
  assert.strictEqual(titles[0], titles[1]); assert.ok(parseFloat(titles[0]) > 20, titles[0]); await p.evaluate(() => fluorite.runCommand('view:edit'));
  ok('휴대폰 화면의 노트 제목: 편집 · 읽기에서 같은 크기와 자리');

  // 그림 넣기 → 새로고침해도 표시
  await p.evaluate(async (b64) => {
    fluorite.open('아이폰/첫 노트.md');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await fluorite.attachFiles([new File([bin], '결정.png', { type: 'image/png' })], null, false);
  }, PNG);
  await p.waitForTimeout(800);
  await p.reload(); await ready();
  await p.evaluate(() => { fluorite.open('아이폰/첫 노트.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(500);
  const img = await p.evaluate(() => { const i = document.querySelector('#preview img'); return i && { src: i.src.slice(0, 5), w: i.naturalWidth }; });
  assert.deepStrictEqual(img, { src: 'blob:', w: 2 }, '그림이 보관함에서 보임');
  ok('그림 넣기 → 첨부 폴더에 저장, 새로고침 뒤에도 표시');

  // PDF: 넣기 → [[x.pdf#page=2]] 로 그 쪽 열기 → 글 고르고 형광펜·메모 → 메모 노트, 다시 열면 형광펜 → 노트에 인용
  await p.evaluate(async (b64) => {
    await fluorite.createFile('아이폰/공부.md', '# 공부\n');
    fluorite.open('아이폰/공부.md');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await fluorite.attachFiles([new File([bin], '광합성.pdf', { type: 'application/pdf' })], null, false);
  }, fs.readFileSync(path.join(__dirname, 'fixtures/sample.pdf')).toString('base64'));
  await p.waitForTimeout(500);
  await p.evaluate(() => fluorite.navigate('광합성.pdf#page=2'));
  await p.waitForSelector('.pdf-pg[data-page="2"] .textLayer span', { timeout: 20000 });
  assert.strictEqual(await p.inputValue('.pdf-page input'), '2', '#page=2 로 둘째 쪽');
  const pick = (word) => p.evaluate((w) => {
    const s = [...document.querySelectorAll('.pdf-pg .textLayer span')].find((x) => x.textContent.includes(w));
    const t = s.firstChild, i = t.nodeValue.indexOf(w);
    const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    s.closest('.pdf-pages').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, word).then(() => p.waitForSelector('.pdf-pop:not([hidden])', { timeout: 3000 }));
  await pick('mitochondria');
  await p.click('.pdf-pop [data-pa="hl"]');
  await pick('ATP synthesis');
  await p.click('.pdf-pop [data-pa="memo"]');
  await p.fill('.pdf-memo-box textarea', '에너지 화폐');
  await p.click('.pdf-memo-box [data-pa="memo-save"]');
  await p.waitForTimeout(300);
  const memoNote = await p.evaluate(() => fluorite.files().get('광합성 메모.md') && fluorite.files().get('광합성 메모.md').content);
  assert.ok(memoNote && memoNote.includes('> [!quote] [[광합성.pdf#page=2|2쪽]]\n> mitochondria') && memoNote.includes('> ATP synthesis\n\n에너지 화폐'), '메모 노트: ' + memoNote);
  assert.deepStrictEqual(await p.evaluate(() => fluorite.pdfNotes(fluorite.files().get('광합성 메모.md').content, '광합성.pdf').map((x) => [x.page, x.text, x.memo])),
    [[2, 'mitochondria', ''], [2, 'ATP synthesis', '에너지 화폐']]);
  await pick('Second page');
  await p.click('.pdf-pop [data-pa="quote"]');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => fluorite.files().get('아이폰/공부.md').content.includes('> Second page\n> — [[광합성.pdf#page=2|2쪽]]')), '노트에 인용');
  await p.evaluate(() => fluorite.openPdf('광합성.pdf', 2));
  await p.waitForSelector('.pdf-pg[data-page="2"] .pdf-hl', { timeout: 20000 });
  assert.ok(await p.$$eval('.pdf-pg[data-page="2"] .pdf-hl', (a) => a.length) >= 2, '다시 열면 형광펜');
  await p.evaluate(() => fluorite.closePdf());
  await p.evaluate(() => { fluorite.open('아이폰/공부.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(300);
  await p.click('#preview .pdf-embed .markdown-embed-title');
  await p.waitForSelector('.pdf-backdrop:not([hidden]) .pdf-pg', { timeout: 20000 });
  await p.evaluate(() => fluorite.closePdf());
  ok('PDF: 쪽 링크로 열기, 형광펜·메모 → 메모 노트, 다시 열면 형광펜, 노트에 인용, ![[x.pdf]] 카드로 열기');

  // 폴더 옮기기 → 노트·그림이 IndexedDB 에서도 옮겨짐 (폴더 이름 바꾸기와 같은 경로)
  await p.evaluate(async () => { await fluorite.createFile('첨부/설명.md', '![[결정.png]]'); });
  await p.setViewportSize({ width: 1100, height: 800 });
  await p.evaluate(async () => { await fluorite.createFile('목적지/a.md', 'a'); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); });
  await p.waitForTimeout(300);
  await p.locator('.tree-item[data-folder="첨부"]').dragTo(p.locator('.tree-item[data-folder="목적지"]'));
  await p.waitForTimeout(800);
  await p.reload(); await ready();
  assert.ok(await p.evaluate(() => fluorite.files().has('목적지/첨부/설명.md') && !fluorite.files().has('첨부/설명.md')), '노트가 옮겨진 채로 남음');
  await p.evaluate(() => { fluorite.open('목적지/첨부/설명.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(400);
  assert.ok(await p.evaluate(() => { const i = document.querySelector('#preview img'); return !!i && i.naturalWidth === 2; }), '옮긴 그림도 보임');
  await p.setViewportSize(iphone.viewport);
  ok('폴더를 끌어서 옮기면 안의 노트·그림도 함께 옮겨지고 새로고침 뒤에도 유지');

  // 보관함을 여는 데 오래 걸릴 때 (노트가 많음): 빈 편집 칸 · 빈 서랍 대신 여는 중이라고 알리고, 그사이 누른 명령은 다 연 뒤에
  {
    const slow = await b.newContext({ ...iphone }), q = await slow.newPage(); q.on('pageerror', (e) => errs.push(e.message));
    await q.goto(base); await q.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    await q.evaluate(async () => { fluorite.runCommand('note:daily'); await new Promise((r) => setTimeout(r, 300)); await fluorite.flushAll(); });
    const day = await q.evaluate(() => fluorite.current); assert.ok(/^\d{4}-\d\d-\d\d\.md$/.test(day), day);
    await q.evaluate((k) => { fluorite.runCommand('view:edit'); fluorite.editor.view.dispatch({ changes: { from: fluorite.editor.view.state.doc.length, insert: '\n오늘 쓴 글' } }); return fluorite.flushAll(); }, day);
    await q.addInitScript(() => {
      const real = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, v) {
        if (name !== 'fluorite') return real.call(this, name, v);
        const fake = {};
        setTimeout(() => { const r = real.call(this, name, v); for (const k of ['onsuccess', 'onerror', 'onupgradeneeded', 'onblocked']) r[k] = (e) => fake[k] && fake[k].call(r, e); for (const k of ['result', 'error', 'transaction']) Object.defineProperty(fake, k, { get: () => r[k] }); }, 1500);
        return fake;
      };
    });
    await q.goto(base); await q.waitForFunction(() => window.fluorite); await q.waitForTimeout(700);
    const st = await q.evaluate(() => { const seen = (s) => { const n = document.querySelector(s), r = n && n.getBoundingClientRect(), c = n && getComputedStyle(n); return !!n && r.width > 0 && r.height > 0 && c.visibility === 'visible' && +c.opacity > 0.9 && r.left < innerWidth && r.right > 0; }; return { notes: fluorite.files().size, tell: seen('.opening-state'), pane: seen('#editor-pane') || seen('#preview-pane'), drawer: seen('.sidebar-left'), empty: seen('#empty') }; });
    assert.deepStrictEqual(st, { notes: 0, tell: true, pane: false, drawer: false, empty: false }, '여는 동안');
    await q.evaluate(() => fluorite.runCommand('note:daily'));
    await q.waitForFunction((k) => fluorite.current === k, day, { timeout: 6000 }); await q.evaluate(() => fluorite.flushAll());
    assert.ok(await q.evaluate((k) => /오늘 쓴 글/.test(fluorite.files().get(k).content) && ![...fluorite.files().keys()].some((x) => /충돌/.test(x)) && !document.querySelector('.is-opening'), day), '여는 동안 누른 “오늘의 노트” 는 있던 노트를 연다');
    await slow.close();
    ok('보관함을 여는 데 오래 걸리면 여는 중이라고 알리고, 그사이 누른 명령은 다 연 뒤에');
  }

  // 백업(.zip) → 다른 기기(새 브라우저)에서 가져오기
  const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => fluorite.runCommand('vault:backup'))]);
  const zipPath = path.join(out, '..', 'web-test-backup.zip');
  await dl.saveAs(zipPath);
  const zbuf = fs.readFileSync(zipPath);
  assert.strictEqual(zbuf.slice(0, 4).toString('latin1'), 'PK\u0003\u0004');
  assert.ok(zbuf.includes(Buffer.from('아이폰/첫 노트.md')) && zbuf.includes(Buffer.from('목적지/첨부/결정.png')), '백업에 노트·그림이 경로째');
  const ctx2 = await b.newContext({ ...iphone });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errs.push(e.message));
  await p2.goto(base); await p2.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.evaluate(() => fluorite.runCommand('vault:import'))]);
  await chooser.setFiles(zipPath);
  await p2.waitForFunction(() => fluorite.files().has('아이폰/첫 노트.md'), null, { timeout: 5000 });
  assert.ok(/고친 줄/.test(await p2.evaluate(() => fluorite.files().get('아이폰/첫 노트.md').content)));
  assert.ok(!(await p2.evaluate(() => [...fluorite.files().keys()].some((k) => /\(가져옴\)/.test(k)))), '내용이 같은 안내 노트는 겹치지 않음');
  await p2.evaluate(() => { fluorite.open('목적지/첨부/설명.md'); fluorite.runCommand('view:read'); });
  await p2.waitForTimeout(400);
  assert.ok(await p2.evaluate(() => { const i = document.querySelector('#preview img'); return !!i && i.naturalWidth === 2; }), '가져온 그림도 보임');
  // 다른 프로그램이 deflate 로 묶은 zip 도 읽는다
  const deflated = path.join(out, '..', 'web-test-deflate.zip');
  fs.rmSync(deflated, { force: true });
  const tmp = fs.mkdtempSync(path.join(out, '..', 'zsrc-'));
  fs.mkdirSync(path.join(tmp, '내 노트'));
  fs.writeFileSync(path.join(tmp, '내 노트', '압축.md'), '# 압축된 노트\n'.repeat(50));
  execFileSync('zip', ['-r', '-q', deflated, '내 노트'], { cwd: tmp });
  const [ch2] = await Promise.all([p2.waitForEvent('filechooser'), p2.evaluate(() => fluorite.runCommand('vault:import'))]);
  await ch2.setFiles(deflated);
  await p2.waitForFunction(() => fluorite.files().has('압축.md') || fluorite.files().has('내 노트/압축.md'), null, { timeout: 5000 });
  ok('보관함 백업(.zip, 노트·그림 경로째) → 새 브라우저에서 가져오기, 다른 프로그램이 압축한 zip 도 읽음');
  // 같은 백업을 다시 가져와도 겹치지 않고, 그사이 고친 그림은 덮지 않는다 – 백업의 그림은 “(가져옴)” 으로, 함께 가져온 노트가 그것을 가리킨다
  {
    const again = async () => { const [c] = await Promise.all([p2.waitForEvent('filechooser'), p2.evaluate(() => { document.querySelectorAll('.notice').forEach((n) => n.remove()); fluorite.runCommand('vault:import'); })]); await c.setFiles(zipPath); await p2.waitForFunction(() => [...document.querySelectorAll('.notice')].some((n) => /가져왔습니다/.test(n.textContent)), null, { timeout: 8000 }); };
    const names = () => p2.evaluate(() => [[...fluorite.files().keys()].filter((k) => /가져옴/.test(k)), [...fluorite.vault().assets.keys()].filter((k) => /결정/.test(k)).sort()]);
    await again();
    assert.deepStrictEqual(await names(), [[], ['목적지/첨부/결정.png']], '같은 것은 모두 건너뜀');
    await p2.evaluate(async () => { await fluorite.vault().writeBinary('목적지/첨부/결정.png', new Uint8Array([1, 2, 3])); const f = '목적지/첨부/설명.md'; fluorite.open(f); fluorite.runCommand('view:edit'); fluorite.editor.view.dispatch({ changes: { from: 0, insert: '백업한 뒤에 고침\n' } }); await fluorite.flushAll(); });
    await again();
    assert.deepStrictEqual(await names(), [['목적지/첨부/설명 (가져옴).md'], ['목적지/첨부/결정 (가져옴).png', '목적지/첨부/결정.png']], '고친 노트 · 그림은 둘 다');
    assert.deepStrictEqual(await p2.evaluate(async () => [...(await fluorite.vault().readBinary('목적지/첨부/결정.png'))]), [1, 2, 3], '고친 그림은 그대로');
    const text = await p2.evaluate(() => fluorite.files().get('목적지/첨부/설명 (가져옴).md').content);
    assert.ok(/결정 \(가져옴\)\.png|결정%20%28가져옴%29\.png/.test(text) && !/결정\.png/.test(text), '가져온 노트는 가져온 그림을: ' + text);
    await p2.evaluate(() => { fluorite.open('목적지/첨부/설명 (가져옴).md'); fluorite.runCommand('view:read'); }); await p2.waitForTimeout(400);
    assert.ok(await p2.evaluate(() => { const i = document.querySelector('#preview img'); return !!i && i.naturalWidth === 2; }), '그 그림이 보임');
    ok('백업을 다시 가져와도 겹치지 않고, 그사이 고친 그림 · 노트는 덮지 않고 둘 다 남김');
  }

  // 오프라인: 서비스 워커가 앱 파일을 저장해 두어 인터넷 없이 열린다
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(async () => { await p.reload(); await ready(); });
  assert.ok(await p.evaluate(() => !!navigator.serviceWorker.controller), '서비스 워커가 페이지를 맡음');
  await p.waitForTimeout(500);
  await ctx.setOffline(true);
  await p.reload(); await ready();
  assert.ok(await p.evaluate(() => fluorite.files().has('아이폰/첫 노트.md')), '오프라인에서도 열리고 노트가 있음');
  await p.evaluate(() => { fluorite.open('아이폰/첫 노트.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(400);
  assert.ok(await p.evaluate(() => !!document.querySelector('#preview .katex')), '오프라인에서도 수식 표시');
  await ctx.setOffline(false);
  ok('오프라인 실행 (서비스 워커), 수식 표시');

  // 새 버전 배포: 서비스 워커가 새 파일을 받으면 보고 있는 화면에는 “다시 불러오기” 단추 (예전에는 앱을 한 번 더 껐다 켜야 바뀌었다)
  await p.evaluate(() => { window.__beforeUpdate = true; });
  swExtra = '\n/* 새 버전 ' + Date.now() + ' */\n';
  await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await p.waitForFunction(() => [...document.querySelectorAll('#notices .notice')].some((n) => n.textContent.includes('새 버전을 받았습니다')), null, { timeout: 15000 });
  await p.click('#notices .notice-action:has-text("다시 불러오기")');
  await p.waitForFunction(() => window.fluorite && !window.__beforeUpdate, null, { timeout: 15000 });
  await ready();
  assert.ok(await p.evaluate(() => fluorite.files().has('아이폰/첫 노트.md')), '다시 불러온 뒤에도 노트 그대로');
  ok('웹 앱 업데이트: 서비스 워커가 새 버전을 받으면 “다시 불러오기” 단추 → 저장하고 새 버전으로');

  // 휴대폰 화면: 서랍식 사이드바, 편집 도구
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.evaluate(() => fluorite.editor.focus());
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('#mobile-toolbar')).display !== 'none'), '키보드 위 편집 도구');
  ok('아이폰 화면: 편집할 때 키보드 위 편집 도구');

  // 예전 브라우저 보관함(localStorage)은 처음 열 때 IndexedDB 로 옮긴다
  const ctx3 = await b.newContext({ ...iphone });
  await ctx3.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('fluorite.vault', JSON.stringify({ version: 1, files: { '예전 노트.md': { c: '예전 내용', t: 1 } } })); } });
  const p3 = await ctx3.newPage();
  p3.on('pageerror', (e) => errs.push(e.message));
  await p3.goto(base); await p3.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  assert.deepStrictEqual(await p3.evaluate(() => [...fluorite.files().keys()]), ['예전 노트.md'], '예전 브라우저 보관함을 그대로 가져옴');
  ok('예전 브라우저 보관함(localStorage)을 IndexedDB 로 옮김');

  // 손글씨: 그려서 넣으면 PNG(획 정보 포함)가 첨부되고, 다시 열어 고칠 수 있다
  const p5 = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  p5.on('pageerror', (e) => errs.push(e.message));
  await p5.goto(base); await p5.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  await p5.evaluate(async () => { await fluorite.createFile('필기.md', '풀이'); fluorite.open('필기.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); fluorite.runCommand('ink:new'); });
  await p5.waitForSelector('.ink-canvas');
  const cb = await (await p5.$('.ink-canvas')).boundingBox();
  await p5.mouse.move(cb.x + 40, cb.y + 40); await p5.mouse.down(); await p5.mouse.move(cb.x + 300, cb.y + 120, { steps: 8 }); await p5.mouse.up();
  // 그리는 동안 누른 글쇠는 손글씨 창의 것 – 뒤의 노트에 글자가 들어가거나 되돌려지지 않는다. 그만두면 쓰던 자리로
  for (const k of ['z', 'q', '가', 'Control+z', 'Control+y', 'Control+b', 'Delete', 'Enter', 'Tab']) { if (k === '가') await p5.keyboard.insertText(k); else await p5.keyboard.press(k); }
  assert.strictEqual(await p5.evaluate(() => fluorite.editor.view.state.doc.toString()), '풀이', '그리는 동안 뒤의 노트는 그대로'); assert.ok(await p5.evaluate(() => !!document.activeElement.closest('.ink-overlay')), '초점은 손글씨 창에');
  await p5.click('.ink-save'); await p5.waitForTimeout(800);
  const inkDoc = await p5.evaluate(() => fluorite.files().get('필기.md').content);
  assert.ok(/^풀이\n!\[\[손글씨 \d{8}-\d{6}\.png\]\]\n$/.test(inkDoc), '손글씨 그림을 제 줄에 넣음: ' + JSON.stringify(inkDoc));
  assert.strictEqual(await p5.evaluate(() => fluorite.editor.view.state.selection.main.head), inkDoc.length, '그림 아랫줄에서 이어 쓴다');
  await p5.evaluate(() => fluorite.runCommand('view:read')); await p5.waitForTimeout(400);
  await (await p5.$('#preview img[data-asset]')).click(); await p5.waitForSelector('.img-zoom-edit');   // 크게 보기 → “손글씨 고치기”
  await p5.click('.img-zoom-edit'); await p5.waitForSelector('.ink-canvas');
  await p5.click('.ink-clear'); await p5.mouse.move(cb.x + 50, cb.y + 300); await p5.mouse.down(); await p5.mouse.move(cb.x + 80, cb.y + 330, { steps: 4 }); await p5.mouse.up();
  await p5.click('.ink-save'); await p5.waitForTimeout(800);
  ok('손글씨: 그려서 넣기, 읽기 보기에서 눌러 크게 본 뒤 “손글씨 고치기”로 다시 고치기');

  // 폴더마다 같은 이름의 그림(img/그림.png): 노트를 오가도 · 임베드 · 옆 창 · 떠 보기에서도 그 노트 폴더의 그림 (예전에는 먼저 본 노트의 그림이 남았다)
  await p5.evaluate(async () => {
    const png = (w) => new Promise((res) => { const c = document.createElement('canvas'); c.width = w; c.height = 10; c.toBlob((bl) => bl.arrayBuffer().then((x) => res(new Uint8Array(x)))); }), v = fluorite.vault();
    await v.writeBinary('가/img/그림.png', await png(11)); await v.writeBinary('나/img/그림.png', await png(22));
    const body = '처음\n\n![[img/그림.png]]\n\n![설명](img/그림.png)\n\n> [!note] 콜아웃\n> ![[img/그림.png]]\n\n| 표 |\n|---|\n| ![[img/그림.png]] |\n\n끝\n';
    await fluorite.createFile('가/가노트.md', body); await fluorite.createFile('나/나노트.md', body + '\n![[가노트]]\n\n[[가노트]]\n');
  });
  const widths = (sel) => p5.$$eval(sel + ' img', (n) => n.map((x) => x.naturalWidth).filter(Boolean).join()), A4 = '11,11,11,11', B4 = '22,22,22,22';
  for (const mode of ['edit', 'read']) for (const [n, want] of [['가/가노트.md', A4], ['나/나노트.md', B4 + ',' + A4], ['가/가노트.md', A4]]) {
    await p5.evaluate(([n, m]) => { fluorite.open(n); fluorite.runCommand('view:' + m); }, [n, mode]); await p5.waitForTimeout(350);
    assert.strictEqual(await widths(mode === 'edit' ? '#editor' : '#preview'), want, mode + ' ' + n);
  }
  await p5.evaluate(() => { fluorite.runCommand('view:edit'); fluorite.runCommand('pane:side-open'); }); await p5.waitForTimeout(150); await p5.keyboard.type('나노트'); await p5.keyboard.press('Enter'); await p5.waitForTimeout(450);
  assert.deepStrictEqual([await widths('#editor'), await widths('.side-editor')], [A4, B4 + ',' + A4], '옆 창 편집');
  // 옆 창에 그림을 붙여 넣으면 옆 창의 노트에
  await p5.click('.side-editor .cm-line:has-text("끝") >> nth=0'); await p5.keyboard.press('End');
  await p5.evaluate(() => new Promise((res) => { const c = document.createElement('canvas'); c.width = c.height = 8; c.toBlob((bl) => { const dt = new DataTransfer(); dt.items.add(new File([bl], 'image.png', { type: 'image/png' })); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); res(); }); }));
  await p5.waitForTimeout(500); assert.deepStrictEqual(await p5.evaluate(() => ['가/가노트.md', '나/나노트.md'].map((k) => /끝!\[\[붙여넣은 그림 [\d-]+\.png\]\]/.test(fluorite.files().get(k).content))), [false, true], '옆 창에 붙여 넣기');
  await p5.click('[data-side="mode"]'); await p5.waitForTimeout(400); assert.strictEqual(await widths('.side-preview'), B4 + ',8,' + A4, '옆 창 읽기');
  await p5.click('.side-preview img >> nth=0'); await p5.waitForSelector('.img-zoom'); assert.strictEqual(await widths('.img-zoom'), '22', '옆 창의 그림 크게 보기'); await p5.keyboard.press('Escape'); await p5.waitForTimeout(150);
  await p5.evaluate(() => { fluorite.runCommand('pane:side-close'); fluorite.open('나/나노트.md'); fluorite.runCommand('view:read'); }); await p5.waitForTimeout(300); await p5.hover('#preview a.internal-link:has-text("가노트")'); await p5.waitForSelector('.hover-popover'); await p5.waitForTimeout(200);
  assert.strictEqual(await widths('.hover-popover'), A4, '떠 보기'); await p5.mouse.move(5, 5);
  // HTML 파일로 내보내면 그림이 파일 안에 (blob: 주소로 나가서 다른 데서 열면 비어 있었다)
  const [page5] = await Promise.all([p5.waitForEvent('download'), p5.evaluate(() => fluorite.runCommand('export:html'))]), html = fs.readFileSync(await page5.path(), 'utf8');
  assert.deepStrictEqual([(html.match(/<img src="data:image\/png;base64,/g) || []).length, /blob:|data-asset|가\/img/.test(html)], [9, false], '내보낸 HTML 의 그림');
  ok('폴더마다 같은 이름의 그림: 노트 · 임베드 · 옆 창 · 떠 보기가 제 폴더의 그림을, 옆 창에 붙여 넣은 그림은 옆 창의 노트에, 내보낸 HTML 에는 그림이 파일 안에');
  // 손글씨 도구: 형광펜 · 도형 · 부분 지우개 · 올가미 옮기기 · 되돌리기/다시 하기 · 바탕 · 여백 자르기
  {
    await p5.evaluate(() => { window.__ink = null; FluoriteInk.open({ title: '시험', onSave: (b, ink) => { window.__ink = { ink, back: FluoriteInk.read(b), url: URL.createObjectURL(new Blob([b], { type: 'image/png' })) }; } }); });
    await p5.waitForSelector('.ink-canvas');
    const c2 = await (await p5.$('.ink-canvas')).boundingBox();
    const W = await p5.evaluate(() => parseFloat(document.querySelector('.ink-canvas').style.width));
    const sx = c2.width / 300;                      // 칸이 좁으면 비율대로
    const drag = async (pts) => { await p5.mouse.move(c2.x + pts[0][0] * sx, c2.y + pts[0][1] * sx); await p5.mouse.down(); for (const q of pts.slice(1)) await p5.mouse.move(c2.x + q[0] * sx, c2.y + q[1] * sx, { steps: 5 }); await p5.mouse.up(); };
    await p5.click('.ink-tool[data-tool="hl"]'); await drag([[20, 20], [200, 20]]);
    await p5.click('.ink-tool[data-tool="rect"]'); await drag([[20, 60], [120, 120]]);
    await p5.click('.ink-tool[data-tool="line"]'); await drag([[20, 160], [260, 160]]);
    await p5.click('.ink-tool[data-tool="cut"]'); await drag([[140, 150], [140, 170]]);              // 직선 가운데를 자름 → 둘로
    await p5.click('.ink-tool[data-tool="select"]'); await drag([[10, 50], [130, 50], [130, 130], [10, 130], [10, 50]]);   // 네모를 고름
    assert.strictEqual(await p5.$eval('.ink-selinfo', (e) => e.textContent), '1개 고름');
    await drag([[70, 90], [70, 230]]);                                                               // 아래로 옮김
    await p5.keyboard.press('Control+z'); await p5.keyboard.press('Control+y');                       // 되돌렸다 다시
    await p5.selectOption('.ink-bg', 'lines');
    await p5.click('.ink-save'); await p5.waitForTimeout(800);
    const r = await p5.evaluate(() => window.__ink && { kinds: window.__ink.ink.strokes.map((s) => (s.t || '') + (s.k ? 'k' : '')), rectY: Math.min(...window.__ink.ink.strokes[1].p.map((q) => q[1])),
      bg: window.__ink.ink.bg, back: !!window.__ink.back && window.__ink.back.strokes.length, w: window.__ink.ink.w });
    assert.ok(r && r.kinds.join() === 'hl,k,k,k' && r.bg === 'lines' && r.back === 4, JSON.stringify(r));
    assert.ok(r.rectY > 60 / 300 * W * 1.5, '올가미로 옮김: ' + JSON.stringify(r));
    const dim = await p5.evaluate(() => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.src = window.__ink.url; }));
    assert.ok(dim[0] < r.w * 2, '여백 자르기: ' + dim);
    ok('손글씨 도구: 형광펜 · 네모 · 직선 · 부분 지우개(둘로 나뉨) · 올가미로 골라 옮기기 · 되돌리기/다시 하기 · 줄 바탕 · 여백 자르기');
  }

  // 기기 간 동기화: 가짜 GitHub(test/fixtures/github-mock.js)로 기기 두 대를 맞춘다
  {
    const { createMock } = require('./fixtures/github-mock.js');
    const gh = createMock({ owner: 'me', name: 'notes' });
    const route = async (r) => {
      const req = r.request(), u = new URL(req.url());
      let body = null; try { body = req.postDataJSON(); } catch (e) { /* 없음 */ }
      if (req.headers().authorization !== 'Bearer test-token') { await r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"Bad credentials"}' }); return; }
      try { const data = await gh.request(req.method(), u.pathname + u.search, body); await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) }); }
      catch (e) { await r.fulfill({ status: e.status || 500, contentType: 'application/json', body: JSON.stringify({ message: e.message }) }); }
    };
    const dev = async () => {
      const c = await b.newContext({ viewport: { width: 1100, height: 800 } });
      await c.route('https://api.github.com/**', route);
      const pg = await c.newPage();
      pg.on('pageerror', (e) => errs.push(e.message));
      pg.on('dialog', (d) => d.accept());
      await pg.goto(base); await pg.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
      await pg.evaluate(() => { localStorage.setItem('fluorite.syncToken', JSON.stringify('test-token')); });
      return pg;
    };
    const A = await dev(), B = await dev();
    for (const pg of [A, B]) {
      await pg.keyboard.press('Control+Comma'); await pg.click('.settings-nav-item[data-section="sync"]');
      await pg.fill('input[data-key="syncRepo"]', 'me/notes'); await pg.fill('input[data-key="syncDir"]', 'Fluorite'); await pg.waitForTimeout(400);
      await pg.keyboard.press('Escape');
    }
    const syncA = () => A.evaluate(() => fluorite.sync());
    const syncB = () => B.evaluate(() => fluorite.sync());
    await A.evaluate(async () => { await fluorite.createFile('수업/물리.md', '# 물리\n$F=ma$'); fluorite.open('수업/물리.md'); });
    await syncA();
    assert.ok(gh.files()['Fluorite/수업/물리.md'] === '# 물리\n$F=ma$', 'A 가 저장소에 올림: ' + Object.keys(gh.files()).join());
    await syncB();
    assert.strictEqual(await B.evaluate(() => fluorite.files().get('수업/물리.md')?.content), '# 물리\n$F=ma$', 'B 가 받음');
    // 양쪽에서 같은 줄을 고치면 충돌 사본 (다른 줄이면 합친다 – test/sync-web.test.js)
    await A.evaluate(async () => { fluorite.open('수업/물리.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: ' A 에서' } }); });
    await syncA();
    await B.evaluate(async () => { fluorite.open('수업/물리.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: ' B 에서' } }); });
    await syncB();
    const bKeys = await B.evaluate(() => [...fluorite.files().keys()].filter((k) => k.startsWith('수업/')));
    assert.ok(bKeys.length === 2 && bKeys.some((k) => /충돌/.test(k)), 'B 에 충돌 사본: ' + bKeys.join());
    assert.ok((await B.evaluate(() => fluorite.files().get('수업/물리.md').content)).endsWith('B 에서'), 'B 의 판은 그대로');
    await syncA();
    assert.ok((await A.evaluate(() => fluorite.files().get('수업/물리.md').content)).endsWith('B 에서'), 'A 도 B 판을 받음 (A 판은 충돌 사본에)');
    // 지우기 → 다른 기기 휴지통
    await A.evaluate(async () => { await fluorite.deletePath('수업/물리.md', { quiet: true }); });
    await syncA(); await syncB();
    assert.ok(!(await B.evaluate(() => fluorite.files().has('수업/물리.md'))), 'A 에서 지운 노트가 B 에서도 지워짐');
    assert.ok((await B.evaluate(async () => (await fluorite.trash.list()).map((x) => x.path))).includes('수업/물리.md'), 'B 휴지통에 남음');
    // 그림 첨부도 맞춤, 안내 노트(고치지 않은 것)는 올리지 않음
    await A.evaluate(async (png) => { await fluorite.createFile('그림 노트.md', ''); fluorite.open('그림 노트.md'); fluorite.runCommand('view:edit'); await fluorite.attachFiles([new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], '사진.png', { type: 'image/png' })], 0); }, PNG);
    await syncA(); await syncB();
    assert.ok(await B.evaluate(async () => !!(await (async () => { for (let i = 0; i < 20; i++) { const hit = [...document.querySelectorAll('*')].length && [...(window.fluorite.files().keys())].includes('그림 노트.md'); if (hit) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })())), 'B 가 그림 노트를 받음');
    assert.ok(Object.keys(gh.files()).some((k) => /사진\.png$/.test(k)), '그림이 저장소에');
    assert.ok(!Object.keys(gh.files()).some((k) => /환영합니다/.test(k)), '고치지 않은 안내 노트는 올리지 않음');
    await B.evaluate(() => { fluorite.open('그림 노트.md'); fluorite.runCommand('view:read'); }); await B.waitForTimeout(400);
    assert.ok(await B.evaluate(() => { const i = document.querySelector('#preview img'); return !!i && i.naturalWidth > 0; }), 'B 에서 받은 그림이 보임');
    // 토큰이 틀리면 알림
    await B.evaluate(() => localStorage.setItem('fluorite.syncToken', JSON.stringify('wrong')));
    await syncB();
    assert.ok(await B.evaluate(() => [...document.querySelectorAll('.notice')].some((n) => n.textContent.includes('토큰이 맞지 않거나'))), '틀린 토큰 알림');
    ok('기기 간 동기화(가짜 GitHub): 올리기 · 받기 · 같은 줄을 고치면 충돌 사본 · 지운 노트는 휴지통 · 틀린 토큰 알림');
  }

  // 아이패드 홈 화면 앱(상태 표시줄 밑까지 깔림): 위쪽 24px 를 비우고, 창들이 그 아래 화면 안에 / 두 손가락 = 글자 크기
  {
    const ctx6 = await b.newContext({ ...devices['iPad Pro 11 landscape'] });
    await ctx6.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); Object.defineProperty(screen, 'height', { get: () => Math.max(innerWidth, innerHeight) }); Object.defineProperty(screen, 'width', { get: () => Math.min(innerWidth, innerHeight) }); });
    const p6 = await ctx6.newPage(); p6.on('pageerror', (e) => errs.push(e.message));
    await p6.goto(base); await p6.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    assert.strictEqual(await p6.evaluate(() => Math.round(document.querySelector('.tab-bar').getBoundingClientRect().top)), 24, '탭 막대가 상태 표시줄 아래');
    await p6.keyboard.press('Control+Comma'); await p6.waitForTimeout(300);
    const sr = await p6.evaluate(() => { const r = document.querySelector('.settings-modal').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
    assert.ok(sr[0] >= 24 && sr[1] <= sr[2], '설정 창이 화면 안: ' + sr);
    await p6.keyboard.press('Escape');
    const cdp6 = await ctx6.newCDPSession(p6);
    const tp = (d) => [{ x: 600 - d, y: 500, id: 1 }, { x: 600 + d, y: 500, id: 2 }];
    await cdp6.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(50) });
    for (let i = 1; i <= 4; i++) await cdp6.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(50 + i * 5) });
    await cdp6.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p6.waitForTimeout(500);
    const fsz = await p6.evaluate(() => [parseInt(getComputedStyle(document.documentElement).getPropertyValue('--font-size')), visualViewport.scale]);
    assert.ok(fsz[0] > 16 && fsz[1] === 1, '두 손가락 벌리기 → 글자만 커짐 (페이지 확대 아님): ' + fsz);
    ok('아이패드 홈 화면 앱: 상태 표시줄 자리 비움 · 설정 창이 화면 안 · 두 손가락으로 글자 크기');
    await ctx6.close();
  }

  // 브라우저에서 연 폴더 보관함: 폴더 이름을 바꿔도 그림·PDF 가 지워지지 않고 함께 옮겨진다 (OPFS 로 흉내)
  const p4 = await (await b.newContext()).newPage();
  p4.on('pageerror', (e) => errs.push(e.message));
  p4.on('dialog', (d) => d.accept());
  await p4.goto(base); await p4.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  await p4.evaluate(async (png) => {
    const root = await navigator.storage.getDirectory();
    const v = await root.getDirectoryHandle('vault-test', { create: true });
    const put = async (dir, name, data) => { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(data); await w.close(); };
    const sub = await v.getDirectoryHandle('옛폴더', { create: true });
    await put(sub, '안.md', '![](그림.png)');
    await put(sub, '그림.png', Uint8Array.from(atob(png), (c) => c.charCodeAt(0)));
    await put(sub, '자료.pdf', '%PDF-1.4');
    await put(v, '밖.md', '![](옛폴더/그림.png)');
    window.showDirectoryPicker = async () => v;
  }, PNG);
  await p4.evaluate(() => fluorite.runCommand('vault:open-folder')); await p4.waitForTimeout(800);
  await p4.click('[data-folder="옛폴더"]', { button: 'right' }); await p4.waitForTimeout(150);
  await p4.click('text=폴더 이름 바꾸기'); await p4.waitForTimeout(150);
  await p4.keyboard.press('Control+a'); await p4.keyboard.type('새폴더'); await p4.keyboard.press('Enter'); await p4.waitForTimeout(1200);
  const disk = await p4.evaluate(async () => {
    const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('vault-test');
    const out = []; const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') await walk(h, pre + n + '/'); else out.push(pre + n); } };
    await walk(v, ''); return out.sort();
  });
  assert.deepStrictEqual(disk, ['밖.md', '새폴더/그림.png', '새폴더/안.md', '새폴더/자료.pdf'], '그림·PDF 도 새 폴더로');
  assert.deepStrictEqual(await p4.evaluate(() => [fluorite.files().get('새폴더/안.md').content, fluorite.files().get('밖.md').content]), ['![](그림.png)', '![](새폴더/그림.png)'], '상대 링크는 그대로, 바깥 링크는 새 폴더로');
  ok('브라우저 폴더 보관함: 폴더 이름을 바꿔도 첨부(그림·PDF)가 함께 옮겨지고 링크가 맞음');
  // 빈 폴더: 폴더 안의 마지막 노트를 지워도 파일 목록에 폴더가 남는다 (디스크의 폴더처럼), 처음부터 빈 폴더도 보임
  {
    const tree = () => p4.evaluate(() => [...document.querySelectorAll('#tree .tree-item.is-folder')].map((x) => x.dataset.folder).sort());
    await p4.evaluate(async () => {
      const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('vault-test');
      const one = await v.getDirectoryHandle('하나뿐', { create: true });
      const fh = await one.getFileHandle('유일한 노트.md', { create: true }); const w = await fh.createWritable(); await w.write('# 하나'); await w.close();
      const e = await v.getDirectoryHandle('처음부터 빈 폴더', { create: true }); await e.getDirectoryHandle('안쪽', { create: true });
    });
    await p4.evaluate(() => fluorite.runCommand('vault:open-folder')); await p4.waitForTimeout(800);
    assert.ok((await tree()).includes('처음부터 빈 폴더') && (await tree()).includes('처음부터 빈 폴더/안쪽'), '빈 폴더(와 그 안의 빈 폴더)가 보임: ' + await tree());
    await p4.evaluate(() => fluorite.deletePath('하나뿐/유일한 노트.md', { quiet: true })); await p4.evaluate(() => fluorite.open('밖.md')); await p4.waitForTimeout(400);
    assert.ok((await tree()).includes('하나뿐'), '마지막 노트를 지워도 폴더가 남음: ' + await tree());
    const onDisk = await p4.evaluate(async () => { const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('vault-test'); try { await v.getDirectoryHandle('하나뿐'); return true; } catch (e) { return false; } });
    assert.ok(onDisk, '디스크의 폴더도 그대로');
    // 빈 폴더 이름 바꾸기 → 디스크에서도, 빈 폴더 지우기 → 목록과 디스크에서 사라짐
    await p4.click('[data-folder="하나뿐"]', { button: 'right' }); await p4.click('text=폴더 이름 바꾸기'); await p4.waitForTimeout(150);
    await p4.keyboard.press('Control+a'); await p4.keyboard.type('이름 바꾼 빈 폴더'); await p4.keyboard.press('Enter'); await p4.waitForTimeout(800);
    assert.ok((await tree()).includes('이름 바꾼 빈 폴더') && !(await tree()).includes('하나뿐'), '빈 폴더 이름 바꾸기: ' + await tree());
    await p4.click('[data-folder="이름 바꾼 빈 폴더"]', { button: 'right' }); await p4.click('text=폴더 삭제'); await p4.waitForTimeout(200);
    await p4.keyboard.press('Enter'); await p4.waitForTimeout(800);
    assert.ok(!(await tree()).includes('이름 바꾼 빈 폴더'), '빈 폴더 지우기: ' + await tree());
    // 브라우저 보관함(폴더가 따로 없는 곳)도: 마지막 노트를 지워도 폴더가 남고, 새로고침해도 남음
    const p7 = await (await b.newContext()).newPage(); p7.on('pageerror', (e) => errs.push(e.message));
    await p7.goto(base); await p7.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    await p7.evaluate(async () => { await fluorite.createFile('과제/보고서.md', '# 보고서'); fluorite.open('과제/보고서.md'); await fluorite.deletePath('과제/보고서.md', { quiet: true }); });
    await p7.waitForTimeout(1200);
    await p7.reload(); await p7.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); await p7.waitForTimeout(300);
    assert.ok(await p7.evaluate(() => !!document.querySelector('#tree .tree-item.is-folder[data-folder="과제"]')), '브라우저 보관함에서도 빈 폴더가 남음 (새로고침 뒤)');
    await p7.close();
    ok('빈 폴더: 마지막 노트를 지워도 폴더가 목록에 남음(디스크 폴더도 그대로), 처음부터 빈 폴더 보임, 빈 폴더 이름 바꾸기 · 지우기, 브라우저 보관함은 새로고침 뒤에도');
  }

  // 파일 · 폴더 작업 (브라우저 폴더 보관함): 비슷한 이름 폴더 · / 로 하위 폴더 · 접힌 채 · 그림이 든 폴더 지우기 · 다른 파일이 든 폴더는 남김
  {
    const p8 = await (await b.newContext()).newPage(); p8.on('pageerror', (e) => errs.push(e.message)); p8.on('dialog', (d) => d.accept());
    await p8.goto(base); await p8.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    await p8.evaluate(async (png) => {
      const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('files-test', { create: true });
      const put = async (rel, data) => { const parts = rel.split('/'); const name = parts.pop(); let d = v; for (const x of parts) d = await d.getDirectoryHandle(x, { create: true }); const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(data); await w.close(); };
      const img = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      await put('과목/a.md', '[[과목2/b]] ![](그림.png)'); await put('과목/그림.png', img); await put('과목2/b.md', 'b');
      await put('섞임/n.md', 'n'); await put('섞임/그림.png', img); await put('섞임/보고서.hwp', 'HWP');
      await put('묶음/안/A.md', '[[묶음/안/B]]'); await put('묶음/안/B.md', '[[묶음/안/A]]'); await put('밖.md', '[[묶음/안/없는 노트]] [[묶음/안/A]]');
      window.showDirectoryPicker = async () => v;
      window.__read = async (rel) => { const parts = rel.split('/'); const name = parts.pop(); let d = v; for (const x of parts) d = await d.getDirectoryHandle(x); return (await (await d.getFileHandle(name)).getFile()).text(); };
      window.__disk = async () => { const out = []; const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') { out.push(pre + n + '/'); await walk(h, pre + n + '/'); } else out.push(pre + n); } }; await walk(v, ''); return out.sort(); };
    }, PNG);
    await p8.evaluate(() => fluorite.runCommand('vault:open-folder')); await p8.waitForTimeout(800);
    const ask = async (t) => { await p8.waitForTimeout(150); await p8.keyboard.press('Control+a'); await p8.keyboard.type(t); await p8.keyboard.press('Enter'); await p8.waitForTimeout(800); };
    const menu = async (sel, item) => { await p8.click(sel, { button: 'right' }); await p8.waitForTimeout(100); await p8.click('.menu-item:has-text("' + item + '")'); };
    await p8.click('.tree-item[data-folder="과목"]'); await p8.waitForTimeout(100);                 // 접기
    await menu('.tree-item[data-folder="과목"]', '폴더 이름 바꾸기'); await ask('학기/과목');
    let d = await p8.evaluate(() => window.__disk());
    assert.ok(d.includes('학기/과목/a.md') && d.includes('학기/과목/그림.png') && d.includes('과목2/b.md') && !d.includes('과목/'), '/ 로 하위 폴더, 그림 함께, 과목2 는 그대로: ' + d);
    assert.strictEqual(await p8.evaluate(() => fluorite.files().get('학기/과목/a.md').content), '[[과목2/b]] ![](그림.png)', '비슷한 이름 폴더의 링크는 그대로');
    assert.ok(await p8.evaluate(() => !document.querySelector('.tree-item[data-folder="학기/과목"]').classList.contains('is-open')), '접힌 채');
    await menu('.tree-item[data-folder="학기/과목"]', '폴더 삭제'); await p8.waitForTimeout(200); await p8.keyboard.press('Enter'); await p8.waitForTimeout(900);
    d = await p8.evaluate(() => window.__disk());
    assert.ok(!d.some((x) => x.startsWith('학기/과목')) && d.includes('학기/'), '그림이 든 폴더는 통째로 지움, 위 폴더는 남음: ' + d);
    await menu('.tree-item[data-folder="섞임"]', '폴더 삭제'); await p8.waitForTimeout(200); await p8.keyboard.press('Enter'); await p8.waitForTimeout(900);
    d = await p8.evaluate(() => window.__disk());
    assert.deepStrictEqual(d.filter((x) => x.startsWith('섞임')), ['섞임/', '섞임/보고서.hwp'], '다른 파일이 있으면 노트 · 그림만 지우고 폴더는 남김');
    assert.ok(await p8.evaluate(() => !!document.querySelector('.tree-item[data-folder="섞임"]') && !!document.querySelector('.tree-item[data-folder="학기"]')), '남은 폴더는 목록에도');
    // 빈 폴더(빈 하위 폴더 포함)에 색을 칠하고 이름 바꾸기 – 디스크에서 사라지지 않고 색도 따라간다
    await p8.click('[data-cmd="folder:new"]'); await ask('빈곳/안쪽');
    await menu('.tree-item[data-folder="빈곳"]', '색 · 아이콘'); await p8.waitForTimeout(150); await p8.click('.ts-pop [data-c="green"]'); await p8.keyboard.press('Escape'); await p8.mouse.click(3, 3); await p8.waitForTimeout(150);
    await menu('.tree-item[data-folder="빈곳"]', '폴더 이름 바꾸기'); await ask('빈곳2');
    d = await p8.evaluate(() => window.__disk());
    assert.ok(d.includes('빈곳2/') && d.includes('빈곳2/안쪽/') && !d.includes('빈곳/'), '빈 폴더 이름 바꾸기: ' + d);
    assert.strictEqual(await p8.evaluate(() => (document.querySelector('.tree-item[data-folder="빈곳2"]') || {}).dataset.tc), 'green', '빈 폴더 색도 따라감');
    // 서로 가리키는 노트가 든 폴더를 다른 폴더로 끌기 – 안의 링크 고침이 디스크에도 쓰이고, 비게 된 위 폴더는 남고, 없는 노트 링크는 그대로
    await p8.locator('.tree-item[data-folder="묶음/안"]').dragTo(p8.locator('.tree-item[data-folder="과목2"]')); await p8.waitForTimeout(900);
    const rd = (r) => p8.evaluate(async (r) => { await fluorite.flushAll(); return window.__read(r); }, r);
    assert.strictEqual(await rd('과목2/안/A.md'), '[[과목2/안/B]]', '안의 노트끼리 링크 (디스크)');
    assert.strictEqual(await rd('과목2/안/B.md'), '[[과목2/안/A]]', '안의 노트끼리 링크 (디스크)');
    assert.strictEqual(await rd('밖.md'), '[[묶음/안/없는 노트]] [[과목2/안/A]]', '없는 노트 링크는 그대로, 있는 노트 링크는 새 경로');
    d = await p8.evaluate(() => window.__disk());
    assert.ok(d.includes('묶음/') && await p8.evaluate(() => !!document.querySelector('.tree-item[data-folder="묶음"]')), '비게 된 위 폴더는 디스크에도 목록에도: ' + d);
    await p8.close();
    ok('파일 · 폴더(폴더 보관함): / 로 하위 폴더 · 비슷한 이름 폴더 그대로 · 접힌 채 · 그림이 든 폴더 지우기 · 다른 파일이 든 폴더는 남김 · 빈 폴더 이름 바꾸기(색 그대로) · 서로 가리키는 노트가 든 폴더 끌기(링크 디스크에 · 빈 위 폴더 남음)');
  }
  // 파일 · 폴더 작업 (브라우저 보관함): 이름 바꾸기 · 빈 폴더 · 끌기 · 지우기 · 되살리기 · 새로고침
  {
    const p9 = await (await b.newContext()).newPage(); p9.on('pageerror', (e) => errs.push(e.message)); p9.on('dialog', (d) => d.accept());
    await p9.goto(base); await p9.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    const ask = async (t) => { await p9.waitForTimeout(150); await p9.keyboard.press('Control+a'); await p9.keyboard.type(t); await p9.keyboard.press('Enter'); await p9.waitForTimeout(700); };
    const menu = async (sel, item) => { await p9.click(sel, { button: 'right' }); await p9.waitForTimeout(100); await p9.click('.menu-item:has-text("' + item + '")'); };
    const tree = async () => { for (let k = 0; k < 30; k++) { const n = await p9.$('#tree .tree-item.is-folder:not(.is-open)'); if (!n) break; await n.click(); await p9.waitForTimeout(40); } return p9.evaluate(() => [...document.querySelectorAll('#tree .tree-item.is-folder')].map((x) => x.dataset.folder).sort()); };
    const mine = () => p9.evaluate(() => [...fluorite.files().keys()].filter((k) => !/^(Fluorite|광물)/.test(k)).sort());
    await p9.evaluate(async () => { await fluorite.createFile('과목/수학.md', '# 수학'); await fluorite.createFile('과목/하위/깊은.md', '[[수학]]'); await fluorite.createFile('과목2/b.md', 'b'); fluorite.open('과목/수학.md'); });
    await p9.waitForTimeout(300);
    await menu('.tree-item[data-folder="과목"]', '폴더 이름 바꾸기'); await ask('과목들');
    assert.deepStrictEqual(await mine(), ['과목2/b.md', '과목들/수학.md', '과목들/하위/깊은.md']);
    await p9.evaluate(() => fluorite.deletePath('과목2/b.md', { quiet: true }));
    await menu('.tree-item[data-folder="과목2"]', '폴더 이름 바꾸기'); await ask('빈/안');
    assert.ok((await tree()).includes('빈/안') && !(await tree()).includes('과목2'), '빈 폴더 이름 바꾸기');
    await p9.locator('.tree-item[data-folder="과목들"]').dragTo(p9.locator('.tree-item[data-folder="빈/안"]')); await p9.waitForTimeout(600);
    assert.deepStrictEqual(await mine(), ['빈/안/과목들/수학.md', '빈/안/과목들/하위/깊은.md'], '빈 폴더 안으로 끌기');
    await menu('.tree-item[data-folder="빈"]', '폴더 삭제'); await p9.waitForTimeout(200); await p9.keyboard.press('Enter'); await p9.waitForTimeout(900);
    assert.ok(!(await mine()).length && !(await tree()).some((x) => x.startsWith('빈')), '폴더 지우기');
    await p9.evaluate(async () => { const l = await fluorite.trash.list(); await fluorite.trash.restore(l.find((x) => x.path.endsWith('깊은.md'))); });
    await p9.evaluate(() => fluorite.deletePath('빈/안/과목들/하위/깊은.md', { quiet: true })); await p9.waitForTimeout(1500);
    await p9.reload(); await p9.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); await p9.waitForTimeout(300);
    assert.ok((await tree()).includes('빈/안/과목들/하위'), '되살렸다 다시 지운 노트의 폴더가 새로고침 뒤에도');
    await p9.close();
    ok('파일 · 폴더(브라우저 보관함): 폴더 이름 바꾸기 · 빈 폴더 이름 바꾸기 · 끌기 · 지우기 · 되살리기 · 새로고침 뒤 빈 폴더');
  }

  // 노트 · 폴더가 많은 보관함: 폴더 이름 바꾸기 · 옮기기 · 지우기가 노트마다 화면 전체를 다시 그리지 않고, 휴지통에서 폴더째 되살린다
  {
    const pm = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); pm.on('pageerror', (e) => errs.push(e.message));
    await pm.goto(base); await pm.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    const N = 1500, F = 15;          // 폴더 15개 × 노트 100개
    await pm.evaluate(async ([N, F]) => {
      for (let i = 0; i < N; i++) await fluorite.createFile('많은/묶음 ' + (i % F) + '/노트 ' + i + '.md', '# 노트 ' + i + '\n\n[[노트 ' + ((i + 1) % N) + ']] 와 [[많은/묶음 3/노트 3]]\n', { batch: true });
      await fluorite.createFile('많은/목차.md', '[묶음 3](묶음%203/노트%203.md) · [[많은/묶음 3/노트 3]]');
    }, [N, F]);
    await pm.waitForTimeout(500);
    const menuOn = async (folder, label) => {
      await pm.evaluate((f) => document.querySelector('.tree-item.is-folder[data-folder="' + CSS.escape(f) + '"]').scrollIntoView({ block: 'center' }), folder);
      await pm.click('.tree-item.is-folder[data-folder="' + folder + '"]', { button: 'right' }); await pm.waitForTimeout(150);
      await pm.click('#menu .menu-item:has-text("' + label + '")'); await pm.waitForTimeout(150);
    };
    const count = (pre) => pm.evaluate((pre) => [...fluorite.files().keys()].filter((k) => k.startsWith(pre)).length, pre);
    await menuOn('많은/묶음 3', '이름 바꾸기');
    await pm.keyboard.press('Control+a'); await pm.keyboard.type('셋째 묶음');
    let t0 = Date.now(); await pm.keyboard.press('Enter');
    await pm.waitForFunction(() => ![...fluorite.files().keys()].some((k) => k.startsWith('많은/묶음 3/')), null, { timeout: 60000 });
    const renameMs = Date.now() - t0;
    assert.strictEqual(await count('많은/셋째 묶음/'), 100, '폴더 이름 바꾸기: 노트 100개');
    assert.strictEqual(await pm.evaluate(() => fluorite.files().get('많은/목차.md').content), '[묶음 3](셋째%20묶음/노트%203.md) · [[많은/셋째 묶음/노트 3]]', '경로 링크 · [글](…) 링크를 새 이름으로');
    assert.ok((await pm.evaluate(() => fluorite.files().get('많은/묶음 7/노트 7.md').content)).includes('[[많은/셋째 묶음/노트 3]]'), '다른 폴더 노트의 경로 링크도');
    await menuOn('많은/묶음 9', '삭제');
    // 지우는 동안 파일 목록을 몇 번 다시 만드는지 (예전에는 노트마다 – 100번)
    await pm.evaluate(() => { window.__treeRebuilds = 0; window.__treeObs = new MutationObserver((ms) => { if (ms.some((m) => m.target.id === 'tree' && m.addedNodes.length)) window.__treeRebuilds++; }); window.__treeObs.observe(document.querySelector('#tree'), { childList: true }); });
    t0 = Date.now(); await pm.click('#modal-list .suggestion >> nth=0');
    await pm.waitForFunction(() => ![...fluorite.files().keys()].some((k) => k.startsWith('많은/묶음 9/')), null, { timeout: 60000 });
    const delMs = Date.now() - t0;
    await pm.waitForTimeout(300);
    const rebuilds = await pm.evaluate(() => { window.__treeObs.disconnect(); return window.__treeRebuilds; });
    assert.ok(rebuilds <= 3, '폴더를 지우는 동안 파일 목록을 다시 만든 횟수 ' + rebuilds);
    await pm.waitForTimeout(400);
    await pm.evaluate(() => fluorite.runCommand('file:trash')); await pm.waitForTimeout(400);
    assert.ok((await pm.textContent('#modal-list .suggestion')).includes('“많은/묶음 9” 폴더 – 노트 100개 모두 되살리기'), '휴지통: 폴더째 지운 노트는 한 줄로');
    t0 = Date.now(); await pm.click('#modal-list .suggestion:has-text("모두 되살리기")');
    await pm.waitForFunction(() => [...fluorite.files().keys()].filter((k) => k.startsWith('많은/묶음 9/')).length === 100, null, { timeout: 60000 });
    const restoreMs = Date.now() - t0;
    // 예전에는 노트 하나 지울 때마다 화면 전체(목록 1500줄)를 다시 그려 수십 초씩 걸렸다 – 넉넉하게 잡는다
    assert.ok(renameMs < 15000 && delMs < 15000 && restoreMs < 15000, '폴더 작업 시간 ' + JSON.stringify({ renameMs, delMs, restoreMs }));
    await pm.close();
    ok('많은 노트(' + N + '개): 폴더 이름 바꾸기 ' + renameMs + 'ms · 지우기 ' + delMs + 'ms(목록 다시 만들기 ' + rebuilds + '번) · 휴지통에서 폴더째 되살리기 ' + restoreMs + 'ms, 경로 링크 · [글](…) 링크 고침');
  }
  // 탭 두 개: 한쪽에서 고친 노트 · 그림 · 이름이 다른 쪽에 나타나고, 함께 고친 글은 합치거나 두 판을 남긴다
  {
    const two = await b.newContext({ viewport: { width: 1200, height: 800 } });
    const tab = async () => { const q = await two.newPage(); q.on('pageerror', (e) => errs.push(e.message)); q.on('dialog', (d) => d.accept()); await q.goto(base); await q.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); return q; };
    const A = await tab(), B = await tab();
    const until = (q, fn, arg, what) => q.waitForFunction(fn, arg, { timeout: 6000 }).catch(() => { throw new Error('탭 두 개: ' + what); });
    const text = (q, k) => q.evaluate((k) => (fluorite.files().get(k) || {}).content, k);
    const edit = (q, k, from, to) => q.evaluate(([k, from, to]) => { fluorite.open(k); fluorite.runCommand('view:edit'); const v = fluorite.editor.view, i = v.state.doc.toString().indexOf(from); v.dispatch({ changes: { from: i, to: i + from.length, insert: to } }); }, [k, from, to]);
    const disk = (q) => q.evaluate(() => new Promise((res) => { const r = indexedDB.open('fluorite'); r.onsuccess = () => { const os = r.result.transaction('notes').objectStore('notes'), k = os.getAllKeys(), v = os.getAll(); os.transaction.oncomplete = () => res(Object.fromEntries(k.result.map((x, i) => [x, v.result[i].c]).filter(([x]) => /함께|새 이름|할인/.test(x)))); }; }));
    await A.evaluate(async () => { await fluorite.createFile('함께.md', '하나\n둘\n셋\n넷\n다섯\n'); });
    await until(B, () => fluorite.files().has('함께.md'), null, '다른 탭에서 만든 노트');
    // 다른 줄 – 합친다 · 같은 줄 – 두 판
    await Promise.all([edit(A, '함께.md', '하나', '하나 (왼쪽 탭)'), edit(B, '함께.md', '다섯', '다섯 (오른쪽 탭)')]);
    const both = '하나 (왼쪽 탭)\n둘\n셋\n넷\n다섯 (오른쪽 탭)\n';
    for (const q of [A, B]) await until(q, (t) => fluorite.files().get('함께.md').content === t && fluorite.editor.getText() === t, both, '다른 줄을 함께 고침 – ' + await text(q, '함께.md'));
    await Promise.all([edit(A, '함께.md', '셋', '셋 – 왼쪽'), edit(B, '함께.md', '셋', '셋 – 오른쪽')]);
    await A.waitForTimeout(2500);
    const d = await disk(A), all = Object.values(d).join('|');
    assert.ok(Object.keys(d).length === 2 && /셋 – 왼쪽/.test(all) && /셋 – 오른쪽/.test(all), '같은 줄을 함께 고치면 두 판: ' + JSON.stringify(d));
    for (const q of [A, B]) assert.deepStrictEqual(await q.evaluate((ks) => ks.map((k) => (fluorite.files().get(k) || {}).content), Object.keys(d)), Object.values(d), '두 탭이 같은 것을 보인다');
    // 한쪽에서 이름을 바꾸는 동안 다른 쪽에서 쓴 글이 남는다
    await A.evaluate((ks) => Promise.all(ks.filter((k) => k !== '함께.md').map((k) => fluorite.deletePath(k, { quiet: true }))), Object.keys(d)); await B.waitForTimeout(600);
    await Promise.all([A.evaluate(() => fluorite.rename('함께.md', '새 이름.md')), edit(B, '함께.md', '둘', '둘 (이름을 바꾸는 사이에)')]); await A.waitForTimeout(1500);
    const e = await disk(A);
    assert.ok(Object.values(e).some((t) => /둘 \(이름을 바꾸는 사이에\)/.test(t)) && '새 이름.md' in e, '이름을 바꾸는 사이에 쓴 글: ' + JSON.stringify(e));
    // 거의 같은 때 서로 다른 노트를 저장해도 서로의 글을 본다 (나중에 저장한 탭이 표시를 덮어, 먼저 저장한 탭의 글을 끝내 보지 못했다)
    await A.evaluate(async () => { await fluorite.createFile('왼쪽.md', '가\n'); await fluorite.createFile('오른쪽.md', '나\n'); }); await until(B, () => fluorite.files().has('오른쪽.md'), null, '새 노트 둘');
    await Promise.all([edit(A, '왼쪽.md', '가', '가 – 왼쪽 탭'), edit(B, '오른쪽.md', '나', '나 – 오른쪽 탭')]);
    await Promise.all([A, B].map((q) => until(q, () => /왼쪽 탭/.test(fluorite.files().get('왼쪽.md').content) && /오른쪽 탭/.test(fluorite.files().get('오른쪽.md').content), null, '같은 때 저장한 다른 노트')));
    // 같은 이름의 그림을 바꾸면 다른 탭에도 새 그림이
    const png = (q, w) => q.evaluate(async (w) => { const c = document.createElement('canvas'); c.width = w; c.height = 2; const blob = await new Promise((r) => c.toBlob(r)); await fluorite.vault().writeBinary('첨부/50% 할인.png', new Uint8Array(await blob.arrayBuffer())); await fluorite.rescan(); }, w);
    await png(A, 3); await A.evaluate(async () => { await fluorite.createFile('할인.md', '![[50% 할인.png]] ![](첨부/50%25%20할인.png)'); });
    await until(B, () => fluorite.files().has('할인.md'), null, '그림 노트');
    await B.evaluate(() => { fluorite.open('할인.md'); fluorite.runCommand('view:read'); });
    await until(B, () => { const i = [...document.querySelectorAll('#preview img')]; return i.length === 2 && i.every((x) => x.naturalWidth === 3); }, null, '이름에 % 가 든 그림');
    await B.waitForTimeout(1100); await png(A, 7);
    await until(B, () => { const i = [...document.querySelectorAll('#preview img')]; return i.length === 2 && i.every((x) => x.naturalWidth === 7); }, null, '다른 탭에서 바꾼 그림');
    // 설정도 함께 쓴다: 한쪽에서 바꾼 것이 다른 쪽에 나타나고, 다른 쪽이 제 것(사이드바 …)을 저장하거나 닫혀도 옛 값으로 덮지 않는다
    const stored = (q) => q.evaluate(() => JSON.parse(localStorage.getItem('fluorite.settings'))), theme = (q) => q.evaluate(() => document.documentElement.dataset.theme);
    const was = await theme(A), leftB = await B.evaluate(() => document.querySelector('#app').classList.contains('no-left'));
    await A.evaluate(() => { fluorite.runCommand('app:toggle-theme'); fluorite.runCommand('app:font-up'); fluorite.runCommand('app:toggle-left-sidebar'); });
    await until(B, (t) => document.documentElement.dataset.theme !== t && getComputedStyle(document.documentElement).getPropertyValue('--font-size').trim() === '17px', was, '다른 탭에서 바꾼 테마 · 글자 크기');
    assert.strictEqual(await B.evaluate(() => document.querySelector('#app').classList.contains('no-left')), leftB, '사이드바는 탭마다');
    await B.evaluate(() => { const s = JSON.parse(localStorage.getItem('fluorite.settings')); s.latexSnippets = [{ trigger: 'zz', replacement: 'Z', options: 't' }]; localStorage.setItem('fluorite.settings', JSON.stringify(s)); });      // 이 탭은 모르는 새 항목
    await B.evaluate(() => fluorite.runCommand('app:toggle-right-sidebar')); await B.close();
    const left2 = await stored(A); assert.ok(left2.theme !== was && left2.fontSize === 17 && left2.latexSnippets[0].trigger === 'zz', '다른 탭의 설정을 덮지 않음: ' + JSON.stringify([left2.theme, left2.fontSize, left2.latexSnippets]));
    await two.close();
    ok('탭 두 개: 만든 노트 · 바꾼 그림이 다른 탭에 나타남, 함께 고친 글은 합치거나 두 판을 남김, 같은 때 저장해도 서로의 글을 봄, 이름을 바꾸는 사이에 쓴 글도 남음, 이름에 % 가 든 그림, 설정도 서로 덮지 않음');
  }
  // 저장이 끝나기 전에 창이 닫혀도 쓴 글이 남는다 – 브라우저는 IndexedDB 에 쓰기가 끝나기를 기다려 주지 않는다
  {
    const cut = await b.newContext({ viewport: { width: 1200, height: 800 } }), q = await cut.newPage(), asked = [];
    q.on('pageerror', (e) => errs.push(e.message)); q.on('dialog', (d) => { asked.push(d.type()); d.accept(); });
    const up = async () => { await q.goto(base); await q.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); };
    const text = (k) => q.evaluate((k) => (fluorite.files().get(k) || {}).content, k);
    const left = () => q.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fluorite.unsaved:')));
    const write = (k, from, to) => q.evaluate(([k, from, to]) => { fluorite.open(k); fluorite.runCommand('view:edit'); const v = fluorite.editor.view, i = v.state.doc.toString().indexOf(from); v.dispatch({ changes: { from: i, to: i + from.length, insert: to } }); }, [k, from, to]);
    // 이 창에서는 이제부터 저장이 끝나지 않는다
    const stall = () => q.evaluate(() => { const real = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (names, mode, ...r) { if (mode !== 'readwrite') return real.call(this, names, mode, ...r); return { objectStore: () => new Proxy({}, { get: () => () => ({}) }), abort() {} }; }; });
    await up();
    await q.evaluate(async () => { for (const [k, t] of [['앞.md', '하나\n둘\n셋\n'], ['뒤.md', '처음\n'], ['옮길 글.md', '그대로\n'], ['비밀.md', '숨길 글\n']]) await fluorite.createFile(k, t); await fluorite.flushAll(); });
    await stall();
    await write('앞.md', '하나', '하나 (방금 쓴 글)'); await write('뒤.md', '처음', '처음 (이어서 쓴 글)');
    await write('옮길 글.md', '그대로', '그대로 (쓰고 나서 옮김)'); await q.evaluate(() => { fluorite.rename('옮길 글.md', '옮긴 글.md'); fluorite.createFile('새로 만든.md', '새 노트의 글\n'); });
    await q.waitForTimeout(50); await up();
    await q.waitForFunction(() => fluorite.files().has('옮긴 글.md') && !fluorite.files().has('옮길 글.md') && !fluorite.unsaved().length, null, { timeout: 5000 }).catch(() => {});
    const want = { '앞.md': '하나 (방금 쓴 글)\n둘\n셋\n', '뒤.md': '처음 (이어서 쓴 글)\n', '옮긴 글.md': '그대로 (쓰고 나서 옮김)\n', '새로 만든.md': '새 노트의 글\n', '비밀.md': '숨길 글\n' };
    const saved = () => q.evaluate(() => fluorite.flushAll().then(() => new Promise((res) => { const r = indexedDB.open('fluorite'); r.onsuccess = () => { const os = r.result.transaction('notes').objectStore('notes'), k = os.getAllKeys(), v = os.getAll(); os.transaction.oncomplete = () => res(Object.fromEntries(k.result.map((x, i) => [x, v.result[i].c]).filter(([x]) => x !== 'Fluorite 시작하기.md' && !x.startsWith('.')))); }; })));
    const got = await saved();
    for (const [k, t] of Object.entries(want)) assert.strictEqual(got[k], t, '저장이 끝나기 전에 닫은 창의 글 – ' + k + ': ' + JSON.stringify(got));
    assert.ok(!('옮길 글.md' in got) && !(await left()).length, '남은 것 없음: ' + JSON.stringify([Object.keys(got), await left()]));
    assert.ok(!asked.length, '이어서 저장할 수 있으면 나가도 되는지 묻지 않는다: ' + asked);
    // 닫혀 있는 사이에 다른 탭이 그 노트를 고쳤다 – 다른 줄이면 합치고, 같은 줄이면 두 판
    const outside = async (k, t) => { await q.goto(base + 'sw.js'); await q.evaluate(([k, t]) => new Promise((res) => { const r = indexedDB.open('fluorite'); r.onsuccess = () => { const tx = r.result.transaction('notes', 'readwrite'); tx.objectStore('notes').put({ c: t, t: Date.now() }, k); tx.oncomplete = () => { r.result.close(); res(); }; }; }), [k, t]); };
    await stall(); await write('앞.md', '셋', '셋 (닫기 직전)'); await outside('앞.md', '하나 (다른 탭)\n둘\n셋\n'); await up();
    await q.waitForFunction(() => /다른 탭/.test(fluorite.files().get('앞.md').content), null, { timeout: 5000 }).catch(() => {});
    assert.strictEqual((await saved())['앞.md'], '하나 (다른 탭)\n둘\n셋 (닫기 직전)\n', '닫혀 있는 사이에 바뀐 글과 합침');
    await stall(); await write('뒤.md', '처음 (이어서 쓴 글)', '이 창의 글'); await outside('뒤.md', '다른 탭의 글\n'); await up(); await q.waitForTimeout(600);
    const two = Object.entries(await saved()).filter(([k]) => k.startsWith('뒤')).map(([, t]) => t).sort();
    assert.deepStrictEqual(two, ['다른 탭의 글\n', '이 창의 글\n'], '같은 줄을 고쳤으면 두 판: ' + JSON.stringify(two));
    // 잠금 노트는 암호문만 적어 둔다
    await q.evaluate(() => { fluorite.open('비밀.md'); fluorite.runCommand('note:lock'); }); await q.waitForSelector('.lock-dialog');
    await q.fill('.lock-dialog [name=p1]', 'pass1234'); await q.fill('.lock-dialog [name=p2]', 'pass1234'); await q.click('.lock-dialog .mod-cta');
    await q.waitForFunction(() => /fluorite-lock/.test(fluorite.files().get('비밀.md').content), null, { timeout: 15000 }); await q.evaluate(() => fluorite.flushAll());
    await stall(); await write('비밀.md', '숨길 글', '숨길 글과 새로 적은 비밀'); await q.waitForTimeout(1500);
    await q.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const note = await q.evaluate(() => JSON.stringify({ ...localStorage }));
    assert.ok((await left()).length === 1 && /fluorite-lock/.test(note) && !/숨길|비밀로 적은|새로 적은/.test(note), '잠금 노트의 글이 그대로 적힘');
    await q.evaluate(() => Object.defineProperty(document, 'hidden', { value: false, configurable: true })); await up(); await q.waitForTimeout(400);
    await q.evaluate(() => fluorite.open('비밀.md')); await q.fill('.lock-input', 'pass1234'); await q.keyboard.press('Enter');
    await q.waitForFunction(() => fluorite.editor.getText().includes('새로 적은 비밀'), null, { timeout: 15000 });
    ok('저장이 끝나기 전에 닫힌 창: 쓴 글 · 새 노트 · 바꾼 이름이 남음, 그사이 다른 탭이 고쳤으면 합치거나 두 판, 잠금 노트는 암호문만');

    // 살아 있는 탭이 적어 둔 것은 그 탭이 저장한다 – 새로고침한 다른 탭이 가져가면 두 탭이 저마다 합쳐 같은 줄이 두 번 들어갔다
    const w = await cut.newPage(); w.on('pageerror', (e) => errs.push(e.message)); w.on('dialog', (d) => d.accept());
    const upW = async () => { await w.goto(base); await w.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); };
    const textW = (k) => w.evaluate((k) => (fluorite.files().get(k) || {}).content, k);
    await up(); await q.evaluate(async () => { await fluorite.createFile('두 탭.md', '파\n하\n'); await fluorite.flushAll(); });
    // 이 탭은 저장에 실패한다 / 다시 된다
    const fail = (on, pg = q) => pg.evaluate((on) => { const P = IDBDatabase.prototype, real = window.realTx = window.realTx || P.transaction; P.transaction = on ? function (names, mode, ...r) { if (mode === 'readwrite') throw new Error('지금은 쓸 수 없음'); return real.call(this, names, mode, ...r); } : real; }, on);
    await upW(); await fail(true); await write('두 탭.md', '파\n', '파\n이 탭에서 쓴 줄\n');
    await q.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.strictEqual((await left()).length, 1, '가려진 탭이 쓸 것을 적어 둠');
    await upW(); await w.waitForTimeout(600);
    assert.ok(await textW('두 탭.md') === '파\n하\n' && (await left()).length === 1, '새로고침한 탭은 살아 있는 탭의 기록을 가져가지 않는다: ' + JSON.stringify(await textW('두 탭.md')));
    await w.evaluate(() => { const f = '두 탭.md'; fluorite.open(f); fluorite.runCommand('view:edit'); fluorite.editor.view.dispatch({ changes: { from: 1, insert: ' (다른 탭)' } }); return fluorite.flushAll(); });
    await fail(false); await q.evaluate(() => fluorite.flushAll());
    for (const [f, n] of [[text, '쓰던 탭'], [textW, '다른 탭']]) {
      for (let k = 0; k < 40 && await f('두 탭.md') !== '파 (다른 탭)\n이 탭에서 쓴 줄\n하\n'; k++) await q.waitForTimeout(100);
      assert.strictEqual(await f('두 탭.md'), '파 (다른 탭)\n이 탭에서 쓴 줄\n하\n', n + ': 두 탭의 글이 한 번씩');
    }
    assert.strictEqual((await left()).length, 0, '저장했으면 적어 둔 것을 지운다');
    // 저장하지 못하고 닫히면 남은 탭이 이어받는다 – 그 탭에도 아직 저장하지 못한 글이 있으면 그 글에 더한다
    await fail(true); await write('두 탭.md', '하\n', '하 (닫히기 직전)\n');
    await q.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await w.waitForTimeout(200);
    assert.ok(!/닫히기 직전/.test(await textW('두 탭.md')), '아직 살아 있는 탭의 글');
    await fail(true, w); await w.evaluate(() => fluorite.editor.view.dispatch({ changes: { from: 0, insert: '남은 탭이 쓰던 줄\n' } }));
    await q.close();
    await w.waitForFunction(() => /닫히기 직전/.test(fluorite.files().get('두 탭.md').content), null, { timeout: 8000 }).catch(() => {});
    const both = '남은 탭이 쓰던 줄\n파 (다른 탭)\n이 탭에서 쓴 줄\n하 (닫히기 직전)\n';
    assert.strictEqual(await textW('두 탭.md'), both, '닫힌 탭의 글을 이어받음');
    await fail(false, w); await w.evaluate(() => fluorite.flushAll());
    const inStore = () => w.evaluate(() => new Promise((res) => { const r = indexedDB.open('fluorite'); r.onsuccess = () => { const os = r.result.transaction('notes').objectStore('notes'), k = os.getAllKeys(), v = os.getAll(); os.transaction.oncomplete = () => { r.result.close(); res(Object.fromEntries(k.result.map((x, i) => [x, v.result[i].c]))); }; }; }));
    assert.strictEqual((await inStore())['두 탭.md'], both, '두 탭에서 쓰던 글이 모두 저장됨');
    assert.ok(!(await w.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fluorite.unsaved:')).length)), '이어받았으면 지운다');
    ok('탭 두 개의 저장하지 못한 글: 살아 있는 탭의 것은 그 탭이 저장하고, 닫히면 남은 탭이 제 글에 더해 이어받음');

    // 다른 탭이 방금 고친 것을 아직 모르는 채 지워도 그 글이 휴지통에 남는다
    const behind = (notes, tell) => w.evaluate(([notes, tell]) => new Promise((res) => { const r = indexedDB.open('fluorite'); r.onsuccess = () => { const tx = r.result.transaction('notes', 'readwrite'); for (const [k, t] of notes) tx.objectStore('notes').put({ c: t, t: Date.now() }, k); tx.oncomplete = () => { r.result.close(); if (tell) localStorage.setItem('fluorite.rev', JSON.stringify('다른 탭')); res(); }; }; }), [notes, tell]);
    const bin = () => w.evaluate(async () => (await fluorite.trash.list()).map((r) => r.content));
    await behind([['두 탭.md', both + '모르는 사이에 쓴 줄\n']]);
    await w.evaluate(() => fluorite.deletePath('두 탭.md'));
    assert.ok((await bin()).includes(both + '모르는 사이에 쓴 줄\n') && !('두 탭.md' in await inStore()), '지운 노트의 최신 글이 휴지통에: ' + JSON.stringify(await bin()));
    await w.evaluate(async () => { await fluorite.createFile('지울 폴더/가.md', '처음 글\n'); await fluorite.flushAll(); });
    await behind([['지울 폴더/가.md', '처음 글\n다른 탭이 더한 줄\n'], ['지울 폴더/나.md', '다른 탭이 만든 노트\n']], true);
    await w.click('.tree-item.is-folder[data-folder="지울 폴더"]', { button: 'right' }); await w.click('#menu .menu-item:has-text("삭제")'); await w.waitForSelector('#modal:not([hidden])'); await w.keyboard.press('Enter');
    await w.waitForFunction(() => ![...fluorite.files().keys()].some((k) => k.startsWith('지울 폴더/')), null, { timeout: 5000 });
    const kept = await bin();
    assert.ok(kept.includes('처음 글\n다른 탭이 더한 줄\n') && kept.includes('다른 탭이 만든 노트\n'), '폴더를 지울 때도: ' + JSON.stringify(kept));
    await cut.close();
    ok('다른 탭이 방금 고친 노트 · 폴더를 모르는 채 지워도 최신 글이 휴지통에 남음');
  }
  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close(); server.close();
  fs.rmSync(out, { recursive: true, force: true });
  for (const f of [zipPath, deflated, tmp]) fs.rmSync(f, { recursive: true, force: true });
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); server.close(); process.exit(1); });
