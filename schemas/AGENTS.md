# schemas/ · 给 agent 的说明

- `review.schema.json` 与 `state.schema.json` 是**硬契约**：编排器、审核、validate 都按它判。
- 改字段必须同步四处：schema 本身、`.agent/tools/validate.mjs`、`docs/01` 的示例、`presets/` 审核人格里的输出要求。
- 兼容性：新增字段尽量可选；删除/改类型视为破坏性变更，要记 ADR 并在 PR 里说明迁移。
- 不要在这里放业务规则（阈值、权重）——规则在 `book.yml`。
