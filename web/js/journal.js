// v138: Journal Mode.
// Daily journals (date-time + text with @tags) whose drawn objects live ONLY inside each journal.
// Trick: in Journal Mode App.drawObjects is swapped for the selected journal's own list (the
// normal objects wait in App.journalStash), so the drawing engine renders / edits the journal's
// objects with zero changes and the normal objects are hidden. Saved to output/journals/<SYMBOL>.json.
// v140: share a journal as a plain JSON file (Export) and read friends' files (Import) as read-only copies.
(function () {
  "use strict";
  var App = window.App;
  function $(id) { return document.getElementById(id); }
  var panel = $("journal-panel"), toggle = $("journal-toggle"), treeEl = $("journal-tree"),
      ed = $("journal-text"), timeEl = $("journal-time"), wdEl = $("journal-wd"), closeBtn = $("journal-close"), whoEl = $("journal-who"), menuEl = $("journal-menu"), curEl = $("journal-cur"),
      hintEl = $("journal-hint"), pickEl = $("journal-pick"),
      tradesCb = $("journal-trades"), newBtn = $("journal-new"), jpHint = $("journal-jp-hint"),
      impBtn = $("journal-import"), adoptBtn = $("journal-adopt"), roFoot = $("journal-rofoot"), roVer = $("journal-rover");   // v140
  var closeBtn2 = $("journal-close2"), backBtn = $("journal-back"), symEl = $("journal-sym"), mineEl = $("journal-mine"), scrollEl = $("journal-scroll"), savedScroll = 0, backId = null, backT = null, hintIdle = true;   // v173
  if (!panel || !toggle) return;
  var JE = App.JournalEditor;   // v175: line editor (journal-editor.js)
  if (!JE) return;

  var journals = [], curId = null, nextId = 1, loaded = false, loadedSymbol = "";
  // v241: gen changes on every exit (late answers of an earlier session are ignored); ioChain = saves still running (a re-entry reads only after they finish)
  var gen = 0, ioChain = Promise.resolve();
  function trackIO(p) { if (p && typeof p.then === "function") ioChain = ioChain.then(function () { return p; }).then(null, function () { /* ignore */ }); }
  function afterIO(fn) { ioChain.then(fn); }
  var scratch = [];            // objects drawn while no journal is selected -> become a new journal
  var known = {};              // object ids of the current journal (to spot new / deleted ones)
  var flashKey = null, flashTimer = null;
  var cp = null;               // pending @-flow: { t: tagEl, old: previous tag key | null, tool: id | null (null = picking a Point) }
  var pk = null;               // open @ picker state
  var jp = false, pv = null, jv = null;   // v138: jp = "+" armed (next chart click places a journal); pv = Point-pick preview {s, ts, price}
  var JH = { hOnly: true }, PT_BLUE = "#2f81f7";
  var hoverP = null, dragP = null;   // v138: hovered / dragged Point key
  var hoverJ = null, drag = null, lastClickTime = null, saveTimer = null, tradeOn = false;
  var trades = {}, tradeRanges = [], tradePending = {}, tradeDebounce = null;
  var openLive = [], txSet = {}, entMemo = null, pollTimer = null;   // v138: open (unfinished) live trades, tagged close points, entries() memo, open-trade poll
  var LBL = { hline: "Hline", vline: "Vline", trend: "Trend", rect: "Rect", fib: "Fib", fibext: "FibExt" };
  var TOOLS = [["cursor", "cursor", "Select"], ["point", "point", "Point"], ["trend", "trend", "Trend Line"], ["hline", "hline", "Horizontal Line"],
               ["vline", "vline", "Vertical Line"], ["rect", "rect", "Rectangle"], ["fib", "fib", "Fib Retracement"],
               ["fibext", "fibExpansion", "Fib Expansion"]];
  var POINT_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="4.5"/><path d="M8 1v4M8 11v4M1 8h4M11 8h4"/></svg>';
  var JOURNAL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112.83 122.88" fill="currentColor"><path fill-rule="evenodd" d="M103.3,34.19l8.23,3.52a2.15,2.15,0,0,1,1.13,2.82l-2,4.56L98.53,39.88l2-4.56a2.15,2.15,0,0,1,2.82-1.13ZM8.88,7.88h8.19V2.73a2.74,2.74,0,0,1,5.47,0V7.88h12V2.73a2.73,2.73,0,1,1,5.46,0V7.88H52V2.73a2.73,2.73,0,0,1,5.46,0V7.88h12V2.73a2.73,2.73,0,0,1,5.46,0V7.88h9.27a8.91,8.91,0,0,1,8.88,8.88V28.54a12.27,12.27,0,0,0-1.76,2.9l-2,4.56A10,10,0,0,0,89,37.16a11.24,11.24,0,0,0-.58,1.15l-.6,1.4V16.76a3.6,3.6,0,0,0-3.58-3.58H75v5.15a2.73,2.73,0,0,1-5.46,0V13.18h-12v5.15a2.73,2.73,0,0,1-5.46,0V13.18H40v5.15a2.73,2.73,0,1,1-5.46,0V13.18h-12v5.15a2.74,2.74,0,0,1-5.47,0V13.18H8.88A3.58,3.58,0,0,0,5.3,16.76v92a3.6,3.6,0,0,0,3.58,3.59H59.16l.56,5.29H8.88A8.89,8.89,0,0,1,0,108.77v-92A8.91,8.91,0,0,1,8.88,7.88ZM20.34,94.35a2.65,2.65,0,0,1,0-5.3H66.72l-2.27,5.3Zm0-17.48a2.65,2.65,0,0,1,0-5.3H72.78a2.52,2.52,0,0,1,1.27.35l-2.12,5Zm0-17.48a2.65,2.65,0,0,1,0-5.3H72.78a2.65,2.65,0,0,1,0,5.3Zm0-17.48a2.65,2.65,0,0,1,0-5.3H72.78a2.65,2.65,0,0,1,0,5.3ZM81,114.6l-6.19,5c-4.85,3.92-4.36,5.06-5-.88l-1-9.34h0L97.54,42.18l12.18,5.22L81,114.6Zm-10.09-4.31,8,3.42L74.82,117c-3.19,2.58-2.87,3.32-3.28-.57l-.66-6.14Z"/></svg>';  // v138: notebook-pen icon
  toggle.innerHTML = JOURNAL_SVG;

  function icon(name) { var f = App.Icons && App.Icons[name]; return f ? f() : ""; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function fmt(ts) {
    var d = new Date((App.Tz ? App.Tz.toUser(ts) : ts) * 1000);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }
  function parseTs(str) {
    var m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})\s*$/.exec(str || "");
    if (!m) return null;
    var u = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000;
    return App.Tz ? App.Tz.toBroker(u) : u;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cur() {
    if (typeof curId === "string") return impJ(curId);   // v140: imported (read-only) journal
    for (var i = 0; i < journals.length; i++) if (journals[i].id === curId) return journals[i]; return null;
  }
  function ro() { var j = cur(); return !!(j && j.ro); }   // v140
  function render() { if (App.DrawingEngine) App.DrawingEngine.requestRender(); }
  function selColor() { return (getComputedStyle(document.body).getPropertyValue("--gold") || "#e3b341").trim(); }
  function css(v, fb) { return (getComputedStyle(document.body).getPropertyValue(v) || fb).trim() || fb; }
  function setHint(t) { hintEl.textContent = t || ""; hintIdle = (t || "") === idleHint(); }   // v173: idle text = journal count

  // ---------------------------------------------------------------- persistence
  function symbolNow() { var e = $("symbol-name"); return e ? e.textContent.trim() : ""; }
  // v211: ONE text / Point model for own storage, Export and Import (text = tags as indexes, ln = line attributes, pts = Points); see textToModel / modelToHtml
  function IDT(x) { return x; }
  function modelOf(j) {   // cached: the HTML is parsed again only when the text or the things its tags point at changed
    var ptIx = {}, objIx = {}, trIx = {};
    j.pts.forEach(function (k, i) { ptIx[k] = i; }); j.objs.forEach(function (o, i) { objIx[o.id] = i; }); j.tr.forEach(function (t, i) { trIx[t.id] = i; });
    var key = (j.html || "") + "\u0001" + j.pts.join("|") + "\u0001" + j.objs.map(function (o) { return o.id; }).join(",") + "\u0001" + j.tr.map(function (t) { return t.id; }).join(",");
    if (j._mk !== key) { j._mv = textToModel(j, ptIx, objIx, trIx); j._mk = key; }
    return j._mv;
  }
  function payload() {
    var P = App.DrawingPersistence;
    return journals.map(function (j) {
      var m = modelOf(j), r = { fm: 2, id: j.id, ts: j.ts, text: m.text, pts: ptsToModel(j, IDT, true), tr: j.tr || [], objects: P.serializeList(j.objs), uid: j.uid || "", ver: j.ver || 0, sig: j.sig || "" };   // v140: uid / ver / sig = share identity
      if (m.ln.length) r.ln = m.ln;
      return r;
    });
  }
  function scheduleSave() {
    if (!loaded) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 500);
  }
  function flush() {
    clearTimeout(saveTimer);
    if (!loaded || !window.pywebview || !window.pywebview.api || !window.pywebview.api.save_journals) return;
    syncHtml();
    try { trackIO(window.pywebview.api.save_journals(payload(), loadedSymbol)); } catch (e) { /* ignore */ }   // v241: tracked
  }
  var rewho = null;   // v141: the author list that was open before a symbol switch (page reload)
  window.addEventListener("beforeunload", function () { if (App.journalMode) { flush(); try { sessionStorage.setItem("jnWho", who); } catch (e) { /* ignore */ } } });
  function load(cb) {
    if (loaded) { cb(); return; }
    var g = gen;   // v241
    function go() {
      if (g !== gen) return;
      loadedSymbol = symbolNow();
      window.pywebview.api.get_journals().then(function (r) {
        if (g !== gen) return;   // v241: closed meanwhile
        var P = App.DrawingPersistence;
        journals = ((r && r.journals) || []).map(function (j) {
          if (j && j.fm === 2) return fromStored(j, P);   // v211
          return { id: j.id, ts: j.ts, html: j.html || "", pts: Array.isArray(j.pts) ? j.pts.slice() : [], pc: j.pc && typeof j.pc === "object" ? j.pc : {}, tr: Array.isArray(j.tr) ? j.tr : [], objs: P.deserializeList(j.objects || []),
                   uid: /^[0-9a-f]{16}$/.test(j.uid || "") ? j.uid : "", ver: +j.ver > 0 ? Math.floor(+j.ver) : 0, sig: typeof j.sig === "string" ? j.sig : "" };   // v140
        });
        journals.forEach(function (j) { if (j.id >= nextId) nextId = j.id + 1; bumpObjectIds(j); });
        loaded = true; cb();
      }).catch(function () { if (g !== gen) return; loaded = true; cb(); });
    }
    if (window.pywebview && window.pywebview.api && window.pywebview.api.get_journals) afterIO(go);
    else { loaded = true; cb(); }
  }
  function fromStored(j, P) {   // v211: stored model -> runtime journal (the editor still gets its HTML)
    var o = { id: j.id, ts: j.ts, html: "", pts: [], pc: {}, tr: Array.isArray(j.tr) ? j.tr : [], objs: P.deserializeList(j.objects || []),
              uid: /^[0-9a-f]{16}$/.test(j.uid || "") ? j.uid : "", ver: +j.ver > 0 ? Math.floor(+j.ver) : 0, sig: typeof j.sig === "string" ? j.sig : "" };
    o.objs.forEach(function (x) { if (x.id >= App.nextObjectId) App.nextObjectId = x.id + 1; });
    var kp = modelToPts(Array.isArray(j.pts) ? j.pts : [], IDT, o);
    o.html = modelToHtml(Array.isArray(j.text) ? j.text : [], Array.isArray(j.ln) ? j.ln : [], kp, o.objs.map(function (x) { return x.id; }), o.tr.map(function (t) { return t.id; }));
    return o;
  }
  function bumpObjectIds(j) {
    j.objs.forEach(function (o) { if (o.id >= App.nextObjectId) App.nextObjectId = o.id + 1; });
    // v138 (Update 4): Points are stored in j.pts; older journals only had them as text tags -> adopt those.
    var re = /data-n="(XY:[^"]+)"/g, m;
    while ((m = re.exec(j.html || "")) !== null) if (j.pts.indexOf(m[1]) < 0) j.pts.push(m[1]);
    j.pts.forEach(function (k) { var q = +k.split(":")[4] || 0; if (q >= App.nextObjectId) App.nextObjectId = q + 1; });   // keeps creation order (Backspace) after a restart
    // v138: older Points could share one seq (= shared colour) -> give every duplicate its own seq (key, tags and colour follow)
    var seen = {}; if (!j.pc) j.pc = {};
    j.pts = j.pts.map(function (k) {
      var q = k.split(":"), sq = q[4] || "0";
      if (!seen[sq]) { seen[sq] = 1; return k; }
      q[4] = String(App.nextObjectId++); var nk = q.join(":");
      if (j.pc[sq]) j.pc[q[4]] = Object.assign({}, j.pc[sq]);
      j.html = (j.html || "").split('data-n="' + k + '"').join('data-n="' + nk + '"');
      return nk;
    });
  }

  // ---------------------------------------------------------------- mode on / off
  function resetSelection() {
    App.selectedObject = null; App.interaction = null; App.pendingObject = null;
    App.panelSelectedObjects = []; App.panelLastClickedObject = null; clearPtSel();
    if (App.DrawingContextMenu && App.DrawingContextMenu.close) { try { App.DrawingContextMenu.close(); } catch (e) { /* ignore */ } }
  }
  function toCursor() { if (App.DrawingEngine) App.DrawingEngine.setTool("cursor"); }
  function enter() {
    if (App.journalMode) return;
    panel.classList.remove("reading");   // v173
    if (App.Ruler && App.Ruler.disarm) { try { App.Ruler.disarm(); } catch (e) { /* ignore */ } }
    if (App.ObjectsPanel && App.ObjectsPanel.close) { try { App.ObjectsPanel.close(); } catch (e) { /* ignore */ } }
    toCursor(); resetSelection();
    App.journalStash = App.drawObjects;
    App.journalMode = true;
    App.drawObjects = scratch = [];
    document.body.classList.add("jm");
    toggle.classList.add("active");
    panel.classList.add("open");
    load(function () {
      renderTree();
      if (curId !== null) select(null, false); else { syncEditor(); renderTree(); }   // v141: nothing is selected on entry - the user picks a journal
      render();
    });
    renderTree(); syncEditor(); render();
    shareLoad(function () {   // v140
      if (rewho) { if (rewho !== "mine" && SH.authors[rewho]) { who = rewho; sect = "imp"; openKey = null; select(null, false); } rewho = null; }   // v141: same author list after a symbol switch
      renderTree(); render();
    });
    loadOthers(function () { renderTree(); });   // v141
    startPoll();   // v214: open trades are always shown
  }
  function exit() {
    if (!App.journalMode) return;
    linesHidden = false; lineClick = null;   // v266
    xyCancel(); jpEnd(); closePick(); flush(); ed.removeAttribute("data-j"); clearInterval(pollTimer); pollTimer = null; tradeOn = false; tradesCb.checked = false; entMemo = null;   // v193
    toCursor(); resetSelection(); ptLinesClear();
    App.drawObjects = App.journalStash; App.journalStash = null; App.journalMode = false;
    scratch = [];
    release();   // v241
    document.body.classList.remove("jm", "jn-rom");
    toggle.classList.remove("active");
    panel.classList.remove("open");
    if (isTR(flashKey) && App.TradeHover) App.TradeHover.hide(); flashKey = null; crossAt(); drag = null; hoverJ = null; document.body.classList.remove("jnh");
    if (App.ObjectsPanel && App.ObjectsPanel.refresh) App.ObjectsPanel.refresh();
    render();
  }
  toggle.addEventListener("click", function () { if (App.journalMode) exit(); else enter(); });
  // v141: a symbol switch reloads the page -> re-open Journal Mode once the new symbol and the bridge are ready
  try {
    if (sessionStorage.getItem("jnReopen") === "1") {
      sessionStorage.removeItem("jnReopen"); rewho = sessionStorage.getItem("jnWho"); sessionStorage.removeItem("jnWho");
      var tries = 0, tmr = setInterval(function () {
        var sy = symbolNow();
        if ((sy && sy !== "\u2014" && window.pywebview && window.pywebview.api && window.pywebview.api.get_journals) || ++tries > 100) {
          clearInterval(tmr); if (tries <= 100) enter();
          setTimeout(function () { document.documentElement.classList.remove("jn-pre"); }, 400);
        }
      }, 100);
    }
  } catch (e) { /* ignore */ }

  // ---------------------------------------------------------------- journal list (tree)
  var CH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 3l5 5-5 5"/></svg>';
  var CK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  var XX = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  var armedId = null;
  // v141: only one symbol folder is open at a time. openKey: null = default (the chart symbol's folder), "" = none, else the folder key ("m|sym" / "s:author|sym").
  var openKey = null, foldPrev, otherMine = [];
  function sorted() { return journals.slice().sort(function (a, b) { return b.ts - a.ts; }); }
  var SHARE_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10V2.5M5 5.3L8 2.3l3 3"/><path d="M3 9v3.3c0 .7.5 1.2 1.2 1.2h7.6c.7 0 1.2-.5 1.2-1.2V9"/></svg>';   // v140: send / share
  var EYE_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>';
  var EYE_OFF_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>';
  function delBtns() {
    return '<button class="jn-rb jn-tr" title="Delete journal">' + icon("trash") + '</button><span class="jn-cf"><button class="jn-rb jn-ok" title="Confirm delete">' + CK +
      '</button><button class="jn-rb jn-no" title="Cancel">' + XX + "</button></span>";
  }
  // Journal A: one dropdown picks the Author: "Mine" = normal list, any other author = that author's Imported journals.
  // Both lists look the same: SYMBOL (click to open) -> one row per journal "YYYY-MM-DD HH:MM" (hover highlight only).
  var who = "mine", menuOpen = false, editA = null, armedA = null;
  var SYM_CR = '<span class="jn-cr">' + CH + "</span>";
  function mineHtml() {
    var okTz = tzOk(), cs = symbolNow(), ck = cs.toLowerCase(), key = "m|" + ck, op = openKey === null || openKey === key,
        h = !sorted().length ? "" : '<div class="jn-row jn-fold jn-sym' + (op ? " openf" : "") + '" data-m="' + esc(ck) + '">' + SYM_CR + '<span class="jn-name">' + esc(cs || "Symbol") + "</span></div>";
    if (op) sorted().forEach(function (j) {
      h += '<div class="jn-row jn-in jn-tm' + (j.id === armedId ? " armed" : "") + (j.id === curId ? " jn-act" : "") + (j.id === backId ? " jn-back" : "") + '" data-j="' + j.id + '"><span class="jn-name">' + fmt(j.ts) +
        '</span><button class="jn-rb jn-sh' + (okTz ? "" : " dis") + '" title="' + (okTz ? "Share this journal (saves it as a file and shows it in File Explorer)" : "Turn on Enable Local Timezone to share journals") + '">' + SHARE_SVG + "</button>" + delBtns() + "</div>";
    });
    // v141: the user's journals of other symbols - dim, not clickable
    otherMine.forEach(function (o) {
      var k = o.s.toLowerCase(); if (k === ck) return;
      var oo = openKey === "m|" + k;
      h += '<div class="jn-row jn-fold jn-sym dim' + (oo ? " openf" : "") + '" data-m="' + esc(k) + '">' + SYM_CR + '<span class="jn-name">' + esc(o.s) + "</span></div>";
      if (oo) o.t.forEach(function (t) { h += '<div class="jn-row jn-in jn-tm jn-ro dim" data-o="' + esc(o.s) + '"><span class="jn-name">' + fmt(t) + "</span></div>"; });
    });
    return h;
  }
  function loadOthers(cb) {   // v141: journals of the other symbols (read once per Journal Mode entry)
    var api = window.pywebview && window.pywebview.api;
    if (!api || !api.get_other_journals) return;
    var g = gen;   // v241
    afterIO(function () { if (g === gen) api.get_other_journals().then(function (r) {
      if (g !== gen) return;
      otherMine = ((r && r.others) || []).filter(function (o) { return o && typeof o.s === "string" && Array.isArray(o.t) && o.t.length; })
        .map(function (o) { return { s: o.s, t: o.t.slice().sort(function (a, b) { return b - a; }) }; })
        .sort(function (a, b) { return a.s.toLowerCase() < b.s.toLowerCase() ? -1 : 1; });
      cb();
    }).catch(function () { /* ignore */ }); });
  }
  function authorCount(aid) { var n = 0; SH.list.forEach(function (e) { if (e.author === aid) n++; }); return n; }
  function authorLabel(aid) { return aid === "mine" ? "Mine" : authorName(aid); }
  function ini(aid) { return aid === "mine" ? "★" : esc(authorLabel(aid).replace(/\s+/g, "").slice(0, 2).toUpperCase()); }   // two first letters, one colour for everybody
  function avatar(aid) { return '<span class="jn-av">' + ini(aid) + "</span>"; }
  function whoIds() {
    var ids = []; SH.list.forEach(function (e) { if (ids.indexOf(e.author) < 0) ids.push(e.author); });
    return ids.sort();
  }
  function whoHtml() {
    var h = '<div class="jn-opt' + (who === "mine" ? " on" : "") + '" data-w="mine">' + avatar("mine") + '<span class="jn-onm">Mine</span></div>';
    var ids = whoIds();
    if (ids.length) h += '<div class="jn-wsep"></div><div class="jn-wtip">Imported authors</div>';
    ids.forEach(function (aid) {
      var a = SH.authors[aid] || { name: "", hide: false, map: {} };
      h += '<div class="jn-opt' + (who === aid ? " on" : "") + '" data-w="' + aid + '">' + avatar(aid);
      if (editA === aid) h += '<input class="jn-wren" value="' + esc(a.name) + '" placeholder="' + aid + '" maxlength="40">' +
        '<span class="jn-cfw"><button class="jn-rb jn-ok" data-wa="rok" title="Confirm rename">' + CK + '</button><button class="jn-rb jn-no" data-wa="rno" title="Cancel">' + XX + "</button></span>";   // v196: rename confirm / cancel like delete
      else {
        h += '<span class="jn-onm">' + esc(a.name || aid) + (a.name ? '<span class="jn-aid">' + aid + "</span>" : "") + "</span>";
        if (armedA === aid) h += '<span class="jn-cfw"><button class="jn-rb jn-ok" data-wa="yes" title="Confirm delete">' + CK + '</button><button class="jn-rb jn-no" data-wa="no" title="Cancel">' + XX + "</button></span>";
        else h += '<button class="jn-rb jn-wb" data-wa="ren" title="Rename">' +
          '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 2.5l3 3L5 14H2v-3z"/></svg></button><button class="jn-rb jn-wb jn-wd" data-wa="del" title="Delete this author’s journals">' + icon("trash") + "</button>";
      }
      h += "</div>";
    });
    return h;
  }
  function renderTree() {
    var okTz = tzOk();
    if (who !== "mine" && !SH.authors[who]) { who = "mine"; sect = "own"; }
    var st = treeEl.scrollTop;
    treeEl.innerHTML = sect === "imp" ? impTreeHtml() : mineHtml(); treeEl.scrollTop = st;   // v173: keep the list scroll
    if (hintIdle) hintEl.textContent = idleHint();
    curEl.innerHTML = avatar(who) + '<span class="jn-onm">' + esc(authorLabel(who)) + '</span><span class="jn-car">' + CH + "</span>";
    whoEl.classList.toggle("open", menuOpen);
    if (menuOpen) { var inp = menuEl.querySelector(".jn-wren"); if (!inp) menuEl.innerHTML = whoHtml(); }
    impBtn.classList.toggle("dis", !okTz);
  }
  function renderMenu() {
    menuEl.innerHTML = whoHtml(); renderTree();
    var i = menuEl.querySelector(".jn-wren"); if (i) { i.focus(); i.select(); }
  }
  function closeMenu() { if (!menuOpen) return; menuOpen = false; editA = null; armedA = null; renderTree(); }
  function pickWho(w) {
    who = w; openKey = null; sect = w === "mine" ? "own" : "imp"; menuOpen = false; editA = null; armedA = null; armedId = null;
    var ow = typeof curId === "string" ? String(curId).split(":")[1] : curId !== null ? "mine" : null;   // v141: a journal of another author list is deselected
    if (ow !== null && ow !== w) { select(null, false); return; }
    syncTools(); renderTree(); render();
  }
  curEl.addEventListener("click", function () { menuOpen = !menuOpen; editA = null; armedA = null; if (menuOpen) renderMenu(); else renderTree(); });
  document.addEventListener("mousedown", function (e) { if (menuOpen && !whoEl.contains(e.target)) closeMenu(); });
  function finRen(ok) {
    if (!editA) return; var aid = editA, i = menuEl.querySelector(".jn-wren"); editA = null;
    if (ok && i && SH.authors[aid]) { SH.authors[aid].name = i.value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40); saveImp(); }
    renderMenu();
  }
  menuEl.addEventListener("keydown", function (e) { if (e.target.classList.contains("jn-wren")) { e.stopPropagation(); if (e.key === "Enter") finRen(true); else if (e.key === "Escape") finRen(false); } });
  menuEl.addEventListener("dblclick", function (e) { var o = e.target.closest(".jn-opt[data-w]"); if (o && o.dataset.w !== "mine" && !e.target.closest(".jn-rb") && !editA) { editA = o.dataset.w; renderMenu(); } });
  menuEl.addEventListener("click", function (e) {
    if (e.target.closest(".jn-wren")) return;
    var o = e.target.closest(".jn-opt[data-w]"); if (!o) return;
    var aid = o.dataset.w, act = e.target.closest("[data-wa]"), a = SH.authors[aid];
    if (act) {
      var k = act.dataset.wa;
      if (k === "rok") { finRen(true); return; }
      if (k === "rno") { finRen(false); return; }
      if (k === "ren") { editA = aid; armedA = null; renderMenu(); }
      else if (k === "del") { armedA = aid; renderMenu(); }
      else if (k === "no") { armedA = null; renderMenu(); }
      else if (k === "yes") { armedA = null; delImported("a:" + aid); if (who === aid) { who = "mine"; sect = "own"; } renderMenu(); }
      return;
    }
    if (editA || armedA) return;
    pickWho(aid);
  });
  function newJournal(ts, objs, exact) {
    var j = { id: nextId++, ts: exact ? ts : Math.round(ts / 60) * 60, html: "", pts: [], pc: {}, tr: [], objs: objs || [] };
    journals.push(j);
    return j;
  }
  function select(id, jump) {
    xyCancel(); jpEnd(); closePick(); syncHtml();
    var j = findJ(id), was = cur(), wasRead = panel.classList.contains("reading");   // v140: own (number) or imported (string key)
    if (!j || !wasRead) linesHidden = false;   // v266
    if (j && !was) savedScroll = treeEl.scrollTop;   // v173: list scroll when a journal opens
    backId = !j && was && wasRead ? was.id : null;
    curId = j ? j.id : null;
    if (j && j.ro) markRead(j.id);   // v141
    if (j) { sect = j.ro ? "imp" : "own"; who = j.ro ? String(j.id).split(":")[1] : "mine"; }
    toCursor(); resetSelection();
    App.drawObjects = j ? j.objs : (scratch = []);
    known = {}; if (j) { j.objs.forEach(function (o) { known[o.id] = 1; }); bumpObjectIds(j); renumber(j); }
    syncEditor(); renderTree(); render();
    panel.classList.toggle("reading", !!j);   // v173
    applyTrades();   // v193
    if (j) scrollEl.scrollTop = 0;
    else if (backId !== null) {   // v173: back -> same list scroll, the journal we left pulses
      treeEl.scrollTop = savedScroll;
      var br = treeEl.querySelector(".jn-back"); if (br) br.scrollIntoView({ block: "nearest" });
      clearTimeout(backT); backT = setTimeout(function () { backId = null; var r = treeEl.querySelector(".jn-back"); if (r) r.classList.remove("jn-back"); }, 1900);
    }
    if (j && jump) jumpTo(j);
  }
  function jumpTo(j) {
    var ok = App.JumpTime && App.JumpTime.jumpToTimestamp ? App.JumpTime.jumpToTimestamp(j.ts) : false;
    if (App.MultiPanel && App.MultiPanel.jumpAllToTimestamp) App.MultiPanel.jumpAllToTimestamp(j.ts);
    if (ok === false) setHint("No data at this journal's time.");
  }
  function rowKey(row) {
    if (row.hasAttribute("data-j")) return +row.getAttribute("data-j");
    if (row.hasAttribute("data-i")) return row.getAttribute("data-i");
    return row.hasAttribute("data-a") ? "a:" + row.getAttribute("data-a") : null;
  }
  var foldT = null;
  treeEl.addEventListener("click", function (e) {
    var tr = e.target.closest(".jn-tr"), ok = e.target.closest(".jn-ok"), no = e.target.closest(".jn-no"), row = e.target.closest(".jn-row"),
        sh = e.target.closest(".jn-sh"), eye = e.target.closest(".jn-eye");
    if (sh && row) { shareJournal(+row.getAttribute("data-j")); return; }   // v140
    if (eye && row) { toggleHide(row.getAttribute("data-a")); return; }   // v140
    if (tr) { armedId = rowKey(row); renderTree(); return; }
    if (ok) {
      var key = rowKey(row);
      if (typeof key !== "number") { delImported(key); armedId = null; return; }   // v140
      var id = key, i = journals.findIndex(function (x) { return x.id === id; });
      if (i >= 0) journals.splice(i, 1);
      armedId = null;
      if (curId === id) select(null, false); else renderTree();
      scheduleSave(); render(); return;
    }
    if (no) { armedId = null; renderTree(); return; }
    if (!row || e.target.closest("input")) return;
    if (armedId !== null) { armedId = null; renderTree(); }
    if (row.getAttribute("data-j")) { sect = "own"; select(+row.getAttribute("data-j"), true); return; }
    if (row.classList.contains("jn-ro")) { setHint("This journal is for \u201c" + row.getAttribute("data-o") + "\u201d, not the chart symbol."); return; }   // v141: other-symbol journals are inert
    var dA = row.getAttribute("data-a"), dS = row.getAttribute("data-s"), dM = row.getAttribute("data-m");
    if (dA || dS || dM !== null) {   // v141: symbol folders. A single click folds (after a short wait); a double-click never folds - it only renames an imported symbol.
      if (e.detail >= 2) {
        if (e.detail > 2) return;
        if (foldT) { clearTimeout(foldT); foldT = null; }                 // 1st click's toggle still pending -> drop it
        else if (foldPrev !== undefined) { openKey = foldPrev; renderTree(); render(); }   // it already ran (slow double-click) -> undo it
        foldPrev = undefined;
        if (dM !== null) return;
        row = treeEl.querySelector(dA ? '.jn-row[data-a="' + dA + '"]' : '.jn-row[data-s="' + dS.replace(/["\\]/g, "\\$&") + '"]') || row;
        impEditRow(row); return;
      }
      if (foldT) clearTimeout(foldT);
      var wasOpen = row.classList.contains("openf");
      foldT = setTimeout(function () {
        foldT = null; foldPrev = openKey;
        if (dM !== null) { sect = "own"; openKey = wasOpen ? "" : "m|" + dM; renderTree(); render(); }
        else impRowClick(row, wasOpen);
      }, 300);
      return;
    }
    if (impRowClick(row)) return;   // v140: Imported root / journal rows
  });
  function jById(id) { return journals.filter(function (x) { return x.id === id; })[0]; }
  treeEl.addEventListener("dblclick", function (e) {
    if (impRowDbl(e)) return;   // v140: rename an author / map a symbol
    var h = e.target.closest(".jn-row[data-j]");
    if (!h || e.target.closest(".jn-rb,.jn-cf")) return;
    editTime(h.querySelector(".jn-name"), jById(+h.getAttribute("data-j")));
  });
  timeEl.addEventListener("dblclick", function () { var j = cur(); if (j && !j.ro) editTime(timeEl, j); });
  function weekday(ts) { return new Date((App.Tz ? App.Tz.toUser(ts) : ts) * 1000).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }); }
  // Accepts "YYYY-MM-DD HH:MM" or just "HH:MM" (keeps the journal's date), like the mockup.
  function parseTs(str, prev) {
    str = (str || "").trim();
    var m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T]+(\d{1,2}):(\d{2})$/), u;
    if (m) u = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) / 1000;
    else if ((m = str.match(/^(\d{1,2}):(\d{2})$/))) {
      var d = new Date((App.Tz ? App.Tz.toUser(prev) : prev) * 1000);
      u = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +m[1], +m[2]) / 1000;
    } else return null;
    var hh = m.length > 3 ? +m[4] : +m[1], mm = m.length > 3 ? +m[5] : +m[2];
    if (hh > 23 || mm > 59 || isNaN(u)) return null;
    return Math.round((App.Tz ? App.Tz.toBroker(u) : u) / 60) * 60;
  }
  function editTime(el, j) {
    if (!j || el.querySelector("input")) return;
    var i = document.createElement("input"); i.className = "jn-edt"; i.value = fmt(j.ts);
    el.textContent = ""; el.appendChild(i); i.focus(); i.select();
    var done = false;
    function fin(ok) {
      if (done) return; done = true; i.remove();
      if (ok) { var t = parseTs(i.value, j.ts); if (t !== null) { j.ts = t; scheduleSave(); } }
      renderTree(); syncEditor(); render();
    }
    i.onkeydown = function (e) { e.stopPropagation(); if (e.key === "Enter") fin(true); else if (e.key === "Escape") fin(false); };
    i.onblur = function () { fin(true); };
    i.onclick = function (e) { e.stopPropagation(); };
  }
  // v138 Update 1: "+" arms placement - the crosshair snaps to candles like the Vertical Line tool; a click creates the journal there.
  function idleHint() { var j = cur(); if (!j) return (sect === "imp" ? (SH && SH.list ? SH.list.filter(function (e) { return e.author === who; }).length : 0) : journals.length) + " journals \u00b7 Select one to read it"; return j ? (j.ro ? "Read-only copy. Use \u201cSave as mine\u201d to get an editable journal." : "") : ""; }
  function setMag(s, m) {
    var el = s.container; if (!el || (!m && !el._jmag)) return;
    el._jmag = !!m; el._magnet = m; if (el._fcRefresh) el._fcRefresh();
  }
  function clearMags() { App.DrawingEngine.getSurfaces().forEach(function (s) { setMag(s, null); }); if (pv || jv) { pv = null; jv = null; render(); } }
  function jpStart() {
    xyCancel(); closePick();
    if (App.Ruler && App.Ruler.disarm) App.Ruler.disarm();
    toCursor(); resetSelection();
    jp = true; newBtn.classList.add("jn-on"); document.body.classList.add("xyp", "jp");
    setHint("Click a candle on the chart to place the journal line. Esc cancels.");
    // v138: panel dims + list blurs with a guide text; the normal crosshair is replaced by a journal-style line that follows the mouse
    jpHint.style.top = whoEl.offsetTop + "px"; jpHint.style.height = (treeEl.offsetTop + treeEl.offsetHeight - whoEl.offsetTop) + "px";
    if (App.FreeCrosshair && App.FreeCrosshair.suppress) App.FreeCrosshair.suppress(true);
  }
  function jpEnd() {
    if (!jp) return;
    jp = false; newBtn.classList.remove("jn-on"); document.body.classList.remove("xyp", "jp");
    clearMags(); setHint(idleHint());
    if (App.FreeCrosshair && App.FreeCrosshair.suppress && !(flashKey && isXY(flashKey))) App.FreeCrosshair.suppress(false);
  }
  newBtn.addEventListener("click", function () { if (jp) jpEnd(); else jpStart(); });
  document.addEventListener("App:rulerChanged", function () { if (jp && App.Ruler && App.Ruler.isArmed && App.Ruler.isArmed()) jpEnd(); });
  closeBtn.addEventListener("click", function () { exit(); });
  closeBtn2.addEventListener("click", function () { exit(); });   // v173
  backBtn.addEventListener("click", function () { select(null, false); });   // v173
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && App.journalMode && panel.classList.contains("reading") && !pk && !cp && !jp && !menuOpen) select(null, false); });   // v173  // v138 Update 3: close is a .jn-ib icon button (same size as "+")

  // ---------------------------------------------------------------- objects <-> journal
  function renumber(j) {
    var c = {};
    j.objs.forEach(function (o) { var k = LBL[o.type] || o.type; o.name = k + (c[k] = (c[k] === undefined ? 0 : c[k] + 1)); });
  }
  function objById(id) { var j = cur(); if (!j) return null; for (var i = 0; i < j.objs.length; i++) if (j.objs[i].id === id) return j.objs[i]; return null; }
  function iconOfType(t) { return icon(t === "fibext" ? "fibExpansion" : t); }
  // Called (through DrawingPersistence.scheduleSave) after any object change while in Journal Mode.
  function changed(auto) {   // v209: auto = AutoFit refresh
    if (!App.journalMode) return;
    var j = cur();
    if (j && j.ro) { if (auto) return; delete impRT[j.id]; select(j.id, false); return; }   // v209: an Imported journal is no longer rebuilt (tags / hover blink kept) by AutoFit   // v140: imported journals are read-only -> any edit is undone
    if (!j && App.drawObjects.length) {   // first object drawn with no journal -> a journal is born at its first point's time
      var t0 = firstTime(App.drawObjects[0]);
      j = newJournal(t0 === null ? Math.floor(Date.now() / 1000) : t0, App.drawObjects);
      curId = j.id; known = {}; scratch = [];
      renderTree(); syncEditor();
    }
    if (!j) return;
    var ids = {}, added = [];
    j.objs.forEach(function (o) { ids[o.id] = 1; if (!known[o.id]) added.push(o); });
    Object.keys(known).forEach(function (k) {   // an object was deleted -> its tags leave the text; names renumber
      if (!ids[k]) Array.prototype.forEach.call(ed.querySelectorAll('.jtg[data-n="O:' + k + '"]'), delTag);
    });
    known = ids;
    renumber(j);
    refreshTags();
    if (added.length && cp && cp.tool) {   // the object drawn from an @ -> fills the waiting tag
      var t = cp.t, o = added[0];
      setTag(t, "O:" + o.id, o.name); xyEnd(); afterTag(t);
    }
    saveText(); renderTree(); render();
  }
  function firstTime(o) {
    if (o.type === "hline") return lastClickTime;
    var p = o.points && o.points[0];
    return p && p.time != null ? p.time : lastClickTime;
  }

  // ---------------------------------------------------------------- editor: rich text with @ tags (mockup logic)
  var ZW = "\u200b";
  var isXY = function (n) { return !!n && n.indexOf("XY:") === 0; };
  var xyText = function (n) { return "Point " + n.split(":")[3]; };
  // v138: Trade entry tag key "TR:<id>"; the trade's data is stored in j.tr, so later runs need no MT5 lookup.
  // v138: "TR:<id>" = entry point, "TX:<id>" = close point (TP / SL by the result) of the same trade.
  var isTR = function (n) { return !!n && (n.indexOf("TR:") === 0 || n.indexOf("TX:") === 0); };
  var isTX = function (n) { return !!n && n.indexOf("TX:") === 0; };
  function trIdx(id) { var j = cur(); if (j) for (var i = 0; i < j.tr.length; i++) if (j.tr[i].id === id) return i; return -1; }
  function norm(t) {
    var id = t.position_id != null ? t.position_id : t.time_open + "_" + t.price_open, op = !t.time_close;   // v138: no close time = still open
    return { id: String(id), time_open: +t.time_open, time_close: op ? 0 : +t.time_close, price_open: +t.price_open, price_close: op ? 0 : +t.price_close,
             net: op ? 0 : (t.net !== undefined ? +t.net : (+t.profit || 0) + (+t.costs || 0)), type: t.type, open: op, sl0: +t.sl0 || undefined };   // v258: initial SL (kept with tagged trades)
  }
  // v181: Replay tickets restart at 1 in every Replay session, so a new trade could get the id of an old tagged one and be hidden by it
  // (no blue / result dot). Journal ids of Replay trades carry the session stamp: "r<session>_<ticket>".
  function rid(t) { return Object.assign({}, t, { position_id: "r" + App.ReplayTrade.sid() + "_" + t.position_id }); }
  function replayOpen() { try { return App.ReplayTrade && App.ReplayTrade.open ? App.ReplayTrade.open().map(rid) : []; } catch (e) { return []; } }
  function liveTrades() {
    var l = replayTrades();
    return l !== null ? l.concat(replayOpen()) : Object.keys(trades).map(function (k) { return trades[k]; }).concat(openLive);
  }
  function trFind(id) {   // tagged (stored) first, then the loaded / replay trades
    var j = cur(), i = trIdx(id); if (i >= 0) return j.tr[i];
    var l = liveTrades(); for (var k = 0; k < l.length; k++) { var n = norm(l[k]); if (n.id === id) return n; }
    return null;
  }
  function regTr(key) {   // tagging a trade stores its data in the journal
    var id = key.slice(3), j = cur(); if (!j) return false;
    var ix = trIdx(id); if (ix >= 0) return !(isTX(key) && j.tr[ix].open);   // an open trade has no close point yet
    var l = liveTrades(); for (var k = 0; k < l.length; k++) { var n = norm(l[k]); if (n.id === id) { if (isTX(key) && n.open) return false; j.tr.push(n); entMemo = null; return true; } }
    return false;
  }
  function pruneTr() {   // a trade leaves the journal when its last tag leaves the text
    var j = cur(); if (!j || !j.tr.length || ed.getAttribute("data-j") !== String(curId)) return;
    var keep = j.tr.filter(function (t) { return !!ed.querySelector('.jtg[data-n="TR:' + t.id + '"],.jtg[data-n="TX:' + t.id + '"]'); });
    if (keep.length !== j.tr.length) { j.tr = keep; entMemo = null; refreshTags(); if (isTR(flashKey) && trIdx(flashKey.slice(3)) < 0) setFlash(null); }
  }
  function tagH(key) { return '<span class="jtg" contenteditable="false" data-n="' + esc(key) + '"><span class="jtn"></span><i class="jtx">&times;</i></span>'; }
  function setTag(t, key, label) { t.setAttribute("data-n", key); t.querySelector(".jtn").textContent = label; }
  function newTag(key, label) { var tmp = document.createElement("div"); tmp.innerHTML = tagH(key); var t = tmp.firstChild; t.querySelector(".jtn").textContent = label; return t; }
  function labelOf(key) {
    if (key === "TR?") return "Click Here";
    if (isXY(key)) return xyText(key);
    if (isTR(key)) { var ti = trIdx(key.slice(3)); return ti < 0 ? null : "Entry Point " + ti; }
    var o = objById(+key.slice(2)); return o ? o.name : null;
  }
  function refreshTags() {
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (t) {
      var k = t.getAttribute("data-n"); if (k === "XY?") return;
      if (isTX(k)) { k = "TR:" + k.slice(3); t.setAttribute("data-n", k); }
      var l = labelOf(k);
      if (l === null) { t.remove(); return; }
      var n = t.querySelector(".jtn"); if (n.textContent !== l) n.textContent = l;
    });
  }
  function caretTo(n, o) { ed.focus(); var s = getSelection(), r = document.createRange(); r.setStart(n, o); r.collapse(true); s.removeAllRanges(); s.addRange(r); }
  function afterTag(t) { JE.caretAfter(t); }   // v175: caret goes right after the tag
  function delTag(g) {
    JE.checkpoint();
    var par = g.parentNode, at = Array.prototype.indexOf.call(par.childNodes, g), p = g.previousSibling, x = g.nextSibling;
    while (x && x.nodeType === 3 && !x.data.replace(/\u200b/g, "")) { var y = x.nextSibling; x.remove(); x = y; }
    if (x && x.nodeType === 3) x.data = x.data.replace(/^\u200b+/, "");
    var after = x ? x.textContent : "";
    g.remove();
    if (p && p.nodeType === 3) {
      if (!after || /^\s/.test(after)) p.data = p.data.replace(/[ \u00a0]\u200b*$/, "");
      caretTo(p, p.length);
    } else { ed.focus(); var s = getSelection(), r = document.createRange(); r.setStart(par, Math.min(at, par.childNodes.length)); r.collapse(true); s.removeAllRanges(); s.addRange(r); }
    JE.touch(); flashKey && setFlash(null); saveText(); closePick(); render();   // v175: lines
  }
  // points are numbered 0..n-1 in creation order
  function renumPts() {
    if (cp) return;
    var j = cur(); if (!j || !j.pts.length) return;
    var keys = j.pts.slice().sort(ptCmp), map = {}, ch = false;
    keys.forEach(function (k, n) { var q = k.split(":"); if (+q[3] !== n) { q[3] = n; map[k] = q.join(":"); ch = true; } });
    if (!ch) return;
    j.pts = keys.map(function (k) { return map[k] || k; });
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (t) { var k = t.getAttribute("data-n"); if (map[k]) setTag(t, map[k], xyText(map[k])); });
    if (flashKey && map[flashKey]) flashKey = map[flashKey];
    if (hoverP && map[hoverP]) hoverP = map[hoverP];
  }
  function scanTx() {   // v138: ids whose close point is tagged -> their close ring is drawn on the chart
    var n = {}, ids = [];
    Array.prototype.forEach.call(ed.querySelectorAll('.jtg[data-n^="TX:"]'), function (g) { var k = g.getAttribute("data-n").slice(3); if (!n[k]) { n[k] = 1; ids.push(k); } });
    var ch = ids.length !== Object.keys(txSet).length || ids.some(function (k) { return !txSet[k]; });
    txSet = n; return ch;
  }
  function cleanHtml() {
    var c = ed.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll('.jtg[data-n="XY?"]'), function (n) { n.remove(); });
    return JE.tidy(c) ? "" : c.innerHTML;   // v175: lines (journal-editor.js); a blank text is saved as ""
  }
  function syncHtml() { var j = cur(); if (j && !j.ro) j.html = cleanHtml(); }
  function saveText() {
    var j = cur(); if (!j || j.ro) return;
    renumPts(); pruneTr();
    if (scanTx()) render();
    syncHtml(); renderChips(); scheduleSave();
  }
  function syncEditor() {
    var j = cur();
    ed.contentEditable = j && !j.ro ? "true" : "false";
    ed.classList.toggle("ro", !!(j && j.ro)); panel.classList.toggle("jn-ro", !!(j && j.ro)); roFoot.style.display = j && j.ro ? "flex" : "none"; roVer.textContent = j && j.ro && j.ver ? "v" + j.ver : "";   // v140 / v140: Read-only + version + Save as mine sit under the text
    ed.setAttribute("data-ph", j ? "write your journal...\n@\t: tag objects\n/\t: insert block\nRight click\t: format text" : "No journal selected. Click + to create a new journal, or pick one from the list.");
    if (j && !j.ro) timeEl.setAttribute("title", "Double-click to edit"); else timeEl.removeAttribute("title");
    if (!timeEl.querySelector("input")) timeEl.textContent = j ? fmt(j.ts) : "Date - Time";
    wdEl.textContent = j ? weekday(j.ts) : "Day of the week";
    symEl.textContent = symbolNow(); mineEl.textContent = j ? authorLabel(j.ro ? String(j.id).split(":")[1] : "mine") : "";   // v173
    if (ed.getAttribute("data-j") !== String(curId)) {
      JE.load(j ? j.html : null); ed.setAttribute("data-j", String(curId)); hlSig = "";   // v175
      Array.prototype.forEach.call(ed.querySelectorAll('.jtg[data-n="XY?"]'), function (n) { n.remove(); });
      refreshTags();
    }
    scanTx(); renderChips(); syncTools();
    setHint(idleHint());
  }
  // v138 (Update 4): Points live in the journal (j.pts) - a tag in the text is only a reference to one.
  function pointKeys() { var j = cur(); return j ? j.pts.slice() : []; }
  function mkKey(ts, price, num, seq) { return "XY:" + ts + ":" + +price.toFixed(8) + ":" + num + ":" + seq; }   // seq = creation order (Backspace)
  function ptCmp(a, b) { var x = a.split(":"), y = b.split(":"); return (x[3] - y[3]) || ((x[4] || 0) - (y[4] || 0)); }
  function addPt(k) { var j = cur(); if (j && j.pts.indexOf(k) < 0) j.pts.push(k); }
  function movePt(a, b) {   // Point moved / re-picked: its key (and all its tags) change
    var j = cur(); if (j) { var i = j.pts.indexOf(a); if (i >= 0) j.pts[i] = b; else j.pts.push(b); }
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (g) { if (g.getAttribute("data-n") === a) setTag(g, b, xyText(b)); });
  }
  function cutTag(g) {   // removes a tag + its spacing without touching the caret / focus
    var p = g.previousSibling, x = g.nextSibling;
    while (x && x.nodeType === 3 && !x.data.replace(/\u200b/g, "")) { var y = x.nextSibling; x.remove(); x = y; }
    if (x && x.nodeType === 3) x.data = x.data.replace(/^\u200b+/, "");
    var after = x ? x.textContent : "";
    g.remove();
    if (p && p.nodeType === 3 && (!after || /^\s/.test(after))) p.data = p.data.replace(/[ \u00a0]\u200b*$/, "");
  }
  function delPoint(k, batch) {   // v138 (Updates 2/3): the Point and every tag of it in the text go
    var j = cur(); if (!j || j.ro) return;
    var i = j.pts.indexOf(k); if (i >= 0) j.pts.splice(i, 1);
    if (j.pc) delete j.pc[seqOf(k)];   // v138
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (g) { if (g.getAttribute("data-n") === k) cutTag(g); });
    hoverP = null; dragP = null; setFlash(null); delete selPts[k];
    if (!batch) { saveText(); render(); }
  }
  // v138 (Update 3): Backspace on the chart removes the newest object OR Point; returns true when it was a Point.
  function undoLast() {
    var j = App.journalMode ? cur() : null; if (!j || j.ro || !j.pts.length) return false;
    var best = null, bv = -Infinity, mo = -Infinity;
    j.pts.forEach(function (k) { var q = k.split(":"), v = (+q[4] || 0) - 0.5 + (+q[3]) / 1e6; if (v > bv) { bv = v; best = k; } });
    j.objs.forEach(function (o) { if (o.id > mo) mo = o.id; });
    if (bv > mo) { delPoint(best); return true; }
    return false;
  }
  function points() { return pointKeys(); }

  // ---- Point list for hit-testing (the chip table under the editor was removed)
  var chipHtml = null, lastR = null, ptKeys = [];
  function renderChips() {
    ptKeys = cur() ? pointKeys() : [];   // Journal A: the tag table under the text is gone; only the Point list for hit-testing stays
  }
  document.addEventListener("selectionchange", function () {
    var s = getSelection();
    if (s.rangeCount && ed.contains(s.anchorNode)) lastR = { j: curId, r: s.getRangeAt(0).cloneRange() };
  });
  function addTag(key) {
    if (!cur() || ro() || (isTR(key) && !regTr(key))) return;
    xyCancel(); closePick();
    JE.checkpoint();
    var r = lastR && lastR.j === curId && ed.contains(lastR.r.startContainer) ? lastR.r : null;
    if (!r) { var ll = JE.lines(); r = document.createRange(); r.selectNodeContents(ll[ll.length - 1] || ed); r.collapse(false); }
    var inTag = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode).closest(".jtg");
    if (inTag) { r.setStartAfter(inTag); r.collapse(true); }
    ed.focus({ preventScroll: true });
    var gs = getSelection(); gs.removeAllRanges(); gs.addRange(r);
    if (!r.collapsed) { JE.deleteSel(); r = gs.getRangeAt(0); }   // v175: a selection over several lines is removed by the line editor
    var ln = JE.lineOf(r.startContainer), pre = document.createRange();
    if (ln) { pre.selectNodeContents(ln); pre.setEnd(r.startContainer, r.startOffset); } else pre.collapse(true);
    var t = newTag(key, labelOf(key) || "");
    r.insertNode(t);
    var before = pre.toString(); if (before && !/[\s\u200b]$/.test(before)) t.before(" ");
    JE.caretAfter(t); JE.touch(); hlSig = "";
    saveText();
  }

  // ---- hover flash
  function flashable(k) { return k && (k.indexOf("O:") === 0 || isXY(k) || isTR(k)) ? k : null; }
  function setFlash(k) {
    k = flashable(k);
    if (k === flashKey) return;
    var was = flashKey; flashKey = k;
    clearInterval(flashTimer); flashTimer = null;
    if (k) flashTimer = setInterval(render, 50);
    crossAt(k); syncTagHl();
    // v138: a trade entry shows its full box through the Trade panel's own hover drawing (same look / colours)
    var TH = App.TradeHover;
    if (isTR(k)) { var tt = trFind(k.slice(3)); if (TH && tt) TH.show(tt, tt.net, tt.open ? PT_BLUE : null, isTX(k) ? "exit" : "entry"); else if (TH) TH.hide(); }   // open trade: entry point only
    else if (isTR(was) && TH) TH.hide();
    if (!isTR(k) || (was && !isTR(was))) render();
  }
  var hlSig = "";
  function syncTagHl() {   // v214: tags of the hovered item (and of the objects / Points selected on the chart) get a distinct highlight box; same key = same highlight
    var seen = {}, sig = [];
    function add(k) { if (k && !seen[k]) { seen[k] = 1; sig.push(k); } }
    add(flashKey);
    var so = App.selectedObject; if (so && so.id != null) add("O:" + so.id);
    var ps = App.panelSelectedObjects; if (ps) for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].id != null) add("O:" + ps[i].id);
    for (var k in selPts) add(k);
    var g = sig.join("|"); if (g === hlSig) return; hlSig = g;
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (t) { t.classList.toggle("jt-on", !!seen[t.getAttribute("data-n")]); });
  }
  function crossAt() {   // v138 Updates 1/2: a hovered / dragged / being-placed Point shows its own lines -> the mouse crosshair is hidden meanwhile
    var F = App.FreeCrosshair; if (F && F.suppress) F.suppress(!!(isXY(flashKey) || jp || (cp && !cp.tool)));
  }
  // v138 Update 3: Points inside a Ctrl+drag box are selected (blink like a hovered Point); Delete removes them.
  var selPts = {}, selTimer = null;
  function selKeys() { var j = cur(), r = []; if (j) j.pts.forEach(function (k) { if (selPts[k]) r.push(k); }); return r; }
  function clearPtSel() {
    if (!selTimer && !Object.keys(selPts).length) return;
    selPts = {}; clearInterval(selTimer); selTimer = null; render();
  }
  function boxSelect(s, b) {
    if (!App.journalMode || !s || !s.C || ro()) return;
    var x0 = Math.min(b.startX, b.curX), x1 = Math.max(b.startX, b.curX), y0 = Math.min(b.startY, b.curY), y1 = Math.max(b.startY, b.curY), n = 0;
    pointKeys().forEach(function (k) {
      if (!ptShown(k, s.getTf())) return;   // v182
      var q = xyOf(k), x = snapX(s, q.ts), y = s.C.priceToY(q.price);
      if (x === null || y === null || y === undefined || !isFinite(y)) return;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) { selPts[k] = 1; n++; }
    });
    if (n && !selTimer) selTimer = setInterval(render, 50);
    if (n) render();
  }
  function delSelPts() {   // returns how many Points were deleted
    if (ro()) { clearPtSel(); return 0; }
    var ks = selKeys(); clearPtSel();
    ks.forEach(function (k) { delPoint(k, true); });   // v138: renumbering changes keys, so save once after all are removed
    if (ks.length) { saveText(); render(); }
    return ks.length;
  }
  function blink() { return 0.5 + 0.5 * Math.cos(Date.now() / 800 * 2 * Math.PI); }   // 1 -> .3 -> 1 every .8 s, like the mockup's .hl animation
  function unselectChart() {   // v138 Update 3: clicking / typing in the text panel unselects the chart objects
    if (!App.selectedObject && !(App.panelSelectedObjects && App.panelSelectedObjects.length) && !selTimer) return;
    App.selectedObject = null; App.panelSelectedObjects = []; App.panelLastClickedObject = null; App.interaction = null; clearPtSel();
    render();
  }
  var fsT = 0;   // v175: line editor hooks (text size hint, undo / paste keep the tags valid)
  JE.bind({
    hint: function (t) { setHint(t); clearTimeout(fsT); fsT = setTimeout(function () { if (hintEl.textContent === t) setHint(idleHint()); }, 1300); },
    restored: function () { refreshTags(); hlSig = ""; },
    pasted: function () { refreshTags(); hlSig = ""; }
  });
  ed.addEventListener("mousedown", unselectChart);
  ed.addEventListener("input", unselectChart);
  ed.addEventListener("mouseover", function (e) { if (pk) return; var g = e.target.closest(".jtg"); setFlash(g ? g.getAttribute("data-n") : null); });
  ed.addEventListener("mouseleave", function () { if (!pk) setFlash(null); });

  // ---- @ picker: Draw row (icons) + Select list; live filter by what is typed after the @
  var PTOOLS = [["trend", "Trend Line"], ["hline", "Horizontal Line"], ["vline", "Vertical Line"], ["rect", "Rectangle"], ["fib", "Fib Retracement"], ["fibext", "Fib Expansion"]];
  var PNAME = {}; PTOOLS.forEach(function (t) { PNAME[t[0]] = t[1]; });
  // v138: Select = two side-by-side lists: types on the left, the items (0, 1, 2 ...) of the hovered type on the right.
  // Trade items come as pairs: "0 Entry", "0 TP" / "0 SL", "1 Entry" ...
  function leafOk(label, q) { return !q || label.toLowerCase().replace(/ /g, "").indexOf(q) >= 0; }
  function numOf(label) { var m = /(\d+)$/.exec(label); return m ? m[1] : label; }
  function trCells(t, i, k) {   // k: number of an untagged trade among those of the same side
    var pre = i >= 0 ? String(i) : t.type === 0 ? "Buy" : "Sell", end = k > 1 ? " " + k : "";   // v182: short name (no date / time)
    var c = [{ n: "TR:" + t.id, label: i >= 0 ? "Entry Point " + i : "Entry Point", b: pre + " Entry" + end }];
    return c;
  }
  function pkCats(j) {
    var cats = [], types = PTOOLS.map(function (t) { return t[0]; });
    cats.push({ key: "xy", name: "Point", t: "xy", cells: pointKeys().sort(function (a, b) { return a.split(":")[3] - b.split(":")[3]; })
      .map(function (k) { return { n: k, label: xyText(k), b: numOf(xyText(k)) }; }) });
    j.objs.forEach(function (o) { if (types.indexOf(o.type) < 0) types.push(o.type); });
    types.forEach(function (ty) {
      cats.push({ key: ty, name: LBL[ty] || ty, t: ty, cells: j.objs.filter(function (o) { return o.type === ty; }).map(function (o) { return { n: "O:" + o.id, label: o.name, b: numOf(o.name) }; }) });
    });
    var tc = [], seen = {}, side = {};
    j.tr.forEach(function (t, i) { seen[t.id] = 1; tc = tc.concat(trCells(t, i)); });
    if (tradeOn) {
      var s0 = App.DrawingEngine.getSurfaces()[0], rg = s0 ? viewRange(s0) : null;
      liveTrades().map(norm).filter(function (t) { return !seen[t.id] && (!rg || (t.time_open >= rg[0] && t.time_open <= rg[1])); })
        .sort(function (a, b) { return a.time_open - b.time_open; }).slice(0, 40).forEach(function (t) { side[t.type] = (side[t.type] || 0) + 1; tc = tc.concat(trCells(t, -1, side[t.type])); });
    }
    cats.push({ key: "trade", name: "Trade", t: "xy", cells: tc });
    return cats;
  }
  // Flat order = DOM order (buttons only): Draw icons, then one row per type. A row is a number box (its value button) with
  // little up / down arrows: wheel over the box or the arrows step through that type's items (trade: 0 Entry, 0 TP, 1 Entry ...).
  function pkItems() {
    var j = cur(), q = pk.q.toLowerCase(); if (!j) return [];
    var out = [];
    if ("point".indexOf(q) === 0) out.push({ n: "Point", t: "xy", g: "Draw" });
    PTOOLS.forEach(function (t) { if (t[1].toLowerCase().replace(/ /g, "").indexOf(q) >= 0) out.push({ n: "new:" + t[0], label: t[1], t: t[0], g: "Draw" }); });
    pkCats(j).forEach(function (c) {
      var cs = c.cells.filter(function (x) { return leafOk(x.label, q); });
      if (!cs.length) return;
      var ci = Math.max(0, Math.min(cs.length - 1, pk.sel[c.key] || 0)), x = cs[ci];
      out.push({ n: x.n, label: x.label, b: x.b, t: c.t, g: "Select", ck: c.key, cn: c.name, ci: ci, cnt: cs.length });
    });
    return out;
  }
  function pkRender() {
    var it = pkItems();
    if (pk.idx >= it.length) pk.idx = Math.max(0, it.length - 1);
    function ic(o) { return o.t === "xy" ? POINT_SVG : iconOfType(o.t); }
    var AR = function (up) { return '<svg viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="' + (up ? "M1.5 5.5L4 3l2.5 2.5" : "M1.5 2.5L4 5l2.5-2.5") + '"/></svg>'; };
    var dr = "", se = "";
    it.forEach(function (o, i) {
      var on = i === pk.idx ? " on" : "";
      if (o.g === "Draw") dr += '<button data-n="' + esc(o.n) + '" class="' + on + '"><span class="pk-pi">' + ic(o) + "</span></button>";
      else se += '<div class="pk-rw' + on + '"><span class="pk-rl"><span class="pk-pi">' + ic(o) + "</span>" + esc(o.cn) + '</span><span class="pk-sp" data-c="' + esc(o.ck) + '">' +
        '<button data-n="' + esc(o.n) + '" class="' + on + '">' + esc(o.b) + '</button><span class="pk-ars"><span class="pk-ar' + (o.ci >= o.cnt - 1 ? " off" : "") + '" data-d="1">' + AR(true) +
        '</span><span class="pk-ar' + (o.ci <= 0 ? " off" : "") + '" data-d="-1">' + AR(false) + "</span></span></span></div>";
    });
    pickEl.innerHTML = (dr ? '<div class="pk-pg">Draw</div><div class="pk-row">' + dr + "</div>" : "") + (se ? '<div class="pk-pg">Select</div>' + se : "") || '<div class="pk-pe">No objects</div>';
    setFlash(it[pk.idx] ? it[pk.idx].n : null);
  }
  function pkStep(ck, d) {   // next / previous item of a type; the row becomes the highlighted one (its item flashes on the chart)
    var it = pkItems(), i = -1;
    it.forEach(function (o, k) { if (o.ck === ck) i = k; });
    if (i < 0) return;
    pk.sel[ck] = Math.max(0, Math.min(it[i].cnt - 1, it[i].ci + d)); pk.idx = i; pkRender();
  }
  function pkSet(i) {
    var bs = pickEl.querySelectorAll("button");
    pk.idx = i;
    Array.prototype.forEach.call(bs, function (b, k) { b.classList.toggle("on", k === i); var rw = b.closest(".pk-rw"); if (rw) rw.classList.toggle("on", k === i); });   // the whole row lights up
    if (bs[i] && bs[i].scrollIntoView) bs[i].scrollIntoView({ block: "nearest" });
    setFlash(bs[i] ? bs[i].getAttribute("data-n") : null);
  }
  // v138: while the @ picker is open, hovering an object / Point / trade point on the chart selects it in the picker; a click tags it.
  function chartKey(h) {
    var k = ptHit(h) || trHit(h); if (k) return k;
    var o = App.DrawingEngine.hitAt ? App.DrawingEngine.hitAt(h.s, h.x, h.y, { includeLocked: true }) : null;
    return o && objById(o.id) ? "O:" + o.id : null;
  }
  function pkFocus(key) {
    var it = pkItems(), cur0 = it[pk.idx]; if (cur0 && cur0.n === key) return;
    var q = pk.q.toLowerCase(), hit = null;
    pkCats(cur()).forEach(function (c) {
      var cs = c.cells.filter(function (x) { return leafOk(x.label, q); }), i = cs.findIndex(function (x) { return x.n === key; });
      if (i >= 0) hit = { ck: c.key, i: i };
    });
    var r = hit ? it.findIndex(function (o) { return o.ck === hit.ck; }) : -1;
    if (r < 0) { pkClear(); return; }
    pk.sel[hit.ck] = hit.i; pk.idx = r; pkRender();
  }
  function pkClear() {   // the mouse left every option -> nothing stays highlighted / flashing
    if (!pk || pk.idx < 0) return;
    pk.idx = -1;
    Array.prototype.forEach.call(pickEl.querySelectorAll(".on"), function (b) { b.classList.remove("on"); });
    setFlash(null);
  }
  function pkOpen(ctx, rc) {
    pk = Object.assign({ q: "", idx: 0, sel: {} }, ctx);
    pickEl.style.display = "block"; pkRender();
    var w = pickEl.offsetWidth, h = pickEl.offsetHeight;
    pickEl.style.left = Math.max(6, Math.min(innerWidth - w - 6, rc.left)) + "px";
    var t = rc.bottom + 4; if (t + h > innerHeight - 6) t = rc.top - h - 4;
    pickEl.style.top = t + "px";
  }
  function closePick() { if (!pk) return; pk = null; pickEl.style.display = "none"; setFlash(null); }
  function pkChoose(n) {
    if (!pk || !n) return;
    if (isTR(n) && !regTr(n)) { closePick(); return; }
    if (pk.mode === "replace") {   // clicked an existing tag: swap what it points to
      var t = pk.tag, old = t.getAttribute("data-n");
      if (n === "Point") { closePick(); xyStart(t, old); return; }
      if (n.indexOf("new:") === 0) { closePick(); drawStart(t, n.slice(4), old); return; }
      setTag(t, n, labelOf(n)); closePick(); saveText(); afterTag(t); if (isTR(n)) fillTpl(); return;
    }
    JE.checkpoint();
    var node = pk.node, r = document.createRange();
    r.setStart(node, pk.at); r.setEnd(node, Math.min(node.length, pk.at + 1 + pk.q.length)); r.deleteContents();
    var tag = newTag(n, labelOf(n) || n);
    r.insertNode(tag);
    closePick();
    if (n === "Point") { JE.caretAfter(tag); JE.touch(); xyStart(tag, null); return; }
    if (n.indexOf("new:") === 0) { JE.caretAfter(tag); JE.touch(); drawStart(tag, n.slice(4), null); return; }
    JE.caretAfter(tag); JE.touch(); saveText(); if (isTR(n)) fillTpl();
  }
  ed.addEventListener("input", function (e) {
    saveText();
    var s = getSelection();
    if (!s.rangeCount || !s.isCollapsed) { closePick(); return; }
    var n = s.anchorNode, o = s.anchorOffset;
    if (pk && pk.mode === "new") {
      if (n === pk.node && n.data[pk.at] === "@" && o > pk.at) {
        var q = n.data.slice(pk.at + 1, o);
        if (!/\s/.test(q)) { pk.q = q; pk.idx = 0; pkRender(); return; }
      }
      closePick();
    }
    if (n.nodeType === 3 && o > 0 && n.data[o - 1] === "@" && e.data && e.data.slice(-1) === "@") {
      var at = o - 1;
      if (at > 0 && !/[\s\u200b]/.test(n.data[at - 1])) { n.insertData(at, " "); at++; caretTo(n, at + 1); saveText(); }
      var r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + 1);
      pkOpen({ mode: "new", node: n, at: at, auto: at !== o - 1 }, r.getBoundingClientRect());
    }
  });
  ed.addEventListener("keydown", function (e) {
    e.stopPropagation();   // typing must never trigger chart hotkeys
    if (pk) {
      var it = pkItems(), d = it.filter(function (o) { return o.g === "Draw"; }).length;
      if (pk.idx < 0 && /^Arrow/.test(e.key)) { e.preventDefault(); if (it.length) pkSet(0); return; }
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && pk.idx < d) { e.preventDefault(); pkSet((pk.idx + (e.key === "ArrowRight" ? 1 : -1) + d) % d); return; }
      var ci = it[pk.idx];
      if (ci && ci.g === "Select") {   // v138: Left / Right step the row's number, Up / Down move between rows
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); pkStep(ci.ck, e.key === "ArrowRight" ? 1 : -1); return; }
        if (e.key === "ArrowDown") { e.preventDefault(); if (pk.idx < it.length - 1) pkSet(pk.idx + 1); return; }
      }
      if (e.key === "ArrowDown" && pk.idx < d && it.length > d) { e.preventDefault(); pkSet(d); return; }
      if (e.key === "ArrowUp" && d && pk.idx === d) { e.preventDefault(); pkSet(0); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (it.length) pkSet((pk.idx + (e.key === "ArrowDown" ? 1 : -1) + it.length) % it.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); var pi = it[Math.max(0, pk.idx)]; if (pi) pkChoose(pi.n); else closePick(); return; }
      if (e.key === "Escape") { e.preventDefault(); closePick(); return; }
    }
    if (e.key === "Backspace") {   // one Backspace removes the whole tag before the caret
      var s = getSelection();
      if (s.rangeCount && s.isCollapsed) {
        var n = s.anchorNode, o = s.anchorOffset, prev = null;
        if (n.nodeType === 3 && !n.data.slice(0, o).replace(/\u200b/g, "")) prev = n.previousSibling;
        else if (n.nodeType === 1 && n.parentNode === ed) prev = n.childNodes[o - 1];   // v175: the caret sits on a line
        if (prev && prev.classList && prev.classList.contains("jtg")) { e.preventDefault(); if (!isTR(prev.getAttribute("data-n"))) delTag(prev); }   // v214: a trade tag goes only with its X
      }
    }
  });
  ed.addEventListener("click", function (e) {
    if (ro()) return;   // v140: read-only journal
    var x = e.target.closest(".jtx"), g = e.target.closest(".jtg");
    if (cp) { e.preventDefault(); xyCancel(); return; }
    if (x) { delTag(g); return; }
    if (g && g.getAttribute("data-n") === "TR?") { tradePickStart(g); return; }
    if (g) return;   // v214: a click on a tag does nothing (drag moves it, see journal-editor.js)
    closePick();
  });
  pickEl.addEventListener("mouseover", function (e) {
    var b = e.target.closest("button"), rw = e.target.closest(".pk-rw");
    if (rw) b = rw.querySelector("button");   // anywhere on a row = that row (its current item flashes)
    if (b) pkSet(Array.prototype.indexOf.call(pickEl.querySelectorAll("button"), b));
    else pkClear();
  });
  pickEl.addEventListener("mouseleave", pkClear);
  pickEl.addEventListener("wheel", function (e) {   // wheel over a number box steps through that type's items
    var r = e.target.closest(".pk-rw"); if (!r || !pk) return;   // anywhere on a row
    e.preventDefault(); pkStep(r.querySelector(".pk-sp").getAttribute("data-c"), e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  pickEl.addEventListener("mousedown", function (e) { e.preventDefault(); });
  pickEl.addEventListener("click", function (e) {
    var ar = e.target.closest(".pk-ar");
    if (ar) { pkStep(ar.parentNode.parentNode.getAttribute("data-c"), +ar.getAttribute("data-d")); return; }
    var rw = e.target.closest(".pk-rw"), b = rw ? rw.querySelector("button") : e.target.closest("button");   // click on a row = tag its current item
    if (b) pkChoose(b.getAttribute("data-n"));
  });
  // clicking anywhere else without choosing removes the typed @
  document.addEventListener("mousedown", function (e) {
    if (pk && App.journalMode && e.button === 0 && !pickEl.contains(e.target)) {   // click on a chart object while @ is open -> tag it
      var hc = surfaceAt(e), ck = hc ? chartKey(hc) : null;
      if (ck) { stop(e); pkChoose(ck); return; }
    }
    if (!pk || pk.mode !== "new" || pickEl.contains(e.target)) return;
    var node = pk.node, at = pk.at, q = pk.q, auto = pk.auto, from = null;
    if (node.isConnected && node.data[at] === "@") { from = auto ? at - 1 : at; node.deleteData(from, at + 1 + q.length - from); }
    closePick(); saveText();
    if (from !== null && node.isConnected) {   // v138 Update 4: the caret stays where the @ was (behind the last word), not at the click spot
      caretTo(node, Math.min(from, node.length));
      if (ed.contains(e.target) || (panel.contains(e.target) && !e.target.closest("input,button,select,textarea,.jn-row"))) e.preventDefault();
    }
  }, true);

  // ---- @-flows: pick a Point on the chart / draw a new object from an @
  var xyNext = function () {
    var m = -1; pointKeys().forEach(function (k) { m = Math.max(m, +k.split(":")[3]); }); return m + 1;
  };
  function xyStart(t, old) {
    cp = { t: t, old: old, tool: null };
    setTag(t, "XY?", "pick a point…");
    document.body.classList.add("xyp");
    setHint("Click a point on the chart (kept within the candle High–Low). Esc cancels.");
    toCursor(); saveText(); syncTools(); crossAt();
  }
  function tradePickStart(t) {   // template "Click Here": wait for a click on a trade's entry point
    closePick(); jpEnd(); toCursor();
    cp = { t: t, old: "TR?", tool: null, trade: true };
    t.querySelector(".jtn").textContent = "Select a trade";
    setHint(idleHint());   // v268: no help panel while picking a trade
  }
  // Fills the empty Direction / Result / Reward lines of every template whose tagged trade is closed.
  function fillTpl() {
    var j = cur(); if (!j || j.ro || ed.getAttribute("data-j") !== String(curId)) return;
    var HEAD = /^\s*(معامله|Trade) *[0-9۰-۹]+ *:/, ch = false;
    Array.prototype.forEach.call(ed.children, function (h) {
      var g = HEAD.test(h.textContent) && h.querySelector('.jtg[data-n^="TR:"]'); if (!g) return;
      var t = j.tr[trIdx(g.getAttribute("data-n").slice(3))]; if (!t || t.open) return;
      var fa = /معامله/.test(h.textContent), buy = t.type === 0, risk = Math.abs(t.price_open - (t.sl0 || 0)),
          gain = buy ? t.price_close - t.price_open : t.price_open - t.price_close,
          rr = t.sl0 > 0 && risk > 0 && gain > 0 && t.net >= 0 ? String(+(gain / risk).toFixed(2)) : "",   // same rule as the R label on the chart
          val = fa ? { "جهت :": buy ? "خرید" : "فروش", "نتیجه :": t.net >= 0 ? "موفق" : "شکست", "ریوارد :": rr }
                   : { "Direction:": buy ? "Buy" : "Sell", "Result:": t.net >= 0 ? "Win" : "Loss", "Reward:": rr };
      for (var l = h.nextElementSibling; l && !HEAD.test(l.textContent); l = l.nextElementSibling) {
        var k = l.textContent.replace(/\u200b/g, "").trim();
        if (val[k]) { l.appendChild(document.createTextNode((/\s$/.test(l.textContent) ? "" : " ") + val[k])); ch = true; }
      }
    });
    if (ch) { JE.touch(); saveText(); }
  }
  // v138: toolbar Point arms a one-shot pick (like the other tools); the click adds a Point tag at the caret. Click again = cancel.
  function pointFromTool() {
    if (cp && !cp.tool) { xyCancel(); return; }
    xyCancel(); jpEnd(); closePick(); toCursor(); resetSelection();
    cp = { t: null, old: null, tool: null };
    document.body.classList.add("xyp");
    setHint("Click a point on the chart (kept within the candle High–Low). Esc cancels.");
    syncTools(); crossAt();
  }
  function drawStart(t, k, old) {
    cp = { t: t, old: old, tool: k };
    setTag(t, "XY?", "draw " + PNAME[k] + "…");
    setHint((k === "trend" || k === "rect" || k === "fib" ? "Click two points" : k === "fibext" ? "Click three points" : "Click a point") + " on the chart. Esc cancels.");
    App.DrawingEngine.setTool(k); saveText();
  }
  function xyEnd() { cp = null; if (!jp) document.body.classList.remove("xyp"); clearMags(); setHint(idleHint()); syncTools(); crossAt(); }
  function xyCancel() {
    if (!cp) return;
    var c = cp;
    xyEnd();
    if (c.tool) toCursor();
    if (c.old) { setTag(c.t, c.old, labelOf(c.old) || c.old); saveText(); } else if (c.t && c.t.isConnected) delTag(c.t);
    render();
  }
  // Journal A: the tools are the header toolbar's own buttons (same place, not dimmed). Only the Point button needs its "picking" look here.
  function syncTools() {
    var pp = !!(cp && !cp.tool && !cp.trade), tb = document.getElementById("draw-toolbar");   // Point tool is "on" while a point is being picked
    if (!tb) return;
    Array.prototype.forEach.call(tb.querySelectorAll("[data-tool]"), function (b) {
      var k = b.getAttribute("data-tool");
      if (k === "point") b.classList.toggle("active", pp || (!App.journalMode && App.currentTool === "point"));
      else if (pp && k === "cursor") b.classList.remove("active");
    });
    document.body.classList.toggle("jn-rom", !!(App.journalMode && (who !== "mine" || ro())));   // v141: other authors = read-only
    if (cp && cp.tool && (App.currentTool || "cursor") !== cp.tool) xyCancel();   // tool left (Esc / other tool) before the object was finished
  }
  // header toolbar click while Journal Mode is on: true = handled here (the engine skips its own setTool)
  function toolClick(id) {
    if (!App.journalMode || id === "ruler") return false;
    if (ro() || who !== "mine") return true;   // v141
    if (id === "point") { pointFromTool(); return true; }
    xyCancel(); return false;
  }

  // ---------------------------------------------------------------- chart interaction
  function surfaceAt(e) {
    var list = App.DrawingEngine.getSurfaces();
    for (var i = 0; i < list.length; i++) {
      var s = list[i], r = s.canvas.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        var pl = plotOf(s), x = e.clientX - r.left, y = e.clientY - r.top;
        if (x <= pl.w && y <= pl.h) return { s: s, x: x, y: y };
      }
    }
    return null;
  }
  function plotOf(s) {   // chart area without the price / time axes (same rule as the engine's plotAreaSize)
    var cw = s.canvas.width / App.dpr, ch = s.canvas.height / App.dpr, pw = 0, th = 0;
    try { pw = s.chart.priceScale("right").width() || 0; } catch (e) { /* none */ }
    try { th = s.chart.timeScale().height() || 0; } catch (e) { /* none */ }
    return { w: Math.max(0, cw - pw), h: Math.max(0, ch - th) };
  }
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  // v266: in the writing view lines move by their top circle only and can be hidden (shortcut, not remembered)
  var linesHidden = false, lineClick = null;
  function reading() { return panel.classList.contains("reading"); }
  function lineHit(h) {   // -> { j, dot } or null; the circle wins over a line body
    if (linesHidden) return null;
    var LL = lineList(), body = null, dot = null, bd = 8;
    for (var i = 0; i < LL.length; i++) {
      var x = snapX(h.s, LL[i].ts); if (x === null) continue;
      var d = Math.sqrt((x - h.x) * (x - h.x) + (12 - h.y) * (12 - h.y));
      if (d <= bd) { bd = d; dot = LL[i]; }
      if (!body && Math.abs(x - h.x) <= 6) body = LL[i];
    }
    return dot ? { j: dot, dot: true } : body ? { j: body, dot: false } : null;
  }
  function toggleLines() {
    if (!App.journalMode || !reading()) return false;
    linesHidden = !linesHidden;
    if (drag) { drag = null; scheduleSave(); }
    lineClick = null; hoverJ = null; document.body.classList.remove("jnh"); render();
    return true;
  }
  // v266: the shortcut also works while typing in the journal text
  document.addEventListener("keydown", function (e) {
    var K = App.KeyboardShortcuts;
    if (!App.journalMode || pk || !ed.contains(e.target) || !K || !K.is || !K.is("journalLines", e)) return;
    if (e.repeat || toggleLines()) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  function lineX(s, ts) {
    var C = s.C, lg = C.timeToLogical(ts);
    if (lg === null || lg === undefined) return null;
    var x = C.logicalToX(lg); return x === null || x === undefined ? null : x;
  }
  function snapX(s, ts) {   // v138: x of the candle containing ts - lines / points always sit on a candle
    var C = s.C, lg = C.timeToLogical(ts);
    if (lg === null || lg === undefined) return null;
    var x = C.logicalToX(Math.floor(lg + 1e-7)); return x === null || x === undefined ? null : x;
  }
  function candleAt(h) {
    var arr = h.s.getCandles ? h.s.getCandles() : null; if (!arr || !arr.length) return null;
    var lg = h.s.C.xToLogical(h.x); if (lg === null || lg === undefined || !isFinite(lg)) return null;
    var i = Math.round(lg); return i < 0 || i >= arr.length ? null : arr[i];
  }
  function ptHit(h) {   // v138: nearest Point ring (within 10px) of the current journal
    var best = null, bd = 10;
    for (var i = 0; i < ptKeys.length; i++) {
      if (!ptShown(ptKeys[i], h.s.getTf())) continue;   // v182
      var q = xyOf(ptKeys[i]), x = snapX(h.s, q.ts), y = h.s.C.priceToY(q.price);
      if (x === null || y === null || y === undefined || !isFinite(y)) continue;
      var d = Math.sqrt((x - h.x) * (x - h.x) + (y - h.y) * (y - h.y));
      if (d <= bd) { bd = d; best = ptKeys[i]; }
    }
    return best;
  }
  // v138: entry dot x/y use the Trade-hover time mapping (snapped to the containing candle), so the dot and the hover box corner coincide.
  function trXY(s, t, cl) {   // cl = the close point instead of the entry
    var arr = s.getCandles ? s.getCandles() : null, tf = s.getTf ? s.getTf() : null, TH = App.TradeHover;
    if (!arr || !arr.length || !tf || !TH || !TH.logical) return null;
    var x = s.C.logicalToX(TH.logical(arr, tf, cl ? t.time_close : t.time_open)), y = s.C.priceToY(cl ? t.price_close : t.price_open);
    return x === null || x === undefined || y === null || y === undefined || !isFinite(x) || !isFinite(y) ? null : { x: x, y: y };
  }
  function entries() {   // tagged trades always; the loaded (+ open) trades only while Trade history is on
    var nw = performance.now(), j = cur();
    if (entMemo && entMemo.j === curId && nw - entMemo.t < 30) return entMemo.v;   // one pass per frame (all panels)
    var out = j ? j.tr.slice() : [], seen = {}, so = !!j && j.tr.some(function (t) { return t.open; });
    out.forEach(function (t) { seen[t.id] = 1; });
    var live = liveTrades().map(norm);   // v214: open trades are always drawn (blue dot), closed ones (history or tagged) only while the option is on
    if (so) j.tr.forEach(function (t) {   // a tagged open trade that has closed meanwhile gets its result
      if (!t.open) return;
      for (var k = 0; k < live.length; k++) if (live[k].id === t.id) { if (!live[k].open) { Object.assign(t, live[k]); setTimeout(storedClosed, 0); } return; }
    });
    live.forEach(function (n) { if (!seen[n.id] && (tradeOn || n.open)) { seen[n.id] = 1; out.push(n); } });
    if (!tradeOn) out = out.filter(function (t) { return t.open; });
    entMemo = { t: nw, j: curId, v: out };
    return out;
  }
  function storedClosed() { entMemo = null; refreshTags(); fillTpl(); renderChips(); scheduleSave(); render(); }
  function trHit(h) {   // nearest entry dot (or tagged close ring) within 8px
    var l = entries(), best = null, bd = 8;
    function chk(q, key) {
      if (!q) return;
      var d = Math.sqrt((q.x - h.x) * (q.x - h.x) + (q.y - h.y) * (q.y - h.y));
      if (d <= bd) { bd = d; best = key; }
    }
    for (var i = 0; i < l.length; i++) {
      chk(trXY(h.s, l[i]), "TR:" + l[i].id);
    }
    return best;
  }
  function snapPoint(h) {
    var arr = h.s.getCandles ? h.s.getCandles() : null;
    if (!arr || !arr.length) return null;
    var lg = h.s.C.xToLogical(h.x), p = h.s.C.yToPrice(h.y);
    if (lg === null || lg === undefined || p === null || p === undefined) return null;
    var i = Math.max(0, Math.min(arr.length - 1, Math.round(lg))), c = arr[i];
    return { ts: c.time, price: Math.max(c.low, Math.min(c.high, p)), c: c };   // below Low -> Low, above High -> High
  }
  // v138: a Point placed / moved on a higher timeframe gets its exact second from the 1s data (backend), asked only once
  // the position is final (click / mouse release): High/Low -> second of the extreme, else first 1s candle containing the price.
  function refinePt(key, tf, price, c, arr) {   // v249: arr = the panel's candles (a Range candle ends where the next one starts)
    var api = window.pywebview && window.pywebview.api, jid = curId;
    if (!api || !api.find_point_time || !(tf > 1) || !c) return;
    var mode = price >= c.high ? "hi" : price <= c.low ? "lo" : "mid", q = xyOf(key);
    api.find_point_time(c.time, App.VirtualTf ? App.VirtualTf.candleEnd(arr, c, tf) : c.time + tf - 1, price, mode).then(function (t) {
      var j = cur(); if (!t || t === q.ts || curId !== jid || !j || j.pts.indexOf(key) < 0) return;   // moved / deleted meanwhile
      var f = key.split(":"), nk = mkKey(t, price, f[3], f[4] || 0);
      movePt(key, nk);
      var pi = ptKeys.indexOf(key); if (pi >= 0) ptKeys[pi] = nk;
      if (flashKey === key) flashKey = nk;
      if (hoverP === key) hoverP = nk;
      saveText(); render();
    });
  }
  document.addEventListener("mousedown", function (e) {
    if (!App.journalMode || e.button !== 0) return;
    var h = surfaceAt(e); if (!h) return;
    if (jp || (cp && !cp.tool)) { stop(e); return; }   // placing a journal / picking a Point: the click must not pan / select
    lineClick = null;   // v266
    var C = h.s.C, lg = C.xToLogical(h.x);
    if (lg !== null && lg !== undefined) { var t = C.logicalToTime(lg); if (t) lastClickTime = t; }
    if ((App.currentTool || "cursor") !== "cursor" || App.pendingObject) return;
    var pk0 = ptHit(h);   // v138: Point first (drag), then any rect / trend / fib hit, then the journal line
    if (pk0) { stop(e); closePick(); if (!ro()) dragP = { s: h.s, key: pk0 }; setFlash(pk0); return; }
    var lh = lineHit(h); if (!lh || App.DrawingEngine.solidHit(h.s, h.x, h.y)) return;
    if (!reading() || !lh.dot) {   // v266/v267: list view (line + circle) and line body = no drag; the chart pans, a plain click opens that journal
      if (curId !== lh.j.id) lineClick = { id: lh.j.id, x: e.clientX, y: e.clientY };
      return;
    }
    stop(e);
    if (curId !== lh.j.id) select(lh.j.id, false);
    if (!lh.j.ro) drag = { s: h.s, j: lh.j };
    document.body.classList.add("jnh");
  }, true);
  document.addEventListener("click", function (e) {
    if (!App.journalMode) return;
    if (jp) {   // v138: place the journal on the candle under the mouse
      var hj = surfaceAt(e); if (!hj) return;
      stop(e);
      var c = candleAt(hj); if (!c) return;
      jpEnd(); linesHidden = false;   // v266: the new line must be seen
      var nj = newJournal(c.time, [], true); openKey = null; select(nj.id, false); scheduleSave(); ed.focus();
      return;
    }
    if (!cp || cp.tool) return;
    var h = surfaceAt(e); if (!h) return;
    stop(e);
    if (cp.trade) {
      var key0 = trHit(h), tg = cp.t; if (!key0 || !regTr(key0)) return;   // keep waiting until an entry point is clicked
      setTag(tg, key0, labelOf(key0)); xyEnd(); JE.touch(); saveText(); fillTpl(); render(); return;
    }
    var sp = snapPoint(h); if (!sp) return;
    var t = cp.t, old = cp.old, num = isXY(old) ? old.split(":")[3] : xyNext();
    var key = mkKey(sp.ts, sp.price, num, isXY(old) ? (old.split(":")[4] || 0) : App.nextObjectId++);   // v138: unique seq
    if (!t) {   // v138 Update 4: from the toolbar -> the Point exists on the chart only (no tag in the text), like the other tools
      xyEnd();
      if (!cur()) { var nj = newJournal(sp.ts, [], true); openKey = null; select(nj.id, false); }
      addPt(key); newCol(key); saveText(); render(); refinePt(key, h.s.getTf(), sp.price, sp.c, h.s.getCandles && h.s.getCandles());
      return;
    }
    if (isXY(old)) movePt(old, key); else { addPt(key); newCol(key); }
    setTag(t, key, xyText(key));
    xyEnd(); saveText(); afterTag(t); render(); refinePt(key, h.s.getTf(), sp.price, sp.c, h.s.getCandles && h.s.getCandles());
  }, true);
  document.addEventListener("mouseup", function (e) {
    if ((jp || (cp && !cp.tool)) && App.journalMode && surfaceAt(e)) stop(e);
    if (drag) { drag = null; scheduleSave(); }
    if (lineClick) { var lc = lineClick; lineClick = null; if (App.journalMode && Math.abs(e.clientX - lc.x) < 4 && Math.abs(e.clientY - lc.y) < 4) select(lc.id, false); }   // v266
    if (dragP) { var dp = dragP; dragP = null; setFlash(null); hoverP = null; saveText(); if (dp.moved) refinePt(dp.key, dp.s.getTf(), dp.price, dp.c, dp.s.getCandles && dp.s.getCandles()); }
  }, true);
  document.addEventListener("mousemove", function (e) {
    if (!App.journalMode) return;
    if (dragP) {   // v138: Point follows the mouse (kept within the candle High-Low), all its tags follow
      var rp = dragP.s.canvas.getBoundingClientRect(), np = snapPoint({ s: dragP.s, x: e.clientX - rp.left, y: e.clientY - rp.top });
      if (np) {
        var ok0 = dragP.key, q0 = ok0.split(":"), nk = mkKey(np.ts, np.price, q0[3], q0[4] || 0);
        if (nk !== ok0) {
          movePt(ok0, nk);
          var pi = ptKeys.indexOf(ok0); if (pi >= 0) ptKeys[pi] = nk;
          if (selPts[ok0]) { delete selPts[ok0]; selPts[nk] = 1; } dragP.key = nk; dragP.moved = true; dragP.price = np.price; dragP.c = np.c; flashKey = nk; crossAt(nk); render();
        }
      }
      e.preventDefault(); return;
    }
    if (drag) {
      var r = drag.s.canvas.getBoundingClientRect(), lg = drag.s.C.xToLogical(e.clientX - r.left);
      var arr = drag.s.getCandles ? drag.s.getCandles() : null;
      if (lg !== null && lg !== undefined && isFinite(lg) && arr && arr.length) {   // v138: the line follows candles
        var t = arr[Math.max(0, Math.min(arr.length - 1, Math.round(lg)))].time;
        if (t !== drag.j.ts) { drag.j.ts = t; timeEl.textContent = fmt(drag.j.ts); renderTree(); render(); }
      }
      e.preventDefault(); return;
    }
    if (pk && !jp && !cp) { var hq = surfaceAt(e); if (hq) { var ck = chartKey(hq); if (ck) pkFocus(ck); else pkClear(); return; } }
    var h = surfaceAt(e), hj = null;
    if (jp) {   // v138: journal-style line snapped to the candle under the mouse
      var cj = h ? candleAt(h) : null;
      if (!cj) { if (jv) { jv = null; render(); } return; }
      if (!jv || jv.s !== h.s || jv.ts !== cj.time) { jv = { s: h.s, ts: cj.time }; render(); }
      return;
    }
    if (cp && !cp.tool && !cp.trade) {   // v138 Updates 1/3: crosshair snapped to candles (+ Point preview ring)
      if (!h) { if (pv) { pv = null; render(); } return; }
      var el = h.s.container; if (!el) return;
      var sp = snapPoint(h); if (!sp) return;
      if (!pv || pv.s !== h.s || pv.ts !== sp.ts || pv.price !== sp.price) {   // v138 Update 2: no crosshair - the preview Point shows its own lines
        pv = { s: h.s, ts: sp.ts, price: sp.price };
        render();
      }
      return;
    }
    var hp = null;
    if (h && !cp && (App.currentTool || "cursor") === "cursor") {
      hp = ptHit(h) || trHit(h);
      if (!hp) {   // v266: in the writing view the open journal reacts on its circle only
        var mh = lineHit(h);
        if (mh && (!reading() || mh.dot || mh.j.id !== curId) && !App.DrawingEngine.solidHit(h.s, h.x, h.y)) hj = mh.j.id;
      }
    }
    if (hp !== hoverP) { hoverP = hp; setFlash(hp); }   // v138: hovering a Point highlights it + crosshair labels
    if (hj !== hoverJ) { hoverJ = hj; document.body.classList.toggle("jnh", !!hj); render(); }   // v138: hand cursor over a journal line
  }, true);
  document.addEventListener("contextmenu", function (e) {   // v138: right-click a Point -> its style panel
  if (!App.journalMode || jp || cp || ro() || (App.currentTool || "cursor") !== "cursor" || App.pendingObject) return;
  var h = surfaceAt(e), k = h && ptHit(h); if (!k) return;
  stop(e); pmOpen(k, e.clientX, e.clientY, h.s);
}, true);
  document.addEventListener("contextmenu", function (e) { if (App.journalMode && (jp || (cp && !cp.tool)) && surfaceAt(e)) { stop(e); jpEnd(); xyCancel(); } }, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && App.journalMode && (cp || jp)) { e.preventDefault(); jpEnd(); xyCancel(); } }, true);

  // v138 Update 1: Delete removes the Point hovered on the chart even if the text panel still has focus;
  // in the text panel Delete itself never deletes anything (Backspace only).
  document.addEventListener("keydown", function (e) {
    if (!App.journalMode || e.key !== "Delete") return;
    var tg = e.target;
    if (tg && /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
    if (isXY(hoverP) && !ro() && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); delPoint(hoverP); return; }
    if (tg && (ed.contains(tg) || tg === ed)) e.preventDefault();
  }, true);

  // ---------------------------------------------------------------- trade history
  // v193: Trade History is a per-journal-view option: always off in the journal list; inside a journal it keeps the user's choice
  // (remembered per mode, default: on in Replay, off otherwise)
  // v241: nothing of Journal Mode stays in RAM after it is closed. Everything is written to disk FIRST (own journals by flush() above,
  // imported list / authors / read marks at once instead of after their 400 ms delay); the data is dropped only if the save API exists.
  function release() {
    var api = window.pywebview && window.pywebview.api;
    var canDrop = !loaded || !!(api && api.save_journals);   // own journals can only be dropped if flush() could really save them
    if (impTimer !== null) impSaveNow();
    if (readTimer !== null) readSaveNow();
    gen++;   // late answers (load / share / import / trades) of this session are ignored from now on
    if (!canDrop) return;   // nothing could be saved -> keep the data
    clearTimeout(tradeDebounce); tradeDebounce = null; clearTimeout(saveTimer); saveTimer = null; clearTimeout(backT); clearTimeout(foldT); clearInterval(flashTimer); flashTimer = null;
    journals = []; curId = null; loaded = false; loadedSymbol = ""; known = {}; scratch = [];
    trades = {}; tradeRanges = []; tradePending = {}; openLive = []; txSet = {}; entMemo = null;
    SH.author = ""; SH.authors = {}; SH.list = []; SH.read = {}; SH.ready = false;
    impRT = {}; impVer++; idxM = {}; idxV = -1; lineC = null; otherMine = []; impStat = null; pendingOld = null; pendingCont = null; impDirtyL = false;
    ptKeys = []; lastR = null; hoverP = null; dragP = null; selPts = {}; armedId = null; backId = null; hlSig = "";
    JE.load(null);   // empties the editor and its undo history
    treeEl.textContent = ""; menuEl.textContent = ""; menuOpen = false; panel.classList.remove("reading");
  }
  var trPref = { real: null, replay: null };
  function trWant() { return !!App.journalMode && panel.classList.contains("reading") && (trPref[App.replayActive ? "replay" : "real"] !== null ? trPref[App.replayActive ? "replay" : "real"] : !!App.replayActive); }
  function applyTrades() {
    var on = trWant(); tradesCb.checked = on; tradeLabel();
    if (on === tradeOn) return;
    tradeOn = on; entMemo = null;
    if (tradeOn) { tradeRanges = [], trades = {}, openLive = []; }
    startPoll();   // v214
    if (!tradeOn && hoverP && isTR(hoverP) && trIdx(hoverP.slice(3)) < 0) { hoverP = null; setFlash(null); }
    render();
  }
  tradesCb.addEventListener("change", function () { trPref[App.replayActive ? "replay" : "real"] = tradesCb.checked; applyTrades(); });
  function viewRange(s) {
    var C = s.C, p = plotOf(s); if (!p) return null;
    var a = C.xToLogical(0), b = C.xToLogical(p.w);
    if (a === null || a === undefined || b === null || b === undefined) return null;
    var t1 = C.logicalToTime(a), t2 = C.logicalToTime(b);
    return t1 && t2 ? [Math.min(t1, t2), Math.max(t1, t2)] : null;
  }
  function ensureTrades(r) {
    for (var i = 0; i < tradeRanges.length; i++) if (tradeRanges[i][0] <= r[0] && tradeRanges[i][1] >= r[1]) return;
    clearTimeout(tradeDebounce);
    tradeDebounce = setTimeout(function () {
      var span = r[1] - r[0], a = Math.floor(r[0] - span), b = Math.ceil(r[1] + span), key = a + "-" + b;
      if (tradePending[key] || !window.pywebview || !window.pywebview.api || !window.pywebview.api.request_journal_trades) return;
      tradePending[key] = 1; window.pywebview.api.request_journal_trades(a, b);
    }, 350);
  }
  window.onJournalTrades = function (d) {
    if (!d || !App.journalMode) return;   // v241: an answer that arrives after the mode was closed is dropped
    if (d.open) {   // v138: open trades; one that vanished has closed -> reload the closed trades of the view
      var was = {}, ch = d.open.length !== openLive.length;
      openLive.forEach(function (t) { was[t.position_id] = 1; });
      d.open.forEach(function (t) { if (!was[t.position_id]) ch = true; else delete was[t.position_id]; });
      if (Object.keys(was).length) { ch = true; tradeRanges = []; }
      openLive = d.open; entMemo = null;
      if (d.open_only) { if (ch) render(); return; }
    }
    entMemo = null;
    (d.trades || []).forEach(function (t) { trades[t.position_id] = t; });
    if (d.from !== undefined && !d.error) tradeRanges.push([d.from, d.to]);
    tradePending = {}; render();
  };
  function pollOpen() {   // v138: open live trades are refreshed every 2 s (cheap, only while Trade history is on)
    if (!App.journalMode) { clearInterval(pollTimer); pollTimer = null; return; }   // v214
    if (App.replayActive || document.hidden) return;
    var a = window.pywebview && window.pywebview.api;
    if (a && a.request_journal_open) a.request_journal_open();
  }
  function startPoll() { if (!pollTimer) { pollTimer = setInterval(pollOpen, 2000); pollOpen(); } }
  function replayTrades() {
    try {
      if (App.replayActive && App.ReplayTrade && App.ReplayTrade.history) {
        return App.ReplayTrade.closed().map(rid);   // v182: every trade of this Replay session, never real history
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // v182: the checkbox is named after the trades it shows (Replay session / real MT5 history)
  function tradeLabel() { $("journal-trades-lb").textContent = App.replayActive ? "Replay Trade History" : "Trade History"; }
  function onReplayMode() { entMemo = null; applyTrades(); if (App.journalMode) render(); }   // v193
  document.addEventListener("App:replayMode", onReplayMode);
  document.addEventListener("App:replayExited", onReplayMode);
  tradeLabel();

  // ---------------------------------------------------------------- v140: share (Export / Import)
  // A journal travels as ONE plain JSON file (format "MTJournal"): numbers and text only, times in UTC. The importer never
  // evaluates anything from it: the text is parsed with JSON.parse, every field is checked against a strict whitelist
  // (types, ranges, lengths, no unknown keys) and the journal is then REBUILT by this app from those values (text is escaped,
  // tags are rebuilt from positions). A file that breaks the framework in any way is rejected without being used.
  var sect = "own";   // the list the user is in: "own" or "imp" -> whose journal lines are drawn on the chart
  var SH = { author: "", authors: {}, list: [], read: {}, ready: false }, impRT = {}, impOpen = { root: true }, impTimer = null, pendingOld = null, pendingCont = null, impStat = null, impVer = 0, impDirtyL = false, idxV = -1, idxM = {}, lineC = null, LIST_MAX = 5000;   // v210
  var RE_ID8 = /^\d{8}$/, RE_UID = /^[0-9a-f]{16}$/, RE_SYM = /^[^\u0000-\u001f\u007f]{1,64}$/,
      RE_COL = /^(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\([0-9\s.,%\/\-]{3,50}\)|transparent)$/;
  var TMIN = 946684800, TMAX = 4102444800, FILE_MAX = 2 * 1024 * 1024;
  var MSG_TZ = "Turn on \u201cEnable Local Timezone\u201d in Setting \u203a Sessions and Timezone (the broker clock must be known) to export or import journals.";
  var OTYPES = { hline: 1, vline: 1, trend: 2, rect: 2, fib: 2, fibext: 3 };
  function tzOk() { return !!(App.Tz && App.Tz.active && App.Tz.active()); }
  function rnd16() { var a = new Uint8Array(8); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join(""); }
  function hash(str) {   // cyrb53 - a checksum against damaged files / "did the content change" (not a secret)
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0, c; i < str.length; i++) { c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  function fmtU(u) {   // UTC seconds -> "YYYY-MM-DD HH:MM" on this computer's clock
    var d = new Date((u + App.Tz.sysOffsetAtUtc(u)) * 1000);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }

  // ---- strict validation (used for files AND for the saved imported.json) ------------------------------------------
  function isO(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function keysOk() { return true; }   // v211: unknown keys (a newer app) are ignored - only the known ones are copied into the normalized body
  function vN(v, lo, hi) { return typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : null; }
  function vI(v, lo, hi) { return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null; }
  function vS(v, max) { return typeof v === "string" && v.length <= max ? v : null; }
  function vC(v) { return typeof v === "string" && RE_COL.test(v) ? v : null; }
  function vObj(o) {
    if (!isO(o) || !keysOk(o, ["type", "points", "style", "name", "lineText", "autoFit"]) || !OTYPES[o.type]) return null;
    var n = OTYPES[o.type], pts = [], i;
    if (!Array.isArray(o.points) || o.points.length !== n) return null;
    for (i = 0; i < n; i++) {
      var p = o.points[i]; if (!isO(p)) return null;
      var pr = vN(p.price, -1e9, 1e9); if (pr === null) return null;
      if (o.type === "hline") { if (!keysOk(p, ["price"])) return null; pts.push({ price: pr }); }
      else { if (!keysOk(p, ["time", "price"])) return null; var t = vN(p.time, TMIN, TMAX); if (t === null) return null; pts.push({ time: t, price: pr }); }
    }
    var st = o.style; if (!isO(st) || !keysOk(st, ["borderColor", "borderWidth", "borderStyle", "borderOpacity", "fillColor", "fillOpacity", "middleLine", "levels", "showDescription"])) return null;
    var S = { borderColor: vC(st.borderColor), borderWidth: vN(st.borderWidth, 0, 30), borderStyle: st.borderStyle, borderOpacity: vN(st.borderOpacity, 0, 100),
              fillColor: vC(st.fillColor), fillOpacity: vN(st.fillOpacity, 0, 100) };
    if (S.borderColor === null || S.borderWidth === null || S.borderOpacity === null || S.fillColor === null || S.fillOpacity === null) return null;
    if (["solid", "dashed", "dotted"].indexOf(S.borderStyle) < 0) return null;
    if (st.middleLine !== undefined) {
      var m = st.middleLine;
      if (!isO(m) || !keysOk(m, ["enabled", "style", "color", "width", "opacity"]) || typeof m.enabled !== "boolean" || ["solid", "dashed", "dotted"].indexOf(m.style) < 0) return null;
      var mc = vC(m.color), mw = vN(m.width, 0, 30), mo = vN(m.opacity, 0, 100); if (mc === null || mw === null || mo === null) return null;
      S.middleLine = { enabled: m.enabled, style: m.style, color: mc, width: mw, opacity: mo };
    }
    if (st.levels !== undefined) {
      if (!Array.isArray(st.levels) || st.levels.length > 40 || typeof st.showDescription !== "boolean") return null;
      S.levels = [];
      for (i = 0; i < st.levels.length; i++) {
        var l = st.levels[i]; if (!isO(l) || !keysOk(l, ["id", "level", "description"])) return null;
        var lv = vN(l.level, -1e6, 1e6), ds = vS(l.description, 60); if (lv === null || ds === null) return null;
        S.levels.push({ id: i, level: lv, description: ds });
      }
      S.showDescription = st.showDescription;
    }
    var nm = o.name === undefined ? "" : vS(o.name, 40); if (nm === null) return null;
    var out = { type: o.type, points: pts, style: S, name: nm };
    if (o.lineText !== undefined) {
      var lt = o.lineText;
      if (!isO(lt) || !keysOk(lt, ["text", "size", "place", "align"]) || (o.type !== "trend" && o.type !== "hline" && o.type !== "vline" && o.type !== "rect")) return null;  // v184: + rect
      var tx = vS(lt.text, 300), sz = vI(lt.size, 8, 64);
      if (tx === null || sz === null || ["above", "below", "center"].indexOf(lt.place) < 0 || ["start", "end", "center"].indexOf(lt.align) < 0) return null;
      out.lineText = { text: tx, size: sz, place: lt.place, align: lt.align };
    }
    if (o.autoFit !== undefined) { if (o.autoFit !== true || o.type !== "rect") return null; out.autoFit = true; }
    return out;
  }
  // r = one journal (a file's content or a saved entry) -> normalized copy with a fixed key order, or null
  function vBody(r) {
    if (!isO(r) || !keysOk(r, ["format", "fmt", "sum", "author", "uid", "ver", "exp", "sym", "ts", "text", "pts", "tr", "objs", "ln"])) return null;
    if (typeof r.author !== "string" || !RE_ID8.test(r.author) || typeof r.uid !== "string" || !RE_UID.test(r.uid) || typeof r.sym !== "string" || !RE_SYM.test(r.sym)) return null;
    var ver = vI(r.ver, 1, 1e6), exp = vN(r.exp, TMIN, TMAX), ts = vN(r.ts, TMIN, TMAX), i;
    if (ver === null || exp === null || ts === null || !Array.isArray(r.text) || !Array.isArray(r.pts) || !Array.isArray(r.tr) || !Array.isArray(r.objs)) return null;
    if (r.text.length > 4000 || r.pts.length > 500 || r.tr.length > 500 || r.objs.length > 500) return null;
    var text = [], chars = 0;
    for (i = 0; i < r.text.length; i++) {
      var x = r.text[i];
      if (typeof x === "string") { chars += x.length; if (chars > 200000) return null; text.push(x.replace(/\u200b/g, "")); }
      else if (Array.isArray(x) && x.length === 3 && x[0] === "f" && typeof x[1] === "string" && typeof x[2] === "string" && x[2].length) {   // v175: styled run
        var cs = x[1].split(" "); if (cs.length > 5 || !cs.every(function (k) { return RE_STY.test(k); })) return null;
        chars += x[2].length; if (chars > 200000) return null; text.push(["f", cs.join(" "), x[2].replace(/\u200b/g, "")]);
      }
      else if (Array.isArray(x) && x.length === 2 && ["p", "o", "e", "x"].indexOf(x[0]) >= 0 && vI(x[1], 0, 999) !== null) text.push([x[0], x[1]]);
      else if (Array.isArray(x) && typeof x[0] === "string" && ["f", "p", "o", "e", "x"].indexOf(x[0]) < 0) continue;   // v211: a segment kind of a newer app is skipped
      else return null;
    }
    var pts = [];
    for (i = 0; i < r.pts.length; i++) {
      var p = r.pts[i]; if (!isO(p) || !keysOk(p, ["t", "p", "n", "c", "a"])) return null;
      var pt = vN(p.t, TMIN, TMAX), pp = vN(p.p, -1e9, 1e9), pn = vI(p.n, 0, 9999); if (pt === null || pp === null || pn === null) return null;
      var q = { t: pt, p: pp, n: pn };
      if (p.c !== undefined) { var c = vC(p.c), a = vN(p.a, 0, 100); if (c === null || a === null) return null; q.c = c; q.a = a; }
      pts.push(q);
    }
    var tr = [];
    for (i = 0; i < r.tr.length; i++) {
      var t = r.tr[i]; if (!isO(t) || !keysOk(t, ["y", "o", "x", "po", "px", "r"])) return null;
      var ty = vI(t.y, 0, 1), to = vN(t.o, TMIN, TMAX), tx2 = t.x === 0 ? 0 : vN(t.x, TMIN, TMAX), po = vN(t.po, -1e9, 1e9), px = vN(t.px, -1e9, 1e9), rs = vI(t.r, -1, 1);
      if (ty === null || to === null || tx2 === null || po === null || px === null || rs === null) return null;
      tr.push({ y: ty, o: to, x: tx2, po: po, px: px, r: rs });
    }
    var objs = [];
    for (i = 0; i < r.objs.length; i++) {
      if (r.objs[i] === null || (isO(r.objs[i]) && typeof r.objs[i].type === "string" && !OTYPES[r.objs[i].type])) { objs.push(null); continue; }   // v211: an object type of a newer app is skipped, its place stays
      var ob = vObj(r.objs[i]); if (!ob) return null; objs.push(ob);
    }
    var out = { author: r.author, uid: r.uid, ver: ver, exp: exp, sym: r.sym, ts: ts, text: text, pts: pts, tr: tr, objs: objs };
    if (r.ln !== undefined) {   // v176: [line, heading level, section end]
      if (!Array.isArray(r.ln) || r.ln.length > 4000 || !r.ln.every(function (a) { return Array.isArray(a) && (a.length === 3 || (a.length >= 4 && a.length <= 14 && typeof a[3] === "string" && /^[A-Za-z0-9]{0,16}$/.test(a[3]))) && vI(a[0], 0, 200000) !== null && vI(a[1], 0, 2) !== null && vI(a[2], 0, 2) !== null; })) return null;
      out.ln = r.ln;
    }
    return out;
  }
  function contentSig(b) { return hash(JSON.stringify([b.sym, b.ts, b.text, b.pts, b.tr, b.objs].concat(b.ln ? [b.ln] : []))); }

  // ---- load / save of the share data -----------------------------------------------------------------------------------
  function shareLoad(cb) {
    if (SH.ready) { cb(); return; }
    var api = window.pywebview && window.pywebview.api;
    if (!api || !api.get_journal_share) { cb(); return; }
    var g = gen;   // v241
    afterIO(function () { if (g === gen) api.get_journal_share().then(function (r) {
      if (g !== gen) return;
      SH.author = r && typeof r.author === "string" && RE_ID8.test(r.author) ? r.author : "";
      var im = r && isO(r.imported) ? r.imported : {}, seen = {};
      SH.authors = {}; SH.list = []; SH.read = {};
      if (r && isO(r.read)) Object.keys(r.read).forEach(function (k) { if (/^i:\d{8}:[0-9a-f]{16}$/.test(k) && +r.read[k] > 0) SH.read[k] = Math.floor(+r.read[k]); });   // v141
      if (isO(im.authors)) Object.keys(im.authors).forEach(function (id) {
        var a = im.authors[id]; if (!RE_ID8.test(id) || !isO(a)) return;
        var rec = { name: typeof a.name === "string" ? a.name.slice(0, 40) : "", hide: !!a.hide, map: {} };
        if (isO(a.map)) Object.keys(a.map).forEach(function (k) { if (RE_SYM.test(k) && typeof a.map[k] === "string" && RE_SYM.test(a.map[k])) rec.map[k.toLowerCase()] = a.map[k]; });
        SH.authors[id] = rec;
      });
      (Array.isArray(im.list) ? im.list : []).forEach(function (e) {
        var b = vBody(e), k = b && impKey(b); if (!b || seen[k]) return;
        seen[k] = 1; SH.list.push(b);
        if (!SH.authors[b.author]) SH.authors[b.author] = { name: "", hide: false, map: {} };
      });
      SH.ready = true; impVer++; cb();
    }).catch(function () { if (g === gen) cb(); }); });
  }
  function saveImp(listToo) {   // v210: names / hide / symbol map (authors.json, tiny) are saved apart from the journal list (listToo); a failed save is reported
    impVer++; if (listToo) impDirtyL = true;
    clearTimeout(impTimer);
    impTimer = setTimeout(impSaveNow, 400);
  }
  function impSaveNow() {   // v241: also run at once on exit
    clearTimeout(impTimer); impTimer = null;
    var api = window.pywebview && window.pywebview.api, L = impDirtyL; impDirtyL = false;
    if (!SH.ready || !api) return;
    function bad() { setHint("Could not save the imported journals - they may be lost after a restart."); }
    try {
      if (L && api.save_journal_imported) trackIO(api.save_journal_imported({ version: 1, list: SH.list }).then(function (r) { if (r === false) bad(); }, bad));
      if (api.save_journal_authors) trackIO(api.save_journal_authors(SH.authors).then(function (r) { if (r === false) bad(); }, bad));
    } catch (e) { bad(); }
  }
  function impKey(e) { return "i:" + e.author + ":" + e.uid; }
  // v141: unread dot - an imported journal (or a newer version of one) the user has not opened yet. State = last opened version per journal, tiny file.
  var readTimer = null;
  function isUnread(e) { return (SH.read[impKey(e)] || 0) < e.ver; }
  function markReadSave() { clearTimeout(readTimer); readTimer = setTimeout(readSaveNow, 400); }
  function readSaveNow() { clearTimeout(readTimer); readTimer = null; var api = window.pywebview && window.pywebview.api; if (SH.ready && api && api.save_journal_read) { try { trackIO(api.save_journal_read(SH.read)); } catch (x) { /* ignore */ } } }   // v241: also run at once on exit
  function markRead(key) {
    var e = entByKey(key); if (!e || !isUnread(e)) return;
    SH.read[key] = e.ver;
    markReadSave();
  }
  function entByKey(k) {   // v210: indexed lookup (rebuilt only after the list changed)
    if (idxV !== impVer) { idxM = {}; SH.list.forEach(function (e) { idxM[impKey(e)] = e; }); idxV = impVer; }
    return idxM[k] || null;
  }
  function symOf(e) { var a = SH.authors[e.author], m = a && a.map[e.sym.toLowerCase()]; return (m || e.sym).toLowerCase(); }
  function symMatch(e) { return symOf(e) === symbolNow().toLowerCase(); }
  function authorName(aid) { var a = SH.authors[aid]; return a && a.name ? a.name : aid; }

  // ---- imported journal -> runtime journal (broker clock, same shape as an own one) -----------------------------------
  function buildRT(e, own) {
    if (!tzOk()) return null;
    var T = App.Tz.utcToBroker, P = App.DrawingPersistence, oid = [], ptk = [], trk = [];
    var j = { id: own ? nextId++ : impKey(e), ts: T(e.ts), html: "", pts: [], pc: {}, tr: [], objs: [], ro: !own, ver: own ? 0 : e.ver, uid: own ? rnd16() : "", sig: "" };
    var okO = [];
    e.objs.forEach(function (o, i) {   // v211: null = an object type this app does not know (kept as a gap so the tag indexes still match)
      if (!o) return;
      var id = App.nextObjectId++; oid[i] = id;
      okO.push({ id: id, type: o.type, points: o.points.map(function (p) { return o.type === "hline" ? { price: p.price } : { time: T(p.time), price: p.price }; }),
                 style: o.style, name: o.name, lineText: o.lineText, autoFit: o.autoFit, locked: !own });
    });
    j.objs = P.deserializeList(okO);
    ptk = modelToPts(e.pts, T, j);
    e.tr.forEach(function (t, i) {
      trk[i] = "i" + i;
      j.tr.push({ id: "i" + i, time_open: T(t.o), time_close: t.x ? T(t.x) : 0, price_open: t.po, price_close: t.px, net: t.r, type: t.y, open: !t.x });
    });
    j.html = modelToHtml(e.text, e.ln || [], ptk, oid, trk);
    return j;
  }
  function impJ(key) {
    var j = impRT[key]; if (j) return j;
    var e = entByKey(key); if (!e) return null;
    j = buildRT(e, false); if (j) impRT[key] = j;
    return j;
  }
  function findJ(id) {
    if (typeof id === "string") return impJ(id);
    for (var i = 0; i < journals.length; i++) if (journals[i].id === id) return journals[i];
    return null;
  }
  // The journal lines on the chart: own list -> own lines; Imported list -> only visible authors' journals of THIS chart symbol.
  function lineList() {
    if (sect === "own") return journals;
    if (!SH.list.length || !tzOk()) return [];
    var sy = symbolNow().toLowerCase(), key = who + "|" + sy;
    if (lineC && lineC.key === key && lineC.v === impVer) return lineC.list;   // v210: light {id, ts, ro} lines, no full journal is built for them
    var out = [], T = App.Tz.utcToBroker;
    SH.list.forEach(function (e) { if (e.author === who && symOf(e) === sy) out.push({ id: impKey(e), ts: T(e.ts), ro: true }); });
    lineC = { key: key, v: impVer, list: out };
    return out;
  }
  ["App:tzState", "App:timeOffsetChanged"].forEach(function (n) {
    document.addEventListener(n, function () {   // the clock rule / Local Timezone changed -> imported journals are rebuilt on the new clock
      impRT = {}; impVer++;
      if (!App.journalMode) return;
      if (typeof curId === "string") select(tzOk() ? curId : null, false); else { renderTree(); render(); }
    });
  });

  // ---- tree: Imported / <author> / <symbol> / <time> ---------------------------------------------------------------------
  function impTreeHtml() {
    var h = "", okTz = tzOk(), a = SH.authors[who], sy = {}, sk = [];
    if (!a) return h;
    SH.list.forEach(function (e) { if (e.author !== who) return; var k = e.sym.toLowerCase(); if (!sy[k]) { sy[k] = []; sk.push(k); } sy[k].push(e); });
    sk.sort();
    var okK = {}, defK = null;   // v141: folders matching the chart symbol go first; only one folder is open
    sk.forEach(function (k) { sy[k].sort(function (x, y) { return y.ts - x.ts; }); okK[k] = symMatch(sy[k][0]); if (okK[k] && defK === null) defK = k; });
    sk = sk.filter(function (k) { return okK[k]; }).concat(sk.filter(function (k) { return !okK[k]; }));
    sk.forEach(function (k) {
      var list = sy[k], ok = okK[k], so = openKey === null ? k === defK : openKey === "s:" + who + "|" + k;
      h += '<div class="jn-row jn-fold jn-sym' + (so ? " openf" : "") + (ok ? "" : " dim") + '" data-s="' + who + "|" + esc(k) + '" title="Double-click to set which of your symbols this is (original: ' + esc(list[0].sym) + ')">' + SYM_CR +
        '<span class="jn-name">' + esc(symOf(list[0]) === k ? list[0].sym : (a.map[k] || list[0].sym)) + "</span></div>";
      if (so) list.forEach(function (e) {
        var key = impKey(e);
        h += '<div class="jn-row jn-in jn-tm' + (key === armedId ? " armed" : "") + (key === curId ? " jn-act" : "") + (key === backId ? " jn-back" : "") + (isUnread(e) ? " jn-unread" : "") + (ok && okTz ? "" : " dim") + '" data-i="' + esc(key) + '"><span class="jn-name">' + (okTz ? fmtU(e.ts) : "\u2014") + "</span>" + delBtns() + "</div>";
      });
    });
    return h;
  }
  function impRowClick(row, wasOpen) {
    var a = row.getAttribute("data-a"), s2 = row.getAttribute("data-s"), key = row.getAttribute("data-i");
    if (s2) { sect = "imp"; openKey = wasOpen ? "" : "s:" + s2; renderTree(); render(); return true; }
    if (key) {
      var e = entByKey(key); if (!e) return true;
      if (!tzOk()) { setHint(MSG_TZ); return true; }
      if (!symMatch(e)) { setHint("This journal is for \u201c" + e.sym + "\u201d, not the chart symbol. Double-click its symbol row to set which of your symbols it is."); return true; }
      select(key, true); return true;
    }
    return false;
  }
  function inlineEdit(el, val, commit) {
    if (!el || el.querySelector("input")) return;
    var i = document.createElement("input"); i.className = "jn-edt"; i.value = val; el.textContent = ""; el.appendChild(i); i.focus(); i.select();
    var done = false;
    function fin(ok) { if (done) return; done = true; var v = i.value.trim(); i.remove(); if (ok) commit(v); renderTree(); render(); }
    i.onkeydown = function (ev) { ev.stopPropagation(); if (ev.key === "Enter") fin(true); else if (ev.key === "Escape") fin(false); };
    i.onblur = function () { fin(true); };
    i.onclick = function (ev) { ev.stopPropagation(); };
  }
  function impRowDbl(ev) {   // returns true when the double-click belonged to an imported author / symbol row
    var a = ev.target.closest(".jn-row[data-a]"), s2 = ev.target.closest(".jn-row[data-s]");
    if (ev.target.closest(".jn-rb,.jn-cf")) return !!(a || s2);
    return impEditRow(a || s2);
  }
  function impEditRow(row) {   // inline rename of an imported author / symbol mapping; row = the .jn-row element
    var a = row && row.hasAttribute("data-a") ? row : null, s2 = row && row.hasAttribute("data-s") ? row : null;
    if (a) {
      var aid = a.getAttribute("data-a"), rec = SH.authors[aid]; if (!rec) return true;
      inlineEdit(a.querySelector(".jn-name"), rec.name, function (v) { rec.name = v.replace(/[\u0000-\u001f<>]/g, "").slice(0, 40); saveImp(); });
      return true;
    }
    if (s2) {
      var ds = s2.getAttribute("data-s"), ix = ds.indexOf("|"), p = [ds.slice(0, ix), ds.slice(ix + 1)], rec2 = SH.authors[p[0]], k = p[1];   // v208: a symbol may contain "|"
      if (!rec2) return true;
      inlineEdit(s2.querySelector(".jn-name"), rec2.map[k] || k, function (v) {
        if (!v || v.toLowerCase() === k) delete rec2.map[k]; else if (RE_SYM.test(v)) rec2.map[k] = v;   // original name -> your own symbol name
        saveImp();
      });
      return true;
    }
    return false;
  }
  function toggleHide(aid) { var a = SH.authors[aid]; if (!a) return; a.hide = !a.hide; saveImp(); renderTree(); render(); }
  function delImported(key) {
    if (key.indexOf("a:") === 0) {
      var aid = key.slice(2);
      SH.list = SH.list.filter(function (e) { return e.author !== aid; }); delete SH.authors[aid];
      Object.keys(impRT).forEach(function (k) { if (k.indexOf("i:" + aid + ":") === 0) delete impRT[k]; });   // v210: only this author's rebuilt copies go
      Object.keys(SH.read).forEach(function (k) { if (k.indexOf("i:" + aid + ":") === 0) delete SH.read[k]; }); markReadSave();
    } else {
      var i = SH.list.findIndex(function (e) { return impKey(e) === key; }); if (i >= 0) SH.list.splice(i, 1);
      delete SH.read[key]; markReadSave(); delete impRT[key];
    }
    saveImp(true);
    if (typeof curId === "string" && !entByKey(curId)) select(null, false); else if (typeof curId === "string") select(curId, false); else renderTree();
    render();
  }

  // ---- Export ----------------------------------------------------------------------------------------------------------
  var STY = ["b", "u", "s"], RE_STY = /^(b|u|s|[ch]-(gray|red|orange|yellow|green|blue|purple))$/;   // v175: styles a text run can carry
  function textToModel(j, ptIx, objIx, trIx) {   // v211: journal HTML -> { text, ln }
    var d = new DOMParser().parseFromString("<body>" + (j.html || "") + "</body>", "text/html").body, ln = [];
    var text = toSegs(d, ptIx, objIx, trIx);
    d.querySelectorAll(":scope > div").forEach(function (e, i) {   // v176: line attributes
      var h = +e.getAttribute("data-h") || 0, en = +e.getAttribute("data-end") || 0, g = function (k) { return e.getAttribute("data-" + k); };
      var x = (g("l") || "") + (g("q") ? "q" : "") + (g("fa") ? "f" : "") + (g("hr") ? "d" : "") + (g("done") ? "k" : "") + (g("was") ? "w" + g("was") : "");
      if (x) ln.push([i, h, en, x]); else if (h || en) ln.push([i, h, en]);
    });
    return { text: text, ln: ln };
  }
  function modelToHtml(text, lnA, ptk, oid, trk) {   // v211: { text, ln } -> journal HTML (ptk / oid / trk = tag key of the Point / object / trade with that index)
    var ls = [""];   // v175: one line per "\n" of the text
    text.forEach(function (sg) {
      if (Array.isArray(sg) && sg[0] === "f") { String(sg[2]).split("\n").forEach(function (s, i) { if (i) ls.push(""); if (s) ls[ls.length - 1] += '<span class="sc ' + esc(sg[1]) + '">' + esc(s) + "</span>"; }); return; }
      if (typeof sg === "string") { sg.split("\n").forEach(function (s, i) { if (i) ls.push(""); ls[ls.length - 1] += esc(s); }); return; }
      if (!Array.isArray(sg)) return;
      var k = sg[0] === "p" ? ptk[sg[1]] : sg[0] === "o" ? (oid[sg[1]] !== undefined ? "O:" + oid[sg[1]] : null) : (sg[0] === "e" || sg[0] === "x") && trk[sg[1]] !== undefined ? (sg[0] === "e" ? "TR:" : "TX:") + trk[sg[1]] : null;
      if (k) ls[ls.length - 1] += tagH(k);
    });
    var at = [];   // v176: line attributes
    lnA.forEach(function (a) { while (ls.length <= a[0] && ls.length < 4000) ls.push(""); at[a[0]] = (a[1] ? ' data-h="' + a[1] + '"' : "") + (a[2] ? ' data-end="' + a[2] + '"' : "");
      var cd = String(a[3] || ""), w2 = /w([12])/.exec(cd), rs = cd.replace(/w\d?/, ""), lt = /[bnxc]/.exec(rs), m = [0, lt ? lt[0] : "", rs.indexOf("q") >= 0 ? "q" : "", rs.indexOf("f") >= 0 ? "f" : "", rs.indexOf("d") >= 0 ? "d" : "", rs.indexOf("k") >= 0 ? "k" : "", w2 ? w2[1] : ""]; at[a[0]] +=   // v244: unknown letters are skipped
      (m[1] ? ' data-l="' + m[1] + '"' : "") + (m[2] ? ' data-q="1"' : "") + (m[3] ? ' data-fa="1"' : "") + (m[4] ? ' data-hr="1"' : "") + (m[5] ? ' data-done="1"' : "") + (m[6] ? ' data-was="' + m[6] + '"' : ""); });
    return ls.length === 1 && !ls[0] && !at.length ? "" : ls.map(function (l, i) { return "<div" + (at[i] || "") + ">" + (l || "<br>") + "</div>"; }).join("");
  }
  function ptsToModel(j, T, own) {   // v211: the Points of a journal -> [{ t, p, n, c?, a?, tf? }] (tf = the own timeframe visibility; never exported)
    return j.pts.map(function (k) {
      var q = k.split(":"), pc = j.pc && j.pc[q[4] || "0"], r = { t: T(+q[1]), p: +q[2], n: Math.max(0, Math.min(9999, Math.floor(+q[3]) || 0)) };
      if (pc && colorOr(pc.c, null)) { r.c = pc.c; r.a = Number.isFinite(+pc.a) ? +pc.a : 100; }
      if (own && pc && pc.tf) r.tf = pc.tf;
      return r;
    });
  }
  function modelToPts(arr, T, j) {   // v211: Points -> keys (also filled into j.pts / j.pc); returns the key of every index
    var ks = [];
    arr.forEach(function (p, i) {
      var sq = App.nextObjectId++, k = mkKey(T(p.t), p.p, p.n, sq);
      j.pts.push(k); ks[i] = k;
      if (p.c || p.tf) j.pc[sq] = Object.assign({ c: p.c || PT_BLUE, a: p.c ? p.a : 100 }, p.tf ? { tf: p.tf } : {});
    });
    return ks;
  }
  function toSegs(d, ptIx, objIx, trIx) {   // the text of a journal (parsed body) -> plain strings + [kind, index] tag references
    var out = [], last = "";
    function add(t) { if (t) { last = t.slice(-1); if (typeof out[out.length - 1] === "string") out[out.length - 1] += t; else out.push(t); } }
    function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) add(c.data.replace(/[\u200b\r]/g, "").replace(/\u00a0/g, " "));
        else if (c.nodeType === 1) {
          if (c.classList.contains("jtg")) {
            var k = c.getAttribute("data-n") || "", ix;
            if (k.indexOf("XY:") === 0) { ix = ptIx[k]; if (ix !== undefined) out.push(["p", ix]); }
            else if (k.indexOf("O:") === 0) { ix = objIx[k.slice(2)]; if (ix !== undefined) out.push(["o", ix]); }
            else if (k.indexOf("TR:") === 0 || k.indexOf("TX:") === 0) { ix = trIx[k.slice(3)]; if (ix !== undefined) out.push([k.charAt(1) === "R" ? "e" : "x", ix]); }
            last = "";
          } else if (c.classList.contains("sc")) {   // v175: styled text -> ["f", "b u c-red", text]
            var cl = STY.filter(function (k) { return c.classList.contains(k); }).concat(Array.prototype.filter.call(c.classList, function (k) { return /^[ch]-/.test(k) && RE_STY.test(k); }).sort()).join(" ");
            var tx = c.textContent.replace(/[\u200b\r]/g, "").replace(/\u00a0/g, " ");
            if (tx) { if (cl) { out.push(["f", cl, tx]); last = tx.slice(-1); } else add(tx); }
          } else if (c.nodeName === "BR") add("\n");
          else if (/^(DIV|P)$/.test(c.nodeName)) { if (out.length && last !== "\n") add("\n"); walk(c); if (last !== "\n") add("\n"); }
          else walk(c);
        }
      }
    }
    walk(d);
    while (out.length && typeof out[out.length - 1] === "string" && /\n$/.test(out[out.length - 1])) { out[out.length - 1] = out[out.length - 1].replace(/\n+$/, ""); if (!out[out.length - 1]) out.pop(); }
    return out;
  }
  function colorOr(c, fb) { return typeof c === "string" && RE_COL.test(c) ? c : fb; }
  function normStyle(st) {   // an object's style -> exactly the fields the file format carries (valid values only)
    st = st || {};
    var ls = function (v) { return ["solid", "dashed", "dotted"].indexOf(v) >= 0 ? v : "solid"; };
    var nm = function (v, lo, hi, d) { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
    var r = { borderColor: colorOr(st.borderColor, "#c9a227"), borderWidth: nm(st.borderWidth, 0, 30, 2), borderStyle: ls(st.borderStyle), borderOpacity: nm(st.borderOpacity, 0, 100, 100),
              fillColor: colorOr(st.fillColor, "#c9a227"), fillOpacity: nm(st.fillOpacity, 0, 100, 0) };
    if (st.middleLine) r.middleLine = { enabled: !!st.middleLine.enabled, style: ls(st.middleLine.style), color: colorOr(st.middleLine.color, "#c9a227"), width: nm(st.middleLine.width, 0, 30, 1), opacity: nm(st.middleLine.opacity, 0, 100, 100) };
    if (Array.isArray(st.levels)) {
      r.levels = st.levels.slice(0, 40).map(function (l, i) { return { id: i, level: nm(l && l.level, -1e6, 1e6, 0), description: String(l && l.description != null ? l.description : "").slice(0, 60) }; });
      r.showDescription = !!st.showDescription;
    }
    return r;
  }
  function buildBody(j) {   // own journal -> file content (UTC); money amounts are NOT exported (only win / loss), nor trade tickets
    var T = App.Tz.brokerToUtc, P = App.DrawingPersistence, ptIx = {}, objIx = {}, trIx = {};
    var objs = JSON.parse(JSON.stringify(P.serializeList(j.objs))).map(function (o, i) {
      objIx[j.objs[i].id] = i;
      var r = { type: o.type, points: o.points.map(function (p) { return o.type === "hline" ? { price: p.price } : { time: T(p.time), price: p.price }; }), style: normStyle(o.style), name: String(o.name || "").slice(0, 40) };
      var lt = o.lineText;
      if (lt && typeof lt === "object" && String(lt.text || "") && (o.type === "trend" || o.type === "hline" || o.type === "vline" || o.type === "rect")) {
        r.lineText = { text: String(lt.text).slice(0, 300), size: Math.max(8, Math.min(64, Math.round(+lt.size) || 14)),
                       place: ["above", "below", "center"].indexOf(lt.place) >= 0 ? lt.place : "center", align: ["start", "end", "center"].indexOf(lt.align) >= 0 ? lt.align : "center" };
      }
      if (o.autoFit && o.type === "rect") r.autoFit = true;
      return r;
    });
    j.pts.forEach(function (k, i) { ptIx[k] = i; });
    var pts = ptsToModel(j, T, false);
    var tr = j.tr.map(function (t, i) {
      trIx[t.id] = i;
      return { y: t.type === 0 ? 0 : 1, o: T(t.time_open), x: t.open ? 0 : T(t.time_close), po: t.price_open, px: t.open ? 0 : t.price_close, r: t.open ? 0 : (t.net > 0 ? 1 : t.net < 0 ? -1 : 0) };
    });
    var tm = textToModel(j, ptIx, objIx, trIx);   // v211
    var body = { author: SH.author, uid: j.uid, ver: 1, exp: Math.floor(Date.now() / 1000), sym: symbolNow(), ts: T(j.ts), text: tm.text, pts: pts, tr: tr, objs: objs };
    if (tm.ln.length) body.ln = tm.ln;
    return body;
  }
  function shareJournal(id) {
    if (!tzOk()) { setHint(MSG_TZ); return; }
    var j = findJ(id); if (!j || j.ro) return;
    shareLoad(function () {
      var api = window.pywebview && window.pywebview.api;
      if (!SH.author || !api || !api.export_journal_file) { setHint("Sharing is not available right now."); return; }
      if (j.id === curId) syncHtml();
      if (!RE_UID.test(j.uid || "")) j.uid = rnd16();   // the journal's permanent share id (never changes when it is edited or moved)
      var b;
      try { b = vBody(buildBody(j)); } catch (e) { b = null; }
      if (!b) { setHint("This journal can\u2019t be exported (unsupported content)."); return; }
      var sig = contentSig(b);
      var nv = !j.ver ? 1 : sig !== j.sig ? j.ver + 1 : j.ver;   // content (or its time) changed since the last export -> next version (v210: stored only after a successful export)
      b.ver = nv;
      var file = JSON.stringify(Object.assign({ format: "MTJournal", fmt: b.ln ? 3 : b.text.some(function (x) { return Array.isArray(x) && x[0] === "f"; }) ? 2 : 1, sum: hash(JSON.stringify(b)) }, b));
      var nm = "journal_" + SH.author + "_" + b.sym + "_" + fmt(j.ts).replace(/[-: ]/g, function (c) { return c === " " ? "-" : ""; }) + "_v" + nv + ".json";
      api.export_journal_file(file, nm).then(function (r) { if (r && r.ok) { j.ver = nv; j.sig = sig; scheduleSave(); } setHint(r && r.ok ? "Exported (v" + nv + ") - the file is selected in File Explorer, ready to send." : "Export failed."); })
        .catch(function () { setHint("Export failed."); });
    });
  }

  // ---- Import ----------------------------------------------------------------------------------------------------------
  function parseFile(t) {
    if (typeof t !== "string" || t.length > FILE_MAX) return { err: "Too large to be a journal file." };
    t = t.replace(/^\uFEFF/, "");
    if (/"__proto__"|"constructor"|"prototype"/.test(t)) return { err: "Not a valid journal file." };
    var raw; try { raw = JSON.parse(t); } catch (e) { return { err: "Not a valid journal file." }; }
    if (!isO(raw) || raw.format !== "MTJournal" || [1, 2, 3].indexOf(raw.fmt) < 0) return { err: "Not a journal file (or a newer format)." };
    var b = vBody(raw);
    if (!b) return { err: "The journal file breaks the expected structure - not imported." };
    var core = {}; Object.keys(raw).forEach(function (k) { if (k !== "format" && k !== "fmt" && k !== "sum") core[k] = raw[k]; });   // v211: the checksum covers the whole file (also fields this app ignores)
    if (typeof raw.sum !== "string" || hash(JSON.stringify(core)) !== raw.sum) return { err: "The journal file is damaged - not imported." };
    return { b: b };
  }
  function commitEntry(b, ix, msg) {
    if (!SH.authors[b.author]) SH.authors[b.author] = { name: "", hide: false, map: {} };
    if (ix >= 0) SH.list[ix] = b; else SH.list.push(b);
    delete impRT[impKey(b)];
    sect = "imp"; who = b.author; openKey = "s:" + b.author + "|" + b.sym.toLowerCase();
    saveImp(true);
    if (curId === impKey(b)) select(curId, false); else { renderTree(); render(); }
    setHint(msg);
  }
  function stat(k) { if (impStat) impStat[k] = (impStat[k] || 0) + 1; }   // v210: counters for the multi-file summary
  function applyImport(b) {   // v210: returns true while it waits for the user's answer (older version)
    if (b.author === SH.author) { stat("own"); setHint("This is your own journal file - nothing to import."); return false; }
    var ix = -1; SH.list.forEach(function (e, i) { if (e.author === b.author && e.uid === b.uid) ix = i; });
    var ex = ix >= 0 ? SH.list[ix] : null;
    if (!ex) {
      if (SH.list.length >= LIST_MAX) { stat("err"); setHint("Too many imported journals (" + LIST_MAX + ") - delete some first."); return false; }
      commitEntry(b, -1, "Imported from " + authorName(b.author) + " (v" + b.ver + ")."); stat("add"); return false;
    }
    if (b.ver > ex.ver) { commitEntry(b, ix, "Updated to v" + b.ver + " (was v" + ex.ver + ")."); stat("upd"); return false; }
    if (b.ver === ex.ver) { stat("same"); setHint("Already up to date (v" + b.ver + ")."); return false; }
    pendingOld = b;   // an OLDER version: only with the user's permission
    hintEl.innerHTML = 'Older version (v' + b.ver + ', you have v' + ex.ver + '). Replace it? <button type="button" class="jn-hb" data-a="yes">Replace</button><button type="button" class="jn-hb" data-a="no">Cancel</button>';
    return true;
  }
  hintEl.addEventListener("click", function (e) {
    var b = e.target.closest(".jn-hb"); if (!b || !pendingOld) return;
    var old = pendingOld, c = pendingCont; pendingOld = null; pendingCont = null;
    if (b.getAttribute("data-a") === "yes") { var ix = -1; SH.list.forEach(function (x, i) { if (x.author === old.author && x.uid === old.uid) ix = i; }); commitEntry(old, ix, "Replaced with the older v" + old.ver + "."); stat("rep"); }
    else { stat("skip"); setHint(idleHint()); }
    if (c) c();   // v210: the rest of the files go on
  });
  // v140: "What do you call this writer?" - themed dialog (same look as the Select Date dialog). Shown only for a writer that has no saved name yet.
  var nmDlg = null, nmHideT = null;   // v141: nmHideT - the dialog stays up between consecutive writers (no white flash)
  function askWriterName(b, batch, done) {
    var aid = b.author, rec = SH.authors[aid];
    if (aid === SH.author || (rec && rec.name) || batch.asked[aid]) { done(true); return; }
    if (batch.declined[aid]) { done(false); return; }
    if (!nmDlg) {
      nmDlg = document.createElement("div"); nmDlg.className = "rbd-backdrop jn-nm-bd";
      nmDlg.innerHTML = '<div class="rbd-modal jn-nm-modal" role="dialog" aria-modal="true" aria-label="Name this writer">' +
        '<div class="rbd-header"><span>Name this writer</span><span class="rbd-close jn-nm-x">\u2715</span></div>' +
        '<div class="jn-nm-text"></div>' +
        '<div class="rbd-fields"><div class="rbd-field"><input type="text" class="jn-nm-in" maxlength="40" dir="auto" autocomplete="off" spellcheck="false" placeholder="Writer name" /></div></div>' +
        '<div class="rbd-actions"><button type="button" class="jn-nm-no">Cancel</button><button type="button" class="jn-nm-ok">Import</button></div></div>';
      document.body.appendChild(nmDlg);
    }
    var inp = nmDlg.querySelector(".jn-nm-in"), fin = false;
    nmDlg.querySelector(".jn-nm-text").innerHTML = 'This journal is from writer <b>' + esc(aid) + '</b> (' + esc(b.sym) + '). What name do you want to save this writer under? Leave it empty to keep the number.';
    inp.value = ""; clearTimeout(nmHideT); nmDlg.classList.add("open");
    function close(ok) {
      if (fin) return; fin = true;
      clearTimeout(nmHideT); nmHideT = setTimeout(function () { nmDlg.classList.remove("open"); }, 150);   // v141: hidden only if no next writer asks within 150 ms
      nmDlg.onclick = null; inp.onkeydown = null;
      if (!ok) { batch.declined[aid] = 1; setHint("Import cancelled."); done(false); return; }
      var v = inp.value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
      batch.asked[aid] = 1;
      if (v) { if (!SH.authors[aid]) SH.authors[aid] = { name: "", hide: false, map: {} }; SH.authors[aid].name = v; saveImp(); }
      done(true);
    }
    nmDlg.onclick = function (ev) {
      var t = ev.target;
      if (t.closest(".jn-nm-ok")) close(true); else if (t.closest(".jn-nm-no,.jn-nm-x") || t === nmDlg) close(false);
    };
    inp.onkeydown = function (ev) { ev.stopPropagation(); if (ev.key === "Enter") { ev.preventDefault(); close(true); } else if (ev.key === "Escape") close(false); };
    setTimeout(function () { inp.focus(); }, 0);
  }
  function importFiles(files) {
    if (!tzOk()) { setHint(MSG_TZ); return; }
    var list = Array.prototype.slice.call(files || [], 0, 20);
    if (!list.length) return;
    pendingOld = null; pendingCont = null;   // v210: an unanswered older-version question never blocks a new import
    var ig = gen;   // v241
    shareLoad(function () {
      if (ig !== gen) return;
      if (!SH.author) { setHint("Importing is not available right now."); return; }
      var batch = { asked: {}, declined: {} }, st = impStat = {};
      function fin() {   // v210: several files -> one summary line
        if (impStat === st) impStat = null;
        if (list.length < 2) return;
        var nm = { add: "imported", upd: "updated", rep: "replaced", same: "already up to date", skip: "skipped", own: "your own", err: "rejected" }, p = [];
        Object.keys(nm).forEach(function (k) { if (st[k]) p.push(st[k] + " " + nm[k]); });
        if (p.length) setHint(list.length + " files: " + p.join(", ") + ".");
      }
      (function next(i) {
        if (ig !== gen) return;   // v241: Journal Mode was closed
        if (i >= list.length) { fin(); return; }
        var f = list[i];
        if (f.size > FILE_MAX) { stat("err"); setHint("\u201c" + f.name + "\u201d is too large to be a journal file."); next(i + 1); return; }
        f.text().then(function (t) {
          if (ig !== gen) return;
          var r = parseFile(t);
          if (r.err) { stat("err"); setHint(r.err); next(i + 1); return; }
          askWriterName(r.b, batch, function (ok) {   // v140: first import from a writer -> ask what to call them
            if (ig !== gen) return;
            if (ok && applyImport(r.b)) pendingCont = function () { next(i + 1); }; else next(i + 1);
          });
        }).catch(function () { stat("err"); setHint("Could not read the file."); next(i + 1); });
      })(0);
    });
  }
  impBtn.addEventListener("click", function () {
    if (!tzOk()) { setHint(MSG_TZ); return; }
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json"; inp.multiple = true;
    inp.onchange = function () { importFiles(inp.files); };
    inp.click();
  });
  function hasFiles(e) { return !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0); }
  panel.addEventListener("dragover", function (e) { if (hasFiles(e)) { e.preventDefault(); panel.classList.add("jn-drop"); } });
  panel.addEventListener("dragleave", function (e) { if (!panel.contains(e.relatedTarget)) panel.classList.remove("jn-drop"); });
  panel.addEventListener("drop", function (e) { if (!hasFiles(e)) return; e.preventDefault(); panel.classList.remove("jn-drop"); importFiles(e.dataTransfer.files); });
  // "Save as mine": an editable copy of the imported journal goes into the user's own journals (the imported one stays read-only)
  adoptBtn.addEventListener("click", function () {
    var j = cur(); if (!j || !j.ro) return;
    var e = entByKey(j.id), nj = e ? buildRT(e, true) : null; if (!nj) return;
    journals.push(nj); openKey = null; select(nj.id, false); scheduleSave();
    setHint("Saved to your journals - this copy is editable; the imported one stays read-only.");
  });

  // ---------------------------------------------------------------- painting (called by the drawing engine)
  function paintBelow(s, ctx, w, h) {
    var C = s.C;
    if (tradeOn) { var rr = viewRange(s); if (rr && !replayTrades()) ensureTrades(rr); }   // v138: trades load for the visible range; dots are drawn in paintAbove
    var gold = selColor(), panelBg = css("--panel", "#111");
    if (jv && jv.s === s) {   // v138: placement preview line (follows the mouse, snapped to the candle)
      var vx = snapX(s, jv.ts), vg = vx !== null && App.VGap ? App.VGap(s, vx) : null;
      if (vx !== null && vx >= 0 && vx <= w) {
        ctx.save(); ctx.strokeStyle = gold; ctx.globalAlpha = 0.95; ctx.lineWidth = 1.6; ctx.beginPath();
        if (vg) { if (vg.a > 0) { ctx.moveTo(vx, 0); ctx.lineTo(vx, Math.min(h, vg.a)); } if (vg.b < h) { ctx.moveTo(vx, Math.max(0, vg.b)); ctx.lineTo(vx, h); } }
        else { ctx.moveTo(vx, 0); ctx.lineTo(vx, h); }
        ctx.stroke(); ctx.fillStyle = gold; ctx.beginPath(); ctx.arc(vx, 12, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }
    (linesHidden ? [] : lineList()).forEach(function (j) {   // v140: own or imported lines (see lineList); v266: can be hidden
      var x = snapX(s, j.ts); if (x === null || x < -2 || x > w + 2) return;
      var on = j.id === curId, hv = j.id === hoverJ || (drag && drag.j === j), g = App.VGap ? App.VGap(s, x) : null;
      ctx.save(); ctx.strokeStyle = gold; ctx.globalAlpha = on ? 0.95 : (hv ? 0.85 : 0.42); ctx.lineWidth = on || hv ? 1.6 : 1;
      if (!on) ctx.setLineDash([4, 4]);
      ctx.beginPath();   // v138: 15px gap above High / below Low of the candle, like the Vertical Line
      if (g) { if (g.a > 0) { ctx.moveTo(x, 0); ctx.lineTo(x, Math.min(h, g.a)); } if (g.b < h) { ctx.moveTo(x, Math.max(0, g.b)); ctx.lineTo(x, h); } }
      else { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1; ctx.fillStyle = on ? gold : panelBg; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, 12, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    });
  }
  function xyOf(key) { var f = key.split(":"); return { ts: +f[1], price: +f[2] }; }
  // v138 Updates 2/3: Point = blue cross lines (vertical with the 15px gap, horizontal broken around the ring) + empty ring.
  function drawPoint(s, ctx, ts, price, w, h, ringOnly, key, blinkRing) {
    var C = s.C, x = snapX(s, ts), y = C.priceToY(price), R = 6;
    if (x === null || y === null || y === undefined || !isFinite(y)) return;
    ctx.save(); ctx.strokeStyle = key === "PV" ? colOf(lastPc) : key ? ptCol(key) : PT_BLUE;   // v138: per-Point colour
    if (!ringOnly) {
      var g = App.VGap ? App.VGap(s, x) : null;
      ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(x - R, y); ctx.moveTo(x + R, y); ctx.lineTo(w, y);
      if (g) { if (g.a > 0) { ctx.moveTo(x, 0); ctx.lineTo(x, Math.min(h, g.a)); } if (g.b < h) { ctx.moveTo(x, Math.max(0, g.b)); ctx.lineTo(x, h); } }
      else { ctx.moveTo(x, 0); ctx.lineTo(x, y - R); ctx.moveTo(x, y + R); ctx.lineTo(x, h); }
      ctx.stroke();
    }
    ctx.globalAlpha = ((ringOnly && !blinkRing) || key === "PV") ? 1 : blink(); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  function paintAbove(s, ctx, w, h) {
    syncTagHl();   // v214: chart selection -> matching tags
    var el = entries();   // v138: entry dots - solid, green / red by the trade's net result (same as the Trade panel hover)
    if (el.length) {
      var up = css("--up", "#3fb68b"), dn = css("--down", "#e5484d");
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      el.forEach(function (t) {
        var q = trXY(s, t); if (q && q.x >= -6 && q.x <= w + 6 && flashKey !== "TR:" + t.id) {
          ctx.fillStyle = t.open ? PT_BLUE : t.net >= 0 ? up : dn; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fill(); ctx.stroke();   // open trade: blue, no result yet; v138: white ring
        }
        if (t.open || !txSet[t.id] || flashKey === "TX:" + t.id) return;
        q = trXY(s, t, true); if (!q || q.x < -6 || q.x > w + 6) return;   // tagged close point: ring with white fill
        ctx.fillStyle = "#ffffff"; ctx.strokeStyle = t.net >= 0 ? up : dn; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fill(); ctx.stroke();
      });
      if (flashKey && isTR(flashKey)) {   // hovered entry / close point blinks; the trade range (TradeHover) stays steady
        var ft = trFind(flashKey.slice(3)), fx = isTX(flashKey);
        var fq = ft && !(fx && ft.open) ? trXY(s, ft, fx) : null;
        if (fq && fq.x >= -8 && fq.x <= w + 8) {
          var fc = ft.open ? PT_BLUE : ft.net >= 0 ? up : dn;
          ctx.globalAlpha = blink(); ctx.fillStyle = fx ? "#ffffff" : fc; ctx.strokeStyle = fx ? fc : "#ffffff"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(fq.x, fq.y, 5, 0, 7); ctx.fill(); ctx.stroke();   // v138: entry keeps its white ring
        }
      }
      ctx.restore();
    }
    if (pv) drawPoint(s, ctx, pv.ts, pv.price, w, h, false, "PV");   // v138: preview shown on every panel;   // v138 Update 2: full lines like a dragged Point
    for (var i = 0; i < ptKeys.length; i++) {   // v138 Update 2: Points stay as their ring only
      if (ptKeys[i] === flashKey || !ptShown(ptKeys[i], s.getTf())) continue;   // v182
      var q = xyOf(ptKeys[i]); drawPoint(s, ctx, q.ts, q.price, w, h, true, ptKeys[i], !!selPts[ptKeys[i]]);   // v138: selected = ring only, blinking
    }
    if (!flashKey || !isXY(flashKey)) return;
    var p = xyOf(flashKey); drawPoint(s, ctx, p.ts, p.price, w, h, false, flashKey);
  }
  // v138 Update 6: same pill as the Vertical Line time label (App.AxisLabel from drawing-engine.js); Point price uses the same font/height.
  function paintAxis(s, ctx, plot, cssW, cssH) {
    var AL = App.AxisLabel, j = cur(), th = cssH - plot.h;
    if (!AL) return;
    if (j) {
      var x = snapX(s, j.ts);
      if (x !== null && x >= 0 && x <= plot.w) AL.time(ctx, selColor(), x, plot.h, th, cssW, j.ts);
    }
    if (jv && jv.s === s) { var jx = snapX(s, jv.ts); if (jx !== null && jx >= 0 && jx <= plot.w) AL.time(ctx, selColor(), jx, plot.h, th, cssW, jv.ts); }
    if (flashKey && isXY(flashKey)) {   // v138 Update 1: the mouse crosshair (and its labels) is hidden -> the Point shows its own axis labels
      var q = xyOf(flashKey), px = snapX(s, q.ts), hc = ptHex(flashKey);
      if (px !== null && px >= 0 && px <= plot.w) AL.time(ctx, hc, px, plot.h, th, cssW, q.ts);
      ptLine(s, q.price, hc);   // v138: price label = native price line, identical to the Horizontal Line label
    } else if (pv) {   // v138 Update 2 (all panels): Point being placed shows the same axis labels
      var pc = lastPc ? lastPc.c : PT_BLUE, vx2 = snapX(s, pv.ts);
      if (vx2 !== null && vx2 >= 0 && vx2 <= plot.w) AL.time(ctx, pc, vx2, plot.h, th, cssW, pv.ts);
      ptLine(s, pv.price, pc);
    } else ptLine(s, null);
  }
  // v138: hovered Point's price label uses the same native price-line label as a selected Horizontal Line (one line per surface).
  function ptLine(s, price, color) {
    var ln = s._ptLine;
    if (price === null || price === undefined || !s.series) { if (ln) { try { s.series.removePriceLine(ln.l); } catch (e) { /* gone */ } s._ptLine = null; } return; }
    if (!ln) { s._ptLine = { p: price, c: color, l: s.series.createPriceLine({ price: price, color: color, lineWidth: 1, lineStyle: 0, lineVisible: false, axisLabelVisible: true, axisLabelColor: color, title: "" }) }; }
    else if (ln.p !== price || ln.c !== color) { ln.l.applyOptions({ price: price, color: color, axisLabelColor: color }); ln.p = price; ln.c = color; }
  }
  function ptLinesClear() { App.DrawingEngine.getSurfaces().forEach(function (s) { ptLine(s, null); }); }

  // v138: per-Point style (colour + opacity) stored in j.pc by creation seq; right-click a Point opens its small style panel.
  function seqOf(k) { return k.split(":")[4] || "0"; }
  function ptHex(k) { var j = cur(), e = j && j.pc && j.pc[seqOf(k)]; return e ? e.c : PT_BLUE; }
  // v138: last picked colour is remembered (localStorage) and used by new Points + their preview
  var lastPc = null; try { lastPc = JSON.parse(localStorage.getItem("jpt-last")); if (!lastPc || !/^#[0-9a-f]{6}$/i.test(lastPc.c)) lastPc = null; } catch (e) { lastPc = null; }
  function newCol(k) { var j = cur(); if (j && lastPc) (j.pc || (j.pc = {}))[seqOf(k)] = { c: lastPc.c, a: lastPc.a }; }
  function ptCol(k) { var j = cur(); return colOf(j && j.pc && j.pc[seqOf(k)]); }
  function colOf(e) {
    if (!e) return PT_BLUE;
    if (e.a >= 100) return e.c;
    var n = parseInt(e.c.slice(1), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + e.a / 100 + ")";
  }
  // v182: a Point opens the common object panel (name, colour, delete + Timeframes tab); settings live in j.pc[seq]
  function ptShown(k, tf) { var j = cur(), e = j && j.pc && j.pc[seqOf(k)]; return !e || !e.tf || e.tf[App.VirtualTf && App.VirtualTf.isRange(tf) ? 10000000 : tf] !== false; }  // v249: Range shares one key
  function pmOpen(k, x, y, s) {
    var j = cur(), sq = seqOf(k), e = j.pc && j.pc[sq];
    function ent() { var pc = j.pc || (j.pc = {}); return pc[sq] || (pc[sq] = { c: PT_BLUE, a: 100 }); }
    App.DrawingContextMenu.open({ type: "point", name: xyText(k), points: [], timeframes: e && e.tf ? Object.assign({}, e.tf) : undefined,
      style: { borderColor: e ? e.c : PT_BLUE, borderOpacity: e ? e.a : 100 },
      ext: {
        color: function (c, a) { var p = ent(); p.c = c; p.a = a; lastPc = { c: c, a: a }; render(); },
        colorDone: function () { try { localStorage.setItem("jpt-last", JSON.stringify(lastPc)); } catch (err) { /* ignore */ } scheduleSave(); },
        save: function (o) { ent().tf = Object.assign({}, o.timeframes); render(); scheduleSave(); },
        remove: function () {   // the key can change (renumber / drag) while the panel is open; the seq stays
          for (var i = 0; i < j.pts.length; i++) if (seqOf(j.pts[i]) === sq) { delPoint(j.pts[i]); return; }
        }
      } }, x, y, s);
  }

  App.Journal = {
    changed: changed, syncTools: syncTools, toolClick: toolClick, flush: flush, undoLast: undoLast,
    flashObjectId: function () { return flashKey && flashKey.indexOf("O:") === 0 ? +flashKey.slice(2) : null; },
    boxSelect: boxSelect, clearPtSel: clearPtSel, delSelPts: delSelPts,
    blink: blink, paintBelow: paintBelow, paintAbove: paintAbove, paintAxis: paintAxis,
    enter: enter, exit: exit, toggleLines: toggleLines   // v266
  };
})();
