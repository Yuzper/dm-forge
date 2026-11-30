// Guided level-up: one level at a time, once the DM has raised the party
// level. Splits the level into what you get and what you choose, offers only
// legal options (rules are enforced), and finishes with what to write on the
// paper sheet.
import { useMemo, useState } from 'react'
import { classOptionsAt, previewLevels, averageHp, resolve, type Rules, type HeldItem } from '../../../shared/rules/engine'
import type { Build } from '../../../shared/rules/types'
import { ChoicePicker, SpellPicker } from './BuildForm'

export function LevelUp({ base, rules, partyLevel, items, busy, onFinish, onCancel }: {
  base: Build                      // the saved build, before this level
  rules: Rules
  partyLevel: number | null
  items: HeldItem[]
  busy: boolean
  onFinish: (next: Build) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Build>(() => {
    const b: Build = structuredClone(base)
    const last = b.levels[b.levels.length - 1]?.class
    b.levels.push({ class: last, choices: {}, hp: null })
    return b
  })
  const [openFeature, setOpenFeature] = useState<string | null>(null)
  const i = draft.levels.length - 1
  const n = i + 1
  const lv = draft.levels[i]

  const before = useMemo(() => resolve(base, rules, { partyLevel, items }), [base, rules, partyLevel, items])
  const sheet = useMemo(() => resolve(draft, rules, { partyLevel, items }), [draft, rules, partyLevel, items])
  const step = sheet.timeline.find(t => t.level === n)
  const options = classOptionsAt(draft, rules, i)
  const cls = rules.classes.get(lv.class)

  const setLevel = (patch: Partial<Build['levels'][number]>) =>
    setDraft(d => ({ ...d, levels: d.levels.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
  const setChoice = (key: string, sel: string[]) => setLevel({ choices: { ...lv.choices, [key]: sel } })
  const setSpells = (classId: string, part: 'cantrips' | 'spells', ids: string[]) => {
    const cur = draft.spells[classId] ?? { cantrips: [], spells: [] }
    setDraft(d => ({ ...d, spells: { ...d.spells, [classId]: { ...cur, [part]: ids } } }))
  }

  const auto = (step?.gained ?? []).filter(f => !step?.choices.some(c => c.key === f.id))
  const open = (step?.choices ?? []).filter(c => (c.kind === 'asi'
    ? !(c.selected.length === 2 || (c.selected.length === 1 && c.selected[0].startsWith('feat:')))
    : c.selected.length < c.pick))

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
    (r.sc.mode === 'known' && r.sc.spellsAllowed != null && r.picked.spells.length < r.sc.spellsAllowed))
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
        {auto.length === 0 && <div className="bf-info">No new features at this level, just the hit points{spellRows.some(r => r.newMax || r.newSpells > 0) ? ' and more spells' : ''}.</div>}
        {auto.map(f => {
          const isOpen = openFeature === f.id
          return (
            <div key={f.id} className="sh-feature">
              <button className="sh-f-name" onClick={() => setOpenFeature(isOpen ? null : f.id)}>
                {f.name}<span className="sh-f-src">{f.source}</span>
              </button>
              {isOpen && <div className="sh-f-desc">{f.desc.trim() ? f.desc.split(/\n\n+/).map((p, k) => <p key={k}>{p}</p>) : <p className="sh-missing">The rules text for this hasn't been typed in yet.</p>}</div>}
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
              {sc.cantripsAllowed > 0 && <SpellPicker title={`${sc.className} cantrips`} options={sc.options.cantrips} selected={picked.cantrips} max={sc.cantripsAllowed} onChange={ids => setSpells(sc.classId, 'cantrips', ids)} />}
              {sc.maxSpellLevel > 0 && <SpellPicker title={sc.mode === 'known' ? `${sc.className} spells known` : sc.mode === 'spellbook' ? `${sc.className} spellbook (add 2 spells)` : `${sc.className} spells you usually prepare`}
                options={sc.options.spells} selected={picked.spells} max={sc.spellsAllowed} onChange={ids => setSpells(sc.classId, 'spells', ids)} />}
            </div>
          ))}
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

      {sheet.problems.length > 0 && <div className="ch-status bad">Not allowed yet:<ul>{sheet.problems.map((p, k) => <li key={k}>{p}</li>)}</ul></div>}
      <div className="ch-actions" style={{ marginTop: 12 }}>
        <button className="login-btn ne-save" disabled={!ready || busy} onClick={() => onFinish(draft)}>
          {busy ? 'Saving…' : ready ? `Finish level ${n}` : `${open.length || ''} ${open.length ? 'choice' + (open.length === 1 ? '' : 's') + ' left' : spellsShort ? 'Pick your spells' : 'Fix the problems above'}`.trim()}
        </button>
        <button className="account-signout" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
