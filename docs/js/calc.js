/* 全球指数观察 - 指标计算引擎（纯函数，零 DOM）
 * 全部基于真实快照数据计算，缺失数据返回 null，不虚构。 */
(function (global) {
  'use strict';

  function last(arr) { return arr && arr.length ? arr[arr.length - 1] : null; }

  // 区间收益率：最新收盘 ÷ 区间起始收盘 - 1；days 为交易日数
  function periodReturn(closes, days) {
    if (!closes || closes.length < days + 1) return null;
    const a = closes[closes.length - 1 - days], b = last(closes);
    if (!a) return null;
    return b / a - 1;
  }

  function yearStartReturn(dates, closes) {
    if (!dates || !closes || dates.length < 2) return null;
    const y = last(dates).slice(0, 4);
    let base = null;
    for (let i = 0; i < dates.length; i++) {
      if (dates[i].slice(0, 4) === y) { base = i > 0 ? closes[i - 1] : closes[0]; break; }
    }
    if (base === null || !base) return null;
    return last(closes) / base - 1;
  }

  function ma(closes, n, i) {
    if (i === undefined) i = closes.length - 1;
    if (i + 1 < n) return null;
    let s = 0;
    for (let k = i - n + 1; k <= i; k++) s += closes[k];
    return s / n;
  }

  function maSeries(closes, n) {
    const out = [];
    for (let i = 0; i < closes.length; i++) out.push(i + 1 < n ? null : ma(closes, n, i));
    return out;
  }

  // 近一年（约 244 交易日）最高收盘回撤
  function drawdown(dates, closes, days) {
    days = days || 244;
    if (!closes || !closes.length) return null;
    const from = Math.max(0, closes.length - days);
    let hi = -Infinity;
    for (let i = from; i < closes.length; i++) hi = Math.max(hi, closes[i]);
    return last(closes) / hi - 1;
  }

  function drawdownSeries(dates, closes, days) {
    days = days || 244;
    const out = [];
    for (let i = 0; i < closes.length; i++) {
      const from = Math.max(0, i - days + 1);
      let hi = -Infinity;
      for (let k = from; k <= i; k++) hi = Math.max(hi, closes[k]);
      out.push(closes[i] / hi - 1);
    }
    return out;
  }

  // RSI14（Wilder 平滑）
  function rsiSeries(closes, n) {
    n = n || 14;
    const out = closes.map(() => null);
    if (closes.length < n + 1) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= n; i++) {
      const d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else loss -= d;
    }
    gain /= n; loss /= n;
    out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (let i = n + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      gain = (gain * (n - 1) + (d > 0 ? d : 0)) / n;
      loss = (loss * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  }

  function bias(closes, n) {
    const m = ma(closes, n);
    if (m === null || !m) return null;
    return (last(closes) / m - 1) * 100;
  }

  // 年化波动率（日收益率标准差 × sqrt(244)）
  function annualVol(closes, days) {
    days = days || 244;
    if (!closes || closes.length < days + 1) return null;
    const rets = [];
    for (let i = closes.length - days; i < closes.length; i++) rets.push(closes[i] / closes[i - 1] - 1);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const v = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (rets.length - 1);
    return Math.sqrt(v) * Math.sqrt(244) * 100;
  }

  // 历史百分位 =（低于数 + 等于数×0.5）/ 有效样本 × 100
  function percentile(series, window, current) {
    if (current === undefined) current = last(series);
    if (current === null || current === undefined || !series || !series.length) return null;
    const vals = (window ? series.slice(-window) : series).filter(v => v !== null && v !== undefined && isFinite(v));
    if (vals.length < 30) return null; // 样本不足不给分位
    let low = 0, eq = 0;
    for (const v of vals) { if (v < current) low++; else if (v === current) eq++; }
    return (low + eq * 0.5) / vals.length * 100;
  }

  function quantile(series, q) {
    const vals = series.filter(v => v !== null && v !== undefined && isFinite(v)).sort((a, b) => a - b);
    if (!vals.length) return null;
    const i = (vals.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (i - lo);
  }

  // 五段式状态：0-20 极低 / 20-40 偏低 / 40-60 适中 / 60-80 偏高 / 80-100 极高（左闭右开，末段含100）
  function bandOf(pct) {
    if (pct === null || pct === undefined) return null;
    if (pct >= 80) return '极高';
    if (pct >= 60) return '偏高';
    if (pct >= 40) return '适中';
    if (pct >= 20) return '偏低';
    return '极低';
  }

  function pctStr(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v * 100).toFixed(d === undefined ? 2 : d) + '%';
  }
  function pctPoint(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return v.toFixed(d === undefined ? 1 : d);
  }
  function signedPct(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + (v * 100).toFixed(d === undefined ? 2 : d) + '%';
  }
  function signedPoint(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(d === undefined ? 2 : d);
  }
  function num(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return v.toFixed(d === undefined ? 2 : d);
  }

  // 归一化对比序列（起点=100）
  function normalize(dates, closes, fromDays) {
    if (!closes || closes.length < 2) return null;
    const from = fromDays ? Math.max(0, closes.length - fromDays) : 0;
    const d = dates.slice(from), c = closes.slice(from), base = c[0];
    if (!base) return null;
    return { dates: d, values: c.map(v => v / base * 100) };
  }

  // 估算成交额：index K 线只有成交量（手），量×100×收盘价 估算（需标注口径）
  function amountSeries(daily) {
    if (!daily) return null;
    return daily.map(r => r[5] ? r[5] * 100 * r[2] : null);
  }

  global.Calc = {
    last, periodReturn, yearStartReturn, ma, maSeries, drawdown, drawdownSeries,
    rsiSeries, bias, annualVol, percentile, quantile, bandOf,
    pctStr, pctPoint, signedPct, signedPoint, num, normalize, amountSeries
  };
})(window);
