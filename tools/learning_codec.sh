#!/bin/sh
# Build the optional desktop decoder with audio-only FFmpeg demuxers and codecs.
set -eu
src=$1
prefix=$2
dest=$3
build=$4
mkdir -p "$build" "$dest"
cd "$build"
"$src/configure" --disable-all --disable-autodetect --disable-network --disable-debug --disable-doc --disable-x86asm --disable-shared --enable-static --enable-small --enable-cross-compile --target-os=mingw32 --arch=x86_64 --cross-prefix="$prefix" --enable-ffmpeg --enable-avutil --enable-avformat --enable-avcodec --enable-avfilter --enable-swresample --enable-protocol=file,pipe --enable-demuxer=aac,ac3,aiff,ape,asf,au,caf,dsf,dts,flac,matroska,mp3,mov,ogg,wav,wv,tta,mpc,mpc8,amr --enable-parser=aac,aac_latm,ac3,dca,flac,mpegaudio,opus,vorbis --enable-decoder='pcm_*,adpcm_*,mp3float,mp3adufloat,mp1float,mp2float,flac,vorbis,opus,aac,aac_latm,alac,ape,wavpack,wmav1,wmav2,wmapro,wmalossless,dca,ac3,eac3,dsd_lsbf,dsd_msbf,dsd_lsbf_planar,dsd_msbf_planar,tta,mpc7,mpc8,amrnb,amrwb' --enable-encoder=pcm_s16le --enable-muxer=wav --enable-filter=abuffer,abuffersink,aresample,aformat,atrim,anull
make -j4 ffmpeg.exe
cp ffmpeg.exe "$dest/ffmpeg.exe"
cp "$src/COPYING.LGPLv2.1" "$dest/COPYING.LGPLv2.1"
