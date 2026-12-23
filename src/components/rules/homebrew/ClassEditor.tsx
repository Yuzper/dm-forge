// path: src/components/rules/homebrew/ClassEditor.tsx
// The Home Brew class editor: hit die, proficiencies, multiclassing, the
// subclass and Ability Score Improvement levels, spellcasting with its own
// spell list, scaling numbers, and the features at each level, with the class
// table as it will come out. Edits a HomebrewClass holding only the DM's own
// features; the subclass pick, subclass feature levels and ASIs are made from
// the settings on save (shared/rules/homebrew.ts finishClass), and shown here
// the same way.
import { Fragment, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { ABILITIES, ABILITY_NAMES, type Ability, type Feature, type SpellcastingDef } from '../../../../shared/rules/types'
import {
  DEFAULT_ASI_LEVELS, EPIC_BOON_LEVEL, PACT_TABLE, featureMaps, finishClass, slotTable, userFeatures,
  type HomebrewClass,
} from '../../../../shared/rules/homebrew'
import {
  AREA, Chips, Field, FeatureCard, Hint, LevelChips, LevelSelect, MUTED, NumInput, NumberRow, ProficiencyPicker, Row, SMALL, Section, Segmented,
  SpellPicker, castingClasses, newFeature, ordinal, skillOptions, type HbCtx,
} from './parts'

const COMMON: { id: string; label: string }[] = [
  { id: 'armor:light', label: 'Light armor' }, { id: 'armor:medium', label: 'Medium armor' }, { id: 'armor:heavy', label: 'Heavy armor' },
  { id: 'armor:shields', label: 'Shields' }, { id: 'weapon:simple', label: 'Simple weapons' }, { id: 'weapon:martial', label: 'Martial weapons' },
]
const COMMON_IDS = COMMON.map(c => c.id)

export const blankClass = (): HomebrewClass => ({
  id: '', name: '', hitDie: 8, subclassLevel: 3, subclassTitle: '', savingThrows: [], proficiencies: [],
  skillChoice: { pick: 2, from: [] }, multiclass: { prereq: {}, proficiencies: [] },
  levels: {}, features: {}, asiLevels: [...DEFAULT_ASI_LEVELS], subclassLevels: [],
})

// The class as stored, cut down to what the editor edits (its own features).
export function classDraft(c: HomebrewClass): HomebrewClass {
  return { ...c, ...featureMaps(userFeatures(c)) }
}

type Prog = 'none' | SpellcastingDef['progression']
const PROG_LABELS: { id: Prog; label: string; title: string }[] = [
  { id: 'none', label: 'None', title: 'No spellcasting' },
  { id: 'full', label: 'Full caster', title: 'Like the Wizard or Cleric: spells up to 9th level' },
  { id: 'half', label: 'Half caster', title: 'Like the Paladin or Ranger: spells up to 5th level, from 2nd level' },
  { id: 'third', label: 'Third caster', title: 'Spells up to 4th level, from 3rd level' },
  { id: 'pact', label: 'Pact Magic', title: 'Like the Warlock: few slots, all of the highest level, back on a short rest' },
]

const PROG_TITLES_24: Partial<Record<Prog, string>> = {
  full: 'Like the Wizard or Cleric: spells up to level 9', half: 'Like the Paladin or Ranger: spells up to level 5',
  third: 'Spells up to level 4, from class level 3',
}

// Class features other classes' lists are made for (2024).
const QUICK_24: { label: string; make: () => Feature }[] = [
  { label: 'Weapon Mastery', make: () => ({ ...newFeature('Weapon Mastery'), desc: 'You can use the mastery properties of two kinds of weapons of your choice with which you have proficiency. Whenever you finish a Long Rest, you can change the kinds of weapons you chose.', choice: { kind: 'option', pick: 2, optionsFrom: 'dnd2024:fighter-weapon-mastery' } }) },
  { label: 'Fighting Style', make: () => ({ ...newFeature('Fighting Style'), desc: 'You gain a Fighting Style feat of your choice.', choice: { kind: 'feat', pick: 1, category: 'fighting-style' } }) },
]

const slotText = (row: number[]) => row.filter(n => n > 0).join('/')

export default function ClassEditor({ value: c, onChange, ctx, isNew }: { value: HomebrewClass; onChange: (c: HomebrewClass) => void; ctx: HbCtx; isNew: boolean }) {
  const R = ctx.rules.ruleset
  const e24 = ctx.e24
  const nth = (n: number) => (e24 ? String(n) : ordinal(n))
  const set = (patch: Partial<HomebrewClass>) => onChange({ ...c, ...patch })
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const feats = userFeatures(c)
  const setFeats = (list: { level: number; feature: HomebrewClass['features'][string] }[]) => set(featureMaps(list))
  const subLevels = new Set([c.subclassLevel, ...(c.subclassLevels ?? [])].filter(n => n > 0))

  // ── Multiclass prerequisite: abilities, a minimum, all or any ──
  const pre = c.multiclass.prereq
  const preMode: 'all' | 'any' = pre.any?.length ? 'any' : 'all'
  const preAbilities = (preMode === 'any' ? pre.any!.flatMap(o => Object.keys(o)) : Object.keys(pre.all ?? {})) as Ability[]
  const preMin = (preMode === 'any' ? Object.values(pre.any?.[0] ?? {})[0] : Object.values(pre.all ?? {})[0]) ?? 13
  const setPre = (abilities: Ability[], min: number, mode: 'all' | 'any') => set({
    multiclass: {
      ...c.multiclass,
      prereq: !abilities.length ? {} : mode === 'any'
        ? { any: abilities.map(a => ({ [a]: min })) }
        : { all: Object.fromEntries(abilities.map(a => [a, min])) },
    },
  })

  // ── Spellcasting ──
  const sc = c.spellcasting
  const prog: Prog = sc?.progression ?? 'none'
  const presets = useMemo(() => {
    const out: { id: string; name: string; sc: SpellcastingDef }[] = []
    for (const k of ctx.rules.classes.values()) if (k.spellcasting && k.id !== c.id) out.push({ id: k.id, name: k.name, sc: k.spellcasting })
    for (const s of ctx.rules.subclasses.values()) if (s.spellcasting) out.push({ id: s.id, name: `${s.name} (${ctx.className(s.class)})`, sc: s.spellcasting })
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [ctx.rules, c.id])
  const setProg = (p: Prog) => {
    if (p === 'none') { const { spellcasting: _drop, spellList: _list, ...rest } = c; onChange(rest as HomebrewClass); return }
    const like = presets.find(x => x.sc.progression === p && !x.id.startsWith('custom:'))?.sc
    set({
      spellcasting: {
        ability: sc?.ability ?? like?.ability ?? 'int', progression: p,
        mode: sc?.mode ?? like?.mode ?? (p === 'pact' || p === 'third' ? 'known' : 'prepared'),
        ...(sc?.restSwap || like?.restSwap ? { restSwap: sc?.restSwap ?? like?.restSwap } : {}),
        cantripsKnown: sc?.cantripsKnown ?? like?.cantripsKnown ?? Array(20).fill(0),
        ...(sc?.spellsKnown || like?.spellsKnown ? { spellsKnown: sc?.spellsKnown ?? like?.spellsKnown } : {}),
      },
      spellList: c.spellList ?? { classes: [], add: [], remove: [] },
    })
  }
  const setSc = (patch: Partial<SpellcastingDef>) => sc && set({ spellcasting: { ...sc, ...patch } })
  const list = c.spellList ?? { classes: [], add: [], remove: [] }
  const setList = (patch: Partial<typeof list>) => set({ spellList: { ...list, ...patch } })
  const listCount = useMemo(() => {
    if (!sc) return null
    const from = new Set(list.classes)
    const ids = new Set<string>()
    for (const s of ctx.rules.spells.values()) if (s.classes.some(x => from.has(x) || (c.id && x === c.id))) ids.add(s.id)
    for (const id of list.add) if (ctx.rules.spells.has(id)) ids.add(id)
    for (const id of list.remove) ids.delete(id)
    const cantrips = [...ids].filter(id => ctx.rules.spells.get(id)?.level === 0).length
    return { all: ids.size, cantrips }
  }, [sc, list, ctx.rules, c.id])
  const roundUp = sc?.progression === 'half' && (e24 || !!sc.roundUp)
  const slots = sc ? (sc.progression === 'pact' ? PACT_TABLE.map(p => `${p.count}×${nth(p.level)}`) : slotTable(sc.progression, roundUp).map(slotText)) : []
  // Every 2024 caster has a table of prepared spells; in 2014 only some have a
  // number of spells known.
  const counted = !!sc && (e24 || sc.mode === 'known')

  // ── The class table ──
  const table = useMemo(() => finishClass({ ...c, id: c.id || 'custom:new' }, e24 ? '2024' : '2014'), [c, e24])
  const counters = Object.entries(c.counters ?? {})

  return (
    <div>
      <Row>
        <Field label="Name" style={{ flex: '2 1 220px' }}>
          <input className="input" autoFocus={isNew} value={c.name} placeholder="Storm Warden" onChange={e => set({ name: e.target.value })} style={SMALL} />
        </Field>
        <Field label="Hit die">
          <Segmented options={[6, 8, 10, 12].map(n => ({ id: n, label: `d${n}` }))} value={c.hitDie} onChange={n => set({ hitDie: n })} />
        </Field>
      </Row>
      <div style={{ marginTop: 10 }}>
        <Field label="Description (optional)">
          <textarea className="input" value={c.desc ?? ''} placeholder="What this class is about, for you and your players." onChange={e => set({ desc: e.target.value })} style={AREA} />
        </Field>
      </div>

      <Section title="Proficiencies" hint="What a character who starts in this class gets.">
        <Field label="Saving throws">
          <Chips options={ABILITIES.map(a => ({ id: a, label: ABILITY_NAMES[a] }))} value={c.savingThrows} onChange={v => set({ savingThrows: v })} />
        </Field>
        <Field label="Armor and weapons">
          <Chips options={COMMON} value={c.proficiencies.filter(p => COMMON_IDS.includes(p))}
            onChange={v => set({ proficiencies: [...v, ...c.proficiencies.filter(p => !COMMON_IDS.includes(p))] })} />
        </Field>
        <Field label="Other weapons and tools">
          <ProficiencyPicker ruleset={R} kinds={['weapon', 'tool', 'armor']} value={c.proficiencies} hide={COMMON_IDS} onChange={v => set({ proficiencies: v })} />
        </Field>
        <Field label="Skills">
          <Row gap={6} align="center">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Choose</span>
            <NumInput value={c.skillChoice.pick} min={0} max={18} width={56} onChange={n => set({ skillChoice: { ...c.skillChoice, pick: n } })} />
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>from:</span>
          </Row>
          <Chips options={skillOptions(R)} value={c.skillChoice.from} onChange={v => set({ skillChoice: { ...c.skillChoice, from: v } })} />
        </Field>
        <Field label="Tools of their choice (optional)" hint="A bard’s instruments, an artificer’s artisan’s tools.">
          <Row gap={6} align="center">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Choose</span>
            <NumInput value={c.toolChoice?.pick ?? 0} min={0} max={6} width={56} onChange={n => set({ toolChoice: { pick: n, from: c.toolChoice?.from ?? [], name: c.toolChoice?.name } })} />
            <input className="input" placeholder="Title (Warden tools)" value={c.toolChoice?.name ?? ''} style={{ ...SMALL, width: 180 }}
              onChange={e => set({ toolChoice: { pick: c.toolChoice?.pick ?? 0, from: c.toolChoice?.from ?? [], name: e.target.value } })} />
          </Row>
          <ProficiencyPicker ruleset={R} kinds={['tool']} value={c.toolChoice?.from ?? []} placeholder="Add a tool to choose from…"
            onChange={v => set({ toolChoice: { pick: c.toolChoice?.pick || 1, from: v, name: c.toolChoice?.name } })} />
        </Field>
      </Section>

      <Section title="Multiclassing" hint="Taking this class after another one.">
        <Field label="Prerequisite">
          <Row gap={6} align="center">
            <Segmented options={[{ id: 'all', label: 'All of' }, { id: 'any', label: 'Any one of' }]} value={preMode} onChange={m => setPre(preAbilities, preMin, m as 'all' | 'any')} />
            <Chips options={ABILITIES.map(a => ({ id: a, label: ABILITY_NAMES[a] }))} value={preAbilities} onChange={v => setPre(v as Ability[], preMin, preMode)} />
            <span style={{ fontSize: 12, color: MUTED }}>at least</span>
            <NumInput value={preMin} min={1} max={30} width={56} onChange={n => setPre(preAbilities, n, preMode)} />
          </Row>
          {!preAbilities.length && <Hint>None ticked: anyone can multiclass into it.</Hint>}
        </Field>
        <Field label="Proficiencies it gives then" hint="Usually fewer than the class starts with, and never saving throws.">
          <Chips options={COMMON} value={c.multiclass.proficiencies.filter(p => COMMON_IDS.includes(p))}
            onChange={v => set({ multiclass: { ...c.multiclass, proficiencies: [...v, ...c.multiclass.proficiencies.filter(p => !COMMON_IDS.includes(p))] } })} />
          <ProficiencyPicker ruleset={R} kinds={['weapon', 'tool', 'armor']} value={c.multiclass.proficiencies} hide={COMMON_IDS}
            onChange={v => set({ multiclass: { ...c.multiclass, proficiencies: v } })} />
        </Field>
        <Field label="Skills it gives then (optional)">
          <Row gap={6} align="center">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Choose</span>
            <NumInput value={c.multiclass.skillChoice?.pick ?? 0} min={0} max={4} width={56}
              onChange={n => set({ multiclass: { ...c.multiclass, skillChoice: { pick: n, from: c.multiclass.skillChoice?.from ?? c.skillChoice.from } } })} />
            <span style={{ fontSize: 12, color: MUTED }}>from the class’s skill list</span>
          </Row>
        </Field>
      </Section>

      <Section title="Subclass">
        <label style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={c.subclassLevel > 0} onChange={e => set({ subclassLevel: e.target.checked ? 3 : 0 })} /> This class has subclasses
        </label>
        {c.subclassLevel > 0 && (
          <>
            <Row>
              <Field label="What they’re called" style={{ flex: '1 1 200px' }}>
 <input className="input" value={c.subclassTitle} placeholder={e24 ? 'Subclass' : 'Storm Oath'} onChange={e => set({ subclassTitle: e.target.value })} style={SMALL} />
              </Field>
              <Field label="Chosen at">
                <LevelSelect value={c.subclassLevel} onChange={n => set({ subclassLevel: n, subclassLevels: (c.subclassLevels ?? []).filter(x => x > n) })} width={90} />
              </Field>
            </Row>
            <Field label="Later levels where the subclass adds a feature">
              <LevelChips value={c.subclassLevels ?? []} min={c.subclassLevel + 1} onChange={v => set({ subclassLevels: v })} />
            </Field>
            <Field label="Text of the choice (optional)">
              <textarea className="input" value={c.subclassDesc ?? ''} onChange={e => set({ subclassDesc: e.target.value })} style={{ ...AREA, minHeight: 48 }}
                placeholder={e24 ? `You gain a ${c.name || 'class'} subclass of your choice…` : `At ${ordinal(c.subclassLevel)} level, you choose your ${(c.subclassTitle || 'subclass').toLowerCase()}…`} />
            </Field>
            <Hint>Make the subclasses themselves under Subclasses, once the class is saved.</Hint>
          </>
        )}
      </Section>

      <Section title="Ability Score Improvements" hint={e24 ? `Class levels with +2 to an ability or a feat. The one at ${EPIC_BOON_LEVEL} is the Epic Boon.` : 'Class levels with +2 to an ability (or a feat).'}>
        <LevelChips value={c.asiLevels ?? []} onChange={v => set({ asiLevels: v })} />
      </Section>

      <Section title="Spellcasting">
        <Segmented options={e24 ? PROG_LABELS.map(x => ({ ...x, title: PROG_TITLES_24[x.id] ?? x.title })) : PROG_LABELS} value={prog} onChange={setProg} />
        {sc && (
          <>
            <Row>
              <Field label="Spellcasting ability">
                <select className="input" value={sc.ability} onChange={e => setSc({ ability: e.target.value as Ability })} style={{ ...SMALL, width: 150 }}>
                  {ABILITIES.map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
                </select>
              </Field>
              <Field label="How it gets spells">
                <Segmented value={sc.mode} onChange={m => setSc({ mode: m, ...((m === 'known' || e24) && !sc.spellsKnown ? { spellsKnown: Array(20).fill(0) } : {}) })} options={e24 ? [
                  { id: 'known', label: 'Changes one per level', title: 'Like the Bard or Sorcerer: prepared spells, one of which may change each level' },
                  { id: 'prepared', label: 'Changes on a long rest', title: 'Like the Cleric: prepares any spells of its list again after a long rest' },
                  { id: 'spellbook', label: 'Spellbook', title: 'Like the Wizard: a spellbook, 6 spells + 2 per level, prepares from it' },
                ] : [
                  { id: 'known', label: 'Knows a few', title: 'Like the Bard or Sorcerer: a fixed number of spells known' },
                  { id: 'prepared', label: 'Prepares daily', title: 'Like the Cleric: prepares from the whole list (ability modifier + level)' },
                  { id: 'spellbook', label: 'Spellbook', title: 'Like the Wizard: a spellbook, 6 spells + 2 per level, prepares from it' },
                ]} />
              </Field>
              {e24 && sc.mode === 'prepared' && (
                <label style={{ fontSize: 12, color: 'var(--text-secondary)', alignSelf: 'center', marginTop: 16 }}>
                  <input type="checkbox" checked={sc.restSwap === 'one'} onChange={e => setSc({ restSwap: e.target.checked ? 'one' : 'all' })} /> Only one spell each rest (like the Paladin)
                </label>
              )}
              {!e24 && sc.progression === 'half' && (
                <label style={{ fontSize: 12, color: 'var(--text-secondary)', alignSelf: 'center', marginTop: 16 }}>
                  <input type="checkbox" checked={!!sc.roundUp} onChange={e => setSc({ roundUp: e.target.checked || undefined })} /> Casts from 1st level (like the Artificer)
                </label>
              )}
            </Row>
            <Field label="Spell slots" hint={sc.progression === 'pact' ? 'Pact Magic: the Warlock’s table, back on a short rest.' : 'From the standard table for this kind of caster.'}>
              <SlotGrid sc={sc} roundUp={roundUp} nth={nth} />
            </Field>
            <Field label="Cantrips known" hint={
              <Row gap={6} align="center">
                <span>Copy numbers from</span>
                <select className="input" value="" style={{ ...SMALL, height: 24, width: 'auto', fontSize: 11.5 }}
                  onChange={e => { const p = presets.find(x => x.id === e.target.value); if (p) setSc({ cantripsKnown: p.sc.cantripsKnown ?? Array(20).fill(0), ...(counted && p.sc.spellsKnown ? { spellsKnown: p.sc.spellsKnown } : {}) }) }}>
                  <option value="">a class…</option>
                  {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Row>
            }>
              <NumberRow value={sc.cantripsKnown ?? Array(20).fill(0)} max={12} onChange={v => setSc({ cantripsKnown: v })} />
            </Field>
            {counted && (
              <Field label={e24 ? 'Prepared spells' : 'Spells known'}>
                <NumberRow value={sc.spellsKnown ?? Array(20).fill(0)} onChange={v => setSc({ spellsKnown: v })} />
              </Field>
            )}
            <Field label="Spell list: every spell on these classes’ lists" hint={listCount && <>{listCount.all} spells, {listCount.cantrips} of them cantrips. Home Brew spells can also name this class (Spells › Home Brew spell).</>}>
              <Chips options={castingClasses(ctx.rules, c.id).map(k => ({ id: k.id, label: k.name }))} value={list.classes} onChange={v => setList({ classes: v })} />
            </Field>
            <Row>
              <Field label="Plus these spells" style={{ flex: '1 1 300px' }}>
                <SpellPicker rules={ctx.rules} value={list.add} onChange={v => setList({ add: v })} />
              </Field>
              <Field label="Except these" style={{ flex: '1 1 300px' }}>
                <SpellPicker rules={ctx.rules} value={list.remove} onChange={v => setList({ remove: v })} placeholder="Search spells to take off…" />
              </Field>
            </Row>
          </>
        )}
      </Section>

      <Section title="Scaling numbers" hint="Optional: a number per level that features can use, like the Barbarian’s rages."
        right={<button type="button" className="btn btn-sm btn-ghost" onClick={() => {
          let n = counters.length + 1
          while (c.counters?.[`number_${n}`]) n++
          set({ counters: { ...(c.counters ?? {}), [`number_${n}`]: Array(20).fill(0) } })
        }}><Plus size={12} /> Number</button>}>
        {counters.map(([name, row]) => (
          <div key={name} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <Field label="Name" style={{ width: 140 }}>
              <input className="input" defaultValue={name} style={SMALL} title="Use it as {counter:name}"
                onBlur={e => {
                  const nn = e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'n$1') || name
                  if (nn === name || c.counters?.[nn]) { e.target.value = name; return }
                  set({ counters: Object.fromEntries(Object.entries(c.counters ?? {}).map(([k, v]) => (k === name ? [nn, v] : [k, v]))) })
                }} />
            </Field>
            <div style={{ flex: 1 }}><NumberRow value={row} max={999} onChange={v => set({ counters: { ...c.counters, [name]: v } })} /></div>
            <button type="button" className="btn btn-sm btn-ghost" title="Remove" style={{ padding: '2px 5px', marginBottom: 2 }}
              onClick={() => { const next = { ...c.counters }; delete next[name]; set({ counters: Object.keys(next).length ? next : undefined }) }}><Trash2 size={12} /></button>
          </div>
        ))}
        {counters.length > 0 && <Hint>Write <code>{'{counter:'}{counters[0][0]}{'}'}</code> in a feature’s uses or pool size to use it.</Hint>}
      </Section>

      <Section title="Features" hint={subLevels.size ? `◆ marks levels where the ${(c.subclassTitle || 'subclass').toLowerCase()} adds features.` : undefined}
        right={<button type="button" className="btn btn-sm" onClick={() => {
          const f = newFeature()
          setFresh(s => new Set(s).add(f.id))
          setFeats([...feats, { level: feats.length ? feats[feats.length - 1].level : 1, feature: f }])
        }}><Plus size={12} /> Feature</button>}>
        {e24 && (
          <Row gap={6}>
            <span style={{ fontSize: 11.5, color: MUTED }}>Quick add:</span>
            {QUICK_24.map(q => <button type="button" key={q.label} className="btn btn-sm btn-ghost" onClick={() => setFeats([...feats, { level: 1, feature: q.make() }])}>{q.label}</button>)}
          </Row>
        )}
        {feats.length === 0 && <Hint>No features yet. Add the class’s features, each at the level it comes.</Hint>}
        {feats.map(({ level, feature }, i) => (
          <FeatureCard key={feature.id} ctx={ctx} feature={feature} level={level} marks={subLevels} defaultOpen={fresh.has(feature.id)}
            onLevel={n => setFeats(feats.map((x, j) => (j === i ? { ...x, level: n } : x)))}
            onChange={f => setFeats(feats.map((x, j) => (j === i ? { ...x, feature: f } : x)))}
            onRemove={() => setFeats(feats.filter((_, j) => j !== i))} />
        ))}
      </Section>

      <Section title="Class table" hint="How it comes out, level by level.">
        <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden', fontSize: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: TABLE_COLS(!!sc), gap: 8, padding: '5px 10px', fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED, background: 'var(--bg-elevated)' }}>
            <span>Level</span><span>Prof.</span><span>Features</span>{sc && <><span>Cantrips</span><span>{e24 ? 'Prepared' : 'Known'}</span><span>Slots</span></>}
          </div>
          {Array.from({ length: 20 }, (_, i) => {
            const n = i + 1
            const names = (table.levels[String(n)] ?? []).map(id => table.features[id]).filter(Boolean)
            return (
              <div key={n} style={{ display: 'grid', gridTemplateColumns: TABLE_COLS(!!sc), gap: 8, padding: '3px 10px', borderTop: '1px solid var(--border-light, var(--border))' }}>
                <span style={{ color: MUTED }}>{nth(n)}</span>
                <span style={{ color: MUTED }}>+{R.proficiencyBonus[i]}</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {names.length ? names.map((f, k) => (
                    <span key={f.id} style={{ fontStyle: f.id.startsWith(`${c.id || 'custom:new'}:`) ? 'italic' : undefined }}>{k ? ', ' : ''}{f.name || <span style={{ color: MUTED }}>unnamed</span>}</span>
                  )) : <span style={{ color: MUTED }}>—</span>}
                </span>
                {sc && <>
                  <span style={{ color: MUTED }}>{sc.cantripsKnown?.[i] || '—'}</span>
                  <span style={{ color: MUTED }}>{counted ? sc.spellsKnown?.[i] || '—' : sc.mode === 'spellbook' ? 6 + 2 * i : 'prep.'}</span>
                  <span style={{ color: MUTED }}>{slots[i] || '—'}</span>
                </>}
              </div>
            )
          })}
        </div>
      </Section>
    </div>
  )
}

// The slots per class level, a row per spell level (or the pact's count and
// slot level), like the book's class table.
function SlotGrid({ sc, roundUp, nth }: { sc: SpellcastingDef; roundUp: boolean; nth: (n: number) => string }) {
  const rows: [string, (number | string)[]][] = []
  if (sc.progression === 'pact') {
    rows.push(['Slots', PACT_TABLE.map(p => p.count)], ['Level', PACT_TABLE.map(p => nth(p.level))])
  } else {
    const table = slotTable(sc.progression, roundUp)
    const top = table.reduce((hi, r) => Math.max(hi, r.reduce((h, n, i) => (n > 0 ? i + 1 : h), 0)), 0)
    for (let l = 1; l <= top; l++) rows.push([nth(l), table.map(r => r[l - 1] || '')])
  }
  const cols = '44px repeat(20, minmax(0, 1fr))'
  return (
    <div style={{ display: 'grid', gridTemplateColumns: cols, gap: '1px 3px', fontSize: 11.5, textAlign: 'center' }}>
      <span />
      {Array.from({ length: 20 }, (_, i) => <span key={i} style={{ fontSize: 9.5, color: MUTED }}>{i + 1}</span>)}
      {rows.map(([label, cells]) => (
        <Fragment key={label}>
          <span style={{ textAlign: 'left', fontSize: 10.5, color: MUTED }}>{label}</span>
          {cells.map((v, i) => <span key={i} style={{ color: v ? 'var(--text-secondary)' : MUTED }}>{v || '·'}</span>)}
        </Fragment>
      ))}
    </div>
  )
}

const TABLE_COLS = (casting: boolean) => (casting ? '44px 40px minmax(0, 1fr) 62px 66px 96px' : '44px 40px minmax(0, 1fr)')
