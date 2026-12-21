# -*- coding: utf-8 -*-
"""Generate build/build_info.json: version, git commit, dirty flag, build time.

The spec bundles the file into the EXE; src/build_info.py reads it at runtime.
build.cmd runs this script AFTER it has wiped build/.
"""
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
import version as app_version  # noqa: E402

OUTPUT = os.path.join(ROOT, "build", "build_info.json")


def git(*args):
    """stdout of a git command run in ROOT, or None if it could not run."""
    try:
        result = subprocess.run(["git", *args], cwd=ROOT, capture_output=True,
                                text=True, encoding="utf-8", errors="replace",
                                timeout=30, check=True)
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout.strip()


def git_state():
    """(commit, dirty). (None, None) when ROOT is not its own git checkout."""
    top = git("rev-parse", "--show-toplevel")
    # A source ZIP unpacked inside another repository must not report that
    # repository's commit.
    if not top or not os.path.samefile(top, ROOT):
        return None, None
    commit = git("rev-parse", "HEAD")
    # Build outputs are not source changes, even without a .gitignore.
    status = git("status", "--porcelain", "--", ".",
                 ":(exclude)build", ":(exclude)dist",
                 ":(exclude,glob)**/__pycache__/**")
    return commit, None if status is None else bool(status)


def main():
    commit, dirty = git_state()
    info = {
        "version": app_version.VERSION,
        "commit": commit,
        "dirty": dirty,
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(info, f, indent=2)
        f.write("\n")
    print(f"[OK] {OUTPUT}")
    if commit is None:
        print("[WARNING] No git commit found; build_info.json records it as unknown.")
    elif dirty:
        print("[WARNING] Uncommitted changes; build_info.json records dirty=true.")


if __name__ == "__main__":
    main()
