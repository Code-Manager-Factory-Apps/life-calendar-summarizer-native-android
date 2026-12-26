# Year, in view

A local year in review from calendar exports. This checkout is a browser build of the combined app. It includes an original sample year, calendar file import, category correction, report charts, browser print, and browser share when available.

## Try it

1. Install Node.js 20 or newer.
2. In this directory, run `npm ci`.
3. Run `npm run dev` and open the local address Vite prints.
4. Choose **Open sample report** to explore the included fictional 2025 sample, or choose an ICS/CSV export and select its year.
5. Review the imported entries, correct a category if needed, then open the report. Choose **Export or share** to print to PDF or use the browser's share feature.

The app reads only files you select. It has no calendar account login or live calendar sync. Category guesses can be wrong and can be corrected. The sample is fictional. Use **Open sample report** after a failed import to return to the sample.

## Checks

Run `npm run build` for TypeScript and production bundle checks. The optional Playwright journeys in `e2e/` need `@playwright/test` available in the environment. From this directory, run `npx playwright test` after installing the browser. The production offline journey needs the built preview (`npm run build && npm run preview`) and `E2E_BASE_URL=http://127.0.0.1:4173 npx playwright test`.

Run `node scripts/verify/security.mjs` for a narrow source-pattern scan, `node scripts/verify/offline.mjs` after a build, and `node scripts/verify/web-smoke.mjs https://<standalone-host>` when a public standalone web deployment exists. These checks do not replace platform release qualification. See [release qualification](docs/release-qualification.md) for the evidence matrix and known gaps.

## Current product limits

Persistence across restart and peer-to-peer device pairing are not implemented in this combined build. Browser print opens a print dialog; producing a PDF depends on the platform's print destination. No native Android, iOS, macOS, or Windows package is present in this checkout, so no native install or launch result is claimed.
