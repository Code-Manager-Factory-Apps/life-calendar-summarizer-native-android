import type { ImportPreview, ReportRevision } from './index';

const cats = {
  health: { label: 'Health & exercise', color: '#b95236' },
  work: { label: 'Work', color: '#336d67' },
  family: { label: 'Family', color: '#d59b37' },
  travel: { label: 'Travel', color: '#5d72a8' },
  social: { label: 'Social', color: '#9a5d84' },
};

export const samplePreview: ImportPreview = {
  datasetId: 'sample-2025', year: 2025, timeZone: 'UTC', source: 'sample',
  occurrences: [
    ...[6, 13, 20, 27].map((day, i) => ({ id: `gym-${i + 1}`, title: 'Monday gym session', start: `2025-01-${String(day).padStart(2, '0')}T08:00:00Z`, end: `2025-01-${String(day).padStart(2, '0')}T09:00:00Z`, allDay: false, categoryId: 'health' })),
    ...[
      ['2025-02-15', 'Studio planning block', 'work'], ['2025-03-15', 'Sunday lunch with family', 'family'],
      ['2025-04-15', 'Coastal trail day', 'travel'], ['2025-05-15', 'Dinner with friends', 'social'],
      ['2025-06-15', 'Community garden shift', 'family'], ['2025-07-15', 'Evening language class', 'work'],
      ['2025-08-15', 'Home paperwork hour', 'work'], ['2025-09-15', 'Quiet reading afternoon', 'health'],
    ].map(([date, title, category], i) => ({ id: `month-${i + 1}`, title, start: `${date}T10:00:00Z`, end: `${date}T12:00:00Z`, allDay: false, categoryId: category })),
    { id: 'october-outing', title: 'Autumn coast and lighthouse walk', description: 'A long day on the coast with friends.', start: '2025-10-18T08:00:00Z', end: '2025-10-18T14:00:00Z', allDay: false, categoryId: 'travel' },
  ],
  notes: [{ id: 'note-1', date: '2025-10-18', text: 'We made it to the lighthouse before the afternoon rain. I want to remember how unhurried that day felt.' }],
  issues: [], rangeStart: '2025-01-06', rangeEnd: '2025-10-18',
};

export const sampleReport: ReportRevision = {
  datasetId: 'sample-2025', revision: 1, year: 2025, totalHours: 22, eventCount: 13,
  categoryTotals: [
    { categoryId: 'health', label: cats.health.label, hours: 6, color: cats.health.color },
    { categoryId: 'work', label: cats.work.label, hours: 6, color: cats.work.color },
    { categoryId: 'travel', label: cats.travel.label, hours: 8, color: cats.travel.color },
    { categoryId: 'family', label: cats.family.label, hours: 2, color: cats.family.color },
    { categoryId: 'social', label: cats.social.label, hours: 2, color: cats.social.color },
  ],
  monthTotals: [
    { month: 'Jan', hours: 4 }, { month: 'Feb', hours: 2 }, { month: 'Mar', hours: 2 }, { month: 'Apr', hours: 2 },
    { month: 'May', hours: 2 }, { month: 'Jun', hours: 2 }, { month: 'Jul', hours: 2 }, { month: 'Aug', hours: 2 },
    { month: 'Sep', hours: 2 }, { month: 'Oct', hours: 6 }, { month: 'Nov', hours: 0 }, { month: 'Dec', hours: 0 },
  ],
  busiestMonth: 'October', recurringTitle: 'Monday gym session', recurringCount: 4,
  highlights: [
    { id: 'coast', text: 'Your longest logged outing was a six-hour October coast day.', pinned: false, evidenceIds: ['october-outing'] },
    { id: 'gym', text: 'You made it to the gym on four Mondays in January.', pinned: false, evidenceIds: ['gym-1', 'gym-2', 'gym-3', 'gym-4'] },
    { id: 'year', text: 'You logged 22 hours across 13 calendar entries in this sample.', pinned: false, evidenceIds: [] },
  ],
  reflection: 'What would you like to make room for more often next year?', personalNote: '',
};
