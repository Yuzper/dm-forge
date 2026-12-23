# Player Portal — applying the design to the code

Status: analysis only, 2026-11-30, branch `player-portal`. Nothing is built yet.
Input: the design export of 2026-11-30 (the same plan as the whiteboard artifact).
This doc maps each decision onto the existing code, answers the design's open
questions where the code or the local database can, and lists what the DM still
has to decide.

The branch is cut from `master`. Campaign modules (branch `campaign-modules`) are not
on master yet. When they merge, the portal goes behind the **Player Pages** module,
the builder and cheat sheet go behind **Rules & Combat**, and `buildPlayerBundle`
takes that branch's `modules` parameter.

---

## 1. Answers to the design's open questions

| Question | Answer | Source |
|---|---|---|
| What the current player site is built with | Vite + React static app in `viewer/`. The DM app projects one bundle per player (`publishCore.buildPlayerBundle`), encrypts it with the player's password (PBKDF2 → AES-256-GCM), and pushes the folder to GitHub Pages with git. No server. | `viewer/`, `electron/main/ipc/publish*.ts`, `docs/player-pages-plan.md` |
| Number of players | **7**, each linked to a PC article | local DB |
| Ruleset | **2014.** The one campaign ("Secrets of the Chrono-Core") has system `D&D 5e 2014`. The design assumed 2024. | `campaigns.system` |
| Classes | See §1.1 | PC stat blocks |
| Subclasses | **Not recorded anywhere.** `StatBlock.classLevels` is `{cls, level}` only. Ask the players. | |
| `spells_2024.json` structure | Flat array, 9 snake_case keys, no id, no class list. See §5.3 | `src/data/` |
| Guided vs enforced rules | **Enforced** (answered later, see §8). | DM |

### 1.1 The party (from the PC stat blocks)

| PC | Class levels | Species | Subclass (DM's answers, 2026-11-30) | Source |
|---|---|---|---|---|
| Arrow | Ranger 5 | Half-Elf | Beast Master | PHB → private pack |
| Fizzlite The Acolyte | Cleric 5 | Rock Gnome | Light Domain | PHB → private pack |
| Gerome The Gnome | Bard 5 | Rock Gnome | College of Whispers | Xanathar's → private pack |
| Grak Shieldbreaker | **Barbarian 1, then Fighter 4** | Hill Dwarf | Fighter: Monster Hunter (Unearthed Arcana); Barbarian too low for one | UA → private pack |
| Kallistra Nightingale | Warlock 5 | Tiefling (standard) | The Fiend | SRD |
| Lucien | Wizard 5 | High Elf | School of Evocation | SRD |
| Owlmert The Hermit | Druid 5 | Owlin | Circle of the Land (terrain not set yet; he picks it) | SRD; Owlin → private pack |

All species except Owlin are SRD 5.1 versions. Three of the seven subclasses are SRD; the
other four, Owlin, and any non-SRD feat or background a player uses go in the private
pack. The Monster Hunter text is Unearthed Arcana; like the book material, it is typed
into the private pack, never committed.

What this changes in the plan:

- **Content scope step 1 is 8 classes from 2014:** Barbarian, Bard, Cleric, Druid,
  Fighter, Ranger, Warlock, Wizard. `dnd2024` can wait.
- **Multiclassing is needed from day one** (Grak). A build stores a class pick per
  character level, not one class. See §5.4.
- **Owlin is not SRD** (it comes from a later book), so it goes in a private pack.
  SRD 5.1 covers only one subrace for several species (Hill Dwarf, High Elf, Rock
  Gnome), so check which ones the players have.
- SRD 5.1 has one feat (Grappler) and one background (Acolyte). Most feats and
  backgrounds the players use will be private-pack content.
- All 7 PC stat blocks have **empty** Actions / Bonus actions / Reactions. Casters have
  their spells filled in, by name. The cheat sheet has nothing to migrate; it's new.
- All 11 item articles have item blocks, and 5 have named properties (e.g. Styx-Bound
  Penny: Anchoring, Recall, Caught in the Current). These are the first candidates
  for `grants`.

---

## 2. The current player site: keep, change, drop

| Piece | Where | Verdict |
|---|---|---|
| Grants: party / per-player / no row = hidden | `visibility_grants`, `ipc/players.ts`, `AudienceControl.tsx` | **Keep as is.** It is already "party / chosen players / DM only", for articles, maps, POIs, shapes and layers. |
| Projection: DM-only marks and blocks, track visibility, link scrub, mark whitelist, project-then-index | `publishCore.ts` | **Keep. It becomes the server-side enforcement** (§3). |
| Preview-as-player | `PlayerSitePreview.tsx`, `publish:preview` | Keep |
| Viewer: wiki, search, graph, map, stat block, what's-new, mobile drawer | `viewer/src/*`, `shared/PlayerContent.tsx` | **Keep. It becomes the portal shell.** |
| Login: fetch `data/<sha256(user)>.enc`, decrypt in the browser | `viewer/src/App.tsx` `Login`, `crypto.ts` | Replace with a cookie login and `GET /api/me/bundle`. `Login` hands a `Bundle` to `Wiki`, so nothing after login has to change. |
| DM-typed player passwords, stored in plain text | `players.password` | **Keep the DM-created accounts** (decided): you set the username and first password in DM Forge, and the server keeps argon2 hashes. Players can change their password in the portal. See §4.7. |
| Push to GitHub Pages via git | `publish.ts` (`publish:git-*`) | Replaced by "Push to portal". Whether to keep the static export as a fallback is open (§8). |
| Images unencrypted and pooled across players | `images/` in the output | Fixed by the server: a player only gets images listed in their own bundle. |

---

## 3. Architecture, applied

```
DM's PC (Electron, local SQLite)                  ubuntu-server (tag:public)
┌───────────────────────────────┐ tailscale serve ┌─────────────────────────────┐
│ authoring, grants, inventory, │ ──────────────▶ │ DM API (tailnet only)       │
│ party level                   │ bundles, images,│   127.0.0.1:8001            │
│ buildPlayerBundle per player  │ packs, state    │                             │
│ shared/rules (review builds)  │ ◀────────────── │ FastAPI + SQLite            │
└───────────────────────────────┘ builds, notes,  │                             │
                                  change log      │ Player app (Funnel, :443)   │
                                                  │   127.0.0.1:8000            │
                                                  └─────────────────────────────┘
                                                        ▲ HTTPS *.ts.net
                                                   players' PWA (viewer/)
```

**The DM app stays the only place that decides visibility.** It already projects one
bundle per player. Instead of encrypting each bundle and pushing it to GitHub Pages,
it uploads the bundles to the DM API. The server stores one bundle per player and
returns, to a logged-in player, only their own bundle and only the images listed in
it. That is server-side enforcement without the server knowing anything about
grants, DM-only marks or tracks.

Re-implementing the projection in Python would create a second copy that can drift.
The hardening pass already found that problem with three copies of the track rules,
now merged into `shared/tracks.ts`.

What follows from this:

- The "DM pages on a separate port" are an **API the Electron app calls**, not a
  second DM website. Build review happens inside DM Forge (PlayersManager), using
  the same TypeScript rules engine the portal uses.
- The DM API and the player app must be **two listeners (two ASGI apps, two ports)**,
  not one app with a `/dm` prefix. Funnel forwards a whole port, so a path split would
  put DM routes on the internet behind nothing but an auth check. Bind both container
  ports to `127.0.0.1` so the LAN can't skip Tailscale, and require a DM token from
  `.env` on the DM API as a second lock.
- The server treats bundles, builds, notes and packs as opaque JSON, plus JSON Schema
  validation for packs. That keeps FastAPI thin; it needs none of the TS types.
- Recommended: the server lives in this repo as `portal-server/`, for the same reason
  the viewer does. Bundle format, build format and API version move together.

---

## 4. Feature by feature

### 4.1 Shared content with visibility

The data model already supports this. Add to the projection:

- `audience: 'party' | 'you'` on each article (the grant that made it visible). The
  portal shows a **"For you"** shelf and a badge. Dreams and visions are articles
  granted to one player, so no new article type is needed now. A `handout` type can
  come later if the DM wants a separate shelf.
- There are no map grants in the DB today (pins follow their linked article), so maps
  need no change.

### 4.2 The character record and "edit their own page"

Players can't edit the PC **article**. The DM owns it and it can contain DM-only
marks: a player would edit the redacted copy, and merging that back would delete the
DM's hidden text. So ownership is split:

| Data | Owner | Lives in | Flows |
|---|---|---|---|
| PC article (wiki page, DM notes, stat block) | DM | DM DB | → bundle (redacted) |
| Build (choices per level, ability scores, species, background) | player | server | → DM app on sync |
| Player notes (backstory, goals, journal) | player | server, TipTap JSON | → DM app on sync, shown on the PC article as "Written by <player>" |

The viewer has a renderer but no editor. Player notes need a minimal TipTap
StarterKit editor in `viewer/`. The app's own extensions import the store and can't
be reused, which is the same reason the renderer was rewritten.

On sync, the DM app writes each newly saved build onto the PC's stat block
(`classLevels`, `level`, ability scores and the derived actions, bonus actions and
reactions). Originally a manual **"Update PC sheet from build"** button; automatic
since 2026-12-04, see §6 Stage 4. The encounter balancer reads `classLevels` and `level`
(`EncounterBalance.tsx:122`), so it keeps working.

### 4.3 DM-granted items (inventory)

- New DM DB table `inventory (id, campaign_id, player_id, item_article_id, quantity,
  attuned, note, created_at)`. Owning is not the same as seeing, so this is not a
  grant row. The projection treats an owned item as visible to its owner, the same
  way `visibleSetsFor` already adds the player's own PC.
- **The projection never ships `item_block` today**, because the article body is a
  whitelist. Owned items must ship it, following the "own PC stat block only" pattern.
- DM UI: "Give to…" on item articles (a player picker like AudienceControl) and an
  inventory list per player in PlayersManager.
- The bundle gains `inventory: [{ articleId, quantity, attuned, note }]`.

### 4.4 `grants` on items and features

`ItemStatBlock.properties` is `StatBlockEntry[]` (`{name, desc}`). Add an optional
`grants` field to that entry type, so items and class features share one shape.
Start small: an economy picker (action / bonus / reaction / passive) in
`ItemStatBlockEditor`. That alone puts item abilities on the cheat sheet. Numeric
grants (+AC, resistances, proficiencies) can come later.

### 4.5 Action cheat sheet

The engine outputs `StatBlockEntry[]` for actions, bonus actions and reactions. That
is the shape `StatBlock` already has, and `viewer/src/StatBlock.tsx` and
`StatBlockView` already render it. The printable version is a print stylesheet on its
own page.

For the spell note, `casting_time` is free text ("1 bonus action", "1 reaction, which
you take when…"). Bonus-action and reaction spells can be found by matching that
text against the character's spells, with no new data.

### 4.6 Party level

New `campaigns.party_level INTEGER NULL`, set in the DM app and pushed to the server.
The portal allows level-up only up to it. Per-player caps only if the DM wants
uneven levels (open).

### 4.7 Accounts (decided 2026-11-30)

You create each account in DM Forge and give the player their username (their
name) and a password. They can change the password later in the portal.

- **Creating:** PlayersManager already has username, display name, password and PC
  fields. A roster sync sends them to the DM API. A player with no account on the
  server yet gets one with that password, and the server stores only the argon2 hash.
- **The current players:** all 7 already have a username and password from the static
  site, so the first sync gives them portal accounts with the login they use today.
- **A player changes their password** on an Account page in the portal (current
  password, then the new one twice). The server updates the hash and signs out their
  other devices. DM Forge is never told the new password.
- **Syncs never send a password for an existing account.** If they did, every push
  would quietly undo a player's change. DM Forge sends a password in only two cases:
  when it creates the account, and when you press **Reset password** (for a
  forgotten password). A reset also signs the player out everywhere.
- **The copy in DM Forge goes stale** once a player changes their password. The
  server reports `password_set_by: 'dm' | 'player'`, so the Players window can show
  "Changed by player" instead of a password that no longer works.
- **Usernames** stay what you set. The server keys accounts by player id, not
  username, so renaming in DM Forge renames the login. Players can't change it.
- **Removing** a player in DM Forge disables the account on the next sync and deletes
  their bundle.
- **The static export** encrypts with the DM Forge copy of the password, so a player
  who changed their portal password still uses the old one there. That's another
  reason to retire it (§8, question 4).

---

## 5. Rules data, applied

### 5.1 Where it lives

**As built (Stage 3):** `rulesets/dnd2014/{ruleset,classes,subclasses,species,backgrounds,feats,spells}.json`
(one file per type, generated by `rulesets/tools/import-srd-2014.mjs` from the 5e-database
project's SRD data, commit a6212be, plus `srd-2014-overlay.json` for action economy and
two table corrections the source gets wrong: warlock invocations known, druid Wild Shape
CR at level 7). Types in `shared/rules/types.ts`, engine in `shared/rules/engine.ts`. The
non-SRD books' content is one file, `%APPDATA%\dm-forge\rule-packs\table.json`, which the
app only reads. Home brew is made in DM Forge (Game Rules > Home Brew) and kept in its
database; writing rule-pack files by hand, with a schema and a starter file, was removed
2026-12-20. The plan below is the original sketch.

- `rulesets/dnd2014/…` at the repo root, **SRD content only**. The repo is on GitHub
  and releases publish to GitHub (`package.json` → `build.publish`), so anything
  committed or bundled into the app is public.
- Private packs (Owlin, non-SRD subclasses, feats, backgrounds) live outside the repo,
  for example in `userData/rule-packs/<id>/`, and are pushed to the server alongside
  the bundles. The portal gets its base ruleset from its own build and packs from
  `/api/packs`.
- Engine: `shared/rules/` (TypeScript). `shared/` is already in all three tsconfigs
  and the viewer already imports from it, so the portal and the DM app run the same
  engine.
- The base ruleset JSON is imported into the viewer build, so the service worker
  caches it with the app shell. Packs are cached separately.

### 5.2 A licensing note on the existing data

`spells_2014.json` has 460 entries. SRD 5.1 has roughly 320 spells, so the file
already contains non-SRD text, and it ships in the repo and the app. This isn't new,
but it's worth knowing before adding more. Non-SRD spells could move to the private
pack under the same rule.

### 5.3 Aligning with the spell file

A spell entry today is `{ name, level, school, casting_time, range, components,
duration, desc, higher_levels }`. It has no id, no class list and no ritual or
concentration flag. Stat blocks and spell links store spell **names**.

- Keep the existing keys, since `SpellCard`, `RichEditor`, `StatBlockEditor` and
  `StatBlockView` read them.
- Add `id` (e.g. `dnd2014:fireball`) and `classes: ["dnd2014:wizard", …]`; the
  builder needs the class lists to offer choices. Concentration can be derived
  (`duration` starts with "Concentration"). Ritual isn't in the data and has to be
  added.
- Use **`desc`, not `text`**, for feature rules text. That matches both the spell file
  and `StatBlockEntry`, so a feature is a `StatBlockEntry` plus `id`, `grants` and
  `choice`.
- New rule files use camelCase, like `StatBlock` (`hpDice`, `bonusActions`). The spell
  file's snake_case keys stay as legacy.
- The engine maps spell names to ids on load, so existing stat blocks keep working.

Side finding: the app imports only `spells_2014.json` (in RichEditor, StatBlockEditor
and StatBlockView). `spells_2024.json` isn't imported anywhere, so a 2024 campaign
shows 2014 spell text. This campaign is 2014, so it isn't affected. (Fixed since: a 2024
campaign uses `src/data/spells/dnd2024.json`.)

### 5.4 Class schema changes the party needs

The design's sketch, adjusted:

```json
{
  "id": "dnd2014:fighter", "name": "Fighter",
  "hitDie": 10, "subclassLevel": 3,
  "savingThrows": ["str", "con"],
  "proficiencies": { "armor": ["all", "shields"], "weapons": ["simple", "martial"],
                     "skills": { "pick": 2, "from": ["acrobatics", "athletics", "..."] } },
  "multiclass": {
    "prereq": { "any": [{ "str": 13 }, { "dex": 13 }] },
    "proficiencies": { "armor": ["light", "medium", "shields"], "weapons": ["simple", "martial"] }
  },
  "spellcasting": null,
  "levels": { "1": ["fighting-style", "second-wind"], "2": ["action-surge"],
              "3": ["$subclass"], "4": ["$asi"] },
  "features": {
    "second-wind": { "name": "Second Wind", "desc": "...",
                     "grants": [{ "type": "action", "economy": "bonus" }] },
    "fighting-style": { "name": "Fighting Style", "desc": "...",
                        "choice": { "pick": 1, "from": "features", "filter": { "tag": "fighting-style" } } }
  }
}
```

- A `multiclass` block holds the 2014 prerequisites and the reduced proficiency set.
  Grak needs it.
- A `spellcasting` block (ability, progression full/half/pact, known vs prepared,
  cantrips per level). Five of the eight classes cast, and multiclass slot pooling
  needs `progression`.
- In 2014, fighting styles are class features, not feats (2024 made them feats).
  That's another edition difference that lives in the data: `"from": "features"`
  here, `"from": "feats"` in 2024.

The build record, stored on the server per player:

```json
{
  "ruleset": "dnd2014", "packs": ["table-private"],
  "species": "dnd2014:hill-dwarf", "background": "table-private:soldier",
  "abilities": { "method": "standard-array", "base": { "str": 15, "dex": 13, "con": 14, "int": 8, "wis": 12, "cha": 10 } },
  "levels": [
    { "class": "dnd2014:fighter", "hp": "max", "choices": { "fighting-style": "dnd2014:defense" } },
    { "class": "dnd2014:fighter", "hp": "avg", "choices": {} }
  ],
  "version": 7
}
```

Character level N is `levels[N-1]`. Multiclassing depends on that order, and Grak's
order isn't recorded anywhere (§8).

### 5.5 Getting level-5 characters in

Everyone is already level 5, so the builder's first job is catching up: fill in levels
1–5 at once from the paper sheet, then level up normally. Phase 2 needs a build to
compute the cheat sheet from, so a simple "enter your current build" form belongs in
Phase 2. Phase 3 grows it into the guided timeline.

---

## 6. Server (`portal-server/`)

Built in Stage 1 (see `portal-server/README.md` for running and deploying it). Later
stages add to it; those parts are marked *(later)*.

**Processes:** the player app (`app/player_app.py`, 127.0.0.1:8000, behind Funnel) and
the DM API (`app/dm_app.py`, 127.0.0.1:8001, behind `tailscale serve` on 9443) run as
two containers from one image. Only the DM container gets `.env` with the token.

**Tables:** `state` (campaign uuid/name, last push), `accounts (player_id, username,
username_key, display_name, pw_hash, password_set_by, password_changed_at, disabled,
last_login_at)`, `sessions` (only a hash of the cookie value), `bundles (account_id,
json, format, published_at)`, `images (name, sha256, size)`, `bundle_images
(account_id, name)`, `notes (account_id, json, version, updated_at)` (Stage 2).
`builds` + `build_history` (every saved version; Stage 3), `build_comments` (the DM's
comments on a build; Stage 4).

Identity link: `players.id` from DM Forge. One portal serves one campaign: the first
roster sync claims it by `campaigns.uuid`, and a push from another campaign is refused.

**Player app:** `POST /api/login`, `POST /api/logout`, `GET /api/me`,
`POST /api/me/password`, `GET /api/me/bundle`, `GET /images/{name}` (only names in
that player's bundle), `GET /site.json` (`mode: 'portal'`), `GET /manifest.webmanifest`,
and the web app DM Forge uploaded. Stage 2: `GET /api/me/notes`, `PUT /api/me/notes`
(with the version the edit started from; 409 plus the current notes when another device
saved first). Stage 3: `GET /api/me/build`, `PUT /api/me/build` (same version check;
from Stage 4 both also return the DM's comments).

**DM API:** `GET /dm/status`, `PUT /dm/players` (roster sync: usernames, display
names, removals; a password only for accounts it creates),
`POST /dm/players/{id}/password` (reset), `GET /dm/images` (name → sha256, so pushes
skip unchanged images), `PUT /dm/images/{name}?sha256=`, `PUT /dm/site` (the viewer
build, swapped in whole), `PUT /dm/bundles` (all players at once; drops anyone left
out and prunes images no bundle uses). Stage 2: `GET /dm/notes`. *(later)*
Stage 3: `GET /dm/builds` (with comments from Stage 4). Stage 4:
`POST /dm/builds/{player_id}/comments`, `DELETE /dm/builds/{player_id}/comments/{id}`. Packs and the party level need no endpoints: they travel
inside each player's bundle (`bundle.rules = {ruleset, partyLevel, packs}`), so they are
behind the login and cached offline with everything else. *(later)* `GET /dm/build-log?since=`.

**Bundle format 3** is format 2 without encryption, plus `audience` on each article.
Image refs stay `images/<name>`, which the server answers per player. Stage 2 added
`inventory: [{articleId, quantity, attuned, note}]` and `itemBlock` (whitelisted
ItemStatBlock fields) on the pages of items the player holds. *(later)* `party_level`.

**Notes are sanitised on the server** (`app/notes.py`): rebuilt from a whitelist of
plain formatting (paragraphs, headings 2–3, lists, quotes, bold/italic/strike/code).
No links, images or attributes survive, because DM Forge renders them inside Electron.
`shared/PlayerContent` also refuses any link that isn't http(s) or mailto.

---

## 7. Stages

The design's 3 phases, with its Phase 1 split in two so the portal can replace the
static site before any player-owned data exists. Each stage is usable on its own.

| Stage | What's true when it's done | Size |
|---|---|---|
| 1. Portal online | Players log in on their phones and read what you share. Replaces the static site. | Large (new server) |
| 2. Character and items | Players write their own character notes; items you give show up in their inventory. | Medium |
| 3. Rules engine and cheat sheet | Players enter their current build; the portal shows a printable action cheat sheet. | Large (mostly rules data) |
| 4. Guided builder | Level-ups happen in the portal, with choices laid out and a "write this on your sheet" summary. | Largest |
| Later | Homebrew editor, 2024 rules, numeric item effects, more classes. | — |

### Stage 1: Portal online

Goal: the same content as the static site, served by your server with real logins.

**Status (2026-11-30): built and tested locally, not deployed.** Server probe 61/61
(auth, campaign lock, password rules, sync never overwriting a player's password,
image access per player, path traversal, rate limit); DM Forge push against the dev
server 22/22 (real `portal.ts` and `buildPlayerBundle`); browser: login, For you,
private image, DM-only text gone, Account password change, sign-out clearing the
offline copy, session surviving reload, phone layout, and the static export's login
still working. Not verified: the Players window's Portal tab inside Electron (type-
checked and built only), offline opening on a real phone, and anything on the mini
PC or Tailscale.

Server (`portal-server/`)
1. FastAPI project with two apps: the player app (127.0.0.1:8000, behind Funnel on
   443) and the DM API (127.0.0.1:8001, behind `tailscale serve` only, plus a DM token
   from `.env`).
2. SQLite tables: accounts, sessions, bundles, images, bundle_images.
3. Accounts: argon2 hashes, login rate limit, Secure/HttpOnly/SameSite=Strict
   cookies, logout, change password, DM reset.
4. Player endpoints: login, logout, me, password, bundle, and images (only images in
   that player's bundle).
5. DM endpoints: roster sync, password reset, bundle upload (replaces all and prunes
   removed players), image upload.
6. Non-root Docker image, `compose.yaml` for `/opt/stacks/dm-portal/`, the database on
   a volume, a nightly SQLite backup.
7. Homelab: `tag:public` ACL, Funnel 443 → 8000, `tailscale serve` 9443 → 8001.

DM Forge
8. Portal settings: server URL and DM token.
9. Roster sync: creates accounts with the current usernames and passwords, renames,
   disables removed players. Never resends a password (§4.7).
10. "Push to portal": `buildPlayerBundle` per player without encryption (bundle
    format 3), then upload the bundles and only the images they reference.
11. Projection: `audience: 'party' | 'you'` on each article.
12. Players window: account status ("Changed by player"), last push time, Reset password.

Portal (`viewer/`)
13. Log in against the server; load the bundle from `/api/me/bundle`; images from `/images/`.
14. Account page: change password.
15. "For you" shelf: the pages only this player can see.
16. PWA: manifest, icons, service worker, and the last bundle cached for offline reading.
17. Everything else (wiki, search, graph, map, what's new, mobile layout) carries over.

Done when: all 7 players log in on their phones with their current logins and see
exactly what preview-as-player shows, and a request for another player's image is
refused.

Needs from you: the backup destination, and whether to keep the GitHub Pages export
as a fallback.

### Stage 2: Character notes and inventory

Goal: players own a page about their character, and you hand out items.

**Status (2026-11-30): built and tested locally, not deployed.** Server notes probe
25/25 (sanitising, two-device conflict, size limit, DM read, disabled/re-added
players); end to end 20/20 (real `portal.ts` + `buildPlayerBundle`: held item ships
with its stats to its holder only, item block whitelisted, DM-only text stripped,
notes pulled into DM Forge with links removed); new DM tables run against a copy of
the real database 6/6 (cascades on player and item delete); browser: Items page, item
stats on its page, notes write/save, the conflict choice, a player with no items.
Decided along the way: notes are read-only offline (saving needs a connection), and
they are pulled on "Sync notes" and at the end of every push. Not verified: the new
DM Forge UI inside Electron ("Given to" pill, Given items list, Written by panel,
Sync notes) — type-checked and built only.

DM Forge
1. `inventory` table: player, item article, quantity, attuned, note.
2. "Give to…" on item articles, and each player's inventory in the Players window.
3. Projection: owned items are visible to their owner and ship their item block; the
   bundle gains `inventory`.
4. "Sync from portal": pulls player notes and shows them on the PC article as
   "Written by <player>".

Server
5. Notes table; `GET/PUT /api/me/notes` with a version check; `GET /dm/notes`.

Portal
6. My character page: the PC article (read-only) plus the player's own notes, with a
   simple rich-text editor.
7. Inventory page: item cards (category, rarity, attunement, properties).

Done when: you give the Styx-Bound Penny to one player and push, and only that
player sees it; a player writes a backstory and it shows up in DM Forge after a sync.

Needs from you: whether notes can be edited offline (simplest: view-only offline).

### Stage 3: Rules engine and cheat sheet

Goal: the portal knows the rules well enough to list each character's actions,
bonus actions and reactions.

**Status (2026-11-30): built and tested locally, not deployed.** Engine probe 49/49
(SRD stand-ins for Lucien, Kallistra, Grak, a Land druid: totals, HP, slots, multiclass
prerequisites, party-level cap, off-list and too-high spells, invocation prerequisites, pack
loading); server builds probe 12/12; end to end 16/16 (rules + the real starter pack in the
bundle, a Beast Master build saved and pulled, item reaction on the cheat sheet); browser:
Character tab, cheat sheet, enforced class options, an impossible HP roll flagged, save,
empty start. Starter pack written to `%APPDATA%\dm-forge\rule-packs\table.json`
(structure only; every `desc` is empty for the DM to fill). Differences from the list
below: spells are stored per class as current lists, not per level (2014 lets you swap
them anyway); DM Forge doesn't yet write builds back into the PC stat block ("Update PC
sheet from build" moves to Stage 4); DM Forge's build summary doesn't include held items.
Not verified: the new DM Forge screens inside Electron (Rules section, build summary on PC
pages, item ability picker), printing on paper.

Rules data
1. A JSON Schema per entry type: class, subclass, feature, species, background, feat,
   spell, pack.
2. `rulesets/dnd2014` (SRD only, in the repo): the 8 classes at levels 1–6, their SRD
   subclasses, the SRD species. Spells get `id` and `classes`.
3. Private pack (outside the repo): the players' real subclasses, Owlin and the
   subraces they use, their backgrounds and feats. You type the text from your books,
   in the same structure as the SRD files.

Engine (`shared/rules/`)
4. Load the ruleset and packs, validate them, resolve ids, and map spell names to ids.
5. Resolve a build: levels → class, subclass, species, background and feat features,
   plus owned items → grants.
6. Outputs: the build summary (max HP, proficiency bonus, saves, proficiencies,
   features) and the cheat sheet (actions, bonus actions, reactions, plus the
   bonus-action and reaction spells picked out of `casting_time`).

DM Forge
7. Economy picker on item properties (action / bonus / reaction / passive), so item
   abilities reach the cheat sheet.
8. Rule packs: a folder per pack, pushed to the server with the bundles.
9. Sync pulls builds; the PC article shows the build summary, and each saved build is
   written onto its stat block.

Server
10. Builds table and change log; `GET/PUT /api/me/build` with a version check;
    `GET /api/packs`; `PUT /dm/packs`; `GET /dm/builds`.

Portal
11. "Enter your current build": species, background, ability scores, then for each
    of levels 1–5 a class and that level's choices. This is the catch-up for level-5
    characters, Grak's multiclass included.
12. Cheat sheet page with print styling, and a build summary page.

Done when: all 7 players have entered their builds and each cheat sheet matches the
paper sheet.

Needs from you: answered (§8). Before players enter builds, the private pack must hold
their non-SRD subclasses, Owlin, feats and backgrounds, because the builder is enforced.

### Stage 4: Guided builder

Goal: level-ups happen in the portal between sessions.

**Status (2026-11-30): built and tested locally, not deployed.** Engine probe 63/63
(adds the per-level timeline, previews of the next levels, and the before/after diff);
server builds probe 20/20 (adds comments: token, needs a build, per player, delete);
end to end 16/16 (a DM comment reaches the player at once and survives a sync; "Update
PC sheet from build" values); browser: Level up to 5 from a level-4 build, Extra Attack
under "You get", Finish blocked until the new spell is picked, "Write this on your sheet"
listing level, HP, proficiency, spell DC, slots, the new feature and spell, the button
gone at the party level, DM comments and the timeline on the Character page.

As built:
- Portal: a **Level up to N** button when the party level is above the build and the
  build is complete; a one-level guided page (class, HP roll, You get, You choose, new
  spells, Coming up); after saving, **Write this on your sheet** (engine `diffSheets`).
  The Character page also shows **Level by level** with a look at the next three levels,
  and **From your DM** comments.
- DM Forge, on the PC page: the build summary and **Comments** (sent straight to the
  server). Changed 2026-12-04: the review step (**Mark reviewed**, changes since your last
  review) and the manual **Update PC sheet from build** button are gone. The builder only
  offers legal options, so there is nothing to approve: every pull (Sync, push, the Players
  page opening, and a background sync about once a minute while DM Forge is open) writes
  each newly saved build onto the PC's stat block (`electron/main/pcSheets.ts`,
  `player_builds.synced_version`/`synced_article_id`), but only a finished one (engine
  `complete`): a half-entered build or a level-up left midway would replace a whole
  hand-made stat block, so it waits until finished. AC and anything the build doesn't
  know stay. A PC page open in the editor takes the same fields at once.
- The "change log" is the server's `build_history`; DM Forge doesn't show it.

Not verified: the DM Forge parts inside Electron (type-checked and built only).

1. Level timeline: each level split into "you get" (automatic) and "you choose".
2. Choice pickers for subclass, ASI or feat, fighting style, spells, expertise,
   invocations and so on. Enforced (§8): only legal options can be picked, so anything
   a player needs that isn't in the data has to be added to a pack first.
3. Read-only preview of future levels.
4. Party level: you set it in DM Forge (`campaigns.party_level`), it's pushed, and it
   unlocks the next level.
5. "Write this on your sheet" summary after each level-up: new max HP, proficiency
   bonus, features, spells and slots.
6. Change log: every save is recorded on the server. (DM Forge's "changes since your
   last review" / Mark reviewed was removed 2026-12-04; saves go straight onto the PC page.)
7. More rules data: levels 7–20 for the 8 classes, added as the party approaches them.

Done when: the party reaches level 6, everyone levels up in the portal, and you
review it before the session.

Needs from you: answered (§8): enforced, one party level, comment only.

### Later

- ~~A form editor in DM Forge for homebrew that writes pack JSON.~~ Done 2026-12-19, kept in
  the database instead; the pack files themselves went 2026-12-20 (see §5.1).
- ~~The 2024 ruleset.~~ Done 2026-12-20: `rulesets/dnd2024/` (SRD 5.2.1) and the private
  `table-2024.json`, picked by the campaign's system (see `rulesets/README.md`).
- Numeric item effects (+AC, resistances, proficiencies).
- Monk, Paladin, Rogue and Sorcerer, when a new character needs them.
- ~~Retiring the GitHub Pages export.~~ Done 2026-12-01 (see §8).
- Campaign-modules gating, once that branch merges.

---

## 8. Decisions and what's still open

**Answered by the DM (2026-11-30):**

| Question | Answer | What it means for the build |
|---|---|---|
| Subclasses, subraces, Grak's order | See §1.1 | Grak's level 1 is Barbarian: d12 max HP and Barbarian's full proficiencies; Fighter adds only the multiclass set. |
| Rules strictness | **Enforced** (not the design's "guided") | Only choices in the rules data can be picked. Every subclass, feat, background and spell a player uses must exist in the SRD files or the private pack before they can enter their build. The change log records changes; there are no overrides to flag. |
| Feats | **Allowed**, any feat | The private pack needs every feat the players took (SRD 5.1 has only Grappler). |
| Ability scores | **Rolled in person at the table** | The builder records the six numbers; it can't and doesn't validate them. Ability score increases and feats on top are still enforced. |
| Level-ups | **One party level**, set in DM Forge | `campaigns.party_level`; the portal unlocks levels up to it. |
| DM and builds | **Comment only** | DM Forge shows builds and lets you leave a comment; only the player edits a build. |
| Accounts | DM creates them (§4.7) | Built in Stage 1. |
| Offline editing | Read-only offline (my default, not asked) | Built in Stage 2. |
| Static export (2026-12-01) | **Retired** | Removed from DM Forge and the viewer: the folder/git publish, bundle encryption (`encryptBundle`, `viewer/src/crypto.ts`) and the in-browser unlock. The projection (`publish.ts`/`publishCore.ts`) stays; the portal push and preview-as-player use it. `campaigns.player_site_path/_repo` are left in older databases, unused. |

**Still open:**

1. Owlmert's Circle of the Land terrain (he can pick it in the builder) and the Owlin
   version (assumed: the one from *Strixhaven*).
2. Which feats and backgrounds the players actually have. Not needed from the DM: when
   players enter their builds, anything missing from the data shows up as a list to add
   to the private pack.
3. ~~Keep the GitHub Pages static export as a fallback, or retire it once the portal runs?~~ Retired 2026-12-01.
4. Backup destination for the server's SQLite (already open in the design).
