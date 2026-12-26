import { h } from '../ui/dom';

/**
 * 小工具版：容器禁止 a[download] / blob 下载，剪贴板写入也不可用。
 * 改为页内对话框展示只读文本，提供「全选」并由用户手动复制。
 */
export function downloadText(filename: string, text: string): void {
  document.querySelector('.export-overlay')?.remove();

  const textarea = h('textarea', {
    readonly: '',
    'aria-label': filename,
    spellcheck: 'false',
    style:
      'width:100%;height:46vh;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.4;' +
      'color:var(--fg);background:var(--bg-3);border:3px solid var(--outline);padding:8px 10px;resize:none;user-select:text;-webkit-user-select:text',
  }) as HTMLTextAreaElement;
  textarea.value = text;

  const overlay = h('div', { class: 'import-overlay export-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': filename });
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e: Event) => {
    if (e.target === overlay) close();
  });

  overlay.appendChild(
    h(
      'div',
      { class: 'dialog', style: 'width:620px;max-width:96vw' },
      h('h2', { style: 'font-size:20px;word-break:break-all' }, filename),
      h('div', { class: 'hint' }, '小工具内无法直接下载文件：点「全选」后长按复制，再到电脑上保存为该文件名。'),
      textarea,
      h('div', { class: 'dialog-actions' }, h('button', { class: 'sm primary', onclick: () => textarea.select() }, '全选'), h('button', { class: 'sm', onclick: close }, '关闭')),
    ),
  );
  document.body.appendChild(overlay);
  textarea.focus();
  textarea.select();
}
