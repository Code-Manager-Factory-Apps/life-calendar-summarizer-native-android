import type { ImportPreview, ImportService, Occurrence } from '../contracts';
import calendarText from './2025-original.ics?raw';
import journalText from './journal-2025.md?raw';

const sampleCategories = new Map<string, string>([
  ['Monday gym session', 'health'],
  ['Studio planning block', 'work'],
  ['Sunday lunch with family', 'family'],
  ['Spring trail day', 'travel'],
  ['Dinner with friends', 'social'],
  ['Community garden shift', 'volunteering'],
  ['Evening language class', 'learning'],
  ['Home paperwork hour', 'errands-admin'],
  ['Quiet reading afternoon', 'rest'],
  ['Autumn coast and lighthouse walk', 'travel'],
]);

function parseJournal(markdown: string) {
  const notes: { id: string; date: string; text: string }[] = [];
  let date: string | undefined;
  let lines: string[] = [];
  const flush = () => {
    const text = lines.join(' ').trim();
    if (date && text) notes.push({ id: `journal-${date}`, date, text });
    lines = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^## (\d{4}-\d{2}-\d{2})$/.exec(line);
    if (heading) { flush(); date = heading[1]; }
    else if (date && line.trim() && !line.startsWith('#')) lines.push(line.trim());
  }
  flush();
  return notes;
}

/** Load the bundled sample through the same file import service used for user ICS files. */
export async function loadOriginalSample(importer: ImportService): Promise<ImportPreview> {
  const file = new File([calendarText], 'original-sample-2025.ics', { type: 'text/calendar' });
  const imported = await importer.preview(file, 2025, 'UTC');
  const uids = [...calendarText.matchAll(/^UID:(.+)$/gm)].map((match) => match[1]?.trim() ?? '');
  const occurrences: Occurrence[] = imported.occurrences.map((event, index) => ({
    ...event,
    id: uids[index] || event.id,
    categoryId: sampleCategories.get(event.title) ?? event.categoryId,
  }));
  return {
    ...imported,
    datasetId: 'sample-2025',
    year: 2025,
    timeZone: 'UTC',
    source: 'sample',
    occurrences,
    notes: parseJournal(journalText),
    rangeStart: '2025-01-06',
    rangeEnd: '2025-10-18',
  };
}
