// 데스크톱 앱의 보관함 폴더 읽고 쓰기 (electron/disk.js) – 진짜 디스크에서. CI 의 Windows 에서도 돈다
// 실행: node test/disk.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const disk = require('../electron/disk.js');

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const fails = async (p, re, m) => { await assert.rejects(p, (e) => re.test(e.code || '') || re.test(e.message), m); n++; };
const err = (code) => Object.assign(new Error(code + ': 시험'), { code });
// fs 의 함수 하나를 잠깐 바꿔 놓고 (백신이 파일을 잡고 있는 것처럼)
async function withFs(obj, name, make, fn) { const real = obj[name]; obj[name] = make(real); try { return await fn(); } finally { obj[name] = real; } }

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fluorite-disk-'));
  const p = (rel) => path.join(root, ...rel.split('/'));
  const put = (rel, data) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), data); };
  const read = (rel) => fs.readFileSync(p(rel), 'utf8');
  const junk = () => fs.readdirSync(root, { recursive: true }).map(String).filter((x) => /\.fluorite-/.test(x));
  const WIN = process.platform === 'win32';

  // 1) 훑기: 노트 · 그림 · 빈 폴더 · 숨은 폴더 · 옛 인코딩
  put('가.md', '# 가\r\n본문\r\n'); put('폴더/나.markdown', '나'); put('폴더/그림.PNG', 'png'); put('메모.txt', '무시');
  put('옛.md', Buffer.from([0xbe, 0xc8, 0xb3, 0xe7])); put('.obsidian/app.md', '숨김'); put('node_modules/a.md', '무시');
  fs.mkdirSync(p('빈 폴더/안'), { recursive: true });
  let r = await disk.scan(root);
  const text = (x) => Object.fromEntries(x.notes.map((f) => [f.path, f.content]));
  eq(text(r), { '가.md': '# 가\n본문\n', '옛.md': '안녕', '폴더/나.markdown': '나' }, '노트와 글');
  eq([r.assets.map((a) => a[0]), r.folders.sort(), r.unread], [['폴더/그림.PNG'], ['빈 폴더', '빈 폴더/안', '폴더'], []], '그림 · 폴더');
  ok(r.notes.every((f) => f.sig && f.mtime > 0) && r.assets[0][1], '지문');
  // 2) 그대로인 노트는 글 없이
  const known = Object.fromEntries(r.notes.map((f) => [f.path, f.sig]));
  put('가.md', '# 가 고침');
  r = await disk.scan(root, known);
  eq(text(r), { '가.md': '# 가 고침', '옛.md': undefined, '폴더/나.markdown': undefined }, '바뀐 노트만 다시 읽음');
  // 3) 노트 하나 · 폴더 하나를 못 읽어도 나머지는 읽는다 (예전에는 보관함 전체가 안 열렸다)
  await withFs(fs.promises, 'readFile', (real) => (f, ...a) => (String(f).endsWith('옛.md') ? Promise.reject(err('EIO')) : real(f, ...a)), () =>
    withFs(fs.promises, 'readdir', (real) => (d, ...a) => (String(d).endsWith('폴더') && !String(d).includes('빈') ? Promise.reject(err('EACCES')) : real(d, ...a)), async () => {
      r = await disk.scan(root);
      eq([Object.keys(text(r)), r.unread.sort()], [['가.md'], [['옛.md', 'EIO'], ['폴더/', 'EACCES']]], '못 읽은 것만 따로 알린다');
    }));
  await fails(disk.scan(p('없는 보관함')), /ENOENT/, '보관함 폴더 자체가 없으면 오류 (빈 보관함으로 여기지 않는다)');

  // 4) 쓰기: 새로 · 고치기 · 바깥에서 바뀐 것 알아채기
  let w = await disk.write(p('새/노트.md'), '하나', null);
  ok(w.sig && read('새/노트.md') === '하나', '새 노트 (폴더도)');
  w = await disk.write(p('새/노트.md'), '둘', w.sig);
  ok(w.sig && read('새/노트.md') === '둘', '고치기');
  put('새/노트.md', '바깥에서 고침');
  let c = await disk.write(p('새/노트.md'), '셋', w.sig);
  ok(c.changed && c.changed.text === '바깥에서 고침' && read('새/노트.md') === '바깥에서 고침', '바깥에서 바뀌었으면 덮지 않고 알려 준다');
  w = await disk.write(p('새/노트.md'), '넷', c.changed.sig);
  ok(w.sig && read('새/노트.md') === '넷', '그 판을 알고 나면 쓴다');
  c = await disk.write(p('새/노트.md'), '다섯', null);
  ok(c.changed && read('새/노트.md') === '넷', '없는 줄 알았던 파일이 있으면 덮지 않는다');
  fs.rmSync(p('새/노트.md'));
  w = await disk.write(p('새/노트.md'), '여섯', w.sig);
  ok(w.sig && read('새/노트.md') === '여섯', '바깥에서 지운 노트를 고치면 다시 만든다');
  const found = (await disk.scan(root)).notes.find((f) => f.path === '새/노트.md');
  eq(found.sig, w.sig, '쓰고 받은 지문 = 훑어서 얻은 지문');

  // 5) 막힘: 백신 · OneDrive 가 잠깐 잡고 있으면 다시 해 보고, 계속이면 있던 파일에 바로 쓴다
  let tries = 0;
  await withFs(fs, 'renameSync', (real) => (a, b) => { if (++tries <= 3) throw err('EPERM'); return real(a, b); }, async () => {
    w = await disk.write(p('새/노트.md'), '일곱', w.sig);
    ok(tries === 4 && read('새/노트.md') === '일곱', '잠깐 막히면 다시');
  });
  await withFs(fs, 'renameSync', () => () => { throw err('EBUSY'); }, async () => {
    w = await disk.write(p('새/노트.md'), '여덟', w.sig);
    ok(read('새/노트.md') === '여덟', '계속 막히면 바로 쓰기');
    const s = disk.writeSync(p('새/노트.md'), '아홉', w.sig);
    ok(s.sig && read('새/노트.md') === '아홉', '닫을 때도'); w = s;
  });
  // 6) 자리가 없으면 원래 글은 그대로
  await withFs(fs.promises, 'open', () => () => Promise.reject(err('ENOSPC')), () => fails(disk.write(p('새/노트.md'), '열', w.sig), /ENOSPC/, '디스크가 차면 오류'));
  eq([read('새/노트.md'), junk()], ['아홉', []], '원래 글 그대로, 임시 파일도 남지 않음');

  // 7) 쓰는 도중 창을 닫으며 더 새 글을 쓰면, 늦게 끝난 옛 쓰기가 덮지 않는다
  for (let i = 0; i < 20; i++) {
    const slow = disk.write(p('새/노트.md'), '옛 글 ' + i, undefined);
    if (i % 3) await new Promise((res) => setTimeout(res, i % 3));
    disk.writeSync(p('새/노트.md'), '새 글 ' + i, undefined);
    await slow;
    assert.strictEqual(read('새/노트.md'), '새 글 ' + i);
  }
  n++;
  eq(junk(), [], '임시 파일이 남지 않음');

  // 8) 이름 바꾸기: 대소문자만 · 이미 있는 이름 · 폴더째 · 잠깐 막힘
  put('abc.md', '소문자'); put('def.md', '다른 노트');
  await disk.rename(p('abc.md'), p('ABC.md'), '이미 있음');
  ok(fs.readdirSync(root).includes('ABC.md') && !fs.readdirSync(root).includes('abc.md') && read('ABC.md') === '소문자', '대소문자만');
  await fails(disk.rename(p('ABC.md'), p('def.md'), '이미 있음'), /이미 있음/, '있는 이름');
  eq(read('def.md'), '다른 노트', '있던 노트는 그대로');
  if (WIN) await fails(disk.rename(p('ABC.md'), p('DEF.md'), '이미 있음'), /이미 있음/, 'Windows: 대소문자만 다른 이름도 있는 이름');
  await disk.rename(p('폴더'), p('위/폴더'), '이미 있음');
  ok(read('위/폴더/나.markdown') === '나' && !fs.existsSync(p('폴더')), '폴더째');
  await disk.rename(p('위'), p('위2'), '이미 있음'); await disk.rename(p('위2'), p('위'), '이미 있음');
  tries = 0;
  await withFs(fs.promises, 'rename', (real) => (a, b) => (++tries <= 2 ? Promise.reject(err('EBUSY')) : real(a, b)), () => disk.rename(p('ABC.md'), p('새/ABC.md'), '이미 있음'));
  ok(tries === 3 && read('새/ABC.md') === '소문자', '잠깐 막히면 다시');

  // 9) 대소문자를 바꾸다 꺼져 남은 이름 · 오래된 임시 파일
  put('꺼짐.md.fluorite-rename', '살아 있음'); put('지금 쓰는 중.md.1.fluorite-tmp', 'x'); put('어제.md.1.fluorite-tmp', 'x');
  fs.utimesSync(p('어제.md.1.fluorite-tmp'), new Date(Date.now() - 86400000), new Date(Date.now() - 86400000));
  r = await disk.scan(root);
  eq([text(r)['꺼짐.md'], junk()], ['살아 있음', ['지금 쓰는 중.md.1.fluorite-tmp']], '이름을 되돌리고, 오래된 임시 파일만 치움');

  // 10) 휴지통: 쓸 수 없는 곳이면 지우고, 없는 파일은 지운 것과 같다
  const bin = [];
  await disk.toTrash(p('def.md'), async (f) => { bin.push(path.basename(f)); fs.rmSync(f); });
  eq([bin, fs.existsSync(p('def.md'))], [['def.md'], false], '휴지통으로');
  await disk.toTrash(p('새/ABC.md'), async () => { throw new Error('휴지통 없음'); });
  ok(!fs.existsSync(p('새/ABC.md')), '휴지통이 없으면 지움');
  await disk.toTrash(p('없음.md'), async () => { throw new Error('부르면 안 됨'); });
  await disk.toTrash(p('위'), async () => { throw new Error('휴지통 없음'); }, { dir: true });
  ok(!fs.existsSync(p('위')), '폴더째');
  // 지우는 도중 늦게 끝난 쓰기가 되살리지 않는다
  for (let i = 0; i < 10; i++) {
    const slow = disk.write(p('되살아남.md'), '글', undefined);
    await disk.toTrash(p('되살아남.md'), async (f) => { fs.rmSync(f); });
    await slow;
    assert.ok(!fs.existsSync(p('되살아남.md')), '지운 노트가 되살아남');
  }
  n++;

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`[보관함 디스크]    ${n}개 테스트 통과`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
