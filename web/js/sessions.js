// sessions.js — v93: Setting > Sessions & Timezone tab.
// State: { localTz, sessions:[{name,start,end,tz,color,opacity,on}] } + named
// presets, persisted via ChartBridge.get/save_sessions_settings. Painting is
// done by drawing-engine.js (under the candles) from App.sessions.
(function () {
  "use strict";
  var App = window.App;
  var $ = function (id) { return document.getElementById(id); };

  // v117: built-in preset. Times are the exchange's OWN wall clock (tz column), so the
  // session stays right all year: DST of New York / London is handled by tz.js per day,
  // and no separate "DST" / "Standard" presets are needed.
  function mk(name, start, end, tz) { return { name: name, start: start, end: end, tz: tz || "", color: "#848484", opacity: 10, on: false, rg: false }; }
  var EXCHANGE_SESSIONS = [   // v252: Asia first, then London, NewYork Forex, NYSE
    mk("Asia", "17:00", "01:00", "America/New_York"),
    mk("LSE - London Stock Exchange", "08:00", "16:30", "Europe/London"),
    mk("NewYork Forex", "08:00", "17:00", "America/New_York"),
    mk("NYSE - NewYork Stock Exchange", "09:30", "16:00", "America/New_York"),
  ];
  var BUILTIN = [
    { id: "__sess_exch__", name: "Default", sessions: EXCHANGE_SESSIONS },
  ];
  var DEFAULT_SESSIONS = EXCHANGE_SESSIONS;
  var TZ_CHOICES = [   // [IANA zone, label]; "" = display time (old behaviour)
    ["", "Display time"], ["America/New_York", "New York"], ["America/Chicago", "Chicago"], ["Europe/London", "London"],
    ["Europe/Berlin", "Frankfurt / Paris"], ["Europe/Moscow", "Moscow"], ["Asia/Dubai", "Dubai"], ["Asia/Kolkata", "Mumbai"],
    ["Asia/Hong_Kong", "Hong Kong"], ["Asia/Shanghai", "Shanghai"], ["Asia/Tokyo", "Tokyo"], ["Australia/Sydney", "Sydney"],
    ["Pacific/Auckland", "Wellington"], ["UTC", "UTC"],
  ];
  var LOCAL_KEY = "mtte.sessions.v93";
  var state = { localTz: false, tzv: 117, sessions: clone(DEFAULT_SESSIONS) };   // v117: Local Timezone off by default
  var presets = [];        // [{id, name, sessions}]
  var currentPresetLabel = BUILTIN[0].name;
  var editingPresetId = null;
  var saveTimer = null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function api() { return window.pywebview && window.pywebview.api; }

  // "HH:MM" -> minutes, or null.
  function toMin(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim());
    if (!m) return null;
    var h = Number(m[1]), mm = Number(m[2]);
    return h > 23 || mm > 59 ? null : h * 60 + mm;
  }

  // Compiled, render-ready list (only valid + enabled rows).
  function publish() {
    App.sessions = state.sessions.map(function (s) {
      var a = toMin(s.start), b = toMin(s.end);
      if (!s.on || a === null || b === null || a === b) return null;
      var z = s.tz || "";
      if (z && App.Tz && App.Tz.validZone && !App.Tz.validZone(z)) return null;   // v117: unknown zone name
      return { name: s.name || "", s: a, e: b, z: z, color: s.color, opacity: Number(s.opacity) || 0, rg: !!s.rg };   // v252: rg = Range box
    }).filter(Boolean);
    paintLocalTz();
    if (App.DrawingEngine && App.DrawingEngine.refreshSessions) App.DrawingEngine.refreshSessions();
  }

  function persist() {
    clearTimeout(saveTimer);  // debounce typing
    saveTimer = setTimeout(function () {
      var data = { settings: state, presets: presets };
      var a = api();
      if (a && a.save_sessions_settings) a.save_sessions_settings(data).catch(function () {});
      else try { localStorage.setItem(LOCAL_KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
    }, 300);
  }

  // v117: Enable Local Timezone is only usable once a broker clock rule is known; without one the
  // chart always shows broker time. The saved choice is kept and comes back when a rule exists.
  function paintLocalTz() {
    var cb = $("sess-local-tz"), hint = $("sess-local-tz-hint");
    if (!cb) return;
    var has = !!(App.Tz && App.Tz.hasRule && App.Tz.hasRule());
    cb.disabled = !has;
    cb.checked = has && state.localTz;
    if (hint) hint.textContent = has ? "" : "Showing broker time. Choose a clock rule below (not Detect) to enable.";
    var th = $("sess-tz-hint");
    if (th) {
      var needs = !has && (App.sessions || []).some(function (x) { return x.z; });
      th.textContent = needs ? "Sessions with a timezone are drawn once the broker clock is known (choose a clock rule above, not Detect)." : "";
      th.classList.toggle("bad", needs);
    }
  }

  // v117: preset identity = rows + hours + zone only. Ticks, colours, opacity and names don't count,
  // so toggling a session never leaves its preset, and editing a time back restores the label.
  function sig(list) {
    return JSON.stringify((list || []).map(function (s) { return [toMin(s.start) === null ? String(s.start) : toMin(s.start), toMin(s.end) === null ? String(s.end) : toMin(s.end), s.tz || ""]; }));
  }
  function matchLabel() {
    var cur = sig(state.sessions), all = BUILTIN.concat(presets), i;
    for (i = 0; i < all.length; i++) if (all[i].name === currentPresetLabel && sig(all[i].sessions) === cur) return currentPresetLabel;
    for (i = 0; i < all.length; i++) if (sig(all[i].sessions) === cur) return all[i].name;
    return "-";
  }
  function changed() { currentPresetLabel = matchLabel(); paintPresetLabel(); publish(); persist(); }

  // ---- rows -------------------------------------------------------------
  function renderRows() {
    var box = $("sess-rows");
    box.innerHTML = "";
    if (!state.sessions.length) {
      var e = document.createElement("div");
      e.className = "sess-empty";
      e.textContent = "No sessions. Click \u201c+ Add Session\u201d.";
      box.appendChild(e);
      return;
    }
    state.sessions.forEach(function (s, i) {
      var row = document.createElement("div");
      row.className = "tr sess sess-row";

      var on = document.createElement("input");
      on.type = "checkbox"; on.checked = s.on !== false; on.title = "Show on chart";
      on.addEventListener("change", function () { s.on = on.checked; changed(); });

      var name = textInput(s.name, "Name", function (v) { s.name = v; return true; });
      var start = textInput(s.start, "HH:MM", function (v) { s.start = v; return toMin(v) !== null; });
      var end = textInput(s.end, "HH:MM", function (v) { s.end = v; return toMin(v) !== null; });

      var tzs = document.createElement("select");
      tzs.title = "Timezone the Start/End times are written in";
      var known = TZ_CHOICES.some(function (c) { return c[0] === (s.tz || ""); });
      (known ? TZ_CHOICES : TZ_CHOICES.concat([[s.tz, s.tz]])).forEach(function (c) {
        var o = document.createElement("option"); o.value = c[0]; o.textContent = c[1]; tzs.appendChild(o);
      });
      tzs.value = s.tz || "";
      tzs.addEventListener("keydown", function (e) { e.stopPropagation(); });
      tzs.addEventListener("change", function () { s.tz = tzs.value; changed(); });

      var sw = document.createElement("button");
      App.ColorField.attach(sw, { value: s.color, initialOpacity: s.opacity });
      sw.addEventListener("input", function () { s.color = sw.value; s.opacity = sw.opacity; publish(); });
      sw.addEventListener("change", function () { s.color = sw.value; s.opacity = sw.opacity; changed(); });

      var rg = document.createElement("input");   // v252: Range box instead of a full-height band (kept in app memory, not in presets)
      rg.type = "checkbox"; rg.checked = !!s.rg; rg.title = "Draw as a Range box (session high to low)";
      rg.addEventListener("change", function () { s.rg = rg.checked; publish(); persist(); });

      var del = document.createElement("button");
      del.type = "button"; del.className = "canvas-preset-dropdown-item-trash"; del.title = "Delete session";
      del.innerHTML = App.Icons.trash();
      del.addEventListener("click", function () { state.sessions.splice(i, 1); renderRows(); changed(); });

      [on, name, start, end, tzs, sw, rg, del].forEach(function (el) { row.appendChild(el); });
      box.appendChild(row);
    });
  }

  function textInput(value, ph, onValue) {
    var el = document.createElement("input");
    el.type = "text"; el.value = value || ""; el.placeholder = ph; el.autocomplete = "off";
    el.addEventListener("input", function () {
      var ok = onValue(el.value.trim());
      el.classList.toggle("sess-invalid", !ok);
      changed();
    });
    el.addEventListener("keydown", function (e) { e.stopPropagation(); }); // keep chart shortcuts out
    return el;
  }

  // ---- presets ------------------------------------------------------------
  function paintPresetLabel() { $("sess-preset-dropdown-label").textContent = currentPresetLabel; }
  function closeDropdown() { $("sess-preset-dropdown").classList.remove("open"); }

  function renderPresetList() {
    var list = $("sess-preset-dropdown-list");
    list.innerHTML = "";
    function item(label, onPick, p) {
      var row = document.createElement("div");
      row.className = "canvas-preset-dropdown-item";
      var b = document.createElement("button");
      b.type = "button"; b.className = "canvas-preset-dropdown-item-name"; b.textContent = label;
      b.addEventListener("click", function (e) { e.stopPropagation(); onPick(); closeDropdown(); });
      row.appendChild(b);
      if (p) {
        var m = document.createElement("button");
        m.type = "button"; m.className = "canvas-preset-dropdown-item-modify"; m.title = "Modify preset";
        m.innerHTML = App.Icons.modify();
        m.addEventListener("click", function (e) { e.stopPropagation(); openSaveBox(p.name, p.id); });
        var t = document.createElement("button");
        t.type = "button"; t.className = "canvas-preset-dropdown-item-trash"; t.title = "Delete preset";
        t.innerHTML = App.Icons.trash();
        t.addEventListener("click", function (e) {
          e.stopPropagation();
          presets = presets.filter(function (x) { return x.id !== p.id; });
          renderPresetList(); persist();
        });
        row.appendChild(m); row.appendChild(t);
      }
      list.appendChild(row);
    }
    BUILTIN.forEach(function (b) { item(b.name, function () { loadSessions(b.sessions, b.name); }); });
    presets.forEach(function (p) { item(p.name, function () { loadSessions(p.sessions, p.name); }, p); });
  }

  function plain(list) {   // v252: a preset never carries the Range tick
    return clone(list || []).map(function (s) { delete s.rg; return s; });
  }
  function loadSessions(list, label) {
    var keep = {};
    state.sessions.forEach(function (s) { if (s.rg) keep[s.name] = true; });
    state.sessions = plain(list).map(function (s) { s.rg = !!keep[s.name]; return s; });   // v252: Range ticks stay by session name
    renderRows(); publish(); persist();
    currentPresetLabel = label; paintPresetLabel();
  }

  function openSaveBox(prefill, id) {
    editingPresetId = id || null;
    $("sess-preset-save-box").classList.add("open");
    var inp = $("sess-preset-save-input");
    inp.value = prefill || ""; inp.focus(); inp.select();
  }
  function closeSaveBox() { $("sess-preset-save-box").classList.remove("open"); editingPresetId = null; }
  function confirmSave() {
    var name = $("sess-preset-save-input").value.trim();
    if (!name) return;
    if (BUILTIN.some(function (b) { return b.name === name; })) { $("sess-preset-save-input").focus(); return; }  // v94: reserved
    // v101: preset names are unique - same name updates that preset (as in the Canvas tab).
    var byName = presets.filter(function (x) { return x.name === name; })[0];
    var byId = editingPresetId ? presets.filter(function (x) { return x.id === editingPresetId; })[0] : null;
    if (byName) {
      byName.sessions = plain(state.sessions);
      if (byId && byId !== byName) presets = presets.filter(function (x) { return x !== byId; });
    } else if (byId) { byId.name = name; byId.sessions = plain(state.sessions); }
    else presets.push({ id: "s" + Date.now().toString(36), name: name, sessions: plain(state.sessions) });
    currentPresetLabel = name; paintPresetLabel();
    closeSaveBox(); renderPresetList(); persist();
  }

  // ---- load / wire ------------------------------------------------------
  function applyLoaded(data) {
    var s = data && data.settings;
    if (s && typeof s === "object" && Array.isArray(s.sessions)) {
      state.localTz = s.tzv === 117 && s.localTz === true;   // v117: files from before the marker start with it OFF
      state.tzv = 117;
      state.sessions = s.sessions;
    }
    presets = (data && Array.isArray(data.presets)) ? data.presets : [];
    // v101: collapse same-name presets saved by earlier versions (newest wins).
    var seen = {};
    presets.forEach(function (x, i) { seen[x.name] = i; });
    presets = presets.filter(function (x, i) { return seen[x.name] === i; });
    currentPresetLabel = matchLabel();   // v117: recognise Default / a saved preset by its content
    paintPresetLabel();
    if (App.Tz) App.Tz.setEnabled(state.localTz);
    renderRows(); renderPresetList(); publish();
  }

  function load() {
    var a = api();
    if (a && a.get_sessions_settings) {
      a.get_sessions_settings().then(applyLoaded).catch(function () { applyLoaded(null); });
    } else {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null"); } catch (e) { /* ignore */ }
      applyLoaded(d);
    }
  }

  if (!$("settings-pane-sessions")) return;

  $("sess-local-tz").addEventListener("change", function (e) {
    if (!(App.Tz && App.Tz.hasRule && App.Tz.hasRule())) { paintLocalTz(); return; }   // v215: Detect has no rule
    state.localTz = e.target.checked;
    if (App.Tz) App.Tz.setEnabled(state.localTz);  // instant
    persist();
  });
  $("sess-add").addEventListener("click", function () {
    state.sessions.push({ name: "Session " + (state.sessions.length + 1), start: "00:00", end: "08:00", tz: "", color: "#3fb68b", opacity: 10, on: true, rg: false });
    renderRows(); changed();
    var box = $("sess-rows"); box.scrollTop = box.scrollHeight;
  });
  $("sess-preset-dropdown-btn").addEventListener("click", function (e) {
    e.stopPropagation(); $("sess-preset-dropdown").classList.toggle("open");
  });
  document.addEventListener("click", closeDropdown);
  $("sess-preset-save").addEventListener("click", function () { openSaveBox("", null); });
  $("sess-preset-save-confirm").addEventListener("click", confirmSave);
  $("sess-preset-save-cancel").addEventListener("click", closeSaveBox);
  $("sess-preset-save-input").addEventListener("keydown", function (e) {
    e.stopPropagation();
    if (e.key === "Enter") confirmSave(); else if (e.key === "Escape") closeSaveBox();
  });

  // ---- v116: Broker clock (Auto / US / Europe / Fixed UTC / Custom) ---------
  // The rule itself lives in python (time_offset_store.py, per broker server);
  // App.Tz turns it into per-candle display offsets. Auto asks the sync
  // process to measure the broker's weekly open/close on one forex symbol.
  var tzSt = null, tzBusy = false, tzSaveTimer = null, tzBusyTimer = null, tzRep = null, newsBusy = false, newsBusyTimer = null, newsRep = null, priceBusy = false, priceBusyTimer = null, priceRep = null;   // v123: tzRep = last Detect report, RAM only
  var FX_RE = /^(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)/i;
  function hrs(min) { var h = min / 60; return (h >= 0 ? "+" : "") + (Math.round(h * 100) / 100); }
  function num(el) { var v = parseFloat(String(el.value).replace(",", ".")); return isFinite(v) ? v : null; }

  // v205: every test card has its own verdict, table and saved-file line ("" = Weekly Open/Close)
  function syncCard(k) {
    $("tzb-" + k + "result").hidden = !($("tzb-" + k + "status").textContent || $("tzb-" + k + "report").firstChild || $("tzb-" + k + "saved").textContent);
  }
  // v206: long test messages are shown as a headline + short lines instead of one crowded line
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function parseMsg(text) {
    var s = String(text || "").replace(/^(Price|News) test:\s*/, "").trim(), m, kv = [], rest = "", head = "";
    if ((m = s.match(/^(Detected: .*?) \((\d+)% of (\d+) measurements agree\)\.\s*(.*)$/))) {
      head = m[1]; kv.push(["Agreement", m[2] + "% of " + m[3] + " measurements"]); rest = m[4];
    } else if ((m = s.match(/^spike found at (UTC[+-]\d+) \(largest spike on (\d+) days, avg ([\d.]+)x normal bar\)\.\s*(.*)$/))) {
      head = "Spike found at " + m[1]; kv.push(["Largest spike", "on " + m[2] + " days"], ["Average size", m[3] + "x normal bar"]); rest = m[4];
    } else if ((m = s.match(/^(.*?) \((\d+ of \d+) matched days agree; DST-change days: (\d+ of \d+)\)\.\s*(.*)$/))) {
      head = m[1]; kv.push(["Matched days", m[2]], ["DST-change days", m[3]]); rest = m[4];
    } else if ((m = s.match(/^only (\d+) days matched the reference clearly \((\d+) on US-DST-only days; need (\d+) and (\d+)\)\.\s*(.*)$/))) {
      head = "Not enough matched days"; kv.push(["Matched days", m[1] + " (need " + m[3] + ")"], ["US-DST-only days", m[2] + " (need " + m[4] + ")"]); rest = m[5];
    } else if ((m = s.match(/^only (\d+) usable US-DST-only days \(need (\d+)\)\.\s*(.*)$/))) {
      head = "Not enough usable days"; kv.push(["US-DST-only days", m[1] + " (need " + m[2] + ")"]); rest = m[3];
    } else {
      var parts = s.replace(/e\.g\./g, "e\u0001g\u0001").split(/(?<=\.)\s+(?=[A-Z])/);
      head = parts.shift() || "";
      rest = parts.join(" ");
      var d = head.indexOf(" - ");
      if (d > 0) { rest = cap(head.slice(d + 3)) + (rest ? " " + rest : ""); head = head.slice(0, d); }
      head = head.replace(/\u0001/g, ".").replace(/([^.])\.$/, "$1");
      rest = rest.replace(/\u0001/g, ".");
    }
    var lines = rest ? rest.replace(/e\.g\./g, "e\u0001g\u0001").split(/(?<=\.)\s+(?=[A-Z])/).map(function (x) { return x.replace(/\u0001/g, "."); }) : [];
    return { head: cap(head), kv: kv, lines: lines };
  }
  function fillMsg(el, text) {
    el.textContent = "";
    if (!text) return;
    var p = parseMsg(text);
    function add(cls, t, parent) { var d = document.createElement("div"); d.className = cls; d.textContent = t; (parent || el).appendChild(d); return d; }
    if (p.head) add("tzb-mh", p.head);
    if (p.kv.length) {
      var g = document.createElement("div"); g.className = "tzb-kv";
      p.kv.forEach(function (r) { var k = document.createElement("span"); k.textContent = r[0]; var v = document.createElement("b"); v.textContent = r[1]; g.appendChild(k); g.appendChild(v); });
      el.appendChild(g);
    }
    p.lines.forEach(function (l) { add("tzb-ml", l); });
  }
  function cardStatus(k, text, bad, ok) {
    var el = $("tzb-" + k + "status");
    fillMsg(el, text);
    el.classList.toggle("bad", !!bad); el.classList.toggle("ok", !!ok);
    syncCard(k);
  }
  function cardSaved(k, path, failed) {   // file name only; full path on hover
    var el = $("tzb-" + k + "saved");
    el.textContent = failed || (path ? "Saved: " + String(path).split(/[\\/]/).pop() : "");
    el.title = path || "";
    el.classList.toggle("bad", !!failed);
    syncCard(k);
  }
  function cardReset(k) { $("tzb-" + k + "report").innerHTML = ""; cardSaved(k, ""); cardStatus(k, ""); }
  function tzStatus(text, bad, ok) { cardStatus("", text, bad, ok); }

  function renderReport(det) {
    var box = $("tzb-report");
    if (!det || !det.weeks || !det.weeks.length) { box.innerHTML = ""; return; }
    var rows = [];
    det.weeks.forEach(function (w) {
      (w.items || []).forEach(function (it) { rows.push({ day: it.day, w: w.label, it: it }); });
    });
    rows.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : (a.it.kind < b.it.kind ? 1 : -1); });
    var h = "<table><thead><tr><th>Date</th><th>Event</th><th class=\"grow\">Period</th><th>Broker</th><th>Rule</th><th></th></tr></thead><tbody>";
    rows.forEach(function (r) {
      var it = r.it, m, c;
      if (!it.valid) { m = "ignored"; c = "na"; }
      else if (it.ok === undefined) { m = "\u2013"; c = "na"; }
      else { m = it.ok ? "\u2713" : "\u2717"; c = it.ok ? "ok" : "no"; }
      h += "<tr><td>" + r.day + "</td><td>" + (it.kind === "close" ? "Fri close" : "Sun open") + "</td><td>" + r.w + "</td><td>UTC" +
        hrs(it.obs_min) + "</td><td>" + (it.pred_min !== undefined ? "UTC" + hrs(it.pred_min) : "") + '</td><td class="chk ' + c + '">' + m + "</td></tr>";
    });
    box.innerHTML = h + "</tbody></table>";
  }

  // v199: news test table (RAM only): one row per tested server offset, best first
  function renderNewsReport(rep) {
    var box = $("tzb-news-report");
    if (!rep || !rep.stats || !rep.stats.length) { box.innerHTML = ""; return; }
    var h = "<table><thead><tr><th class=\"grow\">Broker clock</th><th class=\"num\">Avg spike</th><th class=\"num\">Wins</th><th class=\"num\">Days</th><th></th></tr></thead><tbody>";
    rep.stats.forEach(function (x) {
      if (!x.n) return;
      var win = rep.decided && x.offset === rep.offset;
      h += "<tr><td>UTC" + (x.offset >= 0 ? "+" : "") + x.offset + "</td><td class=\"num\">" + x.mean.toFixed(1) + "x</td><td class=\"num\">" + x.wins + "</td><td class=\"num\">" + x.n +
        '</td><td class="chk ' + (win ? "ok" : "na") + '">' + (win ? "\u2713" : "") + "</td></tr>";
    });
    box.innerHTML = h + "</tbody></table>";
  }
  // v201: price test table (RAM only): the best clock rules, best first
  function renderPriceReport(rep) {
    var box = $("tzb-price-report");
    if (!rep || !rep.candidates || !rep.candidates.length || !rep.n_days) { box.innerHTML = ""; return; }
    var h = "<table><thead><tr><th class=\"grow\">Clock rule</th><th class=\"num\">Days matched</th><th></th></tr></thead><tbody>";
    rep.candidates.slice(0, 3).forEach(function (x, i) {
      var win = rep.decided && i === 0;
      h += "<tr><td>" + x.label + "</td><td class=\"num\">" + (rep.n_days - x.mismatches) + " / " + rep.n_days +
        '</td><td class="chk ' + (win ? "ok" : "na") + '">' + (win ? "\u2713" : "") + "</td></tr>";
    });
    box.innerHTML = h + "</tbody></table>";
  }
  function paintNewsBtns() {   // v199/v201: Detect, News test and Price test share the one MT5 process - never run together
    var any = tzBusy || newsBusy || priceBusy;
    $("tzb-detect").disabled = any;
    $("tzb-news").disabled = any;
    $("tzb-price").disabled = any;
    ["", "news-", "price-"].forEach(function (k) { $("tzb-" + k + "clear").disabled = any; });
    $("tzb-price-export").disabled = any || !(priceRep && priceRep.days && priceRep.days.length);
    $("tzb-export").disabled = any || !(tzRep && tzRep.weeks && tzRep.weeks.length);
    $("tzb-news-export").disabled = any || !(newsRep && newsRep.days && newsRep.days.length);
  }

  function paintTz() {
    var st = tzSt || (App.Tz && App.Tz.state && App.Tz.state());
    if (!st) return;
    tzSt = st;
    var mode = st.mode || "auto", man = st.manual || {};
    var modeEl = $("tzb-mode");
    if (modeEl.value !== mode) modeEl.value = mode;
    $("tzb-fixed-row").style.display = mode === "fixed" ? "" : "none";
    $("tzb-custom-row").style.display = mode === "custom" ? "" : "none";
    $("tzb-tests").style.display = mode === "auto" ? "" : "none";   // v205
    if (document.activeElement !== $("tzb-fixed")) $("tzb-fixed").value = man.fixed_hours !== undefined ? man.fixed_hours : 3;
    if (document.activeElement !== $("tzb-shift")) $("tzb-shift").value = man.shift_hours !== undefined ? man.shift_hours : 7;
    $("tzb-ref").value = man.ref || "ny";
    var det = st.detected || null;
    // current rule + what it means right now
    var now = "";
    if (st.rule && App.Tz && App.Tz.brokerOffsetAtUtc) {
      now = (st.label || "") + " \u00b7 now UTC" + hrs(App.Tz.brokerOffsetAtUtc(Date.now() / 1000) / 60);
    } else if (mode === "auto") now = "Detect mode: showing broker time";
    $("tzb-now").textContent = now;
    // v205: only the live warning; saved test messages are not brought back after a restart
    $("tzb-warn").textContent = mode !== "auto" && st.stale && !tzBusy ? "The broker clock no longer matches the selected rule. Run a test in Detect mode and choose a rule again." : "";   // v215
    renderReport(mode === "auto" ? tzRep : null);   // v123: table only for this session's run
    renderNewsReport(mode === "auto" ? newsRep : null);   // v199
    renderPriceReport(mode === "auto" ? priceRep : null);   // v201
    ["", "news-", "price-"].forEach(syncCard);
    paintNewsBtns();   // v198/v199: Detect, Export, News test, News export
  }

  // v123: themed dropdown; only forex pairs against USD (EURUSD first), no gold/oil/indices.
  function setSym(v) { $("tzb-sym").value = v || ""; $("tzb-sym-label").textContent = $("tzb-nsym-label").textContent = v || "-"; }
  function closeSymDd(keep) { ["sym", "nsym", "gsym"].forEach(function (k) { if (keep !== k) $("tzb-" + k + "dd").classList.remove("open"); }); }
  function setGSym(v) { $("tzb-gsym").value = v || ""; $("tzb-gsym-label").textContent = v || "-"; }   // v201: gold symbol of the price test
  function renderSymList(id, list, pick) {   // v205: one builder for the three dropdowns
    var box = $(id); box.innerHTML = "";
    list.forEach(function (n) {
      var row = document.createElement("div"); row.className = "canvas-preset-dropdown-item";
      var b = document.createElement("button"); b.type = "button"; b.className = "canvas-preset-dropdown-item-name"; b.textContent = n;
      b.addEventListener("click", function (e) { e.stopPropagation(); pick(n); closeSymDd(); });
      row.appendChild(b); box.appendChild(row);
    });
  }
  function fillSymbols() {
    var a = api();
    if (!a || !a.get_symbols) return;
    a.get_symbols().then(function (r) {
      var all = ((r && r.symbols) || []).map(function (x) { return x && x.symbol; }).filter(Boolean);
      var list = all.filter(function (n) { return FX_RE.test(n) && /USD/i.test(n.slice(0, 6)); });
      list.sort(function (x, y) {
        var ex = /^EURUSD/i.test(x) ? 0 : 1, ey = /^EURUSD/i.test(y) ? 0 : 1;
        return ex - ey || (x < y ? -1 : x > y ? 1 : 0);
      });
      renderSymList("tzb-sym-list", list, setSym); renderSymList("tzb-nsym-list", list, setSym);
      if (list.length && list.indexOf($("tzb-sym").value) < 0) setSym(list[0]);
      var gold = all.filter(function (n) { return /^(XAU|GOLD)/i.test(n); });   // v201: price test uses gold (XAUUSD first)
      gold.sort(function (x, y) {
        var ex = /^XAUUSD/i.test(x) ? 0 : 1, ey = /^XAUUSD/i.test(y) ? 0 : 1;
        return ex - ey || x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
      });
      renderSymList("tzb-gsym-list", gold, setGSym);
      if (gold.length && gold.indexOf($("tzb-gsym").value) < 0) setGSym(gold[0]);
    }).catch(function () { /* list stays empty */ });
  }

  function sendMode() {
    var a = api();
    if (!a || !a.set_tz_mode) return;
    var fx = num($("tzb-fixed")), sh = num($("tzb-shift"));
    var params = { ref: $("tzb-ref").value };
    if (fx !== null) params.fixed_hours = fx;
    if (sh !== null) params.shift_hours = sh;
    a.set_tz_mode($("tzb-mode").value, params).then(function (st) { App.Tz.applyState(st); }).catch(function () {});
  }
  function sendModeSoon() { clearTimeout(tzSaveTimer); tzSaveTimer = setTimeout(sendMode, 300); }

  function busyGuard() {   // v123: never leave Detect locked if no result arrives
    clearTimeout(tzBusyTimer);
    tzBusyTimer = setTimeout(function () { tzBusy = false; paintNewsBtns(); tzStatus("The test did not finish. Press Run to try again.", true); }, 120000);
  }
  function startDetect() {
    var a = api(), sym = $("tzb-sym").value.trim();
    if (!a || !a.start_tz_detect) { tzStatus("Detection needs the desktop app.", true); return; }
    if (!sym) { tzStatus("Pick a forex symbol from your broker's list first.", true); return; }
    tzBusy = true; tzRep = null; paintNewsBtns(); cardReset("");
    busyGuard();
    tzStatus("Starting...");
    a.start_tz_detect(sym, false).then(function (r) {
      if (r && r.ok === false) { tzBusy = false; clearTimeout(tzBusyTimer); tzStatus(r.error || "Could not start detection.", true); paintNewsBtns(); }
    }).catch(function () { tzBusy = false; tzStatus("Could not start detection.", true); paintNewsBtns(); });
  }

  // v198: save the Detect results + an AI prompt as a text file (file explorer opens on it)
  function exportForAi() {
    var a = api(), b = $("tzb-export");
    if (!tzRep || !a || !a.export_tz_report) { tzStatus("Export needs the desktop app.", true); return; }
    b.disabled = true;
    a.export_tz_report(tzRep).then(function (r) {
      var ok = !!(r && r.ok);
      cardSaved("", ok ? r.path : "", ok ? "" : "Could not save the file.");
    }).catch(function () { cardSaved("", "", "Could not save the file."); }).then(function () { paintNewsBtns(); });
  }

  // v199: news-spike test (08:30 New York) - second, independent way to read the broker clock
  function newsStatus(text, bad, ok) { cardStatus("news-", text, bad, ok); }
  function newsGuard() {
    clearTimeout(newsBusyTimer);
    newsBusyTimer = setTimeout(function () { newsBusy = false; paintNewsBtns(); newsStatus("The test did not finish. Press Run to try again.", true); }, 300000);
  }
  function startNews() {
    var a = api(), sym = $("tzb-sym").value.trim();
    if (!a || !a.start_tz_news) { newsStatus("The news test needs the desktop app.", true); return; }
    if (!sym) { newsStatus("Pick a forex symbol from your broker's list first.", true); return; }
    newsBusy = true; newsRep = null; paintNewsBtns(); cardReset("news-");
    newsGuard();
    newsStatus("Starting...");
    a.start_tz_news(sym).then(function (r) {
      if (r && r.ok === false) { newsBusy = false; clearTimeout(newsBusyTimer); newsStatus(r.error || "Could not start the news test.", true); paintNewsBtns(); }
    }).catch(function () { newsBusy = false; newsStatus("Could not start the news test.", true); paintNewsBtns(); });
  }
  function exportNewsForAi() {
    var a = api(), b = $("tzb-news-export");
    if (!newsRep || !a || !a.export_tz_report) { newsStatus("Export needs the desktop app.", true); return; }
    b.disabled = true;
    a.export_tz_report(newsRep, "news").then(function (r) {
      var ok = !!(r && r.ok);
      cardSaved("news-", ok ? r.path : "", ok ? "" : "Could not save the file.");
    }).catch(function () { cardSaved("news-", "", "Could not save the file."); }).then(function () { paintNewsBtns(); });
  }

  // v201: price-match test (gold vs reference data of a broker with a known clock)
  function priceStatus(text, bad, ok) { cardStatus("price-", text, bad, ok); }
  function priceGuard() {
    clearTimeout(priceBusyTimer);
    priceBusyTimer = setTimeout(function () { priceBusy = false; paintNewsBtns(); priceStatus("The test did not finish. Press Run to try again.", true); }, 1200000);
  }
  function startPrice() {
    var a = api(), sym = $("tzb-gsym").value.trim();
    if (!a || !a.start_tz_price) { priceStatus("The price test needs the desktop app.", true); return; }
    if (!sym) { priceStatus("Pick this broker's gold symbol (XAUUSD / GOLD) first.", true); return; }
    priceBusy = true; priceRep = null; paintNewsBtns(); cardReset("price-");
    priceGuard();
    priceStatus("Starting...");
    a.start_tz_price(sym).then(function (r) {
      if (r && r.ok === false) { priceBusy = false; clearTimeout(priceBusyTimer); priceStatus(r.error || "Could not start the price test.", true); paintNewsBtns(); }
    }).catch(function () { priceBusy = false; priceStatus("Could not start the price test.", true); paintNewsBtns(); });
  }
  function exportPriceForAi() {
    var a = api(), b = $("tzb-price-export");
    if (!priceRep || !a || !a.export_tz_report) { priceStatus("Export needs the desktop app.", true); return; }
    b.disabled = true;
    a.export_tz_report(priceRep, "price").then(function (r) {
      var ok = !!(r && r.ok);
      cardSaved("price-", ok ? r.path : "", ok ? "" : "Could not save the file.");
    }).catch(function () { cardSaved("price-", "", "Could not save the file."); }).then(function () { paintNewsBtns(); });
  }

  function wireTz() {
    if (!$("tzb-mode")) return;
    $("tzb-mode").addEventListener("change", function () { sendMode(); });
    $("tzb-ref").addEventListener("change", sendMode);
    ["tzb-fixed", "tzb-shift"].forEach(function (id) {
      var el = $(id);
      el.addEventListener("keydown", function (e) { e.stopPropagation(); });
      el.addEventListener("input", function () {
        var v = num(el), lim = id === "tzb-fixed" ? [-12, 14] : [-24, 24];
        var ok = v !== null && v >= lim[0] && v <= lim[1];
        el.classList.toggle("sess-invalid", !ok);
        if (ok) sendModeSoon();
      });
    });
    ["sym", "nsym", "gsym"].forEach(function (k) {
      $("tzb-" + k + "-btn").addEventListener("click", function (e) { e.stopPropagation(); closeSymDd(k); $("tzb-" + k + "dd").classList.toggle("open"); });
    });
    document.addEventListener("click", function () { closeSymDd(); });
    $("tzb-clear").addEventListener("click", function () { tzRep = null; cardReset(""); paintNewsBtns(); });
    $("tzb-news-clear").addEventListener("click", function () { newsRep = null; cardReset("news-"); paintNewsBtns(); });
    $("tzb-price-clear").addEventListener("click", function () { priceRep = null; cardReset("price-"); paintNewsBtns(); });
    $("tzb-detect").addEventListener("click", startDetect);
    $("tzb-export").addEventListener("click", exportForAi);
    $("tzb-news").addEventListener("click", startNews);   // v199
    $("tzb-news-export").addEventListener("click", exportNewsForAi);
    $("tzb-price").addEventListener("click", startPrice);
    $("tzb-price-export").addEventListener("click", exportPriceForAi);
    document.addEventListener("App:tzPriceStatus", function (e) {
      var d = e.detail || {};
      priceBusy = true; paintNewsBtns(); priceGuard();
      priceStatus("Running" + (d.total ? " (" + Math.min(d.done + 1, d.total) + "/" + d.total + ")" : "") + (d.text ? " - " + d.text : ""));
    });
    document.addEventListener("App:tzPriceResult", function (e) {
      var r = e.detail || {};
      priceBusy = false; clearTimeout(priceBusyTimer);
      priceRep = r;
      renderPriceReport(r); paintNewsBtns();
      priceStatus(r.message || (r.decided ? "Done." : "No result."), !r.decided, r.decided);
    });
    document.addEventListener("App:tzNewsStatus", function (e) {
      var d = e.detail || {};
      newsBusy = true; paintNewsBtns(); newsGuard();
      newsStatus("Running" + (d.total ? " (" + Math.min(d.done + 1, d.total) + "/" + d.total + ")" : "") + (d.text ? " - " + d.text : ""));
    });
    document.addEventListener("App:tzNewsResult", function (e) {
      var r = e.detail || {};
      newsBusy = false; clearTimeout(newsBusyTimer);
      newsRep = r;
      renderNewsReport(r); paintNewsBtns();
      newsStatus(r.message || (r.decided ? "Done." : "No result."), !r.decided, r.decided);
    });
    document.addEventListener("App:tzState", function (e) { tzSt = e.detail || tzSt; paintTz(); paintLocalTz(); });
    document.addEventListener("App:tzDetectStatus", function (e) {
      var d = e.detail || {};
      tzBusy = true; paintNewsBtns(); busyGuard();
      tzStatus("Running" + (d.total ? " (" + Math.min(d.done + 1, d.total) + "/" + d.total + ")" : "") + (d.text ? " - " + d.text : ""));
    });
    document.addEventListener("App:tzDetectResult", function (e) {
      var r = e.detail || {};
      tzBusy = false; clearTimeout(tzBusyTimer);
      tzRep = r;
      paintTz();
      tzStatus(r.message || (r.decided ? "Detected." : "No result."), !r.decided, r.decided);   // v215: report only
    });
    fillSymbols();
    paintTz();
  }

  // Defaults visible right away; saved state replaces them once loaded.
  wireTz();
  renderRows(); renderPresetList(); publish(); paintLocalTz();
  if (window.pywebview && window.pywebview.api) load();
  else window.addEventListener("pywebviewready", load);

  App.SessionsSettings = { activate: function () { fillSymbols(); paintTz(); }, deactivate: function () { closeDropdown(); closeSymDd(); closeSaveBox(); } };
})();

// v152: titlebar sessions On/Off switch (only hides/shows the chart bands; session settings unchanged)
// v166: the state is remembered across restarts (see ui-toggles.js)
(function () {
  var off = false;
  var A = window.App;
  function refresh() { try { if (A && A.DrawingEngine && A.DrawingEngine.refreshSessions) A.DrawingEngine.refreshSessions(); } catch (e) { /* engine not ready yet */ } }
  function applyOff(v) { off = !!v; document.body.classList.toggle("sess-off", off); refresh(); }
  if (A && A.UiToggles) A.UiToggles.bind("sess-off", "sess-off", applyOff);
  else { try { off = localStorage.getItem("sess-off") === "1"; } catch (e) { /* default on */ } document.body.classList.toggle("sess-off", off); }
  var b = document.getElementById("titlebar-sess");
  if (!b) return;
  b.addEventListener("click", function () {
    off = !off; document.body.classList.toggle("sess-off", off);
    if (A && A.UiToggles) A.UiToggles.save("sess-off", "sess-off", off);
    else { try { localStorage.setItem("sess-off", off ? "1" : "0"); } catch (e) { /* ignore */ } }
    refresh();
  });
})();
