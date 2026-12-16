# -*- coding: utf-8 -*-
"""v116: broker server-clock model and automatic detection.

MT5 stamps every bar/tick with the broker's wall clock written as if it were
UTC. Brokers build that clock in only a few ways, all captured by one rule

    broker_offset(utc) = ref_offset(ref, utc) + shift_min * 60

    ref "ny"  - New York with US DST  (UTC-5 / UTC-4)        "US rule": NY+7
    ref "eu"  - Europe with EU DST    (UTC+0 / UTC+1)        EET brokers: +2h
    ref "utc" - no DST                                       fixed-UTC brokers

so "NY+7" gives UTC+2 in winter and UTC+3 in summer, a European broker is
EU+2h, a fixed broker is UTC+N. DST dates are computed arithmetically (no
tz database needed; US rule valid since 2007, EU rule since 1996), so the
same rule is mirrored 1:1 in web/js/tz.js.

detect() measures the real weekly close (Fri 17:00 New York) and open (Sun
17:00 New York) of one forex symbol on several DST-sensitive weekends via
copy_rates_range and decides which rule the broker follows.
"""
import calendar
import datetime as _dt
import os
import sys
import time
from collections import Counter

H = 3600
TOL = 20 * 60               # a measurement "matches" a rule within 20 min
MAX_OBS = 14 * H            # plausible broker offsets: UTC-12 .. UTC+14
MIN_OBS = -12 * H
MIN_VALID = 8               # measurements needed before deciding anything
DECIDE_CONF = 0.85          # best rule must explain >= 85 % of measurements
DECIDE_MARGIN = 0.10        # ... and beat the runner-up by >= 10 % points (closes are tolerant, opens discriminate)
_REFS = ("ny", "eu", "utc")


# --------------------------------------------------------------------- DST
def _nth_sunday(year, month, n):
    """n >= 1: n-th Sunday of the month; n == -1: last Sunday."""
    if n > 0:
        first = _dt.date(year, month, 1)
        return first + _dt.timedelta(days=(6 - first.weekday()) % 7 + 7 * (n - 1))
    last = _dt.date(year, month, calendar.monthrange(year, month)[1])
    return last - _dt.timedelta(days=(last.weekday() + 1) % 7)


def _epoch(d, hour=0):
    return calendar.timegm((d.year, d.month, d.day, hour, 0, 0))


_bounds_cache = {}


def _bounds(ref, year):
    key = (ref, year)
    b = _bounds_cache.get(key)
    if b is None:
        if ref == "ny":     # 2nd Sun Mar 02:00 EST (07:00 UTC) -> 1st Sun Nov 02:00 EDT (06:00 UTC)
            b = (_epoch(_nth_sunday(year, 3, 2), 7), _epoch(_nth_sunday(year, 11, 1), 6))
        else:               # last Sun Mar 01:00 UTC -> last Sun Oct 01:00 UTC
            b = (_epoch(_nth_sunday(year, 3, -1), 1), _epoch(_nth_sunday(year, 10, -1), 1))
        _bounds_cache[key] = b
    return b


def ref_offset(ref, utc):
    """Seconds the reference zone is ahead of UTC at the UTC instant ``utc``."""
    if ref == "utc":
        return 0
    year = _dt.datetime.fromtimestamp(utc, _dt.timezone.utc).year
    start, end = _bounds(ref, year)
    dst = start <= utc < end
    if ref == "ny":
        return -4 * H if dst else -5 * H
    return H if dst else 0


# --------------------------------------------------------------------- rule
def make_rule(ref, shift_min):
    return {"ref": ref if ref in _REFS else "utc", "shift_min": int(round(float(shift_min)))}


def valid_rule(rule):
    return (isinstance(rule, dict) and rule.get("ref") in _REFS
            and isinstance(rule.get("shift_min"), (int, float)) and -24 * 60 <= rule["shift_min"] <= 24 * 60)


def rule_offset_at_utc(rule, utc):
    return ref_offset(rule["ref"], utc) + int(rule["shift_min"]) * 60


def rule_offset_at_broker(rule, broker_ts):
    """Offset for a time given on the broker clock itself (what bars carry)."""
    shift = int(rule["shift_min"]) * 60
    ref = rule["ref"]
    if ref == "utc":
        return shift
    std, dst = (-5 * H, -4 * H) if ref == "ny" else (0, H)
    for base in (std, dst):
        cand = base + shift
        if rule_offset_at_utc(rule, broker_ts - cand) == cand:
            return cand
    return std + shift


def _fmt_h(minutes):
    h = minutes / 60.0
    return f"{h:+g}"


def rule_label(rule):
    if not valid_rule(rule):
        return "Unknown"
    ref, sh = rule["ref"], rule["shift_min"]
    if ref == "ny":
        return f"US rule (NY{_fmt_h(sh)})"
    if ref == "eu":
        return f"Europe DST (UTC{_fmt_h(sh)} / UTC{_fmt_h(sh + 60)})"
    return f"Fixed UTC{_fmt_h(sh)}"


# ------------------------------------------------------------------ sampling
def _ny_wall_to_utc(d, hour=17, minute=0):   # v199: minute (news test uses 08:30)
    wall = _epoch(d, hour) + minute * 60
    for off in (-4 * H, -5 * H):
        if ref_offset("ny", wall - off) == off:
            return wall - off
    return wall + 5 * H


def sample_anchors(now_ts, max_years=3):
    """Sunday anchors (newest first) around the DST-sensitive weekends.

    Each anchor Sunday S yields up to four measurements: close of Fri S-2,
    open of Sun S, close of Fri S+5, open of Sun S+7.
    """
    today = _dt.datetime.fromtimestamp(now_ts, _dt.timezone.utc).date()
    out = []
    for y in range(today.year, today.year - max_years, -1):
        mar_us = _nth_sunday(y, 3, 2)
        specs = [
            ("US DST starts", mar_us),
            ("US-only window", mar_us + _dt.timedelta(days=7)),
            ("EU DST starts", _nth_sunday(y, 3, -1)),
            ("Summer", _nth_sunday(y, 6, 3)),
            ("Summer", _nth_sunday(y, 8, 3)),
            ("EU DST ends", _nth_sunday(y, 10, -1)),
            ("US DST ends", _nth_sunday(y, 11, 1)),
            ("Winter", _nth_sunday(y, 1, 3)),
            ("Winter", _nth_sunday(y, 2, 3)),
        ]
        for label, d in specs:
            if d + _dt.timedelta(days=9) <= today:
                out.append({"label": label, "date": d})
    out.sort(key=lambda a: a["date"], reverse=True)
    return out


def measurements_from_bars(bar_times, anchor_date):
    """Weekly close/open observations from H1 bar-open times of one anchor.

    ``obs`` = broker clock minus the true UTC instant of the event, seconds.
    """
    t = sorted(set(int(x) for x in bar_times))
    out = []
    fridays = (anchor_date - _dt.timedelta(days=2), anchor_date + _dt.timedelta(days=5))
    for i in range(len(t) - 1):
        if t[i + 1] - t[i] <= 30 * H:
            continue
        end = t[i] + H
        best = None
        for f in fridays:
            obs = end - _ny_wall_to_utc(f, 17)
            if best is None or abs(obs) < abs(best[0]):
                best = (obs, f)
        f = best[1]
        out.append({"kind": "close", "day": f, "utc": _ny_wall_to_utc(f, 17), "obs": best[0]})
        sun = f + _dt.timedelta(days=2)
        u_open = _ny_wall_to_utc(sun, 17)
        out.append({"kind": "open", "day": sun, "utc": u_open, "obs": t[i + 1] - u_open})
    return out


def _clean(m):
    """15-minute grid + plausibility; None for outliers (holidays, odd opens)."""
    obs = m["obs"]
    if not (MIN_OBS <= obs <= MAX_OBS):
        return None
    grid = int(round(obs / 900.0)) * 900
    if abs(obs - grid) > 600:
        return None
    c = dict(m)
    c["obs"] = grid
    return c


# ------------------------------------------------------------------ decision
def _match(rule, kind, obs, utc):
    """v116.1: many brokers publish a last stub tick exactly at the Friday close
    (e.g. 00:00 broker time), which makes the last H1 bar end one hour late.
    So a *close* may read the rule's offset or the rule's offset + 1 h."""
    d = obs - rule_offset_at_utc(rule, utc)
    return abs(d) <= TOL or (kind == "close" and abs(d - H) <= TOL)


def evaluate(measures):
    """Fit each reference zone to the measurements; returns ranked candidates."""
    cands = []
    opens = [m for m in measures if m["kind"] == "open"]
    base = opens if len(opens) >= 4 else measures     # opens are the cleaner signal
    for order, ref in enumerate(_REFS):
        shifts = [m["obs"] - ref_offset(ref, m["utc"]) for m in base]
        shift = Counter(shifts).most_common(1)[0][0] if shifts else 0
        rule = make_rule(ref, shift // 60)
        miss = sum(1 for m in measures if not _match(rule, m["kind"], m["obs"], m["utc"]))
        cands.append({"rule": rule, "mismatches": miss, "order": order})
    cands.sort(key=lambda c: (c["mismatches"], c["order"]))
    return cands


def decide(measures):
    n = len(measures)
    if n < MIN_VALID:
        return {"decided": False, "reason": "few", "n": n, "candidates": evaluate(measures) if n else []}
    cands = evaluate(measures)
    best, second = cands[0], cands[1]
    conf = 1.0 - best["mismatches"] / n
    margin = (second["mismatches"] - best["mismatches"]) / n
    decided = conf >= DECIDE_CONF and margin >= DECIDE_MARGIN
    reason = "ok" if decided else ("poor_fit" if conf < DECIDE_CONF else "ambiguous")
    return {"decided": decided, "reason": reason, "n": n, "confidence": round(conf, 3),
            "margin": round(margin, 3), "rule": best["rule"], "candidates": cands}


def _fetch_h1(mt5, symbol, t0, t1, tries=3):
    for k in range(tries):
        rates = mt5.copy_rates_range(symbol, mt5.TIMEFRAME_H1, int(t0), int(t1))
        if rates is not None and len(rates) > 24:
            return [int(x) for x in rates["time"]]
        if k + 1 < tries:      # v212: no sleep after the last try
            time.sleep(0.5)
    return None


def detect(mt5, symbol, now_ts=None, logger=None, progress=None, budget_sec=90.0):
    """Run inside the process that owns the MT5 connection. Returns a report
    dict (JSON-safe). Never raises."""
    now_ts = float(now_ts or time.time())
    report = {"ok": False, "decided": False, "symbol": symbol, "at": int(now_ts),
              "weeks": [], "message": ""}
    t_start = time.monotonic()

    def say(done, total, text):
        if progress:
            try:
                progress({"state": "running", "done": done, "total": total, "text": text})
            except Exception:
                pass

    try:
        if not symbol:
            report["message"] = "No symbol given."
            return report
        if mt5.symbol_info(symbol) is None:
            report["message"] = f"Symbol '{symbol}' was not found at this broker."
            return report
        mt5.symbol_select(symbol, True)

        anchors = sample_anchors(now_ts)
        total = min(len(anchors), 18)
        seen = set()
        measures, weeks, got, dry = [], [], 0, 0
        for idx, a in enumerate(anchors[:total]):
            if time.monotonic() - t_start > budget_sec:
                break
            say(idx, total, f"Sampling week of {a['date'].isoformat()} ({a['label']})")
            s0 = _epoch(a["date"])
            # v212: anchors go newest -> oldest; after 2 empty weeks older ones are empty too (1 try, no wait)
            times = _fetch_h1(mt5, symbol, s0 - 3 * 86400, s0 + 8 * 86400, 1 if dry >= 2 else 3)
            dry = 0 if times else dry + 1
            if not times:
                weeks.append({"date": a["date"].isoformat(), "label": a["label"], "items": [], "note": "no history"})
                continue
            got += 1
            items = []
            for m in measurements_from_bars(times, a["date"]):
                key = (m["kind"], m["utc"])
                if key in seen:
                    continue
                seen.add(key)
                c = _clean(m)
                items.append({"kind": m["kind"], "day": m["day"].isoformat(), "utc": m["utc"],
                              "obs_min": int(round(m["obs"] / 60.0)), "valid": c is not None})
                if c is not None:
                    measures.append(c)
            weeks.append({"date": a["date"].isoformat(), "label": a["label"], "items": items})

        dec = decide(measures)
        rule = dec.get("rule")
        for w in weeks:
            for it in w["items"]:
                if rule and it["valid"]:
                    it["pred_min"] = int(rule_offset_at_utc(rule, it["utc"]) // 60)
                    it["ok"] = _match(rule, it["kind"], it["obs_min"] * 60, it["utc"])
                it.pop("utc", None)
        report.update({
            "ok": True, "weeks": weeks, "n_valid": dec["n"], "weeks_with_data": got,
            "decided": bool(dec["decided"]), "reason": dec["reason"],
            "confidence": dec.get("confidence"), "margin": dec.get("margin"),
            "candidates": [{"label": rule_label(c["rule"]), "rule": c["rule"], "mismatches": c["mismatches"]}
                           for c in dec.get("candidates", [])],
        })
        if dec["decided"]:
            report["rule"] = rule
            report["label"] = rule_label(rule)
            report["message"] = f"Detected: {rule_label(rule)} ({int(dec['confidence'] * 100)}% of {dec['n']} measurements agree)."
        elif dec["reason"] == "few":
            report["message"] = ("Not enough history for this symbol (" + str(dec["n"]) +
                                 " usable measurements). Try a major pair such as EURUSD, or choose the rule manually.")
        elif dec["reason"] == "poor_fit":
            report["message"] = ("The weekly open/close times of this symbol do not follow a known broker clock. "
                                 "Try a major forex pair (e.g. EURUSD), or choose the rule manually.")
        else:
            report["message"] = ("Result is ambiguous - the sampled history does not cover both DST seasons well. "
                                 "Try another forex symbol, or choose the rule manually.")
    except Exception as e:  # never break the sync loop
        report["ok"] = False
        report["message"] = f"Detection failed: {e}"
        if logger:
            logger.warning(f"tz detect failed: {e}")
    return report


# ------------------------------------------------------- v199: news-spike test
# US releases (CPI, PPI, Jobless Claims, Retail Sales, GDP, NFP ...) come out at
# 08:30 New York almost every working day. That instant is known exactly for any
# date (_ny_wall_to_utc), so no news feed is needed: for each candidate broker
# offset we look at which M1 bar would hold 08:30 NY and how big that bar is
# compared with the normal bars around it. The offset with the clear spike wins.
NEWS_OFFSETS = tuple(range(-2, 7))   # tested UTC+N hypotheses (hours)
NEWS_MIN_DAYS = 8                    # decisive days needed before deciding
NEWS_CAP = 20.0                      # one huge day must not decide alone
NEWS_HIT = 4.0                       # "spike day" = bar range >= 4x normal
NEWS_VOTE = 3.0                      # a "win" needs a bar >= 3x normal ...
NEWS_MIN_WINS = 3                    # ... on at least 3 days, and >= 2x the runner-up's wins
TICK_OFFSETS = (1, 2, 3, 4)          # offsets checked when M1 is rebuilt from ticks (decisive days)
CONTROL_OFFSETS = (2, 3)             # v200: ... and on winter/summer control days


def _news_days(today):
    """Newest-first list of (date, situation) for the news test.

    "split" = US DST on, EU DST off (March gap, late Oct - early Nov gap): the
    only days where the US rule (UTC+3) and the EU rule (UTC+2) differ - these
    decide. "winter"/"summer" days (both off / both on) are shown as controls.
    Only Tue-Fri (Monday has almost no 08:30 releases); the last 4 split windows
    (~2 years) plus one control week per season per year.
    """
    wins = []
    for y in range(today.year, today.year - 3, -1):
        for a, b in ((_dt.date(y, 10, 20), _dt.date(y, 11, 12)), (_dt.date(y, 3, 1), _dt.date(y, 3, 31))):
            days, d = [], a
            while d <= b:
                if d.weekday() in (1, 2, 3, 4) and d < today:
                    u = _ny_wall_to_utc(d, 8, 30)
                    if ref_offset("ny", u) == -4 * H and ref_offset("eu", u) == 0:
                        days.append((d, "split"))
                d += _dt.timedelta(days=1)
            if days:
                wins.append(days)
    wins.sort(key=lambda w: w[0][0], reverse=True)
    out = [x for w in wins[:4] for x in w]
    # v200 control days (winter = January, summer = July, last 2 years): the news-rich
    # days only - Wed-Fri of days 1-14 (NFP, CPI, PPI, claims) and Thursdays of days 15-28.
    for y in range(today.year, today.year - 2, -1):
        for m, sit in ((1, "winter"), (7, "summer")):
            for dn in range(1, 29):
                d = _dt.date(y, m, dn)
                if d < today and ((dn <= 14 and d.weekday() in (2, 3, 4)) or d.weekday() == 3):
                    out.append((d, sit))
    out.sort(key=lambda x: x[0], reverse=True)
    return out


def news_ratio(bars, event_b, tf_sec, point, span_min=150):
    """Range of the bar opening at ``event_b`` (broker clock) / median range of
    the bars within +-150 min (the +-3 bars around the event excluded). None if
    the day has too little data. A missing event bar = no ticks = ratio 0."""
    base = []
    lo, hi = event_b - span_min * 60, event_b + span_min * 60
    guard = 3 * tf_sec
    get = bars.get
    for t in range(lo, hi + 1, tf_sec):     # v212: look up the ~300 bars of the window, not the whole chunk
        if abs(t - event_b) > guard:
            r = get(t)
            if r is not None:
                base.append(r)
    if len(base) < (span_min * 60 // tf_sec) // 4:
        return None
    base.sort()
    med = max(base[len(base) // 2], point)
    return bars.get(event_b, 0.0) / med


def _score_days(days):
    """Per-offset stats on ``days``; a WIN = the offset with the biggest spike of
    that day (>= NEWS_VOTE x normal, no tie). Sorted best first."""
    stats = {h: {"offset": h, "n": 0, "sum": 0.0, "hits": 0, "wins": 0} for h in NEWS_OFFSETS}
    for r in days:
        vals = {h: v for h, v in r["ratios"].items() if v is not None}
        for h, v in vals.items():
            st = stats[h]
            st["n"] += 1
            st["sum"] += min(v, NEWS_CAP)
            st["hits"] += v >= NEWS_HIT
        if vals:
            top = max(vals.values())
            w = [h for h, v in vals.items() if v == top]
            if top >= NEWS_VOTE and len(w) == 1:
                stats[w[0]]["wins"] += 1
    out = []
    for st in stats.values():
        st["mean"] = st.pop("sum") / st["n"] if st["n"] else 0.0
        out.append(st)
    out.sort(key=lambda x: (-x["wins"], -x["mean"]))
    return out


def _clear_winner(out, min_wins):
    b, s2 = out[0], out[1]
    if b["wins"] < min_wins:
        return "flat", None
    if b["wins"] < 2 * s2["wins"] or b["mean"] <= s2["mean"]:
        return "ambiguous", None
    return "ok", b["offset"]


def _control_winner(days):
    """Season check between the two usual offsets (+2 / +3): per day the bigger one
    wins if it is >= 2x normal and >= 1.5x the other. Needs >= 3 wins and 2x the other's."""
    w = {2: 0, 3: 0}
    for r in days:
        a, b = r["ratios"].get(2), r["ratios"].get(3)
        if a is None or b is None:
            continue
        if a >= 2.0 and a >= 1.5 * b:
            w[2] += 1
        elif b >= 2.0 and b >= 1.5 * a:
            w[3] += 1
    hi, lo = (2, 3) if w[2] >= w[3] else (3, 2)
    return hi if w[hi] >= 3 and w[hi] >= 2 * w[lo] else None


def evaluate_news(rows):
    """Decides on the "split" days (see _news_days). v200: also reads the winter and
    summer control days (offset with a clear win, else None) for the final verdict."""
    split = [r for r in rows if r["sit"] == "split"]
    out = _score_days(split)
    res = {"stats": out, "n_days": len(split), "decided": False, "reason": "few",
           "winter": None, "summer": None}
    for sit in ("winter", "summer"):
        res[sit] = _control_winner([r for r in rows if r["sit"] == sit])
    if len(split) < NEWS_MIN_DAYS:
        return res
    reason, off = _clear_winner(out, NEWS_MIN_WINS)
    res["reason"] = reason
    if off is not None:
        res.update({"decided": True, "offset": off})
    return res


def _news_meaning(offset, winter=None, summer=None):
    """Final reading. offset = winner in the US-DST-only weeks; winter/summer = control winners."""
    ctl = ""
    if winter is not None or summer is not None:
        ctl = " Control days: winter %s, summer %s." % (
            "UTC%+d" % winter if winter is not None else "unclear", "UTC%+d" % summer if summer is not None else "unclear")
    if offset == 3:
        if winter == 3 and summer in (None, 3):
            return "UTC+3 in every season = fixed UTC+3." + ctl
        return "UTC+3 in the US-DST-only weeks = US rule (NY+7)." + ctl
    if offset == 2:
        if summer == 3:
            return "UTC+2 in the US-DST-only weeks and UTC+3 in summer = Europe rule (EET)." + ctl
        if summer == 2:
            return "UTC+2 in every season = fixed UTC+2." + ctl
        return "UTC+2 in the US-DST-only weeks = Europe rule (EET) or fixed UTC+2 (summer control days unclear; the weekly open/close test tells these two apart)." + ctl
    return "UTC%+d in the US-DST-only weeks: not the usual US (+3) or Europe (+2) pattern." % offset + ctl


def _fetch_bars(mt5, symbol, tf, t0, t1, tries=3):
    for k in range(tries):
        rates = mt5.copy_rates_range(symbol, tf, int(t0), int(t1))
        if rates is not None and len(rates) > 0:
            # v212: one vectorised pass instead of a Python loop per bar
            return dict(zip(rates["time"].tolist(), (rates["high"] - rates["low"]).tolist()))
        if k + 1 < tries:      # v212: no sleep after the last try
            time.sleep(0.7)
    return {}


def _tick_minute_ranges(mt5, symbol, t0, t1):
    """M1 high-low (bid) per minute built from raw ticks of [t0, t1) (broker clock
    seconds). {} when MT5 has no ticks. v199: used where MT5 has no M1 history."""
    import numpy as np
    f = _dt.datetime.fromtimestamp(t0, _dt.timezone.utc)
    t = _dt.datetime.fromtimestamp(t1, _dt.timezone.utc)
    ticks = None
    for k in range(2):
        try:
            ticks = mt5.copy_ticks_range(symbol, f, t, mt5.COPY_TICKS_ALL)
        except Exception:
            ticks = None
        if ticks is not None and len(ticks) > 0:
            break
        if k == 0:             # v212: no sleep after the last try
            time.sleep(0.5)
    if ticks is None or len(ticks) < 50:
        return {}
    msc = np.asarray(ticks["time_msc"], dtype=np.int64)
    bid = np.asarray(ticks["bid"], dtype=np.float64)
    ok = bid > 0
    msc, bid = msc[ok], bid[ok]
    if len(bid) < 50:
        return {}
    mins = msc // 60000
    cut = np.flatnonzero(np.diff(mins)) + 1
    starts = np.concatenate(([0], cut))
    hi, lo = np.maximum.reduceat(bid, starts), np.minimum.reduceat(bid, starts)
    return {int(m) * 60: float(h - l) for m, h, l in zip(mins[starts], hi, lo)}


def detect_news(mt5, symbol, now_ts=None, logger=None, progress=None, budget_sec=200.0):
    """v199: news-spike test of the broker clock (see block comment above).
    Runs in the MT5 process. Returns a JSON-safe report dict. Never raises."""
    now_ts = float(now_ts or time.time())
    report = {"ok": False, "decided": False, "symbol": symbol, "at": int(now_ts), "days": [], "message": ""}
    t_start = time.monotonic()

    def say(done, total, text):
        if progress:
            try:
                progress({"state": "running", "done": done, "total": total, "text": text})
            except Exception:
                pass

    try:
        if not symbol:
            report["message"] = "No symbol given."
            return report
        info = mt5.symbol_info(symbol)
        if info is None:
            report["message"] = f"Symbol '{symbol}' was not found at this broker."
            return report
        mt5.symbol_select(symbol, True)
        point = float(getattr(info, "point", 0) or 0) or 1e-5
        today = _dt.datetime.fromtimestamp(now_ts, _dt.timezone.utc).date()
        days = _news_days(today)
        # group consecutive days into one request per chunk (few calls, tiny data)
        chunks, cur = [], []
        for d, sit in sorted(days):
            if cur and (d - cur[-1][0]).days > 4:
                chunks.append(cur)
                cur = []
            cur.append((d, sit))
        if cur:
            chunks.append(cur)
        chunks.reverse()
        rows, tfs, got, diag = [], set(), 0, []
        miss = {60: 0, 300: 0}      # v212: chunks (newest first) in a row where a timeframe had no bars at all
        for idx, ch in enumerate(chunks):
            if time.monotonic() - t_start > budget_sec:
                break
            say(idx, len(chunks), "Reading M1 bars around %s" % ch[0][0].isoformat())
            t0, t1 = _epoch(ch[0][0]) - 86400, _epoch(ch[-1][0]) + 2 * 86400
            # v199: per chunk try M1 and M5 (a partial M1 answer must not block the M5 fallback).
            # v212: per day the M1 row wins, M5 only fills the days M1 lacks.
            best = {}
            note = []
            for tf, sec in ((mt5.TIMEFRAME_M1, 60), (mt5.TIMEFRAME_M5, 300)):
                name = "M1" if sec == 60 else "M5"
                if miss[sec] >= 2:   # v212: older than the history this timeframe keeps - skip the futile reads
                    note.append("%s skipped (no older history)" % name)
                    continue
                bars = _fetch_bars(mt5, symbol, tf, t0, t1, 2 if sec == 60 else 3)
                miss[sec] = 0 if bars else miss[sec] + 1
                crow = []
                for d, sit in ch:
                    u = _ny_wall_to_utc(d, 8, 30)
                    ratios = {}
                    for h in NEWS_OFFSETS:
                        eb = u + h * H
                        eb -= eb % sec
                        ratios[h] = news_ratio(bars, eb, sec, point)
                    if any(v is not None for v in ratios.values()):
                        crow.append({"day": d.isoformat(), "sit": sit, "tf": name, "ratios": ratios})
                note.append("%s %d bars/%d days" % (name, len(bars), len(crow)))
                for r in crow:
                    best.setdefault(r["day"], r)
                if len(crow) >= len(ch):
                    break
            diag.append("%s..%s: %s" % (ch[-1][0].isoformat(), ch[0][0].isoformat(), ", ".join(note)))
            if best:
                got += 1
                tfs.update(r["tf"] for r in best.values())
                rows.extend(best.values())
        # v199/v200: days without M1 -> rebuild M1 from raw ticks (short window around 08:30 NY).
        # Decisive days first (offsets +1..+4), then control days (offsets +2/+3 only), newest first.
        have = {r["day"]: i for i, r in enumerate(rows)}
        todo = [(d, sit) for d, sit in days if not (d.isoformat() in have and rows[have[d.isoformat()]]["tf"] == "M1")]
        todo.sort(key=lambda x: (x[1] != "split", -x[0].toordinal()))
        tick_ok = tick_try = tick_skip = 0
        span = 45
        tstate = {}     # v212: end-of-tick-history detector (same as the price test's)
        for i, (d, sit) in enumerate(todo):
            if time.monotonic() - t_start > budget_sec:
                diag.append("ticks: time budget reached after %d of %d days" % (i, len(todo)))
                break
            dead = _price_dead(tstate)
            if dead is not None and d < dead:
                tick_skip += 1
                continue
            say(i, len(todo), "Building M1 from ticks for %s" % d.isoformat())
            offs = TICK_OFFSETS if sit == "split" else CONTROL_OFFSETS
            u = _ny_wall_to_utc(d, 8, 30)
            tick_try += 1
            bars = _tick_minute_ranges(mt5, symbol, u + (min(offs) * H) - (span + 3) * 60,
                                       u + (max(offs) * H) + (span + 3) * 60)
            if not bars:
                tstate.setdefault("empty", set()).add(d)
                continue
            tstate["ok_old"] = min(d, tstate.get("ok_old", d))
            ratios = {h: None for h in NEWS_OFFSETS}
            for h in offs:
                ratios[h] = news_ratio(bars, (u + h * H) // 60 * 60, 60, point, span)
            if all(v is None for v in ratios.values()):
                continue
            tick_ok += 1
            row = {"day": d.isoformat(), "sit": sit, "tf": "T1", "ratios": ratios}
            if d.isoformat() in have:
                rows[have[d.isoformat()]] = row
            else:
                rows.append(row)
        if tick_skip:
            diag.append("ticks: %d older days skipped (the broker keeps no tick history that far back)" % tick_skip)
        if tick_try:
            diag.append("ticks (M1 rebuilt): %d of %d days usable" % (tick_ok, tick_try))
            if tick_ok:
                tfs.add("T1")
        ev = evaluate_news(rows)
        rows.sort(key=lambda r: r["day"], reverse=True)
        report.update({
            "ok": True, "tf": "+".join(sorted(tfs)) or None, "chunks_with_data": got, "diag": diag,
            "decided": bool(ev["decided"]), "reason": ev["reason"], "n_days": ev["n_days"],
            "stats": ev["stats"],
            "days": [{"day": r["day"], "sit": r["sit"], "tf": r["tf"],
                      "ratios": {str(h): (None if v is None else round(v, 2)) for h, v in r["ratios"].items()}}
                     for r in rows],
        })
        if ev["decided"]:
            report["offset"] = ev["offset"]
            report["winter"], report["summer"] = ev["winter"], ev["summer"]
            report["meaning"] = _news_meaning(ev["offset"], ev["winter"], ev["summer"])
            report["message"] = "News test: spike found at UTC%+d (largest spike on %d days, avg %.1fx normal bar). %s" % (
                ev["offset"], ev["stats"][0]["wins"], ev["stats"][0]["mean"], report["meaning"])
        elif ev["reason"] == "few":
            report["message"] = ("News test: only %d usable US-DST-only days (need %d). This broker's M1/M5 history "
                                 "is too short; try a major pair such as EURUSD. Details are in Export for AI." % (ev["n_days"], NEWS_MIN_DAYS))
        elif ev["reason"] == "flat":
            report["message"] = "News test: undetermined - no offset shows a clear spike at 08:30 New York on enough days. Nothing is guessed."
        else:
            report["message"] = "News test: undetermined - two offsets look too similar (wins too close). Nothing is guessed."
    except Exception as e:
        report["ok"] = False
        report["message"] = f"News test failed: {e}"
        if logger:
            logger.warning(f"tz news test failed: {e}")
    return report


# ------------------------------------------------------------ v198: AI report
def _fmt_off(minutes):
    m = abs(int(minutes))
    return "UTC" + ("+" if minutes >= 0 else "-") + str(m // 60) + (":%02d" % (m % 60) if m % 60 else "")


_AI_PROMPT = """\
==================== TASK DESCRIPTION ====================

BACKGROUND
A forex trading server stamps every price bar with its own "server clock". That clock is not real UTC: it is shifted from UTC by some number of hours, and many servers change that shift twice a year (daylight saving time, DST) following the calendar of one specific region. I need to know exactly which rule this server's clock follows.

HOW THE DATA ABOVE WAS MEASURED
- The forex market closes every Friday at 17:00 New York time and reopens every Sunday at 17:00 New York time. The real UTC instant of both events is known exactly (22:00 UTC in US winter time, 21:00 UTC in US summer time).
- "Friday close" row: measured offset = end of the last hourly bar of the week (server clock; bar open time + 1 hour) minus the real UTC instant of Friday 17:00 New York.
- "Sunday open" row: measured offset = open time of the first hourly bar after the weekend (server clock) minus the real UTC instant of Sunday 17:00 New York.
- If the server clock were exactly UTC+N at that moment, the measured offset would equal +N hours. Values are rounded to 15 minutes. Implausible readings were already marked "excluded" and must not be used.
- The US DST / EU DST columns say whether daylight saving time was in force in that region at that real instant.
  US DST: from the 2nd Sunday of March (02:00 local, 07:00 UTC) to the 1st Sunday of November (02:00 local, 06:00 UTC).
  EU DST: from the last Sunday of March (01:00 UTC) to the last Sunday of October (01:00 UTC).
- The weeks were chosen around the weekends where DST changes, including the weeks in March and from late October to early November when US DST and EU DST are NOT in sync. Those weeks are what separates the candidate rules.

CAVEATS
- Readings are not perfect. A server may publish a last tick exactly at the Friday close, which can make the last hourly bar end up to 1 hour later than the real close. A server may also close or reopen earlier or later than the nominal time in some weeks, by its own schedule.
- Do not assume that Friday-close readings or Sunday-open readings are more trustworthy a priori. Judge by consistency. If the two kinds of readings disagree, say so openly and consider which kind of quirk could explain it, instead of silently discarding one kind.

CANDIDATE RULES
1. US rule: server clock = New York time + N hours, so the offset changes when US DST changes (typical N = 7: UTC+2 in US winter, UTC+3 in US summer).
2. EU rule: server clock = European time with EU DST + N hours, so the offset changes when EU DST changes (typical N = 2: UTC+2 in winter, UTC+3 in summer).
3. Fixed offset: constant UTC+N all year, no DST.
4. Anything else that fits the numbers better (a different calendar, or closes and opens following different rules). Describe it precisely if you choose this.

WHAT I NEED FROM YOU
Work only from the numbers above, do not guess from the name of any company.
1. Which rule does the server clock follow? Give N (or the winter and summer offsets) and say on which dates or events the offset switches in spring and in autumn.
2. For each candidate rule, count how many valid rows are consistent and how many are not (allow about 20 minutes of tolerance), and list the inconsistent rows.
3. Point out which situations in the summary table separate the candidate rules.
4. For the rows that do not fit your chosen rule, give the most plausible explanation, and say whether it is a clock-rule effect or a schedule/measurement quirk.
5. State your confidence (high / medium / low) and what extra information would remove any remaining doubt.
Start the answer with a one-line verdict, then give the reasoning concisely.
"""


def build_ai_report(rep):
    """v198: plain text for an AI assistant: measured rows + a self-contained task prompt."""
    rep = rep if isinstance(rep, dict) else {}
    rows, years = [], set()
    for w in (rep.get("weeks") or []):
        for it in ((w or {}).get("items") or []):
            try:
                d = _dt.date.fromisoformat(str(it["day"]))
                obs = int(it["obs_min"])
            except Exception:
                continue
            utc = _ny_wall_to_utc(d, 17)
            rows.append((d, "close" if it.get("kind") == "close" else "open",
                         ref_offset("ny", utc) == -4 * H, ref_offset("eu", utc) == H, obs, bool(it.get("valid"))))
            years.add(d.year)
    rows.sort(key=lambda r: (r[0], r[1]))
    yn = lambda b: "on" if b else "off"
    ev = lambda k: "Friday close" if k == "close" else "Sunday open"
    try:
        when = _dt.datetime.fromtimestamp(float(rep.get("at")), _dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    except Exception:
        when = "-"
    out = ["BROKER SERVER CLOCK - MEASUREMENTS",
           "(Measurements first; the task description for the AI assistant is at the end of this file. Read both.)", "",
           "Instrument used: " + str(rep.get("symbol") or "-")[:40],
           "Measured at: " + when,
           "Rows: %d (valid %d, excluded %d)" % (len(rows), sum(1 for r in rows if r[5]), sum(1 for r in rows if not r[5])), "",
           "DST calendar of the years covered (local switch moments):"]
    for y in sorted(years):
        out.append("  %d  US DST %s -> %s   |   EU DST %s -> %s" % (
            y, _nth_sunday(y, 3, 2), _nth_sunday(y, 11, 1), _nth_sunday(y, 3, -1), _nth_sunday(y, 10, -1)))
    out += ["", "ALL MEASUREMENTS (oldest first)",
            "%-11s %-13s %-7s %-7s %s" % ("Date", "Event", "US DST", "EU DST", "Measured server offset"), "-" * 62]
    for d, k, us, eu, obs, ok in rows:
        out.append("%-11s %-13s %-7s %-7s %s%s" % (d.isoformat(), ev(k), yn(us), yn(eu), _fmt_off(obs), "" if ok else "   (excluded)"))
    groups = {}
    for d, k, us, eu, obs, ok in rows:
        if ok:
            groups.setdefault((k, us, eu), Counter())[obs] += 1
    out += ["", "SUMMARY BY SITUATION (valid rows only)",
            "%-13s %-7s %-7s %s" % ("Event", "US DST", "EU DST", "Measured offsets (count)"), "-" * 62]
    for (k, us, eu), c in sorted(groups.items(), key=lambda x: (x[0][0] != "open", not x[0][1], not x[0][2])):
        out.append("%-13s %-7s %-7s %s" % (ev(k), yn(us), yn(eu), ", ".join("%s x%d" % (_fmt_off(o), n) for o, n in sorted(c.items()))))
    return "\n".join(out) + "\n\n" + _AI_PROMPT


# --------------------------------------------------- v199: news test AI report
_NEWS_PROMPT = """\
==================== TASK DESCRIPTION ====================

BACKGROUND
A forex trading server stamps every price bar with its own "server clock". That clock is not real UTC: it is shifted from UTC by some number of hours, and many servers change that shift twice a year (daylight saving time, DST). I need to know which rule this server's clock follows. This is a SECOND, independent test; it does not use the weekly market close/open at all.

HOW THE DATA ABOVE WAS MEASURED
- Most important US economic releases (CPI, PPI, Jobless Claims, Retail Sales, GDP, Non-Farm Payrolls ...) are published at exactly 08:30 New York time. That moment is known exactly in real UTC for any date (12:30 UTC in US summer time, 13:30 UTC in US winter time). The news themselves were NOT looked up; only the fixed time was used.
- Bars (column TF): M1 where the terminal holds M1 history (about the last months); T1 = one-minute bars rebuilt from raw bid ticks (only offsets UTC+1..+4 were checked on US-DST-only rows and only UTC+2/+3 on control rows, others show "-"); M5 = 5-minute bars (fallback when ticks were unavailable). M5 bars dilute the spike, so ratios on M5 rows are small and weak evidence.
- For every sampled day and for each hypothesis "the server clock is UTC+N at that moment" (N = -2 ... +6), the test takes the one-minute bar (M1; M5 if M1 was not available) that would contain 08:30 New York if the hypothesis were true, and divides its high-low range by the median range of the normal bars within +-150 minutes of it (the bars right around the event are excluded from the median; +-45 minutes on T1 rows). That ratio is the "spike". A ratio of 1 means a normal bar, a value of 4 or more is a clear spike. Ratios are capped at 20 when averaged so that one huge day cannot decide alone. A missing bar counts as ratio 0.
- If the server clock really is UTC+N on that day, the hypothesis N should show spikes on days with news and about 1 otherwise, and all other hypotheses should stay near 1.
- Only Tuesday-Friday were sampled on the US-DST-only days and Wednesday-Friday (first two weeks of the month) plus Thursdays on control days (Mondays have almost no 08:30 releases). Holidays and days without 08:30 news are included and simply look flat.
- Day types:
  "US-DST only"  = US daylight saving time is on, EU is off (the gap weeks in March and from late October to early November). These are the DECISIVE days: a US-rule server (NY+7) is UTC+3 then, a Europe-rule server (EET) or a fixed UTC+2 server is UTC+2.
  "both off" (winter) and "both on" (summer) = control days. There the US rule and the EU rule give the same offset, so these days separate DST rules from fixed offsets: a Europe-rule or US-rule server shows UTC+2 in winter and UTC+3 in summer, a fixed server the same offset in both seasons.

CAVEATS
- A day without a news release at 08:30, or an exceptional day, can show no spike for any hypothesis. Judge by the averages over many days, not by single rows.
- Other releases can sit close to a wrong hypothesis (for example an ECB press conference at 14:30 Frankfurt time on some Thursdays), which can raise a wrong offset a little on single days.
- Some servers publish thin M1 history; rows with too little data around the event were left out.

WHAT I NEED FROM YOU
Work only from the numbers above, do not guess from the name of any company.
1. Which offset shows the spike on the US-DST-only days (look at "Wins": days on which that offset had the biggest spike, at least 3x normal)? Which rule does that point to (US rule NY+7, Europe EET, fixed UTC+N, or something else)?
2. Is the winner clear (clearly larger average and more spike days than every other offset), and is it consistent across the March and the October/November windows and across years? List days that disagree.
3. Do the winter and summer control days (look at "Wins" and the "Direct UTC+2 vs UTC+3" line there) agree with that rule? The control days are the news-rich days of January (winter) and July (summer). A typical US-rule or Europe-rule server shows UTC+2 in winter (both off) and UTC+3 in summer (both on); a fixed-offset server shows the same offset in every season. State what you expect and what you see.
4. If the test is undetermined, say why (too few days, no spikes, two offsets too close) and what extra data would settle it.
5. State your confidence (high / medium / low). If I also give you the weekly open/close measurement report, say whether the two tests agree.
Start the answer with a one-line verdict, then give the reasoning concisely.
"""

_SIT_NAME = {"split": "US-DST only", "winter": "both off", "summer": "both on"}


def build_news_ai_report(rep):
    """v199: plain text for an AI assistant: news-test numbers + a self-contained task prompt."""
    rep = rep if isinstance(rep, dict) else {}
    days = [d for d in (rep.get("days") or []) if isinstance(d, dict) and d.get("ratios")]
    offs = list(NEWS_OFFSETS)
    try:
        when = _dt.datetime.fromtimestamp(float(rep.get("at")), _dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    except Exception:
        when = "-"
    col = lambda h: "UTC%+d" % h
    out = ["BROKER SERVER CLOCK - NEWS SPIKE TEST (08:30 New York)",
           "(Measurements first; the task description for the AI assistant is at the end of this file. Read both.)", "",
           "Instrument used: " + str(rep.get("symbol") or "-")[:40],
           "Bar timeframe(s): " + str(rep.get("tf") or "-"),
           "Measured at: " + when,
           "Days: %d (US-DST only %d)" % (len(days), sum(1 for d in days if d.get("sit") == "split"))]
    if rep.get("diag"):
        out += ["Data read per period (bars found / usable days):"] + ["  " + str(x) for x in rep["diag"]]
    out += ["",
           "SPIKE RATIO PER DAY (08:30 NY bar range / normal bar range; columns = tested server offset; - = no data)",
           "%-11s %-4s %-12s %-6s " % ("Date", "TF", "Day type", "NY DST") + " ".join("%7s" % col(h) for h in offs), "-" * (37 + 8 * len(offs))]
    for d in sorted(days, key=lambda x: x["day"]):
        try:
            dd = _dt.date.fromisoformat(d["day"])
            nyd = "on" if ref_offset("ny", _ny_wall_to_utc(dd, 8, 30)) == -4 * H else "off"
        except Exception:
            nyd = "-"
        cells = []
        for h in offs:
            v = (d["ratios"] or {}).get(str(h))
            cells.append("%7s" % ("-" if v is None else ("%.1f" % v)))
        out.append("%-11s %-4s %-12s %-6s %s" % (d["day"], d.get("tf") or "-", _SIT_NAME.get(d.get("sit"), "-"), nyd, " ".join(cells)))
    out += ["", "SUMMARY BY DAY TYPE (average ratio capped at %d | days with ratio >= %d | wins = days this offset had the biggest spike, at least %dx | days used)" % (NEWS_CAP, NEWS_HIT, NEWS_VOTE)]
    for sit in ("split", "winter", "summer"):
        sub = [d for d in days if d.get("sit") == sit]
        if not sub:
            continue
        out += ["", "%s (%d days)" % (_SIT_NAME[sit], len(sub)),
                "%-8s %-10s %-8s %-6s %s" % ("Offset", "Average", "Spikes", "Wins", "Days"), "-" * 44]
        for h in offs:
            v = [min(float(x["ratios"][str(h)]), NEWS_CAP) for x in sub if (x["ratios"] or {}).get(str(h)) is not None]
            if v:
                wins = 0
                for x in sub:
                    vv = {k: y for k, y in (x["ratios"] or {}).items() if y is not None}
                    if vv:
                        top = max(vv.values())
                        if top >= NEWS_VOTE and [k for k, y in vv.items() if y == top] == [str(h)]:
                            wins += 1
                out.append("%-8s %-10.2f %-8d %-6d %d" % (col(h), sum(v) / len(v), sum(1 for x in v if x >= NEWS_HIT), wins, len(v)))
        if sit != "split":
            w2 = w3 = 0
            for x in sub:
                a, c = (x["ratios"] or {}).get("2"), (x["ratios"] or {}).get("3")
                if a is None or c is None:
                    continue
                if a >= 2.0 and a >= 1.5 * c:
                    w2 += 1
                elif c >= 2.0 and c >= 1.5 * a:
                    w3 += 1
            out.append("Direct UTC+2 vs UTC+3 (per day the bigger one counts if >= 2x normal and >= 1.5x the other): UTC+2 on %d days, UTC+3 on %d days" % (w2, w3))
    out += ["", "Automatic verdict of the program (decided on the US-DST-only days): " +
            (("UTC%+d. %s" % (rep["offset"], rep.get("meaning", ""))) if rep.get("decided") else "undetermined (" + str(rep.get("reason")) + ")")]
    return "\n".join(out) + "\n\n" + _NEWS_PROMPT


# ------------------------------------------------------ v201: price-match test
# Third, independent test. A reference broker with a known clock (US rule, NY+7;
# gold, one-minute closes of 07:00-18:00 UTC on sample days in Jan, Mar, Jul and
# late Oct - mid Nov, converted to REAL UTC; ref_xauusd_us.csv.gz) is compared
# with the same days of the broker under test. Price LEVELS differ between
# brokers, so only the minute-to-minute CHANGES of the close are compared
# (Pearson correlation). Shifting the broker clock by the right amount lays its
# moves on top of the reference (correlation ~0.9+); a wrong shift leaves it near 0.
# Broker data = raw ticks only (MT5 keeps just ~70 days of M1), read with the app's
# own hole-verified fetch so a half-downloaded day is never used.
# Two stages keep it light: (A) WIDE SCAN on one recent winter, US-DST-only and summer
# day each: every shift from UTC-7 to UTC+7 in 15-minute steps (covers half-hour
# clocks); (B) the other ~40 days (incl. the Friday before / Monday after each of the
# four DST changes of both years, which checks the switch date itself) test only the
# few offsets stage A found (+-1 h). Each day votes for its best offset, then every
# clock rule (US / Europe / fixed, any shift) is scored by how many days it explains.
# v204: +-7 h; a day none of the offsets fits is re-scanned (clock policy change); one empty day
# no longer drops the older ones; repeated misses on DST-change days block the verdict.
PRICE_SCAN = tuple(range(-420, 421, 15))   # stage A hypotheses, minutes (UTC-7 .. UTC+7)
PRICE_WIN = (12, 15)                  # stage B compared UTC window (US open + 08:30 NY news inside)
PRICE_WIN_A = (12, 14)                # stage A window (14 h tick span for 2 h compared)
PRICE_CHUNK_H = 6                     # tick read size (the app's own catch-up chunk)
PRICE_MIN_N = 60                      # overlapping minute-returns needed for a correlation
PRICE_MIN_CORR = 0.5                  # a day votes only if its best correlation >= this ...
PRICE_MARGIN = 0.25                   # ... and beats the runner-up offset by this much
PRICE_MIN_DAYS = 8                    # voting days needed before deciding
PRICE_MIN_SPLIT = 3                   # ... of which on US-DST-only days (they separate US from EU rule)
PRICE_EXTRA = 3                       # extra sample days per split window / per Jan and Jul of each year
PRICE_RESCUE = 4                      # v204: max full re-scans of days that fit no offset
PRICE_EMPTY_STOP = 3                  # v204: empty days needed to treat older history as missing
PRICE_SWITCH_MISS = 2                 # v204: missed DST-change days that block a verdict
PRICE_REF_FILE = "ref_xauusd_us.csv.gz"
_price_ref_cache = {}


def _price_ref():
    """Reference closes (real UTC): (minute index array, close array). Loaded once."""
    r = _price_ref_cache.get("ref")
    if r is None:
        import gzip
        import numpy as np
        here = os.path.dirname(os.path.abspath(__file__))
        paths = [os.path.join(here, PRICE_REF_FILE), os.path.join(getattr(sys, "_MEIPASS", here), PRICE_REF_FILE),
                 os.path.join(getattr(sys, "_MEIPASS", here), "src", PRICE_REF_FILE)]
        path = next((p for p in paths if os.path.isfile(p)), None)
        if path is None:
            raise FileNotFoundError(PRICE_REF_FILE)
        with gzip.open(path, "rt") as f:
            a = np.loadtxt(f, delimiter=",", skiprows=1, dtype=np.float64, ndmin=2)
        a = a[np.argsort(a[:, 0], kind="stable")]
        r = (a[:, 0].astype(np.int64) // 60, a[:, 1].copy())
        _price_ref_cache["ref"] = r
    return r


def _price_have():
    """Sorted dates present in the reference file."""
    h = _price_ref_cache.get("have")
    if h is None:
        rt, _ = _price_ref()
        h = sorted({_dt.datetime.fromtimestamp(int(m) * 60, _dt.timezone.utc).date() for m in rt[::30]})
        _price_ref_cache["have"] = h
    return h


def _ret(t, c):
    """Minute-index/close arrays -> (minute, close change) of consecutive minutes only."""
    import numpy as np
    t = np.asarray(t, dtype=np.int64)
    c = np.asarray(c, dtype=np.float64)
    if len(t) < 2:
        return t[:0], c[:0]
    ok = np.diff(t) == 1
    return t[1:][ok], np.diff(c)[ok]


def price_corr(ref_ret, br_ret, shift_min):
    """Pearson correlation of the reference changes at minute m with the broker changes at
    broker minute m + shift_min. (None, n) when fewer than PRICE_MIN_N minutes overlap."""
    import numpy as np
    rt, rv = ref_ret
    bt, bv = br_ret
    _, i, j = np.intersect1d(rt, bt - shift_min, assume_unique=True, return_indices=True)
    n = int(len(i))
    if n < PRICE_MIN_N:
        return None, n
    a, b = rv[i], bv[j]
    sa, sb = float(a.std()), float(b.std())
    if sa < 1e-12 or sb < 1e-12:
        return 0.0, n
    return float(np.mean((a - a.mean()) * (b - b.mean())) / (sa * sb)), n


def _day_ref_returns(d, win=PRICE_WIN):
    """Reference minute-changes of day ``d`` inside ``win`` (UTC hours), or None if the day is not in the file."""
    import numpy as np
    rt, rc = _price_ref()
    lo, hi = _epoch(d, win[0]) // 60, _epoch(d, win[1]) // 60
    a, b = np.searchsorted(rt, lo - 1), np.searchsorted(rt, hi)
    if b - a < (hi - lo) // 2:
        return None
    return _ret(rt[a:b], rc[a:b])


def _price_instant(d):
    """A real-UTC instant in the middle of the compared window (weekdays: DST state of the whole day)."""
    return _epoch(d, PRICE_WIN[0]) + (PRICE_WIN[1] - PRICE_WIN[0]) * 1800


def price_day_situation(d):
    u = _price_instant(d)
    us, eu = ref_offset("ny", u) == -4 * H, ref_offset("eu", u) == H
    if us and not eu:
        return "split"
    if not us and not eu:
        return "winter"
    return "summer" if us and eu else None


def _spread(items, k):
    if len(items) <= k:
        return list(items)
    return [items[(2 * i + 1) * len(items) // (2 * k)] for i in range(k)]


def _price_plan(today):
    """Stage B days [(date, situation, note)]: the Friday before and the Monday after each DST
    change (US start / EU start / EU end / US end) of every year in the reference (the switch
    date itself), plus a few extra decisive and control days."""
    have = set(_price_have())
    ok = lambda d: d in have and d < today and d.weekday() < 5
    plan = {}
    for y in sorted({d.year for d in have}):
        for name, sun in (("EU DST start", _nth_sunday(y, 3, -1)), ("EU DST end", _nth_sunday(y, 10, -1)),
                          ("US DST start", _nth_sunday(y, 3, 2)), ("US DST end", _nth_sunday(y, 11, 1))):
            for d, lab in ((sun - _dt.timedelta(days=2), "Fri before "), (sun + _dt.timedelta(days=1), "Mon after ")):
                if ok(d) and price_day_situation(d):
                    plan[d] = (price_day_situation(d), lab + name)
    groups = {}
    for d in sorted(have):
        sit = price_day_situation(d)
        if d in plan or not ok(d) or sit is None or (sit != "split" and d.month not in (1, 7)):
            continue
        groups.setdefault((sit, d.year, d.month > 6 if sit == "split" else 0), []).append(d)
    for ds in groups.values():
        for d in _spread(ds, PRICE_EXTRA):
            plan[d] = (price_day_situation(d), "")
    out = [(d, v[0], v[1]) for d, v in plan.items()]
    out.sort(key=lambda x: (x[1] != "split" and not x[2], -x[0].toordinal()))   # decisive + switch days first, newest first
    return out


def _price_scan_days(today):
    """Stage A candidates per situation: the most active of the newest reference days (recent = ticks
    most likely still available), best first."""
    import numpy as np
    have = [d for d in _price_have() if d < today and d.weekday() < 5]
    out = {}
    for sit in ("split", "winter", "summer"):
        ds = [d for d in reversed(have) if price_day_situation(d) == sit][:5]
        act = []
        for d in ds:
            r = _day_ref_returns(d, PRICE_WIN_A)
            if r is not None:
                act.append((float(np.abs(r[1]).sum()), d))
        act.sort(key=lambda x: -x[0])
        out[sit] = [d for _, d in act[:3]]
    return out


class _NullLog:
    def __getattr__(self, name):
        return lambda *a, **k: None


def _minute_closes(ticks):
    """Raw tick array -> (minute index array, last bid of each minute); empty if too few ticks."""
    import numpy as np
    empty = (np.zeros(0, np.int64), np.zeros(0))
    if ticks is None or len(ticks) < 50:
        return empty
    msc = np.asarray(ticks["time_msc"], dtype=np.int64)
    bid = np.asarray(ticks["bid"], dtype=np.float64)
    ok = bid > 0
    msc, bid = msc[ok], bid[ok]
    if len(bid) < 50:
        return empty
    mins = msc // 60000
    last = np.concatenate((np.flatnonzero(np.diff(mins)), [len(mins) - 1]))
    return mins[last], bid[last]


def _tick_minute_closes(mt5, symbol, t0, t1, logger=None):
    """One-minute closes from raw ticks of [t0, t1) (broker clock seconds), read in chunks of
    PRICE_CHUNK_H hours with the app's own hole-verified fetch (it waits while the terminal
    downloads old history, so a half-downloaded day is never compared)."""
    import numpy as np
    t0, t1 = int(t0) // 60 * 60, int(t1) // 60 * 60 + 60
    ms, cs, a = [], [], t0
    while a < t1:
        b = min(t1, (a // 3600 + PRICE_CHUNK_H) * 3600)
        try:
            import tick_explorer
            ticks = tick_explorer.fetch_verified_range(mt5, symbol, a * 1000, b * 1000 - 1, logger or _NullLog(), check_tail=False)
        except ImportError:
            ticks = mt5.copy_ticks_range(symbol, _dt.datetime.fromtimestamp(a, _dt.timezone.utc),
                                         _dt.datetime.fromtimestamp(b, _dt.timezone.utc), mt5.COPY_TICKS_ALL)
        except Exception:
            ticks = None
        m, c = _minute_closes(ticks)
        if len(m):
            ms.append(m)
            cs.append(c)
        a = b
    if not ms:
        return np.zeros(0, np.int64), np.zeros(0)
    return np.concatenate(ms), np.concatenate(cs)


def score_price_day(ref_ret, minutes, closes, offs):
    """({offset minutes: correlation or None}, the day's vote: offset minutes or None)."""
    br = _ret(minutes, closes)
    corr = {h: price_corr(ref_ret, br, h)[0] for h in offs}
    vals = sorted(((v, h) for h, v in corr.items() if v is not None), reverse=True)
    best = None
    if vals and vals[0][0] >= PRICE_MIN_CORR and (len(vals) < 2 or vals[0][0] - vals[1][0] >= PRICE_MARGIN):
        best = vals[0][1]
    return corr, best


def _price_dead(state):
    """v204: newest day of a run of PRICE_EMPTY_STOP empty days older than every day with ticks, or None."""
    ok = state.get("ok_old", _dt.date.max)
    old = sorted((x for x in state.get("empty", ()) if x < ok), reverse=True)
    return old[PRICE_EMPTY_STOP - 1] if len(old) >= PRICE_EMPTY_STOP else None


def _price_one(mt5, symbol, d, sit, note, offs, win, stage, state, logger):
    """One day -> result row, or None (no reference / no broker ticks). v204: days older than
    several empty ones (end of the broker's tick history) are skipped without waiting."""
    dead = _price_dead(state)
    if dead is not None and d < dead:
        return None
    ref_ret = _day_ref_returns(d, win)
    if ref_ret is None:
        return None
    u0, u1 = _epoch(d, win[0]), _epoch(d, win[1])
    m, c = _tick_minute_closes(mt5, symbol, u0 + min(offs) * 60 - 120, u1 + max(offs) * 60 + 60, logger)
    if len(m) < PRICE_MIN_N:
        state.setdefault("empty", set()).add(d)
        return None
    state["ok_old"] = min(d, state.get("ok_old", d))
    corr, best = score_price_day(ref_ret, m, c, offs)
    if all(v is None for v in corr.values()):
        return None
    return {"day": d.isoformat(), "sit": sit, "tf": "T1", "stage": stage, "note": note, "best": best,
            "corr": {str(h): (None if v is None else round(v, 3)) for h, v in corr.items()}}


def _price_rules():
    out = []
    for order, (ref, lo, hi) in enumerate((("ny", -180, 720), ("eu", -480, 420), ("utc", -420, 420))):
        for sh in range(lo, hi + 1, 15):
            out.append((order, make_rule(ref, sh)))
    return out


def evaluate_price(rows):
    """Score every clock rule by how many voting days it predicts. rows: {day, sit, note, best, ...}."""
    voting = [r for r in rows if r.get("best") is not None]
    cands = []
    for order, rule in _price_rules():
        miss, tmiss = 0, 0
        for r in voting:
            if rule_offset_at_utc(rule, _price_instant(_dt.date.fromisoformat(r["day"]))) != r["best"] * 60:
                miss += 1
                tmiss += bool(r.get("note"))
        cands.append({"rule": rule, "mismatches": miss, "tr_miss": tmiss, "order": order})
    cands.sort(key=lambda c: (c["mismatches"], c["order"], abs(c["rule"]["shift_min"])))
    n = len(voting)
    res = {"n_days": n, "n_split": sum(1 for r in voting if r["sit"] == "split"), "candidates": cands[:5],
           "decided": False, "reason": "few"}
    for sit in ("split", "winter", "summer"):
        v = Counter(r["best"] for r in voting if r["sit"] == sit)
        res[sit] = v.most_common(1)[0][0] if v else None
    if n < PRICE_MIN_DAYS or res["n_split"] < PRICE_MIN_SPLIT:
        return res
    best, second = cands[0], cands[1]
    conf = 1.0 - best["mismatches"] / n
    margin = (second["mismatches"] - best["mismatches"]) / n
    res.update({"confidence": round(conf, 3), "margin": round(margin, 3), "rule": best["rule"]})
    if conf < DECIDE_CONF:
        res["reason"] = "switch_date" if best["mismatches"] == best["tr_miss"] else "poor_fit"
    elif best["tr_miss"] >= PRICE_SWITCH_MISS:    # v204: right offsets, other switch dates
        res["reason"] = "switch_date"
    elif margin < DECIDE_MARGIN:
        res["reason"] = "ambiguous"
    else:
        res.update({"decided": True, "reason": "ok"})
    return res


def detect_price(mt5, symbol, now_ts=None, logger=None, progress=None, budget_sec=900.0):
    """v201: price-match test of the broker clock (see block comment above). Runs in the MT5
    process. Returns a JSON-safe report dict. Never raises."""
    now_ts = float(now_ts or time.time())
    report = {"ok": False, "decided": False, "symbol": symbol, "at": int(now_ts), "days": [], "message": ""}
    t_start = time.monotonic()

    def say(done, total, text):
        if progress:
            try:
                progress({"state": "running", "done": done, "total": total, "text": text})
            except Exception:
                pass

    try:
        if not symbol:
            report["message"] = "No symbol given."
            return report
        if mt5.symbol_info(symbol) is None:
            report["message"] = f"Symbol '{symbol}' was not found at this broker."
            return report
        mt5.symbol_select(symbol, True)
        today = _dt.datetime.fromtimestamp(now_ts, _dt.timezone.utc).date()
        plan = _price_plan(today)
        total = 3 + len(plan)
        rows, diag, nodata, state, scan, done, rescued = [], [], 0, {}, {}, 0, 0
        over = lambda: time.monotonic() - t_start > budget_sec
        # stage A: wide scan, one day per situation (a few candidates if a day has no ticks)
        cands = _price_scan_days(today)
        for sit in ("split", "winter", "summer"):
            for d in cands.get(sit, []):
                if over():
                    break
                say(done, total, "Wide scan %s (%s): reading ticks, old days can take a few minutes" % (d.isoformat(), _SIT_NAME[sit]))
                note = next((x[2] for x in plan if x[0] == d), "")   # v204: a scan day can be a change day
                r = _price_one(mt5, symbol, d, sit, note, PRICE_SCAN, PRICE_WIN_A, "A", state, logger)
                if r is None:
                    nodata += 1
                    continue
                rows.append(r)
                if r["best"] is not None:
                    scan[sit] = r["best"]
                    break
            done += 1
        offs = sorted({x + k for x in scan.values() for k in (-60, 0, 60)})
        if scan:
            diag.append("wide scan: " + ", ".join("%s %s" % (_SIT_NAME[k], _fmt_off(v)) for k, v in scan.items()))
            scanned = {r["day"] for r in rows}
            for i, (d, sit, note) in enumerate(plan):
                if over():
                    diag.append("time budget reached after %d of %d days" % (i, len(plan)))
                    break
                done += 1
                if d.isoformat() in scanned:
                    continue
                say(done, total, "Checking %s%s" % (d.isoformat(), " (" + note + ")" if note else ""))
                r = _price_one(mt5, symbol, d, sit, note, offs, PRICE_WIN, "B", state, logger)
                if r is None:
                    nodata += 1
                    continue
                # v204: nothing fits -> scan all offsets (other year's policy, large odd shift)
                if rescued < PRICE_RESCUE and not over() and all(v is None or v < PRICE_MIN_CORR for v in r["corr"].values()):
                    rescued += 1
                    say(done, total, "Re-scanning %s: none of the offsets fits" % d.isoformat())
                    wide = _price_one(mt5, symbol, d, sit, note, PRICE_SCAN, PRICE_WIN, "B", state, logger)
                    if wide is not None and wide["best"] is not None:
                        r, offs = wide, sorted(set(offs) | {wide["best"]})
                        diag.append("re-scan %s: %s" % (d.isoformat(), _fmt_off(wide["best"])))
                rows.append(r)
        else:
            diag.append("wide scan: no day matched the reference clearly")
        diag.append("%d days compared, %d without usable broker data" % (len(rows), nodata))
        ev = evaluate_price(rows)
        rows.sort(key=lambda r: r["day"], reverse=True)
        report.update({
            "ok": True, "tf": "T1" if rows else None, "diag": diag, "days": rows, "scan": scan,
            "decided": bool(ev["decided"]), "reason": ev["reason"], "n_days": ev["n_days"], "n_split": ev["n_split"],
            "confidence": ev.get("confidence"), "margin": ev.get("margin"),
            "split": ev["split"], "winter": ev["winter"], "summer": ev["summer"],
            "candidates": [{"label": rule_label(x["rule"]), "rule": x["rule"], "mismatches": x["mismatches"], "tr_miss": x["tr_miss"]}
                           for x in ev["candidates"]],
        })
        if ev["decided"]:
            report["rule"] = ev["rule"]
            report["label"] = rule_label(ev["rule"])
            sw = [r for r in rows if r["note"] and r["best"] is not None]   # v204: say what was really checked
            report["message"] = "Price test: %s (%d of %d matched days agree; DST-change days: %d of %d)." % (
                report["label"], ev["n_days"] - ev["candidates"][0]["mismatches"], ev["n_days"],
                len(sw) - ev["candidates"][0]["tr_miss"], len(sw))
            unfit = sum(1 for r in rows if all(v is None or v < PRICE_MIN_CORR for v in r["corr"].values()))
            if unfit >= 5:    # v204: never hide days that no offset explains
                report["message"] += " Note: %d compared days fit no offset - check Export for AI." % unfit
        elif ev["reason"] == "few":
            report["message"] = ("Price test: only %d days matched the reference clearly (%d on US-DST-only days; need %d and %d). "
                                 "This broker's gold history for those days is missing or too thin, or its offset is outside "
                                 "UTC-7..+7. Details are in Export for AI." % (ev["n_days"], ev["n_split"], PRICE_MIN_DAYS, PRICE_MIN_SPLIT))
        elif ev["reason"] == "switch_date":
            report["message"] = ("Price test: the offsets follow %s but the clock switches on a different date than that rule "
                                 "on some days around the DST changes. Nothing is guessed - see Export for AI." % rule_label(ev["rule"]))
        elif ev["reason"] == "poor_fit":
            report["message"] = "Price test: undetermined - no known clock rule explains the matched days. Nothing is guessed."
        else:
            report["message"] = "Price test: undetermined - two clock rules explain the matched days equally well. Nothing is guessed."
    except Exception as e:
        report["ok"] = False
        report["message"] = f"Price test failed: {e}"
        if logger:
            logger.warning(f"tz price test failed: {e}")
    return report


# ------------------------------------------------ v201: price test AI report
_PRICE_PROMPT = """\
==================== TASK DESCRIPTION ====================

BACKGROUND
A forex trading server stamps every price bar with its own "server clock". That clock is not real UTC: it is shifted from UTC by some number of hours (sometimes half hours), and many servers change that shift twice a year (daylight saving time, DST). I need to know which rule this server's clock follows and on which dates it switches. This is a THIRD, independent test: it compares the server's gold prices with a reference data set whose timestamps are exactly real UTC.

HOW THE DATA ABOVE WAS MEASURED
- Reference: one-minute closes of gold (XAUUSD) from a reference broker whose clock rule is known for certain (US rule, New York + 7 h) and was converted to REAL UTC.
- Server under test: the same days and the same real-UTC hours, one-minute closes of the gold symbol named above, rebuilt from the server's raw bid ticks (last bid of each minute).
- Price LEVELS differ between brokers (spread, feed), so levels are never compared. Only the minute-to-minute CHANGES of the close are compared: for every hypothesis "the server clock is UTC+N on that day" the server's minute at (real UTC + N) is matched with the reference minute at real UTC, and the Pearson correlation of the two change series is computed (at least 60 matched minutes are required, otherwise "-").
- If the hypothesis is right the two series lie on top of each other and the correlation is high (usually 0.8-0.99). With a wrong hypothesis the correlation stays close to 0 (typically within +-0.15), whatever the clock rule is.
- STAGE A, WIDE SCAN (%(winA)s UTC): one winter day, one "US-DST only" day and one summer day were scanned over EVERY offset from UTC-7 to UTC+7 in 15-minute steps (so half-hour and quarter-hour clocks are covered). The best offsets of these days define which offsets stage B tests.
- STAGE B (%(winB)s UTC): the other days test only the offsets found in stage A and one hour either side of them. They include the Friday before and the Monday after each of the four DST changes of every year (US DST start, EU DST start, EU DST end, US DST end; see the Note column), which shows on which date the server clock really switches, plus extra decisive and control days.
- If none of those offsets fits a day, that day is scanned over every offset again (at most a few days; listed as "re-scan" in "Data read"), which reveals a clock policy that differs between the years.
- A day "votes" for its best offset only if the best correlation is at least %(corr).2f and it beats the second best by at least %(margin).2f. Other days show "-" in the Vote column and are not used.
- Day types: "US-DST only" = US daylight saving is on, EU is off (the gap weeks in March and late October - early November). These days SEPARATE the rules: a US-rule server (NY+7) is UTC+3 then, a Europe-rule server (EET) or a fixed UTC+2 server is UTC+2. "both off" (winter) and "both on" (summer) days separate DST rules from fixed offsets.
- The program then scored every candidate rule (US rule NY+N, Europe rule EU+N, fixed UTC+N; N in 15-minute steps) by how many voting days it predicts correctly (see the candidate table; the value in brackets counts its mismatches on DST-change days; two or more block the automatic verdict).

CAVEATS
- A day with very little price movement, a market holiday or thin broker history can give low correlations at every offset; judge by many days, not single rows.
- Offsets outside UTC-7..+7 are not covered. Only the US and EU DST calendars are modelled; another calendar shows up as days that no candidate explains.
- A feed that is delayed by a few seconds only lowers the correlation a little; a feed delayed by minutes would show up as low correlation everywhere.
- Different instruments (for example a gold symbol that is not spot gold) correlate less well.

WHAT I NEED FROM YOU
Work only from the numbers above, do not guess from the name of any company.
1. Which offset wins on the US-DST-only days, on the winter days and on the summer days (also look at the wide-scan table)? Which rule does that point to (US rule NY+N, Europe rule EU+N, fixed UTC+N, or something else)? Give N and say when the offset switches in spring and autumn.
2. Check the DST-change days: does the offset change exactly over the weekend the rule says (Friday before = old offset, Monday after = new offset), in every year? List any change that happens on another date.
3. Is the verdict clear? Check the candidate table (mismatching days, runner-up) and the consistency across the March and the October/November windows and across years. List the days that disagree and give the most plausible reason.
4. Were enough days decisive? If the test is undetermined, say why and what extra data would settle it.
5. State your confidence (high / medium / low). If I also give you the weekly open/close report or the news-spike report, say whether the tests agree.
Start the answer with a one-line verdict, then give the reasoning concisely.
"""


def build_price_ai_report(rep):
    """v201: plain text for an AI assistant: price-match numbers + a self-contained task prompt."""
    rep = rep if isinstance(rep, dict) else {}
    days = [d for d in (rep.get("days") or []) if isinstance(d, dict) and d.get("corr")]
    scan = sorted((d for d in days if d.get("stage") == "A"), key=lambda x: x["day"])
    detail = sorted((d for d in days if d.get("stage") != "A"), key=lambda x: x["day"])
    try:
        when = _dt.datetime.fromtimestamp(float(rep.get("at")), _dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    except Exception:
        when = "-"
    col = lambda m: _fmt_off(m)
    ctx = lambda d: ("on" if ref_offset("ny", _price_instant(d)) == -4 * H else "off",
                     "on" if ref_offset("eu", _price_instant(d)) == H else "off")
    voting = [d for d in days if d.get("best") is not None]
    out = ["BROKER SERVER CLOCK - PRICE MATCH TEST (gold, reference clock = US rule NY+7, real UTC)",
           "(Measurements first; the task description for the AI assistant is at the end of this file. Read both.)", "",
           "Instrument used: " + str(rep.get("symbol") or "-")[:40],
           "Bar timeframe(s): " + str(rep.get("tf") or "-") + " (one-minute closes rebuilt from raw bid ticks)",
           "Compared windows: stage A %02d:00-%02d:00 UTC, stage B %02d:00-%02d:00 UTC" % (PRICE_WIN_A + PRICE_WIN),
           "Measured at: " + when,
           "Days compared: %d (voting %d, of which US-DST only %d)" % (
               len(days), len(voting), sum(1 for d in voting if d.get("sit") == "split"))]
    if rep.get("diag"):
        out += ["Data read: " + "; ".join(str(x) for x in rep["diag"])]
    out += ["", "STAGE A - WIDE SCAN (offsets UTC-7 .. UTC+7, 15-minute steps; the five best offsets of each day)",
            "%-11s %-12s %-6s %-6s %s" % ("Date", "Day type", "US DST", "EU DST", "Best offsets (correlation)  |  Vote"), "-" * 100]
    for d in scan:
        try:
            us, eu = ctx(_dt.date.fromisoformat(d["day"]))
        except Exception:
            us = eu = "-"
        top = sorted(((v, int(k)) for k, v in d["corr"].items() if v is not None), reverse=True)[:5]
        out.append("%-11s %-12s %-6s %-6s %s  |  %s" % (d["day"], _SIT_NAME.get(d.get("sit"), "-"), us, eu,
                   ", ".join("%s %.2f" % (col(m), v) for v, m in top), "-" if d.get("best") is None else col(d["best"])))
    if not scan:
        out.append("(no wide-scan day had usable broker data)")
    offs = sorted({int(k) for d in detail for k in d["corr"]})
    out += ["", "STAGE B - CORRELATION PER DAY (columns = tested server offset; - = not tested / too few minutes)",
            "%-11s %-12s %-6s %-6s %-26s " % ("Date", "Day type", "US DST", "EU DST", "Note") + " ".join("%8s" % col(m) for m in offs) + "  Vote",
            "-" * (66 + 9 * len(offs) + 6)]
    for d in detail:
        try:
            us, eu = ctx(_dt.date.fromisoformat(d["day"]))
        except Exception:
            us = eu = "-"
        cells = ["%8s" % ("-" if (d["corr"] or {}).get(str(m)) is None else "%.2f" % d["corr"][str(m)]) for m in offs]
        out.append("%-11s %-12s %-6s %-6s %-26s %s  %s" % (d["day"], _SIT_NAME.get(d.get("sit"), "-"), us, eu, d.get("note") or "",
                   " ".join(cells), "-" if d.get("best") is None else col(d["best"])))
    out += ["", "SUMMARY BY DAY TYPE (votes per offset | days voting / days compared; stages A and B together)"]
    for sit in ("split", "winter", "summer"):
        sub = [d for d in days if d.get("sit") == sit]
        if not sub:
            continue
        c = Counter(d["best"] for d in sub if d.get("best") is not None)
        out.append("%-12s %s | %d / %d" % (_SIT_NAME[sit], ", ".join("%s x%d" % (col(m), n) for m, n in sorted(c.items())) or "no votes",
                                           sum(c.values()), len(sub)))
    out += ["", "CANDIDATE RULES (voting days whose offset the rule does NOT predict; best first)"]
    for c in (rep.get("candidates") or []):
        out.append("  %-34s mismatching days: %d (on DST-change days: %d)" % (c.get("label"), c.get("mismatches", 0), c.get("tr_miss", 0)))
    out += ["", "Automatic verdict of the program: " +
            (("%s (confidence %s, margin %s)" % (rep.get("label"), rep.get("confidence"), rep.get("margin"))) if rep.get("decided")
             else "undetermined (" + str(rep.get("reason")) + ")")]
    return "\n".join(out) + "\n\n" + _PRICE_PROMPT % {
        "corr": PRICE_MIN_CORR, "margin": PRICE_MARGIN,
        "winA": "%02d:00-%02d:00" % PRICE_WIN_A, "winB": "%02d:00-%02d:00" % PRICE_WIN}
