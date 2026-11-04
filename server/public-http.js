// Node http glue for the public API, feeds and MCP endpoint in api.js. The handler has the
// (req, res, next) shape, so it works on a plain http server and as Express, Connect or
// Fastify (middie) middleware. Paths it does not own go to next(), or get a 404.
const { buildPack, openPack } = require("./sections");
const { handlePublic } = require("./api");

const MAX_BODY = 256 * 1024;
const PUBLIC = /^\/(mcp|feeds|api\/v1|openapi\.json|llms\.txt|\.well-known\/mcp\.json)(\/|$|\.)/;

function readBody(req) {
  // Express with a JSON body parser has already read the body.
  if (req.body !== undefined) return Promise.resolve(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) reject(new Error("body too large")), req.destroy();
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

// Turns a getNews function (resolving to a full edition) into a getPack that rebuilds the pack
// only when the edition changes.
function packer(getNews) {
  let packed = null;
  return async () => {
    const news = await getNews();
    if (!news || news.sample) return null;
    if (packed?.news !== news) packed = { news, pack: openPack(buildPack(news)) };
    return packed.pack;
  };
}

// ctx: { getPack, getMarkets, sections?, customFeeds?, origin?, mount? }. mount strips a path
// prefix, so app.use("/news", handler) style mounting works with mount: "/news".
function publicHandler(ctx) {
  const mount = (ctx.mount || "").replace(/\/+$/, "");
  return async function parallaxPublic(req, res, next) {
    const raw = req.originalUrl || req.url;
    let path = raw.split("?")[0];
    if (mount && path.startsWith(mount)) path = path.slice(mount.length) || "/";
    if (!PUBLIC.test(path) && path !== "/feeds") return next ? next() : res.writeHead(404).end("Not found");
    try {
      const url = new URL(path + (raw.includes("?") ? raw.slice(raw.indexOf("?")) : ""), `http://${req.headers.host || "localhost"}`);
      const origin = ctx.origin || (mount ? url.origin + mount : undefined);
      const body = req.method === "POST" ? await readBody(req) : undefined;
      const out = await handlePublic({ method: req.method, url, body }, { ...ctx, origin });
      if (!out) return next ? next() : res.writeHead(404).end("Not found");
      res.writeHead(out.status, out.headers).end(req.method === "HEAD" ? undefined : out.body);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
    }
  };
}

module.exports = { publicHandler, packer, PUBLIC };
