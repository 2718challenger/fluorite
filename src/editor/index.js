// Fluorite 편집기 – CodeMirror 6 + Obsidian 식 라이브 프리뷰
// 빌드: npm run build:editor  →  js/vendor/editor.bundle.js (window.FluoriteEditor)
import { EditorState, StateField, StateEffect, Compartment, EditorSelection, Facet, RangeSet, RangeSetBuilder, Prec, Transaction } from '@codemirror/state';
import {
  EditorView, Decoration, WidgetType, keymap, drawSelection, placeholder, dropCursor, rectangularSelection, ViewPlugin,
  lineNumbers, highlightActiveLineGutter, highlightActiveLine, tooltips, GutterMarker, gutterLineClass
} from '@codemirror/view';
import { history, historyKeymap, defaultKeymap, undo, redo } from '@codemirror/commands';
import {
  syntaxTree, ensureSyntaxTree, HighlightStyle, syntaxHighlighting, indentUnit, LanguageDescription,
  codeFolding, foldGutter, foldKeymap, foldAll, unfoldAll, toggleFold
} from '@codemirror/language';
import { markdown, commonmarkLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, startCompletion, completionStatus, acceptCompletion } from '@codemirror/autocomplete';
import { fluoriteCompletions } from './complete.js';
import { latexSuite, expandAtCursor, insertSymbol } from './latex-suite.js';
export { parseCustomSnippets, parseSnippetText, formatSnippetText, normalizeSnippets, snippetProblems, fillVars, MATH_SNIPPETS, TEXT_SNIPPETS, SYMBOLS, symbolPreview } from './latex-suite.js';
import { Strikethrough, TaskList } from '@lezer/markdown';
import { FluoriteTable } from './table-block.js';
import { TableToolbar, tableOp, tableAt, editTable } from './table-edit.js';
import { TableGridWidget, enterGrid, gridNear, gridAt } from './table-grid.js';
import { splitRow, cutsOf } from './table-row.js';
import { frames, numberSize, spaceWidth } from './frames.js';
import { toggleInline, inlineMarked } from './inline-mark.js';
import {
  unitSlot, blockEnter, itemEnter, emptyItemEnter, styledEnter, softEnter, fenceOver, indentLines, moveItems, copyItems, deleteItems,
  joinNext, joinPrev, pairBackspace, markBackspace, innerBackspace, innerDelete
} from './edit-keys.js';
import { blockEdges, edgeBackspace, edgeDelete, startPos, toStart } from './block-edge.js';
import { blockPlace, fenceFor } from './insert-block.js';
import { partsOf } from './list-lines.js';
import { tags as t, highlightCode as lezerHighlight } from '@lezer/highlight';

// 자동완성 목록의 아이콘 – CodeMirror 기본 글자 아이콘 대신 앱의 선 아이콘(window.flIcon), 형광펜 색은 색 동그라미
function completionIcon(c) {
  const span = document.createElement('span');
  span.className = 'cm-fl-cicon';
  span.setAttribute('aria-hidden', 'true');
  if (c.flColor) { span.classList.add('is-color'); span.dataset.hl = c.flColor; return span; }
  const icon = c.flIcon || ({ keyword: 'hash', type: 'code', text: 'file', function: 'sigma', constant: 'sigma', enum: 'callout', property: 'hash', variable: 'image' })[c.type] || 'file';
  if (typeof window !== 'undefined' && window.flIcon) span.innerHTML = window.flIcon(icon, 14);
  return span;
}
import { FluoriteMarkdown } from './markdown-ext.js';

/* ------------------------------------------------------------------
 * 구문 강조 – Obsidian 코드 색 체계 (CSS 의 --code-* 변수로 칠한다)
 * ------------------------------------------------------------------ */
export const highlightStyle = HighlightStyle.define([
  // 마크다운
  { tag: t.heading, class: 'tok-heading' },
  { tag: t.emphasis, class: 'tok-em' },
  { tag: t.strong, class: 'tok-strong' },
  { tag: t.strikethrough, class: 'tok-strike' },
  { tag: t.link, class: 'tok-link' },
  { tag: t.url, class: 'tok-url' },
  { tag: t.monospace, class: 'tok-mono' },
  { tag: t.quote, class: 'tok-quote' },
  { tag: t.contentSeparator, class: 'tok-hr' },
  { tag: t.labelName, class: 'tok-tag' },
  { tag: t.list, class: 'tok-list' },
  { tag: t.special(t.content), class: 'tok-mark' },
  // 코드
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self], class: 'tok-keyword' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character, t.docString, t.attributeValue], class: 'tok-string' },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit, t.color], class: 'tok-number' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: 'tok-comment' },
  { tag: [t.typeName, t.className, t.standard(t.typeName)], class: 'tok-type' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], class: 'tok-function' },
  { tag: [t.definition(t.variableName), t.propertyName, t.namespace, t.labelName], class: 'tok-property' },
  { tag: [t.operator, t.derefOperator, t.arithmeticOperator, t.logicOperator, t.bitwiseOperator, t.compareOperator, t.updateOperator, t.definitionOperator, t.controlOperator], class: 'tok-operator' },
  { tag: [t.tagName], class: 'tok-tagname' },
  { tag: [t.attributeName], class: 'tok-attr' },
  { tag: [t.processingInstruction, t.meta, t.annotation, t.documentMeta], class: 'tok-meta' },
  { tag: [t.punctuation, t.separator, t.bracket, t.angleBracket, t.squareBracket, t.paren, t.brace], class: 'tok-punct' },
  { tag: [t.escape, t.special(t.variableName)], class: 'tok-escape' },
  { tag: t.invalid, class: 'tok-invalid' }
]);

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 코드 블록 언어 이름 → 보일 이름 (python → Python, cpp → C++)
// 코드 블록 언어 이름 → 언어. 글자 그대로인 블록(text, output …)은 언어 없음.
// (그대로 두면 'text' 가 비슷한 이름인 LaTeX 로 잡히고, 'py' 같은 짧은 이름은 못 찾는다)
const PLAIN_LANG = /^(text|txt|plain|plaintext|none|output|out|log|console|result)$/i;
const LANG_ALIAS = {
  py: 'python', py3: 'python', python3: 'python', rs: 'rust', kt: 'kotlin', kts: 'kotlin', md: 'markdown',
  ps1: 'powershell', pwsh: 'powershell', golang: 'go', h: 'c', hpp: 'c++', hh: 'c++', cc: 'c++', cxx: 'c++',
  matlab: 'octave', m: 'octave', bib: 'latex', bibtex: 'latex', asm: 'gas', yml: 'yaml', sh: 'shell'
};
export * as planner from './planner.js';
export function findLanguage(name) {
  name = String(name || '').trim();
  if (!name || PLAIN_LANG.test(name)) return null;
  const key = LANG_ALIAS[name.toLowerCase()] || name;
  return LanguageDescription.matchLanguageName(languages, key, false) || LanguageDescription.matchLanguageName(languages, key, true);
}
export function languageLabel(name) {
  if (!name) return '';
  const d = findLanguage(name);
  return d ? d.name : name;
}

// 읽기 보기용: 코드 문자열을 강조된 HTML 로
export async function highlightCode(code, lang) {
  const desc = findLanguage(lang);
  if (!desc) return null;
  const support = desc.support || await desc.load();
  const tree = support.language.parser.parse(code);
  let html = '';
  lezerHighlight(code, tree, highlightStyle,
    (text, classes) => { html += classes ? '<span class="' + classes + '">' + escHtml(text) + '</span>' : escHtml(text); },
    () => { html += '\n'; });
  return html;
}

/* ------------------------------------------------------------------
 * 위젯
 * ------------------------------------------------------------------ */
// 그려 둔 다이어그램을 바로 채우는 함수 (앱이 준다) – 다시 나올 때마다 원문이 잠깐 보이며 높이가 바뀌면 글이 흔들린다
const fillDrawn = Facet.define({ combine: (v) => v[0] || (() => {}) });
class HtmlWidget extends WidgetType {
  constructor(html, cls, tag = 'span', style = '') { super(); this.html = html; this.cls = cls; this.tag = tag; this.style = style; }
  eq(o) { return o.html === this.html && o.cls === this.cls && o.tag === this.tag && o.style === this.style; }
  toDOM(view) {
    const el = document.createElement(this.tag);
    el.className = this.cls;
    if (this.style) el.setAttribute('style', this.style);
    el.innerHTML = this.html;
    if (this.html.includes('fl-mermaid')) view.state.facet(fillDrawn)(el);
    return el;
  }
  ignoreEvent() { return false; }        // 누르면 커서가 들어가 원문이 보인다
}
// ![[그림.png|폭|설명]] – 끌어서 크기 바꾸기
class ImageEmbedWidget extends HtmlWidget {
  constructor(html, src) { super(html, 'cm-fl-embed cm-fl-image-embed markdown-preview'); this.src = src; }
  eq(o) { return o instanceof ImageEmbedWidget && o.html === this.html && o.src === this.src; }
  toDOM(view) {
    const el = super.toDOM(view);
    const img = el.querySelector('img');
    if (!img) return el;
    const handle = document.createElement('span');
    handle.className = 'cm-fl-img-handle';
    handle.title = '끌어서 크기 바꾸기';
    const wrap = document.createElement('span');
    wrap.className = 'cm-fl-img-wrap';
    img.replaceWith(wrap);
    wrap.append(img, handle);
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    handle.addEventListener('mousedown', stop);
    handle.addEventListener('pointerdown', (e) => {
      stop(e);
      const startX = e.clientX, startY = e.clientY, startW = img.getBoundingClientRect().width, was = img.getAttribute('style');
      const max = Math.max(60, view.contentDOM.clientWidth - 8);
      let w = Math.round(startW), on = false;
      handle.setPointerCapture && handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        // 옆으로 끌 때만 – 휴대폰에서 화면을 굴리려고 댄 손이 그림 크기를 바꾸지 않게
        if (!on && (Math.abs(dx) < (ev.pointerType === 'mouse' ? 2 : 8) || Math.abs(dx) * 2 < Math.abs(dy))) return;
        on = true;
        el.classList.add('is-resizing');
        w = Math.round(Math.max(24, Math.min(max, startW + dx)));
        img.style.width = w + 'px'; img.style.height = 'auto';
        handle.dataset.size = w + 'px';
      };
      const up = (ev) => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        el.classList.remove('is-resizing');
        if (ev.type === 'pointercancel') { if (was == null) img.removeAttribute('style'); else img.setAttribute('style', was); return; }
        if (!on || Math.abs(w - startW) < 2) return;
        const pos = view.posAtDOM(el);
        const now = view.state.sliceDoc(pos, pos + this.src.length);
        if (now !== this.src) return;
        const inner = this.src.slice(3, -2).split('|');
        const target = inner.shift();
        const rest = inner.filter((p) => !/^\s*\d+(x\d+)?\s*$/.test(p));     // 원래 폭은 빼고 설명은 남긴다
        const next = '![[' + [target, String(w)].concat(rest).join('|') + ']]';
        view.dispatch({ changes: { from: pos, to: pos + this.src.length, insert: next }, userEvent: 'input.resize' });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
    return el;
  }
}
class CheckboxWidget extends WidgetType {
  constructor(checked, pos) { super(); this.checked = checked; this.pos = pos; }
  eq(o) { return o.checked === this.checked && o.pos === this.pos; }
  toDOM(view) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'task-list-item-checkbox cm-fl-checkbox';
    box.checked = this.checked;
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }
  ignoreEvent() { return true; }
}
class BulletWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-fl-bullet'; s.textContent = '•'; return s; }
}
class HrWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-fl-hr'; return s; }
  ignoreEvent() { return false; }
}
class LabelWidget extends WidgetType {
  constructor(text) { super(); this.text = text; }
  eq(o) { return o.text === this.text; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-fl-code-lang'; s.textContent = this.text; return s; }
}

/* ------------------------------------------------------------------
 * 라이브 프리뷰
 * ------------------------------------------------------------------ */
const setFocus = StateEffect.define();
const refresh = StateEffect.define();
const focusField = StateField.define({
  create: () => false,
  update(v, tr) { for (const e of tr.effects) if (e.is(setFocus)) v = e.value; return v; }
});

// 포커스 알림이 다른 거래에 밀려 빠지는 경우가 있다 (표 칸 ↔ 편집기를 오갈 때) – 어긋나면 바로잡는다
const focusSync = ViewPlugin.fromClass(class {
  update(u) {
    const view = u.view;
    if (view.hasFocus === u.state.field(focusField, false)) return;
    Promise.resolve().then(() => { if (view.dom.isConnected && view.hasFocus !== view.state.field(focusField, false)) view.dispatch({ effects: setFocus.of(view.hasFocus) }); });
  }
});

const hide = Decoration.replace({});
const hiddenLine = Decoration.replace({ block: true });
const markCls = (cls, attributes) => Decoration.mark(attributes ? { class: cls, attributes } : { class: cls });
const lineCls = (cls, attributes) => Decoration.line(attributes ? { class: cls, attributes } : { class: cls });
// 줄 번호 · 접기 화살표가 그 줄의 첫 행에 맞도록, 위 여백이나 글자 크기가 다른 줄의 이름을 여백 칸에도 붙인다 (css 의 .fl-row-…)
class RowMark extends GutterMarker { constructor(name) { super(); this.elementClass = 'fl-row-' + name; } eq(o) { return o.elementClass === this.elementClass; } }
const rowName = (cls) => {
  const m = /\bcm-fl-(?:(h[1-6])|callout(?:-n)?-(title)|codeblock-(begin)|(hr)-line)\b/.exec(cls); if (!m) return '';
  return m[3] ? 'code' + (/ cm-fl-nested\b/.test(cls) ? '-in' : '') + (/ cm-fl-labeled\b/.test(cls) ? ' fl-row-labeled' : '') : m[1] || m[2] || m[4];
};
const rowsOf = new WeakMap();          // 그린 장식 → 여백 칸에 붙일 이름들
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;   // 닫는 태그가 없는 HTML 태그
const CALLOUT_LINE = /^\s{0,3}>\s?\[!([\p{L}][\p{L}\p{N}_-]*)\]([+-]?)[ \t]*(.*)$/u;

// 참조 링크 정의 [label]: url  (문서가 바뀔 때만 다시 찾는다)
const refCache = new WeakMap();
function linkRefs(doc) {
  let m = refCache.get(doc);
  if (m) return m;
  m = new Map();
  const re = /^ {0,3}(?:>[ \t]?)*\[([^\]\n]+)\]:[ \t]*<?([^\s>]+)>?/gm;
  const src = doc.toString();
  let r;
  while ((r = re.exec(src))) { const k = r[1].trim().replace(/\s+/g, ' ').toLowerCase(); if (!m.has(k)) m.set(k, r[2]); }
  refCache.set(doc, m);
  return m;
}

// 각주 정의 [^label]: 내용
const fnCache = new WeakMap();
function footnoteDefs(doc) {
  let m = fnCache.get(doc);
  if (m) return m;
  m = new Map();
  const re = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/gm;
  const src = doc.toString();
  let r;
  while ((r = re.exec(src))) if (!m.has(r[1])) m.set(r[1], r[2]);
  fnCache.set(doc, m);
  return m;
}

// 수식(LaTeX) 원문 색칠: 명령 \frac, 변수, 숫자, ^ _, 연산자, 괄호, % 주석
const TEX_TOKEN = /(%[^\n]*)|(\\(?:[A-Za-z]+\*?|.))|([{}])|([\^_])|(\d+(?:\.\d+)?)|([A-Za-z]+)|([=+\-*/<>|!,;:&'()[\]])/g;
const TEX_CLASS = [null, 'comment', 'cmd', 'brace', 'script', 'num', 'var', 'op'];

function buildLivePreview(state, opts, range) {
  const doc = state.doc;
  const focused = state.field(focusField, false);
  const ranges = state.selection.ranges;
  const active = (from, to) => focused && ranges.some((r) => r.from <= to && r.to >= from);
  const lineActive = (pos) => { const l = doc.lineAt(pos); return active(l.from, l.to); };
  const vr = range || { from: 0, to: doc.length };
  const tree = ensureSyntaxTree(state, Math.min(doc.length, vr.to), 150) || syntaxTree(state);

  const deco = [];          // { from, to, value, replace }
  const add = (from, to, value, replace = false) => { if (from <= to) deco.push({ from, to, value, replace }); };
  const addLine = (pos, value) => deco.push({ from: pos, to: pos, value, line: true });
  const text = (from, to) => doc.sliceString(from, to);
  // from~to 의 수식 원문에 색을 입힌다 (인용문·콜아웃 안이면 줄 앞의 > 는 건너뛴다)
  const texMarks = (from, to) => {
    let pos = from;
    for (const raw of text(from, to).split('\n')) {
      const q = pos === from ? 0 : (/^(\s{0,3}>[ \t]?)+/.exec(raw) || [''])[0].length;
      const lineText = raw.slice(q);
      TEX_TOKEN.lastIndex = 0;
      let m;
      while ((m = TEX_TOKEN.exec(lineText))) {
        let k = 1;
        while (!m[k]) k++;
        const a = pos + q + m.index;
        add(a, a + m[0].length, markCls('cm-fl-tex-' + TEX_CLASS[k]));
      }
      pos += raw.length + 1;
    }
  };
  // 고치는 중인 수식을 그 아래에 그려 보여 준다 (Obsidian 처럼)
  const mathPreview = (pos, tex, n) => {
    if (!tex.trim()) return;
    deco.push({ from: pos, to: pos, value: Decoration.widget({ widget: shape.boxed(n, opts.renderMath(tex.trim(), true, doc), 'cm-fl-math-block cm-fl-math-preview', doc.lineAt(pos).number), block: true, side: 1 }), widget: true });
  };
  const hideMark = (from, to) => add(from, to, hide, true);
  const shape = frames({
    doc, tree, opts, range: vr, text, add, addLine, active, hide: hideMark, addWidget: (pos, value) => deco.push({ from: pos, to: pos, value, widget: true }),
    html: (html, cls, tag, style) => new HtmlWidget(html, cls, tag, style), label: (lang) => { const name = languageLabel(lang); return name ? new LabelWidget(name) : null; }
  });
  const hideWithSpace = (m) => { const end = text(m.to, m.to + 1) === ' ' ? m.to + 1 : m.to; hideMark(m.from, end); };

  tree.iterate({
    from: vr.from,
    to: Math.min(doc.length, vr.to),
    enter(node) {
      const { name, from, to } = node;
      const n = node.node;

      // 제목
      let h = /^ATXHeading(\d)$/.exec(name);
      if (h) {
        addLine(doc.lineAt(from).from, lineCls('cm-fl-h cm-fl-h' + h[1]));
        if (!lineActive(from)) {
          for (let c = n.firstChild; c; c = c.nextSibling) {
            if (c.name !== 'HeaderMark') continue;
            if (c.from === from) hideWithSpace(c);
            else hideMark(text(c.from - 1, c.from) === ' ' ? c.from - 1 : c.from, c.to);
          }
        }
        return;
      }
      h = /^SetextHeading(\d)$/.exec(name);
      if (h) {
        const first = doc.lineAt(from), last = doc.lineAt(to);
        for (let l = first.number; l < last.number; l++) addLine(doc.line(l).from, lineCls('cm-fl-h cm-fl-h' + h[1]));
        if (!active(from, to) && last.number > first.number) add(last.from, last.to, hiddenLine, true);
        return false;
      }

      switch (name) {
        case 'Emphasis': case 'StrongEmphasis': case 'Strikethrough': case 'Highlight': case 'Underline':
        case 'InlineCode': case 'Superscript': case 'Subscript': {
          const cls = { Emphasis: 'cm-fl-em', StrongEmphasis: 'cm-fl-strong', Strikethrough: 'cm-fl-strike', Highlight: 'cm-fl-mark',
            Underline: 'cm-fl-u', InlineCode: 'cm-fl-code', Superscript: 'cm-fl-sup', Subscript: 'cm-fl-sub' }[name];
          const isActive = active(from, to);
          // 형광펜 색 =={red}…==
          const fm = n.firstChild;
          const pm = name === 'Highlight' && fm ? /^\{([^{}\s]{1,20})\}/.exec(text(fm.to, Math.min(to, fm.to + 24))) : null;
          const col = pm && opts.highlightColor(pm[1]);
          if (col) {
            add(from, to, markCls(cls + ' hl-' + col.name, col.name === 'custom' ? { style: '--hl-rgb: ' + col.rgb } : undefined));
            if (isActive) add(fm.to, fm.to + pm[0].length, markCls('cm-fl-formatting'));
            else hideMark(fm.to, fm.to + pm[0].length);
          } else {
            add(from, to, markCls(cls));
          }
          for (let c = n.firstChild; c; c = c.nextSibling) {
            if (/Mark$/.test(c.name) && (c.name !== 'CodeMark' || name === 'InlineCode')) {
              if (isActive) add(c.from, c.to, markCls('cm-fl-formatting'));
              else hideMark(c.from, c.to);
            }
          }
          return;
        }
        case 'Link': case 'Autolink': {
          const url = n.getChild('URL');
          const marks = n.getChildren('LinkMark');
          if (!url) {
            // 참조 링크 [글][이름] / [글][] / [이름] – 정의가 있을 때만 링크로 그린다 (콜아웃 [!note] 등은 그대로)
            if (name !== 'Link' || marks.length < 2) return;
            const labelNode = n.getChild('LinkLabel');
            const label = (labelNode ? text(labelNode.from + 1, labelNode.to - 1) : '') || text(marks[0].to, marks[1].from);
            const ref = linkRefs(doc).get(label.trim().replace(/\s+/g, ' ').toLowerCase());
            if (!ref) return;
            if (active(from, to)) { add(marks[0].to, marks[1].from, markCls('cm-fl-link')); return; }
            hideMark(from, marks[0].to);
            hideMark(marks[1].from, to);
            add(marks[0].to, marks[1].from, markCls('cm-fl-link', { 'data-fl-url': ref }));
            return false;
          }
          const href = text(url.from, url.to);
          if (name === 'Autolink' || marks.length < 2) {
            if (!active(from, to)) { marks.forEach((m) => hideMark(m.from, m.to)); add(url.from, url.to, markCls('cm-fl-link', { 'data-fl-url': href })); }
            return false;
          }
          const labelFrom = marks[0].to, labelTo = marks[1].from;
          // 링크 글이 수식·루비·키 같은 그림으로 바뀌는 것을 품고 있으면 링크째 읽기 보기처럼 그린다 (누르면 열리게)
          if (!active(from, to)) {
            let widgetKid = false;
            for (let c = n.firstChild; c; c = c.nextSibling) if (/^(InlineMath|DisplayMath|Ruby|Kbd|Unicode|Embed|Image|WikiLink)$/.test(c.name)) widgetKid = true;
            if (widgetKid) {
              add(from, to, Decoration.replace({ widget: new HtmlWidget(opts.renderInline(text(from, to)), 'cm-fl-inline-widget cm-fl-link-widget') }), true);
              return false;
            }
          }
          if (active(from, to)) {
            add(labelFrom, labelTo, markCls('cm-fl-link'));
            add(labelTo, to, markCls('cm-fl-url'));
            return;
          }
          hideMark(from, labelFrom);
          hideMark(labelTo, to);
          add(labelFrom, labelTo, markCls('cm-fl-link', { 'data-fl-url': href }));
          return;
        }
        case 'Image': {
          const url = n.getChild('URL');
          if (!url || active(from, to)) return;
          const marks = n.getChildren('LinkMark');
          let alt = marks.length >= 2 ? text(marks[0].to, marks[1].from) : '';
          const src = opts.resolveImage(text(url.from, url.to));
          // ![설명|200](…) · ![설명|200x100](…) – 그림 크기
          const sz = /^(.*?)\|\s*(\d+)(?:\s*x\s*(\d+))?\s*$/.exec(alt);
          let size = '';
          if (sz) { alt = sz[1].trim(); size = ' width="' + sz[2] + '"' + (sz[3] ? ' height="' + sz[3] + '"' : ''); }
          add(from, to, Decoration.replace({ widget: new HtmlWidget('<img src="' + escHtml(src) + '" alt="' + escHtml(alt) + '"' + size + '>', 'cm-fl-image') }), true);
          return false;
        }
        case 'WikiLink': {
          const inner = text(from + 2, to - 2);
          const bar = inner.indexOf('|');
          const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
          const note = target.split('#')[0];
          const unresolved = note && !opts.resolveLink(note);
          if (active(from, to)) {
            add(from, from + 2, markCls('cm-fl-formatting'));
            add(to - 2, to, markCls('cm-fl-formatting'));
            add(from + 2, to - 2, markCls('cm-fl-wikilink-src'));
            return false;
          }
          // 별칭에 서식이 있으면 ([[노트|**굵게**]]) 읽기 보기처럼 그려 넣는다
          if (bar >= 0 && /[*_=+~$`{^%]/.test(inner.slice(bar + 1))) {
            add(from, to, Decoration.replace({ widget: new HtmlWidget(opts.renderInline(text(from, to)), 'cm-fl-inline-widget cm-fl-wikilink-widget') }), true);
            return false;
          }
          const attrs = { 'data-fl-href': target };
          if (bar >= 0) { hideMark(from, from + 2 + bar + 1); }
          else hideMark(from, from + 2);
          hideMark(to - 2, to);
          add(bar >= 0 ? from + 2 + bar + 1 : from + 2, to - 2, markCls('cm-fl-wikilink' + (unresolved ? ' is-unresolved' : ''), attrs));
          return false;
        }
        case 'Embed': {
          if (active(from, to)) { add(from, to, markCls('cm-fl-wikilink-src')); return false; }
          const inner = text(from + 3, to - 2);
          const bar = inner.indexOf('|');
          const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
          const html = opts.renderEmbed(target, bar < 0 ? '' : inner.slice(bar + 1).trim());
          // 그림이면 오른쪽 아래 손잡이를 끌어 크기를 바꾼다 (![[그림.png|300]] 의 300 이 바뀐다)
          const isImage = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(target.split('#')[0]) && opts.imageResize !== false;
          add(from, to, Decoration.replace({ widget: isImage ? new ImageEmbedWidget(html, text(from, to)) : new HtmlWidget(html, 'cm-fl-embed markdown-preview') }), true);
          return false;
        }
        case 'InlineMath': case 'DisplayMath': {
          const display = name === 'DisplayMath';
          const d = display ? 2 : 1;
          // 인용문·콜아웃 안에서 여러 줄에 걸치면 줄 앞의 > 는 수식이 아니다
          const tex = text(from + d, to - d).replace(/\n(\s{0,3}>[ \t]?)+/g, '\n');
          if (active(from, to)) {
            add(from, from + d, markCls('cm-fl-tex-delim'));
            add(to - d, to, markCls('cm-fl-tex-delim'));
            texMarks(from + d, to - d);
            add(from, to, markCls('cm-fl-math-src-inline'));
            if (display) mathPreview(doc.lineAt(to).to, tex, n);
            return false;
          }
          add(from, to, Decoration.replace({ widget: new HtmlWidget(opts.renderMath(tex, display, doc), 'cm-fl-inline-widget cm-fl-' + name.toLowerCase()) }), true);
          return false;
        }
        case 'Ruby': case 'Kbd': case 'Unicode': {
          if (active(from, to)) {
            add(from, to, markCls('cm-fl-syntax-src'));
            for (let c = n.firstChild; c; c = c.nextSibling) if (c.name === 'FlMark') add(c.from, c.to, markCls('cm-fl-formatting'));
            return false;
          }
          const html = opts.renderInline(text(from, to));
          add(from, to, Decoration.replace({ widget: new HtmlWidget(html, 'cm-fl-inline-widget cm-fl-' + name.toLowerCase()) }), true);
          return false;
        }
        case 'FootnoteRef': {
          const label = text(from + 2, to - 1);
          const defs = footnoteDefs(doc);
          if (!defs.has(label)) return false;           // 정의가 없으면 각주가 아니다 (읽기 보기와 같게)
          if (active(from, to)) { add(from, to, markCls('cm-fl-footnote-src')); return false; }
          add(from, to, Decoration.replace({ widget: new HtmlWidget('<sup class="footnote-ref" title="' + escHtml(defs.get(label)) + '">' + escHtml(label) + '</sup>', 'cm-fl-inline-widget cm-fl-footnote') }), true);
          return false;
        }
        case 'LinkReference': {
          // [^1]: $x^2$ 처럼 각주 내용이 한 덩어리면 마크다운 파서는 링크 정의로 읽는다 – 각주로 다룬다 (읽기 보기와 같게)
          const lab = n.getChild('LinkLabel');
          if (!lab || text(lab.from, lab.from + 2) !== '[^') return false;
          addLine(doc.lineAt(from).from, lineCls('cm-fl-footnote-def'));
          add(lab.from, Math.min(to, lab.to + 1), markCls('cm-fl-footnote-label'));
          const body = n.getChild('URL');
          if (body && !active(body.from, body.to)) {
            add(body.from, body.to, Decoration.replace({ widget: new HtmlWidget(opts.renderInline(text(body.from, body.to)), 'cm-fl-inline-widget') }), true);
          }
          return false;
        }
        case 'FootnoteLabel':
          addLine(doc.lineAt(from).from, lineCls('cm-fl-footnote-def'));
          add(from, to + 1, markCls('cm-fl-footnote-label'));
          return false;
        case 'Table': {
          // 표 – 커서가 없으면 표로 그린다
          const first = doc.lineAt(from), last = doc.lineAt(to);
          if (!shape.framed(n)) return false;
          // 격자 편집(기본): 표는 늘 격자로 그리고 칸 안에서 고친다. 커서·고른 글의 끝이 표 안에 들어오면(찾기, 원문 보기) 원문
          //  인용 · 콜아웃 · 목록 안의 표는 그려서 보이고, 누르면 원문을 고친다
          const box = shape.box(n, last.number), grid = opts.tableGrid !== false && !box;
          // 빈 커서가 표의 맨 끝(마지막 행을 치는 중 – 손으로 표를 쳐 나갈 때)에 붙어 있어도 원문: 격자로 바꾸면 치는 글이 격자에 막혀 사라진다
          //  (맨 앞은 그대로 격자 – 표로 시작하는 노트를 열면 커서가 맨 앞에 놓인다)
          const on = (pos) => (grid ? pos > first.from && pos < last.to : pos >= first.from && pos <= last.to);
          const inner = focused && ranges.some((r) => on(r.from) || on(r.to) || (r.empty && r.head === last.to && last.to > last.from));
          if (grid && !inner) {
            add(first.from, last.to, Decoration.replace({ block: true, widget: new TableGridWidget(text(first.from, last.to), opts) }), true);
            return false;
          }
          if (inner) {
            for (let l = first.number; l <= last.number; l++) addLine(doc.line(l).from, lineCls('cm-fl-table-src'));
            // 표 편집 도구 막대 (행·열 넣기·지우기·옮기기, 정렬, 너비 맞추기)
            if (opts.tableTools !== false) deco.push({ from: first.from, to: first.from, value: Decoration.widget({ widget: new TableToolbar(shape.box(n, 0)), block: true, side: -1 }), widget: true });
            return false;
          }
          shape.put(n, first, last, shape.boxed(n, opts.renderBlock(shape.source(n, last)), 'cm-fl-table markdown-preview', last.number));
          return false;
        }
        case 'Tag':
          add(from, to, markCls('cm-fl-tag', active(from, to) ? undefined : { 'data-fl-tag': text(from + 1, to) }));
          return false;
        case 'BlockId':
          add(from, to, markCls('cm-fl-block-id'));
          return false;
        case 'FlComment':
          add(from, to, markCls('cm-fl-comment'));
          return false;
        case 'FlCommentBlock': {
          for (let l = doc.lineAt(from).number; l <= doc.lineAt(to).number; l++) addLine(doc.line(l).from, lineCls('cm-fl-comment-line'));
          return false;
        }
        case 'Frontmatter': {
          // 속성: 커서가 밖에 있으면 속성 표, 안에 있으면 YAML 원문
          const first = doc.lineAt(from), last = doc.lineAt(to);
          const html = opts.renderProperties ? opts.renderProperties(text(from, to)) : '';
          if (active(first.from, last.to) || !html) {
            for (let l = first.number; l <= last.number; l++) addLine(doc.line(l).from, lineCls('cm-fl-frontmatter' + (l === first.number ? ' is-first' : '') + (l === last.number ? ' is-last' : '')));
            return false;
          }
          add(first.from, last.to, Decoration.replace({ block: true, widget: new HtmlWidget(html, 'cm-fl-properties markdown-preview', 'div') }), true);
          return false;
        }
        case 'MathBlock': {
          const first = doc.lineAt(from), last = doc.lineAt(to);
          let tex = text(from, to).split('\n').map((l, i) => (i ? l.replace(/^(\s{0,3}>[ \t]?)+/, '') : l)).join('\n')
            .replace(/^\s*\$\$/, '').replace(/\$\$\s*$/, '');
          // 닫는 줄이 “$$. 뒤 글” 이면 $$ 뒤는 글로 (읽기 보기와 같게)
          let tail = '';
          const tm = first.number < last.number && !/\$\$\s*$/.test(last.text) && /^((?:\s{0,3}>[ \t]?)*\s*)\$\$(.*)$/.exec(last.text);
          if (tm) { tail = tm[2].trim(); tex = tex.slice(0, tex.lastIndexOf('$$')); }
          if (active(first.from, last.to)) {
            for (let l = first.number; l <= last.number; l++) addLine(doc.line(l).from, lineCls('cm-fl-math-src'));
            // 여는 $$ 와 닫는 $$
            add(from, from + 2, markCls('cm-fl-tex-delim'));
            const body = text(from, to);
            const close = tm ? { index: last.from - from + tm[1].length } : /\$\$[ \t]*$/.exec(body);
            const closeAt = close && (close.index > 1) ? from + close.index : -1;
            if (closeAt >= 0) add(closeAt, closeAt + 2, markCls('cm-fl-tex-delim'));
            texMarks(from + 2, closeAt >= 0 ? closeAt : to);
            mathPreview(last.to, tex, n);
            return false;
          }
          shape.put(n, first, last, shape.boxed(n, opts.renderMath(tex.trim(), true, doc) + (tail && opts.renderInline ? '<p class="cm-fl-math-tail">' + opts.renderInline(tail) + '</p>' : ''), 'cm-fl-math-block', last.number));
          return false;
        }
        case 'Escape':
          if (!active(from, to)) { hideMark(from, from + 1); add(from + 1, to, markCls('cm-fl-escaped')); }
          return false;
        case 'HardBreak':
          // 줄 끝 \ 줄바꿈의 역슬래시
          if (text(from, from + 1) === '\\' && !lineActive(from)) hideMark(from, from + 1);
          return false;
        case 'Entity':
          if (!active(from, to)) add(from, to, Decoration.replace({ widget: new HtmlWidget(text(from, to), 'cm-fl-entity') }), true);
          return false;
        case 'HorizontalRule': {
          const line = doc.lineAt(from);
          addLine(line.from, lineCls('cm-fl-hr-line'));
          if (!lineActive(from)) add(from, to, Decoration.replace({ widget: new HrWidget() }), true);
          return false;
        }
        case 'Blockquote':
          shape.quote(n);
          return;
        case 'ListItem':
          shape.item(n);
          return;
        case 'ListMark': {
          const parent = n.parent;
          const task = parent && parent.getChild('Task');
          const ordered = parent && parent.parent && parent.parent.name === 'OrderedList';
          if (ordered) { add(from, to, markCls('cm-fl-list-number', { style: 'min-width: ' + numberSize(to - from) })); return false; }
          if (task ? active(from, to) : lineActive(from)) { add(from, to, markCls('cm-fl-list-mark')); return false; }       // 체크 상자는 표시(-) 에 커서를 댔을 때만 – 줄에 들어설 때마다 글이 밀리지 않게
          if (task) hideWithSpace(n);
          else add(from, to, Decoration.replace({ widget: new BulletWidget() }), true);
          return false;
        }
        case 'TaskMarker': {
          const checked = /x/i.test(text(from, to));
          const task = n.parent;
          if (checked && task) add(Math.min(task.to, to + /^[ \t]*/.exec(text(to, task.to))[0].length), task.to, markCls('cm-fl-task-done'));
          const r = ranges.some((s) => focused && s.from > from && s.from < to);
          if (!r) add(from, to, Decoration.replace({ widget: new CheckboxWidget(checked, from) }), true);
          return false;
        }
        case 'FencedCode':
          shape.code(n);
          return false;
        case 'CodeBlock':
          shape.indented(n);
          return false;
        case 'HTMLBlock':
          htmlBlock(n);
          return false;
        case 'CommentBlock': {
          for (let l = doc.lineAt(from).number; l <= doc.lineAt(to).number; l++) addLine(doc.line(l).from, lineCls('cm-fl-comment-line'));
          return false;
        }
        case 'HTMLTag':
          htmlInline(n);
          return false;
        case 'Comment':
          add(from, to, markCls('cm-fl-comment'));
          return false;
      }
    }
  });

  /* HTML – 커서가 없으면 그려서 보여 준다 */
  // 태그를 훑어 아직 닫히지 않은 태그 목록을 돌려준다 (opened: 연 태그가 하나라도 있었는지)
  function tagBalance(src, stack) {
    const re = /<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>/g;
    let m, opened = false, bad = false;
    while ((m = re.exec(src))) {
      const tag = m[2].toLowerCase();
      if (m[1]) {
        const i = stack.lastIndexOf(tag);
        if (i < 0) bad = true; else stack.length = i;
      } else if (!m[3] && !VOID.test(tag)) { stack.push(tag); opened = true; }
      else opened = true;
    }
    return { opened, bad };
  }
  function htmlBlock(n) {
    const stack = [];
    let end = n;
    const r = tagBalance(text(n.from, n.to), stack);
    if (!r.opened) return;                                   // 닫는 태그만 있는 블록은 원문 그대로
    // <details> … 마크다운 … </details> 처럼 여러 블록에 걸친 경우 닫힐 때까지 이어 붙인다
    for (let sib = n.nextSibling, guard = 0; stack.length && sib && guard < 60; sib = sib.nextSibling, guard++) {
      if (sib.name === 'HTMLBlock') tagBalance(text(sib.from, sib.to), stack);
      end = sib;
    }
    if (stack.length) return;                                // 끝내 닫히지 않으면 그리지 않는다
    const first = doc.lineAt(n.from), last = doc.lineAt(end.to);
    if (active(first.from, last.to)) return;
    const html = opts.renderBlock(shape.source(n, last));
    shape.put(n, first, last, shape.boxed(n, html, 'cm-fl-html-block markdown-preview', last.number));
  }
  function htmlInline(n) {
    const src = text(n.from, n.to);
    const m = /^<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>$/.exec(src);
    if (!m || m[1]) return;                                  // 닫는 태그·주석 등은 그대로
    const tag = m[2].toLowerCase();
    let endPos = n.to;
    if (!m[3] && !VOID.test(tag)) {
      // 같은 문단 안에서 짝이 되는 닫는 태그 찾기
      let depthT = 0, close = null;
      for (let sib = n.nextSibling; sib; sib = sib.nextSibling) {
        if (sib.name !== 'HTMLTag') continue;
        const t = /^<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>$/.exec(text(sib.from, sib.to));
        if (!t || t[2].toLowerCase() !== tag || t[3]) continue;
        if (!t[1]) depthT++;
        else if (depthT === 0) { close = sib; break; }
        else depthT--;
      }
      if (!close) return;
      endPos = close.to;
    }
    if (active(n.from, endPos)) return;
    add(n.from, endPos, Decoration.replace({ widget: new HtmlWidget(opts.renderInline(text(n.from, endPos)), 'cm-fl-inline-widget cm-fl-html') }), true);
  }

  // 인용문·콜아웃 (겹쳐 쓴 > > [!bug] 도 안쪽 콜아웃으로 그린다)
  // 바뀌는(replace) 범위끼리 겹치면 바깥 것만 남기고, 그 안의 다른 장식은 버린다
  const replaced = deco.filter((d) => d.replace).sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from));
  const kept = [];
  let end = -1;
  for (const r of replaced) if (r.from >= end) { kept.push(r); end = r.to; }
  const keptSet = new Set(kept);
  // kept 는 서로 겹치지 않고 from 순으로 정렬돼 있으므로 이분 탐색으로 “pos 를 덮는 범위”를 찾는다
  const coverAt = (pos) => {
    let lo = 0, hi = kept.length - 1, hit = null;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (kept[mid].from <= pos) { hit = kept[mid]; lo = mid + 1; } else hi = mid - 1; }
    return hit;
  };
  const out = [], rows = [];
  for (const d of deco) {
    if (d.replace) { if (keptSet.has(d)) out.push(d.value.range(d.from, d.to)); continue; }
    const r = coverAt(d.from);
    if (d.line) {
      if (r && r.value.spec.block && d.from <= r.to) continue;
      out.push(d.value.range(d.from));
      const row = rowName(d.value.spec.class); if (row) rows.push(new RowMark(row).range(d.from));
    }
    else if (d.widget) out.push(d.value.range(d.from));
    else if (d.to > d.from && !(r && r.to > r.from && d.to <= r.to)) out.push(d.value.range(d.from, d.to));
  }
  const set = Decoration.set(out, true);
  rowsOf.set(set, RangeSet.of(rows, true));
  return set;
}

// 긴 노트에서도 빠르도록 화면에 보이는 곳(앞뒤 여유 포함)만 그린다
const setRange = StateEffect.define();
const RANGE_MARGIN = 6000, RANGE_EDGE = 2000;
const rangeField = StateField.define({
  create: (state) => ({ from: 0, to: Math.min(state.doc.length, 20000) }),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setRange)) return e.value;
    if (tr.docChanged) return { from: tr.changes.mapPos(v.from, -1), to: tr.changes.mapPos(v.to, 1) };
    return v;
  }
});
function inCodeAt(state, pos) {
  for (let n = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (/^(FencedCode|CodeBlock|InlineCode|CodeText)$/.test(n.name)) return true;
  return false;
}

/* ------------------------------------------------------------------
 * 집중 모드 (iA Writer · Typora): 커서가 있는 문단만 또렷하게, 나머지는 흐리게
 * ------------------------------------------------------------------ */
const dimLine = Decoration.line({ class: 'cm-fl-dim' });
const focusMode = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v); }
  update(u) { if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged) this.decorations = this.build(u.view); }
  build(v) {
    const doc = v.state.doc;
    let a = doc.lineAt(v.state.selection.main.head).number, b = a;
    const blank = (n) => !doc.line(n).text.replace(/^[\s>]*/, '').trim();
    if (!blank(a)) {
      while (a > 1 && !blank(a - 1)) a--;
      while (b < doc.lines && !blank(b + 1)) b++;
    }
    const out = new RangeSetBuilder();
    let last = 0;
    for (const { from, to } of v.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = doc.lineAt(pos);
        if (line.number > last && (line.number < a || line.number > b)) out.add(line.from, line.from, dimLine);
        last = Math.max(last, line.number);
        pos = line.to + 1;
      }
    }
    return out.finish();
  }
}, { decorations: (p) => p.decorations });

/* ------------------------------------------------------------------
 * 타자기 스크롤 (iA Writer · Typora): 글을 치거나 키보드로 움직이면 커서 줄을 화면 가운데에 둔다 (마우스 클릭은 그대로)
 * ------------------------------------------------------------------ */
const typewriter = [
  EditorState.transactionExtender.of((tr) => {
    const typed = tr.docChanged && (tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('undo') || tr.isUserEvent('redo'));
    const moved = tr.selection && tr.isUserEvent('select') && !tr.isUserEvent('select.pointer');
    if (!typed && !moved) return null;
    return { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center' }) };
  }),
  EditorView.editorAttributes.of({ class: 'cm-fl-typewriter' })
];

const rangeTracker = ViewPlugin.fromClass(class {
  constructor(view) { this.view = view; this.check(); }
  update(u) { if (u.viewportChanged || u.docChanged || u.geometryChanged) this.check(); }
  check() {
    const view = this.view;
    const vp = view.viewport;
    const r = view.state.field(rangeField, false);
    if (!r) return;
    // 가장자리에 다가서면 미리 옮긴다 (넘어선 뒤에 옮기면 새로 나온 줄이 원문으로 한 번 그려졌다가 다시 그려진다)
    const inside = (r.from === 0 || vp.from >= r.from + RANGE_EDGE) && (r.to >= view.state.doc.length || vp.to <= r.to - RANGE_EDGE);
    const tooBig = (r.to - r.from) > (vp.to - vp.from) + 4 * RANGE_MARGIN;   // 문서 전체를 바꾼 뒤처럼 범위가 커진 경우
    if (inside && !tooBig) return;
    const next = { from: Math.max(0, vp.from - RANGE_MARGIN), to: Math.min(view.state.doc.length, vp.to + RANGE_MARGIN) };
    Promise.resolve().then(() => {
      if (!view.dom.isConnected) return;
      view.dispatch({ effects: setRange.of(next) });
      // 범위를 벗어난 줄은 어림한 높이로 돌아가 글이 밀린다. 다음 프레임까지 미루면 그사이 더 굴러서 편집기가 자리 맞추기를 그만두므로 바로 맞춘다
      if (!view.viewState.scrollTarget) view.measure();
    });
  }
});

/* 굴리는 동안 글이 튀지 않게 – 편집기(CodeMirror)는 안 그린 줄의 높이를 어림하고, 그려서 잰 뒤 그만큼 굴려 자리를 맞춘다. 이 앱에서는 다섯 가지가 어긋나 몇백 px 씩 튀었다
 *  1. 글줄 높이의 기준: 화면에 보이는 짧은 영문 줄로 재는데, 제목 · 코드 · 표마다 줄 높이가 달라 굴리다 보면 기준이 바뀌고 그때마다 재어 둔 높이를 모두 버렸다 → 늘 보통 글줄 하나로 잰다
 *  2. 붙들어 둘 줄: 빨리 굴려 화면 맨 위가 아직 안 그려졌으면 그 안 그린 표 · 그림을 붙들어, 그려지며 커진 만큼 보던 글이 밀렸다 → 화면에 보이는 그려진 줄을 붙든다
 *  3. 잇따른 갱신: 높이를 재기 전에 두 번 갱신하면 첫 갱신 앞의 자리를 잊고 어림한 높이를 기준으로 맞췄다 → 재기 전까지는 처음 자리를 지킨다
 *  4. 빠뜨린 맞춤: 그릴 줄과 높이가 함께 바뀌고 다음 차례에 더 바뀐 것이 없으면 맞추지 않고 끝냈다 → 한 차례 더 돌린다
 *  5. 맞추는 때: 바깥 상자가 굴러가는 편집기는 커서가 없고 손 · 휠을 멈춘 지 0.1초가 지나면 맞추지 않는다 (휴대폰에서 튕겨 올릴 때 · 위쪽 그림이 늦게 뜰 때) → 늘 맞춘다. 아이폰의 관성 스크롤은 편집기가 따로 가린다 */
const steady = new WeakSet();
function steadyScroll(view) {
  const doc = Object.getPrototypeOf(view.docView), vs = Object.getPrototypeOf(view.viewState);
  Object.defineProperty(view.inputState, 'lastWheelEvent', { get: () => Infinity, set() { /* 시각은 쓰지 않는다 */ } });
  if (steady.has(vs)) return;          // 나머지는 편집기 둘(옆 창)이 함께 쓴다
  steady.add(vs);
  doc.measureTextSize = function () {
    const row = document.createElement('div'), text = 'abc def ghi jkl mno pqr stu';
    row.className = 'cm-line';
    row.style.cssText = 'position: absolute; width: 99999px; visibility: hidden';
    row.textContent = text;
    let size = null;
    this.view.observer.ignore(() => {
      this.view.contentDOM.appendChild(row);
      const range = document.createRange();
      range.selectNodeContents(row);
      const r = range.getClientRects()[0], lineHeight = row.getBoundingClientRect().height;
      size = { lineHeight, charWidth: r && r.width ? r.width / text.length : 7, textHeight: r && r.height ? r.height : lineHeight };
      row.remove();
    });
    return size;
  };
  vs.scrollAnchorAt = function (top) {
    const block = this.lineBlockAtHeight(top + 12 - this.paddingTop), first = this.viewportLines[0];
    return block.from >= this.viewport.from || first.top - top > this.pixelViewport.bottom - this.pixelViewport.top ? block : first;
  };
  const update = vs.update, measure = vs.measure;
  vs.measure = function () {
    const r = measure.call(this), HEIGHT = 2, VIEWPORT = 4, GEOMETRY = 16;
    if (!r && this.flOwed) { this.flOwed = false; return GEOMETRY; }
    this.flOwed = !!(r & HEIGHT && r & VIEWPORT);
    return r;
  };
  vs.update = function (u, target) {
    const pos = this.scrollAnchorPos, height = this.scrollAnchorHeight;      // 재고 나면 height 가 -1 이 된다
    update.call(this, u, target);
    if (height >= 0) { this.scrollAnchorPos = pos < 0 ? pos : u.changes.mapPos(pos, -1); this.scrollAnchorHeight = height; }
  };
}

// 그림이 뜨거나 다이어그램이 그려져 높이가 바뀌면 다시 재게 한다. 편집기는 글을 고친 뒤 75ms 안에 바뀐 것은 제가 바꾼 것으로 보고 넘겨,
// 막 연 노트에서 그림 아래를 누르면 다른 줄에 커서가 놓였다
const lateSize = ViewPlugin.fromClass(class {
  constructor(view) {
    if (!window.ResizeObserver) return;
    this.seen = new ResizeObserver(() => { if (Math.abs(view.contentDOM.getBoundingClientRect().height - view.contentHeight) > .5) view.requestMeasure(); });
    this.seen.observe(view.contentDOM);
  }
  destroy() { if (this.seen) this.seen.disconnect(); }
});

function livePreview(opts) {
  const field = StateField.define({
    create: (state) => buildLivePreview(state, opts, state.field(rangeField, false)),
    update(value, tr) {
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setFocus) || e.is(refresh) || e.is(setRange)) ||
          syntaxTree(tr.startState) !== syntaxTree(tr.state)) {
        return buildLivePreview(tr.state, opts, tr.state.field(rangeField, false));
      }
      return value;
    },
    provide: (f) => [EditorView.decorations.from(f), gutterLineClass.from(f, (set) => rowsOf.get(set) || RangeSet.empty)]
  });
  return [rangeField, field, rangeTracker, spaceWidth, lateSize, opts.fillDrawn ? fillDrawn.of(opts.fillDrawn) : [], EditorView.contentAttributes.of({ class: 'is-live-preview' })];
}

/* ------------------------------------------------------------------
 * 편집 명령
 * ------------------------------------------------------------------ */
const TABLE_ROW = /^((?:[ \t]*>)*[ \t]*)(\|.*\|)[ \t]*$/;
const TABLE_DELIM = /^(?:[ \t]*>)*[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** \( x \) → $x$, \[ … \] → 제 줄의 $$ … $$ (코드 블록·인라인 코드 안은 그대로) */
export function convertLatexDelims(text) {
  if (!/\\[([]/.test(text)) return text;
  const parts = text.split(/(^ {0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$|`+[^`\n]*`+)/m);
  return parts.map((part, i) => {
    if (i % 2) return part;                                   // 코드
    return part
      .replace(/([ \t]*)\\\[([\s\S]+?)\\\]/g, (m, ind, body, off, all) => {
        const before = all.slice(0, off), after = all.slice(off + m.length);
        const atStart = !before || /\n$/.test(before);
        const pre = atStart ? '' : '\n';
        if (!atStart) ind = '';                                // 줄 가운데의 \[ 는 제 줄로 옮기고 들여쓰지 않는다
        const post = !after || /^[ \t]*\n/.test(after) ? '' : '\n';
        return pre + ind + '$$\n' + body.trim().split('\n').map((l) => ind + l.trim()).join('\n') + '\n' + ind + '$$' + post;
      })
      .replace(/\\\(([^\n]+?)\\\)/g, (m, body) => '$' + body.trim() + '$');
  }).join('');
}

// 표 안의 줄이면 { prefix: 인용 기호, pipes: 칸 경계 | 의 자리들 } – 아니면 null
function tableRowAt(state, line) {
  const m = TABLE_ROW.exec(line.text);
  if (!m) return null;
  let node = syntaxTree(state).resolveInner(line.from + m[1].length + 1, 1);
  while (node && node.name !== 'Table') node = node.parent;
  if (!node) return null;
  const pipes = cutsOf(line.text).filter((i) => i >= m[1].length).map((i) => line.from + i);
  return pipes.length >= 2 ? { prefix: m[1], pipes } : null;
}
// 칸 안의 글 범위 (앞뒤 공백 제외)
function cellRange(state, a, b) {
  let from = a + 1, to = b;
  while (from < to && state.sliceDoc(from, from + 1) === ' ') from++;
  while (to > from && state.sliceDoc(to - 1, to) === ' ') to--;
  if (from === to) from = to = Math.min(a + 2, b);       // 빈 칸: 여는 | 다음 한 칸 띄운 자리
  return { from, to };
}
// Tab / Shift+Tab: 다음·이전 칸으로 (마지막 칸에서 Tab 이면 다음 행, 없으면 새 행)
function tableTab(dir) {
  return (view) => {
    const { state } = view;
    if (state.selection.ranges.length > 1 || completionStatus(state) === 'active') return false;
    const head = state.selection.main.head;
    let line = state.doc.lineAt(head);
    const row = tableRowAt(state, line);
    if (!row) return false;
    if (TABLE_DELIM.test(line.text)) return false;
    const { pipes } = row;
    let ci = pipes.findIndex((p, i) => i < pipes.length - 1 && head > p && head <= pipes[i + 1]);
    if (ci < 0) ci = head <= pipes[0] ? -1 : pipes.length - 1;
    let target = ci + dir;
    if (target >= 0 && target < pipes.length - 1) {
      const r = cellRange(state, pipes[target], pipes[target + 1]);
      view.dispatch({ selection: { anchor: r.from, head: r.to }, scrollIntoView: true });
      return true;
    }
    // 다른 행으로
    let n = line.number + dir;
    while (n >= 1 && n <= state.doc.lines) {
      const l = state.doc.line(n);
      const r = tableRowAt(state, l);
      if (!r) break;
      if (!TABLE_DELIM.test(l.text)) {
        const k = dir > 0 ? 0 : r.pipes.length - 2;
        const c = cellRange(state, r.pipes[k], r.pipes[k + 1]);
        view.dispatch({ selection: { anchor: c.from, head: c.to }, scrollIntoView: true });
        return true;
      }
      n += dir;
    }
    if (dir < 0) return true;                       // 첫 칸에서 Shift+Tab: 표 밖으로 나가지 않는다
    const newRow = row.prefix + '|' + pipes.slice(1).map(() => '  ').join('|') + '|';
    view.dispatch({ changes: { from: line.to, insert: '\n' + newRow }, selection: { anchor: line.to + 1 + row.prefix.length + 2 }, scrollIntoView: true, userEvent: 'input' });
    return true;
  };
}
// 칸 가운데에서 Enter: 줄을 쪼개 표를 깨지 않고, 아래 행의 같은 칸으로 (없으면 새 행) – Obsidian 처럼
function tableEnterInCell(view, line, head) {
  const { state } = view;
  const row = tableRowAt(state, line);
  if (!row || TABLE_DELIM.test(line.text)) return false;
  const { pipes } = row;
  if (head <= pipes[0] || head > pipes[pipes.length - 1]) return false;
  const ci = Math.max(0, pipes.findIndex((p, i) => i < pipes.length - 1 && head > p && head <= pipes[i + 1]));
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const l = state.doc.line(n);
    const r = tableRowAt(state, l);
    if (!r) break;
    if (TABLE_DELIM.test(l.text)) continue;
    const k = Math.min(ci, r.pipes.length - 2);
    const c = cellRange(state, r.pipes[k], r.pipes[k + 1]);
    view.dispatch({ selection: { anchor: c.to }, scrollIntoView: true });
    return true;
  }
  // 마지막 행: 머리 행이면 구분 행 다음에, 아니면 바로 아래에 빈 행
  let at = line;
  if (line.number < state.doc.lines && TABLE_DELIM.test(state.doc.line(line.number + 1).text)) at = state.doc.line(line.number + 1);
  const newRow = row.prefix + '|' + pipes.slice(1).map(() => '  ').join('|') + '|';
  const pos = at.to + 1 + row.prefix.length + 1 + ci * 3 + 1;
  view.dispatch({ changes: { from: at.to, insert: '\n' + newRow }, selection: { anchor: pos }, scrollIntoView: true, userEvent: 'input' });
  return true;
}
// 표 칸 안에서 Shift+Enter: 칸 안 줄바꿈 <br> (Typora · Obsidian)
function tableBreak(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  const row = tableRowAt(state, line);
  if (!row || TABLE_DELIM.test(line.text) || sel.from <= row.pipes[0] || sel.to > row.pipes[row.pipes.length - 1]) return false;
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '<br>' }, selection: { anchor: sel.from + 4 }, userEvent: 'input' });
  return true;
}
function tableEnter(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1 || completionStatus(state) === 'active') return false;
  let line = state.doc.lineAt(sel.head);
  const m = TABLE_ROW.exec(line.text);
  let node = m && syntaxTree(state).resolveInner(line.from + m[1].length + 1, 1);
  while (node && node.name !== 'Table') node = node.parent;
  const cells = m ? splitRow(line.text).cells : [];
  // 내용 없는 행에서 Enter → 그 행을 지우고 표를 끝낸다 (커서가 칸 안에 있어도 – Enter 로 새 행을 만들면 커서는 칸 안에 놓인다)
  if (node && !TABLE_DELIM.test(line.text) && cells.every((c) => !c.trim())) {
    // 표 바로 아래 줄은 표의 행으로 읽히므로(GFM) 빈 줄을 하나 두고 그다음 줄로 (아래가 이미 빈 줄이면 그대로)
    //  표 가운데 빈 행이면(아래가 또 표의 행) 그 자리에서 표를 나눈다
    const next = line.number < state.doc.lines ? state.doc.line(line.number + 1).text : null;
    const keep = next != null && (!next.replace(/^\s*(?:>[ \t]?)*/, '').trim() || TABLE_ROW.test(next));
    const insert = keep ? m[1] : m[1] + '\n' + m[1];
    view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length }, userEvent: 'input' });
    return true;
  }
  if (sel.head !== line.to) return tableEnterInCell(view, line, sel.head);
  if (!m || !node) return false;
  // 머리 행이면 구분 행 다음에 넣는다
  if (line.number < state.doc.lines && TABLE_DELIM.test(state.doc.line(line.number + 1).text)) line = state.doc.line(line.number + 1);
  const row = m[1] + '|' + cells.map(() => '  ').join('|') + '|';
  view.dispatch({ changes: { from: line.to, insert: '\n' + row }, selection: { anchor: line.to + 1 + m[1].length + 2 }, scrollIntoView: true, userEvent: 'input' });
  return true;
}
// 굵게 · 형광펜 … 켜고 끄기. 여러 줄을 골랐으면 줄마다 (목록 표시 · 표 · 코드 블록은 건드리지 않는다). %% 주석 %% 은 여러 줄에 걸칠 수 있어 통째로
const WORD_MARKS = /^(\*\*?|==.*|\+\+|~~|`)$/;              // 낱말 안에서 누르면 그 낱말에 거는 것
const NOT_TEXT = ['FencedCode', 'CodeBlock', 'Table', 'Frontmatter', 'MathBlock', 'FlCommentBlock', 'HTMLBlock', 'HorizontalRule'];
function inlineParts(state, range, open) {
  const doc = state.doc, first = doc.lineAt(range.from), last = doc.lineAt(range.to);
  if (range.empty || open === '%%') return [{ at: first.from, text: doc.sliceString(first.from, last.to), from: range.from - first.from, to: range.to - first.from }];
  const parts = [];
  for (let l = first.number; l <= last.number; l++) {
    const line = doc.line(l), mark = markLength(line.text), from = Math.max(range.from - line.from, mark), to = Math.min(range.to - line.from, line.length);
    if (from >= to || !line.text.slice(from, to).trim()) continue;
    if (first !== last) { let n = syntaxTree(state).resolveInner(line.from + mark, 1); while (n && !NOT_TEXT.includes(n.name)) n = n.parent; if (n) continue; }
    parts.push({ at: line.from, text: line.text, from, to });
  }
  return parts;
}
function toggleWrap(view, before, after = before) {
  const { state } = view;
  let changed = false;
  const spec = state.changeByRange((range) => {
    const parts = inlineParts(state, range, before);
    const on = parts.length > 1 ? !parts.every((p) => inlineMarked(p.text, p.from, p.to, before, after)) : null;
    const changes = []; let first = null, last = null, moved = 0;
    for (const p of parts) {
      const r = toggleInline(p.text, p.from, p.to, before, after, { expand: WORD_MARKS.test(before), on });
      if (!r) continue;
      if (first == null) first = p.at + moved + r.sel[0];
      last = p.at + moved + r.sel[1];
      if (p.text.slice(r.from, r.to) !== r.insert) { changes.push({ from: p.at + r.from, to: p.at + r.to, insert: r.insert }); changed = true; }
      moved += r.insert.length - (r.to - r.from);
    }
    if (first == null) return { range };
    return { changes, range: range.anchor > range.head ? EditorSelection.range(last, first) : EditorSelection.range(first, last) };
  });
  view.dispatch(spec, { scrollIntoView: true, userEvent: changed ? 'input.format' : 'select' });
  // [[ ]] 를 넣었으면 노트 이름 후보를 바로 보인다
  const m = view.state.selection.main;
  if (before === '[[' && m.empty && view.state.sliceDoc(m.from - 2, m.from + 2) === '[[]]') startCompletion(view);
}

/**
 * 고른 글이 통째로 바뀌면(바깥에서 온 글 · 표 고치기 등) 편집기가 시작이 끝보다 뒤인 선택을 만든다. 그대로 두면 다음에 누르는 Backspace 나
 * 글자가 오류로 먹히지 않으므로, 그런 선택은 바뀐 글 뒤의 커서로 바로잡는다
 */
const sound = (sel) => (sel.ranges.every((r) => r.from <= r.to) ? null : { selection: EditorSelection.create(sel.ranges.map((r) => (r.from <= r.to ? r : EditorSelection.cursor(r.from))), sel.mainIndex) });
const soundSelection = EditorState.transactionFilter.of((tr) => {
  const fix = tr.docChanged && !tr.selection && sound(tr.newSelection);
  return fix ? [tr, { ...fix, sequential: true }] : tr;
});
// 되돌리기 · 다시 실행은 위의 거르개를 거치지 않는다 → 화면에 올리기 직전에 바로잡는다
const dispatchSound = (trs, view) => {
  const last = trs[trs.length - 1], fix = last && last.docChanged && sound(last.newSelection);
  view.update(fix ? [...trs, last.state.update(fix)] : trs);
};

// 줄 머리의 표시(인용 > · 들여쓰기 · 제목 # · 목록 · 체크 상자)의 길이 – 그 뒤가 글
const markLength = (text) => /^(?:\s{0,3}>[ \t]?)*(?: {0,3}#{1,6}(?:[ \t]+|$)|\s*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)(?:\[[ xX]\](?:[ \t]+|$))?)?)/.exec(text)[0].length;
/**
 * 고른 줄마다 fn(글, 줄 번호) 으로 바꾼다 (제목 · 목록 · 할 일 · 인용).
 * 줄을 통째로 갈아 끼우면 커서가 줄 맨 앞으로 튀고, 고른 글은 시작과 끝이 뒤집힌 채 남는다(그다음 Backspace 가 오류로 아무 일도 하지 않는다)
 * → 바뀐 곳만 바꾸고, 커서와 고른 글은 글자를 따라가게 자리를 직접 정한다. 커서가 표시 안이나 앞에 있었으면 새 표시 바로 뒤로
 */
function mapSelectedLines(view, fn, skipBlank) {
  const { state } = view;
  const changes = [];
  const isBlank = (text) => !text.replace(/^(\s{0,3}>[ \t]?)*/, '').trim();
  const moved = new Map();                                 // 바뀐 줄 번호 → 옛 자리(줄 안) → 새 자리(줄 안)
  const seen = new Set();
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to > r.from && state.doc.lineAt(r.to).from === r.to ? r.to - 1 : r.to).number;
    let text = false; if (skipBlank) for (let l = a; l <= b && !text; l++) text = !isBlank(state.doc.line(l).text);
    for (let l = a; l <= b; l++) {
      if (seen.has(l) || (text && isBlank(state.doc.line(l).text))) continue;     // 문단 사이의 빈 줄에 '- ' · '# ' 만 덩그러니 생기지 않게
      seen.add(l);
      const line = state.doc.line(l), old = line.text, next = fn(old, l);
      if (next === old) continue;
      // 뒤에서부터 같은 글(표시는 빼고), 그다음 앞에서부터 같은 표시
      const room = Math.min(old.length - markLength(old), next.length - markLength(next));
      let same = 0; while (same < room && old[old.length - 1 - same] === next[next.length - 1 - same]) same++;
      let head = 0; while (head < Math.min(old.length, next.length) - same && old[head] === next[head]) head++;
      changes.push({ from: line.from + head, to: line.to - same, insert: next.slice(head, next.length - same) });
      moved.set(l, (at) => (at >= old.length - same ? at + next.length - old.length : Math.min(markLength(next), next.length - same)));
    }
  }
  if (!changes.length) return;
  const set = state.changes(changes);
  const place = (pos) => { const line = state.doc.lineAt(pos), to = moved.get(line.number); return to ? set.mapPos(line.from, -1) + to(pos - line.from) : set.mapPos(pos, 1); };
  const ranges = state.selection.ranges.map((r) => EditorSelection.range(place(r.anchor), place(r.head)));
  view.dispatch({ changes: set, selection: EditorSelection.create(ranges, state.selection.mainIndex), userEvent: 'input.format' });
}

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
// > 표시(인용문·콜아웃)는 떼어 두고 나머지만 바꾼 뒤 다시 붙인다
const keepQuote = (fn) => (line, l) => { const q = /^(\s{0,3}>[ \t]?)*/.exec(line)[0]; return q + fn(line.slice(q.length), l); };
const commands = {
  wrap: toggleWrap,
  latexExpand: (view, o) => expandAtCursor(view, o),
  insertSymbol: (view, tpl) => insertSymbol(view, tpl),
  undo: (view) => undo(view),
  redo: (view) => redo(view),
  indent: indentLines(1),
  outdent: indentLines(-1),
  find: (view) => openSearchPanel(view),
  complete: (view) => startCompletion(view),
  toggleTask(view) {
    mapSelectedLines(view, keepQuote((line) => {
      const m = LIST_RE.exec(line);
      if (m && m[4]) return m[1] + m[2] + m[3] + (/x/i.test(m[4]) ? '[ ] ' : '[x] ') + line.slice(m[0].length);
      if (m) return m[1] + m[2] + m[3] + '[ ] ' + line.slice(m[0].length);
      const ind = /^\s*/.exec(line)[0];
      return ind + '- [ ] ' + line.slice(ind.length);
    }), true);
  },
  setHeading(view, n) {
    mapSelectedLines(view, keepQuote((line) => {
      const m = /^ {0,3}(#{1,6})[ \t]+/.exec(line);
      const body = m ? line.slice(m[0].length) : line;
      if (m && m[1].length === n) return body;
      return n ? '#'.repeat(n) + ' ' + body : body;
    }), true);
  },
  toggleQuote(view) {
    const { state } = view;
    const lines = [];
    for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.push(state.doc.line(l).text);
    const all = lines.some((l) => l.trim()) && lines.every((l) => /^ {0,3}>/.test(l) || !l.trim());       // 빈 줄뿐이면 켠다
    mapSelectedLines(view, (l) => (all ? l.replace(/^( {0,3})> ?/, '$1') : '> ' + l));
  },
  insert(view, text, cursorOffset) {
    const { from, to } = view.state.selection.main;
    view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + (cursorOffset == null ? text.length : cursorOffset) } });
  },
  insertLink(view) {
    const { from, to } = view.state.selection.main;
    const sel = view.state.sliceDoc(from, to);
    if (/^(https?:\/\/|www\.)\S+$/.test(sel)) commands.insert(view, '[](' + sel + ')', 1);
    else commands.insert(view, '[' + sel + ']()', sel.length + 3);
  },
  insertRuby(view, under) {
    const { from, to } = view.state.selection.main;
    const sel = view.state.sliceDoc(from, to);
    const bar = under ? '||' : '|';
    commands.insert(view, '{' + sel + bar + '}', sel ? sel.length + 1 + bar.length : 1);
  },
  insertRubyUnder(view) { commands.insertRuby(view, true); },
  insertCodeBlock(view) {
    const at = blockPlace(view, { trail: true }), f = fenceFor(at.picked);
    at.put([f].concat(at.picked || [], [f]), [0, f.length]);
  },
  insertCallout(view, type) {
    // 바로 아랫줄에 글이 붙어 있으면 그 글까지 콜아웃에 끌려 들어간다 (마크다운의 이어 쓰기) → 빈 줄을 하나 둔다
    const at = blockPlace(view, { below: true }), rows = ['> [!' + (type || 'note') + ']'].concat((at.picked || ['']).map((l) => '> ' + l));
    at.put(rows, [rows.length - 1, rows[rows.length - 1].length]);
  },
  insertMathBlock(view) {
    const at = blockPlace(view, { trail: true }), rows = at.picked || [''];
    at.put(['$$'].concat(rows, ['$$']), [rows.length, rows[rows.length - 1].length]);
  },
  // 표 넣기: 머리 행의 첫 칸을 골라 둔다. 고른 글이 있으면 첫 칸에
  insertTable(view, cols = 2, rows = 1) {
    const r = view.state.selection.main, sel = view.state.sliceDoc(r.from, r.to).trim(), word = sel.includes('\n') ? '' : sel.replace(/\\?\|/g, '\\|');
    const at = blockPlace(view, { above: 'text', below: true, trail: true, after: !word });
    const names = Array.from({ length: cols }, (_, i) => (!i && word) || '열 ' + (i + 1));
    const text = ['| ' + names.join(' | ') + ' |', '|' + ' --- |'.repeat(cols)].concat(Array.from({ length: rows }, () => '|' + '  |'.repeat(cols)));
    if (at.nested) { at.put(text, [0, 2], [0, 2 + names[0].length]); return; }
    // 격자 편집이면 표 아래에 커서를 두고 첫 머리 칸을 연다 (Obsidian 처럼)
    const start = at.put(text), st = gridAt(view, start);
    if (st) st.startEdit(0, 0, 'all'); else view.dispatch({ selection: { anchor: start + 2, head: start + 2 + names[0].length } });
  },
  // 제 줄을 차지하는 글(그림 …): 인용 · 목록 안이면 그 안에, 글 가운데면 그 줄 아래에
  insertOwn(view, text) {
    const { state } = view, pos = state.selection.main.head, line = state.doc.lineAt(pos), mark = /^(?:[ ]{0,3}>[ ]?)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/.exec(line.text)[0].length;
    if (pos > line.from + mark && state.sliceDoc(pos, line.to).trim()) view.dispatch({ selection: { anchor: line.to } });
    const tail = !state.sliceDoc(pos, line.to).trim() || view.state.selection.main.head === line.to, base = blockPlace(view, { trail: true, after: true }).put(text.split('\n'));
    // 아랫줄에 글이 있으면 그 글 앞이 아니라 넣은 줄의 끝에서 이어 쓴다
    const now = view.state.doc.lineAt(view.state.selection.main.head);
    if (tail && now.number > view.state.doc.lineAt(base).number && partsOf(now.text).body) view.dispatch({ selection: { anchor: now.from - 1 } });
  },
  insertRule(view) {
    // 글 바로 아래의 --- 는 가로줄이 아니라 윗글을 제목으로 만든다 → 사이에 빈 줄을 둔다. 노트 맨 처음의 --- 는 속성(YAML)의 시작이라 한 줄 내린다
    const at = blockPlace(view, { above: true, trail: true, leave: true, after: true });
    at.put(at.top ? ['', '---'] : ['---']);
  },
  // 글머리 목록 / 번호 목록 켜고 끄기
  toggleList(view, kind) {
    const re = kind === 'number' ? /^(\s*)\d{1,9}[.)][ \t]+/ : /^(\s*)[-*+][ \t]+(?!\[[ xX]\])/;
    const { state } = view;
    const lines = [];
    for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.push(state.doc.line(l).text);
    const body = (l) => l.replace(/^(\s{0,3}>[ \t]?)*/, '');
    const all = lines.some((l) => body(l).trim()) && lines.filter((l) => body(l).trim()).every((l) => re.test(body(l)));       // 빈 줄뿐이면 켠다
    let n = 0;
    mapSelectedLines(view, keepQuote((line) => {
      if (all) return line.replace(re, '$1');
      const ind = /^\s*/.exec(line)[0];
      const rest = line.slice(ind.length).replace(/^([-*+]|\d{1,9}[.)])[ \t]+/, '');
      return ind + (kind === 'number' ? (++n) + '. ' : '- ') + rest;
    }), true);
  },
  tableOp: (view, op) => tableOp(view, op),
  // 커서가 있는 표 { header, align, body, cols, row(줄 번호: 0 머리 · 1 구분 · 2부터 몸통), col } · 표를 고친다 (계획표 명령)
  tableInfo: (view) => tableAt(view.state, view.state.selection.main.head),
  tableEdit: (view, fn) => editTable(view, view.state.selection.main.head, fn),
  foldToggle: (view) => toggleFold(view),
  foldAll: (view) => foldAll(view),
  unfoldAll: (view) => unfoldAll(view)
};

/* ------------------------------------------------------------------
 * 한국어 문구 (찾기 상자 등)
 * ------------------------------------------------------------------ */
const phrases = EditorState.phrases.of({
  'Find': '찾기', 'Replace': '바꿀 내용', 'next': '다음', 'previous': '이전', 'all': '모두 선택',
  'match case': '대소문자 구분', 'regexp': '정규식', 'by word': '단어 단위', 'replace': '바꾸기',
  'replace all': '모두 바꾸기', 'close': '닫기', 'current match': '현재 항목', 'on line': '줄',
  'Go to line': '줄로 이동', 'go': '이동'
});

/* ------------------------------------------------------------------
 * 편집기 만들기
 * ------------------------------------------------------------------ */
// 초점이 편집기에 없는데 온 편집 사건은 막는다
function outOfFocus(e, view) {
  if (view.dom.contains(view.root.activeElement)) return false;
  e.preventDefault();
  return true;
}

export function create(opts) {
  const o = Object.assign({
    livePreview: true,
    resolveLink: () => true,
    resolveImage: (url) => url,
    renderEmbed: (target) => escHtml(target),
    renderMath: (tex) => escHtml(tex),
    renderProperties: null,
    renderInline: (src) => escHtml(src),
    renderBlock: (src) => escHtml(src),
    highlightColor: () => null,
    calloutInfo: () => ({ color: '2, 122, 255' }),
    calloutIcon: () => '',
    noteNames: () => [],
    linkTargets: () => [],
    noteHeadings: () => [],
    noteBlocks: () => [],
    tags: () => [],
    fuzzy: null,
    autoPair: true,
    onChange: () => {},
    onLink: () => {},
    onTag: () => {}
  }, opts);

  const liveCompartment = new Compartment();
  const states = new Map();   // 경로 → EditorState (노트마다 되돌리기 기록을 따로 가진다)
  let currentPath = null;
  let silent = false;
  // 옛 글 → 새 글의 바뀐 곳만 (js/text.js). 없으면 통째로
  const textChanges = (from, to) => (o.textChanges ? o.textChanges(from, to) : { from: 0, to: from.length, insert: to });

  if (!o.findLanguage) o.findLanguage = findLanguage;
  const completionSources = fluoriteCompletions(o);

  // 글자를 고른 채로 * = ~ ` 등을 치면 감싼다 (Obsidian 의 "마크다운 기호 짝 맞추기")
  const WRAP = { '*': '*', '_': '_', '=': '=', '~': '~', '`': '`', '+': '+', '$': '$', '%': '%', '^': '^', '"': '"', '(': ')', '[': ']', '{': '}' };
  const wrapSelection = EditorView.inputHandler.of((view, from, to, text) => {
    if (!o.autoPair || !WRAP[text] || view.state.selection.ranges.every((r) => r.empty)) return false;
    view.dispatch(view.state.changeByRange((r) => {
      if (r.empty) return { changes: { from: r.from, insert: text }, range: EditorSelection.cursor(r.from + 1) };
      return {
        changes: [{ from: r.from, insert: text }, { from: r.to, insert: WRAP[text] }],
        range: EditorSelection.range(r.from + 1, r.to + 1)
      };
    }));
    return true;
  });
  const pairCompartment = new Compartment();
  const langCompartment = new Compartment();
  const markdownLang = () => markdown({
    base: commonmarkLanguage,
    extensions: [Strikethrough, TaskList, FluoriteMarkdown].concat(o.tables === false ? [] : [FluoriteTable]),
    codeLanguages: (info) => findLanguage(info)
  });
  // 설정 창에서 바꾸는 편집기 옵션
  const optCompartment = new Compartment();
  const optionExtensions = () => [
    o.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
    o.wrap === false ? [] : EditorView.lineWrapping,
    o.activeLine ? highlightActiveLine() : [],
    indentUnit.of(o.indent === 'tab' || !o.indent ? '\t' : ' '.repeat(+o.indent)),
    EditorState.tabSize.of(o.indent === 'tab' || !o.indent ? (+o.tabSize || 4) : +o.indent),
    o.focusMode ? focusMode : [],
    // 접기 (Obsidian 의 제목 접기 · 들여쓰기 접기): 제목은 다음 같은 수준 제목까지, 목록·코드 블록·인용은 통째로
    codeFolding({ placeholderText: '…' }),
    o.foldGutter === false ? [] : foldGutter({
      markerDOM(open) {
        const m = document.createElement('span');
        m.className = 'cm-fl-fold-marker' + (open ? ' is-open' : ' is-closed');
        m.title = open ? '접기' : '펼치기';
        return m;
      }
    }),
    o.typewriter ? typewriter : [],
    o.autocomplete === false ? [] : autocompletion({ override: completionSources, icons: false, addToOptions: [{ render: completionIcon, position: 20 }], maxRenderedOptions: 80, defaultKeymap: true }),
    EditorView.contentAttributes.of({ spellcheck: o.spellcheck ? 'true' : 'false' })
  ];
  const pairing = () => (o.autoPair ? [
    closeBrackets(),
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"'] } }]),
    keymap.of(closeBracketsKeymap)
  ] : []);

  const live = () => !!o.livePreview, grid = () => !!o.livePreview && o.tableGrid !== false;
  const extensions = () => [
    history(),
    soundSelection,
    placer,
    blockEdges(live, grid),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    unitSlot.of([]),
    optCompartment.of(optionExtensions()),
    latexSuite(() => o.latex, () => o.renderMath),
    phrases,
    langCompartment.of(markdownLang()),
    syntaxHighlighting(highlightStyle),
    search({ top: true }),
    highlightSelectionMatches(),
    wrapSelection,
    pairCompartment.of(pairing()),
    placeholder(o.placeholder || ''),
    focusField,
    EditorView.focusChangeEffect.of((state, focusing) => setFocus.of(focusing)),
    focusSync,
    liveCompartment.of(o.livePreview ? livePreview(o) : []),
    // 말풍선(수식 미리보기 · 자동완성 등)이 놓일 곳은 편집 영역 안 – 창 기준이면 문서 맨 위 수식의 미리보기가 제목 · 탭을 덮는다
    //  (편집기의 .cm-scroller 는 글 높이만큼이라 짧은 노트에서는 자리가 없다 → 실제로 스크롤되는 바깥 상자를 기준으로)
    tooltips({ tooltipSpace: (view) => {
      let el = view.dom.parentElement;
      while (el && el !== document.body && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
      const r = el && el !== document.body ? el.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      // 위쪽은 글이 시작하는 곳까지 (노트 제목을 덮지 않게 – 첫 줄 수식의 미리보기는 아래로)
      return { top: Math.max(0, r.top, view.scrollDOM.getBoundingClientRect().top), left: 0, bottom: Math.min(innerHeight, r.bottom), right: innerWidth };
    } }),
    // 자동완성 목록이 열려 있으면 Tab 도 고르기 (들여쓰기 · 표 칸 옮기기보다 먼저)
    Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
    Prec.highest(keymap.of([{ key: 'ArrowDown', run: (v) => grid() && enterGrid(v, true) }, { key: 'ArrowUp', run: (v) => grid() && enterGrid(v, false) }, { key: 'Enter', run: tableEnter, shift: tableBreak }, { key: 'Tab', run: tableTab(1), shift: tableTab(-1) }])),
    Prec.highest(keymap.of([emptyItemEnter, blockEnter(() => o.autoPair), itemEnter, styledEnter].map((run) => ({ key: 'Enter', run })).concat(
      { key: 'Shift-Enter', run: softEnter }, [pairBackspace, innerBackspace(live), edgeBackspace(live, grid), joinPrev, markBackspace].map((run) => ({ key: 'Backspace', run })), [innerDelete(live), edgeDelete(live, grid), joinNext].map((run) => ({ key: 'Delete', run }))))),
    Prec.high(fenceOver(() => o.autoPair)),
    keymap.of([
      { key: 'Tab', run: indentLines(1), shift: indentLines(-1) },
      { key: 'Alt-ArrowUp', run: moveItems(-1), shift: copyItems(-1) }, { key: 'Alt-ArrowDown', run: moveItems(1), shift: copyItems(1) }, { key: 'Shift-Mod-k', run: deleteItems },
      ...completionKeymap,
      ...foldKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap.filter((k) => !['Mod-i', 'Mod-Enter', 'Mod-[', 'Mod-]'].includes(k.key))
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !silent && currentPath != null) o.onChange(currentPath, u.state.doc.toString());
      if (u.selectionSet && !u.docChanged && o.onSelection) o.onSelection(u.state.selection.main);
    }),
    // 초점이 편집기 밖(떠 있는 창의 단추 · 파일 목록)인데도 Chrome 은 Ctrl+Z 를 “마지막에 고친 글”로, Ctrl+X 를 고른 자리가 남은 글로 보낸다 – 보지 않는 노트가 바뀌었다
    Prec.highest(EditorView.domEventHandlers({ beforeinput: outOfFocus, cut: outOfFocus })),
    EditorView.domEventHandlers({
      // 그림 붙여넣기 · 파일 끌어다 놓기 → 앱이 보관함에 저장하고 ![[…]] 를 넣는다
      paste(e, view) {
        const list = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((f) => /^image\//.test(f.type));
        if (!list.length && o.pasteLink !== false && e.clipboardData) {
          // 글자를 고른 채 주소를 붙여 넣으면 [고른 글](주소) – Obsidian · Typora · Notion 처럼
          const url = (e.clipboardData.getData('text/plain') || '').trim();
          const sel = view.state.selection.main;
          const picked = view.state.sliceDoc(sel.from, sel.to);
          if (!sel.empty && /^(https?|ftp|mailto|obsidian|file):[^\s<>]+$/i.test(url) && !/\n/.test(picked) && !/^(https?|ftp):/i.test(picked.trim())
            && view.state.selection.ranges.length === 1 && !inCodeAt(view.state, sel.from)) {
            e.preventDefault();
            const ins = '[' + picked + '](' + (/[()\s]/.test(url) ? '<' + url + '>' : url) + ')';
            view.dispatch({ changes: { from: sel.from, to: sel.to, insert: ins }, selection: { anchor: sel.from + ins.length }, userEvent: 'input.paste', scrollIntoView: true });
            return true;
          }
        }
        // ChatGPT · 논문 · LaTeX 에서 복사한 \( … \) · \[ … \] 수식 → $ … $ · $$ … $$
        if (!list.length && e.clipboardData && o.pasteMath !== false && view.state.selection.ranges.length === 1 && !inCodeAt(view.state, view.state.selection.main.from)) {
          const raw = e.clipboardData.getData('text/plain') || '';
          const conv = convertLatexDelims(raw);
          if (conv !== raw) {
            e.preventDefault();
            const sel = view.state.selection.main;
            view.dispatch({ changes: { from: sel.from, to: sel.to, insert: conv }, selection: { anchor: sel.from + conv.length }, userEvent: 'input.paste', scrollIntoView: true });
            return true;
          }
        }
        if (!list.length || !o.onFiles) return false;
        e.preventDefault();
        o.onFiles(list, view.state.selection.main.head, true);
        return true;
      },
      drop(e, view) {
        const list = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => !/\.(md|markdown|txt)$/i.test(f.name));
        if (!list.length || !o.onFiles) return false;
        e.preventDefault();
        e.stopPropagation();
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        o.onFiles(list, pos == null ? view.state.selection.main.head : pos, false);
        return true;
      },
      mousedown(e, view) {
        if (e.button !== 0 && e.button !== 1) return false;
        const a = e.target.closest && e.target.closest('.cm-fl-table a, .cm-fl-html-block a, .cm-fl-inline-widget a');
        if (a) {
          const newTab = e.ctrlKey || e.metaKey || e.button === 1;
          const href = a.getAttribute('href') || '';
          if (a.classList.contains('tag') && a.dataset.tag) { e.preventDefault(); o.onTag(a.dataset.tag); return true; }
          if (a.dataset.href != null) { e.preventDefault(); o.onLink({ type: 'internal', target: a.dataset.href, newTab }); return true; }
          if (/^[a-z][a-z0-9+.-]*:/i.test(href)) { e.preventDefault(); o.onLink({ type: 'external', target: href, newTab }); return true; }
        }
        const el = e.target.closest && e.target.closest('[data-fl-href],[data-fl-url],[data-fl-tag]');
        if (!el) return false;
        e.preventDefault();
        const newTab = e.ctrlKey || e.metaKey || e.button === 1;
        if (el.dataset.flHref != null) o.onLink({ type: 'internal', target: el.dataset.flHref, newTab });
        else if (el.dataset.flUrl != null) o.onLink({ type: 'external', target: el.dataset.flUrl, newTab });
        else o.onTag(el.dataset.flTag);
        return true;
      }
    })
  ];

  // 자리 맞추기: pos 둘레가 그려지면 diff() 만큼 바깥 상자를 굴린다. 새로 그린 줄의 높이가 어림과 달라 어긋나면 몇 번 더
  //  (scrollIntoView 에 맡기면 여백을 편집기 높이로 잘라서, 짧은 노트로 돌아올 때 제목이 위로 밀려 있었다)
  //  그사이 사람이 굴리거나 치거나 다른 곳으로 가라는 명령이 오면 그만둔다
  let placing = null, placeNo = 0;
  // 그 자리의 글줄 위쪽 (scrollHandler 안에서는 coordsAtPos 를 부를 수 없어 그 안쪽 함수를 쓴다)
  const rowTop = (at) => { const pos = Math.min(at, view.state.doc.length), c = view.docView.coordsAt(pos, 1); return c ? c.top : view.lineBlockAt(pos).top + view.documentTop; };
  const placer = EditorView.scrollHandler.of((v, range) => {
    const p = placing; placing = null; placeNo++;
    if (!p || p.pos !== range.head) return false;
    p.run(placeNo); return true;
  });
  function place(pos, scroller, diff, done) {
    const run = (no) => {
      const stir = ['wheel', 'touchstart', 'mousedown', 'keydown'], quit = () => { placeNo++; };
      stir.forEach((t) => document.addEventListener(t, quit, { capture: true, passive: true }));
      const turn = (n) => {
        const on = no === placeNo && scroller.clientHeight > 0;
        if (on) { const d = diff(); if (Math.abs(d) > 0.5) scroller.scrollTop += d; }
        if (on && n) { requestAnimationFrame(() => turn(n - 1)); return; }
        stir.forEach((t) => document.removeEventListener(t, quit, { capture: true }));
        if (on && done) done();
      };
      turn(4);
    };
    placing = { pos, run };
    view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) });
  }

  const view = new EditorView({ parent: o.parent, dispatchTransactions: dispatchSound, state: EditorState.create({ doc: '', extensions: extensions() }) });
  steadyScroll(view);

  // 상태를 통째로 갈아 끼운다 (노트 바꾸기)
  //   안드로이드 크롬 · 웹뷰에서는 자판과 EditContext 로 글을 주고받는데, view.setState 는 그 안의 글 · 커서를 앞 노트 것으로 둔다
  //   → 노트를 바꾸고 화면을 짚지 않은 채 치면 글자가 사라지거나 엉뚱한 자리에 들어갔고, 자판은 앞 노트의 글을 보고 낱말을 고쳤다
  //   떼면서 치던 글자(조합)를 끝내고, 새 글로 맞춘 다음 다시 붙인다
  const setState = (state) => {
    placing = null; placeNo++;       // 앞 노트의 자리 맞추기는 그만
    const ec = view.observer && view.observer.editContext, dom = view.contentDOM;
    if (ec) dom.editContext = null;
    view.setState(state);
    if (!ec) return;
    ec.composing = ec.pendingContextChange = null;
    ec.reset(view.state);
    if (view.state.facet(EditorView.editable)) dom.editContext = ec.editContext;
  };
  // 편집기를 비운다 – 닫거나 다시 잠근 노트의 글이 화면 뒤에 남지 않게
  const blank = () => {
    currentPath = null;
    silent = true;
    setState(EditorState.create({ doc: '', extensions: extensions() }));
    silent = false;
  };
  const api = {
    view,
    commands,
    get path() { return currentPath; },
    // 노트 열기: 이전에 열었던 노트면 되돌리기 기록과 커서를 그대로 살린다
    // at: 처음 여는 노트의 커서 자리 (앱을 다시 켰을 때). 없으면 속성 아래의 글 맨 앞
    open(path, text, at) {
      if (currentPath != null) states.set(currentPath, view.state);
      currentPath = path;
      let st = states.get(path);
      silent = true;
      if (st) {
        setState(st);
        const old = st.doc.toString();
        if (old !== text) view.dispatch({ changes: textChanges(old, text), annotations: Transaction.addToHistory.of(false) });
      } else {
        setState(EditorState.create({ doc: text, selection: { anchor: at == null ? startPos(text) : Math.min(at, text.length) }, extensions: extensions() }));
      }
      // 새 상태는 포커스를 모른다 – 편집기에 포커스가 있는 채로 노트를 바꾸면(링크 클릭 등) 알려 줘야 커서 줄이 원문으로 보인다
      if (view.state.field(focusField, false) !== view.hasFocus) view.dispatch({ effects: setFocus.of(view.hasFocus) });
      silent = false;
    },
    // 편집기 밖에서 내용이 바뀌었을 때 (링크 이름 바꾸기 · 체크 상자 · 다른 프로그램 · 동기화). 바뀐 곳만 바꿔 커서 · 고른 글 · 접은 제목이 그대로 있다
    //   external: 앱 밖에서 온 글 – Ctrl+Z 로 되돌리면 다른 기기에서 쓴 글이 지워지므로 되돌리기 기록에 넣지 않는다
    replaceText(path, text, external) {
      const spec = (st) => {
        const old = st.doc.toString();
        return old === text ? null : Object.assign({ changes: textChanges(old, text) }, external ? { annotations: Transaction.addToHistory.of(false) } : {});
      };
      if (path === currentPath) {
        const t = spec(view.state);
        if (!t) return;
        silent = true;
        view.dispatch(t);
        silent = false;
      } else if (states.has(path)) {
        const st = states.get(path), t = spec(st);
        if (t) states.set(path, st.update(t).state);
      }
    },
    // 보관함을 바꿀 때: 열었던 노트의 상태(되돌리기 기록 · 커서)를 모두 버린다
    reset() { states.clear(); blank(); },
    rename(from, to) {
      if (states.has(from)) { states.set(to, states.get(from)); states.delete(from); }
      if (currentPath === from) currentPath = to;
    },
    forget(path) { states.delete(path); if (currentPath === path) blank(); },
    close() { if (currentPath != null) states.set(currentPath, view.state); blank(); },
    getText() { return view.state.doc.toString(); },
    focus() { view.focus(); },
    toStart() { toStart(view); },
    // 그 높이에 격자 표가 있으면 가장 가까운 칸으로 (표 옆 여백을 눌렀을 때)
    enterTable(x, y) { return grid() && gridNear(view, x, y); },
    hasFocus() { return view.hasFocus; },
    setLivePreview(on) {
      o.livePreview = on;
      view.dispatch({ effects: liveCompartment.reconfigure(on ? livePreview(o) : []) });
      // 저장된 다른 노트 상태는 다음에 열 때 새 설정으로 바뀐다
      for (const [p, st] of states) states.set(p, st.update({ effects: liveCompartment.reconfigure(on ? livePreview(o) : []) }).state);
    },
    refresh() { view.dispatch({ effects: refresh.of(null) }); },
    // { lineNumbers, indent: 'tab'|'2'|'4', autocomplete, spellcheck, tables }
    setOptions(next) {
      const langChanged = 'tables' in next && (next.tables !== false) !== (o.tables !== false);
      Object.assign(o, next);
      const effs = () => [optCompartment.reconfigure(optionExtensions())].concat(langChanged ? [langCompartment.reconfigure(markdownLang())] : []);
      view.dispatch({ effects: effs() });
      for (const [p, st] of states) states.set(p, st.update({ effects: effs() }).state);
    },
    setAutoPair(on) {
      o.autoPair = on;
      view.dispatch({ effects: pairCompartment.reconfigure(pairing()) });
      for (const [p, st] of states) states.set(p, st.update({ effects: pairCompartment.reconfigure(pairing()) }).state);
    },
    // 자리를 옮긴 횟수 – 미뤄 둔 “보던 자리로”가 그사이 온 이동(찾은 줄로 가기 · 사람이 굴림)을 덮지 않게 견준다
    //  (이동은 다음 화면을 그릴 때 처리되므로 기다리는 것도 센다)
    get moves() { return placeNo + (view.viewState.scrollTarget ? 1 : 0); },
    // 편집기에서 그 줄(0부터)의 위쪽 높이 – 글 맨 위가 0, 줄이 없으면 글의 끝. 편집기를 숨긴 뒤에도 재어 둔 높이
    heightOf(line) {
      const d = view.state.doc;
      return line == null || line >= d.lines ? view.lineBlockAt(d.length).bottom : view.lineBlockAt(d.line(line + 1).from).top;
    },
    scrollToLine(line, select) {
      const l = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, line + 1)));
      view.dispatch({
        effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 24 }),
        selection: select ? { anchor: l.from } : undefined
      });
    },
    cursorLine() { return view.state.doc.lineAt(view.state.selection.main.head).number - 1; },
    // 보던 자리를 글 위치로 기억해 두었다가 나중에 그 자리에 다시 놓는다: 커서가 보이면 커서가 있는 글줄, 아니면 맨 위에 걸린 글줄
    //  { pos, off: 그 글줄이 창 위에서 떨어진 거리(위로 지나갔으면 음수) – 편집기로 돌아올 때
    //    h, at: 글 맨 위에서 h 만큼 내려온 곳이 창 위에서 at 만큼 떨어져 있다 – 읽기 화면과 맞출 때 (고치는 표 칸 · 커서 줄, 아니면 창 맨 위)
    //    line, top: 그 줄(문단 · 표)의 번호와 창 위에서 떨어진 거리 }
    //  (픽셀 위치 scrollTop 은 못 쓴다 – 안 그린 곳은 어림한 높이라, 노트를 바꿨다 돌아오거나 위젯이 그려지면 엉뚱한 곳을 가리킨다)
    anchor(scroller) {
      const rect = scroller.getBoundingClientRect(), head = view.state.selection.main.head;
      let pos = head;
      const c = view.coordsAtPos(head), cursor = !!c && c.bottom > rect.top + 4 && c.top < rect.top + scroller.clientHeight - 24;
      // 막 굴려서 그 줄이 아직 그려지지 않았으면 글자 자리를 못 찾고 오류가 난다 → 줄 맨 앞으로 (탭 바꾸기까지 막히지 않게)
      if (!cursor) try { pos = view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 2, y: rect.top + 6 }, false); } catch { pos = view.lineBlockAtHeight(rect.top + 6 - view.documentTop).from; }
      const block = view.lineBlockAt(pos), y = rowTop(pos), cell = view.contentDOM.querySelector('.cm-fl-tcell.is-editing');
      const eye = cell ? Math.max(rect.top, cell.getBoundingClientRect().top) : cursor ? y : rect.top;
      return { pos, off: y - rect.top, h: eye - view.documentTop, at: eye - rect.top, line: view.state.doc.lineAt(block.from).number - 1, top: block.top + view.documentTop - rect.top, cursor };
    },
    restoreAnchor(a, scroller, done) {
      if (!a) return;
      const pos = Math.min(a.pos, view.state.doc.length), off = Math.min(a.off, Math.max(0, scroller.clientHeight - 48));
      place(pos, scroller, () => rowTop(pos) - scroller.getBoundingClientRect().top - off, done);
    },
    // 읽기 화면에서 보던 곳(spot, app.js 의 previewSpot)을 창 맨 위에
    showSpot(s, scroller, done) {
      const h = () => { const a = api.heightOf(s.line); return s.above != null ? a - s.above : a + (api.heightOf(s.next) - a) * s.part; };
      place(view.state.doc.line(Math.min(view.state.doc.lines, s.line + 1)).from, scroller, () => view.documentTop + h() - scroller.getBoundingClientRect().top, done);
    },
    run(name, ...args) { return commands[name](view, ...args); }
  };
  return api;
}
