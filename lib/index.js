// Parallax as a library, for putting its news engine, feeds, API or MCP server inside your own
// app. Nothing here needs Electron or the website.
//
//   const { createParallax } = require("parallax-news");
//   const parallax = createParallax({ outlets: ["coindesk", "decrypt"], sections: ["crypto"] });
//   app.use(parallax.handler);                        // Express: /feeds, /api/v1 and /mcp
//   const { articles } = await parallax.news({ section: "crypto", limit: 10 });
//   const xml = await parallax.feed("crypto", "rss");
//
// See docs/INTEGRATION.md for the whole guide.
const { createNewsService, buildNews, fetchText } = require("../server/news");
const { createMarketsService } = require("../server/markets");
const { loadConfig } = require("../server/config");
const { publicHandler, packer } = require("../server/public-http");
const { handlePublic } = require("../server/api");
const { exportStatic } = require("../server/export");
const { createWatcher } = require("../server/webhooks");
const { createImageFinder } = require("../server/images");
const sections = require("../server/sections");
const formats = require("../server/formats");
const { SOURCES, REGIONS } = require("../server/sources");

// options: everything loadConfig takes (config file path as `config`, or outlets, exclude,
// extraSources, sections, customFeeds, baseUrl), plus
//   live      rebuild in the background every 3 minutes (default true)
//   images    look up article images missing from feeds (default false, it is slower)
//   dataDir   folder that keeps the lean model's evidence between runs
//   getNews   use your own edition source instead of fetching feeds
//   mount     path prefix when the handler is mounted under one, such as "/news"
function createParallax(options = {}) {
  const cfg = loadConfig({ file: options.config, ...options });
  const getNews =
    options.getNews ||
    createNewsService({ sources: cfg.sources, images: options.images ? createImageFinder() : null, live: options.live !== false, dataDir: options.dataDir || null, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
  const getMarkets = options.getMarkets || createMarketsService();
  const ctx = { getPack: packer(getNews), getMarkets, sections: cfg.sections, customFeeds: cfg.customFeeds, origin: cfg.baseUrl || undefined };
  const base = cfg.baseUrl || "http://localhost";

  // Runs any public route in process and returns its JSON.
  async function query(route) {
    const res = await handlePublic({ method: "GET", url: new URL(base + route) }, { ...ctx, origin: base });
    if (!res) throw new Error(`no route ${route}`);
    if (res.status !== 200) throw new Error(JSON.parse(res.body).error);
    return /json/.test(res.headers["Content-Type"]) ? JSON.parse(res.body) : res.body;
  }
  const qs = (params = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v != null && v !== "") p.set(k, Array.isArray(v) ? v.join(",") : String(v));
    const s = p.toString();
    return s ? "?" + s : "";
  };

  return {
    config: cfg,
    sources: cfg.sources,
    getNews,
    getPack: ctx.getPack,
    getMarkets,
    // (req, res, next) handler for http, Express, Connect and similar.
    handler: publicHandler({ ...ctx, mount: options.mount }),
    // Fetch API handler (Request in, Response out) for Next.js route handlers, Hono, Bun, Deno
    // and other runtimes built on web standards. Returns a 404 Response for other paths.
    async fetch(request) {
      const mount = (options.mount || "").replace(/\/+$/, "");
      const url = new URL(request.url);
      if (mount && url.pathname.startsWith(mount)) url.pathname = url.pathname.slice(mount.length) || "/";
      const body = request.method === "POST" ? await request.text() : undefined;
      const origin = cfg.baseUrl || new URL(request.url).origin + mount;
      const out = await handlePublic({ method: request.method, url, body }, { ...ctx, origin });
      if (!out) return new Response("Not found", { status: 404 });
      return new Response(out.status === 204 || request.method === "HEAD" ? null : out.body, { status: out.status, headers: out.headers });
    },
    query,
    sections: () => query("/api/v1/sections"),
    news: (params) => query("/api/v1/news" + qs(params)),
    stories: (params) => query("/api/v1/stories" + qs(params)),
    story: (id) => query("/api/v1/stories/" + encodeURIComponent(id)),
    search: (q, params = {}) => query("/api/v1/search" + qs({ ...params, q })),
    outlets: (params) => query("/api/v1/sources" + qs(params)),
    markets: (params) => query("/api/v1/markets" + qs(params)),
    feed: (section, format = "rss", params) => query(`/feeds/${section}.${format}` + qs(params)).then((b) => (typeof b === "string" ? b : JSON.stringify(b))),
    // One MCP JSON-RPC message (or batch) in, the reply out (null for notifications).
    async mcp(message) {
      const res = await handlePublic({ method: "POST", url: new URL(base + "/mcp"), body: typeof message === "string" ? message : JSON.stringify(message) }, { ...ctx, origin: base });
      return res.body ? JSON.parse(res.body) : null;
    },
    exportStatic: (opts = {}) => exportStatic(ctx, { baseUrl: base, ...opts }),
    watch: (opts) => createWatcher(opts)
  };
}

module.exports = {
  createParallax,
  loadConfig,
  buildNews,
  fetchText,
  publicHandler,
  packer,
  handlePublic,
  exportStatic,
  createWatcher,
  SOURCES,
  REGIONS,
  SECTIONS: sections.SECTIONS,
  buildPack: sections.buildPack,
  openPack: sections.openPack,
  parseFilters: sections.parseFilters,
  toRss: formats.toRss,
  toAtom: formats.toAtom,
  toJsonFeed: formats.toJsonFeed
};
