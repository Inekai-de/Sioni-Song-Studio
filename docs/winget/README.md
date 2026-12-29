# WinGet · Sioni Song Studio

**Entwurf für Windows x64** · Die Prüfsumme stammt aus dem heruntergeladenen Setup und wurde mit GitHub abgeglichen. Die vier YAML-Dateien wurden gegen die Microsoft-Schemata 1.12.0 geprüft. Der Entwurf wurde nicht bei Microsoft eingereicht.

**Windows x64 draft** · The downloaded installer matches the GitHub SHA-256 digest. The four YAML files passed checks against Microsoft’s 1.12.0 schemas. This package has not been submitted to Microsoft.

## Windows-Test / Windows validation

Im Ordner `docs/winget` ausführen. / Run from `docs/winget`.

```powershell
winget validate --manifest ./manifests/s/Sioni/SongStudio/0.1.40
```

Vor der Einreichung auf einem frischen Windows-System die Paketkennung, Installationsrechte, unbeaufsichtigte Installation, angezeigte Version, Updates und Deinstallation prüfen. Für die Nutzung bis dahin das [Setup](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe) herunterladen.

Before submission, check the package identifier, privileges, silent installation, displayed version, upgrade and removal on a clean Windows system. Until then, download the [installer](https://github.com/Inekai-de/Sioni-Song-Studio/releases/download/sioni-v0.1.40/Sioni-Song-Studio-0.1.40-Setup-Windows-x64.exe).

[Microsoft WinGet documentation](https://learn.microsoft.com/windows/package-manager/package/manifest)
