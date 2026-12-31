# -*- coding: utf-8 -*-
import ctypes
import json
import os
import sqlite3
import sys
import threading
import time
from datetime import datetime

import numpy as np
import webview

from logger_setup import current_log_path, SessionLogBuffer
import block_codec  # v257
import candle_aggregator
import candle_blocks as cb  # v221: aggregates over hot + compressed candles
import candle_cache
import virtual_tf  # v234
import range_tf  # v248
import migrate_to_blocks  # v223
import db_upgrade  # v228
import symbol_manager
from replay_store import ReplayStore  # v269
import tick_store
import ui_scale  # v104
import win_drag  # v104: cursor position for zoom-independent drag/resize
from runtime_paths import PROJECT_ROOT as _PROJECT_ROOT, RESOURCE_ROOT as _RESOURCE_ROOT
from config import (
    OUTPUT_DIR,
    CHART_TIMEFRAMES_SECONDS,
    CHART_INITIAL_CANDLES,
    CHART_LAZY_LOAD_CHUNK,
    LOG_PANEL_INITIAL_BYTES,
)

# v61.1: how many of the newest live candles (per timeframe) the window process
# keeps in RAM as a "live overlay" - see ChartBridge.ingest_live_candles().
# The candle cache is only flushed every CANDLE_CACHE_REFRESH_INTERVAL_SECONDS,
# so the overlay only has to cover a few flush intervals; 512 candles is
# ~8.5 minutes of 1s candles (the densest timeframe) and a few KB of RAM.
_LIVE_OVERLAY_MAX_PER_TF = 512

# v66.4: the Setting panel's About tab reads its body text straight from this
# Markdown file (web/About.md) rather than from any hardcoded HTML, so the
# text can be edited without touching index.html - see get_about_text() below
# and web/js/about-panel.js, which renders the returned Markdown client-side.
_ABOUT_MD_PATH = os.path.join(_RESOURCE_ROOT, "web", "About.md")


def _empty_connection():
    """v232: empty in-RAM database used while no symbol is selected."""
    conn = sqlite3.connect(":memory:", check_same_thread=False, isolation_level=None)
    candle_cache.ensure_schema(conn)
    return conn


def _open_readonly_connection(db_path):
    """(v57 Update 2) Open the read-only connection ChartBridge uses for
    every query the frontend triggers, with a page cache
    sized for a data file that can now legitimately hold hundreds of days
    of 1-second candles - the sqlite3 default page cache (2MB) meant even
    an already-bounded, indexed read could still fault a lot of pages back
    in from disk on a large file. Purely a disk-I/O smoothing measure, on
    top of (not a replacement for) the _build_recent_hybrid() fix in this
    module that removes the unbounded read/merge itself."""
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, check_same_thread=False)
    try:
        conn.execute("PRAGMA cache_size = -40000")  # ~40 MB page cache
        conn.execute("PRAGMA mmap_size = 0")  # v271-d: a mapping stops Windows from shrinking the file
        conn.execute("PRAGMA temp_store = MEMORY")
        conn.execute("PRAGMA schema_version").fetchone()  # v230: creates -wal/-shm
        tick_store.hide_wal_sidecars(str(db_path))
    except Exception:
        pass
    return conn


def _candles_to_dicts(candles, limit):
    if limit and len(candles) > limit:
        candles = candles[-limit:]
    return [
        {
            "time": c.bucket_start_ms // 1000,
            "open": c.open,
            "high": c.high,
            "low": c.low,
            "close": c.close,
        }
        for c in candles
    ]


def _pack_window(window):
    """v229: lossless integer deltas; returns the input unchanged if that is not exact."""
    rows = window["before"] + window["after"]
    if not rows:
        return window
    values = np.array([(c["open"], c["high"], c["low"], c["close"]) for c in rows], dtype=np.float64)
    for digits in range(9):
        scale = 10 ** digits
        scaled = np.rint(values * scale)
        if np.array_equal(scaled / scale, values):
            break
    else:
        return window
    q = scaled.astype(np.int64)
    out = np.empty((len(rows), 5), dtype=np.int64)
    out[:, 0] = np.diff(np.array([c["time"] for c in rows], dtype=np.int64), prepend=0)
    out[:, 1] = q[:, 0] - np.concatenate(([0], q[:-1, 3]))
    out[:, 2:] = q[:, 1:] - q[:, :1]
    return {"p": out.ravel().tolist(), "s": scale, "n": len(window["before"]),
            "target_time": window["target_time"]}


# ----------------------------------------------------------------------
# v53.1: raw Win32 geometry helpers for the custom frameless title bar's
# maximize/restore and resize-grip support (see ChartBridge.window_* below).
#
# Why not just use pywebview's own Window.move()/resize()? Because on the
# WinForms backend a frameless window's Window.x/y/width/height getters
# just echo back whatever was last *set* through pywebview, rather than
# re-querying the OS - so any attempt to self-calibrate against a DWM/
# resize-border offset by reading those properties back reads the same
# numbers we just wrote and "corrects" nothing (this is exactly the bug
# the user kept seeing: the close button still sat a hair inside the
# right edge with only a sliver of gap on the left). Going straight to
# GetWindowRect/SetWindowPos on the actual HWND gives the OS's real,
# current pixel geometry and sets it with pixel-perfect precision,
# sidestepping that whole layer.
# ----------------------------------------------------------------------
_IS_WINDOWS = sys.platform == "win32"

if _IS_WINDOWS:
    import ctypes.wintypes as _wintypes

    # v53.2: on 64-bit Windows, HWND/HMONITOR are 64-bit pointers. Without
    # explicit argtypes/restypes, ctypes assumes plain 32-bit c_int for
    # every arg and return value of a windll function, which silently
    # truncates those pointers - this was the real cause of maximize
    # suddenly doing *nothing* the moment MonitorFromWindow's return value
    # (an HMONITOR) got threaded through GetMonitorInfoW: the truncated
    # handle is invalid, the call fails, and the surrounding try/except
    # swallowed it into a debug-log line the user never saw. Declaring the
    # real prototypes below fixes that at the root instead of guessing at
    # symptoms again.
    # v137: PRIVATE handle (see win_drag.py): ctypes.windll.user32 is one shared
    # object per process and pywebview/pythonnet may re-declare its prototypes.
    _user32 = ctypes.WinDLL("user32", use_last_error=True)

    class _RECT(ctypes.Structure):
        _fields_ = [
            ("left", ctypes.c_long), ("top", ctypes.c_long),
            ("right", ctypes.c_long), ("bottom", ctypes.c_long),
        ]

    class _MONITORINFO(ctypes.Structure):
        _fields_ = [
            ("cbSize", _wintypes.DWORD),
            ("rcMonitor", _RECT),
            ("rcWork", _RECT),
            ("dwFlags", _wintypes.DWORD),
        ]

    _HMONITOR = getattr(_wintypes, "HMONITOR", ctypes.c_void_p)

    _user32.FindWindowW.restype = _wintypes.HWND
    _user32.FindWindowW.argtypes = [_wintypes.LPCWSTR, _wintypes.LPCWSTR]

    _user32.GetWindowRect.restype = _wintypes.BOOL
    _user32.GetWindowRect.argtypes = [_wintypes.HWND, ctypes.POINTER(_RECT)]

    _user32.SetWindowPos.restype = _wintypes.BOOL
    _user32.SetWindowPos.argtypes = [
        _wintypes.HWND, _wintypes.HWND,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_uint,
    ]

    _user32.MonitorFromWindow.restype = _HMONITOR
    _user32.MonitorFromWindow.argtypes = [_wintypes.HWND, ctypes.c_uint]

    _user32.GetMonitorInfoW.restype = _wintypes.BOOL
    _user32.GetMonitorInfoW.argtypes = [_HMONITOR, ctypes.POINTER(_MONITORINFO)]

    _SWP_NOZORDER = 0x0004
    _SWP_NOACTIVATE = 0x0010
    # HWND_TOPMOST / HWND_NOTOPMOST from the Win32 headers: (HWND)-1 /
    # (HWND)-2. Passed as plain Python ints - ctypes' pointer-argument
    # conversion (PyLong_AsVoidPtr under the hood) reinterprets a negative
    # int as its unsigned bit pattern, which is exactly what these two
    # sentinel "handles" are; no separate HWND(...) wrapper needed.
    _HWND_TOPMOST = -1
    _HWND_NOTOPMOST = -2
    _MONITOR_DEFAULTTONEAREST = 2

    def _win32_get_rect(hwnd):
        rect = _RECT()
        _user32.GetWindowRect(hwnd, ctypes.byref(rect))
        return rect.left, rect.top, rect.right, rect.bottom

    def _win32_set_rect(hwnd, x, y, w, h, topmost=None):
        """topmost=True raises the window above the taskbar's own z-order
        (used for maximize, so the window fully covers the taskbar the
        way the old accidental-fullscreen maximize did); topmost=False
        drops it back to normal (used on restore); None leaves the
        current z-order alone (used for the resize grips)."""
        if topmost is True:
            insert_after, flags = _HWND_TOPMOST, _SWP_NOACTIVATE
        elif topmost is False:
            insert_after, flags = _HWND_NOTOPMOST, _SWP_NOACTIVATE
        else:
            insert_after, flags = 0, _SWP_NOZORDER | _SWP_NOACTIVATE
        _user32.SetWindowPos(
            hwnd, insert_after, int(x), int(y), int(w), int(h), flags,
        )

    def _win32_set_topmost(hwnd, on):
        """v105: change only the topmost flag (no move/size/activation)."""
        _user32.SetWindowPos(
            hwnd, _HWND_TOPMOST if on else _HWND_NOTOPMOST, 0, 0, 0, 0,
            0x0001 | 0x0002 | _SWP_NOACTIVATE,  # NOSIZE | NOMOVE | NOACTIVATE
        )

    def _win32_work_area(hwnd):
        """The monitor's work area (screen minus taskbar)."""
        monitor = _user32.MonitorFromWindow(hwnd, _MONITOR_DEFAULTTONEAREST)
        info = _MONITORINFO()
        info.cbSize = ctypes.sizeof(_MONITORINFO)
        _user32.GetMonitorInfoW(monitor, ctypes.byref(info))
        wa = info.rcWork
        return wa.left, wa.top, wa.right - wa.left, wa.bottom - wa.top

    def _win32_full_monitor(hwnd):
        """The monitor's full bounds, taskbar included - used for
        'maximize' so the window covers the whole screen the same way the
        old accidental-fullscreen behavior did (the user specifically
        asked to keep that over the taskbar-respecting work area)."""
        monitor = _user32.MonitorFromWindow(hwnd, _MONITOR_DEFAULTTONEAREST)
        info = _MONITORINFO()
        info.cbSize = ctypes.sizeof(_MONITORINFO)
        _user32.GetMonitorInfoW(monitor, ctypes.byref(info))
        rm = info.rcMonitor
        return rm.left, rm.top, rm.right - rm.left, rm.bottom - rm.top

    # v136: make the frameless window a normal native top-level window:
    # thick-frame/maximize styles (Snap, Win+Arrows, FancyZones, taskbar
    # respect), no client-area frame, native move/resize loops, no topmost.
    _comctl32 = ctypes.WinDLL("comctl32", use_last_error=True)
    _LRESULT = ctypes.c_ssize_t
    _SUBCLASSPROC = ctypes.WINFUNCTYPE(
        _LRESULT, _wintypes.HWND, ctypes.c_uint, _wintypes.WPARAM,
        _wintypes.LPARAM, ctypes.c_size_t, ctypes.c_size_t,
    )
    _comctl32.SetWindowSubclass.restype = _wintypes.BOOL
    _comctl32.SetWindowSubclass.argtypes = [
        _wintypes.HWND, _SUBCLASSPROC, ctypes.c_size_t, ctypes.c_size_t]
    _comctl32.DefSubclassProc.restype = _LRESULT
    _comctl32.DefSubclassProc.argtypes = [
        _wintypes.HWND, ctypes.c_uint, _wintypes.WPARAM, _wintypes.LPARAM]
    _user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
    _user32.GetWindowLongPtrW.argtypes = [_wintypes.HWND, ctypes.c_int]
    _user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
    _user32.SetWindowLongPtrW.argtypes = [
        _wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
    _user32.IsZoomed.restype = _wintypes.BOOL
    _user32.IsZoomed.argtypes = [_wintypes.HWND]
    _user32.ShowWindow.restype = _wintypes.BOOL
    _user32.ShowWindow.argtypes = [_wintypes.HWND, ctypes.c_int]
    _user32.PostMessageW.restype = _wintypes.BOOL
    _user32.PostMessageW.argtypes = [
        _wintypes.HWND, ctypes.c_uint, _wintypes.WPARAM, _wintypes.LPARAM]
    _user32.ReleaseCapture.restype = _wintypes.BOOL

    class _MINMAXINFO(ctypes.Structure):
        _fields_ = [
            ("ptReserved", _wintypes.POINT), ("ptMaxSize", _wintypes.POINT),
            ("ptMaxPosition", _wintypes.POINT),
            ("ptMinTrackSize", _wintypes.POINT),
            ("ptMaxTrackSize", _wintypes.POINT),
        ]

    _GWL_STYLE = -16
    _WS_THICKFRAME, _WS_MAXIMIZEBOX = 0x00040000, 0x00010000
    _WS_MINIMIZEBOX, _WS_SYSMENU = 0x00020000, 0x00080000
    _WM_GETMINMAXINFO, _WM_NCCALCSIZE = 0x0024, 0x0083
    _WM_NCLBUTTONDOWN = 0x00A1
    _SW_MAXIMIZE, _SW_RESTORE = 3, 9
    _HT = {"w": 10, "e": 11, "n": 12, "nw": 13, "ne": 14, "s": 15,
           "sw": 16, "se": 17}
    _subclass_refs = {}  # keep callbacks alive

    def _win32_make_native(hwnd, min_size):
        """Add the native frame styles and drop the visible frame."""
        def proc(h, msg, wp, lp, uid, ref):
            if msg == _WM_NCCALCSIZE and wp:
                return 0  # client area = whole window (no native frame)
            r = _comctl32.DefSubclassProc(h, msg, wp, lp)
            if msg == _WM_GETMINMAXINFO:
                try:
                    mm = ctypes.cast(lp, ctypes.POINTER(_MINMAXINFO)).contents
                    mon = _user32.MonitorFromWindow(h, _MONITOR_DEFAULTTONEAREST)
                    info = _MONITORINFO()
                    info.cbSize = ctypes.sizeof(_MONITORINFO)
                    _user32.GetMonitorInfoW(mon, ctypes.byref(info))
                    wa, rm = info.rcWork, info.rcMonitor
                    mm.ptMaxPosition.x = wa.left - rm.left  # taskbar respected
                    mm.ptMaxPosition.y = wa.top - rm.top
                    mm.ptMaxSize.x = wa.right - wa.left
                    mm.ptMaxSize.y = wa.bottom - wa.top
                    mw, mh = min_size()
                    mm.ptMinTrackSize.x, mm.ptMinTrackSize.y = int(mw), int(mh)
                except Exception:
                    pass
                return 0
            return r
        cb = _SUBCLASSPROC(proc)
        _subclass_refs[hwnd] = cb
        if not _comctl32.SetWindowSubclass(hwnd, cb, 1, 0):
            return False
        st = _user32.GetWindowLongPtrW(hwnd, _GWL_STYLE)
        st |= (_WS_THICKFRAME | _WS_MAXIMIZEBOX | _WS_MINIMIZEBOX | _WS_SYSMENU)
        _user32.SetWindowLongPtrW(hwnd, _GWL_STYLE, st)
        # SWP_NOMOVE|NOSIZE|NOZORDER|NOACTIVATE|FRAMECHANGED, and no topmost
        _user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0004 | 0x0010 | 0x0020)
        _win32_set_topmost(hwnd, False)
        return True

    def _win32_is_zoomed(hwnd):
        return bool(_user32.IsZoomed(hwnd))

    def _win32_show(hwnd, maximize):
        _user32.ShowWindow(hwnd, _SW_MAXIMIZE if maximize else _SW_RESTORE)

    _user32.GetAsyncKeyState.restype = ctypes.c_short
    _user32.GetAsyncKeyState.argtypes = [ctypes.c_int]

    def _win32_native_nc_drag(hwnd, ht):
        """Hand the current mouse press to Windows' own move/size loop.
        v137: does nothing if the button was already released (the JS->Python
        call is async); otherwise the OS loop would stick to the cursor."""
        if not (_user32.GetAsyncKeyState(0x01) & 0x8000):
            return
        pt = _wintypes.POINT()
        _user32.GetCursorPos(ctypes.byref(pt))
        _user32.ReleaseCapture()
        lp = ((pt.y & 0xFFFF) << 16) | (pt.x & 0xFFFF)
        _user32.PostMessageW(hwnd, _WM_NCLBUTTONDOWN, ht, lp)

    def _win32_find_hwnd(title):
        hwnd = _user32.FindWindowW(None, title)
        return hwnd or None

class ChartBridge:
    def log_frontend(self, event, payload=""):
        """Compatibility no-op for retired verbose frontend diagnostics."""
        return None

    def __init__(self, db_path, logger, drawing_store=None, style_store=None, canvas_settings_store=None, keyboard_shortcuts_store=None, panel_timeframes_store=None, config_store=None, backfill_cmd_queue=None, symbol=None, server="unknown-server", symbol_list=None, switch_symbol_callback=None, log_path=None, journal_store=None, journal_share_store=None):
        self._db_path = db_path
        # v67.3: the in-app Log feed is backed by this process's bounded
        # in-memory session buffer, not by the shared daily disk file. This
        # keeps previous executions out of the UI and keeps the UI functional
        # when disk logging is disabled.
        self._log_path = log_path
        self._session_log_buffer = getattr(logger, "_tick_session_log_buffer", None)
        if not isinstance(self._session_log_buffer, SessionLogBuffer):
            self._session_log_buffer = None
        self._symbol = symbol
        self._server = server
        self._symbol_list = list(symbol_list or [])
        self._switch_symbol_callback = switch_symbol_callback
        self._logger = logger
        self._lock = threading.Lock()
        # v53: pywebview Window instance, set later via set_window() once
        # app.py has actually created it (the bridge exists before the
        # window does). Backs the custom title bar's minimize/maximize/
        # close buttons and the drag-handle-driven resize grips - see
        # window_minimize/window_toggle_maximize/window_close/window_resize
        # below and #custom-titlebar in index.html.
        self._window = None
        self._maximized = False
        self._restore_geometry = None
        self._fullscreen = False  # v151
        self._fs_rect = None
        self._fs_was_zoomed = False
        # v104: interface scale (see ui_scale_apply) + min window size that
        # follows it, and the cursor snapshots for zoom-independent drag.
        self._ui_scale_lock = threading.Lock()
        self._ui_zoom_first = True
        self._min_w, self._min_h = self._MIN_W, self._MIN_H
        self._drag_cursor0 = None
        self._resize_cursor0 = None
        # v69/v71: About-tab update download state - see
        # check_for_updates/start_update_download/open_update_folder below.
        self._update_download_thread = None
        self._update_cancel_event = None
        self._pending_update_info = None
        # v33: optional — passed in from app.py. Kept optional (rather than
        # required) so any other embedder of ChartBridge that doesn't care
        # about drawing persistence still works unchanged.
        self._drawing_store = drawing_store
        self._journal_store = journal_store  # v138: Journal Mode persistence
        self._replay_store = ReplayStore(os.path.join(_PROJECT_ROOT, "output", "replay_accounts"), self._TRADE_SETTINGS, logger)  # v269
        self._journal_share_store = journal_share_store  # v140: journal export / import storage
        # v37: optional, same reasoning — persists the drawing tool's style
        # defaults/presets (see style_store.py).
        self._style_store = style_store
        # v50.1: optional, same reasoning — persists the Setting panel's
        # Canvas tab settings/presets (see canvas_settings_store.py).
        self._canvas_settings_store = canvas_settings_store
        # v106: candle window/chunk sizes follow the Interface Scale (see _n_initial).
        self._candle_factor = 1.0
        try:
            if canvas_settings_store:
                self._candle_factor = ui_scale.candle_factor(canvas_settings_store.load_ui_scale()["percent"])
        except Exception:
            pass
        # v51: Keyboard Shortcuts tab bindings (see keyboard_shortcuts_store.py).
        self._keyboard_shortcuts_store = keyboard_shortcuts_store
        self._panel_timeframes_store = panel_timeframes_store  # v151
        # v52: optional, same reasoning — persists the Setting panel's
        # Configuration tab overrides (see config_store.py).
        self._config_store = config_store
        # v44: optional — the window->sync-process command queue used to
        # ask for a Backfill (see sync_process._process_backfill_request).
        # ChartBridge itself never touches MT5; it only enqueues the
        # request and returns immediately. Optional for the same reason as
        # the stores above.
        self._backfill_cmd_queue = backfill_cmd_queue
        self._news = None  # v110: Economic News service, created on first use

        self._conn = _open_readonly_connection(db_path) if db_path else _empty_connection()  # v232

        # v61.1: tiny in-RAM overlay of the newest live candles per timeframe,
        # fed by app.py's live-queue consumer (ingest_live_candles). It has its
        # own lock so the consumer thread never waits behind a slow SQLite read
        # holding self._lock. Layout: {tf_seconds: {time_seconds: candle_dict}}.
        self._live_overlay = {}
        self._live_overlay_lock = threading.Lock()
        self._vtf_want = None  # v238: virtual timeframes the sync process is told to push (None = not told yet)
        # V64: newest live ASK (display-only, RAM only, never persisted).
        self._live_ask = None

    def get_config(self):

        return {
            # v48 Update 1: the header badge used to show a hardcoded
            # "XAUUSD" regardless of config.py, so it never reflected the
            # user's actual SYMBOL setting. It now reads this field (see
            # web/js/chart-core.js's init()) instead of a static string.
            "symbol": self._symbol,
            "price_digits": self.get_price_digits(),  # v257
            "symbols": list(self._symbol_list),
            "cached_symbols": list(self.get_cached_symbols()),
            "timeframes_seconds": list(CHART_TIMEFRAMES_SECONDS),
            "virtual_timeframes_seconds": list(virtual_tf.VIRTUAL_TIMEFRAMES) + [range_tf.RANGE_TF_BASE + self.get_range_points()],  # v234 (+ v249: the user's Range size)
            "range_timeframe_base": range_tf.RANGE_TF_BASE,  # v248 (tf id = base + points)
            "initial_candles": self._n_initial(),
            "lazy_load_chunk": self._n_chunk(),
        }

    def get_price_digits(self):
        """v257: price precision of the stored data (meta, else from recent candles); None if unknown."""
        try:
            with self._lock:
                digits = cb.get_price_digits(self._conn)
                if digits is not None:
                    return digits
                for tf in (1, 60):
                    rows = self._conn.execute(
                        f"SELECT open, high, low, close FROM {cb.TF_TABLES[tf]} "
                        "ORDER BY bucket_start_ms DESC LIMIT 2000").fetchall()
                    if rows:
                        return block_codec.infer_digits(np.array([tuple(r) for r in rows], dtype=np.float64))
        except Exception as e:
            self._logger.warning(f"get_price_digits: failed: {e}")
        return None

    def _n_initial(self):
        """v106: initial candle count, scaled for the current Interface Scale."""
        return max(1, int(round(CHART_INITIAL_CANDLES * self._candle_factor)))

    def _n_chunk(self):
        """v106: lazy-load chunk size, scaled for the current Interface Scale."""
        return max(1, int(round(CHART_LAZY_LOAD_CHUNK * self._candle_factor)))

    def get_cached_symbols(self):
        """v65.2: which symbols in the current dropdown already have a candle
        database on disk for this broker server - used to pin them to the
        top of the symbol picker. Cheap (one directory listing), so it is
        safe to call again whenever the symbol list itself changes."""
        with self._lock:
            symbols, server = list(self._symbol_list), self._server
        return sorted(tick_store.list_cached_symbols(OUTPUT_DIR, server, symbols))

    def set_symbol_list(self, symbol_list):
        """Replace the symbol dropdown contents (V62: discovered in the background)."""
        with self._lock:
            self._symbol_list = list(symbol_list or [])

    def set_sync_log_path(self, path):
        """Compatibility no-op retained for older embedders.

        V67.3 uses one shared daily log for every process, so there is no
        second sync-specific path to register anymore.
        """
        return True

    def apply_identity(self, server, symbol, symbol_list, db_path):
        """Point the bridge at another broker server's database (V62).

        Same connection swap as set_symbol(), but the server changes too.
        Called by app.py when the background sync process reports that the
        logged-in account is not on the server the window started with.
        """
        with self._lock:
            self._conn.close()
            self._conn = _open_readonly_connection(db_path) if db_path else _empty_connection()  # v232
            self._db_path = db_path
            self._server = server
            self._symbol = symbol
            self._symbol_list = list(symbol_list or [])
            self.clear_live_overlay()
            range_tf.clear_cache()  # v249: old symbol's range segments
            if self._drawing_store is not None and hasattr(self._drawing_store, "set_symbol"):
                self._drawing_store.set_symbol(symbol)
            if self._journal_store is not None:  # v138
                self._journal_store.set_symbol(symbol)
        self._resend_vtf_want()  # v249: the respawned sync process starts with an empty "shown" set

    # ---- v249: the user's Fixed Range size (points) ----------------------------
    def get_range_points(self):
        if self._canvas_settings_store is None:
            return range_tf.DEFAULT_POINTS
        try:
            return self._canvas_settings_store.load_range_points() or range_tf.DEFAULT_POINTS
        except Exception as e:
            self._logger.warning(f"get_range_points: failed: {e}")
            return range_tf.DEFAULT_POINTS

    def set_range_points(self, points):
        """Save the Range size; returns {"ok", "points", "tf"} (tf = the new timeframe id)."""
        try:
            n = int(points)
        except (TypeError, ValueError):
            return {"ok": False}
        if not range_tf.valid_size(n):   # v260
            return {"ok": False}
        try:
            if self._canvas_settings_store is not None and not self._canvas_settings_store.save_range_points(n):
                return {"ok": False}
        except Exception as e:
            self._logger.warning(f"set_range_points: failed: {e}")
            return {"ok": False}
        range_tf.clear_cache()  # segments of the old size are useless now
        return {"ok": True, "points": n, "tf": range_tf.RANGE_TF_BASE + n}

    def get_symbols(self):
        return {"server": self._server, "symbols": list(self._symbol_list), "selected": self._symbol}

    def set_symbol(self, symbol):
        symbol = str(symbol or "").strip()
        if not symbol or symbol not in [x.get("symbol") for x in self._symbol_list if isinstance(x, dict)]:
            return {"ok": False, "error": "symbol_not_available"}
        if symbol == self._symbol:
            return {"ok": True, "symbol": symbol, "changed": False}
        if self._switch_symbol_callback is None:
            return {"ok": False, "error": "symbol_switch_unavailable"}
        try:
            new_db_path = self._switch_symbol_callback(symbol)
            with self._lock:
                self._conn.close()
                self._conn = _open_readonly_connection(new_db_path)
                self._db_path = new_db_path
                self._symbol = symbol
                self.clear_live_overlay()
                range_tf.clear_cache()  # v249
                if self._drawing_store is not None and hasattr(self._drawing_store, "set_symbol"):
                    self._drawing_store.set_symbol(symbol)
                if self._journal_store is not None:  # v138
                    self._journal_store.set_symbol(symbol)
            self._resend_vtf_want()  # v249
            symbol_manager.save_selected_symbol(OUTPUT_DIR, self._server, symbol, self._logger)
            return {"ok": True, "symbol": symbol, "changed": True}
        except Exception as e:
            self._logger.warning(f"set_symbol: failed to switch to {symbol}: {e}")
            return {"ok": False, "error": "switch_failed"}

    def get_market_profile(self, start, end, lo=None, hi=None, levels=8):
        """v131: TPO counts for [start, end) seconds, split into `levels` equal price bands lo..hi (index 0 = lowest).
        A 1s candle counts once in every band its low..high touches. v221: counted by candle_blocks (hot + compressed); only the live
        tail not yet flushed (overlay) is counted in Python.
        v132: up to 100 bands (was 32); counted with per-candle first/last band + grouped SQL (cost no longer grows
        with the band count); lo/hi = None -> the range's own Low/High (Ruler profile), returned as "lo"/"hi"."""
        try:
            start = int(start); end = int(end)
            lo = None if lo is None else float(lo)
            hi = None if hi is None else float(hi)
            n = max(1, min(int(levels), 100))
        except (TypeError, ValueError):
            return None
        if end <= start or (lo is not None and hi is not None and hi < lo):
            return None
        with self._live_overlay_lock:
            per_tf = self._live_overlay.get(1)
            ov = {t: (c["low"], c["high"]) for t, c in per_tf.items() if start <= t < end} if per_tf else {}
        ov_ms = min(ov) * 1000 if ov else None
        db_end_ms = end * 1000 if ov_ms is None else ov_ms
        tail = []
        try:
            # v221: one read snapshot, so the tail, Low/High and counts all see the same candles.
            with self._lock, cb.snapshot(self._conn):
                if ov_ms is not None:
                    rows = {c.bucket_start_ms // 1000: (c.low, c.high)
                            for c in cb.read_range(self._conn, 1, ov_ms, end * 1000 - 1)}
                    rows.update(ov)
                    tail = list(rows.values())
                if lo is None or hi is None:  # v132: Ruler range -> its own Low/High
                    mn = mx = None
                    if db_end_ms > start * 1000:
                        mn, mx = cb.range_high_low(self._conn, start * 1000, db_end_ms)
                    for l, h in tail:
                        mn = l if mn is None else min(mn, l)
                        mx = h if mx is None else max(mx, h)
                    if mn is None or mx is None:
                        return None
                    lo, hi = float(mn), float(mx)
                step = (hi - lo) / n
                first = [0] * (n + 1)  # candles whose first touched band is i
                last = [0] * (n + 1)   # candles whose last touched band is i
                if step <= 0:  # flat range: every candle touching lo counts in every band
                    cnt = 0
                    if db_end_ms > start * 1000:
                        cnt = cb.profile_flat_count(self._conn, start * 1000, db_end_ms, lo)
                    cnt += sum(1 for l, h in tail if l <= lo <= h)
                    return {"c": [int(cnt)] * n, "lo": lo, "hi": hi}
                if db_end_ms > start * 1000:
                    first, last = cb.profile_first_last(self._conn, start * 1000, db_end_ms, lo, step, n)
                for l, h in tail:
                    a = (l - lo) / step - 1e-9; b = (h - lo) / step + 1e-9  # 1e-9: edge ties count in both bands
                    i0 = max(0, int(a) + (1 if a > int(a) else 0) - 1)
                    i1 = max(0, min(n - 1, int(b)))
                    first[min(i0, n - 1)] += 1
                    last[i1] += 1
        except Exception as e:
            self._logger.warning(f"get_market_profile: failed: {e}")
            return None
        counts = []
        opened = closed = 0  # band i holds the candles with first <= i and last >= i
        for i in range(n):
            opened += first[i]
            counts.append(opened - closed)
            closed += last[i]
        return {"c": counts, "lo": lo, "hi": hi}

    def get_range_hl(self, start, end):
        """v133: exact Highest High / Lowest Low of the 1s candles in [start, end] (seconds, both ends inclusive).
        Used by rectangle AutoFit so the result never depends on the timeframe the rectangle is viewed on.
        Unflushed live tail (overlay) is merged. Returns {"hi", "lo"} or None when the range holds no candle."""
        try:
            start = int(start); end = int(end)
        except (TypeError, ValueError):
            return None
        if end < start:
            return None
        with self._live_overlay_lock:
            per_tf = self._live_overlay.get(1)
            ov = [(c["low"], c["high"]) for t, c in per_tf.items() if start <= t <= end] if per_tf else []
        try:
            with self._lock:
                mn, mx = cb.range_high_low(self._conn, start * 1000, (end + 1) * 1000)  # v221
        except Exception as e:
            self._logger.warning(f"get_range_hl: failed: {e}")
            return None
        for l, h in ov:
            mn = l if mn is None else min(mn, l)
            mx = h if mx is None else max(mx, h)
        if mn is None or mx is None:
            return None
        return {"hi": float(mx), "lo": float(mn)}

    def find_point_time(self, start, end, price, mode):
        """v138: exact second of a journal Point inside the higher-timeframe candle [start, end] (seconds).
        mode "hi"/"lo": first 1s candle holding the range's Highest High / Lowest Low; otherwise the first 1s candle
        whose Low..High contains `price` (nearest one if the price sits in a gap between two seconds).
        Unflushed live tail is merged. Returns the second (int) or None."""
        try:
            start = int(start); end = int(end); price = float(price)
        except (TypeError, ValueError):
            return None
        if end < start:
            return None
        eps = 1e-8
        with self._live_overlay_lock:
            per_tf = self._live_overlay.get(1)
            ov = sorted((t, c["low"], c["high"]) for t, c in per_tf.items() if start <= t <= end) if per_tf else []
        a, b = start * 1000, (end + 1) * 1000
        best = None  # (rank, second); smaller rank wins, ties -> earlier second
        try:
            with self._lock:
                r = cb.find_point(self._conn, a, b, price, mode, eps)  # v221: (rank, bucket_ms)
                if r:
                    best = (r[0], r[1] // 1000)
        except Exception as e:
            self._logger.warning(f"find_point_time: failed: {e}")
            return None
        for t, l, h in ov:
            if mode == "hi": rk = -h
            elif mode == "lo": rk = l
            elif l <= price + eps and h >= price - eps: rk = 0.0
            else: rk = (l - price) if l > price else (price - h)
            if best is None or rk < best[0] or (rk == best[0] and t < best[1]):
                best = (rk, int(t))
        return best[1] if best else None

    def get_history_set(self, timeframe_seconds=None, limit=None):
        """Return a bounded latest partition.

        v30: when ``timeframe_seconds`` is supplied, only that timeframe is
        built. This prevents startup/timeframe switches from retaining unused
        timeframe arrays in the browser process. The no-argument form is kept
        for compatibility with older callers.

        v61: timeframe history is fully candle-backed. The live sync process
        owns the transient MT5 tick arrays and pushes the still-forming candle
        state separately, so this GUI-side history request never reads raw ticks.

        v61.1: the cache tail can be up to CANDLE_CACHE_REFRESH_INTERVAL_SECONDS
        stale, so the newest live candles remembered by ingest_live_candles()
        are laid over it (see _merge_live_overlay) - the switch-timeframe gap
        fix, still with zero raw-tick reads.
        """
        effective_limit = self._n_initial() if limit is None else max(1, int(limit))
        if timeframe_seconds is None:
            timeframes = sorted(set(int(t) for t in CHART_TIMEFRAMES_SECONDS))
        else:
            try:
                timeframes = [int(timeframe_seconds)]
            except (TypeError, ValueError):
                return {}

        result = {}
        with self._lock:
            for tf in timeframes:
                try:
                    candles = self._build_recent_hybrid(tf, effective_limit)
                except Exception as e:
                    self._logger.warning(f"get_history_set: failed to build {tf}s candles: {e}")
                    candles = []
                result[str(tf)] = self._merge_live_overlay(
                    tf, _candles_to_dicts(candles, None), limit=effective_limit
                )
        return result

    # ---- v61.1: live overlay (fixes the timeframe-switch gap) ---------------
    def ingest_live_candles(self, message):
        """Remember the newest live candles the sync process pushed.

        v61.1 fix for the "candle gap after switching timeframe" bug (same
        symptom as v56.4, new cause). Since v61 the raw ticks are gone from
        SQLite, and the still-unflushed candles live only in the sync
        process's RAM; the candles_1s/5s/... tables are refreshed every
        CANDLE_CACHE_REFRESH_INTERVAL_SECONDS. A history request landing between
        two flushes therefore returned a partition that stopped a few seconds
        in the past, while the very next live push carried the *current*
        candles - so the chart showed a time/price gap that vanished on reload.

        The fix needs no extra SQLite writes and no tick reads: every live
        "candles" message already crosses into this process (app.py's queue
        consumer), so it is recorded here (a dict update per candle, capped at
        _LIVE_OVERLAY_MAX_PER_TF per timeframe) and get_history_set() /
        get_candles_after() lay it over the cache tail. Called from the
        consumer thread for EVERY candles message, before the consumer's
        coalescing, so no candle is lost to it.
        """
        try:
            if (message or {}).get("type") != "candles":
                return
            msg_symbol = message.get("symbol")
            if msg_symbol and msg_symbol != self._symbol:
                return  # stale message from the previous symbol's sync process
            data = message.get("data") or {}
            with self._live_overlay_lock:
                for tf_key, candles in data.items():
                    try:
                        tf = int(tf_key)
                    except (TypeError, ValueError):
                        continue
                    if not candles:
                        continue
                    if self._vtf_want is not None and virtual_tf.is_virtual(tf) and tf not in self._vtf_want:
                        continue  # v238: late push of a timeframe nobody shows any more
                    per_tf = self._live_overlay.setdefault(tf, {})
                    for c in candles:
                        per_tf[int(c["time"])] = c
                    excess = len(per_tf) - _LIVE_OVERLAY_MAX_PER_TF
                    if excess > 0:
                        for old_time in sorted(per_tf)[:excess]:
                            del per_tf[old_time]
        except Exception as e:
            self._logger.debug(f"ingest_live_candles failed: {e}")

    def clear_live_overlay(self):
        with self._live_overlay_lock:
            self._live_overlay.clear()
        self._live_ask = None

    # ---- V64: live ASK (display-only) -----------------------------------------
    def ingest_live_ask(self, message):
        """Remember the newest ASK the sync process pushed; return it if fresh.

        The ASK is only ever drawn as a line on the chart. It is kept in one
        attribute (RAM), never written to SQLite, so a page that (re)loads while
        the market is quiet can still ask for it via get_live_ask().
        """
        try:
            msg_symbol = (message or {}).get("symbol")
            if msg_symbol and msg_symbol != self._symbol:
                return None  # stale message from the previous symbol's sync process
            ask = float((message or {}).get("data"))
            if not (ask > 0.0):
                return None
            self._live_ask = ask
            return ask
        except Exception as e:
            self._logger.debug(f"ingest_live_ask failed: {e}")
            return None

    def get_sessions_settings(self):
        """v93: Sessions & Timezone tab {settings, presets}."""
        st = getattr(self, "_sessions_store", None)
        return st.load() if st is not None else {"settings": {}, "presets": []}

    def save_sessions_settings(self, data):
        st = getattr(self, "_sessions_store", None)
        if st is None or not isinstance(data, dict):
            return False
        return st.save(data.get("settings") or {}, data.get("presets") or [])

    # v113: News tab filters survive restarts (small JSON file next to the other app settings)
    def _news_filters_file(self):
        p = getattr(self, "_news_filters_path", None)
        return p or os.path.join((os.path.dirname(os.path.abspath(self._db_path)) if self._db_path else os.path.abspath(OUTPUT_DIR)), "news_filters.json")

    def get_news_filters(self):
        try:
            with open(self._news_filters_file(), "r", encoding="utf-8") as f:
                d = json.load(f)
            return d if isinstance(d, dict) else None
        except FileNotFoundError:
            return None
        except Exception as e:
            self._logger.warning(f"get_news_filters: failed: {e}")
            return None

    def save_news_filters(self, data):
        try:
            if not isinstance(data, dict):
                return False
            path = self._news_filters_file()
            os.makedirs(os.path.dirname(path), exist_ok=True)
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, path)
            return True
        except Exception as e:
            self._logger.warning(f"save_news_filters: failed: {e}")
            return False

    # v116: broker clock rule (Sessions & Timezone tab)
    def get_tz_state(self):
        tz = getattr(self, "_time_offset_store", None)
        if tz is None:
            return {"mode": "auto", "rule": None, "manual": {}, "detected": None, "stale": False}
        st = tz.get_state(self._server)
        st["server_known"] = bool(self._server and self._server != "unknown-server")
        return st

    def set_tz_mode(self, mode, params=None):
        tz = getattr(self, "_time_offset_store", None)
        if tz is None:
            return self.get_tz_state()
        st = tz.set_mode(self._server, str(mode or "auto"), params)
        st["server_known"] = bool(self._server and self._server != "unknown-server")
        return st

    def start_tz_detect(self, symbol, auto=False):
        """Ask the sync process (the only MT5 owner) to measure the broker clock
        on ``symbol``; progress/result come back through the live queue."""
        symbol = str(symbol or "").strip()
        if not symbol:
            return {"ok": False, "error": "Pick a forex symbol first."}
        known = [x.get("symbol") for x in self._symbol_list if isinstance(x, dict)]
        if known and symbol not in known:
            return {"ok": False, "error": "Symbol is not in this broker's list."}
        r = self._enqueue_trade_cmd({"type": "tz_detect_request", "symbol": symbol, "auto": bool(auto)})
        if not r.get("ok"):
            r["error"] = "Not connected to the MT5 sync process."
        return r

    def start_tz_news(self, symbol):
        """v199: news-spike test of the broker clock (runs in the sync process like start_tz_detect)."""
        symbol = str(symbol or "").strip()
        if not symbol:
            return {"ok": False, "error": "Pick a forex symbol first."}
        known = [x.get("symbol") for x in self._symbol_list if isinstance(x, dict)]
        if known and symbol not in known:
            return {"ok": False, "error": "Symbol is not in this broker's list."}
        r = self._enqueue_trade_cmd({"type": "tz_news_request", "symbol": symbol})
        if not r.get("ok"):
            r["error"] = "Not connected to the MT5 sync process."
        return r

    def start_tz_price(self, symbol):
        """v201: price-match test of the broker clock against the reference gold data (sync process, like start_tz_news)."""
        symbol = str(symbol or "").strip()
        if not symbol:
            return {"ok": False, "error": "Pick the broker's gold symbol first."}
        known = [x.get("symbol") for x in self._symbol_list if isinstance(x, dict)]
        if known and symbol not in known:
            return {"ok": False, "error": "Symbol is not in this broker's list."}
        r = self._enqueue_trade_cmd({"type": "tz_price_request", "symbol": symbol})
        if not r.get("ok"):
            r["error"] = "Not connected to the MT5 sync process."
        return r

    def export_tz_report(self, rep, kind="clock"):
        """v198: save the Detect results + AI prompt as a text file and show it in the file explorer.
        v199: kind="news" exports the news-spike test instead. v201: kind="price"."""
        tz = getattr(self, "_time_offset_store", None)
        if tz is None or not isinstance(rep, dict):
            return {"ok": False}
        try:
            return tz.export_report(rep, kind if kind in ("news", "price") else "clock")
        except Exception as e:
            self._logger.warning(f"export_tz_report: failed: {e}")
            return {"ok": False}

    def get_live_ask(self):
        """Newest known ASK for the selected symbol, or None (JS: page start-up)."""
        return self._live_ask

    def _merge_live_overlay(self, tf, base, limit=None, min_time=None):
        """Lay the live overlay over a cache-built list of candle dicts.

        Only overlay candles at or after the cache's newest candle (and at or
        after ``min_time`` when given) are used - everything older is already
        in the cache. On the same bucket the overlay wins, because the sync
        process always flushes the cache *before* pushing, so the overlay is
        never older than the cache for a bucket both contain.
        """
        with self._live_overlay_lock:
            per_tf = self._live_overlay.get(tf)
            if not per_tf:
                return base
            floor = base[-1]["time"] if base else None
            if min_time is not None and (floor is None or min_time > floor):
                floor = min_time
            tail = [per_tf[t] for t in sorted(per_tf) if floor is None or t >= floor]
        if not tail:
            return base
        if base and base[-1]["time"] >= tail[0]["time"]:
            base = [c for c in base if c["time"] < tail[0]["time"]]
        merged = base + tail
        if limit and len(merged) > limit:
            merged = merged[-limit:]
        return merged

    def _build_recent_hybrid(self, tf, limit):
        """Return the latest bounded partition from the persisted candle cache.

        v61 removes raw-tick reads from the window process entirely. The sync
        process keeps the live edge responsive through its live candle queue;
        history reads therefore stay purely candle-backed and bounded.
        """
        return candle_cache.build_recent_candles_from_cache(self._conn, tf, limit)

    def get_candles_after(self, after_by_tf):
        """Return candle-cache rows newer than the frontend's last candle.

        v61: this gap-fill path is candle-only. Raw ticks are owned solely by
        the sync process and never enter the GUI process or SQLite file.
        """
        result = {}
        with self._lock:
            for tf_key, after_time in (after_by_tf or {}).items():
                try:
                    tf = int(tf_key)
                except (TypeError, ValueError):
                    continue
                try:
                    if after_time is None:
                        candles = candle_cache.build_recent_candles_from_cache(
                            self._conn, tf, self._n_initial()
                        )
                    else:
                        lower_ms = virtual_tf.bend_ms(tf, int(after_time) * 1000)  # v234 (== (after+tf)*1000 for fixed tf)
                        # v234: stored timeframes read their table; any other one
                        # (virtual) is merged from its base inside candle_blocks.
                        candles = candle_cache.build_candles_from_cache(
                            self._conn, tf, time_from_ms=lower_ms
                        )
                except Exception as e:
                    self._logger.warning(f"get_candles_after: failed to build {tf}s candles: {e}")
                    candles = []
                min_time = None if after_time is None else virtual_tf.bend_ms(tf, int(after_time) * 1000) // 1000
                result[str(tf)] = self._merge_live_overlay(
                    tf, _candles_to_dicts(candles, None),
                    limit=self._n_initial() if after_time is None else None,
                    min_time=min_time,
                )
        return result

    def get_oldest_history_partition(self, timeframe_seconds, limit=None):
        """Return the oldest bounded candle partition for HOME."""
        try:
            timeframe_seconds = int(timeframe_seconds)
        except (TypeError, ValueError):
            return []
        effective_limit = self._n_chunk() if limit is None else max(1, int(limit))
        with self._lock:
            try:
                candles = candle_cache.build_oldest_candles_from_cache(
                    self._conn, timeframe_seconds, effective_limit
                )
            except Exception as e:
                self._logger.warning(f"get_oldest_history_partition: failed: {e}")
                return []
        return _candles_to_dicts(candles, None)

    def get_history_bounds(self, timeframe_seconds):
        """Return the true available output-candle time range in SQLite."""
        try:
            timeframe_seconds = int(timeframe_seconds)
        except (TypeError, ValueError):
            return {"first_time": None, "last_time": None}
        with self._lock:
            try:
                # v34: 1s/5s/15s each read their own dedicated table now
                # (see candle_cache.get_history_bounds_from_cache), instead
                # of always computing bounds off candles_1s.
                first_time, last_time = candle_cache.get_history_bounds_from_cache(
                    self._conn, timeframe_seconds
                )
                return {"first_time": first_time, "last_time": last_time}
            except Exception as e:
                self._logger.warning(f"get_history_bounds: failed: {e}")
                return {"first_time": None, "last_time": None}

    def get_range_replay_state(self, timeframe_seconds, playhead):
        """v249: forming Fixed Range candle at the Replay playhead (1s candles with time <= playhead folded)."""
        try:
            tf = int(timeframe_seconds)
            upto_ms = (int(playhead) + 1) * 1000
            if not range_tf.is_range(tf):
                return None
            with self._lock:
                return range_tf.replay_state(cb.range_reader(self._conn), tf, upto_ms)
        except Exception as e:
            self._logger.warning(f"get_range_replay_state: failed: {e}")
            return None

    def get_history_window(self, timeframe_seconds, target_time, limit=None):
        """Return one bounded partition ending at target plus one after it."""
        try:
            timeframe_seconds = int(timeframe_seconds)
            target_time = int(target_time)
        except (TypeError, ValueError):
            return {"before": [], "after": [], "target_time": None}
        effective_limit = self._n_chunk() if limit is None else max(1, int(limit))
        with self._lock:
            try:
                result = candle_cache.build_candle_window_from_cache(
                    self._conn, timeframe_seconds, target_time * 1000,
                    effective_limit, effective_limit
                )
            except Exception as e:
                self._logger.warning(f"get_history_window: failed to build window: {e}")
                return {"before": [], "after": [], "target_time": None}
        before = _candles_to_dicts(result.get("before", []), None)
        after = _candles_to_dicts(result.get("after", []), None)
        target = result.get("target_time")
        # V78: a jump that reaches the live edge must also get the live
        # overlay (seconds not yet flushed to SQLite, up to ~5s); otherwise
        # the next live push only carries 2 candles and 1s shows a 2-4s gap.
        try:
            with self._lock:  # v221: never share another thread's read snapshot
                last_cached_ms = candle_cache.get_last_cached_bucket_start_ms(self._conn)
            tf_ms = timeframe_seconds * 1000
            edge = before + after
            # v248: a range window reaches the live edge when it ran out of newer candles
            at_edge = (len(after) < effective_limit if range_tf.is_range(timeframe_seconds) else
                       last_cached_ms is None or
                       edge[-1]["time"] * 1000 >= virtual_tf.bstart_ms(timeframe_seconds, last_cached_ms))
            if edge and at_edge:
                merged = self._merge_live_overlay(timeframe_seconds, edge)
                if merged is not edge and target is not None:
                    target_s = int(target) // 1000  # target_time is ms
                    before = [c for c in merged if c["time"] <= target_s]
                    after = [c for c in merged if c["time"] > target_s]
        except Exception as e:
            self._logger.debug(f"get_history_window: live overlay merge skipped: {e}")
        return {"before": before, "after": after, "target_time": target}

    def get_history_window_packed(self, timeframe_seconds, target_time, limit=None):
        """v229: get_history_window() as compact integers (pywebview eval()s every reply)."""
        return _pack_window(self.get_history_window(timeframe_seconds, target_time, limit))

    def get_history_page_after(self, timeframe_seconds, after_time, limit=None):
        """Return up to ``limit`` candles strictly newer than ``after_time``.

        v30 sliding-window support. This is the forward counterpart of
        get_history_page(): the frontend uses it when the user reaches the
        right edge while browsing older partitions. The read stays bounded
        to one partition, so moving toward the live edge never materializes
        the whole missing history in RAM.
        """
        try:
            timeframe_seconds = int(timeframe_seconds)
            after_time_ms = int(after_time) * 1000
        except (TypeError, ValueError):
            self._logger.warning(
                f"get_history_page_after: invalid args timeframe_seconds={timeframe_seconds!r} after_time={after_time!r}"
            )
            return []

        if timeframe_seconds < 1:
            self._logger.warning(
                f"get_history_page_after: timeframe_seconds must be >= 1, got {timeframe_seconds}"
            )
            return []

        effective_limit = self._n_chunk() if limit is None else max(1, int(limit))
        with self._lock:
            try:
                candles = candle_cache.build_candles_page_after_from_cache(
                    self._conn, timeframe_seconds, after_time_ms, effective_limit
                )
                last_cached_ms = candle_cache.get_last_cached_bucket_start_ms(self._conn)
            except Exception as e:
                self._logger.warning(f"get_history_page_after: failed to build candles: {e}")
                return []

            payload = _candles_to_dicts(candles, None)
            if last_cached_ms is None:
                is_latest = not payload
            else:
                latest_bucket_ms = virtual_tf.bstart_ms(timeframe_seconds, last_cached_ms)
                is_latest = bool(payload) and payload[-1]["time"] * 1000 >= latest_bucket_ms
                if range_tf.is_range(timeframe_seconds):  # v248: ran out of newer candles
                    is_latest = bool(payload) and len(payload) < effective_limit
        # V78: same live-overlay seam fix as get_history_window().
        if is_latest or not payload:
            merged = self._merge_live_overlay(
                timeframe_seconds, payload, min_time=int(after_time) + 1
            )
            if merged is not payload and merged:
                payload = merged
                is_latest = True
        return {"candles": payload, "is_latest": is_latest}

    def get_history_page(self, timeframe_seconds, before_time, limit=None):

        try:
            timeframe_seconds = int(timeframe_seconds)
            before_time_ms = int(before_time) * 1000
        except (TypeError, ValueError):
            self._logger.warning(
                f"get_history_page: invalid args timeframe_seconds={timeframe_seconds!r} before_time={before_time!r}"
            )
            return []

        if timeframe_seconds < 1:
            self._logger.warning(f"get_history_page: timeframe_seconds must be >= 1, got {timeframe_seconds}")
            return []

        effective_limit = self._n_chunk() if limit is None else int(limit)

        with self._lock:
            try:
                candles = candle_cache.build_candles_page_from_cache(
                    self._conn, timeframe_seconds, before_time_ms, effective_limit
                )
                first_cached_ms = candle_cache.get_first_cached_bucket_start_ms(self._conn)
            except Exception as e:
                self._logger.warning(f"get_history_page: failed to build candles: {e}")
                return []

            payload = _candles_to_dicts(candles, None)
            if not payload or first_cached_ms is None:
                is_oldest = not payload
            else:
                bucket_ms = timeframe_seconds * 1000
                first_output_ms = virtual_tf.bstart_ms(timeframe_seconds, first_cached_ms)
                is_oldest = payload[0]["time"] * 1000 <= first_output_ms
        return {"candles": payload, "is_oldest": is_oldest}

    def get_history(self, timeframe_seconds, limit=None):

        try:
            timeframe_seconds = int(timeframe_seconds)
        except (TypeError, ValueError):
            self._logger.warning(f"get_history: invalid timeframe_seconds={timeframe_seconds!r}")
            return []

        if timeframe_seconds < 1:
            self._logger.warning(f"get_history: timeframe_seconds must be >= 1, got {timeframe_seconds}")
            return []

        with self._lock:
            try:
                candles = candle_cache.build_candles_from_cache(self._conn, timeframe_seconds)
            except Exception as e:
                self._logger.warning(f"get_history: failed to build candles: {e}")
                return []

        return _candles_to_dicts(candles, limit)

    # ---- v33: drawn-object persistence (trend lines, rectangles, etc.) ----
    # v33.1: also carries Object Tree folders (Fix 4) alongside objects.
    def get_drawings(self):
        """Return the previously-saved drawing state for this symbol — a
        dict with ``objects`` and ``folders`` — called once by the frontend
        at startup (drawing-persistence.js) to repopulate App.drawObjects
        and App.objectFolders."""
        if self._drawing_store is None:
            return {"objects": [], "folders": []}
        try:
            return self._drawing_store.load()
        except Exception as e:
            self._logger.warning(f"get_drawings: failed: {e}")
            return {"objects": [], "folders": []}

    def save_drawings(self, objects, folders=None, symbol=None):
        """Overwrite the on-disk store with the frontend's current full set
        of drawn objects and Object Tree folders. Called (debounced) after
        every create/move/resize/style/lock/hide/delete/rename/folder
        change — see drawing-persistence.js."""
        if self._drawing_store is None:
            return False
        try:
            return self._drawing_store.save(objects, folders, symbol)
        except Exception as e:
            self._logger.warning(f"save_drawings: failed: {e}")
            return False

    # ---- v138: Journal Mode persistence (journals live apart from drawings) --
    def get_journals(self):
        """Saved journals of this symbol: {"journals": [...], "symbol": ...}."""
        if self._journal_store is None:
            return {"journals": [], "symbol": self._symbol}
        try:
            return self._journal_store.load()
        except Exception as e:
            self._logger.warning(f"get_journals: failed: {e}")
            return {"journals": [], "symbol": self._symbol}

    def get_other_journals(self):
        """v141: the user's journals of the other symbols (read-only list for the dim folders)."""
        if self._journal_store is None:
            return {"others": []}
        try:
            return {"others": self._journal_store.list_others()}
        except Exception as e:
            self._logger.warning(f"get_other_journals: failed: {e}")
            return {"others": []}

    def save_journals(self, journals, symbol=None):
        """Overwrite this symbol's journal file (debounced by journal.js)."""
        if self._journal_store is None:
            return False
        try:
            return self._journal_store.save(journals, symbol)
        except Exception as e:
            self._logger.warning(f"save_journals: failed: {e}")
            return False

    # ---- v140: journal sharing (export / import) ---------------------------
    def get_journal_share(self):
        """{"author": "<8-digit id>", "imported": {...}} - plain data only."""
        st = self._journal_share_store
        if st is None:
            return {"author": "", "imported": {}}
        try:
            return {"author": st.author_id(), "imported": st.load_imported(), "read": st.load_read()}
        except Exception as e:
            self._logger.warning(f"get_journal_share: failed: {e}")
            return {"author": "", "imported": {}}

    def save_journal_read(self, data):
        """v141: which version of each imported journal was already opened (unread dots)."""
        if self._journal_share_store is None:
            return False
        try:
            return self._journal_share_store.save_read(data)
        except Exception as e:
            self._logger.warning(f"save_journal_read: failed: {e}")
            return False

    def save_journal_imported(self, data):
        if self._journal_share_store is None:
            return False
        try:
            return self._journal_share_store.save_imported(data)
        except Exception as e:
            self._logger.warning(f"save_journal_imported: failed: {e}")
            return False

    def save_journal_authors(self, data):  # v210
        if self._journal_share_store is None:
            return False
        try:
            return self._journal_share_store.save_authors(data)
        except Exception as e:
            self._logger.warning(f"save_journal_authors: failed: {e}")
            return False

    def export_journal_file(self, text, name):
        """Saves one exported journal (JSON text) and opens the file explorer with it selected."""
        if self._journal_share_store is None:
            return {"ok": False}
        try:
            return self._journal_share_store.export_file(text, name)
        except Exception as e:
            self._logger.warning(f"export_journal_file: failed: {e}")
            return {"ok": False}

    def request_journal_trades(self, from_time, to_time):
        """v138: closed trades of the current symbol between two broker-time
        stamps, for the Journal "Trade history" overlay. Answer arrives
        asynchronously as window.onJournalTrades(...)."""
        try:
            a, b = int(from_time), int(to_time)
        except (TypeError, ValueError):
            return {"ok": False}
        if b < a:
            a, b = b, a
        return self._enqueue_trade_cmd({"type": "journal_trades_request", "from": a, "to": b})

    def request_journal_open(self):
        """v138: refresh only the open positions (entry points) of the symbol."""
        return self._enqueue_trade_cmd({"type": "journal_trades_request", "open_only": True})

    # ---- v37: drawing-tool style defaults/presets persistence -------------
    def get_style_settings(self):
        """Return the previously-saved style settings — a dict with
        ``defaults`` (per-object-type current default style) and
        ``presets`` (per-object-type named presets) — called once by the
        frontend at startup (style-defaults.js) to repopulate its in-memory
        cache."""
        if self._style_store is None:
            return {"defaults": {}, "presets": {}}
        try:
            return self._style_store.load()
        except Exception as e:
            self._logger.warning(f"get_style_settings: failed: {e}")
            return {"defaults": {}, "presets": {}}

    def save_style_settings(self, settings):
        """Overwrite the on-disk store with the frontend's current full set
        of per-type default styles, and named presets. Called (debounced)
        whenever any of these change — see style-defaults.js."""
        if self._style_store is None:
            return False
        try:
            settings = settings or {}
            defaults = settings.get("defaults") if isinstance(settings, dict) else None
            presets = settings.get("presets") if isinstance(settings, dict) else None
            return self._style_store.save(
                defaults if isinstance(defaults, dict) else {},
                presets if isinstance(presets, dict) else {},
            )
        except Exception as e:
            self._logger.warning(f"save_style_settings: failed: {e}")
            return False

    # ---- v50.1: Canvas tab settings/presets persistence --------------------
    def get_canvas_settings(self):
        """Return the previously-saved Canvas tab state — a dict with
        ``settings`` (current field values) and ``presets`` (user-saved
        named Canvas presets) — called once by the frontend at startup
        (canvas-settings.js) to repopulate its in-memory cache."""
        if self._canvas_settings_store is None:
            return {"settings": {}, "presets": []}
        try:
            return self._canvas_settings_store.load()
        except Exception as e:
            self._logger.warning(f"get_canvas_settings: failed: {e}")
            return {"settings": {}, "presets": []}

    def save_canvas_settings(self, settings):
        """Overwrite the on-disk store with the frontend's current Canvas
        tab field values and named presets. Called (debounced) whenever
        either changes — see canvas-settings.js."""
        if self._canvas_settings_store is None:
            return False
        try:
            settings = settings or {}
            fields = settings.get("settings") if isinstance(settings, dict) else None
            presets = settings.get("presets") if isinstance(settings, dict) else None
            return self._canvas_settings_store.save(
                fields if isinstance(fields, dict) else {},
                presets if isinstance(presets, list) else [],
            )
        except Exception as e:
            self._logger.warning(f"save_canvas_settings: failed: {e}")
            return False

    # ---- v166: titlebar On/Off switches (News line, Sessions) ---------------
    def get_ui_toggles(self):
        """``{name: bool}`` of the saved titlebar switches (True = OFF)."""
        if self._canvas_settings_store is None:
            return {}
        try:
            return self._canvas_settings_store.load_ui_toggles()
        except Exception as e:
            self._logger.warning(f"get_ui_toggles: failed: {e}")
            return {}

    def save_ui_toggle(self, name, off):
        """Persist one titlebar switch so it survives closing the app."""
        if self._canvas_settings_store is None:
            return False
        try:
            return self._canvas_settings_store.save_ui_toggle(name, off)
        except Exception as e:
            self._logger.warning(f"save_ui_toggle: failed: {e}")
            return False

    # ---- v175: personal Journal text size (Ctrl + wheel in the Journal text) ----
    def get_journal_text_size(self):
        """Saved base text size (px) of the Journal text, or None."""
        if self._canvas_settings_store is None:
            return None
        try:
            return self._canvas_settings_store.load_journal_text_size()
        except Exception as e:
            self._logger.warning(f"get_journal_text_size: failed: {e}")
            return None

    def save_journal_text_size(self, size):
        if self._canvas_settings_store is None:
            return False
        try:
            return self._canvas_settings_store.save_journal_text_size(size)
        except Exception as e:
            self._logger.warning(f"save_journal_text_size: failed: {e}")
            return False

    # ---- v244: Journal checklist presets ----
    def get_journal_checklists(self):
        """Saved checklist presets ({"next", "items"}) or None."""
        if self._canvas_settings_store is None:
            return None
        try:
            return self._canvas_settings_store.load_journal_checklists()
        except Exception as e:
            self._logger.warning(f"get_journal_checklists: failed: {e}")
            return None

    def save_journal_checklists(self, data):
        if self._canvas_settings_store is None:
            return False
        try:
            return self._canvas_settings_store.save_journal_checklists(data)
        except Exception as e:
            self._logger.warning(f"save_journal_checklists: failed: {e}")
            return False

    # ---- v104: interface scale (native WebView2 zoom) ----------------------
    def _webview_zoom(self, factor=None):
        """Read (and, if ``factor`` differs, set) the WebView2 zoom on the UI
        thread. Also turns off Ctrl+wheel zoom so only this setting changes
        it. Returns the zoom now in effect, or None if unavailable."""
        form = getattr(self._window, "native", None)
        view = getattr(form, "webview", None)
        if view is None:
            return None
        from System import Func, Type  # pythonnet, already loaded by pywebview
        out = {}

        def _do():
            try:
                core = view.CoreWebView2
                if core is None:
                    return
                core.Settings.IsZoomControlEnabled = False
                cur = float(view.ZoomFactor)
                if factor is not None and abs(cur - factor) > 0.004:
                    view.ZoomFactor = float(factor)
                    cur = float(view.ZoomFactor)
                out["z"] = cur
            except Exception as e:
                out["err"] = str(e)

        form.Invoke(Func[Type](_do))
        if "err" in out:
            self._logger.debug(f"_webview_zoom failed: {out['err']}")
        return out.get("z")

    def ui_scale_apply(self, prefs=None):
        """Apply the saved interface scale (v104: fixed percent, no auto-fit).

        ``prefs`` (optional ``{"percent"}``) is saved first. Cheap and
        idempotent: nothing is touched if the zoom is unchanged. Returns the
        state the Canvas tab shows."""
        store = self._canvas_settings_store
        with self._ui_scale_lock:
            cur = ui_scale.sanitize_prefs(None)
            try:
                cur = store.load_ui_scale() if store else cur
                if isinstance(prefs, dict):
                    cur = ui_scale.sanitize_prefs(dict(cur, **prefs))
                    if store:
                        store.save_ui_scale(cur)
                self._candle_factor = ui_scale.candle_factor(cur["percent"])
                info = {"supported": False, "percent": cur["percent"], "zoom": 1.0,
                        "lazyChunk": self._n_chunk()}
                hwnd = self._hwnd() if self._window is not None else None
                if not hwnd:
                    return info
                zoom = self._webview_zoom(ui_scale.target_zoom(cur))
                if zoom is None:
                    return info
                info.update(supported=True, zoom=round(zoom, 3))
                self._apply_zoom_to_window(hwnd, zoom)
                return info
            except Exception as e:
                self._logger.warning(f"ui_scale_apply: failed: {e}")
                return {"supported": False, "percent": cur["percent"], "zoom": 1.0,
                        "lazyChunk": self._n_chunk()}

    def _apply_zoom_to_window(self, hwnd, zoom):
        """Zoomed-in UI needs a proportionally larger window: keep the minimum
        size in step, and on the first apply of a session grow the start size
        (zoom < 1 needs nothing - it only gives the page more room)."""
        self._min_w = int(self._MIN_W * max(1.0, zoom))
        self._min_h = int(self._MIN_H * max(1.0, zoom))
        if not self._ui_zoom_first:
            return
        self._ui_zoom_first = False
        if zoom <= 1.05 or self.window_is_maximized():
            return
        l, t, r, b = _win32_get_rect(hwnd)
        wl, wt, ww, wh = _win32_work_area(hwnd)
        w = min(int((r - l) * zoom), ww)
        h = min(int((b - t) * zoom), wh)
        x = min(max(l, wl), wl + ww - w)
        y = min(max(t, wt), wt + wh - h)
        _win32_set_rect(hwnd, x, y, w, h)

    # ---- v51: Keyboard Shortcuts tab bindings persistence -------------------
    def get_keyboard_shortcuts(self):
        """Return the previously-saved key bindings — a dict with
        ``bindings`` (actionId -> {ctrl, shift, alt, code} or None) —
        called once by the frontend at startup (keyboard-shortcuts.js) to
        repopulate its in-memory cache."""
        if self._keyboard_shortcuts_store is None:
            return {"bindings": {}}
        try:
            return self._keyboard_shortcuts_store.load()
        except Exception as e:
            self._logger.warning(f"get_keyboard_shortcuts: failed: {e}")
            return {"bindings": {}}

    def save_keyboard_shortcuts(self, data):
        """Overwrite the on-disk store with the frontend's current key
        bindings. Called whenever the user assigns, changes, or clears a
        shortcut — see keyboard-shortcuts.js."""
        if self._keyboard_shortcuts_store is None:
            return False
        try:
            data = data or {}
            bindings = data.get("bindings") if isinstance(data, dict) else None
            return self._keyboard_shortcuts_store.save(
                bindings if isinstance(bindings, dict) else {}
            )
        except Exception as e:
            self._logger.warning(f"save_keyboard_shortcuts: failed: {e}")
            return False

    # ---- v151: per-layout panel timeframes persistence ----------------------
    def get_panel_timeframes(self):
        if self._panel_timeframes_store is None:
            return {"bindings": {}}
        try:
            return self._panel_timeframes_store.load()
        except Exception as e:
            self._logger.warning(f"get_panel_timeframes: failed: {e}")
            return {"bindings": {}}

    def save_panel_timeframes(self, data):
        if self._panel_timeframes_store is None:
            return False
        try:
            b = data.get("bindings") if isinstance(data, dict) else None
            return self._panel_timeframes_store.save(b if isinstance(b, dict) else {})
        except Exception as e:
            self._logger.warning(f"save_panel_timeframes: failed: {e}")
            return False

    # ---- v52: Configuration tab (config.py variable overrides) --------------
    def get_app_config(self):
        """Return everything the Configuration tab needs to render itself:
        ``defaults`` (every config.py variable's original hardcoded value,
        for the tab's built-in field metadata and for "Restore to
        Default") and ``current`` (this run's actual value for each —
        i.e. the default with any saved override already applied, since
        config.py applies overrides at import time). Called once by the
        frontend at startup (app-config.js)."""
        import config
        try:
            return {
                "defaults": dict(config.CONFIG_DEFAULTS),
                "current": {k: getattr(config, k, v) for k, v in config.CONFIG_DEFAULTS.items()},
            }
        except Exception as e:
            self._logger.warning(f"get_app_config: failed: {e}")
            return {"defaults": {}, "current": {}}

    def save_app_config(self, overrides):
        """Overwrite the on-disk store with the frontend's current
        Configuration tab field values. Called (debounced) whenever the
        user edits a field — see app-config.js. Takes effect starting
        with the next launch of the app (config.py applies overrides at
        import time, before anything else has read the old values), not
        on this already-running instance."""
        if self._config_store is None:
            return False
        try:
            overrides = overrides or {}
            return self._config_store.save(overrides if isinstance(overrides, dict) else {})
        except Exception as e:
            self._logger.warning(f"save_app_config: failed: {e}")
            return False

    def restore_app_config_defaults(self):
        """Clears every saved override (equivalent to saving an empty
        overrides dict), so the next launch starts from config.py's
        original hardcoded values again. Returns the defaults dict so the
        frontend can immediately repaint the tab without a extra round
        trip. See app-config.js's "Restore to Default" button."""
        import config
        try:
            if self._config_store is not None:
                self._config_store.save({})
            return dict(config.CONFIG_DEFAULTS)
        except Exception as e:
            self._logger.warning(f"restore_app_config_defaults: failed: {e}")
            return {}

    # ---- v67.3: app name/version (single source: src/version.py) -----------
    def get_app_info(self):
        """Return the app's display name and version tag from src/version.py
        - the one place both are defined - so the frontend (custom title
        bar, About tab) never hardcodes its own copy that could drift out
        of sync with the window title/log lines this same module drives on
        the Python side."""
        import build_info
        import version as app_version
        return {"name": app_version.APP_NAME, "version": app_version.VERSION,
                "title": app_version.app_title(),
                "build": build_info.summary()}

    # ---- v68/v69: About tab update flow (check / download / apply) ----------
    def check_for_updates(self):
        """Called from the About tab's "Check for Updates" button (see
        about-panel.js). Hits GitHub's releases API once and compares the
        latest release tag to this build's own VERSION. pywebview runs each
        exposed api call on its own thread, so this network call never
        blocks the UI even though it's written synchronously here."""
        import version as app_version
        import update_checker
        result = update_checker.check_for_update(app_version.VERSION)
        d = self._notice_dir()
        if d:
            import update_notice
            update_notice.record(d, result)   # v184: manual check refreshes the red dot
        return result

    # ---- v184: daily background update notice (red dot) ----------------
    def _notice_dir(self):
        return getattr(self._config_store, "directory", None) if self._config_store is not None else None

    def get_update_badge(self):
        """Local read only: {"show", "version"} for the red dot."""
        d = self._notice_dir()
        if not d:
            return {"show": False, "version": ""}
        import update_notice
        return update_notice.badge(d)

    def run_daily_update_check(self):
        """Frontend calls this once per launch when idle; hits GitHub at most once per 24 h."""
        d = self._notice_dir()
        if not d:
            return {"show": False, "version": ""}
        try:
            import update_notice
            return update_notice.daily_check(d)
        except Exception:
            return {"show": False, "version": ""}

    def get_pending_update_info(self):
        """Local filesystem check only (no network) for an update already
        downloaded in a previous session - see update_installer.
        get_pending_update_info(). Called once when the About tab opens
        (about-panel.js's activate()) so the "close the app and switch to
        the new EXE" reminder survives the user closing the app without
        acting on it, without that requiring another "Check for Updates"
        network call."""
        import update_installer
        info = update_installer.get_pending_update_info()
        if info:
            self._pending_update_info = info
        return info

    def start_update_download(self, download_url, download_size, latest_version, asset_name=None):
        """Called once the About tab shows "update available" and the user
        clicks the download control. Runs the actual download on a
        background thread (returning immediately) and pushes progress to
        the frontend via window.evaluate_js as it goes, since a bridge
        call itself can only return once, at the very end - see
        web/js/about-panel.js's window.onUpdateDownloadProgress /
        window.onUpdateDownloadDone handlers for the JS side of this.
        Only one download runs at a time; a second click while one is
        already in flight is ignored rather than starting a race."""
        if self._update_download_thread is not None and self._update_download_thread.is_alive():
            return {"status": "already_downloading"}

        self._update_cancel_event = threading.Event()
        self._pending_update_info = None

        def _progress(downloaded, total):
            self._push_update_event("progress", {"downloaded": downloaded, "total": total})

        def _run():
            import update_installer
            try:
                exe_path = update_installer.download_update(
                    download_url, download_size, latest_version,
                    progress_callback=_progress, cancel_event=self._update_cancel_event,
                    asset_name=asset_name,
                )
                self._pending_update_info = {"version": latest_version, "exe_path": exe_path}
                self._push_update_event("done", {
                    "version": latest_version,
                    "folder": os.path.dirname(exe_path),
                    "exe_name": os.path.basename(exe_path),
                })
            except update_installer.DownloadCancelled:
                self._push_update_event("cancelled", {})
            except Exception as e:
                self._logger.warning(f"start_update_download: failed: {e}")
                self._push_update_event("error", {"message": str(e)})

        self._update_download_thread = threading.Thread(target=_run, daemon=True)
        self._update_download_thread.start()
        return {"status": "started"}

    def cancel_update_download(self):
        """Called if the user closes the progress UI mid-download. The
        background thread notices the event on its next chunk (at most
        ~256 KB later) and cleans up its partial file itself."""
        if self._update_cancel_event is not None:
            self._update_cancel_event.set()

    def open_update_folder(self):
        """Called from the "Open Update Folder" control that appears once
        a download has finished (or, on later visits to the About tab,
        whenever a previously-downloaded update is still sitting there -
        see get_pending_update_info() below). Just opens update\\ in
        Explorer.

        v71: this app no longer swaps its own EXE - see update_installer.py's
        module docstring for why (PowerShell execution policy, then AV/EDR,
        both silently blocking the handoff with no way to report why). The
        user closes the app, deletes the old EXE, and runs the one from
        update\\ themselves - a few extra clicks, but one that actually
        works every time instead of failing invisibly some of the time."""
        import update_installer
        if not self._pending_update_info:
            self._pending_update_info = update_installer.get_pending_update_info()
        if not self._pending_update_info:
            return {"status": "no_pending_update"}

        update_installer.open_update_folder()
        return {"status": "ok", "folder": update_installer._UPDATE_DIR}

    def _push_update_event(self, event, payload):
        """Pushes one {event, ...payload} object to
        window.onUpdateDownloadEvent in the frontend (see about-panel.js).
        Swallowed rather than raised if the window has since closed or
        the page hasn't wired up the handler yet - a missed progress tick
        is harmless, unlike every other evaluate_js call site in this
        file, which already follow the same never-raise pattern."""
        if self._window is None:
            return
        try:
            data = dict(payload)
            data["event"] = event
            self._window.evaluate_js(f"window.onUpdateDownloadEvent && window.onUpdateDownloadEvent({json.dumps(data)})")
        except Exception as e:
            self._logger.debug(f"_push_update_event failed: {e}")

    # ---- v66.4: About tab (reads web/About.md) -------------------------------
    def get_about_text(self):
        """Return the raw Markdown contents of web/About.md for the Setting
        panel's About tab to render (see about-panel.js). Read fresh every
        call (the file is tiny and only opened once per Setting-panel visit)
        so an edit to About.md shows up without restarting the app. Returns
        an empty string - the frontend just shows nothing - if the file is
        missing or unreadable, rather than raising into the webview bridge."""
        try:
            with open(_ABOUT_MD_PATH, "r", encoding="utf-8") as f:
                return f.read()
        except Exception as e:
            self._logger.warning(f"get_about_text: failed: {e}")
            return ""

    # ---- v56.6: MT5 Terminal Path native browse dialog ----------------------
    def browse_mt5_terminal_path(self):
        """Opens the OS's native "choose file" dialog (pywebview's
        create_file_dialog, not a hand-rolled one) so the user can point
        the MT5 Terminal Path field at their terminal.exe the same way any
        other desktop app lets you browse to an executable, instead of
        typing/pasting the full path by hand. Returns the chosen path (a
        string) or None if the dialog was cancelled or no window/dialog
        support is available. All matching of the current field value
        (pre-selecting its folder) and writing the result back into the
        input happens in app-config.js - this only ever returns a path."""
        if self._window is None:
            return None
        try:
            start_dir = ""
            try:
                import config
                current_path = getattr(config, "MT5_TERMINAL_PATH", "") or ""
                if current_path:
                    start_dir = os.path.dirname(current_path)
            except Exception:
                start_dir = ""
            result = self._window.create_file_dialog(
                webview.FileDialog.OPEN,
                directory=start_dir,
                allow_multiple=False,
                file_types=("Executable (*.exe)", "All files (*.*)"),
            )
            if not result:
                return None
            return result[0] if isinstance(result, (list, tuple)) else str(result)
        except Exception as e:
            self._logger.warning(f"browse_mt5_terminal_path: failed: {e}")
            return None

    # ---- v38.1: Market Data Overview modal ---------------------------------
    def get_legacy_backups(self):
        """v223: size of the old-format backups left by the conversion."""
        files = migrate_to_blocks.list_backups(OUTPUT_DIR)
        return {"count": len(files), "bytes": sum(size for _, size in files),
                "kept": len(db_upgrade.load_keep(OUTPUT_DIR))}  # v228

    def reset_db_upgrade_reminder(self):
        """v228: ask about the databases kept in the old format again."""
        db_upgrade.save_keep(OUTPUT_DIR, [])
        return True

    def delete_legacy_backups(self):
        """v223: only called after the user's confirming click."""
        count, freed = migrate_to_blocks.delete_backups(OUTPUT_DIR, self._logger)
        return {"count": count, "bytes": freed}

    def get_db_overview(self):
        """Return the oldest and newest available 1-second candle times for
        Market Data Overview (the frontend derives the "days of history"
        figure from the oldest, and the broker's current day from the newest).

        v61.2: the Total Seconds statistic was removed - it required a
        COUNT(*) over the whole candles_1s table on every poll, which grows
        with the history and ran under self._lock. The only query left is the
        indexed MIN(bucket_start_ms) lookup.
        """
        try:
            with self._lock:  # v221
                oldest_time, newest_time = candle_cache.get_history_bounds_from_cache(self._conn, 1)
        except Exception as e:
            self._logger.warning(f"get_db_overview: failed to read oldest/newest bucket: {e}")
            oldest_time, newest_time = None, None
        # v61.3: newest_time (same indexed lookup, MAX instead of MIN only)
        # is the broker's "now" for the Market Data Overview tab - the tab
        # must not use the PC clock to decide which calendar day is today.
        return {"oldest_time": oldest_time, "newest_time": newest_time}

    def get_daily_candle_counts(self, timeframe_seconds, year, month):
        """Per-day candle counts for one calendar month (UTC), for the
        Market Data Overview modal's per-day bar histogram — one dedicated
        table lookup per configured tolerance timeframe (see
        candle_cache._TF_TABLES), never a re-aggregation from ticks.

        v65.1: kept as its own standalone bridge method for any other/future
        caller, but the histogram itself now goes through the combined
        get_month_histogram() below instead of calling this twice (once per
        tolerance) plus get_db_overview() separately - see that method's
        docstring for why."""
        try:
            timeframe_seconds = int(timeframe_seconds)
            year = int(year)
            month = int(month)
        except (TypeError, ValueError):
            return []
        with self._lock:
            try:
                return candle_cache.get_daily_candle_counts(self._conn, timeframe_seconds, year, month)
            except Exception as e:
                self._logger.warning(f"get_daily_candle_counts: failed: {e}")
                return []

    def get_month_histogram(self, timeframe_seconds, year, month):
        """v65.1: single combined call for the Market Data Overview
        histogram - replaces the three separate pywebview bridge round-trips
        loadHistogram() used to fire on every single Year/Month/Tolerance
        change: get_daily_candle_counts(tf), get_daily_candle_counts(60), and
        get_db_overview(). Each of those is individually cheap SQL (see
        get_daily_candle_counts's own v41 perf note - an indexed per-day
        COUNT(*) BETWEEN, whose cost depends only on that one day's row
        count, never on how many total days/months the database holds), but
        every pywebview call is its own JS<->Python dispatch under
        self._lock, and the panel fired three of them, back to back, for
        every single dropdown change with no de-duplication - so switching
        months several times quickly (e.g. arrow-keying through a focused
        <select>, which fires one native "change" event per keypress) queued
        up three round-trips per keypress behind self._lock, all serialized,
        and none of them cancelled even once a later one superseded it. That
        queueing (not the SQL) is what made the tab feel sluggish once a
        database held hundreds of days: the per-request COST never grew with
        history size, but the NUMBER of requests in flight at once could.

        This does the same three lookups under ONE lock acquisition, and
        skips the second COUNT() entirely when the selected tolerance IS the
        1-minute reference (the modal's default) - the two result sets would
        be byte-for-byte identical, so there is nothing to gain from asking
        twice. The frontend's own de-duplication (a request sequence number
        in market-data-overview.js) still ignores whichever of these arrives
        after it's already been superseded.
        """
        try:
            timeframe_seconds = int(timeframe_seconds)
            year = int(year)
            month = int(month)
        except (TypeError, ValueError):
            return {"counts": [], "counts1m": [], "oldest_time": None, "newest_time": None}
        with self._lock:
            try:
                counts = candle_cache.get_daily_candle_counts(self._conn, timeframe_seconds, year, month)
                counts1m = counts if timeframe_seconds == 60 else \
                    candle_cache.get_daily_candle_counts(self._conn, 60, year, month)
                oldest_time, newest_time = candle_cache.get_history_bounds_from_cache(self._conn, 1)
            except Exception as e:
                self._logger.warning(f"get_month_histogram: failed: {e}")
                return {"counts": [], "counts1m": [], "oldest_time": None, "newest_time": None}
        return {
            "counts": counts,
            "counts1m": counts1m,
            "oldest_time": oldest_time,
            "newest_time": newest_time,
        }

    def start_backfill(self, year, month, days):
        """(v44) Fire-and-forget: enqueues a Backfill request for the given
        day numbers of one calendar month onto the window->sync-process
        command queue and returns immediately. The actual work (finding
        each day's gap(s), fetching them from MT5, writing them, rebuilding
        the affected candle-cache span) happens over in sync_process.py -
        this bridge has no MT5 connection of its own. Progress/result comes
        back asynchronously as window.onBackfillStatus(...) calls, pushed
        through live_queue by app.py's queue consumer.

        Returns {"ok": True} once the request is queued, or
        {"ok": False} if there's no command queue to send it on (e.g. an
        embedder that didn't wire one up) or the days list is empty."""
        if self._backfill_cmd_queue is None or not self._symbol:  # v232: nothing may be queued without a symbol
            self._logger.warning("start_backfill: no backfill command queue is configured; ignoring request.")
            return {"ok": False}
        try:
            year = int(year)
            month = int(month)
            days = sorted(set(int(d) for d in (days or [])))
        except (TypeError, ValueError):
            return {"ok": False}
        if not days:
            return {"ok": False}
        try:
            self._backfill_cmd_queue.put_nowait({
                "type": "backfill_request",
                "year": year,
                "month": month,
                "days": days,
            })
            return {"ok": True}
        except Exception as e:
            self._logger.warning(f"start_backfill: failed to enqueue request: {e}")
            return {"ok": False}

    # ---- v110: Setting > Market Data Overview > Economic News ---------------
    def _news_service(self):
        if self._news is None:
            from news_service import NewsService
            def push(js):
                if self._window is not None:
                    self._window.evaluate_js(js)
            self._news = NewsService((os.path.dirname(os.path.abspath(self._db_path)) if self._db_path else os.path.abspath(OUTPUT_DIR)), self._logger, push)
        return self._news

    def get_news_overview(self, year=0):
        try:
            return self._news_service().overview(year)
        except Exception as e:
            self._logger.warning(f"get_news_overview: failed: {e}")
            return {"ok": False}

    def start_news_backfill(self, week_keys, proxy):
        try:
            return self._news_service().start_backfill(week_keys, proxy)
        except Exception as e:
            self._logger.warning(f"start_news_backfill: failed: {e}")
            return {"ok": False}

    def start_news_extend(self, target_date, proxy):
        try:
            return self._news_service().start_extend(target_date, proxy)
        except Exception as e:
            self._logger.warning(f"start_news_extend: failed: {e}")
            return {"ok": False}

    # v111: chart news lines + Trade-panel News tab (read-only SQLite, see news_service.py)
    def get_news_chart(self, ts0, ts1):
        try:
            return self._news_service().chart_rows(ts0, ts1)
        except Exception as e:
            self._logger.warning(f"get_news_chart: failed: {e}")
            return {"ok": False, "rows": []}

    def get_news_rows(self, ts0, ts1, d0, d1, imp, cur):
        try:
            return self._news_service().list_rows(ts0, ts1, d0, d1, imp, cur)
        except Exception as e:
            self._logger.warning(f"get_news_rows: failed: {e}")
            return {"ok": False, "rows": []}

    def get_news_meta(self):
        try:
            return self._news_service().meta()
        except Exception as e:
            self._logger.warning(f"get_news_meta: failed: {e}")
            return {"ok": False}

    def get_news_days(self, d0, d1, imp, cur):
        try:
            return self._news_service().days_with_news(d0, d1, imp, cur)
        except Exception as e:
            self._logger.warning(f"get_news_days: failed: {e}")
            return {"ok": False, "days": []}

    def start_news_autosync(self, proxy):   # v126: weekly auto-sync of missed news weeks
        try:
            return self._news_service().auto_sync(proxy)
        except Exception as e:
            self._logger.warning(f"start_news_autosync: failed: {e}")
            return {"ok": False}

    def refresh_news_week(self, day_iso, proxy):
        try:
            return self._news_service().refresh_week(day_iso, proxy)
        except Exception as e:
            self._logger.warning(f"refresh_news_week: failed: {e}")
            return {"ok": False}

    def stop_news_job(self):
        try:
            self._news_service().stop()
            return {"ok": True}
        except Exception as e:
            self._logger.warning(f"stop_news_job: failed: {e}")
            return {"ok": False}

    # V83: Trade panel. Like start_backfill, these only enqueue a command
    # for the sync process (the only MT5 owner); results come back as
    # window.onTradePositions / window.onTradeHistory via live_queue.
    def set_trade_feed(self, active, lines=True, comm=None):
        # V84: lines=True keeps chart SL/TP lines fed while the panel is closed.
        # V85: comm = user commission per symbol {sym: {"v", "mode"}}.
        cmd = {"type": "trade_feed", "active": bool(active), "lines": bool(lines)}
        if isinstance(comm, dict):
            cmd["comm"] = comm
        return self._enqueue_trade_cmd(cmd)

    # V85: Trade panel settings saved to disk (localStorage does not survive restarts).
    _TRADE_SETTINGS = os.path.join(_PROJECT_ROOT, "output", "settings", "trade_settings", "trade_settings.json")

    def get_trade_settings(self):
        try:
            with open(self._TRADE_SETTINGS, "r", encoding="utf-8") as f:
                d = json.load(f)
            return d if isinstance(d, dict) else {}
        except Exception:
            return {}

    def save_trade_settings(self, settings):
        try:
            os.makedirs(os.path.dirname(self._TRADE_SETTINGS), exist_ok=True)
            tmp = self._TRADE_SETTINGS + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(settings or {}, f)
            os.replace(tmp, self._TRADE_SETTINGS)
            return True
        except Exception as e:
            self._logger.warning(f"save_trade_settings: failed: {e}")
            return False

    # v269: Replay accounts + history on disk, per broker server. The page sends back the
    # server it loaded from, so a late write never lands in another broker's folder.
    def _replay_call(self, name, *args):
        try:
            return getattr(self._replay_store, name)(*args)
        except Exception as e:
            self._logger.warning(f"replay_{name}: failed: {e}")
            return None

    def replay_load(self):
        return self._replay_call("load", self._server)

    def replay_view(self, acc_id=None):
        return self._replay_call("view", self._server, acc_id)

    def replay_select(self, server, acc_id):
        return self._replay_call("select", server, acc_id)

    def replay_save(self, server, account):
        return bool(self._replay_call("save", server, account))

    def replay_delete(self, server, acc_id):
        return bool(self._replay_call("delete", server, acc_id))

    def replay_add_trade(self, server, acc_id, trade):
        return bool(self._replay_call("add_trade", server, acc_id, trade))

    # V84: trade actions. "ts" lets the sync process refuse a stale command.
    def trade_open(self, params):
        return self._enqueue_trade_action("trade_open", params)

    def trade_pending(self, params):  # V88
        return self._enqueue_trade_action("trade_pending", params)

    def trade_cancel(self, params):  # V88
        return self._enqueue_trade_action("trade_cancel", params)

    def trade_modify(self, params):
        return self._enqueue_trade_action("trade_modify", params)

    def trade_close(self, params):
        return self._enqueue_trade_action("trade_close", params)

    def trade_riskfree(self, params):
        return self._enqueue_trade_action("trade_riskfree", params)

    def _enqueue_trade_action(self, kind, params):
        cmd = dict(params or {})
        cmd["type"] = kind
        cmd["ts"] = time.time()
        if kind in ("trade_open", "trade_pending"):
            cmd.setdefault("symbol", self._symbol)
        return self._enqueue_trade_cmd(cmd)

    def set_live_virtual_timeframes(self, tfs):
        """v235: tell the sync process which virtual timeframes are on screen, so it only folds those live."""
        try:
            want = sorted({int(t) for t in (tfs or []) if virtual_tf.is_virtual(t)})
        except (TypeError, ValueError):
            return {"ok": False}
        with self._live_overlay_lock:  # v238: an unfed overlay goes stale and would beat fresher cache rows when shown again
            self._vtf_want = set(want)
            for vtf in [t for t in self._live_overlay if virtual_tf.is_virtual(t) and t not in want]:
                del self._live_overlay[vtf]
        if not any(range_tf.is_range(t) for t in want):
            range_tf.clear_cache()  # v249: no panel shows a Range timeframe any more - free its segments
        return self._enqueue_trade_cmd({"type": "vtf_live", "tfs": want})

    def _resend_vtf_want(self):
        """v249: a new sync process (symbol / broker change) knows no shown timeframes; hand it the current set again."""
        want = self._vtf_want
        if want is not None:
            self._enqueue_trade_cmd({"type": "vtf_live", "tfs": sorted(want)})

    def request_trade_history(self, period="week"):
        period = period if period in ("today", "week", "month") else "week"
        return self._enqueue_trade_cmd({"type": "trade_history_request", "period": period})

    def _enqueue_trade_cmd(self, cmd):
        if self._backfill_cmd_queue is None or not self._symbol:  # v232: nothing may be queued without a symbol
            return {"ok": False}
        try:
            self._backfill_cmd_queue.put_nowait(cmd)
            return {"ok": True}
        except Exception as e:
            self._logger.debug(f"trade command enqueue failed: {e}")
            return {"ok": False}

    def start_extend(self, target_date):
        """(v46) Fire-and-forget, mirroring start_backfill() above: enqueues
        an Extend request (push the oldest available history back to
        `target_date`, a "YYYY-MM-DD" string) onto the window->sync-process
        command queue and returns immediately. The actual day-by-day MT5
        fetch and the single bounded candle-cache rebuild at the end happen
        in sync_process.py's _process_extend_request - this bridge has no
        MT5 connection of its own. Progress/result comes back asynchronously
        as window.onExtendStatus(...) calls, pushed through live_queue by
        app.py's queue consumer.

        Returns {"ok": True} once the request is queued, or {"ok": False}
        if there's no command queue configured, target_date isn't a
        well-formed "YYYY-MM-DD" string, or it isn't strictly older than
        the currently cached oldest data (mirrors the frontend's own check
        mark visibility rule, so a stale/tampered call can't slip through)."""
        if self._backfill_cmd_queue is None or not self._symbol:  # v232: nothing may be queued without a symbol
            self._logger.warning("start_extend: no backfill command queue is configured; ignoring request.")
            return {"ok": False}
        try:
            target_date = str(target_date).strip()
            datetime.strptime(target_date, "%Y-%m-%d")
        except (TypeError, ValueError):
            return {"ok": False}
        with self._lock:
            try:
                oldest_sec, _ = candle_cache.get_history_bounds_from_cache(self._conn, 1)
            except Exception as e:
                self._logger.warning(f"start_extend: failed to read oldest bucket: {e}")
                oldest_sec = None
        if oldest_sec is not None:
            oldest_date_str = datetime.utcfromtimestamp(oldest_sec).strftime("%Y-%m-%d")
            if target_date >= oldest_date_str:  # plain ISO-8601 strings compare chronologically
                self._logger.info(
                    f"start_extend: target {target_date} is not older than the current oldest data "
                    f"({oldest_date_str}); ignoring."
                )
                return {"ok": False}
        try:
            self._backfill_cmd_queue.put_nowait({
                "type": "extend_request",
                "target_date": target_date,
            })
            return {"ok": True}
        except Exception as e:
            self._logger.warning(f"start_extend: failed to enqueue request: {e}")
            return {"ok": False}

    # ------------------------------------------------------------------
    # v53: custom frameless title bar support. The native OS title bar is
    # gone (see webview.create_window(frameless=True) in app.py), so the
    # page's own #custom-titlebar strip drives window movement (via the
    # ".pywebview-drag-region" CSS class - handled natively by pywebview,
    # no python call involved) and these three window actions plus the
    # edge/corner resize grips below.
    # ------------------------------------------------------------------
    def set_window(self, window, title=None):
        self._window = window
        # v53.1: the exact title string the window was created with, used
        # to locate its real OS HWND via FindWindowW - see the _win32_*
        # helpers above. The app never calls window.set_title() at
        # runtime (confirmed: no such call anywhere in this codebase), so
        # this stays valid for the whole run even after a symbol switch.
        self._window_title = title
        self._hwnd_cache = None
        self._native = False
        # v137: apply the native frame styles ON THE WINDOW'S OWN GUI THREAD.
        # v136 used only events.shown, but pywebview runs 'shown' handlers on a
        # fresh worker thread, and SetWindowSubclass() fails when called from a
        # thread that does not own the window. So _win32_make_native() returned
        # False, self._native stayed False and the page silently fell back to
        # the manual SetWindowPos drag - which Windows never treats as a real
        # window move, so Snap Layouts / edge-snap never appeared.
        # 'before_show' runs synchronously on the GUI thread; 'shown' stays as a
        # retry and marshals itself onto that thread.
        if _IS_WINDOWS:
            for ev in ("before_show", "shown"):
                try:
                    getattr(self._window.events, ev).__iadd__(self._v136_make_native)
                except Exception as e:
                    self._logger.warning(f"native window hook '{ev}' failed: {e}")

    def _run_on_gui_thread(self, fn):
        """Run fn on the thread that owns the WinForms window."""
        native = getattr(self._window, "native", None)
        if native is not None:
            try:
                if native.InvokeRequired:
                    from System import Func, Type
                    native.Invoke(Func[Type](fn))
                    return
            except Exception as e:
                self._logger.warning(f"native window: GUI-thread dispatch failed: {e}")
                return  # never run it off-thread: it would fail again
        fn()

    def _hwnd_from_native(self):
        native = getattr(self._window, "native", None)
        try:
            return int(native.Handle.ToInt64()) if native is not None else None
        except Exception:
            return None

    def _v136_make_native(self, *a):
        if not _IS_WINDOWS or self._native:
            return

        def work():
            if self._native:
                return
            hwnd = self._hwnd_from_native() or self._hwnd()
            if not hwnd:
                self._logger.warning("native window: HWND not found yet, will retry")
                return
            try:
                ok = bool(_win32_make_native(
                    hwnd, lambda: (self._min_w, self._min_h)))
            except Exception as e:
                self._logger.warning(f"native window setup failed: {e}")
                return
            if ok:
                self._hwnd_cache = hwnd
                self._native = True
                self._logger.info("native window styles applied (Snap / Win+Arrows enabled)")
            else:
                self._logger.warning("native window setup returned False (SetWindowSubclass failed)")

        self._run_on_gui_thread(work)

    def _hwnd(self):
        if not _IS_WINDOWS or not self._window_title:
            return None
        if self._hwnd_cache:
            return self._hwnd_cache
        try:
            hwnd = _win32_find_hwnd(self._window_title)
        except Exception as e:
            self._logger.debug(f"_hwnd lookup failed: {e}")
            hwnd = None
        self._hwnd_cache = hwnd
        return hwnd

    def window_minimize(self):
        if self._window is None:
            return
        try:
            self._window.minimize()
        except Exception as e:
            self._logger.debug(f"window_minimize failed: {e}")

    def window_close(self):
        if self._window is None:
            return
        try:
            self._window.destroy()
        except Exception as e:
            self._logger.debug(f"window_close failed: {e}")

    def window_toggle_maximize(self):
        """v136: real OS maximize/restore (work area, taskbar visible).
        Returns the new is-maximized state."""
        if self._window is None:
            return False
        hwnd = self._hwnd()
        try:
            if hwnd and self._native:
                _win32_show(hwnd, not _win32_is_zoomed(hwnd))
                return _win32_is_zoomed(hwnd)
            if hwnd:  # fallback if native styles could not be applied
                if self._maximized and self._restore_geometry:
                    x, y, w, h = self._restore_geometry
                    _win32_set_rect(hwnd, x, y, w, h)
                    self._maximized = False
                else:
                    l, t, r, b = _win32_get_rect(hwnd)
                    self._restore_geometry = (l, t, r - l, b - t)
                    x, y, w, h = _win32_work_area(hwnd)
                    _win32_set_rect(hwnd, x, y, w, h)
                    self._maximized = True
            else:
                if self._maximized and self._restore_geometry:
                    w, h, x, y = self._restore_geometry
                    self._window.resize(w, h)
                    self._window.move(x, y)
                    self._maximized = False
                else:
                    self._restore_geometry = (
                        self._window.width, self._window.height,
                        self._window.x, self._window.y,
                    )
                    screen = webview.screens[0]
                    self._window.move(0, 0)
                    self._window.resize(screen.width, screen.height)
                    self._maximized = True
        except Exception as e:
            self._logger.debug(f"window_toggle_maximize failed: {e}")
        return self._maximized

    def _fs_chrome(self, hwnd, on):
        """v151: remove the resize frame + DWM border/rounded corners while in
        full screen so no 1px gap remains around the monitor edges."""
        try:
            st = _user32.GetWindowLongPtrW(hwnd, _GWL_STYLE)
            if on:
                self._fs_style = st
                st &= ~_WS_THICKFRAME
            else:
                st = self._fs_style if getattr(self, "_fs_style", None) is not None else (st | _WS_THICKFRAME)
            _user32.SetWindowLongPtrW(hwnd, _GWL_STYLE, st)
            _user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0004 | 0x0010 | 0x0020)
        except Exception as e:
            self._logger.debug(f"_fs_chrome style failed: {e}")
        try:
            dwm = ctypes.windll.dwmapi
            dwm.DwmSetWindowAttribute.argtypes = [
                _wintypes.HWND, _wintypes.DWORD, ctypes.c_void_p, _wintypes.DWORD]
            for attr, val in ((34, 0xFFFFFFFE if on else 0xFFFFFFFF), (33, 1 if on else 0)):
                v = ctypes.c_uint(val)
                dwm.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(v), 4)
        except Exception:
            pass  # Windows 10: attributes not supported, nothing to do

    def window_set_fullscreen(self, on):
        """v151: full screen over the taskbar (topmost full-monitor rect) / back."""
        if self._window is None:
            return False
        on = bool(on)
        if on == self._fullscreen:
            return self._fullscreen
        hwnd = self._hwnd()
        try:
            if hwnd:
                if on:
                    self._fs_was_zoomed = bool(self._native and _win32_is_zoomed(hwnd))
                    # v169: no restore-then-resize step when maximized (it made the window
                    # shrink to a corner and flash black); resize it straight to the monitor.
                    l, t, r, b = _win32_get_rect(hwnd)
                    self._fs_rect = (l, t, r - l, b - t)
                    self._fs_chrome(hwnd, True)
                    x, y, w, h = _win32_full_monitor(hwnd)
                    _win32_set_rect(hwnd, x, y, w, h, topmost=True)
                else:
                    self._fs_chrome(hwnd, False)
                    if self._fs_was_zoomed:
                        x, y, w, h = _win32_work_area(hwnd)   # v169: back to the maximized rect, still maximized
                        _win32_set_rect(hwnd, x, y, w, h, topmost=False)
                    elif self._fs_rect:
                        x, y, w, h = self._fs_rect
                        _win32_set_rect(hwnd, x, y, w, h, topmost=False)
                    else:
                        _win32_set_topmost(hwnd, False)
            else:
                self._window.toggle_fullscreen()
            self._fullscreen = on
        except Exception as e:
            self._logger.debug(f"window_set_fullscreen failed: {e}")
        return self._fullscreen

    def window_is_maximized(self):
        """v136: lets the page sync its icon after Snap / Win+Up."""
        hwnd = self._hwnd()
        if hwnd and self._native:
            return _win32_is_zoomed(hwnd)
        return bool(self._maximized)

    def window_native_drag(self, edge=None):
        """v136: start the OS move (edge None) or resize loop; returns
        False if unavailable so the page uses the manual drag fallback."""
        hwnd = self._hwnd()
        if not (hwnd and self._native):
            return False
        try:
            if edge is None:
                ht = 2  # HTCAPTION
            elif edge in _HT:
                if _win32_is_zoomed(hwnd):
                    return True
                ht = _HT[edge]
            else:
                return False
            # v137: the press was captured by the WebView2 child window, which
            # shares the form's input queue. ReleaseCapture() only works from
            # the GUI thread (js_api calls arrive on a worker thread, where it
            # silently did nothing and the OS move loop never started).
            self._run_on_gui_thread(lambda: _win32_native_nc_drag(hwnd, ht))
            return True
        except Exception as e:
            self._logger.debug(f"window_native_drag failed: {e}")
            return False

    def window_set_topmost(self, on):
        """v136: kept for compatibility; the window is never topmost."""
        return None

    def _leave_maximized(self):
        self._maximized = False

    _MIN_W, _MIN_H = 800, 500

    # v55.4: explicit custom-titlebar dragging. The previous version relied
    # on pywebview's internal .pywebview-drag-region handling, which is not
    # consistently honored by all supported backends/configurations when
    # easy_drag=False is used. Keep the same baseline+cumulative-delta model
    # as resize so movement remains exact and does not accumulate drift.
    def window_drag_begin(self):
        """Snapshot the real OS window position before a title-bar drag."""
        if self._window is None:
            return
        hwnd = self._hwnd()
        try:
            if hwnd:
                l, t, r, b = _win32_get_rect(hwnd)
                self._drag_baseline = (l, t)
                self._drag_cursor0 = win_drag.get_cursor_pos()  # v104
            else:
                self._drag_baseline = (self._window.x, self._window.y)
            # A manual drag is a user move, so it leaves pseudo-maximized mode.
            self._leave_maximized()
        except Exception as e:
            self._logger.debug(f"window_drag_begin failed: {e}")
            self._drag_baseline = None

    def window_drag_move(self, dx, dy):
        """Move the frameless window by cumulative screen-pixel deltas."""
        if self._window is None or not getattr(self, "_drag_baseline", None):
            return
        try:
            x0, y0 = self._drag_baseline
            dx, dy = self._cursor_delta(self._drag_cursor0, dx, dy)  # v104
            x, y = x0 + dx, y0 + dy
            hwnd = self._hwnd()
            if hwnd:
                # Keep the current size; only the top-left position changes.
                l, t, r, b = _win32_get_rect(hwnd)
                _win32_set_rect(hwnd, x, y, r - l, b - t)
            else:
                self._window.move(x, y)
        except Exception as e:
            self._logger.debug(f"window_drag_move failed: {e}")

    def window_drag_end(self):
        self._drag_baseline = None
        self._drag_cursor0 = None

    def _cursor_delta(self, cursor0, dx, dy):
        """v104: JS mouse deltas change unit with the page zoom, so on Windows
        the delta is re-read from the real cursor (physical px); the JS values
        remain the fallback."""
        cur = win_drag.get_cursor_pos() if cursor0 else None
        if cur:
            return cur[0] - cursor0[0], cur[1] - cursor0[1]
        return int(dx), int(dy)

    def window_resize_begin(self):
        """Called on mousedown on one of the .resize-grip edge/corner
        strips in index.html - snapshots the window's geometry so every
        subsequent window_resize_move() call during that same drag can
        compute an absolute new geometry from a fixed baseline plus the
        cumulative screen-pixel delta, instead of compounding small
        per-frame deltas (which drifts under the throttling used on the
        JS side). Uses the real Win32 HWND when available - same reason
        as window_toggle_maximize above (pywebview's own Window.x/y/
        width/height don't reflect the OS's actual geometry on WinForms).
        """
        if self._window is None:
            return
        hwnd = self._hwnd()
        try:
            if hwnd:
                l, t, r, b = _win32_get_rect(hwnd)
                self._resize_baseline = (r - l, b - t, l, t)
                self._resize_cursor0 = win_drag.get_cursor_pos()  # v104
            else:
                self._resize_baseline = (
                    self._window.width, self._window.height,
                    self._window.x, self._window.y,
                )
        except Exception as e:
            self._logger.debug(f"window_resize_begin failed: {e}")
            self._resize_baseline = None

    def window_resize_move(self, edge, dx, dy):
        """edge is one of n/s/e/w/ne/nw/se/sw. dx/dy are the cumulative
        mouse movement in screen pixels since window_resize_begin(). Grips
        on the top/left move the window as well as resizing it, so that
        edge stays under the cursor - the opposite edge/corner stays fixed
        in place, exactly like a native OS resize border.
        """
        if self._window is None or not getattr(self, "_resize_baseline", None):
            return
        try:
            w0, h0, x0, y0 = self._resize_baseline
            dx, dy = self._cursor_delta(self._resize_cursor0, dx, dy)  # v104
            w, h, x, y = w0, h0, x0, y0
            if "e" in edge:
                w = w0 + dx
            if "s" in edge:
                h = h0 + dy
            if "w" in edge:
                w = w0 - dx
                x = x0 + dx
            if "n" in edge:
                h = h0 - dy
                y = y0 + dy
            min_w, min_h = self._min_w, self._min_h  # v104: follows the UI zoom
            w = max(w, min_w)
            h = max(h, min_h)
            # If a min-size clamp kicked in on an edge that also moves the
            # window, keep the fixed edge fixed rather than letting x/y
            # drift past it.
            if "w" in edge and w == min_w:
                x = x0 + (w0 - min_w)
            if "n" in edge and h == min_h:
                y = y0 + (h0 - min_h)
            hwnd = self._hwnd()
            if hwnd:
                _win32_set_rect(hwnd, x, y, w, h)
            else:
                self._window.resize(w, h)
                if "w" in edge or "n" in edge:
                    self._window.move(x, y)
            self._leave_maximized()
        except Exception as e:
            self._logger.debug(f"window_resize_move failed: {e}")

    def window_resize_end(self):
        self._resize_baseline = None
        self._resize_cursor0 = None

    def _read_log_file(self, path, start):
        """Read appended bytes from one daily log file.

        ``start`` is a byte offset. If the active system-day file changes or
        becomes smaller, the caller resets the visible tail rather than mixing
        two days.
        """
        if not path:
            return "", start, False
        try:
            size = os.path.getsize(path)
        except OSError:
            return "", start, False

        reset = False
        if start is None:
            start = max(0, size - LOG_PANEL_INITIAL_BYTES)
        elif start > size:
            start = 0
            reset = True

        try:
            with open(path, "rb") as f:
                f.seek(start)
                chunk = f.read()
        except OSError as e:
            self._logger.debug(f"read_log_tail: could not read {path!r}: {e}")
            return "", start, False

        return chunk.decode("utf-8", errors="replace"), start + len(chunk), reset

    def read_log_tail(self, offset=None):
        """Return only the current application's in-memory session log.

        The UI no longer reads the shared daily disk file. A monotonic sequence
        cursor lets the frontend fetch only newly appended records, while the
        bounded buffer makes the display memory usage predictable. The daily
        file remains an output sink for non-DATABASE records only.
        """
        buffer = self._session_log_buffer
        previous = offset or {}
        cursor = previous.get("seq")

        if buffer is not None:
            text, new_cursor, reset = buffer.read_since(
                cursor=cursor,
                initial_bytes=LOG_PANEL_INITIAL_BYTES,
            )
            return {
                "path": None,
                "text": text,
                "offset": {"seq": new_cursor},
                "reset": bool(reset),
            }

        # Compatibility fallback for embedders that construct ChartBridge
        # without the standard logger_setup session buffer.
        active_path = current_log_path()
        previous_path = previous.get("path")
        start = previous.get("offset")
        reset = bool(previous_path and previous_path != active_path)
        if reset:
            start = None
        text, new_offset, file_reset = self._read_log_file(active_path, start)
        return {
            "path": active_path,
            "text": text,
            "offset": {"path": active_path, "offset": new_offset},
            "reset": bool(reset or file_reset),
        }

    def close(self):
        if self._news is not None:
            self._news.stop()  # v110
        with self._lock:
            try:
                self._conn.close()
            except Exception:
                pass

