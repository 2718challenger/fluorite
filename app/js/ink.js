/* ==========================================================================
 * Fluorite – 손글씨 블록 (펜 · 손가락 · 마우스로 그리기)
 *
 *   그린 것은 PNG 그림으로 저장한다 → 읽기 보기 · Word · 한글 · LaTeX 어디서나 그대로 보인다.
 *   PNG 안의 글 조각(tEXt, 이름 "fluorite-ink")에 획 정보를 담아 두어 나중에 다시 고칠 수 있다.
 *
 *   FluoriteInk.open({ ink, title, onSave(pngBytes, ink), onCancel, onClose })   그리기 창 (onClose: 창이 사라진 바로 뒤, 넣든 말든)
 *   FluoriteInk.read(pngBytes) → ink | null                              PNG 에 담긴 획 정보
 *   FluoriteInk.render(ink, scale, bg, crop) → canvas                    그림으로 (crop: 빈 곳 잘라내기)
 *   ink = { w, h, bg?, strokes: [{ c: 색, s: 굵기, p: [[x, y, 압력], …], t?: 'hl'(형광펜), k?: 1(도형 – 곧은 선), a?: 1(끝에 화살촉) }] }
 *   bg: '' 빈 종이 · 'lines' 줄 · 'grid' 모눈 · 'dots' 점
 *
 *   도구: 펜 · 형광펜 · 지우개(닿은 획) · 부분 지우개(닿은 곳만) · 올가미(골라서 옮기기·복제·지우기·색 바꾸기)
 *         · 직선 · 화살표 · 네모 · 동그라미 (Shift: 45° · 정사각형 · 정원)
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteInk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'fluorite-ink';
  var PREF_KEY = 'fluorite.ink';
  var COLORS = [['#1f2328', '검정'], ['#1d4ed8', '파랑'], ['#dc2626', '빨강'], ['#15803d', '초록'], ['#ea580c', '주황'], ['#7c3aed', '보라']];
  var HL_COLORS = [['#facc15', '노랑'], ['#4ade80', '연두'], ['#38bdf8', '하늘'], ['#f472b6', '분홍'], ['#fb923c', '주황']];
  var SIZES = { pen: [[2, '가늘게'], [4, '보통'], [8, '굵게']], hl: [[12, '가늘게'], [20, '보통'], [32, '굵게']] };
  var RANGE = { pen: [1, 24], hl: [6, 48] };
  var BGS = [['', '빈 종이'], ['lines', '줄'], ['grid', '모눈'], ['dots', '점']];
  var SHAPES = { line: 1, arrow: 1, rect: 1, ellipse: 1 };

  /* ---------- PNG 글 조각 ---------- */
  var CRC_TABLE = (function () { var t = [], c; for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { var c = 0xFFFFFFFF; for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  // IEND 앞에 tEXt 조각을 끼운다 (글은 Latin-1 이어야 하므로 JSON 을 base64 로)
  function embed(png, ink) {
    var text = KEY + '\u0000' + btoa(unescape(encodeURIComponent(JSON.stringify(ink))));
    var data = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
    var type = new Uint8Array([0x74, 0x45, 0x58, 0x74]);   // tEXt
    var chunk = new Uint8Array(12 + data.length), dv = new DataView(chunk.buffer);
    dv.setUint32(0, data.length);
    chunk.set(type, 4); chunk.set(data, 8);
    var crcIn = new Uint8Array(4 + data.length); crcIn.set(type, 0); crcIn.set(data, 4);
    dv.setUint32(8 + data.length, crc32(crcIn));
    var end = png.length - 12;                              // 맨 끝 12바이트가 IEND
    var out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, end), 0); out.set(chunk, end); out.set(png.subarray(end), end + chunk.length);
    return out;
  }
  function read(png) {
    try {
      if (!png || png.length < 16 || png[0] !== 0x89 || png[1] !== 0x50) return null;
      var dv = new DataView(png.buffer, png.byteOffset, png.byteLength), pos = 8;
      while (pos + 8 <= png.length) {
        var len = dv.getUint32(pos), type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
        if (type === 'tEXt') {
          var s = ''; for (var i = 0; i < len; i++) s += String.fromCharCode(png[pos + 8 + i]);
          if (s.indexOf(KEY + '\u0000') === 0) return JSON.parse(decodeURIComponent(escape(atob(s.slice(KEY.length + 1)))));
        }
        if (type === 'IEND') break;
        pos += 12 + len;
      }
    } catch (e) { /* 손글씨가 아닌 그림 */ }
    return null;
  }

  /* ---------- 그리기 ---------- */
  // 가운데 점을 지나는 부드러운 곡선으로 한 번에 (형광펜: 굵기가 고르고 겹친 곳이 진해지지 않게)
  function smoothPath(g, p) {
    g.beginPath();
    g.moveTo(p[0][0], p[0][1]);
    for (var i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    g.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
  }
  function arrowHead(g, st) {
    var p = st.p, b = p[p.length - 1], a = null;
    for (var i = p.length - 2; i >= 0; i--) { if (Math.hypot(b[0] - p[i][0], b[1] - p[i][1]) > 2) { a = p[i]; break; } }
    if (!a) return;
    var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.max(10, st.s * 3.2), w = 0.48;
    g.lineWidth = st.s * 0.75;
    g.beginPath();
    g.moveTo(b[0] - len * Math.cos(ang - w), b[1] - len * Math.sin(ang - w));
    g.lineTo(b[0], b[1]);
    g.lineTo(b[0] - len * Math.cos(ang + w), b[1] - len * Math.sin(ang + w));
    g.stroke();
  }
  function drawStroke(g, st) {
    var p = st.p;
    if (!p || !p.length) return;
    g.save();
    g.strokeStyle = g.fillStyle = st.c;
    g.lineCap = g.lineJoin = 'round';
    if (st.t === 'hl') {
      g.globalAlpha = 0.4;
      g.globalCompositeOperation = 'multiply';
      if (p.length === 1) { g.beginPath(); g.arc(p[0][0], p[0][1], st.s / 2, 0, Math.PI * 2); g.fill(); }
      else { g.lineWidth = st.s; smoothPath(g, p); g.stroke(); }
      g.restore();
      return;
    }
    if (p.length === 1) { g.beginPath(); g.arc(p[0][0], p[0][1], st.s * (0.5 + p[0][2] / 2) / 2, 0, Math.PI * 2); g.fill(); g.restore(); return; }
    if (st.k) {                                              // 도형: 꺾인 곳을 둥글리지 않고 곧게
      g.lineWidth = st.s * 0.75;
      g.beginPath(); g.moveTo(p[0][0], p[0][1]);
      for (var j = 1; j < p.length; j++) g.lineTo(p[j][0], p[j][1]);
      g.stroke();
      if (st.a) arrowHead(g, st);
      g.restore();
      return;
    }
    // 압력에 따라 굵기를 바꾸며 이어 그린다 (가운데 점을 지나는 부드러운 곡선)
    for (var i = 1; i < p.length; i++) {
      var a = p[i - 1], b = p[i];
      g.lineWidth = st.s * (0.5 + (a[2] + b[2]) / 4);
      g.beginPath();
      if (i === 1) g.moveTo(a[0], a[1]); else g.moveTo((p[i - 2][0] + a[0]) / 2, (p[i - 2][1] + a[1]) / 2);
      g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      if (i === p.length - 1) g.lineTo(b[0], b[1]);
      g.stroke();
    }
    if (st.a) arrowHead(g, st);
    g.restore();
  }
  // 바탕 무늬 (줄 · 모눈 · 점)
  function drawBg(g, w, h, bg) {
    if (!bg) return;
    g.save();
    if (bg === 'lines') {
      g.strokeStyle = '#c9d6ea'; g.lineWidth = 1;
      for (var y = 48; y < h; y += 32) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke(); }
    } else if (bg === 'grid') {
      g.strokeStyle = '#e1e8f2'; g.lineWidth = 1;
      for (var x = 24; x < w; x += 24) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, h); g.stroke(); }
      for (var y2 = 24; y2 < h; y2 += 24) { g.beginPath(); g.moveTo(0, y2 + 0.5); g.lineTo(w, y2 + 0.5); g.stroke(); }
    } else if (bg === 'dots') {
      g.fillStyle = '#b9c3d1';
      for (var x2 = 24; x2 < w; x2 += 24) for (var y3 = 24; y3 < h; y3 += 24) { g.beginPath(); g.arc(x2, y3, 1.2, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
  }
  // 획들이 차지하는 곳 (굵기 포함) – 없으면 null
  function bounds(strokes, pad) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    strokes.forEach(function (st) {
      var r = st.s / 2 + (st.a ? st.s * 3.2 : 0);
      st.p.forEach(function (q) { x0 = Math.min(x0, q[0] - r); y0 = Math.min(y0, q[1] - r); x1 = Math.max(x1, q[0] + r); y1 = Math.max(y1, q[1] + r); });
    });
    if (x0 === Infinity) return null;
    pad = pad || 0;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  }
  function render(ink, scale, bg, crop) {
    var box = { x: 0, y: 0, w: ink.w, h: ink.h };
    if (crop) {
      var b = bounds(ink.strokes, 16);
      if (b) {
        var x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
        box = { x: x, y: y, w: Math.min(ink.w, Math.ceil(b.x + b.w)) - x, h: Math.min(ink.h, Math.ceil(b.y + b.h)) - y };
      }
    }
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(box.w * scale)); c.height = Math.max(1, Math.round(box.h * scale));
    var g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
    g.scale(scale, scale);
    g.translate(-box.x, -box.y);
    drawBg(g, ink.w, ink.h, ink.bg);
    ink.strokes.forEach(function (st) { drawStroke(g, st); });
    return c;
  }
  // 점 (x, y) 가 획에 닿는지 (지우개)
  function hits(st, x, y, r) {
    var p = st.p, rr = r + st.s / 2;
    for (var i = 0; i < p.length; i++) {
      var a = p[i], b = p[i + 1] || p[i];
      var dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      var t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
      var qx = a[0] + t * dx - x, qy = a[1] + t * dy - y;
      if (qx * qx + qy * qy <= rr * rr) return true;
    }
    return false;
  }
  // 점 사이가 멀면 (도형의 긴 변) 촘촘히 채운다 – 부분 지우개 · 올가미용
  function dense(p, step) {
    step = step || 3;
    var out = [];
    for (var i = 0; i < p.length; i++) {
      var a = p[i], b = p[i + 1];
      out.push(a);
      if (!b) break;
      var d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(d / step);
      for (var k = 1; k < n; k++) { var t = k / n; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    return out;
  }
  // 부분 지우개: 닿은 점들을 빼고 남은 구간마다 새 획
  function cutStrokes(strokes, x, y, r) {
    var out = [], changed = false;
    strokes.forEach(function (st) {
      if (!hits(st, x, y, r)) { out.push(st); return; }
      changed = true;
      var rr = r + st.s / 2, runs = [], run = [], pts = dense(st.p), last = pts[pts.length - 1];
      pts.forEach(function (q) {
        var dx = q[0] - x, dy = q[1] - y;
        if (dx * dx + dy * dy <= rr * rr) { if (run.length) runs.push(run); run = []; } else run.push(q);
      });
      if (run.length) runs.push(run);
      runs.forEach(function (rp) {
        var ns = { c: st.c, s: st.s, p: rp.map(function (q) { return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(q[2] * 100) / 100]; }) };
        if (st.t) ns.t = st.t;
        if (st.k) ns.k = 1;
        if (st.a && rp[rp.length - 1] === last) ns.a = 1;
        out.push(ns);
      });
    });
    return changed ? out : strokes;
  }
  function inPolygon(x, y, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function moved(st, dx, dy) {
    var ns = Object.assign({}, st);
    ns.p = st.p.map(function (q) { return [Math.round((q[0] + dx) * 10) / 10, Math.round((q[1] + dy) * 10) / 10, q[2]]; });
    return ns;
  }
  // 도형 → 점들 (펜 획과 같은 모양으로 저장해서 지우개 · 올가미가 그대로 통한다)
  function shapePoints(kind, a, b, shift) {
    var x0 = a[0], y0 = a[1], x1 = b[0], y1 = b[1];
    if (kind === 'line' || kind === 'arrow') {
      if (shift) {                                            // 45° 단위로
        var ang = Math.round(Math.atan2(y1 - y0, x1 - x0) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(x1 - x0, y1 - y0);
        x1 = x0 + d * Math.cos(ang); y1 = y0 + d * Math.sin(ang);
      }
      return [[x0, y0, 0.5], [x1, y1, 0.5]];
    }
    if (shift) {                                              // 정사각형 · 정원
      var side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      x1 = x0 + (x1 < x0 ? -side : side); y1 = y0 + (y1 < y0 ? -side : side);
    }
    if (kind === 'rect') return [[x0, y0, 0.5], [x1, y0, 0.5], [x1, y1, 0.5], [x0, y1, 0.5], [x0, y0, 0.5]];
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, out = [];
    for (var i = 0; i <= 72; i++) { var t = i / 72 * Math.PI * 2; out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t), 0.5]); }
    return out;
  }

  /* ---------- 도형 보정 – 손으로 그린 선 · 세모 · 네모 · 동그라미를 반듯하게 ---------- */
  var GRID = 24;                                            // 모눈 · 점 바탕 간격 (drawBg 와 같게)
  function distSeg(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function rdp(pts, eps) {                                  // 꼭짓점만 남기기 (Ramer–Douglas–Peucker)
    if (pts.length < 3) return pts.slice();
    var max = 0, idx = 0, a = pts[0], b = pts[pts.length - 1];
    for (var i = 1; i < pts.length - 1; i++) { var d = distSeg(pts[i], a, b); if (d > max) { max = d; idx = i; } }
    if (max <= eps) return [a, b];
    return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
  }
  function snapGrid(q, bg) {
    if (bg !== 'grid' && bg !== 'dots') return q;
    var gx = Math.round(q[0] / GRID) * GRID, gy = Math.round(q[1] / GRID) * GRID;
    return Math.hypot(gx - q[0], gy - q[1]) <= GRID / 3 ? [gx, gy, q[2]] : q;
  }
  /** 획의 점들 → { kind, p } (알아볼 수 없으면 null). bg 가 모눈 · 점이면 꼭짓점을 가까운 눈금에 맞춘다 */
  function recognize(pts, bg) {
    if (!pts || pts.length < 4) return null;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0;
    pts.forEach(function (q, i) {
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
      if (i) len += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]);
    });
    var diag = Math.hypot(x1 - x0, y1 - y0);
    if (diag < 16) return null;
    var a = pts[0], b = pts[pts.length - 1], gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
    var G = function (q) { return snapGrid([q[0], q[1], 0.5], bg); };
    // 곧은 선: 모든 점이 시작–끝 선분 가까이
    var dev = 0;
    pts.forEach(function (q) { dev = Math.max(dev, distSeg(q, a, b)); });
    if (gap > 0.8 * len && dev < Math.max(5, 0.06 * gap)) {
      var s = G(a), e = G(b);
      // 거의 수평 · 수직이면 반듯하게
      var ang = Math.atan2(e[1] - s[1], e[0] - s[0]), snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(ang - snap) < 0.09) { var d = Math.hypot(e[0] - s[0], e[1] - s[1]); e = G([s[0] + d * Math.cos(snap), s[1] + d * Math.sin(snap)]); }
      return { kind: 'line', p: [s, e] };
    }
    if (gap > Math.max(24, 0.22 * diag)) return null;       // 닫히지 않은 선 (글씨 등)은 그대로
    var closed = pts.concat([a]);
    var corners = rdp(closed, Math.max(6, 0.09 * diag));
    if (corners.length > 1 && Math.hypot(corners[0][0] - corners[corners.length - 1][0], corners[0][1] - corners[corners.length - 1][1]) < 1) corners.pop();
    // 동그라미: 가운데에서 거리가 고르면
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, err = 0;
    if (rx > 4 && ry > 4) {
      pts.forEach(function (q) { err += Math.abs(Math.hypot((q[0] - cx) / rx, (q[1] - cy) / ry) - 1); });
      err /= pts.length;
    } else err = 1;
    if (corners.length === 3 && err > 0.07) return { kind: 'triangle', p: corners.map(G).concat([G(corners[0])]) };
    if (corners.length === 4 && err > 0.06) {
      // 변이 거의 수평 · 수직이면 반듯한 네모 (모눈에 맞춤), 아니면 그린 꼭짓점대로
      var axis = corners.every(function (q, i) { var r = corners[(i + 1) % 4], t = Math.abs(Math.atan2(r[1] - q[1], r[0] - q[0])) % (Math.PI / 2); return t < 0.22 || t > Math.PI / 2 - 0.22; });
      if (axis) { var p0 = G([x0, y0]), p1 = G([x1, y1]); return { kind: 'rect', p: shapePoints('rect', p0, p1) }; }
      return { kind: 'quad', p: corners.map(G).concat([G(corners[0])]) };
    }
    if (err < 0.16) {
      if (Math.abs(rx - ry) < 0.12 * Math.max(rx, ry)) { var r0 = (rx + ry) / 2; rx = ry = r0; }   // 거의 원이면 정원
      return { kind: 'ellipse', p: shapePoints('ellipse', [cx - rx, cy - ry], [cx + rx, cy + ry]) };
    }
    return null;
  }

  /* ---------- 창 ---------- */
  var ICONS = {
    pen: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    hl: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
    eraser: '<path d="M7 21h13"/><path d="m5.6 13.4 7.8-7.8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L11 20H8l-2.4-2.4a2.9 2.9 0 0 1 0-4.2Z"/><path d="m9.5 9.5 5 5"/>',
    cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
    select: '<path d="M7 22a5 5 0 0 1-2-4"/><path d="M3.3 14A6.8 6.8 0 0 1 2 10c0-4.4 4.5-8 10-8s10 3.6 10 8-4.5 8-10 8a12 12 0 0 1-5-1"/><circle cx="5" cy="16" r="2"/>',
    line: '<path d="M5 19 19 5"/>',
    arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
    rect: '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    minus: '<path d="M5 12h14"/>', plus: '<path d="M5 12h14M12 5v14"/>'
  };
  var TOOLS = [['pen', '펜', 'P'], ['hl', '형광펜', 'H'], ['eraser', '지우개 – 닿은 획을 통째로', 'E'], ['cut', '부분 지우개 – 닿은 곳만', 'X'], ['select', '올가미 – 둘러서 고르고 옮기기', 'S'],
    ['line', '직선 (Shift: 45°)', 'L'], ['arrow', '화살표 (Shift: 45°)', 'A'], ['rect', '네모 (Shift: 정사각형)', 'R'], ['ellipse', '동그라미 (Shift: 정원)', 'O']];
  function svg(name) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') n.textContent = attrs[k]; else if (k === 'html') n.innerHTML = attrs[k]; else n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function loadPrefs() {
    var d = { finger: true, crop: true, snap: 'hold', bg: '', tool: 'pen', pen: COLORS[0][0], hlc: HL_COLORS[0][0], penSize: 4, hlSize: 20 };
    try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { return d; }
  }

  function open(opts) {
    opts = opts || {};
    var ink = opts.ink ? JSON.parse(JSON.stringify(opts.ink)) : { w: 900, h: 500, strokes: [] };
    var prefs = loadPrefs();
    if (ink.bg == null) ink.bg = opts.ink ? '' : prefs.bg;
    var tool = prefs.tool === 'select' || !ICONS[prefs.tool] ? 'pen' : prefs.tool;
    var penColor = prefs.pen, hlColor = prefs.hlc, penSize = prefs.penSize, hlSize = prefs.hlSize;
    var undo = [], redo = [], cur = null, before = null, dirty = false, penSeen = false;
    var sel = [], lasso = null, moving = null, zoom = 1;
    function savePrefs() {
      prefs.tool = tool; prefs.pen = penColor; prefs.hlc = hlColor; prefs.penSize = penSize; prefs.hlSize = hlSize; prefs.bg = ink.bg;
      try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* 저장 못 해도 그리기는 된다 */ }
    }

    var canvas = el('canvas', { class: 'ink-canvas' });
    var tools = el('div', { class: 'ink-bar ink-tools', role: 'toolbar', 'aria-label': '도구' });
    var opts2 = el('div', { class: 'ink-bar ink-opts' });
    var selBar = el('div', { class: 'ink-bar ink-selbar', hidden: '' });
    function btn(label, cls, run, title, icon) {
      var b = el('button', { class: 'ink-btn ' + cls, type: 'button', title: title || label, 'aria-label': title || label });
      if (icon) { b.innerHTML = svg(icon); b.classList.add('ink-icon'); if (label) b.appendChild(el('span', { text: label })); }
      else b.textContent = label;
      b.addEventListener('click', run);
      return b;
    }
    function sep() { return el('span', { class: 'ink-sep' }); }

    TOOLS.forEach(function (t, i) {
      if (i === 5) tools.appendChild(sep());
      var b = btn('', 'ink-tool ink-' + t[0], function () { setTool(t[0]); }, t[1] + ' (' + t[2] + ')', t[0]);
      b.dataset.tool = t[0];
      tools.appendChild(b);
    });
    tools.appendChild(sep());
    var undoBtn = btn('', 'ink-undo', function () { doUndo(); }, '되돌리기 (Ctrl+Z)', 'undo');
    var redoBtn = btn('', 'ink-redo', function () { doRedo(); }, '다시 하기 (Ctrl+Y)', 'redo');
    tools.appendChild(undoBtn); tools.appendChild(redoBtn);

    // 색 · 굵기 · 바탕 · 칸 · 확대 · 옵션
    var swatches = el('div', { class: 'ink-swatches' });
    var custom = el('input', { type: 'color', class: 'ink-custom', title: '색 직접 고르기', 'aria-label': '색 직접 고르기' });
    custom.addEventListener('input', function () { pickColor(custom.value); });
    var sizes = el('div', { class: 'ink-sizes' });
    var range = el('input', { type: 'range', class: 'ink-range', title: '굵기', 'aria-label': '굵기' });
    range.addEventListener('input', function () { if (tool === 'hl') hlSize = +range.value; else penSize = +range.value; sync(); });
    var bgSel = el('select', { class: 'ink-bg', title: '바탕', 'aria-label': '바탕' });
    BGS.forEach(function (b) { bgSel.appendChild(el('option', { value: b[0], text: b[1] })); });
    bgSel.addEventListener('change', function () { ink.bg = bgSel.value; dirty = true; savePrefs(); paint(); });
    var zoomVal = el('span', { class: 'ink-zoom-val' });
    function check(label, key, title, after) {
      var inp = el('input', { type: 'checkbox' });
      inp.checked = !!prefs[key];
      inp.addEventListener('change', function () { prefs[key] = inp.checked; savePrefs(); if (after) after(); });
      return el('label', { class: 'ink-check', title: title }, [inp, el('span', { text: label })]);
    }
    opts2.appendChild(swatches); opts2.appendChild(custom); opts2.appendChild(sep());
    opts2.appendChild(sizes); opts2.appendChild(range); opts2.appendChild(sep());
    opts2.appendChild(bgSel);
    opts2.appendChild(btn('아래로', 'ink-grow', function () { ink.h += 250; dirty = true; size2(); paint(); }, '칸을 아래로 250px 늘립니다'));
    opts2.appendChild(btn('옆으로', 'ink-grow-x', function () { ink.w += 300; dirty = true; size2(); paint(); }, '칸을 오른쪽으로 300px 늘립니다'));
    opts2.appendChild(sep());
    opts2.appendChild(btn('', 'ink-zoom-out', function () { setZoom(zoom / 1.25); }, '작게 보기', 'minus'));
    opts2.appendChild(zoomVal);
    opts2.appendChild(btn('', 'ink-zoom-in', function () { setZoom(zoom * 1.25); }, '크게 보기', 'plus'));
    opts2.appendChild(sep());
    // 도형 보정: 멈추면(기본) · 항상 · 끔
    var snapSel = el('select', { class: 'ink-snap', title: '손으로 그린 선 · 세모 · 네모 · 동그라미를 반듯하게 고칩니다. 모눈 · 점 바탕이면 눈금에 맞춥니다.', 'aria-label': '도형 보정' });
    [['hold', '도형 보정: 끝에서 멈추면'], ['always', '도형 보정: 항상'], ['off', '도형 보정: 끔']].forEach(function (o) { snapSel.appendChild(el('option', { value: o[0], text: o[1] })); });
    snapSel.value = prefs.snap || 'hold';
    snapSel.addEventListener('change', function () { prefs.snap = snapSel.value; savePrefs(); });
    opts2.appendChild(snapSel);
    opts2.appendChild(check('손가락으로 그리기', 'finger', '끄면 손가락으로는 화면을 움직이고, 펜·마우스로만 그립니다', touchMode));
    opts2.appendChild(check('여백 자르기', 'crop', '넣을 때 그린 곳 둘레만 남기고 빈 곳을 잘라 냅니다 (고칠 때는 칸 전체가 그대로 있습니다)'));
    opts2.appendChild(btn('모두 지우기', 'ink-clear', function () { if (!ink.strokes.length) return; begin(); ink.strokes = []; sel = []; end(); paint(); }));

    var selInfo = el('span', { class: 'ink-selinfo' });
    selBar.appendChild(selInfo);
    selBar.appendChild(btn('복제', 'ink-dup', function () { duplicate(); }, '고른 것을 복제 (Ctrl+D)', 'copy'));
    selBar.appendChild(btn('지우기', 'ink-del', function () { removeSel(); }, '고른 것을 지우기 (Delete)', 'trash'));
    selBar.appendChild(btn('고르기 풀기', 'ink-unsel', function () { sel = []; sync(); paint(); }, '고르기 풀기 (Esc)'));
    selBar.appendChild(el('span', { class: 'ink-selhint', text: '끌어서 옮기기 · 색을 누르면 색 바꾸기' }));

    var wrap = el('div', { class: 'ink-overlay', role: 'dialog', 'aria-label': '손글씨' }, [
      el('div', { class: 'ink-box' }, [
        el('div', { class: 'ink-head' }, [el('span', { class: 'ink-title', text: opts.title || '손글씨' }), tools]),
        el('div', { class: 'ink-head ink-head2' }, [opts2]),
        selBar,
        el('div', { class: 'ink-scroll' }, [canvas]),
        el('div', { class: 'ink-foot' }, [
          el('span', { class: 'ink-hint', text: '펜 · 손가락 · 마우스로 그리세요. 펜을 쓰면 손바닥 닿음은 무시하고, 펜 뒤쪽(지우개 끝)으로 지웁니다.' }),
          btn('취소', 'ink-cancel', function () { close(false); }),
          btn('넣기', 'ink-save mod-cta', function () { close(true); }, '넣기 (Ctrl+Enter)')
        ])
      ])
    ]);

    function isShape(t) { return !!SHAPES[t]; }
    function setTool(t) {
      if (t !== 'select' && sel.length) sel = [];
      tool = t; lasso = null;
      savePrefs(); sync(); paint();
    }
    function pickColor(c) {
      if (sel.length) {                                     // 고른 것의 색 바꾸기
        begin();
        ink.strokes = ink.strokes.map(function (st, i) { return sel.indexOf(i) >= 0 ? Object.assign({}, st, { c: c }) : st; });
        end(); paint();
        return;
      }
      if (tool === 'hl') hlColor = c; else { penColor = c; if (tool !== 'pen' && !isShape(tool)) tool = 'pen'; }
      savePrefs(); sync();
    }
    function sync() {
      var hlMode = tool === 'hl';
      tools.querySelectorAll('.ink-tool').forEach(function (b) { b.classList.toggle('is-on', b.dataset.tool === tool); b.setAttribute('aria-pressed', String(b.dataset.tool === tool)); });
      // 색 견본: 형광펜이면 형광펜 색들
      var list = hlMode ? HL_COLORS : COLORS, color = hlMode ? hlColor : penColor;
      swatches.innerHTML = '';
      list.forEach(function (c) {
        var b = el('button', { class: 'ink-color' + (c[0] === color && !sel.length ? ' is-on' : ''), type: 'button', title: c[1], 'aria-label': c[1], style: 'background:' + c[0] });
        b.dataset.color = c[0];
        b.addEventListener('click', function () { pickColor(c[0]); });
        swatches.appendChild(b);
      });
      custom.value = /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000';
      sizes.innerHTML = '';
      var size = hlMode ? hlSize : penSize;
      (hlMode ? SIZES.hl : SIZES.pen).forEach(function (s) {
        var b = btn(s[1], 'ink-size' + (s[0] === size ? ' is-on' : ''), function () { if (hlMode) hlSize = s[0]; else penSize = s[0]; savePrefs(); sync(); });
        b.dataset.size = s[0];
        sizes.appendChild(b);
      });
      var rg = hlMode ? RANGE.hl : RANGE.pen;
      range.min = rg[0]; range.max = rg[1]; range.value = size;
      bgSel.value = ink.bg || '';
      undoBtn.disabled = !undo.length; redoBtn.disabled = !redo.length;
      selBar.hidden = !sel.length;
      selInfo.textContent = sel.length + '개 고름';
      zoomVal.textContent = Math.round(zoom * 100) + '%';
      canvas.style.cursor = tool === 'select' ? 'default' : tool === 'eraser' || tool === 'cut' ? 'cell' : 'crosshair';
    }
    function touchMode() { canvas.style.touchAction = prefs.finger ? 'none' : 'pan-x pan-y pinch-zoom'; }

    /* 되돌리기 · 다시 하기 – 바꿀 때마다 획 목록을 새 배열로 바꾸고, 바꾸기 전 배열을 쌓아 둔다 */
    function begin() { before = ink.strokes; }
    function end() {
      if (before && before !== ink.strokes) { undo.push(before); if (undo.length > 300) undo.shift(); redo = []; dirty = true; }
      before = null; sync();
    }
    function doUndo() { if (!undo.length) return; redo.push(ink.strokes); ink.strokes = undo.pop(); sel = []; dirty = true; sync(); paint(); }
    function doRedo() { if (!redo.length) return; undo.push(ink.strokes); ink.strokes = redo.pop(); sel = []; dirty = true; sync(); paint(); }
    function removeSel() {
      if (!sel.length) return;
      begin(); ink.strokes = ink.strokes.filter(function (st, i) { return sel.indexOf(i) < 0; }); sel = []; end(); paint();
    }
    function duplicate() {
      if (!sel.length) return;
      begin();
      var copies = sel.map(function (i) { return moved(ink.strokes[i], 16, 16); });
      var n = ink.strokes.length;
      ink.strokes = ink.strokes.concat(copies);
      sel = copies.map(function (c, k) { return n + k; });
      end(); paint();
    }

    var dpr = window.devicePixelRatio || 1, g = canvas.getContext('2d');
    function size2() {
      canvas.style.width = Math.round(ink.w * zoom) + 'px'; canvas.style.height = Math.round(ink.h * zoom) + 'px';
      canvas.width = Math.round(ink.w * zoom * dpr); canvas.height = Math.round(ink.h * zoom * dpr);
    }
    function setZoom(z) {
      zoom = Math.max(0.3, Math.min(4, Math.round(z * 100) / 100));
      size2(); sync(); paint();
    }
    function selBox() {
      var b = bounds(sel.map(function (i) { return ink.strokes[i]; }).filter(Boolean), 6);
      return b;
    }
    function paint() {
      g.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      g.clearRect(0, 0, ink.w, ink.h);
      drawBg(g, ink.w, ink.h, ink.bg);
      ink.strokes.forEach(function (st) { drawStroke(g, st); });
      if (cur) drawStroke(g, cur);
      // 올가미 · 고른 것
      g.save();
      g.lineWidth = 1.2 / zoom; g.setLineDash([5 / zoom, 4 / zoom]); g.strokeStyle = '#2e9e6e';
      if (lasso && lasso.length > 1) { g.beginPath(); g.moveTo(lasso[0][0], lasso[0][1]); lasso.forEach(function (q) { g.lineTo(q[0], q[1]); }); g.stroke(); }
      if (sel.length) {
        var b = selBox();
        if (b) { g.fillStyle = 'rgba(46, 158, 110, .06)'; g.fillRect(b.x, b.y, b.w, b.h); g.strokeRect(b.x, b.y, b.w, b.h); }
      }
      g.restore();
    }
    function pt(e) {
      var r = canvas.getBoundingClientRect();
      var pr = e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5;
      return [Math.round((e.clientX - r.left) * ink.w / r.width * 10) / 10, Math.round((e.clientY - r.top) * ink.h / r.height * 10) / 10, Math.round(pr * 100) / 100];
    }
    function erase(p) {
      var keep = ink.strokes.filter(function (st) { return !hits(st, p[0], p[1], 8 / Math.min(zoom, 1)); });
      if (keep.length !== ink.strokes.length) { ink.strokes = keep; paint(); }
    }
    function cut(p) {
      var next = cutStrokes(ink.strokes, p[0], p[1], 7 / Math.min(zoom, 1));
      if (next !== ink.strokes) { ink.strokes = next; paint(); }
    }
    function pickLasso(poly) {
      if (poly.length < 3) return [];
      var out = [];
      ink.strokes.forEach(function (st, i) {
        var pts = dense(st.p, 6), inside = 0;
        pts.forEach(function (q) { if (inPolygon(q[0], q[1], poly)) inside++; });
        if (pts.length && inside / pts.length >= 0.5) out.push(i);
      });
      return out;
    }

    var mode = null;          // 'draw' · 'erase' · 'cut' · 'lasso' · 'move' · 'shape'
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'pen') penSeen = true;
      else if (e.pointerType === 'touch' && (penSeen || !prefs.finger)) return;    // 펜을 쓰는 중이거나 손가락 그리기를 껐으면 무시
      if (e.button > 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      var p = pt(e);
      // 펜의 지우개 끝(버튼 5) 이나 지우개 도구
      if (tool === 'eraser' || e.button === 5 || (e.buttons & 32)) { mode = 'erase'; begin(); erase(p); return; }
      if (tool === 'cut') { mode = 'cut'; begin(); cut(p); return; }
      if (tool === 'select') {
        var b = sel.length && selBox();
        if (b && p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h) { mode = 'move'; begin(); moving = { from: p, base: ink.strokes }; return; }
        mode = 'lasso'; sel = []; lasso = [p]; sync(); paint(); return;
      }
      if (isShape(tool)) { mode = 'shape'; cur = { c: penColor, s: penSize, p: [p, p], k: tool, from: p }; if (tool === 'arrow') cur.a = 1; paint(); return; }
      mode = 'draw';
      cur = tool === 'hl' ? { c: hlColor, s: hlSize, p: [p], t: 'hl' } : { c: penColor, s: penSize, p: [p] };
      paint();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!mode) return;
      e.preventDefault();
      var p = pt(e);
      if (mode === 'erase') { erase(p); return; }
      if (mode === 'cut') { cut(p); return; }
      if (mode === 'lasso') { lasso.push(p); paint(); return; }
      if (mode === 'move') {
        var dx = p[0] - moving.from[0], dy = p[1] - moving.from[1];
        ink.strokes = moving.base.map(function (st, i) { return sel.indexOf(i) >= 0 ? moved(st, dx, dy) : st; });
        paint(); return;
      }
      if (mode === 'shape') { cur.p = shapePoints(cur.k, cur.from, p, e.shiftKey); paint(); return; }
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      (evs.length ? evs : [e]).forEach(function (ev) { cur.p.push(pt(ev)); });
      holdCheck(p);
      paint();
    });
    // 펜을 떼지 않고 잠깐(0.5초) 멈추면 도형으로 보정 (보정 뒤 다시 움직이면 손글씨로 돌아간다)
    var holdTimer = null, holdAt = null;
    function holdCheck(p) {
      if (mode !== 'draw' || !cur || cur.t || prefs.snap === 'off') return;
      if (cur.raw) {                                           // 이미 보정했는데 움직이면 되돌린다
        if (Math.hypot(p[0] - holdAt[0], p[1] - holdAt[1]) > 6) { cur.p = cur.raw.concat([p]); cur.raw = null; cur.k = 0; }
        return;
      }
      if (holdAt && Math.hypot(p[0] - holdAt[0], p[1] - holdAt[1]) <= 3) return;
      holdAt = p;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(function () {
        if (mode !== 'draw' || !cur || cur.raw) return;
        var r = recognize(cur.p, ink.bg);
        if (!r) return;
        cur.raw = cur.p; cur.p = r.p; cur.k = 1;
        paint();
      }, 500);
    }
    function finish() {
      if (!mode) return;
      var m = mode; mode = null;
      if (m === 'erase' || m === 'cut' || m === 'move') { moving = null; end(); paint(); return; }
      if (m === 'lasso') { sel = pickLasso(lasso || []); lasso = null; sync(); paint(); return; }
      clearTimeout(holdTimer); holdAt = null;
      // '그리면 바로 보정' 이면 떼는 순간 알아본다
      if (m === 'draw' && cur && !cur.t && !cur.k && prefs.snap === 'always') {
        var rr = recognize(cur.p, ink.bg);
        if (rr) { cur.p = rr.p; cur.k = 1; }
      }
      if (cur && cur.p.length) {
        var st = { c: cur.c, s: cur.s, p: cur.p.map(function (q) { return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, q[2]]; }) };
        if (cur.t) st.t = cur.t;
        if (cur.a) st.a = 1;
        if (cur.k) st.k = 1;
        // 도형을 거의 안 끌었으면 버린다 (잘못 누름)
        var tiny = m === 'shape' && Math.hypot(st.p[st.p.length - 1][0] - st.p[0][0], st.p[st.p.length - 1][1] - st.p[0][1]) < 3 && st.p.length <= 2;
        if (!tiny) { begin(); ink.strokes = ink.strokes.concat([st]); end(); }
      }
      cur = null; paint();
    }
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    // Ctrl + 휠: 크게 · 작게
    canvas.addEventListener('wheel', function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });

    var KEYS = {}; TOOLS.forEach(function (t) { KEYS[t[2].toLowerCase()] = t[0]; });
    function onKey(e) {
      var typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '') && e.target.type !== 'checkbox' && e.target.type !== 'range';
      var mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (sel.length || lasso) { sel = []; lasso = null; sync(); paint(); } else close(false);
        return;
      }
      if (mod && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (typing) return;
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); doUndo(); return; }
      if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); e.stopPropagation(); doRedo(); return; }
      if (mod && k === 'a') { e.preventDefault(); e.stopPropagation(); tool = 'select'; sel = ink.strokes.map(function (s, i) { return i; }); sync(); paint(); return; }
      if (mod && k === 'd') { e.preventDefault(); e.stopPropagation(); duplicate(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); e.stopPropagation(); removeSel(); return; }
      if (!mod && !e.altKey && KEYS[k]) { e.preventDefault(); e.stopPropagation(); setTool(KEYS[k]); return; }
      if (!mod && (e.key === '[' || e.key === ']')) {
        e.preventDefault(); e.stopPropagation();
        var d = e.key === ']' ? 1 : -1, rg = tool === 'hl' ? RANGE.hl : RANGE.pen;
        if (tool === 'hl') hlSize = Math.max(rg[0], Math.min(rg[1], hlSize + d * 2)); else penSize = Math.max(rg[0], Math.min(rg[1], penSize + d));
        savePrefs(); sync();
      }
    }
    function close(save) {
      if (!save && dirty && ink.strokes.length && !window.confirm('그린 것을 버릴까요?')) return;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (opts.onClose) opts.onClose();
      if (!save) { if (opts.onCancel) opts.onCancel(); return; }
      if (!ink.strokes.length) { if (opts.onCancel) opts.onCancel(); return; }
      var data = { w: ink.w, h: ink.h, strokes: ink.strokes };
      if (ink.bg) data.bg = ink.bg;
      // 흰 바탕 2배 크기 PNG (어두운 테마 · 인쇄 · 다른 프로그램에서도 잘 보이게)
      render(data, 2, '#ffffff', !!prefs.crop).toBlob(function (blob) {
        blob.arrayBuffer().then(function (buf) { opts.onSave(embed(new Uint8Array(buf), data), data); });
      }, 'image/png');
    }
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(wrap);
    // 좁은 화면에서는 칸 전체가 보이게 처음 배율을 맞춘다
    //   새 손글씨면 칸을 화면 폭에 맞춘다 (휴대폰에서 글씨가 너무 작아지지 않게)
    var avail = Math.max(240, (window.innerWidth || ink.w) - (window.innerWidth <= 700 ? 26 : 64));
    if (!opts.ink && ink.w > avail) ink.w = Math.max(300, Math.floor(avail));
    if (ink.w > avail) zoom = Math.max(0.3, Math.floor(avail / ink.w * 100) / 100);
    touchMode(); size2(); sync(); paint();
    return { close: close, element: wrap };
  }

  return { open: open, read: read, embed: embed, render: render, bounds: bounds, cutStrokes: cutStrokes, shapePoints: shapePoints, recognize: recognize };
});
