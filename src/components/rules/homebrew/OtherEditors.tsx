// path: src/components/rules/homebrew/OtherEditors.tsx
// The Home Brew editors for subclasses, species, backgrounds and feats. Each
// edits its entry in the rules format (shared/rules/types.ts); main cleans it
// on save (shared/rules/homebrew.ts).
import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  ABILITIES, ABILITY_NAMES,
  type Ability, type BackgroundDef, type FeatCategory, type FeatDef, type Feature, type NamedChoice, type SpeciesDef, type SpellcastingDef, type SubclassSpell,
} from '../../../../shared/rules/types'
import { FEAT_CATEGORY_NAMES, type Rules } from '../../../../shared/rules/engine'
import { featureMaps, newPartId, userFeatures, type HomebrewSubclass } from '../../../../shared/rules/homebrew'
import {
  AREA, Chips, Field, FeatureCard, GrantsEditor, Hint, LevelSelect, MUTED, NamedChoiceList, NumInput, NumberRow, ProficiencyPicker, Row, SMALL, Section, Segmented,
  FEAT_CATEGORIES, SpellPicker, castingClasses, newChoice, newFeature, profIds, skillOptions, type HbCtx,
} from './parts'

// ── Subclass ─────────────────────────────────────────────────────────────────

export const blankSubclass = (cls = ''): HomebrewSubclass => ({ id: '', name: '', class: cls, levels: {}, features: {} })

// The class levels where a class's subclasses add features: from its
// subclasses (the books'), or else from the class's own markers.
export function subclassLevelsOf(rules: Rules, classId: string): number[] {
  const cls = rules.classes.get(classId)
  if (!cls) return []
  const fromSubs = new Set<number>()
  for (const s of rules.subclasses.values()) {
    if (s.class !== classId || s.id.startsWith('custom:')) continue
    for (const [lvl, ids] of Object.entries(s.levels)) if (ids.length) fromSubs.add(Number(lvl))
  }
  if (fromSubs.size) return [...fromSubs].sort((a, b) => a - b)
  const pick = rules.ruleset.subclassChoiceFeatures[cls.id]
  return Object.entries(cls.levels)
    .filter(([, ids]) => ids.some(id => id === pick || id.endsWith(':subclass') || /:subclass-\d+$/.test(id) || cls.features[id]?.hidden))
    .map(([lvl]) => Number(lvl)).sort((a, b) => a - b)
}

export function SubclassEditor({ value: s, onChange, ctx, isNew }: { value: HomebrewSubclass; onChange: (s: HomebrewSubclass) => void; ctx: HbCtx; isNew: boolean }) {
  const set = (patch: Partial<HomebrewSubclass>) => onChange({ ...s, ...patch })
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const feats = userFeatures(s)
  const setFeats = (list: { level: number; feature: Feature }[]) => set(featureMaps(list))
  const classes = useMemo(() => [...ctx.rules.classes.values()].sort((a, b) => a.name.localeCompare(b.name)), [ctx.rules])
  const cls = ctx.rules.classes.get(s.class)
  const levels = subclassLevelsOf(ctx.rules, s.class)
  const marks = new Set(levels)
  const spells = s.spells ?? []
  const setSpells = (list: SubclassSpell[]) => set({ spells: list.length ? list : undefined })
  const casts = !!cls?.spellcasting
  // Every 2024 caster prepares; the Bard and the rest aren't "known" any more.
  const known = cls?.spellcasting?.mode === 'known' && !ctx.e24
  return (
    <div>
      <Row>
        <Field label="Name" style={{ flex: '2 1 220px' }}>
          <input className="input" autoFocus={isNew} value={s.name} placeholder="Oath of Squalls" onChange={e => set({ name: e.target.value })} style={SMALL} />
        </Field>
        <Field label="Class" style={{ flex: '1 1 200px' }}>
          <select className="input" value={s.class} onChange={e => set({ class: e.target.value })} style={SMALL}>
            <option value="">Choose a class…</option>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}{c.id.startsWith('custom:') ? ' (Home Brew)' : ''}</option>)}
          </select>
        </Field>
      </Row>
      <div style={{ marginTop: 10 }}>
        <Field label="Description (optional)">
          <textarea className="input" value={s.desc ?? ''} placeholder="What this subclass is about." onChange={e => set({ desc: e.target.value })} style={AREA} />
        </Field>
      </div>

      <Section title="Features" hint={cls && levels.length ? `${cls.name} subclasses add features at levels ${levels.join(', ')} (◆).` : undefined}
        right={<button type="button" className="btn btn-sm" onClick={() => {
          const f = newFeature()
          setFresh(x => new Set(x).add(f.id))
          const used = new Set(feats.map(x => x.level))
          setFeats([...feats, { level: levels.find(n => !used.has(n)) ?? levels[0] ?? cls?.subclassLevel ?? 3, feature: f }])
        }}><Plus size={12} /> Feature</button>}>
        {feats.length === 0 && <Hint>No features yet.</Hint>}
        {feats.map(({ level, feature }, i) => (
          <FeatureCard key={feature.id} ctx={ctx} feature={feature} level={level} marks={marks} defaultOpen={fresh.has(feature.id)}
            onLevel={n => setFeats(feats.map((x, j) => (j === i ? { ...x, level: n } : x)))}
            onChange={f => setFeats(feats.map((x, j) => (j === i ? { ...x, feature: f } : x)))}
            onRemove={() => setFeats(feats.filter((_, j) => j !== i))} />
        ))}
      </Section>

      {casts && (
        <Section title="Subclass spells" hint={known
          ? 'Always known: they don’t count against spells known. Added to the list: the player may pick them like class spells (a warlock patron’s).'
          : 'Always prepared: they don’t count against the spells prepared (domain and oath spells).'}
          right={<button type="button" className="btn btn-sm btn-ghost" onClick={() => setSpells([...spells, { classLevel: levels[0] ?? cls?.subclassLevel ?? 1, spell: '', mode: 'always' }])}><Plus size={12} /> Spell</button>}>
          {spells.map((x, i) => (
            <Row key={i} gap={6} align="center">
              <LevelSelect value={x.classLevel} marks={marks} onChange={n => setSpells(spells.map((y, j) => (j === i ? { ...y, classLevel: n } : y)))} />
              <SpellPicker single rules={ctx.rules} value={x.spell ? [x.spell] : []} placeholder="Find the spell…" onChange={v => setSpells(spells.map((y, j) => (j === i ? { ...y, spell: v[0] ?? '' } : y)))} />
              <Segmented value={x.mode} onChange={m => setSpells(spells.map((y, j) => (j === i ? { ...y, mode: m } : y)))}
                options={[{ id: 'always', label: known ? 'Always known' : 'Always prepared' }, { id: 'expanded', label: 'Added to the list' }]} />
              <button type="button" className="btn btn-sm btn-ghost" title="Remove" onClick={() => setSpells(spells.filter((_, j) => j !== i))} style={{ padding: '2px 5px' }}><Trash2 size={12} /></button>
            </Row>
          ))}
          <Field label="Can also learn spells from (optional)" hint="Like the Divine Soul: every spell on these lists counts as the class’s.">
            <Chips options={castingClasses(ctx.rules, s.class).map(k => ({ id: k.id, label: k.name }))} value={s.spellLists ?? []}
              onChange={v => set({ spellLists: v.length ? v : undefined })} />
          </Field>
        </Section>
      )}

      {cls && !casts && <SubclassCasting s={s} set={set} ctx={ctx} />}
    </div>
  )
}

// Spellcasting a subclass gives a class without any (the Eldritch Knight's).
function SubclassCasting({ s, set, ctx }: { s: HomebrewSubclass; set: (p: Partial<HomebrewSubclass>) => void; ctx: HbCtx }) {
  const sc = s.spellcasting
  const presets = useMemo(() => {
    const out: { id: string; name: string; sc: SpellcastingDef }[] = []
    for (const k of ctx.rules.classes.values()) if (k.spellcasting) out.push({ id: k.id, name: k.name, sc: k.spellcasting })
    for (const x of ctx.rules.subclasses.values()) if (x.spellcasting && x.id !== s.id) out.push({ id: x.id, name: `${x.name} (${ctx.className(x.class)})`, sc: x.spellcasting })
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [ctx, s.id])
  const setSc = (patch: Partial<SpellcastingDef>) => sc && set({ spellcasting: { ...sc, ...patch } })
  const e24 = ctx.e24
  const third = [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]
  const thirdKnown = [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13]
  return (
    <Section title="Spellcasting">
      <label style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
        <input type="checkbox" checked={!!sc} onChange={e => set({
          spellcasting: e.target.checked ? { ability: 'int', progression: 'third', mode: 'known', list: castingClasses(ctx.rules)[0]?.id, cantripsKnown: third, spellsKnown: thirdKnown } : undefined,
        })} /> This subclass casts spells (like the Eldritch Knight)
      </label>
      {sc && (
        <>
          <Row>
            <Field label="Spellcasting ability">
              <select className="input" value={sc.ability} onChange={e => setSc({ ability: e.target.value as Ability })} style={{ ...SMALL, width: 150 }}>
                {ABILITIES.map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
              </select>
            </Field>
            <Field label="Caster">
              <Segmented value={sc.progression} onChange={p => setSc({ progression: p })} options={[
                { id: 'third', label: 'Third' }, { id: 'half', label: 'Half' }, { id: 'full', label: 'Full' }, { id: 'pact', label: 'Pact Magic' },
              ]} />
            </Field>
            <Field label="Learns from the list of">
              <select className="input" value={sc.list ?? ''} onChange={e => setSc({ list: e.target.value || undefined })} style={{ ...SMALL, width: 160 }}>
                {castingClasses(ctx.rules).map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </Field>
          </Row>
          <Field label="Cantrips known" hint={
            <Row gap={6} align="center">
              <span>Copy numbers from</span>
              <select className="input" value="" style={{ ...SMALL, height: 24, width: 'auto', fontSize: 11.5 }}
                onChange={e => { const p = presets.find(x => x.id === e.target.value); if (p) setSc({ cantripsKnown: p.sc.cantripsKnown ?? Array(20).fill(0), ...(p.sc.spellsKnown ? { spellsKnown: p.sc.spellsKnown } : {}) }) }}>
                <option value="">a class…</option>
                {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Row>
          }>
            <NumberRow value={sc.cantripsKnown ?? Array(20).fill(0)} max={12} onChange={v => setSc({ cantripsKnown: v })} />
          </Field>
          <Field label={e24 ? 'Prepared spells' : 'Spells known'}>
            <NumberRow value={sc.spellsKnown ?? Array(20).fill(0)} onChange={v => setSc({ spellsKnown: v })} />
          </Field>
        </>
      )}
    </Section>
  )
}

// ── Species ──────────────────────────────────────────────────────────────────

export const blankSpecies = (): SpeciesDef => ({ id: '', name: '', speed: 30, size: 'Medium', features: [] })

const DARKVISION = 'You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light. You can’t discern color in darkness, only shades of gray.'

export function SpeciesEditor({ value: s, onChange, ctx, isNew }: { value: SpeciesDef; onChange: (s: SpeciesDef) => void; ctx: HbCtx; isNew: boolean }) {
  const R = ctx.rules.ruleset
  const set = (patch: Partial<SpeciesDef>) => onChange({ ...s, ...patch })
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const parents = useMemo(() => [...ctx.rules.species.values()].filter(x => !x.parent && x.id !== s.id).sort((a, b) => a.name.localeCompare(b.name)), [ctx.rules, s.id])
  const parent = s.parent ? ctx.rules.species.get(s.parent) : undefined
  const addTrait = (f: Feature) => { setFresh(x => new Set(x).add(f.id)); set({ features: [...s.features, f] }) }
  const bonus = s.abilityBonuses ?? {}
  return (
    <div>
      <Row>
        <Field label="Name" style={{ flex: '2 1 220px' }}>
          <input className="input" autoFocus={isNew} value={s.name} placeholder="Owlfolk" onChange={e => set({ name: e.target.value })} style={SMALL} />
        </Field>
        {(!ctx.e24 || s.parent) && <Field label="A subrace of" style={{ flex: '1 1 200px' }}>
          <select className="input" value={s.parent ?? ''} onChange={e => set({ parent: e.target.value || undefined })} style={SMALL}>
            <option value="">— none, a species of its own —</option>
            {parents.map(p => <option key={p.id} value={p.id}>{p.name}{p.id.startsWith('custom:') ? ' (Home Brew)' : ''}</option>)}
          </select>
        </Field>}
      </Row>
      <div style={{ marginTop: 10 }}>
        <Field label="Description (optional)">
          <textarea className="input" value={s.desc ?? ''} placeholder="Who they are, where they live." onChange={e => set({ desc: e.target.value })} style={AREA} />
        </Field>
      </div>
      {parent && <Hint>A subrace gets everything {parent.name} has; add only what’s on top.</Hint>}

      <Section title="Basics">
        <Row>
          <Field label="Size">
            <select className="input" value={s.size ?? ''} onChange={e => set({ size: e.target.value || undefined })} style={{ ...SMALL, width: 150 }}>
              {parent && <option value="">Same as {parent.name}</option>}
              {['Tiny', 'Small', 'Medium', 'Large'].map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <Field label={parent ? 'Speed (0 = same)' : 'Speed (feet)'}>
            <NumInput value={s.speed ?? 0} min={0} max={120} width={80} onChange={n => set({ speed: n || undefined })} />
          </Field>
        </Row>
        {ctx.e24 && <Hint>Ability scores come from the background, and everyone knows Common and two more languages.</Hint>}
        {!ctx.e24 && <Field label="Ability score increases" hint="Fixed ones. For “choose any two”, add the trait below.">
          <Row gap={8} align="center">
            {ABILITIES.map(a => (
              <label key={a} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
                {ABILITY_NAMES[a].slice(0, 3)}
                <NumInput value={bonus[a] ?? 0} min={-4} max={4} width={52} onChange={n => {
                  const next = { ...bonus, [a]: n }
                  if (!n) delete next[a]
                  set({ abilityBonuses: Object.keys(next).length ? next : undefined })
                }} />
              </label>
            ))}
          </Row>
        </Field>}
        {!ctx.e24 && <Field label="Languages">
          <ProficiencyPicker ruleset={R} kinds={['language']} value={s.languages ?? []} onChange={v => set({ languages: v.length ? v : undefined })} />
        </Field>}
      </Section>

      <Section title="Traits" right={<button type="button" className="btn btn-sm" onClick={() => addTrait(newFeature())}><Plus size={12} /> Trait</button>}>
        <Row gap={6}>
          <span style={{ fontSize: 11.5, color: MUTED }}>Quick add:</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => addTrait({ ...newFeature('Darkvision'), desc: ctx.e24 ? 'You have Darkvision with a range of 60 feet.' : DARKVISION })}>Darkvision</button>
          {ctx.e24 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => addTrait({ ...newFeature('Versatile'), desc: 'You gain an Origin feat of your choice.', choice: { kind: 'feat', pick: 1, category: 'origin' } })}>Origin feat</button>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => addTrait({ ...newFeature('Ability Score Increase'), desc: 'Two different ability scores of your choice each increase by 1.', choice: { kind: 'abilityBonus', pick: 2, amount: 1 } })}>Choose ability increases</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => addTrait({ ...newFeature('Extra Language'), desc: 'You can speak, read, and write one extra language of your choice.', choice: { kind: 'proficiency', pick: 1 } })}>Extra language</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => addTrait({ ...newFeature('Skill Versatility'), desc: 'You gain proficiency in one skill of your choice.', choice: { kind: 'skill', pick: 1 } })}>Skill of choice</button>
        </Row>
        {s.features.map((f, i) => (
          <FeatureCard key={f.id} ctx={ctx} feature={f} defaultOpen={fresh.has(f.id)}
            onChange={nf => set({ features: s.features.map((x, j) => (j === i ? nf : x)) })}
            onRemove={() => set({ features: s.features.filter((_, j) => j !== i) })} />
        ))}
        {!s.features.length && <Hint>No traits yet.</Hint>}
      </Section>
    </div>
  )
}

// ── Background ───────────────────────────────────────────────────────────────

export const blankBackground = (e24 = false): BackgroundDef => ({ id: '', name: '', proficiencies: [], ...(e24 ? { abilities: [] } : { feature: { name: '', desc: '' } }) })

export function BackgroundEditor({ value: b, onChange, ctx, isNew }: { value: BackgroundDef; onChange: (b: BackgroundDef) => void; ctx: HbCtx; isNew: boolean }) {
  const R = ctx.rules.ruleset
  const set = (patch: Partial<BackgroundDef>) => onChange({ ...b, ...patch })
  const skills = b.proficiencies.filter(p => p.startsWith('skill:')).map(p => p.slice(6))
  const others = b.proficiencies.filter(p => !p.startsWith('skill:'))
  const tools = profIds(R, 'tool')
  const feature = b.feature ?? { name: '', desc: '' }
  // 2024: its Origin feat, and that feat's own choice if it has one (Magic
  // Initiate: which list).
  const origin = useMemo(() => [...ctx.rules.feats.values()].filter(f => f.category === 'origin' || f.id === b.feat?.id).sort((x, y) => x.name.localeCompare(y.name)), [ctx.rules, b.feat?.id])
  const feat = b.feat ? ctx.rules.feats.get(b.feat.id) : undefined
  const featOptions = feat?.choice?.kind === 'option' ? feat.choice.options ?? [] : []
  return (
    <div>
      <Field label="Name">
        <input className="input" autoFocus={isNew} value={b.name} placeholder="Storm Chaser" onChange={e => set({ name: e.target.value })} style={{ ...SMALL, maxWidth: 360 }} />
      </Field>
      <div style={{ marginTop: 10 }}>
        <Field label="Description (optional)">
          <textarea className="input" value={b.desc ?? ''}  placeholder={ctx.e24 ? 'Who they were before adventuring, and the equipment they start with.' : 'Who they were before adventuring. Suggested traits, ideals, bonds and flaws can go here too.'} onChange={e => set({ desc: e.target.value })} style={AREA} />
        </Field>
      </div>

      {ctx.e24 && (
        <Section title="Abilities and feat">
          <Field label="Ability scores" hint="Three of them. The player raises one by 2 and another by 1, or all three by 1.">
            <Chips options={ABILITIES.map(a => ({ id: a, label: ABILITY_NAMES[a] }))} value={b.abilities ?? []} disabled={() => (b.abilities?.length ?? 0) >= 3}
              onChange={v => set({ abilities: v as Ability[] })} />
          </Field>
          <Row>
            <Field label="Origin feat">
              <select className="input" value={b.feat?.id ?? ''} onChange={e => set({ feat: e.target.value ? { id: e.target.value } : undefined })} style={{ ...SMALL, width: 220 }}>
                <option value="">Choose a feat…</option>
                {origin.map(f => <option key={f.id} value={f.id}>{f.name}{f.id.startsWith('custom:') ? ' (Home Brew)' : ''}</option>)}
              </select>
            </Field>
            {featOptions.length > 0 && (
              <Field label="Which one">
                <select className="input" value={b.feat?.option ?? ''} onChange={e => set({ feat: { id: b.feat!.id, ...(e.target.value ? { option: e.target.value } : {}) } })} style={{ ...SMALL, width: 200 }}>
                  <option value="">The player chooses</option>
                  {featOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
          </Row>
        </Section>
      )}

      <Section title="Proficiencies">
        <Field label="Skills">
          <Chips options={skillOptions(R)} value={skills} onChange={v => set({ proficiencies: [...v.map(x => `skill:${x}`), ...others] })} />
        </Field>
        <Field label="Tools and languages">
          <ProficiencyPicker ruleset={R} kinds={['tool', 'language', 'weapon', 'armor']} value={others} onChange={v => set({ proficiencies: [...skills.map(x => `skill:${x}`), ...v] })} />
        </Field>
      </Section>

      <Section title="Choices" hint="What the player picks: languages, a tool, a skill.">
        <NamedChoiceList ctx={ctx} choices={b.choices ?? []} onChange={c => set({ choices: c.length ? c : undefined })}
          kinds={['proficiency', 'skill', 'option']}
          quick={[
            { label: 'Languages of choice', make: (): NamedChoice => ({ id: newPartId('c'), name: 'Languages', kind: 'proficiency', pick: 2 }) },
            { label: 'Tool of choice', make: (): NamedChoice => ({ id: newPartId('c'), name: 'Tool', kind: 'proficiency', pick: 1, from: tools }) },
            { label: 'Skill of choice', make: (): NamedChoice => ({ id: newPartId('c'), name: 'Skill', kind: 'skill', pick: 1 }) },
          ]} />
      </Section>

      {!ctx.e24 && <Section title="Background feature">
        <Field label="Name">
          <input className="input" value={feature.name} placeholder="Weather Eye" onChange={e => set({ feature: { ...feature, name: e.target.value } })} style={{ ...SMALL, maxWidth: 360 }} />
        </Field>
        <Field label="What it does">
          <textarea className="input" value={feature.desc} onChange={e => set({ feature: { ...feature, desc: e.target.value } })} style={{ ...AREA, minHeight: 80 }} />
        </Field>
      </Section>}
    </div>
  )
}

// ── Feat ─────────────────────────────────────────────────────────────────────

export const blankFeat = (e24 = false): FeatDef => ({ id: '', name: '', desc: '', ...(e24 ? { category: 'general', prereq: { level: 4 } } : {}) })

// What each 2024 category asks of everyone who takes one.
const CATEGORY_PREREQ: Record<FeatCategory, FeatDef['prereq']> = {
  origin: {}, general: { level: 4 }, 'fighting-style': { feature: 'Fighting Style' }, 'epic-boon': { level: 19 },
}

export function FeatEditor({ value: f, onChange, ctx, isNew }: { value: FeatDef; onChange: (f: FeatDef) => void; ctx: HbCtx; isNew: boolean }) {
  const R = ctx.rules.ruleset
  const set = (patch: Partial<FeatDef>) => onChange({ ...f, ...patch })
  const p = f.prereq ?? {}
  const setP = (patch: Partial<NonNullable<FeatDef['prereq']>>) => {
    const next: NonNullable<FeatDef['prereq']> = { ...p, ...patch }
    for (const k of Object.keys(next) as (keyof typeof next)[]) {
      const v = next[k]
      if (v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) delete next[k]
    }
    set({ prereq: Object.keys(next).length ? next : undefined })
  }
  const mode: 'all' | 'any' = p.anyAbilities ? 'any' : 'all'
  const scores = (mode === 'any' ? p.anyAbilities : p.abilities) ?? {}
  const abilities = Object.keys(scores) as Ability[]
  const min = Object.values(scores)[0] ?? 13
  const setScores = (list: Ability[], n: number, m: 'all' | 'any') => {
    const obj = list.length ? Object.fromEntries(list.map(a => [a, n])) : undefined
    setP(m === 'any' ? { anyAbilities: obj, abilities: undefined } : { abilities: obj, anyAbilities: undefined })
  }
  const species = useMemo(() => [...ctx.rules.species.values()].filter(x => !x.parent).sort((a, b) => a.name.localeCompare(b.name)), [ctx.rules])
  return (
    <div>
      <Row>
        <Field label="Name" style={{ flex: '1 1 220px' }}>
          <input className="input" autoFocus={isNew} value={f.name} placeholder="Thunderous" onChange={e => set({ name: e.target.value })} style={SMALL} />
        </Field>
        <Field label="One-line gist (optional)" style={{ flex: '2 1 300px' }}>
          <input className="input" value={f.summary ?? ''} placeholder="Shout a thunderclap as a reaction." onChange={e => set({ summary: e.target.value || undefined })} style={SMALL} />
        </Field>
      </Row>
      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Field label="Rules text">
          <textarea className="input" value={f.desc} placeholder="You gain the following benefits: …" onChange={e => set({ desc: e.target.value })} style={{ ...AREA, minHeight: 100 }} />
        </Field>
        {ctx.e24 && (
          <Field label="Category" hint="Decides when it’s offered: an Origin feat comes with a background, a Fighting Style feat with the class feature.">
            <Segmented value={f.category ?? 'general'} options={FEAT_CATEGORIES.map(c => ({ id: c, label: FEAT_CATEGORY_NAMES[c] }))}
              onChange={c => {
                const { level: _l, feature: _f, ...rest } = p
                const next = { ...rest, ...CATEGORY_PREREQ[c] }
                set({ category: c, prereq: Object.keys(next).length ? next : undefined })
              }} />
          </Field>
        )}
        <label style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={!!f.repeatable} onChange={e => set({ repeatable: e.target.checked || undefined })} /> Can be taken more than once
        </label>
      </div>

      <Section title="Prerequisites" hint="Optional. The builder greys the feat out for characters who don’t meet them.">
        <Field label="Ability scores">
          <Row gap={6} align="center">
            <Segmented options={[{ id: 'all', label: 'All of' }, { id: 'any', label: 'Any one of' }]} value={mode} onChange={m => setScores(abilities, min, m as 'all' | 'any')} />
            <Chips options={ABILITIES.map(a => ({ id: a, label: ABILITY_NAMES[a] }))} value={abilities} onChange={v => setScores(v as Ability[], min, mode)} />
            <span style={{ fontSize: 12, color: MUTED }}>at least</span>
            <NumInput value={min} min={1} max={30} width={56} onChange={n => setScores(abilities, n, mode)} />
          </Row>
        </Field>
        <Row>
          {ctx.e24 && <Field label="Character level"><NumInput value={p.level ?? 1} min={1} max={20} width={64} onChange={n => setP({ level: n > 1 ? n : undefined })} /></Field>}
          <Field label="Spellcasting">
            <select className="input" value={p.spellcasting === true ? 'any' : p.spellcasting === 'class' ? 'class' : ''} style={{ ...SMALL, width: 260 }}
              onChange={e => setP({ spellcasting: e.target.value === 'any' ? true : e.target.value === 'class' ? 'class' : undefined })}>
              <option value="">Not needed</option>
              <option value="any">Can cast at least one spell</option>
              <option value="class">Has a class’s Spellcasting or Pact Magic</option>
            </select>
          </Field>
          <Field label="Proficiency (any one)" style={{ flex: 1 }}>
            <ProficiencyPicker ruleset={R} kinds={['armor', 'weapon', 'tool', 'skill']} value={p.proficiency ?? []} onChange={v => setP({ proficiency: v })} />
          </Field>
        </Row>
        <Field label="Species (any one)">
          <Chips options={species.map(x => ({ id: x.id, label: x.name }))} value={p.species ?? []} onChange={v => setP({ species: v })} />
        </Field>
        <Field label="Anything else" hint="Shown to players, not checked.">
          <input className="input" value={p.text ?? ''} placeholder="Must have survived a lightning strike" onChange={e => setP({ text: e.target.value })} style={SMALL} />
        </Field>
      </Section>

      <Section title="In the character builder" hint="Optional: text alone is fine; these let the builder count it.">
        <Field label="It gives">
          <GrantsEditor ctx={ctx} grants={f.grants ?? []} onChange={g => set({ grants: g.length ? g : undefined })} />
        </Field>
        <Field label="Choices">
          <NamedChoiceList ctx={ctx} choices={f.choices ?? []} onChange={c => set({ choices: c.length ? c : undefined })}
            quick={[{ label: '+1 to an ability', make: (): NamedChoice => ({ ...newChoice('abilityBonus'), id: newPartId('c'), name: 'Ability Score Increase', ...(f.category === 'epic-boon' ? { max: 30 } : {}) }) }]} />
        </Field>
      </Section>
    </div>
  )
}

