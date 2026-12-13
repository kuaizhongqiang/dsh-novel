# works/ · 给 agent 的说明

- **作品数据不入 public 仓库**（`.gitignore` 忽略 `works/*/`）；不要 `git add -f` 正文。
- 目录契约见根 `AGENTS.md` §2 与 `docs/01`：`canon/`（agent+human 双份）、`outline/`、`chapters/`、`reviews/`、`style/`、`index/`（生成物）。
- 正文只由「写作」角色写；审核只写 `reviews/`；`canon/` 只由大纲角色与人改。
- 设定变更走 `canon/proposals/`，不直接改 canon。
- `works/_lab/` 或 `lab-demo` 这类实验书可以随便跑；正式作品先定 `book.yml`。
- 新建作品：`npm run new-book -- --slug <slug> --title <书名> --platform generic`。
