# Sioni Song Studio 0.1.40

Flash-Erweiterung für Windows x64. Zur Installation genügt die Setup-EXE. Die Flash-Modelle kannst du separat unter **Modelle & Geräte** auswählen.

[Releases](https://github.com/Inekai-de/Sioni-Song-Studio/releases) · [Prüfsummen](SHA256SUMS.txt) · [Prüfbericht](Pruefbericht.md)

Das Projektarchiv enthält die drei [binären Build-Eingaben](build-inputs.sha256) in den Ordnern `base` und `native`. Beim Bauen aus Git müssen diese Dateien an denselben Pfaden im Verzeichnis `flash` liegen. Die von GitHub automatisch erzeugten Quellarchive enthalten diese Binärdateien nicht. Im Projektarchiv und in der installierten Hilfe bezeichnet „Privater Windows-Teststand“ den Ursprung des unverändert übernommenen Pakets.

## Herkunft

Grundlage ist das Installationspaket 0.1.37 mit der SHA-256-Summe ae4472aff27a6b709c6023e79fe4f5c2b0ea4d49162c8bd21012884d3fc1ff60. Für den bisherigen 0.1.37-Kern liegt kein vollständiger Quellbaum vor. Der Paketbau übernimmt diesen Kern aus dem geprüften Basissetup. Die Version 0.1.35 dient ausschließlich als Herkunft einiger Verpackungs- und Testhilfen. Ihre Programmdateien ersetzen keine Dateien von 0.1.37.

Der Code im vorherigen Host und die vorhandenen Produktionsmodule bleiben erhalten. Die Erweiterung ergänzt eine Importtabelle, Anwendungsressourcen, Versionsangaben und die Dateien für Flash. Die Paketwerkzeuge prüfen die Basis vor dem Bau und vergleichen die weiterverwendeten Installationsdaten byteweise.

## Titel und Gesang in 0.1.40

Die Erweiterung verwendet die bereits ausgelieferten Programme im Ordner Produktion/engine. Für Texte ruft sie ace-lm.exe im Modus inspire mit dem Gerät Vulkan0 auf. Das Textprogramm beendet sich vor dem Start der Flash-Musikberechnung. Es liefert die Lyrics. Seine generierte Musikbeschreibung und seine Zeitvorgabe werden nicht übernommen. Die automatische Ziellänge berücksichtigt die erzeugten Zeilen. Eine feste Vorgabe bleibt bestehen.

Für leere Titelfelder ruft die Erweiterung das bestehende title/music-title.exe mit dem geprüften lokalen Modell Qwen3-0.6B-Q8_0.gguf in einem separaten Prozess mit niedriger Priorität auf. Dieses kleine Hilfsprogramm verwendet wie bisher die CPU. Die Musiksynthese läuft parallel auf Vulkan und wartet nicht auf den Titel. Die Quellen der Erweiterung stehen in src/titles.rs, src/lyrics.rs, src/render.rs und frontend. Die ältere Basis liefert die beiden Hilfsprogramme und deren Lizenzhinweise. Die Stimmwahl steuert die Textbeschreibung der Musik und garantiert keine bestimmte Stimme.

## Erneut bauen

Alle Befehle im Verzeichnis `flash` oder im entpackten Projektordner ausführen. Beim Einsatz der vorgebauten Module zuerst die drei Eingaben mit `sha256sum -c build-inputs.sha256` prüfen.

Der Zusammenbau nutzt unter Linux x64 Python 3.12 mit libbrotli, Node und npm. Zum Wiederholen der Prüfungen sind pefile, Python Playwright und Chromium erforderlich. Alle drei werden ausschließlich auf dem Entwicklungssystem verwendet.

```sh
npm ci
python3 tools/build.py base/Sioni-Song-Studio-0.1.37-Setup-Windows-x64.exe
python3 tools/verify.py dist/Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe build/installed
python3 tests/flash_ui.py build/installed --chrome /path/to/chromium
cargo test --locked
python3 tests/bridge_ui.py build/installed --chrome /path/to/chromium
python3 tests/xl_after_flash.py build/installed --chrome /path/to/chromium
```

Der Paketbau verwendet die zwei mitgelieferten x64-Binärdateien im Verzeichnis native. Für die Rust-Bibliothek mit SQLite und der vorhandenen Auftragsverwaltung kann man eine Windows-GNU-Toolchain mit MinGW verwenden. Der geprüfte Bau nutzte Rust 1.100.1. Bei einem Neubau wird die Datei vor dem Zusammenbau ersetzt.

```sh
cargo build --locked --release --target x86_64-pc-windows-gnu
cp target/x86_64-pc-windows-gnu/release/SioniFlash.dll native/SioniFlash.dll
```

SioniAceFlash.exe basiert auf [audio.cpp](https://github.com/0xShug0/audio.cpp/tree/e6f39a4e4b7c5dc9e5cf832e0471b8ae1080302f). Der Quellstand ist auf e6f39a4e4b7c5dc9e5cf832e0471b8ae1080302f festgelegt. Die Anpassungen liegen in native/ace-music.patch. native/build-vulkan.sh dokumentiert die CMake-Optionen für den MinGW-Quellbau mit dem Vulkan SDK. Unter Linux erfordert dieser Schritt Vulkan-Headers, die Vulkan-Importbibliothek für Windows, SPIR-V-Headers, glslc und zusätzlich einen nativen C++-Compiler für den Shadergenerator. Die optionale Hilfe tools/shaders.py ermöglicht das Kompilieren der größten SPIR-V-Datentabelle mit geringerem Arbeitsspeicher. Die gelieferten Binärdateien benötigen diese Entwicklungswerkzeuge auf dem Nutzer-PC nicht.

## Erneut prüfen

Die Statusdatei eines laufenden Auftrags wird direkt aktualisiert. Der Leser darf eine unvollständige Momentaufnahme überspringen. Ein Fehler bei einem Zwischenstand beendet den Auftrag nicht. Für die Schlussmeldung wiederholt die Erweiterung den Schreibversuch bei kurzzeitigen Sperren. Eine gesperrte Prüfdatei führt beim nächsten Aufruf zu einer erneuten Prüfung.

Bei einer vollständig geladenen Teildatei prüft die Erweiterung zuerst SHA-256. Für die Übernahme nutzt sie unter Windows MoveFileExW ohne Überschreibrecht. Bei einer Sperre folgen kurze Wiederholungen und ein Versuch, einen zusätzlichen Dateinamen für dieselben Daten auf dem Laufwerk anzulegen. Erst wenn beides scheitert, versucht sie eine geprüfte Kopie. Nur dafür wird vorübergehend zusätzlicher Platz in Modellgröße benötigt. Eine bei der Übernahme blockierte oder abgebrochene Kopie lässt die geprüfte Quelle erhalten. Bei falscher Prüfsumme verwirft die App nur ihre eigene fehlerhafte Teildatei. Eine fremde Zieldatei bleibt bestehen.

Für einen optionalen Offline-Test kann man das vorhandene Q8-Modell und eine gültige WAV-Datei mit 48 kHz, Stereo und 24 Bit verwenden. Der Modelltest benötigt einen beschreibbaren Ordner auf einem Dateisystem mit Unterstützung für Hardlinks. Der Testordner wird daneben angelegt und danach entfernt. Die Dateien werden nicht überschrieben.

```sh
SIONI_TEST_MODEL=/path/to/ace-music-v1-flash-q8_0.gguf cargo test --locked real_q8_already_downloaded -- --ignored
SIONI_TEST_AUDIO=/path/to/result.wav cargo test --locked publish_once_preserve_library
```

## Modell und Betrieb

[ACE Music](https://acemusic.ai) läuft mit dem GGUF-Paket aus der [festgelegten Modellrevision](https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/tree/64e7b49ec800af688b0c7d7670d9274eb51fd8ec). Hinweise und Modellbedingungen liegen unter third-party. Die Dateinamen, erwarteten Größen und SHA-256-Werte stehen in src/models.rs. Die Varianten sind optional. Der Download beginnt durch eine ausdrückliche Auswahl in der App.

Die lokale Auftragskennung lautet ace-flash-v1. Der SQLite-Trigger in src/route.sql betrifft nur diese Kennung. Der Dienst liest die beiden konfigurierten Ordner und verarbeitet jeweils einen Auftrag. Für jeden Lauf startet er einen versteckten Vulkan-Prozess, den Windows mit der Sitzung beendet. Die Teilaufnahme und der Liedtext liegen während des Laufs in einem temporären Verzeichnis im Musikordner. Der Dienst schreibt den Bibliothekseintrag erst nach der WAV-Prüfung. Bei einem Abbruch des Downloads bleibt die Teildatei für einen späteren Versuch erhalten.

Die Sprach- und Notenplanung kann viele Zwischenschritte benötigen. Die Ansicht zeigt die Phase, die Zeit und die erzeugten Token. Während der Komposition beziehen sich Sekunden und Prozent auf die vorhandenen Musikcodes und die Ziellänge. Das Rendern, Dekodieren und Speichern kann danach noch Zeit beanspruchen. Das Modell kann vor seiner Ziellänge enden. ABC dient hier der optionalen Planung. Die Flash-Engine verarbeitet keine hochgeladenen Referenzaufnahmen als Fortsetzung. Für die bisherige Produktion bleiben die vorhandenen Funktionen erhalten.
