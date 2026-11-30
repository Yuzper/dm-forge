// Entering or changing a character: species, background, the rolled ability
// scores, then each level's class and the choices that level brings. Rules are
// enforced (docs/player-portal-plan.md §8): only legal options are offered, and
// the engine reports anything that still doesn't add up.
import { useMemo, useState } from 'react'
import { classOptionsAt, averageHp, type Rules, type Sheet, type PendingChoice, type SpellRef } from '../../../shared/rules/engine'
import { ABILITIES, ABILITY_NAMES, type Build } from '../../../shared/rules/types'

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

// ── One choice ───────────────────────────────────────────────────────────────

export function ChoicePicker({ choice, onChange }: { choice: PendingChoice; onChange: (sel: string[]) => void }) {
  const [filter, setFilter] = useState('')
  const [showInfo, setShowInfo] = useState<string | null>(null)

  if (choice.kind === 'asi') {
    const feat = choice.selected.find(s => s.startsWith('feat:'))
    const abilities = choice.options.filter(o => !o.id.startsWith('feat:'))
    const feats = choice.options.filter(o => o.id.startsWith('feat:'))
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
          <label><input type="radio" checked={!!feat} disabled={feats.length === 0} onChange={() => onChange([feats[0]?.id].filter(Boolean) as string[])} /> A feat instead{feats.length === 0 ? ' (none in the rules yet — ask your DM)' : ''}</label>
          {feat && (
            <select className="field bf-select" value={feat} onChange={e => onChange([e.target.value])}>
              {feats.map(o => <option key={o.id} value={o.id}>{o.name.replace(/^Feat: /, '')}</option>)}
            </select>
          )}
        </div>
      </div>
    )
  }

  const pick = choice.pick
  if (pick === 1 && choice.options.length <= 14) {
    const sel = choice.selected[0] ?? ''
    const info = choice.options.find(o => o.id === sel)?.desc
    return (
      <div className="bf-choice">
        <div className="bf-choice-title">{choice.title}</div>
        <select className="field bf-select" value={sel} onChange={e => onChange(e.target.value ? [e.target.value] : [])}>
          <option value="">— choose —</option>
          {choice.options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {info && <div className="bf-info">{info}</div>}
        {choice.options.length === 0 && <div className="bf-info">Nothing to choose from in the rules yet — ask your DM to add it.</div>}
      </div>
    )
  }

  const q = filter.trim().toLowerCase()
  const shown = choice.options.filter(o => !q || o.name.toLowerCase().includes(q))
  const full = choice.selected.length >= pick
  const toggle = (id: string) => onChange(choice.selected.includes(id) ? choice.selected.filter(x => x !== id) : [...choice.selected, id])
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">{choice.title} <span className="bf-count">{choice.selected.length}/{pick}</span></div>
      {choice.options.length > 14 && <input className="field bf-filter" placeholder="Filter…" value={filter} onChange={e => setFilter(e.target.value)} />}
      <div className="bf-checks">
        {shown.map(o => {
          const on = choice.selected.includes(o.id)
          return (
            <div key={o.id} className="bf-check-row">
              <label className={'bf-check' + (!on && full ? ' off' : '')}>
                <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(o.id)} /> {o.name}
              </label>
              {o.desc && <button className="bf-q" onClick={() => setShowInfo(showInfo === o.id ? null : o.id)} title="What does it do?">?</button>}
              {showInfo === o.id && <div className="bf-info">{o.desc}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Spells for one class ─────────────────────────────────────────────────────

export function SpellPicker({ title, options, selected, max, onChange }: {
  title: string; options: SpellRef[]; selected: string[]; max: number | null; onChange: (ids: string[]) => void
}) {
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()
  const full = max != null && selected.length >= max
  const byLevel = new Map<number, SpellRef[]>()
  for (const s of options) if (!q || s.name.toLowerCase().includes(q)) (byLevel.get(s.level) ?? byLevel.set(s.level, []).get(s.level)!).push(s)
  return (
    <div className="bf-choice">
      <div className="bf-choice-title">{title} <span className="bf-count">{selected.length}{max != null ? `/${max}` : ''}</span></div>
      <input className="field bf-filter" placeholder="Filter spells…" value={filter} onChange={e => setFilter(e.target.value)} />
      <div className="bf-checks bf-spells">
        {[...byLevel].sort((a, b) => a[0] - b[0]).map(([lvl, list]) => (
          <div key={lvl}>
            <div className="bf-spell-level">{lvl === 0 ? 'Cantrips' : `${ordinal(lvl)} level`}</div>
            {list.map(s => {
              const on = selected.includes(s.id)
              return (
                <label key={s.id} className={'bf-check' + (!on && full ? ' off' : '')}>
                  <input type="checkbox" checked={on} disabled={!on && full}
                    onChange={() => onChange(on ? selected.filter(x => x !== s.id) : [...selected, s.id])} />
                  {s.name}{/bonus action|reaction/i.test(s.castingTime) ? <span className="bf-cast"> · {s.castingTime}</span> : null}
                </label>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── The form ─────────────────────────────────────────────────────────────────

export function BuildForm({ build, onChange, rules, sheet, partyLevel }: {
  build: Build
  onChange: (b: Build) => void
  rules: Rules
  sheet: Sheet
  partyLevel: number | null
}) {
  const species = useMemo(() => {
    const all = [...rules.species.values()]
    const hasChildren = new Set(all.filter(s => s.parent).map(s => s.parent))
    return all.filter(s => !hasChildren.has(s.id))
      .map(s => ({ id: s.id, name: s.parent ? `${s.name} (${rules.species.get(s.parent)?.name ?? ''})` : s.name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rules])
  const backgrounds = useMemo(() => [...rules.backgrounds.values()].sort((a, b) => a.name.localeCompare(b.name)), [rules])

  const setChoice = (c: PendingChoice, sel: string[]) => {
    if (c.scope === 'species') onChange({ ...build, speciesChoices: { ...build.speciesChoices, [c.key]: sel } })
    else if (c.scope === 'background') onChange({ ...build, backgroundChoices: { ...build.backgroundChoices, [c.key]: sel } })
    else {
      const levels = build.levels.map((lv, i) => (i === (c.level ?? 0) - 1 ? { ...lv, choices: { ...lv.choices, [c.key]: sel } } : lv))
      onChange({ ...build, levels })
    }
  }
  const choicesFor = (scope: PendingChoice['scope'], level?: number) =>
    sheet.choices.filter(c => c.scope === scope && (scope !== 'level' || c.level === level) && c.key !== 'species')

  const canAdd = partyLevel != null && build.levels.length < partyLevel
  const setSpells = (classId: string, part: 'cantrips' | 'spells', ids: string[]) => {
    const cur = build.spells[classId] ?? { cantrips: [], spells: [] }
    onChange({ ...build, spells: { ...build.spells, [classId]: { ...cur, [part]: ids } } })
  }

  return (
    <div className="build-form">
      <section className="bf-section">
        <div className="sh-head">Origin</div>
        <div className="bf-row">
          <label className="bf-label">Species
            <select className="field bf-select" value={build.species ?? ''} onChange={e => onChange({ ...build, species: e.target.value || null, speciesChoices: {} })}>
              <option value="">— choose —</option>
              {species.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="bf-label">Background
            <select className="field bf-select" value={build.background ?? ''} onChange={e => onChange({ ...build, background: e.target.value || null, backgroundChoices: {} })}>
              <option value="">— choose —</option>
              {backgrounds.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        </div>
        {[...choicesFor('species'), ...choicesFor('background')].map(c => (
          <ChoicePicker key={`${c.scope}-${c.key}`} choice={c} onChange={sel => setChoice(c, sel)} />
        ))}
      </section>

      <section className="bf-section">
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
              <span className="bf-ab-final">→ {sheet.abilities[a].score}</span>
            </label>
          ))}
        </div>
        <div className="bf-info">Enter the six numbers you rolled. Bonuses from your species and level-ups are added for you (shown after the arrow).</div>
      </section>

      <section className="bf-section">
        <div className="sh-head">Levels {partyLevel != null ? <span className="bf-count">party level {partyLevel}</span> : null}</div>
        {build.levels.map((lv, i) => {
          const n = i + 1
          const options = classOptionsAt(build, rules, i)
          const cls = rules.classes.get(lv.class)
          const isLast = i === build.levels.length - 1
          return (
            <div key={i} className="bf-level">
              <div className="bf-level-head">
                <span className="bf-level-n">Level {n}</span>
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
                {isLast && <button className="bf-remove" title="Remove this level" onClick={() => onChange({ ...build, levels: build.levels.slice(0, -1) })}>×</button>}
              </div>
              {choicesFor('level', n).map(c => <ChoicePicker key={`${n}-${c.key}`} choice={c} onChange={sel => setChoice(c, sel)} />)}
            </div>
          )
        })}
        {canAdd
          ? <button className="account-signout" onClick={() => {
              const last = build.levels[build.levels.length - 1]?.class ?? [...rules.classes.keys()][0]
              onChange({ ...build, levels: [...build.levels, { class: last, choices: {}, hp: null }] })
            }}>+ Add level {build.levels.length + 1}</button>
          : <div className="bf-info">{partyLevel == null ? 'Your DM hasn’t set the party level yet.' : `You’re at the party level (${partyLevel}).`}</div>}
      </section>

      {sheet.spellcasting.length > 0 && (
        <section className="bf-section">
          <div className="sh-head">Spells</div>
          {sheet.spellcasting.map(sc => {
            const picked = build.spells[sc.classId] ?? { cantrips: [], spells: [] }
            const spellTitle = sc.mode === 'known' ? `${sc.className} spells known`
              : sc.mode === 'spellbook' ? `${sc.className} spellbook`
              : `${sc.className} spells you usually prepare (optional; for the cheat sheet)`
            return (
              <div key={sc.classId}>
                {sc.cantripsAllowed > 0 && (
                  <SpellPicker title={`${sc.className} cantrips`} options={sc.options.cantrips} selected={picked.cantrips}
                    max={sc.cantripsAllowed} onChange={ids => setSpells(sc.classId, 'cantrips', ids)} />
                )}
                {sc.maxSpellLevel > 0 && (
                  <SpellPicker title={spellTitle} options={sc.options.spells} selected={picked.spells}
                    max={sc.spellsAllowed} onChange={ids => setSpells(sc.classId, 'spells', ids)} />
                )}
              </div>
            )
          })}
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
