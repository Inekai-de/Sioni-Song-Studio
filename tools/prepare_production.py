"""Prepare the pinned Windows music engines and their complete license inventory."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import urllib.request
import zipfile

RELEASE = "https://github.com/rabbitfiremediacreation/music-generator-desktop/releases/download/daily-404/"
ARCHIVES = {
    "Music-Generator-0.3.0-windows-x64.zip": "eebca193a5b0756b7eb184274585bf01aacbdbcf8e284787e09b2ba6d66723ec",
    "Music-Generator-Engine-ace-step-0.3.0-windows-x64.zip": "232160c8ce529e417d5a77459681526ffb5fa1bb1690f29828c1e00d42940d11",
}
def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()
def prepare(cache, studio):
    cache.mkdir(parents=True,exist_ok=True)
    root=studio/"src-tauri/resources/engine"
    root.mkdir(parents=True,exist_ok=True)
    for name,pin in ARCHIVES.items():
        archive=cache/name
        if not archive.is_file():
            temporary=archive.with_suffix(".partial")
            urllib.request.urlretrieve(RELEASE+name,temporary)
            if digest(temporary)!=pin: raise ValueError(f"Unexpected download: {name}")
            temporary.replace(archive)
        if digest(archive)!=pin: raise ValueError(f"Invalid digest: {name}")
        with zipfile.ZipFile(archive) as source:
            for info in source.infolist():
                parts=Path(info.filename).parts
                if "engine" not in parts or info.is_dir(): continue
                relative=Path(*parts[parts.index("engine")+1:])
                if ".." in relative.parts or relative.is_absolute(): raise ValueError(relative)
                dest=root/relative
                dest.parent.mkdir(parents=True,exist_ok=True)
                with source.open(info) as inp, dest.open("wb") as out: shutil.copyfileobj(inp,out)
    revision=json.loads((studio/'models/manifest.json').read_text())['engines']['windows']['revision']
    manifest={"platform":"windows","arch":"x64","revision":revision,"files":{p.relative_to(root).as_posix():digest(p) for p in sorted(root.rglob('*')) if p.is_file() and "providers" not in p.relative_to(root).parts and p.name not in ('.gitkeep','VERSION.desktop.json')}}
    (root/'VERSION.desktop.json').write_text(json.dumps(manifest,indent=2)+'\n')

if __name__=="__main__": prepare(Path(sys.argv[1]),Path(__file__).resolve().parents[1]/"studio")
