const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createNewsService, fetchText } = require("../server/news");
const { createServer } = require("../server");
const { isPublicUrl, publicLookup } = require("../server/images");

const XML = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Harbour bridge reopens after repairs</title><link>https://feeds.example.com/a</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;

async function withServer(options, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "parallax-feeds-"));
  const getNews = createNewsService({ fetcher: async () => XML, images: null, live: false, sources: [] });
  const server = createServer({ getNews, sources: [], getMarkets: async () => ({}), dataDir, ...options });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`, getNews, dataDir);
  } finally {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
const put = (base, feeds) => fetch(base + "/api/feeds", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feeds }) });

test("a feed added in the app joins the news and is saved", () =>
  withServer({ desktop: true }, async (base, getNews, dataDir) => {
    assert.deepEqual(await (await fetch(base + "/api/feeds")).json(), { feeds: [] });
    const res = await put(base, [{ name: "Harbour Times", url: "https://feeds.example.com/rss", lean: null }]);
    assert.equal(res.status, 200);
    const news = await (await fetch(base + "/api/news")).json();
    assert.equal(news.clusters[0].articles[0].source.name, "Harbour Times");
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, "feeds.json"), "utf8")).length, 1);
  }));

test("bad feed addresses and foreign host names are refused", () =>
  withServer({ desktop: true }, async (base) => {
    assert.equal((await put(base, [{ name: "x", url: "file:///etc/passwd" }])).status, 400);
    const status = await new Promise((r) => http.get(base + "/api/feeds", { headers: { host: "attacker.example" } }, (res) => r(res.statusCode)));
    assert.equal(status, 403);
  }));

test("other websites and reverse proxies are refused on every route", () =>
  withServer({ desktop: true }, async (base) => {
    const status = (headers, route) => new Promise((r) => http.get(base + route, { headers }, (res) => (res.resume(), r(res.statusCode))));
    for (const route of ["/api/news", "/api/v1/articles", "/feeds"]) {
      assert.equal(await status({ origin: "https://attacker.example" }, route), 403, route);
      assert.equal(await status({ "x-forwarded-for": "203.0.113.9" }, route), 403, route);
    }
    assert.equal(await status({ origin: "http://localhost:3000" }, "/api/news"), 200);
  }));

test("an added feed cannot redirect the server to another private host", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/away") return res.writeHead(302, { location: "http://192.168.0.1/admin" }).end();
    if (req.url === "/dot") return res.writeHead(302, { location: `http://localhost.:${server.address().port}/feed` }).end();
    if (req.url === "/near") return res.writeHead(302, { location: "/feed" }).end();
    res.end(XML);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(await fetchText(base + "/near", { own: true }), XML);
    await assert.rejects(fetchText(base + "/away", { own: true }), /blocked redirect/);
    await assert.rejects(fetchText(base + "/dot", { own: true }), /blocked redirect/);
  } finally {
    server.close();
  }
});

test("private addresses are recognised however they are written or resolved", async () => {
  for (const u of ["http://localhost./", "http://127.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://[fea0::1]/", "http://192.168.1.1./"]) assert.equal(isPublicUrl(u), false, u);
  for (const u of ["https://example.com/", "http://93.184.216.34/", "http://[2606:4700::1111]/"]) assert.equal(isPublicUrl(u), true, u);
  await assert.rejects(new Promise((ok, no) => publicLookup("localhost", { all: true }, (err, list) => (err ? no(err) : ok(list)))), /blocked private address/);
});

test("a server that is not local has no feed endpoint", () =>
  withServer({}, async (base) => {
    assert.equal((await put(base, [])).status >= 400, true);
    assert.equal((await fetch(base + "/api/feeds")).status, 404);
  }));
