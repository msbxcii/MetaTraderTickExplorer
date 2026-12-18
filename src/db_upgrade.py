# -*- coding: utf-8 -*-
"""v228: the database upgrade window shown before the app while old-format
databases exist. The module top stays stdlib-only: app.py asks pending()
before the splash. Each conversion runs in its own process."""
import json
import multiprocessing as mp
import os
import queue
import sys
import threading
import time

from db_probe import inspect  # stdlib-only, safe before the splash


def _prefs_path(output_dir):
    return os.path.join(os.path.dirname(os.path.normpath(output_dir)), "settings", "db_upgrade.json")


def load_keep(output_dir):
    """Databases the user chose to keep in the old format (no more reminders)."""
    try:
        with open(_prefs_path(output_dir), encoding="utf-8") as f:
            return set(json.load(f).get("keep", []))
    except (OSError, ValueError, AttributeError, TypeError):
        return set()


def save_keep(output_dir, names):
    path = _prefs_path(output_dir)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"keep": sorted(names)}, f)
    os.replace(path + ".tmp", path)


def _names(output_dir):
    try:
        names = os.listdir(output_dir)
    except OSError:
        return []
    skip = ("-wal", "-shm", "-journal", ".migrating", ".legacy-backup")
    return sorted(n for n in names if not n.endswith(skip) and "unknown-server" not in n)


def pending(output_dir):
    """True while an old-format database exists that the user did not keep."""
    keep = load_keep(output_dir)
    for name in _names(output_dir):
        if name not in keep:
            info = inspect(os.path.join(output_dir, name))
            if info and info["old"]:
                return True
    return False


# ------------------------------------------------------------ conversion worker
class _QueueLogger:
    """Sends log records to the window process (safe to terminate the worker)."""

    def __init__(self, q):
        self.q, self.last_warning = q, ""

    def _put(self, level, msg):
        self.q.put(("log", level, str(msg)))

    def debug(self, msg, *a, **k):
        self._put("debug", msg)

    def info(self, msg, *a, **k):
        self._put("info", msg)

    def warning(self, msg, *a, **k):
        self.last_warning = str(msg)
        self._put("warning", msg)

    error = warning


def _convert_worker(db_path, report_dir, q):
    log = _QueueLogger(q)
    try:
        import candle_cache
        import migrate_to_blocks as mig
        import tick_store
        import verify_migration

        q.put(("progress", 0, "preparing"))
        info = inspect(db_path)
        conn = tick_store.open_database(db_path, log)
        try:
            if tick_store.table_exists(conn, "ticks"):  # pre-v61 file
                candle_cache.ensure_schema(conn)
                candle_cache.migrate_legacy_ticks(conn, logger=log)
        finally:
            tick_store.close_database(conn, log)
        if info is None or not mig.needs_migration(db_path):
            q.put(("done", False, "Nothing to convert."))
            return
        before = os.path.getsize(db_path)
        if not mig.migrate(db_path, log, report_dir=report_dir,
                           progress=lambda pct, label: q.put(("progress", int(pct * 0.75), label))):
            q.put(("done", False, log.last_warning or "Conversion failed."))
            return
        backup = mig.backup_path(db_path)
        try:  # same check as: verify_migration.py OLD NEW --up-to-old-end
            rows = verify_migration.verify(
                backup, db_path, ignore_newer=True,
                progress=lambda f: q.put(("progress", 75 + int(25 * f), "final verification")))
        except Exception:
            for side in ("-wal", "-shm"):
                if os.path.exists(db_path + side):
                    os.remove(db_path + side)
            mig.drop_empty_sidecars(backup)  # v230
            os.replace(backup, db_path)  # put the old file back
            raise
        mig.drop_empty_sidecars(backup)  # v230
        counts = ", ".join(f"{tf}s: {n:,}" for tf, n in rows.items())
        log.info(f"Verification OK (up to the end of the old file): {db_path} ({counts})")
        q.put(("done", True, f"Verified, all rows identical ({counts}). "
                             f"{before / 1e6:,.0f} MB → {os.path.getsize(db_path) / 1e6:,.0f} MB"))
    except Exception as e:
        log.warning(f"Database upgrade failed for {db_path}: {type(e).__name__}: {e}")
        q.put(("done", False, f"{type(e).__name__}: {e}"))


# ------------------------------------------------------------------- the window
class UpgradeBridge:
    """js_api for web/db-upgrade.html."""

    def __init__(self, logger, output_dir, report_dir, dragger=None):
        self._logger, self._output_dir, self._report_dir = logger, output_dir, report_dir
        self._dragger, self._window = dragger, None
        self._lock = threading.Lock()
        self._queue, self._jobs, self._info = [], {}, {}
        self._active = self._proc = self._thread = None
        self._closing = False
        self.result = {"continue": False}

    def _path(self, name):
        if name not in _names(self._output_dir):
            raise ValueError("unknown database")
        return os.path.join(self._output_dir, name)

    def get_state(self):
        import migrate_to_blocks as mig
        with self._lock:
            jobs = {k: dict(v) for k, v in self._jobs.items()}
            queued, active = list(self._queue), self._active
        keep, rows = load_keep(self._output_dir), []
        for name in _names(self._output_dir):
            path = os.path.join(self._output_dir, name)
            # the file being converted is not opened again
            info = self._info.get(name) if name == active else inspect(path)
            if not info:
                continue
            self._info[name] = info
            symbol, _, server = name.partition("-")
            backup = mig.backup_path(path)
            try:
                size = os.path.getsize(path)
                backup_size = os.path.getsize(backup) if os.path.exists(backup) else 0
            except OSError:
                continue
            rows.append({"name": name, "symbol": symbol, "server": server, "size": size,
                         "first": info["first"], "last": info["last"], "old": info["old"],
                         "backup": 0 if info["old"] else backup_size, "keep": name in keep,
                         "queued": name in queued, "active": name == active, "job": jobs.get(name)})
        return {"rows": rows, "busy": active is not None or bool(queued)}

    def start(self, names):
        with self._lock:
            for name in names:
                self._path(name)
                if name != self._active and name not in self._queue:
                    self._queue.append(name)
                    self._jobs.pop(name, None)
            if self._thread is None and self._queue:
                self._thread = threading.Thread(target=self._run, daemon=True, name="db-upgrade-queue")
                self._thread.start()
        return True

    def unqueue(self, name):
        with self._lock:
            if name in self._queue:
                self._queue.remove(name)
        return True

    def _run(self):
        while True:
            with self._lock:
                if self._closing or not self._queue:
                    self._active = self._thread = None
                    return
                name = self._active = self._queue.pop(0)
                self._jobs[name] = {"pct": 0, "label": "preparing"}
            q = mp.Queue()
            proc = self._proc = mp.Process(
                target=_convert_worker, daemon=True, name="db-upgrade-worker",
                args=(os.path.join(self._output_dir, name), self._report_dir, q))
            proc.start()
            done = None
            while done is None:
                try:
                    msg = q.get(timeout=0.3)
                except queue.Empty:
                    if not proc.is_alive():
                        done = (False, "The conversion process stopped unexpectedly.")
                    continue
                if msg[0] == "log":
                    getattr(self._logger, msg[1])(msg[2], extra={"category": "DATABASE"})
                elif msg[0] == "progress":
                    with self._lock:
                        self._jobs[name] = {"pct": msg[1], "label": msg[2]}
                else:
                    done = msg[1:]
            proc.join(5)
            with self._lock:
                self._jobs[name] = {"ok": done[0], "text": done[1]}
                self._active = None

    def is_busy(self):
        with self._lock:
            return self._active is not None or bool(self._queue)

    def set_keep(self, name, value):
        keep = load_keep(self._output_dir)
        (keep.add if value else keep.discard)(name)
        save_keep(self._output_dir, keep)
        return True

    def delete_old(self, names):
        """Only after the page's confirming click, and only for upgraded files."""
        import migrate_to_blocks as mig
        for name in names:
            path = self._path(name)
            info = inspect(path)
            backup = mig.backup_path(path)
            if info and not info["old"] and name != self._active and os.path.exists(backup):
                try:
                    mig.remove_backup(backup)  # v230
                    self._logger.info(f"Old database backup deleted: {backup}", extra={"category": "DATABASE"})
                except OSError as e:
                    self._logger.warning(f"Could not delete {backup}: {e}", extra={"category": "DATABASE"})
        return True

    def stop(self):
        """Terminating is safe: the old file stays until the verified swap."""
        with self._lock:
            self._closing = True
            self._queue.clear()
        proc = self._proc
        if proc is not None and proc.is_alive():
            proc.terminate()
            proc.join(5)
            if self._active:
                import migrate_to_blocks as mig
                mig.recover(os.path.join(self._output_dir, self._active))

    def _close(self, go_on):
        self.stop()
        self.result = {"continue": go_on}
        if self._window is not None:
            self._window.destroy()
        return True

    def continue_app(self):
        return self._close(True)

    def exit_app(self):
        return self._close(False)

    def drag_begin(self):
        return self._dragger.begin()

    def drag_end(self):
        self._dragger.end()
        return True


def _window_process(result_queue, output_dir, log_lock):
    import webview
    import migrate_to_blocks as mig
    import version
    import win_drag
    from logger_setup import setup_logger, current_log_path
    from runtime_paths import RESOURCE_ROOT

    logger, _ = setup_logger(file_lock=log_lock)
    mig.move_old_backups(output_dir)
    import tick_store
    tick_store.tidy_sidecars(output_dir)  # v230
    title = version.app_title("Database Upgrade")
    bridge = UpgradeBridge(logger, output_dir, os.path.dirname(current_log_path()),
                           win_drag.WindowDragger(title, logger))
    w, h, off = 1180, 820, -10000
    place = win_drag.target_rect(w, h) is not None
    window = webview.create_window(
        title, os.path.join(RESOURCE_ROOT, "web", "db-upgrade.html"), js_api=bridge,
        width=w, height=h, min_size=(940, 660), background_color="#0a0e17",
        frameless=True, easy_drag=False, x=off if place else None, y=off if place else None)
    bridge._window = window
    window.events.closing += lambda: not bridge.is_busy()  # v230: Alt+F4 too

    def _place():  # same off-screen-then-centre sequence as get_started (v164)
        try:
            window.events.shown.wait(15)
            hwnd, rect = win_drag.find_hwnd(title), win_drag.target_rect(w, h)
            if hwnd and rect:
                win_drag.set_window_rect(hwnd, off, off, rect[2], rect[3])
            window.events.loaded.wait(10)
            time.sleep(0.15)
        finally:
            hwnd, rect = win_drag.find_hwnd(title), win_drag.target_rect(w, h)
            if hwnd and rect:
                win_drag.set_window_rect(hwnd, *rect)
            else:
                window.move(100, 100)

    if place:
        threading.Thread(target=_place, daemon=True, name="db-upgrade-place").start()
    try:
        webview.start()
    finally:
        bridge.stop()
        result_queue.put(bridge.result)


def ensure_upgrade(logger, log_lock=None):
    """True when the app may continue starting, False when the user closed the window."""
    from config import OUTPUT_DIR
    if sys.platform != "win32" or not pending(OUTPUT_DIR):
        return True
    logger.info("Old-format database(s) found - opening the Database Upgrade window.",
                extra={"category": "DATABASE"})
    result_queue = mp.Queue()
    proc = mp.Process(target=_window_process, args=(result_queue, OUTPUT_DIR, log_lock), name="db-upgrade")
    proc.start()
    proc.join()
    try:
        return bool(result_queue.get(timeout=1.0)["continue"])
    except queue.Empty:  # the window crashed: never block the app
        logger.warning("The Database Upgrade window failed; continuing with the old format.",
                       extra={"category": "DATABASE"})
        return True
