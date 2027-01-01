// 목록 줄 다루기(src/editor/list-lines.js) 순수 함수 시험 – node test/lists.test.js
//   무작위 목록을 들여 · 내어 쓰고 옮긴 뒤, 실제 보기(js/syntax.js)로 그린 목록의 나무 모양이 뜻한 대로인지 견준다
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const md = require('../js/syntax.js').createParser();

(async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'editor', 'list-lines.js'), 'utf8');
  const L = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let n = 0;
  const t = (name, fn) => { const more = fn(); n++; console.log('  ✓ ' + name + (more ? ' – ' + more : '')); };
  const reader = (lines) => (i) => (i >= 0 && i < lines.length ? lines[i] : null);
  const number = (lines, touched) => { const out = lines.slice(); for (const c of L.renumber(out, touched)) out[c.at] = out[c.at].slice(0, c.from) + c.insert + out[c.at].slice(c.to); return out; };
  const lineAt = (s) => s.slice(0, s.indexOf('▮')).split('\n').length - 1;
  const indent = (lines, rows, dir, unit) => { const r = L.shiftItems(reader(lines), rows, dir, unit), out = lines.slice(); for (const [k, v] of r.rows) out[k] = v; return number(out, r.touched); };
  const move = (lines, a, z, dir, unit) => {
    const r = L.moveRows(reader(lines), a, z, dir, unit); if (!r) return null; if (!r.mine) return lines;
    const now = lines.slice(); for (const [k, v] of r.fix) now[k] = v;
    const cut = ([i, j]) => now.slice(i, j + 1), [lo, hi] = dir > 0 ? [r.mine, r.theirs] : [r.theirs, r.mine];
    const out = [].concat(now.slice(0, lo[0]), cut(hi), now.slice(lo[1] + 1, hi[0]), cut(lo), now.slice(hi[1] + 1));
    return number(out, r.touched);
  };
  const tab = (from, to, unit = '\t') => assert.strictEqual(indent(from.replace('▮', '').split('\n'), [lineAt(from)], 1, unit).join('\n'), to, 'Tab ' + JSON.stringify(from));
  const back = (from, to, unit = '\t') => assert.strictEqual(indent(from.replace('▮', '').split('\n'), [lineAt(from)], -1, unit).join('\n'), to, 'Shift+Tab ' + JSON.stringify(from));
  const go = (dir) => (from, to, unit = '\t') => { const a = lineAt(from); assert.strictEqual(move(from.replace('▮', '').split('\n'), a, a, dir, unit).join('\n'), to, (dir > 0 ? 'Alt+↓ ' : 'Alt+↑ ') + JSON.stringify(from)); };
  const up = go(-1), down = go(1);

  t('줄 읽기: 들여쓰기 칸 · 글 자리 · 번호 · 인용 깊이', () => {
    const it = (s) => { const x = L.itemOf(s); return x && [x.depth, x.ind, x.content, x.num, x.delim].join(' '); };
    assert.strictEqual(it('- 가'), '0 0 2  '); assert.strictEqual(it('\t- 가'), '0 4 6  '); assert.strictEqual(it('  12) 가'), '0 2 6 12 )'); assert.strictEqual(it('> > 3. 가'), '2 0 3 3 .');
    assert.strictEqual(it('-'), '0 0 2  '); assert.strictEqual(it('- '), '0 0 2  '); assert.strictEqual(it('-\t가'), '0 0 4  '); assert.strictEqual(it('-가'), null); assert.strictEqual(it('1.5 배'), null); assert.strictEqual(it('**굵게**'), null);
    assert.strictEqual(L.reindent('\t', 4, '\t'), '\t\t'); assert.strictEqual(L.reindent('  ', 2, '\t'), '    '); assert.strictEqual(L.reindent('\t  ', -4, '\t'), '  '); assert.strictEqual(L.reindent('\t', -2, '\t'), '  '); assert.strictEqual(L.reindent('  ', 4, '\t'), '\t  '); assert.strictEqual(L.reindent('\t', 2, '  '), '\t  ');
  });
  t('인용 · 목록 안 블록의 줄 머리: 글이 시작하는 자리', () => {
    for (const [head, text, want] of [['', '    코드', 0], ['- ', '  코드', 2], ['- ', '    코드', 2], ['- ', '코드', 0], ['- ', ' 코드', 1], ['1. ', '   코드', 3], ['- ', '\t코드', 1], ['> ', '> 코드', 2], ['> ', '>코드', 1], ['> ', '>   코드', 2], ['> - ', '>   코드', 4], ['> - ', '> 코드', 2], ['- > ', '  > 코드', 4], ['> > ', '> > 코드', 4], ['> > ', '>> 코드', 3], ['> ', '코드', 0], ['', '', 0], ['> - ', '>', 1]])
      assert.strictEqual(L.leadOf(head, text), want, JSON.stringify([head, text]));
  });
  t('Tab: 바로 앞 형제의 하위로, 번호도 다시', () => {
    tab('- 가\n- 나▮', '- 가\n\t- 나'); tab('- 가\n- 나▮', '- 가\n  - 나', '  '); tab('1. 가\n2. 나▮\n3. 다', '1. 가\n\t1. 나\n2. 다'); tab('1. 가\n2. 나▮\n3. 다', '1. 가\n   1. 나\n2. 다', '  ');
    tab('1. 가\n\t1. 안\n2. 나▮\n3. 다', '1. 가\n\t1. 안\n\t2. 나\n2. 다'); tab('- 가\n  - 안\n- 나▮', '- 가\n  - 안\n  - 나'); tab('> - 가\n> - 나▮', '> - 가\n> \t- 나'); tab('> 1. 가\n> 2. 나▮', '> 1. 가\n> \t\t1. 나'); tab('> - 가\n> \t- 나\n> \t- 다▮', '> - 가\n> \t- 나\n> \t\t- 다');
    tab('- 가\n- 나▮\n\t- 손자\n\t  이어진 글\n- 다', '- 가\n\t- 나\n\t\t- 손자\n\t\t  이어진 글\n- 다');
    tab('100. 가\n101. 나▮', '100. 가\n\t\t1. 나'); tab('100. 가\n101. 나▮', '100. 가\n     1. 나', '  ');
  });
  t('Tab: 더 들어갈 수 없으면 그대로 (깨진 목록 · 코드가 되지 않게)', () => {
    for (const s of ['- 가▮', '- 가\n\t- 나▮', '글\n- 가▮', '- 가\n\n글\n\n- 나▮', '# 제목\n- 가▮', '> - 가\n- 나▮']) tab(s, s.replace('▮', ''));
  });
  t('Shift+Tab: 윗 항목의 다음 형제로', () => {
    back('- 가\n\t- 나▮', '- 가\n- 나'); back('- 가\n  - 나\n    - 다▮', '- 가\n  - 나\n  - 다'); back('1. 가\n\t1. 나▮\n\t2. 다\n2. 라', '1. 가\n2. 나\n\t1. 다\n3. 라');
    back('1. 가\n\t1. 나▮\n\t\t- 손자\n\t2. 다', '1. 가\n2. 나\n\t- 손자\n\t1. 다'); back('- 가▮', '- 가'); back('\t- 가▮', '- 가'); back('- 가\n\t\t\t- 나▮', '- 가\n\t- 나');
  });
  t('여러 줄: 고른 항목들을 함께', () => {
    assert.deepStrictEqual(indent(['1. 가', '2. 나', '3. 다', '4. 라'], [1, 2], 1, '\t'), ['1. 가', '\t1. 나', '\t2. 다', '2. 라']);
    assert.deepStrictEqual(indent(['1. 가', '\t1. 나', '\t2. 다', '2. 라'], [1, 2], -1, '\t'), ['1. 가', '2. 나', '3. 다', '4. 라']);
    assert.deepStrictEqual(indent(['- 가', '\t- 나', '- 다'], [1, 2], 1, '\t'), ['- 가', '\t- 나', '\t- 다']);
  });
  t('Alt+↑↓: 하위 항목까지 통째로, 번호는 차례대로', () => {
    down('1. 가▮\n2. 나\n3. 다', '1. 나\n2. 가\n3. 다'); up('1. 가\n2. 나▮\n3. 다', '1. 나\n2. 가\n3. 다'); down('- 가▮\n\t- 안\n- 나\n\t- 밖', '- 나\n\t- 밖\n- 가\n\t- 안'); up('- 가\n\t- 안\n- 나▮\n\t- 밖', '- 나\n\t- 밖\n- 가\n\t- 안');
    down('- 가▮\n\n- 나\n\n- 다', '- 나\n\n- 가\n\n- 다'); up('- 가\n\n- 나▮', '- 나\n\n- 가'); up('- 가▮', '- 가'); down('- 가▮', '- 가');
    down('- 가\n\t- 나▮\n- 다\n\t- 라', '- 가\n- 다\n\t- 나\n\t- 라'); up('- 영\n- 가\n\t- 나▮', '- 영\n\t- 나\n- 가'); up('- 가\n\t- 나▮\n\t- 다', '- 나\n- 가\n\t- 다'); up('- 가\n\t- 나\n\t\t- 다▮', '- 가\n\t- 다\n\t- 나');
    up('- 가\n  이어진 글\n  - 나▮', '- 나\n- 가\n  이어진 글'); down('- 가\n  - 나▮\n- 다\n  이어진 글', '- 가\n- 다\n  이어진 글\n  - 나'); up('글\n- 가▮', '- 가\n글'); down('> 1. 가▮\n> 2. 나\n글', '> 1. 나\n> 2. 가\n글');
  });
  t('번호: 일부러 띄엄띄엄 쓴 번호와 1. 1. 1. 은 그대로', () => {
    down('3. 가▮\n7. 나\n12. 다', '7. 나\n3. 가\n12. 다'); down('1. 가▮\n1. 나\n1. 다', '1. 나\n1. 가\n1. 다'); tab('1. 가\n1. 나▮\n1. 다', '1. 가\n\t1. 나\n1. 다'); back('1. 가\n\t1. 안\n\t2. 나▮\n1. 다', '1. 가\n\t1. 안\n1. 나\n1. 다');
    tab('3. 가\n7. 나▮\n12. 다', '3. 가\n\t1. 나\n12. 다'); down('5. 가▮\n6. 나', '5. 나\n6. 가'); down('1) 가▮\n2) 나', '1) 나\n2) 가'); down('9. 가▮\n10. 나\n11. 다', '9. 나\n10. 가\n11. 다');
    assert.deepStrictEqual(number(['1. 가', '3. 다'], [{ at: 1, ind: 0, num: 2, gone: true }]), ['1. 가', '2. 다']); assert.deepStrictEqual(number(['3. 가', '12. 다'], [{ at: 1, ind: 0, num: 7, gone: true }]), ['3. 가', '12. 다']);
    assert.deepStrictEqual(number(['가', '2. 나', '3. 다'], [{ at: 0, ind: 0, num: 1, gone: true }]), ['가', '1. 나', '2. 다'], '표시만 지운 첫 항목'); assert.deepStrictEqual(number(['1. 가', '', '3. 다'], [{ at: 1, ind: 0, num: 2, gone: true }]), ['1. 가', '', '2. 다'], '목록을 끝낸 빈 항목');
    assert.deepStrictEqual(number(['1. 가', '2. 나', '2. 나', '3. 다'], [{ at: 1, ind: 0, num: 2 }, { at: 2, ind: -1, num: 2 }]), ['1. 가', '2. 나', '3. 나', '4. 다']);
  });

  /* ---------- 무작위: 나무로 뜻을 정하고 실제로 그린 목록과 견준다 ---------- */
  let seed = 7; const R = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * k); };
  // 그린 HTML → 나무. 한 항목 안의 목록이 여러 개여도(글머리 · 번호가 섞임) 차례대로 이어 붙인다
  const treeOf = (html) => {
    const root = { text: '', kids: [] }, stack = [root];
    for (const m of html.replace(/<input[^>]*>/g, '').matchAll(/<(\/?)(ul|ol|li|pre)\b[^>]*>|<[^>]+>|([^<]+)/g)) {
      if (m[2] === 'pre' && !m[1]) stack[stack.length - 1].text += '[코드]';
      else if (m[2] === 'li' && !m[1]) { const x = { text: '', kids: [] }; stack[stack.length - 1].kids.push(x); stack.push(x); } else if (m[2] === 'li') stack.pop();
      else if (m[3] && m[3].trim()) stack[stack.length - 1].text += m[3].trim().replace(/\s+/g, ' ') + ' ';
    }
    return root;
  };
  const flat = (x) => x.kids.map((k) => [k.text.trim(), flat(k)]);
  const build = (o) => {
    let id = 0; const node = (d) => { const x = { text: '항목' + (++id), kids: [], up: null, more: o.more && !R(3) }; if (d < 3) for (let i = R(d ? 3 : 4); i > 0; i--) { const k = node(d + 1); k.up = x; x.kids.push(k); } return x; };
    const root = { kids: [], up: null }; for (let i = 2 + R(3); i > 0; i--) { const k = node(1); k.up = root; root.kids.push(k); } return root;
  };
  const lay = (root, o) => {        // 나무 → 줄들. 각 마디에 줄 번호(at)를 적는다
    const lines = o.before ? ['앞글', ''] : [];
    const put = (x, ws, k) => { const mark = o.num ? (k + 1) + '. ' : '- '; if (o.loose && x.seen !== undefined) { /* */ } x.at = lines.length; lines.push(ws + mark + x.text); if (x.more) lines.push(ws + ' '.repeat(mark.length) + '딸린글'); if (o.loose) lines.push(''); x.kids.forEach((c, i) => put(c, ws + o.unit, i)); };
    root.kids.forEach((c, i) => put(c, '', i)); if (o.loose) lines.pop(); if (o.after) lines.push('', '뒷글');
    return o.quote ? lines.map((l) => (l ? '> ' + l : '>')) : lines;
  };
  const want = (x) => x.kids.map((k) => [k.text + (k.more ? ' 딸린글' : ''), want(k)]);
  const all = (x) => x.kids.flatMap((k) => [k].concat(all(k)));
  const ACT = {
    tab(x) { const s = x.up.kids, i = s.indexOf(x); if (!i) return; s.splice(i, 1); s[i - 1].kids.push(x); x.up = s[i - 1]; },
    back(x) { const q = x.up, g = q.up; if (!g) return; const i = q.kids.indexOf(x), rest = q.kids.splice(i).slice(1); g.kids.splice(g.kids.indexOf(q) + 1, 0, x); x.up = g; for (const r of rest) { r.up = x; x.kids.push(r); } },
    up(x) { const q = x.up, s = q.kids, i = s.indexOf(x); if (i) { s.splice(i, 1); s.splice(i - 1, 0, x); return; } const g = q.up; if (!g) return 'edge'; s.shift(); const k = g.kids.indexOf(q); if (k) { x.up = g.kids[k - 1]; x.up.kids.push(x); } else { x.up = g; g.kids.unshift(x); } },
    down(x, root) { const q = x.up, s = q.kids, i = s.indexOf(x); if (i < s.length - 1) { s.splice(i, 1); s.splice(i + 1, 0, x); return; } const mine = [x].concat(all(x)), list = all(root), next = list[list.indexOf(mine[mine.length - 1]) + 1]; if (!next) return 'edge'; s.pop(); x.up = next; next.kids.unshift(x); }
  };
  t('무작위 목록 12,000개: 들여 · 내어 쓰고 옮긴 모양이 그린 목록과 같음', () => {
    let changed = 0;
    for (let i = 0; i < 12000; i++) {
      const num = !!R(2), o = { num, unit: num ? ['\t', '    ', '   '][R(3)] : ['\t', '  ', '    ', '   '][R(4)], quote: false, before: !R(2), after: !R(2), loose: !R(4), more: !R(3) };
      o.quote = (!num || o.unit !== '\t') && !R(4);            // “> ” 뒤의 탭은 두 칸뿐이라 번호 목록의 한 단계가 되지 않는다
      const root = build(o), lines = lay(root, o), list = all(root), x = list[R(list.length)], act = Object.keys(ACT)[R(4)], unit = ['\t', '  ', '    '][R(3)];
      const pick = lines.slice(); assert.deepStrictEqual(flat(treeOf(md.render(lines.join('\n')))), want(root), '시험의 바탕');
      const out = act === 'tab' || act === 'back' ? indent(lines, [x.at], act === 'tab' ? 1 : -1, unit) : move(lines, x.at, x.at, act === 'up' ? -1 : 1, unit);
      const edge = ACT[act](x, root) === 'edge';
      const say = act + ' ' + x.text + ' ' + JSON.stringify(o) + '\n' + pick.join('\n') + '\n→\n' + out.join('\n');
      // 목록 맨 끝에서 더 아래로(맨 앞에서 더 위로)는 보통 줄처럼 한 줄씩 목록 밖으로 나간다 – 글이 그대로 남아 있는지만 본다
      if (edge && (act === 'up' ? o.before : o.after)) { assert.deepStrictEqual(out.slice().sort(), lines.slice().sort(), say); continue; }
      assert.deepStrictEqual(flat(treeOf(md.render(out.join('\n')))), want(root), say);
      if (out.join('\n') !== lines.join('\n')) changed++;
      if (o.num) { const nums = (y) => { y.kids.forEach((k, j) => { const row = out.find((l) => new RegExp('\\. ' + k.text + '$').test(l)); assert.strictEqual(+/(\d+)\./.exec(row)[1], j + 1, '번호 ' + k.text + '\n' + say); nums(k); }); }; nums(root); }
    }
    return '바뀐 것 ' + changed + '개';
  });
  console.log('\n목록 줄 시험 ' + n + '묶음 통과');
})().catch((e) => { console.error(e); process.exit(1); });
