// ============================================================
// summary.js -- the "everything at a glance" collector.
// ============================================================
// Runs once a day (wrangler.jsonc "triggers"), and on demand from
// "Set Up Dashboard.command" (POST /api/feed/refresh with FEED_TOKEN).
// Gathers each source on its own, so one broken source never blanks the
// rest, and saves the result in ANALYTICS_KV as "summary:latest", which
// analytics.html reads through /api/stats?summary=1 (behind the same
// Cloudflare Access login as /api/stats).
//
// Sources, and the Worker secrets each needs (set by the .command, never
// in this repo; `wrangler secret put` keeps them across deploys):
//   sites    this site's own counts (ANALYTICS_KV) + notyetcb.com's
//            through its /api/feed                         FEED_TOKEN
//   apps     public App Store ratings and versions         (none)
//   chrome   public Chrome Web Store users and rating      (none)
//   search   Google Search Console, both sites            GOOGLE_SA_JSON
//   listing  Chrome listing visitors (Google Analytics)   GOOGLE_SA_JSON,
//                                                          GA4_PROPERTY_ID
//   sales    App Store Connect daily sales reports        ASC_ISSUER_ID,
//            (downloads, in-app purchases, proceeds)       ASC_KEY_ID,
//                                                          ASC_PRIVATE_KEY,
//                                                          ASC_VENDOR_NUMBER
// Only the business's own numbers are read. Nothing about site visitors
// or app users goes anywhere.
// ============================================================

export const APPS = [
  { name: "AvClock", id: "6780675251" },
  { name: "AvGrav", id: "6804878148" },
  { name: "Not Yet", id: "6809032127" },
  { name: "Shotstand", id: "6819417224" }
];
const CHROME_ID = "khnmgmcadldcnaaanmiegakemljjhfnf";
const SITES = [
  { name: "avclockapp.com", own: true, gsc: ["sc-domain:avclockapp.com", "https://avclockapp.com/"] },
  { name: "notyetcb.com", feed: "https://notyetcb.com/api/feed", gsc: ["sc-domain:notyetcb.com", "https://notyetcb.com/"] }
];
const DAY = 86400000;

// ---------- helpers ----------

export function ymd(date) {
  return new Date(date).toISOString().slice(0, 10);
}
function daysAgo(n, from = Date.now()) {
  return ymd(from - n * DAY);
}
async function safe(fn) {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
  }
}
function b64url(bytes) {
  let s = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlJSON(obj) {
  return b64url(new TextEncoder().encode(JSON.stringify(obj)));
}
function pemToDer(pem) {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
async function signJWT(header, payload, pem, algo) {
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(pem), algo.import, false, ["sign"]);
  const input = b64urlJSON(header) + "." + b64urlJSON(payload);
  const sig = await crypto.subtle.sign(algo.sign, key, new TextEncoder().encode(input));
  return input + "." + b64url(sig);
}
function weekPair(cur, prev) {
  return { week: cur, lastWeek: prev };
}

// ---------- sites (own counts) ----------

// Sums the all-time counters by kind. Daily snapshots of these sums
// give "this week" as the difference between today's and 7 days ago.
export function siteTotalsFromRows(rows) {
  const t = { views: 0, appStoreClicks: 0, chromeClicks: 0, payhipClicks: 0, otherClicks: 0 };
  for (const r of rows) {
    const c = r.c || 0;
    if (r.ty === "view") t.views += c;
    else if (r.ty === "outbound") {
      const d = (r.d || "").toLowerCase();
      if (d.includes("apps.apple.com")) t.appStoreClicks += c;
      else if (d.includes("chromewebstore")) t.chromeClicks += c;
      else if (d.includes("payhip")) t.payhipClicks += c;
      else t.otherClicks += c;
    }
  }
  return t;
}

export async function ownRows(kv) {
  const rows = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: "total:", cursor });
    for (const k of page.keys) if (k.metadata) rows.push(k.metadata);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return rows;
}

async function collectSites(env, today) {
  const kv = env.ANALYTICS_KV;
  const totals = {};
  for (const site of SITES) {
    if (site.own) {
      totals[site.name] = siteTotalsFromRows(await ownRows(kv));
    } else if (env.FEED_TOKEN) {
      const r = await fetch(site.feed, { headers: { authorization: "Bearer " + env.FEED_TOKEN } });
      if (!r.ok) throw new Error(`${site.name} feed: HTTP ${r.status}`);
      totals[site.name] = siteTotalsFromRows((await r.json()).rows || []);
    }
  }
  await kv.put("sitedaily:" + today, JSON.stringify(totals), { expirationTtl: 120 * 86400 });
  const ago7 = await kv.get("sitedaily:" + daysAgo(7, Date.parse(today)), "json");
  const ago14 = await kv.get("sitedaily:" + daysAgo(14, Date.parse(today)), "json");
  const out = {};
  for (const name of Object.keys(totals)) {
    const now = totals[name], a7 = ago7 && ago7[name], a14 = ago14 && ago14[name];
    out[name] = { allTime: now };
    for (const k of Object.keys(now)) {
      out[name][k] = weekPair(a7 ? now[k] - a7[k] : null, a7 && a14 ? a7[k] - a14[k] : null);
    }
  }
  if (!env.FEED_TOKEN) out.note = "notyetcb.com isn't connected yet (FEED_TOKEN).";
  return out;
}

// ---------- public App Store and Chrome Web Store ----------

// Apple's lookup sometimes answers a Worker with an empty body (seen
// 2026-12-10: "Unexpected end of JSON input" blanked every app). Each app
// is tried twice and reported on its own, so one bad answer only marks
// that app as unavailable for the day.
async function lookupApp(id) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`https://itunes.apple.com/lookup?id=${id}&country=us`, {
        headers: { accept: "application/json", "user-agent": "avclockapp.com dashboard" }
      });
      const text = await r.text();
      if (r.ok && text.trim()) return JSON.parse(text);
    } catch (e) {
      // try again once, then give up for this app
    }
    await new Promise((done) => setTimeout(done, 1500));
  }
  return null;
}

async function collectApps() {
  const out = {};
  for (const app of APPS) {
    const j = await lookupApp(app.id);
    if (!j) {
      out[app.name] = { unavailable: true };
      continue;
    }
    const x = (j.results || [])[0];
    out[app.name] = x
      ? { version: x.version, ratings: x.userRatingCount || 0, stars: x.averageUserRating || null, price: x.formattedPrice || null, released: x.currentVersionReleaseDate || null }
      : { missing: true };
  }
  return out;
}

export function parseChromeListing(html) {
  const num = (re) => {
    const m = html.match(re);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  return {
    users: num(/([\d,]+)\s+users?\b/i),
    stars: num(/([\d.]+)\s+out of 5/i),
    ratings: num(/([\d,]+)\s+ratings?\b/i),
    version: (html.match(/Version<\/div><div[^>]*>([^<]+)/) || [])[1] || null
  };
}

async function collectChrome() {
  const r = await fetch(`https://chromewebstore.google.com/detail/${CHROME_ID}`, {
    headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36", "accept-language": "en-US" }
  });
  if (!r.ok) throw new Error("Chrome Web Store page: HTTP " + r.status);
  return parseChromeListing(await r.text());
}

// ---------- Google (Search Console and Analytics) ----------

async function googleToken(env) {
  const sa = JSON.parse(env.GOOGLE_SA_JSON);
  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJWT(
    { alg: "RS256", typ: "JWT" },
    {
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3000
    },
    sa.private_key,
    { import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, sign: { name: "RSASSA-PKCS1-v1_5" } }
  );
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Google sign-in failed: " + (j.error_description || j.error || r.status));
  return { token: j.access_token, email: sa.client_email };
}

async function gscQuery(token, site, body) {
  const r = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

async function collectSearch(google) {
  // Search Console data runs about 3 days behind.
  const end = daysAgo(3), start = daysAgo(9), pEnd = daysAgo(10), pStart = daysAgo(16);
  const out = { range: `${start} to ${end}` };
  for (const site of SITES) {
    let done = false, lastErr = null;
    for (const prop of site.gsc) {
      try {
        const cur = await gscQuery(google.token, prop, { startDate: start, endDate: end });
        const prev = await gscQuery(google.token, prop, { startDate: pStart, endDate: pEnd });
        const queries = await gscQuery(google.token, prop, { startDate: start, endDate: end, dimensions: ["query"], rowLimit: 8 });
        const pages = await gscQuery(google.token, prop, { startDate: start, endDate: end, dimensions: ["page"], rowLimit: 8 });
        const sum = (j) => (j.rows && j.rows[0]) || { clicks: 0, impressions: 0, ctr: 0, position: null };
        const c = sum(cur), p = sum(prev);
        out[site.name] = {
          property: prop,
          clicks: weekPair(c.clicks, p.clicks),
          impressions: weekPair(c.impressions, p.impressions),
          position: weekPair(c.position ? Math.round(c.position * 10) / 10 : null, p.position ? Math.round(p.position * 10) / 10 : null),
          topSearches: (queries.rows || []).map((r) => ({ q: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: Math.round(r.position * 10) / 10 })),
          topPages: (pages.rows || []).map((r) => ({ page: r.keys[0].replace(/^https?:\/\/[^/]+/, "") || "/", clicks: r.clicks, impressions: r.impressions }))
        };
        done = true;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!done) out[site.name] = { error: `Search Console said ${lastErr && lastErr.message}. Add ${google.email} as a user on this property (Settings > Users and permissions).` };
  }
  return out;
}

async function collectListing(env, google) {
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${env.GA4_PROPERTY_ID}:runReport`, {
    method: "POST",
    headers: { authorization: "Bearer " + google.token, "content-type": "application/json" },
    body: JSON.stringify({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }, { startDate: "14daysAgo", endDate: "8daysAgo" }],
      metrics: [{ name: "activeUsers" }, { name: "newUsers" }, { name: "screenPageViews" }]
    })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Google Analytics said HTTP ${r.status}. Add ${google.email} as a Viewer on the Chrome listing's Analytics property.`);
  const byRange = {};
  for (const row of j.rows || []) {
    const range = (row.dimensionValues || []).map((d) => d.value).find((v) => /^date_range_/.test(v)) || "date_range_0";
    byRange[range] = row.metricValues.map((m) => Number(m.value));
  }
  const cur = byRange.date_range_0 || [0, 0, 0], prev = byRange.date_range_1 || [0, 0, 0];
  return { visitors: weekPair(cur[0], prev[0]), newVisitors: weekPair(cur[1], prev[1]), pageViews: weekPair(cur[2], prev[2]) };
}

// ---------- App Store Connect sales ----------

const DOWNLOAD_TYPES = new Set(["1", "1F", "1T", "F1", "1E", "1EP", "1EU"]);
export function isIAP(type) {
  return /^IA/.test(type) || type === "FI1";
}

export function parseSalesTSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const head = lines[0].split("\t");
  return lines.slice(1).map((l) => {
    const cells = l.split("\t");
    const o = {};
    head.forEach((h, i) => (o[h.trim()] = (cells[i] || "").trim()));
    return o;
  });
}

// One day's rows -> per app: first downloads, in-app purchases, and
// proceeds by currency. In-app purchases are matched to their app by
// the parent's SKU.
export function summarizeSales(rows) {
  const skuToName = {}, idToName = {};
  for (const r of rows) {
    if (!isIAP(r["Product Type Identifier"])) {
      skuToName[r.SKU] = r.Title;
      idToName[r["Apple Identifier"]] = r.Title;
    }
  }
  const apps = {};
  for (const r of rows) {
    const type = r["Product Type Identifier"];
    const units = Number(r.Units) || 0;
    const iap = isIAP(type);
    const name = iap ? skuToName[r["Parent Identifier"]] || r["Parent Identifier"] || r.Title : idToName[r["Apple Identifier"]] || r.Title;
    const a = (apps[name] = apps[name] || { downloads: 0, purchases: 0, proceeds: {} });
    if (DOWNLOAD_TYPES.has(type)) a.downloads += units;
    if (iap) a.purchases += units;
    const each = Number(r["Developer Proceeds"]) || 0;
    if (each && units > 0) {
      const cur = r["Currency of Proceeds"] || "USD";
      a.proceeds[cur] = Math.round(((a.proceeds[cur] || 0) + each * units) * 100) / 100;
    }
  }
  return apps;
}

async function ascToken(env) {
  const now = Math.floor(Date.now() / 1000);
  return signJWT(
    { alg: "ES256", kid: env.ASC_KEY_ID, typ: "JWT" },
    { iss: env.ASC_ISSUER_ID, iat: now, exp: now + 1100, aud: "appstoreconnect-v1" },
    env.ASC_PRIVATE_KEY,
    { import: { name: "ECDSA", namedCurve: "P-256" }, sign: { name: "ECDSA", hash: "SHA-256" } }
  );
}

async function gunzipText(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  return new TextDecoder().decode(bytes);
}

async function salesDay(env, token, day) {
  const q = new URLSearchParams({
    "filter[frequency]": "DAILY",
    "filter[reportType]": "SALES",
    "filter[reportSubType]": "SUMMARY",
    "filter[vendorNumber]": env.ASC_VENDOR_NUMBER,
    "filter[reportDate]": day,
    "filter[version]": "1_1"
  });
  const r = await fetch("https://api.appstoreconnect.apple.com/v1/salesReports?" + q, {
    headers: { authorization: "Bearer " + token, accept: "application/a-gzip" }
  });
  if (r.status === 404) return null; // no sales that day, or not published yet
  if (!r.ok) {
    const t = await r.text();
    throw new Error(`App Store Connect said HTTP ${r.status}: ${t.slice(0, 200)}`);
  }
  return summarizeSales(parseSalesTSV(await gunzipText(await r.arrayBuffer())));
}

async function collectSales(env) {
  const kv = env.ANALYTICS_KV;
  const token = await ascToken(env);
  const days = {};
  // Apple publishes a day's report the next morning, Pacific time. Days
  // 2 to 15 back are cached once final (a 404 three or more days back
  // means no sales); newer days are asked for again on each run.
  for (let n = 1; n <= 15; n++) {
    const day = daysAgo(n);
    const cached = await kv.get("asc:" + day, "json");
    if (cached) {
      days[day] = cached;
      continue;
    }
    const s = await salesDay(env, token, day);
    if (s || n >= 3) {
      days[day] = s || {};
      await kv.put("asc:" + day, JSON.stringify(days[day]), { expirationTtl: 400 * 86400 });
    }
  }
  const sum = (from, to) => {
    const out = {};
    for (let n = from; n <= to; n++) {
      const d = days[daysAgo(n)];
      if (!d) continue;
      for (const [name, a] of Object.entries(d)) {
        const o = (out[name] = out[name] || { downloads: 0, purchases: 0, proceeds: {} });
        o.downloads += a.downloads;
        o.purchases += a.purchases;
        for (const [c, v] of Object.entries(a.proceeds || {})) o.proceeds[c] = Math.round(((o.proceeds[c] || 0) + v) * 100) / 100;
      }
    }
    return out;
  };
  const daily = [];
  for (let n = 14; n >= 1; n--) {
    const d = days[daysAgo(n)];
    daily.push({ day: daysAgo(n), downloads: d ? Object.values(d).reduce((x, a) => x + a.downloads, 0) : null, purchases: d ? Object.values(d).reduce((x, a) => x + a.purchases, 0) : null });
  }
  return { week: sum(1, 7), lastWeek: sum(8, 14), daily, latestDay: daily.filter((d) => d.downloads != null).map((d) => d.day).pop() || null };
}

// ---------- alerts ----------

export function makeAlerts(s) {
  const a = [];
  for (const [key, src] of Object.entries(s.sources)) {
    if (src && src.ok === false) a.push({ level: "warn", text: `${src.label || key}: ${src.error}` });
  }
  const sales = s.sources.sales && s.sources.sales.ok && s.sources.sales.data;
  if (sales) {
    for (const app of APPS) {
      const w = sales.week[app.name] || sales.week[Object.keys(sales.week).find((k) => k.startsWith(app.name)) || ""];
      if (!w || !w.downloads) a.push({ level: "info", text: `${app.name}: no App Store downloads in the last 7 days.` });
    }
  }
  const search = s.sources.search && s.sources.search.ok && s.sources.search.data;
  if (search) {
    for (const site of SITES) {
      const x = search[site.name];
      if (x && x.impressions && x.impressions.lastWeek > 20 && x.impressions.week < x.impressions.lastWeek * 0.6) {
        a.push({ level: "warn", text: `${site.name}: Google impressions fell from ${x.impressions.lastWeek} to ${x.impressions.week}.` });
      }
    }
  }
  return a;
}

// ---------- run ----------

export async function collectAll(env) {
  const today = ymd(Date.now());
  const sources = {};
  const need = (names) => names.filter((n) => !env[n]);

  sources.sites = Object.assign({ label: "Site visits" }, await safe(() => collectSites(env, today)));
  sources.apps = Object.assign({ label: "App Store listings" }, await safe(collectApps));
  sources.chrome = Object.assign({ label: "Chrome Web Store listing" }, await safe(collectChrome));

  let google = null;
  if (env.GOOGLE_SA_JSON) {
    const g = await safe(() => googleToken(env));
    if (g.ok) google = g.data;
    else sources.search = { label: "Google Search Console", ok: false, error: g.error };
  }
  if (google) {
    sources.search = Object.assign({ label: "Google Search Console" }, await safe(() => collectSearch(google)));
    if (env.GA4_PROPERTY_ID) sources.listing = Object.assign({ label: "Chrome listing visitors" }, await safe(() => collectListing(env, google)));
    else sources.listing = { label: "Chrome listing visitors", ok: null, missing: ["GA4_PROPERTY_ID"] };
  } else if (!sources.search) {
    sources.search = { label: "Google Search Console", ok: null, missing: ["GOOGLE_SA_JSON"] };
    sources.listing = { label: "Chrome listing visitors", ok: null, missing: ["GOOGLE_SA_JSON", "GA4_PROPERTY_ID"] };
  }

  const ascMissing = need(["ASC_ISSUER_ID", "ASC_KEY_ID", "ASC_PRIVATE_KEY", "ASC_VENDOR_NUMBER"]);
  sources.sales = ascMissing.length
    ? { label: "App Store sales", ok: null, missing: ascMissing }
    : Object.assign({ label: "App Store sales" }, await safe(() => collectSales(env)));

  const summary = { generatedAt: new Date().toISOString(), sources };
  summary.alerts = makeAlerts(summary);
  await env.ANALYTICS_KV.put("summary:latest", JSON.stringify(summary));
  return summary;
}
