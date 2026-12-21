# -*- coding: utf-8 -*-
"""v50.1: persists the Setting panel's Canvas tab — its current field
values (background/crosshair/text/candle/grid-line colors, text size,
crosshair style, grid-line enable toggles, Dark Theme) and every
user-saved named Canvas preset (see web/js/canvas-settings.js) — to a
JSON file on disk, so they survive closing and reopening the app instead
of only living in the browser's localStorage.

Mirrors style_store.py's StyleStore exactly (single file, not per-symbol,
since Canvas theme is a tool/app setting, not chart data), just under its
own `output/canvas_settings/` folder (see config.CANVAS_SETTINGS_DIR) and
its own top-level keys (`settings` + `presets` instead of `defaults` +
`presets`).

Kept intentionally dumb, same as StyleStore/DrawingStore: this module has
no idea what "background" or "gridHorzColor" mean. It just stores/returns
whatever JSON-able dict the frontend hands it, exactly as-is — all
interpretation of the Canvas settings shape stays in JS
(canvas-settings.js), so this file stays stable even if the Canvas tab
grows new fields later.
"""
import json
import os
import tempfile
import threading

import ui_scale

_FILENAME = "canvas_settings.json"
_UI_SCALE_FILENAME = "ui_scale.json"  # v104: interface scale prefs (not part of presets)
_UI_TOGGLES_FILENAME = "ui_toggles.json"  # v166: titlebar On/Off switches (News line, Sessions)
_JOURNAL_CHECKLIST_FILENAME = "journal_checklists.json"  # v244: saved Journal checklist presets (own file, never exported)
_RANGE_POINTS_FILENAME = "range_points.json"  # v249: the user's Fixed Range size
_JOURNAL_TEXT_FILENAME = "journal_text_size.json"  # v175: personal Journal text size (Ctrl + wheel), never exported


class CanvasSettingsStore:
    def __init__(self, settings_dir, logger=None):
        self._dir = settings_dir
        self._path = os.path.join(settings_dir, _FILENAME)
        self._logger = logger
        self._lock = threading.Lock()
        os.makedirs(self._dir, exist_ok=True)

    def load(self):
        """Return the previously-saved Canvas settings: a dict with
        ``settings`` (the Canvas tab's current field values) and
        ``presets`` (the list of user-saved named Canvas presets).
        Returns empty for both if nothing has been saved yet (first run)
        or the file can't be read (never raises — a corrupt/missing file
        just means "start empty", same policy as StyleStore.load())."""
        with self._lock:
            try:
                with open(self._path, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except FileNotFoundError:
                return {"settings": {}, "presets": []}
            except Exception as e:
                if self._logger:
                    self._logger.warning(
                        f"CanvasSettingsStore.load: failed to read {self._path}: {e}"
                    )
                return {"settings": {}, "presets": []}
        if not isinstance(data, dict):
            return {"settings": {}, "presets": []}
        settings = data.get("settings")
        presets = data.get("presets")
        return {
            "settings": settings if isinstance(settings, dict) else {},
            "presets": presets if isinstance(presets, list) else [],
        }

    def save(self, settings, presets):
        """Atomically overwrite the store with `settings` (a JSON-able
        dict) and `presets` (a JSON-able list). Writes to a temp file in
        the same directory first, then renames it over the real path —
        same crash-safe atomic-replace pattern as StyleStore.save()."""
        if not isinstance(settings, dict) or not isinstance(presets, list):
            return False
        payload = {"version": 1, "settings": settings, "presets": presets}
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(
                    prefix=".canvas-settings-", suffix=".tmp", dir=self._dir
                )
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp_path, self._path)
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(
                        f"CanvasSettingsStore.save: failed to write {self._path}: {e}"
                    )
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass

    # ---- v104: interface scale prefs (own file, never part of a preset) ----
    def load_ui_scale(self):
        """``{"auto": bool, "percent": int}``; defaults if missing/corrupt."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, _UI_SCALE_FILENAME), "r", encoding="utf-8") as f:
                    return ui_scale.sanitize_prefs(json.load(f))
            except FileNotFoundError:
                return ui_scale.sanitize_prefs(None)
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.load_ui_scale: {e}")
                return ui_scale.sanitize_prefs(None)

    def save_ui_scale(self, prefs):
        """Atomically write the sanitized prefs (same temp+rename pattern)."""
        clean = ui_scale.sanitize_prefs(prefs)
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(
                    prefix=".ui-scale-", suffix=".tmp", dir=self._dir
                )
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(clean, f, separators=(",", ":"))
                os.replace(tmp_path, os.path.join(self._dir, _UI_SCALE_FILENAME))
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.save_ui_scale: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass

    # ---- v166: titlebar On/Off switches (own file, never part of a preset) ----
    def load_ui_toggles(self):
        """``{name: bool}`` (True = switch is OFF); empty if missing/corrupt."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, _UI_TOGGLES_FILENAME), "r", encoding="utf-8") as f:
                    data = json.load(f)
            except FileNotFoundError:
                return {}
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.load_ui_toggles: {e}")
                return {}
        if not isinstance(data, dict):
            return {}
        return {str(k): bool(v) for k, v in data.items()}

    def save_ui_toggle(self, name, off):
        """Merge one switch into the file (atomic temp+rename)."""
        name = str(name or "").strip()
        if not name:
            return False
        cur = self.load_ui_toggles()
        cur[name] = bool(off)
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(
                    prefix=".ui-toggles-", suffix=".tmp", dir=self._dir
                )
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(cur, f, separators=(",", ":"))
                os.replace(tmp_path, os.path.join(self._dir, _UI_TOGGLES_FILENAME))
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.save_ui_toggle: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass

    # ---- v244: Journal checklist presets (own file, never part of a canvas preset / export) ----
    @staticmethod
    def _clean_checklists(o):
        out = {"next": 1, "items": []}
        if not isinstance(o, dict):
            return out
        seen = set()
        raw = o.get("items") if isinstance(o.get("items"), list) else []
        for p in raw[:100]:
            if not isinstance(p, dict):
                continue
            i, n, t = p.get("id"), p.get("n"), p.get("t")
            if isinstance(i, bool) or not isinstance(i, int) or not 1 <= i <= 999999999 or i in seen:
                continue
            if not isinstance(n, str) or not isinstance(t, list):
                continue
            n = n.strip()[:60]
            t = [x[:500] for x in t if isinstance(x, str) and x.strip()][:200]
            if n and t:
                seen.add(i)
                out["items"].append({"id": i, "n": n, "t": t})
        nx = o.get("next")
        nx = nx if isinstance(nx, int) and not isinstance(nx, bool) and 0 < nx < 999999999 else 1
        out["next"] = max(nx, max(seen, default=0) + 1)
        return out

    def load_journal_checklists(self):
        """{"next": int, "items": [{"id", "n", "t": [text, ...]}]} or None when never saved."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, _JOURNAL_CHECKLIST_FILENAME), "r", encoding="utf-8") as f:
                    return self._clean_checklists(json.load(f))
            except Exception:
                return None

    def save_journal_checklists(self, data):
        data = self._clean_checklists(data)
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(prefix=".jn-ck-", suffix=".tmp", dir=self._dir)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp_path, os.path.join(self._dir, _JOURNAL_CHECKLIST_FILENAME))
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.save_journal_checklists: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass

    # ---- v175: personal Journal text size (own file, never part of a preset / export) ----
    def load_range_points(self):
        """Saved Fixed Range size (points, natural number) or None."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, _RANGE_POINTS_FILENAME), "r", encoding="utf-8") as f:
                    v = int(json.load(f).get("points"))
            except Exception:
                return None
        return v if 1 <= v <= 999999 else None

    def save_range_points(self, points):
        try:
            v = int(points)
        except (TypeError, ValueError):
            return False
        if not 1 <= v <= 999999:
            return False
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(prefix=".range-pts-", suffix=".tmp", dir=self._dir)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"points": v}, f, separators=(",", ":"))
                os.replace(tmp_path, os.path.join(self._dir, _RANGE_POINTS_FILENAME))
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.save_range_points: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass

    def load_journal_text_size(self):
        """Base font size (px) of the Journal text panel, or None when never set."""
        with self._lock:
            try:
                with open(os.path.join(self._dir, _JOURNAL_TEXT_FILENAME), "r", encoding="utf-8") as f:
                    v = float(json.load(f).get("size"))
            except Exception:
                return None
        return round(min(40.0, max(9.0, v)), 2) if v == v else None

    def save_journal_text_size(self, size):
        try:
            v = round(min(40.0, max(9.0, float(size))), 2)
        except (TypeError, ValueError):
            return False
        with self._lock:
            tmp_path = None
            try:
                fd, tmp_path = tempfile.mkstemp(prefix=".jn-text-", suffix=".tmp", dir=self._dir)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"size": v}, f, separators=(",", ":"))
                os.replace(tmp_path, os.path.join(self._dir, _JOURNAL_TEXT_FILENAME))
                tmp_path = None
                return True
            except Exception as e:
                if self._logger:
                    self._logger.warning(f"CanvasSettingsStore.save_journal_text_size: {e}")
                return False
            finally:
                if tmp_path is not None:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass
