// CommonMark 0.31.2 공식 명세 예제 전체(652개)로 Fluorite 파서를 검사한다.
//  1) 확장을 모두 끈 순수 모드 → 652/652 통과해야 한다.
//  2) 확장을 켠 기본 모드 → 달라지는 예제는 확장 문법 기호(==, ++, ~~, [[ ]], {|}, [ ])가
//     들어 있는 예제뿐이어야 한다. (U+XXXX, \u{…}, #태그, $수식$, %%주석%%, ^첨자^ 등 포함)
'use strict';
const spec = require('commonmark-spec');
const { createParser } = require('../js/syntax.js');

// 명세 파일은 탭을 → 로 표기한다. 빈 줄 차이는 공식 테스트처럼 무시한다.
const tab = (s) => s.replace(/→/g, '\t');
const norm = (s) => s.replace(/>\n+</g, '><').trim();

function run(md) {
  const failed = [];
  for (const t of spec.tests) {
    if (norm(md.render(tab(t.markdown))) !== norm(tab(t.html))) failed.push(t);
  }
  return failed;
}

const off = Object.fromEntries(['highlight', 'strike', 'wikilink', 'tasklist', 'underline', 'ruby', 'unicode', 'scripts', 'callouts', 'comments', 'tags', 'embeds', 'math', 'footnotes', 'tables', 'frontmatter'].map((k) => [k, false]));
const pure = run(createParser(off));
console.log(`[순수 CommonMark] ${spec.tests.length - pure.length}/${spec.tests.length} 통과`);
pure.forEach((t) => console.log(`  ✗ #${t.number} ${t.section}: ${JSON.stringify(t.markdown)}`));

const ext = run(createParser());
const usesExt = (md) => /==|\+\+|~~|\[\[|\{[^}\n]*\|[^}\n]*\}|\[[ xX]\]|U\+[0-9A-Fa-f]{4}|\\u\{|(?:^|\s)#[\p{L}_]|\$|%%|\{\{|\^[^\s^]+\^|(?<!~)~[^\s~]+~(?!~)/u.test(md);
const unexpected = ext.filter((t) => !usesExt(t.markdown));
console.log(`[확장 켬]        ${spec.tests.length - ext.length}/${spec.tests.length} 동일, ` +
  `다른 예제 ${ext.length}개 (모두 확장 기호 포함: ${unexpected.length === 0 ? '예' : '아니오'})`);
ext.forEach((t) => console.log(`  · #${t.number} ${t.section}: ${JSON.stringify(t.markdown)}`));

if (pure.length || unexpected.length) process.exit(1);
