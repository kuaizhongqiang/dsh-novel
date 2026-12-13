# dsh-novel 工具与书架面板

把 dsh-novel 的四段循环（探讨 → 大纲 → 写作 → 审核）接进 DSH：会话里问“下一章该谁做什么”、读章节、检索设定与伏笔、把审校单落盘；侧栏脚部的「书架」打开一个面板，看进度、读正文、处理设定变更提案。

## 四个工具

| 工具 | 作用 | 是否写盘 |
|---|---|---|
| `novel_next` | 读 state/章纲/正文/审校单，算下一步派给谁（或停止的原因） | 否 |
| `novel_read` | 读一章正文 + 审校单摘要，可限字数 | 否 |
| `novel_search` | 结构化（人物/伏笔/第 N 章，带行号）+ 向量 + 词法三路召回 | 否 |
| `novel_apply` | 应用审校单：通过则章号 +1、重算 phase；不通过回写作；超轮次升级 | **是**（`state.json`），支持 `dryRun` |

## 书架面板

点左侧栏脚部的「📚 书架」把主面板切到它；面板读的是同一份磁盘状态（`works/<book>/`），不另建数据。

- **书架**：顶部按书切换，显示 phase 与当前章。
- **目录**：每章一行，带审校角标（通过 / 未过 / 待审 / 待写 + 分数）。
- **正文**：点章号读全文，标题下带审校摘要（总分、冲突数与 mustFix 条数）。
- **提案箱**：`canon/proposals/` 的提案按状态排序，待审批的一条可以直接「批准 / 驳回」——这是唯一从面板写盘的动作，只改提案 YAML 头的 `status:` 一行。

数据入口是 Host 侧注册的三条精确路由（都在 `/api/novel/v1/` 下）。它们不借 DSH 的登录态，改用**只认本机回环**的校验：`Host` 头必须是 `127.0.0.1` / `localhost` / `[::1]`，带 `Origin` 时也必须回环，否则 403（挡隧道与反代，见 ADR-0024）。

| 路由 | 返回 |
|---|---|
| `GET /api/novel/v1/library` | 书架 + 目录 + 提案箱（不含正文全文） |
| `GET /api/novel/v1/chapter?book=&n=` | 一章正文与审校摘要 |
| `POST /api/novel/v1/proposal` | `{book, id, status}`：改提案状态 |

面板与阅读器共用这一条入口；embedding / 检索不在面板里做，`novel_search` 负责。

## `/novel` 命令

输入框里打 `/novel` 就有用法提示（会出现在命令触发列表里）：

```
/novel status                       每本书的 phase、当前章、待审批提案
/novel next [book]                  下一步该谁做（书只有一本时可省）
/novel read <book> [章] [字数上限]   读一章 + 审校摘要
/novel apply <book> [--dry]         应用审校单；--dry 只试算
```

命令和四个工具调的是**同一批函数**（`nextText` / `readText` / `applyText` / `statusText`），所以两边不会给出不一样的结果；命令只是省掉「先让模型调工具」这一步。

## 安装

1. 插件需要能读到你的作品仓库（`works/<book>/` 与 `.agent/tools/`）。默认用**插件所在的仓库根**（`plugin/` 的上一级）；作品放在别处时在插件配置里写 `root`。
2. 在 DSH 的 Plugins 里 **Add plugin** 选本目录，或用 `plugin_manager action=install_bundle target=<仓库绝对路径>\plugin`。
3. 装完新会话里直接问模型：「用 novel_next 看看 lab-demo 下一章该谁做」。

## 边界

- 工具只做**读与推进状态**，不写正文、不改 canon、不改大纲；写作与审核仍由对应档案角色产出。
- `novel_apply` 会写 `state.json`，跑之前最好先 `dryRun: true` 看一眼判定。
- 检索在没有 embedding 服务时会自动降级成“结构化 + 词法”，不会报错。
- 面板里点「批准 / 驳回」等于**人**改提案状态（根 `AGENTS.md` §2 允许），但应用提案、回写 canon 仍由大纲角色做。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `root` | `plugin/` 的上一级（仓库根） | 作品仓库根目录（含 `works/` 与 `.agent/tools/`） |

工具实现固定从本包上一级的 `.agent/tools/` 加载；插件只做参数整形与文本渲染，不复制规则。
