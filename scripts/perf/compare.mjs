import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [beforeId, afterId] = process.argv.slice(2);
const root = join("coverage", "qa-auto-01");
const folder = id => {
  assert.match(id ?? "", /^[a-f0-9-]{36}$/);
  return join(root, id);
};
const read = (id, ...path) => JSON.parse(readFileSync(join(folder(id), ...path), "utf8"));
const before = read(beforeId, "http.json");
const after = read(afterId, "http.json");
assert.deepEqual(before.results.map(row => row.products), after.results.map(row => row.products));
const value = n => n == null ? "–" : Number(n.toFixed(2));
const comparable = (a, b) => `${value(a)} → ${value(b)}`;
const change = (a, b) => a == null || b == null ? "–" : `${value(b - a)} ms (${a === 0 ? "–" : value(100 * (b - a) / a) + "%"})`;
const report = [
  "# PERF-01 comparison", "",
  `Baseline \`${beforeId}\` · candidate \`${afterId}\`.`, "",
  "## HTTP and PostgreSQL", "",
  "Fifteen serial local HTTP samples per route and size. The first response is tracked separately per route. Negative deltas are faster.", "",
  "| Products | Route | First TTFB ms | Warm TTFB p50 ms | Change p50 | Warm TTFB p95 ms | SQL statements / request | PostgreSQL execution ms / request |",
  "| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
];
for (const a of before.results) {
  const b = after.results.find(row => row.size === a.size);
  for (const [route, x] of Object.entries(a.http)) {
    const y = b.http[route];
    report.push(`| ${a.products} | ${route} | ${comparable(x.first.headersMs, y.first.headersMs)} | ${comparable(x.ttfbMs.p50, y.ttfbMs.p50)} | ${change(x.ttfbMs.p50, y.ttfbMs.p50)} | ${comparable(x.ttfbMs.p95, y.ttfbMs.p95)} | ${comparable(x.statementsPerRequest, y.statementsPerRequest)} | ${comparable(x.pgExecMsPerRequest, y.pgExecMsPerRequest)} |`);
  }
}
report.push("", "## Browser journeys", "",
  "Five samples per track. Anonymous desktop EN and signed-in mobile UA are distinct scenarios.", "",
  "| Products | Track | Step | Content p50 ms | Change p50 | Content p95 ms | Acknowledgement p50 ms | Requests p50 | Cart reads p50 |",
  "| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const { size, products } of before.results) {
  for (const [id, track] of [["PERF-01A", "Desktop EN guest"], ["PERF-01B", "Mobile UA account"]]) {
    const a = read(beforeId, `${id}-${size}`, "metrics.json");
    const b = read(afterId, `${id}-${size}`, "metrics.json");
    for (const [step, x] of Object.entries(a.journeys)) {
      const y = b.journeys[step];
      report.push(`| ${products} | ${track} | ${step} | ${comparable(x.elapsedMs.p50, y.elapsedMs.p50)} | ${change(x.elapsedMs.p50, y.elapsedMs.p50)} | ${comparable(x.elapsedMs.p95, y.elapsedMs.p95)} | ${comparable(x.acknowledgementMs.p50, y.acknowledgementMs.p50)} | ${comparable(x.requests.p50, y.requests.p50)} | ${comparable(x.cartRequests.p50, y.cartRequests.p50)} |`);
    }
  }
}
const target = join(folder(afterId), "comparison.md");
writeFileSync(target, report.join("\n") + "\n");
console.log(target);
