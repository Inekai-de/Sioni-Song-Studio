import hashlib,lzma,mmap,struct,zlib
from pathlib import Path
loc=struct.Struct('<iiqqqq32sQII B')
table=struct.Struct('<12sIqqIIqqII')
def crc(b):return zlib.crc32(b)&0xffffffff
def enc_header(b):
 p=b.find(b'rDlPtS\xcd\xe6\xd7{\x0b*')
 t=table.unpack_from(b,p); assert p>=0 and t[1]==2 and len(b)==t[2] and crc(b[p:p+60])==t[-1]
 return p,list(t)
def read_block(b,p):
 digest,n,z=struct.unpack_from('<IQB',b,p);assert crc(b[p+4:p+13])==digest and z==1
 end=p+13+n;raw=bytearray();i=p+13
 while i<end:
  valid,=struct.unpack_from('<I',b,i);part=b[i+4:min(i+4100,end)];assert part and valid==crc(part)
  raw.extend(part);i+=4+len(part)
 assert i==end
 prop=raw[0]; d,=struct.unpack_from('<I',raw,1)
 filt={'id':lzma.FILTER_LZMA1,'dict_size':d,'lc':prop%9,'lp':(prop//9)%5,'pb':prop//45}
 decoder=lzma.LZMADecompressor(format=lzma.FORMAT_RAW,filters=[filt])
 return decoder.decompress(bytes(raw[5:])),end,filt
def put_block(raw,filt):
 props=(filt['pb']*5+filt['lp'])*9+filt['lc']
 d=bytes([props])+struct.pack('<I',filt['dict_size'])+lzma.compress(raw,format=lzma.FORMAT_RAW,filters=[filt])
 grouped=bytearray()
 for i in range(0,len(d),4096):
  chunk=d[i:i+4096];grouped.extend(struct.pack('<I',crc(chunk))+chunk)
 h=struct.pack('<QB',len(grouped),1)
 return struct.pack('<I',crc(h))+h+grouped
def locations(raw):
 assert len(raw)%loc.size==0
 return [list(loc.unpack_from(raw,i)) for i in range(0,len(raw),loc.size)]
