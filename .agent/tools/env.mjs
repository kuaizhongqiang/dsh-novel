#!/usr/bin/env node
// 环境声明与体检：读 .env，检查依赖、works、embedding 服务是否可达。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

/** 解析 .env（KEY=VALUE，忽略注释与空行），不覆盖已存在的进程环境变量。 */
export function loadEnv(root = DEFAULT_ROOT) {
  const file = path.join(root, '.env');
  const env = { ...process.env };
  if (!existsSync(file)) return env;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) env[key] = value;
  }
  return env;
}

export function embedConfig(env) {
  return {
    provider: env.NOVEL_EMBED_PROVIDER || 'infinity',
    baseUrl: (env.NOVEL_EMBED_BASE_URL || '').replace(/\/$/, ''),
    model: env.NOVEL_EMBED_MODEL || 'Qwen/Qwen3-Embedding-0.6B',
    dim: Number(env.NOVEL_EMBED_DIM || 1024),
    apiKey: env.NOVEL_EMBED_API_KEY || '',
  };
}

export async function pingEmbedding(cfg, timeoutMs = 1500) {
  if (!cfg.baseUrl) return { ok: false, reason: '未配置 NOVEL_EMBED_BASE_URL' };
  const headers = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};
  for (const route of ['/health', '/models']) {
    try {
      const res = await fetch(cfg.baseUrl + route, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return { ok: true, route };
    } catch {
      /* try next */
    }
  }
  return { ok: false, reason: '连接失败（服务没起，或地址/端口不对）' };
}

export async function doctor(root = DEFAULT_ROOT) {
  const env = loadEnv(root);
  const cfg = embedConfig(env);
  const checks = [];

  const major = Number(process.versions.node.split('.')[0]);
  checks.push({ name: 'Node.js >= 20', ok: major >= 20, detail: process.version });

  const require = createRequire(import.meta.url);
  let hasYaml = false;
  try {
    require.resolve('yaml');
    hasYaml = true;
  } catch {
    /* noop */
  }
  checks.push({
    name: '依赖 yaml 已安装',
    ok: hasYaml,
    detail: hasYaml ? 'ok' : '运行 npm install',
  });

  checks.push({
    name: '.env 存在',
    ok: existsSync(path.join(root, '.env')),
    detail: existsSync(path.join(root, '.env')) ? '.env' : '复制 .env.example 为 .env',
  });

  checks.push({
    name: 'embedding 地址已配置',
    ok: Boolean(cfg.baseUrl),
    detail: `${cfg.provider} · ${cfg.model} · ${cfg.dim}d`,
  });

  const worksDir = path.join(root, 'works');
  const books = existsSync(worksDir)
    ? readdirSafe(worksDir).filter((n) => !n.startsWith('.') && !n.startsWith('_'))
    : [];
  checks.push({ name: '作品目录', ok: books.length > 0, detail: books.join(', ') || '还没有作品' });

  checks.push({
    name: '阅读器数据',
    ok: existsSync(path.join(root, 'reader', 'data.js')),
    detail: existsSync(path.join(root, 'reader', 'data.js')) ? 'reader/data.js' : '运行 npm run library',
  });

  const ping = await pingEmbedding(cfg);
  checks.push({ name: 'embedding 服务可达', ok: ping.ok, detail: ping.ok ? ping.route : ping.reason });

  return { checks, embed: cfg };
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function main() {
  doctor().then(({ checks }) => {
    let failed = 0;
    for (const c of checks) {
      if (!c.ok) failed++;
      console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
    }
    console.log(failed ? `\n${failed} 项需要处理` : '\n环境就绪');
    process.exit(failed ? 1 : 0);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
