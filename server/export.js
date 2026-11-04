// Static export: writes feeds and JSON snapshots to a folder, for any static host (nginx,
// Apache, S3, Cloudflare Pages, GitHub Pages, Netlify). Every file comes from the same router
// as the live server (api.js), so a static copy matches the live one. Files are written to a
// temporary name and renamed, so a web server never serves half a file.
//
//   feeds/<section>.rss | .atom | .json     one per section
//   feeds/custom/<name>.rss | .atom | .json custom feeds from the config
//   feeds/index.json                        every feed
//   api/v1/sections.json, api/v1/sources.json
//   api/v1/news/<section>.json              newest articles per section
//   api/v1/stories/<section>.json           top stories per section
//   index.html                              a plain list of everything above
const fs = require("fs");
const path = require("path");
const { handlePublic } = require("./api");
const { SECTIONS } = require("./sections");

const FORMATS = ["rss", "atom", "json"];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function writeFile(file, body) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, body);
  await fs.promises.rename(tmp, file);
}

// ctx is the same context the live server uses ({ getPack, getMarkets, sections, customFeeds }).
// baseUrl is where the folder will be served, used for the links inside feeds.
async function exportStatic(ctx, { out, baseUrl = "http://localhost", formats = FORMATS, limit = 50, apiLimit = 200 } = {}) {
  if (!out) throw new Error("export needs an output folder");
  const origin = baseUrl.replace(/\/+$/, "");
  const get = async (route) => {
    const res = await handlePublic({ method: "GET", url: new URL(origin + route) }, { ...ctx, origin });
    if (!res || res.status !== 200) throw new Error(`${route}: ${res ? JSON.parse(res.body).error : "no route"}`);
    return res.body;
  };
  const sections = SECTIONS.filter((s) => !ctx.sections || ctx.sections.includes(s.id));
  const written = [];
  const put = async (rel, body) => {
    await writeFile(path.join(out, rel), body);
    written.push(rel);
  };

  for (const s of sections) {
    for (const f of formats) await put(`feeds/${s.id}.${f}`, await get(`/feeds/${s.id}.${f}?limit=${limit}`));
    await put(`api/v1/news/${s.id}.json`, await get(`/api/v1/news?section=${s.id}&limit=${apiLimit}`));
    await put(`api/v1/stories/${s.id}.json`, await get(`/api/v1/stories?section=${s.id}&limit=${Math.min(apiLimit, 100)}`));
  }
  for (const c of ctx.customFeeds || []) {
    for (const f of formats) await put(`feeds/custom/${c.name}.${f}`, await get(`/feeds/custom/${c.name}.${f}?limit=${limit}`));
  }
  await put("api/v1/sections.json", await get("/api/v1/sections"));
  await put("api/v1/sources.json", await get("/api/v1/sources"));
  await put("feeds/index.json", await get("/feeds"));

  const links = written.filter((f) => f !== "index.html").map((f) => `<li><a href="${esc(f)}">${esc(f)}</a></li>`).join("\n");
  const updated = JSON.parse(await get("/api/v1/sections")).updated;
  await put("index.html", `<!doctype html><meta charset="utf-8"><title>Parallax feeds</title><h1>Parallax feeds</h1><p>Updated ${esc(updated)}</p><ul>\n${links}\n</ul>\n`);
  return { out, updated, files: written };
}

module.exports = { exportStatic };
