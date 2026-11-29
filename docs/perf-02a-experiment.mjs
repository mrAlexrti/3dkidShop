// Synthetic source probe and scenario model. No database or network transport.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const nodeRequire = createRequire(import.meta.url);

function loadSource(path, imports) {
  const source = readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const js = stripTypeScriptTypes(source, { mode: "transform" })
    .replace(/^import (.*) from "([^"]+)";$/gm, 'const $1 = require("$2");')
    .replace(/^export (?=(async )?function |const )/gm, "");
  const require = name => {
    if (name === "node:crypto") return nodeRequire(name);
    assert.ok(Object.hasOwn(imports, name), "Unexpected import " + name);
    return imports[name];
  };
  return vm.runInNewContext(js + "\n({ " + Object.keys(exportsFor[path]).join(", ") + " })", {
    require, Buffer, Date,
  });
}

const exportsFor = {
  "lib/payments/reconciliation.ts": { reconcilePendingPayments: true },
  "lib/notifications/outbox.ts": { recoverNotificationOutbox: true },
  "app/api/cron/payments/route.ts": { GET: true },
};

const unexpected = () => assert.fail("Unexpected provider or settings call");

test("run the existing GET and both recovery functions against empty mocked Prisma", async () => {
  const calls = [];
  const record = (name, result) => async args => {
    calls.push([name, args]);
    return result;
  };
  const prisma = {
    order: { findMany: record("payment.select", []), count: record("payment.count", 0) },
    orderNotification: {
      updateMany: record("outbox.expire", { count: 0 }),
      findMany: record("outbox.select", []),
      count: record("outbox.count", 0),
    },
  };
  const payment = loadSource("lib/payments/reconciliation.ts", {
    "@/lib/prisma": { prisma },
    "@/lib/payments/mono": { queryMonoInvoice: unexpected },
    "@/lib/payments/mono-state": { monoEvidence: unexpected },
    "@/lib/payments/transitions": { applyPaymentEvidence: unexpected, cancelPendingPayment: unexpected },
    "@/lib/payments/initialization-state": { isUnacceptedOnlineOrder: unexpected },
    "@/lib/payments/initialization": { markInitializationUncertain: unexpected },
    "./acceptance": { paymentReference: unexpected },
  });
  const notifications = loadSource("lib/notifications/outbox.ts", {
    "@/lib/prisma": { prisma },
    "./templates": { renderNotification: unexpected },
    "./settings": { getNotificationSettings: unexpected },
    "./telegram": { sendTelegramMessage: unexpected },
    "./email": { sendEmail: unexpected },
  });
  let secret = "synthetic-test-only";
  const { GET } = loadSource("app/api/cron/payments/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    "@/lib/server-env": { readServerEnv: () => secret },
    "@/lib/payments/reconciliation": payment,
    "@/lib/notifications/outbox": notifications,
  });
  const request = value => ({ headers: { get: () => value } });
  assert.equal((await GET(request(null))).status, 401);
  assert.equal(calls.length, 0);
  const response = await GET(request("Bearer " + secret));
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.deepEqual(calls.map(([name]) => name).sort(), [
    "outbox.count", "outbox.count", "outbox.count", "outbox.expire", "outbox.select",
    "payment.count", "payment.count", "payment.count", "payment.select",
  ]);
  assert.equal(calls.find(([name]) => name === "outbox.expire")[1].where.state, "SENDING");
  assert.equal(response.body.notifications.unknownTotal, 0);
  assert.equal(response.body.overdue, 0);
  calls.length = 0;
  secret = undefined;
  assert.equal((await GET(request(null))).status, 503);
  assert.equal(calls.length, 0);
});

// Deliberately a policy model. Platform alarms and database transactions are
// covered by the proposed integration acceptance, not emulated by this class.
class Coordinator {
  generation = 0;
  due = Infinity;
  sequence = 0;
  activeRunId = null;

  announce(due) {
    this.generation++;
    this.due = Math.min(this.due, due);
  }

  start() {
    const run = { id: ++this.sequence, generation: this.generation };
    this.activeRunId = run.id;
    this.due = Infinity;
    return run;
  }

  finish(run, nextDue) {
    if (run.id !== this.activeRunId) return;
    this.due = this.generation === run.generation ? nextDue : Math.min(this.due, nextDue);
    this.activeRunId = null;
  }
}

test("an empty response cannot clear a concurrent announcement or a newer run", () => {
  const coordinator = new Coordinator();
  coordinator.announce(10);
  const run = coordinator.start();
  coordinator.announce(20);
  coordinator.announce(30); // duplicate or later stale hint cannot postpone
  coordinator.finish(run, Infinity);
  assert.equal(coordinator.due, 20);
  const replacement = coordinator.start();
  coordinator.finish(run, 15);
  coordinator.finish(replacement, 25);
  coordinator.finish(replacement, Infinity);
  assert.equal(coordinator.due, 25);
});

test("a blind repair finds a committed row after lost publication or expired hint", () => {
  const committed = [5];
  const coordinator = new Coordinator();
  assert.equal(coordinator.due, Infinity);
  const repair = coordinator.start();
  const work = committed.filter(time => time <= 60);
  assert.deepEqual(work, [5]);
  coordinator.finish(repair, Infinity);
  // A pre-commit or rollback hint safely causes one empty read.
  coordinator.announce(65);
  const phantom = coordinator.start();
  coordinator.finish(phantom, Infinity);
  assert.equal(coordinator.due, Infinity);
});

test("simulated missed webhook and lost notification receipt preserve distinct outcomes", () => {
  const order = { paid: false, outbox: null };
  const verifiedProviderRead = () => {
    if (order.paid) return;
    order.paid = true;
    order.outbox = { state: "PENDING", sent: 0 };
  };
  const dispatch = () => {
    if (order.outbox.state !== "PENDING") return;
    order.outbox.state = "SENDING";
    order.outbox.sent++;
  };
  verifiedProviderRead(); // missed callback, provider status confirmed by repair
  dispatch(); // database acknowledgement lost
  verifiedProviderRead(); // delayed duplicate evidence
  dispatch(); // duplicate wake during lease
  order.outbox.state = "UNKNOWN"; // lease expires
  dispatch(); // later repair
  assert.deepEqual(order.outbox, { state: "UNKNOWN", sent: 1 });
});

const day = 86_400;
const month = 30 * day;

function periodic(minutes) {
  return Array.from({ length: month / (minutes * 60) }, (_, i) => i * minutes * 60);
}

function computeSeconds(times) {
  let end = 0;
  let active = 0;
  for (const time of [...times].filter(time => time < month).sort((a, b) => a - b)) {
    const nextEnd = Math.min(month, time + 304);
    active += Math.max(0, nextEnd - Math.max(end, time));
    end = Math.max(end, nextEnd);
  }
  return active;
}

function workload(orders, sessions, campaign = false) {
  let seed = 20261129;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const activity = [];
  const alarms = [];
  let signals = 0;
  for (let d = 0; d < 30; d++) {
    const burst = campaign && d >= 13 && d <= 15;
    const start = d * day + 9 * 3600;
    const window = (burst ? 3 : 12) * 3600;
    for (let i = 0; i < (burst ? 2000 : sessions); i++) {
      const t = start + Math.floor(random() * window);
      activity.push(t, t + 45, t + 90);
    }
    for (let i = 0; i < (burst ? 300 : orders); i++) {
      const t = start + Math.floor(random() * window);
      activity.push(t, t + 12);
      if (i % 2 !== 0) continue;
      signals += 2;
      const missed = random() < 0.05;
      if (!missed) activity.push(t + 90);
      const sweep = missed ? t + 315 : t + 110;
      // Missed webhook creates outbox after the payment pass snapshot.
      alarms.push(sweep);
      if (missed) alarms.push(sweep + 25);
    }
  }
  // Approximate 20-second coalescing, with no additional batch-cap drains.
  const coalesced = [...new Set(alarms.map(t => 20 * Math.ceil(t / 20)))];
  return { activity, alarms: coalesced, signals };
}

if (process.argv.includes("--model")) {
  const usage = times => (0.25 * computeSeconds(times) / 3600).toFixed(1);
  const rows = [[0, 2], [1, 10], [10, 50], [50, 250], [100, 500], [10, 50, true]];
  console.table(rows.map(([orders, sessions, campaign]) => {
    const { activity, alarms, signals } = workload(orders, sessions, campaign);
    return {
      orders: campaign ? "campaign" : orders,
      storefront: usage(activity),
      fixed10: usage([...activity, ...periodic(10)]),
      fixed15: usage([...activity, ...periodic(15)]),
      fixed30: usage([...activity, ...periodic(30)]),
      fixed60: usage([...activity, ...periodic(60)]),
      adaptive10: usage([...activity, ...alarms, ...periodic(10)]),
      adaptive30: usage([...activity, ...alarms, ...periodic(30)]),
      adaptive60: usage([...activity, ...alarms, ...periodic(60)]),
      ingress: signals,
      alarms: alarms.length,
      queueOps: 3 * (signals + alarms.length),
    };
  }));
}
