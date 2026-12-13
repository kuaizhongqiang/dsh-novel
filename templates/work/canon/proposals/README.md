# 设定变更提案

任何角色发现「设定需要改」，都在这里**新建**提案，不直接改 `canon/`。人批准后，由大纲角色应用并归档。

## 流程

```
角色发现冲突 → 新建 P-*.md（status: proposed）
  → 人审批：改 status 为 approved / rejected，写一句理由
  → 大纲开工时扫描 approved：应用、记 CHANGELOG、移到 archive/
```

提案不阻塞写作：写作按**当前** canon 继续，等批准后补丁式应用，不回头重写已完成章节（除非冲突严重，按 D2 处理）。

## 状态

| status | 含义 |
|---|---|
| `proposed` | 待审批 |
| `approved` | 已批准，待应用 |
| `rejected` | 已拒绝，保留理由 |
| `applied` | 已应用并归档 |

## 命名

`P-YYYYMMDD-NN-短标题.md`，例如 `P-20261213-01-主角年龄改为二十四.md`。
