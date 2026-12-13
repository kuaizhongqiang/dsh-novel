# .github/ · 给 agent 的说明

- `main` 受保护：必须走 PR、禁 force push、必须解决会话、`validate` 是必需检查。
- 审批：外部贡献者必须由 `@kuaizhongqiang` 批准；所有者可用 admin 旁路合并自己的 PR（ADR-0010）。
- PR 模板与 issue 模板是流程的一部分，不要绕过：任务用 `[task]`，取舍用 `[decision]`，未决用 `[q]`。
- 改了门禁（分支保护、必需检查、CODEOWNERS）要记 ADR；CI 步骤在 `workflows/validate.yml`。
- 不要在这里放密钥；不要提交 `works/` 数据。
