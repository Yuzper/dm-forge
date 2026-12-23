// Guided level-up: one level at a time, once the DM has raised the party
// level. Splits the level into what you get and what you choose, offers only
// legal options (rules are enforced), and finishes with what to write on the
// paper sheet.
import { useMemo, useState } from 'react'
import { classOptionsAt, previewLevels, averageHp, resolve, normalizeBuild, type Rules, type HeldItem } from '../../../shared/rules/engine'
import type { Build } from '../../../shared/rules/types'
import { LevelChoice, LevelSpells, choiceDone } from './BuildForm'
import { RulesText, Chevron, ClassInfo, ResourcesPanel, SpellCard, levelWords } from './info'

export function LevelUp({ base, rules, partyLevel, items, spellbookExtra = 0, busy, onFinish, onCancel }: {
  base: Build                      // the saved build, before this level
  rules: Rules
  partyLevel: number | null
  items: HeldItem[]
  spellbookExtra?: number          // spellbook places the DM allowed for copied spells
  busy: boolean
  onFinish: (next: Build) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Build>(() => {
    // An older build's spell lists are shared out over its levels first, so
    // the new level only asks for what it adds.
    const b: Build = normalizeBuild(structuredClone(base), rules)
    const last = b.levels[b.levels.length - 1]?.class
    // Picks left over from an earlier class change go now.
    return normalizeBuild({ ...b, levels: [...b.levels, { class: last, choices: {}, hp: null }] }, rules)
  })
  const w = levelWords(rules)
  const [openFeature, setOpenFeature] = useState<string | null>(null)
  const i = draft.levels.length - 1
  const n = i + 1
  const lv = draft.levels[i]

  const before = useMemo(() => resolve(base, rules, { partyLevel, items, spellbookExtra }), [base, rules, partyLevel, items, spellbookExtra])
  const sheet = useMemo(() => resolve(draft, rules, { partyLevel, items, spellbookExtra }), [draft, rules, partyLevel, items, spellbookExtra])
  const step = sheet.timeline.find(t => t.level === n)
  const options = classOptionsAt(draft, rules, i)
  const cls = rules.classes.get(lv.class)

  // Every change keeps the spell lists in step with the levels; switching this
  // level's class (or its subclass) unmarks the spells picked for a class the
  // build no longer casts with.
  const setLevel = (patch: Partial<Build['levels'][number]>) =>
    setDraft(d => normalizeBuild({ ...d, levels: d.levels.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, rules))
  const setChoice = (key: string, sel: string[]) => setLevel({ choices: { ...lv.choices, [key]: sel } })
  // A pick at an earlier level that this one made room in (Ritual Caster, as
  // the proficiency bonus grows): asked here too, and kept at its own level.
  const grown = sheet.choices.filter(c => c.scope === 'level' && c.level !== n && !choiceDone(c))
  const setEarlier = (level: number, key: string, sel: string[]) =>
    setDraft(d => normalizeBuild({ ...d, levels: d.levels.map((x, j) => (j === level - 1 ? { ...x, choices: { ...x.choices, [key]: sel } } : x)) }, rules))
  const [earlier, setEarlierKeys] = useState<string[]>([])
  const grownKeys = grown.map(c => `${c.level}|${c.key}`)
  const keep = [...new Set([...earlier, ...grownKeys])]
  if (keep.length !== earlier.length) setEarlierKeys(keep)
  const asked = sheet.choices.filter(c => c.scope === 'level' && c.level !== n && keep.includes(`${c.level}|${c.key}`))

  const gained = (step?.gained ?? []).filter(f => !step?.choices.some(c => c.key === f.id))
  // A patron's expanded spells only join the list; they're picked below.
  const auto = gained.filter(f => !f.listOnly)
  const listed = gained.filter(f => f.listOnly)
  const open = [...(step?.choices ?? []).filter(c => !choiceDone(c)), ...grown]
  // This level's own choices, then its class spell picks (new cantrips and
  // spells, and the optional swap).
  const featureChoices = (step?.choices ?? []).filter(c => !c.spells)
  const spellChoices = (step?.choices ?? []).filter(c => c.spells)
  const newSpells = spellChoices.some(c => !c.optional && c.pick > 0)
  // The hit points roll is required here (the full editor still takes a blank as the average).
  const hpMissing = !!cls && lv.hp == null
  const ready = open.length === 0 && sheet.problems.length === 0 && !hpMissing
  const choicesLeft = `${open.length} choice${open.length === 1 ? '' : 's'} left`
  const upcoming = previewLevels(sheet, rules, 3).filter(p => p.classId === lv.class)

  return (
    <div className="levelup">
      <div className="lu-head">
        <div>
          <div className="lu-title">Level {n}</div>
          <div className="items-sub" style={{ margin: 0 }}>
            {partyLevel != null && `Your DM has opened levels up to ${partyLevel}. `}Roll at the table, then enter what you got here.
          </div>
        </div>
      </div>

      {sheet.problems.length > 0 && <div className="ch-status bad ch-sticky">Not allowed yet:<ul>{sheet.problems.map((p, k) => <li key={k}>{p}</li>)}</ul></div>}

      <section className="bf-section">
        <div className="bf-level-head">
          <label className="bf-label" style={{ minWidth: 0 }}>Class
            <select className="field bf-select" value={lv.class} onChange={e => setLevel({ class: e.target.value, choices: {}, hp: null })}>
              {options.map(o => <option key={o.id} value={o.id} disabled={!!o.disabled} title={o.disabled}>{o.name}{o.disabled ? ' (needs higher scores)' : ''}</option>)}
            </select>
          </label>
          {cls && (
            <label className={'bf-hp' + (hpMissing ? ' need' : '')}>Hit points rolled
              <input className="field" inputMode="numeric" required aria-required="true" placeholder={`1–${cls.hitDie}`} value={lv.hp ?? ''}
                onChange={e => { const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2); setLevel({ hp: v === '' ? null : Number(v) }) }} />
              <span className="bf-count">d{cls.hitDie} · required</span>
            </label>
          )}
        </div>
        {step && (hpMissing
          ? <div className="bf-info">Roll your d{cls!.hitDie} at the table and enter what you got; your Constitution is added to it. (The average would be {averageHp(cls!.hitDie)}.)</div>
          : <div className="bf-info">{step.className} {step.classLevel}: +{step.hpGained} max HP with your Constitution.</div>)}
        {step?.classLevel === 1 && <ClassInfo key={lv.class} id={lv.class} />}
      </section>

      <section className="bf-section">
        <div className="sh-head">You get</div>
        {step?.newSpellLevel != null && (
          <div className="bf-level-note">
            ✦ {w.e24 ? w.head(step.newSpellLevel) : w.adj(step.newSpellLevel)} spells: from now on you can {w.e24 ? 'prepare' : 'learn'} and cast {w.adj(step.newSpellLevel)} {step.className.toLowerCase()} spells.
          </div>
        )}
        {auto.length === 0 && <div className="bf-info">No new features at this level, just the hit points{newSpells ? ' and new spells' : ''}.</div>}
        {listed.length > 0 && (() => {
          const key = 'added-to-list'
          const isOpen = openFeature === key
          return (
            <div className="sh-feature">
              <button className="sh-f-name" onClick={() => setOpenFeature(isOpen ? null : key)} aria-expanded={isOpen}>
                <Chevron open={isOpen} />
                Added to your {step!.className.toLowerCase()} spell list: {listed.map(f => f.name).join(', ')}
                <span className="sh-f-src">{listed[0].source}</span>
              </button>
              {isOpen && (
                <div className="sh-f-desc">
                  <RulesText text={listed[0].desc} />
                  <p>Not learned yet: pick {listed.length === 1 ? 'it' : 'them'} as a new spell below, now or later.</p>
                  {listed.map(f => f.spell && rules.spells.get(f.spell) && <SpellCard key={f.id} spell={rules.spells.get(f.spell)!} />)}
                </div>
              )}
            </div>
          )
        })()}
        {auto.map(f => {
          const isOpen = openFeature === f.id
          return (
            <div key={f.id} className="sh-feature">
              <button className="sh-f-name" onClick={() => setOpenFeature(isOpen ? null : f.id)} aria-expanded={isOpen}>
                <Chevron open={isOpen} />
                {f.name}<span className="sh-f-src">{f.source}</span>
              </button>
              {isOpen && (
                <div className="sh-f-desc">
                  <RulesText text={f.desc} />
                  {f.spell && rules.spells.get(f.spell) && <SpellCard spell={rules.spells.get(f.spell)!} />}
                </div>
              )}
            </div>
          )
        })}
      </section>

      {asked.length > 0 && (
        <section className="bf-section">
          <div className="sh-head">More from earlier <span className="bf-count">this level made room for another pick</span></div>
          {asked.map(c => <LevelChoice key={`${c.level}-${c.key}`} choice={c} onChange={sel => setEarlier(c.level!, c.key, sel)} />)}
        </section>
      )}

      {featureChoices.length > 0 && (
        <section className="bf-section">
          <div className="sh-head">You choose</div>
          {featureChoices.map(c => <LevelChoice key={c.key} choice={c} onChange={sel => setChoice(c.key, sel)} />)}
        </section>
      )}

      {spellChoices.length > 0 && (
        <section className="bf-section">
          <div className="sh-head">Spells at this level</div>
          <LevelSpells choices={spellChoices} onChange={(c, sel) => setChoice(c.key, sel)} />
        </section>
      )}

      {(sheet.slots.some(x => x > 0) || sheet.pact || sheet.resources.length > 0) && (
        <section className="bf-section">
          <div className="sh-head">Slots and uses at level {n}</div>
          <ResourcesPanel sheet={sheet} before={before} />
        </section>
      )}

      {upcoming.length > 0 && (
        <section className="bf-section">
          <div className="sh-head">Coming up</div>
          {upcoming.map(p => (
            <div key={p.classLevel} className="lu-next">
              <b>{p.className} {p.classLevel}</b>{' '}
              {p.features.length ? p.features.map(f => f.choice ? `${f.name} (${f.choice.toLowerCase()})` : f.name).join(' · ') : <span className="bf-count">hit points only</span>}
            </div>
          ))}
        </section>
      )}

      <div className="ch-actions" style={{ marginTop: 12 }}>
        <button className="login-btn ne-save" disabled={!ready || busy} onClick={() => onFinish(draft)}>
          {busy ? 'Saving…' : ready ? `Finish level ${n}`
            : hpMissing && open.length ? `Hit points and ${choicesLeft}`
            : open.length ? choicesLeft
            : sheet.problems.length ? 'Fix the problems above'
            : 'Enter your hit points roll'}
        </button>
        <button className="account-signout" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
