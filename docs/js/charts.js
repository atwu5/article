/* 图表引擎：ECharts 统一白金风格；所有图表可渲染为静态 PNG（2倍分辨率）。
 * 手机阅读宽度 ~720px，字号 ≥12px，无密集小字。 */
(function (global) {
  'use strict';
  const GOLD = '#B89B60', GOLD_LIGHT = '#F5EFE3', TEXT = '#202938', SUB = '#89919D',
    UP = '#C0504D', DOWN = '#1F7A57', GRID = '#E8EBF0',
    AUX = ['#8FA6C8', '#A3B7A0', '#C8AFA0', '#9BA8C4', '#C4B4A8'];

  function base(title) {
    return {
      backgroundColor: '#FFFFFF',
      animation: false,  // 关键：导出 PNG 时截图发生在动画首帧会丢失全部曲线，必须关闭
      title: { text: title, left: 8, top: 4, textStyle: { color: TEXT, fontSize: 15, fontWeight: 600, fontFamily: 'inherit' } },
      grid: { left: 56, right: 24, top: 44, bottom: 40 },
      textStyle: { color: SUB, fontSize: 12 },
      tooltip: { trigger: 'axis', textStyle: { fontSize: 12 } }
    };
  }
  function axisX(dates, fmt) {
    return {
      type: 'category', data: dates, boundaryGap: false,
      axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false },
      axisLabel: { color: SUB, fontSize: 12, formatter: fmt || (v => v.slice(2).replace('-', '/')) }
    };
  }
  function axisY(unit) {
    return { type: 'value', axisLabel: { color: SUB, fontSize: 12, formatter: v => (unit === '%' ? v + '%' : v) }, splitLine: { lineStyle: { color: GRID } } };
  }

  function make(el, option, height) {
    const inst = echarts.init(el, null, { renderer: 'canvas', width: el.clientWidth || 720, height: height || 320 });
    inst.setOption(option);
    return inst;
  }

  const BUILDERS = {
    trend(ctx) {
      const { dates, closes, name } = ctx;
      const from = Math.max(0, dates.length - 244);
      return {
        title: `${name} 近一年走势`,
        unit: '点位', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 近一年走势（价格指数·本币）`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY(),
            series: [{ type: 'line', data: closes.slice(from), showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD }, areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(184,155,96,0.18)' }, { offset: 1, color: 'rgba(184,155,96,0.02)' }] } } }]
          }));
        }
      };
    },
    ma(ctx) {
      const { dates, closes, name } = ctx;
      const ma20 = Calc.maSeries(closes, 20), ma60 = Calc.maSeries(closes, 60), ma250 = Calc.maSeries(closes, 250);
      const from = Math.max(0, dates.length - 244);
      return {
        title: `${name} 均线趋势（MA20/60/250）`,
        unit: '点位', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 收盘价与 MA20 / MA60 / MA250`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY(),
            series: [
              { name: '收盘价', type: 'line', data: closes.slice(from), showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD } },
              { name: 'MA20', type: 'line', data: ma20.slice(from), showSymbol: false, lineStyle: { color: AUX[0], width: 1.5 }, itemStyle: { color: AUX[0] } },
              { name: 'MA60', type: 'line', data: ma60.slice(from), showSymbol: false, lineStyle: { color: AUX[1], width: 1.5 }, itemStyle: { color: AUX[1] } },
              { name: 'MA250', type: 'line', data: ma250.slice(from), showSymbol: false, lineStyle: { color: AUX[3], width: 1.5, type: 'dashed' }, itemStyle: { color: AUX[3] } }
            ],
            legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 340);
        }
      };
    },
    periodBar(ctx) {
      const { dates, closes, name } = ctx;
      const items = [['近5日', 5], ['近20日', 20], ['近60日', 60], ['今年以来', null], ['近1年', 244], ['近3年', 732]];
      const data = items.map(([l, d]) => ({ label: l, v: d === null ? Calc.yearStartReturn(dates, closes) : Calc.periodReturn(closes, d) }));
      return {
        title: `${name} 不同周期收益率`,
        unit: '%', range: `截至 ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 不同周期收益率（%，本币价格指数口径）`), {
            xAxis: { type: 'category', data: data.map(d => d.label), axisLabel: { color: SUB, fontSize: 12 }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: axisY('%'),
            series: [{ type: 'bar', data: data.map(d => ({ value: d.v === null ? 0 : +(d.v * 100).toFixed(2), itemStyle: { color: d.v >= 0 ? UP : DOWN, borderRadius: 3 } })), barWidth: 26, label: { show: true, position: 'top', color: TEXT, fontSize: 12, formatter: p => p.value.toFixed(1) + '%' } }]
          }), 300);
        }
      };
    },
    drawdown(ctx) {
      const { dates, closes, name } = ctx;
      const dd = Calc.drawdownSeries(dates, closes, 244);
      const from = Math.max(0, dates.length - 732);
      return {
        title: `${name} 历史回撤（近一年高点口径）`,
        unit: '%', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 相对近一年最高收盘的回撤（%）`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY('%'),
            series: [{ type: 'line', data: dd.slice(from).map(v => +(v * 100).toFixed(2)), showSymbol: false, lineStyle: { color: DOWN, width: 1.5 }, itemStyle: { color: DOWN }, areaStyle: { color: 'rgba(31,122,87,0.12)' } }]
          }), 320);
        }
      };
    },
    relative(ctx) {
      const rel = ctx.relatives || [];
      if (!rel.length) return null;
      const from = 244;
      return {
        title: `近一年相对表现（归一化，起点=100）`,
        unit: '', range: rel.length ? `${rel[0].dates[rel[0].dates.length - 244] || rel[0].dates[0]} 起` : '',
        render(el) {
          const series = rel.map((r, i) => {
            const n = Calc.normalize(r.dates, r.closes, 244);
            return { name: r.name, type: 'line', data: n ? n.values : [], showSymbol: false, lineStyle: { color: i === 0 ? GOLD : AUX[i - 1] || AUX[0], width: i === 0 ? 2.2 : 1.5 }, itemStyle: { color: i === 0 ? GOLD : AUX[i - 1] } };
          });
          const d = Calc.normalize(rel[0].dates, rel[0].closes, 244);
          return make(el, Object.assign(base('近一年相对表现对比（归一化，起点=100，本币）'), {
            xAxis: axisX(d ? d.dates : []),
            yAxis: axisY(),
            series, legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 330);
        }
      };
    },
    // ETF 每日净申赎柱 + 累计线（flows[key]）
    etfFlowChart(ctx) {
      const fl = ctx.flows && ctx.flows[ctx.key];
      if (!fl || !fl.daily || fl.daily.length < 2) return null;
      const ds = fl.daily.map(r => r.d), nets = fl.daily.map(r => r.net);
      let acc = 0; const cum = nets.map(v => +(acc += v).toFixed(1));
      return {
        title: `${ctx.name} ETF 估算净申赎`, unit: '亿元', range: `${ds[0]} ~ ${ds[ds.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${ctx.name} 跟踪ETF合计估算净申赎（亿元）`), {
            xAxis: { type: 'category', data: ds, axisLabel: { color: SUB, fontSize: 12 }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: [axisY('亿元'), { type: 'value', axisLabel: { color: SUB, fontSize: 12 }, splitLine: { show: false } }],
            series: [
              { name: '每日净申赎', type: 'bar', data: nets.map(v => ({ value: v, itemStyle: { color: v >= 0 ? UP : DOWN, borderRadius: 2 } })), barWidth: '60%' },
              { name: '累计', type: 'line', yAxisIndex: 1, data: cum, showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD } }
            ],
            legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 330);
        }
      };
    },
    // 涨跌家数分布
    breadthDist(ctx) {
      const b = ctx.breadth;
      if (!b || !b.total) return null;
      return {
        title: 'A股涨跌家数分布', unit: '家', range: b.date || ctx.tradeDate,
        render(el) {
          const cats = ['上涨', '下跌', '平盘', '涨停(近似)', '跌停(近似)'];
          const vals = [b.up, b.down, b.flat, b.limitUp, b.limitDown];
          return make(el, Object.assign(base(`A股涨跌家数分布（统计样本 ${b.total} 只）`), {
            xAxis: { type: 'category', data: cats, axisLabel: { color: SUB, fontSize: 12 }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: axisY('家'),
            series: [{ type: 'bar', data: vals.map((v, i) => ({ value: v, itemStyle: { color: i <= 2 ? (i === 1 ? DOWN : UP) : (i === 3 ? UP : DOWN), opacity: i <= 2 ? 1 : 0.75, borderRadius: 3 } })), barWidth: 26, label: { show: true, position: 'top', fontSize: 12, color: TEXT, formatter: p => p.value } }]
          }), 300);
        }
      };
    },
    // 上涨占比历史趋势（广度历史积累）
    breadthTrend(ctx) {
      const h = ctx.breadthHist && ctx.breadthHist.byDate;
      if (!h) return null;
      const dates = Object.keys(h).sort();
      if (dates.length < 5) return null;
      const from = Math.max(0, dates.length - 250);
      const ds = dates.slice(from), vals = ds.map(d => h[d].upRatio);
      return {
        title: 'A股上涨家数占比走势', unit: '%', range: `${ds[0]} ~ ${ds[ds.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('A股上涨家数占比（%，逐日积累）'), {
            xAxis: axisX(ds), yAxis: axisY('%'),
            series: [{ type: 'line', data: vals, showSymbol: false, lineStyle: { color: AUX[0], width: 1.8 }, itemStyle: { color: AUX[0] }, markLine: { symbol: 'none', silent: true, label: { fontSize: 12, color: SUB }, data: [{ yAxis: 70, name: '70%', lineStyle: { color: UP, type: 'dashed' } }, { yAxis: 30, name: '30%', lineStyle: { color: DOWN, type: 'dashed' } }] } }]
          }), 300);
        }
      };
    },
    // 中证一级行业当日涨跌排行
    industryBar(ctx) {
      const ind = ctx.industry && ctx.industry.industries;
      if (!ind || !ind.length) return null;
      return {
        title: '中证一级行业当日涨跌', unit: '%', range: ctx.industry.date || ctx.tradeDate,
        render(el) {
          const sorted = [...ind].sort((a, b) => (b.chg || 0) - (a.chg || 0));
          return make(el, Object.assign(base('中证一级行业指数当日涨跌幅（%）'), {
            xAxis: { type: 'category', data: sorted.map(x => x.name), axisLabel: { color: SUB, fontSize: 12, interval: 0, rotate: 30 }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: axisY('%'),
            series: [{ type: 'bar', data: sorted.map(x => ({ value: x.chg, itemStyle: { color: x.chg >= 0 ? UP : DOWN, borderRadius: 3 } })), barWidth: 22, label: { show: true, position: 'top', fontSize: 12, color: TEXT, formatter: p => p.value } }]
          }), 330);
        }
      };
    },
    // 全A中位PE-TTM走势（估值历史积累，≥5点才出图）
    valuationTrend(ctx) {
      const h = ctx.valuationHist && ctx.valuationHist.byDate;
      if (!h) return null;
      const dates = Object.keys(h).sort().filter(d => h[d] && h[d].peMedian !== null && h[d].peMedian !== undefined);
      if (dates.length < 5) return null;
      const ds = dates.slice(-250), vals = ds.map(d => h[d].peMedian);
      return {
        title: '全A估值中位数走势', unit: '倍', range: `${ds[0]} ~ ${ds[ds.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('全A中位市盈率PE-TTM走势（倍，逐日积累）'), {
            xAxis: axisX(ds), yAxis: axisY('倍'),
            series: [{ type: 'line', data: vals, showSymbol: ds.length < 60, lineStyle: { color: AUX[1], width: 1.8 }, itemStyle: { color: AUX[1] }, markLine: { symbol: 'none', silent: true, label: { fontSize: 12, color: SUB }, data: [{ yAxis: 20, name: '低位阈值20', lineStyle: { color: DOWN, type: 'dashed' } }, { yAxis: 35, name: '偏高阈值35', lineStyle: { color: UP, type: 'dashed' } }] } }]
          }), 300);
        }
      };
    },
    // 跟踪ETF季报前十大持仓占比（ETF持仓口径，非指数官方权重）
    holdingsBar(ctx) {
      const h = ctx.holdings;
      if (!h || !h.holdings || !h.holdings.length) return null;
      return {
        title: `跟踪ETF前十大持仓（${h.quarter}）`, unit: '%', range: `CR10 ${h.cr10}%｜${h.etf}`,
        render(el) {
          const hs = h.holdings;
          return make(el, Object.assign(base(`跟踪ETF季报前十大持仓占净值（%，${h.quarter}）`), {
            xAxis: { type: 'category', data: hs.map(x => x.name), axisLabel: { color: SUB, fontSize: 11, interval: 0, rotate: 30 }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: axisY('%'),
            series: [{ type: 'bar', data: hs.map((x, i) => ({ value: x.pct, itemStyle: { color: i === 0 ? GOLD : AUX[0], opacity: 1 - i * 0.06, borderRadius: 3 } })), barWidth: 20, label: { show: true, position: 'top', fontSize: 11, color: TEXT, formatter: p => p.value } }]
          }), 320);
        }
      };
    },
    // 融资余额走势
    marginChart(ctx) {
      const m = ctx.margin;
      if (!m || m.length < 60) return null;
      const dates = m.map(r => r.d), vals = m.map(r => r.rzye);
      const from = Math.max(0, dates.length - 500);
      const cur = vals[vals.length - 1];
      return {
        title: 'A股融资余额走势', unit: '亿元', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('A股融资余额（亿元，沪深两融合计）'), {
            xAxis: axisX(dates.slice(from)), yAxis: axisY('亿元'),
            series: [{ type: 'line', data: vals.slice(from), showSymbol: false, lineStyle: { color: AUX[1], width: 1.8 }, itemStyle: { color: AUX[1] }, markPoint: { symbol: 'circle', symbolSize: 7, itemStyle: { color: UP }, label: { fontSize: 12, color: TEXT, formatter: () => '当前 ' + cur } , data: [{ coord: [vals.length - 1 - from, cur] }] } }]
          }), 320);
        }
      };
    },
    // 南向资金
    southChart(ctx) {
      const s = ctx.southbound;
      if (!s || s.length < 5) return null;
      const dates = s.map(r => r.d), nets = s.map(r => r.netBuy);
      let acc = 0; const cum = nets.map(v => +(acc += v).toFixed(0));
      return {
        title: '南向资金净买入', unit: '亿港元', range: `${dates[0]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('南向资金每日净买入（亿港元，沪港通+深港通下港股通合计）'), {
            xAxis: axisX(dates), yAxis: [axisY('亿'), { type: 'value', axisLabel: { color: SUB, fontSize: 12 }, splitLine: { show: false } }],
            series: [
              { name: '每日净买入', type: 'bar', data: nets.map(v => ({ value: v, itemStyle: { color: v >= 0 ? UP : DOWN, borderRadius: 2 } })), barWidth: '60%' },
              { name: '累计', type: 'line', yAxisIndex: 1, data: cum, showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD } }
            ],
            legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 330);
        }
      };
    },
    peHistory(ctx) {
      if (!ctx.pe || !ctx.pe.series || ctx.pe.series.length < 60) return null;
      const s = ctx.pe.series;
      const dates = s.map(r => r.d), vals = s.map(r => r.v);
      const p20 = Calc.quantile(vals, 0.2), p50 = Calc.quantile(vals, 0.5), p80 = Calc.quantile(vals, 0.8);
      return {
        title: `${ctx.name} PE-TTM 历史走势`,
        unit: '倍', range: `${dates[0]} ~ ${dates[dates.length - 1]}`,
        render(el, range) {
          const w = range && /^[0-9]+y$/.test(range) ? parseInt(range) * 244 : dates.length;
          const f = Math.max(0, dates.length - w);
          const cur = vals[vals.length - 1];
          return make(el, Object.assign(base(`${ctx.name} PE-TTM 历史走势（${ctx.pe.source}口径）`), {
            xAxis: axisX(dates.slice(f)),
            yAxis: axisY('倍'),
            series: [
              { name: 'PE-TTM', type: 'line', data: vals.slice(f), showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD }, markLine: { symbol: 'none', label: { fontSize: 12, color: SUB, formatter: p => p.name + ' ' + p.value }, data: p20 !== null ? [{ name: '20%分位', yAxis: +p20.toFixed(2), lineStyle: { color: AUX[0], type: 'dashed' } }, { name: '50%分位', yAxis: +p50.toFixed(2), lineStyle: { color: AUX[1], type: 'dashed' } }, { name: '80%分位', yAxis: +p80.toFixed(2), lineStyle: { color: UP, type: 'dashed' } }] : [] }, markPoint: { symbol: 'circle', symbolSize: 7, itemStyle: { color: UP }, label: { show: true, position: 'left', fontSize: 12, color: TEXT, formatter: () => '当前 ' + cur.toFixed(2) }, data: [{ coord: [dates.length - 1 - f, cur] }] }, areaStyle: { color: 'rgba(184,155,96,0.06)' } }
            ]
          }), 340);
        }
      };
    },
    amountTrend(ctx) {
      if (!ctx.amounts) return null;
      const { dates, amounts, name } = ctx;
      const from = Math.max(0, dates.length - 732);
      const v = amounts.map(a => a === null ? null : +(a / 1e8).toFixed(0));
      return {
        title: `${name} 成交额走势（估算口径）`,
        unit: '亿元', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 每日成交额估算（亿元，成交量×收盘价口径）`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY('亿元'),
            series: [{ type: 'bar', data: v.slice(from), itemStyle: { color: 'rgba(184,155,96,0.75)' }, barWidth: '55%' }]
          }), 320);
        }
      };
    },
    rsiHist(ctx) {
      const { dates, closes, name } = ctx;
      const r = Calc.rsiSeries(closes, 14);
      const from = Math.max(0, dates.length - 244);
      return {
        title: `${name} RSI14 走势（近一年）`,
        unit: '', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} RSI14（Wilder 平滑，传统阈值 30/70）`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY(),
            series: [{ type: 'line', data: r.slice(from), showSymbol: false, lineStyle: { color: AUX[0], width: 1.8 }, itemStyle: { color: AUX[0] }, markLine: { symbol: 'none', silent: true, label: { fontSize: 12, color: SUB }, data: [{ yAxis: 70, name: '超买', lineStyle: { color: UP, type: 'dashed' } }, { yAxis: 30, name: '超卖', lineStyle: { color: DOWN, type: 'dashed' } }] } }]
          }), 300);
        }
      };
    },
    volHist(ctx) {
      const { dates, closes, name } = ctx;
      const out = [];
      for (let i = 20; i < closes.length; i++) {
        const seg = closes.slice(Math.max(0, i - 244), i + 1);
        const rets = [];
        for (let k = 1; k < seg.length; k++) rets.push(seg[k] / seg[k - 1] - 1);
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const vv = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (rets.length - 1);
        out.push(+(Math.sqrt(vv) * Math.sqrt(244) * 100).toFixed(1));
      }
      const d2 = dates.slice(dates.length - out.length);
      const from = Math.max(0, d2.length - 732);
      return {
        title: `${name} 年化波动率走势（%）`,
        unit: '%', range: `${d2[from]} ~ ${d2[d2.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${name} 近一年滚动年化波动率（%，244交易日年化）`), {
            xAxis: axisX(d2.slice(from)),
            yAxis: axisY('%'),
            series: [{ type: 'line', data: out.slice(from), showSymbol: false, lineStyle: { color: AUX[2], width: 1.8 }, itemStyle: { color: AUX[2] } }]
          }), 300);
        }
      };
    },
    vixHist(ctx) {
      const key = ctx.vixKey || 'vix', label = ctx.vixLabel || 'VIX';
      const s = ctx.fred && ctx.fred[key];
      if (!s || s.length < 60) return null;
      const dates = s.map(r => r.d), vals = s.map(r => r.v);
      const p20 = Calc.quantile(vals, 0.2), p50 = Calc.quantile(vals, 0.5), p80 = Calc.quantile(vals, 0.8);
      const from = Math.max(0, dates.length - 732);
      const cur = vals[vals.length - 1];
      return {
        title: `${label} 历史走势`, unit: '', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base(`${label} 历史走势（CBOE 收盘值，FRED）`), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY(),
            series: [{ type: 'line', data: vals.slice(from), showSymbol: false, lineStyle: { color: AUX[2], width: 1.8 }, itemStyle: { color: AUX[2] }, markLine: { symbol: 'none', silent: true, label: { fontSize: 12, color: SUB, formatter: p => p.name + ' ' + p.value }, data: [{ name: '20%分位', yAxis: +p20.toFixed(1), lineStyle: { color: AUX[0], type: 'dashed' } }, { name: '50%分位', yAxis: +p50.toFixed(1), lineStyle: { color: AUX[1], type: 'dashed' } }, { name: '80%分位', yAxis: +p80.toFixed(1), lineStyle: { color: UP, type: 'dashed' } }] }, markPoint: { symbol: 'circle', symbolSize: 7, itemStyle: { color: UP }, label: { fontSize: 12, color: TEXT, formatter: () => '当前 ' + cur.toFixed(1) }, data: [{ coord: [vals.length - 1 - from, cur] }] } }]
          }), 320);
        }
      };
    },
    hyOas(ctx) {
      const s = ctx.fred && ctx.fred.hyOas;
      if (!s || s.length < 60) return null;
      const dates = s.map(r => r.d), vals = s.map(r => r.v);
      const from = Math.max(0, dates.length - 732);
      return {
        title: '美国高收益债信用利差走势', unit: '%', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('美国高收益债期权调整利差 OAS（%，ICE BofA，FRED）'), {
            xAxis: axisX(dates.slice(from)),
            yAxis: axisY('%'),
            series: [{ type: 'line', data: vals.slice(from), showSymbol: false, lineStyle: { color: AUX[3], width: 1.8 }, itemStyle: { color: AUX[3] } }]
          }), 320);
        }
      };
    },
    macroRate(ctx) {
      const f = ctx.fred || {};
      if (!f.dgs10 || !f.dgs10.length) return null;
      const dates = f.dgs10.map(r => r.d);
      const mk = k => f[k] ? f[k].map(r => r.v) : null;
      const from = Math.max(0, dates.length - 732);
      const series = [
        { name: '10年期国债', type: 'line', data: mk('dgs10').slice(from), showSymbol: false, lineStyle: { color: GOLD, width: 2 }, itemStyle: { color: GOLD } }
      ];
      if (f.dfii10) series.push({ name: '10年期实际利率(TIPS)', type: 'line', data: mk('dfii10').slice(from), showSymbol: false, lineStyle: { color: AUX[0], width: 1.6 }, itemStyle: { color: AUX[0] } });
      if (f.dgs2) series.push({ name: '2年期国债', type: 'line', data: mk('dgs2').slice(from), showSymbol: false, lineStyle: { color: AUX[1], width: 1.6 }, itemStyle: { color: AUX[1] } });
      if (f.dxy) series.push({ name: '美元指数', type: 'line', yAxisIndex: 1, data: mk('dxy').slice(from), showSymbol: false, lineStyle: { color: AUX[3], width: 1.4, type: 'dashed' }, itemStyle: { color: AUX[3] } });
      return {
        title: '美国利率与美元走势', unit: '%', range: `${dates[from]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('美国国债收益率与美元指数（%，FRED/美联储）'), {
            xAxis: axisX(dates.slice(from)),
            yAxis: [axisY('%'), { type: 'value', axisLabel: { color: SUB, fontSize: 12 }, splitLine: { show: false } }],
            series, legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 340);
        }
      };
    },
    macroCPI(ctx) {
      const f = ctx.fred || {};
      if (!f.cpi && !f.pce) return null;
      const dates = (f.cpi || f.pce).map(r => r.d);
      const series = [];
      if (f.cpi) series.push({ name: '核心CPI同比%', type: 'bar', data: f.cpi.map(r => r.v), itemStyle: { color: 'rgba(184,155,96,0.8)', borderRadius: 2 }, barWidth: '40%' });
      if (f.pce) series.push({ name: '核心PCE同比%', type: 'line', data: f.pce.map(r => r.v), showSymbol: false, lineStyle: { color: AUX[0], width: 2 }, itemStyle: { color: AUX[0] } });
      if (f.unrate) series.push({ name: '失业率%', type: 'line', yAxisIndex: 1, data: f.unrate.map(r => r.v), showSymbol: false, lineStyle: { color: AUX[1], width: 1.8 }, itemStyle: { color: AUX[1] } });
      return {
        title: '美国通胀与就业', unit: '%', range: `${dates[0]} ~ ${dates[dates.length - 1]}`,
        render(el) {
          return make(el, Object.assign(base('美国核心通胀与失业率（%，月度，FRED）'), {
            xAxis: { type: 'category', data: dates, axisLabel: { color: SUB, fontSize: 12, formatter: v => v.slice(0, 7) }, axisLine: { lineStyle: { color: GRID } }, axisTick: { show: false } },
            yAxis: [axisY('%'), { type: 'value', axisLabel: { color: SUB, fontSize: 12 }, splitLine: { show: false } }],
            series, legend: { top: 30, textStyle: { color: SUB, fontSize: 12 } }
          }), 330);
        }
      };
    }
  };

  // 渲染到元素并返回 {instance, def};  PNG 导出 pixelRatio=2
  function renderChart(def, el) {
    el.innerHTML = '';
    const inst = def.render(el);
    return inst;
  }
  function toPNG(inst, w, h) {
    return inst.getDataURL({ pixelRatio: 2, backgroundColor: '#FFFFFF' });
  }

  global.Charts = { BUILDERS, renderChart, toPNG, GOLD, UP, DOWN, SUB, TEXT, GRID, AUX };
})(window);
