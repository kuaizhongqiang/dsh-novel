#!/usr/bin/env node
// embedding 客户端骨架：调 OpenAI 兼容接口（Infinity V3 / 任意 HTTP 服务）。
// 用法：
//   node .agent/tools/embed.mjs --check
//   node .agent/tools/embed.mjs --text "陈默听见了回声"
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
  if (i < 0 || !argv[i + 1]) {
    console.error('用法：node .agent/tools/embed.mjs --check | --text "..."');
    process.exit(1);
  }
  const vectors = await embed([argv[i + 1]], cfg);
  console.log(JSON.stringify({ dim: vectors[0].length, head: vectors[0].slice(0, 5) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
