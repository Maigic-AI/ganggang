import type { InputEvent, InputProvider } from '../core/input';

/**
 * 键盘（默认空格）+ 指针/触摸。多个来源同时按下只在第一个按下时发 press，全部松开才发 release。
 */
export class KeyboardProvider implements InputProvider {
  readonly label = '键盘 / 触摸';
  private readonly sources = new Set<string>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  isDown(): boolean {
    return this.sources.size > 0;
  }

  onEvent(cb: (e: InputEvent) => void): () => void {
    const press = (src: string) => {
      if (this.sources.has(src)) return;
      const wasDown = this.isDown();
      this.sources.add(src);
      if (!wasDown) cb({ type: 'press', tSong: this.now() });
    };
    const release = (src: string) => {
      if (!this.sources.has(src)) return;
      this.sources.delete(src);
      if (!this.isDown()) cb({ type: 'release', tSong: this.now() });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyF') {
        e.preventDefault();
        if (!e.repeat) press(`key:${e.code}`);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyF') {
        e.preventDefault();
        release(`key:${e.code}`);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('button, input, select, a')) return;
      e.preventDefault();
      press(`ptr:${e.pointerId}`);
    };
    const onPointerUp = (e: PointerEvent) => release(`ptr:${e.pointerId}`);
    const releaseAll = () => {
      for (const s of [...this.sources]) release(s);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', releaseAll);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }
}
