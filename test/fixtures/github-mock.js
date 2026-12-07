// 동기화 시험용 가짜 GitHub (메모리 안의 git) – FluoriteSync 가 쓰는 API 만
//  createMock() → { request(method, path, body), files(), calls }
'use strict';
const crypto = require('crypto');

function createMock({ owner = 'me', name = 'notes', branch = 'main', empty = true } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map();
  const refs = new Map();
  const calls = [];
  const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
  const blobSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + buf.length + '\0'), buf])).digest('hex');
  const putBlob = (buf) => { const s = blobSha(buf); blobs.set(s, buf); return s; };
  // 트리는 { 경로: blob sha } 로 납작하게 둔다
  const putTree = (flat) => { const s = sha('tree ' + JSON.stringify(Object.entries(flat).sort())); trees.set(s, Object.assign({}, flat)); return s; };
  const putCommit = (tree, parents, message) => { const s = sha('commit ' + tree + parents.join() + message + Math.random()); commits.set(s, { tree, parents, message }); return s; };
  if (!empty) { const t = putTree({}); refs.set(branch, putCommit(t, [], 'init')); }
  const err = (status, message) => Object.assign(new Error(message || 'HTTP ' + status), { status });
  async function request(method, path, body) {
    calls.push(method + ' ' + path);
    const base = '/repos/' + owner + '/' + name;
    if (!path.startsWith(base)) throw err(404);
    const p = path.slice(base.length);
    let m;
    if (method === 'GET' && p === '') return { default_branch: branch, private: true };
    if (method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
      const b = decodeURIComponent(m[1]);
      if (!refs.size) throw err(409, 'Git Repository is empty.');
      if (!refs.has(b)) throw err(404);
      return { object: { sha: refs.get(b) } };
    }
    if (method === 'PUT' && (m = /^\/contents\/(.+)$/.exec(p))) {
      const file = decodeURIComponent(m[1]);
      const parent = refs.get(body.branch);
      const flat = parent ? Object.assign({}, trees.get(commits.get(parent).tree)) : {};
      flat[file] = putBlob(Buffer.from(body.content, 'base64'));
      const c = putCommit(putTree(flat), parent ? [parent] : [], body.message);
      refs.set(body.branch, c);
      return { commit: { sha: c } };
    }
    if (method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(p))) { const c = commits.get(m[1]); if (!c) throw err(404); return { sha: m[1], tree: { sha: c.tree } }; }
    if (method === 'GET' && (m = /^\/git\/trees\/(\w+)\?recursive=1$/.exec(p))) {
      const t = trees.get(m[1]); if (!t) throw err(404);
      return { tree: Object.entries(t).map(([path, s]) => ({ path, type: 'blob', sha: s, mode: '100644' })), truncated: false };
    }
    if (method === 'GET' && (m = /^\/git\/blobs\/(\w+)$/.exec(p))) { const bl = blobs.get(m[1]); if (!bl) throw err(404); return { content: bl.toString('base64'), encoding: 'base64' }; }
    if (method === 'POST' && p === '/git/blobs') return { sha: putBlob(Buffer.from(body.content, 'base64')) };
    if (method === 'POST' && p === '/git/trees') {
      const flat = Object.assign({}, trees.get(body.base_tree) || {});
      for (const e of body.tree) { if (e.sha === null) delete flat[e.path]; else flat[e.path] = e.sha; }
      return { sha: putTree(flat) };
    }
    if (method === 'POST' && p === '/git/commits') return { sha: putCommit(body.tree, body.parents, body.message) };
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      const b = decodeURIComponent(m[1]), c = commits.get(body.sha);
      if (!body.force && refs.get(b) && !c.parents.includes(refs.get(b))) throw err(422, 'Update is not a fast forward');
      refs.set(b, body.sha); return { object: { sha: body.sha } };
    }
    throw err(404, 'mock: ' + method + ' ' + p);
  }
  // 저장소 쪽 파일 (경로 → 글)
  function files() {
    const head = refs.get(branch); if (!head) return {};
    const t = trees.get(commits.get(head).tree), out = {};
    for (const [k, s] of Object.entries(t)) out[k] = blobs.get(s).toString('utf8');
    return out;
  }
  // 다른 사람이 저장소에 바로 올린 것처럼
  function commitDirect(path, text) {
    const head = refs.get(branch);
    const flat = Object.assign({}, trees.get(commits.get(head).tree));
    if (text == null) delete flat[path]; else flat[path] = putBlob(Buffer.from(text));
    refs.set(branch, putCommit(putTree(flat), [head], 'direct'));
  }
  return { request, files, commitDirect, calls };
}
module.exports = { createMock };
