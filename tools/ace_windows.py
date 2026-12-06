"""Build the resident ACE engine using the release's pinned upstream code and unmodified GGML ABI."""
import argparse, hashlib, json, os, re, shutil, subprocess, tarfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

ROOT=Path(__file__).resolve().parents[1]
DESKTOP=ROOT/'studio/scripts/desktop'
ENGINE=ROOT/'studio/src-tauri/resources/engine'


def unpack(archive, checksum, destination):
    with archive.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=checksum: raise ValueError(f'Unexpected archive: {archive}')
    destination.mkdir(parents=True,exist_ok=True)
    with tarfile.open(archive) as source:
        first=source.getmembers()[0].name.split('/')[0]
        for file in source.getmembers():
            if file.isfile():
                target=destination/Path(file.name).relative_to(first)
                target.parent.mkdir(parents=True,exist_ok=True)
                with source.extractfile(file) as data,target.open('wb') as out:shutil.copyfileobj(data,out)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ['work','ace','ggml','tools']:parser.add_argument(key,type=Path)
    parser.add_argument('--jobs',type=int,default=2)
    args=parser.parse_args(); work=args.work.resolve(); src=work/'source'; ggml=work/'ggml'; bin=args.tools.resolve(); build=work/'objects';build.mkdir(parents=True,exist_ok=True)
    unpack(args.ace,'d62529c6f7d07bf6fcd36511e8a238bf983d87b3b8cc64b2e7939f5fdbb20808',src)
    unpack(args.ggml,'51e43995eda10667fdc5826a9e2a8cfcb9981de92f8a54dca6618ee6bdb7ebb1',ggml)
    for patch in ['acestep-iterations-windows.patch','acestep-title-registry.patch','acestep-windows-unicode.patch','acestep-song-quality.patch']:
        subprocess.run(['git','apply',DESKTOP/'patches'/patch],cwd=src,check=True)
    learning=DESKTOP/'music-learning/ace'
    subprocess.run(['git','apply',learning/'lm-training.patch'],cwd=src,check=True)
    subprocess.run(['git','apply',learning/'progress.patch'],cwd=src,check=True)
    shutil.copyfile(learning/'sioni-training-progress.h',src/'src/sioni-training-progress.h')
    shutil.copyfile(learning/'sioni-music-gain.h',src/'src/sioni-music-gain.h')
    shutil.copyfile(learning/'ace-learn.cpp',src/'tools/ace-learn.cpp')
    for dest,name in [('src/desktop-generation-limits.h','engine-generation-limits.h'),('src/desktop-windows-paths.h','engine-windows-paths.h'),('tools/desktop-windows-cli.cpp','engine-windows-cli.cpp'),('src/ace-resident.h','ace-resident.h')]:shutil.copyfile(DESKTOP/name,src/dest)
    p=src/'tools/ace-server.cpp'; original=p.read_text();code=original
    def change(anchor, replacement):
        nonlocal code
        if code.count(anchor)!=1: raise ValueError(anchor)
        code=code.replace(anchor,replacement)
    change('#include "model-registry.h"','#include "ace-resident.h"\n#include "model-registry.h"')
    change('static bool g_keep_loaded = false;', 'static bool g_keep_loaded = false;\nstatic const char *sioni_preloaded = nullptr;')
    change('    // --models is required','    if (!resident_owner && models_dir) {\n        const char *backend=getenv("GGML_BACKEND");\n        int result=sioni_ace::serve(host,port,models_dir,(device && !_stricmp(device,"CPU")) || (backend && !_stricmp(backend,"CPU")));\n        if(result>=0)return result;\n    }\n    // --models is required')
    change('    const char * device       = nullptr;', '    const char * device       = nullptr;\n    bool resident_owner = false;')
    change('        } else if (!strcmp(argv[i], "--max-seq")', '        } else if (!strcmp(argv[i], "--sioni-owner")) {\n            resident_owner=true;\n        } else if (!strcmp(argv[i], "--sioni-preload") && i+1<argc) {\n            sioni_preloaded=argv[++i];\n        } else if (!strcmp(argv[i], "--max-seq")')
    anchor='g_store = store_create(g_keep_loaded ? EVICT_NEVER : EVICT_STRICT);'
    change(anchor,anchor+'''\n    if (sioni_preloaded) {
        const ModelEntry *model=registry_find(g_registry.dit,sioni_preloaded);
        if(!model || !g_keep_loaded) return 1;
        ModelKey key{};key.kind=MODEL_DIT;key.path=model->path;key.adapter_scale=1.0f;
        auto *weights=store_require_dit(g_store,key);
        if(!weights) return 1;
        store_release(g_store,weights);
        g_loaded_dit=model->name;
    }''')
    change('yyjson_mut_obj_add_str(doc, root, "version", ACE_VERSION);','yyjson_mut_obj_add_str(doc, root, "version", ACE_VERSION);\n    if(sioni_preloaded)yyjson_mut_obj_add_str(doc,root,"loaded_synth_model",sioni_preloaded);')
    p.write_text(code)
    (build/'version.h').write_text('#pragma once\n#define ACE_VERSION "6013134 Sioni 0.1.26"\n')
    raw=(src/'tools/public/index.html.gz').read_bytes();(build/'index.html.gz.hpp').write_text('unsigned char index_html_gz[]={'+','.join(map(str,raw))+'};\nunsigned int index_html_gz_len='+str(len(raw))+';\n')
    for name in ['ggml','ggml-base']:
        dll=ENGINE/(name+'.dll'); exports=subprocess.check_output([bin/'llvm-readobj','--coff-exports',dll],text=True)
        names=re.findall(r'^  Name: (\S+)$',exports,re.M);assert len(names)>10
        df=build/(name+'.def'); df.write_text('LIBRARY '+name+'.dll\nEXPORTS\n'+'\n'.join(names)+'\n')
        subprocess.run([bin/'x86_64-w64-mingw32-dlltool','-d',df,'-l',build/('lib'+name+'.a')],check=True)
    files=['vendor/yyjson/yyjson.c','vendor/cpp-httplib/httplib.cpp','src/request.cpp','src/model-store.cpp','src/pipeline-lm.cpp','src/pipeline-synth.cpp','src/pipeline-synth-ops.cpp','src/pipeline-understand.cpp','tools/desktop-windows-cli.cpp']
    def compile(file):
        cc=bin/('x86_64-w64-mingw32-gcc' if file.endswith('.c') else 'x86_64-w64-mingw32-g++');out=build/(Path(file).name+'.o');opts=[] if file.endswith('.c') else ['-std=c++17']
        # The pinned GGML DLLs use the 128-byte tensor names from ACE's CMakeLists.
        subprocess.run([cc,*opts,'-O2','-DNDEBUG','-DWIN32_LEAN_AND_MEAN','-DNOMINMAX','-D_WIN32_WINNT=0x0a00','-DGGML_SHARED','-DGGML_MAX_NAME=128','-Wno-deprecated-declarations',*['-I'+str(p) for p in (src,src/'src',src/'vendor/yyjson',src/'vendor/cpp-httplib',ggml/'include',build)],'-c',src/file,'-o',out],check=True);return out
    with ThreadPoolExecutor(max_workers=args.jobs) as executor:objects=list(executor.map(compile,files))
    manifest = ENGINE / 'VERSION.desktop.json'
    data = json.loads(manifest.read_text())
    for name in ('ace-server', 'ace-synth', 'ace-lm', 'ace-learn', 'ace-understand'):
        entry = compile('tools/' + name + '.cpp')
        executable = build / (name + '.exe')
        subprocess.run([bin/'x86_64-w64-mingw32-g++', '-static', '-s', '-municode',
                        '-Wl,--stack,8388608', *objects, entry, '-L'+str(build),
                        '-lggml', '-lggml-base', '-lws2_32', '-lcrypt32', '-liphlpapi',
                        '-lbcrypt', '-o', executable], check=True)
        shutil.copyfile(executable, ENGINE / executable.name)
        data['files'][executable.name] = hashlib.sha256(executable.read_bytes()).hexdigest()
    manifest.write_text(json.dumps(data, indent=2)+'\n')
if __name__=='__main__':main()
