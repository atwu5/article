/* 全球指数观察 - 每日数据采集脚本（Node >= 18，零依赖，跑在 GitHub Actions）
 * 输出 docs/data/snapshots/<date>/*.json + manifest.json
 * 原则：只写真实采集到的数据；某一项失败则跳过并记录，不虚构、不用其他数据替代。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'data', 'snapshots');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126 Safari/537.36';

function todayBJ() {
  // 北京时间日期
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
function fmtD(d) {
  const s = typeof d === 'string' ? d : d.toISOString();
  if (/^\d{8}$/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
  return s.slice(0, 10);
}

async function fetchText(url, opt = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(opt.timeout || 25000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
async function fetchJSON(url, opt) { return JSON.parse(await fetchText(url, opt)); }

async function retry(fn, n = 3, wait = 4000) {
  for (let i = 0; i < n; i++) {
    try { return await fn(); } catch (e) {
      if (i === n - 1) throw e;
      const w = wait * (i + 1) * (String(e.message).includes('501') ? 3 : 1); // 限流时加长退避
      await new Promise(r => setTimeout(r, w));
    }
  }
}

/* ---------- 腾讯日K（ifzq.gtimg.cn，CORS 开放，服务端/浏览器均可） ---------- */
async function kline(code, count, min) {
  const raw = await retry(() => fetchJSON(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,${count},qfq`));
  const node = raw.data && raw.data[code] ? raw.data[code] : (raw.data && raw.data[code + '.OQ'] ? raw.data[code + '.OQ'] : null);
  const days = node && (node.day || node.qfqday);
  if (!days || !days.length) throw new Error('kline empty');
  const daily = days.map(r => {
    // [date, open, close, high, low, volume, ...]
    return [r[0], parseFloat(r[1]), parseFloat(r[2]), parseFloat(r[3]), parseFloat(r[4]), parseFloat(r[5])];
  }).filter(r => isFinite(r[2]));
  if (daily.length < (min || 300)) throw new Error('kline too short: ' + daily.length);
  return daily;
}

/* ---------- 中证指数 PE-TTM（csindex） ---------- */
async function csiPE(indexCode) {
  const end = todayBJ().replace(/-/g, '');
  const start = '20100101';
  const raw = await retry(() => fetchJSON(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${indexCode}&startDate=${start}&endDate=${end}`, { timeout: 30000 }));
  const rows = raw.data || [];
  const series = rows.map(r => ({ d: fmtD(String(r.tradeDate)), v: r.peg ? +(+r.peg).toFixed(2) : null })).filter(r => r.v !== null && r.v > 0);
  if (series.length < 250) throw new Error('csiPE too short: ' + series.length);
  return { source: '中证指数公司（csindex.com.cn）', series };
}

/* ---------- FRED 公开 CSV（无需密钥） ---------- */
async function fredSeries(id) {
  const txt = await retry(() => fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { timeout: 30000 }));
  const lines = txt.trim().split('\n');
  const series = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const d = cols[0], v = cols[1];
    if (!d || v === undefined || v === '' || v === '.') continue;
    const num = parseFloat(v);
    if (!isFinite(num)) continue;
    series.push({ d: fmtD(d), v: +num.toFixed(2) });
  }
  if (!series.length) throw new Error('fred empty: ' + id);
  return series;
}

// 月度水平值 → 同比%
function yoy(series) {
  const out = [];
  for (let i = 12; i < series.length; i++) {
    out.push({ d: series[i].d, v: +((series[i].v / series[i - 12].v - 1) * 100).toFixed(2) });
  }
  return out;
}

/* ---------- 新浪日K备用源（A股，腾讯限流时降级） ---------- */
async function klineSina(code, count) {
  const txt = await retry(() => fetchText(`https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=${code}&scale=240&ma=no&datalen=${count}`, { timeout: 30000 }));
  const rows = JSON.parse(txt);
  if (!Array.isArray(rows) || !rows.length) throw new Error('sina kline empty');
  const daily = rows.map(r => [r.day, parseFloat(r.open), parseFloat(r.close), parseFloat(r.high), parseFloat(r.low), parseFloat(r.volume)]).filter(r => isFinite(r[2]));
  if (daily.length < 300) throw new Error('sina kline too short: ' + daily.length);
  return daily;
}

/* ---------- 指数定义 ---------- */
const INDICES = [
  { key: 'cyb', name: '创业板指', code: '399006.SZ', tencent: 'sz399006', pe: null, fredIdx: null },
  { key: 'kc50', name: '科创50', code: '000688.SH', tencent: 'sh000688', pe: '000688', fredIdx: null },
  { key: 'hs300', name: '沪深300', code: '000300.SH', tencent: 'sh000300', pe: '000300', fredIdx: null },
  { key: 'szzs', name: '上证指数', code: '000001.SH', tencent: 'sh000001', pe: '000001', fredIdx: null },
  { key: 'hstech', name: '恒生科技', code: 'HSTECH', tencent: 'hkHSTECH', pe: null, fredIdx: null },
  { key: 'ndx', name: '纳斯达克100', code: 'NDX', tencent: 'usNDX', pe: null, fredIdx: 'NASDAQ100' },
  { key: 'spx', name: '标普500', code: 'SPX', tencent: 'usINX', pe: null, fredIdx: 'SP500' }
];
const PEERS = [
  { code: 'sh000300', name: '沪深300' }, { code: 'sz399106', name: '深证综指' },
  { code: 'sz399006', name: '创业板指' }, { code: 'sh000001', name: '上证指数' },
  { code: 'hkHSI', name: '恒生指数' }, { code: 'usNDX', name: '纳斯达克100', fredIdx: 'NASDAQ100' },
  { code: 'usINX', name: '标普500', fredIdx: 'SP500' }, { code: 'usDJI', name: '道琼斯', fredIdx: 'DJIA' }
];

// 美股指数日线：腾讯接口无美股指数历史，改用 FRED 官方日线（close）。
// volume 缺失 → 成交额相关图表自动隐藏（不虚构）。open/high/low 以 close 记（指标计算仅用 close）。
function dailyFromFred(series, min) {
  // 截取近 ~2800 个交易日（11 年），满足 10 年分位窗口并控制快照体积
  const rows = series.slice(-2800).map(r => [r.d, r.v, r.v, r.v, r.v, null]);
  if (rows.length < (min || 300)) throw new Error('fred kline too short: ' + rows.length);
  return rows;
}

/* ---------- 主流程 ---------- */
/* ---------- A股市场广度 + 估值温度（新浪全表，服务端分页） ----------
 * per/pb/turnoverratio/nmc 白嫖自快照：中位PE、破净率、中位换手、流通市值总量。 */
async function cnBreadth() {
  let page = 1, up = 0, down = 0, flat = 0, limitUp = 0, limitDown = 0;
  const chgs = [], pers = [], pbs = [], turns = [];
  let amountYuan = 0, nmcYuan = 0;
  while (page <= 80) {
    const txt = await retry(() => fetchText(`https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=${page}&num=100&sort=symbol&asc=1&node=hs_a`, { timeout: 30000 }));
    let rows;
    try { rows = JSON.parse(txt); } catch (e) { break; }
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) {
      const cp = parseFloat(r.changepercent);
      if (!isFinite(cp) || !r.trade) continue;
      chgs.push(cp);
      if (cp > 0) up++; else if (cp < 0) down++; else flat++;
      const c = String(r.code);
      const lim = c.startsWith('68') || c.startsWith('30') ? 19.9 : (c.startsWith('92') || c.startsWith('43') || c.startsWith('83') || c.startsWith('87')) ? 29.9 : 9.9;
      if (cp >= lim) limitUp++;
      if (cp <= -lim) limitDown++;
      amountYuan += parseFloat(r.amount) || 0;   // 新浪 amount 单位：元
      nmcYuan += (parseFloat(r.nmc) || 0) * 1e4;       // nmc 流通市值 单位：万元
      const per = parseFloat(r.per), pb = parseFloat(r.pb), tr = parseFloat(r.turnoverratio);
      if (isFinite(per) && per > 0 && per < 300) pers.push(per);
      if (isFinite(pb) && pb > 0 && pb < 50) pbs.push(pb);
      if (isFinite(tr) && tr >= 0) turns.push(tr);
    }
    page++;
  }
  if (chgs.length < 500) throw new Error('breadth rows too few: ' + chgs.length);
  const median = arr => { const a = [...arr].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  return {
    total: chgs.length, up, down, flat, limitUp, limitDown,
    median: +median(chgs).toFixed(2), upRatio: +((up / chgs.length) * 100).toFixed(2),
    amountAllYi: +(amountYuan / 1e8).toFixed(0),
    valuation: {
      peMedian: pers.length > 1000 ? +median(pers).toFixed(2) : null,
      peMean: pers.length > 1000 ? +(pers.reduce((a, b) => a + b, 0) / pers.length).toFixed(2) : null,
      pbMedian: pbs.length > 1000 ? +median(pbs).toFixed(2) : null,
      bnvRate: pbs.length > 1000 ? +((pbs.filter(p => p < 1).length / chgs.length) * 100).toFixed(2) : null,
      turnoverMedian: turns.length > 1000 ? +median(turns).toFixed(2) : null,
      nmcFloatYi: +(nmcYuan / 1e8).toFixed(0),
      sample: pers.length
    }
  };
}

/* ---------- 中证一级行业指数涨跌（ifzq 复用） ---------- */
const CN_INDUSTRIES = [
  ['sh000908', '能源'], ['sh000909', '原材料'], ['sh000910', '工业'], ['sh000911', '可选消费'],
  ['sh000912', '主要消费'], ['sh000913', '医药卫生'], ['sh000914', '金融地产'], ['sh000915', '信息技术'],
  ['sh000916', '电信业务'], ['sh000917', '公用事业']
];
async function cnIndustries() {
  const out = [];
  for (const [code, name] of CN_INDUSTRIES) {
    const daily = await kline(code, 3, 2);
    const n = daily.length;
    const chg = n >= 2 ? +(((daily[n - 1][2] / daily[n - 2][2]) - 1) * 100).toFixed(2) : null;
    out.push({ code, name, chg, close: daily[n - 1][2] });
  }
  return out;
}

/* ---------- ETF 份额快照（腾讯字段[72]）与净申赎估算 ---------- */
const ETF_GROUPS = {
  cyb: ['sz159915', 'sz159952'],
  kc50: ['sh588000', 'sh588080'],
  hs300: ['sh510300', 'sh510330', 'sz159919', 'sh510310'],
  szzs: ['sh510760'],
  hstech: ['sh513130', 'sh513180'],
  ndx: ['sh513100', 'sh513300'],
  spx: ['sh513500']
};
async function etfShares() {
  const codes = [...new Set(Object.values(ETF_GROUPS).flat())];
  const txt = await retry(() => fetchText('https://qt.gtimg.cn/q=' + codes.join(','), { timeout: 20000 }));
  const dec = new TextDecoder('gbk').decode(await (await fetch('https://qt.gtimg.cn/q=' + codes.join(','))).arrayBuffer());
  const out = {};
  for (const line of dec.split(';')) {
    const m = line.match(/v_(\w+)=/);
    if (!m) continue;
    const f = line.split('~');
    if (f.length < 80) continue;
    const code = m[1];
    const share = parseFloat(f[72]);
    const close = parseFloat(f[3]);
    if (!isFinite(share) || share <= 0) continue;
    out[code] = { share, close, name: f[1] };
  }
  if (Object.keys(out).length < codes.length / 2) throw new Error('etf shares partial: ' + Object.keys(out).length);
  return out;
}

function mergeHist(file, date, record) {
  let h = {};
  try { h = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  h.byDate = h.byDate || {};
  if (!h.byDate[date]) h.byDate[date] = record;
  const dates = Object.keys(h.byDate).sort();
  while (dates.length > 500) { delete h.byDate[dates.shift()]; }
  fs.writeFileSync(file, JSON.stringify(h));
  return h;
}

/* ---------- 融资融券余额（东财 RPTA_RZRQ_LSHJ，单位万元） ---------- */
/* ---------- 蛋卷(雪球)指数估值：PE/PB及其历史百分位+ROE（覆盖创业板/科创50/恒生科技/纳指/标普等） ----------
 * 平替说明：国证官方 PE 接口未破解、英股盈利付费，蛋卷估值口径可作同作用替代。 */
async function danjuanEva(date) {
  const txt = await retry(() => fetchText('https://danjuanfunds.com/djapi/index_eva/dj', { timeout: 20000 }));
  const d = JSON.parse(txt);
  const items = d && d.data && d.data.items || [];
  const map = { SZ399006: 'cyb', SH000688: 'kc50', SH000300: 'hs300', HKHSTECH: 'hstech', NDX: 'ndx', SP500: 'spx' };
  const out = { date, fetchedAt: new Date().toISOString(), byKey: {} };
  for (const it of items) {
    const k = map[it.index_code];
    if (!k) continue;
    out.byKey[k] = {
      code: it.index_code, name: it.name,
      pe: it.pe || null, pePct: it.pe_percentile || null,
      pb: it.pb || null, pbPct: it.pb_percentile || null,
      roe: it.roe || null, yield: it.yeild || null,
      evaType: it.eva_type || null,
      beginAt: it.begin_at ? new Date(it.begin_at).toISOString().slice(0, 10) : null,
      ts: it.ts ? new Date(it.ts).toISOString().slice(0, 10) : null
    };
  }
  if (!Object.keys(out.byKey).length) throw new Error('danjuan eva empty');
  return out;
}

/* ---------- 制造业PMI（东财宏观，国家统计局口径）---------- */
async function macroPMI(date) {
  const txt = await retry(() => fetchText('https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PMI&columns=ALL&pageSize=24&sortColumns=REPORT_DATE&sortTypes=-1', { timeout: 20000 }));
  const d = JSON.parse(txt);
  const rows = d && d.result && d.result.data || [];
  if (!rows.length) throw new Error('pmi empty');
  const series = rows.map(r => ({ d: (r.REPORT_DATE || '').slice(0, 10), make: r.MAKE_INDEX, makeSame: r.MAKE_SAME, nmake: r.NMAKE_INDEX })).filter(r => r.make);
  return { date, latest: series[0] || null, series };
}

async function marginBalance() {
  const raw = await retry(() => fetchJSON('https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_RZRQ_LSHJ&columns=ALL&pageSize=300&sortColumns=DIM_DATE&sortTypes=-1'));
  const rows = raw.result && raw.result.data || [];
  const out = rows.filter(r => r.RZYE).reverse().map(r => ({ d: fmtD(r.DIM_DATE), rzye: +(r.RZYE / 1e8).toFixed(0), rzmre: r.RZMRE ? +(r.RZMRE / 1e8).toFixed(0) : null }));
  if (out.length < 60) throw new Error('margin too few: ' + out.length);
  return out;
}

/* ---------- 南向资金（东财陆港通历史，MUTUAL_TYPE 003/004，万元） ---------- */
async function southbound() {
  const parts = await Promise.all(['003', '004'].map(t => retry(() => fetchJSON(`https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_MUTUAL_DEAL_HISTORY&columns=ALL&filter=(MUTUAL_TYPE%3D%22${t}%22)&pageSize=120&sortColumns=TRADE_DATE&sortTypes=-1`))));
  const map = {};
  for (const raw of parts) {
    for (const r of (raw.result && raw.result.data || [])) {
      const d = fmtD(r.TRADE_DATE);
      const net = r.NET_DEAL_AMT;
      if (net === null || net === undefined) continue;
      map[d] = (map[d] || 0) + net;
    }
  }
  const out = Object.entries(map).map(([d, netWan]) => ({ d, netBuy: +(netWan / 10000).toFixed(2) })).sort((a, b) => a.d.localeCompare(b.d)).slice(-250);
  if (out.length < 60) throw new Error('southbound too few: ' + out.length);
  return out;
}

/* ---------- 单项采集入口：GIW_ONLY=breadth|industry|etf|margin|southbound|pe ---------- */
const ONLY = process.env.GIW_ONLY || (process.argv.find(a => a.startsWith('--only=')) || '').split('=')[1] || '';

/* ---------- ETF季报前十大持仓（天天基金F10，gb2312 HTML） ---------- */
async function topHoldings(etfCode) {
  const year = new Date().getFullYear();
  const months = [12, 9, 6, 3];
  for (const y of [year, year - 1]) {
    for (const m of months) {
      let txt = null;
      for (let att = 0; att < 3 && !txt; att++) {
        if (att) await new Promise(r => setTimeout(r, 1500));
        try { txt = await fetchText(`http://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=${etfCode}&year=${y}&month=${m}`, { timeout: 20000, headers: { Referer: 'http://fundf10.eastmoney.com/ccmx_' + etfCode + '.html' } }); } catch (e) { }
      }
      if (!txt || txt.includes('404')) continue;
      const rows = [];
      const trs = txt.match(/<tr>[\s\S]*?<\/tr>/g) || [];
      for (const tr of trs) {
        const cm = tr.match(/unify\/r\/[\d.]+\.(\d{6})['"]/);
        const nm = tr.match(/'tol'><a[^>]*>([^<]+)<\/a>/);
        const ps = tr.match(/([0-9.]+)%/g);
        if (cm && nm && ps) rows.push({ code: cm[1], name: nm[1], pct: +ps[ps.length - 1].replace('%', '') });
      }
      if (rows.length >= 5) {
        const seen = new Set();
        return rows.filter(r => !seen.has(r.code) && seen.add(r.code)).slice(0, 10).map(r => ({ code: r.code, name: r.name, pct: r.pct, quarter: y + 'Q' + Math.ceil(m / 3) }));
      }
    }
  }
  throw new Error('no holdings found: ' + etfCode);
}

async function collectHoldings(date, failures) {
  const primaries = { cyb: 'sz159915', kc50: 'sh588000', hs300: 'sh510300', szzs: 'sh510760', hstech: 'sh513130', ndx: 'sh513100', spx: 'sh513500' };
  const out = {};
  for (const [key, etf] of Object.entries(primaries)) {
    await new Promise(r => setTimeout(r, 1200));
    try {
      const code6 = etf.slice(2);
      const holdings = await topHoldings(code6);
      // 当日涨跌：腾讯快照
      const qts = holdings.map(h => h.code.length === 5 ? 'hk' + h.code : (h.code.startsWith('6') ? 'sh' + h.code : 'sz' + h.code));
      const dec = new TextDecoder('gbk').decode(await (await fetch('https://qt.gtimg.cn/q=' + qts.join(','))).arrayBuffer());
      const map = {};
      for (const line of dec.split(';')) {
        const m = line.match(/v_(\w+)=/);
        if (!m) continue;
        const f = line.split('~');
        if (f.length > 33) map[m[1].toUpperCase()] = parseFloat(f[32]);
      }
      holdings.forEach(h => {
        const q = h.code.length === 5 ? ('HK' + h.code) : (h.code.startsWith('6') ? 'SH' + h.code : 'SZ' + h.code);
        h.chg = isFinite(map[q]) ? map[q] : null;
      });
      out[key] = { etf: etf.slice(2), quarter: holdings[0].quarter, holdings, cr10: +holdings.reduce((a, b) => a + (b.pct || 0), 0).toFixed(2), date };
    } catch (e) { failures.push(`持仓 ${key}: ${e.message}`); }
  }
  return out;
}

async function main() {
  const date = todayBJ();
  const dir = path.join(OUT, date);
  fs.mkdirSync(dir, { recursive: true });
  const failures = [];
  const manifestIndices = {};

  // 并发限流
  async function pool(tasks, width = 4) {
    const rets = [];
    let i = 0;
    const workers = Array.from({ length: width }, async () => {
      while (i < tasks.length) { const idx = i++; rets[idx] = await tasks[idx]().catch(e => ({ __err: e })); }
    });
    await Promise.all(workers);
    return rets;
  }

  // 单项模式：只跑指定数据源，不动行情快照与 manifest
  if (ONLY && ONLY !== 'all') {
    console.log('ONLY mode:', ONLY);
    const dirs = fs.readdirSync(OUT).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const todayDir = path.join(OUT, date);
    if (ONLY === 'pe') {
      const peByCode = {};
      const peCodes = { '000688': 'kc50', '000300': 'hs300', '000001': 'szzs' };
      for (const [c, key] of Object.entries(peCodes)) {
        try {
          peByCode[c] = await csiPE(c);
          const fp = path.join(todayDir, key + '.json');
          if (fs.existsSync(fp)) {
            const snap = JSON.parse(fs.readFileSync(fp, 'utf8'));
            snap.pe = Object.assign({ note: 'PE-TTM 历史百分位样本以接口实际覆盖为准' }, peByCode[c]);
            fs.writeFileSync(fp, JSON.stringify(snap));
            console.log('pe updated', key);
          }
        } catch (e) { failures.push(`PE ${c}: ${e.message}`); }
      }
    } else {
      const map = { breadth: 0, industry: 1, etf: 2, margin: 3, southbound: 4 };
      const run = async () => {
        try {
          if (ONLY === 'breadth') {
            const b = await cnBreadth();
            mergeHist(path.join(ROOT, 'docs/data/hist/breadth-history.json'), date, b);
            if (b.valuation) mergeHist(path.join(ROOT, 'docs/data/hist/valuation-history.json'), date, b.valuation);
            fs.writeFileSync(path.join(ROOT, 'docs/data/market-cn.json'), JSON.stringify({ date, breadth: b }));
          } else if (ONLY === 'industry') {
            const ind = await cnIndustries();
            fs.writeFileSync(path.join(ROOT, 'docs/data/industry-cn.json'), JSON.stringify({ date, industries: ind }));
          } else if (ONLY === 'etf') {
            const sh = await etfShares();
            const rec = {};
            Object.entries(sh).forEach(([c, v]) => { rec[c] = { share: v.share, close: v.close }; });
            mergeHist(path.join(ROOT, 'docs/data/hist/shares-history.json'), date, rec);
            // 重算 flows
            const hist = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/data/hist/shares-history.json'), 'utf8'));
            const dates = Object.keys(hist.byDate).sort();
            const flows = {};
            for (const [key, codes] of Object.entries(ETF_GROUPS)) {
              const daily = [];
              for (let i = 1; i < dates.length; i++) {
                const d = dates[i];
                let net = 0, ok = true;
                for (const c of codes) {
                  const cur = hist.byDate[d][c], prev = hist.byDate[dates[i - 1]][c];
                  if (!cur || !prev) { ok = false; break; }
                  net += (cur.share - prev.share) * (cur.close || 0);
                }
                if (ok) daily.push({ d, net: +(net / 1e8).toFixed(2) });
              }
              if (daily.length) flows[key] = { d5: daily.length >= 5 ? +daily.slice(-5).reduce((a, b) => a + b.net, 0).toFixed(2) : null, d20: daily.length >= 20 ? +daily.slice(-20).reduce((a, b) => a + b.net, 0).toFixed(2) : null, daily: daily.slice(-120), etfCodes: codes, note: '份额变化×收盘价估算，非二级市场净买入' };
            }
            fs.writeFileSync(path.join(ROOT, 'docs/data/flows.json'), JSON.stringify(flows));
          } else if (ONLY === 'margin') {
            fs.writeFileSync(path.join(ROOT, 'docs/data/margin.json'), JSON.stringify(await marginBalance()));
          } else if (ONLY === 'southbound') {
            fs.writeFileSync(path.join(ROOT, 'docs/data/southbound.json'), JSON.stringify(await southbound()));
          } else if (ONLY === 'eva') {
            const eva = await danjuanEva(date);
            fs.writeFileSync(path.join(ROOT, 'docs/data/index-eva.json'), JSON.stringify(eva));
          } else if (ONLY === 'macro') {
            fs.writeFileSync(path.join(ROOT, 'docs/data/macro.json'), JSON.stringify(await macroPMI(date)));
          } else if (ONLY === 'holdings') {
            const out = await collectHoldings(date, failures);
            if (Object.keys(out).length) fs.writeFileSync(path.join(ROOT, 'docs/data/holdings.json'), JSON.stringify(out));
          }
        } catch (e) { failures.push(`${ONLY}: ${e.message}`); }
      };
      await run();
      console.log('DONE only=' + ONLY, JSON.stringify({ failures }));
      if (failures.length) process.exitCode = 1;
      return;
    }
    console.log('DONE only=pe', JSON.stringify({ failures }));
    return;
  }

  // 1) 行情
  const klTasks = INDICES.map(ix => async () => {
    try {
      // 今日快照已存在则复用（部分采集重跑时不重复请求）
      const existPath = path.join(dir, ix.key + '.json');
      if (fs.existsSync(existPath)) {
        try { return { ix, daily: JSON.parse(fs.readFileSync(existPath, 'utf8')).daily }; } catch (e) { }
      }
      if (ix.fredIdx) {
        const s = await retry(() => fredSeries(ix.fredIdx), 3);
        return { ix, daily: dailyFromFred(s, 900) };
      }
      let daily;
      try { daily = await kline(ix.tencent, 1600); }
      catch (e1) { daily = await klineSina(ix.tencent.slice(2), 1600); } // 腾讯限流时用新浪（A股）
      return { ix, daily };
    } catch (e) { failures.push(`${ix.key} 行情: ${e.message}`); return { ix, daily: null }; }
  });
  const peerTasks = PEERS.map(p => async () => {
    try {
      let daily;
      try { daily = p.fredIdx ? dailyFromFred(await retry(() => fredSeries(p.fredIdx), 3), 900) : await kline(p.code, 1600); }
      catch (e1) { if (!p.fredIdx) daily = await klineSina(p.code, 1600); else throw e1; }
      return { p, daily };
    }
    catch (e) { failures.push(`peer ${p.code}: ${e.message}`); return { p, daily: null }; }
  });
  const [klRes, peerRes] = await Promise.all([pool(klTasks), pool(peerTasks)]);
  const peers = {};
  peerRes.forEach(r => {
    if (r && r.daily) peers[r.p.code] = { name: r.p.name, dates: r.daily.map(x => x[0]), closes: r.daily.map(x => x[2]) };
  });

  // 2) 估值 PE
  const peByCode = {};
  const peCodes = [...new Set(INDICES.filter(ix => ix.pe).map(ix => ix.pe))];
  await pool(peCodes.map(c => async () => {
    try { peByCode[c] = await csiPE(c); } catch (e) { failures.push(`PE ${c}: ${e.message}`); }
  }));

  // 3) FRED 系列（美股两指数用）
  const fredIds = ['DGS10', 'DGS2', 'DFII10', 'T10Y2Y', 'VIXCLS', 'VXNCLS', 'BAMLH0A0HYM2', 'DTWEXBGS', 'CPILFESL', 'PCEPILFE', 'UNRATE', 'NASDAQ100', 'SP500', 'DJIA'];
  const fred = {};
  await pool(fredIds.map(id => async () => {
    try { fred[id] = await fredSeries(id); } catch (e) { failures.push(`FRED ${id}: ${e.message}`); }
  }), 5);
  const F = {};
  if (fred.DGS10) F.dgs10 = fred.DGS10;
  if (fred.DGS2) F.dgs2 = fred.DGS2;
  if (fred.DFII10) F.dfii10 = fred.DFII10;
  if (fred.T10Y2Y) F.t10y2y = fred.T10Y2Y;
  if (fred.VIXCLS) F.vix = fred.VIXCLS;
  if (fred.VXNCLS) F.vxn = fred.VXNCLS;
  if (fred.BAMLH0A0HYM2) F.hyOas = fred.BAMLH0A0HYM2;
  if (fred.DTWEXBGS) F.dxy = fred.DTWEXBGS.filter(r => r.d >= '2010-01-01');
  if (fred.CPILFESL) F.cpi = yoy(fred.CPILFESL).slice(-120);
  if (fred.PCEPILFE) F.pce = yoy(fred.PCEPILFE).slice(-120);
  if (fred.UNRATE) F.unrate = fred.UNRATE.slice(-120);

  // 4) 逐指数写快照
  const usFred = { dgs10: F.dgs10, dgs2: F.dgs2, dfii10: F.dfii10, t10y2y: F.t10y2y, dxy: F.dxy, vix: F.vix, vxn: F.vxn, hyOas: F.hyOas, cpi: F.cpi, pce: F.pce, unrate: F.unrate };
  for (const { ix, daily } of klRes) {
    if (!daily) { manifestIndices[ix.key] = { status: 'fail' }; continue; }
    const snap = {
      key: ix.key, name: ix.name, code: ix.code,
      tradeDate: daily[daily.length - 1][0],
      updated: new Date().toISOString(),
      source: ix.fredIdx ? 'FRED（' + ix.fredIdx + '，日线收盘）' : '腾讯财经 ifzq.gtimg.cn（日K）',
      quote: { close: daily[daily.length - 1][2], prevClose: daily[daily.length - 2][2], chgPct: +((daily[daily.length - 1][2] / daily[daily.length - 2][2] - 1) * 100).toFixed(2) },
      daily,
      pe: ix.pe && peByCode[ix.pe] ? Object.assign({ note: 'PE-TTM 历史百分位样本以接口实际覆盖为准' }, peByCode[ix.pe]) : null,
      fred: ['hstech', 'ndx', 'spx'].includes(ix.key) ? usFred : null
    };
    fs.writeFileSync(path.join(dir, ix.key + '.json'), JSON.stringify(snap));
    manifestIndices[ix.key] = { status: 'ok', tradeDate: snap.tradeDate, pe: !!snap.pe, rows: daily.length };
  }

  // peers.json
  if (Object.keys(peers).length) fs.writeFileSync(path.join(dir, 'peers.json'), JSON.stringify(peers));

  // 6) 免费扩展数据：广度/行业/ETF份额/融资余额/南向（逐项独立，失败不影响主流程）
  fs.mkdirSync(path.join(ROOT, 'docs/data/hist'), { recursive: true });
  const extra = {};
  await pool([
    async () => {
      try {
        const b = await cnBreadth();
        extra.breadth = b;
        mergeHist(path.join(ROOT, 'docs/data/hist/breadth-history.json'), date, b);
        if (b.valuation) mergeHist(path.join(ROOT, 'docs/data/hist/valuation-history.json'), date, b.valuation);
        fs.writeFileSync(path.join(ROOT, 'docs/data/market-cn.json'), JSON.stringify({ date, breadth: b }));
      } catch (e) { failures.push('广度: ' + e.message); }
    },
    async () => {
      // 跟踪ETF季报前十大持仓 → 集中度与龙头涨跌贡献（ETF持仓口径）
      try {
        const out = await collectHoldings(date, failures);
        if (Object.keys(out).length) {
          extra.holdings = out;
          fs.writeFileSync(path.join(ROOT, 'docs/data/holdings.json'), JSON.stringify(out));
        }
      } catch (e) { failures.push('持仓: ' + e.message); }
    },
    async () => {
      try {
        const ind = await cnIndustries();
        extra.industries = ind;
        fs.writeFileSync(path.join(ROOT, 'docs/data/industry-cn.json'), JSON.stringify({ date, industries: ind }));
      } catch (e) { failures.push('行业: ' + e.message); }
    },
    async () => {
      try {
        const sh = await etfShares();
        const rec = {};
        Object.entries(sh).forEach(([c, v]) => { rec[c] = { share: v.share, close: v.close }; });
        const hist = mergeHist(path.join(ROOT, 'docs/data/hist/shares-history.json'), date, rec);
        // 净申赎估算：Δ份额 × 当日收盘价
        const dates = Object.keys(hist.byDate).sort();
        const flows = {};
        for (const [key, codes] of Object.entries(ETF_GROUPS)) {
          const daily = [];
          for (let i = 1; i < dates.length; i++) {
            const d = dates[i];
            let net = 0, ok = true;
            for (const c of codes) {
              const cur = hist.byDate[d][c], prev = hist.byDate[dates[i - 1]][c];
              if (!cur || !prev) { ok = false; break; }
              net += (cur.share - prev.share) * (cur.close || 0);
            }
            if (ok) daily.push({ d, net: +(net / 1e8).toFixed(2) });
          }
          const d5 = daily.length >= 5 ? +daily.slice(-5).reduce((a, b) => a + b.net, 0).toFixed(2) : null;
          const d20 = daily.length >= 20 ? +daily.slice(-20).reduce((a, b) => a + b.net, 0).toFixed(2) : null;
          if (daily.length) flows[key] = { d5, d20, daily: daily.slice(-120), etfCodes: codes, note: '份额变化×收盘价估算，非二级市场净买入' };
        }
        extra.flows = flows;
        fs.writeFileSync(path.join(ROOT, 'docs/data/flows.json'), JSON.stringify(flows));
      } catch (e) { failures.push('ETF份额: ' + e.message); }
    },
    async () => {
      try {
        const m = await marginBalance();
        extra.margin = m;
        fs.writeFileSync(path.join(ROOT, 'docs/data/margin.json'), JSON.stringify(m));
      } catch (e) { failures.push('融资余额: ' + e.message); }
    },
    async () => {
      try {
        const s = await southbound();
        extra.southbound = s;
        fs.writeFileSync(path.join(ROOT, 'docs/data/southbound.json'), JSON.stringify(s));
      } catch (e) { failures.push('南向: ' + e.message); }
    },
    async () => {
      try {
        const eva = await danjuanEva(date);
        extra.eva = eva;
        fs.writeFileSync(path.join(ROOT, 'docs/data/index-eva.json'), JSON.stringify(eva));
      } catch (e) { failures.push('蛋卷估值: ' + e.message); }
    },
    async () => {
      try {
        const pmi = await macroPMI(date);
        extra.macro = pmi;
        fs.writeFileSync(path.join(ROOT, 'docs/data/macro.json'), JSON.stringify(pmi));
      } catch (e) { failures.push('PMI: ' + e.message); }
    }
  ], 5);

  // 7) manifest（采集不完整时不覆盖旧清单，避免线上数据变缺）
  const okToday = Object.values(manifestIndices).filter(v => v.status === 'ok').length;
  let prevManifest = null;
  try { prevManifest = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')); } catch (e) { }
  const prevOk = prevManifest ? Object.values(prevManifest.indices || {}).filter(v => v.status === 'ok').length : 0;
  const keepOld = prevManifest && okToday < 7 && okToday <= prevOk;
  if (keepOld) {
    console.log('WARN: today incomplete (' + okToday + '/7), keep manifest at ' + prevManifest.date);
  } else {
    const manifest = {
      date, generatedAt: new Date().toISOString(),
      indices: manifestIndices,
      failures
    };
    fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }

  // 运行日志（远端可查，诊断 Actions 环境下各源可用性）
  try {
    let runlog = [];
    try { runlog = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/data/runlog.json'), 'utf8')); } catch (e) { }
    runlog.unshift({ at: new Date().toISOString(), only: ONLY || 'all', ok: okToday, keptOld: !!keepOld, failures: failures.slice(0, 30) });
    fs.writeFileSync(path.join(ROOT, 'docs/data/runlog.json'), JSON.stringify(runlog.slice(0, 30), null, 1));
  } catch (e) { }

  const dirs = fs.readdirSync(OUT).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const d of dirs.slice(0, Math.max(0, dirs.length - 20))) {
    fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  }

  console.log('DONE', JSON.stringify({ date, ok: Object.values(manifestIndices).filter(v => v.status === 'ok').length, failures }));
  if (!Object.values(manifestIndices).some(v => v.status === 'ok')) process.exitCode = 1;
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
