export type SourceKind = 'ics' | 'csv' | 'sample';
export type Route = 'intake' | 'review' | 'report' | 'share';
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface Occurrence {
  id: string;
  title: string;
  description?: string;
  start: string;
  end: string;
  allDay: boolean;
  categoryId: string;
}

export interface ImportPreview {
  datasetId: string;
  year: number;
  timeZone: string;
  source: SourceKind;
  fileName?: string;
  occurrences: readonly Occurrence[];
  notes: readonly JournalNote[];
  issues: readonly ImportIssue[];
  rangeStart?: string;
  rangeEnd?: string;
}

export interface JournalNote {
  id: string;
  text: string;
  date?: string;
}

export interface ImportIssue {
  message: string;
  line?: number;
  severity: 'warning' | 'error';
}

export interface CategoryTotal {
  categoryId: string;
  label: string;
  hours: number;
  color: string;
}

export interface MonthTotal {
  month: string;
  hours: number;
}

export interface ReportRevision {
  datasetId: string;
  revision: number;
  year: number;
  totalHours: number;
  eventCount: number;
  categoryTotals: readonly CategoryTotal[];
  monthTotals: readonly MonthTotal[];
  busiestMonth?: string;
  recurringTitle?: string;
  recurringCount?: number;
  highlights: readonly Highlight[];
  reflection: string;
  personalNote: string;
}

export interface Highlight {
  id: string;
  text: string;
  pinned: boolean;
  evidenceIds: readonly string[];
}

export interface ReportEdits {
  pinnedHighlightIds: readonly string[];
  personalNote: string;
  categoryLabels: Readonly<Record<string, string>>;
}

export interface ImportService {
  preview(file: File, year: number, timeZone: string): Promise<ImportPreview>;
}

export interface ReportService {
  build(preview: ImportPreview, edits: ReportEdits): Promise<ReportRevision>;
  updateCategory(preview: ImportPreview, occurrenceId: string, categoryId: string): Promise<ImportPreview>;
}

export interface ExportService {
  exportPdf(report: ReportRevision, preview: ImportPreview): Promise<void>;
}

export interface ShareService {
  share(report: ReportRevision, preview: ImportPreview): Promise<void>;
}

export interface AppServices {
  importer: ImportService;
  reports: ReportService;
  exporter: ExportService;
  sharing: ShareService;
}

export interface AppState {
  route: Route;
  loadStatus: LoadStatus;
  error?: string;
  preview: ImportPreview;
  report: ReportRevision;
  edits: ReportEdits;
  busyAction?: 'export' | 'share';
}
