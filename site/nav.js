/* 옆 메뉴 – 첫 화면·안내서·없는 주소가 함께 쓴다
   메뉴 단추를 누르면 오른쪽에서 메뉴가 나오고, 링크·닫기 단추·Esc·바깥을 누르면 닫힌다 */
(function () {
  'use strict';
  var btn = document.querySelector('.menu-btn'), menu = document.getElementById('site-menu');
  if (!btn || !menu) return;
  var scrim = document.querySelector('.drawer-scrim'), close = menu.querySelector('.drawer-close');
  // 닫혀 있을 때는 Tab 으로 메뉴 안에 들어가지 않게 한다
  menu.inert = true;
  menu.setAttribute('aria-hidden', 'true');

  function isOpen() { return btn.getAttribute('aria-expanded') === 'true'; }
  function set(open, focusBack) {
    btn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
    menu.inert = !open;
    menu.setAttribute('aria-hidden', String(!open));
    if (open) {
      // 지금 보고 있는 안내서 장이 있으면 그 자리가 보이게
      var here = menu.querySelector('[aria-current="page"]');
      if (here) here.scrollIntoView({ block: 'center' });
      (close || menu).focus();
    } else if (focusBack) btn.focus();
  }
  btn.addEventListener('click', function () { set(!isOpen(), false); });
  if (close) close.addEventListener('click', function () { set(false, true); });
  if (scrim) scrim.addEventListener('click', function () { set(false, true); });
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) set(false, false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen()) { set(false, true); return; }
    // 열려 있는 동안 Tab 이 메뉴 밖으로 나가지 않게
    if (e.key === 'Tab' && isOpen()) {
      var f = menu.querySelectorAll('a, button');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
})();
