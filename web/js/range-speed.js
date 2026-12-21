// =============================================================================
// range-speed.js - v251: "Speed" sibling window under a panel whose timeframe is Range.
// An icon left of the panel's Sync lock toggles small columns under that panel: one column per Range candle =
// seconds it took to form (next open - open; the forming candle = broker now - open).
// v252: drawn by a primitive ON the panel's own candle series (same time scale, same frame as the candles) instead
// of a second chart kept in sync - no left/right jitter when candles close (Replay fast / Live). Column color = Canvas Text.
// Cost: nothing exists while the icon is off or the panel is not Range (primitive detached, timer stopped);
// when on, values are brought up to date inside the draw (O(1) unless a candle opened/closed) and one shared
// 500 ms timer only asks for a redraw when the forming candle's seconds changed.
// =============================================================================
(function () {
  "use strict";
  var App = window.App || (window.App = {});

  var TICK_MS = 500;
  var ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 13.5h12"/><path d="M2.5 11 5.5 6.5 8.5 9.5 13.5 3.5"/></svg>';
  var insts = [];        // one per panel that has the icon
  var timer = null;
  var BOX_H = 96, MARGIN_TOP = 0.12, MARGIN_BOTTOM = 0.06;   // same look as v251: 96 px band at the bottom of the plot

  function V() { return App.VirtualTf; }
  function tfOf(i) { return i.panel.isPrimary ? App.currentTf : i.panel.tf; }
  function candlesOf(i) { return i.panel.isPrimary ? (App.candlesByTf && App.candlesByTf[App.currentTf]) : i.panel.candles; }
  function seriesOf(i) { return i.panel.isPrimary ? App.series : i.panel.series; }
  function isRangeNow(i) { var t = tfOf(i); return t !== null && t !== undefined && !!V() && V().isRange(t); }

  // ---- data ------------------------------------------------------------------
  function nowSec() {
    var cc = App.CandleCountdown;
    return cc && cc.nowSec ? cc.nowSec() : null;
  }
  // seconds a closed candle took; a hole as long as a market closure is not a speed -> NaN (no column)
  function closedVal(arr, k, gap) {
    var d = arr[k + 1].time - arr[k].time;
    return d > gap || d < 0 ? NaN : d;
  }
  // the panel's last candle is the forming one only at the live edge (not in history, not in Replay)
  function atLive(i) {
    if (App.replayActive) return false;
    var w = i.panel.isPrimary ? (App.windowByTf && App.windowByTf[App.currentTf]) : i.panel.window;
    return !!(w && w.rightIsLive);
  }

  // Brings i.vals (one number per candle index) up to date. Returns true when anything changed.
  function refreshVals(i) {
    var arr = candlesOf(i), n = arr ? arr.length : 0;
    if (!n) { if (i.n) { i.vals = []; i.n = 0; i.arr = null; return true; } return false; }
    var live = atLive(i), tf = tfOf(i), gap = V().gapMax(tf);
    var now = live ? nowSec() : null, fv = now === null ? null : Math.max(0, now - arr[n - 1].time);
    var inc = i.arr === arr && i.live === live && i.tf === tf && i.n > 0 && n >= i.n && arr[0].time === i.t0 && arr[i.n - 1].time === i.tl;
    var vals = i.vals, k;
    if (inc) {
      if (n === i.n && fv === i.fv) return false;   // nothing new
      for (k = i.n - 1; k < n - 1; k++) vals[k] = closedVal(arr, k, gap);
    } else {
      vals = new Array(n);
      for (k = 0; k < n - 1; k++) vals[k] = closedVal(arr, k, gap);
    }
    vals[n - 1] = fv === null ? NaN : fv;
    i.vals = vals;
    i.arr = arr; i.n = n; i.t0 = arr[0].time; i.tl = arr[n - 1].time; i.fv = fv; i.live = live; i.tf = tf;
    return true;
  }

  // ---- drawing (primitive on the candle series) --------------------------------
  function paint(i, target) {
    refreshVals(i);   // same frame as the candles: never one frame behind
    var vals = i.vals, n = i.n;
    if (!n || !i.panel.chart) return;
    target.useMediaCoordinateSpace(function (scope) {
      var ts = i.panel.chart.timeScale(), r = ts.getVisibleLogicalRange();
      if (!r) return;
      var a = Math.max(0, Math.floor(r.from)), b = Math.min(n - 1, Math.ceil(r.to)), k, mx = 0;
      for (k = a; k <= b; k++) if (vals[k] > mx) mx = vals[k];   // NaN never wins
      if (!(mx > 0)) return;
      var H = scope.mediaSize.height, bh = Math.min(BOX_H, H);
      var base = H - bh * MARGIN_BOTTOM, full = bh * (1 - MARGIN_TOP - MARGIN_BOTTOM);
      var x0 = ts.logicalToCoordinate(a), x1 = ts.logicalToCoordinate(a + 1);
      var sp = x0 !== null && x1 !== null ? Math.abs(x1 - x0) : 6, w = Math.max(1, Math.round(sp * 0.8));
      var ctx = scope.context;
      ctx.fillStyle = i.color;
      for (k = a; k <= b; k++) {
        var v = vals[k];
        if (!(v >= 0)) continue;
        var x = ts.logicalToCoordinate(k);
        if (x === null) continue;
        var h = Math.max(1, v / mx * full);
        ctx.fillRect(x - w / 2, base - h, w, h);
      }
    });
  }
  function makePrim(i) {
    var req = null;
    var renderer = { draw: function (target) { paint(i, target); } };
    var view = { zOrder: function () { return "top"; }, renderer: function () { return renderer; } };
    return {
      paneViews: function () { return [view]; },
      attached: function (p) { req = p && p.requestUpdate; },
      detached: function () { req = null; },
      requestUpdate: function () { if (req) req(); },
    };
  }
  function attachPrim(i) {
    var s = seriesOf(i);
    if (!s) return;
    if (i.prim && i.primSeries === s) return;
    detachPrim(i);
    try { i.prim = makePrim(i); s.attachPrimitive(i.prim); i.primSeries = s; } catch (e) { i.prim = null; i.primSeries = null; }
  }
  function detachPrim(i) {
    if (i.prim && i.primSeries) { try { i.primSeries.detachPrimitive(i.prim); } catch (e) { /* series already gone */ } }
    i.prim = null; i.primSeries = null;
  }
  function textColor(i) {
    try { return i.panel.chart.options().layout.textColor; } catch (e) { return "#888"; }
  }

  function tick() {
    var any = false;
    for (var k = 0; k < insts.length; k++) {
      var i = insts[k];
      if (!i.shown) continue;
      any = true;
      try {
        attachPrim(i);   // the series can be replaced (symbol change): follow it
        if (refreshVals(i) && i.prim) i.prim.requestUpdate();
      } catch (e) { console.error(e); }
    }
    if (!any) stopTimer();
  }
  function startTimer() { if (!timer) timer = setInterval(tick, TICK_MS); }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  // ---- show / hide -----------------------------------------------------------
  function show(i) {
    if (i.shown) return;
    i.shown = true;
    i.color = textColor(i);
    i.arr = null; i.n = 0; i.vals = [];
    attachPrim(i);
    if (i.prim) i.prim.requestUpdate();
    startTimer();
  }
  function hide(i) {
    if (!i.shown) return;
    i.shown = false;
    detachPrim(i);
    i.arr = null; i.n = 0; i.vals = [];
  }

  function sync(panel) {
    for (var k = 0; k < insts.length; k++) {
      if (panel && insts[k].panel !== panel) continue;
      if (!panel && !insts[k].panel.isPrimary) continue;
      var i = insts[k], rg = isRangeNow(i);
      i.btn.style.display = rg ? "flex" : "none";
      i.btn.classList.toggle("nolock", !!i.panel.isPrimary && (!i.panel.lockBtn || i.panel.lockBtn.style.display === "none"));
      if (rg && i.on && i.panel.chart) show(i); else hide(i);
    }
  }

  function attach(panel, host) {
    if (!panel || !host) return;
    for (var k = 0; k < insts.length; k++) if (insts[k].panel === panel) return;
    var i = { panel: panel, on: false, shown: false, prim: null, primSeries: null, vals: [], n: 0, arr: null, color: "#888" };
    i.btn = document.createElement("button");
    i.btn.type = "button";
    i.btn.className = "panel-speed-btn" + (panel.isPrimary ? " primary" : "");
    i.btn.title = "Range speed: seconds each candle took to form";
    i.btn.innerHTML = ICON;
    i.btn.style.display = "none";
    i.btn.addEventListener("click", function (e) {
      e.stopPropagation();
      i.on = !i.on;
      i.btn.classList.toggle("active", i.on);
      sync(panel);
    });
    host.appendChild(i.btn);
    insts.push(i);
    sync(panel);
  }

  function detach(panel) {
    for (var k = insts.length - 1; k >= 0; k--) {
      if (insts[k].panel !== panel) continue;
      var i = insts[k];
      i.shown = false;
      detachPrim(i);
      if (i.btn.parentNode) i.btn.parentNode.removeChild(i.btn);
      insts.splice(k, 1);
    }
  }

  // Canvas Text color = the column color
  function broadcast(opts) {
    var c = opts && opts.layout && opts.layout.textColor;
    if (!c) return;
    for (var k = 0; k < insts.length; k++) { insts[k].color = c; if (insts[k].prim) insts[k].prim.requestUpdate(); }
  }

  App.RangeSpeed = { attach: attach, detach: detach, sync: sync, broadcast: broadcast };
})();
