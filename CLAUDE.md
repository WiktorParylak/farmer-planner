# Farmer Planner

Planer sezonów do **Farming Simulator 25** (pola, uprawy, nawożenie, zwierzęta, pasza), zsynchronizowany z zapisem gry.
**Electron** na Windows, czysty HTML/CSS/JS, bez frameworka i bundlera. Repo: https://github.com/WiktorParylak/farmer-planner

Rozmawiamy po polsku. Kod, komentarze, commity, `CHANGELOG.md` i `README.md` są po angielsku.

## Zasady użytkownika

- **Commituj lokalnie. Push, PR, tag i release tylko na wyraźne polecenie.** Push gałęzi roboczej jest w porządku, gdy
  użytkownik kończy sesję albo przesiada się na drugi komputer i prosi o synchronizację.
- **Pliki gry są tylko do odczytu.** Istniejące wyjątki i ich zabezpieczenia opisuje `docs/dev/game-files.md`; nowy wymaga
  zgody. Testuj na farmie testowej i kopiach zapisów, nigdy na prawdziwych farmach.
- **Changelog na bieżąco**: zmianę widoczną dla gracza dopisz w tym samym commicie do `## X.Y.Z — unreleased` w `CHANGELOG.md`
  (New / Changed / Fixed) i po polsku w `CHANGELOG.pl.md` (Nowe / Zmiany / Poprawki, nazwy jak w polskim UI).
  Okno „Co nowego” czyta oba pliki.
- **Planowanie wersji jest przyrostowe**: użytkownik podaje zmiany po jednej. Dopisz każdą do planu i zapytaj krótko
  „co dalej?”. Nie zamykaj planu ani nie pokazuj menu wyboru, dopóki nie powie, że to wszystko.

## Git

- Każda wersja ma gałąź `dev/vX.Y.Z`, odgałęzioną od poprzedniej gałęzi wersji. `main` dostaje ją przez PR po wydaniu, więc
  bywa w tyle: czytaj i zmieniaj kod na najnowszej `dev/`. Nie twórz gałęzi `vX.Y.Z` bez `dev/`, bo koliduje z tagiem wydania.
- Praca toczy się na dwóch komputerach, a łączy je tylko GitHub. Na początku sesji i przed nową gałęzią zrób
  `git fetch --all --prune` i porównaj gałąź z `origin`; po zmianie `package-lock.json` uruchom `npm install`.
  Na koniec przypomnij o niezacommitowanej i niewypchniętej pracy.
- Na głównym komputerze najnowsza gałąź jest w worktree pod `.claude/worktrees/` (`git worktree list`), a główny folder stoi na
  `main`. Nazwa katalogu worktree nie mówi, jaka to wersja.
- Commity: krótki tytuł w trybie rozkazującym („Show the in-game day next to the month in the header”). Bez binariów:
  instalatory należą do GitHub Releases.

## Komendy

| Komenda | Co robi |
|---|---|
| `npm start` | uruchamia aplikację; z głównego folderu odpala worktree z najnowszą gałęzią `dev/` |
| `npm test` | testy logiki w prawdziwej aplikacji, ukryte okno, ok. 7 min |
| `FP_TEST_ONLY=tutorial npm test` | tylko pliki testów z tą nazwą (składnia bash) |
| `npm run test:screens -- plan feed-plan` | zdjęcia ekranów o nazwach zaczynających się od podanych (`VIEWS` w `tests/screens.js`) w en/pl/de, do `test-output/screens/index.html`; bez argumentów wszystkie. Okno jest widoczne, nie klikaj w nie |
| `npm run build` | instalator `dist/Farmer Planner Setup X.Y.Z.exe` |

Skrypty `tools/generate-*.js` odtwarzają `data/` z plików gry, a ikonę aplikacji z `Assets/Logo.svg`; użycie jest w ich nagłówkach.

- Zmiana logiki: `npm test` przed commitem. Nowa funkcja lub poprawka błędu dostaje test w `tests/logic/`.
- Zmiana UI: `test:screens` dla zmienionych ekranów i **obejrzenie zdjęć**. Nowy widok lub stan dopisz do `tests/screens.js`.
- Każdy `console.error` aplikacji to porażka testu; test, który celowo go wywołuje, przechwytuje go sam.
- Testy nie obejmują prawdziwej gry, moda Link ani multiplayera na dwóch komputerach. Powiedz, co użytkownik ma sprawdzić sam.

## Kod

Każdy plik zaczyna się komentarzem o tym, co robi i kiedy się ładuje; od niego zacznij.

- `src/main/`: okno, IPC, aktualizacje, Discord. `src/renderer/`: cała reszta, jedna strona `index.html`.
- `renderer.js` to rdzeń (dane farm, synchronizacja, sezony, ustawienia). `*-core.js` to logika bez DOM-u,
  `*-worker.js` to procesy potomne do ciężkiej pracy.
- `link-mod/` to mod do gry, `installer/` własny instalator, `data/` dane gry podstawowej dołączone do aplikacji.

Pułapki:

- Skrypty z `index.html` to zwykłe `<script>` **ze wspólnym zasięgiem globalnym**: nie deklaruj drugi raz `fs`, `path` itp.
  Pliki przed `renderer.js` mają na górnym poziomie tylko stałe, stan i funkcje. `renderer.js` przy ładowaniu nie woła funkcji
  z plików po nim; start aplikacji jest w `DOMContentLoaded`.
- `nodeIntegration: true`, `contextIsolation: false`: renderer używa `require` wprost.
- Dane są w `Documents\Farmer Planner`. Ustawienia aplikacji tylko przez `getSetting`/`setSetting`, nie `localStorage`.
- Każdy tekst UI ma klucz w **en, pl i de** (`translations.js`, `translations-de.js`), przez `t(key)` albo `data-i18n`.
- Skrypty w `tools/` powielają parsery z `renderer.js`: zmiana schematu wymaga zmiany w obu miejscach.
- Dane na żywo z Linka służą do wyświetlania i obliczeń, nie do zapisu w farmie (dwa wyjątki w `docs/dev/link-mod.md`).
- Serwer pokoi multiplayer nie może dostać niczego jawnego. `tests/fake-room-server.js` odwzorowuje `api.php` z repo strony,
  więc zmieniaj je razem.

Styl: 4 spacje, `function`, bez klas i modułów ES, dopasowanie do otoczenia.

UI ma wyglądać jak reszta aplikacji: znajdź podobną istniejącą kontrolkę i użyj jej klas oraz tokenów (`--color-*`, `--radius-*`,
`--fs-*`), bez gołych checkboxów i kolorów na sztywno. Teksty krótkie, zawijane, widoczny fokus, `aria-*` tam, gdzie trzeba.

Farma testowa `DEV – farma testowa` powstaje w `src/renderer/dev-farm.js` (włącznik: Ustawienia → Deweloper przy `npm start`).
Nowy stan do sprawdzenia dopisz tam.

## Wydanie (tylko na polecenie)

1. Pełne `npm test` i `npm run test:screens` przechodzą.
2. Numer wersji w `package.json` i `package-lock.json`, data w obu changelogach, teksty samouczka (en/pl/de), jeśli zmieniły się widoki.
3. Commit `Version X.Y.Z: ...`, push gałęzi, `npm run build`.
4. GitHub Release: **Pre-release**, tag `vX.Y.Z`, tytuł `Farmer Planner X.Y.Z`, jedyny załącznik `dist/Farmer Planner Setup X.Y.Z.exe`
   (strona bierze pierwszy `.exe`; nic z `dist/payload/`, bez `.blockmap`).
5. PR do `main`, a po merge'u workflow *Deploy* w repo strony. Bez niego link z okna aktualizacji
   (`farmerplanner.pl/versions/#vX-Y-Z`) prowadzi do strony bez nowej wersji.

## Strona

https://farmerplanner.pl to prywatne repo `WiktorParylak/farmer-planner-website`, sklonowane obok tego
(`Farming - misc\farmer-planner-website`), z własnym CLAUDE.md. **Push na jego `main` od razu publikuje**, więc tylko na polecenie.
README (en i pl) ma układ i teksty strony: zmianę funkcji opisz w obu miejscach. Zrzuty są angielskie, z farmy testowej,
robione przez `npm run screenshots` w repo strony i kopiowane do `docs/`.

## Szczegóły, gdy ich potrzebujesz

| Plik | Kiedy |
|---|---|
| `docs/dev/game-files.md` | zapis do plików gry, ścieżki gry, formaty GRLE i Precision Farming |
| `docs/dev/link-mod.md` | mod Link, dane na żywo, `fplDiagnostics` |
| `docs/dev/multiplayer.md` | wspólny folder, pokoje, szyfrowanie, gra na zmianę |
| `docs/dev/installer.md` | instalator, deinstalator, `--update` |
| `docs/dev/news.md` | format i publikacja aktualności |
