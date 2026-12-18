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

  function label(tf) {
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
    if (tf === MONTH) { var d = new Date(ts * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
    if (tf === WEEK) return Math.floor((ts - WEEK_OFF) / WEEK) * WEEK + WEEK_OFF;
    return Math.floor(ts / tf) * tf;
  }
  // start (s) of the candle right after the one containing `ts`
  function next(ts, tf) {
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
    if (tf !== MONTH) return (t1 - t0) / tf;
    return monthIdx(t1) - monthIdx(t0);
  }
  function add(t0, n, tf) {
    if (tf !== MONTH) return t0 + n * tf;
    var v = monthIdx(t0) + n, mi = Math.floor(v), f = v - mi;
    var y = Math.floor(mi / 12), m = mi - y * 12;
    var s = Date.UTC(y, m, 1) / 1000, e = Date.UTC(y, m + 1, 1) / 1000;
    return s + f * (e - s);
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
  function catOf(tf) { return tf < 60 ? "Seconds" : tf < 3600 ? "Minutes" : tf < 86400 ? "Hours" : "Days+"; }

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
    if (base.length && App.TIMEFRAMES.join(",") === before) return;   // row unchanged: no rebuild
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
    if (persist && App.UiToggles) App.UiToggles.save("vtf_" + tf, "vtf_" + tf, on);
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
    App.TIMEFRAMES = merged();
    docks.forEach(buildCat);
    all.forEach(function (tf) {
      if (App.UiToggles) App.UiToggles.bind("vtf_" + tf, "vtf_" + tf, function (on) { setEnabled(tf, on, false); });
    });
    base.forEach(function (tf) {   // v235: hide flag (never hides the last one)
      if (App.UiToggles) App.UiToggles.bind("btf_" + tf, "btf_" + tf, function (off) {
        if (off && shownCount() <= 1 && !hidden[tf]) return;
        setShown(tf, !off, false);
      });
    });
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
        b.textContent = label(tf);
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
  App.tfBars = bars;
  App.tfAdd = add;
  App.tfBucket = bucket;
  App.tfNext = next;
  App.tfLabel = label;
})();
