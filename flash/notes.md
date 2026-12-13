# Sioni Song Studio 0.1.40 · Privater Windows-Teststand

## Titel und Gesang in Flash

Das Titelfeld kann leer bleiben. Dann schlägt das lokale Qwen-Titelmodell während der Musikberechnung einen Namen vor, wenn es bereits installiert ist. Ein Titel im Titelfeld hat Vorrang. Auch eine eigene Zeile mit der Angabe „Titel“ und einem Doppelpunkt in der Beschreibung wird berücksichtigt. Fehlt das Modell oder liefert es keinen brauchbaren Namen, sucht das Studio eine passende Refrainzeile oder einen lokalen Ersatztitel. Bestehende Namen bleiben bestehen. Mit dem Stift neben einem Flash-Song in der Bibliothek kannst du **Titel vorschlagen** wählen. Eingabe speichert den Vorschlag. Escape verwirft ihn.

Wähle **Mit Gesang** und stelle die Gesangssprache und die gewünschte Stimme ein. **Automatisch**, **Mann** und **Frau** steuern die Beschreibung für das Musikmodell. Die tatsächliche Stimme kann vom Wunsch abweichen. Die Flash-Engine verarbeitet keine eigene Stimmaufnahme. Die App wechselt dafür nicht zu einer anderen Engine.

Lässt du den Songtext leer, bereitet das vorhandene ACE-Step-Sprachmodell beim Generieren einen Text auf Vulkan vor. Das Studio verwendet die vorhandene Modellauswahl, sofern die Datei vollständig ist. Andernfalls sucht es zuerst nach einem installierten 4B-Modell. **Text vorab erstellen** schreibt einen Entwurf ins Eingabefeld, den du vor dem Generieren bearbeiten kannst. Ein eingetragener Text bleibt erhalten. Bei einem Instrumentalstück oder eigenem Songtext entfällt dieser Textschritt. Wenn kein passendes Sprachmodell installiert ist, kannst du eigenen Text eingeben. Die Erweiterung lädt keine weiteren Modelle selbstständig nach.

Bei langen Entwürfen bleibt die Grenze von 4050 Zeichen für Beschreibung und Songtext bestehen. Wird sie überschritten, bleibt der Entwurf zum Kürzen im Eingabefeld.

## Korrektur für Windows

Die Fortschrittsanzeige kann einen laufenden Download bei einer kurzen Dateisperre nicht mehr abbrechen. Unter **Modelle & Geräte** setzt **Fortsetzen** eine vorhandene Teildatei fort. **Prüfen und übernehmen** prüft eine vollständig geladene Teildatei lokal. Falls Windows die Übernahme verweigert, behält die App diese Datei für einen neuen Versuch. Die App überschreibt kein vorhandenes Modell.

## ACE Music V1 Flash

Unter **Modelle & Geräte** findest du zwei Varianten von [ACE Music](https://acemusic.ai). Q8 belegt 6,77 GB, F16 belegt 10,30 GB. Für einen ersten Versuch reicht Q8. Der Modellordner und der vollständige Dateiname stehen direkt beim jeweiligen Eintrag. Der Download beginnt erst mit einem Klick. Die App lädt die Gewichte über Windows-curl von Hugging Face und prüft sie vor der Freigabe mit SHA-256. Eine angefangene Datei lässt sich nach Abbruch fortsetzen. Bereits vorhandene, passende Dateien bleiben erhalten und werden vor dem ersten Einsatz geprüft. Nach dem Download läuft die Erzeugung lokal.

Im **Musikgenerator** unter **Musik-Engine** wählst du **ACE Music V1 Flash**. Die Auswahl von ACE-Step und die vorhandenen XL-Gewichte bleiben erhalten. Flash läuft über Vulkan. Fehlt der Treiber oder reicht der freie Grafikspeicher nicht, meldet die App den Fehler. Es gibt keinen automatischen Wechsel auf reine CPU-Generierung.

Für ein Instrumentalstück genügt die Musikbeschreibung. Beschreibung und Liedtext dürfen zusammen bis zu 4050 Zeichen umfassen. Die automatische Ziellänge beginnt bei drei Minuten und berücksichtigt die Textlänge. Manuell sind 5 bis 600 Sekunden möglich. Das Modell kann von sich aus früher abschließen. Im Ergebnis steht die tatsächliche Dauer. Der Auftrag speichert keine künstliche Stille am Ende.

Unter **Erweitert** sind Seed, Rechenschritte und ein optionaler ABC-Notenplan verfügbar. Dieser zusätzliche Arbeitsschritt kann die Wartezeit verlängern. Bei längeren Songs erscheint die Vorschau, sobald die Engine den ersten ausreichend langen Abschnitt ausgegeben hat. Du kannst abbrechen, während das Modell arbeitet. Die App übernimmt erst die fertige Aufnahme als Stereo-WAV mit 48 kHz und 24 Bit in die Bibliothek. Dort kannst du sie wie andere Aufnahmen in der Produktion öffnen.

Diese private Fassung deckt die lokale Erzeugung von Musik mit und ohne Gesang ab. Bestehende Remixe und die Spurtrennung arbeiten weiter mit den bisherigen Produktionswerkzeugen.

Details zu den Modellbedingungen stehen im Installationsordner unter Produktion/engine/providers/ace-flash/licenses und in der [Modelllizenz](https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/blob/64e7b49ec800af688b0c7d7670d9274eb51fd8ec/LICENSE).

## Bisherige Funktionen

