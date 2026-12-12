/* 微信公众号富文本导出：内联 CSS + 静态图表图片（2倍分辨率）。
 * Clipboard API 同时写入 text/html 与 text/plain；失败时给出降级方案。 */
(function (global) {
  'use strict';

  const F = {
    p: 'font-size:16px;line-height:1.8;color:#333333;margin:0 0 12px 0;letter-spacing:0.5px;',
    h1: 'font-size:20px;line-height:1.6;color:#B89B60;font-weight:bold;margin:28px 0 14px 0;',
    h2: 'font-size:17px;line-height:1.6;color:#202938;font-weight:bold;margin:22px 0 10px 0;border-left:3px solid #B89B60;padding-left:10px;',
    note: 'font-size:12px;line-height:1.7;color:#89919D;margin:4px 0 10px 0;',
    small: 'font-size:11.5px;line-height:1.7;color:#89919D;margin:3px 0;',
    fig: 'font-size:12px;color:#89919D;text-align:center;margin:2px 0 14px 0;',
    img: 'max-width:100%;height:auto;display:block;margin:10px auto;'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* 把应用内 HTML 转成公众号兼容结构：
   * CSS grid/flex 会被微信编辑器剥离 → 指标卡片、五段式估值条改写为 <table> + 全内联样式。
   * 表格是公众号粘贴保留度最高的布局结构。 */
  function convertToWechat(html) {
    const wrap = document.createElement('div');
    wrap.innerHTML = html || '';
    // 指标卡片网格 → 表格（每行 2 个，适配手机宽度）
    wrap.querySelectorAll('.metric-grid').forEach(grid => {
      const cards = [...grid.querySelectorAll('.metric-card')];
      if (!cards.length) { grid.remove(); return; }
      const table = document.createElement('table');
      table.setAttribute('style', 'width:100%;border-collapse:separate;border-spacing:5px 5px;margin:10px 0;');
      for (let i = 0; i < cards.length; i += 2) {
        const tr = document.createElement('tr');
        for (let j = i; j < i + 2; j++) {
          const td = document.createElement('td');
          td.setAttribute('style', 'width:50%;background:#FBFAF7;border:1px solid #F0EBE0;padding:8px 10px;text-align:center;vertical-align:top;');
          if (j < cards.length) {
            const c = cards[j];
            const label = c.querySelector('.mc-label'), value = c.querySelector('.mc-value'), hint = c.querySelector('.mc-hint');
            const cls = value && value.className.includes('up') ? '#C0504D' : value && value.className.includes('down') ? '#1F7A57' : '#333333';
            td.innerHTML = `<div style="font-size:12px;color:#89919D;line-height:1.5;">${label ? label.textContent : ''}</div>`
              + `<div style="font-size:15px;font-weight:bold;line-height:1.6;color:${cls};">${value ? value.textContent : '—'}</div>`
              + (hint && hint.textContent ? `<div style="font-size:10px;color:#B0B6BF;line-height:1.5;">${hint.textContent}</div>` : '');
          } else {
            td.setAttribute('style', td.getAttribute('style') + 'visibility:hidden;');
          }
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      grid.replaceWith(table);
    });
    // 五段式估值条 → 表格 + 当前行
    wrap.querySelectorAll('.pe-band-wrap').forEach(bw => {
      const band = bw.querySelector('.pe-band');
      const note = bw.querySelector('.pe-band-note');
      const segs = [...(band ? band.querySelectorAll('.seg') : [])];
      const marker = band ? band.querySelector('.marker') : null;
      const t = document.createElement('table');
      t.setAttribute('style', 'width:100%;border-collapse:separate;border-spacing:2px 0;margin:10px 0;');
      const tr = document.createElement('tr');
      segs.forEach(sg => {
        const td = document.createElement('td');
        const cur = sg.className.includes('cur');
        td.setAttribute('style', 'width:20%;text-align:center;padding:6px 0;font-size:11px;color:' + (cur ? '#B89B60;font-weight:bold;background:#F5EFE3;border:1px solid #B89B60;' : '#7A6B4F;background:#EFE9DB;') + 'border-radius:3px;');
        td.textContent = sg.textContent;
        tr.appendChild(td);
      });
      t.appendChild(tr);
      const markerHtml = marker ? `<div style="font-size:12px;color:#B89B60;font-weight:bold;text-align:center;margin:6px 0 2px;">▲ 当前位置：${marker.querySelector('.val') ? marker.querySelector('.val').textContent : ''}</div>` : '';
      bw.replaceWith(Object.assign(document.createElement('div'), { innerHTML: markerHtml + t.outerHTML + (note ? `<div style="font-size:12px;color:#89919D;text-align:center;margin:4px 0 10px;">${esc(note.textContent)}</div>` : '') }));
    });
    // 表格类数据 → 已是 div 结构时补内联（粗略）：无处理
    return wrap.innerHTML;
  }

  // 离屏渲染所有图表为 PNG dataURL（带缓存）
  const chartCache = {};
  function chartPNG(def, key) {
    if (chartCache[key]) return chartCache[key];
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:720px;';
    document.body.appendChild(holder);
    try {
      const inst = Charts.renderChart(def, holder);
      const url = inst.getDataURL({ pixelRatio: 2, backgroundColor: '#FFFFFF' });
      inst.dispose();
      chartCache[key] = url;
      return url;
    } finally { holder.remove(); }
  }

  function renderAutoData(article, opts) {
    // 把自动模块数据渲染为内联样式 HTML
    let html = '';
    const d = article.data;
    html += `<p style="${F.p}">${convertToWechat(d.lead || '')}</p>`;
    return html;
  }

  // 自动模块 → 内联 HTML（含图表 PNG）
  function autoSectionHTML(mod, seq, opts) {
    const d = mod.data;
    let html = `<section>`;
    html += `<h2 style="${F.h1}">${esc(String(seq).padStart(2, '0'))} ${esc(mod.title)}</h2>`;
    html += `<p style="${F.p}">${d.lead || ''}</p>`;
    (d.charts || []).forEach((c, i) => {
      const src = chartPNG(c, mod.id + ':' + c.title);
      html += `<img src="${src}" style="${F.img}" alt="${esc(c.title)}"/>`;
      html += `<p style="${F.fig}">图${seq}-${i + 1}：${esc(c.title)}${c.unit ? '（单位：' + esc(c.unit) + '）' : ''}${c.range ? '，区间：' + esc(c.range) : ''}｜数据截止：${esc(Article.fmtDate(mod.data.tradeDate || ''))}｜来源：${esc(c.source || '腾讯财经/中证指数/FRED 公开数据')}</p>`;
    });
    (d.notes || []).forEach(n => { html += `<p style="${F.note}">※ ${esc(n)}</p>`; });
    html += `</section>`;
    return html;
  }

  // 自定义模块 → 内联 HTML
  function customHTML(mod) {
    switch (mod.moduleType) {
      case 'heading': {
        const tag = { h1: ['h2', F.h1], h2: ['h3', F.h2], h3: ['h4', 'font-size:16px;font-weight:bold;color:#202938;margin:16px 0 8px 0;'] }[mod.level || 'h2'];
        const idx = mod.autoNumber ? `${String(mod._seq || 1)}. ` : '';
        return `<${tag[0]} style="${tag[1]}">${esc(idx)}${esc(mod.text || '')}</${tag[0]}>`;
      }
      case 'rich': return `<div style="${F.p}">${mod.html || ''}</div>`;
      case 'image': {
        let h = '';
        (mod.images || []).forEach(im => { h += `<img src="${im.src}" style="${F.img}"/>`; });
        if (mod.caption) h += `<p style="${F.fig}">${esc(mod.caption)}${mod.source ? '｜来源：' + esc(mod.source) : ''}</p>`;
        return h;
      }
      case 'mixed': {
        let h = mod.title ? `<h3 style="${F.h2}">${esc(mod.title)}</h3>` : '';
        h += `<div style="${F.p}">${mod.html || ''}</div>`;
        (mod.images || []).forEach(im => { h += `<img src="${im.src}" style="${F.img}"/>`; });
        return h;
      }
      case 'aux': {
        if (mod.auxType === 'hr') return `<hr style="border:none;border-top:1px solid #E8EBF0;margin:18px 0;"/>`;
        const bg = mod.auxType === 'risk' ? '#FDF6F3;border-left:3px solid #C0504D;' : mod.auxType === 'tip' ? '#F5EFE3;border-left:3px solid #B89B60;' : '#F7F8FA;border-left:3px solid #89919D;';
        return `<blockquote style="font-size:14px;line-height:1.8;color:#202938;background:${bg}padding:10px 12px;margin:12px 0;border-radius:4px;">${esc(mod.text || '')}</blockquote>`;
      }
      default: return '';
    }
  }

  function footerHTML(footer) {
    let h = `<hr style="border:none;border-top:1px solid #E8EBF0;margin:24px 0 12px 0;"/>`;
    h += `<p style="${F.h2}">数据来源及统计口径</p>`;
    h += `<p style="${F.small}"><b>数据来源</b></p>`;
    (footer.sources || []).forEach(s => { h += `<p style="${F.small}">· ${esc(s)}</p>`; });
    h += `<p style="${F.small}"><b>统计口径</b></p>`;
    (footer.calibers || []).forEach(s => { h += `<p style="${F.small}">· ${esc(s)}</p>`; });
    h += `<p style="${F.small}"><b>数据日期</b></p>`;
    (footer.dates || []).forEach(s => { h += `<p style="${F.small}">· ${esc(s)}</p>`; });
    h += `<p style="${F.small}"><b>风险提示</b><br/>${esc(footer.risk || '')}</p>`;
    return h;
  }

  /* 全文富文本 */
  function buildRichHTML(article, chartDefs, opts) {
    opts = opts || {};
    let html = `<div style="max-width:677px;margin:0 auto;font-family:-apple-system,'PingFang SC','Helvetica Neue',Arial,sans-serif;">`;
    if (!opts.onlyBody) html += `<h1 style="${F.h1}">${esc(article.customTitle || article.title)}</h1>`;
    let seq = 0;
    article.modules.forEach(m => {
      if (m.hidden) return;
      if (m.kind === 'auto') {
        seq++;
        const def = chartDefs[m.id];
        const d = m.data || {};
        let s = `<section>`;
        s += `<h2 style="${F.h1}">${esc(String(seq).padStart(2, '0'))} ${esc(m.title)}</h2>`;
        s += `<div style="${F.p}">${convertToWechat(d.lead || '')}</div>`;
        (def || []).forEach((c, i) => {
          const src = chartPNG(c, m.id + ':' + c.title);
          s += `<img src="${src}" style="${F.img}" alt="${esc(c.title)}"/>`;
          s += `<p style="${F.fig}">图${String(seq).padStart(2, '0')}-${i + 1} ${esc(c.title)}${c.unit ? '（' + esc(c.unit) + '）' : ''}｜区间：${esc(c.range || '—')}｜来源：腾讯财经/中证指数/FRED 公开数据</p>`;
        });
        (d.texts || []).forEach(t => { s += `<p style="${F.p}">${esc(t)}</p>`; });
        (d.notes || []).forEach(n => { s += `<p style="${F.note}">※ ${esc(n)}</p>`; });
        s += `</section>`;
        html += s;
      } else {
        m._seq = seq + 1;
        html += customHTML(m);
      }
    });
    if (!opts.onlyBody) html += footerHTML(article.footer);
    html += `</div>`;
    return html;
  }

  function buildPlain(article) {
    let t = (article.customTitle || article.title) + '\n\n';
    let seq = 0;
    article.modules.forEach(m => {
      if (m.hidden) return;
      if (m.kind === 'auto') {
        seq++;
        t += `${seq}. ${m.title}\n`;
        (m.data.texts || []).forEach(x => { t += x + '\n'; });
      } else if (m.text) { t += m.text + '\n'; }
    });
    t += '\n' + (article.footer.risk || '');
    return t;
  }

  async function copyRich(html, plain) {
    try {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' })
        })]);
        return true;
      }
      throw new Error('ClipboardItem 不可用');
    } catch (e) {
      // 降级：execCommand('copy') 富文本
      const wrap = document.createElement('div');
      wrap.contentEditable = 'true';
      wrap.style.cssText = 'position:fixed;left:-9999px;top:0;';
      wrap.innerHTML = html;
      document.body.appendChild(wrap);
      const range = document.createRange();
      range.selectNodeContents(wrap);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      const ok = document.execCommand('copy');
      sel.removeAllRanges(); wrap.remove();
      if (ok) return true;
      throw e;
    }
  }

  function downloadBlob(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function downloadHTML(article, chartDefs) {
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>' + esc(article.customTitle || article.title) + '</title></head><body style="margin:0;background:#F7F8FA;">' + buildRichHTML(article, chartDefs) + '</body></html>';
    downloadBlob((article.customTitle || article.title).replace(/[\\/:*?"<>|]/g, '_') + '.html', new Blob([html], { type: 'text/html;charset=utf-8' }));
  }

  function downloadCharts(article, chartDefs) {
    let i = 0;
    const jobs = [];
    Object.keys(chartDefs).forEach(mid => {
      (chartDefs[mid] || []).forEach((c, ci) => {
        jobs.push(() => {
          const png = chartPNG(c, mid + ':' + c.title);
          fetch(png).then(r => r.blob()).then(b => downloadBlob(`图${++i}-${c.title.replace(/[\\/:*?"<>|]/g, '')}.png`, b));
        });
      });
    });
    (function run() { if (!jobs.length) return; jobs.shift()(); setTimeout(run, 300); })();
  }

  function downloadImage(mod, idx) {
    const im = (mod.images || [])[idx];
    if (!im) return;
    fetch(im.src).then(r => r.blob()).then(b => downloadBlob(`image-${idx + 1}.png`, b));
  }

  global.Clip = { buildRichHTML, buildPlain, copyRich, downloadHTML, downloadCharts, downloadImage, chartPNG };
})(window);
