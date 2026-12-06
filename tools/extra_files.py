"""Append normal Inno 7 [Files] entries using the verified base's regular-file flags."""
from pathlib import Path
import hashlib
import lzma
import struct
from paths import ROOT,SOURCE

def catalog():
    files={"SioniStudioCore.dll":ROOT/"modified/SioniStudioCore.dll"}
    files["SioniMusicLearning.dll"]=SOURCE/"vorgebaut/SioniMusicLearning.dll"
    engine=SOURCE/"studio/src-tauri/resources/engine"
    for path in sorted(engine.rglob("*")):
        if path.is_file() and path.name not in (".gitkeep",):files["Produktion/engine/"+path.relative_to(engine).as_posix()]=path
    for name in ("LICENSE","THIRD_PARTY_NOTICES.md"):
        files["Produktion/"+name]=SOURCE/"studio"/name
    return files

def add_entries(header,locations):
    raw=bytearray(header)
    counts=(4594,4598)
    assert tuple(struct.unpack_from("<I",raw,p)[0] for p in counts)==(346,344)
    def dest(name):
        field=("{app}\\"+name).encode("utf-16le");return struct.pack("<I",len(field))+field
    first=dest("README.md");following=dest("Sioni Song Studio.exe")
    at=raw.index(first);end=raw.index(following,at+len(first))
    template=raw[at+len(first):end]
    assert len(template)==141 and struct.unpack_from("<I",template,109)[0]==3
    known={row[6]:i for i,row in enumerate(locations) if i not in (3,4)}
    pending=[];entries=bytearray()
    for name,path in catalog().items():
        with path.open('rb') as f: digest=hashlib.file_digest(f,'sha256').digest()
        key=known.get(digest)
        if key is None:
            key=len(locations)+len(pending);known[digest]=key;pending.append((path,digest))
        props=bytearray(template);struct.pack_into("<I",props,109,key)
        entries+=dest(name.replace("/","\\"))+props
    struct.pack_into("<I",raw,counts[0],346+len(catalog()))
    struct.pack_into("<I",raw,counts[1],344+len(pending))
    # Remove the retired 0.1.12 window executable during the in-place upgrade.
    # This entry names one application file and never touches user data.
    delete_count=4614
    assert struct.unpack_from("<I",raw,delete_count)[0]==0
    run_name="{sys}\\icacls.exe".encode("utf-16le")
    run_first=struct.pack("<I",len(run_name))+run_name
    assert raw.count(run_first)==1
    delete_at=raw.index(run_first)
    # Inno skips a record with NTVersion=0 on every supported Windows version.
    version_data=bytes(raw[4634:4654])
    assert struct.unpack_from("<I",version_data,4)[0]==0x0a000000
    cleanup=dest("Sioni Studio UI.exe")+bytes(6*4)+version_data+bytes(1)
    raw[delete_at:delete_at]=cleanup
    struct.pack_into("<I",raw,delete_count,1)
    return bytes(raw[:at]+entries+raw[at:]),pending

def append_payload(dest,base,records,pending):
    for path,digest in pending:
        raw=path.read_bytes()
        assert hashlib.sha256(raw).digest()==digest
        rec=records[3].copy();rec[2]=dest.tell()-base;rec[4]=len(raw);rec[6]=digest
        prop=20
        filters=[{"id":lzma.FILTER_LZMA2,"dict_size":(2|(prop&1))<<(prop//2+11),"mode":lzma.MODE_FAST,"mf":lzma.MF_HC4,"nice_len":32}]
        content=bytes([prop])+lzma.compress(raw,format=lzma.FORMAT_RAW,filters=filters)
        rec[5]=len(content);rec[-1]=18
        dest.write(b"zlb\x1a"+content);records.append(rec)
