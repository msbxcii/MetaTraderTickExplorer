# -*- coding: utf-8 -*-
"""Startup splash screen (Adobe style).

A borderless, click-through, per-pixel-alpha window that shows
``web/assets/startWindow.png`` centred on the monitor the moment ``app.py``
starts, and fades away once the chart window is ready.

Design notes
------------
* Pure ctypes (user32 / gdi32 / gdiplus). No Pillow, no tkinter, no pywebview:
  this module must import in a few milliseconds because it is the FIRST thing
  app.py imports, before numpy / MetaTrader5 / pywebview are loaded.
* It runs on its own daemon thread with its own message pump. The picture is
  composed once into a premultiplied-alpha DIB and handed to
  UpdateLayeredWindow, so Windows keeps showing it even while the main thread
  is busy importing heavy modules.
* Private DLL handles (``WinDLL``), like win_drag.py: pywebview/pythonnet
  re-declare prototypes on the shared ``ctypes.windll`` objects.
* DPI: the splash thread opts into per-monitor-v2 awareness for ITS OWN
  windows only (SetThreadDpiAwarenessContext), so the picture is sharp on
  125/150/200 % displays and the rest of the process is left untouched.
* Everything is best-effort: any failure leaves the app starting exactly as
  it did without a splash (``is_active()`` stays False).

Public API (all safe to call from any thread, never raise)
----------------------------------------------------------
    start()              show the splash (no-op if already showing)
    is_active()          True while the splash window exists
    remaining_min()      seconds until the minimum on-screen time is reached
    close(immediate=False)  fade out and destroy (immediate=True: no wait,
                            no fade - used right before another window opens)
"""
import ctypes
import os
import sys
import threading
import time

# ---- tuning knobs ---------------------------------------------------------
# Adobe-style: a FIXED size in device-independent pixels (DIP), the same
# physical-to-eye size for everybody whatever the monitor resolution is.
# Measured from Illustrator on 2560x1440 @ 125 %: 750x500 px = 600x400 DIP.
# Height follows the image's own 3:2 ratio. Real pixels = DIP * (monitor DPI / 96).
LOGICAL_WIDTH = 600
# Safety only: never wider than this share of the monitor (tiny screens).
MAX_SCREEN_FRACTION = 0.9
# Avoid a flash when the app starts very fast: the splash stays at least this
# long (seconds). Set to 0 to close it the instant the app is ready.
MIN_VISIBLE_SECONDS = 2.0
FADE_IN_SECONDS = 0.14
FADE_OUT_SECONDS = 0.22
# Safety net: if nobody ever calls close(), disappear after this long.
MAX_VISIBLE_SECONDS = 60.0

_IS_WINDOWS = sys.platform == "win32"


def _is_mp_child():
    """v172: True inside a multiprocessing child (sync process, Get Started
    wizard). In a PyInstaller EXE a spawned child re-runs app.py from the top
    and multiprocessing.freeze_support() - which is what renames the process
    away from "MainProcess" - only runs at the BOTTOM of app.py. So at the
    moment app.py's module-level code asks for a splash, a child still looks
    like the main process; it opened its own splash that nobody ever closes
    (and, with the GIL held by mt5.initialize(), could not even time out).
    The command line is the only reliable signal that early."""
    try:
        return any(str(a).startswith("--multiprocessing-fork") or "multiprocessing.spawn" in str(a)
                   for a in sys.argv)
    except Exception:
        return False


_IMAGE_REL = os.path.join("web", "assets", "startWindow.png")


def _image_path():
    if getattr(sys, "frozen", False):
        root = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(sys.executable)))
    else:
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(root, _IMAGE_REL)


if _IS_WINDOWS:
    import ctypes.wintypes as wt

    _u32 = ctypes.WinDLL("user32", use_last_error=True)
    _g32 = ctypes.WinDLL("gdi32", use_last_error=True)
    _gp = ctypes.WinDLL("gdiplus", use_last_error=True)
    try:
        _sh = ctypes.WinDLL("shcore", use_last_error=True)
    except OSError:
        _sh = None

    class _POINT(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

    class _SIZE(ctypes.Structure):
        _fields_ = [("cx", ctypes.c_long), ("cy", ctypes.c_long)]

    class _RECT(ctypes.Structure):
        _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long),
                    ("right", ctypes.c_long), ("bottom", ctypes.c_long)]

    class _MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", _RECT),
                    ("rcWork", _RECT), ("dwFlags", wt.DWORD)]

    class _BLENDFUNCTION(ctypes.Structure):
        _fields_ = [("BlendOp", ctypes.c_ubyte), ("BlendFlags", ctypes.c_ubyte),
                    ("SourceConstantAlpha", ctypes.c_ubyte), ("AlphaFormat", ctypes.c_ubyte)]

    class _BITMAPINFOHEADER(ctypes.Structure):
        _fields_ = [("biSize", wt.DWORD), ("biWidth", ctypes.c_long), ("biHeight", ctypes.c_long),
                    ("biPlanes", wt.WORD), ("biBitCount", wt.WORD), ("biCompression", wt.DWORD),
                    ("biSizeImage", wt.DWORD), ("biXPelsPerMeter", ctypes.c_long),
                    ("biYPelsPerMeter", ctypes.c_long), ("biClrUsed", wt.DWORD),
                    ("biClrImportant", wt.DWORD)]

    class _BITMAPINFO(ctypes.Structure):
        _fields_ = [("bmiHeader", _BITMAPINFOHEADER), ("bmiColors", wt.DWORD * 3)]

    class _GdiplusStartupInput(ctypes.Structure):
        _fields_ = [("GdiplusVersion", ctypes.c_uint32), ("DebugEventCallback", ctypes.c_void_p),
                    ("SuppressBackgroundThread", wt.BOOL), ("SuppressExternalCodecs", wt.BOOL)]

    class _MSG(ctypes.Structure):
        _fields_ = [("hwnd", wt.HWND), ("message", wt.UINT), ("wParam", wt.WPARAM),
                    ("lParam", wt.LPARAM), ("time", wt.DWORD), ("pt", _POINT)]

    _VP = ctypes.c_void_p

    _u32.CreateWindowExW.restype = wt.HWND
    _u32.CreateWindowExW.argtypes = [wt.DWORD, wt.LPCWSTR, wt.LPCWSTR, wt.DWORD,
                                     ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                     wt.HWND, _VP, _VP, _VP]
    _u32.DestroyWindow.argtypes = [wt.HWND]
    _u32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
    _u32.GetCursorPos.argtypes = [ctypes.POINTER(_POINT)]
    _u32.MonitorFromPoint.restype = _VP
    _u32.MonitorFromPoint.argtypes = [_POINT, wt.DWORD]
    _u32.GetMonitorInfoW.argtypes = [_VP, ctypes.POINTER(_MONITORINFO)]
    _u32.GetDC.restype = _VP
    _u32.GetDC.argtypes = [wt.HWND]
    _u32.ReleaseDC.argtypes = [wt.HWND, _VP]
    _u32.UpdateLayeredWindow.argtypes = [wt.HWND, _VP, ctypes.POINTER(_POINT), ctypes.POINTER(_SIZE),
                                         _VP, ctypes.POINTER(_POINT), wt.DWORD,
                                         ctypes.POINTER(_BLENDFUNCTION), wt.DWORD]
    _u32.PeekMessageW.argtypes = [ctypes.POINTER(_MSG), wt.HWND, wt.UINT, wt.UINT, wt.UINT]
    _u32.TranslateMessage.argtypes = [ctypes.POINTER(_MSG)]
    _u32.DispatchMessageW.argtypes = [ctypes.POINTER(_MSG)]
    _u32.SetThreadDpiAwarenessContext.restype = _VP
    _u32.SetThreadDpiAwarenessContext.argtypes = [_VP]

    _g32.CreateCompatibleDC.restype = _VP
    _g32.CreateCompatibleDC.argtypes = [_VP]
    _g32.CreateDIBSection.restype = _VP
    _g32.CreateDIBSection.argtypes = [_VP, ctypes.POINTER(_BITMAPINFO), wt.UINT,
                                      ctypes.POINTER(_VP), _VP, wt.DWORD]
    _g32.SelectObject.restype = _VP
    _g32.SelectObject.argtypes = [_VP, _VP]
    _g32.DeleteObject.argtypes = [_VP]
    _g32.DeleteDC.argtypes = [_VP]

    for _name, _args in (
        ("GdiplusStartup", [ctypes.POINTER(_VP), ctypes.POINTER(_GdiplusStartupInput), _VP]),
        ("GdipCreateBitmapFromFile", [wt.LPCWSTR, ctypes.POINTER(_VP)]),
        ("GdipGetImageWidth", [_VP, ctypes.POINTER(ctypes.c_uint)]),
        ("GdipGetImageHeight", [_VP, ctypes.POINTER(ctypes.c_uint)]),
        ("GdipCreateBitmapFromScan0", [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                       _VP, ctypes.POINTER(_VP)]),
        ("GdipGetImageGraphicsContext", [_VP, ctypes.POINTER(_VP)]),
        ("GdipSetInterpolationMode", [_VP, ctypes.c_int]),
        ("GdipSetPixelOffsetMode", [_VP, ctypes.c_int]),
        ("GdipSetCompositingMode", [_VP, ctypes.c_int]),
        ("GdipCreateImageAttributes", [ctypes.POINTER(_VP)]),
        ("GdipSetImageAttributesWrapMode", [_VP, ctypes.c_int, ctypes.c_uint32, wt.BOOL]),
        ("GdipDrawImageRectRectI", [_VP, _VP, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, _VP, _VP, _VP]),
        ("GdipDisposeImageAttributes", [_VP]),
        ("GdipDeleteGraphics", [_VP]),
        ("GdipDisposeImage", [_VP]),
    ):
        getattr(_gp, _name).argtypes = _args

    _gdiplus_lock = threading.Lock()
    _gdiplus_token = [None]

    def _gdiplus_startup():
        """GDI+ is started once per process and deliberately never shut down
        (the leak is a few KB; shutting it down could race a later splash)."""
        with _gdiplus_lock:
            if _gdiplus_token[0] is None:
                token = _VP()
                inp = _GdiplusStartupInput(1, None, 0, 0)
                if _gp.GdiplusStartup(ctypes.byref(token), ctypes.byref(inp), None) != 0:
                    raise OSError("GdiplusStartup failed")
                _gdiplus_token[0] = token.value or 1
            return True


class _Splash:
    def __init__(self):
        self.thread = None
        self.ready = threading.Event()      # window is created (or failed)
        self.ok = False
        self.close_event = threading.Event()
        self.immediate = False
        self.shown_at = None                # monotonic time the picture became visible
        self.hwnd = None

    # -- worker thread ------------------------------------------------------
    def run(self):
        hwnd = hdc_screen = hdc_mem = hbmp = old_bmp = None
        try:
            try:  # per-monitor-v2 for this thread's windows only (Win10 1703+)
                _u32.SetThreadDpiAwarenessContext(_VP(-4))
            except Exception:
                pass

            path = _image_path()
            if not os.path.isfile(path):
                return
            _gdiplus_startup()

            img = _VP()
            if _gp.GdipCreateBitmapFromFile(path, ctypes.byref(img)) != 0 or not img.value:
                return
            iw, ih = ctypes.c_uint(), ctypes.c_uint()
            _gp.GdipGetImageWidth(img, ctypes.byref(iw))
            _gp.GdipGetImageHeight(img, ctypes.byref(ih))
            iw, ih = int(iw.value), int(ih.value)
            if iw <= 0 or ih <= 0:
                _gp.GdipDisposeImage(img)
                return

            # -- geometry: centred on the monitor under the cursor -----------
            pt = _POINT()
            _u32.GetCursorPos(ctypes.byref(pt))
            hmon = _u32.MonitorFromPoint(pt, 2)  # MONITOR_DEFAULTTONEAREST
            mi = _MONITORINFO()
            mi.cbSize = ctypes.sizeof(_MONITORINFO)
            _u32.GetMonitorInfoW(hmon, ctypes.byref(mi))
            mx, my = mi.rcMonitor.left, mi.rcMonitor.top
            mw, mh = mi.rcMonitor.right - mx, mi.rcMonitor.bottom - my
            if mw <= 0 or mh <= 0:
                mw, mh, mx, my = 1920, 1080, 0, 0

            scale = 1.0
            try:  # effective DPI of that monitor (125 % -> 120 dpi -> 1.25)
                if _sh is not None:
                    dx, dy = ctypes.c_uint(96), ctypes.c_uint(96)
                    if _sh.GetDpiForMonitor(_VP(hmon), 0, ctypes.byref(dx), ctypes.byref(dy)) == 0 and dx.value:
                        scale = dx.value / 96.0
            except Exception:
                pass
            w = int(round(LOGICAL_WIDTH * scale))
            h = int(round(w * ih / float(iw)))
            if w > mw * MAX_SCREEN_FRACTION or h > mh * MAX_SCREEN_FRACTION:
                f = min(mw * MAX_SCREEN_FRACTION / w, mh * MAX_SCREEN_FRACTION / h)
                w, h = int(w * f), int(h * f)
            x = mx + (mw - w) // 2
            y = my + (mh - h) // 2

            # -- compose once into a premultiplied top-down DIB ---------------
            bmi = _BITMAPINFO()
            bmi.bmiHeader.biSize = ctypes.sizeof(_BITMAPINFOHEADER)
            bmi.bmiHeader.biWidth = w
            bmi.bmiHeader.biHeight = -h  # top-down
            bmi.bmiHeader.biPlanes = 1
            bmi.bmiHeader.biBitCount = 32
            bmi.bmiHeader.biCompression = 0  # BI_RGB
            hdc_screen = _u32.GetDC(None)
            bits = _VP()
            hbmp = _g32.CreateDIBSection(hdc_screen, ctypes.byref(bmi), 0, ctypes.byref(bits), None, 0)
            if not hbmp or not bits.value:
                _gp.GdipDisposeImage(img)
                return
            ctypes.memset(bits.value, 0, w * h * 4)

            target = _VP()
            # PixelFormat32bppPARGB = 0x000E200B; scan0 = our own DIB memory
            if _gp.GdipCreateBitmapFromScan0(w, h, w * 4, 0x000E200B, bits, ctypes.byref(target)) != 0:
                _gp.GdipDisposeImage(img)
                return
            g = _VP()
            _gp.GdipGetImageGraphicsContext(target, ctypes.byref(g))
            _gp.GdipSetInterpolationMode(g, 7)   # HighQualityBicubic
            _gp.GdipSetPixelOffsetMode(g, 2)     # HighQuality
            _gp.GdipSetCompositingMode(g, 1)     # SourceCopy: keep the PNG's alpha exactly
            attr = _VP()
            _gp.GdipCreateImageAttributes(ctypes.byref(attr))
            _gp.GdipSetImageAttributesWrapMode(attr, 3, 0, 0)  # TileFlipXY: no edge bleed
            _gp.GdipDrawImageRectRectI(g, img, 0, 0, w, h, 0, 0, iw, ih, 2, attr, None, None)
            _gp.GdipDisposeImageAttributes(attr)
            _gp.GdipDeleteGraphics(g)
            _gp.GdipDisposeImage(target)
            _gp.GdipDisposeImage(img)

            hdc_mem = _g32.CreateCompatibleDC(hdc_screen)
            old_bmp = _g32.SelectObject(hdc_mem, hbmp)

            # WS_POPUP; LAYERED | TOOLWINDOW (no taskbar button) | TOPMOST | NOACTIVATE | TRANSPARENT (click-through)
            ex_style = 0x00080000 | 0x00000080 | 0x00000008 | 0x08000000 | 0x00000020
            hwnd = _u32.CreateWindowExW(ex_style, "Static", "", 0x80000000, x, y, w, h,
                                        None, None, None, None)
            if not hwnd:
                return
            self.hwnd = hwnd

            pt_dst, pt_src, size = _POINT(x, y), _POINT(0, 0), _SIZE(w, h)

            def paint(alpha):
                blend = _BLENDFUNCTION(0, 0, max(0, min(255, int(alpha))), 1)  # AC_SRC_OVER, AC_SRC_ALPHA
                _u32.UpdateLayeredWindow(hwnd, hdc_screen, ctypes.byref(pt_dst), ctypes.byref(size),
                                         hdc_mem, ctypes.byref(pt_src), 0, ctypes.byref(blend), 2)  # ULW_ALPHA

            def pump():
                msg = _MSG()
                while _u32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1):
                    _u32.TranslateMessage(ctypes.byref(msg))
                    _u32.DispatchMessageW(ctypes.byref(msg))

            def fade(a0, a1, seconds):
                t0 = time.monotonic()
                while True:
                    f = (time.monotonic() - t0) / seconds if seconds > 0 else 1.0
                    if f >= 1.0:
                        paint(a1)
                        return
                    paint(a0 + (a1 - a0) * f)
                    pump()
                    time.sleep(0.01)

            paint(0)
            _u32.ShowWindow(hwnd, 8)  # SW_SHOWNA: show without activating
            self.ok = True
            self.ready.set()
            fade(0, 255, FADE_IN_SECONDS)
            self.shown_at = time.monotonic()

            deadline = self.shown_at + MAX_VISIBLE_SECONDS
            while not self.close_event.is_set() and time.monotonic() < deadline:
                pump()
                self.close_event.wait(0.015)

            if not self.immediate:
                left = self.remaining_min()
                while left > 0:
                    pump()
                    time.sleep(min(0.015, left))
                    left = self.remaining_min()
                fade(255, 0, FADE_OUT_SECONDS)
        except Exception:
            pass
        finally:
            self.ok = False
            self.ready.set()
            try:
                if hwnd:
                    _u32.DestroyWindow(hwnd)
                if hdc_mem:
                    if old_bmp:
                        _g32.SelectObject(hdc_mem, old_bmp)
                    _g32.DeleteDC(hdc_mem)
                if hbmp:
                    _g32.DeleteObject(hbmp)
                if hdc_screen:
                    _u32.ReleaseDC(None, hdc_screen)
            except Exception:
                pass

    def remaining_min(self):
        if self.shown_at is None:
            return float(MIN_VISIBLE_SECONDS)
        return max(0.0, self.shown_at + MIN_VISIBLE_SECONDS - time.monotonic())


_current = None
_lock = threading.Lock()


def _cursor_monitor():
    """(work-area RECT, DPI scale) of the monitor under the cursor."""
    pt = _POINT()
    _u32.GetCursorPos(ctypes.byref(pt))
    hmon = _u32.MonitorFromPoint(pt, 2)  # MONITOR_DEFAULTTONEAREST
    mi = _MONITORINFO()
    mi.cbSize = ctypes.sizeof(_MONITORINFO)
    if not _u32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
        return None, 1.0
    scale = 1.0
    try:
        if _sh is not None:
            dx, dy = ctypes.c_uint(96), ctypes.c_uint(96)
            if _sh.GetDpiForMonitor(_VP(hmon), 0, ctypes.byref(dx), ctypes.byref(dy)) == 0 and dx.value:
                scale = dx.value / 96.0
    except Exception:
        pass
    return mi.rcWork, scale


def work_area_dip():
    """v163: (width, height) in device-independent pixels of the work area
    (screen minus taskbar) of the monitor under the cursor, or None. The chart
    window is created with exactly this size so that maximizing it later does
    not resize the page (no black flash)."""
    if not _IS_WINDOWS:
        return None
    try:
        wa, scale = _cursor_monitor()
        if wa is None:
            return None
        w = int(round((wa.right - wa.left) / scale))
        h = int(round((wa.bottom - wa.top) / scale))
        return (w, h) if w > 0 and h > 0 else None
    except Exception:
        return None


if _IS_WINDOWS:
    class _WINDOWPLACEMENT(ctypes.Structure):
        _fields_ = [("length", wt.UINT), ("flags", wt.UINT), ("showCmd", wt.UINT),
                    ("ptMinPosition", _POINT), ("ptMaxPosition", _POINT),
                    ("rcNormalPosition", _RECT)]


def place_maximized(hwnd, normal_w_dip=1280, normal_h_dip=820):
    """v163: maximize the top-level window `hwnd` (work area, taskbar stays
    visible - the same state as the title bar's maximize button) on the monitor
    under the cursor. Its RESTORED size is normal_w_dip x normal_h_dip, centred
    on that monitor. One SetWindowPlacement call, so the window is never seen
    half-way. Returns True on success. Never raises."""
    if not _IS_WINDOWS or not hwnd:
        return False
    try:
        _u32.GetWindowPlacement.argtypes = [wt.HWND, ctypes.POINTER(_WINDOWPLACEMENT)]
        _u32.SetWindowPlacement.argtypes = [wt.HWND, ctypes.POINTER(_WINDOWPLACEMENT)]
        wa, scale = _cursor_monitor()
        if wa is None:
            return False
        nw = int(round(normal_w_dip * scale))
        nh = int(round(normal_h_dip * scale))
        nw = min(nw, wa.right - wa.left)
        nh = min(nh, wa.bottom - wa.top)
        x = wa.left + (wa.right - wa.left - nw) // 2
        y = wa.top + (wa.bottom - wa.top - nh) // 2
        wp = _WINDOWPLACEMENT()
        wp.length = ctypes.sizeof(_WINDOWPLACEMENT)
        if not _u32.GetWindowPlacement(wt.HWND(hwnd), ctypes.byref(wp)):
            return False
        wp.showCmd = 3  # SW_SHOWMAXIMIZED
        wp.rcNormalPosition = _RECT(x, y, x + nw, y + nh)
        return bool(_u32.SetWindowPlacement(wt.HWND(hwnd), ctypes.byref(wp)))
    except Exception:
        return False


def start():
    """Show the splash. Returns True if it is (now) on screen."""
    global _current
    if not _IS_WINDOWS or _is_mp_child():
        return False
    try:
        with _lock:
            if _current is not None and _current.thread.is_alive() and not _current.close_event.is_set():
                return _current.ok
            s = _Splash()
            s.thread = threading.Thread(target=s.run, name="startup-splash", daemon=True)
            _current = s
            s.thread.start()
        s.ready.wait(3.0)
        return s.ok
    except Exception:
        return False


def is_active():
    s = _current
    return bool(s is not None and s.ok and s.thread.is_alive() and not s.close_event.is_set())


def remaining_min():
    s = _current
    if s is None or not s.ok:
        return 0.0
    return s.remaining_min()


def close(immediate=False):
    """Fade the splash out (after its minimum time) and destroy it.
    immediate=True removes it at once and waits briefly until it is gone."""
    s = _current
    if s is None:
        return
    try:
        s.immediate = bool(immediate)
        s.close_event.set()
        if immediate:
            s.thread.join(1.0)
    except Exception:
        pass
