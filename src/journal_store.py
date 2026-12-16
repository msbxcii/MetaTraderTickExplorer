# -*- coding: utf-8 -*-
"""v138: persists Journal Mode entries (daily trading journals) to disk.

One JSON file per symbol inside ``output/journals/`` (see config.JOURNALS_DIR),
same crash-safe pattern as DrawingStore. A journal holds its date-time, its
rich text (HTML with @tags) and the drawn objects that exist ONLY inside that
journal - they are never part of the normal Objects list / Object Tree.

Kept intentionally dumb like DrawingStore: it stores whatever JSON-able list
the frontend hands it; all interpretation stays in web/js/journal.js.
"""
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading

from drawing_store import _safe_filename


class JournalStore:
    def __init__(self, journals_dir, symbol, logger=None):
        self._dir = journals_dir
        self._symbol = str(symbol)
        self._path = os.path.join(journals_dir, _safe_filename(symbol))
        self._logger = logger
        self._lock = threading.Lock()
        os.makedirs(self._dir, exist_ok=True)

    def set_symbol(self, symbol):
        with self._lock:
            self._symbol = str(symbol)
            self._path = os.path.join(self._dir, _safe_filename(symbol))

    def load(self):
        """Return {"journals": [...], "symbol": sym}; never raises (a missing
        or corrupt file just means "no journals yet")."""
        with self._lock:
            sym = self._symbol
            try:
                with open(self._path, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except FileNotFoundError:
                return {"journals": [], "symbol": sym}
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"JournalStore.load: failed to read {self._path}: {e}")
                return {"journals": [], "symbol": sym}
        if not isinstance(data, dict) or data.get("symbol") not in (None, sym):
            return {"journals": [], "symbol": sym}
        journals = data.get("journals")
        return {"journals": journals if isinstance(journals, list) else [], "symbol": sym}

    def list_others(self):
        """v141: [{"s": symbol, "t": [ts, ...]}] of every OTHER symbol that has journals (cached per file mtime)."""
        with self._lock:
            cur, out = self._path, []
            try:
                names = os.listdir(self._dir)
            except OSError:
                return out
            cache = getattr(self, "_oc", None)
            if cache is None:
                cache = self._oc = {}
            for n in names:
                p = os.path.join(self._dir, n)
                if not n.endswith(".json") or n.startswith(".") or n in ("imported.json", "author.json", "read.json", "authors.json") or p == cur:
                    continue
                try:
                    st = os.stat(p)
                    sig = (st.st_mtime_ns, st.st_size)
                    hit = cache.get(p)
                    if hit is None or hit[0] != sig:
                        with open(p, "r", encoding="utf-8") as f:
                            d = json.load(f)
                        sym = d.get("symbol") if isinstance(d, dict) else None
                        js = d.get("journals") if isinstance(d, dict) else None
                        ts = [j["ts"] for j in js if isinstance(j, dict) and isinstance(j.get("ts"), (int, float))] if isinstance(js, list) else []
                        hit = (sig, {"s": str(sym), "t": ts} if sym and ts else None)
                        cache[p] = hit
                    if hit[1]:
                        out.append(hit[1])
                except Exception:
                    continue
            return out

    def save(self, journals, symbol=None):
        """Atomically overwrite the file of the symbol the journals were LOADED
        for (sent by the frontend), so a save racing a symbol switch can never
        land in the new symbol's file."""
        if not isinstance(journals, list):
            return False
        with self._lock:
            target_symbol = str(symbol) if symbol else self._symbol
            target_path = os.path.join(self._dir, _safe_filename(target_symbol))
            payload = {"version": 1, "symbol": target_symbol, "journals": journals}
            tmp_path = None
            try:
                bak = target_path + ".v6.0.1.backup"   # v211: the file as it was before journals were stored as text models (kept once); v214: new name
                old_bak = target_path + ".v210.bak"   # v214: a backup made under the old name is renamed, never duplicated
                if os.path.exists(old_bak) and not os.path.exists(bak):
                    os.replace(old_bak, bak)
                if os.path.exists(target_path) and not os.path.exists(bak):
                    shutil.copy2(target_path, bak)
                fd, tmp_path = tempfile.mkstemp(prefix=".journals-", suffix=".tmp", dir=self._dir)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp_path, target_path)
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"JournalStore.save: failed to write {target_path}: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass


class JournalShareStore:
    """v140: journal sharing storage - plain JSON data only, nothing here is ever executed.

    (share_dir is the journals folder itself since v141)
    share_dir/author.json    this user's journal-author id (8 digits, made once)
    share_dir/imported.json  journals imported from friends (validated by journal.js)
    share_dir/export/        exported journal files (one journal per file)
    """
    MAX_EXPORT = 2 * 1024 * 1024
    MAX_IMPORTED = 40 * 1024 * 1024

    def __init__(self, share_dir, logger=None, legacy_dir=None):
        self._dir = share_dir
        self._logger = logger
        self._lock = threading.Lock()
        self._author = None
        os.makedirs(os.path.join(share_dir, "export"), exist_ok=True)
        self._migrate(legacy_dir)

    def _migrate(self, old):
        """v141: the old separate journal_share folder -> moved into this folder once (nothing is overwritten)."""
        try:
            if not old or not os.path.isdir(old) or os.path.abspath(old) == os.path.abspath(self._dir):
                return
            for n in os.listdir(old):
                src, dst = os.path.join(old, n), os.path.join(self._dir, n)
                if os.path.isdir(src):
                    os.makedirs(dst, exist_ok=True)
                    for f in os.listdir(src):
                        if not os.path.exists(os.path.join(dst, f)):
                            shutil.move(os.path.join(src, f), os.path.join(dst, f))
                elif not n.startswith(".") and not os.path.exists(dst):
                    shutil.move(src, dst)
            shutil.rmtree(old, ignore_errors=True)
        except Exception as e:
            if self._logger:
                self._logger.warning(f"JournalShareStore: migrating {old} failed: {e}")

    def _write(self, path, text):
        tmp = None
        try:
            fd, tmp = tempfile.mkstemp(prefix=".share-", suffix=".tmp", dir=self._dir)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, path)
            tmp = None
            return True
        except Exception as e:
            if self._logger:
                self._logger.warning(f"JournalShareStore: failed to write {path}: {e}")
            return False
        finally:
            if tmp is not None:
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    def author_id(self):
        with self._lock:
            if self._author:
                return self._author
            path = os.path.join(self._dir, "author.json")
            try:
                with open(path, "r", encoding="utf-8") as f:
                    a = str(json.load(f).get("author", ""))
                if re.fullmatch(r"\d{8}", a):
                    self._author = a
                    return a
            except Exception:
                pass
            a = str(10000000 + secrets.randbelow(90000000))
            self._write(path, json.dumps({"author": a}))
            self._author = a
            return a

    def load_imported(self):
        with self._lock:
            try:
                with open(os.path.join(self._dir, "imported.json"), "r", encoding="utf-8") as f:
                    data = json.load(f)
                data = data if isinstance(data, dict) else {}
            except FileNotFoundError:
                data = {}
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"JournalShareStore.load_imported: {e}")
                try:   # v210: a damaged file is kept (not overwritten unseen by the next save)
                    shutil.copy2(os.path.join(self._dir, "imported.json"), os.path.join(self._dir, "imported.json.bad"))
                except Exception:
                    pass
                data = {}
            try:   # v210: authors (names / hide / symbol map) live in their own small file; it wins over the old "authors" inside imported.json
                with open(os.path.join(self._dir, "authors.json"), "r", encoding="utf-8") as f:
                    a = json.load(f)
                if isinstance(a, dict):
                    data["authors"] = a
            except Exception:
                pass
            return data

    def save_imported(self, data):
        if not isinstance(data, dict):
            return False
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(text) > self.MAX_IMPORTED:
            return False
        with self._lock:
            return self._write(os.path.join(self._dir, "imported.json"), text)

    def save_authors(self, data):
        """v210: {author id: {name, hide, map}} - tiny, written on every rename / hide."""
        if not isinstance(data, dict):
            return False
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(text) > 4 * 1024 * 1024:
            return False
        with self._lock:
            return self._write(os.path.join(self._dir, "authors.json"), text)

    def load_read(self):
        """v141: {imported journal key: last version the user has opened} - tiny file, written only when a journal is first opened."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, "read.json"), "r", encoding="utf-8") as f:
                    d = json.load(f)
                return d if isinstance(d, dict) else {}
            except Exception:
                return {}

    def save_read(self, data):
        if not isinstance(data, dict):
            return False
        text = json.dumps(data, separators=(",", ":"))
        if len(text) > 4 * 1024 * 1024:
            return False
        with self._lock:
            return self._write(os.path.join(self._dir, "read.json"), text)

    def export_file(self, text, name):
        """Writes one exported journal (JSON text) and shows it selected in the file explorer."""
        if not isinstance(text, str) or not text or len(text) > self.MAX_EXPORT:
            return {"ok": False}
        try:
            if not isinstance(json.loads(text), dict):
                return {"ok": False}
        except Exception:
            return {"ok": False}
        base = re.sub(r"[^A-Za-z0-9._-]", "_", str(name or "journal"))[:80].strip(".") or "journal"
        path = os.path.normpath(os.path.join(self._dir, "export", base if base.endswith(".json") else base + ".json"))
        with self._lock:
            if not self._write(path, text):
                return {"ok": False}
        try:
            if sys.platform.startswith("win"):
                subprocess.Popen('explorer /select,"%s"' % path)   # one command string: paths with spaces stay intact
            elif sys.platform == "darwin":
                subprocess.Popen(["open", "-R", path])
            else:
                subprocess.Popen(["xdg-open", os.path.dirname(path)])
        except Exception as e:
            if self._logger:
                self._logger.warning(f"JournalShareStore.export_file: explorer failed: {e}")
        return {"ok": True, "path": path}
