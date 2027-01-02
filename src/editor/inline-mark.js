// 줄 안 서식 켜고 끄기 (굵게 · 기울임 · 형광펜 · 코드 · 수식 …) – 편집기와 표 칸이 같이 쓰는 순수 함수. 글 한 줄(또는 칸 하나)을 다룬다.
//  고른 글이 없을 때
//    **|**      → 빈 짝을 지운다              가나|다라 → 낱말을 감싼다 **가나|다라**
//    **글|**    → 밖으로 나간다 **글**|        **글**|   → 다시 안으로 (이어서 굵게)
//    **가|나**  → 서식을 벗긴다               그 밖     → 빈 짝을 넣고 그 안에 커서
//  고른 글이 있을 때: 앞뒤 공백은 빼고(** 글 ** 은 서식이 되지 않는다) 켜거나 끈다.
//    굵은 글의 일부만 골랐으면 그 부분만 벗기고, 맞닿거나 걸친 같은 서식은 하나로 잇는다. 다른 색 형광펜이면 색을 바꾼다

const space = (c) => c === undefined || /\s/.test(c);
const word = (c) => !!c && /[\p{L}\p{N}_]/u.test(c);
const COLOR = /^\{[^{}\s]*\}/;                              // =={red} 의 색

// 표시로 보지 않을 글자: \ 로 죽인 것, `코드` · $수식$ 안 (그 서식을 다룰 때는 빼고)
function opaque(text, open) {
  const off = new Uint8Array(text.length);
  if (open === '`') return off;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { off.fill(1, i, i + 2); i++; continue; }
    if (c === '`') {
      let n = 1; while (text[i + n] === '`') n++;
      let z = i + n; for (; z < text.length; z++) { if (text[z] !== '`') continue; let m = 1; while (text[z + m] === '`') m++; if (m === n) break; z += m - 1; }
      if (z < text.length) { off.fill(1, i, z + n); i = z + n - 1; } else i += n - 1;
      continue;
    }
    if (c === '$' && open !== '$' && text[i + 1] !== '$' && !space(text[i + 1])) {
      let z = i + 1; while (z < text.length && !(text[z] === '$' && !space(text[z - 1]))) z += text[z] === '\\' ? 2 : 1;
      if (z < text.length) { off.fill(1, i, z + 1); i = z; }
    }
  }
  return off;
}

// 이 글자가 n 번 이어진 것이 그 표시를 담고 있는가 (*** 은 굵게와 기울임 둘 다)
const holds = (open) => {
  const c = open[0], len = c === '=' ? 2 : open.length;
  return c === '*' ? (n) => n === len || n === 3 : (n) => n === len;
};

/** 줄에서 그 서식이 걸린 곳들: { a, b, c, d, open } – [a, b) 여는 표시, [b, c) 글, [c, d) 닫는 표시 */
export function inlineSpans(text, open, close = open) {
  const off = opaque(text, open), out = [];
  if (open !== close && open[0] !== '=') {                 // {{ }} · [[ ]]
    for (let i = text.indexOf(open); i >= 0; i = text.indexOf(open, i + 1)) {
      if (off[i]) continue;
      const z = text.indexOf(close, i + open.length);
      if (z < 0) break;
      out.push({ a: i, b: i + open.length, c: z, d: z + close.length, open });
      i = z + close.length - 1;
    }
    return out;
  }
  const ch = open[0], len = close.length, has = holds(open), loose = ch === '%' || ch === '`';      // %% 주석 %% 은 안쪽에 공백이 있어도 된다
  const runs = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ch || off[i]) continue;
    let n = 1; while (text[i + n] === ch && !off[i + n]) n++;
    if (has(n)) runs.push({ at: i, n });
    i += n - 1;
  }
  for (let i = 0; i < runs.length; i++) {
    const end = runs[i].at + runs[i].n, color = ch === '=' ? (COLOR.exec(text.slice(end)) || [''])[0] : '', b = end + color.length;
    if (!loose && space(text[b])) continue;
    let j = i + 1; while (j < runs.length && (runs[j].at <= b - 1 || (!loose && space(text[runs[j].at - 1])))) j++;
    if (j === runs.length) continue;
    out.push({ a: end - len, b, c: runs[j].at, d: runs[j].at + len, open: ch === '=' ? '==' + color : open });
    i = j;
  }
  return out;
}

// 고른 곳과, 거기 걸치거나 맞닿은 서식에서 표시를 걷어 낸 글 · 글자마다의 서식
function strip(text, from, to, open, close) {
  while (from < to && space(text[from])) from++;
  while (to > from && space(text[to - 1])) to--;
  if (from === to) return null;
  const hit = inlineSpans(text, open, close).filter((s) => s.a <= to && s.d >= from);
  const a = Math.min(from, ...hit.map((s) => s.a)), z = Math.max(to, ...hit.map((s) => s.d));
  let plain = '', f = 0, t = 0; const attr = [], at = [];
  for (let i = a; i <= z; i++) {
    at[i - a] = plain.length;
    if (i === from) f = plain.length;
    if (i === to) t = plain.length;
    if (i === z || hit.some((s) => (i >= s.a && i < s.b) || (i >= s.c && i < s.d))) continue;
    const s = hit.find((x) => i >= x.b && i < x.c);
    plain += text[i]; attr.push(s ? s.open : '');
  }
  let all = true; for (let i = f; i < t; i++) if (!space(plain[i]) && attr[i] !== open) all = false;
  return { a, z, plain, attr, f, t, at, all };
}
/** 고른 글 [from, to) 에 이미 그 서식이 다 걸려 있는가 (공백뿐이면 null) */
export function inlineMarked(text, from, to, open, close = open) { const s = strip(text, from, to, open, close); return s && s.all; }

/**
 * 켜거나 끈다. 돌려주는 값: { from, to, insert, sel: [처음, 끝] } – text 의 [from, to) 를 insert 로 바꾸고, 바꾼 뒤의 글에서 sel 을 고른다 (할 것이 없으면 null)
 *   expand: 낱말 안에 커서만 있으면 그 낱말을, on: true 켜기 · false 끄기 (여러 줄을 한꺼번에 다룰 때)
 */
export function toggleInline(text, from, to, open, close = open, { expand = false, on = null } = {}) {
  let keep = -1;
  if (from === to) {
    const p = from, put = (a, z, insert, at) => ({ from: a, to: z, insert, sel: [at, at] });
    const same = open === close || open[0] === '=', ch = open[0];
    let l = 0, r = 0; while (text[p - 1 - l] === ch) l++; while (text[p + r] === ch) r++;
    const color = ch === '=' ? /==(?:\{[^{}\s]*\})?$/.exec(text.slice(0, p)) : null;
    const left = ch === '=' ? (color && r >= 2 ? color[0].length : 0) : same ? (l === r && holds(open)(l) ? open.length : 0) : text.slice(p - open.length, p) === open && text.startsWith(close, p) ? open.length : 0;
    if (left) return put(p - left, p + close.length, '', p - left);
    const spans = inlineSpans(text, open, close), s = spans.find((x) => p >= x.b && p <= x.c);
    if (s && s.open !== open) return put(s.a, s.b, open, p + open.length - (s.b - s.a));
    if (s) return p === s.c ? put(p, p, '', s.d) : put(s.a, s.d, text.slice(s.b, s.c), p - (s.b - s.a));
    const next = spans.find((x) => x.d === p && x.open === open) || spans.find((x) => x.a === p && x.open === open);
    if (next) return put(p, p, '', next.d === p ? next.c : next.b);
    if (!(expand && word(text[p - 1]) && word(text[p]))) return put(p, p, open + close, p + open.length);
    while (word(text[from - 1])) from--;
    while (word(text[to])) to++;
    keep = p;
  }
  const st = strip(text, from, to, open, close);
  if (!st) return null;
  const { a, z, plain, attr, f, t } = st, paint = on == null ? !st.all : on, loose = open[0] === '%' || open[0] === '`';
  for (let i = f; i < t; i++) attr[i] = paint ? open : '';
  // 처음이나 끝이 공백이면 서식이 되지 않는다 → 그 공백은 밖에 둔다
  for (let i = 0, e; i < attr.length && !loose; i = e) {
    e = i + 1; if (!attr[i]) continue;
    while (e < attr.length && attr[e] === attr[i]) e++;
    for (let k = i; k < e && space(plain[k]); k++) attr[k] = '';
    for (let k = e - 1; k >= i && space(plain[k]); k--) attr[k] = '';
  }
  let out = '', cur = '', s1 = 0, s2 = 0, sk = 0; const k = keep < 0 ? -1 : st.at[keep - a];
  for (let i = 0; i <= attr.length; i++) {
    const next = attr[i] || '';
    if (i === t) s2 = out.length;
    if (next !== cur) { out += (cur ? close : '') + next; cur = next; }
    if (i === f) s1 = out.length;
    if (i === k) sk = out.length;
    out += plain[i] || '';
  }
  return { from: a, to: z, insert: out, sel: keep < 0 ? [a + s1, a + Math.max(s1, s2)] : [a + sk, a + sk] };
}
