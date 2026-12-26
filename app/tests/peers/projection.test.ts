import { projectReport } from '../../src/peers';
import type { ImportPreview, ReportRevision } from '../../src/contracts';

const preview: ImportPreview = {
  datasetId: 'year-private-1', year: 2025, timeZone: 'UTC', source: 'ics', fileName: 'private-calendar.ics',
  occurrences: [{ id: 'event-1', title: 'Private appointment title', description: 'Private description', start: '2025-01-01T10:00:00Z', end: '2025-01-01T11:00:00Z', allDay: false, categoryId: 'work' }],
  notes: [{ id: 'journal-1', text: 'Private journal entry' }], issues: [],
};
const report: ReportRevision = {
  datasetId: 'year-private-1', revision: 3, year: 2025, totalHours: 1, eventCount: 1,
  categoryTotals: [{ categoryId: 'work', label: 'Work', hours: 1, color: '#336d67' }],
  monthTotals: [{ month: 'Jan', hours: 1 }], busiestMonth: 'Jan', highlights: [{ id: 'one', text: 'One event', pinned: true, evidenceIds: ['event-1', 'unrelated-secret-id'] }],
  reflection: 'A reflection', personalNote: 'A personal note requiring explicit consent',
};

const projected = projectReport(report, preview);
const wireText = JSON.stringify(projected);
if (wireText.includes('Private appointment title') || wireText.includes('Private description') || wireText.includes('Private journal entry') || wireText.includes('private-calendar.ics')) {
  throw new Error('Private source content leaked into the report projection.');
}
if (projected.highlights[0]?.evidenceIds.join() !== 'event-1') throw new Error('Projection retained an evidence ID outside the selected dataset.');
if (projected.datasetId !== report.datasetId || projected.revision !== report.revision || projected.personalNote !== report.personalNote) throw new Error('Projection lost its report revision or consent-visible report fields.');
