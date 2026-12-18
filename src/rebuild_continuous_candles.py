# -*- coding: utf-8 -*-
"""Rebuild all derived timeframe tables from the compact 1-second cache.

V61 has no permanent raw-tick table, so this utility deliberately does not
read ticks. The one-time V60 -> V61 startup migration is responsible for
rebuilding candles_1s from legacy ticks (when such a table exists) before
removing that legacy storage. After migration, this utility is useful only
for rebuilding candles_5s/15s/1m/5m/15m/1h from candles_1s.

Usage
-----
    python rebuild_continuous_candles.py path/to/database.db
"""
import sys
import sqlite3
import time

from candle_aggregator import merge_candles
import candle_blocks as cb
from candle_cache import ensure_schema, clear_timeframe, _TF_TABLES


def rebuild(conn, logger=None):
    # v220: reads the 1s candles through candle_blocks (hot table + compressed
    # cold blocks) and writes through the router, so it is correct on both an
    # old file and a v2 (hot/cold) file. The derived tables are cleared first
    # (hot rows AND cold blocks of that timeframe), then regenerated.
    # NOTE: like before (v218) the whole 1s history is held in RAM here; the
    # streamed (block by block) version is planned for step 5 of the blocks work.
    ensure_schema(conn)

    t0 = time.monotonic()
    base_candles = cb.read_range(conn, 1)

    if not base_candles:
        if logger is not None:
            logger.info("No candles_1s rows exist; nothing to rebuild.")
        else:
            print("No candles_1s rows exist; nothing to rebuild.")
        return 0

    conn.execute("BEGIN")
    try:
        for tf in _TF_TABLES:
            if tf == 1:
                continue
            derived = merge_candles(base_candles, base_bucket_ms=1000, factor=tf)
            clear_timeframe(conn, tf)
            cb.write_candles(conn, tf, derived)

        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise

    elapsed = time.monotonic() - t0
    msg = (
        f"Rebuilt {sum(1 for _ in _TF_TABLES if _ != 1):,} derived timeframe table(s) "
        f"from {len(base_candles):,} persisted one-second candle(s) in {elapsed:.2f}s."
    )
    if logger is not None:
        logger.info(msg)
    else:
        print(msg)

    return len(base_candles)


def main():
    if len(sys.argv) != 2:
        print("Usage: python rebuild_continuous_candles.py path/to/database.db")
        sys.exit(1)

    db_path = sys.argv[1]
    conn = sqlite3.connect(db_path)
    try:
        rebuild(conn)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
