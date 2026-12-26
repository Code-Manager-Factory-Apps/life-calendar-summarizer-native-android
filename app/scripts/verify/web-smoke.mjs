import { createHash } from 'node:crypto';

const base = process.argv[2];
if (!base) { console.error('Usage: node scripts/verify/web-smoke.mjs https://standalone-app.example'); process.exit(2); }
const url = new URL(base);
if (url.protocol !== 'https:') { console.error('Standalone public web checks require HTTPS.'); process.exit(2); }
const response = await fetch(url, { redirect: 'follow' });
const html = await response.text();
const digest = createHash('sha256').update(html).digest('hex');
console.log(JSON.stringify({ checkedUrl: response.url, status: response.status, htmlSha256: digest, titleFound: /<title>Year, in view/.test(html), appRootFound: /id="app"/.test(html), checkedAt: new Date().toISOString() }, null, 2));
if (!response.ok || !/<title>Year, in view/.test(html) || !/id="app"/.test(html)) process.exitCode = 1;
