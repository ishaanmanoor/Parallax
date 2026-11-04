// Outlets with their region, kind and source-level lean on a -2 (left) to +2 (right) scale.
// Lean follows the published AllSides Media Bias Chart where AllSides rates the outlet, and
// otherwise the outlet's Media Bias/Fact Check page (ratedBy: "MBFC"), mapped Left -2,
// Left-Center -1, Least Biased 0, Right-Center 1, Right 2. Both were last checked October 2026.
// Both scales are US centric, so read ratings of non-US outlets loosely. Lean is null when
// neither rates the outlet. Unrated outlets still count as coverage, and get an estimated lean
// from the phrase evidence model in lean-model.js once its validation is good enough.
// Ratings change, so check https://www.allsides.com/media-bias/ratings and
// https://mediabiasfactcheck.com and edit here.
// `beat` tags single beat outlets, so API sections such as crypto or science include them.
// The outlet's own domain, for its logo. Taken from the first feed's host without feed
// subdomains, so only outlets whose feeds live elsewhere (Feedburner, Dow Jones) need a site.
function feedSite(url) {
  return new URL(url).hostname.replace(/^(www|feeds|rss|api|moxie|en)\./, "");
}

const SOURCES = [
  // US, left and lean left
  { id: "npr", name: "NPR", lean: -1, region: "US", feeds: ["https://feeds.npr.org/1001/rss.xml", "https://feeds.npr.org/1003/rss.xml", "https://feeds.npr.org/1004/rss.xml", "https://feeds.npr.org/1014/rss.xml"] },
  { id: "nyt", name: "The New York Times", lean: -1, region: "US", feeds: ["https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml"] },
  { id: "vox", name: "Vox", lean: -2, region: "US", feeds: ["https://www.vox.com/rss/index.xml"] },
  { id: "nbc", name: "NBC News", lean: -1, region: "US", feeds: ["https://feeds.nbcnews.com/nbcnews/public/news"] },
  { id: "cbs", name: "CBS News", lean: -1, region: "US", feeds: ["https://www.cbsnews.com/latest/rss/main"] },
  { id: "abc", name: "ABC News", lean: -1, region: "US", feeds: ["https://abcnews.go.com/abcnews/topstories"] },
  { id: "latimes", name: "Los Angeles Times", lean: -1, region: "US", feeds: ["https://www.latimes.com/world-nation/rss2.0.xml"] },
  { id: "politico", name: "Politico", lean: -1, region: "US", feeds: ["https://rss.politico.com/politics-news.xml"] },
  { id: "axios", name: "Axios", lean: -1, region: "US", feeds: ["https://api.axios.com/feed/"] },
  { id: "businessinsider", name: "Business Insider", lean: -1, region: "US", feeds: ["https://feeds.businessinsider.com/custom/all"] },
  { id: "time", name: "Time", lean: -1, region: "US", feeds: ["https://time.com/feed/"] },
  { id: "motherjones", name: "Mother Jones", lean: -2, region: "US", feeds: ["https://www.motherjones.com/feed/"] },
  { id: "intercept", name: "The Intercept", lean: -2, region: "US", feeds: ["https://theintercept.com/feed/?lang=en"] },
  { id: "slate", name: "Slate", lean: -2, region: "US", feeds: ["https://slate.com/feeds/all.rss"] },
  { id: "thenation", name: "The Nation", lean: -2, region: "US", feeds: ["https://www.thenation.com/feed/?post_type=article"] },
  { id: "newrepublic", name: "The New Republic", lean: -2, region: "US", feeds: ["https://newrepublic.com/rss.xml"] },
  { id: "dailybeast", name: "The Daily Beast", lean: -2, region: "US", feeds: ["https://www.thedailybeast.com/arc/outboundfeeds/rss/articles/"] },
  { id: "salon", name: "Salon", lean: -2, region: "US", feeds: ["https://www.salon.com/feed/"] },
  { id: "democracynow", name: "Democracy Now!", lean: -2, region: "US", feeds: ["https://www.democracynow.org/democracynow.rss"] },
  { id: "mediaite", name: "Mediaite", lean: -1, ratedBy: "MBFC", region: "US", feeds: ["https://www.mediaite.com/feed/"] },
  { id: "propublica", name: "ProPublica", lean: -1, ratedBy: "MBFC", region: "US", feeds: ["https://www.propublica.org/feeds/propublica/main"] },

  // US, center
  { id: "thehill", name: "The Hill", lean: 0, region: "US", feeds: ["https://thehill.com/feed/"] },
  { id: "csm", name: "Christian Science Monitor", lean: 0, region: "US", feeds: ["https://rss.csmonitor.com/feeds/all"] },
  { id: "newsweek", name: "Newsweek", lean: 0, region: "US", feeds: ["https://www.newsweek.com/rss"] },
  { id: "reason", name: "Reason", lean: 0, region: "US", feeds: ["https://reason.com/feed/"] },
  { id: "rollcall", name: "Roll Call", lean: 0, region: "US", feeds: ["https://rollcall.com/feed/"] },
  { id: "newsnation", name: "NewsNation", lean: 0, region: "US", feeds: ["https://www.newsnationnow.com/politics/feed/", "https://www.newsnationnow.com/feed/"] },

  // US, lean right and right
  { id: "fox", name: "Fox News", lean: 2, region: "US", feeds: ["https://moxie.foxnews.com/google-publisher/latest.xml", "https://moxie.foxnews.com/google-publisher/politics.xml"] },
  { id: "nypost", name: "New York Post", lean: 2, region: "US", feeds: ["https://nypost.com/feed/"] },
  { id: "examiner", name: "Washington Examiner", lean: 1, region: "US", feeds: ["https://www.washingtonexaminer.com/feed"] },
  { id: "nationalreview", name: "National Review", lean: 1, region: "US", feeds: ["https://www.nationalreview.com/feed/"] },
  { id: "breitbart", name: "Breitbart", site: "breitbart.com", lean: 2, region: "US", feeds: ["https://feeds.feedburner.com/breitbart"] },
  { id: "newsmax", name: "Newsmax", lean: 2, region: "US", feeds: ["https://www.newsmax.com/rss/Newsfront/16/"] },
  // Not on the current AllSides chart, so rated from Media Bias/Fact Check.
  { id: "dailycaller", name: "Daily Caller", lean: 2, ratedBy: "MBFC", region: "US", feeds: ["https://dailycaller.com/feed/"] },
  { id: "federalist", name: "The Federalist", lean: 2, ratedBy: "MBFC", region: "US", feeds: ["https://thefederalist.com/feed/"] },
  { id: "washtimes", name: "The Washington Times", lean: 1, ratedBy: "MBFC", region: "US", feeds: ["https://www.washingtontimes.com/rss/headlines/news/"] },
  { id: "dailywire", name: "The Daily Wire", lean: 2, ratedBy: "MBFC", region: "US", feeds: ["https://www.dailywire.com/feeds/rss.xml"] },
  { id: "dispatch", name: "The Dispatch", lean: 1, ratedBy: "MBFC", region: "US", feeds: ["https://thedispatch.com/feed/"] },
  { id: "freepress", name: "The Free Press", lean: 1, ratedBy: "MBFC", region: "US", feeds: ["https://www.thefp.com/feed"] },
  { id: "realclearpolitics", name: "RealClearPolitics", lean: 1, region: "US", feeds: ["https://www.realclearpolitics.com/index.xml"] },
  { id: "theblaze", name: "TheBlaze", lean: 2, region: "US", feeds: ["https://www.theblaze.com/feeds/feed.rss"] },
  { id: "freebeacon", name: "Washington Free Beacon", lean: 2, ratedBy: "MBFC", region: "US", feeds: ["https://freebeacon.com/feed/"] },
  { id: "amspectator", name: "The American Spectator", lean: 2, ratedBy: "MBFC", region: "US", feeds: ["https://spectator.org/feed/"] },
  { id: "amconservative", name: "The American Conservative", lean: 1, ratedBy: "MBFC", region: "US", feeds: ["https://www.theamericanconservative.com/feed/"] },
  { id: "deseret", name: "Deseret News", lean: 1, ratedBy: "MBFC", region: "US", feeds: ["https://www.deseret.com/arc/outboundfeeds/rss/"] },
  { id: "atlantic", name: "The Atlantic", lean: -1, ratedBy: "MBFC", region: "US", feeds: ["https://www.theatlantic.com/feed/all/"] },
  { id: "pbs", name: "PBS News", lean: -1, ratedBy: "MBFC", region: "US", feeds: ["https://www.pbs.org/newshour/feeds/rss/headlines", "https://www.pbs.org/newshour/feeds/rss/politics"] },
  { id: "semafor", name: "Semafor", lean: 0, ratedBy: "MBFC", region: "US", feeds: ["https://www.semafor.com/rss.xml"] },

  // International broadcasters and wires
  {
    id: "bbc",
    name: "BBC News",
    lean: 0,
    region: "UK",
    site: "bbc.com",
    feeds: ["https://feeds.bbci.co.uk/news/world/rss.xml", "https://feeds.bbci.co.uk/news/uk/rss.xml", "https://feeds.bbci.co.uk/news/business/rss.xml", "https://feeds.bbci.co.uk/news/technology/rss.xml"]
  },
  { id: "aljazeera", name: "Al Jazeera", lean: -1, region: "Middle East", feeds: ["https://www.aljazeera.com/xml/rss/all.xml"] },
  { id: "dw", name: "DW", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://rss.dw.com/rdf/rss-en-top"] },
  { id: "france24", name: "France 24", lean: 0, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.france24.com/en/rss"] },
  { id: "euronews", name: "Euronews", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.euronews.com/rss"] },
  { id: "rfi", name: "RFI", lean: 0, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.rfi.fr/en/international/rss"] },
  { id: "sky", name: "Sky News", lean: 0, ratedBy: "MBFC", region: "UK", feeds: ["https://feeds.skynews.com/feeds/rss/world.xml"] },
  { id: "upi", name: "UPI", lean: 0, ratedBy: "MBFC", region: "US", feeds: ["https://rss.upi.com/news/tn_int.rss"] },

  // UK and Europe
  { id: "guardian", name: "The Guardian", lean: -1, ratedBy: "MBFC", region: "UK", feeds: ["https://www.theguardian.com/world/rss", "https://www.theguardian.com/us-news/rss", "https://www.theguardian.com/politics/rss", "https://www.theguardian.com/uk-news/rss"] },
  { id: "independent", name: "The Independent", lean: -1, ratedBy: "MBFC", region: "UK", feeds: ["https://www.independent.co.uk/news/world/rss"] },
  { id: "dailymail", name: "Daily Mail", lean: 1, region: "UK", feeds: ["https://www.dailymail.co.uk/news/index.rss"] },
  { id: "telegraph", name: "The Telegraph", lean: 2, ratedBy: "MBFC", region: "UK", feeds: ["https://www.telegraph.co.uk/rss.xml"] },
  { id: "ft", name: "Financial Times", lean: 0, ratedBy: "MBFC", region: "UK", feeds: ["https://www.ft.com/world?format=rss"] },
  { id: "lemonde", name: "Le Monde", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.lemonde.fr/en/international/rss_full.xml", "https://www.lemonde.fr/en/europe/rss_full.xml", "https://www.lemonde.fr/en/economy/rss_full.xml", "https://www.lemonde.fr/en/climate-change/rss_full.xml"] },
  { id: "irishtimes", name: "The Irish Times", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.irishtimes.com/arc/outboundfeeds/feed-world/?outputType=xml"] },
  { id: "kyivindependent", name: "The Kyiv Independent", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://kyivindependent.com/news-archive/rss/"] },
  { id: "euobserver", name: "EUobserver", lean: null, region: "Europe", feeds: ["https://euobserver.com/feed/"] },
  { id: "politicoeu", name: "Politico Europe", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://www.politico.eu/feed/"] },
  { id: "euractiv", name: "Euractiv", lean: null, region: "Europe", feeds: ["https://www.euractiv.com/feed/"] },
  { id: "meduza", name: "Meduza", lean: null, region: "Europe", feeds: ["https://meduza.io/rss/en/all"] },
  { id: "balkaninsight", name: "Balkan Insight", lean: -1, ratedBy: "MBFC", region: "Europe", feeds: ["https://balkaninsight.com/feed/"] },

  // Canada
  { id: "cbc", name: "CBC News", lean: -1, ratedBy: "MBFC", region: "Canada", feeds: ["https://www.cbc.ca/webfeed/rss/rss-world", "https://www.cbc.ca/webfeed/rss/rss-topstories"] },
  { id: "globeandmail", name: "The Globe and Mail", lean: 1, ratedBy: "MBFC", region: "Canada", feeds: ["https://www.theglobeandmail.com/arc/outboundfeeds/rss/category/world/"] },
  { id: "globalnews", name: "Global News", lean: -1, ratedBy: "MBFC", region: "Canada", feeds: ["https://globalnews.ca/world/feed/"] },
  { id: "nationalpost", name: "National Post", lean: 1, ratedBy: "MBFC", region: "Canada", feeds: ["https://nationalpost.com/category/news/world/feed.xml"] },

  // Asia-Pacific
  { id: "scmp", name: "South China Morning Post", lean: -1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.scmp.com/rss/91/feed/"] },
  { id: "smh", name: "The Sydney Morning Herald", lean: -1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.smh.com.au/rss/world.xml"] },
  { id: "sbs", name: "SBS News", lean: -1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.sbs.com.au/news/topic/world/feed"] },
  { id: "asiatimes", name: "Asia Times", lean: 0, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://asiatimes.com/category/world/feed/"] },
  { id: "japantimes", name: "The Japan Times", lean: 0, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.japantimes.co.jp/feed/"] },
  { id: "straitstimes", name: "The Straits Times", lean: null, region: "Asia-Pacific", feeds: ["https://www.straitstimes.com/news/world/rss.xml"] },
  { id: "yonhap", name: "Yonhap", lean: 1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://en.yna.co.kr/RSS/news.xml"] },
  { id: "abcau", name: "ABC News (Australia)", lean: -1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.abc.net.au/news/feed/2942460/rss.xml"] },
  { id: "cna", name: "CNA", site: "channelnewsasia.com", lean: null, region: "Asia-Pacific", feeds: ["https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml"] },
  { id: "diplomat", name: "The Diplomat", lean: 0, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://thediplomat.com/feed/"] },
  { id: "rappler", name: "Rappler", lean: -1, ratedBy: "MBFC", region: "Asia-Pacific", feeds: ["https://www.rappler.com/feed/"] },
  { id: "koreaherald", name: "The Korea Herald", lean: null, region: "Asia-Pacific", feeds: ["https://www.koreaherald.com/rss/newsAll"] },

  // South Asia
  { id: "timesofindia", name: "The Times of India", lean: 1, ratedBy: "MBFC", region: "South Asia", feeds: ["https://timesofindia.indiatimes.com/rssfeedstopstories.cms"] },
  { id: "thehindu", name: "The Hindu", lean: -1, ratedBy: "MBFC", region: "South Asia", feeds: ["https://www.thehindu.com/news/international/feeder/default.rss"] },
  { id: "hindustantimes", name: "Hindustan Times", lean: null, region: "South Asia", feeds: ["https://www.hindustantimes.com/feeds/rss/world-news/rssfeed.xml"] },
  { id: "dawn", name: "Dawn", lean: null, region: "South Asia", feeds: ["https://www.dawn.com/feeds/home"] },
  { id: "ndtv", name: "NDTV", site: "ndtv.com", lean: 1, ratedBy: "MBFC", region: "South Asia", feeds: ["https://feeds.feedburner.com/ndtvnews-world-news"] },

  // Middle East
  { id: "timesofisrael", name: "The Times of Israel", lean: -1, ratedBy: "MBFC", region: "Middle East", feeds: ["https://www.timesofisrael.com/feed/"] },
  { id: "jpost", name: "The Jerusalem Post", lean: 1, ratedBy: "MBFC", region: "Middle East", feeds: ["https://www.jpost.com/rss/rssfeedsfrontpage.aspx"] },
  { id: "middleeasteye", name: "Middle East Eye", lean: -1, ratedBy: "MBFC", region: "Middle East", feeds: ["https://www.middleeasteye.net/rss"] },
  { id: "arabnews", name: "Arab News", lean: 1, ratedBy: "MBFC", region: "Middle East", feeds: ["https://www.arabnews.com/rss.xml"] },

  // Africa and Latin America
  { id: "africanews", name: "Africanews", lean: null, region: "Africa", feeds: ["https://www.africanews.com/feed/rss"] },
  { id: "dailymaverick", name: "Daily Maverick", lean: -1, ratedBy: "MBFC", region: "Africa", feeds: ["https://www.dailymaverick.co.za/dmrss/"] },
  { id: "mercopress", name: "MercoPress", lean: -1, ratedBy: "MBFC", region: "Latin America", feeds: ["https://en.mercopress.com/rss/"] },
  { id: "batimes", name: "Buenos Aires Times", lean: 1, ratedBy: "MBFC", region: "Latin America", feeds: ["https://www.batimes.com.ar/feed"] },
  { id: "mexiconews", name: "Mexico News Daily", lean: null, region: "Latin America", feeds: ["https://mexiconewsdaily.com/feed/"] },

  // Technology, science, health, sports and entertainment. A left-right lean means little for these
  // beats, so they show as nonpolitical rather than unrated and never get an estimate.
  { id: "verge", nonpolitical: true, beat: "tech", name: "The Verge", lean: null, region: "US", feeds: ["https://www.theverge.com/rss/index.xml"] },
  { id: "arstechnica", nonpolitical: true, beat: "tech", name: "Ars Technica", lean: null, region: "US", feeds: ["https://feeds.arstechnica.com/arstechnica/index"] },
  { id: "techcrunch", nonpolitical: true, beat: "tech", name: "TechCrunch", lean: null, region: "US", feeds: ["https://techcrunch.com/feed/"] },
  { id: "statnews", nonpolitical: true, beat: "health", name: "STAT", lean: null, region: "US", feeds: ["https://www.statnews.com/feed/"] },
  { id: "espn", nonpolitical: true, beat: "sports", name: "ESPN", lean: null, region: "US", feeds: ["https://www.espn.com/espn/rss/news"] },
  { id: "bbcsport", nonpolitical: true, beat: "sports", name: "BBC Sport", site: "bbc.com", lean: null, region: "UK", feeds: ["https://feeds.bbci.co.uk/sport/rss.xml"] },
  { id: "variety", nonpolitical: true, beat: "culture", name: "Variety", lean: null, region: "US", feeds: ["https://variety.com/feed/"] },
  { id: "wired", nonpolitical: true, beat: "tech", name: "Wired", lean: null, region: "US", feeds: ["https://www.wired.com/feed/rss"] },
  { id: "engadget", nonpolitical: true, beat: "tech", name: "Engadget", lean: null, region: "US", feeds: ["https://www.engadget.com/rss.xml"] },
  { id: "zdnet", nonpolitical: true, beat: "tech", name: "ZDNET", lean: null, region: "US", feeds: ["https://www.zdnet.com/news/rss.xml"] },
  { id: "techreview", nonpolitical: true, beat: "tech", name: "MIT Technology Review", lean: null, region: "US", feeds: ["https://www.technologyreview.com/feed/"] },
  { id: "theregister", nonpolitical: true, beat: "tech", name: "The Register", lean: null, region: "UK", feeds: ["https://www.theregister.com/headlines.atom"] },
  { id: "sciencedaily", nonpolitical: true, beat: "science", name: "ScienceDaily", lean: null, region: "US", feeds: ["https://www.sciencedaily.com/rss/top/science.xml"] },
  { id: "nature", nonpolitical: true, beat: "science", name: "Nature", lean: null, region: "UK", feeds: ["https://www.nature.com/nature.rss"] },
  { id: "space", nonpolitical: true, beat: "science", name: "Space.com", lean: null, region: "US", feeds: ["https://www.space.com/feeds/all"] },
  { id: "nasa", nonpolitical: true, beat: "science", name: "NASA", lean: null, region: "US", feeds: ["https://www.nasa.gov/news-release/feed/"] },
  { id: "kffhealthnews", nonpolitical: true, beat: "health", name: "KFF Health News", lean: null, region: "US", feeds: ["https://kffhealthnews.org/feed/"] },
  { id: "cbssports", nonpolitical: true, beat: "sports", name: "CBS Sports", lean: null, region: "US", feeds: ["https://www.cbssports.com/rss/headlines/"] },
  { id: "yahoosports", nonpolitical: true, beat: "sports", name: "Yahoo Sports", site: "sports.yahoo.com", lean: null, region: "US", feeds: ["https://sports.yahoo.com/rss/"] },
  { id: "hollywoodreporter", nonpolitical: true, beat: "culture", name: "The Hollywood Reporter", lean: null, region: "US", feeds: ["https://www.hollywoodreporter.com/feed/"] },
  { id: "deadline", nonpolitical: true, beat: "culture", name: "Deadline", lean: null, region: "US", feeds: ["https://deadline.com/feed/"] },
  { id: "rollingstone", nonpolitical: true, beat: "culture", name: "Rolling Stone", lean: null, region: "US", feeds: ["https://www.rollingstone.com/feed/"] },
  
  // Climate desks cover policy, so they stay political and unrated rather than nonpolitical.
  { id: "insideclimate", beat: "climate", name: "Inside Climate News", lean: null, region: "US", feeds: ["https://insideclimatenews.org/feed/"] },
  { id: "grist", beat: "climate", name: "Grist", lean: null, region: "US", feeds: ["https://grist.org/feed/"] },
  { id: "carbonbrief", beat: "climate", name: "Carbon Brief", lean: null, region: "UK", feeds: ["https://www.carbonbrief.org/feed/"] },

  // Market news
  { id: "marketwatch", name: "MarketWatch", site: "marketwatch.com", lean: 0, region: "US", kind: "markets", feeds: ["https://feeds.content.dowjones.io/public/rss/mw_topstories"] },
  { id: "wsj", name: "The Wall Street Journal", site: "wsj.com", lean: 1, ratedBy: "MBFC", region: "US", kind: "markets", feeds: ["https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", "https://feeds.content.dowjones.io/public/rss/RSSWorldNews"] },
  { id: "bloomberg", name: "Bloomberg", lean: 0, region: "US", kind: "markets", feeds: ["https://feeds.bloomberg.com/markets/news.rss"] },
  { id: "cnbc", name: "CNBC", lean: -1, region: "US", kind: "markets", feeds: ["https://www.cnbc.com/id/20409666/device/rss/rss.html", "https://www.cnbc.com/id/100727362/device/rss/rss.html", "https://www.cnbc.com/id/10001147/device/rss/rss.html"] },
  { id: "fortune", name: "Fortune", lean: 1, ratedBy: "MBFC", region: "US", kind: "markets", feeds: ["https://fortune.com/feed/"] },
  { id: "forbes", name: "Forbes", lean: 0, region: "US", kind: "markets", feeds: ["https://www.forbes.com/business/feed/"] },
  { id: "foxbusiness", name: "Fox Business", lean: 1, ratedBy: "MBFC", region: "US", kind: "markets", feeds: ["https://moxie.foxbusiness.com/google-publisher/latest.xml"] },
  { id: "economist", name: "The Economist", lean: -1, region: "UK", kind: "markets", feeds: ["https://www.economist.com/finance-and-economics/rss.xml", "https://www.economist.com/business/rss.xml"] },
  { id: "fastcompany", name: "Fast Company", lean: -1, ratedBy: "MBFC", region: "US", kind: "markets", feeds: ["https://www.fastcompany.com/latest/rss"] },
  { id: "quartz", name: "Quartz", lean: -1, ratedBy: "MBFC", region: "US", kind: "markets", feeds: ["https://qz.com/rss"] },
  { id: "seekingalpha", nonpolitical: true, name: "Seeking Alpha", lean: null, region: "US", kind: "markets", feeds: ["https://seekingalpha.com/market_currents.xml"] },
  { id: "investing", nonpolitical: true, name: "Investing.com", lean: null, region: "US", kind: "markets", feeds: ["https://www.investing.com/rss/news_25.rss"] },
  { id: "coindesk", nonpolitical: true, beat: "crypto", name: "CoinDesk", lean: null, region: "US", kind: "markets", feeds: ["https://www.coindesk.com/arc/outboundfeeds/rss/"] },
  { id: "cointelegraph", nonpolitical: true, beat: "crypto", name: "Cointelegraph", lean: null, region: "US", kind: "markets", feeds: ["https://cointelegraph.com/rss"] },
  { id: "decrypt", nonpolitical: true, beat: "crypto", name: "Decrypt", lean: null, region: "US", kind: "markets", feeds: ["https://decrypt.co/feed"] },
  { id: "theblock", nonpolitical: true, beat: "crypto", name: "The Block", lean: null, region: "US", kind: "markets", feeds: ["https://www.theblock.co/rss.xml"] },
  { id: "bitcoinmagazine", nonpolitical: true, beat: "crypto", name: "Bitcoin Magazine", lean: null, region: "US", kind: "markets", feeds: ["https://bitcoinmagazine.com/feed"] },
  { id: "cryptoslate", nonpolitical: true, beat: "crypto", name: "CryptoSlate", lean: null, region: "US", kind: "markets", feeds: ["https://cryptoslate.com/feed/"] },
  { id: "cryptonews", nonpolitical: true, beat: "crypto", name: "crypto.news", site: "crypto.news", lean: null, region: "US", kind: "markets", feeds: ["https://crypto.news/feed/"] },
  { id: "defiant", nonpolitical: true, beat: "crypto", name: "The Defiant", site: "thedefiant.io", lean: null, region: "US", kind: "markets", feeds: ["https://thedefiant.io/api/feed"] }
].map((s) => ({ kind: "news", ...s, site: s.site || feedSite(s.feeds[0]) }));

const LEAN_LABELS = { "-2": "Left", "-1": "Lean left", "0": "Center", "1": "Lean right", "2": "Right" };
const leanLabelFor = (lean) => (lean == null ? "Unrated" : LEAN_LABELS[lean]);

const REGIONS = ["US", "UK", "Europe", "Canada", "Asia-Pacific", "South Asia", "Middle East", "Africa", "Latin America"];

module.exports = { SOURCES, LEAN_LABELS, leanLabelFor, REGIONS };
