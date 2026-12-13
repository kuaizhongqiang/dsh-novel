import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeNext, applyReview, markWritten } from '../tools/orchestrate.mjs';

const CONFIG_DEFAULTS = `chapter:
  minWords: 10
  maxWords: 10000
review:
  threshold: 7.5
  maxRevise: 2
  hardConflict: true
run:
  maxChapters: 100
  maxContextPercent: 50
`;

const BODY = '这是一段足够长的正文内容，用于测试编排器流程。';

function makeRoot({ state = {}, chapter, outline, review } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-novel-'));
  mkdirSync(path.join(root, 'config', 'platforms'), { recursive: true });
  writeFileSync(path.join(root, 'config', 'defaults.yml'), CONFIG_DEFAULTS);
  writeFileSync(path.join(root, 'config', 'platforms', 'generic.yml'), 'name: generic\n');

  const dir = path.join(root, 'works', 'demo');
  mkdirSync(path.join(dir, 'outline', 'chapters'), { recursive: true });
  mkdirSync(path.join(dir, 'chapters'), { recursive: true });
  mkdirSync(path.join(dir, 'reviews'), { recursive: true });
  writeFileSync(path.join(dir, 'book.yml'), 'book:\n  slug: demo\n  title: 演示\n  platform: generic\n');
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
