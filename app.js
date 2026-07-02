const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const fmtIdr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const fmtDec = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const SAMPLE = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'ANTM', 'ADRO', 'GOTO'];

let state = {
  ihsg: null,
  market: [],
  watchlist: JSON.parse(localStorage.getItem('ans_watchlist') || '["BBCA","BBRI","BMRI"]'),
  portfolio: JSON.parse(localStorage.getItem('ans_portfolio') || '[]'),
  journal: JSON.parse(localStorage.getItem('ans_journal') || '[]')
};

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2500);
}

function clsByChange(v) {
  if (v > 0) return 'positive';
  if (v < 0) return 'negative';
  return 'neutral';
}

function formatPrice(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '--';
  return fmtIdr.format(Number(v));
}

function formatPct(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '--';
  return `${v >= 0 ? '+' : ''}${fmtDec.format(v)}%`;
}

function displayTime(ms) {
  if (!ms) return '--';
  return new Date(ms).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

async function api(path) {
  const res = await fetch(path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'API error');
  return data.data;
}

function setupNavigation() {
  $$('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => openPage(btn.dataset.page));
  });
  $$('[data-goto]').forEach(btn => btn.addEventListener('click', () => openPage(btn.dataset.goto)));
  $('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
}

function openPage(page) {
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === page));
  $('#sidebar').classList.remove('open');
  const titles = {
    dashboard: ['Dashboard Utama IHSG', 'Pantau arah IHSG lebih dulu sebelum melihat saham satu per satu.'],
    analyzer: ['Analisa Saham', 'Masukkan kode saham, lalu sistem menggabungkan RSI, MACD, EMA, MA, volume, dan sentimen IHSG.'],
    watchlist: ['Watchlist', 'Pantau saham favorit Anda dengan data terbaru.'],
    portfolio: ['Portfolio', 'Catat posisi dan lihat estimasi profit/loss berdasarkan harga terbaru.'],
    journal: ['Jurnal Trading', 'Catat alasan masuk/keluar agar keputusan lebih disiplin.']
  };
  $('#pageTitle').textContent = titles[page]?.[0] || 'Ans_AImate';
  $('#pageSubtitle').textContent = titles[page]?.[1] || '';
}

async function loadDashboard() {
  try {
    $('#connectionStatus').textContent = 'Mengambil data IHSG...';
    state.ihsg = await api('/api/ihsg');
    renderIhsg(state.ihsg);
    $('#connectionStatus').textContent = state.ihsg.source === 'fallback' ? 'Mode simulasi aktif' : 'Terhubung data pasar';
  } catch (err) {
    $('#connectionStatus').textContent = 'Koneksi gagal';
    $('#ihsgSummary').innerHTML = `<p class="negative">Gagal mengambil data: ${err.message}. Jalankan dengan <strong>node server.js</strong>, bukan dibuka langsung dari file.</p>`;
    toast('Data belum terhubung. Jalankan server lokal.');
  }

  await loadMarketRadar();
  renderWatchlist();
  await renderPortfolio();
  renderJournal();
}

function renderIhsg(d) {
  $('#ihsgPrice').textContent = formatPrice(d.price);
  $('#ihsgChange').textContent = `${d.change >= 0 ? '+' : ''}${formatPrice(d.change)} (${formatPct(d.changePercent)})`;
  $('#ihsgChange').className = clsByChange(d.changePercent);

  const sentimentText = d.marketSentiment === 'positive' ? 'Positif' : d.marketSentiment === 'negative' ? 'Negatif' : 'Netral';
  $('#marketSentimentBadge').textContent = `Sentimen: ${sentimentText}`;
  $('#marketSourceBadge').textContent = `Source: ${d.source === 'fallback' ? 'Simulasi' : 'Yahoo/Proxy'}`;
  $('#marketUpdatedBadge').textContent = `Update: ${displayTime(d.updatedAt)}`;

  $('#ihsgRsi').textContent = d.indicators.rsi14 ? fmtDec.format(d.indicators.rsi14) : '--';
  $('#ihsgRsiText').textContent = d.indicators.rsiText || '--';
  $('#ihsgMacd').textContent = d.indicators.histogram ? fmtDec.format(d.indicators.histogram) : '--';
  $('#ihsgMacdText').textContent = d.indicators.macdText || '--';
  const trendGood = d.price > d.indicators.ema20 && d.indicators.ema20 > d.indicators.ema50;
  $('#ihsgTrend').textContent = trendGood ? 'Sehat' : 'Waspada';
  $('#ihsgTrend').className = trendGood ? 'positive' : 'neutral';
  $('#ihsgTrendText').textContent = `EMA20 ${trendGood ? 'di atas' : 'belum di atas'} EMA50`;
  $('#ihsgPosition').textContent = d.indicators.priceText || '--';

  const sentiment = d.marketSentiment;
  const summary = sentiment === 'positive'
    ? 'IHSG sedang memberi dukungan positif. Untuk saham yang teknikalnya kuat, strategi beli bertahap atau entry saat konfirmasi lebih masuk akal. Tetap hindari saham yang sudah terlalu tinggi tanpa volume.'
    : sentiment === 'negative'
      ? 'IHSG sedang melemah. Prioritaskan saham defensif, jangan agresif, dan tunggu area support/konfirmasi pantulan. Untuk scalping, gunakan porsi kecil dan cut loss ketat.'
      : 'IHSG masih netral. Fokus pada saham yang punya tren sendiri, volume sehat, dan risk reward jelas. Jangan mengejar harga yang sudah terlalu dekat resistance.';
  $('#ihsgSummary').classList.remove('loading-lines');
  $('#ihsgSummary').innerHTML = `
    <p>${summary}</p>
    <p><strong>Support area:</strong> ${formatPrice(d.support)} &nbsp; <strong>Resistance:</strong> ${formatPrice(d.resistance)}</p>
    <p><strong>Kesimpulan IHSG:</strong> ${d.verdict}. Ini menjadi filter sentimen untuk analisa saham.</p>
  `;
  drawChart($('#ihsgChart'), d.chart, { title: 'IHSG' });
}

async function loadMarketRadar() {
  const target = $('#marketRows');
  target.innerHTML = SAMPLE.map(() => `<div class="market-row"><div><strong>Loading...</strong><small>Mengambil data</small></div><div class="price">--</div></div>`).join('');
  try {
    state.market = await api(`/api/quotes?symbols=${SAMPLE.join(',')}`);
    renderMarketRows(state.market);
  } catch (err) {
    target.innerHTML = `<div class="hint-box negative">Gagal mengambil market radar: ${err.message}</div>`;
  }
}

function renderMarketRows(list) {
  const q = ($('#radarSearch').value || '').toUpperCase();
  const rows = list.filter(x => !q || x.symbol.includes(q)).map(item => `
    <div class="market-row" data-symbol="${item.symbol}">
      <div>
        <strong>${item.symbol}</strong>
        <small>RSI ${item.rsi ? fmtDec.format(item.rsi) : '--'} · Volume x${item.volumeRatio ? fmtDec.format(item.volumeRatio) : '--'}</small>
        <br><span class="tag ${item.verdictClass}">${item.verdict}</span>
      </div>
      <div class="price">
        ${formatPrice(item.price)}<br>
        <small class="${clsByChange(item.changePercent)}">${formatPct(item.changePercent)}</small>
      </div>
    </div>
  `).join('');
  $('#marketRows').innerHTML = rows || '<div class="hint-box">Tidak ada saham cocok.</div>';
  $$('.market-row').forEach(row => row.addEventListener('click', () => {
    $('#symbolInput').value = row.dataset.symbol;
    openPage('analyzer');
    analyzeSymbol(row.dataset.symbol);
  }));
}

async function analyzeSymbol(symbol) {
  const result = $('#analysisResult');
  const code = (symbol || $('#symbolInput').value || 'BBCA').trim().toUpperCase();
  $('#symbolInput').value = code;
  result.innerHTML = `<div class="empty-state"><div class="ai-orb">AI</div><h3>Menganalisa ${code}...</h3><p>Mengambil data harga, menghitung RSI, MACD, EMA, MA, support, resistance, volume, dan sentimen IHSG.</p></div>`;
  try {
    const d = await api(`/api/analyze?symbol=${encodeURIComponent(code)}`);
    renderAnalysis(d);
  } catch (err) {
    result.innerHTML = `<div class="empty-state"><div class="ai-orb">!</div><h3>Gagal menganalisa</h3><p>${err.message}</p></div>`;
  }
}

function renderAnalysis(d) {
  const selected = $('#styleSelect').value;
  const playbook = selected === 'all'
    ? `<p><strong>Scalping:</strong> ${d.playbook.scalping}</p><p><strong>Swing:</strong> ${d.playbook.swing}</p><p><strong>Jangka panjang:</strong> ${d.playbook.longTerm}</p>`
    : `<p>${d.playbook[selected]}</p>`;

  $('#analysisResult').innerHTML = `
    <div class="result-hero">
      <div>
        <span class="eyebrow">${d.source === 'fallback' ? 'Mode Simulasi' : 'Real Data Connected'}</span>
        <h3>${d.symbol} · ${formatPrice(d.price)}</h3>
        <p class="${clsByChange(d.changePercent)}">${d.change >= 0 ? '+' : ''}${formatPrice(d.change)} (${formatPct(d.changePercent)}) · Update ${displayTime(d.updatedAt)}</p>
      </div>
      <div class="verdict ${d.verdictClass}">${d.verdict}</div>
    </div>

    <canvas id="stockMiniChart" class="mini-chart" height="235"></canvas>

    <div class="result-grid">
      <div class="metric"><span>RSI 14</span><strong>${d.indicators.rsi14 ? fmtDec.format(d.indicators.rsi14) : '--'}</strong><small>${d.indicators.rsiText}</small></div>
      <div class="metric"><span>MACD</span><strong>${d.indicators.histogram ? fmtDec.format(d.indicators.histogram) : '--'}</strong><small>${d.indicators.macdText}</small></div>
      <div class="metric"><span>Volume</span><strong>x${d.volumeRatio ? fmtDec.format(d.volumeRatio) : '--'}</strong><small>${d.indicators.volumeText}</small></div>
      <div class="metric"><span>EMA20 / EMA50</span><strong>${formatPrice(d.indicators.ema20)} / ${formatPrice(d.indicators.ema50)}</strong><small>Trend menengah</small></div>
      <div class="metric"><span>MA200</span><strong>${formatPrice(d.indicators.ma200)}</strong><small>Trend besar</small></div>
      <div class="metric"><span>Posisi Harga</span><strong>${d.indicators.priceText}</strong><small>${fmtDec.format(d.pricePosition)}% dari range 52 minggu</small></div>
    </div>

    <div class="analysis-section">
      <h4>Support, resistance, dan harga</h4>
      <p><strong>Support:</strong> ${formatPrice(d.support)} · <strong>Resistance:</strong> ${formatPrice(d.resistance)} · <strong>Low 52W:</strong> ${formatPrice(d.low52)} · <strong>High 52W:</strong> ${formatPrice(d.high52)}</p>
      <p>Harga saat ini dinilai <strong>${d.indicators.priceText}</strong>. Jika dekat resistance, jangan mengejar tanpa breakout valid. Jika dekat support, tunggu pantulan dan volume.</p>
    </div>

    <div class="analysis-section">
      <h4>Alasan AI</h4>
      <ul>${d.reasons.map(r => `<li>${r}</li>`).join('')}</ul>
    </div>

    <div class="analysis-section">
      <h4>Pertimbangan gaya trading</h4>
      ${playbook}
    </div>

    <div class="analysis-section">
      <h4>Kesimpulan akhir</h4>
      <p>Skor gabungan: <strong>${d.score}</strong>. Kesimpulan sistem: <strong>${d.verdict}</strong>. Keputusan tetap harus disesuaikan dengan modal, risk profile, dan rencana cut loss.</p>
    </div>
  `;
  drawChart($('#stockMiniChart'), d.chart, { title: d.symbol });
}

function drawChart(canvas, series, opts = {}) {
  if (!canvas || !series || !series.length) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(600, rect.width) * dpr;
  const h = Number(canvas.getAttribute('height') || 300) * dpr;
  canvas.width = w;
  canvas.height = h;
  ctx.clearRect(0, 0, w, h);

  const pad = { l: 46 * dpr, r: 22 * dpr, t: 20 * dpr, b: 34 * dpr };
  const values = series.flatMap(p => [p.close, p.ma20, p.ema50]).filter(v => Number.isFinite(v));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = i => pad.l + (i / Math.max(1, series.length - 1)) * (w - pad.l - pad.r);
  const y = v => pad.t + (1 - ((v - min) / span)) * (h - pad.t - pad.b);

  const grd = ctx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(61,244,255,.12)');
  grd.addColorStop(1, 'rgba(177,92,255,.02)');
  ctx.fillStyle = grd;
  roundRect(ctx, 0, 0, w, h, 24 * dpr);
  ctx.fill();

  ctx.strokeStyle = 'rgba(124,226,255,.08)';
  ctx.lineWidth = dpr;
  for (let i = 0; i < 5; i++) {
    const yy = pad.t + i * (h - pad.t - pad.b) / 4;
    ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
  }

  drawLine(ctx, series.map(p => p.ma20), x, y, '#ffd166', dpr * 1.4);
  drawLine(ctx, series.map(p => p.ema50), x, y, '#b15cff', dpr * 1.4);

  const closeValues = series.map(p => p.close);
  const area = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
  area.addColorStop(0, 'rgba(61,244,255,.26)');
  area.addColorStop(1, 'rgba(61,244,255,0)');
  ctx.beginPath();
  closeValues.forEach((v, i) => {
    if (i === 0) ctx.moveTo(x(i), y(v)); else ctx.lineTo(x(i), y(v));
  });
  ctx.lineTo(x(closeValues.length - 1), h - pad.b);
  ctx.lineTo(x(0), h - pad.b);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.fill();
  drawLine(ctx, closeValues, x, y, '#3df4ff', dpr * 2.5);

  ctx.fillStyle = 'rgba(223,249,255,.74)';
  ctx.font = `${12 * dpr}px Inter, Arial`;
  ctx.fillText(formatPrice(max), 8 * dpr, pad.t + 8 * dpr);
  ctx.fillText(formatPrice(min), 8 * dpr, h - pad.b);
  ctx.fillStyle = 'rgba(223,249,255,.58)';
  ctx.fillText(series[0].date || '', pad.l, h - 12 * dpr);
  ctx.fillText(series[series.length - 1].date || '', w - pad.r - 90 * dpr, h - 12 * dpr);
}

function drawLine(ctx, values, x, y, color, width) {
  ctx.beginPath();
  let started = false;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (!started) { ctx.moveTo(x(i), y(v)); started = true; }
    else ctx.lineTo(x(i), y(v));
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setupQuickCodes() {
  $('#quickCodes').innerHTML = SAMPLE.map(s => `<button type="button" data-code="${s}">${s}</button>`).join('');
  $$('#quickCodes button').forEach(btn => btn.addEventListener('click', () => { $('#symbolInput').value = btn.dataset.code; analyzeSymbol(btn.dataset.code); }));
}

function setupActions() {
  $('#refreshBtn').addEventListener('click', () => loadDashboard());
  $('#reloadIhsgBtn').addEventListener('click', () => loadDashboard());
  $('#analyzeBtn').addEventListener('click', () => analyzeSymbol());
  $('#symbolInput').addEventListener('keydown', e => { if (e.key === 'Enter') analyzeSymbol(); });
  $('#radarSearch').addEventListener('input', () => renderMarketRows(state.market));

  $('#addWatchBtn').addEventListener('click', addWatch);
  $('#watchInput').addEventListener('keydown', e => { if (e.key === 'Enter') addWatch(); });
  $('#savePfBtn').addEventListener('click', savePortfolio);
  $('#clearPfBtn').addEventListener('click', () => { state.portfolio = []; save('ans_portfolio', state.portfolio); renderPortfolio(); });
  $('#saveJrBtn').addEventListener('click', saveJournal);
  $('#clearJrBtn').addEventListener('click', () => { state.journal = []; save('ans_journal', state.journal); renderJournal(); });
}

async function renderWatchlist() {
  const grid = $('#watchGrid');
  if (!state.watchlist.length) {
    grid.innerHTML = '<div class="hint-box">Belum ada watchlist.</div>';
    return;
  }
  grid.innerHTML = state.watchlist.map(s => `<div class="watch-card"><div class="top"><strong>${s}</strong><button data-del="${s}">Hapus</button></div><p>Mengambil data...</p></div>`).join('');
  $$('#watchGrid [data-del]').forEach(btn => btn.addEventListener('click', () => {
    state.watchlist = state.watchlist.filter(x => x !== btn.dataset.del);
    save('ans_watchlist', state.watchlist);
    renderWatchlist();
  }));
  try {
    const data = await api(`/api/quotes?symbols=${state.watchlist.join(',')}`);
    grid.innerHTML = data.map(item => `
      <div class="watch-card">
        <div class="top"><strong>${item.symbol}</strong><button data-del="${item.symbol}">Hapus</button></div>
        <h3>${formatPrice(item.price)}</h3>
        <p class="${clsByChange(item.changePercent)}">${formatPct(item.changePercent)}</p>
        <span class="tag ${item.verdictClass}">${item.verdict}</span>
      </div>
    `).join('');
    $$('#watchGrid [data-del]').forEach(btn => btn.addEventListener('click', () => {
      state.watchlist = state.watchlist.filter(x => x !== btn.dataset.del);
      save('ans_watchlist', state.watchlist);
      renderWatchlist();
    }));
  } catch (err) {
    toast('Watchlist belum bisa update data.');
  }
}

function addWatch() {
  const s = ($('#watchInput').value || '').trim().toUpperCase().replace('.JK', '');
  if (!s) return;
  if (!state.watchlist.includes(s)) state.watchlist.push(s);
  save('ans_watchlist', state.watchlist);
  $('#watchInput').value = '';
  renderWatchlist();
}

async function renderPortfolio() {
  const tbody = $('#pfRows');
  if (!state.portfolio.length) {
    tbody.innerHTML = '<tr><td colspan="5">Belum ada posisi.</td></tr>';
    return;
  }
  tbody.innerHTML = state.portfolio.map(p => `<tr><td>${p.symbol}</td><td>${p.lot}</td><td>${formatPrice(p.lot * 100 * p.buy)}</td><td>Loading</td><td>--</td></tr>`).join('');
  try {
    const data = await api(`/api/quotes?symbols=${state.portfolio.map(p => p.symbol).join(',')}`);
    const map = Object.fromEntries(data.map(x => [x.symbol, x]));
    tbody.innerHTML = state.portfolio.map(p => {
      const q = map[p.symbol] || {};
      const modal = p.lot * 100 * p.buy;
      const nilai = p.lot * 100 * (q.price || p.buy);
      const pl = nilai - modal;
      return `<tr><td>${p.symbol}</td><td>${p.lot}</td><td>${formatPrice(modal)}</td><td>${formatPrice(q.price)}</td><td class="${clsByChange(pl)}">${pl >= 0 ? '+' : ''}${formatPrice(pl)}</td></tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = state.portfolio.map(p => `<tr><td>${p.symbol}</td><td>${p.lot}</td><td>${formatPrice(p.lot * 100 * p.buy)}</td><td>Gagal update</td><td>--</td></tr>`).join('');
  }
}

function savePortfolio() {
  const symbol = ($('#pfSymbol').value || '').trim().toUpperCase().replace('.JK', '');
  const lot = Number($('#pfLot').value);
  const buy = Number($('#pfBuy').value);
  if (!symbol || !lot || !buy) return toast('Isi kode, lot, dan harga beli.');
  state.portfolio.push({ symbol, lot, buy, date: new Date().toISOString() });
  save('ans_portfolio', state.portfolio);
  $('#pfSymbol').value = $('#pfLot').value = $('#pfBuy').value = '';
  renderPortfolio();
}

function renderJournal() {
  const list = $('#journalList');
  if (!state.journal.length) {
    list.innerHTML = '<div class="hint-box">Belum ada catatan jurnal.</div>';
    return;
  }
  list.innerHTML = state.journal.slice().reverse().map(j => `
    <div class="journal-item">
      <strong>${j.symbol} · ${j.action}</strong>
      <small>${new Date(j.date).toLocaleString('id-ID')} · Target ${formatPrice(j.target)} · CL ${formatPrice(j.cut)}</small>
      <p>${j.reason || 'Tanpa alasan.'}</p>
    </div>
  `).join('');
}

function saveJournal() {
  const symbol = ($('#jrSymbol').value || '').trim().toUpperCase().replace('.JK', '');
  const action = $('#jrAction').value;
  const target = Number($('#jrTarget').value || 0);
  const cut = Number($('#jrCut').value || 0);
  const reason = $('#jrReason').value.trim();
  if (!symbol) return toast('Isi kode saham.');
  state.journal.push({ symbol, action, target, cut, reason, date: new Date().toISOString() });
  save('ans_journal', state.journal);
  $('#jrSymbol').value = $('#jrTarget').value = $('#jrCut').value = $('#jrReason').value = '';
  renderJournal();
}

window.addEventListener('resize', () => {
  if (state.ihsg) drawChart($('#ihsgChart'), state.ihsg.chart, { title: 'IHSG' });
});

document.addEventListener('DOMContentLoaded', () => {
  setupNavigation();
  setupQuickCodes();
  setupActions();
  loadDashboard();
});
