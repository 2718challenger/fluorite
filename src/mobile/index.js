// Android(Capacitor) 앱에서만 쓰는 기능을 화면 코드(js/app.js)에 연다.
// 데스크톱·브라우저에서는 아무것도 하지 않는다 (window.FluoriteMobile 이 없으면 기존 동작).
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { App } from '@capacitor/app';

if (Capacitor.isNativePlatform()) {
  window.FluoriteMobile = { Capacitor, Filesystem, Directory, Encoding, App, SystemBars, SystemBarsStyle, platform: Capacitor.getPlatform() };
}
