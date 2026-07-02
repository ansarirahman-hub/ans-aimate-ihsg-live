/*
  Ans_AImate IHSG Live Connector
  Run: node server.js
  Open: http://localhost:3000

  Data source: Yahoo Finance chart endpoint through this local backend proxy.
  For production/official use, replace with licensed IDX Data Services or your market data vendor.
*/

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CACHE_TTL_MS = 60 * 1000;
const cache = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const SAMPLE_SYMBOLS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'ANTM', 'ADRO', 'GOTO'];

function json(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(payload));
}

function normalizeSymbol(input) {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw) return 'BBCA.JK';
  if (raw === 'IHSG' || raw === 'JKSE' || raw === '^JKSE') return '^JKSE';
  if (raw.includes('.JK') || raw.startsWith('^')) return raw;
  return `${raw}.JK`;
}

function displaySymbol(yahooSymbol) {
  if (yahooSymbol === '^JKSE') return 'IHSG';
  return yahooSymbol.replace('.JK', '');
}

async function cachedFetchJson(key, fetcher) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.time < CACHE_TTL_MS) return hit.data;
  const data = await fetcher();
  cache.set(key, { time: Date.now(), data });
  return data;
}

async function fetchYahooChart(symbol, range = '1y', interval = '1d') {
  const normalized = normalizeSymbol(symbol);
  const cacheKey = `chart:${normalized}:${range}:${interval}`;
  return cachedFetchJson(cacheKey, async () => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(normalized)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false&events=div%2Csplits`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 Ans_AImate/1.0',
        'Accept': 'application/json,text/plain,*/*'
      }
    });
    if (!response.ok) throw new Error(`Yahoo response ${response.status}`);
    const data = await response.json();
    const result = data && data.chart && data.chart.result && data.chart.result[0];
    const error = data && data.chart && data.chart.error;
    if (!result) throw new Error(error ? JSON.stringify(error) : 'No chart result');
    return parseYahooChart(result, normalized);
  });
}

function parseYahooChart(result, normalized) {
  const timestamps = result.timestamp || [];
  const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
  const meta = result.meta || {};
  const candles = timestamps.map((ts, i) => ({
    t: ts * 1000,
    date: new Date(ts * 1000).toISOString().slice(0, 10),
    open: safeNum(quote.open && quote.open[i]),
    high: safeNum(quote.high && quote.high[i]),
    low: safeNum(quote.low && quote.low[i]),
    close: safeNum(quote.close && quote.close[i]),
    volume: safeNum(quote.volume && quote.volume[i]) || 0
  })).filter(c => Number.isFinite(c.close));

  const last = candles[candles.length - 1] || null;
  const prev = candles[candles.length - 2] || null;
  const change = last && prev ? last.close - prev.close : safeNum(meta.regularMarketPrice) - safeNum(meta.chartPreviousClose);
  const changePercent = last && prev && prev.close ? (change / prev.close) * 100 : safeNum(meta.regularMarketChangePercent);

  return {
    symbol: displaySymbol(normalized),
    yahooSymbol: normalized,
    currency: meta.currency || 'IDR',
    exchangeName: meta.exchangeName || '',
    fullExchangeName: meta.fullExchangeName || '',
    regularMarketTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : (last ? last.t : Date.now()),
    price: last ? last.close : safeNum(meta.regularMarketPrice),
    previousClose: prev ? prev.close : safeNum(meta.chartPreviousClose),
    change: safeNum(change),
    changePercent: safeNum(changePercent),
    candles
  };
}

function safeNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function sma(values, period) {
  const out = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!Number.isFinite(value)) continue;
    sum += value;
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function ema(values, period) {
  const out = Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let previous = null;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!Number.isFinite(value)) continue;
    if (previous === null) previous = value;
    else previous = value * k + previous * (1 - k);
    out[i] = previous;
  }
  return out;
}

function rsi(values, period = 14) {
  const out = Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function lastFinite(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}

function analyzeChart(chart, marketContext = null) {
  const candles = chart.candles || [];
  const closes = candles.map(c => c.close);
  const highs = candles.map(c => c.high).filter(Number.isFinite);
  const lows = candles.map(c => c.low).filter(Number.isFinite);
  const volumes = candles.map(c => c.volume || 0);

  const ma20 = sma(closes, 20);
  const ma50 = sma(closes, 50);
  const ma200 = sma(closes, 200);
  const ema9 = ema(closes, 9);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const ema200 = ema(closes, 200);
  const rsi14 = rsi(closes, 14);
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const macdLine = closes.map((_, i) => Number.isFinite(ema12[i]) && Number.isFinite(ema26[i]) ? ema12[i] - ema26[i] : null);
  const signalLine = ema(macdLine.map(v => Number.isFinite(v) ? v : 0), 9);
  const histogram = macdLine.map((v, i) => Number.isFinite(v) && Number.isFinite(signalLine[i]) ? v - signalLine[i] : null);

  const price = chart.price || closes[closes.length - 1];
  const recent90 = candles.slice(-90);
  const support = Math.min(...recent90.map(c => c.low).filter(Number.isFinite));
  const resistance = Math.max(...recent90.map(c => c.high).filter(Number.isFinite));
  const high52 = Math.max(...highs.slice(-252));
  const low52 = Math.min(...lows.slice(-252));
  const pricePosition = high52 > low52 ? ((price - low52) / (high52 - low52)) * 100 : 50;
  const avgVol20 = volumes.slice(-20).reduce((a, b) => a + b, 0) / Math.max(1, volumes.slice(-20).length);
  const latestVol = volumes[volumes.length - 1] || 0;
  const volumeRatio = avgVol20 ? latestVol / avgVol20 : 0;
  const latestRsi = lastFinite(rsi14);
  const latestMacd = lastFinite(macdLine);
  const latestSignal = lastFinite(signalLine);
  const latestHist = lastFinite(histogram);
  const latestMa20 = lastFinite(ma20);
  const latestMa50 = lastFinite(ma50);
  const latestMa200 = lastFinite(ma200);
  const latestEma9 = lastFinite(ema9);
  const latestEma20 = lastFinite(ema20);
  const latestEma50 = lastFinite(ema50);
  const latestEma200 = lastFinite(ema200);

  let score = 0;
  const reasons = [];

  if (price > latestEma20) { score += 1; reasons.push('Harga berada di atas EMA20, momentum pendek cukup baik.'); }
  else { score -= 1; reasons.push('Harga masih di bawah EMA20, momentum pendek belum kuat.'); }

  if (latestEma20 > latestEma50) { score += 1; reasons.push('EMA20 berada di atas EMA50, tren menengah cenderung positif.'); }
  else { score -= 1; reasons.push('EMA20 masih di bawah EMA50, tren menengah belum sehat.'); }

  if (price > latestMa200 || price > latestEma200) { score += 1; reasons.push('Harga relatif masih menjaga tren besar di atas MA/EMA200.'); }
  else { score -= 1; reasons.push('Harga berada di bawah MA/EMA200, tren besar perlu hati-hati.'); }

  if (latestRsi < 30) { score += 1; reasons.push('RSI oversold, ada potensi pantulan tetapi tetap perlu konfirmasi.'); }
  else if (latestRsi >= 45 && latestRsi <= 65) { score += 1; reasons.push('RSI berada di zona sehat, belum terlalu panas.'); }
  else if (latestRsi > 75) { score -= 2; reasons.push('RSI sangat tinggi, risiko koreksi lebih besar.'); }
  else if (latestRsi < 40) { score -= 1; reasons.push('RSI lemah, tekanan jual masih terasa.'); }

  if (latestHist > 0 && latestMacd > latestSignal) { score += 1; reasons.push('MACD bullish, histogram positif.'); }
  else { score -= 1; reasons.push('MACD belum mendukung, histogram masih lemah/negatif.'); }

  if (volumeRatio > 1.25 && chart.change > 0) { score += 1; reasons.push('Volume naik saat harga menguat, konfirmasi beli lebih baik.'); }
  else if (volumeRatio > 1.4 && chart.change < 0) { score -= 1; reasons.push('Volume naik saat harga turun, distribusi perlu diwaspadai.'); }
  else reasons.push('Volume belum memberi konfirmasi kuat.');

  if (pricePosition < 30) { score += 1; reasons.push('Posisi harga relatif rendah terhadap range 52 minggu.'); }
  else if (pricePosition > 85) { score -= 1; reasons.push('Posisi harga sudah tinggi terhadap range 52 minggu.'); }
  else reasons.push('Posisi harga berada di area tengah range 52 minggu.');

  if (marketContext && marketContext.marketSentiment) {
    if (marketContext.marketSentiment === 'positive') { score += 1; reasons.push('IHSG mendukung, sentimen pasar umum positif.'); }
    if (marketContext.marketSentiment === 'negative') { score -= 1; reasons.push('IHSG melemah, sentimen pasar umum negatif.'); }
  }

  const rsiText = latestRsi > 70 ? 'overbought / mulai panas' : latestRsi < 30 ? 'oversold / rawan tapi bisa rebound' : latestRsi >= 45 ? 'sehat / netral positif' : 'lemah';
  const macdText = latestHist > 0 ? 'bullish, momentum mulai mendukung' : 'bearish/lemah, tunggu konfirmasi';
  const priceText = pricePosition > 85 ? 'sudah tinggi' : pricePosition < 30 ? 'masih relatif rendah' : 'area tengah / wajar';
  const volText = volumeRatio > 1.25 ? 'volume di atas rata-rata' : volumeRatio < 0.75 ? 'volume sepi' : 'volume normal';

  let verdict;
  let verdictClass;
  if (score >= 5) { verdict = 'BELI BERTAHAP'; verdictClass = 'buy'; }
  else if (score >= 3) { verdict = 'BELI JIKA KONFIRMASI'; verdictClass = 'confirm'; }
  else if (score >= 1) { verdict = 'TUNGGU / PANTAU'; verdictClass = 'wait'; }
  else { verdict = 'HINDARI DULU'; verdictClass = 'avoid'; }

  const nearSupport = Math.abs(price - support) / price * 100 < 3;
  const nearResistance = Math.abs(price - resistance) / price * 100 < 3;
  const breakout = price >= resistance * 0.995 && volumeRatio > 1.2;

  const playbook = {
    scalping: (price > latestEma9 && latestHist > 0 && volumeRatio > 1.1)
      ? 'Scalping bisa dipertimbangkan dengan porsi kecil karena harga di atas EMA9, MACD positif, dan volume cukup hidup. Tetap pakai cut loss ketat.'
      : 'Untuk scalping sebaiknya tunggu, karena momentum intraday/pendek belum cukup kuat atau volume belum mendukung.',
    swing: breakout
      ? 'Untuk swing, skenario breakout cukup menarik bila candle bertahan di atas resistance dengan volume besar.'
      : nearSupport
        ? 'Untuk swing, area dekat support menarik untuk pantauan, tetapi tunggu pantulan dan konfirmasi volume.'
        : nearResistance
          ? 'Untuk swing, harga dekat resistance. Jangan agresif sebelum breakout valid.'
          : 'Untuk swing, posisi masih bisa dipantau. Entry lebih rapi jika dekat support atau breakout resistance.',
    longTerm: (price > latestEma200 && latestMa50 > latestMa200 && pricePosition < 85)
      ? 'Untuk jangka panjang, struktur tren besar cukup sehat. Bisa cicil bertahap jika fundamental mendukung dan tidak all-in.'
      : 'Untuk jangka panjang, tunggu harga kembali di atas MA/EMA200 atau tunggu valuasi lebih menarik.'
  };

  return {
    symbol: chart.symbol,
    yahooSymbol: chart.yahooSymbol,
    price,
    previousClose: chart.previousClose,
    change: chart.change,
    changePercent: chart.changePercent,
    updatedAt: chart.regularMarketTime,
    support: Number.isFinite(support) ? support : null,
    resistance: Number.isFinite(resistance) ? resistance : null,
    low52: Number.isFinite(low52) ? low52 : null,
    high52: Number.isFinite(high52) ? high52 : null,
    pricePosition,
    volumeRatio,
    score,
    verdict,
    verdictClass,
    indicators: {
      rsi14: latestRsi,
      rsiText,
      macd: latestMacd,
      signal: latestSignal,
      histogram: latestHist,
      macdText,
      ma20: latestMa20,
      ma50: latestMa50,
      ma200: latestMa200,
      ema9: latestEma9,
      ema20: latestEma20,
      ema50: latestEma50,
      ema200: latestEma200,
      priceText,
      volumeText: volText
    },
    reasons,
    playbook,
    chart: candles.slice(-120).map((c, i) => ({
      date: c.date,
      close: c.close,
      ma20: ma20[candles.length - 120 + i] || null,
      ema50: ema50[candles.length - 120 + i] || null,
      volume: c.volume
    }))
  };
}

function buildMarketSentiment(ihsgAnalysis) {
  const price = ihsgAnalysis.price;
  const ma20 = ihsgAnalysis.indicators.ma20;
  const hist = ihsgAnalysis.indicators.histogram;
  if (ihsgAnalysis.changePercent > 0.25 && price > ma20 && hist >= 0) return 'positive';
  if (ihsgAnalysis.changePercent < -0.25 || (price < ma20 && hist < 0)) return 'negative';
  return 'neutral';
}

function fakeChart(symbol) {
  // Fallback agar web tetap hidup jika koneksi data gagal.
  const base = symbol === '^JKSE' ? 7200 : 1000 + Math.floor(Math.random() * 9000);
  const candles = [];
  let price = base;
  for (let i = 260; i >= 0; i--) {
    const drift = Math.sin(i / 16) * 0.006 + (Math.random() - 0.47) * 0.018;
    price = Math.max(1, price * (1 + drift));
    const high = price * (1 + Math.random() * 0.018);
    const low = price * (1 - Math.random() * 0.018);
    const d = new Date(Date.now() - i * 86400000);
    candles.push({
      t: d.getTime(),
      date: d.toISOString().slice(0, 10),
      open: price * (1 + (Math.random() - 0.5) * 0.01),
      high,
      low,
      close: price,
      volume: Math.floor(1000000 + Math.random() * 90000000)
    });
  }
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  return {
    symbol: displaySymbol(normalizeSymbol(symbol)),
    yahooSymbol: normalizeSymbol(symbol),
    currency: 'IDR',
    regularMarketTime: Date.now(),
    price: last.close,
    previousClose: prev.close,
    change: last.close - prev.close,
    changePercent: ((last.close - prev.close) / prev.close) * 100,
    candles,
    fallback: true
  };
}

async function getAnalysis(symbol, marketContext = null) {
  try {
    const chart = await fetchYahooChart(symbol, '1y', '1d');
    return { ...analyzeChart(chart, marketContext), source: 'yahoo' };
  } catch (err) {
    const chart = fakeChart(symbol);
    return { ...analyzeChart(chart, marketContext), source: 'fallback', error: err.message };
  }
}

async function handleApi(req, res, url) {
  try {
    if (url.pathname === '/api/ihsg') {
      const ihsg = await getAnalysis('^JKSE');
      const marketSentiment = buildMarketSentiment(ihsg);
      return json(res, 200, { ok: true, data: { ...ihsg, marketSentiment } });
    }

    if (url.pathname === '/api/analyze') {
      const symbol = url.searchParams.get('symbol') || 'BBCA';
      const ihsg = await getAnalysis('^JKSE');
      const marketSentiment = buildMarketSentiment(ihsg);
      const analysis = await getAnalysis(symbol, { marketSentiment });
      return json(res, 200, { ok: true, data: { ...analysis, marketSentiment, ihsg: { price: ihsg.price, changePercent: ihsg.changePercent } } });
    }

    if (url.pathname === '/api/quotes') {
      const symbolsParam = url.searchParams.get('symbols') || SAMPLE_SYMBOLS.join(',');
      const symbols = symbolsParam.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
      const ihsg = await getAnalysis('^JKSE');
      const marketSentiment = buildMarketSentiment(ihsg);
      const list = [];
      for (const symbol of symbols) {
        const analysis = await getAnalysis(symbol, { marketSentiment });
        list.push({
          symbol: analysis.symbol,
          price: analysis.price,
          change: analysis.change,
          changePercent: analysis.changePercent,
          verdict: analysis.verdict,
          verdictClass: analysis.verdictClass,
          rsi: analysis.indicators.rsi14,
          volumeRatio: analysis.volumeRatio,
          source: analysis.source
        });
      }
      return json(res, 200, { ok: true, data: list });
    }

    if (url.pathname === '/api/chart') {
      const symbol = url.searchParams.get('symbol') || 'BBCA';
      const range = url.searchParams.get('range') || '1y';
      const interval = url.searchParams.get('interval') || '1d';
      const chart = await fetchYahooChart(symbol, range, interval);
      return json(res, 200, { ok: true, data: chart });
    }

    return json(res, 404, { ok: false, error: 'API route tidak ditemukan' });
  } catch (err) {
    return json(res, 500, { ok: false, error: err.message });
  }
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.join(PUBLIC_DIR, pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('File tidak ditemukan');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    return res.end();
  }
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  return serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log(`Ans_AImate running on http://localhost:${PORT}`);
});
