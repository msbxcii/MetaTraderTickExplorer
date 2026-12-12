// =============================================================================
// version-history.js - v134: the Setting panel's "Version History" tab.
// Renders window.VERSION_HISTORY (version-history-data.js, newest first) as a
// tree: version -> update -> bullet lines. Built once on first open; clicking
// a version or update only toggles a CSS class (no re-render).
//
// v135: English / Persian switch (button pair in the Setting header).
//   - Every text node carries data-k; switching language only swaps textContent,
//     so the tree is never rebuilt.
//   - Animation: 1) all open nodes collapse, 2) direction (dir) and text are
//     swapped and the dots / version numbers / badge / arrows / vertical line
//     slide from their old side to the new one (FLIP, transform only).
//   - Persian text comes from each update's `fa` field ({t, b}). Its bullet
//     list may be shorter than the English one; spare <li> stay empty (hidden).
//   - The chosen language is remembered (localStorage, failures ignored).
// =============================================================================

(function () {
  "use strict";

  var App = window.App;
  var treeEl = document.getElementById("vh-tree");
  if (!treeEl) return;

  var langBox = document.getElementById("vh-lang");
  var STORE_KEY = "vh-lang";

  var built = false;
  var lang = "en";
  var busy = false;
  var timer = null;

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function node(cls, head, body, pre) {
    return '<li class="' + cls + '">' + (pre || "") + head +
      '<div class="vh-exp"><div>' + body + "</div></div></li>";
  }

  function build() {
    var data = window.VERSION_HISTORY || [];
    var html = [];
    for (var i = 0; i < data.length; i++) {
      var v = data[i];
      var ups = [];
      for (var j = 0; j < v.updates.length; j++) {
        var u = v.updates[j];
        var nb = Math.max(u.b.length, u.fa && u.fa.b ? u.fa.b.length : 0);
        var items = [];
        for (var k = 0; k < nb; k++) items.push('<li data-k="' + i + "," + j + "," + k + '"></li>');
        ups.push(node("vh-up",  // v139: all closed by default
          '<button type="button" class="vh-up-head"><span data-k="' + i + "," + j +
          '"></span><span class="vh-chev"></span></button>',
          '<ul class="vh-items">' + items.join("") + "</ul>"));
      }
      html.push(node("vh-ver",
        '<button type="button" class="vh-ver-head"><span class="vh-dot"></span>' +
        '<span class="vh-name">v' + esc(v.v) + "</span>" +
        (i === 0 ? '<span class="vh-badge" data-k="badge"></span>' : "") +
        '<span class="vh-chev"></span></button>',
        '<ul class="vh-ups">' + ups.join("") + "</ul>",
        '<span class="vh-vline"></span>'));
    }
    treeEl.innerHTML = html.join("");
  }

  function applyText(l) {
    var data = window.VERSION_HISTORY || [];
    var els = treeEl.querySelectorAll("[data-k]");
    for (var n = 0; n < els.length; n++) {
      var el = els[n];
      var k = el.getAttribute("data-k");
      if (k === "badge") {
        el.textContent = l === "fa" ? "\u062c\u062f\u06cc\u062f\u062a\u0631\u06cc\u0646" : "Latest";
        continue;
      }
      var p = k.split(",");
      var u = data[+p[0]].updates[+p[1]];
      var src = (l === "fa" && u.fa) ? u.fa : u;
      el.textContent = p.length === 2 ? src.t : (src.b[+p[2]] || "");
    }
  }

  function setLangButtons(l) {
    if (!langBox) return;
    var btns = langBox.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("active", btns[i].getAttribute("data-l") === l);
    }
  }

  function setLangInstant(l) {
    lang = l;
    treeEl.dir = l === "fa" ? "rtl" : "ltr";
    treeEl.classList.toggle("fa", l === "fa");
    applyText(l);
    setLangButtons(l);
  }

  function flip(l) {
    var els = [].slice.call(treeEl.querySelectorAll(".vh-vline, .vh-dot, .vh-name, .vh-badge, .vh-ver-head > .vh-chev"));
    var first = els.map(function (el) { return el.getBoundingClientRect().left; });
    lang = l;
    treeEl.dir = l === "fa" ? "rtl" : "ltr";
    treeEl.classList.toggle("fa", l === "fa");
    applyText(l);
    els.forEach(function (el, i) {
      var dx = first[i] - el.getBoundingClientRect().left;
      if (!dx) return;
      el.style.transition = "none";
      el.style.transform = "translateX(" + dx + "px)";
    });
    void treeEl.offsetWidth;
    els.forEach(function (el) {
      if (!el.style.transform) return;
      el.style.transition = "transform .42s cubic-bezier(.4,0,.2,1)";
      el.style.transform = "";
    });
    timer = setTimeout(function () {
      els.forEach(function (el) { el.style.transition = ""; });
      busy = false;
      timer = null;
    }, 460);
  }

  function switchLang(l) {
    if (busy || l === lang) return;
    busy = true;
    setLangButtons(l);
    try { localStorage.setItem(STORE_KEY, l); } catch (e) { /* ignore */ }
    var open = treeEl.querySelectorAll(".open");
    for (var i = 0; i < open.length; i++) open[i].classList.remove("open");
    timer = setTimeout(function () { flip(l); }, open.length ? 300 : 0);
  }

  treeEl.addEventListener("click", function (evt) {
    var btn = evt.target.closest(".vh-ver-head, .vh-up-head");
    if (btn && treeEl.contains(btn)) btn.parentNode.classList.toggle("open");
  });

  if (langBox) {
    langBox.addEventListener("click", function (evt) {
      var b = evt.target.closest("button");
      if (b && langBox.contains(b)) switchLang(b.getAttribute("data-l"));
    });
  }

  // v169: open branches + scroll position are kept while the app runs (plain variables, nothing
  // saved to disk, so every new launch starts collapsed). The tree is built once and only hidden.
  var panes = document.querySelector("#settings-backdrop .settings-panes");
  var savedTop = 0, tracking = false;
  if (panes) panes.addEventListener("scroll", function () { if (tracking) savedTop = panes.scrollTop; }, { passive: true });

  App.VersionHistory = {
    activate: function () {
      if (!built) {
        built = true;
        build();
        var saved = "en";
        try { saved = localStorage.getItem(STORE_KEY) === "fa" ? "fa" : "en"; } catch (e) { /* ignore */ }
        setLangInstant(saved);
      }
      if (langBox) langBox.style.display = "flex";
      if (panes) panes.scrollTop = savedTop;   // v169: back to where the reader left off
      tracking = true;
    },
    deactivate: function () {
      tracking = false;
      if (langBox) langBox.style.display = "none";
    },
  };
})();
