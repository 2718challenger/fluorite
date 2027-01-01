/* Fluorite 데스크톱 앱 – 보관함 폴더 읽고 쓰기 (메인 프로세스)
 *   Electron 없이 node 만으로 시험할 수 있게 따로 둔다 (test/disk.test.js – CI 의 Windows 에서도 돈다)
 *
 *   sig(지문): 파일의 고친 시각과 크기. 앱이 마지막으로 본 판과 디스크의 판이 같은지 글을 읽지 않고 안다
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { decode } = require('../js/text.js');
const fsp = fs.promises;

const NOTE_RE = /\.(md|markdown)$/i;
const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
const TMP = '.fluorite-tmp', RENAME_TMP = '.fluorite-rename';
const sigOf = (st) => st.mtimeMs + ':' + st.size;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
// 백신 · OneDrive · 색인이 파일을 잠깐 잡고 있을 때 Windows 가 내는 오류 – 조금 뒤에는 된다
const blocked = (e) => e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'EBUSY';
const WAITS = [40, 80, 160, 320, 640];
async function again(fn) {
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) { if (!blocked(e) || k >= WAITS.length) throw e; await sleep(WAITS[k]); }
  }
}

/* ---------------- 읽기 ---------------- */
// 보관함 폴더를 훑는다 → { notes: [{ path, mtime, sig, content }], assets: [[경로, sig]], folders, unread: [[경로 또는 '폴더/', 까닭]] }
//   known { 경로: sig } 에 있는 노트가 그대로면 content 없이 돌려준다 (창으로 돌아올 때마다 노트 수천 개를 다시 읽지 않게)
//   노트 하나 · 폴더 하나를 읽지 못해도 나머지는 읽고, 못 읽은 것은 unread 에 적는다. 보관함 폴더 자체를 못 읽으면 오류
async function scan(root, known = {}) {
  const jobs = [], folders = [], unread = [];
  async function walk(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
    catch (e) { if (!prefix) throw e; if (!gone(e)) unread.push([prefix, e.code || e.message]); return; }
    for (const ent of entries) {
      let name = ent.name;
      if (name.endsWith(TMP)) { await sweep(path.join(dir, name)); continue; }
      if (name.endsWith(RENAME_TMP)) { name = await restoreName(dir, name); if (!name) continue; }
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = path.join(dir, name), rel = prefix + name;
      if (ent.isDirectory()) { folders.push(rel); await walk(full, rel + '/'); }
      else if (ent.isFile() && (NOTE_RE.test(name) || ASSET_RE.test(name))) jobs.push({ full, rel, note: NOTE_RE.test(name) });
    }
  }
  await walk(root, '');
  let at = 0;
  const worker = async () => {
    while (at < jobs.length) {
      const j = jobs[at++];
      try {
        const st = await fsp.stat(j.full);
        j.sig = sigOf(st); j.mtime = st.mtimeMs;
        if (j.note && known[j.rel] !== j.sig) j.content = decode(await fsp.readFile(j.full));
      } catch (e) {
        j.failed = true;
        if (!gone(e)) unread.push([j.rel, e.code || e.message]);      // 훑는 동안 지워진 파일은 없는 것
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(16, jobs.length) }, worker));
  const ok = jobs.filter((j) => !j.failed);
  return {
    notes: ok.filter((j) => j.note).map((j) => ({ path: j.rel, mtime: j.mtime, sig: j.sig, content: j.content })),
    assets: ok.filter((j) => !j.note).map((j) => [j.rel, j.sig]),
    folders, unread
  };
}
// 쓰다가 꺼져 남은 임시 파일 – 한 시간이 지난 것만 치운다 (다른 PC 가 같은 폴더에 쓰는 중일 수 있다)
async function sweep(full) {
  try { if (Date.now() - (await fsp.stat(full)).mtimeMs > 3600000) await fsp.rm(full, { force: true }); } catch (e) { /* 그대로 */ }
}
// 대소문자만 바꾸다 꺼져 “이름.fluorite-rename” 으로 남은 노트 · 폴더를 원래 이름으로 (그대로 두면 앱에서 보이지 않는다)
async function restoreName(dir, name) {
  const back = name.slice(0, -RENAME_TMP.length);
  if (!back || fs.existsSync(path.join(dir, back))) return null;
  try { await fsp.rename(path.join(dir, name), path.join(dir, back)); return back; } catch (e) { return null; }
}

/* ---------------- 쓰기 ----------------
 * 임시 파일에 쓴 뒤 바꿔치기한다 – 쓰는 도중 꺼지거나 디스크가 차도 원래 파일이 깨지지 않는다 */
const last = new Map();       // 파일 → 마지막으로 시작한 쓰기의 번호
let seq = 0;
// 앱이 마지막으로 본 판(was: sig, 없어야 하면 null)과 디스크가 다르면 디스크의 판을, 같으면 null 을
function differs(st, was) { return was !== undefined && !!st && (was === null || sigOf(st) !== was); }
const other = (st, bytes) => ({ changed: { text: decode(bytes), sig: sigOf(st), mtime: st.mtimeMs } });
async function statOrNull(full) { try { return await fsp.stat(full); } catch (e) { if (gone(e)) return null; throw e; } }

// → { sig, mtime } 또는 바깥에서 바뀌었으면 쓰지 않고 { changed: { text, sig, mtime } }
async function write(full, data, was) {
  const my = ++seq;
  last.set(full, my);
  const st0 = was === undefined ? null : await statOrNull(full);
  if (differs(st0, was)) return other(st0, await fsp.readFile(full));
  await fsp.mkdir(path.dirname(full), { recursive: true });
  const tmp = full + '.' + my + TMP;
  let ready = false;
  try {
    const fh = await fsp.open(tmp, 'w');
    try { await fh.writeFile(data); await fh.datasync().catch(() => { /* 지원하지 않는 디스크 */ }); } finally { await fh.close(); }
    ready = true;
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (!blocked(e)) throw e;                          // 남은 자리가 없음 등 – 원래 파일은 그대로 둔다
  }
  try {
    for (let k = 0; ; k++) {
      // 창을 닫으며 더 새 글을 바로 썼으면(writeSync) 이 옛 글로 덮지 않는다. 확인과 바꿔치기 사이에 끼어들 수 없게 동기로 바꾼다
      if (last.get(full) !== my) return { stale: true };
      try {
        if (ready) fs.renameSync(tmp, full);
        else fs.writeFileSync(full, data);             // 새 파일을 만들 수 없는 폴더 – 있던 파일에 바로
        break;
      } catch (e) {
        if (!blocked(e)) throw e;
        // 바꿔치기가 계속 막히면 있던 파일에 바로 쓴다 (임시 파일을 썼으니 자리는 있다)
        if (k >= WAITS.length) { fs.writeFileSync(full, data); break; }
        await sleep(WAITS[k]);
      }
    }
  } finally { if (ready) await fsp.rm(tmp, { force: true }).catch(() => {}); }
  const st = await fsp.stat(full);
  return { sig: sigOf(st), mtime: st.mtimeMs };
}
// 창을 닫을 때 – 기다릴 수 없으므로 그 자리에서
function writeSync(full, data, was) {
  const my = ++seq;
  last.set(full, my);
  let st0 = null;
  if (was !== undefined) { try { st0 = fs.statSync(full); } catch (e) { if (!gone(e)) throw e; } }
  if (differs(st0, was)) return other(st0, fs.readFileSync(full));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = full + '.' + my + TMP;
  try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, full); }
  catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (e2) { /* 그대로 */ }
    if (!blocked(e)) throw e;
    fs.writeFileSync(full, data);
  }
  const st = fs.statSync(full);
  return { sig: sigOf(st), mtime: st.mtimeMs };
}

/* ---------------- 이름 바꾸기 · 지우기 ---------------- */
function sameFile(a, b) {
  try { const x = fs.statSync(a), y = fs.statSync(b); return x.ino === y.ino && x.dev === y.dev; } catch (e) { return false; }
}
// 파일 · 폴더 이름 바꾸기. 대소문자만 바꾸기(abc → ABC)도 – Windows 는 둘을 같은 이름으로 본다
async function rename(a, b, existsMsg) {
  if (a === b) return;
  const onlyCase = a.toLowerCase() === b.toLowerCase();
  if (fs.existsSync(b) && !(onlyCase && sameFile(a, b))) throw new Error(existsMsg);
  await fsp.mkdir(path.dirname(b), { recursive: true });
  last.set(a, ++seq);
  await again(() => fsp.rename(a, b));
  if (onlyCase && !(await fsp.readdir(path.dirname(b))).includes(path.basename(b))) {
    const tmp = a + RENAME_TMP;                        // 이름을 그대로 두는 디스크 – 다른 이름을 거친다
    await fsp.rename(a, tmp);
    try { await fsp.rename(tmp, b); } catch (e) { await fsp.rename(tmp, a); throw e; }
  }
}
// 휴지통으로. 휴지통을 쓸 수 없는 곳(네트워크 드라이브 등)이면 지운다
async function toTrash(full, trashItem, { dir = false } = {}) {
  last.set(full, ++seq);
  if (!fs.existsSync(full)) return;
  try { await trashItem(full); }
  catch (e) { await again(() => fsp.rm(full, { recursive: dir, force: true })); }
}

module.exports = { NOTE_RE, ASSET_RE, scan, write, writeSync, rename, toTrash, sigOf };
