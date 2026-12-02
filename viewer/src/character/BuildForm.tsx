// Entering or changing a character: species, background, the rolled ability
// scores, then each level's class and the choices that level brings. Rules are
// enforced (docs/player-portal-plan.md §8): only legal options are offered, and
// the engine reports anything that still doesn't add up. Every option can show
// its rules text, and a pick that's no longer allowed stays visible so it can be
// unticked.
import { useMemo, useState } from 'react'
import { classOptionsAt, averageHp, dropUnusedSpells, nameOf as engineName, type Rules, type Sheet, type PendingChoice, type SpellRef, type FeatureSpellRef } from '../../../shared/rules/engine'
import { ABILITIES, ABILITY_NAMES, type Build, type SpellDef } from '../../../shared/rules/types'
import { useRules, OptionInfo, InfoToggle, hasInfo, SpeciesInfo, BackgroundInfo, AbilityBreakdown, SpellCard, Chevron, ResourcesPanel } from './info'

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
const local = (id: string) => id.slice(id.indexOf(':') + 1).replace(/-/g, ' ')

export const choiceDone = (c: PendingChoice) => (c.kind === 'asi'
  ? c.selected.length === 2 || (c.selected.length === 1 && c.selected[0].startsWith('feat:'))
  : c.selected.length >= c.pick)

// ── One choice ───────────────────────────────────────────────────────────────

export function ChoicePicker({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const rules = useRules()
  const [filter, setFilter] = useState('')
  const [showInfo, setShowInfo] = useState<string | null>(null)
  const nameOf = (id: string) => choice.options.find(o => o.id === id)?.name ?? (rules ? engineName(rules, id) : local(id))
  // Picked, but not on the list any more (taken at another level, or the rules
  // changed): shown ticked so the player can see it and remove it.
  const stale = choice.kind === 'asi' ? [] : choice.selected.filter(id => !choice.options.some(o => o.id === id))

  if (choice.kind === 'asi') {
    const feat = choice.selected.find(s => s.startsWith('feat:'))
    const abilities = choice.options.filter(o => !o.id.startsWith('feat:'))
    // Feats you can't take yet stay in the list, greyed, with the reason.
    const feats = choice.options.filter(o => o.id.startsWith('feat:')).sort((a, b) => a.name.localeCompare(b.name))
    const firstOpen = feats.find(o => !o.disabled) ?? feats[0]
    const a1 = feat ? '' : choice.selected[0] ?? ''
    const a2 = feat ? '' : choice.selected[1] ?? ''
    return (
      <div className="bf-choice">
        <div className="bf-choice-title">{choice.title}</div>
        <div className="bf-asi">
          <label><input type="radio" checked={!feat} onChange={() => onChange([])} /> +1 to two abilities (or +2 to one)</label>
          {!feat && (
            <div className="bf-row">
              {[a1, a2].map((v, i) => (
                <select key={i} className="field bf-select" value={v} onChange={e => {
                  const next = [a1, a2]; next[i] = e.target.value
                  onChange(next.filter(Boolean))
                }}>
                  <option value="">+1 to…</option>
                  {abilities.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              ))}
            </div>
          )}
          <label><input type="radio" checked={!!feat} disabled={feats.length === 0} onChange={() => onChange([firstOpen?.id].filter(Boolean) as string[])} /> A feat instead{feats.length === 0 ? ' (none in the rules yet — ask your DM)' : ''}</label>
          {feat && <>
            <select className={'field bf-select' + (feats.some(o => o.id === feat) ? '' : ' bad')} value={feat} onChange={e => onChange([e.target.value])}>
              {/* A pick that's no longer in the rules (its book was switched off) stays visible. */}
              {!feats.some(o => o.id === feat) && <option value={feat}>{nameOf(feat)} — not available, pick another</option>}
              {feats.map(o => (
                <option key={o.id} value={o.id} disabled={!!o.disabled && o.id !== feat}>
                  {o.name.replace(/^Feat: /, '')}{o.disabled ? ` — ${o.disabled.charAt(0).toLowerCase()}${o.disabled.slice(1)}` : ''}
                </option>
              ))}
            </select>
            <div className="bf-info-card"><OptionInfo id={feat} /></div>
          </>}
        </div>
      </div>
    )
  }

  const pick = choice.pick
  const spellKind = choice.kind === 'spell'
  if (pick === 1 && choice.options.length <= 14 && !spellKind) {
    const sel = choice.selected[0] ?? ''
    const opt = choice.options.find(o => o.id === sel)
    return (
      <div className="bf-choice">
        <div className="bf-choice-title">{choice.title}</div>
        <select className={'field bf-select' + (stale.includes(sel) ? ' bad' : '')} value={sel} onChange={e => onChange(e.target.value ? [e.target.value] : [])}>
          <option value="">— choose —</option>
          {stale.map(id => <option key={id} value={id}>{nameOf(id)} (not allowed here)</option>)}
          {choice.options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {sel && hasInfo(sel, rules, choice.kind) && <div className="bf-info-card"><OptionInfo id={sel} desc={opt?.desc} /></div>}
        {choice.options.length === 0 && <div className="bf-info">Nothing to choose from in the rules yet — ask your DM to add it.</div>}
      </div>
    )
  }

  const q = filter.trim().toLowerCase()
  // Spells picked here move up into a chosen list, as in the class spell lists.
  const shown = choice.options.filter(o => (!q || o.name.toLowerCase().includes(q)) && !(spellKind && choice.selected.includes(o.id)))
  const full = choice.selected.length >= pick
  const toggle = (id: string) => onChange(choice.selected.includes(id) ? choice.selected.filter(x => x !== id) : [...choice.selected, id])
  const chosenSpells = spellKind ? choice.selected.filter(id => !stale.includes(id)) : []
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">{choice.title} <span className="bf-count">{choice.selected.length}/{pick}</span></div>
      {spellKind && (
        <div className="bf-chosen">
          <div className="bf-chosen-head">Chosen{pick - choice.selected.length > 0 && <span className="bf-count">{pick - choice.selected.length} more to choose</span>}</div>
          {chosenSpells.length + stale.length === 0 && <div className="bf-info">Nothing yet. Tick spells in the list below.</div>}
          <div className="bf-checks bf-spells">
            {stale.map(id => (
              <div key={id} className="bf-check-row">
                <label className="bf-check bad">
                  <input type="checkbox" checked onChange={() => toggle(id)} /> {nameOf(id)} <span className="bf-cast">· not allowed here, untick it</span>
                </label>
              </div>
            ))}
            {chosenSpells.map(id => {
              const def = rules?.spells.get(id)
              const opt = choice.options.find(o => o.id === id)
              return (
                <div key={id} className="bf-check-row">
                  <label className="bf-check">
                    <input type="checkbox" checked onChange={() => toggle(id)} /> <span className="bf-name">{nameOf(id)}</span>
                    {def && <span className="bf-cast"> · {spellFacts({ id, name: def.name, level: def.level, castingTime: def.castingTime }, def, true)}</span>}
                    {opt?.desc && /swap/.test(opt.desc) && <span className="bf-cast"> · already one of your class spells (swap that one out)</span>}
                  </label>
                  {def && <InfoToggle open={showInfo === id} onClick={() => setShowInfo(showInfo === id ? null : id)} />}
                  {showInfo === id && def && <div className="bf-info-card"><SpellCard spell={def} /></div>}
                </div>
              )
            })}
          </div>
        </div>
      )}
      {choice.options.length > 14 && <input className="field bf-filter" placeholder="Filter…" value={filter} onChange={e => setFilter(e.target.value)} />}
      <div className="bf-checks">
        {!spellKind && stale.map(id => (
          <div key={id} className="bf-check-row">
            <label className="bf-check bad">
              <input type="checkbox" checked onChange={() => toggle(id)} /> {nameOf(id)} <span className="bf-cast">· not allowed here, untick it</span>
            </label>
          </div>
        ))}
        {shown.map(o => {
          const on = choice.selected.includes(o.id)
          const info = hasInfo(o.id, rules, choice.kind)
          return (
            <div key={o.id} className="bf-check-row">
              <label className={'bf-check' + (!on && full ? ' off' : '')}>
                <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(o.id)} /> <span className="bf-name">{o.name}</span>
                {spellKind && o.desc && <span className="bf-cast"> · {o.desc}</span>}
              </label>
              {info && <InfoToggle open={showInfo === o.id} onClick={() => setShowInfo(showInfo === o.id ? null : o.id)} />}
              {showInfo === o.id && <div className="bf-info-card"><OptionInfo id={o.id} desc={o.desc} /></div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Spells for one class ─────────────────────────────────────────────────────

// "1st-level evocation · concentration": what a spell is, for a list row.
function spellFacts(s: SpellRef, def: SpellDef | undefined, withLevel: boolean): string {
  const school = def?.school ? def.school.toLowerCase() : ''
  const what = !withLevel ? school
    : s.level === 0 ? (school ? `${school} cantrip` : 'cantrip')
    : `${ordinal(s.level)}-level${school ? ` ${school}` : ''}`
  return [
    what,
    // "1 reaction, which you take when…" is too long for a row; the card has it.
    /bonus action/i.test(s.castingTime) ? 'bonus action' : /reaction/i.test(s.castingTime) ? 'reaction' : '',
    def?.concentration ? 'concentration' : '',
    def?.ritual ? 'ritual' : '',
  ].filter(Boolean).join(' · ')
}

const byLevelThenName = (a: SpellRef, b: SpellRef) => a.level - b.level || a.name.localeCompare(b.name)

// Ticking a spell moves it out of the open list into the chosen one above it,
// which keeps its level and school; unticking it there puts it back.
// `granted` are spells on this list that a feature already gives you: they sit
// in the chosen list locked, with the feature's name, and don't count toward
// `max`. `formula` says how `max` is worked out.
export function SpellPicker({ title, options, granted = [], selected, max, onChange, formula, chosenLabel = 'Chosen', emptyText, note, optional = false, spare = 0 }: {
  title: string; options: SpellRef[]; granted?: FeatureSpellRef[]; selected: string[]; max: number | null; onChange: (ids: string[]) => void
  formula?: string; chosenLabel?: string; emptyText?: string; note?: string
  /** A list the player may leave short (prepared spells): "room for N more". */
  optional?: boolean
  /** Places within `max` that may stay empty (spellbook places the DM allowed for copied spells). */
  spare?: number
}) {
  const rules = useRules()
  const [filter, setFilter] = useState('')
  const [showInfo, setShowInfo] = useState<string | null>(null)
  const q = filter.trim().toLowerCase()
  const full = max != null && selected.length >= max
  const fromFeature = new Map(granted.map(g => [g.id, g.source]))
  const picked = new Set(selected)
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
          <span className="bf-cast"> · {spellFacts(s, def, true)}</span>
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
    return (
      <div key={s.id} className="bf-check-row">
        <label className={'bf-check' + (full ? ' off' : '')}>
          <input type="checkbox" checked={false} disabled={full} onChange={() => onChange([...selected, s.id])} />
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
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">
        {title} <span className="bf-count">{selected.length}{max != null ? `/${max}` : ''}{granted.length > 0 && ` + ${granted.length} from features`}</span>
      </div>
      {formula && max != null && <div className="bf-formula">{formula} = <b>{max}</b></div>}
      {note && <div className="bf-info">{note}</div>}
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
              <div className="bf-spell-level">{lvl === 0 ? 'Cantrips' : `${ordinal(lvl)} level`}</div>
              {list.map(openRow)}
            </div>
          ))}
          {byLevel.size === 0 && <div className="bf-info">No spell matches “{filter.trim()}”.</div>}
        </div>
      </> : null}
    </div>
  )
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
                <span className="bf-cast"> · {s.level === 0 ? 'cantrip' : `${ordinal(s.level)} level`}</span>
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

function OriginPicker({ family, choices, fixed, onChange }: {
  family: OriginFamily
  choices: PendingChoice[]
  fixed: Sheet['originProficiencies']
  /** New picks for each choice, in the same order as `choices`. */
  onChange: (sel: string[][]) => void
}) {
  const rules = useRules()
  const [filter, setFilter] = useState('')
  const nameOf = (id: string) => choices.flatMap(c => c.options).find(o => o.id === id)?.name
    ?? (rules ? engineName(rules, id) : local(id))
  // What species and background give outright, by our ids.
  const fixedHere = fixed.filter(f => f.id.startsWith(family === 'skill' ? 'skill:' : 'language:'))
  const fixedIds = new Set(fixedHere.map(f => choiceId(family, f.id)))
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

  const pool = [...new Set(choices.flatMap(c => c.pool ?? []))]
    .filter(id => !fixedIds.has(id) && !holder.has(id))
    .map(id => ({ id, name: nameOf(id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const q = filter.trim().toLowerCase()
  const shown = pool.filter(o => !q || o.name.toLowerCase().includes(q))

  // "2 from Elf (Common, Elvish) + 1 from High Elf + 2 from Acolyte = 5 languages"
  const bySource = new Map<string, string[]>()
  for (const f of fixedHere) (bySource.get(f.source) ?? bySource.set(f.source, []).get(f.source)!).push(nameOf(choiceId(family, f.id)))
  const sum = [
    ...[...bySource].map(([src, names]) => `${names.length} from ${src} (${names.join(', ')})`),
    // "(Extra Language)" says which trait asks; "(Languages)" would just repeat the noun.
    ...choices.map(c => `${c.pick} of your choice from ${c.source}${c.title && c.title !== c.source && !/^(languages?|skills?|skill proficienc(y|ies))$/i.test(c.title) ? ` (${c.title})` : ''}`),
  ]
  const noun = family === 'skill' ? ['skill', 'skills'] : ['language', 'languages']
  const grand = fixedHere.length + total
  const left = total - valid.length - stale.length
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">{family === 'skill' ? 'Skills' : 'Languages'} <span className="bf-count">{valid.length + stale.length}/{total} chosen</span></div>
      <div className="bf-formula">{sum.join(' + ')} = <b>{grand} {grand === 1 ? noun[0] : noun[1]}</b></div>
      <div className="bf-chosen">
        <div className="bf-chosen-head">{family === 'skill' ? 'Your skills' : 'You speak'}{left > 0 && <span className="bf-count">{left} more to choose</span>}</div>
        <div className="bf-checks">
          {fixedHere.map(f => (
            <div key={f.id} className="bf-check-row">
              <label className="bf-check granted">
                <input type="checkbox" checked disabled readOnly />
                <span className="bf-name">{nameOf(choiceId(family, f.id))}</span>
                <span className="bf-from"> · from {f.source}{f.via ? ` (${f.via})` : ''}</span>
              </label>
            </div>
          ))}
          {[...holder.keys()].map(id => {
            const bad = stale.includes(id)
            const src = fixedIds.has(id) ? fixedHere.find(f => choiceId(family, f.id) === id)?.source : undefined
            return (
              <div key={id} className="bf-check-row">
                <label className={'bf-check' + (bad ? ' bad' : '')}>
                  <input type="checkbox" checked onChange={() => remove(id)} />
                  <span className="bf-name">{nameOf(id)}</span>
                  {bad && <span className="bf-cast"> · {src ? `you already have it from ${src}` : 'not allowed here'}, untick it</span>}
                </label>
              </div>
            )
          })}
        </div>
      </div>
      {pool.length > 14 && <input className="field bf-filter" placeholder="Filter…" value={filter} onChange={e => setFilter(e.target.value)} />}
      <div className="bf-checks">
        {shown.map(o => {
          const ok = canAdd(o.id)
          return (
            <div key={o.id} className="bf-check-row">
              <label className={'bf-check' + (ok ? '' : ' off')} title={!ok && !full ? 'None of your remaining picks can take this one' : undefined}>
                <input type="checkbox" checked={false} disabled={!ok} onChange={() => add(o.id)} /> <span className="bf-name">{o.name}</span>
              </label>
            </div>
          )
        })}
        {pool.length === 0 && <div className="bf-info">Nothing left to choose from in the rules — ask your DM.</div>}
      </div>
    </div>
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
  // (a level's class changed, a casting subclass swapped out or removed).
  const onChange = (b: Build) => emit(dropUnusedSpells(b, rules))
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
  const toggleLevel = (n: number) => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(n)) next.delete(n); else next.add(n)
    return next
  })

  const canAdd = partyLevel != null && build.levels.length < partyLevel
  const setSpells = (classId: string, part: 'cantrips' | 'spells' | 'prepared', ids: string[]) => {
    const cur = build.spells[classId] ?? { cantrips: [], spells: [] }
    const next = { ...cur, [part]: ids }
    // A spell taken out of the spellbook can't stay prepared.
    if (part === 'spells' && cur.prepared) next.prepared = cur.prepared.filter(id => ids.includes(id))
    onChange({ ...build, spells: { ...build.spells, [classId]: next } })
  }

  return (
    <div className="build-form">
      <section className="bf-section">
        <div className="sh-head">Origin</div>
        <div className="bf-row">
          <div className="bf-label">Species
            <select className="field bf-select" value={build.species ?? ''} onChange={e => onChange({ ...build, species: e.target.value || null, speciesChoices: {} })}>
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
          <OriginPicker key={g.family} family={g.family} choices={g.choices} fixed={sheet.originProficiencies}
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
        <div className="bf-info">Enter the six numbers you rolled. Bonuses from your species, level-ups and feats are added for you:</div>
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
          const summary = [
            ...here.filter(c => c.selected.length).map(c => `${c.title}: ${c.selected.map(id => c.options.find(o => o.id === id)?.name ?? engineName(rules, id)).join(', ')}`),
            ...(step?.gained ?? []).filter(f => !here.some(c => c.key === f.id)).map(f => f.name),
          ]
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
                {step?.newSpellLevel != null && (
                  <span className="bf-level-new" title={`From this level you can learn and cast ${ordinal(step.newSpellLevel)}-level ${step.className.toLowerCase()} spells`}>
                    ✦ {ordinal(step.newSpellLevel)}-level spells
                  </span>
                )}
                {isLast && <button className="bf-remove" title="Remove this level" onClick={() => onChange({ ...build, levels: build.levels.slice(0, -1) })}>×</button>}
              </div>
              {!isCollapsed && step?.newSpellLevel != null && (
                <div className="bf-level-note">
                  ✦ New at this level: you can learn and cast {ordinal(step.newSpellLevel)}-level {step.className.toLowerCase()} spells. Pick them under Spells below.
                </div>
              )}
              {isCollapsed
                ? summary.length > 0 && <button type="button" className="bf-level-summary" onClick={() => toggleLevel(n)}>{summary.join(' · ')}</button>
                : here.map(c => <ChoicePicker key={`${n}-${c.key}`} choice={c} onChange={sel => setChoice(c, sel)} />)}
            </div>
          )
        })}
        <ResourcesPanel sheet={sheet} title={`Slots and uses at level ${sheet.level}`} />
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
          {sheet.spellcasting.map(sc => {
            const picked = build.spells[sc.classId] ?? { cantrips: [], spells: [] }
            const book = sc.mode === 'spellbook'
            const spellTitle = sc.mode === 'known' ? `${sc.className} spells known`
              : book ? `${sc.className} spellbook`
              : `${sc.className} spells you usually prepare (optional; for the cheat sheet)`
            return (
              <div key={sc.classId}>
                {sc.cantripsAllowed > 0 && (
                  <SpellPicker title={`${sc.className} cantrips`} options={sc.options.cantrips} granted={sc.fromFeatures.cantrips}
                    selected={picked.cantrips} max={sc.cantripsAllowed} onChange={ids => setSpells(sc.classId, 'cantrips', ids)} />
                )}
                {sc.maxSpellLevel > 0 && (
                  <SpellPicker title={spellTitle} options={sc.options.spells} granted={sc.fromFeatures.spells}
                    selected={picked.spells} max={sc.spellsAllowed} formula={sc.spellsFormula}
                    chosenLabel={book ? 'In your spellbook' : sc.mode === 'known' ? 'Known' : 'Usually prepared'} optional={sc.mode === 'prepared'}
                    spare={sc.spellbookExtra ?? 0}
                    note={book ? (sc.spellbookExtra
                      ? `Your DM allowed ${sc.spellbookExtra} more for spells you copied from scrolls or other books; those places can stay empty until you find one.`
                      : 'Copied a spell from a scroll or another spellbook? Ask your DM to allow it; each one they allow adds a place here.') : sc.spellsNote}
                    onChange={ids => setSpells(sc.classId, 'spells', ids)} />
                )}
                {book && sc.maxSpellLevel > 0 && sc.preparedAllowed != null && (
                  <SpellPicker title={`${sc.className}: spells prepared (optional)`}
                    options={sc.options.spells.filter(s => picked.spells.includes(s.id))}
                    selected={picked.prepared ?? []} max={sc.preparedAllowed} formula={sc.preparedFormula} optional
                    chosenLabel="Prepared" emptyText="None marked yet. Pick from your spellbook below; prepared spells are the ones on your cheat sheet."
                    onChange={ids => setSpells(sc.classId, 'prepared', ids)} />
                )}
              </div>
            )
          })}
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
