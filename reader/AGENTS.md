# reader/ · 给 agent 的说明

- 纯静态阅读器：`index.html` + `app.js` + `style.css`，**双击即可打开**，不依赖服务端。
- 数据来自 `npm run library`：生成 `reader/library.json` 与 `reader/data.js`；两者都不入库（正文与索引）。
- `data.js` 用 `<script>` 加载是因为 `file://` 下 `fetch` 会被拦；百万字级别未来改插件按需读。
- 不写 `works/`；不要在这里做编辑、发布、账号。
- 最终形态是 DSH bundle（Host 工具 + Client 面板，见 ADR-0019）；静态页只作过渡，数据层保持不变。
- 验证方式：`node --check reader/app.js`，或 headless 渲染：
  `msedge --headless=new --dump-dom "file:///.../reader/index.html#/read/<book>/1"`。
