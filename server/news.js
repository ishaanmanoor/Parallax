const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { SOURCES, leanLabelFor } = require("./sources");
const { parseFeed } = require("./rss");
const { analyzeSentiment, analyzeLoaded } = require("./sentiment");
const { analyzeBias, leanLabel, LEFT, RIGHT } = require("./bias");
const { classify } = require("./topics");
const { clusterArticles } = require("./cluster");
const { createLeanModel } = require("./lean-model");
const { createImageFinder, isPublicUrl } = require("./images");

const TTL = 5 * 60 * 1000;
const MAX_AGE = 72 * 36e5;
const PER_FEED = 25;
const CONCURRENCY = 16;
// How long the first response waits for article page images. The rest keep loading in the
// background and show up in the cached result as they arrive.
const IMAGE_WAIT = 2500;
const UA = "Mozilla/5.0 (compatible; ParallaxReader/2.0)";

// Feeds a reader added may name a private host themselves, but a redirect from there may only
// stay on that host or go to a public one, so a third party cannot aim it at the local network.
async function fetchText(link, source) {
  const typed = new URL(link).host;
  const options = { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(12000), redirect: source?.own ? "manual" : "follow" };
  let url = link;
  let res = await fetch(url, options);
  for (let hops = 0; source?.own && res.status >= 300 && res.status < 400 && res.headers.get("location"); hops++) {
    url = new URL(res.headers.get("location"), url).href;
    if (hops > 4 || (new URL(url).host !== typed && !isPublicUrl(url))) throw new Error("blocked redirect");
    res.body?.cancel().catch(() => {});
    res = await fetch(url, options);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Offline mode for development and tests: reads <dir>/<source id>.xml for the first feed of each source.
function fixtureFetcher(dir) {
  return async (url) => {
    const source = SOURCES.find((s) => s.feeds[0] === url);
    if (!source) throw new Error("no fixture");
    return fs.readFile(path.join(dir, `${source.id}.xml`), "utf8");
  };
}

// Rated outlets keep their published lean. Unrated outlets take the model estimate when there is one.
function describeSource(source, estimate) {
  const estimated = source.lean == null && estimate != null;
  const lean = estimated ? estimate.lean : source.lean;
  const label = source.nonpolitical ? "Nonpolitical" : estimated ? `${leanLabel(lean / 2)} (est.)` : leanLabelFor(source.lean);
  const ratedBy = source.lean != null ? source.ratedBy || "AllSides" : estimated ? "Phrase model" : null;
  return { id: source.id, name: source.name, lean, rated: source.lean != null, ratedBy, estimated, nonpolitical: !!source.nonpolitical, label, region: source.region, kind: source.kind, beat: source.beat || null, site: source.site };
}

const phraseWeight = (found, dict) => found.reduce((s, p) => s + dict[p], 0);

function analyze(item, source) {
  const text = `${item.title}. ${item.summary}`;
  return {
    id: crypto.createHash("sha1").update(item.link).digest("hex").slice(0, 12),
    source: describeSource(source, null),
    title: item.title,
    summary: item.summary,
    link: item.link,
    image: item.image,
    published: item.published,
    topic: classify(text, item.categories),
    sentiment: analyzeSentiment(text),
    loaded: analyzeLoaded(text),
    bias: null
  };
}

// Runs async jobs with at most `limit` in flight.
async function pool(jobs, limit) {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) await jobs[next++]();
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms).unref?.());

// `sources` defaults to every outlet in sources.js. Self hosted copies pass their own list,
// see server/config.js.
async function buildNews(fetcher, now = Date.now(), { images = null, leanModel = createLeanModel(), onProgress = () => {}, sources = SOURCES } = {}) {
  const seen = new Set();
  const collected = [];
  const tally = new Map(sources.map((s) => [s.id, { count: 0, errors: [] }]));
  const jobs = sources.flatMap((source) =>
    source.feeds.map((url) => async () => {
      const t = tally.get(source.id);
      try {
        const items = parseFeed(await fetcher(url, source))
          .filter((i) => !i.published || now - Date.parse(i.published) < MAX_AGE)
          .slice(0, PER_FEED);
        for (const item of items) {
          if (seen.has(item.link)) continue;
          seen.add(item.link);
          collected.push({ item, source, article: analyze(item, source) });
          t.count++;
        }
      } catch (err) {
        t.errors.push(err.message);
      }
    })
  );
  let done = 0;
  const total = jobs.length;
  onProgress({ phase: "feeds", done, total });
  await pool(jobs.map((job) => () => job().finally(() => onProgress({ phase: "feeds", done: ++done, total }))), CONCURRENCY);
  onProgress({ phase: "analyzing", done, total });

  // Add this cycle's framing phrases to the outlet evidence, then score every article.
  const texts = collected.map(({ item }) => `${item.title}. ${item.summary} ${item.body}`);
  const evidence = collected
    .map(({ source, article }, i) => {
      const { framing } = analyzeBias(texts[i], null);
      return { id: article.id, outlet: source.id, left: phraseWeight(framing.left, LEFT), right: phraseWeight(framing.right, RIGHT), nonpolitical: source.nonpolitical };
    })
    .filter((e) => !e.nonpolitical);
  const model = leanModel.update(evidence, sources.filter((s) => !s.nonpolitical));
  collected.forEach(({ source, article }, i) => {
    article.source = describeSource(source, model.outlets.get(source.id));
    article.bias = analyzeBias(texts[i], article.source.lean, article.source.estimated);
  });
  const articles = collected.map((c) => c.article);

  const status = sources.map((s) => {
    const { count, errors } = tally.get(s.id);
    const info = describeSource(s, model.outlets.get(s.id));
    return { ...info, ok: count > 0, count, error: count ? null : errors[0] || "empty feed" };
  });
  const clusters = clusterArticles(articles, now);
  const news = {
    updated: new Date(now).toISOString(),
    sample: false,
    sources: status,
    articleCount: articles.length,
    model: {
      ready: model.ready,
      trainedOn: model.trainedOn,
      evidence: model.evidence,
      estimated: model.outlets.size,
      validation: model.validation
    },
    imagesPending: 0,
    clusters
  };

  if (images) {
    // Top ranked stories first, so what shows on screen fills in before the long tail.
    const owner = new Map();
    clusters.forEach((c) => c.articles.forEach((a) => owner.set(a, c)));
    const queue = clusters.flatMap((c) => c.articles).filter((a) => !a.image && a.link);
    news.imagesPending = queue.length;
    onProgress({ phase: "images", done: 0, total: queue.length });
    const fill = images.fill(queue, (a) => {
      news.imagesPending--;
      const c = owner.get(a);
      if (a.image && c && !c.image) c.image = a.image;
    });
    await Promise.race([fill, delay(IMAGE_WAIT)]);
  }
  onProgress({ phase: "ready", done: total, total });
  return news;
}

// Live mode rebuilds in the background on a timer and tells listeners about each new edition.
// Requests are always answered from the cache once there is one, so pages never wait on a rebuild.
const LIVE_EVERY = 3 * 60 * 1000;

function createNewsService({
  fetcher = process.env.PARALLAX_FIXTURES ? fixtureFetcher(process.env.PARALLAX_FIXTURES) : fetchText,
  images = process.env.PARALLAX_FIXTURES ? null : createImageFinder(),
  dataDir = process.env.PARALLAX_DATA || null,
  ttl = TTL,
  live = !process.env.PARALLAX_FIXTURES,
  liveEvery = LIVE_EVERY,
  // The clock for article age, so tests can pin it to their fixtures' dates.
  now = Date.now,
  sources = SOURCES
} = {}) {
  const leanModel = createLeanModel({ dataDir });
  const listeners = new Set();
  let cache = null;
  let pending = null;
  let timer = null;
  let progress = { phase: "idle", done: 0, total: 0 };

  function rebuild() {
    pending ||= buildNews(fetcher, now(), { images, leanModel, sources, onProgress: (p) => (progress = p) })
      .then((data) => {
        // Keep serving the last good result when every feed fails.
        if (data.articleCount || !cache) {
          cache = { data, at: Date.now() };
          listeners.forEach((fn) => fn(data));
        }
        return cache.data;
      })
      .finally(() => (pending = null));
    return pending;
  }

  async function getNews() {
    if (live && !timer) timer = setInterval(() => rebuild().catch(() => {}), liveEvery).unref?.() || true;
    if (!cache) return rebuild();
    if (Date.now() - cache.at >= ttl) rebuild().catch(() => {});
    return cache.data;
  }
  // Load progress for the startup screen. Once a result is cached it reports ready.
  getNews.progress = () => (cache ? { phase: "ready", done: 1, total: 1, sources: sources.length } : { ...progress, sources: sources.length });
  getNews.onUpdate = (fn) => listeners.add(fn);
  // Changes the outlets being read. A copy already serving news fetches again right away.
  getNews.setSources = async (list) => {
    sources = list;
    if (!cache && !pending) return;
    await pending;
    await rebuild();
  };
  return getNews;
}

module.exports = { createNewsService, buildNews, fixtureFetcher, fetchText };
