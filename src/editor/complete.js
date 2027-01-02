// Fluorite 자동완성 – [[링크]], ![[임베드]], #태그, > [!콜아웃], ```언어, 수식 \명령
import { snippetCompletion, pickedCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';

// 커서 위치가 코드 안인지 / 수식 안인지
function nodeChain(state, pos) {
  const names = [];
  for (let n = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) names.push(n.name);
  return names;
}
const inCode = (state, pos) => nodeChain(state, pos).some((n) => n === 'FencedCode' || n === 'InlineCode' || n === 'CodeBlock' || n === 'CodeText');
function inMath(state, pos) {
  if (nodeChain(state, pos).some((n) => n === 'InlineMath' || n === 'DisplayMath' || n === 'MathBlock')) return true;
  // 아직 닫히지 않은 $…  (쓰는 중)
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from).replace(/\\\$/g, '');
  return (before.match(/\$/g) || []).length % 2 === 1;
}

// 고른 글을 넣고 커서를 닫는 괄호(]] · }) 뒤로 – 괄호가 이미 있으면(자동으로 닫힘) 덮지 않고 건너뛴다
//  (그냥 label 만 넣으면 커서가 ]] 앞에 남아, 이어 쓰는 글이 링크 안으로 들어간다)
function insertClosed(text, close, closed) {
  return (view, completion, from, to) => {
    const insert = text + (closed ? '' : close);
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + text.length + close.length },
      annotations: pickedCompletion.of(completion),
      userEvent: 'input.complete'
    });
  };
}

// 점수 순으로 거른다 (opts.fuzzy: 한글 초성까지 맞추는 앱의 검색 함수)
function rank(fuzzy, query, items, key = (x) => x.label) {
  if (!query) return items.map((x, i) => Object.assign({ boost: -i / 1000 }, x));
  const out = [];
  for (const it of items) {
    const m = fuzzy(query, key(it));
    if (m) out.push(Object.assign({}, it, { boost: Math.max(-99, Math.min(99, m.score / 2)) }));
  }
  return out;
}

const CALLOUT_TYPES = [
  ['note', '메모'], ['info', '정보'], ['tip', '팁'], ['success', '성공'], ['question', '질문'], ['warning', '주의'],
  ['danger', '위험'], ['failure', '실패'], ['bug', '버그'], ['example', '예시'], ['quote', '인용'], ['abstract', '요약'], ['todo', '할 일']
];

// 자주 쓰는 LaTeX 명령 (${} 는 Tab 으로 옮겨 다니는 입력 칸)
const LATEX = [
  ['\\frac{${분자}}{${분모}}', '\\frac', '분수'], ['\\sqrt{${}}', '\\sqrt', '제곱근'], ['\\sqrt[${n}]{${}}', '\\sqrt[n]', 'n제곱근'],
  ['\\sum_{${i=1}}^{${n}}', '\\sum', '합'], ['\\prod_{${i=1}}^{${n}}', '\\prod', '곱'], ['\\int_{${a}}^{${b}}', '\\int', '적분'],
  ['\\lim_{${x \\to 0}}', '\\lim', '극한'], ['\\vec{${}}', '\\vec', '벡터'], ['\\overline{${}}', '\\overline', '윗줄'],
  ['\\hat{${}}', '\\hat', '모자'], ['\\mathrm{${}}', '\\mathrm', '로만체'], ['\\text{${}}', '\\text', '글자'],
  ['\\left( ${} \\right)', '\\left(', '큰 괄호'], ['\\begin{pmatrix}\n${} \\\\\n\\end{pmatrix}', '\\pmatrix', '행렬'],
  ['\\begin{cases}\n${} \\\\\n\\end{cases}', '\\cases', '경우'], ['\\begin{aligned}\n${} \\\\\n\\end{aligned}', '\\aligned', '정렬'],
  ['\\ce{${}}', '\\ce', '화학식'], ['\\pu{${}}', '\\pu', '단위']
];
const LATEX_SYMBOLS = ('alpha beta gamma delta epsilon varepsilon zeta eta theta lambda mu nu xi pi rho sigma tau phi varphi chi psi omega ' +
  'Gamma Delta Theta Lambda Pi Sigma Phi Psi Omega infty partial nabla pm mp times div cdot leq geq neq approx equiv sim propto ' +
  'to rightarrow leftarrow Rightarrow Leftrightarrow mapsto in notin subset subseteq cup cap emptyset forall exists neg land lor ' +
  'angle perp parallel degree circ cdots ldots log ln sin cos tan exp max min quad qquad').split(' ');

export function fluoriteCompletions(o) {
  const fuzzy = o.fuzzy || ((q, t) => (t.toLowerCase().includes(q.toLowerCase()) ? { score: 1 } : null));

  // [[노트]], [[노트#제목]], [[노트#^블록]], ![[그림.png]]
  function links(ctx) {
    const m = ctx.matchBefore(/!?\[\[[^\[\]\n]*$/);
    if (!m || inCode(ctx.state, ctx.pos)) return null;
    const embed = m.text.startsWith('!');
    const start = m.from + (embed ? 3 : 2);
    const inner = ctx.state.sliceDoc(start, ctx.pos);
    if (inner.includes('|')) return null;
    const closed = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2) === ']]';
    const done = (t) => insertClosed(t, ']]', closed);
    const hash = inner.indexOf('#');
    if (hash >= 0) {
      const note = inner.slice(0, hash);
      const rest = inner.slice(hash + 1);
      if (rest.startsWith('^')) {
        const blocks = o.noteBlocks(note).map((b) => ({ label: b.id, detail: b.text, apply: done(b.id), type: 'constant', flIcon: 'list' }));
        return { from: start + hash + 2, options: rank(fuzzy, rest.slice(1), blocks), filter: false };
      }
      const heads = o.noteHeadings(note).map((h) => ({ label: h.text, detail: 'H' + h.level, apply: done(h.text), type: 'property', flIcon: 'hash' }));
      return { from: start + hash + 1, options: rank(fuzzy, rest, heads), filter: false };
    }
    if (!ctx.explicit && !inner && m.text.length < 2) return null;
    const targets = o.linkTargets(embed).map((t) => ({
      label: t.label, detail: t.detail || '', type: t.type || 'text', apply: done(t.label),
      flIcon: t.type === 'variable' ? (/\.pdf$/i.test(t.label) ? 'pdf' : /\.(mp3|wav|ogg|m4a|mp4|webm|mov)$/i.test(t.label) ? 'file' : 'image') : /^별칭/.test(t.detail || '') ? 'link' : 'file'
    }));
    const opts = rank(fuzzy, inner, targets);
    if (inner.trim() && !/^[ㄱ-ㅎ\s]+$/.test(inner) && !targets.some((t) => t.label.toLowerCase() === inner.trim().toLowerCase())) {
      opts.push({ label: inner.trim(), detail: '새 노트 만들기', apply: done(inner.trim()), boost: -99, type: 'keyword', flIcon: 'file-plus' });
    }
    return { from: start, options: opts, filter: false };
  }

  // #태그
  function tags(ctx) {
    const m = ctx.matchBefore(/(?:^|[\s(])#[\p{L}\p{N}_\/-]+$/u);
    if (!m || inCode(ctx.state, ctx.pos) || inMath(ctx.state, ctx.pos)) return null;
    const hashAt = m.from + m.text.indexOf('#');
    const query = ctx.state.sliceDoc(hashAt + 1, ctx.pos);
    if (/^\d+$/.test(query)) return null;
    const list = o.tags().map(([tag, n]) => ({ label: tag, detail: n + '개 노트', type: 'keyword', flIcon: 'hash' }));
    const opts = rank(fuzzy, query, list).filter((x) => x.label !== query);
    return opts.length ? { from: hashAt + 1, options: opts, filter: false } : null;
  }

  // > [!콜아웃 종류]
  function callouts(ctx) {
    const m = ctx.matchBefore(/^\s{0,3}(?:>\s?)+\[![\p{L}\w-]*$/u);
    if (!m) return null;
    const at = m.from + m.text.lastIndexOf('[!') + 2;
    const closed = ctx.state.sliceDoc(ctx.pos, ctx.pos + 1) === ']';
    const typed = m.text.slice(m.text.lastIndexOf('[!') + 2);
    const korean = /[^\x00-\x7f]/.test(typed);       // 한글로 치면 한글 이름으로 고른다 ([!주 → warning)
    return {
      from: at,
      options: CALLOUT_TYPES.map(([type, ko], i) => ({
        label: korean ? ko : type, detail: korean ? type : ko, type: 'enum', flIcon: 'callout', boost: -i,
        // 이미 닫힌 ] 가 있으면 덮어쓰고 커서를 제목 자리로
        apply: (view, c, from, to) => {
          const end = closed ? to + 1 : to;
          view.dispatch({ changes: { from, to: end, insert: type + '] ' }, selection: { anchor: from + type.length + 2 } });
        }
      })),
      validFor: korean ? /^[\p{L}\s-]*$/u : /^[\w-]*$/
    };
  }

  // ```언어 – 편집기가 실제로 알아보는 이름만 띄운다 (보일 이름 → findLanguage 로 다시 찾아 같은 언어인지 확인)
  const findLang = o.findLanguage || (() => true);
  // 특수 블록은 하는 일에 맞는 아이콘, 언어는 모두 코드 아이콘 (앱의 선 아이콘)
  const SPECIAL_BLOCKS = [
    ['graph', '함수 그래프', 'chart'], ['mermaid', '다이어그램 (Mermaid)', 'graph'], ['timetable', '시간표', 'calendar'], ['text', '글자 그대로 (색 없음)', 'type']
  ];
  // ```ja → javascript 처럼 자주 쓰는 언어가 jade 같은 드문 언어보다 먼저
  const COMMON_LANGS = ['python', 'javascript', 'typescript', 'java', 'c', 'cpp', 'c#', 'go', 'rust', 'kotlin', 'swift', 'html', 'css', 'json', 'yaml', 'sql', 'shell', 'bash', 'latex', 'markdown', 'r', 'ruby', 'php', 'matlab', 'xml', 'jsx', 'tsx'];
  const BLOCK_ICON = Object.fromEntries(SPECIAL_BLOCKS.map((b) => [b[0], b[2]]));
  const langOptions = SPECIAL_BLOCKS.map(([label, detail, flIcon]) => ({ label, detail, type: 'keyword', boost: 1, flIcon }));
  const seen = new Set(langOptions.map((x) => x.label));
  for (const d of languages) {
    // 이름이 짧고 다시 찾았을 때 같은 언어가 나오는 것을 고른다 (mssql 처럼 SQL 로 바뀌는 이름은 빼고 다른 별명을 쓴다)
    // 언어 자신의 이름(javascript · json · html)을 먼저 – 별명 목록의 첫째(ecmascript · json5 · xhtml)를 쓰면 ```js 로 찾을 수 없다
    const cands = [d.name].concat(d.alias).map((n) => n.toLowerCase().replace(/\s+/g, '')).filter((n) => /^[\w+#.-]+$/.test(n));
    const name = cands.find((n) => findLang(n) === d || findLang(n) === true);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    langOptions.push({ label: name, detail: d.name, type: 'type', flIcon: 'code', boost: COMMON_LANGS.includes(name) ? 0 : -1 });
  }
  // 자주 쓰는 짧은 이름도 따로 (```js → javascript 보다 jsx · json 이 먼저 맞는 것을 막는다)
  for (const [short, full] of [['js', 'JavaScript'], ['ts', 'TypeScript'], ['md', 'Markdown'], ['sh', 'Shell'], ['yml', 'YAML'], ['cpp', 'C++'], ['tex', 'LaTeX']]) {
    const d = languages.find((x) => x.name === full);
    if (d && !seen.has(short) && (findLang(short) === d || findLang(short) === true)) { seen.add(short); langOptions.push({ label: short, detail: d.name, type: 'type', flIcon: 'code' }); }
  }
  // 한글 이름으로 치면 (```그래, ```시간) 특수 블록을 한글 이름으로
  const KO_BLOCKS = [['그래프', 'graph'], ['시간표', 'timetable'], ['다이어그램', 'mermaid']];
  const KO_NAMES = { graph: 1, timetable: 1 };     // 보기 화면이 한글 이름으로도 알아보는 블록 (```다이어그램 은 모른다 → mermaid 로 넣는다)
  function openFence(doc, lineNo) {
    let open = null;
    for (let i = 1; i < lineNo; i++) {
      const f = /^\s*(?:>\s?)*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(`{3,}|~{3,})(.*)$/.exec(doc.line(i).text);
      if (!f) continue;
      if (!open) open = f[1];
      else if (f[1][0] === open[0] && f[1].length >= open.length && !f[2].trim()) open = null;
    }
    return !!open;
  }
  function codeLang(ctx) {
    // 인용문·콜아웃(> ```), 목록 항목(- ```) 안의 코드 블록도
    const m = ctx.matchBefore(/^\s*(?:>\s?)*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(?:`{3,}|~{3,})[\p{L}\w+#.-]*$/u);
    if (!m) return null;
    const fence = /(?:`{3,}|~{3,})/.exec(m.text);
    const at = m.from + fence.index + fence[0].length;
    // 닫는 펜스 줄(이미 열린 코드 블록 안)에서는 띄우지 않는다 – 구문 트리는 치는 중에 아직 덜 읽혔을 수 있어 위쪽 줄의 펜스를 센다
    const line = ctx.state.doc.lineAt(ctx.pos);
    if (openFence(ctx.state.doc, line.number)) return null;
    const typed = ctx.state.sliceDoc(at, ctx.pos);
    if (/[^\x00-\x7f]/.test(typed)) {
      return { from: at, options: KO_BLOCKS.map(([ko, en]) => ({ label: ko, detail: en, type: 'keyword', flIcon: BLOCK_ICON[en], apply: KO_NAMES[en] ? ko : en })), validFor: /^[\p{L}]*$/u };
    }
    return { from: at, options: langOptions, validFor: /^[\w+#.-]*$/ };
  }

  // 수식 안의 \명령
  const latexOptions = LATEX.map(([tpl, label, ko]) => snippetCompletion(tpl.replace(/\$\{([^}]*)\}/g, (s, p) => '${' + p + '}'), { label, detail: ko, type: 'function', flIcon: 'sigma' }))
    .concat(LATEX_SYMBOLS.map((s) => ({ label: '\\' + s, type: 'constant', flIcon: 'sigma' })));
  function latex(ctx) {
    const m = ctx.matchBefore(/\\[A-Za-z]*$/);
    if (!m || !inMath(ctx.state, ctx.pos)) return null;
    return { from: m.from, options: latexOptions, validFor: /^\\[A-Za-z]*$/ };
  }

  // =={색}
  const HL = [['red', '빨강'], ['orange', '주황'], ['yellow', '노랑'], ['green', '초록'], ['cyan', '청록'], ['blue', '파랑'], ['purple', '보라'], ['pink', '분홍'], ['gray', '회색']];
  function hlColor(ctx) {
    const m = ctx.matchBefore(/==\{[^{}\s]*$/);
    if (!m || inCode(ctx.state, ctx.pos)) return null;
    const closed = ctx.state.sliceDoc(ctx.pos, ctx.pos + 1) === '}';
    return {
      from: m.from + 3,
      options: HL.map(([c, ko], i) => ({ label: c, detail: ko, type: 'constant', flColor: c, boost: -i, apply: insertClosed(c, '}', closed) })),
      validFor: /^[^{}\s]*$/
    };
  }

  // / 명령 (Obsidian 의 슬래시 명령) – 줄 처음이나 띄어쓰기 뒤에서 / 를 치면 명령 목록
  function slash(ctx) {
    if (!o.slashCommands || o.slash === false) return null;
    const m = ctx.matchBefore(/(?:^|[\s(])\/(?:[^\s\/][^\/]{0,24})?$/);
    if (!m || inCode(ctx.state, ctx.pos) || inMath(ctx.state, ctx.pos) || nodeChain(ctx.state, ctx.pos).includes('Frontmatter')) return null;
    const at = m.from + m.text.lastIndexOf('/');
    const query = ctx.state.sliceDoc(at + 1, ctx.pos);
    const list = o.slashCommands().map((c) => ({
      label: c.name, detail: c.group, type: 'function', flIcon: c.icon || 'command', kw: (c.keywords || '') + ' ' + c.id,
      apply: (view, comp, from, to) => {
        view.dispatch({ changes: { from: at, to, insert: '' }, selection: { anchor: at } });
        o.runCommand(c.id);
      }
    }));
    const q = query.trim().toLowerCase();
    // “/할 일” “/제목 2” 처럼 띄어 쓴 이름도 – 대신 이름에 그대로 들어 있을 때만 (“/ 로 나누면” 같은 보통 글에서 목록이 남아 Enter 를 가로채지 않게)
    const tight = (t) => t.toLowerCase().replace(/\s+/g, '');
    const fits = /\s/.test(query) ? list.filter((x) => tight(x.label).includes(tight(q))) : null;
    if (fits) {
      const opts = fits.map((x, i) => Object.assign(x, { score: (tight(x.label).startsWith(tight(q)) ? 1000 : 0) - i })).sort((a, z) => z.score - a.score);
      return opts.length ? { from: at + 1, options: opts, filter: false } : null;
    }
    // 이름이 친 글자로 시작하면 맨 앞, 낱말로 들어 있으면 그다음 (filter: false 이면 편집기가 준 순서 그대로 보이므로 직접 정렬)
    // 이름에 없으면 찾는 말(체크박스 · 구분선 …)로
    const words = o.byWords || ((a, t) => (t.includes(a) ? 0 : null));
    const fit = (x) => { const m = fuzzy(query, x.label), k = m && m.score > 60 ? null : words(query, x.kw); return m || k != null ? Math.max(m ? m.score : -99, k == null ? -99 : k) : null; };
    const opts = (q ? list.map((x) => Object.assign(x, { fit: fit(x) })).filter((x) => x.fit != null) : list).map((x, i) => {
      const l = x.label.toLowerCase();
      const bonus = !q ? 0 : l.startsWith(q) ? 1000 : (' ' + l).includes(' ' + q) ? 500 : 0;
      return Object.assign(x, { score: bonus + (x.fit || 0) - i / 1000 });
    }).sort((a, z) => z.score - a.score);
    return opts.length ? { from: at + 1, options: opts, filter: false } : null;
  }

  return [links, tags, callouts, codeLang, latex, hlColor, slash];
}
