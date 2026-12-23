// path: src/components/TableCastPanel.tsx
// The DM's control surface for the players' screen (internally "the table").
//
// Visual language (2026-12-08): plain words, no metaphor. "Players' screen",
// "Show players", "Hide map"; the accent marks what the players can see now.
//
// It does not own the cast — the shared store does (see shared.ts), because a
// map can be put on the table from the Cast button beside Contents on the
// world map, a session map or a wiki map without this panel ever being opened.
//
// Shape, after the controls outgrew a single scrolling column:
//
//   · an action row that never moves, because opening, blanking and going
//     fullscreen are needed from either tab and sometimes in a hurry
//   · Play — what you touch during a session: the map, the fog, the party,
//     the grid lines and whether the players see points and regions
//   · Setup — what you set once per television (a map's grid is set on the
//     map itself, with the Grid tool; this only reports it)
//
// The ordering used to be the other way round, so mid-session you scrolled
// past a TV diagonal you set in March to reach the camera. Splitting by how
// often a thing is touched, rather than by what it configures, is the whole
// point of the tabs.
//
// Most of Play is the minimap itself: aiming, the party and the doors all act
// on the picture now rather than on a list beside it. See TableMinimap.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ScreenShare, X, Maximize2, Minimize2, Grid3x3, EyeOff,
  Crosshair, AlertTriangle, DoorOpen, Users,
} from 'lucide-react'
import { useStore } from '../store/store'
import type { VTTDisplayInfo } from '../types'
import {
  loadScreenCalibration, pxPerInchFromDiagonal, saveScreenCalibration,
} from '../vtt/calibration'
import { POI_LABEL_SIZE_MAX, POI_LABEL_SIZE_MIN } from '../vtt/protocol'
import { panToCentre, percentToImage, tableScale } from '../vtt/camera'
import TableMinimap from './vtt/TableMinimap'
import { useThrottledCommit } from '../hooks/useThrottledCommit'

type Tab = 'play' | 'setup'

const SIZE_KEY = 'dmforge:vtt:panel-size'
const MIN_W = 300
const MAX_W = 900
const MIN_H = 340

interface PanelSize { w: number; h: number }

function loadSize(): PanelSize {
  const fallback = { w: 360, h: 560 }
  try {
    const raw = localStorage.getItem(SIZE_KEY)
    if (!raw) return fallback
    const p = JSON.parse(raw)
    const w = Number(p?.w), h = Number(p?.h)
    if (!Number.isFinite(w) || !Number.isFinite(h)) return fallback
    return { w, h }
  } catch {
    return fallback
  }
}

export default function TableCastPanel() {
  const setTableCastOpen = useStore(s => s.setTableCastOpen)

  const status = useStore(s => s.tableStatus)
  const setTableStatus = useStore(s => s.setTableStatus)
  const castMapId = useStore(s => s.castMapId)
  const castMapName = useStore(s => s.castMapName)
  const castGrid = useStore(s => s.castGrid)
  const castGridSource = useStore(s => s.castGridSource)
  const castImage = useStore(s => s.castImage)
  const castPois = useStore(s => s.castPois)
  const castShapes = useStore(s => s.castShapes)
  const castWalls = useStore(s => s.castWalls)
  const castViewers = useStore(s => s.castViewers)
  const castShowFog = useStore(s => s.castShowFog)
  const setCastShowFog = useStore(s => s.setCastShowFog)
  const addCastViewer = useStore(s => s.addCastViewer)
  const moveCastViewer = useStore(s => s.moveCastViewer)
  const removeCastViewer = useStore(s => s.removeCastViewer)
  const clearCastViewers = useStore(s => s.clearCastViewers)
  const toggleCastDoor = useStore(s => s.toggleCastDoor)
  const castShowPois = useStore(s => s.castShowPois)
  const setCastShowPois = useStore(s => s.setCastShowPois)
  const castViewport = useStore(s => s.castViewport)
  const calibration = useStore(s => s.tableCalibration)
  const blankTable = useStore(s => s.blankTable)
  const setCastViewport = useStore(s => s.setCastViewport)
  const setTableCalibration = useStore(s => s.setTableCalibration)
  const [gridColorDraft, setGridColorDraft, flushGridColor] = useThrottledCommit(
    calibration.gridColor, v => setTableCalibration({ gridColor: v }))
  const [gridOpacityDraft, setGridOpacityDraft, flushGridOpacity] = useThrottledCommit(
    calibration.gridOpacity, v => setTableCalibration({ gridOpacity: v }))
  const [labelSizeDraft, setLabelSizeDraft, flushLabelSize] = useThrottledCommit(
    calibration.poiLabelSize, v => setTableCalibration({ poiLabelSize: v }))

  const [tab, setTab] = useState<Tab>('play')
  // "Add party" arms this; the next click on the minimap chooses the spot.
  const [placingParty, setPlacingParty] = useState(false)
  const [size, setSize] = useState<PanelSize>(loadSize)
  const [displays, setDisplays] = useState<VTTDisplayInfo[]>([])
  const [pickedDisplay, setPickedDisplay] = useState<number | null>(null)
  const [diagonal, setDiagonal] = useState(55)

  useEffect(() => {
    void window.api.vttStatus().then(setTableStatus)
    void window.api.vttListDisplays().then(ds => {
      setDisplays(ds)
      // A second display if there is one, else the only screen.
      setPickedDisplay(prev => prev ?? ds.find(d => !d.primary)?.id ?? ds[0]?.id ?? null)
    })
    return window.api.onVTTStatus(setTableStatus)
  }, [setTableStatus])

  // ── Resize ──────────────────────────────────────────────────────────────────
  // The panel is pinned to the bottom-right, so the grip is the opposite
  // corner and dragging it away from that anchor is what grows the box.
  const resizeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    resizeRef.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h }
    const move = (ev: PointerEvent) => {
      const s = resizeRef.current
      if (!s) return
      const next = {
        w: Math.max(MIN_W, Math.min(MAX_W, s.w - (ev.clientX - s.x))),
        h: Math.max(MIN_H, Math.min(window.innerHeight - 32, s.h - (ev.clientY - s.y))),
      }
      setSize(next)
    }
    const up = () => {
      resizeRef.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      // Written at the end of the gesture, not on every frame.
      setSize(cur => {
        try { localStorage.setItem(SIZE_KEY, JSON.stringify(cur)) } catch { /* private mode */ }
        return cur
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ── Calibration follows whichever display the table is actually on ──────────
  const activeDisplayId = status.open ? status.displayId : pickedDisplay
  useEffect(() => {
    if (activeDisplayId == null) return
    const saved = loadScreenCalibration(activeDisplayId)
    if (saved) {
      setDiagonal(saved.diagonalInches)
      setTableCalibration({ pxPerInch: saved.pxPerInch })
      return
    }
    const bounds = displays.find(d => d.id === activeDisplayId)?.bounds
    if (bounds) setTableCalibration({ pxPerInch: pxPerInchFromDiagonal(bounds, diagonal) })
    // `diagonal` is deliberately not a dependency: this is the load path, and
    // re-running it on every keystroke would fight the DM's own edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDisplayId, displays])


  const applyScreenCalibration = useCallback((nextDiagonal: number, nextPxPerInch: number) => {
    setDiagonal(nextDiagonal)
    setTableCalibration({ pxPerInch: nextPxPerInch })
    if (activeDisplayId != null) {
      saveScreenCalibration(activeDisplayId, { diagonalInches: nextDiagonal, pxPerInch: nextPxPerInch })
    }
  }, [activeDisplayId, setTableCalibration])

  const singleDisplay = displays.length < 2
  const pxPerInch = calibration.pxPerInch

  // How much map the table can hold. Its own reported size when it has sent
  // one; otherwise the chosen display, which is right the moment it opens
  // fullscreen. The 1080p last resort only shows before any table has existed.
  const tableSize = status.screen
    ?? displays.find(d => d.id === activeDisplayId)?.bounds
    ?? { width: 1920, height: 1080 }
  const screen = 'w' in tableSize ? tableSize : { w: tableSize.width, h: tableSize.height }

  const natural = castImage?.natural ?? { w: 0, h: 0 }
  const mapScale = tableScale(natural, castGrid, calibration, screen)
  const doors = castWalls.filter(w => w.kind === 'door')
  const openDoors = doors.filter(d => d.door_open).length

  const centreOn = useCallback((point: { x: number; y: number }) => {
    if (!castImage) return
    setCastViewport(panToCentre(castImage.natural, mapScale, screen, point))
  }, [castImage, mapScale, screen.w, screen.h, setCastViewport])

  // "Add party" no longer guesses a position (it used to drop the marker in the
  // middle of the players' current view): it arms placing, and the next click on
  // the minimap decides where the marker goes. Esc, a second press of the button,
  // or a new map all cancel it.
  const placeParty = (point: { x: number; y: number }) => {
    addCastViewer(point)
    setPlacingParty(false)
  }

  useEffect(() => { setPlacingParty(false) }, [castMapId])
  useEffect(() => {
    if (!placingParty) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlacingParty(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placingParty])

  // The minimap fills the body. Measured rather than derived from the panel width:
  // a scrollbar takes room out of the body, and the Journal design's scrollbar is
  // wider than the stock one, so a fixed `size.w - 20` overflowed it.
  const [bodyW, setBodyW] = useState(size.w)
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const measure = () => setBodyW(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const innerW = Math.max(120, bodyW - 20)

  return (
    <div style={{
      position: 'fixed', right: 16, bottom: 16, zIndex: 900,
      width: size.w, height: size.h, maxHeight: 'calc(100vh - 32px)',
      background: 'var(--bg-elevated)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius)', boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column',
    }}>
      {/* Resize grip, opposite the anchored corner. */}
      <div
        onPointerDown={startResize}
        title="Drag to resize"
        style={{
          position: 'absolute', left: 0, top: 0, width: 16, height: 16,
          cursor: 'nwse-resize', zIndex: 2,
          background: 'linear-gradient(135deg, var(--border-gold) 0 2px, transparent 2px 4px, var(--border-gold) 4px 6px, transparent 6px)',
          borderTopLeftRadius: 'var(--radius)', opacity: 0.6,
        }}
      />

      <header style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px 8px 20px',
        borderBottom: '1px solid var(--border)', flexShrink: 0,
      }}>
        <ScreenShare size={14} style={{ color: 'var(--gold)', flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>Players&rsquo; screen</span>
        {/* What the players see right now, in the accent when it is a map. */}
        <span
          title={status.open && castMapId != null ? `Your players see ${castMapName}` : undefined}
          style={{
            marginLeft: 'auto', minWidth: 0, fontSize: 10.5, padding: '1px 8px', borderRadius: 99,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            ...(status.open && castMapId != null
              ? { background: 'color-mix(in srgb, var(--gold) 16%, transparent)', color: 'var(--gold)' }
              : { background: 'var(--bg-hover)', color: 'var(--text-muted)' }),
          }}
        >
          {!status.open ? 'closed' : castMapId != null ? `showing ${castMapName}` : 'blank'}
        </span>
        <button onClick={() => setTableCastOpen(false)} title="Close panel" className="btn btn-ghost btn-sm" style={ICON}>
          <X size={13} />
        </button>
      </header>

      {/* Always visible: needed from either tab, sometimes in a hurry. */}
      <div style={{ display: 'flex', gap: 6, padding: '8px 10px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {!status.open ? (
          <button onClick={() => void window.api.vttOpen(pickedDisplay).then(setTableStatus)} className="btn btn-sm btn-primary" style={FILL}>
            <ScreenShare size={12} /> Open players&rsquo; screen
          </button>
        ) : (
          <>
            <button
              onClick={blankTable}
              disabled={castMapId == null}
              title={castMapId == null ? 'The players already see a blank screen' : "Take the map off the players' screen"}
              className="btn btn-sm" style={FILL}
            >
              <EyeOff size={12} /> Hide map
            </button>
            <button
              onClick={() => void window.api.vttSetFullscreen(!status.fullscreen).then(setTableStatus)}
              title={status.fullscreen ? 'Show it in a window' : 'Fill the screen'}
              className="btn btn-sm" style={FILL}
            >
              {status.fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              {status.fullscreen ? 'Window' : 'Fullscreen'}
            </button>
            <button onClick={() => void window.api.vttClose().then(setTableStatus)} className="btn btn-sm" style={FILL}>
              <X size={12} /> Close screen
            </button>
          </>
        )}
      </div>

      <div style={{ display: 'flex', gap: 2, padding: '6px 10px 0', flexShrink: 0 }}>
        <TabButton active={tab === 'play'} onClick={() => setTab('play')} label="Play" />
        <TabButton active={tab === 'setup'} onClick={() => setTab('setup')} label="Setup" />
      </div>

      <div ref={bodyRef} style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: 10, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {tab === 'play' ? (
          <>
            {castImage ? (
              <>
                <TableMinimap
                  imageUrl={castImage.url}
                  natural={castImage.natural}
                  scale={mapScale}
                  screen={screen}
                  pan={castViewport}
                  pois={castShowPois ? castPois : []}
                  shapes={castShowPois ? castShapes : []}
                  walls={castWalls}
                  viewers={castViewers}
                  showWalls={castShowFog}
                  width={innerW}
                  maxHeight={Math.max(140, size.h - 300)}
                  onCentre={centreOn}
                  onMoveViewer={moveCastViewer}
                  onRemoveViewer={removeCastViewer}
                  onToggleDoor={toggleCastDoor}
                  placing={placingParty}
                  onPlace={placeParty}
                />
                <Note>
                  {placingParty
                    ? <>Click the map where the party is standing · <strong>Esc</strong> cancels</>
                    : <>Drag to aim · drag the party · click a door to open or shut it
                      · click a pin to centre on it · right-click a party marker to remove it</>}
                </Note>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    onClick={() => centreOn({ x: castImage.natural.w / 2, y: castImage.natural.h / 2 })}
                    className="btn btn-sm" style={FILL}
                  >
                    <Crosshair size={12} /> Centre
                  </button>
                  <button
                    onClick={() => setPlacingParty(v => !v)}
                    title={placingParty ? 'Cancel placing' : 'Then click the map to choose where the party stands'}
                    className={placingParty ? 'btn btn-sm btn-primary' : 'btn btn-sm'} style={FILL}
                  >
                    <Users size={12} /> {placingParty ? 'Click the map…' : 'Add party'}
                  </button>
                </div>
              </>
            ) : (
              <Note>Show a map with the <strong>Show players</strong> button next to its Contents toggle, on the world map, a session map or a wiki map.</Note>
            )}

            <Section title="Fog of war">
              <label style={labelRow}>
                <input type="checkbox" checked={castShowFog} onChange={e => setCastShowFog(e.target.checked)} />
                Hide what the party cannot see
              </label>

              {castWalls.length === 0 ? (
                <Note icon={<AlertTriangle size={11} />}>
                  This map has no walls, so there is nothing to block sight.
                  Import a Dungeon Alchemist scene, or draw walls with the Walls tool.
                </Note>
              ) : !castShowFog ? (
                <Note>{castWalls.length} walls ready. Players currently see the whole map.</Note>
              ) : castViewers.length === 0 ? (
                <Note icon={<AlertTriangle size={11} />}>
                  Nobody placed, so the players&rsquo; screen is black. Press <strong>Add party</strong>, then click the
                  map where they are, or untick the box above to show the whole map.
                </Note>
              ) : (
                <>
                  <Row label="Party">
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {castViewers.length} marker{castViewers.length === 1 ? '' : 's'}
                    </span>
                    <button onClick={clearCastViewers} className="btn btn-sm">Clear</button>
                  </Row>
                  {doors.length > 0 && (
                    <Note icon={<DoorOpen size={11} />}>
                      {openDoors} of {doors.length} door{doors.length === 1 ? '' : 's'} open.
                      Click one on the map above to change it.
                    </Note>
                  )}
                </>
              )}
            </Section>

            <Section title="Grid">
              <Row label="Show">
                <input
                  type="checkbox" checked={calibration.showGrid}
                  onChange={e => setTableCalibration({ showGrid: e.target.checked })}
                />
                <input
                  type="color" value={gridColorDraft}
                  onChange={e => setGridColorDraft(e.target.value)}
                  onBlur={flushGridColor}
                  style={{ width: 28, height: 22, padding: 0, border: '1px solid var(--border)', background: 'none', cursor: 'pointer' }}
                />
                <input
                  type="range" min={0} max={1} step={0.05} value={gridOpacityDraft}
                  onChange={e => setGridOpacityDraft(Number(e.target.value))}
                  onPointerUp={flushGridOpacity}
                  style={{ flex: 1 }}
                />
              </Row>
            </Section>

            <Section title="Points of interest">
              <label style={labelRow}>
                <input
                  type="checkbox" checked={castShowPois}
                  onChange={e => setCastShowPois(e.target.checked)}
                />
                Show points &amp; regions to players
              </label>
              {castShowPois && (
                <Row label="Name size">
                  <input
                    type="range"
                    min={POI_LABEL_SIZE_MIN} max={POI_LABEL_SIZE_MAX} step={1}
                    value={labelSizeDraft}
                    onChange={e => setLabelSizeDraft(Number(e.target.value))}
                    onPointerUp={flushLabelSize}
                    style={{ flex: 1 }}
                  />
                  <span style={{ ...unitText, width: 30, textAlign: 'right' }}>
                    {labelSizeDraft}px
                  </span>
                </Row>
              )}
              <Note>
                {castShowPois
                  ? 'Taken when you show the map. Positions and names only — no notes are sent.'
                  : 'Players see the bare map. No point or region data is sent to their screen at all.'}
              </Note>
            </Section>

            {castPois.length > 0 && castShowPois && (
              <Section title="Go to point">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {castPois.map(p => (
                    <button
                      key={p.id}
                      onClick={() => centreOn(percentToImage(natural, { x: p.x, y: p.y }))}
                      title={`Point the players' view at ${p.label}`}
                      style={chipBtn}
                    >
                      <span style={{
                        width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
                        background: p.color, border: '1px solid rgba(0,0,0,0.5)',
                      }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.label || 'Unnamed'}
                      </span>
                    </button>
                  ))}
                </div>
              </Section>
            )}
          </>
        ) : (
          <>
            <Section title="Screen">
              <select
                value={pickedDisplay ?? ''}
                onChange={e => setPickedDisplay(Number(e.target.value))}
                disabled={status.open}
                className="input" style={{ ...FIELD, width: '100%' }}
              >
                {displays.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.label} — {d.bounds.width}×{d.bounds.height}{d.primary ? ' (primary)' : ''}
                  </option>
                ))}
              </select>
              {singleDisplay && (
                <Note icon={<AlertTriangle size={11} />}>
                  Only one screen detected. The players&rsquo; screen opens as a window on this
                  one — drag it to the TV and press F11.
                </Note>
              )}
              {status.mode === 'primary-windowed' && !singleDisplay && (
                <Note icon={<AlertTriangle size={11} />}>
                  Opened on the primary screen. Drag it across and press F11.
                </Note>
              )}
            </Section>

            <Section title="Screen calibration">
              <Row label="TV diagonal">
                <input
                  type="number" min={10} max={120} step={0.5} value={diagonal}
                  onChange={e => {
                    const d = Number(e.target.value)
                    const bounds = displays.find(x => x.id === activeDisplayId)?.bounds
                    applyScreenCalibration(d, bounds ? pxPerInchFromDiagonal(bounds, d) : pxPerInch)
                  }}
                  className="input" style={{ ...FIELD, width: 70 }}
                />
                <span style={unitText}>in</span>
              </Row>
              <Row label="Pixels / inch">
                <input
                  type="number" min={4} max={400} step={0.1}
                  value={Number(pxPerInch.toFixed(2))}
                  onChange={e => applyScreenCalibration(diagonal, Number(e.target.value))}
                  className="input" style={{ ...FIELD, width: 70 }}
                />
                <Nudge onStep={d => applyScreenCalibration(diagonal, Math.max(4, pxPerInch + d))} />
              </Row>
              <Note>
                Hold a ruler to the TV and measure one grid square. It should be
                exactly 1 inch — nudge pixels/inch until it is.
              </Note>
            </Section>

            {castMapId != null && (
              <Section title="Map grid">
                {castGrid ? (
                  <>
                    <Row label="Source">
                      <span style={{ fontSize: 11, color: 'var(--text-primary)' }}>
                        {/* No source = saved before sources were recorded, which
                            includes older imports, so it claims neither. */}
                        {castGridSource === 'import' ? 'Dungeon Alchemist import'
                          : castGridSource === 'manual' ? 'Lined up by hand' : 'Saved grid'}
                      </span>
                    </Row>
                    {natural.w > 0 && (
                      <Row label="Size">
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          {fmtSquares(natural.w / castGrid.square)} × {fmtSquares(natural.h / castGrid.square)} squares
                          <span style={unitText}> · {fmtSquares(castGrid.square)} px each</span>
                        </span>
                      </Row>
                    )}
                    <Note icon={<Grid3x3 size={11} />}>
                      Change it with the Grid tool on the map itself — the players' screen follows live.
                    </Note>
                  </>
                ) : (
                  <Note icon={<AlertTriangle size={11} />}>
                    No grid — the map is stretched to fit the players&rsquo; screen, so
                    squares are not 1 inch. A Dungeon Alchemist import sets it
                    automatically; otherwise line one up with the Grid tool on the map.
                  </Note>
                )}
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ── Small pieces ──────────────────────────────────────────────────────────────

const fmtSquares = (n: number) => (Math.round(n * 10) / 10).toString()

function TabButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      style={{
        flex: 1, padding: '5px 8px', fontSize: 11, cursor: 'pointer',
        fontWeight: active ? 600 : 400,
        background: active ? 'var(--bg-surface)' : 'transparent',
        color: active ? 'var(--gold)' : 'var(--text-muted)',
        border: '1px solid var(--border)',
        borderBottom: active ? '1px solid var(--bg-surface)' : '1px solid var(--border)',
        borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
      }}
    >
      {label}
    </button>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <h4 style={{
        margin: 0, fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
        color: 'var(--text-muted)', fontWeight: 600,
      }}>{title}</h4>
      {children}
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: 11, color: 'var(--text-secondary)', width: 78, flexShrink: 0 }}>{label}</span>
      {children}
    </div>
  )
}

function Nudge({ onStep }: { onStep: (delta: number) => void }) {
  return (
    <span style={{ display: 'flex', gap: 2 }}>
      <button className="btn btn-sm" style={ICON} title="−1" onClick={() => onStep(-1)}>−</button>
      <button className="btn btn-sm" style={ICON} title="+1" onClick={() => onStep(1)}>+</button>
    </span>
  )
}

function Note({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <p style={{
      margin: 0, fontSize: 10, lineHeight: 1.45, color: 'var(--text-muted)',
      display: 'flex', gap: 5, alignItems: 'flex-start',
    }}>
      {icon && <span style={{ flexShrink: 0, marginTop: 1 }}>{icon}</span>}
      <span>{children}</span>
    </p>
  )
}

// Buttons and fields use the app's own classes (.btn, .input) so the panel matches
// the rest of the app in both designs; these only carry layout.
/** A button that shares its row equally with its neighbours. */
const FILL: React.CSSProperties = { flex: 1, justifyContent: 'center' }
/** A small square icon button (close, nudge). */
const ICON: React.CSSProperties = { width: 24, height: 22, padding: 0, justifyContent: 'center', flexShrink: 0 }

const chipBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4,
  maxWidth: '100%', padding: '3px 7px', fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-surface)', color: 'var(--text-secondary)',
  border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
}

/** The panel is dense, so its fields are a size smaller than a form's. */
const FIELD: React.CSSProperties = { padding: '4px 8px', fontSize: 11, minWidth: 0, flex: '0 0 auto' }

const labelRow: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7,
  fontSize: 11, cursor: 'pointer', color: 'var(--text-secondary)',
}

const unitText: React.CSSProperties = { fontSize: 10, color: 'var(--text-muted)' }
