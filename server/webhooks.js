// Pushes new articles to a webhook as they appear: Discord, Slack, or any URL that takes a
// JSON POST. Used by "parallax watch". Remembers which articles it has sent, so each one is
// posted once, and starts quiet (only articles after it starts) unless backfill is set.
const MAX_SEEN = 20000;

function kindOf(url) {
  const host = new URL(url).hostname;
  if (/(^|\.)discord(app)?\.com$/.test(host)) return "discord";
  if (host === "hooks.slack.com") return "slack";
  return "json";
}

const line = (a) => `**${a.source.name}** (${a.leanLabel}) ${a.title}\n${a.link}`;

function payloads(kind, articles, label) {
  if (kind === "json") return [{ section: label, count: articles.length, articles }];
  const out = [];
  // Discord caps a message at 2,000 characters, Slack is roomier, so both get small batches.
  for (let i = 0; i < articles.length; i += 5) {
    const text = articles.slice(i, i + 5).map(line).join("\n\n");
    out.push(kind === "discord" ? { content: text.slice(0, 1990), allowed_mentions: { parse: [] } } : { text: text.replace(/\*\*/g, "*"), unfurl_links: false });
  }
  return out;
}

// fetchArticles: async () => newest first articles. send defaults to fetch.
function createWatcher({ webhook, fetchArticles, label = "news", backfill = 0, send = fetch, log = () => {} }) {
  const kind = kindOf(webhook);
  const seen = new Set();
  let first = true;

  async function post(body) {
    const res = await send(webhook, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "Parallax-Webhook" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    if (res.status === 429) {
      const wait = Math.min(Number(res.headers.get("retry-after")) || 2, 30) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      return post(body);
    }
    if (!res.ok) throw new Error(`webhook HTTP ${res.status}`);
  }

  // One check: finds unseen articles and posts them oldest first.
  async function tick() {
    const articles = await fetchArticles();
    let fresh = articles.filter((a) => !seen.has(a.id));
    fresh.forEach((a) => seen.add(a.id));
    if (seen.size > MAX_SEEN) [...seen].slice(0, seen.size - MAX_SEEN).forEach((id) => seen.delete(id));
    if (first) {
      first = false;
      fresh = fresh.slice(0, backfill);
    }
    if (!fresh.length) return 0;
    fresh.reverse();
    for (const body of payloads(kind, fresh, label)) await post(body);
    log(`sent ${fresh.length} new ${fresh.length === 1 ? "article" : "articles"} to ${kind} webhook`);
    return fresh.length;
  }

  return { tick, kind };
}

module.exports = { createWatcher, kindOf, payloads };
