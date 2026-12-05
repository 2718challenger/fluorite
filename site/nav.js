/* 좁은 화면의 메뉴 단추 – 첫 화면과 안내서가 함께 쓴다 */
(function () {
  'use strict';
  var btn = document.querySelector('.menu-btn'), nav = document.getElementById('top-nav');
  if (!btn || !nav) return;
  function set(open) {
    btn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
  }
  btn.addEventListener('click', function () { set(btn.getAttribute('aria-expanded') !== 'true'); });
  // 메뉴 안 링크를 누르거나 Esc, 바깥을 누르면 닫는다
  nav.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { set(false); btn.focus(); } });
  document.addEventListener('click', function (e) { if (!e.target.closest('.top')) set(false); });
})();
