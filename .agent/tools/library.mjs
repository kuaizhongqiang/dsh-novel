#!/usr/bin/env node
// 从 works/ 生成阅读器数据层：library.json（给插件/MCP）+ data.js（给双击打开的静态页）。
// 静态页通过 <script src="data.js"> 读取，避免 file:// 下 fetch 被浏览器拦截。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

const pad = (n) => String(n).padStart(4, '0');
const readText = (f) => readFileSync(f, 'utf8');
const readJson = (f) => JSON.parse(readText(f));

function loadYaml(file, fallback = {}) {
  if (!existsSync(file)) return fallback;
  try {
    return YAML.parse(readText(file)) ?? fallback;
  } catch {
    return fallback;
  }
}

function parseThreads(file) {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const line of readText(file).split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((s) => s.trim());
    if (cells.length < 4) continue;
    const [, id, text, buried, expect, status, note] = cells;
    if (!/^F-\d+/.test(id)) continue;
    rows.push({ id, text, buried, expect, status: status ?? 'open', note: note ?? '' });
  }
  return rows;
}

function chapterStatus(bookDir, n, state) {
  const review = path.join(bookDir, 'reviews', `${pad(n)}.json`);
  if (existsSync(review)) {
    try {
      return readJson(review).pass ? 'passed' : 'rejected';
    } catch {
      return 'unknown';
    }
  }
  if (n === state.chapter) return state.chapterStatus ?? 'unknown';
  return n < state.chapter ? 'passed' : 'unknown';
}

function latestScore(bookDir, n) {
  const dir = path.join(bookDir, 'reviews', 'archive');
  const candidates = [];
  const current = path.join(bookDir, 'reviews', `${pad(n)}.json`);
  if (existsSync(current)) candidates.push(current);
  if (existsSync(dir)) {
    const archived = readdirSync(dir)
      .filter((f) => f.startsWith(pad(n)) && f.endsWith('.json'))
      .sort()
      .reverse();
    for (const f of archived) candidates.push(path.join(dir, f));
  }
  for (const f of candidates) {
    if (!existsSync(f)) continue;
    try {
      const rv = readJson(f);
      if (typeof rv.total === 'number') return rv.total;
    } catch {
      /* ignore */
    }
  }
  return null;
}

// 提案是带 YAML 头的 Markdown（`canon/proposals/P-YYYYMMDD-NN-短标题.md`），
// 状态取 front matter 的 status（proposed / approved / rejected / applied）。
function readFrontMatter(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!m) return {};
  try {
    return YAML.parse(m[1]) ?? {};
  } catch {
    return {};
  }
}

export function parseProposals(bookDir) {
  const dir = path.join(bookDir, 'canon', 'proposals');
  if (!existsSync(dir)) return [];
  const rows = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith('.md') || f === 'README.md' || f.startsWith('_')) continue;
    const raw = readText(path.join(dir, f));
    const meta = readFrontMatter(raw);
    // 有的提案没写 id；用文件名里的 P-YYYYMMDD-NN 兜底，别把标题当 id。
    const idFromName = /^P-\d{8}-\d+/.exec(f)?.[0];
    rows.push({
      id: meta.id ?? idFromName ?? f.replace(/\.md$/, ''),
      title: f.replace(/\.md$/, '').replace(/^P-\d{8}-\d+-/, ''),
      status: meta.status ?? 'proposed',
      created: meta.created ?? null,
      affects: meta.affects ?? '',
      file: `canon/proposals/${f}`,
    });
  }
  // 待审批的排前面，其余按 id 倒序（新的在前）
  const rank = { proposed: 0, approved: 1, rejected: 2, applied: 3 };
  return rows.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || b.id.localeCompare(a.id));
}

const PROPOSAL_STATUSES = ['proposed', 'approved', 'rejected', 'applied'];

// 人改状态的唯一入口：只动 front matter 的 `status:` 一行，其余字节原样保留。
export function setProposalStatus(root = DEFAULT_ROOT, book, id, status) {
  if (!PROPOSAL_STATUSES.includes(status)) {
    return { ok: false, error: `status 必须是 ${PROPOSAL_STATUSES.join(' / ')}` };
  }
  const dir = path.join(root, 'works', String(book), 'canon', 'proposals');
  if (!existsSync(dir)) return { ok: false, error: `没有 canon/proposals：works/${book}` };
  const file = readdirSync(dir).find((f) => f.endsWith('.md') && (f === `${id}.md` || f.startsWith(`${id}-`)));
  if (!file) return { ok: false, error: `找不到提案 ${id}` };

  const full = path.join(dir, file);
  const raw = readText(full);
  const m = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(raw);
  if (!m) return { ok: false, error: `${file} 没有 YAML 头，不猜它的状态` };
  const head = m[2];
  if (!/^status:/m.test(head)) return { ok: false, error: `${file} 的 YAML 头没有 status 字段` };
  const nextHead = head.replace(/^status:.*$/m, `status: ${status}`);
  writeFileSync(full, raw.replace(head, nextHead), 'utf8');
  return { ok: true, id, status, file: `canon/proposals/${file}` };
}

export function buildLibrary(root = DEFAULT_ROOT, options = {}) {
  const withContent = options.withContent !== false;
  const worksDir = path.join(root, 'works');
  const books = [];
  if (!existsSync(worksDir)) return { generatedAt: new Date().toISOString(), books };

  for (const slug of readdirSync(worksDir)) {
    if (slug.startsWith('.') || slug.startsWith('_')) continue;
    const dir = path.join(worksDir, slug);
    let st = null;
    if (!existsSync(path.join(dir, 'state.json')) || !existsSync(path.join(dir, 'book.yml'))) continue;
    try {
      st = readJson(path.join(dir, 'state.json'));
    } catch {
      continue;
    }
    const book = loadYaml(path.join(dir, 'book.yml'));
    const world = loadYaml(path.join(dir, 'canon', 'agent', 'world.yml'));
    const chars = loadYaml(path.join(dir, 'canon', 'agent', 'characters.yml'));
    const style = loadYaml(path.join(dir, 'style', 'profile.yml'));
    const chapters = [];
    const chaptersDir = path.join(dir, 'chapters');
    if (existsSync(chaptersDir)) {
      for (const f of readdirSync(chaptersDir).sort()) {
        if (!f.endsWith('.md') || f === 'README.md') continue;
        const m = /^(\d{4})-(.+)\.md$/.exec(f);
        if (!m) continue;
        const n = Number(m[1]);
        const raw = readText(path.join(chaptersDir, f));
        // 正文首行的「# 第 N 章 标题」拿去当标题，正文里不再重复
        const lines = raw.split(/\r?\n/);
        const headIdx = lines.findIndex((l) => l.trim().startsWith('#'));
        let title = m[2];
        let content = raw;
        if (headIdx >= 0) {
          const hm = /^#+\s*(?:第\s*\d+\s*章[　\s]*)?(.*)$/.exec(lines[headIdx].trim());
          if (hm && hm[1].trim()) title = hm[1].trim();
          content = lines.slice(headIdx + 1).join('\n').replace(/^\s*\n/, '');
        }
        chapters.push({
          n,
          title,
          status: chapterStatus(dir, n, st),
          score: latestScore(dir, n),
          words: (raw.match(/[\u4e00-\u9fff]/g) || []).length,
          ...(withContent ? { content } : {}),
        });
      }
    }

    books.push({
      slug,
      title: st.title ?? book?.book?.title ?? slug,
      platform: book?.book?.platform ?? 'generic',
      genre: book?.book?.genre ?? '',
      logline: book?.book?.logline ?? '',
      phase: st.phase,
      chapter: st.chapter,
      chapterStatus: st.chapterStatus,
      oneLiner: world?.one_liner ?? '',
      chapters,
      characters: Array.isArray(chars?.characters)
        ? chars.characters.map((c) => ({
            name: c.name,
            role: c.role,
            identity: c.identity,
            want: c.want,
            fear: c.fear,
            voice: c.voice,
            status: c.status,
          }))
        : [],
      proposals: parseProposals(dir),
      threads: parseThreads(path.join(dir, 'outline', 'threads.md')),
      style: { tags: Array.isArray(style?.tags) ? style.tags : [], description: style?.description ?? '' },
    });
  }

  books.sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh'));
  return { generatedAt: new Date().toISOString(), books };
}

export function writeLibrary(lib, root = DEFAULT_ROOT) {
  const outDir = path.join(root, 'reader');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'library.json'), JSON.stringify(lib, null, 2) + '\n', 'utf8');
  writeFileSync(
    path.join(outDir, 'data.js'),
    `// 生成物，勿手改。由 .agent/tools/library.mjs 生成。\nwindow.DSH_NOVEL_LIBRARY = ${JSON.stringify(lib)};\n`,
    'utf8',
  );
  return outDir;
}

function main() {
  const root = DEFAULT_ROOT;
  const lib = buildLibrary(root);
  writeLibrary(lib, root);
  const total = lib.books.reduce((a, b) => a + b.chapters.length, 0);
  console.log(`library: ${lib.books.length} 本书，${total} 章 -> reader/library.json, reader/data.js`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
