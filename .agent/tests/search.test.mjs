import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  search,
  searchWithMeta,
  searchLexical,
  structuredHits,
  parseChapterRef,
  detectCharacterName,
} from '../tools/search.mjs';
import { buildIndex } from '../tools/index.mjs';

const CHARACTERS_YML = `characters:
  - name: 陈默
    role: 主角
    identity: 轨道检修工
    want: 找回妹妹
    fear: 被遗忘
  - name: 老周
    role: 配角
    identity: 早年的乘客
    want: 留在车上
`;

const CHARACTERS_MD = `# 人物（人读简版）

| 人物 | 身份 | 想要 | 怕 |
|---|---|---|---|
| 陈默 | 检修工 | 找回妹妹 | 被遗忘 |
| 老周 | 乘客 | 留在车上 | 下车 |
`;

const THREADS_MD = `# 伏笔表

| ID | 伏笔 | 埋设章 | 预期回收章 | 状态 | 备注 |
|---|---|---|---|---|---|
| F-001 | 陈雨失踪前的最后一通电话 | 1 | 3 | open | |
| F-002 | 老周手上的旧车票 | 2 | 4 | open | |
`;

const CHAPTER_ONE = `# 第 1 章 回声

陈默听见轨道回声，站台上没有人。

他掏出那张旧车票，编号 0000。
`;

function makeBook() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-novel-search-'));
  const dir = path.join(root, 'works', 'demo');
  for (const sub of ['chapters', 'outline/chapters', 'canon/agent', 'canon/human', 'reviews']) {
    mkdirSync(path.join(dir, sub), { recursive: true });
  }
  writeFileSync(path.join(dir, 'book.yml'), 'book:\n  slug: demo\n  title: 演示\n  platform: generic\n');
  writeFileSync(
    path.join(dir, 'state.json'),
    JSON.stringify({ book: 'demo', title: '演示', phase: 'drafting', volume: 1, chapter: 2, chapterStatus: 'outlined', reviseRounds: 0, quality: { last: null, avg10: null, trend: 'flat' }, updatedAt: null }),
  );
  writeFileSync(path.join(dir, 'canon', 'agent', 'characters.yml'), CHARACTERS_YML);
  writeFileSync(path.join(dir, 'canon', 'human', 'characters.md'), CHARACTERS_MD);
  writeFileSync(path.join(dir, 'outline', 'threads.md'), THREADS_MD);
  writeFileSync(path.join(dir, 'outline', 'chapters', '0001.md'), '# 第 1 章 章纲\n\n- 陈默上车\n');
  writeFileSync(path.join(dir, 'chapters', '0001-回声.md'), CHAPTER_ONE);
  writeFileSync(
    path.join(dir, 'reviews', '0001.json'),
    JSON.stringify({ chapter: 1, scores: {}, total: 8.2, pass: true, conflicts: [], mustFix: [], escalate: false, reviewedAt: '2026-12-13T00:00:00Z' }),
  );
  return root;
}

/** 假 embedder：含“回声”的块给第一维，其余给最后一维。 */
const fakeEmbedder = async (texts) => texts.map((t) => (t.includes('回声') ? [1, 0] : [0, 1]));

test('中文/阿拉伯数字章号都能解析', () => {
  assert.equal(parseChapterRef('第3章发生了什么'), 3);
  assert.equal(parseChapterRef('第三章的钩子'), 3);
  assert.equal(parseChapterRef('第十二章'), 12);
  assert.equal(parseChapterRef('第二十三章'), 23);
  assert.equal(parseChapterRef('随便问问'), null);
});

test('章号查询同时给出章纲、正文与审校单', () => {
  const root = makeBook();
  const hits = structuredHits(root, 'demo', { query: '第 1 章写了什么' });
  const types = hits.map((h) => h.type);
  assert.ok(types.includes('outline'));
  assert.ok(types.includes('chapter'));
  assert.ok(types.includes('review'));
  const chapterHit = hits.find((h) => h.type === 'chapter');
  assert.match(chapterHit.file, /chapters\/0001-回声\.md$/);
  assert.equal(chapterHit.line, 1);
  rmSync(root, { recursive: true, force: true });
});

test('查询里出现人物名时给 canon 与 human 两处', () => {
  const root = makeBook();
  assert.equal(detectCharacterName(root, 'demo', '陈默想要什么'), '陈默');
  const hits = structuredHits(root, 'demo', { query: '陈默想要什么' });
  const types = hits.map((h) => h.type);
  assert.ok(types.includes('character'));
  assert.ok(types.includes('character-doc'));
  const ymlHit = hits.find((h) => h.type === 'character');
  assert.ok(ymlHit.snippet.includes('找回妹妹'));
  assert.ok(ymlHit.line > 1);
  const mdHit = hits.find((h) => h.type === 'character-doc');
  assert.equal(mdHit.line, 5);
  rmSync(root, { recursive: true, force: true });
});

test('查询里带 F-001 时定位到伏笔表那一行', () => {
  const root = makeBook();
  const hits = structuredHits(root, 'demo', { query: 'F-001 回收了吗' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].type, 'foreshadow');
  assert.equal(hits[0].line, 5);
  assert.match(hits[0].snippet, /陈雨失踪前的最后一通电话/);
  rmSync(root, { recursive: true, force: true });
});

test('只说“伏笔”时把整张伏笔表给出来', () => {
  const root = makeBook();
  const hits = structuredHits(root, 'demo', { query: '还有哪些伏笔没收' });
  assert.equal(hits.filter((h) => h.type === 'foreshadow').length, 2);
  rmSync(root, { recursive: true, force: true });
});

test('词法检索仍然独立可用', () => {
  const root = makeBook();
  const hits = searchLexical(root, '旧车票');
  assert.ok(hits.length > 0);
  assert.equal(hits[0].kind, 'lexical');
  assert.match(hits[0].file, /chapters\/0001-回声\.md$/);
  rmSync(root, { recursive: true, force: true });
});

test('没有索引时降级为词法+结构化，不报错', async () => {
  const root = makeBook();
  const report = await searchWithMeta(root, '回声', { embedder: fakeEmbedder });
  assert.equal(report.vectorUsed, false);
  assert.ok(report.degraded.some((d) => d.includes('没有索引')));
  assert.ok(report.hits.length > 0);
  rmSync(root, { recursive: true, force: true });
});

test('有索引时向量参与召回，并与词法去重', async () => {
  const root = makeBook();
  await buildIndex(root, 'demo', { embedder: fakeEmbedder });
  const report = await searchWithMeta(root, '回声', { embedder: fakeEmbedder, limit: 10 });
  assert.equal(report.vectorUsed, true);
  assert.ok(report.hits.some((h) => h.kind === 'vector'));
  const keys = report.hits.map((h) => `${h.file}#${String(h.snippet).slice(0, 24)}`);
  assert.equal(new Set(keys).size, keys.length, '合并后仍有重复命中');
  // 分数降序
  const scores = report.hits.map((h) => h.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  rmSync(root, { recursive: true, force: true });
});

test('embedding 服务挂了也只降级，不抛错', async () => {
  const root = makeBook();
  await buildIndex(root, 'demo', { embedder: fakeEmbedder });
  const report = await searchWithMeta(root, '回声', {
    embedder: async () => {
      throw new Error('connect ECONNREFUSED');
    },
  });
  assert.equal(report.vectorUsed, false);
  assert.ok(report.degraded.some((d) => d.includes('ECONNREFUSED')));
  assert.ok(report.hits.length > 0);
  rmSync(root, { recursive: true, force: true });
});

test('mode=lexical 时完全不碰向量', async () => {
  const root = makeBook();
  await buildIndex(root, 'demo', { embedder: fakeEmbedder });
  const report = await searchWithMeta(root, '回声', { embedder: fakeEmbedder, mode: 'lexical' });
  assert.equal(report.vectorUsed, false);
  assert.equal(report.hits.every((h) => h.kind !== 'vector'), true);
  rmSync(root, { recursive: true, force: true });
});

test('search() 保持返回数组的旧接口', async () => {
  const root = makeBook();
  const hits = await search(root, '回声');
  assert.ok(Array.isArray(hits));
  assert.ok(hits.length > 0);
  rmSync(root, { recursive: true, force: true });
});

test('limit 生效', async () => {
  const root = makeBook();
  const report = await searchWithMeta(root, '第 1 章 回声 陈默 伏笔', { limit: 2 });
  assert.ok(report.hits.length <= 2);
  rmSync(root, { recursive: true, force: true });
});
