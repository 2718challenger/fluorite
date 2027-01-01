// 파일 · 폴더 작업 종합 시험 – Windows 앱(Electron)이 실제 디스크에 만드는 결과와 앱의 파일 목록이 맞는지
//   노트/폴더 만들기 · 이름 바꾸기(대소문자 · / · 같은 이름) · 끌어서 옮기기(자기 안 · 같은 이름 · 맨 위) ·
//   지우기(빈 폴더 · 그림 · 다른 파일) · 휴지통에서 되살리기 · 바깥 변경 · 저장 전 이름 바꾸기 · 접힘 · 색
// 실행: xvfb-run -a node test/files.test.js
'use strict';
const { _electron: electron } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fluorite-files-'));
  const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOCUMENTS_DIR: path.join(home, 'Documents') });
  const launch = () => electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env });
  const ok = (m) => console.log('  ✓ ' + m);
  let app = await launch();
  let win = await app.firstWindow();
  const errs = [];
  win.on('pageerror', (e) => errs.push(e.message));
  win.on('dialog', (d) => d.accept());
  await win.waitForFunction(() => window.fluorite && window.fluorite.current);
  const root = path.join(await app.evaluate(({ app }) => app.getPath('documents')), 'Fluorite');

  // 디스크에 처음 모양을 만들고 창으로 돌아온다
  const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), data); };
  put('과목/수학.md', '# 수학\n![](그림.png)');
  put('과목/그림.png', PNG);
  put('과목/하위/깊은.md', '[[수학]]');
  put('과목2/b.md', 'b');
  put('루트.md', '[[과목/수학]] [b](과목/수학.md) ![[과목/그림.png]] [[과목2/b]]');
  put('첨부/사진.png', PNG);
  put('.obsidian/app.json', '{}');
  fs.mkdirSync(path.join(root, '빈 폴더'), { recursive: true });
  const refresh = async () => { await win.evaluate(() => window.dispatchEvent(new Event('focus'))); await win.waitForTimeout(500); };
  await refresh();

  const disk = () => {
    const out = [];
    const walk = (d, pre) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; if (e.isDirectory()) { out.push(pre + e.name + '/'); walk(path.join(d, e.name), pre + e.name + '/'); } else out.push(pre + e.name); } };
    walk(root, ''); return out.sort();
  };
  // 읽기 전에 앱이 미뤄 둔 저장을 마친다
  const read = async (rel) => { await win.evaluate(() => window.fluorite.flushAll()); try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch (e) { return null; } };
  // 앱 목록(접힌 폴더는 펼쳐서)과 디스크가 맞는지
  async function same(label) {
    await win.waitForTimeout(300);
    for (let k = 0; k < 30; k++) { const n = await win.$('#tree .tree-item.is-folder:not(.is-open)'); if (!n) break; await n.click(); await win.waitForTimeout(40); }
    const s = await win.evaluate(() => ({ files: [...window.fluorite.files().keys()].sort(), tree: [...document.querySelectorAll('#tree .tree-item.is-folder')].map((x) => x.dataset.folder + '/').sort() }));
    const d = disk();
    const notes = d.filter((x) => /\.md$/.test(x));
    const hasNote = (dir) => s.files.some((f) => f.startsWith(dir));
    const dirs = d.filter((x) => x.endsWith('/') && !(x === '첨부/' && !hasNote(x)));
    assert.deepStrictEqual(s.files, notes, label + ': 앱의 노트 = 디스크의 노트');
    assert.deepStrictEqual(s.tree, dirs, label + ': 앱 목록의 폴더 = 디스크의 폴더 (첨부 · 숨은 폴더 빼고)');
  }
  const ask = async (text) => { await win.waitForTimeout(150); await win.keyboard.press('Control+a'); await win.keyboard.type(text); await win.keyboard.press('Enter'); await win.waitForTimeout(700); };
  const menu = async (sel, item) => { await win.click(sel, { button: 'right' }); await win.waitForTimeout(100); await win.click('.menu-item:has-text("' + item + '")'); };
  const confirmYes = async () => { await win.waitForTimeout(200); await win.keyboard.press('Enter'); await win.waitForTimeout(900); };
  // 잘못 적으면 창이 닫히지 않고 칸 아래에 까닭이 나온다 → 읽고 Esc
  const refused = async () => { const t = await win.evaluate(() => (document.querySelector('#modal').hidden ? '' : document.querySelector('#modal-hint.is-bad').textContent)); await win.keyboard.press('Escape'); await win.waitForTimeout(200); return t; };
  const lastNotice = () => win.evaluate(() => [...document.querySelectorAll('.notice')].map((n) => n.textContent).slice(-1)[0] || '');

  await same('처음');
  ok('디스크의 노트 · 폴더(빈 폴더 포함)가 목록에, 숨은 폴더 · 그림만 든 첨부 폴더는 감춤');

  // 노트 이름 바꾸기 · 대소문자만 · 같은 이름
  await win.evaluate(() => window.fluorite.rename('과목/수학.md', '과목/수학 정리.md'));
  assert.strictEqual(await read('루트.md'), '[[과목/수학 정리]] [b](과목/수학%20정리.md) ![[과목/그림.png]] [[과목2/b]]');
  assert.strictEqual(await win.evaluate(() => window.fluorite.rename('과목2/b.md', '과목/수학 정리.md')), null, '같은 이름은 거절');
  assert.ok(await win.evaluate(() => window.fluorite.rename('과목2/b.md', '과목2/B.md')), '대소문자만 바꾸기');
  await same('노트 이름 바꾸기');
  assert.ok(fs.readdirSync(path.join(root, '과목2')).includes('B.md'), '디스크에도 B.md');
  ok('노트 이름 바꾸기(링크 고침) · 같은 이름 거절 · 대소문자만 바꾸기');

  // 폴더 이름 바꾸기: 그림 · 하위 폴더 함께, 이름이 앞부분만 같은 폴더는 그대로, 접힌 채로, / 는 하위 폴더로
  await win.click('.tree-item[data-folder="과목"]'); await win.waitForTimeout(100);       // 접기
  await menu('.tree-item[data-folder="과목"]', '폴더 이름 바꾸기'); await ask('과목들');
  assert.ok(await win.evaluate(() => !document.querySelector('.tree-item[data-folder="과목들"]').classList.contains('is-open')), '접힌 폴더는 이름을 바꿔도 접힌 채');
  assert.ok(fs.existsSync(path.join(root, '과목들', '그림.png')) && fs.existsSync(path.join(root, '과목들', '하위', '깊은.md')) && !fs.existsSync(path.join(root, '과목')), '그림 · 하위 폴더도 함께');
  assert.ok(fs.existsSync(path.join(root, '과목2', 'B.md')), '과목2 는 그대로');
  assert.strictEqual(await read('루트.md'), '[[과목들/수학 정리]] [b](과목들/수학%20정리.md) ![[과목들/그림.png]] [[과목2/B]]');
  await same('폴더 이름 바꾸기');
  await menu('.tree-item[data-folder="빈 폴더"]', '폴더 이름 바꾸기'); await ask('위/아래');
  assert.ok(fs.existsSync(path.join(root, '위', '아래')) && !fs.existsSync(path.join(root, '빈 폴더')), '빈 폴더 이름에 / → 하위 폴더로');
  await same('빈 폴더 이름 바꾸기 (/)');
  await menu('.tree-item[data-folder="과목들"]', '폴더 이름 바꾸기'); await ask('과목2');
  assert.ok(/같은 이름의 폴더/.test(await refused()) && fs.existsSync(path.join(root, '과목들')), '같은 이름 폴더는 거절');
  await menu('.tree-item[data-folder="과목들"]', '폴더 이름 바꾸기'); await ask('과목들/안');
  assert.ok(/자기 안으로/.test(await refused()) && fs.existsSync(path.join(root, '과목들', '수학 정리.md')), '자기 안으로는 거절');
  ok('폴더 이름 바꾸기: 그림 · 하위 폴더 함께, 비슷한 이름 폴더 · 링크 그대로, 접힌 채, 빈 폴더 · / 는 하위로, 같은 이름 · 자기 안 거절');

  // 끌어서 옮기기: 노트 → 폴더, 폴더 → 폴더, 자기 안 · 같은 이름 거절, 맨 위로
  await win.locator('.tree-item[data-path="루트.md"]').dragTo(win.locator('.tree-item[data-folder="위/아래"]')); await win.waitForTimeout(600);
  assert.ok(fs.existsSync(path.join(root, '위', '아래', '루트.md')), '노트를 폴더로');
  assert.strictEqual(await read('위/아래/루트.md'), '[[과목들/수학 정리]] [b](../../과목들/수학%20정리.md) ![[과목들/그림.png]] [[과목2/B]]', '옮긴 노트의 상대 링크');
  await win.locator('.tree-item[data-folder="과목2"]').dragTo(win.locator('.tree-item[data-folder="과목들"]')); await win.waitForTimeout(600);
  assert.ok(fs.existsSync(path.join(root, '과목들', '과목2', 'B.md')), '폴더를 폴더로');
  await win.locator('.tree-item[data-folder="과목들"]').dragTo(win.locator('.tree-item[data-folder="과목들/하위"]')); await win.waitForTimeout(600);
  assert.ok(fs.existsSync(path.join(root, '과목들', '하위', '깊은.md')) && !fs.existsSync(path.join(root, '과목들', '하위', '과목들')), '자기 안으로 끌기는 무시');
  await win.evaluate(() => window.fluorite.createFile('위/B.md', '다른 B')); await win.waitForTimeout(300);
  await win.locator('.tree-item[data-path="과목들/과목2/B.md"]').dragTo(win.locator('.tree-item[data-folder="위"]')); await win.waitForTimeout(500);
  assert.ok(/같은 이름의 노트/.test(await lastNotice()) && (await read('위/B.md')) === '다른 B', '같은 이름 노트가 있으면 옮기지 않음');
  const tree = await win.locator('#tree').boundingBox();
  await win.locator('.tree-item[data-path="위/B.md"]').dragTo(win.locator('#tree'), { targetPosition: { x: 40, y: tree.height - 8 } }); await win.waitForTimeout(600);
  assert.ok(fs.existsSync(path.join(root, 'B.md')) && fs.existsSync(path.join(root, '위')), '목록 빈 곳에 놓으면 맨 위로, 원래 폴더는 남음');
  await same('끌어서 옮기기');
  ok('끌어서 옮기기: 노트 · 폴더, 상대 링크 고침, 자기 안 · 같은 이름 거절, 맨 위로, 비게 된 폴더는 남음');

  // 저장 전에 이름 바꾸기
  await win.evaluate(() => { window.fluorite.open('B.md'); const v = window.fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: ' 고친 글' } }); });
  await win.evaluate(() => window.fluorite.rename('B.md', 'B2.md')); await win.waitForTimeout(700);
  assert.ok((await read('B2.md')) === '다른 B 고친 글' && (await read('B.md')) === null, '저장 전에 이름 바꿔도 고친 글이 새 파일로: ' + await read('B2.md'));
  ok('고친 직후(저장 전) 이름 바꾸기');

  // 폴더 지우기: 그림 · 하위 폴더 · 노트 → 노트는 휴지통, 그림은 Windows 휴지통, 폴더째 사라짐
  await menu('.tree-item[data-folder="과목들"]', '폴더 삭제'); await confirmYes();
  assert.ok(!fs.existsSync(path.join(root, '과목들')), '그림이 든 폴더도 지워짐: ' + JSON.stringify(disk()));
  await same('폴더 지우기');
  // 다른 파일(문서)이 든 폴더: 노트 · 그림은 지우고 폴더는 남김
  put('섞임/노트.md', '노트'); put('섞임/그림.png', PNG); put('섞임/보고서.hwp', 'HWP'); await refresh();
  await menu('.tree-item[data-folder="섞임"]', '폴더 삭제'); await confirmYes();
  assert.deepStrictEqual(fs.readdirSync(path.join(root, '섞임')), ['보고서.hwp'], '다른 파일만 남음');
  assert.ok(/다른 파일 1개/.test(await lastNotice()), '알림: ' + await lastNotice());
  await same('다른 파일이 든 폴더 지우기');
  // 빈 폴더 지우기
  await menu('.tree-item[data-folder="위/아래"]', '폴더 삭제'); await confirmYes();
  assert.ok(!fs.existsSync(path.join(root, '위', '아래')) && fs.existsSync(path.join(root, '위')), '빈 폴더 지우기');
  await same('빈 폴더 지우기');
  ok('폴더 지우기: 그림이 든 폴더는 통째로, 다른 파일이 있으면 폴더는 남기고 알림, 빈 폴더');

  // 휴지통에서 되살리기 – 지운 폴더 안의 노트
  await win.evaluate(async () => { const l = await window.fluorite.trash.list(); const r = l.find((x) => x.path.endsWith('깊은.md')); await window.fluorite.trash.restore(r); });
  await win.waitForTimeout(500);
  assert.ok(fs.existsSync(path.join(root, '과목들', '하위', '깊은.md')), '지운 폴더를 다시 만들어 되살림');
  await same('되살리기');
  ok('휴지통에서 되살리기 (지운 폴더도 다시)');

  // 바깥에서 바꾼 폴더 · 노트
  fs.renameSync(path.join(root, '과목들'), path.join(root, '바깥에서 바꾼 이름'));
  fs.mkdirSync(path.join(root, '바깥 빈 폴더'));
  await refresh(); await win.waitForTimeout(3200); await refresh();
  await same('바깥 변경');
  ok('탐색기에서 폴더 이름을 바꾸거나 만들면 창으로 돌아올 때 반영');

  // 일상적인 흐름 – 화면의 단추 · 제목 칸 · 링크 · 끌기 그대로
  {
    await win.evaluate(() => window.fluorite.createFile('일상/시작.md', '[[없던 노트]] [[다른곳/새 노트]]')); await win.waitForTimeout(300);
    await win.evaluate(() => window.fluorite.open('일상/시작.md')); await win.waitForTimeout(200);
    // 새 노트 단추 → 제목 → Enter: 지금 노트와 같은 폴더에, 디스크에도 그 이름으로
    await win.click('[data-cmd="note:new"].icon-btn'); await win.waitForTimeout(300);
    assert.strictEqual(await win.evaluate(() => document.activeElement.id), 'title', '새 노트는 제목 칸에 커서');
    await win.keyboard.type('오늘 할 일'); await win.keyboard.press('Enter'); await win.waitForTimeout(600);
    assert.ok(fs.existsSync(path.join(root, '일상', '오늘 할 일.md')) && !fs.existsSync(path.join(root, '일상', '제목 없음.md')), '새 노트 → 제목: ' + JSON.stringify(disk().filter((x) => x.startsWith('일상'))));
    // 제목에 / → 하위 폴더로
    await win.keyboard.press('F2'); await win.waitForTimeout(150); await win.keyboard.press('Control+a'); await win.keyboard.type('할일/오늘'); await win.keyboard.press('Enter'); await win.waitForTimeout(600);
    assert.ok(fs.existsSync(path.join(root, '일상', '할일', '오늘.md')), '제목의 / 는 하위 폴더로');
    // 제목을 고치다 바로 다른 노트를 누르면 그 노트가 열린다
    await win.keyboard.press('F2'); await win.waitForTimeout(150); await win.keyboard.press('Control+a'); await win.keyboard.type('오늘 정리');
    await win.click('.tree-item[data-path="일상/시작.md"]'); await win.waitForTimeout(600);
    assert.strictEqual(await win.evaluate(() => window.fluorite.current), '일상/시작.md', '고치던 제목은 저장하고, 누른 노트가 열림');
    assert.ok(fs.existsSync(path.join(root, '일상', '할일', '오늘 정리.md')), '고치던 제목도 저장');
    // 새 폴더 단추 → 빈 폴더 (노트를 만들지 않음)
    await win.click('[data-cmd="folder:new"]'); await win.waitForTimeout(200); await win.keyboard.type('빈 새 폴더'); await win.keyboard.press('Enter'); await win.waitForTimeout(600);
    assert.ok(fs.existsSync(path.join(root, '빈 새 폴더')) && fs.readdirSync(path.join(root, '빈 새 폴더')).length === 0, '새 폴더는 빈 폴더');
    assert.ok(await win.evaluate(() => !!document.querySelector('.tree-item.is-folder[data-folder="빈 새 폴더"]')), '목록에도');
    // 없는 링크를 누르면 지금 노트와 같은 폴더에 (폴더를 적은 링크는 그 경로)
    await win.evaluate(() => { window.fluorite.open('일상/시작.md'); window.fluorite.runCommand('view:read'); }); await win.waitForTimeout(400);
    await win.click('#preview a.internal-link[data-href="없던 노트"]'); await win.waitForTimeout(600);
    assert.ok(fs.existsSync(path.join(root, '일상', '없던 노트.md')), '없는 링크 → 같은 폴더에 새 노트');
    await win.evaluate(() => { window.fluorite.open('일상/시작.md'); window.fluorite.runCommand('view:read'); }); await win.waitForTimeout(400);
    await win.click('#preview a.internal-link[data-href="다른곳/새 노트"]'); await win.waitForTimeout(600);
    assert.ok(fs.existsSync(path.join(root, '다른곳', '새 노트.md')), '[[폴더/노트]] → 그 폴더에');
    await win.evaluate(() => window.fluorite.runCommand('view:edit'));
    // 접힌 폴더로 끌어 옮기면 폴더가 펼쳐져 옮긴 노트가 보임
    await win.click('.tree-item[data-folder="일상"]'); await win.waitForTimeout(150);
    if (await win.evaluate(() => document.querySelector('.tree-item[data-folder="일상"]').classList.contains('is-open'))) { await win.click('.tree-item[data-folder="일상"]'); await win.waitForTimeout(150); }
    await win.locator('.tree-item[data-path="다른곳/새 노트.md"]').dragTo(win.locator('.tree-item[data-folder="일상"]')); await win.waitForTimeout(600);
    assert.ok(await win.evaluate(() => { const n = document.querySelector('.tree-item[data-path="일상/새 노트.md"]'); return !!n && n.offsetParent !== null; }), '접힌 폴더로 옮긴 노트가 보임');
    await same('일상적인 흐름');
    ok('일상: 새 노트 단추 → 제목, 제목의 / 는 하위 폴더로, 제목 고치다 다른 노트 누르기, 새 폴더는 빈 폴더, 없는 링크는 같은 폴더에, 접힌 폴더로 옮기면 펼침');
  }

  // 다시 켜도 같은 목록
  await app.close();
  app = await launch(); win = await app.firstWindow(); win.on('pageerror', (e) => errs.push(e.message));
  await win.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0); await win.waitForTimeout(500);
  await same('다시 켜기');
  ok('다시 켜도 같은 목록');

  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await app.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
