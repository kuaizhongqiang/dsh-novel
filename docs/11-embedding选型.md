# 11 · embedding 选型（百万字 / 8G 显存 / 开源）

> 需求：百万字语义检索、显存 ≤ 8GB、开源免费可商用、中文优先、可离线。
> 结论先行：**bge-m3 + fastembed（进程内）**；低配用 bge-small-zh-v1.5，想要更强再换 Qwen3-Embedding-0.6B。

## 一、模型候选

| 模型 | 参数 | 维度 | 显存（FP16） | 许可 | 适合 |
|---|---|---|---|---|---|
| [BAAI/bge-m3](https://huggingface.co/BAAI/bge-m3) | 567M | 1024 | 权重约 1.18GB；长序列激活大 | MIT | 默认：中文稳、支持长文/多粒度 |
| [BAAI/bge-large-zh-v1.5](https://huggingface.co/BAAI/bge-large-zh-v1.5) | 326M | 1024 | ~0.7GB | MIT | 纯中文、效果接近 large 级 |
| BAAI/bge-base-zh-v1.5 | 102M | 768 | ~0.3GB | MIT | 轻量折中 |
| BAAI/bge-small-zh-v1.5 | 24M | 512 | 约 95MB | MIT | CPU / 显存紧张时的兜底 |
| [Qwen3-Embedding-0.6B](https://arxiv.org/abs/2506.05176) | 0.6B | 1024 | ~1.2GB | Apache-2.0 | 质量升级项，MTEB 多语言 64.33 |

**显存的关键不是权重大小，而是长序列的激活**。bge-m3 在 `max_length=5000, batch=1` 的 FP16 峰值可到 ~10.5GB，超过 8G；但我们的切块是 400–512 字，序列长度控制在 512 以内，8G 绰绰有余。

### 百万字的量级

100 万字 ÷ 400 字/块 ≈ 2500 块；batch=8、seq=512，权重 1.2GB + 激活 1–2GB，**4–5GB 足够**。索引本身 2500×1024×4B ≈ 10MB，可忽略。

## 二、驱动候选

| 方案 | 形态 | 许可 | 优点 | 代价 |
|---|---|---|---|---|
| [fastembed](https://github.com/qdrant/fastembed)（Python 绑定 / Rust 核心） | 进程内库，ONNX | Apache-2.0 | 轻、无服务、bge-small/base/m3 都支持、Python 直接调 | 需要 Python 环境 |
| [infinity](https://github.com/michaelfeil/infinity) | REST 服务 | MIT | 动态批处理、模型覆盖广、OpenAI 风格接口 | 多一个常驻进程与依赖 |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | 单二进制 + GGUF | MIT | 零 Python、`llama serve --embeddings` 即可 | 要转 GGUF，量化有损失 |
| sentence-transformers | 库 | Apache-2.0 | 最通用、模型最全 | 依赖 torch，重 |

**选 fastembed**：它把 bge 系列（含 `BAAI/bge-m3`、`BAAI/bge-small-zh-v1.5`）做成 ONNX 推理，`pip install fastembed` 就能用，不需要常驻服务，也不需要自己写 batching。后面要 HTTP 或零 Python，再换 infinity / llama.cpp，接口不变。

## 三、接入方式

```
.agent/tools/embed/
  embed.py            # 封装 fastembed，CLI: embed --in chunks.jsonl --out vectors.npy
  index.py            # 切块 + 建索引 + 查询（后续）
```

约定：

- 接口固定为 `embed(texts) -> float32[n, dim]` 与 `dim`，上层（检索/阅读器/插件）不关心底层是谁。
- 索引落 `works/<book>/index/`，可重建，不入库。
- 切块 400 字、重叠 80，块内记 `chapter/paragraph` 定位。
- 检索两路：词法（现有 `search.mjs`）+ 向量，合并去重后再精确取原文。

## 四、决策

- **ADR-0021**：模型用 bge-m3，驱动用 fastembed；显存/CPU 受限时降级到 bge-small-zh-v1.5。
- 不在 DSH 进程里跑推理：先做 CLI，M4 之后再包成 MCP/插件。
- 百万字压测目标仍是 2 秒内返回。

## 参考

- bge-m3 权重与说明：<https://huggingface.co/BAAI/bge-m3>
- Qwen3-Embedding 论文：<https://arxiv.org/abs/2506.05176>
- 本地 RAG 显存实测（bge-m3 约 1.18GB FP16，长序列峰值另计）：<https://zenodo.org/records/23642921>
- 中文小说 RAG 实践（bge-small-zh 约 95MB）：<https://github.com/ningkaikok/novel-rag>
- fastembed 支持模型（含 bge-m3 / bge-small-zh）：<https://crates.io/crates/fastembed>
- infinity：<https://github.com/michaelfeil/infinity>
- llama.cpp embeddings：<https://github.com/ggml-org/llama.cpp>
