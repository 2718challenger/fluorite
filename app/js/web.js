/* Fluorite 웹 앱 (아이폰·아이패드 등) – npm run build:web 이 만든 dist/web 에서만 불러온다
 *  - 노트는 이 브라우저의 IndexedDB 에 저장 (js/app.js 의 WebVault)
 *  - 서비스 워커로 앱 파일을 저장해 두어 인터넷이 없어도 열린다 */
(function () {
  'use strict';
  window.FL_WEB = true;

  // 오프라인 실행 – http(s) 로 열었을 때만 (file:// 은 서비스 워커를 쓸 수 없다)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      var had = !!navigator.serviceWorker.controller;     // 처음 설치는 업데이트가 아니다
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!had) { had = true; return; }
        window.dispatchEvent(new Event('fl-sw-updated'));   // js/app.js 가 저장하고 다시 불러온다
      });
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // 홈 화면 앱은 페이지를 거의 새로 열지 않아 새 버전 확인이 늦다 → 앱으로 돌아올 때와 한 시간마다 확인
        var check = function () { reg.update().catch(function () { /* 오프라인 */ }); };
        document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
        setInterval(check, 3600 * 1000);
      }).catch(function (e) { console.warn('서비스 워커 등록 실패', e); });
    });
  }

  // 아이폰: 키보드가 올라오면 보이는 영역만큼만 앱 높이를 줄여 편집 도구가 키보드 위에 오게 한다
  var vv = window.visualViewport;
  if (vv && 'ontouchend' in document) {
    var fit = function () {
      document.documentElement.style.height = Math.round(vv.height) + 'px';
      if (window.scrollY) window.scrollTo(0, 0);
    };
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    fit();
  }
})();
