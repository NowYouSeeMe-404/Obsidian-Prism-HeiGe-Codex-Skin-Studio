# Obsidian Prism for Codex Desktop

Reversible Windows Codex Desktop adaptation of [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (upstream `v1.0.9-beta.9` at `e9c528f54a6511e625d9781b1ab0a2849725ab94`) integrated with the **HeiGe Codex Skin Studio** **「凡人修仙传 · 韩立青竹剑 4K」** theme.

将 **Obsidian Prism** 的视觉引擎与可适配功能移植至 Windows Codex Desktop，支持一键切换配色与一键还原。当前用户默认采用无壁纸黑曜主题；凡人 4K 仅作为可选主题保留。具体宿主差异见能力清单，不宣称所有 Antigravity 原生功能完全等价。

## Features / 核心特性

- **5 Built-in Themes / 五套内置主题**：
  - **FanRen 4K（凡人修仙传 · 韩立青竹剑 4K）**：3840×2160 4K 壁纸、青竹绿（`#79a995`）+ 仙金（`#c8ac61`）+ 磨砂青玉玻璃侧栏与输入框、青金呼吸极光。
  - **Obsidian（深空黑曜）** / **Warm（暖炭玄岩）** / **Crystal（白昼冷晶）** / **Alabaster（暖白画册）**，支持跟随系统深浅色。
- **Original Obsidian Prism Engines / 原版引擎直接驱动**（`vendor/obsidian-prism` 原样保留）：
  - **WebGL2 字符涟漪 & 底部极光地平线**（支持持续环境呼吸与鼠标划过涟漪，窗口隐藏时自动休眠）。
  - **FastDOM 丝滑输入光标**（`smooth-caret.js`）与 **对话地平线光环**（`conv-aura.js`）。
  - **四伙伴骨骼物理引擎**（`dual-mascot-rig.js`，`cat` / `clawd` / `dragon` / `whale`，拖动、堆叠、11 种栖息地）。
  - **2D 元素周期表模型选择器 & 3D WebGL 物理键盘**（一键切换，直连 Codex 真实可用模型）。
  - **星空推理强度滑块**（直连 Codex 原生推理档位）。
  - **WebGL2 物理液体上下文试管 & 真实双窗口额度**（读取 Codex 原生 5 小时 / 周配额与重置时间）。
  - **流式回复编排、会话切换丝绒过渡、侧栏微动效、折叠思考区揭示、Prism Studio 与 Workbench**。

## Quick Start (Windows) / 快速开始

Requirements / 环境要求：
- Windows Codex Desktop
- Node.js 22+

```powershell
# 启动 Obsidian Prism（包含凡人修仙传 4K 主题）
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\launch.ps1

# 停止守护进程并完整还原 Codex 原生外观
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\restore.ps1
```

- Settings and runtime state live in `%LOCALAPPDATA%\CodexPrismFull`.
- Current user preference: **Obsidian, no wallpaper**. Selecting the optional FanRen 4K preset explicitly enables its embedded image; **Disable wallpaper** returns that preset to Obsidian.
- Click **Prism** (bottom-right) to switch between `FanRen 4K` and the four Obsidian Prism palettes, adjust glow intensity, companions, habitat, or model display mode.
- Click **Prism models** for the 2D Periodic Table / 3D WebGL Keyboard and Starfield Reasoning Slider.

## Development & Tests / 开发与测试

```bash
npm test
node tools/stage.mjs /absolute/empty/output
```

See [docs/CAPABILITIES.md](docs/CAPABILITIES.md) and [docs/ORIGINAL-ENGINES.md](docs/ORIGINAL-ENGINES.md) for architecture details and verified capability boundaries.

## License & Attribution / 许可与致谢

- Licensed under **GPL-3.0-only** (`LICENSE`, `NOTICE`, and `vendor/obsidian-prism/NOTICE`).
- Upstream Obsidian Prism authors: **RMvdesi** and upstream contributors (`vendor/obsidian-prism` preserved byte-for-byte).
- **凡人修仙传 · 韩立青竹剑 4K** theme palette & 4K artwork integrated from the user's **HeiGe Codex Skin Studio** setup.
