import assert from "node:assert/strict";

export function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => Number(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]?.toFixed(2) ?? 0);
  return { n: sorted.length, p50: percentile(.5), p95: percentile(.95) };
}

const plans = {
  catalog: { match: /FROM "public"\."Product" WHERE .*ORDER BY .*"createdAt" DESC/, args: ["true", "12", "0"] },
  sort: { match: /LEFT JOIN LATERAL/, args: [
    "'LEGACY'", "U&'\\0420\\043e\\0437\\043c\\0456\\0440','Size'", "0", "99999999.99", "0", "99999999.99", "'SIMPLE'",
    "0", "99999999.99", "1", "1", "1", "true", "12", "0",
  ] },
  suggestions: { match: /FROM "public"\."Product" WHERE .*ILIKE/, args: ["true", "'%cat%'", "'%cat%'", "6", "0"] },
};

async function explain(sql, query, args) {
  assert.match(query, /^\s*SELECT\s/i);
  assert.ok(!query.includes(";"), "Expected an observed read statement");
  const bound = query.replace(/\$(\d+)/g, (_, parameter) => {
    const value = args[Number(parameter) - 1];
    assert.ok(value, "Unexpected parameter in plan fixture");
    return value;
  });
  const result = await sql(["-qAt", "-c", `BEGIN READ ONLY; SET LOCAL ROLE app_3dkid;
    SET LOCAL statement_timeout='5s'; EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${bound}; ROLLBACK;`]);
  return JSON.parse(result.trim())[0];
}

export async function profileHttp(origin, sql, size) {
  assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  const routes = {
    homepage: "/", catalog: "/catalog", category: size > 7 ? "/catalog?category=dev-toys" : "/catalog?category=qa",
    sort: "/catalog?sort=price_asc", search: "/catalog?q=Cat", product: "/product/qa-colors",
    suggestions: "/api/products/suggestions?q=cat&locale=en",
  };
  const stats = async () => JSON.parse((await sql(["-At", "-c", `
    SELECT coalesce(json_agg(json_build_object('id', queryid::text, 'query', query, 'calls', calls,
      'exec', total_exec_time, 'rows', rows)), '[]')
    FROM public.pg_stat_statements WHERE userid = 'app_3dkid'::regrole AND dbid = (
      SELECT oid FROM pg_database WHERE datname = current_database())`])).trim());
  const delta = (before, after) => {
    const previous = new Map(before.map(entry => [entry.id, entry]));
    return after.map(({ id, query, calls, exec, rows }) => {
      const old = previous.get(id);
      return { query, calls: calls - (old?.calls ?? 0), rows: rows - (old?.rows ?? 0), execMs: Number((exec - (old?.exec ?? 0)).toFixed(4)) };
    }).filter(entry => entry.calls > 0).sort((a, b) => b.execMs - a.execMs);
  };
  const results = {};
  for (const [name, path] of Object.entries(routes)) {
    const request = async () => {
      const started = performance.now();
      const response = await fetch(origin + path, { headers: { cookie: "locale=en", "accept-encoding": "identity" }, redirect: "manual" });
      const headersMs = performance.now() - started;
      const bytes = (await response.arrayBuffer()).byteLength;
      assert.equal(response.status, 200, name);
      return { headersMs, totalMs: performance.now() - started, bytes };
    };
    const before = await stats();
    const first = await request();
    const warmed = await stats();
    const samples = [];
    for (let i = 0; i < 15; i++) samples.push(await request());
    const queries = delta(warmed, await stats());
    const count = queries.reduce((total, entry) => total + entry.calls, 0);
    results[name] = { first, firstQueries: delta(before, warmed),
      ttfbMs: distribution(samples.map(row => row.headersMs)), totalMs: distribution(samples.map(row => row.totalMs)),
      documentBytes: distribution(samples.map(row => row.bytes)), statementsPerRequest: count / samples.length,
      pgExecMsPerRequest: queries.reduce((total, entry) => total + entry.execMs, 0) / samples.length, queries };
  }
  for (const [name, { match, args }] of Object.entries(plans)) {
    const statement = results[name].queries.find(({ query }) => match.test(query.replace(/\s+/g, " ")));
    assert.ok(statement, "Missing observed query for " + name);
    results[name].plan = await explain(sql, statement.query, args);
  }
  return results;
}
