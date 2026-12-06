"""Link the Sioni runtime into the verified Sioni 0.1.8 host used by this build."""
import struct

def link_module(data, sections, pe, opt, image_base, align):
    section_alignment,file_alignment=struct.unpack_from("<II",data,opt+32)
    table=opt+112+8
    import_rva,import_size=struct.unpack_from("<II",data,table)
    owner=next(s for s in sections if s[1]<=image_base+import_rva<s[1]+s[2])
    start=owner[3]+image_base+import_rva-owner[1]
    descriptors=bytes(data[start:start+import_size])
    assert len(descriptors)==700 and descriptors[-20:]==bytes(20)
    n=struct.unpack_from("<H",data,pe+6)[0]
    header=opt+struct.unpack_from("<H",data,pe+20)[0]+n*40
    assert header+40<=min(s[3] for s in sections) and not any(data[header:header+40])
    rva=struct.unpack_from("<I",data,opt+56)[0]
    pos=align(len(data),file_alignment)
    chunk=bytearray(descriptors[:-20]+bytes(60))
    directory_length=len(chunk)
    chunk.extend(bytes(-len(chunk)%8))
    def add(blob):
        location=rva+len(chunk)
        chunk.extend(blob)
        return location
    for i,(library,entry) in enumerate(((b"SioniStudioCore.dll",b"SioniStudioModuleVersion"),(b"SioniMusicLearning.dll",b"SioniMusicLearningVersion"))):
        name=add(library+b"\0")
        chunk.extend(bytes(-len(chunk)%2))
        symbol=add(b"\0\0"+entry+b"\0")
        chunk.extend(bytes(-len(chunk)%8))
        lookup=add(struct.pack("<QQ",symbol,0))
        iat=add(struct.pack("<QQ",symbol,0))
        struct.pack_into("<5I",chunk,len(descriptors)-20+i*20,lookup,0,0,name,iat)
    size=align(len(chunk),file_alignment)
    struct.pack_into("<8sIIIIIIHHI",data,header,b".sonilnk",len(chunk),rva,size,pos,0,0,0,0,0xC0000040)
    struct.pack_into("<II",data,table,rva,directory_length)
    struct.pack_into("<H",data,pe+6,n+1)
    struct.pack_into("<I",data,opt+56,align(rva+len(chunk),section_alignment))
    struct.pack_into("<I",data,opt+8,struct.unpack_from("<I",data,opt+8)[0]+size)
    data.extend(bytes(pos-len(data))+chunk+bytes(size-len(chunk)))
