/* 안내서 – 찾기, 지금 읽는 곳 표시, 코드 복사, 좁은 화면에서 차례 접기 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };

  /* ---------- 좁은 화면에서는 차례를 접어 둔다 ---------- */
  var toggle = $('.g-toggle');
  var narrow = window.matchMedia('(max-width: 960px)');
  function fitToggle() { if (toggle) toggle.open = !narrow.matches; }
  fitToggle();
  if (narrow.addEventListener) narrow.addEventListener('change', fitToggle);

  /* ---------- 찾기 ---------- */
  var q = $('#g-q'), box = $('#g-results'), data = null, loading = null, active = -1;
  function load() {
    if (data || loading) return loading;
    loading = fetch('search.json').then(function (r) { return r.json(); }).then(function (d) { data = d; return d; })
      .catch(function () { data = []; return data; });
    return loading;
  }
  function escHtml(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mark(text, words) {
    var out = escHtml(text);
    words.forEach(function (w) {
      var re = new RegExp('(' + escHtml(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function snippet(t, word) {
    var i = t.toLowerCase().indexOf(word.toLowerCase());
    if (i < 0) return t.slice(0, 90);
    var s = Math.max(0, i - 30);
    return (s ? '…' : '') + t.slice(s, s + 100) + (s + 100 < t.length ? '…' : '');
  }
  function search(term) {
    var words = term.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    var hits = [];
    data.forEach(function (e) {
      var head = (e.p + ' ' + e.h).toLowerCase(), body = e.t.toLowerCase(), score = 0;
      for (var k = 0; k < words.length; k++) {
        var w = words[k], inHead = head.indexOf(w) >= 0, inBody = body.indexOf(w) >= 0;
        if (!inHead && !inBody) return;
        score += inHead ? 10 : 1;
        if (e.h && e.h.toLowerCase().indexOf(w) >= 0) score += 5;
      }
      hits.push({ e: e, score: score });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits.slice(0, 8).map(function (h) { return h.e; }).map(function (e) { return { e: e, words: words }; });
  }
  function show() {
    var term = q.value.trim();
    if (!term) { box.hidden = true; box.innerHTML = ''; active = -1; return; }
    load().then(function () {
      if (q.value.trim() !== term) return;
      var hits = search(term);
      active = -1;
      box.hidden = false;
      if (!hits.length) { box.innerHTML = '<p class="g-empty">“' + escHtml(term) + '” 이(가) 들어간 곳이 없습니다. 다른 낱말로 찾아 보세요.</p>'; return; }
      box.innerHTML = hits.map(function (h) {
        var e = h.e;
        return '<a href="' + e.u + '"><strong>' + mark(e.h || e.p, h.words) + '</strong>' +
          (e.h ? '<small>' + escHtml(e.p) + '</small>' : '') +
          '<span>' + mark(snippet(e.t, h.words[0]), h.words) + '</span></a>';
      }).join('');
    });
  }
  function move(d) {
    var items = box.querySelectorAll('a');
    if (!items.length) return;
    active = (active + d + items.length) % items.length;
    items.forEach(function (a, i) { a.classList.toggle('is-active', i === active); });
    items[active].scrollIntoView({ block: 'nearest' });
  }
  if (q && box) {
    q.addEventListener('focus', load);
    q.addEventListener('input', show);
    q.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        var a = box.querySelectorAll('a')[active < 0 ? 0 : active];
        if (a) { e.preventDefault(); location.href = a.href; }
      } else if (e.key === 'Escape') { q.value = ''; show(); q.blur(); }
    });
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (e.key === '/' && !(t.closest && t.closest('input, textarea, [contenteditable]'))) { e.preventDefault(); q.focus(); }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.g-search')) box.hidden = true; });
  }

  /* ---------- 지금 읽는 곳을 오른쪽 차례에 표시 ---------- */
  var links = Array.prototype.slice.call(document.querySelectorAll('.g-toc a'));
  if (links.length && 'IntersectionObserver' in window) {
    var heads = links.map(function (a) { return document.getElementById(decodeURIComponent(a.hash.slice(1))); }).filter(Boolean);
    var current = null;
    var setCurrent = function (id) {
      if (id === current) return;
      current = id;
      links.forEach(function (a) { a.classList.toggle('is-current', decodeURIComponent(a.hash.slice(1)) === id); });
    };
    var io = new IntersectionObserver(function () {
      // 화면 위쪽 1/3 을 지난 마지막 제목이 지금 읽는 곳
      var line = window.innerHeight * 0.3, id = heads[0] && heads[0].id;
      heads.forEach(function (h) { if (h.getBoundingClientRect().top < line) id = h.id; });
      setCurrent(id);
    }, { rootMargin: '0px 0px -60% 0px', threshold: [0, 1] });
    heads.forEach(function (h) { io.observe(h); });
  }

  /* ---------- 코드 상자에 복사 단추 ---------- */
  document.querySelectorAll('.doc pre').forEach(function (pre) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'copy'; b.textContent = '복사';
    b.addEventListener('click', function () {
      var text = (pre.querySelector('code') || pre).innerText.replace(/\n$/, '');
      var done = function () { b.textContent = '복사함'; setTimeout(function () { b.textContent = '복사'; }, 1400); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { b.textContent = '복사 안 됨'; });
    });
    pre.appendChild(b);
  });

  /* Mermaid 다이어그램 – 있을 때만 웹 앱의 mermaid 를 읽어 그린다 */
  var mm = document.querySelectorAll('.doc .fl-mermaid');
  if (mm.length) {
    var src = (document.currentScript && document.currentScript.src) || location.href;
    var mmScript = document.createElement('script');
    mmScript.src = new URL('../app/js/vendor/mermaid.min.js', src).href;
    mmScript.onload = function () {
      var dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default', flowchart: { htmlLabels: false } });
      Array.prototype.forEach.call(mm, function (box, i) {
        var pre = box.querySelector('.fl-mermaid-src');
        if (!pre) return;
        window.mermaid.render('fl-guide-mm-' + i, pre.textContent).then(function (r) {
          box.innerHTML = r.svg; box.setAttribute('data-done', '1');
        }).catch(function () { box.setAttribute('data-done', 'error'); });
      });
    };
    document.head.appendChild(mmScript);
  }

  /* 결과 쪽 체크 상자는 눌러도 아무 일이 없으므로 막아 둔다 */
  document.querySelectorAll('.doc input[type=checkbox]').forEach(function (c) { c.disabled = true; });
})();
