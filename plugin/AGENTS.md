# plugin/ · DSH bundle（Host 工具 + Client 书架面板）

- 这里是 **DSH bundle**（`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`），不是仓库内工具。
- 插件只做**薄适配**：状态机、切块、召回都在 `.agent/tools/`；这里只做参数整形与文本渲染。改规则去 `.agent/tools/`，不要在这里复制一份。
- 工具只有四个：`novel_next` / `novel_read` / `novel_search` / `novel_apply`。新增工具要同步 `locale/*.json` 的描述与 `docs/DETAIL.md`。
- 人类入口是 `/novel` 命令（`status` / `next` / `read` / `apply`），与工具共用同一批渲染函数（`nextText` / `readText` / `applyText`），**不要在命令里另写一套状态机**。
- `client.js` 是 Client 半：注册 `main`（key `novel`）主面板与 `sidebar.footer.action` 入口。数据只走 Host 注册的精确路由（`/api/novel/v1/` 下四条）；面板不读盘、不猜状态、不引 Harness Client 包、颜色只用 `--dsw-alias-*`。
- 写盘的只有两处：`novel_apply`（`state.json`，必须支持 `dryRun`）与面板的提案审批（只改 `canon/proposals/*.md` 的 `status:` 一行）。其余一律只读。
- 改完要重载才生效：`plugin_manager remove_bundle` → `install_bundle`（同 `presets/`）。
- 测试：`.agent/tests/plugin.test.mjs` 用假 ctx 断言四个工具的注册与行为，不依赖 DSH 运行时。
