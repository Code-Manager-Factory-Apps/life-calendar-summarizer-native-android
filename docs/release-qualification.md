# Release qualification record

Updated: 2026-12-26. Scope: combined checkout visible in this lane. No release, upload, or public download was performed here.

## Journey status

| Journey | Harness | Current evidence | Status |
| --- | --- | --- | --- |
| Open original sample | `e2e/journeys.spec.ts` | Playwright scenario added; not run in this lane | Pending run |
| Replace sample with ICS and correct category | `e2e/journeys.spec.ts` | Scenario added; Playwright dependency not declared in this checkout | Pending run |
| Invalid file keeps last good report | `e2e/journeys.spec.ts` | Scenario added; Playwright dependency not declared in this checkout | Pending run |
| Print/PDF route | `e2e/journeys.spec.ts` | Browser print dispatch scenario added; PDF bytes/readability still need target check | Pending run |
| Offline standalone web launch | `scripts/verify/offline.mjs`, Playwright scenario | Bundle audit added; must run against production preview with network disabled | Pending run |
| Persistence after restart | `e2e/journeys.spec.ts` | No persistent storage adapter in combined build | Blocked |
| Pair and sync two devices | `e2e/journeys.spec.ts` | No pairing or peer transport UI/service in combined build | Blocked |

## Security and offline checks

| Check | Command | Result |
| --- | --- | --- |
| Static unsafe-pattern scan | `node scripts/verify/security.mjs` | Passed on 14 source files in this lane; narrow heuristic only, not SAST |
| Production bundle offline shape | `node scripts/verify/offline.mjs` | Blocked: `npm run build` stops at a TypeScript error in `src/intake/index.ts:174` (`columnMapping` is `unknown`, expected `ColumnMapping`) |
| Sample, replace, correction, recovery, print | `npx playwright test` | Pending; runner is not declared as a project dependency |
| Device isolation and peer payload validation | Manual/native tests after storage and sync exist | Blocked by missing features |

The security scan checks source for common `eval`, `Function`, `.innerHTML =`, remote script tags, and credential-like literals. Review all findings in context. It does not certify Tauri permissions, CSP, Rust command validation, SQL handling, or platform key storage. Neither JavaScript single-threading nor a passing scan establishes that user data is encrypted at rest.

## Per-target install and launch evidence

Record an artifact digest for the exact build installed on each target. Keep the OS/version, device model, install source, app version, result, tester, and date with each row. Use `node scripts/verify/hash-artifacts.mjs <artifact> [...]` to calculate SHA-256 values.

| Target | Artifact / SHA-256 | Install result | Launch + sample result | Offline result | Evidence link / notes |
| --- | --- | --- | --- | --- | --- |
| Android | Pending; no APK/AAB in lane | Pending | Pending | Pending | |
| iOS | Pending; no signed app/package in lane | Pending | Pending | Pending | |
| macOS | Pending; no app/DMG in lane | Pending | Pending | Pending | |
| Windows | Pending; no installer in lane | Pending | Pending | Pending | |
| Standalone web (here.now) | Pending; no public URL supplied | Pending | Pending | Pending | |

## Public download and here.now smoke

No public release artifacts or here.now deployment are available in this lane. Keep this section pending until a release owner provides the public artifact URLs and standalone URL. For each artifact, fetch the URL without authentication from a clean session, record HTTP status, content length, SHA-256, and confirm the downloaded file matches the release manifest. For here.now, run `node scripts/verify/web-smoke.mjs https://<standalone-url>` and record its JSON output, then run the journey and offline checks against that same URL/build. Do not mark the public-download check passed based only on a repository release page rendering.

Setup evidence: `npm ci` completed with 0 reported vulnerabilities. `npm run build` failed before producing a verified production bundle due to the pre-existing type error above. No artifacts were generated or hashed.

| Evidence | Status | Record |
| --- | --- | --- |
| Android public download and digest | Pending | |
| iOS public download and digest | Pending | |
| macOS public download and digest | Pending | |
| Windows public download and digest | Pending | |
| here.now response and HTML digest | Pending | |
| here.now journey smoke and offline smoke | Pending | |

## Release decision

**Not qualified.** The lane has no native platform projects or installable artifacts, no standalone deployment evidence, and no persistence or device sync implementation. Revisit this decision only after the blocked journeys and each target's install, launch, offline, and download evidence are recorded.
