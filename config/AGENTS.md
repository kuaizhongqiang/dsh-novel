# config/ · 给 agent 的说明

- 规则解析顺序：`defaults.yml` → `platforms/<platform>.yml` → `works/<book>/book.yml`，后者覆盖前者。
- 这里只放**默认值**；按书调整写进作品的 `book.yml`，不要改这里来适配单本书。
- 平台文件（generic / qidian / fanqie / qimao）只写与默认不同且与平台强相关的项。
- 改默认值（阈值、字数、闸门、预算）必须记 ADR，并同步 `AGENTS.md` §4 与 `docs/08`。
- 新增字段要同时更新 `schemas/`（如适用）与 `.agent/tools/orchestrate.mjs` 的读取逻辑。
