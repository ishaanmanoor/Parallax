// The public API for AI agents, feed readers and automations: JSON endpoints under /api/v1,
// RSS, Atom and JSON feeds under /feeds, an OpenAPI description, llms.txt and the MCP
// endpoint at /mcp. Shared by the Node server and the Cloudflare Worker. The hosted copy runs
// on the website, so none of it needs the desktop app to be open.
//
// handlePublic takes a plain request ({ method, url, body }) and a context with getPack (the
// current sections pack, see sections.js) and getMarkets, and returns { status, headers, body }
// or null when the path is not one of these routes.
const { SECTIONS, SECTION_IDS, LEANS, parseFilters, describeFilters, slug } = require("./sections");
const { REGIONS } = require("./sources");
const { FORMATS } = require("./formats");
const { handleMcp, TOOLS } = require("./mcp");
const { version } = require("../package.json");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id"
};
const JSON_TYPE = "application/json; charset=utf-8";
const reply = (status, body, type = JSON_TYPE, extra = {}) => ({
  status,
  headers: { "Content-Type": type, "Cache-Control": "public, max-age=60", ...CORS, ...extra },
  body: typeof body === "string" ? body : JSON.stringify(body, null, type === JSON_TYPE ? 0 : undefined)
});
const fail = (status, message) => reply(status, { error: message });

class BadRequest extends Error {}

const HL_INFO = "https://api.hyperliquid.xyz/info";
let perps = null;
// Hyperliquid perpetuals, kept for 30 seconds.
async function getPerps() {
  if (perps && Date.now() - perps.at < 30000) return perps.data;
  const res = await fetch(HL_INFO, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Hyperliquid HTTP ${res.status}`);
  const [meta, ctxs] = await res.json();
  const data = meta.universe.map((u, i) => {
    const c = ctxs[i] || {};
    const price = Number(c.markPx);
    const prev = Number(c.prevDayPx);
    return {
      coin: u.name,
      price,
      change24hPct: prev ? +(((price - prev) / prev) * 100).toFixed(2) : null,
      fundingHourlyPct: c.funding != null ? +(Number(c.funding) * 100).toFixed(4) : null,
      openInterestUsd: c.openInterest != null ? Math.round(Number(c.openInterest) * price) : null,
      volume24hUsd: c.dayNtlVlm != null ? Math.round(Number(c.dayNtlVlm)) : null
    };
  });
  perps = { data, at: Date.now() };
  return data;
}

function feedLinks(origin, section, query = "") {
  const q = query ? "?" + query : "";
  return { rss: `${origin}/feeds/${section}.rss${q}`, atom: `${origin}/feeds/${section}.atom${q}`, json: `${origin}/feeds/${section}.json${q}` };
}

function customLinks(origin, name) {
  return { rss: `${origin}/feeds/custom/${name}.rss`, atom: `${origin}/feeds/custom/${name}.atom`, json: `${origin}/feeds/custom/${name}.json` };
}

function filterQuery(f, extra = {}) {
  const p = new URLSearchParams();
  if (f.regions?.length) p.set("region", f.regions.join(","));
  if (f.leans?.length) p.set("lean", f.leans.join(","));
  if (f.sources?.length) p.set("source", f.sources.join(","));
  if (f.tone) p.set("tone", f.tone);
  if (f.query) p.set("q", f.query);
  for (const [k, v] of Object.entries(extra)) if (v != null) p.set(k, v);
  return p.toString();
}

// The queries behind both the HTTP endpoints and the MCP tools.
function queries(ctx, origin) {
  const pack = async () => {
    const p = await ctx.getPack();
    if (!p) throw new Error("no news edition is ready yet, try again in a minute");
    return p;
  };
  // Self hosted copies can serve only some sections (ctx.sections).
  const allowed = (id) => !ctx.sections || ctx.sections.includes(id);
  const parse = (params, opts, { anySection = false } = {}) => {
    let f;
    try {
      f = parseFilters(params, opts);
    } catch (err) {
      throw new BadRequest(err.message);
    }
    if (!anySection && !allowed(f.section)) throw new BadRequest(`section "${f.section}" is not served here, use one of ${ctx.sections.join(", ")}`);
    return f;
  };
  const meta = (p, f, count) => ({ updated: p.header.updated, section: f.section, filters: describeFilters(f) || null, count, feeds: feedLinks(origin, f.section, filterQuery(f)) });
  const storyLink = (s) => ({ ...s, link: `${origin}/#/story/${s.id}` });

  return {
    async sections() {
      const p = await pack();
      return { updated: p.header.updated, sections: p.header.sections.filter((s) => allowed(s.id)).map((s) => ({ ...s, feeds: feedLinks(origin, s.id), api: `${origin}/api/v1/news?section=${s.id}` })), regions: REGIONS, leans: LEANS };
    },
    async news(params, opts, how) {
      const p = await pack();
      const f = parse(params, opts, how);
      const articles = p.articles(f);
      return { ...meta(p, f, articles.length), articles };
    },
    async stories(params, opts, how) {
      const p = await pack();
      const f = parse({ section: "top", ...(typeof params.get === "function" ? Object.fromEntries(params) : params) }, opts, how);
      const stories = p.stories(f).map(storyLink);
      return { ...meta(p, f, stories.length), stories };
    },
    async story(id) {
      const p = await pack();
      const s = p.story(String(id || ""));
      if (!s) throw new BadRequest(`no story with id "${id}" in the current edition, stories change as news moves, so fetch fresh ids from get_top_stories`);
      return { updated: p.header.updated, story: storyLink(s) };
    },
    async article(id) {
      const p = await pack();
      const a = p.article(String(id || ""));
      if (!a) throw new BadRequest(`no article with id "${id}" in the current edition`);
      return { updated: p.header.updated, article: a };
    },
    async sources(params = {}) {
      const p = await pack();
      const get = (k) => (typeof params.get === "function" ? params.get(k) : params[k]);
      const regions = String(get("region") || "").split(",").map((r) => slug(r.trim())).filter(Boolean);
      const leans = String(get("lean") || "").split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
      const beat = get("beat") ? String(get("beat")).toLowerCase() : null;
      const bucket = (s) => (s.lean === "Nonpolitical" ? "nonpolitical" : /left/i.test(s.lean) ? "left" : /right/i.test(s.lean) ? "right" : s.lean === "Center" ? "center" : "unrated");
      const sources = p.header.sources.filter((s) => (!regions.length || regions.includes(slug(s.region))) && (!leans.length || leans.includes(bucket(s))) && (!beat || s.beat === beat));
      return { updated: p.header.updated, count: sources.length, online: sources.filter((s) => s.online).length, sources };
    },
    async markets(params = {}) {
      const get = (k) => (typeof params.get === "function" ? params.get(k) : params[k]);
      const coins = String(get("crypto") || "BTC,ETH,SOL,HYPE").toUpperCase().split(",").map((c) => c.trim()).filter(Boolean);
      const [m, hl] = await Promise.allSettled([ctx.getMarkets(), getPerps()]);
      const data = m.status === "fulfilled" ? m.value : { quotes: [], fearGreed: null };
      return {
        updated: data.updated || new Date().toISOString(),
        quotes: data.quotes.map(({ series, ...q }) => q),
        crypto: hl.status === "fulfilled" ? hl.value.filter((c) => coins.includes(c.coin)) : [],
        fearGreed: data.fearGreed,
        note: "Prices may be delayed. Not financial advice."
      };
    },
    feedUrl(params = {}) {
      const f = parse(params);
      const format = ["rss", "atom", "json"].includes(params.format) ? params.format : "rss";
      return { url: feedLinks(origin, f.section, filterQuery(f))[format], format, section: f.section };
    }
  };
}

function mcpTools(q) {
  return {
    list_sections: () => q.sections(),
    get_news: (a) => q.news(a, { maxLimit: 100, defaultLimit: 20 }),
    get_top_stories: (a) => q.stories(a, { maxLimit: 50, defaultLimit: 15 }),
    get_story: (a) => q.story(a.id),
    search_news: (a) => {
      if (!String(a.query || "").trim()) throw new BadRequest("query is required");
      return q.news(a, { maxLimit: 100, defaultLimit: 20 });
    },
    list_sources: (a) => q.sources(a),
    get_markets: (a) => q.markets(a),
    get_feed_url: (a) => q.feedUrl(a)
  };
}

function openapi(origin) {
  const param = (name, description, schema = { type: "string" }) => ({ name, in: "query", required: false, description, schema });
  const filters = [
    param("section", "News section", { type: "string", enum: SECTION_IDS, default: "latest" }),
    param("region", `Comma separated regions: ${REGIONS.join(", ")}`),
    param("lean", `Comma separated lean buckets: ${LEANS.join(", ")}`),
    param("source", "Comma separated outlet ids from /api/v1/sources"),
    param("tone", "Sentiment", { type: "string", enum: ["positive", "negative", "neutral"] }),
    param("since", 'Newer than, like "6h", "2d" or an ISO date'),
    param("q", "Words that must all appear"),
    param("limit", "Max items, default 25, up to 200", { type: "integer", minimum: 1, maximum: 200 })
  ];
  const ok = (description) => ({ 200: { description, content: { "application/json": { schema: { type: "object" } } } } });
  return {
    openapi: "3.1.0",
    info: {
      title: "Parallax News API",
      version,
      description:
        "Live news from 140+ outlets across the political spectrum, grouped into stories and scored for lean and tone, plus market prices. Free, read only and needs no key. Updated about every 5 minutes. Lean and tone are automated estimates, not fact checks."
    },
    servers: [{ url: origin }],
    paths: {
      "/api/v1/sections": { get: { operationId: "listSections", summary: "List news sections with counts and feed URLs", responses: ok("Sections") } },
      "/api/v1/news": { get: { operationId: "getNews", summary: "Newest articles in a section, filterable by region, lean, outlet, tone, time and words", parameters: filters, responses: ok("Articles") } },
      "/api/v1/stories": { get: { operationId: "getTopStories", summary: "Top stories in a section with left, center and right coverage", parameters: filters, responses: ok("Stories") } },
      "/api/v1/stories/{id}": {
        get: { operationId: "getStory", summary: "One story with every outlet's article about it", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: ok("Story") }
      },
      "/api/v1/search": { get: { operationId: "searchNews", summary: "Search current articles", parameters: [{ ...filters[6], required: true }, ...filters.filter((_, i) => i !== 6)], responses: ok("Articles") } },
      "/api/v1/sources": { get: { operationId: "listSources", summary: "Every outlet with region, lean rating and feed status", parameters: [filters[1], filters[2], param("beat", "Single beat outlets, such as crypto, tech, science")], responses: ok("Sources") } },
      "/api/v1/markets": { get: { operationId: "getMarkets", summary: "Indices, stocks, gold, oil, crypto perps and Fear and Greed", parameters: [param("crypto", "Comma separated perp coins, default BTC,ETH,SOL,HYPE")], responses: ok("Markets") } }
    }
  };
}

function llmsTxt(origin) {
  const sections = SECTIONS.map((s) => `- ${s.name}: ${origin}/feeds/${s.id}.rss · ${origin}/api/v1/news?section=${s.id}`).join("\n");
  return `# Parallax

> Live news from 140+ outlets across the political spectrum and around the world, grouped into stories and scored for lean (left, center, right) and tone. Free, read only, no API key. Updated about every 5 minutes.

## Connect
- MCP (Streamable HTTP): ${origin}/mcp
- OpenAPI: ${origin}/openapi.json
- JSON API: ${origin}/api/v1
- Every feed: ${origin}/feeds

## Sections
${sections}

## Filters
Every feed and /api/v1 endpoint takes region (${REGIONS.join(", ")}), lean (${LEANS.join(", ")}), source (outlet ids), tone (positive, negative, neutral), since (6h, 2d or an ISO date), q (words) and limit.
Example: ${origin}/feeds/politics.rss?lean=right&since=12h

## MCP tools
${TOOLS.map((t) => `- ${t.name}: ${t.description}`).join("\n")}

## Notes
Lean ratings come from AllSides and Media Bias/Fact Check. Tone and lean are automated estimates, not fact checks. Market data is not financial advice.
`;
}

// Matches the request path to a route. Feed paths look like /feeds/crypto.rss.
async function handlePublic(req, ctx) {
  const url = req.url;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const isPublic = path === "/mcp" || path === "/openapi.json" || path === "/llms.txt" || path === "/feeds" || path.startsWith("/feeds/") || path === "/api/v1" || path.startsWith("/api/v1/") || path === "/.well-known/mcp.json";
  if (!isPublic) return null;
  if (req.method === "OPTIONS") return { status: 204, headers: { ...CORS, "Access-Control-Max-Age": "86400" }, body: "" };
  const origin = ctx.origin || url.origin;
  const q = queries(ctx, origin);

  if (path === "/mcp") {
    // Stateless: no sessions and no server initiated messages, so GET has no stream to open.
    if (req.method !== "POST") return { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS", "Content-Type": JSON_TYPE }, body: JSON.stringify({ error: "POST JSON-RPC messages to this endpoint" }) };
    let body;
    try {
      body = JSON.parse(req.body || "");
    } catch {
      return { status: 400, headers: { ...CORS, "Content-Type": JSON_TYPE }, body: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }) };
    }
    const out = await handleMcp(body, mcpTools(q));
    if (!out) return { status: 202, headers: CORS, body: "" };
    return { status: 200, headers: { ...CORS, "Content-Type": JSON_TYPE, "Cache-Control": "no-store" }, body: JSON.stringify(out) };
  }
  if (req.method !== "GET" && req.method !== "HEAD") return fail(405, "only GET is supported here");

  try {
    if (path === "/openapi.json") return reply(200, openapi(origin));
    if (path === "/llms.txt") return reply(200, llmsTxt(origin), "text/plain; charset=utf-8");
    if (path === "/.well-known/mcp.json")
      return reply(200, { name: "parallax", title: "Parallax News", version, description: "Live news by section, lean and region, plus market prices", transport: { type: "streamable-http", url: `${origin}/mcp` }, tools: TOOLS.map((t) => t.name) });
    if (path === "/api/v1") {
      return reply(200, {
        name: "Parallax News API",
        version,
        endpoints: ["/api/v1/sections", "/api/v1/news", "/api/v1/stories", "/api/v1/stories/{id}", "/api/v1/articles/{id}", "/api/v1/search?q=", "/api/v1/sources", "/api/v1/markets"].map((e) => origin + e),
        feeds: `${origin}/feeds`,
        mcp: `${origin}/mcp`,
        openapi: `${origin}/openapi.json`
      });
    }
    if (path === "/feeds") {
      const s = await q.sections();
      const custom = (ctx.customFeeds || []).map((c) => ({ id: c.name, custom: true, filters: c.filters, ...customLinks(origin, c.name) }));
      return reply(200, { updated: s.updated, feeds: [...s.sections.map(({ id, name, description, feeds }) => ({ id, name, description, ...feeds })), ...custom], filters: "Add ?region=, ?lean=, ?source=, ?tone=, ?since=, ?q= or ?limit= to any feed" });
    }
    // Named feeds from a self hosted config, with their filters fixed. Only limit can change.
    const customFeed = /^\/feeds\/custom\/([A-Za-z0-9_-]+)(?:\.([a-z]+))?$/.exec(path);
    if (customFeed) {
      const [, name, ext = "rss"] = customFeed;
      const def = (ctx.customFeeds || []).find((c) => c.name === name);
      const format = FORMATS[ext];
      if (!def) return fail(404, `no custom feed named "${name}"`);
      if (!format) return fail(404, "feeds come as .rss, .atom or .json");
      const params = { ...def.filters, ...(url.searchParams.get("limit") ? { limit: url.searchParams.get("limit") } : {}) };
      const section = params.section || "latest";
      const opts = { maxLimit: 200, defaultLimit: 50 };
      const view = params.view || (section === "top" ? "stories" : "articles");
      const data = view === "stories" ? await q.stories(params, opts, { anySection: true }) : await q.news(params, opts, { anySection: true });
      return reply(200, format.render({ title: `Parallax · ${name}`, description: data.filters || SECTIONS.find((s) => s.id === section).description, home: origin, self: origin + url.pathname + url.search, updated: data.updated, stories: data.stories, articles: data.articles }), format.type);
    }
    const feed = /^\/feeds\/([a-z-]+)(?:\.([a-z]+))?$/.exec(path);
    if (feed) {
      const [, section, ext = "rss"] = feed;
      const format = FORMATS[ext];
      if (!format) return fail(404, "feeds come as .rss, .atom or .json");
      const params = Object.fromEntries(url.searchParams);
      const view = params.view || (section === "top" ? "stories" : "articles");
      const opts = { maxLimit: 200, defaultLimit: 50 };
      const data = view === "stories" ? await q.stories({ ...params, section }, opts) : await q.news({ ...params, section }, opts);
      const info = SECTIONS.find((s) => s.id === section);
      const body = format.render({
        title: `Parallax · ${info.name}${data.filters ? ` (${data.filters})` : ""}`,
        description: info.description,
        home: origin,
        self: origin + url.pathname + url.search,
        updated: data.updated,
        stories: data.stories,
        articles: data.articles
      });
      return reply(200, body, format.type);
    }
    if (path === "/api/v1/sections") return reply(200, await q.sections());
    if (path === "/api/v1/news") return reply(200, await q.news(url.searchParams));
    if (path === "/api/v1/search") {
      if (!(url.searchParams.get("q") || "").trim()) return fail(400, "add ?q= with words to search for");
      return reply(200, await q.news(url.searchParams));
    }
    if (path === "/api/v1/stories") return reply(200, await q.stories(url.searchParams));
    const one = /^\/api\/v1\/(stories|articles)\/([A-Za-z0-9_-]+)$/.exec(path);
    if (one) return reply(200, one[1] === "stories" ? await q.story(one[2]) : await q.article(one[2]));
    if (path === "/api/v1/sources") return reply(200, await q.sources(url.searchParams));
    if (path === "/api/v1/markets") return reply(200, await q.markets(url.searchParams));
    return fail(404, "no such endpoint, see /api/v1");
  } catch (err) {
    if (err instanceof BadRequest) return fail(err.message.startsWith("no story") || err.message.startsWith("no article") ? 404 : 400, err.message);
    if (/no news edition/.test(err.message)) return fail(503, err.message);
    return fail(502, err.message);
  }
}

module.exports = { handlePublic, openapi, llmsTxt };
