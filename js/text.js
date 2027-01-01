/* ==========================================================================
 * Fluorite – 글 읽기 · 견주기 · 합치기
 *
 *   FluoriteText.decode(bytes)             → 글       UTF-8(BOM) · UTF-16(BOM) · 옛 한국어 Windows(CP949), 줄바꿈은 \n 하나로
 *   FluoriteText.hunks(a, b)               → [{ a0, a1, b0, b1 }]     a 의 줄 [a0, a1) 이 b 의 줄 [b0, b1) 로 바뀜
 *   FluoriteText.changes(옛 글, 새 글)      → [{ from, to, insert }]   글자 자리로 (편집기의 커서 · 접기를 그대로 두고 바꿀 때)
 *   FluoriteText.merge3(base, ours, theirs) → { clean, text }        둘 다 base 에서 고친 글을 하나로
 *
 *   merge3: 서로 다른 줄을 고쳤으면 둘 다 살리고, 같은 자리에 둘 다 새 줄을 넣었으면(할 일 · 오늘의 노트 끝에 덧붙이기) 둘 다 넣는다.
 *   같은 줄을 서로 다르게 고쳤으면 clean: false – 부르는 쪽이 두 판을 모두 남긴다 (한쪽을 고르지 않는다).
 *   화면(js/app.js)과 Windows 앱의 메인 프로세스(electron/main.js)가 함께 쓴다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function lf(s) { return s.indexOf('\r') < 0 ? s : s.replace(/\r\n?/g, '\n'); }
  function broken(s) { var n = 0; for (var i = s.indexOf('\uFFFD'); i >= 0; i = s.indexOf('\uFFFD', i + 1)) n++; return n; }
  // 글 파일의 바이트 → 글. 예전에는 UTF-8 로만 읽어, 옛 메모장으로 쓴 노트는 글자가 모두 깨졌다
  function decode(bytes) {
    if (bytes.length > 1 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return lf(new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes));
    }
    try { return lf(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch (e) { /* UTF-8 이 아니거나 몇 글자가 깨졌다 */ }
    var u = new TextDecoder('utf-8').decode(bytes), k;
    try { k = new TextDecoder('euc-kr').decode(bytes); } catch (e) { return lf(u); }
    return lf(broken(u) <= broken(k) ? u : k);      // 깨진 글자가 적은 쪽
  }

  var MAX_D = 1500;        // 다른 줄이 이보다 많으면 가운데를 통째로 바뀐 것으로 본다 (시간 · 메모리)

  // 줄 번호(정수) 배열 둘 → 바뀐 곳 목록. 앞뒤의 같은 줄을 빼고 가운데만 Myers 로
  function diffIds(a, b) {
    var s = 0, ea = a.length, eb = b.length;
    while (s < ea && s < eb && a[s] === b[s]) s++;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    if (s === ea && s === eb) return [];
    var whole = [{ a0: s, a1: ea, b0: s, b1: eb }];
    if (s === ea || s === eb) return whole;
    var N = ea - s, M = eb - s, max = Math.min(N + M, MAX_D), off = max + 1;
    var V = new Int32Array(2 * max + 3), trace = [], found = -1, D, k, x, y;
    outer: for (D = 0; D <= max; D++) {
      for (k = -D; k <= D; k += 2) {
        x = k === -D || (k !== D && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1;
        y = x - k;
        while (x < N && y < M && a[s + x] === b[s + y]) { x++; y++; }
        V[off + k] = x;
        if (x >= N && y >= M) { found = D; break outer; }
      }
      trace.push(V.slice(off - D, off + D + 1));
    }
    if (found < 0) return whole;
    // 끝에서부터 거슬러 올라가며 넣은 줄 · 지운 줄을 모은다
    var steps = [];
    x = N; y = M;
    for (D = found; D > 0; D--) {
      var P = trace[D - 1], o = D - 1;
      k = x - y;
      var down = k === -D || (k !== D && P[o + k - 1] < P[o + k + 1]);
      var pk = down ? k + 1 : k - 1, px = P[o + pk], py = px - pk;
      steps.push(down ? { a0: px, a1: px, b0: py, b1: py + 1 } : { a0: px, a1: px + 1, b0: py, b1: py });
      x = px; y = py;
    }
    var out = [];
    for (var i = steps.length - 1; i >= 0; i--) {
      var h = steps[i], last = out[out.length - 1];
      if (last && last.a1 === h.a0 + s && last.b1 === h.b0 + s) { last.a1 = h.a1 + s; last.b1 = h.b1 + s; }
      else out.push({ a0: h.a0 + s, a1: h.a1 + s, b0: h.b0 + s, b1: h.b1 + s });
    }
    return out;
  }
  function interner() {
    var ids = new Map();
    return function (lines) { return lines.map(function (l) { var v = ids.get(l); if (v === undefined) { v = ids.size; ids.set(l, v); } return v; }); };
  }
  function hunks(a, b) {
    var id = interner();
    return diffIds(id(a.split('\n')), id(b.split('\n')));
  }

  // 옛 글 → 새 글을 바뀐 글자만으로. 바뀐 곳을 품은 줄만 떼어 줄마다 견준 뒤, 그 앞뒤의 같은 글자는 뺀다
  function changes(from, to) {
    if (from === to) return [];
    var n = Math.min(from.length, to.length), p = 0, q = 0;
    while (p < n && from.charCodeAt(p) === to.charCodeAt(p)) p++;
    while (q < n - p && from.charCodeAt(from.length - 1 - q) === to.charCodeAt(to.length - 1 - q)) q++;
    if (from.length - p - q === 0 || to.length - p - q === 0) return [{ from: p, to: from.length - q, insert: to.slice(p, to.length - q) }];
    var s = p ? from.lastIndexOf('\n', p - 1) + 1 : 0, e = from.indexOf('\n', from.length - q);
    if (e < 0) e = from.length;
    return lineChanges(from.slice(s, e), to.slice(s, to.length - (from.length - e))).map(function (c) { return { from: c.from + s, to: c.to + s, insert: c.insert }; });
  }
  function lineChanges(from, to) {
    var A = from.split('\n'), B = to.split('\n'), id = interner();
    var starts = function (lines) { var out = [0]; for (var i = 0; i < lines.length; i++) out.push(out[i] + lines[i].length + 1); return out; };
    var as = starts(A), bs = starts(B);
    return diffIds(id(A), id(B)).map(function (h) {
      var f = as[h.a0], t = as[h.a1], ins;
      if (h.a1 < A.length) ins = to.slice(bs[h.b0], bs[h.b1]);
      // 글 끝에 닿은 곳은 마지막 줄에 줄바꿈이 없으므로 앞의 줄바꿈부터
      else if (h.a0 > 0) { f -= 1; t = from.length; ins = to.slice(bs[h.b0] - 1); }
      else { t = from.length; ins = to.slice(bs[h.b0]); }
      var n = Math.min(t - f, ins.length), p = 0, q = 0;
      while (p < n && from.charCodeAt(f + p) === ins.charCodeAt(p)) p++;
      while (q < n - p && from.charCodeAt(t - 1 - q) === ins.charCodeAt(ins.length - 1 - q)) q++;
      return { from: f + p, to: t - q, insert: ins.slice(p, ins.length - q) };
    }).filter(function (c) { return c.from !== c.to || c.insert; });
  }

  function same(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  // 겹친 자리 하나: 원래 줄 b, 두 쪽의 줄 o · t → 합친 줄 (합칠 수 없으면 null)
  function settle(b, o, t) {
    if (same(o, t) || same(t, b)) return o;
    if (same(o, b)) return t;
    if (!b.length) {
      // 둘 다 같은 자리에 새 줄을 넣기만 했다 – 둘 다 넣는다 (똑같이 넣은 앞뒤 줄은 한 번만). 먼저 올라간 쪽(t)이 위
      var n = Math.min(o.length, t.length), p = 0, q = 0;
      while (p < n && o[p] === t[p]) p++;
      while (q < n - p && o[o.length - 1 - q] === t[t.length - 1 - q]) q++;
      return t.slice(0, t.length - q).concat(o.slice(p));
    }
    if (o.length === b.length && t.length === b.length) {
      var out = [];
      for (var i = 0; i < b.length; i++) {
        if (o[i] === t[i] || t[i] === b[i]) out.push(o[i]);
        else if (o[i] === b[i]) out.push(t[i]);
        else return null;
      }
      return out;
    }
    return null;
  }
  function merge3(base, ours, theirs) {
    if (ours === theirs || theirs === base) return { clean: true, text: ours };
    if (ours === base) return { clean: true, text: theirs };
    var B = base.split('\n'), O = ours.split('\n'), T = theirs.split('\n'), id = interner();
    var bi = id(B), ho = diffIds(bi, id(O)), ht = diffIds(bi, id(T));
    var out = [], pos = 0, i = 0, j = 0;
    var keep = function (to) { while (pos < to) out.push(B[pos++]); };
    var put = function (lines) { for (var n = 0; n < lines.length; n++) out.push(lines[n]); };
    var point = function (h) { return h.a0 === h.a1; };
    var before = function (h, g) { return h.a1 <= g.a0 && !(point(h) && point(g) && h.a0 === g.a0); };
    while (i < ho.length || j < ht.length) {
      var h = ho[i], g = ht[j];
      if (h && (!g || before(h, g))) { keep(h.a0); put(O.slice(h.b0, h.b1)); pos = h.a1; i++; continue; }
      if (g && (!h || before(g, h))) { keep(g.a0); put(T.slice(g.b0, g.b1)); pos = g.a1; j++; continue; }
      // 겹친 곳들을 한 덩어리 [s, e) 로 묶는다
      var s = Math.min(h.a0, g.a0), e = Math.max(h.a1, g.a1), i2 = i + 1, j2 = j + 1, grow = true;
      while (grow) {
        grow = false;
        while (i2 < ho.length && ho[i2].a0 < e) { e = Math.max(e, ho[i2].a1); i2++; grow = true; }
        while (j2 < ht.length && ht[j2].a0 < e) { e = Math.max(e, ht[j2].a1); j2++; grow = true; }
      }
      var lo = ho[i2 - 1], lt = ht[j2 - 1];
      var r = settle(B.slice(s, e), O.slice(h.b0 - (h.a0 - s), lo.b1 + (e - lo.a1)), T.slice(g.b0 - (g.a0 - s), lt.b1 + (e - lt.a1)));
      if (!r) return { clean: false, text: null };
      keep(s); put(r); pos = e; i = i2; j = j2;
    }
    keep(B.length);
    return { clean: true, text: out.join('\n') };
  }

  return { decode: decode, lf: lf, hunks: hunks, changes: changes, merge3: merge3 };
});
