# Integrating Parallax into your own platform

Parallax is a news reader, but every part of it can run without the app or the website: the feed reader, the analysis, the sections, the RSS feeds, the JSON API and the MCP server. This guide covers each way to take a piece of it and run it on your own servers or inside your own product.

## Pick a piece

| You want | Use | Runs where |
| --- | --- | --- |
| News in your app or agent with no setup | The hosted endpoints at `https://parallax.ishman.workers.dev` | Nothing to run |
| Headlines in a terminal or a shell script | [The CLI](#the-cli): `parallax news crypto` | Any machine with Node 18+ |
| Your own feed and API server | [`parallax serve`](#run-your-own-feed-server) or [the Docker image](#docker) | A VPS, home server, Render, Railway, Fly.io, Kubernetes |
| RSS files on a static host | [`parallax export`](#static-export) | nginx, S3, GitHub Pages, Cloudflare Pages, Netlify |
| Feeds, API or MCP inside an existing Node app | [The library](#the-library): Express middleware or a Fetch handler | Express, Fastify, Next.js, Hono, Bun, Deno |
| A headline box on a website | [The embed widget](#embed-widget) | Any HTML page |
| New articles pushed to chat | [`parallax watch`](#webhooks) | Discord, Slack or any JSON webhook |
| A local MCP server for AI clients | [`parallax mcp`](#mcp) | Claude Desktop, Cursor, VS Code and others |
| Only the parser, tone model or clustering | [Individual modules](#individual-modules) | Your own code |
| A full copy of the website | [Your own Cloudflare Worker](#your-own-copy-of-the-website) | Cloudflare Workers |

Every option uses the same code as the live site, so the sections, filters, feeds and JSON shapes match it. The API's fields are in [the reference at the end](#data-reference).

## Install

```bash
npx parallax-news help              # run it without installing
npm install -g parallax-news        # or put `parallax` on your PATH
npm install parallax-news           # or use it as a library
```

```js
const { createParallax } = require("parallax-news");
```

From source:

```bash
git clone https://github.com/ishaanmanoor/Parallax.git
cd Parallax
npm ci --omit=dev        # just the runtime, no Electron
node bin/parallax.js help
```

A local website can also take feeds from its Settings page: run `parallax serve --site --data ./parallax-data --own-feeds`. The server fetches any address entered there, so it then answers this computer only. It needs 127.0.0.1 and no `baseUrl`. Never put it behind a reverse proxy.

## The CLI

`bin/parallax.js` is Parallax without a window. By default it reads the outlets' feeds itself and keeps the result for 5 minutes in `~/.parallax`, so a few commands in a row only fetch once. Add `--remote https://parallax.ishman.workers.dev` to read the hosted copy instead, which answers instantly.

```bash
parallax news                          # every outlet, newest first
parallax news crypto --limit 10        # crypto only
parallax news politics --lean right --since 6h
parallax news business --region europe,uk --tone negative
parallax top                           # biggest stories with left, center and right counts
parallax top crypto
parallax story 70e04cc20a              # every outlet's version of one story, grouped by lean
parallax search "federal reserve" --lean left
parallax sections
parallax outlets --beat crypto
parallax markets --crypto BTC,ETH,SOL
parallax feed crypto --format rss > crypto.xml
parallax news crypto --json | jq '.articles[].title'
```

| Option | Meaning |
| --- | --- |
| `--lean` | `left`, `center`, `right`, `unrated`, `nonpolitical`, comma separated |
| `--region` | `us`, `uk`, `europe`, `canada`, `asia-pacific`, `south-asia`, `middle-east`, `africa`, `latin-america` |
| `--source` | Filter to outlet ids, such as `coindesk,bloomberg` |
| `--tone` | `positive`, `negative` or `neutral` |
| `--since` | `30m`, `6h`, `2d` or an ISO date |
| `--q` | Words that must all appear |
| `--limit` | How many items |
| `--outlets` | Read only these outlets (much faster than all 144) |
| `--exclude` | Read every outlet except these |
| `--config` | A config file, see below |
| `--remote` | Read a hosted Parallax instead of the feeds |
| `--json` | Raw JSON, the same shape as the API |
| `--fresh` | Ignore the 5 minute cache |
| `--data` | Folder for the cache and the lean model's evidence |

`--outlets` is the fastest way to a narrow product. `parallax news --outlets coindesk,decrypt,theblock` reads three feeds in under a second instead of 166 feeds in about 20.

## The config file

`serve`, `export`, `watch`, `mcp`, the Docker image and the library all take the same JSON config. Every key is optional. `parallax.config.example.json` in the repository is a working example.

```json
{
  "outlets": ["coindesk", "decrypt", "theblock", "bloomberg", "cnbc"],
  "exclude": ["dailymail"],
  "extraSources": [
    { "id": "myblog", "name": "My Blog", "feeds": ["https://example.com/feed.xml"], "beat": "crypto" },
    { "id": "localpaper", "name": "Local Paper", "feeds": ["https://paper.example/rss"], "lean": 0, "region": "US" }
  ],
  "sections": ["latest", "crypto", "markets"],
  "customFeeds": [
    { "name": "crypto-policy", "section": "crypto", "q": "sec" },
    { "name": "right-politics", "section": "politics", "lean": "right", "since": "24h" }
  ],
  "baseUrl": "https://news.example.com"
}
```

| Key | What it does |
| --- | --- |
| `outlets` | Read only these built in outlets. `parallax outlets` lists every id. Leave it out to read all 144. |
| `exclude` | Drop these outlets. |
| `extraSources` | Your own RSS or Atom feeds. Each needs `id`, `name` and `feeds`. Optional: `lean` (-2 left to 2 right, or leave it out for unrated), `region` (one of the nine regions), `beat` (`crypto`, `tech`, `science`, `health`, `sports`, `culture`, `climate`, which puts every article in that section), `kind` (`markets` for financial outlets), `nonpolitical` and `site` (the domain for its logo). |
| `sections` | Serve or export only these sections. Requests for others get a 400. Keep `latest` in the list if you want an everything feed. |
| `customFeeds` | Named feeds with fixed filters, served at `/feeds/custom/<name>.rss`, `.atom` and `.json`. Takes `section`, `lean`, `region`, `source`, `tone`, `since`, `q`, `view` (`stories` or `articles`). These work even for sections not in `sections`. |
| `baseUrl` | The public address, used for the links inside feeds. Set it when you run behind a proxy or a CDN. |

The config is checked at startup, so a typo in an id, a section or a filter stops the program with a clear message instead of serving empty feeds.

## Run your own feed server

`parallax serve` runs the feeds, JSON API and MCP server, with no website or app API unless you add `--site`. It rebuilds every 3 minutes in the background and answers from memory, so requests never wait on the feeds.

```bash
parallax serve                                   # http://127.0.0.1:8080
parallax serve --host 0.0.0.0 --port 8080 --config parallax.config.json --data ./data
parallax serve --sections crypto,latest --outlets coindesk,decrypt,theblock,bitcoinmagazine
parallax serve --site                            # also the full website, like npm run web
```

It serves:

```
GET  /health                     {"ok": true}, for load balancers and uptime checks
GET  /feeds                      every feed URL
GET  /feeds/<section>.rss|.atom|.json
GET  /feeds/custom/<name>.rss|.atom|.json
GET  /api/v1                     endpoint list
GET  /api/v1/sections | news | stories | stories/<id> | articles/<id> | search | sources | markets
GET  /openapi.json, /llms.txt
POST /mcp                        MCP over Streamable HTTP
```

### systemd

```ini
# /etc/systemd/system/parallax.service
[Unit]
Description=Parallax feeds
After=network-online.target

[Service]
WorkingDirectory=/opt/parallax
ExecStart=/usr/bin/node bin/parallax.js serve --host 127.0.0.1 --port 8080 --config /etc/parallax.json --data /var/lib/parallax
Restart=always
User=parallax
DynamicUser=yes
StateDirectory=parallax

[Install]
WantedBy=multi-user.target
```

### Behind nginx

```nginx
server {
  server_name news.example.com;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_cache_valid 200 60s;   # feeds change at most every few minutes
  }
}
```

Set `"baseUrl": "https://news.example.com"` so links inside the feeds use the public address.

### Hosting platforms

On Render, Railway, Fly.io, Heroku or similar, use `node bin/parallax.js serve --host 0.0.0.0` as the start command. `PORT` is read from the environment. Give it about 512 MB of memory with every outlet (it peaks around 400 MB while analyzing an edition), or much less with `outlets` set.

## Docker

The image runs `parallax serve` on port 8080 with the cache and lean evidence in `/data`. It is published to the GitHub Container Registry on each release by `.github/workflows/docker.yml`, or you can build it yourself.

```bash
docker run -p 8080:8080 ghcr.io/ishaanmanoor/parallax
docker build -t parallax . && docker run -p 8080:8080 parallax
```

Any CLI command works after the image name:

```bash
docker run --rm ghcr.io/ishaanmanoor/parallax news crypto --limit 5
docker run -p 8080:8080 -v $PWD/parallax.config.json:/config.json ghcr.io/ishaanmanoor/parallax \
  serve --host 0.0.0.0 --config /config.json --data /data
```

```yaml
# docker-compose.yml
services:
  parallax:
    image: ghcr.io/ishaanmanoor/parallax
    command: serve --host 0.0.0.0 --config /config.json --data /data
    ports: ["8080:8080"]
    volumes:
      - ./parallax.config.json:/config.json:ro
      - parallax-data:/data
    restart: unless-stopped
  crypto-to-discord:
    image: ghcr.io/ishaanmanoor/parallax
    command: watch crypto --webhook ${DISCORD_WEBHOOK} --remote http://parallax:8080
    restart: unless-stopped
volumes:
  parallax-data:
```

## Static export

`parallax export` builds an edition and writes plain files, so a static host can serve your feeds with no Node process running.

```bash
parallax export --out ./public --base-url https://news.example.com
parallax export --out ./public --config parallax.config.json --formats rss,json
parallax export --out /var/www/news --every 10m          # keep running and refresh
```

It writes:

```
public/
  index.html                     links to everything below
  feeds/index.json
  feeds/<section>.rss | .atom | .json
  feeds/custom/<name>.rss | .atom | .json
  api/v1/sections.json
  api/v1/sources.json
  api/v1/news/<section>.json     newest 200 articles
  api/v1/stories/<section>.json  top 100 stories
```

Files are written under a temporary name and renamed, so a web server never serves half a file. Static files can't take query strings, so filtered feeds come from `customFeeds` in the config.

With cron instead of `--every`:

```cron
*/10 * * * * cd /opt/parallax && node bin/parallax.js export --out /var/www/news --config /etc/parallax.json >> /var/log/parallax.log 2>&1
```

### GitHub Pages, free and with no server

Put this workflow in your own repository to publish feeds every 30 minutes:

```yaml
# .github/workflows/feeds.yml
name: Feeds
on:
  schedule: [{ cron: "*/30 * * * *" }]
  workflow_dispatch:
permissions: { contents: read, pages: write, id-token: write }
jobs:
  build:
    runs-on: ubuntu-latest
    environment: { name: github-pages }
    steps:
      - uses: actions/checkout@v4
        with: { repository: ishaanmanoor/Parallax, path: parallax }
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: cd parallax && npm ci --omit=dev
      - run: node parallax/bin/parallax.js export --out site --sections latest,crypto,politics,business --base-url https://${{ github.repository_owner }}.github.io/${{ github.event.repository.name }}
      - uses: actions/upload-pages-artifact@v3
        with: { path: site }
      - uses: actions/deploy-pages@v4
```

Turn on Pages with "GitHub Actions" as the source in the repository settings. To use S3 or R2 instead, replace the last two steps with `aws s3 sync site s3://your-bucket --delete`.

## The library

`lib/index.js` is everything above as functions. Feeds are read in the background and answers come from memory.

```js
const { createParallax } = require("parallax-news");

const parallax = createParallax({
  outlets: ["coindesk", "decrypt", "theblock", "bloomberg"], // or config: "parallax.config.json"
  sections: ["crypto", "markets", "latest"],
  baseUrl: "https://example.com/news"
});

const { articles } = await parallax.news({ section: "crypto", lean: "left", since: "6h", limit: 20 });
const { stories } = await parallax.stories({ section: "markets", limit: 5 });
const { story } = await parallax.story(stories[0].id);   // with every outlet's article
const results = await parallax.search("etf", { section: "crypto" });
const outlets = await parallax.outlets({ region: "europe" });
const prices = await parallax.markets({ crypto: "BTC,ETH" });
const rss = await parallax.feed("crypto", "rss", { tone: "negative" });
const reply = await parallax.mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" });
await parallax.exportStatic({ out: "./public" });
const edition = await parallax.getNews();                 // the full edition, every field
```

Options: everything the config file takes, or `config` as a path to one, plus `live` (rebuild every 3 minutes, on by default), `images` (find images feeds leave out, off by default because it reads article pages), `dataDir` (keep the lean model's evidence), `mount` (a path prefix, see below) and `getNews` (your own edition source).

### Express or Connect

```js
const express = require("express");
const { createParallax } = require("parallax-news");

const app = express();
const parallax = createParallax({ sections: ["crypto", "latest"], mount: "/news" });
app.use("/news", parallax.handler);    // /news/feeds/crypto.rss, /news/api/v1/news, /news/mcp
app.get("/", (req, res) => res.send("my app"));
app.listen(3000);
```

The handler has the `(req, res, next)` shape. Paths it does not own go to `next()`, so it can sit in front of your own routes. Without `mount`, mount it at the root.

### Next.js, Hono, Bun, Deno and other Fetch API runtimes

`parallax.fetch(request)` takes a web standard `Request` and returns a `Response`.

```js
// app/api/parallax/[...path]/route.js (Next.js App Router, Node runtime)
import { createParallax } from "parallax-news";

const parallax = createParallax({ sections: ["crypto"], mount: "/api/parallax" });
export const GET = (request) => parallax.fetch(request);
export const POST = (request) => parallax.fetch(request);
```

```js
// Hono
app.all("/news/*", (c) => parallax.fetch(c.req.raw));

// Bun
Bun.serve({ port: 3000, fetch: (req) => parallax.fetch(req) });
```

Serverless functions start cold, and reading every feed takes about 20 seconds, so on serverless platforms either set `outlets` to a few, or run `parallax serve` somewhere long running and proxy to it.

### Plain Node http

```js
const http = require("http");
const parallax = require("parallax-news").createParallax();
http.createServer(parallax.handler).listen(8080);
```

## Embed widget

One script tag shows a live headline list on any page. It renders in a shadow root, so it can't break your styles, escapes every headline, and refreshes every 5 minutes.

```html
<script src="https://parallax.ishman.workers.dev/embed.js" data-section="crypto" data-limit="8" async></script>
```

| Attribute | Meaning |
| --- | --- |
| `data-section` | Any section, `latest` by default |
| `data-limit` | 1 to 50, 8 by default |
| `data-lean`, `data-region`, `data-source`, `data-tone`, `data-since`, `data-q` | The usual filters |
| `data-theme` | `dark`, `light` or `auto` (follows the visitor's system) |
| `data-title` | The heading |
| `data-target` | A CSS selector to render into instead of right after the script |
| `data-base` | Another Parallax server, such as your own `parallax serve` |

Self hosted servers serve `embed.js` too when started with `--site`, or copy `src/embed.js` to your own site and set `data-base`.

## Webhooks

`parallax watch` checks a section on an interval and posts each new article once. Discord and Slack webhooks get readable messages in small batches, and any other URL gets a JSON POST of `{ section, count, articles }` using the API's article shape.

```bash
parallax watch crypto --webhook https://discord.com/api/webhooks/... --every 5m
parallax watch politics --lean right --webhook https://hooks.slack.com/services/... --every 10m
parallax watch latest --q "interest rates" --webhook https://example.com/hooks/news --remote https://parallax.ishman.workers.dev
parallax watch crypto --webhook <url> --backfill 5      # also send the 5 newest on start
```

It starts quiet, sending only articles that appear after it starts, unless you pass `--backfill`. It waits and retries when the webhook rate limits it. To run it permanently, use the systemd unit above with `watch` in place of `serve`, or the compose file in the Docker section.

In code:

```js
const parallax = createParallax({ sections: ["crypto"] });
const watcher = parallax.watch({
  webhook: process.env.WEBHOOK_URL,
  fetchArticles: async () => (await parallax.news({ section: "crypto", limit: 100 })).articles
});
setInterval(() => watcher.tick(), 5 * 60 * 1000);
```

## MCP

There are three ways to give an AI client Parallax tools (`get_news`, `get_top_stories`, `get_story`, `search_news`, `list_sections`, `list_sources`, `get_markets`, `get_feed_url`):

1. **Hosted, by URL:** `https://parallax.ishman.workers.dev/mcp`. Setup for each client is at [parallax.ishman.workers.dev/connect](https://parallax.ishman.workers.dev/connect).
2. **Your own server, by URL:** `http://your-host:8080/mcp` from `parallax serve`, which honors your config's outlets and sections.
3. **Local, over stdio:** `parallax mcp` reads the feeds on your machine, with nothing else running.

```json
{
  "mcpServers": {
    "parallax": { "command": "node", "args": ["/path/to/Parallax/bin/parallax.js", "mcp", "--config", "/path/to/parallax.config.json"] }
  }
}
```

`parallax mcp --remote <url>` forwards to a hosted copy instead, and so does `mcp/stdio.js`, which has no dependencies at all.

## Individual modules

Each file in `server/` stands alone and takes plain data, so you can lift one piece into another codebase.

```js
const { parseFeed } = require("parallax-news/server/rss");             // RSS 2.0, RSS 1.0 and Atom to plain items
const { analyzeSentiment, analyzeLoaded } = require("parallax-news/server/sentiment");
const { analyzeBias } = require("parallax-news/server/bias");
const { classify } = require("parallax-news/server/topics");
const { clusterArticles } = require("parallax-news/server/cluster");
const { toRss, toAtom, toJsonFeed } = require("parallax-news/server/formats");

const items = parseFeed(await (await fetch("https://example.com/feed.xml")).text());
// [{ title, summary, link, image, published, categories, body }]

const text = "Lawmakers slam bombshell plan as illegal aliens surge at border";
analyzeSentiment(text);   // { compound: -0.557, label: "negative" }, VADER plus a news lexicon
analyzeLoaded(text);      // { ratio: 0.1, words: ["bombshell"] }
analyzeBias(text, null);  // { score: 0.25, label: "Lean right", framing: { right: ["illegal aliens"], ... } }
classify(text);           // "Politics"
```

| Module | What it does | Needs |
| --- | --- | --- |
| `server/rss.js` | Feed parsing and HTML cleanup | `fast-xml-parser` |
| `server/sentiment.js` | Tone from -1 to +1, and loaded words | `vader-sentiment` |
| `server/bias.js` | About 150 partisan framing phrases and lean scoring | Nothing |
| `server/topics.js` | Keyword topic classifier | Nothing |
| `server/cluster.js` | TF-IDF story clustering and coverage counts | Nothing |
| `server/lean-model.js` | Lean estimates for unrated outlets, with held out validation | Nothing |
| `server/news.js` | The whole pipeline: fetch, analyze, cluster | All of the above |
| `server/sections.js` | Sections, filters and the compact pack format | Nothing |
| `server/formats.js` | RSS, Atom and JSON Feed writers | Nothing |
| `server/api.js` | The public router, written against plain `{ method, url, body }` objects | Nothing Node specific |
| `server/mcp.js` | MCP tools and JSON-RPC | Nothing |
| `server/markets.js` | Yahoo Finance quotes and Fear and Greed | Nothing |
| `server/sources.js` | The 144 outlets with feeds, regions and ratings | Nothing |

`sections.js`, `formats.js`, `api.js` and `mcp.js` use no Node APIs, which is how the Cloudflare Worker runs them.

## Your own copy of the website

To run the full site and its endpoints on your own Cloudflare account:

1. Fork the repository and run `npm ci`.
2. Create a KV namespace with `npx wrangler kv namespace create NEWS` and put its id and your account id in `wrangler.jsonc`.
3. Deploy with `npm run deploy:web`.
4. Add a `CLOUDFLARE_API_TOKEN` repository secret with Workers KV Storage edit access. The News workflow then publishes a new edition every 5 minutes, or as often as GitHub runs it.

To change the outlets for a fork, edit `server/sources.js`, since the publisher reads every outlet listed there.

## Data reference

An article, as every endpoint, feed `_parallax` field, webhook and MCP tool returns it:

```json
{
  "id": "65414cf3b7ee",
  "title": "Headline",
  "summary": "Up to 280 characters",
  "link": "https://outlet.example/article",
  "image": "https://... or null",
  "published": "2026-11-04T22:12:28.000Z",
  "source": { "id": "nypost", "name": "New York Post", "site": "nypost.com", "region": "US", "lean": "Right" },
  "topic": "Markets",
  "sections": ["us", "business", "markets", "crypto"],
  "lean": "right",
  "leanLabel": "Right",
  "sentiment": 0.38,
  "tone": "positive",
  "loadedWords": [],
  "storyId": "20d09875b4"
}
```

A story adds `rank`, `sourceCount`, `regions`, `coverage` (`{ left, center, right, unrated }`), `blindspot`, `lean`, `outlets` and `articleIds`, and `/api/v1/stories/<id>` adds the full `articles`. Story ids last as long as the story stays in the news, so fetch fresh ones rather than storing them for days.

## Good practice

- Every item links to the original article. Headlines and summaries belong to their outlets. Show them as links and don't republish full text.
- Reading every outlet every few minutes is about 166 requests. Keep the default 3 to 5 minute interval or slower, and use `outlets` for narrow products.
- Lean ratings come from AllSides and Media Bias/Fact Check, and lean and tone are automated estimates, not fact checks. Say so where people see them.
- The code is MIT licensed. VADER keeps its own license through `vader-sentiment`.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `unknown outlet ids` | Run `parallax outlets` (or `--remote` it) for the list of ids. |
| An extra source shows offline | Open the feed URL yourself. Some sites block automated readers or need a different feed URL. |
| `section "x" is not served here` | Add it to `sections` in the config, or leave `sections` out. |
| Feeds link to `localhost` | Set `baseUrl` in the config or `--base-url`. |
| First request is slow | The first edition reads every feed, about 20 seconds with all outlets. Later requests come from memory. |
| Stale results in the terminal | Add `--fresh`, or wait out the 5 minute cache. |
