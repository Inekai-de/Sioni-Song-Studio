"""Install the updated release assets in a read-only PE data section."""
from array import array
from paths import SOURCE
from studio_module import link_module
from voice_schema import bind_voice_schema
from version_resources import update_app_resources
import hashlib
import struct
from ui_assets import sections, toc, compress, decompress

APP_018_SHA = "a7ad8d4df1f4902d5bdaf3f95e053512495177173de9240b58d29da0b8bb06d0"


def aligned(n, alignment):
    return (n + alignment - 1) // alignment * alignment


def relocated_pointers(data, op, image_base, sec):
    rva, length = struct.unpack_from("<II", data, op + 112 + 5 * 8)
    section = next(s for s in sec if s[1] <= image_base + rva < s[1] + s[2])
    pos = section[3] + image_base + rva - section[1]
    end = pos + length
    result = set()
    while pos < end:
        page, count = struct.unpack_from("<II", data, pos)
        if count < 8 or pos + count > end:
            raise ValueError("Invalid base relocation block")
        for entry, in struct.iter_unpack("<H", data[pos+8:pos+count]):
            if entry >> 12 == 10:  # IMAGE_REL_BASED_DIR64
                result.add(page + (entry & 4095))
        pos += count
    return result


def set_version(data, sec, op, image_base):
    # The Rust formatting bytecode prefixes each literal with its byte length.
    old = b"\xc0\x24 version=0.1.8 build=local platform=\xc0\x06 arch=\xc0\x0c elapsed_ms=\xc0\x01\n\0"
    new = old.replace(b"\xc0\x24 version=0.1.8", b"\xc0\x25 version=0.1.29")
    assert data.count(old + b"\0\0") == 1
    at = data.index(old)
    data[at:at + len(new)] = new

    # The About command passes the release string as a pointer and byte length.
    at = 0x12f3130
    size_instruction = 0x276661
    assert data[at:at + 8] == b"0.1.8\0\0\0"
    assert data[size_instruction:size_instruction + 8] == bytes.fromhex("c744242005000000")
    data[at:at + 8] = b"0.1.29\0\0"
    struct.pack_into("<I", data, size_instruction + 4, 6)

    # Native bootstrap metadata also holds a static Rust string slice.
    assert data.count(b"title_modelversion0.1.8\0\0") == 1
    at = data.index(b"title_modelversion0.1.8") + len(b"title_modelversion")
    descriptor = 0x13dac38
    assert struct.unpack_from("<QQ", data, descriptor) == (0x1413dba2e, 5)
    data[at:at + 6] = b"0.1.29"
    struct.pack_into("<Q", data, descriptor + 8, 6)
    update_app_resources(data, sec, op, image_base)


def pack(root):
    data = bytearray((root / "current/Sioni Song Studio.exe").read_bytes())
    assert hashlib.sha256(data).hexdigest() == APP_018_SHA
    sec = sections(data)
    pe = struct.unpack_from("<I", data, 60)[0]
    op = pe + 24
    assert struct.unpack_from("<H", data, op)[0] == 0x20b
    assert struct.unpack_from("<II", data, op + 112 + 4 * 8) == (0, 0)
    image_base = struct.unpack_from("<Q", data, op + 24)[0]
    va_align, file_align = struct.unpack_from("<II", data, op + 32)
    slot = sec[-1][4] + 40
    assert slot + 40 <= min(s[3] for s in sec) and not any(data[slot:slot + 40])
    raw_start = aligned(len(data), file_align)
    va_start = aligned(max(addr - image_base + max(size, struct.unpack_from("<I", data, sh + 8)[0])
                           for _, addr, size, _, sh in sec), va_align)
    relocation = relocated_pointers(data, op, image_base, sec)
    rdata = next(s for s in sec if s[0] == b".rdata")
    entries = toc(data)
    assert len(entries) == 23
    expecting = {}
    payload = bytearray()
    changed = []
    for name, (offset, size, key) in entries.items():
        raw = (root / "ui-work" / name.lstrip("/")).read_bytes()
        expecting[name] = raw
        if raw == decompress(bytes(data[offset:offset + size])):
            continue
        pointer_va = rdata[1] - image_base + key + 16 - rdata[3]
        assert pointer_va in relocation
        content = compress(raw)
        struct.pack_into("<QQ", data, key + 16, image_base + va_start + len(payload), len(content))
        payload.extend(content)
        changed.append(name)
    assert set(changed) == {"/assets/lyric-align.worker-B36UrGBb.js","/index.html","/assets/main-aAWkFJBA.js","/assets/main-D7lcepap.js","/assets/main-0qzrkqjk.css","/assets/StudioHelp-mIP-TTBF.js","/help.html","/assets/help-ChbZNBzD.js","/assets/StudioHelp-CwSWAUYF.css"}
    start=data.index(b"SELECT *, (SELECT COUNT(*) FROM songs older")
    end=data.index(b" LIMIT -1 ",start)+len(b" LIMIT -1 ")
    query=(SOURCE/"native/library_query.sql").read_bytes().strip()
    if len(query)>end-start: raise ValueError("Song index query does not fit its original static slice")
    data[start:end]=query.ljust(end-start,b" ")
    schema = bind_voice_schema(data, sec, payload, image_base + va_start, SOURCE / "native/voice_profiles.sql")
    raw_size = aligned(len(payload), file_align)
    struct.pack_into("<8sIIIIIIHHI", data, slot, b".sion014", len(payload), va_start, raw_size, raw_start, 0, 0, 0, 0, 0x40000040)
    struct.pack_into("<H", data, pe + 6, len(sec) + 1)
    struct.pack_into("<I", data, op + 56, aligned(va_start + len(payload), va_align))
    init_data = struct.unpack_from("<I", data, op + 8)[0]
    struct.pack_into("<I", data, op + 8, init_data + raw_size)
    data.extend(bytes(raw_start-len(data)) + payload + bytes(raw_size-len(payload)))
    # Give the selected in-app tools a local frame. Both removed directives inherit
    # identical 'self' defaults. Script, font and connection access stay restricted.
    at=data.index(b"default-src 'self'; script-src 'self';")
    end=data.index(b"default-src 'self'; script-src 'self' 'unsafe-inline';",at+1)
    original=bytes(data[at:end])
    policy=original.replace(b"; script-src 'self'",b"").replace(b"; font-src 'self'",b"").replace(b"; ",b";")+b";frame-src 'self' http://127.0.0.1:*"
    assert len(policy)<=len(original)
    data[at:end]=policy.ljust(len(original),b" ")
    set_version(data, sec, op, image_base)
    link_module(data, sec, pe, op, image_base, aligned)
    struct.pack_into("<I", data, op + 64, 0)
    total = sum(array("H", data))
    while total >> 16:
        total = (total & 65535) + (total >> 16)
    struct.pack_into("<I", data, op + 64, total + len(data))
    assert bytes(data[raw_start + len(payload) - len(schema):raw_start + len(payload)]) == schema
    actual = toc(data)
    assert actual.keys() == expecting.keys()
    for name, (offset, size, _) in actual.items():
        assert decompress(bytes(data[offset:offset+size])) == expecting[name]
    dest = root / "modified/Sioni Song Studio.exe"
    dest.write_bytes(data)
    print(f"Verified {len(expecting)} embedded assets, {len(changed)} changed, app {hashlib.sha256(data).hexdigest()}", flush=True)
