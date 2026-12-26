import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
try { await stat(dist); } catch { console.error(`Build directory not found: ${dist}. Run npm run build first.`); process.exit(2); }
const files = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path); else files.push(path);
  }
}
await walk(dist);
const html = await readFile(join(dist, 'index.html'), 'utf8');
const serviceWorker = await readFile(join(dist, 'sw.js'), 'utf8');
const failures = [];
if (!files.some((file) => file.endsWith('.js'))) failures.push('No bundled JavaScript found.');
if (!html.includes('./assets/')) failures.push('HTML does not reference relative bundled assets.');
if (!/navigator\.serviceWorker\.register\('\.\/sw\.js'\)/.test(await readFile(resolve('src/main.ts'), 'utf8'))) failures.push('Production service worker registration not found.');
if (!/\.(ics\|csv\|txt\|md)/.test(serviceWorker)) failures.push('Service worker does not explicitly exclude imported user files.');
if (/https?:\/\//i.test(html)) failures.push('Built HTML includes an absolute HTTP(S) URL; inspect for online runtime dependency.');
if (failures.length) {
  console.error('Offline build check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Offline bundle check passed (${files.length} files in ${dist}).`);
  console.log('This checks static bundle shape only. Verify a real disconnected launch with the Playwright production-preview scenario on each target.');
}
