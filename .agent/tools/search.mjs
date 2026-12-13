#!/usr/bin/env node
// 检索骨架 v0：关键词子串检索（不打分、不排序语义）。
// 后续替换为「向量定位 + SQL 精确查询」，接口保持不变。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');
const AREAS = ['chapters', 'canon', 'outline', 'style'];
const TEXT_EXT = /\.(md|yml|yaml|json|txt)$/i;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT_EXT.test(name)) out.push(p);
  }
  return out;
}

export function search(root, query, options = {}) {
  const limit = options.limit ?? 20;
  const booksDir = path.join(root, 'works');
  const hits = [];
  if (!existsSync(booksDir)) return hits;
  const q = query.toLowerCase();

  for (const slug of readdirSync(booksDir)) {
    if (slug.startsWith('.') || slug.startsWith('_')) continue;
    if (options.book && options.book !== slug) continue;
    const dir = path.join(booksDir, slug);
    if (!statSync(dir).isDirectory()) continue;
    for (const area of AREAS) {
      for (const file of walk(path.join(dir, area))) {
        const text = readFileSync(file, 'utf8');
        if (!text.toLowerCase().includes(q)) continue;
        const lines = text.split(/\r?\n/);
        lines.forEach((line, i) => {
          const at = line.toLowerCase().indexOf(q);
          if (at < 0) return;
          const start = Math.max(0, at - 30);
          const snippet = line.slice(start, Math.min(line.length, at + q.length + 40)).trim();
          hits.push({
            book: slug,
            file: path.relative(root, file).split(path.sep).join('/'),
            line: i + 1,
            snippet,
          });
        });
      }
    }
  }
  return hits.slice(0, limit);
}

function main() {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else args[key] = true;
  }
  if (!args.q) {
    console.error('用法：node .agent/tools/search.mjs --q "关键词" [--book slug] [--limit 20] [--json]');
    process.exit(1);
  }
  const hits = search(DEFAULT_ROOT, args.q, {
    book: typeof args.book === 'string' ? args.book : undefined,
    limit: args.limit ? Number(args.limit) : 20,
  });
  if (args.json) {
    console.log(JSON.stringify(hits, null, 2));
    return;
  }
  if (!hits.length) {
    console.log('没有命中。');
    return;
  }
  for (const h of hits) console.log(`${h.file}:${h.line}  ${h.snippet}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
