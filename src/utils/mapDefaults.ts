// path: src/utils/mapDefaults.ts
// What a newly placed pin or drawn region starts as. Existing pins and regions are
// never touched: this only seeds new ones.
//
// None of it is a setting any more (removed 2026-12-07): new pins, region fills
// and region outlines all start in the DM's accent colour from Appearance, at a
// fixed fill strength, and each can be changed after placing. Older builds kept
// these in localStorage under `dmforge:map-defaults`; that key is now unused.
import { cleanHex } from './prefs'
import { sharedStore } from '../store/shared'
import { DEFAULT_ACCENT } from '../constants/themes'

/** Fill opacity of a new region, 0–1. */
export const NEW_REGION_OPACITY = 0.2

/** The colour a new pin, region fill or region outline starts as: the accent colour. */
export function newFeatureColor(accent: string = sharedStore.getState().appearance.accent): string {
  return cleanHex(accent, DEFAULT_ACCENT)
}
