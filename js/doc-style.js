/* 형석 문서(미리보기·내보내기) 서식. 앱과 HTML 내보내기에서 같은 CSS 를 쓴다. */
(function () {
  'use strict';
  var CSS = [
    '.markdown-preview{font-family:var(--font-text);font-size:var(--font-size);line-height:var(--line-height);color:var(--text-normal);overflow-wrap:break-word;word-break:keep-all}',
    '.markdown-preview>*:first-child{margin-top:0}',
    '.markdown-preview p,.markdown-preview ul,.markdown-preview ol,.markdown-preview blockquote,.markdown-preview pre,.markdown-preview .fl-block{margin:0 0 1em}',
    '.markdown-preview h1,.markdown-preview h2,.markdown-preview h3,.markdown-preview h4,.markdown-preview h5,.markdown-preview h6{color:var(--heading);font-weight:700;line-height:1.3;letter-spacing:-.015em;margin:1.6em 0 .6em}',
    '.markdown-preview h1{font-size:1.75em}',
    '.markdown-preview h2{font-size:1.45em;padding-bottom:.3em;border-bottom:1px solid var(--border)}',
    '.markdown-preview h3{font-size:1.22em}',
    '.markdown-preview h4{font-size:1.08em}',
    '.markdown-preview h5{font-size:1em}',
    '.markdown-preview h6{font-size:.92em;color:var(--text-muted)}',
    '.markdown-preview a{color:var(--link);text-decoration:underline;text-decoration-color:hsla(var(--accent-h),50%,50%,.4);text-underline-offset:3px}',
    '.markdown-preview a:hover{text-decoration-color:currentColor}',
    '.markdown-preview a.internal-link{text-decoration:none;cursor:pointer;border-bottom:1px solid hsla(var(--accent-h),50%,50%,.35)}',
    '.markdown-preview a.internal-link:hover{border-bottom-color:currentColor}',
    '.markdown-preview a.internal-link.is-unresolved{color:var(--link-unresolved);border-bottom-style:dashed}',
    '.markdown-preview strong{color:var(--heading);font-weight:700}',
    /* 형광펜 – 실제 형광펜처럼 글자 아래쪽이 조금 더 진하게 */
    '.markdown-preview mark{color:inherit;background:linear-gradient(to bottom,transparent 8%,var(--hl) 8%,var(--hl) 92%,transparent 92%);padding:0 .12em;margin:0 -.04em;border-radius:.2em;-webkit-box-decoration-break:clone;box-decoration-break:clone}',
    '.markdown-preview u{text-decoration:underline;text-decoration-color:var(--ul);text-decoration-thickness:.12em;text-underline-offset:.24em}',
    '.markdown-preview s{color:var(--text-muted);text-decoration-color:var(--text-faint)}',
    '.markdown-preview ruby{ruby-position:over}',
    '.markdown-preview rt{font-size:.58em;color:var(--text-muted);letter-spacing:.02em;font-weight:500}',
    '.markdown-preview code{font-family:var(--font-mono);font-size:.86em;background:var(--code-bg);border:1px solid var(--border);border-radius:4px;padding:.1em .35em}',
    '.markdown-preview pre{background:var(--code-bg);border:1px solid var(--border);border-radius:8px;padding:14px 16px;overflow-x:auto;line-height:1.55}',
    '.markdown-preview pre code{background:none;border:0;padding:0;font-size:.85em}',
    '.markdown-preview blockquote{margin-left:0;padding:.1em 0 .1em 1.1em;border-left:3px solid var(--accent);color:var(--text-muted)}',
    '.markdown-preview blockquote>:last-child{margin-bottom:0}',
    '.markdown-preview ul,.markdown-preview ol{padding-left:1.6em}',
    '.markdown-preview li{margin:.2em 0}',
    '.markdown-preview li>p{margin:.3em 0}',
    '.markdown-preview li::marker{color:var(--text-faint)}',
    '.markdown-preview ul ul,.markdown-preview ol ol,.markdown-preview ul ol,.markdown-preview ol ul{margin:0}',
    '.markdown-preview ul.contains-task-list{padding-left:1.4em}',
    '.markdown-preview li.task-list-item{list-style:none;position:relative}',
    '.markdown-preview li.task-list-item.is-checked{color:var(--text-faint);text-decoration:line-through;text-decoration-color:var(--text-faint)}',
    '.markdown-preview .task-list-item-checkbox{appearance:none;-webkit-appearance:none;width:1.05em;height:1.05em;margin:0 .5em 0 -1.45em;vertical-align:-.15em;border:1.5px solid var(--text-faint);border-radius:.28em;cursor:pointer;position:relative;background:transparent;transition:background .12s,border-color .12s}',
    '.markdown-preview .task-list-item-checkbox:hover{border-color:var(--accent)}',
    '.markdown-preview .task-list-item-checkbox:checked{background:var(--accent);border-color:var(--accent)}',
    '.markdown-preview .task-list-item-checkbox:checked::after{content:"";position:absolute;left:31%;top:12%;width:28%;height:50%;border:solid var(--text-on-accent);border-width:0 .14em .14em 0;transform:rotate(45deg)}',
    '.markdown-preview hr{border:0;height:1px;background:var(--border-strong);margin:2em 0}',
    '.markdown-preview img{max-width:100%;border-radius:6px}',
    '.markdown-preview table{border-collapse:collapse;margin:0 0 1em}',
    '.markdown-preview th,.markdown-preview td{border:1px solid var(--border-strong);padding:6px 12px}',
    '.markdown-preview .fl-block>pre{margin:0}'
  ].join('\n');

  // 내보낸 HTML 문서가 앱 없이도 보이도록 라이트 테마 변수를 함께 넣는다.
  var EXPORT_VARS = ':root{--accent-h:163;--font-text:"Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic","맑은 고딕",system-ui,sans-serif;' +
    '--font-mono:"JetBrains Mono","D2Coding",Consolas,monospace;--font-size:16px;--line-height:1.75;--text-normal:#2b2d31;--text-muted:#686b73;--text-faint:#a3a5ab;' +
    '--heading:#17191c;--border:#e5e5e0;--border-strong:#d6d6d0;--code-bg:#f3f3f0;--hl:rgba(214,255,60,.62);--ul:hsl(163,65%,36%);--link:hsl(163,70%,31%);' +
    '--link-unresolved:hsla(163,40%,36%,.6);--accent:hsl(163,64%,36%);--text-on-accent:#fff}' +
    'body{margin:0;background:#fff}main{max-width:46rem;margin:0 auto;padding:56px 24px 96px}' +
    'h1.fl-title{font:700 2em/1.25 var(--font-text);letter-spacing:-.02em;color:var(--heading);margin:0 0 .8em}';

  window.FL_DOC_CSS = CSS;
  window.FL_EXPORT_CSS = EXPORT_VARS + CSS;
  var el = document.createElement('style');
  el.id = 'fl-doc-style';
  el.textContent = CSS;
  document.head.appendChild(el);
})();
