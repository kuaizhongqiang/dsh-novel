# dsh-novel 工具

把 dsh-novel 的四段循环（探讨 → 大纲 → 写作 → 审核）接进 DSH 会话：不用切终端，就能问“下一章该谁做什么”、读章节、检索设定与伏笔、把审校单落盘。

## 四个工具

| 工具 | 作用 | 是否写盘 |
|---|---|---|
| `novel_next` | 读 state/章纲/正文/审校单，算下一步派给谁（或停止的原因） | 否 |
| `novel_read` | 读一章正文 + 审校单摘要，可限字数 | 否 |
| `novel_search` | 结构化（人物/伏笔/第 N 章，带行号）+ 向量 + 词法三路召回 | 否 |
| `novel_apply` | 应用审校单：通过则章号 +1、重算 phase；不通过回写作；超轮次升级 | **是**（`state.json`），支持 `dryRun` |

## 安装

1. 插件需要能读到你的作品仓库（`works/<book>/` 与 `.agent/tools/`）。默认用进程工作目录，也可以在插件配置里写 `root`。
2. 在 DSH 的 Plugins 里 **Add plugin** 选本目录，或用 `plugin_manager action=install_bundle target=<仓库绝对路径>\plugin`。
3. 装完新会话里直接问模型：「用 novel_next 看看 lab-demo 下一章该谁做」。

## 边界

- 工具只做**读与推进状态**，不写正文、不改 canon、不改大纲；写作与审核仍由对应档案角色产出。
- `novel_apply` 会写 `state.json`，跑之前最好先 `dryRun: true` 看一眼判定。
- 检索在没有 embedding 服务时会自动降级成“结构化 + 词法”，不会报错。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `root` | 进程工作目录 | 作品仓库根目录（含 `works/`） |

工具实现固定从本包上一级的 `.agent/tools/` 加载；插件只做参数整形与文本渲染，不复制规则。
