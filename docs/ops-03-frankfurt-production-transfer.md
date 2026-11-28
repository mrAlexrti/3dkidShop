# OPS-03 — Frankfurt Production database transfer

OPS-03A prepared and rehearsed the live transfer path in this document. For the approved historical recovery and its separate cutover gates, use [the OPS-03B runbook](ops-03b-historical-backup-recovery.md). The final OPS-03C candidate includes the OPS-03A and OPS-03B tooling and descends from the reviewed application SHA `77547bb249ce5e6d7545611789fd32f666753c19`. The current deployed SHA remains `aa6ab12587c2345bf73e586860cfffaa18ef1e79`.

| Identity | SOURCE, Virginia | TARGET, Frankfurt |
| --- | --- | --- |
| Project | StikerSuite, `lively-river-79160353` | 3Dkid-Production-EU, `rough-firefly-02785039` |
| Branch | production, `br-little-rain-ai75ru7x` | production, `br-sweet-sea-bhqkvhpm` |
| Compute | `ep-jolly-cell-ai0scrqk` | `ep-super-shape-bh0l79ak` |
| Direct host | `ep-jolly-cell-ai0scrqk.c-4.us-east-1.aws.neon.tech` | `ep-super-shape-bh0l79ak.c-10.eu-central-1.aws.neon.tech` |
| Database and roles | PostgreSQL 18, `neondb`, `neondb_owner`, `app_3dkid` | Same |

The endpoint IDs and branch IDs must be cross-checked in the Neon dashboards before approving OPS-03B. SQL can verify the database and session roles. Verified TLS pins the approved DNS endpoint. The SQL server cannot independently attest to a Neon Console project or branch label. Neon DEV remains `3Dkid-Dev`, project `twilight-fire-25655316`, endpoint `ep-old-star-bbhtqk3v`.

## Local preparation

Run from the OPS-03 worktree in a standalone Windows PowerShell session. The script pins the three reused helper files by SHA-256 in the existing OPS-01 worktree at `node_modules/.cache/ops01-worktree`, commit `635166c50feea11fdf9dac936acb259268d1be39`. Keep that worktree available. A missing or changed helper stops execution. The scripts are independent of npm, installation, builds, application startup, and Vercel.

```powershell
$ops = (Resolve-Path 'scripts/operator/database-transfer.ps1').Path
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Prepare
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Rehearse
```

`Prepare` validates only the local credential inputs. It checks location, ownership and ACLs of `%LOCALAPPDATA%\3dkid-prod-migration\database.env` and `cacert.pem`. The three exact keys are `SOURCE_DATABASE_OWNER_URL`, `TARGET_DATABASE_OWNER_URL`, and `TARGET_DATABASE_APP_URL`. Duplicate keys, alternate host/port/database/role, poolers, routing parameters, fragments and TLS weakening are rejected. Libpq receives its own pinned `verify-full` and `channel_binding=require`, GSS encryption disabled, the trusted CA with forward slashes, and cleared inherited PG settings. An input specifying `sslmode=require` is upgraded by the transport. The TLS backend flag records the server hop as a diagnostic. Passwords are passed only in client subprocess environments and are never included in operator commands or reports. An ordinary shell or app process does not load the file.

`Rehearse` uses two new PostgreSQL 18 databases in a private loopback cluster, no production credentials, and synthetic records. It also checks an independent private restore using the pinned OPS-01 helper. Both clusters use private directories and SCRAM. The synthetic restricted role remains separate from the owner. Node's restored-source check reads application data only after the synthetic host, port, database and role match. Output records statuses and checksums. Do not point any application at the private Production archive validation cluster.

## Identity dependency audit

| Location | Classification and action |
| --- | --- |
| Vercel Production DATABASE_URL | Active Production setting confirmed in the earlier OPS-02A handover. The repository Prisma datasource resolves this variable. There is no direct URL variable in its datasource. No change applies during OPS-03A. |
| New transfer script | Explicit SOURCE and TARGET endpoint identities for OPS-03B and OPS-03C only. Both use direct HTTPS-console-confirmed Neon endpoints and PostgreSQL TLS. |
| `src/lib/dev-target.mjs`, OPS-02 launchers, QA and PERF drivers | Development guards use a positive Neon DEV allowlist or create and verify a disposable loopback cluster. That boundary remains unchanged. The environment matrix tests both Production endpoints against DEV, local and Preview modes, and tests both hosted and ordinary Production resolution with synthetic data. |
| `scripts/operator/batch18-backup-restore.ps1`, `scripts/verify-batch18-backup-restore.ps1` | Historical Batch 1.8 scripts and fixtures reference Virginia or its earlier recorded project metadata. Keep them intact and use the interactive OPS-01 utility for future maintenance rather than repurposing them for Frankfurt. |
| Historical Batch 1.7/1.8 docs, OPS-01 and PERF-01 evidence | Historical or operational documentation. Retain the labels as recorded. |
| Future OPS-01 releases | Its manifest and interactive target verification already accept an explicit direct hostname, project ID and branch ID. After verified cutover, a new reviewed manifest/operator run can name the Frankfurt identifiers above. Never reuse the prior migration run or default to Frankfurt before cutover. |
| Region and deployment | No tracked `vercel.json` region override or `preferredRegion` export was found. Confirm actual dashboard settings and any separately hosted integration worker endpoints before OPS-03C. Repository config cannot prove the active function region. |

## OPS-03B — after separate authorization

1. Check the SOURCE Compute allowance immediately before any remote request. Verify the TARGET console IDs, PostgreSQL 18, direct owner and app access setup, empty database and recovery coverage. Confirm enough free local encrypted disk space for the custom archive, a second short-lived archive copy, the private restored cluster, and transient restore SQL. Verify the remote Production Git branch still points to `aa6ab12587c2345bf73e586860cfffaa18ef1e79`. Preserve the exact approved PERF-01 SHA. Confirm that the single workstation and its named operator are coordinating this transfer.
2. Use the successful local rehearsal run ID. Preflight checks exact connection identities, owner login and target app login, empty target, application release guards, unsupported object types, database-level compatibility and extension availability. Perform preflight before maintenance when capacity permits. Stop on a mismatch and review actual catalog evidence. Use a separate reviewed remediation for any required database-level setting, ACL, locale, extension or managed-object adjustment.

```powershell
$ops = (Resolve-Path 'scripts/operator/database-transfer.ps1').Path
$run = '<successful Rehearse run ID>'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Preflight -RunId $run -ExecuteApproved
```

3. Fence writers as detailed below. Keep SOURCE fenced through cutover. Keep TARGET disconnected from all applications and workers until verification. Then run each stage in order. Stop at any nonzero exit. Read the stage-specific prompt before typing its exact confirmation phrase.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Capture -RunId $run -ExecuteApproved
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage ValidateArchive -RunId $run -ExecuteApproved
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Restore -RunId $run -ExecuteApproved
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Verify -RunId $run -ExecuteApproved
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage CutoverReady -RunId $run -ExecuteApproved
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage Status -RunId $run
```

`Capture` uses one exported read-only repeatable-read snapshot for the custom-format dump, row inventory, deterministic row digests and schema fingerprints. Sequence values are checked before and after the dump because sequences are not MVCC snapshots. The archive checksum and TOC are validated before the journal advances. `ValidateArchive` restores that archive into a separate private, disconnected loopback cluster. No application or provider credentials enter that cluster. It compares data, sequences, schema and object ACLs and leaves the cluster stopped. Server locale and access at the database/cluster level remain separate checks. Keep all artifacts under the private run directory in `%LOCALAPPDATA%\3dkid-prod-migration-runs`.

`Restore` needs the same backup SHA, private restore proof, a first restore attempt, and a checkpoint no more than four hours old. It rechecks SOURCE's fence, TARGET's identity and exclusivity and the database contract. The journal commits `Started` before sending restore SQL. The generated SQL runs with the empty-target check and an advisory transaction lock on one connection in one transaction. It never uses cleanup mode or database creation. The initial empty `public` schema is removed with RESTRICT within the transaction only when the archive itself creates it. The run retains private failure evidence. Remove leftover transient uncompressed restore files only after authorized incident review.

`Verify` compares per-table counts and sorted row digests (duplicates, composite keys and keyless tables included), sequence position/called state, schema fingerprint with ownership and ACLs, database contract, restricted role grants, and Batch 1.9/cart release SQL. Read-only TARGET role probes do not create data. The archive preserves URLs pointing to existing Blob assets. Fingerprints include constraints, indexes, functions, views, triggers, schema grants, default privileges and RLS definitions. Database-level ACLs, encoding, locale, collation version, role/database settings fingerprints and extension ownership/version are checked separately. The utility does not restore role definitions, password verifiers, Neon internal roles or settings. PostgreSQL system catalogs and the standard `plpgsql` extension are created by the platform. Future preflight must classify any additional managed object. Unknown/nonempty target schemas, foreign tables, event triggers, materialized views, large objects, subscriptions/publications, external tablespaces, replication slots and unlogged storage stop the run for review. The utility does not silently exclude them. [PostgreSQL 18 dump](https://www.postgresql.org/docs/18/app-pgdump.html) and [restore](https://www.postgresql.org/docs/18/app-pgrestore.html).

## Writer fence and payment continuity

- Before the maintenance window, inventory and drain in-flight checkout, payment and notification work. Record pending provider invoice IDs, outbox counts, recovery checkpoints and Nova Poshta sync state in an operator-private register. Compare authoritative Mono invoice statuses, including expired unpaid invoices that may have no callback. For any enabled legacy payment path, verify the corresponding retry/reconciliation capability separately. Do not depend on providers retrying failed webhooks or on a storefront maintenance page.
- Close public mutable paths and privileged access across both storefront domains, the Vercel deployment domain, old immutable deployment URLs, and direct callers. Cover checkout, registration, token redemption, account changes, favorites, carts, admin actions, Telegram webhook, payment status/return routes, Mono and legacy callbacks, Nova Poshta sync, payment recovery, and notification outbox processing. Coordinate temporary scheduler pause, capture or replay and credential handling only under the approved maintenance plan. Old deployments can keep running even when custom domains move.
- With the ingress controls in place, use the verified SOURCE owner to fence the app role. Run the following statements only during the authorized window in that role, with the correct endpoint verified. Shut down other administrative and integration write paths and drain open sessions. The script requires `NOLOGIN`, zero other database client sessions and zero prepared transactions before and after capture. That does not replace the operator's attestation that other owner credentials and writers stay inactive.

```sql
ALTER ROLE app_3dkid NOLOGIN;
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = current_database() AND usename = 'app_3dkid' AND pid <> pg_backend_pid();
```

- Verify any surviving provider callbacks by authoritative order and invoice reconciliation. Preserve duplicate and late successful payments for review and use existing idempotent handlers. Review outbox rows in SENDING, UNKNOWN, RETRY and PENDING against provider delivery evidence before replaying or resuming work. Keep routing, signatures, scheduling and secrets intact. Never manufacture new invoices or issue refunds as part of migration validation.
- `CutoverReady` rechecks the dual fence and compares both sides with the archive again. A changed source or target blocks cutover. Budget for this read-only scan as well as capture before scheduling the window. Preserve the SOURCE fence after opening TARGET.

## OPS-03C — separately authorized Vercel cutover

1. Require verified OPS-03B evidence for the current SHA and archive, active fences and private recovery checkpoint. Review the payment/outbox register. Confirm Vercel project `3dkid-shop-y8ut`, current deployment, root/build configuration, Production branch and both public domains. Keep Deployment Protection intact.
2. With storefront writes still closed, update **Production** `DATABASE_URL` only to the direct TARGET application connection. Use `app_3dkid` with the existing Prisma-compatible runtime contract, including `sslmode=require&channel_binding=require`. Keep the stricter libpq verification settings and owner credentials inside the operator tool. Preserve every other secret and variable. Do not update Preview.
3. Choose Frankfurt `fra1` in the supported Vercel Functions settings if available. Confirm supported region and plan settings and inspect any separate worker deployments. A change in database geography alone does not prove faster hosted behavior. [Vercel Functions regions](https://vercel.com/docs/functions/configuring-functions/region).
4. Reverify the remote baseline. Use the approved fast-forward release procedure to deploy the separately approved final OPS-03 candidate. The Production Git push should initiate the deployment. Avoid a second deployment if it already did. Verify the exact GitHub SHA and the Vercel deployment's Ready/Production status and commit. Verify assignments for `3dkid.shop` and `www.3dkid.shop` in authenticated Deployment Details.

   ```powershell
   $candidate = '<separately approved final OPS-03 candidate SHA>'
   git ls-remote --exit-code origin refs/heads/redesign-3dkid-v2
   git merge-base --is-ancestor aa6ab12587c2345bf73e586860cfffaa18ef1e79 $candidate
   git push origin "${candidate}:refs/heads/redesign-3dkid-v2"
   git ls-remote --exit-code origin refs/heads/redesign-3dkid-v2
   ```

   Before the push, require the exact baseline from step 1 and a successful ancestry check. After the push, require the exact candidate. Stop on any discrepancy.
5. While writes remain closed, use one bounded public/authorized read sequence for catalog and product rendering, category and search navigation, sign-in rendering, SEO, branding, console and hydration. Correlate a database-backed response with restricted-role activity on TARGET using private authorized metrics or logs. In Vercel verify the executing Node function region from authorized telemetry. Domain assignment and HTTP success alone do not prove database or region identity. Do not add a public diagnostics endpoint.
6. Run the post-cutover private check with the same run ID after confirming hosted identity and while the maintenance fence still prevents public writes.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage PostCutover -RunId $run -ExecuteApproved
```

7. Reconcile pending payments, delayed callbacks, Nova Poshta and notifications. Resume TARGET application writes and resume jobs only after all gates pass and endpoints and schedulers point to the authorized deployment. Monitor errors and backlogs in existing telemetry. Keep SOURCE fenced and retain both projects and archives.

## Recovery and existing evidence

- **Capacity gate.** The last confirmed SOURCE value was 99.72/100 CU-hours. Current usage is unknown. If availability or remaining capacity cannot cover the process, stop before connecting. If SOURCE becomes unavailable after capture, do not silently skip the final fence or digest comparison. Diagnose with operator evidence and seek a separately authorized recovery plan. Do not change tier, quotas or billing.
- **Existing archives.** The OPS-01 run `bd0893795f584d37a7b24522f1ce2c27` recorded a full custom archive of 118,969 bytes and restored table data matching the source checkpoint `2026-11-27T15:13:16.745806Z`. Its recorded SHA-256 is `b6bf8d1824c99e863f5bd0cb71456d8cbe8f4d8d7acb4e4bfa4c4cab0a55eb82`. The checkpoint was before the UX-09/10 migration. The earlier Batch 1.9 restore was operator verified using the 91,042-byte custom archive from November 24. Neither archive establishes the latest data. The tracked `baseline-pre-cart.sql` and schema fingerprints are schema evidence, not data backups.
- **Before cutover.** SOURCE remains authoritative. A partial capture or a failed archive proof cannot advance. A nonzero or interrupted restore remains `Started`. Verify the same run after checking the prior process ended. A matching restore can advance through Verify; an empty or mismatched result requires an explicitly reviewed recovery decision. Never rerun Restore blindly, delete preserved evidence, or repoint the storefront. If the coordinated maintenance must be abandoned, verify all Production routing still targets SOURCE, then restore only its app role/login and writer ingress under operator authorization.
- **After deployment, while the write fence holds.** Prove TARGET has no new application writes or provider side effects, and verify SOURCE availability and integrity. With approval, restore Vercel's prior Production DATABASE_URL, region and deploy identity, verify the domains and database, then release the SOURCE fence. Cancel the attempt if any proof is missing.
- **After TARGET accepts writes.** Keep TARGET authoritative. Freeze both sides and inventory new orders, accounts, carts, payment transitions and outbox results. Review an idempotent reconciliation or reverse transfer using a fresh TARGET backup and an independently verified destination. Do not simply swap the URL or use a Git/Vercel rollback as a database rollback. Deployment, environment settings and stored records require separate recovery actions.

## PERF-02 handover

Retain the accepted PERF-01 workstation-to-Neon DEV evidence and open hosted acceptance. The move does not inherently address scale-to-zero or active Compute time. The tracked Nova Poshta GitHub workflow requests its endpoint every 30 minutes. Earlier audit found the payment recovery template inactive in Git, and reported an operator scheduler whose live cadence has not been verified. Authorized recovery checks payment and notification queues. Closed carts did not produce an ordinary navigation read, and the PERF-01 cloud journey reduced background requests for unvisited products from 176 to zero. Investigate actual schedules, idle connections, wake-up intervals, function-to-Neon RTT and Compute after cutover. [PERF-01 report](perf-01-storefront-performance.md).

## OPS-03A verification evidence

- Offline `Prepare` passed all three entries, the directory and file ACL checks and CA validation. No database connection was made. Both hosted and unflagged Production selected the ordinary datasource in the synthetic matrix. Virginia and Frankfurt were rejected by development, disposable and Preview paths before client construction. The existing isolation and provider tests passed.
- Rehearsal `8d6eaf6f17ae4faabe7baa1cc77b8836` recorded 24 checks on PostgreSQL 18. The first listener was `127.0.0.1:54691`. The restored database matched all 28 tables, one identity sequence, schema, ownership, ACLs and database-level contract. The independent OPS-01 archive restore also passed. The verified synthetic archive was captured at `2026-11-28T20:06:32.711404Z`, SHA-256 `200383ec01018d484e9cfb982ae403a79a844117e469a8d2fbfa285a97b77586`. The restricted role passed a rolled-back cart and favorite write, rejected DDL, TRUNCATE and role creation, and served the real Prisma product, cart, order and outbox queries. Verification rejected an altered digest at the same table row count.
- QA-AUTO-01 run `b4d37f3d-36cd-4a95-9f06-c9dc3c7f0b49` passed 52 of 56 automated scenarios, with no unexpected failures. Keep `PROFILE-01`, `PROFILE-02`, `REV-01` and `CAT-03` as known automated failures. `LIVE-01` is a separate existing field failure. Four other external/manual entries remain blocked and two untested. The keyboard and sign-in checks passed with no hydration regression recorded. Evidence is under `coverage/qa-auto-01` in the OPS-03 worktree.
- The full OPS-02 regression passed, including an optimized production build and the restricted-role and branding regressions. Prisma validation, TypeScript and ESLint passed. The first sandboxed QA attempt could not start `pg_ctl`; the approved guarded loopback run passed. Rehearsal corrections addressed the PostgreSQL version probe, the approved column-level role grants and PowerShell reporting. No isolation guards or assertions were removed.
- GitHub remained at `aa6ab12587c2345bf73e586860cfffaa18ef1e79`. No SOURCE, TARGET, Production storefront, Vercel project or live provider was contacted. Live Neon compatibility, current SOURCE Compute and Vercel region remain OPS-03B/03C gates.
