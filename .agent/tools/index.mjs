#!/usr/bin/env node
// 切块索引：把作品文本切成约 400 汉字的块，算 embedding，落到 works/<book>/index/。
//
// 设计要点（见 docs/10 与 ADR-0023）：
// - 索引是生成物：可随时删掉重建，不入库（works/*/index/ 已 gitignore）。
// - 不引 sqlite / 向量库：块存 JSONL，向量存 float32 二进制，查询时整段载入算余弦。
//   2500 块 × 1024 维 ≈ 10MB，内存里扫一遍是毫秒级，等真到百万字再换。
// - embedding 由调用方注入（测试用假向量，生产用 embed.mjs 的 HTTP 客户端）。
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv, embedConfig, pingEmbedding } from './env.mjs';
import { embed, embedMany } from './embed.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

export const CHUNK_SIZE = 400; // 汉字数，与全文字数口径一致（标点不计）
export const CHUNK_OVERLAP = 80;
export const INDEX_VERSION = 1;

// 只索引“可读的叙述与设定”文本；审校单 json 不切块（结构化查询走 SQL 那一路，见 #38）。
const AREAS = ['chapters', 'canon', 'outline'];
const TEXT_EXT = /\.(md|yml|yaml)$/i;
// 目录说明、变更记录、模板与提案不是“内容”，切进索引只会抢召回位
const SKIP_FILES = new Set(['README.md', 'CHANGELOG.md']);
const HAN = /[\u4e00-\u9fff]/;

export function indexDir(root, slug) {
  return path.join(root, 'works', slug, 'index');
}

export function hanCount(text) {
  const hits = text.match(/[\u4e00-\u9fff]/g);
  return hits ? hits.length : 0;
}

/** 返回第 n 个汉字之后的字符下标（不够 n 个则返回全长）。 */
function cutAfterHan(text, n) {
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (HAN.test(text[i])) {
      seen += 1;
      if (seen === n) return i + 1;
    }
  }
  return text.length;
}

/**
 * 先把文本拆成“段落片段”：按空行分段落，超长段落按句末标点再切，单句仍超长则硬切。
 * 片段带段落号，切块时用来记 paragraph。
 */
export function splitSegments(text, { size = CHUNK_SIZE } = {}) {
  const out = [];
  const paragraphs = text.split(/\r?\n\s*\r?\n/);

  paragraphs.forEach((raw, paragraph) => {
    const clean = raw.trim();
    if (!clean) return;
    if (hanCount(clean) <= size) {
      out.push({ paragraph, text: clean });
      return;
    }

    // 超长段落：按句末标点拆，再按 size 装箱
    const sentences = clean.split(/(?<=[。！？…!?；;])/u);
    let buf = '';
    const flush = () => {
      if (buf.trim()) out.push({ paragraph, text: buf.trim() });
      buf = '';
    };
    for (const sentence of sentences) {
      if (hanCount(buf) > 0 && hanCount(buf) + hanCount(sentence) > size) flush();
      buf += sentence;
      while (hanCount(buf) > size) {
        // 单句就超长：硬切，剩下的留到下一轮
        const cut = cutAfterHan(buf, size);
        out.push({ paragraph, text: buf.slice(0, cut).trim() });
        buf = buf.slice(cut);
      }
    }
    flush();
  });

  return out;
}

/**
 * 切块：把片段装箱到 ~size 汉字一块，相邻块保留 ≥overlap 汉字的重叠。
 * 返回 [{ paragraph, chars, text }]，paragraph 为块内首段的段落号。
 */
export function chunkText(text, { size = CHUNK_SIZE, overlap = CHUNK_OVERLAP } = {}) {
  const segments = splitSegments(text, { size });
  const chunks = [];
  let i = 0;

  while (i < segments.length) {
    let j = i;
    let han = 0;
    const parts = [];
    while (j < segments.length) {
      const h = hanCount(segments[j].text);
      if (parts.length > 0 && han + h > size) break;
      parts.push(segments[j]);
      han += h;
      j += 1;
      if (h >= size) break; // 单段已满一块
    }

    chunks.push({
      paragraph: parts[0].paragraph,
      chars: han,
      text: parts.map((p) => p.text).join('\n\n'),
    });

    if (j >= segments.length) break;

    // 往前回退构成重叠，但至少保留一段的推进量，避免原地打转
    const maxBack = parts.length - 1;
    let back = 0;
    let acc = 0;
    while (back < maxBack && acc < overlap) {
      back += 1;
      acc += hanCount(parts[parts.length - back].text);
    }
    i = j - back;
  }

  return chunks;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    if (SKIP_FILES.has(name) || name.startsWith('_')) continue;
    if (name === 'proposals') continue; // 提案是待审内容，不该被当成事实召回
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT_EXT.test(name)) out.push(p);
  }
  return out;
}

/** 扫作品目录，产出带 chapter / paragraph 的块清单（不含向量）。 */
export function collectChunks(root, slug, options = {}) {
  const dir = path.join(root, 'works', slug);
  const areas = options.areas ?? AREAS;
  const chunks = [];

  for (const area of areas) {
    for (const file of walk(path.join(dir, area)).sort()) {
      const relPath = path.relative(root, file).split(path.sep).join('/');
      const m = pageChapter(path.basename(file));
      const raw = readFileSync(file, 'utf8');
      // YAML 设定文件剥掉 meta 表头；Markdown 原样切
      const text = /\.ya?ml$/i.test(file) ? stripYamlHeader(raw) : raw;
      const pieces = chunkText(text, options);
      pieces.forEach((piece, k) => {
        chunks.push({
          id: `${area}/${path.relative(path.join(dir, area), file).split(path.sep).join('/')}#${k}`,
          book: slug,
          area,
          file: relPath,
          chapter: area === 'chapters' ? m : null,
          paragraph: piece.paragraph,
          chars: piece.chars,
          text: piece.text,
        });
      });
    }
  }

  return chunks;
}

function pageChapter(name) {
  const m = /^(\d{4})-.+\.md$/.exec(name);
  return m ? Number(m[1]) : null;
}

/**
 * canon 的 YAML 以 meta / version / updated 开头。这些是账本信息，切进第一块会占满召回窗口，
 * 把真正的设定挤到后面，所以切块前先剥掉表头。
 */
export function stripYamlHeader(text) {
  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const top = /^([A-Za-z_][\w-]*)\s*:/.exec(line);
    if (top && ['meta', 'version', 'updated', 'created'].includes(top[1])) {
      i += 1;
      continue;
    }
    if (line.trim() === '' || /^\s+\S/.test(line)) {
      i += 1;
      continue;
    }
    break;
  }
  return lines.slice(i).join('\n');
}

/**
 * 建索引。embedder: async (texts) => vectors，由调用方注入（生产是 HTTP，测试是假向量）。
 * meta.json 最后写：它存在且 count 对得上，才算索引可用。
 */
export async function buildIndex(root, slug, options = {}) {
  const { embedder } = options;
  if (typeof embedder !== 'function') {
    throw new Error('buildIndex 需要 embedder(texts) => vectors（服务不可用时先用 npm run search 走词法）');
  }

  const chunks = collectChunks(root, slug, options);
  if (chunks.length === 0) throw new Error(`works/${slug} 下没有可索引的文本（${AREAS.join(' / ')}）`);

  const batchSize = options.batchSize ?? 16;
  const vectors = [];
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const got = await embedder(batch.map((c) => c.text));
    if (!Array.isArray(got) || got.length !== batch.length) {
      throw new Error(`embedder 返回 ${got?.length ?? 0} 条，期望 ${batch.length} 条`);
    }
    for (const v of got) {
      if (v.length === 0) throw new Error('embedder 返回空向量');
      if (vectors.length > 0 && v.length !== vectors[0].length) throw new Error('向量维度不一致');
      vectors.push(v);
    }
    options.onProgress?.(Math.min(i + batchSize, chunks.length), chunks.length);
  }

  const dim = vectors[0].length;
  const outDir = indexDir(root, slug);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  writeFileSync(path.join(outDir, 'chunks.jsonl'), chunks.map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8');

  const flat = new Float32Array(chunks.length * dim);
  vectors.forEach((v, r) => flat.set(v, r * dim));
  writeFileSync(path.join(outDir, 'vectors.bin'), Buffer.from(flat.buffer, flat.byteOffset, flat.byteLength));

  const meta = {
    version: INDEX_VERSION,
    book: slug,
    model: options.model ?? null,
    dim,
    count: chunks.length,
    chunk: { size: options.size ?? CHUNK_SIZE, overlap: options.overlap ?? CHUNK_OVERLAP },
    areas: options.areas ?? AREAS,
    builtAt: new Date().toISOString(),
  };
  writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

  return { meta, chunks };
}

/** 读回索引；索引缺失或损坏返回 null / 抛错（由调用方决定降级）。 */
export function loadIndex(root, slug) {
  const dir = indexDir(root, slug);
  const metaFile = path.join(dir, 'meta.json');
  if (!existsSync(metaFile)) return null;

  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  const chunksFile = path.join(dir, 'chunks.jsonl');
  const vectorsFile = path.join(dir, 'vectors.bin');
  if (!existsSync(chunksFile) || !existsSync(vectorsFile)) {
    throw new Error(`works/${slug}/index 不完整（缺 chunks.jsonl 或 vectors.bin），重建即可`);
  }

  const chunks = readFileSync(chunksFile, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const buf = readFileSync(vectorsFile);
  const expected = meta.count * meta.dim * 4;
  if (buf.length !== expected) {
    throw new Error(`works/${slug}/index 损坏：vectors.bin ${buf.length} 字节，期望 ${expected}，重建即可`);
  }

  const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  return { meta, chunks, vectors, dim: meta.dim, count: meta.count };
}

function norm(v) {
  let s = 0;
  for (const x of v) s += x * x;
  return Math.sqrt(s);
}

/** 余弦排序。queryVector 维度必须与索引一致。 */
export function queryIndex(index, queryVector, options = {}) {
  const limit = options.limit ?? 20;
  const { vectors, dim, count, chunks } = index;
  if (queryVector.length !== dim) {
    throw new Error(`查询向量维度 ${queryVector.length} 与索引 ${dim} 不一致（索引模型可能换过，重建即可）`);
  }
  const qn = norm(queryVector);
  if (qn === 0) return [];

  const scored = [];
  for (let i = 0; i < count; i++) {
    const base = i * dim;
    let dot = 0;
    let vn = 0;
    for (let d = 0; d < dim; d++) {
      const v = vectors[base + d];
      dot += v * queryVector[d];
      vn += v * v;
    }
    scored.push({ chunk: chunks[i], score: vn > 0 ? dot / (Math.sqrt(vn) * qn) : 0 });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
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
  const root = args.root ? path.resolve(args.root) : DEFAULT_ROOT;
  const book = args.book;

  if (!book) {
    console.error(
      '用法：node .agent/tools/index.mjs --book <slug> --build | --query "…" | --stats [--limit 10]',
    );
    process.exit(1);
  }

  const cfg = embedConfig(loadEnv(root));

  try {
    if (args.build) {
      const ping = await pingEmbedding(cfg);
      if (!ping.ok) {
        console.error(`✗ embedding 服务不可用（${ping.reason}）`);
        console.error('  起服务的命令见 docs/11-embedding选型.md；暂时用 npm run search 走词法。');
        process.exit(1);
      }
      const t0 = Date.now();
      const { meta } = await buildIndex(root, book, {
        model: cfg.model,
        embedder: (texts) => embed(texts, cfg),
        onProgress: (done, total) => process.stderr.write(`\r  embedding ${done}/${total}`),
      });
      process.stderr.write('\n');
      console.log(
        `索引已建：${book} · ${meta.count} 块 · ${meta.dim} 维 · ${meta.chunk.size}/${meta.chunk.overlap} · ${(
          (Date.now() - t0) / 1000
        ).toFixed(1)}s`,
      );
      console.log(`→ works/${book}/index/`);
      return;
    }

    if (args.stats) {
      const index = loadIndex(root, book);
      if (!index) {
        console.log(`${book}: 还没有索引（npm run index -- --book ${book} --build）`);
        return;
      }
      console.log(JSON.stringify(index.meta, null, 2));
      return;
    }

    if (args.query) {
      const index = loadIndex(root, book);
      if (!index) {
        console.error(`${book}: 还没有索引，先 --build`);
        process.exit(1);
      }
      const [vector] = await embed([args.query], cfg);
      const hits = queryIndex(index, vector, { limit: args.limit ? Number(args.limit) : 10 });
      if (args.json) {
        console.log(JSON.stringify(hits, null, 2));
        return;
      }
      for (const h of hits) {
        const where = `${h.chunk.file}:${h.chunk.paragraph}`;
        console.log(`${h.score.toFixed(3)}  ${where}  ${h.chunk.text.replace(/\s+/g, ' ').slice(0, 80)}`);
      }
      return;
    }

    console.error('要么 --build，要么 --query "…"，要么 --stats');
    process.exit(1);
  } catch (e) {
    console.error(`index: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
