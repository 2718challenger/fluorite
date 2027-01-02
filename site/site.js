/* Fluorite 배포 사이트 – 직접 써 보기, 내 기기에 맞는 받기 단추, 릴리스 파일 크기 */
(function () {
  'use strict';
  var VERSION = '{{VERSION}}';
  var REPO = 'https://github.com/2718challenger/fluorite';
  var $ = function (s) { return document.querySelector(s); };

  /* ---------- 직접 써 보기 ---------- */
  var EXAMPLES = {
    start: '# 단진동 정리\n\n용수철의 복원력은 ==변위에 비례==합니다.\n\n$$\\omega = \\sqrt{\\frac{k}{m}}, \\qquad T = \\frac{2\\pi}{\\omega}$$\n\n> [!tip] 기억할 것\n> 주기는 **진폭과 상관없습니다.**\n\n- [x] 운동 방정식 세우기\n- [ ] 에너지 보존 확인하기\n',
    hl: '## 형광펜\n\n중요한 곳은 ==이렇게== 칠합니다.\n색도 고를 수 있어요: =={blue}파랑==, =={pink}분홍==, =={purple}보라==\n\n**굵게**, *기울임*, ~~취소선~~ 도 됩니다.\n',
    math: '## 수식\n\n글 사이에는 $E = mc^2$ 처럼 달러 하나,\n크게 쓰려면 달러 둘:\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n',
    todo: '## 오늘 할 일\n\n- [x] 수학 과제 2번까지\n- [ ] 물리 실험 보고서 그래프\n- [ ] [[단어장]] 복습\n\n> [!warning] 마감\n> 금요일 오후 6시까지 제출\n',
    calc: '## 수식 계산\n\n= 로 끝나게 쓰면 답이 초록 글자로 붙습니다.\n\n- $2^{10}=$\n- $\\frac{1}{2}+\\frac{1}{3}=$\n- $\\sin 30^\\circ =$\n- $\\binom{5}{2}=$\n- $a = 3$ 이라 정하면 $a^2 + 1 =$\n- 미분 $\\frac{d}{dx}(x^3 + 2x) =$\n- 적분 $\\int_0^1 x^2 \\,dx =$\n- 인수분해 $\\text{인수분해}(x^2 - 1) =$\n- 방정식 $x^2 - 5x + 6 = 0 \\Rightarrow x =$\n\n> [!중요] 한글 콜아웃\n> 정하지 않은 문자가 있으면 계산하지 않습니다: $y+1=$\n',
    table: '## 표\n\n| 원소 | 기호 | 원자 번호 |\n| --- | :-: | --: |\n| 칼슘 | Ca | 20 |\n| 플루오린 | F | 9 |\n\n형석의 화학식은 $\\mathrm{CaF_2}$ 입니다.\n'
  };
  var input = $('#demo-in'), output = $('#demo-out');
  var md = null;
  try {
    if (window.FluoriteSyntax && window.markdownit) md = FluoriteSyntax.createParser({ tables: true });
  } catch (e) { md = null; }
  function render() {
    if (!md) { output.textContent = input.value; return; }
    try { output.innerHTML = md.render(input.value); }
    catch (e) { output.textContent = input.value; }
    // 결과 쪽 체크 상자는 눌러도 원문이 바뀌지 않으므로 막아 둔다
    output.querySelectorAll('input[type=checkbox]').forEach(function (c) { c.disabled = true; });
  }
  if (input && output) {
    input.value = EXAMPLES.start;
    render();
    var timer = 0;
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(render, 60); });
    document.querySelectorAll('.demo-chips button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.ex === 'start'));
      b.addEventListener('click', function () {
        document.querySelectorAll('.demo-chips button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        input.value = EXAMPLES[b.dataset.ex] || '';
        render();
      });
    });
  }

  /* ---------- 수식 예시 ---------- */
  document.querySelectorAll('.fm-out[data-tex], .ex-eq[data-tex]').forEach(function (el) {
    if (!window.katex) { el.textContent = el.dataset.tex; return; }
    // data-calc: 앱처럼 = 로 끝난 수식에 값을 붙여 보인다
    if (el.hasAttribute('data-calc') && window.FluoriteSyntax && FluoriteSyntax.renderTex) { el.innerHTML = FluoriteSyntax.renderTex(el.dataset.tex, false); return; }
    try { katex.render(el.dataset.tex, el, { throwOnError: false, displayMode: false }); } catch (e) { el.textContent = el.dataset.tex; }
  });

  /* ---------- 첫 화면의 결정 렌즈 – 결정 안에서만 완성된 노트가 보인다. 켤 때 한 번 미끄러져 들어오고, 그 뒤로는 포인터 · 손가락을 따라간다 ---------- */
  (function () {
    var sheet = $('#sheet'), tex = $('#lens-tex');
    if (!sheet) return;
    if (window.katex) katex.render('T = 2\\pi\\sqrt{\\frac{m}{k}}', tex, { throwOnError: false, displayMode: true });
    else tex.textContent = 'T = 2π√(m/k)';
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var mid = function () { var r = sheet.getBoundingClientRect(), q = tex.getBoundingClientRect(); return r.width ? [(q.left + q.width / 2 - r.left) / r.width, .5] : [.36, .5]; };      // 쉬는 자리: 수식 한가운데
    var REST = mid(), x = REST[0], y = REST[1], tx = x, ty = y, ease = .16, frame = 0;      // 자리는 너비 · 높이의 비율
    function put() { sheet.style.setProperty('--x', (x * 100).toFixed(2) + '%'); sheet.style.setProperty('--px', (x * sheet.clientWidth).toFixed(1) + 'px'); sheet.style.setProperty('--y', (y * 100).toFixed(2) + '%'); sheet.style.setProperty('--py', (y * sheet.clientHeight).toFixed(1) + 'px'); }
    function step() {
      x += (tx - x) * ease; y += (ty - y) * ease;
      if (Math.abs(tx - x) + Math.abs(ty - y) < .0008) { x = tx; y = ty; frame = 0; put(); return; }
      put(); frame = requestAnimationFrame(step);
    }
    function go(a, b, e) { tx = Math.min(1, Math.max(0, a)); ty = Math.min(1, Math.max(0, b)); ease = still ? 1 : e; if (!frame) frame = requestAnimationFrame(step); }
    function follow(e) { var r = sheet.getBoundingClientRect(); go((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, .2); }
    sheet.addEventListener('pointermove', follow);
    sheet.addEventListener('pointerdown', follow);
    sheet.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') go(REST[0], REST[1], .07); });
    // 글꼴이 늦게 오거나 창 크기가 바뀌면 쉬는 자리를 다시 맞춘다
    var settle = function () { var was = REST; REST = mid(); if (tx === was[0] && ty === was[1]) go(REST[0], REST[1], frame ? ease : 1); put(); };
    window.addEventListener('resize', settle);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle);
    if (!still) { x = .9; y = .08; go(REST[0], REST[1], .045); }
    put();
  })();

  /* ---------- 내 기기에 맞는 받기 단추 ---------- */
  var ua = navigator.userAgent || '';
  var touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;   // iPadOS 는 Mac 으로 보인다
  var os = /Android/i.test(ua) ? 'android'
    : (/iPhone|iPad|iPod/.test(ua) || touchMac) ? 'ios'
    : /Windows/.test(ua) ? 'windows'
    : 'web';
  var file = {
    windows: { href: REPO + '/releases/download/v' + VERSION + '/Fluorite-Setup-' + VERSION + '.exe', label: 'Windows 용 받기', note: '버전 ' + VERSION + ', Windows 10 이상 64비트. 무료입니다.' },
    android: { href: REPO + '/releases/download/v' + VERSION + '/Fluorite-' + VERSION + '.apk', label: 'Android 용 받기', note: '버전 ' + VERSION + ', Android 7.0 이상. 무료입니다.' },
    ios: { href: 'app/', label: '웹 앱 열기', note: 'Safari 에서 연 뒤 공유 단추 → “홈 화면에 추가”를 누르면 앱처럼 씁니다.' },
    web: null
  }[os];
  var main = $('#cta-main'), note = $('#cta-note');
  if (file && main) {
    main.href = file.href;
    main.textContent = file.label;
    if (note) note.textContent = file.note + ' 다른 기기용은 ';
    if (note) { var a = document.createElement('a'); a.href = '#download'; a.textContent = '다운로드 목록'; note.appendChild(a); note.appendChild(document.createTextNode('에 있습니다.')); }
  }
  if (os === 'ios' && $('#cta-web')) $('#cta-web').hidden = true;   // 받기 단추가 이미 웹 앱을 연다
  var mine = document.querySelector('.dl-table tr[data-os="' + os + '"]');
  if (mine) mine.classList.add('is-mine');

  /* ---------- 릴리스 날짜와 파일 크기 (GitHub 에서 읽기, 실패하면 그대로) ---------- */
  if (window.fetch) {
    fetch('https://api.github.com/repos/2718challenger/fluorite/releases/tags/v' + VERSION, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rel) {
        if (!rel) return;
        var d = rel.published_at && new Date(rel.published_at);
        if (d && !isNaN(d)) $('#dl-date').textContent = ', ' + d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
        (rel.assets || []).forEach(function (asset) {
          var cell = document.querySelector('[data-size="' + asset.name + '"]');
          if (cell) cell.textContent = (asset.size / 1048576).toFixed(asset.size > 10485760 ? 0 : 1) + ' MB';
        });
      })
      .catch(function () { /* 오프라인이거나 요청 한도 – 크기 없이 둔다 */ });
  }
})();
