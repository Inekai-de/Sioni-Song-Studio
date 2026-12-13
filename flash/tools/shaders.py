"""Re-encode the generated SPIR-V data as .incbin to bound GCC's peak memory on small build machines."""
from pathlib import Path
import re,sys
p=Path(sys.argv[1]).resolve()
b=p.with_suffix('.spvbin')
lines=['#include "ggml-vulkan-shaders.hpp"']
with p.open() as inp, b.open('wb') as out:
    for row in inp:
        match=re.fullmatch(r'const unsigned char (\w+)\[(\d+)\] = \{\s*',row)
        if not match:
            if row.startswith('const uint64_t '):lines.append(row.strip())
            continue
        name,size=match[1],int(match[2])
        start=out.tell()
        for row in inp:
            data=row.partition('}')[0].strip().rstrip(',')
            if data:out.write(bytes(int(s,16) for s in data.split(',')))
            if '}' in row:break
        assert out.tell()-start==size
        lines.append('asm(R"ASM(.section .rdata,"dr"\n.balign 16\n.globl '+name+'\n'+name+':\n.incbin "'+str(b)+'",'+str(start)+','+str(size)+'\n.text\n)ASM");')
assert len(lines)>100 and len(lines)%2
p.write_text('\n'.join(lines)+'\n')
