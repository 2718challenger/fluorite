/*
 * Fluorite – 내보낼 문서의 뼈대 (한글 .hwpx 와 Word .docx 가 함께 쓴다)
 *
 * 내보내기용 HTML(js/syntax.js 가 만든 것)을 문단 · 상자 · 표로 풀어 놓는 Builder 와, 색 · 글 너비 같은 도구.
 * 파일 형식마다 다른 것(문단 · 표 · 각주를 적는 법)은 js/hwp.js 와 js/docx.js 가 Builder 를 물려받아 채운다:
 *   W(본문 너비) PAD(칸 좌우 여백) COLS(가장 많은 열) BASE(본문 글자 크기) sizeOf(문단 꼴)
 *   math(el, display, f)            수식 하나를 buf 에 담는다
 *   para(ctx, items, display)       모은 글을 문단 하나로 낸다
 *   numbered(ctx, it)               번호가 오른쪽 끝에 달린 수식
 *   noteBody(n, fill)               각주 하나의 내용 – fill(Builder) 가 채운다
 *   listMark(o)  hang(o)            글머리 · 번호, 그 너비
 *   box(ctx, o, fill)               왼쪽에 굵은 선이 있는 상자 (콜아웃 · 겹친 인용 · 임베드)
 *   grid(ctx, g)                    표
 *   spacer()                        표 · 코드 다음의 작은 빈 문단
 * 단위: 길이 twip(1/20 pt), 글자 크기 half-point, 색 RRGGBB
 */
(function (root) {
  'use strict';

  var PX = 15;                                                    // 1px = 15 twip
  function set(s) { var o = {}; s.split(' ').forEach(function (k) { o[k] = 1; }); return o; }
  var BLOCK = set('P DIV H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE TABLE HR SECTION ARTICLE HEADER FOOTER ASIDE NAV FIGURE FIGCAPTION DETAILS SUMMARY DL DT DD MAIN CENTER ADDRESS THEAD TBODY TFOOT TR TD TH');
  var SKIP = set('SCRIPT STYLE SVG BUTTON TEMPLATE IFRAME RP SELECT TEXTAREA');
  var TOK = { comment: '8A8F98', meta: '8A8F98', keyword: 'B8327A', string: '1F7A3D', number: '6B46C1', escape: '6B46C1', type: '9A6700', 'function': '9A6700', property: '0F766E', operator: 'B42318', tagname: 'B42318', attr: 'B45309' };

  // XML 에 적을 수 없는 글자는 뺀다 (짝 없는 서로게이트는 UTF-8 로 적을 때 U+FFFD 가 된다)
  function esc(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function mix(o, extra) { var r = {}, k; for (k in o) r[k] = o[k]; for (k in extra) r[k] = extra[k]; return r; }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  // 명령을 정의하기만 하는 수식($\newcommand…$)은 화면에 아무것도 그리지 않는다 – 문서에도 빈 수식 상자를 두지 않는다
  function unseen(el) { var row = el.querySelector('.katex-mathml semantics > *'); return !!row && !row.firstElementChild && !row.textContent.trim(); }
  function has(el, c) { return el.classList.contains(c); }
  function hex2(v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2).toUpperCase(); }
  function rgbHex(r, g, b, light) { var k = light == null ? 1 : light; return hex2(r * k + 255 * (1 - k)) + hex2(g * k + 255 * (1 - k)) + hex2(b * k + 255 * (1 - k)); }
  // '#f80' · 'red' · 'rgb(1, 2, 3)' → 'RRGGBB' (투명하거나 모르는 값은 '')
  var paint = null;
  function cssHex(c) {
    if (!c || /var\(|^(inherit|transparent|currentcolor|initial|unset)$/i.test(c)) return '';
    try {
      if (!paint) paint = document.createElement('canvas').getContext('2d');
      paint.fillStyle = '#010203'; paint.fillStyle = c;
      var v = paint.fillStyle, m = /^#([0-9a-f]{6})$/i.exec(v);
      if (m) return v === '#010203' && !/010203/.test(c) ? '' : m[1].toUpperCase();
      m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(v);
      return m && +m[4] ? rgbHex(+m[1], +m[2], +m[3], +m[4]) : '';
    } catch (e) { return ''; }
  }
  function markColor(m) {
    var HL = { yellow: 'FFF3A3', green: 'C9F2D4', blue: 'CFE3FF', red: 'FFD0D0', pink: 'FFD6EC', purple: 'E6D9FF', orange: 'FFE0B8', cyan: 'C8F1F6', gray: 'DEDEDE' };
    var name = (/hl-(\w+)/.exec(m.className || '') || [])[1], c = /--hl-rgb:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(m.getAttribute('style') || '');
    return c ? rgbHex(+c[1], +c[2], +c[3], 0.45) : HL[name] || HL.yellow;
  }
  // 인터넷 주소만 누를 수 있는 링크로. 주소가 바르지 않으면 Word 가 문서를 열지 못하므로 다듬어 적는다
  function safeUrl(href) {
    try {
      var u = new URL(href);
      if (!/^(https?|mailto|tel|ftp):$/.test(u.protocol)) return '';
      var s = u.href.replace(/%(?![0-9A-Fa-f]{2})/g, '%25').replace(/[\s"<>\\^`{|}]/g, encodeURIComponent);
      return s.length < 2000 ? s : '';
    } catch (e) { return ''; }
  }

  /* ---------- 글 너비 어림 (표의 열 너비) ---------- */
  var WIDE = /[\u1100-\u11ff\u2190-\u21ff\u2460-\u27bf\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;
  function textEm(s, mono) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i], k = s.charCodeAt(i);
      if (k >= 0xDC00 && k <= 0xDFFF) continue;
      w += WIDE.test(c) || k >= 0xD800 && k <= 0xDBFF ? 1 : mono ? 0.56 : /[ilj.,:;'|!()[\] ]/.test(c) ? 0.33 : /[MWmw@%]/.test(c) ? 0.9 : 0.58;
    }
    return w;
  }
  // 칸 안에서 가장 긴 줄(max) · 가장 긴 낱말(min) · 가장 넓은 수식(fix) (em). em: 칸 글자 크기(twip), room: 수식에 더 줄 너비(배)
  function extent(td, em, room) {
    var max = 0, min = 0, fix = 0, line = 0, word = 0;
    var add = function (w, least) { line += w; word += w; if (line > max) max = line; if ((least || word) > min) min = least || word; };
    var brk = function () { line = word = 0; };
    (function walk(n, pad, mono) {
      if (n.nodeType === 3) {
        n.nodeValue.replace(/[\t\n\r ]+/g, ' ').split(/( )/).forEach(function (p) { if (p === ' ') { word = 0; if (line) line += mono ? 0.56 : 0.33; } else if (p) add(textEm(p, mono)); });
        return;
      }
      if (n.nodeType !== 1 || SKIP[n.tagName.toUpperCase()] || n.tagName === 'RT') return;
      var cls = n.classList, px;
      if (cls.contains('katex')) { var w = formulaEm(n, em) * (room || 1); fix = Math.max(fix, w); word = 0; add(w, 1); word = 0; return; }
      if (n.tagName === 'IMG') { px = parseFloat(n.getAttribute('width')) || 0; word = 0; add(px = Math.max(1, (px || +n.getAttribute('data-w') || 100) * PX / em), Math.min(px, 8)); word = 0; return; }      // 그림은 칸에 맞춰 줄일 수 있다
      if (n.tagName === 'BR') { brk(); return; }
      var b = BLOCK[n.tagName] || n.tagName === 'SMALL' && n.closest('.fl-timetable');
      if (b) brk();
      if (n.tagName === 'LI') { line = pad = (pad || 0) + 1.6; }
      if (/^(CODE|KBD|SAMP|TT)$/.test(n.tagName)) mono = true;
      each(n.childNodes, function (c) { walk(c, pad, mono); });
      if (b) brk();
    })(td, 0, false);
    return { max: max, min: min, fix: fix };
  }
  // 수식 하나의 너비 (em). 수식은 줄을 나눌 수 없어 칸이 이보다 좁으면 옆 칸으로 넘친다 – 한글 수식 상자의 너비로 잰다
  function formulaEm(el, em) {
    var w = 0, k;
    try { w = root.FluoriteHwp ? root.FluoriteHwp.formulaEm(el, em * 5) : 0; } catch (e) { }
    k = w ? null : el.querySelector('.katex-html') || el;
    return Math.max(1, w || textEm(k.textContent.replace(/[\u200b\s]/g, '')) * 1.1);
  }
  // 열 너비: 글이 짧으면 글만큼만. 종이보다 넓으면 나눌 수 없는 것(긴 낱말 · 수식)의 너비를 먼저 주고,
  // 남은 너비는 짧은 열부터 채운 뒤 긴 열끼리 나눈다
  function colWidths(want, least, avail) {
    var add = function (l) { return l.reduce(function (t, v) { return t + v; }, 0); };
    if (add(want) <= avail) return want.map(Math.round);
    var low = want.map(function (v, i) { return Math.min(v, least[i]); });
    if (add(low) > avail) { want = low; low = want.map(function () { return 0; }); }      // 그것조차 넘치면 넓은 열끼리 줄인다
    var more = want.map(function (v, i) { return v - low[i]; }), rest = avail - add(low), open = more.map(function (v, i) { return i; }), out = want.slice();
    for (var again = true; again && open.length;) {
      again = false;
      var fair = rest / open.length;
      open = open.filter(function (i) { if (more[i] > fair) return true; rest -= more[i]; again = true; return false; });
    }
    var root2 = open.map(function (i) { return Math.sqrt(more[i]); }), t2 = add(root2);
    open.forEach(function (i, k) { out[i] = low[i] + rest * root2[k] / t2; });
    return out.map(Math.floor);
  }

  /* ---------- 문서 하나: 그림 · 각주 · 수식 번호 · 센 것 ---------- */
  function Doc() { }
  Doc.prototype = {
    begin: function (body, pictures) {
      var self = this, norm = function (s) { return s.replace(/\s+/g, ' ').trim().toLowerCase(); }, heads = {}, marks = 0;
      this.body = body; this.sources = pictures || []; this.media = []; this.mediaOf = {};
      this.notes = []; this.eqNo = { n: 0 };
      this.stats = { equations: 0, pictures: 0, missing: 0, failed: [] };
      each(body.querySelectorAll('img[data-pic]'), function (im) { var s = self.sources[+im.getAttribute('data-pic')]; if (s && !im.getAttribute('width')) im.setAttribute('data-w', s.w); });
      // [[#제목]] 은 문서 안의 그 제목으로 가는 링크로
      each(body.querySelectorAll('h1,h2,h3,h4,h5,h6'), function (h) { var k = norm(h.textContent); if (k && !heads[k]) heads[k] = h; });
      each(body.querySelectorAll('a.internal-link'), function (a) {
        var t = a.getAttribute('data-href') || '', h = t.charAt(0) === '#' && heads[norm(t.split('#').pop())];
        if (h) { if (!h._flMark) h._flMark = 'fl_' + (++marks); a._flAnchor = h._flMark; }
      });
    },
    // <img data-pic="번호" width height> → 문서에 넣을 그림과 크기(px). 같은 그림은 한 번만 넣는다
    picture: function (el) {
      var key = el.getAttribute('data-pic'), src = key != null && this.sources[+key], m;
      if (!src) return null;
      m = this.mediaOf[key];
      if (!m) { var id = 'image' + (this.media.length + 1); m = this.mediaOf[key] = { id: id, name: id + '.' + src.ext, ext: src.ext, data: src.data }; this.media.push(m); }
      var w = parseFloat(el.getAttribute('width')), h = parseFloat(el.getAttribute('height'));
      if (!(w > 0)) w = h > 0 ? h * src.w / src.h : src.w;
      if (!(h > 0)) h = w * src.h / src.w;
      return { id: m.id, name: m.name, w: w, h: h, alt: el.getAttribute('alt') || '' };
    }
  };

  /* ---------- HTML → 문단 · 상자 · 표 ---------- */
  // ctx: left(왼쪽 들여쓰기) width(쓸 수 있는 너비) fmt(글자 서식) p(문단: style left hang num before after line jc keep) level(목록 깊이) inNote inCell
  // out: { p, xml } 문단 · { xml } 표,  buf: 아직 문단이 되지 않은 글 조각 { t: 'text'|'br'|'pic'|'eq'|'note'|'again'|'ruby'|'check'|'tab'|'raw', f, own }
  function Builder(doc) { this.doc = doc; this.out = []; this.buf = []; }
  Builder.prototype = {
    rubyUnder: false,                                             // 아래쪽 읽기를 그대로 적을 수 있는 형식인지
    sub: function () { return new this.constructor(this.doc); },
    inline: function (node, ctx, f) {
      var self = this, doc = this.doc, t;
      if (node.nodeType === 3) { t = node.nodeValue.replace(/[\t\n\r ]+/g, ' '); if (t) this.buf.push({ t: 'text', s: t, f: f }); return; }
      if (node.nodeType !== 1) return;
      var el = node, tag = el.tagName.toUpperCase(), cls = el.classList;
      if (SKIP[tag] || tag === 'RT' || cls.contains('fl-code-copy') || cls.contains('block-id') || cls.contains('callout-icon') || cls.contains('pdf-embed-open') || cls.contains('footnote-backref')) return;
      if (cls.contains('math') || cls.contains('katex') || cls.contains('katex-display')) { if (!unseen(el)) this.math(el, cls.contains('math-display') || cls.contains('math-block') || cls.contains('katex-display'), f); return; }
      if (cls.contains('footnote-ref')) { this.note(el, ctx, f); return; }
      if (tag === 'BR') { this.buf.push({ t: 'br', f: f }); return; }
      if (tag === 'AUDIO' || tag === 'VIDEO') { t = (el.getAttribute('title') || el.getAttribute('src') || '').split('/').pop(); this.buf.push({ t: 'text', s: '[' + (tag === 'AUDIO' ? '소리' : '영상') + (t ? ': ' + t : '') + ']', f: mix(f, { color: '6B7280' }) }); return; }
      if (cls.contains('fl-figure')) {          // 설명이 달린 그림은 가운데에, 설명은 그 아랫줄에
        var im = el.querySelector('img'), cap = el.querySelector('.fl-figcaption'), fp = im && doc.picture(im);
        if (fp) { this.buf.push({ t: 'pic', pic: fp, own: true, cap: cap ? cap.textContent.trim() : '', f: f }); return; }
      }
      if (tag === 'IMG') {
        var pic = doc.picture(el), alt = el.getAttribute('alt');
        if (pic) { this.buf.push({ t: 'pic', pic: pic, f: f }); return; }
        doc.stats.missing++;
        this.buf.push({ t: 'text', s: '[그림' + (alt ? ': ' + alt : '') + ']', f: mix(f, { color: '6B7280' }) });
        return;
      }
      if (tag === 'INPUT') { if (el.getAttribute('type') === 'checkbox') this.buf.push({ t: 'check', on: el.hasAttribute('checked'), f: f }); return; }
      if (tag === 'RUBY') { this.ruby(el, ctx, f); return; }
      if (tag === 'SMALL' && el.closest('.fl-timetable') && this.buf.length) this.buf.push({ t: 'br', f: f });
      var g = this.look(el, tag, cls, f);
      if (tag === 'A') {
        if (el._flAnchor) g = mix(g, { rs: 'Hyperlink', link: { anchor: el._flAnchor } });
        else if (cls.contains('tag')) g = mix(g, { color: '1F7A55' });
        else if (!cls.contains('internal-link')) { var url = safeUrl(el.getAttribute('href') || ''); if (url) g = mix(g, { rs: 'Hyperlink', link: { url: url } }); }
      }
      each(el.childNodes, function (c) {
        if (c.nodeType === 1 && BLOCK[c.tagName]) { self.flush(ctx); self.block(c, mix(ctx, { fmt: g })); } else self.inline(c, ctx, g);
      });
    },
    // 글자 서식: 태그와 style (HTML 을 그대로 쓴 글). f.base: 그 자리의 글자 크기 (제목 · 표 · 각주)
    look: function (el, tag, cls, f) {
      var g = {}, st = el.style, v, now = f.size || f.base || this.BASE;
      switch (tag) {
        case 'STRONG': case 'B': g.b = 1; break;
        case 'EM': case 'I': case 'CITE': case 'DFN': case 'VAR': g.i = 1; break;
        case 'U': case 'INS': g.u = 1; break;
        case 'S': case 'DEL': case 'STRIKE': g.s = 1; break;
        case 'SUP': g.va = 'superscript'; break;
        case 'SUB': g.va = 'subscript'; break;
        case 'CODE': case 'SAMP': case 'TT': if (!f.code) { g.rs = 'InlineCode'; g.code = 1; } break;
        case 'KBD': if (!el.querySelector('kbd')) { g.rs = 'InlineCode'; g.box = 1; g.code = 1; } break;
        case 'MARK': g.shade = markColor(el); break;
        case 'SMALL': g.size = Math.round(now * 0.85); break;
        case 'BIG': g.size = Math.round(now * 1.2); break;
        case 'FONT': v = cssHex(el.getAttribute('color')); if (v) g.color = v; break;
      }
      if (st && st.length) {
        if ((v = cssHex(st.color))) g.color = v;
        if (!cls.contains('hl-custom') && (v = cssHex(st.backgroundColor))) g.shade = v;
        if (/^(bold|[6-9]00)$/.test(st.fontWeight)) g.b = 1; else if (st.fontWeight === 'normal') g.b = 0;
        if (st.fontStyle === 'italic') g.i = 1;
        if (/underline/.test(st.textDecoration || st.textDecorationLine)) g.u = 1;
        if (/line-through/.test(st.textDecoration || st.textDecorationLine)) g.s = 1;
        v = /^([\d.]+)(px|pt|em|rem|%)$/.exec(st.fontSize || '');
        if (v) g.size = Math.max(8, Math.min(200, Math.round({ px: 1.5, pt: 2, em: now, rem: this.BASE, '%': now / 100 }[v[2]] * v[1])));
      }
      return mix(f, g);
    },
    // 각주: 그 문서의 각주로. 다시 가리키는 것은 번호만, 각주 안의 각주(Word · 한글에 없다)는 괄호 글로
    note: function (el, ctx, f) {
      var doc = this.doc, a = el.querySelector('a'), id = a ? (a.getAttribute('href') || '').slice(1) : '', scope = el.closest('.markdown-embed-content'), li = null;
      each((scope || doc.body).querySelectorAll('li.footnote-item'), function (n) { if (!li && n.id === id && n.closest('.markdown-embed-content') === scope) li = n; });
      if (!li) { this.buf.push({ t: 'text', s: el.textContent, f: mix(f, { va: 'superscript' }) }); return; }
      if (li._flNote) { this.buf.push({ t: 'again', id: li._flNote, f: f }); return; }
      if (ctx.inNote) { this.buf.push({ t: 'text', s: ' (' + li.textContent.replace(/↩\uFE0E?/g, '').trim() + ')', f: f }); return; }
      var n = li._flNote = doc.notes.length + 1, nctx = { left: 0, width: this.W, fmt: { base: this.sizeOf('FootnoteText') }, p: { style: 'FootnoteText' }, inNote: true };
      doc.notes.push('');
      // 첫 문단은 번호와 같은 줄에
      doc.notes[n - 1] = this.noteBody(n, function (sub) {
        each(li.childNodes, function (c) {
          if (c.nodeType === 1 && c.tagName === 'P') { each(c.childNodes, function (k) { sub.inline(k, nctx, nctx.fmt); }); sub.flush(nctx); }
          else if (c.nodeType === 1 && BLOCK[c.tagName]) { sub.flush(nctx, !sub.out.length); sub.block(c, nctx); } else sub.inline(c, nctx, nctx.fmt);
        });
        sub.flush(nctx, !sub.out.length);
      });
      this.buf.push({ t: 'note', id: n, f: f, mark: li.querySelectorAll('.footnote-backref').length > 1 });
    },
    // {漢字|かんじ} → 윗주(Word) · 덧말(한글). 겹친 루비(와 아래쪽을 적을 수 없는 형식의 아래쪽 읽기)는 바탕(읽기) 로
    ruby: function (el, ctx, f) {
      var self = this, kids = Array.prototype.filter.call(el.childNodes, function (c) { return c.nodeName !== 'RP' && (c.nodeType === 1 || c.nodeType === 3 && c.nodeValue.trim()); }), under = has(el, 'ruby-under');
      var plain = (this.rubyUnder || !under) && !el.querySelector('ruby, img, .math, .footnote-ref') && kids.length > 1 && kids[kids.length - 1].nodeName === 'RT';
      if (plain) {
        var base = [], keep = this.buf;
        kids.forEach(function (c) {
          if (c.nodeName !== 'RT') { self.buf = []; self.inline(c, ctx, f); base = base.concat(self.buf.filter(function (b) { return b.t === 'text'; })); self.buf = keep; return; }
          if (base.length) self.buf.push({ t: 'ruby', base: base, rt: c.textContent.trim(), f: f, under: under });
          base = [];
        });
        return;
      }
      var rest = [], after = false;
      kids.forEach(function (c) {
        if (c.nodeName === 'RT') { if (after) self.buf.push({ t: 'text', s: '(' + c.textContent + ')', f: f }); else rest.push(c.textContent); after = false; return; }
        self.inline(c, ctx, f); after = c.nodeName === 'RUBY';
      });
      // 글자마다 읽기는 이어 붙인다 (螢石(형석)), 로마자는 띄운다 (Tō kyō)
      if (rest.length) this.buf.push({ t: 'text', s: '(' + rest.join(rest.every(function (r) { return /^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+$/.test(r); }) ? '' : ' ') + ')', f: f });
    },
    // 모은 글을 문단으로 (가운데 수식 · 한 줄을 혼자 쓰는 그림은 따로 한 문단). force: 빈 문단이라도 낸다
    flush: function (ctx, force) {
      var items = this.buf, self = this, parts = [], cur = [];
      this.buf = [];
      // 이어진 빈칸은 하나로, 줄바꿈 앞뒤와 문단 앞뒤의 빈칸은 없앤다 (화면에서처럼)
      var open = true;
      items.forEach(function (it) {
        if (it.t === 'text') { if (open) it.s = it.s.replace(/^ +/, ''); if (it.s) open = / $/.test(it.s); } else open = it.t === 'br' || !!it.own || it.lead || it.t === 'check';
      });
      for (var i = items.length - 1, end = true; i >= 0; i--) {
        if (items[i].t === 'text') { if (end) items[i].s = items[i].s.replace(/ +$/, ''); if (items[i].s) end = false; } else end = items[i].t === 'br' || !!items[i].own;
      }
      items = items.filter(function (it) { return it.t !== 'text' || it.s; });
      items.forEach(function (it, k) {
        var alone = it.own || it.t === 'pic' && (!items[k - 1] || items[k - 1].t === 'br' || items[k - 1].own) && (!items[k + 1] || items[k + 1].t === 'br' || items[k + 1].own);
        if (alone) { parts.push(cur, [it]); cur = []; it.own = true; } else cur.push(it);
      });
      parts.push(cur);
      var done = false;
      parts.forEach(function (p, at) {
        while (at > 0 && p.length && p[0].t === 'br') p.shift();                  // 따로 문단이 된 것 옆의 줄바꿈은 빈 줄이 되므로 뺀다
        while (p.length && p[p.length - 1].t === 'br') p.pop();
        if (!p.length) return;
        if (p[0].own && p[0].t === 'pic') self.figure(ctx, p[0]);
        else if (p[0].own && p[0].label && !(ctx.p && ctx.p.num) && !ctx.inNote && !(ctx.p && ctx.p.style === 'TableText')) self.numbered(ctx, p[0]);
        else self.para(ctx, p, p[0].own && p[0].t === 'eq');
        if (ctx.p && ctx.p.num) ctx = mix(ctx, { p: mix(ctx.p, { num: null, hang: 0 }) });      // 글머리는 첫 문단에만
        done = true;
      });
      if (force && !done) this.para(ctx, []);
    },
    figure: function (ctx, it) {
      var p = ctx.p || {}, mid = ctx.level || !it.cap ? null : 'center', keep = mix(p, { num: p.num, line: 240, before: p.before, keep: it.cap ? 1 : p.keep });
      if (it.cap) keep.after = 40;
      if (p.style === 'FootnoteText' || p.style === 'TableText') keep.style = p.style;
      keep.jc = p.jc || mid;
      this.para(mix(ctx, { p: keep }), [it]);
      if (it.cap) this.para(mix(ctx, { p: { style: 'Caption', left: p.left, jc: p.jc || mid || 'left', after: p.after } }), [{ t: 'text', s: it.cap, f: {} }]);
    },
    blocks: function (el, ctx) {
      var self = this;
      each(el.childNodes, function (c) { if (c.nodeType === 1 && BLOCK[c.tagName]) { self.flush(ctx); self.block(c, ctx); } else self.inline(c, ctx, ctx.fmt); });
      this.flush(ctx);
    },
    block: function (el, ctx) {
      var tag = el.tagName, cls = el.classList, self = this, p = ctx.p || {}, st = el.style, jc = (/^(left|center|right|justify)$/.exec((st && st.textAlign) || el.getAttribute('align') || (tag === 'CENTER' ? 'center' : '')) || [])[1];
      this.flush(ctx);
      if (SKIP[tag] || cls.contains('footnotes') || cls.contains('footnotes-sep')) return;
      if (jc && tag !== 'TABLE' && tag !== 'TD' && tag !== 'TH') { ctx = mix(ctx, { p: p = mix(p, { jc: jc === 'justify' ? 'both' : jc }) }); }
      if (/^H[1-6]$/.test(tag)) {
        var at = this.out.length;
        this.blocks(el, mix(ctx, { fmt: { base: this.sizeOf('Heading' + tag[1]) }, p: { style: 'Heading' + tag[1], left: p.left, hang: p.hang, num: p.num, jc: p.jc } }));
        if (el._flMark && this.out[at]) this.out[at].mark = el._flMark;
        return;
      }
      if (cls.contains('math-block') || cls.contains('math-display')) { this.inline(el, ctx, ctx.fmt); this.flush(ctx); return; }
      if (tag === 'HR') { this.out.push({ p: { style: 'HorizontalLine', left: p.left }, xml: '' }); return; }
      if (tag === 'PRE' || cls.contains('fl-code')) { this.code(el, ctx); return; }
      if (tag === 'TABLE') { this.table(el, ctx); return; }
      if (tag === 'UL' || tag === 'OL') { this.list(el, ctx); return; }
      if (tag === 'BLOCKQUOTE') { this.quote(el, ctx); return; }
      if (cls.contains('callout')) { this.callout(el, ctx); return; }
      if (cls.contains('markdown-embed')) {
        this.box(ctx, { bar: '8FC7AE' }, function (b, c) {
          each(el.children, function (k) { b.blocks(k, has(k, 'markdown-embed-title') ? mix(c, { fmt: { b: 1, color: '5C6370' }, p: mix(c.p, { after: 60, keep: 1 }) }) : c); });
        });
        return;
      }
      if (cls.contains('fl-graph') || cls.contains('fl-mermaid')) { this.blocks(el, mix(ctx, { p: mix(p, { jc: ctx.level ? null : 'center' }) })); return; }
      if (tag === 'DETAILS') { each(el.childNodes, function (c) { if (c.nodeName === 'SUMMARY') self.blocks(c, mix(ctx, { fmt: mix(ctx.fmt, { b: 1 }), p: mix(p, { keep: 1 }) })); else if (c.nodeType === 1 && BLOCK[c.tagName]) { self.flush(ctx); self.block(c, ctx); } else self.inline(c, ctx, ctx.fmt); }); this.flush(ctx); return; }
      if (cls.contains('fl-prop-grid')) { this.props(el, ctx); return; }
      if (tag === 'DT') { this.blocks(el, mix(ctx, { fmt: mix(ctx.fmt, { b: 1 }), p: mix(p, { after: 20, keep: 1 }) })); return; }
      if (tag === 'DD') { this.blocks(el, mix(ctx, { p: mix(p, { left: (p.left || 0) + 400 }) })); return; }
      var g = this.look(el, tag, cls, ctx.fmt);
      if (tag === 'FIGCAPTION') { this.blocks(el, mix(ctx, { p: { style: 'Caption', left: p.left, jc: p.jc || 'center' } })); return; }
      this.blocks(el, mix(ctx, { fmt: g }));
    },
    // 노트 속성 (이름 | 값)
    props: function (el, ctx) {
      var rows = [], self = this;
      each(el.children, function (c) { if (has(c, 'fl-prop-key')) rows.push([c, null]); else if (rows.length) rows[rows.length - 1][1] = c; });
      rows.forEach(function (r) { self.buf.push({ t: 'text', s: r[0].textContent.trim() + ': ', f: mix(ctx.fmt, { color: '6B7280' }) }); if (r[1]) each(r[1].childNodes, function (k, i) { if (i) self.buf.push({ t: 'text', s: ' ', f: ctx.fmt }); self.inline(k, ctx, ctx.fmt); }); self.flush(mix(ctx, { p: mix(ctx.p, { after: 20 }) })); });
      this.gap(ctx);
    },
    // 목록처럼 촘촘한 것이 끝나면 다음 글과 띄운다
    gap: function (ctx) { var last = this.out[this.out.length - 1]; if (last && last.p && !ctx.level) last.p = mix(last.p, { after: ctx.after == null ? 120 : ctx.after }); },
    // 글 문단만 있는 인용은 왼쪽 선이 있는 문단으로, 목록 · 표 · 겹친 인용이 들었으면 상자로
    quote: function (el, ctx) {
      var self = this, p = ctx.p || {}, simple = !p.num && p.style !== 'TableText' && Array.prototype.every.call(el.children, function (c) { return c.tagName === 'P' && !c.querySelector('.fl-figure, .math-display'); });
      if (!simple) { this.box(ctx, { bar: 'C4C9D1', fmt: { color: '4B5563' } }, function (b, c) { b.blocks(el, c); }); return; }
      var qc = mix(ctx, { p: { style: 'Quote', left: (p.left || 0) + 240, after: 60 }, width: ctx.width });
      each(el.childNodes, function (c) { if (c.nodeType === 1) self.blocks(c, qc); else self.inline(c, qc, qc.fmt); });
      this.flush(qc);
      var last = this.out[this.out.length - 1]; if (last && last.p && last.p.style === 'Quote') last.p = mix(last.p, { after: 140 });
    },
    callout: function (el, ctx) {
      var c = /--callout-color:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(el.getAttribute('style') || '') || [0, 2, 122, 255], title = null, body = null;
      each(el.children, function (k) { if (has(k, 'callout-title')) title = k; else if (has(k, 'callout-content')) body = k; });
      this.box(ctx, { bar: rgbHex(+c[1], +c[2], +c[3]), fill: rgbHex(+c[1], +c[2], +c[3], 0.09) }, function (b, cc) {
        // 제목 글자는 흰 종이에서 읽히게 조금 어둡게
        if (title) b.blocks(title, mix(cc, { fmt: { b: 1, color: rgbHex(c[1] * 0.78, c[2] * 0.78, c[3] * 0.78) }, p: mix(cc.p, { keep: body && body.textContent.trim() ? 1 : 0, after: 60 }) }));
        if (body) b.blocks(body, cc);
      });
    },
    list: function (el, ctx) {
      var self = this, ordered = el.tagName === 'OL', p = ctx.p || {}, start = parseInt(el.getAttribute('start'), 10), lvl = Math.min(8, ctx.level || 0);
      if (!(start >= 0)) start = 1;
      var items = Array.prototype.filter.call(el.children, function (c) { return c.tagName === 'LI'; });
      var kind = { ordered: ordered, kind: el.getAttribute('type'), lvl: lvl, start: start, digits: String(start + items.length - 1).length, p: p, fmt: ctx.fmt };
      var hang = this.hang(kind), left = (p.left || 0) + hang + (ctx.level ? 0 : this.LIST), mark = this.listMark(kind);
      items.forEach(function (li) {
        var box = null, n = li.firstElementChild;
        if (n && (n.tagName === 'INPUT' || n.tagName === 'P' && (n = n.firstElementChild) && n.tagName === 'INPUT') && n.getAttribute('type') === 'checkbox') box = n;
        var loose = !!li.querySelector(':scope > p') && items.length > 1, after = loose ? 80 : 30;
        var c = mix(ctx, { level: (ctx.level || 0) + 1, p: mix(p.style === 'TableText' || p.style === 'FootnoteText' ? { style: p.style } : {}, { left: left, hang: hang, after: after, num: box ? null : mark }) });
        var at = self.out.length, more = mix(c.p, { num: null, hang: 0 });
        var first = function () { return self.out.length === at; };
        if (box) { self.buf.push({ t: 'check', on: box.hasAttribute('checked'), f: {} }, { t: 'tab', lead: true, f: {} }); }
        each(li.childNodes, function (k) {
          if (k === box) return;
          if (k.nodeType === 1 && BLOCK[k.tagName]) {
            self.flush(c); if (!first()) c.p = more;
            if (k.tagName === 'P' || k.tagName === 'DIV' && !k.className) { each(k.childNodes, function (m) { if (m !== box) self.inline(m, c, ctx.fmt); }); self.flush(c); if (!first()) c.p = more; return; }
            if (first() && has(k, 'math-block')) { self.inline(k, c, ctx.fmt); self.flush(c); c.p = more; return; }      // 수식은 글머리 옆에
            if (first() && !/^H[1-6]$/.test(k.tagName)) { self.para(c, []); c.p = more; }               // 글머리만 있는 첫 줄
            self.block(k, c);
            if (!first()) c.p = more;
          } else self.inline(k, c, ctx.fmt);
        });
        self.flush(c, first());
      });
      this.gap(ctx);
    },
    // 글머리 옆에 둘 수 없는 것(코드 · 표 · 상자) 앞에는 글머리만 있는 줄을 둔다
    unbullet: function (ctx) {
      if (!(ctx.p && ctx.p.num)) return;
      this.para(ctx, []); ctx.p = mix(ctx.p, { num: null, hang: 0 });
    },
    code: function (el, ctx) {
      this.unbullet(ctx);
      var pre = el.tagName === 'PRE' ? el : el.querySelector('pre'), label = el.querySelector('.fl-code-lang'), p = ctx.p || {}, self = this, rows = [[]];
      (function walk(n, f) {          // 구문 강조 색을 살려 줄마다 나눈다
        if (n.nodeType === 3) { n.nodeValue.replace(/\r/g, '').split('\n').forEach(function (s, i) { if (i) rows.push([]); if (s) rows[rows.length - 1].push({ t: 'text', s: s.replace(/\t/g, '    '), f: f }); }); return; }
        if (n.nodeType !== 1) return;
        var k = /\btok-([\w]+)/.exec(n.className || ''), g = k && TOK[k[1]] ? mix(f, { color: TOK[k[1]] }) : f;
        each(n.childNodes, function (c) { walk(c, g); });
      })(pre || el, {});
      if (rows.length > 1 && !rows[rows.length - 1].length) rows.pop();
      var cc = mix(ctx, { p: { style: 'CodeBlock', left: (p.left || 0) + 120 } });
      if (label && label.textContent.trim()) this.para(mix(cc, { p: mix(cc.p, { keep: 1 }) }), [{ t: 'text', s: label.textContent.trim(), f: { color: '8A8F98', size: 16, label: 1 } }]);
      rows.forEach(function (r) { self.para(cc, r); });
      this.spacer();
    },
    table: function (el, ctx) {
      this.unbullet(ctx);
      var self = this, p = ctx.p || {}, left = p.left || 0, avail = Math.max(1000, (ctx.width || this.W) - left), tt = !!el.closest('.fl-timetable'), MAX = this.COLS, pad = 2 * this.PAD, em = this.sizeOf('TableText') * 10;
      var rows = Array.prototype.filter.call(el.querySelectorAll('tr'), function (tr) { return tr.closest('table') === el; }), at = [], cols = 0, list = [];
      var capEl = Array.prototype.filter.call(el.children, function (c) { return c.tagName === 'CAPTION'; })[0];
      if (capEl) this.para(mix(ctx, { p: { style: 'Caption', left: left, jc: 'left', keep: 1, after: 60 } }), [{ t: 'text', s: capEl.textContent.trim(), f: {} }]);
      rows.forEach(function (tr, r) {
        var c = 0, row = at[r] = at[r] || [];
        each(tr.children, function (td) {
          if (td.tagName !== 'TD' && td.tagName !== 'TH') return;
          while (row[c]) c++;
          if (c >= MAX) { var end = row[MAX - 1]; if (end && end.r === r) end.tds.push(td); return; }      // 열 수가 넘치면 마지막 칸에 잇는다
          var cs = Math.min(MAX - c, Math.max(1, parseInt(td.getAttribute('colspan'), 10) || 1)), rs = Math.min(rows.length - r, Math.max(1, parseInt(td.getAttribute('rowspan'), 10) || 1));
          var it = { r: r, c: c, cs: cs, rs: rs, tds: [td] };
          for (var i = 0; i < rs; i++) { at[r + i] = at[r + i] || []; for (var j = 0; j < cs; j++) { if (at[r + i][c + j]) { if (!i) it.cs = cs = j; else it.rs = rs = i; break; } at[r + i][c + j] = it; } }
          list.push(it); c += cs; cols = Math.max(cols, c);
        });
      });
      if (!cols) return;
      var want = [], least = [], i;
      for (i = 0; i < cols; i++) { want[i] = 460; least[i] = 460; }
      list.forEach(function (it) { it.ex = extent(it.tds[0], em, self.MATH); var a = it.ex.max * em * 1.0865 + pad + 40, b = Math.max(Math.min(it.ex.min * em * 1.025 + pad, avail / 2), it.ex.fix * em + pad); if (it.cs === 1) { want[it.c] = Math.max(want[it.c], a); least[it.c] = Math.max(least[it.c], b); } });
      list.forEach(function (it) { if (it.cs < 2) return; var sum = 0, k; for (k = 0; k < it.cs; k++) sum += want[it.c + k]; var more = (it.ex.max * em * 1.025 + pad - sum) / it.cs; if (more > 0) for (k = 0; k < it.cs; k++) want[it.c + k] += more; });
      var ws;
      if (tt) { var w0 = Math.min(avail * 0.25, want[0]); ws = want.map(function (v, k) { return Math.floor(k ? (avail - w0) / (cols - 1 || 1) : w0); }); } else ws = colWidths(want, least, avail);
      var heads = 0;
      while (heads < rows.length - 1 && rows[heads].parentNode.nodeName === 'THEAD') heads++;
      // 칸마다의 바탕색 · 정렬 · 너비, 모자란 칸은 빈칸으로
      for (var r = 0; r < rows.length; r++) {
        for (var c = 0; c < cols; c++) {
          var it = at[r][c] = at[r][c] || { r: r, c: c, cs: 1, rs: 1, tds: [] }, td = it.tds[0];
          if (it.r !== r || it.c !== c) continue;
          var head = it.head = !!td && td.tagName === 'TH', col = td && /--tt-color:\s*([^;]+)/.exec(td.getAttribute('style') || '');
          for (it.w = 0, i = 0; i < it.cs; i++) it.w += ws[c + i];
          it.fill = td ? cssHex(col ? col[1].trim() : td.style.backgroundColor || td.getAttribute('bgcolor')) || (head && !tt ? 'EEF0F3' : '') : '';
          it.jc = td && (/^(left|center|right)$/.exec(td.style.textAlign || td.getAttribute('align') || '') || [])[1] || (head || tt ? 'center' : null);
          if (it.jc === 'left') it.jc = null;
        }
      }
      this.grid(ctx, {
        at: at, rows: rows.length, cols: cols, ws: ws, heads: heads, tt: tt, left: left, jc: p.jc,
        // 칸 하나의 글 → 채운 Builder
        fill: function (it) {
          var sub = self.sub(), base = self.sizeOf('TableText');
          it.tds.forEach(function (d) {
            var f = self.look(d, d.tagName, d.classList, it.head ? { b: 1, base: base } : { base: base });
            if (f.shade) f = mix(f, { shade: '' });                // 칸의 바탕색은 칸에 칠한다
            sub.blocks(d, { left: 0, width: it.w - pad, fmt: f, p: { style: 'TableText', jc: it.jc }, after: 0, inNote: ctx.inNote, inCell: true });
          });
          return sub;
        }
      });
    }
  };
  // 형식마다의 Builder: 뼈대를 물려받고 적는 법을 채운다
  function extend(own) {
    function B(doc) { Builder.call(this, doc); }
    B.prototype = mix(Builder.prototype, own);
    B.prototype.constructor = B;
    return B;
  }

  root.FluoriteDocBuild = { Doc: Doc, extend: extend, esc: esc, mix: mix, each: each, has: has, rgbHex: rgbHex, textEm: textEm, colWidths: colWidths, PX: PX };
})(typeof window !== 'undefined' ? window : this);
