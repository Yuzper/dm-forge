// The SRD 5.1 (2014) ruleset bundle. Generated data — regenerate with
// rulesets/tools/import-srd-2014.mjs rather than editing the JSON by hand.
// Imported lazily by the player app, so it only loads on the character pages
// (and is then cached for offline use).
//
// No spells here: the one 2014 spell list is src/data/spells/dnd2014.json, and
// each campaign's version of it (books, removed and custom spells) reaches the
// builder inside the player's bundle, like the DM's rule packs.
import type { RulesetBundle } from '../../shared/rules/types'
import ruleset from './ruleset.json'
import classes from './classes.json'
import subclasses from './subclasses.json'
import species from './species.json'
import backgrounds from './backgrounds.json'
import feats from './feats.json'

const bundle = { ruleset, classes, subclasses, species, backgrounds, feats, spells: [] } as unknown as RulesetBundle
export default bundle
