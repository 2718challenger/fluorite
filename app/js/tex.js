/* ==========================================================================
 * Fluorite – LaTeX(.tex) 내보내기
 *
 *   FluoriteTex.toLatex(tokens, env, opts) → .tex 문서 글
 *     tokens/env: FluoriteSyntax 파서의 md.parse(src, env) 결과
 *     opts: { title, embed(name) → { tokens, env } | null, images: [이름 모음] }
 *
 *   XeLaTeX · kotex 기준 (Overleaf: Menu → Compiler → XeLaTeX).
 *   수식은 원문 LaTeX 를 그대로 옮기고, 마크다운 서식은 LaTeX 명령으로 바꾼다.
 *   그림은 \includegraphics{파일 이름} 으로 남기므로 Overleaf 에 그림 파일도 함께 올린다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteTex = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 글자 그대로 쓸 때 LaTeX 특수 문자를 바꾼다
  function esc(s) {
    return String(s).replace(/[\\{}$&#%_^~]/g, function (c) {
      return { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_', '^': '\\^{}', '~': '\\textasciitilde{}' }[c];
    }).replace(/[“”]/g, function (c) { return c === '“' ? '``' : "''"; });
  }
  // 코드 블록 안: verbatim 은 \end{verbatim} 만 피하면 된다
  function verb(s) { return String(s).replace(/\\end\s*\{verbatim\}/g, '\\end{verbatim }'); }
  var CALLOUT_KO = { note: '메모', abstract: '요약', info: '정보', todo: '할 일', tip: '팁', success: '성공', question: '질문', warning: '주의',
    failure: '실패', danger: '위험', bug: '버그', example: '예시', quote: '인용' };
  var CALLOUT_COLOR = { note: 'blue', abstract: 'teal', info: 'blue', todo: 'blue', tip: 'teal', success: 'green', question: 'orange', warning: 'orange',
    failure: 'red', danger: 'red', bug: 'red', example: 'violet', quote: 'gray' };
  var HL = { red: 'red!25', orange: 'orange!30', yellow: 'yellow!50', green: 'green!25', blue: 'cyan!25', purple: 'violet!25', pink: 'pink!50', gray: 'gray!25' };
  var SECTION = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'];
  var IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf)$/i;

  // 수식에 쓴 명령에 따라 필요한 패키지 · 정의 (빠지면 Overleaf 에서 컴파일 오류)
  var MATH_PKGS = [
    [/\\(ce|pu)(?![A-Za-z])/, 'mhchem'], [/\\[bx]?cancel(?![A-Za-z])/, 'cancel'], [/\\degree(?![A-Za-z])/, 'gensymb'], [/\\bm(?![A-Za-z])/, 'bm'],
    [/\\(color|textcolor|colorbox)(?![A-Za-z])/, 'xcolor'], [/\\begin\{CD\}/, 'amscd'], [/\\(si|SI|unit|qty|num|ang)\s*\{/, 'siunitx'], [/\\(dv|pdv)\s*\{/, 'physics'],
    [/\\(mathscr)(?![A-Za-z])/, 'mathrsfs'], [/\\sout(?![A-Za-z])/, 'ulem']
  ];
  function toLatex(tokens, env, opts) {
    opts = opts || {};
    var used = { color: false, tcolorbox: false, graphicx: false, hyperref: false, ulem: false, mhchem: false, verbatim: false, enumitem: false, amssymb: false, ruby: false };
    var mathSrc = [];
    function mathUse(c) { mathSrc.push(c); MATH_PKGS.forEach(function (x) { if (x[0].test(c)) used[x[1]] = true; }); }
    var images = [];
    var depth = 0, fnBody = {};
    var footnotes = (env && env.footnotes && env.footnotes.list) || [];

    function inline(children, fenv) {
      var out = '';
      var list = children || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        switch (t.type) {
          case 'text': out += esc(t.content); break;
          case 'softbreak': out += '\n'; break;
          case 'hardbreak': out += '\\\\\n'; break;
          case 'strong_open': out += '\\textbf{'; break;
          case 'em_open': out += '\\emph{'; break;
          case 's_open': out += '\\sout{'; used.ulem = true; break;
          case 'fl_underline_open': out += '\\uline{'; used.ulem = true; break;
          case 'fl_sup_open': out += '\\textsuperscript{'; break;
          case 'fl_sub_open': out += '\\textsubscript{'; break;
          case 'mark_open': {
            var cls = (t.attrGet && t.attrGet('class')) || '';
            var hc = /hl-(\w+)/.exec(cls);
            out += '\\hlmark{' + (hc && HL[hc[1]] ? HL[hc[1]] : HL.yellow) + '}{'; used.color = true; break;
          }
          case 'strong_close': case 'em_close': case 's_close': case 'fl_underline_close': case 'fl_sup_close': case 'fl_sub_close': case 'mark_close':
          case 'link_close': out += '}'; break;
          case 'code_inline': out += '\\texttt{' + esc(t.content) + '}'; break;
          case 'fl_kbd': out += t.content.split('+').map(function (k) { return '\\fbox{\\texttt{' + esc(k.trim()) + '}}'; }).join('+'); break;
          case 'fl_ruby': {
            var rd = function (list) { return (list || []).map(function (x) { return inline(x, fenv); }).join(' '); };
            var base = t.children && t.children.length ? inline(t.children, fenv) : esc(t.meta.base);
            var top = t.meta.over ? rd(t.meta.over) : esc((t.meta.readings || []).join(''));
            out += base + (top ? '(' + top + ')' : '') + (t.meta.below && t.meta.below.length ? '(' + rd(t.meta.below) + ')' : '');
            break;
          }
          case 'fl_tag': out += '\\#' + esc(t.content); break;
          case 'fl_comment': break;
          case 'fl_math':
            mathUse(t.content);
            out += t.meta && t.meta.display ? '\n\\[\n' + t.content.trim() + '\n\\]\n' : '$' + t.content.trim() + '$';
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
            out += image(t.attrGet('src') || '', alt, t.attrGet('width'));
            break;
          }
          case 'fl_embed': {
            var target = t.meta.target;
            if (IMAGE_EXT.test(target.split('#')[0])) {
              // ![[그림.png|300|설명]] – 폭과 그림 아래 설명
              var iw = null, cap = [];
              String(t.meta.alias || '').split('|').forEach(function (p) { p = p.trim(); if (!p) return; if (iw == null && /^\d+(x\d+)?$/.test(p)) iw = p.split('x')[0]; else cap.push(p); });
              out += image(target, cap.join('|'), iw);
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
            out += '\\footnote{' + body.replace(/\n{2,}/g, '\\par ') + '}';
            break;
          }
          case 'html_inline': {
            if (/^<br\s*\/?>$/i.test(t.content)) out += '\\\\\n';
            else if (/^<input[^>]*checkbox/i.test(t.content)) { used.amssymb = true; out += (/checked/.test(t.content) ? '$\\boxtimes$' : '$\\square$') + ' '; }
            break;
          }
          default:
            if (t.children) out += inline(t.children, fenv);
            else if (t.content) out += esc(t.content);
        }
      }
      return out;
    }

    function image(src, alt, width) {
      var name = decodeURIComponent(src.split('#')[0]).split('/').pop();
      if (/^https?:/i.test(src)) return '\\url{' + src + '}';
      used.graphicx = true;
      if (images.indexOf(name) < 0) images.push(name);
      var w = width ? 'width=' + Math.min(1, (+width) / 600).toFixed(2) + '\\linewidth' : 'width=0.8\\linewidth';
      var g = '\\includegraphics[' + w + ']{' + name + '}';
      return alt ? '\\begin{center}' + g + '\\\\\\small ' + esc(alt) + '\\end{center}' : g;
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
            var title = t.meta && t.meta.title && t.meta.title.length ? inline(t.meta.title, benv) : esc(CALLOUT_KO[ty] || ty);
            out += '\n\\begin{tcolorbox}[colback=' + (CALLOUT_COLOR[ty] || 'blue') + '!5, colframe=' + (CALLOUT_COLOR[ty] || 'blue') + '!60!black, title={' + title + '}]\n';
            break;
          }
          case 'fl_callout_close': out += '\\end{tcolorbox}\n'; break;
          case 'fl_math_block': {
            var c = t.content.trim();
            mathUse(c);
            // align · gather · equation 처럼 스스로 수식 모드인 환경은 그대로
            if (/^\\begin\{(align|gather|equation|multline|flalign|alignat)\*?\}/.test(c)) out += '\n' + c + '\n';
            else out += '\n\\[\n' + c + '\n\\]\n';
            break;
          }
          case 'fence': case 'code_block': {
            var lang = (t.info || '').trim().split(/\s+/)[0];
            if (/^(mermaid|graph|그래프)$/i.test(lang)) { out += '\n% ' + (lang === 'mermaid' ? 'Mermaid 다이어그램' : '함수 그래프') + '은(는) LaTeX 로 옮기지 않았습니다. 그림으로 저장해 넣으세요.\n'; break; }
            used.verbatim = true;
            out += '\n\\begin{verbatim}\n' + verb(t.content.replace(/\n$/, '')) + '\n\\end{verbatim}\n';
            break;
          }
          case 'hr': out += '\n\\noindent\\rule{\\linewidth}{0.4pt}\n'; break;
          case 'table_open': {
            // 열 맞춤은 첫 줄의 style="text-align:…" 에서
            var cols = [], j = i;
            while (j < tokens.length && tokens[j].type !== 'tr_close') { if (tokens[j].type === 'th_open' || tokens[j].type === 'td_open') { var al = /text-align:(\w+)/.exec(tokens[j].attrGet('style') || ''); cols.push(al ? al[1][0] : 'l'); } j++; }
            out += '\n\\begin{center}\n\\begin{tabular}{|' + cols.join('|') + '|}\n\\hline\n';
            break;
          }
          case 'tr_open': { var cells = []; i++; while (tokens[i].type !== 'tr_close') { if (tokens[i].type === 'inline') cells.push(inline(tokens[i].children, benv)); i++; } out += cells.join(' & ') + ' \\\\ \\hline\n'; break; }
          case 'table_close': out += '\\end{tabular}\n\\end{center}\n'; break;
          case 'html_block': {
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
    if (used.graphicx) pre.push('\\usepackage{graphicx}');
    if (used.color || used.tcolorbox || used.xcolor) pre.push('\\usepackage{xcolor}');
    if (used.tcolorbox) pre.push('\\usepackage{tcolorbox}');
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
    if (used.color) pre.push('\\newcommand{\\hlmark}[2]{\\colorbox{#1}{#2}}');
    var title = opts.title ? '\\title{' + esc(opts.title) + '}\n\\date{}\n' : '';
    var head = pre.join('\n') + '\n' + title + '\n\\begin{document}\n' + (opts.title ? '\\maketitle\n' : '') + '\n';
    var note = images.length ? '% 그림 파일 ' + images.length + '개를 .tex 와 같은 폴더에 올리세요: ' + images.join(', ') + '\n' : '';
    return { tex: note + head + body + '\n\n\\end{document}\n', images: images };
  }

  return { toLatex: toLatex, escape: esc };
});
