// 배포 사이트 테스트 – npm run build:site 결과를 띄워 체험 편집기·수식·기기별 받기 단추·링크·안내서를 확인한다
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
const TYPES = { '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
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
  assert.strictEqual(await p.$$eval('.fm-out .katex', (l) => l.length), 6, '수식 예시 6개');
  assert.ok((await p.$eval('.fm-out[data-calc] .katex-html', (e) => e.textContent.replace(/\u200b/g, ''))).endsWith('0.8333333333'), '수식 계산 예시에 값');
  await p.click('[data-ex="calc"]');
  assert.ok((await p.$eval('#demo-out', (e) => e.textContent)).includes('=1024'), '체험 편집기: 계산 예시');
  assert.ok(await p.$('#demo-out .callout[data-callout="tip"]'), '체험 편집기: 한글 콜아웃');
  assert.strictEqual(await p.$eval('#cta-main', (a) => a.getAttribute('href')), 'https://github.com/2718challenger/fluorite/releases/download/v' + version + '/Fluorite-Setup-' + version + '.exe', 'Windows: 설치 파일 받기');
  assert.ok(await p.$('.dl-table tr.is-mine[data-os="windows"]'), 'Windows 줄 강조');
  const links = await p.$$eval('.dl-table a', (l) => l.map((a) => a.getAttribute('href')));
  for (const f of ['Fluorite-Setup-' + version + '.exe', 'Fluorite-' + version + '-portable.exe', 'Fluorite-' + version + '.apk']) assert.ok(links.some((h) => h.endsWith('/v' + version + '/' + f)), '받기 링크: ' + f);
  // HTML-in-Canvas: 첫 화면이 캔버스에 그려지고, 빛이 포인터 쪽으로 기울었다가 제자리로 돌아와 멈추며, 단추는 물들지 않고 그대로 눌린다
  if (await p.evaluate(() => 'content' in HTMLCanvasElement.prototype)) {
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await p.mouse.move(1, 1);
    const shot = () => p.screenshot({ clip: { x: 200, y: 62, width: 880, height: 620 } });
    const inside = await p.$eval('#cta-main', (a) => { const r = a.getBoundingClientRect(); return { x: Math.ceil(r.left) + 5, y: Math.ceil(r.top) + 5, width: Math.floor(r.width) - 11, height: Math.floor(r.height) - 11 }; });
    const button = () => p.screenshot({ clip: inside });
    assert.ok(await p.$('.landing > canvas.landing-canvas > .landing-sheet[drawable]'), '첫 화면이 캔버스 안에');
    await p.waitForTimeout(4500);
    const [still, face] = [await shot(), await button()];
    await p.waitForTimeout(300);
    assert.ok((await shot()).equals(still), '빛이 자리를 잡으면 멈춤');
    await p.mouse.move(240, 560); await p.waitForTimeout(400);
    const mid = await shot(); await p.waitForTimeout(3200);
    const left = await shot();
    assert.ok(!mid.equals(still) && !left.equals(still) && !mid.equals(left), '빛이 포인터 쪽으로 천천히 기욺');
    assert.ok((await button()).equals(face), '받기 단추는 빛에 물들지 않음');
    assert.strictEqual(await p.$eval('#cta-main', (a) => { const r = a.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).id; }), 'cta-main', '단추가 보이는 자리에서 눌림');
    await p.mouse.move(1, 1); await p.waitForTimeout(4000);
    assert.ok((await shot()).equals(still), '포인터가 나가면 제자리로');
    await p.setViewportSize({ width: 900, height: 700 }); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => document.querySelector('.landing-canvas').width === innerWidth && document.querySelector('.landing-sheet').offsetWidth === innerWidth), '창 크기를 따라감');
    await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    // 화면 밖으로 내리면 그리기를 멈춘다
    await p.evaluate(() => { const r = window.requestAnimationFrame; window.__raf = 0; window.requestAnimationFrame = (f) => { window.__raf++; return r(f); }; });
    await p.mouse.move(900, 300); await p.mouse.move(300, 600, { steps: 5 });
    await p.evaluate(() => window.scrollTo({ top: 2500, behavior: 'instant' })); await p.waitForTimeout(300);
    const spun = await p.evaluate(() => window.__raf); await p.waitForTimeout(300);
    assert.ok(spun > 0 && await p.evaluate(() => window.__raf) === spun, '화면 밖에서는 그리지 않음');
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await p.evaluate(() => document.querySelector('.landing-canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => !document.querySelector('.landing-canvas') && !!document.querySelector('.landing > .landing-sheet #cta-main')), '그래픽 장치를 잃으면 원래 HTML 로');
    const calm = await open({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    assert.ok(!(await calm.p.$('.landing-canvas')) && await calm.p.isVisible('#cta-main'), '움직임 줄이기에서는 원래 HTML 그대로');
    await calm.ctx.close();
    // 배율이 나누어떨어지지 않는 휴대폰에서도 가장자리에 선이 남지 않는다 (캔버스가 없을 때와 같은 모습)
    const edge = async (reducedMotion) => {
      const o = await open({ viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.625, reducedMotion });
      await o.p.waitForTimeout(600);
      const [has, png] = [!!(await o.p.$('.landing-canvas')), await o.p.screenshot({ clip: { x: 392, y: 70, width: 20, height: 60 } })];
      await o.ctx.close(); return { has, png };
    };
    const [drawnEdge, plainEdge] = [await edge('no-preference'), await edge('reduce')];
    const gap = await p.evaluate(async (pngs) => {
      const [a, b] = await Promise.all(pngs.map(async (d) => {
        const im = new Image(); im.src = 'data:image/png;base64,' + d; await im.decode();
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data;
      }));
      return a.length === b.length ? a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0) : 999;
    }, [drawnEdge.png.toString('base64'), plainEdge.png.toString('base64')]);
    assert.ok(drawnEdge.has && !plainEdge.has && gap <= 2, '2.625 배 화면의 가장자리가 원래 HTML 과 같음 (색 차이 ' + gap + ')');
    const paper = await open({ viewport: { width: 1280, height: 800 } });
    assert.ok(await paper.p.$('.landing-canvas')); await paper.p.pdf();
    assert.ok(!(await paper.p.$('.landing-canvas')) && await paper.p.isVisible('#cta-main'), '인쇄할 때는 원래 HTML 로');
    await paper.ctx.close();
    ok('HTML-in-Canvas 첫 화면: 빛이 포인터 쪽으로 기울고 제자리로 돌아와 멈춤, 물들지 않는 단추, 창 크기, 그래픽 장치를 잃었을 때, 움직임 줄이기, 휴대폰 가장자리');
  } else console.log('  - HTML-in-Canvas 가 없는 브라우저라 첫 화면 빛 시험은 건너뜀');
  // 첫 화면은 받기만: 받기 단추가 화면 안에 보이고, 안내서는 옆 메뉴를 열어야 나온다
  assert.ok(await p.$eval('#cta-main', (a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }), '첫 화면에 받기 단추');
  assert.ok(await p.$eval('.landing', (s) => s.getBoundingClientRect().height >= window.innerHeight - 70), '첫 화면은 받기 화면이 가득 채움');
  assert.ok(!(await p.$('main a[href^="guide/"]')) && !(await p.$('.foot a[href^="guide/"]')), '본문·바닥글에는 안내서 링크 없음');
  assert.ok(!(await p.isVisible('#site-menu a[href="guide/"]')), '옆 메뉴는 닫혀 있음');
  await p.click('.menu-btn');
  await p.waitForTimeout(350);
  assert.ok(await p.isVisible('#site-menu a[href="guide/"]'), '메뉴 단추로 옆 메뉴가 열림');
  assert.ok((await p.$$('#site-menu a[href^="guide/"][href$=".html"]')).length >= 18, '옆 메뉴에 안내서 장이 모두');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(350);
  assert.ok(!(await p.isVisible('#site-menu a[href="guide/"]')), 'Esc 로 닫힘');
  assert.ok(await p.evaluate(() => document.activeElement.classList.contains('menu-btn')), '닫으면 메뉴 단추로 돌아감');
  assert.ok(await p.$('#intro .demo'), '아래로 내리면 소개와 직접 써 보기');
  assert.ok(fs.existsSync(path.join(out, 'app/index.html')) && fs.existsSync(path.join(out, 'app/sw.js')), '웹 앱이 app/ 에 함께');
  const og = await p.$eval('meta[property="og:image"]', (m) => m.content);
  assert.ok(og.startsWith('https://2718challenger.github.io/fluorite/') && fs.existsSync(path.join(out, og.slice(42))), '링크 미리보기 그림은 온전한 주소로, 파일도 있음');
  for (const src of await p.$$eval('source[srcset]', (l) => l.map((i) => i.getAttribute('srcset')))) assert.ok(fs.existsSync(path.join(out, src)), '어두운 테마 그림 있음: ' + src);
  for (const src of await p.$$eval('img', (l) => l.map((i) => i.getAttribute('src')))) assert.ok(fs.existsSync(path.join(out, src)), '그림 있음: ' + src);
  await ctx.close();
  ok('첫 화면은 받기, 안내서는 옆 메뉴에서만(열기·Esc 닫기), 체험 편집기(형광펜·수식·콜아웃·표), 수식 예시, Windows 받기 단추와 받기 링크, 그림 파일');

  const a = await open({ ...devices['Pixel 7'] });
  assert.ok((await a.p.$eval('#cta-main', (x) => x.getAttribute('href'))).endsWith('.apk'), 'Android: APK');
  await a.ctx.close();
  const i = await open({ ...devices['iPhone 13'] });
  assert.strictEqual(await i.p.$eval('#cta-main', (x) => x.getAttribute('href')), 'app/', 'iPhone: 웹 앱');
  assert.ok(await i.p.$eval('#cta-web', (x) => x.hidden), 'iPhone: 같은 곳으로 가는 둘째 단추는 숨김');
  assert.ok(await i.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'iPhone: 가로로 넘치지 않음');
  assert.ok(!(await i.p.isVisible('#site-menu a[href="guide/"]')), 'iPhone: 메뉴는 닫혀 있음');
  await i.p.click('.menu-btn');
  await i.p.waitForTimeout(350);
  assert.ok(await i.p.isVisible('#site-menu a[href="guide/"]'), 'iPhone: 메뉴 단추로 옆 메뉴가 열림');
  await i.p.click('#site-menu a[href="#download"]');
  await i.p.waitForTimeout(350);
  assert.ok(!(await i.p.isVisible('#site-menu a[href="guide/"]')), 'iPhone: 메뉴 링크를 누르면 닫힘');
  await i.ctx.close();
  const m = await open({ viewport: { width: 1280, height: 800 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' });
  assert.strictEqual(await m.p.$eval('#cta-main', (x) => x.getAttribute('href')), '#download', 'Mac: 다운로드 목록으로');
  await m.ctx.close();
  ok('기기별 받기 단추 (Android → APK, iPhone → 웹 앱, Mac → 목록), 휴대폰 화면에서 가로 넘침 없음');

  // 안내서
  const g = await open({ viewport: { width: 1440, height: 900 } });
  await g.p.goto(base + 'guide/');
  assert.ok((await g.p.$$('.g-nav a')).length >= 18, '안내서 차례: 장이 모두 보임');
  const guideLinks = await g.p.$$eval('.gi-group a', (l) => l.map((a) => a.getAttribute('href')));
  for (const h of guideLinks) assert.ok(fs.existsSync(path.join(out, 'guide', h)), '안내서 페이지 있음: ' + h);
  await g.p.goto(base + 'guide/math.html');
  assert.ok((await g.p.$$('.doc .katex')).length > 50, '수식 장: KaTeX 로 미리 그려 둠');
  assert.ok(await g.p.$('.g-nav a[aria-current="page"][href="math.html"]'), '지금 장 표시');
  assert.ok((await g.p.$$('.g-toc a')).length >= 10, '이 페이지에서: 작은 제목 목록');
  assert.ok(await g.p.$('.g-prev[href="markdown.html"]') && await g.p.$('.g-next'), '앞뒤 장 링크');
  // 모든 안내서 페이지의 안쪽 링크가 실제 페이지와 제목을 가리키는지
  for (const f of fs.readdirSync(path.join(out, 'guide')).filter((x) => x.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(out, 'guide', f), 'utf8');
    assert.ok(!html.includes('internal-link') && !html.includes('{{VERSION'), f + ': 앱 전용 링크·자리표시 없음');
    for (const [, href] of html.matchAll(/<a href="([a-z-]*\.html)?(#[^"]*)?"/g)) {
      if (!href) continue;
      assert.ok(fs.existsSync(path.join(out, 'guide', href)), f + ' → ' + href);
    }
    for (const [, page, id] of html.matchAll(/<a href="([a-z-]+\.html)#([^"]+)"/g)) {
      const target = fs.readFileSync(path.join(out, 'guide', page), 'utf8');
      assert.ok(target.includes('id="' + id + '"'), f + ' → ' + page + '#' + id);
    }
  }
  // 찾기
  await g.p.fill('#g-q', '형광펜');
  await g.p.waitForSelector('#g-results a');
  assert.ok((await g.p.$$eval('#g-results a', (l) => l.length)) >= 2, '찾기: 결과가 뜸');
  await Promise.all([g.p.waitForURL(/\.html#/), g.p.keyboard.press('Enter')]);
  await g.p.goto(base + 'guide/about.html');
  await g.p.keyboard.press('/');
  assert.ok(await g.p.evaluate(() => document.activeElement.id === 'g-q'), '/ 키로 찾기 칸');
  await g.p.fill('#g-q', '없는낱말쀍');
  await g.p.waitForSelector('.g-empty');
  await g.ctx.close();
  const gp = await open({ ...devices['iPhone 13'] });
  await gp.p.goto(base + 'guide/syntax-math.html');
  assert.ok(await gp.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '휴대폰 안내서: 가로 넘침 없음');
  assert.ok(!(await gp.p.$eval('.g-toggle', (d) => d.open)), '휴대폰: 차례는 접혀 있음');
  await gp.p.click('.menu-btn');
  await gp.p.waitForTimeout(350);
  assert.ok(await gp.p.isVisible('#site-menu a[href="../guide/"]'), '휴대폰: 메뉴 단추로 옆 메뉴가 열림');
  assert.ok(await gp.p.isVisible('#site-menu a[aria-current="page"][href="../guide/syntax-math.html"]'), '휴대폰: 옆 메뉴에 지금 장 표시');
  await gp.p.click('.drawer-scrim', { position: { x: 10, y: 300 } });
  await gp.p.waitForTimeout(350);
  assert.ok(!(await gp.p.isVisible('#site-menu a[href="../guide/"]')), '휴대폰: 바깥을 누르면 닫힘');
  await gp.ctx.close();
  assert.ok(fs.existsSync(path.join(out, '404.html')), '없는 주소 페이지');
  ok('안내서: 18쪽, 차례·이 페이지에서·앞뒤 장, 안쪽 링크 모두 이어짐, 찾기(/ 키, Enter), 휴대폰 차례 접기·옆 메뉴');

  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join('\n') : '  페이지 오류 없음');
  await b.close(); server.close();
  fs.rmSync(out, { recursive: true, force: true });
  if (errs.length) process.exit(1);
})().catch((e) => { console.error('FAIL', e); server.close(); process.exit(1); });
