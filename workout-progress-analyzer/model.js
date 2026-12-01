export const KG_PER_LB = 0.45359237;
export const RULES = { maxReps: 12, minSessions: 3, minDays: 14, threshold: 2.5 };
export const STATUSES = {
  improving: 'Improving',
  steady: 'Little change',
  lower: 'Lower performance',
  insufficient: 'Insufficient data',
  unscored: 'No eligible sets'
};
export const ROUTINES = [
  { id: 'chest-biceps', name: 'Chest & Biceps', exercises: [] },
  { id: 'back-triceps', name: 'Back & Triceps', exercises: [] },
  { id: 'legs', name: 'Legs', exercises: [] }
];

const bodyweightDominant = new Set([
  'back extension', 'hamstring extension', 'decline crunch', 'leg raise chair'
]);
const DAY = 86400000;

export const exerciseKey = name => name.trim().replace(/\s+/g, ' ').toLowerCase();
export const dayOf = timestamp => timestamp.slice(0, 10);
export const newId = () => globalThis.crypto?.randomUUID?.() ??
  `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function convertWeight(weight, from, to) {
  if (from === to) return weight;
  return to === 'kg' ? weight * KG_PER_LB : weight / KG_PER_LB;
}

export function exclusionReason(set) {
  if (set.kind === 'W' || set.kind === 'D') return 'Set type excluded';
  if (bodyweightDominant.has(exerciseKey(set.exercise))) return 'Incomplete bodyweight load';
  if (!Number.isFinite(set.weight) || set.weight <= 0) return 'Positive load required';
  if (!Number.isFinite(set.reps) || set.reps < 1 || set.reps > RULES.maxReps) return 'Requires 1–12 reps';
  return '';
}

export function scoreSet(set) {
  if (exclusionReason(set)) return null;
  const kilograms = convertWeight(set.weight, set.unit, 'kg');
  return set.reps === 1 ? kilograms : kilograms * (1 + set.reps / 30);
}

export function summarize(workouts) {
  const exercises = new Map();
  for (const workout of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    const entries = new Map();
    for (const set of workout.sets) {
      const key = exerciseKey(set.exercise);
      if (!exercises.has(key)) exercises.set(key, { key, name: set.exercise, history: [] });
      if (!entries.has(key)) entries.set(key, { workout, sets: [], best: null });
      const entry = entries.get(key);
      entry.sets.push(set);
      const score = scoreSet(set);
      if (score !== null && (!entry.best || score > entry.best.score)) entry.best = { set, score };
    }
    for (const [key, entry] of entries) exercises.get(key).history.push(entry);
  }

  return Array.from(exercises.values(), exercise => {
    const eligible = exercise.history.filter(entry => entry.best);
    const first = eligible[0];
    const last = eligible.at(-1);
    const days = first ? Math.floor((Date.parse(last.workout.date.replace(' ', 'T') + 'Z') -
      Date.parse(first.workout.date.replace(' ', 'T') + 'Z')) / DAY) : 0;
    let status = 'unscored';
    let change = null;
    if (eligible.length) {
      status = 'insufficient';
      if (eligible.length >= RULES.minSessions && days >= RULES.minDays) {
        change = (last.best.score / first.best.score - 1) * 100;
        const roundedForBoundary = Math.round(change * 1e9) / 1e9;
        status = roundedForBoundary > RULES.threshold ? 'improving' :
          roundedForBoundary < -RULES.threshold ? 'lower' : 'steady';
      }
    }
    return { ...exercise, eligible, first, last, days, status, change };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function filterWorkouts(workouts, { start, end, routine } = {}) {
  return workouts.filter(workout => {
    const date = dayOf(workout.date);
    return (!start || date >= start) && (!end || date <= end) &&
      (!routine || workout.routineId === routine);
  });
}

export function offsetDate(value, days) {
  const date = new Date(Date.parse(value + 'T00:00:00Z') + days * DAY);
  return date.toISOString().slice(0, 10);
}

export function weeksTrained(workouts, start, end) {
  if (!start || !end || start > end) return { trained: 0, total: 0 };
  const weekOf = value => {
    const date = new Date(value + 'T00:00:00Z');
    return offsetDate(value, -((date.getUTCDay() + 6) % 7));
  };
  const first = Date.parse(weekOf(start));
  const last = Date.parse(weekOf(end));
  return {
    trained: new Set(workouts.map(workout => weekOf(dayOf(workout.date)))).size,
    total: (last - first) / (7 * DAY) + 1
  };
}

function readCsv(source) {
  const text = source.replace(/^\uFEFF/, '');
  const header = text.split(/\r?\n/, 1)[0];
  const delimiter = header.includes(',') ? ',' : header.includes(';') ? ';' : '\t';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (quoted || !field) {
        quoted = !quoted;
      } else {
        field += char;
      }
    } else if (quoted) {
      field += char;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(field);
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error('The CSV has an unclosed quoted field.');
  row.push(field);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

export function normalizeDate(value) {
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?$/);
  if (!match) return null;
  const date = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== match[1]) return null;
  const time = match[2] || '00:00';
  const seconds = match[3] || '00';
  const [hours, minutes] = time.split(':').map(Number);
  if (hours > 23 || minutes > 59 || +seconds > 59) return null;
  return `${match[1]}T${time}:${seconds}`;
}

const normalizeUnit = value => {
  const unit = value.trim().toLowerCase();
  if (['lb', 'lbs', 'pound', 'pounds'].includes(unit)) return 'lb';
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(unit)) return 'kg';
  return null;
};

export function parseStrong(source, fallbackUnit = '') {
  const [header = [], ...rows] = readCsv(source);
  const columns = header.map(value => value.trim().toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' '));
  const required = ['date', 'workout name', 'exercise name', 'set order', 'weight', 'reps'];
  const missing = required.filter(column => !columns.includes(column));
  if (missing.length) throw new Error(`Missing Strong CSV columns: ${missing.join(', ')}.`);
  const unitColumn = ['weight unit', 'weight units', 'unit'].find(column => columns.includes(column));
  const dates = new Map();
  let skipped = 0;

  for (const row of rows) {
    const get = name => (row[columns.indexOf(name)] ?? '').trim();
    const date = normalizeDate(get('date'));
    const name = get('workout name') || 'Imported workout';
    const exercise = get('exercise name');
    const weight = get('weight') === '' ? null : Number(get('weight'));
    const reps = get('reps') === '' ? null : Number(get('reps'));
    if (!date || !exercise || (weight !== null && !Number.isFinite(weight)) ||
        (reps !== null && (!Number.isInteger(reps) || reps < 0))) {
      skipped++;
      continue;
    }
    const rawUnit = unitColumn ? get(unitColumn) : '';
    const unit = rawUnit ? normalizeUnit(rawUnit) : normalizeUnit(fallbackUnit);
    if (!unit) throw new Error(rawUnit ?
      `Unsupported weight unit “${rawUnit}” in the CSV.` :
      'Choose the unit used for weights in this export.');
    const sourceKey = JSON.stringify([date, exerciseKey(name)]);
    if (!dates.has(sourceKey)) dates.set(sourceKey, { date, name, sourceKey, sets: [] });
    const order = get('set order').toUpperCase();
    const kind = !order || /^\d+$/.test(order) ? 'work' : order;
    const set = { exercise, weight, reps, unit, kind };
    dates.get(sourceKey).sets.push(set);
  }

  const workouts = Array.from(dates.values(), workout => {
    const sameSets = workout.sets.map(set => JSON.stringify([
      exerciseKey(set.exercise), set.kind, set.weight, set.reps, set.unit
    ])).sort();
    return { ...workout, sourceSignature: JSON.stringify(sameSets) };
  });
  return { workouts, skipped };
}

export function classifyImport(incoming, existing) {
  const bySource = new Map(existing.filter(workout => workout.sourceKey).map(workout => [workout.sourceKey, workout]));
  return incoming.map(workout => {
    const prior = bySource.get(workout.sourceKey);
    const disposition = !prior ? 'new' : workout.sourceSignature === prior.sourceSignature ? 'duplicate' : 'conflict';
    return { workout, prior, disposition };
  });
}

export function suggestRoutine(name, routines) {
  const comparableName = value => exerciseKey(value).replace(/[^a-z0-9]/g, '');
  const key = comparableName(name);
  const exact = routines.find(routine => comparableName(routine.name) === key);
  if (exact) return exact.id;
  const aliases = {
    chestbi: 'chestbiceps', chestbis: 'chestbiceps', backtri: 'backtriceps',
    backtris: 'backtriceps', legday: 'legs'
  };
  return routines.find(routine => comparableName(routine.name) === aliases[key])?.id || '';
}

export function assignExercises(routines, workout) {
  const routine = routines.find(candidate => candidate.id === workout.routineId);
  if (!routine) return;
  const assigned = new Set(routine.exercises.map(exerciseKey));
  for (const set of workout.sets) {
    const key = exerciseKey(set.exercise);
    if (assigned.has(key)) continue;
    routine.exercises.push(set.exercise);
    assigned.add(key);
  }
}

export function sampleData(today) {
  const examples = [
    [
      ['Incline Dumbbell Press', 47.5, 57.5], ['Cable Fly', 25, 30],
      ['Dumbbell Curl', 25, 27.5], ['Hammer Curl', 27.5, 27.5],
      ['Machine Chest Press', 115, 132.5], ['Preacher Curl', 45, 42.5]
    ],
    [
      ['Lat Pulldown', 100, 125], ['Seated Cable Row', 90, 105],
      ['Triceps Pushdown', 50, 50], ['Overhead Cable Extension', 35, 37.5]
    ],
    [
      ['Leg Press', 180, 210], ['Romanian Deadlift', 125, 140],
      ['Leg Curl', 70, 67.5], ['Calf Raise', 90, 95], ['Leg Extension', 80, 85]
    ]
  ];
  const routines = structuredClone(ROUTINES);
  const workouts = [];
  for (const [routineIndex, rows] of examples.entries()) {
    const routine = routines[routineIndex];
    for (let week = 0; week < 6; week++) {
      const date = offsetDate(today, -38 + week * 7 + routineIndex);
      const sets = rows.flatMap(([exercise, first, last], index) => {
        const weight = week === 0 ? first : week === 5 ? last :
          Math.round((first + (last - first) * week / 5 + (week % 2 ? 1 : -1)) / 2.5) * 2.5;
        const reps = week % 3 === 1 && index % 2 === 0 ? 9 : 8;
        return [
          { exercise, weight: Math.max(0, weight - 5), reps: 8, unit: 'lb', kind: 'work' },
          { exercise, weight, reps, unit: 'lb', kind: 'work' },
          { exercise, weight, reps: 7, unit: 'lb', kind: 'work' }
        ];
      });
      if (week === 5 && routineIndex === 2) {
        sets.push({ exercise: 'Goblet Squat', weight: 40, reps: 10, unit: 'lb', kind: 'work' });
        sets.push({ exercise: 'Back Extension', weight: 15, reps: 12, unit: 'lb', kind: 'work' });
      }
      const workout = { id: `sample-${routineIndex}-${week}`, date: date + 'T17:00:00', routineId: routine.id, name: routine.name, sets };
      workouts.push(workout);
      assignExercises(routines, workout);
    }
  }
  return { routines, workouts, unit: 'lb' };
}
