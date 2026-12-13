"""Add the Flash UI assets and module to the private Song Studio application host."""
import struct,array
from pathlib import Path
from ui_assets import sections,toc,compress,decompress
from frontend import integrate

def align(v,n):return (v+n-1)//n*n
def checksum(data):
    a=array.array('H')
    a.frombytes(data)
    total=sum(a)
    while total>>16:total=(total&65535)+(total>>16)
    return total+len(data)

def version(data):
    assert data.count(bytes.fromhex('bd04effe'))==1
    v=data.index(bytes.fromhex('bd04effe'))
    assert struct.unpack_from('<4I',data,v+8)==(1,37<<16,1,37<<16)
    struct.pack_into('<4I',data,v+8,1,40<<16,1,40<<16)
    assert data.count('0.1.37'.encode('utf-16le'))==2
    data[:]=data.replace('0.1.37'.encode('utf-16le'),'0.1.40'.encode('utf-16le'))

def build_host(src,dest):
    old=(src/'Sioni Song Studio.exe').read_bytes()
    data=bytearray(old)
    pe=struct.unpack_from('<I',data,60)[0]
    opt=pe+24
    base=struct.unpack_from('<Q',data,opt+24)[0]
    va,fa=struct.unpack_from('<II',data,opt+32)
    assert struct.unpack_from('<II',data,opt+144)==(0,0),'unsigned private host required'
    assert data.count(b'0.1.37')==3
    data[:]=data.replace(b'0.1.37',b'0.1.40')
    version(data)
    def next_rva():return struct.unpack_from('<I',data,opt+56)[0]
    def append(name,chunk,flags):
        n=struct.unpack_from('<H',data,pe+6)[0]
        hd=opt+struct.unpack_from('<H',data,pe+20)[0]+n*40
        assert hd+40<=sections(data)[0][3] and data[hd:hd+40]==bytes(40)
        rva=next_rva()
        assert len(data)%fa==0 and rva%va==0
        size=align(len(chunk),fa)
        struct.pack_into('<8sIIIIIIHHI',data,hd,name,len(chunk),rva,size,len(data),0,0,0,0,flags)
        struct.pack_into('<H',data,pe+6,n+1)
        struct.pack_into('<I',data,opt+56,align(rva+len(chunk),va))
        struct.pack_into('<I',data,opt+8,struct.unpack_from('<I',data,opt+8)[0]+size)
        data.extend(chunk+bytes(size-len(chunk)))
        return rva
    original=toc(old)
    changes=integrate(src,dest)
    assert len(original)==23 and len(changes)==4
    blob=bytearray()
    for path,text in changes.items():
        start,size,slot=original['/'+path]
        packed=compress(text.encode())
        struct.pack_into('<QQ',data,slot+16,base+next_rva()+len(blob),len(packed))
        blob.extend(packed)
    append(b'.flashui',blob,0x40000040)
    directory=opt+120
    rva,ln=struct.unpack_from('<II',data,directory)
    owner=next(s for s in sections(data) if s[1]<=base+rva<s[1]+s[2])
    start=owner[3]+base+rva-owner[1]
    descriptors=data[start:start+ln]
    assert owner[0]==b'.sonilnk' and ln==740 and descriptors[-20:]==bytes(20)
    chunk=descriptors+bytes(20)
    rva=next_rva()
    def add(data,n):
        chunk.extend(bytes(-len(chunk)%n))
        loc=rva+len(chunk)
        chunk.extend(data)
        return loc
    name=add(b'SioniFlash.dll\0',1)
    sym=add(b'\0\0SioniFlashVersion\0',2)
    lookup=add(struct.pack('<QQ',sym,0),8)
    iat=add(struct.pack('<QQ',sym,0),8)
    struct.pack_into('<5I',chunk,ln-20,lookup,0,0,name,iat)
    struct.pack_into('<II',data,directory,append(b'.flalink',chunk,0xc0000040),ln+20)
    struct.pack_into('<I',data,opt+64,0)
    struct.pack_into('<I',data,opt+64,checksum(data))
    current=toc(data)
    assert current.keys()==original.keys()
    for file,(offset,n,slot) in current.items():
        if file[1:] in changes:assert decompress(bytes(data[offset:offset+n]))==changes[file[1:]].encode()
        else:assert old[offset:offset+n]==data[offset:offset+n]
    assert sections(data)[0][0]==b'.text'
    _,_,size,offset,_=sections(data)[0]
    assert old[offset:offset+size]==data[offset:offset+size]
    (dest/'Sioni Song Studio.exe').write_bytes(data)
    return bytes(data)

