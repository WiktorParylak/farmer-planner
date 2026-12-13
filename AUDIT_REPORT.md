# Farmer Planner — audyt aplikacji

- **Data:** 2026-12-06.
- **Gałąź i commit:** gałąź `dev/v0.11.5-breed-fixes`, commit `7add51c`. Numery linii odnoszą się do tego commita.
- **Zakres:** proces główny Electrona, wszystkie 51 plików `src/renderer/*.js`, `index.html`, `style.css`, `link-mod/`, `installer/`, `tools/`, `tests/`, `package.json`. Do tego `farmer-planner-website/public/sync/api.php`, ale tylko w części, która dotyczy pokoi.
- **Metoda:** czytanie kodu, bez uruchamiania aplikacji. W repo nic nie zostało zmienione poza dodaniem tego pliku.
- **Jak czytać oznaczenia:**
  - **✔** — sprawdzone osobno w kodzie podczas pisania raportu.
  - **(do sprawdzenia)** — wniosek z czytania kodu, którego nie da się potwierdzić bez uruchomienia aplikacji. Dotyczy to zwłaszcza gry wieloosobowej na dwóch komputerach.

---

## 0. Najważniejsze w skrócie

1. **Dane farmy są zapisywane bez kopii i bez pliku tymczasowego.**
   - `data.json` jest nadpisywany wprost (`renderer.js:4066` ✔).
   - Gdy plik się uszkodzi, farma bez żadnego komunikatu znika z listy (`renderer.js:4018` ✔).
   - Uszkodzone `notes.json` i `monthly.json` zostają przy następnym zapisie zastąpione pustą listą (`renderer.js:2872` ✔, `:753`).
   - Dokumenty są w OneDrive, więc to realne ryzyko.
2. **Model stanu „czytaj z dysku → zmień kopię → zapisz” powoduje utratę zmian.**
   - Kilka ścieżek trzyma kopię farmy w trakcie `await` (okno dialogowe, sieć), a potem zapisuje ją w całości.
   - Nadpisuje to zmiany z automatycznej synchronizacji, z Linka albo wprowadzone przez użytkownika.
3. **Zabezpieczenia zapisu do plików gry mają luki.**
   - Ścieżki technologiczne sprawdzają, czy gra działa, zanim pojawi się okno potwierdzenia, a nie tuż przed zapisem (`tramlines.js:614`, `:631` ✔).
   - `tlGameRunning` przy błędzie `tasklist` zwraca „gra zamknięta” (`tramlines.js:157` ✔). Na tej funkcji opierają się też menedżer modów, edytor AFC i skalowanie mapy.
4. **Pierwsze uruchomienie kończy się pustą tabelą.**
   - Nowa farma ma `fields: []`.
   - Tabela planu i oś czasu nie mają stanu pustego (`fields-table.js:2024` ✔).
   - Pola nie są wczytywane z gry automatycznie.
5. **Paczka instalacyjna zawiera ok. 16 MB zbędnych plików**: `graphify-out/`, zip moda, `.ai`, `.vectorcraft` i plik `~ai-*.tmp`. Lista `build.files` w `package.json:35` ✔ ich nie wyklucza.
6. **Mocne strony:**
   - Tłumaczenia są kompletne: 2815 kluczy w en, pl i de, bez braków.
   - Nie ma osieroconych plików ani nieużywanych kanałów IPC.
   - W kodzie nie ma TODO/FIXME ani zakomentowanego kodu.
   - Zapisy w edytorze AFC, `gameSettings.xml`, dzienniku pól i manifeście gry wieloosobowej są wzorcowe: plik tymczasowy, sprawdzenie, rename.

---

## 1. Mapa architektury i powiązań

### 1.1 Moduły

**Proces główny (`src/main/`)**

| Plik | Rola |
|---|---|
| `main.js` (264 linii) | Okno bez ramki, stan okna, folder danych i migracja z `%APPDATA%`, okna dialogowe, `safeStorage`, bufor logu konsoli |
| `updater.js` | Pobieranie instalatora z GitHuba (`.part`, rozmiar, sha256), uruchomienie `spawn` |
| `discord-presence.js` | Discord Rich Presence |

**Renderer — skrypty ładowane w `index.html`.** Wspólny zasięg globalny, kolejność ładowania ma znaczenie.

- `splash.js` ładuje się w `<head>`.
- Potem kolejno: `feed`, `supplies`, `market`, `storage`, `breed-norms`, `breeding-planner`, **`renderer`**, `fields-table`, `fields-timeline`, `fields-timeline-edit`, `field-log`, `rotation`, `crop-generator`, `today`, `live-link`, `multiplayer`, `multiplayer-rooms`, `tramlines`, `map-scale`, `mod-manager`, `afc-editor`, `news`, `holiday`, `holiday-scene`, `advent`, `year-review`, `fireworks`, `tooltip`, `tutorial` (`index.html:775-803`).

**Renderer — moduły ładowane przez `require`**

- **Ładowane w `renderer.js:7-47`:** `savegame-soil`, `animal-images`, `mod-files`, `map-crops`, `animal-mods`, `moisture-mod`, `crop-rotation-mod`, `grassland-core`, `dev-farm`, `translations(-de)`, `diagnostics`, `mod-locator`, `settings`.
- **Ładowane w innych plikach:**
  - `multiplayer-core` — w `multiplayer.js:18` i w środku pliku w `renderer.js:5599`;
  - `multiplayer-server` — w `multiplayer-rooms.js:12`;
  - `tramlines-core`;
  - `mod-library-core` i `dds` — w `mod-manager.js:8-9`;
  - `afc-editor-core`;
  - `game-install`.

**Procesy potomne**

- `tramlines-worker.js` (`fork`, `tramlines.js:91`). Uruchamia też grleConverter przez `execFileSync`.
- `map-scale-worker.js` (`fork`, `map-scale.js:36`).
- `tasklist` — sprawdzanie, czy gra działa (`tramlines.js:156`).

**Poza aplikacją**

- `link-mod/` — Lua i `modDesc`.
- `installer/` — `Setup.cs` i `Window.xaml`.
- `tools/` — generatory danych, budowanie, `start.js`.

### 1.2 Widoki (`index.html`)

- **Ekrany najwyższego poziomu:**
  - `#dashboard-view` (33);
  - `#tramlines-view` (68);
  - `#mapscale-view` (89);
  - `#modmanager-view` (99);
  - `#afced-view` (109);
  - `#planner-view` (119).
- **Pasek boczny planera** (przyciski `data-view`): plan, rotation, yieldforecast, notes, livestock, storage, supplies, finance, seasonsummary, year-review (144-185). Do tego `#today-panel` (264) i `#hub-view` (283).
- **Okna modalne:**
  - settings, app-settings, advent, year-review, diagnostics;
  - hub-panel, farm, cuts, field, work, note-edit;
  - whats-new, news, update, first-lang.
- **Panele huba:** jeden długi łańcuch `if/else` po `type` w `openHubPanel` (`renderer.js:2059-2476`).

### 1.3 Usługi

**IPC (`main.js` ↔ renderer).** Każdy kanał ma obie strony, nie ma osieroconych.

- **Synchroniczne:** `get-data-dir`, `get-app-version`, `get-downloads-dir`.
- **Okno:** `window-minimize`, `window-maximize-toggle`, `window-close`, zdarzenie `window-maximized-change`.
- **Okna dialogowe:** `show-save-dialog`, `show-open-dialog`.
- **Folder farmy:** `trash-farm-folder`, `open-farm-folder`.
- **Szyfrowanie:** `mp-encrypt`, `mp-decrypt`.
- **Strony:** `open-release-page`, `open-help-page`.
- **Pozostałe:** `capture-rect`, `get-console-log`, `discord-presence:set`, `discord-presence:clear`.
- **Aktualizacja:** `update-can-install`, `update-download`, `update-cancel`, `update-install`, zdarzenie `update-progress`.

**Pliki w `Documents\Farmer Planner`**

- **W folderze farmy:**
  - `data.json` — `saveFarmData`, `renderer.js:4054`;
  - `notes.json`, `monthly.json`;
  - `crops_config.json`, `animal_needs_config.json`;
  - `field_log.json`, `seasons/season_N.json`, `undo_new_season.json`, `share-state.json`.
- **Wspólne dla aplikacji:**
  - `settings.json`, `mod-libraries.json`;
  - `cache\modhub.json`, pamięć podręczna aktualności;
  - `afc-editor\changes.json`, `ftp-index.json`;
  - `tramlines\…`, `maps\…`, `backups\…`, `server-shares\…`, `remote-saves\…`.

**Sieć**

| Cel | Miejsce w kodzie |
|---|---|
| `farmerplanner.pl/news.json` i `vote.php` | `news.js:14-33` |
| API pokoi | `multiplayer-server.js:29` |
| Lista ModHuba (jtsage) | `mod-library-core.js:22`, `:733` |
| GitHub releases API | `renderer.js:7404` |
| Pobieranie instalatora | `updater.js:19` |
| FTP | `multiplayer.js:938` |

`market.js` nie korzysta z sieci — czyta `economy.xml` z zapisu.

### 1.4 Stan i komunikacja

- **Farma nie ma stanu w pamięci.**
  - Jedynym stanem jest `currentFarmId` (`renderer.js:3385`).
  - `getCurrentFarm()` (`renderer.js:4161`) wywołuje `getAllFarms()`, a ta przy każdym wywołaniu robi `readdirSync` i `statSync` wszystkich folderów farm oraz `structuredClone` każdej farmy (`renderer.js:3987-4030`).
  - Skala: `getCurrentFarm` w 116 miejscach (15 plików), `getAllFarms` w 79 miejscach, `saveFarmData` w 88 miejscach (14 plików).
- **Zmienne globalne czytane z wielu plików:** `CROP_CALENDAR`, `AVAILABLE_CROPS`, `CROP_AGRONOMY`, `LIVE_CROP_STATES`, `ANIMAL_MODS`, `PF_FIELD_DATA`, `SAVE_*` (`renderer.js:3391-3406`, `4819-4845`).
- **Moduły nie mają magistrali zdarzeń.** Wołają nawzajem swoje funkcje po nazwie globalnej. Do kodu ładowanego później prowadzą 53 zabezpieczenia `typeof X === 'function'` w 16 plikach.
- **Synchronizacja z zapisem gry przechodzi przez łańcuch:**
  - `runAutoSyncTick` (`renderer.js:5654`);
  - `applyGameSaveToFarm` (5501);
  - `readGameSave`, `syncWorkFromSave`, `syncWeedsFromSave`, `syncLeasesFromSave`, `recordFieldLog`, `recordMonthlySnapshot`;
  - na końcu `maybeSuggestNewSeason` i `maybeFillFromRotation`.

### 1.5 Co jest dobrze połączone

- **Ceny z rynku (`market.js`)** trafiają do zaopatrzenia, generatora upraw, planera paszy (`feed.js:1120-1141`), planera hodowli (`breeding-planner.js:70`, `183`) i edytora AFC.
- **Panel „Dziś”** korzysta z Linka (`today.js:64`, `103`).
- **Planer paszy** korzysta ze stanów upraw na żywo (`feed.js:168`).
- **Planer hodowli** korzysta z kosztów paszy (`breeding-planner.js:168`).
- **Dziennik pól** zasila podsumowanie sezonu, panel „Dziś” i podsumowanie roku.

### 1.6 Moduły odizolowane lub martwe

- **Nie ma osieroconych plików.** Każdy plik w `src/renderer` jest ładowany przez `<script>`, `require`, `fork` albo test.
- **Nie ma martwych kanałów IPC.**
- **Martwy kod:**
  - ok. 46 nieużywanych kluczy tłumaczeń, każdy w 3 językach — m.in. `editSeason`, `hubComingSoon`, `feedSrc_*`, `feedPlanIntro`;
  - ok. 330 linii martwego CSS (szczegóły w punkcie 4.4);
  - migracja z `localStorage` w `supplies.js:910-913`.

### 1.7 Ocena powiązań

**Powinny być połączone, a nie są**

| Priorytet | Brak powiązania | Skutek |
|---|---|---|
| Średni | **Zaopatrzenie ↔ magazyn.** `supplies.js` liczy zapotrzebowanie na nasiona, nawóz i wapno oraz jego koszt, ale nie odejmuje zapasów z `farm.storage.totals` (SEEDS, FERTILIZER, LIME). W `supplies.js` nie ma żadnego odwołania do magazynu ✔. | Lista zakupów jest zawyżona. |
| Średni | **Dwa odczyty magazynu z zapisu gry.** `readFeedStockFromSave` (`feed.js:1349`) i `readFarmStorageFromSave` (`storage.js:17`) parsują ten sam zapis, a obie są wołane przy imporcie (`renderer.js:5235-5237`). Produkcje są parsowane jeszcze raz w `feed.js:1219-1299`. | Dwa źródła prawdy (`farm.feedStock` i `farm.storage`) mogą się rozjechać. |
| Średni | **Generator upraw ↔ dziennik pól.** Generator bierze plony z modelu, a nie z rzeczywistych zbiorów zapisanych w `field_log.json`. | Propozycje nie uczą się z historii farmy. |
| Niski | **Dziennik pól ↔ płodozmian.** Płodozmian nie widzi, co faktycznie rosło na polu. | — |

**Powiązane zbyt ciasno**

| Priorytet | Problem | Gdzie |
|---|---|---|
| Wysoki | **Każdy moduł trzyma własną kopię farmy z dysku i zapisuje ją w całości.** Nie ma jednego magazynu stanu ani zapisu zmian pole po polu. To źródło wyścigów opisanych w rozdziale 3.2. Przy okazji każdy render robi `readdir`, `stat` i klonowanie wszystkich farm. | `renderer.js:3985-4030`, `4161` |
| Wysoki | **`renderer.js` to plik-centrum:** 7877 linii, 277 funkcji. Trzyma globalne pamięci podręczne innych modułów, a każdy nowy panel huba wymaga zmiany łańcucha `if/else`. | `renderer.js:2066-2476` |
| Średni | **53 zabezpieczenia `typeof … === 'function'`.** Zmiana nazwy funkcji po cichu wyłącza funkcję, bez żadnego błędu. | 16 plików |
| Średni | **Wspólna funkcja w module funkcji.** `tlGameRunning` jest zdefiniowana w `tramlines.js:153`, a korzystają z niej `mod-manager.js` (532, 569, 588, 600), `afc-editor.js:1066` i `map-scale.js:266` ✔. Działa to tylko dzięki kolejności ładowania skryptów. | — |
| Średni | **Aplikacja w trakcie działania wymaga skryptu z `tools/`.** `liveLinkModZip` (`live-link.js:665-674` ✔) woła `tools/build-link-mod.js`, a CLAUDE.md mówi, że `tools/` nie jest używane w runtime. | — |
| Średni | **Parsery skopiowane między `tools/` a rendererem już się rozjechały.** `formatCropName`: `renderer.js:4441` usuwa znaki inne niż litery, a `tools/generate-default-crops.js:22` nie. Pary `parseCropGrowthXml` i `parseAnimalNeedsXml` różnią się o 95 i 145 linii. | — |
| Niski | **`splash.js` czyta `settings.json` sam**, z pominięciem `settings.js`, i powtarza daty okresu świątecznego z `holiday.js`. | `splash.js:17-24` |
| Niski | **Dwa źródła folderu gry:** `LOCAL_GAME_DIR` (`renderer.js:43`) i `tlSettings().gameDir` (`tramlines.js:50`). | — |

---

## 2. Ścieżka nowego użytkownika

### 2.1 Krok po kroku

1. **Proces główny.**
   - `resolveDataDir()` tworzy `Documents\Farmer Planner` i migruje dane z `%APPDATA%\FarmerPlanner`. Błąd trafia tylko do konsoli, a funkcja i tak zwraca ścieżkę.
   - Domyślne okno ma 1920×1080, bez sprawdzania rozmiaru ekranu. Zapisana pozycja okna też nie jest sprawdzana względem podłączonych monitorów.
2. **Ekran powitalny.** Trwa ok. 3,5 s. Kliknięcie albo dowolny klawisz go pomija (`splash.js:80-91`).
3. **Start renderera** (`renderer.js:7850`).
   - `applyLanguage(currentLang)` od razu **zapisuje** język, domyślnie `en` (`renderer.js:150` ✔).
   - Rusza wczytywanie aktualności i rysuje się lista farm.
   - Przy zerze farm lista pokazuje „No farms yet…” i przycisk „Add your first farm” (`renderer.js:6976`). To działa dobrze.
4. **Okna startowe, kolejno, z `await`, więc się nie nakładają:**
   1. wybór języka — nie da się go zamknąć bez wyboru, żaden język nie jest zaznaczony;
   2. pytanie o Discord;
   3. informacja o przerwanej aktualizacji;
   4. „Co nowego” — pominięte przy pierwszym starcie;
   5. aktualności — pominięte przy pierwszym starcie;
   6. samouczek.

   Sprawdzenie aktualizacji uruchamia się **tylko wtedy, gdy samouczek jest już ukończony** (`renderer.js:7876` ✔), więc przy pierwszym starcie się nie odbywa.
5. **Dodanie farmy** (`renderer.js:7276-7322`).
   - Okno ma nazwę, mapę i listę zapisów.
   - Lista zapisów pochodzi wyłącznie z `LOCAL_GAME_DIR\savegameN`. Nie ma przycisku „Przeglądaj…”, a nieczytelne zapisy są pomijane bez komunikatu.
   - Wybór zapisu uzupełnia mapę i nazwę.
   - „Dodaj” tworzy `data.json` z `fields: []` i otwiera planer.
6. **Planer** (`openPlanner`, `renderer.js:5275`).
   - Z podłączonym zapisem: synchronizacja wczytuje pieniądze, miesiąc i zwierzęta, ale **nie wczytuje pól**.
   - Tabela planu jest pusta. Użytkownik musi sam znaleźć przycisk „POLA Z GRY” w nagłówku (`index.html:218`).
   - Bez zapisu ten przycisk jest ukryty, a pola można dodać tylko w trybie edycji.
7. **Podłączenie zapisu później** (Ustawienia → Zapis gry).
   - `checkSavePathInput` (`renderer.js:6401`) pokazuje „OK” albo „to nie jest zapis”.
   - Mimo to `applyFarmSettings` zapisuje także błędną ścieżkę (`renderer.js:6600-6601`).
   - Sprawdzany jest tylko tag `<careerSavegame`, więc zapis z FS22 przechodzi.

### 2.2 Bariery, ślepe zaułki i ryzyka

| # | Priorytet | Problem | Gdzie |
|---|---|---|---|
| O1 | **Wysoki** | **Pusta tabela planu i pusta oś czasu po założeniu farmy.** Wiersze powstają tylko `if (fields.length > 0)` ✔. Nie ma stanu pustego z przyciskami „Wczytaj pola z gry” i „Dodaj pola (Edycja)”. To pierwszy ekran każdego nowego użytkownika. | `fields-table.js:2024`; `fields-timeline.js:~379` |
| O2 | **Wysoki** | **Pola nie są wczytywane automatycznie, choć przy zakładaniu farmy wybrano zapis.** `openPlanner` nie woła `loadFieldsFromGame`. | `renderer.js:7300`, `5288-5302` |
| O3 | Średni | **Enter wciśnięty, żeby pominąć ekran powitalny, może wybrać język polski.** Obsługa klawiszy ekranu powitalnego nie wywołuje `preventDefault` ✔, a pierwszy przycisk okna języka („Polski”) ma już fokus (`renderer.js:7840` ✔). (do sprawdzenia — w Chromium Enter aktywuje przycisk już przy keydown) | `splash.js:90` |
| O4 | Średni | **Zamknięcie aplikacji przy wyborze języka psuje następny start.** Język jest już zapisany, a ostatnia wersja nie. Przy następnym starcie `languageChosen` ma wartość true, więc wybór języka się nie pojawia, a `!last` pokazuje nowemu użytkownikowi pełne „Co nowego” ✔. | `renderer.js:150`, `7810-7814`, `7853` |
| O5 | Średni | **Język systemu nie jest wykrywany.** Ani `navigator.language`, ani `app.getLocale()` nie są używane. | `renderer.js:61` |
| O6 | Średni | **Okno może być większe niż ekran albo poza nim.** Okno nie ma ramki, więc pasek tytułu może zniknąć z ekranu, np. po odłączeniu monitora. | `main.js` (`loadWindowState`/`createWindow`) |
| O7 | Średni | **Okno nowej farmy nie ma przycisku „Przeglądaj…”**, a nieczytelne zapisy znikają z listy bez komunikatu. Kto trzyma Dokumenty gdzie indziej albo używa kopii z serwera, musi założyć farmę bez zapisu i szukać ustawień. | `renderer.js:7227`, `7238` |
| O8 | Średni | **Błędna ścieżka zapisu i tak jest zapisywana.** Do tego zapis FS22 przechodzi kontrolę, a `readGameSave` przy braku pliku po cichu zwraca same `null`. | `renderer.js:6413`, `6600`, `4957` |
| O9 | Średni | **Pusta nazwa farmy nic nie robi** — brak komunikatu i fokusu. Enter w polu nazwy nie zatwierdza. Duplikaty nazw są przyjmowane. | `renderer.js:7290` |
| O10 | Średni | **Folder bez prawa zapisu powoduje nieobsłużony wyjątek przy tworzeniu farmy.** `mkdirSync` nie ma `try`, a okno zostaje otwarte bez reakcji. Przyczyną może być Kontrolowany dostęp do folderów albo blokada OneDrive. | `renderer.js:7295` |
| O11 | Średni | **Esc w menu samouczka kończy go na zawsze** (`TUTORIAL_DONE='1'`). Przy pierwszej sesji nie ma też sprawdzenia aktualizacji ani aktualności. | `tutorial.js:1061`, `renderer.js:7875-7876` |
| O12 | Niski | **Fajerwerki nie czekają na inne okna.** 1 stycznia przy pierwszym starcie zakrywają okno wyboru języka. | `fireworks.js:168` |
| O13 | Niski | **Uszkodzony `settings.json` jest po cichu zastępowany** pustym obiektem. Użytkownik przechodzi od nowa język, Discord i samouczek. | `settings.js:26-31` |
| O14 | Niski | **Uszkodzona farma jest zgłaszana tylko w konsoli**, a z listy farm po prostu znika (zobacz 3.1). | `renderer.js:4018` ✔ |

**Stany puste, które działają dobrze:**
- zaopatrzenie (`supplies.js:84`), pasza bez zwierząt (`feed.js:1748`), normy rasy (`breed-norms.js:200`);
- magazyn (`storage.js:233`), dziennik pól i podsumowanie sezonu, płodozmian (`rotNoFields`);
- generator upraw, wykresy finansów, „Dziś” (`today.js:550`).

**Nie sprawdzono:** stanów pustych rynku, ścieżek technologicznych, skalowania mapy, menedżera modów i gry wieloosobowej (bez zapisu i bez Linka).

---

## 3. Luki w logice biznesowej i przypadki brzegowe

### 3.1 Trwałość danych

| # | Priorytet | Problem | Scenariusz | Gdzie |
|---|---|---|---|---|
| L1 | **Bloker** | **`data.json` jest zapisywany bezpośrednio przez `writeFileSync`**, bez pliku tymczasowego, rename i kopii `.bak` ✔. Przy odczycie pusty plik daje `null`, a błąd parsowania trafia tylko do konsoli ✔. | Awaria, utrata zasilania albo blokada OneDrive w trakcie zapisu zostawia pusty lub ucięty plik. Przy następnym starcie farmy nie ma na liście, nie ma komunikatu ani możliwości odzyskania. | `renderer.js:4066`, `3990`, `4018` |
| L2 | **Wysoki** | **Uszkodzone `notes.json` i `monthly.json` są traktowane jak puste** (komentarz „start fresh”) ✔. | Uszkodzony plik notatek, potem jedna nowa notatka — wszystkie pozostałe notatki znikają na zawsze. Historia finansów ginie przy następnej synchronizacji. | `renderer.js:2866-2873`, `749-754`, `2910`, `760` |
| L3 | Średni | **Wiele zapisów kończy się błędem bez komunikatu dla użytkownika**: `saveNotes`, `saveMonthlyHistory`, `writeFarmFolderFiles`. Komunikat pokazuje tylko `saveFarmData`. | — | `renderer.js:761`, `2911`, `7043` |
| L4 | Średni | **Nowy sezon zapisuje farmę przed plikiem cofania.** Gdy zapis `undo_new_season.json` się nie uda, komunikat mówi „nie udało się”, choć sezon już się zmienił, i nie da się go cofnąć. Gdy nie uda się zapis archiwum, wcześniejszy rename nie jest odwracany. | — | `renderer.js:6119`, `6152`, `6160-6161` |
| L5 | Średni | **Cofnięcie nowego sezonu nie przywraca archiwum `_replaced_`.** Usuwa nowe `season_N.json` ✔, ale nie odwraca rename z `:6119` ✔, więc historia pokazuje sezon N pusty. | — | `renderer.js:6119`, `6232` |
| L6 | Niski | **Usunięcie farmy jest trwałe.** Najpierw `rmSync(recursive)`, Kosz jest tylko awaryjny. Jest potwierdzenie i propozycja eksportu, ale bezpieczniej byłoby najpierw przenieść do Kosza. | — | `renderer.js:7363` |

### 3.2 Wyścigi i nieaktualne kopie farmy

| # | Priorytet | Problem | Gdzie |
|---|---|---|---|
| R1 | **Wysoki** | **Zapis po zamknięciu okna dialogowego używa obiektu farmy sprzed tego okna.** Automatyczna synchronizacja zatrzymuje się tylko w trybie edycji, nie przy otwartym oknie. W tym czasie zapisuje farmę i oznacza podpis zapisu gry jako widziany, więc nadpisanych wartości nie wczyta ponownie, dopóki gra znów się nie zapisze. Dotyczy: `maybeFillFromRotation`, zmiany cyklu pola, `applyCropGenerator(Years)`, `undoCropGenerator`, `undoLastNewSeason`. Wzorzec „przeczytaj farmę jeszcze raz po `await`” już istnieje (`fields-table.js:821`, `renderer.js:6087`). | `renderer.js:5654-5688`; `rotation.js:752-782`, `867`; `fields-table.js:852-856`; `crop-generator.js:761-802`, `861-892`, `898-926`; `renderer.js:6206-6230` |
| R2 | **Wysoki** | **Tik gry wieloosobowej zapisuje nieaktualną farmę po oczekiwaniu na sieć.** `farm` jest czytana raz, potem `await` na FTP i pokój (do 30 s na operację). Następnie `mpBecomeReader(farm)` i `mpMeId` wołają `saveFarmData(farm)`. Zmiany użytkownika z tego czasu przepadają. | `multiplayer.js:511-523`, `139-141`, `156-160` |
| R3 | Średni | **Wyjście z pokoju albo odłączenie folderu nie czeka na trwający tik** (`mpBusy`). `rmSync` folderu pokoju działa równolegle z `mirrorStep`, a stara farma z `shareDir` i `room` może zostać zapisana z powrotem. Farma jest wtedy z powrotem podłączona do pokoju, z którego użytkownik właśnie wyszedł. | `multiplayer-rooms.js:347-367`, `multiplayer.js:761-788` |
| R4 | Niski | **Opóźnione pytanie o nowy sezon może otworzyć się na innej farmie.** `setTimeout(() => runNewSeason(), 600)` nie zapamiętuje id farmy. | `renderer.js:6268` |
| R5 | Niski | **Okno pola wskazuje pole przez indeks w tablicy** (`fieldModalIdx`). Synchronizacja nie odświeża otwartego okna. Jeśli kolejność pól się zmieni, edycja trafi w inne pole. (do sprawdzenia, czy synchronizacja zmienia kolejność) | `renderer.js:5683` |
| R6 | Niski | **Zapis z synchronizacji albo z Linka czyści cały stos cofania.** Ctrl+Z tuż po autozapisie gry nic nie robi i nie ma wyjaśnienia. | `renderer.js:4094`, `5554` |
| R7 | Średni | **Zmiany z trybu edycji giną przy zamknięciu okna aplikacji.** Ostrzeżenie pojawia się tylko przy nawigacji w aplikacji. Poza edytorem AFC nie ma obsługi `beforeunload`, a `win.on('close')` zapisuje tylko stan okna. | `fields-table.js:3027`, `main.js:198` |

### 3.3 Akcje cofnij, import i eksport

| # | Priorytet | Problem | Gdzie |
|---|---|---|---|
| U1 | **Wysoki** | **Cofnięcie generatora upraw nie wygasa.** Działa nawet po rozpoczęciu nowego sezonu: przywraca `crop`, `state`, `nextCrop` i `tillage` z poprzedniego sezonu, a do tego nadpisuje całe `feedPlan.fieldUse` i `strawFields`. Okno potwierdzenia pokazuje tylko datę. | `crop-generator.js:799`, `889`, `817`, `909`, `923-926`; brak czyszczenia w `runNewSeason` |
| U2 | Średni | **Import kopii przenosi lokalne klucze gry wieloosobowej.** Eksport usuwa tylko `ftp` i `room`. `shareDir`, `saveSource`, `mpOwnSavePath`, `mpMemberId`, `gameFarmId` i `autoSync` zostają, choć `LOCAL_FARM_KEYS` uznaje je za lokalne. Zaimportowana kopia staje się drugim hostem albo graczem w tym samym wspólnym folderze. | `renderer.js:7056`, `7208`; `multiplayer-core.js:44` |
| U3 | Średni | **Import nie ma obsługi błędów ani sprawdzenia kształtu danych.** `mkdirSync` i `writeFileSync` są bez `try`, więc w razie błędu zostaje niewidoczny folder bez `data.json`. Błędy pojedynczych plików są pomijane, a użytkownik i tak widzi „Import udany”. `bundle.farm` jest sprawdzany tylko na prawdziwość. | `renderer.js:7179`, `7214`, `7043` |

### 3.4 Zapis do plików gry i do modów

| # | Priorytet | Problem | Gdzie |
|---|---|---|---|
| G1 | **Wysoki** | **Wklejanie i przywracanie ścieżek technologicznych sprawdza grę przed oknem potwierdzenia** ✔. Worker już nie sprawdza, a sama praca trwa nawet kilka minut. Wymaganie z CLAUDE.md („tuż przed zapisem”) nie jest spełnione. Edytor AFC robi to poprawnie (`afc-editor.js:1097`). | `tramlines.js:614`, `631`; `tramlines-worker.js:391-461` |
| G2 | **Wysoki** | **`tlGameRunning` działa w trybie „fail-open”:** `resolve(!err && …)` ✔. Brak `tasklist`, blokada przez antywirus albo przekroczenie czasu oznacza „gra zamknięta” dla wszystkich zapisów: ścieżki, `gameSettings.xml`, biblioteki modów, AFC. | `tramlines.js:156-157` |
| G3 | Średni | **Przywracanie ścieżek technologicznych to zwykłe `copyFileSync`** na dwa pliki GDM, bez pliku tymczasowego, rename, sprawdzenia i wycofania. Wklejanie robi to poprawnie. | `tramlines-worker.js:465-474` |
| G4 | Średni | **Przywracanie w edytorze AFC może usunąć przywracaną kopię** ✔. `afcBackupZip` przed kopiowaniem tworzy nową kopię i zostawia 5 najnowszych (`:352`). Przy przywracaniu najstarszej z pięciu kopia wypada z rotacji, a przywracanie kończy się błędem ENOENT. | `afc-editor-core.js:442-456`, `352` |
| G5 | Średni | **`copyMod` dla zipa trwale usuwa cel** (`fs.promises.rm`), z pominięciem Kosza, co łamie zasadę z CLAUDE.md. Folder jest scalany przez `cp force`, więc zostają stare pliki i kopia nie jest atomowa. `mmFetch` woła `copyMod` bez wcześniejszego przeniesienia do Kosza. | `mod-library-core.js:408-433`, `mod-manager.js:714` |
| G6 | Niski/średni | **Biblioteki modów sprawdzają grę przed pytaniami o nadpisanie** (ta sama luka co G1). | `mod-manager.js:612`/`621`, `732`/`738` |
| G7 | Niski/średni | **Wycofanie wklejania nadpisuje oryginał bez pliku tymczasowego.** | `tramlines-worker.js:450-451` |
| G8 | Niski | **Znaczniki czasu kopii mają dokładność do sekundy.** Dwie operacje w tej samej sekundzie nadpisują kopię. Ścieżki technologiczne nie mają stałej kopii oryginału, w przeciwieństwie do AFC. | `tramlines-worker.js:397-401`, `map-scale-worker.js:192-194`, `242` |
| G9 | Niski | **`$` w ścieżce biblioteki** (np. `\\nas\mods$\`) psuje `String.replace`. Sprawdzenie zapisu wyłapuje błąd, ale takiej biblioteki nie da się aktywować. | `mod-library-core.js:360`, `364` |

### 3.5 Gra wieloosobowa i sieć

| # | Priorytet | Problem | Gdzie |
|---|---|---|---|
| M1 | Średni | **Kopie konfliktów nigdy nie są usuwane, a każda trafia na serwer.** `api.php` ma limity 400 plików i 40 MB. Po przekroczeniu każdy `put`, także `rev.json`, kończy się błędem 507 i pokój przestaje się synchronizować dla wszystkich. | `multiplayer-core.js:347-353`, `multiplayer-server.js:174` |
| M2 | Średni | **`mirrorStep` usuwa pliki tylko dlatego, że ich nie widzi.** Błędy `readdirSync` są pomijane (EBUSY lub EPERM od OneDrive albo antywirusa), więc pliki znikają z serwera u wszystkich. `list.files \|\| {}` przy odpowiedzi 200 bez pola `files` czyści lokalną kopię. | `multiplayer-server.js:186`, `324-328`, `358-364` |
| M3 | Średni | **Przejęcie wysyłania zapisu:** `setSender(me)` jest wołane przed `copySaveToShare` ✔. Gdy kopiowanie się nie uda, nikt nie wysyła zapisu, a folder się zawiesza. | `multiplayer.js:247-248` |
| M4 | Średni (do sprawdzenia) | **Dwóch graczy przejmuje wysyłanie jednocześnie albo manifest przychodzi z chmury przed `share.json`.** Zapisy mogą się wtedy nawzajem nadpisywać w pętli. | `multiplayer.js:110-116`, `247` |
| M5 | Niski/średni | **FTP nie sprawdza kompletności zapisu.** Pliki trafiają na miejsce pojedynczo. Gdy serwer gry zapisuje w trakcie pobierania, host może rozesłać mieszankę starego i nowego zapisu z poprawnym manifestem. Zwykłe FTP bez TLS wysyła hasło jawnym tekstem, a interfejs o tym nie ostrzega. | `multiplayer.js:963-990` |
| M6 | Niski | **Łączenie zmian traktuje `undefined` i `null` jako to samo**, więc celowe wyzerowanie wartości może przepaść. Filtr kluczy działa na zasadzie listy zakazanych (denylist), więc nowy klucz ze ścieżką przejdzie od innego gracza. | `multiplayer-core.js:62-69`, `219-230`, `361` |
| N1 | Niski* | **W `main.js` nie ma `setWindowOpenHandler` ani `will-navigate`** ✔, a okno ma `nodeIntegration: true` i `contextIsolation: false`. Każdy niezabezpieczony `innerHTML` z danych od innych graczy (nazwy farm i pól ze wspólnego `data.json`) staje się wtedy wykonaniem kodu. *Ryzyko jest niskie, dopóki wszędzie jest `escapeHtml`. Warto przejrzeć `innerHTML` w `fields-table.js` i `renderer.js` pod kątem danych ze wspólnego folderu. | `main.js:169-235` |
| N2 | Niski | **Aktualizator:** sha256 jest opcjonalne, a bez `digest` i przy rozmiarze 0 nie ma żadnej kontroli. Po zawieszeniu pobierania strumień zapisu nie jest zamykany, co może dać EPERM przy kolejnej próbie (do sprawdzenia). | `updater.js:65-117` |
| N3 | Niski | **Limity czasu aktualności i ModHuba dotyczą tylko bezczynności**, nie całego żądania. Lista ModHuba nie ma limitu rozmiaru. | `news.js:36`, `mod-library-core.js:725-748` |
| N4 | Niski | **Porody z Linka mogą być liczone drugi raz.** Klucz deduplikacji zawiera `session`, więc ponowne wczytanie starszego zapisu odtwarza je jako nowe w `offspringCalibration`. | `live-link.js:366` |

**Sprawdzone i poprawne:**
- zapis w edytorze AFC;
- `setOverride` dla `gameSettings.xml`;
- ochrona przed zip-slip w `unpackMod`;
- szyfrowanie pokoi (AES-GCM z AAD, nazwy plików jako HMAC);
- logika `ifVer` i 409 zgodna z `api.php`;
- czyszczenie danych w diagnostyce i eksporcie;
- sprawdzanie ścieżek w IPC `trash-farm-folder` i `open-farm-folder`;
- odporność `mpTick` na ponowne wejście (`mpBusy`);
- odporność `liveLinkFile` na pół-zapisany XML;
- atomowy zapis `field_log.json`.

---

## 4. Do doszlifowania i refaktoryzacji

### 4.1 Paczka i porządek w repo

- **[Wysoki] Paczka instalacyjna zawiera zbędne pliki.**
  - W `app.asar` są: `graphify-out/` (4 MB), `FS25_FarmAssistent.zip` (3,8 MB), `Assets/Logo.vectorcraft` (5 MB), `Assets/Logo.ai` (1,6 MB) i `Assets/~ai-*.tmp` (1,6 MB).
  - Poprawka w `package.json:35-51`: dodać `!graphify-out${/*}`, `!*.zip`, `!Assets/*.{ai,vectorcraft,tmp}` i `!Assets/~*`.
  - `Assets/Logo-color.svg` musi zostać, bo czyta go `holiday-scene.js:18`.
- **[Wysoki] `.gitignore` nie obejmuje wszystkich plików roboczych.**
  - Nie są w nim zipy, `*.tmp`, `~*`, `promo-*.png` ani `Assets/*.vectorcraft`.
  - Rutyna z CLAUDE.md na koniec sesji (`git add -A`) zacommituje ok. 12 MB binariów, które leżą teraz nieśledzone w katalogu roboczym.
- **[Niski] Inne porządki:**
  - śledzony binarny `Assets/Logo.ai`;
  - nieużywane `tools/SOLEK_agronomy.json` i `tools/scan-solek-agronomy.py`;
  - `TODO.md` ma odhaczone wszystkie punkty;
  - lista architektury w CLAUDE.md nie wymienia m.in. `breeding-planner.js`, `market.js`, `today.js`, modułów świątecznych, `tooltip.js`, `splash.js` i `dev-farm.js`.

### 4.2 Powielony kod

| Priorytet | Co | Gdzie |
|---|---|---|
| Średni | **Pomocnik XML `attr(tag, name)` ma 6 identycznych kopii i 5 kopii wbudowanych w kod.** Wystarczyłby jeden `xml-util.js`. | `animal-mods.js:66`, `map-crops.js:17`, `mod-locator.js:19`, `moisture-mod.js:23`, `map-scale-worker.js:45`, `tools/generate-default-agronomy.js:57`; wbudowane: `live-link.js:146`, `mod-library-core.js:339`, `:394`, `animal-images.js:22`, `renderer.js:4899` |
| Średni | **Parsery skopiowane między `tools/` a rendererem już się rozjechały** (zobacz 1.7). Należy je przenieść do modułu bez DOM-u, używanego przez obie strony. | `renderer.js:4441`, `4475`, `4585`; `feed.js:742`; `tools/generate-default-*.js` |
| Niski | **`escapeTutText` powiela `escapeHtml`** i do tego nie zamienia cudzysłowów. | `tutorial.js:839` vs `renderer.js:2854` |
| Niski | **`msFmtMb` i `mmFmtMb` są identyczne bajt w bajt.** | `map-scale.js:95`, `mod-manager.js:70` |
| Niski | **Pasek postępu (`pen-bar-track`/`fill`) jest budowany ręcznie w 7 miejscach.** | `crop-generator.js:476`, `542`; `feed.js:2231`; 4× `renderer.js` |
| Niski | **`rollingChipHtml`, `weedsChipHtml` i `fertChipHtml` mają wspólną końcówkę** i mogłyby korzystać z jednego `treatmentChipHtml()`. | `fields-table.js:1850-1890` |
| Średni | **Okna modalne poza `openModal`/`closeModal`:** diagnostyka i wybór języka nie mają animacji ani powrotu fokusu. Obsługa Esc jest podpięta osobno w ok. 18 miejscach, w tym 3 identyczne obsługi w `fields-table.js`. | `renderer.js:508`, `7128`, `7840`; `fields-table.js:475`, `849`, `1362` |

### 4.3 Za duże funkcje i zakres `renderer.js`

**Największe funkcje:**

| Funkcja | Plik i linie | Długość |
|---|---|---|
| `readGameSave` | `renderer.js:4955-5270` | 316 linii — **najważniejszy kandydat do podziału** na czytniki farm, pól, zwierząt i środowiska |
| `applyFarmSettings` | `renderer.js:6673-6930` | 258 |
| `renderFeedPlanPanel` | `feed.js:1725-1907` | 183 |
| `renderMixerSection` | `feed.js:2098-2279` | 182 |
| `renderFieldsTable` | `fields-table.js:2003-2168` | 166 |
| `renderFieldModal` | `fields-table.js:590-751` | 162 |
| `loadFarmConfigs` | `renderer.js:4168-4317` | 150 |
| `wireFeedPlanPanel` | `feed.js:2544-2680` | 137 |
| `runUpdateDialog` | `renderer.js:7477-7593` | 117 |
| `runNewSeason` | `renderer.js:6063-6176` | 114 |
| `syncWorkFromSave` | `renderer.js:5361-5471` | 111 |

**Do wyniesienia z `renderer.js`:**
- finanse i wykres trendu (~1414-2000);
- zwierzęta i rozród (1081-1413);
- notatki (2846-3382);
- czytniki zapisu i parsery XML (4441-4694, 4955-5590);
- ustawienia (6329-6957);
- eksport i import (7006-7395);
- aktualizacje i „Co nowego” (7395-7827).

**Inne problemy z porządkiem w `renderer.js`:**
- Ogólne pomocniki leżą w sekcjach funkcji: `escapeHtml` w notatkach (2854), `showDialog` w „Nowym sezonie” (5907).
- Numery sekcji są nie po kolei, a sekcja 6 (5801) jest pustą zaślepką.

### 4.4 CSS (`style.css`, 14 921 linii)

- **147 kolorów wpisanych na sztywno**, z czego 113 innych niż czarny i biały:
  - 25 to kopie tokenów w `rgba()` z inną przezroczystością (rust, primary, accent), np. linie 1167, 1198, 1220, 1343, 1353-1360, 2593, 2760;
  - motyw świąteczny przedefiniowuje `--color-primary` i `--color-accent`, więc te wartości wpisane na sztywno zostają w starych kolorach;
  - kolory bez tokenów: `#8a3a24` (najechanie na przycisk niebezpieczny, 1218), róże rozrodu `#9A3F68` i `#B0507A` (3490, 3785…), `#D9B14A` ×14 mimo istniejącego `--holiday-gold`.
- **Ok. 330 linii martwego CSS:**
  - stare karty zagród i wykres bilansu (1776-2101);
  - `.tillage-chip*` (4330-4353), `.add-crop`, `.edit-crop`, `.fertplan-cell`, `.hub-breakdown`, `.sidebar-item--feedplan` i `--breednorms`.
- **18 selektorów zdefiniowanych dwa razy**, m.in. `.modal`, `.menu-section`, `.fin-view`, `.today-group`.
- **21 użyć `!important`.** To niewiele.

### 4.5 Dostępność i ergonomia

- **Ok. 53 kontrolki bez powiązanej etykiety**, czyli bez `<label for>` i bez `aria-label`:
  - karta edycji pola — `fc-label` jest zwykłym `<span>` (`fields-table.js:2333-2379`);
  - kroki płodozmianu (`rotation.js:1300-1303`);
  - filtry notatek (`renderer.js:3123-3127`);
  - mieszalnik (`feed.js:2168-2188`);
  - `index.html:135`, `366`, `627`, `641-653` — w oknie notatki są tylko placeholdery.
- **9 atrybutów `onclick`/`onchange` wpisanych w HTML**, np. `fields-table.js:2345`.
- **53 puste bloki `catch`.** Najwięcej w `renderer.js` (13), `mod-library-core.js` (10) i `multiplayer.js` (8). Część z nich ukrywa błędy opisane w L3.
- **Mocne strony:** każdy przycisk z samą ikoną ma `aria-label` albo `title`. Natywne `alert`/`confirm` są tylko jako zapas w `showDialog`.

### 4.6 Moduły świąteczne

- Daty są sprawdzane poprawnie (`holiday.js:17`).
- Mimo to ok. 1250 linii jest ładowanych przez cały rok, a dwa interwały (60 s i 1 s) i listener `mousedown` działają cały czas.
- Między 27.12 a 15.01 `applyHoliday` co minutę woła `yearReviewRenderButtons`, a ta woła `getAllFarms()` (`year-review.js:230`). To `readdir`, `stat` i klonowanie wszystkich farm co minutę. Wystarczy wołać tylko przy zmianie okresu.

---

## 5. Plan działań (kolejność według priorytetu)

### P0 — utrata danych i bezpieczeństwo plików gry

1. **Atomowy zapis farmy z kopią.**
   - `saveFarmData`: zapis do `data.json.tmp`, potem rename, i rotacja `data.json.bak`.
   - Odczyt: przy błędzie parsowania wczytać `.bak` i pokazać komunikat zamiast cicho pomijać farmę.
   - Miejsca: `renderer.js:4066`, `3990`, `4018`. Wzorzec jest już w `field-log.js:41-51` (`.broken.json`).
2. **Notatki i historia miesięczna.**
   - Przy błędzie parsowania zmienić nazwę pliku na `.broken.json` i przerwać zapis, zamiast zapisywać pustą listę.
   - Zapis atomowy i komunikat o błędzie.
   - Miejsca: `renderer.js:749-761`, `2866-2911`.
3. **Sprawdzanie gry tuż przed zapisem i w trybie „fail-closed”.**
   - `tlGameRunning`: błąd `tasklist` ma znaczyć „nie wiadomo”, więc odmowa (`tramlines.js:156`).
   - Przenieść sprawdzenie za `showConfirm` w `tlPaste` i `tlRestore` (`tramlines.js:614`, `631`) oraz w `mmTransfer` i `mmInstall` (`mod-manager.js:612`, `732`).
   - Przenieść `tlGameRunning` do wspólnego modułu, np. `game-install.js`.
4. **Przywracanie ścieżek technologicznych:** plik tymczasowy, sprawdzenie i rename dla obu GDM (`tramlines-worker.js:465-474`).
5. **Przywracanie w edytorze AFC:** skopiować kopię do `.fp-new` przed `afcBackupZip` albo wyłączyć `backupPath` z rotacji (`afc-editor-core.js:442-456`).
6. **`copyMod`:** Kosz zamiast `rm`, kopia do folderu tymczasowego, potem rename (`mod-library-core.js:408-433`).

### P1 — błędy logiczne i wyścigi

7. **Czytać farmę ponownie po każdym `await`**, a nie zapisywać obiektu sprzed okna dialogowego albo sieci:
   - `rotation.js:752-782`, `867`;
   - `fields-table.js:852-856`;
   - `crop-generator.js:761-926`;
   - `renderer.js:6206-6230`;
   - `multiplayer.js:139-160`, `511-523`.

   Długofalowo: jeden magazyn stanu farmy w pamięci, ze zmianami zapisywanymi przez funkcje typu `updateFarm(id, fn)`. Usuwa to całą klasę błędów i koszt wielokrotnego `getAllFarms()`.
8. **Cofnięcie generatora upraw** ma wygasać przy `runNewSeason` albo być przypisane do numeru sezonu (`crop-generator.js:799`, `889`, `909`).
9. **Nowy sezon:**
   - zapisać plik cofania przed `saveFarmData`;
   - cofnięcie ma przywracać archiwum `_replaced_`;
   - przy błędzie odwracać rename.

   Miejsca: `renderer.js:6119-6161`, `6232`.
10. **Gra wieloosobowa:**
    - `mpRoomStop` i `mpDetachShare` mają czekać na `mpBusy` (`multiplayer-rooms.js:347`, `multiplayer.js:761`);
    - przy błędzie kopiowania cofnąć nadawcę (`multiplayer.js:247`);
    - `mirrorStep` ma przerwać rundę, gdy odczyt folderu się nie uda albo odpowiedź nie ma pola `files` (`multiplayer-server.js:186`, `324`, `358`);
    - przycinać `conflicts/` (`multiplayer-core.js:347`).
11. **Import i eksport:**
    - usuwać wszystkie `LOCAL_FARM_KEYS` przy eksporcie i imporcie (`renderer.js:7056`, `7208`);
    - `try` wokół tworzenia folderu z usunięciem resztek;
    - sprawdzenie kształtu `bundle.farm` (`renderer.js:7179-7214`).
12. **Pytanie o zapisanie zmian z trybu edycji przy zamykaniu okna:** `beforeunload` albo `win.on('close')` przez IPC (`fields-table.js:3027`, `main.js:198`).
13. **Pytanie o nowy sezon:** zapamiętać id farmy w `setTimeout` (`renderer.js:6268`).

### P2 — onboarding

14. **Stan pusty tabeli i osi czasu** z przyciskami „Wczytaj pola z gry” i „Dodaj pola” (`fields-table.js:2024`, `fields-timeline.js:~379`). Do tego zaproponować import pól od razu po założeniu farmy z zapisem (`renderer.js:7300`, `5288`).
15. **Okno języka:**
    - nie zapisywać języka przed wyborem (`renderer.js:150`, `7853`);
    - zapisywać ostatnią wersję razem z językiem;
    - zaznaczać wstępnie język systemu (`app.getLocale()`);
    - `preventDefault` w obsłudze klawiszy ekranu powitalnego (`splash.js:90`).
16. **Okno nowej farmy:**
    - przycisk „Przeglądaj…”;
    - komunikat przy pustej nazwie i zatwierdzanie Enterem;
    - `try` wokół `mkdirSync`;
    - lista nieczytelnych zapisów.

    Miejsca: `renderer.js:7227-7322`.
17. **Odrzucanie błędnej ścieżki zapisu** i sprawdzanie, że to FS25 (`renderer.js:6413`, `6600`). Komunikat, gdy `readGameSave` nie znajduje plików (`renderer.js:4957`).
18. **Rozmiar i pozycja okna dopasowane do aktualnych monitorów** (`main.js`, `loadWindowState`).
19. **Pierwsza sesja:**
    - sprawdzanie aktualizacji także wtedy, gdy samouczek nie jest ukończony (`renderer.js:7876`);
    - Esc w samouczku ma pytać albo pozwalać wrócić (`tutorial.js:1061`).

### P3 — paczka, porządek w repo i bezpieczeństwo

20. **`build.files` i `.gitignore`** (zobacz 4.1).
21. **`setWindowOpenHandler` i `will-navigate`** blokujące nawigację w oknie z dostępem do Node (`main.js`). Przegląd `innerHTML` z danymi ze wspólnego folderu.
22. **Aktualizator:** wymagać sha256 albo co najmniej rozmiaru. Zamykać strumień zapisu przy zawieszeniu (`updater.js:65-117`).
23. **Ostrzeżenie przy FTP bez TLS. Całkowity limit czasu dla aktualności i ModHuba.**

### P4 — refaktoryzacja i szlify

24. Wspólny `xml-util.js` i parsery bez DOM-u, używane przez `tools/` i renderer (4.2).
25. Podział `readGameSave` i `applyFarmSettings`, wyniesienie sekcji z `renderer.js` (4.3). Rejestr paneli huba zamiast łańcucha `if/else`.
26. Zaopatrzenie ma odejmować zapasy z magazynu. Jeden odczyt magazynu dla paszy i magazynu. Generator upraw ma korzystać z rzeczywistych plonów (1.7).
27. Okna modalne wyłącznie przez `openModal` i `closeModal` z jedną obsługą Esc (4.2).
28. CSS: tokeny dla kolorów `rgba` i brakujących barw, usunięcie martwych reguł i podwójnych selektorów (4.4).
29. Etykiety dla ok. 53 kontrolek i usunięcie atrybutów `on*` wpisanych w HTML (4.5).
30. Moduły świąteczne: wołać rzeczy dodatkowe tylko przy zmianie okresu (4.6).
31. Usunąć ok. 46 nieużywanych kluczy tłumaczeń i opróżnić `TODO.md`. Uzupełnić listę architektury w CLAUDE.md.

**Testy do dodania razem z poprawkami (`tests/logic/`):**
- uszkodzony `data.json` i `notes.json` (odzyskanie z `.bak` i komunikat);
- zapis farmy po oknie dialogowym przy równoległej synchronizacji;
- cofnięcie generatora po nowym sezonie;
- cofnięcie nowego sezonu z archiwum `_replaced_`;
- przywracanie najstarszej kopii AFC;
- `tlGameRunning` przy błędzie `tasklist`;
- import kopii z kluczami gry wieloosobowej;
- stan pusty tabeli planu.
