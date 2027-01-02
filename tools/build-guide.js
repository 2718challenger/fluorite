// 안내서 만들기 – docs/사용 설명서.md 와 Fluorite 문법 정리.md 를 장(## 제목)마다 HTML 페이지로 나눈다
//  결과: <out>/guide/index.html, <out>/guide/<slug>.html, <out>/guide/search.json
//  앱과 같은 파서(js/syntax.js)와 KaTeX 로 미리 그려 두므로, 페이지는 스크립트 없이도 읽힌다.
'use strict';
const path = require('path');
const fs = require('fs');
const Module = require('module');
const root = path.join(__dirname, '..');
const vendor = path.join(root, 'js/vendor');

// syntax.js 는 require('markdown-it') 를 쓴다 – node_modules 없이도 되도록 앱에 든 판으로 돌린다
const ALIAS = {
  'markdown-it': path.join(vendor, 'markdown-it.min.js'),
  'markdown-it-footnote': path.join(vendor, 'markdown-it-footnote.min.js'),
  katex: path.join(vendor, 'katex/katex.min.js')
};
const resolve0 = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return ALIAS[req] || resolve0.call(this, req, ...rest); };
const FluoriteSyntax = require(path.join(root, 'js/syntax.js'));
const katex = require(path.join(vendor, 'katex/katex.min.js'));
require(path.join(vendor, 'katex/mhchem.min.js'));   // 화학식 \ce{…} – 같은 katex 에 붙는다
Module._resolveFilename = resolve0;

const REPO = 'https://github.com/2718challenger/fluorite';

// 장 → 페이지. 묶음(group)은 왼쪽 차례의 갈래다.
const GROUPS = [
  { name: '시작하기', blurb: 'Fluorite 가 무엇이고 화면이 어떻게 생겼는지, 노트와 폴더를 다루는 법.' },
  { name: '쓰기', blurb: '마크다운과 LaTeX 수식을 처음부터 차근차근.' },
  { name: '정리와 내보내기', blurb: '노트를 잇고 찾기, PDF·Word·한글로 저장하기, 설정.' },
  { name: '도움말', blurb: '자주 묻는 질문과 단축키 표.' },
  { name: '문법 사전', blurb: '쓸 수 있는 문법을 모두 모은 참고서. 쓰는 법과 결과를 나란히 봅니다.' }
];
const SOURCES = [
  {
    file: 'docs/사용 설명서.md',
    pages: {
      1: ['about', '시작하기'], 2: ['screen', '시작하기'], 3: ['notes', '시작하기'], 5: ['views', '시작하기'],
      4: ['markdown', '쓰기'], 6: ['math', '쓰기'],
      7: ['links', '정리와 내보내기'], 8: ['export', '정리와 내보내기'], 9: ['settings', '정리와 내보내기'],
      10: ['faq', '도움말'], 11: ['shortcuts', '도움말']
    }
  },
  {
    file: 'Fluorite 문법 정리.md',
    pages: {
      1: ['syntax-basic', '문법 사전'], 2: ['syntax-code', '문법 사전'], 3: ['syntax-math', '문법 사전'],
      4: ['syntax-tables', '문법 사전'], 5: ['syntax-obsidian', '문법 사전'], 6: ['syntax-fluorite', '문법 사전'],
      7: ['syntax-html', '문법 사전']
      // 8. 단축키 요약은 사용 설명서의 단축키 장과 겹쳐서 뺀다
    }
  }
];

// 앱 안의 안내 노트 이름 → 안내서 페이지
const NOTE_LINKS = { 'Fluorite 문법 안내': 'syntax-basic.html', 'Fluorite 문법 정리': 'syntax-basic.html', '사용 설명서': './' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (h) => h.replace(/<(script|style|annotation)[\s\S]*?<\/\1>/g, '').replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, '')
  .replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
// 제목 → 주소 조각 (한글 그대로, 띄어쓰기는 -)
const anchorOf = (t) => t.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}\-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'section';

/** 글을 ## 제목마다 나눈다 (코드 울타리 안의 # 는 제목이 아님) */
function splitH2(src) {
  src = src.replace(/\r\n?/g, '\n');
  const fm = FluoriteSyntax.scanFrontmatter ? FluoriteSyntax.scanFrontmatter(src) : null;
  const lines = src.split('\n').slice(fm ? fm.endLine + 1 : 0);
  const out = [];
  let cur = null, fence = null;
  for (const line of lines) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim()) fence = null;
    }
    const h = !fence && !f && /^## +(.+?)\s*#*\s*$/.exec(line);
    if (h) { cur = { title: h[1], lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  out.forEach((s) => {
    while (s.lines.length && /^\s*(---+)?\s*$/.test(s.lines[s.lines.length - 1])) s.lines.pop();   // 끝의 빈 줄·가로줄
    while (s.lines.length && !s.lines[0].trim()) s.lines.shift();
  });
  return out;
}

const md = FluoriteSyntax.createParser({ tables: true, katex: katex });

function build(outDir) {
  const pages = [];
  for (const source of SOURCES) {
    const sections = splitH2(fs.readFileSync(path.join(root, source.file), 'utf8'));
    for (const s of sections) {
      const m = /^(\d+)\.\s*(.+)$/.exec(s.title);
      if (!m || !source.pages[m[1]]) continue;
      const [slug, group] = source.pages[m[1]];
      pages.push({ slug, group, num: m[1], title: m[2].trim(), rawTitle: s.title, body: s.lines.join('\n'), source: source.file });
    }
  }
  // 차례 순서: 묶음 순서 → 묶음 안에서 SOURCES 순서
  pages.sort((a, b) => GROUPS.findIndex((g) => g.name === a.group) - GROUPS.findIndex((g) => g.name === b.group));

  // 1단계: 그리기 + 제목에 id 달기, 링크 대상 표 만들기
  const targets = new Map();   // 제목 글자 → { slug, id }
  for (const p of pages) {
    targets.set(p.rawTitle, { slug: p.slug, id: '' });
    targets.set(p.title, targets.get(p.title) || { slug: p.slug, id: '' });
    let html = md.render(p.body, {});
    const used = new Set();
    p.toc = [];
    html = html.replace(/<h([3-4])>([\s\S]*?)<\/h\1>/g, (all, lv, inner) => {
      const text = stripTags(inner);
      let id = anchorOf(text), n = 2;
      while (used.has(id)) id = anchorOf(text) + '-' + n++;
      used.add(id);
      if (!targets.has(text)) targets.set(text, { slug: p.slug, id });
      if (lv === '3') p.toc.push({ id, text });
      return '<h' + lv + ' id="' + esc(id) + '">' + inner + '<a class="h-link" href="#' + esc(id) + '" aria-label="이 제목 링크">#</a></h' + lv + '>';
    });
    // 설명서의 "이렇게 쓰면 / 이렇게 보입니다" 는 예시 머리표로
    p.html = html.replace(/<p>(이렇게 쓰면|이렇게 보입니다)<\/p>/g, '<p class="ex-label">$1</p>');
  }
  // 2단계: [[#제목]] 링크를 실제 페이지 주소로, 앱 안의 노트 링크는 글자만 남긴다
  for (const p of pages) {
    p.html = p.html.replace(/<a class="internal-link[^"]*" data-href="([^"]*)" href="#">([\s\S]*?)<\/a>/g, (all, href, label) => {
      const raw = href.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      if (raw.startsWith('#')) {
        const t = targets.get(raw.slice(1).trim());
        if (t) return '<a href="' + (t.slug === p.slug ? '' : t.slug + '.html') + (t.id ? '#' + esc(t.id) : '') + '">' + label + '</a>';
      }
      if (NOTE_LINKS[raw]) return '<a href="' + NOTE_LINKS[raw] + '">' + label + '</a>';
      const hash = raw.indexOf('#');
      if (hash > 0 && NOTE_LINKS[raw.slice(0, hash)]) {               // [[Fluorite 문법 안내#문법 겹쳐 쓰기]] → 그 제목이 있는 쪽
        const t = targets.get(raw.slice(hash + 1).trim());
        return '<a href="' + (t ? (t.slug === p.slug ? '' : t.slug + '.html') + (t.id ? '#' + esc(t.id) : '') : NOTE_LINKS[raw.slice(0, hash)]) + '">' + label + '</a>';
      }
      return '<span class="wikilink">' + label + '</span>';
    }).replace(/<span class="embed is-unresolved" data-href="[^"]*">([\s\S]*?)<\/span>/g, '<span class="wikilink">$1</span>');
  }

  const dir = path.join(outDir, 'guide');
  fs.mkdirSync(dir, { recursive: true });
  pages.forEach((p, i) => fs.writeFileSync(path.join(dir, p.slug + '.html'), pageHtml(p, pages, pages[i - 1], pages[i + 1])));
  fs.writeFileSync(path.join(dir, 'index.html'), indexHtml(pages));

  // 찾기 목록: 장 머리말 + 작은 제목마다 한 덩어리
  const index = [];
  for (const p of pages) {
    const parts = p.html.split(/(?=<h3 id=")/);
    parts.forEach((part) => {
      const hm = /^<h3 id="([^"]+)">([\s\S]*?)<a class="h-link"[\s\S]*?<\/h3>/.exec(part);
      index.push({ u: p.slug + '.html' + (hm ? '#' + hm[1] : ''), p: p.title, h: hm ? stripTags(hm[2]) : '', t: stripTags(hm ? part.slice(hm[0].length) : part).slice(0, 4000) });
    });
  }
  fs.writeFileSync(path.join(dir, 'search.json'), JSON.stringify(index));
  return pages;
}

/* ---------------- 페이지 틀 ---------------- */
function head(title, desc, up) {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="theme-color" content="#f4f7f5" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0e1512" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="${up}assets/icon.svg">
  <link rel="apple-touch-icon" href="${up}assets/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hahmlet:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+KR:wght@400;500;600;700&display=swap">
  <link rel="stylesheet" href="${up}app/js/vendor/katex/katex.min.css">
  <link rel="stylesheet" href="${up}style.css">
</head>`;
}
/** 위 막대와 옆 메뉴 – 첫 화면·안내서·없는 주소가 함께 쓴다
 *  막대에는 이름과 메뉴 단추만 두고, 둘러보기·안내서 차례·바깥 링크는 단추를 눌러야 옆에서 나온다
 *  (current: 'guide' 면 안내서 쪽, currentSlug: 지금 장) */
function topBar(up, current, pages, currentSlug) {
  const home = up || './';
  const cur = (yes) => (yes ? ' aria-current="page"' : '');
  const groups = GROUPS.map((g) => {
    const items = (pages || []).filter((p) => p.group === g.name);
    if (!items.length) return '';
    return `
          <p class="drawer-sub">${esc(g.name)}</p>
          <ul>${items.map((p) => `<li><a href="${up}guide/${p.slug}.html"${cur(p.slug === currentSlug)}>${esc(p.title)}</a></li>`).join('')}</ul>`;
  }).join('');
  return `
  <a class="skip" href="#main">본문으로 건너뛰기</a>
  <header class="top">
    <div class="wrap top-inner">
      <a class="brand" href="${home}" aria-label="Fluorite 처음으로">
        <img src="${up}assets/icon.svg" alt="" width="28" height="28">
        <span>Fluorite</span>
      </a>
      <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-menu"><span class="menu-icon" aria-hidden="true"></span><span class="menu-label">메뉴</span></button>
    </div>
  </header>
  <div class="drawer-scrim" aria-hidden="true"></div>
  <nav class="drawer" id="site-menu" aria-label="사이트 메뉴">
    <div class="drawer-head">
      <span class="drawer-title">메뉴</span>
      <button class="drawer-close" type="button"><span class="sr">메뉴 닫기</span><span aria-hidden="true">×</span></button>
    </div>
    <div class="drawer-body">
      <section class="drawer-sec">
        <h2 class="drawer-h">둘러보기</h2>
        <ul>
          <li><a href="${home}">처음 화면</a></li>
          <li><a href="${up}#features">기능</a></li>
          <li><a href="${up}#download">다운로드</a></li>
          <li><a href="${up}#start">처음 시작하기</a></li>
          <li><a href="${up}#faq">자주 묻는 질문</a></li>
        </ul>
      </section>
      <section class="drawer-sec drawer-guide">
        <h2 class="drawer-h"><a href="${up}guide/"${cur(current === 'guide' && !currentSlug)}>안내서</a></h2>
        <p class="drawer-note">사용 설명서와 문법 사전</p>${groups}
      </section>
      <section class="drawer-sec">
        <ul class="drawer-out">
          <li><a href="${up}app/">웹 앱 열기</a></li>
          <li><a href="${REPO}/releases">변경 내역</a></li>
          <li><a href="${REPO}">GitHub</a></li>
        </ul>
      </section>
    </div>
  </nav>`;
}
function foot(up) {
  return `
  <footer class="foot">
    <div class="wrap foot-inner">
      <div class="foot-brand">
        <img src="${up}assets/icon.svg" alt="" width="22" height="22">
        <p>Fluorite 는 형광펜의 어원이 된 광물, 형석의 이름을 땄습니다.</p>
      </div>
      <nav class="foot-nav" aria-label="바닥글">
        <a href="${REPO}">소스 코드</a>
        <a href="${REPO}/releases">릴리스</a>
        <a href="${REPO}/issues">문제 신고</a>
        <a href="${up}app/">웹 앱</a>
      </nav>
      <p class="foot-legal">KaTeX, markdown-it, CodeMirror(MIT), python-hwpx 의 문서 틀(Apache-2.0)을 씁니다.</p>
    </div>
  </footer>`;
}
function sideNav(pages, currentSlug) {
  const groups = GROUPS.map((g) => {
    const items = pages.filter((p) => p.group === g.name).map((p) =>
      `<li><a href="${p.slug}.html"${p.slug === currentSlug ? ' aria-current="page"' : ''}>${esc(p.title)}</a></li>`).join('');
    return `<div class="g-group"><p class="g-group-name">${esc(g.name)}</p><ul>${items}</ul></div>`;
  }).join('');
  return `
    <aside class="g-side" aria-label="안내서 차례">
      <div class="g-search" role="search">
        <label class="sr" for="g-q">안내서에서 찾기</label>
        <input id="g-q" type="search" placeholder="안내서에서 찾기" autocomplete="off" spellcheck="false" aria-controls="g-results">
        <kbd class="g-search-key" aria-hidden="true">/</kbd>
        <div class="g-results" id="g-results" hidden></div>
      </div>
      <details class="g-toggle" open>
        <summary>차례</summary>
        <nav class="g-nav"><a class="g-home" href="./"${currentSlug ? '' : ' aria-current="page"'}>안내서 처음</a>${groups}</nav>
      </details>
    </aside>`;
}
function pageHtml(p, pages, prev, next) {
  const firstPara = stripTags((/<p>([\s\S]*?)<\/p>/.exec(p.html) || ['', ''])[1]).slice(0, 150);
  const toc = p.toc.length ? `
    <aside class="g-toc" aria-label="이 페이지에서">
      <p class="g-toc-title">이 페이지에서</p>
      <ul>${p.toc.map((t) => `<li><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ul>
    </aside>` : '<aside class="g-toc" aria-hidden="true"></aside>';
  const pager = `
        <nav class="g-pager" aria-label="앞뒤 장">
          ${prev ? `<a class="g-prev" href="${prev.slug}.html"><span>이전</span>${esc(prev.title)}</a>` : '<span></span>'}
          ${next ? `<a class="g-next" href="${next.slug}.html"><span>다음</span>${esc(next.title)}</a>` : '<span></span>'}
        </nav>`;
  return `${head(p.title + ' – Fluorite 안내서', firstPara || p.title, '../')}
<body class="is-guide">${topBar('../', 'guide', pages, p.slug)}
  <div class="wrap guide">${sideNav(pages, p.slug)}
    <main id="main" class="g-main">
      <article class="doc">
        <p class="g-crumb"><a href="./">안내서</a> <span aria-hidden="true">/</span> ${esc(p.group)}</p>
        <h1>${esc(p.title)}</h1>
${p.html}
      </article>${pager}
      <p class="g-edit"><a href="${REPO}/blob/main/${encodeURI(p.source)}">이 내용의 원문 보기</a> · 앱에서는 <kbd>Ctrl</kbd>+<kbd>P</kbd> → “사용 설명서 열기”로 같은 글을 엽니다.</p>
    </main>${toc}
  </div>${foot('../')}
  <script src="../nav.js"></script>
  <script src="guide.js"></script>
</body>
</html>
`;
}
function indexHtml(pages) {
  const groups = GROUPS.map((g) => {
    const items = pages.filter((p) => p.group === g.name);
    return `
        <section class="gi-group">
          <h2>${esc(g.name)}</h2>
          <p>${esc(g.blurb)}</p>
          <ul>${items.map((p) => `<li><a href="${p.slug}.html">${esc(p.title)}</a>${p.toc.length ? `<span>${esc(p.toc.slice(0, 3).map((t) => t.text.replace(/^\d+-\d+\.\s*/, '')).join(', '))}${p.toc.length > 3 ? ' 등' : ''}</span>` : ''}</li>`).join('')}</ul>
        </section>`;
  }).join('');
  return `${head('안내서 – Fluorite', 'Fluorite 사용 설명서와 문법 사전. 마크다운과 LaTeX 수식이 처음인 분을 위한 안내.', '../')}
<body class="is-guide">${topBar('../', 'guide', pages, '')}
  <div class="wrap guide">${sideNav(pages, '')}
    <main id="main" class="g-main gi">
      <article class="doc">
        <h1>Fluorite 안내서</h1>
        <p class="gi-lede">마크다운도 LaTeX 도 처음인 분을 위해 썼습니다. 처음부터 차례로 읽어도 되고, 필요한 장만 골라 읽어도 됩니다. 앱 안에서도 <kbd>Ctrl</kbd>+<kbd>P</kbd> → “사용 설명서 열기”로 같은 글을 봅니다.</p>
        <p class="gi-start"><a class="btn btn-primary" href="${pages[0].slug}.html">처음부터 읽기</a> <a class="btn btn-quiet" href="markdown.html">마크다운 첫걸음</a></p>
      </article>
      <div class="gi-groups">${groups}
      </div>
    </main>
    <aside class="g-toc" aria-hidden="true"></aside>
  </div>${foot('../')}
  <script src="../nav.js"></script>
  <script src="guide.js"></script>
</body>
</html>
`;
}

module.exports = { build, topBar, foot, head };
if (require.main === module) {
  const out = path.join(root, process.argv[2] || 'dist/pages');
  const pages = build(out);
  console.log('안내서 ' + pages.length + '쪽 → ' + path.relative(root, path.join(out, 'guide')) + '/');
}
