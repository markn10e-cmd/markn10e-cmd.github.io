"use strict";

const data = window.workoutDashboard;
const formatNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});
const workoutTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC"
});
const oneDay = 24 * 60 * 60 * 1000;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// The export's local timestamps have no offset. Keep their logged clock times in the browser.
function loggedDate(timestamp) {
  return new Date(timestamp + "Z");
}

function signedPercent(value) {
  const magnitude = formatNumber.format(Math.abs(value));
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return sign + magnitude + "%";
}

function prepareTabs() {
  const tabs = Array.from(document.querySelectorAll('.dashboard-tabs [role="tab"]'));
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute("aria-controls")));

  function activate(index, updateUrl) {
    tabs.forEach((tab, position) => {
      const active = position === index;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[position].hidden = !active;
    });

    const fragment = "#" + panels[index].id;
    if (updateUrl && window.location.hash !== fragment) {
      window.history.pushState(null, "", fragment);
      window.scrollTo(0, 0);
    }
  }

  function selectFromUrl() {
    const index = panels.findIndex(panel => "#" + panel.id === window.location.hash);
    activate(index === -1 ? 0 : index, false);
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activate(index, true));
    tab.addEventListener("keydown", event => {
      let target = index;
      if (event.key === "ArrowRight") target = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") target = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") target = 0;
      else if (event.key === "End") target = tabs.length - 1;
      else return;

      event.preventDefault();
      activate(target, true);
      tabs[target].focus();
    });
  });

  window.addEventListener("popstate", selectFromUrl);
  window.addEventListener("hashchange", selectFromUrl);
  selectFromUrl();
}

function renderOverview(records) {
  const container = document.querySelector("#overview-groups");
  const comparable = records.filter(row => row["Change (%)"] !== null);
  const unavailable = records.filter(row => row["Change (%)"] === null);
  const maxChange = Math.max(5, Math.ceil(Math.max(0, ...comparable.map(row => Math.abs(row["Change (%)"]))) / 5) * 5);
  const groups = new Map();

  for (const row of comparable) {
    const part = row["Body Part"];
    if (!groups.has(part)) groups.set(part, []);
    groups.get(part).push(row);
  }

  for (const [part, rows] of groups) {
    const group = element("section", undefined, "bar-group");
    group.append(element("h3", part));

    const axis = element("div", undefined, "bar-axis");
    const limits = element("div", undefined, "bar-axis-scale");
    for (const value of [-maxChange, 0, maxChange]) limits.append(element("span", signedPercent(value)));
    axis.append(element("span"), limits, element("span"));
    group.append(axis);

    for (const row of rows) {
      const change = row["Change (%)"];
      const bar = element("div", undefined, "bar-row");
      bar.title = row["First Set"] + " to " + row["Latest Set"];
      const track = element("span", undefined, "bar-track");
      track.setAttribute("aria-hidden", "true");
      const fill = element("span", undefined, "bar-fill");
      const size = Math.abs(change) / maxChange * 50;

      if (change === 0) {
        fill.classList.add("neutral");
      } else {
        if (change < 0) fill.classList.add("decline");
        fill.style.left = (change < 0 ? 50 - size : 50) + "%";
        fill.style.width = Math.max(size, 0.55) + "%";
      }
      track.append(fill);
      const trend = change > 0 ? " value-gain" : change < 0 ? " value-decline" : "";
      bar.append(element("span", row["Exercise Name"], "bar-name"), track,
        element("span", signedPercent(change), "bar-value" + trend));
      group.append(bar);
    }
    container.append(group);
  }
  if (comparable.length === 0) container.append(element("p", "No exercises have two eligible workouts."));

  if (unavailable.length > 0) {
    document.querySelector("#unscored").hidden = false;
    document.querySelector("#unscored-summary").textContent =
      unavailable.length + " exercises without two eligible workouts";
    const list = document.querySelector("#unscored-list");
    for (const row of unavailable) {
      const count = row["Eligible Workouts"];
      list.append(element("li", row["Exercise Name"] + " (" + count + " eligible " +
        (count === 1 ? "workout" : "workouts") + ")"));
    }
  }
}

function renderNextSession(plan) {
  const source = document.querySelector("#next-session-source");
  source.textContent = plan.date ? plan.workout + " · " + fullDate.format(loggedDate(plan.date)) : "No workout in the analysis period.";
  const body = document.querySelector("#next-session-rows");
  for (const row of plan.rows) {
    const line = element("tr");
    const name = element("th", row.Exercise);
    name.scope = "row";
    line.append(name, element("td", row["Last Session"]), element("td", row["Next Session"]));
    body.append(line);
  }
}

function addHistoryPoint(row, x, y) {
  const points = document.querySelector("#history-points");
  const tooltip = document.querySelector("#history-tooltip");
  const chart = document.querySelector("#history-chart");
  const date = workoutTime.format(loggedDate(row.Date));
  const strength = formatNumber.format(row["Estimated Strength (lb)"]) + " lb estimated";
  const point = element("button", undefined, "history-point");
  point.type = "button";
  point.style.left = x + "px";
  point.style.top = y + "px";
  point.setAttribute("aria-label", date + ", " + row["Actual Set"] + ", " + strength);

  function showTooltip() {
    tooltip.replaceChildren(element("span", date), element("strong", row["Actual Set"]), element("span", strength));
    tooltip.hidden = false;
    const left = Math.min(chart.clientWidth - tooltip.offsetWidth - 4, Math.max(4, x - tooltip.offsetWidth / 2));
    const top = y > tooltip.offsetHeight + 10 ? y - tooltip.offsetHeight - 10 : y + 12;
    tooltip.style.left = Math.max(4, left) + "px";
    tooltip.style.top = top + "px";
  }

  function hideTooltip() {
    tooltip.hidden = true;
  }

  point.addEventListener("pointerenter", showTooltip);
  point.addEventListener("pointerleave", () => {
    if (document.activeElement !== point) hideTooltip();
  });
  point.addEventListener("focus", showTooltip);
  point.addEventListener("blur", hideTooltip);
  point.addEventListener("click", showTooltip);
  point.addEventListener("keydown", event => {
    if (event.key === "Escape") hideTooltip();
  });
  points.append(point);
}

function drawHistory(rows) {
  const chart = document.querySelector("#history-chart");
  const canvas = document.querySelector("#history-canvas");
  const points = document.querySelector("#history-points");
  points.replaceChildren();
  document.querySelector("#history-tooltip").hidden = true;
  const scores = rows.map(row => row["Estimated Strength (lb)"]).filter(Number.isFinite);
  chart.hidden = scores.length === 0;
  if (chart.hidden) return;

  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (width === 0 || height === 0) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext("2d");
  ctx.scale(pixelRatio, pixelRatio);
  ctx.font = "12px system-ui, sans-serif";

  const plot = { left: 44, right: width - 17, top: 18, bottom: height - 38 };
  const times = rows.map(row => loggedDate(row.Date).getTime());
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);
  const step = Math.max(1, Math.ceil((maxScore - minScore) / 8) * 2);
  const low = Math.max(0, Math.floor((minScore - step * 0.35) / step) * step);
  const high = Math.ceil((maxScore + step * 0.35) / step) * step;
  const timeSpan = times[times.length - 1] - times[0];
  const timeMargin = timeSpan === 0 ? 3 * oneDay : timeSpan * 0.04;
  const firstTime = times[0] - timeMargin;
  const lastTime = times[times.length - 1] + timeMargin;

  function xAt(time) {
    return plot.left + (time - firstTime) / (lastTime - firstTime) * (plot.right - plot.left);
  }
  function yAt(score) {
    return plot.bottom - (score - low) / (high - low) * (plot.bottom - plot.top);
  }

  ctx.strokeStyle = "#dce6e1";
  ctx.fillStyle = "#4e655d";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let value = low; value <= high; value += step) {
    const y = yAt(value);
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.right, y);
    ctx.stroke();
    ctx.fillText(formatNumber.format(value), plot.left - 8, y);
  }

  ctx.textAlign = "center";
  const intervals = width < 440 ? 3 : 4;
  for (let i = 0; i <= intervals; i++) {
    const time = times[0] + timeSpan * i / intervals;
    const date = shortDate.format(new Date(time));
    const offset = ctx.measureText(date).width / 2 + 4;
    ctx.fillText(date, Math.max(offset, Math.min(width - offset, xAt(time))), plot.bottom + 20);
    if (timeSpan === 0) break;
  }

  ctx.strokeStyle = "#176b53";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  let connected = false;
  rows.forEach((row, index) => {
    const score = row["Estimated Strength (lb)"];
    if (!Number.isFinite(score)) {
      connected = false;
      return;
    }
    const x = xAt(times[index]);
    const y = yAt(score);
    if (connected) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    connected = true;
    addHistoryPoint(row, x, y);
  });
  ctx.stroke();
}

function prepareHistory(histories) {
  const select = document.querySelector("#exercise-select");
  const status = document.querySelector("#history-status");
  const records = document.querySelector("#history-records");
  const chart = document.querySelector("#history-chart");
  const names = Object.keys(histories).sort((left, right) => left.localeCompare(right));
  for (const name of names) {
    const option = element("option", name);
    option.value = name;
    select.append(option);
  }
  if (names.includes("Incline Bench Press (Dumbbell)")) {
    select.value = "Incline Bench Press (Dumbbell)";
  }

  function currentRows() {
    return histories[select.value] || [];
  }

  function showSelection() {
    const rows = currentRows();
    const scored = rows.filter(row => Number.isFinite(row["Estimated Strength (lb)"])).length;
    const workoutCount = rows.length === 1 ? "1 workout" : rows.length + " workouts";
    status.textContent = rows.length === 0 ? "No workouts in the analysis period." :
      workoutCount + " · " + scored + " with an eligible set" + (scored ? " · Estimate in lb" : "");
    const table = document.querySelector("#history-details");
    table.hidden = rows.length === 0;
    records.replaceChildren();
    const calendarDays = rows.map(row => row.Date.slice(0, 10));
    for (const row of rows) {
      const date = loggedDate(row.Date);
      const day = row.Date.slice(0, 10);
      const repeatedDay = calendarDays.indexOf(day) !== calendarDays.lastIndexOf(day);
      const score = row["Estimated Strength (lb)"];
      const tr = element("tr");
      tr.append(
        element("td", repeatedDay ? workoutTime.format(date) : fullDate.format(date)),
        element("td", row["Actual Set"] || "No eligible set"),
        element("td", Number.isFinite(score) ? formatNumber.format(score) + " lb" : "—")
      );
      records.append(tr);
    }
    drawHistory(rows);
  }

  select.disabled = names.length === 0;
  select.addEventListener("change", showSelection);
  chart.addEventListener("pointerdown", event => {
    if (!event.target.closest(".history-point")) document.querySelector("#history-tooltip").hidden = true;
  });
  showSelection();
  new ResizeObserver(() => {
    if (!chart.hidden) drawHistory(currentRows());
  }).observe(chart);
}

prepareTabs();

if (data) {
  if (data.period.start && data.period.end) {
    document.querySelector("#analysis-dates").textContent =
      shortDate.format(loggedDate(data.period.start)) + " – " + fullDate.format(loggedDate(data.period.end));
  }
  document.querySelector("#period-count").textContent =
    data.period.workouts + (data.period.workouts === 1 ? " logged workout" : " logged workouts");
  renderOverview(data.overview);
  prepareHistory(data.histories);
  renderNextSession(data.nextSession);
} else {
  document.querySelector("#data-error").hidden = false;
}
