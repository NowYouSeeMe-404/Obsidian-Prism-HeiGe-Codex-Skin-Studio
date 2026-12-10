# HeiGe Codex Skin Studio — 凡人修仙传 · 韩立 4K

纯净版 **HeiGe Codex Skin Studio**（v5.5.18）+ **「凡人修仙传 · 韩立青竹剑 4K」** 主题皮肤（已移除全部 Obsidian Prism 相关内容）。

## 包含内容
- `themes/fanren-hanli-4k/`：原生 `3840×2160` 4K 青瞳韩立壁纸与青竹绿（`#79a995`）+ 仙金（`#c8ac61`）+ 深青玉（`#172824`）配色定义。
- `themes/`：HeiGe 内置多套主题。
- `src/` & `scripts/`：HeiGe Codex Skin Studio 完整引擎与跨平台脚本。
- `launcher/`：开箱即用的 Windows 启动与一键还原脚本。

## 快速开始（Windows）

环境要求：Windows 版 Codex Desktop + Node.js 22+。

```powershell
# 应用「凡人修仙传 · 韩立 4K」皮肤
powershell -NoProfile -ExecutionPolicy Bypass -File .\launcher\launch.ps1

# 一键还原 Codex 原生外观
powershell -NoProfile -ExecutionPolicy Bypass -File .\launcher\restore.ps1
```

也可以直接使用 HeiGe CLI 管理内置主题：

```bash
node src/cli.mjs list
node src/cli.mjs status
node src/cli.mjs apply
```