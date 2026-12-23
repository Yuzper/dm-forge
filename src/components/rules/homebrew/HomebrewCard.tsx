// path: src/components/rules/homebrew/HomebrewCard.tsx
// Game Rules > Home Brew: the campaign's own classes, subclasses, species,
// backgrounds and feats, made in editors here (no JSON), and in the always-on
// Home Brew book with its Home Brew spells. Players get them in their
// character builder like any book's options (shared/rules/campaignSpells.ts
// homebrewPack). The DM Forge database keeps them, per campaign
// (homebrew_entries; electron/main/ipc/rules.ts).
import { useMemo, useState } from 'react'
import { Plus, Pencil, AlertTriangle, Users } from 'lucide-react'
import Card from '../../SectionCard'
import Modal from '../../Modal'
import { useGameRules } from '../../../store/gameRules'
import { FEAT_CATEGORY_NAMES, featPrereqText, type Rules } from '../../../../shared/rules/engine'
import { ABILITY_NAMES, type Ability, type BackgroundDef, type FeatDef, type SpeciesDef } from '../../../../shared/rules/types'
import {
  EMPTY_HOMEBREW, HOMEBREW_KINDS, KIND_ORDER, usedBy,
  type HomebrewClass, type HomebrewEntry, type HomebrewKind, type HomebrewSet, type HomebrewSubclass,
} from '../../../../shared/rules/homebrew'
import ClassEditor, { blankClass, classDraft } from './ClassEditor'
import { BackgroundEditor, FeatEditor, SpeciesEditor, SubclassEditor, blankBackground, blankFeat, blankSpecies, blankSubclass } from './OtherEditors'
import { DANGER, MUTED, cap, profName, type HbCtx } from './parts'

const TAB_LABELS: Record<HomebrewKind, string> = { class: 'Classes', subclass: 'Subclasses', species: 'Species', background: 'Backgrounds', feat: 'Feats' }

export default function HomebrewCard({ rules, homebrew, builds, problems }: {
  rules: Rules; homebrew: HomebrewSet | undefined; builds: { player: string; build: string }[]; problems: string[]
}) {
  const hb = homebrew ?? EMPTY_HOMEBREW
  const [tab, setTab] = useState<HomebrewKind>('class')
  const [editing, setEditing] = useState<{ kind: HomebrewKind; entry: HomebrewEntry; isNew: boolean } | null>(null)
  const className = (id: string) => rules.classes.get(id)?.name ?? cap(id.slice(id.indexOf(':') + 1).replace(/-/g, ' '))
  const ctx: HbCtx = useMemo(() => ({ rules, className, e24: rules.ruleset.edition === '2024' }), [rules])
  const list = hb[HOMEBREW_KINDS[tab].list] as HomebrewEntry[]
  const total = KIND_ORDER.reduce((n, k) => n + hb[HOMEBREW_KINDS[k].list].length, 0)

  const open = (kind: HomebrewKind, entry?: HomebrewEntry) => {
    if (entry) setEditing({ kind, entry: kind === 'class' ? classDraft(entry as HomebrewClass) : structuredClone(entry), isNew: false })
    else {
      const blank: HomebrewEntry = kind === 'class' ? blankClass() : kind === 'subclass' ? blankSubclass(hb.classes[0]?.id ?? '')
        : kind === 'species' ? blankSpecies() : kind === 'background' ? blankBackground(ctx.e24) : blankFeat(ctx.e24)
      setEditing({ kind, entry: blank, isNew: true })
    }
  }

  return (
    <Card title="Home Brew" right={<>
      <span style={{ fontSize: 11, color: MUTED }}>{total ? `${total} made for this campaign` : 'none yet'}</span>
      <button className="btn btn-sm btn-ghost" onClick={() => open(tab)}><Plus size={12} /> New {HOMEBREW_KINDS[tab].one}</button>
    </>}>
      <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.55, marginBottom: 10 }}>
        Your own classes, subclasses, species, backgrounds and feats for this campaign, always on. Players pick them in their character builder like
        any book’s, after your next Push to portal. Home Brew spells are under Spells below.
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
        {KIND_ORDER.map(k => {
          const n = hb[HOMEBREW_KINDS[k].list].length
          return (
            <button key={k} onClick={() => setTab(k)} className={tab === k ? '' : 'hover-bg'}
              style={{ height: 28, padding: '0 12px', fontSize: 12, borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                border: `1px solid ${tab === k ? 'color-mix(in srgb, var(--gold) 45%, transparent)' : 'var(--border)'}`,
                background: tab === k ? 'color-mix(in srgb, var(--gold) 14%, transparent)' : 'transparent',
                color: tab === k ? 'var(--gold)' : 'var(--text-secondary)' }}>
              {TAB_LABELS[k]}{n ? <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.8 }}>{n}</span> : null}
            </button>
          )
        })}
      </div>

      <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
        {list.length === 0 && (
          <div style={{ padding: '14px 12px', fontSize: 12.5, color: MUTED, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span>{emptyText(tab, hb, ctx.e24)}</span>
            {(tab !== 'subclass' || rules.classes.size > 0) && (
              <button className="btn btn-sm" onClick={() => open(tab)}><Plus size={12} /> New {HOMEBREW_KINDS[tab].one}</button>
            )}
          </div>
        )}
        {list.map(e => {
          const users = usedBy(builds, e.id)
          return (
            <div key={e.id} className="hover-bg" onClick={() => open(tab, e)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px', cursor: 'pointer', borderTop: '1px solid var(--border-light, var(--border))' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{e.name}</div>
                <div style={{ fontSize: 11.5, color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary(tab, e, rules, className)}</div>
              </div>
              {users.length > 0 && (
                <span title={`In the builds of ${users.join(', ')}`} style={{ fontSize: 11, color: MUTED, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Users size={11} /> {users.join(', ')}
                </span>
              )}
              <Pencil size={12} style={{ color: MUTED }} />
            </div>
          )
        })}
      </div>

      {problems.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 11.5, color: DANGER }}>
          {problems.slice(0, 20).map((p, i) => <li key={i}><AlertTriangle size={10} style={{ verticalAlign: -1 }} /> {p}</li>)}
        </ul>
      )}

      {editing && (
        <HomebrewEditorModal kind={editing.kind} initial={editing.entry} isNew={editing.isNew} ctx={ctx} builds={builds} hb={hb}
          onClose={() => setEditing(null)} />
      )}
    </Card>
  )
}

function emptyText(kind: HomebrewKind, hb: HomebrewSet, e24: boolean): string {
  switch (kind) {
    case 'class': return 'No Home Brew classes yet.'
    case 'subclass': return hb.classes.length ? 'No Home Brew subclasses yet: for your own classes or the books’.' : 'No Home Brew subclasses yet: for any class, the books’ or your own.'
    case 'species': return e24 ? 'No Home Brew species yet.' : 'No Home Brew species yet. A subrace of an existing species counts too.'
    case 'background': return 'No Home Brew backgrounds yet.'
    case 'feat': return 'No Home Brew feats yet.'
  }
}

const abilityText = (b: Partial<Record<Ability, number>> | undefined) =>
  Object.entries(b ?? {}).map(([a, n]) => `${ABILITY_NAMES[a as Ability].slice(0, 3)} ${n! > 0 ? '+' : ''}${n}`).join(', ')

function summary(kind: HomebrewKind, e: HomebrewEntry, rules: Rules, className: (id: string) => string): string {
  const parts: string[] = []
  if (kind === 'class') {
    const c = e as HomebrewClass
    parts.push(`d${c.hitDie}`)
    if (c.spellcasting) parts.push(`${c.spellcasting.progression === 'pact' ? 'Pact Magic' : `${c.spellcasting.progression} caster`} (${ABILITY_NAMES[c.spellcasting.ability].slice(0, 3)})`)
    const subs = [...rules.subclasses.values()].filter(s => s.class === c.id).length
    if (c.subclassLevel > 0) parts.push(`${subs} ${(c.subclassTitle || 'subclass').toLowerCase()}${subs === 1 ? '' : 's'}`)
    const n = Object.keys(c.features).filter(id => !id.startsWith(`${c.id}:`)).length
    parts.push(`${n} feature${n === 1 ? '' : 's'}`)
  } else if (kind === 'subclass') {
    const s = e as HomebrewSubclass
    parts.push(s.class ? `${className(s.class)} ${(rules.classes.get(s.class)?.subclassTitle ?? 'subclass').toLowerCase()}` : 'no class chosen')
    const n = Object.keys(s.features).length
    parts.push(`${n} feature${n === 1 ? '' : 's'}`)
    if (s.spells?.length) parts.push(`${s.spells.length} spells`)
  } else if (kind === 'species') {
    const s = e as SpeciesDef
    if (s.parent) parts.push(`subrace of ${rules.species.get(s.parent)?.name ?? s.parent}`)
    if (s.size || s.speed) parts.push([s.size, s.speed ? `${s.speed} ft` : ''].filter(Boolean).join(', '))
    const ab = abilityText(s.abilityBonuses)
    if (ab) parts.push(ab)
    parts.push(`${s.features.length} trait${s.features.length === 1 ? '' : 's'}`)
  } else if (kind === 'background') {
    const b = e as BackgroundDef
    const profs = b.proficiencies.map(p => profName(rules.ruleset, p))
    if (profs.length) parts.push(profs.join(', '))
    if (b.abilities?.length) parts.unshift(b.abilities.map(a => ABILITY_NAMES[a].slice(0, 3)).join(', '))
    if (b.feat) parts.push(rules.feats.get(b.feat.id)?.name ?? b.feat.id)
    if (b.feature?.name) parts.push(b.feature.name)
  } else {
    const f = e as FeatDef
    const pre = featPrereqText(f, rules)
    if (f.category) parts.push(FEAT_CATEGORY_NAMES[f.category])
    if (pre) parts.push(pre)
    if (f.summary) parts.push(f.summary)
  }
  return parts.join(' · ')
}

// The editor, in a window. Saving cleans the entry in main and gives it an id;
// a class's subclass pick, subclass levels and ASIs are made then too.
function HomebrewEditorModal({ kind, initial, isNew, ctx, builds, hb, onClose }: {
  kind: HomebrewKind; initial: HomebrewEntry; isNew: boolean; ctx: HbCtx; builds: { player: string; build: string }[]; hb: HomebrewSet; onClose: () => void
}) {
  const save = useGameRules(s => s.saveHomebrew)
  const remove = useGameRules(s => s.deleteHomebrew)
  const [value, setValue] = useState<HomebrewEntry>(initial)
  const [saving, setSaving] = useState(false)
  const [ask, setAsk] = useState<'discard' | 'delete' | null>(null)
  const [startJson] = useState(() => JSON.stringify(initial))
  const dirty = JSON.stringify(value) !== startJson
  const users = isNew ? [] : usedBy(builds, initial.id)
  const childSubs = kind === 'class' && !isNew ? hb.subclasses.filter(s => s.class === initial.id) : []

  const missing = !value.name.trim() ? 'Give it a name.'
    : kind === 'subclass' && !(value as HomebrewSubclass).class ? 'Choose its class.'
      : kind === 'feat' && !(value as FeatDef).desc.trim() ? 'Write its rules text.'
      : kind === 'background' && ctx.e24 && (value as BackgroundDef).abilities?.length !== 3 ? 'Choose its three abilities.'
      : kind === 'background' && ctx.e24 && !(value as BackgroundDef).feat ? 'Choose its Origin feat.'
        : null
  const close = () => (dirty ? setAsk('discard') : onClose())
  const doSave = async () => {
    if (missing) return
    setSaving(true)
    const saved = await save(kind, value)
    setSaving(false)
    if (saved) onClose()
  }
  const doDelete = async () => { await remove(initial.id); onClose() }

  const body = (() => {
    const common = { ctx, isNew }
    switch (kind) {
      case 'class': return <ClassEditor {...common} value={value as HomebrewClass} onChange={setValue} />
      case 'subclass': return <SubclassEditor {...common} value={value as HomebrewSubclass} onChange={setValue} />
      case 'species': return <SpeciesEditor {...common} value={value as SpeciesDef} onChange={setValue} />
      case 'background': return <BackgroundEditor {...common} value={value as BackgroundDef} onChange={setValue} />
      case 'feat': return <FeatEditor {...common} value={value as FeatDef} onChange={setValue} />
    }
  })()

  return (
    <Modal title={isNew ? `New home brew ${HOMEBREW_KINDS[kind].one}` : `Edit ${initial.name}`} onClose={close}
      style={{ width: kind === 'class' ? 940 : 820, maxWidth: '95vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column', padding: '22px 24px 16px' }}
      titleStyle={{ marginBottom: 12 }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 6, marginRight: -6 }}>{body}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 12, marginTop: 10, borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
        {ask === 'delete' ? (
          <>
            <span style={{ flex: 1, fontSize: 12.5, color: DANGER }}>
              Delete {initial.name}?{childSubs.length === 1 ? ` Its subclass ${childSubs[0].name} goes too.` : childSubs.length ? ` Its ${childSubs.length} subclasses (${childSubs.map(s => s.name).join(', ')}) go too.` : ''}
              {users.length ? ` ${users.join(', ')} ${users.length === 1 ? 'uses' : 'use'} it; their builder will say it’s gone.` : ''}
            </span>
            <button className="btn btn-ghost" onClick={() => setAsk(null)}>Keep it</button>
            <button className="btn" style={{ color: DANGER, borderColor: DANGER }} onClick={doDelete}>Delete</button>
          </>
        ) : ask === 'discard' ? (
          <>
            <span style={{ flex: 1, fontSize: 12.5, color: 'var(--text-secondary)' }}>Close without saving your changes?</span>
            <button className="btn btn-ghost" onClick={() => setAsk(null)}>Keep editing</button>
            <button className="btn" onClick={onClose}>Discard changes</button>
          </>
        ) : (
          <>
            {!isNew && <button className="btn btn-ghost" style={{ color: DANGER }} onClick={() => setAsk('delete')}>Delete</button>}
            <span style={{ flex: 1, fontSize: 12, color: MUTED }}>
              {missing ?? (users.length ? `Used by ${users.join(', ')}: they see changes after your next Push to portal.` : '')}
            </span>
            <button className="btn btn-ghost" onClick={close}>Cancel</button>
            <button className="btn btn-primary" onClick={doSave} disabled={!!missing || saving}>{saving ? 'Saving…' : isNew ? `Add ${HOMEBREW_KINDS[kind].one}` : 'Save'}</button>
          </>
        )}
      </div>
    </Modal>
  )
}
