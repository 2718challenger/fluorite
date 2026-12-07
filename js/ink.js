/* ==========================================================================
 * Fluorite – 손글씨 블록 (펜 · 손가락 · 마우스로 그리기)
 *
 *   그린 것은 PNG 그림으로 저장한다 → 읽기 보기 · Word · 한글 · LaTeX 어디서나 그대로 보인다.
 *   PNG 안의 글 조각(tEXt, 이름 "fluorite-ink")에 획 정보를 담아 두어 나중에 다시 고칠 수 있다.
 *
 *   FluoriteInk.open({ ink, title, onSave(pngBytes, ink) })   그리기 창
 *   FluoriteInk.read(pngBytes) → ink | null                    PNG 에 담긴 획 정보
 *   ink = { w, h, strokes: [{ c: 색, s: 굵기, p: [[x, y, 압력], …] }] }
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteInk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'fluorite-ink';
  var COLORS = [['#1f2328', '검정'], ['#1d4ed8', '파랑'], ['#dc2626', '빨강'], ['#15803d', '초록']];
  var SIZES = [[2, '가늘게'], [4, '보통'], [8, '굵게']];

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
  function drawStroke(g, st) {
    var p = st.p;
    if (!p.length) return;
    g.strokeStyle = g.fillStyle = st.c;
    g.lineCap = g.lineJoin = 'round';
    if (p.length === 1) { g.beginPath(); g.arc(p[0][0], p[0][1], st.s * (0.5 + p[0][2] / 2) / 2, 0, Math.PI * 2); g.fill(); return; }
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
  }
  function render(ink, scale, bg) {
    var c = document.createElement('canvas');
    c.width = Math.round(ink.w * scale); c.height = Math.round(ink.h * scale);
    var g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
    g.scale(scale, scale);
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

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function open(opts) {
    opts = opts || {};
    var ink = opts.ink ? JSON.parse(JSON.stringify(opts.ink)) : { w: 900, h: 500, strokes: [] };
    var undo = [], color = COLORS[0][0], size = SIZES[1][0], tool = 'pen', penSeen = false, cur = null, dirty = false;

    var canvas = el('canvas', { class: 'ink-canvas' });
    var bar = el('div', { class: 'ink-bar' });
    var wrap = el('div', { class: 'ink-overlay', role: 'dialog', 'aria-label': '손글씨' }, [
      el('div', { class: 'ink-box' }, [
        el('div', { class: 'ink-head' }, [el('span', { class: 'ink-title', text: opts.title || '손글씨' }), bar]),
        el('div', { class: 'ink-scroll' }, [canvas]),
        el('div', { class: 'ink-foot' }, [
          el('span', { class: 'ink-hint', text: '펜 · 손가락 · 마우스로 그리세요. 펜을 쓰면 손바닥 닿음은 무시합니다.' }),
          btn('취소', 'ink-cancel', function () { close(false); }),
          btn('넣기', 'ink-save mod-cta', function () { close(true); })
        ])
      ])
    ]);
    function btn(label, cls, run, title) { var b = el('button', { class: 'ink-btn ' + cls, type: 'button', title: title || label, text: label }); b.addEventListener('click', run); return b; }
    COLORS.forEach(function (c) {
      var b = el('button', { class: 'ink-color', type: 'button', title: c[1], 'aria-label': c[1], style: 'background:' + c[0] });
      b.addEventListener('click', function () { color = c[0]; tool = 'pen'; sync(); });
      b.dataset.color = c[0];
      bar.appendChild(b);
    });
    SIZES.forEach(function (s) {
      var b = btn(s[1], 'ink-size', function () { size = s[0]; tool = 'pen'; sync(); });
      b.dataset.size = s[0];
      bar.appendChild(b);
    });
    var eraser = btn('지우개', 'ink-eraser', function () { tool = tool === 'eraser' ? 'pen' : 'eraser'; sync(); }, '닿은 획을 지웁니다');
    bar.appendChild(eraser);
    bar.appendChild(btn('되돌리기', 'ink-undo', function () { if (undo.length) { ink.strokes = undo.pop(); dirty = true; paint(); } }, '되돌리기 (Ctrl+Z)'));
    bar.appendChild(btn('모두 지우기', 'ink-clear', function () { if (!ink.strokes.length) return; undo.push(ink.strokes.slice()); ink.strokes = []; dirty = true; paint(); }));
    bar.appendChild(btn('칸 늘리기', 'ink-grow', function () { ink.h += 250; dirty = true; size2(); paint(); }, '아래로 250px 늘립니다'));
    function sync() {
      bar.querySelectorAll('.ink-color').forEach(function (b) { b.classList.toggle('is-on', tool === 'pen' && b.dataset.color === color); });
      bar.querySelectorAll('.ink-size').forEach(function (b) { b.classList.toggle('is-on', +b.dataset.size === size); });
      eraser.classList.toggle('is-on', tool === 'eraser');
      canvas.style.cursor = tool === 'eraser' ? 'cell' : 'crosshair';
    }

    var dpr = window.devicePixelRatio || 1, g = canvas.getContext('2d');
    function size2() {
      canvas.style.width = ink.w + 'px'; canvas.style.height = ink.h + 'px';
      canvas.width = Math.round(ink.w * dpr); canvas.height = Math.round(ink.h * dpr);
    }
    function paint() {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, ink.w, ink.h);
      ink.strokes.forEach(function (st) { drawStroke(g, st); });
      if (cur) drawStroke(g, cur);
    }
    function pt(e) {
      var r = canvas.getBoundingClientRect();
      var pr = e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5;
      return [Math.round((e.clientX - r.left) * ink.w / r.width * 10) / 10, Math.round((e.clientY - r.top) * ink.h / r.height * 10) / 10, Math.round(pr * 100) / 100];
    }
    function erase(p) {
      var keep = ink.strokes.filter(function (st) { return !hits(st, p[0], p[1], 8); });
      if (keep.length !== ink.strokes.length) { if (!cur || !cur.erasing) { undo.push(ink.strokes.slice()); cur = { erasing: true, p: [] }; } ink.strokes = keep; dirty = true; paint(); }
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'pen') penSeen = true;
      else if (e.pointerType === 'touch' && penSeen) return;    // 펜을 쓰는 중에는 손바닥 무시
      if (e.button > 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      // 펜의 지우개 끝(버튼 5) 이나 지우개 도구
      if (tool === 'eraser' || e.button === 5 || (e.buttons & 32)) { cur = null; erase(pt(e)); if (!cur) cur = { erasing: true, p: [] }; return; }
      cur = { c: color, s: size, p: [pt(e)] };
      paint();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!cur) return;
      e.preventDefault();
      if (cur.erasing) { erase(pt(e)); return; }
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      (evs.length ? evs : [e]).forEach(function (ev) { cur.p.push(pt(ev)); });
      paint();
    });
    function finish() {
      if (!cur) return;
      if (!cur.erasing && cur.p.length) { undo.push(ink.strokes.slice()); ink.strokes.push(cur); dirty = true; }
      cur = null; paint();
    }
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (undo.length) { ink.strokes = undo.pop(); dirty = true; paint(); } }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(true); }
    }
    function close(save) {
      if (!save && dirty && ink.strokes.length && !window.confirm('그린 것을 버릴까요?')) return;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (!save) { if (opts.onCancel) opts.onCancel(); return; }
      if (!ink.strokes.length) { if (opts.onCancel) opts.onCancel(); return; }
      // 흰 바탕 2배 크기 PNG (어두운 테마 · 인쇄 · 다른 프로그램에서도 잘 보이게)
      render(ink, 2, '#ffffff').toBlob(function (blob) {
        blob.arrayBuffer().then(function (buf) { opts.onSave(embed(new Uint8Array(buf), ink), ink); });
      }, 'image/png');
    }
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(wrap);
    size2(); sync(); paint();
    return { close: close, element: wrap };
  }

  return { open: open, read: read, embed: embed, render: render };
});
