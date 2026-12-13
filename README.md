# dsh-novel

**用 DeepSeek Harness 写网络小说的模式。**

这个仓库要解决的不是“写一部小说”，也不是“做一个写作平台”，而是：

> 把长篇网文的创作过程，整理成一套能在 DSH 里自动循环运转的智能体工作流。

核心是一条四段闭环：

```mermaid
flowchart LR
  A[探讨<br/>题材·设定·卖点] --> B[大纲<br/>卷纲·章纲·伏笔]
  B --> C[写作<br/>章节初稿]
  C --> D[审核<br/>连贯·人物·节奏·爽点]
  D -- 通过 --> E[推进下一章]
  D -- 打回 --> C
  E --> B
```

四段各由一个独立的智能体档案（agent preset）承担。它们之间的“记忆”不留在某次对话的上下文里，而是落到磁盘上的作品目录：设定、大纲、正文、审校单、进度状态。因此循环可以断点续跑、换模型、换文风，甚至半年后接着写。

## 不是什么

- **不是写作平台**：不做账号、编辑器、发布、付费体系。
- **不是一部作品**：正文只是模式的验证样本，不是目标本身。
- **不是一键生成器**：追求的是可控、可审、可回滚的长篇生产，而不是一次吐十万字。

## 目录

```
AGENTS.md      智能体规则（先读这个）
docs/          策划与设计：愿景、架构、档案、阅读器、路线图、决策记录
config/        全局默认与各平台规则（defaults.yml + platforms/）
templates/     作品模板：book.yml / state.json / canon / outline 骨架
presets/       四档案的 DSH preset 声明（bundle，可安装）
plugin/        DSH bundle：Host 工具 novel_next / novel_read / novel_search / novel_apply + 书架面板
.agent/        仓库内工具（校验、编排、阅读器数据层、检索、索引）与测试
reader/        阅读器（M3 落地）
works/         作品实例，一部作品一个目录
```

## 现在到哪一步

策划阶段。文档先于代码：先把“模式”定义清楚，再写预设和阅读器。

- [x] 仓库与规则脚手架
- [x] 四档案声明（探讨 / 大纲 / 写作 / 审核）与作品模板
- [ ] 四档案安装验证
- [ ] 单章闭环跑通（短篇实验）
- [ ] 阅读器 MVP
- [ ] 长篇连续性与质量曲线

详见 [docs/04-路线图.md](docs/04-路线图.md)。

## 快速开始

1. 读 [AGENTS.md](AGENTS.md)，了解文件契约与写作规范。
2. 读 [docs/00-愿景与边界.md](docs/00-愿景与边界.md)，确认模式边界。
3. 在 [docs/06-待定问题.md](docs/06-待定问题.md) 里认领/回答待定项——策划靠这张表推进。

## 许可

代码与文档以 [MIT](LICENSE) 授权。作品正文的版权与发布方式另议（见 [Q6](docs/06-待定问题.md)）。

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
