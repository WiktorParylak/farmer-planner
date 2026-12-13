# Symulacja pierwszego użycia — Farmer Planner (gałąź `dev/v0.11.5`)

Persona: gracz FS25, nietechniczny, pierwszy raz pobrał i uruchomił aplikację. Nie czytał README,
nie wie, czym jest `careerSavegame.xml`, nie ma moda Link ani Precision Farming. Uruchomienie: 7 grudnia
(okres świąteczny — ma to znaczenie, patrz niżej).

Symulacja na podstawie kodu: `index.html`, `renderer.js` (start w `DOMContentLoaded`, ok. linii 8185),
`tutorial.js`, `fields-table.js`, `live-link.js`, `translations.js`. Kod aplikacji nie był zmieniany.

---

## 1. Dziennik pierwszych 5 minut

**0:00** — Otwieram aplikację. Najpierw animacja logo z napisem „BY WIKTOR PARYLAK” na polu. Ładne,
nie wiem, czy mam coś kliknąć. Czekam (nie wiem, że klik ją pomija).

**0:05** — Okno wyboru języka: Polski / English / Deutsch. Wybieram Polski. Jasne i proste.

**0:10** — Od razu drugie okno: **„Pokazywać farmę na Discordzie?”**. Jeszcze nie wiem, co to za program,
a już pyta o Discorda. Jeśli nie mam Discorda — nie wiem, co wybrać. Klikam cokolwiek, żeby zniknęło.

**0:15** — Pod spodem widzę ekran startowy: logo, biała karta **„Moje Farmy”**, napis „Brak farm. Dodaj
pierwszą, żeby zacząć śledzić sezon.” z przyciskiem, pod spodem duży **„DODAJ FARMĘ +”**,
**„IMPORTUJ BACKUP”** i **„GRACIE RAZEM?”**. Po prawej/pod kartą szereg przycisków: **Kalendarz
adwentowy**, **Aktualności**, **Ścieżki technologiczne**, **Skalowanie mapy**, **Menedżer modów**.
Do tego śnieg i czapka Mikołaja na logo (grudzień). Dwa przyciski „dodaj farmę” obok siebie (w pustej
liście i pod nią) robią to samo — trochę mnie to dziwi, ale klikam.

**0:15 (równolegle)** — Zanim zdążę kliknąć, na ekran wchodzi **samouczek**: dymek „Samouczek Farmer
Planner” z listą **12 rozdziałów** (Pierwsza farma, Nagłówek i sezony, Tabela pól, Edycja sezonu, Plan
nawożenia, Uprawy, Automatyczna synchronizacja, Narzędzia farmy, Zwierzęta, Planer pasz i paszowóz,
Ustawienia farmy, Ustawienia aplikacji) i przyciskiem „przejdź wszystko”. Dużo. Nie wiem, który wybrać
— chcę tylko podłączyć swoją grę. Wciskam Esc → samouczek znika (ale wróci przy następnym starcie, bo
zamknięcie Esc liczy się jako „na później”).

**0:40** — Klikam **„DODAJ FARMĘ +”**. Okno „Dodaj nową farmę”:
- **Nazwa farmy** (kursor już tu stoi) — wpisuję „Moja farma”.
- **Mapa tej farmy** — pole tekstowe z przykładami „np. Solek, Zielonka, Riverbend”. Waham się: mam
  wpisać nazwę mapy z gry? Dokładnie? Co jeśli się pomylę? (Nie wiem, że wybór zapisu niżej wypełni
  to sam.)
- **Zapis gry:** lista kafelków. Pierwszy, **już zaznaczony**, to „Bez zapisu gry — planujesz ręcznie”.
  Niżej moje zapisy („Moja farma · Riverbend Springs · savegame1 · 1 250 000 · …”), „Wybierz zapis
  z innego folderu…” (pod spodem techniczne „Plik careerSavegame.xml…”).
- Niżej jeszcze **„Dołącz do pokoju”** i **„Dołącz przez wspólny folder”** (OneDrive, Syncthing…) i link
  „Jak działa wspólna gra?”.

Okno jest długie. Najbardziej prawdopodobny scenariusz: wpisuję nazwę, wciskam **Enter** (Enter dodaje
farmę!) i — ponieważ domyślnie zaznaczone jest „Bez zapisu gry” — **dostaję farmę niepodłączoną do gry**,
choć mój zapis był na liście. Nawet nie zauważyłem, że trzeba było kliknąć kafelek.

**1:30** — Trafiam do planera. Nagłówek: nazwa farmy, **SALDO –**, **MIESIĄC –**, **ROK [1]** (pole do
wpisania liczby — po co mam wpisywać rok?). Po lewej pasek: Plan, Płodozmian, Plony i ceny, Notatki /
Zwierzęta, Magazyny i produkcje / Zaopatrzenie, Finanse / Podsumowanie sezonu, na dole Ustawienia
i Wyjście. Na środku „Sezon 1”, wyszukiwarka, przełącznik Tabela/Oś czasu, przyciski **NOWY SEZON**
i **EDYTUJ**.

Na szczęście tabela nie jest pusta bez słowa: **„W planie nie ma jeszcze pól”** + „Podłącz zapis gry
w ustawieniach farmy…” + przyciski **„Podłącz zapis gry”** i **„Dodaj pola ręcznie”**. To dobry
moment — klikam „Podłącz zapis gry”.

**2:00** — Otwiera się **Ustawienia** (farmy) z sześcioma zakładkami: Zapis gry, Planer, Gra
wieloosobowa, Mody, **Stawki**, Zaawansowane. W zakładce „Zapis gry” widzę **„Ścieżka zapisu gry
(careerSavegame.xml):”** z pustym polem i przyciskiem **„...”**. Tu utykam: nie wiem, gdzie jest ten
plik, a lista zapisów, którą widziałem przy tworzeniu farmy, tu już się nie pokazuje. Klikam „...”,
otwiera się systemowe okno plików — muszę sam znaleźć `Dokumenty\My Games\FarmingSimulator2025\
savegame1\careerSavegame.xml`. Wielu graczy tu odpadnie.

**3:00** — Po wybraniu pliku pojawia się „Twoja farma w tym zapisie gry:” (lista), pole
„Automatyczna synchronizacja tej farmy z zapisem gry podczas grania” i długi opis o autozapisie.
Zamykam ustawienia. Tabela dalej pusta, ale teraz ma przycisk **„Wczytaj pola z gry”** — klikam,
pola się pojawiają. Sukces, ale po ok. 3 minutach i z jednym „ślepym” krokiem.

**3:30** — Patrzę na tabelę: kolumny **„Nr pola”, „Ha Pola”, „Uprawa”, „Mies. Siewu”, „Stan”,
„Dalej”, „Zabiegi”**. W „Zabiegach” litery **W** i **N** i ikonki. „Dalej” wygląda jak przycisk, a jest
kolumną. Klikam w wiersz pola — nic się nie dzieje, dopóki nie trafię w **numer pola** (to on otwiera
okno pola; jedyna wskazówka jest w dymku przycisku EDYTUJ).

**4:30** — Klikam **NOWY SEZON**, „żeby zacząć planować”. Okno „Rozpocząć sezon 2?” z opisem
o archiwum i lipcu. Nie rozumiem, czym w tej aplikacji jest „sezon” (rok siewny lipiec–czerwiec) — cofam
się. Panel po prawej („Uprawy na farmie”) jest zwinięty; nie wiem, że strzałka przy krawędzi chowa
cały panel boczny.

**Podsumowanie hezytacji:** okno Discorda przed czymkolwiek, samouczek z 12 rozdziałami, domyślne
„Bez zapisu gry”, ręczne szukanie `careerSavegame.xml`, znaczenie „sezonu”, skróty w nagłówkach tabeli.

**Teksty niezrozumiałe / techniczne / mylące:**

| Tekst | Problem |
|---|---|
| „Ścieżka zapisu gry (careerSavegame.xml):” + przycisk „...” | nazwa pliku zamiast „Wybierz zapis gry”; „...” nie mówi, co robi |
| „IMPORTUJ BACKUP” | anglicyzm; początkujący nie wie, że chodzi o kopię farmy z tej aplikacji |
| „GRACIE RAZEM?” | brzmi jak ankieta, nie jak wejście do trybu wieloosobowego |
| „Ha Pola”, „Mies. Siewu” | skróty i wielkie litery w środku nazwy |
| „Dalej” (kolumna) | wygląda jak przycisk nawigacji; chodzi o następną uprawę |
| „Zabiegi” + litery W / N | legenda jest pod tabelą, ale litery bez niej nic nie mówią |
| „Stawki” (zakładka) | nie wiadomo: stawki czego? (dawki nawozu/wysiewu) |
| „Folder upraw (pliki uprawaX.xml / fruitType mapy)” | żargon moderski |
| „Folder definicji zwierząt (plik animals.xml gry)” | j.w. |
| „Pokazuj też areał całej działki (farmland)” | mieszanka PL/EN |
| „Automatyczna synchronizacja…” + opis o interwale autozapisu | prawda, ale za długie; najważniejsze („odświeża się przy zapisie gry”) ginie |
| „Zapisz z zapisu” / „Wklej do zapisu” (Ścieżki) | brzmi jak błąd w tłumaczeniu |
| SALDO „–”, MIESIĄC „–” | myślnik wygląda jak błąd, a znaczy „brak podłączonego zapisu” |
| Dwa różne okna „Ustawienia” | zębatka na ekranie startowym (aplikacja) vs „Ustawienia” w pasku farmy — ta sama nazwa, inna zawartość |

---

## 2. Funkcje „niewidzialne” (discoverability)

Funkcje zaimplementowane w kodzie, do których nowy użytkownik prawdopodobnie nie dotrze:

**Ukryte za gestem / skrótem (brak przycisku lub tylko dymek):**
- **Prawy klik na chipie N** w tabeli → pełny plan nawożenia pola (`fields-table.js:1677`).
- **Prawy klik na plakietce „Obsiane / Siej teraz” lub na liście prac** → cofnięcie o jeden krok prac.
- **Klik w numer pola** → okno pola (dziennik, gleba, notatki, „W grze teraz”). Wskazówka tylko
  w dymku przycisku EDYTUJ.
- **Shift+klik / Ctrl+klik** na kartach pól w trybie edycji → zaznaczanie wielu pól i pasek zmian
  zbiorczych (`bulk-bar`).
- **Ctrl/Shift+klik** na cyklu płodozmianu → zaznaczanie wielu cykli.
- **Oś czasu**: przeciąganie upraw, **podwójny klik** = okno pola, **strzałki ←/→ (z Shift)**
  przesuwają uprawę, najechanie na pusty fragment = dodanie wpisu. Nic na ekranie tego nie mówi.
- **Ctrl+F** (szukaj pól) i **Ctrl+Z** (cofnij) — tylko w dymkach `title`.
- **Klik w kolumny tabeli** sortuje (brak widocznej ikony sortowania, dopóki się nie kliknie).
- Podwójny klik paska tytułu = maksymalizacja (standard, ale warto wiedzieć).
- Animację startową pomija klik lub dowolny klawisz — nikt tego nie mówi.

**Zakopane w nieoczywistym miejscu:**
- **Generator upraw** — zakładka „Generator” *wewnątrz* widoku Płodozmian. Samouczek go nie pokazuje.
- **Planer hodowli** — ostatnia zakładka panelu Zwierzęta; **Normy rasy** — osobna zakładka tamże.
- **Edytor AFC** — przycisk tylko w planerze hodowli i tylko, gdy zapis ma aktywny mod
  AnimalFoodCalculator.
- **Mod Farmer Planner Link (dane na żywo)** — jedyne wejście to sekcja w Ustawieniach farmy (pokazuje
  się dopiero przy podłączonym zapisie), a mod trzeba **samemu skopiować** do folderu mods. Nie ma
  o nim słowa na ekranie startowym ani w pustym stanie. Plakietka „Na żywo” pojawia się tylko, gdy mod
  działa — więc nowy gracz nigdy nie zobaczy, że taka funkcja istnieje.
- **Dziennik pola i Podsumowanie sezonu** — wypełniają się tylko z kolejnych zapisów gry; bez zapisu
  pokazują sam tekst.
- **Przywracanie wcześniejszych wersji tabeli pól** — Ustawienia farmy → Zaawansowane.
- **Eksport kopii farmy** — tylko ikona przy farmie na liście (i w oknie usuwania).
- **Plik diagnostyczny / zgłoszenie błędu** — Ustawienia aplikacji → Pomoc.
- **Ponowne otwarcie samouczka** — Ustawienia aplikacji (zębatka na ekranie startowym), nie
  w ustawieniach farmy ani w pasku bocznym.
- **„Co nowego”** — przycisk w ustawieniach aplikacji.
- **Panel „Dziś”** (`today-panel`) i **lista upraw** w prawym panelu — panel jest domyślnie zwinięty,
  a cały pasek chowa strzałka na krawędzi (`plan-side-toggle`) bez etykiety.
- **Widok „Seasons ahead” (+1…+4)** na osi czasu — pojawia się dopiero po przełączeniu na oś czasu.
- **Przycisk „POLA Z GRY”** w nagłówku tabeli — ukryty, gdy farma nie ma zapisu; więc użytkownik
  z farmą „Bez zapisu” nie wie, że taka funkcja istnieje (jedyna droga to pusty stan).

**Aktywne tylko po spełnieniu niejasnego warunku:**
- Kolumna gleby / wapno / plan nawożenia z PF — tylko z modem Precision Farming i odczytaną mapą
  (mapy DLC są zaszyfrowane, wtedy gleba tylko z Linka).
- Wilgotność, choroby z płodozmianu — tylko z modami MoistureSystem / RealisticCropRotation.
- „Twój rok na farmie” — tylko 27.12–15.01; kalendarz adwentowy — 6–24.12; fajerwerki — 31.12.
- Sekcja Deweloper (farma testowa, testowe aktualności) — tylko przy `npm start`.
- Pokoje na farmerplanner.pl — zakładane w Ustawieniach farmy → Gra wieloosobowa; dołączanie jest
  w oknie nowej farmy. Dwa różne miejsca dla jednej funkcji.

**Samouczek nie obejmuje:** Generatora upraw, Magazynów i produkcji, Podsumowania sezonu, dziennika
pola, planera hodowli, gry wieloosobowej (pokoje/folder), moda Link, a narzędzia ekranu startowego
(Ścieżki, Skalowanie mapy, Menedżer modów) tylko wskazuje palcem (`a13–a15`), bez pokazania działania.

---

## 3. Ślepe zaułki i momenty frustracji

1. **Farma bez zapisu przez domyślny wybór.** W oknie nowej farmy zaznaczone jest „Bez zapisu gry”,
   a Enter w polu nazwy od razu dodaje farmę. Efekt: SALDO „–”, MIESIĄC „–”, puste panele —
   użytkownik myśli, że „synchronizacja nie działa”.
2. **Podłączanie zapisu po fakcie wymaga ręcznego wskazania pliku.** Ustawienia farmy pokazują puste
   pole „careerSavegame.xml” i „...”, a nie tę samą listę wykrytych zapisów, co okno nowej farmy.
3. **Puste panele bez zapisu.** Finanse, Magazyny, Podsumowanie sezonu, Dziennik pola mówią „Połącz
   zapis gry…”, ale (poza tabelą pól) nie mają przycisku, który prowadzi prosto do tego ustawienia.
4. **„Auto-synchronizacja” wygląda na zepsutą.** Gra zapisuje plik tylko przy zapisie/autozapisie,
   więc po zebraniu pola w grze planer przez wiele minut nic nie pokazuje. Wyjaśnienie jest w długim
   opisie pod checkboxem, którego nikt nie czyta. Nie ma widocznego „ostatnia synchronizacja: 12:41”
   w nagłówku.
5. **Nie ma moda Link, a aplikacja mówi o „danych na żywo”.** Bez skopiowania zipa do mods nie ma
   plakietki „Na żywo”, a gracz nie wie, że to krok ręczny.
6. **„NOWY SEZON” kusi jako „zacznij planować”.** Dla nowego to wygląda jak start, a archiwizuje
   bieżący sezon. Jest okno potwierdzenia, ale słowo „sezon” = „rok siewny lipiec–czerwiec” pojawia się
   tylko w dymku przycisku.
7. **Pole „ROK” jako edytowalna liczba** w nagłówku — łatwo przypadkiem zmienić (kółko myszy / strzałki)
   i nie wiadomo, co to zmienia.
8. **Klik w wiersz pola nic nie robi** (poza numerem) — „nie da się edytować pola”.
9. **Samouczek wraca przy każdym starcie** po zamknięciu Esc — wygląda na natrętny błąd. Zamknięcie
   przyciskiem kończy go na zawsze, a ponowne otwarcie jest tylko w Ustawieniach aplikacji.
10. **Samouczek tworzy „Farmę demo”**, którą po zakończeniu usuwa. Kto w trakcie wpisze tam swoje
    dane, straci je.
11. **Zapisy, których nie da się odczytać,** są pomijane z krótką notką „Nie udało się odczytać tych
    zapisów: savegame3” — bez podpowiedzi, co z tym zrobić.
12. **Mapa jako wolny tekst.** Literówka w nazwie mapy przy farmie „Bez zapisu” nie ma skutków
    widocznych od razu, ale nazwa jest potem częścią sprawdzania duplikatów („Farma o tej nazwie na tej
    mapie jest już na liście”) i mylącego dopasowania.
13. **Narzędzia ekranu startowego (Ścieżki, Skalowanie mapy, Menedżer modów)** wyglądają jak
    główne funkcje, a dla początkującego są zaawansowane: Ścieżki nadpisują pliki zapisu (przy
    zamkniętej grze), a „Brak zapisów z mapą gęstości w … Ustaw folder gry w Ustawieniach” odsyła do
    ustawień, które nie mają tej opcji w oczywistym miejscu.
14. **Grudzień:** śnieg, czapka, kalendarz adwentowy i okna świąteczne przy pierwszym starcie
    dokładają hałasu w momencie, gdy gracz próbuje zrozumieć podstawy.

---

## 4. Czego nowy użytkownik się spodziewał, a tego nie ma

- **„Odśwież / Synchronizuj teraz”** w nagłówku planera. Jest „POLA Z GRY” (tylko przy podłączonym
  zapisie) i automatyczna synchronizacja w ustawieniach, ale brak jednego przycisku „pobierz stan
  z gry teraz” widocznego zawsze.
- **Informacja „ostatnio zsynchronizowano o …”** przy nazwie farmy.
- **Wybór zapisu z listy w Ustawieniach farmy** (taki jak przy tworzeniu farmy), zamiast pola ścieżki.
- **Cofnięcie „Nowego sezonu”.** Ctrl+Z / pasek „Cofnij” obejmuje edycje, ale cofnięcie archiwizacji
  sezonu nie jest oferowane w tym samym miejscu (przywracanie tabeli pól jest w Zaawansowanych).
- **Kliknięcie całego wiersza pola** = otwarcie pola.
- **Ekran „Witaj / pierwsze kroki”** z 3 krokami (podłącz zapis → wczytaj pola → zaplanuj uprawy)
  zamiast listy 12 rozdziałów.
- **Wyszukiwanie w ustawieniach** albo chociaż opisy zakładek (co jest w „Stawkach”, „Zaawansowanych”).
- **Lista skrótów klawiszowych** (Ctrl+F, Ctrl+Z, strzałki na osi czasu, Shift+klik).
- **Widoczna legenda kolumn** (co znaczy W, N, „Dalej”) przy pierwszym wejściu.
- **Edycja nazwy farmy z listy farm** (prawy klik / ikona) — dostępne są tylko otwórz / eksport / usuń.
- **Eksport planu do pliku/druku** (CSV, PDF) do wydrukowania obok gry — jest tylko kopia zapasowa
  `.json` i zapis „Twojego roku” jako obraz.
- **Instalacja moda Link jednym kliknięciem** — dziś „Pokaż plik moda” + ręczne kopiowanie (świadoma
  decyzja: aplikacja nie pisze do folderu gry — ale wtedy potrzebna jest instrukcja krok po kroku).
- **Powrót z planera do listy farm** pod nazwą „Moje farmy” — jest „Wyjście”, co brzmi jak zamknięcie
  aplikacji.

---

## 5. Top 5 szybkich poprawek (quick wins)

1. **Okno nowej farmy: zaznacz domyślnie pierwszy wykryty zapis gry, nie „Bez zapisu gry”**, i przenieś
   sekcję „Zapis gry” nad pola „Nazwa” i „Mapa” (wybór zapisu i tak je wypełnia). Opcję „Bez zapisu”
   przenieś na koniec listy. Jedna zmiana w `renderNewFarmSaves()` / handlerze `addFarmBtn`
   (`renderer.js`, ok. 7518–7578) usuwa największy ślepy zaułek.

2. **W Ustawieniach farmy → Zapis gry pokaż tę samą listę wykrytych zapisów** (kafle `save-choice`)
   nad polem ścieżki, a etykietę zmień z „Ścieżka zapisu gry (careerSavegame.xml):” na „Zapis gry”,
   przycisk „...” na „Wybierz…”. Ścieżkę zostaw jako szczegół pod spodem.

3. **Pierwszy start: zamiast menu 12 rozdziałów — jeden dymek „Zacznij tutaj”** (3 kroki: dodaj farmę
   z zapisem → wczytaj pola → zaplanuj uprawę) z linkiem „Pełny samouczek”. Pytanie o Discorda przesuń
   do chwili po pierwszym otwarciu farmy (albo tylko do Ustawień). W okresie świątecznym nie pokazuj
   dodatków przy pierwszym uruchomieniu.

4. **Puste stany paneli z przyciskiem akcji.** Teksty typu `storageNoSave`, `feedStockNoSave`,
   `fieldLogNoSave`, `seasonSummaryEmpty`, `yieldNoSaveNote` dostają przycisk „Podłącz zapis gry”
   (ten sam handler co `data-empty-action="settings"` w `fields-table.js:2758`). SALDO/MIESIĄC zamiast
   „–” pokazują mały link „podłącz zapis”.

5. **Czytelniejsze etykiety tabeli i nawigacji:** „Ha Pola” → „Powierzchnia (ha)”, „Mies. Siewu” →
   „Siew”, „Dalej” → „Następna uprawa”, „Zabiegi” z dymkami na literach W/N, „IMPORTUJ BACKUP” →
   „Wczytaj kopię farmy”, „GRACIE RAZEM?” → „Gra wieloosobowa”, „Wyjście” → „Moje farmy”, zakładka
   „Stawki” → „Dawki i stawki”. Do tego cały wiersz pola klikalny (otwiera okno pola) i podpis
   „Kliknij pole, żeby zobaczyć szczegóły” pod tabelą przy pierwszych wejściach.
