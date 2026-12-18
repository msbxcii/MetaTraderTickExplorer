// =============================================================================
// app-config.js — v67.3: the Setting panel's Configuration tab. Only
// user-facing settings are exposed here; advanced runtime parameters remain
// internal in src/config.py. Each exposed field is grouped into a small
// logical section and has an inline hover description.
// icon (what the variable does + what raising/lowering it changes) and a
// "Restore to Default" button that puts every field back to config.py's
// original hardcoded values.
//
// FIELDS below is this tab's only source of truth for which variables
// exist, their type/unit, and their title/description — src/config.py and
// src/config_store.py stay completely agnostic of what any of these keys
// mean (same "kept dumb" convention style-defaults.js/canvas-settings.js/
// keyboard-shortcuts.js already follow for their own tabs).
//
// v52 Update 2: each field's description used to live behind a small "i"
// icon + floating popover next to its title — too easy for the popover
// to run past the panel edge / overlap other text (see bug report), and
// a whole extra icon per row wasn't minimal. Replaced with a single
// FIXED description box docked to the right of the field list; hovering
// (or focusing) anywhere across a row — title, input, or unit, the row's
// full width — swaps that box's text. The box never moves, so nothing it
// shows can ever overlap another row. The width this took was recovered
// by narrowing the input fields, which didn't need to be as wide as they
// were.
//
// Persistence mirrors the Canvas/Keyboard-Shortcuts tabs exactly: saved
// (debounced) via ChartBridge.get_app_config/save_app_config to
// <project root>/output/app_config/app_config.json when running inside
// pywebview, plain localStorage as a dev-mode fallback otherwise.
//
// IMPORTANT (also stated in the tab's own intro line): a saved change
// takes effect starting with the app's NEXT launch, not this already-
// running instance — config.py applies saved overrides once, at import
// time, before anything else in the app has read the old hardcoded
// values.
// =============================================================================

(function () {
  "use strict";

  var App = window.App;
  var dom = App.dom;

  var body = document.getElementById("appcfg-body");
  if (!body) return;

  var LOCAL_KEY = "v52-app-config-overrides";
  var SAVE_DEBOUNCE_MS = 500;

  // v56.6 Update 2: minimal folder/browse icon for the MT5 Terminal Path
  // row — no fixed fill color baked in (that's stripped from the source
  // asset), so it inherits `currentColor` and follows the app's own
  // theme/hover colors exactly like every other icon button in the app
  // (see .appcfg-browse-btn below).
  var BROWSE_ICON_SVG =
    '<svg viewBox="0 0 122.88 98.15" xmlns="http://www.w3.org/2000/svg">' +
    '<path fill="currentColor" d="M6.02,0h33.66L50.8,12.3h66.46c3.1,0,5.63,2.55,5.63,5.63V92.5c0,3.1-2.53,5.64-5.63,5.64l-110.59,0' +
    'C3.56,98.15,0,95.6,0,92.5V6.02C0,2.72,2.72,0,6.02,0L6.02,0z M111.83,27.42c0-2.98-2.46-5.42-5.43-5.42H17.46' +
    'c-2.96,0-6.41,2.44-6.41,5.42v53.8c0,3,3.45,5.43,6.41,5.43h88.95c2.97,0,5.43-2.44,5.43-5.43V27.42L111.83,27.42z"/>' +
    '</svg>';

  // ---- Field metadata -------------------------------------------------------
  // type: "text" | "int" | "float" | "intlist" | "bool" (comma-separated integers for intlist,
  // used only by CHART_TIMEFRAMES_SECONDS). `step` only applies to
  // int/float inputs.
  var SECTIONS = [
    {
      title: "Data",
      fields: [
        {
          key: "HISTORY_BACKFILL_MAX_DAYS", type: "int", step: "1", unit: "days",
          title: "Max Prefill Days",
          description: "Maximum number of broker days downloaded automatically during initial setup. Increase for more history, decrease for a faster first launch."
        },
        {
          // two inputs on one row: [min] [max], stored as two config keys
          type: "pair", keys: ["NEWS_DELAY_MIN", "NEWS_DELAY_MAX"], step: "0.5", unit: "sec",
          title: "News Request Interval",
          description: "Random wait between two weeks while Economic News downloads (Extend / BackFill): a new random value between Min and Max seconds is used after every week. Lower values are faster but increase the chance of the site rate-limiting or blocking you; if you see HTTP 429 / 403 errors in the [NEWS] log, raise them. Takes effect from the next Extend / BackFill."
        }
      ],
    },
    {
      title: "Notifications",
      fields: [
        {
          key: "ALERT_DISPLAY_SECONDS", type: "float", step: "0.5", unit: "sec",
          title: "Notification Display Time",
          description: "How long each notification (errors, trade confirmations, connection changes, notices) stays on screen. The countdown only starts once you move the mouse, so notifications that appeared while you were away stay until you are back and have read them. Allowed range 1 to 120 seconds. Takes effect immediately."
        },
        {
          key: "ALERT_MAX_COUNT", type: "int", step: "1", unit: "items",
          title: "Max Notifications Shown",
          description: "Maximum number of notifications stacked on screen at the same time (bottom-left). When the limit is reached the oldest notification is dismissed first. Allowed range 1 to 30. Takes effect immediately."
        },
        {
          // v132: live Market Profile row count; typing above max is cut to max at once
          key: "MARKET_PROFILE_ROWS", type: "int", step: "1", unit: "rows", min: 2, max: 100,
          title: "Market Profile Rows",
          description: "Number of price rows the Market Profile splits a candle (or Ruler range) into. Default 12. Allowed range 2 to 100; a larger number is changed to 100 automatically. More rows give a finer profile. Takes effect immediately."
        },
        {
          key: "DISABLE_CONNECTION_ALERTS", type: "bool",
          title: "Disable Connection Notifications",
          description: "Hides all MT5 connection notifications: connection lost, Connected to MT5 and data Sync messages. The connection status dot is not affected. On by default. Takes effect immediately."
        }
      ],
    },
    {
      title: "Chart",
      fields: [
        {
          key: "SHOW_TOOL_HINTS", type: "bool",
          title: "Show Tool Guide Text",
          description: "Shows the small guide text at the bottom of the chart when a drawing tool is selected (e.g. \"Click on any chart panel to place the Trend Line\"). Unlike every other field on this tab, this takes effect immediately — no restart needed."
        }
      ],
    },
    {
      title: "Logging",
      fields: [
        {
          key: "LOG_TO_DISK", type: "bool",
          title: "Save Logs to Disk",
          description: "When enabled, non-DATABASE logs are appended to the daily log file. DATABASE logs stay available in the CMD window and all in-app log views but are kept out of the disk file to avoid unnecessary log-file growth. This setting applies on the next launch."
        }
      ],
    },
  ];

  var FIELD_BY_KEY = {};
  SECTIONS.forEach(function (s) {
    s.fields.forEach(function (f) {
      if (f.type === "pair") f.keys.forEach(function (k) { FIELD_BY_KEY[k] = f; });
      else FIELD_BY_KEY[f.key] = f;
    });
  });

  var defaults = {};   // configKey -> original hardcoded value (from config.py)
  var current = {};    // configKey -> value currently shown in the fields
  var saveTimer = null;
  var loaded = false;

  // ---- Local persistence fallback (dev mode, no pywebview) -----------------
  function readLocalJson(key) {
    try { return JSON.parse(window.localStorage.getItem(key) || "null"); } catch (e) { return null; }
  }
  function writeLocalJson(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* best-effort */ }
  }

  function hasBridge(fn) {
    return !!(window.pywebview && window.pywebview.api && window.pywebview.api[fn]);
  }

  function doSave() {
    if (hasBridge("save_app_config")) {
      window.pywebview.api.save_app_config(current).catch(function (err) {
        console.warn("save_app_config failed:", err);
      });
    } else {
      writeLocalJson(LOCAL_KEY, current);
    }
    showSavedNote();
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; doSave(); }, SAVE_DEBOUNCE_MS);
  }

  function showSavedNote() {
    var note = document.getElementById("appcfg-saved-note");
    if (!note) return;
    note.textContent = "Saved — applies on next launch";
    note.classList.add("visible");
    clearTimeout(showSavedNote._t);
    showSavedNote._t = setTimeout(function () { note.classList.remove("visible"); }, 2200);
  }

  function load() {
    if (hasBridge("get_app_config")) {
      return window.pywebview.api.get_app_config().then(function (data) {
        applyLoaded(data);
      }).catch(function (err) {
        console.warn("get_app_config failed:", err);
        applyLoaded(null);
      });
    }
    var local = readLocalJson(LOCAL_KEY);
    applyLoaded({ defaults: buildFallbackDefaults(), current: local || buildFallbackDefaults() });
    return Promise.resolve();
  }

  // Only used outside pywebview (dev mode) where config.py's real
  // hardcoded values aren't reachable — best-effort placeholders so the
  // tab still renders something sensible.
  function buildFallbackDefaults() {
    var d = {};
    Object.keys(FIELD_BY_KEY).forEach(function (k) {
      var type = FIELD_BY_KEY[k].type;
      d[k] = type === "intlist" ? [] : (type === "bool" ? false : "");
      if (k === "NEWS_DELAY_MIN") d[k] = 1;                 // v111
      if (k === "NEWS_DELAY_MAX") d[k] = 3;
      if (k === "DISABLE_CONNECTION_ALERTS") d[k] = true;   // v101
      if (k === "MARKET_PROFILE_ROWS") d[k] = 12;           // v132
    });
    return d;
  }

  function applyLoaded(data) {
    data = data || {};
    defaults = (data.defaults && typeof data.defaults === "object") ? data.defaults : {};
    current = (data.current && typeof data.current === "object") ? data.current : {};
    // Any field this tab knows about but the backend didn't send (e.g. an
    // older saved file) just falls back to its own default.
    Object.keys(FIELD_BY_KEY).forEach(function (k) {
      if (!(k in current)) current[k] = defaults[k];
    });
    loaded = true;
    renderAll();
  }

  // ---- Value <-> input string conversion ------------------------------------
  function valueToInputString(field, value) {
    if (field.type === "intlist") {
      return Array.isArray(value) ? value.join(", ") : "";
    }
    if (value === undefined || value === null) return "";
    return String(value);
  }

  function parseInputString(field, raw) {
    if (field.type === "int") {
      var n = parseInt(raw, 10);
      return isNaN(n) ? null : n;
    }
    if (field.type === "float") {
      var f = parseFloat(raw);
      return isNaN(f) ? null : f;
    }
    if (field.type === "intlist") {
      var parts = String(raw).split(",").map(function (s) { return s.trim(); }).filter(function (s) { return s.length; });
      var nums = [];
      for (var i = 0; i < parts.length; i++) {
        var v = parseInt(parts[i], 10);
        if (isNaN(v)) return null;
        nums.push(v);
      }
      return nums;
    }
    return raw; // text
  }

  // ---- Rendering -------------------------------------------------------------
  function renderAll() {
    body.innerHTML = "";
    SECTIONS.forEach(function (section) {
      var visibleFields = section.fields.filter(function (f) {
        var k = f.type === "pair" ? f.keys[0] : f.key;
        return k in defaults || k in current;
      });
      if (!visibleFields.length) return;

      var sectionEl = document.createElement("div");
      sectionEl.className = "appcfg-section";

      // v99: no section heading/box any more — rows form one flat list
      // (section.title stays in SECTIONS as grouping metadata only).
      visibleFields.forEach(function (field) {
        sectionEl.appendChild(renderRow(field));
      });

      body.appendChild(sectionEl);
    });
  }

  // v111: one row with TWO number inputs side by side ([min] [max]) + a shared
  // unit. Same classes as a normal numeric row, so size/theme/alignment match;
  // the Max input sits where a single input would, Min sits to its left.
  function renderPairRow(field) {
    var row = document.createElement("div");
    row.className = "appcfg-row";

    var labelWrap = document.createElement("div");
    labelWrap.className = "appcfg-label-wrap";
    var label = document.createElement("span");
    label.className = "appcfg-label";
    label.textContent = field.title;
    labelWrap.appendChild(label);
    row.appendChild(labelWrap);

    var inputs = field.keys.map(function (key) {
      var input = document.createElement("input");
      input.dataset.key = key;
      input.type = "text";
      input.className = "appcfg-input appcfg-input-num";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = valueToInputString({ type: "float" }, current[key]);
      row.appendChild(input);
      return input;
    });

    function onInput(idx) {
      var input = inputs[idx];
      var parsed = parseInputString({ type: "float" }, input.value);
      if (parsed === null || parsed < 0) {
        input.classList.add("appcfg-input-invalid");
        return;                               // don't persist an unparsable value
      }
      input.classList.remove("appcfg-input-invalid");
      current[field.keys[idx]] = parsed;
      var lo = Number(current[field.keys[0]]), hi = Number(current[field.keys[1]]);
      var bad = lo > hi;                       // Min must not exceed Max
      inputs.forEach(function (el) { el.classList.toggle("appcfg-input-invalid", bad); });
      if (!bad) scheduleSave();
    }
    inputs.forEach(function (input, idx) {
      input.addEventListener("input", function () { onInput(idx); });
      input.addEventListener("focus", function () { showDescription(field); });
    });

    var unit = document.createElement("span");
    unit.className = "appcfg-unit";
    unit.textContent = field.unit || "";
    row.appendChild(unit);

    row.addEventListener("mouseenter", function () { showDescription(field); });
    row.addEventListener("mouseleave", function () { clearDescription(); });
    return row;
  }

  function renderRow(field) {
    if (field.type === "pair") return renderPairRow(field);
    var row = document.createElement("div");
    row.className = "appcfg-row";

    // Boolean settings intentionally use the exact checkbox pattern already
    // used by the Canvas tab. Keep the native checkbox so behavior, keyboard
    // input and accessibility remain unchanged, but reuse Canvas styling and
    // place the checkbox before the label text.
    var input = document.createElement("input");
    input.dataset.key = field.key;

    if (field.type === "bool") {
      var boolLabel = document.createElement("label");
      boolLabel.className = "canvas-grid-checkbox-label";

      input.type = "checkbox";
      input.checked = !!current[field.key];

      var boolText = document.createElement("span");
      boolText.textContent = field.title;

      boolLabel.appendChild(input);
      boolLabel.appendChild(boolText);
      row.appendChild(boolLabel);

      input.addEventListener("change", function () {
        current[field.key] = !!input.checked;
        scheduleSave();
      });
    } else {
      var labelWrap = document.createElement("div");
      labelWrap.className = "appcfg-label-wrap";

      var label = document.createElement("span");
      label.className = "appcfg-label";
      label.textContent = field.title;
      labelWrap.appendChild(label);
      row.appendChild(labelWrap);

      input.type = "text";
      input.className = "appcfg-input";
      if (field.type === "int" || field.type === "float") input.classList.add("appcfg-input-num");
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = valueToInputString(field, current[field.key]);

      input.addEventListener("input", function () {
        var parsed = parseInputString(field, input.value);
        if (parsed === null) {
          input.classList.add("appcfg-input-invalid");
          return; // don't persist an unparsable value
        }
        if (field.max !== undefined && parsed > field.max) { parsed = field.max; input.value = String(parsed); }  // v132
        input.classList.remove("appcfg-input-invalid");
        current[field.key] = parsed;
        scheduleSave();
      });
      if (field.min !== undefined) input.addEventListener("change", function () {  // v132: below min -> min on leaving the field
        var n = parseInt(input.value, 10);
        if (isNaN(n) || n >= field.min) return;
        input.value = String(field.min); current[field.key] = field.min; scheduleSave();
      });

      row.appendChild(input);
    }

    // v56.6 Update 2: minimal native-folder-dialog browse button, only for
    // fields that opt in (currently just MT5 Terminal Path). Sits right
    // after the input, matching how "browse for a path" controls are
    // placed in most desktop apps. The dialog itself is opened by pywebview
    // on the Python side (ChartBridge.browse_mt5_terminal_path()) — this
    // just wires the button to it and writes the chosen path back into the
    // same input/current[] value the user typing it by hand would produce,
    // so it goes through the exact same parse/validate/save path below.
    if (field.browse) {
      var browseBtn = document.createElement("button");
      browseBtn.type = "button";
      browseBtn.className = "appcfg-browse-btn";
      browseBtn.title = "Browse…";
      browseBtn.setAttribute("aria-label", "Browse for " + field.title);
      browseBtn.innerHTML = BROWSE_ICON_SVG;
      browseBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (!hasBridge("browse_mt5_terminal_path")) return;
        window.pywebview.api.browse_mt5_terminal_path().then(function (path) {
          if (!path) return; // dialog cancelled
          input.value = path;
          var parsed = parseInputString(field, path);
          if (parsed === null) {
            input.classList.add("appcfg-input-invalid");
            return;
          }
          input.classList.remove("appcfg-input-invalid");
          current[field.key] = parsed;
          scheduleSave();
        });
      });
      row.appendChild(browseBtn);
    }

    if (field.unit) {
      var unit = document.createElement("span");
      unit.className = "appcfg-unit";
      unit.textContent = field.unit;
      row.appendChild(unit);
    }

    // v52 Update 2: the whole row (title, input, unit — its full width,
    // per spec) drives the fixed description panel on the right, instead
    // of a separate per-title "i" icon + floating popover.
    row.addEventListener("mouseenter", function () { showDescription(field); });
    row.addEventListener("mouseleave", function () { clearDescription(); });
    input.addEventListener("focus", function () { showDescription(field); });

    return row;
  }

  // ---- Fixed description panel ----------------------------------------------
  var descPanel = document.getElementById("appcfg-desc-panel");
  var descTitle = document.getElementById("appcfg-desc-title");
  var descText = document.getElementById("appcfg-desc-text");

  function showDescription(field) {
    if (!descPanel) return;
    descPanel.classList.add("has-selection");
    if (descTitle) descTitle.textContent = field.title;
    if (descText) descText.textContent = field.description || "";
  }

  function clearDescription() {
    if (!descPanel) return;
    descPanel.classList.remove("has-selection");
    if (descTitle) descTitle.textContent = "";
    if (descText) descText.textContent = "";
  }

  // ---- Restore to Default ----------------------------------------------------
  var resetBtn = document.getElementById("appcfg-reset-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      if (hasBridge("restore_app_config_defaults")) {
        window.pywebview.api.restore_app_config_defaults().then(function (defs) {
          defaults = (defs && typeof defs === "object") ? defs : defaults;
          current = {};
          Object.keys(FIELD_BY_KEY).forEach(function (k) { current[k] = defaults[k]; });
          renderAll();
          showSavedNote();
        }).catch(function (err) { console.warn("restore_app_config_defaults failed:", err); });
      } else {
        current = {};
        Object.keys(FIELD_BY_KEY).forEach(function (k) { current[k] = defaults[k]; });
        writeLocalJson(LOCAL_KEY, current);
        renderAll();
        showSavedNote();
      }
    });
  }

  // v223: delete the old-format database backups (two clicks to confirm).
  var backupBtn = document.getElementById("appcfg-backup-btn");
  var backupArmed = false;
  var backupLabel = "";

  function refreshBackupButton() {
    if (!backupBtn || !window.pywebview || !window.pywebview.api || !window.pywebview.api.get_legacy_backups) return;
    window.pywebview.api.get_legacy_backups().then(function (info) {
      backupArmed = false;
      backupBtn.disabled = false;
      if (upgradeBtn) upgradeBtn.style.display = info && info.kept ? "" : "none"; // v228
      backupBtn.style.display = info && info.count ? "" : "none";
      if (info && info.count) {
        backupLabel = "Delete old database backup (" + (info.bytes / 1e6).toFixed(0) + " MB)";
        backupBtn.textContent = backupLabel;
      }
    }).catch(function () {});
  }

  var upgradeBtn = document.getElementById("appcfg-upgrade-btn"); // v228
  if (upgradeBtn) {
    upgradeBtn.addEventListener("click", function () {
      window.pywebview.api.reset_db_upgrade_reminder().then(refreshBackupButton);
    });
  }

  if (backupBtn) {
    backupBtn.addEventListener("click", function () {
      if (!backupArmed) {
        backupArmed = true;
        backupBtn.textContent = "Click again to delete permanently";
        setTimeout(function () {
          if (backupArmed) { backupArmed = false; backupBtn.textContent = backupLabel; }
        }, 4000);
        return;
      }
      backupArmed = false;
      backupBtn.disabled = true;
      window.pywebview.api.delete_legacy_backups().then(refreshBackupButton, refreshBackupButton);
    });
  }

  function activate() {
    refreshBackupButton();
    if (!loaded) load();
  }
  function deactivate() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; doSave(); }
  }

  // v70.4 Update 2: SHOW_TOOL_HINTS is the one field on this tab that
  // applies immediately instead of on next launch, so drawing-engine.js
  // reads its live in-memory value straight out of `current` through this
  // getter rather than waiting for a relaunch like every other field here.
  // Defaults to true (hints shown) before the tab has loaded at all, or if
  // the key is ever missing, matching config.py's SHOW_TOOL_HINTS default.
  function isToolHintEnabled() {
    return !(loaded && current.hasOwnProperty("SHOW_TOOL_HINTS") && current.SHOW_TOOL_HINTS === false);
  }

  // V99: notification settings are read live by the toast system (trade-panel.js),
  // so they apply immediately and are clamped to a sane range. Before the
  // config has loaded (or if a value is invalid) the built-in defaults are used.
  function getAlertSettings() {
    var secs = Number(loaded ? current.ALERT_DISPLAY_SECONDS : NaN);
    var count = Number(loaded ? current.ALERT_MAX_COUNT : NaN);
    if (!(secs > 0)) secs = 5;
    if (!(count > 0)) count = 2;
    return {
      seconds: Math.min(120, Math.max(1, secs)),
      max: Math.min(30, Math.max(1, Math.round(count))),
      muteConnection: !(loaded && current.DISABLE_CONNECTION_ALERTS === false)   // v101: muted by default
    };
  }

  // v132: Market Profile row count, read live (2..100, default 12).
  function getMarketProfileRows() {
    var n = Math.round(Number(loaded ? current.MARKET_PROFILE_ROWS : NaN));
    return n > 0 ? Math.min(100, Math.max(2, n)) : 12;
  }

  // v111: live Min/Max wait between Economic News weeks (read when a job starts,
  // so a change applies to the very next Extend / BackFill). null = not loaded/invalid.
  function getNewsDelay() {
    if (!loaded) return null;
    var lo = Number(current.NEWS_DELAY_MIN), hi = Number(current.NEWS_DELAY_MAX);
    if (!(lo >= 0) || !(hi >= 0)) return null;
    return lo <= hi ? { min: lo, max: hi } : { min: hi, max: lo };
  }

  // Load once at startup (not only when the tab is opened) so the saved notification
  // settings are already in effect for the first notification of the session.
  function preload() { if (!loaded) load(); }
  if (hasBridge("get_app_config")) preload();
  else window.addEventListener("pywebviewready", preload);

  App.AppConfig = { activate: activate, deactivate: deactivate, isToolHintEnabled: isToolHintEnabled, getAlertSettings: getAlertSettings, getNewsDelay: getNewsDelay, getMarketProfileRows: getMarketProfileRows };
})();
