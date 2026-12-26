import { buildYearFacts, type MetricOccurrence } from '../../src/metrics/index';

function equal(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function occurrence(id: string, title: string, start: string, end: string, categoryId = 'work', allDay = false): MetricOccurrence {
  return { id, title, start, end, categoryId, allDay };
}

/** Dependency-free hand-calculated acceptance checks; callable by a TS runner. */
export function runYearFactsTests(): void {
  equal(buildYearFacts([], 2024, 'UTC'), undefined, 'empty input has no report');

  // Midnight split and spring-forward: 00:30–03:30 local is three elapsed hours,
  // split as 0.5 on Saturday and 2.5 on Sunday despite the skipped clock hour.
  const dst = buildYearFacts([
    occurrence('dst', 'Night shift', '2024-03-10T04:30:00Z', '2024-03-10T07:30:00Z', 'work'),
    occurrence('overlap', 'Overlap', '2024-03-10T06:00:00Z', '2024-03-10T08:00:00Z', 'care'),
  ], 2024, 'America/New_York');
  if (!dst) throw new Error('expected DST report');
  equal(dst.totalHours, 5, 'overlapping event-hours count independently');
  equal(dst.monthDurations.find((row) => row.key === '2024-03')?.hours, 5, 'March duration');
  equal(dst.categoryDurations.map((row) => [row.key, row.hours, row.sourceIds]), [
    ['care', 2, ['overlap']], ['work', 3, ['dst']],
  ], 'category evidence');
  equal(dst.weekdayDurations.filter((row) => row.hours).map((row) => [row.key, row.hours]), [
    ['Saturday', 0.5], ['Sunday', 4.5],
  ], 'weekday midnight and DST split');
  equal(dst.busiestMonths.keys, ['2024-03'], 'month extremum includes ties only');
  equal(dst.busiestWeekdays.keys, ['Sunday'], 'weekday maximum');

  // Leap day, repeated normalized titles, Monday-start streak with a broken week,
  // singleton ranking, and explicit empty month values.
  const facts = buildYearFacts([
    occurrence('gym-a', ' Gym ', '2024-02-26T09:00:00Z', '2024-02-26T10:00:00Z', 'health'),
    occurrence('gym-b', 'gym', '2024-02-29T09:00:00Z', '2024-02-29T10:00:00Z', 'health'),
    occurrence('gym-c', 'GYM', '2024-03-04T09:00:00Z', '2024-03-04T10:00:00Z', 'health'),
    occurrence('gym-d', 'gym', '2024-03-25T09:00:00Z', '2024-03-25T10:00:00Z', 'health'),
    occurrence('trip', 'Trip', '2024-02-29T12:00:00Z', '2024-02-29T17:00:00Z', 'travel'),
    occurrence('meeting', 'Meeting', '2024-01-01T23:00:00Z', '2024-01-02T01:00:00Z', 'work'),
    occurrence('all-day', 'Holiday', '2024-04-01T00:00:00Z', '2024-04-02T00:00:00Z', 'rest', true),
  ], 2024, 'UTC', 2);
  if (!facts) throw new Error('expected leap year report');
  equal(facts.monthDurations.length, 12, 'all twelve months included');
  equal(facts.monthDurations.find((row) => row.key === '2024-02')?.hours, 7, 'leap day duration');
  equal(facts.monthDurations.find((row) => row.key === '2024-04')?.hours, 0, 'all-day event has zero timed hours');
  equal(facts.categoryDurations.find((row) => row.key === 'work')?.sourceIds, ['meeting'], 'cross-midnight source evidence');
  equal(facts.repeats.find((row) => row.normalizedTitle === 'gym')?.count, 4, 'normalized repeat count');
  equal(facts.repeats.find((row) => row.normalizedTitle === 'gym')?.sourceIds, ['gym-a', 'gym-b', 'gym-c', 'gym-d'], 'repeat evidence');
  equal(facts.longestWeeklyHabit?.title, 'Gym', 'first normalized title supplies display title');
  equal(facts.longestWeeklyHabit?.consecutiveWeeks, 2, 'broken weekly streak does not bridge gap');
  equal(facts.largestOneOffs.slice(0, 2).map((row) => [row.title, row.hours]), [['Trip', 5], ['Meeting', 2]], 'one-off duration ranking');
  equal(facts.largestOneOffs[0].sourceIds, ['trip'], 'one-off evidence');
  equal(facts.quietestMonths.value, 0, 'zero months participate in extrema');
  equal(facts.quietestMonths.keys.length, 9, 'tied zero-duration months all returned');
  equal(facts.emptyMonths.length, 8, 'all-day activity means April is not an empty month');

  // Fall-back repeats one wall-clock hour; elapsed duration remains four hours.
  const fall = buildYearFacts([occurrence('fall', 'Overnight', '2024-11-03T04:00:00Z', '2024-11-03T08:00:00Z')], 2024, 'America/New_York');
  equal(fall?.totalHours, 4, 'fall-back uses elapsed time');
}
