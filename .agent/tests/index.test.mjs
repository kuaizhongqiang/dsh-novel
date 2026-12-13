import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  chunkText,
  collectChunks,
  buildIndex,
  loadIndex,
  queryIndex,
  hanCount,
  splitSegments,
  CHUNK_SIZE,
  CHUNK_OVERLAP,
} from '../tools/index.mjs';

const han = '字'.repeat(1);

function makeBook({ chapterText, canon = true } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-novel-index-'));
  const dir = path.join(root, 'works', 'demo');
  mkdirSync(path.join(dir, 'chapters'), { recursive: true });
  mkdirSync(path.join(dir, 'canon', 'human'), { recursive: true });
  mkdirSync(path.join(dir, 'outline', 'chapters'), { recursive: true });
  writeFileSync(
    path.join(dir, 'chapters', '0001-开头.md'),
    chapterText ?? `# 第 1 章\n\n${'陈默听见回声。'.repeat(3)}\n\n${'车厢很空。'.repeat(2)}\n`,
  );
  if (canon) writeFileSync(path.join(dir, 'canon', 'human', 'world.md'), '# 世界\n\n末班车只在午夜出现。\n');
  writeFileSync(path.join(dir, 'outline', 'chapters', '0001.md'), '# 第 1 章章纲\n\n- 陈默上车\n');
  return root;
}

/** 假 embedder：含关键词的块排第一维，其余排最后一维，用来验证排序。 */
const fakeEmbedder = (keyword) => async (texts) =>
  texts.map((t) => (t.includes(keyword) ? [1, 0, 0] : [0, 0.1, 1]));

test('片段按段落拆，空行不留空片段', () => {
  const segments = splitSegments('第一段。\n\n\n第二段。\n');
  assert.deepEqual(
    segments.map((s) => s.text),
    ['第一段。', '第二段。'],
  );
  assert.equal(segments[1].paragraph, 1);
});

test('超长段落按句末标点切开', () => {
  const long = '这是一个很长的句子。'.repeat(80); // 单段 800 汉字
  const segments = splitSegments(long);
  assert.ok(segments.length > 1);
  for (const s of segments) assert.ok(hanCount(s.text) <= CHUNK_SIZE, `片段超长：${hanCount(s.text)}`);
});

test('切块大小受控且相邻块有重叠', () => {
  const text = '陈默听见轨道回声。'.repeat(120); // 1200 汉字
  const chunks = chunkText(text);
  assert.ok(chunks.length >= 2);
  for (const c of chunks) assert.ok(c.chars <= CHUNK_SIZE, `块超长：${c.chars}`);
  // 重叠：前一块尾部的字，应能在后一块开头找到（至少 CHUNK_OVERLAP 量级的接续）
  let overlapSeen = 0;
  for (let i = 1; i < chunks.length; i++) {
    const tail = chunks[i - 1].text.slice(-30);
    if (chunks[i].text.startsWith(tail.slice(0, 10)) || chunks[i].text.includes(tail.slice(0, 10))) {
      overlapSeen += 1;
    }
  }
  assert.ok(overlapSeen >= 1, '相邻块之间没有重叠');
  // 全文覆盖：最后一块包含结尾
  assert.ok(chunks.at(-1).text.trim().endsWith('。'));
});

test('短文本只切一块，长度等于汉字数', () => {
  const chunks = chunkText('陈默上车。');
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].chars, 4);
});

test('collectChunks 带 area / chapter / paragraph', () => {
  const root = makeBook();
  // 目录说明、变更记录、模板、提案不该进索引
  writeFileSync(path.join(root, 'works', 'demo', 'chapters', 'README.md'), '# 正文章节目录说明\n');
  writeFileSync(path.join(root, 'works', 'demo', 'canon', 'CHANGELOG.md'), '# canon 变更记录\n');
  mkdirSync(path.join(root, 'works', 'demo', 'canon', 'proposals'), { recursive: true });
  writeFileSync(path.join(root, 'works', 'demo', 'canon', 'proposals', 'P-01.md'), '提案：门钱改成两枚\n');

  const chunks = collectChunks(root, 'demo');
  assert.ok(chunks.length > 0);
  assert.equal(
    chunks.some((c) => /README\.md|CHANGELOG\.md|proposals\//.test(c.file)),
    false,
    `不该索引这些文件：${chunks.map((c) => c.file).join(', ')}`,
  );
  const chapterChunk = chunks.find((c) => c.area === 'chapters');
  assert.equal(chapterChunk.chapter, 1);
  assert.match(chapterChunk.file, /^works\/demo\/chapters\/0001-/);
  assert.equal(typeof chapterChunk.paragraph, 'number');
  const canonChunk = chunks.find((c) => c.area === 'canon');
  assert.equal(canonChunk.chapter, null);
  rmSync(root, { recursive: true, force: true });
});

test('建索引写出 meta / chunks / vectors，可读回', async () => {
  const root = makeBook();
  const { meta } = await buildIndex(root, 'demo', { embedder: fakeEmbedder('无此词'), model: 'fake-3d', batchSize: 2 });
  const dir = path.join(root, 'works', 'demo', 'index');
  for (const f of ['meta.json', 'chunks.jsonl', 'vectors.bin']) assert.ok(existsSync(path.join(dir, f)), `缺 ${f}`);
  assert.equal(meta.dim, 3);
  assert.equal(meta.model, 'fake-3d');
  assert.equal(meta.chunk.size, CHUNK_SIZE);
  assert.equal(meta.chunk.overlap, CHUNK_OVERLAP);

  const index = loadIndex(root, 'demo');
  assert.equal(index.count, meta.count);
  assert.equal(index.chunks.length, meta.count);
  assert.equal(index.vectors.length, meta.count * 3);
  rmSync(root, { recursive: true, force: true });
});

test('查询把含关键词的块排第一', async () => {
  const root = makeBook({ chapterText: '# 第 1 章\n\n车厢很空。\n\n陈默想起了妹妹。\n' });
  await buildIndex(root, 'demo', { embedder: fakeEmbedder('妹妹') });
  const index = loadIndex(root, 'demo');
  const hits = queryIndex(index, [1, 0, 0], { limit: 5 });
  assert.ok(hits.length > 0);
  assert.ok(hits[0].chunk.text.includes('妹妹'));
  assert.ok(hits[0].score > hits.at(-1).score);
  rmSync(root, { recursive: true, force: true });
});

test('没有 embedder 时明确报错，不写半个索引', async () => {
  const root = makeBook();
  await assert.rejects(() => buildIndex(root, 'demo'), /embedder/);
  assert.equal(existsSync(path.join(root, 'works', 'demo', 'index')), false);
  rmSync(root, { recursive: true, force: true });
});

test('维度不一致时拒绝写索引', async () => {
  const root = makeBook();
  let call = 0;
  const badEmbedder = async (texts) => {
    call += 1;
    return texts.map(() => (call === 1 ? [1, 0] : [1, 0, 0]));
  };
  await assert.rejects(() => buildIndex(root, 'demo', { embedder: badEmbedder, batchSize: 1 }), /维度/);
  rmSync(root, { recursive: true, force: true });
});

test('重建索引不会残留旧块', async () => {
  const root = makeBook();
  await buildIndex(root, 'demo', { embedder: fakeEmbedder('x') });
  const first = loadIndex(root, 'demo').count;
  rmSync(path.join(root, 'works', 'demo', 'canon'), { recursive: true, force: true });
  rmSync(path.join(root, 'works', 'demo', 'outline'), { recursive: true, force: true });
  await buildIndex(root, 'demo', { embedder: fakeEmbedder('x') });
  const second = loadIndex(root, 'demo');
  assert.ok(second.count < first);
  assert.equal(second.chunks.length, second.count);
  rmSync(root, { recursive: true, force: true });
});

test('索引损坏时给出可操作的报错', async () => {
  const root = makeBook();
  await buildIndex(root, 'demo', { embedder: fakeEmbedder('x') });
  writeFileSync(path.join(root, 'works', 'demo', 'index', 'vectors.bin'), Buffer.alloc(4));
  assert.throws(() => loadIndex(root, 'demo'), /重建即可/);
  rmSync(root, { recursive: true, force: true });
});

test('hanCount 只数汉字', () => {
  assert.equal(hanCount('陈默，你好！abc123 '), 4);
  assert.equal(hanCount(han + '。'), 1);
});

test('canon YAML 的 meta 表头不会占住第一块', async () => {
  const root = makeBook();
  mkdirSync(path.join(root, 'works', 'demo', 'canon', 'agent'), { recursive: true });
  writeFileSync(
    path.join(root, 'works', 'demo', 'canon', 'agent', 'characters.yml'),
    'meta:\n  updated: "2026-12-13"\n  version: 1\ncharacters:\n  - name: 陈默\n    want: 找回妹妹\n',
  );
  const chunks = collectChunks(root, 'demo', { areas: ['canon'] });
  const first = chunks[0].text;
  assert.equal(first.includes('meta:'), false, `表头还在：${first}`);
  assert.match(first, /characters:/);
  rmSync(root, { recursive: true, force: true });
});
