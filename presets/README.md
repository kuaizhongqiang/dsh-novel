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

## 设计边界（重要）

- **工具层不能按目录授权**：四个档案都启用了文件写工具，因为写作要写 chapters、审核要写 reviews。目录权限靠三样东西：`AGENTS.md` 的契约、审核的独立性、以及人工 gate。不要误以为选了「审核」档案就物理上改不了正文。
- **人格只写职责**：不写“你是世界级作家”这类空话，只写：负责什么、只能改哪、什么算完成、什么算失败。
- **规则单一来源**：文件契约、写作规范、DoD 全在根目录 `AGENTS.md`，改规则改那里，不改这里。
- **配置在书里**：字数、阈值、权重、闸门都在 `works/<book>/book.yml`，档案不写死。

## 已验证 / 未验证

- 声明格式按 `@deepseek-ai/dsh-agent-preset` 的 bundle patch 写法（参考 `dsh-web-app` 的 `minimal.patch.yml`）。
- **尚未在本机安装验证**。安装后需检查：四个预设是否出现在列表、能否新建会话、`tool-fs` / `tool-fs-search` / `tool-web` / compaction 是否正常激活。

## 后续

- M2：给编排者加一个 `novel-orchestrator` 档案（读 state、派活、更新 state），或直接用脚本驱动，避免让模型做状态机。
