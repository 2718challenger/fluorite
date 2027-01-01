// 목록 · 인용 줄 읽기, 단계 바꾸기, 번호 다시 매기기 – 바깥 import 가 없는 순수 함수 (test/lists.test.js)
//  get(i) → i 번째 줄의 글 (없으면 null). 들여쓰기는 칸 수로 센다 (탭은 네 칸 단위 – CommonMark)

/** 줄 머리의 인용 표시 (> > ) */
export const QUOTE = /^(?:[ ]{0,3}>[ ]?)*/;
const ITEM = /^([ \t]*)([-*+]|(\d{1,9})([.)]))([ \t]+|$)/;
/** 공백의 너비(칸). from 칸에서 시작한다 – 탭은 그 줄에서 4의 배수인 칸까지 간다 */
export const cols = (ws, from = 0) => { let n = from; for (const c of ws) n += c === '\t' ? 4 - (n % 4) : 1; return n - from; };
// 인용 표시 뒤 들여쓰기의 너비 (“> ” 다음의 탭은 두 칸, “>” 에 바로 붙은 탭은 한 칸을 표시에 내준다)
const width = (quote, ws) => cols(ws, quote.length) - (quote.endsWith('>') && ws[0] === '\t' ? 1 : 0);
/** 줄을 { depth: 인용 깊이, quote, ws: 들여쓰기, ind: 그 칸 수, body: 나머지 글 } 로 */
export function partsOf(text) {
  const quote = QUOTE.exec(text)[0], rest = text.slice(quote.length), ws = /^[ \t]*/.exec(rest)[0];
  return { depth: quote.replace(/[^>]/g, '').length, quote, ws, ind: width(quote, ws), body: rest.slice(ws.length) };
}
/**
 * 인용 · 목록 안의 블록(코드 · 수식 …)에서 줄 머리가 끝나는 자리 – 그 뒤부터가 글이다.
 * head: 블록 첫 줄에서 블록 앞에 있는 글(“> - ”), text: 그 블록의 다른 줄. 목록 표시의 너비만큼은 들여쓰기가 목록 몫이다
 */
export function leadOf(head, text) {
  const segs = head.split('>'); let k = 0;
  for (let i = 0; i < segs.length; i++) {
    if (i && text[k] === ' ') k++;
    const share = cols(segs[i].slice(i && segs[i][0] === ' ' ? 1 : 0)); let n = 0;
    while (/[ \t]/.test(text[k] || '') && n < share) { n += text[k] === '\t' ? 4 - (n % 4) : 1; k++; }
    if (i === segs.length - 1) break;
    const mark = /^ {0,3}>/.exec(text.slice(k)); if (!mark) break;
    k += mark[0].length;
  }
  return k;
}
/** 목록 항목이면 { depth, ind: 들여쓰기 칸, content: 글이 시작하는 칸, num: 번호(글머리면 null), delim, at: 표시가 시작하는 자리, len: 번호 길이 } */
export function itemOf(text) {
  if (text == null) return null;
  const q = QUOTE.exec(text)[0], m = ITEM.exec(text.slice(q.length));
  if (!m) return null;
  const ind = width(q, m[1]), end = ind + m[2].length, gap = cols(m[5], q.length + end), empty = q.length + m[0].length === text.length;
  return { depth: q.replace(/[^>]/g, '').length, ind, content: end + (empty || gap > 4 ? 1 : gap), num: m[3] == null ? null : +m[3], delim: m[4] || '', at: q.length + m[1].length, len: (m[3] || '').length };
}
const blank = (t) => t != null && !t.replace(QUOTE, '').trim();
// 그 항목에 딸린 줄(더 깊이 들여 쓴 글 · 하위 항목)인가. far: 빈 줄 뒤라면 글 자리까지 들여 써야 한다
function under(text, it, far) {
  if (text == null || blank(text)) return false;
  const p = partsOf(text);
  return p.depth === it.depth && p.ind >= (far ? it.content : it.ind + 1);
}
/** i 줄의 항목(it)과 거기 딸린 줄이 끝나는 줄 – 사이의 빈 줄도 넘어간다 */
export function blockEnd(get, i, it = itemOf(get(i))) {
  let end = i;
  for (let k = i + 1, gap = false; it && get(k) != null; k++) {
    if (blank(get(k))) { if (partsOf(get(k)).depth !== it.depth) break; gap = true; continue; }
    if (!under(get(k), it, gap)) break;
    end = k; gap = false;
  }
  return end;
}
const CLOSER = /^(?:#{1,6}(?:[ \t]|$)|`{3}|~{3}|\$\$|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;
/** i 줄의 항목이 놓인 자리: { it, parent: 윗 항목, sibling: 바로 앞 형제, child: 그 형제의 마지막 하위 항목 } (없으면 null) */
export function placeOf(get, i, max = 3000) {
  const it = itemOf(get(i)), chain = [];                     // chain: 바로 윗줄까지 열려 있는 항목들 (깊은 것부터)
  let cur = null, limit = Infinity;
  for (let k = i - 1; k > i - max && limit > 0 && (!cur || cur.ind > 0); k--) {
    const t = get(k); if (t == null) break;
    const p = partsOf(t); if (p.depth !== it.depth) break;
    if (!p.body) continue;
    const x = itemOf(t);
    if (!x) { const up = get(k - 1); if (CLOSER.test(p.body) || up == null || blank(up)) limit = Math.min(limit, p.ind); continue; }       // 빈 줄 뒤의 글 · 제목은 그보다 깊은 목록을 끝낸다
    if (x.content <= limit && (!cur || cur.ind >= x.content)) { cur = x; cur.line = k; chain.push(cur); }
  }
  let parent = null, sibling = null, child = null;
  for (const x of chain) { if (x.content > it.ind) { child = sibling; sibling = x; } else { parent = x; break; } }
  return { it, parent, sibling, child };
}

/* ------------------------------------------------------------------
 * 들여쓰기
 * ------------------------------------------------------------------ */
/** 들여쓰기 ws 의 너비를 by 칸만큼 – 있던 탭 · 공백은 되도록 그대로. quote: 그 앞의 인용 표시 */
export function reindent(ws, by, unit, quote = '') {
  const want = Math.max(0, width(quote, ws) + by), is = (s) => width(quote, s) === want, tab = unit === '\t';
  const tabs = () => { let s = ''; while (width(quote, s + '\t') <= want) s += '\t'; return s + ' '.repeat(want - width(quote, s)); };
  if (by > 0) { for (const add of [tab && '\t', tab && '\t\t', ' '.repeat(by)]) if (add && is(add + ws)) return add + ws; }
  else for (let k = 0; k <= ws.length; k++) if (is(ws.slice(k))) return ws.slice(k);
  return tab || ws.includes('\t') ? tabs() : ' '.repeat(want);
}
/** 줄 i 부터 end 까지를 by 칸 옮긴 글 [[줄, 새 글]] */
export function shiftRows(get, i, end, by, unit) {
  const out = [];
  for (let k = i; k <= end; k++) { const p = partsOf(get(k)); if (p.body) out.push([k, p.quote + reindent(p.ws, by, unit, p.quote) + p.body]); }
  return out;
}
/**
 * 고른 줄(rows)의 항목을 한 단계 들여(dir 1) · 내어(-1) 쓴다. 딸린 줄은 같이 움직인다.
 * 바로 앞에 형제가 없으면 더 들여 쓰지 않는다 – 그러면 목록이 아니라 윗글에 이어진 글(또는 코드)이 되어 버린다.
 * 돌려주는 값: { rows: Map(줄 → 새 글), touched: renumber 에 넘길 것 }
 */
export function shiftItems(get, rows, dir, unit) {
  const now = new Map(), read = (i) => (now.has(i) ? now.get(i) : get(i)), touched = [], size = cols(unit);
  let done = -Infinity;
  for (const i of rows) {
    const it = i > done && itemOf(read(i)); if (!it) continue;
    const { parent, sibling, child } = placeOf(read, i), step = parent && it.ind - parent.ind < 8 ? it.ind - parent.ind : size;
    let want = it.ind;
    if (dir > 0 && sibling) {
      const p = partsOf(read(i)), q = p.quote.length;
      if (child) want = child.ind;
      else if (unit === '\t' && !p.ws.includes(' ')) want = Math.ceil((q + sibling.content) / 4) * 4 - q;        // 탭으로 들여 쓰는 목록: 형제의 글 자리를 넘는 첫 탭 자리
      else want = Math.min(Math.max(it.ind + step, sibling.content), sibling.content + 3);
    }
    if (dir < 0) want = !parent ? Math.max(0, it.ind - size) : it.ind >= parent.content + 4 ? Math.max(parent.ind + size, parent.content) : parent.ind;
    const end = done = blockEnd(read, i, it);
    if (want === it.ind) continue;
    touched.push({ at: i, span: end - i, ind: it.ind, num: it.num });
    for (let k = i + 1; k <= end; k++) { const x = itemOf(read(k)); if (x) touched.push({ at: k, ind: x.ind, num: x.num, along: true }); }
    for (const [k, t] of shiftRows(read, i, end, want - it.ind, unit)) now.set(k, t);
  }
  return { rows: now, touched };
}

/* ------------------------------------------------------------------
 * 자리 바꾸기
 * ------------------------------------------------------------------ */
/**
 * [a, z] 줄(목록 항목들)을 딸린 줄까지 통째로 위(-1) · 아래(1)로. 같은 단계의 이웃 항목이면 그 딸린 줄까지 한꺼번에 건너뛰고, 사이의 빈 줄은 그 자리에 남는다.
 * 이웃이 더 얕은 항목이면 그 글만 건너뛴다(윗 항목 위로 · 다음 항목의 하위로). 새 자리에서 너무 깊으면 맞는 단계로 당긴다.
 * 돌려주는 값: { mine: [처음, 끝], theirs: [처음, 끝], to: 옮겨 간 첫 줄, fix: [[옮기기 전 줄, 새 글]], touched } – 갈 곳이 없으면 {}, 목록이 아니면 null
 */
export function moveRows(get, a, z, dir, unit) {
  const first = itemOf(get(a)); if (!first) return null;
  let it = first; for (let i = a; i <= z; i++) { const x = itemOf(get(i)); if (x && x.depth === it.depth && x.ind < it.ind) it = x; }       // 고른 것 가운데 가장 얕은 항목이 기준
  const end = blockEnd(get, z, it), empty = (i) => blank(get(i)) && partsOf(get(i)).depth === it.depth;
  let p, q;
  if (dir > 0) {
    let k = end + 1; while (empty(k)) k++;
    const x = itemOf(get(k));
    if (x && x.depth === it.depth) { p = k; q = x.ind === it.ind ? blockEnd(get, k, x) : k; if (q === k) for (let j = k + 1; x.ind !== it.ind && (empty(j) || (under(get(j), x, empty(j - 1)) && !itemOf(get(j)))); j++) if (!empty(j)) q = j; }
    else if (get(end + 1) == null) return {};
    else p = q = end + 1;
  } else {
    let e = a - 1; while (empty(e)) e--;
    let k = e; while (get(k) != null && (empty(k) || under(get(k), it, empty(k - 1)) || (!itemOf(get(k)) && partsOf(get(k)).ws && partsOf(get(k)).depth === it.depth))) k--;
    const x = itemOf(get(k));
    if (x && x.depth === it.depth && blockEnd(get, k, x) >= e) { p = k; q = e; }
    else if (get(a - 1) == null) return {};
    else p = q = a - 1;
  }
  const rows = (i, j) => { const o = []; for (; i <= j; i++) o.push(i); return o; };
  const lo = Math.min(a, p), order = dir > 0 ? [].concat(rows(p, q), rows(end + 1, p - 1), rows(a, end)) : [].concat(rows(a, end), rows(q + 1, a - 1), rows(p, q));
  const now = (i) => get(i < lo || i >= lo + order.length ? i : order[i - lo]), where = (i) => lo + order.indexOf(i), to = where(a);
  // 들여쓰기를 새 자리에 맞춘다 – 윗 항목이 없어졌거나(맨 위로) 너무 깊으면 목록이 깨지고, 새 이웃과 칸이 어긋나도 보기 흉하다
  const over = itemOf(get(p)), cross = !!over && over.ind < it.ind;                     // 윗 항목을 넘어 다른 목록으로 가는가
  const was = placeOf(get, a).parent, { parent, sibling } = placeOf(now, to);
  let want = first.ind, fix = [], k = to + end - a + 1; while (empty(order[k - lo]) || (k >= lo + order.length && empty(k))) k++;
  const next = itemOf(now(k)), kid = parent && next && next.depth === it.depth && next.ind >= parent.content && next.ind < parent.content + 4 ? next : null;
  if (!parent && was) want = sibling ? sibling.ind : Math.min(was.ind, first.ind);
  else if (parent && cross && first.ind === it.ind && (sibling || kid)) want = (sibling || kid).ind;
  else if (parent && first.ind >= parent.content + 4) want = Math.max(parent.ind + (was ? first.ind - was.ind : cols(unit)), parent.content);
  if (want !== first.ind) fix = shiftRows(now, to, Math.min(blockEnd(now, to), to + end - a), want - first.ind, unit).map(([k, t]) => [order[k - lo], t]);
  // 번호: 윗 항목을 넘어가면 살던 목록에서 나가(gone) 다른 목록에 새로 들어간다(-1)
  const touched = [];
  for (const i of rows(a, end)) {
    const x = itemOf(get(i)); if (!x || x.num == null || (x.ind !== it.ind && i !== a)) continue;
    touched.push({ at: where(i), ind: cross ? -1 : x.ind, num: x.num });
    if (cross && dir < 0) touched.push({ at: lo + order.length, ind: x.ind, num: x.num, gone: true });       // 아래로 넘어간 것은 마지막 항목이라 남은 번호가 바뀌지 않는다
  }
  if (over && over.num != null && over.ind === it.ind) touched.push({ at: where(p), ind: over.ind, num: over.num });
  return { mine: [a, end], theirs: [p, q], to, fix, touched };
}

/* ------------------------------------------------------------------
 * 번호
 * ------------------------------------------------------------------ */
/**
 * 번호를 다시 매긴다. lines: 목록 둘레의 줄들(고친 뒤)
 * touched: 손댄 항목 [{ at: 줄(0부터), span: 딸린 줄 수, ind: 고치기 전 들여쓰기(새로 생긴 줄이면 -1), num: 고치기 전 번호, gone: 지웠으면 true, along: 윗 항목을 따라 움직였으면 true }]
 * 차례대로 매겨져 있던 목록만 맞춘다 – 3. 7. 12. 처럼 일부러 띄엄띄엄 쓴 번호(문제 번호)와 1. 1. 1. 로 쓰는 목록은 그대로 둔다.
 * 돌려주는 값: [{ at, from, to, insert }] (줄 안의 자리)
 */
export function renumber(lines, touched) {
  const lists = []; let open = [], gap = false;
  lines.forEach((text, at) => {
    if (blank(text)) { gap = true; return; }
    const it = itemOf(text), ind = it ? it.ind : partsOf(text).ind;
    if (!it) { if (gap) open = open.filter((s) => s.content <= ind); gap = false; return; }            // 빈 줄 뒤의 보통 글은 목록을 끝낸다
    gap = false;
    open = open.filter((s) => s.depth === it.depth && (s.content <= ind || s.ind === ind));
    let top = open[open.length - 1];
    if (top && top.ind === ind && top.delim !== it.delim) { open.pop(); top = null; }                  // 글머리 ↔ 번호, 1. ↔ 1) 은 다른 목록
    if (!top || top.ind !== ind) { top = { ind, depth: it.depth, delim: it.delim, items: [] }; open.push(top); if (it.num != null) lists.push(top); }
    top.content = it.content; top.items.push({ at, it });
  });
  const out = [], put = (x, n) => { if (x.it.num !== n) out.push({ at: x.at, from: x.it.at, to: x.it.at + x.it.len, insert: String(n) }); x.it.num = n; };
  const after = (t) => { let k = t.gone && itemOf(lines[t.at]) ? t.at : t.at + (t.span || 0) + 1; while (blank(lines[k])) k++; return k; };      // 나간 항목 바로 뒤의 줄 (표시만 지워 글은 남았으면 그다음 줄)
  for (const { ind, items } of lists) {
    const first = items[0].at, last = items[items.length - 1].at;
    const mine = touched.filter((t) => items.some((x) => !t.gone && x.at === t.at)), left = touched.filter((t) => !mine.includes(t) && !t.along && t.ind === ind && t.num != null && last >= t.at && first <= after(t));
    if (!mine.length && !left.length) continue;
    if (items.every((x) => mine.some((t) => t.along && t.at === x.at))) continue;    // 통째로 따라 움직인 하위 목록
    const fresh = (x) => mine.some((t) => t.at === x.at && t.ind !== ind);          // 다른 곳에서 들어온 항목
    const was = items.filter((x) => !fresh(x)).map((x) => x.it.num).concat(left.map((t) => t.num)).sort((a, b) => a - b);
    if (was.length > 1 && was.every((n) => n === was[0])) { for (const x of items) put(x, was[0]); continue; }
    if (was.every((n, k) => !k || n === was[k - 1] + 1)) { let n = was.length ? was[0] : 1; for (const x of items) put(x, n++); continue; }
    items.forEach((x, k) => { if (fresh(x) && k) put(x, items[k - 1].it.num + 1); });
  }
  return out;
}
/** 번호를 다시 매길 때 볼 줄의 범위: n 줄 둘레에서 목록(항목 · 들여 쓴 글 · 사이의 빈 줄)이 이어지는 곳까지 */
export function around(get, n, max = 2000) {
  const list = (t) => t != null && !blank(t) && (!!itemOf(t) || !!partsOf(t).ws), on = (k, d) => list(get(k)) || (blank(get(k)) && list(get(k + d)));
  let a = n, z = n;
  while (n - a < max && on(a - 1, -1)) a--;
  while (z - n < max && on(z + 1, 1)) z++;
  return [a, z];
}
