# Obsidian Prism × HeiGe Codex Skin Studio (凡人修仙传 · 韩立 4K)

Reversible Windows Codex Desktop adaptation of [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (upstream **`v1.0.9` stable** at `f7568cea57672d0d51dcee96d4f2e52b4a87601e`) fully integrated with **HeiGe Codex Skin Studio (`v5.5.18`)** and the **「凡人修仙传 · 韩立青竹剑 4K」** theme.

将最新正式版 **Obsidian Prism `v1.0.9`** 与 **HeiGe Codex Skin Studio（`v5.5.18`）**、**「凡人修仙传 · 韩立 4K」** 主题完整整合至同一仓库，开箱即用、支持一键启动与无损还原。

## Repository Layout / 仓库结构

- `src/` — Obsidian Prism 完整 Codex 适配层（宿主接口、原版引擎调度、模型控件、Studio、Workbench、遥测试管、本地服务与守护进程）。
- `vendor/obsidian-prism/` — 上游 **Obsidian Prism `v1.0.9` 正式版**源码（原样保留）。
- `heige/` — 完整内置 **HeiGe Codex Skin Studio `v5.5.18`**（含 `themes/fanren-hanli-4k/`、内置多套主题、Windows CDP 公共库 `common.ps1` 与独立启动器 `heige/launcher/`）。
- `tools/` — 一键启动（`launch.ps1`）、一键还原（`restore.ps1`）、打包（`stage.mjs`）及主题资产（`assets/fanren-hanli-4k.jpg` 原生 `3840×2160` 4K 青瞳韩立壁纸、`palettes.json`、`prism.css`）。
- `test/` & `docs/` — 单元测试套件与架构/能力边界文档。

## Features / 核心特性

- **默认主题「凡人修仙传 · 韩立 4K」（`fanren`）** + 原版 4 套配色（深空黑曜 / 暖炭玄岩 / 白昼冷晶 / 暖白画册），Studio 内一键切换。
- **WebGL2 字符涟漪 & 底部极光地平线**（支持持续环境呼吸与鼠标划过涟漪，窗口隐藏自动休眠）。
- **FastDOM 丝滑输入光标**（`smooth-caret.js`）+ **对话地平线光环**（`conv-aura.js`）。
- **四伙伴骨骼物理引擎**（`dual-mascot-rig.js`，默认 `quad`：`cat` / `clawd` / `dragon` / `whale`，拖动、堆叠、11 种栖息地）。
- **2D 元素周期表模型选择器 & 3D WebGL 物理键盘**（一键切换，直连 Codex 真实可用模型）+ **星空推理强度滑块**。
- **WebGL2 物理液体上下文试管 & 真实双窗口额度**（5 小时 / 周配额与重置时间）。
- **流式回复编排、会话切换过渡、侧栏微动效、Prism Studio 与 Workbench**。
- **开箱即用**：`tools/launch.ps1` 自动复用内置 `heige/scripts/windows/lib/common.ps1`，新电脑无需单独安装 HeiGe。

## Quick Start (Windows) / 快速开始

Requirements / 环境要求：Windows 版 Codex Desktop + Node.js 22+。

### 模式一：完整整合版（Obsidian Prism `v1.0.9` + 凡人修仙传 4K，推荐）
```powershell
# 启动（默认进入凡人修仙传 4K + 四伙伴 + 青金极光）
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\launch.ps1 -Theme fanren

# 一键停止守护进程并还原 Codex 原生外观
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\restore.ps1
```

### 模式二：独立轻量 HeiGe 模式（仅 HeiGe + 凡人修仙传 4K）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\heige\launcher\launch.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\heige\launcher\restore.ps1
```

## Development & Tests / 开发与测试

```bash
npm test
node tools/stage.mjs /absolute/empty/output
```

See [docs/CAPABILITIES.md](docs/CAPABILITIES.md) and [docs/ORIGINAL-ENGINES.md](docs/ORIGINAL-ENGINES.md) for verified functionality and architecture boundaries.

## License & Attribution / 许可与致谢

- Licensed under **GPL-3.0-only** (`LICENSE`, `NOTICE`, and `vendor/obsidian-prism/NOTICE`).
- Upstream Obsidian Prism authors: **RMvdesi** and upstream contributors (`vendor/obsidian-prism` preserved byte-for-byte at `v1.0.9`).
- HeiGe Codex Skin Studio (`v5.5.18`) bundled under `heige/`.
