import { distribution } from "./http.mjs";

export async function profileNavigation({ size, signedIn, evaluate, go, fill, submit, until }) {
  const samples = [];
  const paint = [];
  const selector = "#catalog-product-search";
  const card = '.sf-product-card a[href="/product/qa-cat"]';
  const target = size > 7 && !signedIn ? "Synthetic catalog" : "QA";
  const slug = size > 7 && !signedIn ? "dev-catalog" : "qa";
  const pending = "document.querySelector('.sf-catalog-filters')?.getAttribute('aria-busy') === 'true'";
  const param = name => `new URLSearchParams(location.search).get(${JSON.stringify(name)})`;
  const condition = (expression, label) => until(() => evaluate(expression), label);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const select = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  const category = (label, value) => {
    if (signedIn) return select(".sf-mobile-category-filter select", value);
    return evaluate(`[...document.querySelectorAll('.sf-primary-category-chips button')].find(
      el => ${label ? `el.textContent.trim() === ${JSON.stringify(label)}` : "el === document.querySelector('.sf-primary-category-chips button')"}).click()`);
  };
  const suggestion = async value => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await fill(selector, value);
  };
  async function measure(step, action, done, acknowledgement = done) {
    await evaluate(`window.qaPerfAck = null; window.qaPerfStarted = performance.now();
      window.qaPerfObserver?.disconnect();
      window.qaPerfObserver = new MutationObserver(() => {
        if (window.qaPerfAck === null && (${acknowledgement})) window.qaPerfAck = performance.now();
      });
      window.qaPerfObserver.observe(document.body, { subtree: true, childList: true, attributes: true });`);
    await action();
    await condition(done, step);
    samples.push({ step, ...await evaluate(`(() => {
      const start = window.qaPerfStarted, end = performance.now();
      const resources = performance.getEntriesByType("resource").filter(entry => entry.startTime >= start && entry.startTime <= end);
      const suggestion = resources.find(entry => new URL(entry.name).pathname === "/api/products/suggestions");
      window.qaPerfObserver.disconnect();
      return { elapsedMs: end - start, acknowledgementMs: (window.qaPerfAck ?? end) - start,
        requests: resources.length, bytes: resources.reduce((sum, entry) => sum + entry.transferSize, 0),
        scriptBytes: resources.filter(entry => entry.initiatorType === "script").reduce((sum, entry) => sum + entry.transferSize, 0),
        imageBytes: resources.filter(entry => entry.initiatorType === "img").reduce((sum, entry) => sum + entry.transferSize, 0),
        cartRequests: resources.filter(entry => new URL(entry.name).pathname === "/api/customer-cart").length,
        suggestionTtfbMs: suggestion ? suggestion.responseStart - suggestion.startTime : null };
    })()`) });
  }
  for (let i = 0; i < 5; i++) {
    // Discard the prior React state without discarding the browser cache.
    await go("/catalog");
    await evaluate(`window.qaPaint = { lcp: null, layoutShiftSum: 0 };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.qaPaint.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.qaPaint.layoutShiftSum += entry.value;
      }).observe({ type: "layout-shift", buffered: true });`);
    await measure("category", () => category(target, slug),
      `${param("category")} === ${JSON.stringify(slug)} && !!document.querySelector('.sf-catalog-category') && !(${pending})`, pending);
    await measure("clearCategory", () => category(null, ""),
      `${param("category")} === null && !document.querySelector('.sf-catalog-category') && !(${pending})`, pending);
    const match = slug => `!!document.querySelector('[role=listbox] a[href="/product/${slug}"]')`;
    const expanded = "document.querySelector('[role=combobox]')?.getAttribute('aria-expanded') === 'true'";
    await measure("autocomplete", () => suggestion("Cat"), match("qa-cat"), expanded);
    await measure("alternateSuggestion", () => suggestion("Col"), match("qa-colors"), expanded);
    await measure("repeatSuggestion", () => suggestion("Cat"), match("qa-cat"), expanded);
    const cardVisible = `!!document.querySelector(${JSON.stringify(card)})`;
    await measure("search", () => submit("form[role=search]"), `${param("q")} === "Cat" && ${cardVisible} && !(${pending})`, pending);
    await measure("sort", () => select(".sf-filter-row label:last-child select", "price_asc"),
      `${param("sort")} === "price_asc" && ${cardVisible} && !(${pending})`, pending);
    const product = 'location.pathname === "/product/qa-cat" && !!document.querySelector("main h1")';
    await measure("product", () => click(card), product);
    await evaluate("history.back()");
    await condition(`location.pathname === "/catalog" && ${cardVisible}`, "return from first product visit");
    await measure("repeatProduct", () => click(card), product);
    paint.push(await evaluate("window.qaPaint"));
  }
  const journeys = {};
  for (const step of new Set(samples.map(row => row.step))) {
    const rows = samples.filter(row => row.step === step);
    journeys[step] = Object.fromEntries(["elapsedMs", "acknowledgementMs", "requests", "cartRequests", "bytes", "scriptBytes", "imageBytes", "suggestionTtfbMs"]
      .map(metric => [metric, distribution(rows.map(row => row[metric]).filter(Number.isFinite))]));
  }
  return { size, signedIn, journeys, samples, paint };
}
