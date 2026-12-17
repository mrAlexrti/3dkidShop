import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assertLocalTooling } from "../../src/lib/environment.mjs";
import { cases, external, knownPriorities } from "./cases.mjs";

const { values } = parseArgs({ options: {
  area: { type: "string", multiple: true }, id: { type: "string", multiple: true },
  failed: { type: "boolean" }, list: { type: "boolean" },
  "perf-label": { type: "string" },
  "perf-reuse-build": { type: "boolean" },
} });
const root = fileURLToPath(new URL("../../", import.meta.url));
const reports = join(root, "coverage", "qa-auto-01");
const latest = join(reports, "latest.json");
const areas = values.area ?? [];
const ids = values.id ?? [];
const perfLabel = values["perf-label"];
if (perfLabel) {
  assert.match(perfLabel, /^[a-z0-9-]{1,24}$/);
  assert.ok(!areas.length && !ids.length && !values.failed, "Use --perf-label on its own.");
  ids.push("PERF-01A", "PERF-01B");
}
assert.ok(areas.every(area => cases.some(row => row.area === area)), "Use --list for valid QA areas.");
assert.ok(ids.every(id => cases.some(row => row.id === id)), "Use --list for valid QA IDs.");
if (values.list) {
  for (const row of cases) console.log(`${row.id}\t${row.area}\t${row.qa ?? "PERF preparation"}\t${row.expected}`);
  process.exit(0);
}
assertLocalTooling(process.env);
const currentSources = cases.map(({ id }) => id);
if (values.failed) {
  assert.ok(!areas.length && !ids.length, "--failed uses the previous report by itself.");
  const last = JSON.parse(readFileSync(latest, "utf8"));
  const retry = last.scenarios.filter(row => row.status === "FAIL" ||
    (last.harness.exitCode !== 0 && row.status === "BLOCKED" && last.selected.includes(row.id)));
  ids.push(...retry.filter(row => currentSources.includes(row.id)).map(row => row.id));
  if (!ids.length) {
    assert.equal(last.harness.exitCode, 0, "Previous harness failed outside scenario assertions. Rerun with --area or no filter.");
    console.log("Previous QA run has no unexpected failures to rerun.");
    process.exit(0);
  }
}
const selected = cases.filter(row => (!areas.length && !ids.length) || areas.includes(row.area) || ids.includes(row.id));
assert.ok(selected.length, "No QA scenarios selected");

const run = randomUUID();
const folder = join(reports, run);
mkdirSync(folder, { recursive: true });
const logPath = join(folder, "harness.log");
const log = createWriteStream(logPath);
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(SystemRoot|WINDIR|COMSPEC|PATH|PATHEXT|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|LANG|BATCH19_PG_BIN|BATCH19_EDGE)$/i.test(key)));
const preload = resolve(root, "scripts/development/no-dotenv.cjs").replaceAll("\\", "/");
const stages = [...new Set(selected.map(row => row.group))];
const browserCases = selected.filter(row => row.group === "focused").map(row => row.id);
const fixtureCases = selected.filter(row => row.group === "fixture").map(row => row.id);
const accountOnly = selected.every(row => row.group === "account-security" ||
  (row.group === "focused" && ["auth", "account"].includes(row.area)));
const needsCommerceFixture = selected.some(row => !["UX-15-16", "PRELAUNCH-02", "UX-17-18", "FINAL-RECONCILIATION", "FINAL-GALLERY", "EXTENDED-SIZE", "NOTIFICATION-FINAL", "ADMIN-RECIPIENT", "NP-WAYBILL", "NP-MANUAL-RECOVERY"].includes(row.id));
// Existing shared journeys are integration groups. Filtering retains every assertion in the group.
const childArgs = ["scripts/rehearse-batch19-customer-account.mjs", ...(!accountOnly && needsCommerceFixture ? ["--commerce-regression"] : []), "--ux07", "--seo01", "--brand01a",
  `--qa-run=${run}`, `--qa-stages=${stages.join(",")}`, `--qa-cases=${browserCases.join(",")}`, `--qa-fixtures=${fixtureCases.join(",")}`];
if (!stages.includes("browser") && !browserCases.length) childArgs.push("--database-only");
if (perfLabel) childArgs.push(`--perf-label=${perfLabel}`);
if (values["perf-reuse-build"]) {
  assert.ok(perfLabel, "--perf-reuse-build requires a performance label.");
  childArgs.push("--reuse-build");
}
const started = new Date().toISOString();
console.log(`QA ${run}. Selected ${selected.length} scenarios from ${stages.join(", ")}.`);
const child = spawn(process.execPath, childArgs, {
  cwd: root, env: { ...safeEnv, NODE_OPTIONS: "--use-system-ca --require " + JSON.stringify(preload) },
  windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
});
for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", chunk => log.write(chunk));
}
const execution = await new Promise(resolveExecution => {
  let spawnError;
  child.on("error", error => { spawnError = error.code ?? "SPAWN_FAILED"; });
  child.on("close", (code, signal) => log.end(() => resolveExecution({ exitCode: code, signal, spawnError })));
});
const lines = readFileSync(logPath, "utf8").split(/\r?\n/);
const observed = new Map();
for (const line of lines) {
  const markerAt = line.indexOf("QA_RESULT ");
  if (markerAt < 0) continue;
  try {
    const outcome = JSON.parse(line.slice(markerAt + 10));
    if (browserCases.includes(outcome.id) || fixtureCases.includes(outcome.id) ||
        (stages.includes("browser") && cases.some(row => row.group === "browser" && row.id === outcome.id))) {
      observed.set(outcome.id, outcome);
    }
  } catch {
    // A terminated child may leave a partial record. Leave its case BLOCKED.
  }
}
const asked = new Set(selected.map(row => row.id));
const localEnvironment = "Disposable local PostgreSQL, restricted app role and synthetic fixtures";
const scenarios = cases.map(({ id, marker, group, ...row }) => {
  const environment = group === "database" || group === "account-security" ? localEnvironment : group === "fixture" ? "Isolated synthetic component or server fixture"
    : localEnvironment + ", Edge Chromium and mocked providers";
  const base = { id, ...row, group, environment };
  const verified = marker && lines.find(line => line.trimStart().startsWith(marker));
  if (observed.has(id)) return { ...base, ...observed.get(id) };
  if (verified) return { ...base, status: "PASS", actual: verified.trim(), evidence: "harness.log" };
  if (!asked.has(id)) return { ...base, status: "NOT TESTED", actual: "Outside the selected scenario groups." };
  return { ...base, status: "BLOCKED", actual: "No completion marker. See the failed prerequisite or shared journey in the harness log.", evidence: "harness.log" };
});
const failedBeforeCompletion = execution.exitCode !== 0 &&
  (!scenarios.some(row => row.status === "FAIL") || scenarios.some(row => asked.has(row.id) && row.status === "BLOCKED"));
if (failedBeforeCompletion) {
  scenarios.push({ id: "HARNESS-01", qa: null, area: "infrastructure", group: "harness", environment: localEnvironment,
    status: "FAIL", expected: "Complete all selected QA prerequisites and journeys.",
    actual: `Harness stopped with exit code ${execution.exitCode ?? "unavailable"}.`, evidence: "harness.log" });
}
scenarios.push(...external.map(row => ({ ...row, environment: row.id === "LEGACY-01" ? "Historical in-memory fixture"
  : row.id === "LIVE-05" ? "Local browser compatibility" : "Operator or external provider" })));
for (const row of scenarios) {
  if (row.status === "KNOWN FAIL") row.priority = knownPriorities[row.id];
  if (row.status === "FAIL") row.priority = "Triage before release";
}
const counts = Object.fromEntries(["PASS", "FAIL", "KNOWN FAIL", "BLOCKED", "NOT TESTED"].map(status =>
  [status, scenarios.filter(row => row.status === status).length]));
const report = { run, started, finished: new Date().toISOString(), selected: [...asked],
  harness: execution, counts, scenarios };
const json = JSON.stringify(report, null, 2);
writeFileSync(join(folder, "report.json"), json);
writeFileSync(latest, json);
const cell = (value) => String(value ?? "—").replaceAll("|", "\\|").replaceAll("\n", " ");
const table = scenarios.map(row => [row.id, row.qa, row.status, row.priority, row.environment, row.expected, row.actual, row.evidence].map(cell).join(" | "));
writeFileSync(join(folder, "report.md"), [
  "# QA-AUTO-01 run " + run, "", ...Object.entries(counts).map(([key, count]) => `- ${key} ${count}`), "",
  "Shared integration groups can report assertions beyond the selected area. External evidence remains separate from automated checks.", "",
  "ID | QA | Status | Priority | Environment | Expected | Actual | Evidence", "--- | --- | --- | --- | --- | --- | --- | ---",
  ...table, "",
].join("\n"));
console.log(JSON.stringify(counts) + "\nReports: " + folder);
if (execution.exitCode !== 0 || scenarios.some(row => row.status === "FAIL" || (asked.has(row.id) && row.status === "BLOCKED"))) process.exitCode = 1;
