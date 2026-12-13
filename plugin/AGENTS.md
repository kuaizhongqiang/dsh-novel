# plugin/ · DSH Host 工具 bundle

- 这里是 **DSH bundle**（`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`），不是仓库内工具。
- 插件只做**薄适配**：状态机、切块、召回都在 `.agent/tools/`；这里只做参数整形与文本渲染。改规则去 `.agent/tools/`，不要在这里复制一份。
- 工具只有四个：`novel_next` / `novel_read` / `novel_search` / `novel_apply`。新增工具要同步 `locale/*.json` 的描述与 `docs/DETAIL.md`。
- 只有 `novel_apply` 会写盘（`state.json`），必须支持 `dryRun`。
- 改完要重载才生效：`plugin_manager remove_bundle` → `install_bundle`（同 `presets/`）。
- 测试：`.agent/tests/plugin.test.mjs` 用假 ctx 断言四个工具的注册与行为，不依赖 DSH 运行时。
