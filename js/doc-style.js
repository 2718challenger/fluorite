/* Fluorite 문서(미리보기·내보내기) 서식 – Obsidian 읽기 보기 기본값을 따른다.
   앱과 HTML 내보내기에서 같은 CSS 를 쓴다. */
(function () {
  'use strict';
  var CSS = [
    '.markdown-preview{font-family:var(--font-text);font-size:var(--font-size);line-height:var(--line-height);color:var(--text-normal);overflow-wrap:break-word;word-break:keep-all}',
    '.markdown-preview>*:first-child{margin-top:0}',
    '.markdown-preview p,.markdown-preview ul,.markdown-preview ol,.markdown-preview blockquote,.markdown-preview pre,.markdown-preview .fl-block,.markdown-preview details{margin:0 0 1em}',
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
    '.markdown-preview u{text-decoration:underline;text-decoration-color:var(--ul);text-decoration-thickness:.1em;text-underline-offset:.2em}',
    '.markdown-preview s{color:var(--text-muted)}',
    '.markdown-preview ruby{ruby-position:over}',
    '.markdown-preview rt{font-size:.55em;color:var(--text-muted)}',
    '.markdown-preview code{font-family:var(--font-mono);font-size:.875em;color:var(--text-normal);background:var(--code-bg);border-radius:var(--radius-s);padding:.1em .25em}',
    '.markdown-preview pre{background:var(--code-bg);border-radius:var(--radius-s);padding:12px 16px;overflow-x:auto;line-height:1.5}',
    '.markdown-preview pre code{background:none;padding:0}',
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
    '.markdown-preview table{border-collapse:collapse;margin:0 0 1em}',
    '.markdown-preview th,.markdown-preview td{border:1px solid var(--border);padding:4px 8px}',
    '.markdown-preview kbd{font-family:var(--font-mono);font-size:.85em;padding:.1em .4em;border:1px solid var(--border);border-bottom-width:2px;border-radius:var(--radius-s);background:var(--bg-primary-alt)}',
    '.markdown-preview details{border:1px solid var(--border);border-radius:var(--radius-s);padding:.5em 1em}',
    '.markdown-preview summary{cursor:pointer;font-weight:var(--bold-weight)}',
    '.markdown-preview .fl-block>pre{margin:0}'
  ].join('\n');

  // 내보낸 HTML 문서가 앱 없이도 보이도록 라이트 테마 변수를 함께 넣는다.
  var EXPORT_VARS = ':root{--accent:hsl(152,58%,38%);--accent-hover:hsl(152,58%,44%);--font-text:"Segoe UI",-apple-system,"Apple SD Gothic Neo","Malgun Gothic","맑은 고딕",sans-serif;' +
    '--font-mono:ui-monospace,Consolas,monospace;--font-size:16px;--line-height:1.5;--h1-size:1.802em;--h2-size:1.602em;--h3-size:1.424em;--h4-size:1.266em;--h5-size:1.125em;--h6-size:1em;' +
    '--bold-weight:600;--radius-s:4px;--text-normal:#222;--text-muted:#5c5c5c;--text-faint:#ababab;--heading:#222;--border:#e0e0e0;--code-bg:#fafafa;--bg-primary-alt:#fafafa;' +
    '--hl:rgba(224,172,0,.4);--ul:hsl(152,62%,34%);--link:hsl(152,62%,34%);--text-on-accent:#fff}' +
    'body{margin:0;background:#fff}main{max-width:700px;margin:0 auto;padding:48px 24px 96px}' +
    'h1.fl-title{font:700 calc(16px*1.802)/1.2 var(--font-text);color:var(--heading);margin:0 0 .5em}';

  window.FL_DOC_CSS = CSS;
  window.FL_EXPORT_CSS = EXPORT_VARS + CSS;
  var el = document.createElement('style');
  el.id = 'fl-doc-style';
  el.textContent = CSS;
  document.head.appendChild(el);
})();
