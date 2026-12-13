# 作品模板

复制 `templates/work/` 到 `works/<slug>/`，替换 `{{...}}` 占位符即可开工。

## 占位符

| 占位符 | 含义 |
|---|---|
| `{{slug}}` | 作品目录名（小写、连字符） |
| `{{title}}` | 作品显示名 |
| `{{date}}` | 创建日期 YYYY-MM-DD |

## 配置解析顺序

`config/defaults.yml` → `config/platforms/<platform>.yml` → `works/<slug>/book.yml`

后面的覆盖前面的；`book.yml` 只需写“与默认不同”的项。角色开工前先读 `book.yml`，再按需回退。

## 不要做的事

- 不要在模板里写具体剧情——模板只描述结构。
- 不要把 `state.json` 当配置用；进度与规则分开（见 [docs/01](../docs/01-总体架构.md)）。
- 不要在 `works/` 里放密钥或个人隐私。
