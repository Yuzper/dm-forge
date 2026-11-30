// The character as the rules engine resolves it: what to write on the paper
// sheet, and the action cheat sheet (printable, to sit next to the sheet).
import { useState } from 'react'
import type { Sheet, CheatEntry, SpellRef, SheetChange, PreviewLevel } from '../../../shared/rules/engine'
import { ABILITY_NAMES, type Ability } from '../../../shared/rules/types'

const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

function Column({ title, entries, spells }: { title: string; entries: CheatEntry[]; spells?: SpellRef[] }) {
  return (
    <div className="cs-col">
      <div className="cs-col-head">{title}</div>
      {entries.map((e, i) => (
        <div key={i} className={'cs-entry' + (e.source === 'Rules' ? ' cs-basic' : '')}>
          <div className="cs-name">{e.name}{e.uses && <span className="cs-uses">{e.uses}</span>}</div>
          <div className="cs-sum">{e.summary}</div>
          {e.source !== 'Rules' && <div className="cs-src">{e.source}</div>}
        </div>
      ))}
      {spells && spells.length > 0 && (
        <div className="cs-entry cs-spells">
          <div className="cs-name">Spells</div>
          <div className="cs-sum">{spells.map(s => `${s.name}${s.level ? ` (${ordinal(s.level)})` : ''}`).join(', ')}</div>
        </div>
      )}
      {entries.length === 0 && !(spells && spells.length) && <div className="cs-empty">—</div>}
    </div>
  )
}

export function CheatSheet({ sheet, name }: { sheet: Sheet; name: string }) {
  const c = sheet.cheat
  return (
    <section className="cheat-sheet">
      <div className="cs-head">
        <div>
          <div className="cs-title">{name}</div>
          <div className="cs-line">
            Level {sheet.level} · {sheet.classLevels.map(cl => `${cl.name} ${cl.level}${cl.subclass ? ` (${cl.subclass.name})` : ''}`).join(' / ')}
            {sheet.spellcasting.map(sc => ` · ${sc.className} spell DC ${sc.saveDc}, attack ${sign(sc.attackBonus)}`).join('')}
          </div>
        </div>
        <button className="cs-print" onClick={() => {
          document.body.classList.add('print-cheat')
          window.print()
          setTimeout(() => document.body.classList.remove('print-cheat'), 500)
        }}>Print</button>
      </div>
      <div className="cs-grid">
        <Column title={c.attacks > 1 ? `Action · ${c.attacks} attacks` : 'Action'} entries={c.action} />
        <Column title="Bonus action" entries={c.bonus} spells={c.bonusSpells} />
        <Column title="Reaction" entries={c.reaction} spells={c.reactionSpells} />
        <Column title="Other timing" entries={c.other} />
      </div>
    </section>
  )
}

export function SheetView({ sheet }: { sheet: Sheet }) {
  const [openFeature, setOpenFeature] = useState<string | null>(null)
  const slotText = sheet.slots.map((n, i) => (n ? `${ordinal(i + 1)} ${n}` : '')).filter(Boolean).join(' · ')

  return (
    <div className="sheet">
      <section className="sh-paper">
        <div className="sh-head">For your paper sheet</div>
        <div className="sh-stats">
          {(Object.keys(sheet.abilities) as Ability[]).map(a => (
            <div key={a} className="sh-ab" title={ABILITY_NAMES[a]}>
              <div className="sh-ab-k">{a.toUpperCase()}</div>
              <div className="sh-ab-v">{sheet.abilities[a].score}</div>
              <div className="sh-ab-m">{sign(sheet.abilities[a].mod)}</div>
            </div>
          ))}
        </div>
        <div className="sh-facts">
          <span><b>Max HP</b> {sheet.hpMax}</span>
          <span><b>Hit dice</b> {sheet.hitDice || '—'}</span>
          <span><b>Proficiency</b> {sign(sheet.profBonus)}</span>
          {sheet.speed != null && <span><b>Speed</b> {sheet.speed} ft</span>}
          {slotText && <span><b>Spell slots</b> {slotText}</span>}
          {sheet.pact && <span><b>Pact slots</b> {sheet.pact.count} × {ordinal(sheet.pact.level)}</span>}
        </div>
        <div className="sh-facts">
          <span><b>Saves</b> {(Object.keys(sheet.savingThrows) as Ability[]).filter(a => sheet.savingThrows[a].proficient).map(a => `${a.toUpperCase()} ${sign(sheet.savingThrows[a].bonus)}`).join(', ') || '—'}</span>
        </div>
        <div className="sh-skills">
          {sheet.skills.map(s => (
            <span key={s.id} className={'sh-skill sk-' + s.proficiency} title={s.proficiency === 'none' ? '' : s.proficiency}>
              {s.name} {sign(s.bonus)}{s.proficiency === 'expertise' ? ' ★' : ''}
            </span>
          ))}
        </div>
        {(['armor', 'weapons', 'tools', 'languages'] as const).map(k => sheet.proficiencies[k].length > 0 && (
          <div key={k} className="sh-profs"><b>{k[0].toUpperCase() + k.slice(1)}</b> {sheet.proficiencies[k].join(', ')}</div>
        ))}
      </section>

      {sheet.spells.some(l => l.cantrips.length || l.spells.length || l.always.length) && (
        <section className="sh-block">
          <div className="sh-head">Spells</div>
          {sheet.spells.map(l => (
            <div key={l.source} className="sh-spells">
              <b>{l.source}</b>
              {l.cantrips.length > 0 && <div><span className="sh-k">Cantrips</span> {l.cantrips.map(s => s.name).join(', ')}</div>}
              {l.spells.length > 0 && <div><span className="sh-k">Spells</span> {l.spells.map(s => `${s.name} (${ordinal(s.level)})`).join(', ')}</div>}
              {l.always.length > 0 && <div><span className="sh-k">Always prepared</span> {l.always.map(s => s.name).join(', ')}</div>}
            </div>
          ))}
        </section>
      )}

      <section className="sh-block">
        <div className="sh-head">Features and traits</div>
        {sheet.features.map((f, i) => {
          const key = `${f.id}-${i}`
          const open = openFeature === key
          return (
            <div key={key} className="sh-feature">
              <button className="sh-f-name" onClick={() => setOpenFeature(open ? null : key)}>
                {f.name}{f.chosen?.length ? <span className="sh-f-chosen">: {f.chosen.join(', ')}</span> : null}
                <span className="sh-f-src">{f.source}</span>
              </button>
              {open && (
                <div className="sh-f-desc">
                  {f.desc.trim()
                    ? f.desc.split(/\n\n+/).map((p, j) => <p key={j}>{p}</p>)
                    : <p className="sh-missing">The rules text for this hasn't been typed in yet.</p>}
                </div>
              )}
            </div>
          )
        })}
      </section>
    </div>
  )
}

// After a level-up: exactly what changed, to copy onto the paper sheet.
export function WriteOnSheet({ changes, onDone }: { changes: SheetChange[]; onDone: () => void }) {
  const groups: { key: SheetChange['group']; title: string }[] = [
    { key: 'level', title: 'Level' }, { key: 'numbers', title: 'Numbers' },
    { key: 'features', title: 'Features' }, { key: 'spells', title: 'Spells' }, { key: 'skills', title: 'Proficiencies' },
  ]
  return (
    <section className="write-sheet">
      <div className="sh-head">Write this on your sheet</div>
      {groups.map(g => {
        const lines = changes.filter(c => c.group === g.key)
        if (!lines.length) return null
        return (
          <div key={g.key} className="ws-group">
            <div className="ws-title">{g.title}</div>
            <ul>{lines.map((c, i) => <li key={i}>{c.text}</li>)}</ul>
          </div>
        )
      })}
      {changes.length === 0 && <div className="bf-info">Nothing to change on your sheet.</div>}
      <button className="notes-edit" onClick={onDone}>Done</button>
    </section>
  )
}

// Level by level: what each level gave, and what the next few bring.
export function Timeline({ sheet, preview }: { sheet: Sheet; preview: PreviewLevel[] }) {
  return (
    <section className="sh-block">
      <div className="sh-head">Level by level</div>
      {sheet.timeline.map(t => {
        const picked = t.choices.filter(c => c.selected.length).map(c => {
          const names = c.selected.map(id => c.options.find(o => o.id === id)?.name ?? id.replace(/^feat:[^:]+:/, ''))
          return `${c.title}: ${names.join(', ')}`
        })
        const got = t.gained.map(f => f.name)
        return (
          <div key={t.level} className="tl-row">
            <span className="tl-n">{t.level}</span>
            <span className="tl-body">
              <b>{t.className} {t.classLevel}</b> <span className="bf-count">+{t.hpGained} HP</span>
              {got.length > 0 && <span> · {got.join(' · ')}</span>}
              {picked.length > 0 && <span className="tl-picked"> · {picked.join(' · ')}</span>}
            </span>
          </div>
        )
      })}
      {preview.length > 0 && <>
        <div className="sh-head" style={{ marginTop: 14 }}>Coming up</div>
        {preview.map(p => (
          <div key={`${p.classId}-${p.classLevel}`} className="tl-row tl-future">
            <span className="tl-n">·</span>
            <span className="tl-body"><b>{p.className} {p.classLevel}</b>{' '}
              {p.features.length ? p.features.map(f => (f.choice ? `${f.name} (${f.choice.toLowerCase()})` : f.name)).join(' · ') : <span className="bf-count">hit points only</span>}
            </span>
          </div>
        ))}
      </>}
    </section>
  )
}
