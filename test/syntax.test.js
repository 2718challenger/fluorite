// Fluorite 확장 문법 단위 테스트
'use strict';
const assert = require('assert');
const { createParser } = require('../js/syntax.js');
const md = createParser();
const r = (s, env) => md.renderInline(s, env);
const cases = [
  ['==형광펜==', '<mark>형광펜</mark>'],
  ['a ==b *c*== d', 'a <mark>b <em>c</em></mark> d'],
  ['===세 개===', '=<mark>세 개</mark>='],
  ['== 공백 ==', '== 공백 =='],
  ['\\==이스케이프==', '==이스케이프=='],
  ['`==코드==`', '<code>==코드==</code>'],
  ['++밑줄++', '<u>밑줄</u>'],
  ['==형광(螢光)==이고', '<mark>형광(螢光)</mark>이고'],
  ['++“밑줄”++을', '<u>“밑줄”</u>을'],
  ['a == b == c', 'a == b == c'],
  ['1++2++3', '1<u>2</u>3'],
  ['c++ 언어', 'c++ 언어'],
  ['~~취소~~', '<s>취소</s>'],
  ['{漢字|한자}', '<ruby>漢字<rp>(</rp><rt>한자</rt><rp>)</rp></ruby>'],
  ['{螢石|형|석}', '<ruby>螢<rp>(</rp><rt>형</rt><rp>)</rp>石<rp>(</rp><rt>석</rt><rp>)</rp></ruby>'],
  ['{Tokyo|도쿄 | 東京}', '<ruby>Tokyo<rp>(</rp><rt>도쿄 東京</rt><rp>)</rp></ruby>'],
  ['{그냥 중괄호}', '{그냥 중괄호}'],
  ['\\{漢|한}', '{漢|한}'],
  ['{a|}', '{a|}'],
  ['U+1F48E 보석', '💎 보석'],
  ['한글 U+AC00', '한글 가'],
  ['\\U+1F48E 그대로', 'U+1F48E 그대로'],
  ['\\u{1F48E}', '💎'],
  ['\\u{1F468 200D 1F469 200D 1F467}', '👨‍👩‍👧'],
  ['`U+1F48E`', '<code>U+1F48E</code>'],
  ['xU+1F48E', 'xU+1F48E'],
  ['U+1F48EZ', 'U+1F48EZ'],
  ['U+D800 U+110000', 'U+D800 U+110000'],
  ['[U+2192](https://e.com/U+2192)', '<a href="https://e.com/U+2192">→</a>'],
  ['**U+2605**', '<strong>★</strong>'],
  ['[[노트]]', '<a class="internal-link" data-href="노트" href="#">노트</a>'],
  ['[[노트|별칭]]', '<a class="internal-link" data-href="노트" href="#">별칭</a>'],
  ['[[노트#제목]]', '<a class="internal-link" data-href="노트#제목" href="#">노트 › 제목</a>'],
];
let n = 0;
for (const [src, want] of cases) { assert.strictEqual(r(src), want, src); n++; }

// 없는 노트는 is-unresolved
assert.strictEqual(r('[[없음]]', { resolve: () => false }),
  '<a class="internal-link is-unresolved" data-href="없음" href="#">없음</a>'); n++;

// 할 일 목록
const tl = md.render('- [ ] 하나\n- [x] 둘\n- 셋\n');
assert.ok(tl.includes('<ul class="contains-task-list">'), tl);
assert.ok(tl.includes('<li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" data-line="0">하나</li>'), tl);
assert.ok(tl.includes('<li class="task-list-item is-checked"><input type="checkbox" class="task-list-item-checkbox" checked data-line="1">둘</li>'), tl);
assert.ok(tl.includes('<li>셋</li>'), tl); n++;
// 목록 밖의 [ ] 는 그대로
assert.strictEqual(md.render('[ ] 그냥'), '<p>[ ] 그냥</p>\n'); n++;

// sourceMap 옵션
const sm = createParser({ sourceMap: true }).render('# 제목\n\n본문\n\n    코드\n');
assert.ok(sm.includes('<h1 data-line="0">') && sm.includes('<p data-line="2">') && sm.includes('data-line="4"'), sm); n++;

// HTML 은 이스케이프
assert.strictEqual(r('{<b>|x}'), '<ruby>&lt;b&gt;<rp>(</rp><rt>x</rt><rp>)</rp></ruby>'); n++;
// 형광펜 색
assert.strictEqual(r('=={red}빨강==와 =={초록}녹색=='), '<mark class="hl-red">빨강</mark>와 <mark class="hl-green">녹색</mark>'); n++;
assert.strictEqual(r('=={#f80}주황=='), '<mark class="hl-custom" style="--hl-rgb: 255, 136, 0">주황</mark>'); n++;
assert.strictEqual(r('=={없는색}그대로=='), '<mark>{없는색}그대로</mark>'); n++;
assert.strictEqual(r('=={red} *기울임*=='), '<mark class="hl-red"> <em>기울임</em></mark>'); n++;
// 위첨자·아래첨자·키
const md2 = createParser({ katex: require('katex') });
const r2 = (x) => md2.renderInline(x);
assert.strictEqual(r2('H~2~O x^2^'), 'H<sub>2</sub>O x<sup>2</sup>'); n++;
assert.strictEqual(r2('~~취소~~ a~b c~'), '<s>취소</s> a~b c~'); n++;
assert.strictEqual(r2('{{Ctrl+Shift+P}} {{Ctrl++}}'), '<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> <kbd>Ctrl</kbd>+<kbd>+</kbd>'); n++;
// 태그·블록 ID·주석
assert.strictEqual(r2('#과제 #123 a#b'), '<a href="#" class="tag" data-tag="과제">#과제</a> #123 a#b'); n++;
assert.strictEqual(r2('문단 ^blk-1'), '문단 <span class="block-id" id="^blk-1" data-block-id="blk-1"></span>'); n++;
assert.strictEqual(r2('앞 %%숨김%% 뒤'), '앞  뒤'); n++;
assert.strictEqual(md2.render('%%\n여러 줄\n\n주석\n%%\n\n끝'), '<p>끝</p>\n'); n++;
// 수식
assert.ok(r2('$E=mc^2$').includes('class="katex"')); n++;
assert.strictEqual(r2('$5 와 $10'), '$5 와 $10'); n++;
assert.ok(md2.render('$$\n\\frac{a}{b}\n$$').startsWith('<div class="math math-block">')); n++;
// 콜아웃
const co = md2.render('> [!warning]- 조심\n> 본문 **굵게**');
assert.ok(co.startsWith('<details class="callout is-collapsible" data-callout="warning"') && co.includes('<span class="callout-title-inner">조심</span>') && co.includes('<p>본문 <strong>굵게</strong></p>'), co); n++;
assert.ok(md2.render('> [!tip]\n> 팁').includes('<span class="callout-title-inner">Tip</span>')); n++;
assert.ok(md2.render('> 그냥 인용').startsWith('<blockquote>')); n++;
// 임베드
assert.strictEqual(r2('![[그림.png|200]]'), '<img src="%EA%B7%B8%EB%A6%BC.png" alt="그림.png" width="200">'); n++;
assert.strictEqual(md2.renderInline('![[노트]]', { embed: (t) => '<E:' + t + '>' }), '<E:노트>'); n++;
// 코드 블록 언어 이름
const mc = createParser({ codeLabels: true, codeLabel: (l) => l === 'py' ? 'Python' : l });
assert.strictEqual(mc.render('```py\nx = 1\n```'), '<div class="fl-code" data-lang="py"><span class="fl-code-lang">Python</span><pre><code class="language-py">x = 1\n</code></pre></div>\n'); n++;
// 각주 · 표
const fn = md2.render('본문[^1]\n\n[^1]: 각주 내용');
assert.ok(fn.includes('class="footnote-ref"') && fn.includes('각주 내용'), fn); n++;
const tb = md2.render('| 가 | 나 |\n|---|:-:|\n| 1 | ==2== |');
assert.ok(tb.includes('<table>') && tb.includes('<th>가</th>') && tb.includes('<mark>2</mark>'), tb); n++;
assert.ok(!createParser({ tables: false }).render('| 가 | 나 |\n|---|---|').includes('<table>')); n++;
// 함수 그래프 · Mermaid
const gr = md2.render('```graph\ny = sin(x)\nx = 1\nx: -pi ~ pi\n점 (0, 0) 원점\n```');
assert.ok(gr.startsWith('<div class="fl-graph"') && gr.includes('<svg') && (gr.match(/<path[^>]*fl-g-curve|<polyline|<path/g) || []).length > 0 && gr.includes('원점'), gr.slice(0, 200)); n++;
assert.ok(md2.render('```그래프\nx^2\n```').includes('<svg')); n++;
assert.ok(md2.render('```graph\ny = (\n```').includes('fl-graph-error')); n++;
assert.ok(!md2.render('```graph\ny = x; alert(1)\n```').includes('alert(1)<'), '식은 실행하지 않는다'); n++;
const mm = md2.render('```mermaid\nflowchart LR\n  A --> B<script>\n```');
assert.ok(/^<div class="fl-mermaid"[^>]*><pre class="fl-mermaid-src">/.test(mm) && mm.includes('A --&gt; B&lt;script&gt;'), mm); n++;
const G = require('../js/graph.js');
assert.ok(Math.abs(G.compile('2sin(x)^2 + |x|')({ x: 1 }) - (2 * Math.sin(1) ** 2 + 1)) < 1e-12); n++;
assert.ok(Math.abs(G.compile('sin^2 x + cos^2 x')({ x: 0.7 }) - 1) < 1e-12); n++;
assert.strictEqual(G.compile('x^(1/3)')({ x: -8 }), -2); n++;
assert.throws(() => G.compile('constructor')); n++;
// 수식: 표 칸 안의 $|x|$, \newcommand 다시 정의, \label · \eqref · 줄 안 \tag
const tm = md2.render('| 식 | 값 |\n|---|---|\n| $|x|$ | `a|b` |');
assert.ok((tm.match(/<td>/g) || []).length === 2 && tm.includes('class="katex"') && !tm.includes(''), tm); n++;
assert.ok(!md2.render('| a | b |\n|---|---|\n| 1 | 2 |').includes('katex')); n++;
const { renderTex } = require('../js/syntax.js');
const K = require('katex');
assert.ok(!renderTex('\\newcommand{\\R}{\\mathbb{R}}\\R', false, K).includes('katex-error')); n++;
for (const t of ['x \\label{a}', '\\eqref{a}', '\\ref{b}', 'x \\tag{1}']) assert.ok(!renderTex(t, false, K).includes('katex-error'), t); n++;
assert.ok(renderTex('\\frac{', false, K).includes('katex-error') || renderTex('\\frac{', false, K).includes('math-source')); n++;
// $$ 블록을 “$$.” · “$$, 뒤 글” 로 닫아도 문서 끝까지 먹지 않는다
const dd = md2.render('$$\nx=1\n$$, 여기서 $y$ 는\n\n# 다음');
assert.ok((dd.match(/class="katex"/g) || []).length === 2 && dd.includes('<p>, 여기서') && dd.includes('<h1>다음</h1>'), dd.slice(-200)); n++;
// 한 수식에서 \newcommand 로 만든 명령을 다른 수식에서도 쓴다
const mc2 = md2.render('$$\n\\newcommand{\\myset}{\\mathbb{S}}\n$$\n\n뒤 $\\myset$');
assert.ok(/mathbb/.test(mc2.split('뒤')[1]), mc2.slice(-300)); n++;
// ![설명|200](그림) 크기
assert.strictEqual(md2.renderInline('![설명|200x100](a.png)'), '<img src="a.png" alt="설명" width="200" height="100" />'); n++;
assert.strictEqual(md2.renderInline('![a|b](a.png)'), '<img src="a.png" alt="a|b" />'); n++;
// 속성의 여러 줄 값, 한글 콜아웃 종류, 소리 임베드
const { scanFrontmatter } = require('../js/syntax.js');
assert.deepStrictEqual(scanFrontmatter('---\nmulti: |\n  가\n  나\nnext: 1\n---').entries, [['multi', '가\n나'], ['next', '1']]); n++;
assert.ok(md2.render('> [!중요] 제목\n> 내용').includes('data-callout="tip"')); n++;
assert.ok(md2.render('> [!아무거나] 제목').includes('data-callout="note"')); n++;
assert.strictEqual(md2.renderInline('![[소리.mp3]]'), '<audio controls src="%EC%86%8C%EB%A6%AC.mp3"></audio>'); n++;
// 수식 계산 · LaTeX 변환
const SX = require('../js/syntax.js');
for (const [t, v] of [['2^{10}=', '1024'], ['\\frac12+\\sqrt{9}=', '3.5'], ['\\sin 30^\\circ =', '0.5'], ['\\log_{2} 8 =', '3'], ['5!=', '120'], ['\\binom{5}{2}=', '10'], ['x=', null], ['a+b=', null]]) { assert.strictEqual(SX.calcSuffix(t), v, t); n++; }
const TX = require('../js/tex.js');
const tenv = {}; const tres = TX.toLatex(md2.parse('# 제목\n\n**a** $x$ 50% ![[그림.png|300]]\n\n각주[^1]\n\n[^1]: 각주 내용', tenv), tenv, { title: '노트' });
for (const w of ['\\section{제목}', '\\textbf{a} $x$ 50\\%', '\\flimage[width=0.50\\linewidth, max height=0.8\\textheight]{그림.png}', '\\footnote{각주 내용}', '\\title{노트}']) { assert.ok(tres.tex.includes(w), w); n++; }
assert.deepStrictEqual(tres.images, ['그림.png']); n++;
// LaTeX 내보내기: 그림 · 다이어그램 · 시간표 · 색 · 인용 · 단위 · 계산한 답 · 윗주와 밑주
{
  const body = (src, o) => { const env = {}, r = TX.toLatex(md2.parse(src, env), env, o || {}); return { tex: r.tex.split('\\begin{document}')[1].replace('\\end{document}', '').trim(), files: r.files, head: r.tex.split('\\begin{document}')[0] }; };
  const pic = body('![[a.png|300|설명 50%]]\n\n```graph\ny = x\n```\n\n```mermaid\nflowchart LR\nA-->B\n```\n\n![[사진.webp]]');
  assert.deepStrictEqual(pic.files, [{ name: 'a.png', src: 'a.png' }, { name: '그래프.png', fence: '```graph\ny = x\n```' }, { name: '그래프-2.png', fence: '```mermaid\nflowchart LR\nA-->B\n```' }, { name: '사진.png', src: '사진.webp' }]); n++;
  assert.ok(pic.tex.includes('{a.png}\\\\\\small 설명 50\\%\\end{center}') && pic.head.includes('\\IfFileExists'), pic.tex); n++;
  for (const [src, want, o] of [
    ['=={red}빨강== ++밑줄++ ~~취소~~', '\\hlmark{red!25}{빨강} \\uline{밑줄} \\sout{취소}'],
    ['```시간표\n요일: 월, 화\n1교시 09:00: 국어, 수학\n점심\n```', '\\begin{center}\n\\begin{tabular}{|c|c|c|}\n\\hline\n & \\bfseries 월 & \\bfseries 화 \\\\ \\hline\n1교시 09:00 & 국어 & 수학 \\\\ \\hline\n & \\multicolumn{2}{c|}{점심} \\\\ \\hline\n\\end{tabular}\n\\end{center}'],
    ['> 인용\n> > 겹침', '\\begin{quote}\n\n인용\n\n\\begin{quote}\n\n겹침\n\\end{quote}\n\\end{quote}'],
    ['$\\pu{9.8 m/s^2}$ $\\ce{H2O}$', '$9.8\\,\\mathrm{m/s^{2}}$ $\\ce{H2O}$', { pu: (x) => x === '9.8 m/s^2' ? '9.8\\,\\mathrm{m/s^{2}}' : x }],
    ['$2^{10}=$', '$2^{10}= 1024$', { answer: (x) => (x === '2^{10}=' ? '1024' : null) }],
    ['{漢字|かんじ||kanji} {{Ctrl+C}}', '漢字(かんじ)(kanji) \\fbox{\\texttt{Ctrl}}+\\fbox{\\texttt{C}}'],
    ['3. 셋\n4. 넷', '\\begin{enumerate}[start=3]\n  \\item 셋\n\n  \\item 넷\n\n\\end{enumerate}']
  ]) { const got = body(src, o).tex; assert.strictEqual(got, want, src); n++; }
}
// 각주와 시간표를 함께 써도 각주 목록은 하나 (칸의 글을 따로 읽을 때 각주가 지워지거나 두 번 나왔다)
{
  const h = md2.render('글[^1]\n\n```시간표\n요일: 월, 화\n1교시: **국어**, 수학\n```\n\n뒤[^2]\n\n[^1]: 하나\n[^2]: 둘');
  assert.ok((h.match(/class="footnotes"/g) || []).length === 1 && (h.match(/class="footnote-item"/g) || []).length === 2 && h.includes('<strong>국어</strong>'), h); n++;
}
// 따로 읽는 글(콜아웃 제목 · 루비 · 링크 별칭)의 \* · &amp; · U+코드 – 앞에는 "< />" 로 그려졌다
for (const [src, want] of [['{\\*나|x\\_y}', '<ruby>*나<rp>(</rp><rt>x_y</rt><rp>)</rp></ruby>'], ['{漢\\*|かん|\\*}', '<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp>*<rp>(</rp><rt>*</rt><rp>)</rp></ruby>'],
  ['[[노트|별 \\*칭 U+2605]]', '<a class="internal-link" data-href="노트" href="#">별 *칭 ★</a>'], ['![a\\*b](x.png)', '<img src="x.png" alt="a*b" />']]) { assert.strictEqual(md2.renderInline(src), want, src); n++; }
assert.ok(md2.render('> [!note] 메모 \\[1\\] &amp; **\\*** {\\_|x}\n> 본문').includes('<span class="callout-title-inner">메모 [1] &amp; <strong>*</strong> <ruby>_<rp>(</rp><rt>x</rt><rp>)</rp></ruby></span>')); n++;
// 문법 겹쳐 쓰기 (한국어 조사가 바로 붙어도)
for (const [src, want] of [
  ['**"인용"**은', '<strong>&quot;인용&quot;</strong>은'],
  ['**$x$**의', '<strong><span class="math math-inline">'],
  ['**[[노트]]**를', '<strong><a class="internal-link'],
  ['**==형광==**이', '<strong><mark>형광</mark></strong>이'],
  ['~~**굵게**~~는', '<s><strong>굵게</strong></s>는'],
  ['**`코드`**를', '<strong><code>코드</code></strong>를'],
  ['**보임%%숨김%%**은', '<strong>보임</strong>은'],
  ['{**漢字**|かんじ}', '<ruby><strong>漢字</strong><rp>(</rp><rt>かんじ</rt>'],
  ['{漢字|*かんじ*}', '<rt><em>かんじ</em></rt>'],
  ['{$|x|$|절댓값}', '<ruby><span class="math math-inline">'],
  ['^**2**^', '<sup><strong>2</strong></sup>'],
  ['x^$n+1$^', 'x<sup><span class="math'],
  ['^[[노트 이름]]^', '<sup><a class="internal-link'],
  ['[[노트|**굵게**]]', 'href="#"><strong>굵게</strong></a>'],
  ['**#태그**는', '<strong><a href="#" class="tag" data-tag="태그">#태그</a></strong>는'],
  ['(#태그)', '(<a href="#" class="tag"'],
]) { assert.ok(md2.renderInline(src).startsWith(want) || md2.renderInline(src).includes(want), src + ' → ' + md2.renderInline(src)); n++; }
// 겹쳐 쓰기 시험에서 찾아 고친 것
assert.ok(r('앞**#태그**뒤').includes('<strong><a href="#" class="tag" data-tag="태그">#태그</a></strong>')); n++;   // 한글 뒤 서식 기호 안의 태그
assert.strictEqual(r('가#나'), '가#나'); n++;                                                                       // 글자에 바로 붙은 # 는 아님
assert.ok(!/<a[^>]*>[^]*<a /.test(r('[[노트|#태그 별칭]]')) && r('[[노트|#태그 별칭]]').includes('>#태그 별칭</a>')); n++;   // 링크 안에 링크(태그)가 생기지 않음
assert.ok(r('{=={red}빨강==|읽기}').startsWith('<ruby><mark class="hl-red">빨강</mark>')); n++;                   // 루비 안의 형광펜 색
const tb3 = md2.render('| a | `x|y` |\n|---|---|\n| `p\\|q` | ``a|`b`` |');
assert.ok(tb3.includes('<th><code>x|y</code></th>') && tb3.includes('<td><code>p|q</code></td>') && tb3.includes('<td><code>a|`b</code></td>'), tb3); n++;   // 표 안 코드의 |
// 영어·밑줄(_)은 CommonMark 그대로
for (const [src, want] of [['snake_case_name', 'snake_case_name'], ['가_나_다', '가_나_다'], ['a**"b"**c', 'a**&quot;b&quot;**c'], ['h*#ref', 'h*#ref'], ['a#b', 'a#b'], ['2^10 그리고 3^5', '2^10 그리고 3^5']]) {
  assert.strictEqual(r(src), want, src); n++;
}
// 루비 아래쪽 {바탕||아래} · 위아래 {바탕|위||아래}
assert.strictEqual(r('{漢字||かんじ}'), '<ruby class="ruby-under">漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>'); n++;
assert.strictEqual(r('{漢字||かん|じ}'), '<ruby class="ruby-under">漢<rp>(</rp><rt>かん</rt><rp>)</rp>字<rp>(</rp><rt>じ</rt><rp>)</rp></ruby>'); n++;
assert.strictEqual(r('{漢字|かんじ||kanji}'), '<ruby class="ruby-under ruby-both"><ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby><rp>(</rp><rt>kanji</rt><rp>)</rp></ruby>'); n++;
assert.ok(r('{東京|とう|きょう||tō|kyō}').startsWith('<ruby class="ruby-under ruby-both"><ruby>東<rp>(</rp><rt>とう</rt><rp>)</rp></ruby><rp>(</rp><rt>tō</rt>')); n++;
for (const bad of ['{漢字||}', '{漢字|||x}', '{a|b|}', '{a||b||c}']) { assert.strictEqual(r(bad), bad, bad); n++; }
// 표 안의 | (루비·위키링크·임베드·수식)
const tb2 = md2.render('| a | b | c | d |\n|---|---|---|---|\n| {漢字|かんじ} | [[노트|별칭]] | [[노트2\\|별칭2]] | ![[그림.png|100]] |');
assert.ok(tb2.includes('<td><ruby>漢字') && tb2.includes('>별칭</a></td>') && tb2.includes('>별칭2</a></td>') && tb2.includes('width="100"') && (tb2.match(/<td>/g) || []).length === 4, tb2); n++;
assert.ok(!/[]/.test(md2.render('| a | b |\n|---|---|\n| {x|y| | 가 |\n\n    {a|b} | c')), '바꿔 둔 글자가 남지 않음'); n++;
// 수식 매크로: 기본(siunitx · physics), 보관함 전체의 \newcommand (보는 순서와 상관없이), 펼치기(한글 수식용), LaTeX 내보내기 패키지 · 서문
{
  const S = require('../js/syntax.js'), T = require('../js/tex.js');
  const red = (h) => /cc0000|katex-error/.test(h);
  for (const t of ['\\si{m/s}', '\\SI{3}{kg}', '\\unit{N}', '\\qty{1.5}{mol}', '\\dv{y}{x}', '\\pdv{f}{x}', '\\ang{30}']) { assert.ok(!red(S.renderTex(t, false, K)), t); n++; }
  assert.deepStrictEqual(S.texDefs('$\\newcommand{\\RR}{\\mathbb{R}} \\newcommand\\vv[1]{\\mathbf{#1}} \\def\\N#1{N_{#1}} \\DeclareMathOperator{\\sgn}{sgn}$').map((d) => d.name), ['\\RR', '\\vv', '\\N', '\\sgn']); n++;
  S.setVaultMacros(['정의 노트 $\\newcommand{\\RR}{\\mathbb{R}}$ $\\DeclareMathOperator{\\sgn}{sgn}$ $\\newcommand{\\ip}[2][x]{\\langle #1, #2 \\rangle}$', '`\\newcommand{\\CODE}{x}` 코드 안은 정의 아님'], K);
  assert.ok(!red(S.renderTex('\\RR^n + \\sgn x + \\ip{y}', false, K)), '다른 노트의 정의를 처음부터 앎'); n++;
  assert.ok(red(S.renderTex('\\CODE', false, K)), '코드 안 정의는 빼기'); n++;
  assert.strictEqual(S.expandTexMacros('\\RR^n'), '{\\mathbb{R}}^n'); n++;
  assert.strictEqual(S.expandTexMacros('\\ip[u]{v} \\ip{w}'), '{\\langle u, v \\rangle} {\\langle x, w \\rangle}'); n++;
  assert.strictEqual(S.expandTexMacros('\\newcommand{\\Q}{\\mathbb{Q}}\\Q'), '{\\mathbb{Q}}', '수식 안 정의는 지우고 펼침'); n++;
  assert.strictEqual(S.expandTexMacros('\\dv{y}{x}'), '{\\frac{\\mathrm{d}y}{\\mathrm{d}x}}'); n++;
  const mdx = S.createParser({});
  const src = '$x \\in \\RR$, $\\cancel{a}$, $30\\degree$, $\\SI{3}{m/s}$, $\\dv{y}{x}$, $\\bm{v}$\n\n$$\n\\begin{CD} A @>>> B \\end{CD}\n$$\n';
  const env = {};
  const pre = T.toLatex(mdx.parse(src, env), env, { title: 't', macros: S.vaultMacroDefs() }).tex.split('\\begin{document}')[0];
  for (const pkg of ['cancel', 'gensymb', 'bm', 'amscd']) { assert.ok(pre.includes('\\usepackage{' + pkg + '}'), pkg + ' 패키지'); n++; }
  assert.ok(pre.includes('\\DeclareRobustCommand{\\RR}{\\mathbb{R}}') && !pre.includes('\\sgn'), '쓴 명령의 정의만 서문에'); n++;
  // siunitx 는 \num{1,234} 를 1.234 로 바꾸고 physics 는 다른 명령들까지 바꾼다 → 화면과 같은 뜻으로 직접 정의한다
  assert.ok(pre.includes('\\providecommand{\\SI}[2]{#1\\,\\mathrm{#2}}') && pre.includes('\\providecommand{\\dv}[2]{\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}}') && !/siunitx|physics/.test(pre), pre); n++;
  S.setVaultMacros([], K);
  assert.ok(red(S.renderTex('\\RR', false, K)), '정의를 지우면 다시 모를 때 사라짐'); n++;
}
// LaTeX: 화면에서는 되지만 LaTeX 에서는 컴파일이 멈추거나 글자가 사라지던 것들
{
  const S = require('../js/syntax.js'), K = require('katex'), T = require('../js/tex.js'), mdx = S.createParser({});
  const check = (tex, d) => T.readCheck(S.renderTex(tex, d, K));
  const tex = (src, o) => { const env = {}, r = T.toLatex(mdx.parse(src, env), env, { title: 't', check, color: () => '#9932cc', ...o }).tex.split('\\begin{document}'); return { pre: r[0], body: r[1].replace('\\maketitle', '').replace('\\end{document}', '').trim() }; };
  const is = (src, want, why) => { assert.strictEqual(tex(src).body, want, why); n++; };
  const has = (src, pre, why) => { const r = tex(src); assert.ok(r.pre.includes(pre), (why || '') + ' ' + pre + '\n' + r.pre); n++; return r; };
  // 형광펜 · 밑줄(ulem) 안의 링크와 각주는 닫았다가 다시 연다
  is('==가 [링크](https://a.b) 나==', '\\hlmark{yellow!50}{가 }\\href{https://a.b}{\\hlmark{yellow!50}{링크}}\\hlmark{yellow!50}{ 나}');
  is('++가[^1] 나++\n\n[^1]: 하나', '\\uline{가}\\footnote{하나}\\uline{ 나}');
  // 같은 각주를 다시 부르면 같은 번호로, 제목 링크는 그 제목으로
  is('가[^1] 나[^1]\n\n[^1]: 하나', '가\\footnote{\\label{fn:1}하나} 나\\textsuperscript{\\ref{fn:1}}');
  is('# 첫 제목\n\n[[#첫 제목|위로]] [[#첫 제목]]', '\\section{첫 제목}\\label{sec:1}\n\n\\hyperref[sec:1]{위로} \\hyperref[sec:1]{첫 제목}');
  is('# 제목[^1]\n\n[^1]: 하나', '\\section{제목\\protect\\footnote{하나}}');
  // 수식 안의 한글은 수식 글꼴에 없다
  is('$속도 = \\frac{거리}{\\text{걸린 시간}}$', '$\\text{속도} = \\frac{\\text{거리}}{\\text{걸린 시간}}$');
  is('$\\ce{A ->[가열] B}$', '$\\ce{A ->[\\text{가열}] B}$');
  is('$$a = b \\tag{가}$$', '\\[\na = b \\tag{가}\n\\]');
  is('$x⁻¹ + a₁₂$', '$x^{-1} + a_{12}$');
  is('$50%$ 다음', '$50$ 다음');
  is('$$a\\\\b$$', '\\[\n\\begin{gathered}a\\\\b\\end{gathered}\n\\]');
  is('$\\color{darkorchid}x$', '$\\color[HTML]{9932CC}x$');
  is('$\\frac{a$ 뒤', '{\\color{red}\\texttt{\\textbackslash{}frac\\{a}} 뒤');
  is('| $$x \\tag{1}$$ |\n|---|\n| 나 |', '\\begin{center}\n\\begin{tabular}{|l|}\n\\hline\n\\bfseries \\raisebox{0pt}[\\dimexpr\\height+3pt][\\dimexpr\\depth+3pt]{$\\displaystyle x\\qquad\\text{(1)}$} \\\\ \\hline\n나 \\\\ \\hline\n\\end{tabular}\n\\end{center}');
  has('$x \\in \\R$', '\\providecommand{\\R}{\\mathbb{R}}', 'KaTeX 에만 있는 명령');
  has('$\\foo x$', '\\providecommand{\\foo}{\\text{\\textbackslash foo}}', '모르는 명령');
  assert.strictEqual(has('$\\newcommand{\\vv}[1]{\\vec{#1}}\\vv a$ 와 $\\vv b$', '\\DeclareRobustCommand{\\vv}[1]{\\vec{#1}}', '노트에서 정의한 명령').body, '$\\vv a$ 와 $\\vv b$'); n++;
  has('⅓ 💡', '\\newunicodechar{⅓}{\\flchar{2153}}'); has('⅓ 💡', '\\usepackage{twemojis}');
  has('$ΔG$', '\\newunicodechar{Δ}');
  has('- 1\n    - 2\n        - 3\n            - 4\n                - 5', '\\setlistdepth{');
  // 표의 칸에서 <br> 은 행을 끝내지 않는다, 노트에서 정의한 명령의 속도 고치고 그 꾸러미를 부르며, 글자 정의와 hyperref 보다 뒤에 둔다
  { const r = tex('| 가<br>나 | 다 |\n|---|--:|\n| 1 | **둘<br>셋** |').body; n++;
    assert.ok(r.includes('\\bfseries \\begin{varwidth}{\\linewidth}\\raggedright\\strut 가\\newline 나\\strut{}\\end{varwidth} & \\bfseries 다 \\\\ \\hline') && r.includes('\\raggedleft\\strut \\textbf{둘\\newline 셋}'), r);
    const d = has('$\\newcommand{\\vb}[1]{\\bm{#1}}\\newcommand{\\d}{\\mathbb{1}}\\vb{x}\\d$', '\\usepackage{bm}', '정의 속의 꾸러미').pre;
    assert.ok(d.indexOf('\\DeclareRobustCommand{\\d}{{\u{1D7D9}}}') > Math.max(d.indexOf('{hyperref}'), d.indexOf('\\newunicodechar{\u{1D7D9}}')), d); n++;
    is('$\\usepackage{x} a$', '$\\text{\\textbackslash{}usepackage}{x} a$', '서문 명령'); has('$\\한글$', '\\providecommand{\\한}{', '한글 이름'); }
  // 시간표 첫 줄은 요일만 적어도, 표처럼 | 로 적어도 된다
  const week = (src) => { const h = mdx.render('```시간표\n' + src + '\n```'); return [...h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((x) => x[1].replace(/<[^>]+>/g, '').trim()).join('/')).join(' ; '); };
  for (const [src, want] of [['월, 화, 수\n1교시: 국어, 수학, 영어', '/월/화/수 ; 1교시/국어/수학/영어'], ['| 교시 | 월 | 화 |\n|---|---|---|\n| 1 | 국어 | 수학 |', '/월/화 ; 1/국어/수학'], ['Mon Tue Wednesday\n1: a, b, c', '/Mon/Tue/Wednesday ; 1/a/b/c'],
    ['점심\n1교시: 국어', '/월/화/수/목/금 ; /점심 ; 1교시/국어////'], ['월: 국어, 수학\n화: 영어, 과학', '/월/화/수/목/금 ; 월/국어/수학/// ; 화/영어/과학///']]) { n++; assert.strictEqual(week(src), want, src); }
  // 시간표 칸의 [[노트|별칭]] · $f(x, y)$ 는 나누지 않는다
  const tt = mdx.render('```시간표\n요일: 월, 화, 수\n1교시: [[수학#1장|수학]], $f(x, y)$ | `a, b`\n```').replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/g, '');
  assert.strictEqual((tt.match(/<td/g) || []).length, 3); assert.ok(/>수학<\/a><\/td>/.test(tt) && /<code>a, b<\/code><\/td>/.test(tt), tt); n++;
}
console.log(`[Fluorite 문법]      ${n}개 테스트 통과`);
