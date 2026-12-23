// path: src/components/map/GridSetupPanel.tsx
// The Grid tool's panel: how this map's battle grid is set, and the controls to
// set it by hand. The canvas does the real work (drag a box round a square);
// this is the readout, the fine-tuning and the shortcuts.
//
// Same chrome as the travel panel, since the two tools take turns in the same
// corner of the map.
import { useEffect, useState } from 'react'
import { Grid3x3, X, Lock, Move, SquareDashed, Trash2, Eye } from 'lucide-react'
import type { MapGridState } from '../../hooks/useMapGrid'
import { gridCount, MIN_GRID_SQUARE } from '../../utils/mapGrid'

const ACCENT = '#c8733a'

export default function GridSetupPanel({ g, natural, onClose }: {
  g: MapGridState
  natural: { w: number; h: number } | null
  onClose: () => void
}) {
  const grid = g.saved
  const count = grid && natural ? gridCount(grid, natural) : null
  // Seeded from the current grid, so "Fit" with no typing changes nothing.
  const [across, setAcross] = useState('')
  useEffect(() => {
    setAcross(count ? String(Math.round(count.cols)) : '')
  }, [grid?.square, natural?.w])

  const set = (patch: Partial<{ square: number; offsetX: number; offsetY: number }>) => {
    if (!grid) return
    g.commit({ ...grid, ...patch })
  }

  return (
    <div style={wrap} data-map-overlay
      onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <Grid3x3 size={13} style={{ color: ACCENT }} />
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.75)' }}>
          Battle grid
        </span>
        <button onClick={onClose} title="Done (Esc)"
          style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)', display: 'flex', padding: 2 }}>
          <X size={13} />
        </button>
      </div>

      <div style={{ overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* ── Where this grid came from ─────────────────────────────────── */}
        <div style={note}>
          {g.imported ? (
            <>
              <strong style={{ color: '#fff' }}>From the Dungeon Alchemist file.</strong>{' '}
              The import carries the exact grid, so there is nothing to line up.
            </>
          ) : grid ? (
            <>Drag a new box to redo it, or fine-tune below. It stays on the art at every zoom.</>
          ) : (
            <>
              <strong style={{ color: '#fff' }}>No grid yet.</strong>{' '}
              Zoom in and drag a box around one square of the map's own grid. Covering
              several squares is more accurate — say how many below.
            </>
          )}
        </div>

        {g.locked ? (
          <button onClick={g.unlock} style={{ ...btn, justifyContent: 'center' }}
            title="Only needed if the art and the file disagree">
            <Lock size={11} /> Adjust by hand anyway
          </button>
        ) : (
          <>
            {/* ── Drag mode ───────────────────────────────────────────── */}
            <div>
              <div style={label}>Dragging on the map</div>
              <div style={{ display: 'flex', gap: 4 }}>
                <Seg on={g.mode === 'draw'} onClick={() => g.setMode('draw')} icon={<SquareDashed size={11} />} text="Draw a square" />
                <Seg on={g.mode === 'move'} onClick={() => g.setMode('move')} icon={<Move size={11} />} text="Move grid" disabled={!grid} />
              </div>
              {g.mode === 'draw' && (
                <div style={{ ...row, marginTop: 7 }}>
                  <span style={rowLabel}>Box spans</span>
                  <input type="number" min={1} max={50} step={1} value={g.boxSquares}
                    onChange={e => g.setBoxSquares(Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))))}
                    style={{ ...field, width: 52 }} />
                  <span style={unit}>square{g.boxSquares === 1 ? '' : 's'} across</span>
                </div>
              )}
            </div>

            {/* ── Numbers ─────────────────────────────────────────────── */}
            {grid && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={label}>Fine-tune (image pixels)</div>
                <NumRow name="Square" value={grid.square} step={0.5} decimals={2}
                  onChange={v => set({ square: Math.max(MIN_GRID_SQUARE, v) })} />
                <NumRow name="Offset X" value={grid.offsetX} step={1} decimals={1}
                  onChange={v => set({ offsetX: v })} />
                <NumRow name="Offset Y" value={grid.offsetY} step={1} decimals={1}
                  onChange={v => set({ offsetY: v })} />
              </div>
            )}

            {/* ── Whole-map shortcut ───────────────────────────────────── */}
            {natural && (
              <div>
                <div style={label}>Or fit to the whole map</div>
                <div style={row}>
                  <input type="number" min={1} step={1} value={across} placeholder="e.g. 30"
                    onChange={e => setAcross(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') g.fitAcross(Number(across)) }}
                    style={{ ...field, width: 52 }} />
                  <span style={unit}>squares across</span>
                  <button onClick={() => g.fitAcross(Number(across))} disabled={!(Number(across) > 0)}
                    style={{ ...btn, marginLeft: 'auto', opacity: Number(across) > 0 ? 1 : 0.5 }}>
                    Fit
                  </button>
                </div>
                <div style={{ ...note, marginTop: 5, fontSize: 10.5 }}>
                  For battle maps whose grid runs edge to edge.
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Readout ───────────────────────────────────────────────────── */}
        {grid && count && (
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', lineHeight: 1.5 }}>
            {fmt(count.cols)} × {fmt(count.rows)} squares · {fmt(grid.square)} px each
            {g.onTable && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: ACCENT, marginTop: 3 }}>
                <Eye size={11} /> Players see this map — changes show there live
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 6 }}>
          {grid && !g.locked && (
            <button onClick={() => g.commit(null)} style={btn} title="Remove this map's grid">
              <Trash2 size={11} /> Clear
            </button>
          )}
          <button onClick={onClose}
            style={{ ...btn, marginLeft: 'auto', background: 'rgba(200,115,58,0.22)', borderColor: 'rgba(200,115,58,0.45)', color: ACCENT }}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString()

function NumRow({ name, value, step, decimals, onChange }: {
  name: string; value: number; step: number; decimals: number; onChange: (v: number) => void
}) {
  // Typed into freely; committed when it parses, so "12." mid-typing is fine.
  const shown = Number(value.toFixed(decimals))
  const [text, setText] = useState(String(shown))
  useEffect(() => { setText(String(shown)) }, [shown])
  return (
    <div style={row}>
      <span style={rowLabel}>{name}</span>
      <input type="number" step={step} value={text}
        onChange={e => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(v)) onChange(v)
        }}
        style={{ ...field, width: 70 }} />
      <span style={{ display: 'flex', gap: 2, marginLeft: 'auto' }}>
        <button style={nudge} title={`−${step}`} onClick={() => onChange(value - step)}>−</button>
        <button style={nudge} title={`+${step}`} onClick={() => onChange(value + step)}>+</button>
      </span>
    </div>
  )
}

function Seg({ on, onClick, icon, text, disabled }: {
  on: boolean; onClick: () => void; icon: React.ReactNode; text: string; disabled?: boolean
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      style={{
        ...btn, flex: 1, justifyContent: 'center',
        background: on ? 'rgba(200,115,58,0.22)' : 'rgba(255,255,255,0.06)',
        borderColor: on ? 'rgba(200,115,58,0.45)' : 'rgba(255,255,255,0.12)',
        color: on ? ACCENT : 'rgba(255,255,255,0.6)',
        opacity: disabled ? 0.4 : 1, cursor: disabled ? 'default' : 'pointer',
      }}>
      {icon} {text}
    </button>
  )
}

const wrap: React.CSSProperties = {
  width: 248, display: 'flex', flexDirection: 'column',
  background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)',
  border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, overflow: 'hidden',
  fontFamily: 'var(--font-ui)', color: 'rgba(255,255,255,0.85)',
  maxHeight: 'calc(100% - 100px)',
}
const label: React.CSSProperties = {
  fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
  color: 'rgba(255,255,255,0.45)', marginBottom: 6,
}
const note: React.CSSProperties = { fontSize: 11, color: 'rgba(255,255,255,0.6)', lineHeight: 1.5 }
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 }
const rowLabel: React.CSSProperties = { fontSize: 11, color: 'rgba(255,255,255,0.6)', width: 60, flexShrink: 0 }
const unit: React.CSSProperties = { fontSize: 10.5, color: 'rgba(255,255,255,0.45)' }
const field: React.CSSProperties = {
  height: 24, fontSize: 11.5, padding: '0 6px', background: 'rgba(255,255,255,0.08)',
  border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, color: '#fff', outline: 'none',
}
const btn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)',
  borderRadius: 4, padding: '3px 8px', fontSize: 11, cursor: 'pointer',
}
const nudge: React.CSSProperties = { ...btn, width: 22, height: 22, padding: 0, justifyContent: 'center' }
