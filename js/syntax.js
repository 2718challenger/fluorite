/*
 * Fluorite 마크다운 문법 확장
 *
 * 기반: markdown-it 의 "commonmark" 프리셋 (CommonMark 0.31.2 완전 지원)
 * 그 위에 아래 문법을 얹는다. 확장을 모두 끄면 순수 CommonMark 와 똑같이 동작한다.
 *
 *   Obsidian 계열
 *     ==형광펜==          → <mark>
 *     ~~취소선~~          → <s>
 *     [[노트]] [[노트|별칭]] [[노트#제목]]  → 내부 링크
 *     - [ ] 할 일 / - [x] 끝난 일          → 체크박스
 *
 *   Fluorite 고유 문법
 *     ++밑줄++            → <u>   (서식 문서·과제에서 자주 쓰는 밑줄)
 *     {漢字|한자}          → <ruby> 한자·외국어 읽기 표기
 *     {漢字|한|자}         → 글자마다 읽기를 따로 붙임
 *     U+1F48E             → 💎  유니코드 코드 표기 (\U+1F48E 는 글자 그대로)
 *     \u{1F468 200D 1F469} → 여러 코드 포인트를 이어 붙인 글자 (이모지 조합 등)
 *
 * 브라우저에서는 window.FluoriteSyntax, Node 에서는 module.exports 로 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('markdown-it'), require('markdown-it-footnote'), require('./graph.js'), require('./cas.js'));
  } else {
    root.FluoriteSyntax = factory(root.markdownit, root.markdownitFootnote, root.FluoriteGraph, root.FluoriteCas);
  }
})(typeof self !== 'undefined' ? self : this, function (markdownit, footnote, graph, cas) {
  'use strict';

  /* ------------------------------------------------------------------
   * 형광펜 색  =={red}글자==  =={빨강}글자==  =={#ff8800}글자==
   * ------------------------------------------------------------------ */
  var HL_COLORS = {
    red: { rgb: '251, 70, 76', ko: '빨강' }, orange: { rgb: '233, 151, 63', ko: '주황' },
    yellow: { rgb: '255, 208, 0', ko: '노랑' }, green: { rgb: '68, 207, 110', ko: '초록' },
    cyan: { rgb: '83, 223, 221', ko: '청록' }, blue: { rgb: '2, 122, 255', ko: '파랑' },
    purple: { rgb: '168, 130, 255', ko: '보라' }, pink: { rgb: '250, 153, 205', ko: '분홍' },
    gray: { rgb: '158, 158, 158', ko: '회색' }
  };
  var HL_ALIAS = { grey: 'gray', violet: 'purple' };
  Object.keys(HL_COLORS).forEach(function (k) { HL_ALIAS[HL_COLORS[k].ko] = k; });
  // 이름(또는 #색)을 { name, rgb } 로. 모르는 이름이면 null
  function highlightColor(name) {
    var n = String(name).trim().toLowerCase();
    if (HL_COLORS[n]) return { name: n, rgb: HL_COLORS[n].rgb };
    if (HL_ALIAS[n]) return { name: HL_ALIAS[n], rgb: HL_COLORS[HL_ALIAS[n]].rgb };
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(n);
    if (m) {
      var hx = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
      return { name: 'custom', rgb: [0, 2, 4].map(function (i) { return parseInt(hx.slice(i, i + 2), 16); }).join(', ') };
    }
    return null;
  }
  var HL_PREFIX = /^\{([^{}\s]{1,20})\}/;

  /* ------------------------------------------------------------------
   * 1. 두 글자 짝 구분자 (==, ++)
   *    markdown-it 의 취소선(~~) 규칙과 같은 방식: 구분자 목록에 넣고
   *    balance_pairs 가 짝을 맞춘 뒤 태그로 바꾼다.
   * ------------------------------------------------------------------ */
  function pairDelimiter(md, opts) {
    var markerCode = opts.marker.charCodeAt(0);
    var ch = opts.marker;
    var name = opts.name;

    function tokenize(state, silent) {
      var start = state.pos;
      if (silent) return false;
      if (state.src.charCodeAt(start) !== markerCode) return false;

      var scanned = state.scanDelims(state.pos, true);
      var len = scanned.length;
      if (len < 2) return false;

      // 한국어 배려: CommonMark 의 강조 규칙(flanking)은 `==형광(螢光)==이고` 처럼
      // 문장부호 뒤에 조사가 바로 붙으면 닫히지 않는다. Fluorite 확장 기호(==, ++)는
      // "안쪽이 공백이 아니면 열고/닫는다"는 단순한 규칙을 쓴다.
      var before = start > 0 ? state.src.charCodeAt(start - 1) : 0x20;
      var after = start + len < state.posMax ? state.src.charCodeAt(start + len) : 0x20;
      var ws = state.md.utils.isWhiteSpace;
      var canOpen = !ws(after);
      var canClose = !ws(before) && start > 0;

      var token;
      if (len % 2) {
        token = state.push('text', '', 0);
        token.content = ch;
        len--;
      }
      for (var i = 0; i < len; i += 2) {
        token = state.push('text', '', 0);
        token.content = ch + ch;
        state.delimiters.push({
          marker: markerCode,
          length: 0,
          token: state.tokens.length - 1,
          end: -1,
          open: canOpen,
          close: canClose
        });
      }
      state.pos += scanned.length;
      return true;
    }

    function process(state, delimiters) {
      var loneMarkers = [];
      var token;
      for (var i = 0; i < delimiters.length; i++) {
        var startDelim = delimiters[i];
        if (startDelim.marker !== markerCode || startDelim.end === -1) continue;
        var endDelim = delimiters[startDelim.end];

        token = state.tokens[startDelim.token];
        token.type = name + '_open';
        token.tag = opts.tag;
        token.nesting = 1;
        token.markup = ch + ch;
        token.content = '';
        if (opts.className) token.attrSet('class', opts.className);
        // 형광펜 색: 여는 == 바로 뒤의 {색}
        if (opts.colors) {
          var nx = state.tokens[startDelim.token + 1];
          var cm = nx && nx.type === 'text' && HL_PREFIX.exec(nx.content);
          var col = cm && highlightColor(cm[1]);
          if (col) {
            nx.content = nx.content.slice(cm[0].length);
            token.attrSet('class', 'hl-' + col.name);
            if (col.name === 'custom') token.attrSet('style', '--hl-rgb: ' + col.rgb);
          }
        }

        token = state.tokens[endDelim.token];
        token.type = name + '_close';
        token.tag = opts.tag;
        token.nesting = -1;
        token.markup = ch + ch;
        token.content = '';

        var prev = state.tokens[endDelim.token - 1];
        if (prev.type === 'text' && prev.content === ch) {
          loneMarkers.push(endDelim.token - 1);
        }
      }
      // 홀수 개 구분자에서 남은 한 글자를 닫는 태그 뒤로 옮긴다.
      while (loneMarkers.length) {
        var a = loneMarkers.pop();
        var b = a + 1;
        while (b < state.tokens.length && state.tokens[b].type === name + '_close') b++;
        b--;
        if (a !== b) {
          token = state.tokens[b];
          state.tokens[b] = state.tokens[a];
          state.tokens[a] = token;
        }
      }
    }

    function postProcess(state) {
      var meta = state.tokens_meta;
      process(state, state.delimiters);
      for (var i = 0; i < meta.length; i++) {
        if (meta[i] && meta[i].delimiters) process(state, meta[i].delimiters);
      }
    }

    md.inline.ruler.before('emphasis', name, tokenize);
    md.inline.ruler2.before('emphasis', name, postProcess);
  }

  /* ------------------------------------------------------------------
   * 0. 한국어·중국어·일본어 글자 옆의 강조 기호
   *    CommonMark 는 `**"인용"**은` 처럼 닫는 ** 앞이 문장부호이고 뒤에 조사가 바로 붙으면
   *    닫지 않는다 (영어의 단어 안 * 를 막으려는 규칙). 한중일 글자가 바로 옆에 있으면
   *    공백·문장부호 옆처럼 다룬다 → `**$x$**의`, `**[[노트]]**를`, `~~==둘==~~는` 도 된다.
   *    _ 는 단어 안에서 여전히 열고 닫지 않는다 (snake_case 같은 글을 지키려고).
   *    한중일 글자가 없는 글에서는 CommonMark 와 똑같다.
   * ------------------------------------------------------------------ */
  var CJK_RE = /[ᄀ-ᇿ⺀-⿟぀-ヿ㄀-㆏㐀-䶿一-鿿ꥠ-꥿가-퟿豈-﫿＀-￯]/;
  function isCJK(code) { return code > 0x10FF && CJK_RE.test(String.fromCharCode(code)); }
  function cjkFlanking(md) {
    var Base = md.inline.State, u = md.utils;
    function State(src, m, env, out) { Base.call(this, src, m, env, out); }
    State.prototype = Object.create(Base.prototype);
    State.prototype.constructor = State;
    State.prototype.scanDelims = function (start, canSplitWord) {
      var max = this.posMax, marker = this.src.charCodeAt(start);
      var lastChar = start > 0 ? this.src.charCodeAt(start - 1) : 0x20;
      var pos = start;
      while (pos < max && this.src.charCodeAt(pos) === marker) pos++;
      var count = pos - start;
      var nextChar = pos < max ? this.src.charCodeAt(pos) : 0x20;
      var lastP = u.isMdAsciiPunct(lastChar) || u.isPunctChar(String.fromCharCode(lastChar));
      var nextP = u.isMdAsciiPunct(nextChar) || u.isPunctChar(String.fromCharCode(nextChar));
      var lastW = u.isWhiteSpace(lastChar), nextW = u.isWhiteSpace(nextChar);
      var lastC = isCJK(lastChar), nextC = isCJK(nextChar);
      var left = !nextW && (!nextP || lastW || lastP || lastC);
      var right = !lastW && (!lastP || nextW || nextP || nextC);
      return {
        can_open: left && (canSplitWord || !right || lastP),
        can_close: right && (canSplitWord || !left || nextP),
        length: count
      };
    };
    md.inline.State = State;
  }

  // 표 줄 안의 | 를 칸 나눔으로 읽지 않게 잠시 바꿔 두는 글자 (루비·위키링크·임베드 안의 |)
  var BAR = '';
  var MBAR = '\uE000';
  // 인라인 글을 따로 읽어 토큰으로 (루비 바탕·읽기, 위키링크 별칭 안의 서식)
  function inlineTokens(state, text) {
    var out = [];
    state.md.inline.parse(text, state.md, state.env, out);
    // 안쪽의 HTML 태그는 글자로 (짝이 맞지 않는 태그가 루비·링크 모양을 깨지 않게)
    out.forEach(function (t) { if (t.type === 'html_inline') t.type = 'text'; });
    return out;
  }
  // 링크 안에 다시 링크가 생기지 않게: 태그는 글자로, 링크 여닫이는 뺀다
  function noLinks(tokens) {
    return tokens.filter(function (t) { return t.type !== 'link_open' && t.type !== 'link_close'; }).map(function (t) {
      if (t.type === 'fl_tag') { t.type = 'text'; t.content = '#' + t.content; }
      return t;
    });
  }
  // 토큰들의 글자만 (목차·내보내기용)
  function plainText(tokens) {
    return (tokens || []).map(function (t) {
      if (t.type === 'fl_ruby') return plainText(t.children);
      if (t.type === 'fl_math') return t.content;
      if (t.children && t.children.length) return plainText(t.children);
      return t.type === 'text' || t.type === 'code_inline' ? t.content : '';
    }).join('');
  }

  /* ------------------------------------------------------------------
   * 2. 루비(읽기 표기)
   *    {바탕|위}            위에 읽기
   *    {바탕|위|위}         글자마다 위에 읽기
   *    {바탕||아래}         아래에 읽기 (|| 뒤는 아래)
   *    {바탕|위||아래}      위와 아래 함께   – 글자마다: {漢字|かん|じ||kan|ji}
   *    바탕과 읽기 안에도 서식을 쓸 수 있다: {**漢字**|かんじ}, {$x$|엑스}
   * ------------------------------------------------------------------ */
  // pos 의 { 부터 짝이 되는 } 까지 – 수식 $…$ · 코드 `…` 안의 | } 는 건너뛴다. 실패하면 null
  function scanRuby(src, pos, max) {
    var parts = [], last = pos + 1;
    for (var i = pos + 1; i < max; i++) {
      var c = src.charCodeAt(i);
      if (c === 0x5C) { i++; continue; }
      if (c === 0x7B && src.charCodeAt(i - 1) === 0x3D && src.charCodeAt(i - 2) === 0x3D) {    // =={red}빨강== 의 {색}
        var hc = HL_PREFIX.exec(src.slice(i, max));
        if (hc) { i += hc[0].length - 1; continue; }
      }
      if (c === 0x0A || c === 0x7B) return null;
      if (c === 0x60 || (c === 0x24 && src.charCodeAt(i + 1) !== 0x24)) {      // `코드` · $수식$
        var close = src.indexOf(src[i], i + 1);
        if (close < 0 || close >= max || src.slice(i, close).indexOf('\n') >= 0) return null;
        i = close; continue;
      }
      if (c === 0x7C || src[i] === BAR) { parts.push(src.slice(last, i)); last = i + 1; continue; }
      if (c === 0x7D) { parts.push(src.slice(last, i)); return { parts: parts, end: i }; }
    }
    return null;
  }
  // ['漢字', 'かん', 'じ', '', 'kan', 'ji'] → { base, over: [...], under: [...] }  (규칙에 맞지 않으면 null)
  function rubyParts(parts) {
    if (parts.length < 2) return null;
    var base = parts[0].trim(), rest = parts.slice(1).map(function (x) { return x.trim(); });
    var gap = rest.indexOf('');
    var over = gap < 0 ? rest : rest.slice(0, gap), under = gap < 0 ? [] : rest.slice(gap + 1);
    if (!base || (!over.length && !under.length) || over.concat(under).some(function (x) { return !x; })) return null;
    if (gap >= 0 && !under.length) return null;
    return { base: base, over: over, under: under };
  }
  function ruby(md) {
    md.inline.ruler.before('emphasis', 'ruby', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x7B /* { */ || src.charCodeAt(pos + 1) === 0x7B) return false;
      var sc = scanRuby(src, pos, state.posMax);
      var r = sc && rubyParts(sc.parts);
      if (!r) return false;
      if (!silent) {
        var token = state.push('fl_ruby', 'ruby', 0);
        token.children = inlineTokens(state, r.base);
        token.meta = {
          base: r.base, text: plainText(token.children), readings: r.over, under: r.under,
          over: r.over.map(function (x) { return inlineTokens(state, x); }),
          below: r.under.map(function (x) { return inlineTokens(state, x); })
        };
        token.markup = '{|}';
      }
      state.pos = sc.end + 1;
      return true;
    });

    md.renderer.rules.fl_ruby = function (tokens, idx, options, env, self) {
      var t = tokens[idx], m = t.meta;
      var html = function (list) { return self.renderInline(list, options, env); };
      var join = function (list) { return list.map(html).join(' '); };
      // 바탕이 서식 없는 글이면 글자마다 읽기를 붙일 수 있다
      var kids = t.children || [];
      var chars = kids.length === 1 && kids[0].type === 'text' ? Array.from(kids[0].content) : null;
      var perChar = function (list) { return chars && list.length > 1 && list.length === chars.length; };
      var rt = function (inner) { return '<rp>(</rp><rt>' + inner + '</rt><rp>)</rp>'; };
      var esc = md.utils.escapeHtml;
      function one(list, cls) {          // 한 쪽(위 또는 아래)만
        var out = '<ruby' + (cls ? ' class="' + cls + '"' : '') + '>';
        if (perChar(list)) chars.forEach(function (ch, i) { out += esc(ch) + rt(html(list[i])); });
        else out += html(kids) + rt(join(list));
        return out + '</ruby>';
      }
      if (!m.below || !m.below.length) return one(m.over);
      if (!m.over.length) return one(m.below, 'ruby-under');
      // 위·아래 함께: 위 루비를 바탕으로 아래 루비를 한 번 더 (HTML 표준의 양쪽 루비)
      var out = '<ruby class="ruby-under ruby-both">';
      if (perChar(m.over) && perChar(m.below)) {
        chars.forEach(function (ch, i) { out += '<ruby>' + esc(ch) + rt(html(m.over[i])) + '</ruby>' + rt(html(m.below[i])); });
      } else {
        out += one(m.over) + rt(join(m.below));
      }
      return out + '</ruby>';
    };
  }

  /* ------------------------------------------------------------------
   * 3. 위키링크 [[대상#제목|별칭]]
   * ------------------------------------------------------------------ */
  function wikilink(md) {
    md.inline.ruler.before('link', 'wikilink', function (state, silent) {
      var src = state.src;
      var pos = state.pos;
      if (src.charCodeAt(pos) !== 0x5B || src.charCodeAt(pos + 1) !== 0x5B) return false;

      var close = src.indexOf(']]', pos + 2);
      if (close < 0 || close >= state.posMax) return false;
      var inner = src.slice(pos + 2, close).split(BAR).join('|').replace(/\\\|/g, '|');   // 표 안의 [[노트\|별칭]]
      if (!inner.trim() || /[\[\]\n]/.test(inner)) return false;

      var bar = inner.indexOf('|');
      var target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
      var alias = bar < 0 ? '' : inner.slice(bar + 1).trim();
      if (!target) return false;

      // CommonMark 와 충돌하지 않도록 양보하는 경우:
      //  - 바로 앞이 '[' 또는 '!' (중첩 대괄호, 이미지)
      //  - [[이름]] 의 이름이 이미 참조 링크 정의로 존재할 때
      var prev = pos > 0 ? src.charCodeAt(pos - 1) : 0;
      if (prev === 0x5B || prev === 0x21) return false;
      var refs = state.env && state.env.references;
      if (refs && refs[md.utils.normalizeReference(inner)]) return false;

      if (!silent) {
        var token = state.push('fl_wikilink', 'a', 0);
        token.meta = { target: target, alias: alias };
        if (alias) token.children = noLinks(inlineTokens(state, alias));     // 별칭 안의 서식 [[노트|**굵게**]] (링크·태그는 글자로)
        token.markup = '[[]]';
      }
      state.pos = close + 2;
      return true;
    });

    md.renderer.rules.fl_wikilink = function (tokens, idx, options, env, self) {
      var esc = md.utils.escapeHtml;
      var m = tokens[idx].meta, kids = tokens[idx].children;
      var hash = m.target.indexOf('#');
      var note = hash < 0 ? m.target : m.target.slice(0, hash);
      var label = m.alias || (hash === 0 ? m.target.slice(1) : m.target.replace('#', ' › '));
      var exists = true;
      if (env && typeof env.resolve === 'function' && note) exists = !!env.resolve(note);
      return '<a class="internal-link' + (exists ? '' : ' is-unresolved') +
        '" data-href="' + esc(m.target) + '" href="#">' + (m.alias && kids && kids.length ? self.renderInline(kids, options, env) : esc(label)) + '</a>';
    };
  }

  /* ------------------------------------------------------------------
   * 4. 유니코드 코드 표기  U+AC00 / \u{1F48E} / \u{1F468 200D 1F469}
   *    인라인 파싱이 끝난 뒤 일반 텍스트 토큰에서만 바꾸므로
   *    `코드`, HTML, 링크 주소 안의 표기는 그대로 남는다.
   * ------------------------------------------------------------------ */
  function codePointsToString(list) {
    var out = '';
    for (var i = 0; i < list.length; i++) {
      var cp = parseInt(list[i], 16);
      if (!(cp >= 0 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF) || cp === 0) return null;
      out += String.fromCodePoint(cp);
    }
    return out;
  }
  var UNI_RE = /\\u\{([0-9A-Fa-f]{1,6}(?:[ ,]+[0-9A-Fa-f]{1,6})*)\}|(\\?)\bU\+([0-9A-Fa-f]{4,6})(?![0-9A-Za-z])/g;
  function replaceUnicode(text) {
    if (text.indexOf('U+') < 0 && text.indexOf('\\u{') < 0) return text;
    return text.replace(UNI_RE, function (m, braced, escaped, hex) {
      if (braced) {
        var s = codePointsToString(braced.split(/[ ,]+/));
        return s == null ? m : s;
      }
      if (escaped) return m.slice(1);          // \U+1F48E → U+1F48E
      var ch = codePointsToString([hex]);
      return ch == null ? m : ch;
    });
  }
  function unicode(md) {
    md.core.ruler.push('fl_unicode', function (state) {
      state.tokens.forEach(function (tok) {
        if (tok.type !== 'inline' || !tok.children) return;
        tok.children.forEach(function (c) {
          if (c.type === 'text') c.content = replaceUnicode(c.content);
          else if (c.type === 'image') {
            c.children && c.children.forEach(function (x) { if (x.type === 'text') x.content = replaceUnicode(x.content); });
            c.content = replaceUnicode(c.content);
          }
        });
      });
    });
  }

  // 안쪽 글(루비 · 링크 별칭 · 콜아웃 제목 · 그림 설명)의 \* · &amp; · U+코드도 글자로.
  // markdown-it(text_join)과 위의 규칙은 문단 바로 아래의 것만 바꾸므로, 그대로 두면 \* 가 "< />" 로 그려진다
  function nestedText(md, uni) {
    var join = function (list) {
      var out = [];
      list.forEach(function (t) {
        var p = out[out.length - 1];
        if (t.type === 'text_special') t.type = 'text';
        if (t.type === 'text' && p && p.type === 'text') p.content += t.content; else out.push(t);
      });
      out.forEach(function (t) { if (uni && t.type === 'text') t.content = replaceUnicode(t.content); else deep(t); });
      return out;
    };
    var deep = function (t) {
      if (t.type === 'inline') { (t.children || []).forEach(deep); return; }
      if (t.children && t.children.length) t.children = join(t.children);
      if (!t.meta) return;
      if (t.type === 'fl_callout_open') t.meta.title = join(t.meta.title);
      else if (t.type === 'fl_ruby') { t.meta.over = t.meta.over.map(join); t.meta.below = t.meta.below.map(join); }
    };
    md.core.ruler.push('fl_nested_text', function (state) { state.tokens.forEach(deep); });
  }

  /* ------------------------------------------------------------------
   * 5. 할 일 목록  - [ ] / - [x]
   * ------------------------------------------------------------------ */
  function tasklist(md) {
    md.core.ruler.after('inline', 'fl_tasklist', function (state) {
      var tokens = state.tokens;
      for (var i = 2; i < tokens.length; i++) {
        var tok = tokens[i];
        if (tok.type !== 'inline') continue;
        if (tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') continue;
        var first = tok.children && tok.children[0];
        if (!first || first.type !== 'text') continue;
        var m = /^\[([ xX])\](?=[ \t]|$)[ \t]?/.exec(first.content);
        if (!m) continue;

        var checked = m[1] !== ' ';
        var li = tokens[i - 2];
        var line = li.map ? li.map[0] : -1;
        first.content = first.content.slice(m[0].length);

        var box = new state.Token('html_inline', '', 0);
        box.content = '<input type="checkbox" class="task-list-item-checkbox"' +
          (checked ? ' checked' : '') + ' data-line="' + line + '">';
        tok.children.unshift(box);

        li.attrJoin('class', 'task-list-item' + (checked ? ' is-checked' : ''));
        // 목록 전체에도 표시
        for (var j = i - 3; j >= 0; j--) {
          if ((tokens[j].type === 'bullet_list_open' || tokens[j].type === 'ordered_list_open') &&
              tokens[j].level === li.level - 1) {
            if (!/contains-task-list/.test(tokens[j].attrGet('class') || '')) {
              tokens[j].attrJoin('class', 'contains-task-list');
            }
            break;
          }
        }
      }
    });
  }

  /* ------------------------------------------------------------------
   * 6. 원본 줄 번호(data-line) – 미리보기와 편집기 스크롤 동기화용
   * ------------------------------------------------------------------ */
  function sourceMap(md) {
    md.core.ruler.push('fl_source_map', function (state) {
      state.tokens.forEach(function (t) {
        if (t.map && t.nesting === 1 && t.level === 0) t.attrSet('data-line', String(t.map[0]));
        if (t.map && (t.type === 'fence' || t.type === 'code_block' || t.type === 'hr' || t.type === 'html_block' || t.type === 'fl_math_block') && t.level === 0) {
          t.attrSet('data-line', String(t.map[0]));
        }
      });
    });
    // code_block 은 attrs 를 직접 렌더하지 않으므로 감싼다. (HTML 블록은 감싸면 <details> 처럼 여러 블록에 걸친 태그가 깨진다)
    ['code_block'].forEach(function (name) {
      var orig = md.renderer.rules[name];
      md.renderer.rules[name] = function (tokens, idx, options, env, self) {
        var html = orig(tokens, idx, options, env, self);
        var line = tokens[idx].attrGet && tokens[idx].attrGet('data-line');
        if (line == null) return html;
        return '<div class="fl-block" data-line="' + line + '">' + html + '</div>';
      };
    });
  }


  /* ------------------------------------------------------------------
   * 7. 콜아웃  > [!note] 제목   (Obsidian)
   *    > [!tip]- 접힌 콜아웃 / > [!tip]+ 펼쳐진 접이식 콜아웃
   * ------------------------------------------------------------------ */
  var CALLOUTS = {
    note: { color: '2, 122, 255', icon: 'notebook', alias: ['메모', '노트', '참고'] },
    abstract: { color: '83, 223, 221', icon: 'layers', alias: ['summary', 'tldr', '요약', '정리'] },
    info: { color: '2, 122, 255', icon: 'speech-i', alias: ['정보', '알림'] },
    todo: { color: '2, 122, 255', icon: 'box-check', alias: ['할일', '할-일'] },
    tip: { color: '83, 223, 221', icon: 'bulb', alias: ['hint', 'important', '팁', '힌트', '중요', '핵심'] },
    success: { color: '68, 207, 110', icon: 'shield-check', alias: ['check', 'done', '성공', '완료', '정답'] },
    question: { color: '236, 117, 0', icon: 'hex-question', alias: ['help', 'faq', '질문', '물음', '문제'] },
    warning: { color: '236, 117, 0', icon: 'diamond-alert', alias: ['caution', 'attention', '주의', '경고'] },
    failure: { color: '233, 49, 71', icon: 'octagon-x', alias: ['fail', 'missing', '실패', '오답'] },
    danger: { color: '233, 49, 71', icon: 'skull', alias: ['error', '위험', '오류'] },
    bug: { color: '233, 49, 71', icon: 'beetle', alias: ['버그'] },
    example: { color: '120, 82, 238', icon: 'flask', alias: ['예시', '예제', '보기'] },
    quote: { color: '158, 158, 158', icon: 'quote-marks', alias: ['cite', '인용'] }
  };
  // 아이콘은 Fluorite 가 직접 그린 것 (24×24 선 아이콘)
  var CALLOUT_ICONS = {
    notebook: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 8h6M9 12h6M9 16h3.5"/>',
    layers: '<path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8 12 3.5Z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/><path d="m3.5 17 8.5 4.5 8.5-4.5"/>',
    'speech-i': '<path d="M5 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"/><path d="M12 8h.01M12 11v3"/>',
    'box-check': '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
    bulb: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/>',
    'shield-check': '<path d="M12 3 4.5 6v5.5c0 4.4 3 7.6 7.5 9.5 4.5-1.9 7.5-5.1 7.5-9.5V6L12 3Z"/><path d="m8.8 12 2.4 2.4 4-4.4"/>',
    'hex-question': '<path d="M12 2.8 20 7.4v9.2l-8 4.6-8-4.6V7.4l8-4.6Z"/><path d="M9.8 9.8a2.3 2.3 0 1 1 3.3 2.1c-.7.4-1.1.8-1.1 1.6M12 16.4h.01"/>',
    'diamond-alert': '<path d="M12 3 21 12l-9 9-9-9 9-9Z"/><path d="M12 8v5M12 16h.01"/>',
    'octagon-x': '<path d="M8.6 3h6.8L21 8.6v6.8L15.4 21H8.6L3 15.4V8.6L8.6 3Z"/><path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6"/>',
    skull: '<path d="M12 3c4.4 0 8 2.9 8 6.9 0 2.4-1.2 4.3-3 5.5V19H7v-3.6C5.2 14.2 4 12.3 4 9.9 4 5.9 7.6 3 12 3Z"/><path d="M9.3 10h.01M14.7 10h.01M10 19v2M14 19v2"/>',
    beetle: '<ellipse cx="12" cy="14" rx="5" ry="6.5"/><path d="M12 7.5V20.5M7.2 12H3M16.8 12H21M7.8 17.5 4.5 19.5M16.2 17.5l3.3 2M9.2 7.8 7.2 4.5M14.8 7.8l2-3.3"/>',
    flask: '<path d="M9 3h6M10 3v6.2L5 18.6A1.8 1.8 0 0 0 6.6 21h10.8a1.8 1.8 0 0 0 1.6-2.4L14 9.2V3"/><path d="M7.6 15h8.8"/>',
    'quote-marks': '<path d="M6.5 7.5h3.5v4.2c0 3-1.6 4.6-3.8 5.3M14 7.5h3.5v4.2c0 3-1.6 4.6-3.8 5.3"/>'
  };
  function calloutInfo(type) {
    var t = String(type).toLowerCase();
    if (CALLOUTS[t]) return { type: t, color: CALLOUTS[t].color, icon: CALLOUTS[t].icon };
    for (var k in CALLOUTS) {
      if (CALLOUTS[k].alias && CALLOUTS[k].alias.indexOf(t) >= 0) return { type: k, color: CALLOUTS[k].color, icon: CALLOUTS[k].icon };
    }
    return { type: 'note', color: CALLOUTS.note.color, icon: CALLOUTS.note.icon };
  }
  function calloutIconSvg(type) {
    return '<svg class="callout-icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + CALLOUT_ICONS[calloutInfo(type).icon] + '</svg>';
  }
  var CALLOUT_RE = /^\[!([\p{L}][\p{L}\p{N}_-]*)\]([+-]?)[ \t]*/u;   // [!중요] 처럼 한글 종류도

  function callouts(md) {
    md.core.ruler.after('inline', 'fl_callout', function (state) {
      var tokens = state.tokens;
      for (var i = 0; i < tokens.length; i++) {
        if (tokens[i].type !== 'blockquote_open') continue;
        var p = tokens[i + 1], inl = tokens[i + 2];
        if (!p || p.type !== 'paragraph_open' || !inl || inl.type !== 'inline') continue;
        var kids = inl.children || [];
        var m = CALLOUT_RE.exec(inl.content);
        if (!m || !kids[0] || kids[0].type !== 'text' || kids[0].content.indexOf(m[0].replace(/[ \t]+$/, '')) !== 0) continue;

        var depth = 0, close = -1;
        for (var j = i; j < tokens.length; j++) {
          if (tokens[j].type === 'blockquote_open') depth++;
          else if (tokens[j].type === 'blockquote_close' && --depth === 0) { close = j; break; }
        }
        if (close < 0) continue;

        kids[0].content = kids[0].content.slice(m[0].length).replace(/^[ \t]+/, '');
        var br = -1;
        for (var k = 0; k < kids.length; k++) if (kids[k].type === 'softbreak' || kids[k].type === 'hardbreak') { br = k; break; }
        var title = br < 0 ? kids : kids.slice(0, br);
        var body = br < 0 ? [] : kids.slice(br + 1);

        var open = tokens[i];
        open.type = 'fl_callout_open';
        open.meta = { type: m[1].toLowerCase(), fold: m[2], title: title };
        tokens[close].type = 'fl_callout_close';
        tokens[close].meta = open.meta;
        if (!body.length) tokens.splice(i + 1, 3);
        else inl.children = body;
      }
    });
    md.renderer.rules.fl_callout_open = function (tokens, idx, options, env, self) {
      var t = tokens[idx], m = t.meta, info = calloutInfo(m.type);
      var line = t.attrGet('data-line');
      var titleHtml = m.title.length && m.title.some(function (c) { return c.content || c.type !== 'text'; })
        ? self.renderInline(m.title, options, env)
        : md.utils.escapeHtml(m.type.charAt(0).toUpperCase() + m.type.slice(1));
      var tag = m.fold ? 'details' : 'div';
      return '<' + tag + ' class="callout' + (m.fold ? ' is-collapsible' : '') + '" data-callout="' + md.utils.escapeHtml(info.type) + '"' +
        ' style="--callout-color: ' + info.color + '"' + (m.fold === '+' ? ' open' : '') + (line != null ? ' data-line="' + line + '"' : '') + '>' +
        '<' + (m.fold ? 'summary' : 'div') + ' class="callout-title"><span class="callout-icon">' + calloutIconSvg(m.type) + '</span>' +
        '<span class="callout-title-inner">' + titleHtml + '</span></' + (m.fold ? 'summary' : 'div') + '>' +
        '<div class="callout-content">\n';
    };
    md.renderer.rules.fl_callout_close = function (tokens, idx) {
      return '</div></' + (tokens[idx].meta.fold ? 'details' : 'div') + '>\n';
    };
  }

  /* ------------------------------------------------------------------
   * 8. 주석 %%보이지 않는 글%%   (Obsidian) – 읽기 보기·내보내기에서 숨김
   * ------------------------------------------------------------------ */
  function comments(md) {
    md.inline.ruler.before('emphasis', 'fl_comment', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x25 || src.charCodeAt(pos + 1) !== 0x25) return false;
      var end = src.indexOf('%%', pos + 2);
      if (end < 0 || end >= state.posMax) return false;
      if (!silent) state.push('fl_comment', '', 0).content = src.slice(pos + 2, end);
      state.pos = end + 2;
      return true;
    });
    md.renderer.rules.fl_comment = function () { return ''; };

    // %% 로 시작하는 줄부터 %% 로 끝나는 줄까지 (빈 줄을 건너도 된다)
    md.block.ruler.before('paragraph', 'fl_comment_block', function (state, startLine, endLine, silent) {
      var pos = state.bMarks[startLine] + state.tShift[startLine];
      var max = state.eMarks[startLine];
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;
      if (state.src.slice(pos, pos + 2) !== '%%') return false;
      var first = state.src.slice(pos + 2, max);
      var line = startLine;
      if (first.indexOf('%%') < 0) {
        for (line = startLine + 1; line < endLine; line++) {
          if (state.sCount[line] < state.blkIndent) { line = endLine; break; }
          var text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
          if (text.indexOf('%%') >= 0) break;
        }
        if (line >= endLine) line = endLine - 1;
      } else if (!/%%[ \t]*$/.test(first)) {
        return false;              // 줄 중간에서 끝나면 문단 안의 인라인 주석으로 다룬다
      }
      if (silent) return true;
      var token = state.push('fl_comment', '', 0);
      token.map = [startLine, line + 1];
      token.block = true;
      state.line = line + 1;
      return true;
    });

    // 주석만 남은 문단은 지운다
    md.core.ruler.after('inline', 'fl_comment_clean', function (state) {
      var t = state.tokens;
      for (var i = t.length - 3; i >= 0; i--) {
        if (t[i].type !== 'paragraph_open' || t[i + 1].type !== 'inline' || t[i + 2].type !== 'paragraph_close') continue;
        var kids = t[i + 1].children || [];
        var onlyComment = kids.length && kids.some(function (c) { return c.type === 'fl_comment'; }) && kids.every(function (c) {
          return c.type === 'fl_comment' || c.type === 'softbreak' || (c.type === 'text' && !c.content.trim());
        });
        if (onlyComment) t.splice(i, 3);
      }
    });
  }

  /* ------------------------------------------------------------------
   * 9. 태그 #태그 · 블록 ID ^id   (Obsidian)
   * ------------------------------------------------------------------ */
  var TAG_RE = /^#([\p{L}\p{N}_\/-]+)/u;
  // 태그는 공백·줄 처음 뒤에서, 또는 그 뒤의 서식 기호·여는 괄호 뒤에서 (**#태그** ==#태그== (#태그) 「#태그」)
  //   a#b, h*#ref 처럼 글자에 붙은 # 는 태그가 아니다
  //   서식 기호 앞이 한중일 글자여도 된다 (앞**#태그**뒤). 서식 기호 없이 글자에 바로 붙은 가#나 는 태그가 아니다
  function tagStart(src, pos) {
    var i = pos - 1;
    while (i >= 0 && /[*_=+~^(（「『"'“‘]/.test(src[i])) i--;
    if (i < 0 || /\s/.test(src[i])) return true;
    return i < pos - 1 && isCJK(src.charCodeAt(i));
  }
  function tags(md) {
    md.inline.ruler.before('emphasis', 'fl_tag', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x23) return false;
      if (!tagStart(src, pos)) return false;
      var m = TAG_RE.exec(src.slice(pos, state.posMax));
      if (!m || /^\d+$/.test(m[1])) return false;
      if (!silent) { var t = state.push('fl_tag', 'a', 0); t.content = m[1]; }
      state.pos += m[0].length;
      return true;
    });
    md.renderer.rules.fl_tag = function (tokens, idx) {
      var tag = md.utils.escapeHtml(tokens[idx].content);
      return '<a href="#" class="tag" data-tag="' + tag + '">#' + tag + '</a>';
    };

    md.inline.ruler.before('emphasis', 'fl_block_id', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x5E || (pos > 0 && !/[ \t]/.test(src[pos - 1]))) return false;
      var m = /^\^([A-Za-z0-9-]+)[ \t]*(?=\n|$)/.exec(src.slice(pos, state.posMax));
      if (!m) return false;
      if (!silent) state.push('fl_block_id', '', 0).content = m[1];
      state.pos += m[0].length;
      return true;
    });
    md.renderer.rules.fl_block_id = function (tokens, idx) {
      var id = md.utils.escapeHtml(tokens[idx].content);
      return '<span class="block-id" id="^' + id + '" data-block-id="' + id + '"></span>';
    };
  }

  /* ------------------------------------------------------------------
   * 10. 위첨자 ^x^ · 아래첨자 ~x~ · 키 {{Ctrl+C}}   (Fluorite 고유)
   * ------------------------------------------------------------------ */
  // i 에서 시작하는 $수식$ · `코드` · [[링크]] 의 마지막 글자 위치 (아니면 i)
  function skipSpan(src, i, max) {
    var c = src.charCodeAt(i), close;
    if (c === 0x24 && src.charCodeAt(i + 1) !== 0x24 && !/\s/.test(src[i + 1] || ' ')) close = src.indexOf('$', i + 1);
    else if (c === 0x60) close = src.indexOf('`', i + 1);
    else if (c === 0x5B && src.charCodeAt(i + 1) === 0x5B) { close = src.indexOf(']]', i + 2); if (close >= 0) close++; }
    else return i;
    if (close < 0 || close >= max || src.slice(i, close).indexOf('\n') >= 0) return i;
    return close;
  }
  function scripts(md) {
    function make(name, code, tag) {
      return function (state, silent) {
        var src = state.src, pos = state.pos, max = state.posMax;
        if (src.charCodeAt(pos) !== code) return false;
        if (code === 0x7E && (src.charCodeAt(pos + 1) === 0x7E || (pos > 0 && src.charCodeAt(pos - 1) === 0x7E))) return false;
        if (pos + 2 >= max) return false;
        var end = -1;
        for (var i = pos + 1; i < max; i++) {
          var c = src.charCodeAt(i);
          if (c === 0x5C) { i++; continue; }
          if (c === code) { end = i; break; }
          var sk = skipSpan(src, i, max);                            // $수식$ · `코드` · [[링크]] 안의 기호·공백은 건너뛴다
          if (sk > i) { i = sk; continue; }
          if (c === 0x20 || c === 0x09 || c === 0x0A) return false;   // 공백이 있으면 첨자가 아니다
        }
        if (end < 0 || end === pos + 1) return false;
        if (code === 0x7E && src.charCodeAt(end + 1) === 0x7E) return false;
        if (!silent) {
          // 안쪽도 인라인 문법으로 읽는다 → ^**2**^, ~$x$~, ^[[노트]]^
          state.push(name + '_open', tag, 1).markup = src[pos];
          var oldMax = state.posMax;
          state.pos = pos + 1; state.posMax = end;
          state.md.inline.tokenize(state);
          state.posMax = oldMax;
          state.push(name + '_close', tag, -1).markup = src[pos];
        }
        state.pos = end + 1;
        return true;
      };
    }
    md.inline.ruler.after('emphasis', 'fl_sup', make('fl_sup', 0x5E, 'sup'));
    md.inline.ruler.after('strikethrough', 'fl_sub', make('fl_sub', 0x7E, 'sub'));

    md.inline.ruler.before('emphasis', 'fl_kbd', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x7B || src.charCodeAt(pos + 1) !== 0x7B) return false;
      var end = src.indexOf('}}', pos + 2);
      if (end < 0 || end >= state.posMax) return false;
      var inner = src.slice(pos + 2, end);
      if (!inner.trim() || /[\n{}]/.test(inner)) return false;
      if (!silent) state.push('fl_kbd', 'kbd', 0).content = inner.trim();
      state.pos = end + 2;
      return true;
    });
    md.renderer.rules.fl_kbd = function (tokens, idx) {
      return splitKeys(tokens[idx].content).map(function (k) {
        return '<kbd>' + md.utils.escapeHtml(k) + '</kbd>';
      }).join('+');
    };
  }
  // "Ctrl+Shift+P" → [Ctrl, Shift, P],  "Ctrl++" → [Ctrl, +]
  function splitKeys(text) {
    var parts = text.split('+'), keys = [];
    for (var i = 0; i < parts.length; i++) {
      var k = parts[i].trim();
      if (k) keys.push(k);
      else if (i + 1 < parts.length && !parts[i + 1].trim()) { keys.push('+'); i++; }
    }
    return keys.length ? keys : [text];
  }

  /* ------------------------------------------------------------------
   * 11. 임베드 ![[노트]] ![[그림.png]]   (Obsidian)
   * ------------------------------------------------------------------ */
  var IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
  // 그림 임베드의 | 뒤: 300 · 300x200 은 크기, 그 밖의 글은 그림 아래 설명 (![[그림.png|300|설명]])
  function imageAlias(alias) {
    var size = null, caption = '';
    String(alias || '').split('|').forEach(function (p) {
      p = p.trim();
      if (!p) return;
      if (!size && /^\d+(x\d+)?$/.test(p)) size = p.split('x');
      else caption = caption ? caption + '|' + p : p;
    });
    return { size: size, caption: caption };
  }
  function embeds(md) {
    // 그림만 있는 줄은 윗글 · 아랫글 옆에 붙지 않고 제 줄에 (편집 화면에서처럼). ![]() 로 쓴 그림은 imageLines 일 때만 – CommonMark 는 앞뒤 글과 한 줄로 잇는다
    md.core.ruler.after('inline', 'fl_image_line', function (state) {
      var pic = function (c) { return c.type === 'fl_embed' ? IMAGE_EXT.test(c.meta.target) : c.type === 'image' && !!state.md.options.imageLines; };
      state.tokens.forEach(function (t) {
        var kids = t.type === 'inline' && t.children || [], from = 0;
        for (var i = 0; i <= kids.length; i++) {
          if (i < kids.length && kids[i].type !== 'softbreak' && kids[i].type !== 'hardbreak') continue;
          var line = kids.slice(from, i);
          if (line.some(pic) && line.every(function (c) { return pic(c) || /^link_(open|close)$/.test(c.type) || (c.type === 'text' && !c.content.trim()); })) {
            if (from) kids[from - 1].type = 'hardbreak';
            if (i < kids.length) kids[i].type = 'hardbreak';
          }
          from = i + 1;
        }
      });
    });
    md.inline.ruler.before('image', 'fl_embed', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x21 || src.charCodeAt(pos + 1) !== 0x5B || src.charCodeAt(pos + 2) !== 0x5B) return false;
      var close = src.indexOf(']]', pos + 3);
      if (close < 0 || close >= state.posMax) return false;
      var inner = src.slice(pos + 3, close).split(BAR).join('|').replace(/\\\|/g, '|');
      if (!inner.trim() || /[\[\]\n]/.test(inner)) return false;
      var refs = state.env && state.env.references;
      if (refs && refs[md.utils.normalizeReference('[' + inner + ']')]) return false;
      var bar = inner.indexOf('|');
      if (!silent) {
        var t = state.push('fl_embed', '', 0);
        t.meta = { target: (bar < 0 ? inner : inner.slice(0, bar)).trim(), alias: bar < 0 ? '' : inner.slice(bar + 1).trim() };
      }
      state.pos = close + 2;
      return true;
    });
    md.renderer.rules.fl_embed = function (tokens, idx, options, env) {
      var m = tokens[idx].meta, esc = md.utils.escapeHtml;
      if (env && typeof env.embed === 'function') {
        var html = env.embed(m.target, m.alias);
        if (html != null) return html;
      }
      if (IMAGE_EXT.test(m.target)) {
        var im = imageAlias(m.alias), size = im.size;
        var tag = '<img src="' + esc(encodeURI(m.target)) + '" alt="' + esc(im.caption || m.target) + '"' +
          (size ? ' width="' + size[0] + '"' + (size[1] ? ' height="' + size[1] + '"' : '') : '') + '>';
        return im.caption ? '<span class="fl-figure">' + tag + '<span class="fl-figcaption">' + esc(im.caption) + '</span></span>' : tag;
      }
      if (/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(m.target)) return '<audio controls src="' + esc(encodeURI(m.target)) + '"></audio>';
      if (/\.(mp4|webm|mov|ogv|m4v)$/i.test(m.target)) return '<video controls src="' + esc(encodeURI(m.target)) + '"></video>';
      return '<span class="embed is-unresolved" data-href="' + esc(m.target) + '">' + esc(m.target) + '</span>';
    };
  }

  /* ------------------------------------------------------------------
   * 12. 수식 $x^2$ · $$ … $$   (Obsidian, KaTeX)
   * ------------------------------------------------------------------ */
  /** TeX → HTML (KaTeX). 앱·편집기·안내서가 함께 쓴다. KaTeX 가 없거나 실패하면 원문을 코드로 */
  // KaTeX 에 없지만 보고서에 자주 쓰는 명령 (siunitx · physics 패키지) – 노트에서 \newcommand 로 다르게 정의하면 그것을 쓴다
  var DEFAULT_MACROS = {
    '\\si': '\\mathrm{#1}', '\\unit': '\\mathrm{#1}', '\\SI': '#1\\,\\mathrm{#2}', '\\qty': '#1\\,\\mathrm{#2}', '\\num': '#1', '\\ang': '#1^{\\circ}',
    '\\dv': '\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}', '\\pdv': '\\frac{\\partial #1}{\\partial #2}'
  };
  var TEX_MACROS = Object.assign({}, DEFAULT_MACROS);
  var VAULT_DEFS = {};
  var HAS_OPT_DEF = false;    // 보관함에 [기본값] 이 있는 \newcommand 가 있는가        // 보관함의 노트들에 있는 정의 { '\\이름': '\\newcommand{…}{…}' } (내보내기에 쓴다)

  // \newcommand · \renewcommand · \providecommand · \def · \DeclareMathOperator 문장을 원문 그대로 [{ name, src }]
  function texDefs(text) {
    var out = [], re = /\\(newcommand|renewcommand|providecommand|DeclareMathOperator\*?|gdef|def)(?![A-Za-z])/g, m;
    text = String(text);
    while ((m = re.exec(text))) {
      var i = re.lastIndex, n = text.length, name = null, mm;
      while (i < n && /\s/.test(text[i])) i++;
      if (m[1] === 'def' || m[1] === 'gdef') {
        mm = /^\\([A-Za-z]+)/.exec(text.slice(i));
        if (!mm) continue;
        name = mm[1]; i += mm[0].length;
        while (i < n && text[i] !== '{' && text[i] !== '\n') i++;          // #1#2 …
      } else {
        mm = /^(?:\{\s*\\([A-Za-z]+)\s*\}|\\([A-Za-z]+))/.exec(text.slice(i));
        if (!mm) continue;
        name = mm[1] || mm[2]; i += mm[0].length;
        for (var opt = 0; opt < 2; opt++) {                                    // [인수 개수] [기본값]
          while (i < n && /\s/.test(text[i])) i++;
          if (text[i] !== '[') break;
          var cl = text.indexOf(']', i);
          if (cl < 0) break;
          i = cl + 1;
        }
        while (i < n && /\s/.test(text[i])) i++;
      }
      if (text[i] !== '{') continue;
      var depth = 0, end = -1;
      for (var j = i; j < n; j++) {
        var c = text[j];
        if (c === '\\') { j++; continue; }
        if (c === '{') depth++;
        else if (c === '}' && --depth === 0) { end = j + 1; break; }
      }
      if (end < 0) continue;
      out.push({ name: '\\' + name, src: text.slice(m.index, end) });
      re.lastIndex = end;
    }
    return out;
  }
  // KaTeX 는 \DeclareMathOperator 를 모른다 → \operatorname 으로
  function katexDef(src) {
    return src.replace(/^\\DeclareMathOperator(\*?)\s*(\{\s*\\[A-Za-z]+\s*\}|\\[A-Za-z]+)\s*\{([\s\S]*)\}$/, function (_, star, nm, body) {
      return '\\newcommand' + (/^\{/.test(nm) ? nm : '{' + nm + '}') + '{\\operatorname' + star + '{' + body + '}}';
    });
  }
  /**
   * 보관함의 모든 노트에서 정의를 모은다 – 어느 노트를 먼저 보든 같은 결과가 나오게 (전에는 정의가 있는 노트를 한 번 봐야 다른 노트에서도 그려졌다)
   *   같은 이름을 여러 노트가 정의하면 나중 것, 지금 노트 안의 정의는 그 수식을 그릴 때 다시 정의된다
   */
  function setVaultMacros(texts, katex) {
    var k = katex || (typeof window !== 'undefined' && window.katex);
    Object.keys(TEX_MACROS).forEach(function (key) { delete TEX_MACROS[key]; });
    Object.assign(TEX_MACROS, DEFAULT_MACROS);
    VAULT_DEFS = {};
    (texts || []).forEach(function (t) {
      if (!/\\(newcommand|renewcommand|providecommand|DeclareMathOperator|gdef|def)(?![A-Za-z])/.test(t)) return;
      // 코드 블록 · `코드` 안의 예시는 빼고
      var plain = String(t).replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, '').replace(/(`+)[^`\n]*?\1/g, '');
      texDefs(plain).forEach(function (d) { VAULT_DEFS[d.name] = d.src; });
    });
    if (!k) return;
    HAS_OPT_DEF = false;
    Object.keys(VAULT_DEFS).forEach(function (name) {
      var pd = parseDef(VAULT_DEFS[name]);
      if (pd && pd.opt != null) { HAS_OPT_DEF = true; return; }
      var src = katexDef(VAULT_DEFS[name]);
      var opt = { throwOnError: false, strict: 'ignore', macros: TEX_MACROS, globalGroup: true };
      try {
        var html = k.renderToString(src, opt);
        if (html.indexOf('attempting to redefine') >= 0) k.renderToString(src.replace(/\\newcommand/g, '\\renewcommand'), opt);
      } catch (e) { /* 잘못 쓴 정의는 건너뛴다 */ }
    });
  }
  function vaultMacroDefs() { return VAULT_DEFS; }

  /**
   * 매크로를 원문에서 펼친다 – KaTeX 를 거치지 않는 변환(한글 수식)에 쓴다
   *   기본 매크로(\\si · \\dv …) · 보관함의 정의 · 그 수식 안의 \\newcommand (나중 것이 앞선다)
   */
  function parseDef(src) {
    src = katexDef(src);
    var m = /^\\(?:re|provide)?newcommand\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*(?:\[(\d)\])?\s*(?:\[([^\]]*)\])?\s*\{([\s\S]*)\}$/.exec(src);
    if (m) return { name: m[1] || m[2], n: +(m[3] || 0), opt: m[4], body: m[5] };
    m = /^\\g?def\s*(\\[A-Za-z]+)((?:#\d)*)\s*\{([\s\S]*)\}$/.exec(src);
    if (m) return { name: m[1], n: m[2].length / 2, body: m[3] };
    return null;
  }
  //  optOnly: [기본값] 이 있는 정의만 (KaTeX 의 \newcommand 는 선택 인수를 모른다 – 그것만 미리 펼친다)
  function expandTexMacros(tex, optOnly) {
    tex = String(tex);
    var defs = {};
    if (!optOnly) Object.keys(DEFAULT_MACROS).forEach(function (k) { var b = DEFAULT_MACROS[k], n = 0; b.replace(/#(\d)/g, function (_, d) { n = Math.max(n, +d); }); defs[k] = { n: n, body: b }; });
    Object.keys(VAULT_DEFS).forEach(function (k) { var d = parseDef(VAULT_DEFS[k]); if (d && (!optOnly || d.opt != null)) defs[d.name] = d; });
    texDefs(tex).forEach(function (x) { var d = parseDef(x.src); if (d && (!optOnly || d.opt != null)) { defs[d.name] = d; tex = tex.replace(x.src, ''); } else if (!optOnly) tex = tex.replace(x.src, ''); });
    var names = Object.keys(defs).sort(function (a, b) { return b.length - a.length; });
    if (!names.length) return tex;
    var re = new RegExp('(' + names.map(function (n) { return n.replace(/\\/g, '\\\\'); }).join('|') + ')(?![A-Za-z])', 'g');
    // 인수 하나: {묶음} 또는 글자 하나 / \\명령 하나
    function argAt(str, i) {
      while (i < str.length && /\s/.test(str[i])) i++;
      if (str[i] === '{') {
        var d = 0;
        for (var j = i; j < str.length; j++) { var c = str[j]; if (c === '\\') { j++; continue; } if (c === '{') d++; else if (c === '}' && --d === 0) return { v: str.slice(i + 1, j), end: j + 1 }; }
        return null;
      }
      var mm = /^\\[A-Za-z]+|^\\.|^./.exec(str.slice(i));
      return mm ? { v: mm[0], end: i + mm[0].length } : null;
    }
    for (var round = 0; round < 8; round++) {
      var changed = false, out = '', last = 0, m;
      re.lastIndex = 0;
      while ((m = re.exec(tex))) {
        var d = defs[m[1]], i = m.index + m[1].length, args = [], ok = true;
        if (d.opt != null) {                          // [기본값] 이 있는 첫 인수
          var k = i; while (k < tex.length && /\s/.test(tex[k])) k++;
          if (tex[k] === '[') { var cl = tex.indexOf(']', k); if (cl < 0) { ok = false; } else { args.push(tex.slice(k + 1, cl)); i = cl + 1; } }
          else args.push(d.opt);
        }
        while (ok && args.length < d.n) { var a = argAt(tex, i); if (!a) { ok = false; break; } args.push(a.v); i = a.end; }
        if (!ok) continue;
        var body = d.body.replace(/#(\d)/g, function (_, n) { return args[+n - 1] != null ? args[+n - 1] : ''; });
        out += tex.slice(last, m.index) + '{' + body + '}';
        last = i; changed = true; re.lastIndex = i;
      }
      if (!changed) break;
      tex = out + tex.slice(last);
    }
    return tex;
  }
  var CALC = true;            // $2^{10}=$ 처럼 = 로 끝난 수식에 값을 붙여 보인다 (설정에서 끔)
  function setCalc(on) { CALC = !!on; }
  // 노트 안의 정의($a = 3$, $f(x) = …$)는 처음 쓸 때 한 번만 모은다
  function calcScope(src) {
    var built = null;
    return { get: function () { if (!built && cas) built = cas.buildScope(src); return built; } };
  }
  // = (또는 \approx) 로 끝난 수식이면 답을 TeX 로 (계산할 수 없으면 null)
  //   수 계산은 graph.texValue, 변수 · 함수 · 미분 · 적분 · 인수분해 · 방정식은 cas.answer
  function calcSuffix(tex, scope) {
    var m = /(=|\\approx)\s*$/.exec(tex);
    if (!m) return null;
    var body = tex.slice(0, m.index), depth = 0, start = 0;
    for (var j = 0; j < body.length; j++) {          // 맨 바깥의 마지막 = · \approx 뒤가 계산할 식
      var c = body[j];
      if (c === '\\' && /^\\approx(?![A-Za-z])/.test(body.slice(j)) && !depth) { start = j + 7; j += 6; continue; }
      if (c === '\\') { j++; continue; }
      if (c === '{') depth++; else if (c === '}') depth--;
      else if ((c === '=' || c === '<' || c === '>') && !depth) start = j + 1;
    }
    var expr = body.slice(start);
    if (expr.trim() && graph && graph.texValue) {
      var v = graph.texValue(expr);
      if (v != null) return graph.texNumber(v);
    }
    if (!cas) return null;
    var sc = scope && scope.get ? scope.get() : scope;
    return cas.answer(body, sc ? sc.at(tex) : {});
  }
  function renderTex(tex, display, katex, scope) {
    var k = katex || (typeof window !== 'undefined' && window.katex);
    tex = String(tex).replace(/\uE000/g, '|');          // 표 안의 수식에서 잠시 바꿔 둔 | (tableMath 참고)
    if (CALC) { var val = calcSuffix(tex, scope); if (val != null) tex = tex.replace(/\s+$/, '') + '\\color{#2e9e6e}{' + val + '}'; }
    // KaTeX 가 모르는 \label · \ref · \eqref 는 빨간 글자 대신: \label 은 감추고, 참조는 이름을 괄호에 넣어 보인다
    if (/\\(label|eqref|ref|tag)\b/.test(tex)) {
      tex = tex.replace(/\\label\s*\{[^{}]*\}/g, '')
        .replace(/\\eqref\s*\{([^{}]*)\}/g, '\\text{($1)}').replace(/\\ref\s*\{([^{}]*)\}/g, '\\text{$1}');
      // 줄 안 수식의 \tag 는 KaTeX 가 오류를 낸다 → 오른쪽에 (번호) 로
      if (!display) {
        var tags = [];
        tex = tex.replace(/\\tag(\*?)\s*\{([^{}]*)\}/g, function (_, star, t) { tags.push(star ? t : '(' + t + ')'); return ''; });
        if (tags.length) tex += '\\qquad\\text{' + tags.join(' ') + '}';
      }
    }
    if (HAS_OPT_DEF || /\\(?:re)?newcommand\s*\{?\s*\\[A-Za-z]+\s*\}?\s*\[\d\]\s*\[/.test(tex)) tex = expandTexMacros(tex, true);
    if (/\\DeclareMathOperator/.test(tex)) tex = tex.replace(/\\DeclareMathOperator\*?\s*(?:\{\s*\\[A-Za-z]+\s*\}|\\[A-Za-z]+)\s*\{[^{}]*\}/g, function (d) { return katexDef(d); });
    if (k) {
      // \newcommand · \def 로 만든 명령은 다른 수식에서도 쓸 수 있게 한 곳에 모아 둔다 (MathJax·Obsidian 과 같게)
      var opt = { displayMode: !!display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml', macros: TEX_MACROS, globalGroup: true };
      try {
        var html = k.renderToString(tex, opt);
        // \newcommand{\R} 처럼 KaTeX 에 이미 있는 이름이면 오류 대신 새로 정의한다 (MathJax·Obsidian 과 같게)
        if (html.indexOf('attempting to redefine') >= 0 && /\\newcommand/.test(tex)) html = k.renderToString(tex.replace(/\\newcommand/g, '\\renewcommand'), opt);
        return html;
      } catch (e) { /* 아래로 */ }
    }
    return '<code class="math-source">' + String(tex).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</code>';
  }
  // 표 한 줄에서 안의 | 가 칸 나눔이 아닌 곳 [[안쪽 시작, 안쪽 끝, 종류, 기호까지 시작, 끝]] – `코드` · $수식$ · [[노트|별칭]] · {漢字|かんじ}. 짝이 없는 기호는 보통 글자다
  function tableSpans(line) {
    var out = [], i = 0, n = line.length, j, end;
    while (i < n) {
      var c = line[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') {
        var tick = /^`+/.exec(line.slice(i))[0].length, runs = /`+/g, m;
        runs.lastIndex = i + tick; end = -1;
        while ((m = runs.exec(line))) if (m[0].length === tick) { end = m.index; break; }
        if (end >= 0) out.push([i + tick, end, 'code', i, end + tick]);
        i = end < 0 ? i + tick : end + tick; continue;
      }
      if (c === '$') {
        var d = line[i + 1] === '$' ? 2 : 1, start = i + d; end = -1;
        if (d === 1 && /[\s$]/.test(line[start] || ' ')) { i++; continue; }
        for (j = start; j < n; j++) {
          if (line[j] === '\\') { j++; continue; }
          if (d === 2 ? line.slice(j, j + 2) === '$$' : line[j] === '$') {
            if (d === 2 || !(/\s/.test(line[j - 1]) || /[0-9]/.test(line[j + 1] || ''))) end = j;
            break;
          }
        }
        if (end < 0) { i++; continue; }
        out.push([start, end, 'math', i, end + d]); i = end + d; continue;
      }
      // [[노트|별칭]] · ![[그림.png|200]]
      if (c === '[' && line[i + 1] === '[') {
        end = line.indexOf(']]', i + 2);
        var win = end < 0 ? '' : line.slice(i + 2, end);
        if (win.trim() && !/[\[\]]/.test(win)) { out.push([i + 2, end, 'link', i, end + 2]); i = end + 2; continue; }
      }
      // {바탕|읽기}
      if (c === '{' && line[i + 1] !== '{') {
        var sc = scanRuby(line, i, n);
        if (sc && rubyParts(sc.parts)) { out.push([i, sc.end + 1, 'ruby', i, sc.end + 1]); i = sc.end + 1; continue; }
      }
      i++;
    }
    return out;
  }
  // 표 한 줄에서 칸을 나누는 | 의 자리 (편집기의 표 격자도 이것을 쓴다 – 읽기 보기와 칸이 어긋나지 않게)
  function tableCuts(line) {
    var spans = tableSpans(line), out = [], k = 0;
    for (var i = line.indexOf('|'); i >= 0; i = line.indexOf('|', i + 1)) {
      while (k < spans.length && spans[k][1] <= i) k++;
      if (line[i - 1] !== '\\' && !(k < spans.length && spans[k][0] <= i)) out.push(i);
    }
    return out;
  }
  // 표 줄의 $|x|$ · {漢字|かんじ} · [[노트|별칭]] – 안의 | 를 칸 나눔으로 읽지 않게, 표를 나누기 전에 잠시 바꿔 둔다
  //   수식 안은 MBAR (renderTex 가 되돌림), 루비·링크·코드 안은 BAR (각 규칙이 | 로 읽고, 남은 것은 fl_restore_bar 가 되돌림)
  function protectTableMath(src) {
    if (src.indexOf('|') < 0) return src;
    var fence = null;
    return src.split('\n').map(function (line) {
      var f = /^\s*(?:>\s*)*(`{3,}|~{3,})/.exec(line);
      if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; return line; }
      if (f) { fence = f[1]; return line; }
      if (line.indexOf('|') < 0 || !/[$\[{`]/.test(line) || /^ {4,}/.test(line)) return line;
      return tableSpans(line).reduceRight(function (out, x) {
        return out.slice(0, x[0]) + out.slice(x[0], x[1]).replace(x[2] === 'math' || x[2] === 'ruby' ? /\|/g : /\\?\|/g, x[2] === 'math' ? MBAR : BAR) + out.slice(x[1]);
      }, line);
    }).join('\n');
  }
  function math(md, katex) {
    function render(tex, display, env) { return renderTex(tex, display, katex, (env && env.__calc) || null); }
    // 이 노트의 정의를 수식 계산에 쓰도록 (처음 필요할 때 모은다)
    md.core.ruler.push('fl_calc_scope', function (state) { if (state.env && typeof state.env === 'object') state.env.__calc = calcScope(state.src); });
    md.inline.ruler.after('escape', 'fl_math', function (state, silent) {
      var src = state.src, pos = state.pos, max = state.posMax;
      if (src.charCodeAt(pos) !== 0x24) return false;
      var display = src.charCodeAt(pos + 1) === 0x24;
      var start = pos + (display ? 2 : 1), end = -1;
      if (display) {
        end = src.indexOf('$$', start);
        if (end < 0 || end >= max || !src.slice(start, end).trim()) return false;
      } else {
        var c0 = src.charCodeAt(start);
        if (isNaN(c0) || c0 === 0x20 || c0 === 0x09 || c0 === 0x0A || c0 === 0x24) return false;
        for (var i = start; i < max; i++) {
          var c = src.charCodeAt(i);
          if (c === 0x5C) { i++; continue; }
          if (c === 0x24) {
            var prev = src.charCodeAt(i - 1), next = src.charCodeAt(i + 1);
            if (prev === 0x20 || prev === 0x09 || prev === 0x0A) return false;
            if (next >= 0x30 && next <= 0x39) return false;   // $5 와 $10 같은 금액은 수식이 아니다
            end = i;
            break;
          }
        }
        if (end < 0) return false;
      }
      if (!silent) {
        var t = state.push('fl_math', 'math', 0);
        t.content = src.slice(start, end);
        t.meta = { display: display };
      }
      state.pos = end + (display ? 2 : 1);
      return true;
    });
    md.renderer.rules.fl_math = function (tokens, idx, options, env) {
      var t = tokens[idx];
      return t.meta.display ? '<span class="math math-display">' + render(t.content, true, env) + '</span>'
                            : '<span class="math math-inline">' + render(t.content, false, env) + '</span>';
    };

    md.block.ruler.before('paragraph', 'fl_math_block', function (state, startLine, endLine, silent) {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;
      var pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
      if (state.src.slice(pos, pos + 2) !== '$$') return false;
      var first = state.src.slice(pos + 2, max);
      var content, last = startLine, tail = '';
      if (/\$\$[ \t]*$/.test(first) && first.replace(/\$\$[ \t]*$/, '').trim()) {
        content = first.replace(/\$\$[ \t]*$/, '');
      } else if (first.indexOf('$$') >= 0) {
        return false;
      } else {
        var lines = [first];
        for (last = startLine + 1; last < endLine; last++) {
          if (state.sCount[last] < state.blkIndent && state.src.slice(state.bMarks[last], state.eMarks[last]).trim()) { last = endLine; break; }
          var text = state.src.slice(state.bMarks[last] + state.tShift[last], state.eMarks[last]);
          if (/\$\$[ \t]*$/.test(text)) { lines.push(text.replace(/\$\$[ \t]*$/, '')); break; }
          if (text.slice(0, 2) === '$$') { tail = text.slice(2).trim(); break; }   // “$$.” · “$$ 뒤 글” 도 닫는 줄, $$ 뒤는 글
          lines.push(state.src.slice(state.bMarks[last] + Math.min(state.tShift[last], state.blkIndent), state.eMarks[last]));
        }
        if (last >= endLine) last = endLine - 1;
        content = lines.join('\n');
      }
      if (silent) return true;
      var t = state.push('fl_math_block', 'div', 0);
      t.content = content.trim();
      t.map = [startLine, last + 1];
      t.block = true;
      if (tail) {
        var po = state.push('paragraph_open', 'p', 1); po.map = [last, last + 1];
        var il = state.push('inline', '', 0); il.content = tail; il.map = [last, last + 1]; il.children = [];
        state.push('paragraph_close', 'p', -1);
      }
      state.line = last + 1;
      return true;
    }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });   // 문단 바로 아래의 $$ 도 수식 블록 (편집기와 같게)
    md.renderer.rules.fl_math_block = function (tokens, idx, options, env) {
      var t = tokens[idx], line = t.attrGet('data-line');
      return '<div class="math math-block"' + (line != null ? ' data-line="' + line + '"' : '') + '>' + render(t.content, true, env) + '</div>\n';
    };
  }

  /* ------------------------------------------------------------------
   * 13. 코드 블록 – 오른쪽 위 언어 이름, 구문 강조용 표시
   * ------------------------------------------------------------------ */
  function codeLabels(md, labelOf) {
    md.renderer.rules.fence = function (tokens, idx, options, env, self) {
      var t = tokens[idx], esc = md.utils.escapeHtml;
      var info = t.info ? md.utils.unescapeAll(t.info).trim() : '';
      var lang = info.split(/\s+/)[0] || '';
      var label = lang ? (labelOf && labelOf(lang)) || lang : '';
      var line = t.attrGet('data-line');
      return '<div class="fl-code"' + (line != null ? ' data-line="' + line + '"' : '') + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '>' +
        (label ? '<span class="fl-code-lang">' + esc(label) + '</span>' : '') +
        '<pre><code' + (lang ? ' class="language-' + esc(lang) + '"' : '') + '>' +
        ((lang && options.highlight && options.highlight(t.content, lang, '')) || esc(t.content)) + '</code></pre></div>\n';
    };
  }


  /* ------------------------------------------------------------------
   * 14. 그림이 되는 코드 블록 (Fluorite 고유)
   *   ```graph   → 함수 그래프 (js/graph.js 가 SVG 로)
   *   ```mermaid → 다이어그램 자리. 그리기는 화면 쪽(앱)이 mermaid 로 나중에 한다
   * ------------------------------------------------------------------ */
  var GRAPH_LANGS = { graph: 1, '그래프': 1, plot: 1 };
  function diagrams(md) {
    var prev = md.renderer.rules.fence;
    md.renderer.rules.fence = function (tokens, idx, options, env, self) {
      var t = tokens[idx];
      var lang = (t.info ? md.utils.unescapeAll(t.info).trim() : '').split(/\s+/)[0].toLowerCase();
      var line = t.attrGet('data-line'), at = line != null ? ' data-line="' + line + '"' : '';
      if (GRAPH_LANGS[lang] && graph) {
        var svg;
        try { svg = graph.render(t.content); } catch (e) { svg = '<div class="fl-graph fl-graph-error">' + md.utils.escapeHtml(e.message) + '</div>'; }
        return svg.replace('<div class="fl-graph', '<div' + at + ' class="fl-graph') + '\n';
      }
      if (lang === 'mermaid') {
        return '<div class="fl-mermaid"' + at + '><pre class="fl-mermaid-src">' + md.utils.escapeHtml(t.content) + '</pre></div>\n';
      }
      if (TIMETABLE_LANGS[lang]) return timetable(md, t.meta && t.meta.timetable || readTimetable(md, t.content, env), at, env);
      return prev ? prev(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
    };
    // 시간표 칸은 글을 읽을 때 함께 읽는다: 그리면서 읽으면 칸마다 노트의 각주 목록이 붙고, 칸에서만 부른 각주는 목록에서 빠진다
    md.core.ruler.after('inline', 'fl_timetable', function (state) {
      state.tokens.forEach(function (t) {
        if (t.type === 'fence' && TIMETABLE_LANGS[(t.info ? md.utils.unescapeAll(t.info).trim() : '').split(/\s+/)[0].toLowerCase()]) t.meta = { timetable: readTimetable(md, t.content, state.env) };
      });
    });
  }

  /* ------------------------------------------------------------------
   *   ```시간표 (```timetable) → 시간표
   *     요일: 월, 화, 수, 목, 금          (없으면 월~금)
   *     1교시 09:00: 국어, 수학, [[영어]], 과학, 체육
   *     점심                              (: 가 없는 줄은 가로로 한 칸)
   *   같은 과목은 같은 색, 오늘 요일 열은 진하게
   * ------------------------------------------------------------------ */
  var TIMETABLE_LANGS = { timetable: 1, '시간표': 1 };
  var TT_COLORS = ['#e3f2fd', '#fce4ec', '#e8f5e9', '#fff3e0', '#ede7f6', '#e0f7fa', '#f9fbe7', '#fbe9e7', '#e8eaf6', '#f1f8e9'];
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var WEEK_EN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY = /^(?:[월화수목금토일](?:요일)?|(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?:day|nesday|urday)?)$/i;
  function parseTimetable(src) {
    var days = null, rows = [];
    String(src).split('\n').forEach(function (line) {
      if (!line.trim()) return;
      if (/^\s*\|.*\|\s*$/.test(line)) {                       // | 표처럼 | 적은 줄
        if (/^[\s|:-]+$/.test(line) && line.indexOf('-') >= 0) return;
        line = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '');
      }
      if (!days && !rows.length) {                             // 첫 줄이 '월, 화, 수' 나 '교시 | 월 | 화' 면 '요일:' 이 없어도 요일
        var names = line.split(/[\s,，|:：]+/).filter(Boolean), known = names.filter(function (x) { return DAY.test(x); });
        if (known.length > 1 && (known.length === names.length || (known.length === names.length - 1 && !DAY.test(names[0])))) { days = known; return; }
      }
      // 나누는 기호( : , | )는 [[노트|별칭]] · $f(x, y)$ · `a, b` 안에서는 보통 글자다
      var spans = tableSpans(line), cut = [], re = /[:：](?=\s|$)|[,，|]/g, m;
      while ((m = re.exec(line))) if (!spans.some(function (p) { return m.index >= p[3] && m.index < p[4]; }) && (cut.length ? !/[:：]/.test(m[0]) : !/[,，]/.test(m[0]))) cut.push(m.index);
      if (!cut.length) { rows.push({ label: line.trim(), cells: null }); return; }
      var label = line.slice(0, cut[0]).trim(), cells = cut.map(function (at, i) { var c = line.slice(at + 1, cut[i + 1]).trim(); return c === '-' ? '' : c; });
      if (!days && /^(요일|days?)$/i.test(label)) { days = cells.filter(Boolean); return; }
      rows.push({ label: label, cells: cells });
    });
    return { days: days || ['월', '화', '수', '목', '금'], rows: rows };
  }
  // 칸의 글을 인라인 토큰으로 (kids: 칸마다 토큰들, 가로로 한 칸이면 그 줄의 토큰들)
  function readTimetable(md, src, env) {
    var tt = parseTimetable(src), kids = function (s) { return s ? md.parseInline(s, env)[0].children : []; };
    tt.rows.forEach(function (r) { r.kids = r.cells ? tt.days.map(function (d, i) { return kids(r.cells[i]); }) : kids(r.label); });
    return tt;
  }
  // 과목 이름 (링크는 보이는 글, 서식 기호는 빼고) – 같은 과목은 같은 색
  function ttKey(name) {
    return name.replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, function (m0, a, b) { return b || a; }).replace(/[*_=~`]/g, '').trim();
  }
  function timetable(md, tt, at, env) {
    var esc = md.utils.escapeHtml;
    var now = new Date(), today = -1;
    if (!(env && env.embedded) && !(env && env.export)) {
      tt.days.forEach(function (d, i) {
        var k = d.trim().toLowerCase();
        if (k === WEEK[now.getDay()] || k === WEEK[now.getDay()] + '요일' || k.slice(0, 3) === WEEK_EN[now.getDay()]) today = i;
      });
    }
    var inl = function (kids) { return md.renderer.renderInline(kids, md.options, env || {}); };
    // 처음 나온 순서대로 색을 준다 (과목이 10개 이하면 겹치지 않는다)
    var colors = {}, nColor = 0;
    var ttColor = function (c) { var k = ttKey(c); if (!colors[k]) colors[k] = TT_COLORS[nColor++ % TT_COLORS.length]; return colors[k]; };
    var out = '<div class="fl-timetable"' + at + '><table><thead><tr><th></th>';
    tt.days.forEach(function (d, i) { out += '<th' + (i === today ? ' class="is-today"' : '') + '>' + esc(d) + '</th>'; });
    out += '</tr></thead><tbody>';
    tt.rows.forEach(function (r) {
      if (!r.cells) { out += '<tr class="fl-tt-break"><th></th><td colspan="' + tt.days.length + '">' + inl(r.kids) + '</td></tr>'; return; }
      var lm = /^(.*?)\s*(\d{1,2}:\d{2}(?:\s*[~\-–]\s*\d{1,2}:\d{2})?)$/.exec(r.label);
      out += '<tr><th>' + (lm ? esc(lm[1]) + '<small>' + esc(lm[2]) + '</small>' : esc(r.label)) + '</th>';
      for (var i = 0; i < tt.days.length; i++) {
        var c = r.cells[i] || '';
        out += '<td' + (c ? ' style="--tt-color:' + ttColor(c) + '"' : '') + (i === today ? ' class="is-today"' : '') + '>' + inl(r.kids[i]) + '</td>';
      }
      out += '</tr>';
    });
    return out + '</tbody></table></div>\n';
  }

  /* ------------------------------------------------------------------
   * 파서 만들기
   * ------------------------------------------------------------------ */
  var DEFAULTS = {
    cjk: true,         // 한중일 글자 옆의 **강조** (조사가 바로 붙어도)
    highlight: true,   // ==형광펜==
    strike: true,      // ~~취소선~~
    wikilink: true,    // [[노트]]
    tasklist: true,    // - [ ] 할 일
    underline: true,   // ++밑줄++   (Fluorite 고유)
    ruby: true,        // {漢字|한자} (Fluorite 고유)
    unicode: true,     // U+1F48E, \u{1F48E} (Fluorite 고유)
    scripts: true,     // ^위첨자^ ~아래첨자~ {{Ctrl+C}} (Fluorite 고유)
    callouts: true,    // > [!note]
    comments: true,    // %%주석%%
    tags: true,        // #태그, ^블록ID
    embeds: true,      // ![[노트]], ![[그림.png]]
    math: true,        // $수식$, $$수식$$
    footnotes: true,   // 각주 [^1]
    frontmatter: true, // 맨 앞 ---\n키: 값\n--- 속성 (Obsidian Properties)
    tables: true,      // 표 | a | b | (GFM, 설정에서 끌 수 있음)
    sourceMap: false,
    diagrams: true,    // ```graph 함수 그래프, ```mermaid 다이어그램 (Fluorite 고유)
    codeLabels: false, // 코드 블록에 언어 이름 붙이기 (앱 화면용)
    codeLabel: null,   // 언어 이름 → 보일 이름
    katex: null        // KaTeX 객체 (브라우저에서는 window.katex)
  };

  /* ------------------------------------------------------------------
   * 속성 (YAML 머리말) – Obsidian 의 Properties
   *   ---
   *   tags: [수학, 과제]
   *   aliases:
   *     - 형석
   *   ---
   *   문서 맨 앞에서만, 안이 YAML 처럼 보일 때(키: 값 줄이 하나 이상)만 속성으로 본다.
   *   (CommonMark 의 "--- 문단 ---" 은 그대로 둔다)
   * ------------------------------------------------------------------ */
  var FM_KEY = /^([^\s#:\-][^:]*):(?:[ \t]+(.*?))?[ \t]*$/;
  var FM_OK = /^(?:[ \t]*|[ \t]*#.*|[^\s#:\-][^:]*:(?:[ \t].*)?|[ \t]*-(?:[ \t].*)?|[ \t]+\S.*)$/;
  function yamlScalar(s) {
    s = String(s).trim();
    if (/^"(.*)"$/.test(s) || /^'(.*)'$/.test(s)) return s.slice(1, -1);
    if (s === 'true' || s === 'false') return s === 'true';
    return s;
  }
  function parseYamlLite(lines) {
    var out = [], cur = null, block = null;   // block: 여러 줄 글 (key: | 또는 key: >)
    lines.forEach(function (l) {
      if (block && (/^\s/.test(l) || !l.trim())) {
        var t = l.replace(/^\s+/, '');
        cur[1] = cur[1] == null ? t : cur[1] + (block === '|' ? '\n' : ' ') + t;
        return;
      }
      block = null;
      if (!l.trim() || /^\s*#/.test(l)) return;
      var m = /^\s/.test(l) ? null : FM_KEY.exec(l);
      if (m) {
        var v = m[2] == null ? '' : m[2];
        var bm = /^([|>])[+-]?\s*$/.exec(v);
        if (bm) { block = bm[1]; cur = [m[1].trim(), null]; out.push(cur); return; }
        if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(yamlScalar).filter(function (x) { return x !== ''; });
        else v = v === '' ? null : yamlScalar(v);
        cur = [m[1].trim(), v];
        out.push(cur);
        return;
      }
      var li = /^\s*-\s*(.*)$/.exec(l);
      if (li && cur) {
        if (!Array.isArray(cur[1])) cur[1] = cur[1] == null ? [] : [cur[1]];
        if (li[1].trim()) cur[1].push(yamlScalar(li[1]));
        return;
      }
      if (cur && typeof cur[1] === 'string') cur[1] += ' ' + l.trim();
    });
    out.forEach(function (e) { if (typeof e[1] === 'string') e[1] = e[1].replace(/\s+$/, ''); });
    return out;
  }
  /** 글 맨 앞의 속성 → { endLine(닫는 --- 줄 번호), source, entries: [[키, 값]], get(키) } 또는 null */
  function scanFrontmatter(src) {
    src = String(src || '');
    if (src.slice(0, 3) !== '---') return null;
    var lines = src.slice(0, 40000).split('\n');
    if (!/^---[ \t]*\r?$/.test(lines[0])) return null;
    for (var i = 1; i < lines.length && i < 500; i++) {
      var l = lines[i].replace(/\r$/, '');
      if (/^(---|\.\.\.)[ \t]*$/.test(l)) {
        var body = lines.slice(1, i).map(function (x) { return x.replace(/\r$/, ''); });
        if (!body.some(function (x) { return !/^\s/.test(x) && FM_KEY.test(x); })) return null;
        if (!body.every(function (x) { return FM_OK.test(x); })) return null;
        var entries = parseYamlLite(body);
        return {
          endLine: i, source: body.join('\n'), entries: entries,
          get: function (re) {
            for (var k = 0; k < entries.length; k++) if (re.test(entries[k][0])) return entries[k][1];
            return null;
          }
        };
      }
      if (!FM_OK.test(l)) return null;
    }
    return null;
  }
  // 속성 값 하나 → HTML
  function propValue(key, x, esc, env) {
    x = String(x);
    if (/^(tags?|태그)$/i.test(key)) {
      var tg = x.replace(/^#/, '');
      return '<a href="#" class="tag fl-prop-chip" data-tag="' + esc(tg) + '">#' + esc(tg) + '</a>';
    }
    var wl = /^\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]$/.exec(x.trim());
    if (wl) {
      var target = wl[1].trim(), note = target.split('#')[0];
      var exists = !(env && typeof env.resolve === 'function' && note) || !!env.resolve(note);
      return '<a class="internal-link' + (exists ? '' : ' is-unresolved') + '" data-href="' + esc(target) + '" href="#">' + esc(wl[2] || target) + '</a>';
    }
    if (/^https?:\/\/\S+$/.test(x)) return '<a href="' + esc(x) + '" class="external-link" target="_blank" rel="noopener">' + esc(x) + '</a>';
    return '<span class="fl-prop-text">' + esc(x) + '</span>';
  }
  /** 속성 표 HTML */
  function renderProperties(fm, env) {
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var rows = fm.entries.map(function (e) {
      var k = e[0], v = e[1], val;
      if (typeof v === 'boolean') val = '<input type="checkbox" disabled' + (v ? ' checked' : '') + '>';
      else if (v == null) val = '<span class="fl-prop-empty">비어 있음</span>';
      else if (Array.isArray(v)) val = v.map(function (x) { var h = propValue(k, x, esc, env); return /fl-prop-chip/.test(h) ? h : '<span class="fl-prop-chip">' + h + '</span>'; }).join('');
      else val = propValue(k, v, esc, env);
      return '<div class="fl-prop-key">' + esc(k) + '</div><div class="fl-prop-val">' + val + '</div>';
    }).join('');
    return '<div class="fl-properties" data-line="0"><div class="fl-properties-title">속성</div><div class="fl-prop-grid">' + rows + '</div></div>';
  }
  function frontmatter(md) {
    md.block.ruler.before('code', 'fl_frontmatter', function (state, startLine, endLine, silent) {
      if (startLine !== 0 || state.blkIndent !== 0 || state.level !== 0 || state.bMarks[0] !== 0) return false;
      var fm = scanFrontmatter(state.src);
      if (!fm || fm.endLine >= endLine) return false;
      if (silent) return true;
      var t = state.push('fl_frontmatter', 'div', 0);
      t.map = [0, fm.endLine + 1];
      t.meta = fm;
      t.block = true;
      state.line = fm.endLine + 1;
      return true;
    }, { alt: [] });
    md.renderer.rules.fl_frontmatter = function (tokens, idx, options, env) {
      var fm = tokens[idx].meta;
      var mode = env && env.properties;
      if (mode === 'hidden' || (env && env.embedded)) return '';
      if (mode === 'source') return '<pre class="fl-frontmatter-src" data-line="0"><code>' + md.utils.escapeHtml('---\n' + fm.source + '\n---') + '</code></pre>\n';
      return renderProperties(fm, env) + '\n';
    };
  }

  // ![설명|200](그림.png) · ![설명|200x100](…) – 설명 끝의 |크기 는 그림 크기 (Obsidian 과 같게)
  function imageSize(md) {
    md.core.ruler.push('fl_image_size', function (state) {
      state.tokens.forEach(function (tok) {
        if (tok.type !== 'inline' || !tok.children) return;
        tok.children.forEach(function (c) {
          if (c.type !== 'image') return;
          var alt = c.children ? c.children.map(function (x) { return x.content; }).join('') : c.content;
          var m = /^(.*?)\|\s*(\d+)(?:\s*x\s*(\d+))?\s*$/.exec(alt);
          if (!m) return;
          var t = new state.Token('text', '', 0); t.content = m[1].trim();
          c.children = [t]; c.content = t.content;
          c.attrSet('width', m[2]); if (m[3]) c.attrSet('height', m[3]);
        });
      });
    });
  }
  function createParser(options) {
    var o = Object.assign({}, DEFAULTS, options || {});
    var md = markdownit('commonmark');
    if (o.cjk) cjkFlanking(md);
    if (o.tables) md.core.ruler.after('normalize', 'fl_table_math', function (state) { state.src = protectTableMath(state.src); });
    if (o.strike) md.enable('strikethrough');
    if (o.tables) md.enable('table');
    if (o.footnotes && footnote) md.use(footnote);
    if (o.highlight) pairDelimiter(md, { marker: '=', name: 'mark', tag: 'mark', colors: true });
    if (o.underline) pairDelimiter(md, { marker: '+', name: 'fl_underline', tag: 'u' });
    if (o.ruby) ruby(md);
    if (o.wikilink) wikilink(md);
    if (o.tasklist) tasklist(md);
    if (o.unicode) unicode(md);
    if (o.callouts) callouts(md);
    if (o.comments) comments(md);
    if (o.tags) tags(md);
    if (o.scripts) scripts(md);
    if (o.embeds) embeds(md);
    if (o.embeds) imageSize(md);
    if (o.math) math(md, o.katex);
    if (o.frontmatter) frontmatter(md);
    if (o.codeLabels) codeLabels(md, o.codeLabel);
    if (o.diagrams) diagrams(md);
    if (o.sourceMap) sourceMap(md);
    nestedText(md, o.unicode);
    // 표 보호용으로 바꿔 둔 글자가 (루비·링크가 아니게 되어) 남았으면 | 로 되돌린다
    md.core.ruler.push('fl_restore_bar', function (state) {
      if (state.src.indexOf(BAR) < 0 && state.src.indexOf('\uE000') < 0) return;
      var fix = function (t) {
        if (t.content && /[\uE000\uE001]/.test(t.content)) t.content = t.content.replace(/[\uE000\uE001]/g, '|');
        if (t.meta && typeof t.meta.base === 'string') t.meta.base = t.meta.base.replace(/[\uE000\uE001]/g, '|');
        if (t.children) t.children.forEach(fix);
        if (t.meta && t.meta.over) t.meta.over.concat(t.meta.below || []).forEach(function (l) { l.forEach(fix); });
      };
      state.tokens.forEach(fix);
    });
    return md;
  }

  return {
    createParser: createParser, DEFAULTS: DEFAULTS, tableSpans: tableSpans, tableCuts: tableCuts, replaceUnicode: replaceUnicode, renderTex: renderTex, setCalc: setCalc, calcSuffix: calcSuffix, calcScope: calcScope, imageAlias: imageAlias, parseTimetable: parseTimetable,
    texDefs: texDefs, parseTexDef: parseDef, expandTexMacros: expandTexMacros, setVaultMacros: setVaultMacros, vaultMacroDefs: vaultMacroDefs, DEFAULT_MACROS: DEFAULT_MACROS,
    calloutInfo: calloutInfo, calloutIconSvg: calloutIconSvg, splitKeys: splitKeys, IMAGE_EXT: IMAGE_EXT,
    highlightColor: highlightColor, HL_COLORS: HL_COLORS,
    scanFrontmatter: scanFrontmatter, renderProperties: renderProperties
  };
});
