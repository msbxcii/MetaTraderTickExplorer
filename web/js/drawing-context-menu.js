// =============================================================================
// drawing-context-menu.js — right-click style/time editor panel for a
// selected drawn object.
// =============================================================================

(function () {
  "use strict";

  var App = window.App;
  var dom = App.dom;

  var TOOL_LABELS = { hline: "Horizontal Line", vline: "Vertical Line", trend: "Trend Line", rect: "Rectangle", fib: "Fib Retracement", fibext: "Fib Expansion" };

  // v38 Fix 1: Border/Fill/Middle Line color fields are now themed
  // dark swatch buttons (with an opacity slider built into the popover
  // they open) instead of native <input type="color">, which the page
  // can't restyle or add opacity to. Each keeps reading/writing `.value`
  // (hex) and `.opacity` (0-100) and firing "input"/"change" exactly like
  // a native color input used to, so the rest of this file barely changes.
  if (App.ColorField) {
    App.ColorField.attach(dom.dcmBorderColor, { opacity: true, value: "#c9a227" });
    App.ColorField.attach(dom.dcmFillColor, { opacity: true, value: "#c9a227" });
    App.ColorField.attach(dom.dcmMiddleLineColor, { opacity: true, value: "#c9a227" });
  }

  // ---- v15: rectangle box start/end time editor ---------------------------
  // Times are shown/edited in UTC to match how Lightweight Charts itself
  // labels the time axis and crosshair (it formats numeric `time` values,
  // which are Unix seconds, using UTC date parts — no local-timezone
  // shift). This uses two plain text fields (date, time) instead of the
  // native <input type="datetime-local">, which on some browsers/OS
  // locales renders an AM/PM native picker with no reliable CSS-only way
  // to force strict 24h display. Formatting/parsing stays manual with
  // UTC getters/Date.UTC(), same as before.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  // v92: fields show/accept system time; stored times stay broker time.
  function formatDatePart(ts) {
    var d = new Date((App.Tz ? App.Tz.toUser(ts) : ts) * 1000);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  function formatTimePart(ts) {
    var d = new Date((App.Tz ? App.Tz.toUser(ts) : ts) * 1000);
    return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + ":" + pad2(d.getUTCSeconds());
  }

  // Accepts "HH:MM" or "HH:MM:SS", strictly 24h (00-23), no AM/PM token.
  function parseParts(dateStr, timeStr) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || "").trim());
    if (!dm) return null;
    var tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((timeStr || "").trim());
    if (!tm) return null;
    var year = Number(dm[1]), month = Number(dm[2]), day = Number(dm[3]);
    var hh = Number(tm[1]), mm = Number(tm[2]), ss = Number(tm[3] || 0);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    if (hh > 23 || mm > 59 || ss > 59) return null;
    var ms = Date.UTC(year, month - 1, day, hh, mm, ss);
    if (isNaN(ms)) return null;
    var t = Math.round(ms / 1000);
    return App.Tz ? App.Tz.toBroker(t) : t;
  }

  // A rectangle's two stored points aren't labeled "start"/"end" — this
  // finds which one is earlier in time (box start) and which is later
  // (box end) right now, as live references into obj.points so editing
  // .time on what's returned mutates the object directly.
  function rectTimeEndpoints(obj) {
    var p0 = obj.points[0], p1 = obj.points[1];
    return p0.time <= p1.time ? { startPoint: p0, endPoint: p1 } : { startPoint: p1, endPoint: p0 };
  }

  // v143: object types already moved to the redesigned tabbed panel
  // (Style / Position / Timeframes, no Hide button). Others keep the old layout.
  var NEW_DESIGN = { rect: true, vline: true, hline: true, fib: true, trend: true, fibext: true, point: true };  // v182: point

  function showTab(name) {
    var menu = dom.contextMenuEl;
    menu.querySelectorAll(".dcm-tab").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-p") === name); });
    menu.querySelectorAll(".dcm-pane").forEach(function (p) { p.classList.toggle("on", p.getAttribute("data-p") === name); });
  }

  // v143: Top/Bottom Price of a rectangle = max/min of its two stored prices.
  function priceDecimals() { return App.priceDigits === null ? 2 : App.priceDigits; }   // v257: symbol precision
  function rectPriceString(v) { return Number(v).toFixed(priceDecimals()); }
  function syncRectPrices(obj) {
    var a = document.getElementById("dcm-rect-top"), b = document.getElementById("dcm-rect-bottom");
    if (!a || !b || !obj || obj.type !== "rect") return;
    var p0 = obj.points[0].price, p1 = obj.points[1].price;
    a.value = rectPriceString(Math.max(p0, p1));
    b.value = rectPriceString(Math.min(p0, p1));
    a.classList.remove("dcm-dt-invalid");
    b.classList.remove("dcm-dt-invalid");
  }

  // v182: Point colour swatch in the header
  var ptSw = document.getElementById("dcm-pt-color");
  if (ptSw && App.ColorField) App.ColorField.attach(ptSw, { opacity: true, value: "#2f81f7" });
  if (ptSw) {
    ptSw.addEventListener("input", function () { var o = App.activeMenuObject; if (o) { if (o.ext) o.ext.color(ptSw.value, ptSw.opacity); else App.DrawingEngine.setPointColor(o, ptSw.value, ptSw.opacity); } });
    ptSw.addEventListener("change", function () { var o = App.activeMenuObject; if (o) { if (o.ext) o.ext.colorDone(); else App.DrawingEngine.savePointColor(); } });
  }

  // v182: the locked "current" timeframe is the one of the panel the menu was opened on (Multi-Chart)
  var menuSurface = null;
  function menuTf() {
    var t = Number(menuSurface && menuSurface.getTf ? menuSurface.getTf() : App.currentTf);
    return App.VirtualTf && App.VirtualTf.isRange(t) ? 10000000 : t;  // v249: any Range tf -> the shared Range key
  }

  function openContextMenu(obj, clientX, clientY, surface) {
    menuSurface = surface || null;
    App.activeMenuObject = obj;
    var locked = !!obj.locked;
    dom.dcmTitle.textContent = (TOOL_LABELS[obj.type] || "Object") + (locked ? " — Locked" : "");
    // v33: a locked object can only be reached here (right-click, not
    // left-click — see drawing-engine.js hitTest()). It shows a minimal
    // menu with just an Unlock action instead of the full style/time
    // editor: editing style/time or deleting a locked object would be a
    // silent way around "locked", which should mean "hands off" until
    // it's explicitly unlocked again.
    dom.contextMenuEl.classList.toggle("locked-mode", locked);
    dom.contextMenuEl.classList.toggle("dcm-v2", !!NEW_DESIGN[obj.type]);  // v143
    dom.contextMenuEl.setAttribute("data-t", obj.type);  // v143
    // v143: types with no Position fields (trend) show only Style + Timeframes tabs.
    dom.contextMenuEl.toggleAttribute("data-nopos", obj.type === "trend" || obj.type === "fibext");
    showTab(obj.type === "point" ? "tf" : "style");  // v143 / v182
    if (ptSw && obj.type === "point") {  // v182
      ptSw.value = obj.style.borderColor || "#2f81f7";
      ptSw.opacity = obj.style.borderOpacity == null ? 100 : obj.style.borderOpacity;
    }
    // v37 Fix 1: header lock/hide/delete icons — reflect the object's
    // current state every time the menu (re)opens for it.
    updateHeaderButtons(obj);
    closePresetDropdown();
    closePresetSaveBox();
    // v33.2 fix 2: the same rename the Object Tree panel row offers
    // (double-click) is now also available here, since this menu is the
    // only rename entry point reachable straight from the chart itself.
    if (dom.dcmName) dom.dcmName.value = obj.name || TOOL_LABELS[obj.type] || obj.type;
    if (dom.dcmName) { var jl = !!App.journalMode; dom.dcmName.disabled = jl; dom.dcmName.style.opacity = jl ? ".7" : ""; dom.dcmName.style.color = jl ? "var(--muted)" : ""; }   // v138: Journal objects: name dim + read-only
    if (locked) {
      dom.contextMenuEl.classList.add("open");
      var lockedMenuW = dom.contextMenuEl.offsetWidth || 280;
      var lockedMenuH = dom.contextMenuEl.offsetHeight || 80;
      var lockedLeft = Math.min(clientX, window.innerWidth - lockedMenuW - 8);
      var lockedTop = Math.min(clientY, window.innerHeight - lockedMenuH - 8);
      dom.contextMenuEl.style.left = Math.max(8, lockedLeft) + "px";
      dom.contextMenuEl.style.top = Math.max(8, lockedTop) + "px";
      return;
    }
    dom.dcmBorderColor.value = obj.style.borderColor;
    dom.dcmBorderColor.opacity = obj.style.borderOpacity == null ? 100 : obj.style.borderOpacity;
    dom.dcmBorderWidth.value = String(obj.style.borderWidth);
    dom.dcmBorderStyle.value = obj.style.borderStyle || "solid";
    var isRect = obj.type === "rect";
    var isVline = obj.type === "vline";
    var isHline = obj.type === "hline";
    var isFib = obj.type === "fib";
    // v53: Fib Expansion shares the exact same Level & Description table
    // as Fib Retracement (per spec) — everywhere that section applies,
    // check isFibFamily instead of isFib alone. Fib Expansion has 3
    // stored points though, so it's deliberately left OUT of the
    // rect/fib "time from/to" editor below (that editor assumes exactly
    // 2 points via rectTimeEndpoints()) — its anchors are only editable
    // by dragging their handles on the chart itself.
    var isFibExt = obj.type === "fibext";
    var isFibFamily = isFib || isFibExt;
    // v38 Fix 1: Fill now shares Border's row — only its own swatch
    // toggles per type, there's no separate wrapping row any more.
    dom.dcmFillColor.style.display = isRect ? "" : "none";
    // v99: the panel was redesigned (Panel.html) — the Fill/Border row is
    // labelled "Line" for every non-rectangle, since there is no fill there.
    if (dom.dcmBorderLabel) dom.dcmBorderLabel.textContent = isRect ? "Fill / Border" : "Line";
    // v99: time/price rows are CSS grids now (not flex), so "" falls back to
    // the stylesheet's own display value; the whole time section is hidden
    // when none of its rows applies (trend, fib expansion).
    dom.dcmTimeFromRow.style.display = (isRect || isFib) ? "" : "none";
    dom.dcmTimeToRow.style.display = (isRect || isFib) ? "" : "none";
    dom.dcmVlineTimeRow.style.display = isVline ? "" : "none";
    // v70.3 Update 2.
    if (dom.dcmHlinePriceRow) dom.dcmHlinePriceRow.style.display = isHline ? "" : "none";
    if (dom.dcmTimeSection) dom.dcmTimeSection.style.display = (isRect || isFib || isVline || isHline) ? "" : "none";
    // v36 Fix 4: Middle Line row only applies to rectangles; its color/
    // width/type fields only make sense once it's actually enabled.
    dom.dcmMiddleLineRow.style.display = isRect ? "" : "none";
    // v47/v53: Level & Description table applies to the whole Fib family.
    if (dom.dcmFibLevelsSection) dom.dcmFibLevelsSection.style.display = isFibFamily ? "flex" : "none";
    if (isRect) {
      var ml = obj.style.middleLine || { enabled: false, style: "dashed", color: obj.style.borderColor, width: 1, opacity: 100 };
      dom.dcmMiddleLineEnabled.checked = !!ml.enabled;
      dom.dcmMiddleLineColor.value = ml.color;
      dom.dcmMiddleLineColor.opacity = ml.opacity == null ? 100 : ml.opacity;
      dom.dcmMiddleLineWidth.value = String(ml.width);
      dom.dcmMiddleLineStyle.value = ml.style;
      updateMiddleLineSubRows(true, ml.enabled);
    } else {
      updateMiddleLineSubRows(false, false);
    }
    if (isFibFamily) {
      if (dom.dcmFibEnableDescription) dom.dcmFibEnableDescription.checked = !!obj.style.showDescription;
      renderFibLevelTable(obj);
    }
    refreshPresetOptions(obj.type);
    if (isRect) {
      dom.dcmFillColor.value = obj.style.fillColor;
      dom.dcmFillColor.opacity = obj.style.fillOpacity;
    }
    var rpRows = document.getElementById("dcm-rect-price-rows");  // v143
    if (rpRows) rpRows.style.display = isRect ? "" : "none";
    if (isRect) syncRectPrices(obj);
    if (isRect || isFib) {
      var ends = rectTimeEndpoints(obj);
      dom.dcmTimeFromDate.value = formatDatePart(ends.startPoint.time);
      dom.dcmTimeFromTime.value = formatTimePart(ends.startPoint.time);
      dom.dcmTimeToDate.value = formatDatePart(ends.endPoint.time);
      dom.dcmTimeToTime.value = formatTimePart(ends.endPoint.time);
      dom.dcmTimeFromDate.classList.remove("dcm-dt-invalid");
      dom.dcmTimeFromTime.classList.remove("dcm-dt-invalid");
      dom.dcmTimeToDate.classList.remove("dcm-dt-invalid");
      dom.dcmTimeToTime.classList.remove("dcm-dt-invalid");
    }
    if (isVline) {
      dom.dcmVlineTimeDate.value = formatDatePart(obj.points[0].time);
      dom.dcmVlineTimeTime.value = formatTimePart(obj.points[0].time);
      dom.dcmVlineTimeDate.classList.remove("dcm-dt-invalid");
      dom.dcmVlineTimeTime.classList.remove("dcm-dt-invalid");
    }
    // v70.3 Update 2.
    if (isHline && dom.dcmHlinePrice) {
      dom.dcmHlinePrice.value = rectPriceString(obj.points[0].price); // v257
      dom.dcmHlinePrice.classList.remove("dcm-dt-invalid");
    }
    // v70.7 Update 1/2: Timeframes panel — refresh pill/checkbox state for
    // whichever object this menu now shows. Reads obj.timeframes without
    // materializing it (renderTimeframesPanel() itself treats a missing
    // map as "everything on"), so simply opening the menu never turns a
    // freshly-drawn object's untouched (all-visible) state into a stored
    // per-object override.
    renderTimeframesPanel(obj);
    // v108: Text section — trend / horizontal / vertical line only.
    var hasLineText = !!(App.DrawingEngine && App.DrawingEngine.supportsLineText(obj));
    if (dom.dcmTextSection) dom.dcmTextSection.style.display = hasLineText ? "flex" : "none";
    if (hasLineText) syncTextFields(obj, true);

    dom.contextMenuEl.classList.add("open");
    // Position after it's visible so we can read its real size and keep
    // it inside the viewport.
    var menuW = dom.contextMenuEl.offsetWidth || 280;
    var menuH = dom.contextMenuEl.offsetHeight || 200;
    var left = Math.min(clientX, window.innerWidth - menuW - 8);
    var top = Math.min(clientY, window.innerHeight - menuH - 8);
    dom.contextMenuEl.style.left = Math.max(8, left) + "px";
    dom.contextMenuEl.style.top = Math.max(8, top) + "px";
  }

  function closeContextMenu() {
    dom.contextMenuEl.classList.remove("open");
    dom.contextMenuEl.classList.remove("locked-mode");
    App.activeMenuObject = null;
  }

  // ---- v70.7 Update 1/2: Timeframes panel ----------------------------------
  // Groups mirror Panel.png exactly: Seconds (1s/5s/15s), Minutes (1m/5m/
  // 15m), Hours (1h/4h/1D). A group's own checkbox is pure UI reflecting
  // (and, on click, setting) all three of its member pills — there is no
  // separate "group enabled" flag stored on the object; the source of
  // truth is always the per-timeframe map itself (see drawing-engine.js's
  // isObjectVisibleAtTf()/ensureTimeframesMap()).
  var TF_GROUPS = {
    seconds: [1, 5, 15],
    minutes: [60, 180, 300, 600, 900, 1800],
    hours: [3600, 7200, 10800, 14400, 21600, 28800, 43200],
    days: [86400, 604800, 2592000],   // v235: 1D, 1w, 1M
    range: [10000000],                // v249: Fixed Range candles (one flag for all)
  };
  var tfCollapsed = false; // open by default for every object, per spec

  function tfPillEls() {
    return dom.contextMenuEl ? dom.contextMenuEl.querySelectorAll(".dcm-tf-pill") : [];
  }
  function tfGroupCheckboxEls() {
    return dom.contextMenuEl ? dom.contextMenuEl.querySelectorAll(".dcm-tf-group-checkbox") : [];
  }

  // Reads obj.timeframes (or the implicit all-on default when it hasn't
  // been touched yet) and paints every pill/checkbox to match — called
  // whenever the menu opens for a (possibly different) object.
  function renderTimeframesPanel(obj) {
    if (!dom.dcmTfSection) return;
    dom.dcmTfSection.classList.toggle("collapsed", tfCollapsed);
    var isTimeBased = obj.type === "rect" || obj.type === "trend" || obj.type === "vline" ||
      obj.type === "fib" || obj.type === "fibext" || obj.type === "hline";
    // Every drawable type can be timeframe-filtered — nothing to gate on
    // type here, unlike Border/Fill/Middle Line which only apply to some.
    void isTimeBased;
    tfPillEls().forEach(function (pill) {
      var tf = Number(pill.getAttribute("data-tf"));
      var on = App.DrawingEngine ? App.DrawingEngine.isObjectVisibleAtTf(obj, tf) : true;
      pill.classList.toggle("active", on);
      // v143: the chart's current timeframe can't be switched off.
      var isCur = tf === menuTf();
      pill.classList.toggle("dcm-tf-current", isCur);
      pill.title = isCur ? "Current timeframe - can't be turned off" : "";
    });
    tfGroupCheckboxEls().forEach(function (cb) {
      var group = cb.getAttribute("data-group");
      var tfs = TF_GROUPS[group] || [];
      var allOn = tfs.every(function (tf) {
        return App.DrawingEngine ? App.DrawingEngine.isObjectVisibleAtTf(obj, tf) : true;
      });
      cb.checked = allOn;
    });
  }

  function setTfVisible(obj, tf, on) {
    if (!App.DrawingEngine) return;
    var map = App.DrawingEngine.ensureTimeframesMap(obj);
    map[tf] = on;
  }

  // Pill click — toggles that one timeframe, then re-syncs its group's
  // checkbox (which only reflects "all three on", never sets anything
  // itself here).
  (function bindTimeframesPanel() {
    if (!dom.dcmTfSection) return;
    dom.dcmTfSection.addEventListener("click", function (evt) {
      var pill = evt.target.closest && evt.target.closest(".dcm-tf-pill");
      if (pill) {
        if (!App.activeMenuObject) return;
        var tf = Number(pill.getAttribute("data-tf"));
        var next = !pill.classList.contains("active");
        if (!next && tf === menuTf()) return;  // v143
        setTfVisible(App.activeMenuObject, tf, next);
        renderTimeframesPanel(App.activeMenuObject);
        persistChange();
        return;
      }
      var groupCb = evt.target.closest && evt.target.closest(".dcm-tf-group-checkbox");
      if (groupCb) {
        if (!App.activeMenuObject) return;
        var group = groupCb.getAttribute("data-group");
        var tfs = TF_GROUPS[group] || [];
        // Read the checkbox's own post-click state (the browser has
        // already flipped it by the time "click" fires) and apply that
        // to every timeframe in the row, per spec's two-way binding.
        var next2 = groupCb.checked;
        tfs.forEach(function (tf) {
          if (!next2 && tf === menuTf()) return;  // v143: current timeframe stays on
          setTfVisible(App.activeMenuObject, tf, next2);
        });
        renderTimeframesPanel(App.activeMenuObject);
        persistChange();
        return;
      }
      var header = evt.target.closest && evt.target.closest("#dcm-tf-header");
      if (header) {
        tfCollapsed = !tfCollapsed;
        dom.dcmTfSection.classList.toggle("collapsed", tfCollapsed);
      }
    });
    if (dom.dcmTfClockIcon && App.Icons && App.Icons.clock) dom.dcmTfClockIcon.innerHTML = App.Icons.clock();
  })();

  // ---- v108: Text section (trend / horizontal / vertical line) -------------
  // Same fields as the inline text on the chart: font size, placement
  // (Top/Middle/Bottom, hidden when the line's text sits across it) and
  // position on the line, plus the text itself. Everything edits
  // obj.lineText; the chart repaints through the engine.
  function lineTextOf(obj) {
    return obj && App.DrawingEngine && App.DrawingEngine.supportsLineText(obj) ? App.DrawingEngine.ensureLineText(obj) : null;
  }

  // `force` also refreshes a field that currently has focus (used on open).
  function syncTextFields(obj, force) {
    if (!dom.dcmTextSection || !obj || !App.DrawingEngine) return;
    var t = obj.lineText || App.DrawingEngine.defaultLineText(obj.type);
    var vert = App.DrawingEngine.isLineTextVertical(obj);
    var opts = obj.type === "hline" ? [["start", "Left"], ["end", "Right"]]
      : obj.type === "vline" ? [["start", "Top"], ["end", "Bottom"]]
      : vert ? [["start", "Top"], ["center", "Center"], ["end", "Bottom"]]
      : [["start", "Left"], ["center", "Center"], ["end", "Right"]];
    var key = opts.map(function (o) { return o[1]; }).join("|");
    if (dom.dcmTextAlign._key !== key) {
      dom.dcmTextAlign.innerHTML = opts.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + "</option>"; }).join("");
      dom.dcmTextAlign._key = key;
    }
    dom.dcmTextAlign.value = t.align;
    dom.dcmTextPlace.value = t.place;
    // v108: with no placement box (vertical text) the size box moves right,
    // directly next to the position box.
    var noPlace = vert || obj.type === "vline";
    var placeWrap = document.getElementById("dcm-text-place-wrap");
    if (placeWrap) placeWrap.style.display = noPlace ? "none" : "";
    var textRow = document.getElementById("dcm-text-row");
    if (textRow) textRow.classList.toggle("dcm-gt-nop", noPlace);
    if (force || document.activeElement !== dom.dcmTextSize) dom.dcmTextSize.value = String(t.size);
    if (force || document.activeElement !== dom.dcmTextArea) dom.dcmTextArea.value = t.text;
  }

  if (dom.dcmTextArea) {
    dom.dcmTextArea.addEventListener("input", function () {
      var t = lineTextOf(App.activeMenuObject);
      if (!t) return;
      t.text = dom.dcmTextArea.value;
      App.DrawingEngine.lineTextTouched();
    });
    dom.dcmTextArea.addEventListener("change", function () {
      if (lineTextOf(App.activeMenuObject)) persistChange();
    });
    dom.dcmTextArea.addEventListener("keydown", function (evt) { evt.stopPropagation(); });
  }
  if (dom.dcmTextSize) {
    dom.dcmTextSize.addEventListener("input", function () {
      var t = lineTextOf(App.activeMenuObject);
      if (!t) return;
      dom.dcmTextSize.value = dom.dcmTextSize.value.replace(/\D/g, "");
      var v = Number(dom.dcmTextSize.value);
      if (v >= App.DrawingEngine.LINE_TEXT_MIN && v <= App.DrawingEngine.LINE_TEXT_MAX) {
        t.size = v;
        App.DrawingEngine.lineTextTouched();
      }
    });
    dom.dcmTextSize.addEventListener("blur", function () {
      var t = lineTextOf(App.activeMenuObject);
      if (t) { dom.dcmTextSize.value = String(t.size); persistChange(); }
    });
    dom.dcmTextSize.addEventListener("keydown", function (evt) {
      evt.stopPropagation();
      var t = lineTextOf(App.activeMenuObject);
      if (!t) return;
      if (evt.key === "Enter") { dom.dcmTextSize.blur(); return; }
      if (evt.key === "ArrowUp" || evt.key === "ArrowDown") {
        evt.preventDefault();
        var lo = App.DrawingEngine.LINE_TEXT_MIN, hi = App.DrawingEngine.LINE_TEXT_MAX;
        t.size = Math.max(lo, Math.min(hi, t.size + (evt.key === "ArrowUp" ? 1 : -1)));
        dom.dcmTextSize.value = String(t.size);
        App.DrawingEngine.lineTextTouched();
      }
    });
  }
  if (dom.dcmTextPlace) dom.dcmTextPlace.addEventListener("change", function () {
    var t = lineTextOf(App.activeMenuObject);
    if (t) { t.place = dom.dcmTextPlace.value; App.DrawingEngine.rememberLineTextPos(App.activeMenuObject); persistChange(); }
  });
  if (dom.dcmTextAlign) dom.dcmTextAlign.addEventListener("change", function () {
    var t = lineTextOf(App.activeMenuObject);
    if (t) { t.align = dom.dcmTextAlign.value; App.DrawingEngine.rememberLineTextPos(App.activeMenuObject); persistChange(); }
  });

  // v40: minimal Hide/Lock/Delete menu for a right-click that landed on an
  // object which is part of a multi-selection (see drawing-engine.js's
  // contextmenu handler for the >1-selected check that routes here instead
  // of openContextMenu()). Every action below applies to the WHOLE array
  // passed in, not just the object that happened to be right-clicked.
  function openGroupContextMenu(objects, clientX, clientY) {
    closeContextMenu();
    App.groupMenuObjects = objects;
    dom.groupContextMenuEl.classList.add("open");
    var menuW = dom.groupContextMenuEl.offsetWidth || 160;
    var menuH = dom.groupContextMenuEl.offsetHeight || 110;
    var left = Math.min(clientX, window.innerWidth - menuW - 8);
    var top = Math.min(clientY, window.innerHeight - menuH - 8);
    dom.groupContextMenuEl.style.left = Math.max(8, left) + "px";
    dom.groupContextMenuEl.style.top = Math.max(8, top) + "px";
  }

  function closeGroupContextMenu() {
    if (dom.groupContextMenuEl) dom.groupContextMenuEl.classList.remove("open");
    App.groupMenuObjects = null;
  }

  if (dom.dcmgLock) dom.dcmgLock.addEventListener("click", function () {
    (App.groupMenuObjects || []).forEach(function (o) {
      if (App.DrawingEngine) App.DrawingEngine.setLocked(o, true);
    });
    if (App.ObjectsPanel) App.ObjectsPanel.refresh();
    closeGroupContextMenu();
  });
  if (dom.dcmgDelete) dom.dcmgDelete.addEventListener("click", function () {
    (App.groupMenuObjects || []).slice().forEach(function (o) {
      if (App.DrawingEngine) App.DrawingEngine.removeObject(o);
    });
    closeGroupContextMenu();
  });

  // v33: every style/time edit below is a real change to a persisted
  // object, so each one schedules a save (and refreshes the Object Tree
  // panel, in case it's showing this object). App.DrawingEngine.persistChange
  // is a no-op-safe call (see its own comment in drawing-engine.js).
  function persistChange() {
    var x = App.activeMenuObject && App.activeMenuObject.ext; if (x) { x.save(App.activeMenuObject); return; }  // v182: Journal Point
    if (App.DrawingEngine) App.DrawingEngine.persistChange();
  }

  // v36 Fix 1: any actual STYLE edit (border/fill/middle-line — never the
  // name or the time fields) also becomes that object type's new default,
  // so the next object drawn with that tool starts out looking the same.
  function persistStyleChange() {
    persistChange();
    if (App.activeMenuObject && App.StyleDefaults) {
      App.StyleDefaults.setDefaultStyle(App.activeMenuObject.type, App.activeMenuObject.style);
    }
    // V70.1 Update 2: any direct edit to color/appearance no longer
    // matches whichever preset (if any) was last applied/shown, so the
    // dropdown's label goes back to "-". applyPresetToActiveObject()
    // deliberately calls persistChange() (not this function), so picking
    // a preset itself never re-triggers this.
    setPresetDropdownLabel("-");
  }

  // v36 Fix 4: shows/hides the Middle Line's color/width/type fields —
  // only relevant for a rectangle, and only once the checkbox is on.
  // v99: with the single-row Middle Line layout from Panel.html the color/
  // width/type controls stay in place and are dimmed + disabled while the
  // box is unchecked, instead of the whole sub-row appearing/disappearing.
  function updateMiddleLineSubRows(isRect, enabled) {
    var on = !!(isRect && enabled);
    if (dom.dcmMiddleLineRow) dom.dcmMiddleLineRow.classList.toggle("is-off", !on);
    [dom.dcmMiddleLineColor, dom.dcmMiddleLineWidth, dom.dcmMiddleLineStyle].forEach(function (el) {
      if (el) el.disabled = !on;
    });
  }

  // ---- v47: Fib Retracement — Level & Description table (Update 3) ------
  // obj.style.levels is [{id, level, description}], kept in the same
  // order the user sees/edits them in (NOT re-sorted here — only the
  // canvas renderer in drawing-engine.js sorts by level for drawing). The
  // id=1 (level 0) and id=2 (level 1) rows are the two points the user
  // actually clicked to place the object — their Level number can't be
  // changed and they can't be deleted, per spec; only their Description
  // is editable.
  function isProtectedFibRow(row) {
    return row.level === 0 || row.level === 1;
  }

  function renderFibLevelTable(obj) {
    var body = dom.dcmFibTableBody;
    if (!body) return;
    body.innerHTML = "";
    (obj.style.levels || []).forEach(function (row) {
      var protectedRow = isProtectedFibRow(row);
      var rowEl = document.createElement("div");
      rowEl.className = "dcm-fib-row";

      var levelInput = document.createElement("input");
      levelInput.type = "number";
      levelInput.step = "any";
      levelInput.className = "dcm-fib-level-input";
      levelInput.value = String(row.level);
      levelInput.disabled = protectedRow;
      levelInput.addEventListener("change", function () {
        var v = parseFloat(levelInput.value);
        if (!isFinite(v)) { levelInput.value = String(row.level); return; }
        row.level = v;
        persistStyleChange();
      });

      var descInput = document.createElement("input");
      descInput.type = "text";
      descInput.className = "dcm-fib-desc-input";
      descInput.value = row.description || "";
      descInput.autocomplete = "off";
      descInput.addEventListener("change", function () {
        row.description = descInput.value;
        persistStyleChange();
      });

      var trashBtn = document.createElement("button");
      trashBtn.type = "button";
      trashBtn.className = "dcm-fib-row-trash";
      trashBtn.title = protectedRow ? "Level 0 and Level 1 can't be removed" : "Remove level";
      trashBtn.disabled = protectedRow;
      // v47.1 Update 3: the trash-can glyph read as too small/indistinct at
      // this size — a plain "X" (same glyph the panel's own close buttons
      // already use) is clearer at a glance.
      trashBtn.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
      trashBtn.addEventListener("click", function () {
        if (protectedRow || !App.activeMenuObject) return;
        var levels = App.activeMenuObject.style.levels;
        var idx = levels.indexOf(row);
        if (idx !== -1) levels.splice(idx, 1);
        renderFibLevelTable(App.activeMenuObject);
        persistStyleChange();
      });

      rowEl.appendChild(levelInput);
      rowEl.appendChild(descInput);
      rowEl.appendChild(trashBtn);
      body.appendChild(rowEl);
    });
  }

  // Update 3: a new row's Level defaults to one more than the largest
  // whole-number ("natural") level already in the table. Its Description
  // defaults follow whichever tool this is:
  //  - Fib Retracement: "TP" followed by that same whole number minus one
  //    (e.g. largest natural level being 3 makes the new row Level 4 /
  //    "TP3").
  //  - v53 Fib Expansion: "C" followed by that same whole number plus one
  //    (e.g. largest natural level being 1 — the default C2 row — makes
  //    the new row Level 2 / "C3", then Level 3 / "C4", and so on), per
  //    spec — this keeps the numbering consistent with the default E2
  //    (level 0) / C2 (level 1) naming.
  function addFibLevelRow(obj) {
    var maxNatural = 0;
    (obj.style.levels || []).forEach(function (r) {
      if (Number.isInteger(r.level) && r.level > maxNatural) maxNatural = r.level;
    });
    var newLevel = maxNatural + 1;
    var maxId = 0;
    (obj.style.levels || []).forEach(function (r) { if (r.id > maxId) maxId = r.id; });
    var desc = obj.type === "fibext" ? ("C" + (newLevel + 1)) : ("TP" + (newLevel - 1));
    obj.style.levels.push({ id: maxId + 1, level: newLevel, description: desc });
    renderFibLevelTable(obj);
    persistStyleChange();
  }

  function isFibFamilyType(type) { return type === "fib" || type === "fibext"; }

  if (dom.dcmFibAddLevel) dom.dcmFibAddLevel.addEventListener("click", function () {
    if (App.activeMenuObject && isFibFamilyType(App.activeMenuObject.type)) addFibLevelRow(App.activeMenuObject);
  });
  if (dom.dcmFibEnableDescription) dom.dcmFibEnableDescription.addEventListener("change", function () {
    if (App.activeMenuObject && isFibFamilyType(App.activeMenuObject.type)) {
      App.activeMenuObject.style.showDescription = dom.dcmFibEnableDescription.checked;
      persistStyleChange();
    }
  });

  // ---- v37 Fix 2: preset dropdown (replaces the native <select>) --------
  function closePresetDropdown() {
    if (dom.dcmPresetDropdownWrap) dom.dcmPresetDropdownWrap.classList.remove("open");
  }
  function togglePresetDropdown(evt) {
    evt.stopPropagation();
    if (!dom.dcmPresetDropdownWrap) return;
    closePresetSaveBox();
    dom.dcmPresetDropdownWrap.classList.toggle("open");
  }
  function setPresetDropdownLabel(text) {
    if (dom.dcmPresetDropdownLabel) dom.dcmPresetDropdownLabel.textContent = text;
  }

  // Rebuilds the preset dropdown list for the given object type. Each row
  // shows the preset name (click applies it to the active object) plus its
  // own trash icon (click deletes that preset outright — no need to select
  // it first).
  function refreshPresetOptions(type) {
    // V70.1 Update 1: the dropdown's placeholder text is "-" instead of
    // "Default" (there's no built-in "Default" entry in this list —
    // "Default" is just the tool's own factory look, already reachable by
    // not picking any preset at all, so labeling the placeholder "Default"
    // was misleading).
    setPresetDropdownLabel("-");
    var list = dom.dcmPresetDropdownList;
    if (!list) return;
    list.innerHTML = "";
    var presets = App.StyleDefaults ? App.StyleDefaults.listPresets(type) : [];
    if (!presets.length) {
      var empty = document.createElement("div");
      empty.className = "dcm-preset-dropdown-empty";
      empty.textContent = "No saved presets";
      list.appendChild(empty);
      return;
    }
    presets.forEach(function (p) {
      var row = document.createElement("div");
      row.className = "dcm-preset-dropdown-item";

      var nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "dcm-preset-dropdown-item-name";
      nameBtn.textContent = p.name;
      nameBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        applyPresetToActiveObject(p.id);
        setPresetDropdownLabel(p.name);
        closePresetDropdown();
      });

      // V70.1 Update 3: Modify — sits left of the trash icon. Opens the
      // same inline "save preset" box the + button does, pre-filled with
      // this row's own name, in "editing" mode (see openPresetSaveBox()/
      // commitPresetSave()) so confirming updates this exact preset
      // (name and style) instead of creating a new one. Unlike the name
      // button above, this never applies the preset to the active object.
      var modifyBtn = document.createElement("button");
      modifyBtn.type = "button";
      modifyBtn.className = "dcm-preset-dropdown-item-modify";
      modifyBtn.title = "Modify preset";
      modifyBtn.innerHTML = App.Icons.modify();
      modifyBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        openPresetSaveBox(p.name, p.id);
      });

      var trashBtn = document.createElement("button");
      trashBtn.type = "button";
      trashBtn.className = "dcm-preset-dropdown-item-trash";
      trashBtn.title = "Delete preset";
      trashBtn.innerHTML = App.Icons.trash();
      trashBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        App.StyleDefaults.deletePreset(type, p.id);
        refreshPresetOptions(type);
      });

      row.appendChild(nameBtn);
      row.appendChild(modifyBtn);
      row.appendChild(trashBtn);
      list.appendChild(row);
    });
  }

  // v36 Fix 2: applying a preset changes only the currently selected
  // object's style, immediately — it does NOT change that type's default
  // for future new objects (that only happens via Fix 1, by directly
  // editing a field).
  function applyPresetToActiveObject(presetId) {
    if (!App.activeMenuObject || !App.StyleDefaults) return;
    var style = App.StyleDefaults.getPreset(App.activeMenuObject.type, presetId);
    if (!style) return;
    App.activeMenuObject.style = style;
    // v108: a preset saved with text also creates that text (size, placement
    // and position included) on the object.
    var presetText = App.StyleDefaults.getPresetLineText ? App.StyleDefaults.getPresetLineText(App.activeMenuObject.type, presetId) : null;
    if (presetText && App.DrawingEngine && App.DrawingEngine.supportsLineText(App.activeMenuObject)) {
      App.activeMenuObject.lineText = presetText;
    }
    // Re-populate every style field from the newly applied style so the
    // panel reflects it right away.
    openContextMenuStyleFieldsOnly(App.activeMenuObject);
    persistChange();
  }

  // V70.1 Update 3: which preset (by id) the inline save box is currently
  // editing — null means the box is in plain "save a new preset" mode
  // (the + button). Set by the row's Modify icon, cleared whenever the
  // box closes.
  var editingPresetId = null;

  // ---- v37 Fix 2: inline "save preset" box (replaces window.prompt) -----
  // V70.1 Update 3: optionally opens in "editing" mode for an existing
  // preset — prefillName/targetId come from a row's Modify icon. Opening
  // it this way never touches the active object's own style (no preset
  // is applied) — it only pre-fills the name so the Check mark can commit
  // an update to that same preset instead of creating a new one.
  function openPresetSaveBox(prefillName, targetId) {
    if (!dom.dcmPresetSaveBox) return;
    closePresetDropdown();
    editingPresetId = targetId != null ? targetId : null;
    dom.dcmPresetSaveBox.classList.add("open");
    if (dom.dcmPresetSaveInput) {
      dom.dcmPresetSaveInput.value = prefillName || "";
      dom.dcmPresetSaveInput.focus();
      dom.dcmPresetSaveInput.select();
    }
  }
  function closePresetSaveBox() {
    if (dom.dcmPresetSaveBox) dom.dcmPresetSaveBox.classList.remove("open");
    editingPresetId = null;
  }
  function commitPresetSave() {
    if (!App.activeMenuObject || !App.StyleDefaults || !dom.dcmPresetSaveInput) return;
    var name = dom.dcmPresetSaveInput.value.trim();
    if (!name) { closePresetSaveBox(); return; }
    var id = App.StyleDefaults.savePreset(App.activeMenuObject.type, name, App.activeMenuObject.style, editingPresetId, App.activeMenuObject.lineText);
    closePresetSaveBox();
    if (id === null) return;
    refreshPresetOptions(App.activeMenuObject.type);
    setPresetDropdownLabel(name);
  }

  // ---- v37 Fix 1: header Lock / Hide / Delete icons ----------------------
  // Mirrors the Object Tree panel's own row buttons (same icons, same
  // active/danger styling) so an object can be locked/hidden/deleted
  // straight from the style editor without needing the tree panel open.
  function updateHeaderButtons(obj) {
    if (dom.dcmHeaderAF) {  // v133: AutoFit toggle, rectangles only
      dom.dcmHeaderAF.style.display = obj.type === "rect" ? "" : "none";
      dom.dcmHeaderAF.classList.toggle("active", !!obj.autoFit);
    }
    if (dom.dcmHeaderLock) {
      dom.dcmHeaderLock.classList.toggle("active", !!obj.locked);
      dom.dcmHeaderLock.title = obj.locked ? "Unlock" : "Lock";
      dom.dcmHeaderLock.innerHTML = obj.locked ? App.Icons.lock() : App.Icons.unlock();
    }
    if (dom.dcmHeaderHide) {
      dom.dcmHeaderHide.classList.toggle("active", !!obj.hidden);
      dom.dcmHeaderHide.title = obj.hidden ? "Show" : "Hide";
      dom.dcmHeaderHide.innerHTML = obj.hidden ? App.Icons.eyeOff() : App.Icons.eye();
    }
    if (dom.dcmHeaderDelete) {
      dom.dcmHeaderDelete.title = "Delete";
      dom.dcmHeaderDelete.innerHTML = App.Icons.trash();
    }
  }

  // Re-reads style fields into the open panel without touching position/
  // size/menu placement — used right after a preset is applied.
  function openContextMenuStyleFieldsOnly(obj) {
    dom.dcmBorderColor.value = obj.style.borderColor;
    dom.dcmBorderColor.opacity = obj.style.borderOpacity == null ? 100 : obj.style.borderOpacity;
    dom.dcmBorderWidth.value = String(obj.style.borderWidth);
    dom.dcmBorderStyle.value = obj.style.borderStyle || "solid";
    if (obj.type === "rect") {
      dom.dcmFillColor.value = obj.style.fillColor;
      dom.dcmFillColor.opacity = obj.style.fillOpacity;
      var ml = obj.style.middleLine || { enabled: false, style: "dashed", color: obj.style.borderColor, width: 1, opacity: 100 };
      dom.dcmMiddleLineEnabled.checked = !!ml.enabled;
      dom.dcmMiddleLineColor.value = ml.color;
      dom.dcmMiddleLineColor.opacity = ml.opacity == null ? 100 : ml.opacity;
      dom.dcmMiddleLineWidth.value = String(ml.width);
      dom.dcmMiddleLineStyle.value = ml.style;
      updateMiddleLineSubRows(true, ml.enabled);
    } else if (obj.type === "fib" || obj.type === "fibext") {
      if (dom.dcmFibEnableDescription) dom.dcmFibEnableDescription.checked = !!obj.style.showDescription;
      renderFibLevelTable(obj);
    }
    // v108: refresh the Text section (a preset may have set the text).
    if (App.DrawingEngine && App.DrawingEngine.supportsLineText(obj)) syncTextFields(obj, true);
  }

  // v33.2 fix 2: commit on Enter/blur, same as the panel's inline rename —
  // an empty value is ignored (keeps whatever name/default it already had)
  // rather than letting the object end up with a blank label.
  function commitNameField() {
    if (!App.activeMenuObject) return;
    var val = dom.dcmName.value.trim();
    if (val) {
      App.activeMenuObject.name = val;
      persistChange();
    } else {
      dom.dcmName.value = App.activeMenuObject.name || TOOL_LABELS[App.activeMenuObject.type] || App.activeMenuObject.type;
    }
  }
  dom.dcmName.addEventListener("change", commitNameField);
  dom.dcmName.addEventListener("keydown", function (evt) {
    if (evt.key === "Enter") { evt.preventDefault(); dom.dcmName.blur(); }
  });

  dom.dcmBorderColor.addEventListener("input", function () {
    if (App.activeMenuObject) {
      App.activeMenuObject.style.borderColor = dom.dcmBorderColor.value;
      App.activeMenuObject.style.borderOpacity = dom.dcmBorderColor.opacity;
      persistStyleChange();
    }
  });
  dom.dcmBorderWidth.addEventListener("change", function () {
    if (App.activeMenuObject) { App.activeMenuObject.style.borderWidth = Number(dom.dcmBorderWidth.value); persistStyleChange(); }
  });
  // v36 Fix 3: border line type (solid/dashed/dotted).
  dom.dcmBorderStyle.addEventListener("change", function () {
    if (App.activeMenuObject) { App.activeMenuObject.style.borderStyle = dom.dcmBorderStyle.value; persistStyleChange(); }
  });
  // v38 Fix 1: Fill's color and opacity are both set from the one themed
  // swatch/popover now — no separate opacity slider element any more.
  dom.dcmFillColor.addEventListener("input", function () {
    if (App.activeMenuObject) {
      App.activeMenuObject.style.fillColor = dom.dcmFillColor.value;
      App.activeMenuObject.style.fillOpacity = dom.dcmFillColor.opacity;
      persistStyleChange();
    }
  });

  // v36 Fix 4: Middle Line (rectangles only) — enable checkbox plus its
  // color/width/type sub-fields, all folded into obj.style.middleLine.
  function ensureMiddleLine(obj) {
    if (!obj.style.middleLine) {
      obj.style.middleLine = { enabled: false, style: "dashed", color: obj.style.borderColor, width: 1, opacity: 100 };
    }
    return obj.style.middleLine;
  }
  dom.dcmMiddleLineEnabled.addEventListener("change", function () {
    if (!App.activeMenuObject || App.activeMenuObject.type !== "rect") return;
    var ml = ensureMiddleLine(App.activeMenuObject);
    ml.enabled = dom.dcmMiddleLineEnabled.checked;
    updateMiddleLineSubRows(true, ml.enabled);
    persistStyleChange();
  });
  dom.dcmMiddleLineColor.addEventListener("input", function () {
    if (!App.activeMenuObject || App.activeMenuObject.type !== "rect") return;
    var ml = ensureMiddleLine(App.activeMenuObject);
    ml.color = dom.dcmMiddleLineColor.value;
    ml.opacity = dom.dcmMiddleLineColor.opacity;
    persistStyleChange();
  });
  dom.dcmMiddleLineWidth.addEventListener("change", function () {
    if (!App.activeMenuObject || App.activeMenuObject.type !== "rect") return;
    ensureMiddleLine(App.activeMenuObject).width = Number(dom.dcmMiddleLineWidth.value);
    persistStyleChange();
  });
  dom.dcmMiddleLineStyle.addEventListener("change", function () {
    if (!App.activeMenuObject || App.activeMenuObject.type !== "rect") return;
    ensureMiddleLine(App.activeMenuObject).style = dom.dcmMiddleLineStyle.value;
    persistStyleChange();
  });

  // v37 Fix 2: preset dropdown open/close + inline "save as" box (see the
  // functions above) — replaces the old native <select> + prompt() flow.
  if (dom.dcmPresetDropdownBtn) dom.dcmPresetDropdownBtn.addEventListener("click", togglePresetDropdown);
  document.addEventListener("click", closePresetDropdown);
  dom.dcmPresetSave.addEventListener("click", function (evt) {
    evt.stopPropagation();
    openPresetSaveBox();
  });
  if (dom.dcmPresetSaveConfirm) dom.dcmPresetSaveConfirm.addEventListener("click", function (evt) {
    evt.stopPropagation();
    commitPresetSave();
  });
  if (dom.dcmPresetSaveCancel) dom.dcmPresetSaveCancel.addEventListener("click", function (evt) {
    evt.stopPropagation();
    closePresetSaveBox();
  });
  if (dom.dcmPresetSaveInput) {
    dom.dcmPresetSaveInput.addEventListener("click", function (evt) { evt.stopPropagation(); });
    dom.dcmPresetSaveInput.addEventListener("keydown", function (evt) {
      evt.stopPropagation();
      if (evt.key === "Enter") { evt.preventDefault(); commitPresetSave(); }
      else if (evt.key === "Escape") { evt.preventDefault(); closePresetSaveBox(); }
    });
  }
  function handleTimeFromChange() {
    if (!App.activeMenuObject || (App.activeMenuObject.type !== "rect" && App.activeMenuObject.type !== "fib")) return;
    var t = parseParts(dom.dcmTimeFromDate.value, dom.dcmTimeFromTime.value);
    var valid = t !== null;
    dom.dcmTimeFromDate.classList.toggle("dcm-dt-invalid", !valid);
    dom.dcmTimeFromTime.classList.toggle("dcm-dt-invalid", !valid);
    if (!valid) return;
    rectTimeEndpoints(App.activeMenuObject).startPoint.time = t;
    if (App.DrawingEngine && App.DrawingEngine.refitAuto) App.DrawingEngine.refitAuto(App.activeMenuObject);  // v133
    syncRectPrices(App.activeMenuObject);  // v143
    persistChange();
  }
  function handleTimeToChange() {
    if (!App.activeMenuObject || (App.activeMenuObject.type !== "rect" && App.activeMenuObject.type !== "fib")) return;
    var t = parseParts(dom.dcmTimeToDate.value, dom.dcmTimeToTime.value);
    var valid = t !== null;
    dom.dcmTimeToDate.classList.toggle("dcm-dt-invalid", !valid);
    dom.dcmTimeToTime.classList.toggle("dcm-dt-invalid", !valid);
    if (!valid) return;
    rectTimeEndpoints(App.activeMenuObject).endPoint.time = t;
    if (App.DrawingEngine && App.DrawingEngine.refitAuto) App.DrawingEngine.refitAuto(App.activeMenuObject);  // v133
    syncRectPrices(App.activeMenuObject);  // v143
    persistChange();
  }
  dom.dcmTimeFromDate.addEventListener("change", handleTimeFromChange);
  dom.dcmTimeFromTime.addEventListener("change", handleTimeFromChange);
  dom.dcmTimeToDate.addEventListener("change", handleTimeToChange);
  dom.dcmTimeToTime.addEventListener("change", handleTimeToChange);
  function handleVlineTimeChange() {
    if (!App.activeMenuObject || App.activeMenuObject.type !== "vline") return;
    var t = parseParts(dom.dcmVlineTimeDate.value, dom.dcmVlineTimeTime.value);
    var valid = t !== null;
    dom.dcmVlineTimeDate.classList.toggle("dcm-dt-invalid", !valid);
    dom.dcmVlineTimeTime.classList.toggle("dcm-dt-invalid", !valid);
    if (!valid) return;
    App.activeMenuObject.points[0].time = t;
    persistChange();
  }
  dom.dcmVlineTimeDate.addEventListener("change", handleVlineTimeChange);
  dom.dcmVlineTimeTime.addEventListener("change", handleVlineTimeChange);
  // v70.3 Update 2: hline price editor, same shape as handleVlineTimeChange.
  function handleHlinePriceChange() {
    if (!dom.dcmHlinePrice || !App.activeMenuObject || App.activeMenuObject.type !== "hline") return;
    var p = parseFloat(dom.dcmHlinePrice.value);
    var valid = isFinite(p);
    dom.dcmHlinePrice.classList.toggle("dcm-dt-invalid", !valid);
    if (!valid) return;
    p = Number(rectPriceString(p)); // v257
    dom.dcmHlinePrice.value = rectPriceString(p);
    App.activeMenuObject.points[0].price = p;
    persistChange();
  }
  if (dom.dcmHlinePrice) {
    // v257: decimals beyond the symbol precision are cut while typing.
    dom.dcmHlinePrice.addEventListener("input", function () {
      var v = dom.dcmHlinePrice.value, i = v.indexOf("."), d = priceDecimals();
      if (i >= 0 && v.length - i - 1 > d) dom.dcmHlinePrice.value = v.slice(0, d ? i + 1 + d : i);
    });
    dom.dcmHlinePrice.addEventListener("change", handleHlinePriceChange);
  }

  // v143: tab bar.
  if (dom.contextMenuEl) dom.contextMenuEl.addEventListener("click", function (evt) {
    var tab = evt.target.closest && evt.target.closest(".dcm-tab");
    if (tab) showTab(tab.getAttribute("data-p"));
  });
  // v143: "All" / "Only current" quick buttons of the Timeframes tab.
  if (dom.dcmTfSection) dom.dcmTfSection.addEventListener("click", function (evt) {
    var q = evt.target.closest && evt.target.closest(".dcm-tf-qa");
    var o = App.activeMenuObject;
    if (!q || !o || !App.DrawingEngine) return;
    var all = q.getAttribute("data-q") === "all";
    Object.keys(TF_GROUPS).forEach(function (g) {
      TF_GROUPS[g].forEach(function (tf) { setTfVisible(o, tf, all || tf === menuTf()); });
    });
    renderTimeframesPanel(o);
    persistChange();
  });
  // v143: rectangle Top / Bottom Price. Manual price edits turn AutoFit off,
  // like dragging a price handle does.
  function handleRectPriceChange() {
    var o = App.activeMenuObject;
    var a = document.getElementById("dcm-rect-top"), b = document.getElementById("dcm-rect-bottom");
    if (!o || o.type !== "rect" || !a || !b) return;
    var top = Number(rectPriceString(parseFloat(a.value))), bot = Number(rectPriceString(parseFloat(b.value)));   // v257
    var okA = isFinite(top), okB = isFinite(bot);
    a.classList.toggle("dcm-dt-invalid", !okA);
    b.classList.toggle("dcm-dt-invalid", !okB);
    if (!okA || !okB) return;
    if (top < bot) { var t = top; top = bot; bot = t; }
    // keep each stored point on its own side (point 0 stays top if it was)
    var p0Top = o.points[0].price >= o.points[1].price;
    o.points[0].price = p0Top ? top : bot;
    o.points[1].price = p0Top ? bot : top;
    if (o.autoFit) { o.autoFit = false; o._afc = null; o._afx = null; updateHeaderButtons(o); }
    syncRectPrices(o);
    persistChange();
  }
  ["dcm-rect-top", "dcm-rect-bottom"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", handleRectPriceChange);
    el.addEventListener("keydown", function (evt) { evt.stopPropagation(); if (evt.key === "Enter") el.blur(); });
  });

  // v37 Fix 1: header Lock/Hide/Delete — same actions the Object Tree
  // panel's row buttons perform, now reachable from the style editor too.
  if (dom.dcmHeaderDelete) dom.dcmHeaderDelete.addEventListener("click", function (evt) {
    evt.stopPropagation();
    if (App.activeMenuObject && App.DrawingEngine) {
      var x = App.activeMenuObject.ext;  // v182
      if (x) x.remove(); else App.DrawingEngine.removeObject(App.activeMenuObject);
    }
    closeContextMenu();
  });
  if (dom.dcmHeaderAF) dom.dcmHeaderAF.addEventListener("click", function (evt) {  // v133
    evt.stopPropagation();
    var o = App.activeMenuObject;
    if (!o || o.type !== "rect" || !App.DrawingEngine) return;
    App.DrawingEngine.setAutoFit(o, !o.autoFit);
    updateHeaderButtons(o);
  });
  if (dom.dcmHeaderLock) dom.dcmHeaderLock.addEventListener("click", function (evt) {
    evt.stopPropagation();
    if (!App.activeMenuObject || !App.DrawingEngine) return;
    var next = !App.activeMenuObject.locked;
    App.DrawingEngine.setLocked(App.activeMenuObject, next);
    if (App.ObjectsPanel) App.ObjectsPanel.refresh();
    if (next) {
      // Matches the existing rule that a locked object only shows the
      // minimal Unlock menu — switch straight to that view rather than
      // leaving stale style/time fields visible for an object that's now
      // locked.
      dom.dcmTitle.textContent = (TOOL_LABELS[App.activeMenuObject.type] || "Object") + " — Locked";
      dom.contextMenuEl.classList.add("locked-mode");
    } else {
      dom.contextMenuEl.classList.remove("locked-mode");
      dom.dcmTitle.textContent = TOOL_LABELS[App.activeMenuObject.type] || "Object";
    }
    updateHeaderButtons(App.activeMenuObject);
  });
  if (dom.dcmHeaderHide) dom.dcmHeaderHide.addEventListener("click", function (evt) {
    evt.stopPropagation();
    if (!App.activeMenuObject || !App.DrawingEngine) return;
    App.DrawingEngine.setHidden(App.activeMenuObject, !App.activeMenuObject.hidden);
    if (App.ObjectsPanel) App.ObjectsPanel.refresh();
    updateHeaderButtons(App.activeMenuObject);
  });

  // v33: the locked-mode menu's only action — hands the object back to
  // ordinary left-click select/move/resize.
  dom.dcmUnlock.addEventListener("click", function () {
    if (App.activeMenuObject && App.DrawingEngine) {
      App.DrawingEngine.setLocked(App.activeMenuObject, false);
    }
    closeContextMenu();
  });

  dom.dcmClose.addEventListener("click", closeContextMenu);

  document.addEventListener("mousedown", function (evt) {
    // v99: clicks inside the color picker popover (a body-level element) are
    // not "outside" the panel that opened it.
    if (App.ColorField && App.ColorField.isPickerTarget(evt.target)) return;
    if (dom.contextMenuEl.classList.contains("open") && !dom.contextMenuEl.contains(evt.target)) {
      closeContextMenu();
    }
    if (dom.groupContextMenuEl && dom.groupContextMenuEl.classList.contains("open") &&
        !dom.groupContextMenuEl.contains(evt.target)) {
      closeGroupContextMenu();
    }
  });

  App.DrawingContextMenu = {
    open: openContextMenu,
    close: closeContextMenu,
    openGroup: openGroupContextMenu,
    closeGroup: closeGroupContextMenu,
    // v108: refresh the Text section after the chart changed the text/size.
    syncText: function () { if (App.activeMenuObject) syncTextFields(App.activeMenuObject, false); },
  };
})();
