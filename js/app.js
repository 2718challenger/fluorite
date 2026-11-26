/* ==========================================================================
   Fluorite — 앱 본체
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  const native = window.fluoriteNative || null;   // 데스크톱 앱(Electron)에서만 있다
  if (native) document.body.classList.add('is-native');

  const md = FluoriteSyntax.createParser({ sourceMap: true });
  const mdExport = FluoriteSyntax.createParser();

  /* ------------------------------------------------------------------
   * 저장소 (localStorage 는 막혀 있을 수 있으므로 늘 try/catch)
   * ------------------------------------------------------------------ */
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
  };

  const settings = Object.assign({
    theme: null,
    mode: 'split',
    lastEditMode: 'split',
    left: true,
    right: true,
    rightTab: 'outline',
    fontSize: 16,
    readable: true,
    collapsed: [],
    recentCmds: [],
    recentFiles: [],
    lastOpen: null
  }, store.get('fluorite.settings', {}));
  const saveSettings = () => store.set('fluorite.settings', settings);

  /* ------------------------------------------------------------------
   * 보관함
   * ------------------------------------------------------------------ */
  class LocalVault {
    constructor() { this.kind = 'local'; this.name = 'Fluorite 보관함'; this.memory = null; }
    async load() {
      const data = store.get('fluorite.vault', null);
      const files = new Map();
      if (data && data.files) {
        for (const [p, f] of Object.entries(data.files)) files.set(p, { content: f.c, mtime: f.t });
      } else {
        const now = Date.now();
        Object.entries(window.FL_WELCOME || {}).forEach(([p, c], i) => files.set(p, { content: c, mtime: now - i * 1000 }));
      }
      this.files = files;
      this.persist();
      return files;
    }
    persist() {
      const out = {};
      for (const [p, f] of this.files) out[p] = { c: f.content, t: f.mtime };
      if (!store.set('fluorite.vault', { version: 1, files: out })) {
        if (!this.warned) { notice('브라우저 저장소에 쓸 수 없습니다. 이 창을 닫으면 내용이 사라집니다.', 6000); this.warned = true; }
      }
    }
    async write() { this.persist(); }
    async remove() { this.persist(); }
  }

  class FsVault {
    constructor(handle) { this.kind = 'fs'; this.handle = handle; this.name = handle.name; }
    async load() {
      const files = new Map();
      const walk = async (dir, prefix) => {
        for await (const [name, h] of dir.entries()) {
          if (name.startsWith('.') || name === 'node_modules') continue;
          if (h.kind === 'directory') await walk(h, prefix + name + '/');
          else if (/\.(md|markdown)$/i.test(name)) {
            const file = await h.getFile();
            files.set(prefix + name, { content: await file.text(), mtime: file.lastModified });
          }
        }
      };
      await walk(this.handle, '');
      this.files = files;
      return files;
    }
    async dirFor(path, create) {
      const parts = path.split('/');
      const name = parts.pop();
      let dir = this.handle;
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
      return { dir, name };
    }
    async write(path, content) {
      const { dir, name } = await this.dirFor(path, true);
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(content);
      await w.close();
    }
    async remove(path) {
      const { dir, name } = await this.dirFor(path, false);
      await dir.removeEntry(name);
    }
    async removeFolder(folder) {
      try {
        const { dir, name } = await this.dirFor(folder, false);
        await dir.removeEntry(name, { recursive: true });
      } catch (e) { /* 이미 없으면 무시 */ }
    }
  }

  // 데스크톱 앱: 실제 폴더를 보관함으로 쓴다 (파일 읽기·쓰기는 preload 를 거친다)
  class NativeVault {
    constructor(root) {
      this.kind = 'native';
      this.root = root;
      this.name = root.split(/[\\/]/).filter(Boolean).pop() || root;
    }
    async load() {
      const list = await native.vault.load(this.root);
      const files = new Map();
      list.forEach((f) => files.set(f.path, { content: f.content, mtime: f.mtime }));
      this.files = files;
      return files;
    }
    write(path, content) { return native.vault.write(this.root, path, content); }
    remove(path) { return native.vault.remove(this.root, path); }
    async rename(from, to, content) {
      await native.vault.rename(this.root, from, to);
      await native.vault.write(this.root, to, content);
    }
    renameFolder(from, to) { return native.vault.renameDir(this.root, from, to); }
    removeFolder(folder) { return native.vault.removeDir(this.root, folder); }
  }
  const vaultKey = (v) => v.kind + ':' + (v.root || v.name);

  /* ------------------------------------------------------------------
   * 상태
   * ------------------------------------------------------------------ */
  let vault = new LocalVault();
  let files = new Map();
  let nameIndex = new Map();        // 정규화한 이름 → 경로
  let current = null;               // 열린 노트 경로
  const history = { stack: [], i: -1 };
  const scrollMemo = new Map();
  const pending = new Map();        // 경로 → 저장 타이머

  const el = {
    app: $('#app'), tree: $('#tree'), view: $('#view'), title: $('#title'), titleRead: $('#title-read'),
    src: $('#src'), hl: $('#hl'), preview: $('#preview'), editorPane: $('#editor-pane'),
    previewPane: $('#preview-pane'), crumb: $('#crumb'), status: $('#status'), rpane: $('#rpane'),
    vaultName: $('#vault-name'), modal: $('#modal'), modalInput: $('#modal-input'),
    modalList: $('#modal-list'), modalHelp: $('#modal-help'), menu: $('#menu'), notices: $('#notices')
  };

  const baseName = (p) => p.split('/').pop().replace(/\.(md|markdown)$/i, '');
  const folderOf = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
  const normName = (s) => s.trim().replace(/\.(md|markdown)$/i, '').normalize('NFC').toLowerCase();

  function rebuildIndex() {
    nameIndex = new Map();
    for (const p of files.keys()) {
      const full = normName(p);
      nameIndex.set(full, p);
      const b = normName(baseName(p));
      if (!nameIndex.has(b)) nameIndex.set(b, p);
    }
  }
  const resolve = (name) => nameIndex.get(normName(name)) || null;

  function uniquePath(folder, name) {
    const prefix = folder ? folder + '/' : '';
    let p = prefix + name + '.md';
    for (let n = 1; files.has(p); n++) p = prefix + name + ' ' + n + '.md';
    return p;
  }
  const cleanName = (s) => s.replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/\s+/g, ' ').trim();

  /* ------------------------------------------------------------------
   * 저장
   * ------------------------------------------------------------------ */
  function scheduleSave(path, delay = 450) {
    clearTimeout(pending.get(path));
    pending.set(path, setTimeout(() => flush(path), delay));
    renderStatus();
  }
  async function flush(path) {
    clearTimeout(pending.get(path));
    pending.delete(path);
    const f = files.get(path);
    if (!f) return;
    try { await vault.write(path, f.content); } catch (e) { notice('저장하지 못했습니다: ' + e.message, 6000); }
    renderStatus();
  }
  const flushAll = () => Promise.all(Array.from(pending.keys()).map(flush));

  async function createFile(path, content = '') {
    files.set(path, { content, mtime: Date.now() });
    rebuildIndex();
    await vault.write(path, content).catch((e) => notice('만들지 못했습니다: ' + e.message));
    renderTree();
    return path;
  }

  async function renamePath(from, to, { updateLinks = true, skipDisk = false } = {}) {
    if (from === to) return to;
    if (files.has(to)) { notice('같은 이름의 노트가 이미 있습니다.'); return null; }
    const f = files.get(from);
    clearTimeout(pending.get(from)); pending.delete(from);
    files.delete(from);
    files.set(to, f);
    f.mtime = Date.now();
    settings.recentFiles = settings.recentFiles.map((p) => (p === from ? to : p));
    history.stack = history.stack.map((p) => (p === from ? to : p));
    if (current === from) current = to;
    rebuildIndex();

    // 다른 노트의 [[링크]] 고치기
    let count = 0;
    if (updateLinks && baseName(from) !== baseName(to)) {
      const oldN = normName(baseName(from));
      const oldFull = normName(from);
      const newName = baseName(to);
      for (const [p, file] of files) {
        const next = file.content.replace(/\[\[([^\[\]\n]+?)\]\]/g, (m, inner) => {
          const bar = inner.indexOf('|');
          const target = bar < 0 ? inner : inner.slice(0, bar);
          const hash = target.indexOf('#');
          const note = hash < 0 ? target : target.slice(0, hash);
          if (!note || (normName(note) !== oldN && normName(note) !== oldFull)) return m;
          count++;
          return '[[' + newName + (hash < 0 ? '' : target.slice(hash)) + (bar < 0 ? '' : inner.slice(bar)) + ']]';
        });
        if (next !== file.content) {
          file.content = next;
          scheduleSave(p, 50);
          if (p === current) setEditorValue(next, true);
        }
      }
    }
    if (!skipDisk) {
      try {
        if (vault.rename) await vault.rename(from, to, f.content);
        else { await vault.write(to, f.content); await vault.remove(from); }
      } catch (e) { notice('이름을 바꾸지 못했습니다: ' + e.message, 6000); }
    }
    if (count) notice(`링크 ${count}개를 새 이름으로 바꿨습니다.`);
    return to;
  }

  async function deletePath(path) {
    clearTimeout(pending.get(path)); pending.delete(path);
    files.delete(path);
    try { await vault.remove(path); } catch (e) { notice('삭제하지 못했습니다: ' + e.message); }
    rebuildIndex();
    history.stack = history.stack.filter((p) => p !== path);
    history.i = Math.min(history.i, history.stack.length - 1);
    settings.recentFiles = settings.recentFiles.filter((p) => p !== path);
    if (current === path) {
      current = null;
      const next = recentPaths()[0];
      if (next) open(next, { push: false }); else renderAll();
    } else renderAll();
  }

  /* ------------------------------------------------------------------
   * 노트 열기 / 탐색
   * ------------------------------------------------------------------ */
  function open(path, { push = true, line = null, heading = null } = {}) {
    if (!files.has(path)) return;
    if (current) scrollMemo.set(current, { e: el.editorPane.scrollTop, p: el.previewPane.scrollTop });
    current = path;
    if (push) {
      history.stack = history.stack.slice(0, history.i + 1);
      if (history.stack[history.stack.length - 1] !== path) history.stack.push(path);
      history.i = history.stack.length - 1;
    }
    settings.recentFiles = [path].concat(settings.recentFiles.filter((p) => p !== path)).slice(0, 30);
    settings.lastOpenByVault = Object.assign({}, settings.lastOpenByVault, { [vaultKey(vault)]: path });
    saveSettings();

    setEditorValue(files.get(path).content);
    el.title.value = baseName(path);
    el.titleRead.textContent = baseName(path);
    renderAll();
    sizeTitle();
    const memo = scrollMemo.get(path);
    el.editorPane.scrollTop = memo ? memo.e : 0;
    el.previewPane.scrollTop = memo ? memo.p : 0;
    if (heading) {
      const h = outline.find((o) => normName(o.text) === normName(heading));
      if (h) line = h.line;
    }
    if (line != null) requestAnimationFrame(() => scrollToLine(line));
  }

  function navigate(target, { newNote = true } = {}) {
    const hash = target.indexOf('#');
    const note = hash < 0 ? target : target.slice(0, hash);
    const heading = hash < 0 ? null : target.slice(hash + 1);
    if (!note) { if (heading) scrollToHeading(heading); return; }
    let path = resolve(note);
    if (!path) {
      if (!newNote) return;
      const parts = note.split('/').map(cleanName).filter(Boolean);
      const name = parts.pop() || '제목 없음';
      path = uniquePath(parts.join('/'), name);
      createFile(path, '').then(() => { open(path); notice(`새 노트 “${name}”을(를) 만들었습니다.`); });
      return;
    }
    open(path, { heading });
  }

  function recentPaths() {
    const seen = new Set();
    const out = [];
    settings.recentFiles.forEach((p) => { if (files.has(p) && !seen.has(p)) { seen.add(p); out.push(p); } });
    Array.from(files.entries()).sort((a, b) => b[1].mtime - a[1].mtime).forEach(([p]) => {
      if (!seen.has(p)) { seen.add(p); out.push(p); }
    });
    return out;
  }

  /* ------------------------------------------------------------------
   * 편집기 – 원문 강조 레이어
   * ------------------------------------------------------------------ */
  function inlineHL(raw) {
    let s = esc(raw);
    const stash = [];
    const keep = (html) => '\u0000' + (stash.push(html) - 1) + '\u0000';
    const M = (t) => keep('<span class="cm-fm">' + t + '</span>');
    const wrap = (cls, open, body, close) => M(open) + '<span class="' + cls + '">' + body + '</span>' + M(close || open);

    // 백슬래시 이스케이프
    s = s.replace(/\\(&amp;|&lt;|&gt;|[!-\/:-@\[-`{-~])/g, (m, c) => keep('<span class="cm-fm">\\</span>' + c));
    // 인라인 코드 (가장 먼저 – 안쪽은 건드리지 않음)
    s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, t, body) => keep(wrap('cm-code', t, body)));
    // 자동 링크 / HTML 태그
    s = s.replace(/&lt;((?:https?|mailto|ftp):[^\s&]+|[^\s@&]+@[^\s&]+\.[^\s&]+)&gt;/g, (m, u) => keep(M('&lt;') + '<span class="cm-link">' + u + '</span>' + M('&gt;')));
    // HTML 주석 · 태그(이름/속성/값) · 문자 참조 · 유니코드 표기
    s = s.replace(/&lt;!--[\s\S]*?(?:--&gt;|$)/g, (m) => keep('<span class="cm-comment">' + m + '</span>'));
    s = s.replace(/&lt;(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s"'=\/&]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=&`]+))?)*)(\s*)(\/?)&gt;/g,
      (m, slash, name, attrs, ws, selfClose) => keep(
        '<span class="cm-html-b">&lt;' + slash + '</span><span class="cm-tag">' + name + '</span>' +
        attrs.replace(/(\s+)([^\s"'=\/&]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=&`]+))?/g, (a, sp, an, eq, val) =>
          sp + '<span class="cm-attr">' + an + '</span>' + (eq ? '<span class="cm-html-b">' + eq + '</span><span class="cm-str">' + val + '</span>' : '')) +
        ws + '<span class="cm-html-b">' + selfClose + '&gt;</span>'));
    s = s.replace(/&amp;(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/g, (m) => keep('<span class="cm-entity">' + m + '</span>'));
    s = s.replace(/\\u\{[0-9A-Fa-f]{1,6}(?:[ ,]+[0-9A-Fa-f]{1,6})*\}|\bU\+[0-9A-Fa-f]{4,6}(?![0-9A-Za-z])/g, (m) => keep('<span class="cm-uni">' + m + '</span>'));
    // 위키링크
    s = s.replace(/\[\[([^\[\]]+?)\]\]/g, (m, inner) => keep(M('[[') + '<span class="cm-wiki">' + inner + '</span>' + M(']]')));
    // [텍스트](주소)
    s = s.replace(/(!?\[)([^\[\]]*)(\]\()([^()\s]*(?:\s+(?:"[^"]*"|'[^']*'))?)(\))/g,
      (m, a, text, b, url, c) => M(a) + '<span class="cm-link">' + text + '</span>' + keep(M(b) + '<span class="cm-url">' + url + '</span>' + M(c)));
    // 읽기 표기 {바탕|읽기}
    s = s.replace(/\{([^{}|\n]+)\|([^{}\n]+)\}/g, (m, base, rd) => M('{') + base + M('|') + '<span class="cm-ruby">' + rd.replace(/\|/g, '\u0001') + '</span>' + M('}'));
    s = s.replace(/\u0001/g, () => M('|'));
    // 강조
    s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, (m, t, body) => wrap('cm-strong', t, body));
    s = s.replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, (m, body) => wrap('cm-em', '*', body));
    s = s.replace(/\*([^\s*])\*/g, (m, body) => wrap('cm-em', '*', body));
    s = s.replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_(?![\p{L}\p{N}_])/gu, (m, pre, body) => pre + wrap('cm-em', '_', body));
    s = s.replace(/==(?=[^\s=])([\s\S]*?[^\s=]|[^\s=])==/g, (m, body) => wrap('cm-mark', '==', body));
    s = s.replace(/\+\+(?=[^\s+])([\s\S]*?[^\s+]|[^\s+])\+\+/g, (m, body) => wrap('cm-u', '++', body));
    s = s.replace(/~~(?=[^\s~])([\s\S]*?[^\s~]|[^\s~])~~/g, (m, body) => wrap('cm-s', '~~', body));

    for (let guard = 0; s.indexOf('\u0000') >= 0 && guard < 8; guard++) {
      s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => stash[+i]);
    }
    return s;
  }

  function blockHL(line) {
    let m;
    if ((m = /^( {0,3})(#{1,6})(?=\s|$)(.*)$/.exec(line))) {
      return '<span class="cm-h cm-h' + m[2].length + '">' + m[1] + '<span class="cm-fm">' + m[2] + '</span>' + inlineHL(m[3]) + '</span>';
    }
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) return '<span class="cm-hr">' + esc(line) + '</span>';
    if (/^ {0,3}(=+|-+)[ \t]*$/.test(line)) return '<span class="cm-fm">' + esc(line) + '</span>';
    if ((m = /^ {0,3}\[[^\]]+\]:\s/.exec(line))) return '<span class="cm-ref">' + esc(line) + '</span>';
    if ((m = /^((?: {0,3}>[ \t]?)+)(.*)$/.exec(line))) {
      return '<span class="cm-quote"><span class="cm-fm">' + esc(m[1]) + '</span>' + blockHL(m[2]) + '</span>';
    }
    if ((m = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]?)?(.*)$/.exec(line))) {
      const done = m[4] && /x/i.test(m[4]);
      return esc(m[1]) + '<span class="cm-list">' + esc(m[2]) + '</span>' + m[3] +
        (m[4] ? '<span class="cm-fm">' + esc(m[4]) + '</span>' : '') +
        (done ? '<span class="cm-task-done">' + inlineHL(m[5]) + '</span>' : inlineHL(m[5]));
    }
    return inlineHL(line);
  }

  function highlightSource(text) {
    const lines = text.split('\n');
    let fence = null;
    let out = '';
    for (const line of lines) {
      let h;
      if (fence) {
        const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length) { h = '<span class="cm-fence">' + esc(line) + '</span>'; fence = null; }
        else h = '<span class="cm-codeblock">' + esc(line) + '</span>';
      } else {
        const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
        if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; h = '<span class="cm-fence">' + esc(line) + '</span>'; }
        else h = blockHL(line);
      }
      out += '<div class="ln">' + (h || '<br>') + '</div>';
    }
    return out;
  }

  function setEditorValue(text, keepSelection) {
    const s = el.src.selectionStart, e = el.src.selectionEnd;
    el.src.value = text;
    if (keepSelection) el.src.setSelectionRange(Math.min(s, text.length), Math.min(e, text.length));
    paintEditor();
  }
  function paintEditor() {
    el.hl.innerHTML = highlightSource(el.src.value);
    el.src.scrollTop = 0;
  }

  // 편집기에서 커서가 화면 밖으로 나가지 않게
  function ensureCaretVisible() {
    if (!editorVisible()) return;
    const v = el.src.value;
    const pos = el.src.selectionEnd;
    const lineNo = v.slice(0, pos).split('\n').length - 1;
    const div = el.hl.children[lineNo];
    if (!div) return;
    const pane = el.editorPane;
    const pr = pane.getBoundingClientRect();
    const dr = div.getBoundingClientRect();
    const ls = v.lastIndexOf('\n', pos - 1) + 1;
    const le = v.indexOf('\n', pos) < 0 ? v.length : v.indexOf('\n', pos);
    const frac = le > ls ? (pos - ls) / (le - ls) : 0;
    const lh = settings.fontSize * 1.7;
    const y = dr.top + Math.max(0, frac * dr.height - lh / 2);
    if (y + lh * 2 > pr.bottom) pane.scrollTop += y + lh * 2 - pr.bottom;
    else if (y - lh < pr.top) pane.scrollTop -= pr.top - (y - lh);
  }

  /* ------------------------------------------------------------------
   * 편집 도우미
   * ------------------------------------------------------------------ */
  function insertText(text) {
    const ta = el.src;
    ta.focus();
    let ok = false;
    try { ok = text === '' ? document.execCommand('delete') : document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function toggleWrap(before, after = before) {
    const ta = el.src;
    const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
    const sel = v.slice(s, e);
    if (v.slice(s - before.length, s) === before && v.slice(e, e + after.length) === after) {
      ta.setSelectionRange(s - before.length, e + after.length);
      insertText(sel);
      ta.setSelectionRange(s - before.length, s - before.length + sel.length);
      return;
    }
    if (sel.length >= before.length + after.length && sel.startsWith(before) && sel.endsWith(after)) {
      const inner = sel.slice(before.length, sel.length - after.length);
      insertText(inner);
      ta.setSelectionRange(s, s + inner.length);
      return;
    }
    insertText(before + sel + after);
    ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  }

  function lineRange() {
    const ta = el.src, v = ta.value;
    const start = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let end = v.indexOf('\n', Math.max(ta.selectionEnd - (ta.selectionEnd > ta.selectionStart && v[ta.selectionEnd - 1] === '\n' ? 1 : 0), ta.selectionStart));
    if (end < 0) end = v.length;
    return { start, end, text: v.slice(start, end) };
  }
  function mapLines(fn) {
    const r = lineRange();
    const next = r.text.split('\n').map(fn).join('\n');
    el.src.setSelectionRange(r.start, r.end);
    insertText(next);
    el.src.setSelectionRange(r.start, r.start + next.length);
  }

  const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
  function toggleTask() {
    mapLines((line) => {
      const m = LIST_RE.exec(line);
      if (m && m[4]) {
        const box = /x/i.test(m[4]) ? '[ ] ' : '[x] ';
        return m[1] + m[2] + m[3] + box + line.slice(m[0].length);
      }
      if (m) return m[1] + m[2] + m[3] + '[ ] ' + line.slice(m[0].length);
      const ind = /^\s*/.exec(line)[0];
      return ind + '- [ ] ' + line.slice(ind.length);
    });
  }
  function setHeading(n) {
    mapLines((line) => {
      const m = /^ {0,3}(#{1,6})[ \t]+/.exec(line);
      const body = m ? line.slice(m[0].length) : line.replace(/^ {0,3}#{1,6}$/, '');
      if (m && m[1].length === n) return body;
      return n ? '#'.repeat(n) + ' ' + body : body;
    });
  }
  function toggleQuote() {
    const lines = lineRange().text.split('\n');
    const all = lines.every((l) => /^ {0,3}>/.test(l) || !l.trim());
    mapLines((l) => (all ? l.replace(/^( {0,3})> ?/, '$1') : '> ' + l));
  }
  function insertLink() {
    const ta = el.src, s = ta.selectionStart, sel = ta.value.slice(s, ta.selectionEnd);
    if (/^(https?:\/\/|www\.)\S+$/.test(sel)) { insertText('[](' + sel + ')'); ta.setSelectionRange(s + 1, s + 1); }
    else { insertText('[' + sel + ']()'); ta.setSelectionRange(s + sel.length + 3, s + sel.length + 3); }
  }
  function insertRuby() {
    const ta = el.src, s = ta.selectionStart, sel = ta.value.slice(s, ta.selectionEnd);
    insertText('{' + sel + '|}');
    const p = sel ? s + sel.length + 2 : s + 1;
    ta.setSelectionRange(p, p);
  }
  function insertCodeBlock() {
    const ta = el.src, s = ta.selectionStart, sel = ta.value.slice(s, ta.selectionEnd);
    const atLineStart = s === 0 || ta.value[s - 1] === '\n';
    insertText((atLineStart ? '' : '\n') + '```\n' + sel + (sel && !sel.endsWith('\n') ? '\n' : '') + '```\n');
    const p = s + (atLineStart ? 0 : 1) + 4;
    ta.setSelectionRange(p, p + sel.length);
  }

  function onEditorEnter() {
    const ta = el.src, v = ta.value, s = ta.selectionStart;
    if (s !== ta.selectionEnd) return false;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', s); if (le < 0) le = v.length;
    const before = v.slice(ls, s);
    const whole = v.slice(ls, le);
    let m = LIST_RE.exec(before);
    if (m) {
      if (!whole.slice(m[0].length).trim()) {     // 빈 항목에서 Enter → 목록 끝내기
        ta.setSelectionRange(ls, le); insertText(''); return true;
      }
      const num = /^(\d+)([.)])$/.exec(m[2]);
      const marker = num ? (parseInt(num[1], 10) + 1) + num[2] : m[2];
      insertText('\n' + m[1] + marker + m[3] + (m[4] ? '[ ] ' : ''));
      return true;
    }
    m = /^((?: {0,3}>[ \t]?)+)/.exec(before);
    if (m) {
      if (!whole.slice(m[0].length).trim()) { ta.setSelectionRange(ls, le); insertText(''); return true; }
      insertText('\n' + m[1]);
      return true;
    }
    return false;
  }

  function onEditorTab(shift) {
    const ta = el.src, v = ta.value;
    const r = lineRange();
    const multi = ta.selectionStart !== ta.selectionEnd && r.text.includes('\n');
    const isList = LIST_RE.test(r.text);
    if (!shift && !multi && !isList) { insertText('\t'); return; }
    const s0 = ta.selectionStart, e0 = ta.selectionEnd;
    const lines = r.text.split('\n');
    let delta0 = 0, deltaAll = 0;
    const next = lines.map((l, i) => {
      if (!shift) { if (i === 0) delta0 = 1; deltaAll += 1; return '\t' + l; }
      const m = /^(\t| {1,4})/.exec(l);
      const cut = m ? m[0].length : 0;
      if (i === 0) delta0 = -cut; deltaAll -= cut;
      return l.slice(cut);
    }).join('\n');
    ta.setSelectionRange(r.start, r.end);
    insertText(next);
    ta.setSelectionRange(Math.max(r.start, s0 + delta0), Math.max(r.start, e0 + deltaAll));
  }

  /* ------------------------------------------------------------------
   * 미리보기
   * ------------------------------------------------------------------ */
  let outline = [];
  function sanitize(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    t.content.querySelectorAll('script,iframe,object,embed,style,link,meta,base,form').forEach((n) => n.remove());
    t.content.querySelectorAll('*').forEach((n) => {
      for (const a of Array.from(n.attributes)) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on')) n.removeAttribute(a.name);
        else if (/^(href|src|xlink:href|action|formaction|srcset)$/.test(name)) {
          const val = a.value.replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
          if (/^(javascript|vbscript):/.test(val) || (val.startsWith('data:') && !(n.tagName === 'IMG' && val.startsWith('data:image/')))) n.removeAttribute(a.name);
        }
      }
    });
    return t.innerHTML;
  }

  function renderPreview() {
    if (!current) return;
    const text = files.get(current).content;
    const env = { resolve };
    const tokens = md.parse(text, env);
    outline = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'heading_open' && t.map) {
        const inl = tokens[i + 1];
        const txt = (inl.children || []).filter((c) => /text|code_inline|fl_ruby|fl_wikilink/.test(c.type))
          .map((c) => c.type === 'fl_ruby' ? c.meta.base : c.type === 'fl_wikilink' ? (c.meta.alias || c.meta.target) : c.content).join('');
        outline.push({ level: +t.tag.slice(1), text: txt.trim() || inl.content, line: t.map[0] });
      }
    }
    if (previewVisible()) el.preview.innerHTML = sanitize(md.renderer.render(tokens, md.options, env));
    renderRight();
  }
  let previewTimer = 0;
  const schedulePreview = (ms = 120) => { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, ms); };

  const editorVisible = () => !!current && settings.mode !== 'read';
  const previewVisible = () => !!current && (settings.mode === 'read' || (settings.mode === 'split' && window.innerWidth > 900));

  /* 스크롤 동기화 / 이동 */
  function lineTop(line) {
    const div = el.hl.children[line];
    if (!div) return 0;
    return div.getBoundingClientRect().top - el.editorPane.getBoundingClientRect().top + el.editorPane.scrollTop;
  }
  function previewBlocks() {
    return $$('[data-line]', el.preview).filter((n) => n.parentElement === el.preview || n.parentElement.classList.contains('fl-block'));
  }
  function previewTopFor(line) {
    const blocks = previewBlocks();
    if (!blocks.length) return 0;
    const base = el.previewPane.getBoundingClientRect().top - el.previewPane.scrollTop;
    let prev = null, next = null;
    for (const b of blocks) {
      const l = +b.dataset.line;
      if (l <= line) prev = { l, y: b.getBoundingClientRect().top - base };
      else { next = { l, y: b.getBoundingClientRect().top - base }; break; }
    }
    if (!prev) return 0;
    if (!next) return prev.y;
    return prev.y + (next.y - prev.y) * ((line - prev.l) / (next.l - prev.l));
  }
  let syncLock = '';
  function syncFromEditor() {
    if (settings.mode !== 'split' || syncLock === 'preview' || !previewVisible()) return;
    const rows = el.hl.children;
    if (!rows.length) return;
    const top = el.editorPane.scrollTop;
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineTop(mid) <= top) lo = mid; else hi = mid - 1; }
    const y0 = lineTop(lo), y1 = lo + 1 < rows.length ? lineTop(lo + 1) : y0 + 1;
    const frac = Math.min(1, Math.max(0, (top - y0) / Math.max(1, y1 - y0)));
    syncLock = 'editor';
    el.previewPane.scrollTop = top <= 0 ? 0 : Math.max(0, previewTopFor(lo + frac));
    clearTimeout(syncFromEditor.t);
    syncFromEditor.t = setTimeout(() => { syncLock = ''; }, 80);
  }
  function syncFromPreview() {
    if (settings.mode !== 'split' || syncLock === 'editor') return;
    const blocks = previewBlocks();
    const base = el.previewPane.getBoundingClientRect().top - el.previewPane.scrollTop;
    const top = el.previewPane.scrollTop;
    let line = 0;
    for (let i = 0; i < blocks.length; i++) {
      const y = blocks[i].getBoundingClientRect().top - base;
      if (y <= top + 2) line = +blocks[i].dataset.line; else break;
    }
    syncLock = 'preview';
    el.editorPane.scrollTop = top < 4 ? 0 : lineTop(line);
    clearTimeout(syncFromPreview.t);
    syncFromPreview.t = setTimeout(() => { syncLock = ''; }, 80);
  }

  function scrollToLine(line) {
    if (previewVisible()) {
      syncLock = 'editor';
      el.previewPane.scrollTo({ top: Math.max(0, previewTopFor(line) - 16), behavior: 'smooth' });
      setTimeout(() => { syncLock = ''; }, 600);
    }
    if (editorVisible()) {
      if (settings.mode === 'edit') el.editorPane.scrollTo({ top: Math.max(0, lineTop(line) - 16), behavior: 'smooth' });
      else el.editorPane.scrollTop = Math.max(0, lineTop(line) - 16);
      const v = el.src.value;
      let pos = 0;
      for (let i = 0; i < line && pos >= 0; i++) pos = v.indexOf('\n', pos) + 1;
      el.src.focus({ preventScroll: true });
      el.src.setSelectionRange(pos, pos);
    }
  }
  function scrollToHeading(text) {
    const h = outline.find((o) => normName(o.text) === normName(text));
    if (h) scrollToLine(h.line);
  }

  /* ------------------------------------------------------------------
   * 화면 그리기
   * ------------------------------------------------------------------ */
  function renderAll() {
    renderTree();
    renderHeader();
    renderView();
    renderPreview();
    renderStatus();
  }

  function renderView() {
    el.view.dataset.mode = settings.mode;
    requestAnimationFrame(sizeTitle);
    el.view.classList.toggle('is-empty', !current);
    el.view.classList.toggle('full-width', !settings.readable);
    document.documentElement.style.setProperty('--font-size', settings.fontSize + 'px');
    el.app.classList.toggle('no-left', !settings.left);
    el.app.classList.toggle('no-right', !settings.right);
    $$('[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === settings.mode));
  }

  function renderHeader() {
    if (!current) { el.crumb.innerHTML = ''; }
    else {
      const parts = current.replace(/\.(md|markdown)$/i, '').split('/');
      el.crumb.innerHTML = parts.map((p, i) => '<span class="' + (i === parts.length - 1 ? 'leaf' : '') + '">' + esc(p) + '</span>')
        .join('<span class="sep">/</span>');
    }
    $('[data-cmd="nav:back"]').disabled = history.i <= 0;
    $('[data-cmd="nav:forward"]').disabled = history.i >= history.stack.length - 1;
    el.vaultName.innerHTML = flIcon('vault', 15) + '<span>' + esc(vault.name) + '</span>' + flIcon('collapse', 14);
    const t = (current ? baseName(current) + ' - ' : '') + vault.name + ' - Fluorite';
    document.title = t;
    $('#titlebar-text').textContent = t;
  }

  function renderTree() {
    const root = { folders: new Map(), files: [] };
    for (const p of files.keys()) {
      const parts = p.split('/');
      let node = root;
      let acc = '';
      for (let i = 0; i < parts.length - 1; i++) {
        acc = acc ? acc + '/' + parts[i] : parts[i];
        if (!node.folders.has(parts[i])) node.folders.set(parts[i], { path: acc, folders: new Map(), files: [] });
        node = node.folders.get(parts[i]);
      }
      node.files.push(p);
    }
    const collapsed = new Set(settings.collapsed);
    const cmp = (a, b) => a.localeCompare(b, 'ko', { numeric: true, sensitivity: 'base' });
    const draw = (node, depth) => {
      let html = '';
      Array.from(node.folders.keys()).sort(cmp).forEach((name) => {
        const f = node.folders.get(name);
        const isOpen = !collapsed.has(f.path);
        html += '<div class="tree-item is-folder' + (isOpen ? ' is-open' : '') + '" role="treeitem" style="--depth:' + depth +
          '" data-folder="' + escAttr(f.path) + '">' + flIcon('chevron', 14).replace('svg-icon', 'svg-icon chev') +
          '<span class="name">' + esc(name) + '</span></div>';
        if (isOpen) html += '<div class="tree-children" style="--depth:' + depth + '">' + draw(f, depth + 1) + '</div>';
      });
      node.files.sort((a, b) => cmp(baseName(a), baseName(b))).forEach((p) => {
        html += '<div class="tree-item is-file' + (p === current ? ' is-active' : '') + '" role="treeitem" style="--depth:' + depth +
          '" data-path="' + escAttr(p) + '" title="' + escAttr(p) + '"><span class="name">' + esc(baseName(p)) + '</span></div>';
      });
      return html;
    };
    el.tree.innerHTML = files.size ? draw(root, 0) : '<div class="tree-empty">노트가 없습니다.<br>새 노트를 만들어 보세요.</div>';
  }

  function renderRight() {
    $$('[data-rtab]').forEach((b) => b.classList.toggle('is-active', b.dataset.rtab === settings.rightTab));
    if (!current) { el.rpane.innerHTML = '<div class="pane-empty">열린 노트가 없습니다.</div>'; return; }
    if (settings.rightTab === 'outline') {
      if (!outline.length) { el.rpane.innerHTML = '<div class="pane-title">개요</div><div class="pane-empty">제목(#)이 없습니다.</div>'; return; }
      const min = Math.min(...outline.map((o) => o.level));
      el.rpane.innerHTML = '<div class="pane-title">개요</div>' + outline.map((o) =>
        '<button class="outline-item lvl-' + (o.level - min) + '" style="--lvl:' + (o.level - min) + '" data-line="' + o.line + '">' + esc(o.text) + '</button>').join('');
    } else {
      const links = backlinks();
      el.rpane.innerHTML = '<div class="pane-title"><span>백링크</span><span>' + links.length + '</span></div>' +
        (links.length ? links.map((b) =>
          '<div class="backlink" data-path="' + escAttr(b.path) + '" data-line="' + b.line + '"><div class="backlink-name">' + flIcon('file', 13) +
          esc(baseName(b.path)) + '</div><div class="backlink-snippet">' + b.snippet + '</div></div>').join('')
          : '<div class="pane-empty">이 노트를 [[링크]]하는 노트가 없습니다.</div>');
    }
  }

  function backlinks() {
    if (!current) return [];
    const me = [normName(baseName(current)), normName(current)];
    const out = [];
    for (const [p, f] of files) {
      if (p === current) continue;
      const lines = f.content.split('\n');
      lines.forEach((line, i) => {
        const re = /\[\[([^\[\]\n]+?)\]\]/g;
        let m;
        while ((m = re.exec(line))) {
          const target = m[1].split('|')[0].split('#')[0];
          if (!target || !me.includes(normName(target))) continue;
          let a = Math.max(0, m.index - 40), b = Math.min(line.length, m.index + m[0].length + 60);
          const snippet = (a > 0 ? '…' : '') + esc(line.slice(a, m.index)) + '<b>' + esc(m[0]) + '</b>' + esc(line.slice(m.index + m[0].length, b)) + (b < line.length ? '…' : '');
          out.push({ path: p, line: i, snippet });
          break;
        }
      });
    }
    return out;
  }

  function renderStatus() {
    if (!current) { el.status.innerHTML = ''; el.status.hidden = true; return; }
    el.status.hidden = false;
    const text = files.get(current).content;
    const words = (text.match(/\S+/g) || []).length;
    const chars = text.replace(/\s/g, '').length;
    const dirty = pending.size > 0;
    const bl = backlinks().length;
    el.status.innerHTML =
      '<button data-cmd="view:backlinks">백링크 ' + bl + '</button>' +
      '<span>단어 ' + words.toLocaleString('ko-KR') + '</span>' +
      '<span>글자 ' + chars.toLocaleString('ko-KR') + '</span>' +
      '<span class="' + (dirty ? 'is-dirty' : '') + '">' + (dirty ? '저장 중…' : '저장됨') + '</span>';
  }

  function applyTheme() {
    let t = settings.theme;
    if (!t) { try { t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { t = 'dark'; } }
    document.documentElement.dataset.theme = t;
    $$('[data-icon="theme"]').forEach((b) => { b.innerHTML = flIcon('theme'); });
    if (native) {
      const cs = getComputedStyle(document.documentElement);
      native.setTitleBar({ color: cs.getPropertyValue('--bg-secondary-alt').trim(), symbolColor: cs.getPropertyValue('--text-muted').trim() });
    }
  }

  /* ------------------------------------------------------------------
   * 알림 · 메뉴 · 모달
   * ------------------------------------------------------------------ */
  function notice(msg, ms = 3200) {
    const n = document.createElement('div');
    n.className = 'notice';
    n.textContent = msg;
    el.notices.appendChild(n);
    setTimeout(() => { n.classList.add('is-leaving'); setTimeout(() => n.remove(), 220); }, ms);
  }

  function showMenu(x, y, items) {
    el.menu.innerHTML = items.map((it, i) => {
      if (it === '-') return '<div class="menu-sep"></div>';
      if (it.label && !it.run) return '<div class="menu-label">' + esc(it.label) + '</div>';
      return '<button class="menu-item' + (it.danger ? ' is-danger' : '') + '" data-i="' + i + '">' + (it.icon ? flIcon(it.icon, 15) : '') +
        '<span>' + esc(it.title) + '</span>' + (it.checked ? '<span class="check">' + flIcon('check', 14) + '</span>' : '') + '</button>';
    }).join('');
    el.menu.hidden = false;
    const r = el.menu.getBoundingClientRect();
    el.menu.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    el.menu.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
    el.menu.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      hideMenu();
      items[+b.dataset.i].run();
    };
  }
  const hideMenu = () => { el.menu.hidden = true; };

  /* 퍼지 검색 (한글 초성 지원) */
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const choOf = (ch) => {
    const c = ch.charCodeAt(0);
    return c >= 0xac00 && c <= 0xd7a3 ? CHO[Math.floor((c - 0xac00) / 588)] : null;
  };
  function fuzzy(query, text) {
    const q = Array.from(query.replace(/\s+/g, '').toLowerCase().normalize('NFC'));
    if (!q.length) return { score: 0, idx: [] };
    const t = Array.from(text.normalize('NFC'));
    const lower = t.map((c) => c.toLowerCase());
    // 1) 그대로 포함되면 가장 높은 점수
    const joined = lower.join('');
    const qs = q.join('');
    const at = joined.indexOf(qs);
    if (at >= 0) {
      const startIdx = Array.from(joined.slice(0, at)).length;
      const idx = q.map((_, i) => startIdx + i);
      const wordStart = startIdx === 0 || /[\s:/\-_(]/.test(t[startIdx - 1]);
      return { score: 100 + (wordStart ? 20 : 0) - startIdx * 0.3 - t.length * 0.05, idx };
    }
    // 2) 순서대로 흩어져 있는 글자 (초성 포함)
    const idx = [];
    let score = 0, ti = 0, prev = -2;
    for (const qc of q) {
      const isCho = CHO.includes(qc);
      let found = -1;
      for (; ti < t.length; ti++) {
        if (lower[ti] === qc || (isCho && choOf(t[ti]) === qc)) { found = ti; ti++; break; }
      }
      if (found < 0) return null;
      const wordStart = found === 0 || /[\s:/\-_(]/.test(t[found - 1]);
      score += 1 + (found === prev + 1 ? 4 : 0) + (wordStart ? 3 : 0) - Math.min(3, (found - prev - 1) * 0.08);
      prev = found;
      idx.push(found);
    }
    return { score: score - t.length * 0.03, idx };
  }
  function markHits(text, idx) {
    const set = new Set(idx);
    return Array.from(text).map((c, i) => (set.has(i) ? '<span class="s-hit">' + esc(c) + '</span>' : esc(c))).join('');
  }

  const modal = {
    cfg: null, items: [], sel: 0, returnFocus: null,
    open(cfg) {
      this.cfg = cfg;
      this.returnFocus = document.activeElement;
      el.modal.hidden = false;
      el.modalInput.value = cfg.value || '';
      el.modalInput.placeholder = cfg.placeholder || '';
      el.modalInput.readOnly = !!cfg.readOnly;
      el.modalInput.classList.toggle('is-question', !!cfg.readOnly);
      el.modalHelp.innerHTML = (cfg.help || []).map(([k, t]) => '<span>' + k.split(' ').map((x) => '<kbd>' + esc(x) + '</kbd>').join('') + esc(t) + '</span>').join('');
      this.update();
      el.modalInput.focus();
      if (cfg.readOnly) el.modalInput.setSelectionRange(0, 0);
      if (cfg.selectAll) el.modalInput.select();
    },
    close(restore = true) {
      if (!this.cfg) return;
      el.modal.hidden = true;
      this.cfg = null;
      if (restore && this.returnFocus && document.contains(this.returnFocus)) this.returnFocus.focus({ preventScroll: true });
    },
    update() {
      const q = el.modalInput.value;
      this.items = this.cfg.items ? this.cfg.items(q) : [];
      this.sel = 0;
      if (!this.items.length && this.cfg.items) {
        el.modalList.innerHTML = '<div class="prompt-empty">' + esc(this.cfg.emptyText || '일치하는 항목이 없습니다.') + '</div>';
        return;
      }
      el.modalList.innerHTML = this.items.map((it, i) =>
        '<div class="suggestion' + (it.create ? ' is-create' : '') + '" role="option" data-i="' + i + '">' +
        (it.icon ? '<span class="s-icon">' + flIcon(it.icon, 16) + '</span>' : '') +
        '<div class="s-main"><div class="s-title">' + it.html + '</div>' + (it.note ? '<div class="s-note">' + it.note + '</div>' : '') + '</div>' +
        (it.aux ? '<div class="s-aux">' + it.aux + '</div>' : '') + '</div>').join('');
      this.highlight();
    },
    highlight() {
      $$('.suggestion', el.modalList).forEach((n, i) => n.classList.toggle('is-selected', i === this.sel));
      const s = el.modalList.children[this.sel];
      if (s) s.scrollIntoView({ block: 'nearest' });
    },
    choose(evt) {
      const cfg = this.cfg;
      if (!cfg) return;
      if (!cfg.items) { const v = el.modalInput.value; this.close(); cfg.onSubmit(v); return; }
      const it = this.items[this.sel];
      if (cfg.onShiftEnter && evt && evt.shiftKey) { const v = el.modalInput.value; this.close(false); cfg.onShiftEnter(v); return; }
      if (!it) return;
      this.close(!it.keepFocus);
      it.run(evt);
    }
  };
  el.modalInput.addEventListener('input', () => modal.update());
  el.modalInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const n = modal.items.length;
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) { e.preventDefault(); if (n) { modal.sel = (modal.sel + 1) % n; modal.highlight(); } }
    else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) { e.preventDefault(); if (n) { modal.sel = (modal.sel - 1 + n) % n; modal.highlight(); } }
    else if (e.key === 'Enter') { e.preventDefault(); modal.choose(e); }
    else if (e.key === 'Escape') { e.preventDefault(); modal.close(); }
  });
  el.modalList.addEventListener('mousemove', (e) => {
    const s = e.target.closest('.suggestion');
    if (s && +s.dataset.i !== modal.sel) { modal.sel = +s.dataset.i; modal.highlight(); }
  });
  el.modalList.addEventListener('click', (e) => {
    const s = e.target.closest('.suggestion');
    if (s) { modal.sel = +s.dataset.i; modal.choose(e); }
  });
  el.modal.addEventListener('mousedown', (e) => { if (e.target === el.modal) modal.close(); });

  function ask(placeholder, value, onSubmit) {
    modal.open({ placeholder, value, selectAll: true, onSubmit, help: [['↵', '확인'], ['esc', '취소']] });
  }
  function confirmAsk(title, okLabel, onOk) {
    modal.open({
      value: title,
      items: () => [
        { html: esc(okLabel), icon: 'trash', run: onOk },
        { html: '취소', icon: 'arrow-left', run: () => {} }
      ],
      help: [['↑ ↓', '이동'], ['↵', '선택'], ['esc', '취소']],
      readOnly: true
    });
  }

  /* ------------------------------------------------------------------
   * 명령
   * ------------------------------------------------------------------ */
  const hasEditor = () => editorVisible();
  const C = (id, group, name, run, opt = {}) => Object.assign({ id, group, name, run }, opt);

  const commands = [
    C('palette:open', '명령 팔레트', '열기', openPalette, { hotkey: 'Mod+KeyP', icon: 'command', keywords: 'command palette' }),
    C('switcher:open', '빠른 전환기', '노트 열기', openSwitcher, { hotkey: 'Mod+KeyO', icon: 'search', keywords: 'quick switcher open file' }),
    C('note:new', '노트', '새 노트 만들기', () => newNote(), { hotkey: native ? 'Mod+KeyN' : 'Alt+KeyN', icon: 'file-plus', keywords: 'new note create' }),
    C('note:daily', '노트', '오늘의 노트 열기', dailyNote, { icon: 'calendar', keywords: 'daily note today' }),
    C('note:rename', '노트', '이름 바꾸기', () => focusTitle(), { hotkey: 'F2', icon: 'rename', when: () => !!current, keywords: 'rename' }),
    C('note:delete', '노트', '현재 노트 삭제', () => askDelete(current), { icon: 'trash', when: () => !!current, keywords: 'delete remove' }),
    C('note:save', '노트', '지금 저장', () => flushAll().then(() => notice('저장했습니다.')), { hotkey: 'Mod+KeyS', when: () => !!current, keywords: 'save' }),
    C('folder:new', '노트', '새 폴더 만들기', () => newFolder(), { icon: 'folder-plus', keywords: 'new folder' }),

    C('view:toggle-mode', '보기', '편집 ↔ 읽기 전환', toggleMode, { hotkey: 'Mod+KeyE', icon: 'book', when: () => !!current, keywords: 'toggle reading view preview' }),
    C('view:edit', '보기', '편집 보기', () => setMode('edit'), { icon: 'pencil', when: () => !!current, keywords: 'source edit' }),
    C('view:split', '보기', '분할 보기 (편집 + 미리보기)', () => setMode('split'), { icon: 'columns', when: () => !!current, keywords: 'split side by side' }),
    C('view:read', '보기', '읽기 보기', () => setMode('read'), { icon: 'book', when: () => !!current, keywords: 'reading preview' }),
    C('view:outline', '보기', '개요 보기', () => showRight('outline'), { icon: 'list', keywords: 'outline toc' }),
    C('view:backlinks', '보기', '백링크 보기', () => showRight('backlinks'), { icon: 'link', keywords: 'backlinks' }),
    C('app:toggle-left-sidebar', '보기', '왼쪽 사이드바 열기/닫기', () => { settings.left = !settings.left; saveSettings(); renderView(); }, { icon: 'panel-left', keywords: 'left sidebar' }),
    C('app:toggle-right-sidebar', '보기', '오른쪽 사이드바 열기/닫기', () => { settings.right = !settings.right; saveSettings(); renderView(); }, { icon: 'panel-right', keywords: 'right sidebar' }),
    C('app:toggle-theme', '모양', '다크 ↔ 라이트 테마 전환', toggleTheme, { icon: 'theme', keywords: 'theme dark light' }),
    C('app:readable', '모양', '읽기 폭 제한 켜기/끄기', () => { settings.readable = !settings.readable; saveSettings(); renderView(); }, { keywords: 'readable line length width' }),
    C('app:font-up', '모양', '글자 크게', () => setFont(1), { hotkey: 'Mod+Equal', keywords: 'font zoom in bigger' }),
    C('app:font-down', '모양', '글자 작게', () => setFont(-1), { hotkey: 'Mod+Minus', keywords: 'font zoom out smaller' }),
    C('app:font-reset', '모양', '글자 크기 기본값', () => setFont(0), { hotkey: 'Mod+Digit0', keywords: 'font reset' }),

    C('nav:back', '탐색', '뒤로', back, { hotkey: 'Alt+ArrowLeft', icon: 'arrow-left', keywords: 'back' }),
    C('nav:forward', '탐색', '앞으로', forward, { hotkey: 'Alt+ArrowRight', icon: 'arrow-right', keywords: 'forward' }),
    C('nav:random', '탐색', '무작위 노트 열기', () => { const a = Array.from(files.keys()); if (a.length) open(a[Math.floor(Math.random() * a.length)]); }, { keywords: 'random' }),
    C('explorer:collapse', '탐색', '파일 탐색기 모두 접기', collapseAll, { icon: 'collapse', keywords: 'collapse folders' }),
    C('explorer:reveal', '탐색', '파일 탐색기에서 현재 노트 보기', reveal, { when: () => !!current, keywords: 'reveal' }),

    C('fmt:bold', '서식', '굵게', () => toggleWrap('**'), { hotkey: 'Mod+KeyB', when: hasEditor, keywords: 'bold strong' }),
    C('fmt:italic', '서식', '기울임', () => toggleWrap('*'), { hotkey: 'Mod+KeyI', when: hasEditor, keywords: 'italic emphasis' }),
    C('fmt:highlight', '서식', '형광펜', () => toggleWrap('=='), { hotkey: 'Mod+Shift+KeyH', icon: 'highlighter', when: hasEditor, keywords: 'highlight mark' }),
    C('fmt:underline', '서식', '밑줄  ++ ++', () => toggleWrap('++'), { hotkey: 'Mod+KeyU', when: hasEditor, keywords: 'underline' }),
    C('fmt:strike', '서식', '취소선', () => toggleWrap('~~'), { hotkey: 'Mod+Shift+KeyX', when: hasEditor, keywords: 'strikethrough' }),
    C('fmt:code', '서식', '인라인 코드', () => toggleWrap('`'), { hotkey: 'Mod+Backquote', when: hasEditor, keywords: 'inline code' }),
    C('fmt:ruby', '서식', '읽기 표기 넣기  {漢字|한자}', insertRuby, { hotkey: 'Alt+KeyR', when: hasEditor, keywords: 'ruby furigana hanja reading' }),
    C('fmt:link', '서식', '링크 넣기', insertLink, { hotkey: 'Mod+KeyK', icon: 'link', when: hasEditor, keywords: 'link url' }),
    C('fmt:wikilink', '서식', '내부 링크 넣기  [[ ]]', () => toggleWrap('[[', ']]'), { when: hasEditor, keywords: 'wikilink internal link' }),
    C('fmt:task', '서식', '할 일 체크 전환', toggleTask, { hotkey: 'Mod+Enter', icon: 'check', when: hasEditor, keywords: 'task todo checkbox' }),
    C('fmt:quote', '서식', '인용문', toggleQuote, { when: hasEditor, keywords: 'quote blockquote' }),
    C('fmt:codeblock', '서식', '코드 블록 넣기', insertCodeBlock, { when: hasEditor, keywords: 'code block fence' }),
    C('fmt:h1', '서식', '제목 1', () => setHeading(1), { when: hasEditor, keywords: 'heading 1' }),
    C('fmt:h2', '서식', '제목 2', () => setHeading(2), { when: hasEditor, keywords: 'heading 2' }),
    C('fmt:h3', '서식', '제목 3', () => setHeading(3), { when: hasEditor, keywords: 'heading 3' }),
    C('fmt:h0', '서식', '본문으로 (제목 없애기)', () => setHeading(0), { when: hasEditor, keywords: 'paragraph normal text' }),

    C('vault:menu', '보관함', '보관함 관리…', () => vaultMenu(), { icon: 'vault', keywords: 'vault switch manage' }),
    C('vault:open-folder', '보관함', '다른 폴더를 보관함으로 열기', openFolder, { icon: 'folder-open', keywords: 'open folder directory disk vault' }),
    C('vault:local', '보관함', '브라우저 보관함으로 돌아가기', useLocalVault, { icon: 'database', when: () => !native && vault.kind !== 'local', keywords: 'browser local' }),
    C('vault:reveal', '보관함', '탐색기에서 현재 노트 위치 열기', () => native.reveal(vault.root, current || ''), { icon: 'external', when: () => !!native && vault.kind === 'native', keywords: 'show in explorer folder system' }),

    C('export:html', '내보내기', 'HTML 파일로 내보내기', exportHTML, { icon: 'download', when: () => !!current, keywords: 'export html' }),
    C('export:md', '내보내기', '마크다운 파일 내려받기', exportMD, { icon: 'download', when: () => !!current, keywords: 'download markdown md' }),
    C('export:copy-html', '내보내기', 'HTML 복사', copyHTML, { when: () => !!current, keywords: 'copy html clipboard' }),
    C('export:print', '내보내기', '인쇄 / PDF로 저장', printNote, { when: () => !!current, keywords: 'print pdf' }),

    C('help:syntax', '도움말', 'Fluorite 문법 안내 열기', () => navigate('Fluorite 문법 안내'), { icon: 'help', keywords: 'help syntax guide' }),
    C('help:restore', '도움말', '안내 노트 다시 만들기', restoreWelcome, { keywords: 'welcome restore' })
  ];
  const cmdById = new Map(commands.map((c) => [c.id, c]));

  function hotkeyLabel(hk) {
    return hk.split('+').map((k) => ({
      Mod: IS_MAC ? '⌘' : 'Ctrl', Shift: IS_MAC ? '⇧' : 'Shift', Alt: IS_MAC ? '⌥' : 'Alt',
      ArrowLeft: '←', ArrowRight: '→', Enter: '↵', Backquote: '`', Equal: '=', Minus: '-'
    }[k] || k.replace(/^Key|^Digit/, '')));
  }
  function matchHotkey(e, hk) {
    const parts = hk.split('+');
    const code = parts[parts.length - 1];
    const mod = parts.includes('Mod'), shift = parts.includes('Shift'), alt = parts.includes('Alt');
    const isMod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (isMod !== mod || e.shiftKey !== shift || e.altKey !== alt) return false;
    if (code === 'Equal' && (e.code === 'NumpadAdd' || e.key === '+')) return true;
    if (code === 'Minus' && e.code === 'NumpadSubtract') return true;
    return e.code === code || (code === 'Enter' && e.key === 'Enter');
  }
  function runCommand(id) {
    const c = cmdById.get(id);
    if (!c || (c.when && !c.when())) return false;
    settings.recentCmds = [id].concat(settings.recentCmds.filter((x) => x !== id)).slice(0, 6);
    saveSettings();
    c.run();
    return true;
  }

  function openPalette() {
    const restoreTarget = document.activeElement === el.src ? el.src : null;
    modal.open({
      placeholder: '명령을 입력하세요…  (초성 검색 가능: ㅎㄱㅍ)',
      emptyText: '일치하는 명령이 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '실행'], ['esc', '닫기']],
      items: (q) => {
        const avail = commands.filter((c) => c.id !== 'palette:open' && (!c.when || c.when()));
        let list;
        if (!q.trim()) {
          const recent = settings.recentCmds.map((id) => avail.find((c) => c.id === id)).filter(Boolean);
          list = recent.map((c) => ({ c, idx: null, recent: true }))
            .concat(avail.filter((c) => !recent.includes(c)).map((c) => ({ c, idx: null })));
        } else {
          list = [];
          for (const c of avail) {
            const label = c.group + ': ' + c.name;
            let m = fuzzy(q, label);
            if (!m && c.keywords) { const k = fuzzy(q, c.keywords); if (k) m = { score: k.score - 30, idx: [] }; }
            if (m) list.push({ c, idx: m.idx, score: m.score });
          }
          list.sort((a, b) => b.score - a.score);
        }
        return list.map(({ c, idx, recent }) => {
          const label = c.group + ': ' + c.name;
          const g = c.group.length + 2;
          const titleHtml = idx
            ? '<span class="s-group">' + markHits(label.slice(0, g), idx.filter((i) => i < g)) + '</span>' + markHits(label.slice(g), idx.filter((i) => i >= g).map((i) => i - g))
            : '<span class="s-group">' + esc(c.group) + ': </span>' + esc(c.name);
          return {
            html: titleHtml,
            icon: c.icon || null,
            aux: (recent ? '<span class="s-badge">최근</span>' : '') + (c.hotkey ? hotkeyLabel(c.hotkey).map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : ''),
            keepFocus: !!restoreTarget,
            run: () => {
              if (restoreTarget && c.when === hasEditor) restoreTarget.focus({ preventScroll: true });
              runCommand(c.id);
            }
          };
        });
      }
    });
  }

  function openSwitcher() {
    modal.open({
      placeholder: '노트 이름을 입력하세요…',
      emptyText: '노트가 없습니다.',
      help: [['↑ ↓', '이동'], ['↵', '열기'], ['Shift ↵', '새로 만들기'], ['esc', '닫기']],
      onShiftEnter: (q) => q.trim() && navigate(q.trim()),
      items: (q) => {
        const paths = recentPaths();
        let list;
        if (!q.trim()) list = paths.map((p) => ({ p, idx: [] }));
        else {
          list = [];
          for (const p of paths) {
            const label = p.replace(/\.(md|markdown)$/i, '');
            const b = baseName(p);
            const mb = fuzzy(q, b);
            const mp = mb ? null : fuzzy(q, label);
            if (mb) list.push({ p, idx: mb.idx, score: mb.score + 5 });
            else if (mp) list.push({ p, idx: null, pathIdx: mp.idx, score: mp.score });
          }
          list.sort((a, b) => b.score - a.score);
        }
        const items = list.slice(0, 60).map(({ p, idx, pathIdx }) => {
          const folder = folderOf(p);
          return {
            html: idx ? markHits(baseName(p), idx) : esc(baseName(p)),
            note: folder ? (pathIdx ? markHits(p.replace(/\.(md|markdown)$/i, ''), pathIdx) : esc(folder) + ' /') : '',
            icon: 'file',
            run: () => open(p)
          };
        });
        const name = q.trim();
        if (name && !resolve(name)) {
          items.push({ html: '새 노트 만들기: <b>' + esc(name) + '</b>', icon: 'file-plus', create: true, run: () => navigate(name) });
        }
        return items;
      }
    });
  }

  function newNote(folder) {
    const where = folder != null ? folder : (current ? folderOf(current) : '');
    const path = uniquePath(where, '제목 없음');
    createFile(path, '').then(() => { open(path); focusTitle(); });
  }
  function newFolder(parent = '') {
    ask('새 폴더 이름', '', (name) => {
      name = name.split('/').map(cleanName).filter(Boolean).join('/');
      if (!name) return;
      const folder = parent ? parent + '/' + name : name;
      newNote(folder);
    });
  }
  function dailyNote() {
    const d = new Date();
    const name = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const path = resolve(name);
    if (path) open(path);
    else createFile(name + '.md', '').then((p) => { open(p); el.src.focus(); });
  }
  function focusTitle() {
    if (!current) return;
    if (settings.mode === 'read') setMode(settings.lastEditMode || 'split');
    el.title.focus();
    el.title.select();
  }
  async function commitTitle() {
    if (!current) return;
    const name = cleanName(el.title.value);
    if (!name || name === baseName(current)) { el.title.value = baseName(current); return; }
    const folder = folderOf(current);
    const to = (folder ? folder + '/' : '') + name + '.md';
    const from = current;
    const pr = renamePath(from, to);
    if (current === to) { el.titleRead.textContent = name; renderAll(); }
    else el.title.value = baseName(current);
    await pr;
  }
  function askDelete(path) {
    if (!path) return;
    confirmAsk('“' + baseName(path) + '” 노트를 삭제할까요?', '삭제', () => deletePath(path));
  }

  function setMode(m) {
    if (!current) return;
    if (m !== 'read') settings.lastEditMode = m;
    settings.mode = m;
    saveSettings();
    renderView();
    renderPreview();
    if (m !== 'read') { paintEditor(); el.src.focus({ preventScroll: true }); }
  }
  function toggleMode() { setMode(settings.mode === 'read' ? (settings.lastEditMode || 'split') : 'read'); }
  function showRight(tab) { settings.rightTab = tab; settings.right = true; saveSettings(); renderView(); renderRight(); }
  function toggleTheme() {
    settings.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    saveSettings();
    applyTheme();
  }
  function setFont(d) {
    settings.fontSize = d === 0 ? 16 : Math.max(12, Math.min(26, settings.fontSize + d));
    saveSettings();
    renderView();
    notice('글자 크기 ' + settings.fontSize + 'px', 1200);
  }
  function back() { if (history.i > 0) { history.i--; open(history.stack[history.i], { push: false }); } }
  function forward() { if (history.i < history.stack.length - 1) { history.i++; open(history.stack[history.i], { push: false }); } }
  function collapseAll() {
    const folders = new Set();
    for (const p of files.keys()) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/')); }
    settings.collapsed = Array.from(folders);
    saveSettings();
    renderTree();
  }
  function reveal() {
    if (!current) return;
    const parts = current.split('/');
    const opened = new Set(); for (let i = 1; i < parts.length; i++) opened.add(parts.slice(0, i).join('/'));
    settings.collapsed = settings.collapsed.filter((f) => !opened.has(f));
    settings.left = true;
    saveSettings(); renderView(); renderTree();
    const n = el.tree.querySelector('.is-active');
    if (n) n.scrollIntoView({ block: 'center' });
  }

  /* 보관함 전환 */
  async function vaultMenu() {
    const r = el.vaultName.getBoundingClientRect();
    const items = [{ label: '보관함' }];
    if (native) {
      const cfg = await native.config.get();
      const roots = [vault.root].concat((cfg.recentVaults || []).filter((p) => p !== vault.root)).slice(0, 6);
      roots.forEach((root) => items.push({
        title: root.split(/[\\/]/).filter(Boolean).pop() || root, icon: 'vault', checked: root === vault.root,
        run: () => root !== vault.root && openNativeVault(root)
      }));
      items.push('-',
        { title: '다른 폴더를 보관함으로 열기…', icon: 'folder-open', run: openFolder },
        { title: '탐색기에서 보관함 폴더 열기', icon: 'external', run: () => native.reveal(vault.root, '') });
    } else {
      items.push(
        { title: 'Fluorite 보관함 (브라우저)', icon: 'database', checked: vault.kind === 'local', run: useLocalVault },
        { title: vault.kind === 'fs' ? '폴더: ' + vault.name : '컴퓨터의 폴더 열기…', icon: 'folder-open', checked: vault.kind === 'fs', run: openFolder });
    }
    items.push('-', { title: '안내 노트 다시 만들기', icon: 'help', run: restoreWelcome });
    showMenu(r.left, r.top - 8, items);
    // 아래쪽 버튼에서 위로 펼친다
    const mr = el.menu.getBoundingClientRect();
    el.menu.style.top = Math.max(8, r.top - mr.height - 4) + 'px';
  }
  async function openFolder() {
    if (native) {
      const root = await native.vault.pick();
      if (root) await openNativeVault(root);
      return;
    }
    if (!window.showDirectoryPicker) {
      notice('이 브라우저는 폴더 열기를 지원하지 않습니다. Chrome 또는 Edge 에서 열어 주세요.', 5000);
      return;
    }
    let handle;
    try { handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'fluorite-vault' }); } catch (e) { return; }
    await flushAll();
    const v = new FsVault(handle);
    try { await switchVault(v); notice('폴더 “' + v.name + '”을(를) 보관함으로 열었습니다. 노트 ' + files.size + '개'); }
    catch (e) { notice('폴더를 읽지 못했습니다: ' + e.message, 6000); }
  }
  async function openNativeVault(root) {
    await flushAll();
    try {
      await switchVault(new NativeVault(root));
      notice('보관함 “' + vault.name + '”을(를) 열었습니다. 노트 ' + files.size + '개');
    } catch (e) { notice('폴더를 열지 못했습니다: ' + e.message, 6000); }
  }
  async function useLocalVault() {
    if (vault.kind === 'local') return;
    await flushAll();
    await switchVault(new LocalVault());
  }
  async function switchVault(v) {
    const loaded = await v.load();
    vault = v;
    files = loaded;
    rebuildIndex();
    history.stack = []; history.i = -1;
    current = null;
    settings.recentFiles = settings.recentFiles.filter((p) => files.has(p));
    const last = (settings.lastOpenByVault || {})[vaultKey(vault)];
    const first = last && files.has(last) ? last : recentPaths()[0];
    if (first) open(first); else renderAll();
  }

  // 다른 프로그램에서 고친 파일을 창으로 돌아올 때 반영한다
  let rescanning = false;
  async function rescan() {
    if (vault.kind === 'local' || rescanning) return;
    rescanning = true;
    try {
      const fresh = await vault.load();
      let changed = false;
      for (const [p, f] of fresh) {
        const cur = files.get(p);
        if (!cur) { files.set(p, f); changed = true; }
        else if (!pending.has(p) && cur.content !== f.content) {
          cur.content = f.content; cur.mtime = f.mtime; changed = true;
          if (p === current) setEditorValue(f.content, true);
        }
      }
      for (const [p, f] of Array.from(files)) {
        if (!fresh.has(p) && !pending.has(p) && Date.now() - f.mtime > 3000) {
          files.delete(p); changed = true;
          if (p === current) current = null;
        }
      }
      if (changed) {
        rebuildIndex();
        if (!current) { const n = recentPaths()[0]; if (n) open(n, { push: false }); else renderAll(); }
        else { renderAll(); }
      }
    } catch (e) { /* 폴더가 잠시 없을 수 있다 */ }
    rescanning = false;
  }
  window.addEventListener('focus', rescan);

  async function restoreWelcome() {
    let made = 0;
    for (const [p, c] of Object.entries(window.FL_WELCOME || {})) {
      if (!files.has(p)) { await createFile(p, c); made++; }
    }
    notice(made ? '안내 노트 ' + made + '개를 만들었습니다.' : '안내 노트가 이미 모두 있습니다.');
    navigate('Fluorite에 오신 것을 환영합니다');
  }

  /* 내보내기 */
  function download(name, text, type) {
    if (native) {
      native.saveFile(name, text).then((saved) => { if (saved) notice('저장했습니다: ' + saved); });
      return;
    }
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function htmlDocument() {
    const name = baseName(current);
    const body = sanitize(mdExport.render(files.get(current).content, { resolve }));
    return '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + esc(name) + '</title>\n<meta name="generator" content="Fluorite">\n<style>' + window.FL_EXPORT_CSS + '</style>\n</head>\n<body>\n<main>\n' +
      '<h1 class="fl-title">' + esc(name) + '</h1>\n<article class="markdown-preview">\n' + body + '</article>\n</main>\n</body>\n</html>\n';
  }
  function exportHTML() { download(baseName(current) + '.html', htmlDocument(), 'text/html;charset=utf-8'); }
  function exportMD() { download(baseName(current) + '.md', files.get(current).content, 'text/markdown;charset=utf-8'); }
  function copyHTML() {
    const html = sanitize(mdExport.render(files.get(current).content, { resolve }));
    (navigator.clipboard ? navigator.clipboard.writeText(html) : Promise.reject(new Error('클립보드를 쓸 수 없습니다')))
      .then(() => notice('HTML 을 클립보드에 복사했습니다.'), (e) => notice(e.message));
  }
  function printNote() {
    if (settings.mode !== 'read') setMode('read');
    setTimeout(() => window.print(), 60);
  }

  /* ------------------------------------------------------------------
   * 이벤트
   * ------------------------------------------------------------------ */
  el.src.addEventListener('input', () => {
    if (!current) return;
    const f = files.get(current);
    f.content = el.src.value;
    f.mtime = Date.now();
    paintEditor();
    scheduleSave(current);
    schedulePreview();
    requestAnimationFrame(ensureCaretVisible);
  });
  el.src.addEventListener('scroll', () => { el.src.scrollTop = 0; el.src.scrollLeft = 0; });
  el.src.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // 한글 조합 중에는 건드리지 않는다
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (onEditorEnter()) e.preventDefault();
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onEditorTab(e.shiftKey);
    }
    if (/^(Arrow|Page|Home|End)/.test(e.key)) requestAnimationFrame(ensureCaretVisible);
  });

  el.title.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); el.src.focus(); el.src.setSelectionRange(0, 0); }
    else if (e.key === 'Escape') { el.title.value = baseName(current); el.src.focus(); }
  });
  el.title.addEventListener('blur', commitTitle);
  // 제목은 여러 줄로 감싸 보이지만 줄바꿈은 넣지 않는다
  function sizeTitle() { el.title.style.height = 'auto'; el.title.style.height = el.title.scrollHeight + 'px'; }
  el.title.addEventListener('input', () => {
    if (/\n/.test(el.title.value)) el.title.value = el.title.value.replace(/\n/g, '');
    sizeTitle();
  });

  el.editorPane.addEventListener('scroll', syncFromEditor, { passive: true });
  el.previewPane.addEventListener('scroll', syncFromPreview, { passive: true });

  el.preview.addEventListener('click', (e) => {
    const box = e.target.closest('.task-list-item-checkbox');
    if (box) {
      e.preventDefault();
      const line = +box.dataset.line;
      const lines = files.get(current).content.split('\n');
      const m = LIST_RE.exec(lines[line] || '');
      if (m && m[4]) {
        lines[line] = m[1] + m[2] + m[3] + (/x/i.test(m[4]) ? '[ ]' : '[x]') + m[4].slice(3) + lines[line].slice(m[0].length);
        const next = lines.join('\n');
        if (editorVisible()) {
          // 되돌리기 기록을 남기도록 편집기를 통해 바꾼다
          const v = el.src.value;
          let start = 0; for (let i = 0; i < line; i++) start = v.indexOf('\n', start) + 1;
          let end = v.indexOf('\n', start); if (end < 0) end = v.length;
          const keep = [el.src.selectionStart, el.src.selectionEnd];
          el.src.setSelectionRange(start, end);
          insertText(lines[line]);
          el.src.setSelectionRange(keep[0], keep[1]);
        } else {
          files.get(current).content = next;
          setEditorValue(next);
          scheduleSave(current);
          renderPreview();
        }
        renderStatus();
      }
      return;
    }
    const a = e.target.closest('a');
    if (!a) return;
    if (a.classList.contains('internal-link')) { e.preventDefault(); navigate(a.dataset.href); return; }
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) return;
    e.preventDefault();
    window.open(a.href, '_blank', 'noopener');
  });

  el.tree.addEventListener('click', (e) => {
    const item = e.target.closest('.tree-item');
    if (!item) return;
    if (item.dataset.path) {
      open(item.dataset.path);
      if (isPhone()) { settings.left = false; renderView(); }
    } else if (item.dataset.folder) {
      const f = item.dataset.folder;
      const set = new Set(settings.collapsed);
      set.has(f) ? set.delete(f) : set.add(f);
      settings.collapsed = Array.from(set);
      saveSettings();
      renderTree();
    }
  });
  el.tree.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.tree-item');
    e.preventDefault();
    if (!item) {
      showMenu(e.clientX, e.clientY, [
        { title: '새 노트', icon: 'file-plus', run: () => newNote('') },
        { title: '새 폴더', icon: 'folder-plus', run: () => newFolder('') }
      ]);
      return;
    }
    if (item.dataset.path) {
      const p = item.dataset.path;
      showMenu(e.clientX, e.clientY, [
        { title: '열기', icon: 'file', run: () => open(p) },
        { title: '이름 바꾸기', icon: 'rename', run: () => { open(p); focusTitle(); } },
        { title: '같은 폴더에 새 노트', icon: 'file-plus', run: () => newNote(folderOf(p)) },
        '-',
        { title: '삭제', icon: 'trash', danger: true, run: () => askDelete(p) }
      ]);
    } else {
      const f = item.dataset.folder;
      showMenu(e.clientX, e.clientY, [
        { title: '이 폴더에 새 노트', icon: 'file-plus', run: () => newNote(f) },
        { title: '하위 폴더 만들기', icon: 'folder-plus', run: () => newFolder(f) },
        { title: '폴더 이름 바꾸기', icon: 'rename', run: () => renameFolder(f) },
        '-',
        { title: '폴더 삭제', icon: 'trash', danger: true, run: () => deleteFolder(f) }
      ]);
    }
  });
  function renameFolder(folder) {
    ask('폴더의 새 이름', folder.split('/').pop(), async (name) => {
      name = cleanName(name);
      if (!name) return;
      const parent = folderOf(folder);
      const to = (parent ? parent + '/' : '') + name;
      if (to === folder) return;
      const moving = Array.from(files.keys()).filter((p) => p.startsWith(folder + '/'));
      if (vault.renameFolder) {
        // 데스크톱: 폴더째 옮겨서 그림 등 다른 파일도 함께 간다
        await flushAll();
        try { await vault.renameFolder(folder, to); } catch (e) { notice('폴더 이름을 바꾸지 못했습니다: ' + e.message, 6000); return; }
        for (const p of moving) await renamePath(p, to + p.slice(folder.length), { updateLinks: false, skipDisk: true });
        renderAll();
        return;
      }
      for (const p of moving) await renamePath(p, to + p.slice(folder.length), { updateLinks: false });
      if (vault.removeFolder) await vault.removeFolder(folder);
      renderAll();
    });
  }
  function deleteFolder(folder) {
    const inside = Array.from(files.keys()).filter((p) => p.startsWith(folder + '/'));
    confirmAsk('“' + folder + '” 폴더와 노트 ' + inside.length + '개를 삭제할까요?', '모두 삭제', async () => {
      for (const p of inside) await deletePath(p);
      if (vault.removeFolder) await vault.removeFolder(folder);
      renderAll();
    });
  }

  el.rpane.addEventListener('click', (e) => {
    const o = e.target.closest('.outline-item');
    if (o) { scrollToLine(+o.dataset.line); return; }
    const b = e.target.closest('.backlink');
    if (b) open(b.dataset.path, { line: +b.dataset.line });
  });
  $$('[data-rtab]').forEach((b) => b.addEventListener('click', () => showRight(b.dataset.rtab)));
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cmd]');
    if (c && !c.closest('#menu')) { e.preventDefault(); runCommand(c.dataset.cmd); }
  });
  document.addEventListener('mousedown', (e) => { if (!el.menu.hidden && !e.target.closest('#menu')) hideMenu(); });
  window.addEventListener('blur', hideMenu);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.menu.hidden) { hideMenu(); return; }
    if (modal.cfg) return;
    for (const c of commands) {
      if (c.hotkey && matchHotkey(e, c.hotkey)) {
        if (c.when === hasEditor && document.activeElement !== el.src) {
          if (!hasEditor()) continue;
          el.src.focus({ preventScroll: true });
        }
        if (runCommand(c.id)) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
    }
  }, true);

  // 파일 끌어다 놓기
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) { dragDepth++; el.app.classList.add('is-dragging'); } });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; el.app.classList.remove('is-dragging'); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    dragDepth = 0;
    el.app.classList.remove('is-dragging');
    const list = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
    if (!list.length) return;
    e.preventDefault();
    let last = null;
    for (const f of list) {
      const path = uniquePath('', cleanName(f.name.replace(/\.(md|markdown|txt)$/i, '')) || '가져온 노트');
      last = await createFile(path, await f.text());
    }
    notice('노트 ' + list.length + '개를 가져왔습니다.');
    if (last) open(last);
  });

  window.addEventListener('beforeunload', (e) => {
    if (!pending.size) return;
    if (vault.kind === 'local') { for (const p of pending.keys()) clearTimeout(pending.get(p)); pending.clear(); vault.persist(); return; }
    if (native) {
      // 데스크톱: 남은 내용을 동기식으로 바로 쓴다
      for (const p of pending.keys()) { clearTimeout(pending.get(p)); const f = files.get(p); if (f) native.vault.writeSync(vault.root, p, f.content); }
      pending.clear();
      return;
    }
    flushAll();
    e.preventDefault();
    e.returnValue = '';
  });
  window.addEventListener('resize', () => { clearTimeout(window.__flr); window.__flr = setTimeout(() => { renderPreview(); }, 150); });
  try {
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (!settings.theme) applyTheme(); });
  } catch (e) { /* 오래된 브라우저 */ }

  /* ------------------------------------------------------------------
   * 시작
   * ------------------------------------------------------------------ */
  $$('[data-icon]').forEach((n) => { n.innerHTML = flIcon(n.dataset.icon); });
  $$('[title]').forEach((n) => {
    const cmd = n.dataset.cmd && cmdById.get(n.dataset.cmd);
    if (cmd && cmd.hotkey && !/\(/.test(n.title)) n.title += ' (' + hotkeyLabel(cmd.hotkey).join('+') + ')';
  });
  $$('[data-hk]').forEach((n) => {
    const c = cmdById.get(n.dataset.hk);
    n.innerHTML = c && c.hotkey ? hotkeyLabel(c.hotkey).map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : '';
  });
  const isPhone = () => window.innerWidth <= 640;
  if (isPhone()) settings.left = false;
  applyTheme();

  async function start() {
    if (!native) { await switchVault(vault); return; }
    // 데스크톱: 마지막 보관함 → 없으면 문서\Fluorite 를 만들고 안내 노트를 넣는다
    try {
      const v = await native.vault.initial();
      if (v.created) {
        for (const [p, c] of Object.entries(window.FL_WELCOME || {})) await native.vault.write(v.root, p, c);
        settings.lastOpenByVault = Object.assign({}, settings.lastOpenByVault, { ['native:' + v.root]: 'Fluorite에 오신 것을 환영합니다.md' });
      }
      await switchVault(new NativeVault(v.root));
    } catch (e) {
      notice('보관함을 열지 못했습니다: ' + e.message, 8000);
      renderAll();
    }
  }
  start();

  // 디버그·테스트용
  window.fluorite = { commands, runCommand, open, files: () => files, fuzzy, highlightSource, get current() { return current; } };
})();
