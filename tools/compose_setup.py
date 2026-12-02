"""Build a resource-only revision of the exact, unsigned 0.1.8 Inno package."""
import array, hashlib, json, mmap,re,sys
from installer_blocks import *
from extra_files import add_entries,append_payload
from paths import ROOT as root, SOURCE
old=root/'current/Sioni-Song-Studio-0.1.8-Setup-Windows-x64.exe'
out=root/'modified/Sioni-Song-Studio-0.1.21-Setup-Windows-x64.exe'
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
def metadata_version(stub):
 pe=struct.unpack_from('<I',stub,60)[0];opt=pe+24
 assert struct.unpack_from('<II',stub,opt+112+8*4)==(0,0),'signed base installer'
 version=stub.find(bytes.fromhex('bd04effe'))
 assert struct.unpack_from('<4I',stub,version+8)==(1,8<<16,1,8<<16)
 for p in (version+12,version+20):struct.pack_into('<I',stub,p,21<<16)
 oldver='0.1.8.0 '.encode('utf-16le');newver='0.1.21.0'.encode('utf-16le')
 assert stub.count(oldver)==2 and len(oldver)==len(newver)
 stub=stub.replace(oldver,newver)
 struct.pack_into('<I',stub,opt+64,0)
 return stub,opt+64
def copyspan(src,dest,start,end):
 for p in range(start,end,4*1024**2): dest.write(src[p:min(p+4*1024**2,end)])
def update_setup_version(header):
 oldversion='0.1.8'.encode('utf-16le')
 newversion='0.1.21'.encode('utf-16le')
 assert header.count(oldversion)==4
 def field(text):
  raw=text.encode('utf-16le')
  return struct.pack('<I',len(raw))+raw
 for text,count in [('Sioni Song Studio 0.1.8 Beta',2),('0.1.8',1)]:
  original=field(text)
  assert header.count(original)==count
  header=header.replace(original,field(text.replace('0.1.8','0.1.21')))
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
def package():
 assert digestfile(old)=='993fb02d6eb461e0d6f497c2a5de82d666301cdfe4e92795e8e1042e01b800ce'
 with old.open('rb') as fin, mmap.mmap(fin.fileno(),0,access=mmap.ACCESS_READ) as src:
  tp,t=enc_header(src);base=t[7];h=t[6]
  setup,i,f1=read_block(src,h+117);data,end,f2=read_block(src,i);assert end==t[3]
  fl=locations(data);origin=[v.copy() for v in fl]
  assert len(fl)==344 and all(a[:2]==[0,0] and a[3]==0 for a in fl)
  setup,extras=add_entries(setup,fl)
  setup=update_setup_version(setup)
  release_notes=(SOURCE/'README.md').read_bytes().split(b'## Quellstand und Build',1)[0]
  readme=(root/'current/README.md').read_bytes()
  replacement={hashlib.sha256(readme).digest():release_notes + b'\n' + readme.replace(b'0.1.8',b'0.1.21'),hashlib.sha256((root/'current/Sioni Song Studio.exe').read_bytes()).digest():(root/'modified/Sioni Song Studio.exe').read_bytes()}
  original_manifest=(root/'current/ace-original-manifest.json').read_bytes()
  manifest=json.loads(original_manifest);engine_file=SOURCE/'studio/src-tauri/resources/engine/ace-server.exe';new_server=engine_file.read_bytes()
  original_server=bytes.fromhex(manifest['files']['ace-server.exe']);assert original_server.hex()=='c2bd9e82018d0ef4c5d2c497249d4a005f993ddc60c2fc0e4e50788c4a14d76d'
  replacement[original_server]=new_server
  manifest['files']['ace-server.exe']=hashlib.sha256(new_server).hexdigest()
  replacement[hashlib.sha256(original_manifest).digest()]=(json.dumps(manifest,indent=2)+'\n').encode()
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
     if rec[8:10]==[1,8<<16]:rec[9]=21<<16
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
if __name__=='__main__':package()
