from pathlib import Path
import hashlib,sys,zipfile
from build import BASE_SHA,digestfile,ROOT
def archive(base,out):
    assert digestfile(base)==BASE_SHA
    files={'base/'+base.name:base}
    for path in sorted(ROOT.rglob('*')):
        key=path.relative_to(ROOT)
        if not path.is_file() or any(p in ['.git','__pycache__','node_modules','build','target','dist','base','screens'] for p in key.parts):continue
        if key.suffix in {'.zip','.pyc','.gguf'}:continue
        files[key.as_posix()]=path
    hashes=[]
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6)as z:
        prefix='Sioni-Song-Studio-0.1.40/'
        for key,path in files.items():
            hashes.append(digestfile(path)+'  '+key)
            z.write(path,prefix+key,compress_type=zipfile.ZIP_STORED if key.startswith("base/")else zipfile.ZIP_DEFLATED)
        z.writestr(prefix+'SHA256SUMS.txt','\n'.join(hashes)+'\n')
    with zipfile.ZipFile(out,'r')as z:
        assert z.testzip() is None
        for line in hashes:
            digest,key=line.split("  ",1)
            with z.open(prefix+key)as f:assert hashlib.file_digest(f,'sha256').hexdigest()==digest
    print(len(files),'project files verified, including the 0.1.37 binary base')
    print(out.name,out.stat().st_size,digestfile(out))
if __name__=='__main__':archive(Path(sys.argv[1]),Path(sys.argv[2]))
