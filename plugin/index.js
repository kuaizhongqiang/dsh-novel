// dsh-novel Host 工具：把仓库内工具（编排器 / 阅读 / 检索）暴露给模型。
//
// 刻意做成**薄适配层**：状态机、切块、召回全部复用 .agent/tools/ 的实现，
// 插件里只做「参数整形 + 文本渲染」，避免出现第二套规则（根 AGENTS.md §6 单一事实源）。
import path from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 工具实现固定在插件所在的仓库里（plugin/ 的上一级）
const TOOLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.agent', 'tools');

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

export function apply(ctx, config = {}) {
  const root = config.root ?? process.cwd();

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
        const { orchestrate } = await tools();
        const next = orchestrate.computeNext(root, String(args.book), {
          contextPercent: typeof args.contextPercent === 'number' ? args.contextPercent : null,
        });
        return { text: describeNext(next) };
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
        const { orchestrate } = await tools();
        const state = orchestrate.readState(root, String(args.book));
        const chapter = Number(args.chapter ?? state.chapter);
        const file = readChapter(root, String(args.book), chapter);
        if (!file) return { text: `第 ${chapter} 章没有正文（chapters/${pad(chapter)}-*.md）` };

        const raw = readFileSync(file, 'utf8');
        const limit = Number(args.maxChars ?? 6000);
        const body = raw.length > limit ? `${raw.slice(0, limit)}\n…（已截断，共 ${raw.length} 字）` : raw;
        const rv = reviewSummary(root, String(args.book), chapter);
        const head = `第 ${chapter} 章 · ${path.relative(root, file).split(path.sep).join('/')}\n`;
        const tail = rv
          ? `\n\n审校单：${rv.pass ? '通过' : '未通过'} · 总分 ${rv.total} · 冲突 ${rv.conflicts} · mustFix ${rv.mustFix.length} 条`
          : '\n\n审校单：无';
        return { text: head + body + tail };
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
        const { orchestrate } = await tools();
        const { state, result } = orchestrate.applyReview(root, String(args.book), {
          dryRun: Boolean(args.dryRun),
        });
        const verdict = result.escalate
          ? `升级给人（${result.escalateReason}）`
          : result.pass
            ? '通过'
            : '打回写作';
        return {
          text:
            `第 ${state.chapter} 章 · ${verdict} · 汉字 ${result.words}` +
            (result.wordIssue ? '（字数越界）' : '') +
            `\n→ 现在：${state.chapter} 章 · ${state.chapterStatus} · phase ${state.phase} · 改稿轮 ${state.reviseRounds}` +
            (args.dryRun ? '\n（dryRun，未写盘）' : ''),
        };
      },
    }),
  ];

  return () => {
    for (const dispose of disposers) dispose();
  };
}
