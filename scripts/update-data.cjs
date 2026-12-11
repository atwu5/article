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
    try { return await fn(); } catch (e) { if (i === n - 1) throw e; await new Promise(r => setTimeout(r, wait)); }
  }
}

/* ---------- 腾讯日K（ifzq.gtimg.cn，CORS 开放，服务端/浏览器均可） ---------- */
async function kline(code, count) {
  const raw = await retry(() => fetchJSON(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,${count},qfq`));
  const node = raw.data && raw.data[code] ? raw.data[code] : (raw.data && raw.data[code + '.OQ'] ? raw.data[code + '.OQ'] : null);
  const days = node && (node.day || node.qfqday);
  if (!days || !days.length) throw new Error('kline empty');
  const daily = days.map(r => {
    // [date, open, close, high, low, volume, ...]
    return [r[0], parseFloat(r[1]), parseFloat(r[2]), parseFloat(r[3]), parseFloat(r[4]), parseFloat(r[5])];
  }).filter(r => isFinite(r[2]));
  if (daily.length < 300) throw new Error('kline too short: ' + daily.length);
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

  // 1) 行情
  const klTasks = INDICES.map(ix => async () => {
    try {
      if (ix.fredIdx) {
        const s = await retry(() => fredSeries(ix.fredIdx), 3);
        return { ix, daily: dailyFromFred(s, 900) };
      }
      return { ix, daily: await kline(ix.tencent, 1600) };
    } catch (e) { failures.push(`${ix.key} 行情: ${e.message}`); return { ix, daily: null }; }
  });
  const peerTasks = PEERS.map(p => async () => {
    try {
      const daily = p.fredIdx ? dailyFromFred(await retry(() => fredSeries(p.fredIdx), 3), 900) : await kline(p.code, 1600);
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
      fred: (ix.key === 'ndx' || ix.key === 'spx') ? usFred : null
    };
    fs.writeFileSync(path.join(dir, ix.key + '.json'), JSON.stringify(snap));
    manifestIndices[ix.key] = { status: 'ok', tradeDate: snap.tradeDate, pe: !!snap.pe, rows: daily.length };
  }

  // peers.json
  if (Object.keys(peers).length) fs.writeFileSync(path.join(dir, 'peers.json'), JSON.stringify(peers));

  // 5) manifest（保留最近 20 天快照目录）
  const manifest = {
    date, generatedAt: new Date().toISOString(),
    indices: manifestIndices,
    failures
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const dirs = fs.readdirSync(OUT).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const d of dirs.slice(0, Math.max(0, dirs.length - 20))) {
    fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  }

  console.log('DONE', JSON.stringify({ date, ok: Object.values(manifestIndices).filter(v => v.status === 'ok').length, failures }));
  if (!Object.values(manifestIndices).some(v => v.status === 'ok')) process.exitCode = 1;
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
