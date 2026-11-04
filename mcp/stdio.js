#!/usr/bin/env node
// Parallax MCP server over stdio, for MCP clients that launch a local command instead of
// connecting to a URL. It has no dependencies and forwards each JSON-RPC message to the
// hosted endpoint, so it works without the desktop app open.
//
//   node mcp/stdio.js
//   PARALLAX_URL=http://127.0.0.1:5173 node mcp/stdio.js   # use a local server instead
const readline = require("readline");

const BASE = (process.env.PARALLAX_URL || "https://parallax.ishman.workers.dev").replace(/\/+$/, "");
const ENDPOINT = BASE + "/mcp";

const write = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

async function forward(msg) {
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(30000)
    });
    if (res.status === 202) return;
    const text = await res.text();
    if (!res.ok && !text.startsWith("{") && !text.startsWith("[")) throw new Error(`HTTP ${res.status}`);
    const out = JSON.parse(text);
    for (const m of Array.isArray(out) ? out : [out]) write(m);
  } catch (err) {
    for (const m of Array.isArray(msg) ? msg : [msg]) {
      if (m && m.id != null) write({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: `Parallax at ${BASE} is unreachable: ${err.message}` } });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
  }
  forward(msg);
});
// When the client closes stdin, in flight requests finish and the process then exits on its
// own. Calling process.exit while fetch sockets close trips a libuv assertion on Windows.
