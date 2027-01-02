/* ==========================================================================
 * Fluorite – 잠금 노트 (비밀번호 암호화)
 *
 *   비밀번호 → PBKDF2-SHA256(31만 번) → AES-256-GCM. 노트 파일에는 암호문만 남는다.
 *   잠긴 노트 파일은 다른 앱에서 열어도 무엇인지 알 수 있게 안내 콜아웃과 ```fluorite-lock 블록으로 둔다.
 *
 *   FluoriteLock.isLocked(text)                → bool
 *   FluoriteLock.lock(plain, password)          → Promise<{ text, ctx }>     새로 잠그기 (ctx: 다시 잠글 때 쓰는 열쇠)
 *   FluoriteLock.unlock(text, password)         → Promise<{ plain, ctx }>    틀리면 err.code === 'wrong'
 *   FluoriteLock.reseal(plain, ctx)             → Promise<text>              열어 둔 노트를 고친 뒤 다시 잠그기 (같은 비밀번호)
 *   FluoriteLock.reopen(text, ctx)              → Promise<plain>             열어 둔 노트의 다른 판(다른 기기에서 고침 · 노트 기록)을 같은 열쇠로 풀기
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteLock = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ITER = 310000;
  var BLOCK_RE = /```fluorite-lock[ \t]*\r?\n([\s\S]*?)\r?\n```/;
  var enc = new TextEncoder(), dec = new TextDecoder();

  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function rand(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }

  async function derive(password, salt, iter) {
    var base = await crypto.subtle.importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function wrap(payload) {
    return '---\nlocked: true\n---\n' +
      '> [!warning] 잠긴 노트\n> 이 노트는 Fluorite 에서 비밀번호로 잠갔습니다. Fluorite 에서 열고 비밀번호를 넣어야 볼 수 있습니다.\n> 아래 글을 고치거나 지우면 노트를 되살릴 수 없습니다.\n\n' +
      '```fluorite-lock\n' + JSON.stringify(payload) + '\n```\n';
  }
  async function seal(plain, ctx) {
    var iv = rand(12);
    var data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, ctx.key, enc.encode(plain)));
    return wrap({ v: 1, kdf: 'PBKDF2-SHA256', iter: ctx.iter, salt: b64(ctx.salt), iv: b64(iv), data: b64(data) });
  }
  function isLocked(text) { return BLOCK_RE.test(String(text || '')); }
  async function lock(plain, password) {
    if (!password) throw new Error('비밀번호가 없습니다');
    var salt = rand(16);
    var ctx = { key: await derive(password, salt, ITER), salt: salt, iter: ITER };
    return { text: await seal(plain, ctx), ctx: ctx };
  }
  function payloadOf(text) {
    var m = BLOCK_RE.exec(String(text || ''));
    if (!m) throw new Error('잠긴 노트가 아닙니다');
    try { return JSON.parse(m[1]); } catch (e) { throw Object.assign(new Error('잠금 정보가 깨졌습니다'), { code: 'broken' }); }
  }
  async function decrypt(p, key) {
    try { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, key, unb64(p.data))); }
    catch (e) { throw Object.assign(new Error('비밀번호가 맞지 않습니다'), { code: 'wrong' }); }
  }
  async function unlock(text, password) {
    var p = payloadOf(text), salt = unb64(p.salt), iter = +p.iter || ITER;
    var key = await derive(password, salt, iter);
    return { plain: await decrypt(p, key), ctx: { key: key, salt: salt, iter: iter } };
  }
  function reseal(plain, ctx) { return seal(plain, ctx); }
  async function reopen(text, ctx) { return decrypt(payloadOf(text), ctx.key); }

  return { isLocked: isLocked, lock: lock, unlock: unlock, reseal: reseal, reopen: reopen };
});
