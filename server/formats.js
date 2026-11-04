// RSS 2.0, Atom and JSON Feed output for the public feeds at /feeds/<section>.<format>.
const esc = (s) =>
  String(s ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const rfc822 = (iso) => new Date(iso || Date.now()).toUTCString();

// Feed items for articles, or for stories when the feed lists stories.
function itemsFor({ articles, stories }) {
  if (stories) {
    return stories.map((s) => ({
      id: s.id,
      title: s.title,
      link: s.link,
      summary: s.summary,
      content: `${s.summary}\n\nCovered by ${s.sourceCount} outlets (${s.coverage.left} left, ${s.coverage.center} center, ${s.coverage.right} right): ${s.outlets.slice(0, 12).join(", ")}.${s.blindspot ? ` Blindspot: ${s.blindspot}.` : ""}`,
      published: s.published,
      image: s.image,
      author: `${s.sourceCount} outlets`,
      categories: [s.topic, ...s.sections, s.lean].filter(Boolean)
    }));
  }
  return articles.map((a) => ({
    id: a.id,
    title: a.title,
    link: a.link,
    summary: a.summary,
    content: `${a.summary}\n\n${a.source.name} · ${a.leanLabel} · tone ${a.sentiment > 0 ? "+" : ""}${a.sentiment.toFixed(2)}`,
    published: a.published,
    image: a.image,
    author: a.source.name,
    categories: [a.topic, ...a.sections, a.lean].filter(Boolean)
  }));
}

function toRss(feed) {
  const items = itemsFor(feed)
    .map(
      (i) => `    <item>
      <title>${esc(i.title)}</title>
      <link>${esc(i.link)}</link>
      <guid isPermaLink="false">parallax-${esc(i.id)}</guid>
      <pubDate>${rfc822(i.published)}</pubDate>
      <dc:creator>${esc(i.author)}</dc:creator>
      <description>${esc(i.content)}</description>
${i.categories.map((c) => `      <category>${esc(c)}</category>`).join("\n")}${i.image ? `\n      <media:content url="${esc(i.image)}" medium="image"/>` : ""}
    </item>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${esc(feed.title)}</title>
    <link>${esc(feed.home)}</link>
    <atom:link href="${esc(feed.self)}" rel="self" type="application/rss+xml"/>
    <description>${esc(feed.description)}</description>
    <language>en</language>
    <lastBuildDate>${rfc822(feed.updated)}</lastBuildDate>
    <ttl>5</ttl>
${items}
  </channel>
</rss>
`;
}

function toAtom(feed) {
  const entries = itemsFor(feed)
    .map(
      (i) => `  <entry>
    <title>${esc(i.title)}</title>
    <link href="${esc(i.link)}"/>
    <id>urn:parallax:${esc(i.id)}</id>
    <updated>${new Date(i.published || feed.updated).toISOString()}</updated>
    <author><name>${esc(i.author)}</name></author>
    <summary>${esc(i.content)}</summary>
${i.categories.map((c) => `    <category term="${esc(c)}"/>`).join("\n")}
  </entry>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(feed.title)}</title>
  <subtitle>${esc(feed.description)}</subtitle>
  <link href="${esc(feed.home)}"/>
  <link rel="self" href="${esc(feed.self)}"/>
  <id>${esc(feed.self)}</id>
  <updated>${new Date(feed.updated || Date.now()).toISOString()}</updated>
${entries}
</feed>
`;
}

function toJsonFeed(feed) {
  return JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: feed.title,
    home_page_url: feed.home,
    feed_url: feed.self,
    description: feed.description,
    language: "en",
    items: itemsFor(feed).map((i) => ({
      id: i.id,
      url: i.link,
      title: i.title,
      summary: i.summary,
      content_text: i.content,
      image: i.image || undefined,
      date_published: i.published || undefined,
      authors: [{ name: i.author }],
      tags: i.categories
    })),
    _parallax: { updated: feed.updated, items: feed.stories || feed.articles }
  });
}

const FORMATS = {
  rss: { type: "application/rss+xml; charset=utf-8", render: toRss },
  xml: { type: "application/rss+xml; charset=utf-8", render: toRss },
  atom: { type: "application/atom+xml; charset=utf-8", render: toAtom },
  json: { type: "application/feed+json; charset=utf-8", render: toJsonFeed }
};

module.exports = { FORMATS, toRss, toAtom, toJsonFeed };
