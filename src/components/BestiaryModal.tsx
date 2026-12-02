// path: src/components/BestiaryModal.tsx
// The bestiary picker (src/data/monsters.ts): the edition's monsters as the wiki
// creature articles they'd become — one per creature, its ages, forms or ranks
// as variants — with a stat block preview, and a button that adds one to the
// wiki. Wiki only: encounters pick the article up like any creature article.
// A title the wiki already has shows "In wiki": Open, or append the variants it
// lacks. Nothing else about an existing article changes, so the starter
// creatures stay as they are unless the DM adds to them.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Plus, Search } from 'lucide-react'
import Modal from './Modal'
import StatBlockView from './StatBlockView'
import { useStore } from '../store/store'
import { forEachPane } from '../store/paneRegistry'
import { CR_OPTIONS } from '../utils/encounterBudget'
import { ARTICLE_TYPES } from './wiki/wikiConstants'
import { toolbarPillStyle } from './wiki/WikiToolbar'
import {
  bestiaryFor, loadBestiary, groupBestiary, crRank, crRange, crLabel, typeLine, creatureType,
  fullStatBlock, toVariants, creatureContent, creatureTracksAndTags, portraitFor,
  type BestiaryData, type BestiaryCreature, type BestiaryMonster,
} from '../data/monsters'

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']

// What the wiki already holds under a creature's title.
type Existing =
  | { kind: 'none' }
  | { kind: 'other'; id: number; type: string }          // another kind of article has the title
  | { kind: 'loading'; id: number }
  | { kind: 'legacy'; id: number }                        // a creature with one plain stat block
  | { kind: 'creature'; id: number; variants: unknown[]; missing: BestiaryMonster[] }

const norm = (s: string) => s.trim().toLowerCase()

// A creature article's variant records, [] when it has no stat block yet, null
// for a legacy single stat block (variants can't be added to one).
function variantRecords(statblock: string): unknown[] | null {
  const raw = (statblock ?? '').trim()
  if (raw === '' || raw === '{}' || raw === '[]') return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object' && 'name' in parsed[0]) return parsed
  } catch { /* not JSON: treat as legacy */ }
  return null
}

const sizeSpan = (c: BestiaryCreature) => {
  const sizes = SIZES.filter(s => c.variants.some(v => v.size === s))
  return sizes.length > 1 ? `${sizes[0]}–${sizes[sizes.length - 1]}` : sizes[0] ?? c.variants[0].size
}

const selectStyle = { height: 30, paddingTop: 0, paddingBottom: 0, fontSize: 12, width: 'auto' } as const

export default function BestiaryModal({ onClose, initialSearch = '' }: { onClose: () => void; initialSearch?: string }) {
  const campaign = useStore(s => s.currentCampaign)
  const allArticles = useStore(s => s.allArticles)
  const loadAllArticles = useStore(s => s.loadAllArticles)
  const openArticle = useStore(s => s.openArticle)
  const updateArticle = useStore(s => s.updateArticle)
  const choice = bestiaryFor(campaign?.system)

  const [data, setData] = useState<BestiaryData | null>(null)
  const [loadError, setLoadError] = useState(false)
  useEffect(() => {
    if (!choice) return
    let live = true
    loadBestiary(choice.edition).then(d => { if (live) setData(d) }, () => { if (live) setLoadError(true) })
    return () => { live = false }
  }, [choice?.edition])

  // Escape closes. Registered once, reading onClose through a ref: the search
  // palette's own Escape listener updates the store, the parent re-renders
  // with a fresh onClose mid-keypress, and a listener re-registered then is
  // skipped for that keypress — so Escape never reached this one.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const creatures = useMemo(() => (data ? groupBestiary(data.monsters) : []), [data])
  const types = useMemo(() => [...new Set(creatures.map(c => creatureType(c.variants[0])))].sort(), [creatures])

  const [search, setSearch] = useState(initialSearch)
  const [typeFilter, setTypeFilter] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const [crMin, setCrMin] = useState(0)
  const [crMax, setCrMax] = useState(CR_OPTIONS.length - 1)

  const shown = useMemo(() => {
    const q = norm(search)
    return creatures.filter(c => {
      if (q && !norm(c.title).includes(q) && !c.variants.some(v => norm(v.name).includes(q))) return false
      if (typeFilter && !c.variants.some(v => creatureType(v) === typeFilter)) return false
      if (sizeFilter && !c.variants.some(v => v.size === sizeFilter)) return false
      if (!c.variants.some(v => { const r = crRank(v.cr); return r >= crMin && r <= crMax })) return false
      return true
    })
  }, [creatures, search, typeFilter, sizeFilter, crMin, crMax])

  // Titles are unique per campaign, so a title match is the article.
  const byTitle = useMemo(() => new Map(allArticles.map(a => [norm(a.title), a])), [allArticles])

  const [selectedTitle, setSelectedTitle] = useState<string | null>(null)
  const selected = useMemo(
    () => shown.find(c => c.title === selectedTitle) ?? shown[0] ?? null,
    [shown, selectedTitle])
  const [variantIdx, setVariantIdx] = useState(0)
  useEffect(() => { setVariantIdx(0) }, [selected?.title])
  const monster = selected ? selected.variants[Math.min(variantIdx, selected.variants.length - 1)] : null

  // The selected creature's article, when the wiki has one, read in full to see
  // which variants it lacks (again whenever it changes).
  const summary = selected ? byTitle.get(norm(selected.title)) : undefined
  const [fetched, setFetched] = useState<{ id: number; variants: unknown[] | null } | null>(null)
  useEffect(() => {
    if (!summary || summary.article_type !== 'creature') return
    let live = true
    window.api.getArticle(summary.id).then(article => {
      if (live && article) setFetched({ id: article.id, variants: variantRecords(article.statblock) })
    })
    return () => { live = false }
  }, [summary?.id, summary?.article_type, summary?.updated_at])
  const existing = useMemo<Existing>(() => {
    if (!selected || !summary) return { kind: 'none' }
    if (summary.article_type !== 'creature') return { kind: 'other', id: summary.id, type: summary.article_type }
    if (!fetched || fetched.id !== summary.id) return { kind: 'loading', id: summary.id }
    if (!fetched.variants) return { kind: 'legacy', id: summary.id }
    const have = new Set(fetched.variants.map(v => norm(String((v as { name?: unknown }).name ?? ''))))
    return { kind: 'creature', id: summary.id, variants: fetched.variants, missing: selected.variants.filter(v => !have.has(norm(v.name))) }
  }, [selected, summary, fetched])

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { setError('') }, [selected?.title])

  const open = (id: number) => { onClose(); openArticle(id) }

  const addToWiki = async (c: BestiaryCreature) => {
    if (!campaign) return
    setBusy(true); setError('')
    try {
      const images = await window.api.listCreatureImages()
      const { tracks, tags } = creatureTracksAndTags(c)
      const article = await window.api.createArticle({
        campaign_id: campaign.id,
        title: c.title,
        article_type: 'creature',
        tags: JSON.stringify(tags),
        tracks: JSON.stringify(tracks),
        statblock: JSON.stringify(toVariants(c.variants)),
        content: creatureContent(c),
        portrait_image: portraitFor(c.title, images),
      })
      // Every open pane's wiki list, like the store's own createArticle.
      await loadAllArticles()
      forEachPane(p => p.loadArticles())
      open(article.id)
    } catch {
      setError(`Couldn’t add “${c.title}”. Is the title already taken?`)
      setBusy(false)
    }
  }

  const addMissing = async (id: number, variants: unknown[], missing: BestiaryMonster[]) => {
    setBusy(true); setError('')
    try {
      await updateArticle(id, { statblock: JSON.stringify([...variants, ...toVariants(missing, variants.length)]) })
      open(id)
    } catch {
      setError('Couldn’t add the variants.')
      setBusy(false)
    }
  }

  const typeLabel = (t: string) => ARTICLE_TYPES.find(x => x.value === t)?.label.toLowerCase() ?? t

  return (
    <Modal
      title={<span style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        Bestiary
        {choice && <span style={{ fontSize: 12, fontFamily: 'var(--font-body)', color: 'var(--text-secondary)', letterSpacing: 0, textTransform: 'none' }}>{choice.label}</span>}
      </span>}
      onClose={onClose}
      style={{ width: 1100, maxWidth: '95vw', height: '88vh', display: 'flex', flexDirection: 'column', padding: 22 }}
      titleStyle={{ marginBottom: 12 }}
    >
      {choice?.note && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>{choice.note}</div>
      )}

      {/* Search and filters */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={13} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-muted)', pointerEvents: 'none' }} />
          <input className="input" autoFocus placeholder="Search creatures and variants…" value={search}
            onChange={e => setSearch(e.target.value)} style={{ height: 30, fontSize: 12, paddingLeft: 28 }} />
        </div>
        <select className="input" style={selectStyle} value={typeFilter} onChange={e => setTypeFilter(e.target.value)} title="Creature type">
          <option value="">Any type</option>
          {types.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="input" style={selectStyle} value={sizeFilter} onChange={e => setSizeFilter(e.target.value)} title="Size">
          <option value="">Any size</option>
          {SIZES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-muted)' }}>
          CR
          <select className="input" style={selectStyle} value={crMin} title="Lowest CR"
            onChange={e => { const v = Number(e.target.value); setCrMin(v); if (v > crMax) setCrMax(v) }}>
            {CR_OPTIONS.map((cr, i) => <option key={cr} value={i}>{cr}</option>)}
          </select>
          to
          <select className="input" style={selectStyle} value={crMax} title="Highest CR"
            onChange={e => { const v = Number(e.target.value); setCrMax(v); if (v < crMin) setCrMin(v) }}>
            {CR_OPTIONS.map((cr, i) => <option key={cr} value={i}>{cr}</option>)}
          </select>
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 14 }}>
        {/* Articles-to-be */}
        <div style={{ flex: '0 0 360px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
          {!choice ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>This campaign’s game system has no bestiary.</div>
          ) : loadError ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--danger)' }}>Couldn’t load the bestiary.</div>
          ) : !data ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Loading the bestiary…</div>
          ) : shown.length === 0 ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>No creatures match.</div>
          ) : shown.map(c => {
            const active = c === selected
            const inWiki = byTitle.has(norm(c.title))
            return (
              <button key={c.title} onClick={() => setSelectedTitle(c.title)} className={active ? undefined : 'hover-bg'}
                style={{
                  display: 'block', width: '100%', textAlign: 'left', padding: '7px 12px', cursor: 'pointer',
                  border: 'none', borderBottom: '1px solid var(--border)',
                  background: active ? 'var(--gold-glow)' : 'transparent',
                }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 13, color: active ? 'var(--gold)' : 'var(--text-primary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.title}
                  </span>
                  {c.variants.length > 1 && (
                    <span style={{ fontSize: 10.5, color: active ? 'var(--text-secondary)' : 'var(--text-muted)', flexShrink: 0 }}>{c.variants.length} variants</span>
                  )}
                  {inWiki && (
                    <span style={{ marginLeft: 'auto', flexShrink: 0, fontSize: 10, padding: '0 7px', borderRadius: 99, border: '1px solid var(--border-gold)', color: 'var(--gold)' }}>
                      In wiki
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: active ? 'var(--text-secondary)' : 'var(--text-muted)', marginTop: 1 }}>
                  {crRange(c)} · {sizeSpan(c)} {c.variants[0].type}
                </div>
              </button>
            )
          })}
        </div>

        {/* Preview */}
        <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', paddingRight: 4 }}>
          {selected && monster && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: 'var(--gold)', letterSpacing: '0.03em' }}>
                  {selected.title}
                </div>
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                  {existing.kind === 'none' && (
                    <button className="btn btn-primary btn-sm" disabled={busy || !campaign} onClick={() => addToWiki(selected)}>
                      <Plus size={13} /> {busy ? 'Adding…' : 'Add to wiki'}
                    </button>
                  )}
                  {existing.kind !== 'none' && existing.kind !== 'other' && (
                    <button className="btn btn-sm" disabled={busy} onClick={() => open(existing.id)}>
                      <ExternalLink size={12} /> Open
                    </button>
                  )}
                  {existing.kind === 'creature' && existing.missing.length > 0 && (
                    <button className="btn btn-primary btn-sm" disabled={busy}
                      onClick={() => addMissing(existing.id, existing.variants, existing.missing)}
                      title={existing.missing.map(m => m.name).join(', ')}>
                      <Plus size={13} /> {busy ? 'Adding…' : `Add ${existing.missing.length} missing variant${existing.missing.length !== 1 ? 's' : ''}`}
                    </button>
                  )}
                </div>
              </div>

              {existing.kind !== 'none' && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
                  {existing.kind === 'other' && <>The wiki already has a {typeLabel(existing.type)} article called “{selected.title}”, so this creature can’t be added under that name.</>}
                  {existing.kind === 'loading' && <>In the wiki.</>}
                  {existing.kind === 'legacy' && <>In the wiki, with a single stat block. Variants can’t be added to it here.</>}
                  {existing.kind === 'creature' && (existing.missing.length === 0
                    ? <>{selected.variants.length === 1 ? 'Already in the wiki.' : `In the wiki with all ${selected.variants.length} variants.`}</>
                    : <>In the wiki. Missing: {existing.missing.map(m => m.name).join(', ')}.</>)}
                </div>
              )}
              {error && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>{error}</div>}

              {selected.variants.length > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
                  {selected.variants.map((v, i) => (
                    <button key={v.id} onClick={() => setVariantIdx(i)} style={toolbarPillStyle(v === monster)}>
                      {v.name} <span style={{ opacity: 0.7 }}>CR {v.cr}</span>
                    </button>
                  ))}
                </div>
              )}

              <div style={{ fontSize: 12.5, fontStyle: 'italic', color: 'var(--text-secondary)', marginBottom: 8 }}>
                {typeLine(monster)} · {crLabel(monster.cr)}
              </div>
              {monster.desc && (
                <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--text-secondary)', marginBottom: 10, whiteSpace: 'pre-line' }}>
                  {monster.desc}
                </div>
              )}
              <StatBlockView statblock={fullStatBlock(monster)} name={monster.name} articleType="creature" />
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
        <div style={{ fontSize: 10.5, lineHeight: 1.45, color: 'var(--text-muted)', flex: 1 }} title={data?.attribution}>
          Includes material from the System Reference Document 5.1 by Wizards of the Coast LLC,
          licensed under the Creative Commons Attribution 4.0 International License (CC-BY-4.0).
        </div>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}
