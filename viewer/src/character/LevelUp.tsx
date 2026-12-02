// Guided level-up: one level at a time, once the DM has raised the party
// level. Splits the level into what you get and what you choose, offers only
// legal options (rules are enforced), and finishes with what to write on the
// paper sheet.
import { useMemo, useState } from 'react'
import { classOptionsAt, previewLevels, averageHp, resolve, dropUnusedSpells, type Rules, type HeldItem } from '../../../shared/rules/engine'
import type { Build } from '../../../shared/rules/types'
import { ChoicePicker, SpellPicker, choiceDone } from './BuildForm'
import { RulesText, Chevron, ResourcesPanel } from './info'

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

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
    const b: Build = structuredClone(base)
    const last = b.levels[b.levels.length - 1]?.class
    b.levels.push({ class: last, choices: {}, hp: null })
    // Picks left over from an earlier class change go now.
    return dropUnusedSpells(b, rules)
  })
  const [openFeature, setOpenFeature] = useState<string | null>(null)
  const i = draft.levels.length - 1
  const n = i + 1
  const lv = draft.levels[i]

  const before = useMemo(() => resolve(base, rules, { partyLevel, items, spellbookExtra }), [base, rules, partyLevel, items, spellbookExtra])
  const sheet = useMemo(() => resolve(draft, rules, { partyLevel, items, spellbookExtra }), [draft, rules, partyLevel, items, spellbookExtra])
  const step = sheet.timeline.find(t => t.level === n)
  const options = classOptionsAt(draft, rules, i)
  const cls = rules.classes.get(lv.class)

  // Switching this level's class (or its subclass) unmarks the spells picked
  // for a class the build no longer casts with.
  const setLevel = (patch: Partial<Build['levels'][number]>) =>
    setDraft(d => dropUnusedSpells({ ...d, levels: d.levels.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, rules))
  const setChoice = (key: string, sel: string[]) => setLevel({ choices: { ...lv.choices, [key]: sel } })
  const setSpells = (classId: string, part: 'cantrips' | 'spells' | 'prepared', ids: string[]) => setDraft(d => {
    const cur = d.spells[classId] ?? { cantrips: [], spells: [] }
    const next = { ...cur, [part]: ids }
    // A spell taken out of the spellbook can't stay prepared.
    if (part === 'spells' && cur.prepared) next.prepared = cur.prepared.filter(id => ids.includes(id))
    return { ...d, spells: { ...d.spells, [classId]: next } }
  })

  const auto = (step?.gained ?? []).filter(f => !step?.choices.some(c => c.key === f.id))
  const open = (step?.choices ?? []).filter(c => !choiceDone(c))

  // Spells: new cantrips or spells this level lets the player learn.
  const spellRows = sheet.spellcasting.map(sc => {
    const old = before.spellcasting.find(x => x.classId === sc.classId)
    const picked = draft.spells[sc.classId] ?? { cantrips: [], spells: [] }
    return {
      sc, picked,
      newCantrips: sc.cantripsAllowed - (old?.cantripsAllowed ?? 0),
      newSpells: sc.spellsAllowed != null && old?.spellsAllowed != null ? sc.spellsAllowed - old.spellsAllowed : sc.spellsAllowed ?? 0,
      newMax: sc.maxSpellLevel > (old?.maxSpellLevel ?? 0),
    }
  })
  const spellsShort = spellRows.some(r => r.picked.cantrips.length < r.sc.cantripsAllowed ||
    (r.sc.mode !== 'prepared' && r.sc.spellsAllowed != null && r.picked.spells.length < r.sc.spellsAllowed - (r.sc.spellbookExtra ?? 0)))
  const ready = open.length === 0 && sheet.problems.length === 0 && !spellsShort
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
            <label className="bf-hp">Hit points rolled
              <input className="field" inputMode="numeric" placeholder={`avg ${averageHp(cls.hitDie)}`} value={lv.hp ?? ''}
                onChange={e => { const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2); setLevel({ hp: v === '' ? null : Number(v) }) }} />
              <span className="bf-count">d{cls.hitDie} · blank = average</span>
            </label>
          )}
        </div>
        {step && <div className="bf-info">{step.className} {step.classLevel}: +{step.hpGained} max HP with your Constitution.</div>}
      </section>

      <section className="bf-section">
        <div className="sh-head">You get</div>
        {step?.newSpellLevel != null && (
          <div className="bf-level-note">
            ✦ {ordinal(step.newSpellLevel)}-level spells: from now on you can learn and cast {ordinal(step.newSpellLevel)}-level {step.className.toLowerCase()} spells.
          </div>
        )}
        {auto.length === 0 && <div className="bf-info">No new features at this level, just the hit points{spellRows.some(r => r.newMax || r.newSpells > 0) ? ' and more spells' : ''}.</div>}
        {auto.map(f => {
          const isOpen = openFeature === f.id
          return (
            <div key={f.id} className="sh-feature">
              <button className="sh-f-name" onClick={() => setOpenFeature(isOpen ? null : f.id)} aria-expanded={isOpen}>
                <Chevron open={isOpen} />
                {f.name}<span className="sh-f-src">{f.source}</span>
              </button>
              {isOpen && <div className="sh-f-desc"><RulesText text={f.desc} /></div>}
            </div>
          )
        })}
      </section>

      {(step?.choices.length ?? 0) > 0 && (
        <section className="bf-section">
          <div className="sh-head">You choose</div>
          {step!.choices.map(c => <ChoicePicker key={c.key} choice={c} onChange={sel => setChoice(c.key, sel)} />)}
        </section>
      )}

      {spellRows.some(r => r.newCantrips > 0 || r.newSpells > 0 || r.newMax || r.sc.mode !== 'known') && (
        <section className="bf-section">
          <div className="sh-head">Spells</div>
          {spellRows.map(({ sc, picked, newCantrips, newSpells, newMax }) => (
            <div key={sc.classId}>
              <div className="bf-info">
                {(() => {
                  const parts = [newCantrips > 0 ? `${newCantrips} new cantrip${newCantrips === 1 ? '' : 's'}` : '',
                    newSpells > 0 ? `${newSpells} new spell${newSpells === 1 ? '' : 's'}` : '',
                    newMax ? `spells up to level ${sc.maxSpellLevel} now` : ''].filter(Boolean)
                  return parts.length ? `${parts.join(', ')}.` : 'No new spells this level.'
                })()}
                {sc.mode === 'known' && ' You may also swap one spell you know for another on your list.'}
              </div>
              {sc.cantripsAllowed > 0 && <SpellPicker title={`${sc.className} cantrips`} options={sc.options.cantrips} granted={sc.fromFeatures.cantrips} selected={picked.cantrips} max={sc.cantripsAllowed} onChange={ids => setSpells(sc.classId, 'cantrips', ids)} />}
              {sc.maxSpellLevel > 0 && <SpellPicker title={sc.mode === 'known' ? `${sc.className} spells known` : sc.mode === 'spellbook' ? `${sc.className} spellbook` : `${sc.className} spells you usually prepare`}
                options={sc.options.spells} granted={sc.fromFeatures.spells} selected={picked.spells} max={sc.spellsAllowed} formula={sc.spellsFormula}
                chosenLabel={sc.mode === 'spellbook' ? 'In your spellbook' : sc.mode === 'known' ? 'Known' : 'Usually prepared'} optional={sc.mode === 'prepared'}
                spare={sc.spellbookExtra ?? 0} note={sc.spellsNote}
                onChange={ids => setSpells(sc.classId, 'spells', ids)} />}
              {sc.mode === 'spellbook' && sc.maxSpellLevel > 0 && sc.preparedAllowed != null && (
                <SpellPicker title={`${sc.className}: spells prepared (optional)`}
                  options={sc.options.spells.filter(s => picked.spells.includes(s.id))}
                  selected={picked.prepared ?? []} max={sc.preparedAllowed} formula={sc.preparedFormula} optional
                  chosenLabel="Prepared" emptyText="None marked yet. Pick from your spellbook below; prepared spells are the ones on your cheat sheet."
                  onChange={ids => setSpells(sc.classId, 'prepared', ids)} />
              )}
            </div>
          ))}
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
          {busy ? 'Saving…' : ready ? `Finish level ${n}` : `${open.length || ''} ${open.length ? 'choice' + (open.length === 1 ? '' : 's') + ' left' : spellsShort ? 'Pick your spells' : 'Fix the problems above'}`.trim()}
        </button>
        <button className="account-signout" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
