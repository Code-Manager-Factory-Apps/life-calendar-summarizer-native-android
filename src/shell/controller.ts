import type { AppServices, AppState, ReportEdits, Route } from '../contracts';
import { samplePreview, sampleReport } from '../contracts/sample';

const emptyEdits: ReportEdits = { pinnedHighlightIds: [], personalNote: '', categoryLabels: {} };

export class AppController {
  private state: AppState = { route: 'intake', loadStatus: 'ready', preview: samplePreview, report: sampleReport, edits: emptyEdits };

  constructor(private readonly root: HTMLElement, private readonly services: AppServices) {
    this.render();
  }

  navigate(route: Route): void { this.state.route = route; this.state.error = undefined; this.render(); }

  async loadFile(file?: File): Promise<void> {
    if (!file) return;
    const previous = this.state;
    this.state = { ...previous, loadStatus: 'loading', error: undefined };
    this.render();
    try {
      const yearInput = this.root.querySelector<HTMLInputElement>('#year');
      const year = Number(yearInput?.value || new Date().getFullYear());
      const candidate = await this.services.importer.preview(file, year, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
      const report = await this.services.reports.build(candidate, previous.edits);
      this.state = { ...previous, preview: candidate, report, route: 'review', loadStatus: 'ready', error: undefined };
    } catch (error) {
      this.state = { ...previous, loadStatus: 'error', error: error instanceof Error ? error.message : 'The calendar could not be loaded. Please try again.' };
    }
    this.render();
  }

  async loadSample(): Promise<void> {
    this.state = { ...this.state, route: 'report', preview: samplePreview, report: sampleReport, loadStatus: 'ready', error: undefined };
    this.render();
  }

  async setCategory(occurrenceId: string, categoryId: string): Promise<void> {
    try {
      const candidate = await this.services.reports.updateCategory(this.state.preview, occurrenceId, categoryId);
      const report = await this.services.reports.build(candidate, this.state.edits);
      this.state = { ...this.state, preview: candidate, report, error: undefined };
    } catch (error) { this.state.error = error instanceof Error ? error.message : 'That category could not be saved.'; }
    this.render();
  }

  async togglePin(id: string): Promise<void> {
    const pins = new Set(this.state.edits.pinnedHighlightIds);
    if (pins.has(id)) pins.delete(id); else pins.add(id);
    this.state.edits = { ...this.state.edits, pinnedHighlightIds: [...pins] };
    await this.rebuild();
  }

  async saveNote(note: string): Promise<void> {
    this.state.edits = { ...this.state.edits, personalNote: note };
    await this.rebuild();
  }

  private async rebuild(): Promise<void> {
    try { this.state.report = await this.services.reports.build(this.state.preview, this.state.edits); this.state.error = undefined; }
    catch (error) { this.state.error = error instanceof Error ? error.message : 'The report could not be updated.'; }
    this.render();
  }

  async action(kind: 'export' | 'share'): Promise<void> {
    if (kind === 'export') { this.state.route = 'report'; this.render(); }
    this.state.busyAction = kind; this.state.error = undefined; this.render();
    try {
      if (kind === 'export') await this.services.exporter.exportPdf(this.state.report, this.state.preview);
      else await this.services.sharing.share(this.state.report, this.state.preview);
    } catch (error) { this.state.error = error instanceof Error ? error.message : `Could not ${kind} this report. Please try again.`; }
    this.state.busyAction = undefined; this.render();
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
    const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item;
  }

  private button(label: string, action: () => void, className = 'button'): HTMLButtonElement {
    const button = this.el('button', label, className); button.type = 'button'; button.addEventListener('click', action); return button;
  }

  private render(): void {
    const { state } = this;
    const app = this.el('div', undefined, 'app-frame');
    const header = this.el('header', undefined, 'topbar');
    const brand = this.el('a', undefined, 'brand'); brand.href = '#intake';
    brand.append(this.el('span', '↗', 'brand-mark'), this.el('span', 'Year, in view', 'brand-name'));
    brand.addEventListener('click', (event) => { event.preventDefault(); this.navigate('intake'); });
    header.append(brand, this.el('span', 'PRIVATE BY DESIGN', 'privacy-chip'));
    const nav = this.el('nav', undefined, 'nav'); nav.setAttribute('aria-label', 'Main navigation');
    const routes: [Route, string][] = [['intake', 'Get started'], ['review', 'Review'], ['report', 'Your year'], ['share', 'Export & share']];
    for (const [route, label] of routes) {
      const item = this.button(label, () => this.navigate(route), `nav-item${state.route === route ? ' active' : ''}`);
      item.setAttribute('aria-current', state.route === route ? 'page' : 'false'); nav.append(item);
    }
    header.append(nav); app.append(header);

    const layout = this.el('div', undefined, 'layout');
    const rail = this.el('aside', undefined, 'side-rail'); rail.append(this.el('span', 'YOUR YEAR', 'eyebrow'));
    rail.append(this.el('strong', String(state.report.year), 'rail-year'));
    rail.append(this.el('span', state.preview.source === 'sample' ? 'Original sample' : state.preview.fileName ?? 'Imported calendar', 'rail-source'));
    const steps = this.el('div', undefined, 'rail-steps');
    for (const [i, label] of ['Choose data', 'Review entries', 'Read your year'].entries()) {
      const row = this.el('div', undefined, `rail-step${(i === 0 && state.route === 'intake') || (i === 1 && state.route === 'review') || (i === 2 && state.route === 'report') ? ' current' : ''}`);
      row.append(this.el('span', `0${i + 1}`, 'step-number'), this.el('span', label)); steps.append(row);
    }
    rail.append(steps, this.el('p', 'Only the calendar and notes you load are read. No account connection or live sync.', 'rail-note'));
    const main = this.el('main', undefined, 'content');
    if (state.error) { const alert = this.el('div', undefined, 'alert'); alert.setAttribute('role', 'alert'); alert.append(this.el('span', state.error), this.button('Try again', () => this.render(), 'text-button')); main.append(alert); }
    if (state.loadStatus === 'loading') { main.append(this.el('div', 'Reading your calendar…', 'loading')); }
    else if (state.route === 'intake') this.renderIntake(main);
    else if (state.route === 'review') this.renderReview(main);
    else if (state.route === 'share') this.renderShare(main);
    else this.renderReport(main);
    layout.append(rail, main); app.append(layout);
    const footer = this.el('footer', undefined, 'footer'); footer.append(this.el('span', 'Works offline · Your data stays on this device', 'footer-copy'), this.el('span', 'ICS · CSV · TXT · MD', 'footer-types')); app.append(footer);
    this.root.replaceChildren(app);
  }

  private renderIntake(main: HTMLElement): void {
    const section = this.el('section', undefined, 'intro'); section.append(this.el('span', 'A YEAR, AT A GLANCE', 'eyebrow'));
    section.append(this.el('h1', 'What did your year make room for?'));
    section.append(this.el('p', 'Turn the calendar and notes you already keep into a thoughtful, evidence based year in review.', 'lead'));
    const cards = this.el('div', undefined, 'choice-grid');
    const sample = this.el('article', undefined, 'choice-card sample-card'); sample.append(this.el('span', 'READY TO EXPLORE', 'eyebrow'), this.el('h2', 'Try the sample year'), this.el('p', 'An original 2025 calendar with gym Mondays, monthly moments and a long day on the coast.'), this.button('Open sample report', () => { void this.loadSample(); }, 'button primary'));
    const importCard = this.el('article', undefined, 'choice-card'); importCard.append(this.el('span', 'YOUR OWN CALENDAR', 'eyebrow'), this.el('h2', 'Import a calendar'));
    importCard.append(this.el('p', 'Choose an ICS or CSV export. Your original stays on your device.'), this.el('label', 'Year to review', 'field-label'));
    const year = this.el('input'); year.id = 'year'; year.type = 'number'; year.value = String(new Date().getFullYear() - 1); year.min = '1900'; year.max = '2200'; year.className = 'year-input'; importCard.append(year);
    const file = this.el('input'); file.type = 'file'; file.accept = '.ics,.csv,text/calendar,text/csv'; file.className = 'visually-hidden'; file.id = 'calendar-file';
    const pick = this.button('Choose calendar file', () => file.click(), 'button primary'); file.addEventListener('change', () => { void this.loadFile(file.files?.[0]); });
    importCard.append(file, pick, this.el('p', 'ICS and CSV exports · up to 12 MB', 'helper'));
    cards.append(sample, importCard); section.append(cards);
    const limits = this.el('aside', undefined, 'limits'); limits.append(this.el('span', 'A clear boundary', 'eyebrow'), this.el('p', 'Categories are keyword based guesses you can correct. Missing dates mean no logged events. Nothing is uploaded.')); section.append(limits);
    main.append(section);
  }

  private renderReview(main: HTMLElement): void {
    main.append(this.el('span', 'CHECK WHAT CAME THROUGH', 'eyebrow'), this.el('h1', 'Review your calendar'));
    const summary = this.el('div', undefined, 'summary-strip'); summary.append(this.metric('Entries', String(this.state.preview.occurrences.length)), this.metric('Year', String(this.state.preview.year)), this.metric('Date range', `${this.state.preview.rangeStart?.slice(0, 10) ?? '—'} to ${this.state.preview.rangeEnd?.slice(0, 10) ?? '—'}`)); main.append(summary);
    const list = this.el('div', undefined, 'event-list');
    for (const event of this.state.preview.occurrences) {
      const row = this.el('article', undefined, 'event-row'); row.append(this.el('div', event.title, 'event-title'), this.el('time', new Date(event.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), 'event-date'));
      const select = this.el('select'); select.setAttribute('aria-label', `Category for ${event.title}`);
      for (const [id, label] of [['health', 'Health & exercise'], ['work', 'Work'], ['family', 'Family'], ['travel', 'Travel'], ['social', 'Social'], ['other', 'Other']]) { const option = this.el('option', label); option.value = id; option.selected = event.categoryId === id; select.append(option); }
      select.addEventListener('change', () => { void this.setCategory(event.id, select.value); }); row.append(select); list.append(row);
    }
    main.append(list, this.button('Continue to your year', () => this.navigate('report'), 'button primary'));
  }

  private metric(label: string, value: string): HTMLElement { const box = this.el('div', undefined, 'metric'); box.append(this.el('span', label, 'metric-label'), this.el('strong', value)); return box; }

  private renderReport(main: HTMLElement): void {
    const report = this.state.report;
    main.append(this.el('div', 'YOUR YEAR, IN VIEW', 'eyebrow'), this.el('h1', `A little more of ${report.year}`), this.el('p', `${report.eventCount} entries · ${report.totalHours} logged hours · ${this.state.preview.source === 'sample' ? 'Original sample data' : 'From your calendar export'}`, 'lead'));
    const stats = this.el('div', undefined, 'summary-strip'); stats.append(this.metric('Logged hours', String(report.totalHours)), this.metric('Busiest month', report.busiestMonth ?? 'No timed activity'), this.metric('Most repeated', report.recurringCount ? `${report.recurringTitle} · ${report.recurringCount}×` : 'No repeats yet')); main.append(stats);
    const charts = this.el('div', undefined, 'chart-grid');
    const monthPanel = this.el('section', undefined, 'panel'); monthPanel.append(this.el('h2', 'The year, month by month')); const bars = this.el('div', undefined, 'bar-chart'); const max = Math.max(1, ...report.monthTotals.map((m) => m.hours));
    for (const month of report.monthTotals) { const col = this.el('div', undefined, 'bar-column'); const bar = this.el('div', undefined, 'bar-track'); const fill = this.el('div', undefined, 'bar-fill'); fill.style.height = `${Math.max(3, month.hours / max * 100)}%`; fill.title = `${month.hours} hours`; bar.append(fill); col.append(bar, this.el('span', month.month, 'bar-label')); bars.append(col); } monthPanel.append(bars);
    const cats = this.el('section', undefined, 'panel'); cats.append(this.el('h2', 'Where time went')); const catList = this.el('ul', undefined, 'category-list');
    for (const category of report.categoryTotals) { const row = this.el('li'); const dot = this.el('span', undefined, 'category-dot'); dot.style.backgroundColor = category.color; row.append(dot, this.el('span', category.label), this.el('strong', `${category.hours}h`)); catList.append(row); } cats.append(catList); charts.append(monthPanel, cats); main.append(charts);
    const story = this.el('section', undefined, 'panel story'); story.append(this.el('h2', 'A few things that stood out'));
    for (const item of report.highlights) { const row = this.el('div', undefined, 'highlight'); row.append(this.el('p', item.text), this.button(item.pinned ? 'Pinned' : 'Pin', () => { void this.togglePin(item.id); }, 'pin-button')); story.append(row); }
    story.append(this.el('h3', 'A note for yourself'), this.el('p', report.reflection, 'reflection')); const note = this.el('textarea'); note.value = this.state.edits.personalNote; note.placeholder = 'Add a thought you want to keep…'; note.setAttribute('aria-label', 'Personal note'); note.addEventListener('change', () => { void this.saveNote(note.value); }); story.append(note); main.append(story);
    main.append(this.button('Review entries', () => this.navigate('review'), 'button secondary'), this.button('Export or share', () => this.navigate('share'), 'button primary'));
  }

  private renderShare(main: HTMLElement): void {
    main.append(this.el('span', 'TAKE IT WITH YOU', 'eyebrow'), this.el('h1', 'Keep the story close'), this.el('p', 'Preview what leaves your device, then choose a format.', 'lead'));
    const card = this.el('section', undefined, 'choice-card share-card'); card.append(this.el('span', 'REPORT PREVIEW', 'eyebrow'), this.el('h2', `${this.state.report.year} · ${this.state.report.eventCount} entries`), this.el('p', `${this.state.report.totalHours} logged hours. ${this.state.report.highlights.length} evidence based highlights. ${this.state.edits.personalNote ? 'Includes your personal note.' : ''}`));
    card.append(this.button(this.state.busyAction === 'export' ? 'Preparing print view…' : 'Export printable PDF', () => { void this.action('export'); }, 'button primary'));
    card.append(this.button(this.state.busyAction === 'share' ? 'Opening share sheet…' : 'Share report summary', () => { void this.action('share'); }, 'button secondary'));
    card.append(this.el('p', 'PDF export opens your device print dialog. Share uses the device share sheet when available.', 'helper')); main.append(card);
  }
}
