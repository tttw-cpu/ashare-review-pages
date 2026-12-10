"use strict";

const filterButtons = [...document.querySelectorAll("[data-filter]")];
const themeRows = [...document.querySelectorAll("[data-theme]")];
for (const button of filterButtons) {
  button.addEventListener("click", () => {
    for (const option of filterButtons) {
      option.setAttribute("aria-pressed", String(option === button));
    }
    for (const row of themeRows) {
      row.hidden = button.dataset.filter !== "all" && button.dataset.filter !== row.dataset.theme;
    }
  });
}

const steps = [...document.querySelectorAll("[data-step]")];
const checkCount = document.querySelector("#check-count");
const planKey = "a-share-plan-2026-11-27";
let savedSteps = [];
try {
  const saved = JSON.parse(localStorage.getItem(planKey) ?? "[]");
  if (Array.isArray(saved)) savedSteps = saved;
} catch {
  // Continue with an in-memory checklist when local storage is unavailable.
}
function updateChecklist() {
  const completed = steps.filter(step => step.checked).map(step => step.dataset.step);
  checkCount.textContent = completed.length + " / " + steps.length;
  try {
    localStorage.setItem(planKey, JSON.stringify(completed));
  } catch {
    // The checkboxes remain usable for the current visit.
  }
}
for (const step of steps) {
  step.checked = savedSteps.includes(step.dataset.step);
  step.addEventListener("change", updateChecklist);
}
updateChecklist();

const canvas = document.querySelector("#index-chart");
const tip = document.querySelector("#chart-tip");
const reading = document.querySelector("#chart-reading");
const ctx = canvas.getContext("2d");
const colors = {
  sh000001: "#94dfa9",
  sz399006: "#f3cf72",
  sh000688: "#9fb8f0"
};
const series = Object.entries(window.marketData).map(([symbol, data]) => ({
  symbol,
  name: data.name,
  color: colors[symbol],
  points: data.bars.map(([time, price]) => ({ time, change: 100 * (price / data.prior - 1) }))
}));
const maxIndex = series[0].points.length - 1;
const selected = new Set(series.map(({ symbol }) => symbol));
let cursor = null;
let chartBounds = null;

function percent(change) {
  if (Math.abs(change) < 0.005) return "0.00%";
  return (change > 0 ? "+" : "−") + Math.abs(change).toFixed(2) + "%";
}

function choose(index, announce = false) {
  cursor = Math.max(0, Math.min(maxIndex, index));
  drawChart();
  if (announce) {
    const visible = series.filter(item => selected.has(item.symbol));
    const summary = visible.map(item => item.name + " " + percent(item.points[cursor].change));
    const time = series[0].points[cursor].time;
    reading.textContent = time.slice(0, 2) + ":" + time.slice(2) + " · " + summary.join(" · ");
  }
}

function clearCursor() {
  cursor = null;
  reading.textContent = "15:00 收盘 · 午休已折叠";
  drawChart();
}

function drawChart() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height || !ctx) return;

  const ratio = window.devicePixelRatio || 1;
  const renderWidth = Math.round(width * ratio);
  const renderHeight = Math.round(height * ratio);
  if (canvas.width !== renderWidth || canvas.height !== renderHeight) {
    canvas.width = renderWidth;
    canvas.height = renderHeight;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const left = 39;
  const right = width - 10;
  const top = 13;
  const bottom = height - 25;
  const minChange = -3;
  const maxChange = 2.4;
  const xAt = index => left + (right - left) * index / maxIndex;
  const yAt = change => top + (bottom - top) * (maxChange - change) / (maxChange - minChange);
  chartBounds = { left, right };

  ctx.font = "12px 'DM Sans', sans-serif";
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (const value of [-2, -1, 0, 1, 2]) {
    const y = yAt(value);
    ctx.strokeStyle = value === 0 ? "#859e8e" : "#38564a";
    ctx.setLineDash(value === 0 ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = "#bdd4c5";
    ctx.fillText((value > 0 ? "+" : "") + value + "%", left - 6, y);
  }
  ctx.setLineDash([]);
  const timeTicks = [[0, "09:30", "left"], [120, "11:30 / 13:00", "center"], [maxIndex, "15:00", "right"]];
  for (const [index, label, alignment] of timeTicks) {
    const x = xAt(index);
    ctx.strokeStyle = "#38564a";
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.textAlign = alignment;
    ctx.fillText(label, x, height - 10);
  }

  const visible = series.filter(item => selected.has(item.symbol));
  for (const item of visible) {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 1.65;
    ctx.lineJoin = "round";
    ctx.beginPath();
    item.points.forEach(({ change }, index) => {
      const x = xAt(index);
      const y = yAt(change);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  tip.hidden = cursor === null;
  if (cursor === null) return;

  const x = xAt(cursor);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#bdd4c5";
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bottom);
  ctx.stroke();

  const time = series[0].points[cursor].time;
  const label = document.createElement("strong");
  label.textContent = time.slice(0, 2) + ":" + time.slice(2);
  tip.replaceChildren(label);
  tip.style.left = Math.max(1, Math.min(width - 137, x + (x > width * 0.55 ? -143 : 9))) + "px";
  for (const item of visible) {
    const { change } = item.points[cursor];
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(x, yAt(change), 3.5, 0, Math.PI * 2);
    ctx.fill();

    const row = document.createElement("div");
    const value = document.createElement("span");
    row.style.color = item.color;
    value.textContent = percent(change);
    row.append(item.name, value);
    tip.append(row);
  }
}

if (ctx) {
  const legend = [...document.querySelectorAll("[data-series]")];
  for (const button of legend) {
    button.addEventListener("click", () => {
      const symbol = button.dataset.series;
      if (selected.has(symbol)) {
        if (selected.size === 1) return;
        selected.delete(symbol);
      } else {
        selected.add(symbol);
      }
      button.setAttribute("aria-pressed", String(selected.has(symbol)));
      if (cursor === null) drawChart();
      else choose(cursor, true);
    });
  }
  canvas.addEventListener("pointermove", event => {
    const offset = event.clientX - canvas.getBoundingClientRect().left;
    const { left, right } = chartBounds;
    choose(Math.round((offset - left) / (right - left) * maxIndex));
  });
  canvas.addEventListener("pointerleave", clearCursor);
  canvas.addEventListener("blur", clearCursor);
  canvas.addEventListener("keydown", event => {
    const index = cursor ?? maxIndex;
    const destinations = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: maxIndex };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    choose(destinations[event.key], true);
  });
  new ResizeObserver(drawChart).observe(canvas);
  drawChart();
}
