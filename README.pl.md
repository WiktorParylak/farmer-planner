<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Assets/Logo.svg">
    <img src="docs/logo-light.svg" alt="Farmer Planner" width="360">
  </picture>
</p>

<h3 align="center">Wiesz, czego każde pole potrzebuje w tym miesiącu.</h3>

<p align="center">
  Darmowy planer sezonów do <b>Farming Simulator 25 (FS25)</b>. Czyta Twój zapis gry i trzyma pola, uprawy,<br>
  nawozy, zwierzęta i paszę w jednym planie, odświeżanym przy każdym zapisie gry.
</p>

<p align="center">
  <a href="https://github.com/WiktorParylak/farmer-planner/releases"><img alt="Pobierz na Windows" src="https://img.shields.io/badge/Pobierz-Windows-C97A2B?style=for-the-badge&logo=windows&logoColor=white"></a>
  <a href="https://farmerplanner.pl/pl/"><img alt="Strona: farmerplanner.pl" src="https://img.shields.io/badge/Strona-farmerplanner.pl-3F6B44?style=for-the-badge"></a>
  <a href="https://github.com/WiktorParylak/farmer-planner/releases"><img alt="Najnowsza wersja" src="https://img.shields.io/github/v/release/WiktorParylak/farmer-planner?include_prereleases&style=for-the-badge&label=wersja&color=16261D"></a>
</p>

<p align="center">
  <a href="README.md">English</a> | <b>Polski</b>
</p>

![Plan sezonu: tabela pól z uprawą, miesiącem siewu, stanem i planem nawożenia](docs/screenshot-plan.png)

## Jeden plan na całe gospodarstwo

**Plan sezonu**
- Magazyny i produkcje: wszystko na farmie według produktu i budynku oraz linie produkcji z wsadem, wyrobem i kosztem na miesiąc.
- Dziennik pola i podsumowanie sezonu: co według zapisów gry faktycznie zasiano, zebrano i wykonano, z datami z gry i hektarami na uprawę w każdym roku gry.
- Każde pole z powierzchnią, uprawą, miesiącem siewu, następną pracą, orką lub bezorką, typem gleby i planem nawożenia.
- Okno pola ze wszystkim o jednym polu: uprawa, płodozmian, gleby (wczytywane z gry), wapno, plan azotu i lista prac do odhaczania.
- Międzyplony na tym samym polu, przed albo po głównej uprawie.
- Historia sezonów: wrócisz do poprzednich i porównasz.
- Cykle płodozmianu (z szablonów, np. norfolskiego, albo własne): każde pole przechodzi na następną uprawę po swoim zbiorze, a widok płodozmianu ocenia każde pole.
- Generator upraw, który planuje pola pod to, czego farma potrzebuje w roku — paszę i słomę dla zwierząt, surowce dla produkcji i biogazowni — w zgodzie z płodozmianem i w ustawionym limicie powierzchni.
- Sezon to rok siewny, od lipca do czerwca: zamyka to, co zeszło z pól, oraz finanse, a to, co jeszcze rośnie, zostaje na polach.
- Panel *Co dziś robić* pod planem: siew, zbiór, chwasty, wałowanie, kroki prac, kończąca się pasza, deszcz z prognozy gry i notatki z bieżącego miesiąca.
- Plan na mapie z gry: pola w kolorach uprawy, następnej uprawy albo własności, albo według pH, azotu, gleby i plonu z Precision Farming.
- Podsumowanie hektarów każdej uprawy.

**Zsynchronizowany z grą**
- Saldo, kredyty, czas gry, maszyny i zwierzęta prosto z zapisu gry.
- Odświeża się sam przy każdym zapisie gry, także automatycznym.
- Na żywo w trakcie gry z opcjonalnym modem **Farmer Planner Link** (dołączonym do aplikacji): strata plonu za stan pola, ceny środków i receptury produkcji. Tabela planu i listy prac zmieniają się nadal tylko przy zapisie gry.
- Uprawy i kalendarz siewu czytane z moda mapy.
- Gleby pól z Precision Farming, prosto z zapisu.

**Narzędzia**
- Finanse miesiąc po miesiącu i sezon po sezonie, z przychodami i kosztami według kategorii.
- Zaopatrzenie: ile nasion, nawozu i wapna kupić na sezon po odjęciu zapasów z magazynu i ile to kosztuje.
- Plony i ceny: przewidywany zbiór, cena w tym miesiącu, przychód i marża na hektar, krzywa cen w roku i podwyższony popyt; z dzisiejszą wilgotnością pól z moda Moisture System.
- Notatki przypięte do miesięcy, z tagami i listą do odhaczania.
- Ścieżki technologiczne: zapisz ścieżki z pól jednego zapisu i wklej je do innego zapisu tej samej mapy.
- Menedżer modów: trzymaj biblioteki modów jak kolekcje FSG Mod Assistant, przełączaj między nimi grę, oglądaj każdy mod z ikoną i wersją, znajduj uszkodzone i zdublowane mody, porównuj bibliotekę z zapisem, kopiuj, przenoś i dodawaj mody oraz aktualizuj je z ModHuba.

## Zwierzęta i pasza policzone

Kafelek dla każdego budynku: stado według rasy i wieku, na ile dni starczy paszy, dzienne zapotrzebowanie, produkcja i ciąże. Planer pasz powie, czego brakuje i ile hektarów obsiać, a kalkulator wozu paszowego sprawdzi mieszankę z przepisem TMR Twojej mapy. Normy rasy pokażą, ile jedna sztuka albo całe stado zjada i daje w dowolnym wieku.

Działa z AnimalFoodCalculator i EnhancedAnimalSystem i pokazuje obrazki ras z Twoich modów.

![Panel zwierząt: kafelek dla każdego budynku ze stadem, poziomem paszy i produkcją](docs/screenshot-animals.png)

## Pierwsze kroki

1. Pobierz instalator z zakładki [Releases](https://github.com/WiktorParylak/farmer-planner/releases), uruchom go i kliknij Zainstaluj. Możesz wybrać folder i skrót na pulpicie; nic więcej nie trzeba instalować.
2. Kliknij **Dodaj farmę** i wpisz nazwę farmy i mapy.
3. Otwórz farmę, wejdź w **Ustawienia** i wskaż plik `careerSavegame.xml` swojego zapisu, np.
   `Dokumenty\My Games\FarmingSimulator2025\savegame1\careerSavegame.xml`.
4. Włącz automatyczną synchronizację i kliknij **Zapisz i importuj**.
5. Planuj pola. Planer nadąża za Tobą, kiedy grasz.
6. Opcjonalnie: w **Ustawienia → Zapis gry** przycisk *Pokaż plik moda* wskazuje `FS25_FarmerPlannerLink.zip`. Skopiuj go do folderu mods i włącz przy wczytywaniu zapisu, a planer będzie nadążał za grą po kilku sekundach zamiast przy każdym zapisie.

Gdy wyjdzie nowa wersja, aplikacja powie o tym przy starcie i może zaktualizować się sama: **Aktualizuj teraz** pobiera instalator i podmienia wersję, a jeśli coś pójdzie nie tak, przywraca poprzednią. Twoje farmy zostają nietknięte.

Mody są wyszukiwane w folderze `mods` obok zapisu gry, w folderze ustawionym w `gameSettings.xml` gry oraz w kolekcjach FSG Mod Assistanta. Stamtąd automatycznie wczytywane są też obrazki ras. Zwierzęta z podstawowej gry (spakowane w archiwach gry) są pokazywane jako ikony.

## Pytania

**Windows zablokował instalator. Co teraz?**
Instalator nie jest jeszcze podpisany certyfikatem (to jest w planach), więc Windows może go zatrzymać.
- *System Windows ochronił ten komputer* (SmartScreen): kliknij **Więcej informacji → Uruchom mimo to**.
- *Inteligentna kontrola aplikacji zablokowała aplikację* (Smart App Control): ta funkcja nie ma przycisku, który przepuści jedną aplikację. Jedyny sposób to wyłączyć ją w **Zabezpieczenia Windows → Kontrola aplikacji i przeglądarki → Ustawienia inteligentnej kontroli aplikacji → Wyłączone**. W aktualnym Windows 11 można ją tam później włączyć z powrotem; w starszych wersjach albo przy wyłączonych opcjonalnych danych diagnostycznych Microsoft podaje, że ponowne włączenie wymaga zresetowania lub ponownej instalacji Windows. Decyzja należy do Ciebie.

**Czy zmienia mój zapis gry?**
Nie. Farmer Planner tylko czyta pliki gry (w grze wieloosobowej kopiuje zapis do waszego wspólnego folderu albo, zaszyfrowany, do pokoju na farmerplanner.pl, a przez FTP tylko pobiera), z dwoma wyjątkami, które uruchamiasz sam. Narzędzie ścieżek technologicznych zapisuje wklejane ścieżki do pliku `densityMap_fruits.gdm` zapisu i usuwa chwasty pod nimi w `densityMap_weed.gdm`. Robi to tylko przy zamkniętej grze, najpierw kopiuje pliki do `farmer_planner_backup`, sprawdza nowe pliki, zanim podmieni stare, i potrafi przywrócić ostatnią kopię. Opcjonalny mod Farmer Planner Link też tylko czyta grę: zapisuje własne pliki do `modSettings/FS25_FarmerPlannerLink` i nic więcej. Menedżer modów przy aktywacji biblioteki zmienia w `gameSettings.xml` tylko ustawienie folderu modów, przy zamkniętej grze i po kopii pliku, a mody przenosi tylko w Twoich folderach bibliotek (usuwanie trafia do Kosza).

**Jakie mapy i mody obsługuje?**
Każdą mapę: uprawy i kalendarz są czytane z moda mapy, której używa zapis. Rozumie też Precision Farming, AnimalFoodCalculator, EnhancedAnimalSystem, Animal Package (vanilla edition), Moisture System, Crop Dependent Rolling, Bank And Credit, Enhanced Loan System, Additional Currencies, Manure For All, Deep Tillage: No Weeds After Sowing i Automatic Milk Distribution.

**Gdzie są zapisane moje farmy?**
W `Dokumenty\Farmer Planner`, więc łatwo je znaleźć, skopiować albo zarchiwizować. Aplikacja umie też wyeksportować i zaimportować kopię zapasową farmy.

**Czy działa w trybie wieloosobowym?**
Tak. W zapisie z kilkoma farmami wybierasz w Ustawieniach swoją, a planer czyta tylko jej pieniądze, ziemię, zwierzęta i paszę.
Zapis ma tylko host (albo wynajęty serwer), ale nie trzeba przesyłać jego plików. Host zakłada pokój na farmerplanner.pl (**Ustawienia farmy → Gra wieloosobowa → Załóż pokój**), a pozostali dołączają numerem i hasłem (**Dodaj farmę → Dołącz do pokoju**). Planer wysyła zapis po każdym zapisie gry, a razem z nim plan; pliki są szyfrowane na Twoim komputerze, zanim trafią na serwer, więc serwer ich nie odczyta. Wolicie bez serwera? Udostępnijcie farmę przez folder, który wszyscy synchronizujecie: OneDrive, Google Drive, Dropbox albo Syncthing (**Udostępnij przez folder**, a pozostali **Dołącz przez wspólny folder**). Planujecie razem: zmiany w różnych polach łączą się same, a gdy dwie osoby zmienią dokładnie to samo, planer pyta, czyja wersja zostaje, i zachowuje drugą. Gracie na zmianę i przesyłacie sobie zapis? Kto gra następny, klika **Teraz ja wysyłam zapis…**, a planery wszystkich czytają ten zapis. Przy wynajętym serwerze (G-Portal, Nitrado…) planer sam pobiera zapis przez FTP. Tylko pobiera, a hasło zostaje zaszyfrowane na Twoim komputerze. Krok po kroku wyjaśnia to **Gracie razem?** na ekranie startowym.

<details>
<summary><b>Pełna lista funkcji</b></summary>

**Plan sezonu**
- Widok osi czasu: jeden wiersz na pole od lipca do czerwca, z paskiem od siewu do zbioru, poplonami i pokosami, do czterech sezonów w przód według płodozmianu.
- Tabela pól: numer pola (kilka pól można połączyć w jeden wiersz, np. `69-70-71`), hektary, uprawa, miesiąc siewu, następna praca w kolorze stanu pola (do obsiania / siej teraz / po terminie / obsiane; kliknij, gdy praca jest zrobiona, prawy klik cofa), orka lub bezorka, chipy wapna i azotu. Kliknięcie nagłówka kolumny sortuje tabelę.
- Widok mapy: plan sezonu na mapie, którą pokazuje PDA w grze, czytanej z moda mapy albo z gry podstawowej (map z DLC nie da się odczytać). Najechanie na pole pokazuje jego liczby, kliknięcie je otwiera.
- Okno pola na cały ekran (klik w numer pola), z polem na mapie z gry: uprawa, międzyplon, płodozmian, gleby z przyciskiem *Wczytaj z gry*, pH i wapno, notatki, plan azotu (zapotrzebowanie, azot w glebie i z nawozów naturalnych, ile musi pokryć nawóz mineralny) i lista prac do odhaczania.
- Prace zrobione w grze odhaczają się same: z podłączonym zapisem uprawa, orka, mulczowanie, siew, nawożenie, wapnowanie i wałowanie odhaczają pasujące kroki. Gdy w grze orka jest obowiązkowa, pole ze skończonym licznikiem orki dostaje *Orkę* z dopiskiem *wymaga gra*.
- Z modem Farmer Planner Link: pola z kamieniami dostają *Zbieranie kamieni* z częścią pola, która jest jeszcze pokryta, a okno pola pokazuje oczekiwany plon z tym, co gra odejmie za nawożenie, orkę, wapno, mulczowanie i wałowanie.
- Własne nazwy pól (*Za stodołą*), zachowane między sezonami, i wyszukiwarka (**Ctrl+F**), która filtruje pola po numerze, nazwie albo uprawie — przydatna na dużych farmach.
- Połączone pola same sumują hektary: wpisanie `10-11-12` uzupełnia areał ze znanych wielkości pól albo z zapisu gry.
- Międzyplony (zielone żyto, poplon…) na tym samym polu, przed lub po uprawie głównej.
- Sezony z historią — możesz wrócić do poprzednich sezonów i je porównać.
- Podsumowanie upraw: łączne hektary każdej zasianej uprawy, liczone z pól, w kolejności upraw z gry (lub według nazwy / areału); międzyplony osobno.
- Opcjonalnie areał całej działki (farmland) obok areału pola.
- Płodozmian: cykle na farmie (szablony, np. norfolski, zboża + rzepak, pasza dla bydła, albo własne; kroki wielosezonowe dla traw i odłogu), przypisane do pól. Po zbiorze każde pole osobno przechodzi na następną uprawę, a nowy miesiąc w grze wpisuje ją pustemu polu, gdy otwiera się okno siewu. Widok płodozmianu pokazuje minione i planowane sezony z oceną zieloną / żółtą / czerwoną i ostrzeżeniami (ta sama uprawa dwa razy, za dużo zbóż, rzepak lub burak za często, trawa ponad limit).
- Panel *Co dziś robić* pod planem sezonu: pola do siewu i zbioru w tym miesiącu, spóźnione siewy, chwasty, wałowanie, następny krok z list prac, obory z małym zapasem paszy, deszcz, śnieg albo grad z prognozy gry w ciągu 24 godzin i notatki na ten miesiąc.
- Generator upraw (osobny widok w pasku bocznym), w czterech krokach: *Ustawienia* — co jest najważniejsze (zwierzęta, produkcje, biogaz, płodozmian, sprzedaż), ile ziemi i które pola, ten sezon / następny / do pięciu sezonów, uprawy do wyboru z limitem hektarów na uprawę i zasady (bez czerwonych ostrzeżeń płodozmianu, najwięcej ziemi pod jedną uprawę, zapas paszy); *Cele* — czego farma potrzebuje w roku według planera paszy, produkcji i biogazowni z zapisu oraz słomy do budynków, każdy cel do wyłączenia albo zmiany, plus własne cele; *Propozycja* — pola rozdzielane cel po celu (małą potrzebę dostaje najmniejsze pole, które ją pokrywa), z pokryciem celów, udziałem upraw, przychodem ze sprzedaży, powodem przy każdym polu, innymi uprawami do wyboru i blokadą pola; przy kilku sezonach tabela pole × sezon; *Zastosuj* — zmiany pole po polu, zapisane w planie z kopią pól i cofnięciem do nowego sezonu. Z Realistic Crop Rotation w zapisie trzyma się przerw i chorób gleby z moda i liczy azot zostawiony przez poprzednią uprawę.
- Kilka pól naraz w Edycji: zaznacz karty (albo kliknij je z **Shiftem**), a zmiana w jednej zaznaczonej karcie trafi do wszystkich; można je też połączyć w jedno pole.
- Z modem Crop Dependent Rolling wałowanie jest planowane tylko dla upraw, które go potrzebują.

**Synchronizacja z grą**
- Import salda, kredytu, czasu gry, sprzętu i zwierząt z `careerSavegame.xml` — łącznie z kredytami z modów Enhanced Loan System i Bank And Credit.
- Automatyczna synchronizacja w trakcie gry — planer odświeża się przy każdym zapisie gry (ręcznym lub autozapisie).
- Mod **Farmer Planner Link** (opcjonalny, dołączony do aplikacji): czyta po jednym posiadanym polu i zapisuje własne małe pliki tylko wtedy, gdy coś się zmieniło, więc straty plonu i postęp każdego zbioru nadążają za uruchomioną grą (tabela planu i listy prac zmieniają się tylko przy zapisie gry, a pole przechodzi dalej dopiero, gdy to wskażesz); przekazuje też ceny zakupu nasion, nawozu i wapna z poziomem trudności ekonomii, mnożnik plonu gry i receptury produkcji z gry podstawowej. *Na żywo* obok nazwy farmy pokazuje, że działa.
- Uprawy mapy, ich kolejność i kalendarz siewu odczytywane automatycznie z moda mapy, której używa zapis gry — bez importu folderu (folder mapy można nadal wskazać dla map, których aplikacja nie odczyta).
- Wykrywanie modów zwierząt zmieniających zużycie paszy: **AnimalFoodCalculator** (tryb, mnożnik, dni w miesiącu, krzywe referencyjne) i **EnhancedAnimalSystem** (współczynnik paszy w laktacji).
- Typy gleby pól z Precision Farming, odczytywane bezpośrednio z zapisu gry.

**Narzędzia (pasek po lewej)**
- **Finanse** — saldo i kredyt miesiąc po miesiącu i sezon po sezonie; przychody, koszty i zysk operacyjny według kategorii jak na ekranie Finanse w grze, z inwestycjami osobno.
- **Zwierzęta** — kafelek dla każdego budynku, zdjęcia ras z Twoich modów, stado według rasy i wieku, poziom paszy i na ile dni wystarczy, dzienne zapotrzebowanie, produkcja i reprodukcja (postęp ciąży, miesiące do porodu, zwierzęta niezapłodnione lub za młode). Budynkom można zmieniać nazwy. **Normy rasy** pokazują, ile jedna sztuka albo stado danej rasy zjada i daje na miesiąc w danym wieku.
- **Zaopatrzenie** — lista zakupów na sezon: nasiona, sadzeniaki albo trzcina, nawóz mineralny i wapno, po odjęciu tego, co już leży w magazynie, każde z kosztem po cenie z tego miesiąca, a tabele pole po polu w zakładkach.
- **Typ gleby pól** — gleby pól używane przez plany nawożenia.
- **Notatki** — przypięte do miesięcy i pól, z tagami i listą zadań, która co rok w grze zaczyna się od nowa.
- **Plony i ceny** — przewidywany zbiór każdej uprawy, cena w tym miesiącu z krzywej cen zapisu, przychód, środki i marża na hektar; ceny w roku z najlepszym miesiącem sprzedaży i podwyższony popyt w skupach. Z modem Moisture System także dzisiejsza wilgotność pól, jej idealny zakres i jak zmienia plon zbiorów w tym miesiącu; z modem-łącznikiem strata za stan każdego pola.
- **Planer pasz** — co masz, czego brakuje i ile hektarów obsiać, żeby wykarmić stado, oraz kalkulator **paszowozu**: załaduj go belami z farmy i sprawdź mieszankę z recepturą TMR z gry. Wykrywa też mieszalniki pasz (pasza dla świń, TMR, pasza mineralna) z zapasami, recepturami i wydajnością miesięczną.

**Inne**
- Język polski, angielski i niemiecki.
- Interaktywny samouczek (ustawienia aplikacji → „Otwórz samouczek”).
- Kopie zapasowe farm (eksport / import).
- Plik diagnostyczny do zgłoszeń błędów (ustawienia aplikacji → Pomoc) — farma i małe pliki zapisu gry w jednym `.json`, bez nazwy Twojego folderu użytkownika Windows.
- Discord Rich Presence — pokazuje aktualną farmę na Twoim profilu (wyłączone, dopóki nie pozwolisz).

</details>

## Dla programistów

Uruchomienie ze źródeł jest potrzebne tylko, jeśli chcesz zmieniać kod albo samodzielnie zbudować instalator. Wymaga [Node.js](https://nodejs.org/) w wersji 20 lub nowszej.

```bash
git clone https://github.com/WiktorParylak/farmer-planner.git
cd farmer-planner
npm install
npm start
```

Zbudowanie instalatora (do folderu `dist/`):

```bash
npm run build
```

```
src/
  main/        Główny proces Electrona (okno, dialogi, Discord Rich Presence)
  renderer/    Interfejs: index.html, renderer.js (szkielet aplikacji), fields-table.js, feed.js, supplies.js,
               tutorial.js, translations*.js, style.css, odczyt zapisu gry i modów
data/          Dołączone dane z podstawowej gry (domyślne uprawy, zwierzęta, azot wg gleby)
Assets/        Logo i ikona aplikacji
tools/         Skrypty deweloperskie generujące pliki w data/ z plików gry
docs/          Logo i zrzuty ekranu
```

Zbudowane z [Electrona](https://www.electronjs.org/), czystego HTML/CSS/JavaScriptu i [Font Awesome](https://fontawesome.com/).

## Lista zmian

Zobacz [CHANGELOG.md](CHANGELOG.md) (po angielsku) lub zakładkę [Releases](https://github.com/WiktorParylak/farmer-planner/releases).

---

<p align="center">
  Autor: Wiktor Parylak · <a href="https://farmerplanner.pl/pl/">farmerplanner.pl</a><br>
  <sub>Projekt niezwiązany z GIANTS Software. Farming Simulator jest znakiem towarowym GIANTS Software GmbH.</sub>
</p>
