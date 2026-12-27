'use strict';

const data = window.LIMIT_DESK_DATA;
const byId = (id) => document.getElementById(id);
const stages = { 1: '一进二', 2: '二进三' };
const eastmoneyPage = 'https://data.eastmoney.com/stock/ztgc.html';
const watchForm = byId('watch-form');
const auctionForm = byId('auction-form');
const auctionEmpty = byId('auction-result').innerHTML;
const stockPanels = byId('stock-panels');
const archiveDays = Object.keys(data.pools).sort();
const expanded = new Set();
let currentPool = { date: data.baseline, ...data.pools[data.baseline] };
let watchStage = 'all';
let tradeStage = 'all';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const sign = (value) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}%`;
const num = (value) => Number(value).toFixed(2);
const chinaTime = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString();
const stockCode = /^[036]\d{5}$/;
const dateCode = /^\d{4}-\d{2}-\d{2}$/;
const riskWarning = /^(?:S?\*?ST)/i;

function showPage() {
  window.scrollTo(0, 0);
  const selected = location.hash.slice(1);
  const page = ['watch', 'auction', 'trades', 'sentiment', 'backtest'].includes(selected) ? selected : 'watch';
  document.querySelectorAll('.page').forEach((section) => { section.hidden = section.id !== page; });
  document.querySelectorAll('[data-tab]').forEach((link) => {
    if (link.dataset.tab === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function renderSegments(element, selected) {
  element.querySelectorAll('button[data-stage]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.stage === selected));
  });
}

function stockPanel(stage, results, query) {
  const showAll = expanded.has(stage) || Boolean(query);
  const shown = showAll ? results : results.slice(0, 10);
  const hasAmount = results.some(row => Number.isFinite(row[4]));
  const hasStatus = results.some(row => row[5]);
  const rows = shown.map(([code, name, theme, , amount, status]) => `<tr>
    <td><span class="stock-name">${escapeHtml(name)}</span><span class="stock-code">${escapeHtml(code)}</span></td>
    <td><span class="stock-theme">${escapeHtml(theme)}</span></td>
    ${hasAmount ? `<td class="num">${Number.isFinite(amount) ? num(amount / 1e8) : '—'}</td>` : ''}
    ${hasStatus ? `<td>${escapeHtml(status || '—')}</td>` : ''}
    <td class="action"><button class="row-button" type="button" data-stock="${escapeHtml(code)}" data-board="${stage}" aria-label="核对${escapeHtml(name)}">核对</button></td>
  </tr>`).join('');
  const action = results.length > 10 && !query
    ? `<button class="text-button" type="button" data-expand="${stage}">${showAll ? '收起名单' : '展开全部'}</button>` : '';
  return `<article class="stock-panel">
    <div class="stock-head"><h3>${stages[stage]}</h3><span class="count-pill">${results.length} 只</span></div>
    ${rows ? `<table class="stock-table" aria-label="${stages[stage]}候选">
      <thead><tr><th scope="col">个股</th><th scope="col">行情分类</th>${hasAmount ? '<th class="num" scope="col">成交额 / 亿</th>' : ''}${hasStatus ? '<th scope="col">封板</th>' : ''}<th class="action" scope="col">操作</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <div class="panel-footer"><span>显示 ${shown.length} / ${results.length} 只</span>${action}</div>` : '<p class="no-rows">该层级没有匹配的股票。</p>'}
  </article>`;
}

function renderWatch() {
  const rows = currentPool.rows.filter(([code, name]) => stockCode.test(code) && !riskWarning.test(name));
  const hasStatus = rows.some((row) => Boolean(row[5]));
  const hideLocked = byId('hide-locked');
  hideLocked.parentElement.hidden = !hasStatus;
  const candidates = rows.filter((row) => !hasStatus || !hideLocked.checked || row[5] !== '一字板');
  byId('market-count').textContent = rows.length;
  byId('first-count').textContent = rows.filter((row) => row[3] === 1).length;
  byId('second-count').textContent = rows.filter((row) => row[3] === 2).length;
  const height = Math.max(0, ...rows.map(row => row[3]));
  byId('height').textContent = height ? `${height} 板` : '—';
  byId('leaders').textContent = height > 1 ? rows.filter(row => row[3] === height).map(row => row[1]).join('、') : '暂无连板';
  const origin = data.pools[currentPool.date] ? '历史快照' : '收盘数据';
  byId('watch-meta').textContent = `${origin} · ${currentPool.date} · 沪深非 ST${hasStatus ? '' : ' · 封板状态缺失'}`;
  byId('watch-source').href = currentPool.source;
  const query = byId('watch-search').value.trim().toLowerCase();
  const chosen = watchStage === 'all' ? [1, 2] : [Number(watchStage)];
  stockPanels.classList.toggle('single', chosen.length === 1);
  stockPanels.innerHTML = chosen.map((stage) => stockPanel(stage, candidates
    .filter(([code, name, theme, boards]) => boards === stage && `${code} ${name} ${theme}`.toLowerCase().includes(query))
    .sort((a, b) => b[4] - a[4] || a[0].localeCompare(b[0])), query)).join('');
}

async function jsonFrom(url) {
  for (const attempt of [1, 2]) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
      if (!response.ok) throw new Error('行情服务暂不可用。');
      return await response.json();
    } catch (error) {
      if (attempt === 2) throw new Error('行情服务暂不可用，请稍后重试。', { cause: error });
    }
  }
}

async function livePool(day) {
  if (!dateCode.test(day) || chinaTime() < `${day}T15:10`) throw new Error('该日行情尚未收盘。');
  const source = new URL('https://push2ex.eastmoney.com/getTopicZTPool');
  source.search = new URLSearchParams({
    ut: '7eea3edcaed734bea9cbfc24409ed989', dpt: 'wz.ztzt', Pageindex: '0', pagesize: '1000', sort: 'fbt:asc',
    date: day.replaceAll('-', ''),
  });
  const result = (await jsonFrom(source)).data;
  const providerDay = String(result?.qdate ?? '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
  if (!dateCode.test(providerDay) || providerDay < day) {
    throw new Error('该日行情尚未收盘，或最新交易日尚未确认。');
  }
  if (!Array.isArray(result.pool) || !result.pool.length || result.pool.length !== result.tc) {
    throw new Error('该日期的完整涨停池不可用。');
  }
  const rows = result.pool.map((r) => [r.c, r.n, r.hybk || '未分类', Number(r.lbc), Number(r.amount)]);
  if (rows.some(([code, name, , level, amount]) => !/^\d{6}$/.test(code) || typeof name !== 'string' || !Number.isInteger(level) || !Number.isFinite(amount)) || new Set(rows.map(([code]) => code)).size !== rows.length) {
    throw new Error('行情来源返回的数据不完整。');
  }
  return { date: day, source: eastmoneyPage, rows };
}

async function getPool(day) {
  const explicitDate = Boolean(day);
  if (!day) {
    const now = chinaTime();
    const market = await pricesFor('sz399006', now.slice(0, 10));
    day = Object.keys(market).sort().filter((date) => now >= `${date}T15:10`).at(-1);
    if (!day) throw new Error('暂未查到最新收盘日。');
  }
  if (data.pools[day]) return { date: day, ...data.pools[day] };
  if (!explicitDate) return livePool(day);
  const [pool, market] = await Promise.all([livePool(day), pricesFor('sz399006', day)]);
  if (!market[day]) throw new Error('该日未查到交易记录。');
  return pool;
}

function watchStatus(message, error = false) {
  const element = byId('watch-message');
  element.hidden = !message;
  element.textContent = message;
  element.toggleAttribute('data-error', error);
}

async function refreshWatch(day) {
  const controls = watchForm.querySelectorAll('button');
  controls.forEach((button) => { button.disabled = true; });
  watchStatus('正在读取收盘数据…');
  try {
    currentPool = await getPool(day);
    expanded.clear();
    byId('watch-date').value = currentPool.date;
    renderWatch();
    watchStatus('');
  } catch (error) {
    byId('watch-date').value = currentPool.date;
    watchStatus(`${error.message || '查询未完成。'} 当前仍显示 ${currentPool.date} 的快照。`, true);
  } finally {
    controls.forEach((button) => { button.disabled = false; });
  }
}

function nextDate(day) {
  const archived = archiveDays.find((value) => value > day);
  if (archived) return archived;
  const next = new Date(`${day}T00:00:00Z`);
  do { next.setUTCDate(next.getUTCDate() + 1); } while ([0, 6].includes(next.getUTCDay()));
  return next.toISOString().slice(0, 10);
}

function fillAuction({ date, code, stage, anchor = '', note = '', requireLimit = true }) {
  const fields = auctionForm.elements;
  fields.date.value = date;
  fields.code.value = code;
  fields.stage.value = stage;
  fields.anchor.value = anchor;
  fields.note.value = note;
  fields.review.checked = false;
  fields.requireLimit.checked = requireLimit;
  byId('auction-result').innerHTML = auctionEmpty;
  location.hash = 'auction';
  showPage();
}

function symbolFor(code) { return `${code.startsWith('6') ? 'sh' : 'sz'}${code}`; }

async function pricesFor(symbol, day, previous) {
  const stored = data.quotes[symbol];
  if (stored?.[day] && (!previous || stored[previous])) return stored;
  const from = new Date(`${day}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 35);
  const url = new URL('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get');
  url.searchParams.set('param', `${symbol},day,${from.toISOString().slice(0, 10)},${day},40,`);
  const records = (await jsonFrom(url)).data?.[symbol]?.day;
  if (!Array.isArray(records) || !records.length) throw new Error(`无法核验 ${symbol.slice(2)} 的日线。`);
  return Object.fromEntries(records.filter((row) => row[0] <= day).map((row) => [
    row[0], row.slice(1, 5).map((price) => Math.round(Number(price) * 1000)),
  ]));
}

async function getAuction(form) {
  const day = form.date.value;
  const code = form.code.value.trim();
  const anchor = form.anchor.value.trim();
  const stage = Number(form.stage.value);
  if (!dateCode.test(day) || !stockCode.test(code) || (anchor && !stockCode.test(anchor))) {
    throw new Error('请填写交易日期和有效的六位沪深股票代码。');
  }
  if (anchor === code) throw new Error('目标股和锚定股需要分别填写。');
  if (chinaTime() < `${day}T09:25`) throw new Error('该日开盘竞价尚未发生。');

  const market = await pricesFor('sz399006', day);
  const previous = Object.keys(market).sort().filter((date) => date < day).at(-1);
  if (!market[day] || !previous) throw new Error('无法核验该日交易记录。请确认日期为已开盘的交易日。');

  const [pool, prices, anchorPrices] = await Promise.all([
    getPool(previous), pricesFor(symbolFor(code), day, previous), anchor ? pricesFor(symbolFor(anchor), day, previous) : null,
  ]);
  const prior = pool.rows.find((row) => row[0] === code);
  if (prior && riskWarning.test(prior[1])) throw new Error('当前核对口径适用于沪深普通股票，请核对风险警示状态。');
  if (!prices[previous] || !prices[day]) throw new Error('目标股缺少前一交易日或当日行情。');
  const priorClose = prices[previous][1];
  const [opening, closing, high, low] = prices[day];
  const ceiling = Math.floor((priorClose * (/^(30|688|689)/.test(code) ? 120 : 110) + 500) / 1000) * 10;
  if (!(priorClose > 0 && opening > 0 && opening <= ceiling)) throw new Error('开盘价与普通涨跌幅口径不一致，暂无法核对。');
  const conditions = [['前一交易日板位匹配', prior?.[3] === stage]];
  if (form.requireLimit.checked) conditions.push(['目标股以涨停价开盘', opening === ceiling]);
  if (anchor) {
    if (!anchorPrices?.[previous] || !anchorPrices?.[day] || !(anchorPrices[previous][1] > 0)) throw new Error('锚定股缺少可核对的开盘行情。');
    const gap = 100 * (anchorPrices[day][0] / anchorPrices[previous][1] - 1);
    conditions.push([`锚定股 ${anchor} 红开（${sign(gap)}）`, gap > 0]);
  }
  const closed = chinaTime() >= `${day}T15:10`;
  return {
    day, previous, name: prior?.[1] || code, code, stage, conditions, opening, priorClose, ceiling,
    review: form.review.checked && closed ? { closing, high, low } : null,
    reviewPending: form.review.checked && !closed, note: form.note.value.trim(),
  };
}

function renderAuction(result) {
  const passed = result.conditions.every(([, yes]) => yes);
  const status = (yes) => `<span class="${yes ? 'pill-yes' : 'pill-no'}">${yes ? '通过' : '未通过'}</span>`;
  const review = result.review;
  const locked = review && result.opening === result.ceiling && review.low === result.ceiling && review.high === result.ceiling;
  let closing = '';
  if (review) {
    let description = '未触板';
    if (locked) description = '全天一字 · 排除';
    else if (review.closing === result.ceiling) description = result.conditions[0][1] ? '晋级' : '收盘涨停 · 板位不符';
    else if (review.high === result.ceiling) description = '炸板 · 触板未封';
    closing = `<div class="close-block"><h3>盘后结果</h3><p>收盘 ${num(review.closing / 1000)} 元 · ${description}</p></div>`;
  } else if (result.reviewPending) {
    closing = '<div class="close-block"><h3>盘后结果</h3><p>收盘后可重新核对。</p></div>';
  }
  byId('auction-result').innerHTML = `<div class="result-title">
    <div><h2>${escapeHtml(result.name)}</h2><p>${escapeHtml(result.day)} · ${escapeHtml(result.code)} · ${stages[result.stage]}</p></div>
    <span class="${passed && !locked ? 'pill-yes' : 'pill-no'}">${locked ? '排除一字板' : passed ? '竞价条件符合' : '未触发'}</span>
  </div>
  ${result.note ? `<p class="result-note">盘前备注 ${escapeHtml(result.note)}</p>` : ''}
  <div class="result-prices">${[['昨收', result.priorClose], ['今开', result.opening], ['涨停价', result.ceiling]].map(([label, price]) => `<div><span>${label}</span><strong>${num(price / 1000)}</strong></div>`).join('')}</div>
  <ul class="conditions">${result.conditions.map(([label, yes]) => `<li><span>${escapeHtml(label)}</span>${status(yes)}</li>`).join('')}</ul>
  ${closing}<p class="result-note">无法确认成交 · 板位基准 ${escapeHtml(result.previous)}</p>`;
}

function renderTrades() {
  const ordered = [...data.trades].sort((a, b) => b.buy.localeCompare(a.buy));
  const stageCards = [1, 2].map((number) => {
    const subset = ordered.filter((trade) => trade.stage.startsWith(String(number)));
    const sum = subset.reduce((total, trade) => total + trade.return_pct, 0);
    const avg = sum / subset.length;
    const wins = subset.filter((trade) => trade.return_pct > 0).length;
    const promotions = subset.filter((trade) => trade.promoted).length;
    const afterBest = (sum - Math.max(...subset.map((trade) => trade.return_pct))) / (subset.length - 1);
    return `<article class="surface sample-card"><h2>${stages[number]}<span class="count-pill">${subset.length} 笔</span></h2>
      <div class="sample-score"><strong class="${avg >= 0 ? 'gain' : 'loss'}">${sign(avg)}</strong><span>单笔等权均值</span></div>
      <p>${wins} 盈 ${subset.length - wins} 亏 · ${promotions} 笔晋级${number === 1 ? ` · 去掉最高收益一笔后 ${sign(afterBest)}` : ''}</p></article>`;
  });
  byId('sample-metrics').innerHTML = stageCards.join('');
  const max = Math.max(...ordered.map((trade) => Math.abs(trade.return_pct)));
  byId('trade-body').innerHTML = ordered.filter((trade) => tradeStage === 'all' || trade.stage.startsWith(tradeStage)).map((trade) => {
    const up = trade.return_pct >= 0;
    const width = (Math.abs(trade.return_pct) / max * 50).toFixed(2);
    const links = trade.sources.map((url, index) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${index ? '清仓' : '买入'}</a>`).join('');
    return `<tr><td>${escapeHtml(trade.name)}</td><td>${escapeHtml(trade.stage)}</td><td>${trade.buy} → ${trade.sell.slice(5)}</td>
      <td>${trade.promoted ? '是' : '否'}</td><td><div class="return-cell"><strong class="${up ? 'gain' : 'loss'}">${sign(trade.return_pct)}</strong>
      <span class="return-bar" aria-hidden="true"><i class="${up ? 'positive' : 'negative'}" style="width:${width}%"></i></span></div></td><td>${links}</td></tr>`;
  }).join('');
}

byId('watch-date').value = currentPool.date;
watchForm.addEventListener('submit', (event) => { event.preventDefault(); refreshWatch(byId('watch-date').value); });
byId('latest-button').addEventListener('click', () => refreshWatch());
byId('watch-search').addEventListener('input', renderWatch);
byId('hide-locked').addEventListener('change', renderWatch);
byId('watch-stages').addEventListener('click', (event) => {
  const selected = event.target.closest('button[data-stage]');
  if (!selected) return;
  watchStage = selected.dataset.stage;
  renderSegments(byId('watch-stages'), watchStage);
  renderWatch();
});
stockPanels.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.expand) {
    const stage = Number(button.dataset.expand);
    if (expanded.has(stage)) expanded.delete(stage); else expanded.add(stage);
    renderWatch();
    stockPanels.querySelector(`[data-expand="${stage}"]`)?.focus();
  } else if (button.dataset.stock) {
    fillAuction({ date: nextDate(currentPool.date), code: button.dataset.stock, stage: button.dataset.board,
      requireLimit: false });
    auctionForm.elements.code.focus();
  }
});

auctionForm.elements.date.value = data.baseline;
document.querySelectorAll('button[data-example]').forEach((button) => {
  button.addEventListener('click', () => {
    const profile = button.dataset.example === 'north' ? { date: '2026-12-04', code: '002246', stage: '1', anchor: '002226' }
      : { date: '2026-11-25', code: '002122', stage: '2' };
    fillAuction(profile);
    auctionForm.requestSubmit();
  });
});
auctionForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = byId('auction-submit');
  document.querySelectorAll('button[data-example]').forEach((example) => { example.disabled = true; });
  button.disabled = true;
  byId('auction-result').innerHTML = '<div class="empty-state"><h2>正在核对行情…</h2></div>';
  try {
    renderAuction(await getAuction(auctionForm.elements));
  } catch (error) {
    byId('auction-result').innerHTML = `<h2>暂无法核对</h2><p class="notice" data-error>${escapeHtml(error.message || '行情读取失败。')}</p>`;
  } finally {
    button.disabled = false;
    document.querySelectorAll('button[data-example]').forEach((example) => { example.disabled = false; });
  }
});
byId('trade-stages').addEventListener('click', (event) => {
  const selected = event.target.closest('button[data-stage]');
  if (!selected) return;
  tradeStage = selected.dataset.stage;
  renderSegments(byId('trade-stages'), tradeStage);
  renderTrades();
});

window.addEventListener('hashchange', showPage);
renderWatch();
renderTrades();
showPage();
