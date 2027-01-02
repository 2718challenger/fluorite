// 문서 내보내기 시험 – 한글(.hwpx) · Word(.docx) · LaTeX(.zip) 에 그림 · 각주 · 목록 번호 · 콜아웃 · 수식 번호 · 링크가 제대로 들어가는지,
// 한글 문서를 되가져오면 같은 노트가 되는지 웹 앱에서 확인한다.
// 실행: node test/export.test.js
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs'), path = require('path'), http = require('http'), zlib = require('zlib');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..'), out = path.join(root, 'dist/web-test-export');
execFileSync(process.execPath, [path.join(root, 'tools/build-web.js'), 'dist/web-test-export'], { stdio: 'ignore' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const full = path.join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html');
  if (!full.startsWith(out) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});
const ok = (m) => console.log('  ✓ ' + m);
// 4×2 PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAI0lEQVR42mM4oWFzws3mRIrNiSYbhhMaPSfcek6k9Jxo6gEAk/4MCRzYi0QAAAAASUVORK5CYII=';
// ZIP 풀기 → { 이름: Buffer } 와 이름 차례
function unzip(buf) {
  const files = {}, names = [];
  let end = buf.length - 22; while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  for (let k = 0, at = buf.readUInt32LE(end + 16); k < buf.readUInt16LE(end + 10); k++) {
    const len = buf.readUInt16LE(at + 28), name = buf.toString('utf8', at + 46, at + 46 + len), local = buf.readUInt32LE(at + 42);
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(from, from + buf.readUInt32LE(at + 20));
    files[name] = buf.readUInt16LE(at + 10) ? zlib.inflateRawSync(raw) : raw; names.push(name);
    at += 46 + len + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return { files, names };
}
const NOTE = `# 실험 보고서

> [!warning] 주의 \\[1\\]
> 콜아웃 **글**
>
> $$F = ma \\tag{가}$$

본문[^1]과 다시[^1], 곁 글^[인라인 각주].

![[점.png|120|그림 설명]]

글 사이 ![[점.png]] 그림.

3. 셋째
4. 넷째
    - 안쪽

- [ ] 할 일
- [x] 끝난 일

| 왼쪽 | 가운데 | 오른쪽 |
|:--|:-:|--:|
| $\\sum_{k=1}^{n} k^2$ | \`코드\` | 1 |

\`\`\`python
def f(x):

    return x
\`\`\`

{漢字|한자} [누리집](https://example.com/?a=1&b=2) 그리고 [[#실험 보고서|처음으로]] ==형광==

> 인용 글

![[없는 그림.png]]

[^1]: 각주 **내용**
`;
const HARD = `# 제목 $x^2$ 각주[^1] ==형광== 💡

$$
\\newcommand{\\vv}[1]{\\vec{#1}}
$$

$x \\in \\R$, $\\vv{a}$, $속도 = \\frac{거리}{시간}$, $x⁻¹$, $50%$ 퍼센트, $\\frac{a$, ⅓ 👩‍🔬 \`├──\` $ΔG$ $\\color{darkorchid}x$ $\\textcolor{darkorchid}{x}$ $\\mathbb{k}$ $\\mathrm{\\Omega}$

==가 [링크](https://example.com/x%20y#z) 각주[^1] 나== ++밑줄 $$y$$ 글++

$$a\\\\b$$

$$\\begin{dcases}a & b\\\\ c & d\\end{dcases}$$

| $$\\sum_{i=1}^n i \\tag{9}$$ | $\\{x | x>0\\}$ |
|---|---|
| 각주[^2] | \`a|b\` |
| 첫 줄<br>**둘<br>셋** | ==형<br>광== |

$\\newcommand{\\one}{\\mathbb{1}}\\newcommand{\\d}{\\mathrm{d}}\\newcommand{\\vb}[1]{\\cancel{\\bm{#1}}}$

$\\one \\d x \\vb{y}$ $\\usepackage{x}$ $\\한글$

- 1
    - 2
        - 3
            - 4
                - 5
                    - 6

[^1]: 제목 각주
[^2]: 칸 각주

    \`\`\`
    코드 x_1
    \`\`\`
`;
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // LANG: 없으면 Chromium 이 한글 파일 이름을 'download' 로 바꾼다
  const b = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8' } }), ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }), p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + server.address().port + '/'); await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.evaluate(async ([png, md]) => {
    await fluorite.vault().writeBinary('첨부/점.png', Uint8Array.from(atob(png), (c) => c.charCodeAt(0)));
    await fluorite.createFile('보고서.md', md); fluorite.open('보고서.md');
  }, [PNG, NOTE]);
  await p.waitForTimeout(300);
  const notice = () => p.evaluate(() => [...document.querySelectorAll('.notice')].map((n) => n.textContent).pop() || '');
  const save = async (id) => {
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.evaluate((x) => fluorite.runCommand(x), id)]); await p.waitForTimeout(120);
    return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()), says: await notice() };
  };
  // XML 이 바른지는 브라우저의 해석기로
  const wellFormed = (texts) => p.evaluate((list) => list.map((t) => { const e = new DOMParser().parseFromString(t, 'application/xml').querySelector('parsererror'); return e ? e.textContent.slice(0, 200) : ''; }), texts);
  const count = (s, x) => s.split(x).length - 1;
  const lines = (s, end) => s.split(end).map((x) => x.replace(/<[^>]+>/g, ''));      // 문단마다의 글

  // ---------- 한글 ----------
  const hw = await save('export:hwpx'), h = unzip(hw.bytes), sec = h.files['Contents/section0.xml'].toString(), head = h.files['Contents/header.xml'].toString();
  assert.strictEqual(hw.name, '보고서.hwpx'); assert.strictEqual(h.names[0], 'mimetype');
  assert.deepStrictEqual((await wellFormed([sec, head, h.files['Contents/content.hpf'].toString()])).filter(Boolean), [], 'XML');
  assert.ok(/그림 1개는 읽지 못해/.test(hw.says), hw.says);
  const pics = h.names.filter((n) => /^BinData\//.test(n));
  assert.ok(pics.length === 1 && h.files[pics[0]].equals(Buffer.from(PNG, 'base64')), '같은 그림은 한 번만: ' + h.names);
  assert.deepStrictEqual([count(sec, '<hp:pic '), count(sec, '<hp:footNote '), count(sec, '<hp:equation ')], [2, 2, 2], '그림 · 각주 · 수식');
  assert.ok(sec.includes('<hp:sz width="9000"') && sec.includes('<hp:t>[그림: 없는 그림.png]</hp:t>'), '그림 너비 120px · 없는 그림의 자리');
  for (const want of ['<hp:script>F = m a</hp:script>', '<hp:t>(가)</hp:t>', '<hp:mainText>漢字</hp:mainText><hp:subText>한자</hp:subText>', 'https\\://example.com/\\?a=1&amp;b=2;1;0;0;', '<hp:bookmark name="fl_1"/>', '<hp:t>주의 [1]</hp:t>', '☐', '☑'])
    assert.ok(sec.includes(want), '한글 문서 안: ' + want);
  assert.ok(lines(sec, '</hp:p>').includes('    return x'), '코드의 들여쓰기');
  assert.ok(/<hh:numbering id="\d+" start="\d+">\s*<hh:paraHead start="3"/.test(head), '셋부터 세는 번호');
  assert.ok(!/%5C|undefined|NaN/.test(sec + head), '잘못 적힌 값');
  // 표는 쪽을 넘어가며 나뉘고, 머리 행은 되풀이
  assert.ok(/<hp:tbl [^>]*pageBreak="CELL" repeatHeader="1" rowCnt="2" colCnt="3"/.test(sec), '표');
  ok('한글(.hwpx): 그림(같은 것은 한 번) · 각주 · 수식과 번호 · 덧말 · 링크 · 책갈피 · 콜아웃 · 코드의 빈칸 · 셋부터 세는 번호, 없는 그림은 자리만 표시하고 알림');

  // ---------- 한글 문서를 되가져오기 ----------
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => fluorite.runCommand('import:hwpx'))]);
  await chooser.setFiles({ name: '되가져오기.hwpx', mimeType: 'application/hwp+zip', buffer: hw.bytes });
  const key = await (await p.waitForFunction(() => [...fluorite.files().keys()].find((k) => /(^|\/)되가져오기\.md$/.test(k)), null, { timeout: 8000 })).jsonValue();
  await p.waitForTimeout(300);
  const back = await p.evaluate((k) => fluorite.files().get(k).content, key);
  const same = (t, pairs) => pairs.reduce((r, [a, z]) => { assert.ok(r.includes(a), a); return r.split(a).join(z); }, t);
  assert.strictEqual(back, '# 보고서\n\n' + same(NOTE, [
    ['> $$F = ma \\tag{가}$$', '> $$\n> F = m a \\tag{가}\n> $$'], ['![[점.png', '![[첨부/되가져오기 그림 1.png'], ['^[인라인 각주]', '[^2]'], ['|:--|:-:|--:|', '| --- | :---: | ---: |'],
    ['\\sum_{k=1}^{n} k^2', '\\sum_{k = 1}^{n} k^{2}'], ['![[없는 그림.png]]', '\\[그림: 없는 그림.png\\]']
  ]) + '[^2]: 인라인 각주\n');
  assert.ok(await p.evaluate((png) => fluorite.vault().readBinary('첨부/되가져오기 그림 1.png').then((d) => btoa(String.fromCharCode(...new Uint8Array(d))) === png), PNG), '그림을 첨부 폴더로 꺼냄');
  ok('한글 문서를 되가져오면 같은 노트: 제목 · 콜아웃 · 수식 번호 · 각주 · 그림 너비와 설명 · 목록 번호 · 할 일 · 칸 정렬 · 코드 · 덧말 · 링크 · 형광펜 · 인용');

  // ---------- Word ----------
  await p.evaluate(() => fluorite.open('보고서.md')); await p.waitForTimeout(200);
  const wd = await save('export:docx'), w = unzip(wd.bytes), doc = w.files['word/document.xml'].toString(), notes = w.files['word/footnotes.xml'].toString(), rels = w.files['word/_rels/document.xml.rels'].toString(), nums = w.files['word/numbering.xml'].toString();
  assert.strictEqual(wd.name, '보고서.docx');
  assert.ok(!w.names.some((n) => n.endsWith('/')), 'ZIP 에 폴더 항목이 없음');
  assert.deepStrictEqual((await wellFormed(w.names.filter((n) => /\.(xml|rels)$/.test(n)).map((n) => w.files[n].toString()))).filter(Boolean), [], 'XML');
  const media = w.names.filter((n) => /^word\/media\//.test(n));
  assert.ok(media.length === 1 && w.files[media[0]].equals(Buffer.from(PNG, 'base64')), '같은 그림은 한 번만');
  assert.deepStrictEqual([count(doc, '<w:drawing>'), count(doc, '<w:footnoteReference '), count(doc, 'NOTEREF _FlNote1'), count(notes, '<w:footnote ')], [2, 2, 1, 4], '그림 · 각주 · 되풀이한 각주 · 각주 글(구분선 둘과 함께)');
  for (const x of ['<w:pStyle w:val="Title"/>', '<w:pStyle w:val="Heading1"/>', '<m:oMathPara>', '>(가)<', 'w:fill="', '<w:rubyBase>', '<w:hyperlink w:anchor="fl_1"', '<w14:checkbox>', '<w:tblHeader/>', '<wp:extent cx="1143000"', '[그림: 없는 그림.png]', '<w:jc w:val="right"/>']) assert.ok(doc.includes(x), 'Word 문서 안: ' + x);
  assert.ok(lines(doc, '</w:p>').includes('    return x'), '코드의 들여쓰기');
  assert.ok(rels.includes('Target="https://example.com/?a=1&amp;b=2" TargetMode="External"'), rels);
  assert.ok(nums.includes('<w:startOverride w:val="3"/>'), '셋부터 세는 번호');
  assert.ok(!/<\/w:tbl><\/w:tc>|<\/w:tbl><w:sectPr|undefined|NaN/.test(doc), '칸과 문서는 표로 끝나지 않는다');
  ok('Word(.docx): 그림 · 각주(다시 부른 것은 참조로) · 수식 번호 · 윗주 · 링크 · 확인란 · 머리 행 · 셋부터 세는 번호, 모든 XML 이 바름');

  // ---------- LaTeX ----------
  const tx = await save('export:tex'), t = unzip(tx.bytes), tex = t.files['main.tex'].toString();
  assert.ok(/\.zip$/.test(tx.name) && t.names.length === 2 && t.files['점.png'] && /찾지 못한 그림 1개/.test(tx.says), tx.name + ' ' + t.names + ' ' + tx.says);
  for (const x of ['\\begin{center}\\flimage[width=0.20\\linewidth, max height=0.8\\textheight]{점.png}\\\\\\small 그림 설명\\end{center}', '글 사이 \\flimage[width=3bp, max width=0.80\\linewidth', '\\begin{enumerate}[start=3]',
    '\\footnote{\\label{fn:', '각주 \\textbf{내용}}과 다시\\textsuperscript{\\ref{fn:', '\\footnote{인라인 각주}', '\\tag{가}', 'title={주의 [1]}', '漢字(한자)', '\\href{https://example.com/?a=1&b=2}{누리집}',
    '\\section{실험 보고서}\\label{sec:', '\\hyperref[sec:']) assert.ok(tex.includes(x), 'LaTeX 안: ' + x + '\n' + tex);
  assert.strictEqual(tex.split('각주 \\textbf{내용}').length, 2, '다시 부른 각주는 한 번만');
  ok('LaTeX: 그림을 함께 묶은 .zip, 없는 그림은 알림, 번호 · 각주(다시 부른 것은 같은 번호로) · 콜아웃 · 링크 · 제목 링크');
  // 화면(KaTeX)에서는 되지만 LaTeX 에서는 오류가 나거나 글자가 사라지는 것들
  await p.evaluate(async (md) => { await fluorite.createFile('까다로운 수식.md', md); fluorite.open('까다로운 수식.md'); }, HARD); await p.waitForTimeout(300);
  const hx = await save('export:tex'), hard = hx.bytes.toString();
  assert.ok(/\.tex$/.test(hx.name), hx.name);
  for (const x of ['\\providecommand{\\R}{\\mathbb{R}}', '\\DeclareRobustCommand{\\vv}[1]{\\vec{#1}}', '$\\text{속도} = \\frac{\\text{거리}}{\\text{시간}}$', 'x^{-1}', '$50$ 퍼센트', '{\\color{red}\\texttt{\\textbackslash{}frac\\{a}}', '\\newunicodechar{⅓}{\\flchar{2153}}',
    '\\flemoji{1f469-200d-1f52c}', '\\textcolor[HTML]{9932CC}{x}', '\\begin{gathered}a\\\\b\\end{gathered}', '\\usepackage{mathtools}', '\\setlistdepth{', '\\Bbbk',
    '첫 줄\\newline \\textbf{둘\\newline 셋}', '\\begin{varwidth}', '\\usepackage{cancel}', '\\usepackage{bm}', '\\DeclareRobustCommand{\\one}{{\u{1D7D9}}}', '$\\text{\\textbackslash{}usepackage}{x}$', '\\providecommand{\\한}']) assert.ok(hard.includes(x), 'LaTeX 안: ' + x + '\n' + hard);
  // 명령을 정의하기만 하는 수식은 화면처럼 아무것도 남기지 않는다 (Word 에서는 빈 수식 상자로 보인다)
  for (const id of ['export:docx', 'export:hwpx']) {
    const z = unzip((await save(id)).bytes), body = z.files[id === 'export:docx' ? 'word/document.xml' : 'Contents/section0.xml'].toString();
    assert.ok(!/<m:oMath><\/m:oMath>|<hp:script><\/hp:script>|newcommand/.test(body), id + ': 정의만 있는 수식');
  }
  assert.ok(!/\\newcommand\{\\vv\}|\\hlmark\{[^{}]*\}\{[^{}]*\\(?:footnote|href)/.test(hard), hard);
  ok('LaTeX: 수식 정의는 서문으로, 수식 안 한글 · 위첨자 글자 · 색 · 잘못 쓴 수식, 글꼴에 없는 글자와 그림 글자, 깊은 목록');
  // XeLaTeX 가 있는 컴퓨터에서는 실제로 컴파일해 본다
  let tested = false;
  try { execFileSync('xelatex', ['--version'], { stdio: 'ignore' }); tested = true; } catch (e) { /* 없음 */ }
  if (tested) {
    for (const [name, files] of [['보고서', t.files], ['수식', { 'main.tex': hx.bytes }]]) {
      const dir = path.join(out, 'tex-' + name); fs.mkdirSync(dir, { recursive: true });
      for (const f of Object.keys(files)) fs.writeFileSync(path.join(dir, f), files[f]);
      try { execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', '-file-line-error', 'main.tex'], { cwd: dir, stdio: 'pipe', timeout: 120000 }); }
      catch (e) { throw new Error('컴파일 실패 (' + name + '): ' + (/^\S*main\.tex:\d+:.*$/m.exec(String(e.stdout)) || [String(e.stdout).slice(-600)])[0]); }
      assert.ok(!/Missing character/.test(fs.readFileSync(path.join(dir, 'main.log'), 'utf8')), name + ': 글꼴에 없어 빠진 글자');
    }
    ok('LaTeX: XeLaTeX 로 오류 없이 컴파일되고 빠진 글자가 없음');
  }

  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close(); server.close(); fs.rmSync(out, { recursive: true, force: true });
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); server.close(); fs.rmSync(out, { recursive: true, force: true }); process.exit(1); });
