// 배포 사이트 테스트 – npm run build:site 결과를 띄워 체험 편집기·수식·기기별 받기 단추·링크를 확인한다
// 실행: node test/site.test.js
'use strict';
const { chromium, devices } = require('playwright');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist/site-test');
execFileSync(process.execPath, [path.join(root, 'tools/build-site.js'), 'dist/site-test'], { stdio: 'inherit' });
const version = require(path.join(root, 'package.json')).version;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const full = path.join(out, rel);
  if (!full.startsWith(out) || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});
const ok = (m) => console.log('  ✓ ' + m);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [];
  const open = async (opts) => {
    const ctx = await b.newContext(opts);
    // 바깥(글꼴·GitHub API) 요청은 막는다 – 없어도 사이트가 동작해야 한다
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base);
    await p.waitForTimeout(300);
    return { ctx, p };
  };

  const { ctx, p } = await open({ viewport: { width: 1280, height: 800 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36' });
  assert.ok(!(await p.content()).includes('{{VERSION}}'), '버전 자리표시가 모두 바뀜');
  assert.ok(await p.$('#demo-out .katex'), '체험 편집기: 수식이 그려짐');
  assert.ok(await p.$('#demo-out .callout'), '체험 편집기: 콜아웃');
  await p.fill('#demo-in', '==형광펜== 과 $\\frac{a}{b}$');
  await p.waitForTimeout(200);
  assert.ok(await p.$eval('#demo-out', (e) => !!e.querySelector('mark') && !!e.querySelector('.katex')), '입력하면 바로 바뀜');
  await p.click('[data-ex="table"]');
  assert.ok(await p.$('#demo-out table'), '예시 단추: 표');
  assert.strictEqual(await p.$$eval('.fm-out .katex', (l) => l.length), 4, '수식 예시 4개');
  assert.strictEqual(await p.$eval('#cta-main', (a) => a.getAttribute('href')), 'https://github.com/2718challenger/fluorite/releases/download/v' + version + '/Fluorite-Setup-' + version + '.exe', 'Windows: 설치 파일 받기');
  assert.ok(await p.$('.dl-table tr.is-mine[data-os="windows"]'), 'Windows 줄 강조');
  const links = await p.$$eval('.dl-table a', (l) => l.map((a) => a.getAttribute('href')));
  for (const f of ['Fluorite-Setup-' + version + '.exe', 'Fluorite-' + version + '-portable.exe', 'Fluorite-' + version + '.apk']) assert.ok(links.some((h) => h.endsWith('/v' + version + '/' + f)), '받기 링크: ' + f);
  assert.ok(fs.existsSync(path.join(out, 'app/index.html')) && fs.existsSync(path.join(out, 'app/sw.js')), '웹 앱이 app/ 에 함께');
  for (const src of await p.$$eval('img', (l) => l.map((i) => i.getAttribute('src')))) assert.ok(fs.existsSync(path.join(out, src)), '그림 있음: ' + src);
  await ctx.close();
  ok('체험 편집기(형광펜·수식·콜아웃·표), 수식 예시, Windows 받기 단추와 받기 링크, 그림 파일');

  const a = await open({ ...devices['Pixel 7'] });
  assert.ok((await a.p.$eval('#cta-main', (x) => x.getAttribute('href'))).endsWith('.apk'), 'Android: APK');
  await a.ctx.close();
  const i = await open({ ...devices['iPhone 13'] });
  assert.strictEqual(await i.p.$eval('#cta-main', (x) => x.getAttribute('href')), 'app/', 'iPhone: 웹 앱');
  assert.ok(await i.p.$eval('#cta-web', (x) => x.hidden), 'iPhone: 같은 곳으로 가는 둘째 단추는 숨김');
  assert.ok(await i.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'iPhone: 가로로 넘치지 않음');
  await i.ctx.close();
  const m = await open({ viewport: { width: 1280, height: 800 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' });
  assert.strictEqual(await m.p.$eval('#cta-main', (x) => x.getAttribute('href')), '#download', 'Mac: 다운로드 목록으로');
  await m.ctx.close();
  ok('기기별 받기 단추 (Android → APK, iPhone → 웹 앱, Mac → 목록), 휴대폰 화면에서 가로 넘침 없음');

  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close(); server.close();
  fs.rmSync(out, { recursive: true, force: true });
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); server.close(); process.exit(1); });
