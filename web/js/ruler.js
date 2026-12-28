// v132: the toolbar Ruler button does the same without Shift (button -> click start -> click end).
// V82: MT5-style Ruler. Shift+Left Click on any chart panel sets the anchor
// (v89: previewed on every multi-chart panel; disabled while drawing/editing an object);
// moving the mouse shows a line + label "time, points, %"; the next Left Click
// ends it. Drawn on one lightweight overlay canvas per ruler session (only
// repainted on mousemove), clicks are swallowed so drawing tools never react.
// v132: while Market Profile is off, the Ruler also draws dynamic Fibonacci retracement levels (10%..100%).
(function () {
  "use strict";
  var App = window.App;
  var VGAP = 15;   // v257: same value as the crosshair GAP
  var r = null; // active ruler session
  var eatUntilClick = false; // swallow the rest of the start/end click
  var armed = false;         // v132: toolbar Ruler button pressed, waiting for the start click (no Shift needed)
  function notify() { document.dispatchEvent(new CustomEvent("App:rulerChanged")); }
  function setArmed(v) {
    v = !!v;
    if (armed === v) return;
    armed = v;
    document.documentElement.classList.toggle("ruler-armed", armed);
    notify();
  }
  function disarm() { setArmed(false); }
  function toggleArm() {
    if (armed) { disarm(); return; }
    if (r) stop();
    if (App.DrawingEngine && App.DrawingEngine.returnToCursor) App.DrawingEngine.returnToCursor();  // a drawing tool and the Ruler never run together
    setArmed(true);
    if (App.DrawingEngine && App.DrawingEngine.showHint && (!App.AppConfig || App.AppConfig.isToolHintEnabled())) {
      App.DrawingEngine.showHint("Click to start the ruler, click again to end it");
    }
  }

  function panelsList() {
    var list = [];
    if (App.chart && App.series && App.dom && App.dom.chartContainer) {
      list.push({ chart: App.chart, series: App.series, host: App.dom.chartContainer,
        tf: function () { return App.currentTf; },
        candles: function () { return App.candlesByTf[App.currentTf] || []; } });
    }
    var mp = App.MultiPanel && App.MultiPanel.getPanels ? App.MultiPanel.getPanels() : [];
    mp.forEach(function (p) {
      if (!p || p.isPrimary || !p.chart || !p.mount) return;
      list.push({ chart: p.chart, series: p.series, host: p.mount,
        tf: function () { return p.tf; }, candles: function () { return p.candles || []; } });
    });
    return list;
  }

  function panelAt(evt) {
    var list = panelsList();
    for (var i = 0; i < list.length; i++) {
      var h = list[i].host;
      if (!h.offsetParent) continue;
      var rc = h.getBoundingClientRect();
      var w = list[i].chart.priceScale("right").width();
      var th = list[i].chart.timeScale().height();
      if (evt.clientX >= rc.left && evt.clientX < rc.right - w &&
          evt.clientY >= rc.top && evt.clientY < rc.bottom - th) {
        return { panel: list[i], x: evt.clientX - rc.left, y: evt.clientY - rc.top };
      }
    }
    return null;
  }

  // x -> unix seconds, continuous (V82.1): fractional bar index from two bar
  // coordinates, interpolated inside the real gap to the next bar (same math
  // as free-crosshair.js), so the duration is second-accurate on any TF.
  // v89: timeAtXf keeps the fraction (used to mirror the point on the other
  // panels); timeAtX floors it exactly like before.
  function logicalAtX(panel, x) {   // v257: split out of timeAtXf
    var ts = panel.chart.timeScale();
    var ref = ts.coordinateToLogical(x);
    if (ref === null || !isFinite(ref)) return null;
    var x0 = ts.logicalToCoordinate(ref), x1 = ts.logicalToCoordinate(ref + 1);
    if (x0 === null || x1 === null || !(x1 - x0)) return null;
    return ref + (x - x0) / (x1 - x0);
  }
  function timeOfLogical(panel, logical) {
    var c = panel.candles();
    var tf = Number(panel.tf()) || 60;
    if (logical === null || !c.length) return null;
    var n = c.length, i = Math.floor(logical), f = logical - i;
    var t;
    if (App.VirtualTf && App.VirtualTf.isRange(tf)) t = App.VirtualTf.rangeTime(c, logical);   // v249: candle open, extrapolated outside
    else if (i < 0) t = App.tfAdd(Number(c[0].time), logical, tf);   // v235
    else if (i >= n - 1) t = App.tfAdd(Number(c[n - 1].time), logical - (n - 1), tf);
    else t = Number(c[i].time) + f * (Number(c[i + 1].time) - Number(c[i].time));
    return t;
  }
  function timeAtXf(panel, x) { return timeOfLogical(panel, logicalAtX(panel, x)); }

  // v89: real time -> x on ANY panel (its own candles/timeframe), used to
  // project the ruler onto the other multi-chart panels.
  function timeToLogical(panel, time) {   // v257: split out of timeToX
    var c = panel.candles(), tf = Number(panel.tf()) || 60, n = c.length;
    if (!n || time === null) return null;
    var logical;
    if (App.VirtualTf && App.VirtualTf.isRange(tf)) logical = App.VirtualTf.rangeLogical(c, time);   // v249
    else if (n === 1 || time <= c[0].time) logical = App.tfBars(c[0].time, time, tf);
    else if (time >= c[n - 1].time) logical = (n - 1) + App.tfBars(c[n - 1].time, time, tf);
    else {
      var lo = 0, hi = n - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (c[mid].time <= time) lo = mid; else hi = mid; }
      var span = c[hi].time - c[lo].time;
      logical = lo + (span > 0 ? (time - c[lo].time) / span : 0);
    }
    return logical;
  }
  function logicalX(panel, logical) {
    if (logical === null) return null;
    var ts = panel.chart.timeScale(), fl = Math.floor(logical);
    var xa = ts.logicalToCoordinate(fl);
    if (xa === null || xa === undefined) return null;
    if (logical === fl) return xa;
    var xb = ts.logicalToCoordinate(fl + 1);
    if (xb === null || xb === undefined) return null;
    return xa + (xb - xa) * (logical - fl);
  }
  function timeToX(panel, time) { return logicalX(panel, timeToLogical(panel, time)); }

  // v257: anchor x snapped to its candle on this panel (+ that candle, for the High/Low gap).
  function anchorPos(panel) {
    var c = panel.candles(), lg = r.timeF === null ? null : timeToLogical(panel, r.timeF), candle = null;
    if (lg !== null) {
      var i = Math.floor(lg + 1e-6);
      if (i >= 0 && i < c.length) { candle = c[i]; lg = i; }
    }
    return { x: logicalX(panel, lg), candle: candle };
  }

  function decimalsOf(panel, price) {
    var s;
    try { s = panel.series.priceFormatter().format(price); } catch (e) { s = String(price); }
    var d = s.indexOf(".");
    return d < 0 ? 0 : s.length - d - 1;
  }

  function fmtDuration(sec) {
    sec = Math.abs(Math.round(sec));
    var d = Math.floor(sec / 86400); sec -= d * 86400;
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (d ? d + "d " : "") + p(h) + ":" + p(m) + ":" + p(s);
  }

  // V82.1: "+" precision cursor while the ruler is active (one CSS rule, so
  // the chart's own canvases cannot override it).
  var cursorStyle = document.createElement("style");
  cursorStyle.textContent = "html.ruler-active, html.ruler-active *, html.ruler-armed, html.ruler-armed * { cursor: crosshair !important; }";
  document.head.appendChild(cursorStyle);

  // v89 Update 3: one overlay canvas per visible panel; the panel where the
  // ruler was started drives it, every other panel mirrors the same
  // (time, price) anchor/end point through its own time/price mapping.
  function makeView(p, origin) {
    var host = p.host;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    var cv = document.createElement("canvas");
    cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:6;";
    host.appendChild(cv);
    return { panel: p, cv: cv, origin: origin, dpr: 1 };
  }

  function start(hit) {
    disarm();  // v132: the armed toolbar button is used up by this start click
    document.documentElement.classList.add("ruler-active");
    if (App.MarketProfile) App.MarketProfile.hideAll();  // v132: Ruler shows only its range profile
    var views = [];
    panelsList().forEach(function (p) {
      if (!p.host.offsetParent) return; // hidden / maximized-away panel
      views.push(makeView(p, p.host === hit.panel.host));
    });
    var ov = views.filter(function (v) { return v.origin; })[0];
    var price = ov.panel.series.coordinateToPrice(hit.y);
    var lg = logicalAtX(ov.panel, hit.x), ax = hit.x;
    if (lg !== null) {   // v257: the start point snaps to the nearest candle, like the crosshair
      lg = Math.round(lg);
      var sx = logicalX(ov.panel, lg);
      if (sx !== null) ax = sx;
    }
    var t0 = timeOfLogical(ov.panel, lg);
    r = { panel: ov.panel, views: views, price: price, time: t0 === null ? null : Math.floor(t0), timeF: t0,
      x: ax, last: null, raf: false };
    var redraw = function () { if (r && r.px !== undefined && !r.raf) { r.raf = true; window.requestAnimationFrame(function () { if (!r) return; r.raf = false; draw(r.px, r.py); }); } };
    r.unsub = [];
    views.forEach(function (v) {  // v132: zoom/pan repaints the ruler at the new candle positions
      var ts = v.panel.chart.timeScale();
      ts.subscribeVisibleLogicalRangeChange(redraw);
      r.unsub.push(function () { try { ts.unsubscribeVisibleLogicalRangeChange(redraw); } catch (e) {} });
    });
    notify();  // v132: the toolbar Ruler button shows as selected while a ruler is running (also for Shift + Left Click)
    draw(hit.x, hit.y);
  }

  function resizeView(v) {
    var h = v.panel.host, dpr = window.devicePixelRatio || 1;
    v.cv.width = Math.round(h.clientWidth * dpr);
    v.cv.height = Math.round(h.clientHeight * dpr);
    v.cv.style.width = h.clientWidth + "px";
    v.cv.style.height = h.clientHeight + "px";
    v.dpr = dpr;
  }

  function stop() {
    document.documentElement.classList.remove("ruler-active");
    if (!r) return;
    r.views.forEach(function (v) { if (v.cv.parentNode) v.cv.parentNode.removeChild(v.cv); });
    if (r.unsub) r.unsub.forEach(function (f) { f(); });
    r = null;
    if (App.MarketProfile) App.MarketProfile.resetRange();  // v132
    notify();
  }

  // Paints one view: anchor cross-lines, the ruler line and the label.
  // (ax, ay) = anchor in this view's pixels, (x, y) = end point.
  function paintView(v, ax, ay, x, y, text, candle) {
    var p = v.panel, ctx = v.cv.getContext("2d");
    var W = p.host.clientWidth, H = p.host.clientHeight;
    var plotW = W - p.chart.priceScale("right").width();
    var plotH = H - p.chart.timeScale().height();
    if (v.cv.width !== Math.round(W * v.dpr) || v.cv.height !== Math.round(H * v.dpr)) resizeView(v);
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (ax === null || ay === null || x === null || y === null) return;
    var lo = p.chart.options().layout || {};
    var fs = Number(lo.fontSize) || 12;
    var ch = (p.chart.options().crosshair || {}).vertLine || {};
    var color = ch.color || lo.textColor || "#8b95a5";

    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, plotW, plotH); ctx.clip(); // keep mirrored lines off the axes
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(ay) + 0.5); ctx.lineTo(plotW, Math.round(ay) + 0.5); // anchor h-line
    var vx = Math.round(ax) + 0.5, top = plotH, bot = plotH;   // anchor v-line
    if (candle) {   // v257: same gap above High / below Low as the crosshair
      var yh = p.series.priceToCoordinate(candle.high), yl = p.series.priceToCoordinate(candle.low);
      if (yh !== null && yl !== null) { top = Math.max(0, Math.min(plotH, yh - VGAP)); bot = Math.max(0, Math.min(plotH, yl + VGAP)); }
    }
    ctx.moveTo(vx, 0); ctx.lineTo(vx, top);
    if (bot < plotH) { ctx.moveTo(vx, bot); ctx.lineTo(vx, plotH); }
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x, y); ctx.stroke(); // ruler line
    ctx.restore();

    if (!text) return;
    ctx.font = fs + "px " + App.FONT_FAMILY;
    ctx.textBaseline = "top";
    var tw = ctx.measureText(text).width, pad = 4, bh = fs + 6;
    var cx = Math.max(0, Math.min(x, plotW - 1)), cy = Math.max(0, Math.min(y, plotH - 1));
    var lx = cx + 10, ly = cy + 10;
    if (lx + tw + pad * 2 > plotW) lx = cx - 10 - tw - pad * 2;
    if (ly + bh > plotH) ly = cy - 10 - bh;
    ctx.fillStyle = ((lo.background && lo.background.color) || "#0a0e17").replace(/^rgba\((.*),[^,]+\)$/, "rgb($1)");  // v5.1.0
    ctx.globalAlpha = 0.85;
    ctx.fillRect(lx, ly, tw + pad * 2, bh);
    ctx.globalAlpha = 1;
    ctx.fillStyle = lo.textColor || "#d1d4dc";
    ctx.fillText(text, lx + pad, ly + 3);
  }

  // v132: profile bars between the two ruler times (x), over the range's Low..High (y); drawn on every timeframe (incl. 1s/5s/15s).
  function paintProfile(v, m, tF) {
    var p = v.panel;
    var xa = timeToX(p, r.timeF), xb = timeToX(p, tF);
    var yA = p.series.priceToCoordinate(m.hi), yB = p.series.priceToCoordinate(m.lo);
    if (xa === null || xb === null || yA === null || yB === null || yA === undefined || yB === undefined) return;
    var plotW = p.host.clientWidth - p.chart.priceScale("right").width();
    var plotH = p.host.clientHeight - p.chart.timeScale().height();
    var x0 = Math.min(xa, xb), w = Math.max(Math.abs(xb - xa), 12);
    var ctx = v.cv.getContext("2d");
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, plotW, plotH); ctx.clip();
    App.MarketProfile.paintBars(ctx, m.c, x0, w, yA, yB);
    ctx.restore();
  }

  // v132: dynamic Fibonacci retracement levels, shown only while Market Profile is OFF. The move runs from the
  // anchor price A to the current price B; 0% = B, 100% = A, one level every 10% from 10% to 100%
  // (price = B - (B - A) * pct). Lines span the ruler's time range; the percentages are written to the left of
  // the range's left edge (no prices). The 50% level is solid, thicker and gold. Repainted with the ruler, so it
  // follows the mouse, zoom and pan, on every panel.
  var FIB_STEP = 10, FIB_MAX = 100, FIB_KEY = "#f5b942";
  function paintFib(v, xa, xb, priceB) {
    var p = v.panel, A = r.price, B = priceB;
    if (xa === null || xb === null || xa === undefined || xb === undefined) return;
    if (!Number.isFinite(A) || !Number.isFinite(B) || A === B) return;
    var plotW = p.host.clientWidth - p.chart.priceScale("right").width();
    var plotH = p.host.clientHeight - p.chart.timeScale().height();
    var lo = p.chart.options().layout || {};
    var fs = Number(lo.fontSize) || 12;  // same size as the Ruler label = Canvas Text Size
    var ch = (p.chart.options().crosshair || {}).vertLine || {};
    var color = ch.color || lo.textColor || "#8b95a5";
    var textColor = lo.textColor || "#d1d4dc";
    var x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    if (x1 - x0 < 40) x1 = x0 + 40;  // keep the levels readable for very short ranges
    var lx = Math.max(x0 - 6, 30);   // label edge (right-aligned); stays visible near the left border
    var ctx = v.cv.getContext("2d");
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, plotW, plotH); ctx.clip();
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    // v132: when the levels are so close that the percentages would overlap, hide the percentages (lines stay).
    // Checked per view (each panel has its own price scale / zoom), so a 5s panel can show them while the 5m panel doesn't.
    var yA = p.series.priceToCoordinate(B - (B - A) * (FIB_STEP / 100));
    var yB = p.series.priceToCoordinate(B - (B - A) * (2 * FIB_STEP / 100));
    var showLabels = !(yA === null || yB === null || yA === undefined || yB === undefined) &&
      Math.abs(yB - yA) >= fs + 3;
    for (var pct = FIB_STEP; pct <= FIB_MAX; pct += FIB_STEP) {
      var y = p.series.priceToCoordinate(B - (B - A) * (pct / 100));
      if (y === null || y === undefined) continue;
      var yy = Math.round(y) + 0.5, key = (pct === 50);
      if (!showLabels && !key) continue;   // v257: crowded -> only the solid 50% line (in sync with the labels)
      if (key) { ctx.setLineDash([]); ctx.strokeStyle = FIB_KEY; ctx.lineWidth = 2; ctx.globalAlpha = 1; }
      else { ctx.setLineDash([4, 3]); ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha = 0.55; }
      ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
      ctx.globalAlpha = 1;
      if (!showLabels) continue;
      ctx.fillStyle = key ? FIB_KEY : textColor;
      ctx.font = (key ? "bold " : "") + fs + "px " + App.FONT_FAMILY;
      ctx.fillText(pct + "%", lx, yy);
    }
    ctx.restore();
  }

  function draw(x, y) {
    var o = r.panel, ov = r.views.filter(function (v) { return v.origin; })[0];
    if (!ov) return;
    var W = o.host.clientWidth, H = o.host.clientHeight;
    var plotW = W - o.chart.priceScale("right").width();
    var plotH = H - o.chart.timeScale().height();
    x = Math.min(x, plotW - 1); y = Math.min(y, plotH - 1);

    var price = o.series.coordinateToPrice(y);
    var tF = timeAtXf(o, x);
    var t = tF === null ? null : Math.floor(tF);
    var text = null;
    if (price !== null && Number.isFinite(r.price)) {
      var dec = decimalsOf(o, r.price);
      var points = Math.round((price - r.price) * Math.pow(10, dec));
      var pct = r.price ? (price - r.price) / r.price * 100 : 0;
      var dur = (t !== null && r.time !== null) ? fmtDuration(t - r.time) : "--:--:--";
      text = dur + ",  " + (points > 0 ? "+" : "") + points + " pts,  " +
        (pct > 0 ? "+" : "") + pct.toFixed(2) + "%";
    }

    // v132: Market Profile of the Ruler's own time range (1s candles), same range on every panel
    var mpr = null;
    if (t !== null && r.time !== null && App.MarketProfile && App.MarketProfile.isOn()) {
      var tA = Math.min(r.time, t), tB = Math.max(r.time, t) + 1;
      mpr = App.MarketProfile.range(tA, tB, function () { if (r && r.px !== undefined) draw(r.px, r.py); });
      if (mpr) mpr.tA = tA, mpr.tB = tB;
    }
    r.px = x; r.py = y;
    var showFib = !(App.MarketProfile && App.MarketProfile.isOn());  // v132: fib levels only while Market Profile is off
    r.views.forEach(function (v) {
      var fa, fb, a = anchorPos(v.panel);
      if (v.origin) {
        // anchor re-projected each paint so it stays glued to its price
        fa = a.x === null || a.x === undefined ? r.x : a.x; fb = x;
        paintView(v, fa, o.series.priceToCoordinate(r.price), x, y, text, a.candle);
      } else {
        var p = v.panel;
        fa = a.x; fb = timeToX(p, tF);
        paintView(v, fa, p.series.priceToCoordinate(r.price),
          fb, price === null ? null : p.series.priceToCoordinate(price), text, a.candle);
      }
      if (mpr) paintProfile(v, mpr, tF);
      if (showFib && price !== null) paintFib(v, fa, fb, price);
    });
  }

  function schedule(evt) {
    r.last = evt;
    if (r.raf) return;
    r.raf = true;
    window.requestAnimationFrame(function () {
      if (!r) return;
      r.raf = false;
      var rc = r.panel.host.getBoundingClientRect();
      draw(r.last.clientX - rc.left, r.last.clientY - rc.top);
    });
  }

  function swallow(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }

  window.addEventListener("pointerdown", function (e) {
    if (e.button !== 0) { if (r && e.button === 2) { swallow(e); stop(); } return; }
    if (r) { swallow(e); stop(); eatUntilClick = true; return; } // any left click ends the ruler
    if (!e.shiftKey && !armed) return;  // v132: Shift + Left Click, or any Left Click while the toolbar button is armed
    // v89 Update 4: while a drawing tool is armed, an object is being drawn
    // or its points are being edited, Shift+click belongs to the drawing
    // (Shift = lock price); the Ruler shortcut is disabled then.
    if (App.DrawingEngine && App.DrawingEngine.isDrawingBusy && App.DrawingEngine.isDrawingBusy(e)) return;
    var hit = panelAt(e);
    if (!hit) return;
    swallow(e);
    eatUntilClick = true;
    start(hit);
  }, true);
  // keep the chart/drawing tools from seeing the rest of the ruler clicks
  ["mousedown", "mouseup", "click", "pointerup"].forEach(function (t) {
    window.addEventListener(t, function (e) {
      if (e.button !== 0 || !eatUntilClick) return;
      swallow(e);
      if (t === "click") eatUntilClick = false;
    }, true);
  });
  window.addEventListener("pointermove", function (e) { if (r) schedule(e); }, true);
  window.addEventListener("wheel", function (e) { if (r) schedule(e); }, { capture: true, passive: true });
  window.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (r) stop(); else if (armed) disarm();  // v132: Esc also un-arms the toolbar button
  }, true);
  document.addEventListener("App:replayStarted", stop);

  App.Ruler = { stop: stop, isActive: function () { return !!r; },
    arm: toggleArm, toggleArm: toggleArm, disarm: disarm, isArmed: function () { return armed || !!r; } };
})();
