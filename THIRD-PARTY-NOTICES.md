# 第三方许可与来源说明

本项目**代码**以 [MIT License](LICENSE) 发布，© 2026 麦极客 Maigic。
以下第三方内容遵循各自许可，不适用本项目的 MIT 许可。

## 运行时依赖（已打包进 `dist`）

### idb-keyval 6.3.0

- Copyright 2016, Jake Archibald
- License: Apache License 2.0
- Source: <https://github.com/jakearchibald/idb-keyval>
- 许可证全文：[LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)

## 字体（`public/fonts/`）

界面使用 Fusion Pixel 像素字体，其来源与随附的开源字体许可见 `public/fonts/`：

- **Fusion Pixel Font** — Copyright (c) 2022, TakWolf — SIL Open Font License 1.1 — `public/fonts/OFL.txt`
- **Ark Pixel Font** — Copyright (c) 2021, TakWolf — SIL Open Font License 1.1 — `public/fonts/LICENSES/ark-pixel/OFL.txt`
- **Cubic 11** — 见 `public/fonts/LICENSES/cubic-11/OFL.txt`
- **Galmuri** — Copyright (c) 2019–2025 Lee Minseo — SIL Open Font License 1.1 — `public/fonts/LICENSES/galmuri/LICENSE.txt`

字体文件遵循上述各自许可，不得单独以 MIT 许可再分发。

## 协议文档引用（DG-LAB 灵猫 / Civet）

- 官方协议文档：<https://github.com/dungeonlab-open/dglab-bluetooth-protocol>（其中灵猫 BLE 协议文档为 **CC BY 4.0**：<https://creativecommons.org/licenses/by/4.0/>）
- 本项目 `src/providers/civet/` 仅依据该公开协议文档中的协议事实（广播名前缀、UUID、命令字节、报文格式）独立实现，
  未使用 DG-LAB 官方 GPL-3.0 SDK 的源代码。
- 该引用不表示 DG-LAB 对本项目的认可；「灵猫」「DG-LAB」等名称/商标归其各自权利人所有，MIT 许可不授予商标使用权。
  本项目为非官方兼容实现。

## 内置音乐

- **《铃儿响叮当 · Jingle Bells》**：旋律由 James Lord Pierpont 于 1857 年发表，已进入公有领域；
  `public/audio/jingle-bells.mp3` 为本项目用 `scripts/make-christmas-song.mjs` 自行合成的原创录音，不使用第三方录音。
- **《刚好一拍》**：演示曲由 Web Audio 实时合成，与谱面同源生成，为本项目原创。

## 构建期依赖（不随 `dist` 分发）

Vite（MIT）、Vitest（MIT）、TypeScript（Apache-2.0）、`@types/node` 与 `@types/web-bluetooth`（MIT）。
完整依赖树见 `package-lock.json`。
