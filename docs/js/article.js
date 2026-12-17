/* 文章生成引擎：快照 → 指标上下文 → 规则文案 → 模块化文章。
 * 自动数据模块与人工编辑模块分离存储；生成确定性、可追溯。 */
(function (global) {
  'use strict';
  const LS_ART = 'giw.articles.v1', LS_TPL = 'giw.templateOverrides.v1', LS_VER = 'giw.articleVersions.v1';

  function periodLabel(period) { return { daily: '日报', weekly: '周报', monthly: '月报' }[period] || '日报'; }
  function periodUnit(period) { return { daily: '日', weekly: '周', monthly: '月' }[period] || '日'; }
  function periodScale(period) { return { daily: 1, weekly: 5, monthly: 21 }[period] || 1; }

  /* ---------- 指标上下文 ---------- */
  function buildCtx(key, snap, peersData, period) {
    const daily = snap.daily || [];
    const dates = daily.map(r => r[0]), closes = daily.map(r => r[2]);
    const scale = periodScale(period), unit = periodUnit(period);
    const amounts = key === 'hstech' ? null : Calc.amountSeries(daily); // 港股K线量纲不同，恒生科技不估算成交额
    const rsiArr = Calc.rsiSeries(closes, 14);
    const ctx = {
      key, name: snap.name, code: snap.code, market: snap.market,
      dates, closes, amounts, daily,
      tradeDate: snap.tradeDate || (dates.length ? dates[dates.length - 1] : ''),
      updated: snap.updated,
      period, unit, scale,
      quote: snap.quote || {},
      pe: snap.pe || null,
      fred: snap.fred || null,
      peExtra: snap.peExtra || null,
      rsi: Calc.last(rsiArr),
      bias60: Calc.bias(closes, 60),
      vol: Calc.annualVol(closes, 244),
      drawdown: Calc.drawdown(dates, closes, 244),
      chgPct: snap.quote && snap.quote.chgPct !== undefined ? snap.quote.chgPct / 100 : Calc.periodReturn(closes, 1),
      amountPct5y: amounts ? Calc.percentile(amounts.filter(a => a !== null), 5 * 244 * scale) : null,
      amountNow: amounts ? Calc.last(amounts) : null,
      amountPrev: amounts && amounts.length > 1 ? amounts[amounts.length - 2] : null,
      ma20: Calc.ma(closes, 20), ma60: Calc.ma(closes, 60), ma250: Calc.ma(closes, 250),
      relatives: []
    };
    // 对比指数归一化
    const t = global.Templates.TEMPLATES[key];
    (t.peers || []).forEach(pc => {
      const p = peersData && peersData[pc];
      if (p && p.closes && p.closes.length > 60) ctx.relatives.push({ code: pc, name: p.name, dates: p.dates, closes: p.closes });
    });
    // 免费扩展数据（Actions 采集的独立文件）
    const S = (global.App && global.App.store) || {};
    ctx.flows = S.flows || null;
    ctx.margin = S.margin || null;
    ctx.southbound = S.southbound || null;
    ctx.breadthHist = S.breadthHist || null;
    ctx.valuationHist = S.valuationHist || null;
    ctx.eva = S.indexEva && S.indexEva.byKey ? S.indexEva.byKey[key] : null;
    ctx.macro = S.macro || null;
    const isCN = ['cyb', 'kc50', 'hs300', 'szzs'].includes(key);
    ctx.breadth = isCN && S.marketCN && S.marketCN.breadth ? Object.assign({ date: S.marketCN.date }, S.marketCN.breadth) : null;
    ctx.valuation = isCN && S.marketCN && S.marketCN.breadth && S.marketCN.breadth.valuation ? S.marketCN.breadth.valuation : null;
    ctx.holdings = isCN && S.holdings && S.holdings[key] ? S.holdings[key] : null;
    ctx.industry = isCN && S.industry && S.industry.industries ? S.industry : null;
    // PE 百分位（3年/5年/10年窗口，样本不足返回 null）
    if (ctx.pe && ctx.pe.series && ctx.pe.series.length) {
      const vals = ctx.pe.series.map(r => r.v), cur = Calc.last(vals);
      ctx.peNow = cur;
      ctx.pePct = { y3: Calc.percentile(vals, 3 * 244), y5: Calc.percentile(vals, 5 * 244), y10: Calc.percentile(vals, 10 * 244) };
      ctx.peMedian = { y3: Calc.quantile(vals.slice(-3 * 244), 0.5), y5: Calc.quantile(vals.slice(-5 * 244), 0.5), y10: Calc.quantile(vals, 0.5) };
      ctx.peQ = { p20: Calc.quantile(vals, 0.2), p80: Calc.quantile(vals, 0.8) };
      ctx.pePrev = vals.length > 1 ? vals[vals.length - 2] : null;
      ctx.peWeekAgo = vals.length > 5 ? vals[vals.length - 6] : null;
    }
    return ctx;
  }

  function fmtDate(d) {
    const s = d ? String(d) : '';
    if (/^\d{8}$/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
    return s.slice(0, 10);
  }
  function chgClass(v) { return v === null || v === undefined ? '' : (v >= 0 ? 'up' : 'down'); }

  /* ---------- 五段式百分位条 ---------- */
  function bandHTML(pct, valLabel) {
    if (pct === null || pct === undefined) return '<div class="pe-band muted">估值历史样本不足，暂不输出百分位</div>';
    const pos = Math.max(0, Math.min(100, pct));
    const band = Calc.bandOf(pct);
    return `<div class="pe-band-wrap">
      <div class="pe-band">
        ${['极低', '偏低', '适中', '偏高', '极高'].map(b => `<div class="seg${b === band ? ' cur' : ''}"><span>${b}</span></div>`).join('')}
        <div class="marker" style="left:${pos}%"><div class="arrow">▲</div><div class="val">${Calc.pctPoint(pct)}%</div></div>
      </div>
      ${valLabel ? `<div class="pe-band-note">${valLabel}</div>` : ''}
    </div>`;
  }

  /* ---------- 指标卡片 ---------- */
  function metricCards(items) {
    return `<div class="metric-grid">${items.map(raw => {
      const m = Array.isArray(raw) ? { label: raw[0], value: raw[1], cls: raw[2] } : raw;
      const val = m.value === undefined || m.value === null ? '—' : m.value;
      return `
      <div class="metric-card${m.missing ? ' missing' : ''}">
        <div class="mc-label">${m.label}</div>
        <div class="mc-value ${m.cls || ''}">${val}</div>
        <div class="mc-hint">${m.hint || ''}</div>
      </div>`;
    }).join('')}</div>`;
  }

  /* ---------- 各 section 建造器（返回 {title, html, charts:[def...], texts:[...]}） ---------- */
  function buildSection(ctx, sec, articleMeta) {
    const dateKey = articleMeta.dateKey;
    const T = [];
    switch (sec.type) {
      case 'dashboard': return buildDashboard(ctx, dateKey);
      case 'core': return buildCore(ctx, dateKey);
      case 'perf': return buildPerf(ctx, dateKey, sec);
      case 'valuation': return buildValuation(ctx, dateKey);
      case 'sentiment': return buildSentiment(ctx, dateKey, sec);
      case 'trend': return buildTrend(ctx, dateKey);
      case 'macro': return buildMacro(ctx, dateKey);
      case 'flow': return buildFlow(ctx, dateKey);
      case 'southflow': return buildSouthflow(ctx, dateKey);
      case 'market': return buildMarket(ctx, dateKey);
      case 'structure': case 'growth':
        return buildStructure(ctx, dateKey, sec);
      case 'watch': return buildWatch(ctx);
      default: return null;
    }
  }

  function buildDashboard(ctx, dateKey) {
    const t = global.Templates.TEMPLATES[ctx.key];
    const defs = global.Templates.CORE_DEFS;
    const items = t.core.map(id => {
      const def = defs[id] || { label: id };
      let value = null, cls = '', missing = false;
      switch (id) {
        case 'pePct':
          if (ctx.pePct && ctx.pePct.y5 !== null) { value = Calc.pctPoint(ctx.pePct.y5) + '%（' + Calc.bandOf(ctx.pePct.y5) + '）'; cls = chgClass(50 - ctx.pePct.y5); }
          else if (ctx.eva && ctx.eva.pePct !== null && ctx.eva.pePct !== undefined) { value = Calc.pctPoint(ctx.eva.pePct * 100) + '%（' + Calc.bandOf(ctx.eva.pePct * 100) + '）'; cls = chgClass(50 - ctx.eva.pePct * 100); }
          else { missing = true; value = '未接入'; }
          break;
        case 'growth':
          if (ctx.eva && ctx.eva.roe) { value = 'ROE ' + Calc.pctPoint(ctx.eva.roe * 100) + '%'; cls = ctx.eva.roe >= 0.1 ? 'up' : ''; }
          else { missing = true; value = '未接入'; }
          break;
        case 'pmi': {
          const m = ctx.macro && ctx.macro.latest;
          if (m && m.make) { value = Calc.num(m.make, 1); cls = m.make >= 50 ? 'up' : 'down'; }
          else { missing = true; value = '未接入'; }
          break;
        }
        case 'equityBond':
          if (ctx.eva && ctx.eva.pe) { value = Calc.num(100 / ctx.eva.pe, 2) + '%'; }
          else { missing = true; value = '未接入'; }
          break;
        case 'heat': case 'amount':
          if (ctx.amountPct5y !== null) { value = Calc.pctPoint(ctx.amountPct5y) + '%（' + Calc.bandOf(ctx.amountPct5y) + '）'; }
          else { missing = true; value = '未接入'; }
          break;
        case 'maTrend': {
          if (ctx.ma20 && ctx.ma60) {
            const strong = ctx.closes[ctx.closes.length - 1] > ctx.ma20 && ctx.ma20 > ctx.ma60;
            const weak = ctx.closes[ctx.closes.length - 1] < ctx.ma20 && ctx.ma20 < ctx.ma60;
            value = strong ? '偏强' : weak ? '偏弱' : '分化'; cls = strong ? 'up' : weak ? 'down' : '';
          } else { missing = true; value = '—'; }
          break;
        }
        case 'usReal': {
          const r = ctx.fred && ctx.fred.dfii10 ? Calc.last(ctx.fred.dfii10) : null;
          if (r !== null) value = Calc.num(r, 2) + '%'; else { missing = true; value = '未接入'; }
          break;
        }
        case 'vix': case 'vxn': {
          const k = id === 'vix' ? 'vix' : 'vxn';
          const s = ctx.fred && ctx.fred[k];
          if (s && s.length) { const v = Calc.last(s.map(x => x.v)); const p = Calc.percentile(s.map(x => x.v), 5 * 244); value = Calc.num(v, 2) + (p !== null ? '（' + Calc.pctPoint(p) + '%分位）' : ''); }
          else { missing = true; value = '未接入'; }
          break;
        }
        case 'hyOas': {
          const s = ctx.fred && ctx.fred.hyOas;
          if (s && s.length) { const v = Calc.last(s.map(x => x.v)); value = Calc.num(v, 2) + '%'; }
          else { missing = true; value = '未接入'; }
          break;
        }
        case 'etfFlow': {
          const fl = ctx.flows && ctx.flows[ctx.key];
          if (fl && fl.d5 !== null && fl.d5 !== undefined) { value = Calc.signedPoint(fl.d5, 2) + ' 亿（5日）'; cls = chgClass(fl.d5); }
          else { missing = true; value = '积累中'; }
          break;
        }
        case 'southbound': {
          const s = ctx.southbound;
          if (s && s.length) { const d5 = +s.slice(-5).reduce((a, b) => a + b.netBuy, 0).toFixed(1); value = Calc.signedPoint(d5, 1) + ' 亿（5日）'; cls = chgClass(d5); }
          else { missing = true; value = '未接入'; }
          break;
        }
        case 'breadth': {
          if (ctx.breadth && ctx.breadth.total) { value = Calc.pctPoint(ctx.breadth.upRatio / 100) + '（' + ctx.breadth.up + '涨/' + ctx.breadth.down + '跌）'; }
          else { missing = true; value = '未接入'; }
          break;
        }
        default: missing = true; value = '未接入';
      }
      return { label: def.label, value, hint: def.hint || '', cls, missing };
    });
    return {
      title: '核心指标看板',
      html: `<p class="sec-lead">本期${periodLabel(ctx.period)}核心指标一览（${ctx.name} · ${ctx.code}，数据截至 ${fmtDate(ctx.tradeDate)}）。</p>`
        + metricCards(items),
      charts: [], texts: []
    };
  }

  function buildCore(ctx, dateKey) {
    // 信号收集（按优先级）
    const signals = [];
    // 1) 极端区间
    if (ctx.pePct && ctx.pePct.y5 !== null) {
      const p = ctx.pePct.y5;
      if (p >= 80 || p <= 20) signals.push({ priority: 'extreme', metric: 'pe', text: `估值进入极端区间：PE-TTM 处于近5年 ${Calc.pctPoint(p)}% 的${p >= 80 ? '极高' : '极低'}分位。` });
    }
    if (ctx.amountPct5y !== null && (ctx.amountPct5y >= 80 || ctx.amountPct5y <= 20)) {
      signals.push({ priority: 'extreme', metric: 'amount', text: `成交活跃度进入极端区间：估算成交额百分位 ${Calc.pctPoint(ctx.amountPct5y)}%（${ctx.amountPct5y >= 80 ? '显著放量' : '显著缩量'}）。` });
    }
    // 2) 财报/宏观（未接入则跳过）
    // 3) 趋势状态变化（对比上一交易日 MA 结构）
    if (ctx.ma20 && ctx.ma60 && ctx.closes.length > 61) {
      const c = Calc.last(ctx.closes), cPrev = ctx.closes[ctx.closes.length - 2];
      const prev = (cPrev > ctx.ma20 && ctx.ma20 > ctx.ma60) ? 'strong' : (cPrev < ctx.ma20 && ctx.ma20 < ctx.ma60) ? 'weak' : 'mixed';
      const now = (c > ctx.ma20 && ctx.ma20 > ctx.ma60) ? 'strong' : (c < ctx.ma20 && ctx.ma20 < ctx.ma60) ? 'weak' : 'mixed';
      if (prev !== now) signals.push({ priority: 'trendChange', metric: 'trend', text: `趋势状态变化：均线结构由「${{ strong: '偏强', weak: '偏弱', mixed: '分化' }[prev]}」转为「${{ strong: '偏强', weak: '偏弱', mixed: '分化' }[now]}」。` });
    }
    // 4) 资金方向变化（未接入跳过）
    // 5) 热度变化
    if (ctx.amountPct5y !== null && ctx.amounts && ctx.amounts.length > 21) {
      const prev = Calc.percentile(ctx.amounts.filter(a => a !== null).slice(0, -1), 5 * 244 * ctx.scale);
      if (prev !== null) {
        const moved = ctx.amountPct5y - prev;
        if (Math.abs(moved) > 10) signals.push({ priority: 'heatChange', metric: 'heat', text: `交易热度明显${moved > 0 ? '上升' : '回落'}：成交额百分位较上一交易日变动约 ${Calc.signedPoint(moved, 0)} 个百分点。` });
      }
    }
    // 6) 常规行情
    if (ctx.chgPct !== null && ctx.chgPct !== undefined) {
      signals.push({ priority: 'routine', metric: 'chg', text: `行情：最新交易日${periodLabel(ctx.period)}收盘涨跌幅 ${Calc.signedPct(ctx.chgPct)}，报 ${Calc.num(Calc.last(ctx.closes))} 点。` });
    }
    const obs = Rules.coreObservations(signals, dateKey);
    const html = obs.length
      ? `<ol class="core-obs">${obs.map(o => `<li>${o.text}</li>`).join('')}</ol>`
      : `<p class="muted">本期各项指标未出现明显变化，市场处于常规运行状态。</p>`;
    return { title: '今日核心观察', html, charts: [], texts: [] };
  }

  function buildPerf(ctx, dateKey, sec) {
    const scale = ctx.scale;
    const items = [
      ['最新收盘', Calc.num(Calc.last(ctx.closes)), ''],
      ['最新交易日涨跌幅', Calc.signedPct(ctx.chgPct), chgClass(ctx.chgPct)],
      [`近5${ctx.unit}`, Calc.signedPct(Calc.periodReturn(ctx.closes, 5 * scale)), chgClass(Calc.periodReturn(ctx.closes, 5 * scale))],
      [`近20${ctx.unit}`, Calc.signedPct(Calc.periodReturn(ctx.closes, 20 * scale)), chgClass(Calc.periodReturn(ctx.closes, 20 * scale))],
      [`近60${ctx.unit}`, Calc.signedPct(Calc.periodReturn(ctx.closes, 60 * scale)), chgClass(Calc.periodReturn(ctx.closes, 60 * scale))],
      ['今年以来', Calc.signedPct(Calc.yearStartReturn(ctx.dates, ctx.closes)), chgClass(Calc.yearStartReturn(ctx.dates, ctx.closes))],
      ['近1年', Calc.signedPct(Calc.periodReturn(ctx.closes, 244 * scale)), chgClass(Calc.periodReturn(ctx.closes, 244 * scale))],
      ['近3年', Calc.signedPct(Calc.periodReturn(ctx.closes, 732 * scale)), chgClass(Calc.periodReturn(ctx.closes, 732 * scale))],
      ['距近一年高点回撤', Calc.signedPct(ctx.drawdown), chgClass(ctx.drawdown)],
      ['近一年年化波动率', Calc.num(ctx.vol, 1) + '%', '']
    ];
    const trendText = Rules.RULES.trend.run(
      Calc.last(ctx.closes) > ctx.ma20, Calc.last(ctx.closes) > ctx.ma60,
      ctx.ma20 > ctx.ma60, dateKey);
    const relPct = ctx.relatives.length ? ctx.relatives.map(r => {
      const ret = Calc.periodReturn(r.closes, 244 * scale);
      return `${r.name} ${Calc.signedPct(ret)}`;
    }).join('、') : null;
    const texts = [
      trendText,
      relPct ? `近1年相对表现：${ctx.name} ${Calc.signedPct(Calc.periodReturn(ctx.closes, 244 * scale))}，对比——${relPct}（本币价格指数口径）。` : null
    ].filter(Boolean);
    const charts = ['trend', 'periodBar', 'drawdown', 'relative'].map(id => Charts.BUILDERS[id](ctx)).filter(Boolean);
    return {
      title: sec.title, html: `<p class="sec-lead">${sec.relNote || ''}</p>` + metricCards(items.map(i => ({ label: i[0], value: i[1], cls: i[2] }))),
      charts, texts
    };
  }

  function buildValuation(ctx, dateKey) {
    if ((!ctx.pe || !ctx.pe.series || ctx.pe.series.length < 60) && ctx.eva && ctx.eva.pe) {
      // 官方PE未接入时用蛋卷估值口径平替：当前PE/PB + 历史百分位（自 begin_at 起）
      const eva = ctx.eva;
      const pct = eva.pePct;
      const items = [
        ['PE-TTM 当前值', Calc.num(eva.pe, 1), ''],
        ['PE 历史百分位', pct !== null && pct !== undefined ? Calc.pctPoint(pct * 100) + '%' : '—', ''],
        ['PB', eva.pb ? Calc.num(eva.pb, 2) : '—', ''],
        ['PB 历史百分位', eva.pbPct !== null && eva.pbPct !== undefined ? Calc.pctPoint(eva.pbPct * 100) + '%' : '—', ''],
        ['ROE', eva.roe ? Calc.pctPoint(eva.roe * 100) + '%' : '—', ''],
        ['股息率', eva.yield ? Calc.pctPoint(eva.yield * 100) + '%' : '—', '']
      ];
      const bandText = pct !== null && pct !== undefined ? Rules.RULES.valuation.run(pct * 100, dateKey) : '';
      const since = eva.beginAt ? `（百分位区间自 ${eva.beginAt} 起）` : '';
      return {
        title: '当前估值',
        html: `<p class="sec-lead">估值指标：PE-TTM/PB（蛋卷·雪球估值口径${since}），非指数公司官方口径，可能与官方数据存在少量差异；官方口径接入后将替换。</p>`
          + metricCards(items)
          + (pct !== null && pct !== undefined ? bandHTML(pct * 100, `PE-TTM ${Calc.num(eva.pe, 1)} 倍 · 历史百分位 ${Calc.pctPoint(pct * 100)}%`) : '')
          + `<p>${bandText || ''}</p>`,
        charts: [], texts: [bandText].filter(Boolean)
      };
    }
    if (!ctx.pe || !ctx.pe.series || ctx.pe.series.length < 60) {
      return { title: '当前估值', unavailable: ctx.pe ? (ctx.pe.note || '估值数据暂未接入免费公开接口，模块自动隐藏。') : '估值数据暂未接入免费公开接口，模块自动隐藏。' };
    }
    const p = ctx.pePct.y5;
    const bandText = Rules.RULES.valuation.run(p, dateKey);
    const windowLabel = ctx.pe.series.length >= 5 * 244 ? '近5年' : `近${(ctx.pe.series.length / 244).toFixed(1)}年`;
    const valText = bandText ? bandText.replace('历史', '历史') : '';
    const items = [
      ['PE-TTM 当前值', Calc.num(ctx.peNow), ''],
      ['近3年百分位', ctx.pePct.y3 !== null ? Calc.pctPoint(ctx.pePct.y3) + '%' : '样本不足', ''],
      ['近5年百分位', ctx.pePct.y5 !== null ? Calc.pctPoint(ctx.pePct.y5) + '%' : '样本不足', ''],
      ['近10年百分位', ctx.pePct.y10 !== null ? Calc.pctPoint(ctx.pePct.y10) + '%' : '样本不足', ''],
      ['历史中位数', ctx.peMedian.y5 !== null ? Calc.num(ctx.peMedian.y5) : '—', ''],
      ['20%/80%分位值', `${Calc.num(ctx.peQ.p20)} / ${Calc.num(ctx.peQ.p80)}`, ''],
      ['较上一交易日', ctx.pePrev !== null ? Calc.signedPoint(ctx.peNow - ctx.pePrev) : '—', chgClass(ctx.pePrev !== null ? ctx.peNow - ctx.pePrev : null)],
      ['较上一周', ctx.peWeekAgo !== null ? Calc.signedPoint(ctx.peNow - ctx.peWeekAgo) : '—', chgClass(ctx.peWeekAgo !== null ? ctx.peNow - ctx.peWeekAgo : null)]
    ];
    const peChart = Charts.BUILDERS.peHistory(ctx);
    const charts = [peChart].filter(Boolean);
    return {
      title: '当前估值',
      html: `<p class="sec-lead">估值指标：PE-TTM（${ctx.pe.source} 口径，数据截至 ${fmtDate(Calc.last(ctx.pe.series).d)}）。</p>`
        + metricCards(items)
        + bandHTML(p, `PE-TTM ${Calc.num(ctx.peNow)} 倍 · ${windowLabel}百分位 ${Calc.pctPoint(p)}%`)
        + `<p>${valText}</p>`,
      charts, texts: [valText]
    };
  }

  function buildSentiment(ctx, dateKey, sec) {
    const scale = ctx.scale;
    const textsExtra = [];
    const rsiText = Rules.RULES.rsi.run(ctx.rsi, dateKey);
    const heatText = Rules.RULES.heat.run(ctx.amountPct5y, dateKey);
    const volText = ctx.vol !== null ? `近一年年化波动率 ${Calc.num(ctx.vol, 1)}%。` : null;
    const biasText = ctx.bias60 !== null ? `MA60 乖离率 ${Calc.signedPoint(ctx.bias60, 2)}%。` : null;
    const items = [
      ['RSI14', Calc.num(ctx.rsi, 1), ''],
      ['MA60乖离率', Calc.signedPoint(ctx.bias60, 2) + '%', chgClass(ctx.bias60)],
      ['成交额百分位', ctx.amountPct5y !== null ? Calc.pctPoint(ctx.amountPct5y) + '%' : '—', ''],
      ['年化波动率', Calc.num(ctx.vol, 1) + '%', '']
    ];
    const charts = [];
    const b = Charts.BUILDERS;
    ['sentBand' in b ? 'sentBand' : null, 'amountTrend', 'rsiHist'].forEach(id => { if (id && b[id]) { const d = b[id](ctx); if (d) charts.push(d); } });
    if (sec.vixKey) {
      const d = b.vixHist(ctx); if (d) charts.push(d);
      const vTxt = Rules.RULES.volState.run(ctx.fred && ctx.fred[sec.vixKey] ? Calc.last(ctx.fred[sec.vixKey].map(x => x.v)) : null, ctx.fred && ctx.fred[sec.vixKey] ? Calc.percentile(ctx.fred[sec.vixKey].map(x => x.v), 5 * 244) : null, sec.vixLabel || 'VIX', dateKey);
      if (vTxt) textsExtra.push(vTxt);
    }
    const texts = [rsiText, heatText, volText, biasText].filter(Boolean);
    return {
      title: sec.title,
      html: `<p class="sec-lead">${sec.note || '情绪指标为描述性统计，未经回测验证，不构成买卖信号。'}</p>`
        + metricCards(items) + `<p>${texts.join('')}</p>` + (textsExtra.length ? `<p>${textsExtra.join('')}</p>` : ''),
      charts, texts
    };
  }

  // ETF 净申赎（份额变化×收盘价估算，份额历史逐日积累）
  function t_(key) { return global.Templates.TEMPLATES[key]; }
  function buildFlow(ctx, dateKey) {
    const fl = ctx.flows && ctx.flows[ctx.key];
    if (!fl || !fl.daily || fl.daily.length < 2) {
      return { title: 'ETF资金动向', unavailable: 'ETF份额历史正在逐日积累（数据源已接入：腾讯财经ETF份额字段），积累满 5 个交易日后自动展示净申赎图表。' };
    }
    const flowText = Rules.RULES.flow.run(fl.d5, fl.d20, dateKey);
    const last = fl.daily[fl.daily.length - 1];
    const items = [
      ['最新单日净申赎', Calc.signedPoint(last.net, 2) + ' 亿', chgClass(last.net)],
      ['近5日估算净申赎', Calc.signedPoint(fl.d5, 2) + ' 亿', chgClass(fl.d5)],
      ['近20日估算净申赎', Calc.signedPoint(fl.d20, 2) + ' 亿', chgClass(fl.d20)],
      ['跟踪ETF数', String(fl.etfCodes.length), '']
    ];
    const chart = Charts.BUILDERS.etfFlowChart(ctx);
    return {
      title: 'ETF资金动向',
      html: `<p class="sec-lead">跟踪 ${t_(ctx.key).name} 的主要ETF合计（${fl.etfCodes.join(' / ')}）；${fl.note}。</p>` + metricCards(items) + `<p>${flowText || ''}</p>`,
      charts: chart ? [chart] : [], texts: [flowText].filter(Boolean),
      notes: ['净申赎为份额变化估算口径，不代表二级市场净买入，不作为买卖依据。']
    };
  }

  // 南向资金 + 恒生科技ETF净申赎
  function buildSouthflow(ctx, dateKey) {
    const s = ctx.southbound;
    const fl = ctx.flows && ctx.flows[ctx.key];
    if ((!s || s.length < 5) && (!fl || !fl.daily || fl.daily.length < 2)) {
      return { title: '南向资金', unavailable: '南向资金数据暂未接入，模块自动隐藏。' };
    }
    const items = [];
    const texts = [];
    const charts = [];
    if (s && s.length >= 5) {
      const last = s[s.length - 1];
      const d5 = +s.slice(-5).reduce((a, b) => a + b.netBuy, 0).toFixed(1);
      const d20 = +s.slice(-20).reduce((a, b) => a + b.netBuy, 0).toFixed(1);
      items.push(['最新单日南向净买入', Calc.signedPoint(last.netBuy, 2) + ' 亿', chgClass(last.netBuy)]);
      items.push(['近5日合计', Calc.signedPoint(d5, 1) + ' 亿', chgClass(d5)]);
      items.push(['近20日合计', Calc.signedPoint(d20, 1) + ' 亿', chgClass(d20)]);
      texts.push('南向资金口径为沪港通与深港通下港股通合计净买入；合计按可得披露日加总（近20个交易日内实际披露 ' + s.slice(-20).length + ' 日）。');
      const c = Charts.BUILDERS.southChart(ctx); if (c) charts.push(c);
    }
    if (fl && fl.daily && fl.daily.length >= 2) {
      items.push(['恒生科技ETF近5日净申赎', Calc.signedPoint(fl.d5, 2) + ' 亿', chgClass(fl.d5)]);
      const c2 = Charts.BUILDERS.etfFlowChart(ctx); if (c2) charts.push(c2);
      texts.push(Rules.RULES.flow.run(fl.d5, fl.d20, dateKey) || '');
    }
    return { title: '南向资金', html: `<p class="sec-lead">全港股市场资金与指数成分股资金不可混同：本文口径为全市场南向净买入及跟踪恒生科技的ETF估算净申赎。</p>` + metricCards(items) + `<p>${texts.join('')}</p>`, charts, texts };
  }

  // A股市场环境：赚钱效应 + 成交活跃度 + 行业轮动 + 融资余额（全A口径，非上证综指成分股数据）
  function buildMarket(ctx, dateKey) {
    const b = ctx.breadth;
    if (!b || !b.total) return { title: 'A股赚钱效应与行业轮动', unavailable: '全市场涨跌家数数据暂未接入，模块自动隐藏。' };
    const breadthText = Rules.RULES.breadth.run(b.upRatio / 100, dateKey);
    const items = [
      ['上涨家数', String(b.up), 'up'],
      ['下跌家数', String(b.down), 'down'],
      ['平盘家数', String(b.flat), ''],
      ['涨停(近似)', String(b.limitUp), ''],
      ['跌停(近似)', String(b.limitDown), ''],
      ['涨跌幅中位数', Calc.signedPoint(b.median, 2) + '%', chgClass(b.median)],
      ['上涨股票占比', Calc.pctPoint(b.upRatio / 100), ''],
      ['全A成交额', Calc.num(b.amountAllYi, 0) + ' 亿', '']
    ];
    const charts = [];
    ['breadthDist', 'breadthTrend', 'valuationTrend', 'marginChart'].forEach(id => { const d = Charts.BUILDERS[id](ctx); if (d) charts.push(d); });
    let marginText = '';
    if (ctx.margin && ctx.margin.length) {
      const last = ctx.margin[ctx.margin.length - 1];
      const prev = ctx.margin.length > 1 ? ctx.margin[ctx.margin.length - 2] : null;
      const nmcYi = ctx.valuation && ctx.valuation.nmcFloatYi ? ctx.valuation.nmcFloatYi : null;
      const ratioTxt = nmcYi ? `；约占全A流通市值 ${(last.rzye / nmcYi * 100).toFixed(2)}%（流通市值 ${Calc.num(nmcYi, 0)} 亿元）` : '';
      marginText = `融资余额最新值 ${Calc.num(last.rzye, 0)} 亿元${prev ? `，较前一披露日${last.rzye - prev.rzye >= 0 ? '增加' : '减少'} ${Calc.num(Math.abs(last.rzye - prev.rzye), 0)} 亿元` : ''}${ratioTxt}；融资余额为两融市场整体数据，属市场环境指标。`;
    }
    // 估值温度（全A口径，非指数官方PE）
    const v = ctx.valuation;
    let valuationCards = '', valuationText = '';
    if (v && v.peMedian !== null && v.peMedian !== undefined) {
      valuationText = Rules.RULES.marketValuation.run(v, dateKey) || '';
      const turn = v.turnoverMedian !== null && v.turnoverMedian !== undefined ? [['全A中位换手率', v.turnoverMedian.toFixed(2) + '%', '']] : [];
      valuationCards = metricCards([
        ['全A中位PE-TTM', v.peMedian.toFixed(1) + ' 倍', ''],
        ['全A中位PB', v.pbMedian !== null && v.pbMedian !== undefined ? v.pbMedian.toFixed(2) : '—', ''],
        ['破净股占比', v.bnvRate !== null && v.bnvRate !== undefined ? v.bnvRate.toFixed(2) + '%' : '—', ''],
        ...turn,
        ['全A流通市值', v.nmcFloatYi ? Calc.num(v.nmcFloatYi, 0) + ' 亿' : '—', '']
      ]);
    }
    // 成分集中度块移至 buildStructure（行业与龙头贡献分节），此处不再重复
    return {
      title: 'A股赚钱效应与行业轮动',
      html: `<p class="sec-lead">以下为全A市场环境指标，不代表上证综指成分股数据；涨跌停按板块交易规则近似判定（主板±10%、创业板/科创板±20%、北交所±30%）。数据截止：${b.date || ''}。</p>`
        + metricCards(items) + `<p>${breadthText || ''}</p><p>${marginText}</p>`
        + (valuationCards ? `<h3>全A估值温度</h3>${valuationCards}<p>${valuationText}</p>` : ''),
      charts, texts: [breadthText, marginText, valuationText].filter(Boolean)
    };
  }

  function buildTrend(ctx, dateKey) {
    const t = Rules.RULES.trend.run(Calc.last(ctx.closes) > ctx.ma20, Calc.last(ctx.closes) > ctx.ma60, ctx.ma20 > ctx.ma60, dateKey);
    const charts = [Charts.BUILDERS.ma(ctx), Charts.BUILDERS.rsiHist(ctx)].filter(Boolean);
    const items = [
      ['MA20', ctx.ma20 ? Calc.num(ctx.ma20) : '—', ''],
      ['MA60', ctx.ma60 ? Calc.num(ctx.ma60) : '—', ''],
      ['MA250', ctx.ma250 ? Calc.num(ctx.ma250) : '—', ''],
      ['RSI14', Calc.num(ctx.rsi, 1), '']
    ];
    return { title: '市场趋势', html: metricCards(items) + `<p>${t || ''}</p>`, charts, texts: [t] };
  }

  function buildMacro(ctx, dateKey) {
    const f = ctx.fred || {};
    if (!f.dgs10 && !f.cpi) return { title: '宏观与流动性', unavailable: '宏观与利率数据暂未接入，模块自动隐藏。' };
    const lastV = k => f[k] && f[k].length ? Calc.last(f[k].map(r => r.v)) : null;
    const items = [];
    if (lastV('dgs10') !== null) items.push({ label: '美国10年期国债', value: Calc.num(lastV('dgs10'), 2) + '%', hint: '每日' });
    if (lastV('dfii10') !== null) items.push({ label: '10年期实际利率(TIPS)', value: Calc.num(lastV('dfii10'), 2) + '%', hint: '每日' });
    if (lastV('dgs2') !== null) items.push({ label: '美国2年期国债', value: Calc.num(lastV('dgs2'), 2) + '%', hint: '每日' });
    if (lastV('t10y2y') !== null) items.push({ label: '10Y-2Y期限利差', value: Calc.num(lastV('t10y2y'), 2) + '%', hint: '每日' });
    if (lastV('dxy') !== null) items.push({ label: '美元指数', value: Calc.num(lastV('dxy'), 2), hint: '广义贸易加权' });
    if (lastV('cpi') !== null) items.push({ label: '核心CPI同比', value: Calc.num(lastV('cpi'), 1) + '%', hint: '月度' });
    if (lastV('pce') !== null) items.push({ label: '核心PCE同比', value: Calc.num(lastV('pce'), 1) + '%', hint: '月度' });
    if (lastV('unrate') !== null) items.push({ label: '失业率', value: Calc.num(lastV('unrate'), 1) + '%', hint: '月度' });
    const rateChart = Charts.BUILDERS.macroRate(ctx);
    const cpiChart = Charts.BUILDERS.macroCPI(ctx);
    const charts = [cpiChart, rateChart].filter(Boolean);
    return {
      title: '宏观与流动性环境',
      html: `<p class="sec-lead">宏观数据使用最新公布值，月度指标注明报告期。</p>` + metricCards(items),
      charts, texts: []
    };
  }

  // 行业与龙头贡献：行业涨跌（中证一级行业）+ 跟踪ETF季报前十大持仓集中度
  function buildStructure(ctx, dateKey, sec) {
    const ind = ctx.industry && ctx.industry.industries;
    const hd = ctx.holdings;
    if (!ind && !hd) return { unavailable: (sec && sec.note) || '行业权重与成分股分类数据暂未接入，模块自动隐藏。' };
    const charts = [];
    const hb = Charts.BUILDERS.industryBar(ctx); if (hb) charts.push(hb);
    const hdb = Charts.BUILDERS.holdingsBar(ctx); if (hdb) charts.push(hdb);
    const parts = [];
    let holdingsText = '';
    if (hd && hd.holdings && hd.holdings.length) {
      holdingsText = Rules.RULES.concentration.run(hd, dateKey) || '';
      const lead = hd.holdings.slice(0, 3).map(x => `${x.name} ${x.pct}%${x.chg !== null && x.chg !== undefined ? `（今${x.chg >= 0 ? '涨' : '跌'} ${Math.abs(x.chg).toFixed(2)}%）` : ''}`).join('、');
      parts.push(`<p class="sec-lead">成分权重采用跟踪该指数的代表性ETF季报前十大持仓口径（${hd.quarter}，非指数官方权重，季度更新）。前三大权重：${lead}。</p><p>${holdingsText}</p>`);
    }
    let indText = '';
    if (ind) {
      const sorted = [...ind].sort((a, b) => (b.chg || 0) - (a.chg || 0));
      const topUp = sorted[0], topDown = sorted[sorted.length - 1];
      indText = `当日中证一级行业中，${topUp.name}领涨 ${Calc.signedPoint(topUp.chg, 2)}%，${topDown.name}领跌 ${Calc.signedPoint(topDown.chg, 2)}%；行业口径为一级行业指数整体涨跌，非成分股加权贡献。`;
      parts.push(`<p class="sec-lead">行业涨跌为中证一级行业指数当日表现，非指数成分股加权贡献。</p><p>${indText}</p>`);
    }
    return {
      title: (sec && sec.title) || '行业与龙头贡献',
      html: parts.join(''), charts,
      texts: [holdingsText, indText].filter(Boolean)
    };
  }

  function buildWatch(ctx) {
    const t = global.Templates.TEMPLATES[ctx.key];
    const list = [
      `PE-TTM 相对历史百分位能否持续收敛或进一步抬升（当前${ctx.pePct && ctx.pePct.y5 !== null ? Calc.pctPoint(ctx.pePct.y5) + '%' : '未接入'}）。`,
      ctx.rsi !== null ? `RSI14 是否触及 70 / 30 的传统阈值（当前 ${Calc.num(ctx.rsi, 1)}）。` : null,
      ctx.amountPct5y !== null ? `成交活跃度相对历史百分位的变化方向（当前 ${Calc.pctPoint(ctx.amountPct5y)}%）。` : null,
      ctx.drawdown !== null ? `距近一年高点的回撤幅度变化（当前 ${Calc.signedPct(ctx.drawdown)}）。` : null,
      ctx.fred && ctx.fred.dgs10 ? `美国10年期国债收益率走向（当前 ${Calc.num(Calc.last(ctx.fred.dgs10.map(r => r.v)), 2)}%）。` : null,
      ctx.fred && (ctx.fred.vix || ctx.fred.vxn) ? `波动率指数（${t.key === 'ndx' ? 'VXN' : 'VIX'}）是否突破自身历史 80% 分位。` : null
    ].filter(Boolean);
    return { title: '后续值得关注的指标变化', html: `<ul class="watch-list">${list.map(x => `<li>${x}</li>`).join('')}</ul>`, charts: [], texts: [] };
  }

  /* ---------- 文章底稿 ---------- */
  function buildArticleBody(key, snap, peersData, period, dateKey) {
    const t = global.Templates.TEMPLATES[key];
    const ctx = buildCtx(key, snap, peersData, period);
    const sections = [];
    const unavailable = [];
    t.sections.forEach((sec, idx) => {
      const built = buildSection(ctx, sec, { dateKey });
      if (!built) return;
      if (built.unavailable) { unavailable.push({ id: sec.id, title: sec.title, reason: built.unavailable }); return; }
      sections.push({
        id: sec.id, title: built.title || sec.title, type: sec.type,
        lead: built.html || '', charts: built.charts || [], texts: built.texts || [], notes: sec.note ? [sec.note] : []
      });
    });
    // 标题（规则生成）
    const chg = ctx.chgPct !== null && ctx.chgPct !== undefined ? Math.abs(ctx.chgPct * 100).toFixed(2) + '%' : '';
    const dir = ctx.chgPct > 0 ? '上涨' : ctx.chgPct < 0 ? '下跌' : '走平';
    const peBand = ctx.pePct && ctx.pePct.y5 !== null ? `，PE处于${Calc.bandOf(ctx.pePct.y5)}区间` : '';
    const title = `${t.name}${periodLabel(period)}：收盘${dir}${chg ? ' ' + chg : ''}${peBand}（${fmtDate(ctx.tradeDate)}）`;
    return { ctx, sections, unavailable, title };
  }

  /* ---------- 底部数据来源与统计口径 ---------- */
  function buildFooter(usedSources, key, period, snap, peersData, ctx) {
    const t = global.Templates.TEMPLATES[key];
    const sources = [];
    sources.push('指数行情及历史数据：腾讯财经公开接口（日 K 线，价格指数·本币口径）' + (snap.source && snap.source.includes('FRED') ? '；美股指数日线：FRED（' + 'NASDAQ100/SP500/DJIA' + '，收盘价）' : '') + '。');
    (usedSources || []).forEach(s => { if (!sources.includes(s)) sources.push(s); });
    if (ctx && ctx.breadth) sources.push('全A涨跌家数及成交额：新浪财经全市场快照（每日收盘后采集，约5500只A股）。');
    if (ctx && ctx.flows && ctx.flows[key]) sources.push('ETF份额：腾讯财经基金快照份额字段；净申赎为份额变化估算。');
    if (ctx && ctx.margin) sources.push('融资融券余额：东方财富两融历史数据（沪深合计）。');
    if (ctx && ctx.southbound) sources.push('南向资金：东方财富陆港通资金历史（沪港通+深港通下港股通合计净买入）。');
    if (ctx && ctx.industry) sources.push('行业涨跌：中证一级行业指数日线。');
    if (ctx && ctx.valuation) sources.push('全A估值温度：新浪财经全市场快照自带 PE-TTM/PB/流通市值字段计算中位数与破净率（全A口径，非指数官方估值）。');
    if (ctx && ctx.holdings) sources.push('成分集中度：天天基金F10跟踪ETF季报前十大持仓占净值（ETF持仓口径，非指数官方权重，季度更新）。');
    if (ctx && ctx.eva) sources.push('指数估值与ROE：蛋卷（雪球）指数估值公开接口（PE-TTM/PB/ROE/股息率及其历史百分位，非指数公司官方口径）。');
    if (ctx && ctx.macro) sources.push('制造业PMI：国家统计局（经东方财富数据中心），宏观景气指标。');
    const calibers = [
      `本文跟踪指数：${t.name}（${t.code}）。`,
      '指数收益率为本币价格指数收益率；未特别标注即为价格指数口径，不含股息再投资。',
      'PE 采用滚动市盈率（PE-TTM）口径；历史百分位基于指定期间有效样本计算，样本不足时不输出分位数。',
      '成交额为成交量×收盘价的估算口径，仅用于活跃度趋势观察，不等于实际成交金额。',
      '回撤采用指定区间最高收盘价计算（当前为近一年口径）。',
      '缺失或未接入的数据一律隐藏，不以其他数据替代，不使用虚构数据。'
    ];
    const dates = [`行情数据截止：${fmtDate(snap.tradeDate || '')}`];
    if (snap.pe && snap.pe.series && snap.pe.series.length) dates.push(`估值数据截止：${fmtDate(Calc.last(snap.pe.series).d)}（${snap.pe.source}）`);
    if (snap.fred) {
      const parts = [];
      ['dgs10', 'dfii10', 'dgs2', 'vix', 'vxn', 'hyOas', 'dxy'].forEach(k => { if (snap.fred[k] && snap.fred[k].length) parts.push(k.toUpperCase()); });
      if (parts.length) dates.push(`美国利率/波动率/利差（FRED）截止：${fmtDate(Calc.last(snap.fred.dgs10 || snap.fred.vix || []).d || '')}`);
      if (snap.fred.cpi && snap.fred.cpi.length) dates.push(`核心CPI 报告期：${fmtDate(Calc.last(snap.fred.cpi).d)}`);
      if (snap.fred.pce && snap.fred.pce.length) dates.push(`核心PCE 报告期：${fmtDate(Calc.last(snap.fred.pce).d)}`);
      if (snap.fred.unrate && snap.fred.unrate.length) dates.push(`失业率报告期：${fmtDate(Calc.last(snap.fred.unrate).d)}`);
    }
    const risk = '本文仅为公开市场数据跟踪及研究记录，不构成投资建议。历史估值、收益率、统计分位及技术指标不代表未来市场表现。市场有风险，投资需谨慎。';
    return { sources, calibers, dates, risk };
  }

  /* ---------- 持久化 ---------- */
  function loadAllArticles() { try { return JSON.parse(localStorage.getItem(LS_ART) || '{}'); } catch (e) { return {}; } }
  function saveArticles(a) { try { localStorage.setItem(LS_ART, JSON.stringify(a)); } catch (e) { } }
  function loadOverrides() { try { return JSON.parse(localStorage.getItem(LS_TPL) || '{}'); } catch (e) { return {}; } }
  function saveOverrides(o) { try { localStorage.setItem(LS_TPL, JSON.stringify(o)); } catch (e) { } }
  function loadVersions() { try { return JSON.parse(localStorage.getItem(LS_VER) || '{}'); } catch (e) { return {}; } }
  function saveVersions(v) { try { localStorage.setItem(LS_VER, JSON.stringify(v)); } catch (e) { } }

  function artId(key, date, period) { return `${key}:${date}:${period}`; }

  // 生成新文章模型（不覆盖已锁定/自定义内容）
  function generateArticle(key, date, period, snap, peersData) {
    const body = buildArticleBody(key, snap, peersData, period, date);
    const custom = loadOverrides()[key] || [];
    const modules = [];
    // 自动模块（按模板顺序）
    body.sections.forEach(s => {
      modules.push({ id: 'auto-' + s.id, kind: 'auto', sectionId: s.id, title: s.title, hidden: false, locked: false, data: s });
    });
    // 依据模板覆盖配置，把自定义模块插到对应位置（仅插入标记了 persist 的）
    custom.filter(m => m.persist).forEach(m => {
      const at = modules.findIndex(x => x.id === 'auto-' + m.afterSection);
      const mod = Object.assign({}, m.module);
      if (at >= 0) modules.splice(at + 1, 0, mod); else modules.push(mod);
    });
    const footer = buildFooter(snap.usedSources || ['指数估值数据：中证指数有限公司公开接口（PE-TTM，日线）'], key, period, snap, peersData, body.ctx);
    return {
      id: artId(key, date, period), key, date, period,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      status: 'auto', title: body.title, customTitle: '',
      modules, unavailable: body.unavailable, footer, ctxMeta: { tradeDate: body.ctx.tradeDate, generatedAt: snap.updated || new Date().toISOString() }
    };
  }

  // 重新生成：仅刷新未锁定的自动模块
  function regenerate(article, snap, peersData, opts) {
    const body = buildArticleBody(article.key, snap, peersData, article.period, article.date);
    const fresh = generateArticle(article.key, article.date, article.period, snap, peersData);
    const out = Object.assign({}, article, { updatedAt: new Date().toISOString() });
    if (opts.restoreDefault) {
      out.modules = fresh.modules; out.footer = fresh.footer; out.title = fresh.title;
      out.unavailable = fresh.unavailable;
      out.locked = {}; out.status = 'auto';
      return out;
    }
    out.modules = article.modules.map(m => {
      if (m.kind !== 'auto' || m.locked) return m;
      const f = fresh.modules.find(x => x.id === m.id);
      if (!f) return m;
      const upd = Object.assign({}, f, { hidden: m.hidden, locked: m.locked });
      if (opts.keepText !== false) { /* 更新数据和文案 */ } else { upd.data = Object.assign({}, f.data, { texts: m.data.texts }); }
      return upd;
    });
    // 模板里新增但本地缺失的自动模块
    fresh.modules.forEach(f => { if (!out.modules.some(m => m.id === f.id)) out.modules.push(f); });
    out.unavailable = fresh.unavailable;
    out.footer = fresh.footer;
    if (!article.customTitle) out.title = fresh.title;
    if (opts.keepText === false) out.status = article.status;
    return out;
  }

  global.Article = {
    buildCtx, buildArticleBody, buildFooter, bandHTML, metricCards,
    generateArticle, regenerate, artId,
    loadAllArticles, saveArticles, loadOverrides, saveOverrides, loadVersions, saveVersions,
    periodLabel, fmtDate, chgClass
  };
})(window);
