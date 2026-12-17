/* 七套指数专属文章模板（声明式配置，新增指数只加配置不改引擎）
 * section.type 由 article.js 的建造器实现；数据未接入的模块自动隐藏并标注原因。 */
(function (global) {
  'use strict';

  const SECTIONS = [
    { id: 'dashboard', title: '核心指标看板', type: 'dashboard', hideable: false },
    { id: 'core',      title: '今日核心观察', type: 'core',      hideable: false },
    { id: 'perf',      title: '近期表现',     type: 'perf' },
    { id: 'valuation', title: '当前估值',     type: 'valuation' },
    { id: 'growth',    title: '成长与盈利',   type: 'growth' },
    { id: 'flow',      title: '资金动向',     type: 'flow' },
    { id: 'structure', title: '行业与结构',   type: 'structure' },
    { id: 'macro',     title: '宏观与流动性', type: 'macro' },
    { id: 'sentiment', title: '市场交易情绪', type: 'sentiment' },
    { id: 'watch',     title: '后续值得关注的指标变化', type: 'watch' }
  ];

  // 图表 id → 通用建造器（charts.js）：trend/ma/periodBar/drawdown/relative/peBand/peHistory/amountPct/volHist/rsiHist/macroRate/macroCPI/vixHist/hyOas
  const TEMPLATES = {
    cyb: {
      key: 'cyb', label: '创业板观察', name: '创业板指', code: '399006.SZ',
      intro: '研究重点：成长股估值、盈利能力、资金流向、交易拥挤度。',
      peers: ['sh000300', 'sz399106'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '创业板近期表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '相对沪深300表现' },
        { id: 'valuation', title: '创业板当前估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: 'PE-TTM 口径为中证指数口径；创业板指估值数据暂未稳定接入免费公开接口时自动降级。' },
        { id: 'flow', title: 'ETF资金动向', type: 'flow' },
        { id: 'structure', title: '行业与龙头贡献', type: 'structure',
          note: '成分股权重与行业分类数据暂未接入，模块默认隐藏。' },
        { id: 'sentiment', title: '交易热度', type: 'sentiment', charts: ['sentBand', 'amountTrend', 'rsiHist'],
          note: '成交额为成交量×收盘价估算口径。' },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'growth', 'pmi', 'etfFlow', 'heat']
    },
    kc50: {
      key: 'kc50', label: '科创板观察', name: '科创50', code: '000688.SH',
      intro: '研究重点：科技产业景气度、研发投入、盈利兑现、科技企业估值。',
      peers: ['sh000300', 'sz399006'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '指数表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与创业板指、沪深300相对收益' },
        { id: 'valuation', title: '科技企业估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: 'PS-TTM 及亏损企业占比数据暂未接入免费公开接口。' },
        { id: 'structure', title: '科技行业表现', type: 'structure',
          note: '成分股行业统计暂未接入，模块默认隐藏。' },
        { id: 'sentiment', title: '资金与交易情绪', type: 'sentiment', charts: ['sentBand', 'amountTrend', 'rsiHist'],
          note: 'ETF份额历史逐日积累中；成交额为估算口径。' },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'growth', 'pmi', 'heat']
    },
    hs300: {
      key: 'hs300', label: '沪深300观察', name: '沪深300', code: '000300.SH',
      intro: '研究重点：核心资产估值、股债相对定价、盈利质量、长期配置研究。',
      peers: ['sh000001', 'sz399006'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '核心资产表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与上证指数、创业板指对比' },
        { id: 'valuation', title: '核心资产估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: '股息率数据暂未接入免费公开接口。' },
        { id: 'flow', title: '资金与交易情绪', type: 'flow' },
        { id: 'structure', title: '行业与龙头贡献', type: 'structure' },
        { id: 'sentiment', title: '交易情绪', type: 'sentiment', charts: ['sentBand', 'amountTrend', 'rsiHist'] },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'equityBond', 'growth', 'pmi', 'heat']
    },
    szzs: {
      key: 'szzs', label: '上证指数观察', name: '上证指数', code: '000001.SH',
      intro: '研究重点：A股整体市场趋势、市场广度、赚钱效应、成交活跃度。',
      peers: ['sh000300', 'sz399006'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '大盘表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与沪深300、创业板指收益对比' },
        { id: 'valuation', title: '市场估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: '全A数据属市场环境指标，不表述为上证综指成分股数据。' },
        { id: 'market', title: 'A股赚钱效应与行业轮动', type: 'market' },
        { id: 'structure', title: '行业与龙头贡献', type: 'structure' },
        { id: 'sentiment', title: '市场成交活跃度', type: 'sentiment', charts: ['sentBand', 'amountTrend', 'rsiHist'],
          note: '融资余额数据暂未接入；全A成交额为沪深两大指数成交估算加总口径。' },
        { id: 'trend', title: '市场趋势', type: 'trend', charts: ['ma', 'rsiHist'] },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'amount', 'breadth', 'maTrend']
    },
    hstech: {
      key: 'hstech', label: '恒生科技观察', name: '恒生科技', code: 'HSTECH',
      intro: '研究重点：港股科技盈利修复、南向资金、全球流动性。',
      peers: ['hkHSI', 'usNDX', 'sz399006'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '指数表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与恒生指数、纳斯达克100相对收益' },
        { id: 'valuation', title: '港股科技估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: '恒生科技PE-TTM官方历史数据暂未接入免费公开接口，接入前本模块图表自动隐藏。' },
        { id: 'flow', title: '南向资金', type: 'southflow' },
        { id: 'macro', title: '海外流动性环境', type: 'macro', charts: ['macroRate'],
          note: '美国10年期国债收益率、10年期通胀保值收益率（实际利率参考）、美元指数（美联储广义贸易加权）。' },
        { id: 'sentiment', title: '市场交易情绪', type: 'sentiment', charts: ['sentBand', 'amountTrend', 'rsiHist'] },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'growth', 'pmi', 'southbound', 'usReal']
    },
    ndx: {
      key: 'ndx', label: '纳斯达克100观察', name: '纳斯达克100', code: 'NDX',
      intro: '研究重点：美国大型成长企业盈利、科技龙头、利率敏感性。',
      peers: ['usINX', 'usDJI'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '指数表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与标普500、道琼斯相对表现' },
        { id: 'valuation', title: '科技成长股估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: 'Forward PE 属增强模块（需一致预期数据授权），暂未接入。' },
        { id: 'macro', title: '美国利率环境', type: 'macro', charts: ['macroRate'],
          note: '美国10年期国债收益率、10年期通胀保值收益率（实际利率参考）、2年期国债收益率、美元指数。' },
        { id: 'sentiment', title: '交易风险偏好', type: 'sentiment', charts: ['sentBand', 'vixHist', 'rsiHist'],
          vixKey: 'vxn', vixLabel: 'VXN', note: 'VXN 为纳斯达克100波动率指数（CBOE，收盘值）。' },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'growth', 'usReal', 'vxn']
    },
    spx: {
      key: 'spx', label: '标普500观察', name: '标普500', code: 'SPX',
      intro: '研究重点：美国经济周期、企业盈利周期、市场估值、系统性风险。',
      peers: ['usNDX', 'usDJI'],
      sections: [
        { id: 'dashboard', title: '核心指标看板', type: 'dashboard' },
        { id: 'core', title: '今日核心观察', type: 'core' },
        { id: 'perf', title: '美国核心资产表现', type: 'perf',
          charts: ['trend', 'periodBar', 'drawdown', 'relative'], relNote: '与纳斯达克100、道琼斯收益对比' },
        { id: 'valuation', title: '市场估值', type: 'valuation', charts: ['peBand', 'peHistory'],
          note: 'Forward PE 属增强模块，暂未接入；CAPE(席勒市盈率)暂未接入。' },
        { id: 'macro', title: '美国宏观经济环境', type: 'macro', charts: ['macroCPI', 'macroRate'],
          note: 'CPI/PCE 为同比口径；失业率为月度；PMI 数据源暂未接入。' },
        { id: 'sentiment', title: '市场恐慌情绪', type: 'sentiment', charts: ['sentBand', 'vixHist', 'hyOas'],
          vixKey: 'vix', vixLabel: 'VIX', note: '高收益债信用利差为 ICE BofA 美国高收益企业债期权调整利差（FRED）。' },
        { id: 'watch', title: '后续值得关注的指标变化', type: 'watch' }
      ],
      core: ['pePct', 'growth', 'vix', 'hyOas']
    }
  };

  // 看板指标定义：resolve 由 article.js 的指标解析器完成
  const CORE_DEFS = {
    pePct:    { label: 'PE-TTM 百分位', unit: '%', hint: '历史百分位（中证官方或蛋卷估值口径）' },
    growth:   { label: '盈利能力 ROE',  unit: '',  hint: '指数成分ROE（蛋卷估值口径，替代付费盈利增速）' },
    pmi:      { label: '制造业PMI',     unit: '',  hint: '宏观景气（国家统计局，盈利前瞻）' },
    etfFlow:  { label: 'ETF净申赎',     unit: '',  hint: '份额变化估算（5日）' },
    heat:     { label: '交易热度',      unit: '',  hint: '成交额百分位（估算口径）' },
    equityBond: { label: '盈利收益率',  unit: 'pct', hint: '1/PE-TTM（蛋卷估值口径）' },
    amount:   { label: '成交活跃度',    unit: '',  hint: '成交额历史百分位（估算口径）' },
    breadth:  { label: '上涨家数占比',  unit: '',  hint: '全A市场广度' },
    maTrend:  { label: '市场趋势',      unit: '',  hint: 'MA20/MA60 结构' },
    southbound: { label: '南向资金',    unit: '',  hint: '港股通合计净买入（5日）' },
    usReal:   { label: '美国实际利率',  unit: '%', hint: '10年期TIPS收益率' },
    vxn:      { label: 'VXN',           unit: '',  hint: '纳指波动率指数' },
    vix:      { label: 'VIX',           unit: '',  hint: '标普波动率指数' },
    hyOas:    { label: '信用利差',      unit: 'pct', hint: '美国高收益债OAS' }
  };

  global.Templates = { SECTIONS, TEMPLATES, CORE_DEFS };
})(window);
