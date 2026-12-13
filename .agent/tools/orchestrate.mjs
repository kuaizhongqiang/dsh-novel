#!/usr/bin/env node
// 编排器 v0：只做状态机与落盘，不调模型。
// 角色（探讨/大纲/写作/审核）由人和 agent 按 next action 去执行，执行完再由本脚本推进状态。
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

const pad = (n) => String(n).padStart(4, '0');

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function deepMerge(...objects) {
  const out = {};
  for (const obj of objects) {
    if (!obj || typeof obj !== 'object') continue;
    for (const [k, v] of Object.entries(obj)) {
      out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(out[k] ?? {}, v) : v;
    }
  }
  return out;
}

export function bookDir(root, slug) {
  return path.join(root, 'works', slug);
}

export function loadConfig(root, slug) {
  const defaultsFile = path.join(root, 'config', 'defaults.yml');
  const defaults = existsSync(defaultsFile) ? YAML.parse(readFileSync(defaultsFile, 'utf8')) : {};
  const bookFile = path.join(bookDir(root, slug), 'book.yml');
  const book = existsSync(bookFile) ? YAML.parse(readFileSync(bookFile, 'utf8')) : {};
  const platformName = book?.book?.platform ?? 'generic';
  const platformFile = path.join(root, 'config', 'platforms', `${platformName}.yml`);
  const platform = existsSync(platformFile) ? YAML.parse(readFileSync(platformFile, 'utf8')) : {};
  return deepMerge(defaults, platform, book);
}

export function readState(root, slug) {
  const file = path.join(bookDir(root, slug), 'state.json');
  if (!existsSync(file)) throw new Error(`找不到 state.json：works/${slug}/state.json`);
  return readJson(file);
}

export function writeState(root, slug, state) {
  const file = path.join(bookDir(root, slug), 'state.json');
  state.updatedAt = new Date().toISOString();
  writeJson(file, state);
  return state;
}

export function chapterFile(root, slug, chapter) {
  const dir = path.join(bookDir(root, slug), 'chapters');
  if (!existsSync(dir)) return null;
  const prefix = pad(chapter) + '-';
  const hit = readdirSync(dir).find((f) => f.startsWith(prefix) && f.endsWith('.md'));
  return hit ? path.join(dir, hit) : null;
}

export function outlineFile(root, slug, chapter) {
  const dir = path.join(bookDir(root, slug), 'outline', 'chapters');
  const file = path.join(dir, `${pad(chapter)}.md`);
  return existsSync(file) ? file : null;
}

export function reviewFile(root, slug, chapter) {
  const file = path.join(bookDir(root, slug), 'reviews', `${pad(chapter)}.json`);
  return existsSync(file) ? file : null;
}

export function archiveReview(root, slug, chapter, tag) {
  const file = reviewFile(root, slug, chapter);
  if (!file) return null;
  const dir = path.join(bookDir(root, slug), 'reviews', 'archive');
  mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `${pad(chapter)}-${tag}.json`);
  renameSync(file, dest);
  return dest;
}

function wordCount(file) {
  // 字数按汉字计（与 book.yml / 审核口径一致），标点与空白不计
  const text = readFileSync(file, 'utf8');
  const han = text.match(/[\u4e00-\u9fff]/g);
  return han ? han.length : 0;
}

/** 只读计算：下一步该谁做什么。 */
export function computeNext(root, slug, options = {}) {
  const state = readState(root, slug);
  const cfg = loadConfig(root, slug);
  const chapter = state.chapter;
  const detail = { book: slug, chapter, status: state.chapterStatus, phase: state.phase };

  if (state.chapterStatus === 'escalated') {
    return { ...detail, action: 'stop', reason: '本作品已 escalated，等人处理', code: 2 };
  }

  if (options.contextPercent != null) {
    const limit = cfg.run?.maxContextPercent ?? 50;
    if (options.contextPercent >= limit) {
      return {
        ...detail,
        action: 'pause',
        reason: `上下文占用 ${options.contextPercent}% 已达上限 ${limit}%`,
      };
    }
  }

  const chapters = cfg.run?.maxChapters ?? 100;
  if (chapter > chapters) {
    return { ...detail, action: 'pause', reason: `已到本次运行章数上限 ${chapters}` };
  }

  const outline = outlineFile(root, slug, chapter);
  const draft = chapterFile(root, slug, chapter);
  const review = reviewFile(root, slug, chapter);

  // 以文件为准，状态只作展示：章纲 → 正文 → 审校单 → 应用。
  if (!outline) {
    return { ...detail, action: 'outline', actor: '大纲', reason: `缺 outline/chapters/${pad(chapter)}.md` };
  }
  // 写作改稿中：稿子已存在也不催审核，等写作显式交付
  if (state.chapterStatus === 'writing') {
    return { ...detail, action: 'write', actor: '写作', outline: path.relative(root, outline) };
  }
  if (!draft) {
    return { ...detail, action: 'write', actor: '写作', outline: path.relative(root, outline) };
  }
  if (!review) {
    return { ...detail, action: 'review', actor: '审核', file: path.relative(root, draft) };
  }
  return { ...detail, action: 'apply', actor: '编排器', review: path.relative(root, review) };
}

/** 读审校单，推进状态。返回 {state, result}。 */
export function applyReview(root, slug, options = {}) {
  const state = readState(root, slug);
  const cfg = loadConfig(root, slug);
  const n = state.chapter;
  const file = reviewFile(root, slug, n);
  if (!file) throw new Error(`缺审校单：reviews/${pad(n)}.json`);

  const rv = readJson(file);
  if (rv.chapter !== n) throw new Error(`审校单章号不一致：${rv.chapter} != ${n}`);
  if (!Array.isArray(rv.conflicts) || !Array.isArray(rv.mustFix)) {
    throw new Error('审校单缺 conflicts / mustFix 数组');
  }

  const maxRevise = cfg.review?.maxRevise ?? 2;
  const threshold = cfg.review?.threshold ?? 7.5;
  const hardConflict = cfg.review?.hardConflict ?? true;
  const draft = chapterFile(root, slug, n);
  const words = draft ? wordCount(draft) : 0;
  const min = Math.round((cfg.chapter?.minWords ?? 2200) * 0.8);
  const max = Math.round((cfg.chapter?.maxWords ?? 3200) * 1.2);
  const wordIssue = draft ? words < min || words > max : false;

  const conflictFail = hardConflict && rv.conflicts.length > 0;
  const pass = rv.pass === true && !conflictFail && rv.total >= threshold && !wordIssue;

  let escalate = rv.escalate === true;
  let escalateReason = rv.escalateReason ?? null;

  if (!pass && !escalate) {
    state.reviseRounds += 1;
    if (state.reviseRounds > maxRevise) {
      escalate = true;
      escalateReason = 'maxRevise';
    }
  }

  if (escalate) {
    state.chapterStatus = 'escalated';
  } else if (pass) {
    state.chapter += 1;
    state.chapterStatus = 'outlined';
    state.reviseRounds = 0;
    state.quality.last = rv.total;
    state.quality.avg10 = averageRecent(root, slug);
    state.quality.trend = trend(root, slug);
    if (state.chapter > (cfg.run?.maxChapters ?? 100)) state.phase = 'paused';
  } else {
    state.chapterStatus = 'writing';
  }

  if (options.dryRun) return { state, result: { pass, escalate, escalateReason, words, wordIssue } };

  // 打回的审校单归档，避免下一轮被重复 apply
  if (!pass && !escalate) archiveReview(root, slug, n, `r${state.reviseRounds}`);
  writeState(root, slug, state);
  return { state, result: { pass, escalate, escalateReason, words, wordIssue } };
}

function recentTotals(root, slug, limit = 10) {
  const dir = path.join(bookDir(root, slug), 'reviews');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .sort()
    .slice(-limit)
    .map((f) => readJson(path.join(dir, f)))
    .filter((r) => typeof r.total === 'number')
    .map((r) => r.total);
}

function averageRecent(root, slug) {
  const totals = recentTotals(root, slug);
  if (totals.length === 0) return null;
  return Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10;
}

function trend(root, slug) {
  const totals = recentTotals(root, slug);
  if (totals.length < 3) return 'flat';
  const last3 = totals.slice(-3);
  if (last3[2] > last3[0]) return 'up';
  if (last3[2] < last3[0]) return 'down';
  return 'flat';
}

export function describe(next) {
  const head = `[${next.book}] 第 ${next.chapter} 章 · ${next.status}`;
  switch (next.action) {
    case 'outline':
      return `${head}\n→ 大纲：${next.reason ?? '写章纲'}`;
    case 'write':
      return `${head}\n→ 写作：按 ${next.outline ?? '章纲'} 写正文`;
    case 'review':
      return `${head}\n→ 审核：审 ${next.file ?? `chapters/${pad(next.chapter)}-*.md`}`;
    case 'apply':
      return `${head}\n→ 编排器：应用 ${next.review}`;
    case 'pause':
      return `${head}\n⏸ 暂停：${next.reason}`;
    case 'stop':
      return `${head}\n⛔ 停止：${next.reason}`;
    default:
      return `${head}\n? ${JSON.stringify(next)}`;
  }
}

/** 人工处理完 escalated 后恢复：状态回到 writing，旧审校单归档。 */
export function resume(root, slug) {
  const state = readState(root, slug);
  if (state.chapterStatus !== 'escalated') {
    throw new Error(`当前不是 escalated（${state.chapterStatus}），无需 resume`);
  }
  archiveReview(root, slug, state.chapter, 'superseded');
  state.chapterStatus = 'writing';
  state.reviseRounds = 0;
  writeState(root, slug, state);
  return state;
}

/** 写作交付：把状态从 writing 推到 reviewing，等审核。 */
export function markWritten(root, slug) {
  const state = readState(root, slug);
  if (!chapterFile(root, slug, state.chapter)) {
    throw new Error(`第 ${state.chapter} 章正文不存在，不能标记为已交付`);
  }
  state.chapterStatus = 'reviewing';
  writeState(root, slug, state);
  return state;
}

// ---------- CLI ----------
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = args.root ? path.resolve(args.root) : DEFAULT_ROOT;
  const book = args.book;
  if (!book) {
    console.error('用法：node .agent/tools/orchestrate.mjs --book <slug> [--apply] [--context-percent 52] [--json]');
    process.exit(1);
  }

  try {
    if (args.written) {
      const state = markWritten(root, book);
      console.log(`已标记交付：第 ${state.chapter} 章 · ${state.chapterStatus}`);
      process.exit(0);
    }
    if (args.resume) {
      const state = resume(root, book);
      console.log(`已恢复：第 ${state.chapter} 章 · ${state.chapterStatus}`);
      process.exit(0);
    }
    if (args.apply) {
      const { state, result } = applyReview(root, book, { dryRun: Boolean(args['dry-run']) });
      if (args.json) console.log(JSON.stringify({ state, result }, null, 2));
      else {
        console.log(`应用审校单：pass=${result.pass} escalate=${result.escalate}` + (result.wordIssue ? '（字数越界）' : ''));
        console.log(`→ 现在：第 ${state.chapter} 章 · ${state.chapterStatus}`);
      }
      process.exit(result.escalate ? 2 : 0);
    }

    const next = computeNext(root, book, {
      contextPercent: args['context-percent'] != null ? Number(args['context-percent']) : null,
    });
    if (args.json) console.log(JSON.stringify(next, null, 2));
    else console.log(describe(next));
    process.exit(next.code ?? 0);
  } catch (e) {
    console.error(`orchestrate: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
