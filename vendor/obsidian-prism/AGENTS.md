# AGENTS.md — Obsidian Prism 实战开发合同（精简高信噪比版）

> **定位**：所有 AI 代理在 Obsidian Prism 仓库执行开发、瘦身与审查的实战不变量。凡已由 `npm run test:gates`（28/28）自动机检的规则（零外部依赖、DAG 分层、`.cjs`/`.mjs` 边界、模块行数、24 条通道预算、四防安全、9 语种零汉字泄漏、命名与编码卫生）**不在此重复抄写**——交卷必跑绿即可，严禁篡改门禁。
>
> - 架构宪法：[`.github/ARCHITECTURE.md`](./.github/ARCHITECTURE.md) ｜ 架构决策卡（ADR）：[`docs/adr/README.md`](./docs/adr/README.md) ｜ 路线图：[`docs/ROADMAP.md`](./docs/ROADMAP.md)

---

## 一、产品身份卡与架构反胶水尺子（审改代码前必读）

- **产品定位与运行模型**：面向单个用户的本地 Antigravity 桌面客户端 UI/体验增强插件（主旨：体验对标 Codex / Claude Desktop 的更好 Antigravity + 补齐官方短板），运行于单机浏览器与本地 Node 守护进程，**无公网多租户高并发后端**。
- **审查只盯真要命处**：别把宿主搞白屏/崩溃、别写死随机混淆类名、别漏清理监听器/定时器造成泄漏、绝不碰用户受保护配置、守住 300Hz 丝滑与模块按需隔离（关闭态 `0 B`）。**明确不审（禁大厂后端脑补）**：禁止为单机局部逻辑建议工厂/DI 容器/多余抽象层、分布式锁或顺手重构旁边无关老代码。

1. **外边界严防死守 × 内部核心直接删胶水**：
   - **L1 外部不可信边界**（用户配置/文件读写、HTTP/IPC 入参、第三方响应、宿主 DOM、权限校验）：只在此处一次性清洗收窄数据并严格 **Fail-Closed**；失败须显式报错或标明降级状态，**严禁静默吞错返回 `[]` / `""` 假装成功**；
   - **L2 已清洗内部核心**：直接删除重复判空、无意义默认值与宽泛 `try/catch` 吞错块；核心不变量被破坏时 **Fail-Loud** 向上冒泡给边界接管，绝不带着脏状态苟活。
2. **本质复杂写显式状态机 × 松散模型直接换模型消灭状态**：
   - 问题域固有复杂（如守护进程连接周期、多步异步取消、协议流转）堂堂正正写清晰的显式状态机（参考 [`src/daemon/session-fsm.mjs`](./src/daemon/session-fsm.mjs)），绝不退回草台裸写；
   - 若并发撕裂或满屏空值判断源于一开始选了过于复杂的缓存/防抖/松散布尔模型，**直接换更简模型消灭非法状态**，严禁靠叠多层锁、屏障与胶水分支硬兜。
3. **外部 AI 审查（Codex 等）三元过滤铁律**：
   - 严禁条件反射照单全收审查意见；每条意见必须先分类裁决：
     - **A 类（真外边界洞 / 真数据损坏路径）** → 必改（优先收窄入口或厘清所有权）；
     - **B 类（原设计松散诱发的真隐患）** → 换简单模型根治，不打补丁叠锁；
     - **C 类（上下文盲区误报 / 假想并发表演）** → **坚决拒改（Reject）**，最多补 1 行契约注释，绝不向核心代码灌入无用胶水。

---

## 二、四态真交付与 300Hz 体验红线

- **四态严禁虚报**：严格区分 ① 进仓（`test:gates` + 定向/全量单测绿）② 经 [`src/platform/install-manifest.cjs`](./src/platform/install-manifest.cjs) 0-DIFF 热同步实机（绝不动用户 `config.json` / 壁纸等受保护资产，清 `.bundle-cache` 并仅重启 `.daemon.pid`）③ 改动 `installer/` C#/Swift 后重编替换实机二进制 ④ 实机 CDP（`probe-host-compat.mjs --live` `brokenCritical=0`、`profile-live-perf.mjs` `HEALTHY`）与肉眼双图验收。
- **浮层/弹窗改宽铁律**：先用实机 CDP 查至最外层带边框可视外壳（禁只锁内层像素宽），实测全子元素 `0px` 穿框且切态 `outerWidthDelta === 0`，审图必看全屏 + 外扩 60px 局部特写双图。
- **禁 C 类负优化**：默认档（`balanced`/`quality`）严禁砍流畅 GPU 合成动画为低帧 `steps()`、严禁砍核心浮层毛玻璃或在滚动/流式时反复开关 `backdrop-filter` 闪屏、严禁切窗 `win-blur` 冻死宿主运行指示器、严禁对消息/代码块套用破坏 `sticky` 的 `content-visibility: auto`。

---

## 三、黄金路径与门禁锁

- **新增按需通道**：`>3` 文件新功能先对齐 [`docs/ROADMAP.md`](./docs/ROADMAP.md) 领号；唯一在 [`src/channels/registry.cjs`](./src/channels/registry.cjs) 注册、[`src/config/schema.cjs`](./src/config/schema.cjs) 与 [`config.example.json`](./config.example.json) 单源同步，确保开关 `off = 0 B` 且不往 Ch1 塞非首屏大模块（反混淆禁缩单字母变量凑预算，见 [`ADR-008`](./docs/adr/ADR-008-budget-headroom-and-anti-obfuscation.md)）。
- **宿主兼容**：改选择器前先跑 `node scripts/probe-host-compat.mjs --live` 取真锚点，跨模块收口至 [`src/compat/host-selectors.cjs`](./src/compat/host-selectors.cjs)。
- **升版与边界**：统一走 `node scripts/bump-version.mjs <ver>`；私有备份仓可自动推 `HEAD:refs/heads/main`（禁碰本地 `obsidian-prism-dev` 未提交草稿），一切公开仓云端写操作须获维护者明示批准。
- **门禁不可篡改锁**：严禁擅自放宽 `test/gates/*` 阈值、删除断言或往豁免白名单塞新条目；确需例外须先停手获批并补 ADR。

---

## 四、验证命令与索引

```bash
npm run test:gates                 # 内环必跑（3秒机械宪法/安全/预算/i18n/卫生门禁）
npm run version:check              # 版本多端一致校验
node scripts/run-tests.mjs --all   # 大合入 / 发版外环全量回归
```

- 贡献指南：[`.github/CONTRIBUTING.md`](./.github/CONTRIBUTING.md) ｜ 签名与合规：[`docs/CODE_SIGNING_POLICY.md`](./docs/CODE_SIGNING_POLICY.md)
