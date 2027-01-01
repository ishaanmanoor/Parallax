// Search operators and topic subtopics. Also loads under Node so the tests can use it.
(function (root) {
  const HOURS = { "1h": 1, "1d": 24, "7d": 168 };

  // Reads `"exact phrase" word -excluded source:"BBC News" when:1d`.
  function parse(query) {
    const q = { words: [], not: [], source: "", hours: 0 };
    const token = /(-?)(?:(source|when):)?(?:"([^"]*)"?|(\S+))/gi;
    for (const [, minus, op, quoted, bare] of String(query || "").matchAll(token)) {
      const value = (quoted ?? bare).toLowerCase().trim();
      if (!value) continue;
      if (op?.toLowerCase() === "source") q.source = value;
      else if (op) q.hours = HOURS[value] || 0;
      else (minus ? q.not : q.words).push(value);
    }
    return q;
  }

  function matches(q, a, now = Date.now()) {
    if (q.source && a.source.name.toLowerCase() !== q.source) return false;
    if (q.hours && !(now - Date.parse(a.published) <= q.hours * 36e5)) return false;
    const text = `${a.title} ${a.summary || ""} ${a.source.name}`.toLowerCase();
    return q.words.every((w) => text.includes(w)) && !q.not.some((w) => text.includes(w));
  }

  // Builds the query text from the advanced search fields.
  function build({ phrase, words, not, source, when }) {
    const clean = (s) => String(s || "").replace(/"/g, "").trim();
    return [
      clean(phrase) && `"${clean(phrase)}"`,
      clean(words),
      ...clean(not).split(/\s+/).filter(Boolean).map((w) => "-" + w),
      clean(source) && `source:"${clean(source)}"`,
      HOURS[when] && "when:" + when
    ].filter(Boolean).join(" ");
  }

  const NOT_SUBJECTS = new Set("The This That These Those What When Where Why How Who New After Over Amid With From Says Will Could Here First Last Year Day Week Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December".split(" "));

  // Names that several stories share, such as people, places and companies. Only sentence
  // case headlines are read, because title case capitalises every word.
  function subtopics(clusters, topic, limit = 8) {
    const counts = new Map();
    for (const c of clusters) {
      const names = new Set();
      for (const a of c.articles) {
        const words = a.title.match(/[\p{L}][\p{L}'’-]*/gu) || [];
        const capitals = words.filter((w) => /^\p{Lu}/u.test(w)).length;
        if (capitals > words.length * 0.5) continue;
        for (const w of words.slice(1)) {
          const name = w.replace(/['’]s$/, "");
          if (/^\p{Lu}/u.test(name) && name.length > 2 && !NOT_SUBJECTS.has(name) && name !== topic) names.add(name);
        }
      }
      for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
    }
    return [...counts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => name);
  }

  const api = { parse, matches, build, subtopics };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ParallaxSearch = api;
})(typeof window !== "undefined" ? window : globalThis);
