import type { AppServices, ImportPreview, Occurrence, ReportEdits, ReportRevision } from '../contracts';
import { samplePreview, sampleReport } from '../contracts/sample';
import { buildPrintableReport, textSummary } from '../export/report';

interface NativeGateway {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window { __TAURI_INTERNALS__?: NativeGateway; }
}

function nativeGateway(): NativeGateway | undefined {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window ? window.__TAURI_INTERNALS__ : undefined;
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function openPrintPreview(blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    throw new Error('The preview window was blocked. Allow pop-ups for this app, then try again.');
  }
  tab.opener = null;
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function parseDate(value: string): string {
  const raw = value.trim();
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00`;
  if (/^\d{8}T\d{6}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(9, 11)}:${raw.slice(11, 13)}:${raw.slice(13, 15)}`;
  const date = new Date(raw);
  if (Number.isNaN(date.valueOf())) throw new Error('A date in this file could not be read. Check the export format and try again.');
  return date.toISOString();
}

function parseIcs(text: string): Occurrence[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1).map((part) => part.split('END:VEVENT')[0] ?? '');
  if (!blocks.length) throw new Error('No calendar events were found. Choose an ICS file that contains VEVENT entries.');
  return blocks.map((block, i) => {
    const lines = block.split(/\r?\n/);
    const field = (name: string) => lines.find((line) => line.startsWith(`${name}:`) || line.startsWith(`${name};`));
    const value = (line: string | undefined) => line?.slice(line.indexOf(':') + 1).replace(/\\n/g, ' ').replace(/\\,/g, ',').trim();
    const startLine = field('DTSTART'); const endLine = field('DTEND'); const summary = value(field('SUMMARY'));
    if (!startLine || !summary) throw new Error(`Event ${i + 1} is missing a title or start date.`);
    const allDay = startLine.includes('VALUE=DATE');
    const start = parseDate(value(startLine) ?? '');
    const end = endLine ? parseDate(value(endLine) ?? '') : new Date(new Date(start).valueOf() + 60 * 60 * 1000).toISOString();
    const haystack = `${summary} ${value(field('DESCRIPTION')) ?? ''}`.toLowerCase();
    const categoryId = /gym|run|walk|yoga|health|exercise/.test(haystack) ? 'health' : /trip|travel|flight|coast|holiday/.test(haystack) ? 'travel' : /family|parent|child/.test(haystack) ? 'family' : /friend|dinner|party|social/.test(haystack) ? 'social' : /work|meeting|office|studio|class|paperwork/.test(haystack) ? 'work' : 'other';
    return { id: `event-${i}`, title: summary ?? 'Untitled event', description: value(field('DESCRIPTION')), start, end, allDay, categoryId };
  });
}

function parseCsv(text: string): Occurrence[] {
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? '';
    if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  const headers = rows.shift()?.map((header) => header.trim().toLowerCase().replace(/\s+/g, '_')) ?? [];
  const column = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const titleAt = column('title', 'summary', 'subject'); const startAt = column('start', 'start_date', 'start_time', 'date'); const endAt = column('end', 'end_date', 'end_time');
  const descriptionAt = column('description', 'notes');
  if (titleAt < 0 || startAt < 0) throw new Error('The CSV needs title and start columns. Export columns named title, start, end and description when possible.');
  const occurrences = rows.map((cells, i) => {
    const title = cells[titleAt]?.trim(); const startValue = cells[startAt]?.trim();
    if (!title || !startValue) throw new Error(`CSV row ${i + 2} is missing a title or start date.`);
    const start = parseDate(startValue); const endValue = endAt < 0 ? undefined : cells[endAt]?.trim();
    const end = endValue ? parseDate(endValue) : new Date(new Date(start).valueOf() + 60 * 60 * 1000).toISOString();
    const description = descriptionAt < 0 ? undefined : cells[descriptionAt]?.trim();
    const terms = `${title} ${description ?? ''}`.toLowerCase();
    const categoryId = /gym|run|walk|yoga|health|exercise/.test(terms) ? 'health' : /trip|travel|flight|coast|holiday/.test(terms) ? 'travel' : /family|parent|child/.test(terms) ? 'family' : /friend|dinner|party|social/.test(terms) ? 'social' : /work|meeting|office|studio|class|paperwork/.test(terms) ? 'work' : 'other';
    return { id: `row-${i + 2}`, title, description, start, end, allDay: /^\d{4}-\d{2}-\d{2}$/.test(startValue), categoryId };
  });
  if (!occurrences.length) throw new Error('No calendar rows were found. Check that the CSV has a header row and event data.');
  return occurrences;
}

async function browserPreview(file: File, year: number, timeZone: string): Promise<ImportPreview> {
  if (file.size > 12 * 1024 * 1024) throw new Error('This file is larger than 12 MB. Please choose a smaller calendar export.');
  const text = await file.text();
  const occurrences = file.name.toLowerCase().endsWith('.ics') ? parseIcs(text) : parseCsv(text);
  const inYear = occurrences.filter((event) => new Date(event.start).getFullYear() === year);
  if (!inYear.length) throw new Error(`No events from ${year} were found in this file. Choose another year or export.`);
  return { datasetId: `import-${Date.now()}`, year, timeZone, source: file.name.toLowerCase().endsWith('.ics') ? 'ics' : 'csv', fileName: file.name, occurrences: inYear, notes: [], issues: [], rangeStart: inYear[0]?.start, rangeEnd: inYear.at(-1)?.end };
}

function reportFor(preview: ImportPreview, edits: ReportEdits, revision: number): ReportRevision {
  const untouchedSample = preview.datasetId === samplePreview.datasetId && preview.occurrences.every((event, index) => event.categoryId === samplePreview.occurrences[index]?.categoryId);
  if (untouchedSample) return { ...sampleReport, revision, personalNote: edits.personalNote, highlights: sampleReport.highlights.map((item) => ({ ...item, pinned: edits.pinnedHighlightIds.includes(item.id) })) };
  const monthHours = new Map<string, number>(); const catHours = new Map<string, number>();
  let totalHours = 0;
  for (const event of preview.occurrences) {
    const hours = event.allDay ? 0 : Math.max(0, (new Date(event.end).valueOf() - new Date(event.start).valueOf()) / 3_600_000);
    totalHours += hours;
    const month = new Date(event.start).toLocaleString('en', { month: 'short', timeZone: preview.timeZone });
    monthHours.set(month, (monthHours.get(month) ?? 0) + hours); catHours.set(event.categoryId, (catHours.get(event.categoryId) ?? 0) + hours);
  }
  const labels: Record<string, [string, string]> = { health: ['Health & exercise', '#b95236'], work: ['Work', '#336d67'], family: ['Family', '#d59b37'], travel: ['Travel', '#5d72a8'], social: ['Social', '#9a5d84'], other: ['Other', '#77786f'] };
  const categoryTotals = [...catHours].map(([categoryId, hours]) => ({ categoryId, label: edits.categoryLabels[categoryId] ?? labels[categoryId]?.[0] ?? categoryId, color: labels[categoryId]?.[1] ?? '#77786f', hours }));
  const monthTotals = [...Array(12)].map((_, i) => { const month = new Date(Date.UTC(2020, i, 1)).toLocaleString('en', { month: 'short' }); return { month, hours: monthHours.get(month) ?? 0 }; });
  const top = [...monthTotals].sort((a, b) => b.hours - a.hours)[0];
  const counts = new Map<string, number>(); for (const event of preview.occurrences) counts.set(event.title, (counts.get(event.title) ?? 0) + 1);
  const repeat = [...counts].sort((a, b) => b[1] - a[1]).find(([, count]) => count > 1);
  const highlights = [
    { id: 'events', text: `You logged ${totalHours.toFixed(1)} hours across ${preview.occurrences.length} calendar entries.`, pinned: edits.pinnedHighlightIds.includes('events'), evidenceIds: preview.occurrences.map((event) => event.id) },
    ...(repeat ? [{ id: 'repeat', text: `“${repeat[0]}” appeared ${repeat[1]} times.`, pinned: edits.pinnedHighlightIds.includes('repeat'), evidenceIds: preview.occurrences.filter((event) => event.title === repeat[0]).map((event) => event.id) }] : []),
  ];
  return { datasetId: preview.datasetId, revision, year: preview.year, totalHours, eventCount: preview.occurrences.length, categoryTotals, monthTotals, busiestMonth: top?.hours ? top.month : undefined, recurringTitle: repeat?.[0], recurringCount: repeat?.[1], highlights, reflection: 'What would you like to make room for more often next year?', personalNote: edits.personalNote };
}

export function createServices(): AppServices {
  let revision = 1;
  return {
    importer: { preview: async (file, year, timeZone) => {
      return browserPreview(file, year, timeZone);
    } },
    reports: {
      build: async (preview, edits) => reportFor(preview, edits, ++revision),
      updateCategory: async (preview, occurrenceId, categoryId) => ({ ...preview, occurrences: preview.occurrences.map((item) => item.id === occurrenceId ? { ...item, categoryId } : item) }),
    },
    exporter: { exportPdf: async (report, preview) => {
      if (typeof window === 'undefined') throw new Error('Print preview is not available in this environment.');
      const html = await buildPrintableReport(report, preview);
      const native = nativeGateway();
      if (native) {
        await native.invoke('delivery_preview_report', { html: await html.text(), fileName: `year-in-view-${report.year}.html` });
      } else await openPrintPreview(html);
    } },
    sharing: { share: async (report, preview) => {
      if (typeof window === 'undefined') throw new Error('Sharing is not available in this environment.');
      const html = await buildPrintableReport(report, preview);
      const file = new File([html], `year-in-view-${report.year}.html`, { type: html.type });
      const native = nativeGateway();
      if (native) {
        await native.invoke('delivery_share_report', { html: await html.text(), fileName: file.name, text: textSummary(report, preview) });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try { await navigator.share({ title: `${report.year} · Year, in view`, text: textSummary(report, preview), files: [file] }); }
        catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; throw error; }
      } else download(html, file.name);
    } },
  };
}
