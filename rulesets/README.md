# Rules data

The character builder and cheat sheet in the player portal (and the build
review in DM Forge) run on `shared/rules/engine.ts` and the data here.
Design notes: `docs/player-portal-plan.md` §5.

| Path | What |
|---|---|
| `dnd2014/*.json` | The D&D 5e (2014) ruleset (classes, species, feats, backgrounds): SRD 5.1 only. Generated; don't edit by hand. Spells are in `src/data/spells/` (below). |
| `dnd2024/*.json` | The D&D 5e (2024) ruleset, the same files: SRD 5.2.1 only. Generated; don't edit by hand. |
| `dnd2014/index.ts`, `dnd2024/index.ts` | Bundle those files for import. |
| `index.ts` | `loadRuleset(id)`: loads the one ruleset a campaign plays by, when it's needed. |
| `tools/import-srd-2014.mjs` | Converter from the 5e-database project's SRD data. |
| `tools/srd-2014-overlay.json` | Hand-written additions: what each feature does at the table (action, bonus action, reaction), one-line summaries, corrections to the source tables, and per spell: reaction triggers, ranges, and `aliases` (the book names of spells the SRD renamed). |
| `tools/import-srd-2024.mjs` | The same for the 2024 data. |
| `tools/srd-2024-overlay.mjs` | Hand-written additions for 2024: class tables, what each feature does at the table, the species and their traits, feat categories and prerequisites. Read from the SRD 5.2.1 PDF. |
| `tools/srd-2024-options.json` | The 2024 Eldritch Invocations and Metamagic options, from the PDF (the 5e-database data has neither). |
| `tools/import-srd-spells-2024.mjs` | Puts the SRD 5.2.1 spells into `src/data/spells/dnd2024.json`. |
| `tools/import-srd-monsters-2024.mjs`, `tools/srd-2024-monsters.json` | The 2024 bestiary's converter, and what the source leaves out (Initiative, creature tags, legendary action uses, missing creatures), from the PDF. |
| `tools/import-srd-monsters-2014.mjs` | Converter from the 5e-database project's SRD monsters to the bestiary, `src/data/monsters/dnd2014.json` (below). |
| `../src/data/monsters/dnd2014.json` | The 2014 bestiary: the SRD 5.1 monsters, each with a DM Forge stat block. Generated; don't edit by hand. |
| `../src/data/monsters/dnd2024.json` | The 2024 bestiary: the SRD 5.2.1 monsters, likewise. |

## Only SRD content belongs in this repo

The repo and DM Forge's releases are public. Anything from a book that isn't
in the SRD — subclasses, species, feats, backgrounds, Unearthed Arcana — stays
out of it. What the table uses from those books is one file in DM Forge's data
folder, `%APPDATA%\dm-forge\rule-packs\table.json`, shared by every 2014
campaign and switched on per book under **Game Rules → Books**. Its 2024
counterpart is `table-2024.json` in the same folder: the 2024 Player's
Handbook's other subclasses, backgrounds and feats, and the Aasimar. Each is a
`PackDef` (`shared/rules/types.ts`); the app only reads it. They reach players
only inside their own bundle, behind their login.

The DM's own content is made in the app, under **Game Rules → Home Brew**, and
kept in the database per campaign (`shared/rules/homebrew.ts`). There are no
rule-pack files to write any more.

## One spell list per rules version

Each version has one spell dataset, every spell once, in the rules format
(`shared/rules/types.ts` SpellDef, as a pack tagged by book):
`src/data/spells/dnd2014.json` and `src/data/spells/dnd2024.json` (the SRD
spells, source `"SRD"`, plus the other books'). The importers refresh only the SRD
entries. In the 2024 file the Player's Handbook's other spells (`"XPHB"`) are in
our own wording, not the book's. The player app doesn't bundle either: each campaign's
**Game Rules** (sidebar) pick the books, take spells out and add custom spells,
and `shared/rules/campaignSpells.ts` turns that into the campaign's list for DM
Forge's spell links and stat blocks and for the push to the players' builder.
Names match case-insensitively and through `aliases` ("Melf's Acid Arrow" is the
SRD's Acid Arrow). `src/data/spells_2024.json` is the old 2024 list, kept only as
a backup; nothing reads it.

A spell several books print the same is one entry whose `source` lists them all,
and it's in play while any of them is on. When the printings really differ, each
is its own entry with its own book: the current text keeps the plain name and
id, the other gets the book's code (`dnd2014:booming-blade-scag`, "Booming Blade
(SCAG)") and the plain name as an alias, so a link to "Booming Blade" still
works when only the Sword Coast Adventurer's Guide is on. Subclasses in `table.json`
follow the same rule (`table:bladesinging-scag`); **Game Rules → Subclasses** takes
single ones out of a campaign.

## Regenerating the SRD data

1. Download the 2014 English files from
   <https://github.com/5e-bits/5e-database> (`src/2014/en/5e-SRD-*.json`)
   into an empty folder outside this repo. The current data came from commit
   `a6212be`.
2. `node rulesets/tools/import-srd-2014.mjs <that folder> <commit sha>`
3. Check the warnings it prints: overlay entries that no longer match, or
   table corrections the source no longer needs.

For 2024, download `src/2024/en/5e-SRD-*.json` instead (same commit) and run the
spells first, since the other two check against them:

1. `node rulesets/tools/import-srd-spells-2024.mjs <that folder> <Open5e folder>`
   (the second source is explained at the top of the file)
2. `node rulesets/tools/import-srd-2024.mjs <that folder> <commit sha>`
3. `node rulesets/tools/import-srd-monsters-2024.mjs <that folder> <commit sha>`

## Monsters

The wiki's **Bestiary** (next to New Article) adds creature articles from a
bestiary dataset; encounters then pick them up like any creature article. One
dataset per rules version, loaded only when the picker opens
(`src/data/monsters.ts`):

- `src/data/monsters/dnd2014.json`: the 334 SRD 5.1 monsters, source `"SRD"`,
  each with a stat block in DM Forge's `StatBlock` format (`src/types/index.ts`)
  with its empty fields left out. No XP is stored: the app derives it from CR.
- `src/data/monsters/dnd2024.json`: the 331 SRD 5.2.1 monsters, the same way, with
  the 2024 stat block's Initiative and Gear. 2024 campaigns get this one.
- Other game systems get no bestiary.

**Grouping.** A creature at several ages, forms or ranks is one wiki article
with a variant each: a dragon colour's Wyrmling, Young, Adult and Ancient; a
lycanthrope's forms; a Skeleton with its Minotaur and Warhorse kin. A monster's
`group` names the article it joins. Distinct creatures that only share an SRD
heading (giants, golems, elementals, mephits, demons, devils, hags) stay
separate, as does each dragon colour. Dragons and shapechanger forms are
grouped by name pattern; the other groups are listed in `GROUPS` at the top of
the importer.

**Regenerating.**

1. Download `src/2014/en/5e-SRD-Monsters.json` from
   <https://github.com/5e-bits/5e-database> into an empty folder outside this
   repo. The current data came from commit `a6212be`.
2. `node rulesets/tools/import-srd-monsters-2014.mjs <that folder> <commit sha>`
3. Check the warnings it prints, including spells a monster casts that aren't in
   `src/data/spells/dnd2014.json`. Only the `"SRD"` entries are replaced, and
   the output is deterministic: the same input gives no diff.

## Attribution

2014: This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC and available at
<https://dnd.wizards.com/resources/systems-reference-document>. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License
available at <https://creativecommons.org/licenses/by/4.0/legalcode>.
Data prepared by the 5e-database project (MIT).

2024: This work includes material from the System Reference Document 5.2.1
("SRD 5.2.1") by Wizards of the Coast LLC, available at
<https://www.dndbeyond.com/srd>. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at
<https://creativecommons.org/licenses/by/4.0/legalcode>. Data prepared by the
5e-database project (MIT).

The portal shows the notice for the campaign's ruleset on the Character page,
and the Bestiary shows its own.
