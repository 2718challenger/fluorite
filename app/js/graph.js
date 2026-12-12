/*
 * Fluorite 함수 그래프 – ```graph 코드 블록을 SVG 그래프로 그린다
 *
 *   ```graph
 *   y = sin(x)
 *   y = x^2/4 - 1
 *   x: -2pi ~ 2pi        (가로 범위, 없으면 -10 ~ 10)
 *   y: -2 ~ 3            (세로 범위, 없으면 그래프에 맞춰 정함)
 *   점 (0, -1) 꼭짓점     (점과 이름)
 *   ```
 *
 * 식은 eval 없이 직접 읽는다: + - * / ^, 괄호, 2x 처럼 곱하기 생략, pi π e,
 * sin cos tan sec csc cot asin acos atan sinh cosh tanh sqrt cbrt abs ln log log2 exp floor ceil round sign min max
 * 브라우저에서는 window.FluoriteGraph, Node 에서는 module.exports 로 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteGraph = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 1. 식 읽기 ---------------- */
  var FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    sec: function (v) { return 1 / Math.cos(v); }, csc: function (v) { return 1 / Math.sin(v); }, cot: function (v) { return 1 / Math.tan(v); },
    asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log, log: Math.log10, log2: Math.log2, exp: Math.exp,
    floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign
  };
  var FUNCS2 = { min: Math.min, max: Math.max, log: function (b, v) { return Math.log(v) / Math.log(b); } };
  var CONSTS = { pi: Math.PI, 'π': Math.PI, e: Math.E, tau: 2 * Math.PI };

  function tokenize(src) {
    var s = String(src).replace(/\\(?=[a-zA-Z])/g, '').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/²/g, '^2').replace(/³/g, '^3');
    var out = [], i = 0, m;
    while (i < s.length) {
      var c = s.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if ((m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)))) { out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if ((m = /^[a-zA-Zπθ]+\d?/.exec(s.slice(i)))) { out.push({ t: 'id', v: m[0] }); i += m[0].length; continue; }
      if ('+-*/^(),|{}[]'.indexOf(c) >= 0) {
        out.push({ t: c === '{' || c === '[' ? '(' : c === '}' || c === ']' ? ')' : c });
        i++; continue;
      }
      throw new Error('읽을 수 없는 글자: ' + c);
    }
    return out;
  }
  // 이어 쓴 이름(2sinx, xy, pix)을 아는 이름으로 나눈다
  function splitId(id, vars) {
    var known = Object.keys(FUNCS).concat(Object.keys(FUNCS2), Object.keys(CONSTS), vars).sort(function (a, b) { return b.length - a.length; });
    var parts = [], i = 0;
    while (i < id.length) {
      var hit = null;
      for (var k = 0; k < known.length; k++) if (id.substr(i, known[k].length) === known[k]) { hit = known[k]; break; }
      if (!hit) throw new Error('모르는 이름: ' + id.slice(i));
      parts.push(hit); i += hit.length;
    }
    return parts;
  }

  /** 식 → (변수값 객체) => 수. vars: 쓸 수 있는 변수 이름 */
  function compile(src, vars) {
    vars = vars || ['x'];
    var raw = tokenize(src), toks = [];
    raw.forEach(function (tk) {
      if (tk.t !== 'id') { toks.push(tk); return; }
      splitId(tk.v, vars).forEach(function (p) { toks.push({ t: 'id', v: p }); });
    });
    // 곱하기 생략: 2x, 2(x+1), (x+1)(x-1), x sin x, )x
    var withMul = [];
    toks.forEach(function (tk, n) {
      var prev = withMul[withMul.length - 1];
      if (prev && n > 0) {
        var leftEnds = prev.t === 'num' || prev.t === ')' || (prev.t === 'id' && !FUNCS[prev.v] && !FUNCS2[prev.v]);
        var rightStarts = tk.t === 'num' || tk.t === '(' || tk.t === 'id';
        if (leftEnds && rightStarts && !(prev.t === 'num' && tk.t === 'num')) withMul.push({ t: '*', imp: true });
      }
      withMul.push(tk);
    });
    var p = 0;
    function peek() { return withMul[p]; }
    function take(t) { var tk = withMul[p]; if (!tk || (t && tk.t !== t)) throw new Error(t ? '“' + t + '” 이(가) 있어야 합니다' : '식이 끝났습니다'); p++; return tk; }
    function expr() {
      var a = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        var op = take().t, b = term(), l = a;
        a = op === '+' ? (function (l, b) { return function (v) { return l(v) + b(v); }; })(l, b) : (function (l, b) { return function (v) { return l(v) - b(v); }; })(l, b);
      }
      return a;
    }
    function term() {
      var a = unary();
      while (peek() && (peek().t === '*' || peek().t === '/')) {
        var op = take().t, b = unary(), l = a;
        a = op === '*' ? (function (l, b) { return function (v) { return l(v) * b(v); }; })(l, b) : (function (l, b) { return function (v) { return l(v) / b(v); }; })(l, b);
      }
      return a;
    }
    function unary() {
      if (peek() && peek().t === '-') { take(); var a = unary(); return function (v) { return -a(v); }; }
      if (peek() && peek().t === '+') { take(); return unary(); }
      return power();
    }
    function power() {
      var base = atom();
      if (peek() && peek().t === '^') {
        take();
        var ex = unary();   // 2^-x, x^2^3 = x^(2^3)
        return function (v) {
          var b = base(v), e = ex(v);
          // 음수의 1/3 제곱 같은 홀수 분모 거듭제곱은 실수로 (x^(1/3))
          if (b < 0 && !Number.isInteger(e)) { var q = 1 / e; if (Number.isInteger(Math.round(q)) && Math.abs(q - Math.round(q)) < 1e-9 && Math.round(q) % 2) return -Math.pow(-b, e); }
          return Math.pow(b, e);
        };
      }
      return base;
    }
    function atom() {
      var tk = take();
      if (tk.t === 'num') { var n = tk.v; return function () { return n; }; }
      if (tk.t === '(') { var a = expr(); take(')'); return a; }
      if (tk.t === '|') { var b = expr(); take('|'); return function (v) { return Math.abs(b(v)); }; }
      if (tk.t === 'id') {
        var name = tk.v;
        if (FUNCS[name] || FUNCS2[name]) {
          // sin^2 x → (sin x)^2
          var pw = null;
          if (peek() && peek().t === '^') { take(); pw = atom(); if (peek() && peek().imp) take(); }
          var args;
          if (peek() && peek().t === '(') {
            take('(');
            args = [expr()];
            while (peek() && peek().t === ',') { take(); args.push(expr()); }
            take(')');
          } else args = [power()];   // sin x, sin 2x 는 바로 뒤 한 덩어리만
          var f = args.length === 2 && FUNCS2[name] ? FUNCS2[name] : FUNCS[name] || FUNCS2[name];
          var call = args.length === 1 ? function (v) { return f(args[0](v)); } : function (v) { return f(args[0](v), args[1](v)); };
          return pw ? function (v) { return Math.pow(call(v), pw(v)); } : call;
        }
        if (Object.prototype.hasOwnProperty.call(CONSTS, name) && vars.indexOf(name) < 0) { var c = CONSTS[name]; return function () { return c; }; }
        if (vars.indexOf(name) >= 0) return function (v) { return v[name]; };
        throw new Error('모르는 이름: ' + name);
      }
      throw new Error('여기에 “' + tk.t + '” 이(가) 올 수 없습니다');
    }
    var f = expr();
    if (p < withMul.length) throw new Error('식 끝에 남은 것이 있습니다: ' + (withMul[p].v || withMul[p].t));
    return f;
  }
  function value(src) { return compile(src, [])({}); }

  /* ---------------- 2. 블록 읽기 ---------------- */
  var RANGE_RE = /^(x|y|가로|세로)\s*[:：]\s*(.+?)\s*(?:~|\.\.|,|부터|to)\s*(.+?)\s*(?:까지)?$/i;
  var POINT_RE = /^(?:점|point)?\s*\(\s*([^,()]+(?:\([^()]*\))?[^,()]*)\s*,\s*([^()]+?(?:\([^()]*\))?[^()]*)\s*\)\s*(.*)$/i;
  function parse(source) {
    var spec = { curves: [], points: [], x: null, y: null, errors: [] };
    String(source).split('\n').forEach(function (line, n) {
      var l = line.replace(/(^|\s)(#|%|\/\/).*$/, '').trim();
      if (!l) return;
      var m;
      try {
        if ((m = RANGE_RE.exec(l))) {
          var a = value(m[2]), b = value(m[3]);
          if (!(isFinite(a) && isFinite(b)) || a === b) throw new Error('범위가 올바르지 않습니다');
          spec[/^(x|가로)$/i.test(m[1]) ? 'x' : 'y'] = [Math.min(a, b), Math.max(a, b)];
          return;
        }
        if ((m = POINT_RE.exec(l))) {
          spec.points.push({ x: value(m[1]), y: value(m[2]), label: m[3].trim() });
          return;
        }
        // y = 식, f(x) = 식, 식 만
        var label = l, body = l;
        if ((m = /^(y|[a-zA-Z](?:_?\w)?\s*\(\s*x\s*\))\s*=\s*(.+)$/.exec(l))) body = m[2];
        else if ((m = /^x\s*=\s*(.+)$/.exec(l))) {   // 세로줄 x = 2
          spec.curves.push({ label: l, vertical: value(m[1]) });
          return;
        }
        spec.curves.push({ label: label, f: compile(body, ['x']) });
      } catch (e) {
        spec.errors.push((n + 1) + '번째 줄: ' + e.message);
      }
    });
    return spec;
  }

  /* ---------------- 3. 그리기 ---------------- */
  var COLORS = ['#2e9e6b', '#7c5cd6', '#e0703a', '#2b7bd6', '#d6458a', '#9a8a1c'];
  function niceStep(span, target) {
    var raw = span / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
    return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
  }
  function fmt(v, step) {
    if (Math.abs(v) < step / 1e6) return '0';
    // π 의 배수로 잡힌 범위면 π 로 적는다
    var d = Math.max(0, -Math.floor(Math.log10(step)) + (step / Math.pow(10, Math.floor(Math.log10(step))) === 2.5 ? 1 : 0));
    return String(+v.toFixed(Math.min(d, 6))).replace('-', '−');
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  var seq = 0;
  function render(source, opts) {
    opts = opts || {};
    var spec = parse(source);
    var W = opts.width || 640, H = opts.height || 400, PAD = { l: 44, r: 16, t: 14, b: 30 };
    if (!spec.curves.length && !spec.points.length) {
      return '<div class="fl-graph fl-graph-error">' + esc(spec.errors[0] || '그릴 식이 없습니다. 예: y = x^2') + '</div>';
    }
    var X = spec.x || [-10, 10];
    var N = 600, samples = [];
    spec.curves.forEach(function (c) {
      if (!c.f) return;
      var pts = [];
      for (var k = 0; k <= N; k++) {
        var x = X[0] + (X[1] - X[0]) * k / N, y;
        try { y = c.f({ x: x }); } catch (e) { y = NaN; }
        pts.push([x, y]);
        if (isFinite(y)) samples.push(y);
      }
      c.pts = pts;
    });
    spec.points.forEach(function (pt) { if (isFinite(pt.y)) samples.push(pt.y); });
    var Y = spec.y;
    if (!Y) {
      if (samples.length) {
        samples.sort(function (a, b) { return a - b; });
        var lo = samples[Math.floor(samples.length * 0.03)], hi = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.97))];
        if (lo === hi) { lo -= 1; hi += 1; }
        // e^x, x^3 처럼 크게 뻗는 그래프는 가로 범위와 비슷한 높이로 (가운데 값 둘레)
        var xspan = X[1] - X[0];
        if (hi - lo > xspan * 2.5) {
          // 점이 가장 많이 모인 높이 xspan 의 띠를 고른다 (x^2 은 꼭짓점 둘레, e^x 는 0 위쪽, x^3 은 가운데)
          //  비슷하게 빽빽하면(100x 처럼 고르게 퍼지면) 가운데 값에 가까운 띠
          var wins = [], best = 0, j = 0, mid = samples[Math.floor(samples.length / 2)];
          for (var i = 0; i < samples.length; i++) {
            if (samples[i] < lo || samples[i] > hi) continue;
            if (j < i) j = i;
            while (j + 1 < samples.length && samples[j + 1] <= samples[i] + xspan) j++;
            wins.push([samples[i], j - i + 1]); if (j - i + 1 > best) best = j - i + 1;
          }
          var bestLo = mid - xspan / 2, dist = Infinity;
          wins.forEach(function (w) { var d = Math.abs(w[0] + xspan / 2 - mid); if (w[1] >= best * 0.9 && d < dist) { dist = d; bestLo = w[0]; } });
          // 가장 낮은(높은) 곳이 띠 바로 바깥이면 띠를 옮겨 꼭짓점이 보이게
          if (bestLo > lo && bestLo - lo < xspan * 0.3) bestLo = lo;
          else if (bestLo + xspan < hi && hi - (bestLo + xspan) < xspan * 0.3) bestLo = hi - xspan;
          lo = bestLo; hi = bestLo + xspan;
        }
        var pad = (hi - lo) * 0.12;
        Y = [lo - pad, hi + pad];
        // x축이 가까우면 보이게
        if (Y[0] > 0 && Y[0] < (Y[1] - Y[0]) * 0.5) Y[0] = -(Y[1] - Y[0]) * 0.05;
        if (Y[1] < 0 && -Y[1] < (Y[1] - Y[0]) * 0.5) Y[1] = (Y[1] - Y[0]) * 0.05;
      } else Y = [-10, 10];
    }
    var pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
    var sx = function (x) { return PAD.l + (x - X[0]) / (X[1] - X[0]) * pw; };
    var sy = function (y) { return PAD.t + (Y[1] - y) / (Y[1] - Y[0]) * ph; };
    var r1 = function (v) { return Math.round(v * 10) / 10; };
    var out = [], clip = 'fl-gclip-' + (++seq);
    out.push('<svg class="fl-graph-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc('그래프: ' + spec.curves.map(function (c) { return c.label; }).join(', ')) + '" font-family="inherit" font-size="12">');
    out.push('<defs><clipPath id="' + clip + '"><rect x="' + PAD.l + '" y="' + PAD.t + '" width="' + pw + '" height="' + ph + '"/></clipPath></defs>');
    // 눈금과 격자
    var piRange = /pi|π/i.test(source) && spec.x;
    var xs = piRange ? Math.PI / 2 : niceStep(X[1] - X[0], 10), ys = niceStep(Y[1] - Y[0], 8);
    if (piRange && (X[1] - X[0]) / xs > 16) xs = Math.PI;
    var grid = [], labels = [];
    for (var gx = Math.ceil(X[0] / xs) * xs; gx <= X[1] + 1e-9; gx += xs) {
      grid.push('M' + r1(sx(gx)) + ' ' + PAD.t + 'V' + (PAD.t + ph));
      var lx = piRange ? piLabel(gx / Math.PI) : fmt(gx, xs);
      labels.push('<text x="' + r1(sx(gx)) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(lx) + '</text>');
    }
    for (var gy = Math.ceil(Y[0] / ys) * ys; gy <= Y[1] + 1e-9; gy += ys) {
      grid.push('M' + PAD.l + ' ' + r1(sy(gy)) + 'H' + (PAD.l + pw));
      labels.push('<text x="' + (PAD.l - 6) + '" y="' + r1(sy(gy) + 4) + '" text-anchor="end">' + esc(fmt(gy, ys)) + '</text>');
    }
    out.push('<path d="' + grid.join('') + '" stroke="currentColor" stroke-opacity=".12" fill="none"/>');
    // 축
    var axes = '';
    if (X[0] <= 0 && X[1] >= 0) axes += 'M' + r1(sx(0)) + ' ' + PAD.t + 'V' + (PAD.t + ph);
    if (Y[0] <= 0 && Y[1] >= 0) axes += 'M' + PAD.l + ' ' + r1(sy(0)) + 'H' + (PAD.l + pw);
    if (axes) out.push('<path d="' + axes + '" stroke="currentColor" stroke-opacity=".55" stroke-width="1.2" fill="none"/>');
    out.push('<rect x="' + PAD.l + '" y="' + PAD.t + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="currentColor" stroke-opacity=".25"/>');
    out.push('<g fill="currentColor" fill-opacity=".7">' + labels.join('') + '</g>');
    // 곡선 – 끊어진 곳(무한대, 정의되지 않음, 갑자기 튀는 곳)에서 선을 끊는다
    out.push('<g clip-path="url(#' + clip + ')" fill="none" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">');
    var legend = [];
    spec.curves.forEach(function (c, ci) {
      var color = COLORS[ci % COLORS.length], d = '';
      if (c.vertical != null) d = 'M' + r1(sx(c.vertical)) + ' ' + PAD.t + 'V' + (PAD.t + ph);
      else {
        var pen = false, span = Y[1] - Y[0];
        for (var k = 0; k < c.pts.length; k++) {
          var y = c.pts[k][1];
          if (!isFinite(y) || Math.abs(y - Y[0] - span / 2) > span * 50) { pen = false; continue; }
          if (pen && Math.abs(y - c.pts[k - 1][1]) > span * 1.5) pen = false;   // tan x 같은 점근선
          d += (pen ? 'L' : 'M') + r1(sx(c.pts[k][0])) + ' ' + r1(sy(y));
          pen = true;
        }
      }
      out.push('<path d="' + d + '" stroke="' + color + '"/>');
      legend.push({ color: color, label: c.label });
    });
    out.push('</g>');
    spec.points.forEach(function (pt) {
      if (!isFinite(pt.x) || !isFinite(pt.y)) return;
      var px = r1(sx(pt.x)), py = r1(sy(pt.y));
      out.push('<circle cx="' + px + '" cy="' + py + '" r="4" fill="currentColor"/>');
      if (pt.label) out.push('<text x="' + (px + 7) + '" y="' + (py - 7) + '" fill="currentColor">' + esc(pt.label) + '</text>');
    });
    // 범례
    if (legend.length) {
      var lyy = PAD.t + 8, boxW = Math.min(pw - 12, 16 + 7 * Math.max.apply(null, legend.map(function (l) { return l.label.length; })) + 22);
      out.push('<g font-size="12"><rect x="' + (PAD.l + pw - boxW - 6) + '" y="' + (PAD.t + 6) + '" width="' + boxW + '" height="' + (legend.length * 18 + 8) + '" rx="4" fill="var(--bg-primary, #fff)" fill-opacity=".85" stroke="currentColor" stroke-opacity=".15"/>');
      legend.forEach(function (l, i) {
        var y0 = lyy + 9 + i * 18, x0 = PAD.l + pw - boxW + 2;
        out.push('<path d="M' + x0 + ' ' + (y0 - 4) + 'h16" stroke="' + l.color + '" stroke-width="2.4"/><text x="' + (x0 + 22) + '" y="' + y0 + '" fill="currentColor">' + esc(l.label) + '</text>');
      });
      out.push('</g>');
    }
    out.push('</svg>');
    var err = spec.errors.length ? '<div class="fl-graph-note">' + spec.errors.map(esc).join('<br>') + '</div>' : '';
    return '<div class="fl-graph">' + out.join('') + err + '</div>';
  }
  function piLabel(k) {
    var q = Math.round(k * 2);   // 반 π 단위
    if (q === 0) return '0';
    var sign = q < 0 ? '−' : '';
    q = Math.abs(q);
    if (q % 2 === 0) return sign + (q / 2 === 1 ? '' : q / 2) + 'π';
    return sign + (q === 1 ? '' : q) + 'π/2';
  }

  /* ------------------------------------------------------------------
   * 수식 계산 – $2^{10}=$ 처럼 = 로 끝난 LaTeX 의 값을 구한다 (eval 없이 직접 읽음)
   *   texValue('\\frac{1}{2}+\\sqrt{9}') → 3.5, 변수(x 등)가 있으면 null
   *   + - \times \cdot \div / ^ ! %, 괄호 () {} [] \left( \right), |x|, \frac \dfrac \sqrt \sqrt[n],
   *   \sin \cos \tan \sec \csc \cot \arcsin \arccos \arctan \sinh \cosh \tanh \ln \log \log_{b} \exp,
   *   \pi e, 30^\circ(도), 2 \times 10^{3}, 곱하기 생략(2\pi, 3(4+1))
   * ------------------------------------------------------------------ */
  var TEX_FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: function (x) { return 1 / Math.cos(x); }, csc: function (x) { return 1 / Math.sin(x); },
    cot: function (x) { return 1 / Math.tan(x); }, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    ln: Math.log, exp: Math.exp, log: function (x) { return Math.log10(x); }
  };
  function texValue(src) {
    var toks = [], m, re = /\s+|(\d+(?:\.\d*)?|\.\d+)|\\([A-Za-z]+)|\\([,;:! %{}|])|([+\-*\/^_()[\]{}|!=]|·|×|÷|π)|(.)/g;
    src = String(src);
    while ((m = re.exec(src))) {
      if (m[1]) toks.push({ t: 'num', v: parseFloat(m[1]), s: m[1] });
      else if (m[2]) {
        var c = m[2];
        if (/^(left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|displaystyle|textstyle|quad|qquad|mathrm|operatorname)$/.test(c)) { if (/^(mathrm|operatorname)$/.test(c)) toks.push({ t: 'ign' }); continue; }
        toks.push({ t: 'cmd', v: c });
      }
      else if (m[3]) { if (m[3] === '%') toks.push({ t: 'op', v: '%' }); else if (m[3] === '{' || m[3] === '}') toks.push({ t: 'op', v: m[3] === '{' ? '(' : ')' }); else if (m[3] === '|') toks.push({ t: 'op', v: '|' }); }
      else if (m[4]) toks.push({ t: 'op', v: m[4] === '·' || m[4] === '×' ? '*' : m[4] === '÷' ? '/' : m[4] === 'π' ? 'pi' : m[4] === '{' ? '(' : m[4] === '}' ? ')' : m[4] });
      else if (m[5] === 'e') toks.push({ t: 'op', v: 'e' });                // 자연상수 e (다른 글자는 변수라 계산하지 않음)
      else if (m[5] != null && m[5].trim()) toks.push({ t: 'bad', v: m[5] });
    }
    toks = toks.filter(function (k) { return k.t !== 'ign'; });
    var i = 0;
    function peek() { return toks[i]; }
    function isOp(v) { var k = toks[i]; return k && k.t === 'op' && k.v === v; }
    function isCmd(v) { var k = toks[i]; return k && k.t === 'cmd' && k.v === v; }
    function fail() { throw new Error('계산할 수 없음'); }
    function expect(v) { if (!isOp(v)) fail(); i++; }
    // { … } 또는 한 토큰. one: \frac12 처럼 TeX 가 숫자 한 자리만 인수로 받는 자리
    function group(one) {
      if (isOp('(')) { i++; var v = expr(); if (isOp(')')) i++; else fail(); return v; }
      var k = peek(); if (!k) fail();
      if (k.t === 'num') {
        if (one && k.s.length > 1 && !/\./.test(k.s)) { var d = +k.s[0]; k.s = k.s.slice(1); k.v = +k.s; return d; }
        i++; return k.v;                              // 2^10 은 뜻대로 2^{10}
      }
      return primary();
    }
    function expr() {
      var v = term();
      while (isOp('+') || isOp('-') || isCmd('pm')) { var op = peek().v; i++; var r = term(); v = op === '-' ? v - r : v + r; }
      return v;
    }
    function startsValue() {
      var k = peek(); if (!k) return false;
      if (k.t === 'num') return true;
      if (k.t === 'op') return k.v === '(' || k.v === '[' || k.v === 'pi' || k.v === 'e';
      if (k.t === 'cmd') return /^(frac|dfrac|tfrac|sqrt|pi|binom|dbinom)$/.test(k.v) || TEX_FUNCS[k.v] != null;
      return false;
    }
    function term() {
      var v = unary();
      for (;;) {
        if (isOp('*') || isCmd('cdot') || isCmd('times')) { i++; v *= unary(); }
        else if (isOp('/') || isCmd('div')) { i++; v /= unary(); }
        else if (startsValue()) v *= unary();       // 곱하기 생략
        else return v;
      }
    }
    function unary() {
      if (isOp('-')) { i++; return -unary(); }
      if (isOp('+')) { i++; return unary(); }
      return power();
    }
    function power() {
      var v = primary();
      for (;;) {
        if (isOp('^')) {
          i++;
          if (isCmd('circ')) { i++; v = v * Math.PI / 180; continue; }
          if (isOp('(') && toks[i + 1] && toks[i + 1].t === 'cmd' && toks[i + 1].v === 'circ' && toks[i + 2] && toks[i + 2].v === ')') { i += 3; v = v * Math.PI / 180; continue; }
          var e = isOp('-') ? (i++, -group()) : group();
          v = Math.pow(v, e);
        } else if (isOp('!')) { i++; if (v < 0 || v !== Math.floor(v) || v > 170) fail(); var f = 1; for (var n = 2; n <= v; n++) f *= n; v = f; }
        else if (isOp('%')) { i++; v /= 100; }
        else return v;
      }
    }
    function primary() {
      var k = peek(); if (!k) fail();
      if (k.t === 'num') { i++; return k.v; }
      if (k.t === 'op') {
        if (k.v === '(' || k.v === '[') { i++; var v = expr(); if (isOp(k.v === '(' ? ')' : ']')) i++; else fail(); return v; }
        if (k.v === '|') { i++; var a = expr(); expect('|'); return Math.abs(a); }
        if (k.v === 'pi') { i++; return Math.PI; }
        if (k.v === 'e') { i++; return Math.E; }
        fail();
      }
      if (k.t === 'cmd') {
        i++;
        if (k.v === 'pi') return Math.PI;
        if (k.v === 'binom' || k.v === 'dbinom') {
          var bn = group(true), bk = group(true);
          if (bk < 0 || bk > bn || bn !== Math.floor(bn) || bk !== Math.floor(bk)) fail();
          var c = 1; for (var q = 1; q <= bk; q++) c = c * (bn - bk + q) / q;
          return Math.round(c);
        }
        if (k.v === 'frac' || k.v === 'dfrac' || k.v === 'tfrac') { var nu = group(true), de = group(true); return nu / de; }
        if (k.v === 'sqrt') {
          var idx = 2;
          if (isOp('[')) { i++; idx = expr(); expect(']'); }
          var r = group(true);
          return idx === 3 ? Math.cbrt(r) : (r < 0 && idx % 2 === 1 ? -Math.pow(-r, 1 / idx) : Math.pow(r, 1 / idx));
        }
        if (k.v === 'lvert' || k.v === 'vert') { var b = expr(); if (isCmd('rvert') || isCmd('vert')) i++; else fail(); return Math.abs(b); }
        if (TEX_FUNCS[k.v]) {
          var fn = TEX_FUNCS[k.v], base = null, pw = null;
          if (k.v === 'log' && isOp('_')) { i++; base = group(); }
          if (isOp('^')) { i++; pw = group(); }                 // \sin^2 x
          var x = (isOp('(') || isOp('[')) ? primary() : power();
          var y = base != null ? Math.log(x) / Math.log(base) : fn(x);
          return pw != null ? Math.pow(y, pw) : y;
        }
      }
      fail();
    }
    try {
      if (toks.some(function (k) { return k.t === 'bad'; })) return null;
      // 문자 e 는 자연상수 (다른 글자가 있으면 변수 → 계산하지 않음)
      var v = expr();
      if (i < toks.length) return null;
      return isFinite(v) ? v : null;
    } catch (e) { return null; }
  }
  // 계산 결과를 보기 좋게: 유효숫자 10자리, 아주 크거나 작으면 a × 10^n (TeX)
  function texNumber(v) {
    if (v == null || !isFinite(v)) return null;
    if (Math.abs(v) < 1e-12) return '0';
    var a = Math.abs(v);
    if (a >= 1e12 || a < 1e-6) {
      var ex = Math.floor(Math.log10(a)), mant = +(v / Math.pow(10, ex)).toPrecision(6);
      if (Math.abs(mant) >= 10) { mant /= 10; ex++; }
      return String(mant) + ' \\times 10^{' + ex + '}';
    }
    var s = String(+v.toPrecision(10));
    return s.replace(/^-/, '-');
  }

  return { compile: compile, parse: parse, render: render, texValue: texValue, texNumber: texNumber };
});
