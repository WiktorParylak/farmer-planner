# Farmer Planner — CLAUDE.md

Planer sezonów do **Farming Simulator 25** (pola, uprawy, nawożenie, zwierzęta, pasza), zsynchronizowany z savegame'em.
Aplikacja desktopowa **Electron** (Windows), czysty HTML/CSS/JS, bez frameworka, bez bundlera.
Autor: Wiktor Parylak. Repo: https://github.com/WiktorParylak/farmer-planner

Rozmawiamy po polsku. Kod, komentarze, commity, CHANGELOG i README (EN) — po angielsku.

## Praca na dwóch komputerach

Repo na GitHubie jest jedynym źródłem prawdy między komputerami. Pamięć Claude'a
(`~/.claude/projects/.../memory`) i katalog `.claude/` są **lokalne** — nie synchronizują się.
Wszystko, co ma być wiadome na obu maszynach, trzymaj w tym pliku.
Wyjątek: `.claude/settings.json` jest w repo — są w nim pluginy Claude Code (`enabledPlugins` +
`extraKnownMarketplaces`), więc na drugim komputerze Claude Code sam zaproponuje ich instalację.

**Na początku sesji** (zanim cokolwiek zmienisz):
```bash
git fetch --all --prune
git status                      # czy nie ma niezacommitowanych zmian
git branch -a                   # która gałąź dev/vX.Y.Z jest najnowsza
git switch dev/vX.Y.Z           # najnowsza gałąź wersji (pierwszy raz: git switch -c dev/vX.Y.Z --track origin/dev/vX.Y.Z)
git pull
npm install                     # jeśli package-lock.json się zmienił
```

**Na koniec sesji** (gdy użytkownik mówi, że kończy / przesiada się):
```bash
git add -A
git commit -m "..."
git push -u origin dev/vX.Y.Z   # tylko gałąź robocza — to synchronizacja, nie release
```

Gałęzie robocze mają prefiks `dev/` (`dev/v0.9.8`), a tagi wydań go nie mają (`v0.9.8`), więc nazwy
się nie gryzą. Nigdy nie twórz gałęzi o nazwie `vX.Y.Z` bez `dev/` — koliduje z tagiem wydania
(„src refspec matches more than one”, `git checkout` trafia w tag). Do 2026-10-03 gałęzie nazywały się
`vX.Y.Z`; jeśli na drugim komputerze zostały lokalne `v0.9.7` / `v0.9.8`, po `git fetch --prune`
usuń je (`git branch -D v0.9.7 v0.9.8`) i przełącz się na `dev/v0.9.8`.
Niezacommitowana praca zostaje na jednym komputerze — przypomnij o tym, jeśli sesja kończy się z brudnym drzewem.

Pierwszy raz na nowym komputerze:
```bash
git clone https://github.com/WiktorParylak/farmer-planner.git
cd farmer-planner
npm install
npm start
```
Wymaga Node.js 20+ i Gita. Tożsamość gita: `Wiktor Parylak <parylakw@gmail.com>`.

## Komendy

| Komenda | Co robi |
|---|---|
| `npm start` | uruchamia aplikację (`tools/start.js`): z głównego folderu repo odpala worktree z najnowszą gałęzią `dev/vX.Y.Z` z `.claude/worktrees/`, w innym wypadku `electron .` |
| `npm test` | testy logiki w prawdziwej aplikacji (ukryte okno, ok. 7 min; limit przebiegu 10 min): lista prac, płodozmian, sezony, edycja pola, tłumaczenia, cały samouczek krok po kroku (`tutorial.test.js`: każdy krok ma element i tekst w en/pl/de). Każdy `console.error` aplikacji = porażka — test, który celowo wywołuje błąd, przechwytuje go sam. `FP_TEST_ONLY=tutorial npm test` = tylko pliki z tą nazwą |
| `npm run test:screens` | przegląd ekranów: wszystkie główne ekrany farmy testowej w en/pl/de, sprawdzenie i zdjęcia do `test-output/screens/index.html` (widoczne okno, ok. 1,5 min, nie klikaj w nie) |
| `npm run test:screens -- plan feed-plan` | tylko ekrany, których nazwa zaczyna się od podanych (klucze `VIEWS` w `tests/screens.js`); zdjęcia innych ekranów z poprzedniego przebiegu zostają |
| `npm run build` | electron-builder (NSIS → `dist/payload/`), potem `tools/build-installer.js` → własny instalator `dist/Farmer Planner Setup X.Y.Z.exe` |
| `node tools/build-link-mod.js` | pakuje `link-mod/` w `build-cache/link-mod/FS25_FarmerPlannerLink.zip` (robi to też `npm run build` i aplikacja przy `npm start`) |
| `node tools/build-installer.js --payload <setup.exe> --version X.Y.Z --out <dir>` | owija wydany już instalator NSIS w nowe okno (podmiana instalatora w starym release'ie) |
| `node tools/generate-default-crops.js "<FS25>\data\foliage"` | regeneruje `data/default-crops.json` |
| `node tools/generate-default-agronomy.js "<FS25>\data\foliage"` | regeneruje `data/default-agronomy.json` (dawka wysiewu, plon, słoma z gry podstawowej) |
| `node tools/generate-fill-icons.js "<folder z hud_fill_*.dds>"` | regeneruje `data/fill-icons/*.png` (ikony typów wypełnienia z gry, BC7 → PNG 64 px). Pliki leżą w `dataS.gar` — folder rozpakował gracz (na głównym komputerze `Pictures\fillTypes`) |
| `node tools/generate-default-animals.js "<FS25>\sdk\xmlDoku\character\animals.xml"` | regeneruje `data/default-animals.json` |
| `node_modules/electron/dist/electron.exe tools/generate-app-icon.js` | regeneruje ikonę aplikacji (`Assets/Logo.ico`, `Assets/Icon.svg`) z traktora w `Assets/Logo.svg` |
| `gh release list` | lista wydań |

Nie ma lintera. Przed commitem z logiką uruchom `npm test`, po zmianach w UI też `npm run test:screens -- <ekrany>` tylko dla zmienionych ekranów i obejrzyj zdjęcia (pełny przebieg przed wydaniem); nowa funkcja albo naprawiony błąd = nowy test w `tests/logic/`. Testy nie zastępują przeklikania zmienionej funkcji przez `npm start` i nie obejmują synchronizacji z zapisem gry ani modu Link.

## Gałęzie i wydania

- Każda wersja ma swoją gałąź `dev/vX.Y.Z`, odgałęzioną od **poprzedniej gałęzi wersji** (dev/v0.9.9 z dev/v0.9.8), nie od `main`.
- `main` dostaje wersję przez merge PR z gałęzi `dev/vX.Y.Z` po wydaniu (starsze PR-y mają w nazwie `vX.Y.Z`). Przed planowaniem sprawdź, czy `main` nie jest w tyle — czytaj kod z najnowszej gałęzi `dev/vX.Y.Z`.
- Na głównym komputerze praca bywa w worktree `.claude/worktrees/v0.9.6` (ma checkout najnowszej gałęzi wersji, nazwa katalogu jest historyczna). Na drugim komputerze tego worktree nie ma — wystarczy zwykły checkout gałęzi.
- Wydania: GitHub Releases jako **Pre-release**, tag `vX.Y.Z`, tytuł `Farmer Planner X.Y.Z`, załącznik = **tylko** `dist/Farmer Planner Setup X.Y.Z.exe` (własny instalator; nie `dist/payload/`, nie `.blockmap` — strona bierze pierwszy `.exe` z release'u). Instalatory i zipy **nie trafiają do repo** (`dist/` jest w `.gitignore`).

### Zasady (od użytkownika)

- **Commituj lokalnie. Nie pushuj, nie twórz PR, tagów ani release'ów, dopóki użytkownik wyraźnie nie powie.** Wyjątek: push gałęzi roboczej na koniec sesji, kiedy użytkownik prosi o synchronizację między komputerami.
- **Planowanie wersji jest przyrostowe**: użytkownik podaje zmiany jedną po drugiej. Dopisz każdą do planu i zapytaj krótko „co dalej?" zwykłym tekstem. Nie zamykaj planu (ExitPlanMode) ani nie pytaj o zakres menu wyboru, dopóki nie powie, że to wszystko.
- **CHANGELOG na bieżąco**: każdą zrobioną zmianę dopisz do sekcji `## X.Y.Z — unreleased` w `CHANGELOG.md` w tym samym commicie (data wpisywana przy wydaniu). To samo po polsku w `CHANGELOG.pl.md` (ta sama sekcja wersji, **Nowe / Zmiany / Poprawki**, nazwy jak w polskim UI) — okno „Co nowego” w aplikacji po polsku bierze wersję stąd, a wersji, których tu nie ma, pokazuje po angielsku.

### Wydanie wersji (krok po kroku)
0. `npm test` i `npm run test:screens` muszą przechodzić.
1. `package.json` + `package-lock.json` → nowy `version` (to jedyne miejsce z numerem wersji).
2. `CHANGELOG.md` — nowa sekcja `## X.Y.Z — RRRR-MM-DD` z **New / Changed / Fixed**, w stylu poprzednich wpisów; ta sama data w `CHANGELOG.pl.md`.
3. Teksty tutoriala (EN i PL), jeśli zmieniły się widoki.
4. Commit `Version X.Y.Z: ...` na gałęzi `dev/vX.Y.Z`.
5. Dopiero na polecenie: push, `npm run build`, `gh release create vX.Y.Z --prerelease ...`, PR do `main`.
6. Po merge'u do `main`: przebuduj stronę (push do `farmer-planner-website` albo ręczne uruchomienie workflow *Deploy*; inaczej dopiero nocny build o 04:30 UTC).
   Okno aktualizacji w aplikacji otwiera `farmerplanner.pl/versions/#vX-Y-Z`, a strona wersji czyta `CHANGELOG.md` z `main` —
   bez tego kroku link trafia na stronę bez nowej wersji.

## Architektura

```
src/main/main.js               proces główny: okno, dialogi (IPC show-save/open-dialog), migracja danych
src/main/discord-presence.js   Discord Rich Presence
src/main/updater.js            aktualizacja z aplikacji: pobranie instalatora z GitHuba (.part, rozmiar, sha256), start z --update
src/renderer/index.html        cały UI (jedna strona)
src/renderer/storage.js        magazyny i produkcje: odczyt z zapisu do farm.storage i panel (PRZED renderer.js)
src/renderer/renderer.js       ~5,7k linii — rdzeń: dane farm, sync z zapisem, panele, sezony, ustawienia
src/renderer/motion.js         animacje: pigułka pod aktywną zakładką i w pasku bocznym (MutationObserver), wejście kart/wykresów/liczb przy zmianie widoku (motionViewContent), odliczanie liczb, sygnały zapisu/błędu, szkielety; przy FP_TEST_TMP `data-motion="off"` (PRZED feed.js)
src/renderer/feed.js           planer paszy, mieszalniki, paszowóz (classic <script> PRZED renderer.js)
src/renderer/breed-norms.js    normy rasy: osobny widok w pasku bocznym, wykres z wyborem wieku (PO feed.js, PRZED renderer.js)
src/renderer/supplies.js       zaopatrzenie, plan nawożenia pola, model stawek (PRZED renderer.js)
src/renderer/fields-table.js   tabela planu, okno pola, planer prac, tryb edycji (PO renderer.js)
src/renderer/fields-timeline.js drugi widok planu: oś czasu (PO fields-table.js)
src/renderer/fields-timeline-edit.js edycja planu na osi czasu: przeciąganie, okienko uprawy, klawiatura; ręczne wpisy planu (`manual`) (PO fields-timeline.js)
src/renderer/field-map.js      trzeci widok planu „Mapa”: obraz PDA mapy z polami, warstwy uprawa (piksel po pikselu z densityMap_fruits) / następna / własność i piksel po pikselu PF z zapisu (pH z wapnem w dymku, azot, gleba, plon), ręczne dopasowanie obrazu do pól, dymek, klik otwiera pole, zoom/przesuw (PO rotation.js)
src/renderer/field-map-core.js logika mapy bez DOM-u: `readFieldMap` (pola z uprawionej ziemi zapisu × działki, uprawy z densityMap_fruits: dolne 6 bitów = numer uprawy, górne 6 = faza wzrostu, nazwy numerów z fields.xml głosowaniem pól; obrysy pól z id z działek, kupione działki, warstwy PF z zapisu, skale kolorów z PrecisionFarming.xml), obraz PDA (`<map imageFilename>` → .dds) → PNG 2048 w `Documents\Farmer Planner\cache\map-overview\<mod>\`, kolorowanie warstw, statystyki pól
src/renderer/field-map-worker.js proces potomny (fork, ELECTRON_RUN_AS_NODE): odczyt mapy i robienie obrazu PDA (dekodowanie DDS 4096² trwa kilka sekund); stan folderów modów dostaje z `locatorState()`
src/renderer/rotation.js       płodozmian: cykle, przypisanie pól, auto-uzupełnianie, widok w pasku bocznym (PO fields-table.js)
src/renderer/crop-generator.js generator upraw: zakładka „Generator” płodozmianu, zapotrzebowanie farmy, propozycja, zastosuj/cofnij (PO rotation.js)
src/renderer/multiplayer.js    gra wieloosobowa: wspólny folder (host kopiuje zapis, gracze dołączają), wspólny plan, konflikty, FTP, przewodnik (PO live-link.js)
src/renderer/multiplayer-core.js logika bez DOM-u: kopia zapisu + manifest, plan w folderze (rev.json, history, conflicts), łączenie 3-stronne, podział kluczy lokalne/wspólne
src/renderer/multiplayer-server.js pokoje bez DOM-u: numer pokoju, scrypt + AES-256-GCM, klient API, mirrorStep (kopia folderu ↔ serwer)
src/renderer/multiplayer-rooms.js pokoje: sieć (mpRoomNet), runda z serwerem w mpTick, sekcja pokoju w ustawieniach, zakładanie/dołączanie (PO multiplayer.js)
src/renderer/live-link.js      dane na żywo z moda FS25_FarmerPlannerLink: odczyt modSettings, plakietka „Na żywo”, sekcja w ustawieniach, lista upraw z gry, bele i pryzmy, prognoza, scalanie history.xml z monthly.json (PO today.js)
src/renderer/field-log.js      dziennik pola i podsumowanie sezonu: różnice między kolejnymi zapisami gry w field_log.json (PO fields-table.js)
src/renderer/tramlines.js      narzędzie ścieżek technologicznych: widok, biblioteka, edytor (PO rotation.js)
src/renderer/tramlines-worker.js proces potomny (fork, ELECTRON_RUN_AS_NODE): wycinanie, wklejanie, kopie mapy owoców
src/renderer/tramlines-core.js kodeki GDM / PNG / XCF (wspólne dla workera i renderera)
src/renderer/map-scale.js      narzędzie skalowania mapy ×2: widok, wybór plików (PO tramlines.js)
src/renderer/map-scale-worker.js proces potomny: lista map (mody i mapy podstawowe z data/maps instalacji gry), odczyt warstw, kopia + skalowanie do Documents\Farmer Planner\maps\<mapa>\{backup,scaled}\<data>\
src/renderer/map-scale-core.js strumieniowe skalowanie GDM / GRLE / PNG (paskami, mapy 4x do 32768²); ponowne kodowanie 1:1 daje pliki gry bajt w bajt
src/renderer/mod-manager.js     menedżer modów: biblioteki (foldery modów jak kolekcje FSG Mod Assistant), lista modów z ikonami, problemy, porównanie z zapisem, ModHub (PO map-scale.js)
src/renderer/mod-library-core.js logika menedżera bez DOM-u: mod-libraries.json, skan modDesc, problemy, gameSettings.xml, kopiowanie/przenoszenie, import FSG, lista ModHuba
src/renderer/dds.js             dekoder DDS (DXT1/3/5, BC7, RGBA) dla ikon modów i ikon typów wypełnienia; `ddsIconPng` = DDS → PNG 64 px
src/renderer/fill-icons.js      ikony z gry przy nazwach upraw/produktów/zwierząt: `fillIconHtml(nazwa)` (`data/fill-icons/`, aliasy nazw), najpierw ikony mapy (`setMapFillIcons`) (PO motion.js, PRZED feed.js)
src/renderer/afc-editor.js      edytor AFC: krzywe pobierania/produkcji ras w animals.xml moda AnimalFoodCalculator; z planera hodowli, gdy zapis ma AFC (w ustawieniach tylko przy IS_DEV_BUILD) (PO mod-manager.js)
src/renderer/afc-editor-core.js logika edytora AFC bez DOM-u: parsowanie krzywych, podmiana tylko linii <key>, zapis do zipa z kopią
src/renderer/news.js            aktualności z farmerplanner.pl/news.json: okno przy starcie, przycisk na ekranie startowym, ankiety (PO mod-manager.js)
src/renderer/holiday.js         wygląd świąteczny 6.12–15.01: kolory, śnieg, czapka na logo, powitanie; HOLIDAY_EXTRAS = haki dodatków (PO news.js)
src/renderer/holiday-scene.js   scena ekranu startowego w okresie świątecznym: traktor z choinką
src/renderer/advent.js          kalendarz adwentowy 6–24.12 na ekranie startowym (okienko dziennie, porada + „Pokaż”)
src/renderer/year-review.js     „Twój rok na farmie” 27.12–15.01: karty z monthly.json i farmy, zapis jako obraz
src/renderer/fireworks.js       Nowy Rok: odliczanie od 23:55 31.12, fajerwerki o północy (raz w roku, czekają na otwarte okna)
src/renderer/tooltip.js         dymki w stylu aplikacji zamiast systemowych (title → data-fp-tip)
src/renderer/style.css         style
src/renderer/savegame-soil.js  gleby pól z Precision Farming (parsowanie GRLE); mapa z moda albo mapa podstawowa z folderu instalacji (mapy DLC są zaszyfrowane)
src/renderer/field-ground-core.js powierzchnia pól i pola połączone w grze bez DOM-u: uprawiona ziemia zapisu (densityMap_ground ≠ 0) × działki mapy; spójne kawałki ziemi (pas węższy niż 6 m nie łączy); „Pola z gry” bierze z niej ha bez PF i pyta o połączenie pól
src/renderer/game-install.js   folder instalacji gry (log.txt gry, biblioteki Steama, domyślne foldery) — tam leżą rozpakowane mapy podstawowe data/maps/mapUS…
src/renderer/map-crops.js      uprawy i kalendarz z moda mapy; `readMapFillIcons` = ikony z `<fillTypes>` mapy (`.png` w ścieżce czyta jako `.dds`, `$data…` pomija) → `Documents\Farmer Planner\cache\map-fill-icons\<mod>\` (od nowa po zmianie pliku moda)
src/renderer/mod-locator.js    szukanie folderów modów (gameSettings.xml, FSG Mod Assistant)
src/renderer/mod-files.js      czytanie plików z modów (folder/zip)
src/renderer/animal-mods.js    AnimalFoodCalculator, EnhancedAnimalSystem
src/renderer/breeding-planner.js planer hodowli: ostatnia zakładka panelu Zwierzęta (PO breed-norms.js, PRZED renderer.js)
src/renderer/crop-rotation-mod.js FS25_RealisticCropRotation: historia upraw i choroby z zapisu (tylko odczyt)
src/renderer/moisture-mod.js    FS25_MoistureSystem: wilgotność pola z zapisu i moda, do prognozy plonu
src/renderer/grassland-core.js  logika użytków zielonych bez DOM-u (wspólna z tools/generate-default-agronomy.js)
src/renderer/splash.js          animacja startowa z Assets/Logo.svg (przed renderer.js, własny zasięg)
src/renderer/animal-images.js  obrazki ras z modów
src/renderer/translations.js   wszystkie teksty (TRANSLATIONS + słowniki nazw), en i pl
src/renderer/translations-de.js teksty niemieckie (te same klucze), dołączane w translations.js
src/renderer/tutorial.js       samouczek (drugi <script> po renderer.js)
src/renderer/settings.js       ustawienia aplikacji (settings.json w folderze danych)
src/renderer/diagnostics.js    plik diagnostyczny do zgłoszeń (Ustawienia → Pomoc)
data/                          dane bazowej gry dołączone do aplikacji (`fill-icons/` = ikony typów wypełnienia z gry, z `tools/generate-fill-icons.js`)
link-mod/                      mod-łącznik FS25_FarmerPlannerLink (modDesc + Lua); zip w paczce aplikacji jako extraResources
installer/                     własny instalator/deinstalator (Setup.cs + Window.xaml, poza paczką aplikacji)
tools/                         skrypty deweloperskie (nie są używane w runtime)
tests/                         testy: run.js (folder tymczasowy, limit czasu), electron-main.js (start aplikacji, sprawdza izolację), logic/*.test.js, screens.js
docs/                          logo i screenshoty do README
```

- `nodeIntegration: true`, `contextIsolation: false` — renderer używa bezpośrednio `require('fs')` itd.
- Kolejność skryptów w `index.html`: `feed.js`, `supplies.js`, `market.js`, `storage.js`, `breed-norms.js`, `renderer.js`, `fields-table.js`, …, `mod-manager.js`, `news.js`, `tutorial.js` — zwykłe `<script>` ze wspólnym globalnym zasięgiem. Pliki przed `renderer.js` mają na górnym poziomie tylko stałe, stan i funkcje (nic nie czyta `fs`/`t()`/DOM-u renderera przy ładowaniu); pliki po nim mogą podpinać listenery do jego elementów. `renderer.js` nie może przy ładowaniu wołać funkcji z plików ładowanych po nim (start aplikacji jest w `DOMContentLoaded`). Nie deklaruj drugi raz `const fs`/`path` w tych plikach — kolizja nazw w globalnym zasięgu.
- Dane farm: `Documents\Farmer Planner` (migracja ze starego `%APPDATA%\FarmerPlanner`). Ustawienia aplikacji (język, Discord, aktualizacje, samouczek, sortowanie): `Documents\Farmer Planner\settings.json` przez `getSetting`/`setSetting` — nie `localStorage`. Stan okna: `userData/window-state.json`.
- Aplikacja tylko **czyta** pliki gry, nigdy ich nie modyfikuje — z dwoma wyjątkami. Pierwszy (zgoda użytkownika 2026-10-28): narzędzie ścieżek technologicznych nadpisuje `savegameN\densityMap_fruits.gdm` oraz (zgoda użytkownika 2026-11-02, czyszczenie chwastów pod wklejanymi ścieżkami) `savegameN\densityMap_weed.gdm`, tylko przy zamkniętej grze (sprawdza proces `FarmingSimulator2025*`, gra to `FarmingSimulator2025Game.exe`), po kopii do `savegameN\farmer_planner_backup\` (5 ostatnich), po zdekodowaniu nowego pliku i porównaniu z oczekiwanymi wartościami (opcjonalnie też grleConverterem), przez plik tymczasowy + rename. Menedżer modów (zgoda użytkownika 2026-11-06) zmienia w `gameSettings.xml` tylko atrybuty `active`/`directory` tagu `<modsDirectoryOverride>` — przy zamkniętej grze, po kopii do `Documents\Farmer Planner\backups\gameSettings\` (5 ostatnich), przez plik tymczasowy + sprawdzenie, że poza tagiem nic się nie zmieniło; w folderach bibliotek modów kopiuje, przenosi, zmienia nazwy, dodaje, pakuje i rozpakowuje mody, a usuwa tylko do Kosza; listę bibliotek trzyma w `Documents\Farmer Planner\mod-libraries.json`, a kolekcje FSG importuje raz (bez śledzenia ich configu). Dane o aktualizacjach: `https://jtsage.dev/modHubData25_combo.json` (ta sama lista co w FSG Mod Assistant), cache 24 h w `Documents\Farmer Planner\cache\modhub.json`. Aktualizacja moda: CDN Giants (`cdnNN.giants-software.com/modHub/storage/...`) odrzuca (403) pobieranie przez program i nawet bezpośredni link otwarty w przeglądarce — plik wydaje tylko przycisk Download na stronie moda. Dlatego aplikacja otwiera stronę moda w przeglądarce (`shell.openExternal`), gracz klika Download, a aplikacja czeka na zip w folderze Pobrane (`get-downloads-dir`) i dopiero wtedy podmienia mod. Nie obchodź tej blokady (udawany User-Agent, Referer itp.). Edytor AFC (zgoda użytkownika 2026-11-15 dla autora, 2026-11-22 rozszerzona na wszystkich graczy: przycisk w planerze hodowli, tylko gdy zapis farmy ma aktywny AnimalFoodCalculator; w ustawieniach → Deweloper dalej tylko przy `IS_DEV_BUILD`) zapisuje w folderze mods tylko `FS25_AnimalFoodCalculator.zip` — ten, który wczytuje zapis (`locateMod`) — w nim tylko wpis `xmls/animals.xml` (podmiana linii `<key>` zmienionych krzywych, reszta pliku bajt w bajt): przy zamkniętej grze (sprawdzane po potwierdzeniu, tuż przed zapisem), po kopii zipa do `Documents\Farmer Planner\backups\afc-mod\` (5 ostatnich + stała kopia `…_original_<wersja>.zip` pierwszej zmiany każdej wersji moda, której rotacja nie usuwa), nowy zip obok jako `.fp-new`, sprawdzenie CRC i rozmiarów wszystkich wpisów, dopiero potem rename. Przywracanie sprawdza CRC kopii przed podmianą; resztki przerwanego zapisu (`.fp-edit`/`.fp-new`) edytor usuwa przy otwarciu. Pozostałe zabezpieczenia: okno z wyjaśnieniem za pierwszym razem, ostrzeżenie przed zapisem, gdy `referenceSource` AFC ≠ `custom`, wartości 0…10 × krzywa moda/gry podstawowej, cofanie, pytanie o niezapisane zmiany przy wyjściu i zamykaniu aplikacji, ponowne wczytanie danych farmy po zapisie. Zapisane krzywe pamięta w `Documents\Farmer Planner\afc-editor\changes.json` (do nałożenia na nową wersję moda). Nie rozszerzaj zapisu na inne pliki gry bez pytania. Mod-łącznik (`link-mod/`) pisze tylko własne pliki do `modSettings/FS25_FarmerPlannerLink/savegameN/`: `live.xml` (co 10 s), `fields.xml`, `data.xml` (z rasami zwierząt: ceny, wiek u handlarza, mioty EAS) `animals.xml` (budynki, stada, dziennik porodów; odczyt co 15 s) i `history.xml` (po jednym wpisie na zakończony dzień gry: pieniądze według kategorii, saldo, kredyt, liczba zwierząt; ok. 24 miesięcy gry, zostaje między grami, dni od bieżącego dnia wczytanego zapisu w górę usuwa) — tylko po zmianie, każdy z atrybutem `session`; czyta po jednym polu na własnej kopii `FieldState`, nie podmienia funkcji gry i nie wysyła zdarzeń — tak ma zostać. Dane na żywo służą tylko do wyświetlania i obliczeń planera: nic zapisywanego w farmie (`farm.fields`, dziennik pól, nowy sezon, `farm.breedingPlans`) ich nie używa. Wyjątki: (zgoda użytkownika 2026-11-22) dziennik porodów z `animals.xml` jest sumowany do `farm.offspringCalibration` (młode na matkę dla danej rasy i zestawu modów zwierząt, każde zdarzenie raz — klucz w `_seen`); (zgoda użytkownika 2026-11-28) dni z `history.xml` trafiają do `monthly.json` (`mergeLinkHistory` w `live-link.js`) — tylko dni, które zapis gry już minął (`day < gameDay` zapisu), nigdy w miejsce dnia z zapisu (dzień z zapisu wypiera dzień z Linka), miesiąc bez żadnego zapisu dostaje wiersz `fromLink`, dni z Linka są w `row.linkDays`, a „Usuń dane z Linka z historii” (`farm.linkHistoryAfter`) je usuwa i nie wpuszcza ponownie. Nic innego z Linka nie trafia do farmy. Gleba PF z Linka (`fields.xml`: `pfSoil` = udziały gleb 0..3, `pfHa`, `pfSampled`, a z części z próbkami `pfPh`, `pfPhOptimal`, `pfPhCoverage`, `pfLime` = kroki pH × ha do optimum, `pfN`, `pfNCoverage`) zastępuje w `pfFieldData` dane z zapisu tylko na czas działania gry (wapno, plan nawożenia, sekcja *W grze teraz* w oknie pola), a „Wczytaj z gry” bierze z niej gleby tylko wtedy, gdy plików mapy nie da się odczytać (DLC). Komenda konsoli `fplDiagnostics` (tylko odczyt) wypisuje do `log.txt` budowę `g_precisionFarming` i finansów farmy — z jej wyniku od użytkownika powstanie odczyt gleby PF na żywo. Logikę Lua sprawdza się w fengari doinstalowanym poza repo (`npm install fengari` w katalogu tymczasowym) na atrapie API gry. Gracz sam kopiuje zip moda do folderu mods — aplikacja nic nie zapisuje w folderze gry. Format (atrybut `format` w `live.xml`) zmieniaj razem w Lua i w `live-link.js`. Moda nie da się tu uruchomić w grze: logikę można sprawdzić w maszynie Lua (fengari) na atrapie API gry, a prawdziwy test robi użytkownik. Narzędzie skalowania mapy **nie** pisze do folderu mods ani do zapisu: oryginały i przeskalowane pliki trafiają do `Documents\Farmer Planner\maps\<mapa>\`, gracz sam kopiuje wynik do moda albo zapisu. Ścieżki = piksele z wartością 0 (brak uprawy) na uprawionej glebie (`densityMap_ground` ≠ 0), w wąskiej linii; biblioteka: `Documents\Farmer Planner\tramlines\<mapTitle>\<nazwa>.png` + `.json` (przycięte do bboxa + przezroczysty margines 64 px). Testuj tylko na kopiach zapisów.
- Gra wieloosobowa (zgoda użytkownika 2026-12-02, `multiplayer.js`): wspólny folder gracza (OneDrive/Drive/Dropbox/Syncthing) z `share.json`, `save\` (kopia plików z `SHARED_SAVE_FILES` + `manifest.json` z sha1, pisany NA KOŃCU; odbiorca czyta zapis dopiero, gdy wszystko się zgadza) i `plans\<gameFarmId>\` (`files\`, `rev.json` pisany na końcu, `history\` 20 ostatnich, `conflicts\`). Host = farma z `shareDir` i własnym zapisem (gry albo z FTP); gracz = `saveSource: 'shared'`, `saveGamePath` w `<share>\save`. Plan: tik co 5 s, porównanie skrótów (baza w `share-state.json` w folderze farmy, lokalny), łączenie pole po polu (listy z `id`), konflikt → okno, przegrana strona do `conflicts\`. Klucze z `LOCAL_FARM_KEYS` (ścieżka zapisu, FTP, autoSync, gameFarmId…) nigdy nie idą do folderu. FTP (`basic-ftp`) tylko LIST + RETR do `Documents\Farmer Planneremote-saves\<id farmy>\savegame`; hasło szyfrowane `safeStorage` w procesie głównym (IPC `mp-encrypt`/`mp-decrypt`), poza eksportem i diagnostyką; nie wyłączaj weryfikacji TLS. Zapis poza `savegameN` (kopia) bierze folder gry z `LOCAL_GAME_DIR` (`gameDirForSave` w `mod-locator.js`) i nie ma danych na żywo. Prawdziwy test (dwa komputery, chmura, serwer FTP) robi użytkownik.
- Pokoje na farmerplanner.pl (zgoda użytkownika 2026-12-04, `multiplayer-server.js` + `multiplayer-rooms.js`): zamiast folderu w chmurze serwer strony (`farmer-planner-website/public/sync/api.php`, dane w `fp-data/sync/` poza `public_html`). Farma ma `farm.room` (`room`, `memberId`, `host`, `name`, `tokenEnc`/`keyEnc`/`passEnc` przez `safeStorage`) i `shareDir` = własna kopia pokoju w `Documents\Farmer Planner\server-shares\<pokój>-<member>\` — cała logika folderu działa na niej bez zmian, a `mirrorStep` przenosi pliki (najpierw zwykłe, `rev.json`/`manifest.json` na końcu i tylko przez `ifVer`, 409 = ktoś był szybszy). Szyfrowanie end-to-end: losowy `roomKey` (nigdy nie wychodzi z komputerów graczy), z hasła scrypt → `joinToken` (serwer trzyma sha256) + klucz, który opakowuje `roomKey`; nazwy plików na serwerze = HMAC ścieżki. Serwer nie może dostać niczego jawnego (nazwy, zapisu, planu) — tak ma zostać. `room` nie trafia do eksportu ani diagnostyki. `tests/fake-room-server.js` to `api.php` w pamięci — zmiana API w jednym miejscu wymaga zmiany w drugim. `public/sync/status.json` (`enabled: false`) wstrzymuje pokoje bez wydania aplikacji. Publikacja `api.php` = push strony, tylko na polecenie.
- Gra na zmianę (2026-12-05): wysyłający zapis ≠ właściciel pokoju. `share.json` ma `sender { id, name, at }` (id = `room.memberId` albo lokalne `farm.mpMemberId` w folderze); manifest ma `byId` i `gameDay` (`currentDay` z `environment.xml`). „Teraz ja wysyłam zapis…” (`mpTakeOver`) ustawia nadawcę, potem kopiuje zapis gracza; `mpCheckSender` w każdym tiku przełącza dawnego nadawcę na czytanie (`saveSource: 'shared'`, jego zapis zostaje w `mpOwnSavePath`). Cały zapis gry gracze przesyłają sobie sami — aplikacja niczego nie wgrywa do folderu gry. Właściciel (`room.host`, flaga w `api.php`: hasło, usuwanie, zamknięcie) się nie zmienia; `api.php` nie wie, kto wysyła zapis.
- Tłumaczenia: `TRANSLATIONS` (`en` / `pl` / `de`) w `translations.js` + `translations-de.js`, funkcja `t(key)`, atrybuty `data-i18n` w HTML. Każdy nowy tekst w UI — klucz we **wszystkich trzech** językach (`APP_LANGUAGES` w `renderer.js`); brakujący klucz DE spada na EN. Są też `MONTH_/CROP_NAME_/ANIMAL_SPECIES_/PRODUCTION_FILLTYPE_TRANSLATIONS`.
- Skrypty w `tools/` powielają parsery z `renderer.js` (regex zamiast DOMParser) — zmiana schematu parsowania w jednym miejscu wymaga zmiany w drugim.

### Farmer Planner Link: komenda `fplDiagnostics` (do zrobienia w grze)

Po co: rozpoznanie danych gry, których kod moda jeszcze nie zna (tak powstał odczyt gleby PF na żywo, `FPL:readPfSoil`), i potwierdzenie, gdzie gra trzyma finanse dnia (`farm.stats.finances`).
Kod moda ich nie zna (PF w zipie jest skompilowany), więc komenda wypisuje do logu, co jest w pamięci gry. Tylko czyta.

1. `node tools/build-link-mod.js` → skopiuj `build-cache/link-mod/FS25_FarmerPlannerLink.zip` do folderu modów, którego gra używa (przy `modsDirectoryOverride` w `gameSettings.xml` to folder biblioteki, na głównym komputerze `Farming - misc\MODY\Mody - Solek`), nadpisując stary zip — przy zamkniętej grze. Numer wersji (3.0.0.0) się nie zmienia, więc po nim nie widać, czy zip jest nowy; nie zostawiaj obok rozpakowanego folderu `FS25_FarmerPlannerLink`.
2. Włącz konsolę deweloperską: w `My Games\FarmingSimulator2025\game.xml` w `<development>` ustaw `<controls>true</controls>` (przy zamkniętej grze).
3. Wczytaj zapis z aktywnymi modami `FS25_FarmerPlannerLink` i `FS25_precisionFarming`, na farmie z co najmniej jednym własnym polem (najlepiej po pobraniu próbek gleby).
4. Otwórz konsolę klawiszem `~` (tylda; drugie naciśnięcie = pole do wpisywania komend), wpisz `fplDiagnostics` (pierwsze własne pole) albo `fplDiagnostics 7` (pole nr 7) i Enter.
5. Wynik jest w `My Games\FarmingSimulator2025\log.txt` w liniach zawierających `[FarmerPlannerLink]` (przed nimi stoi data i godzina), od `diagnostics 3.0.0.0` do `diagnostics done`; log zapisuje się na bieżąco, gry nie trzeba zamykać. Na komputerze z grą Claude czyta `log.txt` sam — wystarczy napisać „gotowe”; na drugim wklej te linie. Linia `diagnostics failed: …` = błąd w komendzie, też go przekaż.
6. Dla odczytu pola: zapisz, co gra pokazuje dla tego pola w menu Precision Farming (rodzaj gleby, pH, azot, czy są próbki), żeby porównać z liniami `field read`, `soil type`, `pH`, `N`.

Wynik z 2026-11-29 (Solek, pole 7): mapy PF to `bitVectorMap` bez metod odczytu w punkcie — `soilMap` (kanały 0–1 rodzaj, kanał 2 = próbka), `pHMap` (0–4, 1…31, `pHValuePerState=0.125`, skala 4,50–8,25), `nitrogenMap` (0–5, 1…45, `amountPerState=5`, skala 0–220 kg/ha, osobna mapa `bitVectorMapNOffset`, funkcja `getTargetLevelAtWorldPos`), `coverMap` (1–4, `sampledValue=8`). Czyta się je jak kamienie: `DensityMapModifier` + `field:getDensityMapPolygon()` + `executeGet` (z filtrem z innej mapy jako maską: `DensityMapFilter.new(mapId, kanał, liczba)`). pH = 4,5 + (v−1)·0,125 (tabela `pHValues`), N = (v−1)·5 kg/ha (`nitrogenValues`), optimum pH dla gleby = `valueTransformations[soilTypeIndex].optimalValue` (13/17/19/21 → 6,0/6,5/6,75/7,0). pH i N są w mapie także bez próbek — Link liczy tylko pobrane (maska z kanału 2 `soilMap`); odczyt z zapisu w `savegame-soil.js` bierze całe pole. Gleba pola 7 z Linka zgadza się z `precisionFarming_soilMap.grle` co do piksela. Finanse: `farm.stats.finances` = bieżący dzień, `financesHistory` = 4 poprzednie — `history.xml` czyta dobrze.

Jeśli w `modSettings/FS25_FarmerPlannerLink/savegameN/live.xml` jest atrybut `errors="…"`, wklej go też — to części moda, które w grze nie zadziałały.

## Instalator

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

## Dane gry (komputer główny)

Ścieżki dotyczą głównego komputera; na drugim mogą być inne albo gry może nie być wcale.
Na komputerze z OneDrive (Dokumenty przekierowane) katalog gry to `C:\Users\paryl\OneDrive\Dokumenty\My Games\FarmingSimulator2025`,
a instalacja Steam `C:\Program Files (x86)\Steam\steamapps\common\Farming Simulator 25` (`data\foliage`, `sdk\xmlDoku`; reszta danych gry jest w `dataS.gar`).

- Katalog gry: `C:\Users\paryl\Documents\My Games\FarmingSimulator2025`. Farma Solek = `savegame2`, mod mapy rozpakowany w `mods/FS25_Solek` (config `map/mapUS.xml`).
- Dawki wysiewu PF: `mapUS.xml <precisionFarming><seedRateMap>` nadpisuje część upraw, reszta w `mods/FS25_precisionFarming.zip/PrecisionFarming.xml`.
- Udział gleb na polu **nie jest zapisany** — PF liczy go z `savegame2/precisionFarming_soilMap.grle` (1024², 2 m/px, `value & 3` = gleba 0..3 → loamySand, sandyLoam, loam, siltyClay; bit 4 = pobrana próbka) × `mods/FS25_Solek/map/data/infoLayer_farmlands.grle` (4096², wartość = id działki).
- Wielokąty pól: `map/mapUS.i3d` → TransformGroup `fields` → `fieldNN` → `polygonPoints`. Świat x,z ∈ [-1024, 1024], piksel = (w + 1024) × res / 2048.
- Zużycie nasion/nawozu per działka: `savegame2/precisionFarming.xml <farmlandStatistics>`.
- Format GRLE: nagłówek 21 B, szerokość = u16LE@6 × 256, wysokość = u16LE@10 × 256; RLE: bajt v, jeśli następny == v → run, licznik = suma bajtów 0xFF + bajt końcowy, emituj count+1 dodatkowych kopii.
- `mods/FS25_sowingMachineRollerReady.zip` został spatchowany 2026-09-27 (wał nie potraja zużycia nasion); oryginał w `Documents\Farming - misc\mod_backups`.

Farma testowa `DEV – farma testowa` (id `1000000000001`) jest generowana od zera przez `src/renderer/dev-farm.js` — bez savegame'u, nie jest kopią żadnej farmy. Włącza się w ustawieniach aplikacji (zębatka na ekranie startowym → *Deweloper*, widoczne tylko przy `npm start`); *Odtwórz farmę testową* stawia ją od nowa, wyłączenie usuwa. Nowy stan do przetestowania → dopisz go w `dev-farm.js`. Testuj na niej, nie na prawdziwych farmach.
Testowanie bez gry na drugim komputerze: skopiuj folder farmy z `Documents\Farmer Planner` (lub zrób eksport kopii zapasowej farmy w aplikacji) i, jeśli potrzebny jest sync, sam folder savegame'u.

## Strona www

- **https://farmerplanner.pl** — strona produktu w osobnym, **prywatnym** repo `WiktorParylak/farmer-planner-website`, sklonowanym obok tego (`PROJEKTY\farmer-planner-website`). Hosting SEOHOST, deploy przez GitHub Actions (FTPS) przy pushu na `main` tamtego repo. Szczegóły w jego CLAUDE.md.
- Screenshoty na stronie i w README są **angielskie**, robione z farmy testowej (`dev-farm.js`, przemianowanej na „Green Valley Farm”) skryptem `npm run screenshots` w repo strony. Po zmianach w UI odśwież je tam i skopiuj PNG do `docs/` tutaj.
- README (EN i PL) ma ten sam układ i teksty co strona; zmiany funkcji opisuj w obu miejscach. Logo w README: `docs/logo-light.svg` (ciemne, jasny motyw GitHuba) i `Assets/Logo.svg` (białe, ciemny motyw).
- Repo na GitHubie ma ustawione Website = farmerplanner.pl, opis i tematy (fs25, farming-simulator-25…).

## Aktualności (news)

Wpisy, które gracze widzą przy starcie aplikacji (raz) i pod przyciskiem „Aktualności” na ekranie startowym.
Źródło: `public/news.json` w repo strony (`farmer-planner-website`) → `https://farmerplanner.pl/news.json`.
**Publikacja = commit + push na `main` repo strony** (deploy GitHub Actions), więc tylko na polecenie użytkownika.

- Format: `{ "format": 1, "posts": [ ... ] }`, najnowszy wpis na górze. Pola wpisu: `id` (unikalny, nigdy się nie zmienia —
  po nim aplikacja pamięta, co gracz widział), `date` (RRRR-MM-DD), `title` `{ en, pl, de }`, opcjonalnie `accent`
  (`green|orange|blue|red|gold`), `size` (`normal|large`), `minVersion`/`maxVersion`, `until` (RRRR-MM-DD), `pinned`
  (pokazuj przy każdym starcie, aż gracz kliknie „Nie pokazuj więcej”), `blocks`.
- Klocki (`blocks`): `banner` (`image`, `alt`), `text` (`en`/`pl`/`de`, Markdown jak w CHANGELOG + linki `[tekst](https://...)`),
  `image` (`image`, `caption`), `gallery` (`images: [{ image, caption }]`), `callout` (`tone: info|warning|new`, `en`/`pl`/`de`),
  `poll` (`id`, `question`, `options: [{ id, en, pl, de }]`, `multi`, `until`), `button` (`url` https, `label`, `style: primary|secondary`), `divider`.
  Nieznany typ klocka aplikacja pomija — wpis używający nowego klocka dostaje `minVersion` wersji, która go zna.
- Obrazki: ścieżki względem `https://farmerplanner.pl/news/` (folder `public/news/img/`), jpg/png/webp, do 2 MB. Inne domeny są odrzucane.
- Ankiety: `public/news/vote.php` sprawdza ankietę i opcje w `news.json`, jeden głos na instalację (losowy identyfikator, bez danych osobowych; nie trafia do pliku diagnostycznego).
- W aplikacji wszystko jest w `src/renderer/news.js`; testy podstawiają sieć (`newsNet`, `FT.fakeNews()`), `npm test` nigdy nie łączy się z farmerplanner.pl.
- Podgląd bez publikowania: przy `npm start` Ustawienia → Deweloper → *Pokaż testowe aktualności* otwiera dwa wpisy testowe (`NEWS_DEV_SAMPLE` w `news.js`, wszystkie typy klocków + ankieta z głosami w pamięci). Nowy klocek → dopisz go tam.

## Konwencje

- Styl kodu: dopasuj się do otoczenia w `renderer.js` (4 spacje, `function`, bez klas/modułów ES, DOM przez `document.getElementById`).
- **UI nowej funkcji ma wyglądać jak reszta aplikacji, nie jak surowy HTML.** Zanim dodasz kontrolkę, znajdź podobną już istniejącą
  (kafle dawek `.feed-ration-tile`, chipy, `.barn-straw-toggle`, sekcje `.barn-section`, `.hub-panel-subtitle`) i użyj jej klas
  albo tych samych tokenów (`--color-*`, `--radius-*`, `--fs-*`, `--font-body`); żadnych gołych checkboxów ani kolorów wpisanych na sztywno.
  Trzymaj się wytycznych z umiejętności `better-ui` / `better-layout` / `better-writing` (wyrównanie do lewej, czytelna hierarchia,
  krótkie teksty, tekst się zawija i nie wychodzi poza panel, widoczny fokus, `aria-pressed`/`aria-label`).
  Nowy widok lub stan dopisz do `tests/screens.js` i **obejrzyj jego zrzut** z `npm run test:screens` (en/pl/de) przed commitem —
  sam zielony test nie wystarczy.
- Commity: krótki tytuł po angielsku w trybie rozkazującym („Show the in-game day next to the month in the header").
- Nie commituj binariów (instalatorów, zipów, PDF-ów z materiałami do KingMods) — należą do GitHub Releases albo poza repo.

