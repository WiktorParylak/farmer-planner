# Instalator

- `installer/Setup.cs` (C# 5, WPF) + `installer/Window.xaml` (wczytywany w runtime przez `XamlReader`), kompilowane przez
  `csc.exe` z .NET Framework 4.8 w Windows (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319`) — bez SDK i bez nowych zależności.
- Zewnętrzny exe = okno + osadzony instalator NSIS electron-buildera (`oneClick`, per-user), uruchamiany po cichu
  `/S /currentuser /D=<folder>`. NSIS dalej robi pliki, menu Start, wpis w „Aplikacje” i aktualizację na miejscu.
- Ten sam `Setup.cs` z `/define:UNINSTALLER` → `Farmer Planner Uninstall.exe` w folderze aplikacji; instalator po każdej
  instalacji ustawia na niego `UninstallString` w `HKCU\...\Uninstall\38e229cb-...` (`QuietUninstallString` zostaje NSIS-owy,
  wywołanie z `/S` deinstalator przekazuje do `Uninstall Farmer Planner.exe`).
- Folder zawsze `<wybrany>\Farmer Planner`; brak prawa zapisu → restart z UAC (`--elevated`). Argumenty do testów:
  `--lang=en|pl|de`, `--dir=<folder>`. Fonty (Google Fonts, TTF) pobierane raz do `build-cache/` (w `.gitignore`).
- Teksty okna (EN/PL/DE) są w słowniku `Texts` w `Setup.cs`, nie w `translations.js`.
- `--update` (start z „Aktualizuj teraz” w aplikacji): bez ekranu folderu, czeka na zamknięcie aplikacji, kopiuje folder do `<folder>.backup` i zapamiętuje wpisy rejestru, po NSIS sprawdza wersję exe (ProductVersion); błąd → przywraca kopię i uruchamia starą wersję. Log zawsze w `%TEMP%\Farmer Planner update\setup.log`. Aplikacja zapisuje `farmer_planner_update_attempt` przed wyjściem; jeśli po starcie wersja jest stara, pokazuje komunikat; okno aktualizacji wraca przy każdym starcie, dopóki nowa wersja nie zostanie zainstalowana. Pełny test wymaga dwóch zbudowanych instalatorów i zainstalowanej aplikacji (`npm start` nie instaluje).
