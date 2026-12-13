import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeNext, applyReview, markWritten, derivePhase, syncPhase, readState } from '../tools/orchestrate.mjs';

const configDefaults = (maxChapters = 100) => `chapter:
  minWords: 10
  maxWords: 10000
review:
  threshold: 7.5
  maxRevise: 2
  hardConflict: true
run:
  maxChapters: ${maxChapters}
  maxContextPercent: 50
`;

const BODY = '这是一段足够长的正文内容，用于测试编排器流程。';

function makeRoot({ state = {}, chapter, outline, review, canon, targetChapters, maxChapters } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-novel-'));
  mkdirSync(path.join(root, 'config', 'platforms'), { recursive: true });
  writeFileSync(path.join(root, 'config', 'defaults.yml'), configDefaults(maxChapters));
  writeFileSync(path.join(root, 'config', 'platforms', 'generic.yml'), 'name: generic\n');

  const dir = path.join(root, 'works', 'demo');
  mkdirSync(path.join(dir, 'outline', 'chapters'), { recursive: true });
  mkdirSync(path.join(dir, 'chapters'), { recursive: true });
  mkdirSync(path.join(dir, 'reviews'), { recursive: true });
  mkdirSync(path.join(dir, 'canon', 'agent'), { recursive: true });
  writeFileSync(
    path.join(dir, 'book.yml'),
    `book:\n  slug: demo\n  title: 演示\n  platform: generic\n` +
      (targetChapters != null ? `  targetChapters: ${targetChapters}\n` : ''),
  );
  if (canon) writeFileSync(path.join(dir, 'canon', 'agent', canon), 'world: 演示\n');
  writeFileSync(
    path.join(dir, 'state.json'),
    JSON.stringify(
      {
        book: 'demo',
        title: '演示',
        phase: 'drafting',
        volume: 1,
        chapter: 1,
        chapterStatus: 'outlined',
        reviseRounds: 0,
        quality: { last: null, avg10: null, trend: 'flat' },
        updatedAt: null,
        ...state,
      },
      null,
      2,
    ),
  );
  if (outline) writeFileSync(path.join(dir, 'outline', 'chapters', '0001.md'), outline);
  if (chapter) writeFileSync(path.join(dir, 'chapters', '0001-开头.md'), chapter);
  if (review) writeFileSync(path.join(dir, 'reviews', '0001.json'), JSON.stringify(review, null, 2));
  return root;
}

const passReview = (over = {}) => ({
  chapter: 1,
  scores: { continuity: 8, character: 8, pacing: 8, payoff: 8, prose: 8 },
  total: 8,
  pass: true,
  conflicts: [],
  mustFix: [],
  escalate: false,
  reviewedAt: new Date().toISOString(),
  ...over,
});

test('outlined 缺章纲时先要大纲', () => {
  const root = makeRoot();
  assert.equal(computeNext(root, 'demo').action, 'outline');
  rmSync(root, { recursive: true, force: true });
});

test('outlined 有章纲时交给写作', () => {
  const root = makeRoot({ outline: '## 事件\n1. 开场\n' });
  assert.equal(computeNext(root, 'demo').action, 'write');
  rmSync(root, { recursive: true, force: true });
});

test('有章纲和正文时交给审核', () => {
  const root = makeRoot({ outline: '章纲', chapter: BODY });
  assert.equal(computeNext(root, 'demo').action, 'review');
  rmSync(root, { recursive: true, force: true });
});

test('有审校单时交给编排器 apply', () => {
  const root = makeRoot({ outline: '章纲', chapter: BODY, review: passReview(), state: { chapterStatus: 'reviewing' } });
  assert.equal(computeNext(root, 'demo').action, 'apply');
  rmSync(root, { recursive: true, force: true });
});

test('apply 通过后推进到下一章', () => {
  const root = makeRoot({ chapter: BODY, review: passReview(), state: { chapterStatus: 'reviewing' } });
  const { state, result } = applyReview(root, 'demo');
  assert.equal(result.pass, true);
  assert.equal(state.chapter, 2);
  assert.equal(state.chapterStatus, 'outlined');
  assert.equal(state.reviseRounds, 0);
  rmSync(root, { recursive: true, force: true });
});

test('apply 不通过则回到写作', () => {
  const root = makeRoot({
    outline: '章纲',
    chapter: BODY,
    review: passReview({ pass: false, total: 6 }),
    state: { chapterStatus: 'reviewing' },
  });
  const { state, result } = applyReview(root, 'demo');
  assert.equal(result.pass, false);
  assert.equal(state.chapterStatus, 'writing');
  assert.equal(state.reviseRounds, 1);
  // 打回的审校单被归档，下一步应回到写作
  assert.equal(computeNext(root, 'demo').action, 'write');
  rmSync(root, { recursive: true, force: true });
});

test('标记交付后进入待审核', () => {
  const root = makeRoot({ outline: '章纲', chapter: BODY, state: { chapterStatus: 'writing' } });
  assert.equal(computeNext(root, 'demo').action, 'write');
  const state = markWritten(root, 'demo');
  assert.equal(state.chapterStatus, 'reviewing');
  assert.equal(computeNext(root, 'demo').action, 'review');
  rmSync(root, { recursive: true, force: true });
});

test('连续不通过超过 maxRevise 升级', () => {
  const root = makeRoot({
    chapter: BODY,
    review: passReview({ pass: false, total: 6 }),
    state: { chapterStatus: 'reviewing', reviseRounds: 2 },
  });
  const { state, result } = applyReview(root, 'demo');
  assert.equal(result.escalate, true);
  assert.equal(result.escalateReason, 'maxRevise');
  assert.equal(state.chapterStatus, 'escalated');
  rmSync(root, { recursive: true, force: true });
});

test('conflicts 非空即使 pass=true 也不算过', () => {
  const root = makeRoot({
    chapter: BODY,
    review: passReview({ conflicts: [{ kind: 'canon', detail: '年龄冲突' }] }),
    state: { chapterStatus: 'reviewing' },
  });
  const { state, result } = applyReview(root, 'demo');
  assert.equal(result.pass, false);
  assert.equal(state.chapterStatus, 'writing');
  rmSync(root, { recursive: true, force: true });
});

test('上下文到 50% 时暂停', () => {
  const root = makeRoot({ outline: '章纲' });
  assert.equal(computeNext(root, 'demo', { contextPercent: 51 }).action, 'pause');
  rmSync(root, { recursive: true, force: true });
});

test('字数按汉字计，标点不计', () => {
  const root = makeRoot({ chapter: BODY, review: passReview(), state: { chapterStatus: 'reviewing' } });
  // 追加大量标点：汉字数不变，仍应通过
  writeFileSync(path.join(root, 'works', 'demo', 'chapters', '0001-开头.md'), BODY + '，'.repeat(500));
  const { result } = applyReview(root, 'demo');
  assert.equal(result.wordIssue, false);
  rmSync(root, { recursive: true, force: true });
});

// ---------- phase 迁移（#36） ----------

test('没有 canon 骨架时 phase 推导为 ideation', () => {
  const root = makeRoot({ state: { phase: 'drafting' } });
  assert.equal(derivePhase(root, 'demo').phase, 'ideation');
  rmSync(root, { recursive: true, force: true });
});

test('canon 骨架就绪后推导为 outlining', () => {
  const root = makeRoot({ canon: 'world.yml' });
  assert.equal(derivePhase(root, 'demo').phase, 'outlining');
  rmSync(root, { recursive: true, force: true });
});

test('有章纲后推导为 drafting', () => {
  const root = makeRoot({ canon: 'world.yml', outline: '章纲' });
  assert.equal(derivePhase(root, 'demo').phase, 'drafting');
  rmSync(root, { recursive: true, force: true });
});

test('写完 targetChapters 后转 done，下一步 stop 不再催稿', () => {
  const root = makeRoot({
    outline: '章纲',
    chapter: BODY,
    review: passReview(),
    state: { chapterStatus: 'reviewing' },
    targetChapters: 1,
  });
  const { state } = applyReview(root, 'demo');
  assert.equal(state.chapter, 2);
  assert.equal(state.phase, 'done');
  const next = computeNext(root, 'demo');
  assert.equal(next.action, 'stop');
  assert.equal(next.reason.includes('targetChapters=1'), true);
  rmSync(root, { recursive: true, force: true });
});

test('done 是终态：缺章纲也不会被推回 outline', () => {
  const root = makeRoot({ state: { phase: 'done' } });
  assert.equal(derivePhase(root, 'demo').phase, 'done');
  assert.equal(computeNext(root, 'demo').action, 'stop');
  rmSync(root, { recursive: true, force: true });
});

test('超过 run.maxChapters 推导为 paused 并暂停', () => {
  const root = makeRoot({ maxChapters: 1, state: { chapter: 2 } });
  assert.equal(derivePhase(root, 'demo').phase, 'paused');
  assert.equal(computeNext(root, 'demo').action, 'pause');
  rmSync(root, { recursive: true, force: true });
});

test('apply 通过后同步 phase（ideation → outlining）', () => {
  const root = makeRoot({
    canon: 'world.yml',
    chapter: BODY,
    review: passReview(),
    state: { chapterStatus: 'reviewing', phase: 'ideation' },
  });
  const { state } = applyReview(root, 'demo');
  assert.equal(state.phase, 'outlining');
  // 大纲补上第 2 章章纲后，sync 把 phase 推到 drafting
  writeFileSync(path.join(root, 'works', 'demo', 'outline', 'chapters', '0002.md'), '章纲');
  assert.equal(syncPhase(root, 'demo').after, 'drafting');
  rmSync(root, { recursive: true, force: true });
});

test('--sync 把推导结果写回 state.json', () => {
  const root = makeRoot({ canon: 'world.yml', outline: '章纲', state: { phase: 'ideation' } });
  const r = syncPhase(root, 'demo');
  assert.equal(r.before, 'ideation');
  assert.equal(r.after, 'drafting');
  assert.equal(r.changed, true);
  assert.equal(readState(root, 'demo').phase, 'drafting');
  const again = syncPhase(root, 'demo');
  assert.equal(again.changed, false);
  rmSync(root, { recursive: true, force: true });
});

test('sync --force 可把 done 重算回 drafting', () => {
  const root = makeRoot({ canon: 'world.yml', outline: '章纲', state: { phase: 'done' } });
  assert.equal(syncPhase(root, 'demo').after, 'done');
  assert.equal(syncPhase(root, 'demo', { force: true }).after, 'drafting');
  rmSync(root, { recursive: true, force: true });
});
