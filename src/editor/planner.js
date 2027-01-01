// 계획표 – 첫 열(또는 한 열)에 시각이 이어지는 표를 하루 계획표로 읽는다
//   | 2026-12-12 | 과제 | 확인 |
//   | 10:00~10:15 | 청1 오답 | 力 |
//   | ~11:25 | 셀테2 | 劦 |        ← 시작을 안 쓰면 바로 위 행이 끝난 때부터
//   | ~2:00 | 점심 | 終 |           ← 12시간 표기: 12:30 다음의 2:00 은 오후 2시 (자정을 넘으면 다음 날)
// 표의 원문(마크다운)은 그대로 두고 칸 글만 바꾼다 – 모델은 { header, align, body, cols } (표 격자 · 표 편집과 같은 꼴)

//   | 오전 9:00~10:30 | … |  · “2:00 PM” ← 오전 · 오후를 적은 시각은 적힌 그대로 읽고, 밀면 오전 · 오후도 함께 바꾼다
const TIME = /(?:(오전|오후|AM|PM)(\s*))?(\d{1,2}):([0-5]\d)(?:(\s*)(AM|PM)(?![A-Za-z]))?/gi;
// 시각 칸: 서식(** == ~~ 등)을 걷어 낸 뒤 “10:00”, “10:00~10:15”, “~11:25”, “10:00 - 11:00”, “10:00~” 꼴
//   물결은 ~ 말고 ～(전각) · 〜 도 – 휴대폰 자판에 따라 다르게 들어온다
const ONE = '(?:(?:오전|오후|AM|PM)\\s*)?\\d{1,2}:[0-5]\\d(?:\\s*(?:AM|PM))?';
const TIME_CELL = new RegExp('^[~～〜]?\\s*' + ONE + '\\s*(?:[~～〜\\-–—]\\s*(?:' + ONE + ')?)?\\s*$', 'i');
const bare = (s) => String(s || '').replace(/<br\s*\/?>/gi, ' ').replace(/(\*\*|__|==(?:\{[a-z]+\})?|~~|\*|`)/g, '').replace(/\\/g, '').trim();

/** 시각이 든 열 (몸통 칸의 반 넘게 · 둘 이상이 시각 칸이면) – 없으면 -1 */
export function timeColumn(model) {
  if (!model || !model.body || model.body.length < 2) return -1;
  let best = -1, bestN = 0;
  for (let c = 0; c < model.cols; c++) {
    const cells = model.body.map((r) => bare(r[c])).filter(Boolean);
    const n = cells.filter((s) => TIME_CELL.test(s)).length;
    if (n >= 2 && n * 2 > cells.length && n > bestN) { best = c; bestN = n; }
  }
  return best;
}
export const isPlanner = (model) => timeColumn(model) >= 0;

/** 할 일 열: 시각 열 다음 열 (없으면 시각 열이 아닌 첫 열) */
export function taskColumn(model, tc = timeColumn(model)) {
  if (tc < 0) return -1;
  if (tc + 1 < model.cols) return tc + 1;
  for (let c = 0; c < model.cols; c++) if (c !== tc) return c;
  return -1;
}

/**
 * 시각을 읽는다 – 행마다 { start, end } (자정 기준 분, 하루를 넘으면 1440 이상), 표기 방식 { h12, pad }
 *  12시간 표기: 13 이상의 시가 없고 0을 채운 시(09:00)도 없으면. 앞 시각보다 이르면 12시간(또는 하루)을 더해 이어지게 읽는다
 */
export function readTimes(model, tc = timeColumn(model)) {
  const toks = [];
  model.body.forEach((row, i) => {
    const s = String(row[tc] || '');
    let m; TIME.lastIndex = 0;
    while ((m = TIME.exec(s))) {
      const label = m[1] || m[6] || '', pm = label ? /오후|PM/i.test(label) : null;
      toks.push({ row: i, h: +m[3], m: +m[4], pad: m[3].length === 2 && m[3][0] === '0', pm, label, gap: m[1] ? m[2] : m[5] || '', after: !m[1] });
    }
  });
  const h12 = toks.length > 0 && !toks.some((t) => t.h >= 13 || t.pad || t.h === 0);
  const pad = toks.some((t) => t.pad);
  const step = h12 ? 720 : 1440;
  let prev = null;
  for (const t of toks) {
    let v = t.h * 60 + t.m;
    if (t.pm != null && t.h <= 12) {                        // 오전 · 오후를 적었다 – 앞 시각보다 이르면 다음 날
      v = (t.h % 12) * 60 + t.m + (t.pm ? 720 : 0);
      if (prev != null) while (prev - v > 30) v += 1440;
      t.abs = v; prev = v;
      continue;
    }
    if (h12 && t.h === 12) v -= 720;                       // 12:xx 는 0시대(낮 12시 · 밤 12시)로 보고 아래에서 이어 붙인다
    if (prev != null) while (prev - v > 30) v += step;     // 30분 넘게 앞서면 다음 반나절 · 다음 날
    else if (h12 && t.h === 12) v += 720;                   // 첫 시각이 12:xx 면 낮 12시
    t.abs = v; prev = v;
  }
  const rows = model.body.map(() => ({ start: null, end: null, tokens: [] }));
  for (const t of toks) rows[t.row].tokens.push(t);
  let lastEnd = null;
  rows.forEach((r, i) => {
    const cell = bare(model.body[i][tc]);
    if (r.tokens.length >= 2) { r.start = r.tokens[0].abs; r.end = r.tokens[1].abs; }
    else if (r.tokens.length === 1) {
      if (/^[~～〜]/.test(cell)) { r.start = lastEnd; r.end = r.tokens[0].abs; }       // ~11:25 : 앞 행 끝 ~ 11:25
      else if (/[~～〜\-–—]\s*$/.test(cell)) { r.start = r.tokens[0].abs; r.end = null; }   // 10:00~ : 끝 모름
      else { r.start = r.tokens[0].abs; r.end = null; }                                 // 10:00 : 시작만
    }
    if (r.end == null && r.start != null) {
      // 끝이 없으면 다음 행의 시작 (다음 행이 ~끝 꼴이면 이 행의 끝은 모른다)
      r.end = null;
    }
    if (r.end != null) lastEnd = r.end; else if (r.start != null) lastEnd = r.start;
  });
  // 시작만 있는 행의 끝 = 다음 행의 시작
  rows.forEach((r, i) => { if (r.end == null && r.start != null) { const nx = rows.slice(i + 1).find((x) => x.start != null); if (nx) r.end = nx.start; } });
  return { rows, h12, pad };
}

/** 분 → 표기 (h12: 1~12시, 아니면 0~23시. pad: 09:00 처럼 0을 채움) */
export function formatTime(abs, { h12, pad }) {
  const day = ((abs % 1440) + 1440) % 1440;
  let h = Math.floor(day / 60);
  const m = day % 60;
  if (h12) { h = h % 12; if (h === 0) h = 12; }
  return (pad && h < 10 ? '0' + h : String(h)) + ':' + (m < 10 ? '0' + m : m);
}

// 원래 적은 꼴대로 – 오전 · 오후(AM · PM)를 적었으면 새 시각에 맞춰 함께 적는다
function formatLike(abs, tok, info) {
  if (!tok || tok.pm == null) return formatTime(abs, info);
  const pm = (((abs % 1440) + 1440) % 1440) >= 720, t = formatTime(abs, { h12: true, pad: tok.pad });
  const label = /[오]/.test(tok.label) ? (pm ? '오후' : '오전') : tok.label[0] === tok.label[0].toLowerCase() ? (pm ? 'pm' : 'am') : (pm ? 'PM' : 'AM');
  return tok.after ? t + tok.gap + label : label + tok.gap + t;
}

/** 시각을 minutes 분 민다 (음수면 당긴다). fromRow(몸통 행 번호, 0부터)부터만 – 없으면 모두. 바뀐 칸 수 */
export function shiftTimes(model, minutes, fromRow = 0) {
  const tc = timeColumn(model);
  if (tc < 0 || !minutes) return 0;
  const info = readTimes(model, tc);
  let n = 0;
  model.body.forEach((row, i) => {
    if (i < fromRow) return;
    const toks = info.rows[i].tokens;
    if (!toks.length) return;
    let k = 0;
    TIME.lastIndex = 0;
    row[tc] = String(row[tc]).replace(TIME, () => { const t = toks[k++]; return t ? formatLike(t.abs + minutes, t, info) : ''; });
    n++;
  });
  return n;
}

/** 줄글로 쓴 분(10 · -15 · +1:30 · 90분 · 1시간 · 1시간 30분 · 1.5시간 · 1시간 반) → 분 (모르면 null) */
export function parseMinutes(s) {
  s = String(s || '').normalize('NFKC').replace(/[−–—]/g, '-').replace(/\s+/g, '');   // 전각 숫자 · 빼기 기호(−)도
  const m = /^([+-]?)(\d+):(\d{1,2})$/.exec(s);
  if (m) return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
  const k = /^([+-]?)(?:(\d+(?:\.\d+)?)(?:시간|h))?(?:(\d+)(?:분|m(?:in)?)?|(반))?$/i.exec(s);
  if (k && (k[2] || k[3])) return (k[1] === '-' ? -1 : 1) * Math.round((+k[2] || 0) * 60 + (k[4] ? 30 : +k[3] || 0));
  return /^[+-]?(반시간|30분)$/.test(s) ? (s[0] === '-' ? -30 : 30) : null;
}

/** 행 i 다음에 다음 시간 행 – 끝 행이면 앞 행과 같은 길이로 (“~끝” 꼴), 가운데면 시각 칸을 비운다. 넣은 행 번호 */
export function addRow(model, i = model.body.length - 1) {
  const tc = timeColumn(model);
  const row = Array.from({ length: model.cols }, () => '');
  if (tc >= 0 && i === model.body.length - 1) {
    const info = readTimes(model, tc), r = info.rows[i];
    if (r && r.end != null) {
      const dur = r.start != null && r.end > r.start ? r.end - r.start : 60;
      const both = model.body[i] && info.rows[i].tokens.length >= 2 && !/^~/.test(bare(model.body[i][tc]));
      const like = info.rows[i].tokens[info.rows[i].tokens.length - 1];
      row[tc] = (both ? formatLike(r.end, like, info) : '') + '~' + formatLike(r.end + dur, like, info);
    }
  }
  model.body.splice(i + 1, 0, row);
  return i + 1;
}

/** 할 일 칸이 취소선이면 끝낸 일 */
export function isDone(model, i, tc = timeColumn(model)) {
  const c = taskColumn(model, tc);
  const s = String((model.body[i] || [])[c] || '').trim();
  return c >= 0 && DONE.test(s);
}
// 칸 전체가 취소선 하나 (“~~가~~ 나 ~~다~~” 는 아니다)
const DONE = /^~~(?:(?!~~)[\s\S])+~~$/;
/** 끝낸 일 표시 켜기 · 끄기 (할 일 칸 전체를 ~~ ~~). 적은 일이 없으면 false */
export function toggleDone(model, i) {
  const c = taskColumn(model);
  if (c < 0 || !model.body[i]) return false;
  const s = String(model.body[i][c] || '').trim();
  if (!s) return false;
  // 일부만 그은 칸은 안쪽 ~~ 를 걷고 전체에 – 그대로 감싸면 ~~~~가~~ 나~~ 로 깨진다
  model.body[i][c] = DONE.test(s) ? s.slice(2, -2) : '~~' + s.replace(/~~/g, '') + '~~';
  return true;
}

/** 머리 행의 날짜 (YYYY-MM-DD · YYYY.MM.DD · YYYY/MM/DD) → 'YYYY-MM-DD' */
export function headerDate(model) {
  for (const h of model.header || []) {
    const m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(bare(h));
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  }
  return null;
}

/** 지금 시각이 든 행 번호 (날짜가 있으면 오늘일 때만, 자정 넘어서는 전날 계획의 뒷부분으로도) – 없으면 -1 */
export function nowRow(model, now = new Date()) {
  const tc = timeColumn(model);
  if (tc < 0) return -1;
  const d = headerDate(model);
  const ymd = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  const t = now.getHours() * 60 + now.getMinutes();
  const prevDay = new Date(now.getTime() - 86400000);
  const cands = !d ? [t, t + 1440] : d === ymd(now) ? [t] : d === ymd(prevDay) ? [t + 1440] : [];
  const { rows } = readTimes(model, tc);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.start == null || r.end == null) continue;
    if (cands.some((x) => x >= r.start && x < r.end)) return i;
  }
  return -1;
}

/** 시간 요약 – 행마다 { task, minutes, done } 과 합계 */
export function summary(model) {
  const tc = timeColumn(model), c = taskColumn(model, tc);
  const { rows } = readTimes(model, tc);
  const items = rows.map((r, i) => ({ task: bare(model.body[i][c] || '').replace(/^~~|~~$/g, ''), minutes: r.start != null && r.end != null ? r.end - r.start : null, done: isDone(model, i, tc), start: r.start, end: r.end }));
  const sum = (f) => items.filter(f).reduce((a, x) => a + (x.minutes || 0), 0);
  const first = rows.find((r) => r.start != null), last = [...rows].reverse().find((r) => r.end != null);
  return { items, total: sum(() => true), done: sum((x) => x.done), left: sum((x) => !x.done), from: first ? first.start : null, to: last ? last.end : null };
}
export const formatDuration = (m) => (m >= 60 ? Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '') : m + '분');

/**
 * 계획표 틀 – { date: 'YYYY-MM-DD', start: 분, end: 분, step: 분, h12: true, columns: ['과제', '확인'] }
 *  첫 행은 “10:00~11:00”, 다음 행부터는 사진처럼 “~12:00” (시작은 위 행의 끝)
 */
export function template({ date = '', start = 9 * 60, end = 23 * 60, step = 60, h12 = true, columns = ['과제', '확인'] } = {}) {
  const fmt = (a) => formatTime(a, { h12, pad: !h12 });
  const head = [date || '시간'].concat(columns);
  const lines = ['| ' + head.join(' | ') + ' |', '|' + [':---'].concat(columns.map((c, i) => (i === 0 ? ':---:' : '---:'))).join('|') + '|'];
  if (end <= start) end += 1440;
  step = Math.max(5, step);
  let t = start, first = true;
  while (t < end && lines.length < 60) {
    const nx = Math.min(end, t + step);
    lines.push('| ' + (first ? fmt(t) + '~' + fmt(nx) : '~' + fmt(nx)) + ' |' + columns.map(() => '  |').join(''));
    t = nx; first = false;
  }
  return lines.join('\n');
}
