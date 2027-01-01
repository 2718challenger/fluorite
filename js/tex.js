/* ==========================================================================
 * Fluorite – LaTeX(.tex) 내보내기
 *
 *   FluoriteTex.toLatex(tokens, env, opts) → .tex 문서 글
 *     tokens/env: FluoriteSyntax 파서의 md.parse(src, env) 결과
 *     opts: { title, find(주소) → 보관함의 경로, embed(name) → { tokens, env } | null, captions: false 면 그림 설명을 넣지 않음, breaks: 줄바꿈 그대로 보이기,
 *             answer(수식) → = 로 끝난 수식의 답, pu(글) → \pu{} 를 풀어 쓴 수식 }
 *     결과: { tex, images: [글에서 부르는 그림 파일 이름], files: [{ name, src 보관함의 그림 | fence 그려서 넣을 다이어그램 · 그래프 }] }
 *
 *   XeLaTeX · kotex 기준 (Overleaf: Menu → Compiler → XeLaTeX).
 *   수식은 원문 LaTeX 를 그대로 옮기고, 마크다운 서식은 LaTeX 명령으로 바꾼다.
 *   그림은 \flimage{파일 이름}(서문에 정의 – 파일이 있으면 \includegraphics) 으로 남기고, 앱이 files 의 그림을 LaTeX 가 여는 형식으로 바꿔 .tex 와 함께 묶는다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteTex = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 글자 그대로 쓸 때 LaTeX 특수 문자를 바꾼다
  function escCode(s) {
    return String(s).replace(/[\\{}$&#%_^~]/g, function (c) {
      return { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_', '^': '\\^{}', '~': '\\textasciitilde{}' }[c];
    });
  }
  // 글: LaTeX 는 -- 를 –, `` 를 “, 곧은 " 를 늘 ” 로 바꾼다 → -- 와 `` 는 친 글자대로, 곧은 따옴표는 여는 것 · 닫는 것을 가려 둥글게
  function esc(s) {
    return escCode(s).replace(/`(?=`)/g, '`{}').replace(/-(?=-)/g, '-{}').replace(/<(?=<)/g, '<{}').replace(/>(?=>)/g, '>{}').replace(/,(?=,)/g, ',{}')
      .replace(/(^|[\s([{<「『“‘/·~=:,-])"(?=\S)/g, '$1``').replace(/"/g, "''").replace(/(^|[\s([{<「『“`/·~=:,-])'(?=[^\s'])/g, function (m0, a) { return a === '`' ? m0 : a + '`'; })
      .replace(/[“”]/g, function (c) { return c === '“' ? '``' : "''"; });
  }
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

  // 수식에 쓴 명령에 따라 필요한 패키지 · 정의 (빠지면 Overleaf 에서 컴파일 오류)
  var MATH_PKGS = [
    [/\\(ce|pu)(?![A-Za-z])/, 'mhchem'], [/\\[bx]?cancel(?![A-Za-z])/, 'cancel'], [/\\degree(?![A-Za-z])/, 'gensymb'], [/\\bm(?![A-Za-z])/, 'bm'],
    [/\\(color|textcolor|colorbox)(?![A-Za-z])/, 'xcolor'], [/\\begin\{CD\}/, 'amscd'], [/\\(si|SI|unit|qty|num|ang)\s*\{/, 'siunitx'], [/\\(dv|pdv)\s*\{/, 'physics'],
    [/\\(mathscr)(?![A-Za-z])/, 'mathrsfs'], [/\\sout(?![A-Za-z])/, 'ulem']
  ];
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
  CHARS['\uFE0F'] = '';                 // 그림 글자(이모지) 모양을 고르는 표시

  function toLatex(tokens, env, opts) {
    opts = opts || {};
    var used = { color: false, tcolorbox: false, graphicx: false, hyperref: false, ulem: false, mhchem: false, verbatim: false, enumitem: false, amssymb: false, ruby: false };
    var mathSrc = [];
    // 수식 원문 → LaTeX 에 적을 수식. 필요한 패키지를 적어 둔다
    function math(c) {
      var val = opts.answer ? opts.answer(c) : null;          // $2^{10}=$ 처럼 = 로 끝난 수식은 화면에서처럼 답을 붙인다
      c = c.trim() + (val != null ? ' ' + val : '');
      // \pu{} 는 KaTeX · MathJax 에만 있다 – 보통 수식으로 풀어 쓴다
      if (opts.pu) c = c.replace(/\\pu\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, function (m, x) { return opts.pu(x); });
      mathSrc.push(c); MATH_PKGS.forEach(function (x) { if (x[0].test(c)) used[x[1]] = true; });
      return c;
    }
    var images = [], files = [], cellCols = 0, cellNotes = [], boxes = 0, numbered = false;
    var depth = 0, fnBody = {};
    var footnotes = (env && env.footnotes && env.footnotes.list) || [];

    function inline(children, fenv) {
      var out = '';
      // 밑줄 · 취소선 · 형광펜(ulem)은 안쪽 묶음 { } 에서 줄을 바꾸지 못해, 긴 **굵은 글**이 종이 밖으로 나간다
      //   → 굵게 · 기울임을 만나면 닫았다가 그 안에서 다시 연다: \hlmark{c}{가 }\textbf{\hlmark{c}{나}}\hlmark{c}{ 다}
      var lines = [], opened = [];
      function wrap(cmd) { out += lines.map(function () { return '}'; }).join('') + cmd + lines.join(''); }
      function line(cmd) { lines.push(cmd); out += cmd; }
      var list = children || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        switch (t.type) {
          // 줄 처음의 [ · * 는 앞의 \\ 나 \item 의 선택 인수로 읽힌다
          case 'text': out += (/^\s*[\[*]/.test(t.content) && /(^|\\\\\n)$/.test(out) ? '{}' : '') + esc(t.content); break;
          case 'softbreak': out += opts.breaks ? '\\\\\n' : '\n'; break;
          case 'hardbreak': out += '\\\\\n'; break;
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
          case 'fl_sup_close': case 'fl_sub_close': case 'link_close': out += '}'; break;
          case 'code_inline': out += '\\texttt{' + escCode(t.content) + '}'; break;
          case 'fl_block_id': break;                          // ^블록ID 는 화면에도 보이지 않는다
          case 'fl_kbd': out += t.content.split('+').map(function (k) { return '\\fbox{\\texttt{' + escCode(k.trim()) + '}}'; }).join('+'); break;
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
            out += t.meta && t.meta.display ? '\n\\[\n' + math(t.content) + '\n\\]\n' : '$' + math(t.content) + '$';
            break;
          case 'fl_wikilink': {
            var tg = t.meta.target, al = t.meta.alias;
            out += al && t.children && t.children.length ? inline(t.children, fenv) : esc(al || tg.replace(/#\^?/, ' › '));
            break;
          }
          case 'link_open': {
            var href = t.attrGet('href') || '';
            used.hyperref = true;
            if (/^[a-z][a-z0-9+.-]*:/i.test(href)) out += '\\href{' + href.replace(/[%#\\{}]/g, '\\$&') + '}{';
            else out += '{';                                  // 보관함 안 노트 링크는 글자만
            break;
          }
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
            if (sub) { depth++; out += '\n' + blocks(sub.tokens, sub.env).trim() + '\n'; depth--; }
            else out += esc(target);
            break;
          }
          case 'footnote_ref': {
            var fn = footnotes[t.meta.id];
            var body = fnBody[t.meta.id] != null ? fnBody[t.meta.id] : fn && fn.tokens ? blocks(fn.tokens, fenv).trim() : fn && fn.content ? esc(fn.content) : '';
            body = body.replace(/\n{2,}/g, '\\par ');
            // tabular 안의 \footnote 는 번호만 나오고 글이 사라진다 → 글은 표 바로 아래에서
            if (cellCols && !longTable) { cellNotes.push(body); out += '\\footnotemark{}'; } else out += '\\footnote{' + body + '}';
            break;
          }
          case 'html_inline': {
            var tag = (/^<(\/?[a-z][a-z0-9]*)/i.exec(t.content) || [])[1], hx = tag && HTML[tag.replace('/', '').toLowerCase()];
            if (/^<br\s*\/?>$/i.test(t.content)) out += '\\\\\n';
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

    // ```시간표 (js/syntax.js 의 readTimetable 이 읽은 것)
    function timetable(tt, benv) {
      var n = tt.days.length, row = function (a) { return a.join(' & ') + ' \\\\ \\hline\n'; }, cell = function (c) { return inline(c, benv).trim(); };
      var len = function (s) { return widthOf([{ content: s }]); };
      var wide = [0].concat(tt.days.map(function (d, i) { return tt.rows.reduce(function (w, r) { return Math.max(w, r.cells ? widthOf(r.kids[i]) : 0); }, len(d)); }));
      wide[0] = tt.rows.reduce(function (w, r) { return Math.max(w, r.cells ? len(r.label) : 0); }, 1);
      used.table = true; cellCols = n + 1;
      var out = '\n\\begin{center}\n\\begin{tabular}{|' + columns(wide.map(function () { return 'c'; }), wide).join('|') + '|}\n\\hline\n' + row([''].concat(tt.days.map(esc)));
      tt.rows.forEach(function (r) { out += r.cells ? row([esc(r.label)].concat(r.kids.map(cell))) : row(['', '\\multicolumn{' + n + '}{c|}{' + cell(r.kids) + '}']); });
      cellCols = 0;
      return out + '\\end{tabular}\n\\end{center}\n';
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
            var lv = +t.tag.slice(1), txt = inline(tokens[i + 1].children, benv);
            if (/^\s*(?:\d+(?:\.\d+)*[.)]|\d+(?:\.\d+)+|[IVX]+\.|[가나다라마바사아자차카타파하][.)]|제\s?\d+\s?[장절편])\s/.test(tokens[i + 1].content)) numbered = true;
            out += '\n\\' + SECTION[Math.min(lv - 1, 5)] + '{' + txt + '}\n';
            i += 2; break;
          }
          case 'paragraph_open': {
            var p = inline(tokens[i + 1].children, benv);
            out += (t.hidden ? '' : '\n') + p + (t.hidden ? '\n' : '\n');
            i += 2; break;
          }
          case 'bullet_list_open': {
            var task = tokens[i + 1] && tokens[i + 1].attrGet && /task-list-item/.test(tokens[i + 1].attrGet('class') || '');
            out += '\n\\begin{itemize}' + (task ? '[label={}]' : '') + '\n'; if (task) used.enumitem = true; stack.push('itemize'); break;
          }
          case 'ordered_list_open': {
            var st = +(t.attrGet('start') || 1);
            out += '\n\\begin{enumerate}' + (st !== 1 ? '[start=' + st + ']' : '') + '\n'; if (st !== 1) used.enumitem = true; stack.push('enumerate'); break;
          }
          case 'bullet_list_close': case 'ordered_list_close': out += '\\end{' + stack.pop() + '}\n'; break;
          case 'list_item_open': out += '  \\item '; break;
          case 'list_item_close': out += '\n'; break;
          case 'blockquote_open': out += '\n\\begin{quote}\n'; break;
          case 'blockquote_close': out += '\\end{quote}\n'; break;
          case 'fl_callout_open': {
            used.tcolorbox = true; used.color = true;
            var ty = (t.meta && t.meta.type) || 'note';
            var title = (t.meta && t.meta.title && t.meta.title.length ? inline(t.meta.title, benv) : '').trim() || esc(CALLOUT_KO[ty] || ty);
            boxes++;
            out += '\n\\begin{tcolorbox}[breakable, colback=' + (CALLOUT_COLOR[ty] || 'blue') + '!5, colframe=' + (CALLOUT_COLOR[ty] || 'blue') + '!60!black, title={' + title + '}]\n';
            break;
          }
          case 'fl_callout_close': boxes--; out += '\\end{tcolorbox}\n'; break;
          case 'fl_math_block': {
            var c = math(t.content);
            // align · gather · equation 처럼 스스로 수식 모드인 환경은 그대로
            if (/^\\begin\{(align|gather|equation|multline|flalign|alignat)\*?\}/.test(c)) out += '\n' + c + '\n';
            else {
              // KaTeX 는 aligned · cases 안의 \tag 도 받지만 LaTeX 에서는 오류 – 수식 끝으로 옮긴다
              var tag = /\\begin\{/.test(c) && /\\tag\*?\s*\{(?:[^{}]|\{[^{}]*\})*\}/.exec(c);
              if (tag) c = c.replace(tag[0], '').trim() + ' ' + tag[0];
              out += '\n\\[\n' + c + '\n\\]\n';
            }
            break;
          }
          case 'fence': case 'code_block': {
            var lang = (t.info || '').trim().split(/\s+/)[0];
            if (/^(mermaid|graph|그래프)$/i.test(lang)) { out += '\n' + picture(fileFor(null, '```' + lang + '\n' + t.content.replace(/\n$/, '') + '\n```'), '', null).replace(/^/, '\\begin{center}') + '\\end{center}\n'; break; }
            if (t.meta && t.meta.timetable) { out += timetable(t.meta.timetable, benv); break; }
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
                if (tokens[j + 1].type === 'inline' && c0 < wide.length) wide[c0] = Math.max(wide[c0], widthOf(tokens[j + 1].children));
                c0++;
              }
            }
            // 쪽보다 긴 표는 다음 쪽으로 이어지게 (콜아웃 상자 안에서는 longtable 을 쓸 수 없다)
            longTable = rows > 30 && !boxes; cellCols = cols.length;
            var spec = '|' + columns(cols, wide).join('|') + '|';
            out += longTable ? '\n\\begin{longtable}{' + spec + '}\n\\hline\n' : '\n\\begin{center}\n\\begin{tabular}{' + spec + '}\n\\hline\n';
            used.table = true; if (longTable) used.longtable = true;
            break;
          }
          case 'tr_open': { var cells = []; i++; while (tokens[i].type !== 'tr_close') { if (tokens[i].type === 'inline') cells.push(inline(tokens[i].children, benv)); i++; } out += cells.join(' & ') + ' \\\\ \\hline\n'; break; }
          case 'thead_close': if (longTable) out += '\\endhead\n'; break;
          case 'table_close': out += longTable ? '\\end{longtable}\n' : '\\end{tabular}\n\\end{center}\n'; 
            if (cellNotes.length) out += (cellNotes.length > 1 ? '\\addtocounter{footnote}{-' + (cellNotes.length - 1) + '}' : '') + cellNotes.map(function (b, k) { return (k ? '\\stepcounter{footnote}' : '') + '\\footnotetext{' + b + '}'; }).join('\n') + '\n';
            cellCols = 0; cellNotes = []; longTable = false; break;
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

    // 각주 내용은 문서 끝(footnote_open … footnote_close)에 있다 – 먼저 모아 둔다
    for (var k = 0; k < tokens.length; k++) {
      if (tokens[k].type !== 'footnote_open') continue;
      var id = tokens[k].meta.id, from = k + 1;
      while (k < tokens.length && tokens[k].type !== 'footnote_close') k++;
      fnBody[id] = blocks(tokens.slice(from, k).filter(function (x) { return x.type !== 'footnote_anchor'; }), env).trim();
    }
    var body = blocks(tokens, env).replace(/\n{3,}/g, '\n\n').trim();
    var pre = [
      '% Fluorite 에서 내보냄 – XeLaTeX 로 컴파일하세요 (Overleaf: Menu → Compiler → XeLaTeX)',
      '\\documentclass[11pt,a4paper]{article}',
      '\\usepackage{kotex}',
      '\\usepackage{amsmath,amssymb}',
      '\\usepackage[margin=25mm]{geometry}'
    ];
    if (used.graphicx) pre.push('\\usepackage{graphicx}', '\\usepackage[export]{adjustbox}');
    if (numbered) pre.push('\\setcounter{secnumdepth}{0}   % 제목에 번호를 적어 두어 LaTeX 번호는 끈다');
    if (used.table) pre.push('\\renewcommand{\\arraystretch}{1.25}');
    if (used.array) pre.push('\\usepackage{array}');
    if (used.longtable) pre.push('\\usepackage{longtable}');
    if (used.verbatim) pre.push('\\usepackage{fvextra}', '\\fvset{breaklines, breakanywhere, fontsize=\\small, frame=leftline, framesep=3mm}');
    if (used.color || used.tcolorbox || used.xcolor) pre.push('\\usepackage{xcolor}');
    if (used.tcolorbox) pre.push('\\usepackage[breakable]{tcolorbox}');
    if (used.ulem) pre.push('\\usepackage[normalem]{ulem}');
    if (used.enumitem) pre.push('\\usepackage{enumitem}');
    if (used.mhchem) pre.push('\\usepackage[version=4]{mhchem}');
    ['cancel', 'gensymb', 'bm', 'amscd', 'siunitx', 'physics', 'mathrsfs'].forEach(function (k) { if (used[k]) pre.push('\\usepackage{' + k + '}'); });
    if (used.ulem && !pre.some(function (x) { return /ulem/.test(x); })) pre.push('\\usepackage[normalem]{ulem}');
    // 다른 노트에 정의한 명령(\newcommand)을 이 노트에서 쓰면 그 정의를 서문에 (이 노트 안에 정의가 있으면 그대로 둔다)
    if (opts && opts.macros) {
      var all = mathSrc.join('\n'), own = all;
      Object.keys(opts.macros).forEach(function (name) {
        var used2 = new RegExp(name.replace(/\\/g, '\\\\') + '(?![A-Za-z])').test(all);
        var defined = own.indexOf(opts.macros[name]) >= 0 || new RegExp('\\\\(?:re)?newcommand\\s*\\{?\\s*' + name.replace(/\\/g, '\\\\') + '(?![A-Za-z])|\\\\g?def\\s*' + name.replace(/\\/g, '\\\\') + '(?![A-Za-z])|\\\\DeclareMathOperator\\*?\\s*\\{?\\s*' + name.replace(/\\/g, '\\\\') + '(?![A-Za-z])').test(own);
        if (used2 && !defined) pre.push(opts.macros[name].replace(/^\\renewcommand/, '\\providecommand').replace(/^\\newcommand/, '\\providecommand'));
      });
    }
    pre.push('\\usepackage[colorlinks=true, urlcolor=blue, linkcolor=black]{hyperref}');
    // 형광펜: 상자(colorbox)와 달리 줄이 바뀐다
    if (used.color) pre.push('\\newcommand{\\hlmark}[2]{\\bgroup\\markoverwith{\\textcolor{#1}{\\rule[-.45ex]{2pt}{2.3ex}}}\\ULon{#2}}');
    // 그림 파일이 빠져도 컴파일되게 – 그 자리에 파일 이름을 적는다
    if (used.graphicx) pre.push('\\newcommand{\\flimage}[2][]{\\IfFileExists{#2}{\\includegraphics[#1]{#2}}{\\fbox{\\small 그림 파일 없음: \\texttt{\\detokenize{#2}}}}}');
    var odd = Object.keys(CHARS).filter(function (c) { return body.indexOf(c) >= 0; });
    if (odd.length) pre.push('\\usepackage{newunicodechar}', odd.map(function (c) { return '\\newunicodechar{' + c + '}{' + (CHARS[c] && '\\ensuremath{' + CHARS[c] + '}') + '}'; }).join('\n'));
    var title = opts.title ? '\\title{' + esc(opts.title) + '}\n\\date{}\n' : '';
    var head = pre.join('\n') + '\n' + title + '\n\\begin{document}\n' + (opts.title ? '\\maketitle\n' : '') + '\n';
    var note = images.length ? '% 그림 파일 ' + images.length + '개를 .tex 와 같은 폴더에 올리세요: ' + images.join(', ') + '\n' : '';
    return { tex: note + head + body + '\n\n\\end{document}\n', images: images, files: files };
  }

  return { toLatex: toLatex, escape: esc };
});
