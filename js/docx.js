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

  var D = root.FluoriteDocBuild, x = D.esc, mix = D.mix, textEm = D.textEm;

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

  /* ---------- 문서 전체: 관계 · 그림 · 번호 ---------- */
  function Doc(body, pictures) {
    this.begin(body, pictures);
    this.rels = { document: [], footnotes: [] }; this.part = 'document';
    this.nums = ['<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'];
    this.id = 1;
  }
  Doc.prototype = Object.create(D.Doc.prototype);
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

  /* ---------- 문단 · 표를 적는 법 (HTML 을 푸는 일은 js/docbuild.js) ---------- */
  var SIZES = { Title: 44, Heading1: 36, Heading2: 30, Heading3: 26, Heading4: 24, TableText: 20, FootnoteText: 18, Caption: 19, CodeBlock: 19 };
  var Builder = D.extend({
    W: TEXT_W, PAD: CELL_PAD, COLS: MAX_COLS, BASE: 22, LIST: 60, MATH: 1.18,      // 수식은 한글보다 조금 넓게 그려진다 (LibreOffice 는 칸을 넘으면 잘라 버린다)
    sizeOf: function (style) { return SIZES[style] || 22; },
    hang: function (o) { return o.ordered ? 300 + 110 * o.digits : 340; },
    listMark: function (o) { return { id: o.ordered ? this.doc.ordered(o.kind, o.lvl, o.start) : 1, lvl: o.lvl }; },
    math: function (el, display, f) {
      var k = D.has(el, 'katex') ? el : el.querySelector('.katex'), eq = null, ann = el.querySelector('annotation');
      try { eq = k && root.FluoriteOmml ? root.FluoriteOmml.equation(k, this.doc.eqNo) : null; } catch (e) { eq = null; }
      if (!eq) { this.buf.push({ t: 'text', s: (ann || el).textContent, f: mix(f, { rs: 'InlineCode' }), own: display }); return; }
      this.doc.stats.equations++;
      this.buf.push({ t: 'eq', xml: eq.xml, label: eq.label, own: display, f: f });
    },
    noteBody: function (n, fill) {
      var doc = this.doc, part = doc.part, sub = this.sub();
      doc.part = 'footnotes';
      sub.buf.push({ t: 'raw', lead: true, xml: '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>' });
      fill(sub);
      doc.part = part;
      return '<w:footnote w:id="' + n + '">' + sub.xml() + '</w:footnote>';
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
        else if (it.t === 'tab') xml += '<w:r><w:tab/></w:r>';
        else if (it.t === 'note') { var mark = it.mark ? doc.id++ : 0; xml += (mark ? '<w:bookmarkStart w:id="' + mark + '" w:name="_FlNote' + it.id + '"/>' : '') + '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="' + it.id + '"/></w:r>' + (mark ? '<w:bookmarkEnd w:id="' + mark + '"/>' : ''); }
        else if (it.t === 'again') xml += '<w:fldSimple w:instr=" NOTEREF _FlNote' + it.id + ' \\f \\h "><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:t>' + it.id + '</w:t></w:r></w:fldSimple>';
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
      var doc = this.doc;
      return this.out.map(function (b) {
        if (!b.p) return b.xml;
        var id = b.mark ? doc.id++ : 0;
        return '<w:p>' + pPr(b.p) + (id ? '<w:bookmarkStart w:id="' + id + '" w:name="' + b.mark + '"/>' : '') + b.xml + (id ? '<w:bookmarkEnd w:id="' + id + '"/>' : '') + '</w:p>';
      }).join('');
    },
    // 표 칸 · 상자 안: 적어도 한 문단, 표로 끝나면 안 되고, 마지막 문단 뒤는 띄우지 않는다
    cell: function (p) {
      var last = this.out[this.out.length - 1];
      if (!last || !last.p) this.out.push(last = { p: mix(p, {}), xml: '' });
      if (last.p.exact && this.out.length > 1) last.p.line = 60; else last.p = mix(last.p, { after: 0 });
      return this.xml();
    },
    // 왼쪽에 굵은 선이 있는 한 칸짜리 표
    box: function (ctx, o, fill) {
      this.unbullet(ctx);
      var p = ctx.p || {}, left = p.left || 0, w = Math.max(1200, (ctx.width || TEXT_W) - left), sub = this.sub();
      fill(sub, { left: 0, width: w - BAR_PAD - 160, fmt: mix(ctx.fmt, o.fmt || {}), p: { after: 80 }, after: 80, inNote: ctx.inNote, inCell: true });
      this.out.push({ xml: '<w:tbl><w:tblPr><w:tblW w:w="' + w + '" w:type="dxa"/>' + (left ? '<w:tblInd w:w="' + left + '" w:type="dxa"/>' : '') +
        '<w:tblBorders>' + edge('left', 24, o.bar) + '</w:tblBorders>' + (o.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') + '<w:tblLayout w:type="fixed"/>' +
        '<w:tblCellMar><w:top w:w="' + (o.fill ? 100 : 20) + '" w:type="dxa"/><w:left w:w="' + BAR_PAD + '" w:type="dxa"/><w:bottom w:w="' + (o.fill ? 100 : 20) + '" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="' + w + '"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (o.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') + '</w:tcPr>' + sub.cell({ after: 0 }) + '</w:tc></w:tr></w:tbl>' });
      this.spacer();
    },
    // 표 다음의 작은 빈 문단: 이어진 표가 하나로 붙지 않게, 아래 글과 띄우게 (Word 는 표로 끝나는 칸 · 문서도 허용하지 않는다)
    spacer: function () { this.out.push({ p: { before: 0, after: 0, line: 160, exact: 1 }, xml: '' }); },
    grid: function (ctx, g) {
      var total = g.ws.reduce(function (t, v) { return t + v; }, 0);
      var xml = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="' + total + '" w:type="dxa"/>' + (g.jc === 'center' ? '<w:jc w:val="center"/>' : g.left ? '<w:tblInd w:w="' + g.left + '" w:type="dxa"/>' : '') +
        (g.tt ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (n) { return edge(n, 24, 'FFFFFF'); }).join('') + '</w:tblBorders>' : '') +
        '<w:tblLayout w:type="fixed"/><w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>' + g.ws.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>';
      for (var r = 0; r < g.rows; r++) {
        xml += '<w:tr><w:trPr><w:cantSplit/>' + (r < g.heads ? '<w:tblHeader/>' : '') + '</w:trPr>';
        for (var c = 0; c < g.cols;) {
          var it = g.at[r][c];
          xml += '<w:tc><w:tcPr><w:tcW w:w="' + it.w + '" w:type="dxa"/>' + (it.cs > 1 ? '<w:gridSpan w:val="' + it.cs + '"/>' : '') + (it.rs > 1 ? it.r === r ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>' : '') +
            (it.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + it.fill + '"/>' : '') + '<w:vAlign w:val="center"/></w:tcPr>' + (it.r === r ? g.fill(it) : this.sub()).cell({ style: 'TableText', jc: it.jc }) + '</w:tc>';
          c = it.c + it.cs;
        }
        xml += '</w:tr>';
      }
      this.out.push({ xml: xml + '</w:tbl>' });
      this.spacer();
    }
  });
  // 누를 수 있는 확인란 (Word 2010 부터)
  function checkbox(on, id) {
    var font = '<w:rPr><w:rFonts w:ascii="MS Gothic" w:eastAsia="MS Gothic" w:hAnsi="MS Gothic" w:hint="eastAsia"/></w:rPr>';
    return '<w:sdt><w:sdtPr>' + font + '<w:id w:val="' + (270000000 + id) + '"/><w14:checkbox><w14:checked w14:val="' + (on ? 1 : 0) + '"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr>' +
      '<w:sdtContent><w:r>' + font + '<w:t>' + (on ? '☒' : '☐') + '</w:t></w:r></w:sdtContent></w:sdt>';
  }
  function ruby(it, ctx) {
    var style = (ctx.p || {}).style || '', size = it.f.size || SIZES[style] || 22, small = Math.max(8, Math.round(size / 2));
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
    var body = tpl.content, doc = new Doc(body, opts.pictures), b = new Builder(doc);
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
