# -*- coding: utf-8 -*-
"""v219: SQLite storage layer for compressed candle blocks (hot/cold tables).

Design (docs/BLOCKS_AUDIT.md section C + the 4 user decisions at its end):

* HOT tables  candles_1s / candles_5s / candles_15s (plain REAL rows, unchanged).
* COLD tables blocks_1s / blocks_5s / blocks_15s (one compressed row per
  1h / 4h / 12h block, see block_codec.py).
* A candle lives in exactly one place normally; if it ever exists in both, the
  HOT copy wins (decision 2).  The place where a row REALLY is decides - the
  computed cold boundary only says which blocks MAY be compacted.
* A block is either fully cold or fully hot: if one candle of a block is not
  exactly representable with the symbol's digits, the whole block stays hot.
* A database without ``meta.schema_version == "2"`` (or with empty / missing
  blocks tables) behaves exactly like before: everything is hot.
* Every public read is wrapped in ONE read transaction (``snapshot``) so a
  reader never sees a block half way between hot and cold.

v220: candle_cache.py is now wired to this module (step 4); nothing here is
used by chart_bridge directly yet (step 5).  Nothing here
begins/commits a transaction on behalf of a caller that already has one open;
write functions open their own ``BEGIN IMMEDIATE`` only when none is open.

Public API (all take an open sqlite3 connection ``conn`` and a timeframe ``tf``
in seconds):

  schema / meta : ensure_blocks_schema, mark_v2, is_v2, meta_get, meta_set,
                  get_price_digits, set_price_digits, infer_price_digits
  boundary      : cold_boundary_ms, get_cold_boundary
  reads         : read_range, recent, oldest, page_before, page_after, window,
                  daily_counts, history_bounds, count_candles, first_bucket,
                  last_bucket, last_close_before, bucket_exists, read_open_close
  aggregates    : range_high_low, profile_first_last, profile_counts,
                  profile_flat_count, find_point, count_range
  writes        : write_candles, compact_block, compact_below
  misc          : snapshot, clear_block_cache, clear_pinned
"""
from __future__ import annotations

import contextlib
import os
import threading
import time
from collections import OrderedDict
from typing import NamedTuple

import numpy as np

import block_codec as bc
from block_codec import BlockCorruptError, NotRepresentable  # re-exported
from candle_aggregator import Candle, merge_candles
import virtual_tf as vt  # v234
import range_tf as rt  # v248
from config import COLD_ALIGN_SECONDS, HOT_WINDOW_SECONDS  # v222

# Same map as candle_cache._TF_TABLES (a unit test asserts they never drift).
TF_TABLES = {
    1: "candles_1s",
    5: "candles_5s",
    15: "candles_15s",
    60: "candles_1m",
    300: "candles_5m",
    900: "candles_15m",
    3600: "candles_1h",
    14400: "candles_4h",
    86400: "candles_1d",
}
BLOCK_TIMEFRAMES = bc.BLOCK_TIMEFRAMES

# C2 constants live in config.py (v222).
assert COLD_ALIGN_SECONDS % 43200 == 0, "COLD_ALIGN_SECONDS must be a multiple of 43200"

SCHEMA_VERSION = "2"
CACHE_BLOCKS_PER_TF = 32
_BIG_SCAN_BLOCKS = 64         # scans touching more blocks than this bypass the LRU

_HOT_COLS = "bucket_start_ms, open, high, low, close, tick_count"
_HDR_COLS = ("block_id, n, t_first_ms, t_last_ms, min_low, max_high, first_open, "
             "last_close, tick_sum, rev, fmt, codec")


class BlockStoreError(RuntimeError):
    """The block tables are in an unusable state (e.g. digits missing)."""


class BlockHeader(NamedTuple):
    block_id: int
    n: int
    t_first_ms: int
    t_last_ms: int
    min_low: int
    max_high: int
    first_open: int
    last_close: int
    tick_sum: int
    rev: int
    fmt: int
    codec: int


Cols = bc.DecodedBlock  # (bucket_ms, open, high, low, close, tick_count) numpy arrays
_EMPTY = Cols(np.empty(0, np.int64), np.empty(0, np.float64), np.empty(0, np.float64),
              np.empty(0, np.float64), np.empty(0, np.float64), np.empty(0, np.int64))


# ---------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------

def _hot(tf):
    return TF_TABLES[int(tf)]


def _blk(tf):
    return f"blocks_{int(tf)}s"


def _span(tf):
    return bc.block_span_ms(tf)


def _size(c: Cols) -> int:
    return int(c.bucket_ms.size)


def _concat(parts) -> Cols:
    parts = [p for p in parts if p.bucket_ms.size]
    if not parts:
        return _EMPTY
    if len(parts) == 1:
        return parts[0]
    return Cols(*[np.concatenate([p[i] for p in parts]) for i in range(6)])


def _take(c: Cols, sel) -> Cols:
    return Cols(*[a[sel] for a in c])


def _slice(c: Cols, i: int, j: int) -> Cols:
    return Cols(*[a[i:j] for a in c])


def _clip(c: Cols, lo_incl=None, hi_incl=None) -> Cols:
    """Rows with lo <= bucket <= hi (None = unbounded). Returns views."""
    if not c.bucket_ms.size:
        return c
    i = 0 if lo_incl is None else int(np.searchsorted(c.bucket_ms, lo_incl, side="left"))
    j = c.bucket_ms.size if hi_incl is None else int(np.searchsorted(c.bucket_ms, hi_incl, side="right"))
    if i == 0 and j == c.bucket_ms.size:
        return c
    return _slice(c, i, max(i, j))


def _rows_to_cols(rows) -> Cols:
    if not rows:
        return _EMPTY
    a = np.array(rows, dtype=np.float64)  # buckets (<2**53) and tick counts are exact in float64
    return Cols(a[:, 0].astype(np.int64), a[:, 1].copy(), a[:, 2].copy(), a[:, 3].copy(),
                a[:, 4].copy(), a[:, 5].astype(np.int64))


def _candles_to_cols(candles) -> Cols:
    """Candle list -> Cols, sorted by bucket, duplicate buckets: LAST one wins."""
    if not candles:
        return _EMPTY
    last = {}
    for c in candles:
        last[int(c[0])] = c
    rows = [last[k] for k in sorted(last)]
    return _rows_to_cols([tuple(r) for r in rows])


def _to_candles(c: Cols):
    return [Candle(*r) for r in zip(c.bucket_ms.tolist(), c.open.tolist(), c.high.tolist(),
                                   c.low.tolist(), c.close.tolist(), c.tick_count.tolist())]


def _override(base: Cols, top: Cols) -> Cols:
    """base with every bucket that also exists in ``top`` replaced by top's row."""
    if not _size(top):
        return base
    if not _size(base):
        return top
    if int(base.bucket_ms[-1]) < int(top.bucket_ms[0]):
        return _concat([base, top])
    if int(top.bucket_ms[-1]) < int(base.bucket_ms[0]):
        return _concat([top, base])
    keep = ~np.isin(base.bucket_ms, top.bucket_ms)
    m = _concat([_take(base, keep), top])
    return _take(m, np.argsort(m.bucket_ms, kind="stable"))


def _unscale(v, digits) -> float:
    return float(bc.unscale_price(np.array([int(v)], dtype=np.int64), digits)[0])


# ---------------------------------------------------------------------------
# transactions / snapshot
# ---------------------------------------------------------------------------

@contextlib.contextmanager
def snapshot(conn):
    """One read transaction around several queries (no half-moved blocks).
    No-op when the connection already is inside a transaction."""
    if conn.in_transaction:
        yield conn
        return
    conn.execute("BEGIN")
    try:
        yield conn
    finally:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass


@contextlib.contextmanager
def _txn(conn):
    """Write transaction; joins the caller's transaction if one is open."""
    if conn.in_transaction:
        yield conn
        return
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    else:
        conn.execute("COMMIT")


# ---------------------------------------------------------------------------
# meta / schema / digits
# ---------------------------------------------------------------------------

def meta_get(conn, key, default=None):
    import sqlite3
    try:
        row = conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    except sqlite3.OperationalError:
        return default
    return row[0] if row is not None else default


def meta_set(conn, key, value):
    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", (str(key), str(value)))


def _blocks_table_sql(tf):
    return (
        f"CREATE TABLE IF NOT EXISTS {_blk(tf)} ("
        "    block_id   INTEGER PRIMARY KEY,"
        "    n          INTEGER NOT NULL,"
        "    t_first_ms INTEGER NOT NULL,"
        "    t_last_ms  INTEGER NOT NULL,"
        "    min_low    INTEGER NOT NULL,"
        "    max_high   INTEGER NOT NULL,"
        "    first_open INTEGER NOT NULL,"
        "    last_close INTEGER NOT NULL,"
        "    tick_sum   INTEGER NOT NULL,"
        "    rev        INTEGER NOT NULL,"
        "    fmt        INTEGER NOT NULL,"
        "    codec      INTEGER NOT NULL,"
        "    data       BLOB NOT NULL"
        ")"
    )


def ensure_blocks_schema(conn, tfs=BLOCK_TIMEFRAMES):
    """Create meta + blocks_* (empty). Does NOT mark the file as v2."""
    conn.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    for tf in tfs:
        conn.execute(_blocks_table_sql(tf))


def mark_v2(conn, price_digits=None, created_by_version=None, extra=None):
    """Declare this file a v2 (hot/cold) database. Idempotent; never changes
    an existing schema_version / digits value."""
    ensure_blocks_schema(conn)
    for k, v in (("schema_version", SCHEMA_VERSION),
                 ("hot_window_seconds", HOT_WINDOW_SECONDS),
                 ("created_by_version", created_by_version)):
        if v is not None:
            conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", (k, str(v)))
    for k, v in (extra or {}).items():
        conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", (str(k), str(v)))
    if price_digits is not None:
        set_price_digits(conn, price_digits)


def is_v2(conn) -> bool:
    return meta_get(conn, "schema_version") == SCHEMA_VERSION


def get_price_digits(conn):
    v = meta_get(conn, "price_digits")
    if v is None:
        return None
    try:
        return int(v)
    except ValueError:
        return None


def _any_blocks(conn) -> bool:
    import sqlite3
    for tf in BLOCK_TIMEFRAMES:
        try:
            if conn.execute(f"SELECT 1 FROM {_blk(tf)} LIMIT 1").fetchone():
                return True
        except sqlite3.OperationalError:
            pass
    return False


def set_price_digits(conn, digits):
    d = bc._check_digits(digits)
    cur = get_price_digits(conn)
    if cur is not None and cur != d:
        if _any_blocks(conn):
            raise BlockStoreError(f"price_digits is already {cur} and blocks exist; cannot change to {d}")
    meta_set(conn, "price_digits", d)


def infer_price_digits(conn, tf=1, chunk=200_000):
    """Smallest digits for which EVERY stored hot price round-trips exactly
    (C6 rule 3), streamed in chunks. None if no data / no d <= 10 works."""
    cur = conn.execute(f"SELECT open, high, low, close FROM {_hot(tf)}")
    best = None
    while True:
        rows = cur.fetchmany(chunk)
        if not rows:
            break
        d = bc.infer_digits(np.array(rows, dtype=np.float64))
        if d is None:
            return None
        best = d if best is None else max(best, d)
    return best


# ---------------------------------------------------------------------------
# cold boundary (C2)
# ---------------------------------------------------------------------------

def cold_boundary_ms(last_bucket_ms, hot_window_s=None, align_s=None):
    """floor((last - HOT_WINDOW) / ALIGN) * ALIGN in ms; None when no data."""
    if last_bucket_ms is None:
        return None
    hw = (HOT_WINDOW_SECONDS if hot_window_s is None else int(hot_window_s)) * 1000
    al = (COLD_ALIGN_SECONDS if align_s is None else int(align_s)) * 1000
    return ((int(last_bucket_ms) - hw) // al) * al


def get_cold_boundary(conn, batch_max_ms=None):
    """Boundary for ROUTING / compaction. None => everything is hot (file is
    not v2, has no data, or no digits yet)."""
    if not is_v2(conn):
        return None
    last = last_bucket(conn, 1)
    if batch_max_ms is not None:
        last = int(batch_max_ms) if last is None else max(last, int(batch_max_ms))
    return cold_boundary_ms(last)


# ---------------------------------------------------------------------------
# per-call context + block cache
# ---------------------------------------------------------------------------

_CACHE = {tf: OrderedDict() for tf in BLOCK_TIMEFRAMES}
_CACHE_LOCK = threading.Lock()
_PINNED = set()  # (dbkey, tf, block_id): blocks kept hot because not representable
_RESUME = {}     # v271: (dbkey, tfs) -> (tf index, next_ms) where a timed pass stopped
_REJECTED = {}   # v271: dbkey -> why the last block was rejected (for the log)


def clear_block_cache():
    with _CACHE_LOCK:
        for od in _CACHE.values():
            od.clear()
    rt.clear_cache()  # v248


def clear_pinned():
    _PINNED.clear()
    _RESUME.clear()
    _REJECTED.clear()


class _Cx:
    """Lazily resolved per-call facts about one connection."""
    __slots__ = ("conn", "_digits", "_key")

    def __init__(self, conn):
        self.conn = conn
        self._digits = None
        self._key = None

    @property
    def dbkey(self):
        if self._key is None:
            path = ""
            try:
                for row in self.conn.execute("PRAGMA database_list"):
                    if row[1] == "main":
                        path = row[2] or ""
            except Exception:
                pass
            self._key = path or f":memory:{id(self.conn)}"
        return self._key

    @property
    def digits(self):
        if self._digits is None:
            d = get_price_digits(self.conn)
            if d is None:
                raise BlockStoreError("blocks exist but meta.price_digits is missing")
            self._digits = d
        return self._digits


def _headers(conn, tf, bid_lo=None, bid_hi=None, desc=False, limit=None):
    """Block header rows (no blob) in a block_id range; [] if no blocks table."""
    import sqlite3
    if int(tf) not in BLOCK_TIMEFRAMES:
        return []
    where, args = [], []
    if bid_lo is not None:
        where.append("block_id >= ?")
        args.append(int(bid_lo))
    if bid_hi is not None:
        where.append("block_id <= ?")
        args.append(int(bid_hi))
    sql = f"SELECT {_HDR_COLS} FROM {_blk(tf)}"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY block_id " + ("DESC" if desc else "ASC")
    if limit is not None:
        sql += " LIMIT ?"
        args.append(int(limit))
    try:
        return [BlockHeader(*r) for r in conn.execute(sql, args)]
    except sqlite3.OperationalError:
        return []


def _decode(cx: _Cx, tf, h: BlockHeader, use_cache=True) -> Cols:
    key = (cx.dbkey, h.block_id, h.rev, cx.digits)
    if use_cache:
        with _CACHE_LOCK:
            od = _CACHE[int(tf)]
            hit = od.get(key)
            if hit is not None:
                od.move_to_end(key)
                return hit
    row = cx.conn.execute(f"SELECT data FROM {_blk(tf)} WHERE block_id=?", (h.block_id,)).fetchone()
    if row is None:
        raise BlockStoreError(f"block {h.block_id} of {tf}s vanished while reading")
    dec = bc.decode_block(tf, h.block_id, cx.digits, h.n, h.first_open, row[0], h.codec, h.fmt)
    if int(dec.bucket_ms[0]) != h.t_first_ms or int(dec.bucket_ms[-1]) != h.t_last_ms:
        raise BlockCorruptError(f"block {h.block_id} of {tf}s: payload disagrees with its header")
    if use_cache:
        with _CACHE_LOCK:
            od = _CACHE[int(tf)]
            od[key] = dec
            while len(od) > CACHE_BLOCKS_PER_TF:
                od.popitem(last=False)
    return dec


# ---------------------------------------------------------------------------
# hot / cold / union readers (internal; all return Cols, ascending)
# ---------------------------------------------------------------------------

def _hot_between(conn, tf, lo_incl=None, hi_incl=None) -> Cols:
    t = _hot(tf)
    where, args = [], []
    if lo_incl is not None:
        where.append("bucket_start_ms >= ?")
        args.append(int(lo_incl))
    if hi_incl is not None:
        where.append("bucket_start_ms <= ?")
        args.append(int(hi_incl))
    sql = f"SELECT {_HOT_COLS} FROM {t}"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY bucket_start_ms ASC"
    return _rows_to_cols(conn.execute(sql, args).fetchall())


def _hot_before(conn, tf, before_excl, limit) -> Cols:
    t = _hot(tf)
    if before_excl is None:
        rows = conn.execute(f"SELECT {_HOT_COLS} FROM {t} ORDER BY bucket_start_ms DESC LIMIT ?",
                            (int(limit),)).fetchall()
    else:
        rows = conn.execute(f"SELECT {_HOT_COLS} FROM {t} WHERE bucket_start_ms < ? "
                            "ORDER BY bucket_start_ms DESC LIMIT ?", (int(before_excl), int(limit))).fetchall()
    rows.reverse()
    return _rows_to_cols(rows)


def _hot_after(conn, tf, after_excl, limit) -> Cols:
    t = _hot(tf)
    if after_excl is None:
        rows = conn.execute(f"SELECT {_HOT_COLS} FROM {t} ORDER BY bucket_start_ms ASC LIMIT ?",
                            (int(limit),)).fetchall()
    else:
        rows = conn.execute(f"SELECT {_HOT_COLS} FROM {t} WHERE bucket_start_ms > ? "
                            "ORDER BY bucket_start_ms ASC LIMIT ?", (int(after_excl), int(limit))).fetchall()
    return _rows_to_cols(rows)


def _cold_between(cx: _Cx, tf, lo_incl=None, hi_incl=None) -> Cols:
    if int(tf) not in BLOCK_TIMEFRAMES:
        return _EMPTY
    span = _span(tf)
    hdrs = _headers(cx.conn, tf,
                    None if lo_incl is None else int(lo_incl) // span,
                    None if hi_incl is None else int(hi_incl) // span)
    big = len(hdrs) > _BIG_SCAN_BLOCKS
    parts = []
    for h in hdrs:
        if (lo_incl is not None and h.t_last_ms < lo_incl) or (hi_incl is not None and h.t_first_ms > hi_incl):
            continue
        parts.append(_clip(_decode(cx, tf, h, use_cache=not big), lo_incl, hi_incl))
    return _concat(parts)


def _cold_before(cx: _Cx, tf, before_excl, limit) -> Cols:
    """Newest ``limit`` cold rows with bucket < before_excl (None = unbounded)."""
    if int(tf) not in BLOCK_TIMEFRAMES:
        return _EMPTY
    span = _span(tf)
    cur = None if before_excl is None else (int(before_excl) - 1) // span
    parts, total = [], 0
    while total < limit:
        hdrs = _headers(cx.conn, tf, None, cur, desc=True, limit=8)
        if not hdrs:
            break
        for h in hdrs:
            c = _clip(_decode(cx, tf, h), None, None if before_excl is None else int(before_excl) - 1)
            parts.insert(0, c)
            total += _size(c)
            if total >= limit:
                break
        cur = hdrs[-1].block_id - 1
    out = _concat(parts)
    return out if _size(out) <= limit else _slice(out, _size(out) - limit, _size(out))


def _cold_after(cx: _Cx, tf, after_excl, limit) -> Cols:
    """Oldest ``limit`` cold rows with bucket > after_excl (None = unbounded)."""
    if int(tf) not in BLOCK_TIMEFRAMES:
        return _EMPTY
    span = _span(tf)
    cur = None if after_excl is None else int(after_excl) // span
    parts, total = [], 0
    while total < limit:
        hdrs = _headers(cx.conn, tf, cur, None, limit=8)
        if not hdrs:
            break
        for h in hdrs:
            c = _clip(_decode(cx, tf, h), None if after_excl is None else int(after_excl) + 1, None)
            parts.append(c)
            total += _size(c)
            if total >= limit:
                break
        cur = hdrs[-1].block_id + 1
    out = _concat(parts)
    return out if _size(out) <= limit else _slice(out, 0, limit)


def _merge(cold: Cols, hot: Cols) -> Cols:
    """Union with the HOT copy winning on equal buckets."""
    return _override(cold, hot)


def _u_between(cx, tf, lo_incl=None, hi_incl=None) -> Cols:
    return _merge(_cold_between(cx, tf, lo_incl, hi_incl), _hot_between(cx.conn, tf, lo_incl, hi_incl))


def _u_before(cx, tf, before_excl, limit) -> Cols:
    m = _merge(_cold_before(cx, tf, before_excl, limit), _hot_before(cx.conn, tf, before_excl, limit))
    return m if _size(m) <= limit else _slice(m, _size(m) - limit, _size(m))


def _u_after(cx, tf, after_excl, limit) -> Cols:
    m = _merge(_cold_after(cx, tf, after_excl, limit), _hot_after(cx.conn, tf, after_excl, limit))
    return m if _size(m) <= limit else _slice(m, 0, limit)


class _R1s:
    """v248: 1-second candle reader handed to range_tf (range candles are built from 1s)."""
    __slots__ = ("cx", "_R", "_digits")

    def __init__(self, cx):
        self.cx = cx
        self._R = 0
        self._digits = None

    @property
    def dbkey(self):
        return self.cx.dbkey

    @property
    def digits(self):
        if self._digits is None:
            try:
                self._digits = self.cx.digits
            except BlockStoreError:
                self._digits = infer_price_digits(self.cx.conn) or 5
        return self._digits

    def between(self, lo, hi):
        return _u_between(self.cx, 1, lo, hi)

    def before(self, cursor_excl, limit):
        return _u_before(self.cx, 1, cursor_excl, limit)

    def after(self, after_excl, limit):
        return _u_after(self.cx, 1, after_excl, limit)

    def count(self, lo, hi):
        return _count(self.cx, 1, lo, hi)


def range_reader(conn):
    """v248: 1s reader over ``conn`` for range_tf (used by the live state, too)."""
    return _R1s(_Cx(conn))


def _check_tf(tf):
    tf = int(tf)
    if tf < 1:
        raise ValueError("timeframe_seconds must be a positive whole number of seconds")
    return tf


# ---------------------------------------------------------------------------
# first / last / bounds / counts
# ---------------------------------------------------------------------------

def _min_max_hot(conn, tf):
    # v220: two scalar sub-selects, NOT "SELECT MIN(x), MAX(x)": SQLite only turns
    # a lone MIN/MAX into one B-tree probe; with both in one SELECT it scans the
    # whole table (measured 0.8 ms per call on 30k rows, ~100x worse on real data).
    t = _hot(tf)
    row = conn.execute(f"SELECT (SELECT MIN(bucket_start_ms) FROM {t}), "
                       f"(SELECT MAX(bucket_start_ms) FROM {t})").fetchone()
    return row[0], row[1]


def _min_hot(conn, tf):
    return conn.execute(f"SELECT MIN(bucket_start_ms) FROM {_hot(tf)}").fetchone()[0]


def _max_hot(conn, tf):
    return conn.execute(f"SELECT MAX(bucket_start_ms) FROM {_hot(tf)}").fetchone()[0]


def first_bucket(conn, tf=1):
    """Earliest stored bucket of ``tf`` (hot or cold) or None."""
    tf = int(tf)
    with snapshot(conn):
        hmin = _min_hot(conn, tf)
        hdr = _headers(conn, tf, limit=1)
        cmin = hdr[0].t_first_ms if hdr else None
    vals = [v for v in (hmin, cmin) if v is not None]
    return min(vals) if vals else None


def last_bucket(conn, tf=1):
    tf = int(tf)
    with snapshot(conn):
        hmax = _max_hot(conn, tf)
        hdr = _headers(conn, tf, desc=True, limit=1)
        cmax = hdr[0].t_last_ms if hdr else None
    vals = [v for v in (hmax, cmax) if v is not None]
    return max(vals) if vals else None


def _split_by_hot(conn, tf, hdrs):
    """(pure, overlapped): overlapped blocks have >= 1 HOT row inside their span."""
    if not hdrs:
        return [], []
    hmin, hmax = _min_max_hot(conn, tf)
    if hmin is None:
        return list(hdrs), []
    span = _span(tf)
    pure, over = [], []
    t = _hot(tf)
    for h in hdrs:
        bs = h.block_id * span
        be = bs + span - 1
        if be < hmin or bs > hmax:
            pure.append(h)
        elif conn.execute(f"SELECT 1 FROM {t} WHERE bucket_start_ms BETWEEN ? AND ? LIMIT 1",
                          (bs, be)).fetchone():
            over.append(h)
        else:
            pure.append(h)
    return pure, over


def _count(cx: _Cx, tf, lo_incl=None, hi_incl=None) -> int:
    conn = cx.conn
    t = _hot(tf)
    where, args = [], []
    if lo_incl is not None:
        where.append("bucket_start_ms >= ?")
        args.append(int(lo_incl))
    if hi_incl is not None:
        where.append("bucket_start_ms <= ?")
        args.append(int(hi_incl))
    sql = f"SELECT COUNT(*) FROM {t}" + (" WHERE " + " AND ".join(where) if where else "")
    total = int(conn.execute(sql, args).fetchone()[0] or 0)
    if int(tf) not in BLOCK_TIMEFRAMES:
        return total
    span = _span(tf)
    hdrs = _headers(conn, tf, None if lo_incl is None else int(lo_incl) // span,
                    None if hi_incl is None else int(hi_incl) // span)
    pure, over = _split_by_hot(conn, tf, hdrs)
    for h in pure:
        inside = (lo_incl is None or h.t_first_ms >= lo_incl) and (hi_incl is None or h.t_last_ms <= hi_incl)
        if inside:
            total += h.n
        elif (lo_incl is not None and h.t_last_ms < lo_incl) or (hi_incl is not None and h.t_first_ms > hi_incl):
            continue
        else:
            total += _size(_clip(_decode(cx, tf, h), lo_incl, hi_incl))
    for h in over:
        cold = _clip(_decode(cx, tf, h), lo_incl, hi_incl)
        if not _size(cold):
            continue
        bs = h.block_id * span
        hot_b = _hot_between(conn, tf, bs, bs + span - 1).bucket_ms
        total += int(np.count_nonzero(~np.isin(cold.bucket_ms, hot_b)))
    return total


def count_range(conn, tf, lo_incl, hi_incl):
    """Number of candles with lo <= bucket <= hi (union, hot wins)."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _count(cx, tf, lo_incl, hi_incl)
        if rt.is_range(tf):  # v248: no cheap exact count; the 1s count is an upper bound
            return _count(cx, 1, lo_incl, hi_incl)
        return len(_derived_ids(cx, tf, lo_incl, hi_incl))


def count_candles(conn, tf):
    """Count output candles (== candle_cache.count_candles_in_cache)."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _count(cx, tf)
        if rt.is_range(tf):  # v248
            return _count(cx, 1)
        return len(_derived_ids(cx, tf))


def _derived_ids(cx, tf, lo_incl=None, hi_incl=None):
    """Sorted distinct output-bucket starts (ms) for a timeframe that has no own table."""
    b = vt.base_tf(tf)
    parts = []
    if b in BLOCK_TIMEFRAMES:
        # cold, block by block, so the whole history is never held at once
        for h in _headers(cx.conn, b):
            if (lo_incl is not None and h.t_last_ms < lo_incl) or (hi_incl is not None and h.t_first_ms > hi_incl):
                continue
            parts.append(np.unique(vt.bstart_arr(tf, _clip(_decode(cx, b, h, use_cache=False), lo_incl, hi_incl).bucket_ms)))
        hot = _hot_between(cx.conn, b, lo_incl, hi_incl).bucket_ms
    else:
        hot = _u_between(cx, b, lo_incl, hi_incl).bucket_ms
    parts.append(np.unique(vt.bstart_arr(tf, hot)))
    parts = [p for p in parts if p.size]
    return np.unique(np.concatenate(parts)) if parts else np.empty(0, np.int64)


def history_bounds(conn, tf):
    """(first_s, last_s) output range in whole seconds, or (None, None)."""
    tf = _check_tf(tf)
    if tf in TF_TABLES:
        a, b = first_bucket(conn, tf), last_bucket(conn, tf)
        if a is None or b is None:
            return None, None
        return int(a) // 1000, int(b) // 1000
    base = vt.base_tf(tf)
    a, b = first_bucket(conn, base), last_bucket(conn, base)
    if a is None or b is None:
        return None, None
    if rt.is_range(tf):  # v248: first candle opens with the first 1s candle
        return rt.bounds_s(a, b)
    return vt.bstart_ms(tf, a) // 1000, vt.bstart_ms(tf, b) // 1000


def daily_counts(conn, tf, year, month):
    """Per-day candle counts of one UTC month (same contract as the old
    get_daily_candle_counts): [] for a tf with no table."""
    import calendar
    from datetime import datetime, timezone
    tf = int(tf)
    if tf not in TF_TABLES:
        return []
    year, month = int(year), int(month)
    cx = _Cx(conn)
    out = []
    with snapshot(conn):
        for day in range(1, calendar.monthrange(year, month)[1] + 1):
            s = int(datetime(year, month, day, tzinfo=timezone.utc).timestamp() * 1000)
            out.append(_count(cx, tf, s, s + 24 * 3600 * 1000 - 1))
    return out


# ---------------------------------------------------------------------------
# candle readers (same semantics as candle_cache v218)
# ---------------------------------------------------------------------------

def read_range(conn, tf, time_from_ms=None, time_to_ms=None):
    """== _load_candles_from_table / build_candles_from_cache: inclusive
    bounds, ascending, either bound may be None."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _to_candles(_u_between(cx, tf, time_from_ms, time_to_ms))
        if rt.is_range(tf):  # v248
            return rt.read_range(_R1s(cx), tf, time_from_ms, time_to_ms)
        b = vt.base_tf(tf)
        lo = None if time_from_ms is None else vt.bstart_ms(tf, time_from_ms)
        hi = None if time_to_ms is None else vt.bend_ms(tf, time_to_ms) - 1
        base = _to_candles(_u_between(cx, b, lo, hi))
    out = vt.merge(base, tf)
    if time_from_ms is not None and out and out[0].bucket_start_ms < time_from_ms:
        out = [c for c in out if c.bucket_start_ms >= time_from_ms]  # v234: table semantics
    if time_to_ms is not None and out and out[-1].bucket_start_ms > time_to_ms:
        out = [c for c in out if c.bucket_start_ms <= time_to_ms]
    return out


def recent(conn, tf, limit):
    tf = _check_tf(tf)
    limit = max(1, int(limit))
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _to_candles(_u_before(cx, tf, None, limit))
        if rt.is_range(tf):  # v248
            return rt.recent(_R1s(cx), tf, limit)
        last = last_bucket(conn, vt.base_tf(tf))
        if last is None:
            return []
        return _derived_before(cx, tf, vt.bend_ms(tf, last), limit)


def oldest(conn, tf, limit):
    tf = _check_tf(tf)
    limit = max(1, int(limit))
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _to_candles(_u_after(cx, tf, None, limit))
        if rt.is_range(tf):  # v248
            return rt.page_after(_R1s(cx), tf, None, limit)
        return _derived_after(cx, tf, None, limit)


def page_before(conn, tf, before_time_ms, limit):
    """Newest ``limit`` candles strictly before ``before_time_ms``."""
    tf = _check_tf(tf)
    limit = max(1, int(limit))
    before_time_ms = int(before_time_ms)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _to_candles(_u_before(cx, tf, before_time_ms, limit))
        if rt.is_range(tf):  # v248
            return rt.page_before(_R1s(cx), tf, before_time_ms, limit)
        return _derived_before(cx, tf, before_time_ms, limit)


def page_after(conn, tf, after_time_ms, limit):
    """Oldest ``limit`` candles strictly after ``after_time_ms``."""
    tf = _check_tf(tf)
    limit = max(1, int(limit))
    after_time_ms = int(after_time_ms)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            return _to_candles(_u_after(cx, tf, after_time_ms, limit))
        if rt.is_range(tf):  # v248
            return rt.page_after(_R1s(cx), tf, after_time_ms, limit)
        return _derived_after(cx, tf, after_time_ms, limit)


def window(conn, tf, target_time_ms, before_limit, after_limit):
    """== build_candle_window_from_cache."""
    tf = _check_tf(tf)
    before_limit = max(1, int(before_limit))
    after_limit = max(0, int(after_limit))
    target_time_ms = int(target_time_ms)
    target_bucket = 0 if target_time_ms <= 0 else vt.bstart_ms(tf, target_time_ms)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in TF_TABLES:
            row = _u_before(cx, tf, target_bucket + 1, 1)
            if not _size(row):
                row = _u_after(cx, tf, None, 1)
                if not _size(row):
                    return {"before": [], "after": [], "target_time": None}
            target_ms = int(row.bucket_ms[0])
            before = _to_candles(_u_before(cx, tf, target_ms + 1, before_limit))
            after = _to_candles(_u_after(cx, tf, target_ms, after_limit)) if after_limit else []
            return {"before": before, "after": after, "target_time": target_ms}
        if rt.is_range(tf):  # v248
            return rt.window(_R1s(cx), tf, target_time_ms, before_limit, after_limit)
        row = _derived_before(cx, tf, vt.bend_ms(tf, target_bucket), 1)
        if not row:
            row = _derived_after(cx, tf, None, 1)
            if not row:
                return {"before": [], "after": [], "target_time": None}
        target_ms = row[0].bucket_start_ms
        before = _derived_before(cx, tf, vt.bend_ms(tf, target_ms), before_limit)
        after = _derived_after(cx, tf, target_ms, after_limit) if after_limit else []
        return {"before": before, "after": after, "target_time": target_ms}


def last_close_before(conn, tf=1, before_bucket_ms=None):
    """Close of the last candle strictly before ``before_bucket_ms`` (None =
    the very last candle), or None."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        c = _u_before(cx, tf, None if before_bucket_ms is None else int(before_bucket_ms), 1)
    return float(c.close[0]) if _size(c) else None


def bucket_exists(conn, tf, bucket_ms):
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        c = _u_between(cx, tf, int(bucket_ms), int(bucket_ms))
    return bool(_size(c))


def read_open_close(conn, tf, lo_incl, hi_incl):
    """[(bucket, open, close)] for lo <= bucket <= hi, ascending (used by the
    V62.3 chain check; it spans block borders, so a break between the last
    close of one block and the first open of the next is visible)."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if tf in BLOCK_TIMEFRAMES:
            span = _span(tf)
            has_cold = bool(_headers(conn, tf, None if lo_incl is None else int(lo_incl) // span,
                                     None if hi_incl is None else int(hi_incl) // span, limit=1))
        else:
            has_cold = False
        if not has_cold:
            # v220 fast path (old files / ranges without any cold block): the same
            # plain SELECT v218 used, no numpy round trip (a day = ~86k rows).
            where, args = [], []
            if lo_incl is not None:
                where.append("bucket_start_ms >= ?")
                args.append(int(lo_incl))
            if hi_incl is not None:
                where.append("bucket_start_ms <= ?")
                args.append(int(hi_incl))
            sql = f"SELECT bucket_start_ms, open, close FROM {_hot(tf)}"
            if where:
                sql += " WHERE " + " AND ".join(where)
            return conn.execute(sql + " ORDER BY bucket_start_ms ASC", args).fetchall()
        c = _u_between(cx, tf, lo_incl, hi_incl)
    return list(zip(c.bucket_ms.tolist(), c.open.tolist(), c.close.tolist()))


# ---------------------------------------------------------------------------
# derived (no own table) timeframes: built from 1s, same rules as v218
# ---------------------------------------------------------------------------

def _derived_before(cx, tf, before_ms, limit):
    b = vt.base_tf(tf)
    if int(before_ms) - 1 < 0:
        return []
    cursor = vt.bend_ms(tf, int(before_ms) - 1)
    chunk = max(4096, limit * max(1, tf // b))
    ids, parts = set(), []
    while True:
        c = _u_before(cx, b, cursor, chunk)
        if not _size(c):
            break
        parts.insert(0, c)
        ids.update(np.unique(vt.bstart_arr(tf, c.bucket_ms)).tolist())
        cursor = int(c.bucket_ms[0])
        if len(ids) > limit:
            break
    if not parts:
        return []
    keep = sorted(ids)[-limit:]
    first_start = keep[0]
    base = _concat(parts)
    base = _take(base, base.bucket_ms >= first_start)
    out = vt.merge(_to_candles(base), tf)
    out = [c for c in out if c.bucket_start_ms < int(before_ms)]
    out.sort(key=lambda c: c.bucket_start_ms)
    return out[-limit:] if len(out) > limit else out


def _derived_after(cx, tf, after_ms, limit):
    b = vt.base_tf(tf)
    cursor = None if after_ms is None else vt.bend_ms(tf, int(after_ms)) - 1
    chunk = max(4096, limit * max(1, tf // b))
    ids, parts = set(), []
    while True:
        c = _u_after(cx, b, cursor, chunk)
        if not _size(c):
            break
        parts.append(c)
        ids.update(np.unique(vt.bstart_arr(tf, c.bucket_ms)).tolist())
        cursor = int(c.bucket_ms[-1])
        if len(ids) > limit:
            break
    if not parts:
        return []
    keep = sorted(ids)[:limit]
    last_start = keep[-1]
    base = _concat(parts)
    base = _take(base, base.bucket_ms < vt.bend_ms(tf, last_start))
    out = vt.merge(_to_candles(base), tf)
    if after_ms is not None:
        out = [c for c in out if c.bucket_start_ms > int(after_ms)]
    return out[:limit] if len(out) > limit else out


# ---------------------------------------------------------------------------
# aggregates (C8) - results EXACTLY equal the old SQL (see tests)
# ---------------------------------------------------------------------------

def range_high_low(conn, start_ms, end_ms_excl, tf=1):
    """(MIN(low), MAX(high)) for start <= bucket < end, or (None, None).
    Blocks fully inside the range and without any hot row use their header;
    only edge blocks (and blocks that have hot rows) are decoded."""
    tf = _check_tf(tf)
    start_ms, end_ms_excl = int(start_ms), int(end_ms_excl)
    if end_ms_excl <= start_ms:
        return None, None
    cx = _Cx(conn)
    with snapshot(conn):
        row = conn.execute(f"SELECT MIN(low), MAX(high) FROM {_hot(tf)} "
                           "WHERE bucket_start_ms >= ? AND bucket_start_ms < ?",
                           (start_ms, end_ms_excl)).fetchone()
        mn, mx = row[0], row[1]
        if tf in BLOCK_TIMEFRAMES:
            span = _span(tf)
            hdrs = _headers(conn, tf, start_ms // span, (end_ms_excl - 1) // span)
            hdrs = [h for h in hdrs if h.t_last_ms >= start_ms and h.t_first_ms < end_ms_excl]
            pure, over = _split_by_hot(conn, tf, hdrs)
            for h in pure:
                if h.t_first_ms >= start_ms and h.t_last_ms < end_ms_excl:
                    lo_v, hi_v = _unscale(h.min_low, cx.digits), _unscale(h.max_high, cx.digits)
                else:
                    c = _clip(_decode(cx, tf, h), start_ms, end_ms_excl - 1)
                    if not _size(c):
                        continue
                    lo_v, hi_v = float(c.low.min()), float(c.high.max())
                mn = lo_v if mn is None else min(mn, lo_v)
                mx = hi_v if mx is None else max(mx, hi_v)
            for h in over:
                bs = h.block_id * span
                c = _clip(_decode(cx, tf, h), start_ms, end_ms_excl - 1)
                if not _size(c):
                    continue
                hot_b = _hot_between(conn, tf, bs, bs + span - 1).bucket_ms
                c = _take(c, ~np.isin(c.bucket_ms, hot_b))  # hot copy already counted by the SQL above
                if not _size(c):
                    continue
                lo_v, hi_v = float(c.low.min()), float(c.high.max())
                mn = lo_v if mn is None else min(mn, lo_v)
                mx = hi_v if mx is None else max(mx, hi_v)
    return mn, mx


def _has_cold(conn, tf, start_ms, end_ms_excl):
    """v221: does any compressed block overlap [start, end)? Call inside snapshot()."""
    if tf not in BLOCK_TIMEFRAMES:
        return False
    span = _span(tf)
    return bool(_headers(conn, tf, int(start_ms) // span, (int(end_ms_excl) - 1) // span, limit=1))


# v221: the v218 range predicate, used by the hot-only fast paths below.
_RANGE = "bucket_start_ms >= ? AND bucket_start_ms < ?"


def profile_first_last(conn, start_ms, end_ms_excl, lo, step, n, tf=1):
    """Same numbers as the old grouped SQL of get_market_profile: ``first[i]``
    = candles whose first touched band is i, ``last[i]`` = whose last touched
    band is i (lists of n+1 ints). Requires step > 0."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if not _has_cold(conn, tf, start_ms, end_ms_excl):
            # v221 fast path: no block in range -> the grouped SQL of v218 (no row transfer).
            first, last = [0] * (n + 1), [0] * (n + 1)
            q = ("SELECT MAX(0, CAST(a AS INT) + (a > CAST(a AS INT)) - 1) AS i0, "
                 "MAX(0, MIN(?, CAST(b AS INT))) AS i1, COUNT(*) FROM "
                 "(SELECT (low - ?) / ? - 1e-9 AS a, (high - ?) / ? + 1e-9 AS b "
                 f"FROM {_hot(tf)} WHERE {_RANGE}) GROUP BY i0, i1")
            for i0, i1, cnt in conn.execute(q, (n - 1, lo, step, lo, step, int(start_ms), int(end_ms_excl))):
                first[min(int(i0), n - 1)] += cnt
                last[int(i1)] += cnt
            return first, last
        c = _u_between(cx, tf, int(start_ms), int(end_ms_excl) - 1)
    first = np.zeros(n + 1, dtype=np.int64)
    last = np.zeros(n + 1, dtype=np.int64)
    if _size(c):
        with np.errstate(all="ignore"):
            a = (c.low - lo) / step - 1e-9
            b = (c.high - lo) / step + 1e-9
            ta = np.trunc(a)
            i0 = np.maximum(0.0, ta + (a > ta) - 1.0)
            i0 = np.minimum(i0, n - 1).astype(np.int64)
            i1 = np.maximum(0.0, np.minimum(float(n - 1), np.trunc(b))).astype(np.int64)
        first += np.bincount(i0, minlength=n + 1)[: n + 1]
        last += np.bincount(i1, minlength=n + 1)[: n + 1]
    return first.tolist(), last.tolist()


def profile_flat_count(conn, start_ms, end_ms_excl, lo, tf=1):
    """Flat range (step <= 0): candles with low <= lo <= high."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if not _has_cold(conn, tf, start_ms, end_ms_excl):  # v221 fast path
            return int(conn.execute(
                f"SELECT COUNT(*) FROM {_hot(tf)} WHERE {_RANGE} AND low <= ? AND high >= ?",
                (int(start_ms), int(end_ms_excl), lo, lo)).fetchone()[0] or 0)
        c = _u_between(cx, tf, int(start_ms), int(end_ms_excl) - 1)
    if not _size(c):
        return 0
    return int(np.count_nonzero((c.low <= lo) & (c.high >= lo)))


def profile_counts(conn, start_ms, end_ms_excl, lo, hi, n, tf=1):
    """Per-band TPO counts (list of n ints) for the stored candles only (the
    caller still adds its unflushed live tail)."""
    n = int(n)
    step = (hi - lo) / n
    if step <= 0:
        return [profile_flat_count(conn, start_ms, end_ms_excl, lo, tf)] * n
    first, last = profile_first_last(conn, start_ms, end_ms_excl, lo, step, n, tf)
    counts, opened, closed = [], 0, 0
    for i in range(n):
        opened += first[i]
        counts.append(opened - closed)
        closed += last[i]
    return counts


def _find_point_hot(conn, tf, a, b, price, mode, eps):
    """v221: find_point over the hot table only (the SQL of v218)."""
    t = _hot(tf)

    def one(sql, args):
        return conn.execute(sql, args).fetchone()

    if mode in ("hi", "lo"):
        col, order = ("high", "high DESC") if mode == "hi" else ("low", "low")
        r = one(f"SELECT bucket_start_ms, {col} FROM {t} WHERE {_RANGE} "
                f"ORDER BY {order}, bucket_start_ms LIMIT 1", (a, b))
        if not r:
            return None
        return (-r[1] if mode == "hi" else r[1], r[0])
    price = float(price)
    r = one(f"SELECT bucket_start_ms FROM {t} WHERE {_RANGE} AND low <= ? AND high >= ? "
            "ORDER BY bucket_start_ms LIMIT 1", (a, b, price + eps, price - eps))
    if r:
        return (0.0, r[0])
    r = one(f"SELECT bucket_start_ms, CASE WHEN low > ? THEN low - ? ELSE ? - high END AS d FROM {t} "
            f"WHERE {_RANGE} ORDER BY d, bucket_start_ms LIMIT 1", (price, price, price, a, b))
    return (r[1], r[0]) if r else None


def find_point(conn, start_ms, end_ms_excl, price, mode, eps=1e-8, tf=1):
    """DB part of find_point_time: (rank, bucket_ms) of the winning candle in
    start <= bucket < end, or None. Smaller rank wins; ties -> earlier bucket.
    mode "hi": rank=-high of the first Highest High; "lo": rank=low of the
    first Lowest Low; otherwise the first candle whose low..high contains
    ``price`` (rank 0.0) or the nearest one."""
    tf = _check_tf(tf)
    cx = _Cx(conn)
    with snapshot(conn):
        if not _has_cold(conn, tf, start_ms, end_ms_excl):  # v221 fast path
            return _find_point_hot(conn, tf, int(start_ms), int(end_ms_excl), price, mode, eps)
        c = _u_between(cx, tf, int(start_ms), int(end_ms_excl) - 1)
    if not _size(c):
        return None
    if mode == "hi":
        i = int(np.argmax(c.high))
        return (-float(c.high[i]), int(c.bucket_ms[i]))
    if mode == "lo":
        i = int(np.argmin(c.low))
        return (float(c.low[i]), int(c.bucket_ms[i]))
    price = float(price)
    hit = (c.low <= price + eps) & (c.high >= price - eps)
    if bool(hit.any()):
        i = int(np.argmax(hit))
        return (0.0, int(c.bucket_ms[i]))
    d = np.where(c.low > price, c.low - price, price - c.high)
    i = int(np.argmin(d))
    return (float(d[i]), int(c.bucket_ms[i]))


# ---------------------------------------------------------------------------
# writes: router (C9) + block merge + compaction primitives
# ---------------------------------------------------------------------------

def _next_rev(old_rev):
    """rev of a rewritten block = old + 1. A block that did not exist yet gets
    a microsecond timestamp, so a block that is deleted and later re-created
    can never reuse a rev that a reader process still has cached."""
    if old_rev is None:
        return max(1, time.time_ns() // 1000)
    return int(old_rev) + 1


def _store_block(conn, tf, enc: bc.EncodedBlock, rev):
    conn.execute(
        f"INSERT OR REPLACE INTO {_blk(tf)} (block_id, n, t_first_ms, t_last_ms, min_low, max_high, "
        "first_open, last_close, tick_sum, rev, fmt, codec, data) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (enc.block_id, enc.n, enc.t_first_ms, enc.t_last_ms, enc.min_low, enc.max_high, enc.first_open,
         enc.last_close, enc.tick_sum, int(rev), enc.fmt, enc.codec, enc.data),
    )


def _encode_cols(tf, bid, digits, c: Cols):
    return bc.encode_block(tf, bid, digits, c.bucket_ms, c.open, c.high, c.low, c.close, c.tick_count)


def _hot_insert_cols(conn, tf, c: Cols):
    if not _size(c):
        return
    conn.executemany(
        f"INSERT OR REPLACE INTO {_hot(tf)} ({_HOT_COLS}) VALUES (?, ?, ?, ?, ?, ?)",
        zip(c.bucket_ms.tolist(), c.open.tolist(), c.high.tolist(), c.low.tolist(),
            c.close.tolist(), c.tick_count.tolist()),
    )


def _write_digits(conn):
    """digits usable for writing cold blocks, or None (=> keep everything hot)."""
    return get_price_digits(conn) if is_v2(conn) else None


def _header_of(conn, tf, bid):
    hs = _headers(conn, tf, bid, bid)
    return hs[0] if hs else None


def _merge_into_block(cx: _Cx, tf, bid, group: Cols, digits):
    """Merge ``group`` (new rows) + the block's existing cold rows + the HOT
    rows of the block span into ONE block (precedence: group > hot > cold).
    NotRepresentable => the whole block goes (back) to the hot table.
    Returns "cold" or "hot"."""
    conn = cx.conn
    span = _span(tf)
    bs = bid * span
    be = bs + span - 1
    hdr = _header_of(conn, tf, bid)
    cold = _decode(cx, tf, hdr, use_cache=False) if hdr is not None else _EMPTY
    merged = _override(_override(cold, _hot_between(conn, tf, bs, be)), group)
    try:
        if digits is None:
            raise NotRepresentable("price digits are not known yet")
        enc = _encode_cols(tf, bid, digits, merged)
    except NotRepresentable as e:
        _REJECTED[cx.dbkey] = str(e)
        _PINNED.add((cx.dbkey, int(tf), int(bid)))
        _hot_insert_cols(conn, tf, merged)
        if hdr is not None:
            conn.execute(f"DELETE FROM {_blk(tf)} WHERE block_id=?", (bid,))
        return "hot"
    _store_block(conn, tf, enc, _next_rev(hdr.rev if hdr is not None else None))
    conn.execute(f"DELETE FROM {_hot(tf)} WHERE bucket_start_ms BETWEEN ? AND ?", (bs, be))
    _PINNED.discard((cx.dbkey, int(tf), int(bid)))
    return "cold"


def _drop_cold_copies(cx: _Cx, tf, buckets: np.ndarray):
    """Remove ``buckets`` from cold blocks (the rows were just written hot)."""
    if int(tf) not in BLOCK_TIMEFRAMES or not buckets.size:
        return
    conn = cx.conn
    span = _span(tf)
    lo, hi = int(buckets.min()), int(buckets.max())
    for h in _headers(conn, tf, lo // span, hi // span):
        if h.t_last_ms < lo or h.t_first_ms > hi:
            continue
        cold = _decode(cx, tf, h, use_cache=False)
        keep = ~np.isin(cold.bucket_ms, buckets)
        if bool(keep.all()):
            continue
        if not bool(keep.any()):
            conn.execute(f"DELETE FROM {_blk(tf)} WHERE block_id=?", (h.block_id,))
            continue
        enc = _encode_cols(tf, h.block_id, cx.digits, _take(cold, keep))
        _store_block(conn, tf, enc, _next_rev(h.rev))


def write_candles(conn, tf, candles, boundary_ms=None):
    """Router: INSERT-OR-REPLACE semantics for ``candles`` of timeframe ``tf``.

    * not a v2 file / tf >= 60 / no digits: everything goes to the hot table;
    * bucket >= cold boundary -> hot table (a stale cold copy is removed);
    * bucket <  cold boundary -> merged straight into its cold block (this is
      what Backfill / Extend into old history uses), unless the block is not
      exactly representable, in which case the whole block stays/returns hot.

    ``boundary_ms`` overrides the computed boundary (tests, compaction).
    Joins the caller's transaction, or opens its own. Returns len(candles).
    """
    tf = _check_tf(tf)
    if tf not in TF_TABLES:
        raise ValueError(f"no table for timeframe {tf}s")
    cols = _candles_to_cols(candles)
    if not _size(cols):
        return 0
    cx = _Cx(conn)
    with _txn(conn):
        digits = _write_digits(conn) if tf in BLOCK_TIMEFRAMES else None
        cx._digits = digits
        if digits is None:
            _hot_insert_cols(conn, tf, cols)
            if tf in BLOCK_TIMEFRAMES and _has_blocks(conn, tf):
                _drop_cold_copies(cx, tf, cols.bucket_ms)
            return _size(cols)
        boundary = boundary_ms if boundary_ms is not None else get_cold_boundary(conn, int(cols.bucket_ms[-1]))
        if boundary is None:
            hot_part, cold_part = cols, _EMPTY
        else:
            k = int(np.searchsorted(cols.bucket_ms, boundary, side="left"))
            cold_part, hot_part = _slice(cols, 0, k), _slice(cols, k, _size(cols))
        if _size(hot_part):
            _hot_insert_cols(conn, tf, hot_part)
            _drop_cold_copies(cx, tf, hot_part.bucket_ms)
        if _size(cold_part):
            span = _span(tf)
            bids = cold_part.bucket_ms // span
            for bid in np.unique(bids).tolist():
                sel = bids == bid
                _merge_into_block(cx, tf, int(bid), _take(cold_part, sel), digits)
    return _size(cols)


def _has_blocks(conn, tf):
    return bool(_headers(conn, tf, limit=1))


def compact_block(conn, tf, block_id, boundary_ms=None, retry_pinned=False):
    """Move ONE complete block from the hot table into its cold block (own
    transaction unless the caller has one). Status string:
    'compacted' | 'empty' | 'not_eligible' | 'not_v2' | 'no_digits' |
    'pinned' | 'not_representable'."""
    tf = _check_tf(tf)
    if tf not in BLOCK_TIMEFRAMES:
        return "not_eligible"
    if not is_v2(conn):
        return "not_v2"
    digits = get_price_digits(conn)
    if digits is None:
        return "no_digits"
    cx = _Cx(conn)
    span = _span(tf)
    bid = int(block_id)
    boundary = boundary_ms if boundary_ms is not None else get_cold_boundary(conn)
    if boundary is None or (bid + 1) * span > boundary:
        return "not_eligible"
    if (cx.dbkey, tf, bid) in _PINNED and not retry_pinned:
        return "pinned"
    bs = bid * span
    be = bs + span - 1
    if not conn.execute(f"SELECT 1 FROM {_hot(tf)} WHERE bucket_start_ms BETWEEN ? AND ? LIMIT 1",
                        (bs, be)).fetchone():
        return "empty"
    cx._digits = digits
    with _txn(conn):
        where = _merge_into_block_noevict(cx, tf, bid, digits)
    return where


def _merge_into_block_noevict(cx, tf, bid, digits):
    """compaction flavour: NotRepresentable leaves everything exactly as it was."""
    conn = cx.conn
    span = _span(tf)
    bs = bid * span
    be = bs + span - 1
    hdr = _header_of(conn, tf, bid)
    cold = _decode(cx, tf, hdr, use_cache=False) if hdr is not None else _EMPTY
    merged = _override(cold, _hot_between(conn, tf, bs, be))
    try:
        enc = _encode_cols(tf, bid, digits, merged)
    except NotRepresentable as e:
        _REJECTED[cx.dbkey] = str(e)
        _PINNED.add((cx.dbkey, int(tf), int(bid)))
        return "not_representable"
    _store_block(conn, tf, enc, _next_rev(hdr.rev if hdr is not None else None))
    conn.execute(f"DELETE FROM {_hot(tf)} WHERE bucket_start_ms BETWEEN ? AND ?", (bs, be))
    return "compacted"


def compact_below(conn, boundary_ms=None, tfs=BLOCK_TIMEFRAMES, max_blocks=None, time_budget_s=None):
    """Compact every eligible hot block (complete, end <= boundary), oldest
    first, one transaction per block. Returns a stats dict."""
    stats = {"compacted": 0, "not_representable": 0, "pinned": 0, "skipped": 0}
    t0 = time.monotonic()
    boundary = boundary_ms if boundary_ms is not None else get_cold_boundary(conn)
    if boundary is None:
        return stats
    # v271: a pass that runs out of time continues where it stopped, so blocks
    # that cannot be compacted never keep the later ones waiting.
    key = (_Cx(conn).dbkey, tuple(tfs))
    start, resume_ms = _RESUME.pop(key, (0, None))
    for i, tf in enumerate(tfs):
        if i < start:
            continue
        span = _span(tf)
        next_ms = resume_ms if i == start else None
        while True:
            # v222: one indexed MIN per block (no DISTINCT scan of the whole backlog each pass).
            where, args = "bucket_start_ms < ?", [boundary]
            if next_ms is not None:
                where += " AND bucket_start_ms >= ?"
                args.append(next_ms)
            first = conn.execute(f"SELECT MIN(bucket_start_ms) FROM {_hot(tf)} WHERE {where}", args).fetchone()[0]
            if first is None:
                break
            bid = int(first) // span
            next_ms = (bid + 1) * span
            if next_ms > boundary:
                break
            if max_blocks is not None and stats["compacted"] >= max_blocks:
                stats["more"] = True
                return stats
            if time_budget_s is not None and time.monotonic() - t0 >= time_budget_s:
                _RESUME[key] = (i, bid * span)
                stats["more"] = True
                return stats
            r = compact_block(conn, tf, bid, boundary_ms=boundary)
            stats[r if r in stats else "skipped"] += 1
    return stats


SHRINK_MIN_BYTES = 32 * 1024 * 1024  # v271-b


def db_size_bytes(conn):
    return (conn.execute("PRAGMA page_count").fetchone()[0]
            * conn.execute("PRAGMA page_size").fetchone()[0])


def _shrink_old_file(conn, logger):
    """v271-b: a file without auto_vacuum never gives free pages back, so rebuild
    it once (VACUUM) when at least 32 MB and a quarter of it are free."""
    free, pages, size = (conn.execute(f"PRAGMA {p}").fetchone()[0]
                         for p in ("freelist_count", "page_count", "page_size"))
    if free * size < SHRINK_MIN_BYTES or free * 4 < pages:
        return
    before = pages * size
    temp_store = conn.execute("PRAGMA temp_store").fetchone()[0]
    conn.execute("PRAGMA temp_store = FILE")  # the rebuilt copy must not sit in RAM
    try:
        if logger:
            logger.info(f"Compaction: shrinking the database file ({before / 1e6:,.0f} MB) ...",
                        extra={"category": "DATABASE"})
        conn.execute("PRAGMA auto_vacuum = INCREMENTAL")  # applied by the VACUUM
        conn.execute("VACUUM")
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        if logger:
            logger.info(f"Compaction: file shrunk {before / 1e6:,.0f} MB -> {db_size_bytes(conn) / 1e6:,.0f} MB",
                        extra={"category": "DATABASE"})
    finally:
        conn.execute(f"PRAGMA temp_store = {int(temp_store)}")


def _trim_file(conn, logger):
    """v271-d: released pages leave the disk file only at a checkpoint (never waits).
    A checkpoint with nothing new to copy does not cut the file, so if the file is
    still too long, rewrite one header value and checkpoint again."""
    path = conn.execute("PRAGMA database_list").fetchone()[2]
    if not path:
        return
    before = os.path.getsize(path)  # measured first: either checkpoint may cut the file
    conn.execute("PRAGMA wal_checkpoint(PASSIVE)").fetchall()
    if os.path.getsize(path) > db_size_bytes(conn):
        conn.execute(f"PRAGMA user_version = {int(conn.execute('PRAGMA user_version').fetchone()[0])}")
        conn.execute("PRAGMA wal_checkpoint(PASSIVE)").fetchall()
    after = os.path.getsize(path)
    if logger and before - after >= 1_000_000:
        logger.info(f"Compaction: file on disk {before / 1e6:,.0f} MB -> {after / 1e6:,.0f} MB",
                    extra={"category": "DATABASE"})


def compact_cold(conn, logger=None, time_budget_s=0.05, digits=None, convert_existing=False,
                 created_by_version=None):
    """v222: one bounded background pass (sync process only).

    Moves complete old blocks out of the hot tables (one transaction each), then
    returns a few free pages to the OS on auto_vacuum=INCREMENTAL files.
    ``digits`` is the broker's value, used only if the file has none yet.
    ``convert_existing`` allows marking a pre-v2 file as v2. Returns the
    compact_below stats; ``more`` is True while a backlog remains."""
    none = {"compacted": 0, "not_representable": 0, "pinned": 0, "skipped": 0, "more": False}
    if conn.in_transaction:  # never join (and never commit) somebody else's transaction
        return none
    t0 = time.monotonic()
    if not is_v2(conn):
        if not convert_existing:
            return none
    if last_bucket(conn, 1) is None:
        return none
    if not is_v2(conn) or get_price_digits(conn) is None:
        d = digits if digits is not None else infer_price_digits(conn)
        if d is None:
            return none
        with _txn(conn):
            mark_v2(conn, price_digits=d, created_by_version=created_by_version)
        if logger:
            logger.info(f"Compaction enabled for this database (price digits: {d})",
                        extra={"category": "DATABASE"})
    vacuum = conn.execute("PRAGMA auto_vacuum").fetchone()[0] == 2
    free = conn.execute("PRAGMA freelist_count").fetchone()[0] if vacuum else 0
    # v271-b: keep a quarter of the pass for releasing free pages, if there are any
    budget = time_budget_s * (0.75 if free else 1.0)
    stats = compact_below(conn, time_budget_s=max(0.0, budget - (time.monotonic() - t0)))
    stats.setdefault("more", False)
    if vacuum:
        free = conn.execute("PRAGMA freelist_count").fetchone()[0]
        while free:  # v271-b: as many steps as the pass allows (was one per pass)
            conn.execute("PRAGMA incremental_vacuum(256)").fetchall()  # fetchall: runs every step
            left = conn.execute("PRAGMA freelist_count").fetchone()[0]
            if left >= free:  # no progress: retry on the slow pace
                break
            free = left
            if free:
                stats["more"] = True
            if time.monotonic() - t0 >= time_budget_s:
                break
    elif not stats["more"]:
        _shrink_old_file(conn, logger)  # v271-b
    if vacuum and not stats["more"]:
        _trim_file(conn, logger)  # v271-d
    return stats


class Compactor:
    """v222: throttles compact_cold and logs progress. ``tick()`` is cheap to
    call on every loop pass: it works on every pass while there is a backlog
    (v271-b), once a minute otherwise, and backs off after an error."""

    BUSY_S, IDLE_S, ERROR_S, LOG_EVERY_S = 0.0, 60.0, 300.0, 30.0  # v271-b: no wait

    def __init__(self, conn, logger, time_budget_s=0.05, **kw):
        self.conn, self.logger, self.budget, self.kw = conn, logger, time_budget_s, kw
        self.next_at = 0.0
        self.rejected = 0
        self._reset()

    def _reset(self):
        self.blocks, self.spent, self.size0, self.logged_at = 0, 0.0, None, time.monotonic()

    def _disk_mb(self):
        """v271-d: real size of the database file."""
        path = self.conn.execute("PRAGMA database_list").fetchone()[2]
        return os.path.getsize(path) / 1e6 if path else 0.0

    def _report_rejected(self):
        """v271: say once (and again if the number changes) what stays uncompressed."""
        key = _Cx(self.conn).dbkey
        n = sum(1 for p in _PINNED if p[0] == key)
        if n != self.rejected:
            self.rejected = n
            if n:
                self.logger.warning(f"Compaction: {n:,} block(s) left uncompressed ({_REJECTED.get(key)})",
                                    extra={"category": "DATABASE"})

    def tick(self):
        now = time.monotonic()
        if now < self.next_at:
            return
        try:
            size = db_size_bytes(self.conn)
            stats = compact_cold(self.conn, self.logger, self.budget, **self.kw)
            took = time.monotonic() - now
            if stats["compacted"]:
                if self.size0 is None:
                    self.size0, self.logged_at = size, now
                self.blocks += stats["compacted"]
                self.spent += took
            if self.blocks and (not stats["more"] or now - self.logged_at >= self.LOG_EVERY_S):
                self.logger.info(
                    f"Compaction: {self.blocks:,} block(s), file {self.size0 / 1e6:.1f} MB -> "
                    f"{db_size_bytes(self.conn) / 1e6:.1f} MB (on disk {self._disk_mb():.1f} MB), "  # v271-d
                    f"{self.spent:.2f}s of work"
                    + (" (continuing)" if stats["more"] else ""),
                    extra={"category": "DATABASE"})
                self._reset()
            if not stats["more"]:
                self._report_rejected()
            self.next_at = time.monotonic() + (self.BUSY_S if stats["more"] else self.IDLE_S)
        except Exception as e:
            self.next_at = time.monotonic() + self.ERROR_S
            self.logger.warning(f"Compaction failed (data unchanged, will retry): {e}",
                                extra={"category": "DATABASE"})
