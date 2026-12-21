// =============================================================================
// v124: Replay start/TF-change now shows only the partial candle up to the playhead;
// building no longer aliases the window candle (ticks were ignored until next bucket).
// replay-bar.js — v41: Bar Replay + Sliding Window parity.
//
// Lets the user pick a point in the past, hides every candle after it, and
// then plays the chart forward from that point exactly like a live feed.
 // v41 also gives Replay the same bounded two-partition Sliding Window used
 // by normal navigation, including timestamp-based older/newer edge loading —
// at a chosen speed multiplier (1x/5x/10x/30x/60x) — using nothing but data
// already exposed by the existing pywebview API (get_history_bounds,
// get_history_window and get_history_page_after — no backend changes).
//
// Design, in one paragraph: the engine always streams the FINEST cached
// granularity (1-second candles, timeframe key "1") forward from the chosen
// point, one small paged fetch at a time, and aggregates those 1-second
// candles into whatever timeframe is currently on screen — exactly the way
// chart-core.js's own live-tick merge already builds the active timeframe's
// last candle out of incoming ticks (see mergeAuthoritativeTail). Driving
// everything off the 1-second stream, rather than re-fetching the active
// timeframe repeatedly, is what makes "10x on a 1m chart" and "60x on a 1m
// chart" (see the spec's two worked examples) fall out of the SAME simple
// rule (`speed` 1-second candles delivered per real second) instead of
// needing a special case per timeframe.
//
// A single setInterval — reset only when the speed or the play/pause state
// changes — drives playback. That, plus a small look-ahead buffer of
// already-fetched 1-second candles, is the entire runtime cost: one timer,
// one array, no per-frame work, regardless of how fast replay is running.
// =============================================================================

(function () {
  "use strict";

  var App = window.App;
  var dom = App.dom;

  // ---- module state ---------------------------------------------------
  App.replayActive = false;      // Replay mode on (bar visible, header icon gold)
  App.replayPlaying = false;     // currently advancing candles
  App.replaySpeed = 1;           // 1 | 5 | 10 | 30 | 60
  App.replayTf = null;           // the timeframe Replay was started for (locked)

  var queue = [];                // buffered 1s candles not yet consumed
  var cursorTime = null;         // last 1s time already fetched up through
  var fetching = false;          // a get_history_page_after(1, ...) is in flight
  var reachedLive = false;       // the 1s stream has caught up to now
  var building = null;           // in-progress aggregate candle for App.replayTf
  var rangeB = null;             // v249: Fixed Range builder while App.replayTf is a Range timeframe
  function isRg(tf) { return !!(App.VirtualTf && App.VirtualTf.isRange(tf)); }   // v249
  var timer = null;              // setInterval id while playing
  var hasSelection = false;      // a Select Date target has been applied
  var lastFedTime = null;        // v40 Update 4: 1s-time of the last candle
                                  // actually consumed into `building` — the
                                  // replay "playhead". Used both to reseed
                                  // App.replayTf on a dynamic timeframe
                                  // change and to size the Update 5 object
                                  // visibility cutoff.
  var forceHiddenIds = [];       // v40 Update 5: ids of objects THIS module
                                  // hid because they sit after the replay
                                  // cutoff — never objects the user already
                                  // had hidden themselves (those are left
                                  // alone on entry and exit alike).

  var PREFETCH_CHUNK = 600;      // ~10 minutes of 1s candles per page
  var PREFETCH_LOW_WATER = 80;   // fetch more once the buffer drops below this
  // v40.1 perf fix: feedOneCandle() used to arr.push() forever with no
  // eviction — a 30-60x replay session run for a while builds tens of
  // thousands of resident candles on the active timeframe (worse still
  // across every open multi-chart panel at once, see multi-panel.js),
  // which is exactly the RAM growth + progressive slowdown reported after
  // long multi-chart sessions. Cap resident candles the same way ordinary
  // Sliding-Window history already does, and only trim in batches (not on
  // every single tick) so the occasional series.setData() this requires
  // stays rare.

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtDate(ts) {
    var d = new Date(Number(ts) * 1000);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }
  function fmtTime(ts) {
    var d = new Date(Number(ts) * 1000);
    return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + ":" + pad2(d.getUTCSeconds());
  }

  // =====================================================================
  // Header toggle — enter/exit Replay mode.
  // =====================================================================
  function setToggleActive(active) {
    dom.replayBarToggle.classList.toggle("active", active);
    dom.replayBar.classList.toggle("open", active);
  }

  function enterReplayMode() {
    if (App.replayActive) return;
    App.replayActive = true;
    App.replayTf = App.currentTf;
    hasSelection = false;
    setToggleActive(true);
    dom.replayBar.classList.add("rb-waiting");
    document.dispatchEvent(new CustomEvent("App:replayMode"));  // v182
    if (App.DrawingEngine && App.DrawingEngine.setReplayFolderHidden) App.DrawingEngine.setReplayFolderHidden(false); // v120
    // v40 Update 4: the reference timeframe dropdown stays fully usable
    // while Replay is active/playing — see App.ReplayBar.changeTimeframe()
    // and buildTfDropdown()'s click handler in chart-core.js.
    setPlayIcon(false);
    // v40 Update 6: jump straight into Select Date so the user isn't left
    // looking at an empty "waiting" bar with no obvious next step.
    openSelectDate(true);
  }

  function exitReplayMode() {
    if (!App.replayActive) return;
    stopPlayback();
    // v120: remember the playhead so the next Replay can resume from it.
    if (hasSelection && lastFedTime !== null && App.ReplayTrade) App.ReplayTrade.saveLast(lastFedTime);
    App.replayActive = false;
    hasSelection = false;
    building = null;
    rangeB = null;   // v249
    queue = [];
    cursorTime = null;
    lastFedTime = null;
    reachedLive = false;
    fetching = false;
    App.replayTf = null;
    App.replayCutoffByTf = {};
    setToggleActive(false);
    dom.replayBar.classList.add("rb-waiting");
    // v40 Update 5: give back every object Replay hid on our own account,
    // and drop every object the user drew WHILE Replay was active — both
    // are scoped to the replay session that's now ending.
    restoreObjectVisibility();
    if (App.DrawingEngine && App.DrawingEngine.setReplayFolderHidden) App.DrawingEngine.setReplayFolderHidden(true); // v120
    restoreLiveData();
    document.dispatchEvent(new CustomEvent("App:replayExited"));
  }

  // Reload the active timeframe fresh from the backend and jump back to the
  // live edge — undoes the temporary "future candles hidden" truncation
  // Select Date applied, and resumes normal live-tick merging (guarded off
  // in chart-core.js by App.replayActive, which is now false again).
  function restoreLiveData() {
    var tf = App.currentTf;
    if (tf === null || !window.pywebview || !window.pywebview.api) return;
    var w = App.windowByTf[tf];
    // Forces ChartCore.jumpToLatest() to take its full-refetch branch
    // instead of the "already live, just scroll" shortcut — the resident
    // window here may still be a truncated Replay snapshot.
    if (w) w.rightIsLive = false;
    if (App.ChartCore && App.ChartCore.jumpToLatest) App.ChartCore.jumpToLatest();
  }

  dom.replayBarToggle.addEventListener("click", function () {
    if (App.replayActive) exitReplayMode();
    else enterReplayMode();
  });

  dom.replayCloseBtn.addEventListener("click", exitReplayMode);

  // =====================================================================
  // Select Date modal.
  // =====================================================================
  var calYear = null, calMonth = null;   // month currently shown (0-indexed)
  var calSelectedTs = null;              // seconds, floored to the day
  var resumeTs = null;                   // v120: proposed resume time (broker time)
  var bounds = null;                     // {first_time, last_time} for tf=1

  var WEEKDAY_LABELS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

  function isoWeekday(d) { // 0=Mon..6=Sun
    return (d.getUTCDay() + 6) % 7;
  }

  function dayBoundsOk(ts) {
    if (App.Tz) ts = App.Tz.toBroker(ts);  // v92: picker is in system time
    if (!bounds || bounds.first_time === null || bounds.last_time === null) return true;
    return ts >= Number(bounds.first_time) && ts <= Number(bounds.last_time);
  }

  function renderCalendar() {
    dom.rbdCalTitle.textContent = new Date(Date.UTC(calYear, calMonth, 1))
      .toLocaleString("en-US", { month: "long", timeZone: "UTC" }) + " " + calYear;

    var grid = dom.rbdCalGrid;
    grid.innerHTML = "";
    WEEKDAY_LABELS.forEach(function (lbl) {
      var el = document.createElement("div");
      el.className = "rbd-cal-dow";
      el.textContent = lbl;
      grid.appendChild(el);
    });

    var firstOfMonth = new Date(Date.UTC(calYear, calMonth, 1));
    var leading = isoWeekday(firstOfMonth);
    var daysInMonth = new Date(Date.UTC(calYear, calMonth + 1, 0)).getUTCDate();

    for (var i = 0; i < leading; i++) {
      var blank = document.createElement("div");
      blank.className = "rbd-cal-day rbd-cal-day-out";
      grid.appendChild(blank);
    }

    var selectedDayTs = calSelectedTs === null ? null : Math.floor(calSelectedTs / 86400) * 86400;

    for (var day = 1; day <= daysInMonth; day++) {
      var dayTs = Math.floor(Date.UTC(calYear, calMonth, day) / 1000);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rbd-cal-day";
      btn.textContent = String(day);
      if (!dayBoundsOk(dayTs)) btn.classList.add("rbd-cal-day-disabled");
      if (selectedDayTs !== null && dayTs === selectedDayTs) btn.classList.add("rbd-cal-day-selected");
      (function (ts) {
        btn.addEventListener("click", function () {
          selectDay(ts);
        });
      })(dayTs);
      grid.appendChild(btn);
    }
  }

  function selectDay(dayTs) {
    // Keep whatever time-of-day is currently in the time field.
    var timeParts = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((dom.rbdTimeInput.value || "").trim());
    var hh = timeParts ? Number(timeParts[1]) : 0;
    var mm = timeParts ? Number(timeParts[2]) : 0;
    var ss = timeParts ? Number(timeParts[3] || 0) : 0;
    calSelectedTs = dayTs + hh * 3600 + mm * 60 + ss;
    dom.rbdDateInput.value = fmtDate(dayTs);
    renderCalendar();
    validateFields();
  }

  function shiftMonth(delta) {
    calMonth += delta;
    if (calMonth < 0) { calMonth = 11; calYear--; }
    if (calMonth > 11) { calMonth = 0; calYear++; }
    renderCalendar();
  }

  function parseFields() {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dom.rbdDateInput.value || "").trim());
    var tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((dom.rbdTimeInput.value || "").trim());
    if (!dm || !tm) return null;
    var year = Number(dm[1]), month = Number(dm[2]), day = Number(dm[3]);
    var hh = Number(tm[1]), mm = Number(tm[2]), ss = Number(tm[3] || 0);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hh > 23 || mm > 59 || ss > 59) return null;
    var ms = Date.UTC(year, month - 1, day, hh, mm, ss);
    var d = new Date(ms);
    if (isNaN(ms) || d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return Math.round(ms / 1000);
  }

  function validateFields() {
    var ts = parseFields();
    var ok = ts !== null && dayBoundsOk(ts);
    dom.rbdDateInput.classList.toggle("rbd-invalid", ts === null);
    dom.rbdTimeInput.classList.toggle("rbd-invalid", ts === null);
    dom.rbdSelectBtn.disabled = !ok;
    dom.rbdSelectBtn.style.opacity = ok ? "" : "0.4";
    if (ts !== null) calSelectedTs = ts;
    return ok ? ts : null;
  }

  function openSelectDate(fromToggle) {
    if (!App.replayActive || App.currentTf === null || !window.pywebview) return;
    App.DrawingContextMenu && App.DrawingContextMenu.close && App.DrawingContextMenu.close();

    var current = App.candlesByTf[App.currentTf] || [];
    var seedTs = current.length ? current[current.length - 1].time : Math.floor(Date.now() / 1000);
    // v120: opening Replay proposes the previous replay's last time (resume).
    var last = fromToggle === true && App.ReplayTrade ? App.ReplayTrade.getLast() : null;
    resumeTs = last;
    if (last) seedTs = last;
    var titleEl = document.getElementById("rbd-title");
    if (titleEl) titleEl.textContent = last ? "Resume previous replay" : "Select date";
    if (App.Tz) seedTs = App.Tz.toUser(seedTs);  // v92
    dom.rbdDateInput.value = fmtDate(seedTs);
    dom.rbdTimeInput.value = fmtTime(seedTs);
    calSelectedTs = seedTs;
    var d = new Date(seedTs * 1000);
    calYear = d.getUTCFullYear();
    calMonth = d.getUTCMonth();

    dom.rbdBackdrop.classList.add("open");
    renderCalendar();

    window.pywebview.api.get_history_bounds(1).then(function (b) {
      bounds = b || null;
      // v120: saved time outside the cached data -> fall back to the normal default.
      if (resumeTs && !dayBoundsOk(App.Tz ? App.Tz.toUser(resumeTs) : resumeTs)) {
        resumeTs = null;
        var t0 = current.length ? current[current.length - 1].time : Math.floor(Date.now() / 1000);
        if (App.Tz) t0 = App.Tz.toUser(t0);
        dom.rbdDateInput.value = fmtDate(t0); dom.rbdTimeInput.value = fmtTime(t0);
        calSelectedTs = t0;
        if (titleEl) titleEl.textContent = "Select date";
      }
      renderCalendar();
      validateFields();
    }).catch(function () {
      bounds = null;
    });
  }

  function closeSelectDate() {
    dom.rbdBackdrop.classList.remove("open");
  }

  // v138: the same Select Date window, opened by Journal Mode's "+" button to choose a new journal's
  // date-time (opts: title, seed = broker time, onSelect(brokerTs)). Works with or without Replay.
  var customPick = null;
  function openPicker(opts) {
    if (!window.pywebview || !opts) return;
    customPick = opts;
    var seed = Number(opts.seed) || Math.floor(Date.now() / 1000);
    var titleEl = document.getElementById("rbd-title");
    if (titleEl) titleEl.textContent = opts.title || "Select date";
    if (App.Tz) seed = App.Tz.toUser(seed);
    dom.rbdDateInput.value = fmtDate(seed);
    dom.rbdTimeInput.value = fmtTime(seed);
    calSelectedTs = seed;
    var d = new Date(seed * 1000);
    calYear = d.getUTCFullYear();
    calMonth = d.getUTCMonth();
    dom.rbdBackdrop.classList.add("open");
    renderCalendar();
    window.pywebview.api.get_history_bounds(1).then(function (b) {
      bounds = b || null;
      renderCalendar();
      validateFields();
    }).catch(function () { bounds = null; });
  }

  // v132 (bug fix): dismissing the Select Date window (X, Cancel, Esc, click outside) while Replay has no
  // start point yet used to leave Replay on, with the bar still waiting for a date. It now exits Replay
  // completely (bar closed, header icon unselected). Re-opening the window mid-replay and cancelling keeps
  // the running replay, since a start point already exists then.
  function cancelSelectDate() {
    if (customPick) { customPick = null; closeSelectDate(); return; }  // v138
    closeSelectDate();
    if (App.replayActive && !hasSelection) exitReplayMode();
  }

  dom.replaySelectDateBtn.addEventListener("click", openSelectDate);
  dom.rbdClose.addEventListener("click", cancelSelectDate);
  dom.rbdCancelBtn.addEventListener("click", cancelSelectDate);
  dom.rbdCalPrev.addEventListener("click", function () { shiftMonth(-1); });
  dom.rbdCalNext.addEventListener("click", function () { shiftMonth(1); });
  [dom.rbdDateInput, dom.rbdTimeInput].forEach(function (el) {
    el.addEventListener("input", validateFields);
    el.addEventListener("keydown", function (evt) {
      if (evt.key === "Enter") { evt.preventDefault(); dom.rbdSelectBtn.click(); }
      else if (evt.key === "Escape") { evt.preventDefault(); cancelSelectDate(); }
    });
  });
  dom.rbdBackdrop.addEventListener("mousedown", function (evt) {
    if (evt.target === dom.rbdBackdrop) cancelSelectDate();
  });

  dom.rbdSelectBtn.addEventListener("click", function () {
    var ts = validateFields();
    if (ts === null) return;
    closeSelectDate();
    if (customPick) {  // v138: Journal Mode's "+" picked a date-time
      var cb = customPick.onSelect;
      customPick = null;
      if (cb) cb(App.Tz ? App.Tz.toBroker(ts) : ts);
      return;
    }
    beginReplayAt(App.Tz ? App.Tz.toBroker(ts) : ts);  // v92
  });

  // =====================================================================
  // v40 Update 5: temporary future-object hiding.
  // Objects anchored after the chosen replay point are hidden for the
  // duration of the replay session — using the SAME `hidden` flag the
  // Object Tree's own eye icon uses, so no rendering/hit-test code
  // anywhere else needs to know Replay exists — but only ever objects
  // that weren't already hidden by the user, and only ever undone by this
  // module's own restoreObjectVisibility(). getAnchorTime() already
  // returns null for hlines (no time component), so those are correctly
  // left alone/always visible, exactly like every other timeframe-
  // independent view of these objects.
  // =====================================================================
  function applyObjectVisibility(cutoffTime) {
    restoreObjectVisibility();
    if (!App.DrawingEngine || !App.DrawingEngine.getAnchorTime) return;
    var rf = {};
    App.objectFolders.forEach(function (f) { if (f.replay) rf[f.id] = true; });
    App.normalObjects().forEach(function (obj) {  // v138: the objects of a journal are never Replay-hidden
      if (obj.hidden) return; // already hidden by the user - leave it alone
      var t = App.DrawingEngine.getAnchorTime(obj);
      if (t === null || t === undefined) return;
      if (t > cutoffTime) {
        obj.hidden = true;
        obj._replayHid = true; // v126: temporary Replay hiding is never saved to disk
        if (rf[obj.folderId]) obj._replayFut = true;   // v250: a Replay Objects item ahead of the playhead is also left out of the Object Tree
        forceHiddenIds.push(obj.id);
      }
    });
    if (App.ObjectsPanel && App.ObjectsPanel.refresh) App.ObjectsPanel.refresh();
  }

  function restoreObjectVisibility() {
    if (!forceHiddenIds.length) return;
    forceHiddenIds.forEach(function (id) {
      var nl = App.normalObjects();  // v138
      for (var i = 0; i < nl.length; i++) {
        if (nl[i].id === id) { if (nl[i]._replayHid) nl[i].hidden = false; nl[i]._replayHid = false; nl[i]._replayFut = false; break; } // v126 (v250: _replayFut)
      }
    });
    forceHiddenIds = [];
    if (App.DrawingPersistence) App.DrawingPersistence.scheduleSave(true); // v126 (v211: not a journal edit)
    if (App.ObjectsPanel && App.ObjectsPanel.refresh) App.ObjectsPanel.refresh();
  }

  // v41: convert the bounded Jump-Time result into the same two-slot
  // representation used by normal live startup. The rightmost slot is the
  // current Replay playhead; older history is loaded lazily by the existing
  // Sliding Window edge loader. No third resident partition is introduced.
  function rebaseReplayWindow(tf, candles, jumpWindow, pageIsOldest) {
    var clean = (candles || []).slice();
    var w = App.SlidingWindow.create();
    // Jump Time already gave us one bounded historical partition ending at
    // the selected point. Keep that complete partition as Replay's right
    // slot. Do NOT manufacture a second partition by slicing it again: the
    // normal Sliding Window starts with one resident slot and creates the
    // second only when the user approaches an edge.
    w.older = null;
    w.newer = clean;
    w.rightIsLive = false;      // Replay never claims the real-Live slot.
    w.rightIsReplay = true;     // the right slot is the Replay playhead.
    // Preserve the exact oldest-boundary decision already made by the shared
    // Jump-Time transaction. This is the critical difference from the old
    // V41 implementation: a one-partition Replay window is NOT automatically
    // considered exhausted just because its `older` slot is null.
    w.exhaustedOlder = jumpWindow ? !!jumpWindow.exhaustedOlder : !!pageIsOldest;
    App.windowByTf[tf] = w;
    App.candlesByTf[tf] = App.SlidingWindow.combine(w);
    App.edgeLoadArmed.older = true;
    App.edgeLoadArmed.newer = true;
    if (!App.replayCutoffByTf) App.replayCutoffByTf = {};
    App.replayCutoffByTf[tf] = w.newer.length ? w.newer[w.newer.length - 1].time : null;
  }

  // =====================================================================
  // Applying the chosen point: hide every future candle on the active
  // timeframe and jump the view to it, reusing the existing Jump Time
  // sliding-window mechanics (jumpToTimestamp) rather than duplicating
  // them — Select Date's "hide the future, land on this moment" is just
  // that same jump, plus one truncation of the freshly-loaded array.
  // =====================================================================
  // v124: the candle containing the playhead must hold only 1s data up to
  // `ts`. Rebuilds that last candle (as a NEW object) from <=tf 1s rows.
  // v249: Fixed Range - the candle holding the playhead is rebuilt by the backend (state after folding the 1s candles
  // up to `ts`); candles before it are complete, anything after it is dropped. Resolves {candles, state} (state null = unchanged).
  function rangeTail(tf, candles, ts) {
    var api = window.pywebview && window.pywebview.api;
    if (!api || !api.get_range_replay_state) return Promise.resolve({ candles: candles, state: null });
    return api.get_range_replay_state(tf, ts).then(function (st) {
      if (!st) return { candles: candles, state: null };
      var out = candles.filter(function (c) { return Number(c.time) < st.time; });
      out.push({ time: st.time, open: st.open, high: st.high, low: st.low, close: st.close });
      return { candles: out, state: st };
    }).catch(function () { return { candles: candles, state: null }; });
  }

  function fitTailToPlayhead(tf, candles, ts) {
    if (isRg(tf)) return rangeTail(tf, candles, ts).then(function (r) { return r.candles; });   // v249
    var target = App.tfBucket(ts, tf);
    var api = window.pywebview && window.pywebview.api;
    var last = candles.length ? candles[candles.length - 1] : null;
    if (tf <= 1 || !last || last.time !== target || !api || !api.get_history_page_after) {
      return Promise.resolve(candles);
    }
    // v235: 1w / 1M (and 12h..1D) used to read up to 600 000 - 2.6 M one-second rows here. Whole
    // stored `mid` candles (5m, or 1h for 1w/1M) cover the bulk; only the playhead's own
    // partial `mid` candle is read from 1s rows, so the playhead is still exact to the second.
    var mid = tf > 86400 ? 3600 : tf > 3600 ? 300 : 1;
    function rows(p) { return Array.isArray(p) ? p : ((p && p.candles) || []); }
    var midEnd = mid > 1 ? Math.floor(ts / mid) * mid : target;   // start of the playhead's partial `mid` candle
    var part1 = mid > 1 && midEnd > target
      ? api.get_history_page_after(mid, target - 1, Math.ceil((midEnd - target) / mid) + 1)
          .then(function (p) { return rows(p).filter(function (c) { return c.time >= target && c.time < midEnd; }); })
      : Promise.resolve([]);
    var from1 = mid > 1 ? midEnd : target;
    var part2 = api.get_history_page_after(1, from1 - 1, Math.min(mid > 1 ? mid : tf, ts - from1 + 1))
      .then(function (p) { return rows(p).filter(function (c) { return c.time >= from1 && c.time <= ts; }); });
    return Promise.all([part1, part2]).then(function (parts) {
      var cs = parts[0].concat(parts[1]);
      var out = candles.slice(0, -1);
      if (cs.length) {
        var n = { time: target, open: cs[0].open, high: cs[0].high, low: cs[0].low, close: cs[cs.length - 1].close };
        for (var k = 1; k < cs.length; k++) {
          if (cs[k].high > n.high) n.high = cs[k].high;
          if (cs[k].low < n.low) n.low = cs[k].low;
        }
        out.push(n);
      }
      return out;
    }).catch(function () { return candles; });
  }

  // v133: Jump while Replay is active - a Jump Time window (before/after) may never show candles past the
  // playhead. Clips both sides; if the window reaches the playhead candle, its tail is rebuilt only up to
  // the playhead (reached = true -> caller marks the window as the Replay edge).
  function clipJump(tf, before, after) {
    var cp = Number(App.ReplayBar.getReplayPointTime());
    if (!isFinite(cp)) return Promise.resolve({ before: before, after: after, reached: false, cp: null });
    var b = before.filter(function (c) { return Number(c.time) <= cp; });
    var a = after.filter(function (c) { return Number(c.time) <= cp; });
    var all = a.length ? a : b, last = all[all.length - 1];
    if (isRg(tf)) {   // v249: reached = the window holds the candle that contains the playhead
      return rangeTail(tf, all, cp).then(function (r) {
        var ft = r.state ? r.state.time : null;
        if (ft === null || !last || Number(last.time) < ft) return { before: b, after: a, reached: false, cp: cp };
        return a.length ? { before: b, after: r.candles, reached: true, cp: cp } : { before: r.candles, after: a, reached: true, cp: cp };
      });
    }
    var reached = !!last && Number(last.time) >= App.tfBucket(cp, tf);
    if (!reached) return Promise.resolve({ before: b, after: a, reached: false, cp: cp });
    return fitTailToPlayhead(tf, all, cp).then(function (fit) {
      return a.length ? { before: b, after: fit, reached: true, cp: cp } : { before: fit, after: a, reached: true, cp: cp };
    });
  }

  function cloneC(c) {
    return c ? { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close } : null;
  }

  // v126: Replay start no longer uses the Jump Time jump (it painted the future candles for a moment
  // and centred the playhead). Like Multichart panels 2/3, only history up to the playhead is read
  // and drawn, and the playhead sits at the right edge from the very first paint.
  function beginReplayAt(ts) {
    var tf = App.currentTf, api = window.pywebview && window.pywebview.api;
    if (tf === null || !api || !api.get_history_page) return;
    stopPlayback();

    var rg = isRg(tf), rState = null;   // v249
    var target = App.tfBucket(ts, tf);
    var reqGen = ++App.historyGeneration;          // cancels in-flight history loads / jumps
    ++App.jumpTimeRequestGeneration;
    var token = (App.ChartCore && App.ChartCore.acquireLoadingLock)
      ? App.ChartCore.acquireLoadingLock(tf, "jump") : (App.loadingDirectionByTf[tf] = "jump", null);
    function unlock() {
      if (token !== null && App.ChartCore && App.ChartCore.releaseLoadingLock) App.ChartCore.releaseLoadingLock(tf, token);
      else App.loadingDirectionByTf[tf] = null;
    }

    api.get_history_page(tf, Number(ts) + 1, App.LAZY_LOAD_CHUNK).then(function (payload) {
      var cs = Array.isArray(payload) ? payload : ((payload && payload.candles) || []);
      var isOldest = !!(payload && !Array.isArray(payload) && payload.is_oldest);
      cs = cs.filter(function (c) { return c.time <= target; });   // never any future candle
      if (!cs.length || reqGen !== App.historyGeneration || App.currentTf !== tf || !App.replayActive) { unlock(); return null; }
      if (rg) return rangeTail(tf, cs, ts).then(function (r) { rState = r.state; return { fitted: r.candles, isOldest: isOldest }; });   // v249
      return fitTailToPlayhead(tf, cs, ts).then(function (fitted) { return { fitted: fitted, isOldest: isOldest }; });
    }).then(function (r) {
      if (!r) return;
      if (reqGen !== App.historyGeneration || App.currentTf !== tf || !App.replayActive) { unlock(); return; }
      var DE = App.DrawingEngine, hide = !!(DE && DE.setJumpRenderSuppressed);
      App.jumpTransactionActive = true;             // edge loader stays quiet during this one move
      if (App.ChartCore && App.ChartCore.setAutoFit) App.ChartCore.setAutoFit(true);
      if (hide) DE.setJumpRenderSuppressed(true);
      rebaseReplayWindow(tf, r.fitted, null, r.isOldest);
      var arr = App.candlesByTf[tf];
      if (App.series) App.series.setData(arr);
      if (arr.length && App.chart) App.chart.timeScale().scrollToRealTime();
      if (rg) {   // v249: cutoff = the playhead candle's own time; ticks fold into a Range builder
        rangeB = rState ? App.RangeReplay.create(rState, tf) : null;
        target = arr.length ? arr[arr.length - 1].time : target;
      } else rangeB = null;
      finishBegin(tf, target, tf > 1 ? ts : target, arr);   // hides future objects before the reveal
      unlock();
      if (hide && DE.revealAfterJumpSettles) DE.revealAfterJumpSettles(function () { App.jumpTransactionActive = false; });
      else { if (hide) DE.setJumpRenderSuppressed(false); App.jumpTransactionActive = false; }
    }).catch(function (err) {
      unlock();
      App.jumpTransactionActive = false;
      console.error("Bar Replay: start failed:", err);
    });
  }

  function finishBegin(tf, target, at, arr) {
    if (arr.length && App.ChartCore && App.ChartCore.setLivePrice) App.ChartCore.setLivePrice(arr[arr.length - 1].close);
    App.replayTf = tf;
    if (!App.replayCutoffByTf) App.replayCutoffByTf = {};
    App.replayCutoffByTf[tf] = target;
    building = arr.length && arr[arr.length - 1].time === target ? cloneC(arr[arr.length - 1]) : null; // v124: never alias window candle
    queue = [];
    reachedLive = false;
    fetching = false;
    // Next 1s candle to stream in is the first one after `at`.
    cursorTime = tf > 1 ? at : target + tf - 1;
    lastFedTime = cursorTime;
    hasSelection = true;
    dom.replayBar.classList.remove("rb-waiting");
    applyObjectVisibility(at);
    document.dispatchEvent(new CustomEvent("App:replayStarted", { detail: { ts: target, tf: tf, at: at, price: arr.length ? arr[arr.length - 1].close : undefined } }));
    prefetch();
  }

  // =====================================================================
  // Playback engine.
  // =====================================================================
  function prefetch() {
    if (fetching || reachedLive || cursorTime === null) return;
    if (!window.pywebview || !window.pywebview.api) return;
    fetching = true;
    window.pywebview.api.get_history_page_after(1, cursorTime, PREFETCH_CHUNK).then(function (payload) {
      fetching = false;
      var candles = Array.isArray(payload) ? payload : ((payload && payload.candles) || []);
      var isLatest = !!(payload && !Array.isArray(payload) && payload.is_latest);
      if (candles.length) {
        cursorTime = candles[candles.length - 1].time;
        for (var i = 0; i < candles.length; i++) queue.push(candles[i]);
      }
      if (isLatest && !candles.length) reachedLive = true;
    }).catch(function (err) {
      fetching = false;
      console.error("Bar Replay: prefetch failed:", err);
    });
  }

  // v126: the playhead is also saved while Replay runs (at most every 5 s) and when the window
  // closes, so quitting with Replay still on resumes from the last position.
  var lastPosSaveAt = 0;
  function savePlayhead(now) {
    if (!App.replayActive || !hasSelection || lastFedTime === null || !App.ReplayTrade) return;
    lastPosSaveAt = Date.now();
    App.ReplayTrade.saveLast(lastFedTime, now);
  }
  window.addEventListener("beforeunload", function () { savePlayhead(true); });
  window.addEventListener("pagehide", function () { savePlayhead(true); });

  function feedOneCandle(c) {
    lastFedTime = c.time;
    if (Date.now() - lastPosSaveAt > 5000) savePlayhead(false);
    var tf = App.replayTf;
    var rl = (tf !== null && rangeB) ? rangeB.feed(c) : null;   // v249: Range candles changed by this 1s candle
    if (tf !== null) {
      if (!App.replayCutoffByTf) App.replayCutoffByTf = {};
      if (!rl) App.replayCutoffByTf[tf] = App.tfBucket(c.time, tf);
      else if (rl.length) App.replayCutoffByTf[tf] = rl[rl.length - 1].time;
    }

    // v41 perf: the overlay's render loop repaints every frame while
    // App.replayActive && App.replayPlaying (see drawing-engine.js's
    // surfaceNeedsPaint), so this isn't strictly needed while playing
    // - but it's cheap and covers the single frame right after playback
    // pauses on this exact candle, so the paused frame isn't stale by up
    // to one heartbeat interval.
    if (App.DrawingEngine && App.DrawingEngine.requestRender) App.DrawingEngine.requestRender();

    // Keep the Replay aggregate advancing even while the user is looking at
    // older partitions. The visible Sliding Window is updated only when its
    // right slot is currently the Replay edge, exactly like Live stops
    // mutating a user-panned historical window. When the user returns right,
    // syncPrimaryWindow() catches the resident window up to this playhead.
    var bucket = (tf === null || rl) ? null : App.tfBucket(c.time, tf);
    if (rl) {
      if (rl.length) building = rl[rl.length - 1];   // fresh object every tick
    } else if (tf !== null) {
      if (!building || building.time !== bucket) {
        building = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close };
      } else {
        if (c.high > building.high) building.high = c.high;
        if (c.low < building.low) building.low = c.low;
        building.close = c.close;
      }
    }

    // v40/v41: companion panels receive the exact same 1-second stream.
    document.dispatchEvent(new CustomEvent("App:replayCandle", { detail: c }));

    if (tf === null || !App.series || !building || (rl && !rl.length)) return;
    var w = App.windowByTf[tf];
    if (!w || !w.rightIsReplay) {
      // User is panned into older history; playback continues in the
      // background, but the visible historical window remains untouched.
      return;
    }

    // Update 1 (V67): `building` is one mutable object reused for every
    // tick inside the current bucket (see above - it's only replaced when
    // the bucket itself rolls over). mergeReplayTail() stores whatever
    // object it's given directly into the Sliding Window (no copy), so
    // after the bucket's first tick, w.newer's last candle *is* `building`
    // - the exact same reference. From the second tick onward,
    // tailChangesWindow() was then comparing that stored reference against
    // `building` itself (i.e. an object against itself), which is always
    // value-equal, so every tick after the first looked like "no change"
    // and both the window and App.series.update() were skipped for the
    // rest of the bucket. The forming candle was left frozen at its very
    // first tick's O/H/L/C (visually a flat dot) until the bucket rolled
    // over and setData() repainted everything from scratch - indistinguish-
    // able from a normal reload. At 1x this is a one-second glitch on the
    // currently-forming bar and easy to miss; at high Replay speeds (e.g.
    // 60x) a whole higher-timeframe bar (60 seconds) is built and shown in
    // ~1 real second, so the frozen/dotted look is what's on screen for
    // most of that bar's visible lifetime. Passing a fresh snapshot object
    // on every tick (instead of the shared mutable one) gives the sliding
    // window a genuinely new value to diff each time, so every tick's
    // O/H/L/C reaches the chart again, at every Replay speed.
    var buildingSnapshot = rl ? building : {
      time: building.time,
      open: building.open,
      high: building.high,
      low: building.low,
      close: building.close
    };

    var visibleLogical = App.chart ? App.chart.timeScale().getVisibleLogicalRange() : null;
    var transition = App.SlidingWindow.mergeReplayTail(w, rl || [buildingSnapshot], App.LAZY_LOAD_CHUNK);
    if (!transition.changed) return;
    App.windowByTf[tf] = transition.window;
    App.candlesByTf[tf] = App.SlidingWindow.combine(transition.window);

    if (transition.rolled.length) {
      App.series.setData(App.candlesByTf[tf]);
      if (visibleLogical) {
        var shift = transition.window.older ? 0 : -transition.rolled.length;
        var desiredRange = { from: visibleLogical.from + shift, to: visibleLogical.to + shift };
        // v71.1: this candle-close (bucket rollover) branch used to restore
        // the view with a plain public setVisibleLogicalRange() call right
        // after setData(). That is exactly the v55.4 hop (see chart-core.js's
        // preserveLogicalRange()): setData() can re-anchor the time scale
        // internally before the next paint, so the plain restore call let one
        // frame render at the library's own post-setData position first -
        // every drawn object appeared to flick sideways for an instant and
        // then snap back to place. It happened on every single candle close
        // in Replay (every TF, both normal and Multi-Chart), which is far
        // more often than the original Live rollover this fix targeted.
        // Reusing the exact same anchor-correction path removes the
        // intermediate frame instead of just narrowing it.
        if (App.ChartCore && App.ChartCore.preserveLogicalRange) {
          App.ChartCore.preserveLogicalRange(desiredRange);
        } else {
          App.chart.timeScale().setVisibleLogicalRange(desiredRange);
        }
      }
    } else if (rl) {   // v249: completed candles + the forming one, oldest first
      for (var ri = 0; ri < rl.length; ri++) App.series.update(rl[ri]);
    } else {
      App.series.update(buildingSnapshot);
    }

    if (App.ChartCore && App.ChartCore.setLivePrice) {
      App.ChartCore.setLivePrice(buildingSnapshot.close);
    }
  }

  // Called by ChartCore after a Replay partition transition. It reseats the
  // aggregate candle pointer to the resident right slot and, when the backend
  // has not persisted the current in-progress Replay bucket yet, injects that
  // in-memory bucket through the same bounded Replay tail transition.
  function syncPrimaryWindow(tf) {
    if (!App.replayActive || tf !== App.replayTf) return;
    var w = App.windowByTf[tf];
    if (!w || !w.newer || !w.newer.length) return;
    var rgNow = !!rangeB && isRg(tf);   // v249: the window's copy of the playhead candle may come from the database (future data) - the builder is the truth
    if (rgNow) building = rangeB.forming();
    else if (w.newer[w.newer.length - 1] && building && w.newer[w.newer.length - 1].time === building.time) {
      building = cloneC(w.newer[w.newer.length - 1]); // v124
    }
    if (building && (rgNow ? w.newer[w.newer.length - 1].time <= building.time : w.newer[w.newer.length - 1].time < building.time)) {
      // Same reasoning as feedOneCandle() above: hand the merge a snapshot,
      // never the shared mutable `building` object itself.
      var buildingSnapshot2 = {
        time: building.time,
        open: building.open,
        high: building.high,
        low: building.low,
        close: building.close
      };
      var result = App.SlidingWindow.mergeReplayTail(w, [buildingSnapshot2], App.LAZY_LOAD_CHUNK);
      if (result.changed) {
        App.windowByTf[tf] = result.window;
        App.candlesByTf[tf] = App.SlidingWindow.combine(result.window);
        if (App.series) App.series.setData(App.candlesByTf[tf]);
      }
    }
  }

  // Keep the newest candle in view only if the user was already watching
  // the live edge — never yanks the viewport out from under someone who
  // has scrolled back to inspect something mid-replay.
  function followEdge(prevLen) {
    if (!App.chart) return;
    var range = App.chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    if (range.to >= prevLen - 2) {
      App.chart.timeScale().setVisibleLogicalRange({ from: range.from + 1, to: range.to + 1 });
    }
  }

  function tick() {
    if (!queue.length) {
      prefetch();
      if (reachedLive && !queue.length) pausePlayback();
      return;
    }
    feedOneCandle(queue.shift());
    if (queue.length < PREFETCH_LOW_WATER) prefetch();
  }

  function intervalMs() {
    return 1000 / App.replaySpeed;
  }

  function startPlayback() {
    if (!hasSelection || App.replayPlaying) return;
    App.replayPlaying = true;
    setPlayIcon(true);
    if (timer) clearInterval(timer);
    timer = setInterval(tick, intervalMs());
  }

  function pausePlayback() {
    App.replayPlaying = false;
    setPlayIcon(false);
    if (timer) { clearInterval(timer); timer = null; }
  }

  function stopPlayback() {
    pausePlayback();
  }

  function restartTimerIfPlaying() {
    if (!App.replayPlaying) return;
    if (timer) clearInterval(timer);
    timer = setInterval(tick, intervalMs());
  }

  // =====================================================================
  // v40 Update 4: change the reference (primary-panel) timeframe while
  // Replay is active — including mid-Play — without ever touching the
  // real live backend. Every candle already recorded up to the replay
  // playhead is genuinely historical, so the new timeframe's candles up
  // to that same point can simply be re-aggregated from the cache via the
  // ordinary get_history_page() call (the same aggregation the rest of
  // the app already trusts for real history), then playback resumes from
  // exactly where it left off, still fed by the same 1-second stream.
  // =====================================================================
  function changeTimeframe(newTf) {
    if (!App.replayActive || !newTf) return;
    if (newTf === App.replayTf) return;

    var wasPlaying = App.replayPlaying;
    if (wasPlaying) pausePlayback();

    // v40.1 perf fix: showTimeframe()'s normal (non-Replay) path always
    // deletes the outgoing timeframe's resident array on switch; this
    // Replay-only path skipped that, so repeatedly changing the reference
    // timeframe mid-Replay silently accumulated one full unbounded array
    // per timeframe ever visited, for the rest of the session.
    var oldTf = App.replayTf;
    if (oldTf !== null && oldTf !== newTf) {
      // Invalidate any in-flight ordinary/replay Sliding Window request for
      // the outgoing timeframe before releasing its resident state.
      App.historyGeneration++;
      delete App.windowByTf[oldTf];
      delete App.candlesByTf[oldTf];
      delete App.loadingDirectionByTf[oldTf];
      if (App.replayCutoffByTf) delete App.replayCutoffByTf[oldTf];
    }

    App.replayTf = newTf;
    App.currentTf = newTf;
    if (App.ChartCore && App.ChartCore.syncTfUI) App.ChartCore.syncTfUI();
    document.dispatchEvent(new CustomEvent("App:timeframeChanged", { detail: { tf: newTf } }));

    if (!hasSelection || lastFedTime === null || !window.pywebview || !window.pywebview.api) {
      if (wasPlaying) startPlayback();
      return;
    }

    var cutoff = lastFedTime;
    var pageOldest = false, rState = null, rg = isRg(newTf);   // v249
    rangeB = null;   // never keep a builder of another timeframe
    window.pywebview.api.get_history_page(newTf, cutoff + 1, App.LAZY_LOAD_CHUNK).then(function (payload) {
      if (App.replayTf !== newTf) return null; // superseded
      var candles = Array.isArray(payload) ? payload : ((payload && payload.candles) || []);
      pageOldest = !!(payload && !Array.isArray(payload) && payload.is_oldest);
      if (rg) return rangeTail(newTf, candles, cutoff).then(function (r) { rState = r.state; return r.candles; });   // v249
      return fitTailToPlayhead(newTf, candles, cutoff); // v124: trim to playhead
    }).then(function (candles) {
      if (!candles || App.replayTf !== newTf) return;
      rebaseReplayWindow(newTf, candles, null, pageOldest);
      if (App.replayCutoffByTf) App.replayCutoffByTf[newTf] = cutoff;
      candles = App.candlesByTf[newTf];
      if (App.series) App.series.setData(candles);
      var bucketStart = rg ? (candles.length ? candles[candles.length - 1].time : null) : App.tfBucket(cutoff, newTf);   // v235: weekly / monthly aware
      if (rg) {   // v249
        rangeB = rState ? App.RangeReplay.create(rState, newTf) : null;
        if (App.replayCutoffByTf && bucketStart !== null) App.replayCutoffByTf[newTf] = bucketStart;
      }
      building = (candles.length && candles[candles.length - 1].time === bucketStart)
        ? cloneC(candles[candles.length - 1]) : null;
      if (candles.length) {
        if (App.chart) App.chart.timeScale().scrollToRealTime();
        if (App.ChartCore && App.ChartCore.setLivePrice) {
          App.ChartCore.setLivePrice(candles[candles.length - 1].close);
        }
      }
      if (wasPlaying) startPlayback();
    }).catch(function (err) {
      console.error("Bar Replay: timeframe change failed:", err);
      if (wasPlaying) startPlayback();
    });
  }

  function setPlayIcon(playing) {
    dom.replayPlayPauseBtn.innerHTML = playing ? App.Icons.pause() : App.Icons.play();
    dom.replayPlayPauseBtn.title = playing ? "Pause" : "Play";
    dom.replayPlayPauseBtn.classList.toggle("active", playing);
  }

  dom.replayPlayPauseBtn.addEventListener("click", function () {
    if (App.replayPlaying) pausePlayback();
    else startPlayback();
  });

  // ---- Replay Speed dropdown ------------------------------------------
  function closeSpeedMenu() { dom.replaySpeedWrap.classList.remove("open"); }
  function openSpeedMenu() { dom.replaySpeedWrap.classList.add("open"); }

  dom.replaySpeedBtn.addEventListener("click", function (evt) {
    evt.stopPropagation();
    if (dom.replaySpeedWrap.classList.contains("open")) closeSpeedMenu();
    else openSpeedMenu();
  });

  var speedBtns = Array.prototype.slice.call(dom.replaySpeedList.querySelectorAll("button"));
  function applySpeedBtn(btn) {  // shared by the menu and the v132 keyboard shortcuts
    App.replaySpeed = Number(btn.getAttribute("data-speed")) || 1;
    dom.replaySpeedLabel.textContent = App.replaySpeed + "x";
    speedBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
    restartTimerIfPlaying();  // speed changes live while playing; never starts/stops playback
  }
  speedBtns.forEach(function (btn) {
    btn.addEventListener("click", function () { applySpeedBtn(btn); closeSpeedMenu(); });
  });
  // v132: dir -1 = one step slower (stops at the first option, 1x), +1 = one step faster (stops at the last).
  function stepSpeed(dir) {
    var i = 0;
    speedBtns.forEach(function (b, k) { if (b.classList.contains("active")) i = k; });
    var j = Math.max(0, Math.min(speedBtns.length - 1, i + dir));
    if (j !== i) applySpeedBtn(speedBtns[j]);
  }
  function togglePlay() {  // v132
    if (App.replayPlaying) pausePlayback(); else startPlayback();
  }

  document.addEventListener("mousedown", function (evt) {
    if (!dom.replaySpeedWrap.contains(evt.target)) closeSpeedMenu();
  });

  // ---- Icons ------------------------------------------------------------
  dom.replayBarToggle.innerHTML = App.Icons.replay();
  dom.replaySelectDateBtn.innerHTML = App.Icons.calendarSmall();
  dom.replaySpeedBtn.insertAdjacentHTML("afterbegin", App.Icons.speedGauge());
  dom.rbdCalPrev.innerHTML = App.Icons.chevron();
  dom.rbdCalNext.innerHTML = App.Icons.chevron();
  setPlayIcon(false);

  App.ReplayBar = {
    openPicker: openPicker,  // v138
    isActive: function () { return App.replayActive; },
    // v40 Update 4: called by chart-core.js's tf-dropdown click handler
    // whenever Replay is active, instead of a real backend tf switch.
    changeTimeframe: changeTimeframe,
    syncPrimaryWindow: syncPrimaryWindow,
    togglePlay: togglePlay,   // v132: keyboard shortcuts
    stepSpeed: stepSpeed,
    fitTailToPlayhead: fitTailToPlayhead, // v124: shared with multi-panel.js
    rangeTail: rangeTail,  // v249: Range playhead candle + state (multi-panel.js)
    clipJump: clipJump,  // v133
    // v40 Update 2: lets multi-panel.js seed a companion panel opened (or
    // switched to a new timeframe) mid-replay at the correct point.
    getReplayPointTime: function () { return lastFedTime !== null ? lastFedTime : cursorTime; },
  };
})();
