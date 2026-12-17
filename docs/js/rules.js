/* 无AI规则文案引擎：每个指标配置阈值 + ≥3 套语义一致的文案，按日期确定性轮换。
 * 所有文案可追溯：输出附带 ruleId 与触发条件。 */
(function (global) {
  'use strict';

  // 按日期确定性轮换：hash(dateKey + metric) % variants.length
  function pick(dateKey, metricId, variants) {
    let h = 0;
    const s = dateKey + '::' + metricId;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return variants[h % variants.length];
  }

  const RULES = {
    // 估值判断：百分位 → 五段状态
    valuation: {
      id: 'VAL-BAND',
      run: (v, dateKey) => {
        if (v === null || v === undefined) return null;
        const band = Calc.bandOf(v);
        return pick(dateKey, 'valuation', [
          `当前估值处于历史${band}区间（${Calc.pctPoint(v)}%分位）。历史估值偏低不代表未来上涨概率更高，估值仅反映当前价格相对自身历史的统计位置。`,
          `以近5年历史百分位衡量，估值位于${band}区间（${Calc.pctPoint(v)}%）。该分位为描述性统计，不构成对未来走势的判断。`,
          `估值分位显示${Calc.pctPoint(v)}%，处于历史${band}状态。分位数用于描述当前水平在历史分布中的位置，不能直接作为买卖依据。`
        ]).replace('{pct}', Calc.pctPoint(v));
      }
    },
    // 行情趋势：MA 结构
    trend: {
      id: 'TREND-MA',
      run: (above20, above60, ma20gt60, dateKey) => {
        if (above20 === null || ma20gt60 === null) return null;
        let kind;
        if (above20 && ma20gt60) kind = 'strong';
        else if (!above20 && !ma20gt60) kind = 'weak';
        else kind = 'mixed';
        const T = {
          strong: [
            '收盘价高于MA20，且MA20高于MA60，短中期趋势相对偏强。',
            '价格运行于MA20上方，且均线呈MA20>MA60排列，短中期趋势相对偏强。',
            '从均线结构看，价格站上MA20、MA20位于MA60之上，短中期趋势相对偏强。'
          ],
          weak: [
            '收盘价低于MA20，且MA20低于MA60，短中期趋势相对偏弱。',
            '价格运行于MA20下方，且均线呈MA20<MA60排列，短中期趋势相对偏弱。',
            '从均线结构看，价格位于MA20之下、MA20位于MA60之下，短中期趋势相对偏弱。'
          ],
          mixed: [
            '价格与均线位置交错，短中期趋势存在分化。',
            'MA结构与价格关系处于混合状态，短中期趋势存在分化。',
            '均线相互纠缠或与价格方向不一致，短中期趋势存在分化。'
          ]
        };
        return pick(dateKey, 'trend-' + kind, T[kind]);
      }
    },
    // 资金趋势（ETF 估算净申赎，接入后生效）
    flow: {
      id: 'FLOW-ETF',
      run: (d5, d20, dateKey) => {
        if (d5 === null || d20 === null) return null;
        const s5 = d5 > 0 ? '正' : '负', s20 = d20 > 0 ? '正' : '负';
        let kind;
        if (d5 > 0 && d20 > 0) kind = 'bothIn';
        else if (d5 < 0 && d20 < 0) kind = 'bothOut';
        else kind = 'mixed';
        const T = {
          bothIn: ['近5日及20日估算净申赎均为正，两个统计区间均呈净申购特征。', '5日与20日维度估算净申赎都为正值，短中期资金均呈净申购特征。', '从估算净申赎看，近5日与近20日均为净申购，资金呈持续流入特征。'],
          bothOut: ['近5日及20日估算净申赎均为负，两个统计区间均呈净赎回特征。', '5日与20日维度估算净申赎都为负值，短中期资金均呈净赎回特征。', '从估算净申赎看，近5日与近20日均为净赎回，资金呈持续流出特征。'],
          mixed: ['短期与中期资金变化存在分歧：5日与20日估算净申赎方向不一致。', '5日与20日估算净申赎方向相反，短期与中期资金变化存在分歧。', '短中期资金方向出现分歧，需结合后续数据观察净申赎能否收敛。']
        };
        return pick(dateKey, 'flow-' + kind, T[kind]);
      }
    },
    // 盈利与估值联合分析（接入盈利数据后生效）
    evJoint: {
      id: 'EV-JOINT',
      run: (profitUp, valUp, dateKey) => {
        if (profitUp === null || valUp === null) return null;
        let kind;
        if (profitUp && valUp) kind = 'both';
        else if (profitUp && !valUp) kind = 'profitOnly';
        else if (!profitUp && valUp) kind = 'valueOnly';
        else kind = 'none';
        const T = {
          both: ['盈利改善与估值扩张并存。', '同一期间内盈利上升、估值上升，盈利改善与估值扩张并存。', '盈利与估值同向上升，呈现盈利改善叠加估值扩张的组合。'],
          profitOnly: ['盈利改善但估值有所压缩。', '盈利上升而估值下降，盈利改善但估值有所压缩。', '盈利走强、估值回落，市场定价尚未跟随盈利改善。'],
          valueOnly: ['估值与盈利出现背离。', '盈利下降而估值上升，估值与盈利出现背离。', '估值扩张并未获得盈利改善支撑，需留意背离的持续性。'],
          none: ['盈利与估值同时承压。', '盈利下降、估值下降，盈利与估值同时承压。', '盈利与估值双双走弱，反映分子分母同时收缩。']
        };
        return pick(dateKey, 'ev-' + kind, T[kind]);
      }
    },
    // 交易情绪：RSI
    rsi: {
      id: 'SENT-RSI',
      run: (v, dateKey) => {
        if (v === null || v === undefined) return null;
        let kind = v > 70 ? 'ob' : (v < 30 ? 'os' : 'mid');
        const T = {
          ob: [`RSI14为${Calc.num(v, 1)}，进入传统超买区间。超买仅描述动能状态，不等于价格必然回调。`, `RSI14读数${Calc.num(v, 1)}，进入传统超买区间（>70）。该指标为传统动量参考，非买卖信号。`, `RSI14为${Calc.num(v, 1)}，从传统口径看已进入超买区间。`],
          os: [`RSI14为${Calc.num(v, 1)}，进入传统超卖区间。超卖仅描述动能状态，不等于价格必然反弹。`, `RSI14读数${Calc.num(v, 1)}，进入传统超卖区间（<30）。该指标为传统动量参考，非买卖信号。`, `RSI14为${Calc.num(v, 1)}，从传统口径看已进入超卖区间。`],
          mid: [`RSI14为${Calc.num(v, 1)}，处于常规区间。`, `RSI14读数${Calc.num(v, 1)}，处于30–70的常规区间，动量状态中性。`, `RSI14为${Calc.num(v, 1)}，未触及传统超买超卖阈值，动量处于常规区间。`]
        };
        return pick(dateKey, 'rsi-' + kind, T[kind]);
      }
    },
    // 全A估值温度（口径：全A中位数，非指数官方PE；阈值可追溯）。注意：RULES.valuation 已被指股PE百分位规则占用，此为市场口径规则
    marketValuation: {
      id: 'VALUATION',
      run: (v, dateKey) => {
        if (!v || v.peMedian === null || v.peMedian === undefined) return null;
        const pe = v.peMedian, pb = v.pbMedian, bnv = v.bnvRate;
        // 中位PE-TTM 分档阈值：<20 低位 / 20–35 中性 / 35–45 偏高 / >45 高位
        let kind = pe < 20 ? 'low' : (pe < 35 ? 'mid' : (pe < 45 ? 'high' : 'vhigh'));
        const pbTxt = pb !== null && pb !== undefined ? `，中位市净率 ${pb.toFixed(2)}` : '';
        const bnvTxt = bnv !== null && bnv !== undefined ? `；破净股占比 ${bnv.toFixed(2)}%` : '';
        const T = {
          low: [`全A中位市盈率 ${pe.toFixed(1)} 倍，低于20倍阈值，估值处于低位区间。`, `全A估值中位数处于低位：中位PE ${pe.toFixed(1)} 倍${pbTxt}。`, `市场整体估值偏低，全A中位市盈率 ${pe.toFixed(1)} 倍（阈值20倍以下为低位）${pbTxt}${bnvTxt}。`],
          mid: [`全A中位市盈率 ${pe.toFixed(1)} 倍，处于20–35倍中性区间。`, `全A估值处于中性区间：中位PE ${pe.toFixed(1)} 倍${pbTxt}。`, `市场估值中性，全A中位市盈率 ${pe.toFixed(1)} 倍（20–35倍区间）${pbTxt}${bnvTxt}。`],
          high: [`全A中位市盈率 ${pe.toFixed(1)} 倍，高于35倍阈值，估值偏高。`, `全A估值偏高：中位PE ${pe.toFixed(1)} 倍${pbTxt}。`, `市场估值偏高，全A中位市盈率 ${pe.toFixed(1)} 倍（35–45倍区间）${pbTxt}${bnvTxt}。`],
          vhigh: [`全A中位市盈率 ${pe.toFixed(1)} 倍，高于45倍阈值，估值处于高位区间。`, `全A估值处于高位：中位PE ${pe.toFixed(1)} 倍${pbTxt}。`, `市场整体估值处于高位，全A中位市盈率 ${pe.toFixed(1)} 倍（阈值45倍以上）${pbTxt}${bnvTxt}。`]
        };
        return pick(dateKey, 'mktval-' + kind, T[kind]);
      }
    },
    // 成分集中度（口径：跟踪ETF季报前十大持仓占净值比，非指数官方权重）
    concentration: {
      id: 'CONCENTRATION',
      run: (h, dateKey) => {
        if (!h || !h.holdings || !h.holdings.length) return null;
        const cr10 = h.cr10, top = h.holdings[0];
        // CR10 分档阈值：≥50 高集中 / 25–50 中等集中 / <25 分散
        let kind = cr10 >= 50 ? 'high' : (cr10 >= 25 ? 'mid' : 'low');
        const leaders = h.holdings.slice(0, 3).map(x => x.name).join('、');
        const T = {
          high: [`跟踪ETF前十大持仓合计占净值 ${cr10.toFixed(1)}%，权重高度集中（≥50%），龙头个股走势对指数影响显著。`, `成分集中度高：前十大合计 ${cr10.toFixed(1)}%（ETF季报口径），第一大权重股 ${top.name} 占 ${top.pct}%。`, `该指数权重集中度较高，前十大持仓合计约 ${cr10.toFixed(1)}%，龙头为${leaders}。`],
          mid: [`跟踪ETF前十大持仓合计占净值 ${cr10.toFixed(1)}%，集中度中等（25%–50%）。`, `成分集中度中等：前十大合计 ${cr10.toFixed(1)}%（ETF季报口径），第一大权重股 ${top.name} 占 ${top.pct}%。`, `权重分布相对均衡，前十大持仓合计约 ${cr10.toFixed(1)}%，主要包括${leaders}。`],
          low: [`跟踪ETF前十大持仓合计占净值 ${cr10.toFixed(1)}%，权重较分散（<25%）。`, `成分权重分散：前十大合计仅 ${cr10.toFixed(1)}%（ETF季报口径），第一大权重股 ${top.name} 占 ${top.pct}%。`, `权重高度分散，前十大持仓合计约 ${cr10.toFixed(1)}%，单一龙头影响有限。`]
        };
        return pick(dateKey, 'concentration-' + kind, T[kind]);
      }
    },
    // 市场广度（接入成分股/涨跌家数后生效）
    breadth: {
      id: 'BREADTH',
      run: (upRatio, dateKey) => {
        if (upRatio === null || upRatio === undefined) return null;
        let kind = upRatio >= 0.7 ? 'broad' : (upRatio <= 0.3 ? 'broadDown' : 'mid');
        const T = {
          broad: ['上涨比例达70%以上，上涨范围较广。', `上涨股票占比${Calc.pctPoint(upRatio * 100)}%，上涨范围较广。`, '市场普涨特征明显，上涨比例超过70%。'],
          broadDown: ['上涨比例不超过30%，下跌范围较广。', `上涨股票占比${Calc.pctPoint(upRatio * 100)}%，下跌范围较广。`, '市场普跌特征明显，上涨比例低于30%。'],
          mid: [`上涨股票占比${Calc.pctPoint(upRatio * 100)}%，个股表现分化。`, `上涨比例为${Calc.pctPoint(upRatio * 100)}%，个股表现分化。`, '上涨占比处于30%–70%之间，个股表现分化。']
        };
        return pick(dateKey, 'breadth-' + kind, T[kind]);
      }
    },
    // 成交热度（估算口径百分位）
    heat: {
      id: 'SENT-HEAT',
      run: (pct, dateKey) => {
        if (pct === null || pct === undefined) return null;
        const band = Calc.bandOf(pct);
        return pick(dateKey, 'heat', [
          `成交活跃度处于近5年${Calc.pctPoint(pct)}%分位，属于${band}水平。`,
          `以历史百分位衡量，当前成交热度位于${Calc.pctPoint(pct)}%分位（${band}）。`,
          `成交活跃度分位数为${Calc.pctPoint(pct)}%，处于历史${band}区间。`
        ]);
      }
    },
    // 波动率状态（VIX/VXN）
    volState: {
      id: 'SENT-VOL',
      run: (val, pct, label, dateKey) => {
        if (val === null || val === undefined) return null;
        const base = `${label}为${Calc.num(val, 2)}`;
        if (pct !== null && pct !== undefined) {
          return pick(dateKey, 'vol', [
            `${base}，处于其历史${Calc.pctPoint(pct)}%分位（${Calc.bandOf(pct)}）。`,
            `${base}；以自身历史分布衡量，当前位于${Calc.pctPoint(pct)}%分位。`,
            `${base}，波动率水平在历史分位上处于${Calc.bandOf(pct)}区间（${Calc.pctPoint(pct)}%）。`
          ]);
        }
        return `${base}（历史分位数据不足，暂不输出分位描述）。`;
      }
    }
  };

  // 今日核心观察：按优先级挑选 3–5 条有代表性的变化
  // signals: [{priority, changed, text, metric}]
  function coreObservations(signals, dateKey) {
    const PRI = ['extreme', 'report', 'trendChange', 'flowChange', 'heatChange', 'routine'];
    const seen = new Set();
    const out = [];
    for (const pri of PRI) {
      for (const s of signals.filter(x => x.priority === pri && x.text)) {
        if (seen.has(s.metric)) continue;
        seen.add(s.metric);
        out.push(s);
        if (out.length >= 5) return out;
      }
    }
    return out;
  }

  global.Rules = { RULES, pick, coreObservations };
})(window);
