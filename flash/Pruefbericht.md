# Sioni Song Studio 0.1.40
## Prüfung vom 13. Dezember 2026

**Windows x64** · 467.034.938 Byte · Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe

**SHA-256** `b59c441debb8c5cb0bca2d378c1f0e93b84df1c9204f57a1013c01317b7cd22c`

### Titel, Texte und Stimme

Bei leerem Titelfeld speicherte Flash bisher die ersten 64 Zeichen der Musikbeschreibung. Der neue Auftrag verwendet den vorhandenen lokalen Qwen-Titelgenerator mit niedriger Priorität. Ein eigener Titel hat Vorrang. Technische Angaben, erkennbare Promptanfänge und überlange Antworten werden verworfen. Falls das Titelprogramm fehlt, später als die Musik fertig wird oder keinen verwendbaren Vorschlag liefert, versucht die Erweiterung eine Refrainzeile und danach eine kurze Auswahl thematischer Ersatztitel. Die Quelldaten bleiben erhalten.

Die Tests mit zwei Beispielbeschreibungen prüfen ausdrücklich, dass der Fallback keine halb abgeschnittene Anweisung zurückgibt. Die Bearbeitung in der Bibliothek verändert die vorhandenen Namen erst nach einer individuellen Bestätigung oder dem Verlassen des Eingabefelds. Escape verwirft den Vorschlag. Es gibt keine automatische Umbenennung alter Songs.

Mit Gesang kann das vorhandene ACE-Step-Sprachmodell Text erzeugen. Das Hilfsprogramm bereitet ausschließlich den Text vor und gibt seinen Speicher vor der Musiksynthese frei. Bei einem Instrumentalstück oder eigenem Songtext entfällt dieser Aufruf. Die Gesangswahl wird über die Musikbeschreibung weitergegeben. Der Wunsch ist keine Garantie für das hörbare Ergebnis. Die Flash-Engine unterstützt keine Stimmprofile. Die Engine für die Musik bleibt Flash.

### Windows-Download aus 0.1.39

In der Modellverwaltung von 0.1.38 erschien „failed to persist temporary file: Zugriff verweigert (os error 5)“. Welche Datei in diesem Fall gesperrt war, ließ sich nicht ermitteln. Der alte Code verwendete dieselbe Speicherroutine für mehrere Zwecke. Beim Verschieben einer Teildatei konnte ein Fehler dazu führen, dass sie verworfen wurde.

0.1.39 aktualisiert den Fortschritt direkt und behandelt Schreibfehler bei Zwischenmeldungen getrennt vom Download. Die Übernahme eines geprüften Modells schützt vorhandene Dateien und behält bei einer gescheiterten Übernahme die Quelle. Die Modellverwaltung zeigt nach einem Fehler die neu eingelesenen Dateigrößen. Bei einer vollständigen Teildatei erscheint **Prüfen und übernehmen**. Bei einer angefangenen erscheint **Fortsetzen**. Wenn keine verwertbare Teildatei vorhanden ist, bleibt **Herunterladen**.

### Durchgeführte Prüfungen

| Bereich | Ergebnis |
| --- | --- |
| Rust | 19 reguläre Tests unter Linux bestanden. Die zwei separat aufgerufenen Tests für die Oberfläche und das echte Q8-Modell bestanden ebenfalls. |
| Sperren und Schreibfehler | Simulierte Windows-Fehler 5, 32 und 33, offener Leser, blockierter Status, gesperrter Prüfvermerk, vorhandenes Ziel, Abbruch beim Kopieren und falsche Prüfsumme geprüft. |
| Q8 | Die Originaldatei mit 6.772.986.560 Byte lag unter dem Namen der Teildatei im Testordner. Die App hat sie über den echten Rust-Auftrag mit SHA-256 geprüft, übernommen und wiedererkannt. Kein Netzabruf im Übernahmetest. |
| Auftrag und Abbruch | Der Browser übergab einen Auftrag an die echte Rust-Verarbeitung mit dem SQLite-Schema von 0.1.37. Nach dem Abbruch vor dem Netzabruf blieben keine Testeinträge in der Bibliothek. |
| Ansicht | Entpackte Programmoberfläche in Chromium bei 1366 × 768, 1600 × 900, 1920 × 1080 und 2560 × 1440. Downloadfortschritt, Abbruch, Fortsetzen, Prüfen, Übernahme, Modellfilter, Fehlermeldung mit nur einer Schaltfläche „Erneut prüfen“, Gesang, Ergebnisanzeige und Engine-Wechsel geprüft. Diese Oberfläche nutzte für die simulierten Gerätezustände und Ergebnisse Testdaten. |
| ACE-Step XL | Die Oberflächentests prüften zwei Varianten je Auftrag. Automatische Zielwerte von 154, 167 und 223 Sekunden sowie manuelle 83 Sekunden wurden wie erwartet übergeben. Dies war kein Test der tatsächlichen Audiodauer. |
| Gesang und Titel | An der Oberfläche wurden der automatische Textweg, der vorherige Entwurf mit Abbruch, die manuelle Texteingabe, das Übernehmen eines Vorschlags und Escape mit Testdaten geprüft. Die Rust-Integration nutzt für den Prozessvertrag Testprogramme und eine echte WAV-Aufnahme. Der 4B-Test prüft die Dateiauswahl, den Aufruf von Vulkan0 und die Übergabe an Flash. Er hat keine 4B-Inferenz ausgeführt. |
| Textmodell | Separater Test mit echtem ACE-Step 0,6B Q8, SHA-256 bdaf9e292d4470f31c19cafeaca1b74936a114667e3a85e5d33b65247e9908ec, und dem zugehörigen Quellstand 6013134 unter Linux auf der CPU. Im Modus inspire entstand ein deutschsprachiger Entwurf mit 1.122 Zeichen. Er enthält sprachliche Fehler und erfundene Wörter. Die Textqualität des 4B-Modells wurde hier nicht gemessen. |
| Audio | Techniktest mit echtem Flash Q8 unter Linux. Der getrennte CPU-Prüfaufbau verwendet dateigestützte Rechenpuffer und die direkte Faltung des Decoders. Er lieferte 5,00 Sekunden Stereo, 48 kHz, 24 Bit PCM, Spitzenpegel −5,3 dBFS. Beide Kanäle enthalten Signal. Die WAV-Datei wurde mit der Rust-Speicherfunktion in eine isolierte Bibliothek aufgenommen. Dieser Test gibt keine Auskunft über die Geschwindigkeit der Windows-Anwendung. |
| Windows-Paket | Die Windows-x64-Bibliothek und die Testprogramme wurden erfolgreich kompiliert. 118 Installationsdatenströme, Prüfsummen, 23 eingebettete Oberflächenressourcen und die Importtabellen des Hosts, der Flash-Bibliothek und der Audioanwendung wurden überprüft. Die 107 unveränderten Datenströme stimmen mit der Grundlage 0.1.37 überein. |

### Grenzen

Die Tests liefen unter Linux. Eine vollständige Installation auf Windows 11, der konkrete Zugriffskonflikt, die Vulkan-Beschleunigung auf einer Radeon RX 7900 XT und der Windows-Aufruf des Qwen-Titelprogramms wurden nicht geprüft. Für F16 gab es in diesem Durchlauf keinen vollständigen Audiotest. Das Projektarchiv enthält die binäre Grundlage 0.1.37 und die Quellen der Flash-Erweiterung. Der ältere Kern liegt nicht als vollständiger Quellbaum vor.
