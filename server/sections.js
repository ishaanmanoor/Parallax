// Sections and filters for the public API, the RSS feeds and the MCP server, so an AI agent
// or feed reader can ask for crypto only, politics only, left leaning European coverage and
// so on. Shared by the Node server, the Cloudflare Worker and scripts/publish-news.js, so it
// uses nothing Node specific.
//
// A news edition is about 3 MB of JSON, more than a free Worker can parse inside its CPU
// budget on every request. So the publisher also writes a "pack": one line per story and per
// article, each line starting with tab separated fields (sections, outlet, region, lean,
// time) that requests filter on as plain strings, so only the lines a request returns are
// ever parsed.
const { SOURCES, REGIONS } = require("./sources");

const CRYPTO = /\b(bitcoin|btc|ethereum|eth|crypto|cryptos|cryptocurrency|cryptocurrencies|blockchain|stablecoins?|defi|nfts?|solana|xrp|dogecoin|binance|coinbase|altcoins?|memecoins?|web3|tokeni[sz]ation|hyperliquid|tether|usdc|satoshi)\b/i;
const SCIENCE = /\b(nasa|astronom\w*|telescope|physicists?|spacecraft|asteroid|fossils?|dinosaurs?|genome|particle|quantum physics|mars rover|exoplanets?)\b/i;

// match gets a slim article and its outlet. Articles can sit in several sections.
const SECTIONS = [
  { id: "top", name: "Top stories", description: "The day's biggest stories, ranked by how many outlets cover them", match: () => true },
  { id: "latest", name: "Latest", description: "Every article from every outlet, newest first", match: () => true },
  { id: "politics", name: "Politics", description: "Elections, government, Congress, courts and policy", match: (a) => a.topic === "Politics" },
  { id: "us", name: "US", description: "Coverage from US outlets", match: (a, s) => s.region === "US" },
  { id: "world", name: "World", description: "International affairs and coverage from outlets outside the US", match: (a, s) => a.topic === "World" || (s.region !== "US" && a.topic !== "Sports" && a.topic !== "Culture") },
  { id: "business", name: "Business", description: "Companies, the economy, trade, jobs and markets", match: (a, s) => !["sports", "culture"].includes(s.beat) && (a.topic === "Business" || a.topic === "Markets" || (s.kind === "markets" && s.beat !== "crypto")) },
  { id: "markets", name: "Markets", description: "Stocks, bonds, rates, commodities and crypto markets", match: (a, s) => a.topic === "Markets" || s.kind === "markets" },
  { id: "crypto", name: "Crypto", description: "Bitcoin, Ethereum, stablecoins, DeFi and crypto policy", match: (a, s) => s.beat === "crypto" || CRYPTO.test(a.title + " " + a.summary) },
  { id: "technology", name: "Technology", description: "AI, chips, software, big tech and cybersecurity", match: (a, s) => a.topic === "Technology" || s.beat === "tech" },
  { id: "science", name: "Science", description: "Space, research and discoveries", match: (a, s) => s.beat === "science" || SCIENCE.test(a.title + " " + a.summary) },
  { id: "health", name: "Health", description: "Medicine, public health and health policy", match: (a, s) => a.topic === "Health" || s.beat === "health" },
  { id: "climate", name: "Climate", description: "Climate, weather, disasters and energy transition", match: (a, s) => a.topic === "Climate" || s.beat === "climate" },
  { id: "sports", name: "Sports", description: "Leagues, games and athletes", match: (a, s) => a.topic === "Sports" || s.beat === "sports" },
  { id: "culture", name: "Culture", description: "Film, TV, music, books and celebrities", match: (a, s) => a.topic === "Culture" || s.beat === "culture" }
];
const SECTION_IDS = SECTIONS.map((s) => s.id);
// top and latest hold everything, so articles and stories only list the topical sections.
const TOPICAL = SECTIONS.filter((s) => s.id !== "top" && s.id !== "latest");
const LEANS = ["left", "center", "right", "unrated", "nonpolitical"];
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");
const REGION_SLUGS = new Map(REGIONS.map((r) => [slug(r), r]));

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s || "");
const tsv = (s) => String(s ?? "").replace(/[\t\n\r]/g, " ");

function leanBucket(article) {
  if (article.source?.nonpolitical) return "nonpolitical";
  const label = article.bias?.label || "Unrated";
  if (/left/i.test(label)) return "left";
  if (/right/i.test(label)) return "right";
  return label === "Center" ? "center" : "unrated";
}

// The edition's sources, slimmed to what agents need.
function slimSource(s) {
  return { id: s.id, name: s.name, site: s.site, region: s.region, lean: s.label, ratedBy: s.ratedBy, kind: s.kind, beat: s.beat || null, online: s.ok !== false };
}

function slimArticle(a, storyId) {
  return {
    id: a.id,
    title: a.title,
    summary: clip(a.summary, 280),
    link: a.link,
    image: a.image || null,
    published: a.published || null,
    source: { id: a.source.id, name: a.source.name, site: a.source.site, region: a.source.region, lean: a.source.label },
    topic: a.topic,
    sections: [],
    lean: leanBucket(a),
    leanLabel: a.source?.nonpolitical ? "Nonpolitical" : a.bias?.label || "Unrated",
    sentiment: a.sentiment?.compound ?? 0,
    tone: a.sentiment?.label || "neutral",
    loadedWords: a.loaded?.words || [],
    storyId
  };
}

// Builds the pack text from a full news edition.
function buildPack(news) {
  const outlets = new Map(news.sources.map((s) => [s.id, s]));
  const articles = [];
  const stories = [];
  news.clusters.forEach((c, rank) => {
    const members = c.articles.map((a) => {
      const slim = slimArticle(a, c.id);
      const outlet = outlets.get(a.source.id) || a.source;
      slim.sections = TOPICAL.filter((s) => s.match(slim, outlet)).map((s) => s.id);
      articles.push(slim);
      return slim;
    });
    // A story joins a section when at least a third of its articles are in it.
    const need = Math.max(1, Math.ceil(members.length / 3));
    const sections = TOPICAL.map((s) => s.id).filter((id) => members.filter((m) => m.sections.includes(id)).length >= need);
    stories.push({
      id: c.id,
      rank: rank + 1,
      title: c.title,
      summary: clip(c.summary, 400),
      image: c.image || null,
      topic: c.topic,
      sections,
      published: c.published || null,
      sourceCount: c.sourceCount,
      regions: c.regions,
      coverage: c.coverage,
      blindspot: c.blindspot,
      lean: c.lean?.label || null,
      sentiment: c.sentiment ?? 0,
      outlets: [...new Set(members.map((m) => m.source.name))],
      articleIds: members.map((m) => m.id)
    });
  });
  articles.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
  const counts = Object.fromEntries(SECTION_IDS.map((id) => [id, 0]));
  articles.forEach((a) => a.sections.forEach((id) => counts[id]++));
  counts.top = stories.length;
  counts.latest = articles.length;
  const header = {
    updated: news.updated,
    articleCount: articles.length,
    storyCount: stories.length,
    sections: SECTIONS.map(({ id, name, description }) => ({ id, name, description, count: counts[id] })),
    regions: REGIONS,
    sources: news.sources.map(slimSource)
  };
  const lines = [JSON.stringify(header)];
  for (const s of stories) lines.push(["S", s.id, "," + s.sections.join(",") + ",", JSON.stringify(s)].join("\t"));
  for (const a of articles) {
    lines.push(["A", a.id, a.storyId, "," + a.sections.join(",") + ",", a.source.id, slug(a.source.region), a.lean, tsv(a.published), JSON.stringify(a)].join("\t"));
  }
  return lines.join("\n");
}

const list = (v) =>
  String(v || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

// "6h", "2d", "30m" or a date.
function parseSince(v, now = Date.now()) {
  if (!v) return null;
  const m = /^(\d+(?:\.\d+)?)\s*([mhd])$/i.exec(String(v).trim());
  const t = m ? now - Number(m[1]) * { m: 6e4, h: 36e5, d: 864e5 }[m[2].toLowerCase()] : Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

// Turns query parameters (or MCP tool arguments) into a checked filter. Throws on bad input
// so callers can answer with a clear message instead of an empty list.
function parseFilters(params = {}, { maxLimit = 200, defaultLimit = 25 } = {}) {
  const get = (k) => (typeof params.get === "function" ? params.get(k) : params[k]);
  const section = String(get("section") || "latest").toLowerCase();
  if (!SECTION_IDS.includes(section)) throw new Error(`unknown section "${section}", use one of ${SECTION_IDS.join(", ")}`);
  const regions = list(get("region")).map(slug);
  const badRegion = regions.find((r) => !REGION_SLUGS.has(r));
  if (badRegion) throw new Error(`unknown region "${badRegion}", use one of ${REGIONS.join(", ")}`);
  const leans = list(get("lean"));
  const badLean = leans.find((l) => !LEANS.includes(l));
  if (badLean) throw new Error(`unknown lean "${badLean}", use one of ${LEANS.join(", ")}`);
  const tone = get("tone") ? String(get("tone")).toLowerCase() : null;
  if (tone && !["positive", "negative", "neutral"].includes(tone)) throw new Error('tone must be "positive", "negative" or "neutral"');
  const since = get("since");
  const sinceIso = parseSince(since);
  if (since && !sinceIso) throw new Error('since must look like "6h", "2d", "30m" or an ISO date');
  const rawLimit = get("limit");
  const limit = rawLimit == null || rawLimit === "" ? defaultLimit : Math.floor(Number(rawLimit));
  if (!Number.isFinite(limit) || limit < 1) throw new Error("limit must be a positive number");
  const query = String(get("q") || get("query") || "").trim().toLowerCase();
  return {
    section,
    regions,
    leans,
    sources: list(get("source") || get("sources")),
    tone,
    since: sinceIso,
    query,
    terms: query.split(/\s+/).filter(Boolean),
    limit: Math.min(limit, maxLimit)
  };
}

function describeFilters(f) {
  const parts = [];
  if (f.regions.length) parts.push(f.regions.map((r) => REGION_SLUGS.get(r)).join(", "));
  if (f.leans.length) parts.push(f.leans.join(", ") + " leaning");
  if (f.sources.length) parts.push("from " + f.sources.join(", "));
  if (f.tone) parts.push(f.tone + " tone");
  if (f.query) parts.push(`matching "${f.query}"`);
  return parts.join(", ");
}

// Reads a pack. Lines are split once per pack and parsed only when a request returns them.
function openPack(text) {
  const lines = text.split("\n");
  const header = JSON.parse(lines[0]);
  const storyLines = [];
  const articleLines = [];
  const storyIndex = new Map();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line[0] === "S") {
      const fields = line.split("\t", 3);
      storyIndex.set(fields[1], storyLines.length);
      storyLines.push(line);
    } else if (line[0] === "A") articleLines.push(line);
  }
  const parsed = new Map();
  const jsonOf = (line) => {
    let v = parsed.get(line);
    if (!v) parsed.set(line, (v = JSON.parse(line.slice(line.lastIndexOf("\t{") + 1))));
    return v;
  };
  // A quick scan of the raw line before parsing. Lowercased copies are made on the first
  // search and kept with the pack.
  const lower = new Map();
  const textMatches = (line, terms) => {
    if (!terms.length) return true;
    let hay = lower.get(line);
    if (hay === undefined) lower.set(line, (hay = line.toLowerCase()));
    return terms.every((t) => hay.includes(t));
  };

  function articles(f) {
    const out = [];
    const section = "," + f.section + ",";
    const all = f.section === "latest" || f.section === "top";
    for (const line of articleLines) {
      const [, , , sections, source, region, lean, published] = line.split("\t", 8);
      if (f.since && published && published < f.since) break;
      if (!all && !sections.includes(section)) continue;
      if (f.sources.length && !f.sources.includes(source)) continue;
      if (f.regions.length && !f.regions.includes(region)) continue;
      if (f.leans.length && !f.leans.includes(lean)) continue;
      if (!textMatches(line, f.terms)) continue;
      const a = jsonOf(line);
      if (f.terms.length && !f.terms.every((t) => (a.title + " " + a.summary + " " + a.source.name).toLowerCase().includes(t))) continue;
      if (f.tone && a.tone !== f.tone) continue;
      out.push(a);
      if (out.length >= f.limit) break;
    }
    return out;
  }

  function stories(f) {
    const out = [];
    const section = "," + f.section + ",";
    const filtered = f.regions.length || f.leans.length || f.sources.length || f.tone;
    for (const line of storyLines) {
      if (f.section !== "latest" && f.section !== "top" && !line.split("\t", 3)[2].includes(section)) continue;
      if (!textMatches(line, f.terms)) continue;
      const s = jsonOf(line);
      if (f.since && s.published && s.published < f.since) continue;
      if (filtered && !storyArticles(s).some((a) => articleMatches(a, f))) continue;
      out.push(s);
      if (out.length >= f.limit) break;
    }
    return out;
  }

  let articleIndex = null;
  function articleById(id) {
    if (!articleIndex) {
      articleIndex = new Map();
      for (const line of articleLines) articleIndex.set(line.slice(2, line.indexOf("\t", 2)), line);
    }
    const line = articleIndex.get(id);
    return line ? jsonOf(line) : null;
  }
  const storyArticles = (s) => s.articleIds.map(articleById).filter(Boolean);

  function story(id) {
    const i = storyIndex.get(id);
    if (i == null) return null;
    const s = jsonOf(storyLines[i]);
    return { ...s, articles: storyArticles(s) };
  }

  return { header, articles, stories, story, article: articleById };
}

function articleMatches(a, f) {
  if (f.sources.length && !f.sources.includes(a.source.id)) return false;
  if (f.regions.length && !f.regions.includes(slug(a.source.region))) return false;
  if (f.leans.length && !f.leans.includes(a.lean)) return false;
  if (f.tone && a.tone !== f.tone) return false;
  return true;
}

module.exports = { SECTIONS, SECTION_IDS, LEANS, buildPack, openPack, parseFilters, describeFilters, parseSince, slug, SOURCE_COUNT: SOURCES.length };
