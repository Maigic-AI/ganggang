import { speedToApproach, type JudgeProfile, type PadSkinId, type RecordEntry, type SongEntry } from '../core/types';
import { AUDIO_OFFSET_LIMIT_MS } from '../core/keyCalibration';
import { PAD_SKIN_OPTIONS } from '../render/pads';
import { IS_MINITOOL } from '../platform/env';
import * as db from '../storage/db';
import type { App } from './app';
import { clear, h, toast, type Child } from './dom';
import { menuNav } from './menu';
import { buildLabel } from './version';
import { TIDE_SECONDS, TIDE_SONG } from '../content/tide';

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** 全站统一的出品信息（少量、克制） */
export function siteFooter(): HTMLElement {
  // 小工具容器禁止打开外链 / 新窗口：只展示文字
  const site: Child = IS_MINITOOL ? h('span', {}, 'maigic.top') : h('a', { href: 'https://maigic.top/', target: '_blank', rel: 'noreferrer' }, 'maigic.top');
  return h(
    'footer',
    { class: 'site-footer' },
    h('span', {}, '© 2026 麦极客 Maigic'),
    h('span', {}, ' · '),
    site,
  );
}

// ---------------- 标题画面 ----------------

export function renderHome(app: App): HTMLElement {
  const ext = IS_MINITOOL ? undefined : app.hooks.titleTag;
  const play = () => void app.showSelect();
  const settings = () => app.showSettings();
  const menu = h(
    'div',
    { class: 'menu' },
    h('button', { class: 'primary', 'data-nav': '', onclick: play }, '开始游戏'),
    h('button', { 'data-nav': '', onclick: settings }, '设置'),
  );
  const children: Child[] = [
    h('div', { class: 'title-logo' }, '肛肛好'),
    h('div', { class: 'title-sub' }, 'GANG BEAT'),
    h('div', { class: 'title-tag' }, ext ? ext.tag : '刚好一拍，肛肛好'),
    menu,
    h('div', { class: 'hint title-foot' }, ext ? ext.foot : '空格 / 点击画面收紧 · 长按保持'),
  ];
  if (app.hooks.renderDevicePanel) {
    children.push(h('div', { style: 'width:min(480px,100%);margin-top:24px;text-align:left' }, app.hooks.renderDevicePanel()));
  }
  // 灵猫增强模式（网页版 /civet/）的安全说明与外部须知链接；小工具包内不进该分支
  if (ext) {
    children.push(
      h(
        'div',
        { class: 'hint', style: 'margin-top:24px;font-size:12px;text-align:center' },
        ext.notice,
        h('br'),
        h('a', { href: ext.noticeUrl, target: '_blank', rel: 'noreferrer' }, '设备安全须知（DG-LAB 官方）'),
      ),
    );
  }
  children.push(siteFooter());
  const el = h('div', { class: 'screen center' }, ...children);
  menuNav(el);
  return el;
}

// ---------------- 选歌 ----------------

export async function renderSelect(app: App, songs: SongEntry[]): Promise<HTMLElement> {
  const records = await Promise.all(songs.map((s) => db.getRecord(s.id)));
  const list = h('div', { class: 'song-list' });
  const duration = (song: SongEntry) => song.chart.notes.reduce((m, n) => Math.max(m, n.t + (n.d ?? 0)), 0);

  songs.forEach((song, i) => {
    const rec: RecordEntry | undefined = records[i];
    const holds = song.chart.notes.filter((n) => n.type === 'hold').length;
    const sub = song === TIDE_SONG
      ? `舒缓练习 · ${song.meta.bpm} BPM · ${fmtTime(TIDE_SECONDS)} · 8 长按 / 4 短按`
      : [song.meta.artist || '未知艺术家', `${song.chart.meta.bpm} BPM`, `${fmtTime(duration(song))}`, `${song.chart.notes.length} 个音符${holds ? `（含 ${holds} 个长音符）` : ''}`].join(' · ');
    const open = () => app.openEditorFor(song);
    const play = () => void app.startPlay(song);
    const actions = h(
      'div',
      { class: 'actions', onclick: (e: Event) => e.stopPropagation() },
      h('button', { class: 'sm', onclick: open }, '打谱'),
      h('button', { class: 'sm', onclick: () => app.exportChart(song) }, '导出谱面'),
      song.builtin ? null : h('button', { class: 'sm danger', onclick: () => void app.deleteSong(song) }, '删除'),
    );
    list.appendChild(
      h(
        'div',
        {
          class: 'song-item',
          role: 'button',
          tabindex: '0',
          'data-nav': '',
          onclick: play,
          onkeydown: (e: KeyboardEvent) => {
            if (e.code === 'Enter' || e.code === 'Space') {
              e.preventDefault();
              if (e.repeat) return;
              play();
            }
          },
        },
        h('div', { class: 'song-rank' + (rec ? ` ${rec.rank}` : '') }, rec ? rec.rank : '—'),
        h(
          'div',
          {},
          h('div', { class: 'title' }, song.meta.title, song.builtin ? h('span', { class: 'tag', style: 'margin-left:10px' }, '内置') : null),
          h('div', { class: 'sub' }, `${sub}${rec ? ` · 最佳 ${rec.score}` : ' · 未游玩'}`),
          song === TIDE_SONG ? h('div', { class: 'sub' }, '长按 2.25～3 秒，放松至少 9 秒。短按间隔 3 秒。自然呼吸，不适请停止。') : null,
        ),
        actions,
      ),
    );
  });

  const back = () => app.showHome();
  const el = h(
    'div',
    { class: 'screen' },
    h(
      'div',
      { class: 'topbar' },
      h('h1', {}, '选择歌曲'),
      h(
        'div',
        { class: 'inline' },
        // 小工具容器只能选图片 / 视频、也不能联网：不提供歌曲导入入口
        IS_MINITOOL ? null : h('button', { class: 'sm primary', onclick: () => openImportDialog(app) }, '＋ 导入歌曲'),
        h('button', { class: 'sm', onclick: back }, '返回'),
      ),
    ),
    list,
    siteFooter(),
  );
  menuNav(el, { onBack: back, onMove: () => app.uiSfx('move') });
  return el;
}

/**
 * 统一的「导入歌曲」对话框：本地文件 / 在线链接二选一，只提供音频也可以（自动生成占位谱面）。
 * 挂在 #app 下：导入成功会重新渲染选歌页，对话框随之自动消失。
 */
function openImportDialog(app: App): void {
  const root = document.getElementById('app');
  if (!root) return;
  document.querySelector('.import-overlay')?.remove();

  const overlay = h('div', {
    class: 'import-overlay',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': '导入歌曲',
  });
  let onKey: ((e: KeyboardEvent) => void) | null = null;
  const close = () => {
    if (onKey) window.removeEventListener('keydown', onKey, { capture: true });
    onKey = null;
    overlay.remove();
  };
  overlay.addEventListener('click', (e: MouseEvent) => {
    if (e.target === overlay) close();
  });

  // ---- 本地文件：音频必选，谱面 JSON 可选 ----
  const fileInput = h('input', {
    type: 'file',
    multiple: true,
    accept: 'audio/*,.mp3,.ogg,.wav,.m4a,.aac,.flac,.opus,.webm,.json',
    style: 'display:none',
  }) as HTMLInputElement;
  const pick = () => fileInput.click();
  const localDrop = h(
    'div',
    {
      class: 'import-local',
      role: 'button',
      tabindex: '0',
      onclick: pick,
      onkeydown: (e: KeyboardEvent) => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          if (!e.repeat) pick();
        }
      },
      ondragover: (e: DragEvent) => {
        e.preventDefault();
        localDrop.classList.add('over');
      },
      ondragleave: () => localDrop.classList.remove('over'),
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        localDrop.classList.remove('over');
        void app.importFiles(Array.from(e.dataTransfer?.files ?? []));
      },
    },
    h('div', { class: 'import-local-title' }, '选择音频文件'),
    h('div', { class: 'hint' }, '或拖放到此处 · 谱面 JSON 可选'),
    fileInput,
  );
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files ?? []);
    fileInput.value = '';
    if (files.length) void app.importFiles(files);
  });

  // ---- 在线链接 ----
  const urlAudio = h('input', {
    type: 'text',
    class: 'url-input',
    placeholder: '粘贴音频直链（mp3 / ogg / wav…）',
    autocomplete: 'off',
    spellcheck: 'false',
  }) as HTMLInputElement;
  const urlChart = h('input', {
    type: 'text',
    class: 'url-input',
    placeholder: '谱面 JSON 链接（可选）',
    autocomplete: 'off',
    spellcheck: 'false',
  }) as HTMLInputElement;
  const urlTitle = h('input', {
    type: 'text',
    class: 'url-input',
    placeholder: '曲名（可选，未填谱面链接时生效）',
    autocomplete: 'off',
  }) as HTMLInputElement;
  const doOnlineImport = () =>
    void app.importFromUrls({ audioUrl: urlAudio.value, chartUrl: urlChart.value, title: urlTitle.value });
  const onEnter = (e: KeyboardEvent) => {
    if (e.code === 'Enter') {
      e.preventDefault();
      doOnlineImport();
    }
  };
  urlAudio.addEventListener('keydown', onEnter);
  urlChart.addEventListener('keydown', onEnter);
  urlTitle.addEventListener('keydown', onEnter);
  const urlBtn = h('button', { class: 'sm primary', onclick: doOnlineImport }, '从链接导入');

  overlay.appendChild(
    h(
      'div',
      { class: 'dialog import-dialog' },
      h('h2', {}, '导入歌曲'),
      h('div', { class: 'hint' }, '本地文件或在线链接；仅音频也可导入，自动生成占位谱面。'),
      localDrop,
      h('div', { class: 'import-sep' }, '或从在线链接导入'),
      h(
        'div',
        { class: 'online-fields' },
        urlAudio,
        h('div', { class: 'inline', style: 'align-items:center' }, urlBtn, h('span', { class: 'hint' }, '需音频直链，且站点允许跨域（CORS）')),
      ),
      h(
        'details',
        { class: 'import-more' },
        h('summary', { class: 'hint' }, '谱面链接 / 曲名（可选）'),
        h('div', { class: 'online-fields', style: 'margin-top:8px' }, urlChart, urlTitle),
      ),
      h('div', { class: 'dialog-actions' }, h('button', { class: 'sm', onclick: close }, '关闭')),
    ),
  );

  onKey = (e: KeyboardEvent) => {
    if (!overlay.isConnected) {
      window.removeEventListener('keydown', onKey!, { capture: true });
      return;
    }
    // 加载遮罩在最上层时，把按键让给加载遮罩（Esc = 取消加载，而不是关掉对话框）
    if (document.querySelector('.loading-overlay')) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      // 别让底层选歌列表的键盘导航在对话框打开时抢焦点
      e.stopPropagation();
    }
  };
  window.addEventListener('keydown', onKey, { capture: true });
  root.appendChild(overlay);
  urlAudio.focus();
}

// ---------------- 设置 ----------------

export function renderSettings(app: App): HTMLElement {
  const s = app.settings;
  const save = (patch: Partial<typeof s>) => void app.saveSettings(patch);

  const row = (label: string, control: HTMLElement, value: HTMLElement | string, hint?: string) =>
    h(
      'div',
      { class: 'row' },
      h('label', {}, label, hint ? h('div', { class: 'hint' }, hint) : null),
      control,
      h('div', { class: 'value' }, value),
    );

  const range = (min: number, max: number, step: number, value: number, oninput: (v: number) => void, format: (v: number) => string = String) => {
    const val = h('span');
    const input = h('input', { type: 'range', min, max, step, value }) as HTMLInputElement;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      val.textContent = format(v);
      oninput(v);
    });
    val.textContent = format(value);
    return { input, val };
  };

  const toggle = (value: boolean, onSet: (v: boolean) => void) => {
    const btn = h('button', { class: 'sm toggle' + (value ? ' on' : '') }, value ? '开' : '关') as HTMLButtonElement;
    btn.addEventListener('click', () => {
      const v = !btn.classList.contains('on');
      btn.classList.toggle('on', v);
      btn.textContent = v ? '开' : '关';
      onSet(v);
    });
    return btn;
  };

  const offset = range(-AUDIO_OFFSET_LIMIT_MS, AUDIO_OFFSET_LIMIT_MS, 1, s.audioOffsetMs, (v) => void save({ audioOffsetMs: v }), (v) => `${v} ms`);
  const speed = range(1, 10, 1, s.speedLevel, (v) => void save({ speedLevel: v }));
  const speedVal = h('span', {}, `${speedToApproach(s.speedLevel).toFixed(2)}s`);
  speed.input.addEventListener('input', () => {
    speedVal.textContent = `${speedToApproach(Number(speed.input.value)).toFixed(2)}s`;
  });
  const volume = range(0, 100, 1, Math.round(s.volume * 100), (v) => void save({ volume: v / 100 }), (v) => `${v}%`);

  const profile = h(
    'select',
    {
      onchange: (e: Event) => void save({ judgeProfile: (e.target as HTMLSelectElement).value as JudgeProfile }),
    },
    h('option', { value: 'standard', selected: s.judgeProfile === 'standard' }, '标准（±50 / 100 / 150 ms）'),
    h('option', { value: 'relaxed', selected: s.judgeProfile === 'relaxed' }, '宽松（±100 / 200 / 300 ms）'),
  ) as HTMLSelectElement;

  const padSkinSel = h(
    'select',
    {
      onchange: (e: Event) => void save({ padSkin: (e.target as HTMLSelectElement).value as PadSkinId }),
    },
    ...PAD_SKIN_OPTIONS.map((o) => h('option', { value: o.value, selected: s.padSkin === o.value }, o.label)),
  ) as HTMLSelectElement;

  // ---- 按键延迟校准：按音频时钟播滴声，玩家跟拍按键 → 给出建议的音频偏移 ----
  const calibMsg = h('div', { class: 'hint' }, '跟随滴声按 空格 / J / F，每拍一次（前 4 拍热身，不计入）。');
  const calibStage = h('div', { class: 'stage' });
  const calibApplyHost = h('div', { class: 'inline', style: 'margin-top:10px;justify-content:center' });
  const calibBtn = h(
    'button',
    {
      class: 'sm primary',
      onclick: async () => {
        calibBtn.disabled = true;
        calibStage.textContent = '';
        clear(calibApplyHost);
        try {
          const r = await app.calibrateKeys((m) => (calibMsg.textContent = m));
          const dir = r.medianMs > 0 ? '偏晚' : r.medianMs < 0 ? '偏早' : '正好';
          calibMsg.textContent = `按键平均${dir} ${Math.abs(r.medianMs)} ms（σ ${r.sigmaMs} ms，有效 ${r.count}/${r.beats} 拍）${
            Math.abs(r.medianMs) < 10 ? '，无需调整。' : '。'
          }`;
          if (Math.abs(r.medianMs) >= 10) {
            const next = r.suggestedOffsetMs;
            calibApplyHost.appendChild(
              h(
                'button',
                {
                  class: 'sm primary',
                  onclick: async () => {
                    await app.saveSettings({ audioOffsetMs: next });
                    toast(`音频偏移已设为 ${next} ms`);
                    app.showSettings();
                  },
                },
                `应用：音频偏移 ${next} ms`,
              ),
            );
          }
        } catch (e) {
          calibStage.textContent = (e as Error).message;
        } finally {
          calibBtn.disabled = false;
        }
      },
    },
    '开始校准',
  ) as HTMLButtonElement;
  const calibPanel = h(
    'div',
    { class: 'panel', style: 'margin-top:16px;text-align:left' },
    h('div', { class: 'row', style: 'padding:0 0 6px' }, h('strong', { style: 'font-size:20px' }, '按键延迟校准'), calibBtn),
    calibMsg,
    calibStage,
    calibApplyHost,
  );

  const back = () => app.showHome();
  const el = h(
    'div',
    { class: 'screen' },
    h('div', { class: 'topbar' }, h('h1', {}, '设置'), h('button', { class: 'sm', onclick: back }, '返回')),
    h(
      'div',
      { class: 'panel' },
      row('音频偏移（毫秒）', offset.input, offset.val, '按键整体偏晚就调大，偏早就调小。'),
      h('div', { class: 'row' }, h('label', {}, '下落速度', h('div', { class: 'hint' }, '音符从出现到判定台的时间')), speed.input, h('div', { class: 'value' }, speedVal)),
      row('音量', volume.input, volume.val),
      app.hooks.variant === 'main' ? row('判定窗口', profile, '') : null,
      row('判定台外观', padSkinSel, '', '下一局生效'),
      row('屏幕震动', toggle(s.shake, (v) => void save({ shake: v })), ''),
      row('界面音效', toggle(s.uiSfx, (v) => void save({ uiSfx: v })), ''),
    ),
    app.hooks.renderDevicePanel ? h('div', { style: 'height:16px' }) : null,
    app.hooks.renderDevicePanel ? app.hooks.renderDevicePanel() : null,
    app.hooks.variant === 'main' ? calibPanel : null,
    // 版本信息：版本号 · commit · 构建时间
    h('div', { class: 'hint', style: 'margin-top:20px;text-align:center;font-size:12px;word-break:break-all', 'data-build': '' }, buildLabel()),
    siteFooter(),
  );
  menuNav(el, { onBack: back });
  return el;
}
