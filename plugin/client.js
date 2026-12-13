// dsh-novel Client 半：一个主面板（书架 / 目录 / 正文 / 审校角标 / 提案箱）
// 加一个侧栏脚部入口。数据全部来自 Host 侧的只读 HTTP 入口 /api/novel/，
// 面板自己不读盘、不猜状态（状态机与数据整形都在 .agent/tools/）。
//
// 约定：只注册 slot，不碰 DOM、不引 Harness Client 包；颜色只用 --dsw-alias-* token。
window.__ModuleLoader__.load({
  id: '@local/dsh-novel-tools',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useState } = React;

    const API = '/api/novel/v1';
    const PANEL_KEY = 'novel';

    const T = {
      panel: '书架',
      books: '作品',
      chapters: '目录',
      proposals: '提案箱',
      loadFailed: '读不到作品数据',
      retry: '重试',
      empty: '还没有作品',
      emptyHint: '在仓库里跑 npm run new-book -- --slug <slug> --title <书名>',
      pickChapter: '从左边选一章',
      noChapters: '这一本还没有正文',
      noProposals: '没有提案',
      apply: '批准',
      reject: '驳回',
      back: '返回对话',
      words: '字',
      phase: '阶段',
      current: '当前',
      review: '审校',
      pass: '通过',
      fail: '未过',
      mustFix: '必须修',
      busy: '处理中…',
      saved: '已更新',
    };

    const PHASE = { drafting: '写作中', outlining: '大纲', done: '已完结', paused: '暂停' };
    const STATUS = {
      proposed: { label: '待审批', tone: 'warn' },
      approved: { label: '已批准', tone: 'ok' },
      rejected: { label: '已驳回', tone: 'muted' },
      applied: { label: '已应用', tone: 'muted' },
      passed: { label: '已通过', tone: 'ok' },
      rejected_chapter: { label: '未通过', tone: 'bad' },
      reviewing: { label: '待审', tone: 'warn' },
      outlined: { label: '待写', tone: 'muted' },
    };
    const TONE = {
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      bad: 'var(--dsw-alias-state-error-primary)',
      muted: 'var(--dsw-alias-label-secondary)',
    };

    async function api(path, init) {
      const url = `${API}${path}`;
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        ...init,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`${url} → ${body?.error ?? `${res.status} ${res.statusText}`}`);
      return body;
    }

    function chipStyle(tone) {
      return {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '1px 6px',
        borderRadius: 6,
        fontSize: 11,
        lineHeight: '16px',
        color: TONE[tone] ?? TONE.muted,
        border: `1px solid ${TONE[tone] ?? TONE.muted}`,
        whiteSpace: 'nowrap',
      };
    }

    function Chip({ tone, children }) {
      return h('span', { style: chipStyle(tone) }, children);
    }

    const buttonStyle = {
      font: 'inherit',
      fontSize: 12,
      padding: '3px 10px',
      borderRadius: 6,
      cursor: 'pointer',
      color: 'var(--dsw-alias-label-primary)',
      background: 'var(--dsw-alias-bg-layer-2)',
      border: '1px solid var(--dsw-alias-border-l1)',
    };

    function Button({ onClick, disabled, children, style }) {
      return h(
        'button',
        {
          type: 'button',
          onClick,
          disabled,
          style: { ...buttonStyle, opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer', ...style },
        },
        children,
      );
    }

    // 侧栏脚部入口：点一下把主面板切到书架
    function FooterButton(props) {
      const wide = Boolean(props?.wide);
      return h(
        'button',
        {
          type: 'button',
          title: T.panel,
          onClick: props?.open,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            padding: wide ? '6px 8px' : '6px',
            justifyContent: wide ? 'flex-start' : 'center',
            font: 'inherit',
            fontSize: 13,
            color: 'var(--dsw-alias-label-secondary)',
            background: 'transparent',
            border: 'none',
            borderRadius: 6,
            cursor: 'pointer',
          },
        },
        h('span', { 'aria-hidden': true, style: { fontSize: 15 } }, '📚'),
        wide ? h('span', null, T.panel) : null,
      );
    }

    function ChapterRow({ chapter, active, current, onPick }) {
      const st = STATUS[chapter.status] ?? { label: chapter.status ?? '—', tone: 'muted' };
      return h(
        'button',
        {
          type: 'button',
          onClick: onPick,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            width: '100%',
            padding: '5px 8px',
            font: 'inherit',
            fontSize: 13,
            textAlign: 'left',
            color: 'var(--dsw-alias-label-primary)',
            background: active ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
            border: 'none',
            borderLeft: active ? '2px solid var(--dsw-alias-brand-primary)' : '2px solid transparent',
            cursor: 'pointer',
          },
        },
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)', minWidth: 22, fontSize: 12 } }, chapter.n),
        h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, chapter.title),
        chapter.n === current ? h(Chip, { tone: 'ok' }, T.current) : null,
        h(Chip, { tone: st.tone }, `${st.label}${typeof chapter.score === 'number' ? ` ${chapter.score}` : ''}`),
      );
    }

    function ProposalRow({ proposal, onSet, busy }) {
      const st = STATUS[proposal.status] ?? { label: proposal.status ?? '—', tone: 'muted' };
      const pending = proposal.status === 'proposed';
      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 8px',
            borderTop: '1px solid var(--dsw-alias-border-l1)',
          },
        },
        h('span', { style: { flex: 1, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, proposal.title),
        h(Chip, { tone: st.tone }, st.label),
        pending
          ? h(
              'span',
              { style: { display: 'flex', gap: 4 } },
              h(Button, { disabled: busy, onClick: () => onSet(proposal, 'approved'), style: { padding: '2px 8px' } }, T.apply),
              h(Button, { disabled: busy, onClick: () => onSet(proposal, 'rejected'), style: { padding: '2px 8px' } }, T.reject),
            )
          : null,
      );
    }

    function NovelPanel() {
      const [lib, setLib] = useState(null);
      const [error, setError] = useState(null);
      const [slug, setSlug] = useState(null);
      const [current, setCurrent] = useState(null); // {n,title,content,review}
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState(null);

      async function load() {
        setError(null);
        try {
          const data = await api('/library');
          setLib(data);
          setSlug((prev) => prev ?? data.books[0]?.slug ?? null);
        } catch (e) {
          setError(e.message);
        }
      }

      useEffect(() => {
        load();
      }, []);

      const book = useMemo(() => lib?.books?.find((b) => b.slug === slug) ?? null, [lib, slug]);

      async function openChapter(n) {
        try {
          const data = await api(`/chapter?book=${encodeURIComponent(book.slug)}&n=${n}`);
          setCurrent(data);
        } catch (e) {
          setError(e.message);
        }
      }

      async function setProposal(proposal, status) {
        setBusy(true);
        setNotice(null);
        try {
          await api('/proposal', { method: 'POST', body: JSON.stringify({ book: book.slug, id: proposal.id, status }) });
          setNotice(`${proposal.id} → ${STATUS[status]?.label ?? status}`);
          await load();
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }

      const header = h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 14px',
            borderBottom: '1px solid var(--dsw-alias-border-l1)',
          },
        },
        h('span', { style: { fontSize: 14, fontWeight: 600 } }, T.panel),
        lib?.books?.length
          ? h(
              'div',
              { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
              lib.books.map((b) =>
                h(
                  Button,
                  {
                    key: b.slug,
                    onClick: () => {
                      setSlug(b.slug);
                      setCurrent(null);
                    },
                    style: {
                      borderColor: b.slug === slug ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l1)',
                    },
                  },
                  b.title,
                ),
              ),
            )
          : null,
        h('span', { style: { flex: 1 } }),
        notice ? h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, notice) : null,
      );

      if (error) {
        return h(
          'div',
          { style: { padding: 20, fontSize: 13, color: 'var(--dsw-alias-label-primary)' } },
          h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', marginBottom: 8 } }, `${T.loadFailed}：${error}`),
          h(Button, { onClick: load }, T.retry),
        );
      }

      if (!lib) return h('div', { style: { padding: 20, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, '…');

      if (!lib.books.length) {
        return h(
          'div',
          null,
          header,
          h(
            'div',
            { style: { padding: 20, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } },
            h('div', null, T.empty),
            h('div', { style: { marginTop: 6 } }, T.emptyHint),
          ),
        );
      }

      const chapters = book?.chapters ?? [];
      const proposals = book?.proposals ?? [];

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
        header,
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 14px',
              fontSize: 12,
              color: 'var(--dsw-alias-label-secondary)',
              borderBottom: '1px solid var(--dsw-alias-border-l1)',
            },
          },
          book ? h('span', null, `${T.phase}：${PHASE[book.phase] ?? book.phase ?? '—'}`) : null,
          book ? h('span', null, `${T.current}：第 ${book.chapter} 章`) : null,
          book?.oneLiner ? h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, book.oneLiner) : null,
        ),
        h(
          'div',
          { style: { display: 'flex', flex: 1, minHeight: 0 } },
          h(
            'div',
            {
              style: {
                width: 300,
                flexShrink: 0,
                overflowY: 'auto',
                borderRight: '1px solid var(--dsw-alias-border-l1)',
                paddingBottom: 12,
              },
            },
            h('div', { style: { padding: '10px 10px 4px', fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, T.chapters),
            chapters.length
              ? chapters.map((c) =>
                  h(ChapterRow, {
                    key: c.n,
                    chapter: c,
                    current: book.chapter,
                    active: current?.n === c.n,
                    onPick: () => openChapter(c.n),
                  }),
                )
              : h('div', { style: { padding: '4px 10px', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T.noChapters),
            h('div', { style: { padding: '14px 10px 4px', fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, T.proposals),
            proposals.length
              ? proposals.map((p) => h(ProposalRow, { key: p.id, proposal: p, onSet: setProposal, busy }))
              : h('div', { style: { padding: '4px 10px', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T.noProposals),
          ),
          h(
            'div',
            { style: { flex: 1, minWidth: 0, overflowY: 'auto', padding: '16px 22px' } },
            current
              ? h(
                  'div',
                  null,
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } }, h('h2', { style: { margin: 0, fontSize: 17 } }, `第 ${current.n} 章 ${current.title}`)),
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
                    current.review
                      ? h(
                          'span',
                          null,
                          `${T.review}：${current.review.pass ? T.pass : T.fail} · ${current.review.total ?? '—'} · ${T.mustFix} ${current.review.mustFix.length}`,
                        )
                      : h('span', null, `${T.review}：—`),
                    h('span', null, current.file),
                  ),
                  h(
                    'div',
                    {
                      style: {
                        fontSize: 15,
                        lineHeight: 1.9,
                        whiteSpace: 'pre-wrap',
                        color: 'var(--dsw-alias-label-primary)',
                        maxWidth: 760,
                      },
                    },
                    current.content,
                  ),
                )
              : h('div', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, T.pickChapter),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        const disposers = [];

        // 主面板：key 与侧栏入口用同一个 id，切面板时 ctx.layout.selectPanel 按它找。
        disposers.push(
          ctx.slots.inject('main', () =>
            ctx.slots.register({ name: 'main', key: PANEL_KEY }, NovelPanel),
          ),
        );

        function MainPanelButton(props) {
          return h(FooterButton, { ...props, open: () => ctx.layout.selectPanel(PANEL_KEY) });
        }

        disposers.push(
          ctx.slots.inject('sidebar.footer.action', () =>
            ctx.slots.register({ name: 'sidebar.footer.action', id: PANEL_KEY, order: 10, label: () => T.panel }, MainPanelButton),
          ),
        );

        return () => {
          for (const dispose of disposers) dispose();
        };
      },
    };
  },
});
