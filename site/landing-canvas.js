/* 첫 화면을 HTML-in-Canvas 로 그리기 – 받기 화면(진짜 HTML)을 WebGL 텍스처로 옮겨, 포인터가 지나간 자리에 물결을 일으킨다.
   글 · 링크 · 단추는 캔버스 안에서도 그대로 HTML 이라 눌리고, 읽히고, 탭 키로 오간다.
   이 기능이 없는 브라우저(Chrome · Edge 157 보다 옛 판, Firefox, Safari)와 움직임 줄이기 설정에서는 아무것도 하지 않는다. */
(function () {
  'use strict';
  var home = document.querySelector('.landing'), sheet = document.querySelector('.landing-sheet');
  if (!home || !sheet || !('content' in HTMLCanvasElement.prototype) || !HTMLCanvasElement.prototype.updateElementGeometry) return;
  if (!window.WebGL2RenderingContext || !WebGL2RenderingContext.prototype.texElementSubImage2D) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var canvas = document.createElement('canvas');
  canvas.className = 'landing-canvas';
  canvas.setAttribute('content', 'drawable');
  var gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return;

  /* ---------- 셰이더 ---------- */
  var VERT = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  // 물결: r = 높이, g = 속도. 이웃과의 높이 차이만큼 당겨지고 조금씩 잦아든다
  var WAVE = '#version 300 es\nprecision highp float; uniform sampler2D s; uniform vec2 a, b; uniform float push, size; out vec4 o;\n' +
    'void main() { ivec2 i = ivec2(gl_FragCoord.xy), m = textureSize(s, 0) - 1; vec2 c = texelFetch(s, i, 0).rg;\n' +
    '#define H(x, y) texelFetch(s, clamp(i + ivec2(x, y), ivec2(0), m), 0).r\n' +
    'float near = (H(1, 0) + H(-1, 0) + H(0, 1) + H(0, -1)) * .2 + (H(1, 1) + H(-1, 1) + H(1, -1) + H(-1, -1)) * .05;\n' +
    'float v = (c.g + (near - c.r) * 1.1) * .982, h = (c.r + v) * .996;\n' +
    'vec2 q = gl_FragCoord.xy - a, d = b - a; float t = clamp(dot(q, d) / max(dot(d, d), 1e-4), 0., 1.); float r = length(q - d * t) / size;\n' +
    'h -= push * exp(-r * r); o = vec4(h, v, 0., 1.); }';
  // 화면: 물결의 기울기만큼 HTML 을 비껴 읽고, 형석처럼 녹색 · 보라로 살짝 갈라지게 한다
  var SHOW = '#version 300 es\nprecision highp float; uniform sampler2D s, page; uniform vec2 full; uniform float cell, dpr; out vec4 o;\n' +
    'void main() { vec2 px = vec2(gl_FragCoord.x, full.y - gl_FragCoord.y), u = px / (cell * vec2(textureSize(s, 0))), e = 1. / vec2(textureSize(s, 0));\n' +
    'vec2 n = vec2(texture(s, u + vec2(e.x, 0.)).r - texture(s, u - vec2(e.x, 0.)).r, texture(s, u + vec2(0., e.y)).r - texture(s, u - vec2(0., e.y)).r);\n' +
    'float k = length(n); n *= min(1., .7 / max(k, 1e-4)); vec2 f = n * 34. * dpr;\n' +
    'vec3 c = vec3(texture(page, (px + f * 1.14) / full).r, texture(page, (px + f) / full).g, texture(page, (px + f * .86) / full).b);\n' +
    'float l = dot(n, vec2(-.55, -.83)); c += max(l, 0.) * vec3(.20, .42, .30) * .9 - max(-l, 0.) * vec3(.24, .34, .12) * .9; o = vec4(c, 1.); }';
  function program(frag) {
    var g = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]].forEach(function (x) { var h = gl.createShader(x[0]); gl.shaderSource(h, x[1]); gl.compileShader(h); gl.attachShader(g, h); });
    gl.bindAttribLocation(g, 0, 'p'); gl.linkProgram(g);
    if (!gl.getProgramParameter(g, gl.LINK_STATUS)) return null;
    var u = {}, n = gl.getProgramParameter(g, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(g, i).name; u[name] = gl.getUniformLocation(g, name); }
    return { g: g, u: u };
  }
  var wave = program(WAVE), show = program(SHOW);
  if (!wave || !show) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function texture() {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  var CELL = 4;                                   // 물결 한 칸의 크기 (CSS 픽셀)
  var page = texture(), pool = [0, 1].map(function () { return { t: texture(), f: gl.createFramebuffer() }; });
  var cols = 0, rows = 0, dpr = 1, ready = false, drawn = false;

  /* ---------- 자리 잡기 ---------- */
  function size() {
    dpr = window.devicePixelRatio || 1;
    var w = home.clientWidth;
    sheet.style.width = w + 'px';                 // 캔버스 안의 칸은 내용만큼 줄어드므로 너비를 정해 준다
    var h = sheet.offsetHeight, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (!w || !h) return;
    canvas.style.height = h + 'px';
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; drawn = false; }
    cols = Math.ceil(w / CELL); rows = Math.ceil(h / CELL);
    pool.forEach(function (x) {
      gl.bindTexture(gl.TEXTURE_2D, x.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, cols, rows, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x.t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    });
    ready = true; canvas.requestPaint();
  }

  /* ---------- 그리기 ---------- */
  function step(d) {
    gl.useProgram(wave.g); gl.viewport(0, 0, cols, rows);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pool[1].f); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pool[0].t);
    gl.uniform1i(wave.u.s, 0); gl.uniform2f(wave.u.a, d ? d[0] / CELL : 0, d ? d[1] / CELL : 0); gl.uniform2f(wave.u.b, d ? d[2] / CELL : 0, d ? d[3] / CELL : 0);
    gl.uniform1f(wave.u.push, d ? d[4] : 0); gl.uniform1f(wave.u.size, (d ? d[5] : 1) / CELL);
    gl.drawArrays(gl.TRIANGLES, 0, 3); pool.reverse();
  }
  function paint() {
    if (!drawn) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(show.g); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, page); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pool[0].t);
    gl.uniform1i(show.u.s, 0); gl.uniform1i(show.u.page, 1); gl.uniform2f(show.u.full, canvas.width, canvas.height);
    gl.uniform1f(show.u.cell, CELL * dpr); gl.uniform1f(show.u.dpr, dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // HTML 이 바뀔 때마다(글꼴이 오거나, 단추 위에 올리거나, 테마가 바뀌거나) 브라우저가 부른다
  canvas.onpaint = function () {
    if (!ready) return;
    try {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, page);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheet, { width: canvas.width, height: canvas.height });
      if (!drawn) canvas.updateElementGeometry(sheet, { canvasTransform: new DOMMatrix() });      // 보이는 자리에서 그대로 눌리게
      drawn = true; paint();
    } catch (e) { undo(); }
  };

  /* ---------- 물결: 움직일 때만 돌고, 잦아들면 멈춘다 ---------- */
  var drops = [], until = 0, frame = 0, last = 0, rest = 0;
  function stir(d) { if (drops.length < 40) drops.push(d); until = performance.now() + 4500; if (!frame) { last = performance.now(); rest = 0; frame = requestAnimationFrame(tick); } }
  function tick(now) {
    frame = 0;
    if (!ready) return;
    rest += Math.min(50, now - last); last = now;
    for (; rest >= 8; rest -= 8) step(drops.shift());
    if (now > until) { pool.forEach(function (x) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }); paint(); return; }
    paint(); frame = requestAnimationFrame(tick);
  }
  var px = null, py = 0;
  function at(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function move(e) {
    var q = at(e);
    if (px !== null) { var far = Math.hypot(q[0] - px, q[1] - py); if (far < 2) return; stir([px, py, q[0], q[1], Math.min(.75, .12 + far * .016), 15]); }
    px = q[0]; py = q[1];
  }
  function down(e) { var q = at(e); px = q[0]; py = q[1]; stir([px, py, px, py, 1.1, 20]); }
  function leave() { px = null; }
  home.addEventListener('pointermove', move, { passive: true });
  home.addEventListener('pointerdown', down, { passive: true });
  home.addEventListener('pointerleave', leave); home.addEventListener('pointercancel', leave);

  /* ---------- 시작 · 되돌리기 ---------- */
  var watch = new ResizeObserver(size);
  function undo() {        // 그래픽 장치를 잃거나 그리기에 실패하면 원래 HTML 로
    ready = false; cancelAnimationFrame(frame); frame = 1; watch.disconnect();
    sheet.removeAttribute('drawable'); sheet.style.width = ''; home.insertBefore(sheet, home.firstChild); canvas.remove();
  }
  canvas.addEventListener('webglcontextlost', undo);
  sheet.setAttribute('drawable', '');
  home.insertBefore(canvas, sheet); canvas.appendChild(sheet);
  watch.observe(sheet); watch.observe(home);
  // 처음 한 번, 아이콘에 물방울이 떨어진다
  setTimeout(function () {
    var i = sheet.querySelector('.landing-icon').getBoundingClientRect(), r = canvas.getBoundingClientRect(), x = i.left + i.width / 2 - r.left, y = i.top + i.height / 2 - r.top;
    if (ready) stir([x, y, x, y, 1.6, 24]);
  }, 700);
})();
