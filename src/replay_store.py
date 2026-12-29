# -*- coding: utf-8 -*-
"""v269: persistent Replay Trading accounts, separate for each broker server.

output/replay_accounts/<server>/
    index.json          {"selected": id}
    <id>.json           account state (name, start balance, settings, last replay time, archived)
    <id>.trades.jsonl   append-only, one closed result per line
"""
import json
import math
import os
import re
import secrets
import tempfile
import threading

from symbol_manager import _safe_server_name

_ID = re.compile(r"^[0-9a-f]{8}$")
_KEYS = ("name", "balance", "lev", "comm", "commMode", "spread", "last", "archived", "created")


def _valid_trade(t):
    """A record with a missing / non-numeric amount would break the whole account load."""
    return isinstance(t, dict) and all(
        isinstance(t.get(k), (int, float)) and math.isfinite(t[k])
        for k in ("time_close", "profit", "costs"))


class ReplayStore:
    def __init__(self, root_dir, settings_path=None, logger=None):
        self._root = root_dir
        self._settings_path = settings_path  # old trade settings -> "Account 1"
        self._logger = logger
        self._lock = threading.Lock()

    def _warn(self, msg):
        if self._logger:
            self._logger.warning(f"ReplayStore: {msg}")

    def _dir(self, server):
        # lower(): same identity rule as symbol_manager.same_server
        name = _safe_server_name(server).lower()
        if not name.strip("."):
            name = "unknown-server"
        return os.path.join(self._root, name)

    def _path(self, server, acc_id, suffix):
        if not _ID.match(str(acc_id)):
            raise ValueError("bad account id")
        return os.path.join(self._dir(server), acc_id + suffix)

    @staticmethod
    def _read_json(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else None
        except (OSError, ValueError):
            return None

    @staticmethod
    def _write_json(path, data):
        folder = os.path.dirname(path)
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".rp-", suffix=".tmp", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)

    def _trades(self, server, acc_id):
        out = []
        try:
            with open(self._path(server, acc_id, ".trades.jsonl"), "rb") as f:
                for line in f:
                    try:  # a damaged (half-written) line is skipped
                        t = json.loads(line.decode("utf-8"))
                        if _valid_trade(t):
                            out.append(t)
                    except ValueError:
                        pass
        except FileNotFoundError:
            pass
        return out

    def _accounts(self, server):
        try:
            names = os.listdir(self._dir(server))
        except FileNotFoundError:
            return []
        ids = {n.split(".")[0] for n in names if n.endswith((".json", ".trades.jsonl"))}
        out = []
        for acc_id in sorted(i for i in ids if _ID.match(i)):
            data = self._read_json(self._path(server, acc_id, ".json"))
            if data is None:  # damaged state: keep the history reachable
                data = {"name": "Recovered " + acc_id, "balance": 10000}
            data["id"] = acc_id
            out.append(data)
        out.sort(key=lambda a: a.get("created") or 0)
        return out

    def _first_account(self):
        old = {}
        if self._settings_path:
            old = (self._read_json(self._settings_path) or {}).get("replay") or {}
        acc = {"name": "Account 1", "balance": 10000, "lev": 50, "comm": "",
               "commMode": "lot", "spread": "", "last": 0, "archived": False, "created": 0}
        acc.update({k: old[k] for k in ("balance", "lev", "comm", "commMode", "spread", "last") if old.get(k) is not None})
        return acc

    def load(self, server):
        """All account states of this broker + the selected one's trades."""
        with self._lock:
            accounts = self._accounts(server)
            index = os.path.join(self._dir(server), "index.json")
            if not accounts:
                acc = self._first_account()
                acc_id = secrets.token_hex(4)
                self._write_json(self._path(server, acc_id, ".json"), acc)
                accounts = [dict(acc, id=acc_id)]
            selected = (self._read_json(index) or {}).get("selected")
            if selected not in [a["id"] for a in accounts]:
                selected = next((a["id"] for a in accounts if not a.get("archived")), accounts[0]["id"])
                self._write_json(index, {"selected": selected})
            for a in accounts:  # result so far, for the account list
                a["net"] = sum(t.get("profit", 0) + t.get("costs", 0) for t in self._trades(server, a["id"]))
            return {"server": str(server), "accounts": accounts, "selected": selected,
                    "trades": self._trades(server, selected)}

    def view(self, server, acc_id=None):
        """Read-only history for the panel outside Replay: never creates or selects anything."""
        with self._lock:
            accounts = self._accounts(server)
            ids = [a["id"] for a in accounts]
            if acc_id not in ids:
                index = os.path.join(self._dir(server), "index.json")
                acc_id = (self._read_json(index) or {}).get("selected")
            if acc_id not in ids:
                acc_id = ids[0] if ids else None
            for a in accounts:
                a["net"] = sum(t.get("profit", 0) + t.get("costs", 0) for t in self._trades(server, a["id"]))
            return {"accounts": accounts, "selected": acc_id,
                    "trades": self._trades(server, acc_id) if acc_id else []}

    def select(self, server, acc_id):
        with self._lock:
            self._path(server, acc_id, "")  # validates the id
            self._write_json(os.path.join(self._dir(server), "index.json"), {"selected": acc_id})
            return self._trades(server, acc_id)

    def save(self, server, account):
        with self._lock:
            data = {k: account[k] for k in _KEYS if k in account}
            self._write_json(self._path(server, account.get("id"), ".json"), data)
            return True

    def delete(self, server, acc_id):
        with self._lock:
            for suffix in (".trades.jsonl", ".json"):
                try:
                    os.remove(self._path(server, acc_id, suffix))
                except FileNotFoundError:
                    pass
            return True

    def add_trade(self, server, acc_id, trade):
        """Append one closed result and force it to disk."""
        if not _valid_trade(trade):
            raise ValueError("bad trade record")
        line = (json.dumps(trade, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        with self._lock:
            path = self._path(server, acc_id, ".trades.jsonl")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "a+b") as f:
                if f.tell():  # never glue a record to a damaged last line
                    f.seek(-1, os.SEEK_END)
                    if f.read(1) != b"\n":
                        line = b"\n" + line
                f.write(line)
                f.flush()
                os.fsync(f.fileno())
            return True
