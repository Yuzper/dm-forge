// path: src/components/wiki/ArticleEditor.tsx
import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react'
import { useStorePick } from '../../store/store'
import { useMenuClose } from '../../hooks/useMenuClose'
import {
  Plus, Trash2, Check, X, ChevronLeft, ScrollText,
  MoreHorizontal, Image as ImageIcon, Link,
  ShoppingBag, ChevronDown, ChevronRight, Feather, Library, PawPrint,
} from 'lucide-react'
import RichEditor from '../RichEditor'
import type { Article, ArticleSummary, ArticleType, MasterLootTable, LootItem } from '../../types'
import StatBlockEditor from '../StatBlockEditor'
import StatBlockLinkBar from './StatBlockLinkBar'
import { crToXp, CR_OPTIONS } from '../../utils/encounterBudget'
import { formatDate } from '../../utils/dates'
import { parseStatBlock, parseItemStatBlock, itemBlockHasData } from '../../types'
import StatBlockView from '../StatBlockView'
import ItemStatBlockEditor from '../ItemStatBlockEditor'
import ItemStatBlockView from '../ItemStatBlockView'
import LootTableEditor from '../LootTableEditor'
import LootTableView from '../LootTableView'
import { parseLootTable } from '../../types'
import SectionDivider from '../SectionDivider'
import { InWorldDatePicker } from '../InWorldDatePicker'
import {
  TIMELINE_DATE_FIELDS, DATE_IMPLIES_TRACK, parseMilestones, trackDay,
  AGE_TRACK_TYPES, derivedAge, ageSourceLabels, type DerivedAge, type Milestone,
} from '../../constants/timelineDates'
import { campaignPresentDay, getCampaignCalendar, yearLength } from '../../utils/timelineGeometry'
import LocationMapSection from '../LocationMapSection'
import AudienceControl from '../AudienceControl'
import ItemHoldersControl from '../ItemHoldersControl'
import PlayerNotesPanel from './PlayerNotesPanel'
import BuildSummaryPanel from './BuildSummaryPanel'
import { PC_SHEET_SYNCED } from '../../utils/portalSync'
import { useArticleContextMenu } from '../../hooks/useContextMenu'
import TrackVisibilityControl, { effectiveTrackMode, trackModePlayers } from './TrackVisibilityControl'
import type { TrackVisibility, TrackVisMode, SyncedPcSheet } from '../../types'
import QuestSubstepsSection, { parseSubsteps } from '../QuestSubstepsSection'
import type { Substep } from '../QuestSubstepsSection'
import QuestRewardSection, { parseReward } from '../QuestRewardSection'
import type { QuestReward } from '../QuestRewardSection'

import {
  ARTICLE_TYPES, ARTICLE_TRACKS, TRACK_VALUE_COLORS, MULTI_TRACKS, trackValues, stringifyMulti,
  getTrackTags, parseTags, formatTrackName, sidebarSectionLabel, imgBtnStyle, addBannerStyle,
  ARTICLE_BACKED_TRACKS, articleTypeLabel,
} from './wikiConstants'
import { ARTICLE_TYPE_COLORS } from '../../constants/articleTypes'
import { PreviewCropEditor } from './PreviewCropEditor'
import { ArticleRelationsPanel, RelationWebsSection, MemberCountSection, AffiliationsSection, GeographySection } from './ArticleRelationsPanel'
import { ClocksSection } from '../clocks/ClocksSection'
import { useModules } from '../../modules/useModules'

// Item Type/Rarity live in the item stat block; the sidebar tracks are just a
// mirror for quick display, so reseed them from the stat block on every load
// rather than trusting whatever was last persisted in the tracks JSON.
function withItemTracks(article: Article): Record<string, string> {
  let tracks: Record<string, string> = {}
  try { tracks = JSON.parse(article.tracks) } catch { /* ignore */ }
  if (article.article_type === 'item') {
    const ib = parseItemStatBlock(article.item_block)
    if (ib.category) tracks = { ...tracks, Type: ib.category }
    if (ib.rarity) tracks = { ...tracks, Rarity: ib.rarity }
  }
  return tracks
}

// ─── Track Row ─────────────────────────────────────────────────────────────────

// A labelled block of picker options. `label: null` renders the options
// ungrouped; a label renders an <optgroup>, which is how an article-backed
// track announces where its choices come from. `color` is the article type's
// accent, so the heading reads as "Location" at a glance.
export type TrackOptionGroup = { label: string | null; options: string[]; color?: string }

// Chromium renders select popups itself, so optgroup/option styling applies.
// Only the colour is set — the label keeps the browser's default heading text.
// Options would otherwise inherit the heading's accent, hence the reset.
const groupLabelStyle = (color?: string): React.CSSProperties => ({
  color: color ?? 'var(--text-secondary)',
})
const groupOptionStyle: React.CSSProperties = { color: 'var(--text-primary)' }

// Shared by TrackRow and MultiTrackRow: renders the groups, and when an
// article-backed group is empty says so instead of silently offering nothing.
function GroupedOptions({ groups }: { groups: TrackOptionGroup[] }) {
  return (
    <>
      {groups.map((g, i) => g.label === null ? (
        <Fragment key={i}>
          {g.options.map(o => <option key={o} value={o}>{o}</option>)}
        </Fragment>
      ) : (
        <optgroup key={i} label={g.label} style={groupLabelStyle(g.color)}>
          {g.options.length > 0
            ? g.options.map(o => <option key={o} value={o} style={groupOptionStyle}>{o}</option>)
            : <option disabled style={{ color: 'var(--text-muted)' }}>— none written yet —</option>}
        </optgroup>
      ))}
    </>
  )
}

function TrackRow({ trackKey, name, options, value, onChange, optionGroups, visControl }: {
  trackKey: string; name: string; options: string[]; value: string
  onChange: (v: string) => void; optionGroups?: TrackOptionGroup[]; visControl?: React.ReactNode
}) {
  // One de-duplicated list for the value/custom-mode logic, regardless of how
  // the options were assembled (static enum, article titles, or both).
  // Order is left alone: the fixed enums are authored deliberately — Size runs
  // Room→World, Difficulty runs Trivial→Deadly, Species groups by family — and
  // article titles arrive already sorted per type.
  const resolvedOptions = optionGroups
    ? Array.from(new Set(optionGroups.flatMap(g => g.options)))
    : Array.from(new Set(options))
  const isCustomOnly = optionGroups === undefined && options.length === 0
  const [customMode, setCustomMode] = useState(() => isCustomOnly || (value !== '' && !resolvedOptions.includes(value)))
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setCustomMode(isCustomOnly || (value !== '' && !resolvedOptions.includes(value)))
  }, [trackKey])

  useEffect(() => {
    if (customMode && !isCustomOnly) inputRef.current?.focus()
  }, [customMode])

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 84, flexShrink: 0 }}>{formatTrackName(name)}</span>
      {customMode ? (
        <div style={{ display: 'flex', gap: 4, flex: 1 }}>
          <input ref={inputRef} className="input" style={{ height: 28, fontSize: 12, flex: 1 }}
            value={value} placeholder={isCustomOnly ? `${name}…` : 'Custom…'}
            onChange={e => onChange(e.target.value)} />
          {!isCustomOnly && (
            <button onClick={() => { setCustomMode(false); onChange('') }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 4px', display: 'flex', alignItems: 'center' }}>
              <X size={11} />
            </button>
          )}
        </div>
      ) : (
        <select className="input" style={{ height: 28, paddingTop: 0, paddingBottom: 0, fontSize: 12, flex: 1 }} value={value}
          onChange={e => { if (e.target.value === '__custom__') { setCustomMode(true); onChange('') } else onChange(e.target.value) }}>
          <option value="">— none —</option>
          {optionGroups
            ? <GroupedOptions groups={optionGroups} />
            : resolvedOptions.map(o => <option key={o} value={o}>{o}</option>)}
          <option value="__custom__">Custom…</option>
        </select>
      )}
      {visControl}
    </div>
  )
}

// Age is a number you fill in yourself until the dates can say it: once there's
// a start date the row switches to a derived readout — to the end date, or for
// people to the campaign's present — and the editor writes that number into the
// track (see the sync effect in ArticleEditor).
function AgeTrackRow({ name, value, derived, sourceLabels, onChange, visControl }: {
  name: string; value: string; derived: DerivedAge | null
  sourceLabels: { start: string; end: string } | null
  onChange: (v: string) => void; visControl?: React.ReactNode
}) {
  // Ages written before this field was numeric ("Ancient", "unknown") stay
  // editable as text rather than being blanked by a number input; the row goes
  // numeric again as soon as the box holds a number or nothing.
  const numeric = value === '' || /^\d+(?:\.\d+)?$/.test(value)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 84, flexShrink: 0 }}>{formatTrackName(name)}</span>
      {derived !== null ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{derived.years} year{derived.years !== 1 ? 's' : ''}</span>
          {sourceLabels && (
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic' }}
              title={derived.to === 'present' ? 'Counted to the end of the latest dated session' : undefined}>
              from {sourceLabels.start.toLowerCase()} → {derived.to === 'present' ? 'now' : sourceLabels.end.toLowerCase()}
            </span>
          )}
          <span style={{ marginLeft: 'auto' }}>{visControl}</span>
        </div>
      ) : (
        <>
          <input className="input" style={{ height: 28, fontSize: 12, flex: 1 }}
            {...(numeric ? { type: 'number', min: 0 } : {})}
            value={value} placeholder="Years…"
            onChange={e => onChange(e.target.value)} />
          {visControl}
        </>
      )}
    </div>
  )
}

// Multi-value sibling of TrackRow (Allies, Rivals, …): holds a list of entries
// stored as a JSON array in the same track slot. Existing entries show as
// removable chips; a picker (dynamic article names + Custom…) adds more.
function MultiTrackRow({ name, value, onChange, optionGroups, visControl }: {
  name: string; value: string; onChange: (v: string) => void; optionGroups?: TrackOptionGroup[]; visControl?: React.ReactNode
}) {
  const entries = trackValues(value)
  const [customMode, setCustomMode] = useState(false)
  const [customText, setCustomText] = useState('')
  // Already-picked entries drop out of the picker. A group emptied that way is
  // dropped entirely — "none written yet" would be a lie when you've taken them
  // all — but a genuinely empty article type keeps its group so it can say so.
  const groups = (optionGroups ?? [])
    .map(g => ({ ...g, exhausted: g.options.length > 0, options: g.options.filter(o => !entries.includes(o)) }))
    .filter(g => g.options.length > 0 || !g.exhausted)

  const add = (v: string) => {
    const t = v.trim()
    if (!t || entries.includes(t)) return
    onChange(stringifyMulti([...entries, t]))
  }
  const remove = (v: string) => onChange(stringifyMulti(entries.filter(e => e !== v)))
  const commitCustom = () => { add(customText); setCustomText(''); setCustomMode(false) }

  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 8 }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 84, flexShrink: 0, marginTop: 5 }}>{formatTrackName(name)}</span>
      {visControl && <span style={{ order: 2, marginTop: 5 }}>{visControl}</span>}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        {entries.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {entries.map(e => (
              <span key={e} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '2px 4px 2px 8px', borderRadius: 99, border: '1px solid var(--border-light)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                {e}
                <button onClick={() => remove(e)} title="Remove"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        {customMode ? (
          <div style={{ display: 'flex', gap: 4 }}>
            <input autoFocus className="input" style={{ height: 28, fontSize: 12, flex: 1 }} value={customText}
              placeholder="Custom…" onChange={e => setCustomText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitCustom() } }} />
            <button onClick={commitCustom} className="btn btn-sm" style={{ fontSize: 11 }}>Add</button>
            <button onClick={() => { setCustomMode(false); setCustomText('') }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 4px', display: 'flex', alignItems: 'center' }}>
              <X size={11} />
            </button>
          </div>
        ) : (
          <select className="input" style={{ height: 28, paddingTop: 0, paddingBottom: 0, fontSize: 12 }} value=""
            onChange={e => { const v = e.target.value; if (!v) return; if (v === '__custom__') setCustomMode(true); else add(v) }}>
            <option value="">+ Add {formatTrackName(name).toLowerCase()}…</option>
            <GroupedOptions groups={groups} />
            <option value="__custom__">Custom…</option>
          </select>
        )}
      </div>
    </div>
  )
}
// ─── Article Menu ──────────────────────────────────────────────────────────────

function ArticleMenu({ onDelete, minor, onToggleMinor, webCount, onMarkHomebrew }: {
  onDelete: () => void
  minor: boolean
  onToggleMinor: () => void
  /** Webs it's a node in: deleting it leaves a minor article in its place there. */
  webCount: number
  /** Set for an SRD article: drop the SRD mark, making it the DM's own. */
  onMarkHomebrew?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useMenuClose(open, menuRef, v => { if (!v) setConfirmDelete(false); setOpen(v) })

  return (
    <div ref={menuRef} style={{ position: 'relative' }}>
      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setOpen(o => !o); setConfirmDelete(false) }} style={{ color: 'var(--text-muted)' }}>
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-md)', minWidth: 140, zIndex: 50, overflow: 'hidden' }}>
          <button onClick={e => { e.stopPropagation(); onToggleMinor(); setOpen(false) }} className="menu-item"
            title={minor ? 'Show it in the wiki list like any other article' : 'Keep it out of the wiki list and the health checks; search and the timeline still find it'}>
            <Feather size={13} /> {minor ? 'Make full article' : 'Mark as minor'}
          </button>
          {onMarkHomebrew && (
            <button onClick={e => { e.stopPropagation(); onMarkHomebrew(); setOpen(false) }} className="menu-item"
              title="Drop the SRD mark: it counts as something you wrote, in the wiki's SRD toggle and the health checks">
              <Library size={13} /> Mark as homebrew
            </button>
          )}
          <button
            onClick={e => { e.stopPropagation(); if (!confirmDelete) { setConfirmDelete(true); return } onDelete(); setOpen(false) }}
            className="menu-item menu-item-danger" style={confirmDelete ? { color: 'var(--danger-hover)' } : undefined}>
            <Trash2 size={13} /> {confirmDelete ? 'Confirm delete' : 'Delete'}
          </button>
          {confirmDelete && webCount > 0 && (
            <div style={{ padding: '6px 14px 9px', fontSize: 11, lineHeight: 1.45, color: 'var(--text-muted)', maxWidth: 220 }}>
              It stays in {webCount === 1 ? 'its web' : `${webCount} webs`} as an empty minor article. Remove it from the web to take it out entirely.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
// ─── Article Editor ────────────────────────────────────────────────────────────

// ── Creature variant types ─────────────────────────────────────────────────────

interface CreatureVariant {
  id: string
  name: string
  cr: string
  statblock: ReturnType<typeof parseStatBlock>
  loot_table_id: number | null
  loot_table: string  // JSON LootTable
}

function parseCreatureVariants(raw: string): CreatureVariant[] {
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length > 0 && 'name' in parsed[0]) {
      return parsed.map(v => ({
        id: v.id || `v_${Math.random().toString(36).slice(2)}`,
        name: v.name || 'Variant',
        // Keep unset CR as '' in data — '—' is only a display placeholder. Storing
        // '—' leaks a non-CR string that breaks the encounter balancer downstream.
        cr: v.cr || '',
        statblock: parseStatBlock(typeof v.statblock === 'string' ? v.statblock : JSON.stringify(v.statblock)),
        loot_table_id: v.loot_table_id ?? null,
        loot_table: v.loot_table || '{"name":"Loot","items":[]}',
      }))
    }
  } catch {}
  // Legacy: single statblock object → wrap as one variant
  const sb = parseStatBlock(raw)
  if (sb.hp > 0 || sb.ac > 0 || sb.actions.length > 0) {
    return [{ id: 'v_legacy', name: 'Standard', cr: '', statblock: sb, loot_table_id: null, loot_table: '{"name":"Loot","items":[]}' }]
  }
  return []
}

const STATBLOCK_TYPES: ArticleType[] = ['character', 'playerCharacter']
const LOOT_TYPES: ArticleType[] = ['character', 'playerCharacter']

// ── Creature Variants Section ──────────────────────────────────────────────────

function CreatureVariantsSection({
  variants, showLoot, masterTables, readMode, articleTitle: _articleTitle, lootSuggestions, onChange,
}: {
  variants: CreatureVariant[]
  /** Per-variant loot needs the Random Tables module. */
  showLoot: boolean
  masterTables: MasterLootTable[]
  readMode: boolean
  articleTitle: string
  lootSuggestions: string[]
  onChange: (v: CreatureVariant[]) => void
}) {
  const [expandedId, setExpandedId] = useState<string | null>(variants[0]?.id ?? null)

  const addVariant = () => {
    const id = `v_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const newV: CreatureVariant = {
      id, name: 'New Variant', cr: '',
      statblock: parseStatBlock('{}'),
      loot_table_id: null,
      loot_table: '{"name":"Loot","items":[]}',
    }
    onChange([...variants, newV])
    setExpandedId(id)
  }

  const updateVariant = (id: string, patch: Partial<CreatureVariant>) => {
    onChange(variants.map(v => v.id === id ? { ...v, ...patch } : v))
  }

  const removeVariant = (id: string) => {
    const next = variants.filter(v => v.id !== id)
    onChange(next)
    if (expandedId === id) setExpandedId(next[0]?.id ?? null)
  }

  return (
    <div style={{ padding: '0 24px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 16px' }}>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border-light), transparent)' }} />
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0 }}>Variants</div>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, var(--border-light), transparent)' }} />
      </div>

      {variants.length === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 16px', textAlign: 'center', border: '1px dashed var(--border-light)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)' }}>
          <span style={{ fontSize: 13 }}>No variants yet</span>
          {!readMode && <span style={{ fontSize: 11 }}>Add a variant to define combat stats for this creature</span>}
        </div>
      )}

      {variants.map(variant => {
        const isOpen = expandedId === variant.id
        const masterTable = masterTables.find(t => t.id === variant.loot_table_id)
        const extrasTable = parseLootTable(variant.loot_table)
        const sbHasData = variant.statblock.hp > 0 || variant.statblock.ac > 0 || variant.statblock.actions.length > 0

        return (
          <div key={variant.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', marginBottom: 8, overflow: 'hidden' }}>
            {/* Header row */}
            <div
              onClick={() => setExpandedId(isOpen ? null : variant.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', background: isOpen ? 'var(--bg-elevated)' : 'transparent', transition: 'background var(--transition)' }}
            >
              {isOpen ? <ChevronDown size={13} color="var(--text-muted)" /> : <ChevronRight size={13} color="var(--text-muted)" />}
              {readMode ? (
                <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', flex: 1 }}>{variant.name}</span>
              ) : (
                <input
                  value={variant.name}
                  onClick={e => e.stopPropagation()}
                  onChange={e => updateVariant(variant.id, { name: e.target.value })}
                  style={{ fontWeight: 600, fontSize: 13, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', flex: 1, minWidth: 0 }}
                  placeholder="Variant name…"
                />
              )}
              <span style={{ fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', borderRadius: 99, padding: '1px 8px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                CR {readMode ? (variant.cr || '—') : (
                  <select
                    value={CR_OPTIONS.includes(variant.cr) ? variant.cr : ''}
                    onClick={e => e.stopPropagation()}
                    onChange={e => updateVariant(variant.id, { cr: e.target.value })}
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)', outline: 'none', fontSize: 11, color: 'var(--text-secondary)', padding: '1px 2px' }}
                  >
                    <option value="">—</option>
                    {CR_OPTIONS.map(cr => <option key={cr} value={cr}>{cr}</option>)}
                  </select>
                )}
              </span>
              {(() => {
                const xp = crToXp(variant.cr)
                return (
                  <span
                    title={xp === null ? 'Unrecognized CR — no XP' : `${xp.toLocaleString()} XP`}
                    style={{ fontSize: 11, color: xp === null ? 'var(--text-muted)' : 'var(--gold)', background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', borderRadius: 99, padding: '1px 8px', flexShrink: 0 }}
                  >
                    {xp === null ? '— XP' : `${xp.toLocaleString()} XP`}
                  </span>
                )
              })()}
              {masterTable && (
                <span style={{ fontSize: 10, color: 'var(--success)', background: 'var(--success-bg)', border: '1px solid var(--success-border)', borderRadius: 99, padding: '1px 7px', flexShrink: 0 }}>
                  {masterTable.name}
                </span>
              )}
              {!readMode && variants.length > 1 && (
                <button
                  onClick={e => { e.stopPropagation(); removeVariant(variant.id) }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2, flexShrink: 0 }}
                  title="Remove variant"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>

            {/* Expanded body */}
            {isOpen && (
              <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: 20 }}>

                {/* Stat block */}
                <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>Stat Block</div>
                  {readMode ? (
                    sbHasData
                      ? <StatBlockView statblock={variant.statblock} name={variant.name} articleType="creature" />
                      : <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>No stat block — switch to Edit to add</div>
                  ) : (
                    <StatBlockEditor
                      value={variant.statblock}
                      onChange={sb => updateVariant(variant.id, { statblock: sb })}
                    />
                  )}
                </div>

                {/* Loot */}
                {showLoot && <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>Loot</div>
                  {/* Master table picker */}
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>Master loot table</div>
                    {readMode ? (
                      masterTable
                        ? <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 99, background: 'var(--success-bg)', border: '1px solid var(--success-border)', fontSize: 12, color: 'var(--success)', width: 'fit-content' }}>
                            <ShoppingBag size={11} /> {masterTable.name}
                          </div>
                        : <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>No master table</span>
                    ) : (
                      <select
                        className="input" style={{ fontSize: 12 }}
                        value={variant.loot_table_id ?? ''}
                        onChange={e => updateVariant(variant.id, { loot_table_id: e.target.value ? parseInt(e.target.value) : null })}
                      >
                        <option value="">— None —</option>
                        {(['creature', 'vendor', 'location', 'custom'] as const).map(cat => {
                          const group = masterTables.filter(t => t.category === cat)
                          if (!group.length) return null
                          const labels: Record<string, string> = { creature: 'Creature', vendor: 'Vendor', location: 'Location', custom: 'Custom' }
                          return (
                            <optgroup key={cat} label={labels[cat]}>
                              {group.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </optgroup>
                          )
                        })}
                      </select>
                    )}
                  </div>
                  {/* Master table preview */}
                  {readMode && masterTable && (() => {
                    let items: LootItem[] = []
                    try { items = JSON.parse(masterTable.items) } catch {}
                    if (!items.length) return null
                    return <div style={{ marginBottom: 8 }}><LootTableView label={`From ${masterTable.name}`} items={items} tableBadge={masterTable.name} wikiTitles={[]} onItemClick={() => {}} emptyMessage="" /></div>
                  })()}
                  {/* Inline extra items */}
                  {readMode ? (
                    <LootTableView
                      label={masterTable ? 'Extra drops' : 'Loot'}
                      items={extrasTable.items}
                      wikiTitles={[]}
                      onItemClick={() => {}}
                      emptyMessage="No extra items"
                    />
                  ) : (
                    <LootTableEditor
                      value={extrasTable}
                      onChange={t => updateVariant(variant.id, { loot_table: JSON.stringify(t) })}
                      suggestions={lootSuggestions}
                      showPriceWeight
                    />
                  )}
                </div>}
              </div>
            )}
          </div>
        )
      })}

      {!readMode && (
        <button
          onClick={addVariant}
          style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', background: 'transparent', border: '1px dashed var(--border)', borderRadius: 'var(--radius-sm)', color: 'var(--text-muted)', width: '100%', justifyContent: 'center', transition: 'all var(--transition)' }}
          className="hover-text"
        >
          <Plus size={13} /> Add variant
        </button>
      )}
    </div>
  )
}

function TimelineDatesSection({ articleType, tracks, setTracks, setDirty, readMode, baseYear, renderVis }: {
  articleType: ArticleType
  tracks: Record<string, string>
  setTracks: React.Dispatch<React.SetStateAction<Record<string, string>>>
  setDirty: (v: boolean) => void
  readMode: boolean
  baseYear: number
  // Inline player-visibility eye for a date field / milestone (edit mode only).
  renderVis?: (key: string, isMilestone: boolean) => React.ReactNode
}) {
  // Skip semantic fields already shown in Details.
  const typeTracks = ARTICLE_TRACKS[articleType] || {}
  const allFields = TIMELINE_DATE_FIELDS[articleType] ?? []
  const fields = allFields.filter(f => !(f.key in typeTracks))
  const milestones = parseMilestones(tracks.Timeline_Milestones)

  // Pair lookup uses the unfiltered list so the rule still holds when one half of
  // the pair is rendered elsewhere.
  const startField = allFields.find(f => f.role === 'start')
  const endField   = allFields.find(f => f.role === 'end')
  const [pairError, setPairError] = useState<{ key: string; msg: string } | null>(null)

  const dayOf = trackDay

  // A start/end pair can only be set in order — an end before its start (or a
  // start after its end) is rejected rather than stored. Milestones are freeform
  // by design and get no ordering rule.
  const setField = (key: string, v: string) => {
    const day = dayOf(v)
    if (day != null && startField && endField) {
      const otherDay = key === startField.key ? dayOf(tracks[endField.key])
                     : key === endField.key   ? dayOf(tracks[startField.key])
                     : null
      if (otherDay != null) {
        if (key === startField.key && day > otherDay) {
          setPairError({ key, msg: `${startField.label} can't be after ${endField.label.toLowerCase()}` })
          return
        }
        if (key === endField.key && day < otherDay) {
          setPairError({ key, msg: `${endField.label} can't be before ${startField.label.toLowerCase()}` })
          return
        }
      }
    }
    setPairError(null)
    setTracks(prev => {
      const updated = { ...prev, [key]: v }
      const implied = DATE_IMPLIES_TRACK[key]
      if (implied) {
        if (v) updated[implied.track] = implied.value
        // Clearing the date takes back the status it set, if that status still
        // holds the implied value. Otherwise removing a death date would leave
        // the character Dead — and an age that can't count to the present.
        else if (prev[implied.track] === implied.value) updated[implied.track] = implied.cleared ?? ''
      }
      return updated
    })
    setDirty(true)
  }
  const setMilestones = (list: Milestone[]) => { setTracks(prev => ({ ...prev, Timeline_Milestones: JSON.stringify(list) })); setDirty(true) }
  const addMilestone = () => setMilestones([...milestones, { id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label: '', date: '' }])
  const updateMilestone = (id: string, patch: Partial<Milestone>) => setMilestones(milestones.map(m => m.id === id ? { ...m, ...patch } : m))
  const removeMilestone = (id: string) => setMilestones(milestones.filter(m => m.id !== id))

  const fmt = (raw: string) => { try { const d = JSON.parse(raw); return `Day ${d.day}, Year ${d.year}` } catch { return raw } }
  const setFields = [...fields.filter(f => tracks[f.key])]
  const setMs = milestones.filter(m => m.date)

  return (
    <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
      <div style={sidebarSectionLabel}>Timeline</div>
      {readMode ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {setFields.map(f => (
            <div key={f.key} style={{ fontSize: 11 }}><span style={{ color: 'var(--text-muted)' }}>{f.label}: </span><span style={{ color: 'var(--gold)', fontWeight: 600 }}>{fmt(tracks[f.key])}</span></div>
          ))}
          {setMs.map(m => (
            <div key={m.id} style={{ fontSize: 11 }}><span style={{ color: 'var(--text-muted)' }}>{m.label || 'Milestone'}: </span><span style={{ color: 'var(--gold)', fontWeight: 600 }}>{fmt(m.date)}</span></div>
          ))}
          {setFields.length === 0 && setMs.length === 0 && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>— not on timeline —</span>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {fields.map(f => (
            <div key={f.key}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {f.label}
                  {f.optional && <span style={{ opacity: 0.7, fontStyle: 'italic' }}> (Optional)</span>}
                </span>
                {renderVis?.(f.key, false)}
              </div>
              <InWorldDatePicker value={tracks[f.key] || ''} onChange={v => setField(f.key, v)} label="" baseYear={baseYear} />
              {pairError?.key === f.key && (
                <div style={{ fontSize: 10, color: 'var(--danger)', marginTop: 4 }}>{pairError.msg}</div>
              )}
            </div>
          ))}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Milestones</span>
              <button onClick={addMilestone} style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, background: 'none', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px 7px' }}><Plus size={11} /> Add</button>
            </div>
            {milestones.map(m => (
              <div key={m.id} style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 8, padding: 8, border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input className="input" value={m.label} onChange={e => updateMilestone(m.id, { label: e.target.value })} placeholder="Label (e.g. Rebuilt)" style={{ flex: 1, minWidth: 0, fontSize: 12, height: 28 }} />
                  {renderVis?.(m.id, true)}
                  <button onClick={() => removeMilestone(m.id)} title="Remove" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 2, flexShrink: 0 }}><X size={13} /></button>
                </div>
                <InWorldDatePicker value={m.date} onChange={v => updateMilestone(m.id, { date: v })} label="" baseYear={baseYear} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function ArticleEditor({ article, onBack, backLabel = 'Back to Wiki' }: { article: Article; onBack: () => void; backLabel?: string }) {
  const { updateArticle, deleteArticle, navigateToArticleByTitle, getArticleBacklinks, currentCampaign, articles, allArticles, loadAllArticles, navigateTo, setRelationsFocusArticleId, setHintContext, players, loadPlayers, sessions } = useStorePick(
    'updateArticle', 'deleteArticle', 'navigateToArticleByTitle', 'getArticleBacklinks', 'currentCampaign',
    'articles', 'allArticles', 'loadAllArticles', 'navigateTo', 'setRelationsFocusArticleId',
    'setHintContext', 'players', 'loadPlayers', 'sessions',
  )
  const articleMenu = useArticleContextMenu()
  // Sections owned by a module render only while it's on for the campaign. Their
  // state still loads and saves with the article, so nothing is lost while off.
  const { isOn } = useModules()
  const rulesOn = isOn('rules'), lootOn = isOn('loot-tables'), websOn = isOn('relations')
  const timelineOn = isOn('timeline'), clocksOn = isOn('clocks'), mapsOn = isOn('maps')
  // Who sees what in the player portal: the audience picker, the per-field eyes,
  // items given to players, and what players wrote on their character's page.
  const playersOn = isOn('players')

  // Article names per type for the track dropdowns, derived from the store's
  // live list so newly created articles show up immediately. Alphabetical.
  const namesByType = useMemo(() => {
    const m: Record<string, string[]> = {}
    for (const a of allArticles) (m[a.article_type] ??= []).push(a.title)
    for (const k in m) m[k].sort((a, b) => a.localeCompare(b))
    return m
  }, [allArticles])
  // Quest reward items can link to any item-ish article
  const rewardItemNames = useMemo(
    () => [...(namesByType.item ?? []), ...(namesByType.artifact ?? [])].sort((a, b) => a.localeCompare(b)),
    [namesByType]
  )
  const [masterTables, setMasterTables]       = useState<MasterLootTable[]>([])

  const [title, setTitle]             = useState(article.title)
  // The body text lives in a ref, not state: typing must not re-render the
  // whole page (every Details row, stat block and loot editor) per keystroke.
  // `contentRev` counts edits, so an autosave in flight can tell whether text
  // was typed while it was writing.
  const contentRef = useRef(article.content)
  const contentRev = useRef(0)
  const [articleType, setArticleType] = useState<ArticleType>(article.article_type as ArticleType)
  const [tracks, setTracks]           = useState<Record<string, string>>(() => withItemTracks(article))
  // Per-field player visibility. DM-only metadata, so it saves straight away
  // through the store (not via the article's dirty/save cycle).
  const [trackVis, setTrackVis]       = useState<TrackVisibility>(() => { try { return JSON.parse(article.track_visibility || '{}') } catch { return {} } })
  const [statblock, setStatblock]     = useState(() => parseStatBlock(article.statblock))
  const [variants, setVariants]       = useState<CreatureVariant[]>(() => parseCreatureVariants(article.statblock))
  const [itemBlock, setItemBlock]     = useState(() => parseItemStatBlock(article.item_block))
  const [tags, setTags]               = useState<string[]>(() => parseTags(article.tags))
  const [tagInput, setTagInput]       = useState('')
  const [coverImage, setCoverImage]   = useState<string | null>(article.cover_image || null)
  const [portraitImage, setPortraitImage] = useState<string | null>(article.portrait_image || null)
  // Hover-card framing of the preview picture (portrait, else banner); '' = default.
  const [previewCrop, setPreviewCrop] = useState<string>(article.preview_crop || '')
  const [backlinks, setBacklinks]     = useState<ArticleSummary[]>([])
  const [relationWebs, setRelationWebs] = useState<any[]>([])
  const [relationWebsLoaded, setRelationWebsLoaded] = useState(false)
  const [memberWebs, setMemberWebs] = useState<any[]>([])
  // Minor = a stand-in for a web node (electron/main/webArticles.ts). Saved at
  // once rather than with the rest of the page, like the visibility eyes.
  const [isMinor, setIsMinor] = useState(!!article.minor)
  useEffect(() => { setIsMinor(!!article.minor) }, [article.id, article.minor])
  const setMinor = (next: boolean) => {
    setIsMinor(next)
    void updateArticle(article.id, { minor: next ? 1 : 0 })
  }
  // An SRD creature (articles.source): credited at the foot of the sidebar until
  // the DM calls it their own. Saved at once too.
  const [isSrd, setIsSrd] = useState(article.source === 'srd')
  useEffect(() => { setIsSrd(article.source === 'srd') }, [article.id, article.source])
  const markHomebrew = () => {
    setIsSrd(false)
    void updateArticle(article.id, { source: '' })
  }
  // A character using a creature's stat block (StatBlockLinkBar): `statblock`
  // then holds the creature's block, as the main process resolved it. Saved at
  // once, with a copy of the block, so the column holds what was last in use.
  const linkFrom = (a: Article) => a.statblock_source_id != null
    ? { sourceId: a.statblock_source_id, variantId: a.statblock_variant ?? '' } : null
  const [sbLink, setSbLink] = useState(() => linkFrom(article))
  useEffect(() => { setSbLink(linkFrom(article)) }, [article.id])
  const linkCreatureStatblock = (sourceId: number, variantId: string, sb: ReturnType<typeof parseStatBlock>) => {
    setSbLink({ sourceId, variantId })
    setStatblock(sb)
    void updateArticle(article.id, { statblock_source_id: sourceId, statblock_variant: variantId, statblock: JSON.stringify(sb) })
  }
  const stopUsingCreature = () => {
    setSbLink(null)
    void updateArticle(article.id, { statblock_source_id: null, statblock_variant: '', statblock: JSON.stringify(statblock) })
  }
  const [dirty, setDirty]             = useState(false)
  const [saving, setSaving]           = useState(false)
  const [readMode, setReadMode]       = useState(true)
  const [savedTick, setSavedTick]     = useState(0)   // bumped after each save — refreshes derived sections

  // Floating hint follows the article mode: reading vs. editing
  useEffect(() => {
    setHintContext(readMode ? 'wiki-article-read' : 'wiki-linking')
    return () => setHintContext(null)
  }, [readMode, setHintContext])

  // Loot — inline extras JSON (extra items layered on top of any linked master table)
  const [lootTableJson, setLootTableJson] = useState(article.loot_table || '{"name":"Loot","items":[]}')
  // Master table FK
  const [lootTableId, setLootTableId] = useState<number | null>(article.loot_table_id ?? null)
  // Quest substeps
  const [substeps, setSubsteps] = useState<Substep[]>(() => parseSubsteps(article.substeps))
  // Quest reward — one record per quest (currency / items / information / other)
  const [reward, setReward]     = useState<QuestReward>(() => parseReward(article.rewards))

  const hasStatblock = rulesOn && STATBLOCK_TYPES.includes(articleType)
  const hasItemBlock = rulesOn && articleType === 'item'
  const hasLoot      = lootOn && LOOT_TYPES.includes(articleType)
  const hasMap       = articleType === 'location' && mapsOn
  const hasQuest     = articleType === 'quest'

  const pendingRef = useRef({ title, articleType, tracks, statblock, variants, itemBlock, lootTableJson, lootTableId, tags, coverImage, portraitImage, previewCrop, dirty, id: article.id, substeps, reward })
  pendingRef.current = { title, articleType, tracks, statblock, variants, itemBlock, lootTableJson, lootTableId, tags, coverImage, portraitImage, previewCrop, dirty, id: article.id, substeps, reward }

  useEffect(() => {
    return () => {
      const p = pendingRef.current
      if (p.dirty) window.api.updateArticle(p.id, {
        title: p.title, content: contentRef.current, article_type: p.articleType,
        tracks: JSON.stringify(p.tracks),
        statblock: p.articleType === 'creature' ? JSON.stringify(p.variants) : JSON.stringify(p.statblock),
        item_block: JSON.stringify(p.itemBlock),
        loot_table: p.lootTableJson, loot_table_id: p.lootTableId,
        tags: JSON.stringify(p.tags), cover_image: p.coverImage, portrait_image: p.portraitImage, preview_crop: p.previewCrop,
        substeps: JSON.stringify(p.substeps),
        rewards:  JSON.stringify(p.reward),
      })
    }
  }, [])

  useEffect(() => {
    setTitle(article.title); contentRef.current = article.content
    setArticleType(article.article_type as ArticleType)
    setTracks(() => withItemTracks(article))
    setTrackVis(() => { try { return JSON.parse(article.track_visibility || '{}') } catch { return {} } })
    setStatblock(parseStatBlock(article.statblock))
    setVariants(parseCreatureVariants(article.statblock))
    setItemBlock(parseItemStatBlock(article.item_block))
    setTags(parseTags(article.tags))
    setCoverImage(article.cover_image || null); setPortraitImage(article.portrait_image || null)
    setPreviewCrop(article.preview_crop || '')
    setLootTableJson(article.loot_table || '{"name":"Loot","items":[]}')
    setLootTableId(article.loot_table_id ?? null)
    setSubsteps(parseSubsteps(article.substeps))
    setReward(parseReward(article.rewards))
    setDirty(false)
  }, [article.id])

  useEffect(() => { getArticleBacklinks(article.title).then(setBacklinks) }, [article.title])

  // A sync just wrote the player's saved build onto this page in the database
  // (electron/main/pcSheets.ts). Take the same fields here, so the page shows it
  // and a save from this editor can't put the old values back; an edit in
  // progress keeps everything else.
  useEffect(() => {
    const on = (e: Event) => {
      const synced = (e as CustomEvent<SyncedPcSheet>).detail
      if (synced.articleId === article.id) setStatblock(sb => ({ ...sb, ...synced.patch }))
    }
    window.addEventListener(PC_SHEET_SYNCED, on)
    return () => window.removeEventListener(PC_SHEET_SYNCED, on)
  }, [article.id])

  // ── Age ─────────────────────────────────────────────────────────────────────
  // Years are counted in the campaign's own calendar, so a 300-day year ages its
  // people at its own rate.
  // Memoised: the calendar is parsed from JSON, and this sits on the typing path.
  const yearLen = useMemo(() => yearLength(getCampaignCalendar(currentCampaign)), [currentCampaign])
  // "Now" for a living character's age: the timeline's present.
  const presentDay = useMemo(() => campaignPresentDay(sessions), [sessions])
  // Derived ages go with Timeline: while it's off, Age is a plain typed field.
  const ageFromDates = timelineOn ? derivedAge(articleType, tracks, yearLen, presentDay) : null
  // Once the age can be derived it replaces whatever was typed before —
  // otherwise a hand-filled age would sit there contradicting the dates. Only
  // while editing: opening an article to read it shouldn't rewrite it. An age
  // counted to the present is refreshed here too, as sessions move time on.
  useEffect(() => {
    if (readMode || ageFromDates === null) return
    const derived = String(ageFromDates.years)
    if (tracks.Age === derived) return
    setTracks(prev => ({ ...prev, Age: derived }))
    setDirty(true)
  }, [readMode, ageFromDates, tracks.Age])

  // ── Per-field player visibility ─────────────────────────────────────────────
  // The roster loads when a campaign is opened, but not on the wiki/article
  // history-restore path — fetch it here so "Some players" is never empty.
  useEffect(() => { if (players.length === 0) loadPlayers() }, [])
  const allPlayers = useMemo(
    () => players.map(p => ({ id: p.id, label: p.display_name || p.username })),
    [players]
  )
  // Saves through the store so `currentArticle` stays in step — writing straight
  // to the DB leaves the in-memory article stale and the eyes read as defaults.
  const persistVis = (next: TrackVisibility) => {
    setTrackVis(next)
    updateArticle(article.id, { track_visibility: JSON.stringify(next) })
  }
  const patchVis = (key: string, isMs: boolean, patch: (prev: { mode: TrackVisMode; players?: number[] }) => { mode: TrackVisMode; players?: number[] }) => {
    const bucket = isMs ? 'milestones' : 'tracks'
    const cur = { ...(trackVis[bucket] ?? {}) }
    cur[key] = patch(cur[key] ?? { mode: effectiveTrackMode(trackVis, key, isMs) })
    persistVis({ ...trackVis, [bucket]: cur })
  }
  const renderVis = (key: string, isMs = false) => playersOn && (
    <TrackVisibilityControl
      mode={effectiveTrackMode(trackVis, key, isMs)}
      players={trackModePlayers(trackVis, key, isMs)}
      allPlayers={allPlayers}
      onMode={mode => patchVis(key, isMs, prev => ({ mode, players: prev.players ?? [] }))}
      onTogglePlayer={id => patchVis(key, isMs, prev => {
        const set = new Set(prev.players ?? [])
        set.has(id) ? set.delete(id) : set.add(id)
        return { mode: 'restricted', players: [...set] }
      })}
    />
  )

  const reloadRelationWebs = useCallback(() => {
    // Webs off: nothing to show, so don't ask.
    if (!websOn) { setRelationWebs([]); setMemberWebs([]); setRelationWebsLoaded(true); return }
    setRelationWebsLoaded(false)
    window.api.listRelationWebsForArticle(article.id).then(ws => {
      setRelationWebs(ws || []); setRelationWebsLoaded(true)
    })
    window.api.listRelationWebsForMember(article.id).then(ws => setMemberWebs(ws || []))
  }, [article.id, websOn])
  useEffect(() => { reloadRelationWebs() }, [reloadRelationWebs])

  // Open a web with this article's node selected. Navigate first: _goto's
  // relations branch sets the open web from the location and clears the focus,
  // so the focus is planted after (same order as the "Show in web" menu).
  const openWeb = (webId: number) => {
    navigateTo({ type: 'relations', webId })
    setRelationsFocusArticleId(article.id)
  }

  useEffect(() => {
    if (!currentCampaign) return
    loadAllArticles()
  }, [currentCampaign?.id])
  // Master loot tables are for Random Tables only (the fetch also seeds defaults).
  useEffect(() => {
    if (currentCampaign && lootOn) window.api.getLootTables(currentCampaign.id).then(setMasterTables)
  }, [currentCampaign?.id, lootOn])

  // One debounced autosave for every field. Typing restarts it directly (the
  // text doesn't re-render); other fields restart it from the effect below.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveRef = useRef<() => void>(() => {})
  const scheduleSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { saveTimer.current = null; saveRef.current() }, 1500)
  }, [])

  const save = useCallback(async () => {
    if (!dirty) return
    setSaving(true)
    const rev = contentRev.current
    const statblockJson = articleType === 'creature' ? JSON.stringify(variants) : JSON.stringify(statblock)
    await updateArticle(article.id, {
      title, content: contentRef.current, article_type: articleType,
      tracks: JSON.stringify(tracks), statblock: statblockJson,
      item_block: JSON.stringify(itemBlock),
      loot_table: lootTableJson, loot_table_id: lootTableId,
      tags: JSON.stringify(tags), cover_image: coverImage, portrait_image: portraitImage, preview_crop: previewCrop,
      substeps: JSON.stringify(substeps),
      rewards:  JSON.stringify(reward),
    })
    // Text typed while the write was in flight still needs saving.
    if (contentRev.current === rev) setDirty(false)
    else scheduleSave()
    setSaving(false); setSavedTick(t => t + 1)
  }, [article.id, dirty, title, articleType, tracks, statblock, variants, itemBlock, lootTableJson, lootTableId, tags, coverImage, portraitImage, previewCrop, substeps, reward, updateArticle, scheduleSave])
  saveRef.current = save

  useEffect(() => {
    if (dirty) scheduleSave()
  }, [dirty, title, articleType, tracks, statblock, variants, itemBlock, lootTableJson, lootTableId, tags, coverImage, portraitImage, previewCrop])

  const pickImage = async (setter: (v: string | null) => void) => {
    const path = await window.api.selectImageFile()
    if (!path) return
    const full = await window.api.getImagePath(path)
    setter(full.replace('file://', '')); setDirty(true)
  }

  const addTag = () => {
    const t = tagInput.trim().toLowerCase().replace(/\s+/g, '-')
    if (!t || tags.includes(t)) return
    setTags(prev => [...prev, t]); setTagInput(''); setDirty(true)
  }
  const removeTag = (tag: string) => { setTags(prev => prev.filter(t => t !== tag)); setDirty(true) }

  // A quest's Player_Character only means anything for personal quests — hide it
  // otherwise so the Details panel isn't offering an irrelevant field.
  const currentTypeTracks = Object.entries(ARTICLE_TRACKS[articleType] || {})
    .filter(([name]) => !(articleType === 'quest' && name === 'Player_Character' && tracks.Type !== 'Personal'))

  // Which article types feed this type's pickers — named in the Details footnote
  // so the growing-list behaviour is stated outright, not just implied by the
  // dropdown's group headings.
  const trackSourceLabels = (() => {
    const types = new Set<ArticleType>()
    for (const [name] of currentTypeTracks) for (const t of ARTICLE_BACKED_TRACKS[name] ?? []) types.add(t)
    return [...types].map(articleTypeLabel)
  })()

  const statblockHasData =statblock.ac > 0 || statblock.hp > 0 || statblock.traits.length > 0 || statblock.actions.length > 0

  const lootSuggestions = articles.filter(a => ['item', 'artifact', 'note'].includes(a.article_type)).map(a => a.title)

  // For read-mode loot display — delegates to LootTableView
  const renderLootReadMode = (items: LootItem[], label: string, tableBadge?: string) => (
    <LootTableView
      label={label}
      items={items}
      tableBadge={tableBadge}
      wikiTitles={articles.map(a => a.title)}
      onItemClick={name => {
        if (articles.some(a => a.title.toLowerCase() === name.toLowerCase()))
          navigateToArticleByTitle(name)
      }}
      emptyMessage="No items — switch to Edit to add"
    />
  )

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header bar */}
      <div style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-surface)', flexShrink: 0, display: 'flex', alignItems: 'stretch', minHeight: 48 }}>
        <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0 16px', background: 'transparent', border: 'none', borderRight: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'color var(--transition)' }}
          className="hover-text">
          <ChevronLeft size={14} /> {backLabel}
        </button>
        <div style={{ display: 'flex', alignItems: 'center', padding: '0 20px', flex: 1, minWidth: 0 }}>
          <input value={title} onChange={e => { setTitle(e.target.value); setDirty(true) }} readOnly={readMode}
            style={{ background: 'transparent', border: 'none', outline: 'none', fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '0.03em', width: '100%', cursor: readMode ? 'default' : 'text' }}
            placeholder="Article title…" />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 16px', borderLeft: '1px solid var(--border)', flexShrink: 0 }}>
          {playersOn && <AudienceControl entityType="article" entityId={article.id} />}
          {playersOn && (articleType === 'item' || articleType === 'artifact') && <ItemHoldersControl articleId={article.id} />}
          {readMode ? (
            <button className="btn btn-sm" onClick={() => setReadMode(false)}>Edit</button>
          ) : (
            <>
              {dirty
                ? <button className="btn btn-sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : <><Check size={12} /> Save</>}</button>
                : <span style={{ fontSize: 11, color: 'var(--gold-dim)' }}>Saved</span>
              }
              <button className="btn btn-sm btn-ghost" onClick={() => setReadMode(true)}>Done</button>
            </>
          )}
          <ArticleMenu onDelete={async () => { await deleteArticle(article.id); onBack() }}
            minor={isMinor} onToggleMinor={() => setMinor(!isMinor)} webCount={memberWebs.length}
            onMarkHomebrew={isSrd ? markHomebrew : undefined} />
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto' }}>
        {isMinor && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 24px', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-muted)' }}>
            <Feather size={13} style={{ flexShrink: 0 }} />
            <span style={{ flex: 1 }}>
              A minor article{memberWebs.length > 0 ? `, standing in for someone in ${memberWebs.map(w => w.name).join(', ')}` : ''}. The wiki list hides it until you turn on Minor; search and the timeline still find it.
            </span>
            <button className="btn btn-sm" onClick={() => setMinor(false)}>Make full article</button>
          </div>
        )}
        {/* Banner */}
        {coverImage ? (
          <div style={{ height: 200, position: 'relative', overflow: 'hidden' }}>
            <img src={`file://${coverImage}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to bottom, transparent 40%, rgba(0,0,0,0.7) 100%)' }} />
            {!readMode && (
              <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 6 }}>
                <button onClick={() => pickImage(setCoverImage)} style={imgBtnStyle}><ImageIcon size={11} /> Change banner</button>
                <button onClick={() => { setCoverImage(null); setDirty(true) }} style={{ ...imgBtnStyle, color: '#e05555', borderColor: 'rgba(224,85,85,0.4)' }}><X size={11} /> Remove</button>
              </div>
            )}
          </div>
        ) : !readMode ? (
          <button onClick={() => pickImage(setCoverImage)} style={addBannerStyle}
            className="hover-bg">
            <ImageIcon size={13} /> Add banner image
          </button>
        ) : null}

        <div style={{ display: 'flex', alignItems: 'flex-start' }}>
          {/* Main content */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            {/* Type picker */}
            {!readMode && (
              <div style={{ padding: '10px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {ARTICLE_TYPES.map(t => {
                  const Icon = t.icon; const active = t.value === articleType
                  return (
                    <button key={t.value} onClick={() => { setArticleType(t.value); setDirty(true) }} style={{
                      display: 'flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 99,
                      border: `1px solid ${active ? t.color + '88' : 'var(--border-light)'}`,
                      background: active ? `${t.color}18` : 'transparent',
                      color: active ? t.color : 'var(--text-muted)',
                      fontSize: 11, cursor: 'pointer', transition: 'all 120ms ease',
                    }}>
                      <Icon size={9} /> {t.label}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Editor */}
            <div style={{ padding: '0 8px' }}>
              <RichEditor key={article.id} content={contentRef.current}
                onChange={v => { contentRef.current = v; contentRev.current++; setDirty(true); scheduleSave() }}
                placeholder={`Start writing… Use [[ to link wiki articles, ${rulesOn ? '@@ for spells, ' : ''}\\\\ for sessions${isOn('soundboard') ? ', %% for sounds' : ''}.`}
                onWikiLinkClick={navigateToArticleByTitle} expandable readOnly={readMode} excludeTitle={title}
                dropCapId={`article:${article.id}`} dropCapKind="article" />
            </div>

            {/* Stat block — non-creature types */}
            {hasStatblock && (
              <div style={{ padding: '0 24px 32px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 20px' }}>
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border-light), transparent)' }} />
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0 }}>Stat Block</div>
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, var(--border-light), transparent)' }} />
                </div>
                {articleType === 'character' && (
                  <StatBlockLinkBar sourceId={sbLink?.sourceId ?? null} variantId={sbLink?.variantId ?? ''}
                    readMode={readMode} ownHasData={statblockHasData}
                    onLink={linkCreatureStatblock} onUnlink={stopUsingCreature} />
                )}
                {/* A creature's block in use is read here, edited on the creature. */}
                {sbLink && articleType === 'character' ? (
                  <StatBlockView statblock={statblock} name={title} articleType={articleType} />
                ) : readMode ? (
                  statblockHasData
                    ? <StatBlockView statblock={statblock} name={title} articleType={articleType} />
                    : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 16px', textAlign: 'center', border: '1px dashed var(--border-light)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)' }}>
                        <span style={{ fontSize: 13 }}>No stat block yet</span>
                        <span style={{ fontSize: 11 }}>Switch to Edit mode to add combat stats</span>
                      </div>
                ) : <StatBlockEditor value={statblock} onChange={sb => { setStatblock(sb); setDirty(true) }} showLevel={articleType === 'playerCharacter' || articleType === 'character'} showCR={articleType === 'character'} />}
              </div>
            )}

            {/* What the player built in the portal. The builder is part of Game
                Rules (Rules & Combat); each save of a finished build is written onto
                the stat block above when DM Forge syncs. */}
            {playersOn && rulesOn && articleType === 'playerCharacter' && (
              <BuildSummaryPanel articleId={article.id} />
            )}
            {playersOn && articleType === 'playerCharacter' && <PlayerNotesPanel articleId={article.id} />}

            {/* Item stat block — magic-item "Wondrous item, uncommon" block */}
            {hasItemBlock && (
              <div style={{ padding: '0 24px 32px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 20px' }}>
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border-light), transparent)' }} />
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0 }}>Item Stats</div>
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, var(--border-light), transparent)' }} />
                </div>
                {readMode ? (
                  itemBlockHasData(itemBlock)
                    ? <ItemStatBlockView
                        itemBlock={itemBlock}
                        name={title}
                        image={portraitImage ? `file://${portraitImage}` : coverImage ? `file://${coverImage}` : null}
                      />
                    : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 16px', textAlign: 'center', border: '1px dashed var(--border-light)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)' }}>
                        <span style={{ fontSize: 13 }}>No item stats yet</span>
                        <span style={{ fontSize: 11 }}>Switch to Edit mode to add type, rarity, and properties</span>
                      </div>
                ) : <ItemStatBlockEditor value={itemBlock} onChange={ib => {
                      setItemBlock(ib)
                      // Mirror the item-block Type/Rarity into the article's Type/Rarity
                      // tracks — they drive the hover card, timeline and relation styling,
                      // and there's no separate input for them. Keep auto-tags in sync too.
                      setTracks(prev => {
                        if ((prev.Type ?? '') === ib.category && (prev.Rarity ?? '') === ib.rarity) return prev
                        const updated = { ...prev, Type: ib.category, Rarity: ib.rarity }
                        const oldTrackTags = getTrackTags(prev)
                        const newTrackTags = getTrackTags(updated)
                        setTags(prevTags => {
                          const manualTags = prevTags.filter(t => !oldTrackTags.includes(t))
                          return Array.from(new Set([...manualTags, ...newTrackTags]))
                        })
                        return updated
                      })
                      setDirty(true)
                    }} />}
              </div>
            )}

            {/* Creature variants section */}
            {articleType === 'creature' && rulesOn && (
              <CreatureVariantsSection
                variants={variants}
                showLoot={lootOn}
                masterTables={masterTables}
                readMode={readMode}
                articleTitle={title}
                lootSuggestions={lootSuggestions}
                onChange={v => { setVariants(v); setDirty(true) }}
              />
            )}

            {/* Map section */}
            {hasMap && (
              <div style={{ padding: '0 24px 32px' }}>
                <SectionDivider label="Maps" />
                <LocationMapSection articleId={article.id} readMode={readMode} campaignId={currentCampaign!.id} />
              </div>
            )}

            {/* Quest substeps section */}
            {hasQuest && (
              <div style={{ padding: '0 24px 32px' }}>
                <SectionDivider label="Substeps" />
                <QuestSubstepsSection
                  articleId={article.id}
                  substeps={substeps}
                  readMode={readMode}
                  onChange={steps => { setSubsteps(steps); setDirty(true) }}
                />
              </div>
            )}

            {/* Quest rewards section */}
            {hasQuest && (
              <div style={{ padding: '0 24px 32px' }}>
                <SectionDivider label="Reward" />
                <QuestRewardSection
                  reward={reward}
                  readMode={readMode}
                  itemSuggestions={rewardItemNames}
                  onOpenArticle={navigateToArticleByTitle}
                  onChange={r => { setReward(r); setDirty(true) }}
                />
              </div>
            )}

            {/* Loot / Inventory section */}
            {hasLoot && (() => {
              const extrasTable = parseLootTable(lootTableJson)
              const masterTable = masterTables.find(t => t.id === lootTableId)

              return (
                <div style={{ padding: '0 24px 32px' }}>
                  <SectionDivider label={extrasTable.name || 'Loot'} />

                  {/* Master loot table picker */}
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                      Master loot table
                    </div>
                    {readMode ? (
                      masterTable ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 99, background: 'var(--success-bg)', border: '1px solid var(--success-border)', fontSize: 12, color: 'var(--success)', width: 'fit-content' }}>
                          <ShoppingBag size={11} /> {masterTable.name}
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>No master table — using inline items only</span>
                      )
                    ) : (
                      <select className="input" style={{ fontSize: 12 }} value={lootTableId ?? ''} onChange={e => { setLootTableId(e.target.value ? parseInt(e.target.value) : null); setDirty(true) }}>
                        <option value="">— None (inline items only) —</option>
                        {(['creature', 'vendor', 'location', 'custom'] as const).map(cat => {
                          const group = masterTables.filter(t => t.category === cat)
                          if (group.length === 0) return null
                          const labels: Record<string, string> = { creature: 'Creature', vendor: 'Vendor', location: 'Location', custom: 'Custom' }
                          return (
                            <optgroup key={cat} label={labels[cat]}>
                              {group.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </optgroup>
                          )
                        })}
                      </select>
                    )}
                  </div>

                  {/* Show master table items preview in read mode */}
                  {readMode && masterTable && (() => {
                    let masterItems: LootItem[] = []
                    try { masterItems = JSON.parse(masterTable.items) } catch {}
                    if (masterItems.length === 0) return null
                    return (
                      <div style={{ marginBottom: 12 }}>
                        {renderLootReadMode(masterItems, `From ${masterTable.name}`, masterTable.name)}
                      </div>
                    )
                  })()}

                  {/* Extras / inline items */}
                  <div>
                    {readMode ? (
                      renderLootReadMode(
                        extrasTable.items,
                        masterTable ? 'Extra drops' : 'Loot',
                      )
                    ) : (
                      <LootTableEditor
                        value={extrasTable}
                        onChange={t => { setLootTableJson(JSON.stringify(t)); setDirty(true) }}
                        suggestions={lootSuggestions}
                        showPriceWeight={['creature', 'character', 'playerCharacter'].includes(articleType)}
                      />
                    )}
                  </div>
                </div>
              )
            })()}
          </div>

          {/* Right sidebar */}
          <div style={{ width: 260, flexShrink: 0, borderLeft: '1px solid var(--border)', position: 'sticky', top: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
              <div style={sidebarSectionLabel}>{article.title}</div>
              {portraitImage ? (
                readMode ? (
                  <div style={{ position: 'relative', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                    <img src={`file://${portraitImage}`} style={{ width: '100%', aspectRatio: '3/4', objectFit: 'cover', display: 'block' }} />
                  </div>
                ) : (
                  // Edit mode shows the whole portrait, with the box marking the
                  // hover card's picture; the buttons move below so nothing
                  // covers the box.
                  <>
                    <PreviewCropEditor path={portraitImage} value={previewCrop} onChange={v => { setPreviewCrop(v); setDirty(true) }} />
                    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                      <button onClick={() => pickImage(setPortraitImage)} style={{ ...imgBtnStyle, background: 'var(--bg-elevated)', flex: 1, justifyContent: 'center' }}><ImageIcon size={11} /> Change</button>
                      <button onClick={() => { setPortraitImage(null); setDirty(true) }} style={{ ...imgBtnStyle, background: 'var(--bg-elevated)', flex: 1, justifyContent: 'center', color: '#e05555', borderColor: 'rgba(224,85,85,0.4)' }}><X size={11} /> Remove</button>
                    </div>
                  </>
                )
              ) : !readMode ? (
                <>
                  <button onClick={() => pickImage(setPortraitImage)} style={{ width: '100%', aspectRatio: '3/4', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'var(--bg-elevated)', border: '1px dashed var(--border-light)', borderRadius: 'var(--radius-sm)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, transition: 'all 120ms ease' }}
                    className="hover-gold-border-strong">
                    <ImageIcon size={22} strokeWidth={1} /> Add portrait
                  </button>
                  {/* No portrait: hover cards use the banner, so frame that. */}
                  {coverImage && (
                    <div style={{ marginTop: 14 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Hover preview · banner</div>
                      <PreviewCropEditor path={coverImage} value={previewCrop} onChange={v => { setPreviewCrop(v); setDirty(true) }} />
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {currentTypeTracks.length > 0 && (
              <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                <div style={sidebarSectionLabel}>Details</div>
                {readMode ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {currentTypeTracks.map(([trackName]) => {
                      // Reading doesn't write, so a derived age is applied here
                      // for display rather than trusted from the stored track.
                      const val = trackName === 'Age' && ageFromDates !== null
                        ? String(ageFromDates.years) : tracks[trackName]
                      if (!val) return null
                      // Multi-value tracks (Allies/Rivals) render their entries
                      // joined; single-value tracks keep their status colour.
                      const vals = trackValues(val)
                      if (vals.length === 0) return null
                      const color = vals.length === 1 ? (TRACK_VALUE_COLORS[vals[0]] || '#8a8a8a') : '#8a8a8a'
                      return (
                        <div key={trackName} style={{ fontSize: 11, fontWeight: 600, color, padding: '3px 10px', borderRadius: 99, border: `1px solid ${color}44`, background: `${color}12` }}>
                          <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{formatTrackName(trackName)}: </span>{vals.join(', ')}
                        </div>
                      )
                    })}
                    {currentTypeTracks.every(([n]) => !tracks[n]) && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>— none set —</span>}
                  </div>
                ) : (
                  currentTypeTracks.map(([trackName, options]) => {
                    // Item Type and Rarity are owned by the Item Stats block — show them read-only here
                    // Without Rules & Combat there's no Item Stats block, so they edit like any track.
                    if (articleType === 'item' && rulesOn && (trackName === 'Type' || trackName === 'Rarity')) {
                      const val = tracks[trackName]
                      return (
                        <div key={articleType + trackName} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 84, flexShrink: 0 }}>{trackName}</span>
                          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <span style={{ fontSize: 12, color: val ? 'var(--text-secondary)' : 'var(--text-muted)' }}>{val || '—'}</span>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic' }}>set in Item Stats</span>
                            <span style={{ marginLeft: 'auto' }}>{renderVis(trackName)}</span>
                          </div>
                        </div>
                      )
                    }
                    // Tracks that pull their choices from live article titles get
                    // one group per source type, each labelled with where it came
                    // from — that's what tells you the list grows as you write.
                    // Everything else keeps its plain fixed enum.
                    const backedBy = ARTICLE_BACKED_TRACKS[trackName]
                    const articleGroups = backedBy?.map(type => ({
                      label: `${articleTypeLabel(type)} articles`,
                      color: ARTICLE_TYPE_COLORS[type],
                      // "Located within" can't point an article at itself.
                      options: (namesByType[type] ?? []).filter(n => trackName !== 'Within' || n !== title),
                    }))
                    // Once you've written an article for something, that article is
                    // the canonical entry — drop the stock duplicate so the bestiary
                    // wins as it grows past the built-in Species list.
                    const written = new Set(articleGroups?.flatMap(g => g.options.map(n => n.toLowerCase())))
                    const stockOptions = articleGroups ? options.filter(o => !written.has(o.toLowerCase())) : options
                    const optionGroups: TrackOptionGroup[] | undefined =
                      articleGroups ? [
                        // Species merges the standard list in ahead of your bestiary.
                        ...(stockOptions.length > 0 ? [{ label: `Standard ${formatTrackName(trackName).toLowerCase()}`, options: stockOptions }] : []),
                        ...articleGroups,
                      ]
                      // Static enum, but MULTI_TRACKS only render options they're handed.
                      : MULTI_TRACKS.has(trackName) ? [{ label: null, options }]
                      : undefined

                    // Keep the manual-tag / track-tag reconciliation in one place;
                    // both row kinds commit through it.
                    const commit = (v: string) => {
                      setTracks(prev => {
                        const updated = { ...prev, [trackName]: v }
                        // Leaving a personal quest hides Player_Character —
                        // drop the value so it can't linger unseen.
                        if (articleType === 'quest' && trackName === 'Type' && v !== 'Personal') {
                          delete updated.Player_Character
                        }
                        const oldTrackTags = getTrackTags(prev)
                        const newTrackTags = getTrackTags(updated)
                        setTags(prevTags => {
                          const manualTags = prevTags.filter(t => !oldTrackTags.includes(t))
                          return Array.from(new Set([...manualTags, ...newTrackTags]))
                        })
                        return updated
                      })
                      setDirty(true)
                    }

                    if (trackName === 'Age' && AGE_TRACK_TYPES.includes(articleType)) {
                      return (
                        <AgeTrackRow
                          key={articleType + trackName}
                          name={trackName}
                          value={tracks[trackName] || ''}
                          derived={ageFromDates}
                          sourceLabels={ageSourceLabels(articleType)}
                          onChange={commit}
                          visControl={renderVis(trackName)}
                        />
                      )
                    }
                    if (MULTI_TRACKS.has(trackName)) {
                      return (
                        <MultiTrackRow
                          key={articleType + trackName}
                          name={trackName}
                          value={tracks[trackName] || ''}
                          onChange={commit}
                          optionGroups={optionGroups}
                          visControl={renderVis(trackName)}
                        />
                      )
                    }
                    return (
                      <TrackRow
                        key={articleType + trackName}
                        trackKey={articleType + trackName}
                        name={trackName}
                        options={options}
                        value={tracks[trackName] || ''}
                        onChange={commit}
                        optionGroups={optionGroups}
                        visControl={renderVis(trackName)}
                      />
                    )
                  })
                )}
                {!readMode && trackSourceLabels.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 10, lineHeight: 1.5, color: 'var(--text-muted)' }}>
                    <Link size={11} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Fields grouped under a type heading (<em>“Location articles”</em> and the like) list
                      what you've already written ({trackSourceLabels.join(', ')}). Write more and they
                      appear here on their own.
                    </span>
                  </div>
                )}
              </div>
            )}

            {timelineOn && <TimelineDatesSection
              articleType={articleType}
              tracks={tracks}
              setTracks={setTracks}
              setDirty={setDirty}
              readMode={readMode}
              baseYear={currentCampaign?.timeline_base_year ?? 1507}
              renderVis={(key, isMs) => renderVis(key, isMs)}
            />}

            {currentCampaign && clocksOn && (
              <ClocksSection articleId={article.id} campaignId={currentCampaign.id} readMode={readMode} />
            )}

            {websOn && ['faction', 'religion'].includes(articleType) && (
              <MemberCountSection articleId={article.id} followerEstimate={tracks.Follower_Count} />
            )}

            {websOn && ['character', 'playerCharacter'].includes(articleType) && (
              <AffiliationsSection articleId={article.id} />
            )}

            {articleType === 'location' && (
              <GeographySection articleId={article.id} reloadKey={savedTick} />
            )}

            {websOn && <RelationWebsSection
              articleId={article.id}
              articleTitle={article.title}
              articleType={articleType}
              canCreate={!readMode}
              webs={relationWebs}
              loaded={relationWebsLoaded}
              onReload={reloadRelationWebs}
              onOpenWeb={openWeb}
            />}

            {websOn && <ArticleRelationsPanel
              articleId={article.id}
              onOpenWeb={openWeb}
            />}

            {(() => {
              const personalQuests = backlinks.filter(a => {
                if (a.article_type !== 'quest') return false
                try {
                  const t = JSON.parse(a.tracks || '{}')
                  return t.Player_Character === article.title
                } catch { return false }
              })
              // Creatures that name this article (a Habitat, a Faction, a [[link]])
              // get their own list: what lives here, or serves them.
              const creatureLinks = backlinks.filter(a => a.article_type === 'creature' && !personalQuests.includes(a))
              const otherLinks = backlinks.filter(a => !personalQuests.includes(a) && !creatureLinks.includes(a))

              const renderLink = (a: ArticleSummary) => {
                const t = ARTICLE_TYPES.find(x => x.value === a.article_type) || ARTICLE_TYPES[ARTICLE_TYPES.length - 1]
                return (
                  <button key={a.id} onClick={() => navigateToArticleByTitle(a.title)} onContextMenu={articleMenu(a)}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 'var(--radius-sm)', background: 'transparent', border: '1px solid var(--border-light)', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', textAlign: 'left', transition: 'all 120ms ease', '--hover-accent': t.color } as React.CSSProperties}
                    className="hover-accent-border">
                    <t.icon size={11} color={t.color} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.title}</span>
                  </button>
                )
              }

              return (
                <>
                  {personalQuests.length > 0 && (
                    <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                      <div style={{ ...sidebarSectionLabel, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <ScrollText size={11} /> Personal quests
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {personalQuests.map(renderLink)}
                      </div>
                    </div>
                  )}

                  {creatureLinks.length > 0 && (
                    <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                      <div style={{ ...sidebarSectionLabel, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <PawPrint size={11} /> Creatures
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {creatureLinks.map(renderLink)}
                      </div>
                    </div>
                  )}

                  {otherLinks.length > 0 && (
                    <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                      <div style={{ ...sidebarSectionLabel, display: 'flex', alignItems: 'center', gap: 5 }}><Link size={11} /> Linked from</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {otherLinks.map(renderLink)}
                      </div>
                    </div>
                  )}
                </>
              )
            })()}

            {(tags.length > 0 || memberWebs.length > 0 || !readMode) && (
              <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                <div style={sidebarSectionLabel}>Tags</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {memberWebs.map(w => (
                    <span key={`web-${w.id}`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 99, fontSize: 11, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                      #{w.name}
                    </span>
                  ))}
                  {tags.map(tag => (
                    <span key={tag} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 99, fontSize: 11, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                      #{tag}
                      {!readMode && <button onClick={() => removeTag(tag)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', color: 'var(--text-muted)' }}><X size={10} /></button>}
                    </span>
                  ))}
                  {!readMode && (
                    <input value={tagInput} onChange={e => setTagInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag() } }}
                      placeholder="Add tag…"
                      style={{ background: 'transparent', border: 'none', outline: 'none', fontSize: 11, color: 'var(--text-secondary)', width: 80 }} />
                  )}
                </div>
              </div>
            )}

            <div style={{ padding: 16, fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span>Created {formatDate(article.created_at)}</span>
              <span>Updated {formatDate(article.updated_at)}</span>
              {/* The SRD's licence asks for this credit wherever its text is used. */}
              {isSrd && (
                <span style={{ display: 'flex', gap: 5, marginTop: 6, lineHeight: 1.45 }}>
                  <Library size={11} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>From the System Reference Document 5.1 by Wizards of the Coast LLC, licensed under CC-BY-4.0.</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
