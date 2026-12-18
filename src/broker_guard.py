# -*- coding: utf-8 -*-
# v233: stops the run when MT5 reports another broker than the session's.
import time

from symbol_manager import same_server


class BrokerChanged(BaseException):  # v233: not Exception, so "except Exception" cannot swallow it
    pass


_S = {"server": None, "tripped": False, "last": 0.0}


def arm(server):
    """v233: remember the session broker (empty/unknown -> guard stays off)."""
    s = str(server or "").strip()
    _S.update(server=s or None, tripped=False, last=0.0)


def check(mt5, force=True):
    """v233: raise BrokerChanged once a non-empty, different server name is seen.
    force=False is the once-per-second check; force=True is for before a save."""
    if _S["server"] is None:
        return
    if _S["tripped"]:
        raise BrokerChanged()
    now = time.monotonic()
    if not force and now - _S["last"] < 1.0:
        return
    _S["last"] = now
    try:
        info = mt5.account_info()
        name = str(getattr(info, "server", "") or "").strip() if info is not None else ""
    except Exception:
        return  # IPC timeout / closed terminal is not a change
    if name and not same_server(name, _S["server"]):
        _S["tripped"] = True
        raise BrokerChanged(name)
