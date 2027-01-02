// 글 읽기 · 견주기 · 합치기 (js/text.js) – 정해 둔 경우와 무작위 글로 확인한다
// 실행: node test/text.test.js
'use strict';
const assert = require('assert');
const M = require('../js/text.js');

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const apply = (text, cs) => { let out = '', at = 0; for (const c of cs) { assert.ok(c.from >= at && c.to >= c.from, '바뀐 곳이 차례대로'); out += text.slice(at, c.from) + c.insert; at = c.to; } return out + text.slice(at); };

// 0) 글 파일 읽기: UTF-8 · BOM · UTF-16 · 옛 메모장(CP949) · 몇 글자만 깨진 UTF-8, 줄바꿈은 하나로
{
  const u8 = (s) => new Uint8Array(Buffer.from(s, 'utf8'));
  eq(M.decode(u8('# 제목\r\n본문\r끝\n')), '# 제목\n본문\n끝\n', 'CRLF · CR → LF');
  eq(M.decode(new Uint8Array([0xef, 0xbb, 0xbf, ...u8('# 제목')])), '# 제목', 'BOM 은 글이 아니다');
  eq(M.decode(new Uint8Array([0xff, 0xfe, ...Buffer.from('안녕\r\n각', 'utf16le')])), '안녕\n각', 'UTF-16 LE');
  eq(M.decode(new Uint8Array([0xfe, 0xff, 0xc5, 0x48, 0xb1, 0x55])), '안녕', 'UTF-16 BE');
  eq(M.decode(new Uint8Array([0xbe, 0xc8, 0xb3, 0xe7, 0x20, 0xb0, 0xa2])), '안녕 각', 'CP949');
  const cut = u8('오늘 한 일을 적는 노트입니다. 끝');
  eq(M.decode(cut.subarray(0, cut.length - 1)).slice(0, 18), '오늘 한 일을 적는 노트입니다. ', '끝 글자 하나가 잘린 UTF-8 은 그대로 UTF-8');
  eq(M.decode(new Uint8Array(0)), '', '빈 파일');
}

// 1) 서로 다른 줄을 고치면 둘 다 살린다
const todo = '# 할 일\n- [ ] 숙제\n- [ ] 장보기\n- [ ] 운동\n';
eq(M.merge3(todo, todo.replace('[ ] 숙제', '[x] 숙제'), todo.replace('[ ] 운동', '[x] 운동')),
  { clean: true, text: '# 할 일\n- [x] 숙제\n- [ ] 장보기\n- [x] 운동\n' }, '떨어진 줄');
eq(M.merge3(todo, todo.replace('[ ] 숙제', '[x] 숙제'), todo.replace('[ ] 장보기', '[x] 장보기')).text,
  '# 할 일\n- [x] 숙제\n- [x] 장보기\n- [ ] 운동\n', '바로 붙은 줄');
// 2) 오늘의 노트 끝에 둘 다 덧붙이기 – 둘 다 남고, 먼저 올라간 쪽이 위
eq(M.merge3('- 09:00 가\n', '- 09:00 가\n- 09:12 PC\n', '- 09:00 가\n- 09:10 휴대폰\n').text, '- 09:00 가\n- 09:10 휴대폰\n- 09:12 PC\n', '끝에 덧붙이기');
eq(M.merge3('가', '가\nPC', '가\n휴대폰').text, '가\n휴대폰\nPC', '끝 줄바꿈이 없어도');
eq(M.merge3('', 'PC', '휴대폰'), { clean: false, text: null }, '빈 노트에 서로 다른 첫 줄은 합치지 않는다 (빈 줄 하나를 서로 다르게 고친 것)');
eq(M.merge3('가\n나\n', '가\n같이 넣음\nPC 만\n나\n', '가\n같이 넣음\n나\n').text, '가\n같이 넣음\nPC 만\n나\n', '똑같이 넣은 줄은 한 번만');
// 2-1) 먼저 합친 글을 옛 기준 글로 다시 합쳐도 그대로 – 같은 줄이 두 번 들어가지 않는다
eq(M.merge3('파\n하\n', '파\n새 줄\n하\n', '파 고침\n새 줄\n하\n').text, '파 고침\n새 줄\n하\n', '윗줄도 고친 쪽에 이미 들어 있다');
eq(M.merge3('파\n하\n', '파\n새 줄\n이어서\n하\n', '파 고침\n새 줄\n하\n').text, '파 고침\n새 줄\n이어서\n하\n', '함께 넣은 줄은 한 번, 한쪽만 넣은 줄은 그대로');
eq(M.merge3('마\n마\n마\n끝', '마 1\n마\n마\n끝', '마 1\n마\n마\n끝 2').text, '마 1\n마\n마\n끝 2', '같은 줄이 여럿이어도');
// 2-2) 같은 줄이 여럿일 때 서로 다른 것을 고쳤으면 둘 다 (이미 들어 있는 것으로 보지 않는다)
eq(M.merge3('- [ ] 물\n- [ ] 물\n', '- [x] 물\n- [ ] 물\n', '- [ ] 물\n- [x] 물\n').text, '- [x] 물\n- [x] 물\n', '똑같은 할 일 둘을 하나씩');
eq(M.merge3('월\n화\n', '월\n커피\n화\n', '월\n화\n커피\n').text, '월\n커피\n화\n커피\n', '같은 줄을 다른 자리에');
eq(M.merge3('앞\n\n뒤\n', '앞\n\n피시 문단\n\n뒤\n', '앞\n\n폰 문단\n\n뒤\n').text, '앞\n\n폰 문단\n\n피시 문단\n\n뒤\n', '빈 줄로 나눈 두 문단이 붙지 않는다');
// 3) 같은 줄을 서로 다르게 고치면 합치지 않는다
eq(M.merge3(todo, todo.replace('숙제', '수학 숙제'), todo.replace('숙제', '영어 숙제')), { clean: false, text: null }, '같은 줄');
eq(M.merge3('가\n나\n다\n', '가\n다\n', '가\n나 고침\n다\n'), { clean: false, text: null }, '한쪽은 지우고 한쪽은 고침');
// 4) 한쪽만 바뀌었거나 똑같이 바뀌었으면 그대로
eq([M.merge3('a', 'b', 'a').text, M.merge3('a', 'a', 'c').text, M.merge3('a', 'd', 'd').text], ['b', 'c', 'd'], '한쪽만 · 똑같이');
// 5) 멀리 떨어진 곳을 고친 긴 글도 바로
{
  const base = Array.from({ length: 30000 }, (_, i) => '줄 ' + i).join('\n');
  const t0 = Date.now();
  const r = M.merge3(base, base.replace('줄 10\n', '줄 10 PC\n').replace('줄 29000\n', '줄 29000 PC\n'), base.replace('줄 15000\n', '줄 15000 휴대폰\n'));
  ok(r.clean && r.text.includes('줄 10 PC\n') && r.text.includes('줄 29000 PC\n') && r.text.includes('줄 15000 휴대폰\n') && Date.now() - t0 < 1500, '3만 줄 ' + (Date.now() - t0) + 'ms');
}
// 6) 완전히 다른 긴 글 둘도 멈추지 않는다
{
  const mk = (s) => Array.from({ length: 6000 }, (_, i) => s + i * 7919 % 10007).join('\n');
  const t0 = Date.now();
  eq(apply(mk('가'), M.changes(mk('가'), mk('나'))), mk('나'), '6천 줄이 모두 다름');
  ok(Date.now() - t0 < 2500, '걸린 시간 ' + (Date.now() - t0) + 'ms');
}
// 7) 바뀐 글자만: 커서가 있는 줄은 건드리지 않는다
eq(M.changes('가나다\n라마바\n사', '가나X다\n라마바\n사'), [{ from: 2, to: 2, insert: 'X' }], '한 글자 넣기');
eq(M.changes('a\nx', 'a'), [{ from: 1, to: 3, insert: '' }], '마지막 줄 지우기');
eq(M.changes('', '가\n나'), [{ from: 0, to: 0, insert: '가\n나' }], '빈 글에');
eq(M.changes('가\n나', ''), [{ from: 0, to: 3, insert: '' }], '모두 지우기');
eq(M.changes('머리\n본문\n끝', '새 줄\n머리\n본문\n끝 고침'), [{ from: 0, to: 0, insert: '새 줄\n' }, { from: 7, to: 7, insert: ' 고침' }], '위아래를 함께 고치면 두 곳');

// 8) 무작위: 씨앗을 정해 두어 늘 같은 글로
let seed = 20270101;
const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
const words = ['', '', '가', '나', '- [ ] 할 일', '- [x] 할 일', '# 제목', '| a | b |', '끝', '😀 이모지'];
const randText = (len) => Array.from({ length: rnd(len) }, () => words[rnd(words.length)] + (rnd(3) ? '' : rnd(5))).join('\n');
const mutate = (text, tag) => {
  const L = text.split('\n');
  for (let k = 1 + rnd(4); k > 0; k--) {
    const at = rnd(L.length + 1), op = rnd(3);
    if (op === 0) L.splice(at, 0, tag + rnd(1000));
    else if (op === 1 && L.length > 1) L.splice(Math.min(at, L.length - 1), 1 + rnd(2));
    else L[Math.min(at, L.length - 1)] = tag + '고침' + rnd(1000);
  }
  return L.join('\n');
};
let clean = 0, both = 0;
for (let i = 0; i < 6000; i++) {
  const base = randText(14), ours = mutate(base, 'O'), theirs = mutate(base, 'T');
  // 바뀐 글자만으로 새 글이 그대로 나온다
  assert.strictEqual(apply(base, M.changes(base, ours)), ours);
  assert.strictEqual(apply(ours, M.changes(ours, theirs)), theirs);
  // 줄 단위 바뀐 곳도 그대로 이어진다
  const A = base.split('\n'), B = ours.split('\n'); let out = [], at = 0;
  for (const h of M.hunks(base, ours)) { out = out.concat(A.slice(at, h.a0), B.slice(h.b0, h.b1)); at = h.a1; }
  assert.deepStrictEqual(out.concat(A.slice(at)), B);
  const r = M.merge3(base, ours, theirs);
  if (!r.clean) { both++; continue; }
  clean++;
  // 합쳤으면: 두 쪽이 새로 쓴 줄이 모두 남는다 (아무것도 잃지 않음)
  const have = r.text.split('\n');
  for (const src of [ours, theirs]) for (const h of M.hunks(base, src)) for (const line of src.split('\n').slice(h.b0, h.b1)) assert.ok(have.includes(line), JSON.stringify({ base, ours, theirs, got: r.text, line }));
  // 한쪽만 고친 것을 합치면 그 글 그대로
  assert.strictEqual(M.merge3(base, ours, base).text, ours);
  assert.strictEqual(M.merge3(base, base, theirs).text, theirs);
}
n += 6000;
ok(clean > 1500 && both > 500, '합친 것 ' + clean + ' · 못 합친 것 ' + both);
// 9) 무작위: 서로 떨어진 곳을 고치면 반드시 합쳐지고, 차례로 고친 것과 같다
for (let i = 0; i < 3000; i++) {
  const L = Array.from({ length: 12 }, (_, k) => '줄' + k + ' ' + rnd(1e6));
  const a = rnd(5), b = 7 + rnd(5), O = L.slice(), T = L.slice(), W = L.slice();
  O[a] = 'PC ' + rnd(1e6); W[a] = O[a];
  const extra = rnd(2) ? ['휴대폰 새 줄 ' + rnd(1e6)] : [];
  T.splice(b, 1, '휴대폰 ' + rnd(1e6), ...extra); W.splice(b, 1, T[b], ...extra);
  assert.deepStrictEqual(M.merge3(L.join('\n'), O.join('\n'), T.join('\n')), { clean: true, text: W.join('\n') });
}
n += 3000;
// 아래 둘은 같은 줄이 많은 글이라 위의 씨앗 셈으로는 고르게 섞이지 않는다
let seed2 = 7;
const pick = (k) => { seed2 = (seed2 + 0x6D2B79F5) | 0; let z = Math.imul(seed2 ^ (seed2 >>> 15), 1 | seed2); z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z; return ((z ^ (z >>> 14)) >>> 0) % k; };
const few = ['가', '나', '', '- [ ] 일', '- [x] 일', '| 물 |  |'];
const count = (lines) => lines.reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
// 10) 무작위: 이미 합친 글을 옛 기준 글로 다시 합쳐도 새로 쓴 줄이 두 번 들어가거나 빠지지 않는다 – 다른 탭 · 기기가 늦게 알아챘을 때
{
  let fresh = 0, first = 0, again = 0, same = 0;
  const edit = (L0) => {
    const L = L0.slice();
    for (let k = 1 + pick(3); k > 0; k--) {
      const i = pick(L.length + 1), r = pick(4);
      if (r === 0 && i < L.length) L[i] += ' 글' + ++fresh;
      else if (r === 1) L.splice(i, 0, '줄' + ++fresh);
      else if (r === 2) L.splice(i, 0, '줄' + ++fresh, '줄' + ++fresh);
      else if (i < L.length && L.length > 2) L.splice(i, 1);
    }
    return L;
  };
  for (let i = 0; i < 12000; i++) {
    const B = Array.from({ length: 3 + pick(6) }, () => few[pick(few.length)]), O = edit(B), T = edit(B);
    const base = B.join('\n'), ours = O.join('\n'), m = M.merge3(base, ours, T.join('\n'));
    if (!m.clean) continue;
    first++;
    const fine = (text, what) => { const have = count(text.split('\n')); for (const l of O.concat(T)) if (/[글줄]\d/.test(l)) assert.strictEqual(have.get(l), 1, what + ' ' + JSON.stringify({ base, ours, theirs: T.join('\n'), text, l })); };
    fine(m.text, '처음 합침');
    for (const r of [M.merge3(base, ours, m.text), M.merge3(base, m.text, ours)]) { if (r.clean) { fine(r.text, '다시 합침'); again++; if (r.text === m.text) same++; } }
  }
  ok(first > 6000 && again > first * 1.9 && same > again * 0.99, `처음 ${first} · 다시 ${again} · 그대로 ${same}`);
  n += first + again;
}
// 11) 무작위: 같은 줄이 많은 글에서 떨어진 곳을 고쳐도 반드시 합쳐지고, 아무도 지우지 않은 줄은 빠지지 않는다
{
  let exact = 0;
  for (let i = 0; i < 8000; i++) {
    const L = Array.from({ length: 6 + pick(8) }, () => few[pick(few.length)]), mid = 2 + pick(L.length - 4);
    const plan = (lo, hi, tag) => Array.from({ length: 1 + pick(2) }, () => [lo + pick(Math.max(1, hi - lo)), pick(4), pick(3) ? tag + pick(1e6) : few[pick(few.length)]]).sort((x, y) => y[0] - x[0]);
    const run = (lines, list) => { const R = lines.slice(); for (const [k, r, w] of list) { if (r === 0) R.splice(k, 0, w); else if (r === 1) R[k] = w; else if (r === 2) R[k] += '!' + w; else R.splice(k, 1); } return R; };
    const a = plan(0, mid - 1, '피'), b = plan(mid + 1, L.length, '폰'), O = run(L, a), T = run(L, b), W = run(T, a), swap = pick(2);
    const r = M.merge3(L.join('\n'), (swap ? T : O).join('\n'), (swap ? O : T).join('\n')), why = JSON.stringify({ L, O, T, W, got: r.text && r.text.split('\n') });
    assert.ok(r.clean, why);
    if (r.text === W.join('\n')) { exact++; continue; }
    // 둘이 똑같은 줄을 하나씩 지웠으면 같은 것을 지웠는지 알 수 없다 – 그때는 남기는 쪽으로
    const have = count(r.text.split('\n'));
    for (const [l, c] of count(W)) assert.ok((have.get(l) || 0) >= c, l + ' 빠짐 ' + why);
  }
  ok(exact > 7950, '그대로 ' + exact);
  n += 8000;
}

// 12) 안내 노트의 지문: 지금 글의 지문이 목록에 있어야 다음 판이 “손대지 않은 글”로 알아보고 새 글로 바꿔 준다
{
  assert.deepStrictEqual(require('../tools/welcome-hash.js').missing(), [], '안내 노트나 설명서를 고쳤습니다. node tools/welcome-hash.js 로 지문을 더하세요');
  assert.strictEqual(M.hash('가\r\n나'), M.hash('가\n나'), '줄바꿈이 달라도 같은 글');
  n += 2;
}

console.log(`[글 합치기]         ${n}개 테스트 통과`);
