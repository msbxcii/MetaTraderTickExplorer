# -*- coding: utf-8 -*-
"""v248: Fixed Range candles (virtual, never stored in the database).

A range candle has no fixed duration: every candle spans exactly ``points``
price points from High to Low (up candle: Close == High, down candle:
Close == Low). The next candle opens where the previous one closed.

They are built on demand from the stored 1-second candles, so the database
(schema, size, write path) is untouched and existing users need no migration.
Inside one 1s candle the price path is assumed O-L-H-C (up) / O-H-L-C (down).

Because every candle depends on the previous one, the sequence is restarted
at deterministic *anchors* (a new market session, i.e. a >= GAP_MS hole between
two 1s candles, and every Saturday 00:00 UTC for 24/7 markets). A segment is
the run between two anchors; closed segments are kept in a small RAM cache
(validated by their 1s row count) so paging back never recomputes them.

Candle times are whole seconds and strictly increasing (several candles that
open inside the same second are pushed 1s apart).
"""
import threading
from collections import OrderedDict

import numpy as np

import block_codec as bc

RANGE_TF_BASE = 10_000_000          # tf id = RANGE_TF_BASE + points (not a duration)
RANGE_TF_LIMIT = RANGE_TF_BASE + 1_000_000
DEFAULT_POINTS = 250
MIN_POINTS = 1                      # v249: the user types the size (natural number)
MAX_POINTS = RANGE_TF_LIMIT - RANGE_TF_BASE - 1
RANGE_TIMEFRAMES = [RANGE_TF_BASE + DEFAULT_POINTS]

# v260: size code >= AVG_BASE = "Average TF" mode (code - AVG_BASE = TF seconds)
AVG_BASE = 900_000
AVG_SECONDS = (60, 180, 300, 600, 900, 1800, 3600, 7200, 14400)
_MIN_SESSION_MS = 3600 * 1000       # v260: shorter sessions are not used as a reference
_avg_cache = {}

GAP_MS = 30 * 60 * 1000             # a hole this long between 1s candles = new session
_DAY = 86400000
_WEEK = 7 * _DAY
_SAT_OFF = 2 * _DAY                 # epoch day 0 is Thursday -> Saturday is day 2
_SCAN_ROWS = 50_000
_CACHE_MAX = 400
_CACHE_MAX_BYTES = 96 * 1024 * 1024   # v249: a tiny range size makes huge segments - cap by memory, too


def is_range(tf):
    return RANGE_TF_BASE < int(tf) < RANGE_TF_LIMIT


def points_of(tf):
    return int(tf) - RANGE_TF_BASE


def valid_size(n):
    return MIN_POINTS <= n < AVG_BASE or n - AVG_BASE in AVG_SECONDS


def _sat_start(ms):
    return ((int(ms) - _SAT_OFF) // _WEEK) * _WEEK + _SAT_OFF


# ---------------------------------------------------------------------------
# bar engine (integer points)
# ---------------------------------------------------------------------------

class _Engine:
    __slots__ = ("R", "o", "lo", "hi", "last", "t0", "n", "T", "O", "H", "L", "C", "N")

    def __init__(self, R):
        self.R = int(R)
        self.o = None          # None: no candle open yet
        self.lo = self.hi = self.last = 0
        self.t0 = 0
        self.n = 0
        self.T, self.O, self.H, self.L, self.C, self.N = [], [], [], [], [], []

    def _start(self, price, t):
        self.o = self.lo = self.hi = self.last = int(price)
        self.t0 = int(t)
        self.n = 0

    def _point(self, p, t):
        R = self.R
        while True:
            if p > self.hi:
                self.hi = p
            elif p < self.lo:
                self.lo = p
            if self.hi - self.lo < R:
                return
            if p >= self.hi:
                c = self.lo + R
                h, l = c, self.lo
            else:
                c = self.hi - R
                h, l = self.hi, c
            self.T.append(self.t0)
            self.O.append(self.o)
            self.H.append(h)
            self.L.append(l)
            self.C.append(c)
            self.N.append(self.n)
            self._start(c, t)

    def _candle(self, t, o, h, l, c, n):
        self.n += n
        if c >= o:
            pts = (o, l, h, c)
        else:
            pts = (o, h, l, c)
        for p in pts:
            self._point(int(p), t)
        self.last = int(c)

    def feed(self, t, O, H, L, C, N):
        """Fold ascending 1s candles (int64 point arrays) into the sequence."""
        n = int(t.size)
        if not n:
            return
        if self.o is None:
            self._start(O[0], t[0])
        R = self.R
        i, W = 0, 512
        while i < n:
            j = min(n, i + W)
            ch = np.maximum.accumulate(H[i:j])
            cl = np.minimum.accumulate(L[i:j])
            span = np.maximum(ch, self.hi) - np.minimum(cl, self.lo)
            k = int(np.searchsorted(span, R, side="left"))   # span only grows
            if k >= j - i:  # no candle closes in this block
                self.hi = max(self.hi, int(ch[-1]))
                self.lo = min(self.lo, int(cl[-1]))
                self.n += int(N[i:j].sum())
                self.last = int(C[j - 1])
                i = j
                if W < 65536:
                    W *= 2
                continue
            if k:
                self.hi = max(self.hi, int(ch[k - 1]))
                self.lo = min(self.lo, int(cl[k - 1]))
                self.n += int(N[i:i + k].sum())
            x = i + k
            self._candle(int(t[x]), int(O[x]), int(H[x]), int(L[x]), int(C[x]), int(N[x]))
            i = x + 1
            W = 512

    def state(self):
        return None if self.o is None else (self.o, self.lo, self.hi, self.last, self.t0, self.n)


def _bump(t_ms):
    """Whole-second, strictly increasing candle times (ms)."""
    if t_ms.size < 2:
        return (t_ms // 1000) * 1000
    s = t_ms // 1000
    idx = np.arange(s.size, dtype=np.int64)
    return (idx + np.maximum.accumulate(s - idx)) * 1000


class Bars:
    """Range candles of one segment, columnar (prices already unscaled)."""
    __slots__ = ("A", "B", "t", "o", "h", "l", "c", "n", "rows", "state", "last_t", "digits")

    def __init__(self, A, B, t, o, h, l, c, n, rows, state, last_t, digits):
        self.A, self.B = A, B
        self.t, self.o, self.h, self.l, self.c, self.n = t, o, h, l, c, n
        self.rows, self.state, self.last_t, self.digits = rows, state, last_t, digits

    def __len__(self):
        return int(self.t.size)


_EMPTY = Bars(0, None, np.empty(0, np.int64), *[np.empty(0, np.float64)] * 4,
              np.empty(0, np.int64), 0, None, 0, 0)

_cache = OrderedDict()
_cache_lock = threading.Lock()
_cache_bytes = 0


def clear_cache():
    global _cache_bytes
    with _cache_lock:
        _cache.clear()
        _avg_cache.clear()
        _cache_bytes = 0


def _seg_bytes(seg):
    return int(seg.t.nbytes + seg.o.nbytes + seg.h.nbytes + seg.l.nbytes + seg.c.nbytes + seg.n.nbytes)


def _to_int(cols, scale):
    return (np.rint(cols.open * scale).astype(np.int64), np.rint(cols.high * scale).astype(np.int64),
            np.rint(cols.low * scale).astype(np.int64), np.rint(cols.close * scale).astype(np.int64))


# ---------------------------------------------------------------------------
# v260: average High-Low (points) of the TF candles of one session
# ---------------------------------------------------------------------------

class _Avg:
    __slots__ = ("sec", "first", "last", "n", "sum", "bucket", "hi", "lo")

    def __init__(self, sec):
        self.sec = int(sec)
        self.first = self.last = self.bucket = None
        self.n = self.sum = self.hi = self.lo = 0

    def add(self, t, h, l):
        if self.first is None:
            self.first = t
        self.last = t
        b = t // (self.sec * 1000)
        if b == self.bucket:
            self.hi, self.lo = max(self.hi, h), min(self.lo, l)
            return
        if self.bucket is not None:
            self.n += 1
            self.sum += self.hi - self.lo
        self.bucket, self.hi, self.lo = b, h, l

    def add_arrays(self, t, H, L):
        if not t.size:
            return
        b = t // (self.sec * 1000)
        i = np.concatenate(([0], np.nonzero(np.diff(b))[0] + 1))
        hi, lo = np.maximum.reduceat(H, i), np.minimum.reduceat(L, i)
        for k in range(i.size):
            self.add(int(t[i[k]]), int(hi[k]), int(lo[k]))
        self.last = int(t[-1])

    def points(self):
        """Rounded average, or None when the session is too short."""
        if self.first is None or self.last - self.first < _MIN_SESSION_MS:
            return None
        return max(1, int(round((self.sum + self.hi - self.lo) / (self.n + 1))))


def _avg_of(rd, sec, lo, end):
    """_Avg over the 1s candles with lo <= time < end."""
    av, scale = _Avg(sec), float(10 ** rd.digits)
    while lo < end:
        cols = rd.between(lo, min(lo + _DAY, end) - 1)
        if cols.bucket_ms.size:
            _o, h, l, _c = _to_int(cols, scale)
            av.add_arrays(cols.bucket_ms, h, l)
        lo += _DAY
    return av


def _size(rd, A):
    """Range size (points) of the session starting at ``A``."""
    if rd._R < AVG_BASE:
        return rd._R
    sec = rd._R - AVG_BASE
    key = (rd.dbkey, sec, int(A))
    hit = _avg_cache.get(key)
    if hit is not None and rd.count(hit[0], hit[1]) == hit[2]:
        return hit[3]
    end = int(A)
    while True:
        c = rd.before(end, 1)
        if not c.bucket_ms.size:
            return DEFAULT_POINTS       # very first session of the data
        last = int(c.bucket_ms[-1])
        start = anchor_of(rd, last)
        if last - start >= _MIN_SESSION_MS:
            val = _avg_of(rd, sec, start, end).points()
            _avg_cache[key] = (start, end - 1, rd.count(start, end - 1), val)
            return val
        end = start


# ---------------------------------------------------------------------------
# anchors / segments (rd = 1s reader: between/before/after/count, digits, dbkey)
# ---------------------------------------------------------------------------

def anchor_of(rd, t):
    """Start (ms) of the segment holding the 1s candle at ``t``."""
    sat = _sat_start(t)
    cursor, later = int(t) + 1, None
    while True:
        c = rd.before(cursor, _SCAN_ROWS)
        if not c.bucket_ms.size:
            return later if later is not None else int(t)
        ts = c.bucket_ms
        ext = ts if later is None else np.append(ts, later)
        lo_idx = int(np.searchsorted(ext, sat, side="left"))
        gaps = np.nonzero(np.diff(ext) >= GAP_MS)[0] + 1
        gaps = gaps[gaps >= lo_idx]
        if gaps.size:
            return int(ext[gaps[-1]])
        if lo_idx > 0:
            return int(ext[lo_idx])
        cursor, later = int(ts[0]), int(ts[0])


def _run(rd, A, upto_excl=None):
    """Fold the 1s candles from anchor ``A`` until the next anchor (or ``upto_excl``).

    Returns (engine, B, rows, last_t); B is the next anchor or None when the data ends first."""
    scale = float(10 ** rd.digits)
    eng = _Engine(_size(rd, A))
    sat_end = _sat_start(A) + _WEEK
    cur, prev_t, rows, B, last_t = int(A), None, 0, None, int(A)
    cap = None if upto_excl is None else int(upto_excl) - 1
    while True:
        hi_ms = min(cur + _DAY - 1, sat_end - 1)
        if cap is not None:
            if cur > cap:
                break
            hi_ms = min(hi_ms, cap)
        cols = rd.between(cur, hi_ms)
        size = int(cols.bucket_ms.size)
        if not size:
            nxt = rd.after(hi_ms, 1)
            B = int(nxt.bucket_ms[0]) if nxt.bucket_ms.size else None
            if cap is not None and B is not None and B > cap:
                B = None
            break
        ts = cols.bucket_ms
        if prev_t is not None and ts[0] - prev_t >= GAP_MS:
            B = int(ts[0])
            break
        g = np.nonzero(np.diff(ts) >= GAP_MS)[0]
        end = int(g[0]) + 1 if g.size else size
        o, h, l, c = _to_int(cols, scale)
        eng.feed(ts[:end], o[:end], h[:end], l[:end], c[:end], cols.tick_count[:end])
        rows += end
        last_t = int(ts[end - 1])
        if end < size:
            B = int(ts[end])
            break
        prev_t = last_t
        cur = hi_ms + 1
        if hi_ms == sat_end - 1:
            nxt = rd.after(hi_ms, 1)
            B = int(nxt.bucket_ms[0]) if nxt.bucket_ms.size else None
            if cap is not None and B is not None and B > cap:
                B = None
            break
    return eng, B, rows, last_t


def _finish(eng):
    """Engine -> (T, O, H, L, C, N) lists; the open/partial last candle is included."""
    T, O, H, L, C, N = eng.T, eng.O, eng.H, eng.L, eng.C, eng.N
    st = eng.state()
    if st is not None:
        T, O, H, L, C, N = (T + [st[4]], O + [st[0]], H + [st[2]], L + [st[1]], C + [st[3]], N + [st[5]])
    return T, O, H, L, C, N


def _compute(rd, A):
    eng, B, rows, last_t = _run(rd, A)
    digits = rd.digits
    T, O, H, L, C, N = _finish(eng)
    arr = lambda x: bc.unscale_price(np.asarray(x, dtype=np.int64), digits)
    return Bars(int(A), B, _bump(np.asarray(T, dtype=np.int64)), arr(O), arr(H), arr(L), arr(C),
                np.asarray(N, dtype=np.int64), rows, eng.state(), last_t, digits)


def segment(rd, A):
    """Bars of the segment starting at anchor ``A`` (closed ones are cached)."""
    global _cache_bytes
    key = (rd.dbkey, rd._R, _size(rd, A), int(A))
    with _cache_lock:
        hit = _cache.get(key)
    if hit is not None:
        if rd.count(hit.A, hit.B - 1) == hit.rows:
            with _cache_lock:
                if key in _cache:   # v249: may have been evicted by another thread meanwhile
                    _cache.move_to_end(key)
            return hit
    seg = _compute(rd, A)
    if seg.B is not None:
        with _cache_lock:
            prev = _cache.pop(key, None)   # v249: keep the byte total exact on a replaced entry
            if prev is not None:
                _cache_bytes -= _seg_bytes(prev)
            _cache[key] = seg
            _cache_bytes += _seg_bytes(seg)
            while len(_cache) > 1 and (len(_cache) > _CACHE_MAX or _cache_bytes > _CACHE_MAX_BYTES):
                _cache_bytes -= _seg_bytes(_cache.popitem(last=False)[1])
    return seg


def _seg_at(rd, t):
    return segment(rd, anchor_of(rd, t))


def _prev_seg(rd, seg):
    c = rd.before(seg.A, 1)
    return _seg_at(rd, int(c.bucket_ms[0])) if c.bucket_ms.size else None


def _next_seg(rd, seg):
    return segment(rd, seg.B) if seg.B is not None else None


def _stitch(segs):
    segs = [s for s in segs if len(s)]
    if not segs:
        return _EMPTY
    if len(segs) == 1:
        return segs[0]
    t = np.concatenate([s.t for s in segs])
    return Bars(segs[0].A, segs[-1].B, _bump(t), *[np.concatenate([getattr(s, k) for s in segs]) for k in "ohlc"],
                np.concatenate([s.n for s in segs]), 0, None, 0, segs[0].digits)


def _candles(b, i=0, j=None):
    from candle_aggregator import Candle
    j = len(b) if j is None else j
    return [Candle(*r) for r in zip(b.t[i:j].tolist(), b.o[i:j].tolist(), b.h[i:j].tolist(),
                                    b.l[i:j].tolist(), b.c[i:j].tolist(), b.n[i:j].tolist())]


# ---------------------------------------------------------------------------
# readers used by candle_blocks (same contracts as its derived-timeframe ones)
# ---------------------------------------------------------------------------

def _bind(rd, tf):
    rd._R = points_of(tf) * 1  # 1 point == 10**-digits, prices are scaled to points
    return rd


def _before(rd, tf, before_ms, limit):
    """Newest ``limit`` candles with time < before_ms (None = all)."""
    rd = _bind(rd, tf)
    c = rd.before(None if before_ms is None else int(before_ms), 1)
    if not c.bucket_ms.size:
        return []
    seg = _seg_at(rd, int(c.bucket_ms[0]))
    parts, total = [seg], 0
    while True:
        total = sum(int(np.count_nonzero(s.t < before_ms)) if before_ms is not None else len(s) for s in parts)
        if total >= limit:
            break
        seg = _prev_seg(rd, parts[0])
        if seg is None:
            break
        parts.insert(0, seg)
    b = _stitch(parts)
    m = b.t.size if before_ms is None else int(np.searchsorted(b.t, int(before_ms), side="left"))
    return _candles(b, max(0, m - limit), m)


def recent(rd, tf, limit):
    return _before(rd, tf, None, limit)


def page_before(rd, tf, before_ms, limit):
    return _before(rd, tf, before_ms, limit)


def page_after(rd, tf, after_ms, limit):
    """Oldest ``limit`` candles with time > after_ms (None = from the start)."""
    rd = _bind(rd, tf)
    if after_ms is None:
        c = rd.after(None, 1)
    else:
        c = rd.before(int(after_ms) + 1, 1)          # last 1s candle at/before after_ms
        if not c.bucket_ms.size:
            c = rd.after(None, 1)
    if not c.bucket_ms.size:
        return []
    seg = _seg_at(rd, int(c.bucket_ms[0]))
    parts = [seg]
    lo = -1 if after_ms is None else int(after_ms)
    while True:
        total = sum(int(np.count_nonzero(s.t > lo)) for s in parts)
        if total >= limit:
            break
        seg = _next_seg(rd, parts[-1])
        if seg is None:
            break
        parts.append(seg)
    b = _stitch(parts)
    i = int(np.searchsorted(b.t, lo, side="right"))
    return _candles(b, i, i + limit)


def window(rd, tf, target_ms, before_limit, after_limit):
    before = _before(rd, tf, int(target_ms) + 1000, before_limit)   # includes the target candle
    if not before:
        after = page_after(rd, tf, None, 1)
        if not after:
            return {"before": [], "after": [], "target_time": None}
        before = after
    target = before[-1].bucket_start_ms
    after = page_after(rd, tf, target, after_limit) if after_limit else []
    return {"before": before, "after": after, "target_time": target}


def replay_state(rd, tf, upto_ms):
    """v249: forming range candle after folding every 1s candle with time < ``upto_ms`` (Replay playhead).

    Returns None when there is no data, else the candle (adjusted whole-second time, O/H/L/C), the adjusted time
    of the previous completed candle, the newest folded 1s second and the price digits."""
    rd = _bind(rd, tf)
    last = rd.before(int(upto_ms), 1)
    if not last.bucket_ms.size:
        return None
    A = anchor_of(rd, int(last.bucket_ms[0]))
    eng, _B, _rows, last_t = _run(rd, A, int(upto_ms))
    st = eng.state()
    if st is None:
        return None
    o, lo, hi, lp, t0, n = st
    adj = _bump(np.asarray(list(eng.T) + [t0], dtype=np.int64))
    px = bc.unscale_price(np.asarray([o, hi, lo, lp], dtype=np.int64), rd.digits).tolist()
    avg = None
    if rd._R >= AVG_BASE:       # v260: the Replay builder needs it for the next session's size
        a = _avg_of(rd, rd._R - AVG_BASE, A, int(upto_ms))
        avg = {"sec": a.sec, "first": a.first // 1000, "n": a.n, "sum": a.sum,
               "bucket": a.bucket, "hi": a.hi, "lo": a.lo}
    return {"avg": avg, "digits": int(rd.digits), "points": int(eng.R), "time": int(adj[-1]) // 1000,
            "prev": int(adj[-2]) // 1000 if adj.size > 1 else None, "folded": int(last_t) // 1000,
            "open": px[0], "high": px[1], "low": px[2], "close": px[3]}


def read_range(rd, tf, time_from_ms, time_to_ms):
    if time_from_ms is None:
        out = recent(rd, tf, 20000)
    else:
        out = page_after(rd, tf, int(time_from_ms) - 1, 20000)
    if time_to_ms is not None:
        out = [c for c in out if c.bucket_start_ms <= int(time_to_ms)]
    return out


def bounds_s(first_ms, last_ms):
    if first_ms is None or last_ms is None:
        return None, None
    return int(first_ms) // 1000, int(last_ms) // 1000


# ---------------------------------------------------------------------------
# live state (sync process): folds the finished 1s candles, one at a time
# ---------------------------------------------------------------------------

class RangeLive:
    """Current range candles of ONE range timeframe, kept in RAM for the live push.

    Folds each finished 1s candle once (the forming second is only previewed),
    so a tick costs O(1) and the result equals the database-built sequence."""

    KEEP = 48

    def __init__(self, tf, rd_factory):
        self.tf = int(tf)
        self._rd_factory = rd_factory
        self.eng = None
        self.avg = None         # v260: running average of the current session (Average TF mode)
        self.folded = None      # newest finished 1s bucket already folded in
        self.adj = []           # adjusted (whole-second, strictly increasing) time of the newest completed candles
        self.total = 0          # completed candles in the current engine
        self.pushed = 0         # completed candles already pushed
        self.digits = 0

    # -- seeding -----------------------------------------------------------
    def seed(self, pending_1s, live_bucket):
        """Rebuild from the database plus the not-yet-flushed 1s candles."""
        rd = _bind(self._rd_factory(), self.tf)
        self.digits = rd.digits
        last = rd.before(live_bucket, 1)
        self.eng, self.folded, self.adj, self.total, self.pushed = None, None, [], 0, 0
        self.avg = _Avg(rd._R - AVG_BASE) if rd._R >= AVG_BASE else None
        if last.bucket_ms.size:
            A = anchor_of(rd, int(last.bucket_ms[0]))
            self.eng = _run(rd, A, live_bucket)[0]
            self.folded = int(last.bucket_ms[0])
            if self.avg is not None:
                self.avg = _avg_of(rd, self.avg.sec, A, live_bucket)
        floor = self.folded if self.folded is not None else -1
        for cd in sorted((c for c in pending_1s if floor < c[0] < live_bucket), key=lambda c: c[0]):
            self._fold(cd)
        if self.eng is None:
            return
        self.total = len(self.eng.T)
        self.pushed = self.total
        adj = _bump(np.asarray(self.eng.T, dtype=np.int64)) if self.total else np.empty(0, np.int64)
        self.adj = adj[-self.KEEP:].tolist()

    # -- folding -----------------------------------------------------------
    def _fold(self, cd):
        t = int(cd[0])
        scale = 10 ** self.digits
        e = self.eng
        if e is None:
            e = self.eng = _Engine(_size(_bind(self._rd_factory(), self.tf), t))
        elif e.o is not None and self.folded is not None and (
                t - self.folded >= GAP_MS or _sat_start(t) != _sat_start(self.folded)):
            # new session / new week: the old sequence ends with its partial candle
            e.T.append(e.t0), e.O.append(e.o), e.H.append(e.hi), e.L.append(e.lo), e.C.append(e.last), e.N.append(e.n)
            e.o = None
            if self.avg is not None:    # v260: new day = average of the finished one
                e.R = self.avg.points() or e.R
                self.avg = _Avg(self.avg.sec)
        if self.avg is not None:
            self.avg.add(t, int(round(cd[2] * scale)), int(round(cd[3] * scale)))
        o = int(round(cd[1] * scale))
        if e.o is None:
            e._start(o, t)
        e._candle(t, o, int(round(cd[2] * scale)), int(round(cd[3] * scale)), int(round(cd[4] * scale)), int(cd[5]))
        self.folded = t

    def _adjust_new(self):
        e = self.eng
        prev = self.adj[-1] if self.adj else None
        for i in range(self.total, len(e.T)):
            t = int(e.T[i]) // 1000 * 1000
            if prev is not None and t <= prev:
                t = prev + 1000
            self.adj.append(t)
            prev = t
        self.total = len(e.T)
        if len(self.adj) > self.KEEP:
            del self.adj[:len(self.adj) - self.KEEP]

    # -- per tick ------------------------------------------------------------
    def update(self, finished, forming):
        """``finished``: 1s tuples closed since the last call; ``forming``: the open 1s tuple (or None).

        Returns the Candle list to push: completed candles not pushed yet (plus the previous one) + the forming one."""
        from candle_aggregator import Candle
        if self.eng is None and not finished:
            return []
        for cd in finished:
            self._fold(cd)
        e = self.eng
        if e is None:
            return []
        if len(e.T) != self.total:
            self._adjust_new()
        st = e.state()
        if st is None:
            return []
        scale = 10 ** self.digits
        o, lo, hi, last, t0, n = st
        if forming is not None:      # preview only: stay inside the range until the second is final
            px = int(round(forming[4] * scale))
            hi2, lo2 = max(hi, px), min(lo, px)
            if hi2 - lo2 > e.R:
                if px > hi:
                    hi2 = lo2 + e.R
                    px = hi2
                else:
                    lo2 = hi2 - e.R
                    px = lo2
            hi, lo, last = hi2, lo2, px
        t_open = int(t0) // 1000 * 1000
        if self.adj and t_open <= self.adj[-1]:
            t_open = self.adj[-1] + 1000
        new = len(e.T) - self.pushed
        self.pushed = len(e.T)
        k = min(len(self.adj), max(2, new + 1))
        T, O, H, L, C, N = e.T, e.O, e.H, e.L, e.C, e.N
        base = len(T) - k
        out = [Candle(self.adj[len(self.adj) - k + i], O[base + i] / scale, H[base + i] / scale,
                      L[base + i] / scale, C[base + i] / scale, N[base + i]) for i in range(k)]
        out.append(Candle(t_open, o / scale, hi / scale, lo / scale, last / scale, n))
        return out
