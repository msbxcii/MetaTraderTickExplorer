// v229: jump-window loader - compact transfer, small LRU cache, latest-click-wins,
// and "already loaded" reuse.
(function () {
  "use strict";
  var App = window.App;
  var MAX_CANDLES = 200000;   // x 40 bytes = ~8 MB
  var TTL_MS = 10 * 60 * 1000, EDGE_BARS = 200;
  var cache = new Map(), total = 0, epoch = 0, slots = new Map();

  function clear() { cache.clear(); total = 0; epoch++; }

  function toCandles(a, from, to) {
    var out = new Array(to - from);
    for (var i = from, k = from * 5; i < to; i++, k += 5) {
      out[i - from] = { time: a[k], open: a[k + 1], high: a[k + 2], low: a[k + 3], close: a[k + 4] };
    }
    return out;
  }
  function expand(e) {
    return { before: toCandles(e.a, 0, e.n), after: toCandles(e.a, e.n, e.a.length / 5), target_time: e.target };
  }
  // Packed reply: per candle [time delta, open-prevClose, high-open, low-open, close-open].
  function unpack(r) {
    if (!r || !r.p) return r;
    var p = r.p, s = r.s, a = new Float64Array(p.length), t = 0, c = 0;
    for (var k = 0; k < p.length; k += 5) {
      var o = c + p[k + 1];
      t += p[k]; c = o + p[k + 4];
      a[k] = t; a[k + 1] = o / s; a[k + 2] = (o + p[k + 2]) / s; a[k + 3] = (o + p[k + 3]) / s; a[k + 4] = c / s;
    }
    return expand({ a: a, n: r.n, target: r.target_time });
  }
  function drop(key) {
    var e = cache.get(key);
    if (e) { total -= e.a.length / 5; cache.delete(key); }
  }
  function store(key, payload) {
    var list = payload.before.concat(payload.after), a = new Float64Array(list.length * 5);
    for (var i = 0, k = 0; i < list.length; i++, k += 5) {
      var x = list[i];
      a[k] = x.time; a[k + 1] = x.open; a[k + 2] = x.high; a[k + 3] = x.low; a[k + 4] = x.close;
    }
    drop(key);
    cache.set(key, { a: a, n: payload.before.length, target: payload.target_time, at: Date.now() });
    total += list.length;
    while (total > MAX_CANDLES && cache.size > 1) drop(cache.keys().next().value);
  }

  function run(slot, job) {
    var api = window.pywebview.api, at = epoch;
    var call = api.get_history_window_packed || api.get_history_window;
    call(job.tf, job.target, job.limit).then(function (reply) {
      var payload = unpack(reply);
      // Cache closed history only: a full right side that ends before the live edge.
      var after = payload && payload.after;
      if (job.key && at === epoch && after && after.length >= job.limit &&
          after[after.length - 1].time < job.lastTime - 2 * job.tf) store(job.key, payload);
      job.resolve(payload);
    }, job.reject).then(function () {
      var next = slots.get(slot);
      if (next) { slots.set(slot, null); run(slot, next); } else slots.delete(slot);
    });
  }

  // Resolves to the same shape as get_history_window(), or null when a newer
  // request of the same slot (chart) replaced this one before it was sent.
  function load(slot, tf, target, limit, lastTime) {
    var key = App.replayActive || (App.VirtualTf && App.VirtualTf.isRange(tf)) ? null : tf + "|" + target + "|" + limit;   // v249: no cache for Range (target is a raw second; its live edge can't be told from tf)
    var hit = key && cache.get(key);
    var waiting = slots.get(slot);
    if (hit && Date.now() - hit.at < TTL_MS) {
      if (waiting) { waiting.resolve(null); slots.set(slot, null); }
      cache.delete(key); cache.set(key, hit);
      return Promise.resolve(expand(hit));
    }
    return new Promise(function (resolve, reject) {
      var job = { tf: tf, target: target, limit: limit, lastTime: Number(lastTime), key: key, resolve: resolve, reject: reject };
      if (!slots.has(slot)) { slots.set(slot, null); run(slot, job); return; }
      if (waiting) waiting.resolve(null);
      slots.set(slot, job);
    });
  }

  // Index of the target candle if it is already loaded with enough data around it, else -1.
  function loadedIndex(candles, w, target, bars) {
    if (!candles || !candles.length || !w || !(bars > 0)) return -1;
    var lo = 0, hi = candles.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (candles[m].time <= target) lo = m + 1; else hi = m; }
    var i = lo - 1;
    if (i < 0 || (i === candles.length - 1 && candles[i].time !== target)) return -1;
    if (!w.exhaustedOlder && i - bars / 2 < EDGE_BARS) return -1;
    if (!w.rightIsLive && i + bars / 2 > candles.length - 1 - EDGE_BARS) return -1;
    return i;
  }

  App.HistoryCache = { load: load, loadedIndex: loadedIndex, clear: clear, epoch: function () { return epoch; } };
})();
