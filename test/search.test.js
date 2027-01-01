const test = require("node:test");
const assert = require("node:assert");
const Search = require("../src/search");

const NOW = Date.parse("2026-10-23T12:00:00Z");
const art = (title, source = "BBC News", hoursAgo = 2) => ({ title, summary: "", source: { name: source }, published: new Date(NOW - hoursAgo * 36e5).toISOString() });
const hit = (q, a) => Search.matches(Search.parse(q), a, NOW);

test("words, phrases, exclusions, source and age all narrow a search", () => {
  const a = art("Central bank holds interest rates");
  assert.ok(hit('rates "central bank"', a));
  assert.ok(!hit('"bank central"', a));
  assert.ok(!hit("rates -holds", a));
  assert.ok(hit('source:"BBC News" when:1d', a));
  assert.ok(!hit('source:"Fox News"', a));
  assert.ok(!hit("when:1h", a));
});

test("the advanced fields build a query that parses back", () => {
  const q = Search.build({ phrase: "central bank", words: "rates", not: "crypto stocks", source: "BBC News", when: "7d" });
  assert.equal(q, '"central bank" rates -crypto -stocks source:"BBC News" when:7d');
  assert.deepEqual(Search.parse(q), { words: ["central bank", "rates"], not: ["crypto", "stocks"], source: "bbc news", hours: 168 });
});

test("subtopics are names shared by several stories, from sentence case headlines", () => {
  const cluster = (title) => ({ articles: [art(title)] });
  const list = ["Phones from Apple get dearer", "Why did Apple raise prices", "A court rules against Apple", "Apple And Google Make Big News"].map(cluster);
  assert.deepEqual(Search.subtopics(list, "Technology"), ["Apple"]);
});
