"""Link the extended SQLite schema asset into the known Windows host."""
import struct
from pathlib import Path

def bind_voice_schema(data, sections, payload, payload_va, source):
    # The 0.1.8 Rust host passes include_str!("schema.sql") as a static slice
    # to rusqlite::Connection::execute_batch. Only that asset address and
    # length change. Refuse to build against a different native host.
    text = next(s for s in sections if s[0] == b".text")
    rdata = next(s for s in sections if s[0] == b".rdata")
    start = data.index(b"PRAGMA journal_mode=WAL;\nCREATE TABLE IF NOT EXISTS songs (")
    end = data.index(b"PRAGMA table_info(songs)", start)
    old = bytes(data[start:end])
    assert len(old) == 1115
    site = 0x23af72
    assert data[site:site+3] == bytes.fromhex("4c8d05")
    assert data[site+7:site+14] == bytes.fromhex("488d4c243041b9")
    ip = text[1] + site - text[3] + 7
    assert ip + struct.unpack_from("<i", data, site+3)[0] == rdata[1] + start - rdata[3]
    assert struct.unpack_from("<I",data,site+14)[0] == len(old)
    schema = old + Path(source).read_bytes() + Path(source).with_name("production_queue.sql").read_bytes() + Path(source).with_name("library_pages.sql").read_bytes() + Path(source).with_name("music_learning.sql").read_bytes() + Path(source).with_name("arranger.sql").read_bytes()
    struct.pack_into("<i",data,site+3,payload_va + len(payload) - ip)
    struct.pack_into("<I",data,site+14,len(schema))
    payload.extend(schema)
    return schema
