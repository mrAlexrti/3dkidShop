# PERF-02 closure

**PERF-02 COMPLETE — READY FOR BUG-04 PLANNING.** November 29, 2026.

## Twenty-minute recovery optimization — complete

The operator accepted scheduled payment and notification recovery at the active `*/20 * * * *` cadence. The start and completion records match Worker `3dkid-background-jobs`, version `79da52c5-5cca-4f6c-8c9d-117732c7db14`, and invocation `2148ac0068c06a7f730969518b1d364a`. It started at **19:40:03.314 Kyiv** and completed at **19:40:05.634 Kyiv**, **2.320 seconds** between records. This operator evidence closes the scheduled completion verification gate.

```json
{
  "message": "Payment recovery completed",
  "httpStatus": 200,
  "success": true,
  "errors": 0,
  "checked": 1,
  "updated": 0,
  "sent": 0,
  "dueRemaining": 0,
  "reviewRequired": 0,
  "unknownNotifications": 0
}
```

This invocation checked one payment and left zero work in the reported due counter. Recovery was not invoked again. The earlier ten-minute run and the proposed Durable Object design remain historical audit and design evidence. Event-driven implementation and rollout were not performed.

At a steady UTC twenty-minute cadence there are 2,160 scheduled calls per 30 days, half the ten-minute cadence. If each isolated invocation keeps compute active for five minutes at 0.25 CU, scheduler-only use models at 45.0 CU-hours, or 45.6 with the audit's four-second allowance. Actual savings remain subject to billing observations. A row becoming due just after a sweep can nominally wait nearly twenty minutes plus scheduler, provider and backlog delay. This cadence does not guarantee recovery before the historical ten-minute overdue threshold. Live payment, refund and settlement acceptance remain separate Final QA requirements. [Architecture audit and assumptions](perf-02a-background-processing-architecture.md)

## PERF-02D lightweight public performance verification

One ordinary HTTPS GET per public route from the workstation at approximately **19:58 Kyiv**. Each request used a separate curl invocation with normal certificate validation. TTFB includes DNS, connection, TLS and the wait for the first response byte. The initial sandbox clients failed during TLS and yielded no HTTP measurements. The authorized workstation retry returned the following results.

| Route | HTTP | TLS complete (ms) | TTFB (ms) | Total (ms) | Vercel cache |
| --- | ---: | ---: | ---: | ---: | --- |
| Homepage | 200 | 126 | 2,127 | 2,180 | MISS |
| Catalog | 200 | 598 | 819 | 850 | MISS |
| Product `печивко-oreo` | 200 | 355 | 581 | 608 | MISS |
| Suggestions for `oreo` (UA) | 200 | 610 | 1,683 | 1,688 | MISS |

All four paths responded successfully. These single samples establish public route availability and workstation timings. They cannot identify Neon cold starts or isolate Frankfurt function-to-database RTT, browser rendering, Web Vitals, or warm/cold effects, and they are not a matched PERF-01 comparison. Full multi-region, direct/pooled and caching measurements remain optional follow-up work. No recovery endpoint, direct database connection, application deployment, schedule change or provider operation was performed during closure. Nova Poshta scheduling remains inactive for BUG-04 planning.
