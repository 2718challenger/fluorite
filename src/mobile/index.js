// Android(Capacitor) 앱에서만 쓰는 기능을 화면 코드(js/app.js)에 연다.
// 데스크톱·브라우저에서는 아무것도 하지 않는다 (window.FluoriteMobile 이 없으면 기존 동작).
import { Capacitor, CapacitorHttp, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { App } from '@capacitor/app';

if (Capacitor.isNativePlatform()) {
  // 창 바탕색(상태 표시줄 뒤)을 앱 테마에 맞추는 자체 플러그인 (android/…/WindowBackgroundPlugin.java)
  const WindowBackground = registerPlugin('WindowBackground');
  const StorageAccess = registerPlugin('StorageAccess');       // 모든 파일 접근 권한 상태·설정 화면
  const AppUpdate = registerPlugin('AppUpdate');               // 새 APK 내려받기 · 설치 화면 열기
  // 내보낼 문서에 넣을 인터넷 그림 – 웹뷰의 fetch 는 다른 사이트의 파일을 읽지 못해 앱이 받는다
  const fetchPicture = async (url) => {
    const r = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 8000, readTimeout: 15000 });
    const head = Object.keys(r.headers || {}).find((k) => /^content-type$/i.test(k)), type = (head ? String(r.headers[head]) : '').split(';')[0].trim().toLowerCase();
    if (r.status !== 200 || !/^image\//.test(type) || typeof r.data !== 'string') return null;
    return { data: Uint8Array.from(atob(r.data.replace(/\s+/g, '')), (c) => c.charCodeAt(0)), type };
  };
  window.FluoriteMobile = { fetchPicture, WindowBackground, StorageAccess, AppUpdate, Capacitor, Filesystem, Directory, Encoding, App, SystemBars, SystemBarsStyle, platform: Capacitor.getPlatform() };
}
