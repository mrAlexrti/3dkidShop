# QA-AUTO-01 storefront regression

The suite starts from the verified OPS-02A Production baseline `aa6ab12587c2345bf73e586860cfffaa18ef1e79`. The hosted handover notes from `bdc709ec3f743f8ac387a97ec843d39ff53053d1` are preserved in [OPS-02A Production handover](ops-02a-production-runtime-compatibility.md#production-handover).

## Run from PowerShell

Run from the QA worktree root with Node.js 24, the existing npm dependencies, local PostgreSQL 18 utilities and Microsoft Edge. See [Development prerequisites](ops-02-development-environment.md). If needed, set `BATCH19_PG_BIN` and `BATCH19_EDGE` to the local PostgreSQL bin directory and Chromium executable. In a managed workspace, PostgreSQL and the headless browser may require approval to start local processes.

```powershell
npm.cmd run qa
npm.cmd run qa -- --list
npm.cmd run qa -- --area cart
npm.cmd run qa -- --area performance
npm.cmd run qa -- --id LOGIN-UA --id LOGIN-EN
npm.cmd run qa -- --failed
npm.cmd run dev:regression
npm.cmd run dev:db -- local-verify
node scripts/development/test-target.mjs
```

Each browser run builds a fresh optimized Next.js application and starts it on loopback. A run filtered to database cases skips browser startup and the build. The existing database and browser integration journeys run as groups and report any completion markers they produce. Targeted cases launch their own Edge profiles, and any writes use isolated fixture identities or are explicitly restored before the next case. Registers and fixtures build on the existing reviewed migrations rather than assuming that Prisma reproduces all database guards.

The output directory appears at the end of the run. Open the Markdown report or use the machine-readable results to extract a failure and its evidence.

```powershell
$qa = Get-Content -Raw -LiteralPath 'coverage/qa-auto-01/latest.json' | ConvertFrom-Json
$folder = Join-Path 'coverage/qa-auto-01' $qa.run
Get-Content -LiteralPath (Join-Path $folder 'report.md')
Invoke-Item -LiteralPath $folder
$qa.scenarios | Where-Object status -in 'FAIL','KNOWN FAIL','BLOCKED'
```

Each run has `report.json`, `report.md` and `harness.log`. Focused diagnostic failures and PERF journeys produce `screen.png` and `trace.json` in a subfolder named for the case. The trace records a bounded set of local paths, timing and statuses without request payloads, cookies, headers or query strings. It is a lightweight CDP trace. Browser captures and mock emails contain synthetic data. Logs and captures belong in the ignored coverage directory.

Use `--failed` immediately after a failed run to repeat unexpected failures and selected cases left incomplete by the harness. `BLOCKED` means a prerequisite, driver or manual dependency prevented verification. An incomplete group produces no PASS for the unconfirmed cases.

## Safety

The runner rejects hosted and standard lifecycle contexts, gives its child an allowlisted environment without inherited database URLs or provider credentials, and uses the OPS-02A dotenv-denial preload. The existing rehearsal provisions a disposable loopback database, requires the identity marker and uses `app_3dkid` in the application. The isolated owner account is used for migrations, fixture setup and evidence queries. Edge is headless and its non-loopback requests are blocked except for in-process fixtures. The server mock intercepts Google, Resend, payment and approved media routes and blocks outbound SDK connections. Nova Poshta exists only as a narrowly scoped route mock with an explicit fixture key. These changes stay in the test harness. Production install, build, startup and Prisma settings are preserved.

## Coverage and status

The [scenario registry](../scripts/qa/cases.mjs) is the machine-readable cross-reference. Reused checks assert real server behavior and PostgreSQL state unless the report identifies a provider stub. The middle QA labels below group the requested subject areas for this suite. They leave the operator's existing case-level results intact. The separately numbered [historical QA-001 to QA-017 register](deferred-manual-qa.md) remains a separate record.

| QA | Automated evidence and remaining checks |
| --- | --- |
| QA-01 | Customer session lifecycle and mocked Google OAuth. Preserve operator-confirmed real 5/5. |
| QA-02 | Native registration, captured verification, resend, password setup, throttling and single redemption. Preserve real 9/9. |
| QA-03 | Recovery, session revocation, expired and reused proof. Preserve 7/8 manual. |
| QA-04 | Profile persistence, invalid phone feedback, native password security UI, mocked Google link and two-address email change. Preserve 4 PASS, 1 FAIL, 2 PENDING. Real Google linking and email change remain open. |
| QA-05 | Favorites persistence, merging, removal, private cache and isolation. Preserve real 12/12. |
| QA-06 | COD, optional email, checkout defaults and authoritative price; mocked delivery and payment. Preserve 12/13 manual and BUG-04. |
| QA-07 | Mocked city, branch and locker lookup and manual checkout fallback. Live provider audit remains open. |
| QA-08 | Protected history, guest claims, replay resistance, immutable historical product and order data. |
| QA-09 | Supported payment lifecycle, cart deduction and reconciliation under mocks; cancelled revenue regression. Live payment evidence remains open. |
| QA-10 | Cross-account protections; protected admin; private cache; signed receipt scope and invalid OAuth request handling. |
| QA-11 | Categories, applicable search, sorting, configured options, material availability and product retirement. Admin warning remains open. |
| QA-12 | UA/EN layouts, storefront identity, favicon and SEO, configurable art and hydration. Physical devices, Firefox and WebKit are outside current browser evidence. |
| QA-13 | Cross-session carts, atomic merge, replay, sign-out and stale data isolation, retries, persisted amounts and blocked inactive configurations. |
| QA-14 | Wrong credentials remain generic. EN desktop and UA mobile cases reveal and remask the password, preserve both fields, and retry successfully. |

## Defect triage

- **P1 BUG-04.** The operator observed a live Nova Poshta locker failure. The mock verifies application handling and cannot confirm the live API.
- **P1 cancelled-order revenue.** The local administrator dashboard included the full value of a synthetic cancelled order. Financial logic is outside QA-AUTO-01 scope.
- **P2 UX-11 / BUG-06.** Check the known invalid phone behavior against the persisted phone and current editable draft.
- **P2 UX-12.** The storefront prevents a purchase when every configured variant is unavailable. The admin editor needs a prominent warning.
- **P2 UX-13.** The existing profile shows password status. The native password-change action is missing.
- **UX-14.** Mock both sides of email change and require an independent live confirmation before closing the task.

### Verification notes

The separate `npm.cmd run dev:regression` invocation passed, including the optimized build, PostgreSQL regressions, authentication, cart, branding and SEO. TypeScript, ESLint, the environment matrix, and `dev:db -- local-verify` also passed. Local database verification compared the application schema, exercised `app_3dkid` permissions and rejected unauthorized DDL and TRUNCATE.

The final full run `9843861a-bf7d-487e-8c4a-b5f1ff2dc881` completed all 56 automated scenarios with **52 PASS and 4 KNOWN FAIL**. The seven separate external or historical entries bring the report to **52 PASS, 0 FAIL, 5 KNOWN FAIL, 4 BLOCKED, and 2 NOT TESTED**. Evidence is under `coverage/qa-auto-01/9843861a-bf7d-487e-8c4a-b5f1ff2dc881/`. The final keyboard check passed and the run recorded zero React hydration errors or warnings. The separate OPS-02 log is `coverage/qa-auto-01/ops02-regression.log`.

Early diagnostic runs surfaced test setup issues. Initial browser actions could race the locale provider, and the delivery mock omitted the warehouse classification the checkout form uses to filter results. The old search probe attempted fixture writes with the restricted role. The revised probe verifies the disposable database, seeds inside an owner transaction, reads suggestions as `app_3dkid`, and rolls everything back. The failed-case selector reran the corrected search probe successfully.

The earlier OPS-02 account keyboard transition timeout recurred. An Edge trace recorded a successful profile component request while the browser stayed on the overview. `ACC-KEY` checks viewport and target focus, uses actual Tab and Enter events, and records the navigation outcome separately so later coverage can finish in the same run. Intermediate targeted runs also captured React #418 on direct sign-in before the driver waited for the storefront provider. The driver now records initial render separately and waits for the provider before form interaction. The earlier hydration root cause is unconfirmed.

Live Monobank payment, callback delivery, settlement, refunds and reconciliation scheduling remain operator-controlled launch gates. Browser viewport emulation does not establish physical-device acceptance. The local DevTools driver supports Chromium. Firefox and WebKit require a separate driver. The historical 1.7.4A in-memory checkout fixture stops at a missing SEO dependency binding after later application changes. Its extra outbox assertions are reported as blocked. The current payment suite uses real PostgreSQL and exercises the HTTP webhook with a locally generated key.

## PERF-01 handoff

`npm.cmd run qa -- --area performance` runs anonymous and signed-in homepage-to-catalog, category, suggestions, filter and repeated product journeys with fixed fixtures and fresh Edge profiles. It records per-step durations alongside the separate 100-product query sample and the existing 1/2/5/10/20-line cart query profiles. Client navigation and later warm visits are measured as separate steps. Repeat the same command and browser conditions before and after changes. There are no latency thresholds in this regression suite. Neon cloud timings and production traffic characteristics remain outside these local measurements.
