// path: src/components/map/MapGridLayer.tsx
// The battle grid over the art on the DM's canvas.
//
// Rendered inside the host's transformed container and sized to the fitted
// image box, like the wall and shape layers, so zooming and panning carry it
// with the map for free: the lines are placed in the image's own pixels
// (src/utils/mapGrid.ts) and never need recomputing for a new zoom level.
// Only the stroke width divides by zoom, so a gridline stays one screen pixel
// thick however far in or out the DM goes.
import { useMemo } from 'react'
import { Grid3x3 } from 'lucide-react'
import type { MapGrid } from '../../vtt/protocol'
import { gridLines } from '../../utils/mapGrid'

/** Below this many screen px per square the grid is a moiré, not a grid. */
const MIN_SCREEN_SQUARE = 5

export default function MapGridLayer({
  grid, natural, box, scale, color = '#ffffff', opacity = 0.35, highlight = false, draftBox = null,
}: {
  grid: MapGrid | null
  natural: { w: number; h: number } | null
  /** The fitted image box, in pre-zoom container px. */
  box: { w: number; h: number }
  /** The canvas zoom. */
  scale: number
  color?: string
  opacity?: number
  /** The Grid tool is up: draw it so it can be lined up against the art. */
  highlight?: boolean
  /** The box being dragged out by the Grid tool, in image px. */
  draftBox?: { x: number; y: number; side: number } | null
}) {
  const kx = natural && natural.w > 0 ? box.w / natural.w : 0
  const ky = natural && natural.h > 0 ? box.h / natural.h : 0

  // Independent of zoom, so panning and zooming never rebuild the path.
  const d = useMemo(() => {
    if (!grid || !natural || kx <= 0 || ky <= 0) return null
    const lines = gridLines(grid, natural)
    if (!lines) return null
    let path = ''
    for (const x of lines.xs) path += `M${(x * kx).toFixed(2)} 0V${box.h.toFixed(2)}`
    for (const y of lines.ys) path += `M0 ${(y * ky).toFixed(2)}H${box.w.toFixed(2)}`
    return path
  }, [grid?.square, grid?.offsetX, grid?.offsetY, natural?.w, natural?.h, box.w, box.h, kx, ky])

  if (!natural || box.w <= 0 || box.h <= 0) return null
  const screenSquare = grid ? grid.square * kx * scale : 0
  const legible = screenSquare >= MIN_SCREEN_SQUARE
  if (!draftBox && (!d || !legible)) return null

  const w = (n: number) => n / scale
  return (
    <svg
      width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      {d && legible && (
        highlight ? (
          // Two strokes while lining up: a dark shadow under a bright line, so
          // the grid reads over both a sunlit courtyard and a black cave.
          <>
            <path d={d} fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={w(3)} />
            <path d={d} fill="none" stroke="#e8c15a" strokeOpacity={0.95} strokeWidth={w(1.2)} />
          </>
        ) : (
          <path d={d} fill="none" stroke={color} strokeOpacity={opacity} strokeWidth={w(1)} />
        )
      )}
      {draftBox && draftBox.side > 0 && (
        <rect
          x={draftBox.x * kx} y={draftBox.y * ky}
          width={draftBox.side * kx} height={draftBox.side * ky}
          fill="rgba(232,193,90,0.12)" stroke="#e8c15a"
          strokeWidth={w(2)} strokeDasharray={`${w(6)} ${w(4)}`}
        />
      )}
    </svg>
  )
}

/**
 * The grid switch in the zoom cluster. With no grid on the map it offers to set
 * one up instead of toggling nothing.
 */
export function GridToggle({ hasGrid, shown, onToggle, onSetUp, dark = false }: {
  hasGrid: boolean
  shown: boolean
  onToggle: () => void
  /** Absent where the map is only being browsed. */
  onSetUp?: () => void
  dark?: boolean
}) {
  const on = hasGrid && shown
  const idle = dark ? 'rgba(255,255,255,0.4)' : 'var(--text-muted)'
  return (
    <button
      onClick={hasGrid ? onToggle : onSetUp}
      disabled={!hasGrid && !onSetUp}
      title={hasGrid
        ? (shown ? 'Hide the battle grid' : 'Show the battle grid')
        : onSetUp ? 'No battle grid yet: set one up' : 'This map has no battle grid'}
      style={{
        background: 'none', border: 'none', display: 'flex', alignItems: 'center', padding: '0 2px',
        color: on ? '#c8733a' : idle, opacity: !hasGrid && !onSetUp ? 0.4 : 1,
        cursor: !hasGrid && !onSetUp ? 'default' : 'pointer',
      }}
    >
      <Grid3x3 size={12} />
    </button>
  )
}
