// path: src/pages/SessionPage.tsx
import { useState, useEffect, useRef, useMemo } from 'react'
import { useStore, useStorePick } from '../store/store'
import { Map, Upload, MoreHorizontal, Trash2, Pencil, ChevronLeft, ScrollText, X, ImageIcon, Clock, ArrowRightLeft, FileText, FilePlus, BookOpen, Link2, Layers, Plus, Search, Unlink, BrickWall, Film, ChevronDown } from 'lucide-react'
import { chooseMapAnimation, removeMapAnimation } from '../utils/mapAnimation'
import MapCanvas from '../components/MapCanvas'
import POIPanel from '../components/POIPanel'
import RichEditor from '../components/RichEditor'
import { StoreMapProvider } from '../context/MapContext'
import { InWorldDatePicker } from '../components/InWorldDatePicker'
import type { AttachableMap, GameMap, MapLayer, Session } from '../types'
import { useConfirmDelete } from '../hooks/useConfirmDelete'
import { useMenuClose } from '../hooks/useMenuClose'
import { parseDay } from '../utils/dates'
import { layerLabel } from '../utils/visitLayers'
import Modal from '../components/Modal'
import { InfoHint } from '../components/InfoHint'
import { VTT_IMPORT_HINT } from '../constants/hints'
import { getCampaignCalendar, dayToCalendarDate, formatCalendarDay } from '../utils/timelineGeometry'
import { useModules } from '../modules/useModules'

function EditMapModal({ map, onClose }: { map: GameMap; onClose: () => void }) {
  const { updateMap } = useStorePick('updateMap')
  const [name, setName] = useState(map.name)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      await updateMap(map.id, { name: name.trim() })
      onClose()
    } catch {
      setSaving(false)
    }
  }

  return (
    <Modal title="Rename Map" onClose={onClose}>
      <div className="input-group">
        <label className="input-label">Map Name</label>
        <input
          className="input"
          value={name}
          onChange={e => setName(e.target.value)}
          autoFocus
          onKeyDown={e => e.key === 'Enter' && handleSubmit()}
        />
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={handleSubmit} disabled={!name.trim() || saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  )
}

function MoveMapModal({ map, onClose }: { map: GameMap; onClose: () => void }) {
  const { sessions, currentSession, moveMapToSession } = useStorePick(
    'sessions', 'currentSession', 'moveMapToSession',
  )
  const [moving, setMoving] = useState(false)
  const targets = sessions.filter(s => s.id !== currentSession?.id)

  const handleMove = async (sessionId: number) => {
    setMoving(true)
    try {
      await moveMapToSession(map.id, sessionId)
      onClose()
    } catch {
      setMoving(false)
    }
  }

  return (
    <Modal title={`Move "${map.name}" to…`} onClose={onClose}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
        The map and all its POIs move with it.
      </div>
      {targets.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px 0' }}>
          No other sessions in this campaign yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 320, overflowY: 'auto' }}>
          {targets.map(s => (
            <button
              key={s.id}
              className="menu-item"
              disabled={moving}
              onClick={() => handleMove(s.id)}
              style={{ width: '100%', justifyContent: 'flex-start', textAlign: 'left' }}
            >
              <Map size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Session {s.session_number}{s.session_sub}: {s.name}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

// ── Attach-from-wiki modal ────────────────────────────────────────────────────
// Lists article-owned maps; each can continue an existing visit layer or start
// a fresh one.

function AttachMapModal({ onClose }: { onClose: () => void }) {
  const { currentCampaign, currentSession, sessions, maps, attachMapToSession } = useStorePick(
    'currentCampaign', 'currentSession', 'sessions', 'maps', 'attachMapToSession',
  )
  const [attachable, setAttachable] = useState<AttachableMap[] | null>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (currentCampaign) window.api.getAttachableMaps(currentCampaign.id).then(setAttachable)
  }, [currentCampaign])

  const attachedIds = new Set(maps.filter(m => m.attached).map(m => m.id))
  const q = search.trim().toLowerCase()
  const list = (attachable ?? []).filter(m =>
    !attachedIds.has(m.id) &&
    (!q || `${m.article_title} ${m.name}`.toLowerCase().includes(q)))

  // "Continuing from last time" heuristic: the visit layer that the previous
  // session (highest number below this one; any for drafts) ran on this map.
  const curNum = currentSession && !currentSession.is_draft ? currentSession.session_number : Infinity
  const prevNum = sessions
    .filter(s => !s.is_draft && s.session_number < curNum)
    .reduce((m, s) => Math.max(m, s.session_number), -Infinity)
  const suggestedLayer = (m: AttachableMap): MapLayer | undefined =>
    prevNum === -Infinity
      ? undefined
      : m.layers.find(l => (l.sessions ?? []).some(s => !s.is_draft && s.session_number === prevNum))

  const doAttach = async (mapId: number, layerId: number | null) => {
    if (busy) return
    setBusy(true)
    await attachMapToSession(mapId, layerId)
    onClose()
  }

  // Multi-floor locations: attach every map, continuing where the previous
  // session left off and starting fresh where it didn't reach.
  const doAttachAll = async (groupMaps: AttachableMap[]) => {
    if (busy) return
    setBusy(true)
    for (const m of groupMaps) await attachMapToSession(m.id, suggestedLayer(m)?.id ?? null)
    onClose()
  }

  // Group by owning article so multi-floor dungeons read as one location.
  const groups: { title: string; maps: AttachableMap[] }[] = []
  for (const m of list) {
    const g = groups.find(x => x.title === m.article_title)
    if (g) g.maps.push(m)
    else groups.push({ title: m.article_title, maps: [m] })
  }

  return (
    <Modal title="Attach map from wiki" onClose={onClose} style={{ maxWidth: 520 }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12, lineHeight: 1.5 }}>
        Run a location's map in this session. Continue an earlier visit to keep its POIs, or start a new visit with a fresh layer — the place's own POIs can be toggled in from the map's Contents panel.
      </div>
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
        <input className="input" style={{ paddingLeft: 30 }} placeholder="Search locations & maps…"
          value={search} onChange={e => setSearch(e.target.value)} autoFocus />
      </div>

      <div style={{ maxHeight: '48vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {attachable === null ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '16px 0', textAlign: 'center' }}>Loading…</div>
        ) : groups.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '16px 8px', textAlign: 'center', lineHeight: 1.6 }}>
            {attachable.length === 0
              ? <>No wiki maps yet. Import a map on a location article first — it can then be attached to any session.</>
              : 'No maps match.'}
          </div>
        ) : (
          groups.map(group => (
            <div key={group.title} style={{ border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)' }}>
                <BookOpen size={12} style={{ color: 'var(--gold)', flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {group.title}
                </span>
                {group.maps.length > 1 && (
                  <button className="btn btn-sm" disabled={busy} onClick={() => doAttachAll(group.maps)}
                    title="Attach every map of this location — continuing visits where the previous session left off">
                    <Layers size={11} /> Attach all {group.maps.length}
                  </button>
                )}
              </div>
              {group.maps.map(m => {
                const suggested = suggestedLayer(m)
                const layers = [...m.layers].reverse().filter(l => l.id !== suggested?.id)
                return (
                  <div key={m.id} style={{ padding: '9px 12px', borderTop: group.maps.indexOf(m) > 0 ? '1px solid var(--border)' : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
                      <Map size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
                      <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                        {m.poi_count ?? 0} place POI{(m.poi_count ?? 0) !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {suggested && (
                        <button className="btn btn-sm btn-primary" disabled={busy}
                          title={`Continuing from last time — ${suggested.poi_count ?? 0} POI${(suggested.poi_count ?? 0) !== 1 ? 's' : ''}`}
                          onClick={() => doAttach(m.id, suggested.id)}>
                          <Layers size={11} /> Continue {layerLabel(suggested)}
                        </button>
                      )}
                      <button className={`btn btn-sm${suggested ? ' btn-ghost' : ''}`} disabled={busy}
                        style={suggested ? { border: '1px solid var(--border-light)' } : undefined}
                        onClick={() => doAttach(m.id, null)}>
                        <Plus size={11} /> New visit
                      </button>
                      {layers.map(l => (
                        <button key={l.id} className="btn btn-sm btn-ghost" disabled={busy}
                          title={`Continue this visit — ${l.poi_count ?? 0} POI${(l.poi_count ?? 0) !== 1 ? 's' : ''}`}
                          onClick={() => doAttach(m.id, l.id)}
                          style={{ border: '1px solid var(--border-light)' }}>
                          <Layers size={11} /> Continue {layerLabel(l)}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

/**
 * The session tab strip's single import entry. The three ways to bring a map in
 * used to be three separate buttons; they live in one dropdown now, opened by
 * hovering or clicking, in the order a DM reaches for them.
 */
function ImportMapsMenu({ importing, onPlain, onWiki, onVTT }: {
  importing: boolean
  onPlain: () => void
  onWiki: () => void
  /** Omitted while the Table module is off: VTT maps are for the table. */
  onVTT?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setPos({ top: r.bottom, left: r.left })
    }
    setOpen(true)
  }
  // A short grace period so crossing from the button to the menu doesn't close it.
  const hide = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(false), 150)
  }
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])

  const pick = (fn: () => void) => () => { setOpen(false); fn() }

  return (
    // The divider sits on the button, not this wrapper: the Journal design restyles
    // a div's border-right as a heavy panel edge but leaves a button's alone, and the
    // other strip cells are buttons, so a wrapper border made this one divider differ.
    <div onMouseEnter={show} onMouseLeave={hide} style={{ display: 'flex', alignItems: 'stretch' }}>
      <button
        ref={btnRef}
        onClick={() => (open ? setOpen(false) : show())}
        disabled={importing}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '0 14px',
          background: open ? 'var(--bg-active)' : 'transparent', border: 'none',
          borderRight: '1px solid var(--border)',
          color: open ? 'var(--text-secondary)' : 'var(--text-muted)', fontSize: 12,
          cursor: importing ? 'wait' : 'pointer',
          transition: 'color var(--transition)',
          whiteSpace: 'nowrap',
        }}
        className="hover-gold"
      >
        <Upload size={12} />
        {importing ? 'Importing…' : 'Import Maps'}
        <ChevronDown size={11} />
      </button>

      {open && !importing && (
        <div
          style={{
            position: 'fixed', top: pos.top, left: pos.left, minWidth: 190, zIndex: 1000,
            background: 'var(--bg-elevated)', border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-md)', overflow: 'hidden',
          }}
        >
          <button onClick={pick(onPlain)} className="menu-item">
            <Upload size={13} /> Import Plain Map
          </button>
          <button onClick={pick(onWiki)} className="menu-item">
            <BookOpen size={13} /> Import From Wiki Map
          </button>
          {onVTT && (
            <button onClick={pick(onVTT)} className="menu-item">
              <BrickWall size={13} /> Import VTT Map
              <InfoHint text={VTT_IMPORT_HINT} stopPropagation />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function MapTabMenu({ map, onEdit, onReplace, onMove, onAnimate, onClearAnimation }: { map: GameMap; onEdit: () => void; onReplace: () => void; onMove: () => void; onAnimate: () => void; onClearAnimation: () => void }) {
  const { deleteMap, selectMap, detachMapFromSession } = useStorePick(
    'deleteMap', 'selectMap', 'detachMapFromSession',
  )
  const [open, setOpen] = useState(false)
  const { confirming: confirmDelete, trigger: triggerDelete } = useConfirmDelete()
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const menuRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)

  useMenuClose(open, menuRef, setOpen)

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (open) { setOpen(false); return }
    const rect = btnRef.current!.getBoundingClientRect()
    setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
    setOpen(true)
  }

  return (
    <div style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button
        ref={btnRef}
        onClick={handleOpen}
        style={{
          background: 'none', border: 'none', padding: '2px 3px',
          cursor: 'pointer', color: 'var(--text-muted)',
          display: 'flex', alignItems: 'center', borderRadius: 3,
          transition: 'color var(--transition)',
        }}
        title="Map options"
      >
        <MoreHorizontal size={13} />
      </button>

      {open && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: menuPos.top,
            right: menuPos.right,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-md)',
            minWidth: 160,
            zIndex: 1000,
            overflow: 'hidden',
          }}
        >
          <button onClick={() => { selectMap(map); setOpen(false) }} className="menu-item">
            {map.image_path ? <Map size={13} /> : <FileText size={13} />} Select
          </button>
          {map.attached ? (
            /* Attached wiki maps are managed from their article — the session
               only holds a link, so the sole destructive action is detaching. */
            <button onClick={() => { detachMapFromSession(map.id); setOpen(false) }} className="menu-item">
              <Unlink size={13} /> Detach from session
            </button>
          ) : (
            <>
              <button onClick={() => { onEdit(); setOpen(false) }} className="menu-item">
                <Pencil size={13} /> Rename
              </button>
              {/* Replacing an image only applies to image maps, not text scenes. */}
              {map.image_path && (
                <button onClick={() => { onReplace(); setOpen(false) }} className="menu-item">
                  <ImageIcon size={13} /> Replace image
                </button>
              )}
              {map.image_path && (
                <button onClick={() => { onAnimate(); setOpen(false) }} className="menu-item">
                  <Film size={13} /> {map.animation_path ? 'Change animation…' : 'Animated version…'}
                </button>
              )}
              {map.animation_path && (
                <button onClick={() => { onClearAnimation(); setOpen(false) }} className="menu-item">
                  <Film size={13} /> Remove animation
                </button>
              )}
              <button onClick={() => { onMove(); setOpen(false) }} className="menu-item">
                <ArrowRightLeft size={13} /> Move to session…
              </button>
              <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
              <button onClick={e => { e.stopPropagation(); triggerDelete(() => { deleteMap(map.id); setOpen(false) }) }} className={`menu-item menu-item-danger${confirmDelete ? '' : ''}`} style={confirmDelete ? { color: 'var(--danger-hover)' } : undefined}>
                <Trash2 size={13} /> {confirmDelete ? 'Confirm delete' : 'Delete'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ── Mapless scene (plain text page) ───────────────────────────────────────────

function SceneView({ map, readMode }: { map: GameMap; readMode: boolean }) {
  const updateMap = useStore(s => s.updateMap)
  const saveRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<string | null>(null)

  // Debounced autosave; a pending write is flushed on unmount (tab switch /
  // leaving the session) so the last edits aren't lost.
  const flush = () => {
    if (saveRef.current) { clearTimeout(saveRef.current); saveRef.current = null }
    if (pendingRef.current !== null) { updateMap(map.id, { content: pendingRef.current }); pendingRef.current = null }
  }
  const onChange = (json: string) => {
    pendingRef.current = json
    if (saveRef.current) clearTimeout(saveRef.current)
    saveRef.current = setTimeout(flush, 500)
  }
  useEffect(() => () => flush(), [])

  return (
    <div style={{ flex: 1, overflow: 'auto', background: 'var(--bg-base)' }}>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '28px 32px 60px' }}>
        <RichEditor
          content={map.content || '{"type":"doc","content":[]}'}
          onChange={onChange}
          readOnly={readMode}
          placeholder="Describe this scene — read-aloud text, an encounter, a handout…"
          dropCapId={`scene:${map.id}`}
        />
      </div>
    </div>
  )
}

// ── In-world date header section ──────────────────────────────────────────────

function InWorldDateHeader({ session, readMode }: { session: Session; readMode: boolean }) {
  const TIMELINE_ACCENT = 'var(--gold)'
  const { updateSession, currentCampaign } = useStorePick('updateSession', 'currentCampaign')
  const [open, setOpen] = useState(false)
  const [startRaw, setStartRaw] = useState('')
  const [endRaw, setEndRaw] = useState('')
  const [saving, setSaving] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const startDay = session.in_world_day ?? null
  const endDay = session.in_world_day_end ?? null
  const cal = useMemo(() => getCampaignCalendar(currentCampaign), [currentCampaign])

  useMenuClose(open, containerRef, setOpen)

  const rawDay = (day: number) => JSON.stringify({ day, year: dayToCalendarDate(day, cal).year, label: formatCalendarDay(day, cal) })
  const openEditor = () => {
    setStartRaw(startDay ? rawDay(startDay) : '')
    setEndRaw(endDay ? rawDay(endDay) : '')
    setOpen(true)
  }

  const handleStartChange = (raw: string) => {
    setStartRaw(raw)
    const sd = parseDay(raw)
    const ed = parseDay(endRaw)
    // Default end to start if unset or earlier
    if (sd !== null && (ed === null || ed < sd)) {
      setEndRaw(raw)
    }
  }

  const handleEndChange = (raw: string) => {
    const sd = parseDay(startRaw)
    const ed = parseDay(raw)
    // Clamp end to start if earlier
    if (sd !== null && ed !== null && ed < sd) {
      setEndRaw(startRaw)
    } else {
      setEndRaw(raw)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    const sd = parseDay(startRaw)
    const ed = parseDay(endRaw)
    const safeEnd = sd !== null && ed !== null && ed < sd ? sd : ed
    await updateSession(session.id, { in_world_day: sd, in_world_day_end: safeEnd })
    setSaving(false)
    setOpen(false)
  }

  const handleClear = async () => {
    await updateSession(session.id, { in_world_day: null, in_world_day_end: null })
    setOpen(false)
  }

  // In the campaign's own calendar, the way the timeline and the party card show
  // it. (It used to print "Day N, Year <base year>" for every day, so a session in
  // a later year still claimed the first.)
  const dateLabel = (() => {
    if (!startDay) return null
    if (endDay && endDay !== startDay) return `${formatCalendarDay(startDay, cal)} to ${formatCalendarDay(endDay, cal)}`
    return formatCalendarDay(startDay, cal)
  })()

  if (readMode) {
    if (!dateLabel) return null
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '0 14px', borderRight: '1px solid var(--border)',
        whiteSpace: 'nowrap', flexShrink: 0,
      }}>
        <Clock size={11} color={TIMELINE_ACCENT} />
        <span style={{ fontSize: 11, color: TIMELINE_ACCENT, fontFamily: 'var(--font-ui)' }}>{dateLabel}</span>
      </div>
    )
  }

  // Edit mode
  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'flex', alignItems: 'stretch', borderRight: '1px solid var(--border)', flexShrink: 0 }}>
      <button
        onClick={open ? () => setOpen(false) : openEditor}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '0 14px', background: open ? 'var(--bg-active)' : 'transparent',
          border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 12,
          color: dateLabel ? TIMELINE_ACCENT : 'var(--text-muted)',
          transition: 'all var(--transition)',
        }}
        onMouseEnter={e => { if (!open) (e.currentTarget as HTMLElement).style.color = TIMELINE_ACCENT }}
        onMouseLeave={e => { if (!open) (e.currentTarget as HTMLElement).style.color = dateLabel ? TIMELINE_ACCENT : 'var(--text-muted)' }}
      >
        <Clock size={12} />
        {dateLabel ?? 'Set in-world date'}
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, marginTop: 4,
          background: 'var(--bg-elevated)', border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-lg)',
          zIndex: 200, padding: 14, display: 'flex', flexDirection: 'column', gap: 12,
          minWidth: 320,
        }}>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <InWorldDatePicker value={startRaw} onChange={handleStartChange} label="Start day" />
            </div>
            <div style={{ flex: 1 }}>
              <InWorldDatePicker value={endRaw} onChange={handleEndChange} label="End day (optional)" />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
            {startDay && (
              <button onClick={handleClear}
                style={{ fontSize: 11, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}>
                Clear dates
              </button>
            )}
            <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
              <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn btn-sm btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SessionNotesPanel({ session, onClose }: { session: Session; onClose: () => void }) {
  const { updateSession } = useStorePick('updateSession')
  // Held in a ref: typing in the notes shouldn't re-render the panel.
  const [initialNotes] = useState(() => session.notes && session.notes !== ''
    ? session.notes
    : '{"type":"doc","content":[]}')
  const saveRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const notesRef = useRef(initialNotes)

  const handleChange = (v: string) => {
    notesRef.current = v
    if (saveRef.current) clearTimeout(saveRef.current)
    saveRef.current = setTimeout(() => {
      updateSession(session.id, { notes: v })
    }, 1500)
  }

  useEffect(() => () => {
    if (saveRef.current) {
      clearTimeout(saveRef.current)
      updateSession(session.id, { notes: notesRef.current })
    }
  }, [])

  return (
    <div style={{
      position: 'fixed', bottom: 0, right: 0,
      width: 420, height: 520,
      background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)',
      borderTop: '2px solid var(--gold-dim)',
      borderRadius: '8px 0 0 0',
      boxShadow: 'var(--shadow-lg)',
      display: 'flex', flexDirection: 'column',
      zIndex: 100,
      animation: 'slideUp 150ms ease',
    }}>
      <div style={{
        padding: '10px 14px', borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', gap: 10,
        flexShrink: 0, background: 'var(--bg-surface)',
        borderRadius: '8px 0 0 0',
      }}>
        <ScrollText size={13} color="var(--gold)" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 13, color: 'var(--gold)', letterSpacing: '0.03em' }}>
            Session Notes
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Session {session.session_number}{session.session_sub}: {session.name}
          </div>
        </div>
        <button
          onClick={onClose}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-muted)', display: 'flex', padding: 4,
            borderRadius: 'var(--radius-sm)', transition: 'color 120ms ease',
          }}
          className="hover-text"
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <RichEditor
          key={session.id}
          content={initialNotes}
          onChange={handleChange}
          placeholder="Jot down notes as the session unfolds… player decisions, unexpected events, NPC names, plot twists…"
          dropCapId={`session:${session.id}`}
        />
      </div>
    </div>
  )
}

export default function SessionPage() {
  const {
    currentSession, currentCampaign, setView, setCampaignSubView,
    maps, currentMap, selectMap, updateMap, importMap, importVTTMap, createScene, reorderSessionTabs, sessionReadMode, setSessionReadMode,
    setHintContext,
  } = useStorePick(
    'currentSession', 'currentCampaign', 'setView', 'setCampaignSubView', 'maps', 'currentMap', 'selectMap',
    'updateMap', 'importMap', 'importVTTMap', 'createScene', 'reorderSessionTabs', 'sessionReadMode',
    'setSessionReadMode', 'setHintContext',
  )
  const { isOn } = useModules()
  const timelineOn = isOn('timeline')
  const mapsOn = isOn('maps')

  useEffect(() => { setHintContext('session'); return () => setHintContext(null) }, [setHintContext])

  // With Maps off the session is its text scenes. Image maps stay in the store
  // (and the database) untouched; they are only left out of the tab row.
  const tabs = mapsOn ? maps : maps.filter(m => !m.image_path)
  const hiddenMaps = maps.length - tabs.length
  const shownMap = mapsOn || !currentMap?.image_path ? currentMap : null
  // Landing on a session whose first tab is a hidden map: open its first scene.
  useEffect(() => {
    if (!mapsOn && !shownMap && tabs[0]) selectMap(tabs[0])
  }, [mapsOn, shownMap?.id, tabs[0]?.id])

  const [importing, setImporting] = useState(false)
  const [editingMap, setEditingMap] = useState<GameMap | null>(null)
  const [movingMap, setMovingMap] = useState<GameMap | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [dragId, setDragId] = useState<number | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)

  const handleTabDrop = (targetIndex: number) => {
    if (dragId === null) { setDropIndex(null); return }
    const from = tabs.findIndex(m => m.id === dragId)
    setDragId(null)
    setDropIndex(null)
    if (from === -1 || from === targetIndex) return
    const next = [...tabs]
    const [moved] = next.splice(from, 1)
    next.splice(targetIndex, 0, moved)
    // Owned and attached tabs share one order — persist the whole list. Tabs
    // hidden with Maps off keep their slots; the visible ones fill the rest.
    let i = 0
    reorderSessionTabs(tabs === maps ? next : maps.map(m => (tabs.includes(m) ? next[i++] : m)))
  }

  if (!currentSession) return null

  const handleImportMap = async () => {
    if (!currentSession) return
    setImporting(true)
    await importMap(currentSession.id)
    setImporting(false)
  }

  const handleImportVTT = async () => {
    if (!currentSession) return
    setImporting(true)
    const res = await importVTTMap(currentSession.id)
    setImporting(false)
    // Only worth interrupting for the bad news; a good import is visible as a
    // new tab with its walls already in place.
    if (res && !res.success && !res.canceled && res.error) window.alert(res.error)
  }

  const handleNewScene = async () => {
    if (!currentSession) return
    await createScene(currentSession.id)
  }

  // Session maps live in the store rather than a collection hook.
  const patchSessionMap = (updated: GameMap) => useStore.setState(s => ({
    maps: s.maps.map(m => m.id === updated.id ? { ...m, ...updated } : m),
    currentMap: s.currentMap?.id === updated.id ? { ...s.currentMap, ...updated } : s.currentMap,
  }))

  // The store's updateMap writes the row and patches the tab list and the
  // open map, which is all a new picture needs.
  const handleReplaceMapImage = async (map: GameMap) => {
    const result = await window.api.replaceMapImage(map.id)
    if (result) await updateMap(map.id, { image_path: result.path })
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{
        padding: '0 20px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--bg-surface)',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'stretch',
        gap: 0,
        minHeight: 48,
      }}>
        {/* Back button */}
        <button
          onClick={() => {
            if (!currentCampaign) return
            setView('campaign')
            setCampaignSubView('sessions')
          }}
          style={{
            display: 'flex', alignItems: 'center', gap: 5,
            padding: '0 16px',
            background: 'transparent', border: 'none',
            borderRight: '1px solid var(--border)',
            color: 'var(--text-muted)', fontSize: 12,
            cursor: 'pointer', whiteSpace: 'nowrap',
            transition: 'color var(--transition)',
          }}
          className="hover-text"
        >
          <ChevronLeft size={14} /> Back
        </button>

        {/* Session title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', borderRight: '1px solid var(--border)' }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '0.03em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 400 }}>
            {currentSession.is_draft
              ? <>Future Session · {currentSession.name}</>
              : <>Session {currentSession.session_number}{currentSession.session_sub} · {currentSession.name}</>}
          </div>
        </div>

        {/* In-world date */}
        {timelineOn && <InWorldDateHeader session={currentSession} readMode={sessionReadMode} />}

        {/* Map tabs */}
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, flex: 1, overflowX: 'auto', overflowY: 'visible' }}>
          {tabs.map((map, index) => (
            <div
              key={map.id}
              draggable={!sessionReadMode}
              onClick={() => selectMap(map)}
              onDragStart={e => { if (sessionReadMode) return; setDragId(map.id); e.dataTransfer.effectAllowed = 'move' }}
              onDragOver={e => { if (dragId === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropIndex(index) }}
              onDrop={e => { e.preventDefault(); handleTabDrop(index) }}
              onDragEnd={() => { setDragId(null); setDropIndex(null) }}
              title={map.attached && map.article_title ? `${map.article_title} — attached from wiki` : undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '0 10px 0 14px',
                cursor: sessionReadMode ? 'pointer' : 'grab',
                borderRight: '1px solid var(--border)',
                borderLeft: dropIndex === index && dragId !== null && dragId !== map.id ? '2px solid var(--gold)' : '2px solid transparent',
                borderBottom: currentMap?.id === map.id ? '2px solid var(--gold)' : '2px solid transparent',
                background: currentMap?.id === map.id ? 'var(--bg-active)' : 'transparent',
                color: currentMap?.id === map.id ? 'var(--gold)' : 'var(--text-secondary)',
                fontSize: 12,
                fontWeight: currentMap?.id === map.id ? 600 : 400,
                opacity: dragId === map.id ? 0.4 : 1,
                transition: 'background var(--transition), color var(--transition), opacity var(--transition)',
                whiteSpace: 'nowrap',
                userSelect: 'none',
              }}
              className={(currentMap?.id !== map.id) ? 'hover-bg' : ''}
            >
              {map.image_path ? <Map size={12} /> : <FileText size={12} />}
              <span style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }}>{map.name}</span>
              {!!map.attached && <Link2 size={10} style={{ color: 'var(--gold)', flexShrink: 0 }} />}
              {!sessionReadMode && (
                <MapTabMenu
                  map={map}
                  onEdit={() => setEditingMap(map)}
                  onReplace={() => handleReplaceMapImage(map)}
                  onAnimate={async () => { const u = await chooseMapAnimation(map); if (u) patchSessionMap(u) }}
                  onClearAnimation={async () => patchSessionMap(await removeMapAnimation(map))}
                  onMove={() => setMovingMap(map)}
                />
              )}
            </div>
          ))}

          {/* One "Import Maps" entry, three ways in, plus a text-only scene. Edit mode only. */}
          {!sessionReadMode && mapsOn && (
            <ImportMapsMenu
              importing={importing}
              onPlain={handleImportMap}
              onWiki={() => setAttachOpen(true)}
              onVTT={isOn('table') ? handleImportVTT : undefined}
            />
          )}

          {/* New mapless scene — a plain text page tab (no image import) */}
          {!sessionReadMode && (
            <button
              onClick={handleNewScene}
              title="Create a text-only scene: a tab that is just a rich-text page"
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '0 14px',
                background: 'transparent', border: 'none',
                borderRight: '1px solid var(--border)',
                color: 'var(--text-muted)', fontSize: 12,
                cursor: 'pointer', transition: 'color var(--transition)',
                whiteSpace: 'nowrap',
              }}
              className="hover-gold"
            >
              <FilePlus size={12} /> Create New Text Scene
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', padding: '0 16px', borderLeft: '1px solid var(--border)', flexShrink: 0 }}>
          {sessionReadMode
            ? <button className="btn btn-sm" onClick={() => setSessionReadMode(false)} style={{ fontSize: 12 }}>Edit</button>
            : <button className="btn btn-sm btn-ghost" onClick={() => setSessionReadMode(true)} style={{ fontSize: 12 }}>Done</button>
          }
        </div>

        <button
          onClick={() => setShowNotes(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '0 16px', height: '100%',
            background: showNotes ? 'var(--bg-active)' : 'transparent',
            border: 'none', borderLeft: '1px solid var(--border)',
            color: showNotes ? 'var(--gold)' : 'var(--text-muted)',
            fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
            transition: 'all var(--transition)', flexShrink: 0,
          }}
          className={(!showNotes) ? 'hover-text' : ''}
        >
          <ScrollText size={13} /> Notes
        </button>
      </div>


      {/* Main area */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {tabs.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, color: 'var(--text-muted)' }}>
            {mapsOn
              ? <Map size={52} strokeWidth={1} color="var(--border-light)" />
              : <FileText size={52} strokeWidth={1} color="var(--border-light)" />}
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 18, fontFamily: 'var(--font-display)', color: 'var(--text-secondary)', marginBottom: 6 }}>Nothing here yet</div>
              <div style={{ fontSize: 13 }}>
                {mapsOn
                  ? 'Import a map image, or add a mapless scene — a plain text page'
                  : 'Add a scene — a plain text page for read-aloud text, an encounter or a handout'}
              </div>
              {hiddenMaps > 0 && (
                <div style={{ fontSize: 12, marginTop: 6 }}>
                  This session's {hiddenMaps === 1 ? 'map is' : `${hiddenMaps} maps are`} hidden while Maps is off.
                </div>
              )}
            </div>
            {!sessionReadMode && (
              <div style={{ display: 'flex', gap: 10 }}>
                {mapsOn && (
                  <button className="btn btn-primary" onClick={handleImportMap} disabled={importing}>
                    <Upload size={14} /> {importing ? 'Importing…' : 'Import Plain Map'}
                  </button>
                )}
                <button className={mapsOn ? 'btn' : 'btn btn-primary'} onClick={handleNewScene}>
                  <FilePlus size={14} /> New Scene
                </button>
              </div>
            )}
          </div>
        ) : shownMap && !shownMap.image_path ? (
          <SceneView key={shownMap.id} map={shownMap} readMode={sessionReadMode} />
        ) : !mapsOn ? null : (
          <StoreMapProvider>
            {/* Visit layers used to have their own floating control here; they
                are a section of the canvas's Contents panel now. */}
            <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
              <MapCanvas readMode={sessionReadMode} />
            </div>
            <POIPanel readMode={sessionReadMode} />
          </StoreMapProvider>
        )}
      </div>

      {editingMap && <EditMapModal map={editingMap} onClose={() => setEditingMap(null)} />}
      {movingMap && <MoveMapModal map={movingMap} onClose={() => setMovingMap(null)} />}
      {attachOpen && <AttachMapModal onClose={() => setAttachOpen(false)} />}
      {showNotes && currentSession && (
        <SessionNotesPanel session={currentSession} onClose={() => setShowNotes(false)} />
      )}
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(20px); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </div>
  )
}