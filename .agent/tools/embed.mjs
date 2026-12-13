#!/usr/bin/env node
// embedding 客户端骨架：调 OpenAI 兼容接口（Infinity V3 / 任意 HTTP 服务）。
// 用法：
//   node .agent/tools/embed.mjs --check
//   node .agent/tools/embed.mjs --text "陈默听见了回声"
//   node .agent/tools/embed.mjs --in texts.txt --out vectors.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnv, embedConfig } from './env.mjs';
import { pathToFileURL } from 'node:url';

export async function embed(texts, cfg) {
  if (!cfg.baseUrl) throw new Error('未配置 NOVEL_EMBED_BASE_URL（见 .env.example）');
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const res = await fetch(`${cfg.baseUrl}/embeddings`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: cfg.model, input: texts, encoding_format: 'float' }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`embedding 失败 ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.data.map((d) => d.embedding);
}

/** 批量 embed：按 batchSize 分批，避免一次把整个索引塞进一个请求。 */
export async function embedMany(texts, cfg, options = {}) {
  const batchSize = options.batchSize ?? 16;
  const out = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await embed(batch, cfg);
    if (vectors.length !== batch.length) {
      throw new Error(`embedding 返回 ${vectors.length} 条，期望 ${batch.length} 条`);
    }
    out.push(...vectors);
    options.onProgress?.(Math.min(i + batchSize, texts.length), texts.length);
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const cfg = embedConfig(loadEnv());

  if (argv.includes('--check')) {
    const res = await fetch(`${cfg.baseUrl}/models`, {
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
      signal: AbortSignal.timeout(3000),
    }).catch((e) => ({ ok: false, status: e.message }));
    console.log(`${res.ok ? '✓' : '✗'} ${cfg.baseUrl}/models ${res.status}`);
    console.log(`  model=${cfg.model} dim=${cfg.dim}`);
    process.exit(res.ok ? 0 : 1);
  }

  const i = argv.indexOf('--text');
  if (i >= 0 && argv[i + 1]) {
    const vectors = await embed([argv[i + 1]], cfg);
    console.log(JSON.stringify({ dim: vectors[0].length, head: vectors[0].slice(0, 5) }));
    return;
  }

  // 批量：一行一段文本，输出 [[...], ...]（配合 .agent/tools/index.mjs 排查问题用）
  const inFile = argv[argv.indexOf('--in') + 1];
  if (argv.includes('--in') && inFile && existsSync(inFile)) {
    const texts = readFileSync(inFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const started = Date.now();
    const vectors = await embedMany(texts, cfg, {
      onProgress: (done, total) => process.stderr.write(`\r  ${done}/${total}`),
    });
    process.stderr.write('\n');
    const outIdx = argv.indexOf('--out');
    const outFile = outIdx >= 0 ? argv[outIdx + 1] : null;
    const payload = JSON.stringify(vectors);
    if (outFile) writeFileSync(outFile, payload, 'utf8');
    console.log(
      `${vectors.length} 条 · ${vectors[0]?.length ?? 0} 维 · ${((Date.now() - started) / 1000).toFixed(1)}s` +
        (outFile ? ` → ${outFile}` : ''),
    );
    return;
  }

  console.error(
    '用法：node .agent/tools/embed.mjs --check | --text "…" | --in texts.txt [--out vectors.json]',
  );
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
