# .agent · 这个仓库自己的工具与技能

给“在这个仓库里干活的 agent”用的东西，不是给 DSH 本身的插件。

```
.agent/
  README.md
  skills/
    novel-workflow/SKILL.md     # 怎么跑四段循环
  tools/
    validate.mjs                # 门禁：结构 + JSON/YAML 解析
    new-book.mjs                # 从模板建一本书
```

## 怎么用

```powershell
npm install          # 只需一次，装 yaml 依赖
npm run validate     # 等价于 node .agent/tools/validate.mjs
npm run new-book -- --slug lingqifusu --title 灵契复苏 --platform generic
```

## 边界

- 这里是**仓库内工具**：改的是 `works/`、`config/`、`docs/`，不碰 DSH profile。
- `.agent/skills/` 是给人和 agent 读的说明文档，不会自动出现在 DSH 技能列表里。要让 DSH 识别，需在 profile 里把该目录加进 skill 的 `customSkillDirs`（另开 issue 再议）。
- 工具脚本要能在 Windows 与 Linux 上跑：只用 Node 内置模块 + `yaml`，不调 shell。
