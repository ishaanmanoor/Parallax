// Reading profile behind For you and Your topics. It lives in localStorage, so it stays
// on this device and never leaves it. Also loads under Node so the tests can use it.
(function (root) {
  const KEY = "parallax.profile.v1";
  const DECAY = 0.97;
  const MAX_WORDS = 400;
  const MAX_READ = 300;
  const MAX_SAVED = 200;
  const TOPICS = ["Politics", "World", "Markets", "Business", "Technology", "Health", "Climate", "Sports", "Culture"];
  const REGIONS = ["US", "UK", "Europe", "Canada", "Asia-Pacific", "South Asia", "Middle East", "Africa", "Latin America"];
  const START_PAGES = ["home", "foryou", "latest", "world", "markets"];
  const DEFAULT_TOPICS = ["region:US", "topic:World", "topic:Markets"];
  // The choices behind each appearance setting. The first of each is the default.
  const LOOK = {
    theme: ["dark", "light", "system"],
    accent: ["blue", "purple", "green", "orange", "pink"],
    font: ["roboto", "system", "serif"],
    density: ["comfortable", "compact"]
  };
  // The parts of the page a reader can hide and reorder, as [id, name] in their default order.
  const LAYOUT = {
    home: [["top", "Top stories"], ["justIn", "Just in"], ["forYou", "For you"], ["topics", "Your topics"]],
    aside: [["local", "Local headlines"], ["pulse", "Market pulse"], ["latest", "Latest"], ["tone", "Tone by topic"]],
    tabs: [["foryou", "For you"], ["following", "Following"], ["latest", "Latest"], ["world", "World"], ["markets", "Markets"],
      ...["Politics", "Business", "Technology", "Health", "Climate", "Sports", "Culture"].map((t) => ["topic/" + t, t])]
  };
  const DISPLAY_KEYS = ["barStyle", "textSize", "ticker", "thumbs", "splash", "startPage", "showTone", "showCoverage", "showLean", "shortcuts", "briefing", "tickerOff",
    ...Object.keys(LOOK), ...Object.keys(LAYOUT).flatMap((g) => [g + "Order", g + "Off"])];
  const STOP = new Set(
    "about after again also amid back been before being could does down during from have here into just keep last like made make many more most much must news next only other over said says should some still than that their them then there these they this those through under until upon very want were what when where which while will with would year years your".split(" ")
  );

  const fresh = () => ({
    v: 1,
    topics: DEFAULT_TOPICS.slice(),
    barStyle: "diverging",
    learn: true,
    textSize: "default",
    ticker: true,
    thumbs: true,
    splash: true,
    startPage: "home",
    saved: [],
    searches: [],
    hidden: [],
    muted: [],
    theme: LOOK.theme[0],
    accent: LOOK.accent[0],
    font: LOOK.font[0],
    density: LOOK.density[0],
    showTone: true,
    showCoverage: true,
    showLean: true,
    shortcuts: true,
    briefing: true,
    placeName: "",
    placeLat: 0,
    placeLon: 0,
    tempUnit: "F",
    tickerOff: [],
    homeOrder: [],
    homeOff: [],
    asideOrder: [],
    asideOff: [],
    tabsOrder: [],
    tabsOff: [],
    seed: Math.floor(Math.random() * 2 ** 31),
    reads: 0,
    weights: { topic: {}, source: {}, word: {} },
    read: []
  });

  const isRecord = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const isSaved = (a) => isRecord(a) && typeof a.id === "string" && typeof a.title === "string" && isRecord(a.source) && typeof a.source.name === "string";
  // The only shape a saved article takes. Anything else, such as a nested story, is dropped,
  // and values that reach the page unescaped are forced to their type.
  function savedCopy(a) {
    const out = {};
    for (const k of ["id", "title", "link", "summary", "published", "topic", "image"]) if (typeof a[k] === "string") out[k] = a[k];
    out.source = Object.fromEntries(Object.entries(a.source).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v)));
    out.sentiment = { compound: Number(a.sentiment?.compound) || 0 };
    return out;
  }
  const isFollowKey = (k) => /^(topic|region|source):./.test(k);

  // A profile can come from storage, the server or an imported file, so only known keys of
  // the right type are kept.
  function normalize(p) {
    const base = fresh();
    if (!p || p.v !== 1) return base;
    for (const [k, def] of Object.entries(base)) {
      const v = p[k];
      if (Array.isArray(def)) {
        if (!Array.isArray(v)) continue;
        if (k === "saved") base[k] = v.filter(isSaved).map(savedCopy);
        else if (k === "read") base[k] = v;
        else base[k] = v.filter((x) => typeof x === "string" && (k !== "topics" || isFollowKey(x)));
      } else if (k === "weights") {
        if (isRecord(v)) for (const group of Object.keys(def)) if (isRecord(v[group])) def[group] = v[group];
      } else if (typeof v === typeof def) base[k] = v;
    }
    return base;
  }

  // Ids of one LAYOUT group in the reader's order. Parts added in a later release keep
  // their default place at the end rather than disappearing.
  function ordered(p, group) {
    const all = LAYOUT[group].map(([id]) => id);
    const mine = p[group + "Order"].filter((id) => all.includes(id));
    return [...mine, ...all.filter((id) => !mine.includes(id))];
  }
  const shown = (p, group) => ordered(p, group).filter((id) => !p[group + "Off"].includes(id));

  function move(p, group, id, by) {
    const ids = ordered(p, group);
    const from = ids.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    p[group + "Order"] = ids;
  }

  function load(storage = root.localStorage) {
    try {
      return normalize(JSON.parse(storage.getItem(KEY)));
    } catch {
      return fresh();
    }
  }

  function save(p, storage = root.localStorage) {
    try {
      storage.setItem(KEY, JSON.stringify(p));
    } catch {
      // Private windows and blocked storage still get a working, unsaved profile.
    }
  }

  const keywords = (text) => [...new Set(String(text || "").toLowerCase().match(/[a-z][a-z']{3,}/g) || [])].filter((w) => !STOP.has(w));

  // Stable pseudo random number in [0, 1) for a seed and an article id.
  function rand(seed, id) {
    let h = 2166136261;
    for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    let t = (seed ^ h) + 0x6d2b79f5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Older interests fade a little with every new read so the feed follows what you read now.
  function recordRead(p, a) {
    if (!p.learn || !a?.id || p.read.includes(a.id)) return false;
    const w = p.weights;
    for (const map of [w.topic, w.source, w.word]) for (const k in map) map[k] *= DECAY;
    if (a.topic) w.topic[a.topic] = (w.topic[a.topic] || 0) + 1;
    if (a.source?.name) w.source[a.source.name] = (w.source[a.source.name] || 0) + 1;
    keywords(a.title).forEach((k) => (w.word[k] = (w.word[k] || 0) + 0.5));
    const words = Object.entries(w.word);
    if (words.length > MAX_WORDS) w.word = Object.fromEntries(words.sort((x, y) => y[1] - x[1]).slice(0, MAX_WORDS));
    p.read = [a.id, ...p.read].slice(0, MAX_READ);
    p.reads++;
    return true;
  }

  // "More like this" and "Fewer like this". An explicit choice counts even with learning off.
  function feedback(p, a, sign) {
    const w = p.weights;
    const bump = (map, k, by) => k && (map[k] = (map[k] || 0) + sign * by);
    bump(w.topic, a.topic, 2);
    bump(w.source, a.source?.name, 2);
    keywords(a.title).forEach((k) => bump(w.word, k, 1));
  }

  const maxOf = (m) => Math.max(1e-9, ...Object.values(m).map(Math.abs));

  // Ranks articles by learned topic, outlet and headline word affinity plus freshness.
  // With no reading history the order is a shuffle that changes once a day.
  function rank(p, articles, now = Date.now()) {
    const day = Math.floor(now / 864e5);
    const w = p.weights;
    const max = { topic: maxOf(w.topic), source: maxOf(w.source), word: maxOf(w.word) };
    const read = new Set(p.read);
    const score = (a) => {
      const noise = rand(p.seed + day, a.id);
      const seen = read.has(a.id) ? 3 : 0;
      if (!p.reads && !Object.keys(w.topic).length) return noise - seen;
      const topic = (w.topic[a.topic] || 0) / max.topic;
      const source = (w.source[a.source?.name] || 0) / max.source;
      const words = Math.min(2, keywords(a.title).reduce((s, k) => s + (w.word[k] || 0), 0) / max.word);
      const hours = a.published ? Math.max(0, (now - Date.parse(a.published)) / 36e5) : 48;
      return 3 * topic + 1.5 * source + words + Math.exp(-hours / 24) + 0.6 * noise - seen;
    };
    return articles.map((a) => [a, score(a)]).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
  }

  // Top n ranked articles, at most one per story and two per outlet.
  function forYou(p, articles, n, now) {
    const stories = new Set();
    const outlets = {};
    const picked = [];
    for (const a of rank(p, articles, now)) {
      const story = a.cluster?.id || a.id;
      const outlet = a.source?.name;
      if (stories.has(story) || (outlets[outlet] || 0) >= 2) continue;
      stories.add(story);
      outlets[outlet] = (outlets[outlet] || 0) + 1;
      picked.push(a);
      if (picked.length === n) break;
    }
    return picked;
  }

  function top(map, n) {
    const liked = Object.entries(map).filter(([, v]) => v > 0);
    const total = liked.reduce((s, [, v]) => s + v, 0) || 1;
    return liked.sort((x, y) => y[1] - x[1]).slice(0, n).map(([name, v]) => ({ name, share: v / total }));
  }

  const insights = (p) => ({ reads: p.reads, topics: top(p.weights.topic, 6), sources: top(p.weights.source, 6) });

  // Adds a value to one of the profile's lists, or removes it when it is already there.
  function toggle(p, list, value) {
    p[list] = p[list].includes(value) ? p[list].filter((v) => v !== value) : [...p[list], value];
  }
  const toggleTopic = (p, key) => toggle(p, "topics", key);

  // A saved article keeps its own copy, since feeds drop stories after a few days.
  function toggleSaved(p, a) {
    if (p.saved.some((s) => s.id === a.id)) return void (p.saved = p.saved.filter((s) => s.id !== a.id));
    p.saved = [savedCopy(a), ...p.saved].slice(0, MAX_SAVED);
  }

  // Hidden outlets, and headlines or summaries containing a muted word or phrase.
  function hides(p, a) {
    if (p.hidden.includes(a.source?.name)) return true;
    if (!p.muted.length) return false;
    const text = ` ${a.title} ${a.summary || ""} `.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
    return p.muted.some((m) => text.includes(` ${m.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `));
  }

  function resetHistory(p) {
    Object.assign(p, { reads: 0, weights: { topic: {}, source: {}, word: {} }, read: [] });
  }

  // Followed keys are "topic:Health", "region:US" or "source:BBC News".
  const splitKey = (key) => [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const topicLabel = (key) => (key === "region:US" ? "U.S." : splitKey(key)[1]);
  const topicMatches = (key, a) => {
    const [kind, value] = splitKey(key);
    if (kind === "source") return a.source?.name === value;
    return kind === "region" ? a.source?.region === value : a.topic === value;
  };

  // Restores display settings to their defaults but keeps topics and reading history.
  function resetDisplay(p) {
    const base = fresh();
    for (const k of DISPLAY_KEYS) p[k] = base[k];
  }

  // Reflects the appearance settings on <html>, where the stylesheet picks them up.
  function applyLook(p, el = root.document?.documentElement) {
    if (!el) return;
    for (const [key, choices] of Object.entries(LOOK)) el.dataset[key] = choices.includes(p[key]) ? p[key] : choices[0];
    el.dataset.text = p.textSize;
    el.dataset.no = [["tone", p.showTone], ["coverage", p.showCoverage], ["lean", p.showLean]].filter(([, on]) => !on).map(([k]) => k).join(" ");
  }

  const api = { TOPICS, REGIONS, LOOK, LAYOUT, ordered, shown, move, applyLook, START_PAGES, DEFAULT_TOPICS, fresh, normalize, resetDisplay, load, save, keywords, rand, recordRead, feedback, rank, forYou, insights, toggle, toggleTopic, toggleSaved, hides, splitKey, resetHistory, topicLabel, topicMatches };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.ParallaxPrefs = api;
    // Loaded in <head>, so the saved look is in place before anything is painted.
    applyLook(load());
  }
})(typeof window !== "undefined" ? window : globalThis);
