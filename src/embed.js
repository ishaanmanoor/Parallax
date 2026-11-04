// Parallax headline widget for any website:
//
//   <script src="https://parallax.ishman.workers.dev/embed.js" data-section="crypto" data-limit="8" async></script>
//
// Options, all optional, as data- attributes on the script tag: section, limit (1 to 50),
// lean, region, source, tone, since, q, theme (dark, light or auto), title, target (a CSS
// selector to render into instead of right after the script) and base (another Parallax
// server). It renders in a shadow root, so the host page's styles and the widget's never mix,
// and refreshes every 5 minutes.
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) return;
  var d = script.dataset;
  var base = (d.base || new URL(script.src).origin).replace(/\/+$/, "");
  var params = new URLSearchParams();
  ["section", "lean", "region", "source", "tone", "since", "q"].forEach(function (k) {
    if (d[k]) params.set(k, d[k]);
  });
  params.set("limit", String(Math.min(50, Math.max(1, Number(d.limit) || 8))));

  var host = document.createElement("div");
  host.className = "parallax-embed";
  var target = d.target && document.querySelector(d.target);
  if (target) target.appendChild(host);
  else script.parentNode.insertBefore(host, script.nextSibling);
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

  var theme = d.theme === "light" || d.theme === "dark" ? d.theme : "auto";
  var css =
    ":host{display:block}" +
    ".w{--bg:#141517;--fg:#e3e3e3;--dim:#9aa0a6;--line:#2a2b2e;--l:#8ab4f8;--r:#f28b82;--c:#c4c7c5;font:14px/1.45 Roboto,system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:14px;padding:12px 14px;max-width:100%;box-sizing:border-box}" +
    ".light{--bg:#fff;--fg:#1f1f1f;--dim:#5f6368;--line:#dadce0;--l:#1a73e8;--r:#d93025;--c:#5f6368}" +
    "@media (prefers-color-scheme:light){.auto{--bg:#fff;--fg:#1f1f1f;--dim:#5f6368;--line:#dadce0;--l:#1a73e8;--r:#d93025;--c:#5f6368}}" +
    "h2{font-size:13px;font-weight:500;margin:0 0 6px;color:var(--dim);text-transform:uppercase;letter-spacing:.04em}" +
    "ul{list-style:none;margin:0;padding:0}li{padding:8px 0;border-top:1px solid var(--line)}li:first-child{border-top:0}" +
    "a{color:var(--fg);text-decoration:none}a:hover{text-decoration:underline}" +
    ".m{font-size:12px;color:var(--dim);margin-top:2px}.left{color:var(--l)}.right{color:var(--r)}.center{color:var(--c)}" +
    ".f{font-size:11px;color:var(--dim);margin-top:8px}.f a{color:var(--dim)}";

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function safeLink(href) {
    try {
      var u = new URL(href);
      return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
    } catch (e) {
      return null;
    }
  }
  function ago(iso) {
    var m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
  }

  function render(data, error) {
    root.textContent = "";
    var style = el("style");
    style.textContent = css;
    root.appendChild(style);
    var box = el("div", "w " + theme);
    box.appendChild(el("h2", null, d.title || "Parallax · " + (data && data.section ? data.section : "news")));
    if (error) box.appendChild(el("div", "m", "News is not available right now."));
    var list = el("ul");
    ((data && data.articles) || []).forEach(function (a) {
      var href = safeLink(a.link);
      var li = el("li");
      var link = el(href ? "a" : "span", null, a.title);
      if (href) {
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      li.appendChild(link);
      var meta = el("div", "m");
      meta.appendChild(document.createTextNode(a.source.name + " · "));
      meta.appendChild(el("span", a.lean, a.leanLabel));
      if (a.published) meta.appendChild(document.createTextNode(" · " + ago(a.published)));
      li.appendChild(meta);
      list.appendChild(li);
    });
    box.appendChild(list);
    var foot = el("div", "f");
    var credit = el("a", null, "News by Parallax");
    credit.href = base + "/";
    credit.target = "_blank";
    credit.rel = "noopener";
    foot.appendChild(credit);
    box.appendChild(foot);
    root.appendChild(box);
  }

  function load() {
    fetch(base + "/api/v1/news?" + params.toString())
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        render(data);
      })
      .catch(function () {
        render(null, true);
      });
  }
  load();
  setInterval(load, 5 * 60 * 1000);
})();
