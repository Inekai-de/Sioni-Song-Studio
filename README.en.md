# Sioni Song Studio

[Deutsch](README.md) · **English**

**[Download installer (EXE)](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe)** · [Project archive](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Projekt.zip) · [SHA-256](flash/SHA256SUMS.txt)

[![Version 0.1.40](https://img.shields.io/badge/Version-0.1.40-1469b8)](https://github.com/Inekai-de/Sioni-Song-Studio/releases/tag/sioni-v0.1.40) ![Windows x64](https://img.shields.io/badge/Windows-x64-155399) ![Languages](https://img.shields.io/badge/Languages-12-087966) [![MIT](https://img.shields.io/badge/License-MIT-6450ad)](LICENSE) [![Downloads](https://img.shields.io/github/downloads/Inekai-de/Sioni-Song-Studio/total?color=1469b8)](https://github.com/Inekai-de/Sioni-Song-Studio/releases)

Create songs with vocals or make an instrumental on your Windows PC. Sioni Song Studio combines a local music generator, a searchable library and a multitrack mixer. Finished recordings go straight into your library.

**12 interface languages**  
Deutsch · English · Español · Français · Italiano · Português · Polski · Türkçe · Русский · Українська · 日本語 · 中文

The Flash module is translated into German, English, Spanish, French, Italian and Portuguese. It uses English for the other six choices.

![The mixer and its waterfall display during playback](docs/screenshots/musikstudio-wasserfall.png)

## Your first song with 0.1.40

1. Install the Windows x64 release. In **Models & devices** (*Modelle & Geräte*), download [ACE Music](https://acemusic.ai) V1 Flash. Q8 is 6.77 GB and F16 is 10.3 GB. You can resume an interrupted download.
2. Select **ACE Music V1 Flash** in the generator. Describe the style, instruments and mood you want. Choose an instrumental or enable vocals. You can supply a title or let the studio suggest one.
3. For vocals, paste your lyrics or use an installed ACE-Step language model to draft them. The Auto, Male and Female settings are preferences. Flash does not accept a recording of your voice as a reference.
4. Generate the track locally using Vulkan. Flash saves a 48 kHz, 24-bit stereo WAV in the library. Open **Production** to arrange the track, remix it or separate stems. You can also load your own audio file.

## Organize and mix

- Search by title, mark favourites and group recordings by playlist or colour. Save your preferred model, language, voice and controls as a preset.
- Switch between waveform, waterfall, frequency spectrum and stereo views while listening. The selected clip and playback position stay in place.
- Adjust volume, pan and effects in the mixer. Compare the original with a noise reduction preview before applying the change. MP3 export offers 128, 192 and 320 kbit/s with embedded cover art.
- Check **About & Updates** for new releases. You can enable an automatic check at startup, at most once per day.

![Arrangement, waveform, clip settings and mixer](docs/screenshots/musikstudio-arrangement.webp)

## Source and model terms

The [Flash extension](flash) contains the Rust and interface sources, audio engine changes, tests and build instructions for 0.1.40. Packaging uses the prebuilt 0.1.37 core included in the **project archive** linked above. Older build instructions in this repository describe 0.1.32. See the [German guide and earlier versions](README.md) for recording, training, export and historical build details.

Sioni Song Studio builds on [Music Generator Desktop](https://github.com/rabbitfiremediacreation/music-generator-desktop). The modified upstream code under `studio/` is based on tag `daily-404`. Review the [upstream MIT license](LICENSE), [third-party notices](studio/THIRD_PARTY_NOTICES.md), [model terms](flash/third-party/LICENSE.txt) and [test report](flash/Pruefbericht.md).

## More from Sioni

[Sioni](https://sioni.de/) · [Forum](https://forum.sioni.de/) · [Sioni Mail Studio](https://github.com/Inekai-de/Sioni-Mail-Studio) · [Sioni Windows Toolkit Pro](https://github.com/Inekai-de/Sioni-Windows-Toolkit-Pro)
