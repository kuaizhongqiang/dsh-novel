/* dsh-novel 阅读器（v0 静态版）
 * 数据来自 data.js：window.DSH_NOVEL_LIBRARY
 * 路由：#/ 书架，#/book/<slug>/<list|chars|threads>，#/read/<slug>/<n>
 */
(function () {
  const lib = window.DSH_NOVEL_LIBRARY;
  const app = document.getElementById('app');
  const crumb = document.getElementById('crumb');

  if (!lib) {
    app.innerHTML =
      '<div class="empty">还没有数据。<br />先在仓库根目录运行 <code>npm run library</code>，再刷新本页。</div>';
    return;
  }

  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const inline = (s) =>
    esc(s)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

  function md(text) {
    const lines = String(text).split(/\r?\n/);
    const out = [];
    let para = [];
    const flush = () => {
      if (para.length) {
        out.push('<p>' + inline(para.join(' ')) + '</p>');
        para = [];
      }
    };
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line.trim()) {
        flush();
        continue;
      }
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      if (h) {
        flush();
        out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
        continue;
      }
      if (/^---+$/.test(line)) {
        flush();
        out.push('<hr />');
        continue;
      }
      if (/^>\s?/.test(line)) {
        flush();
        out.push('<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>');
        continue;
      }
      para.push(line.trim());
    }
    flush();
    return out.join('\n');
  }

  const statusText = {
    passed: '已通过',
    rejected: '已打回',
    escalated: '待处理',
    writing: '写作中',
    reviewing: '审核中',
    outlined: '待写',
    unknown: '—',
  };

  function badge(ch) {
    const s = ch.status || 'unknown';
    const score = ch.score != null ? ` ${ch.score}` : '';
    return `<span class="badge ${s}">${statusText[s] || s}${score}</span>`;
  }

  function bookBySlug(slug) {
    return lib.books.find((b) => b.slug === slug);
  }

  function renderShelf() {
    crumb.textContent = `共 ${lib.books.length} 本`;
    document.title = 'dsh-novel · 阅读器';
    if (!lib.books.length) {
      app.innerHTML = '<div class="empty">书架是空的。</div>';
      return;
    }
    app.innerHTML = `
      <h1>书架</h1>
      <div class="meta">生成于 ${esc(new Date(lib.generatedAt).toLocaleString('zh-CN'))}</div>
      <div class="shelf">
        ${lib.books
          .map(
            (b) => `
          <a class="card" href="#/book/${esc(b.slug)}/list">
            <h3>${esc(b.title)}</h3>
            <p>${esc(b.oneLiner || b.logline || '')}</p>
            <p style="margin-top:8px">${b.chapters.length} 章 · ${esc(b.platform)} · ${esc(b.phase)}</p>
          </a>`,
          )
          .join('')}
      </div>`;
  }

  function renderBook(slug, tab) {
    const book = bookBySlug(slug);
    if (!book) {
      app.innerHTML = '<div class="empty">没有这本书。</div>';
      return;
    }
    crumb.textContent = book.title;
    document.title = `${book.title} · dsh-novel`;
    const tabs = [
      ['list', '目录'],
      ['chars', '人物'],
      ['threads', '伏笔'],
    ];
    let body = '';
    if (tab === 'chars') {
      body = `
        <table><thead><tr><th>人物</th><th>身份</th><th>想要</th><th>怕</th><th>说话方式</th></tr></thead>
        <tbody>${book.characters
          .map(
            (c) =>
              `<tr><td>${esc(c.name)}<br /><span class="badge">${esc(c.role)}</span></td><td>${esc(c.identity)}</td><td>${esc(c.want)}</td><td>${esc(c.fear)}</td><td>${esc(c.voice)}</td></tr>`,
          )
          .join('')}</tbody></table>`;
    } else if (tab === 'threads') {
      body = `
        <table><thead><tr><th>ID</th><th>伏笔</th><th>埋设</th><th>预期回收</th><th>状态</th></tr></thead>
        <tbody>${book.threads
          .map(
            (t) =>
              `<tr><td>${esc(t.id)}</td><td>${esc(t.text)}</td><td>${esc(t.buried)}</td><td>${esc(t.expect)}</td><td>${esc(t.status)}</td></tr>`,
          )
          .join('')}</tbody></table>`;
    } else {
      body = `<ul class="list">${book.chapters
        .map(
          (ch) =>
            `<li><a href="#/read/${esc(book.slug)}/${ch.n}"><span class="num">${String(ch.n).padStart(4, '0')}</span><span class="title">${esc(ch.title)}</span>${badge(ch)}<span class="num">${ch.words} 字</span></a></li>`,
        )
        .join('')}</ul>`;
    }
    app.innerHTML = `
      <h1>${esc(book.title)}</h1>
      <div class="meta">${esc(book.oneLiner)} · ${book.chapters.length} 章 · 当前第 ${book.chapter} 章</div>
      ${
        book.style && book.style.tags.length
          ? `<div class="meta">文风：${book.style.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join(' ')}</div>`
          : ''
      }
      <div class="tabs">${tabs
        .map(
          ([key, label]) =>
            `<button data-tab="${key}" class="${key === tab ? 'on' : ''}">${label}</button>`,
        )
        .join('')}</div>
      ${body}`;
    app.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        location.hash = `#/book/${book.slug}/${btn.dataset.tab}`;
      });
    });
  }

  function renderChapter(slug, n) {
    const book = bookBySlug(slug);
    const idx = book ? book.chapters.findIndex((c) => c.n === Number(n)) : -1;
    if (!book || idx < 0) {
      app.innerHTML = '<div class="empty">没有这一章。</div>';
      return;
    }
    const ch = book.chapters[idx];
    const prev = book.chapters[idx - 1];
    const next = book.chapters[idx + 1];
    crumb.textContent = `${book.title} · 第 ${ch.n} 章`;
    document.title = `${ch.title} · ${book.title}`;
    app.innerHTML = `
      <article class="chapter">
        <h1>第 ${ch.n} 章　${esc(ch.title)}</h1>
        <div class="meta">${ch.words} 字 · ${badge(ch)}</div>
        ${md(ch.content)}
      </article>
      <div class="nav">
        <span>${prev ? `<a href="#/read/${book.slug}/${prev.n}">← ${esc(prev.title)}</a>` : ''}</span>
        <a href="#/book/${book.slug}/list">目录</a>
        <span>${next ? `<a href="#/read/${book.slug}/${next.n}">${esc(next.title)} →</a>` : ''}</span>
      </div>`;
  }

  function route() {
    const hash = location.hash.replace(/^#/, '') || '/';
    const parts = hash.split('/').filter(Boolean);
    if (parts[0] === 'book' && parts[1]) return renderBook(parts[1], parts[2] || 'list');
    if (parts[0] === 'read' && parts[1] && parts[2]) return renderChapter(parts[1], parts[2]);
    return renderShelf();
  }

  window.addEventListener('hashchange', route);
  route();

  document.addEventListener('keydown', (e) => {
    const hash = location.hash.replace(/^#/, '');
    const m = /^\/read\/([^/]+)\/(\d+)$/.exec(hash);
    if (!m) return;
    const book = bookBySlug(m[1]);
    if (!book) return;
    const i = book.chapters.findIndex((c) => c.n === Number(m[2]));
    if (e.key === 'ArrowRight' && book.chapters[i + 1]) {
      location.hash = `#/read/${book.slug}/${book.chapters[i + 1].n}`;
    }
    if (e.key === 'ArrowLeft' && book.chapters[i - 1]) {
      location.hash = `#/read/${book.slug}/${book.chapters[i - 1].n}`;
    }
  });

  // 主题
  const root = document.documentElement;
  const saved = localStorage.getItem('dsh-novel-theme');
  if (saved) root.dataset.theme = saved;
  document.getElementById('theme')?.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    localStorage.setItem('dsh-novel-theme', next);
  });
})();
