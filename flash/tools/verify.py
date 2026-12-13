"""Independent checks after packaging. Requires pefile."""
from pathlib import Path
import tempfile,mmap,sys,struct,hashlib,lzma,array
import pefile
from installer_blocks import enc_header,read_block,locations
from unpack import unpack_source
from ui_assets import sections,toc
from build import payload,HOST

def image_info(path):
    pe=pefile.PE(str(path),fast_load=True)
    pe.parse_data_directories(directories=[0,1,2])
    assert pe.FILE_HEADER.Machine==0x8664
    deps={e.dll.decode('ascii').lower():[s.name for s in e.imports] for e in pe.DIRECTORY_ENTRY_IMPORT}
    if path.name==HOST:
        assert deps["sioniflash.dll"]==[b"SioniFlashVersion"]
        assert 'sionistudiocore.dll' in deps and 'sionimusiclearning.dll' in deps
        assert pe.VS_FIXEDFILEINFO[0].FileVersionLS==40<<16
        assert len(toc(path.read_bytes()))==23
        assert len(pe.sections)==13
    elif path.suffix=='.dll':
        assert {b'DllMain',b'SioniFlashVersion'}<={s.name for s in pe.DIRECTORY_ENTRY_EXPORT.symbols}
    else:assert set(deps)=={'msvcrt.dll','vulkan-1.dll','kernel32.dll','advapi32.dll'}
    print('PE64 verified',path.name,len(deps),'imports',len(pe.get_warnings()),'warnings')
    pe.close()

def check(setup,installed):
    with setup.open("rb")as f,mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ) as data:
        _,t=enc_header(data)
        h,p,_=read_block(data,t[6]+117)
        records=locations(read_block(data,p)[0])
        assert len(records)==109+len(payload())
        assert struct.unpack_from('<II',h,4600)==(156+len(payload()),len(records))
        for n,name in enumerate(payload()):
            blob=('{app}\\'+name.replace('/','\\')).encode('utf-16le')
            assert h.count(blob)==1
            assert struct.unpack_from('<I',h,h.index(blob)+len(blob)+109)[0]==109+n
        assert h.count('0.1.40'.encode('utf-16le'))==4
        pe_header=struct.unpack_from('<I',data,60)[0]
        ch=pe_header+24+64
        total=0
        for start in range(0,len(data),1024*1024):
            chunk=bytearray(data[start:start+1024*1024])
            if not start: chunk[ch:ch+4]=bytes(4)
            if len(chunk)%2:chunk.append(0)
            a=array.array('H');a.frombytes(chunk);total+=sum(a)
        while total>>16:total=(total&65535)+(total>>16)
        assert len(data)+total==struct.unpack_from('<I',data,ch)[0]
        with tempfile.TemporaryDirectory() as test:
            for n,r in enumerate(records):
                if r[-1]&4:
                    unpack_source(setup,Path(test),[(n,'filtered.bin')])
                else:
                    a=t[7]+r[2]
                    assert data[a:a+4]==b'zlb\x1a'
                    prop=data[a+4]
                    size=(2|(prop&1))<<(prop//2+11)
                    decoder=lzma.LZMADecompressor(format=lzma.FORMAT_RAW,filters=[{"id":lzma.FILTER_LZMA2,"dict_size":size}])
                    hash=hashlib.sha256()
                    count=0
                    end=a+4+r[5]
                    for pos in range(a+5,end,65536):
                        piece=decoder.decompress(data[pos:min(pos+65536,end)])
                        hash.update(piece);count+=len(piece)
                    assert decoder.eof and hash.digest()==r[6] and count==r[4],n
    print(len(records),'Inno payload streams OK, length, checksums and SHA-256 verified')
    for f in [installed/HOST,installed/'SioniFlash.dll',installed/'Produktion/engine/providers/ace-flash/SioniAceFlash.exe']:image_info(f)
if __name__=="__main__":check(Path(sys.argv[1]),Path(sys.argv[2]))
