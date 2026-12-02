"""Reproduce the 0.1.21 release from its verified base installer on Linux x64."""
import argparse
import hashlib
import lzma
import mmap
import os
from pathlib import Path
import shutil
import sys

from installer_blocks import enc_header, locations, read_block
from pack_ui import pack
from integrate import integrate
from paths import ROOT, FRONTEND
from compose_setup import package
from ui_assets import decompress, toc

BASE_SHA = "993fb02d6eb461e0d6f497c2a5de82d666301cdfe4e92795e8e1042e01b800ce"


def checked_copy(source: Path, target: Path) -> None:
    with source.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != BASE_SHA:
            raise ValueError("Expected the original Sioni Song Studio 0.1.8 installer")
    if not target.exists() or not source.samefile(target):
        shutil.copyfile(source, target)


def unpack_source(source: Path, stage: Path) -> None:
    import re
    with source.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        _, header = enc_header(data)
        _, next_block, _ = read_block(data, header[6] + 117)
        records = locations(read_block(data, next_block)[0])
        for index, name in [(3, "README.md"), (4, "Sioni Song Studio.exe"), (46,"ace-original-manifest.json")]:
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


def main() -> None:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base",type=Path)
    parser.add_argument("--studio-module",type=Path,required=True)
    args=parser.parse_args()
    engine=FRONTEND.parent/"studio/src-tauri/resources/engine"
    for name in ("ace-synth.exe","title/SioniSongTitle.dll","duration/SioniSongFit.dll","providers/audio.cpp/audiocpp_cli.exe","providers/audio.cpp/audiocpp.dll","providers/audio.cpp/SioniStableAudio.dll","providers/audio.cpp/model_specs/stable_audio.json"):
        if not (engine/name).is_file(): parser.error(f"Required engine resource missing: {name}")
    with args.studio_module.open("rb") as native:
        if native.read(2)!=b"MZ": parser.error("Expected a compiled Windows production host")
        panels = FRONTEND.parent/"studio/src-tauri/resources/panels"
        with mmap.mmap(native.fileno(),0,access=mmap.ACCESS_READ) as module:
            for name in ("panel.js", "panel.css"):
                if module.find((panels/name).read_bytes()) < 0:
                    parser.error(f"The Windows module embeds an older {name}. Rebuild it with the current production panel.")
    root = ROOT
    root.mkdir(parents=True,exist_ok=True)
    (root / "modified").mkdir(exist_ok=True)
    stage = root / "current"
    stage.mkdir(exist_ok=True)
    source = stage / "Sioni-Song-Studio-0.1.8-Setup-Windows-x64.exe"
    checked_copy(args.base, source)
    host=root/"modified/SioniStudioCore.dll"
    if not host.exists() or not args.studio_module.samefile(host):shutil.copyfile(args.studio_module,host)
    unpack_source(source, stage)
    executable = (stage / "Sioni Song Studio.exe").read_bytes()
    for key, (offset, length, _) in toc(executable).items():
        dest = root / "ui-base" / key.lstrip("/")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(decompress(executable[offset:offset + length]))
    integrate(root, FRONTEND)
    pack(root)
    package()


if __name__ == "__main__":
    main()
