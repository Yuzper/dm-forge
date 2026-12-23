// path: src/components/wiki/BestiaryView.tsx
// The wiki's Bestiary: a third view beside the list and the graph. It lists
// every creature article — the ones you wrote and the SRD ones you've brought
// in — with its stat blocks, and below them the edition's SRD creatures you
// haven't added yet (src/data/monsters.ts), each a click from joining the wiki.
// It replaced a pop-up picker that only knew the SRD: the bestiary is the
// wiki's own creatures, with the SRD as somewhere to pull more from.
//
// Adding keeps you here, so several can be added in a row; Open goes to the
// article ("Back to Bestiary" returns). A title the wiki already has as a
// creature is that article: the SRD row merges into it, offering any variants
// it lacks. Nothing else about an existing article changes.
import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, LayoutGrid, Library, PawPrint, Plus, Search } from 'lucide-react'
import SectionHeader from '../SectionHeader'
import StatBlockView from '../StatBlockView'
import { useStorePick } from '../../store/store'
import { forEachPane } from '../../store/paneRegistry'
import { CR_OPTIONS } from '../../utils/encounterBudget'
import { parseCreatureVariants } from '../../utils/creatureVariants'
import { parseStatBlock, type CreatureArticle, type StatBlock } from '../../types'
import { ARTICLE_TYPES, trackValues } from './wikiConstants'
import { ViewSwitchButton, toolbarPillStyle } from './WikiToolbar'
import {
  bestiaryFor, loadBestiary, groupBestiary, crRank, crLabel, typeLine, creatureType, sizesOf,
  fullStatBlock, toVariants, creatureContent, creatureTracksAndTags, portraitFor,
  type BestiaryData, type BestiaryCreature, type BestiaryMonster,
} from '../../data/monsters'

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']
const CR_TOP = CR_OPTIONS.length - 1

const norm = (s: string) => s.trim().toLowerCase()

interface Variant { name: string; cr: string; statblock: StatBlock }

type Show = 'all' | 'wiki' | 'own' | 'srd'

interface WikiEntry {
  kind: 'wiki'
  key: string
  title: string
  article: CreatureArticle
  variants: Variant[]
  type: string
  size: string
  habitat: string[]
  faction: string[]
  /** The SRD creature of the same title, when there is one: its variants can be added. */
  srd: BestiaryCreature | null
}
interface SrdEntry { kind: 'srd'; key: string; title: string; creature: BestiaryCreature }
type Entry = WikiEntry | SrdEntry

// A creature article's variant records: [] when it has no stat block yet, null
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

function toWikiEntry(a: CreatureArticle, srd: BestiaryCreature | null): WikiEntry {
  let tracks: Record<string, string> = {}
  try { tracks = JSON.parse(a.tracks || '{}') } catch { /* no tracks */ }
  const records = variantRecords(a.statblock)
  const variants = records && records.length === 0 ? [] : parseCreatureVariants(a)
    .map(v => ({ name: v.name, cr: v.cr, statblock: parseStatBlock(v.statblockRaw) }))
  return {
    kind: 'wiki', key: `a${a.id}`, title: a.title, article: a, variants,
    type: tracks.Creature_Type ?? '', size: tracks.Size ?? '',
    habitat: trackValues(tracks.Habitat), faction: trackValues(tracks.Faction), srd,
  }
}

const crSpan = (crs: string[]): string => {
  const known = crs.filter(c => crRank(c) >= 0).sort((a, b) => crRank(a) - crRank(b))
  if (known.length === 0) return ''
  const first = known[0], last = known[known.length - 1]
  return first === last ? `CR ${first}` : `CR ${first}–${last}`
}

const sizeSpan = (c: BestiaryCreature) => {
  const sizes = SIZES.filter(s => c.variants.some(v => sizesOf(v).includes(s)))
  return sizes.length > 1 ? `${sizes[0]}–${sizes[sizes.length - 1]}` : sizes[0] ?? c.variants[0].size
}

const selectStyle = { height: 30, paddingTop: 0, paddingBottom: 0, fontSize: 12, width: 'auto' } as const
const badgeStyle = {
  display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, fontSize: 10, padding: '0 7px',
  borderRadius: 99, border: '1px solid var(--border-light)', color: 'var(--text-muted)',
} as const
const groupLabelStyle = {
  padding: '8px 12px 6px', fontSize: 10, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase',
  color: 'var(--text-muted)', background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)',
  position: 'sticky', top: 0, zIndex: 1,
} as const

export default function BestiaryView({ initialSearch = '', onSwitchToList, onNewCreature }: {
  initialSearch?: string
  onSwitchToList: () => void
  /** Open the New Article dialog set to Creature. */
  onNewCreature: () => void
}) {
  const {
    currentCampaign: campaign, allArticles, loadAllArticles, openArticle, updateArticle,
    navigateToArticleByTitle, setView, setCampaignSubView,
  } = useStorePick(
    'currentCampaign', 'allArticles', 'loadAllArticles', 'openArticle', 'updateArticle',
    'navigateToArticleByTitle', 'setView', 'setCampaignSubView',
  )
  const choice = bestiaryFor(campaign?.system)

  // The edition's SRD set, loaded on demand like the old picker.
  const [data, setData] = useState<BestiaryData | null>(null)
  const [loadError, setLoadError] = useState(false)
  useEffect(() => {
    if (!choice) return
    let live = true
    loadBestiary(choice.edition).then(d => { if (live) setData(d) }, () => { if (live) setLoadError(true) })
    return () => { live = false }
  }, [choice?.edition])
  const srdCreatures = useMemo(() => (data ? groupBestiary(data.monsters) : []), [data])
  const srdByTitle = useMemo(() => new Map(srdCreatures.map(c => [norm(c.title), c])), [srdCreatures])

  // The wiki's creature articles, again whenever one changes anywhere (the
  // summaries in allArticles carry updated_at; a rename or new one shows there).
  const creatureSig = useMemo(
    () => allArticles.filter(a => a.article_type === 'creature').map(a => `${a.id}:${a.updated_at}`).join(','),
    [allArticles])
  const [creatures, setCreatures] = useState<CreatureArticle[] | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  useEffect(() => {
    if (!campaign) return
    let live = true
    window.api.getCreatureArticles(campaign.id).then(rows => { if (live) setCreatures(rows) })
    return () => { live = false }
  }, [campaign?.id, creatureSig, reloadNonce])

  const wikiEntries = useMemo(
    () => (creatures ?? []).map(a => toWikiEntry(a, srdByTitle.get(norm(a.title)) ?? null)),
    [creatures, srdByTitle])
  const wikiTitles = useMemo(() => new Set(wikiEntries.map(e => norm(e.title))), [wikiEntries])
  const srdEntries = useMemo<SrdEntry[]>(
    () => srdCreatures.filter(c => !wikiTitles.has(norm(c.title)))
      .map(c => ({ kind: 'srd', key: `s${c.title}`, title: c.title, creature: c })),
    [srdCreatures, wikiTitles])
  // Titles are unique per campaign: a non-creature article can still hold one.
  const byTitle = useMemo(() => new Map(allArticles.map(a => [norm(a.title), a])), [allArticles])

  // ── Filters ──
  const [search, setSearch] = useState(initialSearch)
  const [show, setShow] = useState<Show>('all')
  const [typeFilter, setTypeFilter] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const [habitatFilter, setHabitatFilter] = useState('')
  const [crMin, setCrMin] = useState(0)
  const [crMax, setCrMax] = useState(CR_TOP)

  const types = useMemo(() => [...new Set([
    ...wikiEntries.map(e => e.type).filter(Boolean),
    ...srdCreatures.map(c => creatureType(c.variants[0])),
  ])].sort(), [wikiEntries, srdCreatures])
  // Habitats come from your creatures only — the terrains and your own places.
  const habitats = useMemo(() => [...new Set(wikiEntries.flatMap(e => e.habitat))].sort((a, b) => a.localeCompare(b)),
    [wikiEntries])

  const matches = (e: Entry): boolean => {
    const q = norm(search)
    const names = e.kind === 'wiki' ? e.variants.map(v => v.name) : e.creature.variants.map(v => v.name)
    if (q && !norm(e.title).includes(q) && !names.some(n => norm(n).includes(q))) return false
    if (typeFilter && (e.kind === 'wiki'
      ? norm(e.type) !== norm(typeFilter)
      : !e.creature.variants.some(v => creatureType(v) === typeFilter))) return false
    if (sizeFilter && (e.kind === 'wiki'
      ? e.size !== sizeFilter
      : !e.creature.variants.some(v => sizesOf(v).includes(sizeFilter)))) return false
    if (habitatFilter && (e.kind !== 'wiki' || !e.habitat.some(h => norm(h) === norm(habitatFilter)))) return false
    if (crMin > 0 || crMax < CR_TOP) {
      const crs = e.kind === 'wiki' ? e.variants.map(v => v.cr) : e.creature.variants.map(v => v.cr)
      if (!crs.some(c => { const r = crRank(c); return r >= crMin && r <= crMax })) return false
    }
    return true
  }
  const wikiShown = show === 'srd' ? [] : wikiEntries.filter(e => (show !== 'own' || e.article.source !== 'srd') && matches(e))
  const srdShown = show === 'wiki' || show === 'own' ? [] : srdEntries.filter(matches)

  // ── Selection ──
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const selected: Entry | null = wikiShown.find(e => e.key === selectedKey)
    ?? srdShown.find(e => e.key === selectedKey) ?? wikiShown[0] ?? srdShown[0] ?? null
  const [variantIdx, setVariantIdx] = useState(0)
  useEffect(() => { setVariantIdx(0) }, [selected?.key])

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { setError('') }, [selected?.key])

  const refreshLists = async () => {
    await loadAllArticles()
    forEachPane(p => p.loadArticles())
    setReloadNonce(n => n + 1)
  }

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
        source: 'srd',
      })
      setSelectedKey(`a${article.id}`)
      await refreshLists()
    } catch {
      setError(`Couldn’t add “${c.title}”. Is the title already taken?`)
    }
    setBusy(false)
  }

  const addMissing = async (e: WikiEntry, records: unknown[], missing: BestiaryMonster[]) => {
    setBusy(true); setError('')
    try {
      await updateArticle(e.article.id, { statblock: JSON.stringify([...records, ...toVariants(missing, records.length)]) })
      await refreshLists()
    } catch {
      setError('Couldn’t add the variants.')
    }
    setBusy(false)
  }

  const typeLabel = (t: string) => ARTICLE_TYPES.find(x => x.value === t)?.label.toLowerCase() ?? t
  const srdLabel = choice?.label ?? 'SRD'
  const loadingSrd = !!choice && !data && !loadError

  // ── Rows ──
  const renderRow = (e: Entry) => {
    const active = e === selected
    const muted = e.kind === 'srd'
    const sub = e.kind === 'wiki'
      ? [crSpan(e.variants.map(v => v.cr)), [e.size, e.type.toLowerCase()].filter(Boolean).join(' '), e.habitat.join(', ')].filter(Boolean).join(' · ')
      : `${crSpan(e.creature.variants.map(v => v.cr))} · ${sizeSpan(e.creature)} ${e.creature.variants[0].type}`
    const variantCount = e.kind === 'wiki' ? e.variants.length : e.creature.variants.length
    return (
      <button key={e.key} onClick={() => setSelectedKey(e.key)} className={active ? undefined : 'hover-bg'}
        onDoubleClick={() => { if (e.kind === 'wiki') openArticle(e.article.id) }}
        style={{
          display: 'block', width: '100%', textAlign: 'left', padding: '7px 12px', cursor: 'pointer',
          border: 'none', borderBottom: '1px solid var(--border)',
          background: active ? 'var(--gold-glow)' : 'transparent',
        }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            color: active ? 'var(--gold)' : muted ? 'var(--text-secondary)' : 'var(--text-primary)',
          }}>
            {e.title}
          </span>
          {variantCount > 1 && (
            <span style={{ fontSize: 10.5, color: active ? 'var(--text-secondary)' : 'var(--text-muted)', flexShrink: 0 }}>{variantCount} variants</span>
          )}
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
            {e.kind === 'wiki' && e.article.source === 'srd' && <span style={badgeStyle} title="Brought in from the SRD"><Library size={9} /> SRD</span>}
            {e.kind === 'wiki' && !!e.article.minor && <span style={badgeStyle}>Minor</span>}
            {e.kind === 'srd' && <span style={{ ...badgeStyle, borderStyle: 'dashed' }} title="Not in your wiki yet"><Plus size={9} /> Add</span>}
          </span>
        </div>
        {sub && (
          <div style={{ fontSize: 11, color: active ? 'var(--text-secondary)' : 'var(--text-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sub}
          </div>
        )}
      </button>
    )
  }

  // ── Preview ──
  const chips = (label: string, values: string[]) => values.length > 0 && (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5, fontSize: 12 }}>
      <span style={{ color: 'var(--text-muted)', minWidth: 58 }}>{label}</span>
      {values.map(v => {
        const article = byTitle.get(norm(v))
        return article ? (
          <button key={v} onClick={() => navigateToArticleByTitle(article.title)} className="hover-gold-border"
            title={`Open ${article.title}`}
            style={{ padding: '1px 9px', borderRadius: 99, border: '1px solid var(--border-gold)', background: 'transparent', color: 'var(--gold)', fontSize: 11.5, cursor: 'pointer' }}>
            {v}
          </button>
        ) : (
          <span key={v} style={{ padding: '1px 9px', borderRadius: 99, border: '1px solid var(--border-light)', color: 'var(--text-secondary)', fontSize: 11.5 }}>{v}</span>
        )
      })}
    </div>
  )

  const renderWikiPreview = (e: WikiEntry) => {
    const records = variantRecords(e.article.statblock)
    const have = new Set((records ?? []).map(v => norm(String((v as { name?: unknown }).name ?? ''))))
    const missing = e.srd && records ? e.srd.variants.filter(v => !have.has(norm(v.name))) : []
    const variant = e.variants[Math.min(variantIdx, e.variants.length - 1)]
    const woven = e.habitat.some(h => byTitle.has(norm(h))) || e.faction.length > 0
    return (
      <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
          {e.article.portrait_image && (
            <img src={`file://${e.article.portrait_image}`} alt=""
              style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border-gold)', flexShrink: 0 }} />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: 'var(--gold)', letterSpacing: '0.03em' }}>{e.title}</div>
            <div style={{ fontSize: 12.5, fontStyle: 'italic', color: 'var(--text-secondary)' }}>
              {[[e.size, e.type.toLowerCase()].filter(Boolean).join(' ') || 'Creature', crSpan(e.variants.map(v => v.cr))].filter(Boolean).join(' · ')}
              {e.article.source === 'srd' ? ' · from the SRD' : ' · yours'}
            </div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            {missing.length > 0 && (
              <button className="btn btn-sm" disabled={busy} onClick={() => addMissing(e, records!, missing)}
                title={missing.map(m => m.name).join(', ')}>
                <Plus size={13} /> {busy ? 'Adding…' : `Add ${missing.length} SRD variant${missing.length !== 1 ? 's' : ''}`}
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => openArticle(e.article.id)}>
              <ExternalLink size={12} /> Open article
            </button>
          </div>
        </div>
        {error && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>{error}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '10px 0 12px' }}>
          {chips('Habitat', e.habitat)}
          {chips('Faction', e.faction)}
          {!woven && (
            <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-muted)' }}>
              Not tied into your setting yet. In the article’s Details, add your own places to its Habitat and
              who it serves to its Faction: it then shows on those articles, and in the graph.
            </div>
          )}
        </div>

        {e.variants.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
            {e.variants.map((v, i) => (
              <button key={`${v.name}-${i}`} onClick={() => setVariantIdx(i)} style={toolbarPillStyle(v === variant)}>
                {v.name} {v.cr && <span style={{ opacity: 0.7 }}>CR {v.cr}</span>}
              </button>
            ))}
          </div>
        )}
        {variant ? (
          <StatBlockView statblock={variant.statblock} name={variant.name} articleType="creature" />
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No stat block yet. Open the article to add one.</div>
        )}
      </>
    )
  }

  const renderSrdPreview = (e: SrdEntry) => {
    const c = e.creature
    const monster = c.variants[Math.min(variantIdx, c.variants.length - 1)]
    const taken = byTitle.get(norm(c.title))
    return (
      <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: 'var(--gold)', letterSpacing: '0.03em' }}>{c.title}</div>
          <span style={badgeStyle}><Library size={9} /> {srdLabel}</span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            {!taken && (
              <button className="btn btn-primary btn-sm" disabled={busy || !campaign} onClick={() => addToWiki(c)}>
                <Plus size={13} /> {busy ? 'Adding…' : 'Add to wiki'}
              </button>
            )}
          </div>
        </div>
        {taken && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            The wiki already has a {typeLabel(taken.article_type)} article called “{c.title}”, so this creature can’t be added under that name.
          </div>
        )}
        {error && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>{error}</div>}

        {c.variants.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
            {c.variants.map((v, i) => (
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
    )
  }

  const wikiCount = wikiEntries.length
  const filtered = !!search.trim() || !!typeFilter || !!sizeFilter || !!habitatFilter || crMin > 0 || crMax < CR_TOP || show !== 'all'

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{ marginBottom: 14 }}>
          <SectionHeader
            icon={PawPrint}
            title="Bestiary"
            onBack={() => { setView('campaign'); setCampaignSubView('hub') }}
            meta={<>
              {wikiCount} creature{wikiCount !== 1 ? 's' : ''} in your wiki
              {choice && data && ` · ${srdEntries.length} more in the ${srdLabel}`}
            </>}
            actions={<>
              <ViewSwitchButton icon={LayoutGrid} label="List view" onClick={onSwitchToList} title="Back to the article cards" />
              <button className="btn btn-primary" onClick={onNewCreature}><Plus size={15} /> New Creature</button>
            </>}
          />
        </div>

        {/* Search and filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '0 1 260px' }}>
            <Search size={13} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input className="input" autoFocus={!!initialSearch} placeholder="Search creatures and variants…" value={search}
              onChange={e => setSearch(e.target.value)} style={{ height: 30, fontSize: 12, paddingLeft: 28 }} />
          </div>
          <select className="input" style={selectStyle} value={show} onChange={e => setShow(e.target.value as Show)} title="Which creatures">
            <option value="all">All creatures</option>
            <option value="wiki">In your wiki</option>
            <option value="own">Only the ones you wrote</option>
            {choice && <option value="srd">SRD, not added yet</option>}
          </select>
          <select className="input" style={selectStyle} value={typeFilter} onChange={e => setTypeFilter(e.target.value)} title="Creature type">
            <option value="">Any type</option>
            {types.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="input" style={selectStyle} value={sizeFilter} onChange={e => setSizeFilter(e.target.value)} title="Size">
            <option value="">Any size</option>
            {SIZES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          {habitats.length > 0 && (
            <select className="input" style={selectStyle} value={habitatFilter} onChange={e => setHabitatFilter(e.target.value)}
              title="Habitat — your creatures’ terrains and places">
              <option value="">Any habitat</option>
              {habitats.map(h => <option key={h} value={h}>{h}</option>)}
            </select>
          )}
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
          {filtered && (
            <button className="btn btn-ghost btn-sm" onClick={() => {
              setSearch(''); setShow('all'); setTypeFilter(''); setSizeFilter(''); setHabitatFilter(''); setCrMin(0); setCrMax(CR_TOP)
            }}>Clear filters</button>
          )}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 18, padding: '16px 32px 12px' }}>
        {/* Creatures: the wiki's, then the SRD's not yet added */}
        <div style={{ flex: '0 0 360px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
          {creatures === null ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Loading creatures…</div>
          ) : (
            <>
              {show !== 'srd' && (
                <>
                  <div style={groupLabelStyle}>In your wiki · {wikiShown.length}</div>
                  {wikiShown.length > 0 ? wikiShown.map(renderRow) : (
                    <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)' }}>
                      {wikiCount === 0 ? 'No creatures yet. Add one from the SRD below, or write your own.' : 'None match.'}
                    </div>
                  )}
                </>
              )}
              {choice && show !== 'wiki' && show !== 'own' && (
                <>
                  <div style={groupLabelStyle}>{srdLabel}, not added yet{data ? ` · ${srdShown.length}` : ''}</div>
                  {loadError ? (
                    <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--danger)' }}>Couldn’t load the bestiary.</div>
                  ) : loadingSrd ? (
                    <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)' }}>Loading the SRD…</div>
                  ) : srdShown.length > 0 ? srdShown.map(renderRow) : (
                    <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)' }}>None match.</div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Preview */}
        <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', paddingRight: 4 }}>
          {selected ? (selected.kind === 'wiki' ? renderWikiPreview(selected) : renderSrdPreview(selected)) : creatures !== null && (
            <div style={{ fontSize: 13, color: 'var(--text-muted)', paddingTop: 8 }}>
              {filtered ? 'No creatures match these filters.' : 'No creatures yet.'}
            </div>
          )}
        </div>
      </div>

      {choice && data && (
        <div style={{ padding: '0 32px 12px', fontSize: 10.5, lineHeight: 1.45, color: 'var(--text-muted)', flexShrink: 0 }} title={data.attribution}>
          The SRD creatures include material from the {data.sources.SRD} by Wizards of the Coast LLC,
          licensed under the Creative Commons Attribution 4.0 International License (CC-BY-4.0).
        </div>
      )}
    </div>
  )
}
