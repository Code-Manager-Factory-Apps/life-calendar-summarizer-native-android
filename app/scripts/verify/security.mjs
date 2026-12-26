import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const sourceRoots = ['src', 'public'];
const files = [];
async function walk(dir) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (/\.(?:[cm]?[jt]sx?|html|css)$/.test(entry.name)) files.push(path);
  }
}
for (const dir of sourceRoots) await walk(dir);

const rules = [
  ['dynamic code evaluation', /\beval\s*\(/],
  ['Function constructor', /\bnew\s+Function\s*\(/],
  ['raw HTML injection', /\.innerHTML\s*=/],
  ['remote script URL', /<script\b[^>]*\bsrc\s*=\s*["']https?:/i],
  ['embedded credential-like assignment', /\b(?:api[_-]?key|client[_-]?secret|password|token)\s*[:=]\s*["'][^"']{12,}["']/i],
];
const findings = [];
for (const file of files) {
  const contents = await readFile(join(root, file), 'utf8');
  for (const [label, pattern] of rules) if (pattern.test(contents)) findings.push(`${file}: ${label}`);
}
if (findings.length) {
  console.error('Static security check failed:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exitCode = 1;
} else {
  console.log(`Static security scan passed (${files.length} source files checked).`);
  console.log('Scope: common unsafe patterns, remote script tags, and credential-like literals. This is not a SAST or platform security audit.');
}
