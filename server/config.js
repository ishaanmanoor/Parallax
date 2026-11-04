// Configuration for self hosted copies: which outlets to read, extra feeds of your own, and
// named custom feeds with fixed filters. Used by the CLI (bin/parallax.js), the library
// (lib/index.js) and the Docker image. A config file is JSON:
//
// {
//   "outlets": ["coindesk", "decrypt", "bloomberg"],   // only these built in outlets (optional)
//   "exclude": ["dailymail"],                           // drop these (optional)
//   "extraSources": [                                   // your own feeds (optional)
//     { "id": "myblog", "name": "My Blog", "feeds": ["https://example.com/feed.xml"], "beat": "crypto" }
//   ],
//   "sections": ["crypto", "business"],                 // only serve these sections (optional)
//   "customFeeds": [                                    // extra named feeds (optional)
//     { "name": "right-politics", "section": "politics", "lean": "right", "since": "24h" }
//   ],
//   "baseUrl": "https://news.example.com"               // public URL used in feed links (optional)
// }
const fs = require("fs");
const { SOURCES, REGIONS } = require("./sources");
const { SECTION_IDS, parseFilters } = require("./sections");

const BEATS = ["tech", "science", "health", "sports", "culture", "crypto", "climate"];
const list = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((x) => String(x).trim()).filter(Boolean);

function siteOf(url) {
  return new URL(url).hostname.replace(/^(www|feeds|rss|api|moxie|en)\./, "");
}

// Checks one user supplied outlet and fills the same defaults sources.js uses.
function checkSource(s, i) {
  const where = `extraSources[${i}]`;
  if (!s || typeof s !== "object") throw new Error(`${where} must be an object`);
  if (!/^[a-z0-9_-]{1,40}$/i.test(s.id || "")) throw new Error(`${where}.id must be letters, numbers, - or _`);
  if (!s.name) throw new Error(`${where}.name is required`);
  const feeds = list(s.feeds);
  if (!feeds.length) throw new Error(`${where}.feeds needs at least one feed URL`);
  for (const f of feeds) {
    let u;
    try {
      u = new URL(f);
    } catch {
      throw new Error(`${where} has a bad feed URL: ${f}`);
    }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`${where} feeds must be http or https: ${f}`);
  }
  if (s.lean != null && ![-2, -1, 0, 1, 2].includes(s.lean)) throw new Error(`${where}.lean must be -2 to 2 or null`);
  if (s.region && !REGIONS.includes(s.region)) throw new Error(`${where}.region must be one of ${REGIONS.join(", ")}`);
  if (s.beat && !BEATS.includes(s.beat)) throw new Error(`${where}.beat must be one of ${BEATS.join(", ")}`);
  return {
    kind: s.kind === "markets" ? "markets" : "news",
    region: s.region || "US",
    lean: s.lean ?? null,
    ratedBy: s.lean != null ? s.ratedBy || "Self rated" : undefined,
    nonpolitical: !!s.nonpolitical || (!!s.beat && s.beat !== "climate" && s.lean == null),
    beat: s.beat || undefined,
    id: s.id,
    name: String(s.name),
    feeds,
    site: s.site || siteOf(feeds[0])
  };
}

// Reads a config file (or a plain object) and command line style overrides into one config.
function loadConfig({ file = null, outlets, exclude, extraSources, sections, customFeeds, baseUrl } = {}) {
  let cfg = {};
  if (file) {
    try {
      cfg = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error(`could not read config ${file}: ${err.message}`);
    }
  }
  const merged = {
    outlets: list(outlets ?? cfg.outlets),
    exclude: list(exclude ?? cfg.exclude),
    extraSources: extraSources ?? cfg.extraSources ?? [],
    sections: list(sections ?? cfg.sections),
    customFeeds: customFeeds ?? cfg.customFeeds ?? [],
    baseUrl: baseUrl ?? cfg.baseUrl ?? null
  };

  const known = new Set(SOURCES.map((s) => s.id));
  const unknown = [...merged.outlets, ...merged.exclude].filter((id) => !known.has(id));
  if (unknown.length) throw new Error(`unknown outlet ids: ${unknown.join(", ")}. Run "parallax outlets" for the list`);
  let sources = merged.outlets.length ? SOURCES.filter((s) => merged.outlets.includes(s.id)) : [...SOURCES];
  sources = sources.filter((s) => !merged.exclude.includes(s.id));
  const extra = merged.extraSources.map(checkSource);
  for (const e of extra) {
    if (sources.some((s) => s.id === e.id)) throw new Error(`extra source id "${e.id}" is already used`);
    sources.push(e);
  }
  if (!sources.length) throw new Error("no outlets left to read");

  const badSection = merged.sections.find((s) => !SECTION_IDS.includes(s));
  if (badSection) throw new Error(`unknown section "${badSection}", use one of ${SECTION_IDS.join(", ")}`);

  const customs = merged.customFeeds.map((f, i) => {
    if (!/^[a-z0-9_-]{1,60}$/i.test(f?.name || "")) throw new Error(`customFeeds[${i}].name must be letters, numbers, - or _`);
    const { name, ...filters } = f;
    parseFilters(filters); // throws on bad filters
    return { name, filters };
  });

  if (merged.baseUrl && !/^https?:\/\//.test(merged.baseUrl)) throw new Error("baseUrl must start with http:// or https://");
  return { sources, sections: merged.sections.length ? merged.sections : null, customFeeds: customs, baseUrl: merged.baseUrl ? merged.baseUrl.replace(/\/+$/, "") : null };
}

module.exports = { loadConfig, checkSource, BEATS };
