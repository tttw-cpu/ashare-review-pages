(() => {
'use strict';

const data = window.REVIEW_RESEARCH;
const monthPicker = document.querySelector('#month');
const matrix = document.querySelector('#matrix');
const studyFilters = document.querySelector('#study-filters');
const ratio = (numerator, denominator) => denominator > 0 ? Math.round(100 * numerator / denominator) / 100 : null;
const percent = (value) => Number.isFinite(value) ? `${(100 * value).toFixed(2)}%` : '—';
const scoreLabel = (value) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value}` : '—';
const metricSpecs = [
  ['昨日首板红盘比', 0.6, true, 'first_red', 'first'],
  ['昨日首板大面比', 0.3, false, 'first_big', 'first'],
  ['昨日连板红盘比', 0.7, true, 'chain_red', 'chain'],
  ['连板比例', 1, true, 'new_chain', 'prior_chain_sealed'],
  ['昨日连板今日大面比', 0.3, false, 'chain_big', 'chain'],
  ['昨日连板断板收绿比', 0.5, false, 'failed_green', 'failed_chain'],
];

function showTable(host, caption, headings, rows) {
  const table = document.createElement('table');
  table.createCaption().textContent = caption;
  const header = table.createTHead().insertRow();
  for (const heading of headings) {
    const element = document.createElement('th');
    element.scope = 'col';
    element.textContent = heading;
    header.append(element);
  }
  const body = table.createTBody();
  for (const [heading, ...cells] of rows) {
    const row = body.insertRow();
    const title = document.createElement('th');
    title.scope = 'row';
    title.textContent = heading;
    row.append(title);
    for (const value of cells) {
      const cell = row.insertCell();
      if (value !== null && typeof value === 'object') {
        cell.textContent = value.label;
        cell.className = value.tone;
        cell.title = value.detail ?? '';
      } else {
        cell.textContent = value ?? '—';
      }
    }
  }
  host.replaceChildren(table);
}

function readMetric(counts, [, threshold, higher, numerator, denominator]) {
  let amount = ratio(counts[numerator], counts[denominator]);
  if (denominator === 'failed_chain' && counts.chain > 0 && counts.failed_chain === 0) amount = 0;
  if (amount === null) return { label: '—', tone: '', score: null };
  const good = higher ? amount >= threshold : amount <= threshold;
  return {
    label: amount.toFixed(2),
    tone: good ? 'good' : 'weak',
    score: good ? 2 : -2,
    detail: `${counts[numerator]} / ${counts[denominator]}，${good ? '+2' : '−2'} 分`,
  };
}

function renderMonth() {
  const periods = Object.entries(data.sentiment).filter(([day]) => day.startsWith(`${monthPicker.value}-`));
  const columns = periods.map(([, counts]) => metricSpecs.map((spec) => readMetric(counts, spec)));
  const scores = columns.map((column) => column.every((metric) => Number.isFinite(metric.score))
    ? column.reduce((total, metric) => total + metric.score, 0) : null);
  const known = scores.filter(Number.isFinite);
  const average = known.length ? (known.reduce((total, score) => total + score, 0) / known.length).toFixed(2) : '—';
  const digit = (day) => `${Number(day.slice(5, 7))}.${Number(day.slice(8))}`;
  document.querySelector('#month-stats').textContent = `显示 ${periods.length} 个交易日 · 已计分 ${known.length} 日 · 日均 ${average} · 正／零／负 ${known.filter((score) => score > 0).length}／${known.filter((score) => score === 0).length}／${known.filter((score) => score < 0).length}`;
  showTable(matrix, '每日六项情绪指标和样本数', ['指标 / 交易日', ...periods.map(([day]) => digit(day))], [
    ...metricSpecs.map(([label], index) => [label, ...columns.map((column) => column[index])]),
    ['综合分', ...scores.map((score) => ({ label: scoreLabel(score), tone: 'total' }))],
    ['昨日首板 / 连板样本数', ...periods.map(([, counts]) => `${counts.first} / ${counts.chain}`)],
  ]);
}

const features = {
  top: '确认日处于最高板', continuous3: '确认达到连续 3 板',
  was_one_word: '确认日为一字板', had_opened: '最近三次封板至少一次非一字',
  had_reclose: '最近三次封板至少一次回封', fast: '五个交易日内三次收盘封板',
  theme_supported: '同标签至少两只非一字首板或二板', mood_up: '当日综合情绪分非负',
  next_not_heavy: '次日收盘跌幅小于 5%', next_sealed: '次日继续收盘封板',
};
const studies = {
  break: { file: 'leader-break', name: '龙头跟随复测_首断板退出', note: '比较身位、同题材跟随、一字可买性与异动距离等条件。首断板后的退出按报告可成交规则计算。' },
  limit: { file: 'leader-limit', name: '沪深主板龙头确认与跌停退出回测', note: '按确认条件分组，使用原报告可成交退出与费用假设。' },
  entry: { file: 'leader-entry', name: '强势股介入时点回测', note: '同一批历史信号使用不同确认时点，表中笔数按各自的可成交筛选计算。' },
  dragon: { file: 'leader-dragon', name: '近三个月妖股复盘_强势特征与对照', note: '在 2026 年 9 至 11 月的既有样本中，比较具备特征和缺少特征的两组达标比例。' },
};

function renderStudy(key) {
  const config = studies[key];
  const list = data[key];
  const isDragon = key === 'dragon';
  const headings = isDragon ? ['确认时的特征', '有特征样本', '达标率', '无特征样本', '达标率']
    : ['规则', '信号', '买入', '已退出', '胜率', '每笔均值', '中位数', '最差一笔'];
  const rows = isDragon ? list.map((item) => [features[item.feature] ?? item.feature, item.yes,
    percent(item.yes_rate), item.no, percent(item.no_rate)])
    : list.map((item) => [item.label ?? item.name, item.signals, item.buys ?? item.bought, item.closed,
      percent(item.win), percent(item.avg ?? item.net_mean), percent(item.median ?? item.net_median),
      percent(item.worst ?? item.low)]);
  studyFilters.querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.study === key));
  });
  document.querySelector('#study-note').textContent = config.note;
  showTable(document.querySelector('#study'), config.name, headings, rows);
  const file = document.querySelector('#study-file');
  file.href = `downloads/${config.file}.xlsx`;
  file.download = `${config.name}.xlsx`;
}

for (const month of new Set(Object.keys(data.sentiment).map((day) => day.slice(0, 7)).reverse())) {
  monthPicker.add(new Option(month, month));
}
monthPicker.addEventListener('change', renderMonth);
studyFilters.addEventListener('click', (event) => {
  const key = event.target.closest('button[data-study]')?.dataset.study;
  if (key) renderStudy(key);
});
renderMonth();
renderStudy('break');

})();
