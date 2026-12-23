// path: src/components/rules/GameRulesPage.tsx
// Game Rules: what this campaign plays by, as a tab of Campaign settings
// (CampaignSettingsPage owns the header). The DM's previous rulings live on
// their own page (RulingsPage). Its D&D version picks the spell list
// (src/data/spells/dnd2014.json or dnd2024.json); here the DM switches books on
// and off, takes single subclasses and spells out, and adds Home Brew. Spell links, stat
// blocks, the players' builder and the player site all use the result
// (shared/rules/campaignSpells.ts).
import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, AlertTriangle, Pencil, Trash2, X, Lock } from 'lucide-react'
import Card from '../SectionCard'
import Modal from '../Modal'
import { InfoHint } from '../InfoHint'
import { highlightSpellText } from '../SpellCard'
import { useStore } from '../../store/store'
import { useGameRules } from '../../store/gameRules'
import { useSpells } from '../../hooks/useSpells'
import { rulesFromInfo } from './useRules'
import { loadRuleset } from '../../../rulesets'
import { countsText } from './rulesShared'
import { SPELL_DATASETS, type CampaignSpell } from '../../data/spells'
import { CORE_BOOKS, CUSTOM_BOOK, campaignPacks, homebrewCounts, spellEdition, switchableBooks, type SpellEdition } from '../../../shared/rules/campaignSpells'
import HomebrewCard from './homebrew/HomebrewCard'
import SubclassesCard from './SubclassesCard'
import { sourceIds, type Rules } from '../../../shared/rules/engine'
import type { PackDef, SpellDef } from '../../../shared/rules/types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'
const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation']
const CASTERS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard']
const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
const levelText = (n: number, edition: SpellEdition) => (n === 0 ? 'Cantrip' : edition === '2024' ? `Level ${n}` : `${ordinal(n)} level`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const local = (id: string) => id.slice(id.indexOf(':') + 1)
// Its other names, less one its own name already shows ("Booming Blade (SCAG)").
const otherNames = (s: SpellDef) => (s.aliases ?? []).filter(a => !s.name.startsWith(a))

// Books whose name doesn't say what switching them on does: an (i) on their row.
const BOOK_INFO: Record<string, string> = {
  'TCE-OPT': [
    'Extra features for the classes players already have. The book leaves them up to the DM.',
    '',
    '• Most are small extras, gained automatically at set levels: new uses for Channel Divinity, ki or Wild Shape, an extra skill, or swapping an earlier pick.',
    '• A few replace an older feature, mostly for rangers. The builder asks the player to take the new one or keep the old.',
    '',
    'Every class except the Artificer gets something. Tasha’s invocations, fighting styles and spells come with the main book instead.',
  ].join('\n'),
}

type StatusFilter = 'on' | 'removed' | 'book-off' | 'all'

// Counts per book across everything the campaign's packs hold.
function bookContents(packs: PackDef[]): Map<string, { counts: Record<string, number>; ids: string[] }> {
  const out = new Map<string, { counts: Record<string, number>; ids: string[] }>()
  const kinds: [keyof PackDef, string][] = [['classes', 'classes'], ['subclasses', 'subclasses'], ['species', 'species'], ['backgrounds', 'backgrounds'], ['feats', 'feats'], ['spells', 'spells'], ['options', 'options'], ['optionalFeatures', 'optionalFeatures']]
  type Entry = { id: string; source?: string | string[] }
  // `options` is feature id -> list (a book's invocations); the rest are lists.
  const entries = (p: PackDef, key: keyof PackDef): Entry[] =>
    key === 'options' ? Object.values(p.options ?? {}).flatMap(l => (Array.isArray(l) ? l : [])) : (p[key] as Entry[] | undefined) ?? []
  for (const p of packs) {
    // Spells a book adds to class lists count one per spell.
    for (const e of Array.isArray(p.classSpells) ? p.classSpells : []) for (const b of sourceIds(e?.source)) {
      const c = out.get(b) ?? { counts: {}, ids: [] }
      c.counts.classSpells = (c.counts.classSpells ?? 0) + (Array.isArray(e.spells) ? e.spells.length : 0)
      out.set(b, c)
    }
  }
  for (const p of packs) for (const [key, kind] of kinds) {
    for (const x of entries(p, key)) {
      for (const b of sourceIds(x.source)) {
        const e = out.get(b) ?? { counts: {}, ids: [] }
        if (e.ids.includes(x.id)) continue // one option on several lists counts once
        e.counts[kind] = (e.counts[kind] ?? 0) + 1
        e.ids.push(x.id)
        out.set(b, e)
      }
    }
  }
  return out
}

export default function GameRulesPage() {
  const campaign = useStore(s => s.currentCampaign)
  const info = useGameRules(s => (s.campaignId === campaign?.id ? s.info : null))
  const error = useGameRules(s => s.error)
  const { load, setBooks, setRemoved, deleteCustom } = useGameRules(s => s)
  const spells = useSpells()
  const [base, setBase] = useState<Parameters<typeof rulesFromInfo>[0] | null>(null)
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState<number | 'all'>('all')
  const [cls, setCls] = useState('all')
  const [book, setBook] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('on')
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<Partial<SpellDef> | null>(null)

  useEffect(() => { if (campaign) load(campaign.id, true) }, [campaign?.id, load])
  const ruleset = info?.ruleset
  useEffect(() => {
    let gone = false
    loadRuleset(ruleset).then(b => { if (!gone) setBase(b) })
    return () => { gone = true }
  }, [ruleset])

  const edition = spellEdition(campaign?.system)
  const packs = useMemo(() => (info ? campaignPacks(SPELL_DATASETS[edition], info.state, info.packs) : []), [info, edition])
  const rules: Rules | null = useMemo(() => (base && info ? rulesFromInfo(base, info) : null), [base, info])
  const contents = useMemo(() => bookContents(packs), [packs])
  const books = useMemo(() => switchableBooks(packs), [packs])
  // The SRD's spells come in a pack; its classes and the rest are the ruleset.
  const srdCounts = useMemo(() => {
    const out: Record<string, number> = { ...contents.get('SRD')?.counts }
    if (base) for (const k of ['classes', 'subclasses', 'species', 'backgrounds', 'feats'] as const) if (base[k].length) out[k] = (out[k] ?? 0) + base[k].length
    return out
  }, [contents, base])

  if (!campaign) return null
  const state = info?.state
  const booksOn = state?.booksOn ?? null
  const isOn = (id: string) => booksOn == null || booksOn.includes(id)
  const toggleBook = (id: string, on: boolean) => {
    const now = booksOn ?? books.map(b => b.id)
    setBooks(on ? [...new Set([...now, id])] : now.filter(x => x !== id))
  }
  const core = new Set(CORE_BOOKS[edition])
  const bookName = (id: string) => (id === 'SRD' ? 'SRD' : id === CUSTOM_BOOK.id ? 'Home Brew' : id)
  const bookTitle = (id: string) => (id === CUSTOM_BOOK.id ? CUSTOM_BOOK.name : SPELL_DATASETS[edition].sources?.[id] ?? packs.find(p => p.sources?.[id])?.sources?.[id] ?? id)
  const className = (id: string) => rules?.classes.get(id)?.name ?? cap(local(id))

  // ── Spells, filtered ──
  const q = search.trim().toLowerCase()
  const counts = { on: 0, removed: 0, 'book-off': 0 } as Record<string, number>
  for (const e of spells.entries) counts[e.status]++
  const custom = state?.customSpells.length ?? 0
  const classIds = [...new Set(spells.entries.flatMap(e => e.def.classes))].sort((a, b) => className(a).localeCompare(className(b)))
  const shown = spells.entries.filter(e =>
    (status === 'all' || e.status === status) &&
    (level === 'all' || e.def.level === level) &&
    (cls === 'all' || e.def.classes.includes(cls)) &&
    (book === 'all' || sourceIds(e.def.source).includes(book)) &&
    (!q || e.def.name.toLowerCase().includes(q) || (e.def.aliases ?? []).some(a => a.toLowerCase().includes(q))))
  const sel = selected ? spells.entries.find(e => e.def.id === selected) ?? null : null

  // Home Brew problems show on its own card; anything wrong in the books' content on theirs.
  const isHomebrewProblem = (p: string) => p.startsWith('Home Brew: ')
  const bookProblems = (rules?.packProblems ?? []).filter(p => !isHomebrewProblem(p))
  const homebrewProblems = (rules?.packProblems ?? []).filter(isHomebrewProblem).map(p => p.slice('Home Brew: '.length))
  const brewCounts = homebrewCounts(state)

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'auto', padding: '20px 32px' }}>
          <div style={{ maxWidth: 980, margin: '0 auto' }}>

            <div style={{ fontSize: 12, color: MUTED, marginBottom: 14, lineHeight: 1.5 }}>
              What this campaign plays by: {campaign.system || 'D&D 5e 2014'}, {counts.on} spells in play. Spell links, stat blocks, the players' character builder and the player site all use these rules.
              {error && <div style={{ color: DANGER, marginTop: 6 }}><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {error}</div>}
            </div>

            {/* ── Books ── */}
            <Card title="Books" right={<span style={{ fontSize: 11, color: MUTED }}>{books.filter(b => isOn(b.id)).length} of {books.length} on</span>}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <BookRow name={SPELL_DATASETS[edition].sources?.SRD ?? 'SRD'} locked note="always on"
                  counts={srdCounts} on onToggle={() => {}} />
                {books.map(b => (
                  <BookRow key={b.id} name={b.name} counts={contents.get(b.id)?.counts} on={isOn(b.id)} info={BOOK_INFO[b.id]}
                    note={core.has(b.id) ? 'core' : undefined}
                    onToggle={on => toggleBook(b.id, on)} />
                ))}
                {Object.keys(brewCounts).length > 0 && <BookRow name={CUSTOM_BOOK.name} locked note="always on" counts={brewCounts} on onToggle={() => {}} />}
              </div>
              {info?.bookError && (
                <div style={{ marginTop: 8, fontSize: 12, color: DANGER, lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                  <AlertTriangle size={12} style={{ verticalAlign: -2 }} /> These books’ subclasses, species, backgrounds and feats couldn’t be read, so they’re missing here and for your players. {info.bookError}
                </div>
              )}
              {bookProblems.length > 0 && (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 11, color: DANGER, maxHeight: 140, overflowY: 'auto' }}>
                  {bookProblems.slice(0, 40).map((p, i) => <li key={i}><AlertTriangle size={10} style={{ verticalAlign: -1 }} /> {p}</li>)}
                  {bookProblems.length > 40 && <li>…and {bookProblems.length - 40} more</li>}
                </ul>
              )}
            </Card>

            {/* ── Home Brew classes, subclasses, species, backgrounds, feats ── */}
            {info && rules && (
              <HomebrewCard rules={rules} homebrew={state?.homebrew} builds={info.builds} problems={homebrewProblems} />
            )}

            {info && rules && (
              <SubclassesCard rules={rules} removed={state?.removedSubclasses ?? []} builds={info.builds} />
            )}

            {/* ── Spells ── */}
            <Card title="Spells" right={<>
              <span style={{ fontSize: 11, color: MUTED }}>
                {counts.on} in play · {counts['book-off']} in books that are off · {counts.removed} taken out{custom ? ` · ${custom} home brew` : ''}
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ level: 1, school: 'Evocation', classes: [] })}>
                <Plus size={12} /> Home Brew spell
              </button>
            </>}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 180 }}>
                  <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: MUTED }} />
                  <input className="input" placeholder="Search spells…" value={search} onChange={e => setSearch(e.target.value)}
                    style={{ height: 30, fontSize: 12, paddingLeft: 28 }} />
                </div>
                <select className="input" value={String(level)} onChange={e => setLevel(e.target.value === 'all' ? 'all' : Number(e.target.value))} style={{ height: 30, fontSize: 12, width: 'auto' }}>
                  <option value="all">Any level</option>
                  {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{levelText(i, edition)}</option>)}
                </select>
                <select className="input" value={cls} onChange={e => setCls(e.target.value)} style={{ height: 30, fontSize: 12, width: 'auto' }}>
                  <option value="all">Any class</option>
                  {classIds.map(c => <option key={c} value={c}>{className(c)}</option>)}
                </select>
                <select className="input" value={book} onChange={e => setBook(e.target.value)} style={{ height: 30, fontSize: 12, width: 'auto' }}>
                  <option value="all">Any book</option>
                  <option value="SRD">SRD</option>
                  {books.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                  {custom > 0 && <option value={CUSTOM_BOOK.id}>Home Brew</option>}
                </select>
                <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                  {([['on', 'In play'], ['removed', 'Taken out'], ['book-off', 'Books off'], ['all', 'All']] as [StatusFilter, string][]).map(([k, label]) => (
                    <button key={k} onClick={() => setStatus(k)} className={status === k ? '' : 'hover-bg'}
                      style={{ height: 28, padding: '0 10px', fontSize: 11.5, border: 'none', cursor: 'pointer',
                        background: status === k ? 'color-mix(in srgb, var(--gold) 16%, transparent)' : 'transparent',
                        color: status === k ? 'var(--gold)' : 'var(--text-secondary)' }}>{label}</button>
                  ))}
                </div>
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                <div style={{ display: 'grid', gridTemplateColumns: GRID, gap: 8, padding: '6px 10px', fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED, background: 'var(--bg-elevated)' }}>
                  <span title="In play in this campaign">Use</span><span>Spell</span><span>Level</span><span>School</span><span>Classes</span><span>Book</span>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  {shown.length === 0 && <div style={{ padding: 14, fontSize: 12, color: MUTED }}>No spells match.</div>}
                  {shown.map(e => (
                    <SpellRow key={e.def.id} e={e} active={selected === e.def.id} className={className}
                      bookLabel={sourceIds(e.def.source).map(bookName).join(' / ')} bookTitle={sourceIds(e.def.source).map(bookTitle).join(' and ')}
                      onSelect={() => setSelected(e.def.id)}
                      onToggle={() => setRemoved(e.def.id, e.status === 'on')} />
                  ))}
                </div>
              </div>
            </Card>

          </div>
        </div>

        {/* ── The selected spell ── */}
        {sel && (
          <aside style={{ width: 360, flexShrink: 0, borderLeft: '1px solid var(--border)', overflow: 'auto', background: 'var(--bg-surface)' }}>
            <SpellDetail e={sel} edition={edition} className={className} bookTitle={sourceIds(sel.def.source).map(bookTitle).join(' and ')}
              onClose={() => setSelected(null)}
              onToggle={() => setRemoved(sel.def.id, sel.status === 'on')}
              onEdit={sel.def.id.startsWith('custom:') ? () => setEditing(sel.def) : undefined}
              onDelete={sel.def.id.startsWith('custom:') ? () => { deleteCustom(sel.def.id); setSelected(null) } : undefined} />
          </aside>
        )}
      </div>

      {editing && (
        <CustomSpellModal spell={editing} edition={edition} classIds={[
          ...CASTERS.map(c => `${edition === '2024' ? 'dnd2024' : 'dnd2014'}:${c}`),
          // Casting classes from other books (the Artificer) and Home Brew.
          ...[...(rules?.classes.values() ?? [])].filter(c => c.spellcasting && !c.id.startsWith('dnd20')).map(c => c.id),
        ]}
          className={className} onClose={() => setEditing(null)} onSaved={id => { setEditing(null); setSelected(id); setStatus('all') }} />
      )}
    </div>
  )
}

const GRID = '34px minmax(150px, 1.6fr) 74px 104px minmax(120px, 1.4fr) 72px'

function BookRow({ name, counts, on, locked, note, info, onToggle }: {
  name: string; counts?: Record<string, number>; on: boolean; locked?: boolean; note?: string; info?: string; onToggle: (on: boolean) => void
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '3px 0', fontSize: 12.5, cursor: locked ? 'default' : 'pointer', flexWrap: 'wrap' }}>
      {locked
        ? <Lock size={12} style={{ color: MUTED, alignSelf: 'center', margin: '0 1px' }} />
        : <input type="checkbox" checked={on} onChange={e => onToggle(e.target.checked)} style={{ alignSelf: 'center' }} />}
      <span style={{ color: on ? 'var(--text-primary)' : MUTED, fontWeight: 500 }}>{name}</span>
      {/* Inside the row's label, so a click on it would tick the box. */}
      {info && <span onClick={e => e.preventDefault()} style={{ display: 'inline-flex', alignSelf: 'center' }}><InfoHint text={info} /></span>}
      {note && <span style={{ fontSize: 10, padding: '0 6px', borderRadius: 99, border: '1px solid var(--border)', color: MUTED }}>{note}</span>}
      {counts && <span style={{ fontSize: 11.5, color: MUTED }}>{countsText(counts)}</span>}
    </label>
  )
}

function SpellRow({ e, active, className, bookLabel, bookTitle, onSelect, onToggle }: {
  e: CampaignSpell; active: boolean; className: (id: string) => string; bookLabel: string; bookTitle: string
  onSelect: () => void; onToggle: () => void
}) {
  const off = e.status !== 'on'
  return (
    <div onClick={onSelect} className={active ? '' : 'hover-bg'}
      style={{ display: 'grid', gridTemplateColumns: GRID, gap: 8, alignItems: 'center', padding: '5px 10px', fontSize: 12.5, cursor: 'pointer',
        borderTop: '1px solid var(--border-light, var(--border))',
        background: active ? 'color-mix(in srgb, var(--gold) 10%, transparent)' : undefined }}>
      <span onClick={ev => ev.stopPropagation()}>
        <input type="checkbox" checked={e.status === 'on'} disabled={e.status === 'book-off'} onChange={onToggle}
          title={e.status === 'book-off' ? `Turn its book on to use it (${bookTitle})` : e.status === 'on' ? 'Take it out of this campaign' : 'Put it back'} />
      </span>
      <span style={{ color: off ? MUTED : 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: e.status === 'removed' ? 'line-through' : undefined }}>
        {e.def.name}
        {e.def.id.startsWith('custom:') && <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--gold)' }}>home brew</span>}
        {otherNames(e.def).length > 0 && <span style={{ marginLeft: 6, fontSize: 11, color: MUTED }}>{otherNames(e.def).join(', ')}</span>}
      </span>
      <span style={{ color: MUTED }}>{e.def.level === 0 ? 'Cantrip' : e.def.level}</span>
      <span style={{ color: MUTED }}>{e.def.school}</span>
      <span style={{ color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.def.classes.map(className).join(', ') || '—'}</span>
      <span title={bookTitle} style={{ color: e.status === 'book-off' ? DANGER : MUTED, fontSize: 11.5 }}>{bookLabel}</span>
    </div>
  )
}

function SpellDetail({ e, edition, className, bookTitle, onClose, onToggle, onEdit, onDelete }: {
  e: CampaignSpell; edition: SpellEdition; className: (id: string) => string; bookTitle: string
  onClose: () => void; onToggle: () => void; onEdit?: () => void; onDelete?: () => void
}) {
  const s = e.def
  const facts: [string, string][] = [['Casting time', s.castingTime], ['Range', s.range], ['Components', s.components], ['Duration', s.duration]]
  return (
    <div style={{ padding: '16px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 17, color: 'var(--gold)', letterSpacing: '0.04em' }}>{s.name}</div>
          <div style={{ fontSize: 12, color: MUTED, fontStyle: 'italic' }}>
            {s.level === 0 ? `${s.school} cantrip` : edition === '2024' ? `Level ${s.level} ${s.school}` : `${ordinal(s.level)}-level ${s.school.toLowerCase()}`}{s.ritual ? ' (ritual)' : ''}
          </div>
        </div>
        <button className="btn btn-sm btn-ghost" onClick={onClose} title="Close" style={{ padding: '2px 6px' }}><X size={13} /></button>
      </div>
      <div style={{ fontSize: 11.5, color: e.status === 'on' ? MUTED : DANGER, margin: '8px 0' }}>
        {e.status === 'on' ? 'In play in this campaign.' : e.status === 'removed' ? 'Taken out of this campaign.' : `Its book is off (${bookTitle}).`}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {e.status !== 'book-off' && (
          <button className="btn btn-sm" onClick={onToggle}>{e.status === 'on' ? 'Take out of this campaign' : 'Put back'}</button>
        )}
        {onEdit && <button className="btn btn-sm" onClick={onEdit}><Pencil size={12} /> Edit</button>}
        {onDelete && <button className="btn btn-sm btn-ghost" onClick={onDelete} style={{ color: DANGER }}><Trash2 size={12} /> Delete</button>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px', marginBottom: 12 }}>
        {facts.map(([k, v]) => (
          <div key={k}>
            <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>{k}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{v || '—'}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{highlightSpellText(s.desc || 'No text yet.')}</div>
      {s.higherLevels && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)', marginTop: 8 }}>
          <strong>{edition !== '2024' ? 'At higher levels.' : s.level === 0 ? 'Cantrip upgrade.' : 'Using a higher-level spell slot.'} </strong>{highlightSpellText(s.higherLevels)}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: MUTED, marginTop: 12, lineHeight: 1.6 }}>
        <div><strong>Classes:</strong> {s.classes.map(className).join(', ') || 'none listed'}</div>
        <div><strong>Book:</strong> {bookTitle}</div>
        {otherNames(s).length > 0 && <div><strong>Also called:</strong> {otherNames(s).join(', ')}</div>}
      </div>
    </div>
  )
}

function CustomSpellModal({ spell, edition, classIds, className, onClose, onSaved }: {
  spell: Partial<SpellDef>; edition: SpellEdition; classIds: string[]; className: (id: string) => string
  onClose: () => void; onSaved: (id: string) => void
}) {
  const saveCustom = useGameRules(s => s.saveCustom)
  const [s, setS] = useState<Partial<SpellDef>>({ ritual: false, concentration: false, ...spell })
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof SpellDef>(k: K, v: SpellDef[K]) => setS(prev => ({ ...prev, [k]: v }))
  const valid = !!s.name?.trim() && !!s.desc?.trim()
  const save = async () => {
    if (!valid) return
    setSaving(true)
    const saved = await saveCustom(s)
    setSaving(false)
    if (saved) onSaved(saved.id)
  }
  const field = (label: string, key: 'castingTime' | 'range' | 'components' | 'duration', placeholder: string) => (
    <div className="input-group" style={{ flex: 1, minWidth: 150 }}>
      <label className="input-label">{label}</label>
      <input className="input" value={(s[key] as string) ?? ''} placeholder={placeholder} onChange={e => set(key, e.target.value)} />
    </div>
  )
  return (
    <Modal title={spell.id ? `Edit ${spell.name}` : 'New home brew spell'} onClose={onClose} style={{ width: 620, maxWidth: '94vw' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div className="input-group" style={{ flex: 2, minWidth: 200 }}>
            <label className="input-label">Name</label>
            <input className="input" autoFocus value={s.name ?? ''} placeholder="Ember Lance" onChange={e => set('name', e.target.value)} />
          </div>
          <div className="input-group" style={{ width: 120 }}>
            <label className="input-label">Level</label>
            <select className="input" value={s.level ?? 1} onChange={e => set('level', Number(e.target.value))}>
              {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{levelText(i, edition)}</option>)}
            </select>
          </div>
          <div className="input-group" style={{ width: 150 }}>
            <label className="input-label">School</label>
            <select className="input" value={s.school ?? 'Evocation'} onChange={e => set('school', e.target.value)}>
              {SCHOOLS.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {field('Casting time', 'castingTime', edition === '2024' ? 'Action' : '1 action')}
          {field('Range', 'range', '60 feet')}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {field('Components', 'components', 'V, S, M (a pinch of ash)')}
          {field('Duration', 'duration', 'Instantaneous')}
        </div>
        <div style={{ display: 'flex', gap: 16, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <label><input type="checkbox" checked={!!s.ritual} onChange={e => set('ritual', e.target.checked)} /> Ritual</label>
          <label><input type="checkbox" checked={!!s.concentration} onChange={e => set('concentration', e.target.checked)} /> Concentration</label>
        </div>
        <div className="input-group">
          <label className="input-label">Classes that can learn it</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {classIds.map(c => (
              <label key={c}><input type="checkbox" checked={(s.classes ?? []).includes(c)}
                onChange={e => set('classes', e.target.checked ? [...(s.classes ?? []), c] : (s.classes ?? []).filter(x => x !== c))} /> {className(c)}</label>
            ))}
          </div>
        </div>
        <div className="input-group">
          <label className="input-label">Description</label>
          <textarea className="input" value={s.desc ?? ''} onChange={e => set('desc', e.target.value)} style={{ minHeight: 120, resize: 'vertical' }}
            placeholder="What the spell does. Dice (2d6), saving throws and distances are coloured automatically." />
        </div>
        <div className="input-group">
          <label className="input-label">{edition === '2024' ? 'Using a higher-level spell slot, or cantrip upgrade (optional)' : 'At higher levels (optional)'}</label>
          <textarea className="input" value={s.higherLevels ?? ''} onChange={e => set('higherLevels', e.target.value)} style={{ minHeight: 50, resize: 'vertical' }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid || saving}>{saving ? 'Saving…' : spell.id ? 'Save' : 'Add spell'}</button>
        </div>
      </div>
    </Modal>
  )
}
