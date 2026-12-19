// Android(Capacitor) 앱에서만 쓰는 기능을 화면 코드(js/app.js)에 연다.
// 데스크톱·브라우저에서는 아무것도 하지 않는다 (window.FluoriteMobile 이 없으면 기존 동작).
import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { App } from '@capacitor/app';

if (Capacitor.isNativePlatform()) {
  // 창 바탕색(상태 표시줄 뒤)을 앱 테마에 맞추는 자체 플러그인 (android/…/WindowBackgroundPlugin.java)
  const WindowBackground = registerPlugin('WindowBackground');
  const StorageAccess = registerPlugin('StorageAccess');       // 모든 파일 접근 권한 상태·설정 화면
  const AppUpdate = registerPlugin('AppUpdate');               // 새 APK 내려받기 · 설치 화면 열기
  window.FluoriteMobile = { WindowBackground, StorageAccess, AppUpdate, Capacitor, Filesystem, Directory, Encoding, App, SystemBars, SystemBarsStyle, platform: Capacitor.getPlatform() };
}
