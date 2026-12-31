# -*- coding: utf-8 -*-
"""v218: lossless column-oriented codec for blocks of 1s/5s/15s candles.

Pure functions only (numpy + zstandard/zlib, NO SQLite, NO app imports), so
it can be tested and benchmarked on its own. The SQLite layer
(candle_blocks.py, step 3) stores the header fields of ``EncodedBlock`` in
``blocks_<tf>s`` rows and the compressed payload in the ``data`` BLOB.

Format (``fmt`` = 1), see the design doc section C5. Before compression the
payload is::

    6 bytes   dtype code of each column (slot, close_delta, open_delta, up, down, ticks)
    4 bytes   n (uint32, little-endian)  - self check against the row header
    columns   each column = n values, little-endian, in the dtype named above

Prices are stored as scaled integers (``round(price * 10**digits)``). A price
is only accepted if ``float(int) / 10**digits == price`` EXACTLY, otherwise
the whole block is refused with ``NotRepresentable`` and the caller keeps
those candles in the plain REAL tables (no rounding, ever).

Decoding performs exactly the same ``int / 10**digits`` division that the
encoder used to prove representability, so decoded floats are bit-identical
to the stored ones (verified with == in tests/test_block_codec.py).
"""
from __future__ import annotations

import math
import struct
import zlib
from typing import NamedTuple

import numpy as np

try:  # zstandard is the preferred codec; zlib (stdlib) is the fallback.
    import zstandard as _zstd
except Exception:  # pragma: no cover - exercised by tests via monkeypatching
    _zstd = None


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

FMT_VERSION = 1

CODEC_ZLIB = 1
CODEC_ZSTD = 2

ZSTD_LEVEL = 9
ZLIB_LEVEL = 9

# Timeframes stored as blocks and the time span covered by one block (C3).
BLOCK_TIMEFRAMES = (1, 5, 15)
BLOCK_SPAN_MS = {
    1: 3_600_000,    # 1 hour
    5: 14_400_000,   # 4 hours
    15: 43_200_000,  # 12 hours
}

MAX_DIGITS = 15
INFER_MAX_DIGITS = 10
# Largest |scaled price| we accept: every integer below 2**53 is exact in float64.
_MAX_SCALED = float(2 ** 53)

# dtype codes used inside the payload (one byte per column).
_DTYPES = {
    1: np.dtype("<i1"),
    2: np.dtype("<i2"),
    3: np.dtype("<i4"),
    4: np.dtype("<i8"),
    5: np.dtype("<u1"),
    6: np.dtype("<u2"),
    7: np.dtype("<u4"),
}
_COLUMNS = ("slot", "close_delta", "open_delta", "up", "down", "ticks")
_HEADER_FMT = "<6BI"
_HEADER_SIZE = struct.calcsize(_HEADER_FMT)  # 10


# ---------------------------------------------------------------------------
# Errors and result types
# ---------------------------------------------------------------------------

class NotRepresentable(ValueError):
    """A price cannot be stored exactly as ``int / 10**digits``."""


class BlockCorruptError(Exception):
    """The stored block is damaged (bad checksum / inconsistent payload)."""


class CodecUnavailableError(RuntimeError):
    """The block was written with a codec that is not installed (zstandard)."""


class EncodedBlock(NamedTuple):
    """Everything the storage layer needs for one ``blocks_<tf>s`` row
    (except ``rev``, which the storage layer owns)."""
    block_id: int
    n: int
    t_first_ms: int
    t_last_ms: int
    min_low: int
    max_high: int
    first_open: int
    last_close: int
    tick_sum: int
    fmt: int
    codec: int
    data: bytes


class DecodedBlock(NamedTuple):
    """Decoded columns (numpy arrays of length n). Prices are float64."""
    bucket_ms: np.ndarray    # int64
    open: np.ndarray         # float64
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    tick_count: np.ndarray   # int64


class DecodedBlockInts(NamedTuple):
    """Same as DecodedBlock but prices are the scaled int64 values."""
    bucket_ms: np.ndarray
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    tick_count: np.ndarray


# ---------------------------------------------------------------------------
# Codec availability
# ---------------------------------------------------------------------------

def zstd_available() -> bool:
    return _zstd is not None


def default_codec() -> int:
    return CODEC_ZSTD if _zstd is not None else CODEC_ZLIB


def block_span_ms(tf_seconds: int) -> int:
    try:
        return BLOCK_SPAN_MS[int(tf_seconds)]
    except KeyError:
        raise ValueError(f"unsupported block timeframe: {tf_seconds!r}s (supported: {BLOCK_TIMEFRAMES})") from None


def block_id_for(tf_seconds: int, bucket_ms: int) -> int:
    return int(bucket_ms) // block_span_ms(tf_seconds)


# ---------------------------------------------------------------------------
# Price scaling / digits (C6)
# ---------------------------------------------------------------------------

def _check_digits(digits) -> int:
    d = int(digits)
    if d != digits or not (0 <= d <= MAX_DIGITS):
        raise ValueError(f"digits must be an integer in 0..{MAX_DIGITS}, got {digits!r}")
    return d


def is_representable(p, digits) -> bool:
    """True iff ``float(round(p * 10**d)) / 10**d == p`` exactly (C6)."""
    d = _check_digits(digits)
    try:
        p = float(p)
    except (TypeError, ValueError):
        return False
    if not math.isfinite(p):
        return False
    scale = float(10 ** d)
    x = p * scale
    if not math.isfinite(x) or abs(x) >= _MAX_SCALED:
        return False
    return float(round(x)) / scale == p


# v271: a price a few ULP away from its d-digit value is float noise
# (1.1042399999999999 for 1.10424), not extra precision.
NOISE_ULPS = 4


def denoise(price, digits):
    """``price`` without float noise; unchanged if it really has more decimals."""
    scale = float(10 ** digits)
    back = round(price * scale) / scale
    return back if abs(back - price) <= NOISE_ULPS * math.ulp(price) else price  # v271-d: math.ulp


def _representable_mask(arr: np.ndarray, d: int) -> np.ndarray:
    scale = float(10 ** d)
    with np.errstate(all="ignore"):
        x = arr * scale
        ok = np.isfinite(arr) & np.isfinite(x) & (np.abs(x) < _MAX_SCALED)
        xs = np.where(ok, x, 0.0)
        back = np.rint(xs) / scale
        ok &= np.abs(back - arr) <= NOISE_ULPS * np.spacing(np.abs(np.where(ok, arr, 0.0)))
    return ok


def scale_price(prices, digits) -> np.ndarray:
    """float prices -> int64 scaled values. Raises NotRepresentable if ANY
    price is not exactly representable with ``digits`` (never rounds)."""
    d = _check_digits(digits)
    arr = np.asarray(prices, dtype=np.float64)
    ok = _representable_mask(arr, d)
    if not bool(ok.all()):
        bad = int(np.flatnonzero(~ok.reshape(-1))[0])
        raise NotRepresentable(
            f"price {float(arr.reshape(-1)[bad])!r} is not exactly representable with {d} digits"
        )
    return np.rint(arr * float(10 ** d)).astype(np.int64)


def unscale_price(scaled, digits) -> np.ndarray:
    """int64 scaled values -> float64 prices (exactly the stored floats)."""
    d = _check_digits(digits)
    return np.asarray(scaled, dtype=np.int64).astype(np.float64) / float(10 ** d)


def infer_digits(prices, max_digits: int = INFER_MAX_DIGITS):
    """Smallest d in 0..max_digits for which ALL prices round-trip exactly,
    or None if there is no such d (C6, rule 3)."""
    arr = np.asarray(prices, dtype=np.float64).reshape(-1)
    if arr.size == 0:
        return None
    if not bool(np.isfinite(arr).all()):
        return None
    arr = np.unique(arr)  # cheap speed-up: candle prices repeat a lot
    for d in range(0, int(max_digits) + 1):
        if bool(_representable_mask(arr, d).all()):
            return d
    return None


# ---------------------------------------------------------------------------
# Column dtype selection
# ---------------------------------------------------------------------------

def _pick_dtype_code(arr: np.ndarray) -> int:
    """Smallest dtype that holds every value of ``arr`` (int64 input)."""
    if arr.size == 0:
        return 5
    lo = int(arr.min())
    hi = int(arr.max())
    if lo >= 0:
        if hi <= 0xFF:
            return 5
        if hi <= 0xFFFF:
            return 6
        if hi <= 0xFFFFFFFF:
            return 7
        return 4
    if lo >= -0x80 and hi <= 0x7F:
        return 1
    if lo >= -0x8000 and hi <= 0x7FFF:
        return 2
    if lo >= -0x80000000 and hi <= 0x7FFFFFFF:
        return 3
    return 4


# ---------------------------------------------------------------------------
# Compression helpers
# ---------------------------------------------------------------------------

def _compress(raw: bytes, codec: int, level=None) -> bytes:
    if codec == CODEC_ZSTD:
        if _zstd is None:
            raise CodecUnavailableError("zstandard is not installed; cannot write a zstd block")
        cctx = _zstd.ZstdCompressor(
            level=ZSTD_LEVEL if level is None else int(level),
            write_checksum=True,
            write_content_size=True,
            threads=0,  # single-threaded => deterministic output
        )
        return cctx.compress(raw)
    if codec == CODEC_ZLIB:
        return zlib.compress(raw, ZLIB_LEVEL if level is None else int(level))
    raise ValueError(f"unknown codec id: {codec!r}")


def _decompress(data: bytes, codec: int, max_size: int) -> bytes:
    if codec == CODEC_ZSTD:
        if _zstd is None:
            raise CodecUnavailableError(
                "this block is zstd-compressed but the 'zstandard' package is not installed; "
                "install it with: python -m pip install -r requirements.txt"
            )
        try:
            return _zstd.ZstdDecompressor().decompress(bytes(data), max_output_size=max_size)
        except Exception as e:
            raise BlockCorruptError(f"zstd block is corrupt: {e}") from e
    if codec == CODEC_ZLIB:
        try:
            d = zlib.decompressobj()
            out = d.decompress(bytes(data), max_size + 1)
            if d.unconsumed_tail or len(out) > max_size:
                raise BlockCorruptError("zlib block is larger than expected")
            if not d.eof:
                raise BlockCorruptError("zlib stream is truncated")
            return out
        except BlockCorruptError:
            raise
        except Exception as e:
            raise BlockCorruptError(f"zlib block is corrupt: {e}") from e
    raise BlockCorruptError(f"unknown codec id in block: {codec!r}")


# ---------------------------------------------------------------------------
# Encode
# ---------------------------------------------------------------------------

def encode_block(tf_seconds, block_id, digits, bucket_ms, open_, high, low, close, tick_count,
                 codec=None, level=None) -> EncodedBlock:
    """Encode one block. All array arguments have the same length n >= 1.

    ``bucket_ms`` must be strictly increasing, aligned to the timeframe and
    inside the block ``[block_id*span, (block_id+1)*span)``.

    Raises ValueError (bad input), NotRepresentable (a price does not fit
    ``digits`` exactly) or CodecUnavailableError (codec forced to zstd but
    not installed). ``codec=None`` picks zstd if installed, else zlib.
    """
    tf = int(tf_seconds)
    span = block_span_ms(tf)
    d = _check_digits(digits)
    block_id = int(block_id)
    start = block_id * span
    step = tf * 1000

    b = np.asarray(bucket_ms, dtype=np.int64).reshape(-1)
    n = int(b.size)
    if n == 0:
        raise ValueError("cannot encode an empty block (n == 0)")
    tick_arr = np.asarray(tick_count)
    if tick_arr.dtype.kind not in "iu":
        if tick_arr.dtype.kind == "f" and bool(np.all(np.isfinite(tick_arr))) and bool(np.all(tick_arr == np.floor(tick_arr))):
            pass  # integral floats are accepted
        else:
            raise ValueError("tick_count must be integers")
    tk = tick_arr.astype(np.int64).reshape(-1)
    cols = [np.asarray(x, dtype=np.float64).reshape(-1) for x in (open_, high, low, close)]
    if any(c.size != n for c in cols) or tk.size != n:
        raise ValueError("all columns must have the same length")

    off = b - start
    if int(off[0]) < 0 or int(off[-1]) >= span:
        raise ValueError(f"bucket outside block {block_id} of {tf}s timeframe")
    if bool(np.any(off % step != 0)):
        raise ValueError(f"bucket not aligned to the {tf}s timeframe")
    if n > 1 and not bool(np.all(np.diff(b) > 0)):
        raise ValueError("buckets must be strictly increasing (unsorted or duplicate bucket)")

    o_i = scale_price(cols[0], d)
    h_i = scale_price(cols[1], d)
    l_i = scale_price(cols[2], d)
    c_i = scale_price(cols[3], d)

    slot = off // step
    first_open = int(o_i[0])
    prev_close = np.empty(n, dtype=np.int64)
    prev_close[0] = first_open
    prev_close[1:] = c_i[:-1]
    close_delta = c_i - prev_close
    open_delta = o_i - prev_close
    open_delta[0] = 0  # open[0] is the block anchor (first_open)
    up = h_i - np.maximum(o_i, c_i)
    down = np.minimum(o_i, c_i) - l_i

    columns = (slot, close_delta, open_delta, up, down, tk)
    codes = [_pick_dtype_code(c) for c in columns]
    parts = [struct.pack(_HEADER_FMT, *codes, n)]
    for code, col in zip(codes, columns):
        parts.append(col.astype(_DTYPES[code]).tobytes())
    raw = b"".join(parts)

    use_codec = default_codec() if codec is None else int(codec)
    data = _compress(raw, use_codec, level)

    return EncodedBlock(
        block_id=block_id,
        n=n,
        t_first_ms=int(b[0]),
        t_last_ms=int(b[-1]),
        min_low=int(l_i.min()),
        max_high=int(h_i.max()),
        first_open=first_open,
        last_close=int(c_i[-1]),
        tick_sum=int(tk.sum()),
        fmt=FMT_VERSION,
        codec=use_codec,
        data=data,
    )


# ---------------------------------------------------------------------------
# Decode
# ---------------------------------------------------------------------------

def decode_block_ints(tf_seconds, block_id, n, first_open, data, codec, fmt=FMT_VERSION) -> DecodedBlockInts:
    """Decode a block to scaled integer prices (no digits needed).

    ``n`` and ``first_open`` come from the row header. Raises
    BlockCorruptError if the payload is damaged or inconsistent with the
    header, CodecUnavailableError if the codec package is missing.
    """
    if int(fmt) != FMT_VERSION:
        raise BlockCorruptError(f"unsupported block format version: {fmt!r}")
    tf = int(tf_seconds)
    span = block_span_ms(tf)
    step = tf * 1000
    n = int(n)
    max_slots = span // step
    if not (1 <= n <= max_slots):
        raise BlockCorruptError(f"header n={n} is impossible for a {tf}s block")

    # Largest possible payload: header + 6 columns of int64.
    raw = _decompress(data, int(codec), _HEADER_SIZE + 6 * 8 * n)
    if len(raw) < _HEADER_SIZE:
        raise BlockCorruptError("payload shorter than its header")
    *codes, n_in = struct.unpack_from(_HEADER_FMT, raw, 0)
    if n_in != n:
        raise BlockCorruptError(f"payload n={n_in} does not match header n={n}")
    if any(c not in _DTYPES for c in codes):
        raise BlockCorruptError("unknown column dtype code")
    expected = _HEADER_SIZE + sum(_DTYPES[c].itemsize for c in codes) * n
    if len(raw) != expected:
        raise BlockCorruptError(f"payload size {len(raw)} != expected {expected}")

    pos = _HEADER_SIZE
    arrays = []
    for c in codes:
        dt = _DTYPES[c]
        arrays.append(np.frombuffer(raw, dtype=dt, count=n, offset=pos).astype(np.int64))
        pos += dt.itemsize * n
    slot, close_delta, open_delta, up, down, ticks = arrays

    if int(slot.min()) < 0 or int(slot.max()) >= max_slots or (n > 1 and not bool(np.all(np.diff(slot) > 0))):
        raise BlockCorruptError("slot column is not strictly increasing inside the block")

    first_open = int(first_open)
    close = first_open + np.cumsum(close_delta)
    prev_close = np.empty(n, dtype=np.int64)
    prev_close[0] = first_open
    prev_close[1:] = close[:-1]
    open_ = prev_close + open_delta  # open_delta[0] is 0 by construction
    open_[0] = first_open
    hi_base = np.maximum(open_, close)
    lo_base = np.minimum(open_, close)
    high = hi_base + up
    low = lo_base - down

    bucket = int(block_id) * span + slot * step
    return DecodedBlockInts(bucket, open_, high, low, close, ticks)


def decode_block(tf_seconds, block_id, digits, n, first_open, data, codec, fmt=FMT_VERSION) -> DecodedBlock:
    """Decode a block to float64 prices (see decode_block_ints)."""
    d = _check_digits(digits)
    r = decode_block_ints(tf_seconds, block_id, n, first_open, data, codec, fmt)
    return DecodedBlock(
        r.bucket_ms,
        unscale_price(r.open, d),
        unscale_price(r.high, d),
        unscale_price(r.low, d),
        unscale_price(r.close, d),
        r.tick_count,
    )


def decode_encoded(tf_seconds, digits, enc: EncodedBlock) -> DecodedBlock:
    """Convenience: decode straight from an EncodedBlock."""
    return decode_block(tf_seconds, enc.block_id, digits, enc.n, enc.first_open, enc.data, enc.codec, enc.fmt)
