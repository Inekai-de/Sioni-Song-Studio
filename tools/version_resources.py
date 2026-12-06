"""Update Windows version information in the verified standalone release host."""
import struct


def align(value, boundary):
    return (value + boundary - 1) // boundary * boundary


def version_block(source, start=0):
    length, units, kind = struct.unpack_from("<HHH", source, start)
    end = start + length
    key_end = start + 6
    while source[key_end:key_end + 2] != b"\0\0":
        key_end += 2
    key = source[start + 6:key_end].decode("utf-16le")
    value_at = align(key_end + 2, 4)
    value_end = value_at + units * (2 if kind else 1)
    value = bytearray(source[value_at:value_end])
    if key in ("FileVersion", "ProductVersion"):
        assert value == "0.1.8\0".encode("utf-16le")
        value = "0.1.27\0".encode("utf-16le")
        units = len(value) // 2
    if key == "VS_VERSION_INFO":
        assert struct.unpack_from("<4I", value, 8) == (1, 8 << 16, 1, 8 << 16)
        for offset in (12, 20):
            struct.pack_into("<I", value, offset, 27 << 16)
    result = bytearray(source[start:value_at])
    result.extend(value)
    cursor = align(value_end, 4)
    while cursor < end:
        child_size = struct.unpack_from("<H", source, cursor)[0]
        assert child_size >= 8 and cursor + child_size <= end
        result.extend(bytes((-len(result)) % 4))
        result.extend(version_block(source, cursor))
        cursor = align(cursor + child_size, 4)
    struct.pack_into("<HH", result, 0, len(result), units)
    return result


def update_app_resources(data, sec, op, image_base):
    _, addr, size, start, header = next(s for s in sec if s[0] == b".rsrc")
    rva = addr - image_base
    directory = op + 112 + 2 * 8
    tree_rva, used = struct.unpack_from("<II", data, directory)
    assert tree_rva == rva and used == struct.unpack_from("<I", data, header + 8)[0]
    leaves = []

    def walk(pos, path):
        count = sum(struct.unpack_from("<HH", data, pos + 12))
        for i in range(count):
            key, target = struct.unpack_from("<II", data, pos + 16 + 8 * i)
            off = start + (target & 0x7fffffff)
            if target >> 31:
                walk(off, path + (key,))
            else:
                leaf_rva, length = struct.unpack_from("<II", data, off)
                leaves.append((path + (key,), off, start + leaf_rva - rva, length))

    walk(start, ())
    [(path, entry, at, length)] = [item for item in leaves if item[0][0] == 16]
    assert length == struct.unpack_from("<H", data, at)[0]
    updated = version_block(data[at:at + length])
    following = min(pos for _, _, pos, _ in leaves if pos > at)
    assert not any(data[at + length:following])
    shift = align(max(0, at + len(updated) - following), 8)
    assert used + shift <= size and not any(data[start + used:start + used + shift])
    assert all(entry_pos < at for _, entry_pos, _, _ in leaves)
    if shift:
        data[following + shift:start + used + shift] = data[following:start + used]
        for _, entry_pos, leaf_at, _ in leaves:
            if leaf_at >= following:
                struct.pack_into("<I", data, entry_pos, rva + leaf_at - start + shift)
    data[at:following + shift] = updated + bytes(following + shift - at - len(updated))
    struct.pack_into("<I", data, entry + 4, len(updated))
    struct.pack_into("<I", data, header + 8, used + shift)
    struct.pack_into("<I", data, directory + 4, used + shift)
