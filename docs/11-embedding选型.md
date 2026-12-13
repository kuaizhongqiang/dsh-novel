# 11 · embedding 选型（百万字 / 8G 显存 / 开源）

> 需求：百万字语义检索、显存 ≤ 8GB、开源免费可商用、中文优先、可离线。
> 结论：**Qwen3-Embedding-0.6B + Infinity V3**；低配或纯 CPU 时降级 bge-small-zh-v1.5。

## 一、模型

| 模型 | 参数 | 维度 | 显存（FP16） | 许可 | 说明 |
|---|---|---|---|---|---|
| **Qwen3-Embedding-0.6B** | 0.6B | 1024（MRL 可截断） | 权重约 1.2GB | Apache-2.0 | 默认：MTEB 多语言 64.33，中英都强，支持指令式检索 |
| BAAI/bge-m3 | 567M | 1024 | 权重约 1.18GB | MIT | 备选：长文、多粒度，中文稳 |
| BAAI/bge-small-zh-v1.5 | 24M | 512 | 约 95MB | MIT | 兜底：CPU / 显存紧张 |
| BAAI/bge-large-zh-v1.5 | 326M | 1024 | ~0.7GB | MIT | 纯中文备选 |

**显存账**：100 万字 ÷ 400 字/块 ≈ 2500 块；0.6B 权重 1.2GB + batch 16 / seq 512 的激活，大约 3–5GB，8G 够用。注意别开 32k 长上下文——Qwen3 支持长序列，但激活会吃满；我们按块检索，不需要。

### 指令式检索

Qwen3-Embedding 支持 query instruction（只对查询加，文档不加），可以显著提升“找设定/找伏笔”这类意图检索。落库时文档侧不加指令，查询侧按场景加一句，例如：
`Given a web novel, retrieve the canon passage that answers the query.`

## 二、驱动

| 方案 | 形态 | 许可 | 优点 | 代价 |
|---|---|---|---|---|
| **Infinity V3** | REST 服务（单模型） | MIT | 官方支持 Qwen3-Embedding；动态批处理；OpenAI 兼容；显存参数可控；专注 embedding/rerank，不是全能服务 | 多一个常驻进程 |
| sentence-transformers | 进程内库 | Apache-2.0 | 官方示例就是它；最简单 | 依赖 torch，重 |
| qwen3-embed（PyPI） | ONNX / GGUF 轻封装 | 见包 | 极小、CPU 可跑 | 第三方，成熟度待验证 |
| llama.cpp + GGUF | 单二进制 | MIT | 零 Python；0.6B 的 Q4 GGUF 约 378MB | 量化有损，需转格式 |

**选 Infinity V3**：它是 MIT 的单一用途服务，`--model-id Qwen/Qwen3-Embedding-0.6B` 一条命令起，OpenAI 兼容接口，后续插件/MCP 直接吃 HTTP，不用把 torch 塞进 DSH 进程。

部署约束：

- 单卡 8G，`batch_size 16–32`、`dtype float16`、`memory_gb 4` 起步。
- 端口只开本地，不对外。
- 模型目录可指向本地缓存，离线可用。

## 三、接入方式

```
.agent/tools/embed/
  server.md            # 起服务的命令与参数（Infinity）
  embed.mjs            # 调 HTTP，CLI: embed --in chunks.jsonl --out vectors.npy
  index.py             # 切块 + 建索引 + 查询（后续）
```

约定：

- 接口固定为 `embed(texts) -> float32[n, dim]`；上层（检索/阅读器/插件）不关心底层。
- 服务不可用时**降级**：先走词法 `search.mjs`，不阻塞写作。
- 索引落 `works/<book>/index/`，可重建，不入库。
- 切块 400 字、重叠 80，块内记 `chapter/paragraph`。

## 四、决策

- **ADR-0021**：模型 Qwen3-Embedding-0.6B；驱动 Infinity V3；兜底 bge-small-zh + 词法检索。
- 推理不进 DSH 进程：先 CLI + 本地 HTTP，M4 之后再包 MCP/插件。
- 百万字压测目标 2 秒内返回。

## 参考

- Qwen3-Embedding-0.6B：<https://huggingface.co/Qwen/Qwen3-Embedding-0.6B>
- Qwen3-Embedding 论文：<https://arxiv.org/abs/2506.05176>
- Infinity（MIT，Qwen3 支持）：<https://github.com/michaelfeil/infinity>
- bge-m3：<https://huggingface.co/BAAI/bge-m3>
- 本地 RAG 显存实测：<https://zenodo.org/records/23642921>
