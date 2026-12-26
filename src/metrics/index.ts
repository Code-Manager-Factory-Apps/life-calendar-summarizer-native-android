export interface MetricOccurrence {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  categoryId: string;
}

export interface DurationFact {
  key: string;
  hours: number;
  sourceIds: readonly string[];
}

export interface ExtremumFact {
  value: number;
  keys: readonly string[];
  sourceIds: readonly string[];
}

export interface RepeatFact {
  normalizedTitle: string;
  title: string;
  count: number;
  sourceIds: readonly string[];
}

export interface HabitFact extends RepeatFact {
  consecutiveWeeks: number;
  weekKeys: readonly string[];
}

export interface OneOffFact {
  normalizedTitle: string;
  title: string;
  hours: number;
  sourceIds: readonly string[];
}

export interface EmptyPeriodFact {
  key: string;
  sourceIds: readonly string[];
}

export interface YearFacts {
  year: number;
  timeZone: string;
  totalHours: number;
  categoryDurations: readonly DurationFact[];
  monthDurations: readonly DurationFact[];
  weekdayDurations: readonly DurationFact[];
  busiestMonths: ExtremumFact;
  quietestMonths: ExtremumFact;
  busiestWeekdays: ExtremumFact;
  repeats: readonly RepeatFact[];
  longestWeeklyHabit?: HabitFact;
  largestOneOffs: readonly OneOffFact[];
  emptyWeeks: readonly EmptyPeriodFact[];
  emptyMonths: readonly EmptyPeriodFact[];
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let value = formatterCache.get(timeZone);
  if (!value) {
    value = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatterCache.set(timeZone, value);
  }
  return value;
}

function dateKey(epochMs: number, timeZone: string): string {
  const parts = formatter(timeZone).formatToParts(new Date(epochMs));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDate(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

// First instant whose local date is target or later. This naturally handles 23/25-hour
// days and zones whose clocks change at midnight.
function localDateBoundary(target: string, near: number, timeZone: string): number {
  let low = near - 36 * 60 * 60 * 1000;
  let high = near + 36 * 60 * 60 * 1000;
  while (dateKey(low, timeZone) >= target) low -= 36 * 60 * 60 * 1000;
  while (dateKey(high, timeZone) < target) high += 36 * 60 * 60 * 1000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (dateKey(mid, timeZone) >= target) high = mid;
    else low = mid;
  }
  return high;
}

function weekStart(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return shiftDate(day, -((weekday + 6) % 7));
}

function normalizedTitle(title: string): string {
  return title.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/gu, ' ');
}

function roundedHours(ms: number): number {
  return Math.round((ms / 3_600_000) * 1_000_000) / 1_000_000;
}

function durationFacts(map: Map<string, { ms: number; ids: Set<string> }>): DurationFact[] {
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, data]) => ({
    key,
    hours: roundedHours(data.ms),
    sourceIds: [...data.ids].sort(),
  }));
}

function addDuration(map: Map<string, { ms: number; ids: Set<string> }>, key: string, ms: number, id: string): void {
  const row = map.get(key) ?? { ms: 0, ids: new Set<string>() };
  row.ms += ms;
  row.ids.add(id);
  map.set(key, row);
}

function extrema(rows: readonly DurationFact[], select: 'min' | 'max'): ExtremumFact {
  const value = select === 'max' ? Math.max(...rows.map((row) => row.hours)) : Math.min(...rows.map((row) => row.hours));
  const matches = rows.filter((row) => row.hours === value);
  return { value, keys: matches.map((row) => row.key), sourceIds: [...new Set(matches.flatMap((row) => row.sourceIds))].sort() };
}

/** Build facts from retained calendar occurrences. Timed overlaps count independently as logged event-hours. */
export function buildYearFacts(
  occurrences: readonly MetricOccurrence[],
  year: number,
  timeZone: string,
  oneOffLimit = 5,
): YearFacts | undefined {
  if (!occurrences.length) return undefined;
  if (!Number.isInteger(year) || year < 1 || year > 9998) throw new RangeError('year must be an integer from 1 through 9998');
  formatter(timeZone); // Validate the requested zone even when there are no timed events.
  const yearStart = localDateBoundary(`${year}-01-01`, Date.UTC(year, 0, 1), timeZone);
  const yearEnd = localDateBoundary(`${year + 1}-01-01`, Date.UTC(year + 1, 0, 1), timeZone);
  const categories = new Map<string, { ms: number; ids: Set<string> }>();
  const months = new Map<string, { ms: number; ids: Set<string> }>();
  const weekdays = new Map<string, { ms: number; ids: Set<string> }>();
  const activityWeeks = new Map<string, Set<string>>();
  const activeMonths = new Set<string>();
  const titleGroups = new Map<string, { title: string; ids: Set<string>; weeks: Set<string>; hours: number }>();
  const occurrenceHours = new Map<string, number>();
  const monthKeys = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

  for (const occurrence of occurrences) {
    const start = Date.parse(occurrence.start);
    const end = Date.parse(occurrence.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const clippedStart = Math.max(start, yearStart);
    const clippedEnd = Math.min(end, yearEnd);
    const titleKey = normalizedTitle(occurrence.title);
    const group = titleGroups.get(titleKey) ?? { title: occurrence.title.trim(), ids: new Set<string>(), weeks: new Set<string>(), hours: 0 };
    group.ids.add(occurrence.id);
    titleGroups.set(titleKey, group);

    if (clippedStart < clippedEnd) {
      let cursor = clippedStart;
      while (cursor < clippedEnd) {
        const day = dateKey(cursor, timeZone);
        const nextMidnight = localDateBoundary(shiftDate(day, 1), cursor, timeZone);
        const segmentEnd = Math.min(nextMidnight, clippedEnd);
        const elapsed = segmentEnd - cursor;
        const month = day.slice(0, 7);
        activeMonths.add(month);
        const utcDay = new Date(`${day}T00:00:00Z`).getUTCDay();
        const weekday = WEEKDAYS[(utcDay + 6) % 7];
        const week = weekStart(day);
        activityWeeks.set(week, (activityWeeks.get(week) ?? new Set()).add(occurrence.id));
        group.weeks.add(week);
        if (!occurrence.allDay) {
          addDuration(categories, occurrence.categoryId || 'uncategorized', elapsed, occurrence.id);
          addDuration(months, month, elapsed, occurrence.id);
          addDuration(weekdays, weekday, elapsed, occurrence.id);
          group.hours += elapsed;
          occurrenceHours.set(occurrence.id, (occurrenceHours.get(occurrence.id) ?? 0) + elapsed);
        }
        cursor = segmentEnd;
      }
    } else if (occurrence.allDay && end > yearStart && start < yearEnd) {
      // An all-day entry is activity for its intersecting local dates, but contributes no timed hours.
      const first = dateKey(Math.max(start, yearStart), timeZone);
      const last = dateKey(Math.min(end - 1, yearEnd - 1), timeZone);
      for (let day = first; day <= last; day = shiftDate(day, 1)) {
        activeMonths.add(day.slice(0, 7));
        const week = weekStart(day);
        activityWeeks.set(week, (activityWeeks.get(week) ?? new Set()).add(occurrence.id));
        group.weeks.add(week);
      }
    }
  }

  for (const month of monthKeys) if (!months.has(month)) months.set(month, { ms: 0, ids: new Set() });
  const monthFacts = durationFacts(months);
  const weekdayFacts = WEEKDAYS.map((key) => {
    const row = weekdays.get(key) ?? { ms: 0, ids: new Set<string>() };
    return { key, hours: roundedHours(row.ms), sourceIds: [...row.ids].sort() };
  });
  const emptyMonths = monthKeys.filter((key) => !activeMonths.has(key)).map((key) => ({ key, sourceIds: [] as string[] }));
  const emptyWeeks: EmptyPeriodFact[] = [];
  let firstWeek = weekStart(`${year}-01-01`);
  const lastWeek = weekStart(`${year}-12-31`);
  while (firstWeek <= lastWeek) {
    if (!activityWeeks.has(firstWeek)) emptyWeeks.push({ key: firstWeek, sourceIds: [] });
    firstWeek = shiftDate(firstWeek, 7);
  }

  const repeats = [...titleGroups.entries()]
    .filter(([, group]) => group.ids.size > 1)
    .map(([key, group]) => ({ normalizedTitle: key, title: group.title, count: group.ids.size, sourceIds: [...group.ids].sort() }))
    .sort((a, b) => b.count - a.count || a.normalizedTitle.localeCompare(b.normalizedTitle));

  const habits = [...titleGroups.entries()].map(([key, group]) => {
    let longest: string[] = [];
    let current: string[] = [];
    const weeks = [...group.weeks].sort();
    for (const week of weeks) {
      if (current.length && shiftDate(current[current.length - 1], 7) !== week) current = [];
      current.push(week);
      if (current.length > longest.length) longest = [...current];
    }
    return { normalizedTitle: key, title: group.title, count: group.ids.size, sourceIds: [...group.ids].sort(), consecutiveWeeks: longest.length, weekKeys: longest };
  }).filter((habit) => habit.consecutiveWeeks > 1)
    .sort((a, b) => b.consecutiveWeeks - a.consecutiveWeeks || b.count - a.count || a.normalizedTitle.localeCompare(b.normalizedTitle));

  const largestOneOffs = [...titleGroups.entries()]
    .filter(([, group]) => group.ids.size === 1)
    .map(([key, group]) => ({ normalizedTitle: key, title: group.title, hours: roundedHours(group.hours), sourceIds: [...group.ids] }))
    .sort((a, b) => b.hours - a.hours || a.normalizedTitle.localeCompare(b.normalizedTitle))
    .slice(0, Math.max(0, Math.floor(oneOffLimit)));

  return {
    year,
    timeZone,
    totalHours: roundedHours([...categories.values()].reduce((sum, row) => sum + row.ms, 0)),
    categoryDurations: durationFacts(categories),
    monthDurations: monthFacts,
    weekdayDurations: weekdayFacts,
    busiestMonths: extrema(monthFacts, 'max'),
    quietestMonths: extrema(monthFacts, 'min'),
    busiestWeekdays: extrema(weekdayFacts, 'max'),
    repeats,
    ...(habits[0] ? { longestWeeklyHabit: habits[0] } : {}),
    largestOneOffs,
    emptyWeeks,
    emptyMonths,
  };
}
