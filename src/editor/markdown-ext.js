// Fluorite 문법을 Lezer 마크다운 파서(CodeMirror 편집기)에 알려 주는 확장.
// 규칙은 js/syntax.js (markdown-it, 읽기 보기용)와 같게 맞춘다.
import { tags as t } from '@lezer/highlight';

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
    {
      // 각주 [^1] (줄 맨 앞에서 : 가 붙으면 정의 [^1]: …)
      name: 'Footnote',
      before: 'Link',
      parse(cx, next, pos) {
        if (next != 91 || cx.char(pos + 1) != 94) return -1;
        const m = /^\[\^([^\]\s]+)\]/.exec(cx.slice(pos, cx.end));
        if (!m) return -1;
        const end = pos + m[0].length;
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
        const m = /^\{([^{}|\n]+)\|([^{}\n]+)\}/.exec(cx.slice(pos, cx.end));
        if (!m || !m[1].trim() || m[2].split('|').some((r) => !r.trim())) return -1;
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
        if (next != 35 || (pos > cx.offset && !/\s/.test(cx.slice(pos - 1, pos)))) return -1;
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
    fencedBlock('FlCommentBlock', '%%')
  ]
};

// ^위첨자^, ~아래첨자~  – 안에 공백이 없을 때만
function script(name, code) {
  return {
    name,
    after: 'Emphasis',
    parse(cx, next, pos) {
      if (next != code) return -1;
      if (code == 126 && (cx.char(pos + 1) == 126 || cx.char(pos - 1) == 126)) return -1;
      const text = cx.slice(pos, cx.end);
      for (let i = 1; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c == 92) { i++; continue; }
        if (c == code) {
          if (i == 1 || (code == 126 && text.charCodeAt(i + 1) == 126)) return -1;
          const end = pos + i + 1;
          return cx.addElement(cx.elt(name, pos, end, [mark(cx, pos, pos + 1), mark(cx, end - 1, end)]));
        }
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
      const first = line.text.slice(line.pos + 2);
      if (first.includes(fence)) {
        if (!closeRe.test(first) || !first.replace(closeRe, '').trim()) return false;
        cx.nextLine();
      } else {
        let closed = false;
        while (cx.nextLine() && line.depth >= cx.depth) {
          const rest = line.text.slice(line.pos);
          // $$ 블록은 “$$.” · “$$ 뒤 글” 처럼 $$ 로 시작하는 줄에서도 닫힌다
          if (closeRe.test(rest) || (code == 36 && rest.startsWith(fence))) { cx.nextLine(); closed = true; break; }
        }
        void closed;
      }
      cx.addElement(cx.elt(name, from, cx.prevLineEnd()));
      return true;
    },
    // 바로 위 문단을 끊는다 (“첫 줄\n$$” 의 $$ 가 문단의 일부가 되면 닫는 $$ 가 새 블록을 열어 아래 글이 모두 수식이 된다)
    endLeaf(cx, line) {
      return line.next == code && line.text.charCodeAt(line.pos + 1) == code && line.indent - line.baseIndent < 4;
    }
  };
}
