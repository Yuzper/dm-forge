// The SRD 5.1 (2014) ruleset bundle. Generated data — regenerate with
// rulesets/tools/import-srd-2014.mjs rather than editing the JSON by hand.
// Imported lazily by the player app, so its ~700 KB only loads on the
// character pages (and is then cached for offline use).
import type { RulesetBundle } from '../../shared/rules/types'
import ruleset from './ruleset.json'
import classes from './classes.json'
import subclasses from './subclasses.json'
import species from './species.json'
import backgrounds from './backgrounds.json'
import feats from './feats.json'
import spells from './spells.json'

const bundle = { ruleset, classes, subclasses, species, backgrounds, feats, spells } as unknown as RulesetBundle
export default bundle
