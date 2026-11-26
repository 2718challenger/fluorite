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
  const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOCUMENTS_DIR: path.join(home, 'Documents') });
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

  // 바깥 프로그램에서 고친 내용 반영
  fs.writeFileSync(path.join(root, '바깥에서 만든 노트.md'), '# 바깥\n');
  await win.evaluate(() => window.dispatchEvent(new Event('focus')));
  await win.waitForTimeout(400);
  assert.ok(await win.evaluate(() => window.fluorite.files().has('바깥에서 만든 노트.md')));
  ok('다른 프로그램에서 만든 파일을 창으로 돌아올 때 반영');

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
  ok('다시 실행하면 같은 보관함·탭·노트로 열림');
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
