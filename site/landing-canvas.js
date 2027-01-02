/* 첫 화면을 HTML-in-Canvas 로 그리기 – 받기 화면(진짜 HTML)을 WebGL 텍스처로 옮겨, 형석이 빛을 받아 갈라 비추는 모습을 그린다.
   위에서 든 빛이 결정을 지나 초록에서 보라로 퍼지고, 글자와 단추는 그 빛을 가려 옅은 그늘을 드리운다. 빛은 포인터 쪽으로 천천히 기운다.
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
  if (!gl) return;

  /* ---------- 셰이더 ---------- */
  var VERT = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  // 단추(box: 왼 · 위 · 오른 · 아래, 둥글기 rad)는 빛 위에 떠 있어 물들지 않고 그늘만 드리운다. 1 = 단추 안
  var PLATE = 'uniform vec4 box[8]; uniform float rad[8]; float plate(vec2 q, float soft) { float m = 0.; for (int i = 0; i < 8; i++) { vec2 h = (box[i].zw - box[i].xy) * .5, e = abs(q - (box[i].xy + box[i].zw) * .5) - h + rad[i]; m = max(m, step(1., h.x) * smoothstep(soft, -soft, length(max(e, 0.)) + min(max(e.x, e.y), 0.) - rad[i])); } return m; }\n';
  // 배경과 얼마나 다른가 = 빛을 가리는 것(글자 · 단추). 멀수록 흐린 단계(lod)를 읽어 그늘 끝이 부드럽다
  // 그늘: 점에서 결정까지 거슬러 가며 가리는 것을 모은다. 작은 판에 그린 뒤 화면에 펴 바른다
  var SHADE = '#version 300 es\nprecision highp float; uniform sampler2D page; uniform vec2 full, area, gem; uniform float dark; out vec4 o;\n' + PLATE +
    'float block(vec2 q, float l) { vec3 c = textureLod(page, q / area, l).rgb; float y = dot(c, vec3(.3, .59, .11)); return dark > .5 ? smoothstep(.22, .62, y) : smoothstep(.16, .62, 1. - y); }\n' +
    'void main() { vec2 q = vec2(gl_FragCoord.x, full.y - gl_FragCoord.y) / full * area, d = gem - q; float r = length(d), run = min(r - 46., 210.), sum = 0., all = 0.; if (run < 4.) { o = vec4(0.); return; } d /= r;\n' +
    'float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));\n' +
    'for (int i = 0; i < 36; i++) { float t = (float(i) + j) / 36.; t *= t; float w = (1. - t) * (1. - t) * (.15 + t); vec2 p = q + d * (run * t + 2.); sum += max(block(p, 1. + t * 4.), plate(p, 1. + t * 14.)) * w; all += w; }\n' +
    'o = vec4(sum / all, 0., 0., 1.); }';
  // 화면: 결정(gem)에서 aim 쪽으로 퍼지는 빛살. 각도에 따라 초록 → 하늘 → 보라로 갈라지고, 결정 면에서 꺾인 밝은 줄이 섞인다
  var SHOW = '#version 300 es\nprecision highp float; uniform sampler2D page, shade; uniform vec2 full, area, gem; uniform float dark, aim, power, reach, dpr; out vec4 o;\n' + PLATE +
    'float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }\n' +
    'float noise(float x) { float i = floor(x), f = x - i; return mix(hash(i), hash(i + 1.), f * f * (3. - 2. * f)); }\n' +
    'vec3 hue(float x) { vec3 a = vec3(.10, .80, .42), b = vec3(.16, .78, .86), c = vec3(.36, .44, 1.), d = vec3(.66, .34, .98); return x < .46 ? mix(a, b, smoothstep(.12, .46, x)) : x < .7 ? mix(b, c, smoothstep(.46, .7, x)) : mix(c, d, smoothstep(.7, .95, x)); }\n' +
    'void main() { vec2 px = vec2(gl_FragCoord.x, full.y - gl_FragCoord.y) / full, q = px * area, v = q - gem; vec4 t = texture(page, px); vec3 c = t.rgb;\n' +
    'float r = length(v), a = atan(v.x, v.y) - aim; a = mod(a + 3.14159, 6.28318) - 3.14159;\n' +
    // 빛살의 폭과 밝기
    'float w = .62, x = a / w, edge = smoothstep(1., .25, abs(x)), fall = exp(-r / reach) * smoothstep(18., 70., r) * smoothstep(0., 220., area.y - q.y);\n' +
    'float soft = noise(a * 9. + aim * 2.3 + 40.) * .6 + noise(a * 23. - aim * 3.1 + 90.) * .4, fine = pow(noise(a * 34. + aim * 4.1 + 7.), 3.) * smoothstep(60., 320., r);\n' +
    'float ray = edge * fall * (.5 + .85 * soft + .5 * fine) * power, sh = texture(shade, vec2(px.x, 1. - px.y)).r, lit = ray * (1. - .85 * sh);\n' +
    'vec3 tint = hue(clamp(x * .6 + .5 + (soft - .5) * .2, 0., 1.));\n' +
    // 결정으로 들어오는 가는 흰 빛과, 결정 둘레의 밝음
    'vec2 in2 = -vec2(sin(aim), cos(aim)); float along = max(dot(v, in2), 0.), off = abs(dot(v, vec2(-in2.y, in2.x))), beam = smoothstep(0., 30., along) * exp(-off * off / (30. + along * .5)) * exp(-along / (reach * .5)) * power;\n' +
    'float halo = exp(-r * r / 3600.) * power, sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)), gemMask = smoothstep(.12, .3, sat) * step(abs(v.x), 44.) * step(abs(v.y), 44.);\n' +
    'float up = max(gemMask, plate(q, .5 / dpr)); lit *= 1. - up;\n' +
    'vec3 day = c * (1. - (1. - tint) * lit * .62) * (1. - .13 * sh * edge * fall * power * (1. - up)); day += (1. - day) * (beam * .9 + halo * .35) * (1. - up);\n' +
    'vec3 night = c + (1. - c) * (tint * lit * .62 + vec3(.80, .95, .90) * beam * .30 + vec3(.25, .75, .50) * halo * .20 * (1. - gemMask));\n' +
    // 빛을 받은 글자는 바탕과 더 벌어지게 해 또렷이 읽힌다 (대비 4.5 이상)
    'float y = dot(c, vec3(.3, .59, .11)), fan = min(1., ray * 2.4) * (1. - up); day *= 1. - .42 * fan * smoothstep(.72, .42, y); night += (1. - night) * .55 * fan * smoothstep(.28, .58, y);\n' +
    'vec3 e = mix(day, night, dark);\n' +
    // 결정 면은 빛이 드는 쪽이 반짝인다
    'e += (1. - e) * gemMask * power * .42 * pow(clamp(dot(v, in2) / 84. + .5, 0., 1.), 2.);\n' +
    'e += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5) * .98 / 255.; o = vec4(e, 1.) * t.a; }';
  function program(frag) {
    var g = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]].forEach(function (x) { var h = gl.createShader(x[0]); gl.shaderSource(h, x[1]); gl.compileShader(h); gl.attachShader(g, h); });
    gl.bindAttribLocation(g, 0, 'p'); gl.linkProgram(g);
    if (!gl.getProgramParameter(g, gl.LINK_STATUS)) return null;
    var u = {}, n = gl.getProgramParameter(g, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(g, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(g, name); }
    return { g: g, u: u };
  }
  var dim = program(SHADE), show = program(SHOW);
  if (!dim || !show) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function texture() {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  var page = texture(), shade = { t: texture(), f: gl.createFramebuffer() };
  gl.bindTexture(gl.TEXTURE_2D, page); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  var BOX = new Float32Array(32), RAD = new Float32Array(8);
  var cols = 0, rows = 0, wide = 0, tall = 0, gem = [0, 0], dpr = 1, ready = false, drawn = false;

  /* ---------- 자리 잡기 ---------- */
  function size() {
    dpr = window.devicePixelRatio || 1;
    var w = home.getBoundingClientRect().width;
    sheet.style.width = w + 'px';                 // 캔버스 안의 칸은 내용만큼 줄어드므로 너비를 정해 준다
    var h = sheet.getBoundingClientRect().height, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (!w || !h) return;
    // 캔버스 한 점이 화면 한 점과 꼭 맞아야 글자가 번지지 않는다 (Windows 의 125 · 150 % 배율)
    canvas.style.width = W / dpr + 'px'; canvas.style.height = H / dpr + 'px';
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; drawn = false; }
    cols = Math.ceil(w / 2); rows = Math.ceil(h / 2); wide = W / dpr; tall = H / dpr;
    gl.bindTexture(gl.TEXTURE_2D, shade.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shade.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shade.t, 0);
    ready = true; canvas.requestPaint();
  }

  /* ---------- 그리기 ---------- */
  // 결정과 단추의 자리 – 글꼴이 오면 판 크기는 그대로라도 단추 너비가 달라지므로 HTML 이 바뀔 때마다 잰다
  function locate() {
    var g = sheet.querySelector('.landing-icon').getBoundingClientRect(), o = sheet.getBoundingClientRect();
    BOX.fill(0);
    sheet.querySelectorAll('.btn, .landing-alt a').forEach(function (e, i) { var b = e.getBoundingClientRect(); if (i < 8) { BOX.set([b.left - o.left, b.top - o.top, b.right - o.left, b.bottom - o.top].map(function (v) { return Math.round(v * dpr) / dpr; }), i * 4); RAD[i] = Math.min(b.height / 2, parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0); } });
    gem = [(g.left + g.right) / 2 - o.left, (g.top + g.bottom) / 2 - o.top];
  }
  var night = matchMedia('(prefers-color-scheme: dark)');
  function put(u) { gl.uniform4fv(u.box, BOX); gl.uniform1fv(u.rad, RAD); gl.uniform2f(u.area, wide, tall); gl.uniform2f(u.gem, gem[0], gem[1]); gl.uniform1f(u.dark, night.matches ? 1 : 0); gl.uniform1i(u.page, 1); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  // 그늘은 결정의 자리와 글에만 달려 있으므로 HTML 이 바뀔 때만 다시 그린다
  function cast() { gl.bindFramebuffer(gl.FRAMEBUFFER, shade.f); gl.viewport(0, 0, cols, rows); gl.useProgram(dim.g); gl.uniform2f(dim.u.full, cols, rows); put(dim.u); }
  function paint() {
    if (!drawn) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(show.g);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shade.t); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, page);
    gl.uniform1i(show.u.shade, 0); gl.uniform2f(show.u.full, canvas.width, canvas.height);
    gl.uniform1f(show.u.aim, aim); gl.uniform1f(show.u.power, power); gl.uniform1f(show.u.dpr, dpr); gl.uniform1f(show.u.reach, Math.max(260, tall * .5)); put(show.u);
  }
  // HTML 이 바뀔 때마다(글꼴이 오거나, 단추 위에 올리거나, 테마가 바뀌거나) 브라우저가 부른다
  canvas.onpaint = function () {
    if (!ready) return;
    try {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, page);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheet, { sx: 0, sy: 0, swidth: canvas.width / dpr, sheight: canvas.height / dpr, width: canvas.width, height: canvas.height });
      if (!drawn) canvas.updateElementGeometry(sheet, { canvasTransform: new DOMMatrix() });      // 보이는 자리에서 그대로 눌리게
      gl.generateMipmap(gl.TEXTURE_2D); drawn = true; locate(); cast(); paint();
    } catch (e) { undo(); }
  };

  /* ---------- 빛의 방향: 움직일 때만 돌고, 자리를 잡으면 멈춘다 ---------- */
  var aim = -.25, power = 0, goal = 0, full = 0, held = false, seenNow = true, frame = 0, last = 0;       // aim: 아래가 0, 오른쪽이 + (라디안)
  function wake() { if (!frame && ready && seenNow) { last = performance.now(); frame = requestAnimationFrame(tick); } }
  function tick(now) {
    frame = 0;
    if (!ready) return;
    var dt = Math.min(.1, Math.max(0, now - last) / 1000), d = goal - aim; last = now;
    d = Math.atan2(Math.sin(d), Math.cos(d));      // 가까운 쪽으로 돈다
    aim += d * (1 - Math.exp(-dt / .28)); power += (full - power) * (1 - Math.exp(-dt / .45));
    if (Math.abs(d) < .0008 && Math.abs(full - power) < .002) { aim = goal; power = full; paint(); return; }
    paint(); frame = requestAnimationFrame(tick);
  }
  home.addEventListener('pointermove', function (e) {
    var o = canvas.getBoundingClientRect(), x = e.clientX - o.left - gem[0], y = e.clientY - o.top - gem[1];
    if (Math.hypot(x, y) < 50) return;             // 결정 바로 위에서는 방향이 마구 돌지 않게
    held = true; goal = Math.atan2(x, y); wake();
  }, { passive: true });
  // 쉬는 자리: 오른쪽 아래. 화면을 내리면 조금씩 더 기운다 (마우스가 없는 휴대폰에서도 빛이 움직인다)
  function rest() { held = false; goal = (wide < 600 ? .10 : .30) + Math.min(1, window.scrollY / (tall || 1)) * .9; wake(); }
  home.addEventListener('pointerleave', rest); home.addEventListener('pointercancel', rest);
  window.addEventListener('scroll', function () { if (!held && seenNow) rest(); }, { passive: true });

  /* ---------- 시작 · 되돌리기 ---------- */
  var watch = new ResizeObserver(size), less = matchMedia('(prefers-reduced-motion: reduce)'), zoom = null;
  // 화면 밖으로 내려가면 멈춘다
  var seen = new IntersectionObserver(function (l) { seenNow = l[l.length - 1].isIntersecting; if (seenNow) wake(); else { cancelAnimationFrame(frame); frame = 0; } });
  // 크기는 그대로인데 배율만 바뀔 때 (다른 모니터로 옮기기)
  function rescale() {
    if (zoom) zoom.removeEventListener('change', rescale);
    zoom = matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)'); zoom.addEventListener('change', rescale);
    if (ready) size();
  }
  function undo() {        // 그래픽 장치를 잃거나, 인쇄하거나, 움직임 줄이기를 켜면 원래 HTML 로
    if (!canvas.isConnected) return;
    ready = false; cancelAnimationFrame(frame); frame = 1; watch.disconnect(); seen.disconnect(); zoom.removeEventListener('change', rescale);
    sheet.removeAttribute('drawable'); sheet.style.width = ''; home.insertBefore(sheet, home.firstChild); canvas.remove();
  }
  canvas.addEventListener('webglcontextlost', undo);
  window.addEventListener('beforeprint', undo);
  less.addEventListener('change', function () { if (less.matches) undo(); });
  sheet.setAttribute('drawable', '');
  home.insertBefore(canvas, sheet); canvas.appendChild(sheet);
  rescale(); seen.observe(home); watch.observe(sheet); watch.observe(home);
  // 글꼴이 와서 자리가 정해지면 빛을 켠다
  document.fonts.ready.then(function () { full = 1; rest(); });
})();
