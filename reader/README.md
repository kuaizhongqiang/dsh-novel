# reader · 阅读器 v0

双击 `index.html` 就能读，不需要启动服务。

## 生成数据

```powershell
npm run library
```

会从 `works/` 生成：

- `reader/library.json`：给未来的 DSH 插件 / MCP 用
- `reader/data.js`：给静态页用（`window.DSH_NOVEL_LIBRARY`）

两者都不入库（正文与索引都可能剧透）。

## 功能

- 书架 → 目录 → 阅读
- 章节状态与评分角标
- 人物卡、伏笔表
- 方向键翻页、深浅色切换

## 为什么用 `data.js` 而不是 `fetch`

浏览器在 `file://` 下会拦截 `fetch`。用 `<script>` 加载数据，双击即可读；代价是数据全量进内存，百万字级别要换成插件按需读。

## 最终形态

**硬约束**：阅读器最终必须融入 DSH 生态（插件 / MCP / 其他可调用可展示形态），静态页只是过渡。选型见 issue #11 与 ADR（待补）。

静态页与最终形态共用 `library.json` 这一层数据，避免两套实现。
