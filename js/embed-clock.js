// The clock inside /embed/clock: ?a=LHR*Europe/London,JFK*America/New_York
// &h=24 &look=light. Only codes and time zones are read from the address,
// each checked first, so nobody can put their own words in the frame.
(function () {
  "use strict";
  var q = new URLSearchParams(location.search), list = document.getElementById("rows"), h24 = q.get("h") === "24";
  if (q.get("look") === "light") document.documentElement.dataset.look = "light";
  var rows = [{ code: "Zulu", tz: "UTC" }];
  (q.get("a") || "LHR*Europe/London").split(",").slice(0, 6).forEach(function (part) {
    var p = part.split("*"), code = (p[0] || "").toUpperCase(), tz = p[1] || "";
    if (!/^[A-Z0-9]{3,4}$/.test(code) || !/^[A-Za-z0-9_+\-\/]{2,40}$/.test(tz)) return;
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch (e) { return; }
    rows.push({ code: code, tz: tz });
  });
  rows.forEach(function (r) {
    var li = document.createElement("li"), b = document.createElement("b"); r.t = document.createElement("time"); r.d = document.createElement("span");
    b.textContent = r.code; li.append(b, r.t, r.d); list.append(li);
    r.f = new Intl.DateTimeFormat("en-US", r.tz === "UTC" || h24 ? { timeZone: r.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { timeZone: r.tz, hour: "numeric", minute: "2-digit" });
    r.g = new Intl.DateTimeFormat("en-US", { timeZone: r.tz, weekday: "short", month: "short", day: "numeric" });
  });
  function tick() {
    var now = new Date();
    rows.forEach(function (r) { var t = r.f.format(now) + (r.tz === "UTC" ? "Z" : ""), d = r.g.format(now); if (r.t.textContent !== t) r.t.textContent = t; if (r.d.textContent !== d) r.d.textContent = d; });
    setTimeout(tick, 1000 - now.getMilliseconds());
  }
  tick();
})();
