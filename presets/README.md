# presets · 四档案

四个 DSH agent preset 的**声明**。安装后，新会话的档案列表里会出现「探讨 / 大纲 / 写作 / 审核」。

## 安装

```text
plugin_manager(action="install_bundle", target="G:\\NovelWriting\\presets")
```

安装会注册一个 bundle 与四条 `preset-novel-*` 声明。已存在的会话不受影响，需要新建会话来选择新档案。

## 卸载

```text
plugin_manager(action="remove_bundle", target="@local/dsh-novel-presets")
```

## 改完预设怎么生效

修改 `cordis.patch.yml` 后，`install_bundle` 会因为“已安装”而拒绝重读。按顺序执行：

```text
plugin_manager(action="remove_bundle", target="@local/dsh-novel-presets")
plugin_manager(action="install_bundle", target="G:\\NovelWriting\\presets")
```

已存在的会话保持旧版本，只有新建会话才会用新声明。

## 设计边界（重要）

- **工具层不能按目录授权**：四个档案都启用了文件写工具，因为写作要写 chapters、审核要写 reviews。目录权限靠三样东西：`AGENTS.md` 的契约、审核的独立性、以及人工 gate。不要误以为选了「审核」档案就物理上改不了正文。
- **人格只写职责**：不写“你是世界级作家”这类空话，只写：负责什么、只能改哪、什么算完成、什么算失败。
- **规则单一来源**：文件契约、写作规范、DoD 全在根目录 `AGENTS.md`，改规则改那里，不改这里。
- **配置在书里**：字数、阈值、权重、闸门都在 `works/<book>/book.yml`，档案不写死。

## 能力边界（v0.2）

各档案只做自己那一段；跨角色时**不代做**，建议新开 session 换档案：

| 档案 | 做什么 | 不做什么 | 越界时怎么回 |
|---|---|---|---|
| 探讨 | 题材、卖点、世界观与人物提案 | 卷纲、章纲、正文、审校单 | “属于【大纲】/【写作】，建议新 session” |
| 大纲 | canon、卷纲、章纲、伏笔、应用提案 | 正文、审校结论 | “属于【写作】/【审核】，建议新 session” |
| 写作 | 当前章正文与 notes | canon、outline、reviews | “属于【大纲】/【审核】，建议新 session” |
| 审核 | `reviews/NNNN.json` | 正文、设定 | “属于【写作】/【大纲】，建议新 session” |

## 已验证 / 未验证

- 声明格式按 `@deepseek-ai/dsh-agent-preset` 的 bundle patch 写法（参考 `dsh-web-app` 的 `minimal.patch.yml`）。
- 2026-12-13 已在 `desktop` profile 安装：`@local/dsh-novel-presets` 写入 profile 的 bundles 列表，四条 `preset-novel-*` 均出现在 Host Config 目录（schema 解析通过）。
- **仍需验证**：新建一个会话，在档案列表里实际选择「写作」跑一次读写；确认 `tool-fs` / `tool-fs-search` / `tool-web` / compaction 在该会话内激活。

## 后续

- M2：给编排者加一个 `novel-orchestrator` 档案（读 state、派活、更新 state），或直接用脚本驱动，避免让模型做状态机。
