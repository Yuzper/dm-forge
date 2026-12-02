// path: src/utils/mapGrid.ts
// A map's battle grid as the DM's own canvases see it.
//
// The grid is stored once, on the map row (`maps.grid`), in the image's own
// pixels: how wide one square is and where the first gridline falls. Because
// it is image pixels and not screen pixels, it rides along with the art at any
// zoom on the DM's canvas and at the physical scale on the table -- there is
// nothing to keep in step when either one zooms or pans.
//
// Where it comes from:
//   · a Dungeon Alchemist (or other Universal VTT / Foundry) import writes the
//     exact grid from the file, marked `source: 'import'`
//   · anything else is set by the DM with the Grid tool, `source: 'manual'`
//   · grids saved before the source was recorded have none, and are treated
//     as hand-set (editable) without claiming to be either
//
// The table only ever receives square + offsets (see parseMapGrid in
// castProjection.ts); `source` is DM-side bookkeeping.
import type { MapGrid } from '../vtt/protocol'
import { createPref } from './prefs'

export type GridSource = 'import' | 'manual'

export interface StoredMapGrid extends MapGrid {
  source?: GridSource
}

export interface GridPoint { x: number; y: number }
export interface Size { w: number; h: number }

/** Smallest square, in image px, the tool will produce. Below it a grid is noise. */
export const MIN_GRID_SQUARE = 4

/** Read `maps.grid`, tolerating anything malformed. */
export function parseStoredGrid(raw: string | null | undefined): StoredMapGrid | null {
  if (!raw) return null
  try {
    const g = JSON.parse(raw)
    if (!g || typeof g !== 'object') return null
    const square = Number(g.square)
    if (!Number.isFinite(square) || square <= 0) return null
    const out: StoredMapGrid = {
      square,
      offsetX: Number.isFinite(Number(g.offsetX)) ? Number(g.offsetX) : 0,
      offsetY: Number.isFinite(Number(g.offsetY)) ? Number(g.offsetY) : 0,
    }
    if (g.source === 'import' || g.source === 'manual') out.source = g.source
    return out
  } catch {
    return null
  }
}

export function serializeStoredGrid(g: StoredMapGrid): string {
  return JSON.stringify({
    square: g.square, offsetX: g.offsetX, offsetY: g.offsetY,
    ...(g.source ? { source: g.source } : {}),
  })
}

const wrap = (v: number, m: number) => ((v % m) + m) % m

/**
 * The same grid with its offsets folded into [0, square). Dragging the grid
 * around would otherwise leave offsets like -3417 that mean exactly what 23
 * does but read as nonsense in the panel.
 */
export function normaliseGrid(g: StoredMapGrid): StoredMapGrid {
  const square = Math.max(MIN_GRID_SQUARE, g.square)
  return { ...g, square, offsetX: wrap(g.offsetX, square), offsetY: wrap(g.offsetY, square) }
}

/** A square box dragged from `start` towards `end`: the side is the longer leg. */
export function squareBox(start: GridPoint, end: GridPoint): { x: number; y: number; side: number } {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  return {
    x: dx < 0 ? start.x - side : start.x,
    y: dy < 0 ? start.y - side : start.y,
    side,
  }
}

/**
 * The grid a dragged box describes: the box is `squares` squares across, and
 * its corner sits on a gridline. Covering several squares is the accurate way
 * to do it -- a one-pixel slip is spread over all of them.
 */
export function gridFromBox(box: { x: number; y: number; side: number }, squares: number): StoredMapGrid {
  const n = Math.max(1, Math.round(squares))
  return normaliseGrid({ square: box.side / n, offsetX: box.x, offsetY: box.y, source: 'manual' })
}

/** How many squares the grid lays across the whole image. */
export function gridCount(g: MapGrid, natural: Size): { cols: number; rows: number } {
  return { cols: natural.w / g.square, rows: natural.h / g.square }
}

/**
 * Every gridline inside the image, in image px. Null when there would be more
 * than `max` on an axis: a grid that dense cannot be read, and drawing tens of
 * thousands of lines would only make the canvas crawl.
 */
export function gridLines(g: MapGrid, natural: Size, max = 2000): { xs: number[]; ys: number[] } | null {
  if (!(g.square > 0) || natural.w <= 0 || natural.h <= 0) return null
  const { cols, rows } = gridCount(g, natural)
  if (cols > max || rows > max) return null
  const axis = (offset: number, len: number) => {
    const out: number[] = []
    for (let v = wrap(offset, g.square); v <= len + 0.01; v += g.square) out.push(v)
    return out
  }
  return { xs: axis(g.offsetX, natural.w), ys: axis(g.offsetY, natural.h) }
}

/** Whether the DM's canvases draw the grid over the art. One switch for all maps. */
export const mapGridView = createPref<{ shown: boolean }>('dmforge:map-grid-view', raw => ({
  shown: raw.shown !== false,
}))
