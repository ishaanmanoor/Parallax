// Fetches a feed a reader added. An address they typed that is plainly local, such as a
// server on their network, is trusted for that host alone. Every other hop, including the
// first for a public looking name, must be and must resolve to a public address.
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const { isPublicUrl, publicLookup } = require("./images");

const MAX_BYTES = 5 * 1024 * 1024;
const DECODE = { gzip: zlib.gunzipSync, deflate: zlib.inflateSync, br: zlib.brotliDecompressSync };

function get(url, lookup, signal) {
  return new Promise((resolve, reject) => {
    const options = {
      headers: { "User-Agent": "Parallax", Accept: "application/rss+xml, application/xml, text/xml, */*", "Accept-Encoding": "identity" },
      // A fresh connection each time, so one made without the check is never reused.
      agent: false,
      lookup,
      signal
    };
    (url.protocol === "https:" ? https : http).get(url, options, resolve).on("error", reject);
  });
}

async function fetchOwnFeed(link) {
  const typed = new URL(link);
  const local = !isPublicUrl(link);
  const signal = AbortSignal.timeout(12000);
  let url = typed;
  for (let hops = 0; hops <= 4; hops++) {
    const trusted = local && url.hostname === typed.hostname;
    if (!trusted && !isPublicUrl(url.href)) throw new Error("blocked redirect");
    const res = await get(url, trusted ? undefined : publicLookup, signal);
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.destroy();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.statusCode !== 200) {
      res.destroy();
      throw new Error(`HTTP ${res.statusCode}`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("feed is too large");
      chunks.push(chunk);
    }
    const decode = DECODE[res.headers["content-encoding"]];
    const body = Buffer.concat(chunks);
    return new TextDecoder().decode(decode ? decode(body, { maxOutputLength: MAX_BYTES }) : body);
  }
  throw new Error("blocked redirect");
}

module.exports = { fetchOwnFeed };
