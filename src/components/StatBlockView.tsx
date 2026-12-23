// path: src/components/StatBlockView.tsx
import type { StatBlock } from '../types'
import { abilityMod } from '../types'
import { useIs2024, useSpells } from '../hooks/useSpells'
import type { SpellList } from '../data/spells'
import { useState, useRef } from 'react'
import { SpellCard } from './SpellCard'

interface Props {
  statblock: StatBlock
  name: string
  articleType: string
}

const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
const ABILITY_LABELS: Record<string, string> = {
  str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA',
}

function levelLabel(level: number, e24: boolean): string {
  if (level === 0) return 'Cantrips'
  if (e24) return `Level ${level}`
  if (level === 1) return '1st Level'
  if (level === 2) return '2nd Level'
  if (level === 3) return '3rd Level'
  return `${level}th Level`
}

function SpellPill({ name, spells }: { name: string; spells: SpellList }) {
  const [hover, setHover] = useState(false)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const spell = spells.find(name)
  // Delayed close lets the cursor reach the card to scroll its content.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelClose = () => { if (closeTimer.current) clearTimeout(closeTimer.current) }
  const scheduleClose = () => { cancelClose(); closeTimer.current = setTimeout(() => setHover(false), 150) }

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <span
        className="spell-link"
        onMouseEnter={e => { cancelClose(); setPos({ x: e.clientX, y: e.clientY }); setHover(true) }}
        onMouseLeave={scheduleClose}
        style={{ fontSize: 12, cursor: 'help' }}
      >
        @{name}
      </span>
      {hover && spell && (
        <SpellCard spell={spell} x={pos.x} y={pos.y}
          onMouseEnter={cancelClose}
          onMouseLeave={() => setHover(false)} />
      )}
    </div>
  )
}

function Rule() {
  return <div style={{ height: 2, background: 'linear-gradient(90deg, var(--gold-dim), transparent)', margin: '8px 0' }} />
}

function StatRow({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div style={{ fontSize: 13, lineHeight: 1.6, fontFamily: 'var(--font-body)' }}>
      <strong style={{ color: 'var(--text-primary)' }}>{label} </strong>
      <span style={{ color: 'var(--text-secondary)' }}>{value}</span>
    </div>
  )
}

function EntrySection({ title, entries }: { title: string; entries: { name: string; desc: string }[] }) {
  if (!entries.length) return null
  return (
    <div style={{ marginTop: 8 }}>
      <Rule />
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-display)', letterSpacing: '0.04em', marginBottom: 6 }}>
        {title}
      </div>
      {entries.map((e, i) => (
        <div key={i} style={{ marginBottom: 6, fontSize: 13, fontFamily: 'var(--font-body)', lineHeight: 1.55 }}>
          <strong style={{ color: 'var(--text-primary)', fontStyle: 'italic' }}>{e.name}. </strong>
          {/* pre-line: multi-line entries (a spellcaster's spell list) read line by line */}
          <span style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>{e.desc}</span>
        </div>
      ))}
    </div>
  )
}

export default function StatBlockView({ statblock: sb, name, articleType: _articleType }: Props) {
  // The campaign's rules version decides which spell list names resolve against.
  const spells = useSpells()
  const e24 = useIs2024()
  return (
    <div style={{
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-gold)',
      borderRadius: 'var(--radius-md)',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        background: 'var(--bg-elevated)',
        borderBottom: '2px solid var(--gold-dim)',
        padding: '12px 16px',
      }}>
        <div style={{
          fontFamily: 'var(--font-display)',
          fontSize: 20, fontWeight: 500,
          color: 'var(--gold)', letterSpacing: '0.04em',
          marginBottom: 2,
        }}>
          {name}
        </div>
      </div>

      <div style={{ padding: '12px 16px' }}>
        {/* Core stats */}
        <div style={{ display: 'flex', gap: 16, marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontFamily: 'var(--font-body)', lineHeight: 1.7 }}>
            <strong style={{ color: 'var(--text-primary)' }}>Armour Class </strong>
            <span style={{ color: 'var(--text-secondary)' }}>
              {sb.ac}{sb.acNote ? ` (${sb.acNote})` : ''}
            </span>
          </div>
          {sb.initiative && (
            <div style={{ fontSize: 13, fontFamily: 'var(--font-body)', lineHeight: 1.7 }}>
              <strong style={{ color: 'var(--text-primary)' }}>Initiative </strong>
              <span style={{ color: 'var(--text-secondary)' }}>{sb.initiative}</span>
            </div>
          )}
        </div>
        <div style={{ fontSize: 13, fontFamily: 'var(--font-body)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--text-primary)' }}>Hit Points </strong>
          <span style={{ color: 'var(--text-secondary)' }}>
            {sb.hp} ({sb.hpDice.count}d{sb.hpDice.die}{sb.hpDice.bonus !== 0 ? (sb.hpDice.bonus > 0 ? `+${sb.hpDice.bonus}` : sb.hpDice.bonus) : ''})
          </span>
        </div>
        <div style={{ fontSize: 13, fontFamily: 'var(--font-body)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--text-primary)' }}>Speed </strong>
          <span style={{ color: 'var(--text-secondary)' }}>{sb.speed}</span>
        </div>

        <Rule />

        {/* Ability scores */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4, textAlign: 'center', margin: '8px 0' }}>
          {ABILITY_KEYS.map(key => {
            const score = sb[key] as number
            return (
              <div key={key}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold)', letterSpacing: '0.06em' }}>
                  {ABILITY_LABELS[key]}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>{score}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{abilityMod(score)}</div>
              </div>
            )
          })}
        </div>

        <Rule />

        {/* Detail rows */}
        <StatRow label="Saving Throws" value={sb.savingThrows} />
        <StatRow label="Skills" value={sb.skills} />
        <StatRow label="Gear" value={sb.gear ?? ''} />
        <StatRow label="Senses" value={sb.senses} />
        <StatRow label="Languages" value={sb.languages} />
        <StatRow label="Damage Vulnerabilities" value={sb.damageVulnerabilities ?? ''} />
        <StatRow label="Damage Immunities"    value={sb.damageImmunities} />
        <StatRow label="Damage Resistances"   value={sb.damageResistances} />
        <StatRow label="Condition Immunities" value={sb.conditionImmunities} />

        {/* Action sections */}
        <EntrySection title="Traits" entries={sb.traits} />
        <EntrySection title="Actions" entries={sb.actions} />
        <EntrySection title="Bonus Actions" entries={sb.bonusActions} />
        <EntrySection title="Reactions" entries={sb.reactions} />
        <EntrySection title="Legendary Actions" entries={sb.legendaryActions} />

        {/* ── Spellcasting ── */}
        {(() => {
          const allSpells = [
            ...(sb.cantrips ?? []).map(n => ({ name: n, level: 0 })),
            ...(sb.preparedSpells ?? []).map(n => ({ name: n, level: spells.find(n)?.level ?? 1 })),
          ].sort((a, b) => a.level - b.level)
          if (allSpells.length === 0) return null
          const byLevel = new Map<number, string[]>()
          allSpells.forEach(({ name, level }) => {
            if (!byLevel.has(level)) byLevel.set(level, [])
            byLevel.get(level)!.push(name)
          })
          return (
            <div style={{ marginTop: 8 }}>
              <Rule />
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-display)', letterSpacing: '0.04em', marginBottom: 8 }}>
                Spellcasting
              </div>
              {Array.from(byLevel.entries()).map(([level, names]) => (
                <div key={level} style={{ marginBottom: 6 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>
                    {levelLabel(level, e24)}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {names.map(n => <SpellPill key={n} name={n} spells={spells} />)}
                  </div>
                </div>
              ))}
            </div>
          )
        })()}
      </div>
    </div>
  )
}