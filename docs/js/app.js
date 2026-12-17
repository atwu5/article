/* 应用主体：路由 + 各页面 + 文章编辑器 */
(function (global) {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const T = global.Templates, A = global.Article, C = global.Calc;

  const App = {
    store: null, route: '', key: 'cyb', period: 'daily',
    articles: A.loadAllArticles(),
    editId: null, selectedModule: null, chartDefs: {}, ctxCache: {},
    toast(msg, ok) {
      const t = $('#toast'); t.textContent = msg;
      t.className = 'toast show' + (ok === false ? ' err' : '');
      clearTimeout(this._tt); this._tt = setTimeout(() => t.className = 'toast', 2600);
    }
  };

  /* ================= 上下文与图表定义 ================= */
  function getCtx(key, period) {
    const id = key + ':' + period;
    if (App.ctxCache[id]) return App.ctxCache[id];
    const snap = App.store.indices[key];
    if (!snap) return null;
    const ctx = A.buildCtx(key, snap, App.store.peers, period);
    App.ctxCache[id] = ctx;
    return ctx;
  }
  function getChartDefs(article, ctx) {
    const defs = {};
    article.modules.forEach(m => {
      if (m.kind !== 'auto' || !m.data || !m.data.chartIds) { defs[m.id] = m.kind === 'auto' ? (m.data && m.data.charts) || [] : []; return; }
      defs[m.id] = [];
    });
    // 直接使用生成时缓存的 chart def
    article.modules.forEach(m => { if (m.kind === 'auto') defs[m.id] = (m.data && m.data.charts) || []; });
    return defs;
  }

  /* ================= 路由 ================= */
  function navigate(route) {
    location.hash = route;
  }
  function router() {
    App.route = location.hash.replace(/^#\/?/, '') || 'overview';
    renderSidebar();
    const main = $('#main'); main.innerHTML = '';
    const [page, arg] = App.route.split('/');
    if (page === 'overview') renderOverview(main);
    else if (page === 'idx') renderIndexPage(main, arg);
    else if (page === 'editor') renderEditor(main, arg);
    else if (page === 'history') renderHistory(main);
    else if (page === 'templates') renderTemplates(main);
    else if (page === 'data') renderData(main);
    else if (page === 'settings') renderSettings(main);
    else renderOverview(main);
  }

  /* ================= 侧栏 ================= */
  function renderSidebar() {
    const nav = $('#nav'); nav.innerHTML = '';
    const item = (href, label, icon) => {
      const active = App.route.split('/')[0] === href.split('/')[2] || (href === '#/overview' && App.route === 'overview');
      const a = el('a', 'nav-item' + (active ? ' active' : ''), `<span class="ni-icon">${icon}</span>${label}`);
      a.href = href; return a;
    };
    nav.appendChild(el('div', 'nav-title', '全球指数观察'));
    nav.appendChild(item('#/overview', '指数总览', '▦'));
    nav.appendChild(el('div', 'nav-group', '指数观察'));
    T.INDEX_KEYS_ORDER.forEach(k => {
      const t = T.TEMPLATES[k];
      const a = item('#/idx/' + k, t.label, '◈');
      nav.appendChild(a);
    });
    nav.appendChild(el('div', 'nav-group', '内容管理'));
    nav.appendChild(item('#/history', '历史文章', '🗂'));
    nav.appendChild(item('#/templates', '模板管理', '◫'));
    nav.appendChild(el('div', 'nav-group', '系统'));
    nav.appendChild(item('#/data', '数据管理', '⛁'));
    nav.appendChild(item('#/settings', '系统设置', '⚙'));
  }

  /* ================= 指数总览 ================= */
  async function renderOverview(main) {
    const wrap = el('div', 'page');
    // 顶部状态条
    const okCount = T.INDEX_KEYS_ORDER.filter(k => App.store.indices[k]).length;
    const failCount = T.INDEX_KEYS_ORDER.length - okCount;
    wrap.appendChild(el('div', 'status-bar', `
      <div class="sb-item"><span class="sb-label">最新快照</span><b>${A.fmtDate(App.store.date)}</b></div>
      <div class="sb-item"><span class="sb-label">生成时间</span><b>${esc((App.store.manifest.generatedAt || '').replace('T', ' ').slice(0, 16)) || '—'} UTC</b></div>
      <div class="sb-item"><span class="sb-label">更新成功</span><b class="up">${okCount}</b></div>
      <div class="sb-item"><span class="sb-label">失败</span><b class="${failCount ? 'down' : ''}">${failCount}</b></div>
      <div class="sb-actions">
        <button class="btn" id="btn-refresh">刷新全部数据</button>
        <button class="btn primary" id="btn-regen-all">重新生成全部文章</button>
      </div>`));
    wrap.appendChild(el('div', 'page-title', '指数总览'));
    const grid = el('div', 'index-grid');
    T.INDEX_KEYS_ORDER.forEach(k => {
      const t = T.TEMPLATES[k];
      const snap = App.store.indices[k];
      if (!snap) {
        grid.appendChild(el('div', 'index-card missing', `<div class="ic-name">${t.name} <span class="ic-code">${t.code}</span></div><div class="muted">数据快照缺失（采集失败或尚未运行）</div>`));
        return;
      }
      const ctx = getCtx(k, 'daily');
      const chg = ctx.chgPct, r5 = C.periodReturn(ctx.closes, 5), ytd = C.yearStartReturn(ctx.dates, ctx.closes);
      const pePct = ctx.pePct && ctx.pePct.y5;
      const card = el('div', 'index-card', `
        <div class="ic-head"><span class="ic-name">${t.name}</span><span class="ic-code">${t.code}</span>
          <span class="ic-status ${snap.stale ? 'stale' : 'ok'}">${snap.stale ? '数据滞后' : '已更新'}</span></div>
        <div class="ic-close">${C.num(C.last(ctx.closes))} <span class="${A.chgClass(chg)}">${C.signedPct(chg)}</span></div>
        <div class="ic-metrics">
          <div><span>近5日</span><b class="${A.chgClass(r5)}">${C.signedPct(r5)}</b></div>
          <div><span>今年以来</span><b class="${A.chgClass(ytd)}">${C.signedPct(ytd)}</b></div>
          <div><span>PE-TTM</span><b>${ctx.peNow ? C.num(ctx.peNow) : '未接入'}</b></div>
          <div><span>估值状态</span><b>${pePct != null ? C.bandOf(pePct) : '未接入'}</b></div>
          <div><span>回撤(1年)</span><b class="${A.chgClass(ctx.drawdown)}">${C.signedPct(ctx.drawdown)}</b></div>
        </div>
        <div class="ic-band">
          <div class="mini-band">${['0-20', '20-40', '40-60', '60-80', '80-100'].map(() => '<i></i>').join('')}
            ${pePct != null ? `<em style="left:${Math.max(0, Math.min(100, pePct))}%"></em>` : ''}</div>
          <span class="mini-band-label">PE近5年百分位 ${pePct != null ? C.pctPoint(pePct) + '%' : '—'}</span>
        </div>
        <div class="ic-foot">
          <span class="muted">有效交易日 ${A.fmtDate(ctx.tradeDate)}</span>
          <span>
            <button class="btn sm" data-open="#/editor/${k}:${App.store.date}:daily">查看文章</button>
            <button class="btn sm ghost" data-copyfull="${k}">复制全文</button>
          </span>
        </div>`);
      grid.appendChild(card);
    });
    wrap.appendChild(grid);
    main.appendChild(wrap);
    $('#btn-refresh').onclick = async () => { App.toast('正在重新拉取快照…'); await boot(true); };
    $('#btn-regen-all').onclick = () => {
      let n = 0;
      T.INDEX_KEYS_ORDER.forEach(k => {
        const snap = App.store.indices[k]; if (!snap) return;
        const id = A.artId(k, App.store.date, 'daily');
        const arts = App.articles;
        if (arts[id] && arts[id].status === 'published') return; // 已发布快照不覆盖
        if (arts[id] && (arts[id].status === 'editing' || arts[id].status === 'saved')) {
          const hasLock = arts[id].modules.some(m => m.locked) || arts[id].modules.some(m => m.kind !== 'auto');
          arts[id] = hasLock ? A.regenerate(arts[id], snap, App.store.peers, { keepText: true }) : A.regenerate(arts[id], snap, App.store.peers, { restoreDefault: true });
        } else {
          arts[id] = A.generateArticle(k, App.store.date, 'daily', snap, App.store.peers);
        }
        n++;
      });
      A.saveArticles(arts); App.toast(`已生成/更新 ${n} 篇文章草稿`);
      router();
    };
    wrap.querySelectorAll('[data-copyfull]').forEach(b => b.onclick = () => copyArticleFull(b.dataset.copyfull));
    main.querySelectorAll('[data-open]').forEach(b => b.onclick = () => navigate(b.dataset.open));
  }

  async function copyArticleFull(key) {
    const id = A.artId(key, App.store.date, 'daily');
    let art = App.articles[id];
    const snap = App.store.indices[key];
    if (!snap) return App.toast('该指数快照缺失，无法生成文章', false);
    if (!art) { art = A.generateArticle(key, App.store.date, 'daily', snap, App.store.peers); App.articles[id] = art; A.saveArticles(App.articles); }
    try {
      const ctx = getCtx(key, art.period);
      const defs = getChartDefs(art, ctx);
      const html = Clip.buildRichHTML(art, defs);
      await Clip.copyRich(html, Clip.buildPlain(art));
      App.toast('复制成功，可前往微信公众号粘贴。');
    } catch (e) {
      App.toast('复制失败：' + e.message + '，可改用「下载HTML」或逐图下载。', false);
      Clip.downloadHTML(art, getChartDefs(art, getCtx(key, art.period)));
    }
  }

  /* ================= 指数观察页（最新日报只读预览） ================= */
  function renderIndexPage(main, key) {
    if (!T.TEMPLATES[key]) return renderOverview(main);
    App.key = key;
    const t = T.TEMPLATES[key];
    const snap = App.store.indices[key];
    const wrap = el('div', 'page');
    wrap.appendChild(el('div', 'page-title-row', `
      <div class="page-title">${t.label}</div>
      <div class="pt-actions">
        <button class="btn primary" id="btn-edit">打开文章编辑器</button>
        <button class="btn" id="btn-copy">一键复制全文</button>
      </div>`));
    if (!snap) { wrap.appendChild(el('div', 'card muted', '数据快照缺失（采集失败或尚未运行定时任务）。')); main.appendChild(wrap); return; }
    wrap.appendChild(el('div', 'muted mb', `研究重点：${t.intro}｜跟踪对象：${t.name}（${t.code}）`));
    const id = A.artId(key, App.store.date, 'daily');
    let art = App.articles[id];
    if (!art) { art = A.generateArticle(key, App.store.date, 'daily', snap, App.store.peers); App.articles[id] = art; A.saveArticles(App.articles); }
    const body = el('div', 'article-preview');
    body.appendChild(renderArticlePreview(art, { readonly: true, key }));
    wrap.appendChild(body);
    if (art.unavailable && art.unavailable.length) {
      wrap.appendChild(el('div', 'card muted small-card', '<b>未接入模块</b>：' + art.unavailable.map(u => `${esc(u.title)}（${esc(u.reason)}）`).join('；')));
    }
    main.appendChild(wrap);
    $('#btn-edit').onclick = () => navigate('#/editor/' + id);
    $('#btn-copy').onclick = () => copyArticleFull(key);
  }

  /* 文章预览渲染（编辑器与只读共用） */
  function renderArticlePreview(article, opts) {
    const box = el('div', 'wechat-body');
    const title = el('h1', 'w-title', esc(article.customTitle || article.title));
    box.appendChild(title);
    if (opts.editable) {
      title.contentEditable = 'true';
      title.addEventListener('blur', () => { article.customTitle = title.textContent.trim(); markEdit(article); });
    }
    let seq = 0;
    article.modules.forEach((m, mi) => {
      // 插入入口
      if (opts.editable) box.appendChild(insertEntry(article, mi));
      if (m.hidden) {
        const h = el('div', 'module hidden-mod', `<span>隐藏模块：${esc(m.kind === 'auto' ? m.title : (m.moduleType === 'heading' ? m.text || m.moduleType : m.moduleType))}</span>`);
        const btn = el('button', 'btn sm', '显示'); btn.onclick = () => { m.hidden = false; markEdit(article); renderEditorBody(); };
        h.appendChild(btn); box.appendChild(h); return;
      }
      if (m.kind === 'auto') {
        seq++;
        const sec = el('section', 'w-section');
        const head = el('div', 'w-sec-head', `<span class="w-sec-no">${String(seq).padStart(2, '0')}</span>`);
        const h2 = el('h2', 'w-sec-title', esc(m.title));
        if (opts.editable) { h2.contentEditable = 'true'; h2.addEventListener('blur', () => { m.title = h2.textContent.trim(); if (m.locked === false && h2.textContent !== m.title) { m.locked = true; } markEdit(article); renderModuleList(); }); }
        head.appendChild(h2);
        if (m.locked) head.appendChild(el('span', 'lock-badge', '已人工编辑'));
        sec.appendChild(head);
        const lead = el('div', 'w-lead');
        lead.innerHTML = m.data.lead || '';
        if (opts.editable) { lead.contentEditable = 'true'; lead.addEventListener('blur', () => { m.data.lead = lead.innerHTML; m.locked = true; markEdit(article); }); }
        sec.appendChild(lead);
        // 指标文本
        (m.data.texts || []).forEach(txt => sec.appendChild(el('p', 'w-text', esc(txt))));
        (m.data.notes || []).forEach(n => sec.appendChild(el('p', 'w-note', '※ ' + esc(n))));
        // 图表
        (m.data.charts || []).forEach((c, ci) => {
          const fig = el('div', 'w-chart');
          const ch = el('div', 'chart-holder'); ch.style.height = '320px';
          fig.appendChild(ch);
          fig.appendChild(el('p', 'w-chart-cap', `图${String(seq).padStart(2, '0')}-${ci + 1} ${esc(c.title)}${c.unit ? '（' + esc(c.unit) + '）' : ''}｜区间：${esc(c.range || '—')}｜来源：公开数据接口`));
          const acts = el('div', 'chart-actions');
          const bBig = el('button', 'btn sm', '查看大图'), bDown = el('button', 'btn sm', '下载图片'), bHide = el('button', 'btn sm ghost', '隐藏图表');
          bBig.onclick = () => showChartModal(c, m);
          bDown.onclick = () => { const inst = Charts.renderChart(c, ch); const url = inst.getDataURL({ pixelRatio: 2, backgroundColor: '#FFFFFF' }); inst.dispose(); fetch(url).then(r => r.blob()).then(b => dlBlob(`图${seq}-${c.title}.png`, b)); };
          bHide.onclick = () => { m.data.charts.splice(ci, 1); m.locked = true; markEdit(article); renderEditorBody(); };
          acts.append(bBig, bDown, bHide);
          fig.appendChild(acts);
          sec.appendChild(fig);
          setTimeout(() => { try { const inst = Charts.renderChart(c, ch); if (opts.editable) chartInsts[m.id + ':' + ci] = inst; } catch (e) { } }, 0);
        });
        box.appendChild(sec);
      } else {
        box.appendChild(renderCustomModule(m, article, opts));
      }
    });
    if (opts.editable) box.appendChild(insertEntry(article, article.modules.length));
    // footer
    const f = article.footer;
    const foot = el('div', 'w-footer', `
      <h2>数据来源及统计口径</h2>
      <p class="f-label">数据来源</p>${(f.sources || []).map(s => `<p class="f-small">· ${esc(s)}</p>`).join('')}
      <p class="f-label">统计口径</p>${(f.calibers || []).map(s => `<p class="f-small">· ${esc(s)}</p>`).join('')}
      <p class="f-label">数据日期</p>${(f.dates || []).map(s => `<p class="f-small">· ${esc(s)}</p>`).join('')}
      <p class="f-label">风险提示</p><p class="f-small">${esc(f.risk || '')}</p>`);
    box.appendChild(foot);
    return box;
  }

  const chartInsts = {};
  function dlBlob(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400); }

  function insertEntry(article, at) {
    const e = el('div', 'insert-entry', '＋ 插入内容');
    e.onclick = () => openInsertModal(article, at);
    return e;
  }

  /* 自定义模块渲染 */
  function renderCustomModule(m, article, opts) {
    const box = el('div', 'module custom-mod');
    const toolbar = el('div', 'mod-toolbar');
    const mk = (label, fn) => { const b = el('button', 'btn sm ghost', label); b.onclick = fn; return b; };
    toolbar.append(
      mk('上移', () => moveModule(article, m, -1)), mk('下移', () => moveModule(article, m, 1)),
      mk('复制', () => { const c = JSON.parse(JSON.stringify(m)); c.uid = 'c' + Date.now(); article.modules.splice(article.modules.indexOf(m) + 1, 0, c); markEdit(article); renderEditorBody(); }),
      mk('隐藏', () => { m.hidden = true; markEdit(article); renderEditorBody(); }),
      mk('删除', () => { if (confirm('确认删除该模块？')) { article.modules.splice(article.modules.indexOf(m), 1); markEdit(article); renderEditorBody(); } })
    );
    box.appendChild(toolbar);
    const body = el('div', 'mod-body');
    if (m.moduleType === 'heading') {
      const h = el('h2', 'w-sec-title', esc(m.text || '标题'));
      if (opts.editable) { h.contentEditable = 'true'; h.addEventListener('blur', () => { m.text = h.textContent.trim(); markEdit(article); }); }
      body.appendChild(h);
    } else if (m.moduleType === 'rich' || m.moduleType === 'mixed') {
      if (m.title) body.appendChild(el('h3', 'w-sub-title', esc(m.title)));
      const rich = el('div', 'rich-area');
      rich.innerHTML = m.html || '<p>点击编辑内容…</p>';
      if (opts.editable) {
        rich.contentEditable = 'true';
        rich.addEventListener('blur', () => { m.html = rich.innerHTML; markEdit(article); });
        rich.addEventListener('paste', ev => {
          ev.preventDefault();
          const txt = (ev.clipboardData || window.clipboardData).getData('text/plain');
          document.execCommand('insertText', false, txt);
        });
        body.appendChild(richToolbar(rich, m, article));
      }
      body.appendChild(rich);
      if (m.moduleType === 'mixed') { const imgs = el('div', 'mod-images'); renderImages(m, imgs, opts, article); body.appendChild(imgs); }
    } else if (m.moduleType === 'image') {
      const imgs = el('div', 'mod-images'); renderImages(m, imgs, opts, article); body.appendChild(imgs);
      if (m.caption) body.appendChild(el('p', 'w-chart-cap', esc(m.caption) + (m.source ? '｜来源：' + esc(m.source) : '')));
      if (opts.editable) {
        const cap = el('input', 'mod-input', ''); cap.value = m.caption || ''; cap.placeholder = '图片标题/说明（可选）';
        cap.addEventListener('change', () => { m.caption = cap.value; markEdit(article); });
        body.appendChild(cap);
      }
    } else if (m.moduleType === 'aux') {
      const cls = { hr: 'aux-hr', quote: 'aux-quote', tip: 'aux-tip', risk: 'aux-risk' }[m.auxType] || 'aux-quote';
      if (m.auxType === 'hr') body.appendChild(el('hr', 'aux-hr'));
      else {
        const q = el('div', cls, esc(m.text || ''));
        if (opts.editable) { q.contentEditable = 'true'; q.addEventListener('blur', () => { m.text = q.textContent.trim(); markEdit(article); }); }
        body.appendChild(q);
      }
    }
    box.appendChild(body);
    return box;
  }

  function renderImages(m, holder, opts, article) {
    (m.images || []).forEach((im, i) => {
      const w = el('div', 'mod-img');
      const img = el('img'); img.src = im.src; img.style.width = (im.width || 100) + '%';
      w.appendChild(img);
      if (opts.editable) {
        const bar = el('div', 'img-bar');
        const size = el('select');
        [100, 75, 50].forEach(s => { const o = el('option', '', s + '%'); o.value = s; size.appendChild(o); });
        size.value = im.width || 100;
        size.onchange = () => { im.width = +size.value; markEdit(article); renderEditorBody(); };
        const dl = el('button', 'btn sm', '下载'); dl.onclick = () => downloadImageFile(im);
        const rm = el('button', 'btn sm ghost', '移除'); rm.onclick = () => { m.images.splice(i, 1); markEdit(article); renderEditorBody(); };
        bar.append(size, dl, rm); w.appendChild(bar);
      }
      holder.appendChild(w);
    });
    if (opts.editable) {
      const add = el('div', 'img-add', '＋ 上传图片（点击 / 拖拽 / 粘贴）');
      add.onclick = () => pickImages(m);
      add.ondragover = ev => ev.preventDefault();
      add.ondrop = ev => { ev.preventDefault(); handleFiles(m, ev.dataTransfer.files); };
      holder.appendChild(add);
      if (m.pasteTarget !== true) {
        document.addEventListener('paste', function onp(ev) {
          if (!document.body.contains(holder)) { document.removeEventListener('paste', onp); return; }
          const items = (ev.clipboardData || {}).items || [];
          for (const it of items) { if (it.type.startsWith('image/')) { handleFiles(m, [it.getAsFile()]); ev.preventDefault(); } }
        });
        m.pasteTarget = true;
      }
    }
  }
  function pickImages(m) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = () => handleFiles(m, inp.files);
    inp.click();
  }
  function handleFiles(m, files) {
    m.images = m.images || [];
    Array.from(files).filter(f => f.type.startsWith('image/')).forEach(f => {
      if (f.size > 8 * 1024 * 1024) return App.toast('图片超过 8MB，已跳过：' + f.name, false);
      const r = new FileReader();
      r.onload = () => downscale(r.result, 1200, 0.85).then(src => {
        m.images.push({ src, name: f.name, width: 100 });
        markEdit(App.articles[App.editId]); renderEditorBody();
      });
      r.readAsDataURL(f);
    });
  }
  function downscale(dataURL, maxW, q) {
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        if (img.width <= maxW) return res(dataURL);
        const c = document.createElement('canvas');
        c.width = maxW; c.height = Math.round(img.height * maxW / img.width);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', q));
      };
      img.onerror = () => res(dataURL);
      img.src = dataURL;
    });
  }
  function downloadImageFile(im) { fetch(im.src).then(r => r.blob()).then(b => dlBlob(im.name || 'image.png', b)); }

  function richToolbar(rich, m, article) {
    const bar = el('div', 'rich-toolbar');
    const cmd = (label, c, v) => { const b = el('button', 'btn sm ghost', label); b.onmousedown = e => e.preventDefault(); b.onclick = () => { rich.focus(); document.execCommand(c, false, v || null); m.html = rich.innerHTML; markEdit(article); }; return b; };
    const link = el('button', 'btn sm ghost', '链接');
    link.onmousedown = e => e.preventDefault();
    link.onclick = () => { const u = prompt('链接地址：', 'https://'); if (u) { rich.focus(); document.execCommand('createLink', false, u); m.html = rich.innerHTML; markEdit(article); } };
    bar.append(
      cmd('加粗', 'bold'), cmd('斜体', 'italic'), cmd('下划线', 'underline'),
      cmd('红色', 'foreColor', '#C0504D'), cmd('金色', 'foreColor', '#B89B60'),
      cmd('引用', 'formatBlock', 'blockquote'),
      cmd('有序列表', 'insertOrderedList'), cmd('无序列表', 'insertUnorderedList'),
      link
    );
    return bar;
  }

  function moveModule(article, m, dir) {
    const i = article.modules.indexOf(m);
    const j = i + dir;
    if (j < 0 || j >= article.modules.length) return;
    article.modules.splice(j, 0, article.modules.splice(i, 1)[0]);
    markEdit(article); renderEditorBody(); renderModuleList();
  }

  /* 插入内容弹窗 */
  function openInsertModal(article, at) {
    const modal = el('div', 'modal-mask');
    modal.innerHTML = `<div class="modal"><h3>插入内容</h3>
      <div class="ins-grid">
        <button data-t="heading">标题</button>
        <button data-t="rich">富文本</button>
        <button data-t="image">图片</button>
        <button data-t="mixed">图文混排</button>
        <button data-t="aux">辅助模块</button>
      </div>
      <div id="ins-form"></div>
      <div class="modal-foot"><button class="btn" id="ins-cancel">取消</button></div></div>`;
    document.body.appendChild(modal);
    modal.querySelector('#ins-cancel').onclick = () => modal.remove();
    modal.querySelectorAll('[data-t]').forEach(b => b.onclick = () => showInsertForm(b.dataset.t));
    function showInsertForm(type) {
      const form = modal.querySelector('#ins-form');
      if (type === 'heading') {
        form.innerHTML = `<label>级别 <select id="ins-level"><option value="h1">一级</option><option value="h2" selected>二级</option><option value="h3">三级</option></select></label>
          <label>编号 <select id="ins-num"><option value="auto">自动编号</option><option value="none">不显示编号</option></select></label>
          <label>标题文字 <input id="ins-text" placeholder="标题"/></label>
          <button class="btn primary" id="ins-ok">插入</button>`;
      } else if (type === 'rich') {
        form.innerHTML = `<p class="muted">插入后可直接在正文中编辑（支持加粗/斜体/列表/链接等）。</p><button class="btn primary" id="ins-ok">插入空富文本模块</button>`;
      } else if (type === 'image') {
        form.innerHTML = `<p class="muted">插入后可上传本地图、粘贴或拖拽图片。</p><button class="btn primary" id="ins-ok">插入图片模块</button>`;
      } else if (type === 'mixed') {
        form.innerHTML = `<label>模块标题 <input id="ins-title" placeholder="可留空"/></label><p class="muted">插入后可编辑正文与多张图片。</p><button class="btn primary" id="ins-ok">插入图文混排</button>`;
      } else {
        form.innerHTML = `<label>类型 <select id="ins-aux"><option value="hr">分割线</option><option value="quote">引用框</option><option value="tip">重点提示框</option><option value="risk">风险说明</option></select></label>
          <label>文字 <input id="ins-text" placeholder="辅助内容文字"/></label>
          <button class="btn primary" id="ins-ok">插入</button>`;
      }
      form.querySelector('#ins-ok').onclick = () => {
        const m = { uid: 'c' + Date.now(), kind: 'custom', hidden: false };
        if (type === 'heading') { Object.assign(m, { moduleType: 'heading', level: form.querySelector('#ins-level').value, text: form.querySelector('#ins-text').value, autoNumber: form.querySelector('#ins-num').value === 'auto' }); }
        else if (type === 'rich') { Object.assign(m, { moduleType: 'rich', html: '<p>请输入正文…</p>' }); }
        else if (type === 'image') { Object.assign(m, { moduleType: 'image', images: [], caption: '', source: '' }); }
        else if (type === 'mixed') { Object.assign(m, { moduleType: 'mixed', title: form.querySelector('#ins-title').value, html: '<p>请输入内容…</p>', images: [] }); }
        else { Object.assign(m, { moduleType: 'aux', auxType: form.querySelector('#ins-aux').value, text: form.querySelector('#ins-text').value }); }
        article.modules.splice(at, 0, m);
        markEdit(article); modal.remove(); renderEditorBody(); renderModuleList();
      };
    }
  }

  /* 保存/版本 */
  function markEdit(article) {
    article.updatedAt = new Date().toISOString();
    if (article.status === 'auto') article.status = 'editing';
    A.saveArticles(App.articles);
  }
  function saveDraft(article) {
    article.updatedAt = new Date().toISOString();
    if (article.status !== 'published') article.status = 'saved';
    const versions = A.loadVersions();
    const arr = versions[article.id] || [];
    arr.unshift({ time: article.updatedAt, article: JSON.parse(JSON.stringify(article)) });
    if (arr.length > 20) arr.length = 20;
    versions[article.id] = arr;
    A.saveVersions(versions);
    A.saveArticles(App.articles);
    App.toast('草稿已保存（含历史版本）');
    renderModuleList();
  }

  /* ================= 编辑器 ================= */
  function renderEditor(main, id) {
    let art = App.articles[id];
    if (!art) {
      // 从链接直达时自动生成草稿
      const m = id.match(/^(\w+):(\d{4}-\d{2}-\d{2}):(\w+)$/);
      const snap = m && App.store.indices[m[1]];
      if (!snap) { main.appendChild(el('div', 'page muted', '文章不存在，请从总览重新生成。')); return; }
      art = A.generateArticle(m[1], m[2], m[3], snap, App.store.peers);
      App.articles[id] = art; A.saveArticles(App.articles);
    }
    App.editId = id; App.selectedModule = null;
    const wrap = el('div', 'editor');
    // 顶部操作栏
    const bar = el('div', 'ed-toolbar', `
      <button class="btn" id="ed-back">← 返回</button>
      <span class="ed-title">${esc(T.TEMPLATES[art.key].label)} · ${A.fmtDate(art.date)} · ${A.periodLabel(art.period)} · ${esc({ auto: '自动生成', editing: '编辑中', saved: '已保存', published: '已发布' }[art.status])}</span>
      <span class="ed-actions">
        <button class="btn" id="ed-refresh">刷新数据</button>
        <button class="btn" id="ed-regen">重新生成</button>
        <button class="btn" id="ed-save">保存草稿</button>
        <button class="btn" id="ed-publish">${art.status === 'published' ? '取消发布标记' : '标记已发布'}</button>
        <button class="btn" id="ed-copytitle">复制标题</button>
        <button class="btn primary" id="ed-copyall">一键复制全文</button>
        <button class="btn" id="ed-copybody">仅复制正文</button>
        <button class="btn" id="ed-copysec">复制当前章节</button>
        <button class="btn" id="ed-html">下载HTML</button>
        <button class="btn" id="ed-charts">下载全部图表</button>
        <button class="btn ghost" id="ed-panel">面板</button>
      </span>`);
    wrap.appendChild(bar);
    const cols = el('div', 'ed-cols');
    const left = el('div', 'ed-left'); const mid = el('div', 'ed-mid'); const right = el('div', 'ed-right');
    cols.append(left, mid, right);
    wrap.appendChild(cols);
    main.appendChild(wrap);
    $('#ed-back').onclick = () => navigate('#/idx/' + art.key);
    $('#ed-save').onclick = () => saveDraft(art);
    $('#ed-publish').onclick = () => {
      art.status = art.status === 'published' ? 'saved' : 'published';
      A.saveArticles(App.articles); App.toast(art.status === 'published' ? '已标记发布（快照将被保护）' : '已取消发布标记'); router();
    };
    $('#ed-copytitle').onclick = async () => { try { await navigator.clipboard.writeText(art.customTitle || art.title); App.toast('标题已复制'); } catch (e) { App.toast('复制失败', false); } };
    $('#ed-copyall').onclick = async () => {
      try {
        const html = Clip.buildRichHTML(art, getChartDefs(art, null));
        await Clip.copyRich(html, Clip.buildPlain(art));
        App.toast('复制成功，可前往微信公众号粘贴。');
      } catch (e) { App.toast('复制失败：' + e.message, false); }
    };
    $('#ed-copybody').onclick = async () => {
      try {
        const html = Clip.buildRichHTML(art, getChartDefs(art, null), { onlyBody: true });
        await Clip.copyRich(html, Clip.buildPlain(art));
        App.toast('正文已复制');
      } catch (e) { App.toast('复制失败', false); }
    };
    $('#ed-copysec').onclick = async () => {
      const m = App.selectedModule;
      if (!m || m.kind !== 'auto') return App.toast('请先在右侧选中一个章节', false);
      const fake = Object.assign({}, art, { modules: [m] });
      try { await Clip.copyRich(Clip.buildRichHTML(fake, getChartDefs(fake, null), { onlyBody: true }), Clip.buildPlain(fake)); App.toast('章节已复制'); } catch (e) { App.toast('复制失败', false); }
    };
    $('#ed-html').onclick = () => Clip.downloadHTML(art, getChartDefs(art, null));
    $('#ed-charts').onclick = () => { Clip.downloadCharts(art, getChartDefs(art, null)); App.toast('开始批量下载图表…'); };
    $('#ed-refresh').onclick = async () => { App.toast('正在刷新…'); await boot(true); const a = App.articles[App.editId]; if (a) A.regenerate(a, App.store.indices[a.key], App.store.peers, { keepText: true }); A.saveArticles(App.articles); router(); };
    $('#ed-regen').onclick = () => openRegenModal(art);
    $('#ed-panel').onclick = () => right.classList.toggle('collapsed');
    renderEditorLeft(left, art);
    renderEditorBody(mid, art);
    renderEditorRight(right, art);
  }

  function openRegenModal(art) {
    const modal = el('div', 'modal-mask');
    modal.innerHTML = `<div class="modal"><h3>重新生成</h3>
      <div class="regen-opts">
        <label><input type="radio" name="rg" value="data" checked> 仅更新数据和图表（保留现有文案与人工内容）</label>
        <label><input type="radio" name="rg" value="text"> 更新数据与自动分析文案（保留人工编辑内容）</label>
        <label><input type="radio" name="rg" value="default"> 恢复默认模板（清空全部人工编辑，需确认）</label>
      </div>
      <p class="muted">人工编辑锁定的模块与自定义模块不会被覆盖；已标记发布的文章快照不受后台更新影响。</p>
      <div class="modal-foot"><button class="btn" id="rg-cancel">取消</button><button class="btn primary" id="rg-ok">执行</button></div></div>`;
    document.body.appendChild(modal);
    modal.querySelector('#rg-cancel').onclick = () => modal.remove();
    modal.querySelector('#rg-ok').onclick = () => {
      const v = modal.querySelector('input[name=rg]:checked').value;
      if (v === 'default' && !confirm('确认恢复默认模板？人工编辑内容将全部清除（当前版本已存入历史版本，可恢复）。')) return;
      const snap = App.store.indices[art.key];
      const opts = v === 'data' ? { keepText: true } : v === 'text' ? { keepText: false } : { restoreDefault: true };
      App.articles[art.id] = A.regenerate(art, snap, App.store.peers, opts);
      A.saveArticles(App.articles);
      modal.remove(); App.toast('已重新生成'); router();
    };
  }

  function renderEditorLeft(left, art) {
    left.innerHTML = '';
    left.appendChild(el('div', 'ed-left-title', '文章管理'));
    // 指数切换
    const sel = el('select', 'ed-select');
    T.INDEX_KEYS_ORDER.forEach(k => { const o = el('option', '', T.TEMPLATES[k].label); o.value = k; sel.appendChild(o); });
    sel.value = art.key;
    sel.onchange = () => {
      const nid = A.artId(sel.value, App.store.date, art.period);
      let a = App.articles[nid];
      if (!a) { a = A.generateArticle(sel.value, App.store.date, art.period, App.store.indices[sel.value], App.store.peers); App.articles[nid] = a; A.saveArticles(App.articles); }
      navigate('#/editor/' + nid);
    };
    left.appendChild(sel);
    // 周期切换
    const psel = el('select', 'ed-select');
    ['daily', 'weekly', 'monthly'].forEach(p => { const o = el('option', '', A.periodLabel(p)); o.value = p; psel.appendChild(o); });
    psel.value = art.period;
    psel.onchange = () => {
      const nid = A.artId(art.key, App.store.date, psel.value);
      let a = App.articles[nid];
      if (!a) { a = A.generateArticle(art.key, App.store.date, psel.value, App.store.indices[art.key], App.store.peers); App.articles[nid] = a; A.saveArticles(App.articles); }
      navigate('#/editor/' + nid);
    };
    left.appendChild(psel);
    // 章节目录与开关
    left.appendChild(el('div', 'ed-sub', '章节目录（点击选中，勾选控制显示）'));
    const list = el('div', 'mod-list'); list.id = 'mod-list';
    left.appendChild(list);
    renderModuleList();
    // 未接入模块
    if (art.unavailable && art.unavailable.length) {
      left.appendChild(el('div', 'ed-sub', '未接入模块（自动隐藏）'));
      art.unavailable.forEach(u => left.appendChild(el('div', 'mod-unavailable', `<b>${esc(u.title)}</b><br/><span>${esc(u.reason)}</span>`)));
    }
    // 历史版本
    const versions = A.loadVersions()[art.id] || [];
    if (versions.length) {
      left.appendChild(el('div', 'ed-sub', '历史版本'));
      const vlist = el('div', 'ver-list');
      versions.slice(0, 10).forEach(v => {
        const r = el('div', 'ver-item', esc(v.time.replace('T', ' ').slice(0, 19)));
        const b = el('button', 'btn sm', '恢复');
        b.onclick = () => { if (confirm('恢复该历史版本？当前内容将存入历史版本。')) { const cur = JSON.parse(JSON.stringify(App.articles[art.id])); const versions2 = A.loadVersions(); versions2[art.id].unshift({ time: new Date().toISOString(), article: cur }); A.saveVersions(versions2); App.articles[art.id] = v.article; A.saveArticles(App.articles); App.toast('已恢复'); router(); } };
        r.appendChild(b); vlist.appendChild(r);
      });
      left.appendChild(vlist);
    }
    // 保存到模板
    const tplBtn = el('button', 'btn', '将自定义模块保存到该指数模板');
    tplBtn.onclick = () => {
      const customs = art.modules.filter(m => m.kind === 'custom');
      if (!customs.length) return App.toast('当前文章没有自定义模块', false);
      const ov = A.loadOverrides();
      ov[art.key] = customs.map((m, i) => ({
        persist: true,
        afterSection: i === 0 ? 'dashboard' : (customs[i - 1].afterAnchor || 'watch'),
        afterAnchor: 'watch-' + i,
        module: JSON.parse(JSON.stringify(m))
      }));
      // 简化定位：全部挂在文章末尾（watch 之后），顺序保持
      ov[art.key] = customs.map(m => ({ persist: true, afterSection: 'watch', module: JSON.parse(JSON.stringify(m)) }));
      A.saveOverrides(ov);
      App.toast('已保存到 ' + T.TEMPLATES[art.key].label + ' 模板（生成新文章时自动保留）');
    };
    left.appendChild(tplBtn);
  }

  function renderModuleList() {
    const list = $('#mod-list'); if (!list) return;
    const art = App.articles[App.editId]; if (!art) return;
    list.innerHTML = '';
    art.modules.forEach(m => {
      const row = el('div', 'mod-row' + (m.hidden ? ' off' : '') + (App.selectedModule === m ? ' sel' : '') + (m.kind === 'auto' ? '' : ' custom'));
      const name = m.kind === 'auto' ? m.title : ({ heading: '标题', rich: '富文本', image: '图片', mixed: '图文混排', aux: '辅助' }[m.moduleType] || m.moduleType);
      row.innerHTML = `<span class="mr-drag" draggable="true">⋮⋮</span><span class="mr-name">${esc(name)}${m.locked ? ' 🔒' : ''}${m.kind === 'custom' ? ' ✎' : ''}</span>`;
      const chk = el('input'); chk.type = 'checkbox'; chk.checked = !m.hidden;
      chk.onchange = () => { m.hidden = !chk.checked; markEdit(art); renderEditorBody(); };
      row.appendChild(chk);
      row.onclick = ev => { if (ev.target === chk) return; App.selectedModule = m; renderModuleList(); renderEditorRight($('#ed-right-panel') || document.querySelector('.ed-right'), art); };
      // 拖拽排序
      row.querySelector('.mr-drag').addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/plain', String(art.modules.indexOf(m))); });
      row.addEventListener('dragover', ev => ev.preventDefault());
      row.addEventListener('drop', ev => {
        ev.preventDefault();
        const from = +ev.dataTransfer.getData('text/plain');
        const to = art.modules.indexOf(m);
        if (from === to) return;
        art.modules.splice(to, 0, art.modules.splice(from, 1)[0]);
        markEdit(art); renderEditorBody(); renderModuleList();
      });
      list.appendChild(row);
    });
  }

  function renderEditorBody(mid, art) {
    mid.innerHTML = '';
    const t = el('div', 'ed-date', `数据日期：${A.fmtDate(art.date)}｜文章周期：${A.periodLabel(art.period)}｜数据快照：${esc(App.store.manifest.generatedAt || '')}`);
    mid.appendChild(t);
    const box = renderArticlePreview(art, { editable: true });
    mid.appendChild(box);
    renderModuleList();
  }

  function renderEditorRight(right, art) {
    right.id = 'ed-right-panel';
    right.innerHTML = '';
    const m = App.selectedModule;
    right.appendChild(el('div', 'ed-left-title', '当前模块设置' + (right.classList.contains('collapsed') ? '（已收起）' : '')));
    if (!m) { right.appendChild(el('div', 'muted', '在左侧章节目录或中间预览中选中一个模块。')); return; }
    const name = m.kind === 'auto' ? m.title : ({ heading: '标题', rich: '富文本', image: '图片', mixed: '图文混排', aux: '辅助' }[m.moduleType] || m.moduleType);
    right.appendChild(el('div', 'ed-mod-name', esc(name)));
    if (m.kind === 'auto') {
      // 标题编辑
      const lab = el('label', 'ed-lab', '模块标题');
      const inp = el('input', 'mod-input'); inp.value = m.title;
      inp.onchange = () => { m.title = inp.value; m.locked = true; markEdit(art); renderEditorBody(); };
      right.append(lab, inp);
      // 锁定
      const lk = el('label', 'ed-lab chk'); const lkc = el('input'); lkc.type = 'checkbox'; lkc.checked = !!m.locked;
      lkc.onchange = () => { m.locked = lkc.checked; markEdit(art); renderModuleList(); renderEditorBody(); };
      lk.append(lkc, document.createTextNode('人工编辑锁定（刷新与重新生成不覆盖）'));
      right.appendChild(lk);
      // 图表时间范围
      if ((m.data.charts || []).length) {
        right.appendChild(el('div', 'ed-sub', '图表'));
        const rs = el('select', 'ed-select');
        [['', '默认区间'], ['1y', '近1年'], ['3y', '近3年'], ['5y', '近5年'], ['10y', '近10年']].forEach(([v, l]) => { const o = el('option', '', l); o.value = v; rs.appendChild(o); });
        rs.value = m.data.range || '';
        rs.onchange = () => { m.data.range = rs.value; markEdit(art); renderEditorBody(); };
        right.appendChild(rs);
        right.appendChild(el('p', 'muted small-note', '支持查看大图 / 单张下载 / 隐藏（在预览区图表下方操作）。'));
      }
      // 文案编辑（自动分析文本可改）
      const tl = el('label', 'ed-lab', '分析文案（可编辑，编辑后自动锁定）');
      const ta = el('textarea', 'mod-textarea');
      ta.value = (m.data.texts || []).join('\n');
      ta.onchange = () => { m.data.texts = ta.value.split('\n').filter(Boolean); m.locked = true; markEdit(art); renderEditorBody(); };
      right.append(tl, ta);
    } else {
      right.appendChild(el('p', 'muted', '自定义模块直接在中间预览区编辑。'));
    }
    const del = el('button', 'btn danger', m.kind === 'auto' ? '隐藏模块' : '删除模块');
    del.onclick = () => {
      if (m.kind === 'auto') { m.hidden = true; markEdit(art); }
      else { if (!confirm('确认删除？')) return; art.modules.splice(art.modules.indexOf(m), 1); markEdit(art); }
      App.selectedModule = null; renderEditorBody(); renderEditorRight(right, art);
    };
    right.appendChild(del);
  }

  function showChartModal(c, m) {
    const modal = el('div', 'modal-mask chart-modal');
    const holder = el('div', 'chart-holder modal-holder');
    modal.appendChild(holder);
    document.body.appendChild(modal);
    setTimeout(() => { const inst = Charts.renderChart(c, holder); holder._inst = inst; }, 0);
    modal.onclick = () => modal.remove();
  }

  /* ================= 历史文章 ================= */
  function renderHistory(main) {
    const wrap = el('div', 'page');
    wrap.appendChild(el('div', 'page-title', '历史文章'));
    const filterBar = el('div', 'filter-bar', `
      <select id="hf-key"><option value="">全部指数</option>${T.INDEX_KEYS_ORDER.map(k => `<option value="${k}">${T.TEMPLATES[k].label}</option>`).join('')}</select>
      <select id="hf-period"><option value="">全部周期</option><option value="daily">日报</option><option value="weekly">周报</option><option value="monthly">月报</option></select>
      <select id="hf-status"><option value="">全部状态</option><option value="auto">自动生成</option><option value="editing">编辑中</option><option value="saved">已保存</option><option value="published">已发布</option></select>`);
    wrap.appendChild(filterBar);
    const listWrap = el('div', 'hist-list');
    wrap.appendChild(listWrap);
    function paint() {
      const fk = $('#hf-key').value, fp = $('#hf-period').value, fs = $('#hf-status').value;
      listWrap.innerHTML = '';
      const arts = Object.values(App.articles)
        .filter(a => (!fk || a.key === fk) && (!fp || a.period === fp) && (!fs || a.status === fs))
        .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
      if (!arts.length) { listWrap.appendChild(el('div', 'muted', '暂无文章')); return; }
      arts.forEach(a => {
        const row = el('div', 'hist-row', `
          <div><b>${esc(a.customTitle || a.title)}</b><br/>
          <span class="muted">${T.TEMPLATES[a.key].label} · ${A.fmtDate(a.date)} · ${A.periodLabel(a.period)} · ${esc({ auto: '自动生成', editing: '编辑中', saved: '已保存', published: '已发布' }[a.status])} · 更新 ${esc(a.updatedAt.slice(0, 16).replace('T', ' '))}</span></div>`);
        const acts = el('div', 'hist-actions');
        const mk = (label, fn, cls) => { const b = el('button', 'btn sm ' + (cls || ''), label); b.onclick = fn; return b; };
        acts.append(
          mk('编辑', () => navigate('#/editor/' + a.id), 'primary'),
          mk('复制全文', async () => { try { await Clip.copyRich(Clip.buildRichHTML(a, getChartDefs(a, null)), Clip.buildPlain(a)); App.toast('复制成功'); } catch (e) { App.toast('复制失败', false); } }),
          mk(a.status === 'published' ? '取消发布' : '标记已发布', () => { a.status = a.status === 'published' ? 'saved' : 'published'; A.saveArticles(App.articles); paint(); }),
          mk('删除', () => { if (confirm('确认删除该草稿？')) { delete App.articles[a.id]; A.saveArticles(App.articles); paint(); } }, 'danger')
        );
        row.appendChild(acts);
        listWrap.appendChild(row);
      });
    }
    ['hf-key', 'hf-period', 'hf-status'].forEach(id => { $( '#' + id).onchange = paint; });
    paint();
    main.appendChild(wrap);
  }

  /* ================= 模板管理 ================= */
  function renderTemplates(main) {
    const wrap = el('div', 'page');
    wrap.appendChild(el('div', 'page-title', '模板管理'));
    wrap.appendChild(el('div', 'muted mb', '七套模板独立管理；模板修改仅影响后续生成的文章，历史文章不变。自定义图文保存到模板后，生成新文章时自动保留。'));
    T.INDEX_KEYS_ORDER.forEach(k => {
      const t = T.TEMPLATES[k];
      const ov = A.loadOverrides()[k] || [];
      const card = el('div', 'card tpl-card', `
        <div class="tpl-head"><b>${t.label}</b><span class="muted">${t.name}（${t.code}）</span></div>
        <div class="tpl-secs">${t.sections.map(s => `<span class="tpl-sec">${esc(s.title)}</span>`).join('')}</div>
        <div class="tpl-meta">已保存自定义模块：${ov.length} 个</div>`);
      const acts = el('div', 'tpl-actions');
      const mk = (label, fn, cls) => { const b = el('button', 'btn sm ' + (cls || ''), label); b.onclick = fn; return b; };
      acts.append(
        mk('编辑/查看文章', () => navigate('#/editor/' + A.artId(k, App.store.date, 'daily')), 'primary'),
        mk('清空模板自定义模块', () => { if (confirm('确认清空该模板保存的自定义模块？')) { const o = A.loadOverrides(); delete o[k]; A.saveOverrides(o); router(); } }, 'danger'),
        mk('导出模板配置', () => dlBlob(`template-${k}.json`, new Blob([JSON.stringify({ sections: t.sections, core: t.core, overrides: ov }, null, 2)], { type: 'application/json' }))),
        mk('复制模板为新指数', () => App.toast('新增指数：在 templates.js 中按配置扩展即可，无需改引擎（示例入口预留）'))
      );
      card.appendChild(acts);
      wrap.appendChild(card);
    });
    main.appendChild(wrap);
  }

  /* ================= 数据管理 ================= */
  function renderData(main) {
    const wrap = el('div', 'page');
    wrap.appendChild(el('div', 'page-title', '数据管理'));
    const m = App.store.manifest;
    wrap.appendChild(el('div', 'card', `
      <b>当前快照</b><br/>
      <span class="muted">快照日期：${A.fmtDate(m.date)}｜生成时间：${esc(m.generatedAt || '')} UTC｜失败项：${(m.failures || []).length ? esc(m.failures.join('；')) : '无'}</span>`));
    // 指标来源清单
    const table = el('table', 'src-table');
    table.innerHTML = `<thead><tr><th>数据类别</th><th>来源</th><th>状态</th><th>说明</th></tr></thead><tbody>
      <tr><td>指数行情/日K</td><td>腾讯财经 ifzq.gtimg.cn</td><td class="up">已接入</td><td>7大指数+对比指数，近1600交易日</td></tr>
      <tr><td>盘中实时报价</td><td>腾讯 qt.gtimg.cn</td><td class="up">已接入</td><td>浏览器直连（JSONP）</td></tr>
      <tr><td>PE-TTM 历史（沪深300/科创50/上证指数）</td><td>中证指数有限公司 csindex.com.cn</td><td class="up">已接入</td><td>服务端采集，日线全历史</td></tr>
      <tr><td>PE-TTM（创业板指）</td><td>—</td><td class="down">未接入</td><td>无免费稳定公开接口，接入后自动显示</td></tr>
      <tr><td>PE-TTM（恒生科技/纳指100/标普500）</td><td>—</td><td class="down">未接入</td><td>需指数公司或授权数据源</td></tr>
      <tr><td>Forward PE / 一致预期</td><td>—</td><td class="down">未接入（增强模块）</td><td>需付费授权，不允许虚构盈利预测</td></tr>
      <tr><td>VIX / VXN</td><td>FRED（CBOE 收盘值）</td><td class="up">已接入</td><td>1990年至今</td></tr>
      <tr><td>美债收益率/实际利率/期限利差</td><td>FRED（DGS10/DGS2/DFII10/T10Y2Y）</td><td class="up">已接入</td><td>每日</td></tr>
      <tr><td>美元指数</td><td>FRED（DTWEXBGS 广义贸易加权）</td><td class="up">已接入</td><td>每日，口径已标注</td></tr>
      <tr><td>核心CPI/核心PCE/失业率</td><td>FRED（CPILFESL/PCEPILFE/UNRATE）</td><td class="up">已接入</td><td>月度</td></tr>
      <tr><td>美国高收益债信用利差</td><td>FRED（BAMLH0A0HYM2）</td><td class="up">已接入</td><td>每日</td></tr>
      <tr><td>ETF份额/净申赎（估算）</td><td>腾讯财经基金份额字段（Actions 逐日积累）</td><td class="up">已接入</td><td>净申赎=份额变化×收盘价估算，份额历史逐日积累满5个交易日后展示</td></tr>
      <tr><td>全A涨跌家数/市场广度</td><td>新浪财经全市场快照</td><td class="up">已接入</td><td>收盘后采集约5500只A股，逐日积累</td></tr>
      <tr><td>行业涨跌排行</td><td>中证一级行业指数日线</td><td class="up">已接入</td><td>10个一级行业</td></tr>
      <tr><td>融资融券余额</td><td>东方财富两融历史</td><td class="up">已接入</td><td>沪深合计，全历史</td></tr>
      <tr><td>南向资金</td><td>东方财富陆港通资金历史</td><td class="up">已接入</td><td>沪港通+深港通下港股通合计净买入</td></tr>
      <tr><td>全A估值温度（中位PE/PB/破净率/中位换手）</td><td>新浪财经全市场快照自带字段计算（平替方案）</td><td class="up">已接入</td><td>全A口径非指数官方PE；走势图需估值历史积累满5个交易日</td></tr>
      <tr><td>成分集中度/龙头权重（A股四指数）</td><td>天天基金F10 跟踪ETF季报前十大持仓（平替方案）</td><td class="up">已接入</td><td>ETF持仓口径非官方权重，季度更新；覆盖创业板指/科创50/沪深300/上证综指</td></tr>
      <tr><td>恒生科技/纳指/标普权重集中度</td><td>—</td><td class="down">未接入</td><td>QDII基金不披露持仓明细；Invesco/SSGA 官方文件被反爬拦截（406/404）</td></tr>
      <tr><td>创业板/科创50/恒生科技/纳指/标普 PE-TTM 百分位与 ROE</td><td>蛋卷（雪球）指数估值接口（平替方案）</td><td class="up">已接入</td><td>含 PE/PB 历史百分位与 ROE，口径非指数公司官方（已标注）；上证/沪深300/科创50另有中证官方PE</td></tr>
      <tr><td>制造业PMI（宏观景气）</td><td>国家统计局（东方财富数据中心）（平替方案）</td><td class="up">已接入</td><td>替代付费成分股盈利增速，作盈利前瞻景气指标</td></tr>
      <tr><td>北向资金</td><td>—</td><td class="down">不再披露</td><td>交易所已停止披露北向净买入，东财仅残留部分字段，不采用</td></tr>
      <tr><td>成分股财务/盈利增速/ROE</td><td>—</td><td class="down">未接入（P1）</td><td>需逐股财报聚合或授权数据源，工期较长</td></tr>
      <tr><td>行业权重/行业贡献/集中度</td><td>—</td><td class="down">未接入</td><td>中证权重文件接口403，需授权数据源</td></tr>
    </tbody>`;
    wrap.appendChild(table);
    const acts = el('div', 'tpl-actions');
    const b1 = el('button', 'btn', '手动刷新全部数据'); b1.onclick = async () => { await boot(true); App.toast('已刷新'); router(); };
    const b2 = el('button', 'btn', '导出本地快照缓存'); b2.onclick = () => { const c = localStorage.getItem('giw.snapshots.v1') || '{}'; dlBlob('giw-snapshots.json', new Blob([c], { type: 'application/json' })); };
    const b3 = el('button', 'btn', '清除本地缓存'); b3.onclick = () => { if (confirm('清除本地快照缓存（文章草稿保留）？')) { localStorage.removeItem('giw.snapshots.v1'); App.toast('已清除'); boot(true); } };
    acts.append(b1, b2, b3);
    wrap.appendChild(acts);
    wrap.appendChild(el('div', 'muted mt', '每日自动更新由 GitHub Actions 定时执行（A股 16:30 / 港股 18:00 / 美股次日 07:30 北京时间，按交易日历自适应）；非交易日不生成新行情；采集失败自动重试并保留上一有效快照。如需按需单项刷新，可到仓库 Actions 页选「Update Data」→ Run workflow，在 only 下拉框中选择 breadth/industry/etf/margin/southbound/pe/holdings/eva/macro 单项执行（不会触发限流）。'));
    main.appendChild(wrap);
  }

  /* ================= 系统设置 ================= */
  function renderSettings(main) {
    const wrap = el('div', 'page');
    wrap.appendChild(el('div', 'page-title', '系统设置'));
    const card = el('div', 'card');
    card.innerHTML = `
      <label class="set-row">默认文章周期
        <select id="set-period"><option value="daily">日报</option><option value="weekly">周报</option><option value="monthly">月报</option></select></label>
      <label class="set-row">图表导出倍率
        <select id="set-scale"><option value="2">2倍（默认，公众号推荐）</option><option value="3">3倍</option></select></label>
      <p class="muted">设置保存在本机浏览器。数据更新调度由仓库 Actions 定时任务完成，本页不提供密钥等敏感配置（无服务器端）。</p>`;
    const saved = JSON.parse(localStorage.getItem('giw.settings.v1') || '{}');
    card.querySelector('#set-period').value = saved.period || 'daily';
    card.querySelector('#set-scale').value = saved.scale || '2';
    ['set-period', 'set-scale'].forEach(id => {
      card.querySelector('#' + id).onchange = () => {
        localStorage.setItem('giw.settings.v1', JSON.stringify({
          period: card.querySelector('#set-period').value,
          scale: card.querySelector('#set-scale').value
        }));
        App.toast('设置已保存');
      };
    });
    wrap.appendChild(card);
    wrap.appendChild(el('div', 'card muted', `
      <b>关于</b><br/>
      本系统为纯前端 + GitHub Actions 定时采集架构：不调用任何 AI 模型、不产生 Token 费用；所有文案由确定性规则引擎生成、可追溯至具体阈值；所有数据来自公开接口，缺失即隐藏、不虚构。
      微信公众号编辑器可能过滤部分样式或图片，粘贴后请实际预览；若图片未完整粘贴，请使用「下载全部图表」按正文顺序插入。`));
    main.appendChild(wrap);
  }

  /* ================= 启动 ================= */
  async function boot(isRefresh) {
    const loading = $('#main');
    try {
      App.store = await Store.loadAll((key, ok, done, total) => {
        if (loading && loading.innerHTML !== undefined) {
          loading.innerHTML = '<div class="loading">正在加载数据快照…<br/><span style="font-size:12px;color:#89919D">'
            + (typeof done === 'number' ? ('已完成 ' + done + ' / ' + total + ' 个指数（约 2MB，首次加载后浏览器会缓存）') : '') + '</span></div>';
        }
      });
      T.INDEX_KEYS_ORDER = Store.INDEX_KEYS;
      // 快照更新后自动刷新当日未发布文章的自动模块（保留人工内容与自定义模块）
      Object.values(App.articles).forEach(art => {
        if (art.date !== App.store.date || art.status === 'published') return;
        const snap = App.store.indices[art.key];
        if (!snap) return;
        const gen = (snap.updated || App.store.manifest.generatedAt);
        if (art.ctxMeta && art.ctxMeta.generatedAt === gen) return;
        App.articles[art.id] = A.regenerate(art, snap, App.store.peers, { keepText: true });
      });
      A.saveArticles(App.articles);
      router();
    } catch (e) {
      if (loading) loading.innerHTML = `<div class="page"><div class="card" style="max-width:560px;margin:60px auto;">
        <h3 style="margin-top:0">数据快照不可用</h3>
        <p class="muted">${esc(e.message)}</p>
        <p class="muted">若首次访问，请稍候 10 秒后点击重试；持续失败可尝试强制刷新（Cmd/Ctrl+Shift+R）。</p>
        <button class="btn primary" onclick="location.reload()">重试</button></div></div>`;
    }
  }

  window.addEventListener('hashchange', router);
  // 30 秒自动保存草稿
  setInterval(() => {
    if (App.editId && App.articles[App.editId]) { A.saveArticles(App.articles); }
  }, 30000);

  global.App = App;
  global.bootApp = boot;
})(window);
