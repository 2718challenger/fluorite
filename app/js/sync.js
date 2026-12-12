/* ==========================================================================
 * Fluorite – 기기 간 동기화 (GitHub 비공개 저장소)
 *
 *   FluoriteSync.run(opts) → { up, down, removedLocal, removedRemote, conflicts, state }
 *
 *   opts.request(method, path, body) → Promise<json>     GitHub REST API (path 는 /repos/… , 실패하면 err.status)
 *   opts.repo 'owner/name', opts.branch, opts.dir(저장소 안 폴더, '' = 맨 위)
 *   opts.local = {
 *     notes(): Map<경로, 글>            보관함의 노트
 *     assets(): [경로]                  첨부 파일 (그림 · PDF …)
 *     readAsset(경로) → Uint8Array
 *     writeNote(경로, 글, 새것인지) · removeNote(경로) · writeAsset(경로, bytes) · removeAsset(경로)
 *   }
 *   opts.state  지난번 동기화 상태 { head, files: { 경로: blob sha }, dirty: { 경로: true } } – 그대로 돌려받아 저장한다
 *   opts.assets 첨부 파일도 동기화할지 (기본 true)
 *   opts.confirmDeletes(n, 전체) → Promise<bool>   한꺼번에 많이 지울 때 묻기
 *
 *   마지막으로 맞춘 판(base)과 이 기기(local) · 저장소(remote)를 견줘
 *     한쪽만 바뀌면 그쪽을 따르고, 둘 다 바뀌면 이 기기 판을 그대로 두고 저장소 판을 “(충돌 …)” 사본으로 남긴다.
 *     한쪽에서 지웠는데 다른 쪽에서 고쳤으면 고친 판을 살린다.
 *   올리는 것은 커밋 하나로 묶는다 (Git Data API).
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NOTE_RE = /\.(md|markdown)$/i;
  var ASSET_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
  var enc = new TextEncoder();

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  // git 의 blob sha: sha1("blob <길이>\0" + 내용)
  async function blobSha(bytes) {
    var head = enc.encode('blob ' + bytes.length + '\u0000');
    var all = new Uint8Array(head.length + bytes.length);
    all.set(head, 0); all.set(bytes, head.length);
    return hex(await crypto.subtle.digest('SHA-1', all));
  }
  function b64(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(String(s).replace(/\s+/g, '')), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function decodeNote(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); }
    catch (e) { try { return new TextDecoder('euc-kr').decode(bytes); } catch (e2) { return new TextDecoder().decode(bytes); } }
  }
  function stamp(d) {
    var z = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + z(d.getMinutes());
  }
  function conflictName(path, taken) {
    var dot = path.lastIndexOf('.'), stem = path.slice(0, dot), ext = path.slice(dot);
    var name = stem + ' (충돌 ' + stamp(new Date()) + ')' + ext, n = 2;
    while (taken(name)) name = stem + ' (충돌 ' + stamp(new Date()) + ' ' + (n++) + ')' + ext;
    return name;
  }

  async function run(opts) {
    var req = opts.request, repo = opts.repo, local = opts.local;
    var dir = String(opts.dir || '').replace(/^\/+|\/+$/g, '');
    var pre = dir ? dir + '/' : '';
    var withAssets = opts.assets !== false;
    var state = opts.state && opts.state.files ? opts.state : { head: null, files: {}, dirty: {} };
    state.dirty = state.dirty || {};
    var progress = opts.onProgress || function () {};
    var api = function (m, p, b) { return req(m, '/repos/' + repo + p, b); };

    // 1) 가지(branch)와 저장소 쪽 파일 목록
    var branch = opts.branch;
    if (!branch) branch = (await api('GET', '')).default_branch || 'main';
    var head = null, tree = [];
    try { head = (await api('GET', '/git/ref/heads/' + encodeURIComponent(branch))).object.sha; }
    catch (e) { if (e.status !== 404 && e.status !== 409) throw e; }
    if (!head) {
      // 빈 저장소 – 첫 커밋을 만든다 (Git Data API 는 빈 저장소에서 쓸 수 없다)
      var first = await api('PUT', '/contents/' + (pre + '.fluorite-sync').split('/').map(encodeURIComponent).join('/'), {
        message: 'Fluorite 동기화 시작', content: b64(enc.encode('Fluorite 가 이 저장소에 노트를 맞춥니다.\n')), branch: branch
      });
      head = first.commit.sha;
    }
    var commit = await api('GET', '/git/commits/' + head);
    var t = await api('GET', '/git/trees/' + commit.tree.sha + '?recursive=1');
    tree = t.tree || [];
    var remote = {};
    tree.forEach(function (e) {
      if (e.type !== 'blob' || (pre && e.path.indexOf(pre) !== 0)) return;
      var p = e.path.slice(pre.length);
      if (/(^|\/)\./.test(p)) return;                                   // 숨김 파일 (.fluorite-sync, .obsidian …)
      if (NOTE_RE.test(p) || (withAssets && ASSET_RE.test(p))) remote[p] = e.sha;
    });
    progress('저장소 파일 ' + Object.keys(remote).length + '개 확인');

    // 2) 이 기기 쪽
    var notes = local.notes(), localSha = {}, kind = {};
    for (var entry of notes) { localSha[entry[0]] = await blobSha(enc.encode(entry[1])); kind[entry[0]] = 'note'; }
    if (withAssets) {
      for (var a of local.assets()) {
        if (!ASSET_RE.test(a)) continue;
        kind[a] = 'asset';
        // 첨부는 크므로, 지난번 그대로(고친 적 없음)면 다시 읽지 않는다
        if (state.files[a] && !state.dirty[a]) { localSha[a] = state.files[a]; continue; }
        var bytes = await local.readAsset(a);
        if (bytes) localSha[a] = await blobSha(bytes);
      }
    }
    Object.keys(remote).forEach(function (p) { if (!kind[p]) kind[p] = NOTE_RE.test(p) ? 'note' : 'asset'; });

    // 3) 할 일 정하기
    var paths = {}, ups = [], downs = [], delLocal = [], delRemote = [], conflicts = [];
    Object.keys(localSha).concat(Object.keys(remote), Object.keys(state.files)).forEach(function (p) { paths[p] = true; });
    for (var p in paths) {
      if (!kind[p]) continue;
      if (kind[p] === 'asset' && !withAssets) continue;
      var L = localSha[p] || null, R = remote[p] || null, B = state.files[p] || null;
      if (L === R) continue;
      if (B && L === B) { if (R) downs.push(p); else delLocal.push(p); }
      else if (B && R === B) { if (L) ups.push(p); else delRemote.push(p); }
      else if (!L) downs.push(p);                       // 이 기기에서 지웠지만 저장소에서 고침 → 살린다
      else if (!R) ups.push(p);                         // 저장소에서 지웠지만 이 기기에서 고침 → 다시 올린다
      else conflicts.push(p);
    }
    // 한꺼번에 많이 지우게 되면 (다른 보관함·빈 폴더를 잘못 고른 경우 등) 묻는다
    var total = Object.keys(remote).length;
    if (delRemote.length > 5 && delRemote.length > total / 2 && opts.confirmDeletes && !(await opts.confirmDeletes(delRemote.length, total))) {
      delRemote = [];
    }
    if (delLocal.length > 5 && delLocal.length > Object.keys(localSha).length / 2 && opts.confirmDeletes && !(await opts.confirmDeletes(delLocal.length, Object.keys(localSha).length, true))) {
      delLocal = [];
    }

    // 4) 내려받기
    async function fetchBlob(sha) { var bl = await api('GET', '/git/blobs/' + sha); return unb64(bl.content); }
    var taken = function (x) { return !!localSha[x] || !!remote[x]; };
    var newRemote = Object.assign({}, remote);
    var i = 0;
    for (var d of downs) {
      progress('내려받는 중 ' + (++i) + '/' + downs.length);
      var data = await fetchBlob(remote[d]);
      if (kind[d] === 'note') await local.writeNote(d, decodeNote(data), !localSha[d]);
      else await local.writeAsset(d, data);
      localSha[d] = remote[d];
    }
    // 충돌: 이 기기 판은 그대로 두고, 저장소 판을 “(충돌 날짜)” 사본으로 받아 둔다 (둘 다 저장소에도 올린다)
    var conflictCopies = [];
    for (var c of conflicts) {
      var cdata = await fetchBlob(remote[c]);
      var cname = conflictName(c, taken);
      if (kind[c] === 'note') await local.writeNote(cname, decodeNote(cdata), true);
      else await local.writeAsset(cname, cdata);
      localSha[cname] = remote[c];
      newRemote[cname] = null;          // 아래에서 올린다
      conflictCopies.push({ path: cname, sha: remote[c] });
      ups.push(c);
    }
    for (var dl of delLocal) { await local.removeNote(dl, kind[dl]); delete localSha[dl]; }

    // 5) 올리기 – 커밋 하나로
    var entries = [];
    i = 0;
    for (var u of ups) {
      progress('올리는 중 ' + (++i) + '/' + ups.length);
      var ubytes = kind[u] === 'note' ? enc.encode(notes.get(u)) : await local.readAsset(u);
      if (!ubytes) continue;
      var blob = await api('POST', '/git/blobs', { content: b64(ubytes), encoding: 'base64' });
      entries.push({ path: pre + u, mode: '100644', type: 'blob', sha: blob.sha });
      newRemote[u] = blob.sha; localSha[u] = blob.sha;
    }
    conflictCopies.forEach(function (cc) { entries.push({ path: pre + cc.path, mode: '100644', type: 'blob', sha: cc.sha }); newRemote[cc.path] = cc.sha; });
    delRemote.forEach(function (r) { entries.push({ path: pre + r, mode: '100644', type: 'blob', sha: null }); delete newRemote[r]; });
    var newHead = head;
    if (entries.length) {
      progress('저장소에 기록하는 중');
      var nt = await api('POST', '/git/trees', { base_tree: commit.tree.sha, tree: entries });
      var msg = (opts.device ? opts.device + ': ' : '') + '노트 ' + (ups.length + conflictCopies.length) + '개 올림' + (delRemote.length ? ', ' + delRemote.length + '개 지움' : '');
      var nc = await api('POST', '/git/commits', { message: msg, tree: nt.sha, parents: [head] });
      try { await api('PATCH', '/git/refs/heads/' + encodeURIComponent(branch), { sha: nc.sha, force: false }); }
      catch (e) {
        // 그사이 다른 기기가 먼저 올렸다 – 처음부터 다시 (내려받은 것은 이미 반영됨)
        if ((e.status === 422 || e.status === 409) && !opts.retried) {
          state.files = Object.assign({}, state.files);
          return run(Object.assign({}, opts, { state: state, retried: true }));
        }
        throw e;
      }
      newHead = nc.sha;
    }

    // 6) 새 상태: 양쪽이 같아진 판
    var files = {};
    for (var k in newRemote) if (newRemote[k] && localSha[k] === newRemote[k]) files[k] = newRemote[k];
    var next = { head: newHead, files: files, dirty: {}, at: Date.now() };
    return { up: ups.length, down: downs.length, removedLocal: delLocal.length, removedRemote: delRemote.length, conflicts: conflicts, state: next };
  }

  return { run: run, blobSha: blobSha };
});
