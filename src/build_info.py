# -*- coding: utf-8 -*-
"""Read the build_info.json bundled into the EXE (scripts/gen_build_info.py)."""
import json
import os
import sys

from runtime_paths import RESOURCE_ROOT


def load():
    """The build record as a dict, or None (source run / missing / unreadable).

    Source runs return None on purpose: a build/build_info.json left over from
    an earlier build would not describe the code that is running now.
    """
    if not getattr(sys, "frozen", False):
        return None
    try:
        with open(os.path.join(RESOURCE_ROOT, "build_info.json"), "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def summary():
    """One readable line for the log and the About tab."""
    info = load()
    if info is None:
        return "Source run (no build information)"
    commit = str(info.get("commit") or "")[:8] or "unknown"
    state = {True: " (dirty)", False: ""}.get(info.get("dirty"), " (dirty: unknown)")
    built = str(info.get("built_at") or "unknown").replace("T", " ").replace("Z", " UTC")
    return f"Commit {commit}{state} · Built {built}"
