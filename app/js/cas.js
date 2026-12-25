/* Fluorite 수식 계산 엔진 – 변수 · 함수 · 미분 · 적분 · 인수분해 · 전개 · 방정식 풀이
 *
 *   노트 안에서 정의한 값으로 계산 (32)     $a = 3$, $f(x) = x^2 + 1$  →  $2a + f(2) =$  → 11
 *   미분 (48)                               $\frac{d}{dx}(x^2 \sin x) =$, $f'(x) =$
 *   적분 (48)                               $\int x e^x \,dx =$, $\int_0^1 x^2 \,dx =$
 *   인수분해 · 전개 (48)                     $\text{인수분해}(x^2 - 5x + 6) =$, $\text{전개}((x+1)^3) =$
 *   방정식 풀이 (48)                         $x^2 - 5x + 6 = 0 \Rightarrow x =$
 *
 * eval 없이 LaTeX 를 직접 읽어 식 나무로 만들고, 정해진 규칙으로만 계산한다.
 * 계산할 수 없으면 null 을 돌려주고, 수식은 원래대로 보인다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteCas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function Fail() { this.message = '계산할 수 없음'; }
  var DEBUG = typeof process !== 'undefined' && process.env && process.env.CASDEBUG;
  function fail() { if (DEBUG) console.log(new Error().stack.split('\n').slice(2, 6).join(' | ')); throw new Fail(); }

  /* ------------------------------------------------------------------
   * 유리수 · 식 나무
   *   { k: 'n', p, q }   유리수 p/q
   *   { k: 's', n }      변수 (x, a_{1}, \theta, 상수 \pi)
   *   { k: '+', a: [] }  { k: '*', a: [] }  { k: '^', b, e }  { k: 'f', f, a }
   * ------------------------------------------------------------------ */
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }
  function N(p, q) {
    if (q === undefined) q = 1;
    if (!q) fail();
    if (q < 0) { p = -p; q = -q; }
    var g = gcd(p, q) || 1;
    p /= g; q /= g;
    if (!Number.isSafeInteger(p) || !Number.isSafeInteger(q)) fail();
    return { k: 'n', p: p, q: q };
  }
  var ZERO = N(0), ONE = N(1), MONE = N(-1), HALF = N(1, 2);
  var PI = { k: 's', n: '\\pi' };
  function isN(e) { return e.k === 'n'; }
  function isNum(e, p, q) { return e.k === 'n' && e.p === p && e.q === (q || 1); }
  function nadd(a, b) { return N(a.p * b.q + b.p * a.q, a.q * b.q); }
  function nmul(a, b) { return N(a.p * b.p, a.q * b.q); }
  function S(n) { return { k: 's', n: n }; }
  function add() { return simpAdd(Array.prototype.slice.call(arguments)); }
  function mul() { return simpMul(Array.prototype.slice.call(arguments)); }
  function pow(b, e) { return simpPow(b, e); }
  function fn(f, a) { return simpFn(f, a); }
  function neg(e) { return mul(MONE, e); }
  function sub(a, b) { return add(a, neg(b)); }
  function div(a, b) { return mul(a, pow(b, MONE)); }

  // 비교·같은 항 묶기에 쓰는 글자 열쇠
  function key(e) {
    switch (e.k) {
      case 'n': return e.q === 1 ? String(e.p) : e.p + '/' + e.q;
      case 's': return e.n;
      case '+': return '+(' + e.a.map(key).join(',') + ')';
      case '*': return '*(' + e.a.map(key).join(',') + ')';
      case '^': return '^(' + key(e.b) + ',' + key(e.e) + ')';
      case 'f': return e.f + '(' + key(e.a) + ')';
    }
    return '?';
  }
  function free(e, x) {
    switch (e.k) {
      case 'n': return true;
      case 's': return e.n !== x;
      case '+': case '*': return e.a.every(function (t) { return free(t, x); });
      case '^': return free(e.b, x) && free(e.e, x);
      case 'f': return free(e.a, x);
    }
    return true;
  }
  function symbols(e, out) {
    out = out || {};
    if (e.k === 's' && e.n !== '\\pi') out[e.n] = 1;
    else if (e.k === '+' || e.k === '*') e.a.forEach(function (t) { symbols(t, out); });
    else if (e.k === '^') { symbols(e.b, out); symbols(e.e, out); }
    else if (e.k === 'f') symbols(e.a, out);
    return out;
  }

  /* ---------------- 정리 (같은 항 · 같은 밑 묶기) ---------------- */
  function rank(e) {           // 곱의 순서: 수, 변수, 괄호, 함수
    var b = e.k === '^' ? e.b : e;
    if (b.k === 'n') return 0;
    if (b.k === 's') return 1;
    if (b.k === '+') return 2;
    return 3;
  }
  function baseName(e) { var b = e.k === '^' ? e.b : e; return b.k === 's' ? b.n : key(b); }
  function degree(t) {         // 합의 순서: 차수가 높은 항부터, 상수항은 끝에
    if (t.k === 'n') return -1;
    if (t.k === 's') return 1;
    if (t.k === '^') return t.b.k === 's' && isN(t.e) ? t.e.p / t.e.q : 0;
    if (t.k === '*') return t.a.reduce(function (s, f) { return s + Math.max(0, degree(f)); }, 0);
    return 0;
  }
  function splitCoef(t) {
    if (t.k === '*' && isN(t.a[0])) return [t.a[0], t.a.length === 2 ? t.a[1] : { k: '*', a: t.a.slice(1) }];
    return [ONE, t];
  }
  function simpAdd(terms) {
    var flat = [];
    terms.forEach(function (t) { if (t.k === '+') flat.push.apply(flat, t.a); else flat.push(t); });
    var c = ZERO, map = new Map();
    flat.forEach(function (t) {
      if (isN(t)) { c = nadd(c, t); return; }
      var sc = splitCoef(t), k = key(sc[1]);
      if (map.has(k)) map.get(k)[0] = nadd(map.get(k)[0], sc[0]);
      else map.set(k, [sc[0], sc[1]]);
    });
    var out = [];
    map.forEach(function (v) { if (v[0].p !== 0) out.push(isNum(v[0], 1) ? v[1] : simpMul([v[0], v[1]])); });
    out.sort(function (a, b) {
      var ra = splitCoef(a)[1], rb = splitCoef(b)[1], na = ra.k === '*' ? ra.a.length : 1, nb = rb.k === '*' ? rb.a.length : 1;
      var ka = key(ra), kb = key(rb);
      return degree(b) - degree(a) || nb - na || (ka < kb ? -1 : ka > kb ? 1 : 0);
    });
    if (c.p !== 0) out.push(c);
    if (!out.length) return ZERO;
    return out.length === 1 ? out[0] : { k: '+', a: out };
  }
  function simpMul(factors) {
    var flat = [];
    factors.forEach(function (f) { if (f.k === '*') flat.push.apply(flat, f.a); else flat.push(f); });
    var c = ONE, map = new Map(), order = [];
    flat.forEach(function (f) {
      if (isN(f)) { c = nmul(c, f); return; }
      var b = f.k === '^' ? f.b : f, e = f.k === '^' ? f.e : ONE, k = key(b);
      if (!map.has(k)) { map.set(k, { b: b, e: [] }); order.push(k); }
      map.get(k).e.push(e);
    });
    if (c.p === 0) return ZERO;
    var out = [];
    order.forEach(function (k) {
      var it = map.get(k), p = simpPow(it.b, simpAdd(it.e));
      (p.k === '*' ? p.a : [p]).forEach(function (q) {
        if (isN(q)) c = nmul(c, q); else out.push(q);
      });
    });
    if (c.p === 0) return ZERO;
    out.sort(function (a, b) { return rank(a) - rank(b) || (baseName(a) < baseName(b) ? -1 : baseName(a) > baseName(b) ? 1 : 0); });
    if (!out.length) return c;
    if (isNum(c, 1)) return out.length === 1 ? out[0] : { k: '*', a: out };
    return { k: '*', a: [c].concat(out) };
  }
  function intRoot(n, k) {     // n 의 k 제곱근이 정수면 그 값
    if (n < 0) return k % 2 ? (function (r) { return r == null ? null : -r; })(intRoot(-n, k)) : null;
    var r = Math.round(Math.pow(n, 1 / k));
    for (var d = -1; d <= 1; d++) if (r + d >= 0 && Math.pow(r + d, k) === n) return r + d;
    return null;
  }
  function simpPow(b, e) {
    if (isN(e) && e.p === 0) return ONE;
    if (isNum(e, 1)) return b;
    if (isN(b)) {
      if (b.p === 0) { if (isN(e) && e.p < 0) fail(); return ZERO; }
      if (isNum(b, 1)) return ONE;
      if (isN(e) && e.q === 1 && Math.abs(e.p) <= 64) {
        var n = Math.abs(e.p), r = N(Math.pow(b.p, n), Math.pow(b.q, n));
        return e.p < 0 ? N(r.q, r.p) : r;
      }
      if (isN(e) && Math.abs(e.p) === 1 && e.q <= 12) {
        var rp = intRoot(b.p, e.q), rq = intRoot(b.q, e.q);
        if (rp != null && rq != null) return e.p < 0 ? N(rq, rp) : N(rp, rq);
        // √8 = 2√2 (분자가 정수인 경우)
        if (b.q === 1 && b.p > 0 && e.p === 1) {
          for (var k = Math.floor(Math.pow(b.p, 1 / e.q)) + 1; k > 1; k--) {
            var kk = Math.pow(k, e.q);
            if (b.p % kk === 0) return simpMul([N(k), { k: '^', b: N(b.p / kk), e: e }]);
          }
        }
      }
      return { k: '^', b: b, e: e };
    }
    if (b.k === '^' && isN(e) && (e.q === 1 || isN(b.e))) return simpPow(b.b, simpMul([b.e, e]));
    if (b.k === '*' && isN(e) && e.q === 1) return simpMul(b.a.map(function (f) { return simpPow(f, e); }));
    if (b.k === 'f' && b.f === 'exp') return simpFn('exp', simpMul([b.a, e]));
    return { k: '^', b: b, e: e };
  }
  // 수 · π 의 배수 꼴이면 [계수(유리수)] (sin(π/6) 같은 정확한 값에 쓴다)
  function piMultiple(a) {
    if (isN(a) && a.p === 0) return ZERO;
    if (a.k === 's' && a.n === '\\pi') return ONE;
    if (a.k === '*' && a.a.length === 2 && isN(a.a[0]) && a.a[1].k === 's' && a.a[1].n === '\\pi') return a.a[0];
    return null;
  }
  var R2 = { k: '^', b: N(2), e: HALF }, R3 = { k: '^', b: N(3), e: HALF };
  function sinPi(c) {           // sin(cπ) 의 정확한 값 (c 의 분모가 1·2·3·4·6 일 때)
    var t = ((c.p % (2 * c.q)) + 2 * c.q) % (2 * c.q);   // 0 ≤ t/q < 2
    var deg = t * 180 / c.q;
    if (deg !== Math.round(deg)) return null;
    var sign = deg >= 180 ? -1 : 1, d = deg % 180;
    if (d > 90) d = 180 - d;
    var v = { 0: ZERO, 30: HALF, 45: simpMul([HALF, R2]), 60: simpMul([HALF, R3]), 90: ONE }[d];
    return v ? simpMul([N(sign), v]) : null;
  }
  function simpFn(f, a) {
    var c;
    switch (f) {
      case 'exp':
        if (isN(a) && a.p === 0) return ONE;
        if (a.k === 'f' && a.f === 'ln') return a.a;
        break;
      case 'ln':
        if (isNum(a, 1)) return ZERO;
        if (a.k === 'f' && a.f === 'exp') return a.a;
        if (isN(a) && a.p <= 0) fail();
        break;
      case 'lnabs':
        if (isN(a)) return a.p === 0 ? fail() : simpFn('ln', N(Math.abs(a.p), a.q));
        if (a.k === 'f' && a.f === 'exp') return a.a;
        break;
      case 'abs':
        if (isN(a)) return N(Math.abs(a.p), a.q);
        break;
      case 'sin':
        if ((c = piMultiple(a))) { var s = sinPi(c); if (s) return s; }
        if (splitCoef(a)[0].p < 0) return neg(simpFn('sin', neg(a)));
        break;
      case 'cos':
        if ((c = piMultiple(a))) { var co = sinPi(nadd(c, HALF)); if (co) return co; }
        if (splitCoef(a)[0].p < 0) return simpFn('cos', neg(a));
        break;
      case 'tan':
        if ((c = piMultiple(a))) {
          var sn = sinPi(c), cs = sinPi(nadd(c, HALF));
          if (sn && cs) { if (isN(cs) && cs.p === 0) fail(); return simpMul([sn, simpPow(cs, MONE)]); }
        }
        if (splitCoef(a)[0].p < 0) return neg(simpFn('tan', neg(a)));
        break;
      case 'arcsin': case 'arctan': case 'sinh': case 'tanh':
        if (isN(a) && a.p === 0) return ZERO;
        break;
      case 'cosh':
        if (isN(a) && a.p === 0) return ONE;
        break;
      case 'arccos':
        if (isNum(a, 1)) return ZERO;
        break;
    }
    return { k: 'f', f: f, a: a };
  }
  function simp(e) {
    switch (e.k) {
      case '+': return simpAdd(e.a.map(simp));
      case '*': return simpMul(e.a.map(simp));
      case '^': return simpPow(simp(e.b), simp(e.e));
      case 'f': return simpFn(e.f, simp(e.a));
    }
    return e;
  }

  /* ---------------- 전개 ---------------- */
  function terms(e) { return e.k === '+' ? e.a : [e]; }
  function mulOut(a, b) {
    var out = [];
    terms(a).forEach(function (x) { terms(b).forEach(function (y) { out.push(simpMul([x, y])); }); });
    return simpAdd(out);
  }
  function expand(e) {
    switch (e.k) {
      case '+': return simpAdd(e.a.map(expand));
      case '*': return e.a.map(expand).reduce(mulOut, ONE);
      case '^': {
        var b = expand(e.b);
        if (isN(e.e) && e.e.q === 1 && b.k === '+' && Math.abs(e.e.p) <= 12) {
          var r = ONE;
          for (var i = 0; i < Math.abs(e.e.p); i++) r = mulOut(r, b);
          return e.e.p < 0 ? simpPow(r, MONE) : r;
        }
        return simpPow(b, expand(e.e));
      }
      case 'f': return simpFn(e.f, expand(e.a));
    }
    return e;
  }

  /* ---------------- 값 (수치) ---------------- */
  var FN = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: function (x) { return 1 / Math.cos(x); }, csc: function (x) { return 1 / Math.sin(x); },
    cot: function (x) { return 1 / Math.tan(x); }, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, lnabs: function (x) { return Math.log(Math.abs(x)); },
    log: Math.log10, abs: Math.abs
  };
  function ev(e, vals) {
    switch (e.k) {
      case 'n': return e.p / e.q;
      case 's':
        if (e.n === '\\pi') return Math.PI;
        if (vals && Object.prototype.hasOwnProperty.call(vals, e.n)) return vals[e.n];
        return NaN;
      case '+': return e.a.reduce(function (s, t) { return s + ev(t, vals); }, 0);
      case '*': return e.a.reduce(function (s, t) { return s * ev(t, vals); }, 1);
      case '^': {
        var b = ev(e.b, vals), x = ev(e.e, vals);
        if (b < 0 && isN(e.e) && e.e.q % 2 === 1) { var r = Math.pow(-b, x); return e.e.p % 2 ? -r : r; }   // 음수의 세제곱근
        return Math.pow(b, x);
      }
      case 'f': return FN[e.f] ? FN[e.f](ev(e.a, vals)) : NaN;
    }
    return NaN;
  }
  function subst(e, map) {      // 변수 → 식
    switch (e.k) {
      case 's': return Object.prototype.hasOwnProperty.call(map, e.n) ? map[e.n] : e;
      case '+': return simpAdd(e.a.map(function (t) { return subst(t, map); }));
      case '*': return simpMul(e.a.map(function (t) { return subst(t, map); }));
      case '^': return simpPow(subst(e.b, map), subst(e.e, map));
      case 'f': return simpFn(e.f, subst(e.a, map));
    }
    return e;
  }

  /* ---------------- 미분 ---------------- */
  function d(e, x) {
    switch (e.k) {
      case 'n': return ZERO;
      case 's': return e.n === x ? ONE : ZERO;
      case '+': return simpAdd(e.a.map(function (t) { return d(t, x); }));
      case '*': {
        var out = [];
        e.a.forEach(function (f, i) {
          if (free(f, x)) return;
          out.push(simpMul(e.a.map(function (g, j) { return i === j ? d(g, x) : g; })));
        });
        return simpAdd(out);
      }
      case '^': {
        if (free(e.e, x)) return mul(e.e, pow(e.b, add(e.e, MONE)), d(e.b, x));
        if (free(e.b, x)) return mul(e, fn('ln', e.b), d(e.e, x));
        return mul(e, add(mul(d(e.e, x), fn('ln', e.b)), mul(e.e, d(e.b, x), pow(e.b, MONE))));
      }
      case 'f': {
        var u = e.a, du = d(u, x);
        if (isN(du) && du.p === 0) return ZERO;
        var g;
        switch (e.f) {
          case 'sin': g = fn('cos', u); break;
          case 'cos': g = neg(fn('sin', u)); break;
          case 'tan': g = pow(fn('cos', u), N(-2)); break;
          case 'sec': g = mul(fn('sin', u), pow(fn('cos', u), N(-2))); break;
          case 'csc': g = neg(mul(fn('cos', u), pow(fn('sin', u), N(-2)))); break;
          case 'cot': g = neg(pow(fn('sin', u), N(-2))); break;
          case 'exp': g = e; break;
          case 'ln': case 'lnabs': g = pow(u, MONE); break;
          case 'log': g = pow(mul(u, fn('ln', N(10))), MONE); break;
          case 'arcsin': g = pow(sub(ONE, pow(u, N(2))), N(-1, 2)); break;
          case 'arccos': g = neg(pow(sub(ONE, pow(u, N(2))), N(-1, 2))); break;
          case 'arctan': g = pow(add(ONE, pow(u, N(2))), MONE); break;
          case 'sinh': g = fn('cosh', u); break;
          case 'cosh': g = fn('sinh', u); break;
          case 'tanh': g = pow(fn('cosh', u), N(-2)); break;
          case 'abs': g = mul(u, pow(fn('abs', u), MONE)); break;
          default: fail();
        }
        return mul(g, du);
      }
    }
    fail();
  }

  /* ---------------- 적분 ---------------- */
  function linear(u, x) {       // u = a x + b (a, b 는 x 와 무관) 이면 [a, b]
    var a = d(u, x);
    if (!free(a, x) || (isN(a) && a.p === 0)) return null;
    return [a, expand(sub(u, mul(a, S(x))))];
  }
  function polyDeg(e, x) {      // x 에 대한 다항식이면 차수, 아니면 -1
    if (free(e, x)) return 0;
    if (e.k === 's') return 1;
    if (e.k === '^' && e.b.k === 's' && e.b.n === x && isN(e.e) && e.e.q === 1 && e.e.p > 0) return e.e.p;
    if (e.k === '*') { var s = 0; for (var i = 0; i < e.a.length; i++) { var k = polyDeg(e.a[i], x); if (k < 0) return -1; s += k; } return s; }
    if (e.k === '+') { var m = 0; for (var j = 0; j < e.a.length; j++) { var q = polyDeg(e.a[j], x); if (q < 0) return -1; m = Math.max(m, q); } return m; }
    return -1;
  }
  // 한 번 적분하면 다시 같은 꼴이 되는 함수 (부분적분 표에 쓴다): sin · cos · exp (안은 일차식), c^(일차식)
  function cyclic(g, x) {
    if (g.k === 'f' && /^(sin|cos|exp|sinh|cosh)$/.test(g.f)) return !!linear(g.a, x);
    if (g.k === '^' && free(g.b, x) && linear(g.e, x)) return true;
    return false;
  }
  function integrate(e, x) {
    e = expand(simp(e));
    if (e.k === '+') return simpAdd(e.a.map(function (t) { return integrate(t, x); }));
    var c = [], v = [];
    (e.k === '*' ? e.a : [e]).forEach(function (f) { (free(f, x) ? c : v).push(f); });
    var body = v.length === 0 ? null : v.length === 1 ? v[0] : { k: '*', a: v };
    return simpMul(c.concat([intVar(body, x)]));
  }
  function intVar(v, x) {
    var X = S(x), lin, n;
    if (!v) return X;
    if (v.k === 's' && v.n === x) return mul(HALF, pow(X, N(2)));
    // (ax+b)^n · x^n
    if (v.k === '^' && free(v.e, x) && (lin = linear(v.b, x))) {
      n = v.e;
      if (isNum(n, -1)) return div(fn('lnabs', v.b), lin[0]);
      return div(pow(v.b, add(n, ONE)), mul(lin[0], add(n, ONE)));
    }
    // c^(ax+b)
    if (v.k === '^' && free(v.b, x) && (lin = linear(v.e, x))) return div(v, mul(lin[0], fn('ln', v.b)));
    // 1/(x^2 + k) (k > 0) → arctan
    if (v.k === '^' && isNum(v.e, -1) && v.b.k === '+') {
      var q = polyCoeffs(v.b, x);
      if (q && q.length === 3 && q[1].p === 0 && q[0].p > 0 && q[2].p * q[0].q * q[0].p * q[2].q > 0) {
        var k = mul(q[0], pow(q[2], MONE)), rk = pow(k, HALF);      // (a x^2 + c) = c (1 + (x/√k)^2) 꼴 → (1/(a√k)) arctan(x/√k)
        return div(fn('arctan', div(X, rk)), mul(q[2], rk));
      }
    }
    if (v.k === 'f' && (lin = linear(v.a, x))) {
      var u = v.a, a = lin[0], F;
      switch (v.f) {
        case 'sin': F = neg(fn('cos', u)); break;
        case 'cos': F = fn('sin', u); break;
        case 'exp': F = v; break;
        case 'tan': F = neg(fn('lnabs', fn('cos', u))); break;
        case 'sinh': F = fn('cosh', u); break;
        case 'cosh': F = fn('sinh', u); break;
        case 'ln': case 'lnabs': F = sub(mul(u, v), u); break;
        default: fail();
      }
      return div(F, a);
    }
    // 1/cos^2(ax+b) → tan
    if (v.k === '^' && isNum(v.e, -2) && v.b.k === 'f' && v.b.f === 'cos' && (lin = linear(v.b.a, x))) return div(fn('tan', v.b.a), lin[0]);
    if (v.k === '*') {
      var fs = v.a;
      // 다항식 × (sin · cos · exp) → 부분적분 표
      var gi = fs.findIndex(function (f) { return cyclic(f, x); });
      if (gi >= 0) {
        var P = simpMul(fs.filter(function (f, i) { return i !== gi; }));
        if (polyDeg(P, x) >= 0) {
          var out = [], G = fs[gi], sign = 1;
          for (var i = 0; i < 12 && !(isN(P) && P.p === 0); i++) {
            G = intVar(G, x);
            out.push(mul(N(sign), P, G));
            P = d(P, x); sign = -sign;
          }
          return simpAdd(out);
        }
      }
      // x^n ln x
      var li = fs.findIndex(function (f) { return f.k === 'f' && (f.f === 'ln' || f.f === 'lnabs') && f.a.k === 's' && f.a.n === x; });
      if (li >= 0 && fs.length === 2) {
        var o = fs[1 - li];
        n = o.k === 's' && o.n === x ? ONE : o.k === '^' && o.b.k === 's' && o.b.n === x && isN(o.e) ? o.e : null;
        if (n) {
          if (isNum(n, -1)) return mul(HALF, pow(fs[li], N(2)));
          var n1 = add(n, ONE);
          return sub(div(mul(pow(X, n1), fs[li]), n1), div(pow(X, n1), pow(n1, N(2))));
        }
      }
      // sin · cos 같은 곱은 x 에 관한 다항식이 아니면 포기
    }
    fail();
  }
  function simpson(f, a, b) {   // 수치 적분 (기호 적분이 안 될 때)
    var n = 2000, h = (b - a) / n, s = f(a) + f(b);
    for (var i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
    return s * h / 3;
  }

  /* ---------------- 다항식 · 인수분해 · 풀이 ---------------- */
  // x 에 대한 다항식의 계수 (수만) [a0, a1, …], 아니면 null
  function polyCoeffs(e, x) {
    e = expand(e);
    var co = [];
    var ok = terms(e).every(function (t) {
      var sc = splitCoef(t), rest = sc[1], n;
      if (isN(t)) { rest = null; sc = [t]; }
      if (!rest) n = 0;
      else if (rest.k === 's' && rest.n === x) n = 1;
      else if (rest.k === '^' && rest.b.k === 's' && rest.b.n === x && isN(rest.e) && rest.e.q === 1 && rest.e.p > 0) n = rest.e.p;
      else return false;
      if (n > 40) return false;
      while (co.length <= n) co.push(ZERO);
      co[n] = nadd(co[n], sc[0]);
      return true;
    });
    if (!ok) return null;
    while (co.length > 1 && co[co.length - 1].p === 0) co.pop();
    return co;
  }
  function polyFrom(co, x) {
    return simpAdd(co.map(function (c, i) { return simpMul([c, simpPow(S(x), N(i))]); }));
  }
  function lcm(a, b) { return a / gcd(a, b) * b; }
  function intCoeffs(co) {      // 유리수 계수 → 정수 계수 (공약수 뺌)
    var L = co.reduce(function (s, c) { return lcm(s, c.q); }, 1);
    var ints = co.map(function (c) { return c.p * (L / c.q); });
    var g = ints.reduce(function (s, n) { return gcd(s, n); }, 0) || 1;
    if (ints[ints.length - 1] < 0) g = -g;
    return ints.map(function (n) { return n / g; });
  }
  function divisors(n) {
    n = Math.abs(n);
    if (n > 1e7) return null;
    var out = [];
    for (var i = 1; i * i <= n; i++) if (n % i === 0) { out.push(i); if (i * i !== n) out.push(n / i); }
    return out;
  }
  function hornerQ(c, r) {       // 정수 계수 c 를 x = r(유리수) 에서 계산 (정확)
    var v = ZERO;
    for (var i = c.length - 1; i >= 0; i--) v = nadd(nmul(v, r), N(c[i]));
    return v;
  }
  function deflate(c, r) {       // c ÷ (x - r) (r 은 근), 결과는 유리수 계수
    var out = [], acc = ZERO;
    for (var i = c.length - 1; i >= 1; i--) { acc = nadd(nmul(acc, r), c[i]); out.unshift(acc); }
    return out;
  }
  // 유리근을 모두 찾는다: { roots: [[유리수, 겹침]], rest: 정수 계수 }
  function rationalRoots(ints) {
    var roots = [], c = ints.slice();
    while (c.length > 1 && c[0] === 0) { c.shift(); add1(roots, ZERO); }
    var guard = 0;
    for (;;) {
      if (c.length <= 1 || guard++ > 40) break;
      var ps = divisors(c[0]), qs = divisors(c[c.length - 1]);
      if (!ps || !qs) break;
      var found = null;
      for (var i = 0; i < ps.length && !found; i++) for (var j = 0; j < qs.length && !found; j++) {
        [1, -1].forEach(function (s) { if (!found) { var r = N(s * ps[i], qs[j]); if (hornerQ(c, r).p === 0) found = r; } });
      }
      if (!found) break;
      add1(roots, found);
      c = intCoeffs(deflate(c.map(function (n) { return N(n); }), found));
    }
    return { roots: roots, rest: c };
  }
  function add1(list, r) {
    var it = list.find(function (x) { return x[0].p === r.p && x[0].q === r.q; });
    if (it) it[1]++; else list.push([r, 1]);
  }

  function factor(e) {
    e = expand(e);
    var vars = Object.keys(symbols(e));
    var ts = terms(e);
    // 1) 공통인수: 계수의 최대공약수, 변수마다 가장 낮은 차수
    var mons = ts.map(function (t) {
      var sc = isN(t) ? [t, null] : splitCoef(t), m = {};
      if (sc[1]) (sc[1].k === '*' ? sc[1].a : [sc[1]]).forEach(function (f) {
        var b = f.k === '^' ? f.b : f, x = f.k === '^' ? f.e : ONE;
        if (b.k !== 's' || !isN(x) || x.q !== 1 || x.p < 0) fail();
        m[b.n] = x.p;
      });
      return { c: sc[0], m: m };
    });
    var minExp = {};
    vars.forEach(function (v) { minExp[v] = Math.min.apply(null, mons.map(function (m) { return m.m[v] || 0; })); });
    var numG = mons.reduce(function (s, m) { return gcd(s, m.c.p); }, 0) || 1;
    var denL = mons.reduce(function (s, m) { return lcm(s, m.c.q); }, 1);
    var lead = mons[0].c.p < 0 ? -1 : 1;
    var content = N(lead * numG, denL);
    var monomial = simpMul(vars.map(function (v) { return simpPow(S(v), N(minExp[v])); }));
    var rest = expand(div(div(e, content), monomial));
    var parts = [content, monomial];
    var rv = Object.keys(symbols(rest));
    if (rv.length === 1) parts = parts.concat(factorUni(rest, rv[0]));
    else if (rv.length === 2) parts = parts.concat(factorHomog(rest, rv[0], rv[1]) || [rest]);
    else parts.push(rest);
    return { k: 'fac', parts: parts };
  }
  function factorUni(e, x) {
    var co = polyCoeffs(e, x);
    if (!co) return [e];
    var ints = intCoeffs(co), rr = rationalRoots(ints), out = [];
    var lc = ints[ints.length - 1] / (rr.rest[rr.rest.length - 1] * rr.roots.reduce(function (s, r) { return s * Math.pow(r[0].q, r[1]); }, 1));
    if (lc !== 1) out.push(N(lc));
    rr.roots.forEach(function (r) {
      var f = simpAdd([simpMul([N(r[0].q), S(x)]), N(-r[0].p)]);   // (q x - p)
      out.push(r[1] > 1 ? { k: '^', b: f, e: N(r[1]) } : f);
    });
    if (rr.rest.length > 1) out.push(polyFrom(rr.rest.map(function (n) { return N(n); }), x));
    return out;
  }
  // 두 변수 동차식 (x^2 - y^2, x^2 + 2xy + y^2 …): y = 1 로 놓고 한 변수처럼 인수분해한 뒤 되돌린다
  function factorHomog(e, x, y) {
    var ts = terms(e), deg = null;
    for (var i = 0; i < ts.length; i++) {
      var dx = polyDeg(ts[i], x), dy = polyDeg(ts[i], y);
      if (dx < 0 || dy < 0) return null;
      if (deg == null) deg = dx + dy; else if (deg !== dx + dy) return null;
    }
    var one = {}; one[y] = ONE;
    var uni = factorUni(subst(e, one), x), total = 0, out = [];
    uni.forEach(function (f) {
      if (isN(f)) { out.push(f); return; }
      var base = f.k === '^' && isN(f.e) && f.b.k === '+' ? f.b : f, m = base === f ? 1 : f.e.p;
      var co = polyCoeffs(base, x);
      if (!co) return out.push(f);
      var n = co.length - 1;
      var h = simpAdd(co.map(function (c, k) { return simpMul([c, simpPow(S(x), N(k)), simpPow(S(y), N(n - k))]); }));
      total += n * m;
      out.push(m > 1 ? { k: '^', b: h, e: N(m) } : h);
    });
    if (total < deg) out.push(simpPow(S(y), N(deg - total)));
    return out;
  }
  function solve(e, x) {        // e = 0 의 실근 (TeX 조각 배열), 풀 수 없으면 null
    var co = polyCoeffs(e, x);
    if (!co || co.length < 2) return null;
    var ints = intCoeffs(co), rr = rationalRoots(ints), out = [];
    rr.roots.forEach(function (r) { out.push({ v: r[0].p / r[0].q, t: tex(r[0]) }); });
    var rest = rr.rest;
    if (rest.length === 3) {
      var a = rest[2], b = rest[1], c = rest[0], D = b * b - 4 * a * c;
      if (D >= 0) {
        var k = 1, m = D;
        for (var f = Math.floor(Math.sqrt(D)); f > 1; f--) if (D % (f * f) === 0) { k = f; m = D / (f * f); break; }
        var g = gcd(gcd(Math.abs(b), k), Math.abs(2 * a)), B = -b / g, K = k / g, A2 = 2 * a / g;
        if (A2 < 0) { B = -B; A2 = -A2; }
        var rad = (K === 1 ? '' : K) + '\\sqrt{' + m + '}';
        var num = (B ? B + ' \\pm ' : '\\pm ') + rad;
        var r1 = (-b - Math.sqrt(D)) / (2 * a), r2 = (-b + Math.sqrt(D)) / (2 * a);
        out.push({ v: Math.min(r1, r2), t: A2 === 1 ? num : '\\frac{' + num + '}{' + A2 + '}', both: true });
      }
    } else if (rest.length > 3) {
      // 수치로: 부호가 바뀌는 곳을 찾아 이분법
      var P = function (t) { var v = 0; for (var i = rest.length - 1; i >= 0; i--) v = v * t + rest[i]; return v; };
      var lo = -1000, step = 0.01, prev = P(lo);
      for (var t = lo + step; t <= 1000; t += step) {
        var cur = P(t);
        if (prev === 0 || prev * cur < 0) {
          var aa = t - step, bb = t;
          for (var it = 0; it < 80; it++) { var mid = (aa + bb) / 2; if (P(aa) * P(mid) <= 0) bb = mid; else aa = mid; }
          var root = (aa + bb) / 2;
          out.push({ v: root, t: '\\approx ' + numTex(root) });
        }
        prev = cur;
        if (step < 1 && Math.abs(t) > 20) step = 0.1;
      }
    }
    out.sort(function (p, q) { return p.v - q.v; });
    if (!out.length) return [];
    return out.map(function (o) { return o.t; });
  }

  /* ------------------------------------------------------------------
   * TeX 로 쓰기
   * ------------------------------------------------------------------ */
  function numTex(v) {
    if (Math.abs(v) < 1e-12) return '0';
    var a = Math.abs(v);
    if (a >= 1e12 || a < 1e-6) {
      var ex = Math.floor(Math.log10(a)), mant = +(v / Math.pow(10, ex)).toPrecision(6);
      if (Math.abs(mant) >= 10) { mant /= 10; ex++; }
      return mant + ' \\times 10^{' + ex + '}';
    }
    return String(+v.toPrecision(10));
  }
  function ratTex(e) { return e.q === 1 ? String(e.p) : (e.p < 0 ? '-' : '') + '\\frac{' + Math.abs(e.p) + '}{' + e.q + '}'; }
  function negPart(t) {
    if (isN(t) && t.p < 0) return [true, N(-t.p, t.q)];
    if (t.k === '*' && isN(t.a[0]) && t.a[0].p < 0) {
      var c = N(-t.a[0].p, t.a[0].q), rest = t.a.slice(1);
      return [true, isNum(c, 1) ? (rest.length === 1 ? rest[0] : { k: '*', a: rest }) : { k: '*', a: [c].concat(rest) }];
    }
    return [false, t];
  }
  var FN_TEX = { sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot', arcsin: '\\arcsin', arccos: '\\arccos',
    arctan: '\\arctan', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', log: '\\log' };
  function simpleArg(a) {        // \sin x · \sin 2x 처럼 괄호 없이 써도 되는 인수
    if (a.k === 's' || (isN(a) && a.p >= 0 && a.q === 1)) return true;
    if (a.k === '*') return a.a.every(function (f, i) { return f.k === 's' || (i === 0 && isN(f) && f.q === 1 && f.p > 0); });
    return false;
  }
  function fnTex(e, power) {
    var p = power ? '^{' + power + '}' : '';
    if (e.f === 'exp') return isNum(e.a, 1) && !power ? 'e' : power ? '\\left(e^{' + tex(e.a) + '}\\right)' + p : 'e^{' + tex(e.a) + '}';
    if (e.f === 'lnabs') return '\\ln' + p + '\\left|' + tex(e.a) + '\\right|';
    if (e.f === 'abs') return '\\left|' + tex(e.a) + '\\right|' + p;
    var name = FN_TEX[e.f] || '\\operatorname{' + e.f + '}';
    return name + p + (simpleArg(e.a) ? ' ' + tex(e.a) : '\\left(' + tex(e.a) + '\\right)');
  }
  function factorTex(f) {
    if (f.k === '+') return '\\left(' + tex(f) + '\\right)';
    if (isN(f) && (f.p < 0 || f.q !== 1)) return '\\left(' + ratTex(f) + '\\right)';
    return tex(f);
  }
  function joinFactors(list) {
    var s = '';
    list.forEach(function (f, i) {
      var t = factorTex(f);
      if (i === 0) s = t;
      else s += (/^[0-9]/.test(t) ? ' \\cdot ' : ' ') + t;
    });
    return s;
  }
  function powTex(b, e) {
    if (isN(e) && e.p < 0) return '\\frac{1}{' + (isNum(e, -1) ? tex(b) : powTex(b, N(-e.p, e.q))) + '}';
    if (isNum(e, 1)) return factorTex(b);
    if (isN(e) && e.p === 1 && e.q === 2) return '\\sqrt{' + tex(b) + '}';
    if (isN(e) && e.p === 1 && e.q > 2) return '\\sqrt[' + e.q + ']{' + tex(b) + '}';
    if (b.k === 'f' && b.f !== 'abs' && b.f !== 'exp' && isN(e) && e.q === 1) return fnTex(b, tex(e));
    var bt = b.k === 's' || (isN(b) && b.p > 0 && b.q === 1) ? tex(b) : '\\left(' + tex(b) + '\\right)';
    return bt + '^{' + tex(e) + '}';
  }
  function mulTex(e) {
    var c = isN(e.a[0]) ? e.a[0] : ONE, fs = isN(e.a[0]) ? e.a.slice(1) : e.a, num = [], den = [];
    fs.forEach(function (f) {
      if (f.k === '^' && isN(f.e) && f.e.p < 0) den.push(isNum(f.e, -1) ? f.b : { k: '^', b: f.b, e: N(-f.e.p, f.e.q) });
      else num.push(f);
    });
    var sign = c.p < 0 ? '-' : '', P = Math.abs(c.p), Q = c.q;
    if (den.length || Q !== 1) {
      var nt = num.length ? (P !== 1 ? P + ' ' : '') + joinFactors(num) : String(P);
      var dt = (Q !== 1 ? Q + (den.length ? ' ' : '') : '') + (den.length ? joinFactors(den.length === 1 && den[0].k === '+' ? [den[0]] : den) : '');
      if (den.length === 1 && den[0].k === '+' && Q === 1) dt = tex(den[0]);
      return sign + '\\frac{' + nt + '}{' + dt + '}';
    }
    return sign + (P !== 1 ? P + (num.length && /^[0-9]/.test(factorTex(num[0])) ? ' \\cdot ' : '') : '') + joinFactors(num);
  }
  function tex(e) {
    switch (e.k) {
      case 'n': return ratTex(e);
      case 's': return e.n;
      case '+': {
        var s = '';
        e.a.forEach(function (t, i) {
          var np = negPart(t), bt = tex(np[1]);
          s += i === 0 ? (np[0] ? '-' : '') + bt : (np[0] ? ' - ' : ' + ') + bt;
        });
        return s;
      }
      case '*': return mulTex(e);
      case '^': return powTex(e.b, e.e);
      case 'f': return fnTex(e);
      case 'fac': {
        var c = ONE, list = [];
        e.parts.forEach(function (p) {
          if (isN(p)) c = nmul(c, p);
          else (p.k === '*' ? p.a : [p]).forEach(function (q) { if (isN(q)) c = nmul(c, q); else list.push(q); });
        });
        if (!list.length) return ratTex(c);
        if (list.length === 1 && list[0].k === '+' && isNum(c, 1)) return tex(list[0]);
        var head = isNum(c, 1) ? '' : isNum(c, -1) ? '-' : ratTex(c) + ' ';
        return head + list.map(function (f) { return f.k === '^' ? powTex(f.b, f.e) : factorTex(f); }).join(' ');
      }
    }
    return '';
  }

  /* ------------------------------------------------------------------
   * LaTeX 읽기
   * ------------------------------------------------------------------ */
  var GREEK = 'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Sigma Phi Psi Omega'.split(' ');
  var FUNCS = { sin: 1, cos: 1, tan: 1, sec: 1, csc: 1, cot: 1, arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1, ln: 1, log: 1, exp: 1 };
  var IGNORE = /^(left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|displaystyle|textstyle|quad|qquad|mathrm|mathit|operatorname|limits)$/;
  function tokenize(src) {
    var toks = [], m, re = /\s+|(\d+(?:\.\d*)?|\.\d+)|\\([A-Za-z]+)\s*|\\([,;:! %{}|])|\\text\s*\{([^{}]*)\}|([A-Za-z])|([+\-*\/^_()[\]{}|!=',<>]|·|×|÷|π|−)|(.)/g;
    src = String(src);
    while ((m = re.exec(src))) {
      if (m[1]) {
        var s = m[1], dot = s.indexOf('.');
        toks.push({ t: 'num', v: dot < 0 ? N(+s) : N(+s.replace('.', ''), Math.pow(10, s.length - dot - 1)), s: s });
      } else if (m[2]) {
        if (IGNORE.test(m[2])) continue;
        toks.push({ t: 'cmd', v: m[2] });
      } else if (m[3]) {
        if (m[3] === '{' || m[3] === '}') toks.push({ t: 'op', v: m[3] === '{' ? '(' : ')' });
        else if (m[3] === '|') toks.push({ t: 'op', v: '|' });
        else if (m[3] === '%') toks.push({ t: 'op', v: '%' });
      } else if (m[4] != null) {
        if (m[4].trim()) toks.push({ t: 'txt', v: m[4].trim() });
      } else if (m[5]) toks.push({ t: 'let', v: m[5] });
      else if (m[6]) toks.push({ t: 'op', v: m[6] === '·' || m[6] === '×' ? '*' : m[6] === '÷' ? '/' : m[6] === '−' ? '-' : m[6] === 'π' ? 'pi' : m[6] === '{' ? '(' : m[6] === '}' ? ')' : m[6] });
      else if (m[7] && m[7].trim()) toks.push({ t: 'bad', v: m[7] });
    }
    return toks;
  }
  // ctx: { vars: {이름: 식}, funcs: {이름: {param, body}}, bound: 미분·적분 변수 }
  function parse(src, ctx) {
    ctx = ctx || {};
    var toks = tokenize(src), i = 0;
    if (toks.some(function (k) { return k.t === 'bad'; })) fail();
    function peek(o) { return toks[i + (o || 0)]; }
    function isOp(v, o) { var k = toks[i + (o || 0)]; return k && k.t === 'op' && k.v === v; }
    function isCmd(v) { var k = toks[i]; return k && k.t === 'cmd' && k.v === v; }
    function expect(v) { if (!isOp(v)) fail(); i++; }
    function group() {               // { … } 또는 한 토큰 (x^2, \frac12)
      if (isOp('(')) { i++; var v = expr(); expect(')'); return v; }
      var k = peek(); if (!k) fail();
      if (k.t === 'num') {
        if (k.s.length > 1 && !/\./.test(k.s)) { var dg = N(+k.s[0]); k.s = k.s.slice(1); k.v = N(+k.s); return dg; }
        i++; return k.v;
      }
      return primary();
    }
    function rawGroup() {            // 아래첨자 글자 그대로 (a_{12} → a_{12})
      if (isOp('(')) {
        var depth = 0, s = '';
        for (;;) {
          var k = toks[i++]; if (!k) fail();
          if (k.t === 'op' && k.v === '(') { if (depth++) s += '{'; continue; }
          if (k.t === 'op' && k.v === ')') { if (--depth === 0) break; s += '}'; continue; }
          s += k.t === 'cmd' ? '\\' + k.v + ' ' : k.t === 'num' ? k.s : k.v;
        }
        return s.trim();
      }
      var t = toks[i++]; if (!t) fail();
      return t.t === 'cmd' ? '\\' + t.v : t.t === 'num' ? t.s : t.v;
    }
    function expr() {
      var v = term();
      while (isOp('+') || isOp('-')) { var op = peek().v; i++; var r = term(); v = op === '-' ? sub(v, r) : add(v, r); }
      return v;
    }
    function startsValue() {
      var k = peek(); if (!k) return false;
      if (k.t === 'num' || k.t === 'let') return true;
      if (k.t === 'op') return k.v === '(' || k.v === 'pi';
      if (k.t === 'cmd') return /^(frac|dfrac|tfrac|sqrt|pi|infty)$/.test(k.v) || FUNCS[k.v] || GREEK.indexOf(k.v) >= 0;
      return false;
    }
    function term() {
      var v = unary();
      for (;;) {
        if (isOp('*') || isCmd('cdot') || isCmd('times')) { i++; v = mul(v, unary()); }
        else if (isOp('/') || isCmd('div')) { i++; v = div(v, unary()); }
        else if (startsValue()) v = mul(v, power());      // 곱하기 생략
        else return v;
      }
    }
    function unary() {
      if (isOp('-')) { i++; return neg(unary()); }
      if (isOp('+')) { i++; return unary(); }
      return power();
    }
    function power() {
      var v = primary();
      for (;;) {
        if (isOp('^')) {
          i++;
          if (isCmd('circ')) { i++; v = mul(v, PI, N(1, 180)); continue; }
          if (isOp('(') && peek(1) && peek(1).t === 'cmd' && peek(1).v === 'circ' && isOp(')', 2)) { i += 3; v = mul(v, PI, N(1, 180)); continue; }
          var e = isOp('-') ? (i++, neg(group())) : group();
          v = pow(v, e);
        } else if (isOp('!')) {
          i++;
          if (!isN(v) || v.q !== 1 || v.p < 0 || v.p > 20) fail();
          var f = 1; for (var n = 2; n <= v.p; n++) f *= n; v = N(f);
        } else if (isOp('%')) { i++; v = mul(v, N(1, 100)); }
        else return v;
      }
    }
    // \sin 2x 처럼 괄호 없는 함수 인수: 수 · 글자 · 거듭제곱이 이어진 데까지
    function implicitArg() {
      var v = power();
      for (;;) {
        var k = peek();
        if (!k) return v;
        if (k.t === 'num' || k.t === 'let' || (k.t === 'cmd' && (k.v === 'pi' || GREEK.indexOf(k.v) >= 0))) v = mul(v, power());
        else return v;
      }
    }
    function applyFn(name) {
      var base = null, pw = null;
      if (name === 'log' && isOp('_')) { i++; base = group(); }
      if (isOp('^')) { i++; pw = isOp('-') ? (i++, neg(group())) : group(); }
      var a = isOp('(') ? (i++, (function () { var v = expr(); expect(')'); return v; })()) : implicitArg();
      var y;
      if (name === 'log') y = base ? div(fn('ln', a), fn('ln', base)) : fn('log', a);
      else y = fn(name, a);
      if (pw) { if (isNum(pw, -1) && name !== 'log') fail(); y = pow(y, pw); }     // \sin^{-1} 은 역함수라 계산하지 않는다
      return y;
    }
    function symbol(name) {
      if (ctx.bound !== name && ctx.vars && Object.prototype.hasOwnProperty.call(ctx.vars, name)) return ctx.vars[name];
      return S(name);
    }
    function primary() {
      var k = peek(); if (!k) fail();
      if (k.t === 'num') { i++; return k.v; }
      if (k.t === 'op') {
        if (k.v === '(' || k.v === '[') { i++; var v = expr(); if (isOp(k.v === '(' ? ')' : ']')) i++; else fail(); return v; }
        if (k.v === '|') { i++; var a = expr(); expect('|'); return fn('abs', a); }
        if (k.v === 'pi') { i++; return PI; }
        fail();
      }
      if (k.t === 'let') {
        i++;
        var name = k.v;
        if (name === 'e' && !(ctx.vars && ctx.vars.e)) {
          if (isOp('^')) { i++; return fn('exp', isOp('-') ? (i++, neg(group())) : group()); }
          return fn('exp', ONE);
        }
        if (isOp('_')) { i++; name = name + '_{' + rawGroup() + '}'; }
        // 노트에서 정의한 함수: f(3), f'(x), f''(2)
        var primes = 0;
        while (isOp("'")) { i++; primes++; }
        var F = ctx.funcs && ctx.funcs[name];
        if (F && isOp('(')) {
          ctx.usedFn = true;
          i++; var arg = expr(); expect(')');
          var body = F.body;
          for (var p = 0; p < primes; p++) body = d(body, F.param);
          var m = {}; m[F.param] = arg;
          return subst(body, m);
        }
        if (primes) fail();
        return symbol(name);
      }
      if (k.t === 'cmd') {
        i++;
        var c = k.v;
        if (c === 'pi') return PI;
        if (GREEK.indexOf(c) >= 0) {
          var g = '\\' + c;
          if (isOp('_')) { i++; g += '_{' + rawGroup() + '}'; }
          return symbol(g);
        }
        if (c === 'frac' || c === 'dfrac' || c === 'tfrac') { var nu = group(), de = group(); return div(nu, de); }
        if (c === 'sqrt') {
          var idx = null;
          if (isOp('[')) { i++; idx = expr(); expect(']'); }
          var r = group();
          return pow(r, idx ? pow(idx, MONE) : HALF);
        }
        if (c === 'lvert' || c === 'vert') { var b = expr(); if (isCmd('rvert') || isCmd('vert')) i++; else fail(); return fn('abs', b); }
        if (FUNCS[c]) return applyFn(c);
      }
      fail();
    }
    var out = expr();
    if (i < toks.length) fail();
    return out;
  }

  /* ------------------------------------------------------------------
   * 노트 안의 정의 모으기 – $a = 3$, $f(x) = x^2 + 1$
   * ------------------------------------------------------------------ */
  var NAME = '([A-Za-z](?:_(?:\\{[^{}]*\\}|[A-Za-z0-9]))?|\\\\(?:' + GREEK.join('|') + ')(?:_(?:\\{[^{}]*\\}|[A-Za-z0-9]))?)';
  var DEF_RE = new RegExp('^\\s*' + NAME + '\\s*(?:\\(\\s*([A-Za-z])\\s*\\))?\\s*=\\s*([^=]+?)\\s*$');
  function normName(n) { return n.replace(/_([A-Za-z0-9])$/, '_{$1}').replace(/\s+/g, ''); }
  // 맨 바깥의 , ; \\ \quad 로 나눈다 (a = 3, b = 4)
  function splitTop(tex) {
    var parts = [], depth = 0, cur = '';
    for (var j = 0; j < tex.length; j++) {
      var ch = tex[j];
      if (ch === '\\') {
        var mm = /^\\(?:\\|quad|qquad|;|,(?=\s*[A-Za-z\\]\S*\s*=))/.exec(tex.slice(j));
        if (mm && !depth) { parts.push(cur); cur = ''; j += mm[0].length - 1; continue; }
        cur += tex.slice(j, j + 2); j++; continue;
      }
      if (ch === '{' || ch === '(' || ch === '[') depth++;
      else if (ch === '}' || ch === ')' || ch === ']') depth--;
      if ((ch === ',' || ch === ';') && !depth) { parts.push(cur); cur = ''; continue; }
      if (ch === '&') continue;
      cur += ch;
    }
    parts.push(cur);
    return parts;
  }
  // 글 안의 수식들: [{ pos, tex }]  (코드 블록 · `코드` 안은 뺀다 – 자리를 지키도록 빈칸으로 가린 뒤 찾는다)
  function mathSegments(src) {
    var lines = String(src).split('\n'), fence = null, masked = [];
    lines.forEach(function (line) {
      var f = /^\s{0,3}(?:>\s?)*(`{3,}|~{3,})/.exec(line);
      if (fence) {
        if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.slice(f.index + f[0].length).trim()) fence = null;
        masked.push(line.replace(/[^\n]/g, ' '));
        return;
      }
      if (f) { fence = f[1]; masked.push(line.replace(/[^\n]/g, ' ')); return; }
      masked.push(line.replace(/(`+)[^`]*?\1/g, function (m) { return m.replace(/./g, ' '); }));
    });
    var text = masked.join('\n'), out = [], re = /\$\$([\s\S]+?)\$\$|\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, m;
    while ((m = re.exec(text))) {
      var inner = m[1] != null ? 2 : 1, tex = String(src).slice(m.index + inner, m.index + m[0].length - inner);
      out.push({ pos: m.index, tex: tex });
    }
    return out;
  }
  function buildScope(src) {
    var defs = [], vars = {}, funcs = {}, segs = mathSegments(String(src || ''));
    segs.forEach(function (seg) {
      if (/=\s*$/.test(seg.tex)) return;              // 계산을 묻는 수식은 정의가 아니다
      splitTop(seg.tex.replace(/\\begin\{[a-z*]+\}|\\end\{[a-z*]+\}/g, '\\\\')).forEach(function (part) {
        var m = DEF_RE.exec(part);
        if (!m) return;
        var name = normName(m[1]);
        if (name === 'e' || name === 'd') return;
        try {
          if (m[2]) {
            var param = m[2];
            var fv = {}; Object.keys(vars).forEach(function (k) { if (k !== param) fv[k] = vars[k]; });
            var body = parse(m[3], { vars: fv, funcs: funcs, bound: param });
            var F = { param: param, body: body };
            funcs = Object.assign({}, funcs); funcs[name] = F;
            defs.push({ pos: seg.pos, name: name + '()', fn: F });
          } else {
            var v = parse(m[3], { vars: vars, funcs: funcs });
            if (Object.keys(symbols(v)).length) return;        // y = 2x + 1 처럼 아직 모르는 글자가 있으면 정의로 보지 않는다
            if (!isFinite(ev(v))) return;
            vars = Object.assign({}, vars); vars[name] = v;
            defs.push({ pos: seg.pos, name: name, value: v });
          }
        } catch (e) { if (!(e instanceof Fail)) throw e; }
      });
    });
    return {
      defs: defs,
      // 이 수식 앞에서 정의된 것만 (같은 이름이면 가까운 것)
      at: function (tex) {
        // 이 수식이 글 안 어디에 있는지 (코드 블록 속 같은 글은 건너뛴다)
        var pos = -1;
        if (tex != null) {
          var tt = String(tex).trim();
          for (var j = 0; j < segs.length; j++) if (segs[j].tex.trim() === tt) { pos = segs[j].pos; break; }
          if (pos < 0) pos = String(src).indexOf(tex);
        }
        var ctx = { vars: {}, funcs: {} };
        defs.forEach(function (df) {
          if (pos >= 0 && df.pos >= pos) return;
          if (df.fn) ctx.funcs[df.name.slice(0, -2)] = df.fn; else ctx.vars[df.name] = df.value;
        });
        return ctx;
      },
      key: function (tex) {
        var c = this.at(tex);
        return Object.keys(c.vars).map(function (k) { return k + '=' + key(c.vars[k]); }).concat(Object.keys(c.funcs).map(function (k) { return k + '()=' + key(c.funcs[k].body); })).join(';');
      }
    };
  }

  /* ------------------------------------------------------------------
   * = 로 끝난 수식의 답
   * ------------------------------------------------------------------ */
  var D_RE = /^\\[dt]?frac\s*\{\s*(?:\\mathrm\s*\{\s*d\s*\}|d|\\partial)\s*(?:\^\s*\{?\s*(\d)\s*\}?)?\s*\}\s*\{\s*(?:\\mathrm\s*\{\s*d\s*\}|d|\\partial)\s*([A-Za-z])\s*(?:\^\s*\{?\s*\d\s*\}?)?\s*\}\s*/;
  // \int_a^b 식 \,dx  →  { lo, hi, body, x }  (한계는 {…} 안에 괄호가 겹쳐도 된다)
  function splitIntegral(expr) {
    var m = /^\\int(?:\\limits)?\s*/.exec(expr);
    if (!m) return null;
    var j = m[0].length, lo = null, hi = null;
    function lim() {
      while (expr[j] === ' ') j++;
      if (expr[j] === '{') {
        var depth = 0, st = j;
        for (; j < expr.length; j++) {
          if (expr[j] === '\\') { j++; continue; }
          if (expr[j] === '{') depth++;
          else if (expr[j] === '}' && --depth === 0) { j++; return expr.slice(st + 1, j - 1); }
        }
        return null;
      }
      var t = /^(\\[A-Za-z]+|-?\d+(?:\.\d+)?|\S)/.exec(expr.slice(j));
      if (!t) return null;
      j += t[0].length;
      return t[0];
    }
    for (var n = 0; n < 2; n++) {
      while (expr[j] === ' ') j++;
      var c = expr[j];
      if (c !== '_' && c !== '^') break;
      j++;
      var v = lim();
      if (v == null) return null;
      if (c === '_') lo = v; else hi = v;
    }
    var rest = expr.slice(j);
    var dm = /\s*(?:\\[,;:! ]\s*)*(?:\\mathrm\s*\{\s*d\s*\}|d)\s*([A-Za-z])\s*$/.exec(rest);
    if (!dm) return null;
    return { lo: lo, hi: hi, body: rest.slice(0, dm.index), x: dm[1] };
  }
  var CMD_RE = /^(?:\\operatorname\s*\{\s*(factor|expand|simplify)\s*\}|\\text\s*\{\s*(인수분해|전개|간단히|정리)\s*\}|\\mathrm\s*\{\s*(factor|expand)\s*\})\s*([\s\S]*)$/;
  var SOLVE_RE = /^([\s\S]*?)\s*\\(?:Rightarrow|therefore|implies|Longrightarrow)\s*(?:\\;|\\,|\\ |\\quad)*\s*([A-Za-z](?:_(?:\{[^{}]*\}|[A-Za-z0-9]))?)\s*$/;
  function guard(f) { try { return f(); } catch (e) { if (e instanceof Fail || e instanceof RangeError) return null; throw e; } }
  function valueTex(v) {
    if (isN(v)) return ratTex(v);
    var x = ev(v);
    if (!isFinite(x)) return null;
    var t = tex(v);
    // 정확한 꼴이 짧으면 그대로 (√2/2, π/3), 아니면 수로
    return t.length <= 28 && !/\\ln|\\log|\\arc|\\sin|\\cos|\\tan/.test(t) ? t + ' \\approx ' + numTex(x) : numTex(x);
  }
  /** body: 마지막 = 앞의 TeX 전체. ctx: buildScope().at(tex). 답 TeX (못 하면 null) */
  function answer(body, ctx) {
    return guard(function () {
      ctx = ctx || {};
      body = String(body).replace(/(?:\\[,;:! ]|\s)+$/, '');
      // x^2 - 5x + 6 = 0 \Rightarrow x =
      var sm = SOLVE_RE.exec(body);
      if (sm) {
        var x = normName(sm[2]), eq = sm[1], top = topEquals(eq);
        var c2 = Object.assign({}, ctx, { bound: x });
        var lhs = parse(top < 0 ? eq : eq.slice(0, top), c2), rhs = top < 0 ? ZERO : parse(eq.slice(top + 1), c2);
        var roots = solve(sub(lhs, rhs), x);
        if (roots == null) return null;
        return roots.length ? roots.join(',\\ ') : '\\text{(실근 없음)}';
      }
      // 계산할 식: 맨 바깥 마지막 = (또는 < >) 뒤
      var expr = lastPart(body);
      if (!expr.trim()) return null;
      var dm = D_RE.exec(expr);
      if (dm) {
        var vx = dm[2], times = dm[1] ? +dm[1] : 1, f = parse(expr.slice(dm[0].length), Object.assign({}, ctx, { bound: vx }));
        for (var k = 0; k < times; k++) f = d(f, vx);
        return tex(simp(f));
      }
      var im = splitIntegral(expr);
      if (im) {
        var lo = im.lo, hi = im.hi;
        var ix = im.x, cx = Object.assign({}, ctx, { bound: ix });
        var g = parse(im.body.trim() || '1', cx);
        if (Object.keys(symbols(g)).some(function (s) { return s !== ix; }) && (lo != null)) return null;
        if (lo == null && hi == null) return tex(simp(integrate(g, ix))) + ' + C';
        if (lo == null || hi == null) return null;
        var A = parse(lo, ctx), B = parse(hi, ctx);
        var F = guard(function () { return integrate(g, ix); });
        if (F) {
          var mA = {}, mB = {}; mA[ix] = A; mB[ix] = B;
          var exact = guard(function () { return sub(subst(F, mB), subst(F, mA)); });
          if (exact && !Object.keys(symbols(exact)).length && isFinite(ev(exact))) return valueTex(exact);
        }
        var a = ev(A), b = ev(B);
        if (!isFinite(a) || !isFinite(b)) return null;
        var val = simpson(function (t) { var o = {}; o[ix] = t; return ev(g, o); }, a, b);
        return isFinite(val) ? '\\approx ' + numTex(val) : null;
      }
      var cm = CMD_RE.exec(expr);
      if (cm) {
        // 인수분해 · 전개는 글자 그대로 (노트에서 정한 값을 넣지 않는다)
        var what = cm[1] || cm[2] || cm[3], e = parse(cm[4], { funcs: ctx.funcs });
        if (what === 'factor' || what === '인수분해') return tex(factor(e));
        if (what === 'expand' || what === '전개') return tex(expand(e));
        return tex(simp(expand(e)));
      }
      // 노트에서 정의한 값 · 함수로 계산
      var hasDefs = ctx.vars && Object.keys(ctx.vars).length || ctx.funcs && Object.keys(ctx.funcs).length;
      if (!hasDefs) return null;
      var c3 = Object.assign({}, ctx, { usedFn: false });
      var v = parse(expr, c3);
      if (Object.keys(symbols(v)).length) return c3.usedFn ? tex(simp(v)) : null;
      var n = ev(v);
      return isFinite(n) ? numTex(n) : null;
    });
  }
  function topEquals(s) {        // 맨 바깥 = 의 자리 (없으면 -1)
    var depth = 0;
    for (var j = 0; j < s.length; j++) {
      var c = s[j];
      if (c === '\\') { j++; continue; }
      if (c === '{' || c === '(') depth++; else if (c === '}' || c === ')') depth--;
      else if (c === '=' && !depth) return j;
    }
    return -1;
  }
  function lastPart(body) {
    var depth = 0, start = 0;
    for (var j = 0; j < body.length; j++) {
      var c = body[j];
      if (c === '\\') {
        var a = /^\\(approx|leq|geq|le|ge|neq)(?![A-Za-z])/.exec(body.slice(j));
        if (a && !depth) { start = j + a[0].length; j += a[0].length - 1; continue; }
        j++; continue;
      }
      if (c === '{' || c === '(') depth++; else if (c === '}' || c === ')') depth--;
      else if ((c === '=' || c === '<' || c === '>') && !depth) start = j + 1;
    }
    return body.slice(start);
  }

  return {
    parse: function (src, ctx) { return guard(function () { return parse(src, ctx); }); },
    tex: tex, simp: simp, expand: expand, d: d,
    integrate: function (e, x) { return guard(function () { return integrate(e, x); }); },
    factor: function (e) { return guard(function () { return factor(e); }); },
    solve: function (e, x) { return guard(function () { return solve(e, x); }); },
    evaluate: ev, buildScope: buildScope, answer: answer, mathSegments: mathSegments
  };
});
