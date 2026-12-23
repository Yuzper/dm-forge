// path: src/utils/castDefaults.ts
// How a map is put on the table when the DM presses Cast. Deliberately absent:
// a "show points & regions to players" default. That switch starts off on every
// cast on purpose, so a forgotten setting can never reveal a secret.
//
// Also gone (2026-12-07): a "table opens on" choice and a grid-on-cast choice.
// The table always goes to a second display when there is one (the main process
// decides, see electron/main/vtt.ts), and the grid keeps whatever it was last set
// to. Older builds stored `tableDisplay` and `gridOnCast` here; `clean` drops them.
import { createPref } from './prefs'

export interface CastDefaults {
  /** Start with fog of war on (only meaningful for a map that has walls). */
  fogOnCast: boolean
}

export const castDefaults = createPref<CastDefaults>('dmforge:cast-defaults', raw => ({
  fogOnCast: raw.fogOnCast !== false,
}))
