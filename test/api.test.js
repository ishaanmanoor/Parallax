const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { buildNews, fixtureFetcher } = require("../server/news");
const { buildPack, openPack, parseFilters, parseSince, SECTION_IDS } = require("../server/sections");
const { SOURCES } = require("../server/sources");
const { createServer } = require("../server");

const NOW = Date.parse("2026-10-23T01:00:00Z");
let newsPromise;
const fixtureNews = () => (newsPromise ||= buildNews(fixtureFetcher(path.join(__dirname, "fixtures")), NOW));

async function withServer(fn) {
  const news = await fixtureNews();
  const server = createServer({ getNews: async () => news, getMarkets: async () => ({ updated: new Date(NOW).toISOString(), quotes: [], fearGreed: null }) });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base, news);
  } finally {
    server.close();
  }
}

const rpc = (base, body) => fetch(base + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("sources have unique ids and known beats", () => {
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length);
  const beats = new Set(["tech", "science", "health", "sports", "culture", "crypto", "climate"]);
  for (const s of SOURCES) if (s.beat) assert.ok(beats.has(s.beat), `${s.id} has beat ${s.beat}`);
  assert.ok(SOURCES.length >= 140);
});

test("the pack keeps every article and story and sorts articles newest first", async () => {
  const news = await fixtureNews();
  const pack = openPack(buildPack(news));
  assert.equal(pack.header.articleCount, news.articleCount);
  assert.equal(pack.header.storyCount, news.clusters.length);
  const all = pack.articles(parseFilters({ limit: 1000 }, { maxLimit: 1000 }));
  assert.equal(all.length, news.articleCount);
  for (let i = 1; i < all.length; i++) assert.ok((all[i - 1].published || "") >= (all[i].published || ""));
  const story = pack.story(news.clusters[0].id);
  assert.equal(story.articles.length, news.clusters[0].articles.length);
});

test("section and lean filters only return matching articles", async () => {
  const pack = openPack(buildPack(await fixtureNews()));
  const markets = pack.articles(parseFilters({ section: "markets", limit: 200 }));
  assert.ok(markets.length > 0);
  assert.ok(markets.every((a) => a.sections.includes("markets")));
  const right = pack.articles(parseFilters({ lean: "right", limit: 200 }));
  assert.ok(right.length > 0);
  assert.ok(right.every((a) => a.lean === "right"));
  const fox = pack.articles(parseFilters({ source: "fox", limit: 200 }));
  assert.ok(fox.length > 0 && fox.every((a) => a.source.id === "fox"));
  const word = fox[0].title.split(/\s+/).find((w) => w.length > 5).toLowerCase();
  const hits = pack.articles(parseFilters({ q: word, limit: 200 }));
  assert.ok(hits.length > 0 && hits.every((a) => (a.title + " " + a.summary + " " + a.source.name).toLowerCase().includes(word)));
});

test("bad filters fail with a clear message", () => {
  assert.throws(() => parseFilters({ section: "gossip" }), /unknown section/);
  assert.throws(() => parseFilters({ lean: "up" }), /unknown lean/);
  assert.throws(() => parseFilters({ region: "mars" }), /unknown region/);
  assert.throws(() => parseFilters({ since: "soon" }), /since/);
  assert.equal(parseSince("2h", NOW), new Date(NOW - 2 * 36e5).toISOString());
  assert.equal(parseFilters({ region: "Asia-Pacific" }).regions[0], "asia-pacific");
});

test("feeds come as RSS, Atom and JSON Feed", async () => {
  await withServer(async (base) => {
    const rss = await fetch(base + "/feeds/markets.rss?limit=5");
    assert.equal(rss.status, 200);
    assert.match(rss.headers.get("content-type"), /rss\+xml/);
    const xml = await rss.text();
    assert.match(xml, /^<\?xml/);
    assert.equal((xml.match(/<item>/g) || []).length, 5);
    assert.ok(!/<title>[^<]*&(?!amp;|lt;|gt;|quot;)/.test(xml), "titles are escaped");

    const atom = await (await fetch(base + "/feeds/top.atom?limit=3")).text();
    assert.equal((atom.match(/<entry>/g) || []).length, 3);
    const jf = await (await fetch(base + "/feeds/politics.json?limit=4")).json();
    assert.equal(jf.version, "https://jsonfeed.org/version/1.1");
    assert.ok(jf.items.length > 0 && jf.items.length <= 4);
    assert.equal((await fetch(base + "/feeds/politics.pdf")).status, 404);
    assert.equal((await fetch(base + "/feeds/gossip.rss")).status, 400);
  });
});

test("the JSON API lists sections, articles, stories and sources", async () => {
  await withServer(async (base, news) => {
    const sections = await (await fetch(base + "/api/v1/sections")).json();
    assert.deepEqual(sections.sections.map((s) => s.id), SECTION_IDS);
    const res = await fetch(base + "/api/v1/news?section=latest&limit=3");
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal((await res.json()).articles.length, 3);
    const stories = await (await fetch(base + "/api/v1/stories?limit=2")).json();
    assert.equal(stories.stories.length, 2);
    const story = await (await fetch(base + "/api/v1/stories/" + stories.stories[0].id)).json();
    assert.ok(story.story.articles.length >= 1);
    assert.equal((await fetch(base + "/api/v1/stories/nope")).status, 404);
    assert.equal((await fetch(base + "/api/v1/search")).status, 400);
    const sources = await (await fetch(base + "/api/v1/sources")).json();
    assert.equal(sources.count, news.sources.length);
    const spec = await (await fetch(base + "/openapi.json")).json();
    assert.equal(spec.openapi, "3.1.0");
    assert.match(await (await fetch(base + "/llms.txt")).text(), /\/mcp/);
  });
});

test("the MCP endpoint speaks JSON-RPC", async () => {
  await withServer(async (base) => {
    const init = await (await rpc(base, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } })).json();
    assert.equal(init.result.protocolVersion, "2025-03-26");
    assert.equal(init.result.serverInfo.name, "parallax");
    assert.equal((await rpc(base, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);

    const list = await (await rpc(base, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    const names = list.result.tools.map((t) => t.name);
    for (const n of ["get_news", "get_top_stories", "get_story", "search_news", "list_sections", "list_sources", "get_markets", "get_feed_url"]) assert.ok(names.includes(n), n);

    const call = await (await rpc(base, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_news", arguments: { section: "markets", limit: 2 } } })).json();
    assert.equal(call.result.isError, false);
    assert.equal(call.result.structuredContent.articles.length, 2);
    assert.deepEqual(JSON.parse(call.result.content[0].text), call.result.structuredContent);

    const bad = await (await rpc(base, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_news", arguments: { section: "gossip" } } })).json();
    assert.equal(bad.result.isError, true);
    const batch = await (await rpc(base, [{ jsonrpc: "2.0", id: 5, method: "ping" }, { jsonrpc: "2.0", id: 6, method: "nope" }])).json();
    assert.deepEqual(batch[0], { jsonrpc: "2.0", id: 5, result: {} });
    assert.equal(batch[1].error.code, -32601);
    assert.equal((await fetch(base + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" })).status, 400);
    assert.equal((await fetch(base + "/mcp")).status, 405);
  });
});
