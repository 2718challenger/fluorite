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
    module.exports = factory(require('markdown-it'), require('markdown-it-footnote'));
  } else {
    root.FluoriteSyntax = factory(root.markdownit, root.markdownitFootnote);
  }
})(typeof self !== 'undefined' ? self : this, function (markdownit, footnote) {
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
   * 2. 루비(읽기 표기) {바탕|읽기}
   * ------------------------------------------------------------------ */
  function ruby(md) {
    md.inline.ruler.before('emphasis', 'ruby', function (state, silent) {
      var src = state.src;
      var pos = state.pos;
      if (src.charCodeAt(pos) !== 0x7B /* { */) return false;

      var end = -1;
      for (var i = pos + 1; i < state.posMax; i++) {
        var c = src.charCodeAt(i);
        if (c === 0x7D /* } */) { end = i; break; }
        if (c === 0x7B || c === 0x0A) return false;
      }
      if (end < 0) return false;

      var inner = src.slice(pos + 1, end);
      var bar = inner.indexOf('|');
      if (bar < 0) return false;
      var base = inner.slice(0, bar).trim();
      var readings = inner.slice(bar + 1).split('|').map(function (s) { return s.trim(); });
      if (!base || readings.some(function (r) { return !r; })) return false;

      if (!silent) {
        var token = state.push('fl_ruby', 'ruby', 0);
        token.meta = { base: base, readings: readings };
        token.markup = '{|}';
      }
      state.pos = end + 1;
      return true;
    });

    md.renderer.rules.fl_ruby = function (tokens, idx, options, env, self) {
      var esc = md.utils.escapeHtml;
      var m = tokens[idx].meta;
      var chars = Array.from(m.base);
      var html = '<ruby>';
      if (m.readings.length > 1 && m.readings.length === chars.length) {
        // 글자마다 읽기
        for (var i = 0; i < chars.length; i++) {
          html += esc(chars[i]) + '<rp>(</rp><rt>' + esc(m.readings[i]) + '</rt><rp>)</rp>';
        }
      } else {
        html += esc(m.base) + '<rp>(</rp><rt>' + esc(m.readings.join(' ')) + '</rt><rp>)</rp>';
      }
      return html + '</ruby>';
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
      var inner = src.slice(pos + 2, close);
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
        token.markup = '[[]]';
      }
      state.pos = close + 2;
      return true;
    });

    md.renderer.rules.fl_wikilink = function (tokens, idx, options, env) {
      var esc = md.utils.escapeHtml;
      var m = tokens[idx].meta;
      var hash = m.target.indexOf('#');
      var note = hash < 0 ? m.target : m.target.slice(0, hash);
      var label = m.alias || (hash === 0 ? m.target.slice(1) : m.target.replace('#', ' › '));
      var exists = true;
      if (env && typeof env.resolve === 'function' && note) exists = !!env.resolve(note);
      return '<a class="internal-link' + (exists ? '' : ' is-unresolved') +
        '" data-href="' + esc(m.target) + '" href="#">' + esc(label) + '</a>';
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
        if (t.map && (t.type === 'fence' || t.type === 'code_block' || t.type === 'hr' || t.type === 'html_block') && t.level === 0) {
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
    note: { color: '2, 122, 255', icon: 'pencil' },
    abstract: { color: '83, 223, 221', icon: 'clipboard', alias: ['summary', 'tldr'] },
    info: { color: '2, 122, 255', icon: 'info' },
    todo: { color: '2, 122, 255', icon: 'check-circle' },
    tip: { color: '83, 223, 221', icon: 'flame', alias: ['hint', 'important'] },
    success: { color: '68, 207, 110', icon: 'check', alias: ['check', 'done'] },
    question: { color: '236, 117, 0', icon: 'help', alias: ['help', 'faq'] },
    warning: { color: '236, 117, 0', icon: 'alert', alias: ['caution', 'attention'] },
    failure: { color: '233, 49, 71', icon: 'x', alias: ['fail', 'missing'] },
    danger: { color: '233, 49, 71', icon: 'zap', alias: ['error'] },
    bug: { color: '233, 49, 71', icon: 'bug' },
    example: { color: '120, 82, 238', icon: 'list' },
    quote: { color: '158, 158, 158', icon: 'quote', alias: ['cite'] }
  };
  var CALLOUT_ICONS = {
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3M12 17h.01"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3ZM12 9v4M12 17h.01"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    bug: '<path d="m8 2 1.88 1.88M14.12 3.88 16 2M9 7.13v-1a3 3 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6M12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M3 21c0-2.1 1.7-3.9 3.8-4M20.97 5c0 2.1-1.6 3.8-3.5 4M22 13h-4M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2H4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .01-1 1.03V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2h-4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>'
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
  var CALLOUT_RE = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*/;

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
  function tags(md) {
    md.inline.ruler.before('emphasis', 'fl_tag', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x23) return false;
      if (pos > 0 && !/\s/.test(src[pos - 1])) return false;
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
          if (c === 0x20 || c === 0x09 || c === 0x0A) return false;   // 공백이 있으면 첨자가 아니다
        }
        if (end < 0 || end === pos + 1) return false;
        if (code === 0x7E && src.charCodeAt(end + 1) === 0x7E) return false;
        if (!silent) {
          state.push(name + '_open', tag, 1).markup = src[pos];
          state.push('text', '', 0).content = src.slice(pos + 1, end).replace(/\\([ \\!"#$%&'()*+,.\/:;<=>?@[\]^_`{|}~-])/g, '$1');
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
  function embeds(md) {
    md.inline.ruler.before('image', 'fl_embed', function (state, silent) {
      var src = state.src, pos = state.pos;
      if (src.charCodeAt(pos) !== 0x21 || src.charCodeAt(pos + 1) !== 0x5B || src.charCodeAt(pos + 2) !== 0x5B) return false;
      var close = src.indexOf(']]', pos + 3);
      if (close < 0 || close >= state.posMax) return false;
      var inner = src.slice(pos + 3, close);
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
        var size = /^\d+(x\d+)?$/.test(m.alias) ? m.alias.split('x') : null;
        return '<img src="' + esc(encodeURI(m.target)) + '" alt="' + esc(size ? m.target : (m.alias || m.target)) + '"' +
          (size ? ' width="' + size[0] + '"' + (size[1] ? ' height="' + size[1] + '"' : '') : '') + '>';
      }
      return '<span class="embed is-unresolved" data-href="' + esc(m.target) + '">' + esc(m.target) + '</span>';
    };
  }

  /* ------------------------------------------------------------------
   * 12. 수식 $x^2$ · $$ … $$   (Obsidian, KaTeX)
   * ------------------------------------------------------------------ */
  function math(md, katex) {
    function render(tex, display) {
      var k = katex || (typeof window !== 'undefined' && window.katex);
      if (k) {
        try {
          return k.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
        } catch (e) { /* 아래로 */ }
      }
      return '<code class="math-source">' + md.utils.escapeHtml(tex) + '</code>';
    }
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
    md.renderer.rules.fl_math = function (tokens, idx) {
      var t = tokens[idx];
      return t.meta.display ? '<span class="math math-display">' + render(t.content, true) + '</span>'
                            : '<span class="math math-inline">' + render(t.content, false) + '</span>';
    };

    md.block.ruler.before('paragraph', 'fl_math_block', function (state, startLine, endLine, silent) {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;
      var pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
      if (state.src.slice(pos, pos + 2) !== '$$') return false;
      var first = state.src.slice(pos + 2, max);
      var content, last = startLine;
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
      state.line = last + 1;
      return true;
    });
    md.renderer.rules.fl_math_block = function (tokens, idx) {
      var t = tokens[idx], line = t.attrGet('data-line');
      return '<div class="math math-block"' + (line != null ? ' data-line="' + line + '"' : '') + '>' + render(t.content, true) + '</div>\n';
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
   * 파서 만들기
   * ------------------------------------------------------------------ */
  var DEFAULTS = {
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
    tables: true,      // 표 | a | b | (GFM, 설정에서 끌 수 있음)
    sourceMap: false,
    codeLabels: false, // 코드 블록에 언어 이름 붙이기 (앱 화면용)
    codeLabel: null,   // 언어 이름 → 보일 이름
    katex: null        // KaTeX 객체 (브라우저에서는 window.katex)
  };

  function createParser(options) {
    var o = Object.assign({}, DEFAULTS, options || {});
    var md = markdownit('commonmark');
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
    if (o.math) math(md, o.katex);
    if (o.codeLabels) codeLabels(md, o.codeLabel);
    if (o.sourceMap) sourceMap(md);
    return md;
  }

  return {
    createParser: createParser, DEFAULTS: DEFAULTS, replaceUnicode: replaceUnicode,
    calloutInfo: calloutInfo, calloutIconSvg: calloutIconSvg, splitKeys: splitKeys, IMAGE_EXT: IMAGE_EXT,
    highlightColor: highlightColor, HL_COLORS: HL_COLORS
  };
});
