(function () {
  const { loadFeeds, saveFeeds, loadWeather, findPlaces, loadNews, loadMarkets, loadProgress, loadInfo, loadPrefs, savePrefs, openStream, hyperliquid } = window.ParallaxData;
  const Prefs = window.ParallaxPrefs;
  const Search = window.ParallaxSearch;
  const { esc, compact, fmt, pct, signed, dir, plural, side, sourceSide, toneClass, ago, icons, sentimentBar, coverageBar, toneMix, sourceRow, media, articleLink, meta, sourceHref, menuButton, safeUrl, feedItem } = window.ParallaxUI;
  const app = document.getElementById("app");
  const desktop = window.parallaxDesktop || null;
  // The desktop app serves from a new port each launch, so there is nothing to keep offline.
  if (!desktop && "serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
  const profile = Prefs.load();

  // Settings save to this browser's local storage and, when the server keeps a data folder
  // (the desktop app always does), to prefs.json there as well. The desktop page gets a new
  // origin each launch, so the file is what makes its settings stick.
  let prefsTimer = null;
  function saveProfile() {
    Prefs.save(profile);
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(() => savePrefs(profile), 300);
  }
  const state = {
    news: null, markets: null, articles: [], byId: new Map(), coins: [], coinMap: new Map(), candles: new Map(),
    radarSlide: 0, topicSlide: {}, chart: null, chartHover: false,
    pulse: "spx", storySort: "side", subtopic: null, asideSide: "all", side: "all", region: "All", pageN: 1,
    info: null, feeds: null, desktop: null, update: null, toastFor: null
  };
  const TICKER_COINS = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE"];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Display settings that live on the html and body elements.
  function applyPrefs() {
    Prefs.applyLook(profile);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
    document.body.classList.toggle("no-ticker", !profile.ticker);
    applyTabs();
    document.body.classList.toggle("no-thumbs", !profile.thumbs);
  }

  // Stories without hidden outlets or muted words. Coverage counts stay as published.
  const clusters = () => state.visible || [];
  const quote = (sym) => state.markets?.quotes?.find((q) => q.symbol === sym || q.label === sym);
  const coinChange = (c) => (c.prev ? ((c.price - c.prev) / c.prev) * 100 : 0);
  const byNewest = (a, b) => (b.published || "").localeCompare(a.published || "");
  // Home always leads. The divider stays in front of the first section tab.
  function applyTabs() {
    const nav = document.querySelector(".tabs");
    const links = Prefs.ordered(profile, "tabs").map((id) => nav.querySelector(`[data-route="${id}"]`));
    links.forEach((a) => {
      a.hidden = profile.tabsOff.includes(a.dataset.route);
      nav.appendChild(a);
    });
    const sep = nav.querySelector(".tab-sep");
    const first = links.find((a) => !a.hidden && a.dataset.route.startsWith("topic/"));
    sep.hidden = !first;
    if (first) nav.insertBefore(sep, first);
  }

  const style = () => profile.barStyle;
  const chip = (action, value, label, active) => `<button class="chip" data-action="${action}" data-value="${esc(value)}" aria-pressed="${active}">${label}</button>`;
  const moreButton = (shown, total) => (total > shown ? `<button class="more-btn" data-action="more">Show more (${total - shown} left)</button>` : "");
  const panelTitle = (href, text, tag = "h2") => `<${tag} class="panel-title"><a href="${href}">${text} ›</a></${tag}>`;

  // Links every article back to its story and indexes it so clicks can be learned from.
  function indexNews(news) {
    news.clusters.forEach((c) => c.articles.forEach((a) => (a.cluster = c)));
    state.byId = new Map(news.clusters.flatMap((c) => c.articles).map((a) => [a.id, a]));
    state.visible = news.clusters.flatMap((c) => {
      const articles = c.articles.filter((a) => !Prefs.hides(profile, a));
      if (!articles.length) return [];
      const shown = { ...c, articles };
      articles.forEach((a) => (a.cluster = shown));
      return [shown];
    });
    state.articles = state.visible.flatMap((c) => c.articles);
  }
  const refilter = () => state.news && indexNews(state.news);

  function updateStatus() {
    const n = state.news;
    const el = document.getElementById("feed-status");
    if (!n) el.textContent = "Loading live feeds…";
    else if (n.sample) el.textContent = "Showing sample stories. Run the Parallax server or desktop app for live feeds.";
    else el.textContent = `Live from ${n.sources.filter((s) => s.ok).length} of ${n.sources.length} sources · ${n.articleCount} articles · updated ${ago(n.updated).toLowerCase()}`;
  }

  // ---------- ticker and live prices ----------
  // Live keys are Yahoo symbols ("^GSPC") or Hyperliquid coins prefixed with "hl-".
  function liveValue(key) {
    if (key.startsWith("hl-")) {
      const c = state.coinMap.get(key.slice(3));
      return c && { price: c.price, change: c.price - c.prev, changePct: coinChange(c) };
    }
    const q = quote(key);
    return q && { price: q.price, change: q.change, changePct: q.changePct };
  }

  function tickerItems() {
    const items = (state.markets?.quotes || []).map((q) => ({ key: q.symbol, label: q.label }));
    for (const sym of TICKER_COINS) if (state.coinMap.has(sym)) items.push({ key: "hl-" + sym, label: sym });
    return items.filter((t) => !profile.tickerOff.includes(t.label));
  }

  let tickerKeys = "";
  function renderTicker() {
    const items = tickerItems();
    const keys = items.map((t) => t.key).join();
    // Same instruments as before: update in place so the scroll does not jump back.
    if (keys === tickerKeys) return patchLive();
    tickerKeys = keys;
    const note = state.markets?.sample ? "/ SAMPLE PRICES" : "";
    const html =
      items.map((t) => {
        const v = liveValue(t.key) || {};
        return `<span class="tick ${v.changePct < 0 ? "down" : ""}" data-live="${esc(t.key)}" data-p="${v.price ?? ""}"><span>${esc(t.label)}</span><b class="lv-price">${fmt(v.price)}</b><span class="chg lv-pct">${pct(v.changePct)}</span></span>`;
      }).join("") + `<span class="tick-note">${note}</span>`;
    document.getElementById("ticker").innerHTML = html + html;
  }

  // Flashes are Web Animations rather than CSS classes, so restarting one never forces a
  // layout. Forcing layout per element froze the Markets page under a stream of ticks.
  const FLASH = { up: "rgba(129, 201, 149, 0.28)", down: "rgba(242, 139, 130, 0.28)" };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const flash = (el, up) => !reduceMotion.matches && el.animate?.([{ backgroundColor: up ? FLASH.up : FLASH.down }, { backgroundColor: "transparent" }], { duration: 900, easing: "ease-out" });

  // Writes the latest prices into every element tagged data-live, flashing the ones that moved.
  function patchLive() {
    document.querySelectorAll("[data-live]").forEach((el) => {
      const v = liveValue(el.dataset.live);
      if (!v || v.price == null || isNaN(v.price)) return;
      const prev = el.dataset.p === "" || el.dataset.p == null ? null : Number(el.dataset.p);
      if (prev === v.price) return;
      if (prev != null) flash(el, v.price > prev);
      el.dataset.p = v.price;
      // Ticker chips and radar rows color their change from a "down" class on the row itself.
      if (el.matches(".tick, .radar-row")) el.classList.toggle("down", v.changePct < 0);
      const set = (sel, text) => el.querySelectorAll(sel).forEach((x) => x.textContent !== text && (x.textContent = text));
      set(".lv-price", fmt(v.price));
      set(".lv-chg", signed(v.change));
      set(".lv-pct", pct(v.changePct));
      el.querySelectorAll(".lv-dir").forEach((x) => {
        x.classList.toggle("up", v.change >= 0);
        x.classList.toggle("down", v.change < 0);
      });
    });
  }

  // Batches live ticks: prices at most every 400 ms, the pulse chart at most every 5 s.
  let liveTimer = null;
  let pulseTimer = null;
  let pulseAt = 0;
  function scheduleLive() {
    if (document.hidden) return;
    if (!liveTimer) liveTimer = setTimeout(() => ((liveTimer = null), patchLive()), 400);
    if (!pulseTimer) pulseTimer = setTimeout(() => ((pulseTimer = null), refreshPulse()), Math.max(0, 5000 - (Date.now() - pulseAt)));
  }

  function refreshPulse() {
    // Leave the chart alone while someone is hovering it, so the tooltip does not vanish.
    if (state.chartHover) return;
    pulseAt = Date.now();
    const el = document.querySelector(".pulse");
    if (el) el.outerHTML = pulseCard();
    fitPulseChips();
  }

  // Keeps the chosen instrument chip in view after a re-render, and drops the edge fade once
  // the row is scrolled to its end.
  function fitPulseChips(scroll = true) {
    const row = document.querySelector(".pulse-chips");
    if (!row) return;
    const active = row.querySelector('[aria-pressed="true"]');
    if (scroll && active) row.scrollLeft = active.offsetLeft - row.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
    row.classList.toggle("at-end", row.scrollLeft + row.clientWidth >= row.scrollWidth - 2);
  }
  document.addEventListener("scroll", (e) => e.target.classList?.contains("pulse-chips") && fitPulseChips(false), true);

  // Live ticks are skipped while the window is hidden or minimized, then caught up on return.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    patchLive();
    refreshPulse();
  });

  function onQuote(q) {
    const target = !state.markets?.sample && state.markets?.quotes?.find((x) => x.symbol === q.id);
    if (!target) return;
    target.price = q.price;
    if (q.change != null) target.change = q.change;
    if (q.changePct != null) target.changePct = q.changePct;
    if (target.series?.length) target.series[target.series.length - 1] = q.price;
    if (q.time) target.time = new Date(q.time).toISOString();
    scheduleLive();
  }

  // ---------- shared blocks ----------
  // Up to three other outlets, preferring sides of the spectrum the lead does not cover.
  function otherTakes(c) {
    const lead = c.articles[0];
    const sources = new Set([lead.source.name]);
    const sides = new Set([sourceSide(lead.source.lean)]);
    const fresh = [];
    const repeat = [];
    for (const a of c.articles.slice(1)) {
      if (sources.has(a.source.name)) continue;
      sources.add(a.source.name);
      const s = sourceSide(a.source.lean);
      (sides.has(s) ? repeat : fresh).push(a);
      sides.add(s);
    }
    return [...fresh, ...repeat].slice(0, 3);
  }

  function clusterBlock(c) {
    const lead = c.articles[0];
    const others = otherTakes(c);
    const storyHref = `#/story/${esc(c.id)}`;
    return `
      <section class="cluster">
        <h2 class="cluster-title"><a href="${storyHref}" data-aid="${esc(lead.id)}">${esc(c.title)} ›</a></h2>
        <div class="cluster-sum">
          <span>${esc(c.topic)} · ${plural(c.sourceCount, "source")}</span>
          <span class="sum-part cov-block">Coverage ${coverageBar(c.coverage)}</span>
          <span class="sum-part tone-mix">Tone mix ${toneMix(c.articles)}</span>
          ${c.blindspot ? `<span class="warn-text">Blindspot</span>` : ""}
        </div>
        <div class="cluster-body">
          <article class="lead">
            ${c.image || lead.image ? media(c.image || lead.image, c.topic, "lead-media", lead.source.name) : ""}
            ${sourceRow(lead.source)}
            <h3>${articleLink(lead, esc(lead.title))}</h3>
            ${meta(lead)}
            ${sentimentBar(lead.sentiment.compound, style())}
          </article>
          ${others.length ? `<div class="others">${others.map((a) => feedItem(a, style(), { thumb: false, compare: false })).join("")}</div>` : ""}
        </div>
        ${c.articles.length > 1 ? `<a class="pill-btn" href="${storyHref}" data-aid="${esc(lead.id)}">${icons.compare} Compare all ${c.articles.length} perspectives</a>` : ""}
      </section>`;
  }

  function clusterList(list, base = 8) {
    const shown = list.slice(0, base * state.pageN);
    return shown.length
      ? `<div class="panel clusters">${shown.map(clusterBlock).join("")}</div>${moreButton(shown.length, list.length)}`
      : `<p class="empty">No stories match.</p>`;
  }

  // Instruments the pulse chart can show. Yahoo ones use the server's 5 minute intraday bars,
  // Hyperliquid ones use 15 minute candles over the last day, streamed live.
  const PULSE = [
    { key: "spx", label: "S&P 500", yahoo: "^GSPC" },
    { key: "ndx", label: "NASDAQ", yahoo: "^IXIC" },
    { key: "dow", label: "DOW", yahoo: "^DJI" },
    { key: "gold", label: "Gold", yahoo: "GC=F" },
    { key: "oil", label: "Oil", yahoo: "CL=F" },
    { key: "btc", label: "BTC perp", coin: "BTC" },
    { key: "eth", label: "ETH perp", coin: "ETH" },
    { key: "sol", label: "SOL perp", coin: "SOL" },
    { key: "hype", label: "HYPE perp", coin: "HYPE" }
  ];
  const PULSE_COINS = PULSE.filter((p) => p.coin).map((p) => p.coin);
  const MAX_BARS = 60;

  // Chart data for one instrument: values, their times, and the live price key.
  function pulseData(p) {
    if (p.yahoo) {
      const q = quote(p.yahoo);
      if (!q?.series?.length) return null;
      return {
        values: q.series, times: q.times || [], open: q.open, price: q.price, change: q.change, changePct: q.changePct, liveKey: q.symbol,
        note: state.markets.sample ? "Illustrative snapshot · not live" : `Intraday · 5 min bars · ${ago(q.time).toLowerCase() || "today"}`
      };
    }
    const rows = state.candles.get(p.coin);
    if (!rows?.length) return null;
    const c = state.coinMap.get(p.coin);
    const values = rows.map((r) => r.close);
    const price = c?.price ?? values[values.length - 1];
    values[values.length - 1] = price;
    const open = rows[0].open;
    return {
      values, times: rows.map((r) => r.t), open, price, liveKey: "hl-" + p.coin,
      change: c ? c.price - c.prev : price - open, changePct: c ? coinChange(c) : ((price - open) / open) * 100,
      note: "Hyperliquid · live · 24h of 15 min bars"
    };
  }

  // Evenly samples a long series down to at most n points, always keeping the latest one.
  function sample(values, times, n) {
    if (values.length <= n) return { values, times };
    const idx = Array.from({ length: n }, (_, i) => Math.round((i * (values.length - 1)) / (n - 1)));
    return { values: idx.map((i) => values[i]), times: idx.map((i) => times[i]) };
  }

  // "On the radar" slides: a fixed set of groups plus the day's biggest movers.
  function radarSlides() {
    const item = (key) => {
      const v = liveValue(key);
      if (!v || v.price == null) return null;
      const label = key.startsWith("hl-") ? key.slice(3) : quote(key)?.label || key;
      return { key, label, price: v.price, change: v.changePct };
    };
    const group = (title, keys) => ({ title, items: keys.map(item).filter(Boolean) });
    const quotes = (state.markets?.quotes || []).filter((q) => q.changePct != null);
    const movers = [...quotes].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 4).map((q) => q.symbol);
    return [
      group("Biggest movers", movers),
      group("Big tech", ["NVDA", "AAPL", "MSFT", "GOOGL"]),
      group("More stocks", ["TSLA", "AMZN", "META"]),
      group("Rates and commodities", ["^TNX", "^VIX", "GC=F", "CL=F"]),
      group("Crypto perps", ["hl-ETH", "hl-SOL", "hl-HYPE", "hl-XRP"])
    ].filter((s) => s.items.length);
  }

  function radarCard() {
    const slides = radarSlides();
    if (!slides.length) return "";
    state.radarSlide %= slides.length;
    const row = (r) => `<div class="radar-row ${r.change < 0 ? "down" : ""}" data-live="${esc(r.key)}" data-p="${r.price}"><span class="sym">${esc(r.label)}</span><span class="lv-price">${fmt(r.price)}</span><span class="chg lv-pct">${pct(r.change)}</span></div>`;
    return `
      <div class="radar" data-slides="${slides.length}">
        <div class="radar-head"><span class="muted small">On the radar · <span class="radar-title">${esc(slides[state.radarSlide].title)}</span></span>
          <span class="radar-dots">${slides.map((s, i) => `<button class="radar-dot" data-radar="${i}" data-title="${esc(s.title)}" aria-label="${esc(s.title)}" aria-current="${i === state.radarSlide}"></button>`).join("")}</span></div>
        <div class="radar-window"><div class="radar-track" style="transform:translateX(-${state.radarSlide * 100}%)">
          ${slides.map((s) => `<div class="radar-slide">${s.items.map(row).join("")}</div>`).join("")}
        </div></div>
      </div>`;
  }

  // Moves the slideshow without re-rendering the card, so prices keep streaming in place.
  function showRadarSlide(i) {
    const radar = document.querySelector(".radar");
    if (!radar) return;
    const n = Number(radar.dataset.slides);
    state.radarSlide = ((i % n) + n) % n;
    radar.querySelector(".radar-track").style.transform = `translateX(-${state.radarSlide * 100}%)`;
    radar.querySelectorAll(".radar-dot").forEach((d, j) => {
      d.setAttribute("aria-current", j === state.radarSlide);
      if (j === state.radarSlide) radar.querySelector(".radar-title").textContent = d.dataset.title;
    });
  }

  function pulseCard() {
    const head = panelTitle("#/markets", "Market pulse");
    const available = PULSE.filter((p) => pulseData(p));
    if (!available.length) return `<section class="panel pulse">${head}<p class="empty">Market data unavailable.</p></section>`;
    const p = available.find((x) => x.key === state.pulse) || available[0];
    const d = pulseData(p);
    const { values, times } = sample(d.values, d.times, MAX_BARS);
    const min = Math.min(...values);
    const max = Math.max(...values);
    state.chart = { values, times, open: d.open, label: p.label, crypto: !!p.coin };
    const barHtml = values.map((v) => `<span style="height:${max === min ? 50 : 12 + ((v - min) / (max - min)) * 88}%"></span>`).join("");
    const chips = available.length > 1 ? `<div class="chips pulse-chips">${available.map((x) => chip("pulse", x.key, esc(x.label), x === p)).join("")}</div>` : "";
    return `
      <section class="panel pulse">
        ${head}
        ${chips}
        <div class="pulse-body">
          <div class="muted small">${esc(d.note)}</div>
          <div class="pulse-live" data-live="${esc(d.liveKey)}" data-p="${d.price}">
            <div class="pulse-price lv-price">${fmt(d.price)}</div>
            <div class="pulse-change lv-dir ${dir(d.change)}">${esc(p.label)} <span class="lv-chg">${signed(d.change)}</span> (<span class="lv-pct">${pct(d.changePct)}</span>)</div>
          </div>
          <div class="chart" data-chart>
            <div class="bars ${dir(d.change)}" aria-hidden="true">${barHtml}</div>
            <div class="chart-tip" hidden></div>
          </div>
          <div class="oc"><span>OPEN<b>${fmt(d.open)}</b></span><span class="close">LAST<b>${fmt(d.price)}</b></span></div>
        </div>
        ${radarCard()}
      </section>`;
  }

  // Hovering the chart highlights a bar and shows its price, time and move from the open.
  function chartTime(t, crypto) {
    if (!t) return "";
    const d = new Date(t);
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return crypto || d.toDateString() !== new Date().toDateString() ? `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}` : time;
  }

  function onChartMove(e) {
    const chart = e.target.closest("[data-chart]");
    const c = state.chart;
    if (!chart || !c) return;
    const bars = chart.querySelectorAll(".bars span");
    const rect = chart.getBoundingClientRect();
    const i = Math.max(0, Math.min(bars.length - 1, Math.floor(((e.clientX - rect.left) / rect.width) * bars.length)));
    bars.forEach((b, j) => b.classList.toggle("hot", j === i));
    const v = c.values[i];
    const move = c.open ? ((v - c.open) / c.open) * 100 : 0;
    const tip = chart.querySelector(".chart-tip");
    tip.innerHTML = `<b>${fmt(v)}</b><span>${esc(chartTime(c.times[i], c.crypto))}</span><span class="${dir(move)}">${pct(move)} from open</span>`;
    tip.hidden = false;
    const x = ((i + 0.5) / bars.length) * rect.width;
    tip.style.left = `${Math.max(tip.offsetWidth / 2, Math.min(rect.width - tip.offsetWidth / 2, x))}px`;
    state.chartHover = true;
  }

  function onChartLeave(e) {
    const chart = e.target.closest?.("[data-chart]");
    if (!chart || chart.contains(e.relatedTarget)) return;
    chart.querySelectorAll(".bars span.hot").forEach((b) => b.classList.remove("hot"));
    chart.querySelector(".chart-tip").hidden = true;
    state.chartHover = false;
  }

  const SIDES = [["all", "All"], ["left", "Left"], ["center", "Center"], ["right", "Right"], ["unrated", "Unrated"]];
  const bySide = (key) => state.articles.filter((a) => key === "all" || sourceSide(a.source.lean) === key).sort(byNewest);

  function latestCard() {
    const items = bySide(state.asideSide).slice(0, 4);
    return `
      <section class="panel side-card">
        ${panelTitle("#/latest", "Latest")}
        <div class="chips">${SIDES.slice(0, 4).map(([k, n]) => chip("aside-side", k, n, state.asideSide === k)).join("")}</div>
        <div class="stack">${items.map((a) => feedItem(a, style(), { thumb: false })).join("") || `<p class="empty">No articles from this side right now.</p>`}</div>
      </section>`;
  }

  function toneByTopic() {
    const by = {};
    state.articles.forEach((a) => (by[a.topic] ||= []).push(a.sentiment.compound));
    const rows = Object.entries(by).filter(([, xs]) => xs.length >= 2).map(([t, xs]) => [t, xs.reduce((s, x) => s + x, 0) / xs.length, xs.length]).sort((a, b) => a[1] - b[1]);
    if (!rows.length) return `<p class="empty">Not enough articles yet.</p>`;
    return `<div class="diverging">${rows.map(([t, v, n]) => `
      <div class="div-row"><a class="div-label" href="#/topic/${encodeURIComponent(t)}">${esc(t)} <i>${n}</i></a>
        <div class="div-track"><span class="div-bar fill-${toneClass(v)}" style="${v < 0 ? `right:50%;width:${Math.abs(v) * 50}%` : `left:50%;width:${v * 50}%`}"></span></div>
        <span class="div-val tone-${toneClass(v)}">${signed(v)}</span></div>`).join("")}</div>`;
  }

  const toneCard = () => `<section class="panel side-card"><h2 class="panel-title plain">Tone by topic</h2><p class="muted small">Average article sentiment, −1 to +1</p>${toneByTopic()}</section>`;

  const explainer = `
    <section class="panel explainer">
      <p>Perspective describes how a story is framed, not whether it is true. Each article gets a lean estimate from its outlet’s published rating, from AllSides or Media Bias/Fact Check, adjusted by partisan phrases found in its text, plus a sentiment score for tone. Outlets on nonpolitical beats such as sports are marked nonpolitical. These are automated estimates. <a href="#/bias">Read the method</a>.</p>
      <div class="spectrum"><div class="l">LEFT</div><div class="c">CENTER</div><div class="r">RIGHT</div></div>
    </section>`;

  // ---------- personalization ----------
  function forYouItems(n, exclude = new Set()) {
    return Prefs.forYou(profile, state.articles.filter((a) => !exclude.has(a.cluster.id)), n);
  }

  function forYouNote() {
    return profile.reads
      ? `Ranked from ${plural(profile.reads, "article")} you opened`
      : "Shuffled for now. Open a few articles and this learns what you like to read";
  }

  const feedGrid = (items) => (items.length ? `<div class="panel feed-grid">${items.map((a) => feedItem(a, style())).join("")}</div>` : `<p class="empty">No articles yet.</p>`);

  function topicItems(key, n) {
    const stories = new Set();
    return state.articles
      .filter((a) => Prefs.topicMatches(key, a))
      .sort((a, b) => b.cluster.rank - a.cluster.rank || byNewest(a, b))
      .filter((a) => !stories.has(a.cluster.id) && stories.add(a.cluster.id))
      .slice(0, n);
  }

  const topicHref = (key) => {
    const [kind, value] = Prefs.splitKey(key);
    return `#/${kind}/${encodeURIComponent(value)}`;
  };
  const followButton = (key) => {
    const on = profile.topics.includes(key);
    return `<button class="chip" data-action="toggle-topic" data-value="${esc(key)}" aria-pressed="${on}">${on ? "★ Following" : "☆ Follow"}</button>`;
  };

  function yourTopics() {
    if (!profile.topics.length) return "";
    const cols = profile.topics.map((key) => {
      const items = topicItems(key, 5);
      return `<section class="panel topic-col">${panelTitle(topicHref(key), esc(Prefs.topicLabel(key)), "h3")}
        <div class="topic-slides" data-topic-slideshow="${esc(key)}">${items.map((a, i) => `<div class="topic-slide${i === (state.topicSlide[key] || 0) % items.length ? " active" : ""}">${feedItem(a, style())}</div>`).join("") || `<p class="empty">Nothing in this cycle.</p>`}</div></section>`;
    });
    return `
      <section class="section">
        <div class="section-head">
          <div><h2 class="section-title">Your topics</h2><p class="section-sub">Recommended based on your interests <a class="help" href="#/settings" aria-label="Choose your topics">${icons.help}</a></p></div>
          <a class="outline-btn" href="#/settings">${icons.tune} Customize</a>
        </div>
        <div class="topic-cols">${cols.join("")}</div>
      </section>`;
  }

  // The newest article from each story across every feed, so the home page always opens on
  // what just came in.
  function justIn(n, exclude) {
    const stories = new Set(exclude);
    return [...state.articles].sort(byNewest).filter((a) => !stories.has(a.cluster.id) && stories.add(a.cluster.id)).slice(0, n);
  }

  // ---------- views ----------
  function home() {
    const list = clusters();
    if (!list.length) {
      app.innerHTML = `<p class="empty">Loading live feeds…</p>`;
      return;
    }
    const on = Prefs.shown(profile, "home");
    const top = on.includes("top") ? list.slice(0, 3) : [];
    const used = top.map((c) => c.id);
    const fresh = on.includes("justIn") ? justIn(8, used) : [];
    const cards = { local: localCard, pulse: pulseCard, latest: latestCard, tone: toneCard };
    const aside = Prefs.shown(profile, "aside").map((id) => cards[id]()).join("");
    const block = {
      top: () => `
      <div class="home-top">
        <section class="panel top-stories">
          ${panelTitle("#/headlines", "Top stories", "h1")}
          ${top.map(clusterBlock).join("")}
        </section>
        ${aside ? `<aside class="side">${aside}</aside>` : ""}
      </div>`,
      justIn: () => `
      <section class="section">
        <h2 class="section-title"><a href="#/latest">Just in ›</a></h2>
        <p class="section-sub">The newest headlines from every feed, updated with each edition</p>
        ${feedGrid(fresh)}
      </section>`,
      forYou: () => `
      <section class="section">
        <h2 class="section-title"><a href="#/foryou">For you ›</a></h2>
        <p class="section-sub">${forYouNote()} <a class="help" href="#/settings" aria-label="How For you works">${icons.help}</a></p>
        ${feedGrid(forYouItems(8, new Set([...used, ...fresh.map((a) => a.cluster.id)])))}
      </section>`,
      topics: yourTopics
    };
    // With Top stories hidden, the sidebar cards still have somewhere to go.
    const alone = !on.includes("top") && aside ? `<div class="home-top"><aside class="side">${aside}</aside></div>` : "";
    app.innerHTML = (profile.briefing ? briefing() : "") + alone + on.map((id) => block[id]()).join("") || `<p class="empty">Every home section is hidden. <a href="#/settings">Choose what to show</a>.</p>`;
  }

  // ---------- briefing, weather and local headlines ----------
  const SKY = [[0, "Clear", "☀️"], [2, "Partly cloudy", "⛅"], [3, "Cloudy", "☁️"], [48, "Fog", "🌫️"], [57, "Drizzle", "🌦️"], [67, "Rain", "🌧️"],
    [77, "Snow", "🌨️"], [82, "Showers", "🌧️"], [86, "Snow showers", "🌨️"], [99, "Thunderstorm", "⛈️"]];
  let weather = { key: "", at: 0, data: null };

  function refreshWeather() {
    if (!profile.placeName) return;
    const key = `${profile.placeLat},${profile.placeLon},${profile.tempUnit}`;
    if (weather.key === key && Date.now() - weather.at < 15 * 60000) return;
    weather = { key, at: Date.now(), data: weather.key === key ? weather.data : null };
    loadWeather(profile.placeLat, profile.placeLon, profile.tempUnit).then((data) => {
      if (weather.key !== key || !data) return;
      weather.data = data;
      const box = document.getElementById("weather");
      if (box) box.innerHTML = weatherText();
    });
  }

  function weatherText() {
    if (!profile.placeName) return `<b>Weather</b><span>Choose your city ›</span>`;
    const now = weather.data;
    if (!now) return `<b>${esc(profile.placeName)}</b><span>Weather unavailable</span>`;
    const [, text, icon] = SKY.find(([max]) => now.code <= max) || SKY[0];
    return `<span class="weather-icon" aria-hidden="true">${icon}</span><span class="weather-temp">${Math.round(now.temp)}°${esc(profile.tempUnit)}</span><span><b>${esc(profile.placeName)}</b><span>${text}</span></span>`;
  }

  function briefing() {
    refreshWeather();
    const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    return `
      <div class="briefing">
        <div><h1>Your briefing</h1><p class="section-sub">${today}</p></div>
        <a class="panel weather" id="weather" href="${profile.placeName ? `#/search/${encodeURIComponent(`"${profile.placeName}"`)}` : "#/settings"}">${weatherText()}</a>
      </div>`;
  }

  // Headlines naming the reader's city. The feeds are national, so there may be none.
  function localCard() {
    if (!profile.placeName) return "";
    const parsed = Search.parse(`"${profile.placeName}"`);
    const items = state.articles.filter((a) => Search.matches(parsed, a)).sort(byNewest).slice(0, 4);
    return `
      <section class="panel side-card">
        ${panelTitle(`#/search/${encodeURIComponent(`"${profile.placeName}"`)}`, esc(profile.placeName) + " in the news")}
        <div class="stack">${items.map((a) => feedItem(a, style(), { thumb: false, compare: false })).join("") || `<p class="empty">No headlines mention ${esc(profile.placeName)} right now.</p>`}</div>
      </section>`;
  }

  function locationBlock() {
    return `
        <section class="panel settings-block">
          <h2>Location</h2>
          <p class="muted">Adds the weather and local headlines to your briefing. The city you search for is sent to Open-Meteo, and nothing is sent until you do.</p>
          <form class="mute-form" data-form="place"><input name="city" maxlength="80" placeholder="City" aria-label="City"><button class="chip">Find</button></form>
          <div class="chips" id="places"></div>
          ${profile.placeName ? `<p class="muted small">Showing ${esc(profile.placeName)}. <button class="chip" data-action="clear-place">Remove</button></p>` : ""}
          ${pickRow("Temperature", "", choiceChips("temp-unit", profile.tempUnit, [["F", "°F"], ["C", "°C"]]))}
        </section>`;
  }

  async function searchPlaces(city) {
    const box = document.getElementById("places");
    box.textContent = "Searching…";
    const found = await findPlaces(city);
    if (!found.length) return void (box.textContent = "No city found with that name.");
    box.innerHTML = found.map((p) => `<button class="chip" data-action="set-place" data-value="${esc(JSON.stringify([p.name, p.lat, p.lon]))}">${esc([p.name, p.region, p.country].filter(Boolean).join(", "))}</button>`).join("");
  }

  function forYouPage() {
    app.innerHTML = `
      <div class="page-head"><div><h1>For you</h1><p class="section-sub">${forYouNote()}. <a href="#/settings">Manage</a></p></div></div>
      ${feedGrid(forYouItems(24 * state.pageN))}
      ${moreButton(24 * state.pageN, state.articles.length)}`;
  }

  function listPage(title, list, sub = "", action = "", below = "") {
    app.innerHTML = `
      <div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="section-sub">${sub}</p>` : ""}</div>${action}</div>
      ${below}
      ${clusterList(list)}
      ${explainer}`;
  }

  function search(q) {
    const parsed = Search.parse(q);
    const hits = clusters().filter((c) => c.articles.some((a) => Search.matches(parsed, a)));
    const saved = profile.searches.includes(q);
    listPage(`Results for “${esc(q)}”`, hits, plural(hits.length, "story"), `<button class="chip" data-action="toggle-search" data-value="${esc(q)}" aria-pressed="${saved}">${saved ? "★ Search saved" : "☆ Save search"}</button>`);
  }

  function topic(name) {
    const all = clusters().filter((c) => c.topic === name);
    const subs = Search.subtopics(all, name);
    const pick = state.subtopic?.topic === name && subs.includes(state.subtopic.word) ? state.subtopic.word : "";
    const word = new RegExp(`(^|[^\\p{L}])${pick}($|[^\\p{L}])`, "u");
    const list = pick ? all.filter((c) => c.articles.some((a) => word.test(a.title))) : all;
    const chipFor = (value, text) => `<button class="chip" data-action="subtopic" data-value="${esc(value)}" aria-pressed="${pick === value}">${esc(text)}</button>`;
    const chips = subs.length ? `<div class="chips subtopics">${chipFor("", "Latest")}${subs.map((s) => chipFor(s, s)).join("")}</div>` : "";
    listPage(esc(name), list, "", followButton("topic:" + name), chips);
  }

  function source(name) {
    const info = state.news?.sources?.find((s) => s.name === name) || state.articles.find((a) => a.source.name === name)?.source;
    if (!info) return state.news ? notFound() : (app.innerHTML = `<p class="empty">Loading live feeds…</p>`);
    const items = state.articles.filter((a) => a.source.name === name).sort(byNewest);
    const hidden = profile.hidden.includes(name);
    const site = safeUrl(info.site && `https://${info.site}`);
    app.innerHTML = `
      <div class="page-head">
        <div><h1>${esc(name)}</h1><p class="section-sub">
          <span class="lean-${sourceSide(info.lean)}">${esc(info.label)}</span>${info.ratedBy ? ` · rated by ${esc(info.ratedBy)}` : ""} · ${esc(info.region)}${site ? ` · <a href="${esc(site)}" target="_blank" rel="noopener noreferrer">${esc(info.site)}</a>` : ""}
        </p></div>
        <div class="chips">${followButton("source:" + name)}<button class="chip" data-action="toggle-hidden" data-value="${esc(name)}" aria-pressed="${hidden}">${hidden ? "Hidden · show again" : "Hide source"}</button></div>
      </div>
      ${hidden ? `<p class="empty">You have hidden this source.</p>` : feedGrid(items.slice(0, 24 * state.pageN))}
      ${hidden ? "" : moreButton(24 * state.pageN, items.length)}`;
  }

  function following() {
    const remove = (action, value, name) => `<button class="chip" data-action="${action}" data-value="${esc(value)}" aria-label="Remove ${esc(name)}">×</button>`;
    const followed = profile.topics.map((k) => `<span class="follow-pair"><a class="chip" href="${topicHref(k)}">${esc(Prefs.topicLabel(k))}</a>${remove("toggle-topic", k, Prefs.topicLabel(k))}</span>`).join("");
    const searches = profile.searches.map((q) => `<span class="follow-pair"><a class="chip" href="#/search/${encodeURIComponent(q)}">${esc(q)}</a>${remove("toggle-search", q, q)}</span>`).join("");
    app.innerHTML = `
      <div class="page-head"><h1>Following</h1></div>
      <section class="section"><h2 class="section-title">Topics and sources</h2>
        ${followed ? `<div class="chips">${followed}</div>` : `<p class="empty">Follow a topic, region or source and it appears here and under Your topics.</p>`}</section>
      <section class="section"><h2 class="section-title">Saved searches</h2>
        ${searches ? `<div class="chips">${searches}</div>` : `<p class="empty">Search for something, then choose Save search.</p>`}</section>
      <section class="section"><h2 class="section-title">Saved stories</h2>
        ${profile.saved.length ? feedGrid(profile.saved) : `<p class="empty">Use the ⋮ menu on any headline to save it for later.</p>`}</section>`;
  }

  function articleRow(a) {
    const framing = [...a.bias.framing.left.map((p) => `<span class="phrase phrase-left">${esc(p)}</span>`), ...a.bias.framing.right.map((p) => `<span class="phrase phrase-right">${esc(p)}</span>`)].join("");
    const loaded = a.loaded.words.map((w) => `<span class="phrase phrase-loaded">${esc(w)}</span>`).join("");
    return `
      <article class="coverage-item">
        ${sourceRow(a.source)}
        <h3>${articleLink(a, esc(a.title))}</h3>
        <p>${esc(a.summary)}</p>
        <div class="meta meta-row"><span>${ago(a.published)} · <span class="lean-${side(a.bias.score)}" title="Article lean estimate">${esc(a.source.nonpolitical && a.bias.score == null ? "Nonpolitical" : a.bias.label)}</span> <span class="rated-by">· ${esc(methodNote(a))}</span></span>${menuButton(a)}</div>
        ${sentimentBar(a.sentiment.compound, style())}
        ${framing ? `<div class="phrases"><span class="phrase-label">Framing phrases</span>${framing}</div>` : ""}
        ${loaded ? `<div class="phrases"><span class="phrase-label">Loaded words</span>${loaded}</div>` : ""}
      </article>`;
  }

  function methodNote(a) {
    if (a.bias.method === "rating") return `outlet rated by ${a.source.ratedBy}${a.bias.framing.left.length + a.bias.framing.right.length ? ", adjusted by phrases" : ""}`;
    if (a.bias.method === "model") return "outlet lean estimated from phrase evidence";
    if (a.bias.method === "phrases") return "from framing phrases only";
    return a.source.nonpolitical ? "no left-right rating for this beat" : "no published rating";
  }

  function story(id) {
    const c = clusters().find((x) => x.id === id);
    if (!c) return notFound();
    const groups = { left: [], center: [], right: [], unrated: [] };
    c.articles.forEach((a) => groups[sourceSide(a.source.lean)].push(a));
    const avgTone = (xs) => (xs.length ? xs.reduce((s, a) => s + a.sentiment.compound, 0) / xs.length : null);
    const lt = avgTone(groups.left);
    const rt = avgTone(groups.right);
    const toneCompare = lt != null && rt != null
      ? `<p class="small">Left rated outlets averaged ${signed(lt)}, right rated outlets ${signed(rt)}. ${Math.abs(lt - rt) >= 0.3 ? "That is a notable difference in tone." : "Their tone is broadly similar."}</p>`
      : `<p class="small">Tone comparison needs coverage from both sides.</p>`;
    const marker = c.lean.score == null ? null : Math.round(((c.lean.score + 1) / 2) * 100);
    const column = (key, name) => `
      <section class="side-col">
        <h2 class="side-head side-${key}">${name} <span>${groups[key].length}</span></h2>
        ${groups[key].length ? groups[key].map(articleRow).join("") : `<p class="empty">No coverage from ${name.toLowerCase()} rated sources in this cycle.</p>`}
      </section>`;
    app.innerHTML = `
      <article class="article wide">
        <a class="back" href="#/">← Back to top stories</a>
        <div class="muted small">${esc(c.topic)} · ${plural(c.sourceCount, "source")} · ${plural(c.articles.length, "article")}</div>
        <h1>${esc(c.title)}</h1>
        <div class="chips story-tools">
          <button class="chip" data-action="story-sort" data-value="side" aria-pressed="${state.storySort === "side"}">By side</button>
          <button class="chip" data-action="story-sort" data-value="newest" aria-pressed="${state.storySort === "newest"}">Newest first</button>
          <button class="chip" data-share="${esc(c.title)}">Share</button>
        </div>
        <p class="dek">${esc(c.summary)}</p>
        ${c.image ? media(c.image, c.topic, "lead-media story-media", c.articles[0].source.name) : ""}
        <div class="analysis">
          <div class="panel stat">
            <div class="stat-label">Coverage</div>
            ${coverageBar(c.coverage)}
            <p class="small">${c.blindspot ? `<b class="warn-text">Blindspot.</b> ${esc(c.blindspot)}.` : `${plural(c.sourceCount, "outlet")} covered this story.`}</p>
          </div>
          <div class="panel stat">
            <div class="stat-label">Average tone</div>
            <div class="stat-big tone-${toneClass(c.sentiment)}">${signed(c.sentiment)}</div>
            ${toneMix(c.articles)}
            ${toneCompare}
          </div>
          <div class="panel stat">
            <div class="stat-label">Coverage lean</div>
            <div class="stat-big lean-${side(c.lean.score)}">${esc(c.lean.label)}</div>
            ${marker == null ? `<p class="small">Not enough rated coverage or partisan phrases to estimate a lean.</p>` : `<div class="scale"><span class="scale-marker" style="left:${marker}%"></span></div>
            <p class="small">Average of article estimates, from left (−1) to right (+1).</p>`}
          </div>
        </div>
        ${state.storySort === "newest" ? `<div class="unrated-grid story-newest">${[...c.articles].sort(byNewest).map(articleRow).join("")}</div>` : ""}
        ${state.storySort === "side" && groups.left.length + groups.center.length + groups.right.length ? `<div class="sides">${column("left", "Left")}${column("center", "Center")}${column("right", "Right")}</div>` : ""}
        ${state.storySort === "side" && groups.unrated.length ? `<section class="unrated-block">
          <h2 class="side-head side-unrated">Unrated and nonpolitical outlets <span>${groups.unrated.length}</span></h2>
          <div class="unrated-grid">${groups.unrated.map(articleRow).join("")}</div>
        </section>` : ""}
        <p class="small method-note">Lean and tone are automated estimates. <a href="#/bias">How Parallax measures them</a>.</p>
      </article>`;
  }

  function latest() {
    const items = bySide(state.side);
    const shown = items.slice(0, 40 * state.pageN);
    app.innerHTML = `
      <div class="page-head"><h1>Latest news</h1>
        <div class="chips">${SIDES.map(([k, n]) => chip("side", k, n, state.side === k)).join("")}</div>
      </div>
      ${shown.length ? `<div class="panel list">${shown.map((a) => feedItem(a, style())).join("")}</div>` : `<p class="empty">No articles from this side right now.</p>`}
      ${moreButton(shown.length, items.length)}`;
  }

  function hlRows() {
    if (!state.coins.length) return `<tr><td colspan="6" class="empty">Connecting to Hyperliquid…</td></tr>`;
    return state.coins.slice(0, 15).map((c) => {
      const ch = coinChange(c);
      return `<tr data-live="hl-${esc(c.coin)}" data-p="${c.price}"><td>${esc(c.coin)}</td><td class="num lv-price">${fmt(c.price)}</td><td class="num lv-dir lv-pct ${dir(ch)}">${pct(ch)}</td>
        <td class="num ${dir(c.funding)}">${(c.funding * 100).toFixed(4)}%</td><td class="num">$${compact.format(c.openInterest)}</td><td class="num">$${compact.format(c.volume)}</td></tr>`;
    }).join("");
  }

  function fearGreedCard() {
    const fg = state.markets?.fearGreed;
    if (!fg) return `<div class="panel stat"><div class="stat-label">Crypto Fear and Greed</div><p class="empty">Unavailable.</p></div>`;
    return `<div class="panel stat"><div class="stat-label">Crypto Fear and Greed · alternative.me</div>
      <div class="stat-big ${fg.value >= 50 ? "up" : "down"}">${fg.value} <small>${esc(fg.label)}</small></div>
      <div class="fg-track"><span class="scale-marker" style="left:${fg.value}%"></span></div>
      <div class="cov-labels spread"><span>Extreme fear</span><span>Extreme greed</span></div></div>`;
  }

  function marketHeadlines() {
    const items = state.articles.filter((a) => a.source.kind === "markets").sort(byNewest);
    if (!items.length) return "";
    const day = items.filter((a) => a.published && Date.now() - Date.parse(a.published) < 864e5);
    const tone = day.length ? day.reduce((s, a) => s + a.sentiment.compound, 0) / day.length : null;
    return `
      <div class="two-col reverse">
        <div class="panel stat"><div class="stat-label">Market headlines · ${[...new Set(items.map((a) => a.source.name))].map(esc).join(", ")}</div>
          <div class="stack">${items.slice(0, 8).map((a) => feedItem(a, style(), { thumb: false })).join("")}</div></div>
        <div class="panel stat"><div class="stat-label">Market news tone · 24h</div>
          ${tone == null ? `<p class="empty">Not enough headlines.</p>` : `<div class="stat-big tone-${toneClass(tone)}">${signed(tone)}</div>
          <div class="scale tone-scale"><span class="scale-marker" style="left:${Math.round(((tone + 1) / 2) * 100)}%"></span></div>
          <p class="small">Average tone of ${plural(day.length, "market headline")}. Tone measures wording, not where prices go next.</p>`}</div>
      </div>`;
  }

  function markets() {
    const quotes = state.markets?.quotes || [];
    const rows = quotes.map((q) => `<tr data-live="${esc(q.symbol)}" data-p="${q.price}"><td>${esc(q.label)}</td><td class="num lv-price">${fmt(q.price)}</td><td class="num lv-dir lv-chg ${dir(q.change)}">${signed(q.change)}</td><td class="num lv-dir lv-pct ${dir(q.changePct)}">${pct(q.changePct)}</td></tr>`).join("");
    const related = clusters().filter((c) => c.topic === "Markets" || c.topic === "Business").slice(0, 4);
    app.innerHTML = `
      <div class="page-head"><h1>Markets</h1></div>
      <div class="home-top">
        <div class="panel table-card"><table class="table">
          <thead><tr><th>Index or stock</th><th class="num">Last</th><th class="num">Change</th><th class="num">%</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="4" class="empty">Equity data unavailable.</td></tr>`}</tbody>
        </table>
        <p class="table-note">${state.markets?.sample ? "Sample prices." : "Live from the Yahoo Finance stream while markets are open. Charts refresh every minute."}</p></div>
        <aside class="side">${pulseCard()}</aside>
      </div>
      <h2 class="section-label"><span class="dot live"></span> Crypto perpetuals on Hyperliquid</h2>
      <div class="panel scroll-x"><table class="table">
        <thead><tr><th>Coin</th><th class="num">Mid</th><th class="num">24h</th><th class="num">Funding 1h</th><th class="num">Open interest</th><th class="num">24h volume</th></tr></thead>
        <tbody id="hl-body">${hlRows()}</tbody>
      </table><p class="table-note">Streaming live from the Hyperliquid public API. Top 15 by 24 hour volume. Funding, open interest and volume refresh every minute.</p></div>
      <div class="two-col">
        ${fearGreedCard()}
        <div class="panel stat"><div class="stat-label">News tone by topic · ${state.news?.sample ? "sample" : "live feeds"}</div>${toneByTopic()}</div>
      </div>
      ${marketHeadlines()}
      <h2 class="section-label">Markets and business coverage</h2>
      ${related.length ? `<div class="panel clusters">${related.map(clusterBlock).join("")}</div>` : `<p class="empty">No market stories right now.</p>`}`;
  }

  function world() {
    const intl = clusters().filter((c) => (c.regions || []).some((r) => r !== "US") || c.topic === "World");
    const counts = {};
    intl.forEach((c) => (c.regions || []).forEach((r) => r !== "US" && (counts[r] = (counts[r] || 0) + 1)));
    const regions = ["All", ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
    if (!regions.includes(state.region)) state.region = "All";
    const list = state.region === "All" ? intl : intl.filter((c) => c.regions.includes(state.region));
    app.innerHTML = `
      <div class="page-head"><h1>World news</h1>
        <div class="chips">${regions.map((r) => chip("region", r, `${esc(r)}${counts[r] ? ` <i>${counts[r]}</i>` : ""}`, state.region === r)).join("")}</div>
      </div>
      ${list.length ? clusterList(list) : `<p class="empty">No international stories in this cycle.</p>`}`;
  }

  function modelStatus() {
    const m = state.news?.model;
    if (!m) return "";
    if (m.ready) {
      const v = m.validation;
      return `<p>Right now the model passes its check. Predicting each of ${v.outlets} rated outlets from the others, its estimates correlate ${v.correlation.toFixed(2)} with the published ratings and land on the same side ${Math.round(v.sideAccuracy * 100)}% of the time. It is estimating ${plural(m.estimated, "outlet")}, marked “(est.)”.</p>`;
    }
    const last = m.validation ? ` Its last check scored ${m.validation.correlation.toFixed(2)}, below the 0.60 needed to publish.` : "";
    return `<p>Right now the model is still collecting evidence, with ${m.evidence.toLocaleString()} articles scanned so far.${last} Until it passes, outlets without a published rating stay unrated.</p>`;
  }

  function bias() {
    const sources = state.news?.sources || [];
    const rater = (s) => (s.nonpolitical ? "—" : s.ratedBy ? esc(s.ratedBy) : "—");
    const srcRows = sources.map((s) => `<tr><td><a href="${sourceHref(s.name)}">${esc(s.name)}</a>${s.kind === "markets" ? ` <span class="tag">markets</span>` : ""}</td><td>${esc(s.region)}</td><td class="lean-${sourceSide(s.lean)}">${esc(s.label)}</td><td>${rater(s)}</td><td class="num">${s.ok ? s.count : `<span class="down">offline</span>`}</td></tr>`).join("");
    app.innerHTML = `
      <div class="page-head"><h1>Understanding bias</h1></div>
      <div class="prose">
        <p>Every story involves choices. Which fact goes first, whose quote gets the most space and which words describe a policy all shape how a reader sees an event, even when every sentence is accurate. Parallax groups coverage of the same event from outlets across the spectrum so you can compare those choices side by side.</p>
        <h2>Source ratings</h2>
        <p>Each outlet starts from a published rating on a five point scale from left to right. Parallax uses the AllSides Media Bias Chart where AllSides rates the outlet, and otherwise the outlet’s Media Bias/Fact Check rating, mapped Left, Left-Center, Least Biased, Right-Center and Right onto the same scale. Both were last checked in October 2026 and can be changed in <code>server/sources.js</code>. Check <a href="https://www.allsides.com/media-bias/ratings" target="_blank" rel="noopener noreferrer">allsides.com</a> and <a href="https://mediabiasfactcheck.com" target="_blank" rel="noopener noreferrer">mediabiasfactcheck.com</a> for current ratings.</p>
        <p>Both scales are built around US politics, so treat ratings of non-US outlets as a rough guide. Outlets that cover a single nonpolitical beat, such as sports, technology or entertainment, are marked nonpolitical instead of getting a left-right rating. The few outlets neither service rates are marked unrated. Their articles still count as coverage and appear on every story page.</p>
        ${srcRows ? `<div class="panel scroll-x"><table class="table"><thead><tr><th>Source</th><th>Region</th><th>Rating</th><th>Rated by</th><th class="num">Articles now</th></tr></thead><tbody>${srcRows}</tbody></table></div>` : `<p class="small">Source status appears here when live feeds are running.</p>`}
        <h2>Framing phrases</h2>
        <p>Some phrases are used far more by one side than the other, such as “undocumented immigrants” versus “illegal aliens” or “estate tax” versus “death tax”. Parallax scans each headline, summary and available article text for about 150 such phrases, an approach based on Gentzkow and Shapiro’s research on media slant. Matches can move an article up to halfway away from its outlet’s rating, and the phrases found are shown on every story page.</p>
        <h2>Estimates for unrated outlets</h2>
        <p>For outlets without a published rating, Parallax keeps a running tally of the framing phrases in their articles across feed cycles. To check that the tally means something, it computes the same tally for rated outlets and predicts each rated outlet from a line fitted on all the others. Estimates only appear when those predictions track the published ratings closely, and they are always marked as estimates. Models that learn from ordinary vocabulary were also tested and did no better than chance on a day of headlines, so they are not used.</p>
        ${modelStatus()}
        <h2>Tone</h2>
        <p>Tone uses VADER, a sentiment model built for short text, extended with market and news terms such as “rally”, “plunge” and “recession” that general models miss. Scores run from −1 to +1, and the sentiment bar under each article shows where it falls. Negative tone is not a sign of bias. A story about an earthquake should read as negative.</p>
        <h2>Loaded language</h2>
        <p>Words like “slams”, “bombshell” or “meltdown” signal emotive framing. They are listed under each article so you can see where coverage leans on them.</p>
        <h2>Limits</h2>
        <p>These are automated estimates built from outlet ratings, headlines and short summaries. A label is not a fact check, and a lean left article can be accurate while a center article contains mistakes. Use the comparison to read more widely, not to decide what is true.</p>
      </div>
      ${explainer}`;
  }

  // ---------- about ----------
  const REPO = "https://github.com/ishaanmanoor/Parallax";
  const SITE = "https://parallax.ishman.workers.dev";

  function about() {
    const n = state.news && !state.news.sample ? state.news : null;
    const sources = n?.sources || [];
    const outlets = sources.length || state.info?.sources || 144;
    const regions = sources.length ? new Set(sources.map((s) => s.region)).size : 10;
    const version = state.desktop?.version || state.info?.version;
    const ext = (href, text, cls = "outline-btn") => `<a class="${cls}" href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    const stat = (value, label) => `<div class="about-stat"><b>${value}</b><span>${label}</span></div>`;
    const step = (num, title, body) => `<li class="panel about-step"><span class="about-num">${num}</span><h3>${title}</h3><p>${body}</p></li>`;
    const card = (title, body, link) => `<div class="panel about-card"><h3>${title}</h3><p>${body}</p>${link}</div>`;
    app.innerHTML = `
      <div class="about">
        <section class="about-hero">
          <img class="about-logo" src="assets/icon.svg" alt="" width="96" height="96">
          <p class="eyebrow">About Parallax</p>
          <h1>Every side of the story, in one place.</h1>
          <p class="about-lede">Parallax reads live headlines from ${outlets} outlets around the world, groups the articles that cover the same event, and lays them side by side from left to right. You see what each side chose to lead with, which words it used and what it left out.</p>
          <div class="btn-row center">
            <a class="filled-btn" href="#/">Read top stories</a>
            ${ext(`${REPO}/releases/latest`, "Download for Windows")}
            ${ext(`${SITE}/connect.html`, "Connect an AI agent")}
          </div>
        </section>

        <div class="about-stats">
          ${stat(outlets, "outlets")}
          ${stat(regions, "regions")}
          ${stat(14, "news sections")}
          ${n ? stat(n.articleCount.toLocaleString(), "articles right now") : stat("Free", "no ads or accounts")}
        </div>

        <section class="about-section">
          <h2>Why it exists</h2>
          <div class="prose">
            <p>A parallax is the way an object seems to shift when you look at it from two places. News works the same way. Two accurate reports of one event can leave readers with very different pictures, depending on which fact goes first, whose quote gets the most space and which words describe a policy.</p>
            <p>Most news apps pick one view for you, or learn to show you more of what you already agree with. Parallax does the opposite. It puts the views next to each other, labels where each one comes from and flags the stories one side is not covering at all.</p>
          </div>
        </section>

        <section class="about-section">
          <h2>How it works</h2>
          <ol class="about-steps">
            ${step(1, "Gather", `Every few minutes the server reads the RSS feeds of ${outlets} outlets, from NPR and Fox News to the BBC, Al Jazeera, The Times of India and CoinDesk.`)}
            ${step(2, "Group", "Headlines and summaries are compared with TF-IDF cosine similarity, so articles about the same event join one story, ranked by how many outlets cover it.")}
            ${step(3, "Score", "Each article gets a lean from its outlet’s published rating, adjusted by about 150 partisan framing phrases, plus a tone score from −1 to +1 and a list of loaded words.")}
            ${step(4, "Compare", "Open any story to see left, center and right coverage in columns, the framing each side used and a blindspot flag when one side is missing.")}
          </ol>
          <p class="small method-note">The full method, every outlet’s rating and who rated it are on <a href="#/bias">Understanding bias</a>.</p>
        </section>

        <section class="about-section">
          <h2>What it stands for</h2>
          <div class="about-grid">
            ${card("Estimates, not verdicts", "Lean and tone are automated estimates of framing. They are not fact checks, and a label never says whether a story is true.", `<a class="text-link" href="#/bias">Read the method ›</a>`)}
            ${card("Private by default", "Your reading profile stays in your browser or on your computer. There are no accounts, no ads and no tracking.", `<a class="text-link" href="#/settings">See your profile ›</a>`)}
            ${card("Free and keyless", "Every source, feed and API is free and needs no key, so anyone can run their own copy without signing up for anything.", ext(`${REPO}/blob/main/docs/INTEGRATION.md`, "Self hosting guide ›", "text-link"))}
            ${card("Open source", "The whole app, from feed parsing to the bias model, is MIT licensed. Every rating cites the service it came from.", ext(REPO, "View the code ›", "text-link"))}
          </div>
        </section>

        <section class="about-section">
          <h2>Use it anywhere</h2>
          <div class="about-grid">
            ${card("On the web", "The full reader with live news and markets, no install needed.", ext(SITE, "parallax.ishman.workers.dev ›", "text-link"))}
            ${card("On your desktop", "A Windows app that opens full screen, streams prices and updates itself from GitHub.", ext(`${REPO}/releases/latest`, "Download the installer ›", "text-link"))}
            ${card("In your AI tools", "An MCP server, RSS, Atom and JSON feeds and a JSON API, sorted into sections and free to use.", ext(`${SITE}/connect.html`, "Connect a client ›", "text-link"))}
            ${card("On your servers", "A CLI, a headless feed server, a Docker image, static export, webhooks and an embed widget.", ext(`${REPO}/blob/main/docs/INTEGRATION.md`, "Integration guide ›", "text-link"))}
          </div>
        </section>

        <section class="about-section">
          <h2>Credits</h2>
          <div class="prose">
            <p>Outlet ratings come from the <a href="https://www.allsides.com/media-bias/ratings" target="_blank" rel="noopener noreferrer">AllSides Media Bias Chart</a> and <a href="https://mediabiasfactcheck.com" target="_blank" rel="noopener noreferrer">Media Bias/Fact Check</a>. Tone uses <a href="https://github.com/cjhutto/vaderSentiment" target="_blank" rel="noopener noreferrer">VADER</a>, and the framing phrase approach follows Gentzkow and Shapiro’s research on media slant. Market data comes from Yahoo Finance, Hyperliquid and alternative.me, and outlet logos from Twenty. Headlines belong to their publishers, and every article links back to the original.</p>
            <p>Parallax is built by Ishaan Manoor. Found a wrong rating or a bug? <a href="${REPO}/issues" target="_blank" rel="noopener noreferrer">Open an issue on GitHub</a>.</p>
          </div>
        </section>

        <p class="about-foot">Parallax${version ? ` ${esc(version)}` : ""} · MIT license · Not financial advice</p>
      </div>`;
  }

  // ---------- settings ----------
  const choiceChips = (action, current, options) => `<div class="chips">${options.map(([v, label]) => chip(action, v, label, String(current) === String(v))).join("")}</div>`;
  const switchRow = (title, sub, action, value, on) => `
    <div class="setting-row">
      <div><b>${title}</b>${sub ? `<div class="muted small">${sub}</div>` : ""}</div>
      <button class="switch" data-action="${action}" data-value="${value}" role="switch" aria-checked="${on}" aria-label="${title}"><span></span></button>
    </div>`;
  const pickRow = (title, sub, chipsHtml) => `
    <div class="setting-row">
      <div><b>${title}</b>${sub ? `<div class="muted small">${sub}</div>` : ""}</div>
      ${chipsHtml}
    </div>`;

  function updateBlock() {
    const u = state.update || state.desktop?.update || { status: "idle" };
    const version = u.version ? `version ${esc(u.version)}` : "a new version";
    const checked = u.checkedAt ? ` · checked ${ago(u.checkedAt).toLowerCase()}` : "";
    const lines = {
      dev: [`<span class="dot"></span><span>Updates arrive in the installed app. This copy runs from source.</span>`, ""],
      idle: [`<span class="dot"></span><span>Waiting to check for updates</span>`, `<button class="outline-btn" data-action="check-update">Check for updates</button>`],
      checking: [`<span class="dot live"></span><span>Checking GitHub for updates…</span>`, ""],
      current: [`<span class="dot live"></span><span><b>You’re up to date</b>${checked}</span>`, `<button class="outline-btn" data-action="check-update">Check again</button>`],
      available: [`<span class="dot"></span><span><b>${version} is available</b></span>`, `<button class="filled-btn" data-action="download-update">Download update</button>`],
      downloading: [`<span class="dot live"></span><span>Downloading ${version}… ${u.progress || 0}%</span>`, ""],
      ready: [`<span class="dot live"></span><span><b>${version} is ready to install</b></span>`, `<button class="filled-btn" data-action="install-update">Restart and update</button>`],
      error: [`<span class="dot" style="background:var(--down)"></span><span>Update check failed. ${esc(u.error || "")}</span>`, `<button class="outline-btn" data-action="check-update">Try again</button>`]
    };
    const [status, button] = lines[u.status] || lines.idle;
    return `
      <div class="update-status">${status}</div>
      ${u.status === "downloading" ? `<div class="progress"><i style="width:${u.progress || 0}%"></i></div>` : ""}
      ${button ? `<div class="btn-row">${button}</div>` : ""}`;
  }

  function layoutBlock() {
    const button = (action, value, text, label, off) => `<button class="chip" data-action="${action}" data-value="${esc(value)}" aria-label="${esc(label)}"${off ? " disabled" : ""}>${text}</button>`;
    const group = (key, heading) => {
      const names = new Map(Prefs.LAYOUT[key]);
      const ids = Prefs.ordered(profile, key);
      return `
          <h3 class="group-label">${heading}</h3>
          <ul class="order-list">${ids.map((id, i) => {
            const name = names.get(id);
            const on = !profile[key + "Off"].includes(id);
            return `<li${on ? "" : ' class="off"'}><span>${esc(name)}</span>
              ${button("move-up", `${key}:${id}`, "↑", `Move ${name} up`, i === 0)}
              ${button("move-down", `${key}:${id}`, "↓", `Move ${name} down`, i === ids.length - 1)}
              <button class="switch" data-action="toggle-part" data-value="${esc(`${key}:${id}`)}" role="switch" aria-checked="${on}" aria-label="Show ${esc(name)}"><span></span></button></li>`;
          }).join("")}</ul>`;
    };
    const symbols = [...new Set([...(state.markets?.quotes || []).map((q) => q.label), ...TICKER_COINS])];
    return `
        <section class="panel settings-block">
          <h2>Layout</h2>
          <p class="muted">Choose what appears, and in what order.</p>
          ${group("home", "Home sections")}
          ${group("aside", "Sidebar cards")}
          ${group("tabs", "Section tabs")}
          <h3 class="group-label">Ticker symbols</h3>
          <div class="chips">${symbols.map((s) => `<button class="chip" data-action="toggle-symbol" data-value="${esc(s)}" aria-pressed="${!profile.tickerOff.includes(s)}">${esc(s)}</button>`).join("")}</div>
        </section>`;
  }

  function dataBlock() {
    return `
        <section class="panel settings-block">
          <h2>Your data</h2>
          <p class="muted">Settings, followed topics, saved stories and reading history stay on this device. Move them with a file.</p>
          <div class="chips">
            <button class="chip" data-action="export-data">Export</button>
            <label class="chip file-chip">Import<input type="file" accept="application/json,.json" data-import hidden></label>
          </div>
          ${switchRow("Keyboard shortcuts", "Press ? for the list.", "toggle-pref", "shortcuts", profile.shortcuts)}
        </section>`;
  }

  function exportData() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "parallax-settings.json" }).click();
    URL.revokeObjectURL(url);
  }

  async function importData(file) {
    try {
      if (file.size > 2e6) throw new Error("too large");
      const data = JSON.parse(await file.text());
      if (data?.v !== 1) throw new Error("not a Parallax file");
      if (!confirm("Replace your current settings and saved stories with this file?")) return;
      Object.assign(profile, Prefs.normalize(data));
      saveProfile();
      applyPrefs();
      refilter();
      rerender();
      notify("Settings imported");
    } catch {
      notify("That file is not a Parallax settings export");
    }
  }

  function filtersBlock() {
    const off = (action, v) => `<button class="chip" data-action="${action}" data-value="${esc(v)}" aria-label="Remove ${esc(v)}">${esc(v)} ×</button>`;
    return `
        <section class="panel settings-block">
          <h2>Filters</h2>
          <p class="muted">Headlines from hidden sources, or containing a muted word, are left out everywhere.</p>
          <h3 class="group-label">Muted words</h3>
          <form class="mute-form" data-form="mute"><input name="word" maxlength="60" placeholder="Word or phrase" aria-label="Word or phrase to mute"><button class="chip">Mute</button></form>
          <div class="chips">${profile.muted.map((w) => off("toggle-muted", w)).join("") || `<span class="muted small">None</span>`}</div>
          <h3 class="group-label">Hidden sources</h3>
          <div class="chips">${profile.hidden.map((n) => off("toggle-hidden", n)).join("") || `<span class="muted small">None</span>`}</div>
        </section>`;
  }

  function feedsBlock() {
    if (!state.feeds) return "";
    const leans = [["", "No rating"], ["-2", "Left"], ["-1", "Lean left"], ["0", "Center"], ["1", "Lean right"], ["2", "Right"]];
    return `
        <section class="panel settings-block">
          <h2>Your feeds</h2>
          <p class="muted">Add any RSS or Atom feed. It is fetched by this app on your computer and grouped with the other outlets.</p>
          <form class="mute-form" data-form="feed">
            <input name="name" maxlength="60" placeholder="Name" aria-label="Feed name" required>
            <input name="url" type="url" maxlength="500" placeholder="https://example.com/feed.xml" aria-label="Feed address" required>
            <select name="lean" aria-label="Your rating">${leans.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select>
            <button class="chip">Add feed</button>
          </form>
          <div class="chips">${state.feeds.map((f, i) => `<button class="chip" data-action="remove-feed" data-value="${i}" title="${esc(f.url)}" aria-label="Remove ${esc(f.name)}">${esc(f.name)} ×</button>`).join("") || `<span class="muted small">None added</span>`}</div>
        </section>`;
  }

  async function putFeeds(feeds, done) {
    const res = await saveFeeds(feeds);
    if (res.error) return notify(res.error);
    state.feeds = res.feeds;
    notify(done);
    rerender();
  }

  function desktopBlock() {
    if (!desktop) {
      return `
        <section class="panel settings-block">
          <h2>Desktop app</h2>
          <p class="muted">The Windows app opens full screen, keeps live prices streaming and updates itself over the air from GitHub.</p>
          <div class="btn-row"><a class="outline-btn" href="https://github.com/ishaanmanoor/Parallax/releases/latest" target="_blank" rel="noopener noreferrer">Download for Windows</a></div>
        </section>`;
    }
    const d = state.desktop;
    if (!d) return "";
    return `
      <section class="panel settings-block">
        <h2>Desktop app</h2>
        <p class="muted">Parallax ${esc(d.version)}. Press F11 to toggle full screen at any time.</p>
        ${pickRow("Window on launch", "How the window opens next time. Changes apply now too.", choiceChips("window-mode", d.settings.windowMode, [["maximized", "Maximized"], ["fullscreen", "Full screen"], ["windowed", "Windowed"]]))}
        <div class="setting-row">
          <div><b>Settings folder</b><div class="muted small">${esc(d.dataDir || "")}</div><div class="muted small">Your settings, reading history and lean evidence are saved here.</div></div>
          <button class="outline-btn" data-action="open-data">Open folder</button>
        </div>
        <h3 class="group-label">Updates</h3>
        ${switchRow("Download updates automatically", "New releases download in the background and install when you restart.", "auto-update", "", d.settings.autoUpdate)}
        ${updateBlock()}
      </section>`;
  }

  function sourcesBlock() {
    const n = state.news;
    if (!n || n.sample) {
      return `<section class="panel settings-block"><h2>Sources</h2><p class="muted">Live source details appear when the Parallax server or desktop app is running.</p></section>`;
    }
    const count = (f) => n.sources.filter(f).length;
    return `
      <section class="panel settings-block">
        <h2>Sources</h2>
        <p class="muted">Updated ${ago(n.updated).toLowerCase()}.</p>
        <div class="kv">
          <div><b>${count((s) => s.ok)} / ${n.sources.length}</b><span>Outlets online</span></div>
          <div><b>${n.articleCount.toLocaleString()}</b><span>Articles in this cycle</span></div>
          <div><b>${count((s) => s.ratedBy === "AllSides")}</b><span>Rated by AllSides</span></div>
          <div><b>${count((s) => s.ratedBy === "MBFC")}</b><span>Rated by Media Bias/Fact Check</span></div>
          <div><b>${count((s) => s.estimated)}</b><span>Estimated by the model</span></div>
          <div><b>${count((s) => s.nonpolitical)}</b><span>Nonpolitical beats</span></div>
        </div>
        <div class="setting-row"><div><b><span class="dot live"></span> Live updates</b><div class="muted small">The server checks every outlet every few minutes and new stories appear as soon as they are in.</div></div></div>
        <div class="btn-row">
          <button class="outline-btn" data-action="refresh-now">Refresh now</button>
          <a class="outline-btn" href="#/bias">See every outlet and rating</a>
        </div>
      </section>`;
  }

  function settings() {
    const ins = Prefs.insights(profile);
    const topicChip = (key) => chip("toggle-topic", key, esc(Prefs.topicLabel(key)), profile.topics.includes(key));
    const shares = (rows) => rows.length
      ? rows.map((r) => `<div class="share-row"><span>${esc(r.name)}</span><span class="share-track"><i style="width:${Math.round(r.share * 100)}%"></i></span><span class="share-val">${Math.round(r.share * 100)}%</span></div>`).join("")
      : `<p class="empty">Nothing yet.</p>`;
    const title = (w) => w[0].toUpperCase() + w.slice(1);
    const lookRow = (label, sub, key) => pickRow(label, sub, choiceChips("look", `${key}:${profile[key]}`, Prefs.LOOK[key].map((v) => [`${key}:${v}`, title(v)])));
    const styleChoice = (key, label) => `
      <button class="choice" data-action="bar-style" data-value="${key}" aria-pressed="${profile.barStyle === key}">
        <span class="choice-title">${label}</span>${sentimentBar(-0.42, key)}${sentimentBar(0.36, key)}
      </button>`;
    const version = state.desktop?.version || state.info?.version;
    app.innerHTML = `
      <div class="page-head"><h1>Settings</h1></div>
      <div class="settings">
        <section class="panel settings-block">
          <h2>Your topics</h2>
          <p class="muted">Each one gets its own column under Your topics on the home page, in the order you turn them on.</p>
          <h3 class="group-label">Topics</h3>
          <div class="chips">${Prefs.TOPICS.map((t) => topicChip("topic:" + t)).join("")}</div>
          <h3 class="group-label">Regions</h3>
          <div class="chips">${Prefs.REGIONS.map((r) => topicChip("region:" + r)).join("")}</div>
          <p class="muted small">Showing ${profile.topics.length ? esc(profile.topics.map(Prefs.topicLabel).join(", ")) : "nothing, so Your topics is hidden"}.</p>
        </section>
        <section class="panel settings-block">
          <h2>Appearance</h2>
          ${switchRow("Briefing header", "Date and weather at the top of Home.", "toggle-pref", "briefing", profile.briefing)}
          ${lookRow("Theme", "System follows your device.", "theme")}
          ${lookRow("Accent colour", "", "accent")}
          ${lookRow("Font", "", "font")}
          ${lookRow("Density", "Compact fits more headlines on screen.", "density")}
          ${switchRow("Tone bars", "The sentiment bar under headlines and the tone mix on stories.", "toggle-pref", "showTone", profile.showTone)}
          ${switchRow("Coverage bars", "How left, center and right outlets split on each story.", "toggle-pref", "showCoverage", profile.showCoverage)}
          ${switchRow("Lean labels", "The rating shown beside each headline.", "toggle-pref", "showLean", profile.showLean)}
          ${pickRow("Text size", "", choiceChips("text-size", profile.textSize, [["small", "Small"], ["default", "Default"], ["large", "Large"]]))}
          ${pickRow("Start page", "Where Parallax opens.", choiceChips("start-page", profile.startPage, [["home", "Home"], ["foryou", "For you"], ["latest", "Latest"], ["world", "World"], ["markets", "Markets"]]))}
          ${switchRow("Startup animation", "Plays while the first feeds load, then opens the news.", "toggle-pref", "splash", profile.splash)}
          ${switchRow("Market ticker", "Live prices scrolling under the section tabs.", "toggle-pref", "ticker", profile.ticker)}
          ${switchRow("Article images", "Thumbnails beside headlines and lead images on stories.", "toggle-pref", "thumbs", profile.thumbs)}
          <h3 class="group-label">Sentiment bar</h3>
          <div class="choice-row">${styleChoice("diverging", "Diverging")}${styleChoice("spectrum", "Spectrum")}</div>
        </section>
        <section class="panel settings-block">
          <h2>For you</h2>
          <p class="muted">Parallax keeps a reading profile in this browser only. Each article or story you open adds weight to its topic, its outlet and the words in its headline, and older reads fade as you read more. Articles you already opened sink to the bottom. Until you open something, For you is shuffled once a day.</p>
          ${switchRow("Learn from what I read", `${plural(ins.reads, "article")} read so far`, "learn", "", profile.learn)}
          <div class="two-col even">
            <div><h3 class="group-label">Top topics</h3>${shares(ins.topics)}</div>
            <div><h3 class="group-label">Top outlets</h3>${shares(ins.sources)}</div>
          </div>
          <button class="outline-btn danger" data-action="reset-history">Reset reading history</button>
        </section>
        ${layoutBlock()}
        ${locationBlock()}
        ${filtersBlock()}
        ${feedsBlock()}
        ${sourcesBlock()}
        ${desktopBlock()}
        ${dataBlock()}
        <section class="panel settings-block">
          <h2>About</h2>
          <p class="muted">Parallax${version ? ` ${esc(version)}` : ""}. A perspective aware news reader. Open source under the MIT license.</p>
          <div class="btn-row">
            <a class="outline-btn" href="#/about">About Parallax</a>
            <a class="outline-btn" href="https://github.com/ishaanmanoor/Parallax" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a class="outline-btn" href="#/bias">How ratings work</a>
            <button class="outline-btn danger" data-action="reset-display">Reset display settings</button>
          </div>
        </section>
      </div>`;
  }

  function notFound() {
    app.innerHTML = `<div class="page-head"><h1>Page not found</h1></div><p class="empty">The story may have dropped out of the latest feed cycle. <a href="#/">Return to top stories</a></p>`;
  }

  // ---------- routing and events ----------
  const routes = {
    "": home,
    home,
    foryou: forYouPage,
    following,
    source,
    headlines: () => listPage("Top stories", clusters()),
    latest,
    world,
    markets,
    bias,
    about,
    settings,
    topic,
    region: (r) => listPage(r === "US" ? "U.S." : esc(r), clusters().filter((c) => (c.regions || []).includes(r)), "", followButton("region:" + r)),
    search,
    story
  };
  const parseHash = () => {
    const [name, ...rest] = location.hash.replace(/^#\/?/, "").split("/");
    return [name, decodeURIComponent(rest.join("/"))];
  };

  function render() {
    renderRoute();
    fitPulseChips();
  }

  function renderRoute() {
    const [name, param] = parseHash();
    const active = name === "topic" ? `topic/${param}` : name || "home";
    app.dataset.page = name || "home";
    document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.route === active ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    const input = document.getElementById("search");
    if (name !== "search" && document.activeElement !== input) input.value = "";
    (routes[name] || notFound)(param);
  }

  // Re-renders in place, keeping the scroll position.
  function rerender() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  const setPref = (key, value) => {
    profile[key] = value;
    saveProfile();
    applyPrefs();
  };
  const setDesktop = (key, value) => desktop?.set(key, value).then((s) => ((state.desktop.settings = s), rerender()));

  const actions = {
    pulse: (v) => (state.pulse = v),
    "aside-side": (v) => (state.asideSide = v),
    side: (v) => ((state.side = v), (state.pageN = 1)),
    region: (v) => ((state.region = v), (state.pageN = 1)),
    more: () => state.pageN++,
    "toggle-topic": (v) => (Prefs.toggleTopic(profile, v), saveProfile()),
    "move-up": (v) => (Prefs.move(profile, ...v.split(":"), -1), saveProfile(), applyPrefs()),
    "move-down": (v) => (Prefs.move(profile, ...v.split(":"), 1), saveProfile(), applyPrefs()),
    "toggle-part": (v) => {
      const [group, id] = v.split(":");
      Prefs.toggle(profile, group + "Off", id);
      saveProfile();
      applyPrefs();
    },
    "toggle-symbol": (v) => (Prefs.toggle(profile, "tickerOff", v), saveProfile(), (tickerKeys = ""), renderTicker()),
    "export-data": exportData,
    "remove-feed": (v) => putFeeds(state.feeds.filter((_, i) => i !== Number(v)), "Feed removed"),
    "set-place": (v) => {
      const [name, lat, lon] = JSON.parse(v);
      Object.assign(profile, { placeName: name, placeLat: lat, placeLon: lon });
      saveProfile();
    },
    "clear-place": () => (Object.assign(profile, { placeName: "", placeLat: 0, placeLon: 0 }), saveProfile()),
    "temp-unit": (v) => setPref("tempUnit", v),
    "story-sort": (v) => (state.storySort = v),
    subtopic: (v) => ((state.subtopic = { topic: parseHash()[1], word: v }), (state.pageN = 1)),
    "toggle-search": (v) => (Prefs.toggle(profile, "searches", v), saveProfile()),
    "toggle-hidden": (v) => (Prefs.toggle(profile, "hidden", v), refilter(), saveProfile()),
    "toggle-muted": (v) => (Prefs.toggle(profile, "muted", v), refilter(), saveProfile()),
    "bar-style": (v) => ((profile.barStyle = v), saveProfile()),
    learn: () => ((profile.learn = !profile.learn), saveProfile()),
    "reset-history": () => {
      if (!confirm("Clear your reading history? For you goes back to a shuffle.")) return;
      Prefs.resetHistory(profile);
      saveProfile();
    },
    "text-size": (v) => setPref("textSize", v),
    look: (v) => setPref(...v.split(":")),
    "start-page": (v) => setPref("startPage", v),
    "toggle-pref": (v) => setPref(v, !profile[v]),
    "refresh-now": () => (refreshNews(), refreshMarkets()),
    "reset-display": () => {
      if (!confirm("Reset all appearance settings and the start page to their defaults?")) return;
      Prefs.resetDisplay(profile);
      saveProfile();
      applyPrefs();
    },
    "window-mode": (v) => setDesktop("windowMode", v),
    "auto-update": () => setDesktop("autoUpdate", !state.desktop.settings.autoUpdate),
    "check-update": () => desktop?.checkForUpdates(),
    "download-update": () => desktop?.downloadUpdate(),
    "install-update": () => desktop?.installUpdate(),
    "open-data": () => desktop?.openDataFolder()
  };

  app.addEventListener("mousemove", onChartMove);
  app.addEventListener("mouseout", onChartLeave);

  // Radar dots jump to a slide. The slideshow advances on its own unless the pointer is on it.
  app.addEventListener("click", (e) => {
    const dot = e.target.closest("[data-radar]");
    if (dot) showRadarSlide(Number(dot.dataset.radar));
  });
  setInterval(() => !document.hidden && !document.querySelector(".radar:hover") && showRadarSlide(state.radarSlide + 1), 5000);
  // Your topics cards slide the next article in from the right, pausing while hovered. The
  // outgoing one slides off to the left, then waits off to the right for its next turn.
  setInterval(() => {
    if (document.hidden) return;
    document.querySelectorAll("[data-topic-slideshow]:not(:hover)").forEach((slideshow) => {
      const slides = slideshow.querySelectorAll(".topic-slide");
      if (slides.length < 2) return;
      const active = [...slides].findIndex((slide) => slide.classList.contains("active"));
      const out = slides[active];
      out?.classList.replace("active", "leaving");
      setTimeout(() => out?.classList.remove("leaving"), 700);
      const next = (active + 1) % slides.length;
      slides[next].classList.add("active");
      // Remembered so a re-render keeps the card on the same article.
      state.topicSlide[slideshow.dataset.topicSlideshow] = next;
    });
  }, 6000);

  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el || !actions[el.dataset.action]) return;
    actions[el.dataset.action](el.dataset.value);
    rerender();
  });

  // One popover serves every headline's ⋮ button. It closes on Escape, outside clicks and scroll.
  const menu = Object.assign(document.createElement("div"), { className: "card-menu", popover: "auto" });
  menu.setAttribute("role", "menu");
  document.body.appendChild(menu);
  let menuArticle = null;
  const findArticle = (id) => state.byId.get(id) || profile.saved.find((a) => a.id === id);

  function notify(text) {
    document.querySelector(".toast.flash")?.remove();
    const el = Object.assign(document.createElement("div"), { className: "toast flash", textContent: text });
    el.setAttribute("role", "status");
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function openMenu(button) {
    menuArticle = findArticle(button.dataset.menu);
    if (!menuArticle) return;
    const name = menuArticle.source.name;
    const item = (cmd, text) => `<button role="menuitem" data-cmd="${cmd}">${esc(text)}</button>`;
    menu.innerHTML = [
      item("save", profile.saved.some((s) => s.id === menuArticle.id) ? "Remove from saved" : "Save for later"),
      item("share", "Share"),
      item("source", `Go to ${name}`),
      item("follow", profile.topics.includes("source:" + name) ? `Unfollow ${name}` : `Follow ${name}`),
      item("hide", `Hide all stories from ${name}`),
      item("more", "More stories like this"),
      item("fewer", "Fewer stories like this")
    ].join("");
    menu.showPopover();
    // The text size setting zooms the page, so screen pixels are converted back to CSS pixels.
    const zoom = Number(getComputedStyle(document.documentElement).zoom) || 1;
    const at = button.getBoundingClientRect();
    const below = at.bottom / zoom + menu.offsetHeight < window.innerHeight / zoom;
    menu.style.left = `${Math.max(8, at.right / zoom - menu.offsetWidth)}px`;
    menu.style.top = `${below ? at.bottom / zoom : at.top / zoom - menu.offsetHeight}px`;
    menu.querySelector("button").focus();
  }

  async function share(title, url) {
    try {
      if (navigator.share) return await navigator.share({ title, url });
      await navigator.clipboard.writeText(url);
      notify("Link copied");
    } catch (err) {
      if (err.name !== "AbortError") notify("Could not share this link");
    }
  }

  const commands = {
    save: (a) => Prefs.toggleSaved(profile, a),
    share: (a) => share(a.title, safeUrl(a.link) || location.href),
    source: (a) => (location.hash = sourceHref(a.source.name)),
    follow: (a) => Prefs.toggleTopic(profile, "source:" + a.source.name),
    hide: (a) => (Prefs.toggle(profile, "hidden", a.source.name), refilter(), notify(`Hidden. Undo under Settings, Filters.`)),
    more: (a) => (Prefs.feedback(profile, a, 1), notify("You will see more like this")),
    fewer: (a) => (Prefs.feedback(profile, a, -1), notify("You will see fewer like this"))
  };

  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-menu]");
    if (button) return openMenu(button);
    const cmd = e.target.closest("[data-cmd]")?.dataset.cmd;
    if (!cmd || !menuArticle) return;
    menu.hidePopover();
    commands[cmd](menuArticle);
    saveProfile();
    if (cmd !== "share" && cmd !== "source") rerender();
  });
  window.addEventListener("scroll", () => menu.matches(":popover-open") && menu.hidePopover(), { passive: true });

  app.addEventListener("change", (e) => {
    if (e.target.matches("[data-import]") && e.target.files[0]) importData(e.target.files[0]);
  });

  // ---------- keyboard shortcuts ----------
  const KEYS = [["/", "Search"], ["j / k", "Next or previous headline"], ["o", "Open the focused headline"], ["m", "Options for the focused headline"],
    ["s", "Save the focused headline"], ["g then h, f, l, w or s", "Go to Home, Following, Latest, World or Settings"], ["?", "This list"]];
  const help = Object.assign(document.createElement("div"), { className: "card-menu keys-help", popover: "auto" });
  help.setAttribute("aria-label", "Keyboard shortcuts");
  help.innerHTML = `<h2>Keyboard shortcuts</h2><dl>${KEYS.map(([k, what]) => `<div><dt><kbd>${k}</kbd></dt><dd>${what}</dd></div>`).join("")}</dl>`;
  document.body.appendChild(help);

  const headlines = () => [...app.querySelectorAll("h3 a")].filter((a) => a.offsetParent);
  let goPending = 0;
  document.addEventListener("keydown", (e) => {
    if (!profile.shortcuts || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable]")) return;
    const list = headlines();
    const at = list.indexOf(document.activeElement);
    const card = at < 0 ? null : list[at].closest(".item, .lead, .coverage-item, article");
    if (Date.now() - goPending < 1500) {
      const to = { h: "", f: "following", l: "latest", w: "world", s: "settings" }[e.key];
      goPending = 0;
      if (to !== undefined) return void (e.preventDefault(), (location.hash = `#/${to}`));
    }
    const run = {
      "/": () => document.getElementById("search").focus(),
      "?": () => help.togglePopover(),
      g: () => (goPending = Date.now()),
      j: () => list[Math.min(list.length - 1, at + 1)]?.focus(),
      k: () => list[Math.max(0, at - 1)]?.focus(),
      o: () => at >= 0 && list[at].click(),
      m: () => card?.querySelector("[data-menu]")?.click(),
      s: () => {
        const a = findArticle(card?.querySelector("[data-menu]")?.dataset.menu);
        if (!a) return;
        Prefs.toggleSaved(profile, a);
        saveProfile();
        notify(profile.saved.some((x) => x.id === a.id) ? "Saved for later" : "Removed from saved");
      }
    }[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  });

  app.addEventListener("submit", (e) => {
    if (e.target.dataset.form === "feed") {
      e.preventDefault();
      const { name, url, lean } = Object.fromEntries(new FormData(e.target));
      putFeeds([...state.feeds, { name, url, lean: lean === "" ? null : Number(lean) }], "Feed added. Its headlines appear after the next fetch.");
      return;
    }
    if (e.target.dataset.form === "place") {
      e.preventDefault();
      const city = e.target.elements.city.value.trim();
      if (city) searchPlaces(city);
      return;
    }
    if (e.target.dataset.form !== "mute") return;
    e.preventDefault();
    const word = e.target.elements.word.value.trim();
    if (!word || profile.muted.includes(word)) return;
    actions["toggle-muted"](word);
    rerender();
  });

  // Opening an article or story teaches the For you ranking. Middle clicks count too.
  const learn = (e) => {
    const el = e.target.closest("[data-aid]");
    const a = el && state.byId.get(el.dataset.aid);
    if (a && Prefs.recordRead(profile, a)) saveProfile();
  };
  document.addEventListener("click", learn, true);
  document.addEventListener("auxclick", learn, true);

  const searchInput = document.getElementById("search");
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const q = searchInput.value.trim();
      const target = q ? `#/search/${encodeURIComponent(q)}` : "#/";
      if (parseHash()[0] === "search") {
        history.replaceState(null, "", target);
        render();
      } else location.hash = target;
    }, 250);
  });
  document.getElementById("search-form").addEventListener("submit", (e) => e.preventDefault());

  const panel = document.getElementById("search-panel");
  const panelButton = document.querySelector(".search-more");
  panelButton.addEventListener("click", () => {
    const names = (state.news?.sources || []).map((s) => s.name).sort();
    document.getElementById("source-names").innerHTML = names.map((n) => `<option value="${esc(n)}">`).join("");
    panel.togglePopover();
  });
  panel.addEventListener("toggle", (e) => panelButton.setAttribute("aria-expanded", e.newState === "open"));
  panel.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = Search.build(Object.fromEntries(new FormData(panel)));
    panel.hidePopover();
    if (!q) return;
    searchInput.value = q;
    location.hash = `#/search/${encodeURIComponent(q)}`;
  });
  document.addEventListener("click", (e) => {
    const title = e.target.closest("[data-share]")?.dataset.share;
    if (title) share(title, location.href);
  });

  window.addEventListener("hashchange", () => {
    state.pageN = 1;
    render();
    window.scrollTo(0, 0);
  });

  // Broken remote images are hidden. Inline handlers are blocked by the CSP.
  document.addEventListener("error", (e) => e.target.tagName === "IMG" && e.target.classList.add("broken"), true);

  // ---------- data refresh ----------
  // The server keeps finding article images after its first response, so while some are
  // still pending the news is fetched again shortly to pick them up.
  let imageTimer = null;
  function applyNews(news) {
    state.news = news;
    indexNews(news);
    updateStatus();
    rerender();
    document.querySelector(".news-pill")?.remove();
    if (news.imagesPending > 0 && !imageTimer) imageTimer = setTimeout(() => ((imageTimer = null), refreshNews()), 10000);
  }

  async function refreshNews() {
    applyNews(await loadNews());
  }

  // A new edition arrived from the server. Near the top of the page it swaps in straight away.
  // Further down, a pill offers the new stories instead of moving the page under the reader.
  async function onNews() {
    const before = new Set(clusters().map((c) => c.id));
    const news = await loadNews();
    if (news.sample) return;
    const fresh = news.clusters.filter((c) => !before.has(c.id)).length;
    if (window.scrollY < 400 || !fresh) return applyNews(news);
    let pill = document.querySelector(".news-pill");
    if (!pill) {
      pill = document.createElement("button");
      pill.className = "news-pill";
      pill.addEventListener("click", async () => {
        const queued = pill.news;
        pill.disabled = true;
        const latest = await loadNews();
        applyNews(latest.sample ? queued : latest);
        // New stories land at the top, so take the reader there to see them.
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      document.body.appendChild(pill);
    }
    pill.news = news;
    pill.textContent = `${fresh} new ${fresh === 1 ? "story" : "stories"}`;
  }

  async function refreshMarkets() {
    state.markets = await loadMarkets();
    renderTicker();
    if (parseHash()[0] === "markets") rerender();
    else refreshPulse();
  }

  const setCoins = (coins) => {
    state.coins = coins;
    state.coinMap = new Map(coins.map((c) => [c.coin, c]));
  };

  async function startHyperliquid() {
    try {
      setCoins(await hyperliquid.load());
      const rows = await Promise.all(PULSE_COINS.map((coin) => hyperliquid.candles(coin).catch(() => null)));
      PULSE_COINS.forEach((coin, i) => rows[i]?.length && state.candles.set(coin, rows[i]));
      renderTicker();
      rerender();
      hyperliquid.onUpdate((coins) => {
        setCoins(coins);
        scheduleLive();
      });
      // Keeps each coin chart's latest bar moving and adds a bar every 15 minutes.
      const onCandle = (c) => {
        const list = state.candles.get(c.coin);
        if (!list?.length) return;
        const last = list[list.length - 1];
        if (last.t === c.t) Object.assign(last, c);
        else if (c.t > last.t) {
          list.push(c);
          if (list.length > 96) list.shift();
        }
        scheduleLive();
      };
      PULSE_COINS.forEach((coin) => hyperliquid.watchCandles(coin, onCandle));
      hyperliquid.connect();
      // Funding, open interest, volume and the 24 hour reference price change slowly.
      setInterval(() => hyperliquid.load().then((coins) => {
        setCoins(coins);
        const body = document.getElementById("hl-body");
        if (body) body.innerHTML = hlRows();
        renderTicker();
      }).catch(() => {}), 60 * 1000);
    } catch {
      setCoins([]);
    }
  }

  // ---------- desktop app and updates ----------
  function showUpdateToast(u) {
    if (u.status !== "ready" || state.toastFor === u.version) return;
    state.toastFor = u.version;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.innerHTML = `<span>Parallax ${esc(u.version)} is ready to install.</span><button class="filled-btn">Restart now</button><button class="close" aria-label="Dismiss">×</button>`;
    toast.querySelector(".filled-btn").addEventListener("click", () => desktop.installUpdate());
    toast.querySelector(".close").addEventListener("click", () => toast.remove());
    document.body.appendChild(toast);
  }

  async function startDesktop() {
    if (!desktop) return;
    state.desktop = await desktop.info();
    state.update = state.desktop.update;
    showUpdateToast(state.update);
    desktop.onUpdate((u) => {
      state.update = u;
      showUpdateToast(u);
      if (parseHash()[0] === "settings") rerender();
    });
    if (parseHash()[0] === "settings") rerender();
  }

  // ---------- startup ----------
  // The startup screen stays up until the first live news arrives, showing feed progress
  // from the server, then hands over to the page after a two-second minimum.
  const splash = document.getElementById("splash");
  const splashStart = performance.now();
  let splashDone = !profile.splash;
  // Falling light in the logo's blue and red, white-hot at the tips. It starts with the page,
  // before saved settings load, so it is already arriving when the logo slides in.
  let splashLight = window.ParallaxLightfall?.mount(document.getElementById("splash-light"), {
    colors: ["#8ab4f8", "#a8c7fa", "#f28b82", "#ffffff"],
    backgroundColor: "#a8c7fa",
    streakCount: 3,
    backgroundGlow: 0.12,
    glow: 0.8,
    // One pixel per CSS pixel: a quarter of the shading work on a 2x screen, barely visible on soft streaks.
    dpr: 1,
    mouseInteraction: true,
    holdToWarp: true,
    intro: true
  });

  function stopSplashLight() {
    splashLight?.destroy();
    splashLight = null;
  }

  function setSplash(fraction, text) {
    document.getElementById("splash-progress").style.width = `${Math.round(Math.max(0.04, Math.min(1, fraction)) * 100)}%`;
    document.getElementById("splash-status").textContent = text;
  }

  async function watchProgress() {
    while (!splashDone) {
      const p = await loadProgress();
      if (splashDone) return;
      if (p?.phase === "feeds" && p.total) setSplash(0.05 + 0.8 * (p.done / p.total), `Reading ${p.done} of ${p.total} feeds from ${p.sources} outlets`);
      else if (p?.phase === "analyzing") setSplash(0.88, "Comparing perspectives");
      else if (p?.phase === "images") setSplash(0.94, "Finding images");
      await sleep(250);
    }
  }

  function finishSplash() {
    if (splashDone) return;
    splashDone = true;
    setSplash(1, "Ready");
    setTimeout(() => {
      splash.classList.add("done");
      document.body.classList.remove("loading");
      setTimeout(() => {
        splash.classList.add("off");
        stopSplashLight();
      }, 1000);
    }, Math.max(0, 2000 - (performance.now() - splashStart)));
  }

  async function start() {
    // Saved settings from the data folder win over this browser's copy.
    const saved = await loadPrefs();
    if (saved) {
      Object.assign(profile, Prefs.normalize(saved));
      Prefs.save(profile);
    }
    applyPrefs();
    splashDone = !profile.splash;
    if (profile.splash) {
      document.body.classList.add("loading");
      watchProgress();
      setTimeout(finishSplash, 45000);
    } else {
      splash.classList.add("off");
      stopSplashLight();
    }
    if (!location.hash && profile.startPage !== "home" && Prefs.START_PAGES.includes(profile.startPage)) history.replaceState(null, "", `#/${profile.startPage}`);

    updateStatus();
    render();
    refreshNews().finally(finishSplash);
    refreshMarkets().then(() => {
      if (state.markets && !state.markets.sample) openStream({ onQuote, onNews, symbols: state.markets.quotes.map((q) => q.symbol) });
      startHyperliquid();
    });
    loadInfo().then((info) => (state.info = info));
    startDesktop();
    loadFeeds().then((feeds) => {
      state.feeds = feeds;
      if (feeds && parseHash()[0] === "settings") rerender();
    });
    // Live news arrives over the event stream. This slow poll is only a fallback.
    setInterval(refreshNews, 10 * 60 * 1000);
    setInterval(refreshMarkets, 60 * 1000);
  }

  start();
})();
