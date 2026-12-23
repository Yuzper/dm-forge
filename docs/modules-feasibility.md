# Campaign Modules — Feasibility Analysis

*2026-11-18 · All six stages (0–5) implemented on branch `campaign-modules`:
foundation, section modules, embedded slots, Maps, the Codex hub, and Player
Pages with polish*

**The request.** Some users only use part of DM Forge. The goal is a fixed
**baseline (Wiki + Sessions)**, with every other feature a **module** that can
be switched on or off **per campaign**.

**Decisions already made**

- **Baseline** is strictly Wiki + Sessions. **Maps is a module.**
- Stat blocks, spells, item blocks, the combat tracker and encounter balance
  form **one "Rules & Combat" module**.
- The approach is an **internal module registry**: one app bundle, and each
  feature registers what it adds to the UI. There is no plugin system and no
  lazy loading. Code-splitting was declined before, and this design doesn't
  need it.
- The five follow-up design questions are settled too (§7). Among them: a
  **wiki-first hub for campaigns without Maps is in scope**.

---

## 1. Verdict

**Feasible. It is a medium-sized refactor with low data risk, and it can ship
in stages.**

Four things make it easier than the app's size (~58k lines) suggests:

1. **The data model doesn't need splitting.** A module that is off is
   *hidden*, not removed, so its tables stay where they are. The whole
   storage change is one nullable column on `campaigns`.
2. **The section entry points are already centralised.**
   `src/constants/sections.ts` (`NAV_ITEMS`) feeds the sidebar, the rail, the
   classic hub dock and the map-hub dock. Those are three consumers, and all
   of them already map over a list.
3. **"All modules on" is exactly today's app.** Existing campaigns default to
   all-on, so every stage can be merged with no visible change for current
   users. That also gives a clean way to verify each stage.
4. **Backups need no work.** Backup import copies `campaigns` columns
   generically (`insertRow` in `electron/main/ipc/backup.ts` intersects source
   and destination columns). A new `modules` column therefore travels with
   exports. Older backups import with it NULL, which means all-on.

The hard parts are contained and well understood:

- **`ArticleEditor.tsx` (1,464 lines)** imports about ten feature sections
  directly, and it keeps their fields (stat block, variants, item block, loot)
  in its own single save path.
- **Taking Maps out of Sessions.** A session's tab row is maps *and* text
  scenes, and both live in the `maps` table.
- **One verified data-loss trap in the rich-text editor** (see §5.1). It is
  easy to avoid once it's known about.

**Rough effort: about 3 weeks of focused work (13–19 working days)**, in six
stages. That includes the new wiki-first hub. Each stage can be merged on its
own (§6).

---

## 2. Module list

Line counts are approximate and cover the files that belong mainly to each
module.

| Module | What it covers | Lines | Requires | Adds extra UI when these are also on |
|---|---|---:|---|---|
| **Core: Wiki** | Articles of every type (including quests, creatures as lore), wiki graph, tags, backlinks, `[[links]]`, geography (Within / contains), Active quests hub panel | ~6.7k | — | — |
| **Core: Sessions** | Sessions list, arcs, session notes, **text scenes**, session links | ~2.1k | — | — |
| **Maps** | Session maps, location-article maps, campaign world map / map hub, pins, shapes and regions, visit layers, travel measure, party trail card, map search results | ~8.6k | — | Rules & Combat, Random Tables, Player Pages, Table |
| **Table / VTT** | Cast window, walls / fog, grid calibration, VTT import | ~3.3k | **Maps** | — |
| **Rules & Combat** | Stat blocks (character, PC, creature variants), item stat blocks, spell links and cards, stat-block overlay windows, CR/XP, combat tracker, encounter balance | ~3.4k + data | — (the combat tracker needs Maps) | Maps, Random Tables |
| **Random Tables** | Random Tables page, loot sections on articles and pins, loot rolling | ~1.5k | — | Maps, Rules & Combat |
| **DM Notes** | DM Notes page, notes search group | ~1.3k | — | — |
| **Webs** | Webs page, the article Connections / Affiliations / Member count sections, "Show in web" | ~5.4k | — | — |
| **Timeline** | Timeline page, chronology audit, calendar and eras, in-world dates on sessions, the article Dates section and derived ages | ~3.4k | — | Player Pages (date visibility) |
| **Soundboard** | Soundboard page, floating widget, sound links in text, per-session default board | ~2.5k | — | — |
| **Clocks** | Clock sections on articles, Ticking clocks hub panel | ~0.3k | — | — |
| **Player Pages** | Players manager, publishing, audience / track-visibility controls, DM-only toolbar button | ~3.0k | — | Maps (pin / shape / layer visibility), Timeline |

Only one dependency is hard: **Table needs Maps**, because it has nothing to
show without one.

Everything else is an integration. The extra UI appears only when both modules
are on. For example, the combat tracker is a pin type, so it appears only when
Rules & Combat and Maps are both on. Without Maps, Rules & Combat still gives
stat blocks and spells in the wiki.

---

## 3. How it would work

### 3.1 Storage

```sql
ALTER TABLE campaigns ADD COLUMN modules TEXT   -- JSON {"maps":true,"webs":false,…}; NULL = all on
```

- **Upgrading changes nothing.** Every existing campaign stays all-on.
- **Missing keys count as on.** A module added in a later version shows up in
  old campaigns instead of hiding silently. New campaigns get an explicit
  object from the creation dialog.
- **No new IPC is needed.** `campaigns:update` already writes any field it is
  given.

### 3.2 What "off" means: hide, never delete

- **The data stays.** Rows, files and links are kept. Turning a module back
  on brings everything back exactly as it was.
- **IPC handlers stay registered.** Core code calls into module tables, and
  text scenes go through the maps IPC.
- **Background upkeep keeps running whatever the module state** (§5.3).
  Otherwise re-enabling a module would turn up stale data.
- **Backup always includes everything.**

### 3.3 The registry

A new folder, `src/modules/`, holds one definition per module plus a hook that
reads the current campaign's state:

```ts
interface ModuleDef {
  id: ModuleId
  label: string; description: string; icon: LucideIcon
  requires?: ModuleId[]                 // hard deps — Table → Maps
  section?: { view: SectionView; page: ComponentType }   // nav + PaneView route
  articleSections?: ArticleSlot[]       // { slot, types?, order, Component }
  hubPanels?: HubPanelDef[]             // classic hub + map-hub toolbar
  editorTriggers?: EditorTriggerDef[]   // popovers / toolbar buttons (NOT schema — §5.1)
  contextMenu?: MenuContribution[]      // "Show in web", "Open stat block"
  searchGroups?: SearchGroupKind[]      // hides "DM notes" / "Map pins" groups
}

useModules()            // → { on(id): boolean, list: ModuleDef[] }  (honours `requires`)
```

Today a section is defined in about **seven places**:

- `sections.ts`
- the `Location` union in `location.ts`
- the `View` type in `pane.ts`
- the `PaneView` switch
- `IN_CAMPAIGN_VIEWS` in `Sidebar.tsx`
- `LOCATION_TYPES` in `workspacePersist.ts`
- the hub's count calls

The registry brings these together, which is worthwhile even apart from the
toggles. The `Location` / `View` *types* still list every section, so
persisted tabs keep validating (§5.6).

**How Stage 1 actually split it.** The registry holds only data about
*modules*. Each section's own details (label, short dock label, icon, which hub
count it shows) live once in `constants/sections.ts`, and `useNavSections()`
filters that list by module. Page routes stay in `PaneView`: putting page
components into the registry would create an import cycle, because pages
import the hooks that read the registry. The hand-kept lists are gone:

- `IN_CAMPAIGN_VIEWS` in `Sidebar.tsx` became `view !== 'campaigns'`.
- `LOCATION_TYPES` is one exported list in `location.ts`, with a compile-time
  check that it covers every `Location` type.
- The two docks' count tables and the map hub's short labels moved into
  `sections.ts`.

**Moving files physically into `src/modules/<id>/` is optional.** It churns
git history and conflicts with any open branch. The recommendation is to build
the registry and gates first, and move files only when they're touched anyway.

### 3.4 Where you toggle it

- **New-campaign dialog:** every module is ticked by default. Presets
  (*Everything*, *Wiki & Sessions only*, *Custom*) are one click away for
  trimming. This sits next to the existing **System** field, which
  already turns off monster seeding for "Other". Choosing "Other" could
  pre-untick Rules & Combat.
- **Campaign edit modal:** a Modules section. Turning a module off shows what
  will be hidden and states that nothing is deleted.

---

## 4. Where each module needs gates

These are the places that render or open a module's UI from outside the
module.

| Module | Gates needed |
|---|---|
| **Maps** | `SessionPage` tab row: show text scenes only and hide Import Map, VTT import and Attach-from-wiki. `CampaignDetailPage`: show the new wiki-first hub (§5.5) instead of the map hub. `MapHub` dock. `ArticleEditor` `hasMap` → `LocationMapSection`. `Sidebar`: `POIList` in session view and `SidebarPartyCard`. `GlobalSearch` "Map pins" group. Map items in context menus. |
| **Table / VTT** | `CastMapButton` (in both map toolbars), the `SidebarFooter` Tv button, the `TableCastPanel` mount in `App.tsx`, the Walls tool in `MapToolbar`, the VTT import buttons, grid calibration |
| **Rules & Combat** | `ArticleEditor`: stat block, variants, item block and CR (`STATBLOCK_TYPES`, `hasItemBlock`, creature section). `RichEditor` spell popover trigger. `StatBlockOverlay` mounts. "Open stat block" in `useContextMenu`. The `combat` pin type in `POIPanel` and the POI type picker. Monster seeding on campaign create. |
| **Random Tables** | Nav and page. `POIPanel` loot section. `ArticleEditor` loot (`LOOT_TYPES`). Combat creature loot rolls. |
| **DM Notes** | Nav and page. `GlobalSearch` "DM notes" group. The hub count. |
| **Webs** | Nav and page. `ArticleEditor`: `RelationWebsSection`, `ArticleRelationsPanel`, `AffiliationsSection`, `MemberCountSection`, the `#web` tag chips (`memberWebs`) and the open-web jump (`openWeb`). "Show in web" in context menus. |
| **Timeline** | Nav and page. In-world date picker in `SessionsView` and `InWorldDateHeader` in `SessionPage`. `ArticleEditor` `TimelineDatesSection` and derived ages. Calendar and eras settings. |
| **Soundboard** | Nav and page. The `SoundboardWidget` mount in `App.tsx`. `RichEditor` sound popover trigger. Session default-board picker. |
| **Clocks** | `ArticleEditor` `ClocksSection`. `ClocksPanel` in the classic hub and the map-hub toolbar. |
| **Player Pages** | The Players button on both hubs. `AudienceControl` in the article header. Track-visibility eyes (`renderVis`). The DM-only toolbar button. Visibility rows in map popups, shapes and layers. |

**Gating `ArticleEditor` in place is easy. Extracting from it is not.** The
module fields are held in one `pendingRef` and saved together on unmount. Two
steps are recommended:

1. **First,** wrap each section in `on('…') && …` and leave the state where it
   is.
2. **Later, optionally,** move to a slot API where each section declares its
   own fields, such as `{ fields: ['statblock','item_block'], Component }`.

Step 1 delivers the feature. Step 2 is a cleanup.

---

## 5. Risks and gotchas

### 5.1 Never unregister a TipTap extension (verified data-loss trap)

**The trap.** It is tempting to make "Soundboard off" or "Rules off" drop the
`soundLink` / `spellLink` mark from `RichEditor`. In `@tiptap/core` 2.27.2,
loading a document that contains a mark the schema doesn't know fails
`nodeFromJSON`. TipTap then logs a warning and **falls back to an empty
document** (`createNodeFromContent`, `dist/index.js:1996–2003`). The next
autosave would write that empty document over the article.

**Rule:** register every extension, always. Modules gate only the *insertion*
UI: popover triggers and toolbar buttons. Existing marks keep rendering. They
can render inert, as plain styled text, when their module is off.

`DmOnly` / `DmOnlyBlock` follow the same rule under Player Pages.

### 5.2 Text scenes live in the `maps` table

**The issue.** Mapless scenes are `maps` rows with `image_path = ''`.

**What that means for Maps-off:**

- It filters on `image_path`, not on the table.
- The maps IPC stays registered.
- `createScene` stays core.
- A session holding only image maps shows its empty state and offers "New
  Scene".

### 5.3 Background upkeep must ignore module state

These jobs write module data from core code paths:

- Territory-web sync: at startup in `index.ts`, and on article save and delete
  in `articles.ts`.
- Hierarchy and leader sync, in `relations.ts` and `articles.ts`.
- **Every new session creates a DM-notes page** in the system group
  (`sessions.ts:41–57`).

**Recommendation:** keep all of them running whatever the module state, so
turning a module back on finds current data.

### 5.4 Core logic that lives in module files

**Geography is wiki core, but it lives in the Webs IPC.** The geography
handler (`articles:get-geography`) sits in `electron/main/ipc/relations.ts`,
yet it reads only the `Within` track and doesn't touch webs at all.

**Recommendation:** move it to `articles.ts`, so nobody "turns it off with
Webs" later by mistake. Other cases like this will turn up during the work.

### 5.5 A wiki-first hub for campaigns without Maps (in scope)

**What happens today.** When the campaign has no world map, the hub falls back
to the classic layout. With Maps and Clocks both off, that layout is a header,
Active quests and the nav dock. It works, but it looks sparse.

**Decision:** build a proper wiki-first hub as part of this work. It shows
whenever Maps is off. The classic layout stays the fallback for campaigns that
have Maps on but no world map yet.

**Building blocks that already exist:**

- Active quests (`ActiveQuestsPanel`).
- Ticking clocks, when Clocks is on.
- The "recently updated", "articles by type" and "needs attention" panels.
  They moved from the hub into `WikiPage`, so they can be reused.
- The sessions list, for a "last session / next session" strip.
- The registry-driven nav dock.

**Approach:** start with HTML mockups for you to choose from, as was done for
the map hub, then build the chosen one. The hub should pull its panels from
the registry's `hubPanels`, so a module that is off drops its panel without
special cases.

**Built (stage 4): the Codex** (mockup B of three in `wikihub-mockups.html`;
`src/components/campaign/CodexHub.tsx`). The wiki is the front of the book: a
search field that opens the search palette, the latest edits as chips, then
the article types as chapters (count plus the two latest entries; a chapter
opens the wiki filtered to that type). A margin column holds "In play" (last
session, next prep session), active quests, ticking clocks and a "needs
attention" link that opens the wiki in that mode. The other sections are a
row of links at the foot. It respects the wiki list's hidden types. Panels go
through `HUB_PANEL_MODULE` / `effectiveHubPanels` in `HubPanels.tsx` (a table
next to the panels rather than a registry field, so the registry stays free of
UI types), and the foot row through `useNavSections`. It has its own floating
hint (`codex-hub`), because the map hub's hint talks about the world map.

### 5.6 Tabs, pinned items and links that point into a disabled module

**The issue.** Persisted tabs (`workspacePersist`) and pinned sidebar items
store `Location`s. A tab on `{type:'timeline'}` stays valid by type after the
Timeline module is turned off.

**Fix:** `PaneView` renders a small "Timeline is off for this campaign · Turn
on" placeholder instead of the page. Dropping the tab would lose the user's
layout, so it should stay. Sound and spell links in text go inert, as in
§5.1.

### 5.7 App-level pieces that reach across campaigns

| Piece | Recommendation |
|---|---|
| Sound library | Stays app-wide. |
| Settings → Maps & Screen tab | Stays visible: these are app preferences. |
| `SoundboardWidget` | Deliberately keeps playing across the campaign. On switching into a campaign with Soundboard off, the music **fades out and stops**: the widget is hidden there, so nothing could stop it otherwise. |
| `TableCastPanel` (App-level) | Hides when the current campaign has Maps or Table off. Like the soundboard, a cast would then have nothing left to stop it, so entering such a campaign also blanks the players' screen and closes the table window (built in stage 3). |

### 5.8 Player site export: modules that are off are left out

**Decision:** publishing applies the campaign's module set. Players get only
what the DM can currently see in the app.

**What that affects.** The export carries three things that belong to modules:

| Module off | Left out of the published site |
|---|---|
| Maps | World maps, with their pins and shapes |
| Timeline | Date tracks and `Timeline_Milestones` on articles |
| Rules & Combat | The player's own PC stat block |

Webs, clocks, loot, sounds and DM notes are never published, so they need
nothing.

**Where it goes.** The filter goes in `publish.ts`, which passes the module set
into the projection, so `publishCore.ts` stays pure. Visibility grants for
hidden content stay in the database untouched, so turning the module back on
restores exactly what was granted.

**Telling the DM.** The publish dialog gets one line per module that is off,
for example "Maps is off for this campaign, so world maps won't be
published". That way content doesn't vanish from players' view without a
word.

### 5.9 Player Portal replaces Player Pages (2026-12-02)

The `player-portal` branch was merged after the modules work. The portal
replaced the static site export entirely, so the `players` module now means the
portal. The id stays `players` (it is stored in `campaigns.modules`); the label
is **Player Portal**.

| Owned by | What |
|---|---|
| Player Portal (`players`) | The Players tab of Campaign settings (a settings tab left on it shows the module-off placeholder), audience pills and track eyes, the DM-only toolbar button, pin/region audience rows, "Given to" on item articles, "Written by" player notes on PC pages |
| Rules & Combat (`rules`) | The Game Rules tab of Campaign settings (same placement rules as Players), the Rulings page (sidebar row, hub docks, Codex foot row), the Party card on the Players tab, the build panel on PC pages (it needs Player Portal too), the bestiary picker |

**What a push leaves out** (§5.8, now in `projectPlayers`):

| Module off | Left out of every player's bundle |
|---|---|
| Maps | World maps, with their pins and shapes |
| Timeline | Date tracks and `Timeline_Milestones` |
| Rules & Combat | The PC stat block, item stats of held items, the character builder (`bundle.rules = null`) and the rulings |

Given items still ship with Rules & Combat off (the item pages and the list);
only their stat blocks are dropped. Builds, notes and rulings stay on the
server and in DM Forge, so turning the module back on restores them. The
Players page's Portal card says what is left out, one line per module.

**Built (stage 5).** `publishModules()` in `publish.ts` reads the campaign's
modules (only an explicit `false` is off, as in the registry). With Maps off
it passes no world maps; Timeline and Rules & Combat go into
`buildPlayerBundle` as `PublishModules`, which drops date fields
(`isDateTrack`, the `_Date` rule now named in `shared/tracks.ts`), milestones
and the PC stat block. Preview runs the same code, so it stays exact. The
notice lines live in `PlayersManager` (`LEFT_OUT`).

### 5.9 Verification without a test suite

**"All modules on must be a no-op."** That property makes a differential check
against `HEAD` straightforward: drive the same flows and compare the rendered
UI and state.

Two extra checks are needed:

- **All-off sweep:** every page, the article editor for each article type,
  the session page and the hub, with no module UI leaking.
- **Toggle round-trip:** create data, turn the module off, edit around it,
  turn it back on, and confirm the data is intact.

The round-trip especially covers §5.1 and §5.3.

---

## 6. Stages

Each stage merges with no visible change for existing campaigns, because they
are all-on.

| # | Stage | Contents | Size |
|---|---|---|---|
| 0 | **Foundation** ✓ | `modules` column and migration, `src/modules/` registry, `useModules()`, `requires` handling, Modules section in the campaign edit modal and the creation dialog, `PaneView` placeholder for disabled sections | S (1–2 days) |
| 1 | **Section modules** ✓ | DM Notes, Random Tables, Webs, Timeline and Soundboard become registry-driven: nav, rail, both hub docks, routes, search groups, hub counts | M (2–3 days) |
| 2 | **Embedded slots** ✓ | `ArticleEditor` sections (gated in place), hub panels, `RichEditor` triggers, context-menu items, session date / default-board controls. Rules & Combat lands here. Clocks and the Soundboard fade-out were pulled in from stage 5, because they live in the same files. | M–L (3–4 days) |
| 3 | **Maps** ✓ | Scene-only sessions, location-article maps, sidebar POI list and party card, map search. Table / VTT, combat pins, pin loot and map visibility become sub-gates. With Rules & Combat off, an existing combat pin opens as an ordinary pin (its encounter stays in the database). | L (3–5 days) |
| 4 | **Wiki-first hub** ✓ | Mockups to choose from, then the hub for campaigns with Maps off, built from registry hub panels (§5.5). The Codex was chosen. | M (2–3 days) |
| 5 | **Player Pages, polish** ✓ | The last module, the publish filter and its notice (§5.8), empty states and hints for trimmed campaigns, creation presets (a "No maps" preset was added), README | S–M (2 days) |

### 6.1 Clean-ups and optimisations along the way

Each stage also cleans up the code it touches anyway: complexity, wasted work,
and leftovers from earlier designs. Anything bigger is decided when its stage
starts.

| Stage | Finding | Change | Status |
|---|---|---|---|
| 0 | Migrations in `db.ts` ran `PRAGMA table_info` 17 times (`maps` 3×, `sessions` 2×), one if-block per column | One cached `addColumn` helper that returns true when it added the column, for one-time backfills. The migration section went from 214 lines to 115. | Done |
| 0 | **Latent bug:** on a very old database (`maps.session_id NOT NULL`), the maps rebuild ran *after* `content`, `map_scale`, `grid`, `animation_path` and `campaign_id` were added, and recreated the table without them until the next launch | The rebuild now runs before any maps column is added | Done |
| 0 | The New and Edit campaign dialogs were two copies of the same form | One `CampaignFormModal` with the module picker | Done |
| 0 | The name placeholder was re-rolled on every render | Picked once per dialog | Done |
| 1 | Every section "accent" resolves to the same accent colour (`resolveSections` in `themes.ts`), so `SECTION_ACCENTS`, `applySectionAccents` and the `accent` field on nav items are leftovers from per-section colours | Use the accent variables directly and drop the plumbing (18 uses). Some pages append hex alpha (`${accent}22`), which is why it was kept as a hex record; those become `color-mix(in srgb, var(--gold) 13%, transparent)`, as `NavRow` already does. | Done: `SECTION_ACCENTS`, `applySectionAccents`, `resolveSections` and the `--section-*` variables are gone |
| 1 | Opening the hub fetches six **full lists** (articles, notes pages, loot tables, webs, boards, maps) only to count them | One `campaigns:get-overview` IPC running `COUNT(*)` queries. The hub's loot-table fetch also seeded the default tables for a campaign without any; the overview keeps that. | Done |
| 1 | **Latent bug:** both hub docks pass `"var(--gold)"` for Sessions and appended hex alpha to it (`var(--gold)18`), which is invalid CSS, so the Sessions card never got its icon tint or hover border | Fixed by the `color-mix()` change | Done |
| 1 | A section is defined in about seven places (§3.3) | One section list plus the registry (see §3.3 for how it split) | Done |
| 1 | Search ran every query and the UI showed every group | The search IPC takes `skip`, so DM-notes and map-pin queries don't run when their module is off; the placeholder text follows too | Done |
| 3–5 | Left visible by Stage 1, as planned: with Maps off the hub still offers "Import Map"; the hints text mentions DM notes and map pins | Stages 3–4 and 5 | Ticking clocks: done in Stage 2. Import Map: done in Stage 3 (the world-map panel goes with Maps; the classic hub stands in until the stage 4 hub). Hints: done in Stage 5. |
| 2 | 64 casts like `(article as any).substeps` and `(currentCampaign as any)?.timeline_base_year` on fields the types already declare | Remove them in the files the stage touches | Done in the Stage 2 files: `SessionExt` and every stale cast in `ArticleEditor`, `ArticleRelationsPanel`, `SessionsView`, `SessionPage` and `useArticleHoverCard`. Three APIs those used (`getArticleMemberCount`, `getArticleAffiliations`, `getArticleGeography`) were missing from the `window.api` type and are declared now. |
| 2 | Geography lives in the Webs IPC (§5.4) | Move it to `articles.ts` | Done |
| 2 | Item Type and Rarity are owned by the Item Stats block, so hiding it with Rules & Combat off would leave no way to set them | With Rules off they edit as ordinary Details fields | Done |
| 2 | The item hover card is built from the Item Stats block | With Rules off, items get the ordinary article preview card | Done |
| 2 | **Latent bug:** the map hub rendered the Quests and Clocks overlays from saved "open" state, even after the panel was hidden through Customise | Overlays render only for available panels | Done |
| 2 | **Stale, and wrong for later years:** session in-world dates printed "Day N, Year <base year>" for every day, while the timeline, picker and party card use the campaign calendar | Session header and edit dialog use `formatCalendarDay`, e.g. "11 Fall 1307". The one visible change in the Stage 2 sweep. | Done |
| 2 | Article pages fetched relation webs and master loot tables (which also seeds defaults) whatever the campaign used | Skipped while Webs / Random Tables are off | Done |
| 2 | Spell and sound marks must stay in the editor schema (§5.1) | Only the `@@` / `%%` popovers, sound playback and spell cards are gated. The marks stay registered, and the placeholders and link-macro hint list only the macros that work. | Done |
| 3 | `MapCanvas` (908 lines) and `HubWorldMap` (1,021 lines) share 24 imports and wire the same tools (shapes, measure, walls, viewport, Contents) twice | Evaluate one shared canvas core with a session/hub mode. It is large, so decide at the start of stage 3. | **Decided: not now.** The shared logic already lives in hooks (`useMapViewport`, `useMapShapes`, `useMapWalls`, `useMapMeasure`, `useShapeDrawing`) and shared parts (`MapToolbar`, `MapContentsPanel`, `MapShapeLayer`, `CastMapButton`). What is left is wiring each surface does differently: the store-backed session/article map with visits, `POIPanel` and the wall editor, against the hub's map tabs, pin popups and edit modals. Merging would rewrite about 1,900 lines of the busiest UI for little gain, and the module gates are a few lines in each. |
| 3 | `POIPanel` looked up a pin's linked article, and its loot links, in the pane's wiki list, which follows the wiki's type filter and search. It also ran three article-list queries each time it opened, for loot suggestions | Both read the campaign's article index already in memory (`allArticles`). The master loot tables (whose fetch also seeds defaults) load only with Random Tables on. | Done |
| 3 | With Maps off a session hides its image maps, but the tab order is shared | Dragging a scene reorders the visible tabs and leaves hidden maps in their slots. A session with only image maps says how many are hidden. | Done |
| 3 | The session list's count label took `session: any` and read `attached_count`, which the `Session` type lacked | Typed, and with Maps off it counts scenes only ("2 scenes", "No scenes") | Done |
| 3 | Replacing a session map's picture re-implemented the store's `updateMap` | Calls `updateMap` | Done |
| 3 | With Table off the canvases still fetched every wall, only for the cast button | Walls load only with Table on | Done |
| 4 | Each hub special-cased its module panels (`worldMap` with Maps, `clocks` with Clocks) by hand, in two places | One table, `HUB_PANEL_MODULE`, and `effectiveHubPanels()` feed every hub and the Customise menu | Done |
| 4 | **Latent bug:** the Customise menu drew its divider before whatever item came second. With World map hidden it split Active quests from Ticking clocks | The divider follows World map only | Done |
| 4 | The sidebar's search row always said "Ctrl+K", although the shortcut is remappable, and promised map pins with Maps off | Shows the bound shortcut; its tooltip follows DM Notes and Maps | Done |
| 4 | The wiki's "needs attention" mode switched itself off before the health check answered, so it couldn't be opened from outside | It switches off only once the check has answered with nothing; the hub opens it through a one-shot store request | Done |
| — | 77 components called `useStore()` with no selector, so each re-rendered on every store change; App was one, so every write re-rendered the whole app | Measured first (render counts per component, from a build with a DevTools hook): typing was the bigger cost. Done after the modules commit: every call site uses `useStorePick('a', 'b')` (shallow) and the bare `useStore()` is gone; the article body and session notes hold their text in a ref; RichEditor memoises the options TipTap compares and renders the toolbar from a `useEditorState` subscription instead of on every transaction. Renders typing 30 characters: article 9,049 → 903, session notes 3,092 → 163; opening a session 728 → 241. Per keystroke: article 5.7 → 2.0 ms, notes 3.2 → 2.0 ms. | Done |
| 5 | `README.md` still describes the early app (maps, pins and a wiki) | Rewrite it around the baseline and the module list | Done: baseline, module table, getting started, data and privacy, the modules architecture note and "Adding a module". The old roadmap list was dropped: most of it has shipped. |
| 5 | Hints named features whatever the campaign had (`@@`, `%%`, map pins, combat, loot), the session hint was all about maps, and every shortcut keycap said Ctrl+K / Ctrl+F although both are remappable | A hint line can name the modules it needs (`needs()` / `without()` in `hints.tsx`) and the widget leaves out the rest; the session hint is titled "Scenes & notes" without Maps; keycaps show the bound shortcut | Done |
| 5 | **Stale:** the map hub's hint said its panels show "recent edits, articles by type … and a session timeline"; those moved to the wiki long ago | Describes the quests and clocks panels it has | Done |
| 5 | The sessions search offered "POIs" and loaded every pin's text with Maps off; the prep prompt promised "maps, POIs, combats" and spoke of "the timeline" for the session order | The pin search goes with Maps; the prompt names what the campaign can prep | Done |
| 5 | The module picker recognised its presets by counting ticked modules | Each preset is a module state; the picker highlights whichever matches what's ticked | Done |

**Considered and skipped:** whitelisting columns in the 15
`UPDATE … SET ${key}` builders in the IPC handlers. The renderer is trusted,
and an unknown key already fails loudly. A whitelist would turn that failure
into a silent drop.

**What this doesn't change:** install size and startup. Everything still
ships in one bundle. That fits the goal, which is decluttering the UI, not
slimming the download.

---

## 7. Design decisions

Settled on 2026-11-18. No questions remain open.

| # | Question | Decision |
|---|---|---|
| 1 | Do article dates hide with Timeline? | **Yes.** The Dates section (Born / Died, Founded, event Happened / Ended), derived ages, session in-world dates, calendar and eras all hide together with the Timeline page. The data is kept. |
| 2 | Is content from modules that are off published to the player site? | **No.** Publishing follows the module set, and the publish dialog says what it left out (§5.8). |
| 3 | What does a new campaign start with? | **Everything ticked**, with presets one click away in the creation dialog (§3.4). |
| 4 | Music playing when you switch into a campaign with Soundboard off? | **It fades out and stops** (§5.7). |
| 5 | Hub with Maps off? | **A wiki-first hub is in scope**, starting from mockups (§5.5, stage 4). Built as the Codex (mockup B). |
