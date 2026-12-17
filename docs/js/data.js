/* 数据层：快照加载、缓存、盘中实时报价（腾讯 JSONP，GBK） */
(function (global) {
  'use strict';
  const LS = 'giw.snapshots.v1';

  const INDEX_KEYS = ['cyb', 'kc50', 'hs300', 'szzs', 'hstech', 'ndx', 'spx'];
  const META = {
    cyb:    { name: '创业板指',   code: '399006.SZ', tencent: 'sz399006',  market: 'A股',   tz: 'Asia/Shanghai' },
    kc50:   { name: '科创50',     code: '000688.SH', tencent: 'sh000688',  market: 'A股',   tz: 'Asia/Shanghai' },
    hs300:  { name: '沪深300',    code: '000300.SH', tencent: 'sh000300',  market: 'A股',   tz: 'Asia/Shanghai' },
    szzs:   { name: '上证指数',   code: '000001.SH', tencent: 'sh000001',  market: 'A股',   tz: 'Asia/Shanghai' },
    hstech: { name: '恒生科技',   code: 'HSTECH',    tencent: 'hkHSTECH',  market: '港股',  tz: 'Asia/Hong_Kong' },
    ndx:    { name: '纳斯达克100', code: 'NDX',      tencent: 'usNDX',     market: '美股',  tz: 'America/New_York' },
    spx:    { name: '标普500',    code: 'SPX',       tencent: 'usINX',     market: '美股',  tz: 'America/New_York' }
  };

  async function fetchJSON(url, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
    try {
      const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  // 快照缓存：localStorage 快照留档（离线可用），远端 manifest 更新时刷新
  function readCache() { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } }
  function writeCache(c) { try { localStorage.setItem(LS, JSON.stringify(c)); } catch (e) { /* 空间不足则忽略 */ } }

  async function loadAll(onProgress) {
    const cache = readCache();
    let manifest = null;
    try { manifest = await fetchJSON('data/snapshots/manifest.json'); } catch (e) { manifest = null; }
    if (!manifest || !manifest.date) throw new Error('无法获取数据快照清单（manifest.json），可能网络较慢或首次部署尚未运行采集任务，请稍后重试');
    const date = manifest.date;
    const cacheKey = manifest.generatedAt ? date + '@' + manifest.generatedAt : date; // 同日重跑也能更新缓存
    const out = { date, manifest, indices: {}, peers: null };
    let done = 0;
    const tasks = INDEX_KEYS.map(async key => {
      let snap = cache[cacheKey] && cache[cacheKey][key];
      if (!snap) {
        try { snap = await fetchJSON('data/snapshots/' + date + '/' + key + '.json', 45000); }
        catch (e) { snap = null; }
      }
      out.indices[key] = snap;
      done++;
      if (onProgress) onProgress(key, !!snap, done, INDEX_KEYS.length);
    });
    const peerTask = fetchJSON('data/snapshots/' + date + '/peers.json').then(p => { out.peers = p; }).catch(() => { out.peers = null; });
    // 免费扩展数据（独立文件，失败不影响主流程）
    const extras = [
      ['data/market-cn.json', 'marketCN'], ['data/industry-cn.json', 'industry'],
      ['data/flows.json', 'flows'], ['data/margin.json', 'margin'],
      ['data/southbound.json', 'southbound'], ['data/hist/shares-history.json', 'sharesHist'],
      ['data/hist/breadth-history.json', 'breadthHist'],
      ['data/holdings.json', 'holdings'],
      ['data/hist/valuation-history.json', 'valuationHist'],
      ['data/index-eva.json', 'indexEva'],
      ['data/macro.json', 'macro']
    ];
    const extTasks = extras.map(async ([u, k]) => {
      try { out[k] = await fetchJSON(u, 20000); } catch (e) { out[k] = null; }
    });
    await Promise.all([...tasks, peerTask, ...extTasks]);
    // 写缓存（按生成时间作键，避免同日重跑读到旧内容）
    const c = readCache();
    c[cacheKey] = {};
    INDEX_KEYS.forEach(k => { if (out.indices[k]) c[cacheKey][k] = out.indices[k]; });
    Object.keys(c).filter(d => d !== cacheKey).forEach(d => delete c[d]); // 只留最新一份
    writeCache(c);
    return out;
  }

  // 盘中实时报价：腾讯 qt.gtimg.cn（script 注入，GBK）
  let scriptSeq = 0;
  function liveQuotes(codes) {
    return new Promise(resolve => {
      const cb = '_giw_live_' + (++scriptSeq);
      const s = document.createElement('script');
      const timer = setTimeout(() => { cleanup(); resolve(null); }, 8000);
      function cleanup() { clearTimeout(timer); try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); }
      window[cb] = (raw) => {
        cleanup();
        try {
          const out = {};
          const re = /v_(\w+)="([^"]*)"/g; let m;
          while ((m = re.exec(raw)) !== null) {
            const f = m[2].split('~');
            if (f.length < 40) continue;
            out[m[1]] = { name: f[1], code: f[2], close: parseFloat(f[3]), prevClose: parseFloat(f[4]), ts: f[30] || '', chgPct: parseFloat(f[32]) };
          }
          resolve(out);
        } catch (e) { resolve(null); }
      };
      s.src = 'https://qt.gtimg.cn/q=' + codes.join(',') + '&fmt=js&cb=' + cb;
      s.charset = 'gbk';
      s.onerror = () => { cleanup(); resolve(null); };
      document.head.appendChild(s);
    });
  }

  global.Store = { META, INDEX_KEYS, loadAll, liveQuotes, fetchJSON };
})(window);
