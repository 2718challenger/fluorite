// 평소 글쇠 다듬기 – 코드 · 수식 블록의 Enter, 들여쓰기(Tab), 줄 옮기기(Alt+↑↓) · 복사 · 지우기와 목록 번호, 줄 잇기(Delete · Backspace)
import { EditorView } from '@codemirror/view';
import { EditorSelection, Compartment } from '@codemirror/state';
import { syntaxTree, indentUnit } from '@codemirror/language';
import { insertNewlineContinueMarkup, deleteMarkupBackward } from '@codemirror/lang-markdown';
import { completionStatus } from '@codemirror/autocomplete';
import { copyLineUp, copyLineDown, insertNewlineAndIndent } from '@codemirror/commands';
import { QUOTE, cols, partsOf, itemOf, leadOf, reindent, shiftItems, moveRows, renumber, around } from './list-lines.js';
import { lazyUnder } from './block-edge.js';

// pos 를 감싼 블록 (이름이 names 가운데 하나인 것)
function blockAt(state, pos, names) {
  for (const side of [-1, 1]) for (let n = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) if (names.includes(n.name)) return n;
  return null;
}
const RAW = ['FencedCode', 'CodeBlock', 'MathBlock', 'Frontmatter', 'FlCommentBlock', 'HTMLBlock', 'Table'];        // 목록 · 인용으로 읽지 않는 곳
/** 목록 글쇠가 나서지 않을 곳인가 (코드 안의 “- ” 는 목록이 아니다) */
export const inRaw = (state, pos) => !!blockAt(state, pos, RAW);
const single = (state) => state.selection.ranges.length === 1;
const picking = (state) => completionStatus(state) === 'active';

/* ------------------------------------------------------------------
 * 들여쓰기 단위 – 그 코드 · 그 줄이 쓰는 대로 (공백 4칸 코드에 탭이 섞이면 Python 은 TabError 로 돌지 않는다)
 * ------------------------------------------------------------------ */
const UNIT = [[/^(?:py|py3|python|python3|ipython|sage)$/i, '    '], [/^(?:ya?ml)$/i, '  ']];        // 아직 들여 쓴 줄이 없을 때의 관례
function codeUnit(doc, block) {
  const first = doc.lineAt(block.from), last = doc.lineAt(block.to).number, open = partsOf(first.text);
  let min = 0;
  for (let i = first.number + 1; i <= last && i - first.number < 400; i++) {
    const p = partsOf(doc.line(i).text);
    if (!p.body) continue;
    const ws = p.ws.startsWith(open.ws) ? p.ws.slice(open.ws.length) : p.ws;          // 목록 안의 코드면 목록 몫의 들여쓰기는 뺀다
    if (ws.includes('\t')) return '\t';
    const n = ws.length;
    if (n > 1 && (!min || n < min)) min = n;
  }
  if (min) return ' '.repeat(min <= 8 ? min : 4);
  const info = /^(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(?:`{3,}|~{3,})[ \t]*([^\s`{]*)/.exec(open.body), known = info && UNIT.find(([re]) => re.test(info[1]));
  return known ? known[1] : null;
}
/** pos 에서 한 단계 들여쓰기로 넣을 글자 */
export function unitAt(state, pos = state.selection.main.head) {
  const base = state.facet(indentUnit), block = blockAt(state, pos, ['FencedCode']);
  if (block) return codeUnit(state.doc, block) || base;
  const { ws } = partsOf(state.doc.lineAt(pos).text);
  if (ws.includes('\t')) return '\t';
  return base === '\t' && ws.length > 1 ? (ws.length % 4 ? '  ' : '    ') : base;
}
/** 편집기의 글쇠(Enter · Backspace)를 그 자리의 단위로 부를 때 쓰는 자리 – 설정은 그대로 두고, 단위만 바꾼 상태에서 셈한 결과를 옮겨 온다 */
export const unitSlot = new Compartment();
const inUnit = (state) => { const u = unitAt(state); return u === state.facet(indentUnit) ? state : state.update({ effects: unitSlot.reconfigure(indentUnit.of(u)) }).state; };
function borrow(state, ...commands) {
  let tr = null; const st = inUnit(state);
  for (const c of commands) if (c({ state: st, dispatch: (t) => { tr = t; } }) && tr) return tr;
  return null;
}
const pass = (view, tr, userEvent) => { view.dispatch({ changes: tr.changes, selection: tr.newSelection, scrollIntoView: true, userEvent }); return true; };

/* ------------------------------------------------------------------
 * Enter
 * ------------------------------------------------------------------ */
const FENCE = /^(?:[ ]{0,3}>[ ]?)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}(?=[^`]*$)|~{3,})(.*)$/;
// [a, z] 줄을 읽었을 때 열린 채로 남는 울타리와, 코드 밖의 $$ 개수
function scanFences(doc, a, z) {
  let open = '', maths = 0;
  for (let i = a; i <= z; i++) {
    const text = doc.line(i).text, m = FENCE.exec(text);
    if (open) { if (m && !m[2].trim() && m[1][0] === open[0] && m[1].length >= open.length) open = ''; continue; }
    if (m) { open = m[1]; continue; }
    for (const t of text.match(/\\.|\$\$/g) || []) if (t === '$$') maths++;
  }
  return { open, maths };
}
/**
 * 코드 · 수식 블록에서 Enter. 콜아웃 · 인용 안이면 > 를, 목록 안이면 항목 글 자리를 이어 간다 (CodeMirror 는 둘 다 잃어 블록이 거기서 끊긴다).
 * 여는 ``` · $$ 줄에서 누르면 닫는 줄도 같이 넣는다 (close) – 닫는 줄이 없으면 그 아래 글이 모두 코드 · 수식이 되어 버린다
 */
export const blockEnter = (close) => (view) => {
  const { state } = view, { doc } = state, sel = state.selection.main;
  if (!single(state) || picking(state)) return false;
  const line = doc.lineAt(sel.from), block = blockAt(state, sel.from, ['FencedCode', 'MathBlock']);
  if (!block || sel.from === line.from) return false;
  const code = block.name === 'FencedCode', { quote } = partsOf(line.text), rest = line.text.slice(quote.length), before = doc.sliceString(line.from + quote.length, sel.from);
  const list = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)+/.exec(rest);
  if (doc.lineAt(block.from).number === line.number) {          // 여는 줄
    if (!sel.empty || doc.sliceString(sel.to, line.to).trim()) return false;
    const pad = list ? ' '.repeat(cols(list[0].replace(/\[[ xX]\][ \t]+$/, ''), quote.length)) : /^[ \t]*/.exec(rest)[0], mark = rest.slice(list ? list[0].length : pad.length);
    const fence = code ? (/^(`{3,}|~{3,})/.exec(mark) || [])[1] : mark.trim() === '$$' ? '$$' : '';
    let end = '';
    if (close() && fence) {
      const up = scanFences(doc, 1, line.number - 1), down = scanFences(doc, line.number + 1, doc.lines);
      if (!up.open && !down.open && (code || (up.maths % 2 === 0 && down.maths % 2 === 0))) end = '\n' + quote + pad + fence;
    }
    if (!end && !quote && !list) return false;
    view.dispatch({ changes: { from: sel.from, to: line.to, insert: '\n' + quote + pad + end }, selection: { anchor: sel.from + 1 + quote.length + pad.length }, scrollIntoView: true, userEvent: 'input' });
    return true;
  }
  if (!quote.trim() || !code) return false;                     // 그 밖은 편집기가 언어에 맞춰 들여 쓴다
  const unit = unitAt(state), head = before.trimEnd(), inside = doc.lineAt(block.to).number !== line.number;
  let pad = /^[ \t]*/.exec(before)[0], tail = '';
  if (inside && (/[{[(]$/.test(head) || (/:$/.test(head) && unit === '    '))) {
    if (/^[}\])]/.test(doc.sliceString(sel.to, line.to))) tail = '\n' + quote + pad;
    pad += unit;
  }
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '\n' + quote + pad + tail }, selection: { anchor: sel.from + 1 + quote.length + pad.length }, scrollIntoView: true, userEvent: 'input' });
  return true;
};
/** 항목 글 맨 앞에서 Enter(위에 빈 항목 끼우기): 위에 남는 표시 뒤의 공백을 지킨다 – “-” 만 남으면 거기서 이어 쳐도 목록이 되지 않는다 */
export function itemEnter(view) {
  const { state } = view, sel = state.selection.main;
  if (!sel.empty || !single(state) || picking(state)) return false;
  const line = state.doc.lineAt(sel.head), it = itemOf(line.text);
  if (!it || sel.head === line.to || inRaw(state, sel.head)) return false;
  const mark = line.text.slice(0, sel.head - line.from);
  if (!/(?:[-*+]|\d{1,9}[.)])[ \t]{1,4}(?:\[[ xX]\][ \t]+)?$/.test(mark) || partsOf(line.text).body.search(/[ \t]/) + line.from + it.at >= sel.head) return false;
  const tr = borrow(state, insertNewlineContinueMarkup); if (!tr) return false;
  const top = tr.state.doc.line(line.number), gap = mark.slice(top.length);
  if (!gap || /\S/.test(gap) || !mark.startsWith(top.text)) return pass(view, tr, 'input');
  const extra = tr.state.changes({ from: top.to, insert: gap });
  view.dispatch({ changes: tr.changes.compose(extra), selection: tr.newSelection.map(extra, 1), scrollIntoView: true, userEvent: 'input' });
  return true;
}
/**
 * 빈 목록 항목에서 Enter: 하위 항목이면 한 단계 내어 쓰고, 아니면 목록을 끝낸다 (빈 줄과 새 글머리를 또 만들지 않는다).
 * 윗줄이 항목의 글이면 빈 줄을 하나 두고 나온다 – 바로 아랫줄에 쓴 글은 읽기 보기에서 그 항목에 이어 붙는다
 */
export function emptyItemEnter(view) {
  const { state } = view, sel = state.selection.main;
  if (!sel.empty || !single(state) || picking(state)) return false;
  const line = state.doc.lineAt(sel.head), it = itemOf(line.text);
  if (!it || sel.head !== line.to || !/^(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]*)?$/.test(line.text.slice(it.at)) || inRaw(state, line.from + it.at)) return false;
  if (it.ind > 0) return indentLines(-1)(view);
  const { doc } = state, { quote, depth } = partsOf(line.text), keep = quote.trim() ? quote : '', next = line.number < doc.lines ? itemOf(doc.line(line.number + 1).text) : null;
  const gap = line.number > 1 && lazyUnder(state, doc.line(line.number - 1), { depth, ws: '' }) ? keep.trimEnd() + '\n' : '';
  const tail = gap && next && next.num != null && next.depth === depth ? '\n' + keep.trimEnd() : '';        // 1 이 아닌 번호는 글 바로 아래에서 새 목록을 열지 못한다
  dispatchNumbered(view, { changes: { from: line.from, to: line.to, insert: gap + keep + tail }, selection: { anchor: line.from + gap.length + keep.length } }, it.num == null ? [] : [{ at: line.number + (gap ? 1 : 0), ind: 0, num: it.num, gone: true }], 'delete');
  return true;
}
/** 그 밖의 Enter: 그 줄 · 그 코드가 공백으로 들여 쓰고 있으면 공백으로 이어 간다 (설정이 탭이어도 – 한 덩어리에 탭과 공백이 섞이지 않게) */
export function styledEnter(view) {
  const { state } = view;
  if (!single(state) || picking(state) || inUnit(state) === state) return false;
  const tr = borrow(state, insertNewlineContinueMarkup, insertNewlineAndIndent);
  return !!tr && pass(view, tr, 'input');
}
/** Shift+Enter: 항목 · 인용을 새로 시작하지 않고 줄만 바꾼다 – 콜아웃 안이면 >, 목록이면 글 자리에 맞춘다 */
export function softEnter(view) {
  const { state } = view, sel = state.selection.main, line = state.doc.lineAt(sel.from);
  if (!single(state) || picking(state) || inRaw(state, sel.from)) return false;
  const p = partsOf(line.text), it = itemOf(line.text);
  if (sel.from < line.from + p.quote.length + p.ws.length || (!it && !p.quote.trim())) return false;
  const pad = '\n' + p.quote + p.ws + (it ? ' '.repeat(it.content - it.ind) : '');
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: pad }, selection: { anchor: sel.from + pad.length }, scrollIntoView: true, userEvent: 'input' });
  return true;
}
/** 닫는 줄을 넣어 둔 블록에서 닫는 ``` · $$ 를 손으로 또 치면(바로 아랫줄이 닫는 줄일 때) 하나 더 만들지 않고 그 줄로 옮겨 간다 */
export const fenceOver = (on) => EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || !/^(?:`+|~+|\$+)$/.test(text) || !on() || !single(view.state)) return false;
  const { state } = view, { doc } = state, line = doc.lineAt(from);
  if (from !== line.to || line.number === doc.lines) return false;
  const typed = (partsOf(line.text).body + text).trim(), next = doc.line(line.number + 1);
  if (!/^(?:`{3,}|~{3,}|\$\$)$/.test(typed) || partsOf(next.text).body.trim() !== typed || partsOf(next.text).depth !== partsOf(line.text).depth) return false;
  const block = blockAt(state, line.from, ['FencedCode', 'MathBlock']);
  if (!block || doc.lineAt(block.to).number !== next.number || doc.lineAt(block.from).number >= line.number) return false;
  view.dispatch({ changes: { from: line.from, to: next.from }, selection: { anchor: next.to - (next.from - line.from) }, scrollIntoView: true, userEvent: 'input.type' });
  return true;
});

/* ------------------------------------------------------------------
 * 목록 – 항목을 옮기거나 들여 쓰거나 지우면 번호를 차례대로 다시 (한 번에 되돌려진다)
 * ------------------------------------------------------------------ */
const reader = (doc) => (i) => (i >= 1 && i <= doc.lines ? doc.line(i).text : null);
function numberFix(doc, touched) {
  if (!touched.length) return [];
  const get = reader(doc), list = touched.map((t) => Math.min(Math.max(1, t.at), doc.lines)), [a] = around(get, Math.min(...list)), [, z] = around(get, Math.max(...list));
  const lines = []; for (let i = a; i <= z; i++) lines.push(get(i));
  return renumber(lines, touched.map((t) => Object.assign({}, t, { at: t.at - a }))).map((c) => { const l = doc.line(a + c.at); return { from: l.from + c.from, to: l.from + c.to, insert: c.insert }; });
}
// spec 대로 고치고 번호까지 맞춰 한 번에 보낸다
function dispatchNumbered(view, spec, touched, userEvent) {
  const tr = view.state.update(spec), fix = numberFix(tr.state.doc, touched);
  if (!fix.length) { view.dispatch(Object.assign({ scrollIntoView: true, userEvent }, spec)); return; }
  const extra = tr.state.changes(fix);
  view.dispatch({ changes: tr.changes.compose(extra), selection: tr.newSelection.map(extra, 1), scrollIntoView: true, userEvent });
}
function selectedLines(state) {
  const out = new Set();
  for (const r of state.selection.ranges) { const a = state.doc.lineAt(r.from).number; let z = state.doc.lineAt(r.to).number; if (z > a && state.doc.line(z).from === r.to) z--; for (let i = a; i <= z; i++) out.add(i); }
  return [...out].sort((a, b) => a - b);
}
// 들여쓰기만 달라진 줄 → 바뀐 글자만 고치는 변경
function wsChange(line, next) {
  const a = partsOf(line.text), b = partsOf(next); let k = 0;
  while (k < a.ws.length && k < b.ws.length && a.ws[a.ws.length - 1 - k] === b.ws[b.ws.length - 1 - k]) k++;
  const from = line.from + a.quote.length;
  return { from, to: from + a.ws.length - k, insert: b.ws.slice(0, b.ws.length - k) };
}
/**
 * Tab(1) · Shift+Tab(-1): 고른 줄을 들여 · 내어 쓴다.
 * 목록 항목은 딸린 하위 항목까지 함께, 목록이 깨지지 않는 만큼만. 콜아웃 · 인용 안이면 > 뒤를 (앞에 넣으면 콜아웃이 깨진다)
 */
export const indentLines = (dir) => (view) => {
  const { state } = view, { doc } = state, get = reader(doc), lines = selectedLines(state), unit = unitAt(state), size = cols(unit);
  let changes = [], touched = [];
  const items = lines.filter((n) => itemOf(get(n)) && !inRaw(state, doc.line(n).from + itemOf(get(n)).at));
  if (items.length && lines.every((n) => items.includes(n) || n > items[0])) {
    const r = shiftItems(get, items, dir, unit);
    touched = r.touched.filter((t) => t.num != null);
    for (const [n, text] of r.rows) changes.push(wsChange(doc.line(n), text));
    if (!changes.length) return true;                           // 더 들어갈(나올) 곳이 없다
  } else {
    const block = blockAt(state, state.selection.main.head, ['FencedCode']), base = block ? partsOf(doc.lineAt(block.from).text).ind : 0;
    for (const n of lines) {
      const line = doc.line(n), p = partsOf(line.text);
      if (dir > 0) { if (lines.length === 1 || p.body) changes.push({ from: line.from + p.quote.length, insert: unit }); continue; }
      const by = Math.min(size, p.ind - (p.ind >= base ? base : 0));             // 목록 안의 코드는 목록 몫의 들여쓰기를 남긴다
      if (by <= 0) continue;
      let keep = p.ws.length; while (keep > 0 && p.ind - partsOf(p.quote + p.ws.slice(0, keep)).ind < by) keep--;         // 글 쪽에서부터 걷는다
      const left = partsOf(p.quote + p.ws.slice(0, keep)).ind;
      changes.push({ from: line.from + p.quote.length + keep, to: line.from + p.quote.length + p.ws.length, insert: ' '.repeat(Math.max(0, p.ind - by - left)) });
    }
    if (!changes.length) return true;
  }
  const set = state.changes(changes), end = (pos, side) => set.mapPos(pos, side);
  // 줄 맨 앞에 있던 커서는 들여 쓴 만큼 따라간다
  const ranges = state.selection.ranges.map((r) => (r.empty ? EditorSelection.cursor(end(r.head, 1)) : EditorSelection.range(end(r.anchor, r.anchor < r.head ? -1 : 1), end(r.head, r.anchor < r.head ? 1 : -1))));
  dispatchNumbered(view, { changes: set, selection: EditorSelection.create(ranges, state.selection.mainIndex) }, touched, dir > 0 ? 'input.indent' : 'delete.dedent');
  return true;
};
/** Alt+↑(-1) · Alt+↓(1): 목록 항목은 하위 항목까지 통째로, 같은 단계의 이웃과 자리를 바꾼다. 목록이 아니면 편집기의 줄 옮기기로 */
export const moveItems = (dir) => (view) => {
  const { state } = view, { doc } = state, get = reader(doc), lines = selectedLines(state), a = lines[0], z = lines[lines.length - 1], it = itemOf(get(a));
  if (!single(state) || !it || inRaw(state, doc.line(a).from + it.at)) return false;
  const r = moveRows(get, a, z, dir, unitAt(state)); if (!r) return false;
  if (!r.mine) return true;
  const fix = new Map(r.fix), [m1, m2] = r.mine, [p, q] = r.theirs, A = doc.line(m1).from, Z = doc.line(m2).to, N = doc.line(p).from, M = doc.line(q).to, changes = [];
  const theirs = doc.sliceString(N, M), gap = dir > 0 ? doc.sliceString(Z, N) : doc.sliceString(M, A);        // gap: 사이의 줄바꿈과 빈 줄
  if (dir > 0) changes.push({ from: A, insert: theirs + gap }, { from: Z, to: M }); else changes.push({ from: N, to: A }, { from: Z, insert: gap + theirs });
  for (const [n, text] of fix) changes.push(wsChange(doc.line(n), text));
  const set = state.changes(changes), sel = state.selection.main, at = (pos) => set.mapPos(pos, pos === A ? 1 : -1);
  dispatchNumbered(view, { changes: set, selection: EditorSelection.single(at(sel.anchor), at(sel.head)) }, r.touched, 'move.line');
  return true;
};
const numbered = (state, lines) => lines.map((n) => ({ n, it: itemOf(state.doc.line(n).text) })).filter((x) => x.it && x.it.num != null && !inRaw(state, state.doc.line(x.n).from + x.it.at));
/** Shift+Alt+↑↓: 줄 복사 – 번호 목록이면 복사한 항목부터 번호를 이어서 */
export const copyItems = (dir) => (view) => {
  const { state } = view, lines = selectedLines(state), items = numbered(state, lines), copy = dir > 0 ? copyLineDown : copyLineUp;
  if (!items.length || !single(state)) return copy(view);
  let tr = null; copy({ state, dispatch: (t) => { tr = t; } }); if (!tr) return false;
  dispatchNumbered(view, { changes: tr.changes, selection: tr.newSelection }, items.map(({ n, it }) => ({ at: n + lines.length, ind: -1, num: it.num })), 'input.copyline');
  return true;
};
/** Ctrl+Shift+K: 줄 지우기 – 번호 목록이면 뒤의 번호를 당긴다 */
export function deleteItems(view) {
  const { state } = view, { doc } = state, lines = selectedLines(state), items = numbered(state, lines);
  if (!items.length || !single(state)) return false;
  const a = lines[0], z = lines[lines.length - 1], A = doc.line(a), Z = doc.line(z), last = z === doc.lines, head = state.selection.main.head;
  const col = head - doc.lineAt(head).from, next = last ? (a > 1 ? doc.line(a - 1) : null) : doc.line(z + 1);
  const changes = { from: last && a > 1 ? A.from - 1 : A.from, to: last ? Z.to : Z.to + 1 }, anchor = next ? (last ? next.from : A.from) + Math.min(col, next.length) : 0;
  dispatchNumbered(view, { changes, selection: { anchor } }, items.map(({ it }) => ({ at: a, ind: it.ind, num: it.num, gone: true })), 'delete.line');
  return true;
}

/* ------------------------------------------------------------------
 * 지우기
 * ------------------------------------------------------------------ */
// 이어 붙일 때 떼어 낼 줄 머리 표시 (인용 · 목록 · 체크 상자 · 제목). 콜아웃의 첫 줄은 그대로 둔다
function joinMark(text) {
  if (/^(?:[ ]{0,3}>[ ]?)+\[!/.test(text)) return 0;
  const m = /^(?:[ ]{0,3}>[ ]?)*(?:[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?| {0,3}#{1,6}[ \t]+)?/.exec(text)[0];
  return m.trim() ? m.length : 0;
}
function join(view, upper, lower) {
  const { state } = view, mark = joinMark(lower.text), it = itemOf(lower.text);
  if (!mark || !upper.text.replace(QUOTE, '').trim() || inRaw(state, upper.to) || inRaw(state, lower.from + mark)) return false;
  dispatchNumbered(view, { changes: { from: upper.to, to: lower.from + mark }, selection: { anchor: upper.to } }, it && it.num != null ? [{ at: lower.number, ind: it.ind, num: it.num, gone: true }] : [], 'delete.join');
  return true;
}
/** 줄 끝에서 Delete: 아래 줄을 표시(- · 1. · > · #)는 떼고 글만 잇는다 (“- 하나- 둘” 이 되지 않게) */
export function joinNext(view) {
  const { state } = view, sel = state.selection.main, line = state.doc.lineAt(sel.head);
  if (!sel.empty || !single(state) || sel.head !== line.to || line.number === state.doc.lines) return false;
  return join(view, line, state.doc.line(line.number + 1));
}
/** 줄 맨 앞(표시 앞)에서 Backspace: 마찬가지로 글만 윗줄에 잇는다 */
export function joinPrev(view) {
  const { state } = view, sel = state.selection.main, line = state.doc.lineAt(sel.head);
  if (!sel.empty || !single(state) || sel.head !== line.from || line.number === 1) return false;
  return join(view, state.doc.line(line.number - 1), line);
}
/** 빈 짝 안에서 Backspace: **|** ==|== $|$ 처럼 서식 단축키로 넣은 짝을 한 번에 지운다 */
export function pairBackspace(view) {
  const { state } = view, sel = state.selection.main;
  if (!sel.empty || !single(state)) return false;
  const line = state.doc.lineAt(sel.head), at = sel.head - line.from, l = line.text.slice(0, at), r = line.text.slice(at), ch = l.slice(-1);
  const color = /==\{[^{}\s]*\}$/.exec(l);
  let a = 0, z = 0;
  if (color && r.startsWith('==')) { a = color[0].length; z = 2; }
  else if (ch && '*=~+%`$^'.includes(ch)) {
    while (l[l.length - 1 - a] === ch) a++; while (r[z] === ch) z++;
    if (a !== z || a > (ch === '*' ? 3 : 2) || ('=+%'.includes(ch) && a !== 2) || ('`^'.includes(ch) && a !== 1)) return false;
  }
  if (!a || blockAt(state, sel.head, ['FencedCode', 'CodeBlock', 'Frontmatter'])) return false;
  view.dispatch({ changes: { from: sel.head - a, to: sel.head + z }, scrollIntoView: true, userEvent: 'delete.backward' });
  return true;
}
// 줄 line 이 든 블록: { first · last · shut: 첫 줄 · 마지막 줄 · 닫는 울타리 줄의 번호, lead(줄): 그 줄에서 글이 시작하는 자리, quoted: 인용 안인가, name }
const INNER = ['FencedCode', 'MathBlock', 'FlCommentBlock', 'HTMLBlock', 'Table'], FENCED = ['FencedCode', 'FlCommentBlock'];
function innerOf(state, line) {
  const { doc } = state, b = blockAt(state, line.to, INNER); if (!b) return null;
  const first = doc.lineAt(b.from), last = doc.lineAt(b.to), head = first.text.slice(0, b.from - first.from);
  if (line.number < first.number || line.number > last.number) return null;
  const lead = (l) => l.from + (l.number === first.number ? head.length : leadOf(head, l.text));
  const shut = FENCED.includes(b.name) && last.number > first.number && /^(?:`{3,}|~{3,}|%%)[ \t]*$/.test(doc.sliceString(lead(last), last.to)) ? last.number : 0;
  return { name: b.name, first: first.number, last: last.number, shut, lead, quoted: head.includes('>') };
}
const cursorTo = (view, pos) => { view.dispatch({ selection: { anchor: pos }, scrollIntoView: true, userEvent: 'select' }); return true; };
/**
 * 코드 · 수식 · HTML · 표 원문 안에서 줄을 이을 때: 인용의 > 와 목록 몫의 들여쓰기는 글이 아니므로 줄바꿈과 함께 지운다.
 * 울타리(```) 줄과 글이 들러붙거나 표의 두 행이 한 줄이 될 자리에서는 잇지 않고 커서만 넘어간다
 */
export const innerBackspace = (live) => (view) => {
  const { state } = view, { doc } = state, sel = state.selection.main; if (!sel.empty || !single(state)) return false;
  const line = doc.lineAt(sel.head), b = innerOf(state, line); if (!b) return false;
  const start = b.lead(line), cut = (from, to, anchor) => { view.dispatch({ changes: { from, to }, selection: { anchor }, scrollIntoView: true, userEvent: 'delete.backward' }); return true; };
  if (sel.head > start) {                                       // 들여쓰기는 그 코드의 단위만큼 (목록 몫은 남긴다)
    const before = doc.sliceString(start, sel.head), size = cols(unitAt(state)); if (b.name !== 'FencedCode' || line.number === b.first || /[^ \t]/.test(before)) return false;
    const want = Math.floor((cols(before) - 1) / size) * size; let k = before.length; while (k > 0 && cols(before.slice(0, k)) > want) k--;
    return cut(start + k, sel.head, start + k);
  }
  const up = line.number > 1 ? doc.line(line.number - 1) : null;
  if (line.number === b.first) {
    if (!b.quoted) return false;
    if (up && partsOf(up.text).depth >= partsOf(line.text).depth) return partsOf(up.text).body ? live() && cursorTo(view, up.to) : cut(up.from, line.from, start - (line.from - up.from));
    // 인용의 첫 줄이면 블록을 통째로 그 인용에서 꺼낸다 – 첫 줄만 나오면 블록이 깨진다
    const changes = []; for (let n = b.first; n <= b.last; n++) { const l = doc.line(n), head = doc.sliceString(l.from, b.lead(l)), at = head.lastIndexOf('>'); if (at >= 0) changes.push({ from: l.from + at, to: l.from + at + (head[at + 1] === ' ' ? 2 : 1) }); }
    const gap = b.name === 'Table' && up && up.text.trim() ? [{ from: line.from, insert: '\n' }] : [], set = state.changes(gap.concat(changes));
    view.dispatch({ changes: set, selection: { anchor: set.mapPos(start, 1) }, scrollIntoView: true, userEvent: 'delete.backward' });
    return true;
  }
  const top = b.lead(up), fence = FENCED.includes(b.name) && (up.number === b.first || line.number === b.shut);
  if (up.number !== b.first && !doc.sliceString(top, up.to).trim()) return cut(up.from, line.from, start - (line.from - up.from));          // 빈 윗줄은 통째로
  if (b.name === 'Table') return live() && cursorTo(view, up.to);
  if (fence) { if (line.number !== b.shut && !doc.sliceString(start, line.to).trim()) return cut(up.to, line.to, up.to); if (live()) return cursorTo(view, up.to); }
  return start > line.from && cut(up.to, start, up.to);
};
export const innerDelete = (live) => (view) => {
  const { state } = view, { doc } = state, sel = state.selection.main, line = doc.lineAt(sel.head);
  if (!sel.empty || !single(state) || sel.head !== line.to || line.number === doc.lines) return false;
  const low = doc.line(line.number + 1), b = innerOf(state, low); if (!b) return false;
  const start = b.lead(low), cut = (from, to, anchor) => { view.dispatch({ changes: { from, to }, selection: { anchor }, scrollIntoView: true, userEvent: 'delete.forward' }); return true; };
  const away = line.number < b.first, empty = away ? !partsOf(line.text).body : line.number !== b.first && !doc.sliceString(b.lead(line), line.to).trim();
  if (away && (!b.quoted || partsOf(line.text).depth < partsOf(low.text).depth)) return false;
  if (empty) return cut(line.from, low.from, start - (low.from - line.from));
  if (away || b.name === 'Table') return live() && cursorTo(view, start);
  if (FENCED.includes(b.name) && (line.number === b.first || low.number === b.shut)) { if (low.number !== b.shut && !doc.sliceString(start, low.to).trim()) return cut(line.to, low.to, line.to); if (live()) return cursorTo(view, start); }
  return start > low.from && cut(line.to, start, line.to);
};
/** 번호 항목의 글 맨 앞에서 Backspace: 표시가 지워지면 뒤의 번호를 당긴다 */
export function markBackspace(view) {
  const { state } = view, sel = state.selection.main;
  if (!sel.empty || !single(state)) return false;
  const line = state.doc.lineAt(sel.head), it = itemOf(line.text);
  if (it && it.num != null && !inRaw(state, line.from + it.at)) {
    const tr = borrow(state, deleteMarkupBackward); if (!tr) return false;
    const now = itemOf(tr.state.doc.line(line.number).text);
    dispatchNumbered(view, { changes: tr.changes, selection: tr.newSelection }, now && now.num != null ? [] : [{ at: line.number, ind: it.ind, num: it.num, gone: true }], 'delete.backward');
    return true;
  }
  return false;
}
