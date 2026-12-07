"""Independently decompress the canonical Windows host and every added [Files] entry."""
import hashlib
import lzma
import mmap
import struct
import sys
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(here/"tools"))
from build import unpack_source
from extra_files import catalog
from installer_blocks import enc_header,read_block,locations
from paths import ROOT
installer=Path(sys.argv[1])
with tempfile.TemporaryDirectory() as temp:
    folder=Path(temp)
    unpack_source(installer,folder)
    host=(folder/"Sioni Song Studio.exe").read_bytes()
    assert host==(ROOT/"modified/Sioni Song Studio.exe").read_bytes()
    from ui_assets import toc,decompress
    assets=toc(host)
    def embedded(suffix):
        key=next(k for k in assets if k.endswith(suffix));off,length,_=assets[key];return decompress(host[off:off+length])
    from integrate import CSS,MAIN
    css=embedded(CSS);js=embedded(MAIN)
    assert b".sioni-training .training-state" in css and b"progress:indeterminate" in css
    assert all(token in js for token in (b"training-current-line", b"Gesamtfortschritt", b"Modelltraining", b"profile_bound", b"training-location", b"windowMaximize"))
    assert b"Sioni Window Caption" in css and b"--library-control-height" in css
    assert b"0.1.32" in js and b"settingsWorkspace" in js and b".sw-workspace" in css
    assert all(m in js for m in (b"mt-workspace",b"sioni-production-projects",b"@sioni-studio/",b".sionistudio",b"LUFS-I"))
    audio=embedded("lyric-align.worker-B36UrGBb.js")
    assert all(m in audio for m in (b"sioni-studio-capture",b"BS.1770",b"studioMaster"))
    assert all(term in css for term in (b".mt-monitor", b".mt-keyhelp", b".mt-timeline[data-zoomed]"))
    assert b"getFloatFrequencyData" in js and b"waterfall" in js
    assert b"mt-timeline" in css and b"sioni_studio_parts" in host
    assert b"@sioni-update/" in js and b"rabbitfiremediacreation/music-generator-desktop" not in js
    assert b"Inekai-de/Sioni-Song-Studio" in js

    assert b"Stable Audio" in (folder/"README.md").read_bytes()
with installer.open("rb") as file, mmap.mmap(file.fileno(),0,access=mmap.ACCESS_READ) as data:
    _,table=enc_header(data)
    header,next_block,_=read_block(data,table[6]+117)
    assert header.count("{app}\\Sioni Studio UI.exe".encode("utf-16le"))==1 # InstallDelete only
    delete_name="{app}\\Sioni Studio UI.exe".encode("utf-16le")
    end_name=header.index(delete_name)+len(delete_name)
    assert struct.unpack_from("<I",header,end_name+6*4+4)[0]==0x0a000000
    assert b"SioniMusicLearning.dll" in host and b"SioniMusicLearningVersion" in host
    assert b"SioniStudioCore.dll" in host
    records=locations(read_block(data,next_block)[0])
    count=0
    for name,expected in catalog().items():
        target=("{app}\\"+name.replace("/","\\")).encode("utf-16le")
        label=struct.pack("<I",len(target))+target
        assert header.count(label)==1,name
        index=struct.unpack_from("<I",header,header.index(label)+len(label)+109)[0]
        record=records[index]
        raw=expected.read_bytes()
        assert len(raw)==record[4] and hashlib.sha256(raw).digest()==record[6],name
        if index>=344:
            start=table[7]+record[2]
            assert data[start:start+4]==b"zlb\x1a"
            prop=data[start+4];size=(2|(prop&1))<<(prop//2+11)
            decoded=lzma.decompress(data[start+5:start+4+record[5]],format=lzma.FORMAT_RAW,filters=[{"id":lzma.FILTER_LZMA2,"dict_size":size}])
            assert decoded==raw,name
        count+=1
    print(f"Verified the canonical production host and all {count} additional Windows file entries, with {len(records)-344} new payload streams.")
