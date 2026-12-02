// Rules text for anything a player can pick: a spell's card, an invocation's or
// a feat's text, what a subclass gives, a species' traits. One place, so every
// picker explains its options the same way.
import { createContext, useContext, useState, type ReactNode } from 'react'
import { featPrereqText, sourceIds, type Rules, type Sheet } from '../../../shared/rules/engine'
import { Highlighted } from '../Highlighted'
import { ABILITIES, ABILITY_NAMES, type Choice, type FeatDef, type Source, type SpellDef } from '../../../shared/rules/types'

export const RulesContext = createContext<Rules | null>(null)
export const useRules = () => useContext(RulesContext)

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const local = (id: string) => id.slice(id.indexOf(':') + 1)

// Paragraphs separated by blank lines; "- " lines become a list. `highlight`
// colours dice, saving throws and areas, as DM Forge's spell cards do.
export function RulesText({ text, missing, highlight }: { text: string | undefined; missing?: string; highlight?: boolean }) {
  const t = (text ?? '').trim()
  if (!t) return <p className="sh-missing">{missing ?? 'The rules text for this hasn’t been typed in yet. Ask your DM.'}</p>
  const show = (s: string) => (highlight ? <Highlighted text={s} /> : s)
  return <>{t.split(/\n\n+/).map((p, i) => {
    const lines = p.split('\n')
    if (lines.every(l => l.trim().startsWith('- '))) {
      return <ul key={i}>{lines.map((l, j) => <li key={j}>{show(l.trim().slice(2))}</li>)}</ul>
    }
    return <p key={i}>{show(p)}</p>
  })}</>
}

export function spellLine(s: SpellDef): string {
  const school = s.school ? s.school.toLowerCase() : ''
  const head = s.level === 0 ? `${school ? school[0].toUpperCase() + school.slice(1) : ''} cantrip`.trim() : `${ordinal(s.level)}-level ${school}`.trim()
  return head + (s.ritual ? ' (ritual)' : '')
}

export function SpellCard({ spell }: { spell: SpellDef }) {
  const rules = useRules()
  const classes = spell.classes.map(c => rules?.classes.get(c)?.name ?? local(c)).join(', ')
  return (
    <div className="spell-card">
      <div className="sc-line">{spellLine(spell)}</div>
      <div className="sc-facts">
        <span><b>Casting time</b> {spell.castingTime}</span>
        <span><b>Range</b> {spell.range}</span>
        <span><b>Components</b> {spell.components}</span>
        <span><b>Duration</b> {spell.concentration && !/concentration/i.test(spell.duration) ? `Concentration, ${spell.duration}` : spell.duration}</span>
      </div>
      <div className="sc-desc"><RulesText text={spell.desc} highlight /></div>
      {spell.higherLevels && <div className="sc-desc"><p><b>At higher levels.</b> <Highlighted text={spell.higherLevels} /></p></div>}
      {classes && <div className="sc-classes">{classes}</div>}
    </div>
  )
}

// What a subclass gives, level by level (names, with the text on a click).
function SubclassInfo({ id }: { id: string }) {
  const rules = useRules()
  const sub = rules?.subclasses.get(id)
  const [open, setOpen] = useState<string | null>(null)
  if (!sub) return null
  const rows = Object.entries(sub.levels).sort((a, b) => Number(a[0]) - Number(b[0]))
    .flatMap(([lvl, ids]) => ids.map(fid => ({ lvl, f: sub.features[fid] })).filter(x => x.f && !x.f.hidden))
  return (
    <div className="opt-info">
      <BookLine source={sub.source} />
      {rows.length === 0 && <p className="sh-missing">No features listed yet. Ask your DM.</p>}
      {rows.map(({ lvl, f }) => (
        <div key={f.id} className="oi-row">
          <button className="oi-name" onClick={() => setOpen(open === f.id ? null : f.id)}>
            <span className="oi-lvl">Level {lvl}</span> {f.name}
          </button>
          {open === f.id && <div className="oi-desc"><RulesText text={f.desc} /></div>}
        </div>
      ))}
    </div>
  )
}

// The rules text behind one option id, whatever kind it is.
export function OptionInfo({ id, desc }: { id: string; desc?: string }) {
  const rules = useRules()
  const spell = rules?.spells.get(id)
  if (spell) return <SpellCard spell={spell} />
  if (id.startsWith('feat:')) {
    const ft = rules?.feats.get(id.slice(5))
    if (!ft || !rules) return null
    const req = featPrereqText(ft, rules)
    const gives = featGives(ft, rules)
    const asks = [...(ft.choice ? [choiceLabel(ft.choice, ft.name)] : []), ...(ft.choices ?? []).map(c => c.name)]
    return (
      <div className="opt-info">
        {req && <div className="sc-line">Prerequisite: {req}</div>}
        <BookLine source={ft.source} />
        {ft.summary && <p className="oi-summary">{ft.summary}</p>}
        {gives.length > 0 && <div className="oi-facts"><b>Gives</b> {gives.join(' · ')}</div>}
        {asks.length > 0 && <div className="oi-facts"><b>You choose</b> {asks.join(' · ')}</div>}
        {ft.repeatable && <div className="oi-facts">You can take it more than once.</div>}
        <RulesText text={ft.desc} missing={ft.summary ? 'The full rules text hasn’t been typed in yet; ask your DM for the details.' : undefined} />
      </div>
    )
  }
  if (rules?.subclasses.has(id)) return <SubclassInfo id={id} />
  return <div className="opt-info"><RulesText text={desc} /></div>
}

// "From Xanathar's Guide to Everything" for an entry tagged with a pack book
// ("From Sword Coast Adventurer's Guide and Tasha's…" when printed in both).
function BookLine({ source }: { source?: Source }) {
  const rules = useRules()
  const names = sourceIds(source).map(id => rules?.sources.find(s => s.id === id)?.name).filter(Boolean)
  return names.length ? <div className="oi-book">From {names.join(' and ')}</div> : null
}

// The fixed things a feat gives, in words: "+1 Charisma", "Heavy Armor",
// "+2 hit points per level". Actions are left to the summary and cheat sheet.
function featGives(ft: FeatDef, rules: Rules): string[] {
  return (ft.grants ?? []).flatMap(g => {
    if (g.type === 'ability') return [`${sign(g.amount)} ${ABILITY_NAMES[g.ability]}`]
    if (g.type === 'proficiency') return [rules.ruleset.proficiencyNames[g.value] ?? local(g.value).replace(/-/g, ' ')]
    if (g.type === 'hpPerLevel') return [`+${g.value} hit points per level`]
    if (g.type === 'spell') return [rules.spells.get(g.spell)?.name ?? local(g.spell)]
    return []
  })
}

// A choice as a short phrase: "+1 Strength or Dexterity", "3 languages", "2 options".
function choiceLabel(c: Choice, fallback: string): string {
  if (c.kind === 'abilityBonus') return `${sign(c.amount ?? 1)} ${(c.from?.length ? c.from : ABILITIES).map(a => ABILITY_NAMES[a as keyof typeof ABILITY_NAMES] ?? a).join(' or ')}`
  if (c.kind === 'proficiency' && !c.from?.length) return `${c.pick} language${c.pick === 1 ? '' : 's'}`
  if (c.kind === 'proficiency') return `${c.pick} proficienc${c.pick === 1 ? 'y' : 'ies'}`
  if (c.kind === 'spell') return `${c.pick} spell${c.pick === 1 ? '' : 's'}`
  if (c.kind === 'option') return c.pick === 1 ? `one of ${c.options?.length ?? 0} (${(c.options ?? []).map(o => o.name).slice(0, 6).join(', ')}${(c.options?.length ?? 0) > 6 ? '…' : ''})` : `${c.pick} of ${c.options?.length ?? 0}`
  return fallback
}

// Whether an option has rules text worth a "?" (skills and abilities don't).
export function hasInfo(id: string, rules: Rules | null, kind: string): boolean {
  if (rules?.spells.has(id)) return true
  return kind === 'option' || kind === 'subclass' || id.startsWith('feat:')
}

export function InfoToggle({ open, onClick, label = 'What does it do?' }: { open: boolean; onClick: () => void; label?: string }) {
  return <button type="button" className={'bf-q' + (open ? ' on' : '')} onClick={onClick} title={label} aria-label={label} aria-expanded={open}>?</button>
}

// Species: traits (and the parent species' traits), with their text.
export function SpeciesInfo({ id }: { id: string }) {
  const rules = useRules()
  const sp = rules?.species.get(id)
  if (!sp) return null
  const chain = sp.parent && rules?.species.get(sp.parent) ? [rules.species.get(sp.parent)!, sp] : [sp]
  const bonuses = chain.flatMap(s => Object.entries(s.abilityBonuses ?? {}).map(([a, n]) => `${ABILITY_NAMES[a as keyof typeof ABILITY_NAMES]} ${sign(n ?? 0)}`))
  const speed = chain.reduce<number | undefined>((v, s) => s.speed ?? v, undefined)
  return (
    <Collapsible title={`About ${sp.name}`}>
      <BookLine source={chain[chain.length - 1].source ?? chain[0].source} />
      {(bonuses.length > 0 || speed) &&<div className="sc-line">{[bonuses.join(', '), speed ? `Speed ${speed} ft` : ''].filter(Boolean).join(' · ')}</div>}
      {chain.map(s => s.desc ? <div key={s.id} className="oi-desc"><RulesText text={s.desc} /></div> : null)}
      {chain.flatMap(s => s.features).map(f => <TraitRow key={f.id} name={f.name} desc={f.desc} />)}
    </Collapsible>
  )
}

export function BackgroundInfo({ id }: { id: string }) {
  const rules = useRules()
  const bg = rules?.backgrounds.get(id)
  if (!bg) return null
  const profs = bg.proficiencies.map(p => rules?.ruleset.proficiencyNames[p] ?? local(p).replace(/-/g, ' '))
  const picks = (bg.choices ?? []).map(c => `${c.pick > 1 ? c.pick : 'one'} ${c.name.toLowerCase()}`)
  return (
    <Collapsible title={`About ${bg.name}`}>
      <BookLine source={bg.source} />
      {profs.length > 0 &&<div className="sc-line">Proficiencies: {profs.join(', ')}{picks.length ? `; plus ${picks.length > 1 ? `${picks.slice(0, -1).join(', ')} and ${picks[picks.length - 1]}` : picks[0]} of your choice` : ''}</div>}
      {bg.desc && <div className="oi-desc"><RulesText text={bg.desc} /></div>}
      <TraitRow name={bg.feature.name} desc={bg.feature.desc} />
    </Collapsible>
  )
}

function TraitRow({ name, desc }: { name: string; desc: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="oi-row">
      <button className="oi-name" onClick={() => setOpen(!open)}>{name}</button>
      {open && <div className="oi-desc"><RulesText text={desc} /></div>}
    </div>
  )
}

// The open/closed arrow on anything that folds: a boxed chevron that turns
// down when open, big enough to spot and to tap.
export function Chevron({ open }: { open: boolean }) {
  return (
    <span className={'col-chev' + (open ? ' open' : '')} aria-hidden>
      <svg viewBox="0 0 12 12" width="12" height="12">
        <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

export function Collapsible({ title, children, initiallyOpen = false }: { title: string; children: ReactNode; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen)
  return (
    <div className="collapsible">
      <button type="button" className={'col-head' + (open ? ' open' : '')} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Chevron open={open} /> {title}
      </button>
      {open && <div className="col-body">{children}</div>}
    </div>
  )
}

// Spell slots and everything else the character spends and gets back on a
// rest (Rage, sorcery points, Lay on Hands), as they are at the current level.
// With `before` (the sheet a level earlier), what changed is marked.
export function ResourcesPanel({ sheet, title, before }: { sheet: Sheet; title?: string; before?: Sheet | null }) {
  const slots = sheet.slots.map((n, i) => ({ level: i + 1, n })).filter(s => s.n > 0)
  const total = slots.reduce((t, s) => t + s.n, 0)
  if (!slots.length && !sheet.pact && !sheet.resources.length) return null
  const slotChanged = (level: number, n: number) => !!before && (before.slots[level - 1] ?? 0) !== n
  const pactChanged = !!before && !!sheet.pact && (before.pact?.count !== sheet.pact.count || before.pact?.level !== sheet.pact.level)
  const was = (name: string, amount: string): string | null => {
    if (!before) return null
    const old = before.resources.find(r => r.name === name)
    return !old ? 'new' : old.amount !== amount ? `was ${old.amount}` : null
  }
  return (
    <div className="res-panel">
      {title && <div className="res-title">{title}</div>}
      {slots.length > 0 && (
        <div className="res-row">
          <span className="res-name">Spell slots</span>
          <span className="res-amount">
            {slots.map(s => <span key={s.level} className={'res-slot' + (slotChanged(s.level, s.n) ? ' changed' : '')}><b>{s.n}</b> × {ordinal(s.level)}</span>)}
          </span>
          <span className="res-per">{total} in all · per long rest</span>
        </div>
      )}
      {sheet.pact && (
        <div className="res-row">
          <span className="res-name">Pact slots</span>
          <span className="res-amount"><span className={'res-slot' + (pactChanged ? ' changed' : '')}><b>{sheet.pact.count}</b> × {ordinal(sheet.pact.level)}</span></span>
          <span className="res-per">per short rest</span>
        </div>
      )}
      {sheet.resources.map(r => {
        const change = was(r.name, r.amount)
        return (
        <div key={r.name} className={'res-row' + (change ? ' changed' : '')}>
          <span className="res-name">{r.name}</span>
          <span className="res-amount"><b>{r.amount}</b>{change && <span className="res-was"> ({change})</span>}{r.note && <span className="res-note"> · {r.note}</span>}</span>
          <span className="res-per">{[r.per ? `per ${r.per}` : '', r.source].filter(Boolean).join(' · ')}</span>
        </div>
        )
      })}
    </div>
  )
}

// How each ability score adds up: the roll, then every bonus and where it's from.
export function AbilityBreakdown({ sheet }: { sheet: Sheet }) {
  return (
    <div className="ab-breakdown">
      {ABILITIES.map(a => {
        const ab = sheet.abilities[a]
        const [rolled, ...bonuses] = ab.parts
        return (
          <div key={a} className="abd-row">
            <span className="abd-name">{ABILITY_NAMES[a]}</span>
            <span className="abd-parts">
              <span className="abd-part">{rolled?.value ?? ab.base} rolled</span>
              {bonuses.map((p, i) => <span key={i} className="abd-part abd-bonus">{sign(p.value)} {p.label}</span>)}
              {ab.capped && <span className="abd-part abd-cap">capped at 20</span>}
            </span>
            <span className="abd-total">= {ab.score} <span className="abd-mod">({sign(ab.mod)})</span></span>
          </div>
        )
      })}
    </div>
  )
}
