// 표 한 줄 – 칸 나누기, 칸에 쓴 글을 옆 칸을 건드리지 않고 넣기 (순수 함수, test/table-row.test.js)
//  칸을 나누는 | 는 읽기 보기와 같은 규칙(js/syntax.js)으로 찾는다: `코드` · $수식$ · [[노트|별칭]] · {漢字|かんじ} 안의 | 와 \| 는 나눔이 아니다
const syntax = () => globalThis.FluoriteSyntax || {};
const spansOf = (line) => (syntax().tableSpans ? syntax().tableSpans(line) : []);
/** 칸을 나누는 | 의 자리들 */
export const cutsOf = (line) => (syntax().tableCuts ? syntax().tableCuts(line) : [...line].map((c, i) => (c === '|' && line[i - 1] !== '\\' ? i : -1)).filter((i) => i >= 0));

/** 한 줄 → { prefix: 인용 기호, cells: 칸 글, cuts: 칸 경계(| 나 줄 끝)의 자리, trail: 오른쪽 끝에 | 가 있는가 }. 바깥 | 는 없어도 된다 */
export function splitRow(text, from = 0) {
  const prefix = /^(?:[ \t]*>)*[ \t]*/.exec(text)[0], bars = cutsOf(text).filter((i) => i >= prefix.length);
  const lead = !!bars.length && !text.slice(prefix.length, bars[0]).trim(), trail = bars.length > (lead ? 1 : 0) && !text.slice(bars[bars.length - 1] + 1).trim();
  const cuts = [lead ? bars.shift() : prefix.length - 1].concat(bars, trail ? [] : [text.length]), cells = [];
  for (let k = 0; k + 1 < cuts.length; k++) cells.push(text.slice(cuts[k] + 1, cuts[k + 1]).trim());
  return { prefix, cells, cuts: cuts.map((c) => from + c), trail };
}

/** 칸에 쓴 글 → 칸 원문: 줄바꿈은 <br>, 칸을 나눌 | 는 \| (코드 · 수식 안은 그대로) */
export function escapeCell(raw) {
  const s = raw.replace(/\r/g, '').replace(/\n/g, '<br>').trim(), keep = spansOf(s).filter((x) => x[2] === 'code' || x[2] === 'math');
  return s.replace(/\|/g, (bar, i) => (s[i - 1] === '\\' || keep.some((x) => x[0] <= i && i < x[1]) ? bar : '\\|'));
}
/** 칸 원문 → 그릴 글: 칸을 나누지 않으려고 쓴 \| 를 | 로 (수식의 \| 는 ‖ 이므로 그대로) – {漢字\|한자} 가 읽기 표기로 그려지게 */
export function cellText(s) {
  if (!s.includes('\\|')) return s;
  const math = spansOf(s).filter((x) => x[2] === 'math');
  return s.replace(/\\\|/g, (m, i) => (math.some((x) => x[0] <= i && i < x[1]) ? m : '|'));
}
// 짝이 없는 ` $ [[ { 를 글자로 못 박는다 – 옆 칸의 짝과 이어져 두 칸이 하나로 읽히지 않게
function seal(s) {
  const spans = spansOf(s); let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], x = spans.find((y) => y[3] === i);
    if (x) { out += s.slice(i, x[4]); i = x[4] - 1; continue; }                      // 짝을 이룬 것은 그대로
    if (c === '\\') { out += c + (s[i + 1] || ''); i++; continue; }
    const alone = c === '`' || c === '$' || (c === '[' && s[i + 1] === '[' && !s.includes(']]', i)) || (c === '{' && !s.includes('}', i));
    out += (alone ? '\\' : '') + c;
  }
  return out;
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const rowText = (prefix, cells) => prefix + '| ' + cells.join(' | ') + ' |';
/** 한 줄로 이었을 때 그대로 다시 나뉘는 칸 글들 */
export function safeCells(cells) {
  for (const fix of [(s) => s, seal, (s) => seal(s).replace(/\|/g, (bar, i, t) => (t[i - 1] === '\\' ? bar : '\\|'))]) {
    const out = cells.map(fix); if (same(splitRow(rowText('', out)).cells, out)) return out;
  }
  return cells;
}
/** 줄 line 의 c 번째 칸을 text 로 → { text: 새 줄, cells, changes: [{ from, to, insert }] (줄 안의 자리) }. 다른 칸은 그대로 읽힌다 */
export function setCell(line, c, text) {
  const row = splitRow(line), want = row.cells.slice(); while (want.length <= c) want.push(''); want[c] = text;
  const apply = (changes) => changes.reduceRight((s, x) => s.slice(0, x.from) + x.insert + s.slice(x.to), line);
  const fill = (cells) => {
    const out = [];
    row.cells.forEach((old, k) => { if (k === c || cells[k] !== old) out.push({ from: row.cuts[k] + 1, to: row.cuts[k + 1], insert: ' ' + cells[k] + ' ' }); });
    // 칸이 모자란 행: 끝에 칸을 이어 붙인다
    if (cells.length > row.cells.length) { const tail = cells.slice(row.cells.length); out.push({ from: line.length, to: line.length, insert: (row.trail ? '' : ' |') + tail.map((x) => ' ' + x + ' |').join('') }); }
    return { changes: out, text: apply(out) };
  };
  // 고친 칸만 못 박아서 되면 옆 칸의 글은 건드리지 않는다
  for (const cells of [want, want.map((x, k) => (k === c ? seal(x) : x)), want.map(seal), safeCells(want)]) { const r = fill(cells); if (same(splitRow(r.text).cells, cells)) return Object.assign(r, { cells }); }
  const all = rowText(row.prefix, safeCells(want));
  return { text: all, cells: splitRow(all).cells, changes: [{ from: 0, to: line.length, insert: all }] };
}
