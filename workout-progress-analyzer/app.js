import {
  ROUTINES, RULES, STATUSES, assignExercises, classifyImport, convertWeight,
  dayOf, exclusionReason, exerciseKey, filterWorkouts, newId, normalizeDate, offsetDate,
  parseStrong, sampleData, suggestRoutine, summarize, weeksTrained
} from './model.js';

const STORAGE = 'workout-progress-analyzer:v1';
const SAMPLE_PREFERENCE = STORAGE + ':mode';
const content = document.querySelector('#content');
const modal = document.querySelector('#modal');
const localToday = () => {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('-');
};
const int = new Intl.NumberFormat();
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const fmtDate = date => dateLabel.format(new Date(dayOf(date) + 'T00:00:00Z'));
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const ink = { improving: '↗', steady: '≈', lower: '↘', insufficient: '·', unscored: '–' };

function readLocal(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function readHistory() {
  try {
    const saved = JSON.parse(readLocal(STORAGE));
    if (Array.isArray(saved?.workouts) && Array.isArray(saved?.routines)) return saved;
  } catch { /* Make the workspace usable even when storage is unavailable. */ }
  return { workouts: [], routines: structuredClone(ROUTINES), unit: 'lb' };
}
let personal = readHistory();
const sample = sampleData(localToday());
const ui = {
  sample: readLocal(SAMPLE_PREFERENCE) !== 'personal',
  view: 'overview', routine: '', preset: 'all', start: '', end: '',
  status: '', sort: 'desc', expanded: false, logRoutine: ''
};
let toastTimer;
let chartObserver;
let returnFocus;
const data = () => ui.sample ? sample : personal;
const stats = () => formatScope();
const changeLabel = value => value === null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}%`;

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.textContent = ''; }, 5200);
}

function savePersonal(next) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(next));
    try { localStorage.setItem(SAMPLE_PREFERENCE, 'personal'); } catch { /* Optional preference. */ }
  } catch {
    toast('Browser storage is unavailable. Changes will last until this page is closed.');
    personal = next;
    return false;
  }
  personal = next;
  return true;
}

function setMode(isSample) {
  if (ui.sample === isSample) return;
  ui.sample = isSample;
  ui.routine = '';
  ui.logRoutine = '';
  ui.status = '';
  ui.expanded = false;
  ui.preset = 'all';
  ui.start = '';
  ui.end = '';
  try { localStorage.setItem(SAMPLE_PREFERENCE, isSample ? 'sample' : 'personal'); } catch { /* Session works in memory. */ }
}

function page(view, routine = '') {
  ui.view = view;
  ui.routine = routine;
  ui.expanded = false;
  ui.status = '';
  render();
  document.querySelector('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

const routineName = (id, source = data()) => source.routines.find(routine => routine.id === id)?.name;
const rangeLabel = (start, end) => {
  if (start && end) return start === end ? fmtDate(start) : `${fmtDate(start)} – ${fmtDate(end)}`;
  if (start) return `From ${fmtDate(start)}`;
  if (end) return `Through ${fmtDate(end)}`;
  return 'All logged dates';
};

function formatScope() {
  const source = data();
  const routine = ui.view === 'routine' ? ui.routine : '';
  const routineWorkouts = filterWorkouts(source.workouts, { routine });
  const days = routineWorkouts.map(workout => dayOf(workout.date)).sort();
  let start = '';
  let end = '';
  if (ui.preset === '30') {
    end = localToday();
    start = offsetDate(end, -29);
  }
  if (ui.preset === 'custom') ({ start, end } = ui);
  const workouts = filterWorkouts(routineWorkouts, { start, end });
  const derivedStart = start || days[0] || end;
  const derivedEnd = end || days.at(-1) || start;
  return {
    workouts, exercises: summarize(workouts), start, end,
    range: rangeLabel(start || (!end ? days[0] : ''), end || (!start ? days.at(-1) : '')),
    weeks: weeksTrained(workouts, derivedStart, derivedEnd)
  };
}

function render() {
  const titles = { overview: 'Overview', log: 'Workout log', routines: 'Manage routines', routine: routineName(ui.routine) };
  if (!titles[ui.view]) ui.view = 'overview';
  document.querySelector('#breadcrumb').innerHTML = `Workspace <span aria-hidden="true">/</span> ${esc(titles[ui.view])}`;
  document.querySelector('#routine-nav').innerHTML = data().routines.map(routine => `
    <button type="button" data-go="routine" data-id="${esc(routine.id)}">
      <span aria-hidden="true">◈</span> ${esc(routine.name)}
    </button>`).join('');
  for (const button of document.querySelectorAll('.navigation [data-go]')) {
    if (button.dataset.go === ui.view && (ui.view !== 'routine' || button.dataset.id === ui.routine)) {
      button.setAttribute('aria-current', 'page');
    } else button.removeAttribute('aria-current');
  }
  document.querySelector('#mode-label').textContent = ui.sample ? 'Sample data' : 'This browser only';
  document.querySelector('#mode-button').textContent = ui.sample ? 'Open my log' : 'Explore sample data';

  if (ui.view === 'log') renderLog();
  else if (ui.view === 'routines') renderRoutines();
  else renderDashboard();
}

function metric(icon, label, value, note) {
  return `<div class="metric"><p class="metric-label"><span aria-hidden="true">${icon}</span>${label}</p>
    <strong class="metric-value">${value}</strong><p class="metric-note">${note}</p></div>`;
}

function badge(status) {
  return `<span class="badge ${status}"><span aria-hidden="true">${ink[status]}</span> ${STATUSES[status]}</span>`;
}

function filterBar(scope) {
  const unit = data().unit;
  return `<div class="filters">
    <div class="filter-controls">
      <label for="date-preset">Date range</label>
      <select id="date-preset">
        ${[['all', 'All history'], ['30', 'Last 30 days'], ['custom', 'Custom']].map(([value, label]) =>
          `<option value="${value}" ${ui.preset === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      ${ui.preset === 'custom' ? `<form class="date-fields" id="date-form">
        <label for="date-start">From</label><input type="date" id="date-start" name="start" value="${esc(ui.start)}">
        <label for="date-end">Through</label><input type="date" id="date-end" name="end" value="${esc(ui.end)}">
        <button class="button secondary">Apply dates</button>
      </form>` : ''}
    </div>
    <div class="unit-toggle" role="group" aria-label="Display unit">
      <button type="button" data-action="unit" data-unit="lb" aria-pressed="${unit === 'lb'}">lb</button>
      <button type="button" data-action="unit" data-unit="kg" aria-pressed="${unit === 'kg'}">kg</button>
    </div>
    <p class="range-note">${esc(scope.range)}</p>
  </div>`;
}

function renderDashboard() {
  const scope = stats();
  const { workouts, exercises, weeks } = scope;
  const name = ui.view === 'routine' ? routineName(ui.routine) : '';
  const counts = Object.fromEntries(Object.keys(STATUSES).map(status =>
    [status, exercises.filter(exercise => exercise.status === status).length]));
  const biggest = exercises.filter(exercise => exercise.status === 'improving')
    .sort((a, b) => b.change - a.change)[0];
  const allSets = workouts.reduce((sum, workout) => sum + workout.sets.length, 0);
  content.innerHTML = `<section class="hero">
      <p class="eyebrow">${name ? 'Routine dashboard' : 'Training overview'}</p>
      <h1>${esc(name || 'Workout progress')}</h1>
      <p>${name ? 'Review workouts and exercise progress within this routine.' : 'Compare exercises over time and see every set behind your progress.'}</p>
    </section>
    ${filterBar(scope)}
    <section class="metrics" aria-label="Workout totals">
      ${metric('▦', 'Workouts', int.format(workouts.length), 'Sessions logged')}
      ${metric('≡', 'Logged sets', int.format(allSets), 'Across ' + int.format(exercises.length) + (exercises.length === 1 ? ' exercise' : ' exercises'))}
      ${metric('◷', 'Consistency', weeks.total ? `${int.format(weeks.trained)} / ${int.format(weeks.total)}` : '—', 'Weeks trained')}
    </section>
    ${workouts.length ? `<div class="dashboard-grid">
      <section class="panel" aria-labelledby="chart-title">
        <div class="panel-heading"><div><h2 id="chart-title">Exercise comparison</h2>
          <p>First to latest eligible session. Select an exercise to inspect its sets.</p></div>
          <select id="sort-chart" aria-label="Sort exercises">
            <option value="desc" ${ui.sort === 'desc' ? 'selected' : ''}>Largest gain</option>
            <option value="asc" ${ui.sort === 'asc' ? 'selected' : ''}>Largest drop</option>
            <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>Exercise A–Z</option>
          </select></div>
        ${comparison(exercises)}
      </section>
      <section class="panel" aria-labelledby="status-title">
        <div class="panel-heading"><div><h2 id="status-title">Progress breakdown</h2><p>Select a status to filter exercises.</p></div></div>
        <div class="status-list">${Object.entries(counts).map(([status, count]) => `
          <button type="button" class="status-row" data-action="status" data-status="${status}" aria-pressed="${ui.status === status}">
            ${badge(status)}<strong aria-label="${count} exercises">${count}</strong>
          </button>`).join('')}</div>
        <h3 class="side-heading">Largest improvement</h3>
        ${biggest ? `<p class="highlight"><button class="text-link" type="button" data-action="detail" data-key="${esc(biggest.key)}">${esc(biggest.name)}</button> <strong>${changeLabel(biggest.change)}</strong></p>`
          : '<p class="support-text">No improving exercises in this range.</p>'}
      </section>
    </div>` : `<section class="panel empty">
      <h2>${(scope.start || scope.end) ? 'No workouts in this range' : 'No workouts to show'}</h2>
      <p>${(scope.start || scope.end) ? 'Choose a wider range to see more of your workout history.' :
        name ? 'Tag a workout with this routine to see it here.' : 'Import a Strong CSV or log a workout to start tracking progress.'}</p>
      ${(scope.start || scope.end) ? '<button class="button secondary" type="button" data-action="reset-dates">Show all history</button>' :
        '<button class="button primary" type="button" data-action="new-workout">Log workout</button> <button class="button secondary" type="button" data-action="import">Import CSV</button>'}
    </section>`}`;
}

function insufficientReason(exercise) {
  if (exercise.status === 'unscored') return 'No sets met the scoring rules.';
  return `${exercise.eligible.length} / ${RULES.minSessions} eligible sessions · ${exercise.days} / ${RULES.minDays} days minimum`;
}

function comparison(exercises) {
  const refinements = ui.status ? exercises.filter(exercise => exercise.status === ui.status) : exercises;
  const scored = refinements.filter(exercise => exercise.change !== null).sort((a, b) => {
    if (ui.sort === 'name') return a.name.localeCompare(b.name);
    return ui.sort === 'asc' ? a.change - b.change : b.change - a.change;
  });
  const unscored = refinements.filter(exercise => exercise.change === null);
  const allUnscored = Boolean(ui.status);
  const visibleScored = ui.expanded ? scored : scored.slice(0, 8);
  const visibleUnscored = (ui.expanded || allUnscored) ? unscored : unscored.slice(0, 3);
  const limit = Math.max(10, Math.ceil(Math.max(0, ...scored.map(exercise => Math.abs(exercise.change))) / 10) * 10);
  return `${ui.status ? `<p class="support-text"><button class="text-link" type="button" data-action="status" data-status="">Clear ${STATUSES[ui.status]} filter</button></p>` : ''}
    ${scored.length ? `<div class="axis" aria-hidden="true"><span>Exercise</span><div class="axis-values"><span>−${limit}%</span><span>0</span><span>+${limit}%</span></div><span></span></div>
      ${visibleScored.map(exercise => {
        const width = 50 * Math.abs(exercise.change) / limit;
        const left = 50 - (exercise.change < 0 ? width : 0);
        return `<button type="button" class="bar-row" data-action="detail" data-key="${esc(exercise.key)}"
          aria-label="${esc(exercise.name)}. ${STATUSES[exercise.status]}. ${changeLabel(exercise.change)}. View workout sets."
          title="${esc(fmtDate(exercise.first.workout.date))} to ${esc(fmtDate(exercise.last.workout.date))} · ${STATUSES[exercise.status]}">
          <span class="bar-name">${esc(exercise.name)}</span>
          <span class="plot-track" aria-hidden="true"><span class="bar ${exercise.status}" style="--bar-left:${left}%;--bar-width:${width}%"></span></span>
          <span class="bar-value ${exercise.status}">${changeLabel(exercise.change)}</span></button>`;
      }).join('')}` : ''}
    ${unscored.length ? `<div class="import-block">
      <h3>Exercises without a comparison</h3>
      ${visibleUnscored.map(exercise => `<button class="list-row" type="button" data-action="detail" data-key="${esc(exercise.key)}">
        <span><strong>${esc(exercise.name)}</strong><small class="support-text">${insufficientReason(exercise)}</small></span>
        ${badge(exercise.status)}
      </button>`).join('')}</div>` : ''}
    ${!refinements.length ? '<p class="support-text">No exercises match this status in the selected range.</p>' : ''}
    ${scored.length > 8 || (!allUnscored && unscored.length > 3) ? `<div class="dialog-actions"><button class="button secondary" type="button" data-action="expand">
      ${ui.expanded ? 'Show fewer exercises' : `Show all ${refinements.length} exercises`}</button></div>` : ''}`;
}

function routineOptions(routines, selected = '', empty = 'Unassigned') {
  return `<option value="">${empty}</option>` + routines.map(routine =>
    `<option value="${esc(routine.id)}" ${routine.id === selected ? 'selected' : ''}>${esc(routine.name)}</option>`).join('');
}

function renderLog() {
  const workouts = filterWorkouts(data().workouts, { routine: ui.logRoutine })
    .sort((a, b) => b.date.localeCompare(a.date));
  content.innerHTML = `<div class="page-heading"><h1>Workout log</h1><p>${ui.sample ? 'Explore the sample sessions or open your own log to make changes.' :
    'Review your workouts, update set details, and change routine assignments.'}</p></div>
    <section class="panel">
      <label class="field log-filter">Routine
        <select id="log-routine">${routineOptions(data().routines, ui.logRoutine, 'All routines')}</select>
      </label>
      ${workouts.length ? workouts.map(workout => `<div class="log-row">
        <div><strong>${esc(workout.name || routineName(workout.routineId) || 'Workout')}</strong>
          <small>${fmtDate(workout.date)} · ${esc(routineName(workout.routineId) || 'Unassigned')} · ${workout.sets.length} sets</small></div>
        <button type="button" class="button secondary" data-action="${ui.sample ? 'view-workout' : 'edit-workout'}" data-id="${esc(workout.id)}">${ui.sample ? 'View sets' : 'Edit workout'}</button>
      </div>`).join('') : '<div class="empty"><p>No workouts to show.</p><button class="button primary" type="button" data-action="new-workout">Log workout</button></div>'}
    </section>`;
}

function renderRoutines() {
  content.innerHTML = `<div class="page-heading"><h1>Manage routines</h1>
    <p>Assign exercises to the routines you use. Workout tags determine which sessions appear on each dashboard.</p>
    <div class="dialog-actions"><button class="button primary" type="button" data-action="new-routine">+ Create routine</button></div></div>
    ${data().routines.map(routine => `<section class="panel routine-card">
      <div class="panel-heading"><div><h2>${esc(routine.name)}</h2>
        <p>${routine.exercises.length} assigned ${routine.exercises.length === 1 ? 'exercise' : 'exercises'}</p></div>
        <button type="button" class="button secondary" data-action="edit-routine" data-id="${esc(routine.id)}">Edit routine</button></div>
      ${routine.exercises.length ? `<div class="exercise-tags">${routine.exercises.map(name => `<span class="badge">${esc(name)}</span>`).join('')}</div>` : ''}
    </section>`).join('')}`;
}

function openModal(title, description, html) {
  if (!modal.open) returnFocus = document.activeElement;
  chartObserver?.disconnect();
  modal.innerHTML = `<header class="dialog-header"><div><h2 id="modal-title">${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div>
      <button class="close-dialog" type="button" data-action="close" aria-label="Close dialog">×</button></header>
    <div class="dialog-content">${html}</div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

modal.addEventListener('close', () => {
  chartObserver?.disconnect();
  if (returnFocus?.isConnected) returnFocus.focus();
});

const setLabel = (set, unit = data().unit) => set?.weight === null || !set ? '—' :
  `${decimal.format(convertWeight(set.weight, set.unit, unit))} ${unit} × ${set.reps ?? '—'}`;
const scoreLabel = score => decimal.format(convertWeight(score, 'kg', data().unit));
const kindLabel = kind => ({ W: 'Warm-up', D: 'Drop set', F: 'Failure', work: 'Working set' }[kind] || kind);
const shownLoad = set => set.weight === null ? '—' : `${decimal.format(convertWeight(set.weight, set.unit, data().unit))} ${data().unit}`;

function showDetail(key) {
  const { exercises, range } = stats();
  const exercise = exercises.find(candidate => candidate.key === key);
  if (!exercise) return;
  const workoutOptions = exercise.history.map((entry, index) =>
    `<option value="${index}">${esc(fmtDate(entry.workout.date))} · ${esc(entry.workout.name || 'Workout')}</option>`).join('');
  const endpoint = (label, entry) => `<div><small>${label}${entry ? ' · ' + fmtDate(entry.workout.date) : ''}</small>
    <strong>${entry ? setLabel(entry.best.set) : '—'}</strong>
    ${entry ? `<small>Score ${scoreLabel(entry.best.score)} ${data().unit}</small>` : ''}</div>`;
  openModal(exercise.name, range, `
    ${badge(exercise.status)} ${exercise.change === null ? `<span class="support-text">${insufficientReason(exercise)}</span>` :
      `<strong>${changeLabel(exercise.change)}</strong>`}
    <div class="detail-metrics">${endpoint('First eligible set', exercise.first)}${endpoint('Latest eligible set', exercise.last)}</div>
    ${exercise.eligible.length ? `<div class="trend-heading"><strong>Estimated strength score (${data().unit})</strong><span>By date</span></div>
    <div class="trend" id="trend"><canvas aria-hidden="true"></canvas><div id="trend-points"></div></div>` : ''}
    <label class="field detail-select">Workout sets <select id="detail-session">${workoutOptions}</select></label>
    <div id="detail-sets"></div>`);
  const select = modal.querySelector('#detail-session');
  const showSets = index => {
    select.value = String(index);
    const entry = exercise.history[index];
    modal.querySelector('#detail-sets').innerHTML = setTable(entry.sets, entry.best?.set);
    for (const button of modal.querySelectorAll('.trend-point')) {
      button.setAttribute('aria-pressed', button.dataset.index === String(index));
    }
  };
  select.addEventListener('change', () => showSets(Number(select.value)));
  showSets(exercise.history.length - 1);
  if (exercise.eligible.length) {
    const chart = modal.querySelector('#trend');
    chartObserver = new ResizeObserver(() => drawTrend(chart, exercise, select, showSets));
    chartObserver.observe(chart);
  }
}

function setTable(sets, best) {
  return `<div class="table-scroll"><table class="set-table"><thead><tr><th scope="col">Exercise</th><th scope="col">Weight</th>
    <th scope="col">Reps</th><th scope="col">Set</th></tr></thead><tbody>${sets.map(set => `
    <tr class="${best === set ? 'best' : ''}"><td>${esc(set.exercise)}</td><td>${shownLoad(set)}</td>
    <td>${set.reps ?? '—'}</td><td>${esc(kindLabel(set.kind))}${best === set ? ' · Used for score' :
      exclusionReason(set) ? ' · ' + exclusionReason(set) : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

function drawTrend(chart, exercise, select, showSets) {
  const canvas = chart.querySelector('canvas');
  const layer = chart.querySelector('#trend-points');
  const ctx = canvas.getContext('2d');
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!ctx || !width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const scores = exercise.eligible.map(entry => convertWeight(entry.best.score, 'kg', data().unit));
  const dates = exercise.eligible.map(entry => Date.parse(entry.workout.date + 'Z'));
  const span = Math.max(5, Math.max(...scores) - Math.min(...scores));
  const bottom = Math.max(0, Math.min(...scores) - span * .15);
  const top = Math.max(...scores) + span * .15;
  const axis = { left: 48, right: width - 17, top: 10, bottom: height - 29 };
  const x = index => dates.at(-1) === dates[0] ? (axis.left + axis.right) / 2 :
    axis.left + (dates[index] - dates[0]) / (dates.at(-1) - dates[0]) * (axis.right - axis.left);
  const y = value => axis.bottom - (value - bottom) / (top - bottom) * (axis.bottom - axis.top);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#53635a';
  ctx.strokeStyle = '#dce4dc';
  ctx.textAlign = 'right';
  for (let index = 0; index < 4; index++) {
    const value = bottom + index * (top - bottom) / 3;
    const line = y(value);
    ctx.beginPath();
    ctx.moveTo(axis.left, line);
    ctx.lineTo(axis.right, line);
    ctx.stroke();
    ctx.fillText(decimal.format(value), axis.left - 6, line + 4, 42);
  }
  ctx.textAlign = 'left';
  ctx.fillText(fmtDate(exercise.first.workout.date), axis.left, height - 5);
  if (exercise.eligible.length > 1) {
    ctx.textAlign = 'right';
    ctx.fillText(fmtDate(exercise.last.workout.date), axis.right, height - 5);
  }
  ctx.beginPath();
  scores.forEach((score, index) => index ? ctx.lineTo(x(index), y(score)) : ctx.moveTo(x(index), y(score)));
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#438467';
  ctx.stroke();

  layer.replaceChildren();
  for (const [index, entry] of exercise.eligible.entries()) {
    const button = document.createElement('button');
    const sessionIndex = exercise.history.indexOf(entry);
    button.type = 'button';
    button.className = 'trend-point';
    button.dataset.index = sessionIndex;
    button.style.left = x(index) + 'px';
    button.style.top = y(scores[index]) + 'px';
    button.setAttribute('aria-pressed', Number(select.value) === sessionIndex);
    button.title = `${fmtDate(entry.workout.date)} · Score ${decimal.format(scores[index])} ${data().unit}`;
    button.setAttribute('aria-label', button.title + '. Show sets.');
    button.addEventListener('click', () => showSets(sessionIndex));
    layer.append(button);
  }
}

function showWorkout(id) {
  const workout = data().workouts.find(candidate => candidate.id === id);
  if (!workout) return;
  openModal(workout.name || 'Workout', fmtDate(workout.date), setTable(workout.sets));
}

function showLogEditor(id = '') {
  const existing = personal.workouts.find(workout => workout.id === id);
  const selectedRoutine = existing?.routineId || (!ui.sample && ui.view === 'routine' ? ui.routine : '');
  const known = new Map();
  for (const workout of personal.workouts) {
    for (const set of workout.sets) known.set(exerciseKey(set.exercise), set.exercise);
  }
  openModal(existing ? 'Edit workout' : 'Log workout', 'Your workouts are stored in this browser.', `
    <form id="workout-editor">
      <div class="form-grid">
        <label class="field">Workout date<input required type="date" name="date" value="${esc(existing ? dayOf(existing.date) : localToday())}"></label>
        <label class="field">Routine<select name="routine">${routineOptions(personal.routines, selectedRoutine)}</select></label>
        <label class="field">Time <input type="time" name="time" value="${esc(existing?.date.slice(11, 16) || '')}"></label>
        <label class="field">Workout name <input name="name" maxlength="100" placeholder="Optional" value="${esc(existing?.name || '')}"></label>
      </div>
      <datalist id="known-exercises"></datalist>
      <div id="set-editor"></div>
      <div class="dialog-actions">
        <button class="button secondary" type="button" data-editor-action="add">+ Add set</button>
        <button class="button primary" type="submit">Save workout</button>
      </div>
      <p class="form-error" role="alert" hidden></p>
    </form>`);
  const form = modal.querySelector('#workout-editor');
  const rows = form.querySelector('#set-editor');
  const showChoices = () => {
    const exercises = new Map(known);
    const routine = personal.routines.find(candidate => candidate.id === form.elements.routine.value);
    for (const exercise of routine?.exercises || []) exercises.set(exerciseKey(exercise), exercise);
    form.querySelector('#known-exercises').innerHTML = Array.from(exercises.values()).sort()
      .map(exercise => `<option value="${esc(exercise)}"></option>`).join('');
  };
  const showPrevious = row => {
    const name = row.querySelector('[name="exercise"]').value;
    const previous = row.querySelector('.previous');
    const key = exerciseKey(name);
    if (!key) {
      previous.hidden = true;
      return;
    }
    const upper = form.elements.date.value + 'T' + (form.elements.time.value || '23:59') + ':59';
    const recent = personal.workouts.filter(workout => workout.id !== existing?.id && workout.date <= upper)
      .sort((a, b) => b.date.localeCompare(a.date))
      .find(workout => workout.sets.some(set => exerciseKey(set.exercise) === key));
    if (!recent) {
      previous.hidden = true;
      return;
    }
    const matches = recent.sets.filter(set => exerciseKey(set.exercise) === key);
    const unit = row.querySelector('[name="unit"]').value;
    previous.textContent = `Previous · ${fmtDate(recent.date)} · ${matches.slice(0, 3).map(set => setLabel(set, unit)).join(', ')}${matches.length > 3 ? ` + ${matches.length - 3} more` : ''}`;
    previous.hidden = false;
  };
  const addRow = (set = {}, focus = false) => {
    const row = document.createElement('div');
    const kind = set.kind || 'work';
    const kinds = [...new Set(['work', 'W', 'D', 'F', kind])];
    const unit = set.unit || personal.unit;
    row.className = 'set-entry';
    row.innerHTML = `<div class="set-entry-top"><strong class="set-number"></strong>
      <button type="button" data-editor-action="remove">Remove</button></div>
      <div class="form-grid">
        <label class="field field-wide">Exercise<input required name="exercise" list="known-exercises" maxlength="150" value="${esc(set.exercise)}"></label>
        <label class="field">Weight<input type="number" name="weight" step="any" value="${esc(set.weight)}" placeholder="Optional"></label>
        <label class="field">Unit<select name="unit"><option ${unit === 'lb' ? 'selected' : ''}>lb</option><option ${unit === 'kg' ? 'selected' : ''}>kg</option></select></label>
        <label class="field">Reps<input type="number" name="reps" min="0" value="${esc(set.reps)}" placeholder="Optional"></label>
        <label class="field">Set type<select name="kind">${kinds.map(option => `<option value="${esc(option)}" ${kind === option ? 'selected' : ''}>${esc(kindLabel(option))}</option>`).join('')}</select></label>
      </div><p class="previous" hidden></p>`;
    rows.append(row);
    showPrevious(row);
    renumber();
    if (focus) row.querySelector('[name="exercise"]').focus();
  };
  function renumber() {
    for (const [index, row] of Array.from(rows.children).entries()) {
      row.querySelector('.set-number').textContent = 'Set ' + (index + 1);
      const button = row.querySelector('[data-editor-action="remove"]');
      button.disabled = rows.children.length === 1;
      button.setAttribute('aria-label', 'Remove set ' + (index + 1));
    }
  }
  showChoices();
  if (existing) for (const set of existing.sets) addRow(set);
  if (!rows.children.length) addRow();
  form.addEventListener('input', event => {
    const field = event.target;
    if (field.name === 'routine') showChoices();
    if (field.name === 'exercise' || field.name === 'unit') showPrevious(field.closest('.set-entry'));
    if (field.name === 'date' || field.name === 'time') for (const row of rows.children) showPrevious(row);
  });
  form.addEventListener('click', event => {
    const action = event.target.closest('[data-editor-action]')?.dataset.editorAction;
    if (action === 'add') {
      const last = rows.lastElementChild;
      addRow({ exercise: last.querySelector('[name="exercise"]').value, unit: last.querySelector('[name="unit"]').value }, true);
    }
    if (action === 'remove') {
      event.target.closest('.set-entry').remove();
      renumber();
      form.querySelector('[data-editor-action="add"]').focus();
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = structuredClone(personal);
    const { date, time, routine, name } = form.elements;
    const timeValue = time.value || '12:00';
    const preserveSeconds = existing?.date.slice(11, 16) === timeValue;
    const timestamp = normalizeDate(date.value + 'T' + timeValue + (preserveSeconds ? existing.date.slice(16) : ':00'));
    const sets = Array.from(rows.children, row => {
      const value = key => row.querySelector(`[name="${key}"]`).value;
      return {
        exercise: value('exercise').trim(), weight: value('weight') === '' ? null : Number(value('weight')),
        reps: value('reps') === '' ? null : Number(value('reps')), unit: value('unit'), kind: value('kind')
      };
    });
    if (!timestamp || sets.some(set => !set.exercise)) {
      const error = form.querySelector('.form-error');
      error.textContent = 'Enter a valid workout date and an exercise name for every set.';
      error.hidden = false;
      return;
    }
    const workout = {
      ...existing, id: existing?.id || newId(), date: timestamp, routineId: routine.value,
      name: name.value.trim() || routineName(routine.value, personal) || 'Workout', sets
    };
    if (existing) next.workouts[next.workouts.findIndex(candidate => candidate.id === existing.id)] = workout;
    else next.workouts.push(workout);
    if (ui.sample && sets.every(set => set.unit === sets[0].unit)) next.unit = sets[0].unit;
    assignExercises(next.routines, workout);
    setMode(false);
    const saved = savePersonal(next);
    modal.close();
    if (existing) render();
    else page(workout.routineId ? 'routine' : 'overview', workout.routineId);
    if (saved) toast(existing ? 'Workout updated.' : 'Workout saved.');
  });
}

function showRoutineEditor(id = '') {
  const original = personal.routines.find(routine => routine.id === id);
  const reference = original || sample.routines.find(routine => routine.id === id);
  openModal(reference ? 'Edit routine' : 'Create routine', 'Exercise assignments are available when logging workouts.', `
    <form id="routine-form">
      <div class="form-grid">
        <label class="field field-wide">Routine name<input required name="name" maxlength="80" value="${esc(reference?.name)}"></label>
        <label class="field field-wide">Assigned exercises <span class="support-text">Enter one exercise per line.</span>
          <textarea name="exercises" rows="7" placeholder="Incline Dumbbell Press">${esc(original?.exercises.join('\n'))}</textarea>
        </label>
      </div>
      <p class="form-error" hidden role="alert"></p>
      <div class="dialog-actions"><button class="button primary" type="submit">Save routine</button></div>
    </form>`);
  const form = modal.querySelector('#routine-form');
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    const error = form.querySelector('.form-error');
    if (!name || personal.routines.some(routine => routine.id !== id && exerciseKey(routine.name) === exerciseKey(name))) {
      error.textContent = !name ? 'Enter a routine name.' : 'A routine with this name already exists.';
      error.hidden = false;
      return;
    }
    const exercises = new Map();
    for (const line of form.elements.exercises.value.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) exercises.set(exerciseKey(trimmed), trimmed);
    }
    const next = structuredClone(personal);
    const routine = { id: original?.id || newId(), name, exercises: [...exercises.values()] };
    if (original) next.routines[next.routines.findIndex(candidate => candidate.id === id)] = routine;
    else next.routines.push(routine);
    setMode(false);
    const saved = savePersonal(next);
    modal.close();
    page('routines');
    if (saved) toast(original ? 'Routine updated.' : 'Routine created.');
  });
}

function showImport() {
  openModal('Import Strong CSV', 'Review the export before adding it to your workout history.', `
    <form id="import-form">
      <div class="form-grid">
        <label class="field">Strong CSV <input type="file" name="file" accept=".csv,text/csv"></label>
        <label class="field">Unit for weights without a unit
          <select name="unit"><option value="">Choose a unit if needed</option><option value="lb">Pounds (lb)</option><option value="kg">Kilograms (kg)</option></select>
        </label>
      </div>
      <p class="form-error" hidden role="alert"></p>
      <div id="import-preview"></div>
    </form>`);
  const form = modal.querySelector('#import-form');
  const preview = form.querySelector('#import-preview');
  const error = form.querySelector('.form-error');
  let matches = [];
  let pendingRead = 0;
  form.addEventListener('change', async event => {
    if (!['file', 'unit'].includes(event.target.name)) return;
    const request = ++pendingRead;
    preview.innerHTML = '';
    error.hidden = true;
    const file = form.elements.file.files[0];
    if (!file) return;
    try {
      const source = await file.text();
      if (request !== pendingRead) return;
      const { workouts, skipped } = parseStrong(source, form.elements.unit.value);
      matches = classifyImport(workouts, personal.workouts);
      const newItems = matches.filter(item => item.disposition === 'new');
      const duplicates = matches.filter(item => item.disposition === 'duplicate');
      const conflicts = matches.filter(item => item.disposition === 'conflict');
      const groups = new Map();
      for (const item of newItems) {
        const name = item.workout.name;
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(item);
      }
      const summary = [
        `${newItems.length} new`, `${duplicates.length} already imported`, `${conflicts.length} to review`
      ];
      if (skipped) summary.push(`${skipped} invalid set rows skipped`);
      preview.innerHTML = `<div class="import-block">
        <h3>Import preview</h3><p class="import-summary">${summary.join(' · ')}</p>
        ${groups.size ? `<div class="import-block"><h3>Match workout names to routines</h3>
          ${Array.from(groups, ([name, items], index) => `<label class="import-mapping">
            <span>${esc(name)} · ${items.length}</span>
            <select data-map="${index}">${routineOptions(personal.routines, suggestRoutine(name, personal.routines))}</select>
          </label>`).join('')}</div>` : ''}
        ${conflicts.length ? `<details class="import-block"><summary>Review ${conflicts.length} overlapping workouts</summary>
          <p class="support-text">Keeping the current workout preserves your edits. Replacing it uses the incoming sets.</p>
          ${conflicts.map((item, index) => `<label class="import-mapping">
            <span>${esc(item.workout.name)} · ${fmtDate(item.workout.date)} · ${item.prior.sets.length} current / ${item.workout.sets.length} incoming sets</span>
            <select data-conflict="${index}"><option value="keep">Keep current</option><option value="replace">Replace with incoming</option></select>
          </label>`).join('')}</details>` : ''}
        ${newItems.length || conflicts.length ? '<div class="dialog-actions"><button class="button primary" type="submit">Save import</button></div>' :
          '<p class="support-text">There are no new workouts to save.</p>'}
      </div>`;
      for (const [index, group] of Array.from(groups.values()).entries()) {
        preview.querySelector(`[data-map="${index}"]`).addEventListener('change', event => {
          for (const item of group) item.routineId = event.target.value;
        });
        const start = preview.querySelector(`[data-map="${index}"]`).value;
        for (const item of group) item.routineId = start;
      }
    } catch (failure) {
      if (request !== pendingRead) return;
      matches = [];
      error.textContent = failure instanceof Error ? failure.message : 'This CSV could not be read.';
      error.hidden = false;
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = structuredClone(personal);
    const replacements = Array.from(preview.querySelectorAll('[data-conflict]'));
    let conflictIndex = 0;
    let added = 0;
    let replaced = 0;
    for (const item of matches) {
      if (item.disposition === 'duplicate') continue;
      if (item.disposition === 'conflict') {
        if (replacements[conflictIndex++].value !== 'replace') continue;
        const index = next.workouts.findIndex(workout => workout.id === item.prior.id);
        const workout = { ...item.prior, sets: item.workout.sets, sourceSignature: item.workout.sourceSignature };
        next.workouts[index] = workout;
        assignExercises(next.routines, workout);
        replaced++;
      } else {
        const workout = { ...item.workout, routineId: item.routineId, id: newId() };
        next.workouts.push(workout);
        assignExercises(next.routines, workout);
        added++;
      }
    }
    if (!added && !replaced) {
      error.textContent = 'No changes selected. Choose a workout to replace or close the preview.';
      error.hidden = false;
      return;
    }
    if (!personal.workouts.length) {
      const unit = form.elements.unit.value || matches[0]?.workout.sets[0]?.unit;
      if (unit) next.unit = unit;
    }
    setMode(false);
    const saved = savePersonal(next);
    modal.close();
    page('overview');
    if (saved) toast(`${added} workouts added · ${replaced} updated.`);
  });
}

function showMethod() {
  openModal('How progress is calculated', '', `
    <p>Each exercise is compared against its own history within the selected dates and routine.</p>
    <ol class="method-list">
      <li>Keep loaded sets with 1–12 reps. Warm-ups, drop sets, and bodyweight-dominant movements with incomplete load stay in the log and are excluded from scoring.</li>
      <li>Estimate each eligible set as <strong>weight × (1 + reps ÷ 30)</strong>. A single rep uses its logged weight. Both units are converted to a common scale before comparison.</li>
      <li>Take the highest eligible score in each workout. Compare the first and latest scores once there are <strong>three eligible workouts across at least 14 days</strong>.</li>
      <li>Above <strong>+2.5%</strong> is improving. Below <strong>−2.5%</strong> is lower performance. Values between those limits, including both limits, show little change.</li>
    </ol>
    <p>The estimate tracks logged performance. Use the same equipment and logging conventions when comparing an exercise.</p>`);
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action, go, id, key, status, unit } = button.dataset;
  if (go) return page(go, id);
  if (action === 'switch-mode') {
    setMode(!ui.sample);
    return page('overview');
  }
  if (action === 'new-workout') return showLogEditor();
  if (action === 'edit-workout') return showLogEditor(id);
  if (action === 'view-workout') return showWorkout(id);
  if (action === 'new-routine') return showRoutineEditor();
  if (action === 'edit-routine') return showRoutineEditor(id);
  if (action === 'import') return showImport();
  if (action === 'method') return showMethod();
  if (action === 'close') return modal.close();
  if (action === 'detail') return showDetail(key);
  if (action === 'status') {
    ui.status = ui.status === status ? '' : status;
    ui.expanded = false;
    renderDashboard();
    return content.querySelector(`[data-action="status"][data-status="${ui.status || status}"]`)?.focus();
  }
  if (action === 'expand') {
    ui.expanded = !ui.expanded;
    renderDashboard();
    return content.querySelector('[data-action="expand"]')?.focus();
  }
  if (action === 'unit') {
    if (ui.sample) sample.unit = unit;
    else savePersonal({ ...personal, unit });
    renderDashboard();
    return content.querySelector(`[data-unit="${unit}"]`)?.focus();
  }
  if (action === 'reset-dates') {
    ui.preset = 'all';
    renderDashboard();
    return content.querySelector('#date-preset').focus();
  }
});

content.addEventListener('change', event => {
  const field = event.target;
  if (field.id === 'date-preset') {
    ui.preset = field.value;
    ui.expanded = false;
    renderDashboard();
    content.querySelector(ui.preset === 'custom' ? '#date-start' : '#date-preset').focus();
  } else if (field.id === 'sort-chart') {
    ui.sort = field.value;
    renderDashboard();
    content.querySelector('#sort-chart').focus();
  } else if (field.id === 'log-routine') {
    ui.logRoutine = field.value;
    renderLog();
    content.querySelector('#log-routine').focus();
  }
});

content.addEventListener('submit', event => {
  if (event.target.id !== 'date-form') return;
  event.preventDefault();
  const start = event.target.elements.start.value;
  const end = event.target.elements.end.value;
  if (start && end && start > end) {
    toast('The start date must be on or before the end date.');
    return;
  }
  ui.start = start;
  ui.end = end;
  ui.expanded = false;
  renderDashboard();
  content.querySelector('#date-form button').focus();
});

render();
