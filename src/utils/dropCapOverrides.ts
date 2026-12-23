// path: src/utils/dropCapOverrides.ts
// Drop caps: how tall the first letter of a text is set, in lines (0 = none).
//
// Since 2026-12-07 this is a formatting choice each text makes in its editor
// toolbar, stored in the text itself as the ProseMirror doc attribute `dropCap`
// (a number of lines, 0 for none). It travels with the text and works in both
// designs. A text that never made the choice (dropCap missing or null) keeps the
// look it had before: that used to come from Settings → Appearance (on for
// articles in the Journal design, for notes too if "Drop caps in notes too" was
// on) plus an optional per-page override kept on this device. Both are read here,
// never written any more: choosing a drop cap in the toolbar writes the text and
// clears the old override.
import { useSyncExternalStore, useCallback } from 'react'
import { DROP_CAP_LINES, type Appearance } from '../constants/themes'

export type DropCapOverride = 'on' | 'off'
/** Where a rich editor sits: wiki article bodies, or any kind of note. */
export type DropCapKind = 'article' | 'note'

/** The sizes the editor's drop-cap menu offers, in lines. */
export const DROP_CAP_CHOICES = [2, 3, 4, 5] as const

const KEY = 'dmforge:dropcap-overrides'
const listeners = new Set<() => void>()
let cache: Record<string, DropCapOverride> | null = null

function read(): Record<string, DropCapOverride> {
  if (cache) return cache
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    cache = raw && typeof raw === 'object' ? raw : {}
  } catch { cache = {} }
  return cache!
}

function clearOverride(id: string): void {
  if (!(id in read())) return
  const next = { ...read() }
  delete next[id]
  cache = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage full or blocked: keep in memory */ }
  listeners.forEach(l => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The page's old device-local override, if it has one, and a way to forget it. */
export function useLegacyDropCapOverride(id: string | undefined): [DropCapOverride | undefined, () => void] {
  const value = useSyncExternalStore(subscribe, () => (id ? read()[id] : undefined))
  const clear = useCallback(() => { if (id) clearOverride(id) }, [id])
  return [value, clear]
}

/** A stored doc attribute made into a line count, or null when the text never chose. */
export function docDropCapLines(attr: unknown): number | null {
  if (typeof attr !== 'number' || !Number.isFinite(attr)) return null
  if (attr <= 0) return 0
  return Math.min(DROP_CAP_LINES.max, Math.max(DROP_CAP_LINES.min, Math.round(attr * 2) / 2))
}

/** Lines for a text that never chose a drop cap: what it showed before the choice moved into the editor. */
export function undecidedDropCapLines(a: Appearance, kind: DropCapKind, override?: DropCapOverride): number {
  if (a.design !== 'journal') return 0
  const on = override ? override === 'on' : a.dropCap && (kind === 'article' || a.dropCapNotes)
  return on ? docDropCapLines(a.dropCapLines) || DROP_CAP_LINES.default : 0
}
