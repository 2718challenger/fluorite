/* Fluorite 숨은 게임기 – [[playtetris]] · [[playsnake]] 를 누르면 편집 영역이 작은 게임기로 바뀐다.
   블록 쌓기(가로줄 지우기)와 뱀 게임. 형석 결정처럼 빛나는 보석 모양으로 그린다. 바깥 라이브러리 없음. */
(function () {
  'use strict';

  // 형석은 초록 · 보라 · 파랑 · 노랑 · 분홍 등 여러 색으로 난다 → 블록마다 한 빛깔
  var GEM = {
    I: ['#5ff2c0', '#1f9e78'], O: ['#ffe27a', '#c79a1c'], T: ['#b991ff', '#6b3fc9'], S: ['#7ff0a0', '#2f9e55'],
    Z: ['#ff8fb4', '#c23a6c'], J: ['#7fb8ff', '#2f63c9'], L: ['#ffb877', '#c76a1f']
  };
  var SHAPES = {
    I: [[0, 1], [1, 1], [2, 1], [3, 1]], O: [[1, 0], [2, 0], [1, 1], [2, 1]], T: [[1, 0], [0, 1], [1, 1], [2, 1]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]], Z: [[0, 0], [1, 0], [1, 1], [2, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], L: [[2, 0], [0, 1], [1, 1], [2, 1]]
  };
  var BEST_KEY = { blocks: 'fluorite.game.blocks', snake: 'fluorite.game.snake' };
  function best(kind) { try { return +localStorage.getItem(BEST_KEY[kind]) || 0; } catch (e) { return 0; } }
  function saveBest(kind, v) { try { if (v > best(kind)) localStorage.setItem(BEST_KEY[kind], String(v)); } catch (e) { /* 그대로 */ } }

  // 보석 칸 하나: 빛나는 테두리 + 위·왼쪽은 밝게, 아래·오른쪽은 어둡게 (결정의 깎인 면)
  function gem(ctx, x, y, s, light, dark, alpha) {
    var p = Math.max(1, s * 0.08), q = s * 0.26;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.shadowColor = light; ctx.shadowBlur = s * 0.35;
    ctx.fillStyle = dark; ctx.fillRect(x + p, y + p, s - 2 * p, s - 2 * p);
    ctx.shadowBlur = 0;
    var g = ctx.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, light); g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x + p, y + p); ctx.lineTo(x + s - p, y + p); ctx.lineTo(x + s - q, y + q); ctx.lineTo(x + q, y + q); ctx.lineTo(x + q, y + s - q); ctx.lineTo(x + p, y + s - p); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x + q, y + q, s - 2 * q, s - 2 * q);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(x + q * 0.7, y + q * 0.7, Math.max(1, s * 0.1), Math.max(1, s * 0.1));
    ctx.restore();
  }
  // 정팔면체 형석 결정 (뱀의 먹이)
  function crystal(ctx, cx, cy, r, t) {
    var k = 1 + Math.sin(t / 220) * 0.08;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(k, k);
    ctx.shadowColor = '#c59bff'; ctx.shadowBlur = r * 1.4;
    ctx.fillStyle = '#8f5cf0'; ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.72, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.72, 0); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d7c2ff'; ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.72, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b48cff'; ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(-r * 0.72, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function fitCanvas(cv, w, h) {
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }
  function grid(ctx, cols, rows, s) {
    ctx.fillStyle = '#060b09'; ctx.fillRect(0, 0, cols * s, rows * s);
    ctx.strokeStyle = 'rgba(127,224,176,.06)'; ctx.lineWidth = 1;
    for (var i = 1; i < cols; i++) { ctx.beginPath(); ctx.moveTo(i * s + 0.5, 0); ctx.lineTo(i * s + 0.5, rows * s); ctx.stroke(); }
    for (var j = 1; j < rows; j++) { ctx.beginPath(); ctx.moveTo(0, j * s + 0.5); ctx.lineTo(cols * s, j * s + 0.5); ctx.stroke(); }
  }

  /* ---------------- 결정 쌓기 (떨어지는 블록으로 가로줄 채우기) ---------------- */
  function blocks(ui) {
    var W = 10, H = 20, board, cur, next, bag = [], score, lines, level, over, paused, dropT, acc, last, raf, flash = [];
    var s = ui.cell(W, H);
    var ctx = fitCanvas(ui.canvas, W * s, H * s);
    var nctx = fitCanvas(ui.side, s * 4.2, s * 3.2);
    function take() { if (!bag.length) bag = 'IOTSZJL'.split('').sort(function () { return Math.random() - 0.5; }); return bag.pop(); }
    function piece(k) { return { k: k, cells: SHAPES[k].map(function (c) { return c.slice(); }), x: 3, y: k === 'I' ? -1 : 0 }; }
    function fits(cells, x, y) {
      return cells.every(function (c) { var px = x + c[0], py = y + c[1]; return px >= 0 && px < W && py < H && (py < 0 || !board[py][px]); });
    }
    function rotate(dir) {
      if (cur.k === 'O') return;
      var n = cur.k === 'I' ? 4 : 3;
      var r = cur.cells.map(function (c) { return dir > 0 ? [n - 1 - c[1], c[0]] : [c[1], n - 1 - c[0]]; });
      var kicks = [0, -1, 1, -2, 2];
      for (var i = 0; i < kicks.length; i++) if (fits(r, cur.x + kicks[i], cur.y)) { cur.cells = r; cur.x += kicks[i]; return; }
    }
    function lock() {
      cur.cells.forEach(function (c) { var py = cur.y + c[1]; if (py >= 0) board[py][cur.x + c[0]] = cur.k; });
      var full = [];
      for (var y = 0; y < H; y++) if (board[y].every(Boolean)) full.push(y);
      if (full.length) {
        flash = full.map(function (y) { return { y: y, t: 180 }; });
        full.forEach(function (y) { board.splice(y, 1); board.unshift(new Array(W).fill(null)); });
        lines += full.length;
        score += [0, 100, 300, 500, 800][full.length] * level;
        level = 1 + Math.floor(lines / 10);
      }
      cur = piece(next); next = take();
      if (!fits(cur.cells, cur.x, cur.y)) end();
      update();
    }
    function ghostY() { var y = cur.y; while (fits(cur.cells, cur.x, y + 1)) y++; return y; }
    function end() { over = true; saveBest('blocks', score); ui.message('끝! ' + score.toLocaleString('ko-KR') + '점 · 다시 하려면 Enter'); }
    function update() {
      ui.stats([['점수', score.toLocaleString('ko-KR')], ['줄', lines], ['단계', level], ['최고', Math.max(best('blocks'), score).toLocaleString('ko-KR')]]);
    }
    function draw(now) {
      grid(ctx, W, H, s);
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (board[y][x]) gem(ctx, x * s, y * s, s, GEM[board[y][x]][0], GEM[board[y][x]][1]);
      if (!over) {
        var gy = ghostY();
        cur.cells.forEach(function (c) { if (gy + c[1] >= 0) gem(ctx, (cur.x + c[0]) * s, (gy + c[1]) * s, s, GEM[cur.k][0], GEM[cur.k][1], 0.18); });
        cur.cells.forEach(function (c) { if (cur.y + c[1] >= 0) gem(ctx, (cur.x + c[0]) * s, (cur.y + c[1]) * s, s, GEM[cur.k][0], GEM[cur.k][1]); });
      }
      flash = flash.filter(function (f) { f.t -= 16; ctx.fillStyle = 'rgba(200,255,230,' + Math.max(0, f.t / 180) * 0.7 + ')'; ctx.fillRect(0, f.y * s, W * s, s); return f.t > 0; });
      // 다음 블록
      nctx.clearRect(0, 0, s * 4.2, s * 3.2);
      var cs = SHAPES[next];
      var xs = cs.map(function (c) { return c[0]; }), ys = cs.map(function (c) { return c[1]; });
      var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
      var ox = (4.2 - (Math.max.apply(null, xs) - x0 + 1)) * s / 2, oy = (3.2 - (Math.max.apply(null, ys) - y0 + 1)) * s / 2;
      cs.forEach(function (c) { gem(nctx, ox + (c[0] - x0) * s, oy + (c[1] - y0) * s, s, GEM[next][0], GEM[next][1]); });
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      var dt = Math.min(100, now - (last || now)); last = now;
      if (!paused && !over) {
        acc += dt;
        dropT = Math.max(70, 800 * Math.pow(0.84, level - 1));
        while (acc >= dropT) { acc -= dropT; if (fits(cur.cells, cur.x, cur.y + 1)) cur.y++; else { lock(); break; } }
      }
      draw(now);
    }
    function reset() {
      board = []; for (var y = 0; y < H; y++) board.push(new Array(W).fill(null));
      bag = []; next = take(); cur = piece(take()); score = 0; lines = 0; level = 1; over = false; paused = false; acc = 0; flash = [];
      ui.message(''); update();
    }
    var api = {
      key: function (k) {
        if (over) { if (k === 'Enter' || k === ' ') reset(); return true; }
        if (k === 'p' || k === 'P') { paused = !paused; ui.message(paused ? '잠깐 멈춤 · P 로 이어 하기' : ''); return true; }
        if (paused) return false;
        if (k === 'ArrowLeft') { if (fits(cur.cells, cur.x - 1, cur.y)) cur.x--; }
        else if (k === 'ArrowRight') { if (fits(cur.cells, cur.x + 1, cur.y)) cur.x++; }
        else if (k === 'ArrowDown') { if (fits(cur.cells, cur.x, cur.y + 1)) { cur.y++; score += 1; update(); } else lock(); acc = 0; }
        else if (k === 'ArrowUp' || k === 'x' || k === 'X') rotate(1);
        else if (k === 'z' || k === 'Z') rotate(-1);
        else if (k === ' ') { var g = ghostY(); score += 2 * (g - cur.y); cur.y = g; lock(); acc = 0; }
        else return false;
        return true;
      },
      pause: function () { if (!over) { paused = true; ui.message('잠깐 멈춤 · P 로 이어 하기'); } },
      stop: function () { cancelAnimationFrame(raf); saveBest('blocks', score); },
      state: function () { return { score: score, lines: lines, level: level, over: over, paused: paused, piece: cur && cur.k, x: cur && cur.x, y: cur && cur.y, filled: board.reduce(function (n, r) { return n + r.filter(Boolean).length; }, 0) }; }
    };
    reset();
    raf = requestAnimationFrame(loop);
    return api;
  }

  /* ---------------- 빛의 뱀 ---------------- */
  function snake(ui) {
    var W = 20, H = 16, body, dir, queue, food, score, over, paused, acc, last, raf, step;
    var s = ui.cell(W, H);
    var ctx = fitCanvas(ui.canvas, W * s, H * s);
    ui.side.style.display = 'none';
    function place() {
      do { food = [Math.floor(Math.random() * W), Math.floor(Math.random() * H)]; } while (body.some(function (b) { return b[0] === food[0] && b[1] === food[1]; }));
    }
    function update() { ui.stats([['점수', score], ['길이', body.length], ['최고', Math.max(best('snake'), score)]]); }
    function end() { over = true; saveBest('snake', score); ui.message('끝! ' + score + '점 · 다시 하려면 Enter'); }
    function tick() {
      if (queue.length) dir = queue.shift();
      var h = body[0], n = [h[0] + dir[0], h[1] + dir[1]];
      if (n[0] < 0 || n[0] >= W || n[1] < 0 || n[1] >= H || body.some(function (b, i) { return i < body.length - 1 && b[0] === n[0] && b[1] === n[1]; })) { end(); return; }
      body.unshift(n);
      if (n[0] === food[0] && n[1] === food[1]) { score += 10; place(); step = Math.max(60, step - 3); update(); }
      else body.pop();
    }
    function draw(now) {
      grid(ctx, W, H, s);
      crystal(ctx, food[0] * s + s / 2, food[1] * s + s / 2, s * 0.42, now);
      for (var i = body.length - 1; i >= 0; i--) {
        var t = i / Math.max(1, body.length - 1);
        var light = i === 0 ? '#b8ffe0' : 'hsl(' + (152 + t * 40) + ', 75%, ' + (68 - t * 18) + '%)';
        var dark = 'hsl(' + (152 + t * 40) + ', 70%, ' + (32 - t * 10) + '%)';
        gem(ctx, body[i][0] * s, body[i][1] * s, s, light, dark);
      }
      // 눈
      var h = body[0], cx = h[0] * s + s / 2, cy = h[1] * s + s / 2;
      ctx.fillStyle = '#062417';
      var px = -dir[1], py = dir[0];                       // 나아가는 방향에 수직
      [-1, 1].forEach(function (sg) {
        ctx.beginPath(); ctx.arc(cx + dir[0] * s * 0.16 + px * sg * s * 0.18, cy + dir[1] * s * 0.16 + py * sg * s * 0.18, Math.max(1.5, s * 0.08), 0, Math.PI * 2); ctx.fill();
      });
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      var dt = Math.min(100, now - (last || now)); last = now;
      if (!paused && !over) { acc += dt; while (acc >= step && !over) { acc -= step; tick(); } }
      draw(now);
    }
    function reset() {
      body = [[6, 8], [5, 8], [4, 8]]; dir = [1, 0]; queue = []; score = 0; over = false; paused = false; acc = 0; step = 140;
      place(); ui.message(''); update();
    }
    var DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
    var api = {
      key: function (k) {
        if (over) { if (k === 'Enter' || k === ' ') reset(); return true; }
        if (k === 'p' || k === 'P' || k === ' ') { paused = !paused; ui.message(paused ? '잠깐 멈춤 · P 로 이어 하기' : ''); return true; }
        var d = DIRS[k];
        if (!d || paused) return !!d;
        var lastDir = queue.length ? queue[queue.length - 1] : dir;
        if (d[0] === -lastDir[0] && d[1] === -lastDir[1]) return true;     // 바로 뒤로는 못 돈다
        if (queue.length < 3) queue.push(d);
        return true;
      },
      pause: function () { if (!over) { paused = true; ui.message('잠깐 멈춤 · P 로 이어 하기'); } },
      stop: function () { cancelAnimationFrame(raf); saveBest('snake', score); },
      state: function () { return { score: score, length: body.length, over: over, paused: paused, head: body[0].slice(), food: food.slice(), dir: dir.slice() }; }
    };
    reset();
    raf = requestAnimationFrame(loop);
    return api;
  }

  /* ---------------- 게임기 껍데기 ---------------- */
  var INFO = {
    blocks: { title: '결정 쌓기', sub: '떨어지는 형석 결정으로 가로줄을 채우세요', keys: '← → 움직이기 · ↑ 돌리기 · ↓ 내리기 · Space 바로 놓기 · P 멈춤 · Esc 나가기',
      pad: [['ArrowLeft', '◀'], ['ArrowUp', '⟳'], ['ArrowRight', '▶'], ['ArrowDown', '▼'], [' ', '⤓']] },
    snake: { title: '빛의 뱀', sub: '보라색 형석을 먹을수록 길어집니다', keys: '← ↑ → ↓ (WASD) 방향 · P 멈춤 · Esc 나가기',
      pad: [['ArrowUp', '▲'], ['ArrowLeft', '◀'], ['ArrowDown', '▼'], ['ArrowRight', '▶']] }
  };
  function open(host, kind, onClose) {
    var info = INFO[kind];
    var wrap = document.createElement('div');
    wrap.className = 'fl-arcade';
    wrap.setAttribute('tabindex', '-1');
    wrap.innerHTML =
      '<div class="fl-arcade-device is-' + kind + '">' +
      '<div class="fl-arcade-top"><span class="fl-arcade-led"></span><span class="fl-arcade-brand">FLUORITE<b>·</b>ARCADE</span><button class="fl-arcade-close" title="나가기 (Esc)" aria-label="나가기">×</button></div>' +
      '<div class="fl-arcade-title"><span>' + info.title + '</span><small>' + info.sub + '</small></div>' +
      '<div class="fl-arcade-body"><div class="fl-arcade-screen"><canvas class="fl-arcade-canvas"></canvas><div class="fl-arcade-msg"></div></div>' +
      '<div class="fl-arcade-side"><div class="fl-arcade-next"><span>다음</span><canvas class="fl-arcade-preview"></canvas></div><div class="fl-arcade-stats"></div></div></div>' +
      '<div class="fl-arcade-pad">' + info.pad.map(function (p) { return '<button data-key="' + p[0] + '" aria-label="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div class="fl-arcade-keys">' + info.keys + '</div></div>';
    host.appendChild(wrap);
    var screen = wrap.querySelector('.fl-arcade-screen');
    var ui = {
      canvas: wrap.querySelector('.fl-arcade-canvas'),
      side: wrap.querySelector('.fl-arcade-preview'),
      cell: function (cols, rows) {
        var r = host.getBoundingClientRect();
        var phone = window.innerWidth <= 640;
        var availH = r.height - (phone ? 390 : 210), availW = r.width - (phone ? 48 : 260);
        return Math.max(12, Math.min(34, Math.floor(Math.min(availH / rows, availW / cols))));
      },
      stats: function (rows) { wrap.querySelector('.fl-arcade-stats').innerHTML = rows.map(function (r) { return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join(''); },
      message: function (t) { var m = wrap.querySelector('.fl-arcade-msg'); m.textContent = t; m.hidden = !t; }
    };
    if (kind === 'snake') wrap.querySelector('.fl-arcade-next').style.display = 'none';
    var game = kind === 'snake' ? snake(ui) : blocks(ui);
    void screen;
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      game.stop();
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVis);
      wrap.remove();
      if (onClose) onClose();
    }
    function onKey(e) {
      if (!document.contains(wrap) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !wrap.contains(document.activeElement)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (game.key(e.key)) { e.preventDefault(); e.stopPropagation(); }
    }
    function onVis() { if (document.hidden) game.pause(); }
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onVis);
    wrap.querySelector('.fl-arcade-close').addEventListener('click', close);
    wrap.querySelectorAll('.fl-arcade-pad button').forEach(function (b) {
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); game.key(b.dataset.key); });
    });
    wrap.focus({ preventScroll: true });
    return { close: close, key: function (k) { return game.key(k); }, state: function () { return game.state(); }, el: wrap };
  }

  window.FluoriteGames = { open: open, kinds: { playtetris: 'blocks', playsnake: 'snake' } };
})();
