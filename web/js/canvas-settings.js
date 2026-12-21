// =============================================================================
// canvas-settings.js — v50: the Setting panel's "Canvas" tab. Lets the user
// re-theme the chart itself: Background / Crosshair (+ line style) / Text
// (+ font size) / grid lines on the left, and per-up/down Body / Borders /
// Wick candle colors on the right — matching chart-core.js's current
// hardcoded theme one-for-one, just made editable.
//
// Each color field reuses color-picker.js's swatch popover exactly as the
// drawing tool's own style editor does (App.ColorField.attach), just with
// {opacity:false} — no Opacity slider in this panel, per spec, since these
// are whole-chart surface colors rather than a drawn object's fill.
//
// v50.1 Update 1: two new checkboxes — Enable Horizontal/Vertical Grid
// Line — each checked by default, each showing its own color swatch
// (default = chart-core.js's existing grid-line color) only while checked.
// Unchecking one hides that grid line on the live chart entirely.
//
// v50.1 Update 2/3: persistence moved off plain localStorage-only onto the
// same disk-backed pattern already used for the drawing tool's style
// defaults/presets (see style-defaults.js / src/style_store.py) — this
// tab's field values AND its user-saved named presets (Update 3) are now
// persisted to <project root>/output/canvas_settings/canvas_settings.json
// via ChartBridge.get_canvas_settings/save_canvas_settings (see
// src/canvas_settings_store.py), so they survive closing and reopening the
// app rather than only living in one browser profile. localStorage is kept
// only as the same dev-mode fallback style-defaults.js uses, for whenever
// this file is opened outside pywebview (no window.pywebview.api
// available).
//
// A built-in "Default" preset is always present (not stored on disk, not
// deletable) — selecting it resets every Canvas field back to the factory
// theme chart-core.js was hardcoded with before this panel existed.
//
// v50.2 Update 1: "Enable Dark Theme" now actually does something — see
// applyDarkTheme() below. Unchecking it toggles a `light-theme` class onto
// <body>; every element in index.html is themed off shared CSS custom
// properties (var(--bg)/var(--panel)/var(--border)/var(--text)/
// var(--muted)/var(--up)/var(--down)/var(--gold)/var(--ov*)), and
// index.html's `body.light-theme` rule simply redefines them to a light,
// professional palette that mirrors Dark Mode's structure exactly (same
// contrast relationships, same accent/candle colors) — so this one class
// re-themes the entire app (Setting panel + every tab, drawing-tool
// context menu, Object Tree, Bar Replay, dropdowns) with no other file
// needing to know which theme is active. Kept scoped to the app's own UI
// chrome — it does not touch this tab's own Background/Crosshair/Text/
// Grid/Candle swatches, which stay independently user-configurable chart
// colors either way.
//
// v50.3 Update 1: every field in this tab now also reaches companion
// panels 2/3 in multi-chart mode (see companionPanels()/broadcast*()
// below and multi-panel.js's App.MultiPanel.getPanels()/applyToPanel()).
//
// v50.3 Update 2: new "Price Line" row under Crosshair — same color +
// line-style controls, applied to the live dashed price line AND its
// price-box on the axis (see applyPriceLine() / chart-core.js's
// App.priceLineTheme). The price box's own text is always forced to the
// current Background color rather than being separately configurable, per
// spec. Crosshair and Price Line also both get a minimal thickness
// (1–4px) dropdown.
//
// v50.3 Update 4: new "Selector" row under Text — a color swatch for the
// app-wide var(--gold) accent (active tabs, focus rings, selected-object
// highlight, etc.), default #E6E9EF, applied via applySelector() as a CSS
// custom property so every existing var(--gold) usage picks it up with no
// other file needing changes.
//
// V64.2: new "Daily Break" row under "Enable Ask Price" (off by default; color /
// width default to the Crosshair's; the line is always solid, V64.5) - a vertical line at the first
// candle of each trading day, painted by the drawing overlay for the visible
// range only (see drawing-engine.js, drawDailyBreaks()).
//
// V64.1: (1) "Enable Dark Theme" moved into the Chart column, directly under
// the Vertical Grid Line row. (2) New "Enable Ask Price" row under it — OFF by
// default; its color / line type / width (same defaults as Price Line) style
// the live ASK line (chart-core.js, App.askTheme); nothing is drawn while it is
// unchecked. (3) Both grid lines are OFF by default. (4) Default Text size is
// 14. The "Default" preset returns to these values. Settings saved before
// V64.1 that still hold the OLD factory values for the grid toggles / text
// size (both grids on, size 8) are moved to the new defaults once (see
// migrateOldDefaults()); anything the user customised is left alone.
//
// V70.8: the standalone "Enable Dark Theme" checkbox is gone. Dark/light now
// travels with the Canvas preset itself: the old single undeletable
// "Default" preset is replaced by four undeletable, unmodifiable built-in
// presets at the top of the Preset list — Default Dark, Default Light,
// Ivory White, Emerald Black (see BUILTIN_PRESETS below) — each carrying its
// own `darkTheme` flag, so picking one both re-themes the chart's own
// colors AND flips the app-wide light-theme/dark-theme class via the same
// applyDarkTheme() as before. DEFAULTS (the factory fallback used for a
// brand-new install and for sanitizeSettings()) now mirrors Default Dark's
// values one-for-one.
// =============================================================================

(function () {
  "use strict";

  var App = window.App;
  var dom = App.dom;

  if (!dom.canvasBgSwatch) return;

  var LOCAL_SETTINGS_KEY = "v50-canvas-settings";
  var LOCAL_PRESETS_KEY = "mt5te.canvasPresets.v1";
  var SAVE_DEBOUNCE_MS = 400;

  // Defaults mirror chart-core.js's current hardcoded theme exactly, so
  // turning this panel on changes nothing until the user actually touches
  // a control. Also doubles as the "Default" preset's contents (Update 3).
  var DEFAULTS = {
    background: "#0a0e17",
    crosshairColor: "#6b7686",
    crosshairStyle: "dotted",
    textColor: "#8b95a5",
    textSize: 14,        // V64.1 Update 4 (was 8)
    // V70.8: candle palette now matches the built-in "Default Dark" preset
    // (was #3fb68b/#e5484d).
    bodyUp: "#089981",
    bodyDown: "#f23645",
    borderUp: "#089981",
    borderDown: "#f23645",
    wickUp: "#089981",
    wickDown: "#f23645",
    darkTheme: true,
    // v50.1 Update 1: both grid lines on by default, colored the same as
    // chart-core.js's hardcoded grid color ("#161c27" for vert & horz).
    // V64.1 Update 3: both grid lines are now OFF by default (were on).
    gridHorzEnabled: false,
    gridHorzColor: "#161c27",
    gridVertEnabled: false,
    gridVertColor: "#161c27",
    // v50.3 Update 2: Price Line (the dashed live-price line + its price
    // box on the axis) gets the same color/style controls as Crosshair,
    // plus a minimal thickness setting shared by both (Update 2's last
    // sentence). The price box's TEXT is always the current Background
    // color per spec, computed fresh in applyPriceLine() rather than
    // stored here.
    priceLineColor: "#8b95a5",
    priceLineStyle: "dashed",
    priceLineWidth: 1,
    crosshairWidth: 1,
    // v107 Update 1: the "Selector" accent (--gold) is no longer a Canvas
    // setting - it is an internal theme variable (theme-colors.css), set per
    // theme in colors-mockup.html. `themeId` names the default theme whose UI
    // colors (theme-colors.css) go with this preset.
    themeId: "default-dark",
    // V64.1 Update 2: live ASK line — off by default; look defaults equal the
    // Price Line's (color / Dashed / 1px).
    askEnabled: false,
    askColor: "#8b95a5",
    askStyle: "dashed",
    askWidth: 1,
    // V64.2: Daily Break (a vertical line at the first candle of each trading
    // day) - off by default; color / width default to the Crosshair's. Solid only.
    // V70.8: color now matches "Default Dark" (was #6b7686).
    dailyBreakEnabled: true,  // v94: on by default
    dailyBreakColor: "#2c3342",
    dailyBreakWidth: 1,
    // Bumped when the factory defaults change (see migrateOldDefaults()).
    defaultsRev: 3,
  };

  // V70.8: replaces the old single undeletable "Default" preset. Four
  // built-in presets, always shown first in the Preset dropdown, never
  // deletable or modifiable (no trash/modify icons — see
  // refreshPresetOptions()). Each is a full settings object layered on top
  // of DEFAULTS via sanitizeSettings() so any field the spec didn't call
  // out (line styles/widths, Ask/Daily-Break enabled-state, text size)
  // quietly inherits the same sensible values as "Default Dark".
  var BUILTIN_PRESETS = [
    {
      id: "__default_dark__",
      name: "Dark",  // v139: renamed
      themeId: "default-dark",
      settings: {
        background: "#0a0e17",
        crosshairColor: "#6b7686",
        crosshairStyle: "solid", // v89: built-in presets use a Solid crosshair
        priceLineColor: "#8b95a5",
        textColor: "#8b95a5",
        bodyUp: "#089981", bodyDown: "#f23645",
        borderUp: "#089981", borderDown: "#f23645",
        wickUp: "#089981", wickDown: "#f23645",
        gridHorzEnabled: false, gridVertEnabled: false,
        dailyBreakEnabled: true, // v94
        askColor: "#8b95a5",
        dailyBreakColor: "#2c3342",
        darkTheme: true,
      },
    },
    {
      id: "__default_light__",
      name: "Light",  // v139: renamed
      themeId: "default-light",
      settings: {
        background: "#f5f5f5",
        crosshairColor: "#6b7686",
        crosshairStyle: "solid", // v89: built-in presets use a Solid crosshair
        priceLineColor: "#8b95a5",
        textColor: "#8b95a5",
        bodyUp: "#089981", bodyDown: "#f23645",
        borderUp: "#089981", borderDown: "#f23645",
        wickUp: "#089981", wickDown: "#f23645",
        gridHorzEnabled: false, gridVertEnabled: false,
        dailyBreakEnabled: true, // v94
        askColor: "#8b95a5",
        dailyBreakColor: "#c7c7c7",
        darkTheme: false,
      },
    },
    {
      id: "__ivory_white__",
      name: "Ivory White",
      themeId: "ivory-white",
      settings: {
        background: "#fdf5e6",
        crosshairColor: "#000000",
        crosshairStyle: "solid", // v89: built-in presets use a Solid crosshair
        priceLineColor: "#000000",
        textColor: "#292929",
        bodyUp: "#32cd32", bodyDown: "#b22222",
        borderUp: "#000000", borderDown: "#000000",
        wickUp: "#000000", wickDown: "#000000",
        gridHorzEnabled: false, gridVertEnabled: false,
        dailyBreakEnabled: true, // v94
        askColor: "#000000",
        dailyBreakColor: "#f5deb6",
        darkTheme: false,
      },
    },
    {
      id: "__emerald_black__",
      name: "Emerald Black",
      themeId: "emerald-black",
      settings: {
        background: "#11161f",
        crosshairColor: "#778899",
        crosshairStyle: "solid", // v89: built-in presets use a Solid crosshair
        priceLineColor: "#778899",
        textColor: "#778899",
        bodyUp: "#0ee715", bodyDown: "#ffffff",
        borderUp: "#0ee715", borderDown: "#ffffff",
        wickUp: "#0ee715", wickDown: "#ffffff",
        gridHorzEnabled: false, gridVertEnabled: false,
        dailyBreakEnabled: true, // v94
        askColor: "#778899",
        dailyBreakColor: "#2c3342",
        darkTheme: true,
      },
    },
  ];
  // v107 Update 2: the built-in (undeletable) default themes are designed in
  // colors-mockup.html, which exports web/js/default-themes.js
  // (App.DefaultThemes = [{id, name, base: "dark"|"light", canvas: {...}}]).
  // When that file is present it REPLACES the hardcoded list above, so any
  // number of default themes can be registered; each also has a
  // `body.theme-<id>` block in theme-colors.css for its UI colors.
  function builtinsFromThemes(list) {
    return list.map(function (t) {
      var settings = {};
      for (var k in (t.canvas || {})) settings[k] = t.canvas[k];
      settings.darkTheme = t.base !== "light";
      settings.themeId = t.id;
      return { id: "__" + String(t.id).replace(/-/g, "_") + "__", name: t.name, themeId: t.id, settings: settings };
    });
  }
  if (Array.isArray(App.DefaultThemes) && App.DefaultThemes.length) {
    BUILTIN_PRESETS = builtinsFromThemes(App.DefaultThemes);
  }
  function findBuiltinPreset(id) {
    return BUILTIN_PRESETS.filter(function (p) { return p.id === id; })[0] || null;
  }

  var LINE_STYLE_MAP = { solid: 0, dotted: 1, dashed: 2 };
  var THICKNESS_OPTIONS = [1, 2, 3, 4];

  // In-memory cache — populated synchronously from DEFAULTS/localStorage
  // for an immediate first paint, then reconciled from disk (see load(),
  // called from main.js's boot()) the moment that resolves.
  var state = cloneDefaults();
  var presetsCache = [];   // [{id, name, settings}] — "Default" is NOT in here.

  var saveTimer = null;
  var saveInFlight = false;
  var saveAgainAfterInFlight = false;

  function cloneDefaults() {
    var out = {};
    for (var k in DEFAULTS) out[k] = DEFAULTS[k];
    return out;
  }

  // V64.1: one-time move of a settings file saved before this version onto the
  // new factory defaults (grid toggles off, Text size 14). Only values that are
  // still EXACTLY the old factory values are changed, so a user who picked
  // another text size keeps it. Returns true if anything was changed.
  function migrateOldDefaults(raw) {
    if (!raw || typeof raw !== "object" || Object.keys(raw).length === 0) return false;
    if (Number(raw.defaultsRev) >= 2) return false;
    if (raw.gridHorzEnabled === true) raw.gridHorzEnabled = false;
    if (raw.gridVertEnabled === true) raw.gridVertEnabled = false;
    if (Number(raw.textSize) === 8) raw.textSize = 14;
    raw.defaultsRev = 2;
    return true;
  }

  function sanitizeSettings(raw) {
    var out = cloneDefaults();
    var s = raw && typeof raw === "object" ? raw : {};
    for (var key in DEFAULTS) {
      if (s[key] !== undefined && s[key] !== null) out[key] = s[key];
    }
    return out;
  }

  function deepCopy(obj) { return JSON.parse(JSON.stringify(obj)); }

  // ---- dev-mode fallback (no window.pywebview.api available) ------------
  function readLocalJson(key) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeLocalJson(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* best-effort */ }
  }

  // ---- v50.1: load from / save to <project root>/output/canvas_settings/
  // Mirrors style-defaults.js's load()/scheduleSave() pattern exactly.
  // v155: which BUILT-IN preset (e.g. Lavender / Amethyst) is the LightMode / DarkMode theme.
  // Stored as a hidden meta entry inside the presets list (never shown as a preset).
  var MODES_META_ID = "__modes__";
  var builtinModes = {};
  function splitPresets(list) {
    var out = [];
    builtinModes = {};
    (Array.isArray(list) ? list : []).forEach(function (p) {
      if (p && p.id === MODES_META_ID) { builtinModes = (p.modes && typeof p.modes === "object") ? p.modes : {}; }
      else out.push(p);
    });
    return out;
  }
  function presetsForSave() {
    var m = {};
    if (builtinModes.light) m.light = builtinModes.light;
    if (builtinModes.dark) m.dark = builtinModes.dark;
    return Object.keys(m).length ? presetsCache.concat([{ id: MODES_META_ID, modes: m }]) : presetsCache;
  }

  // v169: custom themes are always named "<Base theme> - <text>" (base = the default theme it was made from).
  function baseThemeName(themeId) {
    for (var i = 0; i < BUILTIN_PRESETS.length; i++) if (BUILTIN_PRESETS[i].themeId === themeId) return BUILTIN_PRESETS[i].name;
    return "";
  }
  function uniquePresetName(name, self) {
    var n = name, k = 2;
    while (presetsCache.some(function (q) { return q !== self && q.name === n; })) n = name + " " + (k++);
    return n;
  }
  function migratePresetNames() {   // v169: also renames themes saved by older versions
    var changed = false;
    presetsCache.forEach(function (p) {
      if (!p || typeof p.name !== "string") return;
      var base = baseThemeName(sanitizeSettings(p.settings).themeId);
      if (base && p.name.indexOf(base + " - ") !== 0) { p.name = uniquePresetName(base + " - " + p.name, p); changed = true; }
    });
    return changed;
  }

  function load() {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.get_canvas_settings) {
      var localRaw = readLocalJson(LOCAL_SETTINGS_KEY);
      var localMigrated = migrateOldDefaults(localRaw);
      state = sanitizeSettings(localRaw);
      presetsCache = splitPresets(readLocalJson(LOCAL_PRESETS_KEY));
      var localRenamed = migratePresetNames();
      refreshUI();
      if (localMigrated || localRenamed) persist();
      markPresetDirty();   // v169: label "<Base> - Custom" for an edited theme
      return Promise.resolve();
    }
    return window.pywebview.api.get_canvas_settings().then(function (data) {
      var diskRaw = data && data.settings;
      var diskMigrated = migrateOldDefaults(diskRaw);
      state = sanitizeSettings(diskRaw);
      presetsCache = splitPresets(data && data.presets);
      var diskRenamed = migratePresetNames();
      refreshUI();
      if (diskMigrated || diskRenamed) persist();
      markPresetDirty();   // v169
    }).catch(function (err) {
      console.error("Loading saved Canvas settings failed:", err);
    });
  }

  function doSave() {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.save_canvas_settings) {
      writeLocalJson(LOCAL_SETTINGS_KEY, state);
      writeLocalJson(LOCAL_PRESETS_KEY, presetsForSave());
      return;
    }
    saveInFlight = true;
    window.pywebview.api.save_canvas_settings({ settings: state, presets: presetsForSave() })
      .catch(function (err) {
        console.error("Saving Canvas settings failed:", err);
      }).then(function () {
        saveInFlight = false;
        if (saveAgainAfterInFlight) {
          saveAgainAfterInFlight = false;
          scheduleSave();
        }
      });
  }

  function scheduleSave() {
    if (saveInFlight) { saveAgainAfterInFlight = true; return; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, SAVE_DEBOUNCE_MS);
  }

  function flushNow() {
    clearTimeout(saveTimer);
    doSave();
  }
  window.addEventListener("beforeunload", flushNow);

  function persist() { scheduleSave(); }

  // ---- apply state to the live chart -------------------------------------
  // v50.3 Update 1: every Canvas control must also reach chart 2/3 in
  // multi-chart mode, not just the primary panel. These two helpers
  // broadcast chart-level / series-level options to App.chart/App.series
  // AND every companion panel currently on screen (App.MultiPanel.
  // getPanels() — see multi-panel.js).
  function companionPanels() {
    if (!App.MultiPanel || !App.MultiPanel.getPanels) return [];
    return App.MultiPanel.getPanels().filter(function (p) { return p && !p.isPrimary && p.chart; });
  }
  function broadcastChartOptions(opts) {
    if (App.chart) App.chart.applyOptions(opts);
    companionPanels().forEach(function (p) { p.chart.applyOptions(opts); });
    if (App.RangeSpeed) App.RangeSpeed.broadcast(opts);   // v251
  }
  function broadcastSeriesOptions(opts) {
    if (App.series) App.series.applyOptions(opts);
    companionPanels().forEach(function (p) { if (p.series) p.series.applyOptions(opts); });
  }

  // v5.1.0: see-through chart on the gradient / glass themes
  var SEE_THROUGH = {};
  function chartBg() {
    var a = SEE_THROUGH[state.themeId], m = /^#([0-9a-f]{6})$/i.exec(state.background || "");
    if (a === undefined || !m) return state.background;
    var n = parseInt(m[1], 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function applyBackground() {
    broadcastChartOptions({ layout: { background: { type: "solid", color: chartBg() } } });
  }
  function applyCrosshair() {
    var lineStyle = LINE_STYLE_MAP[state.crosshairStyle];
    if (lineStyle === undefined) lineStyle = LINE_STYLE_MAP.dotted;
    var width = Number(state.crosshairWidth) || 1;
    broadcastChartOptions({
      crosshair: {
        vertLine: { color: state.crosshairColor, style: lineStyle, width: width },
        horzLine: { color: state.crosshairColor, style: lineStyle, width: width },
      },
    });
  }
  function applyText() {
    broadcastChartOptions({ layout: { textColor: state.textColor, fontSize: Number(state.textSize) } });
  }
  function applyCandles() {
    broadcastSeriesOptions({
      upColor: state.bodyUp,
      downColor: state.bodyDown,
      borderUpColor: state.borderUp,
      borderDownColor: state.borderDown,
      wickUpColor: state.wickUp,
      wickDownColor: state.wickDown,
    });
  }
  // v50.2 Update 1: each grid line's `visible` follows its checkbox, and
  // its color follows its own swatch while enabled.
  function applyGrid() {
    broadcastChartOptions({
      grid: {
        horzLines: { color: state.gridHorzColor, visible: !!state.gridHorzEnabled },
        vertLines: { color: state.gridVertColor, visible: !!state.gridVertEnabled },
      },
    });
  }
  // v50.3 Update 2: Price Line — color/style/width, plus the price box's
  // text forced to always equal the current Background color (per spec).
  // App.priceLineTheme/App.priceLineOptionsFromTheme() live in chart-
  // core.js so both the primary panel's price line (created lazily on
  // first live tick) and every companion panel's own price line (multi-
  // panel.js) can build identical options, even for a line created AFTER
  // this runs.
  function applyPriceLine() {
    App.priceLineTheme = {
      color: state.priceLineColor,
      style: state.priceLineStyle,
      width: Number(state.priceLineWidth) || 1,
      textColor: state.background,
    };
    var opts = App.priceLineOptionsFromTheme();
    if (App.livePriceLine) App.livePriceLine.applyOptions(opts);
    companionPanels().forEach(function (p) { if (p.priceLine) p.priceLine.applyOptions(opts); });
  }
  // V64.1 Update 2: the live ASK line — on/off + its own color / line type /
  // width (no axis label). chart-core.js's syncAskLine() creates, restyles or
  // removes the lines on every panel.
  function applyAsk() {
    App.askTheme = {
      enabled: !!state.askEnabled,
      color: state.askColor,
      style: state.askStyle,
      width: Number(state.askWidth) || 1,
    };
    if (App.ChartCore && App.ChartCore.syncAskLine) App.ChartCore.syncAskLine();
  }
  // V64.2: Daily Break. The line is painted by the drawing overlay itself
  // (drawing-engine.js, App.dailyBreak) and only for the visible range, so all
  // this has to do is publish the look and ask for one repaint.
  function applyDailyBreak() {
    App.dailyBreak = {
      enabled: !!state.dailyBreakEnabled,
      color: state.dailyBreakColor,
      width: Number(state.dailyBreakWidth) || 1,
    };
    if (App.DrawingEngine && App.DrawingEngine.requestRender) App.DrawingEngine.requestRender();
  }
  // v50.2 Update 1: applies/removes the `light-theme` class on <body> —
  // every element in index.html is themed off the var(--bg)/var(--panel)/
  // var(--border)/var(--text)/var(--muted)/var(--ov*) custom properties
  // (see index.html's `body.light-theme` rule), so toggling this one
  // class re-themes the entire app (Setting panel, drawing-tool context
  // menu, Object Tree, Bar Replay, dropdowns, etc.) in one place — no
  // other file needs to know which theme is active.
  function applyDarkTheme() {
    document.body.classList.toggle("light-theme", !state.darkTheme);
    // v107: extra default themes (theme-colors.css `body.theme-<id>` blocks).
    var cls = document.body.classList, rm = [];
    for (var i = 0; i < cls.length; i++) if (cls[i].indexOf("theme-") === 0) rm.push(cls[i]);
    rm.forEach(function (c) { cls.remove(c); });
    var id = state.themeId;
    var known = (App.DefaultThemes || []).some(function (t) { return t.id === id; });   // removed themes: no class
    if (id && known && id !== "default-dark" && id !== "default-light") cls.add("theme-" + id);
    applyScaleBorders();
  }

  // Price/time axis divider lines follow the app's --border (same as the tab dividers).
  function scaleBorderColor() {
    return (getComputedStyle(document.body).getPropertyValue("--border") || "").trim() || "#1e2531";
  }
  function applyScaleBorders() {
    var c = scaleBorderColor();
    broadcastChartOptions({ rightPriceScale: { borderColor: c }, timeScale: { borderColor: c } });
  }

  // Applies every field to the live chart at once — used at startup (see
  // main.js, called right after App.ChartCore.init()) since the color
  // swatches/selects below are wired up long before App.chart exists.
  function applyAll() {
    applyBackground();
    applyCrosshair();
    applyText();
    applyCandles();
    applyGrid();
    applyDarkTheme();
    applyPriceLine();
    applyAsk();
    applyDailyBreak();
  }

  // v50.3 Update 1: called by multi-panel.js right after a new companion
  // panel (2 or 3) is created, so it immediately picks up whatever Canvas
  // settings are already in effect this session instead of briefly
  // showing the factory theme. Applies every per-panel-relevant field;
  // background/text/grid/dark-theme/selector are already global (chart-
  // level options + CSS vars) and don't need a per-panel path.
  function applyToPanel(panel) {
    if (!panel || !panel.chart) return;
    var lineStyle = LINE_STYLE_MAP[state.crosshairStyle];
    if (lineStyle === undefined) lineStyle = LINE_STYLE_MAP.dotted;
    var crosshairWidth = Number(state.crosshairWidth) || 1;
    panel.chart.applyOptions({
      rightPriceScale: { borderColor: scaleBorderColor() },
      timeScale: { borderColor: scaleBorderColor() },
      layout: {
        background: { type: "solid", color: chartBg() },
        textColor: state.textColor,
        fontSize: Number(state.textSize),
      },
      grid: {
        horzLines: { color: state.gridHorzColor, visible: !!state.gridHorzEnabled },
        vertLines: { color: state.gridVertColor, visible: !!state.gridVertEnabled },
      },
      crosshair: {
        vertLine: { color: state.crosshairColor, style: lineStyle, width: crosshairWidth },
        horzLine: { color: state.crosshairColor, style: lineStyle, width: crosshairWidth },
      },
    });
    if (panel.series) {
      panel.series.applyOptions({
        upColor: state.bodyUp,
        downColor: state.bodyDown,
        borderUpColor: state.borderUp,
        borderDownColor: state.borderDown,
        wickUpColor: state.wickUp,
        wickDownColor: state.wickDown,
      });
    }
    if (panel.priceLine) panel.priceLine.applyOptions(App.priceLineOptionsFromTheme());
    if (panel.askLine) panel.askLine.applyOptions(App.askLineOptionsFromTheme());
  }

  // ---- UI wiring ----------------------------------------------------------
  function attachSwatch(el, key, onApply) {
    App.ColorField.attach(el, { opacity: false, value: state[key] });
    el.value = state[key];
    el.addEventListener("input", function () {
      state[key] = el.value;
      onApply();
      markPresetDirty();
    });
    el.addEventListener("change", function () {
      state[key] = el.value;
      onApply();
      markPresetDirty();
      persist();
    });
  }

  attachSwatch(dom.canvasBgSwatch, "background", applyBackground);
  attachSwatch(dom.canvasCrosshairSwatch, "crosshairColor", applyCrosshair);
  attachSwatch(dom.canvasTextSwatch, "textColor", applyText);
  attachSwatch(dom.canvasBodyUpSwatch, "bodyUp", applyCandles);
  attachSwatch(dom.canvasBodyDownSwatch, "bodyDown", applyCandles);
  attachSwatch(dom.canvasBorderUpSwatch, "borderUp", applyCandles);
  attachSwatch(dom.canvasBorderDownSwatch, "borderDown", applyCandles);
  attachSwatch(dom.canvasWickUpSwatch, "wickUp", applyCandles);
  attachSwatch(dom.canvasWickDownSwatch, "wickDown", applyCandles);
  if (dom.canvasGridHorzSwatch) attachSwatch(dom.canvasGridHorzSwatch, "gridHorzColor", applyGrid);
  if (dom.canvasGridVertSwatch) attachSwatch(dom.canvasGridVertSwatch, "gridVertColor", applyGrid);
  // v50.3 Update 2: Price Line color swatch. Its box-text color always
  // tracks Background (see applyPriceLine()), so there's no separate
  // swatch for it.
  if (dom.canvasPriceLineSwatch) attachSwatch(dom.canvasPriceLineSwatch, "priceLineColor", applyPriceLine);
  // V64.1 Update 2: Ask Price color swatch.
  if (dom.canvasAskSwatch) attachSwatch(dom.canvasAskSwatch, "askColor", applyAsk);
  // V64.2: Daily Break color swatch.
  if (dom.canvasDailyBreakSwatch) attachSwatch(dom.canvasDailyBreakSwatch, "dailyBreakColor", applyDailyBreak);
  // Background also drives the Price Line's box-text color, so re-apply
  // the Price Line any time Background changes.
  if (dom.canvasBgSwatch) {
    dom.canvasBgSwatch.addEventListener("input", applyPriceLine);
    dom.canvasBgSwatch.addEventListener("change", applyPriceLine);
  }

  // Crosshair line-style dropdown — default Dotted per spec.
  dom.canvasCrosshairStyle.value = state.crosshairStyle;
  dom.canvasCrosshairStyle.addEventListener("change", function () {
    state.crosshairStyle = dom.canvasCrosshairStyle.value;
    applyCrosshair();
    markPresetDirty();
    persist();
  });

  // v50.3 Update 2: Price Line line-style dropdown — same options/default
  // (Dashed, matching the pre-v50.3 hardcoded line) as Crosshair's.
  if (dom.canvasPriceLineStyle) {
    dom.canvasPriceLineStyle.value = state.priceLineStyle;
    dom.canvasPriceLineStyle.addEventListener("change", function () {
      state.priceLineStyle = dom.canvasPriceLineStyle.value;
      applyPriceLine();
      markPresetDirty();
      persist();
    });
  }

  // v50.3 Update 2: minimal thickness dropdowns for Crosshair and Price
  // Line (1–4px).
  function buildThicknessSelect(selectEl) {
    if (!selectEl) return;
    THICKNESS_OPTIONS.forEach(function (px) {
      var opt = document.createElement("option");
      opt.value = String(px);
      opt.textContent = px + "px";
      selectEl.appendChild(opt);
    });
  }
  buildThicknessSelect(dom.canvasCrosshairWidth);
  if (dom.canvasCrosshairWidth) {
    dom.canvasCrosshairWidth.value = String(state.crosshairWidth);
    dom.canvasCrosshairWidth.addEventListener("change", function () {
      state.crosshairWidth = Number(dom.canvasCrosshairWidth.value);
      applyCrosshair();
      markPresetDirty();
      persist();
    });
  }
  buildThicknessSelect(dom.canvasAskWidth);
  if (dom.canvasAskWidth) {
    dom.canvasAskWidth.value = String(state.askWidth);
    dom.canvasAskWidth.addEventListener("change", function () {
      state.askWidth = Number(dom.canvasAskWidth.value);
      applyAsk();
      markPresetDirty();
      persist();
    });
  }
  if (dom.canvasAskStyle) {
    dom.canvasAskStyle.value = state.askStyle;
    dom.canvasAskStyle.addEventListener("change", function () {
      state.askStyle = dom.canvasAskStyle.value;
      applyAsk();
      markPresetDirty();
      persist();
    });
  }
  if (dom.canvasAskCheckbox) {
    dom.canvasAskCheckbox.checked = !!state.askEnabled;
    dom.canvasAskCheckbox.addEventListener("change", function () {
      state.askEnabled = dom.canvasAskCheckbox.checked;
      applyAsk();
      markPresetDirty();
      persist();
    });
  }
  buildThicknessSelect(dom.canvasDailyBreakWidth);
  if (dom.canvasDailyBreakWidth) {
    dom.canvasDailyBreakWidth.value = String(state.dailyBreakWidth);
    dom.canvasDailyBreakWidth.addEventListener("change", function () {
      state.dailyBreakWidth = Number(dom.canvasDailyBreakWidth.value);
      applyDailyBreak();
      markPresetDirty();
      persist();
    });
  }
  if (dom.canvasDailyBreakCheckbox) {
    dom.canvasDailyBreakCheckbox.checked = !!state.dailyBreakEnabled;
    dom.canvasDailyBreakCheckbox.addEventListener("change", function () {
      state.dailyBreakEnabled = dom.canvasDailyBreakCheckbox.checked;
      applyDailyBreak();
      markPresetDirty();
      persist();
    });
  }
  buildThicknessSelect(dom.canvasPriceLineWidth);
  if (dom.canvasPriceLineWidth) {
    dom.canvasPriceLineWidth.value = String(state.priceLineWidth);
    dom.canvasPriceLineWidth.addEventListener("change", function () {
      state.priceLineWidth = Number(dom.canvasPriceLineWidth.value);
      applyPriceLine();
      markPresetDirty();
      persist();
    });
  }

  // Text font-size dropdown, built once here rather than hardcoded in
  // index.html so the option list stays in one place.
  var TEXT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20];
  TEXT_SIZES.forEach(function (size) {
    var opt = document.createElement("option");
    opt.value = String(size);
    opt.textContent = String(size);
    dom.canvasTextSize.appendChild(opt);
  });
  dom.canvasTextSize.value = String(state.textSize);
  dom.canvasTextSize.addEventListener("change", function () {
    state.textSize = Number(dom.canvasTextSize.value);
    applyText();
    markPresetDirty();
    persist();
  });

  // V70.8: no more standalone checkbox — state.darkTheme now only ever
  // changes as part of applying a preset (see applyPreset()). Just apply
  // whatever was loaded/defaulted so the app-wide theme class is correct
  // on first paint.
  applyDarkTheme();

  // v50.1 Update 1: grid-line enable checkboxes — toggling one hides/shows
  // its swatch and immediately hides/shows that grid line on the chart.
  function wireGridCheckbox(checkboxEl, swatchEl, stateKey) {
    if (!checkboxEl) return;
    checkboxEl.checked = !!state[stateKey];
    checkboxEl.addEventListener("change", function () {
      state[stateKey] = checkboxEl.checked;
      applyGrid();
      markPresetDirty();
      persist();
    });
  }
  wireGridCheckbox(dom.canvasGridHorzCheckbox, dom.canvasGridHorzSwatch, "gridHorzEnabled");
  wireGridCheckbox(dom.canvasGridVertCheckbox, dom.canvasGridVertSwatch, "gridVertEnabled");

  // Re-paints every control from the current `state`/`presetsCache` — used
  // both right after load() resolves (disk settings may differ from the
  // DEFAULTS the controls were first wired up with) and after a preset is
  // applied.
  function refreshUI() {
    // Each swatch's `.value` setter (see color-picker.js's attach()) both
    // updates its internal state and repaints the swatch fill, so a plain
    // assignment is enough to reflect a freshly loaded/applied state.
    if (dom.canvasBgSwatch) dom.canvasBgSwatch.value = state.background;
    if (dom.canvasCrosshairSwatch) dom.canvasCrosshairSwatch.value = state.crosshairColor;
    if (dom.canvasTextSwatch) dom.canvasTextSwatch.value = state.textColor;
    if (dom.canvasBodyUpSwatch) dom.canvasBodyUpSwatch.value = state.bodyUp;
    if (dom.canvasBodyDownSwatch) dom.canvasBodyDownSwatch.value = state.bodyDown;
    if (dom.canvasBorderUpSwatch) dom.canvasBorderUpSwatch.value = state.borderUp;
    if (dom.canvasBorderDownSwatch) dom.canvasBorderDownSwatch.value = state.borderDown;
    if (dom.canvasWickUpSwatch) dom.canvasWickUpSwatch.value = state.wickUp;
    if (dom.canvasWickDownSwatch) dom.canvasWickDownSwatch.value = state.wickDown;
    if (dom.canvasGridHorzSwatch) dom.canvasGridHorzSwatch.value = state.gridHorzColor;
    if (dom.canvasGridVertSwatch) dom.canvasGridVertSwatch.value = state.gridVertColor;
    if (dom.canvasCrosshairStyle) dom.canvasCrosshairStyle.value = state.crosshairStyle;
    if (dom.canvasTextSize) dom.canvasTextSize.value = String(state.textSize);
    if (dom.canvasPriceLineSwatch) dom.canvasPriceLineSwatch.value = state.priceLineColor;
    if (dom.canvasPriceLineStyle) dom.canvasPriceLineStyle.value = state.priceLineStyle;
    if (dom.canvasCrosshairWidth) dom.canvasCrosshairWidth.value = String(state.crosshairWidth);
    if (dom.canvasPriceLineWidth) dom.canvasPriceLineWidth.value = String(state.priceLineWidth);
    if (dom.canvasAskSwatch) dom.canvasAskSwatch.value = state.askColor;
    if (dom.canvasAskStyle) dom.canvasAskStyle.value = state.askStyle;
    if (dom.canvasAskWidth) dom.canvasAskWidth.value = String(state.askWidth);
    if (dom.canvasAskCheckbox) dom.canvasAskCheckbox.checked = !!state.askEnabled;
    if (dom.canvasDailyBreakSwatch) dom.canvasDailyBreakSwatch.value = state.dailyBreakColor;
    if (dom.canvasDailyBreakWidth) dom.canvasDailyBreakWidth.value = String(state.dailyBreakWidth);
    if (dom.canvasDailyBreakCheckbox) dom.canvasDailyBreakCheckbox.checked = !!state.dailyBreakEnabled;
    if (dom.canvasGridHorzCheckbox) {
      dom.canvasGridHorzCheckbox.checked = !!state.gridHorzEnabled;
    }
    if (dom.canvasGridVertCheckbox) {
      dom.canvasGridVertCheckbox.checked = !!state.gridVertEnabled;
    }
    applyAll();
    refreshPresetOptions();
  }

  // ---- v50.1 Update 3: named Canvas presets --------------------------------

  function closePresetDropdown() {
    if (dom.canvasPresetDropdownWrap) dom.canvasPresetDropdownWrap.classList.remove("open");
  }
  function togglePresetDropdown(evt) {
    if (evt) evt.stopPropagation();
    if (!dom.canvasPresetDropdownWrap) return;
    closePresetSaveBox();
    dom.canvasPresetDropdownWrap.classList.toggle("open");
    if (dom.canvasPresetDropdownWrap.classList.contains("open")) scrollPresetListToActive();
  }
  // Which preset (id) was last picked / is current; the list opens scrolled to it.
  var activePresetId = null;
  function scrollPresetListToActive() {
    var list = dom.canvasPresetDropdownList;
    if (!list) return;
    var go = function () {
      var row = list.querySelector(".canvas-preset-dropdown-item.active");
      list.scrollTop = row ? row.offsetTop : 0;
    };
    // after settings-panel.js has placed/sized the list
    if (window.requestAnimationFrame) window.requestAnimationFrame(go); else go();
  }
  function allPresetIds() {
    return BUILTIN_PRESETS.map(function (b) { return b.id; }).concat(presetsCache.map(function (p) { return p.id; }));
  }
  function setPresetDropdownLabel(text) {
    if (dom.canvasPresetDropdownLabel) dom.canvasPresetDropdownLabel.textContent = text;
  }

  // V70.1 Update 2: any direct edit to a Canvas field no longer matches
  // whichever preset (if any) was last applied/shown, so the dropdown's
  // placeholder goes back to "-". Called only from the real field-change
  // listeners below — never from applyPreset()/deletePreset()/
  // commitPresetSave(), so picking, saving or deleting a preset itself
  // never re-triggers this.
  function markPresetDirty() {
    // v121: label shows the preset name again when the settings match one exactly
    if (markRaf) return;
    var run = function () { markRaf = 0; var b = baseThemeName(state.themeId); setPresetDropdownLabel(matchingPresetName() || (b ? b + " - Custom" : "-")); };
    markRaf = window.requestAnimationFrame ? window.requestAnimationFrame(run) : (run(), 0);
  }
  var markRaf = 0;
  function sigOf(o) {
    return JSON.stringify(Object.keys(o).sort().map(function (k) {
      var v = o[k];
      return [k, typeof v === "string" ? v.toLowerCase() : v];
    }));
  }
  function matchingPreset() {
    var cur = sigOf(state), i, p;
    for (i = 0; i < BUILTIN_PRESETS.length; i++) {
      p = BUILTIN_PRESETS[i];
      if (sigOf(sanitizeSettings(p.settings)) === cur) return p;
    }
    for (i = 0; i < presetsCache.length; i++) {
      p = presetsCache[i];
      if (sigOf(sanitizeSettings(p.settings)) === cur) return p;
    }
    return null;
  }
  function matchingPresetName() {
    var p = matchingPreset();
    return p ? p.name : "";
  }

  // v139 Update 1: a preset can be the LightMode / DarkMode theme (one per mode) - used by the titlebar toggle.
  // v155: a preset only counts for a mode when its own base matches (a light-based preset can never be
  // the DarkMode theme, otherwise the toggle gets stuck), and built-in themes (Lavender, Amethyst...) can be chosen too.
  function baseMatches(settings, m) { return !!(settings && settings.darkTheme !== false) === (m === "dark"); }
  function modePreset(m) {
    return presetsCache.filter(function (p) { return p.mode === m && baseMatches(p.settings, m); })[0] || null;
  }
  function modeBuiltin(m) {
    var bp = builtinModes[m] ? findBuiltinPreset(builtinModes[m]) : null;
    return bp && baseMatches(bp.settings, m) ? bp : null;
  }
  function defaultBuiltinId(m) { return m === "dark" ? "__default_dark__" : "__default_light__"; }
  // id of the preset that the titlebar toggle uses for a mode (user preset > chosen built-in > Dark/Light)
  function effectiveModeId(m) {
    var up = modePreset(m);
    if (up) return up.id;
    var bp = modeBuiltin(m);
    return bp ? bp.id : defaultBuiltinId(m);
  }
  function modeTag(m) {
    var t = document.createElement("span");
    t.className = "canvas-preset-mode-tag"; t.textContent = m === "dark" ? "DarkMode" : "LightMode";
    return t;
  }
  var pendingMode = null;
  function syncModeBtns() {
    var cur = state.darkTheme === false ? "light" : "dark";   // the saved preset gets the live look
    if (pendingMode && pendingMode !== cur) pendingMode = null;
    [["light", dom.canvasPresetModeLight], ["dark", dom.canvasPresetModeDark]].forEach(function (mb) {
      if (!mb[1]) return;
      mb[1].classList.toggle("on", pendingMode === mb[0]);
      mb[1].disabled = mb[0] !== cur;
      mb[1].style.opacity = mb[0] !== cur ? ".35" : "";
      mb[1].title = mb[0] !== cur ? "The current Canvas is a " + cur + " theme, so it can only be the " + (cur === "dark" ? "DarkMode" : "LightMode") + " theme"
                                   : "Use as " + (mb[0] === "dark" ? "DarkMode" : "LightMode") + " theme";
    });
  }
  function toggleTheme() {
    var m = state.darkTheme ? "light" : "dark";
    applyPreset(effectiveModeId(m));
  }
  // v155: choose / clear a built-in theme as the LightMode / DarkMode theme from the dropdown tag
  function setBuiltinMode(bp) {
    var m = bp.settings.darkTheme === false ? "light" : "dark";
    if (effectiveModeId(m) === bp.id && builtinModes[m] === bp.id) { delete builtinModes[m]; }   // click again = back to Dark/Light
    else {
      builtinModes[m] = bp.id;
      presetsCache.forEach(function (p) { if (p.mode === m) delete p.mode; });
    }
    refreshPresetOptions();
    persist();
  }

  // v169: user themes get the same faint hover "LightMode / DarkMode" pick as the built-in ones
  function setPresetMode(p, m) {
    delete builtinModes[m];
    presetsCache.forEach(function (q) { if (q !== p && q.mode === m) delete q.mode; });
    p.mode = m;
    refreshPresetOptions();
    persist();
  }

  function nextPresetId() {
    var max = 0;
    presetsCache.forEach(function (p) {
      var id = Number(p && p.id);
      if (Number.isFinite(id) && id > max) max = id;
    });
    return max + 1;
  }

  // Rebuilds the preset dropdown list. The four BUILTIN_PRESETS always come
  // first (name only — no Modify/Trash icons, since they can't be renamed
  // or deleted), followed by the user's own saved presets as before.
  function refreshPresetOptions() {
    var list = dom.canvasPresetDropdownList;
    if (!list) return;
    // v169: rebuilding the rows must not scroll the list to the top or close it
    var wrapEl = dom.canvasPresetDropdownWrap, wasOpen = !!(wrapEl && wrapEl.classList.contains("open")), keepTop = list.scrollTop;
    list.innerHTML = "";
    if (activePresetId == null || allPresetIds().indexOf(activePresetId) < 0) {   // not picked yet (or deleted): use the matching one
      var mp0 = matchingPreset(); activePresetId = mp0 ? mp0.id : null;
    }

    var presetNo = 0;
    function addNo(btn, name) {
      var n = document.createElement("span");
      n.className = "canvas-preset-no"; n.textContent = (++presetNo) + ".";
      btn.appendChild(n);
      btn.appendChild(document.createTextNode(name));
    }
    BUILTIN_PRESETS.forEach(function (bp) {
      var row = document.createElement("div");
      row.className = "canvas-preset-dropdown-item" + (bp.id === activePresetId ? " active" : "");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "canvas-preset-dropdown-item-name";
      addNo(btn, bp.name);
      btn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        applyPreset(bp.id);
        closePresetDropdown();
      });
      row.appendChild(btn);
      // v155: every built-in theme can be the LightMode / DarkMode theme (its mode = its base)
      var bm = bp.settings.darkTheme === false ? "light" : "dark";
      var tag = modeTag(bm);
      tag.classList.add("pick");
      var on = effectiveModeId(bm) === bp.id;
      if (!on) tag.classList.add("off");
      tag.title = on ? "This theme is used for " + tag.textContent + (bp.id === defaultBuiltinId(bm) && builtinModes[bm] !== bp.id ? " (default)" : " - click to go back to the default") : "Use as " + tag.textContent + " theme";
      tag.addEventListener("click", function (evt) { evt.stopPropagation(); setBuiltinMode(bp); });
      row.appendChild(tag);
      list.appendChild(row);
    });

    presetsCache.forEach(function (p) {
      var row = document.createElement("div");
      row.className = "canvas-preset-dropdown-item" + (p.id === activePresetId ? " active" : "");

      var nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "canvas-preset-dropdown-item-name";
      addNo(nameBtn, p.name);
      nameBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        applyPreset(p.id);
        closePresetDropdown();
      });

      // V70.1 Update 3: Modify — left of the trash icon, same as the
      // drawing tool's own preset rows. Opens the inline save box
      // pre-filled with this row's name, in "editing" mode, without
      // applying the preset to the live Canvas settings.
      var modifyBtn = document.createElement("button");
      modifyBtn.type = "button";
      modifyBtn.className = "canvas-preset-dropdown-item-modify";
      modifyBtn.title = "Modify preset";
      modifyBtn.innerHTML = App.Icons.modify();
      modifyBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        openPresetSaveBox(p.name, p.id);
      });

      var trashBtn = document.createElement("button");
      trashBtn.type = "button";
      trashBtn.className = "canvas-preset-dropdown-item-trash";
      trashBtn.title = "Delete preset";
      trashBtn.innerHTML = App.Icons.trash();
      trashBtn.addEventListener("click", function (evt) {
        evt.stopPropagation();
        deletePreset(p.id);
      });

      row.appendChild(nameBtn);
      if ((p.mode === "dark" || p.mode === "light") && baseMatches(p.settings, p.mode)) row.appendChild(modeTag(p.mode));  // v139 (v155: only when valid)
      else {   // v169: no label yet -> faint hover pick
        var pm = baseMatches(p.settings, "dark") ? "dark" : "light";
        var ptag = modeTag(pm);
        ptag.classList.add("pick", "off");
        ptag.title = "Use as " + ptag.textContent + " theme";
        ptag.addEventListener("click", function (evt) { evt.stopPropagation(); setPresetMode(p, pm); });
        row.appendChild(ptag);
      }
      row.appendChild(modifyBtn);
      row.appendChild(trashBtn);
      list.appendChild(row);
    });
    if (wasOpen) {
      wrapEl.classList.add("open");
      list.scrollTop = keepTop;
      if (keepTop && window.requestAnimationFrame) window.requestAnimationFrame(function () { list.scrollTop = keepTop; });   // after settings-panel.js refits the list
    }
  }

  // Applying a preset (or "Default") replaces every Canvas field at once
  // and re-applies/persists immediately, same as touching each control by
  // hand would.
  function applyPreset(id) {
    var settings;
    var label;
    var builtin = findBuiltinPreset(id);
    if (builtin) {
      settings = sanitizeSettings(builtin.settings);
      label = builtin.name;
    } else {
      var found = presetsCache.filter(function (p) { return p.id === id; })[0];
      if (!found) return;
      settings = sanitizeSettings(found.settings);
      label = found.name;
    }
    state = settings;
    activePresetId = builtin ? builtin.id : id;
    setPresetDropdownLabel(label);
    refreshUI();
    persist();
    // v107: lets the theme designer (colors-mockup.html) follow preset changes.
    try {
      document.dispatchEvent(new CustomEvent("App:canvasPresetApplied", { detail: { themeId: state.themeId, builtin: !!builtin } }));
    } catch (e) { /* non-critical */ }
  }

  function deletePreset(id) {
    presetsCache = presetsCache.filter(function (p) { return p.id !== id; });
    refreshPresetOptions();
    persist();
  }

  // V70.1 Update 3: which preset (by id) the inline save box is currently
  // editing — null means plain "save a new preset" mode (the + button).
  var editingPresetId = null;

  // Adds a new preset, or — if `name` exactly matches an already-existing
  // different preset, or `targetId` names one directly (the Modify icon)
  // — updates that preset's name/settings in place. Two presets can never
  // share a name, so a name match always wins over a targetId match.
  function upsertPreset(name, settings, targetId) {
    var byName = presetsCache.filter(function (p) { return p.name === name; })[0];
    var byId = targetId != null ? presetsCache.filter(function (p) { return p.id === targetId; })[0] : null;
    var resultId;
    if (byName) {
      byName.settings = settings;
      if (byId && byId !== byName) {
        presetsCache = presetsCache.filter(function (p) { return p !== byId; });
      }
      resultId = byName.id;
    } else if (byId) {
      byId.name = name;
      byId.settings = settings;
      resultId = byId.id;
    } else {
      resultId = nextPresetId();
      presetsCache.push({ id: resultId, name: name, settings: settings });
    }
    return resultId;
  }

  // V70.1 Update 3: optionally opens in "editing" mode for an existing
  // preset — prefillName/targetId come from a row's Modify icon. Opening
  // it this way never applies the preset to the live Canvas settings —
  // it only pre-fills the name so the Check mark can commit an update to
  // that same preset instead of creating a new one.
  function openPresetSaveBox(prefillName, targetId) {
    if (!dom.canvasPresetSaveBox) return;
    closePresetDropdown();
    editingPresetId = targetId != null ? targetId : null;
    var ep = editingPresetId != null ? presetsCache.filter(function (p) { return p.id === editingPresetId; })[0] : null;
    pendingMode = ep && ep.mode ? ep.mode : null; syncModeBtns();  // v139 (v155: mode must match the live theme)
    dom.canvasPresetSaveBox.classList.add("open");
    // v169: "<Base theme> - " is fixed, only the text after it is editable
    var pre = baseThemeName(state.themeId), pfx = dom.canvasPresetSaveBox.querySelector("#canvas-preset-save-prefix");
    if (pfx) { pfx.hidden = !pre; pfx.textContent = pre ? pre + " - " : ""; }
    if (pre) {
      var own = BUILTIN_PRESETS.filter(function (b) { return prefillName && prefillName.indexOf(b.name + " - ") === 0; })[0];
      prefillName = prefillName ? (own ? prefillName.slice(own.name.length + 3) : prefillName) : "Custom";
    }
    if (dom.canvasPresetSaveInput) {
      dom.canvasPresetSaveInput.value = prefillName || "";
      dom.canvasPresetSaveInput.focus();
      dom.canvasPresetSaveInput.select();
    }
  }
  function closePresetSaveBox() {
    if (dom.canvasPresetSaveBox) dom.canvasPresetSaveBox.classList.remove("open");
    editingPresetId = null;
  }
  function commitPresetSave() {
    if (!dom.canvasPresetSaveInput) return;
    var name = dom.canvasPresetSaveInput.value.trim();
    var pre = baseThemeName(state.themeId);   // v169
    if (pre) name = pre + " - " + (name || "Custom");
    if (!name) { closePresetSaveBox(); return; }
    // V70.8: the four built-in preset names are reserved.
    if (BUILTIN_PRESETS.some(function (bp) { return bp.name === name; })) {
      dom.canvasPresetSaveInput.focus();
      return;
    }
    syncModeBtns();   // v155: drops a mode that does not match the live theme
    var id = upsertPreset(name, deepCopy(state), editingPresetId);
    if (pendingMode) delete builtinModes[pendingMode];   // v155: a user preset replaces a built-in mode choice
    presetsCache.forEach(function (p) {   // v139: only one preset per mode
      if (p.id === id) { if (pendingMode) p.mode = pendingMode; else delete p.mode; }
      else if (pendingMode && p.mode === pendingMode) delete p.mode;
    });
    closePresetSaveBox();
    refreshPresetOptions();
    setPresetDropdownLabel(name);
    persist();
  }

  if (dom.canvasPresetDropdownBtn) dom.canvasPresetDropdownBtn.addEventListener("click", togglePresetDropdown);
  document.addEventListener("click", closePresetDropdown);
  if (dom.canvasPresetSave) dom.canvasPresetSave.addEventListener("click", function (evt) {
    evt.stopPropagation();
    openPresetSaveBox();
  });
  if (dom.canvasPresetSaveConfirm) dom.canvasPresetSaveConfirm.addEventListener("click", function (evt) {
    evt.stopPropagation();
    commitPresetSave();
  });
  if (dom.canvasPresetSaveCancel) dom.canvasPresetSaveCancel.addEventListener("click", function (evt) {
    evt.stopPropagation();
    closePresetSaveBox();
  });
  [["light", dom.canvasPresetModeLight], ["dark", dom.canvasPresetModeDark]].forEach(function (mb) {  // v139
    if (mb[1]) mb[1].addEventListener("click", function (evt) {
      evt.stopPropagation();
      if (mb[1].disabled) return;
      pendingMode = pendingMode === mb[0] ? null : mb[0]; syncModeBtns();
    });
  });
  if (dom.canvasPresetSaveInput) {
    dom.canvasPresetSaveInput.addEventListener("click", function (evt) { evt.stopPropagation(); });
    dom.canvasPresetSaveInput.addEventListener("keydown", function (evt) {
      if (evt.key === "Enter") { evt.preventDefault(); commitPresetSave(); }
      else if (evt.key === "Escape") { evt.preventDefault(); closePresetSaveBox(); }
    });
  }
  if (dom.canvasPresetDropdownWrap) {
    dom.canvasPresetDropdownWrap.addEventListener("click", function (evt) { evt.stopPropagation(); });
  }

  // Mouse wheel over the (closed) preset row steps through the presets one by one,
  // applying each in order (wheel down = next, wheel up = previous).
  if (dom.canvasPresetDropdownWrap) {
    var wheelLast = 0;
    dom.canvasPresetDropdownWrap.addEventListener("wheel", function (evt) {
      if (dom.canvasPresetDropdownWrap.classList.contains("open")) return;   // open list scrolls normally
      evt.preventDefault();
      if (!evt.deltaY) return;
      var now = Date.now();
      if (now - wheelLast < 120) return;   // one step per notch (trackpads fire many events)
      var ids = allPresetIds();
      if (!ids.length) return;
      if (activePresetId == null) { var mp = matchingPreset(); if (mp) activePresetId = mp.id; }
      var i = ids.indexOf(activePresetId);
      var next = i < 0 ? 0 : i + (evt.deltaY > 0 ? 1 : -1);
      if (next < 0 || next >= ids.length) return;
      wheelLast = now;
      applyPreset(ids[next]);
    }, { passive: false });
  }

  (function () { var mp = matchingPreset(); if (mp) activePresetId = mp.id; })();
  refreshPresetOptions();

  // No per-tab lifecycle work needed (nothing polls/streams here) — the
  // Canvas tab's controls stay live-bound to `state` regardless of whether
  // this tab is the one currently visible.
  function activate() {}
  function deactivate() {}

  // v107: used by colors-mockup.html (theme designer) to push live edits into
  // the real Canvas tab, and to register extra default themes while designing.
  function setState(partial) {
    for (var k in (partial || {})) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) state[k] = partial[k];
    }
    refreshUI();
  }
  function setDefaultThemes(list) {
    if (!Array.isArray(list) || !list.length) return;
    BUILTIN_PRESETS = builtinsFromThemes(list);
    refreshPresetOptions();
  }

  App.CanvasSettings = {
    setState: setState,
    setDefaultThemes: setDefaultThemes,
    activate: activate,
    deactivate: deactivate,
    applyAll: applyAll,
    load: load,
    // v50.3 Update 1: lets multi-panel.js sync a freshly-created companion
    // panel to whatever Canvas settings are already active this session.
    applyToPanel: applyToPanel,
    // v139: titlebar theme toggle
    toggleTheme: toggleTheme,  // v139: LightMode / DarkMode presets
  };
})();
