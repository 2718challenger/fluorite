// 줄 안 서식 켜고 끄기(src/editor/inline-mark.js) 순수 함수 시험 – node test/inline.test.js
//   ▮ 는 커서, « » 는 고른 글
const assert = require('assert');
const path = require('path');
const fs = require('fs');

(async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'editor', 'inline-mark.js'), 'utf8');
  const I = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let n = 0;
  const t = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };
  const read = (s) => { if (s.includes('▮')) { const p = s.indexOf('▮'); return [s.replace('▮', ''), p, p]; } return [s.replace(/[«»]/g, ''), s.indexOf('«'), s.indexOf('»') - 1]; };
  const show = (s, a, z) => (a === z ? s.slice(0, a) + '▮' + s.slice(a) : s.slice(0, a) + '«' + s.slice(a, z) + '»' + s.slice(z));
  const run = (s, open, close, o) => { const [text, a, z] = read(s), r = I.toggleInline(text, a, z, open, close, o); return r ? show(text.slice(0, r.from) + r.insert + text.slice(r.to), ...r.sel) : null; };
  const is = (from, open, to, close, o) => assert.strictEqual(run(from, open, close, Object.assign({ expand: true }, o)), to, from + '  ' + open);

  t('커서만: 빈 짝 넣기 · 지우기, 낱말 감싸기', () => {
    is('▮', '**', '**▮**'); is('**▮**', '**', '▮');
    is('앞 글▮', '**', '앞 글**▮**'); is('앞 ▮ 뒤', '*', '앞 *▮* 뒤');
    is('가나▮다라 끝', '**', '**가나▮다라** 끝'); is('앞 wo▮rd', '==', '앞 ==wo▮rd==');
    assert.strictEqual(run('가나▮다라', '$'), '가나$▮$다라', '수식은 낱말을 감싸지 않음');
    is('**▮**', '*', '***▮***'); is('***▮***', '**', '*▮*'); is('***▮***', '*', '**▮**'); is('*▮*', '**', '***▮***');
    is('=={red}▮==', '=={red}', '▮', '=='); is('{{▮}}', '{{', '▮', '}}'); is('`▮`', '`', '▮');
  });
  t('쓰다가 같은 단축키로 나가고 들어오기', () => {
    is('앞 **굵게▮** 뒤', '**', '앞 **굵게**▮ 뒤'); is('앞 **굵게**▮ 뒤', '**', '앞 **굵게▮** 뒤'); is('앞 ▮**굵게** 뒤', '**', '앞 **▮굵게** 뒤');
    is('$x+1▮$', '$', '$x+1$▮'); is('[[노트▮]]', '[[', '[[노트]]▮', ']]'); is('`코드▮`', '`', '`코드`▮'); is('==형광▮==', '==', '==형광==▮');
    is('***둘▮***', '**', '***둘**▮*'); is('***둘▮***', '*', '***둘*▮**');
  });
  t('서식 안에서 누르면 벗김', () => {
    is('앞 **굵▮게** 뒤', '**', '앞 굵▮게 뒤'); is('앞 *기▮울* 뒤', '*', '앞 기▮울 뒤'); is('앞 ==형▮광== 뒤', '==', '앞 형▮광 뒤');
    is('앞 `코▮드` 뒤', '`', '앞 코▮드 뒤'); is('앞 {{Ct▮rl}} 뒤', '{{', '앞 Ct▮rl 뒤', '}}'); is('~~취▮소~~', '~~', '취▮소'); is('H~2▮3~O', '~', 'H2▮3O');
    is('***둘▮다***', '**', '*둘▮다*'); is('***둘▮다***', '*', '**둘▮다**'); is('**가 *나▮다* 라**', '*', '**가 나▮다 라**'); is('**가 *나▮다* 라**', '**', '가 *나▮다* 라');
  });
  t('고른 글: 켜기 · 끄기 · 공백은 밖에', () => {
    is('앞 «고른 글» 뒤', '**', '앞 **«고른 글»** 뒤'); is('앞 **«고른 글»** 뒤', '**', '앞 «고른 글» 뒤'); is('앞 «**고른 글**» 뒤', '**', '앞 «고른 글» 뒤');
    is('앞« 고른 글 »뒤', '**', '앞 **«고른 글»** 뒤'); is('앞 «글 »', '*', '앞 *«글»* ');
    assert.strictEqual(run('앞«  »뒤', '**'), null, '공백뿐이면 아무 일도 하지 않음');
    is('++«밑줄»++', '~~', '++~~«밑줄»~~++');
  });
  t('굵은 글의 일부만 고르면 그 부분만', () => {
    is('**가나 «다라» 마바**', '**', '**가나** «다라» **마바**'); is('**«가나» 다라**', '**', '«가나» **다라**'); is('**가나 «다라»**', '**', '**가나** «다라»');
    is('**가«나»다**', '**', '**가**«나»**다**');
  });
  t('걸치거나 맞닿은 같은 서식은 하나로', () => {
    is('«가 **나** 다»', '**', '**«가 나 다»**'); is('가 **나 «다** 라»', '**', '가 **나 «다 라»**'); is('**가**«나»', '**', '**가«나»**'); is('«**가** **나**»', '**', '«가 나»');
    is('«가 *나* 다»', '**', '**«가 *나* 다»**');
  });
  t('형광펜 색: 다른 색이면 바꾸고, 같은 색이면 벗김', () => {
    is('앞 =={red}«글»== 뒤', '=={blue}', '앞 =={blue}«글»== 뒤', '=='); is('앞 =={red}글▮자== 뒤', '=={blue}', '앞 =={blue}글▮자== 뒤', '=='); is('앞 =={blue}«글»== 뒤', '=={blue}', '앞 «글» 뒤', '==');
    is('앞 =={red}«글»== 뒤', '==', '앞 ==«글»== 뒤'); is('앞 ==«글»== 뒤', '=={red}', '앞 =={red}«글»== 뒤', '==');
    is('=={red}가 «나» 다==', '==', '=={red}가== ==«나»== =={red}다==');
  });
  t('코드 · 수식 안의 기호와 \\ 로 죽인 기호는 표시가 아니다', () => {
    is('`a**b` 가▮나 `c**d`', '**', '`a**b` **가▮나** `c**d`'); is('$a*b$ 가▮나 $c*d$', '*', '$a*b$ *가▮나* $c*d$'); is('\\*가 나▮다 라\\*', '*', '\\*가 *나▮다* 라\\*');
    is('2 * 3 ▮ * 4', '*', '2 * 3 *▮* * 4'); is('$5 와 가▮나 $6', '**', '$5 와 **가▮나** $6');
  });
  t('여러 줄을 한꺼번에: 이미 걸린 줄은 그대로', () => {
    assert.strictEqual(I.inlineMarked('**가**', 2, 3, '**'), true); assert.strictEqual(I.inlineMarked('**가** 나', 0, 7, '**'), false); assert.strictEqual(I.inlineMarked('   ', 0, 3, '**'), null);
    is('«**가**»', '**', '**«가»**', undefined, { on: true }); is('«가»', '**', '«가»', undefined, { on: false });
  });
  t('아무 데서나 눌러도 글자와 고른 글을 잃지 않는다 (무작위 2만 번)', () => {
    let x = 12345; const rnd = (k) => { x = (x * 1103515245 + 12345) % 2147483648; return x % k; };
    const bits = ['가', '나다', ' ', 'ab', '**', '*', '==', '`', '$', '~~', '^', '\\', '[[', ']]', '{', '}', '%%', '글 '];
    const bare = (s) => s.replace(/[*=`$~^%{}[\]\\]|red/g, '');
    for (let i = 0; i < 20000; i++) {
      let s = ''; for (let k = 1 + rnd(9); k > 0; k--) s += bits[rnd(bits.length)];
      let a = rnd(s.length + 1), z = rnd(3) ? a : rnd(s.length + 1); if (a > z) [a, z] = [z, a];
      const [open, close] = [['**'], ['*'], ['=='], ['=={red}', '=='], ['`'], ['$'], ['~~'], ['^'], ['%%'], ['[[', ']]'], ['{{', '}}']][rnd(11)];
      const r = I.toggleInline(s, a, z, open, close, { expand: !rnd(2) }); if (!r) continue;
      const out = s.slice(0, r.from) + r.insert + s.slice(r.to);
      assert.ok(r.from <= r.to && r.sel[0] <= r.sel[1] && r.sel[0] >= 0 && r.sel[1] <= out.length, '자리: ' + JSON.stringify([s, a, z, open, r]));
      assert.strictEqual(bare(out), bare(s), '글자: ' + JSON.stringify([s, a, z, open, out]));
      if (a !== z) assert.strictEqual(bare(out.slice(r.sel[0], r.sel[1])), bare(s.slice(a, z).trim()), '고른 글: ' + JSON.stringify([s, a, z, open, out, r.sel]));
    }
  });
  console.log('줄 안 서식 시험 ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
