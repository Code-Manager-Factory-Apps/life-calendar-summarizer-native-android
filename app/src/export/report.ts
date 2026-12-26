import type { ImportPreview, ReportRevision } from '../contracts';

const fontUrl = new URL('./fonts/Lato-Regular.ttf', import.meta.url);

async function fontData(): Promise<string> {
  const response = await fetch(fontUrl);
  if (!response.ok) throw new Error('The printable font could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

function wrap(text: string, limit = 74): string[] {
  const result: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      if (line && `${line} ${word}`.length > limit) { result.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    result.push(line);
  }
  return result;
}

export async function buildPrintableReport(report: ReportRevision, preview: ImportPreview): Promise<Blob> {
  const font = await fontData();
  const categories = report.categoryTotals.map((item) => `<li><i style="background:${escapeHtml(item.color)}"></i><span>${escapeHtml(item.label)}</span><b>${item.hours.toFixed(1)} h</b></li>`).join('');
  const months = report.monthTotals.map((item) => `<div class="month"><div class="bar" style="height:${Math.max(2, (item.hours / Math.max(1, ...report.monthTotals.map((m) => m.hours)) * 100)).toFixed(1)}%"></div><small>${escapeHtml(item.month)}</small><span>${item.hours.toFixed(1)} h</span></div>`).join('');
  const highlights = report.highlights.map((item) => `<li>${escapeHtml(item.text)}${item.pinned ? ' <b>· pinned</b>' : ''}</li>`).join('');
  const note = report.personalNote.trim() ? `<section><h2>Your note</h2><p>${escapeHtml(report.personalNote).replace(/\r?\n/g, '<br>')}</p></section>` : '';
  const sample = preview.source === 'sample' ? '<p class="sample">Original sample data · not a personal calendar</p>' : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${report.year} · Year, in view</title><style>
@font-face{font-family:Lato;src:url(data:font/ttf;base64,${font}) format('truetype');font-weight:400;font-display:swap}*{box-sizing:border-box}body{margin:0;background:#eeeae2;color:#292d2a;font:14px Lato,Arial,sans-serif}.page{width:min(100%,210mm);min-height:297mm;margin:20px auto;padding:18mm 19mm;background:#fffdf8;box-shadow:0 6px 28px #25251b20}.eyebrow{font-size:10px;letter-spacing:.18em;color:#336d67;font-weight:bold}h1{font-size:34px;line-height:1.1;margin:10px 0}p{line-height:1.55}.sample{font-size:11px;color:#777}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:22px 0}.stat{padding:12px;border:1px solid #dedbd2;border-radius:8px}.stat b,.stat span{display:block}.stat span{font-size:10px;color:#6b6d67}.stat b{font-size:18px;margin-top:5px}.grid{display:grid;grid-template-columns:1.25fr 1fr;gap:22px}h2{font-size:17px;margin:24px 0 10px}.bars{height:110px;display:flex;align-items:end;gap:5px;border-bottom:1px solid #d5d1c7}.month{height:100%;flex:1;display:flex;flex-direction:column;justify-content:end;align-items:center;gap:3px;min-width:0}.bar{width:75%;background:#336d67;border-radius:3px 3px 0 0}.month small{font-size:8px}.month span{font-size:7px;color:#777}.cats,.highlights{margin:0;padding:0;list-style:none}.cats li{display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid #e8e5de}.cats i{width:9px;height:9px;border-radius:50%}.cats span{flex:1}.cats b{font-size:12px}.highlights li{padding:7px 0 7px 16px;position:relative;line-height:1.4}.highlights li:before{content:'•';position:absolute;left:2px;color:#b95236}.reflection{background:#f2eee5;padding:12px;border-radius:6px}.provenance{border-top:1px solid #dedbd2;margin-top:24px;padding-top:10px;font-size:9px;color:#6b6d67}.toolbar{position:fixed;top:14px;right:14px;display:flex;gap:8px}.toolbar button{font:inherit;padding:10px 14px;border:0;border-radius:5px;background:#336d67;color:white;cursor:pointer}@page{size:A4;margin:0}@media print{body{background:white}.page{width:auto;min-height:0;margin:0;box-shadow:none;padding:15mm 17mm}.toolbar{display:none}.page section,.stats,.grid{break-inside:avoid}}@media(max-width:650px){.page{margin:0;padding:24px 20px;min-height:100vh}.grid{grid-template-columns:1fr}.toolbar{position:static;padding:10px}.toolbar button{flex:1}}
</style></head><body><div class="toolbar"><button onclick="window.print()">Print / save PDF</button><button onclick="downloadReport()">Save report</button></div><article class="page"><span class="eyebrow">YOUR YEAR, IN VIEW</span><h1>A little more of ${report.year}</h1>${sample}<p>${report.eventCount} entries · ${report.totalHours.toFixed(1)} logged hours</p><div class="stats"><div class="stat"><span>LOGGED HOURS</span><b>${report.totalHours.toFixed(1)}</b></div><div class="stat"><span>BUSIEST MONTH</span><b>${escapeHtml(report.busiestMonth ?? '—')}</b></div><div class="stat"><span>MOST REPEATED</span><b>${report.recurringTitle ? `${escapeHtml(report.recurringTitle)} · ${report.recurringCount}×` : '—'}</b></div></div><div class="grid"><section><h2>Month by month</h2><div class="bars">${months}</div><h2>Where time went</h2><ul class="cats">${categories}</ul></section><section><h2>Highlights</h2><ul class="highlights">${highlights}</ul><h2>A question to carry forward</h2><p class="reflection">${escapeHtml(report.reflection)}</p>${note}</section></div><p class="provenance">Made on this device from ${escapeHtml(preview.source === 'sample' ? 'the original sample year' : preview.fileName ?? 'your calendar export')}. Only the calendar and notes you load are read. Nothing is uploaded.</p></article><script>function downloadReport(){const blob=new Blob([document.documentElement.outerHTML],{type:'text/html;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='year-in-view-${report.year}.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}</script></body></html>`;
  return new Blob([html], { type: 'text/html;charset=utf-8' });
}

export function textSummary(report: ReportRevision, preview: ImportPreview): string {
  const lines = [`${report.year} · Year, in view`, `${report.eventCount} entries · ${report.totalHours.toFixed(1)} logged hours`, ...report.highlights.map((item) => `• ${item.text}`), ...wrap(report.personalNote).filter(Boolean)];
  if (preview.source === 'sample') lines.push('Original sample data');
  return lines.join('\n');
}
