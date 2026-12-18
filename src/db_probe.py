# -*- coding: utf-8 -*-
"""v228: storage-level look at a candle database without numpy (runs before the splash)."""
import ctypes
import os
import pathlib
import sqlite3
import sys


def hide_path(path):
    """Best-effort Windows "hidden" attribute (v65.3; v230: moved here, stdlib-only)."""
    if sys.platform != "win32":
        return
    try:
        if os.path.exists(path):
            ctypes.windll.kernel32.SetFileAttributesW(str(path), 0x2)
    except Exception:
        pass


def hide_wal_sidecars(db_path):
    """The -wal/-shm files SQLite keeps beside db_path are not for the user."""
    hide_path(db_path + "-wal")
    hide_path(db_path + "-shm")


def inspect(path):
    """{'old': bool, 'first': ms, 'last': ms} for a candle database, else None.
    Only indexed look-ups, so it is cheap on files of any size."""
    try:
        if not os.path.isfile(path):
            return None
        with open(path, "rb") as f:
            if f.read(15) != b"SQLite format 3":
                return None
        conn = sqlite3.connect(pathlib.Path(path).resolve().as_uri() + "?mode=ro", uri=True, timeout=1.0)
        try:
            tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "ticks" in tables:
                return {"old": True, "first": None, "last": None}
            if "candles_1s" not in tables:
                return None
            v2 = "meta" in tables and conn.execute(
                "SELECT 1 FROM meta WHERE key='schema_version' AND value='2'").fetchone() is not None
            # two sub-queries: each one is a single index seek
            first, last = conn.execute("SELECT (SELECT MIN(bucket_start_ms) FROM candles_1s), "
                                       "(SELECT MAX(bucket_start_ms) FROM candles_1s)").fetchone()
            if v2:
                cold = conn.execute("SELECT MIN(t_first_ms), MAX(t_last_ms) FROM blocks_1s").fetchone()
                first = min((v for v in (first, cold[0]) if v is not None), default=None)
                last = max((v for v in (last, cold[1]) if v is not None), default=None)
            elif first is None:
                return None
            return {"old": not v2, "first": first, "last": last}
        finally:
            hide_wal_sidecars(path)  # v230
            conn.close()
    except (OSError, sqlite3.Error):
        return None
