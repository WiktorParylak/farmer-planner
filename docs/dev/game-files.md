# Pliki gry: zapis i formaty

## Co wolno zapisywać

Aplikacja tylko czyta pliki gry. Wyjątki poniżej mają zgodę użytkownika; każdy kolejny wymaga pytania.
Wspólne zasady: gra zamknięta (proces `FarmingSimulator2025*`, gra to `FarmingSimulator2025Game.exe`), kopia przed zmianą,
zapis przez plik tymczasowy + rename, sprawdzenie wyniku. Testuj tylko na kopiach zapisów.

### Ścieżki technologiczne (`tramlines*.js`, zgoda 2026-10-28, chwasty 2026-11-02)
- Nadpisuje `savegameN\densityMap_fruits.gdm` i `savegameN\densityMap_weed.gdm` (czyszczenie chwastów pod wklejanymi ścieżkami).
- Kopia do `savegameN\farmer_planner_backup\` (5 ostatnich). Nowy plik jest dekodowany i porównywany z oczekiwanymi
  wartościami, opcjonalnie też grleConverterem.
- Ścieżki = piksele z wartością 0 (brak uprawy) na uprawionej glebie (`densityMap_ground` ≠ 0), w wąskiej linii.
- Biblioteka: `Documents\Farmer Planner\tramlines\<mapTitle>\<nazwa>.png` + `.json` (przycięte do bboxa + przezroczysty margines 64 px).

### Menedżer modów (`mod-manager.js`, `mod-library-core.js`, zgoda 2026-11-06)
- W `gameSettings.xml` zmienia tylko atrybuty `active`/`directory` tagu `<modsDirectoryOverride>`. Kopia do
  `Documents\Farmer Planner\backups\gameSettings\` (5 ostatnich), sprawdzenie, że poza tagiem nic się nie zmieniło.
- W folderach bibliotek kopiuje, przenosi, zmienia nazwy, dodaje, pakuje i rozpakowuje mody; usuwa tylko do Kosza.
- Lista bibliotek: `Documents\Farmer Planner\mod-libraries.json`. Kolekcje FSG importuje raz, bez śledzenia ich configu.
- Aktualizacje: `https://jtsage.dev/modHubData25_combo.json`, cache 24 h w `Documents\Farmer Planner\cache\modhub.json`.
- CDN Giants (`cdnNN.giants-software.com/modHub/storage/...`) odrzuca (403) pobieranie przez program i bezpośrednie linki.
  Aplikacja otwiera stronę moda (`shell.openExternal`), gracz klika Download, a aplikacja czeka na zip w folderze Pobrane
  (`get-downloads-dir`) i dopiero wtedy podmienia mod. Nie obchodź tej blokady (udawany User-Agent, Referer itp.).

### Edytor AFC (`afc-editor*.js`, zgoda 2026-11-15, dla wszystkich graczy 2026-11-22)
- Dostępny z planera hodowli, tylko gdy zapis farmy ma aktywny AnimalFoodCalculator; w Ustawienia → Deweloper tylko przy `IS_DEV_BUILD`.
- Zapisuje tylko `FS25_AnimalFoodCalculator.zip`, który wczytuje zapis (`locateMod`), a w nim tylko `xmls/animals.xml`:
  podmiana linii `<key>` zmienionych krzywych, reszta bajt w bajt.
- Grę sprawdza po potwierdzeniu, tuż przed zapisem. Kopia zipa do `Documents\Farmer Planner\backups\afc-mod\`: 5 ostatnich
  + stała `…_original_<wersja>.zip` pierwszej zmiany każdej wersji moda, której rotacja nie usuwa.
- Nowy zip obok jako `.fp-new`, sprawdzenie CRC i rozmiarów wszystkich wpisów, dopiero potem rename. Przywracanie sprawdza
  CRC kopii przed podmianą. Resztki przerwanego zapisu (`.fp-edit`/`.fp-new`) edytor usuwa przy otwarciu.
- Zabezpieczenia: okno z wyjaśnieniem za pierwszym razem, ostrzeżenie, gdy `referenceSource` AFC ≠ `custom`, wartości
  0…10 × krzywa moda/gry podstawowej, cofanie, pytanie o niezapisane zmiany przy wyjściu i zamykaniu aplikacji,
  ponowne wczytanie danych farmy po zapisie.
- Zapisane krzywe: `Documents\Farmer Planner\afc-editor\changes.json` (do nałożenia na nową wersję moda).

### Skalowanie mapy (`map-scale*.js`)
Nie pisze do folderu mods ani do zapisu. Oryginały i wyniki trafiają do
`Documents\Farmer Planner\maps\<mapa>\{backup,scaled}\<data>\`, gracz sam je kopiuje.

## Gdzie co leży

Ścieżki zmieniają się między komputerami i z czasem, więc sprawdź je przed użyciem. Stan głównego komputera z 2026-12-22:

- Katalog gry: `C:\Users\paryl\Documents\My Games\FarmingSimulator2025`. `savegame2` = mapa Solek, `savegame3` = Krajów i Łaźniki.
- Aktywny folder modów wskazuje `gameSettings.xml` → `<modsDirectoryOverride directory>`; biblioteki są w
  `C:\Users\paryl\Documents\Farming - misc\MODY\` (`Kraków i Łazienki`, `Mody - Solek` z rozpakowanym `FS25_Solek`, config `map/mapUS.xml`).
- Instalacja gry: `E:\SteamLibrary\steamapps\common\Farming Simulator 25` (`data\foliage`, `sdk\xmlDoku`; reszta w `dataS.gar`).
- Na komputerze z Dokumentami w OneDrive katalog gry to `C:\Users\paryl\OneDrive\Dokumenty\My Games\FarmingSimulator2025`,
  a gra była w `C:\Program Files (x86)\Steam\steamapps\common\Farming Simulator 25`.
- `FS25_sowingMachineRollerReady.zip` został spatchowany 2026-09-27 (wał nie potraja zużycia nasion); oryginał miał trafić do
  `C:\Users\paryl\Documents\Farming - misc\mod_backups`.

Test bez gry: skopiuj folder farmy z `Documents\Farmer Planner` (albo eksport kopii zapasowej z aplikacji), a do testu
synchronizacji także folder savegame'u.

## Precision Farming i formaty

- Dawki wysiewu: `mapUS.xml <precisionFarming><seedRateMap>` nadpisuje część upraw, reszta w `FS25_precisionFarming.zip/PrecisionFarming.xml`.
- Udział gleb na polu **nie jest zapisany** — PF liczy go z `savegame2/precisionFarming_soilMap.grle` (1024², 2 m/px, `value & 3` = gleba 0..3 → loamySand, sandyLoam, loam, siltyClay; bit 4 = pobrana próbka) × `FS25_Solek/map/data/infoLayer_farmlands.grle` (4096², wartość = id działki).
- Wielokąty pól: `map/mapUS.i3d` → TransformGroup `fields` → `fieldNN` → `polygonPoints`. Świat x,z ∈ [-1024, 1024], piksel = (w + 1024) × res / 2048.
- Zużycie nasion/nawozu per działka: `savegame2/precisionFarming.xml <farmlandStatistics>`.
- Format GRLE: nagłówek 21 B, szerokość = u16LE@6 × 256, wysokość = u16LE@10 × 256; RLE: bajt v, jeśli następny == v → run, licznik = suma bajtów 0xFF + bajt końcowy, emituj count+1 dodatkowych kopii.
