// 표를 격자로 그리고 칸 안에서 바로 고친다 (Obsidian 라이브 프리뷰의 표 편집처럼)
//  - 칸을 누르면 그 칸의 원문만 보이고 바로 입력, 다른 칸은 그린 모양 그대로
//  - Tab / Shift+Tab 다음·이전 칸, Enter 아래 칸(마지막 행이면 새 행), ↑ ↓ ← → 칸 이동, Esc 표 밖으로
//  - 행·열 손잡이: 누르면 메뉴(넣기·복제·옮기기·정렬·지우기), 끌면 순서 바꾸기
//  - 표 오른쪽·아래의 + 로 열·행 더하기, 엑셀·한글 표 붙여 넣기
//  입력은 글자마다 마크다운 원문의 그 칸만 바꾼다 (되돌리기 Ctrl+Z 는 편집기 기록을 쓴다)
import { WidgetType, EditorView } from '@codemirror/view';
import { undo, redo } from '@codemirror/commands';
import { splitRow, editTable } from './table-edit.js';
import { toggleInline } from './inline-mark.js';
import * as P from './planner.js';

// Obsidian 표 편집기의 손잡이 · + 막대 아이콘 (Lucide grip · plus)
const SVG = (d) => '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const GRIP_V = SVG('<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>');
const GRIP_H = SVG('<circle cx="5" cy="9" r="1"/><circle cx="12" cy="9" r="1"/><circle cx="19" cy="9" r="1"/><circle cx="5" cy="15" r="1"/><circle cx="12" cy="15" r="1"/><circle cx="19" cy="15" r="1"/>');
const PLUS = SVG('<path d="M5 12h14M12 5v14"/>');
const CLOCK = SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>');
const DELIM_CELL = /^\s*:?-+:?\s*$/;

// contenteditable="plaintext-only" 를 쓸 수 있으면 붙여 넣은 서식이 칸에 들어오지 않는다
const EDITABLE = (() => {
  try { const d = document.createElement('div'); d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true'; } catch (e) { return 'true'; }
})();

/** 표 원문 → { header, align, body, cols } */
export function parseTable(src) {
  const lines = src.split('\n');
  const rows = lines.map((l) => splitRow(l, 0).cells);
  const cols = Math.max(1, ...rows.filter((r, i) => i !== 1).map((r) => r.length));
  const fit = (r) => { const o = r.slice(0, cols); while (o.length < cols) o.push(''); return o; };
  const align = fit((rows[1] || []).map((c) => (/^\s*:-+:\s*$/.test(c) ? 'center' : /^\s*-+:\s*$/.test(c) ? 'right' : /^\s*:-+\s*$/.test(c) ? 'left' : '')));
  return { header: fit(rows[0] || []), align, body: rows.slice(2).map(fit), cols };
}

/** 칸에 쓴 글 → 마크다운 칸 원문: 줄바꿈은 <br>, 칸을 나누는 | 는 \| (코드·수식 안은 그대로) */
export function escapeCell(raw) {
  const s = raw.replace(/\r/g, '').replace(/\n/g, '<br>');
  let out = '', code = false, math = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { out += c + (s[i + 1] || ''); i++; continue; }
    if (c === '`' && !math) code = !code;
    else if (c === '$' && !code) {
      if (!math && s[i + 1] && !/[\s$]/.test(s[i + 1]) && s.indexOf('$', i + 1) > 0) math = true;
      else if (math && !/\s/.test(s[i - 1])) math = false;
    } else if (c === '|' && !code && !math) { out += '\\|'; continue; }
    out += c;
  }
  return out.trim();
}

// 칸 글자 비교 (숫자는 크기대로, 빈 칸은 끝으로)
const collator = new Intl.Collator(['ko', 'en'], { numeric: true, sensitivity: 'base' });
const sortKey = (s) => s.replace(/[*_=~`$]/g, '').trim();

/* ------------------------------------------------------------------
 * 위젯
 * ------------------------------------------------------------------ */
export class TableGridWidget extends WidgetType {
  constructor(src, opts) { super(); this.src = src; this.opts = opts; }
  eq(o) { return o.src === this.src; }
  toDOM(view) {
    const dom = document.createElement('div');
    dom.className = 'cm-fl-table cm-fl-tgrid markdown-preview';
    const st = new GridState(dom, view, this);
    dom._flGrid = st;
    st.render();
    return dom;
  }
  updateDOM(dom, view) {
    const st = dom._flGrid;
    if (!st) return false;
    st.view = view;
    st.widget = this;
    if (st.expect === this.src) { st.expect = null; st.src = this.src; return true; }   // 칸에 친 글자 – 그대로 둔다
    st.src = this.src;
    st.model = parseTable(this.src);
    st.render(true);
    return true;
  }
  // 링크·태그를 누르면 편집기가 처리(열기)하고, 나머지는 표가 직접 처리한다
  ignoreEvent(e) {
    if ((e.type === 'mousedown' || e.type === 'click') && e.target.closest && e.target.closest('.cm-fl-tcell:not(.is-editing) a, .cm-fl-tcell:not(.is-editing) [data-fl-href], .cm-fl-tcell:not(.is-editing) [data-fl-url], .cm-fl-tcell:not(.is-editing) [data-fl-tag]')) return false;
    return true;
  }
  destroy(dom) { const st = dom._flGrid; if (st) st.destroy(); }
  get estimatedHeight() { return (this.src.split('\n').length - 1) * 34 + 12; }
}

class GridState {
  constructor(dom, view, widget) {
    this.dom = dom; this.view = view; this.widget = widget;
    this.src = widget.src;
    this.model = parseTable(widget.src);
    this.editing = null;       // { r, c }
    this.pending = null;       // 다시 그린 뒤 편집할 칸 { r, c, caret }
    this.expect = null;        // 칸 입력으로 바뀔 원문 (그때는 다시 그리지 않는다)
    this.hover = null;
    this.composing = false;
    this.listen();
  }
  get opts() { return this.widget.opts; }
  get readOnly() { const s = this.view.state; return s.readOnly || !s.facet(EditorView.editable); }

  // 표가 문서에서 시작하는 위치 (원문이 맞지 않으면 null)
  from() {
    let pos;
    try { pos = this.view.posAtDOM(this.dom); } catch (e) { return null; }
    return this.view.state.sliceDoc(pos, pos + this.src.length) === this.src ? pos : null;
  }
  // 표 안의 한 점 (tableAt 에 넘긴다)
  inside(from) { return from + Math.max(0, this.src.search(/\|/)) + 1; }
  rows() { return 1 + this.model.body.length; }
  raw(r, c) { return (r === 0 ? this.model.header : this.model.body[r - 1] || [])[c] || ''; }
  cellEl(r, c) { return this.dom.querySelector('.cm-fl-tcell[data-r="' + r + '"][data-c="' + c + '"]'); }

  /* ---------- 그리기 ---------- */
  render(keep) {
    const was = keep && this.editing ? this.editing : null;
    const caretWas = was ? this.caret(this.cellEl(was.r, was.c)) : null;
    this.rebuilding = true;
    const { header, align, body, cols } = this.model;
    // 계획표 (한 열에 시각이 이어지는 표): 시각 열 · 끝낸 행(할 일 칸이 취소선) · 지금 행을 따로 그린다
    const tc = this.opts.planner === false ? -1 : P.timeColumn(this.model);
    this.planner = tc >= 0;
    this.dom.classList.toggle('is-planner', this.planner);
    const html = (s) => (s ? this.opts.renderInline(s) : '');
    const cell = (tag, r, c, s) => '<' + tag + (align[c] ? ' style="text-align:' + align[c] + '"' : '') + (c === tc ? ' class="fl-planner-time"' : '') + '><div class="cm-fl-tcell" data-r="' + r + '" data-c="' + c + '">' + html(s) + '</div></' + tag + '>';
    let h = (this.planner && !this.readOnly && this.opts.plannerItems ? '<button type="button" class="cm-fl-planner-chip" title="계획표 도구: 시간 밀기 · 다음 행 · 끝낸 일 · 요약">' + CLOCK + '<span>계획표</span></button>' : '') + '<div class="cm-fl-tscroll"><table' + (this.planner ? ' class="fl-planner"' : '') + '><thead><tr>';
    for (let c = 0; c < cols; c++) h += cell('th', 0, c, header[c]);
    h += '</tr></thead>';
    if (body.length) {
      h += '<tbody>';
      body.forEach((row, i) => { h += '<tr' + (this.planner && P.isDone(this.model, i, tc) ? ' class="is-done"' : '') + '>'; for (let c = 0; c < cols; c++) h += cell('td', i + 1, c, row[c]); h += '</tr>'; });
      h += '</tbody>';
    }
    h += '</table></div>';
    if (!this.readOnly) {
      h += '<div class="cm-fl-tgrip is-row" role="button" aria-label="행 메뉴 (끌어서 옮기기)" title="행: 누르면 메뉴, 끌면 옮기기">' + GRIP_V + '</div>' +
        '<div class="cm-fl-tgrip is-col" role="button" aria-label="열 메뉴 (끌어서 옮기기)" title="열: 누르면 메뉴, 끌면 옮기기">' + GRIP_H + '</div>' +
        '<div class="cm-fl-tadd is-col" role="button" aria-label="열 더하기" title="열 더하기">' + PLUS + '</div>' +
        '<div class="cm-fl-tadd is-row" role="button" aria-label="행 더하기" title="행 더하기">' + PLUS + '</div>' +
        '<div class="cm-fl-tdrop" hidden></div>';
    }
    this.dom.innerHTML = h;
    this.editing = null;
    this.rebuilding = false;
    this.markNow();
    const p = this.pending || (was ? { r: Math.min(was.r, this.rows() - 1), c: Math.min(was.c, cols - 1), caret: caretWas && caretWas.end <= this.raw(was.r, was.c).length ? caretWas.end : 'end' } : null);
    this.pending = null;
    if (p) this.startEdit(p.r, p.c, p.caret);
    else if (this.hover) this.placeGrips(this.hover.r, this.hover.c);
    requestAnimationFrame(() => this.placeAdds());
  }
  // 표 오른쪽(열 더하기)·아래(행 더하기) 의 + 자리
  placeAdds() {
    const ac = this.dom.querySelector('.cm-fl-tadd.is-col'), ar = this.dom.querySelector('.cm-fl-tadd.is-row');
    const table = this.dom.querySelector('table');
    if (!ac || !ar || !table || !this.dom.isConnected) return;
    const base = this.dom.getBoundingClientRect(), tb = table.getBoundingClientRect();
    const sc = this.dom.querySelector('.cm-fl-tscroll').getBoundingClientRect();
    const right = Math.min(tb.right, sc.right), left = Math.max(tb.left, sc.left);
    // 표가 화면보다 넓으면(옆으로 넘기는 중) 열 + 를 표 자리 안쪽 끝에 – 바깥에 두면 편집기를 화면보다 넓게 민다 (휴대폰)
    //  표가 화면보다 넓으면(옆으로 넘기는 중) 열 + 는 감춘다 – 표 안쪽에 두면 마지막 열 글자를 덮고, 바깥에 두면 편집기를 화면보다 넓게 민다 (휴대폰). 열은 손잡이 메뉴로 넣는다
    const wide = tb.right > sc.right + 1;
    ac.style.visibility = wide ? 'hidden' : '';
    Object.assign(ac.style, { left: Math.min(right - base.left + 4, base.width - (ac.offsetWidth || 22)) + 'px', top: (tb.top - base.top) + 'px', height: tb.height + 'px' });
    Object.assign(ar.style, { left: (left - base.left) + 'px', top: (tb.bottom - base.top + 4) + 'px', width: (right - left) + 'px' });
  }
  renderCell(el) {
    const s = this.raw(+el.dataset.r, +el.dataset.c);
    el.innerHTML = s ? this.opts.renderInline(s) : '';
  }

  /* ---------- 칸 편집 ---------- */
  startEdit(r, c, caret = 'end') {
    if (this.readOnly) return false;
    r = Math.max(0, Math.min(r, this.rows() - 1)); c = Math.max(0, Math.min(c, this.model.cols - 1));
    const el = this.cellEl(r, c);
    if (!el) return false;
    if (!(this.editing && this.editing.r === r && this.editing.c === c)) {
      const old = this.editing && this.cellEl(this.editing.r, this.editing.c);
      this.editing = { r, c };
      if (old && old !== el) this.endCell(old);
      el.textContent = this.raw(r, c);
      el.contentEditable = EDITABLE;
      el.spellcheck = !!this.opts.spellcheck;
      el.classList.add('is-editing');
      el.closest('th,td').classList.add('is-active');
    }
    el.focus({ preventScroll: true });
    const n = el.textContent.length;
    if (caret === 'all') this.setCaret(el, 0, n);
    else if (caret === 'start') this.setCaret(el, 0, 0);
    else if (typeof caret === 'number') this.setCaret(el, Math.min(caret, n), Math.min(caret, n));
    else this.setCaret(el, n, n);
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.placeGrips(r, c);
    return true;
  }
  endCell(el) {
    this.closeSuggest();
    this.closeMathTip();
    el.contentEditable = 'false';
    el.removeAttribute('contenteditable');
    el.classList.remove('is-editing');
    const td = el.closest('th,td');
    if (td) td.classList.remove('is-active');
    this.renderCell(el);
  }
  caret(el) {
    const sel = el && el.ownerDocument.getSelection();
    if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return null;
    const off = (node, o) => { const rg = document.createRange(); rg.selectNodeContents(el); rg.setEnd(node, o); return rg.toString().length; };
    const a = off(sel.anchorNode, sel.anchorOffset), b = off(sel.focusNode, sel.focusOffset);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }
  setCaret(el, a, b) {
    const sel = el.ownerDocument.getSelection();
    const rg = document.createRange();
    const t = el.firstChild;
    if (t && t.nodeType === 3) { rg.setStart(t, Math.min(a, t.length)); rg.setEnd(t, Math.min(b, t.length)); }
    else { rg.selectNodeContents(el); rg.collapse(true); }
    sel.removeAllRanges(); sel.addRange(rg);
  }
  // 칸에 쓴 글을 문서에 넣는다 – 그 칸의 원문만 바꾼다
  commit(el) {
    const r = +el.dataset.r, c = +el.dataset.c;
    const text = escapeCell(el.textContent.replace(/ /g, ' '));
    if (text === this.raw(r, c)) return;
    const from = this.from();
    if (from == null) return;
    const doc = this.view.state.doc;
    const line = doc.line(doc.lineAt(from).number + (r === 0 ? 0 : r + 1));
    const row = splitRow(line.text, line.from);
    let change;
    if (c + 1 < row.cuts.length) change = { from: row.cuts[c] + 1, to: row.cuts[c + 1], insert: ' ' + text + ' ' };
    else {
      // 칸이 모자란 행: 끝에 칸을 이어 붙인다
      const trail = /\|\s*$/.test(line.text.slice(row.prefix.length));
      let add = trail ? '' : ' |';
      for (let k = row.cells.length; k < c; k++) add += '  |';
      change = { from: line.to, to: line.to, insert: add + ' ' + text + ' |' };
    }
    const a = change.from - from, b = change.to - from;
    const next = this.src.slice(0, a) + change.insert + this.src.slice(b);
    (r === 0 ? this.model.header : this.model.body[r - 1])[c] = text;
    this.expect = next;
    this.src = next;
    this.view.dispatch({ changes: change, userEvent: 'input.type' });
    if (this.expect === next) { this.expect = null; }   // 위젯을 다시 만들지 않았으면 (편집기가 감춘 경우 등) 기대값을 지운다
  }

  /* ---------- 표 고치기 (행·열) ---------- */
  edit(fn, focus) {
    const from = this.from();
    if (from == null) return false;
    // 편집 중인 칸의 글을 먼저 넣는다
    if (this.editing) { const el = this.cellEl(this.editing.r, this.editing.c); if (el) this.commit(el); }
    this.pending = focus || (this.editing ? { r: this.editing.r, c: this.editing.c, caret: 'end' } : null);
    const ok = editTable(this.view, this.inside(this.from()), fn);
    if (!ok) this.pending = null;
    else if (this.pending && this.dom.isConnected && this.view.state.sliceDoc(this.from() ?? -1, (this.from() ?? -1) + this.src.length) === this.src) {
      // 원문이 그대로면 (이미 정리된 표) 다시 그려지지 않으므로 여기서 칸을 연다
      const p = this.pending; this.pending = null; this.startEdit(p.r, p.c, p.caret);
    }
    return ok;
  }
  insertRow(r) { // r: 넣은 뒤 새 행의 번호 (1 부터)
    return this.edit((t) => { t.body.splice(r - 1, 0, Array(t.cols).fill('')); }, { r, c: this.editing ? this.editing.c : 0, caret: 'end' });
  }
  insertCol(c) {
    return this.edit((t) => {
      for (const row of [t.header, t.align].concat(t.body)) { while (row.length < t.cols) row.push(''); row.splice(c, 0, ''); }
      t.cols++;
    }, { r: 0, c, caret: 'end' });
  }
  dupRow(r) { return this.edit((t) => { if (r < 1) return false; t.body.splice(r, 0, t.body[r - 1].slice()); }, { r: r + 1, c: this.editing ? this.editing.c : 0, caret: 'end' }); }
  dupCol(c) {
    return this.edit((t) => {
      for (const row of [t.header, t.align].concat(t.body)) { while (row.length < t.cols) row.push(''); row.splice(c + 1, 0, row[c]); }
      t.cols++;
    }, { r: 0, c: c + 1, caret: 'end' });
  }
  delRow(r) {
    if (r < 1) return false;
    const n = this.model.body.length;
    return this.edit((t) => { t.body.splice(r - 1, 1); }, this.editing ? { r: Math.min(r, n - 1), c: this.editing.c, caret: 'end' } : null);
  }
  delCol(c) {
    if (this.model.cols <= 1) return false;
    return this.edit((t) => { for (const row of [t.header, t.align].concat(t.body)) row.splice(c, 1); t.cols--; },
      this.editing ? { r: this.editing.r, c: Math.min(c, this.model.cols - 2), caret: 'end' } : null);
  }
  // 몸통 행 옮기기: from 행을 to 자리로 (1 부터)
  moveRow(from, to) {
    if (from < 1 || to < 1 || from === to) return false;
    return this.edit((t) => { const [x] = t.body.splice(from - 1, 1); t.body.splice(to - 1, 0, x); },
      this.editing && this.editing.r === from ? { r: to, c: this.editing.c, caret: 'end' } : null);
  }
  moveCol(from, to) {
    if (from === to || to < 0 || to >= this.model.cols) return false;
    return this.edit((t) => {
      for (const row of [t.header, t.align].concat(t.body)) { while (row.length < t.cols) row.push(''); const [x] = row.splice(from, 1); row.splice(to, 0, x); }
    }, this.editing && this.editing.c === from ? { r: this.editing.r, c: to, caret: 'end' } : null);
  }
  alignCol(c, a) { return this.edit((t) => { while (t.align.length < t.cols) t.align.push(''); t.align[c] = t.align[c] === a ? '' : a; }); }
  sortCol(c, dir) {
    return this.edit((t) => {
      const filled = t.body.filter((r) => sortKey(r[c] || '')), blank = t.body.filter((r) => !sortKey(r[c] || ''));
      filled.sort((x, y) => dir * collator.compare(sortKey(x[c] || ''), sortKey(y[c] || '')));
      t.body = filled.concat(blank);
    });
  }
  tidy() { return this.edit(() => {}); }
  // 엑셀·한글·구글 시트에서 복사한 칸들 (탭으로 나뉜 줄) 을 지금 칸부터 채운다
  pasteGrid(r, c, grid) {
    return this.edit((t) => {
      const need = c + Math.max(...grid.map((g) => g.length));
      while (t.cols < need) { for (const row of [t.header, t.align].concat(t.body)) { while (row.length < t.cols) row.push(''); row.push(''); } t.cols++; }
      grid.forEach((g, i) => {
        const rr = r + i;
        if (rr > 0) while (t.body.length < rr) t.body.push(Array(t.cols).fill(''));
        const row = rr === 0 ? t.header : t.body[rr - 1];
        while (row.length < t.cols) row.push('');
        g.forEach((v, k) => { row[c + k] = escapeCell(v); });
      });
    }, { r: r + grid.length - 1, c: c + Math.max(...grid.map((g) => g.length)) - 1, caret: 'end' });
  }

  /* ---------- 표 밖으로 ---------- */
  leave(dir) {
    const from = this.from();
    if (from == null) return;
    const view = this.view, end = from + this.src.length;
    let pos;
    if (dir < 0 && !from) {
      // 표가 글 맨 앞이면 위에 빈 줄을 만든다 – 표 앞에는 글을 쓸 자리가 없다
      view.dispatch({ changes: { from: 0, insert: '\n' }, selection: { anchor: 0 }, scrollIntoView: true, userEvent: 'input' });
      view.focus();
      return;
    }
    if (dir < 0) pos = from - 1;
    else if (end >= view.state.doc.length) {
      // 표가 글 끝이면 아래에 빈 줄을 만든다
      view.dispatch({ changes: { from: end, insert: '\n' }, selection: { anchor: end + 1 }, userEvent: 'input' });
      view.focus();
      return;
    } else pos = end + 1;
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    view.focus();
  }
  // 표 옆 · 둘레의 빈 곳을 눌렀을 때: 그 줄에서 가장 가까운 칸으로 (왼쪽이면 글 앞, 오른쪽이면 글 뒤)
  editNear(x, y) {
    const far = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0), best = (list, fn) => list.reduce((m, e) => { const d = fn(e.getBoundingClientRect()); return !m || d < m.d ? { e, d } : m; }, null);
    const tr = best(Array.from(this.dom.querySelectorAll('tr')), (r) => far(y, r.top, r.bottom)), td = tr && best(Array.from(tr.e.children), (r) => far(x, r.left, r.right)), el = td && td.e.querySelector('.cm-fl-tcell');
    return !!el && this.startEdit(+el.dataset.r, +el.dataset.c, x < td.e.getBoundingClientRect().left ? 'start' : 'end');
  }
  // 편집기에서 ↑ ↓ 로 들어올 때: x 위치에 맞는 열
  enter(fromTop, x) {
    let c = 0;
    const ths = this.dom.querySelectorAll('thead th');
    ths.forEach((th, i) => { const r = th.getBoundingClientRect(); if (x != null && x >= r.left) c = i; });
    return this.startEdit(fromTop ? 0 : this.rows() - 1, c, 'end');
  }

  /* ---------- 손잡이 ---------- */
  placeGrips(r, c) {
    if (this.readOnly) return;
    const g = this.dom.querySelector('.cm-fl-tgrip.is-row'), gc = this.dom.querySelector('.cm-fl-tgrip.is-col');
    const el = this.cellEl(r, c);
    if (!g || !gc || !el) return;
    this.hover = { r, c };
    const base = this.dom.getBoundingClientRect();
    const td = el.closest('th,td'), tr = td.parentElement;
    const rr = tr.getBoundingClientRect(), cr = td.getBoundingClientRect();
    const tb = this.dom.querySelector('table').getBoundingClientRect();
    const sc = this.dom.querySelector('.cm-fl-tscroll').getBoundingClientRect();
    g.style.top = (rr.top - base.top + rr.height / 2) + 'px';
    g.style.left = (Math.max(tb.left, sc.left) - base.left) + 'px';
    g.dataset.r = r;
    gc.style.left = (Math.min(Math.max(cr.left + cr.width / 2, sc.left), sc.right) - base.left) + 'px';
    gc.style.top = (tb.top - base.top) + 'px';
    gc.dataset.c = c;
    this.dom.classList.add('has-grips');
    this.placeAdds();
  }
  hideGrips() { if (!this.editing) { this.dom.classList.remove('has-grips'); this.hover = null; } }

  menu(x, y, items) {
    const list = items.filter(Boolean);
    if (this.opts.showMenu) { this.opts.showMenu(x, y, list); return; }
    // 앱이 메뉴를 주지 않으면 간단한 메뉴
    const m = document.createElement('div');
    m.className = 'cm-fl-tmenu';
    for (const it of list) {
      if (it === '-') { m.appendChild(document.createElement('hr')); continue; }
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = it.title;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { m.remove(); it.run(); });
      m.appendChild(b);
    }
    document.body.appendChild(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px';
    m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }
  // 계획표: 지금 시각이 든 행에 표시 (앱이 1분마다 다시 부른다)
  markNow() {
    if (!this.planner) return;
    const i = P.nowRow(this.model);
    this.dom.querySelectorAll('tbody > tr').forEach((tr, k) => tr.classList.toggle('is-now', k === i));
  }
  // 계획표 메뉴 (r: 고른 행 – 0 은 머리 행, 없으면 null)
  plannerItems(r) {
    if (!this.planner || !this.opts.plannerItems) return [];
    return [{ label: '계획표' }].concat(this.opts.plannerItems(this, r), ['-']);
  }
  rowItems(r) {
    const last = this.model.body.length;
    return [
      r > 0 && { title: '위에 행 넣기', icon: 'row-insert-top', run: () => this.insertRow(r) },
      { title: '아래에 행 넣기', icon: 'row-insert-bottom', run: () => this.insertRow(r + 1) },
      r > 0 && { title: '행 복제', icon: 'copy', run: () => this.dupRow(r) },
      r > 1 && { title: '행을 위로', icon: 'arrow-up', run: () => this.moveRow(r, r - 1) },
      r > 0 && r < last && { title: '행을 아래로', icon: 'arrow-down', run: () => this.moveRow(r, r + 1) },
      r > 0 && { title: '행 지우기', icon: 'trash', danger: true, run: () => this.delRow(r) }
    ];
  }
  colItems(c) {
    const a = this.model.align[c] || '';
    return [
      { title: '왼쪽에 열 넣기', icon: 'col-insert-left', run: () => this.insertCol(c) },
      { title: '오른쪽에 열 넣기', icon: 'col-insert-right', run: () => this.insertCol(c + 1) },
      { title: '열 복제', icon: 'copy', run: () => this.dupCol(c) },
      c > 0 && { title: '열을 왼쪽으로', icon: 'arrow-left', run: () => this.moveCol(c, c - 1) },
      c < this.model.cols - 1 && { title: '열을 오른쪽으로', icon: 'arrow-right', run: () => this.moveCol(c, c + 1) },
      '-',
      { title: '왼쪽 정렬', icon: 'align-left', checked: a === 'left', run: () => this.alignCol(c, 'left') },
      { title: '가운데 정렬', icon: 'align-center', checked: a === 'center', run: () => this.alignCol(c, 'center') },
      { title: '오른쪽 정렬', icon: 'align-right', checked: a === 'right', run: () => this.alignCol(c, 'right') },
      '-',
      this.model.body.length > 1 && { title: '오름차순 정렬 (가→하, 1→9)', icon: 'sort-asc', run: () => this.sortCol(c, 1) },
      this.model.body.length > 1 && { title: '내림차순 정렬 (하→가, 9→1)', icon: 'sort-desc', run: () => this.sortCol(c, -1) },
      this.model.cols > 1 && { title: '열 지우기', icon: 'trash', danger: true, run: () => this.delCol(c) }
    ];
  }
  tableItems() {
    return [
      { title: '칸 너비 맞춰 정리', icon: 'table', run: () => this.tidy() },
      { title: '마크다운 원문으로 고치기', icon: 'code', run: () => this.source() }
    ];
  }
  // 원문 보기: 표 안에 커서를 둔다 (편집 도구 막대가 뜬다)
  source() {
    const from = this.from();
    if (from == null) return;
    this.view.dispatch({ selection: { anchor: from + Math.min(this.src.indexOf('\n') < 0 ? this.src.length : this.src.indexOf('\n'), Math.max(1, this.src.search(/\|/) + 2)) }, scrollIntoView: true });
    this.view.focus();
  }
  cleanMenu(items) {
    // 앞뒤·겹친 구분선 빼기
    const out = [];
    for (const it of items.filter(Boolean)) { if (it === '-' && (!out.length || out[out.length - 1] === '-')) continue; out.push(it); }
    while (out[out.length - 1] === '-') out.pop();
    return out;
  }

  /* ---------- 이벤트 ---------- */
  listen() {
    const dom = this.dom;
    const cellOf = (t) => t && t.closest && t.closest('.cm-fl-tcell');
    const on = (type, fn, opt) => dom.addEventListener(type, fn, opt);

    on('mousedown', (e) => {
      if (e.target.closest('.cm-fl-tgrip, .cm-fl-tadd')) { e.preventDefault(); return; }
      if (this.widget.ignoreEvent(e) === false) return;           // 링크·태그는 편집기가 연다
      const el = cellOf(e.target) || (e.target.closest('th,td') && e.target.closest('th,td').querySelector('.cm-fl-tcell'));
      if (e.button !== 0) return;
      if (!el) {
        const sc = e.target.closest('.cm-fl-tscroll');
        if (sc && e.clientY > sc.getBoundingClientRect().top + sc.clientHeight) return;      // 가로 스크롤 막대
        e.preventDefault(); this.editNear(e.clientX, e.clientY);
        return;
      }
      if (el.classList.contains('is-editing')) return;           // 편집 중인 칸은 브라우저가 커서를 놓는다
      e.preventDefault();
      // 글자 그대로인 칸이면 누른 자리에 커서
      let at = 'end';
      const raw = this.raw(+el.dataset.r, +el.dataset.c);
      if (raw && el.textContent === raw) {
        const p = document.caretPositionFromPoint ? document.caretPositionFromPoint(e.clientX, e.clientY) : null;
        const rg = !p && document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
        const node = p ? p.offsetNode : rg && rg.startContainer, off = p ? p.offset : rg && rg.startOffset;
        if (node && el.contains(node)) { const r2 = document.createRange(); r2.selectNodeContents(el); r2.setEnd(node, off); at = r2.toString().length; }
      }
      this.startEdit(+el.dataset.r, +el.dataset.c, at);
    });
    on('mousemove', (e) => {
      if (this.drag) return;
      const td = e.target.closest && e.target.closest('th,td');
      const el = td && td.querySelector('.cm-fl-tcell');
      if (el && !this.editing) this.placeGrips(+el.dataset.r, +el.dataset.c);
      else if (el && this.editing && !(this.hover && this.hover.r === +el.dataset.r && this.hover.c === +el.dataset.c)) this.placeGrips(+el.dataset.r, +el.dataset.c);
    });
    on('mouseenter', () => this.placeAdds());
    on('mouseleave', () => {
      if (this.drag) return;
      if (this.editing) this.placeGrips(this.editing.r, this.editing.c);
      else this.hideGrips();
    });
    on('focusout', (e) => {
      if (this.rebuilding) return;
      const el = cellOf(e.target);
      if (!el || !el.classList.contains('is-editing')) return;
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      if (this.composing) { this.composing = false; this.commit(el); }
      if (this.editing && this.editing.r === +el.dataset.r && this.editing.c === +el.dataset.c) this.editing = null;
      this.endCell(el);
      if (!dom.contains(e.relatedTarget)) this.hideGrips();
    });
    on('input', (e) => {
      const el = cellOf(e.target);
      if (!el || e.isComposing || this.composing) return;
      this.commit(el);
      this.suggest(el);
      this.mathTip(el);
    });
    // 칸 안에서 커서를 옮기면 (화살표 · 누르기) 수식 미리보기를 따라 바꾼다
    on('keyup', (e) => { const el = cellOf(e.target); if (el && el.classList.contains('is-editing') && !this.composing) this.mathTip(el); });
    on('mouseup', (e) => { const el = cellOf(e.target); if (el && el.classList.contains('is-editing')) setTimeout(() => this.mathTip(el), 0); });
    on('compositionstart', () => { this.composing = true; });
    on('compositionend', (e) => { this.composing = false; const el = cellOf(e.target); if (el) { this.commit(el); this.suggest(el); this.mathTip(el); } });
    on('paste', (e) => {
      const el = cellOf(e.target);
      if (!el || !el.classList.contains('is-editing')) return;
      e.preventDefault();
      const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
      if (lines.length > 1 && lines.some((l) => l.includes('\t')) || (lines.length === 1 && lines[0].includes('\t'))) {
        this.pasteGrid(+el.dataset.r, +el.dataset.c, lines.map((l) => l.split('\t')));
        return;
      }
      document.execCommand('insertText', false, lines.join('\n'));
    });
    on('contextmenu', (e) => {
      const td = e.target.closest && e.target.closest('th,td');
      const el = td && td.querySelector('.cm-fl-tcell');
      if (!el || this.readOnly) return;
      const cr = el.classList.contains('is-editing') && this.caret(el);
      if (cr && cr.end > cr.start) return;                     // 고른 글이 있으면 브라우저 메뉴 (복사·붙여넣기)
      e.preventDefault(); e.stopPropagation();
      const r = +el.dataset.r, c = +el.dataset.c;
      this.menu(e.clientX, e.clientY, this.cleanMenu(this.plannerItems(r).concat([{ label: '행' }], this.rowItems(r), ['-', { label: '열' }], this.colItems(c), ['-'], this.tableItems())));
    });
    on('keydown', (e) => this.onKey(e));
    // 넓은 표를 옆으로 넘기면 + 자리를 다시 (끝까지 넘기면 열 + 가 다시 보인다)
    on('scroll', () => { cancelAnimationFrame(this.addRaf); this.addRaf = requestAnimationFrame(() => this.placeAdds()); }, true);
    // 손잡이: 누르면 메뉴, 끌면 옮기기
    on('pointerdown', (e) => {
      const chip = e.target.closest && e.target.closest('.cm-fl-planner-chip');
      if (chip) {
        e.preventDefault();
        const rc = chip.getBoundingClientRect();
        this.menu(rc.left, rc.bottom + 4, this.cleanMenu(this.plannerItems(this.editing ? this.editing.r : null)));
        return;
      }
      const grip = e.target.closest && e.target.closest('.cm-fl-tgrip');
      const add = e.target.closest && e.target.closest('.cm-fl-tadd');
      if (add) {
        e.preventDefault();
        if (add.classList.contains('is-col')) this.insertCol(this.model.cols);
        else this.insertRow(this.rows());
        return;
      }
      if (!grip || e.button !== 0) return;
      e.preventDefault();
      const isRow = grip.classList.contains('is-row');
      const idx = +(isRow ? grip.dataset.r : grip.dataset.c);
      this.drag = { isRow, idx, x: e.clientX, y: e.clientY, moved: false, to: idx, id: e.pointerId };
      try { grip.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
      const move = (ev) => this.dragMove(ev);
      const up = (ev) => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        const d = this.drag; this.drag = null;
        dom.classList.remove('is-dragging');
        dom.querySelectorAll('.is-drag-src').forEach((x) => x.classList.remove('is-drag-src'));
        const drop = dom.querySelector('.cm-fl-tdrop'); if (drop) drop.hidden = true;
        if (!d || ev.type === 'pointercancel') return;
        if (d.moved) { if (d.isRow) this.moveRow(d.idx, d.to); else this.moveCol(d.idx, d.to); return; }
        const r = grip.getBoundingClientRect();
        const items = d.isRow ? this.plannerItems(d.idx).concat(this.rowItems(d.idx)) : this.colItems(d.idx);
        this.menu(r.right + 4, r.top, this.cleanMenu(items.concat(['-'], this.tableItems())));
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
  }
  dragMove(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
      if (d.isRow && d.idx < 1) return;                          // 머리 행은 옮기지 않는다
      d.moved = true;
      this.dom.classList.add('is-dragging');
      if (d.isRow) this.dom.querySelectorAll('tbody tr')[d.idx - 1].classList.add('is-drag-src');
      else this.dom.querySelectorAll('tr').forEach((tr) => { const cell = tr.children[d.idx]; if (cell) cell.classList.add('is-drag-src'); });
    }
    const base = this.dom.getBoundingClientRect();
    const tb = this.dom.querySelector('table').getBoundingClientRect();
    const drop = this.dom.querySelector('.cm-fl-tdrop');
    if (d.isRow) {
      const trs = Array.from(this.dom.querySelectorAll('tbody tr'));
      let to = trs.length;
      for (let i = 0; i < trs.length; i++) { const r = trs[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { to = i + 1; break; } }
      // to: 이 행 앞에 놓는다 (1 부터). 옮긴 뒤의 번호로 바꾼다
      const line = to <= trs.length ? trs[to - 1].getBoundingClientRect().top : trs[trs.length - 1].getBoundingClientRect().bottom;
      d.to = Math.max(1, Math.min(trs.length, to > d.idx ? to - 1 : to));
      Object.assign(drop.style, { left: (tb.left - base.left) + 'px', top: (line - base.top - 1) + 'px', width: tb.width + 'px', height: '3px' });
    } else {
      const ths = Array.from(this.dom.querySelectorAll('thead th'));
      let to = ths.length;
      for (let i = 0; i < ths.length; i++) { const r = ths[i].getBoundingClientRect(); if (e.clientX < r.left + r.width / 2) { to = i; break; } }
      const x = to < ths.length ? ths[to].getBoundingClientRect().left : ths[ths.length - 1].getBoundingClientRect().right;
      d.to = Math.max(0, Math.min(ths.length - 1, to > d.idx ? to - 1 : to));
      Object.assign(drop.style, { left: (x - base.left - 1) + 'px', top: (tb.top - base.top) + 'px', width: '3px', height: tb.height + 'px' });
    }
    drop.hidden = false;
  }
  onKey(e) {
    const el = e.target.closest && e.target.closest('.cm-fl-tcell.is-editing');
    if (!el) return;
    if (e.isComposing || e.keyCode === 229) return;
    const r = +el.dataset.r, c = +el.dataset.c;
    const rows = this.rows(), cols = this.model.cols;
    const mod = e.ctrlKey || e.metaKey;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    const cr = this.caret(el) || { start: 0, end: 0 };
    const len = el.textContent.length;
    const k = e.key;
    if (this.sug && this.sug.el === el && !mod && !e.altKey) {
      const n = this.sug.list.length;
      if (k === 'ArrowDown' || k === 'ArrowUp') { stop(); this.sug.i = (this.sug.i + (k === 'ArrowDown' ? 1 : n - 1)) % n; this.drawSuggest(); return; }
      if ((k === 'Enter' || k === 'Tab') && !e.shiftKey) { stop(); this.acceptSuggest(this.sug.i); return; }
      if (k === 'Escape') { stop(); this.closeSuggest(); return; }
    }
    if (k === 'Tab' && !mod && !e.altKey) {
      stop();
      if (!e.shiftKey) {
        if (c + 1 < cols) this.startEdit(r, c + 1, 'all');
        else if (r + 1 < rows) this.startEdit(r + 1, 0, 'all');
        else this.edit((t) => { t.body.push(Array(t.cols).fill('')); }, { r: rows, c: 0, caret: 'end' });   // 마지막 칸 → 새 행
      } else if (c > 0) this.startEdit(r, c - 1, 'all');
      else if (r > 0) this.startEdit(r - 1, cols - 1, 'all');
      return;
    }
    if (k === 'Enter' && !mod && !e.altKey) {
      stop();
      if (e.shiftKey) { document.execCommand('insertText', false, '<br>'); return; }   // 칸 안 줄바꿈
      if (r + 1 < rows) this.startEdit(r + 1, c, 'end');
      else this.insertRow(rows);                                // 마지막 행 → 새 행
      return;
    }
    if (k === 'Enter' && mod) { stop(); this.insertRow(r + 1); return; }    // Ctrl+Enter: 아래에 새 행
    if (k === 'Escape') { stop(); this.leave(1); return; }
    if (mod && !e.altKey && (k === 'z' || k === 'Z' || e.code === 'KeyZ')) { stop(); this.commit(el); (e.shiftKey ? redo : undo)(this.view); return; }
    if (mod && !e.altKey && (k === 'y' || e.code === 'KeyY')) { stop(); redo(this.view); return; }
    if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyA') { stop(); this.setCaret(el, 0, len); return; }   // 모두 고르기: 이 칸만
    if (mod && !e.altKey && !e.shiftKey && (e.code === 'KeyB' || e.code === 'KeyI')) { stop(); this.wrap(el, e.code === 'KeyB' ? '**' : '*'); return; }
    if (e.shiftKey || mod || e.altKey) return;
    if (k === 'ArrowUp') { stop(); if (r > 0) this.startEdit(r - 1, c, 'end'); else this.leave(-1); return; }
    if (k === 'ArrowDown') { stop(); if (r + 1 < rows) this.startEdit(r + 1, c, 'end'); else this.leave(1); return; }
    if (k === 'ArrowLeft' && cr.start === 0 && cr.end === 0) {
      stop();
      if (c > 0) this.startEdit(r, c - 1, 'end'); else if (r > 0) this.startEdit(r - 1, cols - 1, 'end'); else if (this.from()) this.leave(-1);        // 글 맨 앞의 표: 첫 칸에서 더 왼쪽은 없다 (위로 나가는 것은 ↑)
      return;
    }
    if (k === 'ArrowRight' && cr.start === len && cr.end === len) {
      stop();
      if (c + 1 < cols) this.startEdit(r, c + 1, 'start'); else if (r + 1 < rows) this.startEdit(r + 1, 0, 'start'); else this.leave(1);
    }
  }
  // 고른 글을 open … close 로 감싸거나 벗긴다 (편집기와 같은 규칙 – inline-mark.js). 형광펜 색처럼 여는 · 닫는 기호가 다를 수 있다 (=={red} … ==)
  //  range: 칸 밖(색 고르기 창 등)에 다녀오느라 잃은 고른 범위
  wrap(el, open, close = open, range = null) {
    const cr = range || this.caret(el) || { start: el.textContent.length, end: el.textContent.length };
    const s = el.textContent, r = toggleInline(s, cr.start, cr.end, open, close, { expand: /^(\*\*?|==.*|\+\+|~~|`)$/.test(open) });
    if (!r) return;
    el.textContent = s.slice(0, r.from) + r.insert + s.slice(r.to);
    this.setCaret(el, r.sel[0], r.sel[1]);
    this.commit(el);
  }
  destroy() { this.drag = null; this.closeSuggest(); this.closeMathTip(); }

  /* ---------- 칸 안 수식 미리보기 (편집기의 줄 안 수식 말풍선과 같게) ---------- */
  mathTip(el) {
    const render = this.opts.renderMath;
    const lt = this.opts.latex || {};                // 설정 → 수식 · LaTeX 의 “수식 미리보기” 를 따른다
    const cr = render && lt.tip !== false && lt.suite !== false ? this.caret(el) : null;
    if (!cr) { this.closeMathTip(); return; }
    // 칸 글에서 $…$ 짝 (\$ · $$ 는 빼고) – 커서가 그 안에 있으면
    const t = el.textContent, at = cr.end;
    let hit = null;
    for (let i = 0, open = -1; i < t.length; i++) {
      if (t[i] === '\\') { i++; continue; }
      if (t[i] !== '$') continue;
      if (t[i + 1] === '$') { i++; continue; }
      if (open < 0) { open = i; continue; }
      if (at > open && at <= i) { hit = t.slice(open + 1, i); break; }
      open = -1;
    }
    if (hit == null || !hit.trim()) { this.closeMathTip(); return; }
    if (!this.tipEl) {
      const box = document.createElement('div');
      box.className = 'cm-fl-math-tip cm-fl-cell-math-tip';
      box.style.position = 'fixed'; box.style.zIndex = '190'; box.style.pointerEvents = 'none';
      this.tipEl = box;
      this.tipClose = () => this.closeMathTip();
      window.addEventListener('scroll', this.tipClose, true);
      document.body.appendChild(box);
    }
    if (this.tipTex !== hit) { this.tipTex = hit; this.tipEl.innerHTML = render(hit.trim(), false, this.view.state.doc); }
    // 칸 위에 (자리가 없으면 아래에)
    const r = (el.closest('th,td') || el).getBoundingClientRect(), h = this.tipEl.offsetHeight, w = this.tipEl.offsetWidth;
    const top = r.top - h - 6 < 4 ? r.bottom + 6 : r.top - h - 6;
    this.tipEl.style.top = top + 'px';
    this.tipEl.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 4)) + 'px';
  }
  closeMathTip() {
    this.tipTex = null;
    if (this.tipEl) { this.tipEl.remove(); this.tipEl = null; window.removeEventListener('scroll', this.tipClose, true); }
  }

  /* ---------- 칸 안 [[링크 자동완성 (칸은 편집기가 아니라 편집기의 자동완성이 닿지 않는다) ---------- */
  suggest(el) {
    const o = this.opts;
    const cr = o.linkTargets && el.classList.contains('is-editing') ? this.caret(el) : null;
    const m = cr && cr.start === cr.end && /\[\[([^\[\]|#\n]*)$/.exec(el.textContent.slice(0, cr.start));
    if (!m) { this.closeSuggest(); return; }
    const q = m[1].trim();
    const fuzzy = o.fuzzy || ((a, t) => (t.toLowerCase().includes(a.toLowerCase()) ? { score: 1 } : null));
    let list = o.linkTargets(false);
    if (q) list = list.map((t) => ({ t, m: fuzzy(q, t.label) })).filter((x) => x.m).sort((a, b) => b.m.score - a.m.score).map((x) => x.t);
    list = list.slice(0, 12);
    if (!list.length) { this.closeSuggest(); return; }
    this.sug = { el, from: m.index + 2, to: cr.start, list, i: 0 };
    this.drawSuggest();
  }
  drawSuggest() {
    const sg = this.sug;
    if (!this.sugEl) {
      const box = document.createElement('div');
      box.className = 'cm-tooltip cm-tooltip-autocomplete cm-fl-cell-suggest';
      box.addEventListener('mousedown', (e) => {
        e.preventDefault();                      // 칸의 초점을 지킨다
        const li = e.target.closest('li');
        if (li) this.acceptSuggest(+li.dataset.i);
      });
      this.sugEl = box;
      this.sugClose = () => this.closeSuggest();
      window.addEventListener('scroll', this.sugClose, true);
      window.addEventListener('resize', this.sugClose);
      document.body.appendChild(box);
    }
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    this.sugEl.innerHTML = '<ul role="listbox">' + sg.list.map((t, i) => '<li role="option" data-i="' + i + '"' + (i === sg.i ? ' aria-selected="true"' : '') + '><span class="cm-completionLabel">' + esc(t.label) + '</span>' +
      (t.detail ? '<span class="cm-completionDetail">' + esc(t.detail) + '</span>' : '') + '</li>').join('') + '</ul>';
    // 커서 바로 아래에 (화면 아래가 모자라면 위에)
    const sel = document.getSelection();
    let rect = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    if (!rect || (!rect.width && !rect.height)) rect = sg.el.getBoundingClientRect();
    const box = this.sugEl;
    box.style.position = 'fixed';
    box.style.zIndex = '200';
    const h = box.offsetHeight, w = box.offsetWidth;
    const top = rect.bottom + 4 + h > innerHeight ? Math.max(4, rect.top - 4 - h) : rect.bottom + 4;
    box.style.top = top + 'px';
    box.style.left = Math.max(4, Math.min(rect.left, innerWidth - w - 4)) + 'px';
    const on = box.querySelector('li[aria-selected]');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
  acceptSuggest(i) {
    const sg = this.sug;
    if (!sg) return;
    const t = sg.list[i];
    const s0 = sg.el.textContent, after = s0.slice(sg.to);
    const closed = after.startsWith(']]');
    sg.el.textContent = s0.slice(0, sg.from) + t.label + (closed ? '' : ']]') + after;
    const at = sg.from + t.label.length + 2;      // ]] 뒤로
    this.setCaret(sg.el, at, at);
    this.closeSuggest();
    this.commit(sg.el);
  }
  closeSuggest() {
    this.sug = null;
    if (this.sugEl) {
      this.sugEl.remove(); this.sugEl = null;
      window.removeEventListener('scroll', this.sugClose, true);
      window.removeEventListener('resize', this.sugClose);
    }
  }
}

/** 편집기에서 ↑ ↓ 로 표에 들어가기 – 바로 다음(앞) 줄이 격자 표이면 그 표의 칸을 연다 */
/** 문서 자리 from 에서 시작하는 격자 */
export function gridAt(view, from) {
  for (const dom of view.contentDOM.querySelectorAll('.cm-fl-tgrid')) { const st = dom._flGrid; if (st && st.from() === from) return st; }
  return null;
}
/** 화면의 그 높이에 걸친 격자에서 가장 가까운 칸을 고치기 시작한다 */
export function gridNear(view, x, y) {
  for (const dom of view.contentDOM.querySelectorAll('.cm-fl-tgrid')) { const r = dom.getBoundingClientRect(); if (y >= r.top && y <= r.bottom && dom._flGrid) return dom._flGrid.editNear(x, y); }
  return false;
}
export function enterGrid(view, forward) {
  const sel = view.state.selection;
  if (sel.ranges.length > 1 || !sel.main.empty) return false;
  const grids = view.contentDOM.querySelectorAll('.cm-fl-tgrid');
  if (!grids.length) return false;
  const { doc } = view.state;
  const head = sel.main.head;
  const line = doc.lineAt(head);
  // 줄이 화면에서 여러 줄로 감겨 있으면 마지막(첫) 화면 줄에서만 들어간다
  const leaves = () => doc.lineAt(view.moveVertically(sel.main, forward).head).number !== line.number;
  for (const dom of grids) {
    const st = dom._flGrid;
    const from = st && st.from();
    if (from == null) continue;
    const to = from + st.src.length;
    const hit = forward ? head === from || (line.number < doc.lines && line.to + 1 === from && leaves())
      : head === to || (line.number > 1 && line.from - 1 === to && leaves());
    if (!hit) continue;
    const c = view.coordsAtPos(head);
    return st.enter(forward, c ? c.left : null);
  }
  return false;
}
