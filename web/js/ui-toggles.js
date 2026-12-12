// =============================================================================
// ui-toggles.js - v166: remembers the titlebar On/Off switches (News line,
// Sessions) across app restarts. Saved by Python (ChartBridge.save_ui_toggle ->
// output/canvas_settings/ui_toggles.json) because the WebView's localStorage is
// not reliable between launches; localStorage stays as the instant/dev fallback.
//   App.UiToggles.bind(name, localKey, apply)  -> apply(off) now (local value),
//       and again once the saved value arrives from Python.
//   App.UiToggles.save(name, localKey, off)
// =============================================================================
(function () {
  "use strict";
  var App = window.App || (window.App = {});
  var cache = null, waiters = [], asking = false;

  function api() { return window.pywebview && window.pywebview.api; }
  function readLocal(k) { try { return localStorage.getItem(k) === "1"; } catch (e) { return false; } }

  function fetchSaved(cb) {
    if (cache) { cb(cache); return; }
    waiters.push(cb);
    if (asking) return;
    var go = function () {
      var a = api();
      if (!a || !a.get_ui_toggles) return false;
      asking = true;
      a.get_ui_toggles().then(function (d) { cache = d && typeof d === "object" ? d : {}; }, function () { cache = {}; })
        .then(function () { var w = waiters; waiters = []; w.forEach(function (f) { f(cache); }); });
      return true;
    };
    if (!go()) window.addEventListener("pywebviewready", go);
  }

  App.UiToggles = {
    bind: function (name, localKey, apply) {
      apply(readLocal(localKey));
      fetchSaved(function (d) {
        if (Object.prototype.hasOwnProperty.call(d, name)) apply(!!d[name]);
      });
    },
    save: function (name, localKey, off) {
      try { localStorage.setItem(localKey, off ? "1" : "0"); } catch (e) { /* ignore */ }
      if (cache) cache[name] = !!off;
      var a = api();
      if (a && a.save_ui_toggle) a.save_ui_toggle(name, !!off).catch(function () {});
    }
  };
})();
