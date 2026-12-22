# Mod-łącznik FS25_FarmerPlannerLink

Źródła: `link-mod/` (modDesc + Lua), odczyt w aplikacji: `src/renderer/live-link.js`.

## Co mod pisze

Tylko własne pliki w `modSettings/FS25_FarmerPlannerLink/savegameN/`, tylko po zmianie, każdy z atrybutem `session`:

| Plik | Zawartość |
|---|---|
| `live.xml` | stan gry, co 10 s; atrybut `format`, a przy błędach części moda `errors` |
| `fields.xml` | pola, w tym gleba PF: `pfSoil` (udziały gleb 0..3), `pfHa`, `pfSampled`, a z części z próbkami `pfPh`, `pfPhOptimal`, `pfPhCoverage`, `pfLime` (kroki pH × ha do optimum), `pfN`, `pfNCoverage` |
| `data.xml` | dane gry, w tym rasy zwierząt: ceny, wiek u handlarza, mioty EAS |
| `animals.xml` | budynki, stada, dziennik porodów; odczyt co 15 s |
| `history.xml` | wpis na każdy zakończony dzień gry: pieniądze według kategorii, saldo, kredyt, liczba zwierząt; ok. 24 miesięcy gry, zostaje między grami, usuwa dni od bieżącego dnia wczytanego zapisu w górę |

- Czyta po jednym polu na własnej kopii `FieldState`, nie podmienia funkcji gry i nie wysyła zdarzeń — tak ma zostać.
- Format zmieniaj razem w Lua i w `live-link.js`.
- Gracz sam kopiuje zip moda do folderu mods; aplikacja nic nie zapisuje w folderze gry.

## Co aplikacja z tym robi

Dane na żywo służą tylko do wyświetlania i obliczeń planera. Nic zapisywanego w farmie (`farm.fields`, dziennik pól,
nowy sezon, `farm.breedingPlans`) ich nie używa. Są dokładnie dwa wyjątki, oba za zgodą użytkownika:

1. (2026-11-22) Dziennik porodów z `animals.xml` jest sumowany do `farm.offspringCalibration`: młode na matkę dla rasy
   i zestawu modów zwierząt, każde zdarzenie raz (klucz w `_seen`).
2. (2026-11-28) Dni z `history.xml` trafiają do `monthly.json` (`mergeLinkHistory`): tylko dni, które zapis gry już minął
   (`day < gameDay` zapisu), nigdy w miejsce dnia z zapisu (dzień z zapisu wypiera dzień z Linka). Miesiąc bez żadnego
   zapisu dostaje wiersz `fromLink`, dni z Linka są w `row.linkDays`. „Usuń dane z Linka z historii”
   (`farm.linkHistoryAfter`) je usuwa i nie wpuszcza ponownie.

Gleba PF z `fields.xml` zastępuje w `pfFieldData` dane z zapisu tylko na czas działania gry (wapno, plan nawożenia,
sekcja *W grze teraz* w oknie pola). „Wczytaj z gry” bierze z niej gleby tylko wtedy, gdy plików mapy nie da się odczytać (DLC).

## Testowanie

Moda nie da się tu uruchomić w grze. Logikę Lua sprawdza się w fengari na atrapie API gry, doinstalowanym **poza repo**
(`npm install fengari` w katalogu tymczasowym). Prawdziwy test robi użytkownik.

## Komenda konsoli `fplDiagnostics`

Po co: rozpoznanie danych gry, których kod moda jeszcze nie zna (tak powstał odczyt gleby PF na żywo, `FPL:readPfSoil`), i potwierdzenie, gdzie gra trzyma finanse dnia (`farm.stats.finances`).
Kod moda ich nie zna (PF w zipie jest skompilowany), więc komenda wypisuje do logu, co jest w pamięci gry. Tylko czyta.

1. `node tools/build-link-mod.js` → skopiuj `build-cache/link-mod/FS25_FarmerPlannerLink.zip` do folderu modów, którego gra używa (przy aktywnym `modsDirectoryOverride` w `gameSettings.xml` to folder biblioteki wskazany w `directory`), nadpisując stary zip — przy zamkniętej grze. Numer wersji (3.0.0.0) się nie zmienia, więc po nim nie widać, czy zip jest nowy; nie zostawiaj obok rozpakowanego folderu `FS25_FarmerPlannerLink`.
2. Włącz konsolę deweloperską: w `My Games\FarmingSimulator2025\game.xml` w `<development>` ustaw `<controls>true</controls>` (przy zamkniętej grze).
3. Wczytaj zapis z aktywnymi modami `FS25_FarmerPlannerLink` i `FS25_precisionFarming`, na farmie z co najmniej jednym własnym polem (najlepiej po pobraniu próbek gleby).
4. Otwórz konsolę klawiszem `~` (tylda; drugie naciśnięcie = pole do wpisywania komend), wpisz `fplDiagnostics` (pierwsze własne pole) albo `fplDiagnostics 7` (pole nr 7) i Enter.
5. Wynik jest w `My Games\FarmingSimulator2025\log.txt` w liniach zawierających `[FarmerPlannerLink]` (przed nimi stoi data i godzina), od `diagnostics 3.0.0.0` do `diagnostics done`; log zapisuje się na bieżąco, gry nie trzeba zamykać. Na komputerze z grą Claude czyta `log.txt` sam — wystarczy napisać „gotowe”; na drugim wklej te linie. Linia `diagnostics failed: …` = błąd w komendzie, też go przekaż.
6. Dla odczytu pola: zapisz, co gra pokazuje dla tego pola w menu Precision Farming (rodzaj gleby, pH, azot, czy są próbki), żeby porównać z liniami `field read`, `soil type`, `pH`, `N`.

Wynik z 2026-11-29 (Solek, pole 7): mapy PF to `bitVectorMap` bez metod odczytu w punkcie — `soilMap` (kanały 0–1 rodzaj, kanał 2 = próbka), `pHMap` (0–4, 1…31, `pHValuePerState=0.125`, skala 4,50–8,25), `nitrogenMap` (0–5, 1…45, `amountPerState=5`, skala 0–220 kg/ha, osobna mapa `bitVectorMapNOffset`, funkcja `getTargetLevelAtWorldPos`), `coverMap` (1–4, `sampledValue=8`). Czyta się je jak kamienie: `DensityMapModifier` + `field:getDensityMapPolygon()` + `executeGet` (z filtrem z innej mapy jako maską: `DensityMapFilter.new(mapId, kanał, liczba)`). pH = 4,5 + (v−1)·0,125 (tabela `pHValues`), N = (v−1)·5 kg/ha (`nitrogenValues`), optimum pH dla gleby = `valueTransformations[soilTypeIndex].optimalValue` (13/17/19/21 → 6,0/6,5/6,75/7,0). pH i N są w mapie także bez próbek — Link liczy tylko pobrane (maska z kanału 2 `soilMap`); odczyt z zapisu w `savegame-soil.js` bierze całe pole. Gleba pola 7 z Linka zgadza się z `precisionFarming_soilMap.grle` co do piksela. Finanse: `farm.stats.finances` = bieżący dzień, `financesHistory` = 4 poprzednie — `history.xml` czyta dobrze.

Jeśli w `modSettings/FS25_FarmerPlannerLink/savegameN/live.xml` jest atrybut `errors="…"`, wklej go też — to części moda, które w grze nie zadziałały.
