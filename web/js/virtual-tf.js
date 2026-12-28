// =============================================================================
// virtual-tf.js - v234: virtual timeframes (3m 10m 30m 2h 3h 6h 8h 12h 1w 1M).
// They have no database table: Python merges them on demand from stored
// timeframes. v235: the gear at the end of the timeframe row opens a
// categorized panel (seconds / minutes / hours / days+) where EVERY timeframe
// (stored or virtual) can be shown in / hidden from the main row. Virtual ones
// are remembered as "vtf_<seconds>" (true = shown), stored ones as
// "btf_<seconds>" (true = hidden) through App.UiToggles. At least one
// timeframe always stays shown.
// Also provides the bucket helpers that weekly/monthly candles need.
// =============================================================================
(function () {
  "use strict";
  var App = window.App || (window.App = {});

  var WEEK = 604800, MONTH = 2592000, WEEK_OFF = 345600; // epoch Thursday -> Monday
  var all = [180, 600, 1800, 7200, 10800, 21600, 28800, 43200, WEEK, MONTH];
  var base = [];
  var enabled = {};
  var hidden = {};   // v235: stored timeframes hidden from the main row
  var docks = [];
  var listeners = [];   // v238: {f, owner} - dropped with the owner's panel
  var pending = false;
  var forceRows = false;   // v250: a Range size change must rebuild every timeframe row even if the row's ids were already swapped

  // v248: Fixed Range candles have no duration; their id is RANGE_BASE + points
  var RANGE_BASE = 10000000;
  function isRange(tf) { return tf > RANGE_BASE && tf < RANGE_BASE + 1000000; }
  // v249: labels with HH:MM:SS + timezone shift (every Range and every tf below 1 day)
  function hasClock(tf) { return isRange(tf) || tf < 86400; }
  // v249: gap (s) between two candles that counts as "market closed"; a Range candle has no length (counts as 1 s)
  function gapMax(tf) { return Math.max((isRange(tf) ? 1 : tf) * 2, 3600); }

  // v249: the user's Range size - ONE Range timeframe at a time, its id = RANGE_BASE + points (saved by the backend)
  var RANGE_MAX = 999999;
  var AVG_BASE = 900000, AVG_TFS = [60, 180, 300, 600, 900, 1800, 3600, 7200, 14400];   // v260: same as range_tf.py
  var lastFixed = 250;
  function avgSec(tf) { var n = tf - RANGE_BASE; return n >= AVG_BASE ? n - AVG_BASE : 0; }
  function rangeId() { for (var i = 0; i < all.length; i++) if (isRange(all[i])) return all[i]; return null; }
  function vkey(tf) { return "vtf_" + (isRange(tf) ? "range" : tf); }   // v249: one on/off flag for whatever the Range size is

  function label(tf) {
    if (isRange(tf)) return avgSec(tf) ? "R~" + label(avgSec(tf)) : "R" + (tf - RANGE_BASE);   // v260
    if (tf === MONTH) return "1M";
    if (tf === WEEK) return "1w";
    if (tf === 86400) return "1D";
    if (tf % 3600 === 0) return (tf / 3600) + "h";
    if (tf % 60 === 0) return (tf / 60) + "m";
    return tf + "s";
  }

  // start (s) of the candle of timeframe `tf` that contains `ts`
  function bucket(ts, tf) {
    ts = Number(ts);
    if (isRange(tf)) return ts;
    if (tf === MONTH) { var d = new Date(ts * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
    if (tf === WEEK) return Math.floor((ts - WEEK_OFF) / WEEK) * WEEK + WEEK_OFF;
    return Math.floor(ts / tf) * tf;
  }
  // start (s) of the candle right after the one containing `ts`
  function next(ts, tf) {
    if (isRange(tf)) return Number(ts) + 1;
    var s = bucket(ts, tf);
    if (tf === MONTH) { var d = new Date(s * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000; }
    return s + tf;
  }

  // v235: signed number of candles between two times / time `bars` candles away.
  // Fixed-length timeframes are linear; the calendar month is not (28-31 days).
  function monthIdx(ts) {
    var d = new Date(ts * 1000), y = d.getUTCFullYear(), m = d.getUTCMonth();
    var s = Date.UTC(y, m, 1) / 1000, e = Date.UTC(y, m + 1, 1) / 1000;
    return y * 12 + m + (ts - s) / (e - s);
  }
  function bars(t0, t1, tf) {
    if (isRange(tf)) tf = 1;   // v248: no fixed length; count seconds
    if (tf !== MONTH) return (t1 - t0) / tf;
    return monthIdx(t1) - monthIdx(t0);
  }
  function add(t0, n, tf) {
    if (isRange(tf)) tf = 1;   // v248
    if (tf !== MONTH) return t0 + n * tf;
    var v = monthIdx(t0) + n, mi = Math.floor(v), f = v - mi;
    var y = Math.floor(mi / 12), m = mi - y * 12;
    var s = Date.UTC(y, m, 1) / 1000, e = Date.UTC(y, m + 1, 1) / 1000;
    return s + f * (e - s);
  }

  // v249: Range time <-> logical index come from the REAL candle array (candle i spans [time_i, time_i+1)), never from tf
  // arithmetic. Inside the array a time maps to its containing candle (integer index) and an index to the nearest candle's
  // open time (no invented times). Outside it is extrapolated at the average candle span of the array (stable, invertible).
  function rgAvg(arr) {
    var n = arr.length, s = n > 1 ? (arr[n - 1].time - arr[0].time) / (n - 1) : 1;
    return s > 0 ? s : 1;
  }
  // v250: a time AFTER the last candle must not move when new Range candles close (their durations differ, so "bars since the
  // last candle" jitters). Each surface (key) pins an anchor candle + a fixed span; the future edge is measured from the anchor, so
  // its logical position stays constant like on time timeframes. Re-pinned only if the anchor leaves the array / tf changes.
  var rgPins = typeof WeakMap === "function" ? new WeakMap() : null;
  function rgFind(arr, t) {   // index of the candle opening exactly at t, or -1
    var lo = 0, hi = arr.length - 1;
    while (lo <= hi) { var m = (lo + hi) >> 1, v = arr[m].time; if (v === t) return m; if (v < t) lo = m + 1; else hi = m - 1; }
    return -1;
  }
  function rgPin(arr, key, tf) {
    var n = arr.length, st = rgPins.get(key), i = st && st.tf === tf ? rgFind(arr, st.a) : -1;
    if (i < 0) { st = { tf: tf, a: Number(arr[n - 1].time), S: rgAvg(arr) }; rgPins.set(key, st); i = n - 1; }
    st.i = i;
    return st;
  }
  // v250: the forming (last) Range candle has no end yet; a time already known to lie INSIDE it (a Point refined to its exact
  // second) belongs to that candle, not to the future after it.
  var inEdge = { a: null, t: 0 };
  function noteInside(a, t) {
    a = Number(a); t = Number(t);
    if (inEdge.a !== a) { inEdge.a = a; inEdge.t = t; } else if (t > inEdge.t) inEdge.t = t;
  }
  function rangeLogical(arr, t, key, tf) {   // O(log n)
    var n = arr.length, a0 = Number(arr[0].time), a1 = Number(arr[n - 1].time);
    if (t < a0) return (t - a0) / rgAvg(arr);
    if (t >= a1) {
      if (inEdge.a === a1 && t <= inEdge.t) return n - 1;   // v250
      if (key && rgPins) { var st = rgPin(arr, key, tf), off = (t - st.a) / st.S + st.i - (n - 1); return (n - 1) + (off > 0 ? off : 0); }
      return (n - 1) + (t - a1) / rgAvg(arr);
    }
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (arr[m].time <= t) lo = m; else hi = m; }
    return lo;
  }
  function rangeTime(arr, l, key, tf) {
    var n = arr.length;
    if (l < 0) return Number(arr[0].time) + l * rgAvg(arr);
    if (l > n - 1) {
      if (key && rgPins) { var st = rgPin(arr, key, tf), T = st.a + (l - st.i) * st.S, a1 = Number(arr[n - 1].time); return T > a1 ? T : a1; }
      return Number(arr[n - 1].time) + (l - (n - 1)) * rgAvg(arr);
    }
    return Number(arr[Math.round(l)].time);
  }
  // v249: last second (inclusive) of candle `c` of timeframe tf; a Range candle ends where the next one starts (the forming one: +1 week cap)
  function candleEnd(arr, c, tf) {
    if (!isRange(tf)) return next(c.time, tf) - 1;
    var lo = 0, hi = arr ? arr.length - 1 : -1, i = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (arr[m].time <= c.time) { i = m; lo = m + 1; } else hi = m - 1; }
    return i >= 0 && i < arr.length - 1 ? arr[i + 1].time - 1 : c.time + 604800;
  }

  function merged() {
    var out = base.filter(function (tf) { return !hidden[tf] || inUse(tf); });
    all.forEach(function (tf) { if (enabled[tf] || inUse(tf)) out.push(tf); });
    return out.sort(function (a, b) { return a - b; });
  }

  // v235: a timeframe any open panel is showing can't leave the shared row
  function inUse(tf) {
    if (tf === App.currentTf) return true;
    for (var i = 0; i < docks.length; i++) {
      if (docks[i].el.isConnected && docks[i].getCur && docks[i].getCur() === tf) return true;
    }
    return false;
  }
  function shown(tf) { return inUse(tf) || (all.indexOf(tf) >= 0 ? !!enabled[tf] : !hidden[tf]); }
  function shownCount() { return merged().length; }
  function catOf(tf) { return isRange(tf) ? "Range" : tf < 60 ? "Seconds" : tf < 3600 ? "Minutes" : tf < 86400 ? "Hours" : "Days+"; }

  // v238: forget panels that were closed (their closures kept a whole companion chart alive)
  function prune() {
    if (docks.some(function (d) { return !d.el.isConnected; })) {
      docks.filter(function (d) { return !d.el.isConnected; }).forEach(function (d) { if (d.obs) d.obs.forEach(function (o) { o.disconnect(); }); });
      docks = docks.filter(function (d) { return d.el.isConnected; });
    }
    if (listeners.some(function (l) { return l.owner && !l.owner.isConnected; })) {
      listeners = listeners.filter(function (l) { return !l.owner || l.owner.isConnected; });
    }
  }

  function refreshDocks() {
    prune();
    docks.forEach(function (d) {
      Array.prototype.forEach.call(d.vlist.children, function (b) {
        b.classList.toggle("added", shown(Number(b.dataset.tf)));
      });
    });
  }

  function apply() {
    pending = false;
    syncLive();
    var before = App.TIMEFRAMES ? App.TIMEFRAMES.join(",") : "";
    if (base.length) App.TIMEFRAMES = merged();
    refreshDocks();
    if (base.length && !forceRows && App.TIMEFRAMES.join(",") === before) return;   // row unchanged: no rebuild
    forceRows = false;
    listeners.slice().forEach(function (l) { try { l.f(); } catch (e) { console.error(e); } });
  }
  // v235: the sync process only folds the virtual timeframes some panel is showing
  var lastLive = null;
  function syncLive() {
    var a = window.pywebview && window.pywebview.api;
    if (!a || !a.set_live_virtual_timeframes) return;
    var set = {};
    if (App.currentTf !== null) set[App.currentTf] = 1;
    docks.forEach(function (d) { var c = d.el.isConnected && d.getCur ? d.getCur() : null; if (c) set[c] = 1; });
    var list = Object.keys(set).map(Number).filter(function (t) { return all.indexOf(t) >= 0; }).sort(function (x, y) { return x - y; });
    var key = list.join(",");
    if (key === lastLive) return;
    lastLive = key;
    a.set_live_virtual_timeframes(list).then(function (r) { if (!r || !r.ok) lastLive = null; }, function () { lastLive = null; });   // v238: retry while the backend can't take it yet
  }
  function schedule() {
    if (pending) return;
    pending = true;
    Promise.resolve().then(apply);  // 9 restored switches -> one rebuild
  }

  function setEnabled(tf, on, persist) {
    on = !!on;
    if (!!enabled[tf] === on) return;
    enabled[tf] = on;
    if (persist && App.UiToggles) App.UiToggles.save(vkey(tf), vkey(tf), on);
    schedule();
  }

  function setShown(tf, on, persist) {
    if (all.indexOf(tf) >= 0) { setEnabled(tf, on, persist); return; }
    on = !!on;
    if (!!hidden[tf] === !on) return;
    hidden[tf] = !on;
    if (persist && App.UiToggles) App.UiToggles.save("btf_" + tf, "btf_" + tf, !on);
    schedule();
  }

  function init(cfg) {
    base = (cfg.timeframes_seconds || []).slice();
    if (cfg.virtual_timeframes_seconds && cfg.virtual_timeframes_seconds.length) all = cfg.virtual_timeframes_seconds.slice();
    all.forEach(function (tf) { if (isRange(tf) && enabled[tf] === undefined) enabled[tf] = true; });   // v248: shown by default (a saved choice still wins)
    App.TIMEFRAMES = merged();
    docks.forEach(buildCat);
    all.forEach(function (tf) {
      if (App.UiToggles) App.UiToggles.bind(vkey(tf), vkey(tf), function (on) { setEnabled(isRange(tf) ? rangeId() : tf, on, false); });
    });
    if (App.UiToggles && rangeId() !== null) {   // v249: the old per-id flag of the default Range moves to the shared one (once)
      var legacy = "vtf_" + (RANGE_BASE + 250);
      App.UiToggles.bind(legacy, legacy, function (on) {
        if (!on) return;
        if (rangeId() !== null) setEnabled(rangeId(), true, true);
        App.UiToggles.save(legacy, legacy, false);
      });
    }
    base.forEach(function (tf) {   // v235: hide flag (never hides the last one)
      if (App.UiToggles) App.UiToggles.bind("btf_" + tf, "btf_" + tf, function (off) {
        if (off && shownCount() <= 1 && !hidden[tf]) return;
        setShown(tf, !off, false);
      });
    });
  }

  // v249: change the Range size. The backend saves it; every panel showing the old Range moves to the new one, the old one is freed.
  function setRangePoints(n) {
    var a = window.pywebview && window.pywebview.api, old = rangeId();
    n = Math.floor(Number(n));
    if (!a || !a.set_range_points || old === null || !(n >= 1 && n <= RANGE_MAX)) return Promise.resolve(false);
    if (RANGE_BASE + n === old) return Promise.resolve(true);
    return a.set_range_points(n).then(function (r) {
      if (!r || !r.ok) return false;
      var nu = Number(r.tf), on = enabled[old];
      all = all.map(function (t) { return t === old ? nu : t; });
      delete enabled[old];
      enabled[nu] = on === undefined ? true : !!on;
      App.TIMEFRAMES = merged();
      document.dispatchEvent(new CustomEvent("App:rangeTfChanged", { detail: { from: old, to: nu } }));
      docks.forEach(buildCat);
      forceRows = true;   // v250
      schedule();
      return true;
    }, function () { return false; });
  }

  // v248: a range timeframe is drawn as an icon, every other one as its text label
  function fillButton(btn, tf) {
    if (isRange(tf) && App.Icons && App.Icons.rangeCandle) {
      btn.innerHTML = App.Icons.rangeCandle();
      btn.title = avgSec(tf) ? "Range candles: average " + label(avgSec(tf)) + " of the previous day" : "Fixed Range candles: " + (tf - RANGE_BASE) + " points";
      btn.classList.add("tf-range");
    } else {
      btn.textContent = label(tf);
    }
  }

  // (re)builds the categorized panel; needs `base`, so init() calls it again
  function buildCat(d) {
    var cat = d.cat, chips = [], groups = {}, order = [];
    cat.innerHTML = "";
    base.concat(all).sort(function (a, b) { return a - b; }).forEach(function (tf) {
      var g = catOf(tf);
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(tf);
    });
    order.forEach(function (g) {
      var row = document.createElement("div");
      row.className = "tf-cat-row";
      var name = document.createElement("div");
      name.className = "tf-cat-name";
      name.textContent = g;
      var box = document.createElement("div");
      box.className = "tf-cat-chips";
      groups[g].forEach(function (tf) {
        var b = document.createElement("button");
        b.type = "button";
        fillButton(b, tf);
        b.dataset.tf = tf;
        b.classList.toggle("added", shown(tf));
        b.addEventListener("click", function () {
          if (shown(tf)) {
            if (inUse(tf)) return;          // never remove a timeframe a panel is showing
            if (shownCount() <= 1) return;  // at least one stays on
          }
          setShown(tf, !shown(tf), true);
        });
        box.appendChild(b);
        chips.push(b);
      });
      if (g === "Range" && rangeId() !== null) {   // v249: the user types the Range size (points)
        var inp = document.createElement("input");
        inp.type = "text";
        inp.inputMode = "numeric";
        inp.className = "tf-range-pts";
        inp.maxLength = 6;
        inp.title = "Range size in points - Enter to apply";  // v252: no numeric limits in the hint
        var sec = avgSec(rangeId());   // v260
        if (!sec) lastFixed = rangeId() - RANGE_BASE;
        var cur = function () { return String(lastFixed); };
        var sel = document.createElement("select");
        sel.className = "tf-range-mode";
        sel.title = "Range size: fixed points, or average candle size of the previous day";
        [0].concat(AVG_TFS).forEach(function (s) { sel.add(new Option(s ? "Average " + label(s) : "Fixed", s, false, s === sec)); });
        sel.addEventListener("change", function () {
          var s = Number(sel.value);
          setRangePoints(s ? AVG_BASE + s : lastFixed).then(function (ok) { if (!ok) sel.value = sec; });
        });
        sel.addEventListener("keydown", function (e) { e.stopPropagation(); });
        inp.value = cur();
        inp.addEventListener("input", function () {
          inp.value = inp.value.replace(/[^0-9]/g, "");
          inp.classList.remove("bad");
        });
        var commit = function () {
          var v = Number(inp.value);
          if (!(v >= 1 && v < AVG_BASE)) { inp.classList.add("bad"); inp.value = cur(); setTimeout(function () { inp.classList.remove("bad"); }, 600); return; }
          if (String(v) !== cur()) setRangePoints(v).then(function (ok) { if (!ok) inp.value = cur(); });
        };
        inp.addEventListener("keydown", function (e) {
          e.stopPropagation();   // typing must not trigger chart shortcuts
          if (e.key === "Enter") { e.preventDefault(); commit(); inp.blur(); }
          else if (e.key === "Escape") { inp.value = cur(); inp.blur(); }
        });
        inp.addEventListener("keyup", function (e) { e.stopPropagation(); });
        inp.addEventListener("blur", commit);
        inp.hidden = !!sec;
        box.appendChild(sel);
        box.appendChild(inp);
      }
      row.appendChild(name);
      row.appendChild(box);
      cat.appendChild(row);
    });
    d.vlist = { children: chips };
  }

  // adds the gear button and the categorized panel to a .tf-dock picker
  function decorate(dockEl, getCurrentTf) {
    if (!dockEl || dockEl._vtf) return;
    var gear = document.createElement("button");
    gear.type = "button";
    gear.className = "tf-gear";
    gear.title = "Manage timeframes";
    gear.innerHTML = (App.Icons && App.Icons.gear) ? App.Icons.gear() : "\u2699";
    var cat = document.createElement("div");
    cat.className = "tf-cat";
    var d = { el: dockEl, cat: cat, vlist: { children: [] }, getCur: getCurrentTf };
    buildCat(d);
    gear.addEventListener("click", function () { schedule(); dockEl.classList.toggle("vopen"); });
    dockEl.appendChild(cat);
    var list = dockEl.querySelector(".tf-dropdown-list");
    d.obs = [];
    if (list) {   // gear = last item of the row; re-attached after every list rebuild
      var place = function () { if (list.lastElementChild !== gear) list.appendChild(gear); };
      var o1 = new MutationObserver(place);
      o1.observe(list, { childList: true });
      d.obs.push(o1);
      place();
    } else dockEl.appendChild(gear);
    var o2 = new MutationObserver(function () {  // collapse the panel when the picker closes
      if (!dockEl.classList.contains("open") && dockEl.classList.contains("vopen")) dockEl.classList.remove("vopen");
      if (dockEl.classList.contains("open")) schedule();   // re-sync with every panel's timeframe
    });
    o2.observe(dockEl, { attributes: true, attributeFilter: ["class"] });
    d.obs.push(o2);
    dockEl._vtf = true;
    docks.push(d);
  }

  App.VirtualTf = {
    init: init,
    decorate: decorate,
    label: label,
    isRange: isRange,
    rangeId: rangeId,
    setRangePoints: setRangePoints,
    // v249: false for a saved tf id the backend does not offer (e.g. a removed Range size); true until the config is loaded
    isKnown: function (tf) { return !base.length || base.indexOf(tf) >= 0 || all.indexOf(tf) >= 0; },
    hasClock: hasClock,
    rangeLogical: rangeLogical,
    rangeTime: rangeTime,
    candleEnd: candleEnd,
    noteInside: noteInside,   // v250
    gapMax: gapMax,
    fillButton: fillButton,
    bucket: bucket,
    next: next,
    isEnabled: function (tf) { return shown(tf); },
    onChange: function (f, owner) { listeners.push({ f: f, owner: owner || null }); },
    // v238: a closed companion panel hands its picker back right away
    release: function (el) {
      docks.filter(function (d) { return d.el === el; }).forEach(function (d) { (d.obs || []).forEach(function (o) { o.disconnect(); }); });
      docks = docks.filter(function (d) { return d.el !== el; });
      listeners = listeners.filter(function (l) { return l.owner !== el; });
      schedule();
    },
    refresh: function () { schedule(); }
  };
  document.addEventListener("App:timeframeChanged", schedule);
  setInterval(function () {   // also covers companion panels and the first load
    if (document.hidden) return;   // v238: nothing to re-sync while the window is hidden
    prune();
    syncLive();
    if (base.length && App.TIMEFRAMES && merged().join(",") !== App.TIMEFRAMES.join(",")) schedule();
  }, 2000);
  // v249: Replay builder for one Fixed Range timeframe. Same algorithm as range_tf.py (_Engine / RangeLive._fold):
  // integer points, O-L-H-C (up) / O-H-L-C (down) inside a 1s candle, new sequence after a >=30 min hole or a Saturday
  // 00:00 UTC, whole-second strictly increasing times. Seeded from get_range_replay_state(); feed() folds one 1s candle
  // and returns the candles that changed: completed ones + the forming one (always last). O(1) per tick.
  function rangeReplay(st, tf) {
    var scale = Math.pow(10, st.digits), R = st.points || tf - RANGE_BASE, av = st.avg || null;   // v260
    var o = Math.round(st.open * scale), hi = Math.round(st.high * scale), lo = Math.round(st.low * scale);
    var last = Math.round(st.close * scale), t0 = st.time, prev = st.prev === null || st.prev === undefined ? -Infinity : st.prev;
    var folded = st.folded, live = true, out = null;
    function satStart(t) { return Math.floor((t - 172800) / 604800) * 604800 + 172800; }
    function cndl(t, a, h, l, c) { return { time: t, open: a / scale, high: h / scale, low: l / scale, close: c / scale }; }
    function begin(price, t) { o = lo = hi = last = price; t0 = t > prev ? t : prev + 1; live = true; }
    function point(p, t) {
      for (;;) {
        if (p > hi) hi = p; else if (p < lo) lo = p;
        if (hi - lo < R) return;
        var c, h, l;
        if (p >= hi) { c = lo + R; h = c; l = lo; } else { c = hi - R; h = hi; l = c; }
        out.push(cndl(t0, o, h, l, c));
        prev = t0;
        begin(c, t);
      }
    }
    // v260: a new session takes the finished one's average (same as _Avg in range_tf.py)
    function avgFold(t, h, l) {
      if (t - folded >= 1800 || satStart(t) !== satStart(folded)) {
        if (folded - av.first >= 3600) R = Math.max(1, Math.round((av.sum + av.hi - av.lo) / (av.n + 1)));
        av = { sec: av.sec, first: t, n: 0, sum: 0, bucket: null, hi: 0, lo: 0 };
      }
      var b = Math.floor(t / av.sec);
      if (b === av.bucket) { if (h > av.hi) av.hi = h; if (l < av.lo) av.lo = l; return; }
      if (av.bucket !== null) { av.n++; av.sum += av.hi - av.lo; }
      av.bucket = b; av.hi = h; av.lo = l;
    }
    return {
      folded: function () { return folded; },
      feed: function (c) {
        var t = Number(c.time);
        if (t <= folded) return [];   // already folded (duplicate / seeded past it)
        out = [];
        if (av) avgFold(t, Math.round(c.high * scale), Math.round(c.low * scale));
        if (live && (t - folded >= 1800 || satStart(t) !== satStart(folded))) { prev = t0; live = false; }   // new session
        var po = Math.round(c.open * scale), ph = Math.round(c.high * scale), pl = Math.round(c.low * scale), pc = Math.round(c.close * scale);
        if (!live) begin(po, t);
        if (pc >= po) { point(po, t); point(pl, t); point(ph, t); point(pc, t); }
        else { point(po, t); point(ph, t); point(pl, t); point(pc, t); }
        last = pc;
        folded = t;
        out.push(cndl(t0, o, hi, lo, last));
        var r = out; out = null;
        return r;
      },
      forming: function () { return cndl(t0, o, hi, lo, last); }
    };
  }
  App.RangeReplay = { create: rangeReplay };
  App.tfBars = bars;
  App.tfAdd = add;
  App.tfBucket = bucket;
  App.tfNext = next;
  App.tfLabel = label;
})();
