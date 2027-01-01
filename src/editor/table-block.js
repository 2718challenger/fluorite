// 편집기의 표 알아보기 – @lezer/markdown 의 Table 과 같되, 칸을 나누는 | 를 읽기 보기와 같은 규칙으로 찾는다.
//  머리 행에 $|x|$ · {漢字|한자} · [[노트|별칭]] 이 있으면 칸 수가 구분 행과 달라 표로 보지 않던 것을 바로잡는다
import { Table } from '@lezer/markdown';
import { cutsOf } from './table-row.js';

// 한 줄의 칸 수. elts 를 주면 칸과 | 를 담는다 (offset: 그 글이 시작하는 문서 자리)
function parseRow(cx, line, start = 0, elts = null, offset = 0) {
  const cuts = cutsOf(line).filter((i) => i >= start).concat(line.length); let count = 0, at = start;
  cuts.forEach((cut, k) => {
    const text = line.slice(at, cut), body = text.trim(), last = k === cuts.length - 1;
    if (body || (k > 0 && !last)) count++;                    // 맨 앞 · 맨 뒤의 | 바깥은 칸이 아니다
    if (elts && body) { const from = at + text.indexOf(body), to = from + body.length; elts.push(cx.elt('TableCell', offset + from, offset + to, cx.parser.parseInline(body, offset + from))); }
    if (elts && !last) elts.push(cx.elt('TableDelimiter', offset + cut, offset + cut + 1));
    at = cut + 1;
  });
  return count;
}
const hasPipe = (text, start) => /(?:^|[^\\])(?:\\\\)*\|/.test(text.slice(start));
const DELIM = /^[>\s]*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/;
class TableParser {
  rows = null;                                                // null: 둘째 줄을 아직 못 봄, false: 표가 아님, 배열: 지금까지 읽은 행
  nextLine(cx, line, leaf) {
    if (this.rows == null) {
      this.rows = false;
      const text = line.text.slice(line.pos);
      if ((line.next === 45 || line.next === 58 || line.next === 124) && DELIM.test(text)) {
        const head = [], n = parseRow(cx, leaf.content, 0, head, leaf.start);
        if (n === parseRow(cx, text)) this.rows = [cx.elt('TableHeader', leaf.start, leaf.start + leaf.content.length, head), cx.elt('TableDelimiter', cx.lineStart + line.pos, cx.lineStart + line.text.length)];
      }
    } else if (this.rows) {
      const cells = []; parseRow(cx, line.text, line.pos, cells, cx.lineStart);
      this.rows.push(cx.elt('TableRow', cx.lineStart + line.pos, cx.lineStart + line.text.length, cells));
    }
    return false;
  }
  finish(cx, leaf) {
    if (!this.rows) return false;
    cx.addLeafElement(leaf, cx.elt('Table', leaf.start, leaf.start + leaf.content.length, this.rows));
    return true;
  }
}
export const FluoriteTable = {
  defineNodes: Table.defineNodes,
  parseBlock: [{
    name: 'Table', before: 'SetextHeading',
    leaf: (_, leaf) => (hasPipe(leaf.content, 0) ? new TableParser() : null),
    endLeaf(cx, line, leaf) {
      if (leaf.parsers.some((p) => p instanceof TableParser) || !hasPipe(line.text, line.basePos)) return false;
      const next = cx.peekLine();
      return DELIM.test(next) && parseRow(cx, line.text, line.basePos) === parseRow(cx, next, line.basePos);
    }
  }]
};
