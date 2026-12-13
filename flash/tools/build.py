"""Assemble the private 0.1.40 installer from 0.1.37 and verify the host and new payloads."""
from pathlib import Path
import argparse,hashlib,sys
from blocks import package,digestfile
from host import build_host
from unpack import unpack_source,toc,decompress
from frontend import ROOT
BASE_SHA="ae4472aff27a6b709c6023e79fe4f5c2b0ea4d49162c8bd21012884d3fc1ff60"
NAME="Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe"
HOST="Sioni Song Studio.exe"
def payload():
    engine='Produktion/engine/providers/ace-flash/'
    files={"SioniFlash.dll":ROOT/'native/SioniFlash.dll',engine+'SioniAceFlash.exe':ROOT/'native/SioniAceFlash.exe', engine+'model_specs/ace_music.json':ROOT/'native/ace_music.json'}
    for p in sorted((ROOT/'third-party').glob("*.txt")):
        files[engine+'licenses/'+p.name]=p
    return files

def build(base,work,out):
    assert digestfile(base)==BASE_SHA
    files=payload()
    old=work/'0.1.37';new=work/'0.1.40'
    old.mkdir(parents=True,exist_ok=True)
    unpack_source(base,old,[(3,"README.md"),(4,HOST)])
    data=(old/HOST).read_bytes()
    for path,(a,n,t) in toc(data).items():
        to=old/path[1:];to.parent.mkdir(exist_ok=True,parents=True)
        to.write_bytes(decompress(data[a:a+n]))
    host=build_host(old,new)
    print("23 application assets verified",flush=True)
    notes=(ROOT/'notes.md').read_bytes()+b'\n'+(old/'README.md').read_bytes().split(b'\n',1)[1]
    out.mkdir(exist_ok=True,parents=True)
    target=out/NAME
    package(base,target,notes,host,files)
    test=work/'installed'
    test.mkdir(exist_ok=True,parents=True)
    entries=[(3,"README.md"),(4,HOST)]+[(109+i,n)for i,n in enumerate(files)]
    for _,name in entries:(test/name).parent.mkdir(parents=True,exist_ok=True)
    unpack_source(target,test,entries)
    assert (test/HOST).read_bytes()==host and (test/"README.md").read_bytes()==notes
    for name,file in files.items():assert digestfile(test/name)==digestfile(file)
    for path,(a,n,t) in toc(host).items():
        to=test/path[1:];to.parent.mkdir(exist_ok=True,parents=True)
        to.write_bytes(decompress(host[a:a+n]))
        assert (new/path[1:]).read_bytes()==to.read_bytes()
    print('Host, notes, '+str(len(files))+' new files and installed UI verified')
if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument("base",type=Path)
    args.add_argument("--out",type=Path,default=ROOT/'dist')
    args.add_argument("--work",type=Path,default=ROOT/'build')
    a=args.parse_args()
    build(a.base,a.work,a.out)
