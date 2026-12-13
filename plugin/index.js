// dsh-novel Host 工具：把仓库内工具（编排器 / 阅读 / 检索）暴露给模型。
//
// 刻意做成**薄适配层**：状态机、切块、召回全部复用 .agent/tools/ 的实现，
// 插件里只做「参数整形 + 文本渲染」，避免出现第二套规则（根 AGENTS.md §6 单一事实源）。
import path from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 工具实现固定在插件所在的仓库里（plugin/ 的上一级）
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const TOOLS_DIR = path.join(REPO_ROOT, '.agent', 'tools');

// ctx.tools 必须先声明再用（cordis 的 inject 是硬依赖声明）；
// webServer 用 ctx.get 取，缺它的 profile 里工具照常可用。
export const inject = ['tools'];

// 面板（Client 半）读数据的只读 HTTP 入口，落在 webServer 上；
// 面板与阅读器都走这一条，避免两套数据整形（ADR-0019）。
// 带 v1：形状变了再加 v2，不悄悄改语义。三条**精确**路由而不是一条前缀路由：
// 路径少一层匹配歧义（最长前缀 / 尾斜杠），排查时一眼能看出路由在不在。
const API_BASE = '/api/novel/v1';
const API_ROUTES = [
  ['index', `${API_BASE}/`],
  ['library', `${API_BASE}/library`],
  ['chapter', `${API_BASE}/chapter`],
  ['proposal', `${API_BASE}/proposal`],
];

const pad = (n) => String(n).padStart(4, '0');
const text = (value) => [{ type: 'text', text: String(value) }];
const textOutput = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render: (_args, value) => text(value?.text ?? ''),
};

let cache = null;
async function tools() {
  if (cache) return cache;
  const load = (file) => import(pathToFileURL(path.join(TOOLS_DIR, file)).href);
  cache = {
    orchestrate: await load('orchestrate.mjs'),
    library: await load('library.mjs'),
    search: await load('search.mjs'),
  };
  return cache;
}

function describeNext(next) {
  const head = `[${next.book}] 第 ${next.chapter} 章 · ${next.status} · ${next.phase}`;
  const tail = {
    outline: `→ 大纲：${next.reason ?? '写章纲'}`,
    write: `→ 写作：按 ${next.outline ?? '章纲'} 写正文`,
    review: `→ 审核：审 ${next.file ?? `chapters/${pad(next.chapter)}-*.md`}`,
    apply: `→ 编排器：应用 ${next.review}`,
    pause: `⏸ 暂停：${next.reason}`,
    stop: `⛔ 停止：${next.reason}`,
  }[next.action];
  return `${head}\n${tail ?? `? ${JSON.stringify(next)}`}`;
}

function readChapter(root, book, chapter) {
  const dir = path.join(root, 'works', book, 'chapters');
  if (!existsSync(dir)) return null;
  const file = readdirSync(dir).find((f) => f.startsWith(`${pad(chapter)}-`) && f.endsWith('.md'));
  return file ? path.join(dir, file) : null;
}

function reviewSummary(root, book, chapter) {
  const file = path.join(root, 'works', book, 'reviews', `${pad(chapter)}.json`);
  if (!existsSync(file)) return null;
  try {
    const rv = JSON.parse(readFileSync(file, 'utf8'));
    return { total: rv.total, pass: rv.pass, conflicts: rv.conflicts?.length ?? 0, mustFix: rv.mustFix ?? [] };
  } catch {
    return null;
  }
}

// 工具和 /novel 命令共用这几段渲染：命令不重复实现状态机（#41）。
async function nextText(root, book, contextPercent = null) {
  const { orchestrate } = await tools();
  return describeNext(orchestrate.computeNext(root, book, { contextPercent }));
}

async function readText(root, book, chapterArg, maxChars = 6000) {
  const { orchestrate } = await tools();
  const state = orchestrate.readState(root, book);
  const chapter = Number(chapterArg ?? state.chapter);
  const file = readChapter(root, book, chapter);
  if (!file) return `第 ${chapter} 章没有正文（chapters/${pad(chapter)}-*.md）`;

  const raw = readFileSync(file, 'utf8');
  const body = raw.length > maxChars ? `${raw.slice(0, maxChars)}\n…（已截断，共 ${raw.length} 字）` : raw;
  const rv = reviewSummary(root, book, chapter);
  const head = `第 ${chapter} 章 · ${path.relative(root, file).split(path.sep).join('/')}\n`;
  const tail = rv
    ? `\n\n审校单：${rv.pass ? '通过' : '未通过'} · 总分 ${rv.total} · 冲突 ${rv.conflicts} · mustFix ${rv.mustFix.length} 条`
    : '\n\n审校单：无';
  return head + body + tail;
}

async function applyText(root, book, dryRun = false) {
  const { orchestrate } = await tools();
  const { state, result } = orchestrate.applyReview(root, book, { dryRun });
  const verdict = result.escalate
    ? `升级给人（${result.escalateReason}）`
    : result.pass
      ? '通过'
      : '打回写作';
  return (
    `第 ${state.chapter} 章 · ${verdict} · 汉字 ${result.words}` +
    (result.wordIssue ? '（字数越界）' : '') +
    `\n→ 现在：${state.chapter} 章 · ${state.chapterStatus} · phase ${state.phase} · 改稿轮 ${state.reviseRounds}` +
    (dryRun ? '\n（dryRun，未写盘）' : '')
  );
}

function shelfBooks(root) {
  return tools().then(({ library }) => library.buildLibrary(root, { withContent: false }).books);
}

// 命令里 book 可省略的前提是「只有一本」，不替人猜。
async function resolveBook(root, slug) {
  const books = (await shelfBooks(root)).map((b) => b.slug);
  if (!books.length) throw new Error('works/ 下还没有作品');
  if (slug) {
    if (!books.includes(slug)) throw new Error(`没有作品 ${slug}（有：${books.join(' / ')}）`);
    return slug;
  }
  if (books.length === 1) return books[0];
  throw new Error(`有 ${books.length} 本，请写明 book：${books.join(' / ')}`);
}

async function statusText(root) {
  const books = await shelfBooks(root);
  if (!books.length) return 'works/ 下还没有作品。新建：npm run new-book -- --slug <slug> --title <书名>';
  const lines = [];
  for (const b of books) {
    const pending = b.proposals.filter((p) => p.status === 'proposed').length;
    lines.push(
      `[${b.slug}] ${b.title} · phase ${b.phase} · 第 ${b.chapter} 章（${b.chapterStatus}）· ${b.chapters.length} 章正文` +
        (pending ? ` · 待审批提案 ${pending}` : ''),
    );
  }
  return lines.join('\n');
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

// 面板要的是「书架 + 目录 + 提案箱」，不需要正文全文；正文按章另取。
async function shelf(root) {
  const { buildLibrary } = (await tools()).library;
  const lib = buildLibrary(root, { withContent: false });
  return { generatedAt: lib.generatedAt, books: lib.books };
}

async function chapterPayload(root, book, chapter) {
  const file = readChapter(root, book, chapter);
  if (!file) return null;
  const raw = readFileSync(file, 'utf8');
  const lines = raw.split(/\r?\n/);
  const headIdx = lines.findIndex((l) => l.trim().startsWith('#'));
  let title = path.basename(file).replace(/^\d{4}-/, '').replace(/\.md$/, '');
  let body = raw;
  if (headIdx >= 0) {
    const hm = /^#+\s*(?:第\s*\d+\s*章[　\s]*)?(.*)$/.exec(lines[headIdx].trim());
    if (hm && hm[1].trim()) title = hm[1].trim();
    body = lines.slice(headIdx + 1).join('\n').replace(/^\s*\n/, '');
  }
  return { n: chapter, title, file: path.relative(root, file).split(path.sep).join('/'), content: body, review: reviewSummary(root, book, chapter) };
}

// 只接受本机回环访问：这些路由读的是作品正文，不走 DSH 的登录态，
// 所以要自己挡住隧道/反代过来的请求（隧道会把 Host 换成公网域名）。
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function isLoopback(request) {
  // 真实 HTTP 请求一定有 Host；构造成 Request 对象时（测试）退回 URL 的 host。
  const raw = String(request.headers.get('host') ?? new URL(request.url).host ?? '').toLowerCase();
  const hostname = raw.startsWith('[') ? raw.slice(0, raw.indexOf(']') + 1) : raw.split(':')[0];
  if (!LOOPBACK_HOSTS.has(hostname)) return false;
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).hostname.toLowerCase();
      if (!LOOPBACK_HOSTS.has(originHost)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function handleApi(root, name, request) {
  const url = new URL(request.url);
  const params = url.searchParams;
  if (!isLoopback(request)) return json({ error: '只接受本机访问' }, 403);

  if (request.method === 'GET' && name === 'index') {
    const { books } = await shelf(root);
    return json({ ok: true, books: books.length, base: API_BASE });
  }

  if (request.method === 'GET' && name === 'library') {
    return json(await shelf(root));
  }

  if (request.method === 'GET' && name === 'chapter') {
    const book = params.get('book');
    const n = Number(params.get('n'));
    if (!book || !Number.isInteger(n) || n < 1) return json({ error: '需要 book 与正整数 n' }, 400);
    const payload = await chapterPayload(root, book, n);
    if (!payload) return json({ error: `works/${book} 没有第 ${n} 章正文` }, 404);
    return json(payload);
  }

  if (request.method === 'POST' && name === 'proposal') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: '请求体不是 JSON' }, 400);
    }
    const { setProposalStatus } = (await tools()).library;
    const result = setProposalStatus(root, String(body?.book ?? ''), String(body?.id ?? ''), String(body?.status ?? ''));
    return json(result, result.ok ? 200 : 400);
  }

  return json({ error: `未知路由 ${url.pathname}`, routes: API_ROUTES.map((r) => r[1]) }, 404);
}

export function apply(ctx, config = {}) {
  // 默认用插件所在的仓库根（plugin/ 的上一级）：进程工作目录是 DSH 的目录，
  // 拿它当作品根只会找不到 works/。作品在别处时用 config.root 指过去。
  const root = config.root ?? REPO_ROOT;

  // 注册即资源：disposers 同时由返回的清理函数与 fiber effect 负责。
  // 只靠返回的清理在 HMR 重载时会漏，漏掉的 webServer 路由会让下一次激活
  // 撞上“duplicate prefix route”，所以这里再挂一份 ctx.effect。
  const disposers = [
    ctx.tools.register({
      name: 'novel_next',
      description:
        '读作品的 state/章纲/正文/审校单，算出下一步该谁做什么（大纲 / 写作 / 审核 / 编排器），或停止（完结、升级给人、超出运行预算）。只读，不改任何文件。',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: '作品 slug，即 works/<book> 的目录名' },
          contextPercent: {
            type: 'number',
            description: '当前上下文占用百分比；达到 book.yml 的 run.maxContextPercent 时返回暂停',
          },
        },
        required: ['book'],
      },
      output: textOutput,
      async execute(args) {
        const contextPercent = typeof args.contextPercent === 'number' ? args.contextPercent : null;
        return { text: await nextText(root, String(args.book), contextPercent) };
      },
    }),

    ctx.tools.register({
      name: 'novel_read',
      description:
        '读一章正文（含审校单摘要）。默认返回全文，超过 maxChars 时截断并在结果里标出总字数与截断点。只读。',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: '作品 slug' },
          chapter: { type: 'integer', minimum: 1, description: '章号；省略则读 state.json 的当前章' },
          maxChars: { type: 'integer', minimum: 200, description: '正文最多返回多少字，默认 6000' },
        },
        required: ['book'],
      },
      output: textOutput,
      async execute(args) {
        return { text: await readText(root, String(args.book), args.chapter, Number(args.maxChars ?? 6000)) };
      },
    }),

    ctx.tools.register({
      name: 'novel_search',
      description:
        '在作品里检索：结构化精确命中（人物 / 伏笔 / 第 N 章，带文件:行号）+ 向量语义召回 + 词法兜底。任何一路不可用会自动降级，不影响返回结果。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '要查的内容，例如「陈默想要什么」「F-001 收了吗」「第 3 章的钩子」' },
          book: { type: 'string', description: '限定作品 slug；省略则检索全部作品' },
          mode: { type: 'string', enum: ['hybrid', 'lexical', 'vector'], description: '默认 hybrid' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '返回条数，默认 8' },
        },
        required: ['query'],
      },
      output: textOutput,
      async execute(args) {
        const { search } = await tools();
        const report = await search.searchWithMeta(root, String(args.query), {
          book: args.book ? String(args.book) : undefined,
          mode: args.mode ? String(args.mode) : 'hybrid',
          limit: Number(args.limit ?? 8),
        });
        if (!report.hits.length) return { text: `没有命中。${report.degraded.join('；')}` };
        const lines = report.hits.map((h) => {
          const where = h.line ? `${h.file}:${h.line}` : `${h.file} ¶${h.paragraph}`;
          const tag = h.type ? `${h.kind}/${h.type}` : h.kind;
          return `${h.score.toFixed(2)}  ${tag}  ${where}  ${h.snippet}`;
        });
        const note = report.degraded.length ? `\n\n降级：${report.degraded.join('；')}` : '';
        return { text: `${lines.join('\n')}\n\n${report.hits.length} 条 · ${report.mode} · ${report.tookMs}ms${note}` };
      },
    }),

    ctx.tools.register({
      name: 'novel_apply',
      description:
        '应用当前章的审校单：通过则章号 +1 并按磁盘重算 phase，不通过则回到写作并累加改稿轮数，超过 review.maxRevise 则标 escalated。会写 state.json；dryRun 时只算不写。',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: '作品 slug' },
          dryRun: { type: 'boolean', description: 'true = 只试算，不写 state.json' },
        },
        required: ['book'],
      },
      output: textOutput,
      async execute(args) {
        return { text: await applyText(root, String(args.book), Boolean(args.dryRun)) };
      },
    }),
  ];

  const flush = () => {
    for (const dispose of disposers.splice(0)) dispose();
  };
  if (typeof ctx.effect === 'function') ctx.effect(() => flush);

  // webServer 是可选依赖：没有它的 profile 里工具照常可用，只是没有面板数据入口
  const webServer = ctx.get ? ctx.get('webServer') : undefined;
  if (webServer) {
    for (const [name, routePath] of API_ROUTES) {
      disposers.push(
        webServer.register({
          kind: 'exact',
          path: routePath,
          // 面板的 fetch 带不上 DSH 的登录凭据（这台部署里 auth:'required' 对浏览器
          // 侧一律 404），所以路由本身不设登录态，改由 isLoopback 挡住非本机来源。
          auth: 'anonymous',
          resource: (request) => handleApi(root, name, request),
        }),
      );
    }
  }

  // /novel 命令族：给人用的入口，底层调的是同一套编排器与渲染，不另写状态机。
  const commands = ctx.get ? ctx.get('commands') : undefined;
  if (commands) {
    disposers.push(commands.register(novelCommand(root)));
  }

  return flush;
}

const NOVEL_USAGE =
  '用法：/novel status ｜ /novel next [book] ｜ /novel read <book> [章] [字数上限] ｜ /novel apply <book> [--dry]';

function novelCommand(root) {
  return {
    name: 'novel',
    description: '看作品进度、下一步该谁做、读一章、应用审校单（只调编排器，不重复实现状态机）',
    input: { hint: 'status | next [book] | read <book> [章] | apply <book> [--dry]' },
    async handler(invocation) {
      const raw = String(invocation?.rawInput ?? '').trim();
      const argv = raw.replace(/^\/?novel\b/, '').trim().split(/\s+/).filter(Boolean);
      const sub = (argv.shift() ?? 'status').toLowerCase();
      const dry = argv.includes('--dry');
      const rest = argv.filter((a) => a !== '--dry');

      try {
        switch (sub) {
          case 'status':
            return { kind: 'success', text: await statusText(root) };
          case 'next': {
            const book = await resolveBook(root, rest[0]);
            return { kind: 'success', text: await nextText(root, book) };
          }
          case 'read': {
            if (!rest.length) return { kind: 'error', text: `read 需要 book。${NOVEL_USAGE}` };
            const book = await resolveBook(root, rest[0]);
            const chapter = rest[1] === undefined ? undefined : Number(rest[1]);
            if (chapter !== undefined && (!Number.isInteger(chapter) || chapter < 1)) {
              return { kind: 'error', text: `章号要是正整数。${NOVEL_USAGE}` };
            }
            const maxChars = rest[2] === undefined ? 6000 : Number(rest[2]);
            return { kind: 'success', text: await readText(root, book, chapter, Number.isFinite(maxChars) ? maxChars : 6000) };
          }
          case 'apply': {
            if (!rest.length) return { kind: 'error', text: `apply 需要 book。${NOVEL_USAGE}` };
            const book = await resolveBook(root, rest[0]);
            return { kind: 'success', text: await applyText(root, book, dry) };
          }
          default:
            return { kind: 'error', text: `不认识的子命令 ${sub}。${NOVEL_USAGE}` };
        }
      } catch (error) {
        return { kind: 'error', text: String(error?.message ?? error) };
      }
    },
  };
}
