// Fluorite 홍보 영상(15초) 만들기 – 실제 앱을 Playwright 로 움직이며 화면을 녹화하고 ffmpeg 로 MP4 를 만든다.
// 구성은 다른 마크다운 앱 광고(Obsidian · Typora · Bear)의 흔한 흐름을 따른다:
//   로고·한 줄 소개 → 실제로 쓰는 장면 2~3개(자막 한 줄씩) → 끝 화면(이름·플랫폼)
// 실행: node tools/make-promo.js [출력.mp4]   (ffmpeg 필요, 한글 글꼴 Pretendard 가 있으면 더 보기 좋다)
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const url = require('url');
const { execFileSync } = require('child_process');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'promo', 'fluorite-promo.mp4'));
const ROOT = path.join(__dirname, '..');

const CSS = `
#ad-layer { position: fixed; inset: 0; z-index: 99999; pointer-events: none; font-family: Pretendard, 'Pretendard Variable', 'Noto Sans KR', sans-serif; }
.ad-card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #eafff3;
  background: radial-gradient(ellipse at 50% 42%, #134a34 0%, #0a1410 55%, #050807 100%); transition: opacity .55s ease; }
.ad-card.hide { opacity: 0; }
.ad-card img { width: 128px; opacity: 0; transform: scale(.7) rotate(-12deg); transition: transform 1s cubic-bezier(.2,.8,.2,1), opacity .6s; filter: drop-shadow(0 0 46px rgba(90,230,160,.55)); }
.ad-card .t { font-size: 76px; font-weight: 800; letter-spacing: -1.5px; margin-top: 20px; opacity: 0; transform: translateY(14px); transition: all .7s .2s cubic-bezier(.2,.8,.2,1); }
.ad-card .s { font-size: 27px; font-weight: 500; color: #a6e6c4; margin-top: 12px; opacity: 0; transform: translateY(10px); transition: all .7s .45s cubic-bezier(.2,.8,.2,1); }
.ad-card .p { font-size: 20px; font-weight: 600; color: #7fe0b0; margin-top: 26px; letter-spacing: 1px; opacity: 0; transition: opacity .7s .8s; }
.ad-card.in img, .ad-card.in .t, .ad-card.in .s, .ad-card.in .p { opacity: 1; transform: none; }
.ad-cap { position: absolute; left: 50%; bottom: 40px; transform: translate(-50%, 14px); opacity: 0; white-space: nowrap;
  background: rgba(8,12,10,.86); color: #fff; padding: 13px 28px; border-radius: 999px; font-size: 27px; font-weight: 700; letter-spacing: -.3px;
  border: 1px solid rgba(127,224,176,.4); box-shadow: 0 12px 36px rgba(0,0,0,.45); transition: all .4s cubic-bezier(.2,.8,.2,1); }
.ad-cap.in { opacity: 1; transform: translate(-50%, 0); }
.ad-cap b { color: #7fe0b0; font-weight: 800; }
`;

// 그래프 장면에 쓸 서로 이어진 노트들
const NOTES = {
  '광물.md': '# 광물\n[[형석]] [[석영]] [[방해석]] [[결정 구조]]\n',
  '형석.md': '# 형석\n[[광물]] · [[형광]] · [[자외선]] · [[결정 구조]]\n',
  '석영.md': '# 석영\n[[광물]] [[결정 구조]] [[수정]]\n',
  '방해석.md': '# 방해석\n[[광물]] [[복굴절]]\n',
  '형광.md': '# 형광\n[[자외선]] [[형석]] [[빛]]\n',
  '자외선.md': '# 자외선\n[[빛]] [[형광]]\n',
  '빛.md': '# 빛\n[[복굴절]] [[자외선]]\n',
  '결정 구조.md': '# 결정 구조\n[[정팔면체]] [[수학 노트]]\n',
  '정팔면체.md': '# 정팔면체\n[[수학 노트]]\n',
  '수학 노트.md': '# 수학 노트\n[[오늘의 노트]]\n',
  '수정.md': '# 수정\n[[석영]]\n',
  '복굴절.md': '# 복굴절\n[[빛]] [[방해석]]\n',
  '오늘의 노트.md': '# 오늘의 노트\n[[형석]] [[수학 노트]]\n'
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: 'ko-KR' });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    try { localStorage.setItem('fluorite.settings', JSON.stringify({ theme: 'dark', right: false, mode: 'edit', lastEditMode: 'edit', restoreTabs: false, hoverPreview: false, showTitle: false })); } catch (e) { /* 그대로 */ }
  });
  await p.goto(url.pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForFunction(() => window.fluorite && window.fluorite.current);
  await p.evaluate(async (notes) => {
    for (const [n, c] of Object.entries(notes)) await fluorite.createFile(n, c);
    await fluorite.createFile('형석 노트.md', '');
    fluorite.open('형석 노트.md');
    fluorite.runCommand('view:edit');
  }, NOTES);
  await p.addStyleTag({ content: CSS });
  await p.evaluate(() => {
    const L = document.createElement('div');
    L.id = 'ad-layer';
    L.innerHTML = '<div class="ad-card" id="ad-intro"><img src="build/icon.svg" alt=""><div class="t">Fluorite</div><div class="s">생각이 빛나는 마크다운 노트</div></div>' +
      '<div class="ad-cap" id="ad-cap"></div>' +
      '<div class="ad-card hide" id="ad-end" style="opacity:0"><img src="build/icon.svg" alt=""><div class="t">Fluorite</div><div class="s">Obsidian 처럼 편하게, 한국어에 꼭 맞게</div><div class="p">무료 · Windows · Android</div></div>';
    document.body.appendChild(L);
    const v = fluorite.editor.view; v.focus();
  });
  await p.waitForTimeout(400);

  // ---- 녹화 시작 (CDP 화면 전송: 바뀔 때마다 한 장, 시각과 함께) ----
  const cdp = await ctx.newCDPSession(p);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) { /* 끝남 */ }
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const t0 = Date.now();
  const at = async (ms) => { const w = ms - (Date.now() - t0); if (w > 0) await p.waitForTimeout(w); };
  const cap = (html) => p.evaluate((h) => { const c = document.getElementById('ad-cap'); if (!h) { c.classList.remove('in'); return; } c.classList.remove('in'); void c.offsetWidth; c.innerHTML = h; c.classList.add('in'); }, html);
  const type = (s, d = 38) => p.keyboard.type(s, { delay: d });

  // 1. 로고 (0 ~ 2.2초)
  await at(150);
  await p.evaluate(() => document.getElementById('ad-intro').classList.add('in'));
  await at(2100);
  await p.evaluate(() => document.getElementById('ad-intro').classList.add('hide'));

  // 2. 라이브 프리뷰 (2.3 ~ 5.6초)
  await at(2450);
  await cap('쓰는 대로 바로 보이는 <b>라이브 프리뷰</b>');
  await p.evaluate(() => fluorite.editor.view.focus());
  await type('# 형석 노트\n', 45);
  await type('자외선을 받으면 ==스스로 빛나는== 광물\n', 34);
  await type('- [x] 표본 정리', 40);

  // 3. LaTeX (5.6 ~ 9.4초)
  await at(5600);
  await cap('<b>LaTeX</b> 수식도 짧게 치면 바로');
  await p.keyboard.insertText('\n\n');                 // 목록 이어쓰기 없이 빈 줄
  await type('dm', 60);
  await type('sum', 70);
  for (let i = 0; i < 3; i++) { await p.keyboard.press('Tab'); await p.waitForTimeout(60); }
  await type('1/', 70); await type('n^2', 70); await p.keyboard.press('Tab');
  await type(' = \\pi^2/6', 60);
  await p.waitForTimeout(250);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());   // 커서를 빼서 모두 그려진 모습으로

  // 4. 그래프 (9.4 ~ 12.2초)
  await at(9400);
  await cap('노트를 <b>[[링크]]</b>로 잇고, 한눈에');
  await p.evaluate(() => fluorite.runCommand('graph:open'));

  // 5. 끝 화면 (12.2 ~ 15초)
  await at(12200);
  await cap('');
  await p.evaluate(() => { const e = document.getElementById('ad-end'); e.style.opacity = ''; e.classList.remove('hide'); void e.offsetWidth; e.classList.add('in'); });
  await at(15000);
  await cdp.send('Page.stopScreencast');
  const tEnd = frames.length ? frames[frames.length - 1].t : 0;
  await b.close();

  // ---- 프레임 → MP4 ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluorite-promo-'));
  const start = frames[0].t;
  const total = 15;
  let list = 'ffconcat version 1.0\n';
  frames.forEach((f, i) => {
    const name = 'f' + String(i).padStart(5, '0') + '.jpg';
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
    const next = i + 1 < frames.length ? frames[i + 1].t : Math.max(tEnd, start + total);
    list += 'file ' + name + '\nduration ' + Math.max(0.001, next - f.t).toFixed(4) + '\n';
  });
  list += 'file f' + String(frames.length - 1).padStart(5, '0') + '.jpg\n';
  fs.writeFileSync(path.join(dir, 'list.txt'), list);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p', '-t', String(total), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-movflags', '+faststart', OUT]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('만듦: ' + OUT + ' (프레임 ' + frames.length + '장)');
})().catch((e) => { console.error(e); process.exit(1); });
