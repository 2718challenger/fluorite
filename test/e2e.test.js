// 브라우저 종단 테스트 (Playwright 필요: npm i -D playwright && npx playwright install chromium)
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href);
  await p.waitForTimeout(300);
  const ok = (m) => console.log('  ✓ ' + m);
  const src = () => p.$eval('#src', t => t.value);

  // 1. 강조 레이어 정렬
  for (const name of ['Fluorite에 오신 것을 환영합니다', 'Fluorite 문법 안내', '형석']) {
    await p.evaluate(n => fluorite.open([...fluorite.files().keys()].find(k => k.endsWith(n + '.md'))), name);
    await p.waitForTimeout(100);
    const r = await p.evaluate(() => { const t = document.querySelector('#src'), h = document.querySelector('#hl');
      return { sh: t.scrollHeight, ch: t.clientHeight, hh: h.offsetHeight, lines: h.children.length, n: t.value.split('\n').length }; });
    assert.strictEqual(r.lines, r.n); assert.ok(r.sh <= r.ch + 1, JSON.stringify(r));
  }
  ok('강조 레이어 줄 수·높이가 원문과 일치');
  const st = await p.$eval('#status', s => ({ hidden: s.hidden, text: s.textContent, vis: s.getBoundingClientRect().height }));
  assert.ok(!st.hidden && st.vis > 0, JSON.stringify(st)); ok('상태 표시줄: ' + st.text);

  // 2. 새 노트 + 제목 + 목록 이어쓰기
  await p.evaluate(() => fluorite.open('Fluorite 문법 안내.md'));
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(100);
  await p.keyboard.type('테스트 노트'); await p.keyboard.press('Enter');
  await p.keyboard.type('- 하나'); await p.keyboard.press('Enter'); await p.keyboard.type('둘');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('1. 가'); await p.keyboard.press('Enter'); await p.keyboard.type('나');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('- [ ] 할 일'); await p.keyboard.press('Enter'); await p.keyboard.type('다음');
  assert.strictEqual(await src(), '- 하나\n- 둘\n1. 가\n2. 나\n- [ ] 할 일\n- [ ] 다음');
  assert.ok(await p.evaluate(() => fluorite.current === '테스트 노트.md'));
  ok('새 노트·제목 지정·목록/번호/할 일 이어쓰기와 빈 항목 종료');

  // 3. 서식 단축키 + 되돌리기
  await p.keyboard.press('Control+Enter');   // 할 일 체크
  assert.ok((await src()).endsWith('- [x] 다음'));
  await p.keyboard.press('End'); await p.keyboard.press('Shift+Home'); await p.keyboard.press('Control+Shift+H');
  assert.ok((await src()).endsWith('==- [x] 다음=='), await src());
  await p.keyboard.press('Control+Z');
  assert.ok((await src()).endsWith('- [x] 다음'), await src());
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('형석은 '); await p.keyboard.press('Control+U'); await p.keyboard.type('광물');
  await p.keyboard.press('End'); await p.keyboard.type(' '); await p.keyboard.press('Alt+R'); await p.keyboard.type('螢石');
  await p.keyboard.press('ArrowRight'); await p.keyboard.type('형석');
  const last = (await src()).split('\n').pop();
  assert.strictEqual(last, '형석은 ++광물++ {螢石|형석}');
  ok('Ctrl+Enter·Ctrl+Shift+H·Ctrl+Z·Ctrl+U·Alt+R 동작: ' + last);
  await p.waitForTimeout(250);
  const prev = await p.$eval('#preview', e => e.innerHTML);
  assert.ok(prev.includes('<u>광물</u>') && prev.includes('<ruby>螢石'), prev);
  ok('미리보기 반영');

  // 4. 미리보기 체크박스 클릭 → 원문 변경
  await p.click('#preview .task-list-item-checkbox >> nth=0');
  assert.ok((await src()).includes('- [x] 할 일')); ok('미리보기 체크박스로 원문 토글');

  // 5. 위키링크 → 새 노트, 백링크
  await p.click('#src'); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter');
  await p.keyboard.type('[[새 광물]] 참고');
  await p.waitForTimeout(250);
  const unresolved = await p.$eval('#preview a.internal-link', a => a.className);
  assert.ok(unresolved.includes('is-unresolved'));
  await p.click('#preview a.internal-link'); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => fluorite.current === '새 광물.md'));
  await p.click('[data-rtab="backlinks"]');
  const bl = await p.$eval('#rpane', e => e.textContent);
  assert.ok(bl.includes('테스트 노트'), bl); ok('없는 노트 링크 → 생성, 백링크 표시');

  // 6. 이름 바꾸기 → 링크 자동 수정
  await p.keyboard.press('F2'); await p.keyboard.type('형석 원석'); await p.keyboard.press('Enter');
  await p.waitForTimeout(200);
  const t = await p.evaluate(() => fluorite.files().get('테스트 노트.md').content);
  assert.ok(t.includes('[[형석 원석]] 참고'), t); ok('이름 바꾸기 시 다른 노트의 [[링크]] 자동 수정');

  // 7. 뒤로 가기, 빠른 전환기(초성), Ctrl+E
  await p.keyboard.press('Alt+ArrowLeft'); await p.waitForTimeout(100);
  assert.ok(await p.evaluate(() => fluorite.current === '테스트 노트.md')); ok('Alt+← 뒤로 가기');
  await p.keyboard.press('Control+O'); await p.keyboard.type('ㅁㅂㅇㄴ'); await p.waitForTimeout(80);
  const first = await p.$eval('#modal-list .suggestion', e => e.textContent);
  await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  assert.ok(await p.evaluate(() => fluorite.current === 'Fluorite 문법 안내.md'), first); ok('빠른 전환기 초성 검색 “ㅁㅂㅇㄴ” → ' + first);
  await p.keyboard.press('Control+E');
  assert.strictEqual(await p.$eval('#view', v => v.dataset.mode), 'read');
  await p.keyboard.press('Control+E');
  assert.strictEqual(await p.$eval('#view', v => v.dataset.mode), 'split'); ok('Ctrl+E 편집↔읽기');

  // 8. 명령 팔레트로 테마 전환
  const before = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.keyboard.press('Control+P'); await p.keyboard.type('테마'); await p.keyboard.press('Enter');
  assert.notStrictEqual(await p.evaluate(() => document.documentElement.dataset.theme), before); ok('명령 팔레트 → 테마 전환');

  // 9. 새로고침 후 유지
  await p.waitForTimeout(600);
  await p.reload(); await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => fluorite.files().has('형석 원석.md') && fluorite.files().get('테스트 노트.md').content.includes('{螢石|형석}')));
  ok('새로고침 후에도 노트 유지(브라우저 보관함)');

  // 10. 내보내기 HTML
  const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => fluorite.runCommand('export:html'))]);
  const path = await dl.path(); const html = require('fs').readFileSync(path, 'utf8');
  assert.ok(html.includes('<article class="markdown-preview">') && html.includes('<mark>')); ok('HTML 내보내기 (' + dl.suggestedFilename() + ')');

  // 11. 스크립트 삽입 차단
  await p.evaluate(() => fluorite.open('형석 원석.md'));
  await p.click('#src'); await p.keyboard.type('<img src=x onerror="window.__x=1"> [a](javascript:alert(1))');
  await p.waitForTimeout(300);
  assert.ok(!(await p.evaluate(() => window.__x)) && !(await p.$eval('#preview', e => e.innerHTML)).includes('onerror'));
  ok('미리보기 HTML 정화(onerror, javascript: 차단)');

  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
