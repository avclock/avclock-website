// ============================================================
// AvClock 2.0 homepage demos (index.html #v2). Plain JS, no libraries,
// airports hard-coded below so nothing loads. Each one mirrors the app:
//   - Boarding pass scanning: a sample pass, a scan sweep, and Add
//     Flight's fields filling in (BoardingPass.swift reads the real
//     IATA barcode on the phone).
//   - Dynamic weather banners: the same sky palette, soft blend, clouds,
//     rain, snow, and stars as WeatherBanner.swift, lit by the sun's real
//     height at the airport right now (or the time you drag to).
//   - Departure board: split-flap tiles that flip each second, in the
//     app's three sizes and five board colors (SplitFlapClock.swift).
//   - Flight card: distance, rough flight time (500 mph plus 30 min),
//     and time change, as FlightMath in FlightCards.swift.
// Animations only run while their panel is on screen.
// ============================================================
(function () {
  "use strict";

  var track = window.avTrack || function () {};
  var tracked = false;
  function trackOnce(name) { if (!tracked) { tracked = true; track("demo", name); } }

  // [code, city, name, lat, lon, tz, country]
  var AIRPORTS = [
    ["SLC", "Salt Lake City", "Salt Lake City International", 40.7884, -111.9778, "America/Denver", "US"],
    ["JFK", "New York", "John F. Kennedy International", 40.6413, -73.7781, "America/New_York", "US"],
    ["LAX", "Los Angeles", "Los Angeles International", 33.9416, -118.4085, "America/Los_Angeles", "US"],
    ["SEA", "Seattle", "Seattle-Tacoma International", 47.4502, -122.3088, "America/Los_Angeles", "US"],
    ["DEN", "Denver", "Denver International", 39.8561, -104.6737, "America/Denver", "US"],
    ["ORD", "Chicago", "Chicago O'Hare International", 41.9742, -87.9073, "America/Chicago", "US"],
    ["LHR", "London", "London Heathrow", 51.47, -0.4543, "Europe/London", "GB"],
    ["CDG", "Paris", "Paris Charles de Gaulle", 49.0097, 2.5479, "Europe/Paris", "FR"],
    ["DXB", "Dubai", "Dubai International", 25.2532, 55.3657, "Asia/Dubai", "AE"],
    ["HND", "Tokyo", "Tokyo Haneda", 35.5494, 139.7798, "Asia/Tokyo", "JP"],
    ["SYD", "Sydney", "Sydney Kingsford Smith", -33.9399, 151.1753, "Australia/Sydney", "AU"]
  ];
  function airport(code) { return AIRPORTS.filter(function (a) { return a[0] === code; })[0]; }
  function flag(cc) { return cc.replace(/./g, function (c) { return String.fromCodePoint(127397 + c.charCodeAt(0)); }); }

  var fmtCache = {};
  function fmt(tz, o) {
    var k = tz + JSON.stringify(o);
    return fmtCache[k] || (fmtCache[k] = new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: tz }, o)));
  }
  function partsOf(date, tz) {
    var out = {};
    fmt(tz, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(date).forEach(function (p) { out[p.type] = p.value; });
    return out;
  }
  function offsetHours(date, tz) {
    var p = partsOf(date, tz);
    var asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return Math.round((asUTC - Math.floor(date.getTime() / 1000) * 1000) / 60000) / 60;
  }

  /// Runs `step` on animation frames, at most `fps` a second, only while
  /// `el` is on screen.
  function whileVisible(el, fps, step) {
    var on = false, last = 0;
    function loop(t) {
      if (!on) return;
      if (t - last >= 1000 / fps) { last = t; step(t / 1000); }
      requestAnimationFrame(loop);
    }
    new IntersectionObserver(function (entries) {
      var vis = entries[0].isIntersecting;
      if (vis && !on) { on = true; requestAnimationFrame(loop); }
      if (!vis) on = false;
    }).observe(el);
  }

  function chip(label, pressed, onClick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "chip-btn";
    b.textContent = label;
    b.setAttribute("aria-pressed", String(pressed));
    b.addEventListener("click", function () {
      Array.prototype.forEach.call(b.parentNode.children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      onClick();
    });
    return b;
  }

  // ---- Boarding pass scanning ------------------------------------------

  (function scan() {
    var root = document.getElementById("v2-scan");
    if (!root) return;
    var PASSES = [
      { route: "LAX &#9992; HND", legs: [["101", "LAX", "HND", "Sat, Dec 19", "32A"]], conf: "AVTEST" },
      { route: "SLC &#9992; DEN &#9992; JFK", legs: [["214", "SLC", "DEN", "Tue, Dec 22", "14C"], ["588", "DEN", "JFK", "Tue, Dec 22", "22F"]], conf: "AVTEST2" }
    ];
    var which = 0, busy = false;
    var pass = root.querySelector(".v2-pass"), routeEl = root.querySelector(".v2-pass-route");
    var fields = root.querySelector(".v2-fields"), filled = root.querySelector(".v2-filled");
    var btn = document.getElementById("v2-scan-btn");

    // A barcode-looking pattern (PDF417 has stacked rows of bars).
    var bc = root.querySelector(".v2-barcode"), html = "";
    for (var r = 0; r < 6; r++) {
      html += "<div class=\"v2-bars\">";
      for (var c = 0; c < 46; c++) {
        var w = ((r * 7 + c * 13) % 5 === 0 || (c * 31 + r) % 7 < 3) ? 1 : 0;
        html += "<i style=\"opacity:" + w + "\"></i>";
      }
      html += "</div>";
    }
    bc.insertAdjacentHTML("afterbegin", html);

    function emptyForm() {
      filled.hidden = true;
      fields.innerHTML = ["Flight", "From", "To", "Date", "Seat"].map(function (k) {
        return "<div class=\"v2-field\"><span>" + k + "</span><b></b></div>";
      }).join("");
    }
    function show() {
      routeEl.innerHTML = PASSES[which].route;
      emptyForm();
      btn.textContent = "Scan this pass";
    }
    root.querySelectorAll("[data-pass]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (busy) return;
        which = +b.getAttribute("data-pass");
        root.querySelectorAll("[data-pass]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        show();
      });
    });
    btn.addEventListener("click", function () {
      if (busy) return;
      busy = true;
      trackOnce("scan");
      emptyForm();
      pass.classList.add("scanning");
      setTimeout(function () {
        pass.classList.remove("scanning");
        var p = PASSES[which], leg = p.legs[0];
        var from = airport(leg[1]), to = airport(leg[2]);
        var vals = ["Flight " + leg[0], leg[1] + " " + from[1], leg[2] + " " + to[1], leg[3], leg[4]];
        filled.hidden = false;
        filled.innerHTML = "&#10003; Filled from your boarding pass" + (p.legs.length > 1 ? ", plus " + (p.legs.length - 1) + " more leg" : "");
        var bs = fields.querySelectorAll("b");
        vals.forEach(function (v, i) { setTimeout(function () { bs[i].textContent = v; bs[i].parentNode.classList.add("in"); }, 120 * i); });
        setTimeout(function () { busy = false; btn.textContent = "Scan again"; }, 120 * vals.length);
      }, 1300);
    });
    show();
  })();

  // ---- Dynamic weather banners ------------------------------------------

  // Same palette as WeatherBanner.swift: [day top, day bottom, night top, night bottom].
  var PAL = {
    clear: [[.11, .42, .80], [.25, .53, .85], [.03, .06, .16], [.08, .12, .28]],
    cloudy: [[.32, .38, .47], [.45, .51, .59], [.09, .11, .15], [.15, .17, .22]],
    fog: [[.40, .43, .47], [.50, .52, .55], [.13, .14, .16], [.21, .22, .24]],
    rain: [[.20, .31, .46], [.31, .42, .55], [.06, .10, .17], [.11, .16, .24]],
    snow: [[.34, .44, .58], [.46, .55, .68], [.10, .13, .20], [.17, .21, .29]],
    storm: [[.15, .18, .27], [.26, .30, .40], [.05, .06, .10], [.10, .11, .17]]
  };
  PAL.partly = PAL.clear;
  var GLOW = { clear: 1, partly: 1, cloudy: .35, fog: .35, snow: .35, rain: .2, storm: .2 };
  function mix(a, b, t) { return a.map(function (v, i) { return v + (b[i] - v) * t; }); }
  function soft(c) { var m = (c[0] + c[1] + c[2]) / 3; return mix(c, [m, m, m], .25); }
  function rgba(c, a) { return "rgba(" + c.map(function (v) { return Math.round(v * 255); }).join(",") + "," + (a === undefined ? 1 : a) + ")"; }
  function frac(x) { return x - Math.floor(x); }

  /// The sun's elevation in degrees (the app's sunElevation).
  function sunElevation(lat, lon, date) {
    var rad = Math.PI / 180, n = date.getTime() / 86400000 + 2440587.5 - 2451545;
    var L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * rad;
    var lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, eps = (23.439 - 0.0000004 * n) * rad;
    var ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)), dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
    var gmst = (18.697374558 + 24.06570982441908 * n) % 24, ha = (gmst * 15 + lon) * rad - ra, la = lat * rad;
    return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) / rad;
  }
  function light(elev) {
    var x = Math.min(Math.max((elev + 8) / 16, 0), 1);
    return { day: x * x * (3 - 2 * x), glow: Math.max(0, 1 - Math.abs(elev - 1) / 8) };
  }

  var PUFFS = [[-0.36, 0.10, 0.17], [-0.18, -0.04, 0.24], [0.04, -0.13, 0.28], [0.24, -0.02, 0.22], [0.39, 0.10, 0.15], [0.0, 0.12, 0.20], [-0.22, 0.14, 0.16], [0.2, 0.14, 0.17]];
  var spriteCache = {};
  function cloudSprite(base, shade) {
    var key = base.map(function (v) { return Math.round(v * 20); }).join("-") + shade;
    if (spriteCache[key]) return spriteCache[key];
    var c = document.createElement("canvas"); c.width = 220; c.height = 150;
    var x = c.getContext("2d");
    PUFFS.forEach(function (p) {
      var cx = 110 + p[0] * 200, cy = 86 + p[1] * 200, r = p[2] * 200;
      var g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, rgba(base)); g.addColorStop(.62, rgba(base)); g.addColorStop(1, rgba(base, 0));
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    });
    x.globalCompositeOperation = "source-atop";
    var lg = x.createLinearGradient(0, 6, 0, 150);
    lg.addColorStop(0, "rgba(0,0,0,0)"); lg.addColorStop(1, "rgba(0,0,0," + shade + ")");
    x.fillStyle = lg; x.fillRect(0, 0, 220, 150);
    return (spriteCache[key] = c);
  }

  function drawSky(canvas, sky, l, t, seed) {
    var W = canvas.clientWidth, H = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    var x = canvas.getContext("2d");
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    var p = PAL[sky], top = mix(p[2], p[0], l.day), bot = mix(p[3], p[1], l.day), g = l.glow * GLOW[sky];
    top = soft(mix(top, [.27, .24, .5], g * .35)); bot = soft(mix(bot, [.86, .48, .34], g * .45));
    var gr = x.createLinearGradient(0, 0, W, H); gr.addColorStop(0, rgba(top)); gr.addColorStop(1, rgba(bot));
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    if (l.glow > 0) {
      var st = (sky === "clear" || sky === "partly") ? .25 : .1, rw = W * 1.2;
      x.save(); x.translate(W / 2, H * .55 + H / 2); x.scale(1, H / rw);
      var rg = x.createRadialGradient(0, 0, 0, 0, 0, rw / 2);
      rg.addColorStop(0, rgba([1, .66, .4], st * l.glow)); rg.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = rg; x.beginPath(); x.arc(0, 0, rw / 2, 0, 7); x.fill(); x.restore();
    }
    var night = 1 - l.day;
    function stars(a) {
      for (var i = 0; i < 18; i++) {
        var fx = frac(i * .6180339 + seed * .13), fy = frac(i * .4142 + seed * .29), tw = .35 + .35 * (.5 + .5 * Math.sin(t * .8 + i * 1.7));
        x.fillStyle = "rgba(255,255,255," + tw * a + ")"; x.beginPath(); x.arc(fx * W, fy * H, i % 4 === 0 ? 1 : .65, 0, 7); x.fill();
      }
    }
    function clouds(n, wd, op, sp, band, shade, salt, tint) {
      var base = mix(tint || [1, 1, 1], [.5, .55, .66], night * .7), w = Math.max(60, W * wd), span = W + w * 1.2;
      var spr = cloudSprite(base, shade);
      for (var i = 0; i < n; i++) {
        var r1 = frac(i * .7548 + salt * .31 + seed * .17), r2 = frac(i * .5698 + salt * .53 + seed * .23), cw = w * (.8 + .4 * r1);
        var cx = frac(t * sp / span + i / n + r2 * .3) * span - cw * .6, cy = H * (band[0] + (band[1] - band[0]) * r2), k = cw / 200;
        x.globalAlpha = op; x.drawImage(spr, cx - 110 * k, cy - 86 * k, 220 * k, 150 * k); x.globalAlpha = 1;
      }
    }
    function rain(d, sp, op) {
      var n = Math.floor(W / d), tr = H + 30;
      x.strokeStyle = "rgba(255,255,255," + op + ")"; x.lineWidth = 1; x.lineCap = "round"; x.beginPath();
      for (var i = 0; i < n; i++) {
        var fx = frac(i * .6180339 + seed * .07), ph = frac(t * sp / tr + i * .371), y = ph * tr - 15, X = fx * W + 8 - ph * 8;
        x.moveTo(X, y); x.lineTo(X - 3, y + 11);
      }
      x.stroke();
    }
    if (sky === "clear" && night > .05) stars(night);
    if (sky === "partly") { if (night > .05) stars(night * .7); clouds(2, .18, .24 + .12 * l.day, 3.5, [.12, .5], .22, 1); }
    if (sky === "cloudy") { clouds(4, .42, .11, 1.8, [-.05, .45], .25, 2); clouds(3, .30, .17, 3, [.25, .75], .22, 3); }
    if (sky === "fog") {
      for (var i = 0; i < 5; i++) {
        var r = frac(i * .618 + seed * .21), h = H * (.28 + .12 * r), w = W * 1.6, X = -W * .3 + Math.sin(t / (14 + i * 5) + i * 2.1) * W * .25, Y = H * (.05 + .85 * i / 4) - h / 2;
        x.save(); x.translate(X + w / 2, Y + h / 2); x.scale(1, h / w);
        var fg = x.createRadialGradient(0, 0, 0, 0, 0, w / 2); fg.addColorStop(0, "rgba(255,255,255," + (.07 + .04 * l.day) + ")"); fg.addColorStop(1, "rgba(255,255,255,0)");
        x.fillStyle = fg; x.beginPath(); x.arc(0, 0, w / 2, 0, 7); x.fill(); x.restore();
      }
    }
    if (sky === "rain") { clouds(4, .40, .10, 2, [-.35, .05], .3, 4); rain(28, 110, .14); }
    if (sky === "snow") {
      clouds(4, .40, .09, 1.5, [-.35, .05], .2, 5);
      for (var j = 0; j < 14; j++) {
        var near = j % 3 === 0, ph = frac(t * (near ? 16 : 10) / (H + 10) + j * .29);
        x.fillStyle = "rgba(255,255,255," + (near ? .5 : .3) + ")"; x.beginPath();
        x.arc(frac(j * .618 + seed * .11) * W + Math.sin(t * .7 + j) * 6, ph * (H + 10) - 5, near ? 1.5 : .9, 0, 7); x.fill();
      }
    }
    if (sky === "storm") {
      clouds(4, .45, .14, 3, [-.30, .25], .4, 6, [.55, .58, .68]); rain(22, 150, .16);
      var cyc = (t + seed * 5) % 12;
      if (cyc < .9) { x.fillStyle = "rgba(255,255,255," + .07 * Math.sin(cyc / .9 * Math.PI) + ")"; x.fillRect(0, 0, W, H); }
    }
  }

  (function sky() {
    var root = document.getElementById("v2-sky");
    if (!root) return;
    var canvas = root.querySelector(".v2-sky-canvas"), timeEl = root.querySelector(".v2-sky-time");
    var codeEl = root.querySelector(".v2-sky-code"), cityEl = root.querySelector(".v2-sky-city");
    var slider = document.getElementById("v2-sky-hour"), hourText = root.querySelector(".v2-sky-hour-text");
    var ap = airport("SLC"), sky = "partly", dragged = false;
    var SKIES = [["Clear", "clear"], ["Partly cloudy", "partly"], ["Cloudy", "cloudy"], ["Fog", "fog"], ["Rain", "rain"], ["Snow", "snow"], ["Storm", "storm"]];
    var wx = root.querySelector(".v2-sky-wx");
    SKIES.forEach(function (s) { wx.appendChild(chip(s[0], s[1] === sky, function () { sky = s[1]; trackOnce("sky"); })); });

    function nowHourAt() { var p = partsOf(new Date(), ap[5]); return +p.hour + (+p.minute) / 60; }
    slider.value = String(Math.round(nowHourAt() * 4) / 4);
    slider.addEventListener("input", function () { dragged = true; trackOnce("sky"); });

    function shownDate() {
      if (!dragged) return new Date();
      // Today at the slider's hour, airport time.
      var now = new Date(), diff = (+slider.value - nowHourAt()) * 3600000;
      return new Date(now.getTime() + diff);
    }
    whileVisible(root, 12, function (t) {
      var d = shownDate(), l = light(sunElevation(ap[3], ap[4], d));
      drawSky(canvas, sky, l, t + 900, 1);
      timeEl.textContent = fmt(ap[5], { hour: "numeric", minute: "2-digit" }).format(d);
      hourText.textContent = dragged ? "" : "(now at " + ap[0] + ")";
      if (!dragged) slider.value = String(Math.round(nowHourAt() * 4) / 4);
    });
    codeEl.textContent = ap[0]; cityEl.textContent = ap[1];
  })();

  // ---- Departure board -------------------------------------------------

  var SHADES = {
    auto: { n: "Auto", t: "rgba(0,0,0,.26)", b: "rgba(0,0,0,.36)", ink: "#f4f6f9", lift: "rgba(255,255,255,.07)", edge: "rgba(255,255,255,.18)" },
    classic: { n: "Classic", t: "#21242b", b: "#1a1c21", ink: "#eef0f4", edge: "rgba(255,255,255,.12)" },
    amber: { n: "Amber", t: "#1c1c1c", b: "#141414", ink: "#ffb833", edge: "rgba(255,255,255,.12)" },
    midnight: { n: "Midnight", t: "#1c2b4d", b: "#14213d", ink: "#f0f5ff", edge: "rgba(255,255,255,.14)" },
    light: { n: "Light", t: "#e0e3ea", b: "#d1d6e0", ink: "#1a1f26", edge: "rgba(0,0,0,.10)" },
    radar: { n: "Radar Green", t: "#14291f", b: "#0f1f17", ink: "#8cf2a6", edge: "rgba(255,255,255,.12)" }
  };
  var SIZES = { regular: ["Regular", 34, .62], large: ["Large", 44, .62], wide: ["Wide", 34, .84] };

  (function board() {
    var root = document.getElementById("v2-board");
    if (!root) return;
    var clock = root.querySelector(".v2-board-clock"), caption = root.querySelector(".v2-board-caption");
    var ap = airport("JFK"), shade = "classic", size = "large", tiles = [];

    function build(text) {
      clock.innerHTML = ""; tiles = [];
      var s = SHADES[shade], z = SIZES[size];
      clock.style.setProperty("--th", z[1] + "px"); clock.style.setProperty("--tw", Math.round(z[1] * z[2]) + "px");
      clock.style.setProperty("--tt", s.t); clock.style.setProperty("--tb", s.b); clock.style.setProperty("--ink", s.ink);
      clock.style.setProperty("--edge", s.edge); clock.style.setProperty("--lift", s.lift || "transparent");
      text.split("").forEach(function (ch) {
        if (ch === ":") { var c = document.createElement("span"); c.className = "v2-colon"; c.textContent = ":"; clock.appendChild(c); tiles.push(null); return; }
        var el = document.createElement("span");
        el.className = "v2-tile";
        el.innerHTML = "<i class=\"top\"><b></b></i><i class=\"bot\"><b></b></i><i class=\"ftop\"><b></b></i><i class=\"fbot\"><b></b></i>";
        setTile(el, ch, ch);
        clock.appendChild(el); tiles.push(el);
      });
    }
    function setTile(el, now, prev) {
      el.dataset.v = now;
      el.querySelector(".top b").textContent = now;
      el.querySelector(".bot b").textContent = prev;
      el.querySelector(".ftop b").textContent = prev;
      el.querySelector(".fbot b").textContent = now;
    }
    function flip(el, ch) {
      var old = el.dataset.v;
      if (old === ch) return;
      setTile(el, ch, old);
      el.classList.remove("flip"); void el.offsetWidth; el.classList.add("flip");
      setTimeout(function () { el.querySelector(".bot b").textContent = ch; el.classList.remove("flip"); }, 300);
    }
    function text(d) { return fmt(ap[5], { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(d); }
    function render(rebuild) {
      var d = new Date(), tx = text(d);
      if (rebuild || tiles.length !== tx.length) build(tx);
      else tx.split("").forEach(function (ch, i) { if (tiles[i]) flip(tiles[i], ch); });
      caption.textContent = ap[0] + " · " + ap[1] + " · " + fmt(ap[5], { weekday: "short", month: "short", day: "numeric", timeZoneName: "short" }).format(d);
    }
    var aps = root.querySelector(".v2-board-airports");
    ["JFK", "LHR", "HND", "DXB", "SYD"].forEach(function (c) { aps.appendChild(chip(c, c === ap[0], function () { ap = airport(c); render(true); trackOnce("board"); })); });
    var sz = root.querySelector(".v2-board-sizes");
    Object.keys(SIZES).forEach(function (k) { sz.appendChild(chip(SIZES[k][0], k === size, function () { size = k; render(true); trackOnce("board"); })); });
    var cl = root.querySelector(".v2-board-colors");
    Object.keys(SHADES).forEach(function (k) { cl.appendChild(chip(SHADES[k].n, k === shade, function () { shade = k; render(true); trackOnce("board"); })); });
    render(true);
    var lastSecond = -1;
    whileVisible(root, 8, function () {
      var sec = new Date().getSeconds();
      if (sec !== lastSecond) { lastSecond = sec; render(false); }
    });
  })();

  // ---- Flight card -----------------------------------------------------

  (function card() {
    var root = document.getElementById("v2-card");
    if (!root) return;
    var from = root.querySelector(".v2-from"), to = root.querySelector(".v2-to"), out = root.querySelector(".v2-flightcard");
    AIRPORTS.forEach(function (a) {
      from.add(new Option(a[0] + " " + a[1], a[0]));
      to.add(new Option(a[0] + " " + a[1], a[0]));
    });
    from.value = "SLC"; to.value = "HND";
    function miles(a, b) {
      var r = 3958.8, la1 = a[3] * Math.PI / 180, la2 = b[3] * Math.PI / 180, dLa = la2 - la1, dLo = (b[4] - a[4]) * Math.PI / 180;
      var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1) * Math.cos(la2) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
      return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    function draw() {
      var a = airport(from.value), b = airport(to.value);
      if (a === b) { out.innerHTML = "<p class=\"v2-fine\">Pick two different airports.</p>"; return; }
      var mi = miles(a, b), mins = Math.round(mi / 500 * 60 + 30), now = new Date();
      var dz = offsetHours(now, b[5]) - offsetHours(now, a[5]);
      var dzt = dz === 0 ? "Same time zone" : (Math.abs(dz) % 1 ? Math.abs(dz).toFixed(1) : Math.abs(dz)) + "h " + (dz > 0 ? "ahead" : "behind");
      var dur = Math.floor(mins / 60) + "h " + (mins % 60 ? (mins % 60) + "m" : "");
      out.innerHTML =
        "<div class=\"v2-fc\">" +
          "<div class=\"v2-fc-top\"><span>&#9992; AvClock</span><span>" + fmt(a[5], { weekday: "short", month: "short", day: "numeric" }).format(now) + "</span></div>" +
          "<div class=\"v2-fc-route\">" +
            "<div><div class=\"v2-fc-flag\">" + flag(a[6]) + "</div><div class=\"v2-fc-code\">" + a[0] + "</div><div class=\"v2-fc-city\">" + a[1] + "</div></div>" +
            "<svg viewBox=\"0 0 120 50\" aria-hidden=\"true\"><path d=\"M6 44 Q60 -6 114 44\" fill=\"none\" stroke=\"#ffb833\" stroke-width=\"2.5\" stroke-dasharray=\"4 5\"/><circle class=\"v2-fc-plane\" r=\"4\" fill=\"#ffb833\"/></svg>" +
            "<div class=\"r\"><div class=\"v2-fc-flag\">" + flag(b[6]) + "</div><div class=\"v2-fc-code\">" + b[0] + "</div><div class=\"v2-fc-city\">" + b[1] + "</div></div>" +
          "</div>" +
          "<div class=\"v2-fc-stats\"><div><span>Distance</span><b>" + Math.round(mi).toLocaleString("en-US") + " mi</b></div>" +
          "<div><span>Flight time, about</span><b>" + dur.trim() + "</b></div><div><span>Time change</span><b>" + dzt + "</b></div></div>" +
        "</div>";
    }
    from.addEventListener("change", function () { draw(); trackOnce("card"); });
    to.addEventListener("change", function () { draw(); trackOnce("card"); });
    draw();
  })();
})();
