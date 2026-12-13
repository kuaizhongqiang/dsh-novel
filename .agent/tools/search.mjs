#!/usr/bin/env node
// 检索：两路召回（结构化精确查询 + 向量），词法作为兜底与补充。
//
// 设计（见 docs/10 与 ADR-0023）：
// - 结构化：人物 / 伏笔 / 章号这类“有确定答案”的查询，直接查 canon 与 outline 文件，带行号
// - 向量：索引在就 embed 查询、取 top-k；服务不在、索引缺失或维度不对 → 静默降级，不抛给调用方
// - 词法：子串命中，永远可用（没有 embedding 服务也能检索）
// - 三路合并去重后按分数排序；search() 返回数组保持旧接口，searchWithMeta() 额外给降级原因
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';
import { loadIndex, queryIndex } from './index.mjs';
import { loadEnv, embedConfig } from './env.mjs';
import { embed } from './embed.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');
const AREAS = ['chapters', 'canon', 'outline', 'style'];
const TEXT_EXT = /\.(md|yml|yaml|json|txt)$/i;

const pad = (n) => String(n).padStart(4, '0');
const relPath = (root, file) => path.relative(root, file).split(path.sep).join('/');
const readText = (file) => readFileSync(file, 'utf8');

// ---------- 词法 ----------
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

export function bookDirs(root, only) {
  const booksDir = path.join(root, 'works');
  if (!existsSync(booksDir)) return [];
  return readdirSync(booksDir)
    .filter((slug) => !slug.startsWith('.') && !slug.startsWith('_'))
    .filter((slug) => !only || only === slug)
    .filter((slug) => statSync(path.join(booksDir, slug)).isDirectory());
}

/** 子串命中：没有 embedding 服务也能用。 */
export function searchLexical(root, query, options = {}) {
  const limit = options.limit ?? 20;
  const hits = [];
  const q = query.toLowerCase();

  for (const slug of bookDirs(root, options.book)) {
    for (const area of AREAS) {
      for (const file of walk(path.join(root, 'works', slug, area))) {
        const text = readText(file);
        if (!text.toLowerCase().includes(q)) continue;
        const lines = text.split(/\r?\n/);
        lines.forEach((line, i) => {
          const at = line.toLowerCase().indexOf(q);
          if (at < 0) return;
          const start = Math.max(0, at - 30);
          const snippet = line.slice(start, Math.min(line.length, at + q.length + 40)).trim();
          hits.push({ book: slug, kind: 'lexical', file: relPath(root, file), line: i + 1, snippet, score: 0.7 });
        });
        if (hits.length >= limit * 5) break;
      }
    }
  }
  return hits.slice(0, limit);
}

// ---------- 结构化 ----------
const CN_DIGITS = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 只认 1–99 的常见写法：十二、二十三、三十。 */
function cnToNumber(s) {
  if (s === '十') return 10;
  const [a, b] = s.split('十');
  if (b !== undefined) return (a ? CN_DIGITS[a] : 1) * 10 + (b ? CN_DIGITS[b] : 0);
  return CN_DIGITS[s] ?? null;
}

/** 从查询里抽“第 N 章”。 */
export function parseChapterRef(query = '') {
  const m = /第\s*([0-9]{1,4}|[一二两三四五六七八九十]{1,3})\s*章/.exec(query);
  if (!m) return null;
  if (/^\d+$/.test(m[1])) return Number(m[1]);
  return cnToNumber(m[1]);
}

function firstLine(file) {
  const lines = readText(file).split(/\r?\n/);
  const idx = lines.findIndex((l) => l.trim());
  return idx < 0 ? { line: 1, text: '' } : { line: idx + 1, text: lines[idx].trim() };
}

function chapterHits(root, slug, chapter) {
  const dir = path.join(root, 'works', slug);
  const hits = [];
  const n = pad(chapter);

  const outline = path.join(dir, 'outline', 'chapters', `${n}.md`);
  if (existsSync(outline)) {
    const head = firstLine(outline);
    hits.push({
      book: slug,
      kind: 'structured',
      type: 'outline',
      file: relPath(root, outline),
      line: head.line,
      snippet: head.text,
      score: 1,
    });
  }

  const chaptersDir = path.join(dir, 'chapters');
  if (existsSync(chaptersDir)) {
    const file = readdirSync(chaptersDir).find((f) => f.startsWith(`${n}-`) && f.endsWith('.md'));
    if (file) {
      const full = path.join(chaptersDir, file);
      const head = firstLine(full);
      hits.push({
        book: slug,
        kind: 'structured',
        type: 'chapter',
        file: relPath(root, full),
        line: head.line,
        snippet: head.text,
        score: 1,
        chapter,
      });
    }
  }

  const review = path.join(dir, 'reviews', `${n}.json`);
  if (existsSync(review)) {
    try {
      const rv = JSON.parse(readText(review));
      hits.push({
        book: slug,
        kind: 'structured',
        type: 'review',
        file: relPath(root, review),
        line: 1,
        snippet: `第 ${chapter} 章审校单：${rv.pass ? '通过' : '未通过'} · 总分 ${rv.total} · 冲突 ${rv.conflicts?.length ?? 0}`,
        score: 0.95,
        chapter,
      });
    } catch {
      /* 坏 JSON 留给 validate 报 */
    }
  }

  return hits;
}

function characterHits(root, slug, name) {
  const dir = path.join(root, 'works', slug);
  const hits = [];

  const ymlFile = path.join(dir, 'canon', 'agent', 'characters.yml');
  if (existsSync(ymlFile)) {
    const lines = readText(ymlFile).split(/\r?\n/);
    let parsed = {};
    try {
      parsed = YAML.parse(lines.join('\n')) ?? {};
    } catch {
      /* 结构问题交给 validate */
    }
    const list = Array.isArray(parsed.characters) ? parsed.characters : [];
    const match = list.find((c) => String(c?.name ?? '').includes(name));
    if (match) {
      const line = lines.findIndex((l) => /name\s*:/.test(l) && l.includes(match.name)) + 1;
      const bits = [match.name, match.role, match.identity, match.want && `想要：${match.want}`, match.fear && `怕：${match.fear}`]
        .filter(Boolean)
        .join(' · ');
      hits.push({
        book: slug,
        kind: 'structured',
        type: 'character',
        file: relPath(root, ymlFile),
        line: line || 1,
        snippet: bits,
        score: 1,
        data: match,
      });
    }
  }

  const mdFile = path.join(dir, 'canon', 'human', 'characters.md');
  if (existsSync(mdFile)) {
    readText(mdFile)
      .split(/\r?\n/)
      .forEach((line, i) => {
        if (!line.startsWith('|') || !line.includes(name)) return;
        if (/^\|[\s|:-]+\|?$/.test(line.trim())) return;
        hits.push({
          book: slug,
          kind: 'structured',
          type: 'character-doc',
          file: relPath(root, mdFile),
          line: i + 1,
          snippet: line.trim(),
          score: 0.9,
        });
      });
  }

  return hits;
}

/** 查询里出现已知人物名时，自动按人物做精确查询。 */
export function detectCharacterName(root, slug, query = '') {
  const ymlFile = path.join(root, 'works', slug, 'canon', 'agent', 'characters.yml');
  if (!existsSync(ymlFile)) return null;
  let parsed;
  try {
    parsed = YAML.parse(readText(ymlFile)) ?? {};
  } catch {
    return null;
  }
  const names = (Array.isArray(parsed.characters) ? parsed.characters : [])
    .map((c) => String(c?.name ?? ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length); // 长名优先，避免“陈”命中“陈默”
  return names.find((n) => query.includes(n)) ?? null;
}

function threadRows(root, slug) {
  const file = path.join(root, 'works', slug, 'outline', 'threads.md');
  if (!existsSync(file)) return { file, rows: [] };
  const rows = [];
  readText(file)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.startsWith('|')) return;
      const cells = line.split('|').map((s) => s.trim());
      if (cells.length < 4 || !/^F-\d+/.test(cells[1] ?? '')) return;
      rows.push({ id: cells[1], text: cells[2], line: i + 1, raw: line.trim() });
    });
  return { file, rows };
}

function threadHits(root, slug, needle) {
  const { file, rows } = threadRows(root, slug);
  if (!rows.length) return [];
  const pick = needle ? rows.filter((r) => r.id === needle || r.id.startsWith(needle) || r.text.includes(needle)) : rows;
  return pick.map((r) => ({
    book: slug,
    kind: 'structured',
    type: 'foreshadow',
    file: relPath(root, file),
    line: r.line,
    snippet: r.raw,
    score: needle && r.id === needle ? 1 : 0.85,
    data: { id: r.id, text: r.text },
  }));
}

/** 精确查询：人物 / 伏笔 / 章号。答案在文件里是确定的，所以不走向量。 */
export function structuredHits(root, slug, options = {}) {
  const query = options.query ?? '';
  const chapter = options.chapter ?? parseChapterRef(query);
  const character = options.character ?? detectCharacterName(root, slug, query);
  const foreshadow = options.foreshadow ?? (/F-\d+/.exec(query)?.[0] ?? null);
  const hits = [];

  if (chapter) hits.push(...chapterHits(root, slug, chapter));
  if (character) hits.push(...characterHits(root, slug, character));
  if (foreshadow) hits.push(...threadHits(root, slug, foreshadow));
  // 问“伏笔/线埋了没”但没指定编号：把伏笔表整个给出来
  if (!foreshadow && /伏笔|线索|回收/.test(query)) hits.push(...threadHits(root, slug, null));

  return hits;
}

// ---------- 向量 ----------
export function defaultEmbedder(root = DEFAULT_ROOT) {
  const cfg = embedConfig(loadEnv(root));
  if (!cfg.baseUrl) return null;
  return (texts) => embed(texts, cfg);
}

async function vectorHitsFor(root, slug, query, options) {
  let index;
  try {
    index = loadIndex(root, slug);
  } catch (e) {
    return { hits: [], reason: `索引损坏（${e.message}）` };
  }
  if (!index) return { hits: [], reason: `没有索引（works/${slug}/index）` };

  const embedder = options.embedder === undefined ? defaultEmbedder(root) : options.embedder;
  if (!embedder) return { hits: [], reason: '未配置 embedding 服务' };

  let vector;
  try {
    [vector] = await embedder([query]);
  } catch (e) {
    return { hits: [], reason: `embedding 不可用（${e.message}）` };
  }

  try {
    const top = queryIndex(index, vector, { limit: options.vectorLimit ?? 20 });
    const hits = top.map(({ chunk, score }) => ({
      book: slug,
      kind: 'vector',
      file: chunk.file,
      line: null,
      paragraph: chunk.paragraph,
      chapter: chunk.chapter,
      snippet: chunk.text.replace(/\s+/g, ' ').slice(0, 120),
      score,
    }));
    return { hits, reason: null };
  } catch (e) {
    return { hits: [], reason: e.message };
  }
}

// ---------- 合并 ----------
function dedupe(hits, limit) {
  const byKey = new Map();
  for (const h of hits) {
    const key = `${h.file}#${String(h.snippet).slice(0, 24)}`;
    const prev = byKey.get(key);
    if (!prev || h.score > prev.score) byKey.set(key, h);
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * 三路召回。mode: hybrid（默认）| lexical | vector。
 * 返回 { hits, mode, degraded: string[], tookMs }；任何一路失败都只降级，不抛错。
 */
export async function searchWithMeta(root, query, options = {}) {
  const started = Date.now();
  const limit = options.limit ?? 20;
  const mode = options.mode ?? 'hybrid';
  const degraded = [];
  const hits = [];

  // 词法
  if (mode !== 'vector') {
    hits.push(...searchLexical(root, query, { book: options.book, limit }));
  }

  for (const slug of bookDirs(root, options.book)) {
    // 结构化
    if (mode !== 'vector' && !options.noStructured) {
      hits.push(...structuredHits(root, slug, { ...options, query }));
    }
    // 向量
    if (mode !== 'lexical' && !options.noVector) {
      const got = await vectorHitsFor(root, slug, query, options);
      hits.push(...got.hits);
      if (got.reason) degraded.push(`${slug}: ${got.reason}`);
    }
  }

  const merged = dedupe(hits, limit);
  return {
    hits: merged,
    mode,
    vectorUsed: merged.some((h) => h.kind === 'vector'),
    degraded: [...new Set(degraded)],
    tookMs: Date.now() - started,
  };
}

/** 兼容旧接口：只要命中数组。 */
export async function search(root, query, options = {}) {
  const { hits } = await searchWithMeta(root, query, options);
  return hits;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.q) {
    console.error(
      '用法：node .agent/tools/search.mjs --q "关键词" [--book slug] [--mode hybrid|lexical|vector] [--chapter N] [--character 名] [--foreshadow F-001] [--limit 20] [--json]',
    );
    process.exit(1);
  }

  const root = args.root ? path.resolve(args.root) : DEFAULT_ROOT;
  const report = await searchWithMeta(root, args.q, {
    book: typeof args.book === 'string' ? args.book : undefined,
    mode: typeof args.mode === 'string' ? args.mode : 'hybrid',
    chapter: args.chapter ? Number(args.chapter) : undefined,
    character: typeof args.character === 'string' ? args.character : undefined,
    foreshadow: typeof args.foreshadow === 'string' ? args.foreshadow : undefined,
    noStructured: Boolean(args['no-structured']),
    limit: args.limit ? Number(args.limit) : 20,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (report.degraded.length) {
    for (const d of report.degraded) console.error(`（降级）${d}`);
  }
  if (!report.hits.length) {
    console.log('没有命中。');
    return;
  }
  for (const h of report.hits) {
    const where = h.line ? `${h.file}:${h.line}` : `${h.file} ¶${h.paragraph}`;
    const tag = h.type ? `${h.kind}/${h.type}` : h.kind;
    console.log(`${h.score.toFixed(2)}  ${tag.padEnd(18)} ${where}  ${h.snippet}`);
  }
  console.error(`\n${report.hits.length} 条 · ${report.mode} · ${report.tookMs}ms`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
