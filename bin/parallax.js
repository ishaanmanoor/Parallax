#!/usr/bin/env node
// Parallax in the terminal, with no app or browser. Reads the outlets itself (or a hosted copy
// with --remote) and can print headlines, serve feeds, export static files, push new articles
// to webhooks, or run as a stdio MCP server. Run "parallax help" for every command.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline");
const { createParallax, buildNews, fetchText, loadConfig, createWatcher } = require("../lib");
const { createLeanModel } = require("../server/lean-model");
const { version } = require("../package.json");

const HELP = `Parallax ${version}, news across the political spectrum, in the terminal

Usage: parallax <command> [options]

Read
  news [section]          newest articles (default section: latest)
  top [section]           biggest stories with left, center and right coverage
  story <id>              every outlet's article about one story
  search <words...>       search current articles
  sections                sections and how many articles each has
  outlets                 outlets with region, lean and feed status
  markets                 indices, stocks, crypto perps and Fear and Greed
  feed <section>          print a feed to stdout (--format rss|atom|json)

Run
  serve                   serve /feeds, /api/v1 and /mcp (add --site for the website too)\n                          --own-feeds lets the local website add feeds (needs --data)
  export --out <dir>      write static feeds and JSON to a folder (--every 10m to repeat)
  watch --webhook <url>   post new articles to Discord, Slack or any JSON webhook
  mcp                     MCP server over stdio for local AI clients

Filters (news, top, search, feed, watch)
  --lean left,center,right,unrated,nonpolitical   --region us,uk,europe,asia-pacific,...
  --source <outlet ids>   --tone positive|negative|neutral   --since 6h|2d|<date>
  --q <words>             --limit <n>

Choosing outlets and sections (every command)
  --config <file>         JSON config, see docs/INTEGRATION.md
  --outlets <ids>         read only these outlets       --exclude <ids>   skip these
  --sections <ids>        serve or export only these sections
  --remote <url>          read a hosted Parallax instead of the feeds, such as
                          https://parallax.ishman.workers.dev

Other
  --json                  print raw JSON          --fresh   ignore the 5 minute cache
  --port, --host          for serve (default 8080, 127.0.0.1)
  --base-url <url>        public URL used in feed links (serve, export)
  --every <5m|1h>         repeat export or watch  --backfill <n>  watch: send the last n first
  --data <dir>            keep the lean model's evidence and the cache here
`;

// Minimal argument parsing: --key value, --key=value, --flag and positionals.
function parseArgs(argv) {
  const flags = {};
  const pos = [];
  const BOOL = new Set(["json", "fresh", "site", "images", "own-feeds", "help", "no-color"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) flags[k] = v;
      else if (BOOL.has(k) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) flags[k] = true;
      else flags[k] = argv[++i];
    } else if (a === "-h") flags.help = true;
    else pos.push(a);
  }
  return { cmd: pos[0] || "help", args: pos.slice(1), flags };
}

const { cmd, args, flags } = parseArgs(process.argv.slice(2));
// Piping into head or less closes stdout early, which is fine: stop writing and let the
// process end on its own (process.exit while sockets close trips a libuv assert on Windows).
let outClosed = false;
process.stdout.on("error", (err) => {
  if (err.code !== "EPIPE") throw err;
  outClosed = true;
});
const color = process.stdout.isTTY && !process.env.NO_COLOR && !flags["no-color"];
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = (s) => paint("2", s);
const bold = (s) => paint("1", s);
const LEAN_COLOR = { left: "34", right: "31", center: "37", unrated: "90", nonpolitical: "90" };
const say = (s = "") => outClosed || process.stdout.write(s + "\n");
const note = (s) => process.stderr.write(dim(s) + "\n");

function duration(v, fallback) {
  if (!v) return fallback;
  const m = /^(\d+(?:\.\d+)?)\s*(s|m|h)?$/.exec(String(v));
  if (!m) throw new Error(`bad interval "${v}", use something like 30s, 5m or 1h`);
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5 }[m[2] || "m"];
}

function ago(iso) {
  if (!iso) return "    ";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 6e4));
  return (m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`).padStart(4);
}

const configOptions = () => ({ config: flags.config, outlets: flags.outlets, exclude: flags.exclude, sections: flags.sections, baseUrl: flags["base-url"] });

// One shot commands build an edition once and keep it on disk for 5 minutes, so running a few
// commands in a row does not refetch every feed.
function cachedNews(cfg) {
  const dir = flags.data || path.join(os.homedir(), ".parallax");
  const key = crypto.createHash("sha1").update(cfg.sources.map((s) => s.id + s.feeds.join()).join("|")).digest("hex").slice(0, 10);
  const file = path.join(dir, `edition-${key}.json`);
  let memo = null;
  return async () => {
    if (memo) return memo;
    if (!flags.fresh) {
      try {
        const stat = fs.statSync(file);
        if (Date.now() - stat.mtimeMs < 5 * 6e4) return (memo = JSON.parse(fs.readFileSync(file, "utf8")));
      } catch {}
    }
    note(`Reading ${cfg.sources.reduce((n, s) => n + s.feeds.length, 0)} feeds from ${cfg.sources.length} outlets...`);
    memo = await buildNews(fetchText, Date.now(), { sources: cfg.sources, leanModel: createLeanModel({ dataDir: flags.data || null }) });
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(memo));
    } catch {}
    return memo;
  };
}

// The same routes either in process or from a hosted copy.
function engine({ live = false } = {}) {
  if (flags.remote) {
    const base = String(flags.remote).replace(/\/+$/, "");
    const query = async (route) => {
      const res = await fetch(base + route, { signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (!res.ok) throw new Error((/^\{/.test(text) && JSON.parse(text).error) || `HTTP ${res.status}`);
      return /json/.test(res.headers.get("content-type") || "") ? JSON.parse(text) : text;
    };
    return { query, remote: base };
  }
  const cfg = loadConfig({ file: flags.config, ...configOptions() });
  const parallax = createParallax({ ...configOptions(), ...(live ? { live: true, images: !!flags.images, dataDir: flags.data } : { getNews: cachedNews(cfg) }) });
  return parallax;
}

const FILTERS = ["lean", "region", "source", "tone", "since", "q", "limit"];
function filterQuery(extra = {}) {
  const p = new URLSearchParams();
  for (const k of FILTERS) if (flags[k] != null && flags[k] !== true) p.set(k, flags[k]);
  for (const [k, v] of Object.entries(extra)) if (v != null) p.set(k, v);
  const s = p.toString();
  return s ? "?" + s : "";
}

function printArticles(list) {
  for (const a of list) {
    say(`${dim(ago(a.published))}  ${bold(a.source.name)} ${paint(LEAN_COLOR[a.lean] || "90", "· " + a.leanLabel)}${a.tone !== "neutral" ? dim(` · ${a.tone}`) : ""}`);
    say(`      ${a.title}`);
    say(`      ${dim(a.link)}`);
  }
  if (!list.length) say(dim("No articles match."));
}

function printStories(list) {
  for (const s of list) {
    const c = s.coverage;
    say(`${dim(String(s.rank).padStart(3))}  ${bold(s.title)}`);
    say(`     ${s.sourceCount} outlets  ${paint("34", c.left + " left")}  ${paint("37", c.center + " center")}  ${paint("31", c.right + " right")}${c.unrated ? dim(`  ${c.unrated} unrated or nonpolitical`) : ""}${s.blindspot ? paint("33", "  blindspot: " + s.blindspot) : ""}  ${dim("id " + s.id)}`);
  }
  if (!list.length) say(dim("No stories match."));
}

async function main() {
  if (flags.help || cmd === "help") return say(HELP);
  if (cmd === "version" || flags.version) return say(version);

  switch (cmd) {
    case "news":
    case "search": {
      const q = engine().query;
      const route = cmd === "search" ? "/api/v1/search" + filterQuery({ q: args.join(" ") || flags.q, section: flags.section }) : "/api/v1/news" + filterQuery({ section: args[0] || flags.section });
      const data = await q(route);
      return flags.json ? say(JSON.stringify(data, null, 2)) : printArticles(data.articles);
    }
    case "top":
    case "stories": {
      const data = await engine().query("/api/v1/stories" + filterQuery({ section: args[0] || flags.section || "top" }));
      return flags.json ? say(JSON.stringify(data, null, 2)) : printStories(data.stories);
    }
    case "story": {
      if (!args[0]) throw new Error("usage: parallax story <id>, ids come from parallax top");
      const { story } = await engine().query("/api/v1/stories/" + encodeURIComponent(args[0]));
      if (flags.json) return say(JSON.stringify(story, null, 2));
      printStories([story]);
      say();
      for (const side of ["left", "center", "right", "unrated", "nonpolitical"]) {
        const list = story.articles.filter((a) => a.lean === side);
        if (!list.length) continue;
        say(paint(LEAN_COLOR[side], bold(side[0].toUpperCase() + side.slice(1))));
        printArticles(list);
        say();
      }
      return;
    }
    case "sections": {
      const data = await engine().query("/api/v1/sections");
      if (flags.json) return say(JSON.stringify(data, null, 2));
      for (const s of data.sections) say(`${bold(s.id.padEnd(11))} ${String(s.count).padStart(5)}  ${dim(s.description)}`);
      return;
    }
    case "outlets":
    case "sources": {
      const data = await engine().query("/api/v1/sources" + filterQuery({ beat: flags.beat }));
      if (flags.json) return say(JSON.stringify(data, null, 2));
      for (const s of data.sources) say(`${(s.online ? paint("32", "●") : paint("31", "○"))} ${s.id.padEnd(18)} ${s.name.padEnd(30)} ${s.region.padEnd(13)} ${dim(s.lean + (s.ratedBy ? ` (${s.ratedBy})` : ""))}`);
      return say(dim(`${data.online} of ${data.count} online`));
    }
    case "markets": {
      const data = await engine().query("/api/v1/markets" + filterQuery({ crypto: flags.crypto }));
      if (flags.json) return say(JSON.stringify(data, null, 2));
      const pct = (v) => (v == null ? "" : paint(v >= 0 ? "32" : "31", `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`));
      for (const q of data.quotes) say(`${q.label.padEnd(10)} ${String(+q.price.toFixed(2)).padStart(12)}  ${pct(q.changePct)}`);
      for (const c of data.crypto) say(`${(c.coin + " perp").padEnd(10)} ${String(c.price).padStart(12)}  ${pct(c.change24hPct)}  ${dim(`funding ${c.fundingHourlyPct}%/h`)}`);
      if (data.fearGreed) say(`Fear and Greed ${data.fearGreed.value} (${data.fearGreed.label})`);
      return say(dim(data.note));
    }
    case "feed": {
      const section = args[0] || flags.section || "latest";
      const format = flags.format || "rss";
      const body = await engine().query(`/feeds/${section}.${format}` + filterQuery());
      return process.stdout.write(typeof body === "string" ? body : JSON.stringify(body, null, 2));
    }
    case "serve": {
      const cfg = loadConfig({ file: flags.config, ...configOptions() });
      const { start } = require("../server");
      const port = Number(flags.port || process.env.PORT || 8080);
      const host = flags.host || process.env.HOST || "127.0.0.1";
      // Opt in only: listening on loopback does not prove the readers are local.
      const ownFeeds = !!flags["own-feeds"];
      if (ownFeeds && !(flags.site && flags.data && !cfg.baseUrl && ["127.0.0.1", "localhost", "::1"].includes(host))) {
        throw new Error("--own-feeds needs --site and --data, and only works on 127.0.0.1 with no baseUrl");
      }
      const { port: bound } = await start(port, host, { sources: cfg.sources, sections: cfg.sections, customFeeds: cfg.customFeeds, origin: cfg.baseUrl || undefined, headless: !flags.site, dataDir: flags.data, ownFeeds });
      const shown = cfg.baseUrl || `http://${host === "0.0.0.0" ? "localhost" : host}:${bound}`;
      say(`Parallax ${version} serving ${cfg.sources.length} outlets${cfg.sections ? ` (sections: ${cfg.sections.join(", ")})` : ""}`);
      say(`  feeds  ${shown}/feeds`);
      say(`  api    ${shown}/api/v1`);
      say(`  mcp    ${shown}/mcp`);
      if (flags.site) say(`  site   ${shown}/`);
      return;
    }
    case "export": {
      const out = flags.out || args[0];
      if (!out) throw new Error("usage: parallax export --out <folder> [--base-url https://example.com] [--every 10m]");
      const every = flags.every ? duration(flags.every) : 0;
      const parallax = engine({ live: !!every });
      if (parallax.remote) throw new Error("export reads the feeds itself, leave out --remote");
      const formats = flags.formats ? String(flags.formats).split(",") : undefined;
      const run = async () => {
        const res = await parallax.exportStatic({ out: path.resolve(out), formats, limit: Number(flags.limit) || 50, baseUrl: parallax.config.baseUrl || flags["base-url"] || "http://localhost" });
        note(`Wrote ${res.files.length} files to ${res.out} (edition ${res.updated})`);
      };
      await run();
      if (every) {
        note(`Exporting again every ${flags.every}. Press Ctrl+C to stop.`);
        setInterval(() => run().catch((err) => note("export failed: " + err.message)), every);
      }
      return;
    }
    case "watch": {
      if (!flags.webhook) throw new Error("usage: parallax watch --webhook <url> [section] [filters] [--every 5m]");
      const section = args[0] || flags.section || "latest";
      const parallax = engine({ live: true });
      const watcher = createWatcher({
        webhook: flags.webhook,
        label: section,
        backfill: Number(flags.backfill) || 0,
        fetchArticles: async () => (await parallax.query("/api/v1/news" + filterQuery({ section, limit: flags.limit || 100 }))).articles,
        log: note
      });
      const every = duration(flags.every, 5 * 6e4);
      const run = () => watcher.tick().catch((err) => note("watch failed: " + err.message));
      await run();
      note(`Watching ${section} every ${flags.every || "5m"} for a ${watcher.kind} webhook. Press Ctrl+C to stop.`);
      setInterval(run, every);
      return;
    }
    case "mcp": {
      // Local engine by default, so it works with no network service at all besides the feeds.
      const parallax = engine({ live: true });
      const handle = parallax.remote
        ? async (line) => {
            const res = await fetch(parallax.remote + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: line });
            return res.status === 202 ? null : JSON.parse(await res.text());
          }
        : (line) => parallax.mcp(line);
      if (!parallax.remote) parallax.getNews().catch(() => {}); // warm up while the client connects
      const rl = readline.createInterface({ input: process.stdin });
      rl.on("line", async (line) => {
        if (!line.trim()) return;
        let id = null;
        try {
          id = JSON.parse(line).id ?? null;
        } catch {
          return say(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }));
        }
        try {
          const out = await handle(line);
          if (out) for (const m of Array.isArray(out) ? out : [out]) say(JSON.stringify(m));
        } catch (err) {
          if (id != null) say(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message: err.message } }));
        }
      });
      // Exit with the client. The news service's timers are unref'd, so nothing else holds it.
      rl.on("close", () => process.exitCode = 0);
      return;
    }
    default:
      throw new Error(`unknown command "${cmd}", run "parallax help"`);
  }
}

main().catch((err) => {
  process.stderr.write(paint("31", "Error: ") + err.message + "\n");
  process.exitCode = 1;
});
