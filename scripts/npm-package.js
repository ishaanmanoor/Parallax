// Builds the npm package "parallax-news" into dist-npm/: the CLI, server, library and MCP
// bridge without the desktop app. The repository keeps its own name because the desktop
// app stores settings and installs updates under it.
const fs = require("fs");
const path = require("path");
const pkg = require("../package.json");

const root = path.join(__dirname, "..");
const out = path.join(root, "dist-npm");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const item of ["bin", "lib", "server", "mcp", "src", "docs/INTEGRATION.md", "README.md", "LICENSE"]) {
  fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });
}

const { version, license, author, homepage, repository, bugs, keywords, engines } = pkg;
const dependencies = { ...pkg.dependencies };
delete dependencies["electron-updater"];
fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({
  name: "parallax-news",
  version,
  description: "Open source news aggregator that groups coverage of one story and compares left, center and right. CLI, self hosted server, library and MCP.",
  license, author, homepage, repository, bugs, keywords, engines,
  main: "lib/index.js",
  bin: { "parallax-news": "bin/parallax.js", parallax: "bin/parallax.js", "parallax-mcp": "mcp/stdio.js" },
  dependencies
}, null, 2) + "\n");
console.log(`Built parallax-news ${version} in dist-npm. Publish with: npm publish ./dist-npm`);
