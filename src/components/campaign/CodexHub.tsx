// path: src/components/campaign/CodexHub.tsx
// The campaign hub when the Maps module is off: the wiki as the front of the
// book (mockup B, "Codex", in wikihub-mockups.html). A search field, then the
// article types as chapters with their latest entries. The running game sits in
// a margin column, and the other sections are a quiet row of links at the foot.
//
// Nothing here is special-cased per module. Panels arrive already filtered by
// `effectiveHubPanels`, the foot row is the sidebar's own list (`useSidebarNav`,
// which already drops what a module that is off owns), and the only direct check
// is the in-world date (Timeline), a single element rather than a panel.
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { AlertTriangle, BookOpen, ChevronRight, Scroll, Search } from 'lucide-react'
import { useStorePick } from '../../store/store'
import { useModules } from '../../modules/useModules'
import { useSidebarNav } from '../sidebar/sidebarShared'
import { NAV_ITEMS } from '../../constants/sections'
import { ARTICLE_TYPES } from '../wiki/wikiConstants'
import { useExcludedTypes } from '../wiki/TypeVisibilityMenu'
import { useLocalPref } from '../../hooks/useLocalPref'
import { type HubPanelKey, HubSettingsMenu, ActiveQuestsPanel, ClocksPanel } from './HubPanels'
import { getCampaignCalendar, formatCalendarDay } from '../../utils/timelineGeometry'
import { formatDate } from '../../utils/dates'
import { keybindings, formatChord } from '../../utils/keybindings'
import type { ArticleSummary, ArticleType, CampaignOverview, Session } from '../../types'

const newestFirst = (a: ArticleSummary, b: ArticleSummary) =>
  new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()

// Played sessions in play order: number, then the sub-letter of a split session.
const playOrder = (a: Session, b: Session) =>
  a.session_number - b.session_number || (a.session_sub || '').localeCompare(b.session_sub || '')

// Same chrome as the classic hub's panels, so the margin reads as one column.
const cardStyle: CSSProperties = {
  background: 'var(--bg-surface)', border: '1px solid var(--border)',
  borderRadius: 'var(--radius-lg)', padding: '14px 16px',
}
const cardTitle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8,
  fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600,
}
const pill: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 11px', borderRadius: 99,
  fontSize: 11.5, background: 'transparent', border: '1px solid var(--border-light)',
  color: 'var(--text-secondary)', cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 120ms ease',
}

/** A clickable block that can hold its own buttons (a <button> can't). */
function onActivate(fn: () => void) {
  return {
    role: 'button', tabIndex: 0, onClick: fn,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } },
  }
}

export default function CodexHub({ panels, hidden, onTogglePanel, overview }: {
  panels: Record<HubPanelKey, boolean>
  hidden: HubPanelKey[]
  onTogglePanel: (key: HubPanelKey, value: boolean) => void
  overview: CampaignOverview | null
}) {
  const {
    currentCampaign, allArticles, sessions, drafts, setView, setCampaignSubView, setWikiFilter, openArticle,
    navigateToSessionById, setSearchOpen, setWikiAttentionRequested,
  } = useStorePick(
    'currentCampaign', 'allArticles', 'sessions', 'drafts', 'setView', 'setCampaignSubView', 'setWikiFilter',
    'openArticle', 'navigateToSessionById', 'setSearchOpen', 'setWikiAttentionRequested',
  )
  const { isOn } = useModules()
  // Everything in the sidebar but the wiki, which is this page.
  const elsewhere = useSidebarNav().filter(n => n.key !== 'wiki')
  const countFor = (key: string): number => {
    if (key === 'sessions') return sessions.length
    const section = NAV_ITEMS.find(i => i.view === key)
    return section?.count && overview ? overview[section.count.key] : 0
  }
  const searchKey = formatChord(keybindings.use().chords.search)
  // The wiki list's own "Hide types" choice, so the codex and the wiki agree.
  const { excluded } = useExcludedTypes('wiki-list-excluded-types', () => new Set())
  // …and its "Minor" toggle: stand-ins for web nodes stay out unless shown there.
  const [showMinor] = useLocalPref('wiki-list-show-minor', false)

  // ── The wiki, by type ──
  const shown = useMemo(() => allArticles.filter(a => !excluded.has(a.article_type) && (showMinor || !a.minor)),
    [allArticles, excluded, showMinor])
  const chapters = useMemo(() => {
    const byType = new Map<string, ArticleSummary[]>()
    for (const a of shown) byType.set(a.article_type, [...(byType.get(a.article_type) ?? []), a])
    // Biggest chapters first; a stable sort keeps the wiki's type order for ties.
    return ARTICLE_TYPES
      .filter(t => byType.has(t.value))
      .map(t => ({ ...t, count: byType.get(t.value)!.length, latest: [...byType.get(t.value)!].sort(newestFirst).slice(0, 2) }))
      .sort((a, b) => b.count - a.count)
  }, [shown])
  const recent = useMemo(() => [...shown].sort(newestFirst).slice(0, 4), [shown])

  // ── Sessions ── (the store keeps prep sessions apart, already in prep order)
  const played = useMemo(() => [...sessions].sort(playOrder), [sessions])
  const last = played[played.length - 1] ?? null
  const next = drafts[0] ?? null

  // "Now" in the world: where the latest session with an in-world date ended.
  const now = useMemo(() => {
    if (!isOn('timeline') || !currentCampaign) return null
    const dated = played.filter(s => s.in_world_day != null)
    const s = dated[dated.length - 1]
    return s ? formatCalendarDay(s.in_world_day_end ?? s.in_world_day!, getCampaignCalendar(currentCampaign)) : null
  }, [played, currentCampaign, isOn])

  // ── Wiki health: one number, the same one the wiki's "Needs attention" shows ──
  const [attention, setAttention] = useState(0)
  useEffect(() => {
    if (!currentCampaign) return
    let cancelled = false
    window.api.getArticlesHealth(currentCampaign.id).then(h => {
      if (!cancelled) setAttention(h.stubs.length + h.orphans.length + h.broken.length)
    })
    return () => { cancelled = true }
  }, [currentCampaign?.id, allArticles.length])

  if (!currentCampaign) return null

  const openChapter = (type: ArticleType) => { setWikiFilter(type); setView('wiki') }
  const openSessions = () => setCampaignSubView('sessions')
  const reviewAttention = () => { setWikiAttentionRequested(true); setView('wiki') }
  const system = currentCampaign.system && currentCampaign.system !== 'Other' ? currentCampaign.system : null

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <div style={{ maxWidth: 1240, minHeight: '100%', margin: '0 auto', padding: '26px 32px 18px', display: 'flex', flexDirection: 'column' }}>

        {/* ── Title page ── */}
        <div style={{ position: 'relative', textAlign: 'center', paddingBottom: 18 }}>
          <div style={{ position: 'absolute', top: 0, right: 0, display: 'flex', gap: 8, alignItems: 'center' }}>
            <HubSettingsMenu panels={panels} hidden={hidden} onChange={onTogglePanel} />
          </div>
          {(system || now) && (
            <div style={{ fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-muted)' }}>
              {system}
              {system && now && ' · '}
              {now && <span title="Where the latest session with an in-world date ended">now {now}</span>}
            </div>
          )}
          <h1 style={{ fontSize: 30, letterSpacing: '0.05em', margin: '6px 0 8px' }}>{currentCampaign.name}</h1>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--gold-dim)', marginBottom: 14 }}>
            <span style={{ width: 120, height: 1, background: 'linear-gradient(90deg, transparent, var(--gold-dim))' }} />
            <BookOpen size={13} />
            <span style={{ width: 120, height: 1, background: 'linear-gradient(270deg, transparent, var(--gold-dim))' }} />
          </div>
          <button
            onClick={() => setSearchOpen(true)}
            className="hover-gold-border"
            style={{
              width: 'min(560px, 100%)', margin: '0 auto', display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 16px', borderRadius: 99, background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)', color: 'var(--text-muted)', fontSize: 13,
              fontFamily: 'var(--font-ui)', cursor: 'pointer', transition: 'all var(--transition)',
            }}
          >
            <Search size={14} />
            <span style={{ flex: 1, textAlign: 'left' }}>
              Search {shown.length} article{shown.length !== 1 ? 's' : ''}, {sessions.length} session{sessions.length !== 1 ? 's' : ''}
              {isOn('dm-notes') && overview && overview.notes > 0 && ` and ${overview.notes} note${overview.notes !== 1 ? 's' : ''}`}…
            </span>
            <kbd style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: 10, border: '1px solid var(--border)', borderRadius: 4, padding: '1px 6px' }}>
              {searchKey}
            </kbd>
          </button>
          {recent.length > 0 && (
            <div style={{ marginTop: 11, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', fontSize: 11, color: 'var(--text-muted)' }}>
              Recently edited:
              {recent.map(a => (
                <button key={a.id} onClick={() => openArticle(a.id)} className="hover-gold-border" style={pill}>{a.title}</button>
              ))}
            </div>
          )}
        </div>

        {/* ── Chapters, with the running game in the margin ── */}
        <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 520px', minWidth: 0 }}>
            {chapters.length === 0 ? (
              <div style={{ ...cardStyle, textAlign: 'center', padding: '36px 20px' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, color: 'var(--text-secondary)', marginBottom: 6 }}>The codex is empty</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>
                  Articles you write appear here, grouped by type: people, places, factions, lore.
                </div>
                <button className="btn btn-primary" onClick={() => setView('wiki')}><BookOpen size={14} /> Open the wiki</button>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
                {chapters.map(c => (
                  <div key={c.value} {...onActivate(() => openChapter(c.value))}
                    title={`Open the wiki at ${c.plural}`}
                    className="hover-border-accent"
                    style={{
                      ...cardStyle, padding: '11px 13px 10px', position: 'relative', overflow: 'hidden',
                      cursor: 'pointer', transition: 'border-color var(--transition)',
                      '--hover-accent': c.color,
                    } as CSSProperties}
                  >
                    <span aria-hidden style={{
                      position: 'absolute', right: -18, top: -18, width: 62, height: 62, borderRadius: '50%',
                      background: `color-mix(in srgb, ${c.color} 13%, transparent)`,
                    }} />
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, position: 'relative' }}>
                      <span style={{ fontFamily: 'var(--font-display)', fontSize: 14, letterSpacing: '0.04em', color: 'var(--text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.plural}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: c.color }}>{c.count}</span>
                    </div>
                    <div style={{ marginTop: 5, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                      {c.latest.map(a => (
                        <button key={a.id}
                          onClick={e => { e.stopPropagation(); openArticle(a.id) }}
                          onKeyDown={e => e.stopPropagation()}
                          className="hover-gold"
                          style={{
                            maxWidth: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left',
                            fontFamily: 'var(--font-body)', fontSize: 14, lineHeight: 1.4, color: 'var(--text-secondary)',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}
                        >
                          {a.title}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ flex: '0 1 270px', minWidth: 230, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={cardStyle}>
              <div style={cardTitle}><Scroll size={11} /> In play</div>
              {!last && !next ? (
                <button className="btn btn-sm" onClick={openSessions}>Plan the first session</button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {last && (
                    <SessionLine
                      label={last.date ? `Last · ${formatDate(last.date)}` : 'Last'}
                      onClick={() => navigateToSessionById(last.id)}
                    >
                      <span style={{ color: 'var(--gold)' }}>{last.session_number}{last.session_sub}</span> · {last.name}
                    </SessionLine>
                  )}
                  {next && (
                    <SessionLine
                      label={drafts.length > 1 ? `Up next · ${drafts.length - 1} more in prep` : 'Up next'}
                      onClick={() => navigateToSessionById(next.id)}
                    >
                      {next.name}
                    </SessionLine>
                  )}
                </div>
              )}
            </div>
            {panels.activeQuests && <ActiveQuestsPanel />}
            {panels.clocks && <ClocksPanel />}
            {attention > 0 && (
              <button onClick={reviewAttention} className="hover-gold-border"
                title="Open the wiki on the articles that need work: empty or short, unconnected, or linked but missing"
                style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: 7, padding: '11px 16px', cursor: 'pointer', color: 'var(--danger)', fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', textAlign: 'left' }}>
                <AlertTriangle size={12} />
                <span style={{ flex: 1 }}>{attention} need{attention !== 1 ? '' : 's'} attention</span>
                <ChevronRight size={13} />
              </button>
            )}
          </div>
        </div>

        {/* ── The rest of the campaign ── */}
        <div style={{ marginTop: 'auto', paddingTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-muted)', marginRight: 4 }}>Also here</span>
            {elsewhere.map(n => (
              <FootLink key={n.key} icon={<n.icon size={12} />} label={n.label}
                count={countFor(n.key)} onClick={n.onClick} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function SessionLine({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className="hover-opacity"
      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', width: '100%' }}>
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 1 }}>{label}</div>
      <div style={{ fontSize: 13, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</div>
    </button>
  )
}

function FootLink({ icon, label, count, onClick }: { icon: ReactNode; label: string; count: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className="hover-gold-border" style={pill}>
      {icon} {label}
      {count > 0 && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{count}</span>}
    </button>
  )
}
