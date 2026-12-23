// Entering or changing a character: species, background, the rolled ability
// scores, then each level's class and the choices that level brings. Rules are
// enforced (docs/player-portal-plan.md §8): only legal options are offered, and
// the engine reports anything that still doesn't add up. Every option can show
// its rules text, and a pick that's no longer allowed stays visible so it can be
// unticked.
import { useMemo, useState, type ReactNode } from 'react'
import { classOptionsAt, averageHp, normalizeBuild, choiceDone, nameOf as engineName, FEAT_CATEGORY_NAMES, STARTING_LANGUAGES_KEY, type Rules, type Sheet, type PendingChoice, type SpellRef, type FeatureSpellRef, type SpellcastingInfo, type ResolvedFeature } from '../../../shared/rules/engine'
import { ABILITIES, ABILITY_NAMES, type Build, type SpellDef } from '../../../shared/rules/types'
import { useRules, useWords, levelWords, OptionInfo, InfoToggle, hasInfo, ClassInfo, SpeciesInfo, BackgroundInfo, AbilityBreakdown, SpellCard, Chevron, ResourcesPanel, LevelSlots, RulesText } from './info'

const local = (id: string) => id.slice(id.indexOf(':') + 1).replace(/-/g, ' ')

export { choiceDone }

// ── Pick cards ───────────────────────────────────────────────────────────────
//
// Every pick list in the builder is a card, like a level's spells: slots for
// the picks at the top, then tiles to tap. A card that's finished starts with
// its tiles folded away ("Change" opens them); one with something left to pick,
// or a pick to fix, always shows them.

interface TileSpec {
  id: string
  name: string
  state: TileState
  tag?: string            // "Picked", "Known", why it can't be taken
  facts?: string          // "Elves · Elvish script", "Wisdom"
  teaser?: string         // the start of the rules text, cut to two lines
  tags?: ReactNode        // after the name: a spell's C and R
  group?: string          // a heading over the tiles: "1st level", "Exotic"
  info?: () => ReactNode  // the rules card the tile's "?" opens
}

function CardHead({ title, sub, left, bad, fold }: { title: string; sub?: string; left: number; bad: boolean; fold?: ReactNode }) {
  return (
    <div className="ls-head">
      <span className="ls-title">{title}</span>
      {sub && <span className="ls-sub">{sub}</span>}
      <span className="ls-head-end">
        <span className={'ls-state' + (bad ? ' bad' : left ? ' open' : ' done')}>{bad ? 'Check the red ones' : left ? `${left} to pick` : 'Done'}</span>
        {fold}
      </span>
    </div>
  )
}

/**
 * Whether the tiles show, and the button that folds them (only once the card
 * is done). The tiles fold each time a pick leaves the card done, a swap on a
 * one-pick card included; "Change" opens them again.
 */
function useFold(done: boolean, picks: string): [boolean, ReactNode] {
  const [open, setOpen] = useState(false)
  const [was, setWas] = useState(picks)
  if (was !== picks) { setWas(picks); setOpen(false) }
  const show = open || !done
  const button = done
    ? <button type="button" className="ls-fold" aria-expanded={show} onClick={() => setOpen(!show)}>{show ? 'Hide list' : 'Change'}</button>
    : null
  return [show, button]
}

/**
 * What a level gives without a choice: its class and subclass features, by
 * name, each opening its text. Subclass ones carry the subclass's name, so a
 * level like wizard 6 shows the Potent Cantrip the tradition gives there.
 */
function LevelGains({ features, className, note }: { features: ResolvedFeature[]; className?: string; note?: string }) {
  const rules = useRules()
  const [open, setOpen] = useState<string | null>(null)
  if (!features.length && !note) return null
  const shown = features.find(f => f.id === open)
  const from = (f: ResolvedFeature) => {
    const src = f.source.replace(/\s+\d+$/, '')
    return className && src !== className ? src : ''
  }
  // A patron's expanded spells only join the list: there to pick, not learned.
  const gains = features.filter(f => !f.listOnly)
  const listed = features.filter(f => f.listOnly)
  const chip = (f: ResolvedFeature) => (
    <button key={f.id} type="button" className={'bf-get' + (open === f.id ? ' open' : '')} aria-expanded={open === f.id}
      onClick={() => setOpen(open === f.id ? null : f.id)} title={open === f.id ? 'Hide what it does' : 'What does it do?'}>
      {f.name}{f.spell && rules?.spells.get(f.spell) && <SpellTags spell={rules.spells.get(f.spell)!} />}{from(f) && <span className="bf-get-src">{from(f)}</span>}
    </button>
  )
  return (
    <div className="bf-gets">
      {(gains.length > 0 || note) && <span className="bf-gets-k">You get</span>}
      {gains.map(chip)}
      {note && <span className="bf-gets-note">{note}</span>}
      {listed.length > 0 && <>
        {(gains.length > 0 || note) && <span className="bf-gets-break" />}
        <span className="bf-gets-k">Added to your {className ? `${className.toLowerCase()} ` : ''}spell list</span>
        {listed.map(chip)}
        <span className="bf-gets-note">Not learned yet: pick {listed.length === 1 ? 'it' : 'them'} as a new spell.</span>
      </>}
      {shown && (
        <div className="bf-get-desc">
          <RulesText text={shown.desc} />
          {shown.spell && rules?.spells.get(shown.spell) && <SpellCard spell={rules.spells.get(shown.spell)!} />}
        </div>
      )}
    </div>
  )
}

function PickSlot({ name, sub, bad, on, empty, onRemove, info }: {
  name?: string
  sub?: string            // under the name: "Acolyte", "cantrip", "+1"
  bad?: string            // why the pick can't stay
  on?: boolean            // where the next tap goes
  empty: string
  onRemove?: () => void
  info?: { open: boolean; toggle: () => void }
}) {
  const under = [sub, bad].filter(Boolean).join(' · ')
  return (
    <div className={'ls-slot' + (name ? ' full' : '') + (on ? ' on' : '') + (bad ? ' bad' : '')}>
      <div className="ls-slot-main">
        {name ? <span className="ls-slot-name">{name}</span> : empty}
        {under && <span className="ls-slot-l">{under}</span>}
      </div>
      {name && info && <InfoToggle open={info.open} onClick={info.toggle} />}
      {name && onRemove && <button type="button" className="ls-x" aria-label={`Take out ${name}`} title="Take it out" onClick={onRemove}>×</button>}
    </div>
  )
}

// The tiles, with a search box when there are many, in groups when they have one.
function PickList({ prompt, tiles, onTap, noun, groups, short, empty, legend }: {
  prompt: string
  tiles: TileSpec[]
  onTap: (id: string) => void
  noun: string            // plural, for the search box
  groups?: string[]       // the order of the groups; tiles without one go last
  short?: boolean         // short names: narrower tiles
  empty: string           // when there's nothing at all to pick from
  legend?: ReactNode      // what the tiles' marks mean
}) {
  const [filter, setFilter] = useState('')
  const [info, setInfo] = useState<string | null>(null)
  const q = filter.trim().toLowerCase()
  const shown = tiles.filter(t => !q || t.name.toLowerCase().includes(q))
  const order = [...new Set([...(groups ?? []), ...shown.map(t => t.group ?? '')])]
  const grouped = order.map(g => [g, shown.filter(t => (t.group ?? '') === g)] as const).filter(([, list]) => list.length)
  return (
    <div className="ls-pick">
      {prompt && <div className="ls-for">{prompt}</div>}
      {(tiles.length > 14 || legend) && (
        <div className="ls-tools">
          {tiles.length > 14 && <input className="field ls-search" placeholder={`Search ${noun}`} value={filter} onChange={e => setFilter(e.target.value)} />}
          {legend}
        </div>
      )}
      {grouped.map(([g, list]) => (
        <div key={g || '-'}>
          {grouped.length > 1 && g && <div className="ls-grid-h">{g}</div>}
          <div className={'ls-grid' + (short ? ' ls-grid-short' : '')}>
            {list.flatMap(t => {
              const line = [t.tag, t.facts].filter(Boolean).join(' · ')
              const tile = (
                <div key={t.id} className={'ls-tile ' + t.state + (t.info ? '' : ' no-q') + (t.info && info === t.id ? ' info-open' : '')}>
                  <button type="button" className="ls-tile-main" aria-pressed={t.state === 'picked'} onClick={() => onTap(t.id)}>
                    <span className="ls-tile-name">{t.name}{t.tags}</span>
                    {line && <span className="ls-tile-facts">{line}</span>}
                    {t.teaser && <span className="ls-tile-teaser">{t.teaser}</span>}
                  </button>
                  {t.info && <InfoToggle open={info === t.id} onClick={() => setInfo(info === t.id ? null : t.id)} />}
                </div>
              )
              return info === t.id && t.info ? [tile, <div key={`${t.id}-card`} className="ls-card">{t.info()}</div>] : [tile]
            })}
          </div>
        </div>
      ))}
      {tiles.length > 0 && shown.length === 0 && <div className="bf-info">Nothing matches “{filter.trim()}”.</div>}
      {tiles.length === 0 && <div className="bf-info">{empty}</div>}
    </div>
  )
}

const an = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`)

// The first sentence of an option's rules text, for its tile.
function teaserOf(desc: string | undefined): string {
  // An invocation opens with what it needs; only ones you qualify for are listed.
  const text = (desc ?? '').trim().replace(/^Prerequisite: .*\n+/, '')
  const first = text.split(/\n/)[0].replace(/^- /, '').trim()
  const m = first.match(/^.{24,}?[.!?](?=\s|$)/)
  return m ? m[0] : first
}

// ── One choice ───────────────────────────────────────────────────────────────

export function ChoicePicker({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  if (choice.kind === 'asi') return <AsiCard choice={choice} onChange={onChange} />
  if (choice.spread && choice.options.length === 3) return <SpreadCard choice={choice} onChange={onChange} />
  if (isTickChoice(choice)) return <TickChoice choice={choice} onChange={onChange} />
  return <PickCard choice={choice} onChange={onChange} />
}

// Fighting styles, subclasses, tools, a High Elf's cantrip, a feat's
// spells… A pick that's no longer on the list (taken at another level, or its
// book was switched off) stays in its slot, red, so it can be taken out.
function PickCard({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const rules = useRules()
  const w = useWords()
  const [hint, setHint] = useState('')
  const [slotInfo, setSlotInfo] = useState<string | null>(null)
  const { kind, pick, selected, options } = choice
  const optOf = (id: string) => options.find(o => o.id === id)
  const nameOf = (id: string) => optOf(id)?.name ?? (rules ? engineName(rules, id) : local(id))
  const spellOf = (id: string) => (kind === 'spell' ? rules?.spells.get(id) : undefined)
  const subOf = (id: string) => {
    const s = spellOf(id)
    return s ? (s.level ? w.short(s.level) : 'cantrip') : ''
  }
  // Skills and tools in one list (the Skilled feat): a heading for each.
  const mixed = kind === 'proficiency' && new Set(options.map(o => o.id.split(':')[0])).size > 1
  const infoOf = (id: string) => (hasInfo(id, rules, kind) ? () => <OptionInfo id={id} desc={optOf(id)?.desc} /> : undefined)

  const why = (id: string, k: number): string | undefined =>
    k >= pick ? 'one too many'
    : selected.indexOf(id) !== k ? 'picked twice'
    : !optOf(id) ? 'not allowed here'
    // A spell one of your classes already knows (a warlock cantrip in the Book of Shadows).
    : kind === 'spell' && optOf(id)!.disabled ? optOf(id)!.disabled!.replace(/^A/, 'a')
    : undefined
  const bad = selected.some((id, k) => why(id, k))
  const left = choice.optional ? 0 : Math.max(0, pick - selected.length)
  const [showList, fold] = useFold(left === 0 && !bad, selected.join(','))

  const cantripsOnly = kind === 'spell' && options.length > 0 && options.every(o => spellOf(o.id)?.level === 0)
  const noun: [string, string] =
    kind === 'spell' ? (cantripsOnly ? ['cantrip', 'cantrips'] : ['spell', 'spells'])
    : kind === 'abilityBonus' ? ['ability', 'abilities']
    : kind === 'feat' ? ['feat', 'feats']
    : kind === 'proficiency' && /tool or instrument/i.test(choice.title) ? ['tool or instrument', 'tools and instruments']
    : kind === 'proficiency' && /instrument/i.test(choice.title) ? ['instrument', 'instruments']
    : mixed ? ['skill or tool', 'skills or tools']
    : kind === 'proficiency' ? ['proficiency', 'proficiencies']
    : kind === 'subclass' ? [choice.title.toLowerCase(), 'options']
    : ['option', 'options']

  const remove = (k: number) => { setHint(''); onChange(selected.filter((_, j) => j !== k)) }
  const tap = (id: string) => {
    setHint('')
    const k = selected.indexOf(id)
    if (k >= 0) { remove(k); return }
    const o = optOf(id)
    if (o?.disabled) { setHint(`${o.name}: ${o.disabled}.`); return }
    if (selected.length >= pick) {
      if (pick === 1) { onChange([id]); return }
      setHint(`All ${pick} are picked. Take one out above to change it.`)
      return
    }
    onChange([...selected, id])
  }

  const slots = Array.from({ length: Math.max(pick, selected.length) }, (_, k) => {
    const id = selected[k]
    const info = id ? infoOf(id) : undefined
    return (
      <PickSlot key={k} name={id ? nameOf(id) : undefined} sub={id ? subOf(id) : undefined} bad={id ? why(id, k) : undefined}
        on={k === selected.length} empty={`Pick ${an(noun[0])}`} onRemove={() => remove(k)}
        info={info ? { open: slotInfo === id, toggle: () => setSlotInfo(slotInfo === id ? null : id) } : undefined} />
    )
  })
  const openInfo = slotInfo && selected.includes(slotInfo) ? infoOf(slotInfo) : undefined

  const tiles: TileSpec[] = options.map(o => {
    const on = selected.includes(o.id)
    const def = spellOf(o.id)
    return {
      id: o.id,
      name: o.name,
      state: on ? 'picked' : o.disabled ? 'blocked' : 'open',
      tag: on ? 'Picked' : o.disabled ? o.disabled : /swap/.test(o.desc ?? '') ? 'Already a class spell' : '',
      facts: def ? spellFacts({ id: o.id, name: def.name, level: def.level, castingTime: def.castingTime }, def, false, true) : '',
      tags: def && <SpellTags spell={def} />,
      teaser: kind === 'option' ? teaserOf(o.desc) : undefined,
      group: def ? (def.level ? w.head(def.level) : 'Cantrips') : mixed ? (o.id.startsWith('skill:') ? 'Skills' : 'Tools') : o.group,
      info: infoOf(o.id),
    }
  })
  const prompt = options.length === 0 ? ''
    : left ? `Tap ${left === 1 ? an(noun[0]) : `${left} ${noun[1]}`}.`
    : pick === 1 ? 'Tap another to change it.'
    : 'All picked. Tap a pick to take it out.'

  return (
    <div className="ls">
      <CardHead title={choice.title} sub={choice.source && !choice.title.includes(choice.source) ? choice.source : undefined} left={left} bad={bad} fold={fold} />
      <div className="ls-parts"><div className="ls-part"><div className="ls-slots">{slots}</div></div></div>
      {openInfo && <div className="ls-card ls-slot-card">{openInfo()}</div>}
      <div className="ls-hint" aria-live="polite">{hint}</div>
      {showList && choice.widened && <div className="bf-info">{widenedNote(choice)}</div>}
      {showList && (
        <PickList prompt={prompt} tiles={tiles} onTap={tap} noun={noun[1]}
          groups={kind === 'spell' ? ['Cantrips', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(w.head)] : kind === 'feat' ? Object.values(FEAT_CATEGORY_NAMES) : mixed ? ['Skills', 'Tools'] : undefined}
          short={kind !== 'option' && kind !== 'spell'}
          legend={kind === 'spell' && options.some(o => spellOf(o.id)?.concentration || spellOf(o.id)?.ritual) ? <SpellTagLegend /> : undefined}
          empty={choice.empty ?? 'Nothing to choose from in the rules yet. Ask your DM to add it.'} />
      )}
    </div>
  )
}

// A 2024 background's ability scores: one of its three by 2 and another by 1,
// or all three by 1. Stored as three +1s, the same ability twice for the +2.
function SpreadCard({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const { options, selected } = choice
  const [hint, setHint] = useState('')
  const count = (id: string) => selected.filter(x => x === id).length
  const nameOf = (id: string) => options.find(o => o.id === id)?.name ?? ABILITY_NAMES[id as keyof typeof ABILITY_NAMES] ?? id
  const ids = [...new Set(selected)]
  const each = ids.length === 3
  const two = each ? undefined : ids.find(id => count(id) >= 2)
  const one = each ? undefined : ids.find(id => id !== two)
  const write = (a?: string, b?: string) => onChange([...(a ? [a, a] : []), ...(b ? [b] : [])])
  const badWhy = (id?: string) => (id && !options.some(o => o.id === id) ? 'not one of this background’s' : undefined)
  const bad = ids.some(id => badWhy(id)) || selected.length > 3
  const left = each ? 0 : (two ? 0 : 1) + (one ? 0 : 1)
  const [showList, fold] = useFold(left === 0 && !bad, selected.join(','))
  const tap = (id: string) => {
    setHint('')
    if (id === two) write(undefined, one)
    else if (id === one) write(two, undefined)
    else if (!two) write(id, one)
    else if (!one) write(two, id)
    else setHint('Both are used. Take one out above to change it.')
  }
  const tiles: TileSpec[] = options.map(o => ({
    id: o.id, name: o.name, state: o.id === two || o.id === one ? 'picked' : 'open', tag: o.id === two ? '+2' : o.id === one ? '+1' : '',
  }))
  const mode = (on: boolean, label: string, click: () => void) => (
    <button type="button" className={'ls-lv' + (on ? ' on' : '')} aria-pressed={on} onClick={() => { setHint(''); click() }}>{label}</button>
  )
  return (
    <div className="ls">
      <CardHead title={choice.title} sub={choice.source} left={left} bad={bad} fold={each ? undefined : fold} />
      <div className="ls-modes" role="group" aria-label="How the increases are spent">
        {mode(!each, '+2 and +1', () => { if (each) onChange([]) })}
        {mode(each, '+1 to all three', () => onChange(options.map(o => o.id)))}
      </div>
      <div className="ls-parts"><div className="ls-part"><div className="ls-slots">
        {each
          ? ids.map(id => <PickSlot key={id} name={nameOf(id)} sub="+1" bad={badWhy(id)} empty="" />)
          : <>
              <PickSlot name={two && nameOf(two)} sub={two ? '+2' : undefined} bad={badWhy(two)} on={!two} empty="+2 to…" onRemove={() => { setHint(''); write(undefined, one) }} />
              <PickSlot name={one && nameOf(one)} sub={one ? '+1' : undefined} bad={badWhy(one)} on={!!two && !one} empty="+1 to…" onRemove={() => { setHint(''); write(two, undefined) }} />
            </>}
      </div></div></div>
      <div className="ls-hint" aria-live="polite">{hint}</div>
      {showList && !each && <PickList prompt={!two ? 'Tap the ability that goes up by 2.' : !one ? 'Tap the one that goes up by 1.' : 'Done. Tap a picked ability to take it back.'}
        tiles={tiles} onTap={tap} noun="abilities" short empty="" />}
    </div>
  )
}

// The order feats are listed in when every category is on offer (2024).
const FEAT_GROUPS = [FEAT_CATEGORY_NAMES.general, FEAT_CATEGORY_NAMES.origin, FEAT_CATEGORY_NAMES['fighting-style'], FEAT_CATEGORY_NAMES['epic-boon']]

// An Ability Score Improvement: +1 to two abilities (the same one twice is +2),
// or a feat instead. Feats you can't take yet stay on the list, greyed, saying
// what they need.
function AsiCard({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const rules = useRules()
  const [hint, setHint] = useState('')
  const [featInfo, setFeatInfo] = useState(false)
  const feat = choice.selected.find(s => s.startsWith('feat:'))
  const w = useWords()
  // The 2024 Epic Boon is a feat first; its +2 is the exception.
  const boon = w.e24 && choice.title === 'Epic Boon'
  const [wantFeat, setWantFeat] = useState(!!feat || (boon && !choice.selected.length))
  const featMode = !!feat || wantFeat
  const abilities = choice.options.filter(o => !o.id.startsWith('feat:'))
  const feats = choice.options.filter(o => o.id.startsWith('feat:')).sort((a, b) => a.name.localeCompare(b.name))
  const ups = feat ? [] : choice.selected.slice(0, 2)
  const featName = (id: string) => (choice.options.find(o => o.id === id)?.name ?? (rules ? engineName(rules, id) : local(id))).replace(/^Feat: /, '')
  const abName = (id: string) => abilities.find(o => o.id === id)?.name ?? ABILITY_NAMES[id as keyof typeof ABILITY_NAMES] ?? id
  const featBad = feat && !feats.some(o => o.id === feat) ? 'not available, pick another' : undefined
  const upBad = (id: string) => (abilities.some(o => o.id === id) ? undefined : 'not allowed here')
  const left = featMode ? (feat ? 0 : 1) : Math.max(0, 2 - ups.length)
  const bad = featMode ? !!featBad : ups.some(id => upBad(id))
  const [showList, fold] = useFold(left === 0 && !bad, choice.selected.join(','))

  const setMode = (toFeat: boolean) => {
    setHint('')
    if (toFeat === featMode) return
    setWantFeat(toFeat)
    onChange([])
  }
  const tapAbility = (id: string) => {
    setHint('')
    if (ups.length < 2) { onChange([...ups, id]); return }
    const k = ups.indexOf(id)
    if (k >= 0) { onChange(ups.filter((_, j) => j !== k)); return }
    setHint('Both +1s are used. Take one out above to change it.')
  }
  const tapFeat = (id: string) => {
    setHint('')
    if (id === feat) { onChange([]); return }
    const o = feats.find(x => x.id === id)
    if (o?.disabled) { setHint(`${featName(id)}: ${o.disabled}.`); return }
    onChange([id])
  }

  const abilityTiles: TileSpec[] = abilities.map(o => {
    const n = ups.filter(x => x === o.id).length
    return { id: o.id, name: o.name, state: n ? 'picked' : 'open', tag: n ? `+${n}` : '' }
  })
  const featTiles: TileSpec[] = feats.map(o => ({
    id: o.id,
    name: featName(o.id),
    state: o.id === feat ? 'picked' : o.disabled ? 'blocked' : 'open',
    tag: o.id === feat ? 'Picked' : o.disabled ?? '',
    group: o.group,
    facts: !o.disabled && o.desc && !w.e24 ? `Needs ${o.desc.replace(/^(The|Proficiency) /, w => w.toLowerCase())}` : '',
    info: () => <OptionInfo id={o.id} />,
  }))

  return (
    <div className="ls">
      <CardHead title={choice.title} left={left} bad={bad} fold={fold} />
      <div className="ls-modes" role="group" aria-label="What you take">
        <button type="button" className={'ls-lv' + (featMode ? '' : ' on')} aria-pressed={!featMode} onClick={() => setMode(false)}>+2 to abilities</button>
        <button type="button" className={'ls-lv' + (featMode ? ' on' : '')} aria-pressed={featMode} disabled={feats.length === 0}
          title={feats.length ? undefined : 'No feats in the rules yet. Ask your DM.'} onClick={() => setMode(true)}>{boon ? 'An Epic Boon or other feat' : w.e24 ? 'Another feat' : 'A feat instead'}</button>
      </div>
      <div className="ls-parts"><div className="ls-part"><div className="ls-slots">
        {featMode
          ? <PickSlot name={feat ? featName(feat) : undefined} bad={featBad} on={!feat} empty="Pick a feat" onRemove={() => { setHint(''); onChange([]) }}
              info={feat ? { open: featInfo, toggle: () => setFeatInfo(!featInfo) } : undefined} />
          : [0, 1].map(k => (
              <PickSlot key={k} name={ups[k] ? abName(ups[k]) : undefined} sub={ups[k] ? '+1' : undefined} bad={ups[k] ? upBad(ups[k]) : undefined}
                on={k === ups.length} empty="+1 to…" onRemove={() => { setHint(''); onChange(ups.filter((_, j) => j !== k)) }} />
            ))}
      </div></div></div>
      {featMode && feat && featInfo && <div className="ls-card ls-slot-card"><OptionInfo id={feat} /></div>}
      <div className="ls-hint" aria-live="polite">{hint}</div>
      {showList && (featMode
        ? <PickList key="feats" tiles={featTiles} onTap={tapFeat} noun="feats" groups={boon ? [FEAT_CATEGORY_NAMES['epic-boon'], ...FEAT_GROUPS] : FEAT_GROUPS}
            prompt={feat ? 'Tap another feat to take it instead.' : 'Tap a feat to take it.'}
            empty="No feats in the rules yet. Ask your DM." />
        : <PickList key="abilities" tiles={abilityTiles} onTap={tapAbility} noun="abilities" short empty=""
            prompt={ups.length === 0 ? 'Tap an ability for +1. Tap it again for +2.'
              : ups.length === 1 ? `Tap another ability for +1, or ${abName(ups[0])} again for +2.`
              : 'Done. Tap a picked ability to take a +1 back.'} />)}
    </div>
  )
}

// ── Spells for one class ─────────────────────────────────────────────────────

// C and R in small circles after a spell's name: concentration, ritual.
function SpellTags({ spell }: { spell: SpellDef }) {
  if (!spell.concentration && !spell.ritual) return null
  return (
    <span className="ls-tags">
      {spell.concentration && <span className="ls-tag c" title="Concentration" aria-label="Concentration">C</span>}
      {spell.ritual && <span className="ls-tag r" title="Ritual" aria-label="Ritual">R</span>}
    </span>
  )
}

function SpellTagLegend() {
  return (
    <span className="ls-legend" aria-hidden>
      <span className="ls-tag c">C</span> concentration <span className="ls-tag r">R</span> ritual
    </span>
  )
}

// "1st-level evocation · concentration": what a spell is, for a list row.
// `tagged`: the row shows concentration and ritual as tags, so leave them out.
function spellFacts(s: SpellRef, def: SpellDef | undefined, withLevel: boolean, tagged = false, w = levelWords(null)): string {
  const school = def?.school ? def.school.toLowerCase() : ''
  const what = !withLevel ? school
    : s.level === 0 ? (school ? `${school} cantrip` : 'cantrip')
    : `${w.adj(s.level)}${school ? ` ${school}` : ''}`
  return [
    what,
    // "1 reaction, which you take when…" is too long for a row; the card has it.
    /bonus action/i.test(s.castingTime) ? 'bonus action' : /reaction/i.test(s.castingTime) ? 'reaction' : '',
    !tagged && def?.concentration ? 'concentration' : '',
    !tagged && def?.ritual ? 'ritual' : '',
  ].filter(Boolean).join(' · ')
}

const byLevelThenName = (a: SpellRef, b: SpellRef) => a.level - b.level || a.name.localeCompare(b.name)

// Ticking a spell moves it out of the open list into the chosen one above it,
// which keeps its level and school; unticking it there puts it back.
// `granted` are spells on this list that a feature already gives you: they sit
// in the chosen list locked, with the feature's name, and don't count toward
// `max`. `formula` says how `max` is worked out.
export function SpellPicker({ title, options, granted = [], selected, max, onChange, formula, chosenLabel = 'Chosen', emptyText, note, optional = false, spare = 0, limit }: {
  title: string; options: SpellRef[]; granted?: FeatureSpellRef[]; selected: string[]; max: number | null; onChange: (ids: string[]) => void
  formula?: string; chosenLabel?: string; emptyText?: string; note?: string
  /** A list the player may leave short (prepared spells): "room for N more". */
  optional?: boolean
  /** Places within `max` that may stay empty (spellbook places the DM allowed for copied spells). */
  spare?: number
  /** At most `room` of `ids` may be picked here (Eldritch Knight: spells from other schools); `why` says so. */
  limit?: { ids: Set<string>; room: number; why: string }
}) {
  const rules = useRules()
  const [filter, setFilter] = useState('')
  const [showInfo, setShowInfo] = useState<string | null>(null)
  const q = filter.trim().toLowerCase()
  const full = max != null && selected.length >= max
  const fromFeature = new Map(granted.map(g => [g.id, g.source]))
  const picked = new Set(selected)
  const limitFull = !!limit && selected.filter(id => limit.ids.has(id)).length >= limit.room
  const blocked = (id: string) => full || (limitFull && !!limit?.ids.has(id))
  const refOf = (id: string): SpellRef => {
    const def = rules?.spells.get(id)
    return options.find(o => o.id === id)
      ?? { id, name: def?.name ?? (rules ? engineName(rules, id) : local(id)), level: def?.level ?? 0, castingTime: def?.castingTime ?? '' }
  }
  const stale = new Set(selected.filter(id => !options.some(o => o.id === id) && !fromFeature.has(id)))
  const chosen = [...granted.filter(g => !picked.has(g.id)), ...selected.map(refOf)].sort(byLevelThenName)
  const byLevel = new Map<number, SpellRef[]>()
  for (const s of options) {
    if (picked.has(s.id) || fromFeature.has(s.id) || (q && !s.name.toLowerCase().includes(q))) continue
    ;(byLevel.get(s.level) ?? byLevel.set(s.level, []).get(s.level)!).push(s)
  }
  for (const list of byLevel.values()) list.sort((a, b) => a.name.localeCompare(b.name))

  const info = (s: SpellRef) => {
    const def = rules?.spells.get(s.id)
    return <>
      {def && <InfoToggle open={showInfo === s.id} onClick={() => setShowInfo(showInfo === s.id ? null : s.id)} />}
      {showInfo === s.id && def && <div className="bf-info-card"><SpellCard spell={def} /></div>}
    </>
  }
  const chosenRow = (s: SpellRef) => {
    const def = rules?.spells.get(s.id)
    const source = fromFeature.get(s.id)
    const on = picked.has(s.id)
    // Picked here AND given by a feature: the pick is the one to untick.
    const doubled = source != null && on
    const bad = stale.has(s.id) || doubled
    return (
      <div key={s.id} className="bf-check-row">
        <label className={'bf-check' + (bad ? ' bad' : source != null ? ' granted' : '')}>
          <input type="checkbox" checked disabled={source != null && !doubled}
            onChange={() => onChange(selected.filter(x => x !== s.id))} />
          <span className="bf-name">{s.name}</span>
          <span className="bf-cast"> · {spellFacts(s, def, true, false, levelWords(rules))}</span>
          {doubled ? <span className="bf-cast"> · you already know it from {source}, untick it</span>
            : source != null ? <span className="bf-from"> · from {source}</span>
            : stale.has(s.id) ? <span className="bf-cast"> · not allowed here, untick it</span> : null}
        </label>
        {info(s)}
      </div>
    )
  }
  const openRow = (s: SpellRef) => {
    const facts = spellFacts(s, rules?.spells.get(s.id), false)
    const off = blocked(s.id)
    return (
      <div key={s.id} className="bf-check-row">
        <label className={'bf-check' + (off ? ' off' : '')} title={!full && off ? limit?.why : undefined}>
          <input type="checkbox" checked={false} disabled={off} onChange={() => onChange([...selected, s.id])} />
          <span className="bf-name">{s.name}</span>
          {facts && <span className="bf-cast"> · {facts}</span>}
        </label>
        {info(s)}
      </div>
    )
  }
  const left = max != null ? max - selected.length : null
  // Of what's left, how many the player still has to pick (the rest is spare room).
  const owed = left != null ? Math.max(0, left - spare) : null
  const extraFromFeatures = granted.filter(g => !picked.has(g.id)).length
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">
        {title} <span className="bf-count">{selected.length}{max != null ? `/${max}` : ''}{extraFromFeatures > 0 && ` + ${extraFromFeatures} from features`}</span>
      </div>
      {formula && max != null && <div className="bf-formula">{formula} = <b>{max}</b></div>}
      {note && <div className="bf-info">{note}</div>}
      {limit && <div className="bf-info">{limit.why}</div>}
      <div className="bf-chosen">
        <div className="bf-chosen-head">{chosenLabel}{left != null && left > 0
          ? <span className="bf-count">{optional || !owed ? `room for ${left} more` : `${owed} more to choose${left > owed ? `, room for ${left - owed} copied` : ''}`}</span>
          : null}</div>
        {chosen.length > 0
          ? <div className="bf-checks bf-spells">{chosen.map(chosenRow)}</div>
          : <div className="bf-info">{emptyText ?? 'Nothing yet. Tick spells in the list below.'}</div>}
      </div>
      {byLevel.size > 0 || q ? <>
        <input className="field bf-filter" placeholder="Filter spells…" value={filter} onChange={e => setFilter(e.target.value)} />
        <div className="bf-checks bf-spells">
          {[...byLevel].sort((a, b) => a[0] - b[0]).map(([lvl, list]) => (
            <div key={lvl}>
              <div className="bf-spell-level">{lvl === 0 ? 'Cantrips' : levelWords(rules).head(lvl)}</div>
              {list.map(openRow)}
            </div>
          ))}
          {byLevel.size === 0 && <div className="bf-info">No spell matches “{filter.trim()}”.</div>}
        </div>
      </> : null}
    </div>
  )
}

// ── Class spells, level by level ─────────────────────────────────────────────

// The Eldritch Knight's school rule as a picker limit: how many of the options
// from other schools fit in this pick.
function schoolLimit(choice: PendingChoice, rules: Rules | null): { ids: Set<string>; room: number; why: string } | undefined {
  const p = choice.spells
  if (!p?.schools?.length || p.offSchoolRoom == null || !rules) return undefined
  const schools = new Set(p.schools.map(s => s.toLowerCase()))
  const ids = new Set(p.options.filter(o => {
    const def = rules.spells.get(o.id)
    return !!def && def.level >= 1 && !schools.has(def.school.toLowerCase())
  }).map(o => o.id))
  const list = p.schools.map(s => s.toLowerCase()).join(' or ')
  const why = p.offSchoolRoom > 0
    ? `${p.offSchoolRoom === 1 ? 'One' : p.offSchoolRoom} of the spells here may be from a school other than ${list}.`
    : `Spells here must be ${list}: you have no room for one from another school at this level.`
  return { ids, room: p.offSchoolRoom, why }
}

// A level's class spell picks as one card, the way a game's level-up screen
// does it: a slot for each new cantrip and spell (or spellbook page), the
// optional swap on its own row as "replace this one → with this one", the
// spells the class already has, and tiles to tap. Each slot has its own tiles:
// the swap's first slot lists the spells you know, its second what can come
// in. A tap fills the highlighted slot; tapping a pick again, or its ×, takes
// it out. In 2024 a class may trade a cantrip each level as well, on a row of
// its own.
type SwapPart = 'swap' | 'cantripSwap'
type SpellPart = 'cantrips' | 'spells' | SwapPart
// Where taps go: a part, with a swap split into the one given up and the one
// taken ("out" and "in" for a spell, "cout" and "cin" for a cantrip).
type SpellFocus = 'cantrips' | 'spells' | 'out' | 'in' | 'cout' | 'cin'
const partOf = (f: SpellFocus): SpellPart => (f === 'out' || f === 'in' ? 'swap' : f === 'cout' || f === 'cin' ? 'cantripSwap' : f)
const isOut = (f: SpellFocus) => f === 'out' || f === 'cout'
const isIn = (f: SpellFocus) => f === 'in' || f === 'cin'
type TileState = 'picked' | 'known' | 'out' | 'other' | 'blocked' | 'open'

export function LevelSpells({ choices, onChange }: { choices: PendingChoice[]; onChange: (c: PendingChoice, sel: string[]) => void }) {
  const byClass = new Map<string, PendingChoice[]>()
  for (const c of choices) {
    if (!c.spells) continue
    const list = byClass.get(c.spells.classId) ?? []
    byClass.set(c.spells.classId, [...list, c])
  }
  return <>{[...byClass].map(([cid, cs]) => <LevelSpellCard key={cid} choices={cs} onChange={onChange} />)}</>
}

function LevelSpellCard({ choices, onChange }: { choices: PendingChoice[]; onChange: (c: PendingChoice, sel: string[]) => void }) {
  const rules = useRules()
  const get = (part: SpellPart) => choices.find(c => c.spells!.part === part)
  const cantrips = get('cantrips')
  const spells = get('spells')
  const w = useWords()
  // A replacement picked before the spell it replaces: held here (the build
  // stores the pair as [out, in]) until that spell is picked too.
  const [pending, setPending] = useState<Record<SwapPart, string | null>>({ swap: null, cantripSwap: null })
  const hold = (part: SwapPart, id: string | null) => setPending(x => ({ ...x, [part]: id }))
  const pairOf = (part: SwapPart) => {
    const c = get(part)
    const [out, savedIn] = (c?.selected ?? []) as (string | undefined)[]
    return { part, c, out, inn: savedIn ?? (out ? undefined : pending[part] ?? undefined) }
  }
  const swap = pairOf('swap')
  const cswap = pairOf('cantripSwap')
  const p = (cantrips ?? spells ?? swap.c ?? cswap.c)!.spells!
  const [userFocus, setUserFocus] = useState<SpellFocus | null>(null)
  const [level, setLevel] = useState<number | null>(null)
  const [filter, setFilter] = useState('')
  const [info, setInfo] = useState<string | null>(null)
  const [hint, setHint] = useState('')

  const ref = (id: string): SpellRef => {
    const def = rules?.spells.get(id)
    return { id, name: def?.name ?? (rules ? engineName(rules, id) : local(id)), level: def?.level ?? 0, castingTime: def?.castingTime ?? '' }
  }
  const name = (id: string) => ref(id).name
  const knownSpells = [...(p.known ?? [])].sort(byLevelThenName)
  const knownCantrips = [...(p.knownCantrips ?? [])].sort(byLevelThenName)
  const knownIds = new Set([...knownSpells, ...knownCantrips].map(s => s.id))

  // Which slots the tiles fill: the one tapped last, else the first with room.
  const hasRoom = (c?: PendingChoice) => !!c && c.selected.length < c.pick
  const auto: SpellFocus | null = hasRoom(cantrips) ? 'cantrips' : hasRoom(spells) ? 'spells'
    : swap.out && !swap.inn ? 'in' : !swap.out && swap.inn ? 'out'
    : cswap.out && !cswap.inn ? 'cin' : !cswap.out && cswap.inn ? 'cout' : null
  const focus: SpellFocus = (userFocus && get(partOf(userFocus)) ? userFocus : null) ?? auto
    ?? (spells?.pick ? 'spells' : cantrips?.pick ? 'cantrips' : swap.c ? 'out' : cswap.c ? 'cout' : spells ? 'spells' : 'cantrips')
  const fc = get(partOf(focus))!
  // Whether the tiles are cantrips, and the swap that goes with them.
  const cantripSide = focus === 'cantrips' || focus === 'cout' || focus === 'cin'
  const pair = cantripSide ? cswap : swap
  const { out, inn } = pair
  const knownHere = cantripSide ? knownCantrips : knownSpells
  const thing = cantripSide ? 'cantrip' : 'spell'
  const mine = isOut(focus) ? (out ? [out] : []) : isIn(focus) ? (inn ? [inn] : []) : fc.selected
  // The school rule limits what comes in, not what's given up.
  const limit = isOut(focus) ? undefined : schoolLimit(fc, rules)
  const limitFull = !!limit && mine.filter(id => limit.ids.has(id)).length >= limit.room
  // Picks made in the level's other slots, named for the tiles.
  const otherPicked = new Map<string, string>()
  if (cantripSide && focus !== 'cantrips') cantrips?.selected.forEach(id => otherPicked.set(id, 'New this level'))
  if (!cantripSide && focus !== 'spells') spells?.selected.forEach(id => otherPicked.set(id, spells.spells!.mode === 'spellbook' ? 'Added this level' : 'New this level'))
  if (!isIn(focus) && inn) otherPicked.set(inn, 'Replacement')

  const stateOf = (id: string): TileState =>
    mine.includes(id) ? 'picked'
    // Replace this one: the tiles are the spells you know, any of them.
    : isOut(focus) ? 'open'
    : id === out ? 'out'
    : knownIds.has(id) ? 'known'
    : otherPicked.has(id) ? 'other'
    : limit && limitFull && limit.ids.has(id) ? 'blocked'
    : 'open'
  // A patron's expanded spells: on this list only through the subclass.
  const addedBy = (id: string) => (isOut(focus) ? undefined : fc.spells!.added?.[id])
  const tagOf = (id: string, st: TileState) =>
    st === 'picked' ? (isOut(focus) ? 'Replacing' : isIn(focus) ? 'Replacement' : 'Picked')
    : st === 'known' ? (w.e24 && !cantripSide ? 'You have it' : 'Known') : st === 'out' ? 'Being replaced'
    : st === 'other' ? otherPicked.get(id)! : st === 'blocked' ? 'Other school' : addedBy(id) ?? ''

  const unpick = (f: SpellFocus, id: string) => {
    setHint('')
    setUserFocus(f)
    const sw = partOf(f) === 'cantripSwap' ? cswap : swap
    // Taking out the spell given up keeps its replacement, waiting for another.
    if (isOut(f)) { hold(sw.part, sw.inn ?? null); onChange(sw.c!, []); return }
    if (isIn(f)) { if (sw.out) onChange(sw.c!, [sw.out]); else hold(sw.part, null); return }
    const c = get(partOf(f))!
    onChange(c, c.selected.filter(x => x !== id))
  }
  const pick = (id: string) => {
    const st = stateOf(id)
    setHint('')
    if (st === 'picked') { unpick(focus, id); return }
    if (st === 'out') { setHint(`You're replacing ${name(id)} at this level.`); return }
    if (st === 'known') {
      setHint(`You already ${w.e24 ? 'have' : 'know'} ${name(id)}.${pair.c && !isIn(focus) ? ` To trade it for another, use Replace a ${thing}.` : ''}`)
      return
    }
    if (st === 'other') { setHint(`${name(id)} is already picked at this level.`); return }
    if (st === 'blocked') { setHint(limit!.why); return }
    if (isOut(focus)) {
      onChange(fc, [id, ...(inn ? [inn] : [])])
      hold(pair.part, null)
      setUserFocus(inn ? null : cantripSide ? 'cin' : 'in')
      return
    }
    if (isIn(focus)) {
      if (out) { onChange(fc, [out, id]); setUserFocus(null) }
      else { hold(pair.part, id); setUserFocus(cantripSide ? 'cout' : 'out') }
      return
    }
    if (fc.selected.length >= fc.pick) {
      if (fc.pick === 1) { onChange(fc, [id]); return }
      setHint(fc.pick ? `All ${fc.pick} are picked. Take one out above to change it.` : 'Nothing to pick here at this level.')
      return
    }
    const next = [...fc.selected, id]
    onChange(fc, next)
    if (next.length >= fc.pick) setUserFocus(null)
  }

  // The slots.
  const badWhy = (c: PendingChoice, id: string, k: number): string | undefined => {
    const fromFeature = c.spells!.doubled.find(d => d.id === id)
    if (k >= c.pick) return c.pick ? 'one too many' : 'nothing to pick here'
    if (fromFeature) return `you ${w.e24 ? 'have' : 'know'} it from ${fromFeature.source}`
    if (!c.spells!.options.some(o => o.id === id)) return 'not allowed here'
    return undefined
  }
  const slot = (key: string, part: SpellFocus, id: string | null, on: boolean, empty: string, why?: string, gone = false) => (
    <div key={key} className={'ls-slot' + (id ? ' full' : '') + (on ? ' on' : '') + (why ? ' bad' : '') + (gone ? ' out' : '')}>
      <button type="button" className="ls-slot-main" onClick={() => { setUserFocus(part); setHint(''); openList() }}>
        {id ? <>
          <span className="ls-slot-name">{name(id)}{rules?.spells.get(id) && <SpellTags spell={rules.spells.get(id)!} />}</span>
          <span className="ls-slot-l">{ref(id).level ? w.short(ref(id).level) : 'cantrip'}{why ? ` · ${why}` : ''}</span>
        </> : empty}
      </button>
      {id && <button type="button" className="ls-x" aria-label={`Take out ${name(id)}`} title="Take it out" onClick={() => unpick(part, id)}>×</button>}
    </div>
  )
  const pickSlots = (part: 'cantrips' | 'spells', c: PendingChoice) => {
    const n = Math.max(c.pick, c.selected.length)
    const firstEmpty = c.selected.length
    return Array.from({ length: n }, (_, k) => {
      const id = c.selected[k] ?? null
      return slot(`${part}-${k}`, part, id, focus === part && k === firstEmpty, part === 'cantrips' ? 'Pick a cantrip' : 'Pick a spell', id ? badWhy(c, id, k) : undefined)
    })
  }
  const owed = (c?: PendingChoice) => (c ? Math.max(0, c.pick - c.selected.length) : 0)
  // A half-made swap counts as one left: either side waiting for the other.
  const left = owed(cantrips) + owed(spells) + [swap, cswap].filter(s => !!s.out !== !!s.inn).length
  const outWhy = (s: typeof swap) => (s.out && !(s.part === 'swap' ? knownSpells : knownCantrips).some(x => x.id === s.out) ? `not ${w.e24 ? 'yours' : 'known'} before this level` : undefined)
  const inWhy = (s: typeof swap) => (s.inn && s.c ? (s.c.spells!.doubled.some(d => d.id === s.inn) ? `you ${w.e24 ? 'have' : 'know'} it from a feature` : !s.c.spells!.options.some(o => o.id === s.inn) ? 'not allowed here' : undefined) : undefined)
  const anyBad = [cantrips, spells].some(c => !!c && c.selected.some((id, k) => badWhy(c, id, k))) || [swap, cswap].some(s => !!outWhy(s) || !!inWhy(s))
  const cap = p.maxSpellLevel
  // Once the level's picks are made the tiles fold away, and again after any
  // pick that leaves them made (the swap is optional: tapping either of its
  // slots opens them again, with that slot's list).
  const picksKey = [cantrips?.selected, spells?.selected, swap.c?.selected, cswap.c?.selected].map(s => (s ?? []).join(',')).join('|') + `|${pending.swap ?? ''}|${pending.cantripSwap ?? ''}`
  const [showList, fold, openList] = useAutoFold(left === 0 && !anyBad, picksKey)

  // The tiles: what can go in the focused slot, with what you already know
  // shown alongside (dimmed), grouped by spell level. For the spell to
  // replace, just the spells you know.
  const pool = new Map<string, SpellRef>()
  if (isOut(focus)) for (const s of knownHere) pool.set(s.id, s)
  else {
    for (const s of fc.spells!.options) pool.set(s.id, s)
    for (const s of knownHere) pool.set(s.id, s)
    for (const id of otherPicked.keys()) if (!pool.has(id)) pool.set(id, ref(id))
  }
  const all = [...pool.values()]
  const levels = [...new Set(all.map(s => s.level))].sort((a, b) => a - b)
  const shownLevel = level != null && levels.includes(level) ? level : null
  const q = filter.trim().toLowerCase()
  const shown = all.filter(s => (shownLevel == null || s.level === shownLevel) && (!q || s.name.toLowerCase().includes(q)))
  const groups = levels.map(l => [l, shown.filter(s => s.level === l)
    .sort((a, b) => Number(!!addedBy(b.id)) - Number(!!addedBy(a.id)) || a.name.localeCompare(b.name))] as const).filter(([, list]) => list.length)

  const learn = w.e24 && !cantripSide ? 'prepare' : 'learn'
  const forWhat = isOut(focus)
    ? (out ? `Replacing ${name(out)}. Tap another of your ${thing}s to change it.`
      : inn ? `Tap the ${thing} ${name(inn)} replaces.` : `Tap the ${thing} you want to replace.`)
    : isIn(focus)
    ? (inn ? (out ? `${name(inn)} replaces ${name(out)}. Tap another to change it.` : `${name(inn)} is picked. Now pick the ${thing} it replaces.`)
      : out ? `Tap the ${thing} that replaces ${name(out)}.` : `Tap the ${thing} to ${learn} in its place.`)
    : fc.pick === 0 ? 'Nothing to pick here at this level.'
    : owed(fc) ? `Tap ${owed(fc) === 1 ? (focus === 'cantrips' ? 'a cantrip' : 'a spell') : `${owed(fc)} ${focus === 'cantrips' ? 'cantrips' : 'spells'}`} to ${fc.spells!.mode === 'spellbook' && focus === 'spells' ? 'add to your spellbook' : learn}.`
    : 'All picked. Tap a pick to take it out.'

  const swapRow = (s: typeof swap, outF: SpellFocus, inF: SpellFocus, what: string) => s.c && (
    <div className="ls-part ls-part-swap">
      <div className="ls-k">Replace a {what} <span className="ls-n">optional</span></div>
      <div className="ls-swap">
        <div className="ls-swap-side">
          <div className="ls-swap-l">Replace this one</div>
          {slot(outF, outF, s.out ?? null, showList && focus === outF, `Pick one of your ${what}s`, outWhy(s), true)}
        </div>
        <span className="ls-arrow" aria-hidden>→</span>
        <div className="ls-swap-side">
          <div className="ls-swap-l">With this one</div>
          {slot(inF, inF, s.inn ?? null, showList && focus === inF, 'Pick its replacement', inWhy(s))}
        </div>
      </div>
    </div>
  )

  return (
    <div className="ls">
      <div className="ls-head">
        <span className="ls-title">{p.className} spells</span>
        <span className="ls-head-end">
          <span className={'ls-state' + (anyBad ? ' bad' : left ? ' open' : ' done')}>{anyBad ? 'Check the red ones' : left ? `${left} to pick` : 'Done'}</span>
          {fold}
        </span>
      </div>

      <div className="ls-parts">
        {cantrips && (
          <div className="ls-part">
            <div className="ls-k">New cantrip{cantrips.pick === 1 ? '' : 's'} <span className="ls-n">{cantrips.selected.length}/{cantrips.pick}</span></div>
            <div className="ls-slots">{pickSlots('cantrips', cantrips)}</div>
          </div>
        )}
        {spells && (
          <div className="ls-part">
            <div className="ls-k">
              {spells.spells!.mode === 'spellbook' ? 'Added to your spellbook' : `New spell${spells.pick === 1 ? '' : 's'}`}
              <span className="ls-n">{spells.selected.length}/{spells.pick}{cap ? ` · up to ${w.short(cap)}` : ''}</span>
            </div>
            <div className="ls-slots">{pickSlots('spells', spells)}</div>
          </div>
        )}
        {swapRow(swap, 'out', 'in', 'spell')}
        {swapRow(cswap, 'cout', 'cin', 'cantrip')}
      </div>

      {/* Not while the cards for the spell to replace are open: they are these spells. */}
      {(knownCantrips.length > 0 || knownSpells.length > 0) && !(showList && isOut(focus)) && (
        <div className="ls-known">
          <div className="ls-k">{p.mode === 'spellbook' ? 'Your spellbook so far' : 'Your spells'}</div>
          <div className="ls-chips">
            {knownCantrips.map(s => <span key={s.id} className={'ls-chip cantrip' + (s.id === cswap.out ? ' out' : '')}>{s.name} <span className="ls-chip-l">cantrip</span></span>)}
            {knownSpells.map(s => <span key={s.id} className={'ls-chip' + (s.id === swap.out ? ' out' : '')}>{s.name} <span className="ls-chip-l">{w.short(s.level)}</span></span>)}
          </div>
        </div>
      )}
      <div className="ls-hint" aria-live="polite">{hint}</div>

      {showList && <div className="ls-pick">
        <div className="ls-for">{forWhat}</div>
        {limit && !cantripSide && <div className="bf-info">{limit.why}</div>}
        <div className="ls-tools">
          <input className="field ls-search" placeholder={`Search ${isOut(focus) ? 'your ' : ''}${thing}s`} value={filter} onChange={e => setFilter(e.target.value)} />
          {levels.length > 1 && <>
            <button type="button" className={'ls-lv' + (shownLevel == null ? ' on' : '')} onClick={() => setLevel(null)}>All</button>
            {levels.map(l => <button key={l} type="button" className={'ls-lv' + (shownLevel === l ? ' on' : '')} onClick={() => setLevel(l)}>{l ? w.tab(l) : 'Cantrips'}</button>)}
          </>}
          {(focus === 'spells' || focus === 'in') && p.next && <span className="ls-lock">{w.e24 ? w.head(p.next.spellLevel) : w.short(p.next.spellLevel)} at {p.next.at}</span>}
          {all.some(sp => rules?.spells.get(sp.id)?.concentration || rules?.spells.get(sp.id)?.ritual) && <SpellTagLegend />}
        </div>
        {groups.map(([l, list]) => (
          <div key={l}>
            {!cantripSide && <div className="ls-grid-h">{l ? w.head(l) : 'Cantrips'}</div>}
            <div className="ls-grid">
              {list.flatMap(s => {
                const def = rules?.spells.get(s.id)
                const st = stateOf(s.id)
                const tag = tagOf(s.id, st)
                const facts = spellFacts(s, def, false, true)
                const tile = (
                  <div key={s.id} className={'ls-tile ' + st + (st === 'open' && addedBy(s.id) ? ' added' : '') + (def && info === s.id ? ' info-open' : '')}>
                    <button type="button" className="ls-tile-main" aria-pressed={st === 'picked'} onClick={() => pick(s.id)}>
                      <span className="ls-tile-name">{s.name}{def && <SpellTags spell={def} />}</span>
                      <span className="ls-tile-facts">{[tag, facts].filter(Boolean).join(' · ')}</span>
                    </button>
                    {def && <InfoToggle open={info === s.id} onClick={() => setInfo(info === s.id ? null : s.id)} />}
                  </div>
                )
                return info === s.id && def ? [tile, <div key={`${s.id}-card`} className="ls-card"><SpellCard spell={def} /></div>] : [tile]
              })}
            </div>
          </div>
        ))}
        {groups.length === 0 && <div className="bf-info">{q ? `No spell matches “${filter.trim()}”.` : isOut(focus) ? `You ${w.e24 ? 'have' : 'know'} no ${thing}s to replace yet.` : `No ${thing}s to pick here.`}</div>}
      </div>}
    </div>
  )
}

// One of a level's choices: a feature's, or a class spell pick.
export function LevelChoice({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  if (choice.spells) return <LevelSpells choices={[choice]} onChange={(_, sel) => onChange(sel)} />
  return <ChoicePicker choice={choice} onChange={onChange} />
}

// What one class's spells are now, with the level each was learned at, and how
// the class may change them. Read-only: picks are made level by level.
function SpellsNow({ sc, list }: { sc: SpellcastingInfo; list: Sheet['spells'][number] | undefined }) {
  const w = useWords()
  // A feature's spells (Light Domain's light, Pact of the Chain's find
  // familiar) go on their own row, not with the picks.
  const fromFeature = new Map<string, string>()
  for (const s of [...sc.fromFeatures.cantrips, ...sc.fromFeatures.spells]) fromFeature.set(s.id, `${s.name} (${s.source})`)
  for (const s of [...(list?.cantrips ?? []), ...(list?.spells ?? []), ...(list?.always ?? [])]) {
    const from = list?.from?.[s.id]
    if (from && !fromFeature.has(s.id)) fromFeature.set(s.id, `${s.name} (${from}${list?.notes?.[s.id] ? `; ${list.notes[s.id]}` : ''})`)
  }
  const mine = (l: SpellRef[]) => l.filter(s => !fromFeature.has(s.id))
  const always = mine([...(list?.always ?? [])]).sort(byLevelThenName)
  const at = (s: SpellRef) => sc.learnedAt[s.id]
  const copied = new Set((sc.copied ?? []).map(s => s.id))
  const fmt = (s: SpellRef) => `${s.name}${s.level ? ` (${w.short(s.level)})` : ''}${copied.has(s.id) ? ', copied' : at(s) ? `, ${w.e24 ? 'picked at level' : 'level'} ${at(s)}` : ''}`
  const cantrips = mine(list?.cantrips ?? [])
  const spells = sc.mode === 'prepared' ? [] : mine([...(list?.spells ?? [])]).sort(byLevelThenName)
  const features = [...fromFeature.values()]
  return (
    <div className="bf-now">
      <div className="bf-now-head">{sc.className}</div>
      {cantrips.length > 0 && <div className="bf-now-row"><span className="bf-now-k">Cantrips</span> {cantrips.map(fmt).join(' · ')}</div>}
      {spells.length > 0 && <div className="bf-now-row"><span className="bf-now-k">{sc.mode === 'spellbook' ? 'Spellbook' : w.e24 ? 'Prepared' : 'Known'}</span> {spells.map(fmt).join(' · ')}</div>}
      {always.length > 0 && <div className="bf-now-row"><span className="bf-now-k">{sc.mode === 'known' && !w.e24 ? 'Always known' : 'Always prepared'}</span> {always.map(s => `${s.name}${s.level ? ` (${w.short(s.level)})` : ''}`).join(' · ')}</div>}
      {features.length > 0 && <div className="bf-now-row"><span className="bf-now-k">From features</span> {features.join(' · ')}</div>}
      {sc.added && sc.added.spells.length > 0 && (
        <div className="bf-now-row"><span className="bf-now-k">{sc.added.from} adds to your list</span> {sc.added.spells.map(s => `${s.name} (${w.short(s.level)})`).join(' · ')}</div>
      )}
      {!cantrips.length && !spells.length && !features.length && !always.length && <div className="bf-now-row bf-count">Nothing picked yet.</div>}
      <div className="bf-now-rule">{sc.replaceRule}</div>
    </div>
  )
}

// The lists a caster keeps outside the levels, changed after a long rest or in
// play: a prepared caster's usual spells, a wizard's prepared and copied ones.
// Not shown for now (the user took the prepared spells section out, 2026-12-09);
// kept for when it comes back.
export function PreparedPickers({ sc, sheet, build, setSpells, withCopied = false }: {
  sc: SpellcastingInfo; sheet: Sheet; build: Build
  setSpells: (classId: string, part: 'spells' | 'prepared' | 'copied', ids: string[]) => void
  /** Also the places for spells copied in play (the full form; not a level-up). */
  withCopied?: boolean
}) {
  const picked = build.spells[sc.classId] ?? { cantrips: [], spells: [] }
  if (sc.maxSpellLevel === 0) return null
  if (sc.mode === 'prepared') {
    return (
      <SpellPicker title={`${sc.className} spells you usually prepare (optional; for the cheat sheet)`} options={sc.options.spells} granted={sc.fromFeatures.spells}
        selected={picked.spells} max={sc.spellsAllowed} formula={sc.spellsFormula} chosenLabel="Usually prepared" optional note={sc.spellsNote}
        onChange={ids => setSpells(sc.classId, 'spells', ids)} />
    )
  }
  if (sc.mode !== 'spellbook') return null
  const bookIds = new Set((sheet.spells.find(l => l.source === sc.className)?.spells ?? []).map(s => s.id))
  const copied = picked.copied ?? []
  const extra = sc.spellbookExtra ?? 0
  return <>
    {withCopied && (extra > 0 || copied.length > 0
      ? <SpellPicker title={`${sc.className}: spells copied into your spellbook`}
          options={sc.options.spells.filter(s => !bookIds.has(s.id) || copied.includes(s.id))}
          selected={copied} max={extra} optional chosenLabel="Copied" emptyText="None copied yet."
          note={`Your DM allowed ${extra} place${extra === 1 ? '' : 's'} for spells you copy from scrolls or other books; ${extra === 1 ? 'it can' : 'they can'} stay empty until you find one.`}
          onChange={ids => setSpells(sc.classId, 'copied', ids)} />
      : <div className="bf-info">Copied a spell from a scroll or another spellbook? Ask your DM to allow it; each one they allow adds a place for it here.</div>)}
    {sc.preparedAllowed != null && (
      <SpellPicker title={`${sc.className}: spells prepared (optional)`} options={sc.options.spells.filter(s => bookIds.has(s.id))}
        selected={picked.prepared ?? []} max={sc.preparedAllowed} formula={sc.preparedFormula} optional
        chosenLabel="Prepared" emptyText="None marked yet. Pick from your spellbook below; prepared spells are the ones on your cheat sheet."
        onChange={ids => setSpells(sc.classId, 'prepared', ids)} />
    )}
  </>
}

// Spells a feature gives you that aren't on any of your classes' lists
// (Thaumaturgy from Infernal Legacy for a warlock), so no picker above shows
// them. Listed the same way: ticked, locked, with where they came from.
function featureSpellsOffList(sheet: Sheet): FeatureSpellRef[] {
  const shown = new Set(sheet.spellcasting.flatMap(sc => [...sc.fromFeatures.cantrips, ...sc.fromFeatures.spells].map(s => s.id)))
  return sheet.spells
    .filter(l => !sheet.spellcasting.some(sc => sc.className === l.source))
    .flatMap(l => [...l.cantrips, ...l.spells].map(s => ({ ...s, source: l.source })))
    .filter(s => !shown.has(s.id))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

function OffListFeatureSpells({ sheet }: { sheet: Sheet }) {
  const rules = useRules()
  const [showInfo, setShowInfo] = useState<string | null>(null)
  const list = featureSpellsOffList(sheet)
  if (!list.length) return null
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">{sheet.spellcasting.length ? 'Other spells from your features' : 'Spells from your features'}</div>
      <div className="bf-checks bf-spells">
        {list.map(s => {
          const def = rules?.spells.get(s.id)
          return (
            <div key={s.id} className="bf-check-row">
              <label className="bf-check granted">
                <input type="checkbox" checked disabled readOnly />
                {s.name}
                <span className="bf-cast"> · {s.level === 0 ? 'cantrip' : levelWords(rules).head(s.level).toLowerCase()}</span>
                <span className="bf-from"> · from {s.source}</span>
              </label>
              {def && <InfoToggle open={showInfo === s.id} onClick={() => setShowInfo(showInfo === s.id ? null : s.id)} />}
              {showInfo === s.id && def && <div className="bf-info-card"><SpellCard spell={def} /></div>}
            </div>
          )
        })}
      </div>
      <div className="bf-info">These come with your species or features; if there's a choice, it's made there, above.</div>
    </div>
  )
}

// ── Languages and skills from species and background, as one list ────────────

// A species and a background can each ask for languages (High Elf: one,
// Acolyte: two) or skills (Half-Elf: two). Rather than one picker per source,
// the player gets one list per kind with the total to pick, and the picks are
// shared out over the sources behind the scenes. Pools can differ (a background
// may only offer some skills), so the sharing is a matching, and an option that
// can't fit anywhere any more is greyed out.

type OriginFamily = 'language' | 'skill'

const familyOf = (c: PendingChoice): OriginFamily | null =>
  c.kind === 'skill' ? 'skill'
  : c.kind === 'proficiency' && c.pool?.length && c.pool.every(id => id.startsWith('language:')) ? 'language'
  : null

/** A choice's own id ("insight") for a proficiency id as the origin lists it ("skill:insight"). */
const choiceId = (family: OriginFamily, profId: string) => (family === 'skill' ? profId.replace(/^skill:/, '') : profId)

/**
 * Shares `items` out over `choices` (each holds up to `room[i]`), only where
 * `fits(i, id)`. Each item tries `prefer` first so picks stay where they were.
 * Returns item → choice index, or null when they can't all be placed.
 */
function shareOut(room: number[], items: string[], fits: (i: number, id: string) => boolean, prefer: Map<string, number>): Map<string, number> | null {
  const slots = room.flatMap((n, i) => Array<number>(Math.max(0, n)).fill(i))
  const owner: (string | null)[] = slots.map(() => null)
  const place = (id: string, seen: boolean[]): boolean => {
    const p = prefer.get(id)
    const order = slots.map((_, s) => s).sort((a, b) => Number(slots[b] === p) - Number(slots[a] === p))
    for (const s of order) {
      if (seen[s] || !fits(slots[s], id)) continue
      seen[s] = true
      if (owner[s] == null || place(owner[s]!, seen)) { owner[s] = id; return true }
    }
    return false
  }
  for (const id of items) if (!place(id, slots.map(() => false))) return null
  const at = new Map<string, number>()
  owner.forEach((id, s) => { if (id != null) at.set(id, slots[s]) })
  return at
}

// ── Tick lists: languages and skills ─────────────────────────────────────────
//
// What you have is one row at the top ("Knows"); the rest is a grid of tick
// boxes. Ticking one moves it up into the row, unticking it there puts it back.
// The grid folds away once every pick is made, and the button opens it again.

const STANDARD_LANGUAGES = new Set(['common', 'dwarvish', 'elvish', 'giant', 'gnomish', 'goblin', 'halfling', 'orc'])
const EXOTIC_LANGUAGES = new Set(['abyssal', 'celestial', 'draconic', 'deep-speech', 'infernal', 'primordial', 'sylvan', 'undercommon'])
const LANGUAGE_GROUPS = ['Standard', 'Rare', 'Exotic', 'Other']
// 2024 sorts them differently (Draconic is a standard one), and its ruleset
// says which are rare.
const languageGroup = (rules: Rules | null, id: string) => {
  const k = id.slice(id.indexOf(':') + 1)
  if (rules?.ruleset.edition === '2024') {
    const l = rules.ruleset.languages.find(x => x.id === k)
    return l ? (l.rare ? 'Rare' : 'Standard') : 'Other'
  }
  return STANDARD_LANGUAGES.has(k) ? 'Standard' : EXOTIC_LANGUAGES.has(k) ? 'Exotic' : 'Other'
}

interface KnownItem {
  key: string
  id: string
  name: string
  from?: string      // where it comes from, or which source a pick counts for
  locked?: boolean   // given outright: it can't be unticked here
  bad?: string       // why it can't stay
}
interface TickOption { id: string; name: string; group?: string; off?: string }   // off: why it can't be ticked now

/**
 * Whether the grid shows: it folds when the last pick is made (or a full
 * one-pick list is swapped) and opens when one is taken out. The button
 * overrides that until the next such change.
 */
function useAutoFold(done: boolean, picks = ''): [boolean, ReactNode, () => void] {
  const [open, setOpen] = useState<boolean | null>(null)
  const key = `${done}|${picks}`
  const [was, setWas] = useState(key)
  if (was !== key) { setWas(key); setOpen(null) }
  const show = open ?? !done
  return [show, <button type="button" className="ls-fold" aria-expanded={show} onClick={() => setOpen(!show)}>{show ? 'Hide list' : 'Show list'}</button>, () => setOpen(true)]
}

/** Why a list is longer than the class's own: you already have too much of it. */
const widenedNote = (choice: PendingChoice) => {
  const what = choice.kind === 'skill' ? 'skill' : choice.pool?.[0]?.startsWith('language:') ? 'language' : 'tool'
  return `You already have ${what}s from the usual list, so you can pick any ${what} here.`
}

function TickCard({ title, sub, sum, rowLabel, known, options, left, bad, note, fullNote, onTick, onUntick, groups, empty }: {
  title: string
  sub?: string
  sum?: ReactNode
  rowLabel: string        // "Knows", "Proficient in"
  known: KnownItem[]
  options: TickOption[]   // what's left to tick
  left: number
  bad: boolean
  note?: string           // above the grid
  fullNote: string        // under the grid when every pick is made
  onTick: (id: string) => void
  onUntick: (id: string) => void
  groups?: string[]
  empty: string
}) {
  const [show, fold] = useAutoFold(left === 0 && !bad, known.map(k => k.id).join(','))
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()
  const shown = options.filter(o => !q || o.name.toLowerCase().includes(q))
  const order = [...new Set([...(groups ?? []), ...shown.map(o => o.group ?? '')])]
  const grouped = order.map(g => [g, shown.filter(o => (o.group ?? '') === g)] as const).filter(([, list]) => list.length)
  return (
    <div className="ls">
      <CardHead title={title} sub={sub} left={left} bad={bad} fold={fold} />
      {sum && <div className="ls-sum">{sum}</div>}
      <div className="ls-knows">
        <span className="ls-k">{rowLabel}</span>
        {known.map(k => (
          <label key={k.key} className={'ls-kn' + (k.locked ? ' locked' : '') + (k.bad ? ' bad' : '')} title={k.locked && k.from ? `From ${k.from}` : k.bad}>
            <input type="checkbox" checked disabled={k.locked} onChange={() => onUntick(k.id)} />
            <span>{k.name}</span>
            {(k.from || k.bad) && <span className="ls-chip-l">{[k.from, k.bad].filter(Boolean).join(' · ')}</span>}
          </label>
        ))}
        {left > 0 && <span className="ls-kn-left">{left} more to choose</span>}
      </div>
      {show && (
        <div className="ls-pick">
          {note && <div className="bf-info">{note}</div>}
          {left === 0 && options.length > 0 && <div className="ls-for">{fullNote}</div>}
          {options.length > 24 && (
            <div className="ls-tools">
              <input className="field ls-search" placeholder="Search…" value={filter} onChange={e => setFilter(e.target.value)} />
            </div>
          )}
          {grouped.map(([g, list]) => (
            <div key={g || '-'}>
              {grouped.length > 1 && g && <div className="ls-grid-h">{g}</div>}
              <div className="ls-ticks">
                {list.map(o => (
                  <label key={o.id} className={'ls-tick' + (o.off ? ' off' : '')} title={o.off}>
                    <input type="checkbox" checked={false} disabled={!!o.off} onChange={() => onTick(o.id)} />
                    <span>{o.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          {options.length > 0 && shown.length === 0 && <div className="bf-info">Nothing matches “{filter.trim()}”.</div>}
          {options.length === 0 && <div className="bf-info">{empty}</div>}
        </div>
      )}
    </div>
  )
}

/** Choices made with tick boxes: skills, expertise and languages. */
function isTickChoice(c: PendingChoice): boolean {
  return c.kind === 'skill' || c.kind === 'expertise'
    || (c.kind === 'proficiency' && c.options.length > 0 && c.options.every(o => o.id.startsWith('language:')))
}

// A class's (or a feat's) skills, expertise or languages.
function TickChoice({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const rules = useRules()
  const { kind, pick, selected, options } = choice
  const optOf = (id: string) => options.find(o => o.id === id)
  const nameOf = (id: string) => optOf(id)?.name ?? (rules ? engineName(rules, id) : local(id))
  const why = (id: string, k: number): string | undefined =>
    k >= pick ? 'one too many'
    : selected.indexOf(id) !== k ? 'picked twice'
    : !optOf(id) ? 'not allowed here'
    : undefined
  const bad = selected.some((id, k) => why(id, k))
  const left = choice.optional ? 0 : Math.max(0, pick - selected.length)
  const full = selected.length >= pick
  const isLang = kind === 'proficiency'
  const known: KnownItem[] = selected.map((id, k) => ({ key: String(k), id, name: nameOf(id), bad: why(id, k) }))
  const ticks: TickOption[] = options.filter(o => !selected.includes(o.id)).map(o => ({
    id: o.id, name: o.name,
    group: isLang ? languageGroup(rules, o.id) : undefined,
    off: o.disabled ?? (full && pick !== 1 ? `All ${pick} are picked. Untick one above first.` : undefined),
  }))
  const tick = (id: string) => {
    if (!full) onChange([...selected, id])
    else if (pick === 1) onChange([id])
  }
  const untick = (id: string) => { const k = selected.indexOf(id); onChange(selected.filter((_, j) => j !== k)) }
  return (
    <TickCard title={choice.title} sub={choice.source && !choice.title.includes(choice.source) ? choice.source : undefined}
      rowLabel={kind === 'expertise' ? 'Expertise in' : isLang ? 'Knows' : 'Proficient in'}
      known={known} options={ticks} left={left} bad={bad} onTick={tick} onUntick={untick}
      note={choice.widened ? widenedNote(choice) : undefined}
      fullNote={pick === 1 ? 'Tick another to swap it.' : 'All picked. Untick one above to change it.'}
      groups={isLang ? LANGUAGE_GROUPS : undefined}
      empty="Nothing to choose from in the rules yet. Ask your DM to add it." />
  )
}

// Species and background languages (or skills) as one tick list: the total to
// pick, shared out over the sources behind the scenes.
function OriginCard({ family, choices, others = [], fixed, onChange }: {
  family: OriginFamily
  choices: PendingChoice[]
  /** The other origin choices: a feat's skills (Skilled) are picked there. */
  others?: PendingChoice[]
  fixed: Sheet['originProficiencies']
  /** New picks for each choice, in the same order as `choices`. */
  onChange: (sel: string[][]) => void
}) {
  const rules = useRules()
  const nameOf = (id: string) => choices.flatMap(c => c.options).find(o => o.id === id)?.name
    ?? (rules ? engineName(rules, id) : local(id))
  // What species and background give outright, by our ids.
  const fixedHere = fixed.filter(f => f.id.startsWith(family === 'skill' ? 'skill:' : 'language:'))
  const fixedIds = new Set(fixedHere.map(f => choiceId(family, f.id)))
  const fromOf = (id: string) => fixedHere.find(f => choiceId(family, f.id) === id)
  const fits = (i: number, id: string) => !fixedIds.has(id) && (choices[i].pool ?? []).includes(id)

  // Current picks: which choice holds each, and which can't stay.
  const holder = new Map<string, number>()
  choices.forEach((c, i) => c.selected.forEach(id => { if (!holder.has(id)) holder.set(id, i) }))
  const stale = [...holder.keys()].filter(id => !choices.some((_, i) => fits(i, id)))
  const valid = [...holder.keys()].filter(id => !stale.includes(id))
  // A stale pick still takes up room in its choice until it's unticked.
  const room = choices.map((c, i) => c.pick - stale.filter(id => holder.get(id) === i).length)
  const total = choices.reduce((n, c) => n + c.pick, 0)
  const full = valid.length + stale.length >= total
  const write = (items: string[], keepStale: string[]) => {
    const at = shareOut(room, items, fits, holder) ?? new Map(items.map(id => [id, holder.get(id) ?? 0]))
    onChange(choices.map((_, i) => [
      ...keepStale.filter(id => holder.get(id) === i),
      ...items.filter(id => at.get(id) === i),
    ]))
  }
  const add = (id: string) => write([...valid, id], stale)
  const remove = (id: string) => write(valid.filter(x => x !== id), stale.filter(x => x !== id))
  const canAdd = (id: string) => !full && shareOut(room, [...valid, id], fits, holder) != null

  const isLang = family === 'language'
  const noun = isLang ? ['language', 'languages'] : ['skill', 'skills']
  const why = (id: string, i: number, k: number): string | undefined => {
    const src = fromOf(id)
    if (src) return `you have it from ${src.source}`
    if (holder.get(id) !== i) return 'picked twice'
    if (k >= choices[i].pick) return 'one too many'
    if (stale.includes(id)) return 'not allowed here'
    return undefined
  }
  const left = Math.max(0, total - valid.length - stale.length)
  const anyBad = choices.some((c, i) => c.selected.some((id, k) => why(id, i, k)))

  // "2 from Elf + 1 of your choice from High Elf + 2 of your choice from Acolyte = 5 languages"
  const bySource = new Map<string, number>()
  for (const f of fixedHere) bySource.set(f.source, (bySource.get(f.source) ?? 0) + 1)
  const sum = [
    ...[...bySource].map(([src, n]) => `${n} from ${src}`),
    ...choices.map(c => `${c.pick} of your choice from ${c.source}`),
  ]
  const grand = fixedHere.length + total

  const known: KnownItem[] = [
    ...fixedHere.map(f => ({ key: `f-${f.id}-${f.source}`, id: choiceId(family, f.id), name: nameOf(choiceId(family, f.id)), from: f.source, locked: true })),
    ...choices.flatMap((c, i) => c.selected.map((id, k) => ({ key: `p-${i}-${k}`, id, name: nameOf(id), from: c.source, bad: why(id, i, k) }))),
  ]
  const pool = [...new Set(choices.flatMap(c => c.pool ?? []))]
  const elsewhere = new Map<string, string>()
  for (const c of others) {
    if (c.kind === 'skill' || c.kind === 'proficiency') for (const id of c.selected) elsewhere.set(choiceId(family, id), c.title)
  }
  const ticks: TickOption[] = pool
    .filter(id => !fixedIds.has(id) && !holder.has(id))
    .map(id => ({
      id, name: nameOf(id),
      group: isLang ? languageGroup(rules, id) : undefined,
      off: full ? (total === 1 ? undefined : `All ${total} are picked. Untick one above first.`)
        : elsewhere.has(id) ? `Already picked under ${elsewhere.get(id)}.`
        : !canAdd(id) ? 'None of your picks left can take this one' : undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <TickCard title={isLang ? 'Languages' : 'Skills'} rowLabel={isLang ? 'Knows' : 'Proficient in'}
      sum={<>{sum.join(' + ')} = <b>{grand} {grand === 1 ? noun[0] : noun[1]}</b></>}
      known={known} options={ticks} left={left} bad={anyBad}
      note={choices.filter(c => c.widened).map(widenedNote)[0]}
      onTick={id => (full && total === 1 ? write([id], []) : add(id))} onUntick={remove}
      fullNote={total === 1 ? 'Tick another to swap it.' : 'All picked. Untick one above to change it.'}
      groups={isLang ? LANGUAGE_GROUPS : undefined}
      empty={pool.length ? `You have every ${noun[0]} on the list.` : 'Nothing to choose from in the rules. Ask your DM.'} />
  )
}

// ── The form ─────────────────────────────────────────────────────────────────

export function BuildForm({ build, onChange: emit, rules, sheet, partyLevel }: {
  build: Build
  onChange: (b: Build) => void
  rules: Rules
  sheet: Sheet
  partyLevel: number | null
}) {
  // Every change drops spell picks for a class the build no longer casts with
  // (a level's class changed, a casting subclass swapped out or removed) and
  // keeps the build's spell lists in step with the levels' picks.
  const onChange = (b: Build) => emit(normalizeBuild(b, rules))
  const species = useMemo(() => {
    const all = [...rules.species.values()]
    const hasChildren = new Set(all.filter(s => s.parent).map(s => s.parent))
    return all.filter(s => !hasChildren.has(s.id))
      .map(s => ({ id: s.id, name: s.parent ? `${s.name} (${rules.species.get(s.parent)?.name ?? ''})` : s.name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rules])
  const backgrounds = useMemo(() => [...rules.backgrounds.values()].sort((a, b) => a.name.localeCompare(b.name)), [rules])

  const withChoice = (b: Build, c: PendingChoice, sel: string[]): Build => {
    if (c.scope === 'species') return { ...b, speciesChoices: { ...b.speciesChoices, [c.key]: sel } }
    if (c.scope === 'background') return { ...b, backgroundChoices: { ...b.backgroundChoices, [c.key]: sel } }
    const levels = b.levels.map((lv, i) => (i === (c.level ?? 0) - 1 ? { ...lv, choices: { ...lv.choices, [c.key]: sel } } : lv))
    return { ...b, levels }
  }
  const setChoice = (c: PendingChoice, sel: string[]) => onChange(withChoice(build, c, sel))
  // Several choices at once (a merged language list), in one change.
  const setChoices = (cs: PendingChoice[], sels: string[][]) => onChange(cs.reduce((b, c, i) => withChoice(b, c, sels[i]), build))
  const w = levelWords(rules)
  const choicesFor = (scope: PendingChoice['scope'], level?: number) =>
    sheet.choices.filter(c => c.scope === scope && (scope !== 'level' || c.level === level) && c.key !== 'species')
  const origin = [...choicesFor('species'), ...choicesFor('background')]
  const originGroups = (['language', 'skill'] as const)
    .map(family => ({ family, choices: origin.filter(c => familyOf(c) === family) }))
    .filter(g => g.choices.length > 0)

  // Levels fold away once they're done, so a long build stays short; a level
  // with something left to choose opens. The player can open or close any.
  const levelOpen = (n: number) => choicesFor('level', n).some(c => !choiceDone(c))
  const levelProblems = (n: number) => sheet.problems.filter(p => p.startsWith(`Level ${n},`) || p.startsWith(`Level ${n}:`))
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set(
    build.levels.length > 1 ? build.levels.map((_, i) => i + 1).filter(n => !levelOpen(n) && levelProblems(n).length === 0) : []))
  // A level folds itself the moment its last choice is made, and opens again
  // if something there comes undone (a class change, a pick that broke).
  const levelState = build.levels.map((_, i) => (levelOpen(i + 1) || levelProblems(i + 1).length > 0 ? 'o' : 'd')).join('')
  const [seenState, setSeenState] = useState(levelState)
  if (seenState !== levelState) {
    setSeenState(levelState)
    setCollapsed(prev => {
      const next = new Set(prev)
      for (let n = 1; n <= Math.max(levelState.length, seenState.length); n++) {
        const was = seenState[n - 1], now = levelState[n - 1]
        if (!was || !now) next.delete(n)   // a level just added or taken away starts open
        else if (was === 'o' && now === 'd') next.add(n)
        else if (was === 'd' && now === 'o') next.delete(n)
      }
      return next
    })
  }
  const toggleLevel = (n: number) => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(n)) next.delete(n); else next.add(n)
    return next
  })

  // The 2024 starting languages are kept with the species' choices, but they
  // aren't the species': they stay when it changes.
  const starting = build.speciesChoices?.[STARTING_LANGUAGES_KEY]
  const keptLanguages: Build['speciesChoices'] = starting ? { [STARTING_LANGUAGES_KEY]: starting } : {}

  const canAdd = partyLevel != null && build.levels.length < partyLevel

  return (
    <div className="build-form">
      <section className="bf-section">
        <div className="sh-head">Origin</div>
        <div className="bf-row">
          <div className="bf-label">Species
            <select className="field bf-select" value={build.species ?? ''} onChange={e => onChange({ ...build, species: e.target.value || null, speciesChoices: keptLanguages })}>
              <option value="">— choose —</option>
              {species.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {build.species && <SpeciesInfo key={build.species} id={build.species} />}
          </div>
          <div className="bf-label">Background
            <select className="field bf-select" value={build.background ?? ''} onChange={e => onChange({ ...build, background: e.target.value || null, backgroundChoices: {} })}>
              <option value="">— choose —</option>
              {backgrounds.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            {build.background && <BackgroundInfo key={build.background} id={build.background} />}
          </div>
        </div>
        {origin.filter(c => familyOf(c) == null).map(c => (
          <ChoicePicker key={`${c.scope}-${c.key}`} choice={c} onChange={sel => setChoice(c, sel)} />
        ))}
        {originGroups.map(g => (
          <OriginCard key={g.family} family={g.family} choices={g.choices} others={origin.filter(c => !g.choices.includes(c))} fixed={sheet.originProficiencies}
            onChange={sels => setChoices(g.choices, sels)} />
        ))}
      </section>

      <section className="bf-section bf-scores">
        <div className="sh-head">Ability scores, as rolled at the table</div>
        <div className="bf-abilities">
          {ABILITIES.map(a => (
            <label key={a} className="bf-ab">
              <span>{ABILITY_NAMES[a]}</span>
              <input className="field" inputMode="numeric" value={build.abilities[a] ?? ''}
                onChange={e => {
                  const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2)
                  onChange({ ...build, abilities: { ...build.abilities, [a]: v === '' ? ('' as unknown as number) : Number(v) } })
                }} />
            </label>
          ))}
        </div>
        <div className="bf-info">Enter the six numbers you rolled. Bonuses from your {w.e24 ? 'background' : 'species'}, level-ups and feats are added for you:</div>
        <AbilityBreakdown sheet={sheet} />
      </section>

      <section className="bf-section">
        <div className="sh-head">
          Levels {partyLevel != null ? <span className="bf-count">party level {partyLevel}</span> : null}
          {build.levels.length > 1 && (
            <span className="bf-head-btns">
              <button type="button" className="bf-mini" onClick={() => setCollapsed(new Set())}>Expand all</button>
              <button type="button" className="bf-mini" onClick={() => setCollapsed(new Set(build.levels.map((_, i) => i + 1)))}>Collapse all</button>
            </span>
          )}
        </div>
        {build.levels.map((lv, i) => {
          const n = i + 1
          const options = classOptionsAt(build, rules, i)
          const cls = rules.classes.get(lv.class)
          const isLast = i === build.levels.length - 1
          const isCollapsed = collapsed.has(n)
          const here = choicesFor('level', n)
          const left = here.filter(c => !choiceDone(c)).length
          const bad = levelProblems(n).length
          const step = sheet.timeline.find(t => t.level === n)
          // Features this level gives outright (a choice's own card covers the
          // rest; a feat shows on its ASI card).
          const gains = (step?.gained ?? []).filter(f => !here.some(c => c.key === f.id) && !f.source.startsWith('Feat'))
          // No subclass yet: say where it will add something.
          const subNote = step && cls && !sheet.classLevels.find(cl => cl.id === cls.id)?.subclass
            && step.classLevel >= cls.subclassLevel
            && [...rules.subclasses.values()].some(s => s.class === cls.id
              && ((s.levels[String(step.classLevel)]?.length ?? 0) > 0 || (s.spells ?? []).some(x => x.classLevel === step.classLevel)))
            ? `Your ${cls.subclassTitle.toLowerCase()} adds a feature here once you choose it.`
            : undefined
          return (
            <div key={i} className={'bf-level' + (isCollapsed ? ' collapsed' : '')}>
              <div className="bf-level-head">
                <button type="button" className="bf-level-toggle" onClick={() => toggleLevel(n)} aria-expanded={!isCollapsed}
                  title={isCollapsed ? 'Show this level' : 'Fold this level away'}>
                  <Chevron open={!isCollapsed} /> Level {n}
                </button>
                <select className="field bf-select" value={lv.class} onChange={e => {
                  const levels = build.levels.map((x, j) => (j === i ? { class: e.target.value, choices: {}, hp: null } : x))
                  onChange({ ...build, levels })
                }}>
                  {options.map(o => <option key={o.id} value={o.id} disabled={!!o.disabled} title={o.disabled}>{o.name}{o.disabled ? ' (needs higher scores)' : ''}</option>)}
                </select>
                {i > 0 && cls && (
                  <label className="bf-hp">HP rolled
                    <input className="field" inputMode="numeric" placeholder={`avg ${averageHp(cls.hitDie)}`} value={lv.hp ?? ''}
                      onChange={e => {
                        const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2)
                        const levels = build.levels.map((x, j) => (j === i ? { ...x, hp: v === '' ? null : Number(v) } : x))
                        onChange({ ...build, levels })
                      }} />
                    <span className="bf-count">d{cls.hitDie}</span>
                  </label>
                )}
                <span className={'bf-level-state' + (bad ? ' bad' : left ? ' open' : ' done')}>
                  {bad ? `${bad} problem${bad === 1 ? '' : 's'}` : left ? `${left} to choose` : '✓'}
                </span>
                {step && <LevelSlots slots={step.slots} pact={step.pact} before={sheet.timeline.find(t => t.level === n - 1) ?? null} />}
                {isLast && <button className="bf-remove" title="Remove this level" onClick={() => onChange({ ...build, levels: build.levels.slice(0, -1) })}>×</button>}
              </div>
              {!isCollapsed && step?.newSpellLevel != null && (
                <div className="bf-level-note">
                  ✦ New at this level: you can {w.e24 ? 'prepare' : 'learn'} and cast {w.adj(step.newSpellLevel)} {step.className.toLowerCase()} spells.
                </div>
              )}
              {/* A folded level is just its header (with the slots it added). */}
              {!isCollapsed && <>
                {step?.classLevel === 1 && <ClassInfo key={lv.class} id={lv.class} />}
                <LevelGains key={`${n}-gains`} features={gains} className={step?.className} note={subNote} />
                {here.filter(c => !c.spells).map(c => <LevelChoice key={`${n}-${c.key}`} choice={c} onChange={sel => setChoice(c, sel)} />)}
                <LevelSpells key={`${n}-spells`} choices={here.filter(c => c.spells)} onChange={setChoice} />
              </>}
            </div>
          )
        })}
        {/* The slots and uses at the last level, shown while that level is open. */}
        {!collapsed.has(build.levels.length) && <ResourcesPanel sheet={sheet} title={`Slots and uses at level ${sheet.level}`} />}
        {canAdd
          ? <button className="account-signout" onClick={() => {
              const last = build.levels[build.levels.length - 1]?.class ?? [...rules.classes.keys()][0]
              onChange({ ...build, levels: [...build.levels, { class: last, choices: {}, hp: null }] })
            }}>+ Add level {build.levels.length + 1}</button>
          : <div className="bf-info">{partyLevel == null ? 'Your DM hasn’t set the party level yet.' : `You’re at the party level (${partyLevel}).`}</div>}
      </section>

      {(sheet.spellcasting.length > 0 || featureSpellsOffList(sheet).length > 0) && (
        <section className="bf-section">
          <div className="sh-head">Spells</div>
          {sheet.spellcasting.length > 0 && (
            <div className="bf-info">Cantrips and spells are picked level by level, above. Here is what you have now.</div>
          )}
          {sheet.spellcasting.map(sc => (
            <SpellsNow key={sc.classId} sc={sc} list={sheet.spells.find(l => l.source === sc.className)} />
          ))}
          <OffListFeatureSpells sheet={sheet} />
        </section>
      )}

      <section className="bf-section">
        <div className="sh-head">Something missing?</div>
        <textarea className="field bf-requests" value={build.requests ?? ''} placeholder="A feat, background or subclass you need that isn't in the lists? Write it here; your DM sees it with your character."
          onChange={e => onChange({ ...build, requests: e.target.value })} />
      </section>
    </div>
  )
}
