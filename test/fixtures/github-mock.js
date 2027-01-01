// 동기화 시험용 가짜 GitHub (메모리 안의 git) – FluoriteSync 가 쓰는 API 만, 거절하는 것까지 GitHub 처럼
//  createMock({ empty, maxTree }) → { request(method, path, body), files(), commitDirect, rewrite, log(), calls, fail }
//    maxTree: 목록 하나에 이보다 많으면 잘라서(truncated) 준다
//    mock.open = true   – 누구나 볼 수 있는 저장소
//    mock.fail = (method, path, calls) => 오류 | { after: 오류 } | null   – 그 요청을 실패시킨다 (after: 일은 하고 답만 잃어버림)
'use strict';
const crypto = require('crypto');

function createMock({ owner = 'me', name = 'notes', branch = 'main', empty = true, maxTree = Infinity } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map();
  const refs = new Map();
  const calls = [];
  let seq = 0;
  const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
  const blobSha = (buf) => sha(Buffer.concat([Buffer.from('blob ' + buf.length + '\0'), buf]));
  const putBlob = (buf) => { const s = blobSha(buf); blobs.set(s, buf); return s; };
  // 트리는 { 경로: blob sha } 로 납작하게 둔다
  const putTree = (flat) => { const s = sha('tree ' + JSON.stringify(Object.entries(flat).sort())); trees.set(s, Object.assign({}, flat)); return s; };
  const putCommit = (tree, parents, message) => { const s = sha('commit ' + tree + parents.join() + message + (++seq)); commits.set(s, { tree, parents, message }); return s; };
  if (!empty) { const t = putTree({}); refs.set(branch, putCommit(t, [], 'init')); }
  const err = (status, message) => Object.assign(new Error(message || 'HTTP ' + status), { status });
  const base = '/repos/' + owner + '/' + name;
  function history(from) { const out = []; for (let c = from; c; c = commits.get(c).parents[0]) out.push(c); return out; }
  function handle(method, p, body) {
    const q = new URLSearchParams(p.split('?')[1] || '');
    const at = p.split('?')[0];
    let m;
    if (method === 'GET' && at === '') return { default_branch: branch, private: !api.open };
    if (method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(at))) {
      const b = decodeURIComponent(m[1]);
      if (!refs.size) throw err(409, 'Git Repository is empty.');
      if (!refs.has(b)) throw err(404, 'Not Found');
      return { object: { sha: refs.get(b) } };
    }
    if (method === 'PUT' && (m = /^\/contents\/(.+)$/.exec(at))) {
      const file = decodeURIComponent(m[1]);
      const parent = refs.get(body.branch);
      const flat = parent ? Object.assign({}, trees.get(commits.get(parent).tree)) : {};
      flat[file] = putBlob(Buffer.from(body.content, 'base64'));
      const c = putCommit(putTree(flat), parent ? [parent] : [], body.message);
      refs.set(body.branch, c);
      return { commit: { sha: c } };
    }
    if (!refs.size) throw err(409, 'Git Repository is empty.');        // 빈 저장소에서는 Git Data API 를 쓸 수 없다
    if (method === 'GET' && at === '/commits') {
      const per = +q.get('per_page') || 30, page = +q.get('page') || 1, from = q.get('sha') || refs.get(branch);
      if (!commits.has(from)) throw err(404);
      return history(from).slice((page - 1) * per, page * per).map((s) => ({ sha: s, commit: { message: commits.get(s).message } }));
    }
    if (method === 'GET' && (m = /^\/commits\/(\w+)$/.exec(at))) {
      const c = commits.get(m[1]); if (!c) throw err(422, 'No commit found for SHA: ' + m[1]);
      const now = trees.get(c.tree), old = c.parents[0] ? trees.get(commits.get(c.parents[0]).tree) : {};
      return { sha: m[1], files: [...new Set(Object.keys(old).concat(Object.keys(now)))].filter((k) => old[k] !== now[k]).map((k) => ({ filename: k, status: !now[k] ? 'removed' : !old[k] ? 'added' : 'modified' })) };
    }
    if (method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(at))) { const c = commits.get(m[1]); if (!c) throw err(404); return { sha: m[1], tree: { sha: c.tree } }; }
    if (method === 'GET' && (m = /^\/git\/trees\/(\w+)$/.exec(at))) {
      const t = trees.get(m[1]); if (!t) throw err(404);
      if (q.get('recursive')) {
        const all = Object.entries(t).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, s]) => ({ path, type: 'blob', sha: s, mode: '100644', size: blobs.get(s).length }));
        return { sha: m[1], tree: all.slice(0, maxTree), truncated: all.length > maxTree };
      }
      const top = new Map();
      for (const [path, s] of Object.entries(t)) {
        const i = path.indexOf('/');
        if (i < 0) top.set(path, { path, type: 'blob', sha: s, mode: '100644', size: blobs.get(s).length });
        else { const d = path.slice(0, i); if (!top.has(d)) top.set(d, {}); top.get(d)[path.slice(i + 1)] = s; }
      }
      return { sha: m[1], truncated: false, tree: [...top].map(([k, v]) => (v.type ? v : { path: k, type: 'tree', mode: '040000', sha: putTree(v) })) };
    }
    if (method === 'GET' && (m = /^\/git\/blobs\/(\w+)$/.exec(at))) { const bl = blobs.get(m[1]); if (!bl) throw err(404); return { content: bl.toString('base64').replace(/.{60}/g, '$&\n'), encoding: 'base64', size: bl.length }; }
    if (method === 'POST' && at === '/git/blobs') return { sha: putBlob(Buffer.from(body.content, 'base64')) };
    if (method === 'POST' && at === '/git/trees') {
      if (body.base_tree && !trees.has(body.base_tree)) throw err(422, 'base_tree is not a valid tree oid');
      const flat = Object.assign({}, trees.get(body.base_tree) || {});
      for (const e of body.tree) {
        if (typeof e.content === 'string') { if (e.content.includes('\u0000')) throw err(422, 'content is not valid'); flat[e.path] = putBlob(Buffer.from(e.content)); continue; }
        if (e.sha === null) { if (!flat[e.path]) throw err(422, 'GitRPC::BadObjectState ' + e.path + ' : ' + Object.keys(flat).join()); delete flat[e.path]; continue; }
        if (!blobs.has(e.sha)) throw err(422, 'tree.sha ' + e.sha + ' is not a valid blob');
        flat[e.path] = e.sha;
      }
      return { sha: putTree(flat) };
    }
    if (method === 'POST' && at === '/git/commits') { if (!trees.has(body.tree)) throw err(422, 'Tree SHA does not exist'); return { sha: putCommit(body.tree, body.parents, body.message) }; }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(at))) {
      const b = decodeURIComponent(m[1]), c = commits.get(body.sha);
      if (!c) throw err(422, 'Object does not exist');
      if (!body.force && refs.get(b) && !history(body.sha).includes(refs.get(b))) throw err(422, 'Update is not a fast forward');
      refs.set(b, body.sha); return { object: { sha: body.sha } };
    }
    throw err(404, 'mock: ' + method + ' ' + p);
  }
  const api = {
    calls, fail: null, open: false,
    async request(method, path, body) {
      calls.push(method + ' ' + path);
      if (!path.startsWith(base)) throw err(404);
      const f = api.fail && api.fail(method, path.slice(base.length), calls);
      if (f && !f.after) throw f;
      const r = handle(method, path.slice(base.length), body && JSON.parse(JSON.stringify(body)));
      if (f) throw f.after;
      return JSON.parse(JSON.stringify(r));
    },
    // 저장소 쪽 파일 (경로 → 글)
    files() {
      const head = refs.get(branch); if (!head) return {};
      const t = trees.get(commits.get(head).tree), out = {};
      for (const [k, s] of Object.entries(t)) out[k] = blobs.get(s).toString('utf8');
      return out;
    },
    log: () => history(refs.get(branch)).map((c) => commits.get(c).message),
    // 다른 사람(또는 예전 판 앱)이 저장소에 바로 올린 것처럼. text: 글 · 바이트, null 이면 지움
    commitDirect(path, text, message = 'direct') {
      const head = refs.get(branch);
      const flat = Object.assign({}, trees.get(commits.get(head).tree));
      for (const [p, t] of Array.isArray(path) ? path : [[path, text]]) { if (t == null) delete flat[p]; else flat[p] = putBlob(Buffer.from(t)); }
      refs.set(branch, putCommit(putTree(flat), [head], message));
    },
    // 저장소를 지우고 같은 이름으로 새로 만든 것처럼 (지난 커밋이 모두 사라진다)
    recreate() { refs.clear(); commits.clear(); trees.clear(); blobs.clear(); }
  };
  return api;
}
module.exports = { createMock };
