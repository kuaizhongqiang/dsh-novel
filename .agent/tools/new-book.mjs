#!/usr/bin/env node
// 从 templates/work/ 建一部新作品。
// 用法：npm run new-book -- --slug lingqifusu --title 灵契复苏 [--platform qidian]
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = path.join(ROOT, 'templates', 'work');
const TEXT_EXT = /\.(md|markdown|yml|yaml|json|txt)$/i;

const args = process.argv.slice(2);
const get = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const slug = get('slug');
const title = get('title');
const platform = get('platform') ?? 'generic';

if (!slug || !title) {
  console.error('用法：npm run new-book -- --slug <目录名> --title <书名> [--platform generic|qidian|fanqie|qimao]');
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
  console.error(`slug 只能是小写字母、数字、连字符，2-41 位：${slug}`);
  process.exit(1);
}

const platformFile = path.join(ROOT, 'config', 'platforms', `${platform}.yml`);
if (!existsSync(platformFile)) {
  const available = readdirSync(path.join(ROOT, 'config', 'platforms'))
    .filter((f) => f.endsWith('.yml'))
    .map((f) => f.replace(/\.yml$/, ''))
    .join(' / ');
  console.error(`没有平台规则：${platform}。可选：${available}`);
  process.exit(1);
}

const dest = path.join(ROOT, 'works', slug);
if (existsSync(dest)) {
  console.error(`已存在：works/${slug}（不覆盖，先改名或删掉）`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
cpSync(TEMPLATE, dest, { recursive: true });

function fill(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      fill(p);
      continue;
    }
    if (!TEXT_EXT.test(name)) continue;
    const text = readFileSync(p, 'utf8')
      .replaceAll('{{slug}}', slug)
      .replaceAll('{{title}}', title)
      .replaceAll('{{date}}', today);
    writeFileSync(p, text, 'utf8');
  }
}
fill(dest);

// book.yml 里的 platform 换成实际值
const bookFile = path.join(dest, 'book.yml');
const book = readFileSync(bookFile, 'utf8').replace(/^(\s*platform:\s*)\S+/m, `$1${platform}`);
writeFileSync(bookFile, book, 'utf8');

console.log(`已创建 works/${slug}`);
console.log('下一步：');
console.log(`  1. 编辑 works/${slug}/book.yml（题材、读者、一句话卖点）`);
console.log('  2. 用「探讨」档案补 canon/ 骨架');
console.log('  3. npm run validate');
