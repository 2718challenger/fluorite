// 계획표(src/editor/planner.js) 순수 함수 시험 – node test/planner.test.js
const assert = require('assert');
const path = require('path');
const fs = require('fs');

(async () => {
  // 바깥 import 가 없는 ES 모듈이라 data: 주소로 읽는다 (package.json 에 type 이 없어 생기는 경고를 피함)
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'editor', 'planner.js'), 'utf8');
  const P = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let n = 0;
  const t = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };
  const mk = (rows) => ({ header: ['2026-12-12', '과제', '添'], align: ['left', 'center', 'right'], body: rows.map((r) => [r, 'x', '']), cols: 3 });
  const col = (m) => m.body.map((r) => r[0]).join(' ');
  // 사진 속 계획표: 12시간 표기, 12시를 두 번 넘김
  const pic = ['10:00~10:15', '~11:25', '~12:30', '~2:00', '~5:00', '~6:00', '~7:00', '~9:00', '~11:40', '~12:40'];
  const hm = (x) => Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0');

  t('시각 열 알아보기', () => {
    assert.strictEqual(P.timeColumn(mk(pic)), 0);
    assert.strictEqual(P.isPlanner(mk(pic)), true);
    assert.strictEqual(P.isPlanner({ header: ['a', 'b'], body: [['1', '2'], ['3', '4']], cols: 2 }), false);
    assert.strictEqual(P.isPlanner({ header: ['과목', '시각'], body: [['국어', '**9:00**'], ['수학', '~10:30'], ['영어', '']], cols: 2 }), true, '서식 · 빈 칸 섞여도');
  });
  t('시각 읽기 (12시 넘김 · ~ 는 앞 행 끝부터)', () => {
    const info = P.readTimes(mk(pic));
    assert.strictEqual(info.h12, true);
    assert.strictEqual(info.rows.map((r) => hm(r.start) + '-' + hm(r.end)).join(' '),
      '10:00-10:15 10:15-11:25 11:25-12:30 12:30-14:00 14:00-17:00 17:00-18:00 18:00-19:00 19:00-21:00 21:00-23:40 23:40-24:40');
  });
  t('모두 밀기 · 이 행부터 당기기', () => {
    let m = mk(pic); assert.strictEqual(P.shiftTimes(m, 30), 10);
    assert.strictEqual(col(m), '10:30~10:45 ~11:55 ~1:00 ~2:30 ~5:30 ~6:30 ~7:30 ~9:30 ~12:10 ~1:10');
    m = mk(pic); P.shiftTimes(m, -15, 3);
    assert.strictEqual(col(m), '10:00~10:15 ~11:25 ~12:30 ~1:45 ~4:45 ~5:45 ~6:45 ~8:45 ~11:25 ~12:25');
    m = mk(['09:00~10:00', '~11:00', '~23:30', '~00:30']); P.shiftTimes(m, 45);
    assert.strictEqual(col(m), '09:45~10:45 ~11:45 ~00:15 ~01:15', '24시간 표기는 그대로 (0 채움)');
  });
  t('밀 분 읽기', () => {
    const got = ['10', '-15', '+1:30', '90분', '1시간', '1시간 30분', '-0:20', 'abc', '1.5시간', '-0.5h', '1시간 반', '반시간', '1.5', '시간', '반'].map((s) => P.parseMinutes(s));
    assert.deepStrictEqual(got, [10, -15, 90, 90, 60, 90, -20, null, 90, -30, 90, 30, null, null, null]);
  });
  t('오전 · 오후 · AM · PM 을 적은 시각', () => {
    let m = mk(['오전 9:00~10:30', '~오후 12:30', '오후 2:00 ~ 3:00', '~11:30']);
    assert.strictEqual(P.isPlanner(m), true);
    assert.strictEqual(P.readTimes(m).rows.map((r) => hm(r.start) + '-' + hm(r.end)).join(' '), '9:00-10:30 10:30-12:30 14:00-15:00 15:00-23:30');
    P.shiftTimes(m, 90);
    assert.strictEqual(m.body.map((r) => r[0]).join(' | '), '오전 10:30~12:00 | ~오후 2:00 | 오후 3:30 ~ 4:30 | ~1:00');
    m = mk(['10:00 AM - 11:45 AM', '- 1:00 PM'].map((x) => x.replace(/^- /, '~'))); P.shiftTimes(m, 30);
    assert.strictEqual(m.body.map((r) => r[0]).join(' | '), '10:30 AM - 12:15 PM | ~1:30 PM');
    m = mk(['오후 10:00~오후 11:00', '~오전 12:30']); P.addRow(m);
    assert.strictEqual(m.body.map((r) => r[0]).join(' | '), '오후 10:00~오후 11:00 | ~오전 12:30 | ~오전 2:00');
    assert.strictEqual(P.isPlanner({ header: ['a', 'b'], body: [['오전 회의', '1'], ['오후 회의', '2']], cols: 2 }), false);
  });
  t('빈 칸은 끝낸 일로 표시하지 않는다', () => { const m = mk(['9:00~10:00', '~11:00']); m.body[0][1] = ' '; assert.strictEqual(P.toggleDone(m, 0), false); assert.strictEqual(m.body[0][1], ' '); });
  t('전각 물결 ～ 〜 · 빼기 기호 − · 전각 숫자', () => {
    for (const w of ['～', '〜']) { const m = mk(['9:00' + w + '10:00', w + '11:00']); assert.strictEqual(P.isPlanner(m), true, w); P.shiftTimes(m, 30); assert.strictEqual(col(m), '9:30' + w + '10:30 ' + w + '11:30'); assert.strictEqual(P.readTimes(m).rows[1].start, 630, w + ' 는 앞 행 끝부터'); }
    assert.deepStrictEqual(['−30', '２０', '−1:30'].map((s) => P.parseMinutes(s)), [-30, 20, -90]);
  });
  t('일부만 취소선인 칸을 끝낸 일로', () => {
    const m = mk(['9:00~10:00', '~11:00']); m.body[0][1] = '~~가~~ 나'; m.body[1][1] = '~~가~~ 나 ~~다~~';
    assert.deepStrictEqual([P.isDone(m, 0), P.isDone(m, 1)], [false, false]);
    P.toggleDone(m, 0); P.toggleDone(m, 1);
    assert.deepStrictEqual(m.body.map((r) => r[1]), ['~~가 나~~', '~~가 나 다~~']);
    P.toggleDone(m, 0); assert.strictEqual(m.body[0][1], '가 나');
  });
  t('다음 시간 행', () => {
    let m = mk(pic); P.addRow(m);
    assert.strictEqual(m.body[m.body.length - 1][0], '~1:40');
    m = mk(['10:00~11:00', '11:00~12:30']); P.addRow(m);
    assert.strictEqual(col(m), '10:00~11:00 11:00~12:30 12:30~2:00');
  });
  t('끝낸 일 · 요약 · 지금 행', () => {
    const m = mk(pic); m.body[7][1] = '~~생명 프린트~~';
    assert.strictEqual(P.isDone(m, 7), true);
    P.toggleDone(m, 0); assert.strictEqual(m.body[0][1], '~~x~~'); P.toggleDone(m, 0); assert.strictEqual(m.body[0][1], 'x');
    const s = P.summary(m);
    assert.deepStrictEqual([P.formatDuration(s.total), P.formatDuration(s.done), P.formatDuration(s.left)], ['14시간 40분', '2시간', '12시간 40분']);
    assert.strictEqual(P.nowRow(m, new Date(2026, 11, 12, 14, 30)), 4);
    assert.strictEqual(P.nowRow(m, new Date(2026, 11, 13, 0, 20)), 9, '자정 넘긴 행');
    assert.strictEqual(P.nowRow(m, new Date(2026, 11, 14, 11, 0)), -1, '다른 날');
  });
  t('틀', () => {
    assert.strictEqual(P.template({ date: '2026-12-12', start: 22 * 60, end: 60, step: 90, h12: false }),
      '| 2026-12-12 | 과제 | 확인 |\n|:---|:---:|---:|\n| 22:00~23:30 |  |  |\n| ~01:00 |  |  |');
    assert.strictEqual(P.template({ start: 600, end: 780, step: 60 }).split('\n').slice(2).map((l) => l.split('|')[1].trim()).join(' '), '10:00~11:00 ~12:00 ~1:00');
  });
  console.log(`계획표 시험 ${n}개 통과`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
