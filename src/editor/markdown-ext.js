// Fluorite 문법을 Lezer 마크다운 파서(CodeMirror 편집기)에 알려 주는 확장.
// 규칙은 js/syntax.js (markdown-it, 읽기 보기용)와 같게 맞춘다.
import { tags as t } from '@lezer/highlight';
import { parser as baseParser, Strikethrough } from '@lezer/markdown';

const ws = (s) => /\s|^$/.test(s);

// == 형광펜 ==, ++ 밑줄 ++  – 한국어 조사를 고려한 단순 규칙 (안쪽이 공백이 아니면 열고/닫음)
function pairDelim(name, code) {
  const delim = { resolve: name, mark: name + 'Mark' };
  return {
    name,
    parse(cx, next, pos) {
      if (next != code || cx.char(pos + 1) != code || cx.char(pos + 2) == code) return -1;
      const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3);
      return cx.addDelimiter(delim, pos, pos + 2, !ws(after), !ws(before));
    },
    after: 'Emphasis'
  };
}

// 현재 인라인 영역에서 pos 부터 줄 끝까지
function restOfLine(cx, pos) {
  const rest = cx.slice(pos, cx.end);
  const nl = rest.indexOf('\n');
  return nl < 0 ? rest : rest.slice(0, nl);
}

const mark = (cx, from, to) => cx.elt('FlMark', from, to);

// 한중일 글자 옆의 **강조** · ~~취소선~~ – js/syntax.js 의 cjkFlanking 과 같은 규칙
//   (`**"인용"**은`, `**$x$**의` 처럼 닫는 기호 앞이 문장부호이고 뒤에 조사가 붙어도 닫힌다. _ 는 그대로)
const CJK = /[\u1100-\u11FF\u2E80-\u2FDF\u3040-\u30FF\u3100-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFF00-\uFFEF]/;
let Punct = /[!"#$%&'()*+,\-.\/:;<=>?@\[\\\]^_`{|}~\xA1\u2010-\u2027]/;
try { Punct = new RegExp('[\\p{S}|\\p{P}]', 'u'); } catch (e) { /* 옛 브라우저 */ }
function cjkFriendly(name, orig, under) {
  return {
    name,
    parse(cx, next, start) {
      const r = orig(cx, next, start);
      if (r < 0) return r;
      const d = cx.parts[cx.parts.length - 1];
      if (!d || d.from !== start || d.side == null) return r;
      const before = cx.slice(start - 1, start), after = cx.slice(d.to, d.to + 1);
      if (!CJK.test(before) && !CJK.test(after)) return r;
      const pB = Punct.test(before), pA = Punct.test(after), sB = /\s|^$/.test(before), sA = /\s|^$/.test(after);
      const left = !sA && (!pA || sB || pB || CJK.test(before));
      const right = !sB && (!pB || sA || pA || CJK.test(after));
      const isUnder = under && next == 95;
      const open = left && (!isUnder || !right || pB), close = right && (!isUnder || !left || pA);
      d.side = (open ? 1 : 0) | (close ? 2 : 0);
      return r;
    }
  };
}
const inlineOf = (name) => baseParser.inlineParsers[baseParser.inlineNames.indexOf(name)];

export const FluoriteMarkdown = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': t.special(t.content) } },
    { name: 'HighlightMark', style: t.processingInstruction },
    { name: 'Underline' },
    { name: 'UnderlineMark', style: t.processingInstruction },
    { name: 'FlMark', style: t.processingInstruction },
    { name: 'WikiLink', style: t.link },
    { name: 'WikiTarget' },
    { name: 'Embed', style: t.link },
    { name: 'Ruby' }, { name: 'RubyBase' }, { name: 'RubyText' },
    { name: 'Kbd' },
    { name: 'Superscript' }, { name: 'Subscript' },
    { name: 'SuperscriptMark', style: t.processingInstruction }, { name: 'SubscriptMark', style: t.processingInstruction },
    { name: 'Unicode', style: t.escape },
    { name: 'Tag', style: t.labelName },
    { name: 'BlockId', style: t.meta },
    { name: 'FlComment', style: t.comment },
    { name: 'FlCommentBlock', block: true, style: t.comment },
    { name: 'InlineMath' }, { name: 'DisplayMath' },
    { name: 'MathBlock', block: true },
    { name: 'MathText' },
    { name: 'FootnoteRef', style: t.link },
    { name: 'FootnoteLabel', style: t.labelName },
    { name: 'Frontmatter', block: true, style: t.meta }
  ],
  parseInline: [
    cjkFriendly('Emphasis', inlineOf('Emphasis'), true),
    cjkFriendly('Strikethrough', Strikethrough.parseInline[0].parse, false),
    {
      // 각주 [^1] (줄 맨 앞에서 : 가 붙으면 정의 [^1]: …)
      name: 'Footnote',
      before: 'Link',
      parse(cx, next, pos) {
        if (next != 91 || cx.char(pos + 1) != 94) return -1;
        const m = /^\[\^([^\]\s]+)\]/.exec(cx.slice(pos, cx.end));
        if (!m) return -1;
        const end = pos + m[0].length;
        if (cx.char(end) == 40) return -1;                   // [^위^](주소) 는 위첨자를 품은 링크
        const def = cx.char(end) == 58 && (pos == cx.offset || cx.slice(pos - 1, pos) === '\n');
        return cx.addElement(cx.elt(def ? 'FootnoteLabel' : 'FootnoteRef', pos, end));
      }
    },
    pairDelim('Highlight', 61 /* = */),
    pairDelim('Underline', 43 /* + */),
    {
      name: 'Embed',
      before: 'Image',
      parse(cx, next, pos) {
        if (next != 33 || cx.char(pos + 1) != 91 || cx.char(pos + 2) != 91) return -1;
        const m = /^!\[\[([^\[\]\n]+?)\]\]/.exec(cx.slice(pos, cx.end));
        if (!m || !m[1].trim()) return -1;
        const end = pos + m[0].length;
        return cx.addElement(cx.elt('Embed', pos, end, [mark(cx, pos, pos + 3), cx.elt('WikiTarget', pos + 3, end - 2), mark(cx, end - 2, end)]));
      }
    },
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next != 91 || cx.char(pos + 1) != 91) return -1;
        const prev = cx.char(pos - 1);
        if (prev == 91 || prev == 33) return -1;
        const m = /^\[\[([^\[\]\n]+?)\]\]/.exec(cx.slice(pos, cx.end));
        if (!m || !m[1].trim()) return -1;
        const end = pos + m[0].length;
        return cx.addElement(cx.elt('WikiLink', pos, end, [mark(cx, pos, pos + 2), cx.elt('WikiTarget', pos + 2, end - 2), mark(cx, end - 2, end)]));
      }
    },
    {
      name: 'Kbd',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next != 123 || cx.char(pos + 1) != 123) return -1;
        const m = /^\{\{([^{}\n]+)\}\}/.exec(cx.slice(pos, cx.end));
        if (!m || !m[1].trim()) return -1;
        const end = pos + m[0].length;
        return cx.addElement(cx.elt('Kbd', pos, end, [mark(cx, pos, pos + 2), mark(cx, end - 2, end)]));
      }
    },
    {
      name: 'Ruby',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next != 123 || cx.char(pos + 1) == 123) return -1;
        const m = /^\{((?:==\{[^{}\s]{1,20}\}|\$[^$\n]+\$|`[^`\n]+`|[^{}|\n])+)\|((?:==\{[^{}\s]{1,20}\}|\$[^$\n]+\$|`[^`\n]+`|[^{}\n])+)\}/.exec(cx.slice(pos, cx.end));
        if (!m || !m[1].trim() || !rubyOk(m[2])) return -1;
        const end = pos + m[0].length, bar = pos + 1 + m[1].length;
        return cx.addElement(cx.elt('Ruby', pos, end, [
          mark(cx, pos, pos + 1), cx.elt('RubyBase', pos + 1, bar), mark(cx, bar, bar + 1),
          cx.elt('RubyText', bar + 1, end - 1), mark(cx, end - 1, end)
        ]));
      }
    },
    {
      name: 'BlockId',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next != 94 || (pos > cx.offset && !/[ \t]/.test(cx.slice(pos - 1, pos)))) return -1;
        const m = /^\^([A-Za-z0-9-]+)[ \t]*$/.exec(restOfLine(cx, pos));
        if (!m) return -1;
        return cx.addElement(cx.elt('BlockId', pos, pos + 1 + m[1].length));
      }
    },
    script('Superscript', 94 /* ^ */),
    script('Subscript', 126 /* ~ */),
    {
      name: 'Tag',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next != 35) return -1;
        // 공백·줄 처음 뒤, 또는 그 뒤의 서식 기호·여는 괄호 뒤 (**#태그**) – js/syntax.js 의 tagStart
        let i = pos - 1;
        while (i >= cx.offset && /[*_=+~^(（「『"'“‘]/.test(cx.slice(i, i + 1))) i--;
        if (i >= cx.offset && !/\s/.test(cx.slice(i, i + 1)) && !(i < pos - 1 && CJK.test(cx.slice(i, i + 1)))) return -1;
        const m = /^#([\p{L}\p{N}_\/-]+)/u.exec(cx.slice(pos, cx.end));
        if (!m || /^\d+$/.test(m[1])) return -1;
        return cx.addElement(cx.elt('Tag', pos, pos + m[0].length));
      }
    },
    {
      name: 'FlComment',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next != 37 || cx.char(pos + 1) != 37) return -1;
        const close = cx.slice(pos + 2, cx.end).indexOf('%%');
        if (close < 0) return -1;
        const end = pos + 2 + close + 2;
        return cx.addElement(cx.elt('FlComment', pos, end, [mark(cx, pos, pos + 2), mark(cx, end - 2, end)]));
      }
    },
    {
      name: 'Math',
      before: 'InlineCode',
      parse(cx, next, pos) {
        if (next != 36) return -1;
        const text = cx.slice(pos, cx.end);
        if (text[1] === '$') {
          const close = text.indexOf('$$', 2);
          if (close < 0 || !text.slice(2, close).trim()) return -1;
          const end = pos + close + 2;
          return cx.addElement(cx.elt('DisplayMath', pos, end, [mark(cx, pos, pos + 2), cx.elt('MathText', pos + 2, end - 2), mark(cx, end - 2, end)]));
        }
        if (!text[1] || /[\s$]/.test(text[1])) return -1;
        for (let i = 1; i < text.length; i++) {
          const c = text[i];
          if (c === '\\') { i++; continue; }
          if (c === '$') {
            if (/\s/.test(text[i - 1]) || /[0-9]/.test(text[i + 1] || '')) return -1;
            const end = pos + i + 1;
            return cx.addElement(cx.elt('InlineMath', pos, end, [mark(cx, pos, pos + 1), cx.elt('MathText', pos + 1, end - 1), mark(cx, end - 1, end)]));
          }
        }
        return -1;
      }
    },
    {
      name: 'Unicode',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next == 92 && cx.char(pos + 1) == 117 && cx.char(pos + 2) == 123) {      // \u{…}
          const m = /^\\u\{[0-9A-Fa-f]{1,6}(?:[ ,]+[0-9A-Fa-f]{1,6})*\}/.exec(cx.slice(pos, cx.end));
          return m ? cx.addElement(cx.elt('Unicode', pos, pos + m[0].length)) : -1;
        }
        if (next == 92 && cx.char(pos + 1) == 85 && cx.char(pos + 2) == 43) {     // \U+XXXX (글자 그대로)
          const m = /^\\U\+[0-9A-Fa-f]{4,6}(?![0-9A-Za-z])/.exec(cx.slice(pos, cx.end));
          return m ? cx.addElement(cx.elt('Unicode', pos, pos + m[0].length)) : -1;
        }
        if (next != 85 || cx.char(pos + 1) != 43) return -1;                       // U+XXXX
        if (pos > cx.offset && /[0-9A-Za-z_\\]/.test(cx.slice(pos - 1, pos))) return -1;
        const m = /^U\+[0-9A-Fa-f]{4,6}(?![0-9A-Za-z])/.exec(cx.slice(pos, cx.end));
        return m ? cx.addElement(cx.elt('Unicode', pos, pos + m[0].length)) : -1;
      }
    }
  ],
  parseBlock: [
    frontmatterBlock(),
    fencedBlock('MathBlock', '$$'),
    fencedBlock('FlCommentBlock', '%%'),
    { name: 'HTMLBlock', parse: htmlBlock }
  ]
};

// 루비 읽기 부분: 위 읽기들 [|| 아래 읽기들] – 빈 칸은 || 한 번만 (js/syntax.js 의 rubyParts 와 같게)
function rubyOk(text) {
  const parts = text.split(/\|(?![^$]*\$)/).map((x) => x.trim());
  const gap = parts.indexOf('');
  if (gap < 0) return true;
  const rest = parts.slice(gap + 1);
  return rest.length > 0 && rest.every((x) => x) && parts.slice(0, gap).every((x) => x);
}
// $수식$ · `코드` · [[링크]] 를 건너뛴 끝 (아니면 i) – js/syntax.js 의 skipSpan
function skipSpan(text, i) {
  const c = text[i];
  let close;
  if (c === '$' && text[i + 1] !== '$' && !/\s/.test(text[i + 1] || ' ')) close = text.indexOf('$', i + 1);
  else if (c === '`') close = text.indexOf('`', i + 1);
  else if (c === '[' && text[i + 1] === '[') { close = text.indexOf(']]', i + 2); if (close >= 0) close++; }
  else return i;
  if (close < 0 || text.slice(i, close).includes('\n')) return i;
  return close;
}
// ^위첨자^, ~아래첨자~  – 안에 공백이 없을 때만
function script(name, code) {
  // 여는 기호에서 닫는 자리를 찾아 두고 (cx 마다), 닫는 자리에 오면 닫는 구분자를 놓는다 → 안쪽은 다른 규칙이 읽는다
  const delim = { resolve: name, mark: name + 'Mark' };
  const closes = new WeakMap();
  return {
    name,
    after: 'Emphasis',
    parse(cx, next, pos) {
      if (next != code) return -1;
      const set = closes.get(cx);
      if (set && set.has(pos)) { set.delete(pos); return cx.addDelimiter(delim, pos, pos + 1, false, true); }
      if (code == 126 && (cx.char(pos + 1) == 126 || cx.char(pos - 1) == 126)) return -1;
      const text = cx.slice(pos, cx.end);
      for (let i = 1; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c == 92) { i++; continue; }
        if (c == code) {
          if (i == 1 || (code == 126 && text.charCodeAt(i + 1) == 126)) return -1;
          if (!closes.has(cx)) closes.set(cx, new Set());
          closes.get(cx).add(pos + i);
          return cx.addDelimiter(delim, pos, pos + 1, true, false);
        }
        const sk = skipSpan(text, i);
        if (sk > i) { i = sk; continue; }
        if (c == 32 || c == 9 || c == 10) return -1;
      }
      return -1;
    }
  };
}

// 맨 앞의 YAML 속성 (---\n키: 값\n---) – js/syntax.js 의 scanFrontmatter 와 같은 규칙
const FM_KEY = /^([^\s#:\-][^:]*):(?:[ \t]+(.*?))?[ \t]*$/;
const FM_OK = /^(?:[ \t]*|[ \t]*#.*|[^\s#:\-][^:]*:(?:[ \t].*)?|[ \t]*-(?:[ \t].*)?|[ \t]+\S.*)$/;
/** 닫는 --- 줄 번호(0부터) 또는 -1 */
export function frontmatterEnd(src) {
  if (src.slice(0, 3) !== '---') return -1;
  const lines = src.split('\n');
  if (!/^---[ \t]*$/.test(lines[0])) return -1;
  for (let i = 1; i < lines.length && i < 500; i++) {
    if (/^(---|\.\.\.)[ \t]*$/.test(lines[i])) {
      const body = lines.slice(1, i);
      return body.some((x) => !/^\s/.test(x) && FM_KEY.test(x)) && body.every((x) => FM_OK.test(x)) ? i : -1;
    }
    if (!FM_OK.test(lines[i])) return -1;
  }
  return -1;
}
function frontmatterBlock() {
  return {
  name: 'Frontmatter',
  before: 'HorizontalRule',
  parse(cx, line) {
    if (cx.lineStart !== 0 || line.text.slice(0, 3) !== '---' || cx.parentType().name !== 'Document') return false;
    const src = cx.input.read(0, Math.min(cx.input.length, 40000));
    const endLine = frontmatterEnd(src);
    if (endLine < 0) return false;
    const lines = src.split('\n');
    let end = 0;
    for (let i = 0; i <= endLine; i++) end += lines[i].length + 1;
    for (let i = 0; i <= endLine; i++) cx.nextLine();
    cx.addElement(cx.elt('Frontmatter', 0, end - 1));
    return true;
  }
  };
}

// HTML 블록 – @lezer/markdown 의 것과 같되, 인용 · 콜아웃 안에서는 “>” 만 있는 줄도 빈 줄이므로 거기서 끝낸다
//  (그것은 줄 전체가 비었는지를 보아, <br> 이나 <details> 하나 뒤의 콜아웃이 통째로 HTML 이 되었다)
const HTML_BLOCKS = [
  [/^<(?:script|pre|style|textarea)(?:\s|>|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^<!--/, /-->/, 'CommentBlock'], [/^<\?/, /\?>/, 'ProcessingInstructionBlock'], [/^<![A-Z]/, />/], [/^<!\[CDATA\[/, /\]\]>/],
  [/^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i],
  [/^(?:<\/[a-z][\w-]*\s*>|<[a-z][\w-]*(\s+[a-z:_][\w-.]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>)\s*$/i]
];
function htmlBlock(cx, line) {
  if (line.next !== 60) return false;
  const rest = () => line.text.slice(line.pos), kind = HTML_BLOCKS.find(([open]) => open.test(rest())); if (!kind) return false;
  const from = cx.lineStart + line.pos, shut = kind[1], over = () => (shut ? shut.test(rest()) : !rest().trim()), marks = [];
  let inside = true;
  while (!over() && cx.nextLine()) {
    if (line.depth < cx.depth) { inside = false; break; }
    marks.push(...line.markers);
  }
  if (shut && inside) cx.nextLine();
  cx.addElement(cx.elt(kind[2] || 'HTMLBlock', from, cx.prevLineEnd(), marks));
  return true;
}

// $$ … $$ / %% … %% 처럼 같은 기호로 열고 닫는 여러 줄 블록
function fencedBlock(name, fence) {
  const code = fence.charCodeAt(0);
  const closeRe = new RegExp(fence.replace(/\$/g, '\\$') + '[ \\t]*$');
  return {
    name,
    before: 'FencedCode',
    parse(cx, line) {
      if (line.next != code || line.text.charCodeAt(line.pos + 1) != code || line.indent - line.baseIndent >= 4) return false;
      const from = cx.lineStart + line.pos;
      const first = line.text.slice(line.pos + 2), marks = [];          // marks: 인용 · 콜아웃 안이면 줄마다의 >
      if (first.includes(fence)) {
        if (!closeRe.test(first) || !first.replace(closeRe, '').trim()) return false;
        cx.nextLine();
      } else {
        let closed = false;
        while (cx.nextLine() && line.depth >= cx.depth) {
          const rest = line.text.slice(line.pos);
          marks.push(...line.markers);
          // $$ 블록은 “$$.” · “$$ 뒤 글” 처럼 $$ 로 시작하는 줄에서도 닫힌다
          if (closeRe.test(rest) || (code == 36 && rest.startsWith(fence))) { cx.nextLine(); closed = true; break; }
        }
        void closed;
      }
      cx.addElement(cx.elt(name, from, cx.prevLineEnd(), marks));
      return true;
    },
    // 바로 위 문단을 끊는다 (“첫 줄\n$$” 의 $$ 가 문단의 일부가 되면 닫는 $$ 가 새 블록을 열어 아래 글이 모두 수식이 된다)
    endLeaf(cx, line) {
      return line.next == code && line.text.charCodeAt(line.pos + 1) == code && line.indent - line.baseIndent < 4;
    }
  };
}
