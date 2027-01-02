// 브라우저 종단 테스트 (Playwright 필요: npm i -D playwright && npx playwright install chromium)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const url = require('url');

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url.pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  const ok = (m) => console.log('  ✓ ' + m);
  const src = () => p.evaluate(() => fluorite.editor.getText());
  const content = (name) => p.evaluate((n) => fluorite.files().get(n).content, name);
  const cur = () => p.evaluate(() => fluorite.current);

  // 1. 라이브 프리뷰: 줄마다 바로 그려짐
  await p.evaluate(() => fluorite.open('Fluorite 문법 안내.md'));
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.setViewportSize({ width: 1440, height: 6000 });   // 편집기는 보이는 부분만 그리므로 화면을 크게
  await p.waitForTimeout(800);
  const live = await p.evaluate(() => ({
    h: document.querySelectorAll('.cm-line.cm-fl-h2').length,
    hashVisible: Array.from(document.querySelectorAll('.cm-line.cm-fl-h2')).some((l) => l.textContent.startsWith('##')),
    mark: document.querySelectorAll('.cm-fl-mark').length,
    label: Array.from(document.querySelectorAll('.cm-fl-code-lang')).map((x) => x.textContent),
    tok: document.querySelectorAll('.cm-fl-codeblock .tok-keyword, .cm-fl-codeblock .tok-number').length,
    callout: document.querySelectorAll('.cm-fl-callout-title-widget').length,
    katex: document.querySelectorAll('.cm-content .katex').length,
    ruby: document.querySelectorAll('.cm-content ruby').length
  }));
  assert.ok(live.h > 0 && !live.hashVisible, JSON.stringify(live));
  assert.ok(live.mark > 0 && live.callout >= 3 && live.katex >= 2 && live.ruby >= 1, JSON.stringify(live));
  assert.deepStrictEqual(live.label.slice(0, 2), ['Python', 'C++']);
  assert.ok(live.tok > 0, '코드 색');
  await p.setViewportSize({ width: 1440, height: 900 });
  ok('라이브 프리뷰: 제목 # 숨김, 형광펜·콜아웃·수식·루비 렌더, 코드 블록 언어 이름(Python, C++)과 색');

  // 커서가 있는 줄만 원문으로
  await p.evaluate(() => { const v = fluorite.editor.view; const line = v.state.doc.line(3); v.focus(); v.dispatch({ selection: { anchor: line.from } }); });
  await p.waitForTimeout(150);
  const shown = await p.evaluate(() => document.querySelector('.cm-activeLine, .cm-line.cm-fl-h2') && Array.from(document.querySelectorAll('.cm-line')).some((l) => l.textContent.startsWith('## Obsidian')));
  assert.ok(shown, '커서 줄의 ## 가 보여야 한다');
  ok('커서가 있는 줄은 마크다운 원문(## …)으로 보임');

  // 2. 새 노트 + 목록 이어쓰기
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(150);
  await p.keyboard.type('테스트 노트'); await p.keyboard.press('Enter');
  await p.keyboard.type('- 하나'); await p.keyboard.press('Enter'); await p.keyboard.type('둘');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('1. 가'); await p.keyboard.press('Enter'); await p.keyboard.type('나');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('- [ ] 할 일'); await p.keyboard.press('Enter'); await p.keyboard.type('다음');
  const t2 = await src();
  assert.ok(/^- 하나\n- 둘\n\n?1\. 가\n2\. 나\n\n?- \[ \] 할 일\n- \[ \] 다음$/.test(t2), JSON.stringify(t2));
  assert.strictEqual(await cur(), '테스트 노트.md');
  ok('새 노트·제목·목록/번호/할 일 이어쓰기');

  // 3. 서식 단축키 + 되돌리기
  await p.keyboard.press('Control+Enter');
  assert.ok((await src()).endsWith('- [x] 다음'), await src());
  await p.keyboard.press('Shift+Home'); await p.keyboard.press('Control+Shift+H');
  assert.ok(/==.*다음==$/.test(await src()), await src());
  await p.keyboard.press('Control+Z');
  assert.ok((await src()).endsWith('- [x] 다음'), await src());
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('형석은 '); await p.keyboard.press('Control+U'); await p.keyboard.type('광물');
  await p.keyboard.press('End'); await p.keyboard.type(' '); await p.keyboard.press('Alt+R'); await p.keyboard.type('螢石');
  await p.keyboard.press('ArrowRight'); await p.keyboard.type('형석');
  const last = (await src()).split('\n').pop();
  assert.strictEqual(last, '형석은 ++광물++ {螢石|형석}');
  ok('Ctrl+Enter·Ctrl+Shift+H·Ctrl+Z·Ctrl+U·Alt+R: ' + last);
  await p.waitForTimeout(700);
  assert.strictEqual(await content('테스트 노트.md'), await src());
  ok('편집 내용이 노트에 저장');

  // 4. 편집기 안 체크박스 위젯 클릭
  await p.keyboard.press('Control+Home');
  await p.evaluate(() => fluorite.editor.view.contentDOM.blur());
  await p.waitForTimeout(100);
  const boxes = await p.$$('.cm-fl-checkbox');
  assert.ok(boxes.length >= 2);
  await boxes[0].dispatchEvent('mousedown');
  await p.waitForTimeout(100);
  assert.ok((await src()).includes('- [x] 할 일'), await src());
  ok('라이브 프리뷰의 체크박스를 눌러 할 일 완료');

  // 5. 분할 보기: 미리보기 체크박스, 위키링크 → 새 노트 / 백링크
  await p.evaluate(() => fluorite.runCommand('view:split'));
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.keyboard.press('Enter'); await p.keyboard.type('[[새 광물]] 참고 #광물');
  await p.waitForTimeout(400);
  await p.click('#preview .task-list-item-checkbox >> nth=0');
  assert.ok((await src()).includes('- [ ] 할 일'), await src());
  ok('미리보기 체크박스로 원문 토글');
  assert.ok((await p.$eval('#preview a.internal-link', (a) => a.className)).includes('is-unresolved'));
  await p.click('#preview a.internal-link'); await p.waitForTimeout(200);
  assert.strictEqual(await cur(), '새 광물.md');
  await p.click('[data-rtab="backlinks"]');
  assert.ok((await p.$eval('#rpane', (e) => e.textContent)).includes('테스트 노트'));
  ok('없는 노트 링크 → 생성, 백링크 표시');

  // 6. 이름 바꾸기 → 링크 자동 수정
  await p.keyboard.press('F2'); await p.keyboard.type('형석 원석'); await p.keyboard.press('Enter');
  await p.waitForTimeout(200);
  assert.ok((await content('테스트 노트.md')).includes('[[형석 원석]] 참고'));
  ok('이름 바꾸기 시 다른 노트의 [[링크]] 자동 수정');

  // 7. 탭
  await p.keyboard.press('Alt+ArrowLeft'); await p.waitForTimeout(100);
  assert.strictEqual(await cur(), '테스트 노트.md');
  ok('Alt+← 뒤로 가기 (탭마다 기록)');
  await p.click('.tree-item[data-path="Fluorite 문법 안내.md"]', { modifiers: ['Control'] });
  await p.waitForTimeout(200);
  let tabsNow = await p.evaluate(() => fluorite.tabs);
  assert.deepStrictEqual(tabsNow, ['테스트 노트.md', 'Fluorite 문법 안내.md']);
  assert.strictEqual(await p.$$eval('.tab', (t) => t.length), 2);
  await p.click('.tab[data-tab="0"]'); await p.waitForTimeout(150);
  assert.strictEqual(await cur(), '테스트 노트.md');
  assert.ok((await src()).includes('[[형석 원석]]'));
  await p.keyboard.press('Alt+T'); await p.waitForTimeout(100);
  assert.deepStrictEqual(await p.evaluate(() => fluorite.tabs), ['테스트 노트.md', null, 'Fluorite 문법 안내.md']);
  assert.ok(await p.$eval('#view', (v) => v.classList.contains('is-empty')));
  await p.keyboard.press('Alt+W'); await p.waitForTimeout(100);
  assert.strictEqual((await p.evaluate(() => fluorite.tabs)).length, 2);
  await p.click('.tab[data-tab="1"] .tab-close'); await p.waitForTimeout(100);
  assert.deepStrictEqual(await p.evaluate(() => fluorite.tabs), ['테스트 노트.md']);
  ok('탭: Ctrl+클릭으로 새 탭, 탭 전환, 새 탭(Alt+T), 닫기(Alt+W, × 단추)');

  // 8. 빠른 전환기(초성) · Ctrl+E · 명령 팔레트
  await p.keyboard.press('Control+O'); await p.keyboard.type('ㅁㅂㅇㄴ'); await p.waitForTimeout(80);
  await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  assert.strictEqual(await cur(), 'Fluorite 문법 안내.md');
  ok('빠른 전환기 초성 검색 “ㅁㅂㅇㄴ”');
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.keyboard.press('Control+E');
  assert.strictEqual(await p.$eval('#view', (v) => v.dataset.mode), 'read');
  await p.keyboard.press('Control+E');
  assert.strictEqual(await p.$eval('#view', (v) => v.dataset.mode), 'edit');
  ok('Ctrl+E 편집↔읽기');
  const before = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.keyboard.press('Control+P'); await p.keyboard.type('테마'); await p.keyboard.press('Enter');
  assert.notStrictEqual(await p.evaluate(() => document.documentElement.dataset.theme), before);
  ok('명령 팔레트 → 테마 전환');

  // 9. 읽기 보기: 코드 색·콜아웃·태그
  await p.evaluate(() => fluorite.runCommand('view:read'));
  await p.waitForTimeout(800);
  const read = await p.evaluate(() => ({
    label: document.querySelector('#preview .fl-code-lang').textContent,
    tok: document.querySelectorAll('#preview .fl-code .tok-keyword, #preview .fl-code .tok-number').length,
    callouts: document.querySelectorAll('#preview .callout').length,
    tags: document.querySelectorAll('#preview a.tag').length,
    comment: document.querySelector('#preview').textContent.includes('여기에 주석이 있습니다'),
    embed: document.querySelectorAll('#preview .markdown-embed').length
  }));
  assert.ok(read.label === 'Python' && read.tok > 0 && read.callouts >= 3 && read.tags >= 2 && !read.comment && read.embed === 1, JSON.stringify(read));
  ok('읽기 보기: 코드 언어 이름·색, 콜아웃, 태그, 주석 숨김, 노트 임베드');
  await p.click('#preview a.tag'); await p.waitForTimeout(100);
  assert.ok((await p.$$eval('#modal-list .suggestion', (s) => s.length)) >= 1);
  await p.keyboard.press('Escape');
  ok('태그를 누르면 같은 태그가 있는 노트 목록');

  // 9-1. 자동완성
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(150);
  await p.keyboard.type('자동완성'); await p.keyboard.press('Enter');
  const pick = async (typed, expectLabel) => {
    await p.keyboard.type(typed);
    await p.waitForSelector('.cm-tooltip-autocomplete li', { timeout: 3000 });
    const labels = await p.$$eval('.cm-tooltip-autocomplete li', (li) => li.map((x) => x.querySelector('.cm-completionLabel').textContent));
    assert.ok(labels[0] === expectLabel, typed + ' → ' + JSON.stringify(labels.slice(0, 5)));
    await p.keyboard.press('Enter');
    await p.waitForTimeout(80);
  };
  await pick('[[ㅁㅂㅇㄴ', 'Fluorite 문법 안내');
  let line = () => p.evaluate(() => { const v = fluorite.editor.view; return v.state.doc.lineAt(v.state.selection.main.head).text; });
  assert.strictEqual(await line(), '[[Fluorite 문법 안내]]');
  ok('[[ + 초성 → 노트 이름 자동완성 (괄호 자동 닫힘)');
  await p.keyboard.press('End'); await p.keyboard.press('Enter');
  await pick('[[Fluorite 문법 안내#콜아', '콜아웃');
  assert.strictEqual(await line(), '[[Fluorite 문법 안내#콜아웃]]');
  ok('[[노트# → 제목 자동완성');
  await p.keyboard.press('End'); await p.keyboard.press('Enter');
  await pick('#과', '과제');
  assert.strictEqual(await line(), '#과제');
  ok('#태 → 태그 자동완성');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await pick('> [!wa', 'warning');
  assert.strictEqual(await line(), '> [!warning] ');
  ok('> [! → 콜아웃 종류 자동완성');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await pick('```py', 'python');
  assert.strictEqual(await line(), '```python');
  ok('``` → 코드 언어 자동완성');
  await p.keyboard.press('Enter'); await p.keyboard.type('x = 1'); await p.keyboard.press('Enter'); await p.keyboard.type('```');
  await p.keyboard.press('Escape'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('$');
  await pick('\\fr', '\\frac');
  await p.keyboard.type('1'); await p.keyboard.press('Tab'); await p.keyboard.type('2');
  assert.strictEqual(await line(), '$\\frac{1}{2}');
  ok('수식 안 \\fr → \\frac{분자}{분모} (Tab 으로 칸 이동)');
  await p.keyboard.press('End'); await p.keyboard.type('$'); await p.keyboard.press('Enter'); await p.keyboard.type('형광펜');
  await p.keyboard.press('Shift+Home');
  await p.keyboard.type('='); await p.keyboard.type('=');
  assert.strictEqual(await line(), '==형광펜==');
  ok('글자를 고르고 = 두 번 → ==형광펜== 으로 감싸기');

  // 10. 새로고침 후 노트·탭 유지
  await p.waitForTimeout(600);
  await p.reload();
  await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  assert.ok(await p.evaluate(() => fluorite.files().has('형석 원석.md') && fluorite.files().get('테스트 노트.md').content.includes('{螢石|형석}')));
  assert.deepStrictEqual(await p.evaluate(() => fluorite.tabs), ['자동완성.md']);
  ok('새로고침 후에도 노트와 탭 유지');

  // 11. HTML 내보내기 (코드 색 포함)
  const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => fluorite.runCommand('export:html'))]);
  const html = require('fs').readFileSync(await dl.path(), 'utf8');
  assert.ok(html.includes('<article class="markdown-preview">') && html.includes('tok-keyword') && html.includes('class="callout') && html.includes('katex'));
  ok('HTML 내보내기 (코드 색·콜아웃·수식 포함)');

  // 12. 스크립트 삽입 차단
  await p.evaluate(() => fluorite.open('형석 원석.md'));
  await p.evaluate(() => fluorite.runCommand('view:split'));
  await p.evaluate(() => fluorite.editor.focus());
  await p.keyboard.type('<img src=x onerror="window.__x=1"> [a](javascript:alert(1))');
  await p.waitForTimeout(400);
  assert.ok(!(await p.evaluate(() => window.__x)) && !(await p.$eval('#preview', (e) => e.innerHTML)).includes('onerror'));
  ok('미리보기 HTML 정화(onerror, javascript: 차단)');

  // 12-1. 중첩 콜아웃 · 형광펜 색 · HTML 렌더 (라이브 프리뷰)
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(150);
  await p.keyboard.type('렌더 검사'); await p.keyboard.press('Enter');
  await p.evaluate(() => {
    const v = fluorite.editor.view;
    v.dispatch({ changes: { from: 0, insert: ['> [!note]', '> > [!bug] 안쪽', '> > d', '', '=={red}빨강== =={파랑}파랑== =={#f80}주황==', '',
      '<span style="color: #44cf6e">초록</span> <kbd>K</kbd> H<sub>2</sub>O', '', '<details>', '<summary>상자</summary>', '', '안의 **글**', '', '</details>', '', '끝'].join('\n') } });
    v.contentDOM.blur();
  });
  await p.waitForTimeout(400);
  const lp = await p.evaluate(() => ({
    titles: Array.from(document.querySelectorAll('.cm-fl-callout-title-widget')).map((x) => x.textContent),
    inner: document.querySelectorAll('.cm-line.cm-fl-callout-n').length,
    hl: Array.from(document.querySelectorAll('.cm-fl-mark')).map((x) => x.className.replace('cm-fl-mark', '').trim() + ':' + x.textContent),
    html: document.querySelectorAll('.cm-fl-html span[style], .cm-fl-html kbd, .cm-fl-html sub').length,
    details: !!document.querySelector('.cm-fl-html-block details p strong'),
    raw: document.querySelector('.cm-content').textContent.includes('<details>')
  }));
  assert.deepStrictEqual(lp.titles, ['Note', '안쪽'], JSON.stringify(lp));
  assert.ok(lp.inner === 2, JSON.stringify(lp));
  assert.deepStrictEqual(lp.hl, ['hl-red:빨강', 'hl-blue:파랑', 'hl-custom:주황'], JSON.stringify(lp));
  assert.ok(lp.html >= 3 && lp.details && !lp.raw, JSON.stringify(lp));
  ok('라이브 프리뷰: 콜아웃 안 콜아웃, 형광펜 색(=={red}, =={파랑}, =={#f80}), 인라인 HTML, 여러 블록에 걸친 <details>');
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('<summary>') + 3 } }); });
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.querySelector('.cm-content').textContent.includes('<details>')));
  ok('커서를 HTML 안에 넣으면 원문이 보임');
  await p.evaluate(() => fluorite.runCommand('view:read'));
  await p.waitForTimeout(300);
  const rv = await p.evaluate(() => ({
    nested: !!document.querySelector('#preview .callout .callout-content .callout[data-callout="bug"]'),
    hl: document.querySelectorAll('#preview mark.hl-red, #preview mark.hl-blue, #preview mark.hl-custom').length,
    details: !!document.querySelector('#preview details > p strong')
  }));
  assert.ok(rv.nested && rv.hl === 3 && rv.details, JSON.stringify(rv));
  ok('읽기 보기도 같은 결과 (중첩 콜아웃, 색 형광펜, <details> 안 마크다운)');
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.keyboard.press('Enter'); await p.keyboard.type('색칠');
  await p.keyboard.press('Shift+Home');
  await p.keyboard.press('Control+Alt+H'); await p.waitForTimeout(100);
  await p.keyboard.type('보라'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  assert.ok((await src()).endsWith('=={purple}색칠=='), await src());
  ok('Ctrl+Alt+H 형광펜 색 고르기 → =={purple}…==');

  // 12-2. 회귀 테스트 – 문법 혼합 시험에서 찾은 버그
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(150);
  await p.keyboard.type('회귀'); await p.keyboard.press('Enter');
  await p.evaluate(() => {
    const v = fluorite.editor.view;
    v.dispatch({ changes: { from: 0, insert: ['> [!todo] 할 일', '> - [ ] 콜아웃 안', '> - [x] 끝남', '>', '> ```python', '> x = 1', '> ```', '>', '> > [!note]',
      '> > $$', '> > \\frac{1}{2}', '> > $$', '', '문단 ^b1', '', '[[#^b1]] \\U+0041 \\*별\\* [참조][r]', '', '[r]: https://commonmark.org'].join('\n') } });
    v.contentDOM.blur();
  });
  await p.waitForTimeout(400);
  const reg = await p.evaluate(() => ({
    text: document.querySelector('.cm-content').textContent,
    mathRaw: Array.from(document.querySelectorAll('.cm-fl-math-block')).map((m) => m.textContent).join(''),
    ref: Array.from(document.querySelectorAll('.cm-fl-link')).map((a) => a.dataset.flUrl)
  }));
  assert.ok(reg.text.includes('U+0041') && !reg.text.includes('\\U+0041') && reg.text.includes('*별*'), reg.text);
  assert.ok(!reg.mathRaw.includes('>'), '콜아웃 안 수식에 > 가 섞이면 안 된다: ' + reg.mathRaw);
  assert.deepStrictEqual(reg.ref, ['https://commonmark.org']);
  ok('라이브 프리뷰: \\U+ 그대로 표기, 이스케이프 글자, 콜아웃 안 수식 블록, 참조 링크');
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('끝남') } }); });
  await p.keyboard.press('Control+Enter');
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('새 할 일');
  const cl = await p.evaluate(() => fluorite.editor.getText().split('\n').slice(1, 4));
  assert.deepStrictEqual(cl, ['> - [ ] 콜아웃 안', '> - [ ] 끝남', '> - [ ] 새 할 일']);
  ok('콜아웃 안에서 Ctrl+Enter 할 일 전환·목록 이어쓰기');
  await p.evaluate(() => fluorite.runCommand('view:read'));
  await p.waitForTimeout(700);
  await p.click('#preview .callout .task-list-item-checkbox >> nth=0');
  await p.waitForTimeout(200);
  assert.ok((await p.evaluate(() => fluorite.files().get('회귀.md').content)).includes('> - [x] 콜아웃 안'));
  assert.ok(await p.$('#preview .callout .fl-code .tok-number'), '콜아웃 안 코드 색');
  ok('읽기 보기: 콜아웃 안 체크박스 클릭, 콜아웃 안 코드 블록 색');
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.waitForTimeout(150);
  await p.evaluate(() => { const a = Array.from(document.querySelectorAll('.cm-fl-wikilink')).find((x) => x.dataset.flHref === '#^b1'); a.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); });
  await p.waitForTimeout(300);
  assert.strictEqual(await p.evaluate(() => fluorite.editor.cursorLine()), await p.evaluate(() => fluorite.editor.getText().split('\n').findIndex((l) => l.startsWith('문단 ^b1'))));
  ok('[[#^블록]] 같은 노트 안 블록으로 이동');
  // 긴 노트 성능: 커서 이동이 문서 길이에 비례해 느려지지 않아야 한다
  const longDoc = Array.from({ length: 3000 }, (_, i) => (i % 10 === 0 ? '## 제목 ' + i : '줄 **' + i + '** =={red}색== [[링크]] $x^' + i + '$ {漢|한}')).join('\n');
  await p.evaluate((d) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: d } }); }, longDoc);
  await p.waitForTimeout(500);
  const ms = await p.evaluate(() => {
    const v = fluorite.editor.view; v.focus();
    const n = v.state.doc.length; const t = performance.now();
    for (let i = 0; i < 30; i++) v.dispatch({ selection: { anchor: Math.floor(n / 2) + i * 5 } });
    return (performance.now() - t) / 30;
  });
  assert.ok(ms < 40, '3000줄 노트에서 커서 이동 ' + ms.toFixed(1) + 'ms');
  ok('3000줄 노트에서도 커서 이동 ' + ms.toFixed(1) + 'ms');

  // 13. 설정
  await p.keyboard.press('Escape');
  await p.evaluate(() => fluorite.editor.view.contentDOM.blur());
  await p.keyboard.press('Control+Comma');
  assert.ok(await p.$eval('#settings', (x) => !x.hidden));
  await p.click('[data-section="editor"]');
  await p.click('.toggle[data-key="lineNumbers"]');
  await p.click('[data-section="input"]');
  await p.click('.toggle[data-key="autocomplete"]');
  await p.click('[data-section="appearance"]');
  await p.click('.swatch[title="형석 보라"]');
  assert.strictEqual(await p.evaluate(() => document.documentElement.style.getPropertyValue('--accent-h')), '262');
  await p.click('[data-section="fonts"]');
  await p.$eval('input[data-key="fontSize"]', (r) => { r.value = 20; r.dispatchEvent(new Event('input')); });
  assert.strictEqual(await p.evaluate(() => document.documentElement.style.getPropertyValue('--font-size')), '20px');
  await p.click('[data-section="files"]');
  await p.selectOption('select[data-key="newNoteLocation"]', 'root');
  // 모든 설정 칸: 이름·설명 칸이 입력칸에 눌려 한 글자 폭이 되지 않기 (여러 줄 입력칸은 아래로)
  for (const sec of await p.$$eval('.settings-nav-item[data-section]', (xs) => xs.map((x) => x.dataset.section))) {
    await p.click(`.settings-nav-item[data-section="${sec}"]`);
    const narrow = await p.$$eval('.settings-body .setting-item', (xs) => xs.filter((x) => x.offsetParent)
      .map((x) => [x.querySelector('.setting-info'), x.querySelector('.setting-name')]).filter(([i, n]) => i && n && n.textContent.length > 2 && i.getBoundingClientRect().width < 120)
      .map(([, n]) => n.textContent));
    assert.deepStrictEqual(narrow, [], `설정 ${sec}: 설명 칸이 좁게 눌림`);
    const leak = await p.$eval('.settings-body', (b) => { const out = [], w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (/^\s*(null|undefined|false|true|NaN|\[object.*)\s*$/.test(w.currentNode.data)) out.push(w.currentNode.data); return out; });
    assert.deepStrictEqual(leak, [], `설정 ${sec}: 값이 글자로 그대로 보임`);
  }
  await p.click('[data-section="links"]');
  const ex = await p.$eval('textarea[data-key="excluded"]', (t) => { const it = t.closest('.setting-item'), i = it.querySelector('.setting-info').getBoundingClientRect(), r = t.getBoundingClientRect(); return { below: r.top >= i.bottom - 1, wide: r.width > it.getBoundingClientRect().width * 0.9 }; });
  assert.ok(ex.below && ex.wide, '검색에서 뺄 폴더: 입력칸이 설명 아래 전체 폭');
  await p.click('[data-section="hotkeys"]');
  await p.fill('.hotkey-search', '굵게');
  await p.click('.hotkey-row .icon-btn[title="단축키 지정"]');
  await p.keyboard.press('Control+Shift+B');
  assert.ok((await p.$eval('.hotkey-row .hotkey-chip', (x) => x.textContent)).includes('Shift'));
  await p.keyboard.press('Escape');
  assert.ok(await p.$eval('#settings', (x) => x.hidden || x.classList.contains('is-closing')), 'Esc 로 바로 닫히기 시작');
  await p.waitForTimeout(200);                       // 닫히는 애니메이션(0.12초)
  assert.ok(await p.$eval('#settings', (x) => x.hidden));
  ok('설정 창(Ctrl+,): 편집기·모양·파일·단축키 항목 바꾸기');

  await p.evaluate(() => fluorite.open('광물 노트/형석.md'));
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.waitForTimeout(150);
  assert.ok(await p.$('.cm-lineNumbers'), '줄 번호');
  await p.keyboard.press('Alt+N'); await p.waitForTimeout(150);
  assert.strictEqual(await cur(), '제목 없음.md');
  await p.keyboard.press('Enter');
  await p.keyboard.type('굵은 글');
  await p.keyboard.press('Shift+Home'); await p.keyboard.press('Control+B');
  assert.strictEqual(await src(), '굵은 글', 'Ctrl+B 는 이제 아무 일도 하지 않아야 한다');
  await p.keyboard.press('Control+Shift+B');
  assert.strictEqual(await src(), '**굵은 글**');
  await p.keyboard.press('End'); await p.keyboard.type(' [[F');
  await p.waitForTimeout(300);
  assert.strictEqual(await p.$('.cm-tooltip-autocomplete'), null, '자동완성 꺼짐');
  ok('설정 적용: 줄 번호, 새 노트는 보관함 최상위, 굵게 단축키 Ctrl+Shift+B, 자동완성 끔');
  await p.waitForTimeout(600);
  await p.reload();
  await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.waitForTimeout(200);
  assert.ok(await p.$('.cm-lineNumbers') || (await p.evaluate(() => document.querySelector('#view').dataset.mode)) === 'read');
  assert.strictEqual(await p.evaluate(() => document.documentElement.style.getPropertyValue('--accent-h')), '262');
  ok('새로고침 후에도 설정 유지');

  // ---------- 1.5.0 새 기능 ----------
  await p.evaluate(async () => {
    await fluorite.createFile('검색/검색 대상.md', '# 검색 대상\n\n첫 줄\n여기에 형석광택 이라는 낱말이 있습니다.\n#광택태그\n');
    await fluorite.createFile('검색/다른 노트.md', '형석광택 이 아닌 형석 광택\n');
  });
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+F'); await p.waitForTimeout(150);
  assert.ok(await p.isVisible('#modal-input'), '검색 창');
  await p.keyboard.type('형석광택'); await p.waitForTimeout(250);
  const sres = await p.$$eval('#modal-list .suggestion', (n) => n.map((x) => x.textContent));
  assert.strictEqual(sres.length, 2, JSON.stringify(sres));
  assert.ok(sres.some((t) => /검색 대상/.test(t) && /4/.test(t)), JSON.stringify(sres));
  assert.ok(await p.$('#modal-list .s-hit'), '검색어 표시');
  // 정규식·태그·구절
  assert.strictEqual((await p.evaluate(() => fluorite.searchVault('/형석\\s광택/'))).length, 1);
  assert.strictEqual((await p.evaluate(() => fluorite.searchVault('tag:광택태그'))).length, 1);
  assert.strictEqual((await p.evaluate(() => fluorite.searchVault('"아닌 형석"'))).length, 1);
  assert.strictEqual((await p.evaluate(() => fluorite.searchVault('path:검색 형석광택'))).length, 2);
  const hitIdx = sres.findIndex((t) => /검색 대상/.test(t));
  await p.click('#modal-list .suggestion >> nth=' + hitIdx); await p.waitForTimeout(300);
  assert.strictEqual(await cur(), '검색/검색 대상.md');
  const lineNo = await p.evaluate(() => { const v = fluorite.editor.view; return v.state.doc.lineAt(v.state.selection.main.head).number; });
  assert.strictEqual(lineNo, 4, '찾은 줄로 이동');
  ok('보관함 전체 검색(Ctrl+Shift+F): 결과·줄 번호·강조, 정규식·tag:·"구절"·path:, 누르면 그 줄로 이동');
  // 결과 줄의 표시: 정규식 · 맥(NFD) 글 · & 가 든 글 · 긴 줄의 뒤쪽
  {
    const nfd = '가나다 한글'.normalize('NFD');
    await p.evaluate(async (nfd) => { await fluorite.createFile('검색/표시.md', 'R&D 와 amp 그리고 <b> 태그\n' + nfd + ' 은 맥에서 쓴 글\n' + '긴 줄 '.repeat(80) + '끝쪽낱말 뒤\n전화 010-1234-5678 번\n'); }, nfd);
    const hit = async (q) => { await p.evaluate(() => fluorite.runCommand('search:vault')); await p.fill('#modal-input', q); await p.waitForTimeout(250); const r = await p.$$eval('#modal-list .suggestion', (n) => n.filter((x) => x.querySelector('.s-title').textContent.startsWith('표시')).map((x) => [[...x.querySelectorAll('.s-hit')].map((h) => h.textContent), (x.querySelector('.s-note') || x).textContent])); await p.keyboard.press('Escape'); return r; };
    const amp = await hit('amp 표시'); assert.deepStrictEqual(amp[0][0], ['amp'], JSON.stringify(amp)); assert.ok(amp[0][1].includes('R&D 와 amp 그리고 <b> 태그'), '&amp; 가 깨지지 않는다: ' + amp[0][1]);
    assert.deepStrictEqual((await hit('한글 맥에서'))[0][0].map((x) => x.normalize('NFC')), ['한글', '맥에서'], 'NFD 글도 표시');
    const far = await hit('끝쪽낱말'); assert.ok(far[0][0][0] === '끝쪽낱말' && far[0][1].length < 200, '긴 줄은 맞은 곳 둘레만: ' + far[0][1]);
    assert.deepStrictEqual((await hit('/\\d{3}-\\d{4}-\\d{4}/'))[0][0], ['010-1234-5678'], '정규식으로 맞은 곳');
  }
  ok('검색 결과의 표시: 정규식 · NFD 글 · & 가 든 글 · 긴 줄');

  // 마크다운 링크 [글](노트.md) 이름 바꾸기
  await p.evaluate(async () => {
    await fluorite.createFile('링크/원본.md', '원본 노트\n');
    await fluorite.createFile('링크/가리키는 노트.md', '[원본](원본.md) 과 [제목](원본.md#제목) 그리고 [밖](https://x.org/원본.md)\n');
    await fluorite.createFile('다른 폴더 노트.md', '[원본](링크/%EC%9B%90%EB%B3%B8.md) [위키](<링크/원본.md>)\n');
    await fluorite.rename('링크/원본.md', '링크/하위/새 이름.md');
  });
  assert.strictEqual(await content('링크/가리키는 노트.md'), '[원본](하위/새%20이름.md) 과 [제목](하위/새%20이름.md#제목) 그리고 [밖](https://x.org/원본.md)\n');
  assert.strictEqual(await content('다른 폴더 노트.md'), '[원본](' + encodeURI('링크/하위/새 이름.md') + ') [위키](<링크/하위/새 이름.md>)\n', '원래 %인코딩이면 그대로 인코딩');
  // 링크를 가진 노트 자신이 옮겨지면 상대 경로를 다시 계산
  await p.evaluate(() => fluorite.rename('링크/가리키는 노트.md', '옮김/가리키는 노트.md'));
  assert.strictEqual(await content('옮김/가리키는 노트.md'), '[원본](../링크/하위/새%20이름.md) 과 [제목](../링크/하위/새%20이름.md#제목) 그리고 [밖](https://x.org/원본.md)\n');
  ok('이름 바꾸기·옮기기 때 [글](노트.md) 링크의 상대 경로 고치기 (%인코딩, <>, #조각, 외부 주소는 그대로)');

  // 표 격자 편집 (Obsidian 식): 칸을 눌러 바로 고치기, Tab·Enter·화살표, 손잡이 메뉴·끌기, + 로 더하기, 붙여 넣기, 되돌리기
  await p.evaluate(async () => {
    await fluorite.createFile('표 격자.md', '위 글\n\n| 이름 | 값 |\n|---|---|\n| 나 | 2 |\n| 가 | 10 |\n| 다 | 1 |\n\n아래 글\n');
    fluorite.open('표 격자.md'); fluorite.runCommand('view:edit');
  });
  await p.waitForTimeout(300);
  const gsrc = () => p.evaluate(() => fluorite.editor.getText());
  const actCell = () => p.evaluate(() => { const a = document.activeElement; return a.classList.contains('cm-fl-tcell') ? a.dataset.r + ',' + a.dataset.c : a.className; });
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid td').length), 6, '격자');
  await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]');
  assert.strictEqual(await actCell(), '1,0');
  // Obsidian 모양: 머리줄 바탕 없음 · 굵기 600 · 왼쪽 정렬 · 칸 4px 8px · 고치는 칸은 본문 글꼴 + 둥근 강조색 테두리 · 손잡이 바탕 투명
  const look = await p.evaluate(() => {
    const th = document.querySelector('.cm-fl-tgrid th'), td = document.querySelector('.cm-fl-tgrid td.is-active'), ed = document.querySelector('.cm-fl-tcell.is-editing');
    const cs = getComputedStyle(th), after = getComputedStyle(td, '::after'), grip = getComputedStyle(document.querySelector('.cm-fl-tgrip.is-row'));
    return { bg: cs.backgroundColor, w: cs.fontWeight, align: cs.textAlign, pad: getComputedStyle(td).padding, mono: getComputedStyle(ed).fontFamily === getComputedStyle(document.querySelector('.cm-content')).fontFamily,
      ring: after.borderTopWidth + ' ' + after.borderTopLeftRadius, grip: grip.backgroundColor, svg: !!document.querySelector('.cm-fl-tgrip svg') && !!document.querySelector('.cm-fl-tadd svg') };
  });
  assert.deepStrictEqual(look, { bg: 'rgba(0, 0, 0, 0)', w: '600', align: 'start', pad: '4px 8px', mono: true, ring: '2px 4px', grip: look.grip, svg: true }, JSON.stringify(look));
  await p.keyboard.press('End'); await p.keyboard.type('라');
  assert.strictEqual(await gsrc(), '위 글\n\n| 이름 | 값 |\n|---|---|\n| 나라 | 2 |\n| 가 | 10 |\n| 다 | 1 |\n\n아래 글\n', '칸 안 입력은 그 칸만');
  await p.keyboard.press('Tab'); assert.strictEqual(await actCell(), '1,1');
  await p.keyboard.press('Shift+Tab'); assert.strictEqual(await actCell(), '1,0');
  await p.keyboard.press('Enter'); assert.strictEqual(await actCell(), '2,0', 'Enter → 아래 칸');
  await p.keyboard.press('ArrowUp'); assert.strictEqual(await actCell(), '1,0');
  await p.keyboard.type('a|b');                                    // 칸 안의 | 는 \| 로
  assert.ok((await gsrc()).includes('| 나라a\\|b | 2 |'), await gsrc());
  await p.keyboard.press('Control+z');
  assert.ok(!(await gsrc()).includes('a\\|b'), '되돌리기: ' + await gsrc());
  assert.strictEqual(await actCell(), '1,0', '되돌린 뒤에도 칸 편집');
  // 한글 조합 입력 (IME)
  const gcdp = await p.context().newCDPSession(p);
  await p.click('.cm-fl-tcell[data-r="3"][data-c="1"]');
  for (const t of ['ㅅ', '수', '숫']) await gcdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await gcdp.send('Input.insertText', { text: '숫' });
  assert.ok((await gsrc()).includes('| 다 | 1숫 |'), '한글 조합: ' + await gsrc());
  await p.keyboard.press('Backspace');
  // 마지막 칸 Tab → 새 행
  await p.keyboard.press('Tab'); await p.waitForTimeout(50);
  assert.strictEqual(await actCell(), '4,0', '마지막 칸 Tab → 새 행');
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid tbody tr').length), 4);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(50);
  // 열 손잡이 → 메뉴 → 오름차순 정렬 (숫자는 크기대로)
  await p.hover('.cm-fl-tcell[data-r="1"][data-c="1"]');
  let gb = await (await p.$('.cm-fl-tgrip.is-col')).boundingBox();
  await p.mouse.click(gb.x + gb.width / 2, gb.y + gb.height / 2); await p.waitForTimeout(120);
  const colMenu = await p.$$eval('#menu .menu-item', (l) => l.map((x) => x.textContent));
  assert.ok(['왼쪽에 열 넣기', '열 복제', '가운데 정렬', '오름차순 정렬 (가→하, 1→9)', '열 지우기'].every((t) => colMenu.includes(t)), colMenu.join('/'));
  await p.click('#menu .menu-item:has-text("오름차순")'); await p.waitForTimeout(120);
  assert.deepStrictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-fl-tgrid tbody tr td:nth-child(2)')).map((x) => x.textContent)), ['1', '2', '10']);
  // 행 손잡이 끌기: 마지막 행을 맨 위로
  await p.hover('.cm-fl-tcell[data-r="3"][data-c="0"]');
  gb = await (await p.$('.cm-fl-tgrip.is-row')).boundingBox();
  const top = await (await p.$('.cm-fl-tcell[data-r="1"][data-c="0"]')).boundingBox();
  await p.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await p.mouse.down();
  await p.mouse.move(gb.x + 4, top.y + 2, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(120);
  assert.deepStrictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-fl-tgrid tbody tr td:nth-child(2)')).map((x) => x.textContent)), ['10', '1', '2'], '행 끌어 옮기기');
  // 오른쪽 + 로 열 더하기 → 머리 칸에 바로 입력
  await p.hover('.cm-fl-tcell[data-r="1"][data-c="0"]');
  await p.click('.cm-fl-tadd.is-col'); await p.keyboard.type('메모');
  assert.strictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-fl-tgrid thead th')).map((x) => x.textContent).join(',')), '이름,값,메모');
  // 엑셀·한글 표 붙여 넣기 (탭으로 나뉜 줄)
  await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]');
  await p.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'A\tB\nC\tD\n'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForTimeout(80);
  assert.deepStrictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-fl-tgrid tbody tr')).slice(0, 2).map((r) => Array.from(r.children).slice(0, 2).map((x) => x.textContent).join(''))), ['AB', 'CD'], '붙여 넣기');
  // 오른쪽 클릭 → 행 지우기
  await p.click('.cm-fl-tcell[data-r="2"][data-c="0"]', { button: 'right' }); await p.waitForTimeout(100);
  await p.click('#menu .menu-item:has-text("행 지우기")'); await p.waitForTimeout(100);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid tbody tr').length), 2, '행 지우기');
  // Esc → 표 아래 줄, ↑ → 다시 표의 마지막 행
  await p.click('.cm-fl-tcell[data-r="1"][data-c="1"]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  assert.ok(await p.evaluate(() => fluorite.editor.view.hasFocus), 'Esc → 편집기');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(50);
  assert.strictEqual(await actCell(), '2,0', '↑ 로 표에 들어감');
  // 메뉴의 "마크다운 원문으로 고치기" → 원문과 도구 막대, "완료" → 다시 격자
  await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]', { button: 'right' }); await p.waitForTimeout(100);
  await p.click('#menu .menu-item:has-text("원문")'); await p.waitForTimeout(150);
  assert.deepStrictEqual(await p.evaluate(() => [document.querySelectorAll('.cm-fl-tgrid').length, document.querySelectorAll('.cm-fl-table-tools').length]), [0, 1], '원문 보기');
  await p.click('.cm-fl-table-tools button[data-op="done"]'); await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid').length), 1, '완료 → 격자');
  // 설정에서 끄면 예전처럼 (커서를 넣을 때 원문)
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="input"]');
  const tg = await p.$('.toggle[data-key="tableGrid"]');
  assert.ok(tg, '설정: 표 칸에서 바로 고치기');
  if (await tg.evaluate((x) => x.classList.contains('is-on'))) await tg.click();
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-tgrid').length), 0, '격자 끔');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="input"]');
  await p.click('.toggle[data-key="tableGrid"]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('표 격자 편집(Obsidian 식): 칸 바로 고치기 · Tab/Enter/↑ · | 이스케이프 · 되돌리기 · 한글 조합 · 손잡이 메뉴 정렬 · 끌어 옮기기 · + 열 · 붙여 넣기 · 오른쪽 클릭 · Esc/↑ · 원문 보기 · 설정');

  // 표와 각주 – 라이브 프리뷰와 읽기 보기
  await p.evaluate(async () => {
    await fluorite.createFile('표 각주.md', '머리말\n\n| 광물 | 굳기 |\n|---|:-:|\n| 형석 | ==4== |\n| 석영 | 7 |\n\n본문에 각주[^1] 와 이름 각주[^메모].\n\n[^1]: 첫 각주 **굵게**\n[^메모]: 이름 붙인 각주\n');
    fluorite.open('표 각주.md');
    fluorite.runCommand('view:edit');
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: 0 } }); v.focus(); });
  await p.waitForTimeout(200);
  const tl = await p.evaluate(() => ({
    table: document.querySelectorAll('.cm-fl-table table td').length,
    mark: document.querySelectorAll('.cm-fl-table table mark').length,
    center: (document.querySelector('.cm-fl-table th:nth-child(2)') || {}).style ? document.querySelector('.cm-fl-table th:nth-child(2)').style.textAlign : '',
    sup: Array.from(document.querySelectorAll('.cm-fl-footnote sup')).map((x) => x.textContent),
    def: document.querySelectorAll('.cm-line.cm-fl-footnote-def').length
  }));
  assert.deepStrictEqual([tl.table, tl.mark, tl.center, tl.sup, tl.def], [4, 1, 'center', ['1', '메모'], 2], JSON.stringify(tl));
  // 표 안에 커서를 넣으면 원문
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.line(5).from + 2 } }); });
  await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-table').length), 0);
  assert.ok(await p.evaluate(() => document.querySelectorAll('.cm-line.cm-fl-table-src').length) === 4);
  await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(200);
  const rd = await p.evaluate(() => ({
    td: document.querySelectorAll('#preview table td').length,
    refs: document.querySelectorAll('#preview sup.footnote-ref').length,
    items: Array.from(document.querySelectorAll('#preview .footnotes li')).map((x) => x.textContent.replace(/\s*↩︎?\s*$/, '').trim()),
    strong: !!document.querySelector('#preview .footnotes strong')
  }));
  assert.strictEqual(rd.td, 4); assert.strictEqual(rd.refs, 2); assert.ok(rd.strong);
  assert.ok(/첫 각주 굵게/.test(rd.items[0]) && /이름 붙인 각주/.test(rd.items[1]), JSON.stringify(rd));
  ok('표(정렬·안의 형광펜)와 각주[^1] [^이름] – 라이브 프리뷰 위젯, 커서를 넣으면 원문, 읽기 보기의 각주 목록');

  // 표 끄기
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="input"]');
  await p.click('.toggle[data-key="tables"]'); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('#preview table').length), 0, '표 끔');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="input"]');
  await p.click('.toggle[data-key="tables"]'); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('#preview table').length), 1, '표 다시 켬');
  ok('설정에서 표 끄고 켜기');

  // 그래프 보기
  const filesCount = await p.evaluate(() => fluorite.files().size);
  await p.keyboard.press('Control+Shift+G'); await p.waitForTimeout(600);
  const gi = await p.evaluate(() => ({ open: !!document.querySelector('.graph-view canvas'), count: document.querySelector('.graph-count').textContent, n: fluorite.graph.nodes.length }));
  assert.ok(gi.open && gi.n === filesCount, JSON.stringify(gi));
  await p.waitForTimeout(1500);
  await p.waitForTimeout(2500);          // 처음 자리 잡기(화면에 맞추기)가 끝나도록
  const gAt = await p.evaluate(() => {
    const g = fluorite.graph, n = g.nodes.find((x) => x.p === '광물 노트/형석.md');
    const r = document.querySelector('.graph-view canvas').getBoundingClientRect();
    return { x: r.left + g.view.x + n.x * g.view.k, y: r.top + g.view.y + n.y * g.view.k, p: n.p, inside: r };
  });
  const target = gAt.p;
  await p.mouse.click(gAt.x, gAt.y);
  await p.waitForTimeout(300);
  assert.strictEqual(await p.$('.graph-view'), null, '눌러서 닫힘');
  assert.strictEqual(await cur(), target);
  await p.keyboard.press('Control+Shift+G'); await p.waitForTimeout(200);
  await p.check('.graph-local'); await p.waitForTimeout(300);
  const local = await p.evaluate(() => fluorite.graph.nodes.map((n) => n.p).sort());
  assert.ok(local.includes('광물 노트/형석.md') && local.includes('Fluorite에 오신 것을 환영합니다.md') && !local.includes('표 각주.md'), JSON.stringify(local));
  await p.uncheck('.graph-local');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  assert.strictEqual(await p.$('.graph-view'), null, 'Esc 로 닫힘');
  ok('그래프 보기(Ctrl+Shift+G): 노트 ' + gi.n + '개, 점을 누르면 열림, “지금 노트 주변만”, Esc');

  // 글을 쓰던 중 제목을 고치려고 제목 근처를 누르면 커서가 글 끝으로 내려가던 문제
  await p.evaluate(async () => {
    await fluorite.createFile('제목 고치기.md', '첫 줄\n둘째 줄\n' + '본문\n'.repeat(30));
    fluorite.open('제목 고치기.md');
    fluorite.runCommand('view:edit');
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: 3 } }); });
  await p.keyboard.type('추가');
  const tb = await p.$eval('#title', (t) => { const r = t.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const state = () => p.evaluate(() => ({ active: document.activeElement.id || document.activeElement.className, head: fluorite.editor.view.state.selection.main.head, title: document.querySelector('#title').value, len: fluorite.editor.view.state.doc.length }));
  // 1) 제목 바로 위 여백
  await p.mouse.click(tb.x + 40, tb.y - 10); await p.waitForTimeout(80);
  let st = await state();
  assert.strictEqual(st.active, 'title', '제목 위 여백 → 제목: ' + JSON.stringify(st));
  await p.keyboard.type('X');
  assert.strictEqual((await state()).title, '제목 고치기X');
  await p.keyboard.press('Backspace');
  // 2) 제목 왼쪽 바깥 (읽기 폭 바깥 빈 곳)
  await p.evaluate(() => fluorite.editor.view.focus());
  await p.mouse.click(Math.max(2, tb.x - 20), tb.y + tb.h / 2); await p.waitForTimeout(80);
  st = await state();
  assert.strictEqual(st.active, 'title', '제목 왼쪽 → 제목: ' + JSON.stringify(st));
  await p.keyboard.type('앞');
  assert.strictEqual((await state()).title, '앞제목 고치기', '왼쪽을 누르면 제목 맨 앞');
  await p.keyboard.press('Backspace');
  // 3) 제목 글자를 직접 누르고 한글 입력, Enter → 편집기 첫 줄
  await p.mouse.click(tb.x + 30, tb.y + tb.h / 2); await p.waitForTimeout(80);
  assert.strictEqual((await state()).active, 'title');
  await p.keyboard.press('End'); await p.keyboard.insertText(' 새');
  st = await state();
  assert.ok(st.active === 'title' && st.title === '제목 고치기 새', JSON.stringify(st));
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  st = await state();
  assert.ok(st.head === 0 && /cm-content/.test(st.active), 'Enter → 글 맨 앞: ' + JSON.stringify(st));
  assert.strictEqual(await cur(), '제목 고치기 새.md');
  assert.ok((await content('제목 고치기 새.md')).startsWith('첫 줄추가\n'), '본문은 그대로');
  // 4) 글 옆 여백(오른쪽)을 누르면 그 줄 끝, 글 아래 빈 곳은 글 끝
  const line2 = await p.evaluate(() => { const v = fluorite.editor.view; const c = v.coordsAtPos(v.state.doc.line(2).from); const r = v.contentDOM.getBoundingClientRect(); return { y: (c.top + c.bottom) / 2, right: r.right }; });
  const paneR = await p.$eval('#editor-pane', (e) => e.getBoundingClientRect().right);
  if (paneR - line2.right > 30) {
    await p.mouse.click(line2.right + 15, line2.y); await p.waitForTimeout(80);
    st = await state();
    assert.strictEqual(st.head, await p.evaluate(() => fluorite.editor.view.state.doc.line(2).to), '옆 여백 → 그 줄 끝: ' + JSON.stringify(st));
  }
  ok('제목 근처를 누르면 제목을 고침 (위 여백·왼쪽 바깥·글자), 한글 입력·Enter 후 본문 맨 앞으로, 글 옆 여백은 그 줄로');

  // 표 줄 끝 Enter → 새 행, 빈 행에서 Enter → 표 끝
  await p.evaluate(async () => {
    await fluorite.createFile('표 입력.md', '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n');
    fluorite.open('표 입력.md'); fluorite.runCommand('view:edit');
  });
  await p.waitForTimeout(200);
  // (원문을 손으로 치는 중 – 표 안에 먼저 커서를 두어 원문을 편 뒤 줄 끝으로)
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.line(3).from + 3 } }); });
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('나'); await p.keyboard.press('Tab'); await p.keyboard.type('2');
  let tdoc = await src();
  assert.strictEqual(tdoc, '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n| 나 | 2 |\n');
  await p.keyboard.press('Tab'); await p.keyboard.type('다');           // 마지막 칸에서 Tab → 새 행
  await p.keyboard.press('Shift+Tab');   // 이전 행의 마지막 칸: 2 를 고른다
  assert.strictEqual(await p.evaluate(() => { const v = fluorite.editor.view; const r = v.state.selection.main; return v.state.sliceDoc(r.from, r.to); }), '2');
  await p.keyboard.type('22');
  assert.strictEqual(await src(), '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n| 나 | 22 |\n| 다 |  |\n');
  ok('표: 행 끝 Enter → 새 행, Tab/Shift+Tab → 다음·이전 칸(내용 선택), 마지막 칸 Tab → 새 행');
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n' }, selection: { anchor: v.state.doc.line(1).to } }); });
  await p.keyboard.press('Enter');                     // 머리 행에서 Enter → 구분 행 다음에 새 행
  tdoc = await src();
  assert.strictEqual(tdoc, '| 이름 | 값 |\n|---|---|\n|  |  |\n| 가 | 1 |\n');
  assert.strictEqual(await p.evaluate(() => fluorite.editor.view.state.selection.main.head), '| 이름 | 값 |\n|---|---|\n| '.length);
  await p.keyboard.press('End'); await p.keyboard.press('Enter');      // 빈 행에서 Enter → 그 행을 지우고 표를 끝냄
  assert.strictEqual(await src(), '| 이름 | 값 |\n|---|---|\n\n| 가 | 1 |\n');
  ok('표: 행 끝 Enter → 새 행 (머리 행이면 구분 행 다음), 빈 행에서 Enter → 표 끝내기');

  // 편집기 안 표의 [[링크]]를 누르면 열림, 정의 없는 [^각주]는 각주로 그리지 않음 + 각주 내용을 툴팁으로
  await p.evaluate(async () => {
    await fluorite.createFile('표 링크.md', '| 링크 |\n|---|\n| [[표 입력]] |\n\n정의 있음[^a] 정의 없음[^b]\n\n[^a]: 에이 내용\n');
    fluorite.open('표 링크.md');
  });
  await p.waitForTimeout(200);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.waitForTimeout(150);
  const fns = await p.evaluate(() => Array.from(document.querySelectorAll('.cm-fl-footnote sup')).map((s) => [s.textContent, s.title]));
  assert.deepStrictEqual(fns, [['a', '에이 내용']]);
  await p.click('.cm-fl-table a'); await p.waitForTimeout(250);
  assert.strictEqual(await cur(), '표 입력.md');
  ok('편집기 표 안 [[링크]] 누르면 열기, 정의 없는 [^b]는 각주로 그리지 않음, 각주 내용 툴팁');

  // 읽기 보기의 각주 링크: 주소를 바꾸지 않고 미리보기 안에서 이동
  await p.evaluate(async () => {
    await fluorite.createFile('긴 각주.md', '글[^1]\n\n' + '줄\n\n'.repeat(120) + '[^1]: 끝 각주\n');
    fluorite.open('긴 각주.md'); fluorite.runCommand('view:read');
  });
  await p.waitForTimeout(250);
  await p.click('#preview sup.footnote-ref a'); await p.waitForTimeout(800);
  const fj = await p.evaluate(() => ({ hash: location.hash, top: document.querySelector('#preview-pane').scrollTop, app: document.querySelector('#app').getBoundingClientRect().top }));
  assert.ok(fj.hash === '' && fj.top > 500 && fj.app === 0, JSON.stringify(fj));
  ok('읽기 보기 각주 링크 → 주소 바꾸지 않고 각주로 이동');

  // 제목: 금지 문자는 정리된 이름이 제목 칸에도, 점으로 시작하는 이름은 점을 뺌(숨김 파일 방지), 고치는 중 탭 이동하면 반영
  await p.evaluate(() => { fluorite.open('표 입력.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(150);
  await p.click('#title'); await p.keyboard.press('Control+A'); await p.keyboard.type('.숨김 a:b'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  assert.strictEqual(await cur(), '숨김 a b.md');
  assert.strictEqual(await p.$eval('#title', (t) => t.value), '숨김 a b');
  await p.evaluate(() => fluorite.runCommand('tab:new'));
  await p.evaluate(() => fluorite.open('긴 각주.md'));
  await p.evaluate(() => fluorite.runCommand('tab:prev'));
  await p.waitForTimeout(150);
  assert.strictEqual(await cur(), '숨김 a b.md');
  await p.click('#title'); await p.keyboard.press('End'); await p.keyboard.type(' 고침');
  await p.keyboard.press('Control+PageDown'); await p.waitForTimeout(250);   // 브라우저판 다음 탭 (데스크톱은 Ctrl+Tab)
  assert.ok(await p.evaluate(() => fluorite.files().has('숨김 a b 고침.md')), '고치던 제목이 반영되어야 한다');
  ok('제목: 금지 문자 정리 결과 표시, 앞의 점 제거, 고치던 중 다음 탭으로 가도 이름 반영');

  // 수식: 고치는 중에도 원문에 색, 아래에 결과를 바로 그림 (Obsidian 처럼)
  const mdoc = '$$E=mc^2$$\n\n$$\n\\frac{1}{2} % 주석\n$$\n\n글 $a^2$ 끝\n\n> [!note] 콜아웃\n> $$\n> \\sqrt{x}\n> $$\n';
  await p.evaluate(async (d) => { await fluorite.createFile('수식 편집.md', d); fluorite.open('수식 편집.md'); fluorite.runCommand('view:edit'); }, mdoc);
  await p.waitForTimeout(200);
  const at = async (needle, off = 0) => {
    await p.evaluate((pos) => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: pos } }); }, mdoc.indexOf(needle) + off);
    await p.waitForTimeout(120);
    return p.evaluate(() => ({
      prev: Array.from(document.querySelectorAll('.cm-fl-math-preview')).map((e) => (e.querySelector('annotation') || {}).textContent),
      tex: Array.from(new Set(Array.from(document.querySelectorAll('[class^=cm-fl-tex-]')).map((e) => e.className.replace('cm-fl-tex-', '')))).sort()
    }));
  };
  let mres = await at('mc');
  assert.deepStrictEqual(mres.prev, ['E=mc^2']);
  assert.deepStrictEqual(mres.tex, ['delim', 'num', 'op', 'script', 'var']);
  mres = await at('frac', 1);
  assert.deepStrictEqual(mres.prev, ['\\frac{1}{2} % 주석'.replace(' % 주석', ' % 주석')]);
  assert.ok(['brace', 'cmd', 'comment', 'delim', 'num'].every((k) => mres.tex.includes(k)), JSON.stringify(mres));
  mres = await at('a^2', 1);
  assert.deepStrictEqual(mres.prev, [], '인라인 수식은 원문만 (색은 칠함)');
  assert.ok(mres.tex.includes('var') && mres.tex.includes('delim'));
  mres = await at('sqrt', 1);
  assert.deepStrictEqual(mres.prev.map((x) => x.trim()), ['\\sqrt{x}'], '콜아웃 안: 줄 앞 > 는 수식에서 빠진다');
  // 고치면 미리보기가 바로 바뀜
  await p.keyboard.press('End'); await p.keyboard.type('+1');
  await p.waitForTimeout(120);
  assert.ok((await at('sqrt', 1)).prev[0].includes('\\sqrt{x}+1'));
  // 커서가 나가면 원래처럼 수식만
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.line(7).from + 1 } }); });
  await p.waitForTimeout(120);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cm-fl-math-preview').length), 0);
  assert.strictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-content .katex')).some((k) => />/.test(k.textContent))), false, '콜아웃 수식에 > 가 들어가지 않음');
  ok('수식 고치는 중: LaTeX 원문 색(명령·변수·숫자·괄호·주석), 아래에 결과를 바로 그림, 콜아웃 안 수식의 > 제거');

  // 탭을 옮겼다 돌아와도, Ctrl+E 로 보기를 바꿔도 편집하던 자리(커서 줄이 화면 위에서 떨어진 거리)가 그대로
  const posDoc = Array.from({ length: 160 }, (_, i) => {
    if (i % 17 === 5) return '> [!note] 콜아웃 ' + i + '\n> 안의 글 $x^2$\n';
    if (i % 23 === 7) return '$$\n\\frac{' + i + '}{2}\n$$\n';
    if (i % 29 === 11) return '| a | b |\n|---|---|\n| ' + i + ' | 2 |\n';
    return '본문 줄 ' + i + ' 입니다. 조금 길게 써서 줄이 바뀔 수도 있는 문장입니다. '.repeat(i % 3 + 1) + '\n';
  }).join('\n');
  await p.evaluate(async (d) => {
    await fluorite.createFile('위치 시험.md', d); await fluorite.createFile('위치 다른 노트.md', '다른 노트\n\n내용\n');
    fluorite.open('위치 시험.md'); fluorite.runCommand('view:edit');
  }, posDoc);
  await p.waitForTimeout(400);
  const curY = () => p.evaluate(() => { const v = fluorite.editor.view; const c = v.coordsAtPos(v.state.selection.main.head); return c ? Math.round(c.top - document.querySelector('#editor-pane').getBoundingClientRect().top) : null; });
  const curLine = () => p.evaluate(() => fluorite.editor.view.state.doc.lineAt(fluorite.editor.view.state.selection.main.head).text.slice(0, 20));
  await p.evaluate(() => { const v = fluorite.editor.view; const t = v.state.doc.toString(); const at = t.indexOf('본문 줄 120 '); v.focus(); v.dispatch({ selection: { anchor: at + 4 } }); fluorite.editor.scrollToLine(v.state.doc.lineAt(at).number - 1, false); });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); });
  const y0 = await curY(); const l0 = await curLine();
  assert.ok(y0 != null && y0 >= 0 && y0 < 800 && /본문 줄 120/.test(l0), 'y0=' + y0 + ' ' + l0);
  // (1) 다른 탭에서 편집하고 돌아오기
  await p.evaluate(() => fluorite.runCommand('tab:new'));
  await p.evaluate(() => fluorite.open('위치 다른 노트.md')); await p.waitForTimeout(200);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: v.state.doc.length, insert: '추가' } }); });
  await p.evaluate(() => fluorite.runCommand('tab:prev')); await p.waitForTimeout(700);
  const y1 = await curY(); const l1 = await curLine();
  assert.ok(/본문 줄 120/.test(l1) && y1 != null && Math.abs(y1 - y0) <= 2, '탭 복귀: y0=' + y0 + ' y1=' + y1 + ' ' + l1);
  // (2) Ctrl+E (편집 → 읽기 → 편집)
  await p.keyboard.press('Control+E'); await p.waitForTimeout(500);
  const readInfo = await p.evaluate(() => {
    const pane = document.querySelector('#preview-pane'), pr = pane.getBoundingClientRect();
    const hit = Array.from(document.querySelectorAll('#preview p')).find((e) => /본문 줄 120 /.test(e.textContent));
    return hit ? { off: Math.round(hit.getBoundingClientRect().top - pr.top), h: pr.height } : null;
  });
  assert.ok(readInfo && readInfo.off > -40 && readInfo.off < readInfo.h - 20, '읽기 보기에서 같은 줄이 화면 안: ' + JSON.stringify(readInfo));
  await p.keyboard.press('Control+E'); await p.waitForTimeout(700);
  const y2 = await curY();
  assert.ok(y2 != null && Math.abs(y2 - y0) <= 2, 'Ctrl+E 왕복: y0=' + y0 + ' y2=' + y2);
  await p.evaluate(() => fluorite.runCommand('tab:close')); await p.waitForTimeout(150);
  ok('편집 위치 유지: 다른 탭에서 편집하고 돌아와도, Ctrl+E 로 읽기 보기에 다녀와도 커서 줄이 화면에서 같은 자리 (' + y0 + 'px → ' + y1 + ' · ' + y2 + ')');

  // 보기를 오가거나 노트를 바꿨다 돌아와도 보던 글이 그대로: 맨 위에 걸린 글이 1px 안 (예전에는 오갈 때마다 12px 씩 밀리고, 긴 문단을 읽던 자리는 수백 px 튀었다)
  {
    const para = '긴 문단입니다. 줄이 여러 번 바뀌도록 길게 적습니다. '.repeat(24); let md = '---\ntags: 공부\n---\n\n# 첫 제목\n\n';
    for (let i = 1; i <= 6; i++) md += '## 제목 ' + i + '\n\n' + i + '째 ' + para + '\n\n- 목록 ' + i + '\n- 둘째 ' + i + '\n\n| 시간 | 할 일 ' + i + ' |\n|---|---|\n| 9:00 | 수학 ' + i + ' |\n| ~10:00 | 영어 ' + i + ' |\n\n```js\n' + [1, 2, 3, 4, 5, 6].map((k) => 'let a' + i + k + ' = 1;').join('\n') + '\n```\n\n$$\nx_' + i + '^2\n$$\n\n짧은 글 ' + i + '\n\n';
    await p.evaluate(async (t) => { await fluorite.createFile('자리.md', t); await fluorite.createFile('자리 짧은.md', '짧은 글\n'); fluorite.open('자리.md'); fluorite.runCommand('view:edit'); }, md); await p.waitForTimeout(250);
    const go = async (c) => { await p.evaluate((c) => (c.endsWith('.md') ? fluorite.open(c) : fluorite.runCommand(c)), c); await p.waitForTimeout(120); };
    const roll = async (sel, y) => { await p.evaluate(([s, y]) => { const e = document.querySelector(s); e.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); e.scrollTop = y; }, [sel, y]); await p.waitForTimeout(70); };
    const top = (sel) => p.evaluate((s) => { const t = document.querySelector(s).getBoundingClientRect().top; for (const e of document.querySelectorAll(s === '#preview-pane' ? '#preview > h1, #preview > h2, #preview > p, #preview li, #preview tr' : '#editor-pane .cm-line, #editor-pane tr')) { const r = e.getBoundingClientRect(), x = e.textContent.replace(/[\s•]+/g, ''); if (x && r.bottom > t + 4) return [x.slice(0, 14), r.top - t]; } return ['', 0]; }, sel);
    const bad = [], same = (k, a, b, by = 1) => { if (a[0] !== b[0] || Math.abs(a[1] - b[1]) > by) bad.push(k + ' ' + JSON.stringify(a) + ' → ' + JSON.stringify(b)); };
    for (const y of [40, 420, 1900]) {
      await go('view:edit'); await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 0 } })); await roll('#editor-pane', y); const a = await top('#editor-pane');
      await go('view:read'); const r = await top('#preview-pane'); if (y === 420) same('편집 → 읽기, 긴 문단 가운데', a, r, 30);
      await go('view:edit'); same('편집 → 읽기 → 편집 ' + y, a, await top('#editor-pane'));
      await go('자리 짧은.md'); assert.strictEqual(await p.evaluate(() => document.querySelector('#editor-pane').scrollTop), 0, '짧은 노트는 맨 위부터'); await go('자리.md'); same('편집: 다른 노트에 갔다 옴 ' + y, a, await top('#editor-pane'));
      await go('view:read'); await roll('#preview-pane', y); const b2 = await top('#preview-pane');
      await go('view:edit'); const e2 = await top('#editor-pane'); if (y === 420) same('읽기 → 편집, 긴 문단 가운데', b2, e2, 30);
      await go('view:read'); same('읽기 → 편집 → 읽기 ' + y, b2, await top('#preview-pane'));
      await go('자리 짧은.md'); await go('자리.md'); same('읽기: 다른 노트에 갔다 옴 ' + y, b2, await top('#preview-pane'));
      if (y === 420) { await go('자리 짧은.md'); await go('view:edit'); await go('자리.md'); same('읽던 노트를 편집 보기로 다시 엶', b2, await top('#editor-pane'), 30); }
    }
    // 나란히 보기에서는 굴리는 대로 긴 문단 안에서도 함께 움직인다
    await go('view:split'); await roll('#editor-pane', 420); const l = await top('#editor-pane'); assert.ok(/^1째/.test(l[0]) && l[1] < -30, '긴 문단 가운데 ' + l); same('나란히 보기', l, await top('#preview-pane'), 30);
    // 너비 · 글자 크기가 바뀌면 줄이 다시 나뉜다 – 긴 문단을 보던 자리(문단 안의 비율)가 그대로이고, 되돌리면 1px 안
    const part = (sel, key) => p.evaluate(([s, key]) => { const t = document.querySelector(s).getBoundingClientRect().top, e = [...document.querySelectorAll(s === '#preview-pane' ? '#preview > p' : '#editor-pane .cm-line')].find((x) => x.textContent.startsWith(key)), r = e && e.getBoundingClientRect(); return r ? Math.round(100 * (t - r.top) / r.height) : null; }, [sel, key]);
    const vp = p.viewportSize(), font = async (c) => { for (let i = 0; i < 4; i++) await p.evaluate((c) => fluorite.runCommand(c), c); };
    for (const [pane, mode] of [['#editor-pane', 'view:edit'], ['#preview-pane', 'view:read']]) {
      await go(mode); await roll(pane, 500); await p.waitForTimeout(250);            // 굴리기를 멈추고 0.15초 뒤에 자리를 적는다
      const a = await top(pane), pa = await part(pane, '1째');
      for (const [name, there, back] of [['창 좁게', () => p.setViewportSize({ width: 760, height: vp.height }), () => p.setViewportSize(vp)], ['글자 크게', () => font('app:font-up'), () => font('app:font-down')]]) {
        await there(); await p.waitForTimeout(300); const m = await part(pane, '1째'); if (m == null || Math.abs(m - pa) > 9) bad.push(name + ' ' + mode + ': 문단의 ' + pa + '% → ' + m + '%');
        await back(); await p.waitForTimeout(300); same(name + ' → 되돌림 ' + mode, a, await top(pane));
      }
    }
    // 그 뒤 손대지 않고 옮겨 간 자리(휴대폰의 뒤로 · 다른 창에서 연 결과)도 새로 적어 둔다 – 예전 자리로 끌려가지 않는다
    {
      const turn = async () => { await p.setViewportSize({ width: 760, height: vp.height }); await p.waitForTimeout(250); await p.setViewportSize(vp); await p.waitForTimeout(250); };
      await go('view:edit'); await roll('#editor-pane', 500); await p.waitForTimeout(250); await turn(); await p.waitForTimeout(1000);
      await p.evaluate(() => { document.querySelector('#editor-pane').scrollTop = 1900; }); await p.waitForTimeout(250); const far = await top('#editor-pane'); await turn(); same('손대지 않고 옮긴 자리', far, await top('#editor-pane'));
    }
    // 앱을 다시 켜면 보던 자리와 커서에서 이어진다
    for (const [pane, mode, y] of [['#preview-pane', 'view:read', 1500], ['#editor-pane', 'view:edit', 1900]]) {
      await go(mode); await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 900 } })); await roll(pane, y); const a = await top(pane);
      await p.reload(); await p.waitForFunction(() => window.fluorite && window.fluorite.current === '자리.md'); await p.waitForTimeout(500);
      same('다시 켬 ' + mode, a, await top(pane)); assert.strictEqual(await p.evaluate(() => fluorite.editor.view.state.selection.main.head), 900, '다시 켠 뒤의 커서');
    }
    await go('view:edit'); assert.deepStrictEqual(bad, [], '보던 자리');
    ok('보던 자리: 편집 ↔ 읽기를 오가거나 다른 노트에 갔다 와도, 창 너비 · 글자 크기를 바꾸거나 앱을 다시 켜도 맨 위의 글이 그대로, 나란히 보기는 긴 문단 안에서도 함께');
  }

  // ---------- 굴리기 · 누르기: 편집기가 아는 줄의 자리 = 화면에 그려진 자리 ----------
  {
    const guide = require('fs').readFileSync(path.join(__dirname, '..', 'Fluorite 문법 정리.md'), 'utf8'), bad = [];
    const show = async (name, text) => { await p.evaluate(async ([n, t]) => { await fluorite.createFile(n, t); fluorite.open(n); fluorite.runCommand('view:edit'); document.querySelector('#editor-pane').scrollTop = 0; if (document.activeElement) document.activeElement.blur(); }, [name, text]); await p.waitForTimeout(200); };
    // 줄마다 견준다. keep 이면 앞서 본 가운데 줄이 지금 어디 있는지도
    const look = (keep) => p.evaluate((keep) => {
      const v = fluorite.editor.view, pane = document.querySelector('#editor-pane'), r = pane.getBoundingClientRect(), mid = r.top + r.height / 2, rows = [...v.contentDOM.children].filter((e) => !e.classList.contains('cm-gap'));
      const off = rows.filter((e) => e.classList.contains('cm-line')).map((e) => { const pos = v.posAtDOM(e), l = v.lineBlockAt(pos), t = Array.isArray(l.type) ? l.type.find((x) => x.type === 0) || l : l; return [v.state.doc.lineAt(pos).number + '줄', Math.round(e.getBoundingClientRect().top - v.documentTop - t.top)]; }).filter((x) => Math.abs(x[1]) > 1);
      if (!keep) { const e = rows.find((x) => { const q = x.getBoundingClientRect(); return q.top <= mid && q.bottom > mid; }); window.__at = e ? v.posAtDOM(e) : null; }
      const e = window.__at == null ? null : rows.find((x) => v.posAtDOM(x) === window.__at);
      return { y: e ? e.getBoundingClientRect().top : null, s: pane.scrollTop, left: pane.scrollHeight - pane.clientHeight - pane.scrollTop, off: off.slice(0, 3).join(' ') };
    }, keep);
    await show('굴리기.md', guide); const mid = await p.$eval('#editor-pane', (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await p.mouse.move(mid[0], mid[1]);
    for (const dir of [1, -1]) for (let i = 0; i < 90; i++) {
      const a = await look(false); if (dir > 0 ? a.left < 420 : a.s < 420) break;
      await p.mouse.wheel(0, dir * 400); await p.waitForTimeout(60); const z = await look(true);
      if (a.y != null && z.y != null && Math.abs(z.y - a.y + dir * 400) > 4) bad.push((dir > 0 ? '↓' : '↑') + i + ' 글이 ' + Math.round(z.y - a.y) + 'px 움직임');
      if (z.off) bad.push((dir > 0 ? '↓' : '↑') + i + ' 어긋난 줄 ' + z.off);
    }
    assert.deepStrictEqual(bad, [], '휠을 굴리면 글은 그만큼만 움직인다');
    // 속성 · 그림 · 수식 · 표 아래의 줄을 누르면 그 줄에 커서 (예전에는 한두 줄 아래에 놓였다)
    const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 160; c.height = 70; c.getContext('2d').fillRect(0, 0, 160, 70); return c.toDataURL(); });
    await show('누르기.md', '---\n태그: 수학\n날짜: 2026-01-02\n---\n\n글 1\n\n![](' + png + ')\n\n글 2\n\n$$\n\\frac{a}{b}\n$$\n\n글 3\n\n```js\n1\n```\n\n글 4\n\n> [!note] 제목\n> 속\n\n글 5\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n글 6\n\n# 큰 제목\n\n글 7');
    for (let n = 1; n <= 7; n++) {
      const at = await p.evaluate((k) => { const e = [...document.querySelectorAll('.cm-line')].find((x) => x.textContent === k), t = document.createRange(); t.selectNodeContents(e); const q = t.getClientRects()[0]; return [q.left + 8, (q.top + q.bottom) / 2]; }, '글 ' + n);
      await p.mouse.click(at[0], at[1]); await p.waitForTimeout(40);
      assert.strictEqual(await p.evaluate(() => { const s = fluorite.editor.view.state; return s.doc.lineAt(s.selection.main.head).text; }), '글 ' + n, '누른 줄에 커서');
    }
    // 줄 번호와 접기 화살표는 그 줄의 첫 글줄 높이에 (여러 줄로 나뉜 긴 줄 · 큰 제목 · 콜아웃 · 코드 블록도)
    await p.evaluate(() => fluorite.editor.setOptions({ lineNumbers: true }));
    await show('번호.md', '# 큰 제목\n\n## 둘째\n\n- ' + '아주 긴 목록입니다. '.repeat(30) + '\n\t- 안쪽\n\n> [!tip] 콜아웃\n> 글\n\n```js\nlet a = 1;\n```\n\n' + '긴 문단입니다. '.repeat(40) + '\n');
    const rows = await p.evaluate(() => {
      const v = fluorite.editor.view, out = [];
      for (const e of v.contentDOM.querySelectorAll('.cm-line')) {
        const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let t = w.nextNode(); while (t && t.parentElement.closest('.cm-fl-code-lang')) t = w.nextNode(); if (!t || !t.data.trim()) continue;      // 코드 이름표는 글줄이 아니다
        const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 1); const q = g.getClientRects()[0], n = v.state.doc.lineAt(v.posAtDOM(e)).number, c = (q.top + q.bottom) / 2, line = e.getBoundingClientRect();
        const num = [...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].find((x) => x.textContent === String(n) && x.offsetHeight), m = document.createRange(); m.selectNodeContents(num); const r = m.getBoundingClientRect(); out.push([n + ' 번호', Math.round(Math.abs((r.top + r.bottom) / 2 - c))]);
        const fold = [...document.querySelectorAll('.cm-foldGutter .cm-gutterElement')].find((x) => { const b = x.getBoundingClientRect(); return b.height && Math.abs(b.top - line.top) < 12 && x.firstElementChild; }); if (fold) { const b = (fold.querySelector('svg') || fold.firstElementChild).getBoundingClientRect(); out.push([n + ' 화살표', Math.round(Math.abs((b.top + b.bottom) / 2 - c))]); }
      }
      return out;
    });
    assert.ok(rows.length > 9 && rows.some((x) => /화살표/.test(x[0])), JSON.stringify(rows)); assert.deepStrictEqual(rows.filter((x) => x[1] > 5), [], '번호 · 화살표가 첫 글줄에');
    await p.evaluate(() => fluorite.editor.setOptions({ lineNumbers: false }));
    ok('편집 화면: 긴 노트를 휠로 굴려도 글이 튀지 않고, 속성 · 그림 · 수식 · 표 아래를 눌러도 누른 줄에 커서, 줄 번호 · 접기 화살표는 첫 글줄에');
  }

  // ---------- LaTeX Suite ----------
  await p.evaluate(async () => { await fluorite.createFile('수식 입력.md', ''); fluorite.open('수식 입력.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(200);
  const setDoc = (t, at) => p.evaluate(([t, at]) => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: at == null ? t.length : at } }); }, [t, at]);
  const typeIn = async (str) => { await p.keyboard.type(str, { delay: 10 }); await p.waitForTimeout(50); };
  const docNow = () => p.evaluate(() => fluorite.editor.getText());
  await setDoc(''); await typeIn('mk'); await typeIn('x1'); await typeIn('2');
  assert.strictEqual(await docNow(), '$x_{12}$', 'mk → $ $, x1 → x_{1}, 2 → x_{12}');
  await setDoc('$$', 1); await typeIn('@a + @b');
  assert.strictEqual(await docNow(), '$\\alpha + \\beta $', '그리스 문자 @a → \\alpha, 겹 공백 없음');
  await setDoc('$$', 1); await typeIn('a/b'); await p.keyboard.press('Tab'); await typeIn('+c');
  assert.strictEqual(await docNow(), '$\\frac{a}{b}+c$', '자동 분수와 Tab 으로 칸 이동');
  await setDoc('$$', 1); await typeIn('(a+b)/');
  assert.strictEqual(await docNow(), '$\\frac{a+b}{}$', '괄호 분자');
  await setDoc('$$', 1); await typeIn('sin x + sum');
  assert.strictEqual(await docNow(), '$\\sin x + \\sum_{n=1}^{\\infty} $', '함수 이름 \\sin, 스니펫 sum');
  await setDoc('$$', 1); await typeIn('x -> y <= z');
  assert.strictEqual(await docNow(), '$x \\to y \\leq z$');
  await setDoc(''); await typeIn('dm'); await typeIn('pmat'); await typeIn('1'); await p.keyboard.press('Tab'); await typeIn('2'); await p.keyboard.press('Enter'); await typeIn('3'); await p.keyboard.press('Tab'); await typeIn('4');
  assert.strictEqual(await docNow(), '$$\n\\begin{pmatrix}\n\t1 & 2 \\\\\n\t3 & 4\n\\end{pmatrix}\n$$\n', '행렬: Tab → &, Enter → \\\\');
  await setDoc('$x+1$'); await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 1, head: 4 } })); await p.keyboard.type('/'); await typeIn('a');
  assert.strictEqual(await docNow(), '$\\frac{x+1}{a}$', '고른 글자를 / 로 분수로 감싸기');
  await setDoc('$(a)$ 끝', 3); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await typeIn('Z');
  assert.strictEqual(await docNow(), '$(a)$Z 끝', 'Tab 으로 괄호와 $ 밖으로');
  await setDoc('```\n'); await typeIn('mk'); await setDoc('한글 '); await typeIn('sin');
  assert.strictEqual(await docNow(), '한글 sin', '코드·글 안에서는 바뀌지 않음');
  await setDoc('$\\text{', 7); await typeIn('sin');
  assert.ok((await docNow()).endsWith('\\text{sin'), '\\text{ } 안에서는 함수 이름을 바꾸지 않음');
  ok('LaTeX Suite: mk · x1→x_{12} · @a · 자동 분수 · \\sin · sum · -> · dm+pmat+Tab/Enter 행렬 · 고른 글자 감싸기 · Tab 나가기, 코드·글 안은 그대로');

  // 인라인 수식 말풍선
  await setDoc('값 $x^2 + \\frac{1}{2}$ 끝', 6);
  await p.waitForTimeout(120);
  assert.strictEqual(await p.$('.cm-fl-math-tip'), null, '바로는 안 뜸');
  await p.waitForSelector('.cm-fl-math-tip .katex', { timeout: 3000 });
  await p.keyboard.type('a');
  assert.ok(!!(await p.$('.cm-fl-math-tip')), '입력해도 사라지지 않음 (깜박이지 않게)');
  await p.waitForTimeout(250);
  assert.ok(/a/.test(await p.$eval('.cm-fl-math-tip annotation', (e) => e.textContent)), '입력한 대로 바로 바뀜');
  await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 0 } }));
  await p.waitForTimeout(700);
  assert.ok(!(await p.$('.cm-fl-math-tip')), '수식 밖에서는 안 뜸');
  ok('인라인 수식에 커서를 잠시 두면 말풍선 미리보기, 입력하면 바로 바뀌고 벗어나면 사라짐');

  // 설정: LaTeX 항목, 내 스니펫, 끄기
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]'); await p.waitForTimeout(100);
  assert.ok(await p.$('.latex-ref-grid'), '기본 스니펫 목록');
  // 글로 가져오기 (예전 형식)
  await p.click('.snippet-io-box summary');
  await p.fill('.snippet-io', '// 내 것\nvv => \\vec{$1}$0\nbbR => \\mathbb{R}\nset => \\{ $1 \\}$0\n[글] ;hi => 안녕하세요\n[글, Tab] sig => 홍길동 드림\nv1 => \\vec{v}_1');
  await p.click('.snippet-io-box button:has-text("목록 뒤에 붙이기")'); await p.waitForTimeout(400);
  assert.strictEqual(await p.$$eval('.snippet-row', (r) => r.length), 6, '스니펫 6개가 목록에');
  // 편집기에서 새 줄 추가: 여러 줄 바꿀 글, Tab 으로 펼치기
  await p.click('.snippet-tools button:has-text("스니펫 추가")');
  await p.keyboard.type('eqs');
  const lastSn = '.snippet-row >> nth=6';
  await p.fill(lastSn + ' >> .snippet-repl', '\\begin{aligned}\n\t$1 &= $2\n\\end{aligned}');
  await p.selectOption(lastSn + ' >> .snippet-auto', 'tab'); await p.waitForTimeout(400);
  assert.ok(await p.$eval(lastSn + ' >> .snippet-preview', (e) => !e.hidden && !!e.querySelector('.katex')), '수식 미리보기');
  assert.ok(await p.$eval('.snippet-row >> nth=0 >> .snippet-preview', (e) => !e.querySelector('.katex-error') && !!e.querySelector('.katex-html') && !/\\/.test(e.querySelector('.katex-html').textContent)), 'vv 미리보기가 오류 없이 그려짐');
  // 문제 알림: 기본 스니펫 sr 과 같은 트리거 → 안내, 빈 바꿀 글 → 오류, ve 가 먼저 바뀌어 vec 못 침 → 경고
  await p.click('.snippet-tools button:has-text("스니펫 추가")'); await p.keyboard.type('sr'); await p.waitForTimeout(300);
  assert.ok(await p.$eval('.snippet-row >> nth=7', (e) => e.classList.contains('has-error') && /비어/.test(e.textContent)), '빈 바꿀 글 오류');
  await p.fill('.snippet-row >> nth=7 >> .snippet-repl', '^{2}'); await p.waitForTimeout(300);
  assert.ok(/기본 스니펫 “sr” 대신/.test(await p.$eval('.snippet-row >> nth=7', (e) => e.textContent)), '기본 스니펫 대신 안내');
  await p.click('.snippet-tools button:has-text("스니펫 추가")'); await p.keyboard.type('vve');
  await p.fill('.snippet-row >> nth=8 >> .snippet-repl', 'x'); await p.waitForTimeout(300);
  assert.ok(/내 스니펫 “vv” 가 먼저 바뀌어/.test(await p.$eval('.snippet-row >> nth=8', (e) => e.textContent)), '가려지는 트리거 경고');
  await p.click('.snippet-row >> nth=8 >> .snippet-del'); await p.click('.snippet-row >> nth=7 >> .snippet-del'); await p.waitForTimeout(300);
  // 기본 스니펫 끄기: @b
  await p.click('.latex-ref summary');
  await p.fill('.latex-ref-filter', '@b');
  await p.click('button.latex-ref-key[data-trigger="@b"]'); await p.waitForTimeout(300);
  assert.ok(/1개 꺼짐/.test(await p.$eval('.latex-ref summary', (e) => e.textContent)), '꺼진 개수');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  const savedSn = await p.evaluate(() => JSON.parse(localStorage.getItem('fluorite.settings')).latexSnippets.length);
  assert.strictEqual(savedSn, 7, '설정에 저장');
  await setDoc('$$', 1); await typeIn('vv'); await typeIn('v'); await p.keyboard.press('Tab'); await typeIn('bbR');
  assert.strictEqual(await docNow(), '$\\vec{v}\\mathbb{R}$', '내 스니펫 vv, bbR');
  await setDoc('$$', 1); await typeIn('set'); await typeIn('x');
  assert.strictEqual(await docNow(), '$\\{ x \\}$', '\\{ \\} 가 그대로 남음 (예전에는 { } 로 바뀜)');
  await setDoc('$$', 1); await typeIn('v1');
  assert.strictEqual(await docNow(), '$\\vec{v}_1$', '내 스니펫이 자동 아래첨자보다 먼저');
  await setDoc('$$', 1); await typeIn('@b');
  assert.strictEqual(await docNow(), '$@b$', '끈 기본 스니펫은 바뀌지 않음');
  await setDoc(''); await typeIn('인사 ;hi');
  assert.strictEqual(await docNow(), '인사 안녕하세요', '글 안 스니펫');
  await setDoc('$;hi$', 4); await typeIn('');
  await setDoc(''); await typeIn('sig');
  assert.strictEqual(await docNow(), 'sig', 'Tab 스니펫은 바로 안 바뀜');
  await p.keyboard.press('Tab');
  assert.strictEqual(await docNow(), '홍길동 드림', 'Tab 으로 펼침');
  await setDoc('$$\n\n$$', 3); await typeIn('eqs'); await p.keyboard.press('Tab'); await typeIn('y'); await p.keyboard.press('Tab'); await typeIn('1');
  assert.strictEqual(await docNow(), '$$\n\\begin{aligned}\n\ty &= 1\n\\end{aligned}\n$$', '여러 줄 Tab 스니펫과 칸 이동');
  // 내보내기
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]'); await p.waitForTimeout(100);
  await p.click('.snippet-io-box summary'); await p.click('.snippet-io-box button:has-text("지금 목록 내보내기")');
  const exported = await p.$eval('.snippet-io', (e) => e.value);
  assert.ok(exported.includes('[글, Tab] sig => 홍길동 드림') && exported.includes('[Tab] eqs => \\begin{aligned}⏎'), exported);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('내 스니펫 편집기: 글로 가져오기·내보내기, 줄 추가·지우기, 수식 미리보기, 문제 알림(빈 칸·기본 대신·가려짐), \\{ \\} 보존, 아래첨자보다 먼저, 글 안·Tab 스니펫, 기본 스니펫 끄기');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]');
  await p.click('.toggle[data-key="latexSuite"]'); await p.waitForTimeout(200);
  assert.strictEqual(await p.$('.toggle[data-key="latexFraction"]'), null, '끄면 세부 항목이 숨음');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await setDoc('$$', 1); await typeIn('@a a/b');
  assert.strictEqual(await docNow(), '$@a a/b$', 'LaTeX Suite 를 끄면 그대로');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]');
  await p.click('.toggle[data-key="latexSuite"]'); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('설정 → 수식·LaTeX: 기본 스니펫 목록, 내 스니펫(vv, bbR) 적용, 끄면 세부 항목이 숨고 동작도 꺼짐');

  // 더 다양한 설정: 읽기 폭, 줄 바꿈, 제목 숨기기, 코드 이름표, 수식 크기, 자동 저장 간격
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="reading"]');
  await p.evaluate(() => { const r = document.querySelector('input[data-key="readableWidth"]'); r.value = 900; r.dispatchEvent(new Event('input')); });
  await p.click('.settings-nav-item[data-section="editor"]');
  await p.click('.toggle[data-key="showTitle"]'); await p.click('.toggle[data-key="codeLabel"]'); await p.click('.toggle[data-key="wrap"]'); await p.click('.toggle[data-key="activeLine"]');
  await p.selectOption('select[data-key="autosaveMs"]', '1500');
  await p.click('.settings-nav-item[data-section="latex"]');
  await p.evaluate(() => { const r = document.querySelector('input[data-key="mathScale"]'); r.value = 130; r.dispatchEvent(new Event('input')); });
  await p.waitForTimeout(150);
  const cfg = await p.evaluate(() => ({
    width: document.documentElement.style.getPropertyValue('--line-width'), scale: document.documentElement.style.getPropertyValue('--math-scale'),
    noTitle: document.body.classList.contains('no-inline-title'), noLabel: document.body.classList.contains('no-code-label'),
    titleShown: getComputedStyle(document.querySelector('#title')).display, wrap: getComputedStyle(document.querySelector('.cm-content')).whiteSpace,
    active: !!document.querySelector('.cm-activeLine')
  }));
  assert.deepStrictEqual([cfg.width, cfg.scale, cfg.noTitle, cfg.noLabel, cfg.titleShown], ['900px', '1.3', true, true, 'none'], JSON.stringify(cfg));
  assert.ok(/pre/.test(cfg.wrap) && !/wrap/.test(cfg.wrap) || cfg.wrap === 'pre', '줄 바꿈 끔: ' + cfg.wrap);
  assert.ok(cfg.active, '현재 줄 강조');
  // 되돌리기
  await p.click('.settings-nav-item[data-section="reading"]');
  await p.evaluate(() => { const r = document.querySelector('input[data-key="readableWidth"]'); r.value = 700; r.dispatchEvent(new Event('input')); });
  await p.click('.settings-nav-item[data-section="editor"]');
  for (const k of ['showTitle', 'codeLabel', 'wrap', 'activeLine']) await p.click('.toggle[data-key="' + k + '"]');
  await p.selectOption('select[data-key="autosaveMs"]', '450');
  await p.click('.settings-nav-item[data-section="latex"]');
  await p.evaluate(() => { const r = document.querySelector('input[data-key="mathScale"]'); r.value = 100; r.dispatchEvent(new Event('input')); });
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('설정 추가: 읽기 폭, 줄 바꿈, 현재 줄 강조, 제목 숨기기, 코드 언어 이름, 수식 크기, 자동 저장 간격이 바로 적용');

  // 콜아웃: 안쪽 콜아웃이 마지막 줄이면 바깥 아래 여백까지(24px) 남고, 아이콘은 종류마다 다르며 Obsidian 연필·불꽃이 아님
  await p.evaluate(async () => { await fluorite.createFile('콜아웃 여백.md', '> [!example] 바깥\n> > [!bug] 안쪽\n> > 내용\n\n끝\n'); fluorite.open('콜아웃 여백.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.waitForTimeout(300);
  const pad = await p.evaluate(() => { const l = Array.from(document.querySelectorAll('.cm-line.cm-fl-callout-n-end.cm-fl-callout-end'))[0]; return l && [getComputedStyle(l).paddingBottom, getComputedStyle(l).backgroundSize]; });
  assert.ok(pad && pad[0] === '24px' && /calc|px/.test(pad[1]), '바깥 아래 여백: ' + JSON.stringify(pad));
  const icons = await p.evaluate(() => ['note', 'abstract', 'info', 'todo', 'tip', 'success', 'question', 'warning', 'failure', 'danger', 'bug', 'example', 'quote'].map((t) => FluoriteSyntax.calloutIconSvg(t)));
  assert.strictEqual(new Set(icons).size, 13, '아이콘 13종이 모두 다름');
  assert.ok(!icons.some((i) => i.includes('M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5') || i.includes('M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38')), 'Obsidian(Lucide) 연필·불꽃 도안이 아님');
  ok('콜아웃: 안쪽 콜아웃이 끝줄일 때 바깥 아래 여백 유지, 아이콘 13종은 Fluorite 도안(서로 다르고 Obsidian 과 다름)');

  // 실험에서 찾은 문제: 환경·글꼴 이름을 손으로 칠 때 스니펫이 끼어들지 않음, \left( \right)/ 분수, 펼치기 명령, 제목 숨김 상태의 이름 바꾸기
  await setDoc('$$\n', 3);
  for (const t of ['\\begin{cases}', '\\begin{pmatrix}', '\\mathbb{RR}', '\\operatorname{max}']) { await setDoc('$$\n', 3); await typeIn(t); assert.strictEqual(await docNow(), '$$\n' + t, t + ' 을 칠 때 그대로: ' + JSON.stringify(await docNow())); }
  await setDoc('$$', 1); await typeIn('\\left(a\\right)/');
  assert.strictEqual(await docNow(), '$\\frac{\\left(a\\right)}{}$', '\\left( \\right) 분자');
  // 펼치기 명령 (조합 입력처럼 글자가 이미 들어가 있을 때)
  await setDoc('$sum$', 4); await p.evaluate(() => fluorite.runCommand('latex:expand'));
  assert.strictEqual(await docNow(), '$\\sum_{n=1}^{\\infty} $', '펼치기: sum');
  await setDoc('$@l sin$', 7); await p.evaluate(() => fluorite.runCommand('latex:expand'));
  assert.strictEqual(await docNow(), '$@l \\sin $', '펼치기: sin');
  await setDoc('글 mk', 4); await p.evaluate(() => fluorite.runCommand('latex:expand'));
  assert.strictEqual(await docNow(), '글 $$', '펼치기: 글 안의 mk');
  await setDoc('$x$', 2); await p.evaluate(() => fluorite.runCommand('latex:expand'));
  assert.strictEqual(await docNow(), '$x$', '펼칠 게 없으면 그대로');
  ok('LaTeX Suite 보강: \\begin{cases}·\\mathbb{RR}·\\operatorname{max} 를 칠 때 끼어들지 않음, \\left(a\\right)/ 분수, “수식 스니펫 펼치기” 명령 (휴대폰 조합 입력용)');

  await p.evaluate(() => fluorite.open('수식 입력.md')); await p.waitForTimeout(100);
  await p.evaluate(() => document.body.classList.add('no-inline-title'));      // 설정에서 제목 숨기기와 같은 상태
  await p.evaluate(() => fluorite.runCommand('note:rename')); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => !document.querySelector('#modal').hidden), '제목이 숨겨져 있으면 이름 입력 창');
  await p.keyboard.type('이름창으로 바꿈'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  assert.strictEqual(await cur(), '이름창으로 바꿈.md');
  await p.evaluate(() => document.body.classList.remove('no-inline-title'));
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]');
  const note = await p.$eval('.settings-note', (e) => [e.textContent, e.querySelectorAll('code').length]);
  assert.ok(!/<code>/.test(note[0]) && note[1] >= 3, '설정 안내에 태그가 글자로 보이지 않음: ' + note[0]);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('제목을 숨긴 상태에서 이름 바꾸기 → 이름 입력 창, LaTeX 설정 안내의 <code> 가 글자로 보이지 않음');

  // 3단 중첩 콜아웃: 단계마다 상자가 겹쳐 그려지고, 세 단계가 한 줄에서 끝나면 안쪽부터 위에서 끝내 여백을 남김
  await p.evaluate(async () => { await fluorite.createFile('3단.md', '> [!example] 1단\n> > [!bug] 2단\n> > > [!warning] 3단\n> > > 안쪽 글\n\n끝\n'); fluorite.open('3단.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.waitForTimeout(300);
  const nest3 = await p.evaluate(() => {
    const lines = Array.from(document.querySelectorAll('.cm-line.cm-fl-callout-n')), count = (l) => getComputedStyle(l).backgroundImage.split('linear-gradient').length - 1;
    const last = lines[lines.length - 1];
    return { layers: lines.map(count), pad: last && getComputedStyle(last).paddingBottom, titles: document.querySelectorAll('.cm-fl-callout-n-title').length };
  });
  assert.deepStrictEqual(nest3, { layers: [1, 2, 2], pad: '36px', titles: 2 }, JSON.stringify(nest3));
  ok('3단 중첩 콜아웃: 세 겹 상자, 한 줄에서 모두 끝나면 아래 여백 36px');

  // 새 설정들: 집중 모드 · 타자기 스크롤 · 주소 붙여넣기 · 줄바꿈 · 제목 번호 · 문단 간격 · 상태 표시줄 · 내 CSS · 새 노트 이름 · 제외 폴더
  const setS = (k, v) => p.evaluate(([k, v]) => { const s = JSON.parse(localStorage.getItem('fluorite.settings')); s[k] = v; localStorage.setItem('fluorite.settings', JSON.stringify(s)); }, [k, v]);
  await p.evaluate(async () => { await fluorite.createFile('설정 시험.md', '첫 문단 한 줄\n둘째 줄\n\n둘째 문단\n\n## 가\n### 나\n## 다\n'); fluorite.open('설정 시험.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(200);
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="editor"]');
  await p.click('.toggle[data-key="focusMode"]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.line(4).from } }); });
  await p.waitForTimeout(150);
  const dim = await p.evaluate(() => Array.from(document.querySelectorAll('.cm-line')).map((l) => [l.textContent, l.classList.contains('cm-fl-dim')]));
  assert.ok(dim.find((d) => d[0] === '첫 문단 한 줄')[1] && !dim.find((d) => d[0] === '둘째 문단')[1], JSON.stringify(dim));
  await p.evaluate(() => fluorite.runCommand('editor:toggle-focus')); await p.waitForTimeout(100);
  assert.strictEqual(await p.$('.cm-fl-dim'), null, '명령으로 집중 모드 끄기');
  ok('집중 모드: 커서 문단만 또렷, 나머지 흐림, 명령으로 끄기');

  // 타자기 스크롤: 긴 글 끝에서 치면 커서 줄이 화면 가운데 쯤
  await p.evaluate(() => fluorite.runCommand('editor:toggle-typewriter'));
  await p.evaluate(async () => { await fluorite.createFile('긴 글.md', Array.from({ length: 200 }, (_, i) => '줄 ' + i).join('\n')); fluorite.open('긴 글.md'); });
  await p.waitForTimeout(200);
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.line(120).to } }); });
  await p.keyboard.type('x'); await p.waitForTimeout(300);
  const tw = await p.evaluate(() => {
    const v = fluorite.editor.view, r = v.coordsAtPos(v.state.selection.main.head), box = v.scrollDOM.getBoundingClientRect();
    return { mid: (r.top - box.top) / box.height, cls: v.dom.classList.contains('cm-fl-typewriter') };
  });
  assert.ok(tw.cls && tw.mid > 0.35 && tw.mid < 0.65, JSON.stringify(tw));
  await p.evaluate(() => fluorite.runCommand('editor:toggle-typewriter'));
  ok('타자기 스크롤: 글을 치면 커서 줄이 화면 가운데 (' + tw.mid.toFixed(2) + ')');

  // 주소 붙여넣기 → [고른 글](주소)
  await p.evaluate(() => fluorite.open('설정 시험.md')); await p.waitForTimeout(100);
  const pasted = await p.evaluate(() => {
    const v = fluorite.editor.view; v.focus();
    v.dispatch({ selection: { anchor: 0, head: 2 } });
    const dt = new DataTransfer(); dt.setData('text/plain', 'https://obsidian.md');
    v.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return v.state.doc.line(1).text;
  });
  assert.strictEqual(pasted, '[첫 ](https://obsidian.md)문단 한 줄');
  ok('글자를 고른 채 주소를 붙여 넣으면 [글](주소)');

  // 줄바꿈 그대로 · 제목 번호 · 문단 간격 (읽기 보기)
  await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(150);
  assert.strictEqual(await p.$$eval('#preview p br', (b) => b.length), 0, '기본은 CommonMark (줄바꿈 없음)');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="reading"]');
  await p.click('.toggle[data-key="breaks"]'); await p.click('.toggle[data-key="headingNumbers"]');
  await p.click('.settings-nav-item[data-section="appearance"]');
  await p.click('.toggle[data-key="statusReading"]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const rv2 = await p.evaluate(() => ({
    br: document.querySelectorAll('#preview p br').length,
    h3: getComputedStyle(document.querySelector('#preview h3'), '::before').content,
    h2b: getComputedStyle(document.querySelectorAll('#preview h2')[1], '::before').content,
    status: document.querySelector('#status').textContent
  }));
  assert.ok(rv2.br >= 1 && /counter\(fl-h2\) "\." counter\(fl-h3\)/.test(rv2.h3) && /counter\(fl-h2\)/.test(rv2.h2b) && /읽는 시간 1분/.test(rv2.status), JSON.stringify(rv2));
  ok('줄바꿈 그대로 보이기, 제목 번호(## 1. / ### 1.1 규칙), 상태 표시줄 읽는 시간');

  // 내 CSS
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="appearance"]');
  await p.fill('textarea[data-key="userCss"]', '#preview h2 { color: rgb(1, 2, 3); }'); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  assert.strictEqual(await p.$eval('#preview h2', (e) => getComputedStyle(e).color), 'rgb(1, 2, 3)', '내 CSS 적용');

  // 새 노트 이름 · 제외할 폴더
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="files"]');
  await p.fill('input[data-key="newNoteName"]', '{{YYYY}} 메모'); await p.waitForTimeout(400);
  assert.strictEqual(await p.$eval('.setting-preview', (e) => e.textContent), new Date().getFullYear() + ' 메모');
  await p.click('.settings-nav-item[data-section="links"]');
  await p.fill('textarea[data-key="excluded"]', '광물 노트'); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.evaluate(() => fluorite.runCommand('note:new')); await p.waitForTimeout(300);
  assert.strictEqual(await cur(), new Date().getFullYear() + ' 메모.md', '새 노트 이름 형식');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+F'); await p.waitForTimeout(150);
  await p.keyboard.type('형석'); await p.waitForTimeout(300);
  const found = await p.$$eval('#modal-list .suggestion', (r) => r.map((x) => (x.querySelector('.s-group') || {}).textContent || '').join('|'));
  assert.ok(!/광물 노트/.test(found) && (await p.$$('#modal-list .suggestion')).length > 0, '제외 폴더의 노트는 검색에서 빠짐: ' + found);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await setS('excluded', ''); await setS('userCss', ''); await setS('breaks', false); await setS('headingNumbers', false); await setS('newNoteName', '');
  ok('내 CSS, 새 노트 이름 {{YYYY}} 메모, 제외할 폴더는 전체 검색에서 빠짐');

  // 1.8.1: Windows 고정폭 글꼴 – 화면의 code·kbd·textarea 가 브라우저 기본 monospace(한국어 Windows 에서는 굴림체 → \ 가 ₩)를 쓰지 않음
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  const plainMono = [];
  for (const sec of await p.$$eval('.settings-nav-item', (n) => n.map((x) => x.dataset.section))) {
    await p.click('.settings-nav-item[data-section="' + sec + '"]'); await p.waitForTimeout(60);
    if (sec === 'latex') await p.click('.latex-ref summary');
    plainMono.push(...await p.$$eval('#settings code, #settings kbd, #settings textarea, #settings pre, #settings .latex-ref-val',
      (els) => els.filter((e) => /^\s*monospace\s*$/.test(getComputedStyle(e).fontFamily) || !/Malgun Gothic/.test(getComputedStyle(e).fontFamily)).map((e) => e.className + ':' + e.textContent.slice(0, 20))));
  }
  assert.deepStrictEqual(plainMono, [], '기본 monospace 를 쓰는 요소');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.keyboard.press('Control+p'); await p.waitForTimeout(150);
  assert.ok(await p.$$eval('#modal kbd', (k) => k.length > 0 && k.every((e) => /Malgun Gothic/.test(getComputedStyle(e).fontFamily))), '명령 팔레트 kbd 글꼴');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('화면의 code·kbd·textarea 가 굴림체(\\ → ₩)가 되는 기본 monospace 대신 코드 글꼴 + 맑은 고딕');

  // 펼친 직후 Ctrl+Z → 친 글자 그대로 (sum, a/, x1, mk)
  await p.evaluate(async () => { await fluorite.createFile('1.8.1 실험.md', ''); fluorite.open('1.8.1 실험.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(150);
  const undoOnce = async () => { await p.keyboard.press('Control+z'); await p.waitForTimeout(80); return docNow(); };
  await setDoc('$$', 1); await p.waitForTimeout(600); await typeIn('sum');
  assert.ok((await docNow()).startsWith('$\\sum_'), '펼침');
  assert.strictEqual(await undoOnce(), '$sum$', 'sum 되돌리기');
  await setDoc('$$', 1); await p.waitForTimeout(600); await typeIn('a/');
  assert.strictEqual(await undoOnce(), '$a/$', '자동 분수 되돌리면 a/ 그대로');
  await setDoc('$$', 1); await p.waitForTimeout(600); await typeIn('x1');
  assert.strictEqual(await undoOnce(), '$x1$', '아래첨자 되돌리기');
  await setDoc(''); await p.waitForTimeout(600); await typeIn('mk');
  assert.strictEqual(await undoOnce(), 'mk', 'mk 되돌리기');
  // 닫지 않은 `인라인 코드 안에서는 mk 가 바뀌지 않음
  await setDoc('설명 `'); await typeIn(' mk');
  assert.strictEqual(await docNow(), '설명 ` mk');
  await setDoc('`a` '); await typeIn('mk');
  assert.strictEqual(await docNow(), '`a` $$', '닫힌 코드 뒤에서는 바뀜');
  // 접미 악센트
  await setDoc('$$', 1); await typeIn('xhat + ybar + wvec + adot + addot + ntilde + xund');
  assert.strictEqual(await docNow(), '$\\hat{x} + \\overline{y} + \\vec{w} + \\dot{a} + \\ddot{a} + \\tilde{n} + \\underline{x}$');
  ok('펼친 직후 Ctrl+Z 는 친 글자(sum · a/ · x1 · mk)로, 닫지 않은 `코드 안은 그대로, 접미 악센트 xhat → \\hat{x} …');

  // 1.18.1: dm · mk 가 한글·문장 부호 뒤, 짝 없는 $ 뒤에서도 펼쳐짐 / 이름 자동 \ (그리스 문자, sinh) / 접미 첨자 xsr
  await setDoc('다음과 같다'); await typeIn('dm');
  assert.strictEqual(await docNow(), '다음과 같다\n$$\n\n$$\n', '한글 바로 뒤의 dm (다음 줄에서 블록)');
  await setDoc('식:'); await typeIn('mkx1');
  assert.strictEqual(await docNow(), '식:$x_{1}$', '문장 부호 뒤의 mk');
  await setDoc('가격 $5 그리고 '); await typeIn('mkx1');
  assert.strictEqual(await docNow(), '가격 $5 그리고 $x_{1}$', '$5 (돈) 뒤의 mk');
  await setDoc('`$x` 코드 '); await typeIn('mk');
  assert.strictEqual(await docNow(), '`$x` 코드 $$', '코드 안의 $ 는 세지 않음');
  await setDoc('5$ 와 '); await typeIn('mk');
  assert.strictEqual(await docNow(), '5$ 와 $$', '빈칸 앞의 $ 는 여는 $ 가 아님');
  await setDoc('word'); await typeIn('dm');
  assert.strictEqual(await docNow(), 'worddm', '영어 낱말 뒤는 그대로');
  await setDoc('$$', 1); await typeIn('alpha + theta + epsilon + xsr + sinh + sin h');
  assert.strictEqual(await docNow(), '$\\alpha + \\theta + \\epsilon + x^{2} + \\sinh + \\sin h$', '그리스 문자 이름, xsr, sinh');
  await setDoc('$$', 1); await typeIn('f(x)/');
  assert.strictEqual(await docNow(), '$\\frac{f(x)}{}$', 'f(x)/ 는 함수 전체가 분자');
  await setDoc('$$', 1); await typeIn('[a]/2'); await p.keyboard.press('Tab'); await typeIn(' + \\sqrt[3]{x}/');
  assert.strictEqual(await docNow(), '$\\frac{[a]}{2} + \\frac{\\sqrt[3]{x}}{}$', '[a]/ · \\sqrt[3]{x}/ 분수');
  await setDoc('- [ ] 할 일 '); await typeIn('dm');
  assert.strictEqual(await docNow(), '- [ ] 할 일\n  $$\n  \n  $$\n  ', '할 일 안의 dm 은 다음 줄에서 목록 들여쓰기만큼');
  // 휴대폰처럼 조합 입력(IME)으로 친 dm
  await setDoc('글 ');
  const imeCdp = await p.context().newCDPSession(p);
  await imeCdp.send('Input.imeSetComposition', { text: 'd', selectionStart: 1, selectionEnd: 1 });
  await imeCdp.send('Input.imeSetComposition', { text: 'dm', selectionStart: 2, selectionEnd: 2 });
  await imeCdp.send('Input.insertText', { text: 'dm' });
  await p.waitForTimeout(200);
  assert.strictEqual(await docNow(), '글\n$$\n\n$$\n', '조합 입력으로 친 dm');
  await imeCdp.detach();
  // \( \) · \[ \] 붙여 넣기 → $ $ · $$ $$
  await setDoc('');
  await p.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', '식 \\(x^2\\) 과\n\\[\ny=1\n\\]\n`\\(code\\)`'); fluorite.editor.view.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForTimeout(100);
  assert.strictEqual(await docNow(), '식 $x^2$ 과\n$$\ny=1\n$$\n`\\(code\\)`', '붙여 넣은 \\( \\) · \\[ \\] 를 $ 로');
  ok('dm · mk: 한글·문장 부호·$5 뒤, 조합 입력에서도 펼침 / 그리스 문자 이름 · sinh · xsr / f(x)/ 분수 / \\( \\) 붙여 넣기 변환');

  // 표: 칸 가운데 Enter → 아래 행 같은 칸 (줄이 쪼개지지 않음), 마지막 행이면 새 행, Shift+Enter → <br>
  await setDoc('| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n| 나 | 2 |', 25); await p.keyboard.press('Enter'); await typeIn('X');
  assert.strictEqual(await docNow(), '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n| 나X | 2 |');
  await setDoc('| 이름 | 값 |\n|---|---|\n| 가 | 1 |', 28); await p.keyboard.press('Enter'); await typeIn('Y');
  assert.strictEqual(await docNow(), '| 이름 | 값 |\n|---|---|\n| 가 | 1 |\n|  | Y |', '마지막 행 둘째 칸 → 새 행 둘째 칸');
  await setDoc('| 이름 | 값 |\n|---|---|\n| 가 | 1 |', 24); await p.keyboard.press('Shift+Enter'); await typeIn('Z');
  assert.strictEqual(await docNow(), '| 이름 | 값 |\n|---|---|\n| 가<br>Z | 1 |');
  ok('표 칸 가운데 Enter → 아래 행 같은 칸(표가 깨지지 않음), 마지막 행이면 새 행, Shift+Enter → <br>');

  // 한글 트리거(Tab) · 날짜 변수 · 한글 바로 펼치기 경고
  await setS('latexSnippets', [{ trigger: '드림', replacement: '홍길동 드림', scope: 'text', auto: false }, { trigger: ';d', replacement: '{{date:YYYY}}년', scope: 'text', auto: true }, { trigger: '감사', replacement: '감사합니다', scope: 'text', auto: true }]);
  await p.reload(); await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.evaluate(() => { fluorite.open('1.8.1 실험.md'); fluorite.runCommand('view:edit'); }); await p.waitForTimeout(200);
  const cdp = await p.context().newCDPSession(p);
  const ime = async (syl) => { for (const steps of syl) { for (const st of steps) { await cdp.send('Input.imeSetComposition', { text: st, selectionStart: st.length, selectionEnd: st.length }); await p.waitForTimeout(15); } await cdp.send('Input.insertText', { text: steps[steps.length - 1] }); await p.waitForTimeout(25); } };
  await setDoc('수고하셨습니다. '); await ime([['ㄷ', '드'], ['ㄹ', '리', '림']]); await p.keyboard.press('Tab');
  assert.strictEqual(await docNow(), '수고하셨습니다. 홍길동 드림', '한글 트리거 + Tab');
  await setDoc(''); await typeIn(';d');
  assert.strictEqual(await docNow(), new Date().getFullYear() + '년', '{{date:YYYY}} 는 펼치는 순간의 날짜');
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="latex"]'); await p.waitForTimeout(100);
  assert.ok(/한글 트리거는/.test(await p.$eval('.snippet-row >> nth=2', (e) => e.textContent)), '한글 바로 펼치기 경고');
  assert.ok(!/한글 트리거는/.test(await p.$eval('.snippet-row >> nth=0', (e) => e.textContent)), 'Tab 이면 경고 없음');
  // 설정 초기화해도 내 스니펫은 남음
  await p.click('.settings-nav-item[data-section="general"]'); await p.waitForTimeout(80);
  await p.click('.settings-body button:has-text("초기화")'); await p.waitForTimeout(150);
  await p.click('#modal-list .suggestion >> nth=0'); await p.waitForTimeout(200);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('fluorite.settings')).latexSnippets.length), 3, '초기화 뒤에도 내 스니펫');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('한글 트리거는 Tab 으로 펼침(바로 펼치기면 경고), {{date}} 변수, 설정 초기화해도 내 스니펫 유지');

  // 수식 기호 팔레트
  await p.evaluate(() => { fluorite.open('1.8.1 실험.md'); fluorite.runCommand('view:edit'); }); await p.waitForTimeout(150);
  await setDoc('글 '); await p.evaluate(() => fluorite.runCommand('latex:symbols')); await p.waitForTimeout(150);
  await p.keyboard.type('알파'); await p.waitForTimeout(150);
  assert.ok(await p.$eval('#modal-list .suggestion', (e) => !!e.querySelector('.katex') && /알파/.test(e.textContent)), '그려진 기호와 이름');
  await p.keyboard.press('Enter'); await p.waitForTimeout(100); await typeIn(' 끝');
  assert.strictEqual(await docNow(), '글 $\\alpha$ 끝', '수식 밖이면 $ $ 로 감쌈');
  await setDoc('$x + $', 5); await p.keyboard.press('Control+Alt+m'); await p.waitForTimeout(150);
  await p.keyboard.type('분수'); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  await typeIn('1'); await p.keyboard.press('Tab'); await typeIn('2');
  assert.strictEqual(await docNow(), '$x + \\frac{1}{2}$', '수식 안 분수 칸 이동 (Ctrl+Alt+M)');
  await setDoc('$a+$', 3); await p.evaluate(() => fluorite.runCommand('latex:symbols')); await p.waitForTimeout(150);
  await p.keyboard.type('베타'); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(100); await typeIn('x');
  assert.strictEqual(await docNow(), '$a+\\beta x$', '\\beta 뒤 공백');
  ok('수식 기호 팔레트(Ctrl+Alt+M): 찾기·그려진 미리보기, 수식 밖은 $ $ 로, 안에서는 칸 이동, 명령 뒤 공백');

  // 1.10: Obsidian 기능들 ---------------------------------------------------------------
  await p.setViewportSize({ width: 1440, height: 900 });
  // 속성(YAML 머리말): 읽기 보기 표, 편집기 위젯/원문, 별칭 링크, tags 속성, 속성 추가
  await p.evaluate(async () => {
    await fluorite.createFile('속성 노트.md', '---\ntags: [수학, 과제]\naliases:\n  - 별명노트\n완료: true\n링크: "[[Fluorite 문법 안내]]"\n---\n# 제목\n본문\n');
    await fluorite.createFile('별칭 참조.md', '[[별명노트]] 를 본다\n');
    fluorite.open('속성 노트.md'); fluorite.runCommand('view:split');
  });
  await p.waitForTimeout(300);
  const props = await p.evaluate(() => {
    const f = document.querySelector('#preview .fl-properties');
    return f && { keys: Array.from(f.querySelectorAll('.fl-prop-key')).map((k) => k.textContent), tags: f.querySelectorAll('a.tag').length, check: !!f.querySelector('input[type=checkbox][checked]'),
      link: !!f.querySelector('a.internal-link:not(.is-unresolved)'), hr: document.querySelectorAll('#preview hr').length, h: document.querySelector('#preview h1').textContent };
  });
  assert.deepStrictEqual(props, { keys: ['tags', 'aliases', '완료', '링크'], tags: 2, check: true, link: true, hr: 0, h: '제목' });
  await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await p.waitForTimeout(150);
  assert.strictEqual(await p.$$eval('.cm-fl-properties .fl-prop-key', (k) => k.length), 4, '편집기: 커서가 밖이면 속성 표');
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: 5 } }); }); await p.waitForTimeout(150);
  assert.ok(await p.evaluate(() => document.querySelectorAll('.cm-line.cm-fl-frontmatter').length === 7 && !document.querySelector('.cm-fl-properties')), '커서가 안이면 YAML 원문');
  await p.evaluate(() => fluorite.open('별칭 참조.md')); await p.waitForTimeout(200);
  assert.ok(await p.$eval('#preview a.internal-link', (a) => !a.classList.contains('is-unresolved')), '[[별칭]] 이 그 노트로');
  await p.click('#preview a.internal-link'); await p.waitForTimeout(200);
  assert.strictEqual(await cur(), '속성 노트.md', '별칭 링크를 누르면 그 노트');
  await p.evaluate(() => fluorite.runCommand('nav:tags')); await p.waitForTimeout(100);
  assert.ok(/#과제/.test(await p.$eval('#modal-list', (e) => e.textContent)), '속성 tags 가 태그 목록에');
  await p.keyboard.press('Escape');
  await p.evaluate(async () => { await fluorite.createFile('빈 속성.md', '본문만'); fluorite.open('빈 속성.md'); fluorite.runCommand('view:edit'); fluorite.runCommand('note:add-property'); });
  await p.keyboard.type('status'); await p.keyboard.press('End'); await p.keyboard.type('진행');
  assert.strictEqual(await docNow(), '---\nstatus: 진행\n---\n본문만', '속성 추가');
  // CommonMark 의 "--- 문단 ---" 은 속성이 아님
  await setDoc('---\nFoo\n---\nBar'); await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => !document.querySelector('#preview .fl-properties') && !!document.querySelector('#preview hr')), 'YAML 이 아니면 그대로');
  ok('속성(YAML 머리말): 읽기·편집 표, 원문 편집, aliases 별칭 링크, tags 속성, 속성 추가 명령, YAML 이 아니면 CommonMark 그대로');

  // 페이지 미리보기
  await p.evaluate(async () => {
    await fluorite.createFile('목표.md', '# 목표\n\n## 둘째 절\n둘째 내용\n');
    await fluorite.createFile('출발.md', '[[목표]] 와 [[목표#둘째 절]] 그리고 [[없는 노트]]. 본문에 목표 라는 말.\n');
    await fluorite.createFile('언급.md', '여기서 목표를 이야기한다. `목표` 는 코드.\n');
    fluorite.open('출발.md'); fluorite.runCommand('view:read');
  });
  await p.waitForTimeout(250);
  await p.hover('#preview a.internal-link >> nth=1'); await p.waitForTimeout(700);
  assert.deepStrictEqual(await p.evaluate(() => { const h = document.querySelector('.hover-popover'); return h && [h.querySelector('.hover-title').textContent, h.querySelector('.hover-body').textContent.trim()]; }), ['목표 › 둘째 절', '둘째 절\n둘째 내용']);
  await p.mouse.move(5, 5); await p.waitForTimeout(500);
  assert.strictEqual(await p.$('.hover-popover'), null, '벗어나면 닫힘');
  await p.evaluate(() => { fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await p.waitForTimeout(250);
  await p.hover('.cm-fl-wikilink >> nth=0'); await p.waitForTimeout(450);
  assert.strictEqual(await p.$('.hover-popover'), null, '편집기에서는 그냥 올리면 안 뜸');
  await p.keyboard.down('Control'); await p.waitForTimeout(300); await p.keyboard.up('Control');
  assert.ok(await p.$('.hover-popover'), 'Ctrl 을 누르면 뜸');
  await p.mouse.move(5, 5); await p.waitForTimeout(500);
  ok('페이지 미리보기: 읽기 보기 링크에 올리면(제목 링크는 그 절만), 편집기에서는 Ctrl, 벗어나면 닫힘');

  // 나가는 링크 · 링크되지 않은 언급 · 북마크
  await p.evaluate(() => fluorite.runCommand('view:outgoing')); await p.waitForTimeout(150);
  assert.deepStrictEqual(await p.$$eval('#rpane .outlink', (x) => x.map((e) => e.textContent + (e.classList.contains('is-unresolved') ? '(없음)' : ''))), ['목표', '없는 노트(없음)']);
  await p.evaluate(() => { fluorite.open('목표.md'); fluorite.runCommand('view:backlinks'); }); await p.waitForTimeout(200);
  await p.click('#rpane details.unlinked summary'); await p.waitForTimeout(200);
  assert.ok(await p.$$eval('#rpane .unlinked-item', (x) => x.some((e) => /언급/.test(e.textContent))), '링크되지 않은 언급');
  await p.click('#rpane .unlinked-item:has-text("언급") .unlinked-link'); await p.waitForTimeout(200);
  assert.strictEqual(await p.evaluate(() => fluorite.files().get('언급.md').content), '여기서 [[목표]]를 이야기한다. `목표` 는 코드.\n', '코드 안은 그대로, 언급만 링크로');
  await p.evaluate(() => { fluorite.runCommand('bookmark:toggle'); fluorite.open('출발.md'); fluorite.runCommand('bookmark:toggle'); fluorite.runCommand('view:bookmarks'); }); await p.waitForTimeout(150);
  assert.deepStrictEqual(await p.$$eval('#rpane .bookmark-name', (x) => x.map((e) => e.textContent)), ['목표', '출발']);
  await p.evaluate(() => fluorite.rename('출발.md', '출발점.md')); await p.waitForTimeout(200);
  assert.deepStrictEqual(await p.$$eval('#rpane .bookmark-name', (x) => x.map((e) => e.textContent)), ['목표', '출발점'], '이름을 바꿔도 북마크 유지');
  await p.click('#rpane .bookmark-item >> nth=0'); await p.waitForTimeout(150);
  assert.strictEqual(await cur(), '목표.md', '북마크를 누르면 열림');
  ok('나가는 링크(없는 노트 포함), 링크되지 않은 언급 → [[링크]], 북마크 넣기·이름 바꿔도 유지·열기');

  // 템플릿
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(150);
  await p.click('.settings-nav-item[data-section="templates"]'); await p.click('.settings-body button:has-text("예시 템플릿 만들기")'); await p.waitForTimeout(300);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.evaluate(async () => { await fluorite.createFile('새 회의.md', '---\ntags: [기존]\n---\n'); fluorite.open('새 회의.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.evaluate(() => fluorite.runCommand('template:insert')); await p.waitForTimeout(150);
  await p.keyboard.type('회의록'); await p.waitForTimeout(100); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  const today = await p.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  assert.strictEqual(await docNow(), '---\ntags: [기존]\n날짜: ' + today + '\n---\n# 새 회의\n\n- 참석: \n- 안건: \n\n## 정리\n\n- [ ] \n', '템플릿: {{title}} {{date}}, 없는 속성만 합침');
  ok('템플릿: 예시 만들기, 템플릿 넣기({{title}} · {{date}}), 속성은 없는 키만 합침');

  // / 명령 · 목록 · 접기
  await setDoc('앞 글\n'); await p.keyboard.type('/표', { delay: 30 }); await p.waitForTimeout(300);
  assert.strictEqual(await p.$eval('.cm-tooltip-autocomplete li', (l) => l.querySelector('.cm-completionLabel').textContent), '표 넣기');
  await p.keyboard.press('Enter'); await p.waitForTimeout(150); await p.keyboard.type('이름');
  assert.strictEqual(await docNow(), '앞 글\n\n| 이름 | 열 2 |\n| --- | --- |\n|  |  |\n', '/표 → 윗글과 빈 줄을 두고 표 넣기');
  await setDoc('https://a.com/b'); await p.keyboard.type('c'); await p.waitForTimeout(200);
  assert.strictEqual(await p.$('.cm-tooltip-autocomplete'), null, '주소 안의 / 는 명령이 아님');
  await setDoc('하나\n둘', 0); await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }); fluorite.runCommand('fmt:numbered'); });
  assert.strictEqual(await docNow(), '1. 하나\n2. 둘');
  await setDoc('# 가\n내용1\n## 나\n내용2\n# 다\n내용3', 0);
  await p.evaluate(() => fluorite.runCommand('editor:fold-toggle')); await p.waitForTimeout(150);
  assert.deepStrictEqual(await p.$$eval('.cm-line', (l) => l.map((e) => e.textContent)), ['# 가…', '다', '내용3'], '제목 접기는 다음 같은 수준 제목까지');
  await p.evaluate(() => fluorite.runCommand('editor:unfold-all')); await p.waitForTimeout(100);
  assert.strictEqual(await p.$$eval('.cm-line', (l) => l.length), 6);
  await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(200);
  await p.hover('#preview h1 >> nth=0'); await p.click('#preview h1 >> nth=0 >> .heading-fold'); await p.waitForTimeout(250);
  assert.deepStrictEqual(await p.$$eval('#preview > *', (x) => x.map((e) => e.tagName + (e.classList.contains('fl-fold-hidden') ? '-' : ''))), ['H1', 'P-', 'H2-', 'P-', 'H1', 'P'], '읽기 보기 제목 접기');
  await p.evaluate(() => fluorite.runCommand('editor:unfold-all'));
  ok('/ 명령(표 넣기 · 주소 안은 제외), 번호 목록, 편집기 제목 접기·모두 펼치기, 읽기 보기 제목 접기');

  // 고른 글 옮기기 · 노트 합치기
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await setDoc('머리\n## 옮길 절\n옮길 내용\n끝', 3); await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 3, head: 17 } }));
  await p.evaluate(() => fluorite.runCommand('note:extract')); await p.waitForTimeout(150);
  assert.strictEqual(await p.$eval('#modal-input', (e) => e.value), '옮길 절', '제목을 이름으로 제안');
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  assert.strictEqual(await docNow(), '머리\n[[옮길 절]]끝');
  assert.strictEqual(await p.evaluate(() => fluorite.files().get('옮길 절.md').content), '옮길 내용\n');
  await p.evaluate(async () => { await fluorite.createFile('합칠 원본.md', '---\ntags: [원본]\n---\n원본 내용\n'); await fluorite.createFile('받는 노트.md', '받는 내용\n'); await fluorite.createFile('가리킴.md', '[[합칠 원본]] 과 [[합칠 원본#절|별칭]]\n'); fluorite.open('합칠 원본.md'); });
  await p.evaluate(() => fluorite.runCommand('note:merge')); await p.waitForTimeout(150);
  await p.keyboard.type('받는'); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  await p.click('#modal-list .suggestion >> nth=0'); await p.waitForTimeout(400);
  assert.deepStrictEqual(await p.evaluate(() => [fluorite.current, fluorite.files().get('받는 노트.md').content, fluorite.files().has('합칠 원본.md'), fluorite.files().get('가리킴.md').content]),
    ['받는 노트.md', '---\ntags: [원본]\n---\n받는 내용\n\n원본 내용\n', false, '[[받는 노트]] 과 [[받는 노트#절|별칭]]\n']);
  ok('고른 글을 새 노트로 옮기기(제목 → 이름, 링크 남김), 노트 합치기(속성 합침 · 링크 바꿈 · 원본 지움)');

  // 애니메이션: 열 때 짧게 나타나고, 닫을 때는 바로 눌리지 않게 한 뒤 사라짐. 설정에서 끄면 바로
  const animsOf = (sel) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.getAnimations({ subtree: true }).map((x) => x.animationName || x.transitionProperty) : []; }, sel);
  await p.keyboard.press('Control+p'); await p.waitForTimeout(20);
  assert.deepStrictEqual((await animsOf('#modal')).sort(), ['fl-fade-in', 'fl-pop-in'], '팔레트가 열리며 나타남');
  await p.waitForTimeout(200);
  await p.keyboard.press('Escape');
  assert.deepStrictEqual(await p.evaluate(() => { const m = document.querySelector('#modal'); return [m.hidden, m.classList.contains('is-closing'), getComputedStyle(m).pointerEvents]; }), [false, true, 'none'], '닫히는 동안 눌리지 않음');
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.querySelector('#modal').hidden), '짧게 사라진 뒤 숨김');
  await p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar')); await p.waitForTimeout(60);
  const midW = await p.evaluate(() => document.querySelector('#left').getBoundingClientRect().width);
  await p.waitForTimeout(300);
  assert.ok(midW > 0 && midW < 260 && (await p.evaluate(() => document.querySelector('#left').getBoundingClientRect().width)) === 0, '사이드바가 미끄러지듯 닫힘 ' + midW);
  await p.evaluate(() => fluorite.runCommand('app:toggle-left-sidebar')); await p.waitForTimeout(300);
  await p.evaluate(async () => { await fluorite.createFile('애니.md', '> [!tip]- 접힌 팁\n> 숨은 내용\n'); fluorite.open('애니.md'); fluorite.runCommand('view:read'); }); await p.waitForTimeout(250);
  await p.click('#preview details > summary'); await p.waitForTimeout(20);
  assert.ok(await p.evaluate(() => { const d = document.querySelector('#preview details'); return d.open && d.classList.contains('is-opening'); }), '콜아웃 펼침');
  await p.waitForTimeout(300); await p.click('#preview details > summary'); await p.waitForTimeout(20);
  assert.ok(await p.evaluate(() => { const d = document.querySelector('#preview details'); return d.open && d.classList.contains('is-closing'); }), '콜아웃 접는 중');
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => !document.querySelector('#preview details').open), '콜아웃 접힘');
  await setS('animations', false); await p.reload(); await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.keyboard.press('Control+p'); await p.waitForTimeout(20); await p.keyboard.press('Escape');
  assert.deepStrictEqual(await p.evaluate(() => [document.body.classList.contains('no-anim'), document.querySelector('#modal').hidden]), [true, true], '끄면 바로 닫힘');
  await setS('animations', true);
  ok('애니메이션: 팔레트 나타나기·닫히는 동안 눌림 막기, 사이드바 미끄러짐, 콜아웃 펼치기·접기, 설정에서 끄면 바로');

  // 빈 목록 항목에서 Enter: 목록을 끝냄 (빈 줄과 새 글머리를 또 만들지 않음), 들여쓴 항목은 한 단계 내어쓰기
  await p.evaluate(() => { fluorite.runCommand('view:edit'); });
  for (const [start, want] of [['- [x] 표본', '- [x] 표본\n\n'], ['- 하나', '- 하나\n\n'], ['> - a', '> - a\n>\n> ']]) {
    await setDoc(start); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
    assert.strictEqual(await docNow(), want, start);
  }
  await setDoc('- a\n\t- b'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  assert.strictEqual(await docNow(), '- a\n\t- b\n- ', '들여쓴 빈 항목은 내어쓰기');
  ok('빈 목록 항목에서 Enter: 목록 끝내기(할 일·인용 안 포함), 들여쓴 항목은 내어쓰기');

  // 1.11: 콜아웃 안 / 표 넣기는 > 를 붙이고, 속성 안에서는 / 명령이 뜨지 않음
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await setDoc('> [!note]\n> '); await p.keyboard.type('/표', { delay: 30 }); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  assert.strictEqual(await docNow(), '> [!note]\n> | 열 1 | 열 2 |\n> | --- | --- |\n> |  |  |\n> ');
  await setDoc('---\ndate: 2026\n---\n', 14); await p.keyboard.type('/', { delay: 30 }); await p.waitForTimeout(250);
  assert.strictEqual(await p.$('.cm-tooltip-autocomplete'), null, '속성 안 / 는 명령 아님');
  ok('콜아웃 안에서 / 표 넣기는 줄마다 > , 속성 안의 / 는 명령 목록을 띄우지 않음');

  // 설정: 찾기 · 핵심 기능 · 모양 · 파일 정렬 · 정보
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(200);
  await p.fill('.settings-search', '사이드바 너비'); await p.waitForTimeout(400);
  assert.deepStrictEqual(await p.$$eval('.settings-body .setting-name', (x) => x.map((e) => e.textContent)), ['왼쪽 사이드바 너비', '오른쪽 사이드바 너비'], '설정 찾기');
  await p.fill('.settings-search', ''); await p.waitForTimeout(300);
  await p.click('.settings-nav-item[data-section="features"]'); await p.waitForTimeout(100);
  await p.click('.toggle[data-key="feature-graph"]'); await p.click('.toggle[data-key="feature-outgoing"]'); await p.waitForTimeout(100);
  assert.deepStrictEqual(await p.evaluate(() => [document.querySelector('.ribbon [data-cmd="graph:open"]').hidden, document.querySelector('[data-rtab="outgoing"]').hidden,
    fluorite.commands.find((c) => c.id === 'graph:open').when()]), [true, true, false], '그래프·나가는 링크 끄기');
  await p.click('.toggle[data-key="feature-graph"]'); await p.click('.toggle[data-key="feature-outgoing"]'); await p.waitForTimeout(100);
  assert.ok(await p.evaluate(() => !document.querySelector('.ribbon [data-cmd="graph:open"]').hidden), '다시 켜기');
  await p.click('.settings-nav-item[data-section="appearance"]'); await p.waitForTimeout(100);
  await p.click('.toggle[data-key="showStatus"]'); await p.waitForTimeout(100);
  assert.strictEqual(await p.$eval('.status-bar', (e) => getComputedStyle(e).display), 'none', '상태 표시줄 숨기기');
  await p.click('.toggle[data-key="showStatus"]');
  await p.click('.settings-nav-item[data-section="links"]'); await p.waitForTimeout(100);
  await p.selectOption('select[data-key="fileSort"]', 'name-desc'); await p.waitForTimeout(150);
  const names = await p.$$eval('#tree > .tree-item.is-file .name', (x) => x.map((e) => e.textContent));
  assert.deepStrictEqual(names, names.slice().sort((x, y) => y.localeCompare(x, 'ko', { numeric: true, sensitivity: 'base' })), '이름 역순 정렬');
  await p.selectOption('select[data-key="fileSort"]', 'name');
  await p.click('.settings-nav-item[data-section="about"]'); await p.waitForTimeout(100);
  assert.ok(/Fluorite/.test(await p.$eval('.about-name', (e) => e.textContent)));
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  ok('설정: 찾기, 핵심 기능 켜고 끄기(단추·패널·명령), 상태 표시줄 숨기기, 파일 목록 정렬, 정보');

  // 숨은 기능: ```matrix 비 · 코나미 커맨드 8비트 모드 · 버전 일곱 번 비밀 노트
  await p.evaluate(async () => { await fluorite.createFile('매트릭스.md', '```matrix\nwake up\n```\n'); fluorite.open('매트릭스.md'); fluorite.runCommand('view:edit'); });
  await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => !!document.querySelector('#view > .matrix-rain')), '```matrix → 비');
  await setDoc('그냥 글'); await p.waitForTimeout(300);
  assert.strictEqual(await p.$('.matrix-rain'), null, 'matrix 블록이 없어지면 그침');
  const KON = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  for (const k of KON) await p.keyboard.press(k);
  assert.ok(!(await p.evaluate(() => document.body.classList.contains('pixel-mode'))), '편집기에서는 코나미가 동작하지 않음');
  await p.evaluate(() => fluorite.runCommand('graph:open')); await p.waitForTimeout(200);
  for (const k of KON) await p.keyboard.press(k);
  await p.waitForTimeout(100);
  assert.ok(await p.evaluate(() => document.body.classList.contains('pixel-mode') && document.querySelectorAll('.tab .pixel-icon, .pixel-icon').length > 0), '그래프 보기에서 코나미 → 8비트 모드');
  for (const k of KON) await p.keyboard.press(k);
  assert.ok(!(await p.evaluate(() => document.body.classList.contains('pixel-mode'))), '다시 하면 꺼짐');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await p.keyboard.press('Control+Comma'); await p.waitForTimeout(200);
  for (let i = 0; i < 6; i++) await p.click('.version-tap');
  assert.ok(await p.evaluate(() => !fluorite.files().has('비밀 노트 – 2718challenger.md')), '여섯 번은 아직');
  await p.click('.version-tap'); await p.waitForTimeout(400);
  assert.strictEqual(await cur(), '비밀 노트 – 2718challenger.md', '일곱 번 → 비밀 노트');
  assert.ok(/고마워요/.test(await p.evaluate(() => fluorite.files().get('비밀 노트 – 2718challenger.md').content)));
  assert.ok(!(await p.evaluate(() => !document.querySelector('#settings').hidden && !document.querySelector('#settings').classList.contains('is-closing'))), '설정 창은 닫힘');
  await p.evaluate(async () => { await fluorite.createFile('2718challenger 시험.md', '[[2718challenger]]'); fluorite.open('2718challenger 시험.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(200);
  assert.ok(await p.$eval('#preview a.internal-link', (a) => a.classList.contains('is-unresolved')), '[[2718challenger]] 는 이제 보통 링크');
  ok('숨은 기능: ```matrix 글자 비, 그래프·설정에서 코나미 커맨드 → 8비트 모드, 버전 일곱 번 → 감사 편지 노트');

  // 1.14: 한글(.hwpx) 내보내기 – 수식은 한글 수식 개체로
  assert.deepStrictEqual(await p.evaluate(() => [
    FluoriteHwp.latexToHwp('\\frac{a}{b}'), FluoriteHwp.latexToHwp('x^2 \\le \\sqrt[3]{y}'),
    FluoriteHwp.latexToHwp('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'), FluoriteHwp.latexToHwp('\\sum_{k=1}^{n} \\Gamma \\pm \\text{속도}'),
    (() => { try { FluoriteHwp.latexToHwp('\\mathring{x}'); return 'no'; } catch (e) { return 'throws'; } })(),
    FluoriteHwp.measure('{a} over {b}', 1100)
  ]), ['{{ a } over { b }}', 'x ^{2} leq {root {3} of { y }}', 'pmatrix { 1 & 2 # 3 & 4 }', 'sum _{ k = 1} ^{ n } GAMMA +- {rm "속도" it}', 'throws',
    { width: 1133, height: 2552, baseLine: 66 }], 'LaTeX → 한글 수식, 상자 크기');
  assert.deepStrictEqual(await p.evaluate(() => ['\\lfloor x \\rfloor', '\\overbrace{a+b}^{n}', '\\boxed{E}', '\\begin{array}{cc}1&2\\\\3&4\\end{array}', '\\xrightarrow{\\Delta}', '\\stackrel{?}{=}', '\\color{red}{x}', 'x \\label{a} \\tag{1}']
    .map((t) => FluoriteHwp.latexToHwp(t))),
  ['LEFT lfloor x RIGHT rfloor', '{ a + b } ^{ n }', 'box { E }', 'matrix { 1 & 2 # 3 & 4 }', '{->} ^{ DELTA }', '{ = } ^{?}', '{ x }', 'x ~~ ( {rm "1" it} )'], '한글 수식에 없는 명령은 가까운 꼴로');
  await p.evaluate(async () => {
    await fluorite.createFile('한글 내보내기.md', '# 근의 공식\n\n$ax^2+bx+c=0$ 의 근:\n\n$$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$$\n\n- **굵게** 항목\n\n| 기호 | 수식 |\n| --- | --- |\n| 합 | $\\sum_{i=1}^n i$ |\n\n규칙에 없는 명령 $\\mathring{x}$, 못 바꿈 $\\frac{a$\n');
    fluorite.open('한글 내보내기.md');
  });
  await p.waitForTimeout(300);
  const [hdl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => fluorite.runCommand('export:hwpx'))]);
  const hwpx = require('fs').readFileSync(await hdl.path());
  assert.strictEqual(hwpx.slice(0, 4).toString('latin1'), 'PK\u0003\u0004', 'ZIP');
  assert.strictEqual(hwpx.slice(30, 38).toString(), 'mimetype', 'mimetype 이 맨 앞');
  const hx = hwpx.toString('utf8');
  for (const want of ['application/hwp+zip', '<hp:script>x = {{ - b +- sqrt { b ^{2} - 4 a c }} over {2 a }}</hp:script>', '<hp:script>a x ^{2} + b x + c = 0</hp:script>',
    '<hp:tbl ', '<hp:t>근의 공식</hp:t>', '<hh:bold/>', '<hh:bullet id="1" char="•"', 'font="HancomEQN"', '$\\frac{a$']) assert.ok(hx.includes(want), '한글 문서 안: ' + want);
  await p.waitForTimeout(100);
  assert.ok(/수식 1개는 한글 수식으로 바꾸지 못해/.test(await p.evaluate(() => [...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' '))), '못 바꾼 수식 알림');
  await p.evaluate(() => { fluorite.runCommand('view:edit'); navigator.clipboard.writeText = (t) => { window.__clip = t; return Promise.resolve(); }; });
  await p.evaluate(() => { const v = fluorite.editor.view, d = v.state.doc.toString(); v.dispatch({ selection: { anchor: d.indexOf('bx') } }); });
  await p.evaluate(() => fluorite.runCommand('edit:copy-hwp-eq')); await p.waitForTimeout(100);
  assert.strictEqual(await p.evaluate(() => window.__clip), 'a x ^{2} + b x + c = 0', '커서 아래 수식을 한글 수식으로 복사');
  ok('한글(.hwpx) 내보내기: 제목·목록·표·수식(한글 수식 개체·상자 크기), 못 바꾼 수식은 글자로 남기고 알림, 커서 아래 수식을 한글 수식으로 복사');
  // 한글(.hwpx) 가져오기: 방금 내보낸 문서를 다시 노트로 (제목 · 수식 · 목록 · 표)
  {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => fluorite.runCommand('import:hwpx'))]);
    await chooser.setFiles({ name: '되가져오기.hwpx', mimeType: 'application/hwp+zip', buffer: hwpx });
    await p.waitForFunction(() => fluorite.files().has('되가져오기.md') || [...fluorite.files().keys()].some((k) => k.endsWith('/되가져오기.md')), null, { timeout: 5000 });
    const back = await p.evaluate(() => { const k = [...fluorite.files().keys()].find((x) => /(^|\/)되가져오기\.md$/.test(x)); return { k, md: fluorite.files().get(k).content, cur: fluorite.current }; });
    for (const want of ['# 근의 공식', '$a x^{2} + b x + c = 0$', '$$\nx = \\frac{- b \\pm \\sqrt{b^{2} - 4 a c}}{2 a}\n$$', '- **굵게** 항목', '| 기호 | 수식 |', '| 합 | $\\sum_{i = 1}^{n} i$ |'])
      assert.ok(back.md.includes(want), '되가져온 노트에: ' + want + '\n' + back.md);
    assert.ok(back.cur === back.k, '가져온 노트를 엶');
    // 한글 프로그램이 만든 것처럼: 개요 스타일 · 글머리 문단 · 합친 칸 · 각주 · 고정폭 · 음영 · 위첨자
    const md2 = await p.evaluate(() => {
      const NS = 'xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"';
      const enc = (x) => new TextEncoder().encode(x);
      const cp = (id, inner, o) => '<hh:charPr id="' + id + '" height="1000" shadeColor="' + ((o && o.shade) || 'none') + '"><hh:fontRef hangul="' + ((o && o.font) || 0) + '" latin="' + ((o && o.font) || 0) + '"/>' + inner + '<hh:underline type="' + (o && o.u ? 'BOTTOM' : 'NONE') + '"/><hh:strikeout shape="NONE"/></hh:charPr>';
      const pp = (id, head, level, left) => '<hh:paraPr id="' + id + '"><hh:heading type="' + head + '" level="' + level + '"/><hh:margin><hc:left value="' + (left || 0) + '"/></hh:margin></hh:paraPr>';
      const header = '<hh:head ' + NS + '><hh:fontfaces><hh:fontface lang="HANGUL"><hh:font id="0" face="함초롬바탕"/><hh:font id="1" face="굴림체"/></hh:fontface><hh:fontface lang="LATIN"><hh:font id="0" face="함초롬바탕"/><hh:font id="1" face="Consolas"/></hh:fontface></hh:fontfaces>' +
        cp(0, '') + cp(1, '<hh:bold/>') + cp(2, '<hh:italic/>', { u: 1 }) + cp(3, '', { font: 1 }) + cp(4, '', { shade: '#FFFF00' }) + cp(5, '<hh:supscript/>') +
        pp(0, 'NONE', 0) + pp(1, 'OUTLINE', 0) + pp(2, 'BULLET', 0, 1000) + pp(3, 'BULLET', 1, 3000) +
        '<hh:style id="0" name="바탕글" paraPrIDRef="0"/><hh:style id="1" name="개요 1" engName="Outline 1" paraPrIDRef="1"/><hh:style id="2" name="개요 2" engName="Outline 2" paraPrIDRef="1"/></hh:head>';
      const run = (c, t) => '<hp:run charPrIDRef="' + c + '"><hp:t>' + t + '</hp:t></hp:run>';
      const P = (st, pa, r) => '<hp:p paraPrIDRef="' + pa + '" styleIDRef="' + st + '">' + r + '</hp:p>';
      const tc = (r, c, t, cs) => '<hp:tc><hp:subList>' + P(0, 0, run(0, t)) + '</hp:subList><hp:cellAddr colAddr="' + c + '" rowAddr="' + r + '"/><hp:cellSpan colSpan="' + (cs || 1) + '" rowSpan="1"/></hp:tc>';
      const sec = '<hs:sec ' + NS + '>' + P(1, 1, run(0, '서론')) + P(2, 1, run(0, '배경')) +
        P(0, 0, run(1, '굵은 글') + run(0, ', ') + run(2, '기울인 밑줄') + run(0, ', ') + run(3, 'print(x)') + run(0, ', ') + run(4, '형광') + run(0, ' E=mc') + run(5, '2') + run(0, ' *별표*')) +
        P(0, 2, run(0, '사과')) + P(0, 3, run(0, '작은 사과')) +
        P(0, 0, '<hp:run charPrIDRef="0"><hp:tbl rowCnt="2" colCnt="3"><hp:tr>' + tc(0, 0, '과목') + tc(0, 1, '점수') + tc(0, 2, 'a | b') + '</hp:tr><hp:tr>' + tc(1, 0, '수학') + tc(1, 1, '95', 2) + '</hp:tr></hp:tbl></hp:run>') +
        P(0, 0, run(0, '글') + '<hp:run charPrIDRef="0"><hp:ctrl><hp:footNote><hp:subList>' + P(0, 0, run(0, '각주 내용')) + '</hp:subList></hp:footNote></hp:ctrl></hp:run>') + '</hs:sec>';
      return FluoriteHwpxImport.toMarkdown([{ name: 'mimetype', data: enc('application/hwp+zip') }, { name: 'Contents/header.xml', data: enc(header) }, { name: 'Contents/section0.xml', data: enc(sec) }]).markdown;
    });
    assert.strictEqual(md2, '# 서론\n\n## 배경\n\n**굵은 글**, *++기울인 밑줄++*, `print(x)`, ==형광== E=mc^2^ \\*별표\\*\n\n- 사과\n    - 작은 사과\n\n| 과목 | 점수 | a \\| b |\n| --- | --- | --- |\n| 수학 | 95 |   |\n\n글[^1]\n\n[^1]: 각주 내용\n', md2);
    ok('한글(.hwpx) 가져오기: 내보낸 문서 되가져오기(제목·수식·목록·표), 한글이 만든 문서의 개요·글머리·합친 칸·각주·고정폭·음영·첨자');
  }
  // 폴더 · 노트 색과 아이콘: 오른쪽 클릭 → 색 · 아이콘, 탭에도, 이름 바꾸기 · 지우기를 따라감
  {
    await p.evaluate(async () => { await fluorite.createFile('과목/수학.md', '수학'); await fluorite.createFile('과목/영어.md', '영어'); fluorite.open('과목/수학.md'); });
    await p.waitForTimeout(200);
    await p.click('.tree-item[data-folder="과목"]', { button: 'right' }); await p.click('.menu-item:has-text("색 · 아이콘")');
    await p.click('.ts-pop .ts-color[data-c="blue"]'); await p.click('.ts-pop .ts-icon[data-i="sigma"]'); await p.keyboard.press('Escape');
    await p.click('.tree-item[data-path="과목/수학.md"]', { button: 'right' }); await p.click('.menu-item:has-text("색 · 아이콘")');
    await p.click('.ts-pop .ts-color[data-c="red"]'); await p.click('.ts-pop .ts-icon[data-i="calculator"]'); await p.click('.ts-pop .ts-done');
    const ts = () => p.evaluate(() => {
      const f = document.querySelector('.tree-item[data-folder="과목"]'), n = [...document.querySelectorAll('.tree-item.is-file')].find((x) => /수학|산수/.test(x.dataset.path));
      const tab = document.querySelector('.tab.is-active .tab-icon');
      return { f: f && f.dataset.tc + ':' + !!f.querySelector('.tree-icon svg'), n: n && n.dataset.path + ':' + n.dataset.tc + ':' + !!n.querySelector('.tree-icon'), color: n && getComputedStyle(n.querySelector('.name')).color, tab: tab && tab.dataset.tc };
    });
    let r = await ts();
    assert.deepStrictEqual([r.f, r.n, r.color, r.tab], ['blue:true', '과목/수학.md:red:true', 'rgb(229, 72, 77)', 'red'], JSON.stringify(r));
    await p.evaluate(async () => { await fluorite.rename('과목/수학.md', '과목/산수.md'); fluorite.open('과목/산수.md'); }); await p.waitForTimeout(200);
    r = await ts();
    assert.strictEqual(r.n, '과목/산수.md:red:true', '이름을 바꿔도 색 · 아이콘 유지: ' + JSON.stringify(r));
    await p.evaluate(async () => { await fluorite.deletePath('과목/산수.md', { quiet: true }); await fluorite.createFile('과목/산수.md', '새'); fluorite.open('과목/산수.md'); }); await p.waitForTimeout(200);
    r = await ts();
    assert.ok(/:undefined:false$/.test(r.n), '지운 노트의 색은 남지 않음: ' + r.n);
    ok('폴더 · 노트 색과 아이콘: 오른쪽 클릭으로 고르기, 탭 아이콘, 이름 바꾸기를 따라가고 지우면 사라짐');
  }

  // 1.15: 처음 쓰는 분을 위한 사용 설명서, 파일 목록에서 끌어서 옮기기
  assert.ok(await p.evaluate(() => typeof window.FL_MANUAL === 'string' && window.FL_MANUAL.includes('수식(LaTeX) 처음 쓰기')), '사용 설명서 내용');
  await p.evaluate(() => fluorite.runCommand('help:manual')); await p.waitForTimeout(300);
  assert.strictEqual(await cur(), 'Fluorite 사용 설명서.md', '사용 설명서 열기');
  await p.evaluate(async () => { await fluorite.createFile('끌기/옮길 노트.md', '[형석](../광물 노트/형석.md)'); await fluorite.createFile('끌기 상자/안.md', 'x'); await fluorite.createFile('끌기 목적지/a.md', 'y'); });
  await p.waitForTimeout(300);
  const fileList = () => p.evaluate(() => [...fluorite.files().keys()]);
  await p.locator('.tree-item[data-path="끌기/옮길 노트.md"]').dragTo(p.locator('.tree-item[data-folder="끌기 목적지"]'));
  await p.waitForTimeout(400);
  assert.ok((await fileList()).includes('끌기 목적지/옮길 노트.md'), '노트 → 폴더');
  await p.locator('.tree-item[data-folder="끌기 상자"]').dragTo(p.locator('.tree-item[data-folder="끌기 목적지"]'));
  await p.waitForTimeout(400);
  assert.ok((await fileList()).includes('끌기 목적지/끌기 상자/안.md'), '폴더 → 폴더');
  await p.locator('.tree-item[data-folder="끌기 목적지"]').dragTo(p.locator('.tree-item[data-folder="끌기 목적지/끌기 상자"]'));
  await p.waitForTimeout(300);
  assert.ok((await fileList()).includes('끌기 목적지/끌기 상자/안.md'), '자기 안으로는 못 옮김');
  await p.locator('.tree-item[data-path="끌기 목적지/옮길 노트.md"]').dragTo(p.locator('#tree'), { targetPosition: { x: 40, y: (await p.locator('#tree').boundingBox()).height - 10 } });
  await p.waitForTimeout(400);
  assert.ok((await fileList()).includes('옮길 노트.md'), '빈 곳에 놓으면 맨 위로');
  ok('사용 설명서(처음 쓰는 분께) 열기, 파일 목록에서 노트·폴더를 끌어서 옮기기');

  // 화학식 · 함수 그래프 · Mermaid (읽기 보기와 편집기)
  await p.evaluate(async () => { await fluorite.createFile('과학/그림 노트.md', '# 그림\n\n$\\ce{2H2 + O2 -> 2H2O}$\n\n```graph\ny = x^2\n```\n\n```mermaid\nflowchart LR\n  A[빛] --> B[광합성]\n```\n\n끝\n'); fluorite.open('과학/그림 노트.md'); fluorite.runCommand('view:read'); });
  await p.waitForSelector('#preview .fl-mermaid svg', { timeout: 20000 });
  assert.ok(await p.evaluate(() => !!document.querySelector('#preview .katex .mord') && !document.querySelector('#preview .katex-error')), '화학식');
  assert.ok(await p.evaluate(() => !!document.querySelector('#preview .fl-graph svg path')), '함수 그래프');
  assert.ok(await p.evaluate(() => document.querySelector('#preview .fl-mermaid svg').textContent.includes('광합성')), 'Mermaid');
  await p.evaluate(() => fluorite.runCommand('view:edit'));
  await p.waitForTimeout(400);
  assert.ok(await p.evaluate(() => document.querySelectorAll('.cm-fl-diagram').length >= 2), '편집기 안에서도 그래프·다이어그램');
  ok('화학식(\\ce), 함수 그래프(```graph), Mermaid 다이어그램 – 읽기 보기와 편집기');

  // 노트 기록: 고치기 전 내용이 남고 되돌릴 수 있다 · 휴지통: 지운 노트 되살리기
  await p.evaluate(async () => {
    await fluorite.createFile('기록/판.md', '첫 판\n');
    fluorite.open('기록/판.md');
    fluorite.editor.view.dispatch({ changes: { from: fluorite.editor.view.state.doc.length, insert: '둘째 줄\n' } });
    await fluorite.flushAll();
  });
  await p.waitForTimeout(300);
  assert.deepStrictEqual(await p.evaluate(async () => (await fluorite.noteHistory.list('기록/판.md')).map((r) => r.content)).then((l) => l.includes('첫 판\n')), true, '고치기 전 판');
  await p.evaluate(() => fluorite.openHistory('기록/판.md'));
  await p.waitForSelector('.history-backdrop:not([hidden]) .history-item');
  assert.ok(await p.evaluate(() => document.querySelector('.history-body .d-line.is-add') !== null), '바뀐 곳 표시');
  await p.click('.history-restore');
  await p.waitForTimeout(300);
  assert.strictEqual(await p.evaluate(() => fluorite.files().get('기록/판.md').content), '첫 판\n', '되돌리기');
  await p.evaluate(() => fluorite.deletePath('기록/판.md'));
  await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => !fluorite.files().has('기록/판.md')), '지움');
  const tr = await p.evaluate(async () => (await fluorite.trash.list()).filter((r) => r.path === '기록/판.md').length);
  assert.ok(tr >= 1, '휴지통에 있음');
  await p.click('.notice .notice-action');
  await p.waitForTimeout(400);
  assert.strictEqual(await p.evaluate(() => fluorite.files().has('기록/판.md') && fluorite.files().get('기록/판.md').content), '첫 판\n', '알림의 되살리기');
  ok('노트 기록(고치기 전 판, 바뀐 곳, 되돌리기), 지운 노트를 휴지통에서 되살리기');

  // 1.18.2: 이름 바꾸기 링크 · 태그 · 제목 북마크 · 번호 목록 들여쓰기 · 인쇄 · 한글 콜아웃 · 소리 첨부 · 그림 크기
  const ren = await p.evaluate(async () => {
    await fluorite.createFile('옮김/원본.md', '# 원본');
    await fluorite.createFile('옮김 참조.md', '[[옮김/원본]] [가](<옮김/원본.md>) [[원본]]\n```\n[[원본]]\n```');
    await fluorite.rename('옮김/원본.md', '옮김2/원본.md');
    const a = fluorite.files().get('옮김 참조.md').content;
    await fluorite.createFile('태그1.md', '---\ntags: [과목/수학]\n---\n`#코드태그`');
    await fluorite.createFile('태그2.md', '#과목 #Tag');
    const uniq = (q) => [...new Set(fluorite.searchVault(q).map((h) => h.path))].sort().join(',');
    return { a, sub: uniq('tag:과목'), code: uniq('tag:코드태그') };
  });
  assert.strictEqual(ren.a, '[[옮김2/원본]] [가](<옮김2/원본.md>) [[원본]]\n```\n[[원본]]\n```', '폴더를 적은 링크·꺾쇠 링크는 새 경로로, 코드 안은 그대로');
  assert.strictEqual(ren.sub, '태그1.md,태그2.md', '#과목 은 #과목/수학 도 포함');
  assert.strictEqual(ren.code, '', '코드 안의 #태그 는 태그가 아님');
  assert.deepStrictEqual(await p.evaluate(async () => { await fluorite.createFile('Case.md', 'a'); await fluorite.createFile('케이스.md', 'b'); return [await fluorite.rename('케이스.md', 'case.md'), await fluorite.rename('Case.md', 'CASE.md')]; }), [null, 'CASE.md'], '대소문자만 다른 이름은 겹침으로 (대소문자만 바꾸기는 됨)');
  await p.evaluate(() => { fluorite.open('수식 입력.md'); fluorite.runCommand('view:edit'); });
  await setDoc('# 첫\n글\n## 둘째\n여기'); await p.evaluate(() => fluorite.runCommand('bookmark:heading'));
  assert.ok((await p.evaluate(() => fluorite.files().size)) && (await p.evaluate(() => { fluorite.runCommand('view:bookmarks'); return [...document.querySelectorAll('.bookmark-item')].map((e) => e.textContent).join('|'); })).includes('둘째'), '커서가 있는 제목 북마크');
  await p.evaluate(() => { fluorite.open('수식 입력.md'); fluorite.runCommand('view:edit'); });
  await setDoc('1. 가\n2. 나\n3. 다'); await p.keyboard.press('Tab');
  assert.strictEqual(await docNow(), '1. 가\n2. 나\n\t1. 다', '번호 목록 들여쓰기 → 1.');
  await p.keyboard.press('Shift+Tab');
  assert.strictEqual(await docNow(), '1. 가\n2. 나\n3. 다', '내어쓰기 → 3.');
  const pr = await p.evaluate(async () => {
    await fluorite.createFile('한글 콜아웃.md', '> [!중요] 제목\n> 내용\n\n![[소리.mp3]]\n\n![설명|40](그림.png)');
    fluorite.open('한글 콜아웃.md'); fluorite.runCommand('view:read'); await new Promise((r) => setTimeout(r, 300));
    const pv = document.querySelector('#preview');
    return { callout: (pv.querySelector('.callout') || {}).dataset?.callout, img: +(pv.querySelector('img[alt="설명"]') || { getAttribute: () => 0 }).getAttribute('width') };
  });
  assert.deepStrictEqual(pr, { callout: 'tip', img: 40 }, '[!중요] → tip 콜아웃, ![설명|40] 크기');
  await p.evaluate(async () => { await fluorite.createFile('별칭 노트.md', '---\naliases: [calculus]\n---\n본문'); });
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+o'); await p.waitForTimeout(150); await p.keyboard.type('calcul', { delay: 15 }); await p.waitForTimeout(200);
  assert.ok((await p.evaluate(() => [...document.querySelectorAll('[role=option], .modal-item, .suggestion-item, .prompt-item')].map((e) => e.textContent).join('|'))).includes('calculus ↳ 별칭 노트'), '빠른 전환기에서 별칭으로 찾기');
  await p.keyboard.press('Escape');
  // 노트 지우기 단축키: 파일 목록에서 Delete, 어디서나 Alt+Delete (둘 다 묻고 휴지통으로). 편집기 안의 Delete 는 글자만
  const shownInput = () => p.evaluate(() => [...document.querySelectorAll('input')].filter((i) => i.offsetParent).map((i) => i.value).join('|'));
  await p.evaluate(async () => { await fluorite.createFile('지울 노트.md', '내용'); await fluorite.createFile('남길 노트.md', '남김'); fluorite.open('남길 노트.md'); fluorite.runCommand('view:edit'); });
  await p.click('.tree-item[data-path="지울 노트.md"]'); await p.waitForTimeout(150);
  await p.keyboard.press('Delete'); await p.waitForTimeout(150);
  assert.ok((await shownInput()).includes('“지울 노트” 노트를 삭제할까요?'), '목록에서 Delete → 묻기');
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  assert.ok(!(await p.evaluate(() => fluorite.files().has('지울 노트.md'))), '확인하면 지워짐');
  await p.evaluate(() => { fluorite.open('남길 노트.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: 0 } }); });
  await p.keyboard.press('Delete'); await p.waitForTimeout(150);
  assert.deepStrictEqual(await p.evaluate(() => [fluorite.files().has('남길 노트.md'), fluorite.editor.getText()]), [true, '김'], '편집기의 Delete 는 글자만');
  await p.keyboard.press('Alt+Delete'); await p.waitForTimeout(150);
  assert.ok((await shownInput()).includes('“남길 노트” 노트를 삭제할까요?'), 'Alt+Delete → 지금 노트 지우기 묻기');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  assert.ok(await p.evaluate(() => fluorite.files().has('남길 노트.md')), 'Esc 면 그대로');
  // 1.19: dm 이 글 아래 줄·글 뒤에서도 바른 수식 블록 / = 로 끝난 수식 계산 / LaTeX 내보내기
  await p.evaluate(() => { fluorite.open('수식 입력.md'); fluorite.runCommand('view:edit'); });
  await setDoc('첫 줄\n\n아래 글', 4); await typeIn('dm');
  assert.ok((await docNow()).startsWith('첫 줄\n$$\n\n$$\n'), 'dm 은 줄 처음에서 블록');
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.cm-line')].some((l) => l.textContent === '아래 글')), '닫는 $$ 아래 글이 수식이 되지 않음');
  await setDoc('다음과 같다'); await typeIn('dm');
  assert.strictEqual(await docNow(), '다음과 같다\n$$\n\n$$\n', '글 뒤의 dm 은 다음 줄에서 블록');
  const calc = await p.evaluate(async () => {
    await fluorite.createFile('계산 시험.md', '$2^{10}=$ $\\frac{1}{2}+\\frac{1}{3}\\approx$ $x=$');
    fluorite.open('계산 시험.md'); fluorite.runCommand('view:read'); await new Promise((r) => setTimeout(r, 300));
    return [...document.querySelectorAll('#preview .katex-html')].map((e) => e.textContent.replace(/\u200b/g, ''));
  });
  assert.ok(calc[0].endsWith('=1024') && calc[1].endsWith('0.8333333333') && calc[2] === 'x=', '수식 계산: ' + JSON.stringify(calc));
  const [tdl] = await Promise.all([p.waitForEvent('download'), p.evaluate(async () => {
    await fluorite.createFile('레이텍.md', '# 제목\n\n**굵게** $x^2$ 50%\n\n$$\n\\frac{a}{b}\n$$\n\n> [!tip] 팁\n> 내용\n\n- [ ] 할 일\n\n각주[^1]\n\n[^1]: 내용');
    fluorite.open('레이텍.md'); fluorite.runCommand('export:tex');
  })]);
  const tex = require('fs').readFileSync(await tdl.path(), 'utf8');
  for (const want of ['\\usepackage{kotex}', '\\section{제목}', '\\textbf{굵게} $x^2$ 50\\%', '\\[\n\\frac{a}{b}\n\\]', '\\begin{tcolorbox}', 'title={팁}', '$\\square$', '\\footnote{내용}', '\\end{document}']) assert.ok(tex.includes(want), 'LaTeX 안: ' + want);
  // 1.19.1: 휴대폰 키보드(Gboard 등)처럼 낱말을 조합해 넣어도 LaTeX Suite 가 동작 (Android 는 EditContext 라 조합 이벤트가 오지 않음)
  {
    const { devices } = require('playwright');
    const mctx = await b.newContext({ ...devices['Pixel 7'] });
    const mp = await mctx.newPage();
    mp.on('pageerror', (e) => errs.push(e.message));
    await mp.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await mp.waitForFunction(() => window.fluorite && window.fluorite.files().size > 0);
    const mcdp = await mctx.newCDPSession(mp);
    const word = async (w, after) => {
      for (let i = 1; i <= w.length; i++) { await mcdp.send('Input.imeSetComposition', { text: w.slice(0, i), selectionStart: i, selectionEnd: i }); await mp.waitForTimeout(20); }
      await mcdp.send('Input.insertText', { text: w }); await mp.waitForTimeout(60);
      if (after) { await mcdp.send('Input.insertText', { text: after }); await mp.waitForTimeout(60); }
    };
    for (const [before, at, seq, want] of [
      ['$$', 1, [['x1']], '$x_{1}$'], ['$$', 1, [['alpha', ' ']], '$\\alpha $'], ['$$', 1, [['a'], ['/'], ['b']], '$\\frac{a}{b}$'],
      ['', 0, [['mk']], '$$'], ['', 0, [['안녕', ' '], ['하세요']], '안녕 하세요']
    ]) {
      await mp.evaluate(async ([before, at]) => { if (!fluorite.files().has('폰 수식.md')) await fluorite.createFile('폰 수식.md', ''); fluorite.open('폰 수식.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: before }, selection: { anchor: at } }); v.focus(); }, [before, at]);
      for (const [w, a] of seq) await word(w, a);
      await mp.waitForTimeout(200);
      assert.strictEqual(await mp.evaluate(() => fluorite.editor.getText()), want, '휴대폰 조합 입력: ' + JSON.stringify(seq));
    }
    await mctx.close();
  }
  // 확대 · 축소: Ctrl+휠 = 글자 크기, 그림 누르면 크게 보기
  await p.evaluate(() => { fluorite.open('수식 입력.md'); fluorite.runCommand('view:edit'); });
  const fsBefore = await p.evaluate(() => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--font-size')));
  const lineW = () => p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.pane .sizer')).maxWidth));
  const lwBefore = await lineW();
  await p.mouse.move(700, 300); await p.keyboard.down('Control'); await p.mouse.wheel(0, -120); await p.mouse.wheel(0, -120); await p.keyboard.up('Control'); await p.waitForTimeout(500);
  assert.strictEqual(await p.evaluate(() => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--font-size'))), fsBefore + 2, 'Ctrl+휠로 글자 크게');
  // 글자를 키우면 읽기 폭도 같은 비율로 넓어진다 (가운데 좁은 띠에 갇히지 않게)
  const lwAfter = await lineW();
  assert.ok(Math.abs(lwAfter - lwBefore * (fsBefore + 2) / fsBefore) < 1, '확대하면 읽기 폭도 넓어짐: ' + lwBefore + ' → ' + lwAfter);
  await p.keyboard.press('Control+Digit0'); await p.waitForTimeout(200);
  await p.evaluate(async () => { await fluorite.createFile('그림 보기.md', '![](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mNk+M9Qz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC)'); fluorite.open('그림 보기.md'); fluorite.runCommand('view:read'); });
  await p.waitForTimeout(400); await p.click('#preview img'); await p.waitForTimeout(200);
  assert.ok(await p.$('.img-zoom'), '그림 크게 보기 열림');
  await p.mouse.move(600, 400); await p.mouse.wheel(0, -300); await p.waitForTimeout(100);
  assert.ok(parseInt(await p.$eval('.img-zoom-pct', (e) => e.textContent)) > 100, '휠로 그림 확대');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  assert.ok(!(await p.$('.img-zoom')), 'Esc 로 닫힘');
  // 화면 나누기 · 빠른 메모 · 잠금 노트
  await p.evaluate(async () => { await fluorite.createFile('교재 노트.md', '# 교재\n\n본문'); await fluorite.createFile('정리 노트.md', '# 정리\n'); fluorite.open('정리 노트.md'); fluorite.runCommand('view:edit'); });
  await p.keyboard.press('Control+Backslash'); await p.waitForTimeout(150); await p.keyboard.type('교재 노트', { delay: 10 }); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  assert.strictEqual(await p.evaluate(() => document.querySelector('.side-name').textContent), '교재 노트', '옆에 열기');
  await p.click('.side-editor .cm-content'); await p.keyboard.press('Control+End'); await p.keyboard.type('\n옆 창에서', { delay: 10 }); await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => fluorite.files().get('교재 노트.md').content.endsWith('옆 창에서') && fluorite.current === '정리 노트.md'), '옆 창에서 편집, 주 창은 그대로');
  await p.evaluate(() => fluorite.runCommand('pane:side-current')); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.querySelector('.side-editor').hidden && /읽기만/.test(document.querySelector('.side-note').textContent)), '같은 노트는 옆 창에서 읽기만');
  await p.evaluate(() => fluorite.runCommand('pane:side-close'));
  await p.keyboard.press('Control+Alt+KeyN'); await p.waitForTimeout(150);
  await p.fill('.quick-text', '갑자기 떠오른 생각'); await p.keyboard.press('Control+Enter'); await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => [...fluorite.files()].some(([k, v]) => /\d{4}-\d{2}-\d{2}\.md$/.test(k) && /- \d\d:\d\d 갑자기 떠오른 생각\n$/.test(v.content))), '빠른 메모 → 오늘의 노트 끝에');
  await p.evaluate(async () => { await fluorite.createFile('비밀.md', '# 비밀\n\n아무도 몰라'); fluorite.open('비밀.md'); fluorite.runCommand('view:edit'); fluorite.runCommand('note:lock'); });
  await p.fill('.lock-dialog [name=p1]', 'pass1234'); await p.fill('.lock-dialog [name=p2]', 'pass1234'); await p.click('.lock-dialog .mod-cta'); await p.waitForTimeout(700);
  assert.ok(await p.evaluate(() => { const c = fluorite.files().get('비밀.md').content; return c.includes('fluorite-lock') && !c.includes('아무도 몰라'); }), '잠그면 파일에는 암호문만');
  await p.evaluate(() => fluorite.runCommand('note:relock')); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => !document.querySelector('.lock-screen').hidden), '다시 잠그면 잠금 화면');
  await p.fill('.lock-input', 'wrong'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  assert.ok((await p.$eval('.lock-err', (e) => e.textContent)).includes('맞지 않'), '틀린 비밀번호');
  await p.fill('.lock-input', 'pass1234'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  assert.strictEqual(await p.evaluate(() => fluorite.editor.getText()), '# 비밀\n\n아무도 몰라', '맞는 비밀번호로 열림');
  await p.evaluate(() => fluorite.runCommand('note:relock'));
  await p.emulateMedia({ media: 'print' });
  assert.strictEqual(await p.evaluate(() => getComputedStyle(document.querySelector('#editor-pane')).display), 'none', '인쇄할 때 편집기는 숨김 (두 번 찍히지 않게)');
  await p.emulateMedia({ media: 'screen' });
  ok('화면 나누기(옆 창 편집 · 같은 노트는 읽기만), 빠른 메모(Ctrl+Alt+N → 오늘의 노트), 잠금 노트(암호문만 저장 · 잠금 화면 · 비밀번호) / 확대 · 축소(Ctrl+휠 글자 크기 · 읽기 폭 함께, 그림 크게 보기) / 휴대폰 키보드 조합 입력에서 LaTeX Suite(x1 · alpha · a/b · mk) / dm 블록(글 아래 줄 · 글 뒤), 수식 계산($2^{10}=$ → 1024), LaTeX 내보내기 / 노트 지우기: 목록에서 Delete · Alt+Delete (묻고 지움, 편집기 Delete 는 글자만) / 이름 바꾸기([[폴더/노트]] · <꺾쇠> · 코드 안 제외), 태그(하위 태그 · 코드 제외), 제목 북마크, 번호 목록 Tab, 한글 콜아웃 · 그림 크기, 인쇄에 편집기 숨김');

  // 문법 겹쳐 쓰기 · 아래 루비 – 편집기(라이브 프리뷰)와 읽기 보기
  await p.evaluate(async () => {
    await fluorite.createFile('겹쳐 쓰기.md', '**"인용"**은 ~~==둘==~~는 x^**2**^ **#태그** [[겹쳐 쓰기|**굵은** 별칭]]\n\n{漢字||かんじ} {漢字|かんじ||kanji}\n\n끝');
    fluorite.open('겹쳐 쓰기.md'); fluorite.runCommand('view:split');
    const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } });
  });
  await p.waitForTimeout(500);
  const nest = await p.evaluate(() => ({
    strong: Array.from(document.querySelectorAll('.cm-content .cm-fl-strong')).map((e) => e.textContent),
    supStrong: !!document.querySelector('.cm-content .cm-fl-sup .cm-fl-strong, .cm-content .cm-fl-strong .cm-fl-sup'),
    strikeMark: !!document.querySelector('.cm-content .cm-fl-strike .cm-fl-mark, .cm-content .cm-fl-mark .cm-fl-strike'),
    tag: !!document.querySelector('.cm-content .cm-fl-strong .cm-fl-tag, .cm-content .cm-fl-tag'),
    aliasWidget: !!document.querySelector('.cm-content .cm-fl-wikilink-widget a.internal-link strong'),
    rubyUnder: document.querySelectorAll('.cm-content ruby.ruby-under').length,
    pv: { strong: !!document.querySelector('#preview strong + *, #preview strong'), under: document.querySelectorAll('#preview ruby.ruby-under').length, both: document.querySelectorAll('#preview ruby.ruby-both > ruby').length }
  }));
  assert.ok(nest.strong.some((t) => t.includes('"인용"')) && nest.supStrong && nest.strikeMark && nest.tag && nest.aliasWidget && nest.rubyUnder === 2 && nest.pv.under === 2 && nest.pv.both === 1, JSON.stringify(nest));
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\n\n漢字' }, selection: { anchor: v.state.doc.length + 2, head: v.state.doc.length + 4 } }); fluorite.runCommand('fmt:ruby-under'); });
  assert.ok((await p.evaluate(() => fluorite.editor.getText())).endsWith('{漢字||}'), 'Alt+Shift+R: 아래 읽기 표기 넣기');
  // 링크 글이 수식 · 루비뿐이어도 편집기에서 링크로 (누르면 열림), [^위^](주소) 는 각주가 아니라 링크
  await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '[$x^2$](https://a.b) [{漢字|かんじ}](https://c.d) [^위^](https://e.f)\n\n끝' }, selection: { anchor: 0 } }); v.dispatch({ selection: { anchor: v.state.doc.length } }); });
  await p.waitForTimeout(300);
  assert.deepStrictEqual(await p.evaluate(() => Array.from(document.querySelectorAll('.cm-content .cm-fl-link-widget a[href], .cm-content .cm-fl-link')).map((a) => a.getAttribute('href') || a.dataset.flUrl)), ['https://a.b', 'https://c.d', 'https://e.f'], '편집기의 링크');
  ok('문법 겹쳐 쓰기(조사 붙은 굵게 · 취소선 안 형광펜 · 첨자 안 굵게 · 굵게 안 태그 · 별칭 서식)와 아래 · 위아래 루비가 편집기와 읽기 보기에서, 아래 읽기 표기 명령');

  // 자동완성: 기본 글자 아이콘(🔑 𝑡 ƒ 𝐶) 대신 앱의 선 아이콘 · 형광펜은 색 동그라미, 줄 맨 앞에서 연 목록도 화면에 보임
  {
    await p.evaluate(async () => { await fluorite.createFile('자동완성 아이콘.md', '첫 줄\n\n'); fluorite.open('자동완성 아이콘.md'); fluorite.runCommand('view:edit'); });
    await p.waitForTimeout(300);
    const look = [];
    for (const t of ['```', '/', '[[', '=={', '> [!']) {
      await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '첫 줄\n\n' }, selection: { anchor: 5 } }); v.focus(); });
      await p.keyboard.type(t, { delay: 40 }); await p.waitForTimeout(500);
      look.push(await p.evaluate(() => { const tip = document.querySelector('.cm-tooltip-autocomplete'); return tip && { old: tip.querySelectorAll('.cm-completionIcon').length, mine: tip.querySelectorAll('.cm-fl-cicon svg, .cm-fl-cicon.is-color').length > 0, shown: tip.getBoundingClientRect().top > 0 }; }));
      await p.keyboard.press('Escape');
    }
    assert.ok(look.every((x) => x && x.old === 0 && x.mine && x.shown), JSON.stringify(look));
    ok('자동완성 목록(```언어 · / 명령 · [[링크 · 형광펜 색 · 콜아웃)이 앱의 선 아이콘으로, 줄 맨 앞에서 연 목록도 화면에 보임');
  }
  // 자동완성 고른 뒤 · 표를 손으로 치기 · 표 칸 안 [[링크
  {
    const setDoc = (t, at) => p.evaluate(([t, at]) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: at == null ? t.length : at } }); v.focus(); }, [t, at]);
    const doc = () => p.evaluate(() => fluorite.editor.view.state.doc.toString());
    const tip = () => p.evaluate(() => [...document.querySelectorAll('.cm-tooltip-autocomplete li .cm-completionLabel')].map((x) => x.textContent));
    const typeKeys = async (steps) => { for (const x of steps) { if (x.startsWith('@')) await p.keyboard.press(x.slice(1)); else await p.keyboard.type(x, { delay: 30 }); await p.waitForTimeout(x.startsWith('@') ? 120 : 350); } };
    await setDoc(''); await typeKeys(['[[Fluorite 문', '@Enter', ' 끝']);
    assert.strictEqual(await doc(), '[[Fluorite 문법 안내]] 끝', '링크를 고르면 커서가 ]] 뒤로');
    await setDoc(''); await typeKeys(['[[Fluorite 문', '@Tab']);
    assert.strictEqual(await doc(), '[[Fluorite 문법 안내]]', 'Tab 으로도 고르기 (들여쓰기 아님)');
    await setDoc(''); await typeKeys(['=={', '@Enter', '글']);
    assert.strictEqual(await doc(), '=={red}글', '형광펜 색: 빨강이 먼저, 고르면 } 뒤로');
    await setDoc(''); await typeKeys(['> [!', '@Enter']);
    assert.strictEqual(await doc(), '> [!note] ', '콜아웃: note 가 먼저');
    await setDoc(''); await typeKeys(['```js']);
    assert.strictEqual((await tip())[0], 'js', '```js → JavaScript');
    await p.keyboard.press('Escape');
    await setDoc(''); await typeKeys(['```다', '@Enter']);
    assert.strictEqual(await doc(), '```mermaid', '```다이어그램 → mermaid (보기가 알아보는 이름)');
    await setDoc('```js\nlet a\n'); await typeKeys(['```']);
    assert.deepStrictEqual(await tip(), [], '닫는 ``` 에서는 언어 목록 없음');
    await setDoc(''); await typeKeys(['| 가 | 나 |', '@Enter', '| - | - |', '@Enter', '다', '@Tab', '라', '@Enter', '@Enter', '아래']);
    assert.strictEqual(await doc(), '| 가 | 나 |\n| - | - |\n| 다 | 라 |\n\n아래', '표를 손으로 쳐도 글이 사라지지 않고, 빈 행 Enter 로 표가 끝나며 빈 줄을 둔다');
    await setDoc('| 가 | 나 |\n| - | - |\n| 다 | 라 |\n\n끝', 0);
    await p.evaluate(() => fluorite.editor.view.contentDOM.blur()); await p.waitForTimeout(200);
    await p.click('.cm-fl-tcell[data-r="1"][data-c="1"]'); await p.keyboard.press('End');
    await typeKeys([' [[Fluorite 문']);
    await p.waitForSelector('.cm-fl-cell-suggest li', { timeout: 3000 });
    await typeKeys(['@Enter', ' 끝']);
    assert.ok((await doc()).includes('| 라 [[Fluorite 문법 안내]] 끝 |'), '표 칸 안 [[ 자동완성: ' + JSON.stringify(await doc()));
    await p.keyboard.press('Escape');
    ok('자동완성: 고르면 커서가 ]] · } 뒤로, Tab 으로 고르기, 콜아웃 · 형광펜 순서, ```js · ```다이어그램, 닫는 ``` 에서 안 뜸, 표를 손으로 치기, 표 칸 안 [[링크');
  }
  // 수식: 펼친 이름 뒤 빈칸은 _ ^ ( 앞에서 사라짐, 다른 노트의 \newcommand 를 처음부터 앎, \si · \dv
  {
    await p.evaluate(async () => {
      await fluorite.createFile('수식 정의.md', '$$\n\\newcommand{\\RRR}{\\mathbb{R}}\n$$\n');
      await fluorite.createFile('수식 쓰기.md', '$x \\in \\RRR$, $\\si{m/s}$, $\\dv{y}{x}$\n');
      fluorite.open('수식 쓰기.md'); fluorite.runCommand('view:read');
    });
    await p.waitForTimeout(800);
    const red = await p.evaluate(() => document.querySelectorAll('#preview .katex-html [style*="cc0000"], #preview .katex-error').length);
    assert.strictEqual(red, 0, '정의 노트를 열지 않아도 \\RRR · \\si · \\dv 가 그려짐');
    await p.evaluate(() => { fluorite.open('수식 쓰기.md'); fluorite.runCommand('view:edit'); }); await p.waitForTimeout(300);
    const setDoc = (t) => p.evaluate((t) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: t.length } }); v.focus(); }, t);
    const doc = () => p.evaluate(() => fluorite.editor.view.state.doc.toString());
    await setDoc('$'); await p.keyboard.type('max_', { delay: 40 }); await p.waitForTimeout(150);
    assert.strictEqual(await doc(), '$\\max_');
    await setDoc('$'); await p.keyboard.type('sin^2(x)', { delay: 40 }); await p.waitForTimeout(150);
    assert.strictEqual(await doc(), '$\\sin^2(x)');
    await setDoc('$'); await p.keyboard.type('sin x', { delay: 40 }); await p.waitForTimeout(150);
    assert.strictEqual(await doc(), '$\\sin x', '빈칸은 하나');
    ok('수식: 펼친 이름 뒤 빈칸이 _ ^ ( 앞에서 사라짐, 다른 노트의 \\newcommand · \\si · \\dv 가 처음부터 그려짐');
  }
  // 수식 미리보기 말풍선: 첫 줄 수식은 아래로(제목을 덮지 않음) · 치는 동안 사라지지 않고 바뀜 · = 계산 답 · Esc · 표 칸 안
  {
    const setDoc = (t, at) => p.evaluate(([t, at]) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: at } }); v.focus(); }, [t, at]);
    const tipInfo = () => p.evaluate(() => {
      const t = document.querySelector('.cm-fl-math-tip'); if (!t) return null;
      const r = t.getBoundingClientRect(), title = document.querySelector('#title').getBoundingClientRect();
      return { tex: (t.querySelector('annotation') || {}).textContent, text: (t.querySelector('.katex-html') || {}).textContent, overTitle: r.top < title.bottom && r.bottom > title.top, hidden: r.top < -1000 };
    });
    await setDoc('$\\frac{a}{b}$ 첫 줄', 3); await p.waitForTimeout(800);
    let ti = await tipInfo();
    assert.ok(ti && ti.tex === '\\frac{a}{b}' && !ti.overTitle && !ti.hidden, '첫 줄 수식 말풍선은 보이고 제목을 덮지 않음 ' + JSON.stringify(ti));
    await p.keyboard.type('+c', { delay: 40 });
    ti = await tipInfo();
    assert.ok(ti, '치는 동안 말풍선이 사라지지 않음');
    await p.waitForTimeout(250);
    assert.strictEqual((await tipInfo()).tex, '\\f+crac{a}{b}', '치는 대로 바뀜');
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    assert.strictEqual(await tipInfo(), null, 'Esc 로 닫힘');
    await setDoc('$a = 3$\n\n$a^2 + 1 =$ 끝', 13); await p.waitForTimeout(800);
    assert.strictEqual((await tipInfo()).text, 'a2+1=10', '= 로 끝난 수식은 노트의 정의로 계산한 답까지');
    await setDoc('| 식 | 값 |\n| - | - |\n| $x^2$ | 1 |\n\n끝', 0);
    await p.evaluate(() => fluorite.editor.view.contentDOM.blur()); await p.waitForTimeout(250);
    await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]'); await p.keyboard.press('End'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200);
    assert.strictEqual((await tipInfo() || {}).tex, 'x^2', '표 칸 안 수식 미리보기');
    await p.keyboard.press('Escape');
    ok('수식 미리보기: 첫 줄은 아래로(제목을 덮지 않음), 치는 동안 바로 바뀜, = 계산 답, Esc 로 닫기, 표 칸 안 수식');
  }
  // 긴 문서 (1500절 · 약 18000줄): 읽기 보기 개요 · 제목 링크가 그 제목으로 (화면 밖 블록은 어림 높이), 편집 중 개요 = 읽기 개요, 상태 막대
  {
    const N = 1500;
    await p.evaluate(async (N) => {
      const out = [];
      for (let i = 1; i <= N; i++) {
        out.push('## ' + i + '. 절 `코드` 제목 ' + i, '', '문단 ' + i + ' **굵게** [[Fluorite 문법 안내]] $x_' + i + '^2$.', '', '- 항목 ' + i, '');
        if (i % 3 === 0) out.push('$$', '\\int_0^{' + i + '} x\\,dx', '$$', '');
        if (i % 4 === 0) out.push('| 이름 | 값 |', '| --- | --- |', '| a' + i + ' | ' + i + ' |', '');
        if (i % 5 === 0) out.push('```', '# 코드 안은 제목 아님', '```', '');
      }
      await fluorite.createFile('긴 문서.md', out.join('\n'));
      await fluorite.createFile('긴 링크.md', '[[긴 문서#1111. 절 코드 제목 1111]]');
      fluorite.open('긴 문서.md'); fluorite.runCommand('view:read'); fluorite.runCommand('view:outline');
    }, N);
    await p.waitForTimeout(1500);
    const readTop = () => p.evaluate(() => { const pane = document.querySelector('#preview-pane').getBoundingClientRect(); const h = [...document.querySelectorAll('#preview h2')].find((e) => { const r = e.getBoundingClientRect(); return r.bottom > pane.top && r.top < innerHeight; }); return h ? h.textContent.replace(/\s+/g, ' ') : null; });
    assert.ok(await p.evaluate(() => document.querySelector('#preview').classList.contains('is-long')), '긴 문서 표시');
    const readOutline = await p.$$eval('.outline-item', (b) => b.map((x) => x.dataset.line + ' ' + x.textContent));
    assert.strictEqual(readOutline.length, N);
    for (const k of [1200, 37, 900]) {
      await p.click('.outline-item >> nth=' + (k - 1)); await p.waitForTimeout(1000);
      assert.strictEqual(await readTop(), k + '. 절 코드 제목 ' + k, '읽기 보기 개요 ' + k);
    }
    await p.evaluate(() => { fluorite.open('긴 링크.md'); fluorite.runCommand('view:read'); }); await p.waitForTimeout(400);
    await p.click('#preview a.internal-link'); await p.waitForTimeout(1300);
    assert.strictEqual(await readTop(), '1111. 절 코드 제목 1111', '[[긴 문서#제목]] 링크');
    await p.evaluate(() => fluorite.runCommand('view:edit')); await p.waitForTimeout(400);
    await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, insert: ' ' } }); v.dispatch({ changes: { from: 0, to: 1 } }); }); await p.waitForTimeout(1500);
    assert.deepStrictEqual(await p.$$eval('.outline-item', (b) => b.map((x) => x.dataset.line + ' ' + x.textContent)), readOutline, '편집 중 개요(가벼운 방식) = 읽기 개요');
    const want = await p.evaluate(() => { const t = fluorite.editor.view.state.doc.toString(); return (t.match(/\S+/g) || []).length; });
    await p.waitForTimeout(1200);
    const words = await p.evaluate(() => +(/단어 ([\d,]+)/.exec(document.querySelector('#status').textContent) || [0, '0'])[1].replace(/,/g, ''));
    assert.strictEqual(words, want, '상태 막대 단어 수');
    ok('긴 문서(1500절): 읽기 보기 개요 · [[노트#제목]] 링크가 그 제목으로, 편집 중 개요 = 읽기 개요, 상태 막대 단어 수');
  }
  // 표 칸 안 서식 단축키: 형광펜(Ctrl+Shift+H) · 형광펜 색(Ctrl+Alt+H, 칸이 초점을 잃어도 그 칸에) · 밑줄 · 취소선
  {
    await p.evaluate(async () => { await fluorite.createFile('표 서식.md', '| 가 | 나 |\n| - | - |\n| 사과 | 배 |\n\n끝'); fluorite.open('표 서식.md'); fluorite.runCommand('view:edit'); });
    await p.waitForTimeout(400);
    const row = () => p.evaluate(() => fluorite.editor.view.state.doc.toString().split('\n')[2]);
    await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]'); await p.waitForTimeout(150); await p.keyboard.press('Control+a');
    await p.keyboard.press('Control+Shift+KeyH'); await p.waitForTimeout(200);
    assert.strictEqual(await row(), '| ==사과== | 배 |', '칸 안 형광펜');
    await p.keyboard.press('Control+Shift+KeyH'); await p.waitForTimeout(200);
    assert.strictEqual(await row(), '| 사과 | 배 |', '다시 누르면 벗김');
    await p.keyboard.press('Control+Alt+KeyH'); await p.waitForTimeout(200); await p.keyboard.type('빨강'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    assert.strictEqual(await row(), '| =={red}사과== | 배 |', '형광펜 색 고르기 → 그 칸에');
    await p.keyboard.press('Control+Alt+KeyH'); await p.waitForTimeout(200); await p.keyboard.type('파랑'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    assert.strictEqual(await row(), '| =={blue}사과== | 배 |', '다른 색을 고르면 색만 바꿈');
    await p.click('.cm-fl-tcell[data-r="1"][data-c="1"]'); await p.waitForTimeout(150); await p.keyboard.press('Control+a');
    await p.keyboard.press('Control+KeyU'); await p.keyboard.press('Control+Shift+KeyX'); await p.waitForTimeout(250);
    assert.strictEqual(await row(), '| =={blue}사과== | ++~~배~~++ |', '밑줄 · 취소선 (고른 글이 그대로라 안쪽에 겹침)');
    await p.keyboard.press('Escape');
    ok('표 칸 안 서식 단축키: 형광펜(켜기 · 끄기) · 형광펜 색 고르기(그 칸에, 색 바꾸기) · 밑줄 · 취소선');
  }
  // 계획표: 시각 열이 있는 표를 알아보고, 시간 한꺼번에 밀기 · 이 행부터 · 끝낸 일 · 다음 행 · 요약 · 읽기 보기 · 틀 넣기
  {
    const pic = '| 2026-12-12 | 과제 | 添 |\n|:---|:---:|---:|\n| 10:00~10:15 | ==청1 오답== | 力 |\n| ~11:25 | 셀테2 | 劦 |\n| ~12:30 | 오답 | 速 |\n| ~2:00 | ***점심***, 休 | 終 |\n| ~5:00 | 모의고사 | 夽 |\n| ~9:00 | ~~생명 프린트~~ | 充 |\n| ~12:40 | 영어 교과서 | 剩 |\n\n끝';
    await p.evaluate(async (t) => { await fluorite.createFile('계획.md', t); fluorite.open('계획.md'); fluorite.runCommand('view:edit'); }, pic);
    await p.waitForTimeout(500);
    const times = () => p.evaluate(() => fluorite.editor.view.state.doc.toString().split('\n').filter((l) => /^\| *~?\d{1,2}:/.test(l)).map((l) => l.split('|')[1].trim()).join(' '));
    assert.ok(await p.$('.cm-fl-tgrid.is-planner .cm-fl-planner-chip'), '계획표로 알아보고 단추');
    assert.strictEqual(await p.$$eval('.cm-fl-tgrid tr.is-done', (x) => x.length), 1, '취소선 행 = 끝낸 일');
    const answer = async (v) => { await p.waitForTimeout(200); await p.keyboard.press('Control+a'); await p.keyboard.type(v); await p.keyboard.press('Enter'); await p.waitForTimeout(350); };
    await p.click('.cm-fl-planner-chip'); await p.waitForTimeout(200);
    await p.click('#menu .menu-item:has-text("모든 시간 밀기")'); await p.waitForTimeout(200);
    const asked = () => p.evaluate(() => { const see = (s) => { const n = document.querySelector(s); return n.getClientRects().length ? n.textContent : ''; }; return [see('#modal-question'), see('#modal-hint'), document.querySelector('#modal-hint').classList.contains('is-bad')]; });
    assert.deepStrictEqual(await asked(), ['모든 시각을 몇 분 밀까요?', '당기려면 앞에 - 를 붙입니다. 예: 10 · -15 · 1:30 · 1.5시간', false], '무엇을 적는 칸인지 처음 값이 있어도 보임');
    await answer('조금'); assert.ok(/알아보지 못했습니다/.test((await asked())[1]) && (await asked())[2], '잘못 적으면 창을 닫지 않고 그 자리에서 알림');
    await p.keyboard.type('3'); assert.ok(!(await asked())[2], '다시 적기 시작하면 쓰는 법으로'); await answer('30'); assert.ok(!(await p.isVisible('#modal')));
    assert.strictEqual(await times(), '10:30~10:45 ~11:55 ~1:00 ~2:30 ~5:30 ~9:30 ~1:10', '모두 30분 밀기 (12시 넘김)');
    await p.click('.cm-fl-tcell[data-r="4"][data-c="1"]', { button: 'right' }); await p.waitForTimeout(200);
    assert.strictEqual((await p.$$eval('#menu .menu-label, #menu .menu-item', (x) => x.map((n) => n.textContent.trim())))[0], '계획표', '칸 메뉴 맨 위에 계획표');
    await p.click('#menu .menu-item:has-text("이 행부터")'); await answer('-1시간 30분');
    assert.strictEqual(await times(), '10:30~10:45 ~11:55 ~1:00 ~1:00 ~4:00 ~8:00 ~11:40', '4행부터 1시간 30분 당기기');
    await p.click('.cm-fl-tcell[data-r="2"][data-c="1"]', { button: 'right' }); await p.waitForTimeout(200);
    await p.click('#menu .menu-item:has-text("끝낸 일로 표시")'); await p.waitForTimeout(300);
    assert.strictEqual(await p.evaluate(() => fluorite.editor.view.state.doc.toString().split('\n')[3].replace(/\s+/g, ' ')), '| ~11:55 | ~~셀테2~~ | 劦 |', '끝낸 일 = 취소선');
    await p.click('.cm-fl-planner-chip'); await p.waitForTimeout(200);
    await p.click('#menu .menu-item:has-text("다음 시간 행")'); await p.waitForTimeout(350);
    await p.keyboard.type('복습'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    assert.ok(/\| ~3:20 *\| 복습 *\|/.test(await p.evaluate(() => fluorite.editor.view.state.doc.toString())), '다음 시간 행 (같은 길이) + 할 일 칸에 바로 입력');
    await p.click('.cm-fl-planner-chip'); await p.waitForTimeout(200);
    await p.click('#menu .menu-item:has-text("시간 요약")'); await p.waitForTimeout(300);
    assert.strictEqual(await p.$eval('#modal-list .suggestion', (n) => n.textContent.trim()), '전체 16시간 50분 10:30 ~ 3:20', '요약');
    await p.keyboard.press('Escape');
    await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(() => [!!document.querySelector('#preview table.fl-planner'), document.querySelectorAll('#preview tr.is-done').length]), [true, 2], '읽기 보기도 계획표');
    await p.evaluate(async () => { await fluorite.createFile('새 계획.md', '오늘\n'); fluorite.open('새 계획.md'); fluorite.runCommand('view:edit'); const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); });
    await p.waitForTimeout(300);
    await p.evaluate(() => fluorite.runCommand('planner:insert')); await p.waitForTimeout(250);
    await p.keyboard.press('Enter'); await answer('22:00 1:00 60');
    const made = await p.evaluate(() => fluorite.editor.view.state.doc.toString().split('\n'));
    assert.deepStrictEqual(made.slice(4).filter((l) => l.startsWith('|')).map((l) => l.split('|')[1].trim()), ['10:00~11:00', '~12:00', '~1:00'], '틀: 자정 넘기기');
    assert.ok(/^\| \d{4}-\d\d-\d\d \| 과제 \| 확인 \|$/.test(made[2]), '틀 머리: 날짜 · 과제 · 확인');
    await p.evaluate(() => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('~1:00') + 2 } }); v.focus(); });
    await p.evaluate(() => fluorite.runCommand('planner:shift')); await answer('15');
    assert.deepStrictEqual((await p.evaluate(() => fluorite.editor.view.state.doc.toString().split('\n'))).slice(4).filter((l) => l.startsWith('|')).map((l) => l.split('|')[1].trim()), ['10:15~11:15', '~12:15', '~1:15'], '원문 표에서도 명령');
    ok('계획표: 알아보기 · 모두 밀기 · 이 행부터 당기기 · 끝낸 일 · 다음 시간 행 · 요약 · 읽기 보기 · 틀 넣기(자정 넘김) · 원문 표 명령');
  }
  // 입력 창 · 빈 노트 기록 · 공부 기록의 달 이름 · 찾기 막대
  {
    const ask = async (v) => { await p.waitForTimeout(150); await p.keyboard.press('Control+a'); await p.keyboard.type(v); await p.keyboard.press('Enter'); await p.waitForTimeout(300); };
    const hint = () => p.evaluate(() => (document.querySelector('#modal').hidden ? '닫힘' : document.querySelector('#modal-hint').textContent));
    await p.evaluate(() => fluorite.runCommand('folder:new')); await ask('물음/둘째'); assert.strictEqual(await hint(), '닫힘');
    assert.ok(await p.$('.tree-item.is-folder[data-folder="물음/둘째"]'), '/ 로 하위 폴더까지');
    await p.evaluate(() => fluorite.runCommand('folder:new')); await ask('물음'); assert.strictEqual(await hint(), '같은 이름의 폴더가 이미 있습니다.');
    await ask('???'); assert.ok(/쓸 수 있는 글자/.test(await hint())); await ask('물음 2'); assert.strictEqual(await hint(), '닫힘'); assert.ok(await p.$('.tree-item.is-folder[data-folder="물음 2"]'));
    await p.evaluate(async () => { await fluorite.createFile('처음 쓴 글.md', '글'); fluorite.open('처음 쓴 글.md'); fluorite.runCommand('view:edit'); }); await p.waitForTimeout(200);
    await p.evaluate(() => fluorite.openHistory('처음 쓴 글.md')); await p.waitForSelector('.history-empty'); await p.waitForTimeout(150);
    assert.ok(await p.isVisible('.history-empty') && !(await p.isVisible('.history-restore')) && !(await p.isVisible('.history-seg')), '남은 판이 없으면 되돌리기 단추도 없음');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.evaluate(() => fluorite.runCommand('study:open')); await p.waitForTimeout(250);
    const months = await p.$$eval('.study-months span', (x) => x.map((n) => { const r = n.getBoundingClientRect(); return [r.left, r.right]; }));
    assert.ok(months.length >= 11 && months.every(([l], i) => !i || l >= months[i - 1][1]), '달 이름이 겹치지 않음'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.evaluate(() => fluorite.runCommand('editor:find')); await p.waitForSelector('.cm-search');
    const rows = () => p.$$eval('.cm-search > :is(input, button, label)', (x) => { const b = x[0].parentElement.getBoundingClientRect(), m = new Map(); let out = 0; for (const n of x) { const r = n.getBoundingClientRect(); if (r.left < b.left || r.right > b.right + 1) out++; if (n.name !== 'close') { const y = Math.round((r.top + r.bottom) / 2 / 6); m.set(y, (m.get(y) || '') + ' ' + (n.name || n.firstElementChild.name)); } } return { out, rows: [...m.values()].map((t) => t.trim()) }; });
    assert.deepStrictEqual(await rows(), { out: 0, rows: ['search next prev', 'select case re word', 'replace replace replaceAll'] }, '찾기 막대: 찾기 / 바꾸기 / 고르는 것');
    await p.keyboard.press('Escape');
    ok('입력 창: 무엇을 적는지 늘 보이고 틀리면 그 자리에서 알림 · 빈 노트 기록 · 달 이름 · 찾기 막대');
  }
  // 떠 있는 창과 글쇠: 친 글자 · 단축키가 뒤에 가려진 노트를 바꾸지 않음, Tab 은 창 안에서, 닫으면 쓰던 자리로, 팔레트는 고치던 표 칸에
  {
    const text = '# 글\n\n본문 줄입니다.\n\n| 가 | 나 |\n|---|---|\n| 사과 | 배 |\n';
    const doc = () => p.evaluate(() => fluorite.editor.view.state.doc.toString()), inEditor = () => p.evaluate(() => fluorite.editor.hasFocus());
    await p.evaluate(async (t) => { await fluorite.createFile('글쇠/글.md', t); fluorite.open('글쇠/글.md'); fluorite.runCommand('view:edit'); if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar'); fluorite.runCommand('explorer:reveal'); }, text);
    await p.waitForTimeout(300);
    const row = '#tree .tree-item[data-path="글쇠/글.md"]', cmd = (id) => () => p.evaluate((c) => fluorite.runCommand(c), id);
    const layers = { '.graph-view': cmd('graph:open'), '.study-backdrop': cmd('study:open'), '.history-backdrop': cmd('note:history'), '#settings': cmd('app:settings'), '.quick-wrap': cmd('note:quick'), '.lock-dialog-wrap': cmd('note:lock'), '#modal': cmd('note:delete'), '.ts-pop': cmd('note:style') };
    for (const [sel, show] of Object.entries(layers)) {
      await p.evaluate(() => { const v = fluorite.editor.view; v.focus(); v.dispatch({ selection: { anchor: 8 } }); }); await p.keyboard.type('끝'); await p.evaluate(() => fluorite.editor.view.dispatch({ selection: { anchor: 6, head: 9 } })); await p.waitForTimeout(40);
      const before = await doc(); await show(); await p.waitForTimeout(200);
      assert.ok(await p.isVisible(sel), sel); assert.ok(await p.evaluate((s) => !!document.activeElement.closest(s), sel), sel + ': 초점이 창으로');
      await p.keyboard.type('zq'); for (const k of ['Control+z', 'Control+b', 'Control+Shift+KeyH', 'Delete', 'Control+x']) await p.keyboard.press(k); await p.keyboard.insertText('한');
      assert.strictEqual(await doc(), before, sel + ': 뒤의 노트가 그대로');
      if (sel !== '.graph-view') {                     // 그래프는 창이 아니라 보기라 옆의 목록으로 나갈 수 있다
        const n = await p.$$eval(sel + ' :is(button, input, select, textarea, [tabindex="0"])', (l) => l.length);
        for (let i = 0; i < Math.min(n + 2, 14); i++) { await p.keyboard.press(i % 3 === 2 && n < 4 ? 'Shift+Tab' : 'Tab'); assert.ok(await p.evaluate((s) => !!document.activeElement.closest(s), sel), sel + ': Tab ' + (i + 1)); }
        await p.evaluate(() => document.activeElement.blur());      // 창의 빈 곳을 누른 것처럼 초점을 잃어도 Esc 로 닫힌다
      }
      await p.keyboard.press('Escape'); await p.waitForTimeout(170);
      assert.ok(!(await p.isVisible(sel)), sel + ': Esc 로 닫힘'); assert.ok(await inEditor(), sel + ': 쓰던 자리로 ' + await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
      await p.waitForTimeout(40); assert.deepStrictEqual(await p.evaluate(() => { const r = fluorite.editor.view.state.selection.main; return [r.anchor, r.head]; }), [6, 9], sel + ': 고른 자리도 그대로');
    }
    // 설정 위에 뜬 물음은 그것만 닫힌다, 그래프 위의 설정도
    await p.evaluate(() => { fluorite.runCommand('graph:open'); fluorite.runCommand('app:settings'); }); await p.waitForTimeout(150);
    await p.keyboard.press('Escape'); await p.waitForTimeout(170); assert.deepStrictEqual([await p.isVisible('#settings'), await p.isVisible('.graph-view')], [false, true], '위의 것부터 하나씩');
    await p.keyboard.press('F2'); await p.waitForTimeout(100); assert.deepStrictEqual([await p.isVisible('.graph-view'), await p.evaluate(() => document.activeElement.id)], [false, 'title'], '이름 바꾸기는 그래프를 걷고'); await p.keyboard.press('Escape');
    // 메뉴: 화살표로 고르고 Enter, 글자를 치면 닫힘
    await p.click(row, { button: 'right' }); await p.waitForTimeout(120); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp');
    assert.strictEqual(await p.evaluate(() => document.activeElement.textContent), '열기'); await p.keyboard.press('End'); assert.strictEqual(await p.evaluate(() => document.activeElement.textContent), '삭제');
    await p.keyboard.press('Tab'); await p.keyboard.press('Escape'); await p.waitForTimeout(120); assert.ok(!(await p.isVisible('#menu')) && await p.evaluate(() => document.activeElement.id === 'tree'), '메뉴를 닫으면 목록으로');
    await p.click(row, { button: 'right' }); await p.waitForTimeout(120); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']) await p.keyboard.press(k); await p.waitForTimeout(250);
    assert.ok(await p.isVisible('.pane-side'), '↓ ↓ ↓ Enter → 옆에 열기'); await p.evaluate(() => fluorite.runCommand('pane:side-close'));
    // 팔레트에서 고른 명령은 고치던 표 칸에 (예전에는 편집기 커서가 있던 엉뚱한 줄에 들어갔다)
    const cell = async (q) => {
      await p.evaluate((t) => { const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } }); v.dispatch({ selection: { anchor: 8 } }); v.focus(); }, text); await p.waitForTimeout(120);
      await p.click('.cm-fl-tcell[data-r="1"][data-c="0"]'); await p.keyboard.press('Control+a'); await p.keyboard.press('Control+p'); await p.waitForTimeout(100); await p.keyboard.type(q); await p.waitForTimeout(80); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
      return (await doc()).replace(text.slice(0, text.indexOf('|')), '');
    };
    assert.strictEqual(await cell('굵게'), '| 가 | 나 |\n|---|---|\n| **사과** | 배 |\n'); assert.ok(await p.evaluate(() => document.activeElement.matches('.cm-fl-tcell.is-editing')), '칸으로 돌아옴');
    assert.strictEqual(await cell('표: 아래에 행'), '| 가   | 나  |\n| ---- | --- |\n| 사과 | 배  |\n|      |     |\n');
    assert.strictEqual(await cell('표: 오른쪽에 열'), '| 가   |     | 나  |\n| ---- | --- | --- |\n| 사과 |     | 배  |\n');
    await p.keyboard.press('Escape');
    ok('떠 있는 창: 뒤의 노트를 바꾸지 않음(글자 · Ctrl+Z · 서식), Tab 은 창 안에서, Esc 로 위에서부터, 닫으면 쓰던 자리로 · 메뉴 화살표 · 팔레트는 고치던 표 칸에');
  }
  // 옆 창에서 쓰는 동안: 단축키 · 팔레트 · / 메뉴 · 템플릿은 옆 창의 노트에 먹고 주 창의 노트는 그대로 (예전에는 모두 왼쪽 노트를 바꿨다)
  {
    const A = '옆/왼쪽.md', B = '옆/오른쪽.md', left = '왼쪽 글\n', right = '오른쪽 글\n\n- [ ] 할 일\n\n[[#끝 절]]\n\n' + '채움 글\n\n'.repeat(60) + '## 끝 절\n\n끝\n';
    await p.evaluate(async ([A, B, l, r]) => { await fluorite.createFile(A, l); await fluorite.createFile(B, r); await fluorite.createFile('템플릿/옆 틀.md', '틀 {{title}}'); fluorite.open(A); fluorite.runCommand('view:edit'); fluorite.runCommand('pane:side-open'); }, [A, B, left, right]);
    await p.waitForTimeout(150); await p.keyboard.type('오른쪽'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    if (await p.evaluate(() => document.querySelector('.side-editor').hidden)) { await p.click('[data-side="mode"]'); await p.waitForTimeout(200); }
    const get = (k) => p.evaluate((k) => fluorite.files().get(k).content, k), at = () => p.evaluate(() => { const a = document.activeElement; return a.closest('.side-editor') ? '옆 편집' : a.closest('.pane-side') ? '옆 창' : a.closest('#editor-pane') ? '주 창' : a.tagName; });
    const step = async (what, want) => { await p.waitForTimeout(120); assert.strictEqual((await get(B)).split('\n')[0], want, what); assert.strictEqual(await get(A), left, what + ': 주 창의 노트는 그대로'); assert.strictEqual(await at(), '옆 편집', what + ': 초점'); };
    const pal = async (q) => { await p.keyboard.press('Control+p'); await p.waitForTimeout(100); await p.keyboard.type(q); await p.waitForTimeout(80); await p.keyboard.press('Enter'); await p.waitForTimeout(150); };
    await p.click('.side-editor .cm-line >> nth=0'); await p.keyboard.press('Home'); for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+ArrowRight');
    await p.keyboard.press('Control+b'); await step('Ctrl+B', '**오른쪽** 글'); await p.keyboard.press('Control+z'); await step('Ctrl+Z', '오른쪽 글'); await p.keyboard.press('Control+Shift+KeyH'); await step('형광펜', '==오른쪽== 글'); await p.keyboard.press('Control+z');
    await pal('제목 2'); await step('팔레트', '## 오른쪽 글'); await p.keyboard.press('Control+z'); await p.keyboard.press('End'); await pal('템플릿 넣기'); await p.keyboard.type('옆 틀'); await p.keyboard.press('Enter'); await step('템플릿', '오른쪽 글틀 오른쪽'); await p.keyboard.press('Control+z');
    await p.keyboard.type(' /취소선'); await p.waitForTimeout(350); await p.keyboard.press('Enter'); await step('/ 메뉴', '오른쪽 글 ~~~~'); await p.keyboard.press('Control+z'); while ((await get(B)).split('\n')[0] !== '오른쪽 글') { await p.keyboard.press('Control+z'); await p.waitForTimeout(60); }
    const count = await p.textContent('#status');
    // 단추를 눌러도 커서는 그대로
    await p.click('.ribbon [data-cmd="app:toggle-left-sidebar"]'); await p.keyboard.type('!'); await step('단추를 누른 뒤 이어 쓰기', '오른쪽 글!'); await p.click('.ribbon [data-cmd="app:toggle-left-sidebar"]'); await p.keyboard.press('Backspace');
    // Ctrl+E 는 쓰고 있는 창을 – 읽기 보기의 할 일 · [[#제목]] 도 그 노트에서
    await p.keyboard.press('Control+e'); await p.waitForTimeout(200); assert.deepStrictEqual([await at(), await p.evaluate(() => document.querySelector('#view').dataset.mode)], ['옆 창', 'edit'], 'Ctrl+E 는 옆 창만');
    await p.click('.side-preview .task-list-item-checkbox'); await p.waitForTimeout(150); assert.ok((await get(B)).includes('- [x] 할 일') && await p.isChecked('.side-preview .task-list-item-checkbox'), '옆 창 읽기 보기의 할 일');
    await p.click('.side-preview a.internal-link'); await p.waitForTimeout(900); assert.ok(await p.evaluate(() => document.querySelector('.side-body').scrollTop > 400 && fluorite.current === '옆/왼쪽.md'), '[[#끝 절]] 은 그 노트 안에서');
    await p.keyboard.press('Control+e'); await p.waitForTimeout(300); assert.ok(await at() === '옆 편집' && await p.evaluate(() => document.querySelector('.side-body').scrollTop > 400), '보던 줄 그대로 편집 보기로');
    // 주 창을 누르면 주 창의 것, 옆 창을 닫으면 주 창에서 이어 쓴다
    await p.click('#editor .cm-line >> nth=0'); await p.keyboard.press('End'); await p.keyboard.press('Shift+ArrowLeft'); await p.keyboard.press('Control+b'); await p.waitForTimeout(120); assert.strictEqual(await get(A), '왼쪽 **글**\n'); assert.notStrictEqual(await p.textContent('#status'), count, '상태 표시줄은 쓰는 창의 노트를'); await p.keyboard.press('Control+z');
    await p.click('.side-editor .cm-line >> nth=3'); await p.click('[data-side="close"]'); await p.waitForTimeout(150); assert.strictEqual(await at(), '주 창', '닫으면 주 창으로');
    // 찾기 칸에서 누른 Ctrl+Z 는 그 칸의 것
    await p.keyboard.press('Control+End'); await p.keyboard.type('더'); await p.keyboard.press('Control+f'); await p.waitForTimeout(150); await p.keyboard.type('왼쪽'); await p.keyboard.press('Control+z'); await p.waitForTimeout(120);
    assert.strictEqual(await get(A), left + '더', '찾기 칸의 Ctrl+Z 가 노트를 되돌리지 않는다'); await p.keyboard.press('Escape');
    ok('옆 창: 단축키 · 팔레트 · / 메뉴 · 템플릿 · Ctrl+E 가 커서 있는 창에, 읽기 보기의 할 일 · 제목 링크, 단추를 눌러도 커서 그대로, 찾기 칸의 Ctrl+Z');
  }
  // 인쇄 · 내보내기: 다이어그램까지 그린 뒤 밝은 색으로, 옆 창은 빼고, 이름과 같은 첫 제목은 한 번만. 테마를 바꿔도 다이어그램이 남는다
  {
    await p.evaluate(async () => {
      window.__print = window.print; window.__prints = [];
      window.print = () => { dispatchEvent(new Event('beforeprint')); window.__prints.push([document.querySelectorAll('#preview .fl-mermaid.is-drawn svg').length, document.querySelector('#view').dataset.mode, document.documentElement.dataset.theme]); setTimeout(() => dispatchEvent(new Event('afterprint')), 30); };
      await fluorite.createFile('인쇄/옆.md', '옆 창의 글\n'); await fluorite.createFile('인쇄/보고서.md', '---\n쪽: 1\n---\n\n# **보고서**\n\n본문입니다.\n\n```mermaid\ngraph LR\n가 --> 나\n```\n');
      fluorite.open('인쇄/보고서.md'); fluorite.runCommand('view:edit'); if (document.documentElement.dataset.theme === 'light') fluorite.runCommand('app:toggle-theme'); fluorite.runCommand('pane:side-open');
    });
    await p.waitForTimeout(150); await p.keyboard.type('인쇄 옆'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
    await p.evaluate(() => fluorite.runCommand('export:print')); await p.waitForFunction(() => window.__prints.length, null, { timeout: 15000 }); await p.waitForTimeout(150);
    assert.deepStrictEqual(await p.evaluate(() => [window.__prints, document.querySelector('#view').dataset.mode, document.documentElement.dataset.theme]), [[[1, 'read', 'light']], 'edit', 'dark'], '인쇄할 때의 모습과 그 뒤');
    await p.evaluate(() => { fluorite.runCommand('view:read'); dispatchEvent(new Event('beforeprint')); }); await p.waitForSelector('#preview .fl-mermaid.is-drawn'); await p.emulateMedia({ media: 'print' });
    const paper = await p.evaluate(() => document.body.innerText); await p.emulateMedia({ media: 'screen' });
    assert.ok(paper.split('보고서').length === 2 && /본문입니다/.test(paper) && !/옆 창의 글/.test(paper), '종이에 찍히는 글: ' + JSON.stringify(paper.slice(0, 200)));
    for (const theme of ['light', 'dark']) { await p.evaluate(() => fluorite.runCommand('app:toggle-theme')); await p.waitForTimeout(400); assert.deepStrictEqual(await p.evaluate(() => [document.documentElement.dataset.theme, document.querySelectorAll('#preview .fl-mermaid.is-drawn svg').length]), [theme, 1], '테마를 바꾼 뒤의 다이어그램'); }
    const [d] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => fluorite.runCommand('export:html'))]);
    assert.deepStrictEqual(require('fs').readFileSync(await d.path(), 'utf8').match(/<h1[^>]*>.*?<\/h1>/g), ['<h1 class="fl-title">보고서</h1>'], '내보낸 HTML 의 제목');
    await p.evaluate(() => { window.print = window.__print; fluorite.runCommand('pane:side-close'); fluorite.runCommand('view:edit'); });
    ok('인쇄 · 내보내기: 다이어그램 · 밝은 테마 · 옆 창 빼고 · 제목 한 번, 끝나면 보던 대로 · 테마를 바꿔도 다이어그램이 남음');
  }
  // 명령 팔레트 “현재 노트를 다른 폴더로 옮기기…” · 파일 목록 메뉴 · 열린 폴더 이름은 스크롤해도 위에
  {
    await p.evaluate(async () => { await fluorite.createFile('옮길 곳/안쪽/빈자리.md', ''); await fluorite.createFile('옮길 노트.md', '[[옮길 노트]]'); fluorite.open('옮길 노트.md'); });
    await p.waitForTimeout(300);
    await p.evaluate(() => fluorite.runCommand('note:move')); await p.waitForTimeout(250);
    await p.keyboard.type('안쪽'); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    assert.strictEqual(await p.evaluate(() => fluorite.current), '옮길 곳/안쪽/옮길 노트.md', '명령으로 다른 폴더로 옮김 (열린 노트도 따라감)');
    await p.click('.tree-item.is-folder[data-folder="옮길 곳"]', { button: 'right' }); await p.waitForTimeout(150);
    assert.ok(await p.isVisible('#menu .menu-item:has-text("다른 폴더로 옮기기")'), '폴더 메뉴에도');
    await p.keyboard.press('Escape'); await p.mouse.click(700, 500); await p.waitForTimeout(100);
    const st = await p.$eval('.tree-item.is-folder.is-open', (x) => getComputedStyle(x).position);
    assert.strictEqual(st, 'sticky', '열린 폴더 이름은 위에 붙음');
    ok('다른 폴더로 옮기기(명령 팔레트 · 폴더 메뉴), 열린 폴더 이름은 스크롤해도 위에');
  }
  // 검색: 결과로 가면 찾은 낱말을 칠함 · 지난 검색어 · NFD(맥) 이름 · 읽기 보기에서 Ctrl+F
  {
    await p.evaluate(async () => {
      await fluorite.createFile('검색/긴 글.md', Array.from({ length: 300 }, (_, i) => '줄 ' + i + (i === 250 ? ' 반딧불이 빛' : '')).join('\n'));
      await fluorite.createFile('검색/' + '맥 노트'.normalize('NFD') + '.md', ('맥에서 쓴 ' + '반딧불').normalize('NFD'));
    });
    await p.waitForTimeout(200);
    await p.keyboard.press('Control+Shift+KeyF'); await p.waitForTimeout(200);
    await p.keyboard.type('반딧불'); await p.waitForTimeout(250);
    const rows = await p.$$eval('#modal-list .suggestion', (b) => b.map((x) => x.textContent.normalize('NFC')));
    assert.ok(rows.some((t) => t.includes('맥 노트')) && rows.some((t) => t.includes('긴 글')), 'NFD 글 · 이름도 찾음 ' + JSON.stringify(rows));
    await p.click('#modal-list .suggestion:has-text("긴 글")'); await p.waitForTimeout(500);
    assert.strictEqual(await p.evaluate(() => CSS.highlights.has('fl-hit') && [...CSS.highlights.get('fl-hit')].map((r) => r.toString()).join()), '반딧불', '찾은 낱말을 칠함');
    await p.keyboard.press('Control+Shift+KeyF'); await p.waitForTimeout(200);
    assert.deepStrictEqual(await p.$eval('#modal-input', (i) => [i.value, i.selectionStart, i.selectionEnd]), ['반딧불', 0, 3], '지난 검색어를 골라 둔 채로');
    await p.keyboard.press('Escape');
    await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(300);
    await p.keyboard.press('Control+KeyF'); await p.waitForTimeout(200);
    assert.ok(await p.isVisible('.preview-find'), '읽기 보기에서 Ctrl+F → 찾기 막대');
    await p.keyboard.type('줄 2'); await p.waitForTimeout(200);
    const c1 = await p.$eval('.preview-find-count', (x) => x.textContent);
    await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    const c2 = await p.$eval('.preview-find-count', (x) => x.textContent);
    assert.ok(/^\d+ \/ 111$/.test(c1) && c1 !== c2, '개수 · 다음 ' + c1 + ' → ' + c2);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    assert.ok(!(await p.isVisible('.preview-find')) && !(await p.evaluate(() => CSS.highlights.has('fl-find'))), 'Esc 로 닫고 칠 지움');
    await p.evaluate(() => fluorite.runCommand('view:edit'));
    ok('검색: 결과로 간 곳의 낱말 칠하기, 지난 검색어, NFD(맥) 글 · 이름, 읽기 보기 Ctrl+F 찾기(개수 · 다음 · Esc)');
  }
  // 파일 목록: 빈 곳 메뉴 · 빠르게 두 번 누르기 · 붙어 있던 폴더 접기 · 긴 목록에서 현재 노트 보기, 빈 노트가 든 폴더 되살리기
  {
    await p.evaluate(async () => {
      for (let i = 0; i < 80; i++) await fluorite.createFile('목록시험/가/노트 ' + i + '.md', '가', { batch: true });
      for (let i = 0; i < 80; i++) await fluorite.createFile('목록시험/나/노트 ' + i + '.md', '나', { batch: true });
      await fluorite.createFile('목록시험/빈폴더시험/이름만.md', ''); await fluorite.createFile('목록시험/빈폴더시험/글.md', '글');
      if (document.querySelector('.app').classList.contains('no-left')) fluorite.runCommand('app:toggle-left-sidebar');
      fluorite.runCommand('explorer:collapse');
    });
    await p.waitForTimeout(400);
    const tb = await (await p.$('#tree')).boundingBox();
    await p.evaluate(() => document.querySelector('#tree').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 400 }))); await p.waitForTimeout(150);
    assert.deepStrictEqual(await p.$$eval('#menu .menu-item', (x) => x.map((n) => n.textContent.trim())), ['새 노트', '새 폴더'], '빈 곳 오른쪽 클릭');
    await p.keyboard.press('Escape'); await p.mouse.click(tb.x + tb.width + 300, 500); await p.waitForTimeout(100);
    const F = (f) => '.tree-item.is-folder[data-folder="' + f + '"]';
    await p.click(F('목록시험')); await p.waitForTimeout(350);
    if (!(await p.$('.tree-item[data-path="목록시험/가/노트 3.md"]'))) { await p.click(F('목록시험/가')); await p.waitForTimeout(350); }
    await p.click(F('목록시험/가')); await p.waitForTimeout(25); await p.click(F('목록시험/가')); await p.waitForTimeout(400);
    assert.ok(await p.$eval(F('목록시험/가'), (n) => n.classList.contains('is-open') && !n.nextElementSibling.classList.contains('is-closing') && n.nextElementSibling.offsetHeight > 500), '접다가 바로 다시 누르면 펼친 채로');
    if (!(await p.$('.tree-item[data-path="목록시험/나/노트 3.md"]'))) { await p.click(F('목록시험/나')); await p.waitForTimeout(350); }
    await p.evaluate(() => document.querySelector('.tree-item[data-path="목록시험/가/노트 60.md"]').scrollIntoView({ block: 'center' })); await p.waitForTimeout(150);
    const topOf = (f) => p.$eval(F(f), (n) => Math.round(n.getBoundingClientRect().top - document.querySelector('#tree').getBoundingClientRect().top));
    const t0 = await topOf('목록시험/가');
    await p.click(F('목록시험/가')); await p.waitForTimeout(400);
    assert.ok(Math.abs(await topOf('목록시험/가') - t0) < 12, '위에 붙어 있던 폴더를 접으면 그 자리에 ' + t0 + ' → ' + await topOf('목록시험/가'));
    const h0 = await p.$eval('#tree', (t) => t.scrollHeight);
    await p.evaluate(() => { fluorite.open('목록시험/나/노트 45.md'); fluorite.runCommand('explorer:reveal'); }); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => { const b = document.querySelector('.tree-item.is-active').getBoundingClientRect(); const c = document.elementFromPoint(b.left + 70, b.top + b.height / 2); return !!(c && c.closest('.is-active')); }), '긴 목록에서 현재 노트 보기');
    assert.strictEqual(await p.$eval('#tree', (t) => t.scrollHeight), h0, '아직 안 그린 줄도 같은 높이로 셈');
    await p.evaluate(() => document.querySelector('.tree-item.is-folder[data-folder="목록시험/빈폴더시험"]').scrollIntoView({ block: 'center' }));
    await p.click(F('목록시험/빈폴더시험'), { button: 'right' }); await p.waitForTimeout(120); await p.click('#menu .menu-item:has-text("폴더 삭제")'); await p.waitForTimeout(150);
    await p.click('#modal-list .suggestion >> nth=0'); await p.waitForTimeout(400);
    await p.evaluate(() => fluorite.runCommand('file:trash')); await p.waitForTimeout(200); await p.keyboard.type('빈폴더'); await p.waitForTimeout(150);
    await p.click('#modal-list .suggestion:has-text("모두 되살리기")'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => fluorite.files().has('목록시험/빈폴더시험/이름만.md') && fluorite.files().has('목록시험/빈폴더시험/글.md')), '빈 노트도 되살아남');
    ok('파일 목록: 빈 곳 메뉴 · 빠르게 두 번 누르기 · 붙어 있던 폴더 접기 · 긴 목록에서 현재 노트 보기, 휴지통에서 폴더 이름으로 찾아 빈 노트까지 되살리기');
  }
  // 읽기 보기 찾기: 서식이 섞인 글 · 루비 · NFD · 줄 나눔 · 접힌 제목과 콜아웃 속
  {
    await p.evaluate(async () => {
      await fluorite.createFile('찾기 시험.md', ['이것은 **굵은** 글자', '', '{螢石|형석} 은 돌', '', '앞줄<br>뒷줄', '', '맥에서 한글 **메모**'.normalize('NFD') + ' 끝', '', '## 접을 곳', '', '### 안쪽', '', '숨은 낱말', '', '## 다음', '', '> [!note]- 접힌', '> 콜아웃 속 낱말'].join('\n'));
      fluorite.open('찾기 시험.md'); fluorite.runCommand('view:read');
    });
    await p.waitForTimeout(300);
    await p.evaluate(() => fluorite.runCommand('editor:find')); await p.waitForTimeout(80);
    const find = async (q) => { await p.keyboard.press('Control+a'); await p.keyboard.type(q); await p.waitForTimeout(100); return p.$eval('.preview-find-count', (x) => x.textContent); };
    const got = {}; for (const q of ['굵은 글자', '螢石', '형석', '앞줄뒷줄', '한글 메모 끝', '낱말']) got[q] = await find(q);
    assert.deepStrictEqual(got, { '굵은 글자': '1 / 1', '螢石': '1 / 1', '형석': '1 / 1', '앞줄뒷줄': '없음', '한글 메모 끝': '1 / 1', '낱말': '1 / 2' });
    await p.evaluate(() => { for (const t of ['안쪽', '접을 곳']) [...document.querySelectorAll('#preview h2, #preview h3')].find((x) => x.textContent.includes(t)).querySelector('.heading-fold').click(); }); await p.waitForTimeout(300);
    await find('낱말'); const shown = [];
    for (let i = 0; i < 2; i++) { await p.keyboard.press('Enter'); await p.waitForTimeout(120); shown.push(await p.evaluate(() => [...CSS.highlights.get('fl-find-cur')][0].getBoundingClientRect().height > 0)); }
    assert.deepStrictEqual(shown, [true, true], '접힌 제목 · 콜아웃 속이면 펼쳐서 간다');
    await p.keyboard.press('Escape'); await p.evaluate(() => fluorite.runCommand('view:edit'));
    ok('읽기 보기 찾기: 서식이 섞인 글 · 루비 · NFD · 줄 나눔, 접힌 제목과 콜아웃은 펼쳐서');
  }
  // 글 쓰는 글쇠: 표 · 속성 · 코드 블록의 가장자리, 블록 넣기, 목록, 서식
  {
    await p.evaluate(async () => { await fluorite.createFile('글쇠 시험.md', ''); fluorite.open('글쇠 시험.md'); fluorite.runCommand('view:edit'); });
    await p.waitForTimeout(200);
    // 글▮ 로 커서를, «글» 로 고른 글을 적어 시작하고 차례로 누른 뒤의 글 (@글쇠 · !명령 · … 은 잠깐 기다리기). 표 칸을 고치는 중이면 끝에 [행,열]
    const keys = async (start, ...steps) => {
      const pick = /^([^]*?)«([^]*?)»/.exec(start), at = pick ? pick[1].length : start.indexOf('▮'), text = start.replace(/[▮«»]/g, '');
      await p.evaluate(([t, a, h]) => { document.activeElement.blur(); const v = fluorite.editor.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: a, head: h } }); v.focus(); }, [text, at < 0 ? text.length : at, pick ? at + pick[2].length : at < 0 ? text.length : at]);
      await p.waitForTimeout(30);
      for (const x of steps) {
        if (x === '…') await p.waitForTimeout(450);
        else if (x === '!제목') { await p.click('#title'); await p.keyboard.press('Enter'); }
        else if (x[0] === '!') { await p.evaluate((c) => fluorite.runCommand(c), x.slice(1)); await p.waitForTimeout(60); if (await p.isVisible('#modal')) await p.keyboard.press('Enter'); }
        else if (x[0] === '@') await p.keyboard.press(x.slice(1));
        else if (x[0] === '=') await p.evaluate((t) => { const d = new DataTransfer(); d.setData('text/plain', t); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, x.slice(1));
        else await p.keyboard.type(x);
        await p.waitForTimeout(25);
      }
      return p.evaluate(() => {
        const s = fluorite.editor.view.state, m = s.selection.main, t = s.doc.toString(), c = document.activeElement.closest('.cm-fl-tcell');
        return c ? t + ' [' + c.dataset.r + ',' + c.dataset.c + ']' : m.empty ? t.slice(0, m.head) + '▮' + t.slice(m.head) : t.slice(0, m.from) + '«' + t.slice(m.from, m.to) + '»' + t.slice(m.to);
      });
    };
    const all = async (list) => { for (const [start, steps, want, why] of list) assert.strictEqual(await keys(start, ...steps), want, why || JSON.stringify([start, steps])); };
    const T = '| a | b |\n|---|---|\n| 1 | 2 |', Y = '---\ntags: a\n---';
    await all([
      [T + '\n\n뒤▮', ['!제목', '글'], '| 글a | b |\n|---|---|\n| 1 | 2 |\n\n뒤 [0,0]', '표로 시작하는 노트: 제목에서 Enter → 첫 칸'],
      [T + '\n\n뒤▮', ['@Control+Home', '글'], '| 글a | b |\n|---|---|\n| 1 | 2 |\n\n뒤 [0,0]', 'Ctrl+Home → 첫 칸'],
      ['앞\n\n' + T, ['@Escape', '@Control+Home', '@Control+End', '글'], '앞\n\n| a | b |\n|---|---|\n| 1 | 2글 | [1,1]', 'Ctrl+End → 마지막 칸'],
      [T + '\n▮', ['글'], T + '\n\n글▮', '표 바로 아래에 친 글은 행이 되지 않게 빈 줄을 두고'],
      [T + '\n▮', ['=붙인 글'], T + '\n\n붙인 글▮', '붙여 넣은 글도'],
      [T + '\n▮', ['| 3 | 4 |'], T + '\n| 3 | 4 |▮', '| 로 시작하면 행을 이어 치는 것'],
      [T + '\n\n▮뒤', ['@Backspace', '@Backspace', '글'], '| a | b |\n|---|---|\n| 1 | 2글 |\n\n뒤 [1,1]', '아래 글 앞에서 Backspace → 빈 줄 → 마지막 칸 (글이 표에 끌려 들지 않음)'],
      [T + '\n▮\n뒤', ['@Delete', '글'], T + '\n\n글▮뒤', '표 아래 빈 줄에서 Delete'],
      ['앞\n▮\n' + T, ['@Delete', '글'], '앞\n\n| 글a | b |\n|---|---|\n| 1 | 2 | [0,0]', '표 위 빈 줄에서 Delete → 첫 칸'],
      ['앞\n▮\n' + T, ['@ArrowRight', '글'], '앞\n\n| 글a | b |\n|---|---|\n| 1 | 2 | [0,0]', '→ 로 표 안으로'],
      [Y + '\n본문▮', ['!제목', '글'], Y + '\n글▮본문', '속성이 있는 노트: 제목에서 Enter → 속성 아래'],
      [Y + '▮', ['!제목', '글'], Y + '\n글▮', '속성뿐인 노트'],
      [Y + '\n▮본문', ['@Backspace'], Y + '\n▮본문', '속성 바로 아래에서 Backspace'],
      ['```py\nx = 1\n```\n▮아래', ['@Backspace'], '```py\nx = 1\n```▮\n아래', '닫는 ``` 에 아래 글이 들러붙지 않게'],
      ['위▮\n$$\nx\n$$', ['@Delete'], '위\n▮$$\nx\n$$', '여는 $$ 를 윗글에 잇지 않게']
    ]);
    // 표가 글 맨 앞 · 맨 끝이면 ↑ · ↓ 로 줄을 만들어 나가고, 표 옆을 누르면 그 줄의 칸으로
    await keys(T + '\n\n뒤▮');
    await p.click('.cm-fl-tcell[data-r="0"][data-c="0"]'); await p.keyboard.press('ArrowUp'); await p.keyboard.type('위');
    assert.strictEqual(await src(), '위\n' + T + '\n\n뒤', '첫 행에서 ↑');
    await keys(T + '\n\n뒤▮');
    const side = await p.evaluate(() => { const r = document.querySelectorAll('.cm-fl-tgrid tr')[1].getBoundingClientRect(), g = document.querySelector('.cm-fl-tgrid table').getBoundingClientRect(), c = document.querySelector('.cm-content').getBoundingClientRect(); return [Math.min(g.right + 60, c.right - 8), r.top + r.height / 2]; });
    await p.mouse.click(side[0], side[1]); await p.waitForTimeout(80); await p.keyboard.type('글');
    assert.strictEqual(await src(), '| a | b |\n|---|---|\n| 1 | 2글 |\n\n뒤', '표 오른쪽 빈 곳을 누르고 치기');
    await p.evaluate(async (t) => { await fluorite.createFile('속성 커서.md', t); fluorite.open('속성 커서.md'); }, Y + '\n본문'); await p.waitForTimeout(150);
    assert.strictEqual(await p.evaluate(() => fluorite.editor.view.state.selection.main.head), Y.length + 1, '처음 연 노트의 커서는 속성 아래');
    await p.evaluate(() => fluorite.open('글쇠 시험.md')); await p.waitForTimeout(150);
    ok('표 · 속성 · 코드 블록의 가장자리: 첫 칸 · 마지막 칸으로 들어가고, 표 아래 글은 빈 줄을 두고, 지워도 블록이 깨지지 않음');

    await all([
      ['', ['```js', '@Escape', '@Enter', 'a', '@Enter', '```', '@Escape', '@Enter', '끝'], '```js\na\n```\n끝▮', '여는 줄에서 Enter → 닫는 줄도, 닫는 줄을 또 치면 넘어감'],
      ['> [!note]\n> ```py▮', ['@Enter', 'def f():', '@Enter', 'x'], '> [!note]\n> ```py\n> def f():\n>     x▮\n> ```', '콜아웃 안의 코드: > 와 Python 공백 4칸'],
      ['- $$▮', ['@Enter', 'x', '@Enter', 'y'], '- $$\n  x\n  y▮\n  $$', '목록 안의 수식 블록'],
      ['> [!note] 제목\n> ▮', ['!fmt:codeblock'], '> [!note] 제목\n> ```▮\n> ```\n> ', '콜아웃 안에 코드 블록 넣기'],
      ['- 하나\n- ▮\n- 셋', ['!fmt:mathblock'], '- 하나\n- $$\n  ▮\n  $$\n- 셋', '목록 안에 수식 블록 넣기'],
      ['> [!note] 제목\n> 글▮뒤\n> 다음', ['!fmt:callout'], '> [!note] 제목\n> 글\n> > [!note]\n> > ▮\n>\n> 뒤\n> 다음', '콜아웃 안의 콜아웃'],
      ['> [!note] 제목\n> «한 줄\n> 두 줄»\n> 끝', ['!fmt:codeblock'], '> [!note] 제목\n> ```▮\n> 한 줄\n> 두 줄\n> ```\n> 끝', '고른 줄을 블록 안으로'],
      ['«- 하나\n- 둘\n»끝', ['!fmt:hr'], '- 하나\n- 둘\n\n---\n▮\n끝', '가로줄은 고른 글을 지우지 않고 뒤에'],
      ['앞 글▮', ['!fmt:hr'], '앞 글\n\n---\n▮', '글 바로 아래의 --- 가 윗글을 제목으로 만들지 않게'],
      ['▮', ['/할 일', '…', '@Enter', '글'], '- [ ] 글▮', '/ 메뉴: 띄어 쓴 이름']
    ]);
    ok('블록: ``` · $$ 는 닫는 줄까지, 콜아웃 · 목록 안에서도 이어지고 그 안에 들어감, / 메뉴의 띄어 쓴 이름');

    await all([
      ['- 하나\n  - 안\n- 둘▮\n  - 딸린', ['@Tab'], '- 하나\n  - 안\n  - 둘▮\n    - 딸린', 'Tab: 딸린 항목도 함께'],
      ['- 하나\n\t- 둘▮', ['@Tab'], '- 하나\n\t- 둘▮', 'Tab: 더 들어갈 수 없으면 그대로'],
      ['1. 가\n2. 나▮\n3. 다', ['@Tab'], '1. 가\n\t1. 나▮\n2. 다', 'Tab: 번호를 다시'],
      ['1. 가▮\n   - 딸린\n2. 나\n3. 다', ['@Alt+ArrowDown'], '1. 나\n2. 가▮\n   - 딸린\n3. 다', 'Alt+↓: 딸린 항목째, 번호는 차례대로'],
      ['1. 가\n2. 나▮\n3. 다', ['@Control+Shift+k'], '1. 가\n2. 다▮', '줄 지우기: 번호를 당김'],
      ['- 하나▮', ['@Shift+Enter', '이어서'], '- 하나\n  이어서▮', 'Shift+Enter: 항목 안에서 줄만'],
      ['- 하나▮\n- 둘', ['@Delete'], '- 하나▮둘', 'Delete: 아랫줄의 표시는 떼고'],
      ['- ▮하나', ['@Enter'], '- \n- ▮하나', '항목 맨 앞에서 Enter']
    ]);
    ok('목록: Tab · Alt+↑↓ 는 딸린 항목째, 번호는 차례대로, Shift+Enter · Delete 로 잇기');

    // 목록 · 인용 바로 아랫줄의 글은 윗글에 이어 붙는다(CommonMark) → 나오거나 쓰기 시작할 때 빈 줄을 둔다
    await all([
      ['- 가\n- 나▮', ['@Enter', '@Enter', '밖'], '- 가\n- 나\n\n밖▮', '빈 항목에서 Enter → 빈 줄을 두고 목록 밖'],
      ['1. 가\n2. ▮\n3. 다', ['@Enter', '밖'], '1. 가\n\n밖▮\n\n2. 다', '번호 목록 가운데에서 나오면 아래에도 빈 줄'],
      ['> 글▮', ['@Enter', '@Enter', '@Enter', '밖'], '> 글\n\n밖▮', '인용에서 Enter 세 번 → 밖'],
      ['- 가\n▮', ['글'], '- 가\n\n글▮', '목록 바로 아래에 쓰기'],
      ['- 가\n▮', ['=붙임'], '- 가\n\n붙임▮', '목록 바로 아래에 붙여 넣기'],
      ['- 가\n▮', ['- 나'], '- 가\n- 나▮', '- 는 다음 항목'],
      ['1. 가\n▮', ['2. 나'], '1. 가\n2. 나▮', '번호도'],
      ['> 글\n▮', ['밖'], '> 글\n\n밖▮', '인용 바로 아래에 쓰기'],
      ['> 글\n▮', ['> 안'], '> 글\n> 안▮', '> 는 이어 쓰기'],
      ['> - 가\n> ▮', ['글'], '> - 가\n> \n> 글▮', '인용 안 목록의 아래'],
      ['- 가\n  ▮', ['이어'], '- 가\n  이어▮', '들여쓴 줄은 항목 안에서 이어 쓰는 것'],
      ['- 가\n▮', ['글', '@Control+z', '@Control+y'], '- 가\n\n글▮', '되돌리고 다시']
    ]);
    ok('목록 · 인용을 끝내고 쓴 글은 빈 줄을 두어 윗글에 붙지 않음, 이어 치는 - 1. > 는 그대로');

    await all([
      ['앞 ▮', ['@Control+b', '굵게', '@Control+b', ' 뒤'], '앞 **굵게** 뒤▮', 'Ctrl+B 로 켜고 끄며 치기'],
      ['수▮학을 좋아', ['@Control+b'], '**수▮학을** 좋아', '낱말 안에서'],
      ['**수▮학을** 좋아', ['@Control+b'], '수▮학을 좋아', '다시 누르면 벗김'],
      ['«- 하나\n- 둘»', ['@Control+b'], '- **«하나**\n- **둘»**', '여러 줄: 목록 표시 뒤부터'],
      ['**▮**', ['@Backspace'], '▮', '빈 짝은 한 번에'],
      ['«하나\n둘»', ['!fmt:bullet', '@Backspace'], '- ▮', '줄 명령 뒤에 고른 글이 그대로라 바로 지워짐'],
      ['하▮나', ['!fmt:h2', '글'], '## 하글▮나', '줄 명령 뒤에 커서는 글자를 따라감']
    ]);
    ok('서식: 켜고 끄며 치기 · 낱말 · 여러 줄, 줄 명령 뒤의 커서와 고른 글');

    // 표 칸에 한 글자씩 친 ` · $ 는 옆 칸의 것과 짝이 되어 칸을 합치지 않는다, 서식 단축키는 칸 안에서도
    const cell = async (doc, r, c, ...steps) => {
      await keys(doc + '\n\n끝▮'); await p.click('.cm-fl-tcell[data-r="' + r + '"][data-c="' + c + '"]'); await p.keyboard.press('End');
      for (const x of steps) { if (x[0] === '@') await p.keyboard.press(x.slice(1)); else await p.keyboard.type(x, { delay: 15 }); } await p.waitForTimeout(40);
      return (await src()).replace(/\n\n끝$/, '');
    };
    const row = (x) => '| a | b |\n|---|---|\n' + x;
    await p.keyboard.press('Escape');
    for (const [from, c, steps, want, why] of [
      ['| 1 | `b` |', 0, ['`'], '| 1\\` | `b` |', '짝 없는 `'], ['| 1 | `b` |', 0, [' `c`'], '| 1 `c` | `b` |', '짝을 마저 치면 \\ 는 사라짐'],
      ['| 값 | $10 |', 0, [' $5'], '| 값 $5 | $10 |', '값 두 개는 수식이 아니므로 그대로'], ['| 값 | x$ |', 0, [' $a'], '| 값 \\$a | x$ |', '짝이 될 $ 는 못 박기'], ['| 1 | 2 |', 1, [' | 3'], '| 1 | 2 \\| 3 |', '|'], ['| 글 | 2 |', 0, ['@Shift+Home', '@Control+b'], '| **글** | 2 |', 'Ctrl+B']
    ]) assert.strictEqual(await cell(row(from), 1, c, ...steps), row(want), '칸: ' + why);
    await p.keyboard.press('Escape');
    ok('표 칸: 짝 없는 ` · $ · | 는 \\ 를 붙여 옆 칸과 합쳐지지 않음, 짝을 마저 치면 원래대로, Ctrl+B');

    // 글을 고른 채 고친 것을 되돌리고 다시 실행한 뒤에도 바로 치고 붙여 넣을 수 있다 (뒤집힌 선택 범위가 남으면 아무것도 들어가지 않았다)
    await all([['«하나\n둘\n셋»', ['!fmt:bullet', '@Control+z', '@Control+y', '글'], '- 글▮', '목록으로 → 되돌리기 → 다시 → 치기']]);
    const again = await keys('> | 가 | 나 |\n> | --- | --- |\n> | «1» | 2 |\n\n끝', '!table:colRight', '@Control+z', '@Control+y', '=붙임');
    assert.ok(again.includes('붙임'), '되돌리기 → 다시 실행 → 붙여 넣기: ' + again);
    ok('되돌리기 · 다시 실행 뒤의 선택: 이어서 치고 붙여 넣어도 들어감');
  }

  // 편집 화면의 목록 · 인용 · 콜아웃: 읽기 보기와 같은 자리, 커서가 들어와도 글이 옆으로 밀리지 않음
  {
    const put = async (t, at = 0) => { await p.evaluate(([t, a]) => { const v = fluorite.editor.view; v.focus(); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: a } }); }, [t, at]); await p.waitForTimeout(180); };
    // 그 글자가 화면 어디에 있는가
    const at = (text, where = '.cm-content') => p.evaluate(([text, where]) => {
      const walk = document.createTreeWalker(document.querySelector(where), NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode())) { const i = n.data.indexOf(text); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); if (b.width) return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top) }; } return null;
    }, [text, where]);
    const MD = '끝줄\n\n- 가나다 ' + '긴 항목 글 '.repeat(40) + '꼬리\n  - 안쪽 항목\n- [ ] 할일 글\n\n1. 번호 글\n\n> 인용 글\n> > 겹친 글\n\n> [!note] 머리\n> 콜아웃 글\n> - 콜아웃 목록\n>\n> ```js\n> let code = 1;\n> ```\n\n- 항목\n  > [!tip] 목록 안 상자\n  > 상자 글\n';
    await put(MD); const words = ['가나다', '안쪽 항목', '할일 글', '번호 글', '인용 글', '겹친 글', '콜아웃 글', '콜아웃 목록', 'let', '상자 글'], before = {}; for (const w of words) { const r = await at(w); assert.ok(r, '보여야 할 글: ' + w); before[w] = r.x; }
    for (const w of words) { await p.evaluate(([w]) => { const v = fluorite.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf(w) + 1 } }); }, [w]); await p.waitForTimeout(90); assert.ok(Math.abs((await at(w)).x - before[w]) < 1, '커서가 들어와도 그대로: ' + w + ' ' + before[w] + ' → ' + (await at(w)).x); }
    const lines = await p.evaluate(() => {
      const l = [...document.querySelectorAll('.cm-line')].find((e) => e.textContent.includes('가나다')), walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT), rows = {}; let n;
      while ((n = walk.nextNode())) for (let i = 0; i < n.data.length; i++) { const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + 1); const b = g.getBoundingClientRect(); if (b.width && /[가-힣]/.test(n.data[i])) { const y = Math.round(b.top); rows[y] = Math.min(rows[y] || 1e9, b.left); } }
      return Object.values(rows).map((x) => Math.round(x * 10) / 10);
    });
    assert.ok(lines.length > 1 && Math.max(...lines) - Math.min(...lines) < 1, '넘어간 줄도 글이 시작하는 자리에서: ' + lines);
    await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(250);
    const base = (await at('끝줄', '#preview')).x, read = {}; for (const w of ['인용 글', '겹친 글', '콜아웃 글']) read[w] = (await at(w, '#preview')).x - base;
    await p.evaluate(() => fluorite.runCommand('view:edit')); await p.waitForTimeout(250); const base2 = (await at('끝줄')).x;
    for (const w of Object.keys(read)) assert.ok(Math.abs(before[w] - base2 - read[w]) < 3, '읽기 보기와 같은 자리: ' + w + ' ' + (before[w] - base2) + ' / ' + read[w]);
    ok('목록 · 인용 · 콜아웃: 커서가 들어와도 글이 밀리지 않음, 넘어간 줄은 글 자리에서, 읽기 보기와 같은 들여쓰기');

    // 콜아웃 안의 표 · 수식 · 코드 · HTML 은 상자 안에 그려지고, 누르면 그 자리에서 원문
    await put('위\n\n> [!note] 머리\n> 글\n>\n> | 가 | 나 |\n> |---|---|\n> | 1 | 2 |\n>\n> $$\n> x^2\n> $$\n>\n> <details><summary>접기</summary>속</details>\n>\n> 끝\n\n아래', 0);
    const inside = await p.evaluate(() => { const bar = [...document.querySelectorAll('.cm-line')].find((e) => e.textContent.includes('머리')).getBoundingClientRect(), fit = (q) => { const e = document.querySelector('.cm-content ' + q); if (!e) return q + ' 없음'; const r = e.getBoundingClientRect(); return r.left > bar.left + 12 && r.right <= bar.right - 8; }; return [fit('table'), fit('.katex-display > .katex'), fit('details')]; });
    assert.deepStrictEqual(inside, [true, true, true], '콜아웃 안 표 · 수식 · details');
    await p.click('.cm-content table td'); await p.waitForTimeout(150);
    assert.ok(await p.evaluate(() => !document.querySelector('.cm-content table') && !!document.querySelector('.cm-fl-table-tools') && /^> \| /.test(fluorite.editor.view.state.doc.lineAt(fluorite.editor.view.state.selection.main.head).text)), '표를 누르면 원문과 도구 막대');
    // 목록 안의 콜아웃 · 인용에서도 제목 바로 아래의 표 · 수식 위에 빈 줄이 끼지 않는다
    for (const block of ['| 가 | 나 |\n    > |---|---|\n    > | 1 | 2 |', '$$\n    > x^2\n    > $$']) {
      await put('위\n\n- 항목\n    > [!note] 머리\n    > ' + block + '\n\n아래', 0);
      assert.ok(await p.evaluate(() => /cm-fl-boxed/.test([...document.querySelectorAll('.cm-line')].find((e) => e.textContent.includes('머리')).nextElementSibling.className)), '목록 안 콜아웃: ' + block);
    }
    ok('콜아웃 안의 표 · 수식 · <details> 는 상자 안에 그려지고(목록 안 콜아웃도), 표를 누르면 원문');

    // 고른 글은 코드 · 수식 원문의 바탕에 가려지지 않는다
    await put('글\n\n```js\nlet a = 1;\n```\n\n끝', 0); await p.keyboard.press('Control+a'); await p.waitForTimeout(80);
    assert.ok(await p.evaluate(() => { const l = document.querySelector('.cm-selectionLayer'), s = getComputedStyle(l); return l.children.length > 0 && +s.zIndex >= 1 && s.pointerEvents === 'none' && s.mixBlendMode !== 'normal'; }), '선택 표시가 코드 바탕 위에');
    ok('고른 글의 표시가 코드 블록 바탕에 가려지지 않음');

    // 클립보드 기능이 막힌 브라우저에서도 코드를 복사한다. 읽기 보기에는 커서가 없으니 제목 북마크는 화면 맨 위의 제목으로
    await put('# 하나\n\n```js\nlet 복사 = 1;\n```\n\n## 둘\n\n' + '글\n\n'.repeat(80), 0);
    await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('막힘', 'NotAllowedError')); fluorite.runCommand('view:read'); }); await p.waitForTimeout(200);
    await p.hover('#preview .fl-code'); await p.click('#preview .fl-code-copy'); await p.waitForFunction(() => document.querySelector('#preview .fl-code-copy').textContent === '복사됨', null, { timeout: 2000 });
    const marks = await p.evaluate(async () => {
      delete navigator.clipboard.writeText; const said = () => [...document.querySelectorAll('.notice')].map((n) => n.textContent).pop(), out = [];
      fluorite.runCommand('bookmark:heading'); out.push(said());
      const pane = document.querySelector('#preview-pane'), h2 = document.querySelector('#preview h2'); pane.scrollTop += h2.getBoundingClientRect().top - pane.getBoundingClientRect().top; await new Promise((r) => setTimeout(r, 60));
      fluorite.runCommand('bookmark:heading'); out.push(said()); fluorite.runCommand('view:edit'); return out.map((t) => t.replace(/.*› /, ''));
    });
    assert.deepStrictEqual(marks, ['하나', '둘'], '읽기 보기의 제목 북마크');
    ok('클립보드가 막혀도 코드 복사, 읽기 보기에서 지금 보는 제목 북마크');

    // 글 옆 여백을 눌러도 그 줄에 커서가 오고 바로 칠 수 있다
    await put('첫 줄\n\n둘째 문단\n\n셋째', 0); await p.evaluate(() => { document.querySelector('#editor-pane').scrollTop = 0; }); await p.waitForTimeout(60);
    const gap = await p.evaluate(() => { const pane = document.querySelector('#editor-pane').getBoundingClientRect(), c = document.querySelector('#editor-pane .cm-content').getBoundingClientRect(), l = [...document.querySelectorAll('#editor-pane .cm-line')].find((e) => e.textContent === '둘째 문단').getBoundingClientRect(); return [pane.left + 5, c.left, l.top + l.height / 2]; });
    if (gap[1] - gap[0] > 12) { await p.mouse.click(gap[0], gap[2]); await p.waitForTimeout(60); await p.keyboard.type('앞 '); assert.strictEqual(await src(), '첫 줄\n\n앞 둘째 문단\n\n셋째', '왼쪽 여백을 누르고 치기'); ok('글 옆 여백을 누르면 그 줄에 커서'); }

  }
  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
