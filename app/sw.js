/* Fluorite 웹 앱 서비스 워커 – tools/build-web.js 가 만듦 */
const CACHE = "fluorite-1.35.2-036983cec7";
const ASSETS = ["./","build/icon.svg","css/fluorite.css","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","js/app.js","js/cas.js","js/doc-style.js","js/docbuild.js","js/docx.js","js/graph.js","js/hwp.js","js/hwpx-import.js","js/icons.js","js/ink.js","js/lock.js","js/manual.js","js/omml.js","js/sync.js","js/syntax.js","js/tex.js","js/text.js","js/vendor/editor.bundle.js","js/vendor/hwpx-skeleton.js","js/vendor/katex/LICENSE","js/vendor/katex/fonts/KaTeX_AMS-Regular.woff2","js/vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2","js/vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2","js/vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2","js/vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2","js/vendor/katex/fonts/KaTeX_Main-Bold.woff2","js/vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2","js/vendor/katex/fonts/KaTeX_Main-Italic.woff2","js/vendor/katex/fonts/KaTeX_Main-Regular.woff2","js/vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2","js/vendor/katex/fonts/KaTeX_Math-Italic.woff2","js/vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2","js/vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2","js/vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2","js/vendor/katex/fonts/KaTeX_Script-Regular.woff2","js/vendor/katex/fonts/KaTeX_Size1-Regular.woff2","js/vendor/katex/fonts/KaTeX_Size2-Regular.woff2","js/vendor/katex/fonts/KaTeX_Size3-Regular.woff2","js/vendor/katex/fonts/KaTeX_Size4-Regular.woff2","js/vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2","js/vendor/katex/katex-css.js","js/vendor/katex/katex.min.css","js/vendor/katex/katex.min.js","js/vendor/katex/mhchem.min.js","js/vendor/markdown-it-footnote.LICENSE","js/vendor/markdown-it-footnote.min.js","js/vendor/markdown-it.LICENSE","js/vendor/markdown-it.min.js","js/vendor/mermaid.LICENSE","js/vendor/python-hwpx.LICENSE","js/web.js","js/welcome.js","manifest.webmanifest","index.html"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('fluorite-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const lazy = //js/vendor/(mermaid.min.js|pdfjs/)/.test(new URL(req.url).pathname);
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (lazy && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
