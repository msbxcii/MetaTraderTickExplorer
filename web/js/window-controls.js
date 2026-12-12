// v55.4: custom frameless title bar controller with explicit dragging.
//
// The native OS window frame is gone (webview.create_window(frameless=True)
// in app.py); this file wires up its replacement, #custom-titlebar in
// index.html: minimize/maximize/close buttons, double-click-to-maximize on
// the drag strip, and the .resize-grip edge/corner hit-areas that stand in
// for the OS's native resize-by-edge (which frameless windows lose).
//
// Moving the window itself is NOT handled here - the ".pywebview-drag-region"
// class on .titlebar-drag is picked up natively by pywebview (see the
// DRAG_REGION_SELECTOR default and app.py's easy_drag=False comment), so no
// JS/py round-trip is needed just to drag the window around.
(function () {
  function api() {
    return window.pywebview && window.pywebview.api;
  }

  function callApi(method, ...args) {
    const a = api();
    if (!a || typeof a[method] !== "function") return Promise.resolve(undefined);
    return a[method](...args).catch(() => undefined);
  }

  function setMaximizeIcon(isMaximized) {
    const icon = document.getElementById("titlebar-maximize-icon");
    const btn = document.getElementById("titlebar-maximize");
    if (!icon || !btn) return;
    if (isMaximized) {
      // "Restore" glyph: two overlapping squares.
      icon.innerHTML =
        '<rect x="2.25" y="0.75" width="7" height="7" rx="0.4"/>' +
        '<rect x="0.75" y="2.25" width="7" height="7" rx="0.4" fill="var(--panel)"/>' +
        '<rect x="0.75" y="2.25" width="7" height="7" rx="0.4"/>';
      btn.title = "Restore";
    } else {
      icon.innerHTML = '<rect x="0.75" y="0.75" width="8.5" height="8.5" rx="0.4"/>';
      btn.title = "Maximize";
    }
  }

  // v151: full screen (F11 / button / Esc). Title bar hides; moving the mouse to the
  // top edge slides it back in; the window keeps covering the taskbar until exit.
  let fs = false;
  function setFullscreen(on) {
    on = !!on;
    if (on === fs) return;
    fs = on;
    document.body.classList.toggle("fs-mode", on);
    document.body.classList.remove("fs-reveal");
    const b = document.getElementById("titlebar-fs");
    if (b) b.title = on ? "Exit full screen (F11 / Esc)" : "Full screen (F11)";
    callApi("window_set_fullscreen", on);
  }
  function initFullscreen() {
    const b = document.getElementById("titlebar-fs");
    if (b) b.addEventListener("click", () => setFullscreen(!fs));
    document.addEventListener("mousemove", (e) => {
      if (!fs) return;
      const r = document.body.classList.contains("fs-reveal");
      if (!r && e.clientY <= 2) {
        const hd = document.querySelector("header");  // v151: cover the tool row exactly
        if (hd) document.body.style.setProperty("--fs-tb-h", hd.getBoundingClientRect().height + "px");
        document.body.classList.add("fs-reveal");
      } else if (r && e.clientY > parseFloat(document.body.style.getPropertyValue("--fs-tb-h") || 40) + 4) document.body.classList.remove("fs-reveal");
    }, { capture: true, passive: true });
    document.documentElement.addEventListener("mouseleave", () => {
      if (fs) document.body.classList.remove("fs-reveal");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "F11") { e.preventDefault(); setFullscreen(!fs); }
    }, true);
    window.addEventListener("keydown", (e) => {   // runs after the other Esc handlers
      if (e.key !== "Escape" || !fs || e.defaultPrevented) return;
      const t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (t && t.isContentEditable)) return;
      const A = window.App;
      if (A && ((A.currentTool && A.currentTool !== "cursor") || (A.MultiPanel && A.MultiPanel.isMaximized && A.MultiPanel.isMaximized()))) return;
      setFullscreen(false);
    });
  }

  function toggleMaximize() {
    if (fs) { setFullscreen(false); return; }
    callApi("window_toggle_maximize").then((isMaximized) => {
      if (typeof isMaximized === "boolean") setMaximizeIcon(isMaximized);
    });
  }

  function initButtons() {
    const min = document.getElementById("titlebar-minimize");
    const max = document.getElementById("titlebar-maximize");
    const close = document.getElementById("titlebar-close");
    const drag = document.getElementById("titlebar-drag");
    if (min) min.addEventListener("click", () => callApi("window_minimize"));
    const th = document.getElementById("titlebar-theme");  // v139 Update 2
    if (th) th.addEventListener("click", () => { if (window.App && App.CanvasSettings && App.CanvasSettings.toggleTheme) App.CanvasSettings.toggleTheme(); });
    if (max) max.addEventListener("click", toggleMaximize);
    if (close) close.addEventListener("click", () => callApi("window_close"));
  }

  // v136: the window is a normal native window (no topmost). Snap/Win+Arrows
  // can change its state, so keep the maximize icon in sync (debounced).
  function initMaximizeIconSync() {
    let t = null;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        callApi("window_is_maximized").then((m) => {
          if (typeof m === "boolean") setMaximizeIcon(m);
        });
      }, 150);
    });
  }

  // --- Window drag ----------------------------------------------------
  function initWindowDrag() {
    const drag = document.getElementById("titlebar-drag");
    if (!drag) return;

    drag.addEventListener("mousedown", (e) => {
      // Left button only; the titlebar controls live outside this element.
      if (e.button !== 0) return;
      e.preventDefault();
      if (fs) return;  // v151
      // v136: double-click maximizes; single press uses the native move loop
      // (Snap, FancyZones), with the manual drag below as fallback.
      if (e.detail >= 2) { toggleMaximize(); return; }
      callApi("window_native_drag").then((ok) => {
        if (ok !== true) manualDrag(e);
      });
    });


    function manualDrag(e) {
      const startX = e.screenX;
      const startY = e.screenY;
      let pending = null;
      let rafId = null;

      callApi("window_drag_begin");

      function flush() {
        rafId = null;
        if (!pending) return;
        const { dx, dy } = pending;
        callApi("window_drag_move", dx, dy);
      }

      function onMove(ev) {
        if (!(ev.buttons & 1)) { onUp(); return; }  // v137: lost mouseup
        pending = { dx: ev.screenX - startX, dy: ev.screenY - startY };
        if (rafId === null) rafId = requestAnimationFrame(flush);
      }

      function onUp() {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (pending) {
          callApi("window_drag_move", pending.dx, pending.dy);
        }
        callApi("window_drag_end");
      }

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    }
  }

  // --- Resize grips ---------------------------------------------------
  // Frameless windows lose native edge/corner resizing, so each
  // .resize-grip strip drives it manually: on mousedown we snapshot the
  // window's geometry (window_resize_begin), then on every throttled
  // mousemove we send the cumulative screen-pixel delta plus which edge is
  // being dragged (window_resize_move) - chart_bridge.py computes the new
  // absolute geometry from that fixed baseline so the drag never drifts.
  function initResizeGrips() {
    const grips = document.querySelectorAll(".resize-grip");
    grips.forEach((grip) => {
      grip.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const edge = grip.getAttribute("data-edge");
        callApi("window_native_drag", edge).then((ok) => {
          if (ok !== true) manualResize(e, edge);
        });
      });
    });

    function manualResize(e, edge) {
        const startX = e.screenX;
        const startY = e.screenY;
        let pending = null;
        let rafId = null;

        callApi("window_resize_begin");

        function flush() {
          rafId = null;
          if (!pending) return;
          const { dx, dy } = pending;
          callApi("window_resize_move", edge, dx, dy);
        }

        function onMove(ev) {
          if (!(ev.buttons & 1)) { onUp(); return; }  // v137: lost mouseup
          pending = { dx: ev.screenX - startX, dy: ev.screenY - startY };
          if (rafId === null) rafId = requestAnimationFrame(flush);
        }

        function onUp() {
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
          if (rafId !== null) cancelAnimationFrame(rafId);
          callApi("window_resize_end");
        }

        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
    }
  }

  function init() {
    initButtons();
    initWindowDrag();
    initMaximizeIconSync();
    initResizeGrips();
    initFullscreen();  // v151
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
