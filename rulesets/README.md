# Rules data

The character builder and cheat sheet in the player portal (and the build
review in DM Forge) run on `shared/rules/engine.ts` and the data here.
Design notes: `docs/player-portal-plan.md` §5.

| Path | What |
|---|---|
| `dnd2014/*.json` | The D&D 5e (2014) ruleset: SRD 5.1 only. Generated; don't edit by hand. |
| `dnd2014/index.ts` | Bundles those files for import (the player app loads it lazily). |
| `tools/import-srd-2014.mjs` | Converter from the 5e-database project's SRD data. |
| `tools/srd-2014-overlay.json` | Hand-written additions: what each feature does at the table (action, bonus action, reaction), one-line summaries, corrections to the source tables. |
| `schema/pack.schema.json` | JSON Schema for rule packs (editor autocomplete). |

## Only SRD content belongs in this repo

The repo and DM Forge's releases are public. Anything from a book that isn't
in the SRD — subclasses, species, feats, backgrounds, spells, Unearthed
Arcana — goes in a **rule pack** in DM Forge's data folder
(`%APPDATA%\dm-forge\rule-packs\*.json`; Players → Portal → Rule packs opens
it). Packs reach players only inside their own bundle, behind their login.

## Regenerating the SRD data

1. Download the 2014 English files from
   <https://github.com/5e-bits/5e-database> (`src/2014/en/5e-SRD-*.json`)
   into an empty folder outside this repo. The current data came from commit
   `a6212be`.
2. `node rulesets/tools/import-srd-2014.mjs <that folder> <commit sha>`
3. Check the warnings it prints: overlay entries that no longer match, or
   table corrections the source no longer needs.

## Attribution

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC and available at
<https://dnd.wizards.com/resources/systems-reference-document>. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License
available at <https://creativecommons.org/licenses/by/4.0/legalcode>.
Data prepared by the 5e-database project (MIT). The portal shows this notice
on the Character page.
