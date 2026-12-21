# -*- coding: utf-8 -*-
"""v234: virtual timeframes - built on the fly, never stored in the database.

3m/10m/30m/2h/3h/6h/8h/12h/1w/1M have no table and no compressed blocks. Each one is
merged from an already-stored smaller timeframe (``VIRTUAL_BASE``) whenever it
is requested, so the database size and the write path are unchanged.
"""
import numpy as np

from candle_aggregator import Candle
import range_tf  # v248

MONTH_TF = 2592000  # id of the calendar-month timeframe (real length varies)
WEEK_TF = 604800

# virtual timeframe -> stored timeframe it is merged from (seconds)
VIRTUAL_BASE = {
    180: 60,          # 3m  <- 1m
    600: 300,         # 10m <- 5m
    1800: 900,        # 30m <- 15m
    7200: 3600,       # 2h  <- 1h
    10800: 3600,      # 3h  <- 1h
    21600: 3600,      # 6h  <- 1h
    28800: 14400,     # 8h  <- 4h
    43200: 14400,     # 12h <- 4h
    WEEK_TF: 86400,   # 1w  <- 1D
    MONTH_TF: 86400,  # 1M  <- 1D
}
# v248: Fixed Range candles (no duration; built from 1s by range_tf.py, never stored).
# v249: the size is the user's (any range id is virtual), so no fixed range id is listed here.
VIRTUAL_TIMEFRAMES = sorted(VIRTUAL_BASE)

# Epoch day 0 is a Thursday; a week must start on Monday (day 4).
_WEEK_OFFSET_MS = 4 * 86400000
_D64_MS = "datetime64[ms]"


def is_virtual(tf):
    return int(tf) in VIRTUAL_BASE or range_tf.is_range(tf)


def base_tf(tf):
    """Stored timeframe used to build ``tf`` (1 for any other unstored tf)."""
    return VIRTUAL_BASE.get(int(tf), 1)


def bstart_ms(tf, ms):
    """Start (ms) of the ``tf`` bucket containing ``ms``."""
    ms = int(ms)
    if tf >= range_tf.RANGE_TF_BASE:  # v248: range candles have whole-second times
        return (ms // 1000) * 1000
    if tf == MONTH_TF:
        return int(np.datetime64(ms, "ms").astype("datetime64[M]").astype(_D64_MS).astype(np.int64))
    if tf == WEEK_TF:
        return ((ms - _WEEK_OFFSET_MS) // 604800000) * 604800000 + _WEEK_OFFSET_MS
    bms = tf * 1000
    return (ms // bms) * bms


def bend_ms(tf, ms):
    """Start (ms) of the bucket right AFTER the one containing ``ms``."""
    s = bstart_ms(tf, ms)
    if tf >= range_tf.RANGE_TF_BASE:  # v248
        return s + 1000
    if tf == MONTH_TF:
        m = np.datetime64(s, "ms").astype("datetime64[M]") + 1
        return int(m.astype(_D64_MS).astype(np.int64))
    return s + tf * 1000


def bstart_arr(tf, arr):
    """Vectorised bstart_ms for an int64 numpy array."""
    if tf >= range_tf.RANGE_TF_BASE:  # v248
        return (arr // 1000) * 1000
    if tf == MONTH_TF:
        return arr.astype(_D64_MS).astype("datetime64[M]").astype(_D64_MS).astype(np.int64)
    if tf == WEEK_TF:
        return ((arr - _WEEK_OFFSET_MS) // 604800000) * 604800000 + _WEEK_OFFSET_MS
    bms = tf * 1000
    return (arr // bms) * bms


def merge(candles, tf):
    """Merge ascending ``candles`` (any smaller timeframe) into ``tf`` candles."""
    out = []
    cur_s = cur_e = None
    o = h = l = c = None
    n = 0
    for cd in candles:
        t = cd[0]
        if cur_e is None or t >= cur_e or t < cur_s:
            if cur_s is not None:
                out.append(Candle(cur_s, o, h, l, c, n))
            cur_s = bstart_ms(tf, t)
            cur_e = bend_ms(tf, t)
            o, h, l, c, n = cd[1], cd[2], cd[3], cd[4], cd[5]
        else:
            if cd[2] > h:
                h = cd[2]
            if cd[3] < l:
                l = cd[3]
            c = cd[4]
            n += cd[5]
    if cur_s is not None:
        out.append(Candle(cur_s, o, h, l, c, n))
    return out


class VirtualLiveState:
    """Current (still forming) virtual candles, kept in RAM for the live push.

    Folds the finished base candles of the open virtual bucket once, then
    combines them with the live base candle on every tick (O(#virtual tf)).
    """

    def __init__(self, tfs=None):
        self._tfs = sorted(t for t in (tfs if tfs is not None else VIRTUAL_BASE) if not range_tf.is_range(t))
        self._range = {}   # v248: range tf -> range_tf.RangeLive (only the ones a panel shows)
        self._wanted = None  # v235: None = every virtual tf; else only these (the ones a panel shows)
        self._gen = None
        self._st = {}

    def set_wanted(self, tfs):
        """v235: fold only the virtual timeframes a panel is showing (None = all)."""
        w = None if tfs is None else frozenset(int(t) for t in tfs if is_virtual(t))
        if w != self._wanted:
            old = self._wanted
            self._wanted = w
            keep = lambda s: None if s is None else frozenset(t for t in s if not range_tf.is_range(t))
            if keep(old) != keep(w):
                self._gen = None  # reseed with the new set on the next update
            # v249: a range tf nobody shows is freed now (state + buffers), not on the next tick; a Range-only change needs no reseed
            for gone in [t for t in self._range if w is None or t not in w]:
                del self._range[gone]

    def _read_done(self, conn, base, vstart, cur_base_start, live_cands):
        import candle_blocks as cb
        rows = {}
        if cur_base_start > vstart:
            for c in cb.read_range(conn, base, vstart, cur_base_start - 1):
                rows[c[0]] = c
        for c in live_cands:  # fresher than the 5s-old tables
            if vstart <= c[0] < cur_base_start:
                rows[c[0]] = Candle(*c)
        return [rows[k] for k in sorted(rows)]

    def _seed(self, conn, tf_state):
        self._st = {}
        cs = tf_state._candles or {}
        for vtf in self._tfs:
            if self._wanted is not None and vtf not in self._wanted:
                continue
            base = VIRTUAL_BASE[vtf]
            cur = cs.get(base)
            if not cur:
                continue
            cur_b = cur[-1][0]
            vstart = bstart_ms(vtf, cur_b)
            done = merge(self._read_done(conn, base, vstart, cur_b, cur), vtf)
            agg = None
            if done:
                d = done[0]
                agg = [d[0], d[1], d[2], d[3], d[4], d[5]]
            self._st[vtf] = {"vb": vstart, "agg": agg, "base_b": cur_b, "cur_vb": vstart, "prev": None}
        self._gen = tf_state.generation

    @staticmethod
    def _fold(st, vtf, pk):
        """v238: fold a finished base candle into its own virtual bucket (rolls ``prev`` when it starts a new one)."""
        vb = bstart_ms(vtf, pk[0])
        if vb != st["vb"]:
            a = st["agg"]
            if a is not None:
                st["prev"] = Candle(*a)
            st["vb"] = vb
            st["agg"] = None
        a = st["agg"]
        if a is None:
            st["agg"] = [vb, pk[1], pk[2], pk[3], pk[4], pk[5]]
        else:
            if pk[2] > a[2]:
                a[2] = pk[2]
            if pk[3] < a[3]:
                a[3] = pk[3]
            a[4] = pk[4]
            a[5] += pk[5]

    def _update_range(self, conn, tf_state, live_buffer):
        """v248: live candles of the shown range timeframes (never folded while hidden)."""
        out = {}
        want = [t for t in (self._wanted or ()) if range_tf.is_range(t)]
        for gone in [t for t in self._range if t not in want]:
            del self._range[gone]
        ones = (tf_state._candles or {}).get(1)
        if not want or not ones:
            return out
        import candle_blocks as cb
        forming = ones[-1]
        for rtf in want:
            st = self._range.get(rtf)
            if st is not None and (st.gen != tf_state.generation or st.folded is None or
                                   (len(ones) >= 3 and ones[0][0] > st.folded)):
                st = None   # 1s candles may have been missed: reseed
            if st is None:
                st = range_tf.RangeLive(rtf, lambda: cb.range_reader(conn))
                st.gen = tf_state.generation
                st.seed(live_buffer.snapshot_candles() if live_buffer is not None else [], forming[0])
                self._range[rtf] = st
                finished = []
            else:
                finished = [c for c in ones[:-1] if c[0] > st.folded]
            cands = st.update(finished, forming)
            if cands:
                out[rtf] = cands
        return out

    def update(self, conn, tf_state, live_buffer=None):
        """Return {vtf: [Candle, ...]} (previous + current) for the live push."""
        if not tf_state.ready:
            return {}
        rng = self._update_range(conn, tf_state, live_buffer)
        if self._gen != tf_state.generation:
            self._seed(conn, tf_state)
        cs = tf_state._candles
        for vtf, st in self._st.items():
            cur = cs.get(VIRTUAL_BASE[vtf])
            if cur and cur[-1][0] != st["base_b"] and cur[0][0] > st["base_b"]:
                self._gen = None  # more base candles opened than RAM keeps: reseed
                self._seed(conn, tf_state)
                break
        out = {}
        for vtf, st in self._st.items():
            cur = cs.get(VIRTUAL_BASE[vtf])
            if not cur:
                continue
            k = cur[-1]
            if k[0] != st["base_b"]:
                # new base candle(s) opened: the earlier ones are final now
                for pk in cur[:-1]:
                    if pk[0] >= st["base_b"]:
                        self._fold(st, vtf, pk)
                st["base_b"] = k[0]
                st["cur_vb"] = bstart_ms(vtf, k[0])  # v238: once per new base candle, not per tick
            vb = st["cur_vb"]
            if vb != st["vb"]:
                a = st["agg"]
                if a is not None:
                    st["prev"] = Candle(*a)
                st["vb"] = vb
                st["agg"] = None
            a = st["agg"]
            if a is None:
                cand = Candle(vb, k[1], k[2], k[3], k[4], k[5])
            else:
                cand = Candle(vb, a[1], max(a[2], k[2]), min(a[3], k[3]), k[4], a[5] + k[5])
            out[vtf] = [st["prev"], cand] if st["prev"] is not None else [cand]
        out.update(rng)
        return out
