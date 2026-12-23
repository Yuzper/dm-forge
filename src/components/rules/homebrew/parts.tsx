// path: src/components/rules/homebrew/parts.tsx
// The building blocks the Home Brew editors share: sections, chip pickers,
// proficiency and spell pickers, the 20-level number row, and the feature card
// with its builder mechanics (grants and one choice). They edit the rules
// format directly (shared/rules/types.ts); main cleans it again on save
// (shared/rules/homebrew.ts cleanHomebrew).
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Plus, Trash2, ChevronDown, ChevronRight, X, Search } from 'lucide-react'
import { FEAT_CATEGORY_NAMES, type Rules } from '../../../../shared/rules/engine'
import {
  ABILITIES, ABILITY_NAMES,
  type Ability, type Choice, type ChoiceKind, type FeatCategory, type Feature, type Grant, type NamedChoice, type Option, type RulesetDef, type SpellDef,
} from '../../../../shared/rules/types'
import { newPartId } from '../../../../shared/rules/homebrew'

export const MUTED = 'var(--text-muted)'
export const DANGER = 'var(--danger, #c0432f)'
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`
export const ABBR: Record<Ability, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' }
export const local = (id: string) => id.slice(id.indexOf(':') + 1)
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// What every editor needs: the campaign's rules as they stand (classes,
// species, spells to pick from), a class's display name, and whether it plays
// the 2024 rules.
export interface HbCtx { rules: Rules; className: (id: string) => string; e24: boolean }

export const FEAT_CATEGORIES = Object.keys(FEAT_CATEGORY_NAMES) as FeatCategory[]

// Inputs a size smaller than the app's default, for the dense editor.
export const SMALL: CSSProperties = { height: 30, padding: '4px 8px', fontSize: 12.5 }
export const AREA: CSSProperties = { minHeight: 64, padding: '6px 8px', fontSize: 12.5, lineHeight: 1.5 }

export const chipStyle = (on: boolean, disabled = false): CSSProperties => ({
  height: 24, padding: '0 9px', fontSize: 11.5, borderRadius: 99, cursor: disabled ? 'default' : 'pointer', whiteSpace: 'nowrap',
  border: `1px solid ${on ? 'color-mix(in srgb, var(--gold) 55%, transparent)' : 'var(--border)'}`,
  background: on ? 'color-mix(in srgb, var(--gold) 16%, transparent)' : 'transparent',
  color: on ? 'var(--gold)' : disabled ? MUTED : 'var(--text-secondary)', opacity: disabled ? 0.5 : 1,
})

export function Section({ title, hint, right, children }: { title: string; hint?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>{title}</span>
        {hint && <span style={{ fontSize: 11.5, color: MUTED }}>{hint}</span>}
        <span style={{ flex: 1 }} />
        {right}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{children}</div>
    </div>
  )
}

export function Row({ children, gap = 10, align = 'flex-end' }: { children: ReactNode; gap?: number; align?: CSSProperties['alignItems'] }) {
  return <div style={{ display: 'flex', gap, flexWrap: 'wrap', alignItems: align }}>{children}</div>
}

export function Field({ label, hint, children, style }: { label: string; hint?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="input-group" style={{ gap: 4, ...style }}>
      <label className="input-label" style={{ fontSize: 10.5 }}>{label}</label>
      {children}
      {hint && <div style={{ fontSize: 11, color: MUTED, lineHeight: 1.4 }}>{hint}</div>}
    </div>
  )
}

export const Hint = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 11.5, color: MUTED, lineHeight: 1.45 }}>{children}</div>

export function Chips<T extends string | number>({ options, value, onChange, single, disabled }: {
  options: { id: T; label: string; title?: string }[]; value: T[]; onChange: (v: T[]) => void; single?: boolean; disabled?: (id: T) => boolean
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
      {options.map(o => {
        const on = value.includes(o.id)
        const off = !on && !!disabled?.(o.id)
        return (
          <button type="button" key={String(o.id)} title={o.title} disabled={off} style={chipStyle(on, off)}
            onClick={() => onChange(on ? value.filter(x => x !== o.id) : single ? [o.id] : [...value, o.id])}>{o.label}</button>
        )
      })}
    </div>
  )
}

export function Segmented<T extends string | number>({ options, value, onChange }: { options: { id: T; label: string; title?: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden', flexWrap: 'wrap' }}>
      {options.map(o => (
        <button type="button" key={String(o.id)} title={o.title} onClick={() => onChange(o.id)} className={value === o.id ? '' : 'hover-bg'}
          style={{ height: 28, padding: '0 11px', fontSize: 12, border: 'none', cursor: 'pointer',
            background: value === o.id ? 'color-mix(in srgb, var(--gold) 16%, transparent)' : 'transparent',
            color: value === o.id ? 'var(--gold)' : 'var(--text-secondary)' }}>{o.label}</button>
      ))}
    </div>
  )
}

export function NumInput({ value, onChange, min, max, width = 64, title }: { value: number | undefined; onChange: (n: number) => void; min?: number; max?: number; width?: number; title?: string }) {
  return (
    <input className="input" type="number" title={title} value={value ?? ''} min={min} max={max}
      onChange={e => {
        const n = Math.floor(Number(e.target.value))
        onChange(Number.isFinite(n) ? Math.min(max ?? n, Math.max(min ?? n, n)) : (min ?? 0))
      }}
      style={{ ...SMALL, width }} />
  )
}

export const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1)

export function LevelSelect({ value, onChange, marks, width = 76 }: { value: number; onChange: (n: number) => void; marks?: Set<number>; width?: number }) {
  return (
    <select className="input" value={value} onChange={e => onChange(Number(e.target.value))} style={{ ...SMALL, width }} title="Class level">
      {LEVELS.map(n => <option key={n} value={n}>Lv {n}{marks?.has(n) ? ' ◆' : ''}</option>)}
    </select>
  )
}

// Class levels 1–20 as small toggles (Ability Score Improvement levels).
export function LevelChips({ value, onChange, min = 1 }: { value: number[]; onChange: (v: number[]) => void; min?: number }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {LEVELS.map(n => {
        const on = value.includes(n), off = n < min
        return (
          <button type="button" key={n} disabled={off} style={{ ...chipStyle(on, off), width: 30, padding: 0, borderRadius: 6 }}
            onClick={() => onChange(on ? value.filter(x => x !== n) : [...value, n].sort((a, b) => a - b))}>{n}</button>
        )
      })}
    </div>
  )
}

// A number for each class level, 1 to 20 (cantrips known, a counter).
export function NumberRow({ value, onChange, max = 40, readOnly }: { value: (number | string)[]; onChange?: (v: number[]) => void; max?: number; readOnly?: boolean }) {
  const cell: CSSProperties = { width: '100%', height: 26, padding: 0, textAlign: 'center', fontSize: 12 }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(20, minmax(0, 1fr))', gap: 3 }}>
      {LEVELS.map(n => (
        <div key={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <span style={{ fontSize: 9.5, color: MUTED }}>{n}</span>
          {readOnly
            ? <span style={{ ...cell, lineHeight: '26px', color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap' }}>{value[n - 1] || '–'}</span>
            : <input className="input" value={value[n - 1] ?? 0} style={cell}
                onChange={e => {
                  const next = LEVELS.map(i => Number(value[i - 1]) || 0)
                  next[n - 1] = Math.min(max, Math.max(0, Math.floor(Number(e.target.value)) || 0))
                  onChange?.(next)
                }} />}
        </div>
      ))}
    </div>
  )
}

// ── Proficiencies ────────────────────────────────────────────────────────────

export type ProfKind = 'armor' | 'weapon' | 'tool' | 'language' | 'skill' | 'save'
const PROF_GROUPS: Record<ProfKind, string> = { armor: 'Armor', weapon: 'Weapons', tool: 'Tools and instruments', language: 'Languages', skill: 'Skills', save: 'Saving throws' }

export const profName = (ruleset: RulesetDef, id: string) => ruleset.proficiencyNames[id] ?? cap(local(id).replace(/-/g, ' '))

export function profIds(ruleset: RulesetDef, kind: ProfKind): string[] {
  const ids = new Set(Object.keys(ruleset.proficiencyNames).filter(id => id.startsWith(`${kind}:`)))
  if (kind === 'skill') for (const s of ruleset.skills) ids.add(`skill:${s.id}`)
  if (kind === 'language') for (const l of ruleset.languages) ids.add(`language:${l.id}`)
  if (kind === 'save') for (const a of ABILITIES) ids.add(`save:${a}`)
  return [...ids].sort((a, b) => profName(ruleset, a).localeCompare(profName(ruleset, b)))
}

// The chosen proficiencies as chips, and a menu to add one.
export function ProficiencyPicker({ value, onChange, kinds, ruleset, hide = [], placeholder = 'Add…', single }: {
  value: string[]; onChange: (v: string[]) => void; kinds: ProfKind[]; ruleset: RulesetDef; hide?: string[]; placeholder?: string; single?: boolean
}) {
  const shown = value.filter(id => !hide.includes(id))
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
      {shown.map(id => (
        <span key={id} style={{ ...chipStyle(true), display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'default' }}>
          {profName(ruleset, id)}
          <X size={11} style={{ cursor: 'pointer' }} onClick={() => onChange(value.filter(x => x !== id))} />
        </span>
      ))}
      {(!single || !shown.length) && (
        <select className="input" value="" onChange={e => e.target.value && onChange(single ? [e.target.value] : [...value, e.target.value])}
          style={{ ...SMALL, height: 26, width: 'auto', minWidth: 120, fontSize: 12 }}>
          <option value="">{placeholder}</option>
          {kinds.map(k => (
            <optgroup key={k} label={PROF_GROUPS[k]}>
              {profIds(ruleset, k).filter(id => !value.includes(id) && !hide.includes(id)).map(id => <option key={id} value={id}>{profName(ruleset, id)}</option>)}
            </optgroup>
          ))}
        </select>
      )}
    </div>
  )
}

export const skillOptions = (ruleset: RulesetDef) => [...ruleset.skills].sort((a, b) => a.name.localeCompare(b.name)).map(s => ({ id: s.id, label: s.name }))

// ── Spells ───────────────────────────────────────────────────────────────────

const levelWord = (n: number, rules: Rules) => (n === 0 ? 'cantrip' : rules.ruleset.edition === '2024' ? `level ${n}` : ordinal(n))

// Picked spells as chips, and a search box to add more (spells in play).
export function SpellPicker({ value, onChange, rules, single, placeholder = 'Search spells to add…', filter }: {
  value: string[]; onChange: (v: string[]) => void; rules: Rules; single?: boolean; placeholder?: string; filter?: (s: SpellDef) => boolean
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const all = useMemo(() => [...rules.spells.values()].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [rules])
  const needle = q.trim().toLowerCase()
  const hits = needle ? all.filter(s => !value.includes(s.id) && (!filter || filter(s)) && s.name.toLowerCase().includes(needle)).slice(0, 12) : []
  const name = (id: string) => { const s = rules.spells.get(id); return s ? `${s.name} (${levelWord(s.level, rules)})` : `${local(id)} (not in play)` }
  const add = (id: string) => { onChange(single ? [id] : [...value, id]); setQ('') }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
      {value.map(id => (
        <span key={id} style={{ ...chipStyle(true), display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'default', color: rules.spells.has(id) ? 'var(--gold)' : MUTED }}>
          {name(id)}
          <X size={11} style={{ cursor: 'pointer' }} onClick={() => onChange(value.filter(x => x !== id))} />
        </span>
      ))}
      {(!single || !value.length) && (
        <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 160, maxWidth: 280 }}>
          <Search size={12} style={{ position: 'absolute', left: 8, top: 8, color: MUTED }} />
          <input className="input" value={q} placeholder={placeholder} style={{ ...SMALL, height: 28, paddingLeft: 26 }}
            onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={e => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); add(hits[0].id) } }} />
          {open && hits.length > 0 && (
            <div style={{ position: 'absolute', zIndex: 5, top: 30, left: 0, right: 0, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-lg)', maxHeight: 240, overflowY: 'auto' }}>
              {hits.map(s => (
                <div key={s.id} className="hover-bg" onMouseDown={e => { e.preventDefault(); add(s.id) }}
                  style={{ padding: '5px 9px', fontSize: 12.5, cursor: 'pointer', display: 'flex', gap: 8 }}>
                  <span style={{ flex: 1 }}>{s.name}</span><span style={{ color: MUTED, fontSize: 11 }}>{levelWord(s.level, rules)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Classes that cast spells, for "learns from the X list" pickers.
export function castingClasses(rules: Rules, exclude?: string): { id: string; name: string }[] {
  const subs = [...rules.subclasses.values()].filter(s => s.spellcasting).map(s => s.class)
  return [...rules.classes.values()]
    .filter(c => (c.spellcasting || subs.includes(c.id)) && c.id !== exclude)
    .map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name))
}

// ── Grants ───────────────────────────────────────────────────────────────────

const GRANT_LABELS: Record<Grant['type'], string> = {
  action: 'Something to do in play (cheat sheet)',
  resource: 'Limited uses (a pool)',
  proficiency: 'Proficiency',
  ability: 'Ability score increase',
  hpPerLevel: 'Extra hit points per level',
  hp: 'Extra hit points, once',
  speed: 'More speed',
  castingAbility: 'The ability its spells are cast with',
  spell: 'A spell they always know',
  extraAttack: 'Extra Attack',
  halfProficiency: 'Half proficiency on other checks',
}
const ECONOMY_LABELS: [string, string][] = [['action', 'Action'], ['bonus', 'Bonus action'], ['reaction', 'Reaction'], ['other', 'Other / free']]

function newGrant(type: Grant['type']): Grant {
  switch (type) {
    case 'action': return { type, economy: 'action', summary: '' }
    case 'resource': return { type, name: '', max: '{prof}', per: 'long rest' }
    case 'proficiency': return { type, value: '' }
    case 'ability': return { type, ability: 'str', amount: 1 }
    case 'hpPerLevel': return { type, value: 1 }
    case 'hp': return { type, value: 10 }
    case 'speed': return { type, value: 10 }
    case 'castingAbility': return { type, ability: 'cha' }
    case 'spell': return { type, spell: '' }
    case 'extraAttack': return { type, attacks: 2 }
    case 'halfProficiency': return { type }
  }
}

const TEMPLATE_HINT = 'Numbers can grow: {prof} proficiency bonus, {mod:wis} a modifier, {level:<class>} that class’s level, {level} character level, {counter:<name>} a class’s scaling number. + − * work too.'

export function GrantsEditor({ grants, onChange, ctx }: { grants: Grant[]; onChange: (g: Grant[]) => void; ctx: HbCtx }) {
  const R = ctx.rules.ruleset
  const set = (i: number, g: Grant) => onChange(grants.map((x, j) => (j === i ? g : x)))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {grants.map((g, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-base)' }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={{ fontSize: 11, color: MUTED }}>{GRANT_LABELS[g.type]}</span>
            {g.type === 'action' && (
              <Row gap={6}>
                <select className="input" value={g.economy} onChange={e => set(i, { ...g, economy: e.target.value as typeof g.economy })} style={{ ...SMALL, width: 130 }}>
                  {ECONOMY_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <input className="input" placeholder="What it does, in a line" value={g.summary ?? ''} onChange={e => set(i, { ...g, summary: e.target.value })} style={{ ...SMALL, flex: '2 1 220px', width: 'auto' }} />
                <input className="input" placeholder="Uses (1/short rest, {prof}/long rest)" value={g.uses ?? ''} onChange={e => set(i, { ...g, uses: e.target.value })} style={{ ...SMALL, flex: '1 1 150px', width: 'auto' }} />
                <input className="input" placeholder="Name if not the feature’s" value={g.name ?? ''} onChange={e => set(i, { ...g, name: e.target.value })} style={{ ...SMALL, flex: '1 1 140px', width: 'auto' }} />
              </Row>
            )}
            {g.type === 'resource' && (
              <>
                <Row gap={6}>
                  <input className="input" placeholder="Name (Storm surges)" value={g.name} onChange={e => set(i, { ...g, name: e.target.value })} style={{ ...SMALL, flex: '2 1 160px', width: 'auto' }} />
                  <input className="input" placeholder="How many ({prof}, {level:warden}*5)" value={g.max} onChange={e => set(i, { ...g, max: e.target.value })} style={{ ...SMALL, flex: '2 1 160px', width: 'auto' }} />
                  <select className="input" value={g.per ?? ''} onChange={e => set(i, { ...g, per: e.target.value || undefined })} style={{ ...SMALL, width: 130 }}>
                    <option value="long rest">per long rest</option>
                    <option value="short rest">per short rest</option>
                    <option value="dawn">at dawn</option>
                    <option value="">never comes back</option>
                  </select>
                  <input className="input" placeholder="Unit (hit points)" value={g.unit ?? ''} onChange={e => set(i, { ...g, unit: e.target.value })} style={{ ...SMALL, flex: '1 1 110px', width: 'auto' }} />
                </Row>
                <Hint>{TEMPLATE_HINT}</Hint>
              </>
            )}
            {g.type === 'proficiency' && (
              <ProficiencyPicker single value={g.value ? [g.value] : []} onChange={v => set(i, { ...g, value: v[0] ?? '' })} ruleset={R}
                kinds={['skill', 'save', 'armor', 'weapon', 'tool', 'language']} placeholder="Choose…" />
            )}
            {g.type === 'ability' && (
              <Row gap={6} align="center">
                <select className="input" value={g.ability} onChange={e => set(i, { ...g, ability: e.target.value as Ability })} style={{ ...SMALL, width: 140 }}>
                  {ABILITIES.map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
                </select>
                <span style={{ fontSize: 12, color: MUTED }}>by</span>
                <NumInput value={g.amount} min={-4} max={4} onChange={n => set(i, { ...g, amount: n })} width={60} />
              </Row>
            )}
            {g.type === 'hpPerLevel' && (
              <Row gap={6} align="center"><NumInput value={g.value} min={1} max={10} onChange={n => set(i, { ...g, value: n })} /><span style={{ fontSize: 12, color: MUTED }}>more hit points at every level (Dwarven Toughness: 1)</span></Row>
            )}
            {(g.type === 'hp' || g.type === 'speed') && (
              <Row gap={6} align="center">
                <span style={{ fontSize: 12, color: MUTED }}>+</span>
                <NumInput value={g.value} min={g.type === 'hp' ? 1 : 5} max={g.type === 'hp' ? 200 : 120} onChange={n => set(i, { ...g, value: n })} width={70} />
                <span style={{ fontSize: 12, color: MUTED }}>{g.type === 'hp' ? 'to the hit point maximum' : 'feet of speed'}</span>
              </Row>
            )}
            {g.type === 'castingAbility' && (
              <select className="input" value={g.ability} onChange={e => set(i, { ...g, ability: e.target.value as Ability })} style={{ ...SMALL, width: 140 }}>
                {ABILITIES.map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
              </select>
            )}
            {g.type === 'extraAttack' && (
              <Row gap={6} align="center"><span style={{ fontSize: 12, color: MUTED }}>Attacks per Attack action:</span><NumInput value={g.attacks} min={2} max={5} onChange={n => set(i, { ...g, attacks: n })} /></Row>
            )}
            {g.type === 'spell' && (
              <Row gap={6} align="center">
                <SpellPicker single rules={ctx.rules} value={g.spell ? [g.spell] : []} onChange={v => set(i, { ...g, spell: v[0] ?? '' })} placeholder="Find the spell…" />
                <input className="input" placeholder="How (1/long rest, ritual only)" value={g.note ?? ''} onChange={e => set(i, { ...g, note: e.target.value })} style={{ ...SMALL, flex: '1 1 160px', width: 'auto' }} />
                <span style={{ fontSize: 11.5, color: MUTED }}>from character level</span>
                <NumInput value={g.minLevel ?? 1} min={1} max={20} onChange={n => set(i, { ...g, minLevel: n > 1 ? n : undefined })} width={56} />
              </Row>
            )}
            {g.type === 'halfProficiency' && <Hint>Adds half the proficiency bonus to ability checks that don’t already use it (Jack of All Trades).</Hint>}
          </div>
          <button type="button" className="btn btn-sm btn-ghost" title="Remove" onClick={() => onChange(grants.filter((_, j) => j !== i))} style={{ padding: '2px 5px' }}><Trash2 size={12} /></button>
        </div>
      ))}
      <select className="input" value="" onChange={e => e.target.value && onChange([...grants, newGrant(e.target.value as Grant['type'])])}
        style={{ ...SMALL, height: 28, width: 'auto', alignSelf: 'flex-start', fontSize: 12 }}>
        <option value="">＋ It gives…</option>
        {(Object.keys(GRANT_LABELS) as Grant['type'][]).map(t => <option key={t} value={t}>{GRANT_LABELS[t]}</option>)}
      </select>
    </div>
  )
}

// ── Choices ──────────────────────────────────────────────────────────────────

const CHOICE_LABELS: Record<ChoiceKind, string> = {
  option: 'One of the options you write',
  skill: 'Skill proficiencies',
  expertise: 'Expertise',
  proficiency: 'Languages, tools or weapons',
  abilityBonus: 'Ability score increase',
  spell: 'Spells',
  feat: 'A feat',
  asi: 'Ability Score Improvement or a feat',
}

export function newChoice(kind: ChoiceKind): Choice {
  if (kind === 'option') return { kind, pick: 1, options: [{ id: newPartId('o'), name: '', desc: '' }] }
  if (kind === 'abilityBonus') return { kind, pick: 1, amount: 1 }
  if (kind === 'spell') return { kind, pick: 1, filter: { level: 0 } }
  return { kind, pick: kind === 'skill' || kind === 'expertise' ? 2 : 1 }
}

export function ChoiceEditor({ choice, onChange, ctx, kinds }: { choice: Choice; onChange: (c: Choice) => void; ctx: HbCtx; kinds?: ChoiceKind[] }) {
  const R = ctx.rules.ruleset
  const set = (patch: Partial<Choice>) => onChange({ ...choice, ...patch })
  const list = kinds ?? (Object.keys(CHOICE_LABELS) as ChoiceKind[])
  const options = choice.options ?? []
  // Options taken from another feature's list (Weapon Mastery): nothing to write.
  const borrowed = choice.optionsFrom ? featureName(ctx.rules, choice.optionsFrom) : null
  const setOption = (i: number, o: Option) => set({ options: options.map((x, j) => (j === i ? o : x)) })
  const f = choice.filter ?? {}
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <Row gap={6} align="center">
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>The player picks</span>
        {choice.kind !== 'asi' && choice.kind !== 'feat' && <NumInput value={choice.pick} min={1} max={20} width={56} onChange={n => set({ pick: n })} />}
        <select className="input" value={choice.kind} onChange={e => onChange({ ...newChoice(e.target.value as ChoiceKind), pick: choice.pick })} style={{ ...SMALL, width: 'auto' }}>
          {list.map(k => <option key={k} value={k}>{CHOICE_LABELS[k]}</option>)}
        </select>
        {choice.kind === 'abilityBonus' && <><span style={{ fontSize: 12, color: MUTED }}>each +</span><NumInput value={choice.amount ?? 1} min={1} max={4} width={52} onChange={n => set({ amount: n })} /></>}
      </Row>
      {choice.kind === 'option' && borrowed && <Hint>From the {borrowed} list.</Hint>}
      {choice.kind === 'option' && !borrowed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingLeft: 10, borderLeft: '2px solid var(--border)' }}>
          {options.map((o, i) => (
            <div key={o.id} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <input className="input" placeholder={`Option ${i + 1} name`} value={o.name} onChange={e => setOption(i, { ...o, name: e.target.value })} style={SMALL} />
                <textarea className="input" placeholder="What it does" value={o.desc} onChange={e => setOption(i, { ...o, desc: e.target.value })} style={{ ...AREA, minHeight: 44 }} />
              </div>
              <button type="button" className="btn btn-sm btn-ghost" title="Remove option" onClick={() => set({ options: options.filter((_, j) => j !== i) })} style={{ padding: '2px 5px' }}><Trash2 size={12} /></button>
            </div>
          ))}
          <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start' }}
            onClick={() => set({ options: [...options, { id: newPartId('o'), name: '', desc: '' }] })}><Plus size={12} /> Option</button>
        </div>
      )}
      {(choice.kind === 'skill' || choice.kind === 'expertise') && (
        <>
          <Chips options={skillOptions(R)} value={choice.from ?? []} onChange={v => set({ from: v.length ? v : undefined })} />
          <Hint>{choice.kind === 'skill' ? 'None ticked: any skill.' : 'None ticked: any skill they’re proficient in.'}</Hint>
        </>
      )}
      {choice.kind === 'proficiency' && (
        <>
          <ProficiencyPicker value={choice.from ?? []} onChange={v => set({ from: v.length ? v : undefined })} ruleset={R} kinds={['language', 'tool', 'weapon', 'armor', 'skill']} placeholder="Limit to…" />
          <Hint>Leave it empty for any language. Add tools or weapons to choose from those instead.</Hint>
        </>
      )}
      {choice.kind === 'abilityBonus' && (
        <>
          <Chips options={ABILITIES.map(a => ({ id: a, label: ABILITY_NAMES[a] }))} value={choice.from ?? []} onChange={v => set({ from: v.length ? v : undefined })} />
          <Hint>Different abilities each. None ticked: any ability.</Hint>
          {ctx.e24 && (
            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={choice.max === 30} onChange={e => set({ max: e.target.checked ? 30 : undefined })} /> To a maximum of 30, not 20 (an Epic Boon)
            </label>
          )}
        </>
      )}
      {choice.kind === 'spell' && (
        <>
          <Row gap={6} align="center">
            <span style={{ fontSize: 12, color: MUTED }}>from</span>
            <select className="input" value={f.class ?? ''} onChange={e => set({ filter: { ...f, class: e.target.value || undefined } })} style={{ ...SMALL, width: 'auto' }}>
              <option value="">any class’s list</option>
              {castingClasses(ctx.rules).map(c => <option key={c.id} value={c.id}>the {c.name} list</option>)}
            </select>
            <select className="input" value={f.level == null ? '' : String(f.level)} onChange={e => set({ filter: { ...f, level: e.target.value === '' ? undefined : Number(e.target.value) } })} style={{ ...SMALL, width: 'auto' }}>
              <option value="">any level</option>
              {Array.from({ length: 10 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'cantrips' : ctx.e24 ? `level ${n}` : `${ordinal(n)} level`}</option>)}
            </select>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}><input type="checkbox" checked={!!f.ritual} onChange={e => set({ filter: { ...f, ritual: e.target.checked || undefined } })} /> rituals only</label>
          </Row>
          <Field label="Or only these spells" hint="Picked spells replace the list and level above.">
            <SpellPicker rules={ctx.rules} value={choice.from ?? []} onChange={v => set({ from: v.length ? v : undefined })} />
          </Field>
        </>
      )}
      {choice.kind === 'feat' && ctx.e24 && (
        <select className="input" value={choice.category ?? ''} onChange={e => set({ category: (e.target.value || undefined) as FeatCategory | undefined })} style={{ ...SMALL, width: 'auto', alignSelf: 'flex-start' }}>
          <option value="">of any category</option>
          {FEAT_CATEGORIES.map(c => <option key={c} value={c}>{FEAT_CATEGORY_NAMES[c]}</option>)}
        </select>
      )}
      {choice.kind === 'feat' && <Hint>Any feat in the campaign whose prerequisites they meet.</Hint>}
      {choice.kind === 'asi' && <Hint>+2 to one ability or +1 to two, or a feat instead.</Hint>}
    </div>
  )
}

// "Fighter’s Weapon Mastery", for a class feature by id.
function featureName(rules: Rules, id: string): string {
  for (const c of rules.classes.values()) if (c.features[id]) return `${c.name}’s ${c.features[id].name}`
  return local(id).replace(/-/g, ' ')
}

// Named choices (a background's languages, a feat's +1 and its weapons), with
// shortcuts for the common ones.
export function NamedChoiceList({ choices, onChange, ctx, quick = [], kinds }: {
  choices: NamedChoice[]; onChange: (c: NamedChoice[]) => void; ctx: HbCtx; quick?: { label: string; make: () => NamedChoice }[]; kinds?: ChoiceKind[]
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {choices.map((c, i) => (
        <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: 8, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-base)' }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input className="input" placeholder="Name of the choice (Languages)" value={c.name} onChange={e => onChange(choices.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} style={{ ...SMALL, maxWidth: 320 }} />
            <ChoiceEditor ctx={ctx} kinds={kinds} choice={c} onChange={nc => onChange(choices.map((x, j) => (j === i ? { ...nc, id: c.id, name: c.name } : x)))} />
          </div>
          <button type="button" className="btn btn-sm btn-ghost" title="Remove choice" onClick={() => onChange(choices.filter((_, j) => j !== i))} style={{ padding: '2px 5px' }}><Trash2 size={12} /></button>
        </div>
      ))}
      <Row gap={6}>
        {quick.map(q => <button type="button" key={q.label} className="btn btn-sm btn-ghost" onClick={() => onChange([...choices, q.make()])}><Plus size={12} /> {q.label}</button>)}
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange([...choices, { ...newChoice('skill'), id: newPartId('c'), name: '' }])}><Plus size={12} /> Other choice</button>
      </Row>
    </div>
  )
}

// ── Features ─────────────────────────────────────────────────────────────────

export const newFeature = (name = ''): Feature => ({ id: newPartId('f'), name, desc: '' })

// What a feature does in the builder, in a few words for its folded header.
function mechanicsTags(f: Feature): string[] {
  const out: string[] = []
  for (const g of f.grants ?? []) {
    if (g.type === 'action') out.push(g.economy === 'bonus' ? 'bonus action' : g.economy)
    else if (g.type === 'resource') out.push('uses')
    else if (g.type === 'proficiency') out.push('proficiency')
    else if (g.type === 'ability') out.push(`+${g.amount} ${ABBR[g.ability]}`)
    else if (g.type === 'spell') out.push('spell')
    else out.push(GRANT_LABELS[g.type].toLowerCase())
  }
  if (f.choice) out.push(f.choice.kind === 'option' && !f.choice.optionsFrom ? `choice of ${f.choice.options?.length ?? 0}` : 'choice')
  return [...new Set(out)]
}

// One feature or trait: its name (and class level), folded open to its text
// and its builder mechanics.
export function FeatureCard({ feature, onChange, onRemove, ctx, level, onLevel, marks, defaultOpen, choiceKinds }: {
  feature: Feature; onChange: (f: Feature) => void; onRemove: () => void; ctx: HbCtx
  level?: number; onLevel?: (n: number) => void; marks?: Set<number>; defaultOpen?: boolean; choiceKinds?: ChoiceKind[]
}) {
  const [open, setOpen] = useState(!!defaultOpen)
  const nameRef = useRef<HTMLInputElement>(null)
  const tags = mechanicsTags(feature)
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: open ? 'var(--bg-base)' : 'transparent' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 6px' }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(o => !o)} title={open ? 'Fold' : 'Open'} style={{ padding: '2px 4px' }}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        {onLevel && level != null && <LevelSelect value={level} onChange={onLevel} marks={marks} />}
        <input ref={nameRef} className="input" placeholder="Feature name" value={feature.name} onChange={e => onChange({ ...feature, name: e.target.value })}
          style={{ ...SMALL, flex: 1, fontWeight: 600 }} autoFocus={defaultOpen && !feature.name} />
        {!open && (
          <span style={{ fontSize: 11, color: MUTED, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 260 }}>
            {tags.length ? tags.join(' · ') : feature.desc ? 'text only' : <span style={{ color: DANGER }}>no text yet</span>}
          </span>
        )}
        <button type="button" className="btn btn-sm btn-ghost" title="Remove" onClick={onRemove} style={{ padding: '2px 5px' }}><Trash2 size={12} /></button>
      </div>
      {open && (
        <div style={{ padding: '2px 10px 10px 34px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea className="input" placeholder="The rules text players read. Dice (1d8), saving throws and distances are coloured automatically." value={feature.desc}
            onChange={e => onChange({ ...feature, desc: e.target.value })} style={{ ...AREA, minHeight: 80 }} />
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>
            In the character builder <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(optional: text alone is fine, these let the builder count it)</span>
          </div>
          <GrantsEditor ctx={ctx} grants={feature.grants ?? []} onChange={g => onChange({ ...feature, grants: g.length ? g : undefined })} />
          {feature.choice ? (
            <div style={{ padding: 8, border: '1px dashed var(--border)', borderRadius: 'var(--radius-sm)', position: 'relative' }}>
              <button type="button" className="btn btn-sm btn-ghost" title="Remove the choice" style={{ position: 'absolute', right: 4, top: 4, padding: '2px 5px' }}
                onClick={() => { const { choice: _drop, ...rest } = feature; onChange(rest) }}><X size={12} /></button>
              <ChoiceEditor ctx={ctx} kinds={choiceKinds} choice={feature.choice} onChange={c => onChange({ ...feature, choice: c })} />
            </div>
          ) : (
            <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => onChange({ ...feature, choice: newChoice('option') })}>
              <Plus size={12} /> The player makes a choice
            </button>
          )}
        </div>
      )}
    </div>
  )
}
