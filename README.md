# 肛肛好 GangGang

> 刚好一拍，肛肛好。

**麦极客 Maigic** 出品的提肛节奏音游：跟着音乐收紧、放松，把每一次提肛变成一次按拍。
纯前端、零后端，所有歌曲与成绩只保存在本机浏览器。

**在线试玩：[https://gang.maigic.top/](https://gang.maigic.top/)**

更多作品：[maigic.top](https://maigic.top/)

## 玩法

- 音符落到判定线时按 `空格` / `点击画面` / `触摸屏幕`（也支持 `J` / `F`）——收紧；长按 = 保持。
- 判定台皮肤可在「设置 → 判定台外观」切换：**花朵**（开放 → 按下合拢成花苞）或 **双腿**（外八站立 → 大腿贴合、小腿外张）。
- 支持长按（hold）、判定等级、最大连击、本地最佳成绩、按键时机诊断（早/晚 xx ms）与**按键延迟校准**。
- 内置曲目包括舒缓练习《潮汐小憩》、演示曲《刚好一拍》和《铃儿响叮当 · Jingle Bells》。
- 支持打谱编辑器：**跟拍录入**（边听边按，按下/抬起自动生成 tap / hold）、1/8·1/4 吸附与不吸附、裁短 hold、覆盖/跳过冲突、清空重录、试玩、导出 JSON。
- 自定义歌曲：统一的「＋ 导入歌曲」对话框，可上传本地音频（谱面 JSON 可选）或粘贴在线音频直链导入；只给音频会自动生成占位谱面。在线链接需要对方站点允许跨域（CORS）。
- 增强模式（`/civet/`）：通过 Web Bluetooth 读取 DG-LAB 灵猫（Civet）气压传感器，也提供模拟设备。仅面向成年人，非 DG-LAB 官方产品。

## 潮汐小憩

80 BPM，1 分 54 秒。前奏 6 秒后，跟随持续主音长按 2.25～3 秒，主音收束时松开。每个长按后有 9～9.75 秒空拍，最后 4 个短音每隔 3 秒轻按一次。伴奏与休息段的旋律不需要跟按。

练习参考 [NIDDK 的收紧、保持和充分放松建议](https://www.niddk.nih.gov/health-information/urologic-diseases/kegel-exercises) 和 [NHS 的长短收缩说明](https://www.nth.nhs.uk/resources/pelvic-floor-exercises-for-men/)。具体时值是游戏设计，不能代替个人训练计划。保持自然呼吸，不适请停止。

用 Node 和 FFmpeg 运行 `node scripts/make-tide.mjs` 可从同一份编曲生成原创音频、内置谱面和可导入的 `public/audio/tide.gangchart.json`。

## 灵猫自动判定

连接设备后选择「测试谱 · 自动校准」，按自然节奏完成约 30 秒的单拍和双拍。无需手动归零、测力度或测延迟。测试谱不计成绩，至少需要四个可靠单拍。报告区分本局实测和个人参数回放。有效真机配置会自动应用并保存到本机，重测可替换。模拟或中断测试不覆盖个人配置。

正式游玩每积累四个归属明确的短按，按中位偏差微调后续触发阈值与时间补偿。相对测试值，阈值变化上限为 ±25%，补偿上限为 ±80 ms。暂停、信号中断、退出或重开会放弃当局学习。正常结算后可查看微调次数，下一局继续使用。

测试报告可导出本局 CSV。正式局调试可在首页展开「调试与数据导出」，导出含实时阈值和补偿的采样记录。原始气压仅驻留在本机内存，导出文件请自行保管。

## 开发

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm test           # vitest
npm run build      # 产出 dist/
npm run preview    # 本地预览构建产物
```

技术栈：TypeScript + Vite；Web Audio API 主时钟、Canvas 2D 像素渲染、IndexedDB（idb-keyval）。没有后端、没有框架运行时依赖。

## 目录

```
src/
  core/        时钟、判定、会话调度、校准、在线导入解析、类型
  content/     内置演示曲（Web Audio 合成）、练习曲与圣诞曲谱面
  editor/      打谱编辑器、网格、实录冲突合并
  providers/   键盘 / 触摸输入；civet/ 灵猫 BLE + 气压管线
  render/      Canvas 渲染、主题、粒子、分数飘字、判定台皮肤（pads/）
  ui/          首页 / 选歌 / 设置 / 结果 / 加载遮罩 / 设备面板
  civet/       灵猫增强模式入口
public/
  audio/       练习曲与圣诞曲的 MP3 和示例谱面
  fonts/       Fusion Pixel 像素字体与许可证
scripts/       make-christmas-song.mjs（重新生成圣诞曲音频+谱面）
tests/         vitest 单测
LICENSES/      第三方许可全文（如 Apache-2.0）
```

## 许可与来源

- 项目代码以 [MIT License](LICENSE) 发布 · © 2026 麦极客 Maigic · [maigic.top](https://maigic.top/)
- 界面字体 [Fusion Pixel](https://github.com/TakWolf/fusion-pixel-font) 等按 OFL 等各自许可证分发（不适用 MIT），许可证文本见 `public/fonts/` 与 `public/fonts/LICENSES/`。
- 运行时依赖 `idb-keyval` 为 Apache-2.0；DG-LAB 灵猫协议文档引用为 CC BY 4.0。完整第三方许可与来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- 默认圣诞曲《铃儿响叮当 · Jingle Bells》：旋律由 James Lord Pierpont 于 1857 年发表，已进入公有领域；音频为本项目用 `scripts/make-christmas-song.mjs` **自行合成**的原创录音，不使用任何第三方录音。
- 内置演示曲《刚好一拍》由 Web Audio 实时合成，与谱面同源生成。
- 用户导入的歌曲/谱面仅保存在本机浏览器（IndexedDB），不会上传到任何服务器。
