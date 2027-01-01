// 표 편집 도구 – 커서가 표 안에 있으면 표 위에 작은 도구 막대를 띄우고,
// 행·열 넣기·지우기·옮기기, 열 정렬, 칸 너비 맞추기를 마크다운 원문에 그대로 반영한다.
import { WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

const DELIM_CELL = /^\s*:?-+:?\s*$/;

// 한 줄 → { prefix(인용 기호), cells[], pos[] (칸 경계 | 의 문서 위치) }
//   `코드`·$수식$ 안의 | 와 \| 는 칸 나눔이 아니다. 바깥 | 는 없어도 된다
export function splitRow(text, from) {
  const pm = /^(\s{0,3}(?:>[ \t]?)*)/.exec(text);
  const prefix = pm[0];
  const bars = [];
  let code = false, math = false;
  for (let i = prefix.length; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '`' && !math) code = !code;
    else if (c === '$' && !code) {
      if (!math && text[i + 1] && !/[\s$]/.test(text[i + 1]) && text.indexOf('$', i + 1) > 0) math = true;
      else if (math && !/\s/.test(text[i - 1])) math = false;
    } else if (c === '|' && !code && !math) bars.push(i);
  }
  const body = text.slice(prefix.length);
  const lead = /^\s*\|/.test(body), trail = /\|\s*$/.test(body);
  const cuts = [lead ? bars[0] : prefix.length - 1].concat(bars.slice(lead ? 1 : 0, trail ? bars.length - 1 : bars.length), [trail ? bars[bars.length - 1] : text.length]);
  const cells = [];
  for (let k = 0; k + 1 < cuts.length; k++) cells.push(text.slice(cuts[k] + 1, cuts[k + 1]).trim());
  return { prefix, cells, cuts: cuts.map((c) => from + c) };
}

/** pos 가 표 안이면 표 모양을 돌려준다 (아니면 null) */
export function tableAt(state, pos) {
  let node = syntaxTree(state).resolveInner(pos, -1);
  while (node && node.name !== 'Table') node = node.parent;
  if (!node) {
    node = syntaxTree(state).resolveInner(pos, 1);
    while (node && node.name !== 'Table') node = node.parent;
  }
  if (!node) return null;
  const doc = state.doc;
  const first = doc.lineAt(node.from), last = doc.lineAt(node.to);
  const rows = [];
  let delim = -1;
  for (let l = first.number; l <= last.number; l++) {
    const line = doc.line(l);
    const r = splitRow(line.text, line.from);
    if (delim < 0 && r.cells.length && r.cells.every((c) => DELIM_CELL.test(c))) delim = rows.length;
    rows.push(r);
  }
  if (delim !== 1) return null;
  const cols = Math.max(...rows.map((r) => r.cells.length));
  const align = rows[1].cells.map((c) => (/^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : /^:-+$/.test(c) ? 'left' : ''));
  // 커서가 있는 행·칸
  const curLine = doc.lineAt(pos);
  let row = curLine.number - first.number, col = 0;
  const cur = rows[row];
  if (cur) { col = cur.cuts.filter((c, k) => k > 0 && c < pos).length; col = Math.min(col, cols - 1); }
  return {
    from: first.from, to: last.to, prefix: rows[0].prefix,
    header: rows[0].cells, align, body: rows.slice(2).map((r) => r.cells), row, col, cols
  };
}

// 글자 폭 (한글·한자는 두 칸)
function width(s) {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1;
  return w;
}
/** 표 모양 → 마크다운 (칸 너비를 맞춘다). 돌려주는 값: { text, cellPos(row, col) } */
export function formatTable(t) {
  const cols = t.cols;
  const fit = (r) => { const out = r.slice(0, cols); while (out.length < cols) out.push(''); return out; };
  const header = fit(t.header), body = t.body.map(fit), align = fit(t.align);
  const w = [];
  for (let c = 0; c < cols; c++) w[c] = Math.max(3, width(header[c]), ...body.map((r) => width(r[c])));
  const pad = (s, c) => {
    const n = w[c] - width(s), a = align[c];
    if (a === 'right') return ' '.repeat(n) + s;
    if (a === 'center') return ' '.repeat(Math.floor(n / 2)) + s + ' '.repeat(Math.ceil(n / 2));
    return s + ' '.repeat(n);
  };
  const line = (cells) => t.prefix + '| ' + cells.map(pad).join(' | ') + ' |';
  const dl = t.prefix + '| ' + align.map((a, c) => {
    const n = w[c];
    if (a === 'center') return ':' + '-'.repeat(n - 2) + ':';
    if (a === 'right') return '-'.repeat(n - 1) + ':';
    if (a === 'left') return ':' + '-'.repeat(n - 1);
    return '-'.repeat(n);
  }).join(' | ') + ' |';
  const lines = [line(header), dl].concat(body.map(line));
  const text = lines.join('\n');
  // row: 0 = 머리 행, 1 = 구분 줄, 2… = 몸통 행
  const cellPos = (row, col) => {
    let off = 0;
    for (let r = 0; r < row && r < lines.length; r++) off += lines[r].length + 1;
    const cells = row === 0 ? header : row === 1 ? null : body[row - 2];
    let p = off + t.prefix.length + 2;
    if (!cells) return p;
    for (let c = 0; c < col; c++) p += w[c] + 3;
    const s = cells[col] || '', n = w[col] - width(s), a = align[col];
    return p + (a === 'right' ? n : a === 'center' ? Math.floor(n / 2) : 0);
  };
  return { text, cellPos };
}

/** pos 의 표를 fn(t) 으로 고쳐 정리된 원문으로 바꾼다. fn 이 false 를 돌려주면 그대로 둔다 */
export function editTable(view, pos, fn) {
  const t = tableAt(view.state, pos);
  if (!t) return false;
  if (fn(t) === false) return false;
  const f = formatTable(t);
  if (view.state.sliceDoc(t.from, t.to) === f.text) return true;
  // 커서가 표 안(원문으로 고치는 중)이면 그 칸에 그대로 둔다
  const head = view.state.selection.main.head, here = head > t.from && head <= t.to ? tableAt(view.state, head) : null;
  const last = t.body.length + 1, at = here && t.from + f.cellPos(here.row === 1 ? 0 : Math.min(here.row, last === 1 ? 0 : last), Math.min(here.col, t.cols - 1));
  view.dispatch({ changes: { from: t.from, to: t.to, insert: f.text }, selection: here ? { anchor: Math.min(at, t.from + f.text.length) } : undefined, userEvent: 'input.table' });
  return true;
}

/** 표 편집 – op: rowAbove rowBelow colLeft colRight delRow delCol rowUp rowDown colPrev colNext alignLeft alignCenter alignRight format */
export function tableOp(view, op) {
  const state = view.state;
  const t = tableAt(state, state.selection.main.head);
  if (!t) return false;
  if (op === 'done') {
    // 커서를 표 다음 줄로 – 다시 격자로 보인다
    const pos = t.to < state.doc.length ? t.to + 1 : t.to;
    view.dispatch({ changes: t.to < state.doc.length ? undefined : { from: t.to, insert: '\n' }, selection: { anchor: t.to < state.doc.length ? pos : t.to + 1 }, scrollIntoView: true });
    view.focus();
    return true;
  }
  let { row, col } = t;
  if (row === 1) row = t.body.length ? 2 : 0;              // 구분 줄에 있으면 첫 몸통 행처럼
  const bi = row - 2;                                      // 몸통 행 번호 (머리 행이면 -1)
  const empty = () => Array.from({ length: t.cols }, () => '');
  switch (op) {
    case 'rowAbove':
      if (bi < 0) return false;
      t.body.splice(bi, 0, empty());
      break;
    case 'rowBelow':
      t.body.splice(bi + 1, 0, empty()); row = bi + 3;
      break;
    case 'delRow':
      if (bi < 0) return false;
      t.body.splice(bi, 1); row = Math.min(row, t.body.length + 1); if (row < 2) row = 0;
      break;
    case 'rowUp':
      if (bi < 1) return false;
      [t.body[bi - 1], t.body[bi]] = [t.body[bi], t.body[bi - 1]]; row--;
      break;
    case 'rowDown':
      if (bi < 0 || bi >= t.body.length - 1) return false;
      [t.body[bi + 1], t.body[bi]] = [t.body[bi], t.body[bi + 1]]; row++;
      break;
    case 'colLeft': case 'colRight': {
      const at = op === 'colLeft' ? col : col + 1;
      for (const r of [t.header, t.align].concat(t.body)) { while (r.length < t.cols) r.push(''); r.splice(at, 0, ''); }
      t.header[at] = '열 ' + (t.cols + 1);
      t.cols++; col = at;
      break;
    }
    case 'delCol':
      if (t.cols <= 1) return false;
      for (const r of [t.header, t.align].concat(t.body)) r.splice(col, 1);
      t.cols--; col = Math.min(col, t.cols - 1);
      break;
    case 'colPrev': case 'colNext': {
      const to = op === 'colPrev' ? col - 1 : col + 1;
      if (to < 0 || to >= t.cols) return false;
      for (const r of [t.header, t.align].concat(t.body)) { while (r.length < t.cols) r.push(''); [r[col], r[to]] = [r[to], r[col]]; }
      col = to;
      break;
    }
    case 'alignLeft': case 'alignCenter': case 'alignRight': {
      const a = op.slice(5).toLowerCase();
      while (t.align.length < t.cols) t.align.push('');
      t.align[col] = t.align[col] === a ? '' : a;
      break;
    }
    case 'format': break;
    default: return false;
  }
  const f = formatTable(t);
  const at = t.from + f.cellPos(row, col);
  view.dispatch({ changes: { from: t.from, to: t.to, insert: f.text }, selection: { anchor: Math.min(at, t.from + f.text.length) }, scrollIntoView: true, userEvent: 'input.table' });
  view.focus();
  return true;
}

// 도구 막대 단추: [op, 글, 설명]
const TOOLS = [
  ['rowAbove', '↥ 행', '위에 행 넣기'], ['rowBelow', '↧ 행', '아래에 행 넣기'], ['delRow', '✕ 행', '이 행 지우기'],
  ['|'],
  ['colLeft', '↤ 열', '왼쪽에 열 넣기'], ['colRight', '↦ 열', '오른쪽에 열 넣기'], ['delCol', '✕ 열', '이 열 지우기'],
  ['|'],
  ['rowUp', '▲', '행을 위로'], ['rowDown', '▼', '행을 아래로'], ['colPrev', '◀', '열을 왼쪽으로'], ['colNext', '▶', '열을 오른쪽으로'],
  ['|'],
  ['alignLeft', '왼', '열 왼쪽 정렬'], ['alignCenter', '가운데', '열 가운데 정렬'], ['alignRight', '오른', '열 오른쪽 정렬'],
  ['|'],
  ['format', '정리', '칸 너비 맞추기'],
  ['|'],
  ['done', '완료', '표로 보기 (커서를 표 아래로)']
];
export class TableToolbar extends WidgetType {
  eq() { return true; }
  toDOM(view) {
    const bar = document.createElement('div');
    bar.className = 'cm-fl-table-tools';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '표 편집');
    for (const [op, label, title] of TOOLS) {
      if (op === '|') { const s = document.createElement('span'); s.className = 'cm-fl-table-tools-sep'; bar.appendChild(s); continue; }
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.dataset.op = op;
      // 누를 때 커서가 표 밖으로 나가지 않게
      b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); tableOp(view, op); });
      bar.appendChild(b);
    }
    return bar;
  }
  ignoreEvent() { return true; }
}
