# .agent/ · 给 agent 的说明

- 这里是**仓库内工具**，不是 DSH 插件：`tools/`（validate、new-book、orchestrate、library、search）、`tests/`、`skills/`。
- 环境相关：`env.mjs`（读 `.env` + doctor）、`setup.mjs`（一键启动）、`embed.mjs`（OpenAI 兼容 embedding 客户端）。变量清单见 `docs/14`。
- 工具只用 Node 内置模块 + `yaml` 依赖；不调 shell、不依赖网络。
- 改工具必须加/改测试：`npm test`（目前是 `orchestrate` 的 11 个用例）。
- 提交前跑：`npm run validate && npm test`。
- 不要在这里写作品内容；不要碰 `works/` 下的正文（实验除外，且 `works/` 不入库）。
- 新增工具要在本目录 README 与根 `README.md` 的目录说明里登记。
