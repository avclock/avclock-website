// /airport-clock: builds the code for the clock in embed/clock.html.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, box = $("ec-q"), found = $("ec-found"), all = null, hits = [], at = -1;
  var pick = [{ c: "JFK", z: "America/New_York" }, { c: "LHR", z: "Europe/London" }];

  // Rows are [iata, icao, name, lat, lon, tz, country, city].
  function load() {
    return all ? Promise.resolve(all) : fetch("data/airports.json").then(function (r) { return r.json(); }).then(function (rows) {
      return (all = rows.map(function (r) { return { c: r[0] || r[1], i: r[1], n: r[2], z: r[5], t: r[7] || "" }; })
        .filter(function (a) { return /^[A-Z0-9]{3,4}$/.test(a.c) && a.z; }));
    });
  }
  function draw() {
    var ul = $("ec-chips"); ul.textContent = "";
    pick.forEach(function (a, i) {
      var li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.textContent = a.c + " \u00d7"; b.setAttribute("aria-label", "Remove " + a.c); b.dataset.i = i; li.append(b); ul.append(li);
    });
    var q = "a=" + pick.map(function (a) { return a.c + "*" + a.z; }).join(",") + ($("ec-h24").checked ? "&h=24" : "") + ($("ec-light").checked ? "&look=light" : "");
    var tall = 52 + 47 * (pick.length + 1), src = "embed/clock?" + q;
    var f = $("ec-frame"); f.style.height = tall + "px"; if (f.getAttribute("src") !== src) f.setAttribute("src", src);
    $("ec-code").value = '<iframe src="https://avclockapp.com/embed/clock?' + q.replace(/&/g, "&amp;") + '" title="Airport clock: ' + pick.map(function (a) { return a.c; }).join(", ") + ' and Zulu time" loading="lazy" style="border:0;width:100%;max-width:420px;height:' + tall + 'px"></iframe>';
  }
  function say(t) { $("ec-status").textContent = t; }
  function close() { found.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); at = -1; }
  function mark(i) {
    at = i; [].forEach.call(found.children, function (li, k) { li.setAttribute("aria-selected", k === i ? "true" : "false"); });
    if (i >= 0) box.setAttribute("aria-activedescendant", "ec-r" + i);
  }
  function add(a) {
    if (pick.some(function (x) { return x.c === a.c; })) say(a.c + " is already in your clock.");
    else if (pick.length >= 6) say("Six is the most. Remove one first.");
    else { pick.push({ c: a.c, z: a.z }); say(a.c + " added."); draw(); }
    box.value = ""; close();
  }
  box.addEventListener("input", function () {
    var q = box.value.trim().toLowerCase(); if (q.length < 2) return close();
    load().then(function (list) {
      if (box.value.trim().toLowerCase() !== q) return;
      hits = list.map(function (a) {
        var c = a.c.toLowerCase(), i = (a.i || "").toLowerCase(), n = a.n.toLowerCase(), t = a.t.toLowerCase();
        return [c === q || i === q ? 9 : c.indexOf(q) === 0 ? 5 : t.indexOf(q) === 0 ? 4 : n.indexOf(q) === 0 ? 3 : (" " + n + " " + t).indexOf(" " + q) >= 0 ? 2 : 0, a];
      }).filter(function (x) { return x[0]; }).sort(function (x, y) { return y[0] - x[0] || x[1].c.length - y[1].c.length || x[1].n.localeCompare(y[1].n); }).slice(0, 6).map(function (x) { return x[1]; });
      found.textContent = "";
      hits.forEach(function (a, i) {
        var li = document.createElement("li"), c = document.createElement("span"), n = document.createElement("span");
        li.id = "ec-r" + i; li.setAttribute("role", "option"); c.className = "code"; c.textContent = a.c; n.className = "name"; n.textContent = a.n + (a.t ? ", " + a.t : ""); li.append(c, n);
        li.addEventListener("mousedown", function (e) { e.preventDefault(); add(a); }); found.append(li);
      });
      found.hidden = !hits.length; box.setAttribute("aria-expanded", hits.length ? "true" : "false"); mark(hits.length ? 0 : -1);
      say(hits.length ? hits.length + " found." : "No airport matches that.");
    }).catch(function () { say("The airport list didn't load. Check your connection and try again."); });
  });
  box.addEventListener("keydown", function (e) {
    if (found.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark((at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); }
    else if (e.key === "Enter" && hits[at]) { e.preventDefault(); add(hits[at]); }
    else if (e.key === "Escape") close();
  });
  box.addEventListener("blur", function () { setTimeout(close, 120); });
  $("ec-chips").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (pick.length === 1) return say("Keep at least one airport.");
    say(pick.splice(+b.dataset.i, 1)[0].c + " removed."); draw();
  });
  $("ec-h24").addEventListener("change", draw); $("ec-light").addEventListener("change", draw);
  $("ec-copy").addEventListener("click", function () {
    var t = $("ec-code"), done = function () { say("Copied. Paste it into your page."); };
    var hand = function () { t.focus(); t.select(); say("Press Command C or Control C to copy."); };
    if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(done, hand); else hand();
  });
  draw();
  var want = (new URLSearchParams(location.search).get("a") || "").toUpperCase();
  if (/^[A-Z0-9]{3,4}$/.test(want)) load().then(function (l) { var a = l.filter(function (x) { return x.c === want; })[0]; if (a) { pick = [{ c: a.c, z: a.z }]; draw(); } }).catch(function () {});
})();
