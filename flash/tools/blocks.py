"""Sioni Song Studio Inno 7 block writer, based on the private project tools."""
import array,hashlib,lzma,mmap,re,sys
from installer_blocks import *
from host import version
def digestfile(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def e8encode(source):
 d=bytearray(source); op=re.compile(b'[\xe8\xe9]')
 for a in range(0,len(d),65536):
  i=a; end=min(a+65536,len(d))-4
  while (hit:=op.search(d,i,end)):
   i=hit.start()+1
   if d[i+3] in (0,255):
    rel=int.from_bytes(d[i:i+3],'little')
    if rel&0x800000:d[i+3]^=255
    d[i:i+3]=((rel+i+4)&0xffffff).to_bytes(3,'little')
   i+=4
 return bytes(d)
def copyspan(src,dest,start,end):
 for p in range(start,end,4*1024**2): dest.write(src[p:min(p+4*1024**2,end)])
def update_setup_version(header):
 oldversion='0.1.37'.encode('utf-16le')
 newversion='0.1.40'.encode('utf-16le')
 assert header.count(oldversion)==4
 def field(text):
  raw=text.encode('utf-16le')
  return struct.pack('<I',len(raw))+raw
 for text,count in [('Sioni Song Studio 0.1.37 Beta',2),('0.1.37',1)]:
  original=field(text)
  assert header.count(original)==count
  header=header.replace(original,field(text.replace('0.1.37','0.1.40')))
 marker=b'Inno Setup Messages (6.5.0) (u)'
 assert header.count(marker)==1
 at=header.index(marker)
 count,size,inverted,checksum=struct.unpack_from('<4I',header,at+64)
 inner=header[at+80:at+size]
 assert count==281 and size==(~inverted&0xffffffff) and crc(inner)==checksum
 assert struct.unpack_from('<I',header,at-4)[0]==size and inner.count(oldversion)==1
 inner=inner.replace(oldversion,newversion)
 new_size=80+len(inner)
 return (header[:at-4]+struct.pack('<I',new_size)+header[at:at+64]+
         struct.pack('<4I',count,new_size,~new_size&0xffffffff,crc(inner))+inner+header[at+size:])

def append_payload(dest,base,records,pending):
    for path,digest in pending:
        raw=path.read_bytes()
        assert hashlib.sha256(raw).digest()==digest
        rec=records[3].copy();rec[2]=dest.tell()-base;rec[4]=len(raw);rec[6]=digest
        prop=22
        filters=[{"id":lzma.FILTER_LZMA2,"dict_size":(2|(prop&1))<<(prop//2+11),"mode":lzma.MODE_NORMAL,"mf":lzma.MF_BT4,"nice_len":64}]
        content=bytes([prop])+lzma.compress(raw,format=lzma.FORMAT_RAW,filters=filters)
        rec[5]=len(content);rec[-1]=18
        dest.write(b"zlb\x1a"+content);records.append(rec)

def metadata_version(stub):
    opt=struct.unpack_from("<I",stub,60)[0]+24
    assert struct.unpack_from('<II',stub,opt+144)==(0,0),'signed installer'
    version(stub)
    struct.pack_into('<I',stub,opt+64,0)
    return stub,opt+64
def add_entries(header,fl,files):
    def dest(name):
        blob=("{app}"+chr(92)+name.replace("/",chr(92))).encode("utf-16le")
        return struct.pack("<I",len(blob))+blob
    raw=bytearray(header)
    assert struct.unpack_from("<II",raw,4600)==(156,109)
    first=dest("README.md");following=dest("Sioni Song Studio.exe")
    at=raw.index(first);end=raw.index(following,at+len(first))
    template=raw[at+len(first):end]
    assert len(template)==141 and struct.unpack_from("<I",template,109)[0]==3
    entries=bytearray()
    pending=[]
    for name,file in files.items():
        assert file.is_file() and dest(name) not in raw
        digest=hashlib.sha256(file.read_bytes()).digest()
        props=bytearray(template)
        struct.pack_into("<I",props,109,len(fl)+len(pending))
        entries+=dest(name)+props
        pending.append((file,digest))
    struct.pack_into("<II",raw,4600,156+len(files),len(fl)+len(pending))
    return bytes(raw[:at]+entries+raw[at:]),pending

def package(old,out,readme,host,files):
 assert digestfile(old)=="ae4472aff27a6b709c6023e79fe4f5c2b0ea4d49162c8bd21012884d3fc1ff60"
 with old.open("rb") as fin, mmap.mmap(fin.fileno(),0,access=mmap.ACCESS_READ) as src:
  tp,t=enc_header(src);base=t[7];h=t[6]
  setup,i,f1=read_block(src,h+117);data,end,f2=read_block(src,i);assert end==t[3]
  fl=locations(data);origin=[v.copy() for v in fl]
  assert len(fl)==109 and all(a[:2]==[0,0] and a[3]==0 for a in fl)
  replacement={fl[3][6]:readme,fl[4][6]:host}
  setup,extras=add_entries(setup,fl,files)
  setup=update_setup_version(setup)
  old_end=base;delta=0;seen=0;stub,checkpos=metadata_version(bytearray(src[:base]))
  with out.open('w+b') as dest:
   dest.write(stub)
   for idx,rec in enumerate(fl):
    start=base+rec[2]; last=start+4+rec[5]
    assert src[start:start+4]==b'zlb\x1a' and start>=old_end
    rec[2]+=delta
    if rec[6] in replacement:
     copyspan(src,dest,old_end,start);raw=replacement[rec[6]];payload=e8encode(raw) if rec[-1]&4 else raw;prop=src[start+4]
     filters=[{'id':lzma.FILTER_LZMA2,'dict_size':(2|(prop&1))<<(prop//2+11),'mode':lzma.MODE_FAST,'mf':lzma.MF_HC4,'nice_len':32}]
     compressed=bytes([prop])+lzma.compress(payload,format=lzma.FORMAT_RAW,filters=filters)
     dest.write(b'zlb\x1a'+compressed);delta+=len(compressed)-rec[5]
     old_end=last;rec[4]=len(raw);rec[5]=len(compressed);rec[6]=hashlib.sha256(raw).digest()
     if rec[8:10]==[1,37<<16]:rec[9]=40<<16
     seen+=1
   assert seen==len(replacement)
   copyspan(src,dest,old_end,h);append_payload(dest,base,fl,extras);t[6]=dest.tell();dest.write(src[h:h+117])
   dest.write(put_block(setup,f1));dest.write(put_block(b''.join(loc.pack(*r) for r in fl),f2))
   new_core=dest.tell();copyspan(src,dest,t[3],len(src));t[3]=new_core;t[2]=dest.tell()
   t[-1]=crc(table.pack(*t)[:-4]);dest.seek(tp);dest.write(table.pack(*t));dest.flush()
   with mmap.mmap(dest.fileno(),0,access=mmap.ACCESS_READ) as new:
    _,check=enc_header(new); ns,blockend,_=read_block(new,check[6]+117);nd,core,_=read_block(new,blockend)
    assert ns==setup and locations(nd)==fl and core==new_core
    assert new[new_core:]==src[end:]
    for prev,post in zip(origin,fl):
     if prev[6]==post[6]:
      aa=base+prev[2];bb=base+post[2];ln=prev[5]+4
      for k in range(0,ln,2**20):assert src[aa+k:aa+min(k+2**20,ln)]==new[bb+k:bb+min(k+2**20,ln)]
   # PE image checksum includes the complete overlay and the loader table.
   dest.seek(0)
   total=0
   while chunk:=dest.read(4*1024**2):
    v=array.array('H');v.frombytes(chunk if len(chunk)%2==0 else chunk+b'\0');total+=sum(v)
   while total>>16:total=(total&0xffff)+(total>>16)
   dest.seek(checkpos);dest.write(struct.pack('<I',check[2]+total))
 print('Verified original installer code and all',len(origin)-seen,'unchanged payload streams;',len(extras),'new payload streams')
 print(out.name,out.stat().st_size,digestfile(out))
