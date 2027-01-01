const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = path.join(__dirname, "..", "src");
const read = (f) => fs.readFileSync(path.join(src, f), "utf8");

test("the offline cache holds every file the page loads", () => {
  const shell = JSON.parse(read("sw.js").match(/const SHELL = (\[[\s\S]*?\]);/)[1]);
  const linked = [...read("index.html").matchAll(/<(?:script src|link rel="(?:stylesheet|manifest|icon)" href)="(?!https?:)([^"]+)"/g)].map((m) => m[1]);
  for (const file of linked) assert.ok(shell.includes(file), `${file} is missing from SHELL`);
  for (const file of shell) assert.ok(fs.existsSync(path.join(src, file)), `${file} does not exist`);
});
