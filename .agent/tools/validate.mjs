#!/usr/bin/env node
// 门禁：检查仓库结构与 JSON / YAML 可解析。
// 不检查文风、不检查剧情——那是审核角色的事。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.cache']);
const errors = [];

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(ROOT);

// 1. 必需文件
for (const f of [
  'AGENTS.md',
  'README.md',
  'docs/README.md',
  'docs/07-答疑.md',
  'config/defaults.yml',
  'templates/work/book.yml',
  'templates/work/state.json',
]) {
  if (!existsSync(path.join(ROOT, f))) errors.push(`缺少必需文件：${f}`);
}

// 2. JSON / YAML 全部可解析
let jsonCount = 0;
let yamlCount = 0;
for (const f of files) {
  const r = rel(f);
  try {
    if (f.endsWith('.json')) {
      JSON.parse(readFileSync(f, 'utf8'));
      jsonCount++;
    } else if (f.endsWith('.yml') || f.endsWith('.yaml')) {
      YAML.parse(readFileSync(f, 'utf8'));
      yamlCount++;
    }
  } catch (e) {
    errors.push(`${r}: ${String(e.message).split('\n')[0]}`);
  }
}

// 3. 四档案声明完整
const patchPath = path.join(ROOT, 'presets', 'cordis.patch.yml');
if (existsSync(patchPath)) {
  try {
    const doc = YAML.parse(readFileSync(patchPath, 'utf8'));
    const ids = (doc?.[0]?.insert ?? []).map((r) => r?.config?.id);
    for (const want of ['novel-ideation', 'novel-outline', 'novel-drafting', 'novel-review']) {
      if (!ids.includes(want)) errors.push(`presets/cordis.patch.yml 缺少档案：${want}`);
    }
  } catch (e) {
    errors.push(`presets/cordis.patch.yml: ${String(e.message).split('\n')[0]}`);
  }
}

// 4. works/ 下的作品结构
const worksDir = path.join(ROOT, 'works');
if (existsSync(worksDir)) {
  for (const name of readdirSync(worksDir)) {
    if (name === 'README.md' || name.startsWith('_') || name.startsWith('.')) continue;
    const dir = path.join(worksDir, name);
    if (!statSync(dir).isDirectory()) continue;

    for (const f of ['book.yml', 'state.json']) {
      if (!existsSync(path.join(dir, f))) errors.push(`works/${name}: 缺少 ${f}`);
    }
    if (!existsSync(path.join(dir, 'style', 'profile.yml'))) {
      errors.push(`works/${name}: 缺少 style/profile.yml（文风档案）`);
    }

    const stateFile = path.join(dir, 'state.json');
    if (existsSync(stateFile)) {
      try {
        const st = JSON.parse(readFileSync(stateFile, 'utf8'));
        if (st.book !== name) errors.push(`works/${name}/state.json: book 字段应为 "${name}"`);
        const phases = ['ideation', 'outlining', 'drafting', 'paused', 'done'];
        const statuses = ['outlined', 'writing', 'reviewing', 'passed', 'escalated'];
        if (!phases.includes(st.phase)) errors.push(`works/${name}/state.json: phase 非法：${st.phase}`);
        if (!statuses.includes(st.chapterStatus)) {
          errors.push(`works/${name}/state.json: chapterStatus 非法：${st.chapterStatus}`);
        }
        if (!Number.isInteger(st.reviseRounds) || st.reviseRounds < 0) {
          errors.push(`works/${name}/state.json: reviseRounds 应为非负整数`);
        }
      } catch {
        /* 上面的通用解析已报错 */
      }
    }

    const chaptersDir = path.join(dir, 'chapters');
    if (existsSync(chaptersDir)) {
      for (const f of readdirSync(chaptersDir)) {
        if (f === 'README.md' || f.startsWith('.')) continue;
        if (!/^\d{4}-.+\.md$/.test(f)) {
          errors.push(`works/${name}/chapters/${f}: 命名应为 NNNN-标题.md`);
        }
      }
    }

    const canonDir = path.join(dir, 'canon');
    if (existsSync(canonDir)) {
      for (const sub of ['agent', 'human']) {
        if (!existsSync(path.join(canonDir, sub))) {
          errors.push(`works/${name}/canon: 缺少 ${sub}/（双份 canon，见 ADR-0016）`);
        }
      }

      const proposalsDir = path.join(canonDir, 'proposals');
      if (existsSync(proposalsDir)) {
        for (const f of readdirSync(proposalsDir)) {
          if (!f.endsWith('.md') || f === 'README.md' || f.startsWith('_')) continue;
          const text = readFileSync(path.join(proposalsDir, f), 'utf8');
          if (!/^status:\s*(proposed|approved|rejected|applied)\s*$/m.test(text)) {
            errors.push(`works/${name}/canon/proposals/${f}: 缺少合法 status（proposed/approved/rejected/applied）`);
          }
        }
      }
    }

    const reviewsDir = path.join(dir, 'reviews');
    if (existsSync(reviewsDir)) {
      for (const f of readdirSync(reviewsDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const rv = JSON.parse(readFileSync(path.join(reviewsDir, f), 'utf8'));
          for (const key of ['chapter', 'scores', 'total', 'pass', 'conflicts', 'mustFix', 'escalate', 'reviewedAt']) {
            if (!(key in rv)) errors.push(`works/${name}/reviews/${f}: 缺少字段 ${key}`);
          }
          for (const dim of ['continuity', 'character', 'pacing', 'payoff', 'prose']) {
            const v = rv?.scores?.[dim];
            if (typeof v !== 'number' || v < 0 || v > 10) {
              errors.push(`works/${name}/reviews/${f}: scores.${dim} 应为 0-10 数字`);
            }
          }
          if (typeof rv.total !== 'number' || rv.total < 0 || rv.total > 10) {
            errors.push(`works/${name}/reviews/${f}: total 应为 0-10 数字`);
          }
          if (Array.isArray(rv.conflicts) && rv.conflicts.length > 0 && rv.pass === true) {
            errors.push(`works/${name}/reviews/${f}: conflicts 非空却 pass=true（契约冲突）`);
          }
          if (rv.escalate === true && !rv.escalateReason) {
            errors.push(`works/${name}/reviews/${f}: escalate=true 但没有 escalateReason`);
          }
        } catch {
          /* 通用解析已报错 */
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`validate: ${errors.length} 个问题`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`validate: ok（${files.length} 个文件，${jsonCount} 个 JSON，${yamlCount} 个 YAML）`);
