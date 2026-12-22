# Aktualności (news)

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
