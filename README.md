<p align="center"><img src="src/assets/icon.svg" alt="" width="96" height="96"></p>

<h1 align="center">Parallax</h1>

<p align="center"><b>Every side of the story, in one place.</b></p>

<p align="center">
  <a href="https://parallax.ishman.workers.dev">Website</a> ·
  <a href="https://github.com/ishaanmanoor/Parallax/releases/latest">Download for Windows</a> ·
  <a href="https://parallax.ishman.workers.dev/connect.html">Feeds, API and MCP</a> ·
  <a href="docs/INTEGRATION.md">Self hosting</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/ishaanmanoor/Parallax/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ishaanmanoor/Parallax?color=8ab4f8&label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-c4c7c5"></a>
  <img alt="Node 18 or newer" src="https://img.shields.io/badge/node-%E2%89%A518-81c995">
  <img alt="144 outlets" src="https://img.shields.io/badge/outlets-144-f28b82">
</p>

Parallax is a news reader that shows how the same story is covered across the political spectrum and around the world. It pulls live headlines from 144 outlets in the US, UK, Europe, Canada, Asia-Pacific, South Asia, the Middle East, Africa and Latin America, groups articles about the same event, and scores each one for lean, tone and loaded language. A live market panel streams stock and index prices from Yahoo Finance and crypto perpetuals from Hyperliquid. The same code runs as a website and as an Electron desktop app, and the website also serves the news to AI agents over MCP, RSS feeds and a JSON API, sorted into sections such as politics, business, markets and crypto.

Lean and tone are automated estimates, not fact checks. Nothing here is financial advice.

## About

A parallax is the way an object seems to shift when you look at it from two places. News works the same way. Two accurate reports of one event can leave readers with very different pictures, depending on which fact goes first, whose quote gets the most space and which words describe a policy. Most news apps pick one view for you, or learn to show you more of what you already agree with. Parallax puts the views next to each other, labels where each one comes from and flags the stories one side is not covering at all.

It works in four steps. It **gathers** the RSS feeds of every outlet every few minutes, **groups** articles about the same event into one story, **scores** each article for lean, tone and loaded language, and lets you **compare** left, center and right coverage side by side.

A few principles shape every part of it:

- **Estimates, not verdicts.** Lean and tone describe framing. A label never says whether a story is true.
- **Private by default.** The reading profile behind For you stays in your browser or on your computer. There are no accounts, ads or tracking.
- **Free and keyless.** Every source, feed and API is free and needs no key, so anyone can run their own copy.
- **Open and cited.** The code is MIT licensed, and every outlet rating names the service it came from.

Parallax is built by Ishaan Manoor. The app has its own About page, opened from the info icon in the header.

## Contents

- [Features](#features)
- [For you and settings](#for-you-and-settings)
- [Feeds, API and AI agents](#feeds-api-and-ai-agents)
- [Run it on your own servers](#run-it-on-your-own-servers)
- [Getting started](#getting-started)
- [Data sources](#data-sources)
- [How the analysis works](#how-the-analysis-works)
- [Desktop builds](#desktop-builds)
- [Hosting the website](#hosting-the-website)
- [Project structure](#project-structure)
- [Security](#security)
- [Updates](#updates)
- [Contributing and license](#contributing-and-license)

## Features

The layout follows Google News on a black background. A short startup animation plays over falling streaks of light while the first feeds load, with a progress bar showing how many feeds have arrived, then opens the news. A tab row links every section and topic, the live market ticker runs under it, all three stay pinned to the top as you scroll, and the search bar in the header searches every story as you type. The info icon in the header opens the About page, and the question mark icon opens the page that explains how bias is measured.

The home page opens with Top stories. Each story shows its lead article with a photo and up to three other outlets, picked so the other sides of the spectrum show up first. A summary row gives the left, center and right coverage split and the story's tone mix as bars, with the counts on hover, and a button opens the full comparison. Every article across the site has a sentiment bar under it that shows its tone from −1 to +1. The right column has Market pulse, a chart you can switch between the S&P 500, NASDAQ, DOW, gold, oil and the BTC, ETH, SOL and HYPE perps, with a tooltip that shows the price, time and move from the open as you hover over it. Under it, On the radar is a slideshow that cycles through the biggest movers, big tech, more stocks, rates and commodities, and crypto. The column also has a Latest feed you can filter by lean, and average tone by topic. Below that come For you and Your topics.

Opening a story puts every outlet's version side by side in left, center and right columns, with unrated and nonpolitical outlets below, and shows the framing phrases and loaded words found in each. It also flags blindspots where one side is missing. Latest lists every article by time with a lean filter. World collects international coverage with region filters, and each topic tab lists its stories. Markets has equities, rates, gold and oil with prices that flash as they tick, a live Hyperliquid perps table with funding and open interest, the Crypto Fear and Greed Index, market headlines with their tone, and a chart of news tone by topic. The bias page explains the method and shows every outlet's rating, who rated it and whether its feed is online.

## For you and settings

For you starts as a shuffle that changes once a day. Every article or story you open is recorded in a reading profile, which adds weight to that article's topic, its outlet and the words in its headline. Older reads fade a little each time you read something new, so the feed follows what you read lately. Ranking adds those weights to a freshness score, pushes articles you already opened to the bottom and shows at most one article per story and two per outlet. The code is in `src/prefs.js` and the tests are in `test/prefs.test.js`.

The settings page, opened from the gear icon, lets you pick the topics and regions that get a column under Your topics, change text size and the start page, turn the startup animation, ticker and article images on or off, switch the sentiment bar between a diverging bar and a spectrum, pause learning, see your top topics and outlets, and reset your history. It also shows how many outlets are online and who rated them. In the desktop app it adds the window mode on launch, a button that opens the settings folder and the update controls described under Updates. The website saves the profile in your browser's local storage. The desktop app also saves it to `prefs.json` in its settings folder, `%APPDATA%\Parallax` on Windows, because its page runs on a new local port every launch and local storage is tied to the port. Neither copy leaves your device.

**Live news.** The server checks every feed in the background every three minutes and sends a `news` event over the same stream as the live prices when a new edition is ready. Near the top of the page the new stories swap straight in. Further down, a pill offers them instead, so the page never shifts while you are reading.

[MDN localStorage docs](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

## Feeds, API and AI agents

Parallax hands out its news by section for AI agents, feed readers and automations. The hosted copy runs on the website's Cloudflare Worker, so it works around the clock whether or not anyone has the app open. It is free, read only and needs no key, and new editions land about every 5 minutes. [parallax.ishman.workers.dev/connect.html](https://parallax.ishman.workers.dev/connect.html) has copy and paste setup for each client.

| What | URL |
| --- | --- |
| MCP server, Streamable HTTP | `https://parallax.ishman.workers.dev/mcp` |
| RSS, Atom and JSON Feed | `https://parallax.ishman.workers.dev/feeds/<section>.rss`, `.atom` or `.json` |
| JSON API | `https://parallax.ishman.workers.dev/api/v1` |
| OpenAPI 3.1 description | `https://parallax.ishman.workers.dev/openapi.json` |
| Guide for language models | `https://parallax.ishman.workers.dev/llms.txt` |

**Sections.** `top`, `latest`, `politics`, `us`, `world`, `business`, `markets`, `crypto`, `technology`, `science`, `health`, `climate`, `sports` and `culture`. An article joins a section through its topic, its outlet's beat (CoinDesk is always crypto, Nature is always science) or keywords such as "bitcoin" and "stablecoin" for crypto, so it can sit in several sections at once. A story joins a section when at least a third of its articles are in it. The rules are in `server/sections.js`.

**Filters.** Every feed and API call takes `lean` (left, center, right, unrated, nonpolitical), `region` (us, uk, europe, canada, asia-pacific, south-asia, middle-east, africa, latin-america), `source` (outlet ids), `tone` (positive, negative, neutral), `since` (`6h`, `2d` or an ISO date), `q` (words that must all appear) and `limit`. For example `/feeds/politics.rss?lean=right&since=12h` or `/api/v1/news?section=crypto&q=etf`.

**MCP tools.** `get_news`, `get_top_stories`, `get_story` (every outlet's version of one story), `search_news`, `list_sections`, `list_sources`, `get_markets` (indices, stocks, Hyperliquid perps with funding and open interest, Fear and Greed) and `get_feed_url`. All are read only.

```bash
claude mcp add --transport http parallax https://parallax.ishman.workers.dev/mcp   # Claude Code
```

Claude Desktop and claude.ai take the URL as a custom connector, ChatGPT takes it as a connector in developer mode or the OpenAPI file as a custom GPT Action, and Cursor, VS Code, Windsurf, Gemini CLI, Codex CLI and Cline take it in their MCP config. For clients that only launch local commands, `mcp/stdio.js` is a dependency free stdio bridge that forwards to the hosted server, and `npx mcp-remote <url>` works too. The local server and the desktop app serve the same endpoints on their own port, and `PARALLAX_URL=http://127.0.0.1:5173 node mcp/stdio.js` points the bridge at one.

[Model Context Protocol docs](https://modelcontextprotocol.io), [JSON Feed spec](https://www.jsonfeed.org/version/1.1/) and [OpenAPI spec](https://spec.openapis.org/oas/v3.1.0)

## Run it on your own servers

Every piece of Parallax also runs without the app or the website, on your own machines or inside your own product. [docs/INTEGRATION.md](docs/INTEGRATION.md) is the full guide.

```bash
node bin/parallax.js news crypto --limit 10                 # headlines in the terminal
node bin/parallax.js top politics                           # top stories with left, center and right coverage
node bin/parallax.js serve --host 0.0.0.0 --port 8080       # your own /feeds, /api/v1 and /mcp
node bin/parallax.js export --out ./public --every 10m      # static RSS and JSON for any static host
node bin/parallax.js watch crypto --webhook <discord, slack or any url>
node bin/parallax.js mcp                                    # local stdio MCP server for AI clients
docker run -p 8080:8080 ghcr.io/ishaanmanoor/parallax      # the headless server as a container
```

- **Pick the outlets and sections.** `--outlets coindesk,decrypt`, `--exclude`, `--sections crypto,latest`, or a JSON config (`parallax.config.example.json`) that also adds your own RSS feeds and named custom feeds such as `/feeds/custom/right-politics.rss`.
- **Use it as a library.** `createParallax()` in `lib/index.js` gives Express or Connect middleware, a Fetch API handler for Next.js, Hono, Bun and Deno, and functions for news, stories, feeds, MCP and static export.
- **Embed it.** `<script src="https://parallax.ishman.workers.dev/embed.js" data-section="crypto" async></script>` shows live headlines on any page.
- **Take one module.** The feed parser, tone model, framing phrases, clustering and feed writers in `server/` each work alone.

## Getting started

You need Node.js 18 or newer.

```bash
npm install
npm run web           # website and API at http://localhost:5173
npm start             # desktop app
npm run web:offline   # uses saved feeds in test/fixtures, no network needed
npm test
```

Set `PORT` to change the port and `HOST=0.0.0.0` to accept connections from other machines.

[Node.js downloads](https://nodejs.org/en/download)

## Data sources

All sources are free and need no API keys.

| Data | Source | Fetched by |
| --- | --- | --- |
| US headlines | NPR, The New York Times, Vox, NBC News, CBS News, ABC News, Los Angeles Times, Politico, Axios, Business Insider, Time, Mother Jones, The Intercept, Slate, The Nation, The New Republic, The Daily Beast, Salon, Democracy Now!, Mediaite, ProPublica, The Hill, Christian Science Monitor, Newsweek, Reason, Roll Call, NewsNation, Fox News, New York Post, Washington Examiner, National Review, Breitbart, Newsmax, Daily Caller, The Federalist, The Washington Times, The Daily Wire, The Dispatch, The Free Press, RealClearPolitics, TheBlaze, Washington Free Beacon, The American Spectator, The American Conservative, Deseret News, The Atlantic, PBS News, Semafor, UPI | Server, every 3 minutes (every 5 on the website) |
| International headlines | BBC News, Al Jazeera, DW, France 24, Euronews, RFI, Sky News, The Guardian, The Independent, Daily Mail, The Telegraph, Financial Times, Le Monde, The Irish Times, The Kyiv Independent, EUobserver, Politico Europe, Euractiv, Meduza, Balkan Insight, CBC News, The Globe and Mail, Global News, National Post, South China Morning Post, The Sydney Morning Herald, SBS News, Asia Times, The Japan Times, The Straits Times, Yonhap, ABC News (Australia), CNA, The Diplomat, Rappler, The Korea Herald, The Times of India, The Hindu, Hindustan Times, Dawn, NDTV, The Times of Israel, The Jerusalem Post, Middle East Eye, Arab News, Africanews, Daily Maverick, MercoPress, Buenos Aires Times, Mexico News Daily | Server, every 3 minutes (every 5 on the website) |
| Technology, science, health, climate, sports and culture | The Verge, Ars Technica, TechCrunch, Wired, Engadget, ZDNET, MIT Technology Review, The Register, ScienceDaily, Nature, Space.com, NASA, STAT, KFF Health News, Inside Climate News, Grist, Carbon Brief, ESPN, BBC Sport, CBS Sports, Yahoo Sports, Variety, The Hollywood Reporter, Deadline, Rolling Stone | Server, every 3 minutes (every 5 on the website) |
| Business and market headlines | MarketWatch, The Wall Street Journal, Bloomberg, CNBC, Fortune, Forbes, Fox Business, The Economist, Fast Company, Quartz, Seeking Alpha, Investing.com | Server, every 3 minutes (every 5 on the website) |
| Crypto headlines | CoinDesk, Cointelegraph, Decrypt, The Block, Bitcoin Magazine, CryptoSlate, crypto.news, The Defiant | Server, every 3 minutes (every 5 on the website) |
| Article images missing from a feed | The article page's `og:image` or `twitter:image` tag | Server, once per article |
| Stocks, indices, rates, gold and oil | Yahoo Finance chart API, plus the Yahoo Finance streamer for live ticks while markets are open | Server, charts every minute, ticks streamed to the page |
| Crypto Fear and Greed | alternative.me | Server, every minute |
| Weather, after a reader picks a city | Open-Meteo | Browser, every 15 minutes |
| Crypto perpetuals | Hyperliquid public info API and websocket | Browser, streaming |

Feeds, regions, outlet ratings and beats live in `server/sources.js`, and the parser reads RSS 2.0, RSS 1.0 and Atom. The server fetches sixteen feeds at a time and keeps the newest 25 items per feed from the last 72 hours. If a feed fails, the rest keep working and the bias page marks it offline.

Many feeds leave out images or only carry tiny thumbnails. For those articles the server reads the top of the article page for its `og:image` tag, top stories first, and caches the result by link. The first response waits about two and a half seconds for this, then the rest keep arriving in the background and the page picks them up on a quick follow up refresh.

Live prices reach the page as server-sent events from `GET /api/stream`. The server holds one websocket to the Yahoo Finance streamer, which sends a small protobuf message per trade, and relays each price to every open page. Yahoo's chart and streamer endpoints are unofficial and can change without notice. The international list started from the Feedspot world news feed directory, and English language feeds were kept because the tone model only reads English.

[Feedspot world news RSS feeds](https://rss.feedspot.com/world_news_rss_feeds/), [Hyperliquid API docs](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api) and [alternative.me Fear and Greed API](https://alternative.me/crypto/fear-and-greed-index/)

## How the analysis works

**Lean.** Each outlet starts from a published five point rating. Parallax uses the AllSides Media Bias Chart where AllSides rates the outlet, and otherwise the outlet's Media Bias/Fact Check page, with Left, Left-Center, Least Biased, Right-Center and Right mapped onto the same scale. Every source records which service rated it, and the app shows it. Both services are US centric, so treat ratings of non-US outlets as a rough guide. The server then scans each headline, summary and available article text for about 150 partisan coded phrases, such as "undocumented immigrants" against "illegal aliens". Phrase matches can move an article up to halfway from its outlet's rating. The phrase lists are in `server/bias.js`.

**Nonpolitical and unrated outlets.** Outlets on a single nonpolitical beat, such as sports, technology, entertainment or crypto, are marked nonpolitical rather than given a left-right rating. The few outlets neither service rates are marked unrated. Both still count as coverage. Unrated articles only get a lean when their text carries strong partisan phrases, a combined phrase weight of at least 2, so one weak phrase never implies a rating.

**Estimates for unrated outlets.** `server/lean-model.js` keeps a running tally of framing phrases per outlet across feed cycles, keyed by article so repeats never count twice. The desktop app saves it with its other data, so it keeps growing between launches. The same tally for rated outlets is the check: a line is fitted from phrase evidence to published rating, each rated outlet is predicted from a line fitted on all the others, and estimates only appear once those held out predictions correlate at 0.6 or better with the published ratings. Estimates are labeled "(est.)". On a single day of headlines the check scores about 0.3, so expect estimates only after evidence builds up. Learned vocabulary models, naive Bayes and nearest neighbor over outlet word profiles, were also tested with the same held out check and scored at or below zero, so they are not used.

**Tone.** Sentiment uses VADER, a model built for short text. VADER misses market vocabulary, so `server/sentiment.js` adds terms like "rally", "plunge" and "recession", skipping any word VADER already scores. Their weights are folded into VADER's raw score before its normal scaling. Scores run from −1 to +1.

**Loaded language.** A list of sensational words such as "slams" and "bombshell", plus all caps words and exclamation marks.

**Clustering.** Articles are compared with TF-IDF cosine similarity on their headline and summary, and each one joins the most similar existing story above a threshold or starts a new one. Stories are ranked by the number of outlets covering them, then by recency.

Outlet ratings change over time, so check current ratings before relying on them.

[AllSides ratings](https://www.allsides.com/media-bias/ratings), [Media Bias/Fact Check](https://mediabiasfactcheck.com), [VADER paper](https://ojs.aaai.org/index.php/ICWSM/article/view/14550) and [Gentzkow and Shapiro on media slant](https://web.stanford.edu/~gentzkow/research/biasmeas.pdf)

## Desktop builds

The desktop app starts the same server on a random local port and loads it, so it gets live feeds with no extra setup. The server runs in its own background process, so analyzing a news edition never freezes the window. It opens maximized by default, or full screen or windowed if you pick that in settings, and F11 toggles full screen. Article links open in your default browser. Installers are built with electron-builder and written to `dist`.

```bash
npm run dist:win     # Windows installer
npm run dist:mac     # macOS disk image
npm run dist:linux   # Linux AppImage
```

macOS builds need to run on a Mac. The app icon lives in `build/icon.png`, a 1024 pixel render of the logo in `src/assets/icon.svg`. The logo shows two overlapping lenses, left in blue and right in red, with the shared story where they meet. The same file is the site favicon and header mark.

[Electron docs](https://www.electronjs.org/docs/latest) and [electron-builder docs](https://www.electron.build)

## Hosting the website

The live site runs on Cloudflare Workers at [parallax.ishman.workers.dev](https://parallax.ishman.workers.dev). `worker/index.js` serves the `src` folder, fetches market quotes live and hands out the latest news edition from Workers KV. Analyzing an edition takes a few seconds of CPU, more than a free Worker may use, so `scripts/publish-news.js` builds it with the same code as the server and writes it to KV. The News workflow in `.github/workflows/news.yml` runs that script every 5 minutes, the Deploy workflow in `.github/workflows/deploy-web.yml` redeploys the Worker whenever `src` or `worker` changes on `main`, and open pages check a small `GET /api/edition` record every minute, then swap in or offer the new stories the same way the desktop app does. With no server stream, the page connects to the Yahoo Finance streamer itself, so prices tick live on the website too.

The publisher also writes a pack of the edition for the feeds, the JSON API and the MCP server: one line per story and per article, each starting with tab separated fields (sections, outlet, region, lean, time). An edition is about 3 MB of JSON, more than a free Worker can parse inside its CPU budget on every request, so requests filter the pack's lines as plain text and only parse the ones they return. Each run writes the edition, the pack and the edition record, and saves the lean evidence and image cache only once that key is 14 minutes old, which keeps a run every 5 minutes inside the free plan's 1,000 KV writes a day.

```bash
npm run deploy:web     # deploy the Worker and the site with wrangler
npm run publish:news   # build and publish a news edition, needs CLOUDFLARE_API_TOKEN
```

Both workflows need a `CLOUDFLARE_API_TOKEN` repository secret with Workers KV Storage and Workers Scripts edit access. Set it with `gh secret set CLOUDFLARE_API_TOKEN`.

The Node server also runs on any host that runs Node, such as Render, Railway or Fly.io, with `npm run web` as the start command and `HOST=0.0.0.0`. The `src` folder on its own works as a static site that shows sample stories, with live Hyperliquid crypto prices because the browser fetches them directly.

[Cloudflare Workers docs](https://developers.cloudflare.com/workers/), [Workers KV docs](https://developers.cloudflare.com/kv/) and [Render Node deploy guide](https://render.com/docs/deploy-node-express-app)

## Project structure

```
server/
  index.js      HTTP server for the site and the JSON API
  sources.js    outlets, regions, feeds and ratings
  rss.js        RSS and Atom parsing
  sentiment.js  VADER tone plus news lexicon, loaded language
  bias.js       framing phrase lists and lean scoring
  topics.js     keyword topic classifier
  cluster.js    TF-IDF story clustering and coverage stats
  lean-model.js phrase evidence lean estimates for unrated outlets
  images.js     article page images for feeds without them
  news.js       fetch, analyze, cluster and cache
  sections.js   API sections, filters and the pack the Worker serves
  api.js        public JSON API, feeds, OpenAPI, llms.txt and the /mcp route
  formats.js    RSS 2.0, Atom and JSON Feed output
  mcp.js        MCP tools and JSON-RPC handling
  config.js     outlets, extra feeds, sections and custom feeds for self hosted copies
  public-http.js Node and Express glue for the public routes
  export.js     static export of feeds and JSON
  webhooks.js   new article pushes to Discord, Slack or JSON webhooks
  markets.js    Yahoo Finance and Fear and Greed
  stream.js     Yahoo Finance live price stream
src/
  index.html    page shell and startup screen
  connect.html  setup for feeds, the API and AI agents
  embed.js      headline widget for other websites
  styles.css    theme and layout
  live.js       API client, sample fallback, price stream and Hyperliquid
  app.js        routing, rendering, live prices, settings and the About page
  lightfall.js  WebGL light streaks behind the startup screen
  data.js       sample data used without a server
electron/       desktop main process, server process and preload bridge
mcp/            stdio bridge for MCP clients that only run local commands
bin/            the parallax CLI: news, top, serve, export, watch, mcp and more
lib/            the library for using Parallax inside other apps
docs/           INTEGRATION.md, the guide to self hosting and integrating
.github/        release, Docker, news publishing and website deploy workflows, issue templates
Dockerfile      the headless server image
scripts/        server launcher and news publisher
worker/         Cloudflare Worker for the website
test/           unit tests and saved feed fixtures
```

`GET /api/news` returns story clusters with every analyzed article, per source status and the lean model's validation. `GET /api/markets` returns quotes and the Fear and Greed reading. `GET /api/stream` is the server-sent event stream of live prices and `news` events. `GET /api/prefs` and `PUT /api/prefs` read and save settings when the server has a data folder, as the desktop app does. `GET /api/progress` reports feed loading progress for the startup screen, and `GET /api/info` returns the version and outlet count. The public endpoints under `/api/v1`, `/feeds` and `/mcp` are described under Feeds, API and AI agents.

[Node test runner docs](https://nodejs.org/api/test.html)

## Security

The desktop window runs with context isolation and the sandbox on, and Node integration off. Its preload script exposes only app info, the two desktop settings and the update actions. The page's Content Security Policy only allows scripts from the app itself and network requests to the app and Hyperliquid. All feed text is escaped before it is rendered, and only http and https article links become clickable. The public API, feeds and MCP server are read only, take no keys and answer any origin, and their filters are checked against fixed lists before use. Users can't make the server request arbitrary URLs. Besides the fixed feed list, it fetches article links that appear in those feeds to find images, and only when the link and every redirect point at a public host, never localhost, a private network or a link local address.

[Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security)

## Updates

The desktop app checks GitHub Releases on launch and every six hours. By default it downloads a newer version in the background, shows a prompt in the corner when it is ready and installs it when you restart. The Desktop app section in settings shows the current version and update status, checks on demand, downloads and installs, and can turn automatic downloads off. To ship one, raise `version` in `package.json`, commit, add an entry to [CHANGELOG.md](CHANGELOG.md), then push a matching tag such as `v2.6.0`. The workflow can also be run by hand from the Actions tab. The workflow in `.github/workflows/release.yml` builds the Windows installer and publishes it with `latest.yml`, which the app reads. The app reads releases without signing in, so the repository has to stay public for updates to reach installed copies.

[electron-updater docs](https://www.electron.build/auto-update)

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and guidelines, [SECURITY.md](SECURITY.md) to report a vulnerability privately and [CHANGELOG.md](CHANGELOG.md) for what changed in each release. Parallax is released under the [MIT License](LICENSE). VADER is used under its own license through the `vader-sentiment` package.
