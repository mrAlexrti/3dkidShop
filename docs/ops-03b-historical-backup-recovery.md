# OPS-03B — Frankfurt recovery from the verified November 27 backup

The operator authorized recovery from a historical backup after Virginia reached **100.06 of 100 monthly CU-hours**. The operator confirmed that no new orders or intentional business-data, design or content changes require recovery after the backup. The live Virginia database remains inaccessible and was not queried. Automated state may have changed.

## Recovery evidence

| Item | Recorded value |
| --- | --- |
| Original OPS-01 run | `bd0893795f584d37a7b24522f1ce2c27` |
| Original archive | `backup-1c6a8bac56354bbc8af072dced4ca1be.dump`, 118,969 bytes, full PostgreSQL 18 custom archive |
| Original SHA-256 | `b6bf8d1824c99e863f5bd0cb71456d8cbe8f4d8d7acb4e4bfa4c4cab0a55eb82` |
| Original source snapshot | `2026-11-27T15:13:16.745806Z` |
| Original archive created and completed | `2026-11-27T15:13:46.1506871Z` and `2026-11-27T15:14:03.5238084Z` |
| Recovery run | `ad06a3a0b73946759cfa05ad5e2434e1` |
| Reconstructed archive | `backup-904dfbcf358942999f9538f6afc531b2.dump`, 128,317 bytes |
| Reconstructed SHA-256 | `f1bd482f817e3dda71cfec5e533316f3dd82218b4f22ef17f946c23b31842090` |
| Reconstructed local checkpoint | `2026-11-28T21:03:37.107145Z`. The data cutoff remains the November 27 snapshot. |
| Private evidence directory | `%LOCALAPPDATA%\3dkid-prod-migration-runs\ad06a3a0b73946759cfa05ad5e2434e1` |
| Durable journal | `transfer-report.json`, with previous checkpoint in `transfer-report.json.previous` |

The original archive is still in the OPS-01 run directory. The utility checked its creation and completion times, byte count, SHA-256, complete data TOC and matching OPS-01 restore and ACL evidence. Private PostgreSQL 18 restored all 22 original table digests and schema. No application, fixture loader, or provider ran against them.

The only required release since the snapshot was UX-09/10. The repository comparison from SEO-01 to OPS-03A found the cart release and its Prisma schema changes. The exact cart SQL SHA-256 was `64a946df5ff64ff25a2af3ab840c41ec99507f45be5f48faac63a619dacd8187`. It ran once per private reconstruction attempt as `neondb_owner`, with `ux0910.reviewed_execution=customer-cart-reviewed` and its original transaction and timeouts. Successful output preserved all 22 original table digests and added only the three empty cart tables, their constraints and ownership trigger, two indexes and the reviewed grants, including `Order.paymentPageUrl`. The private Prisma schema diff was empty. An independent private restore matched all 25 tables, schema, owners, ACLs and sequence inventory.

The snapshot contained two orders, four customer accounts, four favorites, four session records, 41 site settings, no favicon override key, no provider invoice identifier or tracking number, and no outbox rows. The checks used aggregates and digests. No settings were reset and all archived Blob references were preserved.

## Frankfurt restoration and verification

The operator confirmed current Compute capacity on the Frankfurt Free plan with 100 monthly CU-hours and no limit reached. Preflight authenticated both the pinned owner and restricted role. The database held no application objects. It already had two `cloud_admin` default ACLs. Compared with the archive, its default `neon_superuser` grants on future `cloud_admin`-created tables omit `REFERENCES` and `TRIGGER`. The provisioned sequence grants matched. The historical restore preserves these Frankfurt platform defaults and replays every other archive entry. The transaction checks the exact platform ACL difference again, and post-restore verification checks the platform ACLs independently from the exact application schema and ACL fingerprint. The `app_3dkid` role is not a member of `neon_superuser`. No role definition or password was changed.

The Frankfurt restore committed once. Read-only verification at `2026-11-28T21:10:17.5364892Z` matched all 25 table digests, sequence inventory, application schema, ownership, application ACLs and the database contract recorded in the original journal. The older journal records collation and character type but lacks source collation provider and version, so those two fields have no historical parity proof. Batch 1.9 and customer cart verification SQL passed. The restricted Frankfurt app login passed real read-only permission and data-access probes with verified TLS and channel binding. The run journal is `Verified`. The targeted synthetic recovery suite passed all 16 checks. OPS-03A browser and build evidence still applies because application runtime code is unchanged.

## Recovery gap and continuity

The original OPS-01 report confirms that the cart migration succeeded in Virginia after the archive. It provides no current evidence about sessions, registrations, carts, favorites, provider callbacks, notification deliveries or Nova Poshta jobs. The archive's empty cart and outbox state does not establish their later state. The clock since the snapshot and exhausted capacity cannot establish a zero-data-loss recovery.

Before opening Frankfurt to writes, the operator must review authoritative payment history and callbacks after the cutoff against the two recovered orders, check for host-side invoice and notification acknowledgements during the gap, and review Nova Poshta sync records and the actual recovery schedules. Review any discordant provider or order state through an operator-approved reconciliation. Avoid automatic outbox replay, blanket notification retries, new payment creation or refunds. Evaluate whether to revoke recovered sessions at cutover because post-snapshot revocation cannot be established from the archive. Review customer or administrative reports of missing carts, favorites or account changes. Treat any contradictory financial evidence as a cutover blocker.

## Resumption and guards

The operator's explicit historical authorization is recorded separately from the standard live migration workflow. The historical mode cannot create a Virginia client. Ordinary DEV, QA and lifecycle commands cannot activate it. The Frankfurt scripts require an explicit operator capacity attestation, TLS verify-full, channel binding and exact endpoint and role checks.

```powershell
$ops = (Resolve-Path 'scripts/operator/database-transfer.ps1').Path
$run = 'ad06a3a0b73946759cfa05ad5e2434e1'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $ops -Stage RecoveryStatus -RunId $run
```

An interrupted restore stays `Started`. Use only `RecoveryVerify` with the same run ID, `-ExecuteApproved` and a current `-TargetComputeConfirmed` attestation. A verification failure stops recovery and preserves the journal. It does not authorize a retry or cleanup. Any database-level configuration outside the recorded historical contract requires separate review.

## OPS-03C — pending separate authorization

1. Require a verified Frankfurt receipt for the reconstructed archive, a reconciled payments and outbox gap, and current Frankfurt Compute headroom. Keep storefront and workers quiescent. Virginia's exhausted allowance is temporary. Establish a durable fence before Frankfurt serves writes. Review both public domains, old deployment URLs, stale deployment credentials, any scheduled jobs and direct write-capable callers. Under separate authorized execution, prevent old clients from authenticating to Virginia and drain existing sessions, or establish a separately verified control-plane isolation with equivalent coverage. If the fence cannot be proved while Virginia is unavailable, keep writes closed. Never depend on the quota reset as the fence.
2. In Vercel project `3dkid-shop-y8ut`, update **Production** `DATABASE_URL` to the pinned Frankfurt direct endpoint using the existing restricted `app_3dkid` connection and Prisma runtime TLS parameters. Keep all other environment variables. Select Functions region `fra1` where supported and leave Preview unchanged.
3. Approve and deploy the exact **OPS-03B local candidate SHA reported at handover**. That commit contains QA-AUTO-01, PERF-01 and both OPS-03 phases. The earlier PERF-01-only SHA `77547bb249ce5e6d7545611789fd32f666753c19` remains its reviewed application ancestor. Verify the remote Production branch still points to `aa6ab12587c2345bf73e586860cfffaa18ef1e79`, then use a normal fast-forward push of the exact OPS-03B SHA to `refs/heads/redesign-3dkid-v2`. Verify the resulting remote SHA, Vercel Ready status and exact deployment commit, and assignments for both storefront domains. Let the Git-triggered deployment run once.
4. While writes remain closed, correlate a bounded database-backed storefront read with restricted-role activity on Frankfurt and verify execution in `fra1` through private telemetry. Check catalog, product, sign-in, search, SEO, console and hydration. Reconcile provider discrepancies and repoint only the authorized jobs. Resume storefront writes only after the operator accepts all gates.
5. If cutover fails before writes, keep Frankfurt fenced and preserve both archives. Reversion requires evidence that Virginia is available, intact and authorized to resume as the sole writer. If Frankfurt has accepted writes, freeze traffic and reconcile or reverse-transfer through a new reviewed recovery plan. Changing the Git SHA or connection string cannot recover those writes.

The separate OPS-03A live workflow is preserved. Its SOURCE-dependent `CutoverReady` and `PostCutover` stages are for a live migration, so OPS-03C for this recovery uses the Frankfurt receipt and separate writer-fence and hosted evidence above.
