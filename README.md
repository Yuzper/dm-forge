# DM Forge 🎲

A desktop companion app for Dungeon Masters. Every campaign gets a wiki and a
session log, and you switch on the rest per campaign: maps, a players' screen,
rules and combat, random tables, DM notes, webs, a timeline, clocks, a
soundboard and a player portal.

## The baseline

These are always on, in every campaign.

- **Campaign Wiki**: articles for characters, locations, factions, items,
  quests, lore and more, each with typed details (Vitality, Attitude, Leader…)
  that also become tags.
- **Linking as you write**: `[[Article Title]]` links an article, `\\` links a
  session, and capitalised names you type are offered as links. Articles show
  what links to them.
- **Sessions**: numbered sessions in arcs, sessions you're still preparing, and
  scenes: rich-text pages for read-aloud text, encounters, puzzles or handouts.
  Each session keeps running notes.
- **Campaign hub**: the campaign's front page. Without Maps it is the *Codex*:
  the wiki's article types as chapters, the last and next session, active
  quests and what needs attention.
- **Search and workspace**: a search palette over the whole campaign,
  find-on-page, tabs, split panes, pinned items, back and forward, remappable
  shortcuts.
- **Appearance**: bases, a free accent colour, fonts, and a Classic or Journal
  design.
- **Backups**: export and import a campaign, or everything.

## Modules

Pick them when you create a campaign (*Everything*, *No maps* or *Wiki &
Sessions*, or tick them one by one), and change them any time from the
campaign's Edit dialog. Turning a module off hides it; nothing is deleted, and
turning it back on brings everything back.

| Module | What it adds |
|---|---|
| **Maps** | Session and location maps, pins, regions and drawing layers, visit layers, a battle grid, travel measuring and the map-first hub |
| **Players' screen** (needs Maps) | Show a map on a second screen for the players, with walls, fog of war and a grid; VTT map import |
| **Rules & Combat** | Game Rules (books, spells taken out, home brew classes, subclasses, species, backgrounds, feats and spells, previous rulings), 5e stat blocks, creature variants, item blocks, `@@` spell links and cards, the SRD bestiary (2014 or 2024, by the campaign's system), the combat tracker and encounter balance |
| **Random Tables** | Loot and random tables, loot on characters, creatures and pins, loot rolling |
| **DM Notes** | A private notebook with folders, and a notes page for every session |
| **Webs** | Family trees, hierarchies, flows and networks, linked back to articles |
| **Timeline** | The campaign calendar, in-world dates on articles and sessions, and the full-history timeline |
| **Clocks** | Progress clocks on articles and on the hub |
| **Soundboard** | A sound library, boards linked to sessions, `%%` sound links |
| **Player Portal** | The Players page, per-page and per-field visibility, DM-only text, items given to players, and the player portal (`portal-server/`) where each player signs in to read what you share, keep notes and build their character (the builder needs Rules & Combat). See [PUBLISHING.md](PUBLISHING.md) |

## Tech Stack

| Layer | Technology |
|---|---|
| Desktop shell | Electron 29 |
| UI framework | React 19 + TypeScript 5 |
| Build tool | electron-vite (app) + Vite (player viewer) |
| Packaging | electron-builder, electron-updater |
| Database | SQLite via better-sqlite3 (WAL) |
| Rich text | TipTap 2 + custom marks/extensions |
| State | Zustand (split shared / per-pane stores) |
| Graphs & layout | ReactFlow, dagre, d3-force |
| Icons | Lucide React |

The app builds to four targets: the Electron **main** process, the **preload**
bridge, the **renderer** (the DM-facing React app), and a standalone **player
viewer** — a plain web app with no Electron and no `window.api`, bundled into
the installer and uploaded to the player portal on each push.

## Setup

### Prerequisites

- **Node.js 18+** — [nodejs.org](https://nodejs.org)
- **Python** (for native module compilation) — usually pre-installed on macOS/Linux; on Windows install via [python.org](https://python.org) or `winget install Python.Python.3`
- **Visual Studio Build Tools** (Windows only) — run `npm install --global windows-build-tools` as admin

### Install & Run

```bash
# 1. Install dependencies
npm install

# 2. Start in development mode
npm run dev
```

The app window will open automatically.

### Build for Distribution

```bash
# Builds the app and the player viewer, then packages for your platform
npm run package
```

Output will be in the `dist/` folder.

## Getting Started

1. **Create a campaign.** On the Campaigns screen click **New Campaign**, give
   it a name and system, and choose its modules.
2. **Write the world.** Open **Wiki** and create articles. Type `[[` to link
   them as you go.
3. **Run sessions.** Open **Sessions**, create one, and add scenes, or, with
   Maps on, import maps and place pins. Plan ahead with sessions in prep and
   number them when you play them.
4. **Find anything.** The search palette (Ctrl+K by default) searches the whole
   campaign.

## Data Storage

All your data is stored locally on your machine:
- **Database**: `%APPDATA%/dm-forge/dmforge.db` (Windows) or `~/Library/Application Support/dm-forge/dmforge.db` (macOS) or `~/.config/dm-forge/dmforge.db` (Linux)
- **Images and sounds**: the same directory, in `images/` and `sounds/`

Your campaigns stay on your machine. The app checks GitHub for updates, and
Player Portal sends each player's bundle only to the portal server you set up.

## Development Notes

### Project Structure

```
dm-forge/
├── electron/
│   ├── main/
│   │   ├── index.ts            # Startup: menu → window → DB → register IPC
│   │   ├── db.ts               # SQLite schema + column migrations
│   │   ├── defaults.ts         # Seed creatures, loot tables, sound library
│   │   ├── window.ts  appMenu.ts  menu.ts  contextMenu.ts  updater.ts  vtt.ts
│   │   ├── relationsSync.ts    # Derives each campaign's auto "territory web"
│   │   └── ipc/                # One module per domain, each `register*IPC()`
│   │       ├── campaigns.ts  sessions.ts  maps.ts  articles.ts
│   │       ├── combat.ts  dmNotes.ts  lootTables.ts  relations.ts
│   │       ├── sounds.ts  clocks.ts  players.ts  search.ts
│   │       ├── files.ts  backup.ts
│   │       ├── publish.ts      # Per-player projection + preview-as-player
│   │       └── publishCore.ts  # Pure projection (no electron/db)
│   └── preload/index.ts        # contextBridge → window.api
├── shared/                     # Code used by both main and renderer (article tracks)
├── src/                        # Renderer (DM-facing app)
│   ├── App.tsx                 # Pane layout, floating widgets, backgrounds
│   ├── types/index.ts          # Shared types incl. the window.api surface
│   ├── modules/                # The module registry and its hooks
│   ├── store/
│   │   ├── store.ts            # The merged `useStore` hook over both slices
│   │   ├── shared.ts           # Campaign-wide state (campaigns, articles, …)
│   │   ├── pane.ts             # Per-pane state: view, tabs, back/forward
│   │   ├── location.ts         # A Location = where a tab points, stored by id
│   │   ├── paneRegistry.ts     workspacePersist.ts
│   ├── context/                # MapContext, PaneContext (active-pane routing)
│   ├── pages/                  # One per `view`
│   │   ├── CampaignsPage.tsx   CampaignDetailPage.tsx  SessionPage.tsx
│   │   ├── WikiPage.tsx        DMNotesPage.tsx         LootTablesPage.tsx
│   │   └── RelationsPage.tsx   TimelinePage.tsx        SoundboardPage.tsx
│   ├── components/
│   │   ├── PaneView.tsx  TabStrip.tsx  PaneSplitter.tsx   # Workspace shell
│   │   ├── ModuleOffPage.tsx                              # A tab into a module that's off
│   │   ├── RichEditor.tsx                                 # TipTap toolbar + editor
│   │   ├── WikiLinkExtension.ts  WikiAutolinkExtension.ts
│   │   ├── SessionLinkExtension.ts  SpellLinkExtension.tsx  DmOnlyMark.ts
│   │   ├── MapCanvas.tsx  POIPanel.tsx  POIList.tsx
│   │   ├── CombatPanel.tsx  EncounterBalance.tsx  StatBlockEditor.tsx
│   │   ├── SoundboardWidget.tsx  GlobalSearch.tsx  SettingsModal.tsx
│   │   ├── map/                # POI markers, shape layers, measure, travel
│   │   ├── wiki/               # ArticleEditor, graph view, relations panel
│   │   ├── relations/          # ReactFlow relation-web canvas + modals
│   │   ├── campaign/           # Hubs (Codex, map hub), module picker, sessions view
│   │   ├── clocks/  sidebar/  settings/  vtt/
│   ├── constants/              # POI & article types, themes, sections, hints
│   ├── hooks/                  # Map viewport/shapes/measure, tabs, menus
│   ├── utils/                  # Geometry, travel, encounter budget, timeline
│   ├── data/                   # Spells and monsters 2014/2024, loot, sounds
│   └── index.css               # Theme tokens + global styles
├── viewer/                     # Player web app the portal serves (no Electron)
│   ├── src/App.tsx  MapView.tsx  GraphView.tsx  StatBlock.tsx
│   ├── src/portal.ts           # Sign-in, bundle, notes and builds via the portal API
│   └── vite.config.ts          # Builds to dist-viewer/
├── docs/                       # Design plans (modules, player pages, tabs & menus)
├── electron.vite.config.ts
└── package.json
```

### Architecture Notes

**Modules.** `src/modules/registry.ts` lists the modules; a campaign stores its
choices in `campaigns.modules` (JSON, where only an explicit `false` is off).
Read them with `useModules()` in React and `moduleOnNow()` elsewhere; section
lists come through `useNavSections()`. Off means hidden: data, IPC handlers and
background upkeep all keep running. Editor marks (spell, sound, DM-only links)
stay registered whatever the modules, because TipTap drops a document holding
an unknown mark. The plan and its decisions are in `docs/modules-feasibility.md`.

**Store split.** `useStore` is one hook over two Zustand stores: `shared.ts` holds
campaign-wide state (campaigns, sessions, arcs, the article index, players and
visibility grants, soundboard, appearance), while `pane.ts` holds what *one* view
of the campaign is showing (current view, tabs with their own back/forward stacks,
current article/map/POI). `store.ts` routes writes to the correct side and caches
merged snapshots per pane. Rule of thumb: if two panes could legitimately disagree
about a value, it belongs on the pane. Components subscribe with a selector or
`useStorePick('a', 'b')`; there is no bare `useStore()`, which would re-render
on every store write.

**Workspace.** `App.tsx` renders one or two panes; each `PaneView` is a tab strip
plus the page its active tab points at. Tabs store a `Location` by id rather than
an embedded row, so a persisted tab never holds a stale or deleted entity — labels
and icons resolve at render time from the shared caches.

**Articles are the source of truth.** Maps hang off articles, and sessions *attach*
article-maps (optionally scoped to a visit layer) rather than owning them.

**Publishing.** `publish.ts` projects one bundle per player: each player's redacted
corpus is projected first, and tags and backlinks are derived from *that* corpus
only — never the DM master. Modules that are off are left out of every bundle.
`portal.ts` pushes those bundles to the player portal (`portal-server/`), which
hands each signed-in player only their own. See [PUBLISHING.md](PUBLISHING.md).

### Adding a Module

Add its id to `ModuleId` and an entry to `MODULES` in `src/modules/registry.ts`
(with `section` if it has a page, and `requires` for a hard dependency). Then gate
its entry points with `useModules().isOn(id)`: hub panels go through
`HUB_PANEL_MODULE` in `components/campaign/HubPanels.tsx`, and hint lines through
`needs()` in `constants/hints.tsx`.

### Adding New POI Types

In `src/constants/POITypes.ts`, add an entry to `POI_TYPE_LIST` (value, label, icon,
colour) and to `TYPE_ORDER`, then add the value to the `POIType` union in
`src/types/index.ts`.

### Adding New Article Types

In `src/components/wiki/wikiConstants.tsx`, add an entry to `ARTICLE_TYPES` (with
its plural), add the value to the `ArticleType` union in `src/types/index.ts`, and
give it a colour in `src/constants/articleTypes.ts`.
