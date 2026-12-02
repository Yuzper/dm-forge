// path: src/components/rules/GameRulesPage.tsx
// Game Rules: what this campaign plays by. On top, the DM's previous rulings
// (RulingsCard). Its D&D version picks the spell list
// (src/data/spells/dnd2014.json or dnd2024.json); here the DM switches books on
// and off, takes single spells out, adds custom spells, and checks the private
// rule packs. Spell links, stat blocks, the players' builder and the player site
// all use the result (shared/rules/campaignSpells.ts).
import { useEffect, useMemo, useState } from 'react'
import { Library, Plus, Search, FolderOpen, RefreshCw, AlertTriangle, Check, Pencil, Trash2, X, Lock } from 'lucide-react'
import SectionHeader from '../SectionHeader'
import Card from '../SectionCard'
import Modal from '../Modal'
import RulingsCard from './RulingsCard'
import { highlightSpellText } from '../SpellCard'
import { useStore } from '../../store/store'
import { useGameRules } from '../../store/gameRules'
import { useSpells } from '../../hooks/useSpells'
import { rulesFromInfo } from './useRules'
import { countsText } from './rulesShared'
import { SPELL_DATASETS, type CampaignSpell } from '../../data/spells'
import { CORE_BOOKS, CUSTOM_BOOK, campaignPacks, spellEdition, switchableBooks } from '../../../shared/rules/campaignSpells'
import { sourceIds, type Rules } from '../../../shared/rules/engine'
import type { PackDef, SpellDef } from '../../../shared/rules/types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'
const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation']
const CASTERS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard']
const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
const levelText = (n: number) => (n === 0 ? 'Cantrip' : `${ordinal(n)} level`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const local = (id: string) => id.slice(id.indexOf(':') + 1)

type StatusFilter = 'on' | 'removed' | 'book-off' | 'all'

// The Rule packs steps: inherit the card's small UI text (index.css sets every
// li to 16px body serif) and keep file names from towering over it.
const PACK_STEP: React.CSSProperties = { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', color: 'inherit', marginBottom: 3 }
const PACK_CODE: React.CSSProperties = { fontSize: 11, color: 'var(--text-secondary)' }

// Counts per book across everything the campaign's packs hold.
function bookContents(packs: PackDef[]): Map<string, { counts: Record<string, number>; ids: string[] }> {
  const out = new Map<string, { counts: Record<string, number>; ids: string[] }>()
  const kinds: [keyof PackDef, string][] = [['classes', 'classes'], ['subclasses', 'subclasses'], ['species', 'species'], ['backgrounds', 'backgrounds'], ['feats', 'feats'], ['spells', 'spells']]
  for (const p of packs) for (const [key, kind] of kinds) {
    for (const x of (p[key] as { id: string; source?: string | string[] }[] | undefined) ?? []) {
      for (const b of sourceIds(x.source)) {
        const e = out.get(b) ?? { counts: {}, ids: [] }
        e.counts[kind] = (e.counts[kind] ?? 0) + 1
        e.ids.push(x.id)
        out.set(b, e)
      }
    }
  }
  return out
}

export default function GameRulesPage({ onBack }: { onBack: () => void }) {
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
  // What "New pack" just did, shown under the steps.
  const [packNote, setPackNote] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => { if (campaign) load(campaign.id, true) }, [campaign?.id, load])
  useEffect(() => { import('../../../rulesets/dnd2014').then(m => setBase(m.default)) }, [])

  const edition = spellEdition(campaign?.system)
  const packs = useMemo(() => (info ? campaignPacks(SPELL_DATASETS[edition], info.state, info.packs) : []), [info, edition])
  const rules: Rules | null = useMemo(() => (base && info ? rulesFromInfo(base, info) : null), [base, info])
  const contents = useMemo(() => bookContents(packs), [packs])
  const books = useMemo(() => switchableBooks(packs), [packs])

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

  const problems = [...(info?.files.filter(f => f.error).map(f => `${f.file}: ${f.error}`) ?? []), ...(rules?.packProblems ?? [])]

  const newPack = async () => {
    try {
      const made = await window.api.newRulePack()
      await load(campaign.id, true)
      setPackNote({ text: `Created ${made.file}, selected in the folder that just opened. Open it in your editor, add your entries, save, then click Reload.` })
    } catch {
      setPackNote({ text: 'Couldn’t create a starter pack in the packs folder.', error: true })
    }
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <SectionHeader
          icon={Library}
          title="Game Rules"
          onBack={onBack}
          meta={<>{campaign.system || 'D&D 5e 2014'} · {counts.on} spells in play</>}
          actions={<button className="btn btn-primary" onClick={() => setEditing({ level: 1, school: 'Evocation', classes: [] })}><Plus size={15} /> Home Brew spell</button>}
        />
        <div style={{ fontSize: 12, color: MUTED, marginTop: 8, maxWidth: 820, lineHeight: 1.5 }}>
          What this campaign plays by. Spell links, stat blocks, the players' character builder and the player site all use these rules.
          {edition === '2024' && ' The character builder only runs 2014 rules so far; this list is for spell links and stat blocks.'}
        </div>
        {error && <div style={{ fontSize: 12, color: DANGER, marginTop: 6 }}><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {error}</div>}
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'auto', padding: '20px 32px' }}>
          <div style={{ maxWidth: 980, margin: '0 auto' }}>

            {/* ── Previous rulings (DM-only) ── */}
            <RulingsCard campaignId={campaign.id} />

            {/* ── Books ── */}
            <Card title="Books" right={<span style={{ fontSize: 11, color: MUTED }}>{books.filter(b => isOn(b.id)).length} of {books.length} on</span>}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <BookRow name={SPELL_DATASETS[edition].sources?.SRD ?? 'SRD'} locked note="always on"
                  counts={contents.get('SRD')?.counts} on onToggle={() => {}} />
                {books.map(b => (
                  <BookRow key={b.id} name={b.name} counts={contents.get(b.id)?.counts} on={isOn(b.id)}
                    note={core.has(b.id) ? 'core' : undefined}
                    onToggle={on => toggleBook(b.id, on)} />
                ))}
                {custom > 0 && <BookRow name={CUSTOM_BOOK.name} locked note="always on" counts={{ spells: custom }} on onToggle={() => {}} />}
              </div>
            </Card>

            {/* ── Spells ── */}
            <Card title="Spells" right={
              <span style={{ fontSize: 11, color: MUTED }}>
                {counts.on} in play · {counts['book-off']} in books that are off · {counts.removed} taken out{custom ? ` · ${custom} home brew` : ''}
              </span>
            }>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 180 }}>
                  <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: MUTED }} />
                  <input className="input" placeholder="Search spells…" value={search} onChange={e => setSearch(e.target.value)}
                    style={{ height: 30, fontSize: 12, paddingLeft: 28 }} />
                </div>
                <select className="input" value={String(level)} onChange={e => setLevel(e.target.value === 'all' ? 'all' : Number(e.target.value))} style={{ height: 30, fontSize: 12, width: 'auto' }}>
                  <option value="all">Any level</option>
                  {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{levelText(i)}</option>)}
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

            {/* ── Rule packs ── */}
            {edition === '2014' && info && (
              <Card title="Rule packs" right={<>
                <button className="btn btn-sm btn-ghost" onClick={newPack} title="Create a starter pack file to fill in"><Plus size={12} /> New pack</button>
                <button className="btn btn-sm btn-ghost" onClick={() => window.api.openRulePacksFolder()} title={info.dir}><FolderOpen size={12} /> Folder</button>
                <button className="btn btn-sm btn-ghost" onClick={() => load(campaign.id, true)} title="Read the packs folder again"><RefreshCw size={11} /> Reload</button>
              </>}>
                <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.55 }}>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Character options that aren’t in the SRD: subclasses, species, backgrounds, feats and spells from other books, or your own.
                    Each pack is one <code style={PACK_CODE}>.json</code> file in your DM Forge data folder, and every 2014 campaign can use it.
                  </div>
                  <div style={{ marginTop: 4 }}>
                    Players see a pack’s options only in their own character builder, behind their login. They’re never on the public player site.
                  </div>
                  <div style={{ marginTop: 10, fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>How to add a pack</div>
                  <ol style={{ margin: '4px 0 0', paddingLeft: 18, color: 'var(--text-secondary)' }}>
                    <li style={PACK_STEP}>
                      Click <strong style={{ color: 'var(--text-primary)' }}>New pack</strong>: a starter file appears, selected, in the folder that opens.
                      Got a pack from someone else? Click <strong style={{ color: 'var(--text-primary)' }}>Folder</strong> and put its <code style={PACK_CODE}>.json</code> file there instead.
                    </li>
                    <li style={PACK_STEP}>
                      Open the file in an editor such as VS Code and add your entries. It has a commented-out example to start from, and
                      because it links <code style={PACK_CODE}>pack.schema.json</code> the editor suggests every field as you type.
                    </li>
                    <li style={PACK_STEP}>Save it and click <strong style={{ color: 'var(--text-primary)' }}>Reload</strong>. The pack shows up below, with anything wrong in it.</li>
                    <li style={PACK_STEP}>If the pack names books, tick them under <strong style={{ color: 'var(--text-primary)' }}>Books</strong> above: a campaign starts with only the Player’s Handbook on.</li>
                  </ol>
                  {packNote && (
                    <div style={{ marginTop: 8, color: packNote.error ? DANGER : 'var(--gold)' }}>
                      {!packNote.error && <Check size={11} style={{ verticalAlign: -1, marginRight: 4 }} />}{packNote.text}
                    </div>
                  )}
                  <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    {info.files.length === 0
                      ? 'No packs yet.'
                      : <>Loaded: {info.files.filter(f => !f.error).map(f => <strong key={f.file} style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{f.name || f.id} </strong>)}
                        {problems.length === 0 && <span style={{ color: 'var(--gold)' }}><Check size={11} style={{ verticalAlign: -1 }} /> no problems</span>}</>}
                  </div>
                </div>
                {problems.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 11, color: DANGER, maxHeight: 140, overflowY: 'auto' }}>
                    {problems.slice(0, 40).map((p, i) => <li key={i}><AlertTriangle size={10} style={{ verticalAlign: -1 }} /> {p}</li>)}
                    {problems.length > 40 && <li>…and {problems.length - 40} more</li>}
                  </ul>
                )}
              </Card>
            )}
          </div>
        </div>

        {/* ── The selected spell ── */}
        {sel && (
          <aside style={{ width: 360, flexShrink: 0, borderLeft: '1px solid var(--border)', overflow: 'auto', background: 'var(--bg-surface)' }}>
            <SpellDetail e={sel} className={className} bookTitle={sourceIds(sel.def.source).map(bookTitle).join(' and ')}
              onClose={() => setSelected(null)}
              onToggle={() => setRemoved(sel.def.id, sel.status === 'on')}
              onEdit={sel.def.id.startsWith('custom:') ? () => setEditing(sel.def) : undefined}
              onDelete={sel.def.id.startsWith('custom:') ? () => { deleteCustom(sel.def.id); setSelected(null) } : undefined} />
          </aside>
        )}
      </div>

      {editing && (
        <CustomSpellModal spell={editing} classIds={edition === '2024' ? CASTERS.map(c => `dnd2024:${c}`) : CASTERS.map(c => `dnd2014:${c}`)}
          className={className} onClose={() => setEditing(null)} onSaved={id => { setEditing(null); setSelected(id); setStatus('all') }} />
      )}
    </div>
  )
}

const GRID = '34px minmax(150px, 1.6fr) 74px 104px minmax(120px, 1.4fr) 72px'

function BookRow({ name, counts, on, locked, note, onToggle }: {
  name: string; counts?: Record<string, number>; on: boolean; locked?: boolean; note?: string; onToggle: (on: boolean) => void
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '3px 0', fontSize: 12.5, cursor: locked ? 'default' : 'pointer', flexWrap: 'wrap' }}>
      {locked
        ? <Lock size={12} style={{ color: MUTED, alignSelf: 'center', margin: '0 1px' }} />
        : <input type="checkbox" checked={on} onChange={e => onToggle(e.target.checked)} style={{ alignSelf: 'center' }} />}
      <span style={{ color: on ? 'var(--text-primary)' : MUTED, fontWeight: 500 }}>{name}</span>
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
        {e.def.aliases?.length ? <span style={{ marginLeft: 6, fontSize: 11, color: MUTED }}>{e.def.aliases.join(', ')}</span> : null}
      </span>
      <span style={{ color: MUTED }}>{e.def.level === 0 ? 'Cantrip' : e.def.level}</span>
      <span style={{ color: MUTED }}>{e.def.school}</span>
      <span style={{ color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.def.classes.map(className).join(', ') || '—'}</span>
      <span title={bookTitle} style={{ color: e.status === 'book-off' ? DANGER : MUTED, fontSize: 11.5 }}>{bookLabel}</span>
    </div>
  )
}

function SpellDetail({ e, className, bookTitle, onClose, onToggle, onEdit, onDelete }: {
  e: CampaignSpell; className: (id: string) => string; bookTitle: string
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
            {s.level === 0 ? `${s.school} cantrip` : `${ordinal(s.level)}-level ${s.school.toLowerCase()}`}{s.ritual ? ' (ritual)' : ''}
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
          <strong>At higher levels. </strong>{highlightSpellText(s.higherLevels)}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: MUTED, marginTop: 12, lineHeight: 1.6 }}>
        <div><strong>Classes:</strong> {s.classes.map(className).join(', ') || 'none listed'}</div>
        <div><strong>Book:</strong> {bookTitle}</div>
        {s.aliases?.length ? <div><strong>Also called:</strong> {s.aliases.join(', ')}</div> : null}
      </div>
    </div>
  )
}

function CustomSpellModal({ spell, classIds, className, onClose, onSaved }: {
  spell: Partial<SpellDef>; classIds: string[]; className: (id: string) => string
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
              {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{levelText(i)}</option>)}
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
          {field('Casting time', 'castingTime', '1 action')}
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
          <label className="input-label">At higher levels (optional)</label>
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
