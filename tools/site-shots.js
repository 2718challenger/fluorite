// 배포 사이트에 쓰는 앱 화면 찍기 – 지금 앱을 띄워 밝은 · 어두운 테마로 site/assets/ 에 넣는다
// 실행: node tools/site-shots.js   (앱 모양이 바뀌면 다시 돌린다. webp 로 바꾸는 데 python3 의 Pillow 가 필요하다)
'use strict';
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..'), site = path.join(root, 'dist/site-shots'), dest = path.join(root, 'site/assets');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const NOTES = {
  '물리/단진동 정리.md': '---\ntags: [물리, 정리]\n---\n\n용수철에 매달린 물체는 ==평형점을 중심으로 왕복==합니다. 복원력은 **변위에 비례**합니다.\n\n$$\nF = -kx \\quad\\Rightarrow\\quad \\omega = \\sqrt{\\frac{k}{m}}\n$$\n\n> [!tip] 기억할 것\n> 주기 $T = 2\\pi\\sqrt{m/k}$ 는 **진폭과 상관없습니다.**\n\n## 에너지\n\n| 위치 | 운동 에너지 | 퍼텐셜 에너지 |\n| --- | --- | --- |\n| 평형점 | 최대 | $0$ |\n| 끝점 | $0$ | $\\frac{1}{2}kA^2$ |\n\n- [x] 운동 방정식 세우기\n- [ ] [[원운동과 단진동]] 비교하기\n',
  '물리/원운동과 단진동.md': '# 원운동과 단진동\n\n[[단진동 정리]] · [[삼각함수]] · [[각속도]]\n',
  '물리/파동.md': '# 파동\n\n[[단진동 정리]] · [[삼각함수]] · [[소리]] · [[빛]]\n',
  '물리/각속도.md': '# 각속도\n\n[[원운동과 단진동]] · [[미분]]\n',
  '물리/빛.md': '# 빛\n\n[[파동]] · [[형광]]\n',
  '물리/소리.md': '# 소리\n\n[[파동]]\n',
  '수학/미분.md': '# 미분\n\n[[극한]] · [[단진동 정리]] · [[적분]]\n',
  '수학/적분.md': '# 적분\n\n[[미분]] · [[극한]]\n',
  '수학/극한.md': '# 극한\n\n[[수열]]\n',
  '수학/수열.md': '# 수열\n',
  '수학/삼각함수.md': '# 삼각함수\n\n[[미분]] · [[원운동과 단진동]]\n',
  '광물 노트/형석.md': '# 형석\n\n[[형광]] · [[광물]] · [[결정 구조]]\n',
  '광물 노트/형광.md': '# 형광\n\n[[빛]] · [[형석]]\n',
  '광물 노트/광물.md': '# 광물\n\n[[결정 구조]] · [[석영]]\n',
  '광물 노트/석영.md': '# 석영\n\n[[결정 구조]]\n',
  '광물 노트/결정 구조.md': '# 결정 구조\n'
};
const MAIN = '물리/단진동 정리.md';

(async () => {
  execFileSync(process.execPath, [path.join(root, 'tools/build-site.js'), 'dist/site-shots'], { stdio: 'inherit' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-shots-'));
  const server = http.createServer((req, res) => {
    const f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html'));
    if (!f.startsWith(site) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = await chromium.launch();
  const open = async (theme, ctx, settings) => {
    const c = await b.newContext({ ...ctx, deviceScaleFactor: 2, locale: 'ko-KR', colorScheme: theme }), p = await c.newPage();
    p.on('pageerror', (e) => { throw e; });
    await p.addInitScript((s) => { if (!localStorage.getItem('fluorite.settings')) localStorage.setItem('fluorite.settings', JSON.stringify(s)); }, { theme, accent: 'green', ...settings });
    await p.goto('http://127.0.0.1:' + server.address().port + '/app/');
    await p.waitForFunction(() => window.fluorite && window.fluorite.current);
    await p.evaluate(async ([notes, main]) => {
      for (const k of [...fluorite.files().keys()]) await fluorite.deletePath(k);
      for (const [k, v] of Object.entries(notes)) await fluorite.createFile(k, v);
      fluorite.open(main);
    }, [NOTES, MAIN]);
    await p.waitForTimeout(600);
    return p;
  };
  const clean = (p) => p.evaluate(() => { document.querySelectorAll('.notice, .graph-hint').forEach((e) => e.remove()); });
  await Promise.all(['light', 'dark'].map(async (theme) => {
    // 편집 화면: 커서가 있는 줄만 기호가 보인다
    let p = await open(theme, { viewport: { width: 1180, height: 760 } }, { left: true, right: false, mode: 'edit' });
    await p.evaluate(() => { fluorite.runCommand('view:edit'); const v = fluorite.editor.view, t = v.state.doc.toString(); v.focus(); v.dispatch({ selection: { anchor: t.indexOf('왕복==') + 2 } }); });
    await p.waitForTimeout(500); await clean(p);
    await p.screenshot({ path: path.join(tmp, 'live-' + theme + '.png') });
    await p.context().close();
    // 그래프
    p = await open(theme, { viewport: { width: 900, height: 640 } }, { left: false, right: false });
    await p.evaluate(() => fluorite.runCommand('graph:open')); await p.waitForTimeout(4500); await clean(p);
    const g = await (await p.$('.graph-view canvas')).boundingBox();
    await p.screenshot({ path: path.join(tmp, 'graph-' + theme + '.png'), clip: { ...g, height: g.height } });
    // 손글씨: 사인 곡선을 그린다
    await p.keyboard.press('Escape'); await p.evaluate((m) => { fluorite.open(m); fluorite.runCommand('view:edit'); }, MAIN); await p.waitForTimeout(300);
    await p.evaluate(() => fluorite.runCommand('ink:new')); await p.waitForTimeout(500);
    const box = await (await p.$('.ink-canvas')).boundingBox();
    const stroke = async (pts) => { await p.mouse.move(box.x + pts[0][0], box.y + pts[0][1]); await p.mouse.down(); for (const [x, y] of pts.slice(1)) await p.mouse.move(box.x + x, box.y + y); await p.mouse.up(); await p.waitForTimeout(60); };
    const line = (x1, y1, x2, y2) => Array.from({ length: 24 }, (_, i) => [x1 + (x2 - x1) * i / 23, y1 + (y2 - y1) * i / 23 + Math.sin(i * 1.3) * .5]);
    const pick = (n) => p.evaluate((n) => { const s = document.querySelectorAll('.ink-swatches button'); if (s[n]) s[n].click(); }, n);
    await stroke(line(70, 150, 520, 151)); await stroke(line(90, 30, 89, 280));
    await pick(1); await stroke(Array.from({ length: 90 }, (_, i) => [90 + i * 4.5, 150 - 82 * Math.sin(i / 89 * Math.PI * 2.05)]));
    await pick(2); await stroke(line(190, 68, 190, 149)); await stroke(line(183, 61, 197, 75)); await stroke(line(197, 61, 183, 75));
    await p.waitForTimeout(300); await clean(p);
    await (await p.$('.ink-canvas')).evaluate((e) => { let m = e; while (m.parentElement && !/(^|\s)ink-(box|dialog|modal|panel|win)/.test(m.className)) m = m.parentElement; (m.parentElement ? m : e.parentElement.parentElement).id = 'shot-me'; });
    await (await p.$('#shot-me')).screenshot({ path: path.join(tmp, 'ink-' + theme + '.png') });
    await p.context().close();
    // 휴대폰
    const { deviceScaleFactor, ...phone } = devices['iPhone 13'];
    p = await open(theme, { ...phone, viewport: { width: 390, height: 800 } }, { mode: 'read' });
    await p.evaluate(() => fluorite.runCommand('view:read')); await p.waitForTimeout(500); await clean(p);
    await p.screenshot({ path: path.join(tmp, 'phone-' + theme + '.png') });
    await p.context().close();
  }));
  // 링크를 나눌 때 뜨는 그림 (첫 화면)
  const og = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await og.goto('http://127.0.0.1:' + server.address().port + '/'); await og.waitForTimeout(1500);
  await og.addStyleTag({ content: '.top, .scroll-cue, .landing .btn, .cta-note, .landing-alt { display: none !important } .landing { height: 630px; min-height: 0; padding: 0 } .landing-lede { margin: 0 } .wrap { width: 1080px }' });
  await og.evaluate(() => window.dispatchEvent(new Event('resize'))); await og.waitForTimeout(200);
  await og.screenshot({ path: path.join(dest, 'og.png') });
  await b.close(); server.close();
  // webp 로 줄여 넣는다
  execFileSync('python3', ['-c', 'import sys,os\nfrom PIL import Image\nsrc,dst=sys.argv[1:3]\nfor f in sorted(os.listdir(src)):\n    m=Image.open(os.path.join(src,f)).convert("RGB"); o=os.path.join(dst,f[:-4]+".webp"); m.save(o,"WEBP",quality=82,method=6); print(f[:-4],m.size,os.path.getsize(o)//1024,"KB")', tmp, dest], { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(site, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
