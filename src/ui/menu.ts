export interface MenuNavOptions {
  /** Esc */
  onBack?: () => void;
  /** 焦点移动（用于菜单音效） */
  onMove?: () => void;
}

/**
 * 游戏式菜单导航：↑/↓ 在带 data-nav 的元素间移动焦点，Esc 触发 onBack。
 * 悬停即聚焦；容器离开 DOM 后监听自动失效。
 */
export function menuNav(container: HTMLElement, opts: MenuNavOptions = {}): void {
  const items = () =>
    Array.from(container.querySelectorAll<HTMLElement>('[data-nav]')).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null);

  container.addEventListener('focusin', (e) => {
    for (const el of container.querySelectorAll<HTMLElement>('.kb')) {
      if (el !== e.target) el.classList.remove('kb');
    }
    (e.target as HTMLElement).classList.add('kb');
  });
  container.addEventListener('focusout', (e) => (e.target as HTMLElement).classList.remove('kb'));
  container.addEventListener('mouseover', (e) => {
    const it = (e.target as HTMLElement).closest<HTMLElement>('[data-nav]');
    if (it && it !== document.activeElement && !(it as HTMLButtonElement).disabled) it.focus({ preventScroll: true });
  });

  const onKey = (e: KeyboardEvent) => {
    if (!container.isConnected) {
      window.removeEventListener('keydown', onKey);
      return;
    }
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA')) return;
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      const list = items();
      if (!list.length) return;
      e.preventDefault();
      const dir = e.code === 'ArrowDown' ? 1 : -1;
      const idx = list.indexOf(document.activeElement as HTMLElement);
      const next = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
      list[next]!.focus({ preventScroll: false });
      opts.onMove?.();
    } else if (e.code === 'Escape') {
      e.preventDefault();
      opts.onBack?.();
    }
  };
  window.addEventListener('keydown', onKey);

  requestAnimationFrame(() => {
    const first = items()[0];
    if (first && !container.contains(document.activeElement)) first.focus({ preventScroll: true });
  });
}
