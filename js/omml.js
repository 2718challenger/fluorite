/*
 * Fluorite – MathML(KaTeX 가 함께 내는 것) → Word 수식(OMML)
 *
 * Word 로 내보낼 때 수식을 LaTeX 글자 대신 Word 에서 두 번 눌러 고칠 수 있는 수식 개체로 넣는다.
 * KaTeX 의 <math> 를 읽어 <m:oMath> XML 글로 바꾼다. 모르는 요소는 안의 글자만 살린다.
 * 브라우저에서는 window.FluoriteOmml 로 쓴다 (DOM 요소를 받는다).
 */
(function (root) {
  'use strict';

  function x(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function kids(el) { return Array.prototype.filter.call(el.childNodes, function (n) { return n.nodeType === 1; }); }
  function tag(el) { return (el.localName || el.nodeName || '').toLowerCase(); }

  // 큰 연산자 (∑ ∫ …) – 아래·위 첨자가 붙으면 m:nary 로
  var NARY = '∑∏∐∫∬∭∮∯∰⋃⋂⨁⨂⨀⋁⋀';
  // 위에 붙는 악센트 글자 → m:acc
  var ACCENTS = { '^': '̂', 'ˆ': '̂', '~': '̃', '˜': '̃', '¯': '̅', '‾': '̅', '→': '⃗', '⃗': '⃗',
    '˙': '̇', '¨': '̈', 'ˇ': '̌', '´': '́', '`': '̀', '˘': '̆', '˚': '̊' };

  function run(text, sty, extra) {
    if (text === '') return '';
    var pr = '';
    if (sty || extra) pr = '<m:rPr>' + (extra || '') + (sty ? '<m:sty m:val="' + sty + '"/>' : '') + '</m:rPr>';
    return '<m:r>' + pr + '<m:t xml:space="preserve">' + x(text) + '</m:t></m:r>';
  }
  function variantPr(v) {
    switch (v) {
      case 'normal': return { sty: 'p' };
      case 'bold': return { sty: 'b' };
      case 'italic': return { sty: 'i' };
      case 'bold-italic': return { sty: 'bi' };
      case 'double-struck': return { sty: 'p', extra: '<m:scr m:val="double-struck"/>' };
      case 'script': case 'bold-script': return { sty: 'p', extra: '<m:scr m:val="script"/>' };
      case 'fraktur': case 'bold-fraktur': return { sty: 'p', extra: '<m:scr m:val="fraktur"/>' };
      case 'sans-serif': return { sty: 'p', extra: '<m:scr m:val="sans-serif"/>' };
      case 'monospace': return { sty: 'p', extra: '<m:scr m:val="monospace"/>' };
      default: return null;
    }
  }
  function e(inner) { return '<m:e>' + inner + '</m:e>'; }

  // 여러 자식 → 차례로 (큰 연산자 뒤의 몸통을 묶는다)
  function seq(list) {
    var out = '';
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (isNary(el)) {
        // 몸통: 다음 덧셈·뺄셈·관계 기호 전까지
        var body = [], j = i + 1;
        for (; j < list.length; j++) {
          var t = tag(list[j]), txt = (list[j].textContent || '').trim();
          if (t === 'mo' && /^[+\-−=<>≤≥≠≈≡∼→⇒⇔,;]$/.test(txt)) break;
          body.push(list[j]);
        }
        out += nary(el, body);
        i = j - 1;
        continue;
      }
      out += conv(el);
    }
    return out;
  }
  function isNary(el) {
    var t = tag(el);
    if (!/^(munderover|msubsup|munder|mover|msub|msup)$/.test(t)) return false;
    var base = kids(el)[0];
    return !!base && tag(base) === 'mo' && NARY.indexOf((base.textContent || '').trim()) >= 0;
  }
  function nary(el, body) {
    var t = tag(el), k = kids(el), chr = k[0].textContent.trim();
    var sub = '', sup = '';
    if (t === 'munderover' || t === 'msubsup') { sub = conv(k[1]); sup = conv(k[2]); }
    else if (t === 'munder' || t === 'msub') sub = conv(k[1]);
    else sup = conv(k[1]);
    var under = /^(munder|mover|munderover)$/.test(t) && '∫∬∭∮∯∰'.indexOf(chr) < 0;
    return '<m:nary><m:naryPr><m:chr m:val="' + x(chr) + '"/><m:limLoc m:val="' + (under ? 'undOvr' : 'subSup') + '"/>' +
      (sub ? '' : '<m:subHide m:val="1"/>') + (sup ? '' : '<m:supHide m:val="1"/>') + '</m:naryPr>' +
      '<m:sub>' + sub + '</m:sub><m:sup>' + sup + '</m:sup>' + e(seq(body)) + '</m:nary>';
  }

  // mrow: (…) 처럼 fence 로 감싼 줄은 m:d (크기가 따라 커지는 괄호)
  function row(el) {
    var k = kids(el);
    if (k.length >= 2 && tag(k[0]) === 'mo' && k[0].getAttribute('fence') === 'true' && tag(k[k.length - 1]) === 'mo' && k[k.length - 1].getAttribute('fence') === 'true') {
      var beg = k[0].textContent, end = k[k.length - 1].textContent;
      return '<m:d><m:dPr><m:begChr m:val="' + x(beg) + '"/><m:endChr m:val="' + x(end) + '"/></m:dPr>' + e(seq(k.slice(1, -1))) + '</m:d>';
    }
    return seq(k);
  }

  function conv(el) {
    if (!el) return '';
    var t = tag(el), k = kids(el), v;
    switch (t) {
      case 'math': case 'mrow': case 'mstyle': case 'mpadded': case 'merror':
        return row(el);
      case 'semantics':
        return k.length ? conv(k[0]) : '';
      case 'annotation': case 'annotation-xml': case 'mphantom':
        return '';
      case 'mi': {
        var txt = el.textContent;
        v = variantPr(el.getAttribute('mathvariant'));
        if (v) return run(txt, v.sty, v.extra);
        return run(txt, txt.length > 1 ? 'p' : null);   // sin, log 같은 이름은 바로 선 글자
      }
      case 'mn':
        return run(el.textContent);
      case 'mo':
        return run(el.textContent, 'p');
      case 'mtext':
        return run(el.textContent.replace(/ /g, ' '), 'p', '<m:nor/>');
      case 'mspace':
        return run(' ');
      case 'ms':
        return run('"' + el.textContent + '"', 'p');
      case 'msup':
        return '<m:sSup>' + e(conv(k[0])) + '<m:sup>' + conv(k[1]) + '</m:sup></m:sSup>';
      case 'msub':
        return '<m:sSub>' + e(conv(k[0])) + '<m:sub>' + conv(k[1]) + '</m:sub></m:sSub>';
      case 'msubsup':
        return '<m:sSubSup>' + e(conv(k[0])) + '<m:sub>' + conv(k[1]) + '</m:sub><m:sup>' + conv(k[2]) + '</m:sup></m:sSubSup>';
      case 'mfrac': {
        var noBar = el.getAttribute('linethickness') === '0' || el.getAttribute('linethickness') === '0px';
        return '<m:f>' + (noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : '') + '<m:num>' + conv(k[0]) + '</m:num><m:den>' + conv(k[1]) + '</m:den></m:f>';
      }
      case 'msqrt':
        return '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + e(seq(k)) + '</m:rad>';
      case 'mroot':
        return '<m:rad><m:deg>' + conv(k[1]) + '</m:deg>' + e(conv(k[0])) + '</m:rad>';
      case 'mover': {
        var top = k[1], ch = top ? top.textContent.trim() : '';
        if (tag(top) === 'mo' && (ch === '¯' || ch === '‾' || ch === '_') && el.getAttribute('accent') !== 'true') return '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
        if (tag(top) === 'mo' && ACCENTS[ch]) {
          if (ch === '¯' || ch === '‾') return '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
          return '<m:acc><m:accPr><m:chr m:val="' + ACCENTS[ch] + '"/></m:accPr>' + e(conv(k[0])) + '</m:acc>';
        }
        if (tag(top) === 'mo' && ch === '⏞') return '<m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/></m:groupChrPr>' + e(conv(k[0])) + '</m:groupChr>';
        return '<m:limUpp>' + e(conv(k[0])) + '<m:lim>' + conv(top) + '</m:lim></m:limUpp>';
      }
      case 'munder': {
        var bot = k[1], cb = bot ? bot.textContent.trim() : '';
        if (tag(bot) === 'mo' && (cb === '_' || cb === '¯' || cb === '‾')) return '<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
        if (tag(bot) === 'mo' && cb === '⏟') return '<m:groupChr><m:groupChrPr><m:chr m:val="⏟"/></m:groupChrPr>' + e(conv(k[0])) + '</m:groupChr>';
        return '<m:limLow>' + e(conv(k[0])) + '<m:lim>' + conv(bot) + '</m:lim></m:limLow>';
      }
      case 'munderover':
        return '<m:limUpp>' + e('<m:limLow>' + e(conv(k[0])) + '<m:lim>' + conv(k[1]) + '</m:lim></m:limLow>') + '<m:lim>' + conv(k[2]) + '</m:lim></m:limUpp>';
      case 'mtable': {
        var rows = k.filter(function (r) { return /^(mtr|mlabeledtr)$/.test(tag(r)); });
        var cols = Math.max.apply(null, [1].concat(rows.map(function (r) { return kids(r).length; })));
        return '<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="' + cols + '"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>' +
          rows.map(function (r) {
            var cells = kids(r);
            var out = cells.map(function (c) { return e(conv(c)); }).join('');
            for (var n = cells.length; n < cols; n++) out += '<m:e/>';
            return '<m:mr>' + out + '</m:mr>';
          }).join('') + '</m:m>';
      }
      case 'mtd': case 'mtr':
        return seq(k);
      case 'menclose':
        return '<m:borderBox>' + e(seq(k)) + '</m:borderBox>';
      default:
        return k.length ? seq(k) : run(el.textContent || '');
    }
  }

  /** <math> 요소 → '<m:oMath>…</m:oMath>' (display 면 m:oMathPara 로 감싼다) */
  function fromMathML(math, display) {
    var body = '<m:oMath>' + conv(math) + '</m:oMath>';
    return display ? '<m:oMathPara>' + body + '</m:oMathPara>' : body;
  }
  /** KaTeX 가 그린 .katex 요소 → OMML (MathML 이 없으면 null) */
  function fromKatex(el) {
    var math = el.querySelector('math');
    if (!math) return null;
    return fromMathML(math, math.getAttribute('display') === 'block');
  }

  root.FluoriteOmml = { fromMathML: fromMathML, fromKatex: fromKatex };
})(typeof window !== 'undefined' ? window : this);
