// 라이브 프리뷰에서 블록을 감싸는 모양 – 인용 · 콜아웃의 상자, 목록의 걸이 들여쓰기, 그 안의 코드 · 수식 · 표 · 그림
//  읽기 보기와 같은 자리에 그리고, 커서가 들고 나도 글이 옆으로 밀리지 않게 한다
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { cols, itemOf, partsOf, reindent } from './list-lines.js';

// 목록의 한 단계 들여쓰기 · 글머리의 너비 (본문 글자 크기의 몇 배). 글머리 · 체크 상자의 너비는 css 의 .cm-fl-bullet · --fl-check 와 같아야 한다
//  줄마다 글자 크기가 달라도(제목 · 코드) 같은 자리에 오게 em 이 아니라 본문 크기로 잡는다
const INDENT = 1.5, BULLET = .7, size = (k) => 'calc(' + Math.round(k * 1000) / 1000 + ' * var(--font-size))';
/** 번호 표시(“12.”)의 너비 */
const numberWidth = (len) => (len - 1) * .62 + .3;
export const numberSize = (len) => size(numberWidth(len));
/** 글꼴의 빈칸 너비(글자 크기의 몇 배) → --fl-space. 글머리 뒤의 빈칸은 글꼴마다 달라 재어 두어야 이어진 줄이 글 자리에 맞는다 */
export const spaceWidth = ViewPlugin.fromClass(class {
  constructor(view) { this.view = view; this.measure(); }
  update(u) { if (u.geometryChanged) this.measure(); }
  measure() {
    this.view.requestMeasure({
      key: 'fl-space',
      read: (view) => {
        const cs = getComputedStyle(view.contentDOM), font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' ');
        if (font === this.font && !(document.fonts && document.fonts.status === 'loading')) return 0;
        const pen = document.createElement('canvas').getContext('2d'); if (!pen) return 0;
        pen.font = this.font = font;
        return pen.measureText(' ').width / parseFloat(cs.fontSize);
      },
      write: (w, view) => { if (w > 0) view.scrollDOM.style.setProperty('--fl-space', w.toFixed(4)); }
    });
  }
});

const mark = (cls, style) => Decoration.mark({ class: cls, attributes: { style } });
const lineCls = (cls, style) => Decoration.line(style ? { class: cls, attributes: { style } } : { class: cls });
const DRAWN = /^(graph|그래프|plot|mermaid|timetable|시간표)$/i;            // 커서가 없으면 그림으로 그리는 코드
const NEST = /^(?:Blockquote|ListItem|BulletList|OrderedList)$/;

/**
 * on: { doc, tree, opts, range: 꾸밀 범위, text(from, to), add(from, to, 장식, 갈음), addLine(자리, 장식), addWidget(자리, 장식), hide(from, to), active(from, to), html(글, 클래스, 태그, style) → 위젯, label(언어) → 이름표 위젯 }
 */
export function frames(on) {
  const { doc, opts, text, add, addLine, addWidget, hide, active } = on;
  const lineActive = (line) => active(line.from, line.to);

  const top = doc.lineAt(on.range.from).number, foot = doc.lineAt(on.range.to).number;                // 화면 둘레의 줄만 꾸민다
  const clip = (a, z) => [Math.max(a, top), Math.min(z, foot)];

  /* ---------- 인용 · 콜아웃 ---------- */
  const after = (pos) => pos + (/[ \t]/.test(text(pos + 1, pos + 2)) ? 2 : 1);                     // > 와 그다음 빈칸 하나 뒤
  // 한 겹: { from, to: 첫 줄 · 마지막으로 보이는 줄의 번호, m: 콜아웃 제목 줄, info: 그 종류, at: 제목이 시작하는 자리, item: 목록 안이면 그 항목 }
  function frame(n) {
    const first = doc.lineAt(n.from), at = after(n.from), m = /^\[!([\p{L}][\p{L}\p{N}_-]*)\]([+-]?)[ \t]*(.*)$/u.exec(text(at, first.to));
    return { from: first.number, to: lastShown(n).number, m, info: m && opts.calloutInfo(m[1]), at, item: itemNear(n) };
  }
  // 바깥의 인용들 (가장 바깥부터)
  function quotesOf(n) { const up = []; for (let p = n.parent; p; p = p.parent) if (p.name === 'Blockquote') up.unshift(p); return up; }
  // 마지막으로 보이는 줄 – 코드 블록으로 끝나면 닫는 ``` 는 감춰지므로 그 윗줄
  function lastShown(n) {
    const last = doc.lineAt(n.to); let c = n.lastChild;
    while (c && NEST.test(c.name)) c = c.lastChild;
    const f = c && c.name === 'FencedCode' && c.to >= last.from && fence(c);
    return f && f.closed && !f.showFences && !f.drawn ? doc.line(last.number - 1) : last;
  }
  // 그 범위의 > 표시: 줄 번호 → [자리 …] (코드 안의 > 처럼 글인 것은 빠진다)
  function marksIn(from, to) {
    const rows = new Map();
    on.tree.iterate({ from, to, enter: (c) => { if (c.name === 'QuoteMark') { const l = doc.lineAt(c.from).number; rows.set(l, (rows.get(l) || []).concat(c.from)); } } });
    return rows;
  }
  const length = (px, terms) => (terms.length ? 'calc(' + [px + 'px'].concat(terms).join(' + ') + ')' : px + 'px');
  /**
   * 겹친 상자의 모양 { cls, style, gap(i, j): 두 겹의 글 자리 사이, own: 이 줄의 글머리 바로 뒤에서 시작하는 겹의 번호(없으면 겹의 수) }. stack: 바깥 겹부터, a · z: 그 줄(위젯이면 그 블록)의 첫 · 끝 번호
   *  가장 바깥은 줄의 배경 · 테두리로, 안쪽과 목록 안의 것은 그 위에 배경 그림으로 얹는다. 간격은 읽기 보기와 같다 (왼쪽 24px, 콜아웃은 오른쪽 · 아래로 12px 안쪽)
   */
  function stacked(stack, a, z) {
    const cls = ['cm-fl-framed'], layers = [], x = [], terms = []; let left = 0, right = 0, bottom = 0, color = '', own = stack.length, outer = null, inset = 0;
    const layer = (paint, width) => layers.unshift('linear-gradient(' + paint + ', ' + paint + ') ' + length(left, terms) + ' 0 / ' + width + ' calc(100% - ' + bottom + 'px) no-repeat');
    stack.forEach((f, k) => {
      const inner = k || f.item, name = (f.info ? 'cm-fl-callout' : 'cm-fl-quote') + (inner ? '-n' : '');
      if (f.item) {
        if (a === f.from && a === f.item.first.number) { own = k; outer = terms.slice(); inset = left; }          // “- > 글”: 글머리 몫(--li)은 목록 쪽에서 더한다
        terms.push(f.item.li);
      }
      cls.push(name);
      if (f.info) {
        const paint = 'rgba(' + f.info.color + ', .1)';
        if (inner) layer(paint, 'calc(100% - ' + length(left + right, terms) + ')'); else layers.push(paint);
        if (a === f.from) { cls.push(name + '-title'); color = '--callout-color: ' + f.info.color + '; '; }
        if (z >= f.to) { cls.push(name + '-end'); bottom += 12; }
        right += 12;
      } else if (inner) { layer('var(--accent)', '2px'); left += 2; }
      x.push({ px: left += 24, n: terms.length });
    });
    return {
      cls: cls.join(' '), own, gap: (i, j) => length(x[j].px - (i < 0 ? 0 : x[i].px), terms.slice(i < 0 ? x[j].n : x[i].n, x[j].n)),
      style: color + '--pl: ' + length(left, outer || terms) + '; --pr: ' + right + 'px; --pb: ' + bottom + 'px' + (outer ? '; --in: ' + (left - inset) + 'px' : '') + (layers.length ? '; background: ' + layers.join(', ') : '')
    };
  }
  function quote(n) {
    if (quotesOf(n).length) return;                                              // 안쪽 겹은 가장 바깥 것이 한꺼번에 그린다
    const all = [];
    (function walk(p) { if (p.name === 'Blockquote') all.push(frame(p)); for (let c = p.firstChild; c; c = c.nextSibling) if (NEST.test(c.name)) walk(c); })(n);
    for (const { m, info, from, at } of all) {
      const first = doc.line(from); if (!m || lineActive(first)) continue;
      const title = m[3] || (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase());
      add(at, first.to, Decoration.replace({
        widget: on.html('<span class="callout-icon">' + opts.calloutIcon(m[1]) + '</span><span class="callout-title-inner">' + opts.renderInline(title) + '</span>',
          'cm-fl-callout-title-widget', 'span', '--callout-color: ' + info.color)
      }), true);
    }
    const [a, z] = clip(all[0].from, all[0].to), marks = marksIn(Math.max(n.from, doc.line(a).from), Math.min(n.to, doc.line(Math.max(a, z)).to)); let k = 0, stack = [];
    for (let l = a; l <= z; l++) {
      while (k < all.length && all[k].from <= l) { const f = all[k++]; stack = stack.filter((g) => g.to >= f.from).concat(f); }
      stack = stack.filter((f) => f.to >= l);
      const line = doc.line(l), box = stacked(stack, l, l), on = (marks.get(l) || []).slice(0, stack.length), shown = lineActive(line);
      addLine(line.from, lineCls(box.cls, box.style));
      // > 표시는 숨기고, 커서가 있는 줄에서는 왼쪽 여백에 보인다. 글머리 뒤의 것은 그 자리를 비워 둔다
      const lead = on.slice(0, box.own), rest = on.slice(box.own);
      if (lead.length) { if (shown) margins(line.from, lead, box, Math.min(box.own, stack.length)); else hide(line.from, after(lead[lead.length - 1])); }
      rest.forEach((pos, i) => {
        const end = i === rest.length - 1, gap = after(pos) > pos + 1, room = box.gap(box.own + i - 1, box.own + i), wide = i ? room : stack[box.own].info ? '24px' : '26px';
        add(pos, end ? pos + 1 : rest[i + 1], mark('cm-fl-quote-mark is-in' + (shown ? '' : ' is-off'), 'width: ' + (end && gap ? 'calc(' + wide + ' - ' + SPACE + ')' : wide)));
      });
    }
  }
  const SPACE = 'var(--fl-gap, var(--fl-space, .27) * 1em)';
  // > 를 겹마다 그 겹의 글 바로 앞에. 차지한 너비만큼 앞으로 당겨 글의 자리는 그대로다
  //  끝의 빈칸은 밖에 둔다 – 상자 안에 있으면 거기서 시작한 한글 조합이 좁은 상자 안에 그려진다
  function margins(from, at, box, depth) {
    const last = at.length - 1, gap = after(at[last]) > at[last] + 1; if (/\t/.test(text(from, after(at[last])))) return;
    at.forEach((pos, i) => {
      const start = i ? after(at[i - 1]) : from, room = i === last ? (last < depth - 1 ? 'calc(.7em + ' + box.gap(last, depth - 1) + ')' : '.7em') : box.gap(i, i + 1);
      if (pos > start) add(start, pos, mark('cm-fl-li-ws', 'width: 0'));                                     // 그 앞의 들여쓰기
      add(pos, i === last ? pos + 1 : after(pos), mark('cm-fl-quote-mark', 'width: ' + room + (i ? '' : '; margin-left: calc(-.7em' + (depth > 1 ? ' - ' + box.gap(0, depth - 1) : '') + (gap ? ' - ' + SPACE : '') + ')')));
    });
  }

  /* ---------- 목록 ---------- */
  // 항목: { it, mark: 글머리, first: 첫 줄, lead: 글머리 앞의 들여쓰기, li: 글이 시작하는 자리 (css 길이) }
  //  들여 쓴 공백은 몇 칸이든 탭이든 한 단계에 INDENT 만큼. “- - 글” 의 안쪽 항목처럼 줄 맨 앞에 있지 않으면 null
  function itemAt(n) {
    const first = doc.lineAt(n.from), it = itemOf(first.text), m = n.firstChild;
    if (!it || !m || m.name !== 'ListMark' || first.from + it.at !== m.from) return null;
    let depth = 0;
    for (let p = n.parent; p && p.name !== 'Blockquote'; p = p.parent) if (p.name === 'ListItem') depth++;
    const task = n.getChild('Task'), box = task && task.getChild('TaskMarker'), gap = /^[ \t]*/.exec(text((box || m).to, first.to))[0];
    const lead = depth * INDENT, own = box ? 0 : it.num == null ? BULLET : numberWidth(m.to - m.from), tab = gap.includes('\t');
    const li = 'calc((' + Math.round((lead + own + (tab ? .5 : 0)) * 1000) / 1000 + (tab ? '' : ' + ' + Math.min(4, gap.length || 1) + ' * var(--fl-space, .27)') + ') * var(--font-size)' + (box ? ' + var(--fl-check)' : '') + ')';
    return { it, mark: m, first, lead: size(lead), li };
  }
  // 그 블록이 든 항목 (인용 · 콜아웃이 그보다 안쪽에 있으면 없는 것으로 본다)
  function itemNear(n) {
    for (let p = n.parent; p && p.name !== 'Blockquote'; p = p.parent) { const x = p.name === 'ListItem' && itemAt(p); if (x) return x; }
    return null;
  }
  /** 길어서 넘어간 줄과 이어진 줄을 항목의 글이 시작하는 자리에 맞춘다 */
  function item(n) {
    const x = itemAt(n); if (!x) return;
    const style = '--li: ' + x.li, ws = (from, to, width) => { if (to > from) add(from, to, mark('cm-fl-li-ws', 'width: ' + width)); };
    addLine(x.first.from, lineCls('cm-fl-li', style));
    ws(x.mark.from - partsOf(x.first.text).ws.length, x.mark.from, x.lead);
    for (let c = x.mark.nextSibling; c; c = c.nextSibling) {
      if (c.name !== 'Paragraph' && c.name !== 'Task') continue;
      for (let l = Math.max(x.first.number + 1, doc.lineAt(c.from).number), z = doc.lineAt(c.to).number; l <= z; l++) {
        const line = doc.line(l), p = partsOf(line.text), at = line.from + p.quote.length;
        addLine(line.from, lineCls(p.ws ? 'cm-fl-li' : 'cm-fl-li is-flush', style));
        ws(at, at + p.ws.length, 'var(--li)');
      }
    }
  }

  /* ---------- 그 안의 블록 ---------- */
  /** 블록을 통째로 그려 보여도 되는 자리인가: 문서 바로 아래, 또는 인용 · 콜아웃 · 목록 안 */
  const framed = (n) => { let p = n.parent; while (p && NEST.test(p.name)) p = p.parent; return !p || p.name === 'Document'; };
  /** 블록 위젯을 담을 상자 { cls, style } – 배경과 여백은 줄에 붙어 있어 위젯에는 닿지 않는다. last: 이 블록의 마지막 줄 번호. 감싼 것이 없으면 null */
  function box(n, last) {
    const up = quotesOf(n).map(frame), x = itemNear(n); if (!up.length && !x) return null;
    const b = up.length ? stacked(up, 0, last) : { cls: '', style: '' };
    return { cls: ['cm-fl-boxed', b.cls, x ? 'cm-fl-li-box' : ''].filter(Boolean).join(' '), style: [b.style, x ? '--li: ' + x.li : ''].filter(Boolean).join('; ') };
  }
  // 바깥 여백은 편집기가 높이로 세지 못해 누른 줄과 커서가 어긋난다 → 감싼 것이 없어도 늘 상자(flow-root) 안에
  function boxed(n, html, cls, last) {
    const b = box(n, last) || { cls: 'cm-fl-boxed', style: '' };
    return on.html('<div class="' + cls + '">' + html + '</div>', b.cls, 'div', b.style);
  }
  /** 블록의 원문 – 인용 표시와 목록 몫의 들여쓰기를 뗀 것 */
  function source(n, last) {
    const x = itemNear(n), depth = quotesOf(n).length, marks = depth ? marksIn(n.from, last.to) : new Map(), out = [];
    for (let l = doc.lineAt(n.from).number; l <= last.number; l++) {
      const line = doc.line(l), at = (marks.get(l) || []).slice(0, depth), from = at.length ? after(at[at.length - 1]) : line.from;
      if (!out.length) { out.push(text(n.from, line.to)); continue; }
      const rest = text(from, line.to), ws = /^[ \t]*/.exec(rest)[0];
      out.push(x ? reindent(ws, -Math.min(x.it.content, cols(ws, from - line.from)), '  ', text(line.from, from)) + rest.slice(ws.length) : rest);
    }
    return out.join('\n');
  }
  // 블록이 항목의 첫 줄에서 시작하는가 (“- $$” · “- ```js”)
  const onItem = (n, first) => /[^\s>]/.test(text(first.from, n.from));
  /** 블록을 위젯으로 갈음한다. 항목의 첫 줄에서 시작하면 글머리는 남긴다 */
  function put(n, first, last, widget) {
    if (!onItem(n, first)) { add(first.from, last.to, Decoration.replace({ block: true, widget }), true); return; }
    hide(n.from, first.to);
    if (last.number > first.number) add(doc.line(first.number + 1).from, last.to, Decoration.replace({ block: true, widget }), true);
    else addWidget(first.to, Decoration.widget({ widget, block: true, side: 1 }));
  }
  function fence(n) {
    const first = doc.lineAt(n.from), last = doc.lineAt(n.to), info = n.getChild('CodeInfo'), lang = info ? text(info.from, info.to).split(/\s+/)[0] : '';
    const closed = n.getChildren('CodeMark').length >= 2 && last.number > first.number, shown = active(first.from, last.to) || !closed;
    const a = first.number + 1, z = closed ? last.number - 1 : last.number;              // 코드의 첫 줄 · 마지막 줄
    return { first, last, lang, closed, a, z, showFences: shown || z < a, drawn: !shown && DRAWN.test(lang) && framed(n) };
  }
  function code(n) {
    const f = fence(n), { first, last } = f;
    // ```graph · ```mermaid · ```시간표 는 커서가 없으면 그림으로 (읽기 보기와 같은 결과)
    if (f.drawn) { put(n, first, last, boxed(n, opts.renderBlock(source(n, last)), 'cm-fl-diagram markdown-preview', last.number)); return; }
    const own = onItem(n, first), x = itemNear(n), nest = nesting(n), pad = x && (own ? x.it.content : partsOf(first.text).ind), label = f.lang && on.label(f.lang);
    const top = own || !f.showFences ? f.a : first.number, bottom = f.showFences ? last.number : f.z;
    const [from, to] = clip(first.number, last.number);
    for (let l = from; l <= to; l++) {
      const line = doc.line(l), isFence = l === first.number || (f.closed && l === last.number);
      if (own && l === first.number) { if (f.showFences) add(n.from, line.to, mark('cm-fl-codeblock-fence', '')); else hide(n.from, line.to); continue; }       // 글머리가 있는 줄은 목록의 줄로 남는다
      if (isFence && !f.showFences) { add(line.from, line.to, Decoration.replace({ block: true }), true); continue; }
      addLine(line.from, lineCls('cm-fl-codeblock' + nest.cls + (isFence ? ' cm-fl-codeblock-fence' : '') + (l === top ? ' cm-fl-codeblock-begin' + (label ? ' cm-fl-labeled' : '') : '') + (l === bottom ? ' cm-fl-codeblock-end' : ''), nest.style));
      if (l === top && label) addWidget(line.from, Decoration.widget({ widget: label, side: -1 }));
      if (pad) margin(line, pad);
    }
  }
  /** 들여쓰기로 쓴 코드 */
  function indented(n) {
    const first = doc.lineAt(n.from).number, last = doc.lineAt(n.to).number, nest = nesting(n);
    const [from, to] = clip(first, last);
    for (let l = from; l <= to; l++) addLine(doc.line(l).from, lineCls('cm-fl-codeblock' + nest.cls + (l === first ? ' cm-fl-codeblock-begin' : '') + (l === last ? ' cm-fl-codeblock-end' : ''), nest.style));
  }
  function nesting(n) {
    const x = itemNear(n);
    return { cls: n.parent && NEST.test(n.parent.name) ? ' cm-fl-nested' : '', style: x ? '--li: ' + x.li : '' };
  }
  // 목록 안의 코드: 목록 몫의 들여쓰기(pad 칸)는 상자 바깥으로 밀어내 코드만 상자 안에 맞춘다 (고정폭 글꼴이라 한 칸이 1ch)
  function margin(line, pad) {
    const p = partsOf(line.text); let k = 0;
    while (k < p.ws.length && cols(p.ws.slice(0, k), p.quote.length) < pad) k++;
    const w = cols(p.ws.slice(0, k), p.quote.length), at = line.from + p.quote.length;
    if (k) add(at, at + k, mark('cm-fl-li-ws', 'width: ' + w + 'ch; margin-left: -' + w + 'ch'));
  }
  return { quote, item, code, indented, framed, box, boxed, source, put };
}
