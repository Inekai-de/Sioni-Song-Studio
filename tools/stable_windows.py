"""Bundle the pinned Vulkan SDK and a Unicode-aware standalone Stable Audio runner."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import urllib.request
import zipfile

STUDIO = Path(__file__).resolve().parents[1] / "studio"
REVISION = "61c7838baf1f7f34769b5b7bd369c0d78edf9535"
SDK_NAME = "audio-v0.9.5-lib-windows-x64-vulkan-portable.zip"
SDK_URL = "https://github.com/0xShug0/audio.cpp/releases/download/v0.9.5/" + SDK_NAME
SDK_HASH = "44b9cb3c07449045da6607a074fd6d4c87f23073cfde285459383e9f1f062405"
SPEC_HASH = "433dec2415fdd85f6685e6d982b801935b4cc5389232deb51949ccc978af9bf2"


def pinned(path, url, expected):
    def valid(file):
        with file.open("rb") as stream:
            return hashlib.file_digest(stream, "sha256").hexdigest() == expected
    if not path.is_file() or not valid(path):
        partial = path.with_suffix(".partial")
        urllib.request.urlretrieve(url, partial)
        if not valid(partial):
            raise ValueError(f"Digest mismatch for {path.name}")
        partial.replace(path)
    return path


def prepare(cache, compiler):
    cache.mkdir(parents=True, exist_ok=True)
    target = STUDIO / "src-tauri/resources/engine/providers/audio.cpp"
    spec = target / "model_specs"
    spec.mkdir(parents=True, exist_ok=True)
    pinned(spec / "stable_audio.json", f"https://raw.githubusercontent.com/0xShug0/audio.cpp/{REVISION}/model_specs/stable_audio.json", SPEC_HASH)
    sdk = pinned(cache / SDK_NAME, SDK_URL, SDK_HASH)
    work = cache / "stable-audio-sdk"
    work.mkdir(exist_ok=True)
    with zipfile.ZipFile(sdk) as archive:
        for name in archive.namelist():
            if name in ("include/audiocpp.h", "libs/audiocpp.lib"):
                archive.extract(name, work)
            elif name == "LICENSE" or (name.startswith("libs/") and name.endswith(".dll")):
                destination = target / ("LICENSE-audio.cpp.txt" if name == "LICENSE" else Path(name).name)
                with archive.open(name) as source, destination.open("wb") as output:
                    shutil.copyfileobj(source, output)
    runner = STUDIO / "scripts/desktop/audio-cpp-launcher.cpp"
    output = target / "audiocpp_cli.exe"
    if Path(compiler).stem.lower() in ("cl", "clang-cl"):
        args = ["/nologo", "/O2", "/EHsc", "/std:c++20", "/utf-8", "/DNOMINMAX", "/MT", "/I"+str(work/"include"), str(runner), str(work/"libs/audiocpp.lib"), "/Fe:"+str(output)]
    else:
        args = ["-O2", "-s", "-std=c++20", "-DNOMINMAX", "-municode", "-static", "-I"+str(work/"include"), str(runner), str(work/"libs/audiocpp.lib"), "-o", str(output)]
    subprocess.run([compiler, *args], check=True)
    module=target/"SioniStableAudio.dll"
    if Path(compiler).stem.lower() in ("cl","clang-cl"):
        shared=[v for v in args if not v.startswith("/Fe:")]+["/LD","/Fe:"+str(module)]
    else:
        shared=[v for v in args if v!="-municode"]
        shared[shared.index(str(output))]=str(module)
        shared.insert(0,"-shared")
    subprocess.run([compiler,*shared],check=True)


if __name__ == "__main__":
    arguments = argparse.ArgumentParser()
    arguments.add_argument("cache", type=Path)
    arguments.add_argument("--compiler", required=True)
    options = arguments.parse_args()
    prepare(options.cache.resolve(), options.compiler)
