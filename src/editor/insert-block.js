// 블록 넣기 – 코드 · 수식 · 콜아웃 · 표 · 가로줄
//  콜아웃 · 목록 안이면 그 안에 들어가게 줄마다 > 와 들여쓰기를 붙이고, 고른 글은 블록 안으로, 바로 위아래의 글이 블록에 끌려 들어가면 빈 줄로 뗀다
import { partsOf, itemOf, placeOf, cols } from './list-lines.js';

// 들여 쓴 줄 n 이 위 목록 항목에 딸린 글인가
function inItem(get, n, p) { return !!p.ws && !!placeOf((k) => (k === n ? p.quote + p.ws + '- ' : get(k)), n).parent; }
// 이어지는 줄에서 그 블록이 놓일 자리의 표시(인용 depth 겹 · 들여쓰기 width 칸)를 뗀다
function strip(row, depth, width) {
  for (let i = 0; i < depth; i++) row = row.replace(/^ {0,3}>[ \t]?/, '');
  let k = 0; while (k < row.length && /[ \t]/.test(row[k]) && cols(row.slice(0, k)) < width) k++;
  return row.slice(k);
}

/**
 * 커서(고른 글)에 블록을 넣을 자리
 *  above · below: 바로 위 · 아래의 글과 빈 줄로 떼어야 하는가 (above 가 'text' 면 콜아웃 제목 바로 아래에는 그대로), trail: 글 끝이면 아래에 이어 쓸 줄을 만드는가, leave: 목록 밖에 두는가
 *  after: 고른 글을 담을 수 없는 블록 – 그 글을 지우지 않고 뒤에 넣는다
 *  → { picked: 고른 글의 줄들(없으면 null), nested: 콜아웃 · 목록 안인가, top: 노트의 첫 줄인가, put(줄들, [줄, 칸], [줄, 칸]) }
 */
export function blockPlace(view, { above, below, trail, leave, after } = {}) {
  const { doc } = view.state, sel = view.state.selection.main, get = (i) => (i >= 1 && i <= doc.lines ? doc.line(i).text : null);
  let { from, to } = sel; if (to > from && doc.sliceString(to - 1, to) === '\n') to--;                // 줄바꿈까지 고른 것은 줄 끝까지로
  if (after) from = to;
  const line = doc.lineAt(from), last = doc.lineAt(to), p = partsOf(line.text), it = itemOf(line.text);
  const up = line.number > 1 ? partsOf(get(line.number - 1)) : null, low = last.number < doc.lines ? partsOf(get(last.number + 1)) : null;
  // 줄 맨 앞부터 고른 글은 표시(> · -)까지 통째로 블록에 넣고, 인용의 첫 줄 맨 앞이면 그 인용 위에 넣는다
  const plain = from === line.from && (to > from || (p.depth > 0 && !(up && up.depth)));
  const depth = plain ? 0 : p.depth, quote = depth ? p.quote.replace(/>$/, '> ') : '', listed = !plain && !leave && (!!it || inItem(get, line.number, p));
  const sign = it ? /^(?:[-*+]|\d{1,9}[.)])[ \t]{0,4}/.exec(line.text.slice(it.at))[0] : '';                        // 목록 표시 (“- ”)
  const pad = !listed ? '' : p.ws + (it ? ' '.repeat(it.content - it.ind) : ''), lead = quote + pad, gap = '\n' + quote.trimEnd();          // lead: 이어지는 줄의 머리, gap: 빈 줄
  // 글이 시작하는 자리. 그 앞에 글이 없으면 이 줄에서 바로 시작한다 (체크 상자 뒤에서는 블록이 되지 않으므로 아랫줄에서). 목록 밖에 둘 블록은 빈 항목의 표시를 지우고 그 자리에
  const head = plain ? 0 : p.quote.length + (listed ? p.ws.length + sign.length : 0), lone = leave && it && /^(?:\[[ xX]\])?\s*$/.test(line.text.slice(it.at + sign.length));
  const fresh = lone || !doc.sliceString(Math.min(from, line.from + head), from).trim(), start = fresh ? line.from + head : from;
  let end = lone ? line.to : Math.max(to, start); const rest = doc.sliceString(end, last.to); if (!rest.trim()) end = last.to;
  const near = (x) => x && !!x.body && x.depth >= depth && !(x === up && above === 'text' && depth && x.depth === depth && /^\[![^\]\n]+\]/.test(x.body)), item = listed && low && itemOf(get(last.number + 1));
  const open = !fresh ? (above ? gap : '') + '\n' + lead : above && !(sign && listed) && near(up) ? '\n' + lead : (depth && !/\s$/.test(p.quote)) || (sign && listed && !/\s$/.test(sign)) ? ' ' : '';
  const tail = rest.trim() ? (below ? gap : '') + '\n' + lead : !low ? (trail ? '\n' + lead : '') : near(low) && (below ? !item : !depth && !listed) ? gap : '';
  const a = Math.max(from, start), picked = to > a && !lone ? doc.sliceString(a, to).split('\n').map((row, i) => (i ? strip(row, depth, cols(pad)) : row)) : null;
  return {
    picked, nested: !!(depth || listed), top: start === 0,
    /** 넣고 [줄, 칸] ~ [줄, 칸] 을 고른다. 자리를 주지 않으면 블록 아랫줄로 → 블록이 시작하는 자리 */
    put(rows, one, two = one) {
      const text = rows.map((row, i) => (i ? (row || (one && i === one[0]) ? lead : lead.trimEnd()) + row : row)), base = start + open.length, all = text.join('\n') + tail;
      const at = ([r, c]) => base + text.slice(0, r).reduce((n, row) => n + row.length + 1, 0) + (r ? lead.length : 0) + c;
      view.dispatch({
        changes: { from: start, to: end, insert: open + all }, scrollIntoView: true, userEvent: 'input',
        selection: one ? { anchor: at(one), head: at(two) } : { anchor: base + all.length + (tail ? 0 : 1 + (depth ? low.quote.length : 0)) }
      });
      return base;
    }
  };
}
/** 고른 글을 감쌀 울타리 – 글 안에 ``` 가 있으면 더 길게 */
export const fenceFor = (rows) => '`'.repeat(Math.max(3, ...(rows || []).map((r) => (/^[ \t>]*(`{3,})/.exec(r) || ['', ''])[1].length + 1)));
