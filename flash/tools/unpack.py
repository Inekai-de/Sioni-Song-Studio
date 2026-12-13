import hashlib,lzma,mmap,sys
from pathlib import Path
from installer_blocks import enc_header,locations,read_block
from ui_assets import toc,decompress,sections
def unpack_source(source: Path, stage: Path, files=None) -> None:
    import re
    with source.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        _, header = enc_header(data)
        _, next_block, _ = read_block(data, header[6] + 117)
        records = locations(read_block(data, next_block)[0])
        for index, name in files or [(3, "README.md"), (4, "Sioni Song Studio.exe"), (88,"SioniStudioCore.dll")]:
            record = records[index]
            offset = header[7] + record[2]
            if data[offset:offset + 4] != b"zlb\x1a":
                raise ValueError("Unexpected file record")
            prop = data[offset + 4]
            size = (2 | (prop & 1)) << (prop // 2 + 11)
            content = bytearray(lzma.decompress(
                data[offset + 5:offset + 4 + record[5]],
                format=lzma.FORMAT_RAW,
                filters=[{"id": lzma.FILTER_LZMA2, "dict_size": size}],
            ))
            if record[-1] & 4:
                # Reverse Inno Setup's per-64-KiB relative-address filter.
                opcodes = re.compile(b"[\xe8\xe9]")
                for start in range(0, len(content), 65536):
                    cursor = start
                    limit = min(start + 65536, len(content)) - 4
                    while hit := opcodes.search(content, cursor, limit):
                        cursor = hit.start() + 1
                        if content[cursor + 3] in (0, 255):
                            original = int.from_bytes(content[cursor:cursor + 3], "little")
                            relative = (original - cursor - 4) & 0xffffff
                            if relative & 0x800000:
                                content[cursor + 3] ^= 255
                            content[cursor:cursor + 3] = relative.to_bytes(3, "little")
                        cursor += 4
            if hashlib.sha256(content).digest() != record[6]:
                raise ValueError(f"{name} differs from the release manifest")
            (stage / name).write_bytes(content)



if __name__=="__main__":
 stage=Path(sys.argv[2])
 stage.mkdir(exist_ok=True,parents=True)
 unpack_source(Path(sys.argv[1]),stage)
 exe=(stage/'Sioni Song Studio.exe').read_bytes()
 for file,(a,n,t) in toc(exe).items():
  to=stage/file[1:]
  to.parent.mkdir(exist_ok=True,parents=True)
  to.write_bytes(decompress(exe[a:a+n]))
 print(len(toc(exe)),sections(exe)[-4:])
