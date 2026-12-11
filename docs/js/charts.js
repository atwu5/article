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
