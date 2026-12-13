# 13 · DSH 插件生态调研（方向一输入）

> 数据来源：`awesome-dsh-plugin/awesome-dsh-plugin` 的 star 快照（1443 个插件条目，2026-12 抓取）、`dsh-market`、以及本机 profile 已装的 32 个 bundle。star 数是快照，不代表质量。

## 一、排名前 30（按 star）

| # | 插件 | 类别 | 它让 DSH 能做什么 |
|---|---|---|---|
| 1 | [OpenViking dsh-memory-plugin](https://github.com/volcengine/OpenViking) | 记忆 | 跨会话长期记忆、检索 |
| 2 | [hindsight](https://github.com/vectorize-io/hindsight) | 记忆 | 编码 agent 的记忆/经验回放 |
| 3 | [archify](https://github.com/tt-a1i/archify) | 架构 | 代码/系统结构可视化 |
| 4 | [ouroboros](https://github.com/Q00/ouroboros) | 记忆 | 自演化记忆环 |
| 5 | [dsh-web-ui](https://github.com/zhu1090093659/dsh-web-ui) | UI | Web 工作台聚合 |
| 6 | [mirage](https://github.com/strukto-ai/mirage) | UI | 类型化界面组件 |
| 7 | [modlens](https://github.com/liustack/modlens) | 视觉 | 模型/图片理解 |
| 8 | [DSH-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) | UI | 可定制侧边栏 |
| 9 | [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) | UI | 终端界面 |
| 10 | [dsh-deep-whale](https://github.com/Small-tailqwq/dsh-deep-whale) | UI | 桌面宠物/装饰 |
| 11 | [ds-harness-remote](https://github.com/liguobao/ds-harness-remote) | 接入 | 远程访问 |
| 12 | [dsh-market](https://github.com/dsh-market/dsh-market) | 分发 | 插件市场 |
| 13 | [openpets](https://github.com/OpenPetsHQ/openpets) | UI | 桌宠 |
| 14 | [Aegis](https://github.com/GanyuanRan/Aegis) | 安全 | 权限/审计 |
| 15 | [tongflow](https://github.com/tong-io/tongflow) | 工作流 | 流程编排 |
| 16 | [api-relay-audit](https://github.com/toby-bridges/api-relay-audit) | 审计 | API 中转审计 |
| 17 | [dsh-vision-router](https://github.com/ysr666/dsh-vision-router) | 视觉 | 视觉路由 |
| 18 | [dsh-vision-toolkit](https://github.com/Anionex/dsh-vision-toolkit) | 视觉 | 视觉工具集 |
| 19 | [dsh-agent-teams](https://github.com/NanmiCoder/dsh-agent-teams) | 多 agent | 团队/任务板 |
| 20 | [dsh-ads](https://github.com/Nagi-ovo/dsh-ads) | 广告 | 展示位 |
| 21 | [treg](https://github.com/superdesigndev/treg) | 检索 | 结构化检索 |
| 22 | [superdesign-skill](https://github.com/superdesigndev/superdesign-skill) | 技能 | 设计技能包 |
| 23 | [dsh-context](https://github.com/bowenliang123/dsh-context) | 上下文 | 上下文管理 |
| 24 | [MisakaNet](https://github.com/Ikalus1988/MisakaNet) | 网络 | 网络工具 |
| 25 | [dsh-at-file](https://github.com/FSMargoo/dsh-at-file) | 输入 | @ 文件引用 |
| 26 | **[AI-Novel-Writer](https://github.com/EthanYoQ/AI-Novel-Writer)** | 写作 | 小说工作台 + preset + 提案箱 |
| 27 | [harmony-next.skills](https://github.com/linhay/harmony-next.skills) | 技能 | 鸿蒙开发技能 |
| 28 | [flowix-memory](https://github.com/text2future/flowix) | 记忆 | 记忆流 |
| 29 | [dsh-browser](https://github.com/omdsh-dev/dsh-browser) | 浏览器 | 受控浏览器 |
| 30 | [oh-dsh](https://github.com/hust-open-atom-club/oh-dsh) | 工作台 | 一站式工作台 |

## 二、能力版图（这些插件共同说明 DSH 能做到什么）

1. **UI 即插件**：侧边栏、面板、抽屉、TUI、桌宠都能挂；客户端扩展点足够做阅读器。
2. **工具即插件**：Host 可以注册模型可调用的工具（`novel_read` 这类），也能注册命令。
3. **预置档案可随插件安装**：AI-Novel-Writer 用“Preset installation”把自带 preset 装进 profile，装完新会话可选。
4. **人审闸门**：AI-Novel-Writer 的 V2 用 proposal inbox——模型只提议、人应用，和我们“提案→批准”是同一思路，但它有 UI。
5. **记忆/检索**：前 4 名里 3 个是记忆类，说明长上下文/长期记忆是刚需；我们的 canon/索引方向一致。
6. **分发**：`dsh-market`、`plugin_market` 已存在，插件可被搜索、一键装。

## 三、重点参考：AI-Novel-Writer（393★，已冻结在 0.1.0）

它做的事：

- 插件内置小说工作台（Client）：“小说工作台”侧边栏入口
- 两个工具：`novel_read`（V1）/ `novel_propose_change`（V2，只提议不落盘）
- 项目存储：V1 是 `.ai-novel/` + `chapters/NNNN.md`；V2 是 `.ai-novel/novel.db`（SQLite）+ 提案箱 + 变更审计
- 读取上限 512KiB/资产、20 条查询；提案上限 2MiB、20 条待审
- 写文件用 SHA-256 revision 校验，过期报 `STALE_REVISION`
- 安装时自带 preset，新会话选「AI 小说作家 V2」

和我们的差异：

| 维度 | AI-Novel-Writer | dsh-novel |
|---|---|---|
| 存储 | SQLite 项目库 | 文件（canon/outline/chapters/reviews） |
| 角色 | 一个主 preset + 工作台 | 四档案分工 + 编排器 |
| 人审 | 提案箱 UI | 文件提案 + `book.yml` 闸门 |
| 阅读 | 工作台内看 | 独立阅读器（最终 bundle） |
| 状态 | 插件管理 | 文件可重建、可 git |

可借鉴：**工具名用 `novel_*`、读取加字节上限、写走提案、revision 校验防覆盖、preset 随插件安装、提案要有 UI**。

## 四、对方向一的结论

1. 我们做 **bundle**：Host 注册 `novel_library` / `novel_read` / `novel_next` / `novel_apply` 四个工具，Client 出书架 + 审校 + 提案箱面板。
2. 提案箱优先于文件手改：沿用现有 `canon/proposals/` 作为数据源，UI 只是它的视图。
3. `/novel` 命令走 `dsh-commands`，只包 `status/next/read/apply`，不做全量。
4. 分发可上 `plugin_market`；安装时自带四档案。
5. 差异化：**文件式、可 git、可换模型、四档可分可合**；不跟 SQLite 工作台正面撞。

## 参考

- awesome 列表：<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>
- dsh-market：<https://github.com/dsh-market/dsh-market>
- AI-Novel-Writer：<https://github.com/EthanYoQ/AI-Novel-Writer>
