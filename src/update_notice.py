# -*- coding: utf-8 -*-
"""v184: once-a-day background update notice (red dot on Setting > About >
Check for Updates). State lives in update_notice.json beside app_config.json:
{"checked": <unix time of last successful check>, "latest": "<tag>"}.
A dot shows while the stored "latest" is newer than this build's VERSION.
Only one small GitHub request per 24 h; failures store nothing (retry next
launch), a clock set back into the past counts as "due"."""
import json
import os
import tempfile
import threading
import time

import update_checker
import version as app_version

_FILENAME = "update_notice.json"
_INTERVAL = 24 * 3600
_lock = threading.Lock()


def _cmp(a, b):
    ta, tb = update_checker._parse_version(a), update_checker._parse_version(b)
    n = max(len(ta), len(tb))
    ta += (0,) * (n - len(ta))
    tb += (0,) * (n - len(tb))
    return (ta > tb) - (ta < tb)


def _read(d):
    try:
        with open(os.path.join(d, _FILENAME), "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    return {}


def _write(d, data):
    tmp = None
    try:
        os.makedirs(d, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".upd-", suffix=".tmp", dir=d)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
        os.replace(tmp, os.path.join(d, _FILENAME))
        tmp = None
    except Exception:
        pass
    finally:
        if tmp:
            try:
                os.remove(tmp)
            except OSError:
                pass


def badge(d):
    """Local only: {"show": bool, "version": str}."""
    latest = str(_read(d).get("latest") or "")
    show = bool(latest) and _cmp(latest, app_version.VERSION) > 0
    return {"show": show, "version": latest if show else ""}


def record(d, result):
    """Store the outcome of a (manual or daily) check; errors store nothing."""
    st = result.get("status") if isinstance(result, dict) else None
    if st not in ("update_available", "up_to_date"):
        return
    with _lock:
        data = _read(d)
        data["checked"] = time.time()
        data["latest"] = str(result.get("latest_version") or "") if st == "update_available" else ""
        _write(d, data)


def daily_check(d):
    """At most one request per 24 h. Returns the same dict as badge()."""
    with _lock:
        last = _read(d).get("checked")
    now = time.time()
    due = not isinstance(last, (int, float)) or last > now or now - last >= _INTERVAL
    if due:
        record(d, update_checker.check_for_update(app_version.VERSION))
    return badge(d)
