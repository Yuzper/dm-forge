// path: src/components/map/CastMapButton.tsx
// "Show players" — puts this map on the players' screen (internally: casting to
// the table). Sits beside the Contents toggle on every map surface: the campaign
// world map, session maps and wiki/article maps (the last two share MapCanvas).
//
// Visual language (2026-12-08, "players' screen"): plain words, no metaphor.
// Idle it is a quiet control like its neighbours; while the players see this map
// it is filled with the accent and says so, so the state reads at a glance.
//
// Clicking is a toggle, so the same button takes the map off the table again.
// Casting opens the table window if it is closed — "cast" means show it, and a
// button that silently did nothing because a window was shut would be a bug
// report waiting to happen.
//
// The two hosts have different chrome (MapCanvas floats dark controls over the
// art; the hub map has its own strip), so the look is a variant rather than
// two copies of the component.
import { Eye, ScreenShare } from 'lucide-react'
import { useStore } from '../../store/store'
import type { GameMap, MapShape, MapShapeLayer, MapWall, POI } from '../../types'

export type CastButtonVariant = 'canvas' | 'hub'

export default function CastMapButton({ map, pois = [], ghostIds, shapes, shapeLayers, walls, variant = 'canvas' }: {
  map: GameMap | null
  /**
   * The points currently on screen for the DM — already filtered by whichever
   * layers and visits they have enabled. Captured as-is at the moment of the
   * click; the host does the filtering because only it knows the rules.
   */
  pois?: POI[]
  /** Of those, the ones drawn dimmed (ghosted visit layers). */
  ghostIds?: number[]
  /** Drawing-layer regions, with their layers so visibility can be resolved. */
  shapes?: MapShape[]
  shapeLayers?: MapShapeLayer[]
  /** Sight-blocking walls, for fog of war. Kept DM-side; never sent as-is. */
  walls?: MapWall[]
  variant?: CastButtonVariant
}) {
  const castMapId = useStore(s => s.castMapId)
  const castMap = useStore(s => s.castMap)
  const blankTable = useStore(s => s.blankTable)

  // A mapless scene has no image to show.
  const castable = !!map?.image_path
  const on = !!map && castMapId === map.id

  if (!map) return null

  const base: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 4,
    borderRadius: 4, fontSize: 11,
    cursor: castable ? 'pointer' : 'not-allowed',
    opacity: castable ? 1 : 0.45,
    transition: 'all var(--transition)',
  }

  // Showing: filled with the accent, its label in the colour that reads on it.
  const live: React.CSSProperties = {
    background: 'var(--gold)', border: '1px solid var(--gold)',
    color: 'var(--text-inverse)', fontWeight: 600,
  }
  const skin: React.CSSProperties = variant === 'canvas'
    ? {
        padding: '4px 8px',
        backdropFilter: 'blur(8px)',
        ...(on ? live : {
          background: 'rgba(21,18,14,0.85)',
          border: '1px solid var(--border-light)',
          // Light, not the theme's text colour: this sits on a dark overlay in
          // every base, and a light base's text colour is dark.
          color: 'rgba(255,255,255,0.8)',
        }),
      }
    : {
        padding: '3px 8px',
        ...(on ? live : {
          background: 'rgba(255,255,255,0.06)',
          border: '1px solid rgba(255,255,255,0.12)',
          color: 'rgba(255,255,255,0.6)',
        }),
      }

  return (
    <button
      onClick={e => {
        e.stopPropagation()
        if (!castable) return
        if (on) blankTable()
        else void castMap(map, { pois, ghostIds, shapes, shapeLayers, walls })
      }}
      disabled={!castable}
      title={
        !castable ? 'This scene has no map image to show'
          : on ? "Your players see this map. Click to hide it from them."
          : "Show this map on the players' screen"
      }
      style={{ ...base, ...skin }}
    >
      {on ? <Eye size={12} /> : <ScreenShare size={12} />} {on ? 'Players see this' : 'Show players'}
    </button>
  )
}
