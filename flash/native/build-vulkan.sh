#!/usr/bin/env bash
# Run from the project root on a cross-build host with the listed dependencies installed.
set -euo pipefail
: "${VULKAN_HEADER_DIR:?Path containing vulkan/ and spirv/}"
: "${VULKAN_IMPORT_LIB:?Path to MinGW libvulkan-1.a}"
: "${GLSLC:?Path to native glslc}"
mkdir -p build
git clone https://github.com/0xShug0/audio.cpp.git build/audio
git -C build/audio checkout --detach e6f39a4e4b7c5dc9e5cf832e0471b8ae1080302f
git -C build/audio apply "$PWD/native/ace-music.patch"
cmake -G Ninja -S build/audio -B build/win \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
  -DENGINE_ENABLE_CUDA=OFF -DAUDIOCPP_MODEL_SET=custom -DAUDIOCPP_MODELS=ace_music \
  -DAUDIOCPP_DEPLOYMENT_BUILD=ON -DAUDIOCPP_BUILD_SERVER_FRONTENDS=OFF \
  -DAUDIOCPP_BUILD_NATIVE_MODEL_MANAGER=OFF -DBUILD_SHARED_LIBS=OFF \
  -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
  -DCMAKE_C_COMPILER=x86_64-w64-mingw32-gcc-posix -DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-g++-posix \
  -DCMAKE_RC_COMPILER=x86_64-w64-mingw32-windres -DENGINE_ENABLE_NATIVE_CPU=OFF \
  -DENGINE_ENABLE_VULKAN=ON -DENGINE_ENABLE_OPENMP=OFF -DGGML_OPENMP=OFF \
  -DCMAKE_EXE_LINKER_FLAGS="-static -s" -DCMAKE_SHARED_LINKER_FLAGS="-static -s" \
  -DVulkan_LIBRARY="$VULKAN_IMPORT_LIB" -DVulkan_INCLUDE_DIR="$VULKAN_HEADER_DIR" -DVulkan_GLSLC_EXECUTABLE="$GLSLC"
python3 - <<'PY'
from pathlib import Path
src=Path('build/win/build.ninja')
s=src.read_text().splitlines()
for i,line in enumerate(s):
 if line.startswith("build ggml/src/ggml-vulkan/mul_mm.comp.cpp |"):
  assert "COMMAND =" in s[i+1]
  s[i+1]+=f' && python3 "{Path("tools/shaders.py").resolve()}" "{Path("build/win/ggml/src/ggml-vulkan/mul_mm.comp.cpp").resolve()}"'
src.write_text('\n'.join(s)+'\n')
PY
ninja -C build/win -j 3 audiocpp_cli
cp build/win/bin/audiocpp_cli.exe native/SioniAceFlash.exe
cp build/audio/model_specs/ace_music.json native/ace_music.json
