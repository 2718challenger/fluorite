// 기기 간 동기화를 앱에서 – 가짜 GitHub(test/fixtures/github-mock.js) 하나에 웹 앱 여러 대를 맞춰 본다.
// 합치기 · 충돌 · 이름과 폴더 옮기기 · 첨부 · 맞추는 동안 쓰기 · 많이 지우기 · 공개 저장소 · 오류 · 저절로 맞추기 · 탭 두 개 · 보관함 두 개
// 실행: node test/sync-web.test.js
'use strict';
const { chromium, devices } = require('playwright');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');
const { createMock } = require('./fixtures/github-mock.js');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist/web-sync-test');
execFileSync(process.execPath, [path.join(root, 'tools/build-web.js'), 'dist/web-sync-test'], { stdio: 'inherit' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const full = path.join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html');
  if (!full.startsWith(out) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});
const ok = (m) => console.log('  ✓ ' + m);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mNk+M9Qz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC';
const PNG2 = 'iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAEklEQVR4nGP4z8AAQQxwFgQBAG7GBvplKlUbAAAAAElFTkSuQmCC';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [];

  // 저장소 하나 (gh: 가짜 GitHub). gh.hold(경로 정규식) 로 그 요청을 잡아 두었다가 풀 수 있다
  function repo(o) {
    const gh = createMock(Object.assign({ owner: 'me', name: 'notes' }, o));
    gh.holds = [];
    gh.hold = (re) => { const h = { re }; h.seen = new Promise((r) => { h.see = r; }); h.gate = new Promise((r) => { h.open = r; }); gh.holds.push(h); return h; };
    return gh;
  }
  const route = (gh) => async (r) => {
    const req = r.request(), u = new URL(req.url()), head = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
    if (req.method() === 'OPTIONS') { await r.fulfill({ status: 204, headers: head }); return; }
    const h = gh.holds.find((x) => x.re.test(req.method() + ' ' + u.pathname));
    if (h) { gh.holds.splice(gh.holds.indexOf(h), 1); h.see(); await h.gate; }
    let body = null; try { body = req.postDataJSON(); } catch (e) { /* 없음 */ }
    try { await r.fulfill({ status: 200, contentType: 'application/json', headers: head, body: JSON.stringify(await gh.request(req.method(), u.pathname + u.search, body)) }); }
    catch (e) { await r.fulfill({ status: e.status || 500, contentType: 'application/json', headers: Object.assign(head, e.headers), body: JSON.stringify({ message: e.message }) }).catch(() => {}); }
  };
  // 기기 한 대 (set: 앱 설정, state: 처음부터 들어 있는 localStorage)
  async function device(gh, { opts = { viewport: { width: 1200, height: 800 } }, set = {}, state = {}, clock = false } = {}) {
    const ctx = await b.newContext(opts);
    await ctx.route('https://api.github.com/**', route(gh));
    await ctx.addInitScript(({ set: s, state: st }) => {
      if (localStorage.getItem('fluorite.settings')) return;
      localStorage.setItem('fluorite.settings', JSON.stringify(Object.assign({ syncRepo: 'me/notes', syncAuto: false }, s)));
      localStorage.setItem('fluorite.syncToken', '"t"');
      for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v));
    }, { set, state });
    const pg = await tab(ctx, clock);
    pg.ctx = ctx;
    return pg;
  }
  async function tab(ctx, clock) {
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(e.message));
    pg.on('dialog', (d) => { errs.push('뜻밖의 창: ' + d.message()); d.dismiss(); });
    if (clock) await pg.clock.install();
    await pg.goto(base); await pg.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    return pg;
  }
  const sync = (pg, o) => pg.evaluate(async (x) => { const r = await fluorite.sync(x); return r && { up: r.up, down: r.down, moved: r.moved, here: r.removedLocal, there: r.removedRemote, merged: r.merged, conflicts: r.conflicts, failed: r.failed, skipped: r.skipped, off: r.assetsOff }; }, o);
  const text = (pg, p) => pg.evaluate((x) => (fluorite.files().get(x) || {}).content, p);
  const names = (pg) => pg.evaluate(() => [...fluorite.files().keys()].filter((k) => !(k in FL_WELCOME)).sort());
  const put = (pg, p, t) => pg.evaluate(async ([x, c]) => { if (fluorite.files().has(x)) { fluorite.open(x); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: c } }); } else await fluorite.createFile(x, c); }, [p, t]);
  const notices = (pg) => pg.$$eval('.notice:not(.is-leaving)', (l) => l.map((n) => n.textContent));
  const clear = (pg) => pg.evaluate(() => document.querySelectorAll('.notice').forEach((n) => n.remove()));
  const pick = (pg, t) => pg.click('#modal .suggestion:has-text("' + t + '")');
  const attach = (pg, note, name, data) => pg.evaluate(async ([n, f, d]) => { fluorite.open(n); fluorite.runCommand('view:edit'); await fluorite.attachFiles([new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], f, { type: 'image/png' })], 0); }, [note, name, data]);
  const pairUp = async (gh) => { const A = await device(gh), B = await device(gh); return [A, B]; };

  /* ---- 합치기 · 충돌 ---- */
  {
    const gh = repo(), [A, B] = await pairUp(gh);
    await put(A, '수업/물리.md', '# 물리\n첫 줄\n둘째 줄\n셋째 줄\n넷째 줄');
    await sync(A); await sync(B);
    await put(A, '수업/물리.md', '# 물리\n첫 줄 A\n둘째 줄\n셋째 줄\n넷째 줄');
    await put(B, '수업/물리.md', '# 물리\n첫 줄\n둘째 줄\n셋째 줄\n넷째 줄 B');
    await sync(A); await clear(B);
    let r = await sync(B);
    assert.deepStrictEqual([r.merged, r.conflicts, await text(B, '수업/물리.md')], [['수업/물리.md'], [], '# 물리\n첫 줄 A\n둘째 줄\n셋째 줄\n넷째 줄 B'], '다른 줄은 합침');
    assert.ok((await notices(B)).some((n) => /합침 1/.test(n)), '합쳤다고 알림');
    await sync(A);
    assert.strictEqual(await text(A, '수업/물리.md'), '# 물리\n첫 줄 A\n둘째 줄\n셋째 줄\n넷째 줄 B', 'A 도 합친 글');
    assert.ok((await B.evaluate(() => fluorite.noteHistory.list('수업/물리.md').then((l) => l.length))) > 0, '합치기 전 글은 노트 기록에');
    await put(A, '수업/물리.md', '# 물리\n첫 줄 가\n둘째 줄\n셋째 줄\n넷째 줄 B');
    await put(B, '수업/물리.md', '# 물리\n첫 줄 나\n둘째 줄\n셋째 줄\n넷째 줄 B');
    await sync(A); await clear(B); r = await sync(B);
    const copy = (await names(B)).find((k) => /충돌/.test(k));
    assert.ok(copy && r.conflicts[0] === '수업/물리.md' && /첫 줄 나/.test(await text(B, '수업/물리.md')) && /첫 줄 가/.test(await text(B, copy)), '같은 줄은 두 판 모두');
    await B.click('.notice-action:has-text("견줘 보기")'); await B.waitForTimeout(300);
    assert.deepStrictEqual(await B.evaluate(() => [fluorite.current, [...document.querySelectorAll('.pane-side')].map((x) => x.textContent).join().includes('첫 줄 가')]), ['수업/물리.md', true], '나란히 열림');
    await sync(A);
    assert.deepStrictEqual([await text(A, '수업/물리.md'), await text(A, copy)], [await text(B, '수업/물리.md'), await text(B, copy)], '두 기기가 같다');
    await A.ctx.close(); await B.ctx.close();
    ok('양쪽에서 고친 노트: 다른 줄은 합치고, 같은 줄은 두 판을 남겨 나란히 견줌');
  }

  /* ---- 이름 · 폴더 · 지우기 ---- */
  {
    const gh = repo(), [A, B] = await pairUp(gh);
    await put(A, '수학/1장/극한.md', '# 극한\n엡실론 델타'); await put(A, '수학/1장/미분.md', '[[극한]] 다음에 미분'); await put(A, '목차.md', '- [[수학/1장/극한]]');
    await attach(A, '수학/1장/극한.md', '그래프.png', PNG);
    await sync(A); await sync(B);
    await B.evaluate(() => { fluorite.open('수학/1장/극한.md'); });
    await A.evaluate(() => fluorite.rename('수학/1장/극한.md', '수학/1장/극한의 뜻.md'));
    let r = await sync(A);
    assert.ok(r.moved === 1 && r.there === 0, '이름 바꾸기로 올림: ' + JSON.stringify(r));
    r = await sync(B);
    assert.ok(r.moved === 1 && r.here === 0, '이름 바꾸기로 받음: ' + JSON.stringify(r));
    assert.deepStrictEqual(await B.evaluate(async () => [fluorite.current, (await fluorite.trash.list()).length, fluorite.files().get('목차.md').content]), ['수학/1장/극한의 뜻.md', 0, '- [[수학/1장/극한의 뜻]]'], '열어 둔 탭이 따라가고, 휴지통에 가지 않고, 링크도 맞다');
    // 폴더째: 빈 폴더가 남지 않고 접어 둔 상태 · 색이 따라간다
    await B.evaluate(() => { const s = JSON.parse(localStorage.getItem('fluorite.settings')); return s; });
    await B.evaluate(() => { document.querySelector('.tree-item.is-folder[data-folder="수학"]').click(); }); await B.waitForTimeout(250);
    await A.evaluate(async () => { for (const p of [...fluorite.files().keys()].filter((k) => k.startsWith('수학/'))) await fluorite.rename(p, p.replace(/^수학/, 'Math')); });
    await sync(A); r = await sync(B);
    const tree = await B.evaluate(() => [...document.querySelectorAll('.tree-item.is-folder')].map((n) => n.dataset.folder + (n.classList.contains('is-open') ? '+' : '-')));
    assert.ok(r.moved === 2 && !tree.some((t) => /^수학/.test(t)) && tree.includes('Math-'), '폴더가 옮겨지고 빈 폴더는 없다: ' + tree + JSON.stringify(r));
    // 지운 노트는 휴지통으로
    await A.evaluate(() => fluorite.deletePath('목차.md', { quiet: true }));
    await sync(A); r = await sync(B);
    assert.deepStrictEqual([r.here, await B.evaluate(async () => (await fluorite.trash.list()).map((x) => x.path))], [1, ['목차.md']], '휴지통');
    await A.ctx.close(); await B.ctx.close();
    ok('이름 · 폴더를 바꾸면 다른 기기에서도 바뀐다 (새 노트로 다시 받지 않고, 탭 · 접은 상태가 따라감) · 지운 노트는 휴지통');
  }

  /* ---- 첨부 ---- */
  {
    const gh = repo(), [A, B] = await pairUp(gh);
    await put(A, '그림.md', '아래'); await attach(A, '그림.md', '사진.png', PNG);
    let r = await sync(A); assert.strictEqual(r.up, 2);
    r = await sync(B); assert.strictEqual(r.down, 2);
    await B.evaluate(() => { fluorite.open('그림.md'); fluorite.runCommand('view:read'); });
    const width = () => B.waitForFunction(() => { const i = document.querySelector('#preview img'); return i && i.naturalWidth; }).then((h) => h.jsonValue());
    assert.strictEqual(await width(), 2, '받은 그림이 보임');
    const quiet = gh.calls.length; await sync(B);
    assert.ok(gh.calls.length - quiet <= 1, '바뀐 것이 없으면 요청 하나: ' + gh.calls.slice(quiet));
    gh.commitDirect('첨부/사진.png', Buffer.from(PNG2, 'base64')); await sync(B); await B.waitForTimeout(300);
    assert.strictEqual(await width(), 3, '고친 그림이 바로 보임');
    // 대소문자만 다른 이름으로 넣어도 있던 그림이 그대로 (Windows · Android 에서는 같은 파일이다)
    await attach(B, '그림.md', '사진.PNG', PNG);
    assert.ok(/!\[\[사진 1\.PNG\]\]/.test(await text(B, '그림.md')), await text(B, '그림.md'));
    await A.ctx.close(); await B.ctx.close();
    ok('첨부: 올리고 받고, 고친 그림은 바로 바뀌어 보이고, 바뀐 것이 없으면 요청 하나로 끝');
  }

  /* ---- 맞추는 동안 쓰고 옮기기 ---- */
  {
    const gh = repo(), [A, B] = await pairUp(gh);
    await put(A, '회의.md', '안건\n\n결정'); await put(A, '할 일.md', '- 하나'); await sync(A); await sync(B);
    await put(A, '회의.md', '안건 A\n\n결정'); await put(A, '할 일.md', '- 하나\n- 둘'); await sync(A);
    const h = gh.hold(/GET .*\/git\/blobs\//), run = sync(B);
    await h.seen;
    await put(B, '회의.md', '안건\n\n결정 – B 가 지금 쓰는 중');
    await B.evaluate(() => fluorite.rename('할 일.md', '오늘 할 일.md'));
    h.open(); await run;
    assert.strictEqual(await text(B, '회의.md'), '안건\n\n결정 – B 가 지금 쓰는 중', '쓰던 글을 덮지 않는다');
    await B.waitForTimeout(3600); await sync(B);            // 몇 초 뒤 저절로 한 번 더
    assert.strictEqual(await text(B, '회의.md'), '안건 A\n\n결정 – B 가 지금 쓰는 중', '다음에 합친다');
    assert.deepStrictEqual([await names(B), await text(B, '오늘 할 일.md')], [['오늘 할 일.md', '회의.md'], '- 하나\n- 둘'], '옮긴 노트도 이어진다');
    await sync(A);
    assert.deepStrictEqual([await names(A), await text(A, '회의.md')], [['오늘 할 일.md', '회의.md'], '안건 A\n\n결정 – B 가 지금 쓰는 중']);
    await A.ctx.close(); await B.ctx.close();
    ok('맞추는 동안 쓴 글 · 옮긴 노트를 덮지 않고 이어서 합친다');
  }

  /* ---- 묻는 것: 한꺼번에 많이 지우기 · 공개 저장소 · 첨부가 많을 때 ---- */
  {
    const gh = repo(), A = await device(gh), B = await device(gh, { opts: devices['iPhone 13'] });
    for (let i = 1; i <= 8; i++) await put(A, '노트 ' + i + '.md', '글 ' + i);
    await sync(A); await sync(B);
    const wipe = () => A.evaluate(async () => { for (const p of [...fluorite.files().keys()].filter((k) => /^노트 [1-7]/.test(k))) await fluorite.deletePath(p, { quiet: true }); });
    await wipe(); await clear(A);
    assert.strictEqual(await sync(A, { quiet: true }), null, '저절로 하던 중이면 멈춘다');
    assert.ok(await A.evaluate(() => document.querySelector('#modal').hidden) && (await notices(A)).some((n) => /확인하기/.test(n)), '창 대신 알림으로');
    await A.click('.notice-action:has-text("확인하기")'); await A.waitForSelector('#modal:not([hidden])');
    assert.ok(/저장소에서 파일 7개를 지우게 됩니다/.test(await A.textContent('#modal-question')), await A.textContent('#modal-question'));
    await pick(A, '지우지 않고 되돌려 놓기'); await A.waitForFunction(() => fluorite.files().has('노트 7.md') && ![...document.querySelectorAll('.notice')].some((n) => /동기화 중|받는 중/.test(n.textContent)));
    assert.strictEqual(Object.keys(gh.files()).filter((k) => /^노트/.test(k)).length, 8, '저장소는 그대로, 이 기기에 되살아남');
    // 닫으면 멈춘다 (아무것도 지우지 않는다)
    await wipe(); let run = sync(A); await A.waitForSelector('#modal:not([hidden])'); await A.keyboard.press('Escape');
    assert.deepStrictEqual([await run, Object.keys(gh.files()).filter((k) => /^노트/.test(k)).length], [null, 8]);
    run = sync(A); await A.waitForSelector('#modal:not([hidden])'); await pick(A, '7개 지우기'); assert.strictEqual((await run).there, 7);
    run = sync(B); await B.waitForSelector('#modal:not([hidden])');
    const q = await B.evaluate(() => { const r = document.querySelector('#modal-question').getBoundingClientRect(), n = [...document.querySelectorAll('#modal .s-note')].every((x) => x.scrollWidth <= x.clientWidth + 1); return [r.left >= 0 && r.right <= innerWidth, r.height > 20, n, document.querySelector('#modal-question').textContent]; });
    assert.ok(q[0] && q[1] && q[2] && /이 기기에서 파일 7개를 지우게 됩니다/.test(q[3]), '휴대폰에서 물음과 설명이 잘리지 않는다: ' + JSON.stringify(q));
    await pick(B, '7개 지우기'); assert.strictEqual((await run).here, 7);
    assert.strictEqual(await B.evaluate(async () => (await fluorite.trash.list()).length), 7, '휴지통에');
    await A.ctx.close(); await B.ctx.close();
    // 공개 저장소
    const pub = repo(); pub.open = true;
    const C = await device(pub); await put(C, '일기.md', '비밀');
    run = sync(C); await C.waitForSelector('#modal:not([hidden])'); assert.ok(/공개\(Public\)/.test(await C.textContent('#modal-question'))); await pick(C, '그만두기');
    assert.ok(await run === null && !Object.keys(pub.files()).length, '공개 저장소에는 묻지 않고 올리지 않는다');
    run = sync(C); await C.waitForSelector('#modal:not([hidden])'); await pick(C, '공개되어도'); assert.strictEqual((await run).up, 1);
    await put(C, '일기.md', '비밀 2'); assert.strictEqual((await sync(C)).up, 1, '한 번만 묻는다');
    await C.ctx.close();
    ok('한꺼번에 많이 지우기 · 공개 저장소는 먼저 묻고(저절로 하던 중이면 알림으로), 휴대폰에서도 물음이 잘리지 않는다');
  }

  /* ---- 오류 ---- */
  {
    const gh = repo({ empty: false }), A = await device(gh);
    gh.commitDirect([['하나.md', '1'], ['둘.md', '2']]);
    const says = async (status, message, headers) => { gh.fail = () => Object.assign(new Error(message), { status, headers }); await clear(A); assert.strictEqual(await sync(A), null); gh.fail = null; return (await notices(A)).join('|'); };
    assert.ok(/토큰이 맞지 않거나 기간이 끝났습니다/.test(await says(401, 'Bad credentials')));
    assert.ok(/권한이 없습니다/.test(await says(403, 'Resource not accessible by personal access token')));
    assert.ok(/저장소를 찾을 수 없습니다/.test(await says(404, 'Not Found')));
    assert.ok(/사용량 한도.*10분 뒤/.test(await says(403, 'API rate limit exceeded', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.round(Date.now() / 1000) + 595) })), (await notices(A)).join());
    // 한 파일만 안 되면 나머지는 맞추고, 무엇이 안 됐는지 알린다
    let bad = null; gh.fail = (m, p) => { if (!/^\/git\/blobs\//.test(p)) return null; bad = bad || p; return p === bad ? Object.assign(new Error('Not Found'), { status: 404 }) : null; };
    await clear(A); let r = await sync(A); gh.fail = null;
    assert.ok(r.down === 1 && r.failed.length === 1 && (await notices(A)).some((n) => /맞추지 못한 파일 1개/.test(n)), JSON.stringify(r));
    r = await sync(A); assert.ok(r.down === 1 && !r.failed.length, '다음에 마저 받는다');
    // 연결이 끊겨 있으면: 저절로 하던 것은 조용히, 누른 것은 알린다
    await A.ctx.setOffline(true); await clear(A);
    await sync(A, { quiet: true }); assert.deepStrictEqual(await notices(A), []);
    assert.ok(/오프라인/.test(await A.textContent('#status')), await A.textContent('#status'));
    await sync(A); assert.ok((await notices(A)).some((n) => /인터넷에 연결되어 있지 않습니다/.test(n)));
    await A.ctx.setOffline(false); await A.ctx.close();
    ok('오류: 토큰 · 권한 · 저장소 이름 · 사용량 한도(몇 분 뒤) · 파일 하나만 실패 · 오프라인은 조용히');
  }

  /* ---- 저절로 맞추기 ---- */
  {
    const gh = repo(), A = await device(gh, { set: { syncAuto: true }, clock: true });
    await A.clock.runFor(3000); await A.waitForFunction(() => /동기화/.test(document.querySelector('#status').textContent)); await wait(300);
    await put(A, '자동.md', '한 줄');
    await A.clock.runFor(2000); await wait(200); await A.clock.runFor(20000); await wait(300);
    assert.ok(!('자동.md' in gh.files()), '쓰는 동안에는 올리지 않는다');
    await A.clock.runFor(70000); await wait(500);
    assert.strictEqual(gh.files()['자동.md'], '한 줄', '글쓰기를 멈추고 조금 뒤 저절로 올림');
    assert.ok(!(await notices(A)).some((n) => /동기화했습니다/.test(n)), '올리기만 한 것은 알리지 않는다');
    await A.ctx.close();
    ok('저절로 맞추기: 글쓰기를 멈추면 조용히 올린다');
  }

  /* ---- 탭 두 개 · 보관함 두 개 · 예전 판에서 올라온 상태 ---- */
  {
    const gh = repo(), A = await device(gh), A2 = await tab(A.ctx);
    await put(A, '탭.md', '첫 탭'); await A.evaluate(() => fluorite.flushAll());
    const h = gh.hold(/GET /), run = sync(A); await h.seen;
    assert.strictEqual(await sync(A2), null); assert.ok((await notices(A2)).some((n) => /다른 탭에서 동기화하고 있습니다/.test(n)));
    h.open(); await run; await A2.waitForFunction(() => fluorite.files().has('탭.md')); assert.strictEqual((await sync(A2)).up, 0, '다른 탭이 이어받는다');
    // 같은 저장소로 다른 보관함(폴더)을 열면: 저절로는 맞추지 않고, 누르면 묻는다
    await A.evaluate(async () => {
      const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('두 번째', { create: true });
      const f = await (await v.getFileHandle('따로.md', { create: true })).createWritable(); await f.write('따로 쓰는 노트'); await f.close();
      window.showDirectoryPicker = async () => v;
    });
    await A.evaluate(() => fluorite.runCommand('vault:open-folder')); await A.waitForFunction(() => fluorite.files().has('따로.md'));
    const go = sync(A); await A.waitForSelector('#modal:not([hidden])');
    assert.ok(/다른 보관함과 맞추고 있습니다/.test(await A.textContent('#modal-question'))); await pick(A, '그만두기');
    assert.ok(await go === null && !('따로.md' in gh.files()) && (await names(A)).join() === '따로.md', '두 보관함이 섞이지 않는다');
    await A.ctx.close();
    // 1.34 상태: 저장소에 있는 것을 지우거나 모두 충돌로 보지 않는다
    const old = repo({ empty: false }); old.commitDirect([['가.md', '가 글'], ['첨부/나.png', Buffer.from(PNG, 'base64')]]);
    const sha = (s) => require('crypto').createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + Buffer.byteLength(s) + '\0'), Buffer.from(s)])).digest('hex');
    const C = await device(old, { state: { 'fluorite.sync|local:Fluorite 보관함|me/notes|': { head: 'x'.repeat(40), files: { '가.md': sha('가 글'), '첨부/나.png': sha(Buffer.from(PNG, 'base64')) }, dirty: {}, at: 1 } } });
    await put(C, '가.md', '가 글'); const r = await sync(C);
    assert.ok(r && !r.there && !r.conflicts.length && '첨부/나.png' in old.files() && '가.md' in old.files(), JSON.stringify(r));
    await C.ctx.close();
    ok('웹 앱 탭 두 개는 한쪽에서만 · 다른 보관함은 섞기 전에 묻기 · 1.34 에서 올라온 상태');
  }

  assert.deepStrictEqual(errs, [], '페이지 오류 없음');
  ok('페이지 오류 없음');
  await b.close(); server.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
