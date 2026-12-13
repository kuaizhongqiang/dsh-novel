---
name: novel-workflow
description: 在 dsh-novel 仓库里推进一章：读状态、取章纲、写作、审核、按结果推进或升级
---

# 网文循环作业手册

## 什么时候用

在这个仓库里要**推进作品**（而不是改模式、改文档）时。

## 先读

1. `AGENTS.md`：文件契约与写作规范的唯一来源。
2. `works/<book>/book.yml`：这本书的生效规则（字数、阈值、闸门）。
3. `works/<book>/state.json`：现在写到哪、上一章什么状态。

## 一次循环

```
读 state.json
  → 读 outline/chapters/<NNNN>.md（没有就先让大纲角色补）
  → 写作：产出 chapters/<NNNN>-<标题>.md
  → 审核：产出 reviews/<NNNN>.json
      ├─ pass  → state.chapter++，chapterStatus=passed
      ├─ fail  → 带 mustFix 回写作，最多 review.maxRevise 轮
      └─ 超过轮数或 conflicts 严重 → state.chapterStatus=escalated，停下等人
```

## 硬规则

- 只有写作角色写 `chapters/`；只有审核角色写 `reviews/`；`canon/` 只有大纲角色与人能改。
- 改 `canon/` 必须写 `canon/CHANGELOG.md`。
- 不注水、不降标准、不跳过审核。
- 循环有预算：一次运行最多 `book.yml` 的章数上限（默认 100 章），或上下文达到上限即停（见 docs/08）。

## 交出去之前

- 跑 `npm run validate`（结构、JSON/YAML 解析）。
- 检查 `reviews/<NNNN>.json` 与 `chapters/<NNNN>-*.md` 章号一致。
- 一句话说明：当前章、结论（过/打回/升级）、下一步。
