# presets/ · 给 agent 的说明

- 这里是四个 DSH agent preset 的**声明**：`cordis.patch.yml` 一个文件四条。
- 每个档案只写：人格、能力边界、工具面。通用规则在根 `AGENTS.md`，不要复制。
- **工具授权是能力级，不是目录级**：四个档案都开了写工具，目录约束靠规则与审核，不要以为选了「审核」就物理改不了正文。
- 改完 `cordis.patch.yml` 必须重载才生效：
  `plugin_manager remove_bundle → install_bundle`（见本目录 README）。
- 改 persona 后，同步本目录 README 的“能力边界”表。
- 不要在这里写死字数、阈值、闸门——那些在 `works/<book>/book.yml`。
