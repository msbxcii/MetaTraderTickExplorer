// =============================================================================
// quick-action.js — v147: Quick Action menu (radial tool picker).
// Hold the Quick Action key (default Q, re-bindable in Keyboard Shortcuts) over the chart: a pie
// menu of the drawing tools opens around the mouse. The direction the mouse moves from the opening
// point highlights a tool; releasing the key (or clicking) selects it. Releasing without moving keeps
// the current tool. Esc / window blur closes it without changing anything.
// Tools are chosen by clicking the real toolbar button, so Journal Mode / Ruler logic stay unchanged.
// =============================================================================
(function () {
  "use strict";
  var App = window.App;

  var TOOLS = [
    ["cursor", "Cursor", "cursor"], ["point", "Point", "point"], ["trend", "Trend Line", "trend"],
    ["hline", "Horizontal Line", "hline"], ["vline", "Vertical Line", "vline"], ["rect", "Rectangle", "rect"],
    ["fib", "Fib Retracement", "fib"], ["fibext", "Fib Expansion", "fibExpansion"],
  ];
  var N = TOOLS.length, R = 120, r = 34, STEP = 2 * Math.PI / N, NS = "http://www.w3.org/2000/svg";

  var mx = 0, my = 0, mbtn = 0;            // last pointer position / pressed buttons (tracked always, 3 assignments)
  var root = null, pie = null, secs = [], ics = [], labEl = null;
  var isOpen = false, hot = -1, ox = 0, oy = 0, cx0 = 0, cy0 = 0;   // v148: cx0/cy0 = on-screen centre

  window.addEventListener("pointermove", function (e) { mx = e.clientX; my = e.clientY; mbtn = e.buttons; }, true);
  window.addEventListener("pointerdown", function (e) { mx = e.clientX; my = e.clientY; mbtn = e.buttons; }, true);

  function pt(a, rad) { return [Math.cos(a) * rad, Math.sin(a) * rad]; }
  function sector(k) {
    var g = 0, c = -Math.PI / 2 + k * STEP, a0 = c - STEP / 2 + g, a1 = c + STEP / 2 - g;
    function p(a, rad) { var q = pt(a, rad); return q[0].toFixed(1) + " " + q[1].toFixed(1); }
    return "M" + p(a0, r) + " L" + p(a0, R) + " A" + R + " " + R + " 0 0 1 " + p(a1, R) +
      " L" + p(a1, r) + " A" + r + " " + r + " 0 0 0 " + p(a0, r) + "Z";   // v147: touching sectors around an empty centre
  }

  // Built once, reused on every open.
  function build() {
    root = document.createElement("div");
    root.id = "qa-menu"; root.hidden = true;
    pie = document.createElement("div"); pie.className = "qa-pie";
    var gl = document.createElement("div"); gl.className = "qa-glass"; pie.appendChild(gl);   // v147: frosted-glass ring
    var s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "qa-svg"); s.setAttribute("width", 1); s.setAttribute("height", 1);
    TOOLS.forEach(function (t, k) {
      var p = document.createElementNS(NS, "path");
      p.setAttribute("d", sector(k)); p.setAttribute("class", "qa-sec"); s.appendChild(p); secs.push(p);
    });
    pie.appendChild(s);
    TOOLS.forEach(function (t, k) {
      var q = pt(-Math.PI / 2 + k * STEP, (R + r) / 2), e = document.createElement("div");
      e.className = "qa-ic"; e.style.left = q[0] + "px"; e.style.top = q[1] + "px";
      e.innerHTML = App.Icons[t[2]] ? App.Icons[t[2]]() : ""; pie.appendChild(e); ics.push(e);
    });
    labEl = document.createElement("div"); labEl.className = "qa-lab"; labEl.style.top = (R + 14) + "px"; pie.appendChild(labEl);
    root.appendChild(pie);
    root.addEventListener("pointerdown", function (e) {   // a click also selects (and closes the menu)
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); finish(true);
    });
    root.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    document.body.appendChild(root);
  }

  function paint() {
    for (var k = 0; k < N; k++) {
      var on = k === hot;
      secs[k].classList.toggle("hot", on); ics[k].classList.toggle("hot", on);
    }
    labEl.style.visibility = hot >= 0 ? "visible" : "hidden";
    if (hot >= 0) labEl.textContent = TOOLS[hot][1];
  }

  // v148: direction is measured from the on-screen centre (the menu can be shifted away from a window edge,
  // where the mouse could not travel to the edge-side sectors); nothing is picked until the mouse moves a little.
  function pick(x, y) {
    var mx0 = x - ox, my0 = y - oy;
    if (mx0 * mx0 + my0 * my0 < 36) return -1;
    var dx = x - cx0, dy = y - cy0;
    if (dx * dx + dy * dy < r * r) return -1;
    var a = Math.atan2(dy, dx) + Math.PI / 2 + STEP / 2;
    a = (a % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    return Math.floor(a / STEP) % N;
  }

  function onMove(e) {
    var h = pick(e.clientX, e.clientY);
    if (h !== hot) { hot = h; paint(); }
  }
  function onKey(e) {   // Esc closes without selecting; swallowed so it does not also reset the tool
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  }
  function onBlur() { finish(false); }

  function open() {
    if (isOpen) return true;
    if (mbtn) return false;                                   // mouse button held (dragging / drawing)
    var el = document.elementFromPoint(mx, my);
    if (!el || !el.closest || !el.closest("#chart-container")) return false;   // only over the chart
    if (!root) build();
    ox = mx; oy = my;
    var vw = window.innerWidth, vh = window.innerHeight, mH = R + 12, mTop = R + 12, mBot = R + 48;
    var cx = Math.min(Math.max(ox, mH), Math.max(mH, vw - mH)), cy = Math.min(Math.max(oy, mTop), Math.max(mTop, vh - mBot));
    cx0 = cx; cy0 = cy;   // v148
    pie.style.transform = "translate(" + cx + "px," + cy + "px)";
    hot = -1; paint();
    root.hidden = false; isOpen = true;
    if (App.FreeCrosshair && App.FreeCrosshair.hold) App.FreeCrosshair.hold("qa", true);   // v148 Update 3
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return true;
  }

  function close() {
    if (!isOpen) return;
    isOpen = false; root.hidden = true; hot = -1;
    if (App.FreeCrosshair && App.FreeCrosshair.hold) App.FreeCrosshair.hold("qa", false);   // v148 Update 3
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onBlur);
  }

  function finish(apply) {
    if (!isOpen) return;
    var id = apply && hot >= 0 ? TOOLS[hot][0] : null;
    close();
    if (!id || (id === App.currentTool && !App.journalMode)) return;
    var b = App.dom && App.dom.toolbarEl && App.dom.toolbarEl.querySelector('[data-tool="' + id + '"]');
    if (b) b.click();
    else if (App.DrawingEngine) App.DrawingEngine.setTool(id);
  }

  App.QuickAction = {
    open: open,
    release: function () { finish(true); },
    isOpen: function () { return isOpen; },
  };
})();
