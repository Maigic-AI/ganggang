import { DEMO_SONG, renderDemoBuffer } from '../content/demo';
import { CHRISTMAS_SONG } from '../content/christmas';
import { AudioEngine, audioExtOk } from '../core/audio';
import { chartDuration, chartFileName, downloadText, parseChart, serializeChart } from '../core/chart';
import { Clock } from '../core/clock';
import type { InputProvider } from '../core/input';
import { Judge } from '../core/judge';
import { calibrateKeyOffset, type KeyCalibrationResult } from '../core/keyCalibration';
import {
  makePlaceholderChart,
  onlineImportErrorMessage,
  resolveImportUrl,
  titleFromFileName,
  titleFromUrl,
  type OnlineImportInput,
} from '../core/onlineImport';
import { GameSession } from '../core/scheduler';
import {
  JUDGE_WINDOWS,
  speedToApproach,
  type Chart,
  type GameResult,
  type JudgeWindows,
  type Settings,
  type SongEntry,
} from '../core/types';
import { Backdrop } from '../render/backdrop';
import { GameRenderer } from '../render/gameCanvas';
import type { Theme } from '../render/theme';
import { pixelNight } from '../render/themes/pixelNight';
import * as db from '../storage/db';
import { clear, h, toast } from './dom';
import { renderHome, renderSelect, renderSettings, siteFooter } from './screens';

export interface AppHooks {
  variant: 'main' | 'civet';
  /** 首页/设置页附加的设备面板（增强模式） */
  renderDevicePanel?: () => HTMLElement;
  /** 覆盖判定窗口（增强模式用传感器标定结果） */
  windowsFor?: (settings: Settings) => JudgeWindows;
  /** 打谱入口（阶段 4 注入） */
  openEditor?: (app: App, song: SongEntry) => void;
  /** 返回不能开始游戏的原因（如灵猫未连接）；返回 null 表示可以开始 */
  denyPlay?: () => string | null;
}

export interface PlayOptions {
  /** 完整打完后是否写入本地记录 */
  record: boolean;
  /** 自定义退出行为（打谱试玩返回编辑器） */
  onExit?: (result: GameResult | null) => void;
  leadInSec?: number;
}

/** 一次加载遮罩的句柄：调用方在 await 之后检查 cancelled，决定是否继续进入界面 */
export interface LoadingTask {
  readonly token: number;
  cancelled: boolean;
  /** 更新遮罩上的阶段说明文字 */
  setDetail(text: string): void;
  /** 由 App 内部使用：移除遮罩并解绑按键 */
  dispose(): void;
}

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export class App {
  readonly audio = new AudioEngine();
  settings!: Settings;
  theme: Theme = pixelNight;
  readonly provider: InputProvider;
  readonly hooks: AppHooks;
  private readonly backdrop: Backdrop;
  private screenName = '';
  private activeClock: Clock | null = null;
  private pauseHandler: ((reason?: string) => void) | null = null;
  private loading: LoadingTask | null = null;
  private loadingSeq = 0;
  /** 自定义歌曲解码后的缓冲缓存（按 song.id），再次进入无需重复解码 */
  private readonly decoded = new Map<string, AudioBuffer>();
  private demoWarm = false;
  /** 当前进行中的对局（测试与设备面板读取状态用） */
  activeSession: GameSession | null = null;

  /** 外部（如设备状态变化）请求暂停当前对局 */
  requestPause(reason?: string): void {
    this.pauseHandler?.(reason);
  }

  /** 当前局的歌曲时间（供输入源在事件到达瞬间取时间戳） */
  songTimeNow(): number {
    return this.activeClock?.songTime() ?? 0;
  }

  /** 界面音效（受设置开关控制） */
  uiSfx(kind: 'move' | 'ok' | 'back'): void {
    if (this.settings?.uiSfx) this.audio.uiSfx(kind);
  }

  constructor(
    private readonly root: HTMLElement,
    provider: InputProvider,
    hooks: AppHooks,
  ) {
    this.provider = provider;
    this.hooks = hooks;
    this.backdrop = new Backdrop(this.theme);
  }

  async init(): Promise<void> {
    this.settings = await db.getSettings();
    this.audio.setVolume(this.settings.volume);
    this.backdrop.mount(document.body);

    const unlock = () => void this.audio.ensureRunning();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    document.addEventListener('click', (e) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt?.closest?.('button, .song-item')) this.uiSfx('ok');
    });

    this.showHome();
  }

  get screen(): string {
    return this.screenName;
  }

  get isLoading(): boolean {
    return this.loading !== null;
  }

  /**
   * 在页面顶层显示加载遮罩：提示当前在加载什么，拦截键盘/指针，避免重复进入或误跳转。
   * 已有加载任务时返回 null。Esc /「取消」会把任务标记为 cancelled 并立刻移除遮罩。
   */
  beginLoading(title: string, detail = '请稍候…'): LoadingTask | null {
    if (this.loading) return null;
    const token = ++this.loadingSeq;
    const detailEl = h('div', { class: 'loading-detail' }, detail);
    let task!: LoadingTask;
    let el!: HTMLElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.cancelLoading(task);
        return;
      }
      // 放行刷新 / DevTools 等浏览器快捷键；其余按键全部拦截，避免加载中误触选歌或菜单
      if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };
    const cancelBtn = h('button', { class: 'sm', onclick: () => this.cancelLoading(task) }, '取消') as HTMLButtonElement;
    el = h(
      'div',
      { class: 'loading-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': '正在加载' },
      h(
        'div',
        { class: 'loading-box' },
        h('div', { class: 'loading-bars' }, ...Array.from({ length: 7 }, () => h('i'))),
        h('div', { class: 'loading-title' }, title),
        detailEl,
        cancelBtn,
      ),
    );
    task = {
      token,
      cancelled: false,
      setDetail: (text: string) => {
        detailEl.textContent = text;
      },
      dispose: () => {
        window.removeEventListener('keydown', onKey, { capture: true });
        el.remove();
        this.root.removeAttribute('inert');
      },
    };
    window.addEventListener('keydown', onKey, { capture: true });
    document.body.appendChild(el);
    this.root.setAttribute('inert', '');
    this.loading = task;
    cancelBtn.focus();
    return task;
  }

  /** 正常完成加载：移除遮罩。只对当前任务生效（过期任务不会误清新任务）。 */
  endLoading(task: LoadingTask): void {
    if (this.loading !== task) return;
    task.dispose();
    this.loading = null;
  }

  /** 取消加载：标记任务失效；正在 await 的流程看到 cancelled 后丢弃结果、不进入界面 */
  cancelLoading(task: LoadingTask): void {
    if (this.loading !== task || task.cancelled) return;
    task.cancelled = true;
    this.endLoading(task);
    toast('已取消加载');
  }

  setScreen(el: HTMLElement, name: string): void {
    clear(this.root);
    this.root.appendChild(el);
    this.screenName = name;
    this.backdrop.active = name !== 'play' && name !== 'editor';
    window.scrollTo(0, 0);
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...patch, civet: { ...this.settings.civet, ...(patch.civet ?? {}) } };
    this.audio.setVolume(this.settings.volume);
    await db.saveSettings(this.settings);
  }

  // ---------------- 首页 / 选歌 / 设置 ----------------

  showHome(): void {
    if (this.loading) return;
    this.setScreen(renderHome(this), 'home');
  }

  async showSelect(): Promise<void> {
    if (this.loading) return;
    const songs = [DEMO_SONG, CHRISTMAS_SONG, ...(await db.listSongs())];
    const el = await renderSelect(this, songs);
    if (this.loading) return;
    this.setScreen(el, 'select');
    // 空闲时预热内置曲（首次 OfflineAudioContext 合成需要几秒），让第一次进游戏更快
    if (!this.demoWarm) {
      this.demoWarm = true;
      window.setTimeout(() => {
        void renderDemoBuffer().catch(() => undefined);
        void this.loadBuffer(CHRISTMAS_SONG).catch(() => undefined);
      }, 300);
    }
  }

  showSettings(): void {
    if (this.loading) return;
    this.setScreen(renderSettings(this), 'settings');
  }

  // ---------------- 导入 / 导出 ----------------

  async importFiles(files: File[]): Promise<void> {
    if (this.loading) return;
    const audio = files.find((f) => audioExtOk(f.name));
    const json = files.find((f) => f.name.toLowerCase().endsWith('.json'));
    if (!audio) {
      toast(json ? '还需选择音频文件' : '请选择音频文件（mp3 / ogg / wav…）');
      return;
    }
    try {
      // 谱面可选：没有给 .json 就用「只有音频」的占位谱面（与在线导入无谱面链接时一致）
      const chart = json
        ? parseChart(JSON.parse(await json.text()))
        : makePlaceholderChart(titleFromFileName(audio.name), audio.name);
      const entry: SongEntry = {
        id: db.newSongId(),
        meta: chart.meta,
        chart,
        audio,
        createdAt: Date.now(),
      };
      await db.saveSong(entry);
      toast(json ? `已导入：${chart.meta.title}` : `已导入：${chart.meta.title}（占位谱面，可在「打谱」中编辑）`, 3600);
      await this.showSelect();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  /**
   * 从在线链接导入歌曲：fetch 音频（+可选谱面 JSON）→ 解码校验 → 存入本地 IndexedDB。
   * 全程显示加载遮罩（可取消）；链接需要允许跨域（CORS）。
   */
  async importFromUrls(input: OnlineImportInput): Promise<void> {
    if (this.loading) return;
    let audioUrl: URL;
    let chartUrl: URL | null = null;
    try {
      audioUrl = resolveImportUrl(input.audioUrl, '音频链接');
      if (input.chartUrl?.trim()) chartUrl = resolveImportUrl(input.chartUrl, '谱面链接');
    } catch (e) {
      toast((e as Error).message);
      return;
    }
    const task = this.beginLoading('正在导入在线歌曲', '正在下载音频…');
    if (!task) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 60_000);
    try {
      const audioRes = await fetch(audioUrl.href, { mode: 'cors', credentials: 'omit', signal: controller.signal });
      if (!audioRes.ok) throw new Error(`音频下载失败：HTTP ${audioRes.status}`);
      const contentType = (audioRes.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      const typedAudio =
        contentType.startsWith('audio/') || contentType === 'application/octet-stream' || contentType === 'video/ogg';
      if (!typedAudio && /html|json|^text\//.test(contentType || '')) {
        throw new Error(`链接返回的不是音频（Content-Type: ${contentType}），请填写音频文件的直链，而不是网页地址`);
      }
      const blob = await audioRes.blob();
      if (!blob.size) throw new Error('音频链接返回了空内容');
      if (blob.size > 80 * 1024 * 1024) throw new Error('音频文件超过 80MB，请换一个小一点的版本');
      if (task.cancelled) return;
      task.setDetail('正在解码并校验音频…');
      const buffer = await this.audio.decode(blob);
      if (task.cancelled) return;
      let chart: Chart;
      if (chartUrl) {
        task.setDetail('正在下载谱面…');
        const chartRes = await fetch(chartUrl.href, { mode: 'cors', credentials: 'omit', signal: controller.signal });
        if (!chartRes.ok) throw new Error(`谱面下载失败：HTTP ${chartRes.status}`);
        const text = await chartRes.text();
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          throw new Error('谱面链接返回的不是合法的 JSON');
        }
        chart = parseChart(raw);
      } else {
        const title = input.title?.trim() || titleFromUrl(audioUrl);
        const fileName = audioUrl.pathname.split('/').filter(Boolean).pop();
        chart = makePlaceholderChart(title, fileName);
      }
      if (task.cancelled) return;
      const entry: SongEntry = { id: db.newSongId(), meta: chart.meta, chart, audio: blob, createdAt: Date.now() };
      await db.saveSong(entry);
      this.decoded.set(entry.id, buffer);
      this.endLoading(task);
      toast(chartUrl ? `已导入：${chart.meta.title}` : `已导入：${chart.meta.title}（占位谱面，可在「打谱」中编辑）`, 3600);
      await this.showSelect();
    } catch (e) {
      this.endLoading(task);
      if (!task.cancelled) toast(onlineImportErrorMessage(e), 4000);
    } finally {
      window.clearTimeout(timer);
    }
  }

  exportChart(song: SongEntry): void {
    downloadText(chartFileName(song.chart.meta.title), serializeChart(song.chart));
  }

  async deleteSong(song: SongEntry): Promise<void> {
    if (song.builtin) return;
    if (this.loading) return;
    if (!window.confirm(`删除「${song.meta.title}」及其本地成绩？`)) return;
    await db.deleteSong(song.id);
    this.decoded.delete(song.id);
    await this.showSelect();
  }

  // ---------------- 游戏 ----------------

  judgeWindows(): JudgeWindows {
    if (this.hooks.windowsFor) return this.hooks.windowsFor(this.settings);
    return JUDGE_WINDOWS[this.settings.judgeProfile];
  }

  /** 设置页的按键延迟校准：滴声 + 按拍，得出建议的音频偏移 */
  calibrateKeys(onProgress?: (msg: string) => void): Promise<KeyCalibrationResult> {
    return calibrateKeyOffset(this.audio, this.settings.audioOffsetMs, onProgress);
  }

  async loadBuffer(song: SongEntry): Promise<AudioBuffer> {
    if (song.demoAudio) return renderDemoBuffer();
    if (song.audioUrl) {
      const cached = this.decoded.get(song.id);
      if (cached) return cached;
      const res = await fetch(`${import.meta.env.BASE_URL}${song.audioUrl.replace(/^\/+/, '')}`);
      if (!res.ok) throw new Error(`音频加载失败：HTTP ${res.status}`);
      const decoded = await this.audio.decode(await res.blob());
      this.decoded.set(song.id, decoded);
      return decoded;
    }
    if (song.builtin) return renderDemoBuffer();
    if (!song.audio) throw new Error('这首歌没有音频文件');
    const cached = this.decoded.get(song.id);
    if (cached) return cached;
    const decoded = await this.audio.decode(song.audio);
    this.decoded.set(song.id, decoded);
    return decoded;
  }

  /** 走「加载遮罩 → 编辑器」的入口（选歌行的「打谱」与编辑器试玩退出都走这里） */
  openEditorFor(song: SongEntry): void {
    if (this.loading) return;
    this.hooks.openEditor?.(this, song);
  }

  async startPlay(song: SongEntry, chart: Chart = song.chart, opts: Partial<PlayOptions> = {}): Promise<void> {
    const deny = this.hooks.denyPlay?.();
    if (deny) {
      toast(deny);
      return;
    }
    if (this.loading) return;
    const options: PlayOptions = { record: true, leadInSec: 3, ...opts };
    const task = this.beginLoading(`正在加载「${song.meta.title}」`, '准备开始游戏…');
    if (!task) return;
    let buffer: AudioBuffer;
    try {
      await this.audio.ensureRunning();
      if (task.cancelled) return;
      task.setDetail(song.audioUrl ? '正在加载音频…' : song.builtin || song.demoAudio ? '正在合成音频…' : '正在解码音频…');
      buffer = await this.loadBuffer(song);
      if (task.cancelled) return;
    } catch (e) {
      this.endLoading(task);
      toast((e as Error).message);
      return;
    }

    const approach = speedToApproach(this.settings.speedLevel);
    const canvas = h('canvas', { style: 'position:absolute;inset:0;width:100%;height:100%;touch-action:none' }) as HTMLCanvasElement;
    const overlayHost = h('div', { style: 'position:absolute;inset:0;pointer-events:none' });
    const pauseBtn = h('button', { class: 'pause-btn', onclick: () => pause() }, '暂停');
    const screen = h('div', { class: 'screen play-screen' }, canvas, pauseBtn, overlayHost);
    this.setScreen(screen, 'play');
    this.endLoading(task);

    const renderer = new GameRenderer(canvas, this.theme);
    renderer.setShake(this.settings.shake);
    renderer.setPadSkin(this.settings.padSkin);
    const clock = new Clock(this.audio.ctx, this.settings.audioOffsetMs / 1000);
    this.activeClock = clock;
    const judge = new Judge(chart.notes, { windows: this.judgeWindows(), missGraceSec: this.provider.lateGraceSec ?? 0 });
    const session = new GameSession({ audio: this.audio, clock, judge, provider: this.provider, buffer, chart });
    this.activeSession = session;

    let alive = true;
    let rafFrame = 0;
    let rafCount = 0;
    let pauseReason: string | null = null;
    let countEl: HTMLElement | null = null;

    const cleanup = () => {
      alive = false;
      cancelAnimationFrame(rafFrame);
      cancelAnimationFrame(rafCount);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      session.dispose();
      this.activeClock = null;
      this.activeSession = null;
      this.pauseHandler = null;
    };

    const finish = async () => {
      cleanup();
      const result = session.result!;
      const isNew = options.record ? await this.recordResult(song, result) : false;
      if (options.onExit) options.onExit(result);
      else this.showResult(song, result, isNew);
    };

    const exit = () => {
      if (!alive) return;
      const result = session.abort();
      cleanup();
      if (options.onExit) options.onExit(result);
      else void this.showSelect();
    };

    const restart = () => {
      cleanup();
      void this.startPlay(song, chart, opts);
    };

    const showPauseOverlay = () => {
      clear(overlayHost);
      overlayHost.style.pointerEvents = 'auto';
      const resumeBtn = h('button', { class: 'primary', onclick: () => resume() }, '继续');
      overlayHost.append(
        h(
          'div',
          { class: 'overlay' },
          h(
            'div',
            { class: 'dialog' },
            h('h2', {}, pauseReason ? '已自动暂停' : '暂停'),
            pauseReason ? h('div', { class: 'stage' }, pauseReason) : null,
            h('div', { class: 'hint' }, `${song.meta.title} · ${fmtTime(session.pausedAt)} / ${fmtTime(chartDuration(chart))}`),
            h('div', { class: 'dialog-menu' }, resumeBtn, h('button', { onclick: restart }, '重新开始'), h('button', { class: 'danger', onclick: exit }, '退出')),
          ),
        ),
      );
      resumeBtn.focus();
    };

    const resume = () => {
      if (!session.isPaused) return;
      const delay = 1.5;
      pauseReason = null;
      clear(overlayHost);
      overlayHost.style.pointerEvents = 'none';
      countdown(delay, false);
      this.scheduleTicks(delay, false);
      session.resume(delay);
    };

    const pause = (reason?: string) => {
      if (session.finished || session.isPaused) return;
      pauseReason = reason ?? null;
      session.pause();
      showPauseOverlay();
    };

    this.pauseHandler = (reason) => pause(reason);

    /** 数字倒计时：每个数字弹入一次 */
    const countdown = (sec: number, withGo: boolean) => {
      let shown = -1;
      const t0 = performance.now();
      const tick = () => {
        if (!alive) return;
        const left = sec - (performance.now() - t0) / 1000;
        const n = Math.ceil(left);
        if (n !== shown && n >= 1) {
          shown = n;
          countEl?.remove();
          countEl = h('div', { class: 'countdown' }, String(n));
          overlayHost.appendChild(countEl);
        }
        if (left <= 0) {
          countEl?.remove();
          countEl = null;
          if (withGo) {
            const go = h('div', { class: 'countdown go' }, 'GO!');
            overlayHost.appendChild(go);
            window.setTimeout(() => go.remove(), 500);
          }
          return;
        }
        rafCount = requestAnimationFrame(tick);
      };
      tick();
    };

    const frame = () => {
      if (!alive) return;
      const now = performance.now() / 1000;
      const hits = session.update();
      renderer.addHits(hits, now);
      renderer.render(session.view(), approach, now);
      if (session.finished) {
        void finish();
        return;
      }
      rafFrame = requestAnimationFrame(frame);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (session.isPaused) resume();
        else pause();
      }
    };
    const onResize = () => renderer.resize();
    const onVisibility = () => {
      if (document.hidden) pause();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    renderer.resize();
    session.start(0, options.leadInSec ?? 3);
    this.scheduleTicks(options.leadInSec ?? 3, true);
    countdown(options.leadInSec ?? 3, true);
    rafFrame = requestAnimationFrame(frame);
  }

  /** 倒计时期间的节拍器滴答，按音频时钟精确排程 */
  private scheduleTicks(leadIn: number, accentLast: boolean): void {
    const t = this.audio.ctx.currentTime;
    for (let k = leadIn; k >= 1; k--) {
      const at = t + (leadIn - k);
      if (at >= t) this.audio.click(at, accentLast && k === 1);
    }
  }

  /** 返回是否刷新了最佳成绩 */
  async recordResult(song: SongEntry, result: GameResult): Promise<boolean> {
    if (!result.completed) return false;
    const prev = await db.getRecord(song.id);
    if (prev && result.score <= prev.score) return false;
    await db.saveRecord(song.id, {
      score: result.score,
      accuracy: result.accuracy,
      rank: result.rank,
      maxCombo: result.maxCombo,
      counts: result.counts,
      updatedAt: Date.now(),
    });
    return true;
  }

  showResult(song: SongEntry, result: GameResult, isNew: boolean): void {
    if (this.loading) return;
    const rankColor = result.rank === 'SS' || result.rank === 'S' ? 'var(--judge-perfect)' : result.rank === 'A' ? 'var(--judge-great)' : result.rank === 'B' ? 'var(--judge-ok)' : 'var(--judge-miss)';
    type GradeKey = keyof typeof result.counts;
    const labels: [GradeKey, string][] = [
      ['perfect', 'PERFECT'],
      ['great', 'GREAT'],
      ['ok', 'OK'],
      ['miss', 'MISS'],
    ];
    const total = Math.max(1, ...Object.values(result.counts));
    const rows = labels.map(([key, label]) => {
      const fill = h('div', { style: `background:var(--judge-${key})` });
      const v = h('div', { class: `v judge-${key}` }, '0');
      return { key, fill, v, nodes: [h('div', { class: `k judge-${key}` }, label), h('div', { class: 'bar' }, fill), v] as HTMLElement[] };
    });

    const scoreEl = h('div', { class: 'result-score' }, '0000000');
    const retry = () => void this.startPlay(song);
    const back = () => void this.showSelect();

    // ---- 按键时机诊断：告诉玩家是否整体偏早/偏晚，并给出可一键应用的音频偏移 ----
    const fmtDelta = (ms: number) => (ms > 0 ? `偏晚 ${ms} ms` : ms < 0 ? `偏早 ${-ms} ms` : '正好');
    const tm = result.timing;
    const totalSamples = tm.count + tm.ghostCount;
    const timingChildren: HTMLElement[] = [];
    if (tm.count > 0 && tm.avgMs !== null) {
      timingChildren.push(h('div', {}, `命中 ${tm.count} 次 · 平均${fmtDelta(tm.avgMs)}`));
    }
    if (tm.ghostCount > 0) {
      timingChildren.push(h('div', {}, `判定窗外按键 ${tm.ghostCount} 次${tm.combinedMs !== null ? ` · 合计平均${fmtDelta(tm.combinedMs)}` : ''}`));
    }
    if (tm.combinedMs !== null && totalSamples >= 4 && Math.abs(tm.combinedMs) >= 20) {
      const next = Math.max(-500, Math.min(500, Math.round(this.settings.audioOffsetMs + tm.combinedMs)));
      if (next !== this.settings.audioOffsetMs) {
        const applyBtn = h(
          'button',
          {
            class: 'sm primary',
            onclick: async () => {
              await this.saveSettings({ audioOffsetMs: next });
              applyBtn.textContent = `已应用：音频偏移 ${next} ms（下一局生效）`;
              applyBtn.disabled = true;
              toast(`音频偏移已设为 ${next} ms，下一局生效`);
            },
          },
          `应用建议：音频偏移 ${this.settings.audioOffsetMs} → ${next} ms`,
        ) as HTMLButtonElement;
        timingChildren.push(h('div', {}, `按键整体${tm.combinedMs > 0 ? '偏晚' : '偏早'} ${Math.abs(tm.combinedMs)} ms，可应用以下偏移建议`));
        timingChildren.push(applyBtn);
      }
    }
    const timingEl = timingChildren.length ? h('div', { class: 'result-timing' }, ...timingChildren) : null;
    const allMiss = result.counts.perfect + result.counts.great + result.counts.ok === 0;
    const helpEl = allMiss
      ? h(
          'div',
          { class: 'hint' },
          totalSamples > 0
            ? '全部落空：按键整体超出判定窗，可应用上方偏移建议，或在设置中完成按键延迟校准。'
            : '全部 Miss 且未检测到按键，请确认输入方式，或到设置中完成按键延迟校准。',
        )
      : null;
    const el = h(
      'div',
      { class: 'screen center' },
      h('div', { class: 'result-song' }, `${song.meta.title}${song.meta.artist ? ` · ${song.meta.artist}` : ''}${song.meta.charter ? ` · 谱面 ${song.meta.charter}` : ''}`),
      h('div', { class: 'rank', style: `color:${rankColor}` }, result.completed ? result.rank : '—'),
      scoreEl,
      h('div', { class: 'result-acc' }, `准确率 ${result.accuracy.toFixed(2)}% · 最大连击 ${result.maxCombo}`),
      timingEl,
      helpEl,
      isNew ? h('div', { class: 'new-record' }, 'NEW RECORD') : null,
      !result.completed ? h('div', { class: 'hint' }, '中途退出，成绩未保存') : null,
      h('div', { class: 'judge-rows' }, ...rows.flatMap((r) => r.nodes)),
      h('div', { class: 'inline' }, h('button', { class: 'primary', onclick: retry }, '再来一局'), h('button', { onclick: back }, '返回选歌')),
      siteFooter(),
    );
    this.setScreen(el, 'result');
    (el.querySelector('button') as HTMLButtonElement | null)?.focus();

    // 分数滚动 + 判定条按比例长出
    const t0 = performance.now();
    const anim = () => {
      const t = Math.min(1, (performance.now() - t0) / 1200);
      const eased = 1 - Math.pow(1 - t, 3);
      scoreEl.textContent = String(Math.round(result.score * eased)).padStart(7, '0');
      for (const r of rows) {
        const n = result.counts[r.key];
        r.fill.style.width = `${(n / total) * 100 * eased}%`;
        r.v.textContent = String(Math.round(n * eased));
      }
      if (t < 1) requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
  }
}
