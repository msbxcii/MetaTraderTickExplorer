# -*- coding: utf-8 -*-
"""v223: prove that a migrated (compressed) database holds exactly the same
data as the old file. Every comparison is exact ``==``. Both files are opened
read-only.

Command line:  python src/verify_migration.py OLD_DB NEW_DB [--up-to-old-end]

v227: --up-to-old-end (``ignore_newer=True``) is for a NEW file the app already
wrote live candles into after the swap. Only candles up to the last candle of
the old file are compared (still exact ``==``, and any extra/missing candle
inside that range still fails); newer candles in the new file are ignored.
"""
import pathlib
import random
import sqlite3
import sys
from datetime import datetime, timezone

import candle_blocks as cb
import candle_cache
from db_probe import hide_wal_sidecars  # v230

_CHUNK = 50_000
_COLS = "bucket_start_ms, open, high, low, close, tick_count"


def open_readonly(path):
    conn = sqlite3.connect(pathlib.Path(path).resolve().as_uri() + "?mode=ro", uri=True)
    try:  # v230: the first read creates -wal/-shm; hide them at once
        conn.execute("PRAGMA schema_version").fetchone()
        hide_wal_sidecars(str(path))
    except sqlite3.Error:
        pass  # the caller's own query reports it
    return conn


class VerifyError(RuntimeError):
    pass


def _check(cond, what):
    if not cond:
        raise VerifyError(what)


def _check_forming_tail(new, tf, old_row):
    """v227: the last candle of the old file can be incomplete (live data arrived in the same
    bucket afterwards). It must still be the same candle: same open, a range that only grew,
    and no fewer ticks. Close may differ."""
    b, o, h, l, _c, tk = old_row
    got = cb.read_range(new, tf, b, b)
    _check(len(got) == 1, f"{tf}s: last old candle {b} is missing in the new file")
    g = tuple(got[0])
    _check(g[1] == o and g[2] >= h and g[3] <= l and g[5] >= tk,
           f"{tf}s: last old candle {b} changed in a way new live data cannot explain: old {old_row} new {g}")


def _compare_table(old, new, tf, ignore_newer=False):
    """Stream the old table; compare each chunk with the same range of the new file."""
    cur = old.execute(f"SELECT {_COLS} FROM {cb.TF_TABLES[tf]} ORDER BY bucket_start_ms")
    total = 0
    last_old = cb.last_bucket(old, tf)
    while True:
        rows = cur.fetchmany(_CHUNK)
        if not rows:
            break
        tail = None
        if ignore_newer and rows[-1][0] == last_old:
            tail = rows[-1]   # v227: the old file's last candle may still have been forming
            rows = rows[:-1]
        if tail is not None:
            _check_forming_tail(new, tf, tail)
            if not rows:
                total += 1
                break
        got = [tuple(c) for c in cb.read_range(new, tf, rows[0][0], rows[-1][0])]
        if got != rows:
            bad = next((a for a, b in zip(rows, got) if a != b), rows[min(len(got), len(rows) - 1)])
            raise VerifyError(f"{tf}s: mismatch ({len(rows)} old / {len(got)} new rows), first at {bad[0]}")
        total += len(rows) + (1 if tail is not None else 0)
    if ignore_newer:  # v227: count only inside the old file's own time range
        lo, hi = cb.first_bucket(old, tf), cb.last_bucket(old, tf)
        if lo is not None:
            _check(cb.count_range(new, tf, lo, hi) == total, f"{tf}s: row count differs (up to old end)")
    else:
        _check(cb.count_candles(new, tf) == total, f"{tf}s: row count differs")
    return total


def _compare_calls(old, new, n_ranges, seed, ignore_newer=False):
    """Random ranges for the aggregates and every paging function."""
    first, last = cb.first_bucket(old, 1), cb.last_bucket(old, 1)
    if first is None:
        return
    if ignore_newer:  # v227: the new file may only be longer at the end
        _check(first == cb.first_bucket(new, 1) and last <= cb.last_bucket(new, 1), "first/last bucket differs")
    else:
        _check((first, last) == (cb.first_bucket(new, 1), cb.last_bucket(new, 1)), "first/last bucket differs")
    rng = random.Random(seed)
    cc = candle_cache
    for i in range(n_ranges):
        t = rng.randint(first, max(first, last - 172_800_000) if ignore_newer else last)
        end = t + rng.choice((1_000, 60_000, 3_600_000, 14_400_000, 86_400_000))
        if ignore_newer:  # v227: never look past the old file's last candle
            end = min(end, last + 1)
        price = cb.last_close_before(old, 1, t + 1) or 0.0
        tf = rng.choice(tuple(cb.TF_TABLES))
        limit = rng.choice((1, 50, 500))
        day = datetime.fromtimestamp(t / 1000, tz=timezone.utc)
        calls = [
            ("range_high_low", lambda c: cb.range_high_low(c, t, end)),
            ("profile", lambda c: cb.profile_first_last(c, t, end, price - 1.0, 0.25, 8)),
            ("profile_flat", lambda c: cb.profile_flat_count(c, t, end, price)),
            ("find_hi", lambda c: cb.find_point(c, t, end, 0.0, "hi")),
            ("find_lo", lambda c: cb.find_point(c, t, end, 0.0, "lo")),
            ("find_price", lambda c: cb.find_point(c, t, end, price, "price")),
            ("page_before", lambda c: cc.build_candles_page_from_cache(c, tf, t, limit)),
            ("page_after", lambda c: cc.build_candles_page_after_from_cache(c, tf, t, limit)),
            ("window", lambda c: cc.build_candle_window_from_cache(c, tf, t, limit, limit)),
            ("last_close", lambda c: cb.last_close_before(c, tf, t)),
        ]
        if i % 20 == 0:
            rng_tf = tf
            calls += [
                ("recent", lambda c: cc.build_recent_candles_from_cache(c, tf, limit)),
                ("oldest", lambda c: cc.build_oldest_candles_from_cache(c, tf, limit)),
                ("bounds", lambda c: cc.get_history_bounds_from_cache(c, tf)),
                ("daily", lambda c: cc.get_daily_candle_counts(c, rng_tf, day.year, day.month)),
            ]
        if ignore_newer:
            # these read forward / count everything, so newer candles would change them;
            # the row-by-row comparison above is the real proof for that data
            calls = [c for c in calls if c[0] not in ("page_after", "window", "recent", "bounds", "daily")]
        for name, fn in calls:
            _check(fn(old) == fn(new), f"{name} differs (tf={tf}, t={t}, end={end})")


def verify(old_path, new_path, n_ranges=300, seed=1, progress=None, ignore_newer=False):
    """Raise VerifyError on the first difference; return a small report dict."""
    old, new = open_readonly(old_path), open_readonly(new_path)
    try:
        report = {}
        for i, tf in enumerate(cb.TF_TABLES):
            report[tf] = _compare_table(old, new, tf, ignore_newer)
            if progress:
                progress((i + 1) / (len(cb.TF_TABLES) + 2))
        _compare_calls(old, new, n_ranges, seed, ignore_newer)
        result = new.execute("PRAGMA integrity_check").fetchone()[0]
        _check(result == "ok", f"integrity_check: {result}")
        if progress:
            progress(1.0)
        return report
    finally:
        old.close()
        new.close()


if __name__ == "__main__":
    _args = [a for a in sys.argv[1:] if a != "--up-to-old-end"]
    if len(_args) != 2:
        sys.exit("usage: verify_migration.py OLD_DB NEW_DB [--up-to-old-end]")
    try:
        for tf, n in verify(_args[0], _args[1], ignore_newer="--up-to-old-end" in sys.argv[1:]).items():
            print(f"{tf:>6}s: {n:,} rows identical")
        print("OK: all data identical" + (" (up to the end of the old file)" if "--up-to-old-end" in sys.argv[1:] else ""))
    except VerifyError as e:
        sys.exit(f"FAILED: {e}")
