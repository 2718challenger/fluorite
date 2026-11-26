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
    module.exports = factory(require('markdown-it'));
  } else {
    root.FluoriteSyntax = factory(root.markdownit);
  }
})(typeof self !== 'undefined' ? self : this, function (markdownit) {
  'use strict';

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
    // fence / code_block 은 attrs 를 직접 렌더하지 않으므로 감싼다.
    ['code_block', 'html_block'].forEach(function (name) {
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
    sourceMap: false
  };

  function createParser(options) {
    var o = Object.assign({}, DEFAULTS, options || {});
    var md = markdownit('commonmark');
    if (o.strike) md.enable('strikethrough');
    if (o.highlight) pairDelimiter(md, { marker: '=', name: 'mark', tag: 'mark' });
    if (o.underline) pairDelimiter(md, { marker: '+', name: 'fl_underline', tag: 'u' });
    if (o.ruby) ruby(md);
    if (o.wikilink) wikilink(md);
    if (o.tasklist) tasklist(md);
    if (o.unicode) unicode(md);
    if (o.sourceMap) sourceMap(md);
    return md;
  }

  return { createParser: createParser, DEFAULTS: DEFAULTS, replaceUnicode: replaceUnicode };
});
