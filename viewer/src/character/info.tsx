// Rules text for anything a player can pick: a spell's card, an invocation's or
// a feat's text, what a subclass gives, a species' traits. One place, so every
// picker explains its options the same way.
import { createContext, useContext, useState, type ReactNode } from 'react'
import { featPrereqText, sourceIds, subclassSpellNote, featureSpellNames, nameOf, type Rules, type Sheet, type PendingChoice } from '../../../shared/rules/engine'
import { Highlighted } from '../Highlighted'
import { ABILITIES, ABILITY_NAMES, type Choice, type FeatDef, type Source, type SpellDef, type SubclassSpell } from '../../../shared/rules/types'

export const RulesContext = createContext<Rules | null>(null)
export const useRules = () => useContext(RulesContext)

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

// How the campaign's edition writes a spell level: "3rd", "3rd level" and
// "3rd-level spells" in 2014, "level 3" throughout in 2024.
export interface LevelWords { e24: boolean; short: (n: number) => string; head: (n: number) => string; adj: (n: number) => string; tab: (n: number) => string }
const WORDS_2014: LevelWords = { e24: false, short: ordinal, head: n => `${ordinal(n)} level`, adj: n => `${ordinal(n)}-level`, tab: ordinal }
const WORDS_2024: LevelWords = { e24: true, short: n => `level ${n}`, head: n => `Level ${n}`, adj: n => `level ${n}`, tab: n => `Lv ${n}` }
export const levelWords = (rules: Rules | null) => (rules?.ruleset.edition === '2024' ? WORDS_2024 : WORDS_2014)
export const useWords = () => levelWords(useRules())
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

export function spellLine(s: SpellDef, w: LevelWords = WORDS_2014): string {
  if (w.e24) return (s.level === 0 ? `${s.school} Cantrip`.trim() : `Level ${s.level} ${s.school}`.trim()) + (s.ritual ? ' (ritual)' : '')
  const school = s.school ? s.school.toLowerCase() : ''
  const head = s.level === 0 ? `${school ? school[0].toUpperCase() + school.slice(1) : ''} cantrip`.trim() : `${ordinal(s.level)}-level ${school}`.trim()
  return head + (s.ritual ? ' (ritual)' : '')
}

export function SpellCard({ spell }: { spell: SpellDef }) {
  const rules = useRules()
  const w = levelWords(rules)
  const classes = spell.classes.map(c => rules?.classes.get(c)?.name ?? local(c)).join(', ')
  return (
    <div className="spell-card">
      <div className="sc-line">{spellLine(spell, w)}</div>
      <div className="sc-facts">
        <span><b>Casting time</b> {spell.castingTime}</span>
        <span><b>Range</b> {spell.range}</span>
        <span><b>Components</b> {spell.components}</span>
        <span><b>Duration</b> {spell.concentration && !/concentration/i.test(spell.duration) ? `Concentration, ${spell.duration}` : spell.duration}</span>
      </div>
      <div className="sc-desc"><RulesText text={spell.desc} highlight /></div>
      {spell.higherLevels && <div className="sc-desc"><p><b>{!w.e24 ? 'At higher levels.' : spell.level === 0 ? 'Cantrip upgrade.' : 'Using a higher-level spell slot.'}</b> <Highlighted text={spell.higherLevels} /></p></div>}
      {classes && <div className="sc-classes">{classes}</div>}
    </div>
  )
}

// What a subclass gives, level by level (names, with the text on a click).
function SubclassInfo({ id }: { id: string }) {
  const rules = useRules()
  const sub = rules?.subclasses.get(id)
  const [open, setOpen] = useState<string | null>(null)
  if (!sub || !rules) return null
  // Its features, and its spells (the Fiend's, a domain's) a line per level.
  const rows: { key: string; lvl: number; name: string; body: () => ReactNode }[] = Object.entries(sub.levels)
    .flatMap(([lvl, ids]) => ids.map(fid => sub.features[fid]).filter(f => f && !f.hidden)
      .map(f => {
        const spells = featureSpellNames(f, rules)
        return { key: f.id, lvl: Number(lvl), name: spells.length ? `${f.name} (${spells.join(', ')})` : f.name, body: () => <RulesText text={f.desc} /> }
      }))
  const cls = rules.classes.get(sub.class)
  const byLevel = new Map<number, SubclassSpell[]>()
  for (const s of sub.spells ?? []) if (rules.spells.has(s.spell)) (byLevel.get(s.classLevel) ?? byLevel.set(s.classLevel, []).get(s.classLevel)!).push(s)
  const names = (list: SubclassSpell[]) => list.map(s => rules.spells.get(s.spell)!.name).join(', ')
  for (const [lvl, list] of byLevel) {
    const plain = list.filter(s => !s.requires)
    const byPick = [...new Set(list.filter(s => s.requires).map(s => s.requires!))].map(r => [r, list.filter(s => s.requires === r)] as const)
    rows.push({
      key: `spells-${lvl}`, lvl,
      name: plain.length ? `${plain.every(s => s.mode === 'expanded') ? 'Added to your spell list' : 'Spells'}: ${names(plain)}` : 'Spells, by your pick',
      body: () => <>
        <p>{[...new Set(list.map(s => s.mode))].map(m => subclassSpellNote(m, sub.name, cls?.name ?? '', cls?.subclassTitle, rules.ruleset.edition === '2024')).join(' ')}</p>
        {byPick.map(([r, l]) => <p key={r}><b>{nameOf(rules, r)}:</b> {names(l)}</p>)}
      </>,
    })
  }
  rows.sort((a, b) => a.lvl - b.lvl)
  return (
    <div className="opt-info">
      <BookLine source={sub.source} />
      {sub.desc && <RulesText text={sub.desc} />}
      {rows.length === 0 && <p className="sh-missing">No features listed yet. Ask your DM.</p>}
      {rows.map(r => (
        <div key={r.key} className="oi-row">
          <button className="oi-name" onClick={() => setOpen(open === r.key ? null : r.key)}>
            <span className="oi-lvl">Level {r.lvl}</span> {r.name}
          </button>
          {open === r.key && <div className="oi-desc">{r.body()}</div>}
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
    const kind = ft.category ? { origin: 'Origin feat', general: 'General feat', 'fighting-style': 'Fighting Style feat', 'epic-boon': 'Epic Boon feat' }[ft.category] : ''
    const asks = [...(ft.choice ? [choiceLabel(ft.choice, ft.name)] : []), ...(ft.choices ?? []).map(c => c.name)]
    return (
      <div className="opt-info">
        {(req || kind) && <div className="sc-line">{kind && req ? `${kind} (prerequisite: ${req})` : kind || `Prerequisite: ${req}`}</div>}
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
    if (g.type === 'hp') return [`+${g.value} hit points`]
    if (g.type === 'speed') return [`+${g.value} feet of speed`]
    if (g.type === 'spell') return [rules.spells.get(g.spell)?.name ?? local(g.spell)]
    return []
  })
}

// A choice as a short phrase: "+1 Strength or Dexterity", "3 languages", "2 options".
function choiceLabel(c: Choice, fallback: string): string {
  if (c.kind === 'abilityBonus' && !(c.from?.length && c.from.length < 6)) return `${sign(c.amount ?? 1)} to an ability`
  if (c.kind === 'abilityBonus') return `${sign(c.amount ?? 1)} ${(c.from?.length ? c.from : ABILITIES).map(a => ABILITY_NAMES[a as keyof typeof ABILITY_NAMES] ?? a).join(' or ')}`
  if (c.kind === 'proficiency' && !c.from?.length) return `${c.pick} language${c.pick === 1 ? '' : 's'}`
  if (c.kind === 'proficiency') return `${c.pick} proficienc${c.pick === 1 ? 'y' : 'ies'}`
  if (c.kind === 'spell') return `${c.pick} spell${c.pick === 1 ? '' : 's'}`
  if (c.kind === 'feat') return c.pick === 1 ? 'a feat' : `${c.pick} feats`
  if (c.kind === 'option') return c.pick === 1 ? `one of ${c.options?.length ?? 0} (${(c.options ?? []).map(o => o.name).slice(0, 6).join(', ')}${(c.options?.length ?? 0) > 6 ? '…' : ''})` : `${c.pick} of ${c.options?.length ?? 0}`
  return fallback
}

// A choice and its picks in one line: "Bard spells: Sleep, Charm Person", or
// for a spell swap "Replaced Sleep with Hold Person".
export function pickSummary(c: PendingChoice, name: (id: string) => string): string {
  if (c.spells?.part === 'swap' || c.spells?.part === 'cantripSwap') {
    const [out, inn] = c.selected
    return inn ? `Replaced ${name(out)} with ${name(inn)}` : `Replacing ${name(out)} (pick the new one)`
  }
  return `${c.title}: ${c.selected.map(name).join(', ')}`
}

// Whether an option has rules text worth a "?" (skills and abilities don't).
export function hasInfo(id: string, rules: Rules | null, kind: string): boolean {
  if (rules?.spells.has(id)) return true
  return kind === 'option' || kind === 'subclass' || id.startsWith('feat:')
}

export function InfoToggle({ open, onClick, label = 'What does it do?' }: { open: boolean; onClick: () => void; label?: string }) {
  return <button type="button" className={'bf-q' + (open ? ' on' : '')} onClick={onClick} title={label} aria-label={label} aria-expanded={open}>?</button>
}

// What a class is about, for the classes that say so (Home Brew ones).
export function ClassInfo({ id }: { id: string }) {
  const cls = useRules()?.classes.get(id)
  if (!cls?.desc?.trim()) return null
  return (
    <Collapsible title={`About ${cls.name}`} initiallyOpen>
      <BookLine source={cls.source} />
      <div className="oi-desc"><RulesText text={cls.desc} /></div>
    </Collapsible>
  )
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
    <Collapsible title={`About ${sp.name}`} initiallyOpen>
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
  // 2024: the abilities it can raise and the Origin feat it gives.
  const feat = bg.feat ? rules?.feats.get(bg.feat.id) : undefined
  const version = bg.feat?.option ? feat?.choice?.options?.find(o => o.id === bg.feat!.option)?.name : undefined
  // A choice with no list of its own is any language, whatever it's called.
  const picks = (bg.choices ?? []).map(c => `${c.pick > 1 ? c.pick : 'one'} ${c.kind === 'proficiency' && !c.from?.length ? (c.pick > 1 ? 'languages' : 'language') : c.name.toLowerCase()}`)
  return (
    <Collapsible title={`About ${bg.name}`} initiallyOpen>
      <BookLine source={bg.source} />
      {bg.abilities && <div className="sc-line">Ability scores: {bg.abilities.map(a => ABILITY_NAMES[a]).join(', ')}</div>}
      {profs.length > 0 &&<div className="sc-line">Proficiencies: {profs.join(', ')}{picks.length ? `; plus ${picks.length > 1 ? `${picks.slice(0, -1).join(', ')} and ${picks[picks.length - 1]}` : picks[0]} of your choice` : ''}</div>}
      {bg.desc && <div className="oi-desc"><RulesText text={bg.desc} /></div>}
      {feat && <TraitRow name={`Feat: ${feat.name}${version ? ` (${version})` : ''}`} desc={feat.desc} />}
      {bg.feature && <TraitRow name={bg.feature.name} desc={bg.feature.desc} />}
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

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']

// One spell level's slots, as a guide to look at (nothing to tick): a small
// dark square with the level's number above it and a lit dot for each slot.
// Pact slots are violet: they come back on a short rest.
function SlotSquare({ level, n, pact = false, badge }: { level: number; n: number; pact?: boolean; badge?: string }) {
  const w = useWords()
  const label = `${n} ${w.adj(level)} ${pact ? 'pact ' : ''}slot${n === 1 ? '' : 's'}${badge ? ` (${badge === 'new' ? 'new' : `${badge}`} at this level)` : ''}`
  return (
    <span className={'slot-sq' + (pact ? ' pact' : '') + (badge ? ' changed' : '')} role="img" aria-label={label} title={label}>
      <span className="slot-sq-num" aria-hidden>{ROMAN[level - 1] ?? level}</span>
      <span className={'slot-sq-box' + (n === 1 ? ' one' : n > 4 ? ' wide' : '')} aria-hidden>
        {Array.from({ length: n }, (_, i) => <span key={i} className="slot-sq-pip" />)}
        {badge && <span className="slot-sq-new">{badge}</span>}
      </span>
    </span>
  )
}

type Pact = Sheet['pact']

// What a level added to one spell level's slots: "+1" on its square, or "new"
// for a spell level it didn't have. Nothing when unchanged.
const slotBadge = (was: number, n: number): string | undefined =>
  n === was ? undefined : was === 0 ? 'new' : n > was ? `+${n - was}` : undefined
// The same for pact slots: "+1" for one more of the same level, "new" when
// they first come or move up a spell level.
const pactBadge = (was: Pact, now: Pact): string | undefined =>
  !now || (was?.count === now.count && was?.level === now.level) ? undefined
    : was?.level === now.level && now.count > was.count ? `+${now.count - was.count}` : 'new'

// The slots one level changed, for its row in the builder: only the squares
// that gained something, each with its "+1" or "new". Nothing when the level
// added no slots.
export function LevelSlots({ slots, pact, before }: { slots: number[]; pact: Pact; before: { slots: number[]; pact: Pact } | null }) {
  const changed = slots.map((n, i) => ({ level: i + 1, n, badge: slotBadge(before?.slots[i] ?? 0, n) })).filter(s => s.badge)
  const pactNew = pactBadge(before?.pact ?? null, pact)
  if (!changed.length && !pactNew) return null
  return (
    <span className="bf-level-slots slot-row">
      {changed.map(s => <SlotSquare key={s.level} level={s.level} n={s.n} badge={s.badge} />)}
      {pact && pactNew && <SlotSquare level={pact.level} n={pact.count} pact badge={pactNew} />}
    </span>
  )
}

// Spell slots and everything else the character spends and gets back on a
// rest (Rage, sorcery points, Lay on Hands), as they are at the current level.
// With `before` (the sheet a level earlier), what changed is marked. Under the
// slots, a line or two on why they are what they are (multiclass caster level).
export function ResourcesPanel({ sheet, title, before }: { sheet: Sheet; title?: string; before?: Sheet | null }) {
  const slots = sheet.slots.map((n, i) => ({ level: i + 1, n })).filter(s => s.n > 0)
  const total = slots.reduce((t, s) => t + s.n, 0)
  if (!slots.length && !sheet.pact && !sheet.resources.length) return null
  const was = (name: string, amount: string): string | null => {
    if (!before) return null
    const old = before.resources.find(r => r.name === name)
    return !old ? 'new' : old.amount !== amount ? `was ${old.amount}` : null
  }
  return (
    <div className="res-panel">
      {title && <div className="res-title">{title}</div>}
      {slots.length > 0 && (
        <div className="res-row res-slots">
          <span className="res-name">Spell slots</span>
          <span className="res-amount slot-row">
            {slots.map(s => <SlotSquare key={s.level} level={s.level} n={s.n} badge={before ? slotBadge(before.slots[s.level - 1] ?? 0, s.n) : undefined} />)}
          </span>
          <span className="res-per">{total} in all · per long rest</span>
        </div>
      )}
      {sheet.pact && (
        <div className="res-row res-slots">
          <span className="res-name">Pact slots</span>
          <span className="res-amount slot-row">
            <SlotSquare level={sheet.pact.level} n={sheet.pact.count} pact badge={before ? pactBadge(before.pact, sheet.pact) : undefined} />
          </span>
          <span className="res-per">{sheet.pact.count} in all · per short rest</span>
        </div>
      )}
      {sheet.slotsExplained.length > 0 && (
        <div className="res-why">{sheet.slotsExplained.map((t, i) => <p key={i}>{t}</p>)}</div>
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
