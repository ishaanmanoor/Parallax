// Model Context Protocol server for Parallax. Stateless JSON-RPC, so the same handler serves
// the hosted Streamable HTTP endpoint (POST /mcp on the website and the local server) and the
// stdio bridge in mcp/stdio.js. Every tool is read only.
const { SECTION_IDS, LEANS } = require("./sections");
const { REGIONS } = require("./sources");
const { version } = require("../package.json");

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const filterProps = {
  section: { type: "string", enum: SECTION_IDS, description: "News section. latest is every article, top is the ranked big stories." },
  region: { type: "string", description: `Comma separated outlet regions: ${REGIONS.join(", ")}` },
  lean: { type: "string", description: `Comma separated lean buckets: ${LEANS.join(", ")}` },
  source: { type: "string", description: "Comma separated outlet ids from list_sources, such as coindesk,bloomberg" },
  tone: { type: "string", enum: ["positive", "negative", "neutral"], description: "Only articles with this sentiment" },
  since: { type: "string", description: 'Only items newer than this, like "6h", "2d", "30m" or an ISO date' },
  query: { type: "string", description: "Words that must all appear in the headline, summary or outlet name" },
  limit: { type: "integer", minimum: 1, maximum: 100, description: "How many items to return (default 20)" }
};
const pick = (...keys) => Object.fromEntries(keys.map((k) => [k, filterProps[k]]));
const readOnly = { readOnlyHint: true, openWorldHint: true };

const TOOLS = [
  {
    name: "list_sections",
    title: "List news sections",
    description: "Lists the news sections (politics, business, markets, crypto, technology, world and more) with article counts and their RSS, Atom and JSON feed URLs.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_news",
    title: "Get news articles",
    description:
      "Returns the newest articles in a section, each with outlet, lean (left, center, right, unrated, nonpolitical), tone from -1 to +1, topic and the story it belongs to. Use section=crypto for crypto only, section=politics for politics only, and so on. Updated about every 5 minutes from 140+ outlets.",
    inputSchema: { type: "object", properties: pick("section", "region", "lean", "source", "tone", "since", "query", "limit") }
  },
  {
    name: "get_top_stories",
    title: "Get top stories",
    description:
      "Returns the biggest stories in a section, ranked by how many outlets cover them, with the left, center and right coverage split, blindspots (a side that is not covering it) and the outlets involved. Pass a story id to get_story for every outlet's version.",
    inputSchema: { type: "object", properties: pick("section", "region", "lean", "source", "since", "query", "limit") }
  },
  {
    name: "get_story",
    title: "Compare coverage of one story",
    description: "Returns one story with every outlet's article about it, so you can compare how left, center and right outlets frame the same event.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Story id from get_top_stories or an article's storyId" } }, required: ["id"] }
  },
  {
    name: "search_news",
    title: "Search news",
    description: "Searches every current article for words in the headline, summary or outlet name. Combine with section, lean or region to narrow it.",
    inputSchema: { type: "object", properties: { ...pick("query", "section", "region", "lean", "source", "since", "limit") }, required: ["query"] }
  },
  {
    name: "list_sources",
    title: "List outlets",
    description: "Lists every outlet Parallax reads, with its region, lean rating, who rated it (AllSides or Media Bias/Fact Check) and whether its feed is online.",
    inputSchema: { type: "object", properties: { ...pick("region", "lean"), beat: { type: "string", description: "Only single beat outlets of this beat, such as crypto, tech, science, sports" } } }
  },
  {
    name: "get_markets",
    title: "Get market prices",
    description: "Returns the S&P 500, NASDAQ, Dow, VIX, the 10 year Treasury yield, gold, oil and big tech stocks from Yahoo Finance, Hyperliquid crypto perpetuals (price, 24h change, funding, open interest) and the Crypto Fear and Greed Index. Not financial advice.",
    inputSchema: { type: "object", properties: { crypto: { type: "string", description: "Comma separated perp coins, default BTC,ETH,SOL,HYPE" } } }
  },
  {
    name: "get_feed_url",
    title: "Build an RSS feed URL",
    description: "Builds an RSS, Atom or JSON Feed URL for a section and filters, for feed readers, automations or agents that poll a feed.",
    inputSchema: { type: "object", properties: { ...pick("section", "region", "lean", "source", "tone", "query"), format: { type: "string", enum: ["rss", "atom", "json"] } } }
  }
].map((t) => ({ ...t, annotations: { title: t.title, ...readOnly } }));

const INSTRUCTIONS =
  "Parallax reads 140+ news outlets across the political spectrum and around the world, groups articles about the same event into stories and scores each article's lean and tone. " +
  "Use get_news with a section (politics, business, markets, crypto, technology, world, science, health, climate, sports, culture, us, latest) for a topic only stream, get_top_stories for the biggest stories, and get_story to compare how outlets cover one event. " +
  "Lean ratings come from AllSides and Media Bias/Fact Check and tone is an automated estimate, not a fact check.";

const result = (id, value) => ({ jsonrpc: "2.0", id, result: value });
const failure = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

// `tools` maps each tool name to an async function of its arguments, from api.js.
async function handleOne(msg, tools) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return failure(msg?.id, -32600, "invalid request");
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null;
  const params = msg.params || {};
  switch (msg.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      return result(msg.id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "parallax", title: "Parallax News", version },
        instructions: INSTRUCTIONS
      });
    }
    case "ping":
      return result(msg.id, {});
    case "tools/list":
      return result(msg.id, { tools: TOOLS });
    case "resources/list":
      return result(msg.id, { resources: [] });
    case "resources/templates/list":
      return result(msg.id, { resourceTemplates: [] });
    case "prompts/list":
      return result(msg.id, { prompts: [] });
    case "tools/call": {
      const run = tools[params.name];
      if (!run || !TOOLS.some((t) => t.name === params.name)) return failure(msg.id, -32602, `unknown tool ${params.name}`);
      try {
        const value = await run(params.arguments || {});
        return result(msg.id, { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false });
      } catch (err) {
        // Tool errors go back to the model as text so it can fix its arguments.
        return result(msg.id, { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true });
      }
    }
    default:
      return failure(msg.id, -32601, `method not found: ${msg.method}`);
  }
}

// Handles one message or a batch. Returns null when nothing needs a reply (notifications).
async function handleMcp(body, tools) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleOne(m, tools)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleOne(body, tools);
}

module.exports = { handleMcp, TOOLS, PROTOCOLS, INSTRUCTIONS };
