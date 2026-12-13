# reader/ · 给 agent 的说明

- 纯静态阅读器：`index.html` + `app.js` + `style.css`，**双击即可打开**，不依赖服务端。
- 数据源两层（#42）：**http(s) 下优先读 Host** 的 `/api/novel/v1/library` + `/chapter`（与面板同一组接口，按章取正文）；取不到或 `file://` 打开时退回 `data.js`。
- `npm run library` 仍生成 `reader/library.json` 与 `reader/data.js` 作为静态兜底；两者都不入库（正文与索引）。
- `app.js` 顶部的 `window.__novelReaderReady` 是「首屏渲染完成」的 promise，测试靠它等待（`.agent/tests/reader.test.mjs` 用假 DOM/fetch 跑三种数据源场景）。
- 不写 `works/`；不要在这里做编辑、发布、账号。
- 最终形态是 DSH bundle（Host 工具 + Client 面板，见 ADR-0019）；静态页只作过渡，数据层保持不变。
- 验证方式：`node --check reader/app.js`，或 headless 渲染：
  `msedge --headless=new --dump-dom "file:///.../reader/index.html#/read/<book>/1"`。
