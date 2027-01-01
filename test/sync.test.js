// 기기 간 동기화 엔진 (js/sync.js) – 가짜 GitHub 로 기기 여러 대를 맞춰 본다
// 실행: node test/sync.test.js
'use strict';
const assert = require('assert');
const Sync = require('../js/sync.js');
const Text = require('../js/text.js');
const { createMock } = require('./fixtures/github-mock.js');

const bytes = (...a) => new Uint8Array(a);
const merge = (base, ours, theirs) => { const m = Text.merge3(base, ours, theirs); return m.clean ? m.text : null; };

// 기기 하나: 노트 · 첨부 · 휴지통 · 지난 동기화 상태. 앱(js/app.js)이 엔진에 주는 것과 같은 약속을 지킨다
function device(name) {
  const notes = new Map(), assets = new Map(), trash = [], ver = new Map();
  let state = null, snap = new Map(), snapA = new Map(), writes = 0;
  const hit = (m, p) => [...m.keys()].find((k) => k.toLowerCase() === p.toLowerCase());      // Windows · Android: 대소문자를 가리지 않는다
  const d = {
    name, notes, assets, trash, unread: new Set(), unsaved: new Set(), during: null, reads: 0,
    get state() { return state; }, set state(s) { state = s; },
    setAsset(p, b) { assets.set(p, b); ver.set(p, (ver.get(p) || 0) + 1); },
    local: {
      notes: () => (snap = new Map(notes)),
      assets: () => { snapA = new Map([...assets.keys()].map((p) => [p, d.local.assetSig(p)])); return [...assets.keys()]; },
      assetSig: (p) => (assets.has(p) ? ver.get(p) + ':' + assets.get(p).length : undefined),
      assetSize: (p) => (assets.get(p) ? assets.get(p).fakeSize || assets.get(p).length : 0),
      unread: (p) => d.unread.has(p),
      saved: (p) => !d.unsaved.has(p),
      readAsset: async (p) => { d.reads++; return assets.get(p) || null; },
      writeNote: async (p, text) => {
        if (d.during) await d.during(p, ++writes);
        const was = snap.get(p), cur = notes.get(p);
        if (cur !== was || (cur === undefined && hit(notes, p))) return false;
        notes.set(p, text); snap.set(p, text); return true;
      },
      moveNote: async (a, b) => {
        if (notes.get(a) !== snap.get(a) || (hit(notes, b) && a.toLowerCase() !== b.toLowerCase())) return false;
        const t = notes.get(a); notes.delete(a); notes.set(b, t); snap.delete(a); snap.set(b, t); return true;
      },
      removeNote: async (p) => { if (notes.get(p) !== snap.get(p)) return false; trash.push([p, notes.get(p)]); notes.delete(p); return true; },
      writeAsset: async (p, b) => { if (d.local.assetSig(p) !== snapA.get(p)) return false; d.setAsset(p, b); const sig = d.local.assetSig(p); snapA.set(p, sig); return sig; },
      removeAsset: async (p) => { if (d.local.assetSig(p) !== snapA.get(p)) return false; assets.delete(p); return true; }
    },
    async sync(mock, extra = {}) {
      try {
        const r = await Sync.run(Object.assign({ request: mock.request, repo: 'me/notes', branch: 'main', dir: '', local: d.local, state: state && JSON.parse(JSON.stringify(state)), device: name, merge, pace: false, sleep: async () => {} }, extra));
        state = JSON.parse(JSON.stringify(r.state));
        return r;
      } catch (e) { if (e.state) state = JSON.parse(JSON.stringify(e.state)); throw e; }
    }
  };
  return d;
}
const keys = (m) => [...m.keys()].sort();
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const repo = (mock) => { const f = mock.files(); delete f['.fluorite-sync']; return f; };
let n = 0;
const ok = (v, msg) => { assert.ok(v, msg); n++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n++; };
// 저장소와 기기들의 노트가 모두 같은지
const agree = (mock, ...devs) => { const want = Object.entries(repo(mock)).filter(([k]) => /\.md$/.test(k)).sort(); for (const d of devs) eq([...d.notes].sort(), want, d.name); };

async function basics() {
  const mock = createMock();
  const pc = device('PC'), phone = device('휴대폰');

  // 빈 저장소에 처음 올리기 (그림 포함)
  pc.notes.set('수학/미적분.md', '# 미적분\n$\\int x\\,dx$');
  pc.notes.set('할 일.md', '- [ ] 숙제');
  pc.setAsset('첨부/그림.png', bytes(137, 80, 78, 71, 1, 2, 3));
  let r = await pc.sync(mock);
  eq(r.up, 3);
  eq(Object.keys(mock.files()).sort(), ['.fluorite-sync', '수학/미적분.md', '첨부/그림.png', '할 일.md']);

  // 다른 기기가 받기
  r = await phone.sync(mock);
  eq(r.down, 3);
  eq(phone.notes.get('수학/미적분.md'), '# 미적분\n$\\int x\\,dx$');
  eq([...phone.assets.get('첨부/그림.png')], [137, 80, 78, 71, 1, 2, 3]);

  // 바뀐 것이 없으면 요청 하나로 끝나고, 첨부도 다시 읽지 않는다
  let before = mock.calls.length; phone.reads = 0;
  r = await phone.sync(mock);
  eq([r.up, r.down, r.conflicts.length, mock.calls.length - before, phone.reads], [0, 0, 0, 1, 0]);

  // 휴대폰에서 고치고 새로 만들기 → PC 가 받음
  phone.notes.set('할 일.md', '- [x] 숙제');
  phone.notes.set('새 노트.md', '휴대폰에서 씀');
  r = await phone.sync(mock);
  eq(r.up, 2);
  r = await pc.sync(mock);
  eq(r.down, 2);
  eq(pc.notes.get('할 일.md'), '- [x] 숙제');

  // 지우기: PC 에서 지우면 휴대폰에서는 휴지통으로
  pc.notes.delete('새 노트.md');
  await pc.sync(mock);
  ok(!('새 노트.md' in mock.files()));
  r = await phone.sync(mock);
  eq(r.removedLocal, 1);
  ok(!phone.notes.has('새 노트.md') && phone.trash[0][0] === '새 노트.md');

  // 양쪽에서 같은 줄을 다르게 고치면: 이 기기 판은 그대로, 저장소 판은 (충돌 …) 사본으로 – 아무것도 잃지 않음
  pc.notes.set('수학/미적분.md', 'PC 판');
  await pc.sync(mock);
  phone.notes.set('수학/미적분.md', '휴대폰 판');
  r = await phone.sync(mock);
  eq(r.conflicts, ['수학/미적분.md']);
  const copy = [...phone.notes.keys()].find((k) => /^수학\/미적분 \(충돌 .+\)\.md$/.test(k));
  ok(copy && phone.notes.get(copy) === 'PC 판' && phone.notes.get('수학/미적분.md') === '휴대폰 판', [...phone.notes.keys()].join());
  r = await pc.sync(mock);
  eq([pc.notes.get('수학/미적분.md'), pc.notes.get(copy)], ['휴대폰 판', 'PC 판']);

  // 한쪽에서 지웠는데 다른 쪽에서 고쳤으면 고친 판을 살림
  pc.notes.delete('할 일.md'); await pc.sync(mock);          // PC 가 먼저 지움
  phone.notes.set('할 일.md', '- [x] 숙제\n- [ ] 새 할 일'); // 휴대폰은 (지워진 줄 모르고) 고침
  r = await phone.sync(mock);
  eq(mock.files()['할 일.md'], '- [x] 숙제\n- [ ] 새 할 일');
  await pc.sync(mock);
  eq(pc.notes.get('할 일.md'), '- [x] 숙제\n- [ ] 새 할 일');

  // 그림을 그 자리에서 고치면(손글씨) 올라가고 내려온다
  pc.setAsset('첨부/그림.png', bytes(137, 80, 78, 71, 9, 9));
  r = await pc.sync(mock);
  eq(r.up, 1);
  await phone.sync(mock);
  eq([...phone.assets.get('첨부/그림.png')], [137, 80, 78, 71, 9, 9]);

  // 저장소 안 폴더(dir)를 쓰면 그 아래만 본다
  const mock2 = createMock(), sub = device('폴더');
  sub.notes.set('a.md', 'A');
  await sub.sync(mock2, { dir: 'Fluorite' });
  eq(Object.keys(mock2.files()).sort(), ['Fluorite/.fluorite-sync', 'Fluorite/a.md']);
  mock2.commitDirect('README.md', '저장소 설명');
  r = await sub.sync(mock2, { dir: 'Fluorite' });
  eq([r.down, keys(sub.notes)], [0, ['a.md']]);
}

// 두 기기를 같은 노트들로 맞춰 둔다
async function pair(notes, assets = {}, opts) {
  const mock = createMock(opts), a = device('PC'), b = device('Android');
  for (const [p, t] of Object.entries(notes)) a.notes.set(p, t);
  for (const [p, t] of Object.entries(assets)) a.setAsset(p, t);
  await a.sync(mock); await b.sync(mock);
  return { mock, a, b };
}

async function merging() {
  // 서로 다른 줄을 고쳤으면 하나로 합친다 – 사본이 생기지 않는다
  let { mock, a, b } = await pair({ '일기.md': '# 일기\n\n아침\n\n저녁\n' });
  a.notes.set('일기.md', '# 일기\n\n아침 – PC\n\n저녁\n'); b.notes.set('일기.md', '# 일기\n\n아침\n\n저녁 – 폰\n');
  await a.sync(mock);
  let r = await b.sync(mock);
  eq([r.merged, r.conflicts, b.notes.get('일기.md')], [['일기.md'], [], '# 일기\n\n아침 – PC\n\n저녁 – 폰\n']);
  await a.sync(mock); agree(mock, a, b);

  // 오늘의 노트 끝에 둘 다 덧붙이기
  a.notes.set('일기.md', a.notes.get('일기.md') + '- PC 메모\n'); b.notes.set('일기.md', b.notes.get('일기.md') + '- 폰 메모\n');
  await a.sync(mock); await b.sync(mock); await a.sync(mock);
  ok(/- PC 메모\n/.test(a.notes.get('일기.md')) && /- 폰 메모\n/.test(a.notes.get('일기.md')) && a.notes.size === 1, a.notes.get('일기.md')); agree(mock, a, b);

  // 맞추는 사이에 이 기기에서 또 고치면 덮지 않고, 다음에 합친다
  ({ mock, a, b } = await pair({ 'n.md': '하나\n둘\n셋\n' }));
  a.notes.set('n.md', '하나 – PC\n둘\n셋\n'); await a.sync(mock);
  b.during = async (p) => { b.during = null; b.notes.set('n.md', '하나\n둘\n셋 – 막 쓴 글\n'); };
  r = await b.sync(mock);
  eq([b.notes.get('n.md'), r.again], ['하나\n둘\n셋 – 막 쓴 글\n', true]);
  r = await b.sync(mock);
  eq([b.notes.get('n.md'), r.again], ['하나 – PC\n둘\n셋 – 막 쓴 글\n', false]);
  await a.sync(mock); agree(mock, a, b);

  // 지우려는데 이 기기에서 그사이 고쳤으면 지우지 않고 다시 올린다
  a.notes.delete('n.md'); a.notes.set('딴.md', '딴'); await a.sync(mock);
  const remove = b.local.removeNote;
  b.local.removeNote = async (p) => { b.notes.set(p, '지우기 직전에 고침'); b.local.removeNote = remove; return remove(p); };
  await b.sync(mock);
  eq(b.notes.get('n.md'), '지우기 직전에 고침');
  await b.sync(mock); await a.sync(mock);
  eq(a.notes.get('n.md'), '지우기 직전에 고침'); agree(mock, a, b);

  // 줄바꿈(CRLF) · 글자 인코딩만 다른 노트는 고친 것이 아니다 – 사본도 커밋도 만들지 않는다
  ({ mock, a, b } = await pair({ 'x.md': 'x' }));
  mock.commitDirect('윈도.md', '첫 줄\r\n둘째 줄\r\n'); a.notes.set('윈도.md', '첫 줄\n둘째 줄\n');
  const commits = mock.log().length;
  r = await a.sync(mock); await b.sync(mock); await a.sync(mock); await b.sync(mock);
  eq([r.conflicts.length, mock.log().length - commits, b.notes.get('윈도.md'), mock.files()['윈도.md']], [0, 0, '첫 줄\n둘째 줄\n', '첫 줄\r\n둘째 줄\r\n']);
  b.notes.set('윈도.md', '첫 줄\n고침\n'); await b.sync(mock); await a.sync(mock);
  eq(a.notes.get('윈도.md'), '첫 줄\n고침\n');
}

async function renaming() {
  // 한쪽에서 이름을 바꾸면 다른 쪽에서도 이름이 바뀐다 (지우고 새로 받는 것이 아니라)
  let { mock, a, b } = await pair({ '초안.md': '보고서 글', '폴더/가.md': '가', '폴더/나.md': '나' });
  a.notes.set('보고서.md', a.notes.get('초안.md')); a.notes.delete('초안.md');
  let r = await a.sync(mock); eq([r.moved, r.up, r.removedRemote], [1, 0, 0]);
  r = await b.sync(mock); eq([r.moved, r.down, r.removedLocal, b.trash.length], [1, 0, 0, 0]); agree(mock, a, b);

  // 이름을 바꾼 사이 다른 기기에서 그 노트를 고쳤으면 – 둘로 갈라지지 않는다
  a.notes.set('최종.md', a.notes.get('보고서.md')); a.notes.delete('보고서.md');
  b.notes.set('보고서.md', '보고서 글\n폰에서 덧붙임');
  await a.sync(mock); await b.sync(mock); await a.sync(mock);
  eq([keys(a.notes).filter((k) => !k.includes('/')), a.notes.get('최종.md')], [['최종.md'], '보고서 글\n폰에서 덧붙임']); agree(mock, a, b);
  // 거꾸로: 고친 쪽이 먼저 올린 뒤 이름을 바꾼 쪽이 맞춤
  b.notes.set('최종.md', b.notes.get('최종.md') + '\n또 덧붙임'); await b.sync(mock);
  a.notes.set('제출.md', a.notes.get('최종.md')); a.notes.delete('최종.md'); await a.sync(mock); await b.sync(mock);
  eq([keys(b.notes).filter((k) => !k.includes('/')), b.notes.get('제출.md')], [['제출.md'], '보고서 글\n폰에서 덧붙임\n또 덧붙임']); agree(mock, a, b);

  // 폴더째 옮기기 (글이 같은 노트가 여럿이어도 이름으로 짝짓는다)
  for (const d of [a, b]) { d.notes.set('틀/1.md', ''); d.notes.set('틀/2.md', ''); d.notes.set('틀/3.md', '같은 틀'); d.notes.set('틀/4.md', '같은 틀'); }
  await a.sync(mock); await b.sync(mock);
  for (const i of [1, 2, 3, 4]) { a.notes.set('양식/' + i + '.md', a.notes.get('틀/' + i + '.md')); a.notes.delete('틀/' + i + '.md'); }
  await a.sync(mock); r = await b.sync(mock);
  eq([r.moved, b.trash.length], [4, 0]); agree(mock, a, b);

  // 대소문자만 바꾸기 (Windows · Android 는 둘을 같은 파일로 본다 – 새로 쓰고 옛것을 지우면 방금 쓴 것이 지워진다)
  a.notes.set('note.md', '대소문자'); await a.sync(mock); await b.sync(mock);
  a.notes.delete('note.md'); a.notes.set('Note.md', '대소문자 – 고침'); await a.sync(mock); await b.sync(mock);
  ok(b.notes.get('Note.md') === '대소문자 – 고침' && !b.notes.has('note.md') && !('note.md' in mock.files()), keys(b.notes).join()); agree(mock, a, b);

  // 양쪽에서 다른 이름으로 바꾸면 하나로
  a.notes.set('왼쪽.md', a.notes.get('Note.md')); a.notes.delete('Note.md'); b.notes.set('오른쪽.md', b.notes.get('Note.md')); b.notes.delete('Note.md');
  await a.sync(mock); await b.sync(mock); await a.sync(mock);
  ok(a.notes.has('왼쪽.md') && !a.notes.has('오른쪽.md')); agree(mock, a, b);

  // 두 기기가 대소문자만 다른 새 노트를 따로 만들면 – 두 글 모두 남고, 저장소에는 함께 둘 수 있는 이름만
  a.notes.set('Memo.md', 'PC 메모'); b.notes.set('memo.md', '폰 메모');
  await a.sync(mock); await b.sync(mock); await a.sync(mock); await b.sync(mock);
  const low = Object.keys(mock.files()).map((k) => k.toLowerCase());
  ok(new Set(low).size === low.length && Object.values(mock.files()).includes('PC 메모') && Object.values(mock.files()).includes('폰 메모'), Object.keys(mock.files()).join()); agree(mock, a, b);

  // 폴더 이름의 대소문자가 기기마다 달라도 서로 끝없이 옮기지 않는다
  ({ mock, a, b } = await pair({ 'Math/가.md': '가' }));
  b.notes.set('math/가.md', '가'); b.notes.delete('Math/가.md'); b.notes.set('math/나.md', '나');
  for (let i = 0; i < 3; i++) { await b.sync(mock); await a.sync(mock); }
  eq([keys(a.notes), keys(b.notes), Object.keys(repo(mock)).sort()], [['Math/가.md', 'Math/나.md'], ['math/가.md', 'math/나.md'], ['Math/가.md', 'Math/나.md']]);
  const c = mock.log().length; await b.sync(mock); await a.sync(mock); eq(mock.log().length, c);
}

async function attachments() {
  // 폴더를 옮겨도 그림을 다시 올리거나 받지 않는다
  let { mock, a, b } = await pair({ 'n.md': '![[그림.png]]' }, { '첨부/그림.png': bytes(1, 2, 3), '첨부/소리.mp3': bytes(4, 5) });
  a.setAsset('자료/그림.png', a.assets.get('첨부/그림.png')); a.assets.delete('첨부/그림.png');
  let from = mock.calls.length; await a.sync(mock); await b.sync(mock);
  eq([keys(b.assets), mock.calls.slice(from).filter((c) => /git\/blobs/.test(c)).length], [['자료/그림.png', '첨부/소리.mp3'], 0]);

  // 양쪽에서 고친 그림은 두 판 모두
  a.setAsset('자료/그림.png', bytes(7)); b.setAsset('자료/그림.png', bytes(8)); await a.sync(mock); let r = await b.sync(mock); await a.sync(mock);
  eq([r.conflicts.length, a.assets.size, [...a.assets.values()].map((x) => x.join()).sort()], [1, 3, ['4,5', '7', '8']]);

  // 읽지 못한 파일 · 아직 저장하지 못한 글은 “지운 것” 이 아니다
  a.unread.add('n.md'); a.notes.delete('n.md'); await a.sync(mock); ok('n.md' in mock.files()); a.unread.clear(); a.notes.set('n.md', '![[그림.png]]');
  a.notes.set('못 쓴 글.md', '디스크가 꽉 참'); a.unsaved.add('못 쓴 글.md'); await a.sync(mock);
  a.notes.delete('못 쓴 글.md'); a.unsaved.clear();                                     // 저장하지 못한 채 앱이 꺼졌다
  await a.sync(mock); eq(a.notes.get('못 쓴 글.md'), '디스크가 꽉 참');

  // 쓰지 못한 채로 앱에서 계속 고쳐도 (앱이 켜져 있는 동안) 제가 올린 판과 충돌하지 않는다
  const live = new Map(); a.unsaved.add('못 쓴 글.md');
  for (const t of ['한 줄', '한 줄 더', '다른 줄']) { a.notes.set('못 쓴 글.md', t); r = await a.sync(mock, { live }); eq([r.conflicts.length, r.merged.length, mock.files()['못 쓴 글.md']], [0, 0, t]); }
  a.unsaved.clear(); await a.sync(mock, { live }); eq([live.size, '못 쓴 글.md' in a.state.files], [0, true]);

  // 첨부를 다루지 못하는 기기(assets: null) · 첨부 끄기: 저장소의 첨부를 지우지 않고, 지난 상태도 그대로
  const files = b.state.files, old = b.local.assets; b.local.assets = () => null; await b.sync(mock); b.local.assets = old;
  ok('자료/그림.png' in mock.files() && b.state.files['첨부/소리.mp3'] === files['첨부/소리.mp3']);
  a.assets.delete('첨부/소리.mp3'); await a.sync(mock, { assets: false }); ok('첨부/소리.mp3' in mock.files());
  await a.sync(mock); ok(!('첨부/소리.mp3' in mock.files()));

  // 30MB 를 넘는 첨부는 그대로 두고 알린다
  const big = bytes(1); big.fakeSize = 31 * 1024 * 1024; a.setAsset('영상.mp4', big); r = await a.sync(mock);
  ok(r.skipped.includes('영상.mp4') && !('영상.mp4' in mock.files()) && a.assets.has('영상.mp4'));
  a.assets.delete('영상.mp4');

  // 첨부가 많으면 나눠 올리고, 도중에 끊겨도 올린 데까지는 남는다
  for (let i = 0; i < 70; i++) a.setAsset('많음/' + i + '.png', bytes(50, i, i >> 2));
  let posts = 0; mock.fail = (m, p) => (m === 'POST' && p === '/git/blobs' && ++posts > 40 ? Object.assign(new Error('한참 기다려야 함'), { status: 403, retryAfter: 3000 }) : null);
  await assert.rejects(a.sync(mock)); mock.fail = null;
  eq(Object.keys(mock.files()).filter((k) => k.startsWith('많음/')).length, 30);
  posts = mock.calls.filter((c) => c === 'POST /repos/me/notes/git/blobs').length; r = await a.sync(mock);
  eq([r.up, mock.calls.filter((c) => c === 'POST /repos/me/notes/git/blobs').length - posts], [40, 40]);

  // 아주 많으면 먼저 묻고, 아니라고 하면 노트만 맞춘다
  const c = device('새 기기'); let asked = null;
  r = await c.sync(mock, { bigBytes: 100, confirmBig: async (x) => { asked = x; return false; } });
  ok(r.assetsOff && asked.down.count >= 70 && c.assets.size === 0 && c.notes.size > 0, JSON.stringify(asked));

  // 예전 판(1.34) 앱이 저장소에서 지운 첨부를 이 기기에서까지 지우지 않는다. 그 기기가 새 판이 되면 다시 올린다
  ({ mock, a, b } = await pair({ 'n.md': 'n' }, { '그림.png': bytes(1, 2, 3), '그림2.png': bytes(4) }));
  mock.commitDirect([['그림.png', null], ['n.md', 'n 고침']], null, 'Android: 노트 1개 올림, 1개 지움');
  r = await a.sync(mock);
  ok(a.assets.has('그림.png') && r.held.includes('그림.png') && a.notes.get('n.md') === 'n 고침' && !('그림.png' in mock.files()));
  await a.sync(mock); ok(a.assets.has('그림.png') && !('그림.png' in mock.files()));          // 지우고 올리기를 되풀이하지 않는다
  mock.commitDirect('n.md', 'n 또', 'Android: 노트 1개 올림\n\nFluorite-Sync: 2'); await a.sync(mock); ok('그림.png' in mock.files());
  mock.commitDirect('그림.png', null, 'Android: 1개 지움\n\nFluorite-Sync: 2'); await a.sync(mock); ok(!a.assets.has('그림.png'));      // 새 판에서 지운 것은 지운다
  // 1.34 의 상태(지문 없음)를 이어받아도 첨부를 지우지 않고 올린다
  const pc = device('옛 PC'); pc.notes.set('n.md', 'n 또'); pc.setAsset('PC 그림.png', bytes(9, 9));
  pc.state = { head: 'x', files: { '그림2.png': b.state.files['그림2.png'] }, dirty: {}, at: 1 }; await pc.sync(mock);      // 받지 않았는데 받았다고 적혀 있다
  ok('PC 그림.png' in mock.files() && '그림2.png' in mock.files() && pc.assets.has('그림2.png'));
  // 잠시 뒤 다시 하라는 답
  const head = (h) => (k) => (k in h ? h[k] : null);
  eq([Sync.retryAfter(403, head({ 'retry-after': '7' })), Sync.retryAfter(403, head({}), { message: 'You have exceeded a secondary rate limit' }), Sync.retryAfter(403, head({}), { message: 'Resource not accessible' }), Sync.retryAfter(200, head({ 'retry-after': '7' }))], [7, 60, undefined, undefined]);
  ok(Math.abs(Sync.retryAfter(403, head({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.now() / 1000 + 120) })) - 120) < 3);
}

async function safety() {
  // 한꺼번에 많이 지우게 되면 묻고, 아니라고 하면 되돌려 놓는다
  const many = {}; for (let i = 0; i < 9; i++) many['묶음 ' + i + '.md'] = '글 ' + i;
  let { mock, a, b } = await pair(many);
  b.notes.clear();
  let asked = [];
  let r = await b.sync(mock, { confirmDeletes: async (...x) => { asked.push(x); return false; } });
  eq([asked, r.removedRemote, b.notes.size, Object.keys(repo(mock)).length], [[[9, 9, false]], 0, 9, 9]);
  mock.commitDirect(Object.keys(many).map((k) => [k, null])); asked = [];
  r = await a.sync(mock, { confirmDeletes: async (...x) => { asked.push(x); return false; } });
  eq([asked, a.notes.size, Object.keys(repo(mock)).length], [[[9, 9, true]], 9, 9]);

  // 저장소를 지우고 새로 만들었으면 노트를 지우는 것이 아니라 처음부터 올린다
  mock.recreate(); r = await a.sync(mock); eq([a.notes.size, r.up, a.trash.length], [9, 9, 0]);
  ({ mock, a, b } = await pair({ 'x.md': 'x', 'y.md': 'y' }));
  mock.recreate(); await device('딴 기기').sync(mock); mock.commitDirect('z.md', 'z');
  await a.sync(mock); eq([keys(a.notes), a.trash.length], [['x.md', 'y.md', 'z.md'], 0]); agree(mock, a);

  // 없는 가지는 그렇다고 말한다. 가지를 바꾸면 지난 상태를 쓰지 않는다
  await assert.rejects(a.sync(mock, { branch: '없는-가지' }), /가지/); n++;
  ok(keys(a.notes).length === 3);

  // 파일 목록이 잘려 와도 나머지를 지운 것으로 보지 않는다
  const lots = {}; for (let i = 0; i < 40; i++) lots['폴더 ' + (i % 5) + '/깊이/노트 ' + i + '.md'] = '글 ' + i;
  ({ mock, a, b } = await pair(lots, {}, { maxTree: 6 }));
  mock.commitDirect('맨 위.md', '위'); r = await b.sync(mock);
  eq([b.notes.size, r.removedLocal, b.trash.length], [41, 0, 0]); await a.sync(mock); agree(mock, a, b);

  // 노트 수백 개도 요청 몇 번으로 (예전에는 노트마다 하나씩이라 GitHub 의 시간당 한도를 넘었다)
  const mock2 = createMock(), c = device('큰 보관함'); for (let i = 0; i < 500; i++) c.notes.set('노트 ' + i + '.md', '글 ' + i + ' ' + 'ㄱ'.repeat(200));
  c.notes.set('이상한 글자.md', 'NUL \u0000 과 짝 없는 글자 \ud800 끝');
  await c.sync(mock2); ok(mock2.calls.length < 20, mock2.calls.length); eq(Object.keys(repo(mock2)).length, 501);
  const d = device('둘째'); await d.sync(mock2); eq([d.notes.size, d.notes.get('이상한 글자.md')], [501, 'NUL \u0000 과 짝 없는 글자 \ufffd 끝']);
  await c.sync(mock2); eq(c.notes.get('이상한 글자.md'), 'NUL \u0000 과 짝 없는 글자 \ud800 끝');

  // 그사이 다른 기기가 먼저 올렸으면(빨리 감기 안 됨) 다시 받아서 맞춤
  ({ mock, a, b } = await pair({ 'n.md': '하나\n둘\n셋\n' }));
  a.notes.set('n.md', '하나\n둘\n셋 – PC\n'); let once = true;
  mock.fail = (m) => { if (m === 'PATCH' && once) { once = false; mock.commitDirect('n.md', '하나 – 폰\n둘\n셋\n'); } return null; };
  r = await a.sync(mock); mock.fail = null;
  eq([a.notes.get('n.md'), r.conflicts.length], ['하나 – 폰\n둘\n셋 – PC\n', 0]); await b.sync(mock); agree(mock, a, b);

  // 잠깐의 오류 · 사용량 제한은 기다렸다가 이어서, 답만 잃어버렸어도 두 번 올리지 않는다
  let k = 0; const waits = [];
  a.notes.set('새.md', '새'); mock.fail = () => { k++; return k === 2 ? { after: Object.assign(new Error('끊김'), { status: 502 }) } : k === 4 ? Object.assign(new Error('막힘'), { status: 403, retryAfter: 7 }) : null; };
  await a.sync(mock, { sleep: async (ms) => { waits.push(ms); } }); mock.fail = null;
  ok(waits.includes(7500) && waits.includes(1000), waits.join()); await b.sync(mock); agree(mock, a, b);
  // 토큰이 틀린 것 같은 오류는 바로 알린다
  k = 0; mock.fail = () => { k++; return Object.assign(new Error('토큰'), { status: 401 }); };
  await assert.rejects(a.sync(mock), /토큰/); eq(k, 1); mock.fail = null;
}

// 무작위로 – 기기 셋이 아무 때나 만들고 · 고치고 · 옮기고 · 지우고 · 맞추고, 요청은 이따금 실패한다.
// 마지막에 모두 같아야 하고, 일부러 지우지 않은 글은 어딘가에 남아 있어야 한다
async function random(seed) {
  let x = seed;
  const rnd = (m) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % m; };
  const pick = (a) => a[rnd(a.length)];
  const mock = createMock({ maxTree: rnd(3) ? Infinity : 4 }), devs = ['PC', 'Android', 'iPhone 웹 앱'].map(device);
  const alive = new Map();       // 표시 → 마지막으로 그 표시를 지운 기록이 없는지
  let token = 0;
  const names = ['a', 'b', 'c', 'D', 'd', '가', '나'], folders = ['', '', 'f/', 'g/', 'f/h/'], withPics = !rnd(2);
  const where = () => pick(folders) + pick(names) + '.md';
  const has = (d, p) => [...d.notes.keys()].some((q) => q.toLowerCase() === p.toLowerCase());
  const log = [];
  const kill = (text) => { for (const m of text.match(/#\d+#/g) || []) alive.delete(m); };
  const edit = (d, p) => {
    const lines = (d.notes.get(p) || '').split('\n'), t = '#' + (++token) + '#', i = rnd(lines.length + 1);
    if (rnd(4) || !lines[i]) lines.splice(i, 0, '줄 ' + t); else { kill(lines[i]); lines[i] = '바꾼 줄 ' + t; }
    alive.set(t, true); d.notes.set(p, lines.join('\n')); log.push(d.name + ' 고침 ' + p + ' ' + t);
  };
  // 첨부: 내용의 첫 두 바이트가 표시. 새로 넣고 · 그 자리에서 고치고 · 옮기고 · 지운다
  const pics = new Map();        // 표시 → 지우거나 덮지 않았는지
  const picOf = (b) => b[0] * 256 + b[1];
  const actPic = (d) => {
    const all = [...d.assets.keys()], k = rnd(6), fresh = () => { const t = ++token; pics.set(t, true); return bytes(t >> 8, t & 255); };
    if (k < 2 || !all.length) { const p = pick(folders) + pick(['그림', '소리']) + rnd(3) + '.png'; if (!all.includes(p)) { d.setAsset(p, fresh()); log.push(d.name + ' 첨부 ' + p + ' ' + token); } return; }
    const p = pick(all), b = d.assets.get(p);
    if (k < 3) { pics.delete(picOf(b)); d.setAsset(p, fresh()); log.push(d.name + ' 첨부 고침 ' + p + ' ' + token); return; }
    if (k < 5) { const q = pick(folders) + baseOf(p); if (!all.includes(q)) { d.setAsset(q, b); d.assets.delete(p); log.push(d.name + ' 첨부 옮김 ' + p + ' → ' + q); } return; }
    pics.delete(picOf(b)); d.assets.delete(p); log.push(d.name + ' 첨부 지움 ' + p);
  };
  const act = (d) => {
    const all = [...d.notes.keys()], k = rnd(10);
    if (withPics && !rnd(4)) return actPic(d);
    if (k < 2 || !all.length) { const p = where(); if (!has(d, p)) { d.notes.set(p, ''); edit(d, p); } return; }
    const p = pick(all);
    if (k < 7) return edit(d, p);
    if (k < 9) { const q = where(); if (!has(d, q) || (q !== p && q.toLowerCase() === p.toLowerCase())) { const t = d.notes.get(p); d.notes.delete(p); d.notes.set(q, t); log.push(d.name + ' 옮김 ' + p + ' → ' + q); } return; }
    kill(d.notes.get(p)); d.notes.delete(p); log.push(d.name + ' 지움 ' + p);
  };
  const sync = async (d, calm) => {
    if (!calm) {
      if (!rnd(3)) d.during = async () => { if (!rnd(4)) act(d); };
      if (!rnd(6)) { let c = rnd(5); for (const f of ['writeNote', 'moveNote', 'removeNote', 'writeAsset']) { const was = d.local[f]; d.local[f] = async (...a) => { if (c-- === 0) throw new Error('디스크 오류'); return was(...a); }; undo.push(() => { d.local[f] = was; }); } }
      if (!rnd(3)) { let c = rnd(12) + 3; mock.fail = (m, p) => (--c === 0 ? (rnd(2) ? { after: Object.assign(new Error('끊김'), { status: rnd(2) ? 0 : 400 }) } : Object.assign(new Error('실패'), { status: 400 })) : c === -4 ? (act(d), null) : null); }
    }
    try { await d.sync(mock); log.push(d.name + ' 맞춤'); } catch (e) { if (e.status !== 400) throw e; log.push(d.name + ' 맞추다 실패'); }
    mock.fail = null; d.during = null; while (undo.length) undo.pop()();
  };
  const undo = [];
  try {
    for (let i = 0; i < 40; i++) { const d = pick(devs); if (rnd(4)) act(d); else await sync(d); }
    for (let i = 0; i < 4; i++) for (const d of devs) await sync(d, true);
    const head = mock.log().length; for (const d of devs) await sync(d, true);
    assert.strictEqual(mock.log().length, head, '더 맞출 것이 없어야 한다');
    const want = JSON.stringify(Object.entries(repo(mock)).filter(([k]) => /\.md$/.test(k)).sort());
    for (const d of devs) assert.strictEqual(JSON.stringify([...d.notes].sort()), want, d.name + ' 이(가) 저장소와 다름');
    const low = Object.keys(mock.files()).map((k) => k.toLowerCase());
    assert.strictEqual(new Set(low).size, low.length, '대소문자만 다른 이름이 남음');
    const everything = want + devs.map((d) => d.trash.map((t) => t[1]).join('\n')).join('\n');
    for (const t of alive.keys()) assert.ok(everything.includes(t), '사라진 글 ' + t);
    const shown = (m) => JSON.stringify([...m].map(([k, b]) => [k, picOf(b)]).sort());
    for (const d of devs) assert.strictEqual(shown(d.assets), shown(devs[0].assets), d.name + ' 의 첨부가 다름');
    const left = new Set([...devs[0].assets.values()].map(picOf));
    for (const t of pics.keys()) assert.ok(left.has(t), '사라진 첨부 ' + t);
  } catch (e) { e.message = 'seed ' + seed + ': ' + e.message + '\n' + log.join('\n'); throw e; }
  n++;
}

(async () => {
  await basics(); await merging(); await renaming(); await attachments(); await safety();
  const count = +process.env.SYNC_FUZZ || 300;
  for (let s = 1; s <= count; s++) await random(s * 7919);
  console.log(`[동기화]           ${n}개 테스트 통과`);
})().catch((e) => { console.error('FAIL', e.message, '\n' + e.stack); process.exit(1); });
