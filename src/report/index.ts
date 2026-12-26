import type { Occurrence, ReportRevision } from '../contracts';
import './report.css';

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function hours(event: Occurrence): number {
  if (event.allDay) return 0;
  const value = (Date.parse(event.end) - Date.parse(event.start)) / 3_600_000;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function monthIndex(value: string): number {
  const exact = monthNames.findIndex((month) => month.toLowerCase() === value.slice(0, 3).toLowerCase());
  return exact >= 0 ? exact : -1;
}

function monthValues(report: ReportRevision): number[] {
  const result = Array<number>(12).fill(0);
  for (const item of report.monthTotals) {
    const index = monthIndex(item.month);
    if (index >= 0) result[index] = item.hours;
  }
  return result;
}

function chartSection(title: string, description: string, chartName: string): HTMLElement {
  const section = node('section', undefined, 'report-panel report-chart-panel');
  section.append(node('h2', title));
  const visual = node('div', undefined, 'report-chart-visual');
  visual.setAttribute('role', 'img');
  visual.setAttribute('aria-label', chartName);
  section.append(visual, node('p', description, 'report-chart-description'));
  return section;
}

/** Render an immutable report revision. Chart visuals always have adjacent text values. */
export function renderReport(report: ReportRevision, occurrences: readonly Occurrence[]): HTMLElement {
  const root = node('article', undefined, 'year-report');
  root.dataset.revision = String(report.revision);
  const title = node('h1', `A little more of ${report.year}`);
  root.append(node('p', 'YEAR IN REVIEW', 'report-eyebrow'), title,
    node('p', `${report.eventCount} entries · ${report.totalHours} logged hours`, 'report-lead'));

  const monthly = monthValues(report);
  const chartGrid = node('div', undefined, 'report-charts');

  const monthPanel = chartSection('Month by month', 'Logged event-hours in each month.',
    `Monthly logged event-hours: ${monthNames.map((name, i) => `${name} ${monthly[i]}`).join(', ')}.`);
  const monthVisual = monthPanel.querySelector<HTMLElement>('.report-chart-visual')!;
  monthVisual.classList.add('report-month-bars');
  const maxMonth = Math.max(0, ...monthly);
  monthly.forEach((value, index) => {
    const column = node('div', undefined, 'report-month-column');
    const barArea = node('div', undefined, 'report-month-bar-area');
    const bar = node('span', undefined, 'report-month-bar');
    bar.style.height = `${maxMonth > 0 ? Math.max(value > 0 ? 2 : 0, (value / maxMonth) * 100) : 0}%`;
    if (value === 0) bar.classList.add('is-zero');
    barArea.append(bar);
    column.append(barArea, node('span', monthNames[index], 'report-month-label'));
    monthVisual.append(column);
  });
  const monthText = node('ul', undefined, 'report-values report-month-values');
  monthly.forEach((value, index) => monthText.append(node('li', `${monthNames[index]}: ${value} hours`)));
  monthPanel.append(monthText);

  const categoriesPanel = chartSection('Category shares', 'Hours logged in each category.',
    `Category shares: ${report.categoryTotals.map((item) => `${item.label}, ${item.hours} hours`).join('; ') || 'No category hours.'}`);
  const categoryVisual = categoriesPanel.querySelector<HTMLElement>('.report-chart-visual')!;
  categoryVisual.classList.add('report-category-bars');
  const categoryValues = node('ul', undefined, 'report-values report-category-values');
  const maxCategory = Math.max(0, ...report.categoryTotals.map((item) => item.hours));
  for (const category of report.categoryTotals) {
    const row = node('li', undefined, 'report-category-row');
    const label = node('span', category.label, 'report-category-label');
    const track = node('span', undefined, 'report-category-track');
    const fill = node('span', undefined, 'report-category-fill');
    fill.style.width = `${maxCategory > 0 ? Math.max(category.hours > 0 ? 1 : 0, category.hours / maxCategory * 100) : 0}%`;
    fill.style.backgroundColor = category.color;
    track.append(fill);
    row.append(label, track, node('strong', `${category.hours} h`, 'report-category-hours'));
    categoryVisual.append(row);
    categoryValues.append(node('li', `${category.label}: ${category.hours} hours`));
  }
  if (!report.categoryTotals.length) categoryVisual.append(node('p', 'No category hours recorded.'));
  categoriesPanel.append(categoryValues);

  const weekdayHours = Array<number>(7).fill(0);
  for (const event of occurrences) {
    const date = new Date(event.start);
    const duration = hours(event);
    if (!Number.isFinite(date.getTime()) || duration <= 0) continue;
    weekdayHours[(date.getDay() + 6) % 7] += duration;
  }
  const weekdayPanel = chartSection('Activity by weekday', 'Timed event-hours by the weekday they start.',
    `Weekday logged event-hours: ${weekdays.map((day, i) => `${day} ${weekdayHours[i]}`).join(', ')}.`);
  const weekdayVisual = weekdayPanel.querySelector<HTMLElement>('.report-chart-visual')!;
  weekdayVisual.classList.add('report-weekday-bars');
  const weekdayMax = Math.max(0, ...weekdayHours);
  const weekdayValues = node('ul', undefined, 'report-values report-weekday-values');
  weekdays.forEach((day, index) => {
    const row = node('div', undefined, 'report-weekday-row');
    const bar = node('span', undefined, 'report-weekday-bar');
    bar.style.width = `${weekdayMax > 0 ? Math.max(weekdayHours[index] > 0 ? 1 : 0, weekdayHours[index] / weekdayMax * 100) : 0}%`;
    row.append(node('span', day, 'report-weekday-label'), node('span', undefined, 'report-weekday-track'), bar, node('strong', `${weekdayHours[index]} h`));
    weekdayVisual.append(row);
    weekdayValues.append(node('li', `${day}: ${weekdayHours[index]} hours`));
  });
  weekdayPanel.append(weekdayValues);
  chartGrid.append(monthPanel, categoriesPanel, weekdayPanel);
  root.append(chartGrid);

  const story = node('section', undefined, 'report-panel report-story');
  story.append(node('h2', 'Story slots'));
  const highlights = node('ol', undefined, 'report-highlights');
  for (const highlight of report.highlights) {
    const item = node('li');
    item.append(node('p', highlight.text));
    if (highlight.pinned) item.append(node('span', 'Pinned highlight', 'report-pinned'));
    highlights.append(item);
  }
  story.append(highlights, node('h3', 'A question to carry forward'), node('p', report.reflection || 'No reflection question was added.', 'report-reflection'));
  if (report.personalNote) story.append(node('h3', 'Personal note'), node('p', report.personalNote));
  root.append(story);

  const repeats = new Map<string, number>();
  occurrences.forEach((event) => repeats.set(event.title.trim(), (repeats.get(event.title.trim()) ?? 0) + 1));
  const repeatList = [...repeats].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]);
  const details = node('section', undefined, 'report-panel report-details');
  details.append(node('h2', 'Evidence and details'));
  if (report.recurringTitle && report.recurringCount) {
    details.append(node('p', `${report.recurringTitle}: ${report.recurringCount} occurrences`, 'report-repeat-summary'));
  }
  if (repeatList.length) {
    const list = node('ul', undefined, 'report-repeat-list');
    repeatList.forEach(([name, count]) => list.append(node('li', `${name}: ${count} occurrences`)));
    details.append(node('h3', 'Repeated events'), list);
  }
  const gaps = monthly.flatMap((value, index) => value === 0 ? [monthNames[index]] : []);
  details.append(node('h3', 'Months with no timed entries'));
  details.append(node('p', gaps.length ? gaps.join(', ') : 'None', 'report-gaps'));
  const table = node('table', undefined, 'report-evidence-table');
  const caption = node('caption', 'Calendar evidence for this report revision');
  const head = node('thead');
  const headerRow = node('tr');
  ['Date', 'Event', 'Category', 'Hours'].forEach((value) => headerRow.append(node('th', value)));
  head.append(headerRow);
  const body = node('tbody');
  const categoryLabels = new Map(report.categoryTotals.map((category) => [category.categoryId, category.label]));
  for (const event of [...occurrences].sort((a, b) => a.start.localeCompare(b.start))) {
    const row = node('tr');
    const date = node('time', Number.isFinite(Date.parse(event.start)) ? new Date(event.start).toLocaleDateString() : 'Date unavailable');
    if (Number.isFinite(Date.parse(event.start))) date.dateTime = event.start;
    const dateCell = node('td'); dateCell.append(date);
    row.append(dateCell, node('td', event.title), node('td', categoryLabels.get(event.categoryId) ?? 'Uncategorized'), node('td', String(hours(event))));
    body.append(row);
  }
  table.append(caption, head, body);
  details.append(table);
  root.append(details);
  return root;
}
