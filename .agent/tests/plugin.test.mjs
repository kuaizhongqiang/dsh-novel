import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../../plugin/index.js';

const BODY = '陈默听见轨道回声。'.repeat(40);

function makeBook() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-novel-plugin-'));
  const dir = path.join(root, 'works', 'demo');
  for (const sub of ['chapters', 'outline/chapters', 'reviews', 'canon/agent', 'canon/human']) {
    mkdirSync(path.join(dir, sub), { recursive: true });
  }
  writeFileSync(path.join(dir, 'config-check'), '');
  writeFileSync(path.join(dir, 'book.yml'), 'book:\n  slug: demo\n  title: 演示\n  platform: generic\n');
  writeFileSync(
    path.join(dir, 'state.json'),
    JSON.stringify({
      book: 'demo',
      title: '演示',
      phase: 'drafting',
      volume: 1,
      chapter: 1,
      chapterStatus: 'reviewing',
      reviseRounds: 0,
      quality: { last: null, avg10: null, trend: 'flat' },
      updatedAt: null,
    }),
  );
  // 插件按 root 找作品；默认配置层在仓库 config/，测试里用仓库自己的
  mkdirSync(path.join(root, 'config', 'platforms'), { recursive: true });
  writeFileSync(
    path.join(root, 'config', 'defaults.yml'),
    'chapter:\n  minWords: 10\n  maxWords: 100000\nreview:\n  threshold: 7.5\n  maxRevise: 2\n  hardConflict: true\nrun:\n  maxChapters: 100\n  maxContextPercent: 50\n',
  );
  writeFileSync(path.join(root, 'config', 'platforms', 'generic.yml'), 'name: generic\n');
  writeFileSync(path.join(dir, 'outline', 'chapters', '0001.md'), '# 第 1 章 章纲\n\n- 陈默上车\n');
  writeFileSync(path.join(dir, 'chapters', '0001-回声.md'), `# 第 1 章 回声\n\n${BODY}`);
  writeFileSync(
    path.join(dir, 'reviews', '0001.json'),
    JSON.stringify({
      chapter: 1,
      scores: { continuity: 8, character: 8, pacing: 8, payoff: 8, prose: 8 },
      total: 8,
      pass: true,
      conflicts: [],
      mustFix: [],
      escalate: false,
      reviewedAt: '2026-12-13T00:00:00Z',
    }),
  );
  writeFileSync(path.join(dir, 'canon', 'agent', 'characters.yml'), 'characters:\n  - name: 陈默\n    want: 找回妹妹\n');
  return root;
}

function mount(root) {
  const registered = new Map();
  const ctx = {
    tools: {
      register(def) {
        registered.set(def.name, def);
        return () => registered.delete(def.name);
      },
    },
  };
  const dispose = apply(ctx, { root });
  return { registered, dispose };
}

test('注册四个工具，名字与顺序固定', () => {
  const root = makeBook();
  const { registered } = mount(root);
  assert.deepEqual([...registered.keys()], ['novel_next', 'novel_read', 'novel_search', 'novel_apply']);
  for (const def of registered.values()) {
    assert.equal(typeof def.description, 'string');
    assert.ok(def.description.length > 10);
    assert.ok(def.parameters.properties);
    assert.equal(typeof def.output.render, 'function');
  }
  rmSync(root, { recursive: true, force: true });
});

test('novel_next 在有待审章时指向 apply', async () => {
  const root = makeBook();
  const { registered } = mount(root);
  const out = await registered.get('novel_next').execute({ book: 'demo' });
  assert.match(out.text, /第 1 章/);
  assert.match(out.text, /编排器/);
  rmSync(root, { recursive: true, force: true });
});

test('novel_read 返回正文、路径与审校单摘要', async () => {
  const root = makeBook();
  const { registered } = mount(root);
  const out = await registered.get('novel_read').execute({ book: 'demo', chapter: 1, maxChars: 200 });
  assert.match(out.text, /第 1 章 · works\/demo\/chapters\/0001-回声\.md/);
  assert.match(out.text, /已截断/);
  assert.match(out.text, /审校单：通过 · 总分 8/);
  rmSync(root, { recursive: true, force: true });
});

test('novel_read 找不到章节时给出明确提示', async () => {
  const root = makeBook();
  const { registered } = mount(root);
  const out = await registered.get('novel_read').execute({ book: 'demo', chapter: 9 });
  assert.match(out.text, /没有正文/);
  rmSync(root, { recursive: true, force: true });
});

test('novel_search 结构化命中人物且不依赖 embedding', async () => {
  const root = makeBook();
  const { registered } = mount(root);
  const out = await registered.get('novel_search').execute({ query: '陈默想要什么', book: 'demo' });
  assert.match(out.text, /structured\/character/);
  assert.match(out.text, /找回妹妹/);
  rmSync(root, { recursive: true, force: true });
});

test('novel_apply dryRun 不写 state.json，真跑则推进', async () => {
  const root = makeBook();
  const { registered } = mount(root);
  const applyTool = registered.get('novel_apply');

  const dry = await applyTool.execute({ book: 'demo', dryRun: true });
  assert.match(dry.text, /（dryRun，未写盘）/);
  const stateFile = path.join(root, 'works', 'demo', 'state.json');
  assert.equal(JSON.parse((await import('node:fs')).readFileSync(stateFile, 'utf8')).chapter, 1);

  const real = await applyTool.execute({ book: 'demo' });
  assert.match(real.text, /通过/);
  const after = JSON.parse((await import('node:fs')).readFileSync(stateFile, 'utf8'));
  assert.equal(after.chapter, 2);
  rmSync(root, { recursive: true, force: true });
});

test('dispose 会注销全部工具', () => {
  const root = makeBook();
  const { registered, dispose } = mount(root);
  assert.equal(registered.size, 4);
  dispose();
  assert.equal(registered.size, 0);
  rmSync(root, { recursive: true, force: true });
});
