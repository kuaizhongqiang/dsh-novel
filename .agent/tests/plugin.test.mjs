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
  for (const sub of ['chapters', 'outline/chapters', 'reviews', 'canon/agent', 'canon/human', 'canon/proposals']) {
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
  writeFileSync(
    path.join(dir, 'canon', 'proposals', 'P-20260101-01-改设定.md'),
    '---\nid: P-20260101-01\nstatus: proposed\ncreated: "2026-01-01"\naffects: canon/agent/world.yml\n---\n\n## 改什么\n\n改一条规则。\n',
  );
  writeFileSync(path.join(dir, 'canon', 'proposals', 'README.md'), '# 提案\n');
  return root;
}

function mount(root) {
  const registered = new Map();
  const routes = new Map();
  const effects = [];
  const commands = new Map();
  const ctx = {
    effect(execute) {
      const dispose = execute();
      effects.push(dispose);
      return () => dispose?.();
    },
    tools: {
      register(def) {
        registered.set(def.name, def);
        return () => registered.delete(def.name);
      },
    },
    get(name) {
      if (name === 'commands') {
        return {
          register(definition) {
            commands.set(definition.name, definition);
            return () => commands.delete(definition.name);
          },
        };
      }
      if (name !== 'webServer') return undefined;
      return {
        register(route) {
          routes.set(route.path, route);
          return () => routes.delete(route.path);
        },
      };
    },
  };
  const dispose = apply(ctx, { root });
  return { registered, routes, effects, commands, dispose };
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

// --- 面板数据入口（/api/novel/v1/）---

function api(routes, path, init) {
  const route = routes.get(path.split('?')[0]);
  assert.ok(route, `没有注册路由 ${path}`);
  const request = new Request(`http://127.0.0.1:51531${path}`, init);
  return route.resource(request);
}

test('注册四条精确只读路由（匿名 + 插件自校验本机来源）', () => {
  const root = makeBook();
  const { routes, dispose } = mount(root);
  assert.deepEqual(
    [...routes.keys()],
    ['/api/novel/v1/', '/api/novel/v1/library', '/api/novel/v1/chapter', '/api/novel/v1/proposal'],
  );
  for (const route of routes.values()) {
    assert.equal(route.kind, 'exact');
    assert.equal(route.auth, 'anonymous');
  }
  dispose();
  assert.equal(routes.size, 0);
  rmSync(root, { recursive: true, force: true });
});

test('只接受本机回环请求：非 loopback 的 Host / Origin 一律 403', async () => {
  const root = makeBook();
  const { routes } = mount(root);
  const route = routes.get('/api/novel/v1/library');
  // 隧道 / 反代会把 Host 换成公网域名
  const tunneled = await route.resource(new Request('http://novel.example.com/api/novel/v1/library'));
  assert.equal(tunneled.status, 403);
  assert.match((await tunneled.json()).error, /只接受本机访问/);
  // 本机 Host 但跨站 Origin（CSRF）
  const crossSite = await route.resource(
    new Request('http://127.0.0.1:51531/api/novel/v1/library', { headers: { origin: 'https://evil.example' } }),
  );
  assert.equal(crossSite.status, 403);
  // localhost 也算本机
  const ok = await route.resource(new Request('http://localhost:51531/api/novel/v1/library'));
  assert.equal(ok.status, 200);
  rmSync(root, { recursive: true, force: true });
});

test('清理挂在 ctx.effect 上：HMR 重载不会漏掉路由（否则第二次激活撞 duplicate）', () => {
  const root = makeBook();
  const { registered, routes, effects } = mount(root);
  assert.equal(effects.length, 1, '应该注册一个 fiber effect');
  for (const cleanup of effects) cleanup?.();
  assert.equal(registered.size, 0);
  assert.equal(routes.size, 0);
  rmSync(root, { recursive: true, force: true });
});

test('/library 给书架：带提案箱、不带正文全文', async () => {
  const root = makeBook();
  const { routes } = mount(root);
  const res = await api(routes, '/api/novel/v1/library');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.books.length, 1);
  const book = data.books[0];
  assert.equal(book.slug, 'demo');
  assert.equal(book.chapters[0].n, 1);
  assert.equal(book.chapters[0].content, undefined, '书架不该带正文全文');
  assert.deepEqual(
    book.proposals.map((p) => [p.id, p.status, p.title]),
    [['P-20260101-01', 'proposed', '改设定']],
  );
  rmSync(root, { recursive: true, force: true });
});

test('/chapter 取一章正文与审校摘要', async () => {
  const root = makeBook();
  const { routes } = mount(root);
  const res = await api(routes, '/api/novel/v1/chapter?book=demo&n=1');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.title, '回声');
  assert.match(data.content, /陈默听见轨道回声/);
  assert.equal(data.review.pass, true);
  assert.equal(data.review.total, 8);
  rmSync(root, { recursive: true, force: true });
});

test('/chapter 缺章或参数非法时明确报错', async () => {
  const root = makeBook();
  const { routes } = mount(root);
  const missing = await api(routes, '/api/novel/v1/chapter?book=demo&n=9');
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error, /没有第 9 章/);
  const bad = await api(routes, '/api/novel/v1/chapter?book=demo');
  assert.equal(bad.status, 400);
  // 未知路径不注册路由，由 webServer 直接 404（不会落到我们的处理器）
  assert.equal(routes.get('/api/novel/v1/nope'), undefined);
  rmSync(root, { recursive: true, force: true });
});

test('/proposal 只改 front matter 的 status，其余字节原样', async () => {
  const root = makeBook();
  const { routes } = mount(root);
  const res = await api(routes, '/api/novel/v1/proposal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ book: 'demo', id: 'P-20260101-01', status: 'approved' }),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, id: 'P-20260101-01', status: 'approved', file: 'canon/proposals/P-20260101-01-改设定.md' });
  const raw = (await import('node:fs')).readFileSync(
    path.join(root, 'works', 'demo', 'canon', 'proposals', 'P-20260101-01-改设定.md'),
    'utf8',
  );
  assert.match(raw, /^status: approved$/m);
  assert.match(raw, /## 改什么\n\n改一条规则。/);

  const bad = await api(routes, '/api/novel/v1/proposal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ book: 'demo', id: 'P-20260101-01', status: '乱写' }),
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).ok, false);
  rmSync(root, { recursive: true, force: true });
});

// --- /novel 命令族 ---

function run(commands, rawInput) {
  const command = commands.get('novel');
  assert.ok(command, '没有注册 /novel 命令');
  return command.handler({ rawInput, agent: { id: 's1' }, attachments: [], signal: new AbortController().signal });
}

test('/novel 注册为一条人类命令，带用法提示', () => {
  const root = makeBook();
  const { commands, dispose } = mount(root);
  const command = commands.get('novel');
  assert.equal(command.name, 'novel');
  assert.ok(command.description.length > 10);
  assert.match(command.input.hint, /status/);
  assert.match(command.input.hint, /apply/);
  dispose();
  assert.equal(commands.size, 0);
  rmSync(root, { recursive: true, force: true });
});

test('/novel status 列出作品与进度', async () => {
  const root = makeBook();
  const { commands } = mount(root);
  const out = await run(commands, 'status');
  assert.equal(out.kind, 'success');
  assert.match(out.text, /\[demo\]/);
  assert.match(out.text, /phase drafting/);
  assert.match(out.text, /待审批提案 1/);
  rmSync(root, { recursive: true, force: true });
});

test('/novel next 复用编排器，缺 book 时只有一本书就自动选它', async () => {
  const root = makeBook();
  const { commands } = mount(root);
  const out = await run(commands, 'next');
  assert.equal(out.kind, 'success');
  assert.match(out.text, /编排器/);
  assert.match(out.text, /demo/);
  rmSync(root, { recursive: true, force: true });
});

test('/novel read 读一章并带审校摘要', async () => {
  const root = makeBook();
  const { commands } = mount(root);
  const out = await run(commands, 'read demo 1 200');
  assert.equal(out.kind, 'success');
  assert.match(out.text, /第 1 章/);
  assert.match(out.text, /已截断/);
  assert.match(out.text, /审校单：通过/);
  const bad = await run(commands, 'read demo x');
  assert.equal(bad.kind, 'error');
  assert.match(bad.text, /正整数/);
  const noArg = await run(commands, 'read');
  assert.equal(noArg.kind, 'error');
  rmSync(root, { recursive: true, force: true });
});

test('/novel apply --dry 只试算，不推进 state', async () => {
  const root = makeBook();
  const { commands } = mount(root);
  const out = await run(commands, 'apply demo --dry');
  assert.equal(out.kind, 'success');
  assert.match(out.text, /dryRun/);
  const state = JSON.parse((await import('node:fs')).readFileSync(path.join(root, 'works', 'demo', 'state.json'), 'utf8'));
  assert.equal(state.chapter, 1);
  rmSync(root, { recursive: true, force: true });
});

test('/novel 未知子命令给出用法，不抛错', async () => {
  const root = makeBook();
  const { commands } = mount(root);
  const out = await run(commands, 'publish');
  assert.equal(out.kind, 'error');
  assert.match(out.text, /用法/);
  rmSync(root, { recursive: true, force: true });
});
