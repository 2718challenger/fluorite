// 데스크톱 앱(Electron) 종단 테스트 – 실제 폴더에 쓰고 읽는지 확인한다.
// 실행: npm run test:app   (Linux 서버에서는 xvfb-run 으로 감싼다)
'use strict';
const { _electron: electron } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fluorite-home-'));
  const saveDir = path.join(home, '내보내기');
  fs.mkdirSync(saveDir);
  const env = Object.assign({}, process.env, { FLUORITE_TEST_SAVE_DIR: saveDir, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOCUMENTS_DIR: path.join(home, 'Documents') });
  const launch = () => electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env });
  const ok = (m) => console.log('  ✓ ' + m);
  const shots = process.env.SHOTS;

  let app = await launch();
  let win = await app.firstWindow();
  const errs = [];
  win.on('pageerror', (e) => errs.push(e.message));
  await win.waitForFunction(() => window.fluorite && window.fluorite.current);
  const vaultDir = await win.evaluate(() => document.title);
  const root = path.join(await app.evaluate(({ app }) => app.getPath('documents')), 'Fluorite');
  assert.strictEqual(await win.evaluate(() => window.fluorite.current), 'Fluorite에 오신 것을 환영합니다.md');
  assert.ok(fs.existsSync(path.join(root, 'Fluorite에 오신 것을 환영합니다.md')), '안내 노트 파일');
  assert.ok(fs.existsSync(path.join(root, '광물 노트', '형석.md')));
  ok('첫 실행 시 문서\\Fluorite 보관함과 안내 노트 생성 (' + vaultDir + ')');
  assert.ok(await win.evaluate(() => document.body.classList.contains('is-native')));
  if (shots) { await win.setViewportSize({ width: 1400, height: 860 }); await win.waitForTimeout(300); await win.screenshot({ path: path.join(shots, 'app-dark.png') }); }

  // 새 노트 (Ctrl+N) → 디스크에 저장
  await win.keyboard.press('Control+N'); await win.waitForTimeout(150);
  await win.keyboard.type('앱 테스트'); await win.keyboard.press('Enter');
  await win.keyboard.type('U+1F48E <b class="x">굵게</b> &copy; ==형광==');
  await win.waitForTimeout(900);
  const f = path.join(root, '앱 테스트.md');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'U+1F48E <b class="x">굵게</b> &copy; ==형광==');
  ok('새 노트(Ctrl+N)가 실제 .md 파일로 저장');
  const prev = await win.$eval('#preview', (e) => e.innerHTML);
  assert.ok(prev.includes('💎') && prev.includes('<b class="x">굵게</b>') && prev.includes('©') && prev.includes('<mark>'), prev);
  ok('유니코드 표기·HTML·문자 참조 미리보기 변환');

  // 그림 임베드: 보관함 안 그림을 이름만으로 찾아 실제 파일로 보여 준다
  fs.mkdirSync(path.join(root, '첨부'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.png'), path.join(root, '첨부', '결정.png'));
  await win.evaluate(() => window.dispatchEvent(new Event('focus')));
  await win.waitForTimeout(400);
  await win.evaluate(() => { const v = window.fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\n\n![[결정.png|64]]\n' } }); v.contentDOM.blur(); });
  await win.waitForTimeout(800);
  const img = await win.evaluate(() => { const i = document.querySelector('.cm-fl-embed img') || document.querySelector('#preview img'); return i && { src: i.src, w: i.naturalWidth }; });
  assert.ok(img && img.src.startsWith('file://') && img.w > 0, JSON.stringify(img));
  ok('![[그림.png]] 임베드가 보관함의 실제 그림을 표시');

  // 이름 바꾸기 → 파일 이름 변경 (휴지통 아님)
  await win.waitForTimeout(800);
  await win.keyboard.press('F2'); await win.keyboard.type('앱 테스트2'); await win.keyboard.press('Enter');
  await win.waitForTimeout(400);
  assert.ok(!fs.existsSync(f) && fs.existsSync(path.join(root, '앱 테스트2.md')));
  ok('이름 바꾸기 → 디스크 파일 이름 변경');

  // 그림 붙여넣기/끌어다 놓기 → 첨부 폴더에 저장하고 ![[...]] 넣기
  const png = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png')).toString('base64');
  const att = await win.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = window.fluorite.editor.view;
    v.dispatch({ selection: { anchor: v.state.doc.length } });
    await window.fluorite.attachFiles([new File([bytes], 'image.png', { type: 'image/png' })], null, true);
    await window.fluorite.attachFiles([new File([bytes], '결정.png', { type: 'image/png' })], null, false);
    await new Promise((r) => setTimeout(r, 900));
    return v.state.doc.toString();
  }, png);
  const pasted = fs.readdirSync(path.join(root, '첨부')).filter((n) => n.startsWith('붙여넣은 그림 '));
  assert.strictEqual(pasted.length, 1, fs.readdirSync(path.join(root, '첨부')).join(', '));
  assert.ok(fs.existsSync(path.join(root, '첨부', '결정 1.png')), '같은 이름은 번호를 붙임');
  assert.strictEqual(fs.statSync(path.join(root, '첨부', pasted[0])).size, fs.statSync(path.join(__dirname, '..', 'build', 'icon.png')).size);
  assert.ok(att.includes('![[' + pasted[0] + ']]') && att.includes('![[결정 1.png]]'), att);
  ok('그림 붙여넣기 → 첨부/' + pasted[0] + ', 같은 이름은 “결정 1.png”, 노트에 ![[...]] 삽입');

  // PDF · Word 내보내기
  await win.evaluate(() => { const v = window.fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\n\n# 제목\n\n| 가 | 나 |\n|---|---|\n| ==형광== | $x^2$ |\n\n각주[^1]\n\n[^1]: 각주 내용\n\n> [!tip] 팁\n> 콜아웃\n\n$$\n\\frac{a}{b}\n$$\n' } }); });
  await win.waitForTimeout(900);
  await win.evaluate(() => window.fluorite.runCommand('export:pdf'));
  await win.waitForFunction(() => /PDF 로 저장했습니다/.test(document.body.textContent), null, { timeout: 30000 });
  const pdf = fs.readFileSync(path.join(saveDir, '앱 테스트2.pdf'));
  assert.strictEqual(pdf.slice(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 20000, 'PDF 크기 ' + pdf.length);
  await win.evaluate(() => window.fluorite.runCommand('export:docx'));
  await win.waitForFunction(() => /Word 문서로 저장했습니다/.test(document.body.textContent), null, { timeout: 30000 });
  const docx = fs.readFileSync(path.join(saveDir, '앱 테스트2.docx'));
  assert.strictEqual(docx.slice(0, 2).toString(), 'PK');
  const docXml = require('child_process').execFileSync('unzip', ['-p', path.join(saveDir, '앱 테스트2.docx'), 'word/document.xml']).toString();
  assert.ok(docXml.includes('제목') && docXml.includes('형광') && docXml.includes('<w:tbl>') && docXml.includes('콜아웃'), docXml.slice(0, 300));
  assert.ok(docXml.includes('xmlns:m=') && (docXml.match(/<m:oMath>/g) || []).length >= 2 && docXml.includes('<m:oMathPara>') && docXml.includes('<m:f>') && !docXml.includes('⟦M'), 'Word 수식(OMML)');
  ok('PDF 로 저장 (' + Math.round(pdf.length / 1024) + ' KB) · Word(.docx) 로 저장 – 표·형광펜·콜아웃, 수식은 Word 수식(OMML)');

  // 인터넷 그림(다른 사이트의 파일은 화면에서 읽을 수 없어 메인 프로세스가 받는다)도 문서에 들어간다
  const webPng = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png'));
  const web = require('http').createServer((q, r) => { const ok = q.url === '/web.png'; r.writeHead(ok ? 200 : 404, { 'content-type': ok ? 'image/png' : 'text/plain' }); r.end(ok ? webPng : ''); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const webAt = 'http://127.0.0.1:' + web.address().port + '/';
  await win.evaluate(async (u) => { document.querySelectorAll('.notice').forEach((n) => n.remove()); await window.fluorite.createFile('인터넷 그림.md', `![가|80](${u}web.png)\n\n![없는 것](${u}no.png)\n`); window.fluorite.open('인터넷 그림.md'); window.fluorite.runCommand('export:docx'); }, webAt);
  await win.waitForFunction(() => /Word 문서로 저장했습니다.*그림 1개는 읽지 못해/.test(document.body.textContent), null, { timeout: 30000 });
  web.close(); web.closeAllConnections();
  assert.ok(require('child_process').execFileSync('unzip', ['-p', path.join(saveDir, '인터넷 그림.docx'), 'word/media/image1.png'], { maxBuffer: 1e8 }).equals(webPng), '받은 그림 그대로');
  await win.evaluate(() => window.fluorite.open('앱 테스트2.md'));
  ok('인터넷 그림도 Word 문서에 들어가고, 없는 그림은 알림');

  // PDF 보기: 보관함 폴더의 PDF 를 열어 글자 층까지
  await win.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.fluorite.attachFiles([new File([bytes], '교재.pdf', { type: 'application/pdf' })], null, false);
    await window.fluorite.openPdf('교재.pdf', 2);
  }, fs.readFileSync(path.join(__dirname, 'fixtures/sample.pdf')).toString('base64'));
  await win.waitForSelector('.pdf-pg[data-page="2"] .textLayer span', { timeout: 30000 });
  assert.ok(await win.evaluate(() => document.querySelector('.pdf-pg[data-page="2"] .textLayer').textContent.includes('mitochondria')));
  await win.evaluate(() => window.fluorite.closePdf());
  ok('PDF 보기: 보관함 폴더의 PDF 를 열고 쪽 글자 읽기');
  await win.evaluate(() => window.fluorite.runCommand('export:hwpx'));
  await win.waitForFunction(() => /한글 문서로 저장했습니다/.test(document.body.textContent), null, { timeout: 30000 });
  const hwpxPath = path.join(saveDir, '앱 테스트2.hwpx');
  assert.strictEqual(fs.readFileSync(hwpxPath).slice(0, 2).toString(), 'PK');
  const secXml = require('child_process').execFileSync('unzip', ['-p', hwpxPath, 'Contents/section0.xml']).toString();
  assert.ok(secXml.includes('<hp:script>x ^{2}</hp:script>') && secXml.includes('<hp:tbl ') && secXml.includes('콜아웃'), secXml.slice(0, 300));
  ok('한글(.hwpx) 로 저장 – 바이트 그대로 파일에, 표·수식(한글 수식)·콜아웃 포함');

  // 보관함 백업(.zip) → 지운 노트를 가져오기로 되돌린다
  await win.evaluate(() => { document.querySelectorAll('.notice').forEach((n) => n.remove()); window.fluorite.runCommand('vault:backup'); });
  await win.waitForFunction(() => [...document.querySelectorAll('.notice')].some((n) => /백업했습니다/.test(n.textContent)), null, { timeout: 30000 });
  const zips = fs.readdirSync(saveDir).filter((n) => /^Fluorite 백업 \d{8}-\d{4}\.zip$/.test(n)), zipAt = path.join(saveDir, zips[0]);
  const listing = require('child_process').execFileSync('unzip', ['-l', zipAt]).toString();
  assert.ok(zips.length === 1 && /앱 테스트2\.md/.test(listing) && /교재\.pdf/.test(listing), listing.slice(0, 600));
  const backed = await win.evaluate(async (b64) => {
    const f = window.fluorite, keep = f.files().get('앱 테스트2.md').content, click = HTMLInputElement.prototype.click;
    await f.createFile('가져오기 전.md', '그대로'); let input = null;
    HTMLInputElement.prototype.click = function () { input = this; }; f.runCommand('vault:import'); HTMLInputElement.prototype.click = click;
    await f.rename('앱 테스트2.md', '이름 바꾼 것.md'); const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], '백업.zip', { type: 'application/zip' }));
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    for (let i = 0; i < 100 && !f.files().has('앱 테스트2.md'); i++) await new Promise((r) => setTimeout(r, 50));
    await f.flushAll(); const same = f.files().get('앱 테스트2.md').content === keep; await f.deletePath('이름 바꾼 것.md', { confirm: false }); f.open('앱 테스트2.md'); return same;
  }, fs.readFileSync(zipAt).toString('base64'));
  assert.ok(backed, '백업에서 되돌린 노트');
  ok('보관함 백업(.zip) 저장 → 백업 · 노트 가져오기');

  // 자동 업데이트: 개발 실행에서는 확인하지 않고 이유를 알려 준다, 토큰은 화면으로 돌아오지 않는다
  const up = await win.evaluate(async () => {
    const st = await window.fluoriteNative.update.check();
    await window.fluoriteNative.config.set({ githubToken: 'test-token-123', autoUpdate: false, lastVault: '/해킹' });
    const c = await window.fluoriteNative.config.get();
    await window.fluoriteNative.config.set({ githubToken: '' });
    return { st, token: c.githubToken, auto: c.autoUpdate, vault: c.lastVault };
  });
  assert.strictEqual(up.st.state, 'unavailable');
  assert.strictEqual(up.token, '••••');
  assert.strictEqual(up.auto, false);
  assert.notStrictEqual(up.vault, '/해킹', '허용하지 않은 설정은 바꾸지 않음');
  await win.keyboard.press('Control+Comma'); await win.waitForTimeout(200);
  const upText = await win.$eval('.settings-body, .settings', (e) => e.textContent).catch(() => win.evaluate(() => document.body.textContent));
  assert.ok(/업데이트/.test(upText) && /개발 모드/.test(upText), upText.slice(0, 300));
  await win.keyboard.press('Escape');
  ok('업데이트 확인(개발 실행은 건너뜀), 설정 창 “업데이트” 항목, 토큰은 가려서 돌려줌, 허용한 설정만 저장');

  // 동기화: 토큰은 메인 프로세스에만, 화면은 저장소(/repos/…) 요청만 할 수 있다
  const sy = await win.evaluate(async () => {
    const N = window.fluoriteNative;
    const noToken = await N.sync.request('GET', '/repos/me/notes');
    await N.config.set({ syncToken: 'sync-secret' });
    const c = await N.config.get();
    const other = await N.sync.request('GET', '/user');
    const del = await N.sync.request('DELETE', '/repos/me/notes');
    await N.config.set({ syncToken: '' });
    return { noToken: noToken.status, masked: c.syncToken, other: other.status, del: del.status };
  });
  assert.deepStrictEqual(sy, { noToken: 401, masked: '••••', other: 400, del: 400 });
  ok('동기화 요청: 토큰 없으면 401, 토큰은 가려서 돌려줌, 저장소 밖 · 지우기 요청은 막음');

  // 화면 전체 확대 (Electron 자체 확대)
  const zf = await win.evaluate(async () => {
    fluorite.runCommand('app:zoom-in'); const a = window.fluoriteNative.zoom.get();
    fluorite.runCommand('app:zoom-reset'); const b = window.fluoriteNative.zoom.get();
    return [a, b];
  });
  assert.deepStrictEqual(zf, [1.1, 1], '화면 확대 → 110%, 원래대로 → 100%');
  ok('화면 확대 · 원래대로 (Ctrl+Shift+= · Ctrl+Shift+0)');

  // 빠른 메모: 앱 밖 창에서 온 글(quick:add)이 오늘의 노트에 붙는다, 단축키 등록
  const qreg = await win.evaluate(async () => (await window.fluoriteNative.config.get()).quickRegistered);
  await app.evaluate(({ ipcMain }) => { ipcMain.emit('quick:add', {}, '앱 밖에서 쓴 메모'); });
  await win.waitForTimeout(800);
  const qok = await win.evaluate(() => [...fluorite.files()].some(([k, v]) => /\d{4}-\d{2}-\d{2}\.md$/.test(k) && v.content.includes('앱 밖에서 쓴 메모')));
  assert.ok(qok, '앱 밖 빠른 메모 → 오늘의 노트');
  ok('빠른 메모: 앱 밖 창의 글이 오늘의 노트에 붙음' + (qreg ? ' · 전역 단축키 Ctrl+Alt+N 등록' : ' (이 환경에서는 전역 단축키 등록 안 됨)'));

  // 바깥 프로그램에서 고친 내용 반영
  fs.writeFileSync(path.join(root, '바깥에서 만든 노트.md'), '# 바깥\n');
  await win.evaluate(() => window.dispatchEvent(new Event('focus')));
  await win.waitForTimeout(400);
  assert.ok(await win.evaluate(() => window.fluorite.files().has('바깥에서 만든 노트.md')));
  ok('다른 프로그램에서 만든 파일을 창으로 돌아올 때 반영');

  // 파일 목록에서 끌어서 옮기기 – 디스크의 파일·폴더도 옮겨짐
  await win.evaluate(async () => { await window.fluorite.createFile('끌기 상자/안.md', 'x'); await window.fluorite.createFile('끌기 목적지/a.md', 'y'); });
  await win.waitForTimeout(400);
  await win.locator('.tree-item[data-path="바깥에서 만든 노트.md"]').dragTo(win.locator('.tree-item[data-folder="끌기 목적지"]'));
  await win.waitForTimeout(500);
  await win.locator('.tree-item[data-folder="끌기 상자"]').dragTo(win.locator('.tree-item[data-folder="끌기 목적지"]'));
  await win.waitForTimeout(600);
  assert.ok(fs.existsSync(path.join(root, '끌기 목적지', '바깥에서 만든 노트.md')) && !fs.existsSync(path.join(root, '바깥에서 만든 노트.md')), '노트 파일이 폴더로 옮겨짐');
  assert.ok(fs.existsSync(path.join(root, '끌기 목적지', '끌기 상자', '안.md')) && !fs.existsSync(path.join(root, '끌기 상자')), '폴더가 통째로 옮겨짐');
  ok('파일 목록에서 끌어서 노트·폴더 옮기기 (디스크에도 반영)');

  // 폴더 안의 하나뿐인 노트를 지워도 앱의 폴더가 남는다 (디스크 폴더처럼)
  await win.evaluate(async () => { await window.fluorite.createFile('외톨이 폴더/하나.md', '하나'); });
  await win.waitForTimeout(300);
  await win.evaluate(() => window.fluorite.deletePath('외톨이 폴더/하나.md', { quiet: true }));
  await win.evaluate(() => window.fluorite.open('Fluorite 문법 안내.md')); await win.waitForTimeout(400);
  assert.ok(!fs.existsSync(path.join(root, '외톨이 폴더', '하나.md')) && fs.existsSync(path.join(root, '외톨이 폴더')), '디스크: 노트만 지워지고 폴더는 남음');
  assert.ok(await win.evaluate(() => !!document.querySelector('#tree .tree-item.is-folder[data-folder="외톨이 폴더"]')), '앱: 빈 폴더가 목록에 남음');
  fs.mkdirSync(path.join(root, '탐색기에서 만든 빈 폴더'));
  await win.evaluate(() => window.dispatchEvent(new Event('focus'))); await win.waitForTimeout(500);
  assert.ok(await win.evaluate(() => !!document.querySelector('#tree .tree-item.is-folder[data-folder="탐색기에서 만든 빈 폴더"]')), '탐색기에서 만든 빈 폴더도 보임');
  ok('하나뿐인 노트를 지워도 폴더가 남음 (디스크 · 앱 목록), 탐색기에서 만든 빈 폴더도 보임');

  // 테마 전환 + 스크린샷
  await win.evaluate(() => window.fluorite.runCommand('app:toggle-theme'));
  await win.evaluate(() => window.fluorite.open('Fluorite 문법 안내.md'));
  await win.waitForTimeout(300);
  if (shots) await win.screenshot({ path: path.join(shots, 'app-light.png') });
  await win.keyboard.press('Control+P'); await win.keyboard.type('ㅎㄱㅍ'); await win.waitForTimeout(150);
  if (shots) await win.screenshot({ path: path.join(shots, 'app-palette.png') });
  await win.keyboard.press('Escape');

  // 다시 켜면 같은 보관함과 마지막 노트
  await win.evaluate(() => window.fluorite.runCommand('tab:split-open'));
  await win.waitForTimeout(300);
  await app.close();
  app = await launch();
  win = await app.firstWindow();
  await win.waitForFunction(() => window.fluorite && window.fluorite.current);
  assert.strictEqual(await win.evaluate(() => window.fluorite.current), 'Fluorite 문법 안내.md');
  assert.deepStrictEqual(await win.evaluate(() => window.fluorite.tabs), ['Fluorite 문법 안내.md', 'Fluorite 문법 안내.md']);
  assert.ok(await win.evaluate(() => window.fluorite.files().has('앱 테스트2.md')));
  assert.ok(await win.evaluate(() => !!document.querySelector('#tree .tree-item.is-folder[data-folder="외톨이 폴더"]')), '다시 켜도 빈 폴더가 목록에');
  ok('다시 실행하면 같은 보관함·탭·노트로 열림 (빈 폴더도)');
  await app.close();

  // 예전 판(1.1.0) 안내 노트가 남은 보관함 → 켜면 최신판으로
  const guide = path.join(root, 'Fluorite 문법 안내.md');
  const oldGuide = fs.readFileSync(path.join(__dirname, 'fixtures', 'guide-1.1.0.md'), 'utf8');
  fs.writeFileSync(guide, oldGuide.replace(/\n/g, '\r\n'));      // Windows 줄바꿈이어도 알아본다
  app = await launch();
  win = await app.firstWindow();
  await win.waitForFunction(() => window.fluorite && window.fluorite.current);
  await win.waitForTimeout(300);
  const upgraded = fs.readFileSync(guide, 'utf8');
  assert.ok(!upgraded.includes('U+00B0C') && upgraded.includes('## 자동완성') && upgraded.includes('### 콜아웃'), upgraded.slice(0, 200));
  ok('손대지 않은 예전 판 안내 노트는 켤 때 최신판으로 바뀜');

  // 직접 고친 안내 노트는 그대로 두고, 명령으로 바꾸면 “(이전 판)” 사본을 남긴다
  await app.close();
  fs.writeFileSync(guide, oldGuide + '\n내가 쓴 메모\n');
  app = await launch();
  win = await app.firstWindow();
  await win.waitForFunction(() => window.fluorite && window.fluorite.current);
  await win.waitForTimeout(300);
  assert.ok(fs.readFileSync(guide, 'utf8').includes('내가 쓴 메모'));
  await win.evaluate(() => window.fluorite.runCommand('help:restore'));
  await win.waitForTimeout(600);
  assert.ok(fs.readFileSync(guide, 'utf8').includes('## 자동완성'));
  assert.ok(fs.readFileSync(path.join(root, 'Fluorite 문법 안내 (이전 판).md'), 'utf8').includes('내가 쓴 메모'));
  const ver = await win.evaluate(async () => window.fluoriteNative.version());
  assert.strictEqual(ver, require('../package.json').version);
  ok('직접 고친 안내 노트는 보존, “안내 노트 최신판으로 바꾸기” 명령은 (이전 판) 사본을 남김 · 버전 ' + ver);
  await app.close();

  console.log(errs.length ? 'PAGE ERRORS:\n' + errs.join('\n') : '  페이지 오류 없음');
  fs.rmSync(home, { recursive: true, force: true });
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
