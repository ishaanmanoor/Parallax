const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createNewsService } = require("../server/news");
const { createServer } = require("../server");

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

test("a server that is not local has no feed endpoint", () =>
  withServer({}, async (base) => {
    assert.equal((await put(base, [])).status >= 400, true);
    assert.equal((await fetch(base + "/api/feeds")).status, 404);
  }));
