/* ==========================================================================
 * Fluorite – LaTeX(.tex) 내보내기
 *
 *   FluoriteTex.toLatex(tokens, env, opts) → .tex 문서 글
 *     tokens/env: FluoriteSyntax 파서의 md.parse(src, env) 결과
 *     opts: { title, find(주소) → 보관함의 경로, embed(name) → { tokens, env } | null, captions: false 면 그림 설명을 넣지 않음, breaks: 줄바꿈 그대로 보이기,
 *             answer(수식) → = 로 끝난 수식의 답, pu(글) → \pu{} 를 풀어 쓴 수식, macros: 보관함의 다른 노트에서 정의한 명령 { '\이름': 정의한 문장 },
 *             check(수식, 따로 놓는가) → 화면(KaTeX)에서 그려 본 결과 (readCheck) { error, unknown: ['\모르는 명령'] }, color(이름) → CSS 색 이름의 '#rrggbb' }
 *     결과: { tex, images: [글에서 부르는 그림 파일 이름], files: [{ name, src 보관함의 그림 | fence 그려서 넣을 다이어그램 · 그래프 }] }
 *
 *   XeLaTeX · kotex 기준 (Overleaf: Menu → Compiler → XeLaTeX).
 *   수식은 원문 LaTeX 를 그대로 옮기고, 마크다운 서식은 LaTeX 명령으로 바꾼다.
 *   그림은 \flimage{파일 이름}(서문에 정의 – 파일이 있으면 \includegraphics) 으로 남기고, 앱이 files 의 그림을 LaTeX 가 여는 형식으로 바꿔 .tex 와 함께 묶는다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./syntax.js'));
  else root.FluoriteTex = factory(root.FluoriteSyntax);
})(typeof self !== 'undefined' ? self : this, function (syntax) {
  'use strict';

  // 글자 그대로 쓸 때 LaTeX 특수 문자를 바꾼다
  function escCode(s) {
    return String(s).replace(/[\\{}$&#%_^~]/g, function (c) {
      return { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_', '^': '\\^{}', '~': '\\textasciitilde{}' }[c];
    });
  }
  // 글: LaTeX 는 -- 를 –, `` 를 “, 곧은 " 를 늘 ” 로 바꾼다 → -- 와 `` 는 친 글자대로, 곧은 따옴표는 여는 것 · 닫는 것을 가려 둥글게
  function esc(s) {
    s = String(s).replace(EMOJI, function (x) { return x.replace(/\uFE0F/g, '').length > (x.codePointAt(0) > 0xffff ? 2 : 1) ? '\uE001' + emojiName(x) + '\uE002' : x; })
      .replace(/[!-~]{30,}/g, soften);                       // 긴 주소 · 경로는 기호 뒤에서 줄이 바뀔 수 있게
    return escCode(s).replace(/\uE001/g, '\\flemoji{').replace(/\uE002/g, '}').replace(/\u200B/g, '\\allowbreak{}').replace(/`(?=`)/g, '`{}').replace(/-(?=-)/g, '-{}').replace(/<(?=<)/g, '<{}').replace(/>(?=>)/g, '>{}').replace(/,(?=,)/g, ',{}')
      .replace(/(^|[\s([{<「『“‘/·~=:,-])"(?=\S)/g, '$1``').replace(/"/g, "''").replace(/(^|[\s([{<「『“`/·~=:,-])'(?=[^\s'])/g, function (m0, a) { return a === '`' ? m0 : a + '`'; })
      .replace(/[“”]/g, function (c) { return c === '“' ? '``' : "''"; });
  }
  function soften(s) { return s.replace(/[\/\\._,;:=?&-](?=\w)/g, '$&\u200B'); }
  // 줄 안 코드
  function tt(s) { s = String(s); return '\\texttt{' + escCode(s.length > 24 ? soften(s) : s).replace(/\u200B/g, '\\allowbreak{}') + '}'; }
  // 여러 글자로 된 그림 글자(국기 · 피부색 · 이어 붙인 것)는 한 덩어리로, 나머지는 글자마다 서문에서 정한다
  var EMOJI = /[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?(?:\u200D\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?)*/gu;
  // twemojis 꾸러미의 이름: 코드를 - 로 이은 것 (U+200D 로 이은 것이 아니면 모양 표시 FE0F 는 뺀다)
  var FONTS = ['FreeMono.otf', 'FreeMono.ttf', 'DejaVuSansMono.ttf', 'FreeSerif.otf', 'FreeSerif.ttf', 'DejaVuSans.ttf', 'HaranoAjiMincho-Regular.otf', 'FandolSong-Regular.otf', 'NotoSerifCJK-Regular.ttc', 'ipaexm.ttf', 'ipag.ttf'];
  function emojiName(x) { if (x.indexOf('\u200D') < 0) x = x.replace(/\uFE0F/g, ''); return Array.from(x).map(function (c) { return c.codePointAt(0).toString(16); }).join('-'); }
  // 코드 블록 안: Verbatim 은 \end{Verbatim} 만 피하면 된다. 탭은 너비가 정해져 있지 않아 빈칸으로
  function verb(s) { return String(s).replace(/\\end\s*\{Verbatim\}/g, '\\end{Verbatim }').replace(/\t/g, '    '); }
  // 글의 너비 어림 (반각 1 · 한글 같은 전각 2) – 표의 열 너비를 나눌 때
  function widthOf(list) {
    return (list || []).reduce(function (n, t) {
      if (t.type === 'image' || t.type === 'fl_embed') return n + 24;
      if (t.type === 'fl_math') return n + t.content.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}^_\s]/g, '').length;
      if (t.type === 'fl_wikilink') return n + String(t.meta.alias || t.meta.target).length * 2;
      return n + String(t.content || '').replace(/[\u1100-\uffdc]/g, 'xx').length + (t.children ? widthOf(t.children) : 0);
    }, 0);
  }
  var CALLOUT_KO = { note: '메모', abstract: '요약', info: '정보', todo: '할 일', tip: '팁', success: '성공', question: '질문', warning: '주의',
    failure: '실패', danger: '위험', bug: '버그', example: '예시', quote: '인용' };
  var CALLOUT_COLOR = { note: 'blue', abstract: 'teal', info: 'blue', todo: 'blue', tip: 'teal', success: 'green', question: 'orange', warning: 'orange',
    failure: 'red', danger: 'red', bug: 'red', example: 'violet', quote: 'gray' };
  var HL = { red: 'red!25', orange: 'orange!30', yellow: 'yellow!50', green: 'green!25', cyan: 'teal!25', blue: 'cyan!25', purple: 'violet!25', pink: 'pink!50', gray: 'gray!25' };
  // =={#ff8800}글== – 흰 종이에서 형광펜처럼 보이게 밝게 섞는다
  function hlColor(t) {
    var name = (/hl-(\w+)/.exec((t.attrGet && t.attrGet('class')) || '') || [])[1], c = name === 'custom' && /--hl-rgb:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(t.attrGet('style') || '');
    if (!c) return HL[name] || HL.yellow;
    c = [c[1], c[2], c[3]].map(function (v) { return Math.round(v * 0.45 + 255 * 0.55); });
    return 'rgb,255:red,' + c[0] + ';green,' + c[1] + ';blue,' + c[2];
  }
  // 글 안의 HTML 태그 → [여는 명령, ulem(줄 긋기)인가]
  var HTML = { b: ['\\textbf{'], strong: ['\\textbf{'], i: ['\\emph{'], em: ['\\emph{'], u: ['\\uline{', 1], ins: ['\\uline{', 1], s: ['\\sout{', 1], del: ['\\sout{', 1], strike: ['\\sout{', 1],
    sub: ['\\textsubscript{'], sup: ['\\textsuperscript{'], code: ['\\texttt{'], kbd: ['\\texttt{'], small: ['{\\small '], mark: ['\\hlmark{yellow!50}{', 1] };
  var SECTION = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'];
  var IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf)$/i;

  // 수식에 쓴 명령에 따라 필요한 패키지 (빠지면 Overleaf 에서 컴파일 오류)
  var MATH_PKGS = [
    [/\\(ce|pu)(?![A-Za-z])/, 'mhchem'], [/\\[bx]?cancel(?![A-Za-z])/, 'cancel'], [/\\degree(?![A-Za-z])/, 'gensymb'], [/\\bm(?![A-Za-z])/, 'bm'],
    [/\\(color|textcolor|f?colorbox)(?![A-Za-z])/, 'xcolor'], [/\\begin\{CD\}/, 'amscd'], [/\\(mathscr)(?![A-Za-z])/, 'mathrsfs'], [/\\sout(?![A-Za-z])/, 'ulem'],
    [/\\begin\{(?:d|r|dr)cases\*?\}|\\begin\{[pbBvV]?(?:small)?matrix\*\}|\\(math[lrc]lap|(?:over|under)bracket|x(?:Left|Right|Leftright)arrow|xhook(?:left|right)arrow|xmapsto|xleftrightarrow|x(?:left|right)harpoon(?:down|up)|xrightleftharpoons|xleftrightharpoons)(?![A-Za-z])/, 'mathtools'],
    [/\\([bB]ra|[kK]et|[bB]raket|[sS]et)(?![A-Za-z])/, 'braket'], [/\\(llbracket|rrbracket|mapsfrom|minuso)(?![A-Za-z])/, 'stmaryrd'],
    [/\\hdashline(?![A-Za-z])|\\begin\{array\}\s*(?:\[\w\])?\s*\{[^{}]*:/, 'arydshln'], [/\\(?:math)?reflectbox(?![A-Za-z])/, 'reflect']
  ];
  // 화면(KaTeX)에는 있지만 LaTeX 에는 없는 명령: 이름 → 뜻 (#1 · #2 가 있으면 인수를 받고, x 로 시작하는 화살표는 [아래]{위}). 수식에 쓴 것만 서문에서 정의한다
  var DEFS = {
    si: '\\mathrm{#1}', unit: '\\mathrm{#1}', SI: '#1\\,\\mathrm{#2}', qty: '#1\\,\\mathrm{#2}', num: '#1', ang: '#1^{\\circ}',
    dv: '\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}', pdv: '\\frac{\\partial #1}{\\partial #2}',
    argmax: '\\operatorname*{arg\\,max}', argmin: '\\operatorname*{arg\\,min}', plim: '\\operatorname*{plim}', KaTeX: '\\mathrm{KaTeX}',
    Overrightarrow: '\\overset{\\Rightarrow}{#1}', overleftharpoon: '\\overset{\\leftharpoonup}{#1}', overrightharpoon: '\\overset{\\rightharpoonup}{#1}',
    overgroup: '\\overline{#1}', undergroup: '\\underline{#1}', overlinesegment: '\\overline{#1}', underlinesegment: '\\underline{#1}', utilde: '\\underset{\\sim}{#1}', widecheck: '\\check{#1}',
    mathsfit: '\\mathsf{#1}', mathreflectbox: '\\text{\\reflectbox{$#1$}}', phase: '\\angle\\underline{#1}', angl: '\\overline{#1\\,}\\!|', angln: '\\overline{n\\,}\\!|',
    lBrace: '\\mathopen{\\{\\mkern-3.2mu[}', rBrace: '\\mathclose{]\\mkern-3.2mu\\}}', imageof: '\\mathrel{\\bullet\\mkern-3mu-\\mkern-3mu\\circ}', origof: '\\mathrel{\\circ\\mkern-3mu-\\mkern-3mu\\bullet}',
    oiint: '\\mathop{\\vcenter{\\hbox{\\ooalign{$\\displaystyle\\iint$\\cr\\hidewidth$\\bigcirc$\\hidewidth}}}}\\nolimits', oiiint: '\\mathop{\\vcenter{\\hbox{\\ooalign{$\\displaystyle\\iiint$\\cr\\hidewidth$\\bigcirc$\\hidewidth}}}}\\nolimits',
    xlongequal: '=\\joinrel=\\joinrel=', xtwoheadrightarrow: '\\twoheadrightarrow', xtwoheadleftarrow: '\\twoheadleftarrow', xtofrom: '\\rightleftarrows', xrightleftarrows: '\\rightleftarrows', xrightequilibrium: '\\rightleftharpoons', xleftequilibrium: '\\rightleftharpoons',
    blue: '\\textcolor[HTML]{6495ED}{#1}', orange: '\\textcolor[HTML]{FFA500}{#1}', pink: '\\textcolor[HTML]{FF00AF}{#1}', red: '\\textcolor[HTML]{DF0030}{#1}', green: '\\textcolor[HTML]{28AE7B}{#1}', gray: '\\textcolor{gray}{#1}', purple: '\\textcolor[HTML]{9D38BD}{#1}'
  };
  ('R,reals,Reals=\\mathbb{R} N,natnums=\\mathbb{N} Z=\\mathbb{Z} Complex,cnums=\\mathbb{C} real=\\Re image=\\Im omicron=o thetasym=\\vartheta ' +
    'Alpha=A Beta=B Epsilon=E Zeta=Z Eta=H Iota=I Kappa=K Mu=M Nu=N Omicron=O Rho=P Tau=T Chi=X '.replace(/=(\w)/g, '=\\mathrm{$1}') +
    'Darr,dArr=\\Downarrow darr=\\downarrow Uarr,uArr=\\Uparrow uarr=\\uparrow Larr,lArr=\\Leftarrow larr=\\leftarrow Rarr,rArr=\\Rightarrow rarr=\\rightarrow Harr,hArr,Lrarr,lrArr=\\Leftrightarrow harr,lrarr=\\leftrightarrow ' +
    'alef,alefsym=\\aleph bull=\\bullet clubs=\\clubsuit diamonds=\\diamondsuit hearts=\\heartsuit spades=\\spadesuit Dagger=\\ddagger exist=\\exists infin=\\infty isin=\\in plusmn=\\pm sdot=\\cdot sect=\\S ' +
    'sub=\\subset sube=\\subseteq supe=\\supseteq weierp=\\wp lang=\\langle rang=\\rangle lt=< gt=> lparen=( rparen=) varvdots=\\vdots dotsx=\\ldots notni=\\not\\ni ordinarycolon=: ' +
    'arctg arcctg cosec cotg ctg cth ch sh tg'.replace(/\w+/g, '$&=\\operatorname{$&}'))
    .split(' ').forEach(function (x) { var k = x.indexOf('='); x.slice(0, k).split(',').forEach(function (n) { DEFS[n] = x.slice(k + 1); }); });
  // := 꼴의 기호들 (\coloneqq · \colonequals …)
  (function () {
    var one = '\\mathrel{\\mathop:}', two = one + '\\mathrel{\\mkern-.9mu}' + one, near = '\\mathrel{\\mkern-1.2mu}', put = function (names, def) { names.split(' ').forEach(function (n) { DEFS[n] = '\\mathrel{' + def + '}'; }); };
    put('vcentcolon ratio', '\\mathop:'); put('dblcolon coloncolon', two);
    [['', '', '', one], ['C', 'colon', 'colon', two]].forEach(function (k) {
      var c = k[0] || 'c', e = k[0] ? 'q' : 'q';
      put(c + 'oloneqq colon' + k[1] + 'equals', k[3] + near + '='); put(c + 'oloneq colon' + k[1] + 'minus', k[3] + near + '\\mathrel{-}');
      put(c + 'olonapprox' + (k[0] ? ' coloncolonapprox' : ''), k[3] + near + '\\approx'); put(c + 'olonsim' + (k[0] ? ' coloncolonsim' : ''), k[3] + near + '\\sim');
      put((k[0] ? 'E' : 'e') + 'qqcolon equalscolon' + k[2], '=' + near + k[3]); put((k[0] ? 'E' : 'e') + 'qcolon minuscolon' + k[2], '\\mathrel{-}' + near + k[3]);
      put('simcolon' + k[2], '\\sim' + near + k[3]); put('approxcolon' + k[2], '\\approx' + near + k[3]);
    });
  })();
  function defOf(name) {
    if (Object.prototype.hasOwnProperty.call(DEFS, name)) return DEFS[name];
    var shade = /^(?:(blue|teal|green|gold|red|maroon|purple|mint|gray)[A-I]|ka(Blue|Green))$/.exec(name);      // KaTeX 의 색 이름들 (\blueA …)
    return shade ? '\\textcolor{' + ({ gold: 'orange', maroon: 'purple', mint: 'teal' }[shade[1]] || shade[1] || shade[2].toLowerCase()) + '}{#1}' : null;
  }
  // 따로 놓는 수식에서 스스로 수식 모드를 여는 환경 → 줄 안 · \[ \] 안에서 쓸 때의 이름
  var INNER = { align: 'aligned', flalign: 'aligned', gather: 'gathered', multline: 'gathered', alignat: 'alignedat', equation: '', eqnarray: 'array' };
  var TAG = /\\tag(\*?)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/;

  // 기본 글꼴(Latin Modern)에 없는 글자 – 그대로 두면 PDF 에서 소리 없이 빠진다. 쓴 것만 서문에서 수식 기호로 이어 준다
  var CHARS = {};
  ('α alpha β beta γ gamma δ delta ε varepsilon ϵ epsilon ζ zeta η eta θ theta ϑ vartheta ι iota κ kappa λ lambda μ mu ν nu ξ xi π pi ρ rho σ sigma ς varsigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega ' +
    '≤ leq ≥ geq ≦ leqq ≧ geqq ≠ neq ≈ approx ≡ equiv ∼ sim ≅ cong ≪ ll ≫ gg ∝ propto ∴ therefore ∵ because ∫ int ∬ iint ∮ oint ∑ sum ∏ prod ∂ partial ∇ nabla ∈ in ∉ notin ∋ ni ⊂ subset ⊃ supset ⊆ subseteq ⊇ supseteq ∪ cup ∩ cap ∅ emptyset ' +
    '∀ forall ∃ exists ∠ angle ⊥ perp ∥ parallel ∧ wedge ∨ vee ¬ neg ⊕ oplus ⊗ otimes ∘ circ ⋅ cdot ⋯ cdots ⋮ vdots ⋱ ddots ⇒ Rightarrow ⇐ Leftarrow ⇔ Leftrightarrow ↔ leftrightarrow ↦ mapsto ⟶ longrightarrow ➡ rightarrow ∓ mp ' +
    'ℓ ell ℏ hbar ℵ aleph ✓ checkmark ✔ checkmark ✅ checkmark ✗ times ✘ times ✕ times ❌ times ⭐ bigstar ☐ square ☑ boxtimes ′ prime ⟨ langle ⟩ rangle ⌊ lfloor ⌋ rfloor ⌈ lceil ⌉ rceil')
    .split(' ').forEach(function (x, i, a) { if (i % 2) CHARS[a[i - 1]] = '\\' + x; });
  'ℝR ℕN ℤZ ℚQ ℂC'.split(' ').forEach(function (x) { CHARS[x[0]] = '\\mathbb{' + x[1] + '}'; });
  '₀₁₂₃₄₅₆₇₈₉'.split('').forEach(function (c, n) { CHARS[c] = '_{' + n + '}'; });
  '⁰⁴⁵⁶⁷⁸⁹'.split('').forEach(function (c, n) { CHARS[c] = '^{' + (n && n + 3) + '}'; });
  CHARS['⁺'] = '^{+}'; CHARS['⁻'] = '^{-}'; CHARS['ⁿ'] = '^{n}'; CHARS['₊'] = '_{+}'; CHARS['₋'] = '_{-}';
  // 글에서는 글꼴에 있지만 수식 안에서는 없거나 간격이 맞지 않는 기호
  var IN_MATH = { '×': '\\times', '÷': '\\div', '±': '\\pm', '∞': '\\infty', '°': '^{\\circ}', '→': '\\rightarrow', '←': '\\leftarrow', '↑': '\\uparrow', '↓': '\\downarrow', '·': '\\cdot', '…': '\\ldots', '√': '\\surd', '−': '-', '⁄': '/',
    '″': "''", '≒': '\\fallingdotseq', '△': '\\triangle', '□': '\\square', '○': '\\bigcirc', '●': '\\bullet', '★': '\\bigstar', '♠': '\\spadesuit', '♣': '\\clubsuit', '♥': '\\heartsuit', '♡': '\\heartsuit', '◇': '\\Diamond', '◆': '\\blacklozenge',
    'Α': '\\mathrm{A}', 'Β': '\\mathrm{B}', 'Ε': '\\mathrm{E}', 'Ζ': '\\mathrm{Z}', 'Η': '\\mathrm{H}', 'Ι': '\\mathrm{I}', 'Κ': '\\mathrm{K}', 'Μ': '\\mathrm{M}', 'Ν': '\\mathrm{N}', 'Ο': '\\mathrm{O}', 'Ρ': '\\mathrm{P}', 'Τ': '\\mathrm{T}', 'Χ': '\\mathrm{X}',
    'Γ': '\\Gamma', 'Δ': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda', 'Ξ': '\\Xi', 'Π': '\\Pi', 'Σ': '\\Sigma', 'Υ': '\\Upsilon', 'Φ': '\\Phi', 'Ψ': '\\Psi', 'Ω': '\\Omega',
    '＝': '=', '＋': '+', '－': '-', '＜': '<', '＞': '>', '（': '(', '）': ')' };
  ('≃ simeq ⇑ Uparrow ⇓ Downarrow ⇕ Updownarrow ⟵ longleftarrow ⟷ longleftrightarrow ⟸ Longleftarrow ⟹ Longrightarrow ⟺ Longleftrightarrow ♯ sharp ♮ natural ℘ wp ℑ Im ℜ Re').split(' ').forEach(function (x, i, a) { if (i % 2) CHARS[a[i - 1]] = '\\' + x; });
  CHARS['ο'] = 'o';
  var SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ⁱ': 'i' };
  var SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₐ': 'a', 'ₑ': 'e', 'ₒ': 'o', 'ₓ': 'x', 'ₙ': 'n', 'ₘ': 'm', 'ₖ': 'k', 'ᵢ': 'i', 'ⱼ': 'j' };
  // { } 묶음 하나의 끝 (s[i] 가 { ) – 짝이 없으면 -1
  function groupEnd(s, i) {
    for (var d = 0, j = i; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return j + 1; }
    return -1;
  }
  // 수식 글꼴에는 한글 · 한자 · 가나가 없어 그대로 두면 사라진다 → \text{} 로 (KaTeX 에서 \한글 은 \한 이라는 명령과 글이다)
  function hangul(s) { return s.replace(/(\\[\u1100-\ud7a3])?([\u1100-\u11ff\u3040-\u30ff\u3131-\u318e\u3400-\u9fff\uac00-\ud7a3]*)/g, function (x, cmd, t) { return (cmd || '') + (t ? '\\text{' + t + '}' : ''); }); }
  // 서문에서만 쓰거나 파일을 읽는 명령 – 수식에 잘못 적어 두면 컴파일이 멈춘다
  var PREAMBLE = /^\\(?:usepackage|RequirePackage|documentclass|DeclareMathOperator|DeclarePairedDelimiter\w*|DeclareDocumentCommand|PassOptionsTo\w+|AtBeginDocument|input|include|includeonly|bibliography|maketitle|makeatletter|makeatother|title|author|date)$/;
  // 수식에서 \text{…} 안은 두고 나머지에만
  function outsideText(s, fn) {
    var out = '', at = 0, re = /\\(?:text[a-z]*|mbox|hbox|fbox|ce|pu|tag\*?|label|(?:eq)?ref|begin|end)\s*(?=\{)/g, m;
    while ((m = re.exec(s))) { var e = groupEnd(s, re.lastIndex); if (e < 0) break; out += fn(s.slice(at, m.index)) + s.slice(m.index, e); at = re.lastIndex = e; }
    return out + fn(s.slice(at));
  }
  // 바깥(묶음 · 환경의 밖)에 줄바꿈 \\ 이 있는가
  function breaksLine(s) {
    for (var d = 0, i = 0, m; i < s.length; i++) {
      if (s[i] === '{') d++; else if (s[i] === '}') d--;
      else if (s[i] === '\\') {
        if (s[i + 1] === '\\') { if (!d) return true; }
        else if ((m = /^\\(begin|end)\s*\{/.exec(s.slice(i, i + 12)))) { d += m[1] === 'begin' ? 1 : -1; }
        i++;
      }
    }
    return false;
  }
  // align · gather … 로 시작해 그 환경(들)만으로 된 수식인가 – LaTeX 에서는 \[ \] 없이 적는다
  function ownDisplay(s) {
    for (var rest = s.trim(), m; rest; rest = rest.trim()) {
      if (!(m = /^\\begin\{(align|gather|equation|multline|flalign|alignat|eqnarray)(\*?)\}/.exec(rest))) return false;
      var d = 0, re = /\\(begin|end)\{([^{}]*)\}/g, e = -1, x;
      while ((x = re.exec(rest))) { d += x[1] === 'begin' ? 1 : -1; if (!d) { e = re.lastIndex; break; } }
      if (e < 0) return false;
      rest = rest.slice(e);
    }
    return true;
  }

  // 완성형(KS X 1001)의 특수문자 · 한자 · 가나 – 한글 글꼴(은바탕)에 들어 있다. 여기 없는 글자는 다른 글꼴로
  var KS = null, NOT_KS = /[\u212b⌒≒∽ːοĲĳŦĸŧŉ⅓⅔⅛⅜⅝⅞™\u0400-\u04ff]/;
  function inFont(c) {
    if (/[\u00a0-\u0137\u0139-\u0148\u014a-\u0165\u0168-\u017f\u01a0\u01a1\u01af\u01b0\u01cd-\u01d4\u02c6\u02c7\u02d8-\u02dd\u1ea0-\u1ef9\u2010\u2011\u2013\u2014\u2016\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2031\u2039-\u203b\u20a9\u20ab\u20ac\u2103\u2116\u2126\u2212\u2217\u2423\u25e6\u3000\u3131-\u318e\uac00-\ud7a3]/.test(c)) return !NOT_KS.test(c);
    if (!KS) {
      KS = {};
      try {
        var b = new Uint8Array(3), td = new TextDecoder('euc-kr'); b[2] = 32;
        for (var hi = 0xa1; hi < 0xfe; hi++) for (var lo = 0xa1; lo < 0xff; lo++) { b[0] = hi; b[1] = lo; var x = td.decode(b)[0]; if (x !== '\ufffd') KS[x] = 1; }
      } catch (e) { KS.all = 1; }
    }
    return (KS[c] === 1 || (KS.all === 1 && /[\u3000-\u30ff\u4e00-\u9fff]/.test(c))) && !NOT_KS.test(c);
  }

  function toLatex(tokens, env, opts) {
    opts = opts || {};
    var used = { color: false, tcolorbox: false, graphicx: false, hyperref: false, ulem: false, mhchem: false, verbatim: false, enumitem: false, amssymb: false, ruby: false };
    var mathSrc = [], codeSrc = [], own = {}, ownOrder = [], unknown = {}, refs = {}, labels2 = {}, tight = 0, heading = false;
    // \\ref · \\eqref 로 부르는 수식 이름과 \\label 을 단 수식 이름 – 둘 다 있으면 LaTeX 의 번호로, 아니면 화면에서처럼 이름을 적는다
    (function walk(list) {
      (list || []).forEach(function (t) {
        if (t.type === 'fl_math' || t.type === 'fl_math_block') {
          String(t.content).replace(/\\(?:eq)?ref\s*\{([^{}]*)\}/g, function (m, x) { refs[x] = true; });
          if (t.type === 'fl_math_block' || (t.meta && t.meta.display)) String(t.content).replace(/\\label\s*\{([^{}]*)\}/g, function (m, x) { labels2[x] = true; });
        }
        walk(t.children);
      });
    })(tokens);
    // 수식의 색: LaTeX(xcolor)은 이름 몇 가지만 안다 – #ff0000 과 CSS 의 색 이름은 값으로
    function hexOf(v) { var t = /\[HTML\]\{(\w+)\}/.exec(tint(v)) || [0, { red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', white: 'FFFFFF', orange: 'FFA500', gray: '808080', purple: '800080', pink: 'FFC0CB', cyan: '00FFFF', magenta: 'FF00FF' }[v] || '000000']; return t[1]; }
    function tint(v) {
      if (/^#\d$/.test(v)) return '{' + v + '}';              // 정의 속의 인수
      if (/^(red|green|blue|cyan|magenta|yellow|black|gray|white|darkgray|lightgray|brown|lime|olive|orange|pink|purple|teal|violet)$/.test(v)) return '{' + v + '}';
      var hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]|[0-9a-f]{2})?$/i.exec(v) || /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec((opts.color && opts.color(v)) || '');
      return hex ? '[HTML]{' + (hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1]).toUpperCase() + '}' : '{black}';
    }
    // 노트에서 정의한 명령(\newcommand · \def · \DeclareMathOperator)은 화면에서 노트 전체에 통한다 → 서문으로 옮긴다
    function define(src) {
      var d = syntax && syntax.parseTexDef ? syntax.parseTexDef(src) : null;
      if (!d) return src;
      d.body = repair(d.body);
      var line = '{' + d.name + '}' + (d.n ? '[' + d.n + ']' : '') + (d.opt != null ? '[' + d.opt + ']' : '') + '{' + d.body + '}';
      if (own[d.name] == null) { own[d.name] = line; ownOrder.push(d.name); return ''; }
      if (own[d.name] === line) return '';
      return '\\gdef' + d.name + '#1#2#3#4#5#6#7#8#9'.slice(0, d.n * 2) + '{' + d.body + '}';      // 뒤에서 다르게 다시 정의한 것은 그 자리부터
    }
    function packs(c) { MATH_PKGS.forEach(function (x) { if (x[0].test(c)) used[x[1]] = true; }); }
    // 화면(KaTeX)에서 되는 것이 LaTeX 에서도 되게 고친다 (수식에도, 노트에서 정의한 명령의 속에도)
    function repair(c) {
      // LaTeX 에서 % 는 줄 끝까지를 지우고 빈 줄은 수식을 끊는다 – 화면에서처럼 없는 것으로
      c = c.replace(/(^|[^\\])((?:\\\\)*)%[^\n]*(?:\n\s*|$)/g, '$1$2').replace(/\n[ \t]*(?=\n)/g, '').trim();
      if (!c) return '';
      // \pu{} 는 KaTeX · MathJax 에만 있다 – 보통 수식으로 풀어 쓴다
      if (opts.pu) c = c.replace(/\\pu\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, function (m, x) { return opts.pu(x); });
      c = c.replace(/\\(La)?TeX(?![A-Za-z])/g, '\\text{$&}').replace(/\\th(?![A-Za-z])/g, '\\operatorname{th}').replace(/\\empty(?![A-Za-z])/g, '\\emptyset')
        .replace(/\\(AA|aa)(?![A-Za-z])/g, '\\text{$&}').replace(/\\(?:pounds|mathsterling)(?![A-Za-z])/g, '\\text{£}')
        // LaTeX 의 이 글꼴들에는 대문자만 있다 – 작은 글자 · 숫자는 화면에서처럼 보통 글자로 (\\mathbb{1} 은 겹줄 1)
        .replace(/\\(mathbb|Bbb|mathcal|mathscr)\s*(?:\{([A-Za-z0-9]+)\}|([a-z0-9]))/g, function (m, font, a, b) {
          var t = a || b, bb = /bb/i.test(font);
          if (/^[A-Z]+$/.test(t)) return m;
          if (bb && t === '1') return '{\u{1D7D9}}';
          return '{' + t.replace(/[A-Z]+|[a-z0-9]+/g, function (x) { return /[A-Z]/.test(x) ? '\\' + font + '{' + x + '}' : bb && x === 'k' ? '\\Bbbk ' : x; }) + '}';
        })
        .replace(/\\(begin|end)\{darray\}/g, '\\$1{array}').replace(/\\\\(?=\*)/g, '\\\\{}')
        .replace(/\\(textcolor|color|colorbox)\s*\{\s*(#?\w+)\s*\}/g, function (m, cmd, v) { return '\\' + cmd + tint(v); })
        .replace(/\\fcolorbox\s*\{\s*(#?\w+)\s*\}\s*\{\s*(#?\w+)\s*\}\s*(?=\{)/g, function (m, a, b) { return /^#\d$/.test(a) || /^#\d$/.test(b) ? m : '\\fcolorbox[HTML]{' + hexOf(a) + '}{' + hexOf(b) + '}'; })
        .replace(/\\(eq)?ref\s*\{([^{}]*)\}/g, function (m, eq, x) { return labels2[x] ? m : '\\text{' + (eq ? '(' + esc(x) + ')' : esc(x)) + '}'; });
      c = outsideText(c, function (x) {
        return hangul(x.replace(/[⁰¹²³⁴-⁹⁺⁻⁼⁽⁾ⁿⁱ]+/g, function (r) { return '^{' + r.split('').map(function (k) { return SUP[k]; }).join('') + '}'; })
          .replace(/[₀-₎ₐₑₒₓₙₘₖᵢⱼ]+/g, function (r) { return '_{' + r.split('').map(function (k) { return SUB[k] || k; }).join('') + '}'; }));
      });
      // \ce{A ->[가열] B}: LaTeX 의 mhchem 은 \text 밖의 한글에서 멈춘다
      for (var ch = /\\ce\s*(?=\{)/g, cm; (cm = ch.exec(c));) {
        var ce = groupEnd(c, ch.lastIndex); if (ce < 0) break;
        var inner = outsideText(c.slice(ch.lastIndex, ce), hangul);
        c = c.slice(0, ch.lastIndex) + inner + c.slice(ce); ch.lastIndex += inner.length;
      }
      for (var so = /\\sout\s*(?=\{)/g, sm; (sm = so.exec(c));) {      // ulem 의 \\sout 은 수식 안에서 밑줄이 된다
        var se = groupEnd(c, so.lastIndex);
        if (se < 0) break;
        c = c.slice(0, sm.index) + '\\text{\\sout{$' + c.slice(so.lastIndex + 1, se - 1) + '$}}' + c.slice(se); so.lastIndex = sm.index + 13;
      }
      return c;
    }
    // 수식 하나 → LaTeX. 필요한 패키지를 적어 둔다
    function formula(src, display) {
      src = String(src).replace(/\uE000/g, '|');            // 표 안의 수식에서 잠시 바꿔 둔 |
      var seen = opts.check ? opts.check(src, display) : null;
      if (seen && seen.error && !/\\begin\{(?:multline|flalign|eqnarray)\*?\}/.test(src)) {        // (이 환경들은 KaTeX 만 모른다)
        used.xcolor = true; return '{\\color{red}' + tt(src.trim().replace(/\s+/g, ' ')) + '}'; }     // 잘못 쓴 수식은 화면에서처럼 원문을 붉게
      var strange = (seen && seen.unknown) || [];
      var val = opts.answer ? opts.answer(src) : null;       // $2^{10}=$ 처럼 = 로 끝난 수식은 화면에서처럼 답을 붙인다
      var c = src.trim() + (val != null ? ' ' + val : '');
      if (syntax && syntax.texDefs) syntax.texDefs(c).forEach(function (d) { c = c.replace(d.src, function () { return define(d.src); }); });
      strange.forEach(function (x) { if (PREAMBLE.test(x)) c = c.replace(new RegExp('\\\\' + x.slice(1) + '(?![A-Za-z])', 'g'), '\\text{\\textbackslash{}' + x.slice(1) + '}'); else unknown[x] = true; });
      c = repair(c);
      if (!c) return '';
      mathSrc.push(c);
      packs(c);
      var label = (/\\label\s*\{([^{}]*)\}/.exec(c) || [])[1], keep = display && !tight && label != null && refs[label];
      if (!keep) c = c.replace(/\\label\s*\{[^{}]*\}/g, '').trim();
      if (display && !tight && ownDisplay(c)) return '\n' + c + '\n';
      // 줄 안이나 \[ \] 안에서는 align → aligned
      c = c.replace(/\\(begin|end)\{(align|gather|equation|multline|flalign|alignat|eqnarray)\*?\}/g, function (m, a, env) { return INNER[env] ? '\\' + a + '{' + INNER[env] + '}' + (a === 'begin' && env === 'eqnarray' ? '{rcl}' : '') : ''; });
      // KaTeX 는 aligned · cases 안의 \tag 도 받지만 LaTeX 에서는 오류 – 수식 끝으로 옮긴다. 줄 안의 수식에서는 글자로
      var tags = [], tag;
      while ((tag = TAG.exec(c))) { tags.push(tag); c = c.slice(0, tag.index) + c.slice(tag.index + tag[0].length); }
      c = c.replace(/\\(?:notag|nonumber)(?![A-Za-z])/g, '').trim();
      if (breaksLine(c)) c = '\\begin{gathered}' + c + '\\end{gathered}';
      if (display && !tight) {
        if (keep && !tags.length) return '\n\\begin{equation}\n' + c + '\n\\end{equation}\n';
        return '\n\\[\n' + c + (tags.length ? ' ' + tags[0][0] : '') + '\n\\]\n';
      }
      var line = '$' + (display ? '\\displaystyle ' : '') + c.replace(/\s*\n\s*/g, ' ') + tags.map(function (t) { return '\\qquad\\text{' + (t[1] ? t[2] : '(' + t[2] + ')') + '}'; }).join('') + '$';
      // 표의 칸에 놓은 큰 수식은 줄에 닿지 않게 위아래를 띄운다
      return display && cellCols ? '\\raisebox{0pt}[\\dimexpr\\height+3pt][\\dimexpr\\depth+3pt]{' + line + '}' : line;
    }
    var images = [], files = [], cellCols = 0, colSpec = [], broken = false, lateNotes = [], boxes = 0, numbered = false;
    var depth = 0, notes = [], inNote = 0, labels = 0;

    // 각주 내용은 문서 끝(footnote_open … footnote_close)에 있다 – 노트마다(임베드한 노트도 제 각주가 따로) 먼저 모아 둔다
    function gather(tokens, nenv) {
      var list = {}, known = (nenv && nenv.footnotes && nenv.footnotes.list) || [];
      for (var k = 0; k < tokens.length; k++) {
        if (tokens[k].type !== 'footnote_open') continue;
        var id = tokens[k].meta.id, from = k + 1;
        while (k < tokens.length && tokens[k].type !== 'footnote_close') k++;
        list[id] = { tokens: tokens.slice(from, k).filter(function (x) { return x.type !== 'footnote_anchor'; }), many: known[id] && known[id].count > 1 };
      }
      notes.push({ env: nenv, list: list });
    }
    function noteOf(id, nenv) { for (var k = 0; k < notes.length; k++) if (notes[k].env === nenv) return notes[k].list[id]; return null; }

    // [[#제목]] 은 문서 안의 그 제목으로 가는 링크로 – 부르는 제목에만 \label 을 단다
    var wanted = {};
    function norm(s) { return s.replace(/\s+/g, ' ').trim().toLowerCase(); }
    function plain(list) { return (list || []).map(function (t) { return t.type === 'fl_wikilink' ? t.meta.alias || t.meta.target : t.type === 'fl_ruby' ? t.meta.base : t.children && t.children.length ? plain(t.children) : t.content || ''; }).join(''); }
    function inNoteLink(t) { return t.type === 'fl_wikilink' && /^#[^^]/.test(t.meta.target) ? norm(t.meta.target.split('#').pop()) : null; }
    (function walk(list) { (list || []).forEach(function (t) { var k = inNoteLink(t); if (k != null) wanted[k] = ''; walk(t.children); }); })(tokens);
    tokens.forEach(function (t, k) { if (t.type !== 'heading_open') return; var name = norm(plain(tokens[k + 1].children)); if (wanted[name] === '') t.texLabel = wanted[name] = 'sec:' + (++labels); });

    function inline(children, fenv) {
      var out = '';
      // 밑줄 · 취소선 · 형광펜(ulem)은 안쪽 묶음 { } 에서 줄을 바꾸지 못해, 긴 **굵은 글**이 종이 밖으로 나간다
      //   → 굵게 · 기울임을 만나면 닫았다가 그 안에서 다시 연다: \hlmark{c}{가 }\textbf{\hlmark{c}{나}}\hlmark{c}{ 다}
      var lines = [], opened = [];
      function wrap(cmd) { out += lines.map(function () { return '}'; }).join('') + cmd + lines.join(''); }
      function line(cmd) { lines.push(cmd); out += cmd; }
      // 표의 칸에서 \\ 는 행을 끝낸다
      function brk() { if (cellCols) { broken = true; wrap('\\newline '); } else wrap('\\\\\n'); }
      var list = children || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        switch (t.type) {
          // 줄 처음의 [ · * 는 앞의 \\ 나 \item 의 선택 인수로 읽힌다
          case 'text': out += (/^\s*[\[*]/.test(t.content) && /(^|\\\\\n)$/.test(out) ? '{}' : '') + esc(t.content); break;
          case 'softbreak': out += opts.breaks ? '\\\\\n' : '\n'; break;
          case 'hardbreak': brk(); break;
          case 'strong_open': wrap('\\textbf{'); break;
          case 'em_open': wrap('\\emph{'); break;
          case 'strong_close': case 'em_close': wrap('}'); break;
          case 's_open': line('\\sout{'); used.ulem = true; break;
          case 'fl_underline_open': line('\\uline{'); used.ulem = true; break;
          case 'fl_sup_open': out += '\\textsuperscript{'; break;
          case 'fl_sub_open': out += '\\textsubscript{'; break;
          case 'mark_open': {
            line('\\hlmark{' + hlColor(t) + '}{'); used.color = used.ulem = true; break;
          }
          case 's_close': case 'fl_underline_close': case 'mark_close': lines.pop(); out += '}'; break;
          case 'fl_sup_close': case 'fl_sub_close': out += '}'; break;
          case 'code_inline': codeSrc.push(t.content); out += tt(t.content); break;
          case 'fl_block_id': break;                          // ^블록ID 는 화면에도 보이지 않는다
          case 'fl_kbd': out += t.content.split('+').map(function (k) { codeSrc.push(k); return '\\fbox{\\texttt{' + escCode(k.trim()) + '}}'; }).join('+'); break;
          case 'fl_ruby': {
            // 글자마다 단 읽기는 이어 붙이고(螢石(형석)) 로마자는 띄운다(Tō kyō) – 한글 · Word 로 저장할 때와 같게
            var rd = function (list) { var r = (list || []).map(function (x) { return inline(x, fenv); }); return r.join(r.every(function (x) { return /^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+$/.test(x); }) ? '' : ' '); };
            var base = t.children && t.children.length ? inline(t.children, fenv) : esc(t.meta.base);
            var top = t.meta.over ? rd(t.meta.over) : esc((t.meta.readings || []).join(''));
            out += base + (top ? '(' + top + ')' : '') + (t.meta.below && t.meta.below.length ? '(' + rd(t.meta.below) + ')' : '');
            break;
          }
          case 'fl_tag': out += '\\#' + esc(t.content); break;
          case 'fl_comment': break;
          case 'fl_math':
            if (lines.length) tight++;                        // 밑줄 · 형광펜 안
            out += formula(t.content, !!(t.meta && t.meta.display));
            if (lines.length) tight--;
            break;
          case 'fl_wikilink': {
            var tg = t.meta.target, al = t.meta.alias, goal = wanted[inNoteLink(t)];
            al = al && t.children && t.children.length ? inline(t.children, fenv) : esc(al || tg.replace(/^#/, '').replace(/#\^?/, ' › '));
            if (goal) { wrap('\\hyperref[' + goal + ']{'); out += al; wrap('}'); } else out += al;
            break;
          }
          case 'link_open': {
            var href = t.attrGet('href') || '';
            used.hyperref = true;
            // 밑줄 · 형광펜 안에서는 컴파일되지 않는다 – 굵게처럼 닫았다가 링크 안에서 다시 연다
            if (/^[a-z][a-z0-9+.-]*:/i.test(href)) wrap('\\href{' + href.replace(/[%#\\{}]/g, '\\$&') + '}{');
            else wrap('{');                                   // 보관함 안 노트 링크는 글자만
            break;
          }
          case 'link_close': wrap('}'); break;
          case 'image': {
            var alt = (t.children || []).map(function (x) { return x.content; }).join('');
            var at = t.attrGet('src') || '';
            out += image(/^[a-z][a-z0-9+.-]*:/i.test(at) ? at : plainUri(at), alt, t.attrGet('width'));
            break;
          }
          case 'fl_embed': {
            var target = t.meta.target;
            if (IMAGE_EXT.test(target.split('#')[0])) {
              // ![[그림.png|300|설명]] – 폭과 그림 아래 설명
              var iw = null, cap = [];
              String(t.meta.alias || '').split('|').forEach(function (p) { p = p.trim(); if (!p) return; if (iw == null && /^\d+(x\d+)?$/.test(p)) iw = p.split('x')[0]; else cap.push(p); });
              out += image(target, opts.captions === false ? '' : cap.join('|'), iw);
              break;
            }
            var sub = depth < 2 && opts.embed ? opts.embed(target) : null;
            if (sub) { depth++; gather(sub.tokens, sub.env); out += '\n' + blocks(sub.tokens, sub.env).trim() + '\n'; depth--; }
            else out += esc(target);
            break;
          }
          case 'footnote_ref': {
            var fn = noteOf(t.meta.id, fenv), body = '';
            if (fn && fn.label) { out += '\\textsuperscript{\\ref{' + fn.label + '}}'; break; }      // 다시 부른 각주는 같은 번호로
            if (fn && !fn.busy) { fn.busy = true; inNote++; body = blocks(fn.tokens, fenv).trim().replace(/\n{2,}/g, '\\par '); inNote--; fn.busy = false; }
            if (inNote) { out += body ? ' (' + body + ')' : ''; break; }                               // 각주 안의 각주는 LaTeX 에서 글이 사라진다 → 괄호로
            if (fn && fn.many) body = '\\label{' + (fn.label = 'fn:' + (++labels)) + '}' + body;
            // tabular 안의 \footnote 는 번호만 나오고 글이 사라지고, 콜아웃 상자 안에서는 번호를 따로 센다 → 글은 표 · 상자 바로 아래에서
            if ((cellCols && !longTable) || boxes) { lateNotes.push(body); wrap('\\footnotemark{}'); } else wrap((heading ? '\\protect' : '') + '\\footnote{' + body + '}');      // 밑줄 · 형광펜 안에서는 컴파일되지 않는다
            break;
          }
          case 'html_inline': {
            var tag = (/^<(\/?[a-z][a-z0-9]*)/i.exec(t.content) || [])[1], hx = tag && HTML[tag.replace('/', '').toLowerCase()];
            if (/^<br\s*\/?>$/i.test(t.content)) brk();
            else if (/^<input[^>]*checkbox/i.test(t.content)) { used.amssymb = true; out += (/checked/.test(t.content) ? '$\\boxtimes$' : '$\\square$') + ' '; }
            else if (/^<img\b/i.test(t.content)) out += htmlImage(t.content);
            else if (/^<(span|font)\b/i.test(t.content)) { var co = htmlColor(t.content); opened.push('span'); wrap(co ? '{\\color' + co : '{'); if (co) used.xcolor = true; }
            else if (/^<\/(span|font)>/i.test(t.content)) { if (opened.indexOf('span') >= 0) { opened.splice(opened.lastIndexOf('span'), 1); wrap('}'); } }
            else if (hx && tag[0] !== '/') { opened.push(hx); if (hx[1]) { line(hx[0]); used.ulem = true; if (/hlmark/.test(hx[0])) used.color = true; } else wrap(hx[0]); }
            else if (hx && opened.indexOf(hx) >= 0) { opened.splice(opened.lastIndexOf(hx), 1); if (hx[1]) { lines.pop(); out += '}'; } else wrap('}'); }
            break;
          }
          default:
            if (t.children) out += inline(t.children, fenv);
            else if (t.content) out += esc(t.content);
        }
      }
      // 닫지 않은 <b> 같은 태그
      opened.forEach(function () { out += '}'; });
      // 가운데에 놓은 그림 · 수식은 스스로 줄을 바꾼다 – 그 앞뒤의 \\ 는 오류(There's no line here to end)나 빈 줄이 된다
      return out.replace(/\\(hlmark\{[^{}]*\}|uline|sout)\{\}/g, '').replace(/\\\\\n(?=\\begin\{center\}|\n\\\[)/g, '\n').replace(/(\\end\{center\}|\\\]\n)\\\\\n/g, '$1\n').replace(/^(\s*\\\\\n)+/, '');
    }

    // 글에서 부를 파일 이름: LaTeX 가 여는 형식(png · jpg · pdf)으로 하고 기호는 뺀다. 이름이 같은 다른 그림은 번호를 붙인다
    function fileFor(src, fence) {
      if (src != null && opts.find && !/^(data|https?):/i.test(src)) src = opts.find(src) || src;         // 꽃.png 과 첨부/꽃.png 은 같은 그림
      var hit = files.filter(function (f) { return src != null ? f.src === src : f.fence === fence; })[0];
      if (hit) return hit.name;
      var inData = /^data:/i.test(src || ''), web = /^https?:/i.test(src || ''), base = src == null ? '그래프.png' : inData ? '그림.png' : (web ? plainUri(src.replace(/[?#].*$/, '')) : src).split('/').pop().replace(/[\\{}$&#%^~"]/g, '-');
      var m = /^(.*)\.(\w+)$/.exec(base) || [0, base, ''], ext = /^(png|jpe?g|pdf)$/i.test(m[2]) ? m[2] : 'png', name = m[1] + '.' + ext;
      for (var n = 2; images.indexOf(name) >= 0; n++) name = m[1] + '-' + n + '.' + ext;
      images.push(name);
      files.push(src == null ? { name: name, fence: fence } : { name: name, src: src });
      return name;
    }
    function picture(name, alt, width) {
      used.graphicx = true;
      // 크기를 적지 않은 그림은 제 크기로, 글 너비(표에서는 열 너비)를 넘지 않게
      var room = cellCols ? 0.9 / cellCols : 0.8;
      var w = width ? 'width=' + Math.min(cellCols ? room : 1, (+width) / 600).toFixed(2) : 'max width=' + room.toFixed(2);
      var g = '\\flimage[' + w + '\\linewidth, max height=0.8\\textheight]{' + name + '}';
      if (!alt) return g;
      if (cellCols) return '\\begin{tabular}{@{}c@{}}' + g + '\\\\ \\small ' + esc(alt) + '\\end{tabular}';
      return '\\begin{center}' + g + '\\\\\\small ' + esc(alt) + '\\end{center}';
    }
    function image(src, alt, width) {
      if (/^(https?|file):/i.test(src) && !(opts.web && opts.web(src))) { used.hyperref = true; return '\\url{' + src.replace(/[{}\\^]/g, encodeURIComponent) + '}'; }
      return picture(fileFor(/^(data|https?):/i.test(src) ? src : src.split('#')[0]), alt, width);
    }
    function htmlColor(tag) {
      var m = /(?:^|[\s;"'])color\s*[:=]\s*["']?\s*(?:#([0-9a-f]{6}|[0-9a-f]{3})\b|([a-z]+))/i.exec(tag);
      if (!m) return '';
      if (m[1]) return '[HTML]{' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase() + '}';
      return /^(red|blue|green|black|gray|orange|purple|brown|cyan|magenta|teal|violet|pink|yellow|white|lime|olive)$/i.test(m[2]) ? '{' + m[2].toLowerCase() + '}' : '';
    }
    // <img src="그림.png" width="300" alt="…">
    function htmlImage(tag) {
      var at = function (n) { var m = new RegExp('\\s' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[1] || m[2] || m[3] || '') : ''; };
      return at('src') ? image(/^[a-z][a-z0-9+.-]*:/i.test(at('src')) ? at('src') : plainUri(at('src')), at('alt'), parseFloat(at('width')) || null) : '';
    }
    // ![](주소) 는 퍼센트 인코딩되어 온다. 이름에 든 % 는 그대로 (50%.png 에서 내보내기가 멈췄다)
    function plainUri(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

    // 표의 칸 하나. <br> 로 줄을 바꾼 칸은 – 너비를 정한 열(p)이면 그대로, 아니면 글 너비만 한 상자에 담는다
    function cellOf(children, benv, k) {
      tight++; broken = false;
      var s = inline(children, benv).trim(), many = broken, spec = colSpec[k] || 'l';
      tight--; broken = false;
      if (!many) return s;
      s = '\\strut ' + s + '\\strut{}';
      if (spec[0] === '>') return s;
      used.varwidth = true;
      return '\\begin{varwidth}{\\linewidth}' + (spec === 'c' ? '\\centering' : spec === 'r' ? '\\raggedleft' : '\\raggedright') + s + '\\end{varwidth}';
    }
    function bold(s, head) { return head && s ? '\\bfseries ' + s : s; }      // 머리 행은 화면에서처럼 굵게
    // 칸의 너비: 줄을 바꾼 칸은 가장 긴 줄
    function cellWidth(list) {
      var most = 0, row = [];
      (list || []).forEach(function (t) { if (t.type === 'hardbreak' || (t.type === 'html_inline' && /^<br/i.test(t.content))) { most = Math.max(most, widthOf(row)); row = []; } else if (t.type !== 'html_inline') row.push(t); });
      return Math.max(most, widthOf(row));
    }

    // ```시간표 (js/syntax.js 의 readTimetable 이 읽은 것)
    function timetable(tt, benv) {
      var n = tt.days.length, row = function (a) { return a.join(' & ') + ' \\\\ \\hline\n'; };
      var len = function (s) { return widthOf([{ content: s }]); };
      var wide = [0].concat(tt.days.map(function (d, i) { return tt.rows.reduce(function (w, r) { return Math.max(w, r.cells ? cellWidth(r.kids[i]) : 0); }, len(d)); }));
      wide[0] = tt.rows.reduce(function (w, r) { return Math.max(w, r.cells ? len(r.label) : 0); }, 1);
      used.table = true; cellCols = n + 1; colSpec = columns(wide.map(function () { return 'c'; }), wide);
      var out = '\n\\begin{center}\n\\begin{tabular}{|' + colSpec.join('|') + '|}\n\\hline\n' + row([''].concat(tt.days.map(function (d) { return bold(esc(d), true); })));
      tt.rows.forEach(function (r) { out += r.cells ? row([esc(r.label)].concat(r.kids.map(function (c, k) { return cellOf(c, benv, k + 1); }))) : row(['', '\\multicolumn{' + n + '}{c|}{' + cellOf(r.kids, benv, -1) + '}']); });
      cellCols = 0;
      return out + '\\end{tabular}\n\\end{center}\n' + notesBelow();
    }
    // 표 · 콜아웃 안에서 번호만 적어 둔 각주의 글 (맨 바깥의 것이 끝난 뒤에)
    function notesBelow() {
      if (!lateNotes.length || cellCols || boxes) return '';
      var list = lateNotes; lateNotes = [];
      return (list.length > 1 ? '\\addtocounter{footnote}{-' + (list.length - 1) + '}' : '') + list.map(function (b, k) { return (k ? '\\stepcounter{footnote}' : '') + '\\footnotetext{' + b + '}'; }).join('\n') + '\n';
    }
    // 표의 열: 글이 짧으면 제 너비(l · c · r), 길면 글 너비를 나눠 갖고 칸 안에서 줄을 바꾼다
    var longTable = false;
    function columns(cols, wide) {
      var room = 82 - 2.5 * cols.length;                       // 11pt · A4 여백 25mm 의 한 줄에 드는 반각 글자 수
      if (wide.reduce(function (a, b) { return a + b; }, 0) <= room) return cols;
      used.array = true;
      // 짧은 열부터 제 너비를 주고 남은 자리를 긴 열끼리 나눈다 (긴 열은 글 길이의 제곱근에 비례)
      var left = room, rest = wide.map(function (w, k) { return k; }), part = [];
      for (var again = true; again && rest.length;) {
        again = false;
        rest = rest.filter(function (k) { if (wide[k] > left / rest.length) return true; part[k] = wide[k]; again = true; return false; });
        left = room - part.reduce(function (a, b) { return a + (b || 0); }, 0);
      }
      var sum = rest.reduce(function (a, k) { return a + Math.sqrt(wide[k]); }, 0);
      rest.forEach(function (k) { part[k] = left * Math.sqrt(wide[k]) / sum; });
      return cols.map(function (a, k) {
        return '>{' + (a === 'c' ? '\\centering' : a === 'r' ? '\\raggedleft' : '\\raggedright') + '\\arraybackslash}p{' + (part[k] / 82).toFixed(3) + '\\linewidth}';
      });
    }

    var level = 0, deepest = 0;
    function nest(n) { level += n; if (level > deepest) deepest = level; }
    // 블록 수준 – tokens 를 차례로 읽는다
    function blocks(tokens, benv) {
      var out = '', stack = [];
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        switch (t.type) {
          case 'fl_frontmatter': case 'footnote_block_open': break;
          case 'footnote_block_close': break;
          case 'footnote_open': {                       // 각주 내용은 \footnote{} 로 이미 넣었다 – 건너뛴다
            var d = 1; while (++i < tokens.length && d) { if (tokens[i].type === 'footnote_open') d++; else if (tokens[i].type === 'footnote_close') d--; }
            i--; break;
          }
          case 'heading_open': {
            tight++; heading = true;
            var lv = +t.tag.slice(1), txt = inline(tokens[i + 1].children, benv);
            tight--; heading = false;
            if (/^\s*(?:\d+(?:\.\d+)*[.)]|\d+(?:\.\d+)+|[IVX]+\.|[가나다라마바사아자차카타파하][.)]|제\s?\d+\s?[장절편])\s/.test(tokens[i + 1].content)) numbered = true;
            out += '\n\\' + SECTION[Math.min(lv - 1, 5)] + '{' + txt + '}' + (t.texLabel ? '\\label{' + t.texLabel + '}' : '') + '\n';
            i += 2; break;
          }
          case 'paragraph_open': {
            var p = inline(tokens[i + 1].children, benv);
            out += (t.hidden ? '' : '\n') + p + (t.hidden ? '\n' : '\n');
            i += 2; break;
          }
          case 'bullet_list_open': {
            var task = tokens[i + 1] && tokens[i + 1].attrGet && /task-list-item/.test(tokens[i + 1].attrGet('class') || '');
            out += '\n\\begin{itemize}' + (task ? '[label={}]' : '') + '\n'; if (task) used.enumitem = true; stack.push('itemize'); nest(1); break;
          }
          case 'ordered_list_open': {
            var st = +(t.attrGet('start') || 1);
            out += '\n\\begin{enumerate}' + (st !== 1 ? '[start=' + st + ']' : '') + '\n'; if (st !== 1) used.enumitem = true; stack.push('enumerate'); nest(1); break;
          }
          case 'bullet_list_close': case 'ordered_list_close': out += '\\end{' + stack.pop() + '}\n'; nest(-1); break;
          case 'list_item_open': out += '  \\item '; break;
          case 'list_item_close': out += '\n'; break;
          case 'blockquote_open': out += '\n\\begin{quote}\n'; nest(1); break;
          case 'blockquote_close': out += '\\end{quote}\n'; nest(-1); break;
          case 'fl_callout_open': {
            used.tcolorbox = true; used.color = true;
            var ty = (t.meta && t.meta.type) || 'note';
            var title = (t.meta && t.meta.title && t.meta.title.length ? inline(t.meta.title, benv) : '').trim() || esc(CALLOUT_KO[ty] || ty);
            boxes++;
            out += '\n\\begin{tcolorbox}[breakable, colback=' + (CALLOUT_COLOR[ty] || 'blue') + '!5, colframe=' + (CALLOUT_COLOR[ty] || 'blue') + '!60!black, title={' + (/\\(?:href|hyperref)/.test(title) ? '\\hypersetup{urlcolor=white, linkcolor=white}' : '') + title + '}]\n';
            break;
          }
          case 'fl_callout_close': boxes--; out += '\\end{tcolorbox}\n' + notesBelow(); break;
          case 'fl_math_block': out += formula(t.content, true); break;
          case 'fence': case 'code_block': {
            var lang = (t.info || '').trim().split(/\s+/)[0];
            if (/^(mermaid|graph|그래프)$/i.test(lang)) { out += '\n' + picture(fileFor(null, '```' + lang + '\n' + t.content.replace(/\n$/, '') + '\n```'), '', null).replace(/^/, '\\begin{center}') + '\\end{center}\n'; break; }
            if (t.meta && t.meta.timetable) { out += timetable(t.meta.timetable, benv); break; }
            codeSrc.push(t.content);
            if (inNote) { out += '\n{\\small ' + t.content.replace(/\n$/, '').split('\n').map(function (x) { return '\\texttt{' + escCode(x.replace(/\t/g, '    ')).replace(/ /g, '\\ ') + '}'; }).join('\\\\\n') + '}\n'; break; }
            used.verbatim = true;
            out += '\n\\begin{Verbatim}\n' + verb(t.content.replace(/\n$/, '')) + '\n\\end{Verbatim}\n';
            break;
          }
          case 'hr': out += '\n\\noindent\\rule{\\linewidth}{0.4pt}\n'; break;
          case 'table_open': {
            // 열 맞춤은 첫 줄의 style="text-align:…" 에서. 열마다 가장 긴 글을 재어, 다 더해 종이보다 넓으면 너비를 나눈다
            var cols = [], wide = [], rows = 0, c0 = 0;
            for (var j = i + 1; tokens[j].type !== 'table_close'; j++) {
              if (tokens[j].type === 'tr_open') { rows++; c0 = 0; }
              else if (tokens[j].type === 'th_open' || tokens[j].type === 'td_open') {
                if (rows === 1) { var al = /text-align:(\w+)/.exec(tokens[j].attrGet('style') || ''); cols.push(al ? al[1][0] : 'l'); wide.push(1); }
                if (tokens[j + 1].type === 'inline' && c0 < wide.length) wide[c0] = Math.max(wide[c0], cellWidth(tokens[j + 1].children));
                c0++;
              }
            }
            // 쪽보다 긴 표는 다음 쪽으로 이어지게 (콜아웃 상자 안에서는 longtable 을 쓸 수 없다)
            longTable = rows > 30 && !boxes && !inNote; cellCols = cols.length;
            colSpec = columns(cols, wide);
            var spec = '|' + colSpec.join('|') + '|';
            out += longTable ? '\n\\begin{longtable}{' + spec + '}\n\\hline\n' : '\n\\begin{center}\n\\begin{tabular}{' + spec + '}\n\\hline\n';
            used.table = true; if (longTable) used.longtable = true;
            break;
          }
          case 'tr_open': { var cells = []; i++; while (tokens[i].type !== 'tr_close') { if (tokens[i].type === 'inline') cells.push(bold(cellOf(tokens[i].children, benv, cells.length), tokens[i - 1].type === 'th_open')); i++; } out += cells.join(' & ') + ' \\\\ \\hline\n'; break; }
          case 'thead_close': if (longTable) out += '\\endhead\n'; break;
          case 'table_close': out += longTable ? '\\end{longtable}\n' : '\\end{tabular}\n\\end{center}\n'; 
            cellCols = 0; longTable = false; out += notesBelow(); break;
          case 'html_block': {
            (t.content.match(/<img\b[^>]*>/gi) || []).forEach(function (x) { out += '\n' + htmlImage(x) + '\n'; });
            var plain = t.content.replace(/<[^>]+>/g, '').trim();
            if (plain) out += '\n' + esc(plain) + '\n';
            break;
          }
          case 'inline': out += inline(t.children, benv); break;
          default: break;
        }
      }
      return out;
    }

    gather(tokens, env);
    // 글꼴에 없는 글자 – 그대로 두면 PDF 에서 소리 없이 빠진다. 쓴 것만 글자마다 어떻게 넣을지 정한다
    function glyphs(text) {
      var list = Array.from(new Set(text.match(/[^\x00-\x7f]/gu) || [])), inMath = mathSrc.join(' ') + ownOrder.map(function (k) { return own[k]; }).join(' '), inCode = codeSrc.join(' '), defs = [], need = {};
      list.forEach(function (c) {
        var hex = c.codePointAt(0).toString(16).toUpperCase(), def = null, cmd = CHARS[c], emoji = /\p{Emoji_Presentation}/u.test(c) || (/\p{Extended_Pictographic}/u.test(c) && text.indexOf(c + '\uFE0F') >= 0);
        if (/[\uFE0F\u200B-\u200D\u2060\uFEFF]|[\u{1F3FB}-\u{1F3FF}]/u.test(c)) def = '';
        else if (cmd != null) def = '\\ensuremath{' + cmd + '}';
        else if (emoji) { need.emoji = need.font = true; def = '\\flemoji{' + hex.toLowerCase() + '}'; }
        else if (!inFont(c) || (/[\u2500-\u259f]/.test(c) && inCode.indexOf(c) >= 0)) {
          need.font = true; def = '\\flchar{' + hex + '}';
          if (inCode.indexOf(c) >= 0) need.code = true;
          if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[\u{20000}-\u{3ffff}]/u.test(c)) need.cjk = true;
        }      // 상자 그리는 선은 코드에서 글자 폭이 같아야 줄이 맞는다
        else if (inMath.indexOf(c) >= 0 && !/[\u1100-\u11ff\uac00-\ud7a3]/.test(c)) { need.math = true; def = '\\flmath{' + (IN_MATH[c] || '\\text{\\char"' + hex + '}') + '}{' + hex + '}'; }
        if (def != null) defs.push('\\newunicodechar{' + c + '}{' + def + '}');
      });
      if (/\\flemoji\{/.test(text)) need.emoji = need.font = true;
      var out = [];
      if (defs.length) out.push('\\usepackage{newunicodechar}');
      if (need.math) out.push('\\DeclareRobustCommand{\\flmath}[2]{\\ifmmode#1\\else\\char"#2\\relax\\fi}   % 수식 안에서와 글에서 다르게');
      if (need.font) out.push('% 본문 글꼴에 없는 글자는 그 글자가 든 글꼴을 찾아서', '\\makeatletter', '\\def\\fl@fonts{}\\def\\fl@codefonts{}',
        '\\def\\fl@add#1#2#3{\\IfFontExistsTF{#2}{\\expandafter\\newfontfamily\\csname fl@#2\\endcsname{#2}[#3]\\expandafter\\g@addto@macro\\expandafter#1\\expandafter{\\csname fl@#2\\endcsname}}{}}',
        FONTS.filter(function (f) { return /Mono/.test(f) ? need.code : /^(Free|Deja)/.test(f) || need.cjk; }).map(function (f) { return '\\fl@add\\fl@' + (/Mono/.test(f) ? 'codefonts{' + f + '}{Scale=0.875}' : 'fonts{' + f + '}{}'); }).join('\n'),
        '\\newif\\iffl@done', '\\def\\fl@try#1#2{\\@tfor\\fl@f:=#1\\do{\\iffl@done\\else\\fl@f\\iffontchar\\font"#2 \\char"#2\\relax\\fl@donetrue\\fi\\fi}}',
        '\\DeclareRobustCommand{\\flchar}[1]{\\ifmmode\\expandafter\\text\\fi{\\XeTeXinterchartokenstate=0\\relax\\fl@donefalse\\edef\\fl@a{\\f@family}\\edef\\fl@b{\\ttdefault}%',
        '  \\ifx\\fl@a\\fl@b\\expandafter\\fl@try\\expandafter{\\fl@codefonts}{#1}\\fi\\expandafter\\fl@try\\expandafter{\\fl@fonts}{#1}\\iffl@done\\else$\\square$\\fi}}', '\\makeatother');
      if (need.emoji) out.push('\\IfFileExists{twemojis.sty}{\\usepackage{twemojis}}{}      % 그림 글자(이모지)', '\\DeclareRobustCommand{\\flemoji}[1]{\\ifcsname twemoji #1\\endcsname\\ifmmode\\expandafter\\text\\fi{\\texttwemoji{#1}}\\else\\ensuremath{\\square}\\fi}');
      if (need.font || need.math) out.push('\\pdfstringdefDisableCommands{' + (need.font ? '\\def\\flchar#1{}' : '') + (need.emoji ? '\\def\\flemoji#1{}' : '') + (need.math ? '\\def\\flmath#1#2{}' : '') + '}');
      return out.concat(defs);
    }
    var body = blocks(tokens, env).replace(/\n{3,}/g, '\n\n').trim();
    // 노트에서 정의한 명령 → 다른 노트에서 정의한 것 → 화면에는 있고 LaTeX 에는 없는 것: 쓴 것만 서문에
    var vault = opts.macros || {}, asked = {}, extra = [], custom = [];
    function call(text) {
      (text.match(/\\(?:[A-Za-z]+|[\u1100-\ud7a3])/g) || []).forEach(function (name) {
        if (asked[name]) return;
        asked[name] = true;
        if (own[name] != null) { packs(own[name]); call(own[name]); return; }
        if (Object.prototype.hasOwnProperty.call(vault, name)) { var line = own[name] == null && define(vault[name]); if (line) custom.push(line); packs(own[name] || ''); call(own[name] || ''); return; }
        var key = name.slice(1), def = defOf(key), n = def && (/#2/.test(def) ? 2 : /#1/.test(def) ? 1 : 0);
        if (def && /^x/.test(key)) { def = '\\mathrel{\\overset{#2}{\\underset{#1}{' + def + '}}}'; n = 2; }
        if (def) { extra.push('\\providecommand{' + name + '}' + (n ? '[' + n + ']' : '') + (/^x/.test(key) ? '[]' : '') + '{' + def + '}'); if (/textcolor/.test(def)) used.xcolor = true; call(def); }
        else if (unknown[name]) extra.push('\\providecommand{' + name + '}{\\text{\\textbackslash ' + key + '}}');      // 화면에서도 모르는 명령은 이름 그대로
      });
    }
    call(mathSrc.join('\n'));
    ownOrder.filter(function (name) { return asked[name]; }).forEach(function (name) { custom.push('\\DeclareRobustCommand' + own[name]); });
    var pre = [
      '% Fluorite 에서 내보냄 – XeLaTeX 로 컴파일하세요 (Overleaf: Menu → Compiler → XeLaTeX)',
      '\\documentclass[11pt,a4paper]{article}',
      '\\PassOptionsToPackage{no-math}{fontspec}   % 수식 글꼴은 LaTeX 기본 그대로 (\\mathrm{\\Omega} 같은 글자가 빠지지 않게)',
      '\\usepackage{kotex}',
      '\\usepackage{amsmath,amssymb}',
      '\\usepackage[margin=25mm]{geometry}'
    ];
    if (used.graphicx || used.reflect) pre.push('\\usepackage{graphicx}');
    if (used.graphicx) pre.push('\\usepackage[export]{adjustbox}');
    if (numbered) pre.push('\\setcounter{secnumdepth}{0}   % 제목에 번호를 적어 두어 LaTeX 번호는 끈다');
    if (used.table) pre.push('\\renewcommand{\\arraystretch}{1.25}');
    if (used.array) pre.push('\\usepackage{array}');
    if (used.varwidth) pre.push('\\usepackage{varwidth}');
    if (used.longtable) pre.push('\\usepackage{longtable}');
    if (used.verbatim) pre.push('\\usepackage{fvextra}', '\\fvset{breaklines, breakanywhere, fontsize=\\small, frame=leftline, framesep=3mm}');
    if (used.color || used.tcolorbox || used.xcolor) pre.push('\\usepackage{xcolor}');
    if (used.tcolorbox) pre.push('\\usepackage[breakable]{tcolorbox}');
    if (used.ulem) pre.push('\\usepackage[normalem]{ulem}');
    if (used.enumitem || deepest > 4) pre.push('\\usepackage{enumitem}');
    if (deepest > 4) pre.push('% LaTeX 는 목록을 네 겹까지만 받는다 – 더 깊이 들여 쓴 목록이 있어 늘린다', '\\setlistdepth{' + (deepest + 1) + '}', '\\renewlist{itemize}{itemize}{' + deepest + '}', '\\renewlist{enumerate}{enumerate}{' + deepest + '}',
      '\\setlist[itemize]{label=\\textbullet}', '\\setlist[enumerate]{label=\\arabic*.}', '\\setlist[enumerate,2]{label=(\\alph*)}', '\\setlist[enumerate,3]{label=\\roman*.}');
    if (used.mhchem) pre.push('\\usepackage[version=4]{mhchem}');
    ['mathtools', 'cancel', 'gensymb', 'bm', 'amscd', 'braket', 'mathrsfs', 'arydshln'].forEach(function (k) { if (used[k]) pre.push('\\usepackage{' + k + '}'); });
    if (used.stmaryrd) pre.push('\\usepackage[only,llbracket,rrbracket,mapsfrom,minuso]{stmaryrd}');
    if (used.xcolor && pre.indexOf('\\usepackage{xcolor}') < 0) pre.push('\\usepackage{xcolor}');
    pre.push('\\usepackage[colorlinks=true, urlcolor=blue, linkcolor=black]{hyperref}');
    if (used.ulem) pre.push('\\pdfstringdefDisableCommands{\\def\\uline#1{#1}\\def\\sout#1{#1}' + (used.color ? '\\def\\hlmark#1#2{#2}' : '') + '}');
    // 형광펜: 상자(colorbox)와 달리 줄이 바뀐다
    if (used.color) pre.push('\\DeclareRobustCommand{\\hlmark}[2]{\\bgroup\\markoverwith{\\textcolor{#1}{\\rule[-.45ex]{2pt}{2.3ex}}}\\ULon{#2}}');
    // 그림 파일이 빠져도 컴파일되게 – 그 자리에 파일 이름을 적는다
    if (used.graphicx) pre.push('\\DeclareRobustCommand{\\flimage}[2][]{\\IfFileExists{#2}{\\includegraphics[#1]{#2}}{\\fbox{\\small 그림 파일 없음: \\texttt{\\detokenize{#2}}}}}');
    pre = pre.concat(glyphs(body + custom.join('') + esc(opts.title || '')));
    // hyperref(\k · \d 같은 이름을 다시 정의한다)와 글자 정의(정의하기 전에 읽은 글자에는 듣지 않는다)보다 뒤에
    if (custom.length) pre.push('% 노트에서 정의한 수식 명령', custom.join('\n'));
    if (extra.length) pre.push('% Fluorite 의 수식에만 있는 명령', extra.join('\n'));
    var title = opts.title ? '\\title{' + esc(opts.title) + '}\n\\date{}\n' : '';
    var head = pre.join('\n') + '\n' + title + '\n\\begin{document}\n' + (opts.title ? '\\maketitle\n' : '') + '\n';
    var note = images.length ? '% 그림 파일 ' + images.length + '개가 이 .tex 와 같은 폴더에 있어야 합니다: ' + images.join(', ') + '\n' : '';
    return { tex: note + head + body + '\n\n\\end{document}\n', images: images, files: files };
  }

  // 화면(KaTeX)에서 그려 본 결과 → { error 틀린 수식인가, unknown 모르는 명령(붉은 글자)들 }
  function readCheck(html) {
    var unknown = [];
    String(html).replace(/mathcolor="#cc0000"[^>]*>\s*<mtext>(\\(?:[A-Za-z]+|[\u1100-\ud7a3]))<\/mtext>/g, function (m, name) { unknown.push(name); });
    return { error: /class="katex-error"/.test(html), unknown: unknown };
  }

  return { toLatex: toLatex, escape: esc, readCheck: readCheck };
});
