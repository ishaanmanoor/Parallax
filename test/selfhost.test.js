const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { execFileSync } = require("child_process");
const { buildNews, fixtureFetcher } = require("../server/news");
const { loadConfig } = require("../server/config");
const { createWatcher, kindOf, payloads } = require("../server/webhooks");
const { createParallax } = require("../lib");
const { createServer } = require("../server");

const NOW = Date.parse("2026-10-23T01:00:00Z");
let newsPromise;
const fixtureNews = () => (newsPromise ||= buildNews(fixtureFetcher(path.join(__dirname, "fixtures")), NOW));
const markets = async () => ({ updated: new Date(NOW).toISOString(), quotes: [], fearGreed: null });

test("config picks outlets, adds extra feeds and rejects bad input", () => {
  const cfg = loadConfig({ outlets: "fox,vox", extraSources: [{ id: "mine", name: "Mine", feeds: ["https://example.com/feed.xml"], beat: "crypto" }], sections: "crypto,latest" });
  assert.deepEqual(cfg.sources.map((s) => s.id), ["vox", "fox", "mine"]);
  const mine = cfg.sources.find((s) => s.id === "mine");
  assert.equal(mine.site, "example.com");
  assert.equal(mine.nonpolitical, true);
  assert.deepEqual(cfg.sections, ["crypto", "latest"]);
  assert.ok(loadConfig({ exclude: ["fox"] }).sources.every((s) => s.id !== "fox"));
  assert.throws(() => loadConfig({ outlets: "nope" }), /unknown outlet/);
  assert.throws(() => loadConfig({ sections: "gossip" }), /unknown section/);
  assert.throws(() => loadConfig({ extraSources: [{ id: "x", name: "X", feeds: ["file:///etc/passwd"] }] }), /http or https/);
  assert.throws(() => loadConfig({ extraSources: [{ id: "fox", name: "Fox", feeds: ["https://a.com/f"] }] }), /already used/);
  assert.throws(() => loadConfig({ customFeeds: [{ name: "x", lean: "up" }] }), /unknown lean/);
  assert.throws(() => loadConfig({ baseUrl: "example.com" }), /baseUrl/);
});

test("the library answers queries, feeds and MCP in process", async () => {
  const news = await fixtureNews();
  const px = createParallax({ getNews: async () => news, getMarkets: markets, customFeeds: [{ name: "right", lean: "right" }], baseUrl: "https://news.example.com" });
  const { articles } = await px.news({ section: "markets", limit: 3 });
  assert.equal(articles.length, 3);
  const rss = await px.feed("markets", "rss", { limit: 2 });
  assert.match(rss, /<rss/);
  assert.match(rss, /https:\/\/news\.example\.com\/feeds\/markets\.rss/);
  const jf = JSON.parse(await px.feed("top", "json", { limit: 2 }));
  assert.equal(jf.items.length, 2);
  const reply = await px.mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_sections", arguments: {} } });
  assert.equal(reply.result.isError, false);
  assert.equal(await px.mcp({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  await assert.rejects(px.news({ section: "gossip" }), /unknown section/);
});

test("the handler mounts under a path in another app and passes other paths on", async () => {
  const news = await fixtureNews();
  const px = createParallax({ getNews: async () => news, getMarkets: markets, mount: "/news" });
  // A stand in for an Express app: the handler runs first, then the app's own routes.
  const server = http.createServer((req, res) => px.handler(req, res, () => res.writeHead(200).end("host app")));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const feed = await fetch(base + "/news/feeds/top.rss?limit=1");
    assert.equal(feed.status, 200);
    assert.match(await feed.text(), /\/news\/feeds\/top\.rss/);
    assert.equal(await (await fetch(base + "/about")).text(), "host app");
  } finally {
    server.close();
  }
});

test("the fetch handler works with web standard Request and Response", async () => {
  const news = await fixtureNews();
  const px = createParallax({ getNews: async () => news, getMarkets: markets, mount: "/api/parallax" });
  const res = await px.fetch(new Request("https://app.example.com/api/parallax/api/v1/news?section=markets&limit=2"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).articles.length, 2);
  const mcp = await px.fetch(new Request("https://app.example.com/api/parallax/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }));
  assert.deepEqual(await mcp.json(), { jsonrpc: "2.0", id: 1, result: {} });
  const feed = await (await px.fetch(new Request("https://app.example.com/api/parallax/feeds/top.rss?limit=1"))).text();
  assert.match(feed, /app\.example\.com\/api\/parallax\/feeds\/top\.rss/);
  assert.equal((await px.fetch(new Request("https://app.example.com/other"))).status, 404);
});

test("headless mode serves only the public routes, and sections can be limited", async () => {
  const news = await fixtureNews();
  const server = createServer({ getNews: async () => news, getMarkets: markets, headless: true, sections: ["markets", "latest"], customFeeds: [{ name: "fox-only", filters: { source: "fox" } }] });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await (await fetch(base + "/health")).json()).ok, true);
    assert.equal((await fetch(base + "/index.html")).status, 404);
    assert.equal((await fetch(base + "/api/news")).status, 404);
    assert.equal((await fetch(base + "/feeds/markets.rss")).status, 200);
    assert.equal((await fetch(base + "/feeds/politics.rss")).status, 400);
    const sections = await (await fetch(base + "/api/v1/sections")).json();
    assert.deepEqual(sections.sections.map((s) => s.id), ["latest", "markets"]);
    const custom = await (await fetch(base + "/feeds/custom/fox-only.json")).json();
    assert.ok(custom.items.length > 0 && custom.items.every((i) => i.authors[0].name === "Fox News"));
    assert.equal((await fetch(base + "/feeds/custom/nope.rss")).status, 404);
  } finally {
    server.close();
  }
});

test("static export writes every feed and snapshot", async () => {
  const news = await fixtureNews();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "parallax-export-"));
  try {
    const px = createParallax({ getNews: async () => news, getMarkets: markets, sections: ["markets", "top"], customFeeds: [{ name: "neg", tone: "negative" }], baseUrl: "https://static.example.com" });
    const res = await px.exportStatic({ out, formats: ["rss", "json"] });
    for (const f of ["feeds/markets.rss", "feeds/top.json", "feeds/custom/neg.rss", "api/v1/news/markets.json", "api/v1/stories/top.json", "api/v1/sections.json", "api/v1/sources.json", "feeds/index.json", "index.html"]) {
      assert.ok(fs.existsSync(path.join(out, f)), f);
      assert.ok(res.files.includes(f), f);
    }
    assert.ok(!fs.existsSync(path.join(out, "feeds/politics.rss")));
    assert.match(fs.readFileSync(path.join(out, "feeds/markets.rss"), "utf8"), /static\.example\.com/);
    assert.ok(!fs.readdirSync(path.join(out, "feeds")).some((f) => f.endsWith(".tmp")));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("webhooks format for Discord, Slack and JSON and send each article once", async () => {
  assert.equal(kindOf("https://discord.com/api/webhooks/1/x"), "discord");
  assert.equal(kindOf("https://hooks.slack.com/services/x"), "slack");
  assert.equal(kindOf("https://example.com/in"), "json");
  const article = (id) => ({ id, title: "T" + id, link: "https://a.com/" + id, leanLabel: "Center", source: { name: "Outlet" } });
  const many = Array.from({ length: 7 }, (_, i) => article(String(i)));
  const discord = payloads("discord", many, "x");
  assert.equal(discord.length, 2);
  assert.ok(discord.every((p) => p.content.length < 2000 && p.allowed_mentions));
  assert.ok(payloads("slack", many, "x")[0].text.includes("*Outlet*"));

  let feed = [article("a"), article("b")];
  const sent = [];
  const watcher = createWatcher({ webhook: "https://example.com/in", backfill: 1, fetchArticles: async () => feed, send: async (url, init) => (sent.push(JSON.parse(init.body)), { ok: true, status: 200 }) });
  assert.equal(await watcher.tick(), 1, "first run only sends the backfill");
  assert.equal(await watcher.tick(), 0, "nothing new");
  feed = [article("c"), ...feed];
  assert.equal(await watcher.tick(), 1);
  assert.deepEqual(sent.map((p) => p.articles.map((a) => a.id)), [["a"], ["c"]]);
});

test("the CLI prints help and rejects unknown outlets", () => {
  const cli = path.join(__dirname, "..", "bin", "parallax.js");
  assert.match(execFileSync(process.execPath, [cli, "help"], { encoding: "utf8" }), /parallax <command>/);
  assert.throws(() => execFileSync(process.execPath, [cli, "news", "--outlets", "nope"], { encoding: "utf8", stdio: "pipe" }), /unknown outlet/);
});
