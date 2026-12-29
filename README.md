# Sioni Song Studio

**Deutsch** · [English](README.en.md)

**[Installer herunterladen (EXE)](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe)** · [Projektarchiv](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Projekt.zip) · [SHA-256](flash/SHA256SUMS.txt)

[![Version 0.1.40](https://img.shields.io/badge/Version-0.1.40-1469b8)](https://github.com/Inekai-de/Sioni-Song-Studio/releases/tag/sioni-v0.1.40) ![Windows x64](https://img.shields.io/badge/Windows-x64-155399) ![Sprachen](https://img.shields.io/badge/Sprachen-12-087966) [![MIT](https://img.shields.io/badge/License-MIT-6450ad)](LICENSE) [![Downloads](https://img.shields.io/github/downloads/Inekai-de/Sioni-Song-Studio/total?color=1469b8)](https://github.com/Inekai-de/Sioni-Song-Studio/releases)

Sioni Song Studio ist ein lokales Musikstudio für Windows. Aus einer Musikbeschreibung entsteht ein Instrumental, aus eigenen Lyrics ein Song mit Gesang. Generator, Bibliothek und Mixer teilen sich ein Fenster. Jede fertige Aufnahme landet direkt in deiner Bibliothek.

**12 Oberflächensprachen**  
Deutsch · English · Español · Français · Italiano · Português · Polski · Türkçe · Русский · Українська · 日本語 · 中文

Das Flash-Modul ist auf Deutsch, Englisch, Spanisch, Französisch, Italienisch und Portugiesisch verfügbar. Bei den übrigen sechs Sprachoptionen zeigt es englische Texte.

![Mehrspur-Mixer mit Wasserfallansicht](docs/screenshots/musikstudio-wasserfall.png)

## Dein erster Song mit 0.1.40

**[ACE Music](https://acemusic.ai) V1 Flash.** Unter **Modelle & Geräte** kannst du Q8 (6,77 GB) oder F16 (10,3 GB) herunterladen. Wähle anschließend im Musikgenerator **ACE Music V1 Flash**. Die Musik entsteht lokal über Vulkan. Die App speichert fertige Songs als Stereo-WAV mit 48 kHz und 24 Bit in der Bibliothek. Angefangene Downloads lassen sich fortsetzen und vollständig geladene Teildateien lokal prüfen.

**Titel und Gesang.** Bei leerem Titel schlägt das Studio einen Namen vor. Eigene Titel bleiben erhalten. Unter **Mit Gesang** kannst du einen Text eingeben, ihn vorab entwerfen lassen oder das Feld für die automatische Erstellung leer lassen. Dafür braucht das Studio ein installiertes ACE-Step-Sprachmodell. **Automatisch**, **Mann** und **Frau** geben Flash eine Stimmpräferenz. Das hörbare Ergebnis kann abweichen. Eigene Stimmaufnahmen unterstützt Flash nicht.

**Produktion.** Wähle einen Song in der Bibliothek und öffne **Produktion**. Die Aufnahme bleibt beim Wechsel zwischen Arrangement, Remix und Spurtrennung ausgewählt. Über **Eigene Audiodatei** kannst du auch eine lokale Aufnahme laden. Fortschritt und Ergebnisse findest du beim jeweiligen Auftrag. Bereits gespeicherte Musikbeschreibungen kann das Studio direkt übernehmen.

### Quellstand 0.1.40

Im Ordner [flash](flash) liegen die Rust- und Oberflächenquellen der Erweiterung, die Anpassungen für die Audio-Engine, Tests und die Bauanleitung für 0.1.40. Der Paketbau setzt auf dem binär vorliegenden Kern 0.1.37 auf. Das separate Projektarchiv enthält diese Basis und die vorgebauten Module. Die älteren Quellverzeichnisse und Anleitungen bleiben für 0.1.32 erhalten.

[Prüfergebnisse](flash/Pruefbericht.md) · [SHA-256 für Setup und Projektarchiv](flash/SHA256SUMS.txt) · [Modellbedingungen](flash/third-party/LICENSE.txt)

<details>
<summary>Frühere Versionen, Studioansichten, Bedienung und Build-Hinweise</summary>

## Studioansichten in 0.1.32

Unter **Musikstudio → Arrangement → Ansicht** kannst du während der Wiedergabe zwischen Wellenform, Wasserfall, Frequenzspektrum und Stereobild wechseln. Die Abspielposition und der ausgewählte Clip bleiben erhalten. Wasserfall und Spektrum zeigen die Frequenzen des Stereo-Masters nach den Effekten. Im Wasserfall siehst du die letzten acht Sekunden. Im Stereobild kannst du ablesen, wie sich die Phasen von linkem und rechtem Kanal zueinander verhalten.

Bei eingepassten Spuren reicht die Wellenform bis zum Songende. Die Tastaturhilfe für **Leertaste**, **S** und **Entf** hat eine eigene, vollständig lesbare Zeile. Wenn du die Zeitachse vergrößerst, kannst du sie horizontal verschieben.

![Wasserfall des Masters während der Wiedergabe, darunter das Mischpult](docs/screenshots/musikstudio-wasserfall.png)

## Mehrspur-Musikstudio in 0.1.31

Öffne links **Musikstudio** oder wähle bei einem Song **Bibliothek → Produktion → Musikstudio**. Lade einen Song, einzelne Audiodateien oder die Spuren einer fertigen Spurtrennung. Du kannst einen Gesangstake zur laufenden Begleitung aufnehmen, Clips verschieben und teilen sowie Übergänge ein- und ausblenden. Beim Bearbeiten bleiben die Originalaufnahmen erhalten.

Auf großen Bildschirmen liegen die Clip-Einstellungen neben der Zeitleiste und das Mischpult direkt darunter. In schmalen Fenstern wandern die Clip-Einstellungen unter die Wellenformen. Über den Reiter **Mischpult** erreichst du in jeder Fenstergröße Pegel, Panorama, Dreiband-EQ und Kompression. Am Master kannst du die Lautheit des ganzen Songs messen und einen Zielpegel einstellen.

![Arrangement mit der Wellenform eines vollständigen Songs, Clip-Einstellungen und Mischpult](docs/screenshots/musikstudio-arrangement.webp)

Das Studio speichert dein Projekt während der Arbeit. Über **Projekte → Projektdatei sichern** nimmst du das Arrangement und seine verwendeten Audioquellen in einer `.sionistudio`-Datei mit. **Mix exportieren** erstellt eine Stereo-WAV mit 48 kHz und 16 oder 24 Bit oder legt einen neuen Master in der Bibliothek an.

[Mischpult in voller Größe ansehen](docs/screenshots/musikstudio-mischpult.webp)

## Neu in 0.1.29

Die Einstellungen haben sieben Reiter und eine Suche, die direkt zum passenden Feld springt. Beim Wechsel zum Modelltraining, zur Bibliothek oder zu den Einstellungen behalten Menü, Titelleiste und Player ihre Position. Unter **Musikerstellung** stehen das gewählte Klangmodell, bei ACE das Musik-Sprachmodell und die erkannte Grafikkarte neben den Optionen.

![Musikerstellung mit Cover-Schalter, CPU-Einstellungen und aktiver Modellkonfiguration](docs/screenshots/einstellungen-musikerstellung.webp)

Unter **Über & Updates** kannst du nach einem neuen Sioni-Release suchen. Auf Wunsch prüft das Studio beim Start höchstens einmal am Tag. Es zeigt die Versionshinweise an und prüft die Größe und die SHA-256-Prüfsumme des Windows-Installers vor dem Start.

[Ansicht „Über & Updates“ vor der Veröffentlichung von 0.1.29](docs/screenshots/einstellungen-updates.webp)

## Neu in 0.1.27 · Lokales Modelltraining

Im linken Menü öffnet **Modelltraining** direkt unter **Modelle & Geräte** die Trainingsseite. Oben stehen Musik-Sprachmodell, Klangmodell und die im Generator gewählte Engine. **Wann greift das Profil?** zeigt die genauen Modelldateien und die Gültigkeit für neu erzeugte ACE-Musikcodes. **Modelle wählen** öffnet die zugehörige Modellverwaltung. Darunter zeigt der obere Balken die bearbeiteten Titel und die Größe der erkannten Sammlung. Beim Einlesen der Ordner läuft die Suchanzeige und zählt gefundene Dateien. Für den laufenden Titel stehen Dateiname, Abschnitt und Laufzeit darunter. Beim Kodieren der Aufnahme zeigt der zweite Balken verarbeitete Audiozeit, beim Training gelernte Musikcodes. Beim Laden der Modelle und beim Erstellen der Beschreibung zeigt die App die aktuelle Tätigkeit. Nach einer Pause zählt sie bereits abgeschlossene Titel mit. Beim Seitenwechsel trainiert der Hintergrunddienst weiter. Nach der Rückkehr zeigt die Seite den gemeldeten Stand.

Unter **Lernprofil verwenden** stehen die genaue Größe und der vollständige lokale Pfad der aktiven Trainingsdatei. **Trainingsdatenbank** zeigt den Speicherort und die Dateigröße des Analyse- und Lernstands. Ein vorhandenes SQLite-Schreibjournal wird zusätzlich ausgewiesen. Beide Pfade lassen sich kopieren. Fehlt eine Datei, zeigt das Studio den vorgesehenen Pfad und den Dateistatus. Beim Wechsel des ACE-Modellpaars lädt der Dienst auch in einer Trainingspause den dazu gespeicherten Profilstand.

## Eigene Originalsongs als Trainingsmaterial

Öffne **Modelltraining**. **Ordner hinzufügen** liest Musikdateien auch aus Unterordnern. Mit **Frühere Analysen übernehmen** kannst du mit bereits bekannten Originalen anfangen. Das Studio verbindet den Inhalt jeder Originalaufnahme über SHA-256 mit ihrer Analyse. Identische Dateikopien zählen einmal. Die Übersicht zeigt getrennt, wie viele Originale gefunden, analysiert und trainiert wurden. Mit **Original zuordnen** kannst du eine frühere Vorlage auf deinem Rechner suchen.

Lange Originale verarbeitet der Hintergrunddienst in fortlaufenden Abschnitten von bis zu drei Minuten. Beim nächsten Durchlauf ergänzt er neu hinzugekommene Dateien.

Bei alten Bibliotheksverweisen sucht das Studio die Aufnahme über ihre Song-ID. Es übernimmt vorhandene Angaben und gewinnt fehlende Musikcodes aus dem Original. Hat ein früherer Import lediglich einen Dateinamen hinterlassen, wählst du die richtige Aufnahme selbst. Neue manuelle Analysen speichern die Verbindung zur Aufnahme. Bei Mikrofonaufnahmen und Browserdateien ohne erreichbaren Pfad verwahrt das Studio eine Kopie der gelieferten Originaldaten. Die Musik in ausgewählten Ordnern bleibt an ihrem Speicherort.

Das Training läuft bei geöffneter App und verwendet die gewählte Kombination aus ACE-Sprachmodell und Synthesemodell. Das Sprachmodell lernt aus den gemessenen Codes, welche musikalischen Fortsetzungen zu einer Beschreibung passen. Dabei lernt es kleine Korrekturen an der letzten Normalisierung für die Musikcode-Ausgabe. Das lokale Lernprofil liegt mit den Optimiererdaten und dem Fortschritt unter `%LOCALAPPDATA%\de.sioni.songstudio\Training`. Die Gewichtedateien des Sprachmodells und von ACE-Step XL behalten ihre Größe. Unter **Lernprofil bei der Songgenerierung anwenden** kannst du beim Generieren zwischen dem ursprünglichen Verhalten und deinem Profil wechseln.

Windows verwendet für die Modellarbeit Vulkan. Neue Songaufträge haben Vorrang. Beim Pausieren bleiben fertig analysierte Abschnitte und bestätigte Lernschritte gespeichert. Für einen Klangvergleich verwende denselben Prompt, dieselben Einstellungen und denselben Seed. **Rauschen mindern** im Songdetail dient weiterhin der Nachbearbeitung.

## Automatische Songlänge

Im Automodus plant ACE-Step Gesang nach Tempo, Takt, gesungenen Zeilen und Wiederholungen. Wenn ACE-Step die Lyrics erst beim Generieren erstellt, plant das Studio vorab Platz für Strophen und Refrain ein. Die Anzeige im Generator gilt für alle Varianten desselben Auftrags. Eine ausdrücklich angegebene Gesamtdauer und der Kurztest haben Vorrang.

## Audioqualität und Nachbearbeitung

Im Songdetail öffnet **Rauschen mindern** eine Hörprobe mit Original und Bearbeitung. Das Studio sucht eine möglichst gleichmäßige, leise Rauschstelle. Erkennt es keine passende Stelle, kannst du eine halbe Sekunde ab der Abspielposition vorschlagen. Die Bearbeitung dämpft gleichmäßiges Höhenrauschen frequenzabhängig um bis zu 6 dB. Über **WAV-Kopie speichern** exportierst du das Ergebnis als 24-Bit-WAV. WAV-Aufnahmen behalten ihre Abtastrate. Andere Formate werden für die Bearbeitung mit 48 kHz dekodiert.

Die reguläre ACE-Pegelanpassung bringt normale Aufnahmen auf eine Sample-Spitze von −1 dBFS. Der maximale Anstieg beträgt rund 12 dB. Aufnahmen mit sehr niedrigem Spitzenpegel (bis −26 dBFS) behalten ihren ursprünglichen Pegel. Die ausdrücklich gewählte Perzentilbegrenzung und WAV-Float-Exporte behalten ihre jeweilige Bedeutung. Bei gewöhnlicher Turbo-Generierung mit Euler verwendet ACE die im Projekt dokumentierte Haar-Korrektur in zwei Frequenzbereichen. Explizite Generatorwerte haben Vorrang. Bei XL-SFT ist diese Korrektur im automatischen Betrieb ausgeschaltet.

## Vom ersten Motiv bis zum Export

- **Komponieren.** ACE-Step erzeugt Songs mit Gesang. Für Instrumentalstücke und Samples steht Stable Audio 3 bereit. Gib deinen eigenen Text ein, verwende eine Songanalyse als Vorlage oder stelle die Länge passend zu deinem Video ein.
- **Anhören und ordnen.** Höre deine Aufnahmen im Player, lies den Songtext mit und finde Titel über Suche, Favoriten, Playlists oder farbige Musikkategorien wieder.
- **Weiterbearbeiten.** Öffne einen Song über **Produktion**, erstelle einen Remix oder trenne die Aufnahme in Spuren. Im Mixer regelst du Lautstärke, Panorama und Effekte. Fertige Aufnahmen kannst du unter anderem als MP3, FLAC oder OGG exportieren.

## Ein Blick ins Studio

**Musikgenerator und Bibliothek.** Links stellst du die Musik ein, in der Mitte wählst du einen Song. Rechts findest du das Cover und die Details der ausgewählten Aufnahme.

![Musikgenerator mit Stable Audio 3, Bibliothek mit farbigen Kategorien und Songdetails](docs/screenshots/musikgenerator.webp)

**Stem-Mixer.** Hier ist eine Originalaufnahme geöffnet. Wellenform und Transport stehen oben, die Regler für Original und Master direkt darunter.

![Stem-Mixer mit Stereowellenform, Originalkanal, Master und Pegelanzeigen](docs/screenshots/stem-mixer.webp)

**Durchsuchbares Handbuch.** Die Kapitel links führen unter anderem zu Songlänge, Modellwahl und eigenen Stimmen. Rechts liest du den gewählten Abschnitt.

![Sioni-Handbuch mit Kapitelauswahl, Suche und geöffnetem Abschnitt zur Songerstellung](docs/screenshots/handbuch.webp)

Die Aufnahmen von Musikgenerator, Mixer und Handbuch zeigen Version 0.1.20 mit Demo-Aufnahmen.

## Windows-Download und Quellstand

Das Setup für Windows x64 findest du unter **Releases**. Sioni Song Studio baut auf [Music Generator Desktop](https://github.com/rabbitfiremediacreation/music-generator-desktop) auf. Der Ordner `studio/` enthält den bearbeiteten Stand des Originalprojekts vom Tag `daily-404` (Commit `7a093148bad2d1bec066b408057120c2a25813df`). In `frontend/`, `native/` und `tools/` liegen die zusätzlichen Sioni-Komponenten. Die Lizenz des Ausgangsprojekts liegt in `LICENSE`, seine Drittanbieterhinweise in `studio/THIRD_PARTY_NOTICES.md`.

Für den älteren Stand 0.1.32 wird das Sioni-Basissetup 0.1.8 benötigt. Die sieben vorgebauten Module findest du in der Windows-Installation. Das vollständige Projektpaket enthält sie zusammen mit den Engine-Ressourcen. [Dateipfade und Prüfsummen](vorgebaut/README.md).

## Neu in 0.1.21

Im Generator kannst du die Gesangsstimme auf **Automatisch**, **Mann** oder **Frau** stellen. Bei einer eigenen Stimmaufnahme hat dein Profil Vorrang. Unter **Harmonie** stehen **Wie beschrieben**, **Ruhig und fließend** und **Spannung und Auflösung**. Die Auswahl gibt dem Musikmodell die Richtung vor. Eigene Lyrics bleiben beim Wechsel erhalten.

Bei einer Analyse ohne verfügbares Analysemodell schätzt das Studio die Dur- oder Molltonart, wenn das Signal dafür ausreichend eindeutig ist. Ein 6/8-Takt wird korrekt übernommen. Bei ACE-Step bleiben übernommene Werte für Tempo und Tonart über die Regler änderbar. Der blaue Analysering wechselt nach erfolgreicher Übernahme für zwei Sekunden ins Grüne. Der Generator speichert zusammenhängende Eingaben als einen Entwurf.

## Neu in 0.1.20

Unter **Produktion** öffnest du den erweiterten Generator, Remix, Spurtrennung, Mixer und Produktionsaufträge. Die Beschriftung zur Maximallänge steht neben ihrem Schalter. Länge, BPM und Versionen lassen sich mit der Maus und den Pfeiltasten einstellen. Im Mixer stehen Originalspur und Master nebeneinander. In schmalen Fenstern folgen sie untereinander.

Das Handbuch verwendet Sioni-Blau für das ausgewählte Kapitel, die Suche und den Tastaturfokus. Beim Lesen bleibt die Kopfzeile erreichbar.

## Neu in 0.1.19

Die Lyrics rechts haben eine feste Schriftgröße von 15 Pixeln. Bei der Songanalyse pulsiert der blaue Ring um das Symbol. Darunter zeigt das Studio den Status und den Dateinamen auf zwei Zeilen. Längere Dateinamen dürfen umbrechen.

Bei **Automatisch** plant die App die neue Songdauer aus Tempo, Form und gegebenenfalls den Lyrics. Eine lange Analysevorlage gibt nur einen Anhaltspunkt. Beim Zurückwechseln zu Stable Audio bleiben der bearbeitete Prompt und die Vorlagenwahl erhalten. **Feste Länge** behält den eingestellten Reglerwert auch nach einer Analyse.

## Neu in 0.1.18

Neben Lyrics stehen **Nach Zeitmarken** und **Klassisch (geschätzt)** zur Wahl. Klassisch verwendet wieder das Verfahren aus 0.1.16 und zeigt geschätzte Zeiten mit ≈. Du kannst während eines Songs wechseln und die Zeitangaben separat ein- oder ausblenden. Die App merkt sich beides. Die Zeilen stehen in kompakter 14-Pixel-Schrift linksbündig, die Zeiten am rechten Rand.

Die lokale Zuordnung kommt mit leichten Wortabweichungen und wiederkehrenden Refrains besser zurecht. Bei schwer verständlichem Gesang kann sie weiterhin Zeilen auslassen. In der Zeitmarkenansicht siehst du die Zahl der zugeordneten Zeilen. LRC-Zeiten und manuelle Korrekturen haben Vorrang.

## Neu in 0.1.17

Stable Audio 3 Medium und Small Music stehen als Original (Safetensors), F16 und Q8 zur Auswahl. Die Originalpakete lassen sich mit einem für das Modell freigeschalteten Hugging-Face-Konto herunterladen oder aus einem vorhandenen Modellordner importieren. Der Generator verwendet die gewählte Datei.

Die Lyrics in der rechten Spalte erscheinen in größerer Schrift. Startzeiten lassen sich über **Zeitmarken** neben der Überschrift ein- oder ausblenden. Die grüne Zeile folgt Zeitmarken aus der Aufnahme, aus LRC-Texten oder der manuellen Synchronisierung. Texte ohne belegte Zeitspanne bleiben lesbar. In der Abspielleiste steht die zugewiesene Musikkategorie in ihrer Bibliotheksfarbe unter dem Titel.

Die Hauptbibliothek merkt sich die automatische Covererstellung. Bei aktivierter Option erhalten auch abgeschlossene ACE-Step-Aufnahmen einen Coverauftrag, wenn die Bibliothek gefiltert oder der Song nicht geöffnet ist.

**Neu in 0.1.16** Die Playerleiste zeigt Cover, Titel, Wellenform, Zeit und Lautstärke in festen Bereichen. Unter **Modelle & Geräte** stehen die installierten Modelle über den Downloads. Die Speicheranzeige fragt die Engine ab. Stable Audio und ACE-Step halten das gewählte Synthesemodell zwischen den Songs bis zum Modellwechsel oder bis die App geschlossen wird. Der Handyzugriff entfällt. Beim Update entfernt die App dessen Zugangsschlüssel. Die WAV-Ausgabe von Stable Audio senkt zu hohe Spitzen für das gesamte Stereostück gemeinsam ab.


## Neu in 0.1.16

Der Player zeigt Transport, Cover, Titel, Wellenform mit Abspielmarke und Lautstärke auf einer gemeinsamen Leiste. Die Einstellungen bündeln die Desktop-Funktionen. Ein früher aktivierter Handyzugriff wird beim Öffnen der Datenbank abgeschaltet.

## Seit 0.1.15

Beim Speichern einer Aufnahme gleicht das Studio den Status mit der Bibliothek ab. Auch nach einer kurzzeitig verpassten Aktualisierung erscheinen fertig gespeicherte Aufträge unter derselben Song-ID. Automatische und feste Länge verwenden bei Stable Audio denselben Renderweg.

Die Bibliothek zeigt größere Cover, die Musikkategorie am Titel und die Laufzeit in einer eigenen Spalte. Rechts zeigt die Platte dasselbe Cover. Weitere Songaktionen finden sich im Menü mit den drei Punkten.

## Seit 0.1.14

Der Cover-Dialog zeigt das aktuelle Motiv. Beim Laden stehen der Fortschritt und die Schaltfläche zum Abbrechen getrennt unter den Optionen. MP3-Downloads mit 128, 192 oder 320 kbit/s speichern das Cover als Frontbild im ID3-Tag. Das gilt auch für die MP3-Dateien in ZIP-Downloads.

Stable Audio verwendet wieder den Längenregler mit einer Anzeige in Minuten und Sekunden. Ein eigenes Titelfeld hat Vorrang. Bleibt es leer, benennt die App das Instrumental nach seiner Beschreibung. Das optionale lokale Titelmodell lässt sich im Generator laden und wird mit den anderen Musik-Engines geteilt. Ohne die Modelldatei verwendet die App Motive und Ausdrücke aus der Beschreibung.

Unter **Länge** wählst du **Automatisch** oder **Feste Länge**. Automatisch berücksichtigt Beschreibung, Songtext, Tempo, Modellgrenzen und die Länge einer Analysevorlage. Für ein Video wählst du die Dauer im Format Minuten:Sekunden. Die App misst die fertige Aufnahme und gleicht Abweichungen mit erhaltener Tonhöhe aus. Bei großen Abweichungen kann sich das Tempo hörbar ändern.

**Songanalyse** funktioniert in den fünf Generatoren und im erweiterten Audiogenerator. Öffne eine Audiodatei über die obere Leiste oder wähle in den Songdetails „Als Analysevorlage verwenden“. Die App übernimmt je nach Modell Beschreibung, Tempo und weitere verfügbare Merkmale. Fehlt das Analysemodell, misst sie Dauer, Dynamik und bei erkennbarer Pulsfolge das Tempo lokal. Eine feste Videolänge hat Vorrang.

## Seit 0.1.13

**Stable Audio 3** steht im Musikgenerator unter Musik-Engine. Für ausgearbeitete Instrumentalstücke ist Medium F16 voreingestellt. Medium Q8 spart Speicherplatz. Die Obergrenze beträgt 6:20. Für musikalische Samples und Soundeffekte gibt es zwei spezialisierte Small-Modelle bis 2:00. Windows verwendet den mitgelieferten audio.cpp-Adapter für Vulkan. Die Gewichte lädt die App auf Wunsch mit Größen- und SHA-256-Prüfung. Bei ACE-Step übergibt der Schalter Rein instrumental die aktuelle Beschreibung an Stable Audio, wenn keine Stimmbegleitung gewählt ist. Die Wiedergabe und der Export stehen anschließend in der gewohnten Bibliothek zur Verfügung.

**Bibliothek und Player** zeigen zuerst 100 Aufnahmen. Beim Scrollen lädt die Liste jeweils die nächsten 100. Suche und Filter berücksichtigen alle Titel. Ein gelber Stern markiert Favoriten. Autoplay steht unten im Player und ist anfangs ausgeschaltet. Es folgt der aktuellen gefilterten Reihenfolge und stoppt am Ende der Auswahl.

**Cover und Analysevorlage** findest du in den Songdetails. Bilder erscheinen im Plattenetikett und in der Liste. Für neue Aufnahmen kannst du KI-Cover einschalten oder eigene Bilder verwenden. Titel und Dateiname einer Analysevorlage werden beim Generieren gespeichert. Zum Original öffnet die verknüpfte Bibliotheksaufnahme.

**Stable Audio läuft als natives Modul im geöffneten Sioni Song Studio.** Der Modell-Download zeigt seinen Fortschritt im Generator. Beim Start erscheint der Auftrag in der vorhandenen Bibliothek und dieselbe Zeile wird nach der Berechnung abspielbar. Remix, Spurtrennung, Mixer und Auftragsliste öffnen sich im aktuellen Fenster. Die App sichert die bestehende Datenbank vor der ersten Erweiterung lokal.

## Bedienung

**Eigene Stimmen** findest du im Musikgenerator. Klicke auf **Stimme hinzufügen**, nimm mindestens fünf Sekunden auf und stoppe die Aufnahme. Höre sie an, gib ihr einen Namen und klicke auf **Stimme speichern**. Über **Neu aufnehmen** kannst du es sofort noch einmal versuchen. Für ein vorhandenes Profil wählst du die Stimme aus und klickst daneben auf **Stimme bearbeiten**. Dort kannst du sie umbenennen oder mit **Stimme löschen** und **Endgültig löschen** das Profil samt seiner lokalen WAV-Datei entfernen. Beim ersten Löschen öffnet Windows eine Ordnerauswahl für den angezeigten Ordner **Stimmen**. Aufträge, die die Stimme noch brauchen, müssen zuerst fertig sein. Deine fertigen Songs und die ursprünglich importierte Datei bleiben erhalten.

**Kurztest** steht im Generator neben **Generieren**. Im Lyrics-Feld markierte Wörter werden in den Kurztest übernommen. Im Dialog lässt sich ein ganzer Abschnitt auswählen oder der Ausschnitt bearbeiten. Bei einem Instrumental verwendet der Test die Beschreibung und die Instrumentaleinstellungen. Jeder Kurztest erzeugt eine Aufnahme. Über **Vollfassung erzeugen** in den Songdetails rufst du später die ursprünglichen Einstellungen, die ganze Textvorlage und die volle Länge wieder auf. Beide Aufträge verwenden denselben Seed. Die Musik-Engine arrangiert die Vollfassung neu.

**Songversionen** erscheinen in der Bibliothek und in der Mitte des Musikgenerators einzeln. Jede Aufnahme trägt den Songtitel und hat einen eigenen Abspielknopf und eine eigene Kategorie. Das gilt auch für früher erzeugte Versionen. Über **Auswählen** kannst du zwei Aufnahmen markieren und den **A/B-Hörvergleich** öffnen.

**Text synchronisieren** öffnet den Zeileneditor für die gewählte Aufnahme. Starte die Wiedergabe und drücke zu Beginn jeder gesungenen Zeile die Leertaste. Mit **Zeilenende setzen** lässt sich eine Gesangspause markieren. Für einzelne Korrekturen kannst du zu einer Zeile springen und ihre Zeit in Sekunden ändern. Speichern übernimmt auch einen teilweise markierten Text. **Automatische Markierung verwenden** setzt die manuelle Zuordnung dieser Aufnahme nach Bestätigung zurück.

**Generierungszeiten** in den Songdetails zeigen die tatsächliche Laufzeit und die von der Engine gemeldeten Phasen. Zeiträume ohne Phasenmeldung werden gesondert ausgewiesen. Für die Restzeit verwendet das Studio den Median der bis zu zwölf jüngsten passenden abgeschlossenen Läufe. Die Anzeige erscheint ab drei Messungen auf dieser Installation mit passendem Gerät, Modell, Dauer, Iterationen und Gesangsprofil. Frühere Aufnahmen besitzen häufig nur die Gesamtlaufzeit.

**Vorlagen** speichern Modell, Stil, Sprache, Stimme und Reglereinstellungen unter einem eigenen Namen. Beim Anwenden bleibt der aktuelle Songentwurf erhalten. Vorlagen wechseln bei Bedarf die Musik-Engine. Eine auf diesem Gerät fehlende Stimme lässt sich neu zuweisen. Vorlagen, manuelle Zeitmarken, Kurztest-Einstellungen und Phasendaten sind Bestandteil der Bibliothekssicherung. Das Studio kann auch Sicherungen aus Version 0.1.8 öffnen. Aufnahmen eigener Stimmprofile sind gerätegebunden.

## Build des bisherigen Stands 0.1.32

Der archivierte Stand 0.1.11 liefert die Sioni-Oberfläche und die lokalen Erweiterungen. Der Basishost stammt aus dem originalen Setup 0.1.8 mit SHA-256 **993fb02d6eb461e0d6f497c2a5de82d666301cdfe4e92795e8e1042e01b800ce**. Der Produktionshost in **studio** enthält die bearbeitbaren Rust-, TypeScript- und C++-Quellen auf Basis von Music Generator Desktop daily-404. Dieser Quellstand enthält beide Frontend-Bundles und alle Sioni-Integrationswerkzeuge. Der ältere kompilierte Sioni-Basishost wird beim Build aus dem Originalinstaller übernommen. Für den älteren Host liegt kein vollständiges Rust-Quellarchiv vor. Für die Längenanpassung `vorgebaut/SioniSongFit.dll` zusammen mit den Lizenztexten nach `studio/src-tauri/resources/engine/duration` kopieren. Der CMake-Build in `studio/scripts/desktop/duration-runtime` enthält die dafür benötigten Quellen und Header.

1. Unter **studio** die Desktop-Oberfläche mit den Versionen aus **package-lock.json** bauen. Dafür im Verzeichnis `studio` zuerst `npm ci` und dann `npm run build` ausführen.
2. Die geprüften Laufzeitpakete mit `python3 tools/prepare_production.py /pfad/zum/cache` bereitstellen. Für den Stable-Audio-Adapter `python3 tools/stable_windows.py /pfad/zum/cache --compiler /pfad/zu/x86_64-w64-mingw32-clang++` ausführen. In einer Visual-Studio-x64-Umgebung funktioniert auch `--compiler cl`.
3. Den für dieses Setup gebauten Studiokern findest du als **SioniStudioCore.dll** im Windows-Programmordner. Für Änderungen an den Werkzeugansichten esbuild 0.25.12 bereitstellen und im Unterordner `studio` den Befehl `node scripts/build-sioni-panels.mjs` ausführen. Die Umgebungsvariable `ESBUILD_MODULE` kann auf die lokale esbuild-Installation zeigen. Das native Modul anschließend im Projektstamm mit `cargo build --manifest-path studio/src-tauri/Cargo.toml --release --locked --features tauri/custom-protocol --lib` bauen. Auf Linux funktioniert Cross-Kompilierung mit LLVM-MinGW und dem Rust-Ziel `x86_64-pc-windows-gnu`.
4. Für den lokalen Windows-Titelgenerator den im Feld `engine` von `studio/models/title-model.json` angegebenen, SHA-256-geprüften llama.cpp-Quellstand verwenden. Mit CMake `studio/scripts/desktop/title-runtime` konfigurieren, `LLAMA_SOURCE` auf diesen Quellbaum setzen und das Ziel `SioniSongTitle` in Release-Konfiguration für x64 bauen. Die DLL wird als `studio/src-tauri/resources/engine/title/SioniSongTitle.dll` verpackt. Den Titelgenerator der veröffentlichten Version findest du im Windows-Programmordner unter `Produktion/engine/title/SioniSongTitle.dll`.
5. Bei Änderungen am Hauptfrontend die Bundles mit `sh tools/bundle.sh` und esbuild 0.25.12 aktualisieren. Python 3.11 oder neuer und libbrotlienc/libbrotlidec werden zur Paketierung unter Linux x64 benötigt.

~~~sh
SIONI_BUILD_ROOT="$PWD/build" python3 tools/build.py /pfad/Sioni-Song-Studio-0.1.8-Setup-Windows-x64.exe --studio-module /pfad/SioniStudioCore.dll
~~~

## Prüfungen für 0.1.32

Die Oberflächentests laden den tatsächlichen Release-Bundle in Chromium. Die Musikgenerierung wird an der nativen IPC-Schnittstelle simuliert. Die Wiedergabetests verwenden WAV-Audiodaten und den regulären Studioplayer. Der Sicherungsrundlauf verwendet echte SQLite-Datenbanken, das native Rust-Importmodul und voneinander getrennte Profile.

~~~sh
python3 tests/browser.py build/ui-work --chrome /pfad/zu/chromium
python3 tests/workbench.py build/ui-work --chrome /pfad/zu/chromium
python3 tests/voices.py build/ui-work --chrome /pfad/zu/chromium
python3 tests/song_text.py build/ui-work --chrome /pfad/zu/chromium
python3 tests/performance.py build/ui-work --chrome /pfad/zu/chromium --output /tmp/sioni-ui.json
python3 tests/migration.py build/ui-base build/ui-work --chrome /pfad/zu/chromium
cargo build --locked --manifest-path tests/import-runner/Cargo.toml
python3 tests/roundtrip.py build/ui-work --chrome /pfad/zu/chromium --runner tests/import-runner/target/debug/sioni-import-roundtrip
~~~


Die Instrumentalprüfung mit audio.cpp 0.9.5 hat für **Medium Q8** und **Small Music Q8** jeweils fünf Sekunden Stereo-PCM mit 44.100 Hz, 220.500 Sampleframes und unterschiedlichen Kanälen erzeugt. Diese beiden Hörproben wurden auf der CPU gerechnet. Der Windows-x64-Installer enthält den Vulkan-Adapter. Messwerte einer physischen Radeon RX 7900 XT stehen noch aus.

Die Bibliotheksprüfung umfasste 1.005 Aufnahmen, den Autoplay-Wechsel von Nummer 100 auf 101, das Ausschalten mitten im Song und die Suche im gesamten Bestand. Die Importprüfung stellte 506 Aufnahmen einschließlich Zuordnungen, Playlists und vorhandenen Audiodateien wieder her.

Das Trainingsmodul baust du auf Windows mit `cargo build --release --locked --lib --manifest-path studio/scripts/desktop/music-learning/Cargo.toml`. Kopiere die erzeugte `SioniMusicLearning.dll` nach `vorgebaut/`. Die Trainingsengine, die Musikcode-Ausgabe und der GPU-Analysator werden mit dem folgenden ACE-Build erstellt. Der lokale Audiodecoder lässt sich mit `tools/learning_codec.sh` nachbauen. Die geprüfte FFmpeg-Quellversion steht bei der Engine unter `learning/FFmpeg-source.txt`.

Die Windows-ACE-Engine lässt sich mit `tools/ace_windows.py` und den beiden dort geprüften Quellarchiven für ACE 6013134 und GGML 2eddaf9 reproduzieren. Alle Quellen der Modellerweiterung liegen unter `studio/scripts/desktop` und `studio/src-tauri/src`.

</details>

Sioni Song Studio baut auf [Music Generator Desktop](https://github.com/rabbitfiremediacreation/music-generator-desktop) auf. Beachte die [Lizenz des Ausgangsprojekts](LICENSE), die [Hinweise zu Drittanbietern](studio/THIRD_PARTY_NOTICES.md) und die jeweiligen Modellbedingungen.

[Windows x64 · Aktuelles Release mit Setup und Projektarchiv](https://github.com/Inekai-de/Sioni-Song-Studio/releases/latest) · [Alle Versionen](https://github.com/Inekai-de/Sioni-Song-Studio/releases)

## Mehr von Sioni

[Sioni](https://sioni.de/) · [Forum](https://forum.sioni.de/) · [Sioni Mail Studio](https://github.com/Inekai-de/Sioni-Mail-Studio) · [Sioni Windows Toolkit Pro](https://github.com/Inekai-de/Sioni-Windows-Toolkit-Pro)
