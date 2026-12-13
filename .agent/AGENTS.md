# .agent/ · 给 agent 的说明

- 这里是**仓库内工具**，不是 DSH 插件：`tools/`（validate、new-book、orchestrate、library、search、index）、`tests/`、`skills/`。
- 环境相关：`env.mjs`（读 `.env` + doctor）、`setup.mjs`（一键启动）、`embed.mjs`（OpenAI 兼容 embedding 客户端）。变量清单见 `docs/14`。
- 工具只用 Node 内置模块 + `yaml` 依赖；不调 shell。唯一的网络出口是 embedding 服务（`embed.mjs` / `index.mjs` 调 `NOVEL_EMBED_BASE_URL`），且必须可降级。
- 改工具必须加/改测试：`npm test`（`orchestrate` 20 例 + `index` 12 例 + `search` 12 例）。测试不许连网：embedding 由调用方注入（见 `index.test.mjs` / `search.test.mjs` 的假 embedder）。
- 提交前跑：`npm run validate && npm test`。
- 不要在这里写作品内容；不要碰 `works/` 下的正文（实验除外，且 `works/` 不入库）。
- 新增工具要在本目录 README 与根 `README.md` 的目录说明里登记。
