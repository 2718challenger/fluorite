// 글을 잃지 않는지 – Windows 앱(Electron)에서 저장이 안 되거나 느리거나 엇갈릴 때
//   쓰지 못한 글 다시 쓰기 · 읽는 동안 쓴 글 · 바깥에서 고친 글과 합치기 · 보관함 바꾸기 · 읽지 못하는 파일 · 이름 바꾸기 실패 ·
//   창 닫기 · 사라진 보관함 · 동기화(첨부 · 쓰는 중 · 닫을 때)
// 실행: xvfb-run -a node test/store.test.js [이름 일부]
'use strict';
const { _electron: electron } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 8000) => { for (const t = Date.now(); ;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('기다렸지만 되지 않음: ' + what); await wait(50); } };

// 깨끗한 홈 폴더에서 앱을 켠다. seed: 보관함(문서/Fluorite)에 미리 둘 파일, set: 앱 설정
async function boot({ home = fs.mkdtempSync(path.join(os.tmpdir(), 'fluorite-store-')), seed = {}, set } = {}) {
  const root = path.join(home, 'Documents', 'Fluorite');
  const put = (p, c, base = root) => { fs.mkdirSync(path.dirname(path.join(base, p)), { recursive: true }); fs.writeFileSync(path.join(base, p), c); };
  fs.mkdirSync(root, { recursive: true }); fs.mkdirSync(path.join(home, '.config'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'user-dirs.dirs'), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\n');
  for (const [p, c] of Object.entries(seed)) put(p, c);
  const app = await electron.launch({ executablePath: require('electron'), args: [REPO, '--no-sandbox'],
    env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOCUMENTS_DIR: path.join(home, 'Documents') }) });
  const win = await app.firstWindow(), errs = [];
  win.on('pageerror', (e) => errs.push(e.message));
  win.on('dialog', (d) => d.accept().catch(() => { /* 닫기 확인(beforeunload)은 앱이 스스로 처리한다 */ }));
  const ready = () => win.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
  await ready();
  if (set) {
    await win.evaluate((s) => { localStorage.setItem('fluorite.settings', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fluorite.settings') || '{}'), s))); }, set);
    await win.reload(); await ready();
  }
  const T = {
    home, root, app, win, errs, put,
    read: (p, base = root) => { try { return fs.readFileSync(path.join(base, p), 'utf8'); } catch (e) { return null; } },
    ls: () => { const out = []; (function walk(d, pre) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name), pre + e.name + '/'); else out.push(pre + e.name); } })(root, ''); return out.sort(); },
    notices: () => win.evaluate(() => [...document.querySelectorAll('.notice')].map((n) => n.textContent)),
    text: () => win.evaluate(() => window.fluorite.editor.view.state.doc.toString()),
    names: () => win.evaluate(() => [...window.fluorite.files().keys()].sort()),
    edit: async (p) => { await win.evaluate((x) => { window.fluorite.open(x); window.fluorite.runCommand('view:edit'); }, p); await win.click('.cm-content'); await win.keyboard.press('Control+End'); },
    type: (t) => win.keyboard.type(t, { delay: 8 }),
    focus: () => win.evaluate(() => window.dispatchEvent(new Event('focus'))),
    // 메인 프로세스의 일 하나를 느리게 · 실패하게 한다: on(app) 안에서 global.__slow[이름](ms) · global.__fail[이름](오류 글)
    hook: (names) => app.evaluate(({ ipcMain }, list) => {
      global.__slow = {}; global.__fail = {};
      for (const n of list) {
        const h = ipcMain._invokeHandlers.get(n);
        ipcMain._invokeHandlers.set(n, async (...a) => { if (global.__fail[n]) throw new Error(global.__fail[n]); if (!global.__slow[n]) return h(...a); const r = n === 'vault:load' ? await h(...a) : null; await new Promise((res) => setTimeout(res, global.__slow[n])); return r || h(...a); });
      }
    }, names),
    main: (fn, arg) => app.evaluate(fn, arg),
    // 가짜 GitHub 를 메인 프로세스에 – global.__mock
    github: () => app.evaluate(({ ipcMain }, repo) => {
      const mock = global.__mock = process.mainModule.require(repo + '/test/fixtures/github-mock.js').createMock({ empty: false });
      ipcMain.removeHandler('sync:request');
      ipcMain.handle('sync:request', async (e, m, p, bd) => { await new Promise((r) => setTimeout(r, global.__wait || 0)); try { return { status: 200, data: await mock.request(m, p, bd) }; } catch (err) { return { status: err.status || 500, data: { message: err.message } }; } });
    }, REPO),
    repo: () => app.evaluate(() => global.__mock.files()),
    done: async () => { assert.deepStrictEqual(errs, [], '페이지 오류'); await app.close(); fs.rmSync(home, { recursive: true, force: true }); }
  };
  return T;
}
const SYNC = { syncRepo: 'me/notes', syncBranch: 'main', syncAuto: false };

const cases = {
  async '쓰지 못한 글'() {
    const a = await boot({ seed: { '글.md': '처음\n' } });
    await a.hook(['vault:write']);
    await a.main(() => { global.__fail['vault:write'] = "EPERM: operation not permitted, rename '글.md'"; });
    await a.edit('글.md'); await a.type('저장이 안 된 문장');
    await until(async () => (await a.notices()).some((n) => /저장하지 못했습니다/.test(n)), '알림');
    assert.ok(/저장 안 됨/.test(await a.win.textContent('#status')), '상태 표시줄: ' + await a.win.textContent('#status'));
    assert.strictEqual(a.read('글.md'), '처음\n');
    await a.main(() => { global.__fail = {}; });
    await until(() => a.read('글.md') === '처음\n저장이 안 된 문장', '파일이 풀리면 저절로 다시 쓴다');
    await until(async () => !/저장 안 됨/.test(await a.win.textContent('#status')), '상태 표시줄');
    assert.strictEqual(await a.text(), '처음\n저장이 안 된 문장');
    await a.done();
    return '쓰지 못한 글은 들고 있다가 파일이 풀리면 저절로 쓴다';
  },
  async '읽는 동안'() {
    const a = await boot({ seed: { '글.md': '처음\n', '옛 이름.md': '이름 바꿀 노트', '바깥.md': '하나\n둘\n셋\n넷\n' } });
    await a.hook(['vault:load']);
    await a.main(() => { global.__slow['vault:load'] = 1500; });
    await a.edit('글.md'); await a.focus();                               // 창으로 돌아오면 보관함을 다시 읽는다 (1.5초)
    await a.type('돌아오자마자 쓴 문장');
    await a.win.evaluate(async () => { await window.fluorite.createFile('방금 만든.md', '새 노트'); await window.fluorite.rename('옛 이름.md', '새 이름.md'); });
    await wait(2300);
    assert.deepStrictEqual([await a.text(), a.read('글.md'), await a.names(), a.ls()], ['처음\n돌아오자마자 쓴 문장', '처음\n돌아오자마자 쓴 문장', ['글.md', '바깥.md', '방금 만든.md', '새 이름.md'], ['글.md', '바깥.md', '방금 만든.md', '새 이름.md']]);
    // 앱에서 고친 노트를 다른 프로그램도 고쳤다 – 다른 줄은 합치고, 같은 줄은 두 판을 남긴다
    await a.main(() => { global.__slow = {}; });
    await a.edit('바깥.md'); await a.type('다섯 – 앱'); a.put('바깥.md', '하나 – 메모장\n둘\n셋\n넷\n');
    await a.win.evaluate(() => window.fluorite.flushAll());
    await until(() => a.read('바깥.md') === '하나 – 메모장\n둘\n셋\n넷\n다섯 – 앱', '합침: ' + a.read('바깥.md'));
    assert.strictEqual(await a.text(), '하나 – 메모장\n둘\n셋\n넷\n다섯 – 앱');
    await a.type('!'); a.put('바깥.md', '하나 – 메모장\n둘\n셋\n넷\n다섯 – 메모장'); await a.win.evaluate(() => window.fluorite.flushAll());
    await until(() => a.ls().some((f) => /^바깥 \(.+\)\.md$/.test(f)), '사본: ' + a.ls());
    const copy = a.ls().find((f) => /^바깥 \(/.test(f));
    assert.deepStrictEqual([/다섯 – 앱!/.test(a.read('바깥.md')) , /다섯 – 메모장/.test(a.read(copy))], [true, true], a.read('바깥.md') + '|' + a.read(copy));
    await a.done();
    return '보관함을 다시 읽는 동안 쓰고 만들고 옮긴 것이 남고, 메모장에서 함께 고친 글은 합치거나 두 판을 남긴다';
  },
  async '보관함 바꾸기'() {
    const a = await boot({ seed: { '일기.md': '첫 보관함 일기 비밀\n', '글.md': '처음\n' } });
    const other = path.join(a.home, 'Documents', '둘째');
    a.put('일기.md', '둘째 보관함의 일기\n', other); a.put('글.md', '둘째 보관함의 글\n', other);
    await a.hook(['vault:load']);
    await a.main(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, other);
    await a.edit('일기.md'); await a.win.evaluate(() => { window.fluorite.runCommand('note:lock'); }); await a.win.waitForSelector('.lock-dialog');
    await a.win.fill('.lock-dialog [name=p1]', 'abcd1234'); await a.win.fill('.lock-dialog [name=p2]', 'abcd1234'); await a.win.click('.lock-dialog .mod-cta');
    await until(async () => (await a.notices()).some((n) => /잠갔습니다/.test(n)), '잠금', 15000);
    await a.edit('글.md'); await a.main(() => { global.__slow['vault:load'] = 1200; });
    await a.win.evaluate(() => { window.fluorite.runCommand('vault:open-folder'); }); await wait(300);
    await a.type('바꾸는 사이에 쓴 글');
    await until(async () => (await a.win.textContent('#vault-name')) === '둘째', '둘째 보관함');
    assert.deepStrictEqual([a.read('글.md'), a.read('글.md', other)], ['처음\n바꾸는 사이에 쓴 글', '둘째 보관함의 글\n'], '쓰던 글은 첫 보관함에');
    await a.edit('일기.md'); assert.strictEqual(await a.text(), '둘째 보관함의 일기\n', '같은 이름의 잠금 노트가 비치지 않는다');
    await a.type('덧붙임'); await until(() => a.read('일기.md', other) === '둘째 보관함의 일기\n덧붙임', '둘째에 저장');
    assert.ok(/fluorite-lock/.test(a.read('일기.md')), '첫 보관함의 잠금 노트는 그대로');
    // 지난번 보관함 폴더가 없어졌다(USB) – 대신 기본 보관함을 열되, 돌아오면 다시 그 보관함으로
    await a.app.close(); fs.renameSync(other, other + ' (빠짐)');
    let b = await boot({ home: a.home });
    assert.ok((await b.win.textContent('#vault-name')) === 'Fluorite' && (await b.notices()).some((n) => /지난번 보관함 폴더가 없습니다/.test(n)), (await b.notices()).join());
    await b.app.close(); fs.renameSync(other + ' (빠짐)', other);
    b = await boot({ home: a.home });
    assert.strictEqual(await b.win.textContent('#vault-name'), '둘째', '다시 꽂으면 그 보관함');
    await b.done();
    return '보관함을 바꾸는 사이에 쓴 글은 앞 보관함에, 같은 이름의 노트가 섞이지 않고, 사라진 보관함은 돌아오면 다시 연다';
  },
  async '읽지 못하는 파일'() {
    const cp949 = Buffer.from([0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x0a]);        // “안녕하세요” (CP949)
    const a = await boot({ seed: { '정상.md': '정상 노트', '메모장 ANSI.md': cp949, 'BOM.md': '\ufeff# 제목\n본문', 'CRLF.md': '# 진짜 제목\r\n본문\r\n' } });
    assert.deepStrictEqual(await a.win.evaluate(() => ['메모장 ANSI.md', 'BOM.md', 'CRLF.md'].map((p) => window.fluorite.files().get(p).content)), ['안녕하세요\n', '# 제목\n본문', '# 진짜 제목\n본문\n']);
    await a.main(() => {
      const fsp = process.mainModule.require('fs').promises, orig = fsp.readFile;
      fsp.readFile = function (p, ...r) { return String(p).endsWith('정상.md') ? Promise.reject(Object.assign(new Error('UNKNOWN: unknown error, read'), { code: 'UNKNOWN' })) : orig.call(this, p, ...r); };
    });
    await a.win.reload(); await until(async () => (await a.notices()).some((n) => /읽지 못한 노트/.test(n)), '알림');
    assert.deepStrictEqual([await a.names(), a.read('정상.md')], [['BOM.md', 'CRLF.md', '메모장 ANSI.md'], '정상 노트'], '나머지는 열리고 파일은 그대로');
    // 그 이름으로 새 노트를 만들면 다른 이름이 되고, 그 노트로 가는 링크는 빈 노트를 만들지 않고 까닭을 알린다
    await a.win.evaluate(() => { localStorage.setItem('fluorite.settings', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fluorite.settings')), { newNoteName: '정상' }))); });
    await a.win.reload(); await a.win.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    await a.win.evaluate(() => { window.fluorite.runCommand('note:new'); });
    await until(() => a.ls().includes('정상 1.md'), '새 노트: ' + a.ls());
    await a.win.evaluate(async () => { await window.fluorite.createFile('링크.md', '[[정상]]'); window.fluorite.open('링크.md'); window.fluorite.runCommand('view:read'); });
    await a.win.click('#preview a.internal-link');
    await until(async () => (await a.notices()).some((n) => /“정상” 노트를 읽지 못했습니다/.test(n)), '링크 알림');
    assert.deepStrictEqual([a.ls(), a.read('정상.md')], [['BOM.md', 'CRLF.md', '링크.md', '메모장 ANSI.md', '정상 1.md', '정상.md'], '정상 노트']);
    await a.done();
    return '옛 메모장(ANSI) · BOM · CRLF 노트를 읽고, 읽지 못한 파일이 있어도 나머지를 열며 그 파일을 덮지 않는다';
  },
  async '이름 바꾸기 실패'() {
    const a = await boot({ seed: { '글.md': '처음\n', '느림.md': '느림\n', '느림2.md': '느림2\n', '가리킴.md': '[[글]]\n' } });
    await a.hook(['vault:rename', 'vault:write', 'vault:remove']);
    await a.main(() => { global.__fail['vault:rename'] = "EBUSY: resource busy or locked, rename '글.md' -> '새 이름.md'"; });
    await a.edit('글.md'); await a.type('방금 쓴 글');
    await a.win.evaluate(() => window.fluorite.rename('글.md', '새 이름.md'));
    await until(async () => (await a.notices()).some((n) => /이름을 바꾸지 못했습니다/.test(n)), '알림');
    await until(() => a.read('글.md') === '처음\n방금 쓴 글', '글은 저장된다');
    assert.deepStrictEqual([await a.names(), a.ls(), await a.win.evaluate(() => window.fluorite.current), a.read('가리킴.md')], [['가리킴.md', '글.md', '느림.md', '느림2.md'], ['가리킴.md', '글.md', '느림.md', '느림2.md'], '글.md', '[[글]]\n']);
    // 쓰는 도중에 지우거나 옮겨도 옛 파일이 되살아나지 않는다
    await a.main(() => { global.__fail = {}; global.__slow['vault:write'] = 500; });
    for (const [p, to] of [['느림.md'], ['느림2.md', '느림3.md']]) {
      await a.win.evaluate(async ([p, to]) => { const F = window.fluorite; F.open(p); F.editor.view.dispatch({ changes: { from: 0, insert: '고침 ' } }); F.flushAll(); await new Promise((r) => setTimeout(r, 80)); await (to ? F.rename(p, to) : F.deletePath(p, { quiet: true })); }, [p, to]);
    }
    await wait(1400);
    assert.deepStrictEqual([await a.names(), a.ls(), a.read('느림3.md')], [['가리킴.md', '글.md', '느림3.md'], ['가리킴.md', '글.md', '느림3.md'], '고침 느림2\n']);
    // 지우지 못하면 노트가 돌아온다
    await a.main(() => { global.__fail['vault:remove'] = 'EBUSY: resource busy or locked, unlink'; });
    await a.win.evaluate(() => window.fluorite.deletePath('느림3.md', { quiet: true }).catch(() => null));
    await until(async () => (await a.names()).includes('느림3.md'), '되돌아옴');
    await a.done();
    return '이름 바꾸기 · 지우기가 안 되면 원래대로 돌아가고, 쓰는 도중에 지우거나 옮겨도 옛 파일이 되살아나지 않는다';
  },
  async '창 닫기'() {
    // 쓰자마자 닫는다
    let a = await boot({ seed: { '글.md': '처음\n', '잠금.md': '비밀', '긴 글.md': Array.from({ length: 300 }, (_, i) => '문단 ' + (i + 1) + ' – ' + '길게 적은 글입니다. '.repeat(i % 7 * 6)).join('\n\n') } });
    // 다른 탭에서 긴 글의 가운데를 보고 있었다
    const spot = () => a.win.evaluate(() => { const v = window.fluorite.editor.view, h = v.state.selection.main.head, c = v.coordsAtPos(h); return [window.fluorite.current, v.state.doc.lineAt(h).number, c ? Math.round(c.top / 3) : null]; });
    const up = () => a.win.waitForFunction(() => window.fluorite.current); await up();
    await a.win.evaluate(() => { const F = window.fluorite; F.open('긴 글.md'); F.runCommand('view:edit'); const v = F.editor.view; v.dispatch({ selection: { anchor: v.state.doc.line(241).from } }); F.editor.scrollToLine(240, false); });
    await wait(500); const seen = await spot(); assert.ok(seen[1] === 241 && seen[2] > 0 && seen[2] < 300, '긴 글의 가운데: ' + seen);
    await a.win.evaluate(() => window.fluorite.open('글.md', { newTab: true }));
    await a.edit('글.md'); await a.win.keyboard.insertText('닫기 직전에 쓴 글');
    const quit = (x) => Promise.race([new Promise((r) => x.app.on('close', () => r(true))), wait(20000).then(() => false)]);
    let gone = quit(a); await a.main(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }); assert.ok(await gone, '닫힘');
    assert.strictEqual(a.read('글.md'), '처음\n닫기 직전에 쓴 글');
    // 다시 켜면 탭마다 보던 자리 · 커서에서 이어진다
    a = await boot({ home: a.home }); await up();
    assert.deepStrictEqual((await spot()).slice(0, 2), ['글.md', 2], '쓰던 노트의 커서');
    await a.win.evaluate(() => window.fluorite.runCommand('tab:prev')); await wait(700); assert.deepStrictEqual(await spot(), seen, '옆 탭의 보던 자리'); await a.win.evaluate(() => window.fluorite.runCommand('tab:next'));
    // 저장할 수 없으면 묻고, 글을 휴지통에 남긴다
    await a.hook(['vault:write']);
    await a.main(({ ipcMain }) => { global.__fail['vault:write'] = 'ENOSPC: no space left on device, write'; ipcMain.removeAllListeners('vault:writeSync'); ipcMain.on('vault:writeSync', (e) => { e.returnValue = { error: 'ENOSPC: no space left on device, write' }; }); });
    await a.edit('글.md'); await a.win.keyboard.insertText(' – 저장 못 한 글');
    gone = quit(a); await a.main(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
    await a.win.waitForSelector('#modal:not([hidden])', { timeout: 18000 });
    assert.ok(/저장하지 못한 노트가 1개 있습니다 \(글\).*저장 공간/.test(await a.win.textContent('#modal-question')), await a.win.textContent('#modal-question'));
    await a.win.click('#modal .suggestion:has-text("휴지통에 남기고 닫기")'); assert.ok(await gone, '닫힘');
    a = await boot({ home: a.home });
    assert.deepStrictEqual(await a.win.evaluate(async () => (await window.fluorite.trash.list()).map((r) => r.content)), ['처음\n닫기 직전에 쓴 글 – 저장 못 한 글']);
    await a.done();
    return '쓰자마자 닫아도 저장되고, 다시 켜면 보던 자리에서 이어지며, 저장할 수 없으면 묻고 글을 휴지통에 남긴다';
  },
  async '동기화'() {
    const a = await boot({ seed: { '내 노트.md': '내 노트', '첨부/PC 그림.png': 'PNG-PC', '공유.md': '처음 내용\n\n끝\n' }, set: SYNC });
    await a.github();
    await a.main(() => { global.__mock.commitDirect([['수학.md', '휴대폰에서 쓴 노트 ![[휴대폰 사진.png]]'], ['첨부/휴대폰 사진.png', 'PNG-PHONE']]); });
    const sync = () => a.win.evaluate(async () => { const r = await window.fluorite.sync(); return r && [r.up, r.down, r.removedLocal, r.removedRemote, r.conflicts.length]; });
    assert.deepStrictEqual(await sync(), [3, 2, 0, 0, 0]);
    for (let i = 0; i < 2; i++) assert.deepStrictEqual(await sync(), [0, 0, 0, 0, 0]);
    const all = ['공유.md', '내 노트.md', '수학.md', '첨부/PC 그림.png', '첨부/휴대폰 사진.png'];
    assert.deepStrictEqual([Object.keys(await a.repo()).sort(), a.ls(), a.read('첨부/휴대폰 사진.png')], [all, all, 'PNG-PHONE'], '첨부도 맞추고, 저장소에서 지우지 않는다');
    // 맞추는 동안 쓴 글
    await a.edit('공유.md'); await a.main(() => { global.__mock.commitDirect('공유.md', '처음 내용 – 휴대폰\n\n끝\n'); global.__wait = 400; global.__mock.calls.length = 0; });
    const run = sync();
    await until(() => a.main(() => global.__mock.calls.some((c) => c.includes('/git/trees/'))), '목록');
    await a.type('PC에서 지금 쓰는 중요한 문장'); await run; await a.main(() => { global.__wait = 0; });
    await wait(200); assert.ok(/PC에서 지금 쓰는 중요한 문장$/.test(await a.text()), await a.text());
    await until(async () => (await a.repo())['공유.md'] === '처음 내용 – 휴대폰\n\n끝\nPC에서 지금 쓰는 중요한 문장', '몇 초 뒤 합쳐서 올림', 12000);
    await until(() => a.read('공유.md') === '처음 내용 – 휴대폰\n\n끝\nPC에서 지금 쓰는 중요한 문장', '디스크');
    await a.done();
    return '첨부를 올리고 받으며 저장소에서 지우지 않고, 맞추는 동안 쓴 글을 덮지 않고 이어서 합친다';
  },
  async '닫을 때 동기화'() {
    const a = await boot({ seed: { '글.md': '처음\n' }, set: Object.assign({}, SYNC, { syncAuto: true }) });
    await a.github(); const out = path.join(a.home, 'repo.json');
    await a.win.evaluate(async () => { await window.fluoriteNative.config.set({ syncToken: 't' }); }); await a.win.reload(); await a.win.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    await until(async () => (await a.repo())['글.md'] === '처음\n', '켤 때 저절로 올림');
    await a.main(({ app }, file) => { app.on('will-quit', () => { process.mainModule.require('fs').writeFileSync(file, JSON.stringify(global.__mock.files())); }); }, out);
    await a.edit('글.md'); await a.type('닫기 전에 쓴 글');
    const gone = new Promise((r) => a.app.on('close', () => r(true)));
    await a.main(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
    assert.ok(await Promise.race([gone, wait(20000)]), '닫힘');
    assert.strictEqual(JSON.parse(fs.readFileSync(out, 'utf8'))['글.md'], '처음\n닫기 전에 쓴 글');
    fs.rmSync(a.home, { recursive: true, force: true });
    return '창을 닫을 때 방금 쓴 글을 마저 올린다';
  }
};

(async () => {
  const only = process.argv[2], list = Object.entries(cases).filter(([n]) => !only || n.includes(only));
  let bad = 0;
  await Promise.all([0, 1, 2].map(async () => {
    while (list.length) {
      const [name, fn] = list.shift();
      let late;
      try { console.log('  ✓ ' + await Promise.race([fn(), new Promise((r, no) => { late = setTimeout(() => no(new Error('90초가 지나도 끝나지 않음')), 90000); })])); }
      catch (e) { bad++; console.error('FAIL ' + name, e); }
      clearTimeout(late);
    }
  }));
  process.exit(bad ? 1 : 0);
})();
