import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';

const paths = process.argv.slice(2);
if (!paths.length) { console.error('Usage: node scripts/verify/hash-artifacts.mjs <artifact> [...]'); process.exit(2); }
for (const path of paths) {
  const info = await stat(path);
  if (!info.isFile()) { console.error(`Not a file: ${path}`); process.exitCode = 1; continue; }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  console.log(`${hash.digest('hex')}  ${basename(path)}  ${info.size} bytes`);
}
