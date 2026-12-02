// path: src/hooks/useMapGrid.ts
// A map's battle grid on a DM canvas: which grid is in force, whether it is
// drawn, and the Grid tool that lets the DM set one by hand.
//
// The grid in force is the row's `maps.grid`, unless it was edited this run
// (the store's mapGrids), so the world map, an article's map and the table
// panel all agree the moment any of them changes it.
//
// Setting it by hand, with the Grid tool up:
//   · Draw  — drag a box around one square of the map's own grid art (or
//             several, saying how many), and the grid takes that size with a
//             line on the box's corner. The whole grid follows the drag live.
//   · Move  — drag to slide the grid without changing its size.
//   · keys  — arrows nudge it a pixel (Shift: 10), - and + resize it.
// A grid that came from a Dungeon Alchemist import is exact, so it is locked
// until the DM explicitly asks to adjust it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GameMap } from '../types'
import { useStore } from '../store/store'
import {
  gridFromBox, mapGridView, MIN_GRID_SQUARE, normaliseGrid, parseStoredGrid, squareBox,
  type GridPoint, type StoredMapGrid,
} from '../utils/mapGrid'
import type { ImgBounds } from './useMapViewport'

export type GridToolMode = 'draw' | 'move'

/** The parts of useMapViewport the tool needs to turn a pointer into image px. */
interface ViewportRefs {
  containerRef: React.RefObject<HTMLDivElement | null>
  scaleRef: React.MutableRefObject<number>
  offsetRef: React.MutableRefObject<{ x: number; y: number }>
  imgBoundsRef: React.MutableRefObject<ImgBounds | null>
}

/** A box smaller than this, in screen px, was a click rather than a drag. */
const MIN_DRAG_PX = 6

const SHRINK_KEYS = new Set(['-', '_', '[', '{'])
const GROW_KEYS = new Set(['+', '=', ']', '}'])

export function useMapGrid({ map, natural, vp, topInset = 0, active, onExit }: {
  map: GameMap | null
  natural: { w: number; h: number } | null
  vp: ViewportRefs
  /** Chrome above the canvas inside the measured container (the hub's tab strip). */
  topInset?: number
  /** The Grid tool is the current tool. */
  active: boolean
  /** Esc: hand the canvas back. */
  onExit?: () => void
}) {
  const mapId = map?.id ?? null
  const edited = useStore(s => (mapId != null ? s.mapGrids[mapId] : undefined))
  const saveMapGrid = useStore(s => s.saveMapGrid)
  const onTable = useStore(s => mapId != null && s.castMapId === mapId)
  const json = edited !== undefined ? edited : (map?.grid ?? null)
  const saved = useMemo(() => parseStoredGrid(json), [json])

  const { shown } = mapGridView.use()
  const toggleShown = useCallback(() => mapGridView.set({ shown: !mapGridView.get().shown }), [])

  const [mode, setMode] = useState<GridToolMode>('draw')
  const [boxSquares, setBoxSquares] = useState(1)
  // An imported grid is exact; unlocking it is per visit to the tool.
  const [unlocked, setUnlocked] = useState(false)
  // Live while a drag is in flight; committed (saved, cast) on release.
  const [draft, setDraftState] = useState<StoredMapGrid | null>(null)
  const draftRef = useRef<StoredMapGrid | null>(null)
  const setDraft = (g: StoredMapGrid | null) => { draftRef.current = g; setDraftState(g) }
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; side: number } | null>(null)
  const gesture = useRef<{ kind: GridToolMode; start: GridPoint; startGrid: StoredMapGrid | null } | null>(null)

  useEffect(() => {
    setDraft(null); setDraftBox(null); gesture.current = null
    setUnlocked(false); setMode('draw')
  }, [mapId])
  useEffect(() => { if (!active) { setDraft(null); setDraftBox(null); gesture.current = null; setUnlocked(false) } }, [active])

  const imported = saved?.source === 'import'
  const locked = imported && !unlocked
  const grid = draft ?? saved

  const commit = useCallback((next: StoredMapGrid | null) => {
    if (mapId == null) return
    // Any hand edit makes the grid the DM's, even one that began as an import.
    saveMapGrid(mapId, next ? normaliseGrid({ ...next, source: 'manual' }) : null)
  }, [mapId, saveMapGrid])

  // Client px → image px. Not clamped: the Move drag has to keep tracking past
  // the edge of the art, and a box may hang off it.
  const toImage = useCallback((clientX: number, clientY: number): GridPoint | null => {
    const el = vp.containerRef.current
    const ib = vp.imgBoundsRef.current
    if (!el || !ib || !natural || ib.w <= 0) return null
    const rect = el.getBoundingClientRect()
    const innerX = (clientX - rect.left - vp.offsetRef.current.x) / vp.scaleRef.current
    const innerY = (clientY - rect.top - topInset - vp.offsetRef.current.y) / vp.scaleRef.current
    return {
      x: (innerX - ib.left) * (natural.w / ib.w),
      y: (innerY - ib.top) * (natural.h / ib.h),
    }
  }, [vp, natural, topInset])

  /** Screen px per image px at the current zoom. */
  const screenPerImage = () => {
    const ib = vp.imgBoundsRef.current
    return ib && natural && natural.w > 0 ? (ib.w / natural.w) * vp.scaleRef.current : 1
  }

  /** Mouse down on the canvas. True when the Grid tool took the gesture. */
  const onDown = (e: React.MouseEvent): boolean => {
    if (!active || locked || e.button !== 0 || !natural) return false
    const p = toImage(e.clientX, e.clientY)
    if (!p) return false
    if (mode === 'move') {
      if (!saved) return false
      gesture.current = { kind: 'move', start: p, startGrid: saved }
      return true
    }
    // A box has to start on the art: there is no grid out in the letterbox.
    if (p.x < 0 || p.y < 0 || p.x > natural.w || p.y > natural.h) return false
    gesture.current = { kind: 'draw', start: p, startGrid: saved }
    return true
  }

  const onMove = (e: React.MouseEvent): boolean => {
    const g = gesture.current
    if (!g) return false
    const p = toImage(e.clientX, e.clientY)
    if (!p) return true
    if (g.kind === 'move' && g.startGrid) {
      setDraft({
        ...g.startGrid,
        offsetX: g.startGrid.offsetX + (p.x - g.start.x),
        offsetY: g.startGrid.offsetY + (p.y - g.start.y),
      })
      return true
    }
    const box = squareBox(g.start, p)
    setDraftBox(box)
    const bigEnough = box.side * screenPerImage() >= MIN_DRAG_PX && box.side / boxSquares >= MIN_GRID_SQUARE
    setDraft(bigEnough ? gridFromBox(box, boxSquares) : null)
    return true
  }

  const onUp = (): boolean => {
    const g = gesture.current
    if (!g) return false
    gesture.current = null
    const next = draftRef.current
    setDraftBox(null)
    setDraft(null)
    if (next) commit(next)
    return true
  }

  // ── Keys ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (e.key === 'Escape') { onExit?.(); return }
      // Ctrl/Cmd chords belong to the app. AltGr arrives as Ctrl+Alt and is how
      // many layouts type [ and ], so that one is let through.
      if ((e.ctrlKey || e.metaKey) && !e.altKey) return
      if (!saved || locked) return
      const step = e.shiftKey ? 10 : 1
      let next: StoredMapGrid | null = null
      if (e.key === 'ArrowLeft') next = { ...saved, offsetX: saved.offsetX - step }
      else if (e.key === 'ArrowRight') next = { ...saved, offsetX: saved.offsetX + step }
      else if (e.key === 'ArrowUp') next = { ...saved, offsetY: saved.offsetY - step }
      else if (e.key === 'ArrowDown') next = { ...saved, offsetY: saved.offsetY + step }
      else if (SHRINK_KEYS.has(e.key) || GROW_KEYS.has(e.key)) {
        // Matched on the character, not the key position: on a Danish or German
        // keyboard the US "-" position types "+". Shift gives the fine step, and
        // with Shift the US keys type _ + { } -- all listed.
        const d = (SHRINK_KEYS.has(e.key) ? -1 : 1) * (e.shiftKey ? 0.1 : 0.5)
        next = { ...saved, square: Math.max(MIN_GRID_SQUARE, saved.square + d) }
      }
      if (!next) return
      e.preventDefault()
      commit(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, saved, locked, commit, onExit])

  /** The whole map is `n` squares across, lines flush with its edges. */
  const fitAcross = useCallback((n: number) => {
    if (!natural || !(n > 0)) return
    commit({ square: natural.w / n, offsetX: 0, offsetY: 0 })
  }, [natural, commit])

  return {
    /** The grid in force (the live draft while dragging). */
    grid,
    saved,
    imported,
    locked,
    unlock: () => setUnlocked(true),
    onTable,
    shown,
    toggleShown,
    mode, setMode,
    boxSquares, setBoxSquares,
    draftBox,
    onDown, onMove, onUp,
    commit,
    fitAcross,
  }
}

export type MapGridState = ReturnType<typeof useMapGrid>
