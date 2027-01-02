/* ==========================================================================
 * Fluorite – 기기 간 동기화 (GitHub 비공개 저장소)
 *
 *   FluoriteSync.run(opts) → { up, down, moved, removedLocal, removedRemote, merged, conflicts, skipped, failed, held, again, state }
 *     실패하면 err.state 에 그때까지 맞춘 상태가 있다 – 저장해 두면 다음에 이어서 한다
 *
 *   opts.request(method, path, body) → Promise<json>     GitHub REST API (path 는 /repos/…). 실패하면 err.status, 기다리라고 하면 err.retryAfter(초)
 *   opts.repo 'owner/name', opts.branch('' = 기본 가지), opts.dir(저장소 안 폴더, '' = 맨 위)
 *   opts.local = {
 *     notes(지난번 { 경로: sha }) → Map<경로, 글>   지금 이 기기의 노트 (이때의 글을 기준으로 맞춘다)
 *     assets() → [경로] 또는 null                    첨부 파일. null: 이 기기는 첨부를 다루지 못한다
 *     assetSig(경로)                                 첨부의 지문 – 지난번과 같으면 다시 읽지 않는다 (모르면 undefined)
 *     assetSize(경로) · readAsset(경로) → Uint8Array
 *     folders() → [경로] · unread(경로) → 읽지 못한 것인지 (그대로 둔다) · saved(경로) → 디스크에 저장된 글인지
 *     writeNote(경로, 글) · moveNote(옛 경로, 새 경로) · removeNote(경로) · writeAsset(경로, bytes) · removeAsset(경로)
 *        → false: notes() · assets() 뒤에 이 기기에서 또 고쳤거나 저장하지 못했다. 덮지 않고 두면 다음 동기화가 합친다
 *          writeAsset 은 쓴 뒤의 지문(assetSig)을 돌려준다
 *   }
 *   opts.live       Map – 저장소와 맞췄지만 아직 디스크에 쓰지 못한 노트(saved 가 false). 앱이 켜져 있는 동안만 들고 있는다
 *   opts.state      지난번 상태 { v, branch, head, tree, full, files: { 경로: 저장소 blob sha }, mine: { 경로: 이 기기 쪽 sha – 다를 때만 }, sigs, held }
 *   opts.merge(옛 글, 이 기기 글, 저장소 글) → 합친 글 또는 null (합칠 수 없음)
 *   opts.assets     첨부 파일도 맞출지 (기본 true)
 *   opts.confirmPublic() → Promise           처음 맞추는 저장소가 공개되어 있을 때 묻는다. 그만두려면 오류를 낸다
 *   opts.confirmDeletes(n, 전체, 이 기기에서인지) → Promise<bool>     한꺼번에 많이 지울 때. 아니라고 하면 지우지 않고 되돌려 놓는다
 *   opts.confirmBig({ up, down }) → Promise<bool>                   첨부가 opts.bigBytes 보다 많을 때. 아니라고 하면 노트만 맞춘다
 *   opts.onState(state)  중간중간 상태를 저장하도록 · opts.onProgress(글)
 *
 *   마지막으로 맞춘 판(base)과 이 기기 · 저장소를 견줘
 *     한쪽만 바뀌면 그쪽을 따르고, 둘 다 바뀌면 줄마다 합친다. 같은 줄을 서로 다르게 고쳤으면 이 기기 판을 그대로 두고 저장소 판을 “(충돌 …)” 사본으로 남긴다.
 *     한쪽에서 지웠는데 다른 쪽에서 고쳤으면 고친 판을 살린다. 한쪽에서 이름을 바꾼 노트는 다른 쪽에서도 이름이 바뀐다.
 *   노트는 커밋 하나로, 첨부는 서른 개씩 나눠 올린다 (Git Data API).
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./text.js'));
  else root.FluoriteSync = factory(root.FluoriteText);
})(typeof self !== 'undefined' ? self : this, function (Text) {
  'use strict';

  const NOTE_RE = /\.(md|markdown)$/i;
  const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
  const MAX_ASSET = 30 * 1024 * 1024;                       // 이보다 큰 첨부는 GitHub API 가 받지 않는다 – 그대로 둔다
  const DAY = 86400000;
  const EMPTY = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';  // 빈 글의 sha
  const MARK = '\n\nFluorite-Sync: 2';                       // 커밋 메시지 끝 – 이 판부터의 앱이 올린 것
  const OLD_DELETE = /^(?:(.+): )?노트 \d+개 올림, \d+개 지움$/;   // 1.34 까지의 앱이 파일을 지운 커밋
  const enc = new TextEncoder();
  const isNote = (p) => NOTE_RE.test(p);
  const low = (p) => p.toLowerCase();
  const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), (b) => ('0' + b.toString(16)).slice(-2)).join(''); }
  // git 의 blob sha: sha1("blob <길이>\0" + 내용)
  async function blobSha(bytes) {
    const head = enc.encode('blob ' + bytes.length + '\u0000'), all = new Uint8Array(head.length + bytes.length);
    all.set(head, 0); all.set(bytes, head.length);
    return hex(await crypto.subtle.digest('SHA-1', all));
  }
  const shas = new Map();          // 경로 → { t: 글, s: sha } – 바뀌지 않은 노트를 동기화할 때마다 다시 셈하지 않게
  async function noteSha(path, text) {
    const c = shas.get(path);
    if (c && c.t === text) return c.s;
    const s = await blobSha(enc.encode(text));
    shas.set(path, { t: text, s });
    return s;
  }
  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) {
    const bin = atob(String(s).replace(/\s+/g, '')), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // 글을 글자 그대로(JSON) 보낼 수 있는지 – NUL 이나 짝이 없는 글자가 있으면 바이트로 올린다
  const plainText = (t) => !/\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?:[^\ud800-\udbff]|^)[\udc00-\udfff]/.test(t);

  function stamp(d) {
    const z = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + z(d.getMinutes());
  }
  // 사본의 사본도 “노트 (충돌 …)” 하나로 – “노트 (충돌 …) (충돌 …)” 처럼 길어지지 않게
  const conflictStem = (path) => path.replace(/\.\w+$/, '').replace(/ \(충돌 [^()]*\)$/, '');
  function conflictName(path, taken) {
    const stem = conflictStem(path), ext = path.slice(path.lastIndexOf('.')), at = stamp(new Date());
    let name = stem + ' (충돌 ' + at + ')' + ext;
    for (let n = 2; taken(name); n++) name = stem + ' (충돌 ' + at + ' ' + n + ')' + ext;
    return name;
  }
  // n 개씩 나란히. 하나가 실패하면 새로 시작하지 않고, 하던 것이 모두 끝난 뒤에 그 오류를 낸다
  async function pool(list, n, fn) {
    let i = 0, err = null;
    await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
      while (i < list.length && !err) { const k = i++; try { await fn(list[k], k); } catch (e) { err = err || e; } }
    }));
    if (err) throw err;
  }
  // 폴더 이름의 대소문자만 다르면 같은 폴더로 본다 – Windows · Android 는 둘을 구별하지 않아, 기기마다 다르게 적힌 폴더를 맞추려 들면 서로 끝없이 옮긴다
  //   → 경로의 폴더 부분을 paths 에 있는 철자로 바꿔 주는 함수
  function spelling(paths) {
    const exact = new Set(), first = new Map();
    for (const p of paths) {
      for (let i = p.indexOf('/'); i >= 0; i = p.indexOf('/', i + 1)) {
        const d = p.slice(0, i);
        if (exact.has(d)) continue;
        exact.add(d);
        if (!first.has(low(d))) first.set(low(d), d);
      }
    }
    const dir = (d) => {
      if (exact.has(d)) return d;
      if (first.has(low(d))) return first.get(low(d));
      const i = d.lastIndexOf('/');
      return i < 0 ? d : dir(d.slice(0, i)) + d.slice(i);
    };
    return (p) => { const i = p.lastIndexOf('/'); return i < 0 ? p : dir(p.slice(0, i)) + p.slice(i); };
  }
  // 이름을 바꾼 노트 찾기: lost(사라진 경로)와 came(새로 나타난 경로)를 짝짓는다 → Map(옛 경로 → 새 경로)
  function pairMoves(lost, came, shaLost, shaCame) {
    const got = new Map(), used = new Set();
    const pass = (keyLost, keyCame) => {
      const a = new Map(), b = new Map();
      const put = (m, key, k) => { if (key) m.set(key, m.has(key) ? null : k); };       // 둘 이상이면 어느 것인지 모르므로 짝짓지 않는다
      lost.forEach((k) => { if (!got.has(k)) put(a, keyLost(k), k); });
      came.forEach((k) => { if (!used.has(k)) put(b, keyCame(k), k); });
      for (const [key, k] of a) { const m = k && b.get(key); if (m) { got.set(k, m); used.add(m); } }
    };
    pass(low, low);                                                                       // 대소문자만 바꿈 (글도 고쳤을 수 있다)
    pass((k) => shaLost(k) + baseOf(k), (k) => shaCame(k) + baseOf(k));                     // 다른 폴더로 옮김
    pass((k) => (shaLost(k) === EMPTY ? '' : shaLost(k)), shaCame);                         // 이름을 바꿈
    return got;
  }

  /* GitHub 의 사용량 제한: 1분에 900점(읽기 1점 · 쓰기 5점), 쓰기는 1분에 80번. 넘기면 한동안 막히므로 미리 쉬어 간다 */
  const recent = [];               // [시각, 점수]
  async function pace(cost, now, sleep) {
    for (;;) {
      const t = now();
      while (recent.length && t - recent[0][0] > 60000) recent.shift();
      let sum = cost, writes = cost > 1 ? 1 : 0;
      for (const r of recent) { sum += r[1]; if (r[1] > 1) writes++; }
      if (sum <= 850 && writes <= 75) break;
      await sleep(Math.max(100, recent[0][0] + 60100 - t));
    }
    recent.push([now(), cost]);
  }

  const fresh = (st) => {
    const s = st && st.files ? st : {};
    // 1.34 까지의 PC · Android 앱은 받지도 않은 첨부를 맞췄다고 적었다 – 그대로 믿으면 “이 기기에서 지운 첨부” 로 보고 저장소에서 지운다
    const files = s.v === 2 ? s.files : Object.fromEntries(Object.entries(s.files || {}).filter(([k]) => isNote(k)));
    return { v: 2, branch: s.branch || '', head: s.head || null, tree: s.tree || null, full: s.full || '', at: s.at || 0,
      files: Object.assign({}, files), mine: Object.assign({}, s.mine), sigs: Object.assign({}, s.sigs), held: Object.assign({}, s.held) };
  };
  const wipe = (st, live) => { live.clear(); return Object.assign(st, { head: null, tree: null, full: '', files: {}, mine: {}, sigs: {}, held: {} }); };
  // 잠시 뒤 다시 하라는 답이면 몇 초 뒤인지 (아니면 undefined). header(이름) → 답의 머리글
  function retryAfter(status, header, data) {
    if (status !== 403 && status !== 429) return undefined;
    const after = parseInt(header('retry-after'), 10);
    if (after >= 0) return after;
    if (header('x-ratelimit-remaining') === '0') return Math.min(3600, Math.max(1, +header('x-ratelimit-reset') - Date.now() / 1000)) || 60;
    return status === 429 || /rate limit|abuse/i.test((data && data.message) || '') ? 60 : undefined;
  }

  // 요청 하나를 얼마나 기다릴지(ms). 답이 없는 연결에 끝없이 매달리지 않되, 느린 인터넷에서 큰 첨부를 주고받을 시간은 준다
  const patience = (path, body) => (/\/git\/blobs\//.test(path) ? 900000 : 180000) + (body ? body.length / 40 : 0);

  async function run(given) {
    // 다른 기기가 먼저 올려 처음부터 다시 견주게 되어도 같은 것을 또 묻지 않는다
    const told = new Map(), ask = (name) => given[name] && (async (...a) => { const k = name + JSON.stringify(a); if (!told.has(k)) told.set(k, await given[name](...a)); return told.get(k); });
    const opts = Object.assign({}, given, { confirmPublic: ask('confirmPublic'), confirmDeletes: ask('confirmDeletes'), confirmBig: ask('confirmBig') });
    const now = opts.now || Date.now, sleep = opts.sleep || ((ms) => new Promise((res) => setTimeout(res, ms)));
    const say = opts.onProgress || (() => {});
    const st = fresh(opts.state);
    // again: 맞추는 사이에 이 기기에서 또 고친 노트가 있어 한 번 더 맞춰야 한다
    const out = { up: 0, down: 0, moved: 0, removedLocal: 0, removedRemote: 0, merged: [], conflicts: [], skipped: [], failed: [], held: [], assetsOff: false, again: false, state: st };
    const api = async (method, path, body) => {
      for (let k = 0; ; k++) {
        if (opts.pace !== false) await pace(method === 'GET' ? 1 : 5, now, sleep);
        try { return await opts.request(method, '/repos/' + opts.repo + path, body); }
        catch (e) {
          // 잠깐의 오류와 사용량 제한은 기다렸다가 다시. 오래 기다려야 하면 그치고 다음 동기화가 이어서 한다
          const wait = e.retryAfter >= 0 ? e.retryAfter * 1000 + 500 : e.status === 0 || e.status >= 500 ? [1000, 3000, 8000][k] : undefined;
          if (k > 2 || wait === undefined || wait > 90000) throw e;
          if (wait > 5000) say('GitHub 가 쉬어 가라고 해서 ' + Math.round(wait / 1000) + '초 기다리는 중');
          await sleep(wait);
        }
      }
    };
    for (let k = 0; ; k++) {
      try {
        await once(opts, st, out, api, say, now);
        out.merged = [...new Set(out.merged)]; out.conflicts = [...new Set(out.conflicts)];
        return out;
      }
      catch (e) {
        // 그사이 다른 기기가 먼저 올렸다 – 받은 것은 상태에 적혀 있으니 처음부터 다시 견준다
        if (e.moved && k < 5) { await sleep(200 + Math.random() * 1300); continue; }
        e.state = st;
        throw e;
      }
    }
  }

  const branches = new Map();      // 저장소 → { name, at } 기본 가지 (한 시간마다 다시 묻는다)
  async function headOf(opts, st, api, now) {
    let branch = String(opts.branch || '').trim(), head = null;
    const c = branches.get(opts.repo);
    if (!branch && c && now() - c.at < 3600000) branch = c.name;
    if (!branch || !st.head) {
      const info = await api('GET', '');
      if (!st.head && info.private === false && opts.confirmPublic) await opts.confirmPublic();      // 처음 맞추는데 누구나 볼 수 있는 저장소다
      if (!branch) { branch = info.default_branch || 'main'; branches.set(opts.repo, { name: branch, at: now() }); }
    }
    const ref = branch.split('/').map(encodeURIComponent).join('/');
    try { head = (await api('GET', '/git/ref/heads/' + ref)).object.sha; }
    catch (e) {
      if (e.status !== 404 && e.status !== 409) throw e;
      branches.delete(opts.repo);
      if (e.status === 404) {       // 저장소가 빈 것인지, 가지만 없는 것인지 (저장소가 없거나 권한이 없으면 여기서도 404)
        let empty = false;
        try { await api('GET', '/commits?per_page=1'); } catch (e2) { if (e2.status !== 409) throw e2; empty = true; }
        if (!empty) throw Object.assign(new Error('저장소에 “' + branch + '” 가지(branch)가 없습니다. 설정 → 동기화에서 가지 칸을 비우면 기본 가지를 씁니다'), { status: 404 });
      }
    }
    return { branch, ref, head };
  }
  // 저장소의 파일 목록. 너무 많아 잘려 오면 폴더마다 따로 읽는다 – 잘린 것을 그대로 믿으면 나머지가 지워진 것으로 보인다
  async function listTree(api, sha, base, pre) {
    const t = await api('GET', '/git/trees/' + sha + '?recursive=1'), add = (e) => Object.assign({}, e, { path: base + e.path });
    if (!t.truncated) return (t.tree || []).map(add);
    const out = [];
    for (const e of (await api('GET', '/git/trees/' + sha)).tree.map(add)) {
      if (e.type !== 'tree') out.push(e);
      else if ((e.path + '/').startsWith(pre) || pre.startsWith(e.path + '/')) out.push(...await listTree(api, e.sha, e.path + '/', pre));
    }
    return out;
  }
  // 1.34 까지의 PC · Android 앱은 첨부 파일을 볼 줄 몰라, 받아 둔 첨부를 다음 동기화 때 저장소에서 지웠다.
  // 그런 커밋이 지운 파일 → { by: 기기, commit } – 이 기기의 파일까지 지우면 안 된다
  async function oldDeletes(api, head, until) {
    const found = new Map();
    for (let page = 1; page <= 3; page++) {
      const list = await api('GET', '/commits?sha=' + head + '&per_page=100&page=' + page);
      for (const c of list) {
        if (c.sha === until) return found;
        const m = OLD_DELETE.exec(c.commit.message);
        if (!m) continue;
        for (const f of (await api('GET', '/commits/' + c.sha)).files || []) {
          const p = f.status === 'removed' ? f.filename : f.status === 'renamed' ? f.previous_filename : null;
          if (p && !found.has(p)) found.set(p, { by: m[1] || '', commit: c.sha });
        }
      }
      if (list.length < 100) break;
    }
    return found;
  }

  async function once(opts, st, out, api, say, now) {
    const local = opts.local, live = opts.live || new Map(), dir = String(opts.dir || '').replace(/^\/+|\/+$/g, ''), pre = dir ? dir + '/' : '';
    const withAssets = opts.assets !== false && !!local.assets();
    const wanted = (k) => isNote(k) || withAssets;
    const sizeOf = (p) => (local.assetSize && local.assetSize(p)) || 0, sigOf = (p) => (local.assetSig ? local.assetSig(p) : undefined);
    out.skipped = []; out.failed = []; out.held = []; out.again = false;
    const wasFull = st.full;
    st.full = '';                                                    // 끝까지 마쳤을 때만 다시 적는다

    /* ---- 1) 저장소 쪽 ---- */
    say('저장소 확인 중');
    const at = await headOf(opts, st, api, now), ref = at.ref;
    let head = at.head, tree;
    if (st.branch && st.branch !== at.branch) wipe(st, live);              // 다른 가지를 골랐다 – 지난번에 맞춘 것이 없다
    st.branch = at.branch;
    if (!head) {
      // 빈 저장소 – 첫 커밋을 만든다 (Git Data API 는 빈 저장소에서 쓸 수 없다)
      wipe(st, live);
      head = (await api('PUT', '/contents/' + (pre + '.fluorite-sync').split('/').map(encodeURIComponent).join('/'), {
        message: 'Fluorite 동기화 시작' + MARK, content: b64(enc.encode('Fluorite 가 이 저장소에 노트를 맞춥니다.\n')), branch: at.branch
      })).commit.sha;
    }
    const remote = new Map(), sizes = new Map();                     // 경로 → sha · 크기
    if (head === st.head && st.tree && (wasFull === 'all' || (wasFull === 'notes' && !withAssets))) {
      // 지난번 그대로 – 목록을 다시 받지 않는다 (노트가 많으면 몇 분마다 수백 KB 였다)
      tree = st.tree;
      for (const [k, s] of Object.entries(st.files)) if (wanted(k)) remote.set(k, s);
    } else {
      tree = (await api('GET', '/git/commits/' + head)).tree.sha;
      for (const e of await listTree(api, tree, '', pre)) {
        if (e.type !== 'blob' || e.mode === '120000' || !e.path.startsWith(pre)) continue;
        const k = e.path.slice(pre.length);
        if (/(^|\/)(\.|node_modules\/)/.test(k)) continue;            // 숨김 파일 (.fluorite-sync, .obsidian …)
        if (isNote(k) || (withAssets && ASSET_RE.test(k))) { remote.set(k, e.sha); sizes.set(k, e.size); }
      }
      // 저장소를 지우고 같은 이름으로 새로 만들었으면 “지워진 노트” 가 아니라 처음 맞추는 것이다
      if (st.head && st.head !== head && Object.keys(st.files).some((k) => wanted(k) && !remote.has(k))) {
        try { await api('GET', '/git/commits/' + st.head); } catch (e) { if (e.status !== 404 && e.status !== 422) throw e; wipe(st, live); }
      }
    }
    const known = new Set(remote.values());                          // 저장소에 이미 있는 내용 – 다시 올리지 않고 가리키기만 한다

    /* ---- 2) 이 기기 쪽 ---- */
    const notes = local.notes(st.files), assets = withAssets ? (local.assets() || []).filter((p) => ASSET_RE.test(p)) : [];
    const mine = [...notes.keys(), ...assets];
    // 열쇠(key): 저장소 쪽 철자의 경로. 폴더 이름의 대소문자가 다르게 적힌 기기가 아니면 이 기기의 경로와 같다
    const toKey = spelling([...remote.keys(), ...Object.keys(st.files)]);
    const toHere = spelling(mine.concat(((local.folders && local.folders()) || []).map((f) => f + '/')));
    const here = new Map();                                          // 열쇠 → 이 기기의 경로
    for (const p of mine) if (remote.has(p) || st.files[p]) here.set(p, p);
    for (const p of mine) if (!here.has(p)) { const k = toKey(p); here.set(here.has(k) ? p : k, p); }
    const pathOf = (k) => here.get(k) || toHere(k);
    const L = new Map(), text = new Map(), sigs = new Map(), huge = new Map(), unsure = new Set();
    let n = 0;
    await pool([...here], 8, async ([k, p]) => {
      if (isNote(p)) { text.set(k, notes.get(p)); L.set(k, await noteSha(p, notes.get(p))); return; }
      const sig = sigOf(p), size = sizeOf(p);
      if (size > MAX_ASSET) { huge.set(k, size); return; }
      if (sig !== undefined) sigs.set(k, sig);
      if (st.files[k] && sig !== undefined && st.sigs[k] === sig) { L.set(k, st.mine[k] || st.files[k]); return; }      // 지난번 그대로 – 다시 읽지 않는다
      if (!(++n % 20)) say('첨부 파일 확인 중 ' + n);
      let bytes = null;
      try { bytes = await local.readAsset(p); } catch (e) { if (e.stop) throw e; out.failed.push([p, e.message]); }
      if (bytes) L.set(k, await blobSha(bytes)); else unsure.add(k);
    });
    const leave = (k) => unsure.has(k) || !!(local.unread && local.unread(pathOf(k)));

    // 지난번에 맞춘 판: 열쇠 → [저장소 sha, 이 기기 sha]. st 는 정말로 맞춘 뒤에만 고친다 – 도중에 멈춰도 맞는 상태로 남는다
    const B = new Map(Object.entries(st.files).map(([k, s]) => [k, [s, st.mine[k] || s]]).concat([...live]).filter(([k]) => wanted(k)));
    const renamed = new Map();                                       // 새 열쇠 → 옛 열쇠: 이 기기에서 이름을 바꿔, 저장소에서도 바꿔야 하는 노트
    const stuck = new Set();                                         // 이번에는 맞추지 못한 열쇠
    const record = (k, sha, l = L.get(k)) => {
      const key = renamed.get(k) || k;                               // 저장소의 이름을 바꿀 때까지는 옛 이름으로 적어 둔다
      // 아직 디스크에 쓰지 못한 글은 상태에 적지 않는다 – 그대로 앱이 꺼지면 다음에 “지운 노트 · 고친 노트” 로 보고 저장소의 새 글을 없앤다
      if (isNote(k) && local.saved && !local.saved(pathOf(k))) { live.set(key, [sha, l || sha]); return; }
      live.delete(key);
      st.files[key] = sha;
      if (l && l !== sha) st.mine[key] = l; else delete st.mine[key];
      if (sigs.has(k) && l === L.get(k)) st.sigs[key] = sigs.get(k); else delete st.sigs[key];
    };
    // 둘 다 바뀐 것을 이 기기에서 풀었다(합치거나 저장소 판을 사본으로 뒀다) – 이제 바뀐 것은 이 기기 쪽뿐이다.
    // 올리기 전에 멈추면 다음에 같은 것을 또 합치거나, 옛 판과 같은 다른 노트를 “이름을 바꾼 것” 으로 잘못 본다
    const settle = (k) => { record(k, remote.get(k), remote.get(k)); up.push(k); };
    const forget = (k) => { live.delete(k); delete st.files[k]; delete st.mine[k]; delete st.sigs[k]; };
    // 이 기기를 고치는 일. 파일 하나가 안 되면 적어 두고 넘어간다
    const tryHere = async (k, fn) => {
      try { const r = await fn(); if (r !== false) return r || true; out.again = true; } catch (e) { if (e.stop) throw e; out.failed.push([pathOf(k), e.message]); }
      stuck.add(k);
      return false;
    };

    /* ---- 3) 이름을 바꾼 노트 – 지난번에 맞춘 글이 사라지고 같은 글이 새 이름으로 나타났다 ---- */
    const old = [...B.keys()].filter((k) => isNote(k) && !leave(k));
    const hereTo = pairMoves(old.filter((k) => !L.has(k)), [...L.keys()].filter((k) => isNote(k) && !B.has(k) && !remote.has(k)), (k) => B.get(k)[1], (k) => L.get(k));
    const thereTo = pairMoves(old.filter((k) => !remote.has(k)), [...remote.keys()].filter((k) => isNote(k) && !B.has(k) && !L.has(k) && !leave(k)), (k) => B.get(k)[0], (k) => remote.get(k));
    const crowd = new Map();                                         // 소문자 경로 → 그 이름을 쓰는 열쇠의 수
    for (const k of new Set([...L.keys(), ...remote.keys()])) crowd.set(low(k), (crowd.get(low(k)) || 0) + 1);
    for (const [from, to] of thereTo) {
      const k = L.has(from) ? from : hereTo.get(from);               // 양쪽에서 다른 이름으로 바꿨으면 저장소의 이름으로
      if (!k) continue;                                              // 이 기기에서는 지웠다 – 새 노트로 받는다
      if (crowd.get(low(to)) > (low(k) === low(to) ? 2 : 1)) continue;   // 대소문자만 다른 노트가 이미 있다 – 새 노트로 받으면서 사본으로 둔다
      const a = here.get(k), b = toHere(to);
      if (a !== b && !(await tryHere(k, () => local.moveNote(a, b)))) { stuck.add(to); continue; }
      hereTo.delete(from);
      here.delete(k); here.set(to, b);
      L.set(to, L.get(k)); L.delete(k);
      text.set(to, text.get(k)); text.delete(k);
      const b0 = B.get(from), waiting = live.has(from);
      B.delete(from); B.set(to, b0);
      forget(from);
      if (waiting) live.set(to, b0); else { st.files[to] = b0[0]; if (b0[1] !== b0[0]) st.mine[to] = b0[1]; }
      if (a !== b) { out.moved++; say('노트 옮기는 중 ' + out.moved); }
    }
    for (const [from, to] of hereTo) {
      if (!remote.has(from) || stuck.has(to)) continue;              // 저장소에서는 지웠다 – 새 노트로 올린다
      renamed.set(to, from);
      B.set(to, B.get(from)); B.delete(from);
      remote.set(to, remote.get(from)); remote.delete(from);
    }

    /* ---- 4) 할 일 정하기 ---- */
    // 예전 판 앱이 지워서 붙들어 둔 첨부: 하루가 지났거나 그 기기가 새 판으로 올린 적이 있으면 다시 올려 본다
    for (const [k, h] of Object.entries(st.held)) if (now() - h.at > DAY) delete st.held[k];
    if (Object.keys(st.held).length && st.head !== head) {
      const list = await api('GET', '/commits?sha=' + head + '&per_page=50');
      for (const [k, h] of Object.entries(st.held)) {
        const upTo = list.findIndex((c) => c.sha === h.commit), after = upTo < 0 ? list : list.slice(0, upTo);
        if (after.some((c) => c.commit.message.includes(MARK.trim()) && c.commit.message.startsWith(h.by + ': '))) delete st.held[k];
      }
    }
    let up = [], down = [], delHere = [], delThere = [], both = [];
    for (const k of new Set([...L.keys(), ...remote.keys(), ...B.keys(), ...huge.keys()])) {
      if (leave(k) || stuck.has(k)) continue;
      const l = L.get(k), r = remote.get(k), b = B.get(k);
      if (huge.has(k) || sizes.get(k) > MAX_ASSET) { if (sizes.get(k) !== huge.get(k)) out.skipped.push(pathOf(k)); continue; }
      if (st.held[k]) { if (l && !r && !b) { out.held.push(pathOf(k)); continue; } delete st.held[k]; }
      if (!l && !r) { forget(k); continue; }
      if (l === r) { record(k, r); continue; }
      const sameHere = !!b && l === b[1], sameThere = !!b && r === b[0];
      if (sameHere && sameThere) { if (sigs.has(k)) st.sigs[k] = sigs.get(k); continue; }
      if (sameHere) (r ? down : delHere).push(k);
      else if (sameThere) (l ? up : delThere).push(k);
      else if (!l) down.push(k);                                     // 이 기기에서 지웠지만 저장소에서 고침 → 살린다
      else if (!r) up.push(k);                                       // 저장소에서 지웠지만 이 기기에서 고침 → 다시 올린다
      else both.push(k);
    }
    if (delHere.some((k) => !isNote(k))) {
      const by = await oldDeletes(api, head, st.head);
      if (by.size) delHere = delHere.filter((k) => { const h = by.get(pre + k); if (!h || isNote(k)) return true; st.held[k] = { by: h.by, commit: h.commit, at: now() }; forget(k); out.held.push(pathOf(k)); return false; });
    }
    // 한꺼번에 많이 지우게 되면 (빈 폴더를 열었거나 드라이브가 비어 보이는 경우 등) 묻는다. 아니라고 하면 지우는 대신 되돌려 놓는다
    const many = (count, total) => count > 0 && (count === total || (count > 5 && count > total / 2));
    if (opts.confirmDeletes && many(delThere.length, remote.size) && !(await opts.confirmDeletes(delThere.length, remote.size, false))) { down = down.concat(delThere); delThere = []; }
    if (opts.confirmDeletes && many(delHere.length, L.size) && !(await opts.confirmDeletes(delHere.length, L.size, true))) { up = up.concat(delHere); delHere = []; }
    // 첨부가 아주 많으면 묻는다 (휴대폰 데이터 · 저장소 크기)
    if (opts.confirmBig && withAssets) {
      const sum = (list, size) => { const a = list.filter((k) => !isNote(k)); return { count: a.length, bytes: a.reduce((s, k) => s + (size(k) || 0), 0) }; };
      const u = sum(up.filter((k) => !known.has(L.get(k))), (k) => sizeOf(pathOf(k))), d = sum(down.concat(both), (k) => sizes.get(k));
      if (u.bytes + d.bytes > (opts.bigBytes || 200 * 1024 * 1024) && !(await opts.confirmBig({ up: u, down: d }))) {
        out.assetsOff = true;
        [up, down, delHere, delThere, both] = [up, down, delHere, delThere, both].map((a) => a.filter(isNote));
      }
    }

    /* ---- 5) 이 기기 맞추기 ---- */
    const total = down.length + both.length;
    let done = 0;
    const step = () => { done++; if (total > 1) say('받는 중 ' + done + '/' + total); };
    const fetchBlob = async (sha) => unb64((await api('GET', '/git/blobs/' + sha)).content);
    // 파일 하나의 내용. 저장소에 그 내용만 없으면(깨진 저장소) 그 파일만 건너뛴다
    const pull = async (k) => {
      try { return await fetchBlob(remote.get(k)); } catch (e) { if (e.status !== 404 && e.status !== 422) throw e; out.failed.push([pathOf(k), e.message]); stuck.add(k); return null; }
    };
    const names = new Map();                                         // 소문자 경로 → 열쇠: 이 기기에 있는 이름
    for (const k of here.keys()) names.set(low(k), k);
    const used = new Set([...remote.keys(), ...renamed.values()].map(low));       // 저장소에 있는 이름 (곧 바꿀 옛 이름도 – 같은 커밋에서 지운다)
    const taken = (p) => names.has(low(p)) || used.has(low(p)) || !!(local.unread && local.unread(toHere(p)));
    const drop = [];                                                 // 저장소에서 뺄 열쇠 (대소문자만 다른 같은 이름)
    // 저장소 판을 “(충돌 날짜)” 사본으로 이 기기에 두고 저장소에도 올린다. 두었으면 true
    const keepCopy = async (k, data) => {
      const note = isNote(k), sha = note ? await blobSha(enc.encode(data)) : remote.get(k), stem = low(conflictStem(pathOf(k))) + ' (충돌 ';
      for (const [q, p] of here) if (low(p).startsWith(stem) && L.get(q) === sha) return true;        // 같은 사본이 이미 있다
      const q = conflictName(k, taken), p = toHere(q);
      names.set(low(q), q);
      const made = await tryHere(q, () => (note ? local.writeNote(p, data) : local.writeAsset(p, data)));
      if (!made) { names.delete(low(q)); stuck.add(k); return false; }
      here.set(q, p); L.set(q, sha);
      if (note) text.set(q, data); else if (made !== true) sigs.set(q, made);
      up.push(q);
      out.conflicts.push(pathOf(k));
      return true;
    };
    for (const k of both) {
      step();
      const data = await pull(k);
      if (!data) continue;
      if (!isNote(k)) { if (await keepCopy(k, data)) settle(k); continue; }
      const theirs = Text.decode(data), ours = text.get(k), b = B.get(k);
      if (theirs === ours) { record(k, remote.get(k)); continue; }   // 줄바꿈 · 글자 인코딩만 다르다
      let merged = null;
      if (b && opts.merge) {
        let base = null;
        try { base = Text.decode(await fetchBlob(b[0])); } catch (e) { if (e.status !== 404 && e.status !== 422) throw e; }
        if (base !== null) merged = opts.merge(base, ours, theirs);
      }
      if (merged === null) { if (await keepCopy(k, theirs)) settle(k); continue; }
      if (merged !== ours && !(await tryHere(k, () => local.writeNote(pathOf(k), merged)))) continue;      // 그사이 또 고쳤다 – 다음 동기화가 합친다
      text.set(k, merged); L.set(k, await noteSha(pathOf(k), merged));
      out.merged.push(pathOf(k));
      if (L.get(k) === remote.get(k)) record(k, remote.get(k)); else settle(k);
    }
    const sameAsset = new Map();                                     // 첨부의 내용 → 열쇠: 이름을 바꾸거나 옮긴 첨부는 이 기기에 있는 것을 베낀다
    for (const [k, s] of L) if (!isNote(k)) sameAsset.set(s, k);
    const bring = async (k) => {
      step();
      const sha = remote.get(k), twin = L.has(k) ? null : names.get(low(k));
      if (twin && twin !== k && L.has(twin)) {
        // 이 기기(Windows · Android)에는 함께 둘 수 없는, 대소문자만 다른 이름이 저장소에 따로 있다
        if (L.get(twin) !== sha) { const data = await pull(k); if (!data || !(await keepCopy(k, isNote(k) ? Text.decode(data) : data))) return; }
        drop.push(k);
        return;
      }
      names.set(low(k), k);
      let data = null;
      if (!isNote(k) && sameAsset.has(sha)) {
        try { data = await local.readAsset(pathOf(sameAsset.get(sha))); } catch (e) { if (e.stop) throw e; }
        if (data && (await blobSha(data)) !== sha) data = null;
      }
      if (!data) data = await pull(k);
      if (!data) return;
      const p = pathOf(k);
      if (isNote(k)) {
        const t = Text.decode(data);
        if (!(await tryHere(k, () => local.writeNote(p, t)))) return;
        text.set(k, t); L.set(k, await noteSha(p, t));
      } else {
        const sig = await tryHere(k, () => local.writeAsset(p, data));
        if (!sig) return;
        L.set(k, sha);
        if (sig !== true) sigs.set(k, sig); else sigs.delete(k);
      }
      here.set(k, p);
      record(k, sha);
      out.down++;
    };
    // 대소문자만 다른 이름이 저장소에 둘 다 있으면 둘째는 첫째를 받은 뒤에 (사본으로). 나머지는 여섯 개씩 나란히
    const first = new Set(), twins = [];
    await pool(down.filter((k) => { if (first.has(low(k))) { twins.push(k); return false; } first.add(low(k)); return true; }), 6, bring);
    for (const k of twins) await bring(k);
    for (const k of delHere) {
      if (!(await tryHere(k, () => (isNote(k) ? local.removeNote(pathOf(k)) : local.removeAsset(pathOf(k)))))) continue;
      L.delete(k); here.delete(k); forget(k);
      out.removedLocal++;
    }

    /* ---- 6) 저장소 맞추기 ---- */
    const entry = (k, x) => Object.assign({ path: pre + k, mode: '100644', type: 'blob' }, x);
    const putTree = async (base, entries) => {
      try { return (await api('POST', '/git/trees', { base_tree: base, tree: entries })).sha; }
      catch (e) {
        if (entries.length < 2 || !(e.status >= 500)) throw e;       // 한 번에 너무 많아 GitHub 가 시간 안에 끝내지 못했다 – 반으로 나눠서
        const h = entries.length >> 1;
        return putTree(await putTree(base, entries.slice(0, h)), entries.slice(h));
      }
    };
    const putBlob = async (bytes) => (await api('POST', '/git/blobs', { content: b64(bytes), encoding: 'base64' })).sha;
    const commit = async (next, parts) => {
      const c = await api('POST', '/git/commits', { message: (opts.device ? opts.device + ': ' : '') + parts.filter(Boolean).join(', ') + MARK, tree: next, parents: [head] });
      try { await api('PATCH', '/git/refs/heads/' + ref, { sha: c.sha, force: false }); }
      catch (e) { if (e.status === 422 || e.status === 409) e.moved = true; throw e; }
      head = c.sha; tree = next;
    };
    const saveState = () => { st.head = head; st.tree = tree; if (opts.onState) opts.onState(st); };
    // 첫 커밋: 노트 · 이름 바꾸기 · 지우기, 그리고 저장소에 이미 있는 내용의 첨부(옮긴 그림)
    const ups = up.filter((k) => isNote(k) || known.has(L.get(k))), upSet = new Set(ups), list = [];
    for (const k of ups) {
      const t = text.get(k), s = L.get(k);
      if (known.has(s)) list.push([entry(k, { sha: s }), 0]);
      else if (plainText(t)) list.push([entry(k, { content: t }), t.length * 3]);
      else list.push([entry(k, { sha: await putBlob(enc.encode(t)) }), 0]);
    }
    const moved = [...renamed].filter(([to]) => !stuck.has(to)), gone = delThere.concat(drop);
    for (const [to, from] of moved) { if (!upSet.has(to)) list.push([entry(to, { sha: remote.get(to) }), 0]); list.push([entry(from, { sha: null }), 0]); }
    for (const k of gone) list.push([entry(k, { sha: null }), 0]);
    if (list.length) {
      let next = tree, sent = 0;
      while (sent < list.length) {
        say('올리는 중' + (list.length > 1 ? ' ' + sent + '/' + list.length : ''));
        const part = [];
        for (let bytes = 0; sent < list.length && part.length < 100 && (!part.length || bytes + list[sent][1] < 1000000); sent++) { part.push(list[sent][0]); bytes += list[sent][1]; }
        next = await putTree(next, part);
      }
      const count = (a) => a.filter((k) => !renamed.has(k)).length, nn = count(ups.filter(isNote)), an = count(ups) - nn;
      await commit(next, [nn && '노트 ' + nn + '개 올림', an && '첨부 ' + an + '개 올림', moved.length && moved.length + '개 이름 바꿈', gone.length && gone.length + '개 지움']);
      for (const [to, from] of moved) { renamed.delete(to); forget(from); if (!upSet.has(to)) record(to, remote.get(to)); }       // 이제 저장소도 새 이름이다
      for (const k of ups) { remote.set(k, L.get(k)); record(k, L.get(k)); }
      for (const k of gone) { remote.delete(k); forget(k); }
      out.up += nn + an; out.moved += moved.length; out.removedRemote += delThere.length;
      saveState();
    }
    // 새 첨부: 서른 개 · 20MB 씩 나눠 올린다 – 도중에 멈춰도 올린 데까지는 남는다
    const rest = up.filter((k) => !upSet.has(k));
    for (let i = 0, sent = 0; i < rest.length;) {
      const part = [], ready = [];
      for (let bytes = 0; i < rest.length && part.length < 30 && (!part.length || bytes < 20 * 1024 * 1024); i++) { part.push(rest[i]); bytes += sizeOf(pathOf(rest[i])); }
      await pool(part, 3, async (k) => {
        say('첨부 올리는 중' + (rest.length > 1 ? ' ' + sent + '/' + rest.length : ''));
        const p = pathOf(k), sig = sigOf(p);
        let bytes = null;
        try { bytes = await local.readAsset(p); } catch (e) { if (e.stop) throw e; out.failed.push([p, e.message]); }
        sent++;
        if (!bytes) return;
        const sha = await putBlob(bytes);
        L.set(k, sha); if (sig !== undefined) sigs.set(k, sig);
        ready.push([k, sha]);
      });
      if (!ready.length) continue;
      await commit(await putTree(tree, ready.map(([k, sha]) => entry(k, { sha }))), ['첨부 ' + ready.length + '개 올림']);
      for (const [k, sha] of ready) { remote.set(k, sha); record(k, sha); }
      out.up += ready.length;
      saveState();
    }

    /* ---- 7) 상태 ---- */
    st.at = now();
    // full: 지난번 상태가 곧 저장소의 목록이다 – 다음에 저장소가 그대로면 목록을 다시 받지 않아도 된다
    st.full = Object.keys(st.files).filter(wanted).length === remote.size && [...remote].every(([k, s]) => st.files[k] === s) ? (withAssets ? 'all' : 'notes') : '';
    saveState();
  }

  return { run, blobSha, conflictName, conflictStem, retryAfter, patience };
});
