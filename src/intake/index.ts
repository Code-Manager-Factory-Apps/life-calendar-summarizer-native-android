import type { ImportIssue, ImportPreview, JournalNote, Occurrence, SourceKind } from '../contracts';

export type IntakeSource = SourceKind | 'txt' | 'md';
export interface SourceReference { fileName: string; line?: number; uid?: string; recurrenceId?: string; row?: number }
export interface IntakeOccurrence extends Occurrence { sourceRef: SourceReference; instanceId: string }
export interface IntakeIssue extends ImportIssue { code: 'excluded' | 'skipped' | 'duplicate' | 'warning'; sourceRef?: SourceReference }
export interface ColumnMapping { title: number; start: number; end?: number; description?: number; id?: number }
export interface IntakeReconciliation {
  retained: number; duplicates: number; excluded: number; skipped: number;
  rangeStart?: string; rangeEnd?: string;
}
export interface IntakePreview extends Omit<ImportPreview, 'occurrences' | 'issues' | 'source'> {
  source: IntakeSource; occurrences: readonly IntakeOccurrence[]; issues: readonly IntakeIssue[];
  reconciliation: IntakeReconciliation; columnMapping?: ColumnMapping;
}
export interface IntakeOptions { year: number; timeZone: string; fileName: string; source?: IntakeSource; columnMapping?: ColumnMapping }

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_OCCURRENCES = 20_000;
const EMPTY_CATEGORY = 'other';

function safeDateParts(date: Date, zone: string): [number, number, number, number, number, number] {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const v = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return [v('year'), v('month'), v('day'), v('hour'), v('minute'), v('second')];
}
function wallToInstant(parts: number[], zone: string): Date {
  const [y, m, d, h = 0, min = 0, sec = 0] = parts;
  let guess = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, h, min, sec);
  for (let i = 0; i < 4; i += 1) {
    const actual = safeDateParts(new Date(guess), zone);
    const desired = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, h, min, sec);
    const seen = Date.UTC(actual[0], actual[1] - 1, actual[2], actual[3], actual[4], actual[5]);
    const delta = desired - seen;
    if (!delta) break;
    guess += delta;
  }
  return new Date(guess);
}
function dateOnlyParts(s: string): number[] | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}
function parseIcsDate(value: string, params: string, zone: string): { date: Date; allDay: boolean; wall: number[] } {
  const raw = value.trim(); const only = dateOnlyParts(raw);
  if (only) return { date: wallToInstant(only, zone), allDay: true, wall: only };
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(raw);
  if (m) {
    const wall = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
    const tzid = /(?:^|;)TZID=([^;:]+)/i.exec(params)?.[1];
    return { date: m[7] ? new Date(Date.UTC(...[wall[0]!, wall[1]! - 1, wall[2]!, wall[3]!, wall[4]!, wall[5]!] as [number, number, number, number, number, number])) : wallToInstant(wall, tzid || zone), allDay: false, wall };
  }
  throw new Error(`Invalid calendar date “${value}”. Use an ICS export with YYYYMMDD or YYYYMMDDTHHMMSS values.`);
}
function plusWall(p: number[], days: number): number[] { const d = new Date(Date.UTC(p[0] ?? 0, (p[1] ?? 1) - 1, (p[2] ?? 1) + days, p[3] ?? 0, p[4] ?? 0, p[5] ?? 0)); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]; }
function stampWall(p: number[]): string { return `${p[0]}-${String(p[1]).padStart(2, '0')}-${String(p[2]).padStart(2, '0')}T${String(p[3] ?? 0).padStart(2, '0')}:${String(p[4] ?? 0).padStart(2, '0')}:${String(p[5] ?? 0).padStart(2, '0')}`; }
function unescapeIcs(s: string): string { return s.replace(/\\[nN]/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim(); }
interface IcsProp { name: string; params: string; value: string; line: number }
interface IcsEvent { uid: string; summary: string; description?: string; start: ReturnType<typeof parseIcsDate>; end?: ReturnType<typeof parseIcsDate>; props: IcsProp[]; status: string; recurrence?: string; recurrenceId?: ReturnType<typeof parseIcsDate>; line: number }
function parseProps(block: string, baseLine: number): IcsProp[] {
  return block.split('\n').map((line, i) => { const colon = line.indexOf(':'); if (colon < 1) return undefined; const head = line.slice(0, colon); const semi = head.indexOf(';'); return { name: (semi < 0 ? head : head.slice(0, semi)).toUpperCase(), params: semi < 0 ? '' : head.slice(semi + 1), value: line.slice(colon + 1), line: baseLine + i }; }).filter((p): p is IcsProp => !!p);
}
function parseIcs(text: string, opts: IntakeOptions): { events: IntakeOccurrence[]; issues: IntakeIssue[] } {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/); const blocks: { text: string; line: number }[] = [];
  let active: string[] | undefined; let startLine = 0;
  lines.forEach((line, i) => { if (/^BEGIN:VEVENT\s*$/i.test(line)) { active = []; startLine = i + 1; } else if (/^END:VEVENT\s*$/i.test(line)) { if (active) blocks.push({ text: active.join('\n'), line: startLine }); active = undefined; } else if (active) active.push(line); });
  if (!blocks.length) throw new Error('No calendar events were found. Choose an ICS file that contains complete VEVENT entries.');
  const issues: IntakeIssue[] = []; const parsed: IcsEvent[] = [];
  for (const b of blocks) {
    try {
      const props = parseProps(b.text, b.line); const get = (name: string) => props.find((p) => p.name === name); const dt = get('DTSTART'); const summary = get('SUMMARY');
      if (!dt || !summary?.value.trim()) throw new Error('missing a title or start date');
      const start = parseIcsDate(dt.value, dt.params, opts.timeZone); const endProp = get('DTEND');
      const end = endProp ? parseIcsDate(endProp.value, endProp.params, opts.timeZone) : undefined;
      parsed.push({ uid: get('UID')?.value.trim() || `line-${b.line}`, summary: unescapeIcs(summary.value), description: get('DESCRIPTION') ? unescapeIcs(get('DESCRIPTION')!.value) : undefined, start, end, props, status: get('STATUS')?.value.trim().toUpperCase() ?? '', recurrence: get('RRULE')?.value, recurrenceId: get('RECURRENCE-ID') ? parseIcsDate(get('RECURRENCE-ID')!.value, get('RECURRENCE-ID')!.params, opts.timeZone) : undefined, line: b.line });
    } catch (e) { issues.push({ message: `Skipped calendar event at line ${b.line}: ${e instanceof Error ? e.message : 'invalid event'}.`, severity: 'warning', code: 'skipped', line: b.line, sourceRef: { fileName: opts.fileName, line: b.line } }); }
  }
  const masters = new Map<string, IcsEvent>(); const overrides = new Map<string, IcsEvent>();
  for (const e of parsed) { if (e.recurrenceId) overrides.set(`${e.uid}|${stampWall(e.recurrenceId.wall)}`, e); else masters.set(e.uid, e); }
  const result: IntakeOccurrence[] = [];
  for (const e of masters.values()) {
    const dates = recurrenceStarts(e, opts, issues); const duration = e.end ? e.end.date.valueOf() - e.start.date.valueOf() : 3_600_000;
    for (const original of dates) {
      const recKey = `${e.uid}|${stampWall(original.wall)}`; if (isExcluded(e, original.wall)) continue;
      const override = overrides.get(recKey); if (override?.status === 'CANCELLED') { issues.push({ message: `Cancelled occurrence “${e.summary}” was excluded.`, severity: 'warning', code: 'excluded', sourceRef: { fileName: opts.fileName, uid: e.uid, recurrenceId: stampWall(original.wall) } }); continue; }
      const activeEvent = override ?? e; const start = override?.start.date ?? original.date; const end = override?.end?.date ?? new Date(start.valueOf() + duration);
      if (!overlapsYear(start, end, opts.year, opts.timeZone)) { if (localYear(start, opts.timeZone) !== opts.year) issues.push({ message: `Event “${e.summary}” falls outside ${opts.year}.`, severity: 'warning', code: 'excluded', sourceRef: { fileName: opts.fileName, uid: e.uid } }); continue; }
      result.push(makeOccurrence(activeEvent.summary, activeEvent.description, start, end, e.start.allDay, `${e.uid}:${stampWall(original.wall)}`, { fileName: opts.fileName, line: activeEvent.line, uid: e.uid, recurrenceId: stampWall(original.wall) }));
      if (result.length > MAX_OCCURRENCES) throw new Error(`This calendar expands to more than ${MAX_OCCURRENCES} occurrences. Narrow the export or choose a shorter range.`);
    }
  }
  for (const e of parsed.filter((x) => x.recurrenceId && !masters.has(x.uid))) issues.push({ message: `Skipped detached event “${e.summary}” because its recurring event is missing.`, severity: 'warning', code: 'skipped', line: e.line, sourceRef: { fileName: opts.fileName, line: e.line, uid: e.uid } });
  return { events: result, issues };
}
function recurrenceStarts(e: IcsEvent, opts: IntakeOptions, issues: IntakeIssue[]): { date: Date; wall: number[] }[] {
  const rdates = e.props.filter((p) => p.name === 'RDATE').flatMap((p) => p.value.split(',').map((v) => { try { return parseIcsDate(v, p.params, opts.timeZone); } catch { return undefined; } }).filter((v): v is NonNullable<typeof v> => !!v));
  const rule = Object.fromEntries((e.recurrence ?? '').split(';').map((part) => { const [k, ...v] = part.split('='); return [k?.toUpperCase(), v.join('=')]; }));
  const candidates = new Map<string, { date: Date; wall: number[] }>(); const add = (date: Date, wall: number[]) => candidates.set(stampWall(wall), { date, wall });
  add(e.start.date, e.start.wall); rdates.forEach((x) => add(x.date, x.wall));
  if (!e.recurrence) return [...candidates.values()].filter((x) => overlapsYear(x.date, new Date(x.date.valueOf() + (e.end ? e.end.date.valueOf() - e.start.date.valueOf() : 3_600_000)), opts.year, opts.timeZone));
  const freq = rule.FREQ; if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq ?? '')) { issues.push({ message: `Unsupported recurrence for “${e.summary}”; its starting event was kept.`, severity: 'warning', code: 'warning', line: e.line }); return [...candidates.values()]; }
  const interval = Math.max(1, Number(rule.INTERVAL || 1)); const count = rule.COUNT ? Number(rule.COUNT) : Infinity; const until = rule.UNTIL ? (() => { try { return parseIcsDate(rule.UNTIL, '', opts.timeZone).date.valueOf(); } catch { return Infinity; } })() : Infinity;
  const dayNumbers: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const byday = (rule.BYDAY ?? '').split(',').filter(Boolean).map((d) => dayNumbers[d.slice(-2)]).filter((d): d is number => d !== undefined);
  const maxDays = freq === 'DAILY' ? Math.min(120_000, Math.max(1, Math.ceil((Date.UTC(opts.year + 1, 0, 1) - e.start.date.valueOf()) / 86_400_000) + 10)) : Math.min(120_000, 366 * 30);
  let generated = 0;
  for (let dayOffset = 0; dayOffset < maxDays && candidates.size < MAX_OCCURRENCES; dayOffset += 1) {
    const p = plusWall(e.start.wall, dayOffset); const day = new Date(Date.UTC(p[0]!, p[1]! - 1, p[2]!)); const base = new Date(Date.UTC(e.start.wall[0]!, e.start.wall[1]! - 1, e.start.wall[2]!));
    const delta = Math.round((day.valueOf() - base.valueOf()) / 86_400_000); const weeks = Math.floor((delta + base.getUTCDay()) / 7);
    let matched = freq === 'DAILY' ? delta % interval === 0 : freq === 'WEEKLY' ? weeks % interval === 0 && (byday.length ? byday.includes(day.getUTCDay()) : day.getUTCDay() === base.getUTCDay()) : freq === 'MONTHLY' ? (p[0]! - e.start.wall[0]!) * 12 + p[1]! - e.start.wall[1]! >= 0 && ((p[0]! - e.start.wall[0]!) * 12 + p[1]! - e.start.wall[1]!) % interval === 0 && p[2] === e.start.wall[2] : (p[0]! - e.start.wall[0]!) % interval === 0 && p[1] === e.start.wall[1] && p[2] === e.start.wall[2];
    if (freq === 'WEEKLY' && !byday.length && delta === 0) matched = true;
    if (!matched) continue;
    const date = wallToInstant(p, e.start.allDay ? opts.timeZone : (/TZID=([^;:]+)/i.exec(e.props.find((x) => x.name === 'DTSTART')?.params ?? '')?.[1] || opts.timeZone));
    if (date.valueOf() > until) break; generated += 1; if (generated > count) break; add(date, p);
    if (localYear(date, opts.timeZone) > opts.year && dayOffset > 370) break;
  }
  if (candidates.size >= MAX_OCCURRENCES) issues.push({ message: `Recurrence for “${e.summary}” was clipped at ${MAX_OCCURRENCES} occurrences.`, severity: 'warning', code: 'warning', line: e.line });
  return [...candidates.values()].filter((x) => overlapsYear(x.date, new Date(x.date.valueOf() + (e.end ? e.end.date.valueOf() - e.start.date.valueOf() : 3_600_000)), opts.year, opts.timeZone));
}
function isExcluded(e: IcsEvent, wall: number[]): boolean { return e.props.filter((p) => p.name === 'EXDATE').some((p) => p.value.split(',').some((v) => { try { return stampWall(parseIcsDate(v, p.params, 'UTC').wall) === stampWall(wall); } catch { return false; } })); }
function localYear(date: Date, zone: string): number { return safeDateParts(date, zone)[0]; }
function overlapsYear(start: Date, end: Date, year: number, zone: string): boolean { return localYear(start, zone) === year || (end.valueOf() > start.valueOf() && localYear(new Date(end.valueOf() - 1), zone) === year); }
function category(title: string, description = ''): string { const h = `${title} ${description}`.toLowerCase(); return /gym|run|walk|yoga|health|exercise|doctor/.test(h) ? 'health' : /trip|travel|flight|coast|holiday/.test(h) ? 'travel' : /family|parent|child/.test(h) ? 'family' : /friend|dinner|party|social/.test(h) ? 'social' : /work|meeting|office|studio|class|paperwork/.test(h) ? 'work' : EMPTY_CATEGORY; }
function makeOccurrence(title: string, description: string | undefined, start: Date, end: Date, allDay: boolean, instanceId: string, sourceRef: SourceReference): IntakeOccurrence { return { id: instanceId, instanceId, title, description, start: start.toISOString(), end: end.toISOString(), allDay, categoryId: category(title, description), sourceRef }; }

export function parseCsvRows(text: string): { rows: string[][]; issues: IntakeIssue[] } {
  const rows: string[][] = []; const issues: IntakeIssue[] = []; let row: string[] = []; let cell = ''; let quoted = false; let line = 1; let rowLine = 1;
  for (let i = 0; i < text.length; i += 1) { const c = text[i]!;
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
    else if (c === '"') { if (quoted || cell.length === 0) quoted = !quoted; else cell += c; }
    else if (c === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && text[i + 1] === '\n') i += 1; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; line += 1; rowLine = line; }
    else { cell += c; if (c === '\n' && quoted) line += 1; }
  }
  if (quoted) issues.push({ message: `CSV row beginning at line ${rowLine} has an unclosed quoted field; the final record was skipped.`, severity: 'warning', code: 'skipped', line: rowLine });
  else if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return { rows, issues };
}
function parseCsvDate(value: string, zone: string): { date: Date; allDay: boolean } {
  const v = value.trim(); const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(v);
  if (iso) { const wall = [Number(iso[1]), Number(iso[2]), Number(iso[3]), Number(iso[4] ?? 0), Number(iso[5] ?? 0), Number(iso[6] ?? 0)]; return { date: iso[7] ? new Date(v) : wallToInstant(wall, zone), allDay: !iso[4] }; }
  const d = new Date(v); if (Number.isNaN(d.valueOf())) throw new Error(`“${v}” is not a readable date. Use YYYY-MM-DD or an ISO date and time.`); return { date: d, allDay: false };
}
function parseCsv(text: string, opts: IntakeOptions): { events: IntakeOccurrence[]; issues: IntakeIssue[]; mapping: ColumnMapping } {
  const parsed = parseCsvRows(text); const [header, ...records] = parsed.rows; if (!header) throw new Error('The CSV is empty. Add a header row and calendar entries, then try again.');
  const names = header.map((x) => x.trim().toLowerCase().replace(/\s+/g, '_')); const find = (keys: string[]) => names.findIndex((x) => keys.includes(x));
  const mapping = opts.columnMapping ?? { title: find(['title', 'summary', 'subject', 'event']), start: find(['start', 'start_date', 'start_time', 'date']), end: find(['end', 'end_date', 'end_time']), description: find(['description', 'notes']), id: find(['id', 'uid', 'event_id']) };
  if (mapping.title < 0 || mapping.start < 0) throw new Error(`The CSV has columns ${header.map((x) => `“${x}”`).join(', ')}, but no title and start mapping. Choose those columns in the mapping step.`);
  const issues = [...parsed.issues]; const events: IntakeOccurrence[] = [];
  records.forEach((cells, i) => { const rowNo = i + 2; const ref = { fileName: opts.fileName, row: rowNo }; try { const title = cells[mapping.title]?.trim(); const startText = cells[mapping.start]?.trim(); if (!title || !startText) throw new Error('title or start date is blank'); const start = parseCsvDate(startText, opts.timeZone); const endText = mapping.end === undefined ? undefined : cells[mapping.end]?.trim(); const end = endText ? parseCsvDate(endText, opts.timeZone) : { date: new Date(start.date.valueOf() + (start.allDay ? 86_400_000 : 3_600_000)), allDay: start.allDay }; if (start.date >= end.date) throw new Error('end must be after start'); if (!overlapsYear(start.date, end.date, opts.year, opts.timeZone)) { issues.push({ message: `Row ${rowNo} is outside ${opts.year}; it was excluded.`, severity: 'warning', code: 'excluded', line: rowNo, sourceRef: ref }); return; } const id = mapping.id === undefined ? `row-${rowNo}` : (cells[mapping.id]?.trim() || `row-${rowNo}`); const sourceRef = mapping.id === undefined ? ref : { ...ref, uid: id }; events.push(makeOccurrence(title, mapping.description === undefined ? undefined : cells[mapping.description]?.trim(), start.date, end.date, start.allDay, id, sourceRef)); } catch (e) { issues.push({ message: `Skipped CSV row ${rowNo}: ${e instanceof Error ? e.message : 'invalid row'}.`, severity: 'warning', code: 'skipped', line: rowNo, sourceRef: ref }); } });
  return { events, issues, mapping };
}
function noteDate(line: string): string | undefined { const match = /^\s*(?:[-*]\s*)?(\d{4}-\d{2}-\d{2})(?:\s*[:—-]\s*|\s+)(.*)$/.exec(line); return match?.[1]; }
function parseNotes(text: string, opts: IntakeOptions): JournalNote[] { const notes: JournalNote[] = []; for (const [i, line] of text.split(/\r?\n/).entries()) { const content = line.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, ''); if (!content) continue; const date = noteDate(line); if (date && Number(date.slice(0, 4)) !== opts.year) continue; notes.push({ id: `note-${i + 1}`, text: content, date }); } if (!notes.length) throw new Error(`No readable journal notes were found for ${opts.year}. Add dated lines or plain text and try again.`); return notes; }
function dedupeAndClip(events: IntakeOccurrence[], issues: IntakeIssue[], opts: IntakeOptions): IntakeOccurrence[] {
  const kept = new Map<string, IntakeOccurrence>(); const result: IntakeOccurrence[] = [];
  for (const event of events) { const start = new Date(event.start); const end = new Date(event.end); const identity = event.sourceRef.uid ? `uid:${event.sourceRef.uid}:${event.instanceId}` : `row:${event.title.trim().toLowerCase()}:${event.description?.trim().toLowerCase() ?? ''}`; const key = `${identity}|${start.toISOString()}|${end.toISOString()}`; if (kept.has(key)) { issues.push({ message: `Duplicate occurrence “${event.title}” was removed.`, severity: 'warning', code: 'duplicate', sourceRef: event.sourceRef }); continue; }
    if (!overlapsYear(start, end, opts.year, opts.timeZone)) { issues.push({ message: `Event “${event.title}” does not overlap ${opts.year}; it was excluded.`, severity: 'warning', code: 'excluded', sourceRef: event.sourceRef }); continue; }
    let clippedStart = start; let clippedEnd = end; if (localYear(start, opts.timeZone) < opts.year) clippedStart = wallToInstant([opts.year, 1, 1], opts.timeZone); if (localYear(new Date(end.valueOf() - 1), opts.timeZone) > opts.year) clippedEnd = wallToInstant([opts.year + 1, 1, 1], opts.timeZone);
    const normalized = { ...event, start: clippedStart.toISOString(), end: clippedEnd.toISOString() }; kept.set(key, normalized); result.push(normalized);
  }
  return result.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}
export function createIntakePreview(text: string, options: IntakeOptions): IntakePreview {
  if (!Number.isInteger(options.year) || options.year < 1900 || options.year > 2200) throw new Error('Choose a year from 1900 through 2200.');
  try { new Intl.DateTimeFormat('en', { timeZone: options.timeZone }); } catch { throw new Error(`“${options.timeZone}” is not a recognized time zone. Choose a city time zone such as Europe/London or UTC.`); }
  if (!text.trim()) throw new Error(`“${options.fileName}” is empty. Export calendar entries or add journal text, then try again.`);
  const source = options.source ?? (options.fileName.toLowerCase().endsWith('.ics') ? 'ics' : options.fileName.toLowerCase().endsWith('.csv') ? 'csv' : options.fileName.toLowerCase().endsWith('.md') ? 'md' : 'txt');
  if (source === 'txt' || source === 'md') { const notes = parseNotes(text, options); return { datasetId: `intake-${Date.now()}`, year: options.year, timeZone: options.timeZone, source, fileName: options.fileName, occurrences: [], notes, issues: [], reconciliation: { retained: 0, duplicates: 0, excluded: 0, skipped: 0 } }; }
  const parsed: { events: IntakeOccurrence[]; issues: IntakeIssue[]; mapping?: ColumnMapping } = source === 'ics' ? parseIcs(text, options) : parseCsv(text, options); const occurrences = dedupeAndClip(parsed.events, parsed.issues, options); const notes: JournalNote[] = [];
  if (!occurrences.length) { const excluded = parsed.issues.filter((i) => i.code === 'excluded').length; const skipped = parsed.issues.filter((i) => i.code === 'skipped').length; throw new Error(excluded ? `No events from ${options.year} were retained. ${excluded} entries were outside the selected year or cancelled; choose another year or export.` : skipped ? `No usable events were retained. ${skipped} record(s) were skipped; check the file's titles, dates, and quoting.` : `No events from ${options.year} were found. Choose another year or export.`); }
  const dates = occurrences.flatMap((x) => [x.start, x.end]).sort(); const issues = parsed.issues; const reconciliation = { retained: occurrences.length, duplicates: issues.filter((i) => i.code === 'duplicate').length, excluded: issues.filter((i) => i.code === 'excluded').length, skipped: issues.filter((i) => i.code === 'skipped').length, rangeStart: dates[0], rangeEnd: dates.at(-1) };
  return { datasetId: `intake-${Date.now()}`, year: options.year, timeZone: options.timeZone, source, fileName: options.fileName, occurrences, notes, issues, rangeStart: dates[0], rangeEnd: dates.at(-1), reconciliation, ...(parsed.mapping ? { columnMapping: parsed.mapping } : {}) };
}
export async function previewFile(file: File, year: number, timeZone: string, columnMapping?: ColumnMapping): Promise<IntakePreview> {
  if (file.size > MAX_FILE_BYTES) throw new Error('This file is larger than 12 MB. Please choose a smaller calendar or journal export.');
  let text: string; try { text = await file.text(); } catch { throw new Error(`Could not read “${file.name}”. Check the file is available and readable, then select it again.`); }
  return createIntakePreview(text, { year, timeZone, fileName: file.name, columnMapping });
}
