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

  // 긴 화살표: KaTeX 가 늘여 그리는 것은 처음부터 긴 글자로
  var LONG = { '→': '⟶', '←': '⟵', '↔': '⟷', '⇒': '⟹', '⇐': '⟸', '⇔': '⟺' };
  var EMPTY = '<m:r><m:t xml:space="preserve">\u00a0</m:t></m:r>';   // 빈 자리 – 비워 두면 Word 가 점선 네모를 보인다 (너비 0 인 글자는 LibreOffice 가 네모로 그린다)
  var COLORS = { red: 'FF0000', blue: '0000FF', green: '008000', black: '000000', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080', brown: 'A52A2A', cyan: '00FFFF', magenta: 'FF00FF', teal: '008080', violet: 'EE82EE', pink: 'FFC0CB', yellow: 'FFFF00', white: 'FFFFFF', lime: '00FF00', olive: '808000', navy: '000080' };
  var color = '';                              // \color 안에서의 글자색
  function colorHex(c) {
    c = String(c || '').trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    return m ? (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase() : COLORS[c.toLowerCase()] || '';
  }

  function run(text, sty, extra) {
    text = text.replace(/[\u2061-\u2064]/g, '').replace(/∣/g, '|').replace(/∥/g, '‖');      // 보이지 않는 연산자를 빼고, 세로줄은 Word 가 쓰는 글자로
    if (text === '') return '';
    var pr = '';
    if (sty || extra) pr = '<m:rPr>' + (extra || '') + (sty ? '<m:sty m:val="' + sty + '"/>' : '') + '</m:rPr>';
    if (color) pr += '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:color w:val="' + color + '"/></w:rPr>';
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
  function e(inner) { return '<m:e>' + (inner || EMPTY) + '</m:e>'; }
  function part(name, inner) { return '<m:' + name + '>' + (inner || EMPTY) + '</m:' + name + '>'; }
  // \quad · \, 같은 빈칸: 너비(em)에 맞는 유니코드 빈칸으로
  function space(w) {
    var m = /^(-?[\d.]+)em$/.exec(w || ''), v = m ? +m[1] : 0.25, s = '';
    for (; v >= 0.95; v--) s += '\u2003';
    return s + (v >= 0.45 ? '\u2002' : v >= 0.3 ? '\u2004' : v >= 0.2 ? '\u2005' : v >= 0.1 ? '\u2009' : '');
  }
  function script(base, sub, sup) {
    if (!sub && !sup) return base;
    if (sub && sup) return '<m:sSubSup>' + e(base) + part('sub', sub) + part('sup', sup) + '</m:sSubSup>';
    return sub ? '<m:sSub>' + e(base) + part('sub', sub) + '</m:sSub>' : '<m:sSup>' + e(base) + part('sup', sup) + '</m:sSup>';
  }
  function scripts(el) { var t = tag(el), k = kids(el); return { sub: t === 'msup' ? '' : conv(k[1]), sup: t === 'msup' ? conv(k[1]) : t === 'msubsup' ? conv(k[2]) : '' }; }
  // sin · lim 처럼 이름 뒤에 함수 적용 기호(U+2061)가 붙은 것
  function applied(el) { var k = kids(el); return /^(msub|msup|msubsup|munder|mover|munderover)$/.test(tag(el)) && !!k[0] && /[^\u2061]\u2061$/.test(k[0].textContent); }
  function isApply(el) { return !!el && tag(el) === 'mo' && el.textContent === '\u2061'; }
  // 함수 이름: lim · max 의 첨자는 글 사이에서도 아래에 (Word 가 쓰는 꼴), log_2 는 첨자 그대로
  function fname(el) {
    var k = kids(el);
    if (tag(el) === 'msub' && /^(lim|lim\s?sup|lim\s?inf|max|min|sup|inf|arg\s?max|arg\s?min)$/.test(k[0].textContent.replace(/[\u2061\u00a0]/g, ' ').trim())) return '<m:limLow>' + e(conv(k[0])) + part('lim', conv(k[1])) + '</m:limLow>';
    return conv(el);
  }

  // |x| · ‖v‖: 여는 막대에서 닫는 막대까지를 Word 의 괄호 개체로 (|x|^2 의 첨자는 괄호에 붙는다)
  function bar(el) { return el && /^(mi|mo)$/.test(tag(el)) && el.getAttribute('fence') !== 'true' && /^[|∣∥‖]$/.test(el.textContent) ? el.textContent : ''; }
  function isOp(el) { return tag(el) === 'mo' && !/^[)\]}!′]$/.test(el.textContent); }
  // 2|x| 처럼 글자 뒤에서 열리는 막대인가: 남은 막대가 짝수이고 그 사이의 괄호가 맞물릴 때 (P(A|B)P(B|A) 는 아니다)
  function paired(list, k, b) {
    var at = [], deep = 0;
    for (var i = k; i < list.length; i++) if (bar(list[i]) === b || /^(msub|msup|msubsup)$/.test(tag(list[i])) && bar(kids(list[i])[0]) === b) at.push(i);
    if (at.length % 2 || at[1] < k + 2) return false;
    for (i = k + 1; i < at[1]; i++) if (tag(list[i]) === 'mo') { if (/^[([{]$/.test(list[i].textContent)) deep++; else if (/^[)\]}]$/.test(list[i].textContent) && --deep < 0) return false; }
    return !deep;
  }
  // 막대마다 짝의 자리 (여는 막대 → 닫는 막대). 글자 바로 뒤의 막대는 닫는 것 – 짝이 없으면 P(A|B) 처럼 그냥 글자
  function barPairs(list) {
    var open = [], role = {}, pair = {};
    list.forEach(function (el, k) {
      var b = bar(el) || (/^(msub|msup|msubsup)$/.test(tag(el)) ? bar(kids(el)[0]) : ''), at = open.length - 1;
      if (!b) return;
      for (var p = k - 1; p >= 0 && (tag(list[p]) === 'mspace' || !list[p].textContent.trim());) p--;      // \, 같은 빈칸은 건너뛰고 본다
      var after = p >= 0 && role[p] !== 'open' && !isOp(list[p]);
      if (after && at >= 0 && open[at].b === b) { pair[open.pop().k] = k; role[k] = 'close'; }
      else if (bar(el) && (!after || role[p] === 'close' || paired(list, k, b))) { open.push({ k: k, b: b }); role[k] = 'open'; }
    });
    return pair;
  }

  // 여러 자식 → 차례로 (큰 연산자 뒤의 몸통을 묶는다)
  function seq(list) {
    var out = [], last = null, pairs = barPairs(list);      // last: 첨자를 붙일 수 있는 앞 요소
    var put = function (s, el) { if (s) { out.push(s); last = el && !/^(mspace|mtext)$/.test(tag(el)) && (tag(el) !== 'mo' || /^[)\]}|′]$/.test(el.textContent)) ? el : null; } };
    for (var i = 0; i < list.length; i++) {
      var el = list[i], t0 = tag(el), shut = pairs[i];
      if (shut) {
        var ch = /[∥‖]/.test(el.textContent) ? '‖' : '|', sc0 = bar(list[shut]) ? {} : scripts(list[shut]);
        put(script('<m:d><m:dPr><m:begChr m:val="' + ch + '"/><m:endChr m:val="' + ch + '"/></m:dPr>' + e(seq(list.slice(i + 1, shut))) + '</m:d>', sc0.sub, sc0.sup), list[shut]);
        last = list[shut]; i = shut;
        continue;
      }
      // 바탕이 빈 첨자 (\ce{SO4^2-} · {}_nC_r · \ce{^{14}_{6}C}): 앞 글자에 붙이고, 없으면 뒤 글자의 앞 첨자로
      if (/^(msub|msup|msubsup)$/.test(t0) && kids(el)[0] && !conv(kids(el)[0])) {
        var sc = scripts(el);
        if (!sc.sub && !sc.sup) continue;
        if (last) out.push(script(out.pop(), sc.sub, sc.sup));
        else if (list[i + 1] && conv(list[i + 1])) { put('<m:sPre>' + part('sub', sc.sub) + part('sup', sc.sup) + e(conv(list[i + 1])) + '</m:sPre>', list[i + 1]); i++; }
        else put(script('', sc.sub, sc.sup), el);
        continue;
      }
      // 함수 이름과 그 대상 (괄호로 시작하면 그대로 잇는다)
      var jump = isApply(list[i + 1]) ? 2 : applied(el) ? 1 : 0, arg = jump && list[i + jump];
      if (jump) {
        var name = fname(el), body0 = arg && !bar(arg) && !isNary(arg) && !/^(mo|mspace|mtext)$/.test(tag(arg)) ? conv(arg) : '';
        if (body0 && name) { put('<m:func><m:fName>' + name + '</m:fName>' + e(body0) + '</m:func>', arg); i += jump; } else { put(name, el); i += jump - 1; }
        continue;
      }
      if (isNary(el)) {
        // 몸통: 다음 덧셈·뺄셈·관계 기호 전까지
        var body = [], j = i + 1;
        for (; j < list.length; j++) {
          var t = tag(list[j]), txt = (list[j].textContent || '').trim();
          if (t === 'mo' && /^[+\-−=<>≤≥≠≈≡∼→⇒⇔,;]$/.test(txt)) break;
          body.push(list[j]);
        }
        put(nary(el, body), null);
        i = j - 1;
        continue;
      }
      put(conv(el), el);
    }
    return out.join('');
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
  var labels = [], single = '';                // 지금 바꾸는 수식의 줄마다의 번호 · 수식 전체의 번호
  // 표: 등호를 맞춘 여러 줄(aligned · align)은 Word 의 수식 배열(& 가 맞추는 자리)로, 나머지는 행렬로
  function table(el) {
    var aligns = (el.getAttribute('columnalign') || '').split(/\s+/), tags = [];
    var rows = kids(el).filter(function (r) { return /^(mtr|mlabeledtr)$/.test(tag(r)); }).map(function (r, n) {
      return kids(r).filter(function (c) {
        var cl = c.getAttribute('class') || '';
        if (/mml-eqn-num/.test(cl)) { tags[n] = labels[n] || ''; return false; }
        return !/mtr-glue/.test(cl);
      });
    });
    var label = function (t) { return t ? run('\u2003\u2003' + t, 'p') : ''; };
    // \tag{1}: [여백 | 수식 | 여백 | (1)] 한 줄
    if (el.getAttribute('width') === '100%' && rows.length === 1 && rows[0].length >= 2) { single = rows[0].slice(2).map(function (c) { return c.textContent; }).join('').trim(); return conv(rows[0][1]); }
    if (tags.filter(Boolean).length === 1) { single = tags.filter(Boolean)[0]; tags = []; }
    if (aligns[0] === 'right' && aligns[1] === 'left' && /^0em/.test(el.getAttribute('columnspacing') || '')) {
      var lines = rows.map(function (r, n) { return r.map(conv).join('<m:r><m:t>&amp;</m:t></m:r>') + label(tags[n]); });
      return lines.length === 1 ? rows[0].map(conv).join('') : '<m:eqArr>' + lines.map(e).join('') + '</m:eqArr>';
    }
    var cols = Math.max.apply(null, [1].concat(rows.map(function (r) { return r.length; }))), mcs = '';
    if (cols === 1 && rows.length === 1) return rows[0].map(conv).join('');            // equation 처럼 한 칸뿐인 것
    if (cols === 1 && tags.length) return '<m:eqArr>' + rows.map(function (r, n) { return e(r.map(conv).join('') + label(tags[n])); }).join('') + '</m:eqArr>';
    for (var c = 0, n; c < cols; c += n) {
      var a = /^(left|right)$/.test(aligns[c]) ? aligns[c] : 'center';
      for (n = 1; c + n < cols && (/^(left|right)$/.test(aligns[c + n]) ? aligns[c + n] : 'center') === a; n++) { /* 이어진 같은 정렬 */ }
      mcs += '<m:mc><m:mcPr><m:count m:val="' + n + '"/><m:mcJc m:val="' + a + '"/></m:mcPr></m:mc>';
    }
    return '<m:m><m:mPr><m:plcHide m:val="1"/><m:mcs>' + mcs + '</m:mcs></m:mPr>' + rows.map(function (r, n) {
      var cells = r.map(function (c) { return e(conv(c)); });
      while (cells.length < cols) cells.push(e(''));
      return '<m:mr>' + cells.join('') + '</m:mr>';
    }).join('') + '</m:m>';
  }

  // mrow: (…) 처럼 fence 로 감싼 줄은 m:d (크기가 따라 커지는 괄호)
  function isFence(n) { return tag(n) === 'mo' && n.getAttribute('fence') === 'true'; }
  function row(el) {
    var k = kids(el), n = k.length;
    // 한쪽만 있는 괄호(\left\{ … \right. · cases)도 크기가 따라 커지게, \middle| 은 사이 기호로
    if (n >= 2 && (isFence(k[0]) || isFence(k[n - 1]))) {
      var beg = isFence(k[0]) ? k[0].textContent : '', end = isFence(k[n - 1]) ? k[n - 1].textContent : '', parts = [[]], sep = '';
      var bar = function (c) { return c === '∣' ? '|' : c === '∥' ? '‖' : c; };
      k.slice(beg ? 1 : 0, end ? -1 : n).forEach(function (c) { if (isFence(c)) { sep = c.textContent; parts.push([]); } else parts[parts.length - 1].push(c); });
      return '<m:d><m:dPr><m:begChr m:val="' + x(bar(beg)) + '"/>' + (sep ? '<m:sepChr m:val="' + x(bar(sep)) + '"/>' : '') + '<m:endChr m:val="' + x(bar(end)) + '"/></m:dPr>' + parts.map(function (p) { return e(seq(p)); }).join('') + '</m:d>';
    }
    return seq(k);
  }

  function conv(el) {
    if (!el) return '';
    var t = tag(el), k = kids(el), v;
    if (k.length && /^(mi|mo|mn|mtext)$/.test(t)) return seq(k);      // \stackrel · \overset · \mathop 은 글자 요소 안에 다시 식을 넣는다
    switch (t) {
      case 'math': case 'mrow': case 'mpadded': case 'merror':
        return row(el);
      case 'mstyle': {
        var old = color, hex = colorHex(el.getAttribute('mathcolor'));
        if (hex) color = hex;
        try { return row(el); } finally { color = old; }
      }
      case 'semantics':
        return k.length ? conv(k[0]) : '';
      case 'annotation': case 'annotation-xml':
        return '';
      case 'mphantom':        // \phantom{x}: 자리만 (첨자 높이를 맞추는 너비 0 인 것은 뺀다)
        return el.parentNode && tag(el.parentNode) === 'mpadded' ? '' : '<m:phant><m:phantPr><m:show m:val="0"/></m:phantPr>' + e(seq(k)) + '</m:phant>';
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
        return /\u2063/.test(el.textContent) ? '' : run(el.textContent.replace(/\u00a0/g, ' '), null, '<m:nor/>');
      case 'mspace':
        return run(space(el.getAttribute('width')), null, '<m:nor/>');
      case 'ms':
        return run('"' + el.textContent + '"', 'p');
      case 'msup': case 'msub': case 'msubsup': {
        var sc = scripts(el);
        return script(conv(k[0]), sc.sub, sc.sup);
      }
      case 'mfrac': {
        var noBar = el.getAttribute('linethickness') === '0' || el.getAttribute('linethickness') === '0px';
        return '<m:f>' + (noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : '') + part('num', conv(k[0])) + part('den', conv(k[1])) + '</m:f>';
      }
      case 'msqrt':
        return '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + e(seq(k)) + '</m:rad>';
      case 'mroot':
        return '<m:rad>' + part('deg', conv(k[1])) + e(conv(k[0])) + '</m:rad>';
      case 'mover': {
        var top = k[1], ch = top ? top.textContent.trim() : '';
        if (tag(top) === 'mo' && (ch === '¯' || ch === '‾' || ch === '_') && el.getAttribute('accent') !== 'true') return '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
        if (tag(top) === 'mo' && ACCENTS[ch]) {
          if (ch === '¯' || ch === '‾') return '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
          return '<m:acc><m:accPr><m:chr m:val="' + ACCENTS[ch] + '"/></m:accPr>' + e(conv(k[0])) + '</m:acc>';
        }
        if (tag(top) === 'mo' && ch === '⏞') return '<m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/></m:groupChrPr>' + e(conv(k[0])) + '</m:groupChr>';
        var over = conv(top), base = tag(k[0]) === 'mo' && k[0].getAttribute('stretchy') === 'true' && LONG[k[0].textContent] ? run(LONG[k[0].textContent], 'p') : conv(k[0]);
        return over ? '<m:limUpp>' + e(base) + '<m:lim>' + over + '</m:lim></m:limUpp>' : base;
      }
      case 'munder': {
        var bot = k[1], cb = bot ? bot.textContent.trim() : '';
        if (tag(bot) === 'mo' && (cb === '_' || cb === '¯' || cb === '‾')) return '<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>' + e(conv(k[0])) + '</m:bar>';
        if (tag(bot) === 'mo' && cb === '⏟') return '<m:groupChr><m:groupChrPr><m:chr m:val="⏟"/></m:groupChrPr>' + e(conv(k[0])) + '</m:groupChr>';
        return '<m:limLow>' + e(conv(k[0])) + '<m:lim>' + conv(bot) + '</m:lim></m:limLow>';
      }
      case 'munderover':
        return '<m:limUpp>' + e('<m:limLow>' + e(conv(k[0])) + '<m:lim>' + conv(k[1]) + '</m:lim></m:limLow>') + '<m:lim>' + conv(k[2]) + '</m:lim></m:limUpp>';
      case 'mtable':
        return table(el);
      case 'mtd': case 'mtr':
        return seq(k);
      case 'menclose': {
        var how = el.getAttribute('notation') || '', bp = '';
        if (!/box/.test(how)) bp = '<m:hideTop m:val="1"/><m:hideBot m:val="1"/><m:hideLeft m:val="1"/><m:hideRight m:val="1"/>' + (/horizontalstrike/.test(how) ? '<m:strikeH m:val="1"/>' : '') + (/updiagonalstrike/.test(how) ? '<m:strikeBLTR m:val="1"/>' : '') + (/downdiagonalstrike/.test(how) ? '<m:strikeTLBR m:val="1"/>' : '');
        return '<m:borderBox>' + (bp ? '<m:borderBoxPr>' + bp + '</m:borderBoxPr>' : '') + e(seq(k)) + '</m:borderBox>';
      }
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

  // 줄마다의 번호: align · equation 이 스스로 매기는 것은 KaTeX 가 화면에서 CSS 로 센다 – 문서에서도 같은 차례로 센다 (count.n)
  function labelsOf(el, count) {
    var t = el.querySelector('.katex-html .katex-tag'), list = t && t.firstElementChild && /vlist-t/.test(t.firstElementChild.className) ? t.querySelector('.vlist') : null;
    if (list) return Array.prototype.map.call(list.children, function (c) { return c.querySelector('.eqn-num') ? '(' + (++count.n) + ')' : c.textContent.replace(/\u200b/g, '').trim(); });
    var own = el.querySelector('math > semantics > mtable[width="100%"] > mtr');      // \tag{1}: [여백 | 수식 | 여백 | (1)]
    return own ? [kids(own).slice(2).map(function (c) { return c.textContent; }).join('').trim()] : [];
  }
  /** KaTeX 가 그린 .katex 요소 → { xml: '<m:oMath>…', label: '(1)' } (MathML 이 없으면 null). 번호가 여럿이면 줄마다 수식 안에 적는다 */
  function equation(el, count) {
    var math = el.querySelector('math');
    if (!math) return null;
    labels = labelsOf(el, count || { n: 0 }); single = '';
    try { return { xml: fromMathML(math), label: single }; } finally { labels = []; }
  }

  root.FluoriteOmml = { fromMathML: fromMathML, fromKatex: fromKatex, equation: equation, labels: labelsOf };
})(typeof window !== 'undefined' ? window : this);
