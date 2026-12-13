# works · 作品目录

每部作品一个目录，互不共享 canon。目录名用作品 slug（小写、连字符），显示名写在 `state.json` 的 `title`。

## 目录结构

```
works/<book>/
  state.json
  canon/         world.md characters.md names.md timeline.md CHANGELOG.md
  outline/       book.md volume-NN.md chapters/NNNN.md threads.md
  chapters/      NNNN-标题.md
  reviews/       NNNN.json
```

`works/_lab/` 用于实验稿与流程验证，不进入正式作品序列。

## 命名规则

- 章号四位补零：`0001`、`0002`……跨卷不重置。
- 正文文件名：`NNNN-标题.md`，标题不含 `/ \ : * ? " < > |`。
- 章纲：`outline/chapters/NNNN.md`，与正文章号一一对应。
- 审校单：`reviews/NNNN.json`。

## 新增一部作品

1. 建目录与 `state.json`（`phase: ideation`）。
2. 探讨角色产出提案，人确认。
3. 大纲角色写 `book.md` 与第一卷卷纲。
4. 进入 drafting。

## 注意

- 正文是否入库取决于 [Q6](../docs/06-待定问题.md)。**Q6 未定前，public 仓库不提交正文。**
- 不要手工改 `state.json` 的 `chapter` 来“跳过”某章；状态与文件必须一致。
