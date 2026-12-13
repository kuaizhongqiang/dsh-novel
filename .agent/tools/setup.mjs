#!/usr/bin/env node
// 一键把本地环境准备好：.env、依赖、校验、阅读器数据。
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const step = (n, msg) => console.log(`\n[${n}] ${msg}`);

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  console.error(`需要 Node.js >= 20，当前 ${process.version}`);
  process.exit(1);
}

step(1, '检查 .env');
const envFile = path.join(ROOT, '.env');
if (!existsSync(envFile)) {
  copyFileSync(path.join(ROOT, '.env.example'), envFile);
  console.log('  已从 .env.example 生成 .env（按需改 embedding 地址）');
} else {
  console.log('  .env 已存在，跳过');
}

step(2, '安装依赖');
if (!existsSync(path.join(ROOT, 'node_modules', 'yaml'))) {
  execSync('npm install --no-audit --no-fund', { cwd: ROOT, stdio: 'inherit', shell: true });
} else {
  console.log('  依赖已安装，跳过');
}

step(3, '校验仓库');
execSync('node .agent/tools/validate.mjs', { cwd: ROOT, stdio: 'inherit', shell: true });

step(4, '生成阅读器数据');
const worksDir = path.join(ROOT, 'works');
const books = existsSync(worksDir)
  ? readdirSync(worksDir).filter((n) => !n.startsWith('.') && !n.startsWith('_'))
  : [];
if (books.length) {
  execSync('node .agent/tools/library.mjs', { cwd: ROOT, stdio: 'inherit', shell: true });
} else {
  console.log('  还没有作品，跳过（npm run new-book 可建一本）');
}

step(5, '体检');
try {
  execSync('node .agent/tools/env.mjs', { cwd: ROOT, stdio: 'inherit', shell: true });
} catch {
  console.log('  体检没有全过（例如 embedding 服务没起），不影响本地读写。');
}

console.log(`
快速启动完成。下一步：
  - 双击 reader/index.html 阅读
  - npm run new-book -- --slug <slug> --title <书名>   建一本新书
  - 在 DSH 里安装 presets/（plugin_manager install_bundle）
`);
