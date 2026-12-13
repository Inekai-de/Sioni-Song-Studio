import ctypes
import re
import struct


def sections(data):
    pe = struct.unpack_from("<I", data, 60)[0]
    count = struct.unpack_from("<H", data, pe + 6)[0]
    opt = struct.unpack_from("<H", data, pe + 20)[0]
    base = struct.unpack_from("<Q", data, pe + 48)[0]
    result = []
    for i in range(count):
        header = pe + 24 + opt + 40 * i
        name = bytes(data[header:header + 8]).rstrip(b"\0")
        _, address, raw_size, offset = struct.unpack_from("<4I", data, header + 8)
        result.append((name, base + address, raw_size, offset, header))
    return result


def toc(data):
    entries = {}
    spans = [s for s in sections(data) if s[0] in (b".rdata", b".sionui", b".sion018", b".sion019", b".sion010", b".sion011", b".sion012", b".sion013", b".sion014", b".flashui")]
    _, addr, size, off, _ = spans[0]
    for slot in range(off, off + size - 32, 8):
        kp, kl, bp, bl = struct.unpack_from("<4Q", data, slot)
        if not (1 < kl < 220 and addr <= kp <= addr + size - kl and bl > 0):
            continue
        name = bytes(data[off + kp - addr:off + kp - addr + kl])
        if not re.fullmatch(rb"/[A-Za-z0-9._/\-]+", name):
            continue
        for _, start, length, raw, _ in spans:
            if start <= bp <= start + length - bl:
                entries[name.decode()] = (raw + bp - start, bl, slot)
                break
    return entries


def decompress(raw):
    decoder = ctypes.CDLL("libbrotlidec.so.1").BrotliDecoderDecompress
    size = ctypes.c_size_t(max(1 << 20, len(raw) * 40))
    buf = ctypes.create_string_buffer(size.value)
    if decoder(len(raw), raw, ctypes.byref(size), buf) != 1:
        raise ValueError("Invalid embedded Brotli asset")
    return buf.raw[:size.value]


def compress(raw):
    encoder = ctypes.CDLL("libbrotlienc.so.1").BrotliEncoderCompress
    size = ctypes.c_size_t(len(raw) + 5000)
    buf = ctypes.create_string_buffer(size.value)
    if not encoder(11, 22, 1, len(raw), raw, ctypes.byref(size), buf):
        raise ValueError("Brotli encoding failed")
    packed = buf.raw[:size.value]
    assert decompress(packed) == raw
    return packed
