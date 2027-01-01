const test = require("node:test");
const assert = require("node:assert");
const Prefs = require("../src/prefs");

const NOW = Date.parse("2026-10-23T12:00:00Z");
const art = (id, topic, source, title, hoursAgo = 1) => ({
  id, topic, title, source: { name: source }, cluster: { id: "c-" + id },
  published: new Date(NOW - hoursAgo * 36e5).toISOString()
});
const pool = [
  art("a", "Sports", "Fox News", "Yankees win the pennant"),
  art("b", "Technology", "Vox", "New chips power the next AI models"),
  art("c", "Politics", "NPR", "Senate passes a funding bill"),
  art("d", "Technology", "BBC News", "Startups race to build AI chips"),
  art("e", "Health", "NBC News", "Flu season starts early")
];

function memory() {
  const data = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
}

test("a new profile shuffles the same way for the same seed and day", () => {
  const p = { ...Prefs.fresh(), seed: 42 };
  const first = Prefs.rank(p, pool, NOW).map((a) => a.id);
  assert.deepEqual(Prefs.rank(p, pool, NOW).map((a) => a.id), first);
  assert.equal(first.length, pool.length);
});

test("reading technology pushes technology to the top", () => {
  const p = { ...Prefs.fresh(), seed: 7 };
  Prefs.recordRead(p, art("x", "Technology", "Vox", "AI chips are getting cheaper"));
  Prefs.recordRead(p, art("y", "Technology", "BBC News", "Chip makers expand AI factories"));
  const ranked = Prefs.rank(p, pool, NOW).map((a) => a.id);
  assert.deepEqual(ranked.slice(0, 2).sort(), ["b", "d"]);
  assert.equal(p.reads, 2);
});

test("articles already read sink and are only counted once", () => {
  const p = { ...Prefs.fresh(), seed: 7 };
  assert.ok(Prefs.recordRead(p, pool[1]));
  assert.ok(!Prefs.recordRead(p, pool[1]));
  assert.equal(p.reads, 1);
  assert.notEqual(Prefs.rank(p, pool, NOW)[0].id, "b");
});

test("learning can be paused and reset", () => {
  const p = Prefs.fresh();
  p.learn = false;
  assert.ok(!Prefs.recordRead(p, pool[0]));
  p.learn = true;
  Prefs.recordRead(p, pool[0]);
  Prefs.resetHistory(p);
  assert.equal(p.reads, 0);
  assert.deepEqual(p.weights.topic, {});
});

test("for you keeps one article per story and two per outlet", () => {
  const p = { ...Prefs.fresh(), seed: 1 };
  const many = [1, 2, 3, 4].map((i) => art("v" + i, "Technology", "Vox", "AI story " + i));
  const picked = Prefs.forYou(p, [...many, ...pool], 10, NOW);
  assert.ok(picked.filter((a) => a.source.name === "Vox").length <= 2);
  assert.equal(new Set(picked.map((a) => a.cluster.id)).size, picked.length);
});

test("profiles save, load and fall back when storage is broken", () => {
  const store = memory();
  const p = Prefs.fresh();
  Prefs.toggleTopic(p, "topic:Sports");
  Prefs.recordRead(p, pool[0]);
  Prefs.save(p, store);
  const back = Prefs.load(store);
  assert.ok(back.topics.includes("topic:Sports"));
  assert.equal(back.reads, 1);
  assert.deepEqual(Prefs.load({ getItem: () => "{oops" }).topics, Prefs.DEFAULT_TOPICS);
});

test("topic keys match by topic or by outlet region", () => {
  assert.ok(Prefs.topicMatches("topic:Health", pool[4]));
  assert.ok(Prefs.topicMatches("region:UK", { source: { region: "UK" } }));
  assert.equal(Prefs.topicLabel("region:US"), "U.S.");
});

test("appearance settings land on the root element and unknown values fall back", () => {
  const el = { dataset: {} };
  Prefs.applyLook({ ...Prefs.fresh(), theme: "light", accent: "nope", showTone: false, showLean: false }, el);
  assert.equal(el.dataset.theme, "light");
  assert.equal(el.dataset.accent, "blue");
  assert.equal(el.dataset.no, "tone lean");
});

test("reset display restores the look but keeps topics", () => {
  const p = { ...Prefs.fresh(), theme: "light", density: "compact", showCoverage: false, topics: ["topic:Health"] };
  Prefs.resetDisplay(p);
  assert.deepEqual([p.theme, p.density, p.showCoverage, p.topics], ["dark", "comfortable", true, ["topic:Health"]]);
});

test("hidden outlets and muted words remove articles, whole words only", () => {
  const p = Prefs.fresh();
  p.muted = ["AI"];
  assert.ok(Prefs.hides(p, pool[1]));
  assert.ok(!Prefs.hides(p, { ...pool[0], title: "Rain delays the game" }));
  p.hidden = ["Fox News"];
  assert.ok(Prefs.hides(p, pool[0]));
});

test("saving keeps a copy that toggles off again", () => {
  const p = Prefs.fresh();
  Prefs.toggleSaved(p, pool[0]);
  assert.equal(p.saved[0].title, pool[0].title);
  assert.equal(p.saved[0].cluster, undefined);
  Prefs.toggleSaved(p, pool[0]);
  assert.deepEqual(p.saved, []);
});

test("more and fewer like this move an article in For you before anything is read", () => {
  const p = Prefs.fresh();
  Prefs.feedback(p, pool[1], 1);
  assert.equal(Prefs.rank(p, pool, NOW)[0].id, "b");
  Prefs.feedback(p, pool[1], -2);
  assert.equal(Prefs.rank(p, pool, NOW).at(-1).id, "b");
  assert.ok(Prefs.insights(p).topics.every((t) => t.share > 0));
});

test("following a source matches its articles", () => {
  assert.ok(Prefs.topicMatches("source:Vox", pool[1]));
  assert.equal(Prefs.topicLabel("source:Vox"), "Vox");
});

test("layout parts reorder and hide, and new ones keep showing", () => {
  const p = Prefs.fresh();
  Prefs.move(p, "home", "topics", -1);
  assert.deepEqual(Prefs.ordered(p, "home"), ["top", "justIn", "topics", "forYou"]);
  Prefs.toggle(p, "homeOff", "justIn");
  assert.deepEqual(Prefs.shown(p, "home"), ["top", "topics", "forYou"]);
  p.homeOrder = ["forYou", "gone"];
  assert.deepEqual(Prefs.ordered(p, "home"), ["forYou", "top", "justIn", "topics"]);
});

test("an imported profile keeps only known keys of the right type", () => {
  const out = Prefs.normalize({ v: 1, theme: 3, topics: ["topic:Health", 7], saved: [{ id: "x" }, { id: "y", title: "t", source: { name: "n" } }], weights: { topic: [] }, extra: "no" });
  assert.equal(out.theme, "dark");
  assert.deepEqual(out.topics, ["topic:Health"]);
  assert.deepEqual(out.saved.map((a) => a.id), ["y"]);
  assert.deepEqual(out.weights.topic, {});
  assert.equal(out.extra, undefined);
});

test("an imported profile cannot carry markup into the page", () => {
  const out = Prefs.normalize({ v: 1, topics: ['"><img>:x', "nocolon", "source:Vox"],
    saved: [{ id: "a", title: "t", source: { name: "n", label: {} }, cluster: { id: "c", articles: { length: '"><img>' } }, sentiment: { compound: "<b>" } }] });
  assert.deepEqual(out.topics, ["source:Vox"]);
  assert.deepEqual(out.saved[0], { id: "a", title: "t", source: { name: "n" }, sentiment: { compound: 0 } });
});
