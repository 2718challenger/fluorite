// 격자로 그린 표 · 속성 · 코드 블록의 가장자리
//  표 바로 아래에서 친 글은 표의 행으로 읽히고(GFM), 표 앞 · 뒤의 커서는 화면에 설 자리가 없어 치는 글이 사라지거나 다른 줄로 들어간다.
//  닫는 ``` 에 글이 들러붙으면 그 아래가 모두 코드가 된다 → 그런 자리에서는 커서를 칸 안으로 옮기거나, 잇지 않고 커서만 넘긴다
import { EditorState, StateEffect } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { partsOf } from './list-lines.js';
import { gridAt } from './table-grid.js';
import { frontmatterEnd } from './markdown-ext.js';

/** pos 가 닿은 표: { from: 첫 줄 맨 앞, to: 마지막 줄 끝, top: 격자로 그리는 표(인용 · 목록 밖)인가 } */
export function tableOf(state, pos) {
  for (const side of [-1, 1]) for (let n = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) if (n.name === 'Table') {
    const from = state.doc.lineAt(n.from).from, to = state.doc.lineAt(n.to).to;
    if (pos >= from && pos <= to) return { from, to, top: !n.parent || n.parent.name === 'Document' };
  }
  return null;
}
const onlyCursor = (sel) => sel.ranges.length === 1 && sel.main.empty;
const startsTable = (state, pos) => { const l = state.doc.lineAt(pos); if (l.from !== pos || !l.text.includes('|')) return false; const t = tableOf(state, pos); return !!t && t.top && t.from === pos; };
const endsTable = (state, pos) => { const l = state.doc.lineAt(pos); if (l.to !== pos || !l.text.includes('|')) return null; const t = tableOf(state, pos); return t && t.top && t.to === pos ? t : null; };

/* ---------- 표 · 목록 · 인용의 바로 아래 빈 줄에서 쓰기 시작하면 빈 줄을 하나 두고 (행 · 항목을 이어 치는 | - > 는 그대로) ---------- */
const DELIM = /^\s*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/**
 * 윗줄이 목록 항목 · 인용의 글이고 아랫줄(표시 p = partsOf 의 결과)이 그 안의 줄이 아닌가. 그런 줄에 쓴 글은 윗글에 이어 붙는다 (CommonMark 의 lazy continuation) → 이어 치는 글자를 담은 정규식, 아니면 null
 */
export function lazyUnder(state, up, p) {
  let n = syntaxTree(state).resolveInner(up.to, -1); while (n && n.name !== 'Paragraph' && n.name !== 'Task') n = n.parent;
  if (!n || n.to !== up.to) return null;
  let depth = 0, item = false, ordered = false;
  for (n = n.parent; n; n = n.parent) {
    if (n.name === 'Blockquote') depth++;
    if (n.name === 'ListItem' && !depth) { item = true; ordered = ordered || n.parent.name === 'OrderedList'; }
  }
  return depth > p.depth ? /^>/ : depth === p.depth && item && !p.ws ? (ordered ? /^[-*+\d]/ : /^[-*+]/) : null;
}
// pos 가 그런 빈 줄의 끝이면 { quote: 그 줄의 인용 표시(없으면 ''), more: 이어 치는 글자 }, 아니면 null
function under(state, pos) {
  const line = state.doc.lineAt(pos), p = partsOf(line.text); if (line.number === 1 || p.body || pos !== line.to) return null;
  const up = state.doc.line(line.number - 1), q = partsOf(up.text); if (!q.body) return null;
  const t = q.depth === p.depth && q.body[0] === '|' && tableOf(state, up.to);
  if (t && t.to === up.to) return { quote: p.quote, more: /^\|/, table: true };
  const more = lazyUnder(state, up, p);
  return more && { quote: p.quote, more };
}
// 붙여 넣기 · 명령 · 자동 완성으로 넣은 글
function below(tr) {
  let n = 0, at = 0, end = 0, now = 0, ins = '';
  tr.changes.iterChanges((fa, ta, fb, tb, text) => { n++; at = fa; end = ta; now = fb; ins = text.sliceString(0, 400); });
  const [first, second] = ins.split('\n', 2); if (n !== 1 || at !== end || !first.trim()) return tr;
  const u = under(tr.startState, at), on = u && u.more.test(first.trimStart());
  return !u || (u.table ? on && !(second && DELIM.test(second)) : on || /^\s/.test(first)) ? tr : [tr, { changes: { from: now, insert: '\n' + u.quote }, sequential: true }];
}
// 글쇠로 치기 시작하는 글: 누르는 순간에 먼저 빈 줄을 둔다 – 한글은 조합이 시작된 뒤에 글이 옮겨지면 첫 자모가 떨어져 나간다
//  휴대폰 자판은 지우기까지 모두 keyCode 229 라 어느 글자인지 모른다 → 일단 빈 줄을 두고(made), 이어 치는 글자가 들어오거나 지우기였으면 도로 거둔다
const SILENT = /^(?:Space|Backspace|Delete|Enter|Tab|Escape|Arrow|Shift|Lang|Convert|NonConvert|Kana|Page|Home|End)/;
function writing(live) {
  let made = null;
  const open = (view, first) => {
    const { state } = view, sel = state.selection, at = sel.main.head, u = first !== ' ' && onlyCursor(sel) && !state.readOnly && !view.composing ? under(state, at) : null;
    if (!u || (first && u.more.test(first))) return;
    view.dispatch({ changes: { from: at, insert: '\n' + u.quote }, selection: { anchor: at + 1 + u.quote.length }, scrollIntoView: true, userEvent: 'input.type' });
    if (!first) made = { at, to: at + 1 + u.quote.length, more: u.more, doc: view.state.doc };
  };
  const back = (view) => {
    const m = made; made = null;
    if (m && view.state.doc === m.doc) view.dispatch({ changes: { from: m.at, to: m.to }, selection: { anchor: m.at }, userEvent: 'input.type' });
  };
  return {
    keys: EditorView.domEventHandlers({
      keydown(e, view) {
        back(view); if (!live() || e.ctrlKey || e.metaKey || e.altKey) return false;
        if (e.keyCode !== 229) { if (e.key.length === 1) open(view, e.key); } else if (/^Key/.test(e.code)) open(view, '가'); else if (!SILENT.test(e.code)) open(view, '');
        return false;
      },
      // EditContext 가 없는 WebView: 지우기 · 줄바꿈은 글이 바뀌기 전에 거둬야 그 글쇠가 먹힌다
      beforeinput(e, view) { if (!/^insert(?:Text|CompositionText)$/.test(e.inputType)) back(view); return false; },
      keyup(e, view) { back(view); return false; },
      blur(e, view) { back(view); return false; }
    }),
    // 바로 뒤에 들어온 글이 이어 치는 글자이면 { from, to: 거둘 빈 줄 }
    undone(tr) {
      const m = made; if (!m || !tr.docChanged || tr.startState.doc !== m.doc) return null;
      made = null; let first = null, n = 0; tr.changes.iterChanges((fa, ta, fb, tb, text) => { n++; if (fa === m.to && ta === m.to) first = text.sliceString(0, 1); });
      return n === 1 && first && !tr.isUserEvent('input.type.compose') && (first === ' ' || m.more.test(first)) ? { from: m.at, to: m.to } : null;
    }
  };
}

/* ---------- 표 앞 · 뒤로 온 커서는 첫 칸 · 마지막 칸으로 ---------- */
const toLast = StateEffect.define();
/** 커서가 격자 표의 맨 앞에 서 있으면 칸에 들어간다 (last: 마지막 칸) */
export function enterEdge(view, last) {
  const { state } = view, head = state.selection.main.head;
  if (!view.hasFocus || !onlyCursor(state.selection) || !startsTable(state, head)) return false;
  const st = gridAt(view, head);
  return !!st && (last ? st.startEdit(st.rows() - 1, st.model.cols - 1, 'end') : st.startEdit(0, 0, 'start'));
}
/** live(): 라이브 프리뷰인가, grid(): 표를 격자로 그리는가 */
export const blockEdges = (live, grid, write = writing(live)) => [
  write.keys,
  EditorState.transactionFilter.of((tr) => {
    const undone = write.undone(tr); if (undone) return [tr, { changes: undone, sequential: true }];
    if (tr.docChanged) return live() && tr.isUserEvent('input') && !tr.isUserEvent('input.type.compose') ? below(tr) : tr;
    if (!tr.selection || !grid() || !onlyCursor(tr.newSelection)) return tr;
    // 바깥에서 표의 끝으로 온 커서. 글이 바뀐 것이나 표 안에서 움직인 것은 손으로 표를 치는 중이므로 그대로(원문) 둔다
    const head = tr.newSelection.main.head, old = tr.startState.selection.main.head, t = head !== old && endsTable(tr.startState, head);
    return t && !(old > t.from && old <= t.to) ? [tr, { selection: { anchor: t.from }, effects: toLast.of(null), sequential: true }] : tr;
  }),
  ViewPlugin.fromClass(class {
    constructor(view) {
      this.view = view; this.down = this.wait = this.last = false;
      const doc = view.dom.ownerDocument;
      this.press = () => { this.down = true; };
      this.release = () => { this.down = false; if (this.wait) this.settle(); };
      doc.addEventListener('mousedown', this.press, true); doc.addEventListener('mouseup', this.release, true);
    }
    update(u) {
      if (!(u.selectionSet || u.focusChanged || u.docChanged) || !grid()) return;
      this.last = u.transactions.some((t) => t.effects.some((e) => e.is(toLast))) || (this.last && !u.selectionSet);
      this.wait = false;
      if (u.view.hasFocus && onlyCursor(u.state.selection) && startsTable(u.state, u.state.selection.main.head)) this.settle();
    }
    // 마우스를 누르고 있는 동안은(끌어서 고르는 중일 수 있다) 뗄 때까지 기다린다
    settle() { if (this.down) { this.wait = true; return; } this.wait = false; const last = this.last; queueMicrotask(() => { if (this.view) enterEdge(this.view, last); }); }
    destroy() { const doc = this.view.dom.ownerDocument; doc.removeEventListener('mousedown', this.press, true); doc.removeEventListener('mouseup', this.release, true); this.view = null; }
  })
];

/* ---------- 지우기: 이으면 블록이 깨지는 자리에서는 커서만 넘어간다 ---------- */
const WALLS = ['FencedCode', 'MathBlock', 'FlCommentBlock'], SHUT = /^(?:`{3,}|~{3,}|\$\$|%%)[ \t]*$/;
function walled(state, upper, lower) {
  const { doc } = state, up = partsOf(upper.text), low = partsOf(lower.text);
  if (!up.body || !low.body) return false;                      // 빈 줄을 지우는 것은 괜찮다
  const span = (pos) => { for (const side of [-1, 1]) for (let n = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) if (WALLS.includes(n.name)) return [doc.lineAt(n.from).number, doc.lineAt(n.to).number]; return null; };
  if (SHUT.test(up.body)) { const s = span(upper.to); if (s && s[1] === upper.number && s[0] < upper.number) return true; }
  const open = lower.text.search(/`{3}|~{3}|\$\$|%%/), s = open >= 0 && span(lower.from + open + 1);
  return !!s && s[0] === lower.number && s[1] > s[0];
}
const frontEnd = (state) => { const n = syntaxTree(state).topNode.firstChild; return n && n.name === 'Frontmatter' ? state.doc.lineAt(n.to).to : -1; };
const hop = (view, pos) => { view.dispatch({ selection: { anchor: pos }, scrollIntoView: true, userEvent: 'select' }); return true; };
/** 줄 맨 앞에서 Backspace */
export const edgeBackspace = (live, grid) => (view) => {
  const { state } = view, { doc } = state, sel = state.selection;
  if (!live() || !onlyCursor(sel)) return false;
  const line = doc.lineAt(sel.main.head); if (sel.main.head !== line.from || line.number === 1) return false;
  const upper = doc.line(line.number - 1);
  if (frontEnd(state) === upper.to) return true;                // 속성 바로 아래 – 더 지울 글이 없다
  if (grid()) {
    if (endsTable(state, upper.to)) return hop(view, upper.to);
    if (line.number > 2 && !partsOf(upper.text).body && partsOf(line.text).body && endsTable(state, upper.from - 1)) return hop(view, upper.from);       // 빈 줄을 지우면 이 글이 표의 행이 된다
  }
  return walled(state, upper, line) ? hop(view, upper.to) : false;
};
/** 줄 끝에서 Delete */
export const edgeDelete = (live, grid) => (view) => {
  const { state } = view, { doc } = state, sel = state.selection;
  if (!live() || !onlyCursor(sel)) return false;
  const line = doc.lineAt(sel.main.head); if (sel.main.head !== line.to || line.number === doc.lines) return false;
  const lower = doc.line(line.number + 1), body = (n) => n >= 1 && n <= doc.lines && !!partsOf(doc.line(n).text).body, n = line.number;
  if (frontEnd(state) === line.to) return hop(view, lower.from);
  if (grid()) {
    if (startsTable(state, lower.from)) {
      if (body(n) || body(n - 1)) return hop(view, lower.from);           // 글과 표 사이의 빈 줄 하나는 남긴다
      view.dispatch({ changes: { from: line.from, to: lower.from }, selection: { anchor: line.from }, scrollIntoView: true, userEvent: 'delete.forward' });
      return true;
    }
    if (!body(n) && n > 1 && body(n + 1) && endsTable(state, line.from - 1)) return hop(view, lower.from);
    if (!body(n + 1) && body(n + 2) && endsTable(state, line.to)) return hop(view, lower.from);
  }
  return walled(state, line, lower) ? hop(view, lower.from) : false;
};

/* ---------- 노트를 열었을 때 커서가 설 자리 ---------- */
/** 속성(YAML)이 있으면 그 아랫줄 맨 앞 – 맨 앞(---)에 두면 곧바로 친 글이 속성 앞에 붙어 속성이 깨진다 */
export function startPos(text) {
  const last = frontmatterEnd(text); let pos = 0;
  for (let i = 0; i <= last; i++) { const k = text.indexOf('\n', pos); if (k < 0) return text.length; pos = k + 1; }
  return pos;
}
/** 제목에서 Enter · ↓ 로 내려올 때: 글의 첫 자리로. 속성뿐이면 아래에 줄을 만들고, 표로 시작하면 첫 칸으로 */
export function toStart(view) {
  const text = view.state.doc.toString(), pos = startPos(text), alone = pos > 0 && text[pos - 1] !== '\n';
  view.focus();
  view.dispatch(alone ? { changes: { from: pos, insert: '\n' }, selection: { anchor: pos + 1 }, scrollIntoView: true, userEvent: 'input' } : { selection: { anchor: pos }, scrollIntoView: true });
  enterEdge(view);
}
