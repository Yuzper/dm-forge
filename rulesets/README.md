# Rules data

The character builder and cheat sheet in the player portal (and the build
review in DM Forge) run on `shared/rules/engine.ts` and the data here.
Design notes: `docs/player-portal-plan.md` §5.

| Path | What |
|---|---|
| `dnd2014/*.json` | The D&D 5e (2014) ruleset (classes, species, feats, backgrounds): SRD 5.1 only. Generated; don't edit by hand. Spells are in `src/data/spells/` (below). |
| `dnd2014/index.ts` | Bundles those files for import (the player app loads it lazily). |
| `tools/import-srd-2014.mjs` | Converter from the 5e-database project's SRD data. |
| `tools/srd-2014-overlay.json` | Hand-written additions: what each feature does at the table (action, bonus action, reaction), one-line summaries, corrections to the source tables, and per spell: reaction triggers, ranges, and `aliases` (the book names of spells the SRD renamed). |
| `schema/pack.schema.json` | JSON Schema for rule packs (editor autocomplete). |
| `tools/import-srd-monsters-2014.mjs` | Converter from the 5e-database project's SRD monsters to the bestiary, `src/data/monsters/dnd2014.json` (below). |
| `../src/data/monsters/dnd2014.json` | The 2014 bestiary: the SRD 5.1 monsters, each with a DM Forge stat block. Generated; don't edit by hand. |

## Only SRD content belongs in this repo

The repo and DM Forge's releases are public. Anything from a book that isn't
in the SRD — subclasses, species, feats, backgrounds, spells, Unearthed
Arcana — goes in a **rule pack** in DM Forge's data folder
(`%APPDATA%\dm-forge\rule-packs\*.json`; Players → Portal → Rule packs opens
it). Packs reach players only inside their own bundle, behind their login.

## One spell list per rules version

Each version has one spell dataset, every spell once, in the rules format
(`shared/rules/types.ts` SpellDef, as a pack tagged by book):
`src/data/spells/dnd2014.json` (the SRD spells, source `"SRD"`, plus the other
books') and `src/data/spells/dnd2024.json`. The importer refreshes only the SRD
entries of the 2014 file. The player app doesn't bundle either: each campaign's
**Game Rules** (sidebar) pick the books, take spells out and add custom spells,
and `shared/rules/campaignSpells.ts` turns that into the campaign's list for DM
Forge's spell links and stat blocks and for the push to the players' builder.
Names match case-insensitively and through `aliases` ("Melf's Acid Arrow" is the
SRD's Acid Arrow). `src/data/spells_2024.json` is the old 2024 list, kept only as
a backup; nothing reads it.

## Regenerating the SRD data

1. Download the 2014 English files from
   <https://github.com/5e-bits/5e-database> (`src/2014/en/5e-SRD-*.json`)
   into an empty folder outside this repo. The current data came from commit
   `a6212be`.
2. `node rulesets/tools/import-srd-2014.mjs <that folder> <commit sha>`
3. Check the warnings it prints: overlay entries that no longer match, or
   table corrections the source no longer needs.

## Monsters

The wiki's **Bestiary** (next to New Article) adds creature articles from a
bestiary dataset; encounters then pick them up like any creature article. One
dataset per rules version, loaded only when the picker opens
(`src/data/monsters.ts`):

- `src/data/monsters/dnd2014.json`: the 334 SRD 5.1 monsters, source `"SRD"`,
  each with a stat block in DM Forge's `StatBlock` format (`src/types/index.ts`)
  with its empty fields left out. No XP is stored: the app derives it from CR.
- There's no 2024 dataset yet, so 2024 campaigns are offered the 2014 one,
  labelled as 2014 stat blocks. Other game systems get no bestiary.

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

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC and available at
<https://dnd.wizards.com/resources/systems-reference-document>. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License
available at <https://creativecommons.org/licenses/by/4.0/legalcode>.
Data prepared by the 5e-database project (MIT). The portal shows this notice
on the Character page.
