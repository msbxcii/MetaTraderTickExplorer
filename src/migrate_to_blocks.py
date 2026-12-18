# -*- coding: utf-8 -*-
"""v223: safe conversion of an old database into the hot/cold layout (C10).

The old file is never modified. A new "<name>.migrating" file is built beside
it, verified row by row, and only then swapped in; the old file becomes
"<name>.legacy-backup", which is deleted only when the user asks for it.
"""
import itertools
import os
import shutil
import sqlite3
import time
from datetime import datetime, timezone

import numpy as np

import block_codec as bc
import candle_blocks as cb
import candle_cache
import tick_store
import verify_migration
import version
from db_probe import hide_wal_sidecars  # v230

SUFFIX_NEW = ".migrating"
SUFFIX_BACKUP = ".legacy-backup"
MIN_FREE_FRACTION = 0.15
BACKUP_DIR = "old"  # v228: <output>/data/old
_DB = {"category": "DATABASE"}


class MigrationError(RuntimeError):
    pass


def backup_path(db_path):
    """v228: where the old file of ``db_path`` is kept."""
    return os.path.join(os.path.dirname(db_path), BACKUP_DIR, os.path.basename(db_path) + SUFFIX_BACKUP)


def move_old_backups(output_dir):
    """v228: backups made by v223-v227 (beside the database) move into old/."""
    try:
        for name in os.listdir(output_dir):
            live = os.path.join(output_dir, name[:-len(SUFFIX_BACKUP)])
            if name.endswith(SUFFIX_BACKUP) and os.path.exists(live) and not os.path.exists(backup_path(live)):
                os.makedirs(os.path.join(output_dir, BACKUP_DIR), exist_ok=True)
                os.replace(os.path.join(output_dir, name), backup_path(live))
    except OSError:
        pass


def recover(db_path):
    """A crash between the two renames of the swap leaves no file under
    ``db_path``: put the old (complete) file back. Returns True if it did."""
    if not os.path.exists(db_path) and os.path.exists(db_path + SUFFIX_NEW):
        for backup in (backup_path(db_path), db_path + SUFFIX_BACKUP):
            if os.path.exists(backup):
                os.replace(backup, db_path)
                return True
    return False


def needs_migration(db_path):
    """True for an existing pre-v2 candle database that has 1s data."""
    recover(db_path)
    if not os.path.isfile(db_path):
        return False
    try:
        conn = verify_migration.open_readonly(db_path)
        try:
            # a "ticks" table means the older tick->candle migration has to run first
            if tick_store.table_exists(conn, "ticks") or cb.is_v2(conn):
                return False
            return cb.last_bucket(conn, 1) is not None
        finally:
            conn.close()
    except sqlite3.Error:
        return False


def _remove(path):
    for p in (path, path + "-wal", path + "-shm", path + "-journal"):
        if os.path.exists(p):
            os.remove(p)


def remove_backup(path):
    """v230: delete an old database together with its -wal/-shm files."""
    _remove(path)


def drop_empty_sidecars(path):
    """v230: verification leaves -wal/-shm beside a file; an empty WAL holds no data."""
    wal = path + "-wal"
    try:
        if not os.path.exists(wal) or not os.path.getsize(wal):
            for p in (wal, path + "-shm"):
                if os.path.exists(p):
                    os.remove(p)
    except OSError:
        pass  # still open elsewhere: stays hidden


def _check_objects(conn):
    known = set(cb.TF_TABLES.values()) | {"meta"} | {f"blocks_{n}" for n in ("1s", "5s", "15s")}
    unknown = [f"{kind} {name}" for kind, name in conn.execute("SELECT type, name FROM sqlite_master")
               if not name.startswith("sqlite_") and not (kind == "table" and name in known)]
    if unknown:
        raise MigrationError("unknown database objects, not migrating: " + ", ".join(unknown))


class _MorePrecision(Exception):
    def __init__(self, digits):
        super().__init__(digits)
        self.digits = digits


def _need_digits(rows):
    d = bc.infer_digits(np.array([r[-4:] if len(r) == 4 else r[1:5] for r in rows], dtype=np.float64))
    if d is None:
        raise MigrationError("price precision could not be determined")
    return d


def _detect_digits(old, samples=64, rows_each=500):
    """v228: indexed samples instead of reading every candle (took ~48 s). _build
    checks every row and restarts if one needs more digits, so nothing is lost."""
    found = []
    for tf in cb.BLOCK_TIMEFRAMES:
        t = cb.TF_TABLES[tf]
        lo, hi = old.execute(f"SELECT MIN(bucket_start_ms), MAX(bucket_start_ms) FROM {t}").fetchone() \
            if old.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone() else (None, None)
        if lo is None:
            continue
        rows = []
        for i in range(samples):
            rows += old.execute(f"SELECT open, high, low, close FROM {t} WHERE bucket_start_ms >= ? "
                                f"ORDER BY bucket_start_ms LIMIT ?",
                                (lo + (hi - lo) * i // samples, rows_each)).fetchall()
        found.append(_need_digits(rows))
    return max(found)


def _build(old, new_path, db_path, digits, progress):
    new = sqlite3.connect(new_path, isolation_level=None)
    try:
        new.execute("PRAGMA auto_vacuum = INCREMENTAL")  # before the first table
        new.execute("PRAGMA journal_mode = WAL")
        new.execute("PRAGMA synchronous = NORMAL")
        candle_cache.ensure_schema(new)
        hide_wal_sidecars(new_path)  # v230
        cb.mark_v2(new, price_digits=digits, created_by_version=version.VERSION, extra={
            "migrated_from": os.path.basename(db_path),
            "migrated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        })
        boundary = cb.cold_boundary_ms(cb.last_bucket(old, 1))
        total = sum(old.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in cb.TF_TABLES.values())
        done = 0
        for tf, table in cb.TF_TABLES.items():
            insert = f"INSERT INTO {table} VALUES (?,?,?,?,?,?)"
            cur = old.execute(f"SELECT bucket_start_ms, open, high, low, close, tick_count "
                              f"FROM {table} ORDER BY bucket_start_ms")
            if tf in cb.BLOCK_TIMEFRAMES:
                span = cb._span(tf)
                groups = itertools.groupby(cur, key=lambda r: r[0] // span)
            else:
                groups = ((None, rows) for rows in iter(lambda c=cur: c.fetchmany(20_000), []))
            new.execute("BEGIN")
            pending = 0
            for bid, group in groups:
                rows = list(group)
                cold = bid is not None and (bid + 1) * span <= boundary
                if cold:
                    try:
                        enc = cb._encode_cols(tf, bid, digits, cb._rows_to_cols(rows))
                        cb._store_block(new, tf, enc, cb._next_rev(None))
                    except cb.NotRepresentable:
                        need = _need_digits(rows)
                        if need > digits:
                            raise _MorePrecision(need)
                        new.executemany(insert, rows)
                else:
                    if bid is not None:  # v228: hot rows count for the digits too
                        need = _need_digits(rows)
                        if need > digits:
                            raise _MorePrecision(need)
                    new.executemany(insert, rows)
                done += len(rows)
                pending += len(rows)
                progress(done / max(1, total))
                if pending >= 100_000:
                    new.execute("COMMIT")
                    new.execute("BEGIN")
                    pending = 0
            new.execute("COMMIT")
        busy = new.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
        if busy:
            raise MigrationError("could not flush the new database")
    finally:
        new.close()


def migrate(db_path, logger, n_ranges=300, report_dir=None, disk_usage=shutil.disk_usage,
            progress=None):
    """Convert ``db_path``. Returns True on success; on ANY failure the old file
    stays in place and unchanged, a report is written and False is returned."""
    if not needs_migration(db_path):
        return False
    new_path, backup = db_path + SUFFIX_NEW, backup_path(db_path)
    t0, shown = time.monotonic(), [-1]

    def progress_for(label, start, share):
        def report(fraction):
            pct = int(start + share * fraction)
            if progress:
                progress(pct, label)
            if pct >= shown[0] + 10 or (pct == 100 and shown[0] != 100):
                shown[0] = pct
                logger.info(f"Database conversion: {pct}% ({label})", extra=_DB)
        return report

    old = None
    try:
        if os.path.exists(backup):
            raise MigrationError(f"a backup already exists: {backup}")
        _remove(new_path)  # leftover of an interrupted run
        size = sum(os.path.getsize(p) for p in (db_path, db_path + "-wal") if os.path.exists(p))
        free = disk_usage(os.path.dirname(os.path.abspath(db_path))).free
        if free < size * MIN_FREE_FRACTION:
            raise MigrationError(f"not enough free disk space ({free / 1e6:.0f} MB free, "
                                 f"{size * MIN_FREE_FRACTION / 1e6:.0f} MB needed)")
        old = sqlite3.connect(db_path, timeout=5, isolation_level=None)
        old.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        hide_wal_sidecars(db_path)  # v230
        _check_objects(old)
        old.execute("BEGIN IMMEDIATE")  # nobody else may write while we copy
        logger.info(f"Converting database to compressed storage: {db_path}", extra=_DB)
        digits = _detect_digits(old)
        logger.info(f"Database conversion: price digits {digits}", extra=_DB)
        while True:
            try:
                _build(old, new_path, db_path, digits, progress_for("copying", 0, 60))
                break
            except _MorePrecision as e:
                digits = e.digits
                _remove(new_path)
        verify_migration.verify(db_path, new_path, n_ranges=n_ranges, progress=progress_for("checking", 60, 40))
        seen = old.execute("PRAGMA data_version").fetchone()[0]
        old.execute("ROLLBACK")
        busy = old.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
        if busy or old.execute("PRAGMA data_version").fetchone()[0] != seen:
            raise MigrationError("the database is in use by another program")
        old.close()
        old = None
        if os.path.exists(db_path + "-wal") and os.path.getsize(db_path + "-wal"):
            raise MigrationError("the database is in use by another program")
        for p in (db_path + "-wal", db_path + "-shm"):
            if os.path.exists(p):
                os.remove(p)
        drop_empty_sidecars(new_path)  # v230: else orphaned by the rename
        os.makedirs(os.path.dirname(backup), exist_ok=True)
        os.replace(db_path, backup)
        try:
            os.replace(new_path, db_path)
        except OSError:
            os.replace(backup, db_path)
            raise
        logger.info(f"Database converted in {time.monotonic() - t0:.0f}s: {size / 1e6:.1f} MB -> "
                    f"{os.path.getsize(db_path) / 1e6:.1f} MB. Old file kept as {backup}", extra=_DB)
        return True
    except Exception as e:
        if old is not None:
            try:
                if old.in_transaction:
                    old.execute("ROLLBACK")  # release the write lock even if a cursor is still alive
            finally:
                old.close()
        try:
            _remove(new_path)
        except OSError:
            pass
        report = os.path.join(report_dir or os.path.dirname(os.path.abspath(db_path)),
                              f"migration-failed-{os.path.basename(db_path)}.txt")
        try:
            os.makedirs(os.path.dirname(report), exist_ok=True)
            with open(report, "w", encoding="utf-8") as f:
                f.write(f"{datetime.now().isoformat()}\n{db_path}\n{type(e).__name__}: {e}\n")
        except OSError:
            report = None
        logger.warning(f"Database conversion failed, continuing with the old file: {e}"
                       + (f" (report: {report})" if report else ""), extra=_DB)
        return False


def list_backups(output_dir):
    """Backups whose converted database is present: [(path, bytes)]."""
    out = []
    for folder in (os.path.join(output_dir, BACKUP_DIR), output_dir):  # v228
        try:
            names = os.listdir(folder)
        except OSError:
            continue
        for name in sorted(names):
            if not name.endswith(SUFFIX_BACKUP):
                continue
            path = os.path.join(folder, name)
            live = os.path.join(output_dir, name[:-len(SUFFIX_BACKUP)])
            try:
                conn = verify_migration.open_readonly(live)
                try:
                    if not cb.is_v2(conn):
                        continue
                finally:
                    conn.close()
                out.append((path, os.path.getsize(path)))
            except (sqlite3.Error, OSError):
                continue
    return out


def delete_backups(output_dir, logger):
    """Only on an explicit user request. Returns (deleted count, freed bytes)."""
    count = freed = 0
    for path, size in list_backups(output_dir):
        try:
            remove_backup(path)  # v230
        except OSError as e:
            logger.warning(f"Could not delete {path}: {e}", extra=_DB)
            continue
        count, freed = count + 1, freed + size
        logger.info(f"Old database backup deleted: {path} ({size / 1e6:.1f} MB)", extra=_DB)
    return count, freed
