import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// reader/app.js 是给浏览器写的普通脚本（IIFE，没有 import/export）。
// 这里用最小的 document/location/fetch 桩把它跑起来，验证「先 Host 按需读，取不到再退 data.js」。
const READER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'reader', 'app.js');

const SHELF = {
  generatedAt: '2026-12-13T00:00:00.000Z',
  books: [
    {
      slug: 'demo',
      title: '演示',
      platform: 'generic',
      phase: 'drafting',
      chapter: 1,
      oneLiner: '一句话',
      chapters: [{ n: 1, title: '回声', status: 'passed', score: 8, words: 800 }],
      characters: [],
      threads: [],
      proposals: [],
      style: { tags: [] },
    },
  ],
};

function installGlobals({ protocol, library, fetchImpl }) {
  const nodes = {
    app: { innerHTML: '', querySelectorAll: () => [] },
    crumb: { textContent: '' },
    theme: null,
  };
  const listeners = {};
  const calls = [];

  globalThis.document = {
    getElementById: (id) => nodes[id] ?? null,
    documentElement: { dataset: {} },
    addEventListener: () => {},
    title: '',
  };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  globalThis.addEventListener = (type, fn) => {
    (listeners[type] ??= []).push(fn);
  };
  globalThis.location = { protocol, hash: '#/' };
  globalThis.window = globalThis;
  globalThis.DSH_NOVEL_LIBRARY = library;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return fetchImpl(url);
  };

  return { nodes, listeners, calls };
}

test('http 下优先用 Host 的书架，并按章取正文', async () => {
  const { nodes, listeners, calls } = installGlobals({
    protocol: 'http:',
    library: undefined,
    async fetchImpl(url) {
      if (url.endsWith('/library')) return new Response(JSON.stringify(SHELF), { status: 200 });
      if (url.includes('/chapter')) {
        return new Response(JSON.stringify({ n: 1, title: '回声', content: '正文内容。', review: { pass: true, total: 8 } }), {
          status: 200,
        });
      }
      return new Response('not found', { status: 404 });
    },
  });

  await import(`${pathToFileURL(READER).href}?case=host`);
  await globalThis.__novelReaderReady;

  assert.match(nodes.app.innerHTML, /书架/);
  assert.match(nodes.app.innerHTML, /Host 按需读取/);
  assert.ok(calls.some((c) => c.url.endsWith('/api/novel/v1/library')));

  // 点开一章：目录里没有正文，取正文要发一次 /chapter
  globalThis.location.hash = '#/read/demo/1';
  await listeners.hashchange.at(-1)();
  assert.match(nodes.app.innerHTML, /正文内容。/);
  assert.match(nodes.app.innerHTML, /审校 通过/);
  assert.ok(calls.some((c) => c.url.includes('/api/novel/v1/chapter?book=demo&n=1')));
});

test('file:// 或 Host 不可用时退回 data.js', async () => {
  const { nodes, calls } = installGlobals({
    protocol: 'file:',
    library: {
      ...SHELF,
      books: [{ ...SHELF.books[0], chapters: [{ n: 1, title: '回声', status: 'passed', score: 8, words: 800, content: '静态正文。' }] }],
    },
    async fetchImpl() {
      return new Response('nope', { status: 404 });
    },
  });

  await import(`${pathToFileURL(READER).href}?case=file`);
  await globalThis.__novelReaderReady;

  assert.match(nodes.app.innerHTML, /data\.js（静态兜底）/);
  assert.equal(calls.length, 0, 'file:// 下不该发网络请求');
});

test('Host 书架取不到时退回 data.js（同源 404 的情形）', async () => {
  const { nodes } = installGlobals({
    protocol: 'http:',
    library: SHELF,
    async fetchImpl() {
      return new Response('not found', { status: 404 });
    },
  });

  await import(`${pathToFileURL(READER).href}?case=fallback`);
  await globalThis.__novelReaderReady;

  assert.match(nodes.app.innerHTML, /data\.js（静态兜底）/);
});
