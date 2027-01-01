/*
 * Fluorite – Word 문서(.docx) 만들기
 *
 * 내보내기용 HTML(js/syntax.js 가 만든 것)을 읽어 WordprocessingML 로 적고 ZIP 으로 묶는다.
 * 앱 안에서 바로 만들므로 Windows · Android · 브라우저 모두에서 쓴다.
 *  - 수식은 Word 수식 개체(js/omml.js), 각주는 Word 각주, {漢字|かんじ} 는 Word 윗주, 할 일은 누를 수 있는 확인란
 *  - 콜아웃 · 겹친 인용 · 임베드는 왼쪽에 굵은 선이 있는 한 칸짜리 표, 코드는 바탕을 깐 문단
 *  - 요소의 차례는 스키마(ISO 29500)를 따른다 – 차례가 어긋나면 Word 가 “읽을 수 없는 내용” 이라며 열지 않는다
 * 단위: 길이 twip(1/20 pt), 글자 크기 half-point, 그림 EMU
 */
(function (root) {
  'use strict';

  var PAGE_W = 11906, PAGE_H = 16838, MARGIN = 1440;              // A4, 여백 2.54 cm
  var TEXT_W = PAGE_W - 2 * MARGIN, TEXT_H = PAGE_H - 2 * MARGIN;
  var PX = 15, EMU = 635;                                         // 1px = 15 twip, 1 twip = 635 EMU
  var CELL_PAD = 108, BAR_PAD = 200, MAX_COLS = 63;               // Word 표는 63열까지
  var FONT = 'Malgun Gothic', MONO = 'Consolas';
  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var NS = ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + REL + '"' +
    ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"' +
    ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"' +
    ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"';

  function set(s) { var o = {}; s.split(' ').forEach(function (k) { o[k] = 1; }); return o; }
  var BLOCK = set('P DIV H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE TABLE HR SECTION ARTICLE HEADER FOOTER ASIDE NAV FIGURE FIGCAPTION DETAILS SUMMARY DL DT DD MAIN CENTER ADDRESS THEAD TBODY TFOOT TR TD TH');
  var SKIP = set('SCRIPT STYLE SVG BUTTON TEMPLATE IFRAME RP SELECT TEXTAREA');
  var TOK = { comment: '8A8F98', meta: '8A8F98', keyword: 'B8327A', string: '1F7A3D', number: '6B46C1', escape: '6B46C1', type: '9A6700', 'function': '9A6700', property: '0F766E', operator: 'B42318', tagname: 'B42318', attr: 'B45309' };

  function x(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')      // 짝 없는 서로게이트는 UTF-8 로 적을 때 U+FFFD 가 된다
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function mix(o, extra) { var r = {}, k; for (k in o) r[k] = o[k]; for (k in extra) r[k] = extra[k]; return r; }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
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

  /* ---------- 글자 · 문단 속성 (차례는 CT_RPr · CT_PPrBase) ---------- */
  function rPr(f) {
    var s = '';
    if (f.rs) s += '<w:rStyle w:val="' + f.rs + '"/>';
    if (f.mono) s += '<w:rFonts w:ascii="' + MONO + '" w:hAnsi="' + MONO + '" w:cs="' + MONO + '"/>';
    if (f.b != null) s += f.b ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>';
    if (f.i != null) s += f.i ? '<w:i/><w:iCs/>' : '<w:i w:val="0"/><w:iCs w:val="0"/>';
    if (f.s) s += '<w:strike/>';
    if (f.color) s += '<w:color w:val="' + f.color + '"/>';
    if (f.size) s += '<w:sz w:val="' + f.size + '"/><w:szCs w:val="' + f.size + '"/>';
    if (f.u) s += '<w:u w:val="single"/>';
    if (f.box) s += '<w:bdr w:val="single" w:sz="4" w:space="0" w:color="C4C9D1"/>';
    if (f.shade) s += '<w:shd w:val="clear" w:color="auto" w:fill="' + f.shade + '"/>';
    if (f.va) s += '<w:vertAlign w:val="' + f.va + '"/>';
    return s ? '<w:rPr>' + s + '</w:rPr>' : '';
  }
  function edge(name, sz, color, space) { return '<w:' + name + ' w:val="single" w:sz="' + sz + '" w:space="' + (space || 0) + '" w:color="' + color + '"/>'; }
  function pPr(p) {
    var s = '';
    if (p.style) s += '<w:pStyle w:val="' + p.style + '"/>';
    if (p.keep) s += '<w:keepNext/>';
    if (p.num) s += '<w:numPr><w:ilvl w:val="' + p.num.lvl + '"/><w:numId w:val="' + p.num.id + '"/></w:numPr>';
    if (p.before != null || p.after != null || p.line != null) {
      s += '<w:spacing' + (p.before != null ? ' w:before="' + p.before + '"' : '') + (p.after != null ? ' w:after="' + p.after + '"' : '') +
        (p.line != null ? ' w:line="' + p.line + '" w:lineRule="' + (p.exact ? 'exact' : 'auto') + '"' : '') + '/>';
    }
    if (p.left || p.hang) s += '<w:ind w:left="' + (p.left || 0) + '"' + (p.hang ? ' w:hanging="' + p.hang + '"' : '') + '/>';
    if (p.jc) s += '<w:jc w:val="' + p.jc + '"/>';
    return s ? '<w:pPr>' + s + '</w:pPr>' : '';
  }

  /* ---------- 문서 전체: 관계 · 그림 · 번호 · 각주 ---------- */
  function Doc(pictures) {
    this.sources = pictures || []; this.media = []; this.mediaOf = {};
    this.rels = { document: [], footnotes: [] }; this.part = 'document';
    this.nums = ['<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'];
    this.notes = []; this.id = 1; this.eqNo = { n: 0 };
    this.stats = { equations: 0, pictures: 0, missing: 0 };
  }
  Doc.prototype.rel = function (type, target, external) {
    var list = this.rels[this.part];
    for (var i = 0; i < list.length; i++) if (list[i].target === target && list[i].type === type) return 'rId' + list[i].n;
    var n = list.length + 10;
    list.push({ n: n, type: type, target: target, external: external });
    return 'rId' + n;
  };
  // 번호 목록마다 새 번호로 시작한다 (같은 정의를 쓰면 앞 목록에 이어 센다)
  Doc.prototype.ordered = function (kind, lvl, start) {
    var id = this.nums.length + 1;
    this.nums.push('<w:num w:numId="' + id + '"><w:abstractNumId w:val="' + ({ a: 2, A: 3, i: 4, I: 5 }[kind] || 1) + '"/><w:lvlOverride w:ilvl="' + lvl + '"><w:startOverride w:val="' + start + '"/></w:lvlOverride></w:num>');
    return id;
  };
  Doc.prototype.picture = function (el) {
    var key = el.getAttribute('data-pic'), src = key != null && this.sources[+key];
    if (!src) return null;
    if (!this.mediaOf[key]) { this.mediaOf[key] = 'image' + (this.media.length + 1) + '.' + src.ext; this.media.push({ name: this.mediaOf[key], data: src.data, ext: src.ext }); }
    var w = parseFloat(el.getAttribute('width')), h = parseFloat(el.getAttribute('height'));
    if (!(w > 0)) w = h > 0 ? h * src.w / src.h : src.w;
    if (!(h > 0)) h = w * src.h / src.w;
    return { name: this.mediaOf[key], w: w, h: h, alt: el.getAttribute('alt') || '' };
  };
  Doc.prototype.drawing = function (pic, room) {
    var w = pic.w * PX, h = pic.h * PX, k = Math.min(1, Math.max(room, 300) / w, (TEXT_H - 700) / h), id = this.id++;
    w = Math.max(1, Math.round(w * k * EMU)); h = Math.max(1, Math.round(h * k * EMU));
    this.stats.pictures++;
    return '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + w + '" cy="' + h + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/>' +
      '<wp:docPr id="' + id + '" name="그림 ' + id + '"' + (pic.alt ? ' descr="' + x(pic.alt) + '"' : '') + '/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + pic.name + '"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + this.rel('image', 'media/' + pic.name) + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  };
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
  function textEm(s) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i], k = s.charCodeAt(i);
      if (k >= 0xDC00 && k <= 0xDFFF) continue;
      w += WIDE.test(c) || k >= 0xD800 && k <= 0xDBFF ? 1 : /[ilj.,:;'|!()[\] ]/.test(c) ? 0.33 : /[MWmw@%]/.test(c) ? 0.9 : 0.58;
    }
    return w;
  }
  // 칸 안에서 가장 긴 줄과, 나눌 수 없는 가장 긴 낱말 (em)
  function extent(td) {
    var max = 0, min = 0, line = 0, word = 0;
    var add = function (w) { line += w; word += w; if (line > max) max = line; if (word > min) min = word; };
    var brk = function () { line = word = 0; };
    (function walk(n, pad) {
      if (n.nodeType === 3) {
        n.nodeValue.replace(/[\t\n\r ]+/g, ' ').split(/( )/).forEach(function (p) { if (p === ' ') { word = 0; if (line) line += 0.33; } else if (p) add(textEm(p)); });
        return;
      }
      if (n.nodeType !== 1 || SKIP[n.tagName.toUpperCase()] || n.tagName === 'RT') return;
      var cls = n.classList, px;
      if (cls.contains('katex')) { var k = n.querySelector('.katex-html'); word = 0; add(Math.max(1, textEm((k || n).textContent.replace(/[\u200b\s]/g, '')) * 1.1)); return; }
      if (n.tagName === 'IMG') { px = parseFloat(n.getAttribute('width')) || 0; word = 0; add(Math.max(1, (px || +n.getAttribute('data-w') || 100) * PX / 200)); return; }
      if (n.tagName === 'BR') { brk(); return; }
      var b = BLOCK[n.tagName] || n.tagName === 'SMALL' && n.closest('.fl-timetable');
      if (b) brk();
      if (n.tagName === 'LI') { line = pad = (pad || 0) + 1.6; }
      each(n.childNodes, function (c) { walk(c, pad); });
      if (b) brk();
    })(td, 0);
    return { max: max, min: min };
  }
  // 열 너비: 글이 짧으면 글만큼만, 종이보다 넓으면 짧은 열은 그대로 두고 긴 열끼리 나눈다
  function colWidths(want, least, avail) {
    var n = want.length, out = want.slice(), sum = want.reduce(function (t, v) { return t + v; }, 0);
    if (sum <= avail) return out.map(Math.round);
    var open = want.map(function (v, i) { return i; }), rest = avail;
    for (var again = true; again && open.length;) {
      again = false;
      var fair = rest / open.length;
      open = open.filter(function (i) { if (want[i] > fair) return true; rest -= want[i]; again = true; return false; });
    }
    var root2 = open.map(function (i) { return Math.sqrt(want[i]); }), t2 = root2.reduce(function (t, v) { return t + v; }, 0);
    open.forEach(function (i, k) { out[i] = rest * root2[k] / t2; });
    // 긴 낱말이 칸보다 넓으면 여유 있는 열에서 조금씩 가져온다
    for (var i = 0; i < n; i++) {
      var need = Math.min(least[i], avail / 2) - out[i];
      for (var j = 0; need > 1 && j < n; j++) { var spare = Math.min(need, Math.max(0, (out[j] - Math.max(least[j], 600)) / 2)); if (j !== i && spare > 0) { out[j] -= spare; out[i] += spare; need -= spare; } }
    }
    return out.map(Math.floor);
  }

  /* ---------- HTML → 문단 · 표 ---------- */
  function Builder(doc) { this.doc = doc; this.out = []; this.buf = []; }
  Builder.prototype = {
    inline: function (node, ctx, f) {
      var self = this, doc = this.doc, t;
      if (node.nodeType === 3) { t = node.nodeValue.replace(/[\t\n\r ]+/g, ' '); if (t) this.buf.push({ t: 'text', s: t, f: f }); return; }
      if (node.nodeType !== 1) return;
      var el = node, tag = el.tagName.toUpperCase(), cls = el.classList;
      if (SKIP[tag] || tag === 'RT' || cls.contains('fl-code-copy') || cls.contains('block-id') || cls.contains('callout-icon') || cls.contains('pdf-embed-open') || cls.contains('footnote-backref')) return;
      if (cls.contains('math') || cls.contains('katex') || cls.contains('katex-display')) { this.math(el, cls.contains('math-display') || cls.contains('math-block') || cls.contains('katex-display'), f); return; }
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
    // 글자 서식: 태그와 style (HTML 을 그대로 쓴 글)
    look: function (el, tag, cls, f) {
      var g = {}, st = el.style, v;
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
        case 'SMALL': g.size = Math.round((f.size || 22) * 0.85); break;
        case 'BIG': g.size = Math.round((f.size || 22) * 1.2); break;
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
        if (v) g.size = Math.max(8, Math.min(200, Math.round({ px: 1.5, pt: 2, em: f.size || 22, rem: 22, '%': (f.size || 22) / 100 }[v[2]] * v[1])));
      }
      return mix(f, g);
    },
    math: function (el, display, f) {
      var k = cls(el, 'katex') ? el : el.querySelector('.katex'), eq = null, ann = el.querySelector('annotation');
      try { eq = k && root.FluoriteOmml ? root.FluoriteOmml.equation(k, this.doc.eqNo) : null; } catch (e) { eq = null; }
      if (!eq) { this.buf.push({ t: 'text', s: (ann || el).textContent, f: mix(f, { rs: 'InlineCode' }), own: display }); return; }
      this.doc.stats.equations++;
      this.buf.push({ t: 'eq', xml: eq.xml, label: eq.label, own: display, f: f });
    },
    // 각주: Word 각주로. 다시 가리키는 것은 번호만, 각주 안의 각주(Word 에는 없다)는 괄호 글로
    note: function (el, ctx, f) {
      var doc = this.doc, a = el.querySelector('a'), id = a ? (a.getAttribute('href') || '').slice(1) : '', scope = el.closest('.markdown-embed-content'), li = null;
      each((scope || doc.body).querySelectorAll('li.footnote-item'), function (n) { if (!li && n.id === id && n.closest('.markdown-embed-content') === scope) li = n; });
      if (!li) { this.buf.push({ t: 'text', s: el.textContent, f: mix(f, { va: 'superscript' }) }); return; }
      if (li._flNote) { this.buf.push({ t: 'raw', xml: '<w:fldSimple w:instr=" NOTEREF _FlNote' + li._flNote + ' \\f \\h "><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:t>' + li._flNote + '</w:t></w:r></w:fldSimple>' }); return; }
      if (ctx.inNote) { this.buf.push({ t: 'text', s: ' (' + li.textContent.replace(/↩\uFE0E?/g, '').trim() + ')', f: f }); return; }
      var n = li._flNote = doc.notes.length + 1, part = doc.part, sub = new Builder(doc);
      doc.notes.push('');
      doc.part = 'footnotes';
      sub.buf.push({ t: 'raw', lead: true, xml: '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>' });
      // 첫 문단은 번호와 같은 줄에
      var nctx = { left: 0, width: TEXT_W, fmt: {}, p: { style: 'FootnoteText' }, inNote: true };
      each(li.childNodes, function (c) { if (c.nodeType === 1 && c.tagName === 'P') { each(c.childNodes, function (k) { sub.inline(k, nctx, nctx.fmt); }); sub.flush(nctx); } else if (c.nodeType === 1 && BLOCK[c.tagName]) { if (sub.out.length) sub.flush(nctx); else sub.flush(nctx, true); sub.block(c, nctx); } else sub.inline(c, nctx, nctx.fmt); });
      sub.flush(nctx, !sub.out.length);
      doc.notes[n - 1] = '<w:footnote w:id="' + n + '">' + sub.xml() + '</w:footnote>';
      doc.part = part;
      this.buf.push({ t: 'note', id: n, mark: li.querySelectorAll('.footnote-backref').length > 1 ? doc.id++ : 0 });
    },
    // {漢字|かんじ} → Word 윗주. 아래쪽 읽기 · 겹친 루비는 바탕(읽기) 로
    ruby: function (el, ctx, f) {
      var self = this, kids = Array.prototype.filter.call(el.childNodes, function (c) { return c.nodeName !== 'RP' && (c.nodeType === 1 || c.nodeType === 3 && c.nodeValue.trim()); });
      var plain = !el.classList.contains('ruby-under') && !el.querySelector('ruby, img, .math, .footnote-ref') && kids.length > 1 && kids[kids.length - 1].nodeName === 'RT';
      if (plain) {
        var base = [], keep = this.buf;
        kids.forEach(function (c) {
          if (c.nodeName !== 'RT') { self.buf = []; self.inline(c, ctx, f); base = base.concat(self.buf.filter(function (b) { return b.t === 'text'; })); self.buf = keep; return; }
          if (base.length) self.buf.push({ t: 'ruby', base: base, rt: c.textContent.trim(), f: f });
          base = [];
        });
        return;
      }
      var rest = [], after = false;
      kids.forEach(function (c) {
        if (c.nodeName === 'RT') { if (after) self.buf.push({ t: 'text', s: '(' + c.textContent + ')', f: f }); else rest.push(c.textContent); after = false; return; }
        self.inline(c, ctx, f); after = c.nodeName === 'RUBY';
      });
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
    para: function (ctx, items, display) {
      var doc = this.doc, p = mix(ctx.p || {}, {}), room = (ctx.width || TEXT_W) - (p.left || 0), xml = '', open = null, run = '', last = '';
      if (display && p.num) display = false;             // 목록의 첫 글이 가운데 수식이면 글머리 옆에
      if (display) p = { style: p.style, left: p.left, after: p.after, jc: 'center' };
      var close = function () { if (run) xml += '<w:r>' + last + run + '</w:r>'; run = ''; };
      var link = function (l) {
        if (l === open) return;
        close();
        if (open) xml += '</w:hyperlink>';
        open = l || null;
        if (l) xml += '<w:hyperlink ' + (l.anchor ? 'w:anchor="' + l.anchor + '"' : 'r:id="' + doc.rel('hyperlink', l.url, true) + '"') + ' w:history="1">';
      };
      items.forEach(function (it) {
        var f = it.f || {}, pr;
        link(f.link);
        if (it.t === 'text' || it.t === 'br') {
          pr = rPr(f);
          if (pr !== last) { close(); last = pr; }
          run += it.t === 'br' ? '<w:br/>' : '<w:t xml:space="preserve">' + x(it.s) + '</w:t>';
          return;
        }
        close();
        if (it.t === 'pic') xml += '<w:r>' + doc.drawing(it.pic, room) + '</w:r>';
        else if (it.t === 'eq') {
          var eq = it.label ? it.xml.replace(/<\/m:oMath>$/, '<m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">\u2003\u2003' + x(it.label) + '</m:t></m:r></m:oMath>') : it.xml;
          xml += display ? '<m:oMathPara>' + eq + '</m:oMathPara>' : eq;
        }
        else if (it.t === 'raw') xml += it.xml;
        else if (it.t === 'note') xml += (it.mark ? '<w:bookmarkStart w:id="' + it.mark + '" w:name="_FlNote' + it.id + '"/>' : '') + '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="' + it.id + '"/></w:r>' + (it.mark ? '<w:bookmarkEnd w:id="' + it.mark + '"/>' : '');
        else if (it.t === 'check') xml += checkbox(it.on, doc.id++);
        else if (it.t === 'ruby') xml += ruby(it, ctx);
      });
      close(); link(null); close();
      this.out.push({ p: p, xml: xml });
    },
    // 번호 달린 수식: 선 없는 세 칸 표로 (수식은 가운데, 번호는 오른쪽 끝)
    numbered: function (ctx, it) {
      var left = (ctx.p || {}).left || 0, w = Math.max(1500, (ctx.width || TEXT_W) - left), side = Math.round(Math.max(w * 0.1, textEm(it.label) * 220 + 120)), mid = w - 2 * side;
      var cell = function (cw, inner) { return '<w:tc><w:tcPr><w:tcW w:w="' + cw + '" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>' + inner + '</w:tc>'; };
      this.out.push({ xml: '<w:tbl><w:tblPr><w:tblW w:w="' + w + '" w:type="dxa"/>' + (left ? '<w:tblInd w:w="' + left + '" w:type="dxa"/>' : '') + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="' + side + '"/><w:gridCol w:w="' + mid + '"/><w:gridCol w:w="' + side + '"/></w:tblGrid><w:tr>' + cell(side, '<w:p>' + pPr({ after: 0 }) + '</w:p>') +
        cell(mid, '<w:p>' + pPr({ after: 0, jc: 'center' }) + '<m:oMathPara>' + it.xml + '</m:oMathPara></w:p>') + cell(side, '<w:p>' + pPr({ after: 0, jc: 'right' }) + '<w:r><w:t xml:space="preserve">' + x(it.label) + '</w:t></w:r></w:p>') + '</w:tr></w:tbl>' });
      this.spacer();
    },
    xml: function () {
      return this.out.map(function (b) { return b.p ? '<w:p>' + pPr(b.p) + (b.mark ? '<w:bookmarkStart w:id="' + b.mark[0] + '" w:name="' + b.mark[1] + '"/>' : '') + b.xml + (b.mark ? '<w:bookmarkEnd w:id="' + b.mark[0] + '"/>' : '') + '</w:p>' : b.xml; }).join('');
    },
    // 표 칸 · 상자 안: 적어도 한 문단, 표로 끝나면 안 되고, 마지막 문단 뒤는 띄우지 않는다
    cell: function (p) {
      var last = this.out[this.out.length - 1];
      if (!last || !last.p) this.out.push(last = { p: mix(p, {}), xml: '' });
      if (last.p.exact && this.out.length > 1) last.p.line = 60; else last.p = mix(last.p, { after: 0 });
      return this.xml();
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
        this.blocks(el, mix(ctx, { fmt: {}, p: { style: 'Heading' + tag[1], left: p.left, hang: p.hang, num: p.num, jc: p.jc } }));
        if (el._flMark && this.out[at]) this.out[at].mark = [this.doc.id++, el._flMark];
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
          each(el.children, function (k) { b.blocks(k, k.classList.contains('markdown-embed-title') ? mix(c, { fmt: { b: 1, color: '5C6370' }, p: mix(c.p, { after: 60, keep: 1 }) }) : c); });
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
      each(el.children, function (c) { if (c.classList.contains('fl-prop-key')) rows.push([c, null]); else if (rows.length) rows[rows.length - 1][1] = c; });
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
      each(el.children, function (k) { if (k.classList.contains('callout-title')) title = k; else if (k.classList.contains('callout-content')) body = k; });
      this.box(ctx, { bar: rgbHex(+c[1], +c[2], +c[3]), fill: rgbHex(+c[1], +c[2], +c[3], 0.09) }, function (b, cc) {
        // 제목 글자는 흰 종이에서 읽히게 조금 어둡게
        if (title) b.blocks(title, mix(cc, { fmt: { b: 1, color: rgbHex(c[1] * 0.78, c[2] * 0.78, c[3] * 0.78) }, p: mix(cc.p, { keep: body && body.textContent.trim() ? 1 : 0, after: 60 }) }));
        if (body) b.blocks(body, cc);
      });
    },
    // 왼쪽에 굵은 선이 있는 한 칸짜리 표
    box: function (ctx, o, fill) {
      var p = ctx.p || {}, left = p.left || 0, w = Math.max(1200, (ctx.width || TEXT_W) - left), sub = new Builder(this.doc);
      if (p.num) { this.para(ctx, []); ctx.p = mix(p, { num: null, hang: 0 }); }          // 글머리만 있는 첫 줄
      fill(sub, { left: 0, width: w - BAR_PAD - 160, fmt: mix(ctx.fmt, o.fmt || {}), p: { after: 80 }, after: 80, inNote: ctx.inNote });
      this.out.push({ xml: '<w:tbl><w:tblPr><w:tblW w:w="' + w + '" w:type="dxa"/>' + (left ? '<w:tblInd w:w="' + left + '" w:type="dxa"/>' : '') +
        '<w:tblBorders>' + edge('left', 24, o.bar) + '</w:tblBorders>' + (o.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') + '<w:tblLayout w:type="fixed"/>' +
        '<w:tblCellMar><w:top w:w="' + (o.fill ? 100 : 20) + '" w:type="dxa"/><w:left w:w="' + BAR_PAD + '" w:type="dxa"/><w:bottom w:w="' + (o.fill ? 100 : 20) + '" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="' + w + '"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (o.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') + '</w:tcPr>' + sub.cell({ after: 0 }) + '</w:tc></w:tr></w:tbl>' });
      this.spacer();
    },
    // 표 다음의 작은 빈 문단: 이어진 표가 하나로 붙지 않게, 아래 글과 띄우게 (Word 는 표로 끝나는 칸 · 문서도 허용하지 않는다)
    spacer: function () { this.out.push({ p: { before: 0, after: 0, line: 160, exact: 1 }, xml: '' }); },
    list: function (el, ctx) {
      var self = this, ordered = el.tagName === 'OL', p = ctx.p || {}, start = parseInt(el.getAttribute('start'), 10), lvl = Math.min(8, ctx.level || 0);
      if (!(start >= 0)) start = 1;
      var items = Array.prototype.filter.call(el.children, function (c) { return c.tagName === 'LI'; }), base = p.num ? p.left : p.left || 0;
      var hang = ordered ? 300 + 110 * String(start + items.length - 1).length : 340, left = base + hang + (ctx.level ? 0 : 60);
      var id = ordered ? this.doc.ordered(el.getAttribute('type'), lvl, start) : 1;
      items.forEach(function (li) {
        var box = null, n = li.firstElementChild;
        if (n && (n.tagName === 'INPUT' || n.tagName === 'P' && (n = n.firstElementChild) && n.tagName === 'INPUT') && n.getAttribute('type') === 'checkbox') box = n;
        var loose = !!li.querySelector(':scope > p') && items.length > 1, after = loose ? 80 : 30;
        var c = mix(ctx, { level: (ctx.level || 0) + 1, p: mix(p.style === 'TableText' || p.style === 'FootnoteText' ? { style: p.style } : {}, { left: left, hang: hang, after: after, num: box ? null : { id: id, lvl: lvl } }) });
        var at = self.out.length, more = mix(c.p, { num: null, hang: 0 });
        var first = function () { return self.out.length === at; };
        if (box) { self.buf.push({ t: 'check', on: box.hasAttribute('checked'), f: {} }, { t: 'raw', lead: true, xml: '<w:r><w:tab/></w:r>' }); }
        each(li.childNodes, function (k) {
          if (k === box) return;
          if (k.nodeType === 1 && BLOCK[k.tagName]) {
            self.flush(c); if (!first()) c.p = more;
            if (k.tagName === 'P' || k.tagName === 'DIV' && !k.className) { each(k.childNodes, function (m) { if (m !== box) self.inline(m, c, ctx.fmt); }); self.flush(c); if (!first()) c.p = more; return; }
            if (first() && k.classList.contains('math-block')) { self.inline(k, c, ctx.fmt); self.flush(c); c.p = more; return; }      // 수식은 글머리 옆에
            if (first() && !/^H[1-6]$/.test(k.tagName)) { self.para(c, []); c.p = more; }               // 글머리만 있는 첫 줄
            self.block(k, c);
            if (!first()) c.p = more;
          } else self.inline(k, c, ctx.fmt);
        });
        self.flush(c, first());
      });
      this.gap(ctx);
    },
    code: function (el, ctx) {
      var pre = el.tagName === 'PRE' ? el : el.querySelector('pre'), label = el.querySelector('.fl-code-lang'), p = ctx.p || {}, self = this, rows = [[]];
      if (p.num) { this.para(ctx, []); ctx.p = p = mix(p, { num: null, hang: 0 }); }
      (function walk(n, f) {          // 구문 강조 색을 살려 줄마다 나눈다
        if (n.nodeType === 3) { n.nodeValue.replace(/\r/g, '').split('\n').forEach(function (s, i) { if (i) rows.push([]); if (s) rows[rows.length - 1].push({ t: 'text', s: s.replace(/\t/g, '    '), f: f }); }); return; }
        if (n.nodeType !== 1) return;
        var k = /\btok-([\w]+)/.exec(n.className || ''), g = k && TOK[k[1]] ? mix(f, { color: TOK[k[1]] }) : f;
        each(n.childNodes, function (c) { walk(c, g); });
      })(pre || el, {});
      if (rows.length > 1 && !rows[rows.length - 1].length) rows.pop();
      var cc = mix(ctx, { p: { style: 'CodeBlock', left: (p.left || 0) + 120 } });
      if (label && label.textContent.trim()) this.para(mix(cc, { p: mix(cc.p, { keep: 1 }) }), [{ t: 'text', s: label.textContent.trim(), f: { color: '8A8F98', size: 16 } }]);
      rows.forEach(function (r) { self.para(cc, r); });
      this.spacer();
    },
    table: function (el, ctx) {
      var self = this, doc = this.doc, p = ctx.p || {}, left = p.left || 0, avail = Math.max(1000, (ctx.width || TEXT_W) - left), tt = !!el.closest('.fl-timetable');
      var rows = Array.prototype.filter.call(el.querySelectorAll('tr'), function (tr) { return tr.closest('table') === el; }), grid = [], cols = 0, list = [];
      if (p.num) { this.para(ctx, []); ctx.p = p = mix(p, { num: null, hang: 0 }); }
      var capEl = Array.prototype.filter.call(el.children, function (c) { return c.tagName === 'CAPTION'; })[0];
      if (capEl) this.para(mix(ctx, { p: { style: 'Caption', left: left, jc: 'left', keep: 1, after: 60 } }), [{ t: 'text', s: capEl.textContent.trim(), f: {} }]);
      rows.forEach(function (tr, r) {
        var c = 0, row = grid[r] = grid[r] || [];
        each(tr.children, function (td) {
          if (td.tagName !== 'TD' && td.tagName !== 'TH') return;
          while (row[c]) c++;
          if (c >= MAX_COLS) { var end = row[MAX_COLS - 1]; if (end && end.r === r) end.tds.push(td); return; }      // Word 가 열지 못하는 64열부터는 마지막 칸에 잇는다
          var cs = Math.min(MAX_COLS - c, Math.max(1, parseInt(td.getAttribute('colspan'), 10) || 1)), rs = Math.min(rows.length - r, Math.max(1, parseInt(td.getAttribute('rowspan'), 10) || 1));
          var it = { r: r, c: c, cs: cs, rs: rs, tds: [td] };
          for (var i = 0; i < rs; i++) { grid[r + i] = grid[r + i] || []; for (var j = 0; j < cs; j++) { if (grid[r + i][c + j]) { if (!i) it.cs = cs = j; else it.rs = rs = i; break; } grid[r + i][c + j] = it; } }
          list.push(it); c += cs; cols = Math.max(cols, c);
        });
      });
      if (!cols) return;
      var want = [], least = [], i;
      for (i = 0; i < cols; i++) { want[i] = 460; least[i] = 460; }
      list.forEach(function (it) { it.ex = extent(it.tds[0]); var a = it.ex.max * 205 * 1.06 + 2 * CELL_PAD + 40, b = it.ex.min * 205 + 2 * CELL_PAD; if (it.cs === 1) { want[it.c] = Math.max(want[it.c], a); least[it.c] = Math.max(least[it.c], b); } });
      list.forEach(function (it) { if (it.cs < 2) return; var sum = 0, k; for (k = 0; k < it.cs; k++) sum += want[it.c + k]; var more = (it.ex.max * 205 + 2 * CELL_PAD - sum) / it.cs; if (more > 0) for (k = 0; k < it.cs; k++) want[it.c + k] += more; });
      var ws;
      if (tt) { var w0 = Math.min(avail * 0.25, want[0]); ws = want.map(function (v, k) { return Math.floor(k ? (avail - w0) / (cols - 1 || 1) : w0); }); } else ws = colWidths(want, least, avail);
      var total = ws.reduce(function (t, v) { return t + v; }, 0), heads = 0;
      while (heads < rows.length - 1 && rows[heads].parentNode.nodeName === 'THEAD') heads++;
      var xml = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="' + total + '" w:type="dxa"/>' + (p.jc === 'center' ? '<w:jc w:val="center"/>' : left ? '<w:tblInd w:w="' + left + '" w:type="dxa"/>' : '') +
        (tt ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (n) { return edge(n, 24, 'FFFFFF'); }).join('') + '</w:tblBorders>' : '') +
        '<w:tblLayout w:type="fixed"/><w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>' + ws.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>';
      rows.forEach(function (tr, r) {
        xml += '<w:tr><w:trPr><w:cantSplit/>' + (r < heads ? '<w:tblHeader/>' : '') + '</w:trPr>';
        for (var c = 0; c < cols;) {
          var it = (grid[r] || [])[c] || { r: r, c: c, cs: 1, rs: 1, tds: [] }, td = it.tds[0], head = !!td && td.tagName === 'TH', w = 0, k, fill = '';
          for (k = 0; k < it.cs; k++) w += ws[it.c + k];
          if (td) {
            var tc = /--tt-color:\s*([^;]+)/.exec(td.getAttribute('style') || '');
            fill = cssHex(tc ? tc[1].trim() : td.style.backgroundColor || td.getAttribute('bgcolor')) || (head && !tt ? 'EEF0F3' : '');
          }
          xml += '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (it.cs > 1 ? '<w:gridSpan w:val="' + it.cs + '"/>' : '') + (it.rs > 1 ? it.r === r ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>' : '') +
            (fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + fill + '"/>' : '') + '<w:vAlign w:val="center"/></w:tcPr>';
          var cp = { style: 'TableText', jc: td && (/^(left|center|right)$/.exec(td.style.textAlign || td.getAttribute('align') || '') || [])[1] || (head || tt ? 'center' : null) };
          if (cp.jc === 'left') cp.jc = null;
          var sub = new Builder(doc);
          if (it.r === r) it.tds.forEach(function (d) { sub.blocks(d, { left: 0, width: w - 2 * CELL_PAD, fmt: head ? { b: 1 } : {}, p: cp, after: 0, inNote: ctx.inNote }); });
          xml += sub.cell(cp) + '</w:tc>';
          c = it.c + it.cs;
        }
        xml += '</w:tr>';
      });
      this.out.push({ xml: xml + '</w:tbl>' });
      this.spacer();
    }
  };
  function cls(el, c) { return el.classList.contains(c); }
  // 누를 수 있는 확인란 (Word 2010 부터)
  function checkbox(on, id) {
    var font = '<w:rPr><w:rFonts w:ascii="MS Gothic" w:eastAsia="MS Gothic" w:hAnsi="MS Gothic" w:hint="eastAsia"/></w:rPr>';
    return '<w:sdt><w:sdtPr>' + font + '<w:id w:val="' + (270000000 + id) + '"/><w14:checkbox><w14:checked w14:val="' + (on ? 1 : 0) + '"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr>' +
      '<w:sdtContent><w:r>' + font + '<w:t>' + (on ? '☒' : '☐') + '</w:t></w:r></w:sdtContent></w:sdt>';
  }
  function ruby(it, ctx) {
    var style = (ctx.p || {}).style || '', size = it.f.size || { Heading1: 36, Heading2: 30, Heading3: 26, Heading4: 24, TableText: 20, FootnoteText: 18 }[style] || 22, small = Math.max(8, Math.round(size / 2));
    var lid = /[\u3040-\u30ff]/.test(it.rt) ? 'ja-JP' : /[\uac00-\ud7af]/.test(it.rt) ? 'ko-KR' : 'en-US';
    return '<w:r>' + rPr(it.f) + '<w:ruby><w:rubyPr><w:rubyAlign w:val="center"/><w:hps w:val="' + small + '"/><w:hpsRaise w:val="' + Math.round(size * 0.9) + '"/><w:hpsBaseText w:val="' + size + '"/><w:lid w:val="' + lid + '"/></w:rubyPr>' +
      '<w:rt><w:r>' + rPr(mix(it.f, { size: small, u: 0, shade: '' })) + '<w:t xml:space="preserve">' + x(it.rt) + '</w:t></w:r></w:rt><w:rubyBase>' +
      it.base.map(function (b) { return '<w:r>' + rPr(b.f) + '<w:t xml:space="preserve">' + x(b.s) + '</w:t></w:r>'; }).join('') + '</w:rubyBase></w:ruby></w:r>';
  }

  /* ---------- 스타일 · 번호 · 설정 ---------- */
  function fonts(f, ea) { return '<w:rFonts w:ascii="' + f + '" w:eastAsia="' + (ea || FONT) + '" w:hAnsi="' + f + '" w:cs="Times New Roman"/>'; }
  function style(type, id, name, o) {
    return '<w:style w:type="' + type + '"' + (o.def ? ' w:default="1"' : '') + (o.custom ? ' w:customStyle="1"' : '') + ' w:styleId="' + id + '"><w:name w:val="' + name + '"/>' +
      (o.based ? '<w:basedOn w:val="' + o.based + '"/>' : '') + (o.next ? '<w:next w:val="' + o.next + '"/>' : '') + (o.ui != null ? '<w:uiPriority w:val="' + o.ui + '"/>' : '') + (o.hide ? '<w:semiHidden/>' : '') + (o.hide || o.later ? '<w:unhideWhenUsed/>' : '') + (o.q ? '<w:qFormat/>' : '') +
      (o.p ? '<w:pPr>' + o.p + '</w:pPr>' : '') + (o.r ? '<w:rPr>' + o.r + '</w:rPr>' : '') + (o.t || '') + '</w:style>';
  }
  function sz(n) { return '<w:sz w:val="' + n + '"/><w:szCs w:val="' + n + '"/>'; }
  function sp(before, after, line) { return '<w:spacing w:before="' + before + '" w:after="' + after + '"' + (line ? ' w:line="' + line + '" w:lineRule="auto"' : '') + '/>'; }
  function stylesXml() {
    var heads = [[36, 360, 120, '111827'], [30, 300, 100, '111827'], [26, 240, 80, '1F2937'], [24, 200, 60, '1F2937'], [22, 160, 60, '1F2937'], [22, 160, 60, '6B7280']];
    return HEAD + '<w:styles' + NS + '><w:docDefaults><w:rPrDefault><w:rPr>' + fonts(FONT) + '<w:kern w:val="2"/>' + sz(22) + '<w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr>' + sp(0, 120, 264) + '</w:pPr></w:pPrDefault></w:docDefaults>' +
      style('paragraph', 'Normal', 'Normal', { def: 1, q: 1 }) +
      style('character', 'DefaultParagraphFont', 'Default Paragraph Font', { def: 1, ui: 1, hide: 1 }) +
      style('table', 'TableNormal', 'Normal Table', { def: 1, ui: 99, hide: 1, t: '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="' + CELL_PAD + '" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="' + CELL_PAD + '" w:type="dxa"/></w:tblCellMar></w:tblPr>' }) +
      style('numbering', 'NoList', 'No List', { def: 1, ui: 99, hide: 1 }) +
      style('paragraph', 'Title', 'Title', { based: 'Normal', next: 'Normal', ui: 10, q: 1, p: '<w:keepNext/>' + sp(0, 240, 252), r: '<w:b/><w:bCs/><w:color w:val="111827"/>' + sz(44) }) +
      heads.map(function (h, i) { return style('paragraph', 'Heading' + (i + 1), 'heading ' + (i + 1), { based: 'Normal', next: 'Normal', ui: 9, q: 1, p: '<w:keepNext/><w:keepLines/>' + sp(h[1], h[2], 252) + '<w:outlineLvl w:val="' + i + '"/>', r: '<w:b/><w:bCs/><w:color w:val="' + h[3] + '"/>' + sz(h[0]) }); }).join('') +
      style('paragraph', 'Quote', 'Quote', { based: 'Normal', next: 'Normal', ui: 29, q: 1, p: '<w:pBdr>' + edge('left', 24, 'C4C9D1', 10) + '</w:pBdr>', r: '<w:color w:val="4B5563"/>' }) +
      style('paragraph', 'Caption', 'caption', { based: 'Normal', next: 'Normal', ui: 35, q: 1, p: sp(0, 160, 252), r: '<w:color w:val="4B5563"/>' + sz(19) }) +
      style('paragraph', 'CodeBlock', '코드', { custom: 1, based: 'Normal', ui: 36, q: 1, p: '<w:pBdr>' + edge('top', 4, 'E3E6EA', 5) + edge('left', 4, 'E3E6EA', 6) + edge('bottom', 4, 'E3E6EA', 5) + edge('right', 4, 'E3E6EA', 6) + '</w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F6F7F9"/><w:wordWrap w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>' + sp(0, 0, 252) + '<w:ind w:left="120" w:right="120"/>', r: fonts(MONO) + '<w:noProof/><w:color w:val="1F2937"/>' + sz(19) }) +
      style('character', 'InlineCode', '코드 글자', { custom: 1, based: 'DefaultParagraphFont', ui: 36, q: 1, r: fonts(MONO) + '<w:noProof/><w:shd w:val="clear" w:color="auto" w:fill="ECEEF1"/>' }) +
      style('paragraph', 'TableText', '표 글', { custom: 1, based: 'Normal', ui: 37, q: 1, p: sp(20, 20, 252), r: sz(20) }) +
      style('paragraph', 'HorizontalLine', '가로줄', { custom: 1, based: 'Normal', next: 'Normal', ui: 38, p: '<w:pBdr>' + edge('bottom', 6, 'B4BAC3', 1) + '</w:pBdr><w:spacing w:before="60" w:after="200" w:line="160" w:lineRule="exact"/>', r: sz(8) }) +
      style('character', 'Hyperlink', 'Hyperlink', { based: 'DefaultParagraphFont', ui: 99, later: 1, r: '<w:color w:val="1D4ED8"/><w:u w:val="single"/>' }) +
      style('paragraph', 'FootnoteText', 'footnote text', { based: 'Normal', ui: 99, later: 1, p: '<w:snapToGrid w:val="0"/>' + sp(0, 40, 240), r: sz(18) }) +
      style('character', 'FootnoteReference', 'footnote reference', { based: 'DefaultParagraphFont', ui: 99, later: 1, r: '<w:vertAlign w:val="superscript"/>' }) +
      style('table', 'TableGrid', 'Table Grid', { based: 'TableNormal', ui: 39, p: sp(0, 0, 240), t: '<w:tblPr><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (n) { return edge(n, 4, 'A6ADB8'); }).join('') + '</w:tblBorders></w:tblPr>' }) +
      '</w:styles>';
  }
  function numberingXml(nums) {
    var bullets = ['•', '◦', '▪'], out = '';
    var abs = function (id, fmt, text) {
      var s = '<w:abstractNum w:abstractNumId="' + id + '"><w:multiLevelType w:val="hybridMultilevel"/>';
      for (var i = 0; i < 9; i++) s += '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + text(i) + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + 400 * (i + 1) + '" w:hanging="400"/></w:pPr>' + (id ? '' : '<w:rPr>' + fonts(FONT) + '</w:rPr>') + '</w:lvl>';
      return s + '</w:abstractNum>';
    };
    out += abs(0, 'bullet', function (i) { return bullets[i % 3]; });
    ['decimal', 'lowerLetter', 'upperLetter', 'lowerRoman', 'upperRoman'].forEach(function (f, k) { out += abs(k + 1, f, function (i) { return '%' + (i + 1) + '.'; }); });
    return HEAD + '<w:numbering' + NS + '>' + out + nums.join('') + '</w:numbering>';
  }
  function settingsXml() {
    return HEAD + '<w:settings' + NS + '><w:zoom w:percent="100"/><w:defaultTabStop w:val="800"/><w:characterSpacingControl w:val="doNotCompress"/>' +
      '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' +
      '<w:compat><w:useFELayout/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
      '<m:mathPr><m:mathFont m:val="Cambria Math"/><m:brkBin m:val="before"/><m:brkBinSub m:val="--"/><m:smallFrac m:val="0"/><m:dispDef/><m:lMargin m:val="0"/><m:rMargin m:val="0"/><m:defJc m:val="centerGroup"/><m:wrapIndent m:val="1440"/><m:intLim m:val="subSup"/><m:naryLim m:val="undOvr"/></m:mathPr>' +
      '<w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/></w:settings>';
  }
  function relsXml(list) {
    return HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + list.map(function (r) {
      return '<Relationship Id="rId' + r.n + '" Type="' + (/^http/.test(r.type) ? r.type : REL + '/' + r.type) + '" Target="' + x(r.target) + '"' + (r.external ? ' TargetMode="External"' : '') + '/>';
    }).join('') + '</Relationships>';
  }

  // html: 내보내기용 HTML 조각, opts: { title, pictures: [{ data, ext, w, h }] – <img data-pic="번호"> 가 가리킨다 }
  function build(html, opts) {
    opts = opts || {};
    var tpl = document.createElement('template');
    tpl.innerHTML = html;
    var doc = new Doc(opts.pictures), body = doc.body = tpl.content, b = new Builder(doc);
    each(body.querySelectorAll('img[data-pic]'), function (im) { var s = doc.sources[+im.getAttribute('data-pic')]; if (s && !im.getAttribute('width')) im.setAttribute('data-w', s.w); });
    // [[#제목]] 은 문서 안의 그 제목으로 가는 링크로
    var norm = function (s) { return s.replace(/\s+/g, ' ').trim().toLowerCase(); }, heads = {}, marks = 0;
    each(body.querySelectorAll('h1,h2,h3,h4,h5,h6'), function (h) { var k = norm(h.textContent); if (k && !heads[k]) heads[k] = h; });
    each(body.querySelectorAll('a.internal-link'), function (a) {
      var t = a.getAttribute('data-href') || '', h = t.charAt(0) === '#' && heads[norm(t.split('#').pop())];
      if (h) { if (!h._flMark) h._flMark = 'fl_' + (++marks); a._flAnchor = h._flMark; }
    });
    if (opts.title) b.out.push({ p: { style: 'Title' }, xml: '<w:r><w:t xml:space="preserve">' + x(opts.title) + '</w:t></w:r>' });
    b.blocks(body, { left: 0, width: TEXT_W, fmt: {}, p: {} });
    if (!b.out.length || !b.out[b.out.length - 1].p) b.out.push({ p: {}, xml: '' });
    var sect = '<w:sectPr><w:pgSz w:w="' + PAGE_W + '" w:h="' + PAGE_H + '"/><w:pgMar w:top="' + MARGIN + '" w:right="' + MARGIN + '" w:bottom="' + MARGIN + '" w:left="' + MARGIN + '" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425"/></w:sectPr>';
    var note = function (type, id, el) { return '<w:footnote w:type="' + type + '" w:id="' + id + '"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:' + el + '/></w:r></w:p></w:footnote>'; };
    var stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z'), W = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', exts = {};
    doc.media.forEach(function (m) { exts[m.ext] = 1; });
    doc.part = 'document';
    var rels = doc.rels.document;
    [['styles', 1], ['numbering', 2], ['settings', 3], ['footnotes', 4]].forEach(function (r) { rels.push({ n: r[1], type: r[0], target: r[0] + '.xml' }); });
    var files = [
      { name: '[Content_Types].xml', data: HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        Object.keys(exts).map(function (e) { return '<Default Extension="' + e + '" ContentType="image/' + (e === 'jpg' ? 'jpeg' : e) + '"/>'; }).join('') +
        '<Override PartName="/word/document.xml" ContentType="' + W + 'document.main+xml"/>' + ['styles', 'numbering', 'settings', 'footnotes'].map(function (n) { return '<Override PartName="/word/' + n + '.xml" ContentType="' + W + n + '+xml"/>'; }).join('') +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>' },
      { name: '_rels/.rels', data: relsXml([{ n: 1, type: 'officeDocument', target: 'word/document.xml' }, { n: 2, type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' }, { n: 3, type: 'extended-properties', target: 'docProps/app.xml' }]) },
      { name: 'docProps/core.xml', data: HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + x(opts.title || '') + '</dc:title><dc:creator>Fluorite</dc:creator><cp:lastModifiedBy>Fluorite</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">' + stamp + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + stamp + '</dcterms:modified></cp:coreProperties>' },
      { name: 'docProps/app.xml', data: HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Fluorite</Application></Properties>' },
      { name: 'word/document.xml', data: HEAD + '<w:document' + NS + '><w:body>' + b.xml() + sect + '</w:body></w:document>' },
      { name: 'word/styles.xml', data: stylesXml() },
      { name: 'word/numbering.xml', data: numberingXml(doc.nums) },
      { name: 'word/settings.xml', data: settingsXml() },
      { name: 'word/footnotes.xml', data: HEAD + '<w:footnotes' + NS + '>' + note('separator', -1, 'separator') + note('continuationSeparator', 0, 'continuationSeparator') + doc.notes.join('') + '</w:footnotes>' },
      { name: 'word/_rels/document.xml.rels', data: relsXml(rels) }
    ];
    if (doc.rels.footnotes.length) files.push({ name: 'word/_rels/footnotes.xml.rels', data: relsXml(doc.rels.footnotes) });
    doc.media.forEach(function (m) { files.push({ name: 'word/media/' + m.name, data: m.data }); });
    return { bytes: root.FluoriteHwp.zip(files), equations: doc.stats.equations, pictures: doc.stats.pictures, missing: doc.stats.missing, notes: doc.notes.length };
  }

  root.FluoriteDocx = { build: build };
})(typeof window !== 'undefined' ? window : this);
