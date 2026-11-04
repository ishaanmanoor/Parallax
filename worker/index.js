// Cloudflare Worker for the Parallax website. The page and its assets are served straight
// from src/. News editions are built by scripts/publish-news.js on a schedule and stored in
// Workers KV, so this only hands out the latest one. Markets are fetched live.
//
// The public API, RSS feeds and MCP endpoint (server/api.js) run here too, so AI agents and
// feed readers get live news whether or not anyone has the app open. They read the "pack"
// key, a line per story and article that requests filter without parsing the whole edition.
import { buildMarkets, fetchJson } from "../server/markets.js";
import { SOURCES } from "../server/sources.js";
import { buildPack, openPack } from "../server/sections.js";
import { handlePublic } from "../server/api.js";
import { version } from "../package.json";

const MARKETS_TTL = 60 * 1000;
// How often an isolate checks KV for a newer pack.
const PACK_CHECK = 30 * 1000;
const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

// Reused for a minute inside this isolate, so busy pages do not refetch every quote.
let markets = null;
async function getMarkets() {
  if (markets && Date.now() - markets.at < MARKETS_TTL) return markets.data;
  const data = await buildMarkets(fetchJson);
  if (data.quotes.length || !markets) markets = { data, at: Date.now() };
  return markets.data;
}

// The opened pack, kept per isolate and swapped when the published edition changes.
let packed = null;
async function getPack(env) {
  if (packed && Date.now() - packed.checked < PACK_CHECK) return packed.pack;
  const edition = JSON.parse((await env.NEWS.get("edition")) || "{}");
  if (packed && packed.updated === edition.updated) {
    packed.checked = Date.now();
    return packed.pack;
  }
  let text = await env.NEWS.get("pack");
  // Until the publisher has written a pack, build one from the full edition.
  if (!text) {
    const news = await env.NEWS.get("news", "json");
    if (!news) return null;
    text = buildPack(news);
  }
  const pack = openPack(text);
  packed = { pack, updated: pack.header.updated, checked: Date.now() };
  return pack;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.text() : undefined;
    const out = await handlePublic({ method: request.method, url, body }, { getPack: () => getPack(env), getMarkets });
    if (out) return new Response(request.method === "HEAD" || out.status === 204 ? null : out.body, { status: out.status, headers: out.headers });

    switch (url.pathname) {
      case "/api/news": {
        // Streamed straight from KV. Without an edition yet the page shows its sample stories.
        const news = await env.NEWS.get("news", "stream");
        return news ? new Response(news, { headers: HEADERS }) : json({ error: "no edition yet" }, 503);
      }
      case "/api/edition":
        return new Response((await env.NEWS.get("edition")) || "{}", { headers: HEADERS });
      case "/api/markets":
        try {
          return json(await getMarkets());
        } catch (err) {
          return json({ error: err.message }, 502);
        }
      case "/api/progress":
        return json({ phase: "ready", done: 1, total: 1, sources: SOURCES.length });
      case "/api/info":
        return json({ version, sources: SOURCES.length, desktop: false });
      // Settings stay in the browser. Without a server stream the page streams Yahoo prices
      // itself and polls /api/edition for new news.
      case "/api/prefs":
      case "/api/stream":
        return new Response(null, { status: 204 });
      default:
        return env.ASSETS.fetch(request);
    }
  }
};
