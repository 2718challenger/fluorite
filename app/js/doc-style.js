/* Fluorite 문서(미리보기·내보내기) 서식 – Obsidian 읽기 보기 기본값을 따른다.
   앱과 HTML 내보내기에서 같은 CSS 를 쓴다. */
(function () {
  'use strict';
  var CSS = [
    '.markdown-preview{font-family:var(--font-text);font-size:var(--font-size);line-height:var(--line-height);color:var(--text-normal);overflow-wrap:break-word;word-break:keep-all}',
    '.markdown-preview>*:first-child{margin-top:0}',
    '.markdown-preview p,.markdown-preview ul,.markdown-preview ol,.markdown-preview blockquote,.markdown-preview pre,.markdown-preview .fl-block,.markdown-preview details{margin:0 0 var(--p-spacing,1em)}',
    '.markdown-preview h1,.markdown-preview h2,.markdown-preview h3,.markdown-preview h4,.markdown-preview h5,.markdown-preview h6{color:var(--heading);line-height:1.2;margin:1.2em 0 .5em;font-weight:600}',
    '.markdown-preview h1{font-size:var(--h1-size);font-weight:700}',
    '.markdown-preview h2{font-size:var(--h2-size)}',
    '.markdown-preview h3{font-size:var(--h3-size)}',
    '.markdown-preview h4{font-size:var(--h4-size)}',
    '.markdown-preview h5{font-size:var(--h5-size)}',
    '.markdown-preview h6{font-size:var(--h6-size)}',
    '.markdown-preview strong{font-weight:var(--bold-weight)}',
    '.markdown-preview a{color:var(--link);text-decoration:underline;text-underline-offset:2px}',
    '.markdown-preview a:hover{color:var(--accent-hover)}',
    '.markdown-preview a.internal-link{cursor:pointer}',
    '.markdown-preview a.internal-link.is-unresolved{opacity:.7}',
    '.markdown-preview mark{color:var(--text-normal);background:var(--hl)}',
    /* 형광펜 색 (=={red}…==) – 편집기와 읽기 보기 공통 */
    'mark.hl-red,.hl-red{--hl-rgb:251,70,76}', 'mark.hl-orange,.hl-orange{--hl-rgb:233,151,63}', 'mark.hl-yellow,.hl-yellow{--hl-rgb:255,208,0}',
    'mark.hl-green,.hl-green{--hl-rgb:68,207,110}', 'mark.hl-cyan,.hl-cyan{--hl-rgb:83,223,221}', 'mark.hl-blue,.hl-blue{--hl-rgb:2,122,255}',
    'mark.hl-purple,.hl-purple{--hl-rgb:168,130,255}', 'mark.hl-pink,.hl-pink{--hl-rgb:250,153,205}', 'mark.hl-gray,.hl-gray{--hl-rgb:158,158,158}',
    '.markdown-preview mark[class*="hl-"],.cm-fl-mark[class*="hl-"]{background:rgba(var(--hl-rgb),.35)}',
    '.markdown-preview u{text-decoration:underline;text-decoration-color:var(--ul);text-decoration-thickness:.1em;text-underline-offset:.2em}',
    '.markdown-preview s{color:var(--text-muted)}',
    '.markdown-preview ruby{ruby-position:over}',
    'ruby.ruby-under{-webkit-ruby-position:after;ruby-position:under}',
    'ruby.ruby-under>ruby{-webkit-ruby-position:before;ruby-position:over}',
    '.markdown-preview rt{font-size:.55em;color:var(--text-muted)}',
    '.markdown-preview code{font-family:var(--font-mono);font-size:.875em;color:var(--text-normal);background:var(--code-bg);border-radius:var(--radius-s);padding:.1em .25em}',
    '.markdown-preview pre{background:var(--code-bg);border-radius:var(--radius-s);padding:12px 16px;overflow-x:auto;line-height:1.5}',
    '.markdown-preview pre code{background:none;padding:0}',
    /* 함수 그래프 · 다이어그램 */
    '.markdown-preview .fl-graph,.markdown-preview .fl-mermaid{margin:0 0 var(--p-spacing,1em);text-align:center}',
    '.fl-graph svg{max-width:100%;height:auto;color:var(--text-normal)}',
    '.fl-graph-note,.fl-graph-error,.fl-mermaid-error{font-size:.85em;color:var(--text-muted);text-align:left}',
    '.fl-graph-error{padding:12px 16px;border:1px dashed var(--text-faint,#999);border-radius:var(--radius-s)}',
    '.fl-mermaid svg{max-width:100%;height:auto}',
    '.fl-mermaid .fl-mermaid-src{text-align:left}',
    '.fl-mermaid:not(.is-drawn):not([data-done]) .fl-mermaid-src{opacity:.5}',
    '.markdown-preview blockquote{margin-left:0;margin-right:0;padding:0 0 0 24px;border-left:2px solid var(--accent)}',
    '.markdown-preview blockquote>:last-child{margin-bottom:0}',
    '.markdown-preview ul,.markdown-preview ol{padding-left:2em}',
    '.markdown-preview li{margin:0}',
    '.markdown-preview li>p{margin:0 0 .5em}',
    '.markdown-preview li::marker{color:var(--text-faint)}',
    '.markdown-preview ul ul,.markdown-preview ol ol,.markdown-preview ul ol,.markdown-preview ol ul{margin:0}',
    '.markdown-preview li.task-list-item{list-style:none}',
    '.markdown-preview li.task-list-item.is-checked{color:var(--text-muted);text-decoration:line-through}',
    '.markdown-preview .task-list-item-checkbox{appearance:none;-webkit-appearance:none;width:15px;height:15px;margin:0 .5em 0 -1.4em;vertical-align:-2px;border:1px solid var(--text-faint);border-radius:var(--radius-s);cursor:pointer;position:relative;background:transparent}',
    '.markdown-preview .task-list-item-checkbox:hover{border-color:var(--text-muted)}',
    '.markdown-preview .task-list-item-checkbox:checked{background:var(--accent);border-color:var(--accent)}',
    '.markdown-preview .task-list-item-checkbox:checked::after{content:"";position:absolute;left:4px;top:1px;width:4px;height:8px;border:solid var(--text-on-accent);border-width:0 2px 2px 0;transform:rotate(45deg)}',
    '.markdown-preview hr{border:0;border-top:2px solid var(--border);margin:2em 0}',
    '.markdown-preview img{max-width:100%}',
    '.fl-figure{display:inline-flex;flex-direction:column;align-items:center;max-width:100%;vertical-align:top}.fl-figcaption{display:block;margin-top:4px;font-size:.875em;color:#666;text-align:center}',
    '.markdown-preview table{border-collapse:collapse;margin:0 0 1em}',
    '.fl-timetable{overflow-x:auto;margin:0 0 1em}.fl-timetable table{border-collapse:separate;border-spacing:3px;width:100%;table-layout:fixed}.fl-timetable th,.fl-timetable td{border:0!important;border-radius:6px;padding:6px 4px;text-align:center;vertical-align:middle}.fl-timetable thead th,.fl-timetable tbody th{background:none!important;color:#666}.fl-timetable tbody th small{display:block;font-weight:400;font-size:.8em}.fl-timetable td{background:var(--tt-color,transparent);color:#222}.fl-timetable td:empty{background:#f3f3f3}.fl-timetable .fl-tt-break td{background:none;color:#888;letter-spacing:.3em}',
    '.markdown-preview th,.markdown-preview td{border:1px solid var(--table-border,var(--border));padding:4px 8px;line-height:1.3;vertical-align:top}',
    '.markdown-preview kbd{font-family:var(--font-mono);font-size:.85em;padding:.1em .4em;border:1px solid var(--border);border-bottom-width:2px;border-radius:var(--radius-s);background:var(--bg-primary-alt)}',
    '.markdown-preview details{border:1px solid var(--border);border-radius:var(--radius-s);padding:.5em 1em}',
    '.markdown-preview summary{cursor:pointer;font-weight:var(--bold-weight)}',
    '.markdown-preview .fl-block>pre{margin:0}',
    /* 코드 블록: 오른쪽 위 언어 이름, 복사 단추 */
    '.markdown-preview .fl-code{position:relative;margin:0 0 1em}',
    '.markdown-preview .fl-code>pre{margin:0}',
    '.markdown-preview .fl-code-lang{position:absolute;top:10px;right:14px;font-family:var(--font-text);font-size:12px;color:var(--text-muted);pointer-events:none}',
    '.markdown-preview .fl-code-copy{position:absolute;top:6px;right:8px;opacity:0;border:1px solid var(--border);background:var(--bg-primary,#fff);color:var(--text-muted);border-radius:4px;font-size:12px;padding:2px 8px;cursor:pointer}',
    '.markdown-preview .fl-code:hover .fl-code-copy{opacity:1}',
    '.markdown-preview .fl-code:hover .fl-code-lang{opacity:0}',
    // 휴대폰 · 좁은 화면: 언어 이름 · 복사 단추를 코드 위 한 줄에 (오른쪽 위에 두면 첫 줄 글자를 덮는다). 마우스가 없으면 복사 단추는 늘 보이게
    '@media (pointer:coarse),(max-width:600px){.markdown-preview .fl-code>pre{padding-top:2.6em}.markdown-preview .fl-code-lang{top:10px;left:16px;right:auto}.markdown-preview .fl-code:hover .fl-code-lang{opacity:1}}',
    '@media (pointer:coarse){.markdown-preview .fl-code-copy{opacity:1;padding:4px 12px}}',
    /* 구문 강조 색 (편집기와 같다) */
    '.tok-comment{color:var(--code-comment);font-style:italic}',
    '.tok-keyword{color:var(--code-keyword)}',
    '.tok-string{color:var(--code-string)}',
    '.tok-number{color:var(--code-value)}',
    '.tok-type,.tok-function{color:var(--code-function)}',
    '.tok-property{color:var(--code-property)}',
    '.tok-operator{color:var(--code-operator)}',
    '.tok-tagname{color:var(--code-tag)}',
    '.tok-attr{color:var(--code-attr)}',
    '.tok-meta{color:var(--code-comment)}',
    '.tok-punct{color:var(--code-punctuation)}',
    '.tok-escape{color:var(--code-value)}',
    '.tok-invalid{color:var(--code-operator)}',
    /* 콜아웃 */
    '.markdown-preview .callout{--callout-color:2,122,255;background:rgba(var(--callout-color),.1);border-radius:4px;padding:12px 12px 12px 24px;margin:0 0 1em;overflow:hidden}',
    '.markdown-preview .callout-title{display:flex;align-items:center;gap:6px;color:rgb(var(--callout-color));font-weight:600;line-height:1.3}',
    '.markdown-preview .callout-icon{display:grid;flex:none}',
    '.markdown-preview .callout-content{margin-top:.5em}',
    '.markdown-preview .callout-content>:last-child{margin-bottom:0}',
    '.markdown-preview .callout-content:empty{display:none}',
    '.markdown-preview details.callout>summary{list-style:none;cursor:pointer}',
    '.markdown-preview details.callout>summary::-webkit-details-marker{display:none}',
    '.markdown-preview details.callout>summary::after{content:"";margin-left:auto;width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(-45deg);transition:transform .1s}',
    '.markdown-preview details.callout[open]>summary::after{transform:rotate(45deg)}',
    '.markdown-preview details.callout:not([open]) .callout-content{display:none}',
    '.callout-chip{display:inline-grid;color:rgb(var(--callout-color));margin-right:6px;vertical-align:-3px}',
    /* 태그 · 블록 ID · 임베드 · 수식 */
    '.markdown-preview a.tag{background:hsla(var(--accent-h,152),60%,46%,.15);color:var(--text-accent,var(--link));border-radius:2em;padding:.1em .55em;font-size:.875em;text-decoration:none}',
    '.markdown-preview .block-id{display:none}',
    '.markdown-embed{border-left:2px solid var(--accent);padding:2px 0 2px 16px;margin:0 0 1em}',
    '.markdown-embed-title{font-weight:600;color:var(--text-muted);font-size:.9em;margin-bottom:.4em;cursor:pointer}',
    '.markdown-embed-content>:last-child{margin-bottom:0}',
    '.embed.is-unresolved{color:var(--text-faint);border:1px dashed var(--border);border-radius:4px;padding:0 .4em;cursor:pointer}',
    '.markdown-preview .math-block{text-align:center;margin:0 0 1em;overflow-x:auto}',
    '.markdown-preview .math-display{display:block;text-align:center}',
    '.markdown-preview sup,.markdown-preview sub{font-size:.75em}',
    /* 표 · 각주 */
    '.markdown-preview table{border-collapse:collapse;margin:0 0 1em;display:block;overflow-x:auto;max-width:100%}',
    '.markdown-preview th{font-weight:600;color:var(--text-normal);background:transparent;text-align:start}',
    '.markdown-preview th,.markdown-preview td{border:1px solid var(--table-border,var(--border));padding:4px 8px;min-width:6ch;line-height:1.3;vertical-align:top}',
    '.markdown-preview .footnote-ref a{text-decoration:none}',
    '.markdown-preview .footnotes-sep{margin:2em 0 1em}',
    '.markdown-preview .footnotes{font-size:.9em;color:var(--text-muted)}',
    '.markdown-preview .footnote-backref{text-decoration:none}',
    // 속성 (YAML 머리말)
    '.markdown-preview .fl-properties{border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin:0 0 1.4em;font-size:.875em;line-height:1.5}',
    '.markdown-preview .fl-properties-title{color:var(--text-muted);font-size:.85em;font-weight:600;margin-bottom:6px}',
    '.markdown-preview .fl-properties.is-collapsed .fl-properties-title{margin:0}',
    '.markdown-preview .fl-prop-grid{display:grid;grid-template-columns:minmax(72px,max-content) 1fr;gap:4px 16px;align-items:center}',
    '.markdown-preview .fl-prop-key{color:var(--text-muted);overflow-wrap:anywhere}',
    '.markdown-preview .fl-prop-val{display:flex;flex-wrap:wrap;gap:4px;align-items:center;min-width:0;overflow-wrap:anywhere}',
    '.markdown-preview .fl-prop-text{white-space:pre-line}',
    '.markdown-preview .fl-prop-chip{display:inline-block;padding:0 8px;border-radius:999px;background:var(--code-bg);border:1px solid var(--border);text-decoration:none}',
    '.markdown-preview .fl-prop-empty{color:var(--text-faint)}',
    '.markdown-preview .fl-frontmatter-src{color:var(--text-muted)}'
  ].join('\n');

  // 내보낸 HTML 문서가 앱 없이도 보이도록 라이트 테마 변수를 함께 넣는다.
  var EXPORT_VARS = ':root{--accent:hsl(152,58%,38%);--accent-hover:hsl(152,58%,44%);--font-text:"Segoe UI",-apple-system,"Apple SD Gothic Neo","Malgun Gothic","맑은 고딕",sans-serif;' +
    '--font-mono:ui-monospace,Consolas,monospace;--font-size:16px;--line-height:1.5;--h1-size:1.802em;--h2-size:1.602em;--h3-size:1.424em;--h4-size:1.266em;--h5-size:1.125em;--h6-size:1em;' +
    '--bold-weight:600;--radius-s:4px;--text-normal:#222;--text-muted:#5c5c5c;--text-faint:#ababab;--heading:#222;--border:#e0e0e0;--code-bg:#fafafa;--bg-primary-alt:#fafafa;' +
    '--hl:rgba(224,172,0,.4);--ul:hsl(152,62%,34%);--link:hsl(152,62%,34%);--text-accent:hsl(152,62%,34%);--text-on-accent:#fff;--bg-primary:#fff;' +
    '--code-comment:#ababab;--code-function:#e0ac00;--code-keyword:#d53984;--code-operator:#e93147;--code-property:#00bfbc;--code-punctuation:#5c5c5c;' +
    '--code-string:#08b94e;--code-tag:#e93147;--code-value:#7852ee;--code-attr:#ec7500}' +
    'body{margin:0;background:#fff}main{max-width:700px;margin:0 auto;padding:48px 24px 96px}' +
    'h1.fl-title{font:700 calc(16px*1.802)/1.2 var(--font-text);color:var(--heading);margin:0 0 .5em}';

  window.FL_DOC_CSS = CSS;
  window.FL_EXPORT_CSS = EXPORT_VARS + CSS;
  var el = document.createElement('style');
  el.id = 'fl-doc-style';
  el.textContent = CSS;
  document.head.appendChild(el);
})();
