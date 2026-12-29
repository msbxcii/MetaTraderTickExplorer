// =============================================================================
// journal-editor.js - v175: line-based text editor of the Journal text panel.
// Every line is a <div> child of #journal-text; the editing rules (Enter, Backspace, selection,
// undo / redo, paste) are handled here instead of by the browser, so the structure can never break.
// Stage 1: line model + undo / redo + uniform selection tint + personal text size (Ctrl + wheel).
// Stage 2: inline styles - Bold, Underline, StrikeThrough, Text color, Highlight (style bar, shortcuts, ** ~~ __ == typing).
// journal.js owns tags / saving / export and talks to this file through App.JournalEditor.
// =============================================================================
(function () {
  "use strict";
  var App = window.App || (window.App = {});
  var $ = function (i) { return document.getElementById(i); };
  var ed = $("journal-text"), scroller = $("journal-scroll"), panel = $("journal-panel"), area = $("journal-ed");
  if (!ed || !scroller || !panel) return;
  var sel = window.getSelection();
  var H = { hint: function () {}, restored: function () {}, pasted: function () {} };   // hooks set by journal.js
  var FS_DEF = 14, FS_MIN = 9, FS_MAX = 40, fs = FS_DEF, saveT = 0;   // personal text size (px)

  /* ================= model: every line is a child of the editor ================= */
  function el(tag, cls) { var n = document.createElement(tag); if (cls) n.className = cls; return n; }
  function lines() { return Array.prototype.slice.call(ed.children).filter(function (n) { return n.nodeName === "DIV"; }); }
  function lineOf(node) {
    var n = node && node.nodeType === 3 ? node.parentNode : node;
    while (n && n !== ed) { if (n.parentNode === ed) return n; n = n.parentNode; }
    return null;
  }
  /* caret offsets: a tag counts as one character */
  function lenOf(n) {
    if (n.nodeType === 3) return n.length;
    if (n.nodeType !== 1) return 0;
    if (n.classList.contains("jtg")) return 1;
    return Array.prototype.reduce.call(n.childNodes, function (a, c) { return a + lenOf(c); }, 0);
  }
  function offsetIn(line, c, o) {
    var r = document.createRange(); r.selectNodeContents(line); r.setEnd(c, o);
    var x = r.cloneContents(); return Array.prototype.reduce.call(x.childNodes, function (a, n) { return a + lenOf(n); }, 0);
  }
  function pointAt(line, off) {
    var found = null;
    (function walk(p) {
      for (var i = 0; i < p.childNodes.length && !found; i++) {
        var n = p.childNodes[i];
        if (n.nodeType === 3) { if (off <= n.length) found = [n, off]; else off -= n.length; }
        else if (n.classList.contains("jtg")) { if (off === 0) found = [p, i]; else off -= 1; }
        else if (n.nodeName !== "BR") walk(n);
      }
    })(line);
    if (found) return found;
    var end = line.childNodes.length; if (line.lastChild && line.lastChild.nodeName === "BR") end--;
    return [line, end];
  }
  function pos() {
    if (!sel.rangeCount) return null;
    var r = sel.getRangeAt(0); if (!ed.contains(r.commonAncestorContainer)) return null;
    var all = lines();
    function one(c, o, atStart) {
      var ln = lineOf(c);
      if (!ln) {   // selection point sits on the editor itself (select all, triple click)
        var kid = c.childNodes[atStart ? o : o - 1] || c.lastChild;
        var inner = all.filter(function (l) { return kid && (kid === l || kid.contains(l)); });
        ln = atStart ? inner[0] : inner[inner.length - 1];
        if (!ln) return null;
        return [all.indexOf(ln), atStart ? 0 : lenOf(ln)];
      }
      return [all.indexOf(ln), offsetIn(ln, c, o)];
    }
    var a = one(r.startContainer, r.startOffset, true), b = r.collapsed ? a : one(r.endContainer, r.endOffset, false);
    return a && b ? { a: a, b: b, c: a[0] === b[0] && a[1] === b[1] } : null;
  }
  function select(a, b) {
    var all = lines(); if (!all.length) return; b = b || a;
    function pt(x) { var l = all[Math.max(0, Math.min(all.length - 1, x[0]))]; return pointAt(l, x[1]); }
    var s = pt(a), e = pt(b), r = document.createRange(); r.setStart(s[0], s[1]); r.setEnd(e[0], e[1]);
    sel.removeAllRanges(); sel.addRange(r);
  }
  function caret(line, off) { select([lines().indexOf(line), off || 0]); }
  function caretAfter(node) {   // caret right after a node (a freshly inserted tag)
    ed.focus({ preventScroll: true });
    var r = document.createRange(); r.setStartAfter(node); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
  }
  function emit() { ed.dispatchEvent(new InputEvent("input", { bubbles: true })); }   // lets journal.js save (the engine itself ignores untrusted input events)

  /* keeps the DOM clean after any structural edit - this is what prevents broken structure */
  function normalize() {
    Array.prototype.forEach.call(ed.querySelectorAll("*"), function (n) {
      if (!n.parentNode || n.closest(".jtg") || n.classList.contains("sc") || n.nodeName === "BR" || (n.nodeName === "DIV" && n.parentNode === ed)) return;
      n.replaceWith.apply(n, Array.prototype.slice.call(n.childNodes));   // font / span / b / i ... never survive
    });
    Array.prototype.forEach.call(ed.querySelectorAll("[style]"), function (n) { if (!n.closest(".jtg")) n.removeAttribute("style"); });
    Array.prototype.slice.call(ed.childNodes).forEach(function (n) {
      if (n.nodeName === "DIV") return;
      if (n.nodeType === 3 && !n.length) return n.remove();
      var d = el("div"); ed.insertBefore(d, n); d.appendChild(n);
    });
    if (!ed.firstElementChild) ed.appendChild(el("div"));
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (t) { t.setAttribute("dir", "ltr"); });
    lines().forEach(function (l) {
      l.setAttribute("dir", "auto");
      flag(l, "contenteditable", l.dataset.hr ? "false" : "");
      var w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT), t;
      while ((t = w.nextNode())) if (t.data.indexOf("​") >= 0) t.data = t.data.replace(/​/g, "");
      Array.prototype.forEach.call(l.querySelectorAll(".sc"), function (s) {   // empty styled spans go, touching spans of the same style become one
        if (!lenOf(s)) return s.remove();
        var pv = s.previousSibling;
        if (pv && pv.nodeType === 1 && pv.className === s.className) { while (s.firstChild) pv.appendChild(s.firstChild); s.remove(); }
      });
      l.normalize();
      if (!lenOf(l)) { if (!l.querySelector(":scope > br")) l.appendChild(el("br")); }
      else if (l.lastChild.nodeName === "BR") l.lastChild.remove();
    });
  }
  function placeholder() {   // only on a completely blank page
    Array.prototype.forEach.call(ed.querySelectorAll(".ph"), function (n) { n.classList.remove("ph"); n.removeAttribute("data-ph"); if (!n.className) n.removeAttribute("class"); });
    var l = ed.firstElementChild, t = ed.getAttribute("data-ph");
    if (ed.children.length !== 1 || !l || l.className || lenOf(l) || !t) return;
    l.classList.add("ph"); l.setAttribute("data-ph", t);
  }
  function refresh() { normalize(); layout(); placeholder(); paintSoon(); }

  /* ===== v176: headings. data-h = level, data-end = leaves headings of that level or deeper, data-c = collapsed (personal view) ===== */
  function closes(n, lv) { var h = +n.dataset.h || 0, e = +n.dataset.end || 0; return !!((h && h <= lv) || (e && e <= lv)); }
  function flag(n, k, v) { if (v) { if (n.getAttribute(k) !== v) n.setAttribute(k, v); } else if (n.hasAttribute(k)) n.removeAttribute(k); }
  function layout() {   // indent / hide the lines under every "##"
    var side = "", hidden = false, num = 0, head = null, second = null;
    dirs(lines());
    lines().forEach(function (l) {
      var d = l.dataset;
      if (d.l === "n") { num++; flag(l, "data-num", (d.fa ? String(num).replace(/\d/g, function (x) { return "۰۱۲۳۴۵۶۷۸۹"[x]; }) : String(num)) + ")"); }
      else { flag(l, "data-num", ""); if (d.l !== "x" && !d.q) num = 0; }
      if (!d.q) head = null; else if (!head) head = l;
      if (head !== l) l.removeAttribute("data-qc");
      // v178: collapsed quote = first visual line in full, the second one fading
      var wraps = !!(head && head.dataset.qc) && head.scrollHeight > fs * 2.6;
      if (head === l) second = head.dataset.qc && !wraps ? l.nextElementSibling : null;
      flag(l, "data-cut", head === l && wraps ? "1" : head && l === second ? "2" : "");
      if (closes(l, 2)) { side = ""; hidden = false; }
      flag(l, "data-ind", side); flag(l, "data-hide", hidden ? "1" : head && head !== l && head.dataset.qc && l !== second ? "q" : "");
      if (l.dataset.h === "2") { side = edgesOf(l).rtl ? "r" : "l"; hidden = l.dataset.c === "1"; }
    });
  }
  function dirs(all) {   // v177: a quote block has one direction; a Shift+Enter line follows its list item
    for (var i = 0; i < all.length; i++) {
      var l = all[i];
      if (l.dataset.q) {
        var j = i, t = ""; while (all[j] && all[j].dataset.q) t += all[j++].textContent;
        var m = /[A-Za-z\u00C0-\u024F\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.exec(t), d = !m ? "auto" : m[0] > "\u058F" ? "rtl" : "ltr";
        for (; i < j; i++) flag(all[i], "dir", d);
        i--;
      } else if (l.dataset.l === "x" && i && all[i - 1].dataset.l) flag(l, "dir", edgesOf(all[i - 1]).rtl ? "rtl" : "ltr");
      else flag(l, "dir", "auto");
    }
  }
  function reveal(l) {
    if (!l || !l.dataset.hide) return;
    if (l.dataset.hide === "q") { var q = l; while (q.previousElementSibling && q.previousElementSibling.dataset.q) q = q.previousElementSibling; q.removeAttribute("data-qc"); layout(); paintSoon(); return; }
    var h = l.previousElementSibling; while (h && h.dataset.h !== "2") h = h.previousElementSibling;
    if (h) { h.removeAttribute("data-c"); layout(); paintSoon(); }
  }
  function openSection(l) { for (var n = l; n; n = n.previousElementSibling) { if (n !== l && n.dataset.h === "2") return true; if (closes(n, 2)) return false; } return false; }
  var ATTRS = ["data-h", "data-end", "data-l", "data-q", "data-hr", "data-fa", "data-was", "data-done"];   // v244: data-done = ticked checklist line
  function copyAttrs(from, to) { ATTRS.forEach(function (k) { var v = from.getAttribute(k); if (v && /^(1|2|b|n|x|c)$/.test(v)) to.setAttribute(k, v); }); }
  function setLevel(l, h) { l.removeAttribute("data-c"); l.removeAttribute("data-end"); flag(l, "data-h", h ? String(h) : ""); }
  function setType(l, t) {   // p, h1, h2, ul, ol, qt. A heading turned into list / quote is kept in data-was (shown bold)
    if (t === "p" || t[0] === "h") { ["data-l", "data-q", "data-fa", "data-was", "data-hr", "data-qc", "data-done", "data-ck"].forEach(function (k) { l.removeAttribute(k); }); return setLevel(l, t === "p" ? 0 : +t[1]); }
    if (l.dataset.h) { l.dataset.was = l.dataset.h; setLevel(l, 0); }
    if (t !== "cl") { l.removeAttribute("data-done"); l.removeAttribute("data-ck"); }   // v244
    if (t === "qt") l.dataset.q = "1"; else l.dataset.l = t === "ol" ? "n" : t === "cl" ? "c" : "b";
  }
  function isType(l, t) { var d = l.dataset; return t === "cl" ? d.l === "c" : t === "qt" ? !!d.q : t === "ul" ? d.l === "b" : t === "ol" ? d.l === "n" : (d.h ? "h" + d.h : d.l || d.q ? "" : "p") === t; }
  var BLOCK = /^(p|h1|h2|ul|ol|qt)$/;
  function block(key) {
    var p = pos(); if (!p) return;
    checkpoint();
    var ls = lines().slice(p.a[0], p.b[0] + 1), off = /^(ul|ol|qt|cl)$/.test(key) && ls.every(function (l) { return isType(l, key); });
    ls.forEach(function (l) {
      if (l.dataset.hr) return;
      if (!off) return setType(l, key);
      if (key === "qt") l.removeAttribute("data-q"); else { l.removeAttribute("data-l"); l.removeAttribute("data-fa"); l.removeAttribute("data-done"); l.removeAttribute("data-ck"); }
      if (l.dataset.was && !l.dataset.l && !l.dataset.q) { setLevel(l, +l.dataset.was); l.removeAttribute("data-was"); }
    });
    refresh(); select(p.a, p.b);
    if (!previewing) emit();
  }
  /* markers: # ## - * . 1) > ---  (typed, or pasted from outside) */
  function markOf(s) {
    if (/^---[ \u00a0]?$/.test(s)) return { n: s.length, t: "hr" };   // v192: "---" or "--- " makes a divider
    var m = /^(##?|[-*.•>]|[0-9۰-۹]+\))[ \u00a0]/.exec(s); if (!m) return null;
    var k = m[1];
    return { n: m[0].length, t: k[0] === "#" ? "h" + k.length : k === ">" ? "qt" : /\)$/.test(k) ? "ol" : "ul", fa: /[۰-۹]/.test(k) };
  }
  function mark(l, m) {
    var end = pointAt(l, m.n), r = document.createRange(); r.setStart(l, 0); r.setEnd(end[0], end[1]); r.deleteContents();
    if (m.t === "hr") { setType(l, "p"); l.dataset.hr = "1"; l.textContent = ""; return; }
    setType(l, m.t); if (m.fa) l.dataset.fa = "1";
  }
  function markTyped(ch) {
    var p = pos(); if (!p || !p.c) return false;
    var l = lines()[p.a[0]], s = textOf(l), m = markOf(s);
    if (!m || p.a[1] !== m.n || l.dataset.h || (m.t === "hr" ? ch !== "-" && ch !== " " && ch !== "\u00a0" : ch !== " " && ch !== "\u00a0")) return false;
    if (m.t !== "qt" && m.t !== "hr" && l.dataset.l) return false;
    checkpoint(); mark(l, m);
    if (m.t === "hr") { var nl = el("div"); l.after(nl); refresh(); caret(nl, 0); } else { refresh(); caret(l, 0); }
    return true;
  }
  /* "/" menu */
  var MENU = [["Trade Template", "tpl", [["Persian", "tpl-fa"], ["English", "tpl-en"]]], ["Heading 1", "h1"], ["Heading 2", "h2"], ["Bullet list", "ul"], ["Numbered list", "ol"], ["Checklist", "cl", []], ["Quote", "qt"], ["Divider", "hr"]];   // v214: first item has a submenu
  var sm = el("div"); sm.id = "jn-slash"; document.body.appendChild(sm);
  var items = [], at = 0, word = "", sub = -1;   // sub = highlighted submenu row (keyboard), -1 = closed
  function hideMenu() { sm.style.display = "none"; items = []; sub = -1; }
  function slash() {
    var p = pos(); if (!p || !p.c) return hideMenu();
    var m = /(^|\s)\/([A-Za-z0-9 ]{0,14})$/.exec(textOf(lines()[p.a[0]]).slice(0, p.a[1])); if (!m) return hideMenu();
    word = m[2]; ckMenu(); items = MENU.filter(function (x) { return x[0].toLowerCase().indexOf(word.toLowerCase()) >= 0; });
    if (!items.length) return hideMenu();
    at = 0; sub = -1; drawMenu();
    var r = sel.getRangeAt(0).getBoundingClientRect(); if (!r.height) r = lines()[p.a[0]].getBoundingClientRect();
    show(sm, r.left, r.bottom + 6, r.top - 6);
    sm.classList.toggle("fl", sm.getBoundingClientRect().right + 230 > innerWidth);   // v214: no room on the right = submenu opens on the left
  }
  function drawMenu() {
    sm.innerHTML = items.map(function (x, i) {
      var b = '<button type="button" data-n="' + i + '"' + (i === at && sub < 0 ? ' class="on"' : "") + ">" + x[0] + (x[2] ? "<i>&rsaquo;</i>" : "") + "</button>";
      if (!x[2]) return b;
      return '<div class="jn-it' + (i === at && sub >= 0 ? " open" : "") + '">' + b + '<div class="jn-sub">' + x[2].map(function (s, j) {   // v244: the Checklist submenu = "New checklist" + one row per saved preset (with a trash icon)
        var bt = '<button type="button" data-n="' + i + '" data-s="' + j + '"' + (i === at && j === sub ? ' class="on"' : "") + ' dir="auto">' + ckEsc(s[0]) + "</button>";
        if (x[1] !== "cl" || !j) return bt;
        return (j === 1 ? '<div class="jn-sep"></div>' : "") + '<div class="jn-rw">' + bt + '<u data-del="' + s[1].slice(1) + '" title="Delete preset">' + TRASH + "</u></div>";
      }).join("") + "</div></div>";
    }).join("");
  }
  /* v214: Trade Template - bold labels, a quote under both reasons; always written from the start of a line (the empty line itself, else the line below) */
  var TPL = {
    "tpl-fa": { h: "معامله # :", t: "متن", l: ["جهت :", "نتیجه :", "ریوارد :", "علت ورود :", "q", "علت استاپ :", "q"] },
    "tpl-en": { h: "Trade #:", t: "Text", l: ["Direction:", "Result:", "Reward:", "Entry Reason:", "q", "Stop Reason:", "q"] }
  };
  function trade(key, l) {
    var T = TPL[key], n = 1;
    lines().forEach(function (x) {   // the trade number continues after the highest one already written
      var m = /^(?:معامله|Trade) *([0-9۰-۹]+) *:/.exec(x.textContent);
      if (m) n = Math.max(n, +m[1].replace(/[۰-۹]/g, function (d) { return d.charCodeAt(0) - 1776; }) + 1);
    });
    function lab(s) { var d = el("div"), b = el("span", "sc b"); b.textContent = s; d.append(b, document.createTextNode(" ")); return d; }   // trailing blank: typing after the label is not bold
    var head = lab(T.h.replace("#", n)), tg = el("span", "jtg"), tn = el("span", "jtn"), tx = el("i", "jtx");
    tg.contentEditable = "false"; tg.dataset.n = "TR?"; tg.dir = "ltr"; tn.textContent = "Click Here"; tx.textContent = "×"; tg.append(tn, tx); head.append(tg);
    var rows = [head].concat(T.l.map(function (s) { if (s !== "q") return lab(s); var q = el("div"); q.dataset.q = "1"; q.textContent = T.t; return q; }));
    var first = rows[0];
    if (!lenOf(l)) {   // empty line: the template starts right here
      ["data-h", "data-c", "data-l", "data-q", "data-fa", "data-was", "data-qc", "data-hr"].forEach(function (k) { l.removeAttribute(k); });
      l.textContent = ""; while (first.firstChild) l.appendChild(first.firstChild);
      rows[0] = first = l;
    } else l.after(first);
    var last = first; rows.slice(1).concat([el("div")]).forEach(function (r) { last.after(r); last = r; });   // + an empty line to go on writing
    refresh(); caret(first, lenOf(first)); emit();
  }
  function pick(i, s) {
    var x = items[i], p = pos(); if (x && x[2] && s === undefined) return;
    hideMenu(); if (!x || !p) return;
    checkpoint();
    select([p.a[0], p.a[1] - word.length - 1], p.a); deleteSel();
    var l = lines()[p.a[0]];
    if (x[2]) return x[1] === "cl" ? checklist(x[2][s][1], l) : trade(x[2][s][1], l);
    if (x[1] !== "hr") return block(x[1]);
    var nl = el("div");
    if (lenOf(l)) { var hr = el("div"); hr.dataset.hr = "1"; l.after(hr, nl); } else { setType(l, "p"); l.dataset.hr = "1"; l.textContent = ""; l.after(nl); }
    refresh(); caret(nl, 0); emit();
  }
  sm.addEventListener("mousedown", function (e) { e.preventDefault(); var dl = e.target.closest("[data-del]"); if (dl) return ckDelete(+dl.dataset.del); var b = e.target.closest("button"); if (b) pick(+b.dataset.n, b.dataset.s === undefined ? undefined : +b.dataset.s); });
  document.addEventListener("mousedown", function (e) { if (!e.target.closest("#jn-slash")) hideMenu(); });
  ed.addEventListener("blur", hideMenu); scroller.addEventListener("scroll", hideMenu);
  ed.addEventListener("input", function (e) { if (items.length || e.data === "/") slash(); });
  /* ===== v244: Checklist. A line with data-l="c" (data-done = ticked). A saved preset keeps text only; data-ck (preset id) on the first line of a checklist links it to its preset ===== */
  var TRASH = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500"/></svg>';
  var BM = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M3.500 2.500h9v11L8 10.500 3.500 13.500z"/></svg>';
  var CK = { next: 1, items: [] };
  function ckClean(o) {
    var out = { next: 1, items: [] }, seen = {};
    if (!o || typeof o !== "object") return out;
    (Array.isArray(o.items) ? o.items : []).slice(0, 100).forEach(function (p) {
      if (!p || !Number.isInteger(p.id) || p.id < 1 || p.id > 999999999 || seen[p.id] || typeof p.n !== "string" || !Array.isArray(p.t)) return;
      var t = p.t.filter(function (s) { return typeof s === "string" && s.trim(); }).slice(0, 200).map(function (s) { return s.slice(0, 500); }), n = p.n.trim().slice(0, 60);
      if (!n || !t.length) return;
      seen[p.id] = 1; out.items.push({ id: p.id, n: n, t: t });
    });
    out.next = Math.max(out.items.reduce(function (a, p) { return Math.max(a, p.id); }, 0) + 1, Number.isInteger(o.next) && o.next > 0 && o.next < 999999999 ? o.next : 1);
    return out;
  }
  function ckGet(id) { for (var i = 0; i < CK.items.length; i++) if (CK.items[i].id === id) return CK.items[i]; return null; }
  function ckSave() {
    try { localStorage.setItem("jn-ck", JSON.stringify(CK)); } catch (e) { /* best-effort */ }
    var a = api(); if (a && a.save_journal_checklists) { try { a.save_journal_checklists(CK); } catch (e) { /* best-effort */ } }
  }
  (function ckInit() {   // instant from localStorage, then the file Python saved
    try { CK = ckClean(JSON.parse(localStorage.getItem("jn-ck") || "null")); } catch (e) { /* ignore */ }
    function ask() {
      var a = api(); if (!a || !a.get_journal_checklists) return false;
      a.get_journal_checklists().then(function (o) { if (o && typeof o === "object") { CK = ckClean(o); paintSoon(); } }, function () { /* keep the local copy */ });
      return true;
    }
    if (!ask()) window.addEventListener("pywebviewready", ask);
  })();
  function ckSub() { return [["+ New", "new"]].concat(CK.items.map(function (p) { return [p.n, "p" + p.id]; })); }
  function ckEsc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function ckMenu() { MENU.forEach(function (x) { if (x[1] === "cl") x[2] = ckSub(); }); }
  function ckDelete(id) {
    CK.items = CK.items.filter(function (p) { return p.id !== id; }); ckSave();
    var hit = Array.prototype.slice.call(ed.querySelectorAll('[data-ck="' + id + '"]'));
    hit.forEach(function (n) { n.removeAttribute("data-ck"); });
    ckMenu(); sub = -1; drawMenu(); paintSoon(); if (hit.length) emit();
  }
  function checklist(key, l) {   // "new" = an empty checklist, "p<id>" = a saved preset (always unticked)
    var pr = key === "new" ? null : ckGet(+key.slice(1)); if (key !== "new" && !pr) { refresh(); return; }
    var rows = [];
    (pr ? pr.t : [""]).forEach(function (t) { String(t).split("\n").forEach(function (s, i) { var d = el("div"); d.dataset.l = i ? "x" : "c"; if (s) d.textContent = s; rows.push(d); }); });
    var first = rows[0];
    if (!lenOf(l)) {
      ["data-h", "data-c", "data-l", "data-q", "data-fa", "data-was", "data-qc", "data-hr", "data-done", "data-ck"].forEach(function (k) { l.removeAttribute(k); });
      l.dataset.l = "c"; l.textContent = first.textContent; rows[0] = first = l;
    } else l.after(first);
    if (pr) first.dataset.ck = String(pr.id);
    var last = first; rows.slice(1).forEach(function (r) { last.after(r); last = r; });
    refresh(); if (pr) caret(last, lenOf(last)); else caret(first, 0); emit();
  }
  function ckGroups(all) {   // a checklist = consecutive tick lines (+ their Shift+Enter lines)
    var gs = [], g = null;
    all.forEach(function (l) {
      var t = l.dataset.l;
      if (t === "c") { if (!g) gs.push(g = { first: l, ls: [], it: [] }); g.ls.push(l); g.it.push([l]); }
      else if (t === "x" && g) { g.ls.push(l); g.it[g.it.length - 1].push(l); }
      else g = null;
    });
    return gs;
  }
  function ckItems(g) {
    return g.it.map(function (ls) { return ls.map(textOf).join("\n").replace(/\u00a0/g, " ").replace(/[ \t]+$/gm, "").trim(); }).filter(Boolean);
  }
  function ckState(g) {
    var id = +g.first.dataset.ck, p = id ? ckGet(id) : null, a = p ? ckItems(g) : null;
    return { p: p, tag: g.ls.some(function (l) { return l.querySelector(".jtg"); }), ed: !!p && (a.length !== p.t.length || a.some(function (s, i) { return s !== p.t[i]; })) };
  }
  var ckL = el("div"); ckL.id = "jn-ck"; scroller.insertBefore(ckL, ed);
  var ckHov = null, ckOpen = null;   // first line of the hovered / name-box checklist
  function ckMark() { Array.prototype.forEach.call(ckL.children, function (b) { b.classList.toggle("v", b._line === ckHov || b._line === ckOpen); }); }
  function paintCk() {   // the Bookmark of every checklist: outline = not saved, gold = saved preset, blue = saved preset with changed text
    if (!ed.isContentEditable || !ed.querySelector('[data-l="c"]')) { if (ckL.firstChild) ckL.textContent = ""; return; }
    var gs = ckGroups(lines());
    Array.prototype.forEach.call(ed.querySelectorAll("[data-ck]"), function (n) {   // the link lives on the first line only
      var g = gs.find(function (x) { return x.ls.indexOf(n) >= 0; });
      if (g && g.first !== n && !g.first.dataset.ck) g.first.dataset.ck = n.dataset.ck;
      if (!g || g.first !== n) n.removeAttribute("data-ck");
    });
    ckL.textContent = "";
    var sr = scroller.getBoundingClientRect(), dy = scroller.scrollTop - sr.top;
    gs.forEach(function (g) {
      if (g.first.dataset.hide) return;
      var st = ckState(g), r = g.first.getBoundingClientRect(), lh = parseFloat(getComputedStyle(g.first).lineHeight) || fs * 1.9, rtl = edgesOf(g.first).rtl;
      var b = el("button", (st.p ? "k" + (st.ed ? " ed" : "") : "") + (st.tag ? " off" : "") + (g.first === ckHov || g.first === ckOpen ? " v" : ""));
      b.type = "button"; b.innerHTML = BM; b._line = g.first;
      b.title = st.tag ? "A checklist with a tag can't be saved as a preset" : !st.p ? "Save as preset" : st.ed ? "Saved preset (text changed) - click to update it" : "Saved preset - click to rename or update it";
      b.style.left = ((rtl ? r.left + 4 : r.right - 28) - sr.left + scroller.scrollLeft) + "px"; b.style.top = (r.top + (lh - 22) / 2 + dy) + "px";
      ckL.appendChild(b);
    });
  }
  var cp = el("div"); cp.id = "jn-ckp"; document.body.appendChild(cp);
  cp.innerHTML = '<input type="text" dir="auto" maxlength="60" placeholder="Preset name"><button type="button" class="go">Save</button><button type="button" class="x">&times;</button>';
  var cpIn = cp.firstChild;
  function closeCk(refocus) { if (cp.style.display !== "block") return; cp.style.display = "none"; ckOpen = null; ckMark(); if (refocus) ed.focus({ preventScroll: true }); }
  function openCk(first) {
    var g = ckGroups(lines()).filter(function (x) { return x.first === first; })[0]; if (!g) return;
    var st = ckState(g);
    if (st.tag) return H.hint("A checklist with a tag can't be saved as a preset");
    if (!ckItems(g).length) return H.hint("Write some text in the checklist first");
    if (!st.p && CK.items.length >= 100) return H.hint("100 presets are saved - delete one first");
    ckOpen = first; ckMark(); cpIn.value = st.p ? st.p.n : "";
    var r = first.getBoundingClientRect(); show(cp, edgesOf(first).rtl ? r.right - 280 : r.left + 20, r.top + 26, r.top - 4);
    cpIn.focus(); cpIn.select();
  }
  function saveCk() {
    var first = ckOpen, name = cpIn.value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return cpIn.focus();
    var g = ckGroups(lines()).filter(function (x) { return x.first === first; })[0], items = g ? ckItems(g) : [];
    if (!items.length) return closeCk();
    var p = ckState(g).p, link = false;
    if (p) { p.n = name; p.t = items; }
    else { checkpoint(); p = { id: CK.next++, n: name, t: items }; CK.items.push(p); first.dataset.ck = String(p.id); link = true; }
    ckSave(); closeCk(true); paintSoon(); if (link) emit();
  }
  cp.addEventListener("keydown", function (e) {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); saveCk(); } else if (e.key === "Escape") { e.preventDefault(); closeCk(true); }
  });
  cp.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; if (b.className === "go") saveCk(); else closeCk(true); });
  document.addEventListener("mousedown", function (e) { if (!e.target.closest("#jn-ckp, #jn-ck")) closeCk(); });
  scroller.addEventListener("scroll", function () { closeCk(); });
  ckL.addEventListener("mousedown", function (e) { e.preventDefault(); });
  ckL.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) openCk(b._line); });
  function boxHit(e, l) {   // the tick box (and a little around it) of the first visual line
    var r = l.getBoundingClientRect(), dx = edgesOf(l).rtl ? r.right - e.clientX : e.clientX - r.left, base = l.dataset.q ? 10 : fs * 1.6;
    return dx >= base && dx <= base + fs * 1.6 && e.clientY - r.top <= (parseFloat(getComputedStyle(l).lineHeight) || fs * 1.9);
  }
  ed.addEventListener("mousedown", function (e) {
    if (e.button || !ed.isContentEditable) return;
    var l = lineOf(e.target); if (!l || l.dataset.l !== "c" || !boxHit(e, l)) return;
    e.preventDefault(); e.stopPropagation();
    checkpoint(); flag(l, "data-done", l.dataset.done ? "" : "1"); paintSoon(); emit();
  }, true);
  ed.addEventListener("mousemove", function (e) {   // hovering a checklist shows its Bookmark; the pointer shows over a tick box
    var l = lineOf(e.target), s = null;
    if (l && /^[cx]$/.test(l.dataset.l || "")) { s = l; while (s.previousElementSibling && /^[cx]$/.test(s.previousElementSibling.dataset.l || "")) s = s.previousElementSibling; if (s.dataset.l !== "c") s = null; }
    if (s !== ckHov) { ckHov = s; ckMark(); }
    ed.classList.toggle("jn-ckh", !!l && l.dataset.l === "c" && ed.isContentEditable && boxHit(e, l));
  });
  ed.addEventListener("mouseleave", function (e) { if (e.relatedTarget && ckL.contains(e.relatedTarget)) return; ed.classList.remove("jn-ckh"); if (ckHov) { ckHov = null; ckMark(); } });
  ckL.addEventListener("mouseleave", function (e) { if (e.relatedTarget && ed.contains(e.relatedTarget)) return; if (ckHov) { ckHov = null; ckMark(); } });
  var fl = el("div"); fl.id = "jn-fold"; scroller.insertBefore(fl, ed);
  var CHEV = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.500L10.500 8 6 12.500"/></svg>';
  function paintFold() {   // arrows and guide lines live in their own layer, so the text itself holds no extra nodes
    fl.textContent = "";
    if (!ed.querySelector('[data-h="2"],[data-q]')) return;
    var sr = scroller.getBoundingClientRect(), all = lines(), dy = scroller.scrollTop - sr.top, size = fs;
    all.forEach(function (l, i) {
      if (l.dataset.q && !(i && all[i - 1].dataset.q)) {
        var k = i; while (all[k + 1] && all[k + 1].dataset.q) k++;
        if (k > i || l.scrollHeight > size * 2.6) {
          var e = (!l.dataset.qc ? all[k] : l.dataset.cut || k === i ? l : all[i + 1]).getBoundingClientRect(), qb = el("button", "q" + (l.dataset.qc ? " cl" : "")); qb.type = "button"; qb.innerHTML = CHEV; qb._line = l;
          qb.style.left = (edgesOf(l).rtl ? e.left + 3 : e.right - 21) - sr.left + scroller.scrollLeft + "px"; qb.style.top = (e.bottom - 20 + dy) + "px";
          fl.appendChild(qb);
        }
      }
      if (l.dataset.h !== "2" || l.dataset.hide) return;
      var r = l.getBoundingClientRect(), cs = getComputedStyle(l), rtl = edgesOf(l).rtl;
      var x = (rtl ? r.right - size * 0.8 : r.left + size * 0.8) - sr.left + scroller.scrollLeft;
      var y = r.top + (parseFloat(cs.lineHeight) || size * 1.8) / 2;
      var b = el("button", (l.dataset.c ? "cl" : "") + (rtl ? " rtl" : "")); b.type = "button"; b.innerHTML = CHEV; b._line = l;
      b.style.left = (x - size * 0.6) + "px"; b.style.top = (y - size * 0.6 + dy) + "px"; b.style.width = b.style.height = size * 1.2 + "px";
      fl.appendChild(b);
      if (l.dataset.c) return;
      var last = null; for (var j = i + 1; j < all.length && !closes(all[j], 2); j++) last = all[j];
      if (!last) return;
      var top = y + size * 0.7, h = last.getBoundingClientRect().bottom - 3 - top;
      if (h < 4) return;
      var g = el("i"); g.style.left = Math.round(x) + "px"; g.style.top = (top + dy) + "px"; g.style.height = h + "px"; fl.appendChild(g);
    });
  }
  fl.addEventListener("mousedown", function (e) { e.preventDefault(); });
  fl.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var l = b._line, p = pos();
    if (l.dataset.q) {
      if (l.dataset.qc) l.removeAttribute("data-qc"); else { l.dataset.qc = "1"; sel.removeAllRanges(); layout(); }   // v178: a selection never stays on the hidden text
      layout(); paintSoon(); if (ed.isContentEditable) emit(); return;
    }
    if (l.dataset.c) l.removeAttribute("data-c");
    else { l.dataset.c = "1"; layout(); var a = p && lines()[p.a[0]]; if (a && a.dataset.hide) caret(l, lenOf(l)); }
    layout(); paintSoon(); if (ed.isContentEditable) emit();
  });
  document.addEventListener("selectionchange", function () { if (sel.rangeCount && ed.contains(sel.anchorNode)) reveal(lineOf(sel.anchorNode)); });

  /* ===== a saved text (own file or imported) -> lines. Text written before v175 is a flat run of text / <br> / tags ===== */
  function toLines(root) {
    var out = [], cur = null;
    function put(n) { if (!cur) { cur = el("div"); out.push(cur); } cur.appendChild(n); }
    function brk() { if (!cur) out.push(el("div")); cur = null; }   // a line break ends the line (an empty line when nothing is open)
    function text(t) { t.replace(/[​\r]/g, "").split("\n").forEach(function (s, i) { if (i) brk(); if (s) put(document.createTextNode(s)); }); }
    function inline(p) {
      Array.prototype.slice.call(p.childNodes).forEach(function (n, i, all) {
        if (n.nodeType === 3) text(n.data);
        else if (n.nodeType !== 1) return;
        else if (n.classList.contains("jtg") || n.classList.contains("sc")) put(n.cloneNode(true));
        else if (n.nodeName === "BR") { if (i < all.length - 1 || p === root) brk(); }
        else inline(n);
      });
    }
    Array.prototype.slice.call(root.childNodes).forEach(function (n, i, all) {
      if (n.nodeType === 1 && n.nodeName === "DIV") {
        cur = null;
        if (!n.querySelector("br:not(:last-child)") && !/\n/.test(n.textContent)) { var c = n.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll(":scope > br"), function (b) { b.remove(); }); out.push(c); return; }
        var first = out.length; inline(n); cur = null;
        if (out.length === first) out.push(el("div"));
        if (n.className) out[first].className = n.className;
        Array.prototype.forEach.call(n.attributes, function (a) { if (/^data-/.test(a.name)) out[first].setAttribute(a.name, a.value); });
      }
      else if (n.nodeType === 3) text(n.data);
      else if (n.nodeType === 1 && n.classList.contains("jtg")) put(n.cloneNode(true));
      else if (n.nodeType === 1 && n.nodeName === "BR") { if (i < all.length - 1) brk(); }
      else if (n.nodeType === 1) inline(n);
    });
    return out;
  }
  function load(html) {   // null = no journal selected (the editor stays truly empty so its hint shows)
    undo = []; redo = []; lastType = 0; sh.textContent = ""; mkR = null; mkEl.style.display = "none";
    if (html === null) { ed.textContent = ""; return; }
    var body = new DOMParser().parseFromString("<body>" + (html || "") + "</body>", "text/html").body;
    ed.textContent = "";
    toLines(body).forEach(function (d) { ed.appendChild(document.importNode(d, true)); });
    refresh();
  }
  /* saved form of the text: no placeholder / direction marks; "" when nothing is written */
  function tidy(c) {
    Array.prototype.forEach.call(c.querySelectorAll(".jt-on"), function (n) { n.classList.remove("jt-on"); });   // v214
    Array.prototype.forEach.call(c.querySelectorAll(".ph"), function (n) { n.classList.remove("ph"); n.removeAttribute("data-ph"); if (!n.className) n.removeAttribute("class"); });
    Array.prototype.forEach.call(c.querySelectorAll("[data-ind],[data-hide],[data-num],[data-cut],[contenteditable=false]:not(.jtg)"), function (n) { ["data-ind", "data-hide", "data-num", "data-cut", "contenteditable"].forEach(function (k) { n.removeAttribute(k); }); });
    Array.prototype.forEach.call(c.querySelectorAll("[dir]"), function (n) { if (!n.classList.contains("jtg")) n.removeAttribute("dir"); });
    return !c.querySelector(".jtg,[data-hr]") && !c.textContent.replace(/​/g, "").trim();
  }

  /* ===== selection tint: every fragment of a line gets the same top / bottom, tags are covered too ===== */
  var sh = el("div"); sh.id = "selhl"; scroller.insertBefore(sh, ed);
  var dh = el("div"); dh.id = "dechl"; scroller.insertBefore(dh, sh);   // decorations layer (underline / strikethrough / highlight)
  function paintSel() {
    var sg = sel;
    if (!sg.rangeCount || sg.isCollapsed || !ed.contains(sg.anchorNode)) { if (sh.firstChild) sh.textContent = ""; return; }
    sh.textContent = "";
    var r = sg.getRangeAt(0); if (!ed.contains(r.commonAncestorContainer)) return;
    var sr = scroller.getBoundingClientRect(), rs = [], lhs = new Map();
    function lhOf(n) { var v = lhs.get(n); if (v === undefined) { v = parseFloat(getComputedStyle(n).lineHeight) || 0; lhs.set(n, v); } return v; }
    var w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      if (!r.intersectsNode(n) || n.parentNode.closest(".jtg")) continue;
      var a = n === r.startContainer ? r.startOffset : 0, b = n === r.endContainer ? r.endOffset : n.length;
      if (b <= a) continue;
      var q = document.createRange(); q.setStart(n, a); q.setEnd(n, b);
      Array.prototype.forEach.call(q.getClientRects(), function (x) { if (x.width > 0 && x.height > 0) rs.push({ ln: lineOf(n), l: x.left, r: x.right, t: x.top, b: x.bottom, lh: lhOf(n.parentNode) }); });
    }
    Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (c) {
      if (!r.intersectsNode(c)) return;
      var x = c.getBoundingClientRect();
      rs.push({ ln: lineOf(c), l: x.left - 2, r: x.right + 2, t: x.top, b: x.bottom, lh: lhOf(c.parentNode) });   // 2px = the tag's side margin, so no gap
    });
    rs = rs.filter(function (x) { var b = clip(x.ln, x.t, x.b); if (b === null) return false; x.b = b; if (x.ln && x.ln.dataset.cut) x.lh = Math.min(x.lh, b - x.t); return true; });
    rs.sort(function (x, y) { return x.t - y.t; });
    var ls = [];
    rs.forEach(function (x) {   // same line = the rects overlap vertically by more than half
      var ln = ls.find(function (L) { return Math.min(L.b, x.b) - Math.max(L.t, x.t) > 0.5 * Math.min(L.b - L.t, x.b - x.t); });
      if (!ln) ls.push(ln = { t: x.t, b: x.b, items: [] });
      ln.t = Math.min(ln.t, x.t); ln.b = Math.max(ln.b, x.b); ln.lh = Math.max(ln.lh || 0, x.lh); ln.items.push(x);
    });
    ls.forEach(function (L, li) {
      var h = Math.max(L.b - L.t, L.lh || 0), mid = (L.t + L.b) / 2; L.t = mid - h / 2; L.b = mid + h / 2;   // full line height, like a native highlight
      L.items.sort(function (x, y) { return x.l - y.l; });
      var cur = null, out = [];
      L.items.forEach(function (x) { if (cur && x.l - cur.r <= 6) cur.r = Math.max(cur.r, x.r); else out.push(cur = { l: x.l, r: x.r }); });
      var own = L.items[0].ln, nL = ls[li + 1], pL = ls[li - 1];
      if (own && out.length) {   // a selection that goes on into the next / came from the previous visual line of the same text line is ONE solid bar up to the row edge
        var E = edgesOf(own), rtl = E.rtl, nx = nL && nL.items[0].ln === own, pv = pL && pL.items[0].ln === own;
        var lo = Math.min.apply(null, out.map(function (c) { return c.l; })), hi = Math.max.apply(null, out.map(function (c) { return c.r; }));
        var L2 = Math.min(E.l, lo), R2 = Math.max(E.r, hi);   // never narrower than the text itself
        if (nx && pv) out = [{ l: L2, r: R2 }];
        else if (nx) out = [rtl ? { l: L2, r: hi } : { l: lo, r: R2 }];
        else if (pv) out = [rtl ? { l: lo, r: R2 } : { l: L2, r: hi }];
      }
      out.forEach(function (x) {
        var d = el("div", "s");
        d.style.left = (x.l - sr.left + scroller.scrollLeft) + "px"; d.style.width = (x.r - x.l) + "px";
        d.style.top = (L.t - sr.top + scroller.scrollTop) + "px"; d.style.height = (L.b - L.t) + "px";
        sh.appendChild(d);
      });
    });
  }

  /* ===== decorations: highlight / underline / strikethrough are drawn as ONE bar per styled range per visual line =====
     (the browser paints them per text fragment, so Persian / English / digits would each get a different height and thickness) */
  var mz = el("div"); mz.setAttribute("aria-hidden", "true");
  mz.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;pointer-events:none";
  mz.innerHTML = '<span>x</span><i style="display:inline-block;width:0;height:0"></i>';
  document.body.appendChild(mz);
  var ascCache = {};
  function ascent(cs) {   // distance from the top of a text fragment down to the baseline, for this font
    var k = cs.fontFamily + "|" + cs.fontSize + "|" + cs.fontWeight;
    if (ascCache[k] !== undefined) return ascCache[k];
    mz.style.fontFamily = cs.fontFamily; mz.style.fontSize = cs.fontSize; mz.style.fontWeight = cs.fontWeight; mz.style.lineHeight = cs.lineHeight;
    var t = document.createRange(); t.selectNodeContents(mz.firstChild);
    var a = mz.lastChild.getBoundingClientRect().bottom - t.getBoundingClientRect().top;
    a = isFinite(a) && a > 0 ? a : null;
    if (!document.fonts || document.fonts.status === "loaded") ascCache[k] = a;
    return a;
  }
  function textRects(root, fn) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      if (!n.length || n.parentNode.closest(".jtg")) continue;
      var q = document.createRange(); q.selectNodeContents(n);
      Array.prototype.forEach.call(q.getClientRects(), function (x) { if (x.width > 0 && x.height > 0) fn(x); });
    }
  }
  function growEnd(m, E) { if (E.rtl) m.l = Math.min(m.l, E.l); else m.r = Math.max(m.r, E.r); }
  function growStart(m, E) { if (E.rtl) m.r = Math.max(m.r, E.r); else m.l = Math.min(m.l, E.l); }
  function bandsOf(ln, memo) {   // the vertical band of every visual line inside a line: all text of that line shares it
    if (memo.has(ln)) return memo.get(ln);
    var rs = [], bands = [];
    textRects(ln, function (x) { rs.push({ t: x.top, b: x.bottom, l: x.left, r: x.right }); });
    rs.sort(function (x, y) { return x.t - y.t; });
    rs.forEach(function (x) {
      var B = bands.find(function (Q) { return Math.min(Q.b, x.b) - Math.max(Q.t, x.t) > 0.5 * Math.min(Q.b - Q.t, x.b - x.t); });
      if (!B) bands.push(B = { t: x.t, b: x.b, id: memo.size + ":" + bands.length, i: bands.length, l: x.l, r: x.r, arr: bands }); else { B.t = Math.min(B.t, x.t); B.b = Math.max(B.b, x.b); B.l = Math.min(B.l, x.l); B.r = Math.max(B.r, x.r); }
    });
    Array.prototype.forEach.call(ln.querySelectorAll(".jtg"), function (c) {   // tag chips are part of the row too
      var x = c.getBoundingClientRect(), mid = (x.top + x.bottom) / 2, B = bands.find(function (Q) { return mid >= Q.t - 0.5 && mid <= Q.b + 0.5; });
      if (B) { B.l = Math.min(B.l, x.left); B.r = Math.max(B.r, x.right); }
    });
    memo.set(ln, bands); return bands;
  }
  function hlOf(n) { var h = null; n.classList.forEach(function (c) { if (/^h-[a-z]/.test(c)) h = c; }); return h; }
  function paintDeco() {
    var sps = ed.querySelectorAll(".sc.u, .sc.s, .sc[class*='h-']");
    if (!sps.length) { if (dh.firstChild) dh.textContent = ""; return; }
    dh.textContent = "";
    var sr = scroller.getBoundingClientRect(), memo = new Map(), groups = {}, keys = [];
    function add(key, o) { if (!groups[key]) { groups[key] = []; keys.push(key); } groups[key].push(o); }
    Array.prototype.forEach.call(sps, function (sp) {
      var hl = hlOf(sp), u = sp.classList.contains("u"), st = sp.classList.contains("s");
      var ln = lineOf(sp); if (!ln) return;
      var cs = getComputedStyle(sp), fs0 = parseFloat(cs.fontSize) || 14, asc = ascent(cs), op = st ? 0.7 : 1, bands = bandsOf(ln, memo);
      textRects(sp, function (x) {
        if (clip(ln, x.top, x.bottom) === null) return;
        var mid = (x.top + x.bottom) / 2, B = bands.find(function (Q) { return mid >= Q.t - 0.5 && mid <= Q.b + 0.5; }) || { t: x.top, b: x.bottom, id: "x" + x.top };
        var base = asc ? x.top + asc : x.bottom - fs0 * 0.3, o = { B: B, ln: ln, l: x.left, r: x.right, t: B.t, b: B.b, base: base, fs: fs0, color: cs.color, op: op, hl: hl };
        if (hl) add("h|" + hl + "|" + op + "|" + B.id, o);
        if (u) add("u|" + cs.color + "|" + op + "|" + B.id, o);
        if (st) add("s|" + cs.color + "|" + op + "|" + B.id, o);
      });
      // a tag chip sitting between two pieces that carry the SAME style belongs to that style too
      var sig = function (n) { return (hlOf(n) || "") + "|" + n.classList.contains("u") + "|" + n.classList.contains("s"); };
      var chs = [], nx = sp.nextElementSibling;
      while (nx && nx.classList.contains("jtg")) { chs.push(nx); nx = nx.nextElementSibling; }
      if (chs.length && nx && nx.classList.contains("sc") && sig(nx) === sig(sp)) chs.forEach(function (c) {
        var x = c.getBoundingClientRect(), mid = (x.top + x.bottom) / 2, B = bands.find(function (Q) { return mid >= Q.t - 0.5 && mid <= Q.b + 0.5; });
        if (!B) return;
        var o = { B: B, ln: ln, l: x.left - 2, r: x.right + 2, t: B.t, b: B.b, base: x.bottom - fs0 * 0.3, fs: fs0, color: cs.color, op: op, hl: hl };
        if (hl) add("h|" + hl + "|" + op + "|" + B.id, o);
        if (u) add("u|" + cs.color + "|" + op + "|" + B.id, o);
        if (st) add("s|" + cs.color + "|" + op + "|" + B.id, o);
      });
    });
    keys.forEach(function (k) {
      var g = groups[k].sort(function (x, y) { return x.l - y.l; }), kind = k[0], out = [], cur = null;
      g.forEach(function (x) { if (cur && x.l - cur.r <= 1.5) cur.r = Math.max(cur.r, x.r); else out.push(cur = { l: x.l, r: x.r, o: x }); });   // touching pieces = one bar
      var B0 = out[0].o.B;
      if (B0 && B0.arr) {   // the bar continues to the row edge when the same style carries on in the next / previous visual line
        var E = edgesOf(out[0].o.ln), sk = k.slice(0, k.lastIndexOf("|") + 1), nx2 = B0.arr[B0.i + 1], pv = B0.arr[B0.i - 1], tol = 8;
        out.forEach(function (m) {
          if (nx2 && groups[sk + nx2.id] && (E.rtl ? m.l - B0.l <= tol : B0.r - m.r <= tol)) growEnd(m, E);
          if (pv && groups[sk + pv.id] && (E.rtl ? B0.r - m.r <= tol : m.l - B0.l <= tol)) growStart(m, E);
        });
      }
      out.forEach(function (m) {
        var o = m.o, d = el("div", "d"), th = Math.max(1, o.fs / 14), y;
        if (kind === "h") { d.className = "d hl " + o.hl; d.style.left = (m.l - 1 - sr.left + scroller.scrollLeft) + "px"; d.style.width = (m.r - m.l + 2) + "px"; y = o.t; d.style.height = (o.b - o.t) + "px"; }
        else {
          y = kind === "u" ? o.base + o.fs * 0.25 : o.base - o.fs * 0.3 - th / 2;
          d.style.left = (m.l - sr.left + scroller.scrollLeft) + "px"; d.style.width = (m.r - m.l) + "px"; d.style.height = th + "px"; d.style.background = o.color;
        }
        d.style.top = (y - sr.top + scroller.scrollTop) + "px"; if (o.op !== 1) d.style.opacity = o.op;
        dh.appendChild(d);
      });
    });
  }
  function edgesOf(ln) {
    var r = ln.getBoundingClientRect(), cs = getComputedStyle(ln), rtl;
    try { rtl = ln.matches(":dir(rtl)"); } catch (e) { rtl = cs.direction === "rtl"; }   // :dir() follows dir=auto lines; computed "direction" does not
    return { l: r.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0), r: r.right - (parseFloat(cs.borderRightWidth) || 0) - (parseFloat(cs.paddingRight) || 0), rtl: rtl };
  }
  var pT = 0;
  function paintAll() { if (ed.querySelector("[data-qc]")) layout(); paintSel(); paintDeco(); paintFold(); paintMark(); paintCk(); sbUpdate(); }
  function clip(ln, t, b) {   // v178: nothing is painted below the visible part of a collapsed quote; null = fully hidden
    if (!ln || !ln.dataset.cut) return b;
    var end = ln.getBoundingClientRect().bottom;
    return (t + b) / 2 < end ? Math.min(b, end) : null;
  }
  function paintSoon() { cancelAnimationFrame(pT); pT = requestAnimationFrame(paintAll); }
  document.addEventListener("selectionchange", paintSoon);
  if (window.ResizeObserver) { var ro = new ResizeObserver(paintSoon); ro.observe(ed); ro.observe(scroller); }
  new MutationObserver(paintSoon).observe(ed, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"], characterData: true });
  window.addEventListener("resize", paintSoon);

  /* ===== v214: reading marker - any click on a text row puts a colored square for that row in the gap at the right edge,
     so after looking at the chart the reader finds the last place again. A live Range follows the row while the text changes. ===== */
  var mkEl = el("div"), mkR = null; mkEl.id = "jn-mark"; scroller.insertBefore(mkEl, ed);
  function setMark(x, y) {
    var all = lines(), best = null, bd = 1e9, i;
    for (i = 0; i < all.length; i++) {
      if (all[i].dataset.hide) continue;
      var r = all[i].getBoundingClientRect(); if (!r.height) continue;
      var d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) { bd = d; best = all[i]; if (!d) break; }
    }
    if (!best) return;
    var R = best.getBoundingClientRect(), pt = caretAtPoint(Math.max(R.left + 2, Math.min(R.right - 2, x)), Math.max(R.top + 1, Math.min(R.bottom - 1, y)));
    mkR = document.createRange();
    if (pt && best.contains(pt[0])) mkR.setStart(pt[0], pt[1]); else mkR.setStart(best, 0);
    mkR.collapse(true); paintMark();
  }
  function paintMark() {
    if (!mkR) return;
    var c = mkR.startContainer, ln = ed.contains(c) ? (c === ed ? null : lineOf(c)) : null;
    if (!ln || ln.dataset.hide) { mkEl.style.display = "none"; return; }
    var rc = mkR.getClientRects()[0], lr = ln.getBoundingClientRect(), lh = parseFloat(getComputedStyle(ln).lineHeight) || fs * 1.9;
    if (!rc || !rc.height) rc = { top: lr.top, bottom: lr.top + Math.min(lr.height, lh) };
    if (!lr.height) { mkEl.style.display = "none"; return; }
    var sr = scroller.getBoundingClientRect(), h = Math.round(fs * 1.5), mid = (rc.top + rc.bottom) / 2;
    mkEl.style.cssText = "display:block;height:" + h + "px;top:" + Math.round(mid - h / 2 - sr.top + scroller.scrollTop) + "px;left:" + (scroller.clientWidth - 10 + scroller.scrollLeft) + "px";
  }
  scroller.addEventListener("mousedown", function (e) {   // left, right, any click (not the fold arrows / scroll thumb)
    if (e.target.closest && e.target.closest("#jn-fold button, #jn-sb, #jn-ck button")) return;
    setMark(e.clientX, e.clientY);
  }, true);

  /* ================= undo / redo (snapshots of the text) ================= */
  var undo = [], redo = [], lastType = 0;
  function snap() { return { h: ed.innerHTML.replace(/ jt-on/g, ""), p: pos() }; }   // v214: the tag hover highlight is not part of the text
  function checkpoint(typing) {
    var now = Date.now();
    if (typing && now - lastType < 800) { lastType = now; return; }
    lastType = typing ? now : 0;
    var s = snap(); if (undo.length && undo[undo.length - 1].h === s.h) return;
    undo.push(s); if (undo.length > 200) undo.shift(); redo = [];
  }
  function travel(from, to) {
    var s = from.pop(); if (!s) return;
    endPreview(); to.push(snap()); ed.innerHTML = s.h; refresh(); if (s.p) select(s.p.a, s.p.b); lastType = 0;
    H.restored(); emit();
  }

  /* ================= editing primitives (handled here, not by the browser) ================= */
  function tailOf(line, off) { var p = pointAt(line, off), r = document.createRange(); r.setStart(p[0], p[1]); r.setEnd(line, line.childNodes.length); return r.extractContents(); }
  function locked(t) { return /^T[RX]:/.test(t.getAttribute("data-n") || ""); }   // v214: trade tags
  function deleteSel(moving) {   // v214: trade tags survive a delete (moving = the text travels with them)
    var p = pos(); if (!p || p.c) return p;
    var all = lines(), A = all[p.a[0]], B = all[p.b[0]], keep = [];
    if (!moving && ed.querySelector('.jtg[data-n^="TR:"],.jtg[data-n^="TX:"]')) {
      var rg = document.createRange(), s0 = pointAt(A, p.a[1]), e0 = pointAt(B, p.b[1]);
      rg.setStart(s0[0], s0[1]); rg.setEnd(e0[0], e0[1]);
      Array.prototype.forEach.call(ed.querySelectorAll(".jtg"), function (t) { if (locked(t) && rg.intersectsNode(t)) keep.push(t); });
    }
    var tail = tailOf(B, p.b[1]); tailOf(A, p.a[1]);
    if (A !== B) all.slice(p.a[0] + 1, p.b[0] + 1).forEach(function (l) { l.remove(); });
    if (A.dataset.hr) { A.removeAttribute("data-hr"); A.removeAttribute("contenteditable"); A.textContent = ""; }
    keep.forEach(function (t) { A.appendChild(t); });
    A.appendChild(tail);
    if (lines().length === 1 && !lenOf(A)) setType(A, "p");   // v177
    refresh(); select(p.a); return pos();
  }
  var lastEnter = { t: 0, line: null };
  function newLine(soft) {   // v176: two quick Enters leave the "##" section
    var p = deleteSel(); if (!p) return;
    var l = lines()[p.a[0]], nl = el("div"), now = performance.now();
    var quick = !soft && lastEnter.line === l && now - lastEnter.t < 400; lastEnter = { t: 0, line: null };
    var d = l.dataset, empty = !lenOf(l);
    if (empty && !soft && d.l) { if (d.l === "x") { var q = l; while (q && q.dataset.l === "x") q = q.previousElementSibling; l.dataset.l = (q && q.dataset.l) || "b"; } else { l.removeAttribute("data-l"); l.removeAttribute("data-fa"); l.removeAttribute("data-done"); l.removeAttribute("data-ck"); } refresh(); return caret(l); }
    if (empty && !soft && d.q) { l.removeAttribute("data-q"); refresh(); return caret(l); }
    if (d.qc) { if (p.a[1] >= lenOf(l)) { var z = l; while (z.nextElementSibling && z.nextElementSibling.dataset.q) z = z.nextElementSibling; z.after(nl); refresh(); return caret(nl, 0); } l.removeAttribute("data-qc"); }
    if (quick && !d.h && !d.l && !d.q && openSection(l)) {
      var keep = l, below = l.nextElementSibling;
      if (!lenOf(l) && below && !closes(below, 2)) { keep = below; l.remove(); }
      keep.dataset.end = "2"; refresh(); return caret(keep);
    }
    if (l.dataset.h === "2" && l.dataset.c && p.a[1] >= lenOf(l)) {   // after the whole collapsed section
      var last = l; while (last.nextElementSibling && !closes(last.nextElementSibling, 2)) last = last.nextElementSibling;
      nl.dataset.end = "2"; last.after(nl);
    } else if (l.dataset.h && !p.a[1] && lenOf(l)) { l.before(nl); refresh(); return caret(l, 0); }
    else { nl.appendChild(tailOf(l, p.a[1])); l.after(nl); l.removeAttribute("data-c"); }
    if (d.q) nl.dataset.q = "1";
    if (d.l) { var t = d.l; if (t === "x") { var w = l; while (w && w.dataset.l === "x") w = w.previousElementSibling; t = (w && w.dataset.l) || "b"; } nl.dataset.l = soft ? "x" : t; if (d.fa) nl.dataset.fa = "1"; }
    refresh(); caret(nl, 0); if (!soft) lastEnter = { t: now, line: nl };
  }
  function join(a, b) {   // append line b to line a
    var n = lenOf(a); Array.prototype.forEach.call(a.querySelectorAll(":scope > br"), function (x) { x.remove(); });
    Array.prototype.slice.call(b.childNodes).forEach(function (c) { if (c.nodeName !== "BR") a.appendChild(c); });
    b.remove(); refresh(); caret(a, n);
  }
  function edgeDelete(back) {   // Backspace at line start / Delete at line end; returns false to let the browser work
    var p = pos(); if (!p) return false;
    var all = lines(), l = all[p.a[0]];
    if (back) {
      if (p.a[1] > 0) return false;
      checkpoint();
      if (l.dataset.end) { l.removeAttribute("data-end"); refresh(); caret(l); return true; }   // v176: back inside the heading
      if (l.dataset.l || l.dataset.q) { if (l.dataset.l) { l.removeAttribute("data-l"); l.removeAttribute("data-fa"); l.removeAttribute("data-done"); l.removeAttribute("data-ck"); } else l.removeAttribute("data-q"); refresh(); caret(l); return true; }
      var prev = all[p.a[0] - 1]; if (prev && prev.dataset.hr) { prev.remove(); refresh(); caret(l); return true; }
      if (!prev) { if (l.dataset.h) { setLevel(l, 0); refresh(); caret(l); } return true; }
      reveal(prev);
      if (!lenOf(prev)) { if (prev.dataset.end) l.dataset.end = prev.dataset.end; prev.remove(); refresh(); caret(l); } else join(prev, l);
      return true;
    }
    if (p.a[1] < lenOf(l)) return false;
    checkpoint();
    var nx = all[p.a[0] + 1]; if (!nx) return true;
    if (nx.dataset.hr) { nx.remove(); refresh(); caret(l, lenOf(l)); return true; }
    reveal(nx); join(l, nx);
    return true;
  }
  function insertText(t) { var r = sel.getRangeAt(0), n = document.createTextNode(t); r.deleteContents(); r.insertNode(n); r.setStart(n, t.length); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
  function insertNodes(nodes) {   // paste: line nodes go in at the caret
    var p = deleteSel(); if (!p || !nodes.length) return;
    var l = lines()[p.a[0]], tail = tailOf(l, p.a[1]);
    Array.prototype.forEach.call(l.querySelectorAll(":scope > br"), function (x) { x.remove(); });
    var first = nodes[0];
    if (!lenOf(l)) copyAttrs(first, l); else if (first.dataset.hr) { nodes = [el("div")].concat(nodes); first = nodes[0]; }
    Array.prototype.slice.call(first.childNodes).forEach(function (c) { l.appendChild(c); });
    var after = l; nodes.slice(1).forEach(function (n) { after.after(n); after = n; });
    var off = lenOf(after); after.appendChild(tail);
    refresh(); caret(after, off);
  }

  /* ================= inline styles ================= */
  var COLORS = ["gray", "red", "orange", "yellow", "green", "blue", "purple"];
  function classesAt(n) { var s = n.parentNode.closest(".sc"); return s ? Array.prototype.filter.call(s.classList, function (c) { return c !== "sc"; }) : []; }
  function textsIn(line, from, to) {   // split text nodes so [from,to) is covered by whole nodes
    var out = [], w = document.createTreeWalker(line, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), n, acc = 0, list = [];
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) { if (n.classList.contains("jtg")) acc += 1; continue; }
      if (n.parentNode.closest(".jtg")) continue;
      list.push([n, acc]); acc += n.length;
    }
    list.forEach(function (x) {
      var t = x[0], a = Math.max(0, from - x[1]), b = Math.min(t.length, to - x[1]); if (b <= a) return;
      if (b < t.length) t.splitText(b); out.push(a ? t.splitText(a) : t);
    });
    return out;
  }
  function rewrap(t, cls) {
    var p = t.parentNode;
    if (p.classList.contains("sc")) {
      var r = document.createRange(); r.setStartAfter(t); r.setEnd(p, p.childNodes.length);
      var tail = p.cloneNode(false); tail.appendChild(r.extractContents()); p.after(t, tail);
      if (!p.textContent) p.remove(); if (!tail.textContent) tail.remove();
    }
    if (cls.length) { var s = el("span", "sc " + cls.join(" ")); t.replaceWith(s); s.appendChild(t); }
  }
  function selTexts(p) {
    var all = lines(), out = [];
    for (var i = p.a[0]; i <= p.b[0]; i++) out = out.concat(textsIn(all[i], i === p.a[0] ? p.a[1] : 0, i === p.b[0] ? p.b[1] : 1e9));
    return out;
  }
  function textOf(l) {   // same offsets as the caret model: a tag is one (separator) character
    var s = "";
    (function walk(n) { n.childNodes.forEach(function (c) { if (c.nodeType === 3) s += c.data; else if (c.classList.contains("jtg")) s += " "; else walk(c); }); })(l);
    return s;
  }
  function inWord(s, i) {
    var ch = s[i]; if (!ch) return false;
    if (/[.,٫٬]/.test(ch)) return /[0-9۰-۹]/.test(s[i - 1] || "") && /[0-9۰-۹]/.test(s[i + 1] || "");
    return !/[\s;:!?()\[\]{}«»"،؛؟\/…]/.test(ch);
  }
  function wholeWords(p) {   // a style never covers half a word
    var all = lines(), sa = textOf(all[p.a[0]]), sb = textOf(all[p.b[0]]), a = p.a[1], b = p.b[1];
    if (inWord(sa, a)) while (inWord(sa, a - 1)) a--;
    if (inWord(sb, b - 1)) while (inWord(sb, b)) b++;
    return { a: [p.a[0], a], b: [p.b[0], b], c: p.a[0] === p.b[0] && a === b };
  }
  function trimSel(p) {   // a style never starts or ends on a blank; null = no word at all
    var all = lines(), a = p.a.slice(), b = p.b.slice();
    while (a[0] < b[0] || a[1] < b[1]) {
      var s = textOf(all[a[0]]);
      if (a[1] >= s.length) { if (a[0] < b[0]) { a = [a[0] + 1, 0]; continue; } break; }
      if (/\s/.test(s[a[1]])) a[1]++; else break;
    }
    while (b[0] > a[0] || b[1] > a[1]) {
      if (b[1] <= 0) { if (b[0] > a[0]) { b = [b[0] - 1, textOf(all[b[0] - 1]).length]; continue; } break; }
      var t = textOf(all[b[0]]);
      if (/\s/.test(t[b[1] - 1])) b[1]--; else break;
    }
    return a[0] === b[0] && a[1] === b[1] ? null : { a: a, b: b, c: false };
  }
  function target() {   // selection grown to whole words (blanks at both ends cut off), or the word under the caret
    var p = pos(); if (!p) return null;
    if (p.c) { var s = textOf(lines()[p.a[0]]), i = p.a[1]; if (!inWord(s, i) && !inWord(s, i - 1)) return null; if (!inWord(s, i)) p = { a: [p.a[0], i - 1], b: p.a, c: false }; else p = { a: p.a, b: [p.a[0], i + 1], c: false }; }
    else { p = trimSel(p); if (!p) return null; }
    return wholeWords(p);
  }
  function has(p, key) {   // is the whole selection already styled with key?
    var all = lines(), ok = false;
    for (var i = p.a[0]; i <= p.b[0]; i++) {
      var from = i === p.a[0] ? p.a[1] : 0, to = i === p.b[0] ? p.b[1] : 1e9, acc = 0;
      var w = document.createTreeWalker(all[i], NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (n.nodeType === 1) { if (n.classList.contains("jtg")) acc++; continue; }
        if (n.parentNode.closest(".jtg")) continue;
        if (Math.min(to, acc + n.length) > Math.max(from, acc)) { if (classesAt(n).indexOf(key) < 0) return false; ok = true; }
        acc += n.length;
      }
    }
    return ok;
  }
  var previewing = false;
  function apply(key) { if (BLOCK.test(key)) block(key); else inline(key); }
  function inline(key) {   // "b", "u", "s", "c-red", "h-yellow", "c-" (default colour), "h-" (no highlight), "clear"
    var p = target(); if (!p) return;
    checkpoint();
    var reset = key === "clear" || /-$/.test(key);
    var on = !reset && has(p, key), fam = key.indexOf("-") > 0 ? key.slice(0, 2) : null;
    selTexts(p).forEach(function (t) {
      var cls = classesAt(t).filter(function (c) { return key !== "clear" && c !== key && !(fam && c.indexOf(fam) === 0); });
      if (!reset && !on) cls.push(key);
      rewrap(t, cls);
    });
    refresh(); select(p.a, p.b);
    if (!previewing) emit();
  }

  /* ===== typing shortcuts: **bold**  ~~strike~~  __underline__  ==highlight== ===== */
  var INLINE = [[/\*\*([^*]+)\*\*$/, "b", 2], [/~~([^~]+)~~$/, "s", 2], [/__([^_]+)__$/, "u", 2], [/==([^=]+)==$/, "h-yellow", 2]];
  var escapeSpan = null;
  function autoformat(ch) {
    if (markTyped(ch)) return emit();
    var p = pos(); if (!p || !p.c || ch === " ") return;
    var l = lines()[p.a[0]], pt = pointAt(l, p.a[1]);
    var t = pt[0]; if (t.nodeType !== 3 || t.parentNode !== l) return;
    var head = t.data.slice(0, pt[1]);
    INLINE.some(function (rule) {
      var m = rule[0].exec(head); if (!m || /^\s|\s$/.test(m[1])) return false;
      checkpoint();
      var mid = t.splitText(m.index); mid.splitText(m[0].length); mid.data = m[1];
      var sp = el("span", "sc " + rule[1]); mid.replaceWith(sp); sp.appendChild(mid);
      var c = document.createRange(); c.setStart(mid, mid.length); c.collapse(true); sel.removeAllRanges(); sel.addRange(c);
      escapeSpan = sp; return true;
    });
  }

  /* ===== style bar: opens on a selection (mouse release) and on right click ===== */
  var bar = el("div"); bar.id = "jn-bar"; document.body.appendChild(bar);
  function show(box, x, y, flipY) {
    box.style.display = "block";
    var w = box.offsetWidth, h = box.offsetHeight;
    box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
    box.style.top = Math.max(8, y + h > innerHeight - 8 ? (flipY === undefined ? y : flipY) - h : y) + "px";
  }
  var orig = null, shown = null, rcHad = false;
  function closeAll() { endPreview(); bar.style.display = "none"; }
  (function buildBar() {
    function b(k, v, label, title) { return '<button type="button" data-' + k + '="' + v + '" title="' + title + '">' + label + "</button>"; }
    var ERASER = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3l3.8 3.8-6.2 6.2H4.6L2.4 10.8a1 1 0 010-1.4z"/><path d="M5.6 6.8l3.8 3.8M7 13h6.5"/></svg>';
    var NONE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M3.5 12.5l9-9"/></svg>';
    function name(c) { return c[0].toUpperCase() + c.slice(1); }
    // v179: block icons of the mockup
  function ico(d) { return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>"; }
  var H = '<path d="M2 3.5v9M8 3.5v9M2 8h6"/>';
  var IC = {
    p: ico('<path d="M3 4h10M3 8h10M3 12h6"/>'),
    h1: ico(H + '<path d="M11 8.5l2-1.3v5.3"/>'),
    h2: ico(H + '<path d="M10.8 8.4c.4-1.6 3.4-1.6 3.2.2-.1 1.200-2 2.300-3.200 3.900h3.400"/>'),
    b: ico('<circle cx="3.5" cy="8" r="1.6" fill="currentColor" stroke="none"/><path d="M7.5 8h6.5"/>'),
    n: ico('<path d="M2.2 5.8L4.4 4.2v7.6M7.5 8h6.5"/>'),
    qt: ico('<path fill="currentColor" stroke="none" d="M2 12V8.200C2 5.800 3.300 4.300 5.800 3.800v1.700c-1.300.4-2 1.200-2.100 2.300H6.500V12zm7.500 0V8.200c0-2.4 1.3-3.900 3.8-4.4v1.7c-1.300.4-2 1.200-2.100 2.300H14V12z"/>')
  };
    bar.innerHTML = '<div class="jb-row">' + b("i", "b", "<b>B</b>", "Bold  Ctrl+B") + b("i", "u", "<u>U</u>", "Underline  Ctrl+U") +
      b("i", "s", "<s>S</s>", "Strikethrough  Ctrl+Shift+X") + "<i></i>" + b("i", "clear", ERASER, "Clear formatting") +
      '</div><div class="jb-row jb-sp">' + b("i", "c-", '<span class="jb-a">A</span>', "Default text color") +
      COLORS.map(function (c) { return b("i", "c-" + c, '<span class="jb-a c-' + c + '">A</span>', name(c) + " text"); }).join("") +
      '</div><div class="jb-row">' + b("i", "h-", '<span class="jb-sw">' + NONE + "</span>", "No highlight") +
      COLORS.map(function (c) { return b("i", "h-" + c, '<span class="jb-sw h-' + c + '">A</span>', name(c) + " highlight"); }).join("") +
      '</div><div class="jb-row jb-sp">' + b("i", "p", IC.p, "Normal text  Ctrl+Alt+0") + b("i", "h1", IC.h1, "Heading 1  #") + b("i", "h2", IC.h2, "Heading 2  ##") + b("i", "ul", IC.b, "Bullet list  -") + b("i", "ol", IC.n, "Numbered list  1)") + b("i", "qt", IC.qt, "Quote  >") + "</div>";
  })();
  function syncBar() {
    var q = target();
    Array.prototype.forEach.call(bar.querySelectorAll("[data-i]"), function (b) { var k = b.dataset.i, at = pos(), l = at && lines()[at.a[0]];
      b.classList.toggle("on", BLOCK.test(k) ? !!l && isType(l, k) : !!q && !/-$|clear/.test(k) && has(q, k)); });
  }
  function selBox() {   // top / bottom of the selected text including the half-leading, so the menu never covers a highlight or underline
    if (!sel.rangeCount) return null;
    var rs = Array.prototype.filter.call(sel.getRangeAt(0).getClientRects(), function (r) { return r.width > 0 && r.height > 0; });
    if (!rs.length) return null;
    var lh = parseFloat(getComputedStyle(ed).lineHeight) || 0, t = Infinity, b = -Infinity;
    rs.forEach(function (r) { var pad = Math.max(0, (lh - r.height) / 2); t = Math.min(t, r.top - pad); b = Math.max(b, r.bottom + pad); });
    return { top: t, bottom: b };
  }
  function openBarNear(x) {   // below the selection, or above it when there is no room below
    syncBar();
    var bx = selBox();
    bar.style.display = "block";   // v180: centred on the Journal panel
    var pr = panel.getBoundingClientRect(); x = pr.left + (pr.width - bar.offsetWidth) / 2;
    if (!bx) return show(bar, x, 8, 8);
    show(bar, x, bx.bottom + 10, bx.top - 10);
  }
  /* hover preview: the style shows on the text while the mouse is on a button; leaving it restores the text */
  var PREVIEW = /^(b|u|s|p|h1|h2|ul|ol|qt|clear|c-[a-z]*|h-[a-z]*)$/;
  function endPreview() {
    if (!orig) return;
    var o = orig; orig = shown = null;
    if (o.dirty) { ed.innerHTML = o.h; refresh(); select(o.p.a, o.p.b); scroller.scrollTop = o.top; }
    sh.style.visibility = "";
  }
  function preview(key) {
    if (shown === key) return;
    if (!orig) {
      var p = pos(); if (!p || !target()) return;
      orig = { h: ed.innerHTML, p: p, top: scroller.scrollTop, dirty: false };
    } else if (orig.dirty) { ed.innerHTML = orig.h; refresh(); select(orig.p.a, orig.p.b); }
    shown = key; previewing = true;
    try { apply(key); } finally { previewing = false; }
    orig.dirty = true; sh.style.visibility = "hidden"; scroller.scrollTop = orig.top;   // selection tint hidden so the real colours are visible
  }
  bar.addEventListener("mouseover", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (b) { if (b.dataset.i && PREVIEW.test(b.dataset.i)) preview(b.dataset.i); else endPreview(); }   // gaps between icons keep the current preview alive
  });
  bar.addEventListener("mouseleave", endPreview);
  bar.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b || !b.dataset.i) return;
    endPreview();   // the click confirms: back to the clean text, then apply for real (one undo step)
    apply(b.dataset.i); syncBar();   // the bar stays open until a click outside it
  });
  bar.addEventListener("mousedown", function (e) { e.preventDefault(); });
  function inSelRows(e) {   // v180: anywhere on the selected rows counts (line gaps and blank sides too)
    var bx = selBox(); return !!bx && e.clientY >= bx.top - 4 && e.clientY <= bx.bottom + 4;
  }
  function snapSelection() {
    var p = pos(); if (!p || p.c) return;
    var w = wholeWords(p); if (w.a[1] !== p.a[1] || w.b[1] !== p.b[1]) select(w.a, w.b);
  }
  /* ===== v214: drag & drop inside the text. A selected text (left button held on it) or a tag moves to the word start under the mouse.
     A plain click on a selection un-selects it; a right click while dragging cancels the move (and un-selects). ===== */
  var dd = null, ddT = 0, ddCtx = 0, ddOn = false, drop = el("div"), ghost = null;
  drop.id = "jn-drop"; scroller.insertBefore(drop, ed);
  function cmp(x, y) { return x[0] - y[0] || x[1] - y[1]; }
  function inSelBars(e) {   // the mouse is on the highlighted (selected) text
    for (var i = 0; i < sh.children.length; i++) { var r = sh.children[i].getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return true; }
    return false;
  }
  function caretAtPoint(x, y) {
    var r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    if (r) return [r.startContainer, r.startOffset];
    var c = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : null;
    return c ? [c.offsetNode, c.offset] : null;
  }
  function dropAt(x, y) {   // [line, offset] under the mouse, snapped to the start of the nearest word; null = not over the text
    var all = lines(), best = -1, bd = 1e9, i;
    for (i = 0; i < all.length; i++) {
      if (all[i].dataset.hide) continue;
      var r = all[i].getBoundingClientRect(); if (!r.height) continue;
      var d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) { bd = d; best = i; if (!d) break; }
    }
    if (best < 0) return null;
    var L = all[best], R = L.getBoundingClientRect(), pt = caretAtPoint(x, Math.max(R.top + 1, Math.min(R.bottom - 1, y))), off;
    if (!pt || !L.contains(pt[0])) off = lenOf(L);
    else {
      var c = pt[0], o = pt[1], tg = (c.nodeType === 3 ? c.parentNode : c).closest(".jtg");
      if (tg) { var tr = tg.getBoundingClientRect(); c = tg.parentNode; o = Array.prototype.indexOf.call(c.childNodes, tg) + (x > (tr.left + tr.right) / 2 ? 1 : 0); }
      off = offsetIn(L, c, o);
    }
    var s = textOf(L);
    if (inWord(s, off) && inWord(s, off - 1)) { while (off > 0 && inWord(s, off - 1)) off--; }   // inside a word -> its start
    else if (!inWord(s, off)) { var k = off; while (k < s.length && /\s/.test(s[k])) k++; off = k; }   // on a blank -> the next word start (or the line end)
    return [best, off];
  }
  function showDrop(t) {
    if (!t) { drop.style.display = "none"; return; }
    var L = lines()[t[0]], pt = pointAt(L, t[1]), r = document.createRange(); r.setStart(pt[0], pt[1]); r.collapse(true);
    var b = r.getClientRects()[0], lr = L.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
    if (!b || !b.height) b = { left: t[1] ? lr.right : lr.left, top: lr.top, height: Math.min(lr.height, fs * 1.6) };
    drop.style.cssText = "display:block;left:" + (b.left - sr.left + scroller.scrollLeft - 1) + "px;top:" + (b.top - sr.top + scroller.scrollTop) + "px;height:" + b.height + "px";
  }
  function endDrag() {
    document.removeEventListener("mousemove", ddMove, true); document.removeEventListener("mouseup", ddUp, true);
    cancelAnimationFrame(ddT); ddT = 0; ddOn = false; dd = null;
    drop.style.display = "none"; scroller.classList.remove("jn-mv", "jn-cp");
    if (ghost) { ghost.remove(); ghost = null; }
  }
  function ddMove(e) {
    if (!dd) return;
    if (!(e.buttons & 1)) return endDrag();   // the button was released outside the window
    dd.mx = e.clientX; dd.my = e.clientY;
    if (!ddOn) {
      if (Math.abs(e.clientX - dd.x) + Math.abs(e.clientY - dd.y) < 5) return;
      ddOn = true; scroller.classList.add(dd.copy ? "jn-cp" : "jn-mv"); bar.style.display = "none";
      if (dd.tag) { ghost = dd.tag.cloneNode(true); var gx = ghost.querySelector(".jtx"); if (gx) gx.remove(); ghost.classList.remove("jt-on"); ghost.classList.add("jn-ghost"); document.body.appendChild(ghost); }
    }
    if (ghost) { ghost.style.left = (e.clientX + 8) + "px"; ghost.style.top = (e.clientY + 6) + "px"; }
    if (!ddT) ddT = requestAnimationFrame(ddFrame);
  }
  function ddFrame() {
    ddT = 0; if (!dd || !ddOn) return;
    var sr = scroller.getBoundingClientRect(), y = dd.my, z = 30;
    if (dd.mx >= sr.left && dd.mx <= sr.right && y > sr.top - 50 && y < sr.bottom + 50) {   // edge of the panel: the text scrolls
      var v = y < sr.top + z ? y - sr.top - z : y > sr.bottom - z ? y - sr.bottom + z : 0;
      if (v) { scroller.scrollTop += Math.max(-24, Math.min(24, v / 2)); ddT = requestAnimationFrame(ddFrame); }
      var t = dropAt(dd.mx, Math.max(sr.top + 2, Math.min(sr.bottom - 2, y))), ok = !!t;
      if (ok && dd.p) ok = dd.copy ? cmp(t, dd.p.a) <= 0 || cmp(t, dd.p.b) >= 0 : cmp(t, dd.p.a) < 0 || cmp(t, dd.p.b) > 0;   // not inside the text itself (v257: a copy may touch its edges)
      if (ok && dd.tag && !dd.copy) { var ln = lineOf(dd.tag), t0 = offsetIn(ln, dd.tag.parentNode, Array.prototype.indexOf.call(dd.tag.parentNode.childNodes, dd.tag)); ok = !(t[0] === lines().indexOf(ln) && (t[1] === t0 || t[1] === t0 + 1)); }
      dd.t = ok ? t : null;
    } else dd.t = null;
    showDrop(dd.t);
  }
  function ddUp(e) {
    if (e.button !== 0 || !dd) return;
    var d = dd, on = ddOn; endDrag();
    if (!on) { if (d.p) { var c = caretAtPoint(e.clientX, e.clientY); if (c && ed.contains(c[0])) { var r = document.createRange(); r.setStart(c[0], c[1]); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); } else sel.collapseToEnd(); paintSoon(); } return; }   // a click on the selection un-selects it
    if (!d.t || !ed.isContentEditable) return;
    if (d.tag) moveTag(d.tag, d.t, d.copy); else moveText(d.p, d.t, d.copy);
  }
  function moveTag(g, t, copy) {   // v257: copy = Alt+drag
    var all = lines(), pt = pointAt(all[t[0]], t[1]), mk = el("i"), r = document.createRange();
    checkpoint();
    r.setStart(pt[0], pt[1]); r.collapse(true); r.insertNode(mk);   // a marker keeps the target while the tag leaves its old place
    if (copy) {
      var src = el("div"), dup = el("div"); src.appendChild(g.cloneNode(true)); clean(src, dup); g = dup.firstChild;
    } else {
      var p0 = g.previousSibling, x = g.nextSibling;
      g.remove();
      var after = x ? x.textContent : "";
      if (p0 && p0.nodeType === 3 && /[ \u00a0]$/.test(p0.data) && (!after || /^\s/.test(after))) p0.data = p0.data.slice(0, -1);   // no blank left behind where it was
    }
    function ch(n, last) { var tx = n && n.nodeType === 3 ? n.data : n && n.nodeType === 1 && !n.classList.contains("jtg") ? n.textContent : ""; return tx ? tx[last ? tx.length - 1 : 0] : ""; }
    var pc = ch(mk.previousSibling, true), nc = ch(mk.nextSibling, false);
    mk.replaceWith(g);
    if (pc && !/[\s(\[{«"]/.test(pc)) g.before(" ");
    if (nc && !/\s/.test(nc) && inWord(nc, 0)) g.after(" ");
    if (copy) [["previousSibling", "before"], ["nextSibling", "after"]].forEach(function (k) { var n = g[k[0]]; if (n && n.nodeType === 1 && n.classList.contains("jtg")) g[k[1]](" "); });   // v257
    refresh(); caretAfter(g); emit();
  }
  function moveText(p, t, copy) {   // cut (v257: or copy) + paste of the selected text (tags travel with it)
    var all = lines(), nodes = [], a = p.a, b = p.b, i;
    select(a, b);
    for (i = a[0]; i <= b[0]; i++) {
      var c = all[i].cloneNode(true);
      if (i === b[0]) tailOf(c, b[1]);
      if (i === a[0]) c.replaceChildren(tailOf(c, a[1]));
      var d = el("div"); clean(c, d); copyAttrs(c, d); nodes.push(d);
    }
    checkpoint();
    var dst = t.slice();
    if (copy) select(t);
    else {
    deleteSel(true);
    var q = pointAt(lines()[a[0]], a[1]), cut = false;
    if (q[0].nodeType === 3 && q[1] > 0 && q[1] < q[0].length && /[ \u00a0]/.test(q[0].data[q[1] - 1]) && /[ \u00a0]/.test(q[0].data[q[1]])) { q[0].deleteData(q[1] - 1, 1); cut = true; }   // no double blank where the text left
    dst = cmp(t, a) <= 0 ? t.slice() : t[0] === b[0] ? [a[0], a[1] + t[1] - b[1]] : [t[0] - (b[0] - a[0]), t[1]];
    if (cut && dst[0] === a[0] && dst[1] >= a[1] && cmp(t, a) > 0) dst[1]--;
    }
    var s = textOf(lines()[dst[0]]), pc = s[dst[1] - 1], nc = s[dst[1]], f = textOf(nodes[0])[0], l = textOf(nodes[nodes.length - 1]).slice(-1);
    if (pc && !/[\s(\[{«"]/.test(pc) && f && !/\s/.test(f)) nodes[0].insertBefore(document.createTextNode(" "), nodes[0].firstChild);   // the moved words keep a blank to their neighbours
    if (nc && inWord(s, dst[1]) && l && !/\s/.test(l)) nodes[nodes.length - 1].appendChild(document.createTextNode(" "));
    select(dst); insertNodes(nodes);
    var e = pos(); if (e) select(dst, e.a);
    H.pasted(); emit();
  }
  ed.addEventListener("mousedown", function (e) {
    if (e.button !== 0 || e.detail > 1 || e.ctrlKey || e.shiftKey || e.metaKey || !ed.isContentEditable) return;
    var tg = e.target.closest && e.target.closest(".jtg"), p = null;
    if (tg) {
      if (e.target.closest(".jtx")) return;   // the X still deletes
      var sp = pos();   // v215: a tag inside the current selection drags the whole selection (text + tags)
      if (sp && !sp.c) { var tl = lineOf(tg), ti = lines().indexOf(tl), t0 = offsetIn(tl, tg.parentNode, Array.prototype.indexOf.call(tg.parentNode.childNodes, tg)); if (cmp([ti, t0], sp.a) >= 0 && cmp([ti, t0 + 1], sp.b) <= 0) { p = sp; tg = null; } }
    }
    else { p = pos(); if (!p || p.c || !inSelBars(e)) return; }
    e.preventDefault();   // a tag click does nothing; a selection keeps its highlight while it is dragged
    dd = { x: e.clientX, y: e.clientY, mx: e.clientX, my: e.clientY, tag: tg, p: p, t: null, copy: e.altKey }; ddOn = false;
    document.addEventListener("mousemove", ddMove, true); document.addEventListener("mouseup", ddUp, true);
  });
  document.addEventListener("mousedown", function (e) {   // right button while dragging: cancel (and un-select)
    if (!dd) { if (e.button === 2) ddCtx = 0; return; }
    if (e.button !== 2) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var txt = !!dd.p; ddCtx = Date.now(); endDrag();
    if (txt && sel.rangeCount) { sel.collapseToEnd(); paintSoon(); }
  }, true);
  document.addEventListener("contextmenu", function (e) {   // the menu of that cancelling right click never opens
    if (!dd && !(ddCtx && Date.now() - ddCtx < 3000)) return;
    ddCtx = 0; e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener("keydown", function (e) { if (dd && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); endDrag(); } }, true);
  window.addEventListener("blur", function () { if (dd) endDrag(); });

  ed.addEventListener("mousedown", function (e) { if (e.button === 2) { var q = pos(); rcHad = !!(q && !q.c); if (rcHad && inSelRows(e)) e.preventDefault(); } });   // v180: the right click keeps the selection
  ed.addEventListener("contextmenu", function (e) {
    if (!ed.isContentEditable) return;
    var hl = lineOf(e.target), head = !!(hl && hl.dataset.h && lenOf(hl));   // v176: right click on a heading selects its title
    if (head) { var i = lines().indexOf(hl); select([i, 0], [i, lenOf(hl)]); }
    var p = pos();
    if (!p || p.c) return;   // nothing selected: normal browser menu
    var over = head || inSelRows(e);
    if (!over || !target()) return;
    e.preventDefault(); snapSelection();
    openBarNear(e.clientX);
  });
  ed.addEventListener("mouseup", function (e) { if (e.button === 0) setTimeout(snapSelection, 0); });
  ed.addEventListener("keyup", function (e) { if (/^(Arrow|Home|End|Page)/.test(e.key)) { bar.style.display = "none"; escapeSpan = null; } });
  document.addEventListener("mousedown", function (e) { if (bar.style.display === "block" && !e.target.closest("#jn-bar")) closeAll(); });
  var barWasOpen = false;   // while the bar is open, a right click anywhere closes it and un-selects the text
  document.addEventListener("mousedown", function (e) { if (e.button === 2) barWasOpen = bar.style.display === "block"; }, true);
  document.addEventListener("contextmenu", function (e) {
    var open = barWasOpen || bar.style.display === "block"; barWasOpen = false;
    if (!open) return;
    e.preventDefault(); e.stopPropagation();
    closeAll();
    if (sel.rangeCount) sel.collapseToEnd();
    paintSoon();
  }, true);
  window.addEventListener("resize", closeAll); scroller.addEventListener("scroll", function () { if (bar.style.display === "block") closeAll(); });

  /* ================= events ================= */
  var composing = false, enterHeld = false;   // a held-down Enter key only adds lines
  ed.addEventListener("beforeinput", function (e) {
    var t = e.inputType;
    if (t !== "insertParagraph") lastEnter.t = 0;   // v177
    if (t === "historyUndo" || t === "historyRedo") { e.preventDefault(); return t === "historyUndo" ? travel(undo, redo) : travel(redo, undo); }
    if (composing || e.isComposing) return;
    if (/^format/.test(t)) return e.preventDefault();
    var p = pos(); if (!p) return;
    bar.style.display = "none";
    if (t === "insertParagraph" || t === "insertLineBreak") { e.preventDefault(); checkpoint(); newLine(t === "insertLineBreak"); return emit(); }
    if (/^delete/.test(t)) {
      if (!p.c) { e.preventDefault(); checkpoint(); deleteSel(); return emit(); }
      if (edgeDelete(/Backward/.test(t))) { e.preventDefault(); return emit(); }
      if (guardTags(e)) return;
      return checkpoint(true);
    }
    if (/^insert(Text|ReplacementText)$/.test(t)) {
      checkpoint(p.c && e.data !== " ");
      if (!p.c && t === "insertText") { e.preventDefault(); deleteSel(); insertText(e.data); refreshKeepCaret(); autoformat(e.data); emit(); }
      else if (escapeSpan && t === "insertText") {   // the first character typed after ** ** / ~~ ~~ ... leaves the styled span
        var r = sel.getRangeAt(0);
        if (escapeSpan.isConnected && escapeSpan.contains(r.startContainer)) {
          e.preventDefault(); r.setStartAfter(escapeSpan); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); insertText(e.data); refreshKeepCaret(); emit();
        }
        escapeSpan = null;
      }
    }
  });
  function guardTags(e) {   // v214: Backspace / Delete (also by word) leaves trade tags alone; true = the event was handled here
    var q = e.getTargetRanges ? e.getTargetRanges()[0] : null;
    if (!q || !ed.contains(q.startContainer) || !ed.contains(q.endContainer) || !ed.querySelector('.jtg[data-n^="TR:"],.jtg[data-n^="TX:"]')) return false;
    var r = document.createRange(); r.setStart(q.startContainer, q.startOffset); r.setEnd(q.endContainer, q.endOffset);
    var hit = Array.prototype.some.call(ed.querySelectorAll(".jtg"), function (t) { return locked(t) && r.intersectsNode(t); });
    if (!hit) return false;
    e.preventDefault();
    var n = 0; (function w(x) { Array.prototype.forEach.call(x.childNodes, function (c) { if (c.nodeType === 3) n += c.length; else if (c.nodeType === 1) { if (c.classList.contains("jtg")) { if (!locked(c)) n++; } else w(c); } }); })(r.cloneContents());
    if (!n) return true;   // only trade tags in the way: nothing to delete
    checkpoint(); sel.removeAllRanges(); sel.addRange(r); deleteSel(); emit(); return true;
  }
  function refreshKeepCaret() {   // only rebuild when needed, so typing never moves the caret
    var p = pos(); if (!p) return;
    var bad = ed.querySelector("font, [style]") || Array.prototype.some.call(ed.childNodes, function (n) { return n.nodeName !== "DIV"; });
    if (bad) { normalize(); select(p.a, p.b); }
    var l = lines()[p.a[0]];
    if (ed.querySelector("[data-q],[data-l=x]")) dirs(lines());
    if (l) { if (lenOf(l)) Array.prototype.forEach.call(l.querySelectorAll(":scope > br"), function (x) { x.remove(); }); else if (!l.querySelector("br")) l.appendChild(el("br")); }
    placeholder();
  }
  ed.addEventListener("input", function (e) { if (e.isTrusted && !composing) { refreshKeepCaret(); if (e.data && e.data.length === 1) autoformat(e.data); } });
  ed.addEventListener("compositionstart", function () { checkpoint(); var p = pos(); if (p && !p.c) { deleteSel(); emit(); } composing = true; });
  ed.addEventListener("compositionend", function (e) { composing = false; refreshKeepCaret(); autoformat(e.data && e.data.length === 1 ? e.data : ""); });

  ed.addEventListener("keydown", function (e) {   // on the editor itself: journal.js stops the keydown from reaching the document
    if (e.key === "Enter") enterHeld = e.repeat;
    var cx = items.length && items[at] && items[at][2], k = e.key;   // v214: cx = submenu of the highlighted item
    if (items.length && (/^(ArrowUp|ArrowDown|Enter|Tab|Escape)$/.test(k) || (cx && k === "ArrowRight") || (sub >= 0 && k === "ArrowLeft"))) {
      e.preventDefault(); e.stopPropagation();
      if (k === "Escape") { if (sub >= 0) { sub = -1; drawMenu(); } else hideMenu(); }
      else if (k === "ArrowLeft") { sub = -1; drawMenu(); }
      else if (k === "ArrowRight" || (cx && sub < 0 && (k === "Enter" || k === "Tab"))) { sub = 0; drawMenu(); }
      else if (k === "ArrowUp" || k === "ArrowDown") {
        if (sub >= 0) sub = (sub + (k === "ArrowUp" ? cx.length - 1 : 1)) % cx.length; else at = (at + (k === "ArrowUp" ? items.length - 1 : 1)) % items.length;
        drawMenu();
      } else pick(at, sub >= 0 ? sub : undefined);
      return;
    }
    if (e.key === "Escape" && bar.style.display === "block") { closeAll(); e.stopPropagation(); return; }
    endPreview();
    if (e.isComposing || !(e.ctrlKey || e.metaKey)) return;
    var c = e.code, f = null;   // e.code: shortcuts work on the Persian keyboard layout too
    if (e.altKey && /^Digit[012]$/.test(c)) f = function () { block(c === "Digit0" ? "p" : "h" + c[5]); };
    else if (c === "KeyZ") f = e.shiftKey ? function () { travel(redo, undo); } : function () { travel(undo, redo); };
    else if (c === "KeyY") f = function () { travel(redo, undo); };
    else if (c === "KeyB") f = function () { inline("b"); };
    else if (c === "KeyU") f = function () { inline("u"); };
    else if (c === "KeyI") f = function () {};
    else if (c === "KeyX" && e.shiftKey) f = function () { inline("s"); };
    else if (c === "KeyH" && e.shiftKey) f = function () { inline("h-yellow"); };
    else if (c === "Digit0") f = function () { setFs(FS_DEF); };
    if (f) { e.preventDefault(); f(); }
  });

  /* ---- copy / cut / paste: only text and tags travel ---- */
  function copy(e, cut) {
    var p = pos(); if (!p || p.c) return;
    e.preventDefault();
    var all = lines(), out = [], html = el("div");
    for (var i = p.a[0]; i <= p.b[0]; i++) {
      var c = all[i].cloneNode(true);
      if (i === p.b[0]) tailOf(c, p.b[1]);
      if (i === p.a[0]) c.replaceChildren(tailOf(c, p.a[1]));
      html.appendChild(c);
      var x = c.cloneNode(true); Array.prototype.forEach.call(x.querySelectorAll(".jtx"), function (n) { n.remove(); });
      var d = c.dataset;
      out.push(d.hr ? "---" : (d.q ? "> " : "") + (d.h ? (d.h === "1" ? "# " : "## ") : d.l === "n" ? (d.num || "1)") + " " : d.l === "b" ? "- " : d.l === "c" ? (d.done ? "[x] " : "[ ] ") : "") + x.textContent);
    }
    e.clipboardData.setData("text/plain", out.join("\n"));
    e.clipboardData.setData("text/x-journal", html.innerHTML);
    if (cut && ed.isContentEditable) { checkpoint(); deleteSel(); emit(); }
  }
  ed.addEventListener("copy", function (e) { copy(e, false); });
  ed.addEventListener("cut", function (e) { copy(e, true); });
  var RE_CLS = /^(b|u|s|[ch]-(gray|red|orange|yellow|green|blue|purple))$/;
  function clean(node, into) {   // whitelist: only text and tags survive a paste
    node.childNodes.forEach(function (n) {
      if (n.nodeType === 3) return into.append(n.data.replace(/​/g, ""));
      if (n.nodeType !== 1) return;
      if (n.classList.contains("jtg")) {
        var t = el("span", "jtg"); t.contentEditable = "false"; t.dataset.n = n.dataset.n || "";
        var a = el("span", "jtn"); a.textContent = (n.querySelector(".jtn") || n).textContent; var x = el("i", "jtx"); x.textContent = "×"; t.append(a, x); into.append(t);
      } else if (n.classList.contains("sc")) {
        var cl = Array.prototype.filter.call(n.classList, function (c) { return c === "sc" || RE_CLS.test(c); }).join(" "), sp = el("span", cl); clean(n, sp); if (sp.firstChild) into.append(sp);
      } else clean(n, into);
    });
  }
  function pasteData(dt) {
    var own = dt.getData("text/x-journal");
    if (own) {
      var doc = new DOMParser().parseFromString(own, "text/html");
      return insertNodes(Array.prototype.map.call(doc.body.children, function (l) { var d = el("div"); clean(l, d); copyAttrs(l, d); return d; }));
    }
    var text = dt.getData("text/plain");
    if (text) insertNodes(text.replace(/\r/g, "").split("\n").map(function (s) { var d = el("div"), m = markOf(s); if (s) d.append(s); if (m) mark(d, m); return d; }));
  }
  ed.addEventListener("paste", function (e) { e.preventDefault(); if (!ed.isContentEditable) return; checkpoint(); pasteData(e.clipboardData); H.pasted(); emit(); });
  ed.addEventListener("drop", function (e) { e.preventDefault(); });
  ed.addEventListener("dragstart", function (e) { e.preventDefault(); });

  /* ================= personal text size: Ctrl + wheel (everything inside the text is em based) ================= */
  function api() { return window.pywebview && window.pywebview.api; }
  function applyFs(v) { fs = v; ed.style.setProperty("--fs", fs.toFixed(2)); }
  function saveFs() {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      var v = +fs.toFixed(2), a = api();
      try { localStorage.setItem("jn-fs", String(v)); } catch (e) { /* best-effort */ }
      if (a && a.save_journal_text_size) { try { a.save_journal_text_size(v); } catch (e) { /* best-effort */ } }
    }, 400);
  }
  function setFs(v, quiet) {
    v = Math.max(FS_MIN, Math.min(FS_MAX, v)); if (v === fs) return;
    var ratio = scroller.scrollTop / Math.max(1, scroller.scrollHeight);
    applyFs(v); scroller.scrollTop = ratio * scroller.scrollHeight;
    paintSoon(); saveFs();
    if (!quiet) H.hint("Text size " + Math.round(fs / FS_DEF * 100) + "%");
  }
  (area || panel).addEventListener("wheel", function (e) {
    if (!e.ctrlKey) return;
    e.preventDefault(); closeAll(); setFs(fs - (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.01);
  }, { passive: false });
  (function initFs() {   // saved value: instant from localStorage, then the one Python saved (the WebView's localStorage is not reliable between launches)
    var v = NaN; try { v = parseFloat(localStorage.getItem("jn-fs")); } catch (e) { /* ignore */ }
    if (isFinite(v)) applyFs(Math.max(FS_MIN, Math.min(FS_MAX, v)));
    function ask() {
      var a = api(); if (!a || !a.get_journal_text_size) return false;
      a.get_journal_text_size().then(function (s) { if (typeof s === "number" && isFinite(s)) { applyFs(Math.max(FS_MIN, Math.min(FS_MAX, s))); paintSoon(); } }, function () { /* keep the local value */ });
      return true;
    }
    if (!ask()) window.addEventListener("pywebviewready", ask);
  })();
  if (document.fonts) document.fonts.ready.then(function () { ascCache = {}; paintSoon(); });
  /* v181: first launch - the journal fonts load lazily, so lines were measured with fallback fonts and the caret / highlights stayed shifted until a click.
     Load them at startup; whenever one finishes, re-measure and re-place the caret. */
  if (document.fonts && document.fonts.load) {
    ["400 14px VhLat90", "400 14px Vazirmatn", "600 14px JnHeadFa", "600 14px JnHeadLat"].forEach(function (f) { document.fonts.load(f, "Aa\u0627\u0628").catch(function () { /* missing font: fallback stays */ }); });
    document.fonts.addEventListener("loadingdone", function () {
      ascCache = {}; layout(); paintSoon();
      if (!composing && sel.rangeCount && sel.isCollapsed && ed.contains(sel.anchorNode)) { var r = sel.getRangeAt(0).cloneRange(); sel.removeAllRanges(); sel.addRange(r); }   // forces the native caret to be placed again
    });
  }

  /* v181: overlay scroll thumb - it floats over the right edge, so a long text no longer loses width to a scrollbar */
  var SB_PAD = 5, sbEl = el("div"), sbT = el("i"), sbRaf = 0; sbEl.id = "jn-sb"; sbEl.appendChild(sbT); scroller.parentNode.appendChild(sbEl);
  function sbUpdate() {
    var ch = scroller.clientHeight, sh = scroller.scrollHeight;
    if (!ch || sh <= ch + 1) { sbEl.style.display = "none"; return; }
    var av = ch - 2 * SB_PAD, th = Math.max(24, av * ch / sh);   // the thumb keeps a gap to the top / bottom edge, so it never looks like a line
    sbEl.style.display = "block"; sbT.style.height = th + "px";
    sbT.style.transform = "translateY(" + (SB_PAD + scroller.scrollTop / (sh - ch) * (av - th)) + "px)";
  }
  var sbHide = 0;
  scroller.addEventListener("scroll", function () {
    sbEl.classList.add("on"); clearTimeout(sbHide); sbHide = setTimeout(function () { sbEl.classList.remove("on"); }, 900);   // auto-hide when the scrolling stops
    if (!sbRaf) sbRaf = requestAnimationFrame(function () { sbRaf = 0; sbUpdate(); });
  }, { passive: true });
  sbT.addEventListener("pointerdown", function (e) {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation(); sbT.setPointerCapture(e.pointerId); sbEl.classList.add("drag");
    var y0 = e.clientY, s0 = scroller.scrollTop, ch = scroller.clientHeight, sh = scroller.scrollHeight, th = sbT.offsetHeight;
    function mv(ev) { scroller.scrollTop = s0 + (ev.clientY - y0) * (sh - ch) / Math.max(1, ch - 2 * SB_PAD - th); }
    function up() { sbT.removeEventListener("pointermove", mv); sbT.removeEventListener("pointerup", up); sbT.removeEventListener("pointercancel", up); sbEl.classList.remove("drag"); }
    sbT.addEventListener("pointermove", mv); sbT.addEventListener("pointerup", up); sbT.addEventListener("pointercancel", up);
  });
  sbEl.addEventListener("pointerdown", function (e) {   // click on the empty track: one page up / down
    if (e.target !== sbEl) return;
    e.preventDefault(); scroller.scrollTop += (e.clientY < sbT.getBoundingClientRect().top ? -0.9 : 0.9) * scroller.clientHeight;
  });

  App.JournalEditor = {
    bind: function (h) { Object.keys(h).forEach(function (k) { H[k] = h[k]; }); },
    load: load, refresh: refresh, tidy: tidy, checkpoint: checkpoint, lines: lines, lineOf: lineOf, deleteSel: deleteSel,
    caretAfter: caretAfter, touch: function () { refreshKeepCaret(); }
  };
})();
