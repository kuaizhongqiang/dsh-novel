# templates/ · 给 agent 的说明

- `work/` 是**作品骨架**，被 `npm run new-book` 复制成 `works/<slug>/`。
- 模板里只放结构、占位符（`{{slug}}` `{{title}}` `{{date}}`），**不放具体作品内容**。
- 改模板结构必须同步：`docs/01`（目录）、`docs/02`（交接契约）、`.agent/tools/validate.mjs`（校验）、`.agent/tools/new-book.mjs`（占位符）。
- `canon/agent/*.yml` 是权威结构；`canon/human/*.md` 是人读镜像；不要破坏这个双份约定。
- `outline/` 是单份 Markdown（ADR-0020），章纲保持固定小节：事件 / 信息增量 / 出场人物 / 场景 / 钩子。
