<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Assets/Logo.svg">
    <img src="docs/logo-light.svg" alt="Farmer Planner" width="360">
  </picture>
</p>

<h3 align="center">Know what every field needs this month.</h3>

<p align="center">
  A free season planner for <b>Farming Simulator 25 (FS25)</b>. It reads your savegame and keeps fields, crops,<br>
  fertilizer, animals and feed in one plan, updated every time the game saves.
</p>

<p align="center">
  <a href="https://github.com/WiktorParylak/farmer-planner/releases"><img alt="Download for Windows" src="https://img.shields.io/badge/Download-Windows-C97A2B?style=for-the-badge&logo=windows&logoColor=white"></a>
  <a href="https://farmerplanner.pl"><img alt="Website: farmerplanner.pl" src="https://img.shields.io/badge/Website-farmerplanner.pl-3F6B44?style=for-the-badge"></a>
  <a href="https://github.com/WiktorParylak/farmer-planner/releases"><img alt="Latest version" src="https://img.shields.io/github/v/release/WiktorParylak/farmer-planner?include_prereleases&style=for-the-badge&label=version&color=16261D"></a>
</p>

<p align="center">
  <b>English</b> | <a href="README.pl.md">Polski</a>
</p>

![The season plan: a table of fields with crop, sowing month, state and fertilization plan](docs/screenshot-plan.png)

## One plan for the whole farm

**Season plan**
- Storage and productions: everything on the farm by product and building, and each production's lines with monthly input, output and cost.
- Field log and season summary: what the saves show was really sown, harvested and worked, with in-game dates and hectares per crop for each game year.
- Every field with its area, crop, sowing month, next job, ploughing or no-till, soil type and fertilization plan.
- A field view with everything about one field: crop, rotation, soils (loaded from the game), lime, nitrogen plan and the work list to tick off.
- Catch crops on the same field, before or after the main crop.
- Past seasons kept, so you can step back and compare.
- Crop rotation cycles (from templates like Norfolk or your own): each field moves on to its next crop after its own harvest, and a rotation view scores each field.
- A crop generator that plans the fields for what the farm needs over a year — feed and straw for the animals, inputs for productions and biogas — within the rotation and an area limit you set.
- A season is a sowing year, July to June: it files what came off the fields and the money, and what still grows stays on.
- A *What to do today* panel under the plan: this month's sowing, harvest, weeds, rolling, work steps, low feed, rain from the game's forecast and notes.
- The plan on the game's own map: fields coloured by crop, next crop or ownership, or by Precision Farming's pH, nitrogen, soil and yield.
- A summary of hectares per crop.

**Synced with your game**
- Balance, loans, playtime, equipment and animals read from your savegame.
- Refreshes on its own every time the game saves, autosave included.
- Live while you play with the optional **Farmer Planner Link** mod (comes with the app): the yield the game takes off for a field's state, input prices and production recipes. The plan table and work lists still change only when the game saves.
- The map's crops and sowing calendar read from the map mod.
- Field soils from Precision Farming, straight from the save.

**Tools**
- Finance month by month and season by season, with income and costs by category.
- Supplies: how much seed, fertilizer and lime to buy this season after what's in storage, and what it costs.
- Yields and prices: predicted harvest, this month's price, revenue and margin per hectare, the price curve over the year and great demands; with today's field moisture from Moisture System.
- Notes pinned to months, with tags and a checklist.
- Tramlines: save the tramlines of your fields from one save and paste them into another save of the same map.
- Map scaling: double the resolution of a map mod's density maps, info layers and height map. The app writes the scaled files and a backup of the originals to its own folder; you copy them into the mod yourself.
- Mod manager: keep mod libraries like FSG Mod Assistant's collections, switch the game between them, see each mod with its icon and version, find broken or duplicate mods, compare a library with a save, copy, move and add mods, and update them from ModHub.

## Animals and feed, worked out

One tile per barn: the herd by breed and age, how many days the feed lasts, daily needs, output and pregnancies. The feed planner tells you what's missing and how many hectares to sow, and the mixer wagon calculator checks your mix against your map's TMR recipe. Breed norms show what one animal or a whole herd eats and gives at any age.

Works with AnimalFoodCalculator and EnhancedAnimalSystem, and shows breed pictures from your mods.

![The animals panel: one tile per barn with herd, feed level and output](docs/screenshot-animals.png)

## Getting started

1. Download the installer from [Releases](https://github.com/WiktorParylak/farmer-planner/releases) , run it and click Install. You can pick the folder and a desktop shortcut; nothing else needs to be installed.
2. Click **Add farm** and enter the farm and map name.
3. Open the farm, go to **Settings** and point it to your savegame's `careerSavegame.xml`, e.g.
   `Documents\My Games\FarmingSimulator2025\savegame1\careerSavegame.xml`.
4. Turn on auto-sync and click **Save & import**.
5. Plan your fields. The planner keeps up while you play.
6. Optional: under **Settings → Savegame**, *Show the mod file* points at `FS25_FarmerPlannerLink.zip`. Copy it to your mods folder and turn it on when loading the save, and the planner follows the game within seconds instead of at each save.

When a new version is out, the app tells you on start and can update itself: **Update now** downloads the installer and puts the new version in place, and if anything goes wrong the previous version is put back. Your farms are never touched.

Mods are looked up in the `mods` folder next to your savegame, in the folder set in the game's `gameSettings.xml`, and in your FSG Mod Assistant collections. Breed pictures are loaded automatically from there. Base-game animals (packed inside the game's archives) are shown as icons.

## Questions

**Windows blocked the installer. What now?**
The installer isn't signed with a code-signing certificate yet (that's planned), so Windows may stop it.
- *Windows protected your PC* (SmartScreen): click **More info → Run anyway**.
- *Smart App Control blocked an app*: Smart App Control has no button to let one app through. The only way is to turn it off in **Windows Security → App & browser control → Smart App Control settings → Off**. On an up-to-date Windows 11 you can turn it back on there later; on older builds, or with optional diagnostic data turned off, Microsoft says turning it back on needs a reset or reinstall of Windows. Decide for yourself whether you want that.

**Does it change my savegame?**
No. Farmer Planner only reads game files (in multiplayer it copies the save to your shared folder or, encrypted, to a room on farmerplanner.pl, and over FTP it only downloads), with two exceptions you start yourself. The tramlines tool writes the tramlines you paste into the save's `densityMap_fruits.gdm` and clears the weeds under them in `densityMap_weed.gdm`. It only does that with the game closed, copies the files to `farmer_planner_backup` first, checks the new files before they replace the old ones, and can restore the last backup. The optional Farmer Planner Link mod also only reads the game: it writes its own files to `modSettings/FS25_FarmerPlannerLink` and nothing else. The mod manager changes only the mods folder setting in `gameSettings.xml` when you activate a library, with the game closed and after a copy of the file, and moves mods only inside your library folders (deleting goes to the Recycle Bin).

**Which maps and mods does it support?**
Any map: the crops and calendar are read from the map mod your savegame uses. It also understands Precision Farming, AnimalFoodCalculator, EnhancedAnimalSystem, Animal Package (vanilla edition), Moisture System, Crop Dependent Rolling, Bank And Credit, Enhanced Loan System, Additional Currencies, Manure For All, Deep Tillage: No Weeds After Sowing and Automatic Milk Distribution.

**Where are my farms stored?**
In `Documents\Farmer Planner`, so they're easy to find, copy or back up. The app can also export and import a farm backup.

**Does it work in multiplayer?**
Yes. In a save with several farms you choose your own farm in Settings, and the planner reads only its money, land, animals and feed.
Only the host (or a rented server) has the save, so you don't have to send its files around. The host creates a room on farmerplanner.pl (**Farm settings → Multiplayer → Create a room**) and the others join with its number and password (**Add farm → Join a room**). The app sends the save after every save of the game, and the plan goes along with it; files are encrypted on your computer before they go to the server, so the server can't read them. Rather keep it off the server? Share the farm through a folder you all sync instead: OneDrive, Google Drive, Dropbox or Syncthing (**Share through a folder**, and **Join through a shared folder** for the others). You plan together: changes to different fields merge by themselves, and when two of you change the very same thing, the app asks whose version stays and keeps the other. Taking turns and sending each other the save? Whoever plays next clicks **Now I send the save…**, and everyone's planner reads their save. For a rented server (G-Portal, Nitrado…), the app fetches the save over FTP itself. It only downloads, and the password stays encrypted on your computer. **Playing together?** on the start screen explains it step by step.

<details>
<summary><b>Full feature list</b></summary>

**Season plan**
- Timeline view of the plan: one row per field from July to June, with sowing to harvest, catch crops and cuts, up to four seasons ahead from the crop rotation.
- Field table: field number (several fields can be combined into one row, e.g. `69-70-71`), hectares, crop, sowing month, the next job in the colour of the field's state (to plant / plant now / overdue / planted; click it when the job is done, right-click to step back), plowed or no-till, lime and nitrogen chips. Click a column header to sort.
- Map view: the season's plan on the map the game's PDA shows, read from the map mod or the base game (DLC maps can't be read). Hover a field for its numbers, click it to open it.
- Field view on the whole screen (click the field number), with the field on the game's map: crop, catch crop, rotation, soils with *Load from the game*, pH and lime, notes, the nitrogen plan (requirement, nitrogen in the soil and from manure, what mineral fertilizer still has to cover) and the work list to tick off.
- Work done in the game ticks itself off: with the save connected, cultivating, ploughing, mulching, sowing, fertilizing, liming and rolling tick the matching steps. With ploughing required in the game, a field whose plough counter ran out gets *Plough* marked *required by the game*.
- With the Farmer Planner Link mod: fields with stones get *Collect stones* with the share still covered, and the field view shows the expected yield with what the game takes off for fertilizer, ploughing, lime, mulching and rolling.
- Your own field names (*Behind the barn*), kept across seasons, and a search box (**Ctrl+F**) that filters the fields by number, name or crop — handy on big farms.
- Combined fields add up their hectares: typing `10-11-12` fills in the area from the fields' known sizes or the save.
- Catch crops (green rye, oilseed radish…) on the same field, before or after the main crop.
- Seasons with history — step back to previous seasons and compare.
- Crops summary: total hectares per planted crop, filled in from the fields, in the game's crop order (or sorted by name / area); catch crops listed separately.
- Optional whole land plot (farmland) area next to each field's area.
- Crop rotation: cycles per farm (templates such as Norfolk, cereals + canola, dairy feed, or your own, multi-season grass and fallow steps), assigned per field. After its harvest each field moves on to its next crop by itself, and a new in-game month fills it in on an empty field once a sowing window opens. The rotation view shows past and planned seasons with a green / yellow / red score and warnings (same crop twice, too many cereals, canola or beet too often, grass past its limit).
- *What to do today* panel under the season plan: fields to sow or harvest this month, late sowings, weeds, rolling, the next step of your work lists, barns low on feed, rain, snow or hail from the game's forecast in the next 24 hours and this month's notes.
- Crop generator (its own view in the sidebar), in four steps: *Settings* — what comes first (animals, productions, biogas, rotation, sale), how much land and which fields, this season / the next / up to five seasons, the crops it may use with a limit in hectares per crop, and the rules (no red rotation warnings, the most land for one crop, a feed reserve); *Goals* — what the farm needs over a year from the feed planner, the productions and biogas plants in the save and the straw for the barns, each one you can switch off or change, plus goals of your own; *Proposal* — fields shared out goal by goal (a small need gets the smallest field that covers it), with the coverage of each goal, the crop mix, the expected sales, why each field gets its crop and other crops to pick or a field to lock; over several seasons a field × season table; *Apply* — the changes field by field, written into the plan with a backup and an undo until the next season. With Realistic Crop Rotation in the save it keeps the mod's breaks and soil diseases and counts the nitrogen the crop before leaves.
- Several fields at once in Edit: tick the cards (or **Shift+click** them) and a change in one selected card goes to all of them, or merge them into one field.
- With the Crop Dependent Rolling mod, rolling is planned only for the crops that need it.

**Game sync**
- Imports balance, loan, playtime, equipment and animals from `careerSavegame.xml` — loans from the Enhanced Loan System and Bank And Credit mods included.
- Auto-sync while you play — the planner refreshes every time the game saves (manual save or autosave).
- **Farmer Planner Link** mod (optional, shipped with the app): reads one owned field at a time and writes small files of its own only when something changed, so the yield losses and how far each harvest got follow the running game (the plan table and work lists change only when the game saves, and a field moves on only when you say so); it also reports the buy prices of seed, fertilizer and lime with the economy difficulty, the game's yield multiplier and the recipes of base game productions. *Live* next to the farm name shows it is on.
- The map's crops, their order and sowing calendar read automatically from the map mod the savegame uses — no folder import needed (a map folder can still be picked for maps the app can't read).
- Animal mods that change feed consumption are detected: **AnimalFoodCalculator** (mode, multiplier, days per month, reference curves) and **EnhancedAnimalSystem** (lactation food factor).
- Field soil types from Precision Farming, read straight from the savegame.

**Tools (left sidebar)**
- **Finance** — balance and loan month by month and season by season; income, costs and operating profit by category as on the game's Finances screen, with investments apart.
- **Animals** — one tile per building, breed pictures taken from your mods, herd by breed and age, feed level and how many days it lasts, daily needs, output, and reproduction (pregnancy progress, months to birth, animals not inseminated or too young). Buildings can be renamed. **Breed norms** show what one animal or a herd of a breed eats and gives per month at a given age.
- **Supplies** — a shopping list for the season: seed, seed potatoes or sugarcane, mineral fertilizer and lime, less what's already in your storage, each with its cost at this month's price, and the per-field tables in tabs.
- **Field soil type** — field soils used by the fertilization plans.
- **Notes** — pinned to months and fields, with tags and a checklist that starts over every in-game year.
- **Yields and prices** — predicted harvest per crop, this month's price from the save's price curve, revenue, inputs and margin per hectare; prices over the year with the best month to sell, and great demands at the selling points. With the Moisture System mod, also today's field moisture, its ideal range and how it changes the yield of this month's harvest; with the link mod, the loss from each field's state.
- **Feed planner** — what you have, what's missing and how many hectares to sow to feed your herd, plus a **mixer wagon** calculator: load it from the bales on your farm and check the mix against the game's TMR recipe. Feed mixer productions (pig food, TMR, mineral feed) are detected with their stock, recipes and monthly output.

**Other**
- English, Polish and German.
- Interactive tutorial (app settings → "Open tutorial").
- Farm backups (export / import).
- A diagnostic file for bug reports (app settings → Help) — the farm and the savegame's small files in one `.json`, with your Windows user folder hidden.
- Discord Rich Presence — shows your current farm on your profile (off until you allow it).

</details>

## For developers

Running from source is only needed if you want to change the code or build the installer yourself. Requires [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/WiktorParylak/farmer-planner.git
cd farmer-planner
npm install
npm start
```

Build the installer (into `dist/`):

```bash
npm run build
```

```
src/
  main/        Electron main process (window, dialogs, Discord Rich Presence)
  renderer/    UI: index.html, renderer.js (app shell), fields-table.js, feed.js, supplies.js,
               tutorial.js, translations*.js, style.css, savegame & mod readers
data/          Bundled base-game data (default crops, animals, nitrogen by soil)
Assets/        Logo and app icon
tools/         Dev scripts that regenerate the files in data/ from game files
docs/          Logo and screenshots
```

Built with [Electron](https://www.electronjs.org/), plain HTML/CSS/JavaScript and [Font Awesome](https://fontawesome.com/).

## Changelog

See [CHANGELOG.md](CHANGELOG.md) or the [Releases](https://github.com/WiktorParylak/farmer-planner/releases) page.

---

<p align="center">
  Made by Wiktor Parylak · <a href="https://farmerplanner.pl">farmerplanner.pl</a><br>
  <sub>Not affiliated with GIANTS Software. Farming Simulator is a trademark of GIANTS Software GmbH.</sub>
</p>
