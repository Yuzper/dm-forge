// The character as the rules engine resolves it: what to write on the paper
// sheet, and the action cheat sheet (printable, to sit next to the sheet).
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { nameOf, type Sheet, type CheatEntry, type SpellRef, type SheetChange, type PreviewLevel, type ResolvedFeature } from '../../../shared/rules/engine'
import { ABILITIES, ABILITY_NAMES, type Ability } from '../../../shared/rules/types'
import { useRules, useWords, RulesText, SpellCard, AbilityBreakdown, Chevron, ResourcesPanel, LevelSlots, pickSummary } from './info'

const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const classLine = (sheet: Sheet) => sheet.classLevels.map(cl => `${cl.name} ${cl.level}${cl.subclass ? ` (${cl.subclass.name})` : ''}`).join(' / ')

// An entry without its own count borrows the pool it spends (Lay on Hands,
// Channel Divinity: Sacred Weapon → Channel Divinity).
function usesFor(sheet: Sheet, e: CheatEntry): string | undefined {
  if (e.uses) return e.uses
  const r = sheet.resources.find(x => x.name === e.name) ?? sheet.resources.find(x => x.name === e.name.split(':')[0].trim())
  return r ? `${r.amount}${r.per ? `/${r.per}` : ''}` : undefined
}

function Column({ sheet, title, entries, spells }: { sheet: Sheet; title: string; entries: CheatEntry[]; spells?: SpellRef[] }) {
  const w = useWords()
  return (
    <div className="cs-col">
      <div className="cs-col-head">{title}</div>
      {entries.map((e, i) => {
        const uses = usesFor(sheet, e)
        return (
          <div key={i} className={'cs-entry' + (e.source === 'Rules' ? ' cs-basic' : '')}>
            <div className="cs-name">{e.name}{uses && <span className="cs-uses">{uses}</span>}</div>
            <div className="cs-sum">{e.summary}</div>
            {e.source !== 'Rules' && <div className="cs-src">{e.source}</div>}
          </div>
        )
      })}
      {spells && spells.length > 0 && (
        <div className="cs-entry cs-spells">
          <div className="cs-name">Spells</div>
          <div className="cs-sum">{spells.map(s => `${s.name}${s.level ? ` (${w.short(s.level)})` : ''}`).join(', ')}</div>
        </div>
      )}
      {entries.length === 0 && !(spells && spells.length) && <div className="cs-empty">—</div>}
    </div>
  )
}

type Orientation = 'portrait' | 'landscape'
const ORIENTATION_KEY = 'dmf-print-orientation'

export function CheatSheet({ sheet, name }: { sheet: Sheet; name: string }) {
  const c = sheet.cheat
  const [printing, setPrinting] = useState(false)
  const [orientation, setOrientation] = useState<Orientation>(() => {
    try { return localStorage.getItem(ORIENTATION_KEY) === 'landscape' ? 'landscape' : 'portrait' } catch { return 'portrait' }
  })
  const pick = (o: Orientation) => {
    setOrientation(o)
    try { localStorage.setItem(ORIENTATION_KEY, o) } catch { /* private mode: just this visit */ }
  }
  return (
    <section className="cheat-sheet">
      <div className="cs-head">
        <div>
          <div className="cs-title">{name}</div>
          <div className="cs-line">
            Level {sheet.level} · {classLine(sheet)}
            {sheet.spellcasting.map(sc => ` · ${sc.className} spell DC ${sc.saveDc}, attack ${sign(sc.attackBonus)}`).join('')}
          </div>
        </div>
        <div className="cs-print-row">
          <div className="cs-orient" role="group" aria-label="Page orientation">
            {(['portrait', 'landscape'] as const).map(o => (
              <button key={o} className={orientation === o ? 'on' : ''} aria-pressed={orientation === o} onClick={() => pick(o)}
                title={o === 'portrait' ? 'Print upright (tall page)' : 'Print sideways (wide page)'}>
                <span className={`cs-orient-ico ${o}`} aria-hidden="true" />{o === 'portrait' ? 'Portrait' : 'Landscape'}
              </button>
            ))}
          </div>
          <button className="cs-print" onClick={() => setPrinting(true)}>Print</button>
        </div>
      </div>
      <div className="cs-grid">
        <Column sheet={sheet} title={c.attacks > 1 ? `Action · ${c.attacks} attacks` : 'Action'} entries={c.action} />
        <Column sheet={sheet} title="Bonus action" entries={c.bonus} spells={c.bonusSpells} />
        <Column sheet={sheet} title="Reaction" entries={c.reaction} spells={c.reactionSpells} />
        <Column sheet={sheet} title="Other timing" entries={c.other} />
      </div>
      {printing && <PrintSheet sheet={sheet} name={name} orientation={orientation} onDone={() => setPrinting(false)} />}
    </section>
  )
}

// ── Printing ─────────────────────────────────────────────────────────────────
// A turn sheet to lay next to the paper character sheet, not a copy of it: the
// numbers you roll with, what you can do on a turn, the features you use, and
// the spells on a page of their own. Rendered into its own element outside the
// app, which is hidden while printing.

function PrintSheet({ sheet, name, orientation, onDone }: { sheet: Sheet; name: string; orientation: Orientation; onDone: () => void }) {
  const rules = useRules()
  const w = useWords()
  const [host] = useState(() => {
    const el = document.createElement('div')
    el.id = 'print-root'
    return el
  })
  useEffect(() => {
    document.body.appendChild(host)
    document.body.classList.add('printing')
    // The page's way up: the print dialog follows @page, so set it for this print.
    const page = document.createElement('style')
    page.textContent = `@media print { @page { size: ${orientation}; margin: 12mm; } }`
    document.head.appendChild(page)
    const done = () => onDone()
    window.addEventListener('afterprint', done)
    // Let the page render into the new element before the print dialog opens.
    const t = window.setTimeout(() => window.print(), 50)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('afterprint', done)
      document.body.classList.remove('printing')
      page.remove()
      host.remove()
    }
  }, [])

  const c = sheet.cheat
  const own = (list: CheatEntry[]) => list.filter(e => e.source !== 'Rules')
  const basic = (list: CheatEntry[]) => list.filter(e => e.source === 'Rules' && e.name !== 'Attack' && e.name !== 'Cast a Spell')
  const lead = (list: CheatEntry[]) => list.filter(e => e.source === 'Rules' && (e.name === 'Attack' || e.name === 'Cast a Spell'))
  const usesOf = (e: CheatEntry) => usesFor(sheet, e)

  // What goes on the d20: weapons assume proficiency; finesse weapons may use Dex.
  const ab = sheet.abilities
  const melee = sheet.profBonus + ab.str.mod
  const finesse = sheet.profBonus + ab.dex.mod
  const ranged = sheet.profBonus + ab.dex.mod

  // A wizard's spellbook spells say whether they're prepared today.
  const alwaysWord = (l: Sheet['spells'][number]) => (!w.e24 && sheet.spellcasting.find(sc => sc.className === l.source)?.mode === 'known' ? 'always known' : 'always prepared')
  // Where a spell comes from, and how it's cast if not the usual way:
  // "Cleric (Light Domain), always prepared", "Infernal Legacy, 1/long rest".
  const subOf = (l: Sheet['spells'][number]) => sheet.classLevels.find(c => c.name === l.source)?.subclass?.name
  const fromLabel = (l: Sheet['spells'][number], s: SpellRef) => {
    const always = l.always.some(a => a.id === s.id)
    const feature = l.from?.[s.id] ?? (always ? subOf(l) : undefined)
    const how = always ? alwaysWord(l)
      : l.spellbook && s.level > 0 && !l.from?.[s.id] ? (l.prepared?.some(p => p.id === s.id) ? 'prepared' : 'spellbook') : ''
    return [feature ? `${l.source} (${feature})` : l.source, how, l.notes?.[s.id]].filter(Boolean).join(', ')
  }
  const spells = sheet.spells.flatMap(l => [...l.cantrips, ...l.spells, ...l.always].map(s => ({ s, source: fromLabel(l, s) })))
  const seen = new Set<string>()
  const spellRows = spells.filter(({ s }) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .sort((a, b) => a.s.level - b.s.level || a.s.name.localeCompare(b.s.name))

  // Features you use or need to know in play; one entry per rules text, so a
  // feature restated at a later level (Destroy Undead CR 1/2 → CR 1) shows once,
  // as the latest, and one taken again (Metamagic at 3rd and 10th) keeps every pick.
  const byText = new Map<string, ResolvedFeature>()
  for (const f of sheet.features) {
    if (f.sheetOnly) continue
    const key = (f.desc || f.name).trim()
    const prev = byText.get(key)
    byText.set(key, !prev ? f : {
      ...f,
      chosen: [...(prev.chosen ?? []), ...(f.chosen ?? [])],
      chosenDetails: [...(prev.chosenDetails ?? []), ...(f.chosenDetails ?? [])],
    })
  }
  const features = [...byText.values()]

  // Tick boxes for small counts, so the page can be marked as uses are spent.
  // The footnote under the features: what the character is proficient in.
  // "Crossbows, light" would read as two items in the list: "Light crossbows".
  const listName = (n: string) => n.replace(/^(\w+), (\w+)$/, (_, a: string, b: string) => `${b.charAt(0).toUpperCase()}${b.slice(1)} ${a.toLowerCase()}`)
  const p = sheet.proficiencies
  const profGroups = ([
    ['Saving throws', ABILITIES.filter(a => sheet.savingThrows[a].proficient).map(a => ABILITY_NAMES[a])],
    ['Skills', sheet.skills.filter(s => s.proficiency === 'proficient' || s.proficiency === 'expertise').map(s => s.name + (s.proficiency === 'expertise' ? ' (expertise)' : ''))],
    ['Armor', p.armor], ['Weapons', p.weapons.map(listName)], ['Tools', p.tools], ['Languages', p.languages],
  ] as [string, string[]][]).filter(([, list]) => list.length > 0)
  const Boxes = ({ n }: { n: number }) => <span className="ps-boxes">{Array.from({ length: n }, (_, i) => <span key={i} className="ps-box" />)}</span>
  const Count = ({ amount }: { amount: string }) => {
    const n = Number(amount)
    return Number.isInteger(n) && n > 0 && n <= 12 ? <><b className="ps-count">{n}</b><Boxes n={n} /></> : <b className="ps-count">{amount}</b>
  }
  const slotLevels = sheet.slots.map((n, i) => ({ level: i + 1, n })).filter(x => x.n > 0)
  const Slots = () => (slotLevels.length > 0 || sheet.pact) ? (
    <div className="ps-uses-row">
      {slotLevels.map(x => <span key={x.level} className="ps-use"><span className="ps-use-k">{w.e24 ? w.head(x.level) : w.short(x.level)} slots</span><Count amount={String(x.n)} /></span>)}
      {sheet.pact && <span className="ps-use"><span className="ps-use-k">Pact slots ({w.short(sheet.pact.level)})</span><Count amount={String(sheet.pact.count)} /><span className="ps-per">short rest</span></span>}
    </div>
  ) : null

  // `turn` marks the Action / Bonus action / Reaction blocks, whose headings
  // are the ones a player hunts for mid-turn; `note` sits beside the heading.
  const Block = ({ title, note, turn, entries, extra, children }: { title: string; note?: string; turn?: boolean; entries: CheatEntry[]; extra?: SpellRef[]; children?: ReactNode }) => (
    <div className={'ps-block' + (turn ? ' turn' : '')}>
      <h3 className={turn ? 'ps-turn' : undefined}>{title}{note && <span className="ps-turn-note">{note}</span>}</h3>
      {entries.map((e, i) => {
        const uses = usesOf(e)
        return (
          <div key={i} className="ps-entry">
            <b>{e.name}</b>{uses && <span className="ps-uses"> ({uses})</span>}. {e.summary}
            {e.source !== 'Rules' && <span className="ps-src"> — {e.source}</span>}
          </div>
        )
      })}
      {extra && extra.length > 0 && <div className="ps-entry"><b>Spells:</b> {extra.map(s => s.name).join(', ')}</div>}
      {entries.length === 0 && !(extra && extra.length) && <div className="ps-entry ps-none">—</div>}
      {children}
    </div>
  )

  return createPortal(
    <div className={`print-sheet ${orientation}`}>
      <header className="ps-head">
        <h1>{name}</h1>
        <div className="ps-sub">
          Level {sheet.level} · {classLine(sheet)}
          {sheet.species ? ` · ${sheet.species.name}` : ''}{sheet.background ? ` · ${sheet.background.name}` : ''}
        </div>
      </header>

      {/* How each spellcasting class may change its spells, worked out per class. */}
      {sheet.spellcasting.length > 0 && (
        <div className="ps-swap">
          <div className="ps-swap-k">Changing spells</div>
          {sheet.spellcasting.map(sc => <div key={sc.classId} className="ps-swap-line"><b>{sc.className}:</b> {sc.replaceRule}</div>)}
        </div>
      )}

      <div className="ps-numbers">
        <div className="ps-num">
          <div className="ps-num-k">Melee attack</div>
          <div className="ps-num-v">{sign(melee)}</div>
          <div className="ps-num-s">{finesse > melee ? <>Str · finesse {sign(finesse)} Dex</> : 'Strength'}</div>
        </div>
        <div className="ps-num">
          <div className="ps-num-k">Ranged attack</div>
          <div className="ps-num-v">{sign(ranged)}</div>
          <div className="ps-num-s">Dexterity</div>
        </div>
        {sheet.spellcasting.map(sc => (
          <div key={sc.classId} className="ps-num-pair">
            <div className="ps-num">
              <div className="ps-num-k">Spell attack</div>
              <div className="ps-num-v">{sign(sc.attackBonus)}</div>
              <div className="ps-num-s">{sc.className} · {ABILITY_NAMES[sc.ability]}</div>
            </div>
            <div className="ps-num">
              <div className="ps-num-k">Spell save DC</div>
              <div className="ps-num-v">{sc.saveDc}</div>
              <div className="ps-num-s">{sc.className}</div>
            </div>
          </div>
        ))}
      </div>
      <Slots />
      {sheet.resources.length > 0 && (
        <div className="ps-uses-row">
          {sheet.resources.map(r => (
            <span key={r.name} className="ps-use" title={r.note}>
              <span className="ps-use-k">{r.name}</span><Count amount={r.amount} />{r.per && <span className="ps-per">{r.per}</span>}
            </span>
          ))}
        </div>
      )}

      <h2>On your turn</h2>
      <div className="ps-actions">
        <Block turn title="Action" note={c.attacks > 1 ? `${c.attacks} attacks` : undefined} entries={[...lead(c.action), ...own(c.action)]}>
          {basic(c.action).length > 0 && (
            <div className="ps-entry ps-also"><b>Any action:</b> {basic(c.action).map(e => e.name).join(', ')}</div>
          )}
        </Block>
        <Block turn title="Bonus action" entries={c.bonus} extra={c.bonusSpells} />
        <Block turn title="Reaction" entries={c.reaction} extra={c.reactionSpells} />
        <Block title="Other timing" entries={c.other} />
      </div>

      {features.length > 0 && <>
        <h2>Features and traits</h2>
        <div className="ps-features">
          {features.map((f, i) => {
            const details = f.chosenDetails?.filter(d => d.desc.trim())
            return (
              <div key={`${f.id}-${i}`} className="ps-feature">
                <div className="ps-f-head"><b>{f.name}</b><span className="ps-src"> — {f.source}</span></div>
                {details?.length ? details.map(d => (
                  <div key={d.id} className="ps-chosen"><b>{d.name}.</b> {d.desc.replace(/\s+/g, ' ').trim()}</div>
                )) : <>
                  {f.chosen?.length ? <div className="ps-chosen"><b>Chosen:</b> {f.chosen.join(', ')}</div> : null}
                  <div className="ps-desc"><RulesText text={f.desc} missing="" /></div>
                </>}
              </div>
            )
          })}
        </div>
      </>}

      {profGroups.length > 0 && (
        <div className="ps-profs">
          <span className="ps-profs-k">Proficiencies</span>
          {profGroups.map(([k, list], i) => <span key={k}>{i > 0 && ' · '}<b>{k}:</b> {list.join(', ')}</span>)}
        </div>
      )}

      {spellRows.length > 0 && (
        <section className="ps-spells">
          <h2>Spells</h2>
          <div className="ps-spell-line">
            {sheet.spellcasting.map(sc => <span key={sc.classId}><b>{sc.className}</b> save DC {sc.saveDc}, spell attack {sign(sc.attackBonus)}</span>)}
            {sheet.spells.filter(l => l.casting).map(l => <span key={l.source}><b>{l.source}</b> save DC {l.casting!.saveDc}, spell attack {sign(l.casting!.attackBonus)}</span>)}
          </div>
          <Slots />
          <table className="ps-table">
            <thead><tr><th>Spell</th><th>Level</th><th>Time</th><th>Range</th><th>Duration</th><th>From</th></tr></thead>
            <tbody>
              {spellRows.map(({ s, source }) => {
                const def = rules?.spells.get(s.id)
                return (
                  <tr key={s.id}>
                    <td><b>{s.name}</b>{def?.ritual ? ' (R)' : ''}</td>
                    <td>{s.level === 0 ? 'Cantrip' : w.e24 ? s.level : w.short(s.level)}</td>
                    <td>{s.castingTime}</td>
                    <td>{def?.range ?? ''}</td>
                    <td>{def ? `${def.concentration ? 'Conc., ' : ''}${def.duration.replace(/^Concentration, /i, '')}` : ''}</td>
                    <td>{source}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
      <footer className="ps-foot">Made with DM Forge from your character build. Goes with your character sheet.</footer>
    </div>,
    host,
  )
}

// ── The sheet ────────────────────────────────────────────────────────────────

function FeatureRow({ f }: { f: ResolvedFeature }) {
  const rules = useRules()
  const [open, setOpen] = useState(false)
  return (
    <div className="sh-feature">
      <button className="sh-f-name" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Chevron open={open} />
        {f.name}{f.chosen?.length ? <span className="sh-f-chosen">: {f.chosen.join(', ')}</span> : null}
        <span className="sh-f-src">{f.source}</span>
      </button>
      {open && (
        <div className="sh-f-desc">
          <RulesText text={f.desc} />
          {f.chosenDetails?.map(d => {
            const spell = rules?.spells.get(d.id)
            return (
              <div key={d.id} className="sh-f-pick">
                <div className="sh-f-pick-name">{d.name}</div>
                {spell ? <SpellCard spell={spell} /> : <RulesText text={d.desc} />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function SheetView({ sheet }: { sheet: Sheet }) {
  const rules = useRules()
  const w = useWords()
  const [openSpell, setOpenSpell] = useState<string | null>(null)
  const [showSums, setShowSums] = useState(false)
  const spellDef = openSpell ? rules?.spells.get(openSpell) : undefined

  // A spell's chip, with how it's cast when that's special ("1/long rest") and
  // the feature that taught it, if any, on hover.
  const chips = (list: SpellRef[], withLevel = false, l?: Sheet['spells'][number]) => list.map(s => {
    const note = l?.notes?.[s.id]
    const from = l?.from?.[s.id]
    return (
      <button key={s.id} className={'sh-spell' + (openSpell === s.id ? ' on' : '')} onClick={() => setOpenSpell(openSpell === s.id ? null : s.id)}
        title={from ? `From ${from}` : undefined}>
        {s.name}{withLevel && s.level ? <span className="sh-spell-l"> {w.short(s.level)}</span> : null}
        {from && <span className="sh-spell-l"> · {from}</span>}
        {note && <span className="sh-spell-l"> · {note}</span>}
      </button>
    )
  })

  return (
    <div className="sheet">
      <section className="sh-paper">
        <div className="sh-head">
          For your paper sheet
          <button type="button" className="bf-mini" onClick={() => setShowSums(!showSums)}>{showSums ? 'Hide' : 'How the scores add up'}</button>
        </div>
        <div className="sh-stats">
          {(Object.keys(sheet.abilities) as Ability[]).map(a => (
            <button key={a} className="sh-ab" title={`${ABILITY_NAMES[a]}: ${sheet.abilities[a].parts.map(p => `${p.label} ${p.value}`).join(', ')}`} onClick={() => setShowSums(!showSums)}>
              <div className="sh-ab-k">{a.toUpperCase()}</div>
              <div className="sh-ab-v">{sheet.abilities[a].score}</div>
              <div className="sh-ab-m">{sign(sheet.abilities[a].mod)}</div>
            </button>
          ))}
        </div>
        {showSums && <AbilityBreakdown sheet={sheet} />}
        <div className="sh-facts">
          <span><b>Max HP</b> {sheet.hpMax}</span>
          <span><b>Hit dice</b> {sheet.hitDice || '—'}</span>
          <span><b>Proficiency</b> {sign(sheet.profBonus)}</span>
          {sheet.speed != null && <span><b>Speed</b> {sheet.speed} ft</span>}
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
        <ResourcesPanel sheet={sheet} title={`Slots and uses at level ${sheet.level}`} />
      </section>

      {sheet.spells.some(l => l.cantrips.length || l.spells.length || l.always.length) && (
        <section className="sh-block">
          <div className="sh-head">Spells <span className="bf-count">tap a spell for its card</span></div>
          {sheet.spells.map(l => (
            <div key={l.source} className="sh-spells">
              <b>{l.source}</b>
              {l.casting && <span className="bf-count"> {ABILITY_NAMES[l.casting.ability]}, save DC {l.casting.saveDc}, spell attack {sign(l.casting.attackBonus)}</span>}
              {l.cantrips.length > 0 && <div><span className="sh-k">Cantrips</span> {chips(l.cantrips, false, l)}</div>}
              {l.spellbook && l.prepared && <div><span className="sh-k">Prepared</span> {chips(l.prepared, true, l)}</div>}
              {l.spells.length > 0 && <div><span className="sh-k">{l.spellbook ? 'Spellbook' : w.e24 && sheet.spellcasting.some(sc => sc.className === l.source) ? 'Prepared' : 'Spells'}</span> {chips(l.spells, true, l)}</div>}
              {l.always.length > 0 && <div><span className="sh-k">{!w.e24 && sheet.spellcasting.find(sc => sc.className === l.source)?.mode === 'known' ? 'Always known' : 'Always prepared'}</span> {chips(l.always, true, l)}</div>}
              {(() => {
                const rule = sheet.spellcasting.find(sc => sc.className === l.source)?.replaceRule
                return rule ? <div className="sh-spell-rule">{rule}</div> : null
              })()}
            </div>
          ))}
          {spellDef && (
            <div className="sh-spell-card">
              <div className="sh-f-pick-name">{spellDef.name}</div>
              <SpellCard spell={spellDef} />
            </div>
          )}
        </section>
      )}

      <section className="sh-block">
        <div className="sh-head">Features and traits <span className="bf-count">tap one for its rules</span></div>
        {sheet.features.map((f, i) => <FeatureRow key={`${f.id}-${i}`} f={f} />)}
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
  const rules = useRules()
  return (
    <section className="sh-block">
      <div className="sh-head">Level by level</div>
      {sheet.timeline.map((t, k) => {
        const picked = t.choices.filter(c => c.selected.length)
          .map(c => pickSummary(c, id => c.options.find(o => o.id === id)?.name ?? (rules ? nameOf(rules, id) : id)))
        const got = t.gained.filter(f => !f.listOnly).map(f => f.name)
        return (
          <div key={t.level} className="tl-row">
            <span className="tl-n">{t.level}</span>
            <span className="tl-body">
              <b>{t.className} {t.classLevel}</b> <span className="bf-count">+{t.hpGained} HP</span>
              {got.length > 0 && <span> · {got.join(' · ')}</span>}
              {picked.length > 0 && <span className="tl-picked"> · {picked.join(' · ')}</span>}
            </span>
            <LevelSlots slots={t.slots} pact={t.pact} before={sheet.timeline[k - 1] ?? null} />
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
