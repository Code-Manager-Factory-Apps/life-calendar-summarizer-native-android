import { samplePreview, sampleReport } from '../../src/contracts/sample';
import { renderReport } from '../../src/report';

const report = structuredClone(sampleReport);
report.categoryTotals[0].label = 'Health, movement, and everyday wellbeing';
report.categoryTotals[0].hours = 0;
report.revision += 1;

const target = document.querySelector<HTMLElement>('#report');
if (target) target.append(renderReport(report, samplePreview.occurrences));
document.querySelector('#large')?.addEventListener('click', () => target?.classList.toggle('test-large'));
document.querySelector('#normal')?.addEventListener('click', () => target?.classList.remove('test-large'));
