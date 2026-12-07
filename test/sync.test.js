// 기기 간 동기화 엔진 (js/sync.js) – 가짜 GitHub 로 기기 두 대를 맞춰 본다
// 실행: node test/sync.test.js
'use strict';
const assert = require('assert');
const Sync = require('../js/sync.js');
const { createMock } = require('./fixtures/github-mock.js');

// 기기 하나: 노트 · 첨부 · 휴지통 · 지난 동기화 상태
function device(name) {
  const notes = new Map(), assets = new Map(), trash = [];
  let state = null;
  const local = {
    notes: () => new Map(notes),
    assets: () => [...assets.keys()],
    readAsset: async (p) => assets.get(p) || null,
    writeNote: async (p, text) => { notes.set(p, text); },
    removeNote: async (p, kind) => { if (kind === 'asset') assets.delete(p); else { trash.push(p); notes.delete(p); } },
    writeAsset: async (p, bytes) => { assets.set(p, bytes); },
    removeAsset: async (p) => { assets.delete(p); }
  };
  return {
    name, notes, assets, trash,
    async sync(mock, extra = {}) {
      const r = await Sync.run(Object.assign({ request: mock.request, repo: 'me/notes', branch: 'main', dir: '', local, state, device: name, assets: true }, extra));
      state = r.state;
      return r;
    },
    markDirty(p) { if (state) state.dirty[p] = true; }
  };
}

(async () => {
  let n = 0;
  const mock = createMock();
  const pc = device('PC'), phone = device('휴대폰');

  // 1) 빈 저장소에 처음 올리기 (그림 포함)
  pc.notes.set('수학/미적분.md', '# 미적분\n$\\int x\\,dx$');
  pc.notes.set('할 일.md', '- [ ] 숙제');
  pc.assets.set('첨부/그림.png', new Uint8Array([137, 80, 78, 71, 1, 2, 3]));
  let r = await pc.sync(mock);
  assert.strictEqual(r.up, 3); n++;
  assert.deepStrictEqual(Object.keys(mock.files()).sort(), ['.fluorite-sync', '수학/미적분.md', '첨부/그림.png', '할 일.md']); n++;

  // 2) 다른 기기가 받기
  r = await phone.sync(mock);
  assert.strictEqual(r.down, 3); n++;
  assert.strictEqual(phone.notes.get('수학/미적분.md'), '# 미적분\n$\\int x\\,dx$'); n++;
  assert.deepStrictEqual([...phone.assets.get('첨부/그림.png')], [137, 80, 78, 71, 1, 2, 3]); n++;

  // 3) 바뀐 것이 없으면 아무것도 하지 않음 (첨부는 다시 읽지도 않음)
  r = await phone.sync(mock);
  assert.deepStrictEqual([r.up, r.down, r.conflicts.length], [0, 0, 0]); n++;

  // 4) 휴대폰에서 고치고 새로 만들기 → PC 가 받음
  phone.notes.set('할 일.md', '- [x] 숙제');
  phone.notes.set('새 노트.md', '휴대폰에서 씀');
  r = await phone.sync(mock);
  assert.strictEqual(r.up, 2); n++;
  r = await pc.sync(mock);
  assert.strictEqual(r.down, 2); n++;
  assert.strictEqual(pc.notes.get('할 일.md'), '- [x] 숙제'); n++;

  // 5) 지우기: PC 에서 지우면 휴대폰에서는 휴지통으로
  pc.notes.delete('새 노트.md');
  await pc.sync(mock);
  assert.ok(!('새 노트.md' in mock.files())); n++;
  r = await phone.sync(mock);
  assert.strictEqual(r.removedLocal, 1); n++;
  assert.ok(!phone.notes.has('새 노트.md') && phone.trash.includes('새 노트.md')); n++;

  // 6) 양쪽에서 같은 노트를 고치면: 이 기기 판은 그대로, 저장소 판은 (충돌 …) 사본으로 – 아무것도 잃지 않음
  pc.notes.set('수학/미적분.md', 'PC 판');
  await pc.sync(mock);
  phone.notes.set('수학/미적분.md', '휴대폰 판');
  r = await phone.sync(mock);
  assert.deepStrictEqual(r.conflicts, ['수학/미적분.md']); n++;
  const copy = [...phone.notes.keys()].find((k) => /^수학\/미적분 \(충돌 .+\)\.md$/.test(k));
  assert.ok(copy && phone.notes.get(copy) === 'PC 판' && phone.notes.get('수학/미적분.md') === '휴대폰 판', [...phone.notes.keys()].join()); n++;
  r = await pc.sync(mock);
  assert.strictEqual(pc.notes.get('수학/미적분.md'), '휴대폰 판'); n++;
  assert.strictEqual(pc.notes.get(copy), 'PC 판'); n++;

  // 7) 한쪽에서 지웠는데 다른 쪽에서 고쳤으면 고친 판을 살림
  pc.notes.delete('할 일.md'); await pc.sync(mock);          // PC 가 먼저 지움
  phone.notes.set('할 일.md', '- [x] 숙제\n- [ ] 새 할 일'); // 휴대폰은 (지워진 줄 모르고) 고침
  r = await phone.sync(mock);
  assert.strictEqual(mock.files()['할 일.md'], '- [x] 숙제\n- [ ] 새 할 일'); n++;
  await pc.sync(mock);
  assert.strictEqual(pc.notes.get('할 일.md'), '- [x] 숙제\n- [ ] 새 할 일'); n++;

  // 8) 그림을 고치면 (dirty 표시) 올라감
  pc.assets.set('첨부/그림.png', new Uint8Array([137, 80, 78, 71, 9, 9]));
  pc.markDirty('첨부/그림.png');
  r = await pc.sync(mock);
  assert.strictEqual(r.up, 1); n++;
  await phone.sync(mock);
  assert.deepStrictEqual([...phone.assets.get('첨부/그림.png')], [137, 80, 78, 71, 9, 9]); n++;

  // 9) 그사이 다른 기기가 먼저 올렸으면(빨리 감기 안 됨) 다시 받아서 맞춤
  mock.commitDirect('다른 곳.md', '웹에서 바로 올림');
  pc.notes.set('PC 새 글.md', 'PC');
  r = await pc.sync(mock);
  assert.ok(pc.notes.get('다른 곳.md') === '웹에서 바로 올림' && mock.files()['PC 새 글.md'] === 'PC'); n++;

  // 10) 한꺼번에 많이 지우게 되면 묻고, 아니라고 하면 지우지 않음
  for (let i = 0; i < 8; i++) pc.notes.set('묶음 ' + i + '.md', '' + i);
  await pc.sync(mock);
  const empty = device('빈 PC');
  await empty.sync(mock);                                   // 다 받음
  for (const k of [...empty.notes.keys()]) empty.notes.delete(k);   // 모두 지운 것처럼
  let asked = 0;
  r = await empty.sync(mock, { confirmDeletes: async () => { asked++; return false; } });
  assert.ok(asked === 1 && r.removedRemote === 0 && Object.keys(mock.files()).length > 8); n++;

  // 11) 저장소 안 폴더(dir)를 쓰면 그 아래만 본다
  const mock2 = createMock();
  const sub = device('폴더');
  sub.notes.set('a.md', 'A');
  await sub.sync(mock2, { dir: 'Fluorite' });
  assert.deepStrictEqual(Object.keys(mock2.files()).sort(), ['Fluorite/.fluorite-sync', 'Fluorite/a.md']); n++;

  console.log(`[동기화]           ${n}개 테스트 통과`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
