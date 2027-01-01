// Feeds a reader adds from inside the app, kept in feeds.json in the data folder. The server
// fetches whatever address is given, so this is only switched on for the desktop app and for
// local servers, never for a public copy.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { checkSource } = require("./config");

const MAX_FEEDS = 20;
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const PROXY_HEADERS = ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip", "via"];

// With own feeds on, the whole server answers this computer only. The Host check stops DNS
// rebinding, the Origin check stops other websites reading the CORS open routes, and the
// header check catches a reverse proxy putting the server online.
function isLocalRequest({ headers }) {
  if (!LOCAL_HOST.test(headers.host || "") || PROXY_HEADERS.some((h) => h in headers)) return false;
  if (!headers.origin) return true;
  try {
    return LOCAL_HOST.test(new URL(headers.origin).host);
  } catch {
    return false;
  }
}

// Validates [{ name, url, lean }] and returns the matching sources.
function toSources(feeds, base) {
  if (!Array.isArray(feeds) || feeds.length > MAX_FEEDS) throw new Error(`Add up to ${MAX_FEEDS} feeds`);
  const names = new Set(base.map((s) => s.name.toLowerCase()));
  return feeds.map((f, i) => {
    const name = String(f?.name || "").trim().slice(0, 60);
    if (names.has(name.toLowerCase())) throw new Error(`There is already a source called ${name}`);
    names.add(name.toLowerCase());
    const id = "own-" + crypto.createHash("sha1").update(String(f?.url)).digest("hex").slice(0, 12);
    return { ...checkSource({ id, name, feeds: [f?.url], lean: f?.lean ?? null }, i), own: true };
  });
}

function ownFeeds({ dataDir, base, getNews }) {
  const file = path.join(dataDir, "feeds.json");
  let feeds = [];
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    getNews.setSources([...base, ...toSources(saved, base)]);
    feeds = saved;
  } catch {
    // No feeds added yet, or an unreadable file: carry on with the built in outlets.
  }

  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  return (req, res) => {
    if (req.method === "GET") return send(res, 200, { feeds });
    // Browsers preflight a JSON PUT, so other sites cannot send one.
    if (req.method !== "PUT" || !/^application\/json/.test(req.headers["content-type"] || "")) return res.writeHead(405).end();
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on("end", () => {
      let next, sources;
      try {
        next = JSON.parse(body).feeds;
        sources = toSources(next, base);
      } catch (err) {
        return send(res, 400, { error: err.message.replace(/^extraSources\[\d+\][. ]/, "Feed ") });
      }
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(file + ".tmp", JSON.stringify(next));
        fs.renameSync(file + ".tmp", file);
      } catch {
        return send(res, 500, { error: "Could not save your feeds" });
      }
      feeds = next;
      // Fetching every feed takes a while, so answer now and announce the new edition later.
      getNews.setSources([...base, ...sources]).catch(() => {});
      send(res, 200, { feeds });
    });
  };
}

module.exports = { ownFeeds, toSources, isLocalRequest };
