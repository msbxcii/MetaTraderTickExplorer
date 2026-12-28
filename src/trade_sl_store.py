# -*- coding: utf-8 -*-
"""v258: initial Stop Loss of trades opened from this app (display overlay only).

One JSON file per account: {position_id: [sl, symbol, confirmed]}. Used only by
the sync process. MT5 history stays the source of truth: a trade without a
record here is shown as before. Any error just means "no overlay".
"""
import json
import os
import tempfile


class TradeSlStore:
    def __init__(self, folder, logger=None):
        self._dir, self._logger = folder, logger
        self._path, self._data = None, None

    def _load(self, mt5):
        """Records of the logged-in account, or None (unknown account / unreadable file)."""
        acc = mt5.account_info()
        if acc is None or not acc.login:
            return None
        name = "".join(c if c.isalnum() or c in "-_." else "_" for c in "%s@%s" % (acc.login, acc.server))
        path = os.path.join(self._dir, name + ".json")
        if path != self._path:
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if not isinstance(data, dict):
                    raise ValueError("not an object")
            except FileNotFoundError:
                data = {}
            except Exception as e:  # never overwrite a file that cannot be read
                if self._logger:
                    self._logger.warning(f"Trade SL file unreadable: {e}")
                return None
            self._path, self._data = path, data
        return self._data

    def _save(self):
        os.makedirs(self._dir, exist_ok=True)
        fd, tmp = tempfile.mkstemp(suffix=".tmp", dir=self._dir)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self._data, f, separators=(",", ":"))
        os.replace(tmp, self._path)

    def add(self, mt5, ticket, symbol, sl, confirmed):
        """confirmed=False (pending order): re-read from the opening order once filled."""
        try:
            data = self._load(mt5)
            if data is None or not ticket or not sl > 0:
                return
            data[str(int(ticket))] = [float(sl), symbol, bool(confirmed)]
            self._save()
        except Exception as e:
            if self._logger:
                self._logger.warning(f"Trade SL not saved: {e}")

    def annotate(self, mt5, rows, symbol=None):
        """Add "sl0" to the trade rows that have a record."""
        try:
            data = self._load(mt5) if rows else None
            if not data:
                return
            changed = False
            for row in rows:
                pid = int(row["position_id"])
                rec = data.get(str(pid))
                sym = row.get("symbol") or symbol
                if not rec or (sym and rec[1] != sym):
                    continue
                if not rec[2]:
                    order = next((o for o in (mt5.history_orders_get(position=pid) or ())
                                  if int(o.ticket) == pid), None)
                    if order is None or not order.sl > 0:
                        continue
                    rec[0], rec[2], changed = float(order.sl), True, True
                sl, entry = rec[0], row["price_open"]
                if (sl < entry) if int(row["type"]) == 0 else (sl > entry):  # loss side only
                    row["sl0"] = sl
            if changed:
                self._save()
        except Exception as e:
            if self._logger:
                self._logger.debug(f"Trade SL overlay skipped: {e}")
