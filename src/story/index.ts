import type { Highlight, ImportPreview, JournalNote, ReportEdits, ReportRevision } from '../contracts';

/** A claim carries the IDs that make it checkable against the current import. */
export interface StoryClaim {
  id: string;
  text: string;
  evidenceIds: readonly string[];
  pinned: boolean;
  rank: number;
}

export interface StoryExcerpt {
  noteId: string;
  text: string;
  attribution: string;
  date?: string;
}

export interface EvidenceStory {
  datasetId: string;
  revision: number;
  overview: string;
  highlights: readonly StoryClaim[];
  wins: readonly StoryClaim[];
  patterns: readonly StoryClaim[];
  questions: readonly string[];
  excerpts: readonly StoryExcerpt[];
  personalNote: string;
}

const MAX_EDIT_LENGTH = 2_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function safeText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, MAX_EDIT_LENGTH).trim();
}

function hours(preview: ImportPreview): number {
  return preview.occurrences.reduce((sum, event) => sum + (event.allDay ? 0 : Math.max(0, (Date.parse(event.end) - Date.parse(event.start)) / 3_600_000)), 0);
}

function eventDate(start: string, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(start ? new Date(start) : new Date()).split('-').map(Number);
  return new Date(Date.UTC(parts[0] ?? 2000, (parts[1] ?? 1) - 1, parts[2] ?? 1));
}

function monthName(start: string, timeZone: string): string {
  return MONTHS[eventDate(start, timeZone).getUTCMonth()] ?? 'the selected year';
}

function claims(preview: ImportPreview, edits: ReportEdits): StoryClaim[] {
  const result: StoryClaim[] = [];
  const byTitle = new Map<string, typeof preview.occurrences[number][]>();
  for (const event of preview.occurrences) {
    const key = event.title.trim().toLocaleLowerCase();
    const group = byTitle.get(key) ?? [];
    group.push(event);
    byTitle.set(key, group);
  }
  for (const group of byTitle.values()) {
    if (group.length < 2) continue;
    const title = group[0]?.title.trim();
    if (!title) continue;
    const first = group[0];
    result.push({ id: `repeat:${group.map((item) => item.id).sort().join('|')}`, text: `“${title}” was logged ${group.length} times${first ? `, including ${monthName(first.start, preview.timeZone)}` : ''}.`, evidenceIds: group.map((item) => item.id), pinned: false, rank: group.length * 100 + group.reduce((sum, item) => sum + (item.allDay ? 0 : Math.max(0, Date.parse(item.end) - Date.parse(item.start))), 0) / 3_600_000 });
  }

  const validEvents = preview.occurrences.filter((event) => Number.isFinite(Date.parse(event.start)) && Number.isFinite(Date.parse(event.end)) && Date.parse(event.end) >= Date.parse(event.start));
  const longest = validEvents.filter((event) => !event.allDay).sort((a, b) => (Date.parse(b.end) - Date.parse(b.start)) - (Date.parse(a.end) - Date.parse(a.start)))[0];
  if (longest) {
    const duration = (Date.parse(longest.end) - Date.parse(longest.start)) / 3_600_000;
    result.push({ id: `longest:${longest.id}`, text: `Your longest timed entry was “${longest.title}” at ${duration.toFixed(1)} hours in ${monthName(longest.start, preview.timeZone)}.`, evidenceIds: [longest.id], pinned: false, rank: 50 + duration });
  }

  const categoryHours = new Map<string, { count: number; hours: number; ids: string[] }>();
  for (const event of preview.occurrences) {
    const current = categoryHours.get(event.categoryId) ?? { count: 0, hours: 0, ids: [] };
    current.count += 1;
    if (!event.allDay && Number.isFinite(Date.parse(event.start)) && Number.isFinite(Date.parse(event.end))) current.hours += Math.max(0, (Date.parse(event.end) - Date.parse(event.start)) / 3_600_000);
    current.ids.push(event.id);
    categoryHours.set(event.categoryId, current);
  }
  for (const [categoryId, value] of categoryHours) {
    if (value.count < 2 || value.hours <= 0) continue;
    result.push({ id: `category:${categoryId}`, text: `${value.hours.toFixed(1)} logged hours were tagged ${edits.categoryLabels[categoryId] ?? categoryId} across ${value.count} entries.`, evidenceIds: value.ids, pinned: false, rank: 20 + value.hours });
  }
  return result.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id));
}

function datedNotes(notes: readonly JournalNote[]): StoryExcerpt[] {
  return notes.filter((note) => note.date && safeText(note.text)).map((note) => ({ noteId: note.id, text: safeText(note.text), attribution: `Journal note · ${note.date}`, date: note.date }));
}

function winsFrom(notes: readonly JournalNote[]): StoryClaim[] {
  return notes.filter((note) => note.date && safeText(note.text)).map((note) => ({
    id: `note:${note.id}`,
    text: `You wrote on ${note.date}: “${safeText(note.text)}”`,
    evidenceIds: [`note:${note.id}`], pinned: false, rank: 10,
  }));
}

/** Rebuilds the story from the current dataset so stale evidence and pins vanish. */
export function composeStory(preview: ImportPreview, edits: ReportEdits, revision = 1): EvidenceStory {
  const available = claims(preview, edits);
  const availableWins = winsFrom(preview.notes);
  const pinSet = new Set(edits.pinnedHighlightIds);
  const mark = (claim: StoryClaim): StoryClaim => ({ ...claim, pinned: pinSet.has(claim.id) });
  const ranked = available.map(mark).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.rank - a.rank || a.id.localeCompare(b.id));
  const total = hours(preview);
  const overview = preview.occurrences.length
    ? `In ${preview.year}, you logged ${preview.occurrences.length} calendar ${preview.occurrences.length === 1 ? 'entry' : 'entries'} and ${total.toFixed(1)} timed hours${preview.notes.length ? `, alongside ${preview.notes.length} journal ${preview.notes.length === 1 ? 'note' : 'notes'}` : ''}.`
    : `No calendar entries were found for ${preview.year}${preview.notes.length ? `; ${preview.notes.length} journal ${preview.notes.length === 1 ? 'note is' : 'notes are'} available` : ''}.`;
  const questions = preview.occurrences.length || preview.notes.length
    ? ['Which logged activity would you like to make more room for?', 'What would you like to remember or change about this year?']
    : ['What would you like to record about this year?', 'Which parts of the year would you like to pay attention to?'];
  return {
    datasetId: preview.datasetId, revision, overview,
    highlights: ranked.slice(0, 3), wins: availableWins.map((item) => ({ ...item, pinned: pinSet.has(item.id) })),
    patterns: available.filter((item) => item.id.startsWith('repeat:') || item.id.startsWith('category:')).map(mark).slice(0, 3),
    questions, excerpts: datedNotes(preview.notes), personalNote: safeText(edits.personalNote),
  };
}

/** Drops pins whose claim no longer exists in the current revision. */
export function reconcileStoryEdits(preview: ImportPreview, edits: ReportEdits): ReportEdits {
  const validIds = new Set([...claims(preview, edits).map((item) => item.id), ...winsFrom(preview.notes).map((item) => item.id)]);
  return { ...edits, pinnedHighlightIds: edits.pinnedHighlightIds.filter((id) => validIds.has(id)), personalNote: safeText(edits.personalNote) };
}

export function toggleStoryPin(edits: ReportEdits, id: string, availableIds: readonly string[]): ReportEdits {
  if (!availableIds.includes(id)) return edits;
  const pins = new Set(edits.pinnedHighlightIds);
  if (pins.has(id)) pins.delete(id); else pins.add(id);
  return { ...edits, pinnedHighlightIds: [...pins] };
}

/** Versioned browser persistence for per-dataset story edits. Native hosts may inject their own adapter. */
export function saveStoryEdits(storage: Pick<Storage, 'setItem'> | undefined, datasetId: string, edits: ReportEdits): boolean {
  if (!storage || !datasetId) return false;
  try {
    storage.setItem(`life-calendar:story-edits:v1:${datasetId}`, JSON.stringify({
      version: 1,
      pinnedHighlightIds: [...new Set(edits.pinnedHighlightIds)].filter((id) => typeof id === 'string').slice(0, 100),
      personalNote: safeText(edits.personalNote),
      categoryLabels: Object.fromEntries(Object.entries(edits.categoryLabels).slice(0, 100).map(([id, label]) => [safeText(id), safeText(label)])),
    }));
    return true;
  } catch { return false; }
}

export function loadStoryEdits(storage: Pick<Storage, 'getItem'> | undefined, datasetId: string): ReportEdits | undefined {
  if (!storage || !datasetId) return undefined;
  try {
    const raw = storage.getItem(`life-calendar:story-edits:v1:${datasetId}`);
    if (!raw || raw.length > 32_000) return undefined;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    if (record.version !== 1 || !Array.isArray(record.pinnedHighlightIds) || typeof record.personalNote !== 'string' || !record.categoryLabels || typeof record.categoryLabels !== 'object' || Array.isArray(record.categoryLabels)) return undefined;
    const categoryLabels = Object.fromEntries(Object.entries(record.categoryLabels).filter((entry): entry is [string, string] => typeof entry[1] === 'string').slice(0, 100).map(([id, label]) => [safeText(id), safeText(label)]));
    return { pinnedHighlightIds: record.pinnedHighlightIds.filter((id): id is string => typeof id === 'string').slice(0, 100), personalNote: safeText(record.personalNote), categoryLabels };
  } catch { return undefined; }
}

/** Adapts the richer story to the existing report contract without losing evidence. */
export function applyStoryToReport(report: ReportRevision, story: EvidenceStory): ReportRevision {
  return {
    ...report,
    highlights: story.highlights.map((item): Highlight => ({ id: item.id, text: item.text, pinned: item.pinned, evidenceIds: item.evidenceIds })),
    reflection: story.questions.join(' '), personalNote: story.personalNote,
  };
}

/** Escaped markup for a printable report. Imported text is always treated as text. */
export function storyAsSafeHtml(story: EvidenceStory): string {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const section = (title: string, items: readonly { text: string }[]) => items.length ? `<section><h2>${escape(title)}</h2><ul>${items.map((item) => `<li>${escape(item.text)}</li>`).join('')}</ul></section>` : '';
  const note = story.personalNote ? `<section><h2>Personal note</h2><p>${escape(story.personalNote)}</p></section>` : '';
  const excerpts = story.excerpts.length ? `<section><h2>Journal excerpts</h2>${story.excerpts.map((item) => `<blockquote>${escape(item.text)}<footer>${escape(item.attribution)}</footer></blockquote>`).join('')}</section>` : '';
  return `<article><p>${escape(story.overview)}</p>${section('Highlights', story.highlights)}${section('Logged wins', story.wins)}${section('Patterns', story.patterns)}${excerpts}${note}${section('Reflection', story.questions.map((text) => ({ text })))}</article>`;
}
