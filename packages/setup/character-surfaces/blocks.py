"""Decode a single pinned UE block stream from texture or handle source bytes.

Only load from the shipped converter directory. The verified local decoder is
staged by packages/setup/character-grooms/decoder.mjs before isolated Python starts.
"""
import ctypes
from pathlib import Path
import struct
import sys


def require(condition):
    if not condition:
        raise ValueError("Unsupported package data")


def decoder():
    # The JS host verifies and stages the platform library in this directory.
    library = Path("decoder.dll" if sys.platform == "win32" else "decoder")
    decode = ctypes.CDLL(str(library.resolve())).OodleLZ_Decompress
    size, ptr, flag = ctypes.c_ssize_t, ctypes.c_void_p, ctypes.c_int
    decode.argtypes = [ptr, size, ptr, size, flag, flag, flag, ptr, size, ptr, ptr, ptr, size, flag]
    decode.restype = size
    return decode


def pixels_from_blocks(texture, decode):
    """Read a single block map and decode into a bounded, contiguous buffer."""
    start = texture.index(b"\xb7ucb")
    header = memoryview(texture)[start:]
    method, log_size, blocks, total, stored = struct.unpack_from(">B2xBIQQ", header, 8)
    require(0 < total <= 16 * 1024**2 and 64 <= stored <= len(header))
    if method == 0:
        require(stored == total + 64)
        return bytearray(header[64:stored])
    require(method == 3 and 12 <= log_size <= 23)
    stride = 1 << log_size
    require(blocks == (total + stride - 1) // stride)
    cursor = 64 + blocks * 4
    require(cursor <= stored)
    result = bytearray(total + 64)
    base = ctypes.addressof(ctypes.c_byte.from_buffer(result))
    for i, (size,) in enumerate(struct.iter_unpack(">I", header[64:cursor])):
        dest = i * stride
        needed = min(stride, total - dest)
        require(0 < size <= needed and cursor + size <= stored)
        chunk = header[cursor:cursor + size]
        cursor += size
        if size == needed:
            result[dest:dest + size] = chunk
        else:
            written = decode(bytes(chunk), size, base + dest, needed, 1, 1, 0, None, 0, None, None, None, 0, 3)
            require(written == needed)
    require(cursor == stored)
    return memoryview(result)[:total]
