// path: src/components/SpellCard.tsx
// Shared spell preview card — the standard way a spell is shown on hover.
// Scrollable body + highlighted dice-damage and area/range patterns.
import { splitSpellText } from '../../shared/spellText'
import { useIs2024 } from '../hooks/useSpells'

export type Spell = {
  name: string
  level: number
  school: string
  casting_time?: string
  range?: string
  components?: string
  duration?: string
  desc: string
  higher_levels?: string
}

const CARD_W = 320

// Dice, saving throws and areas in colour (the pattern lives in
// shared/spellText.ts; the player portal's spell cards use it too).
const RUN_COLOR = { dice: 'var(--gold)', save: '#e0795b', area: 'var(--info)' } as const

export function highlightSpellText(text: string) {
  return splitSpellText(text).map((run, i) => run.kind
    ? <strong key={i} style={{ color: RUN_COLOR[run.kind], fontWeight: 700 }}>{run.text}</strong>
    : run.text)
}

function levelLabel(level: number, e24: boolean): string {
  if (level === 0) return 'Cantrip'
  if (e24) return `Level ${level}`
  const ord = level === 1 ? '1st' : level === 2 ? '2nd' : level === 3 ? '3rd' : `${level}th`
  return `${ord}-level`
}

export function SpellCard({ spell, x, y, onMouseEnter, onMouseLeave }: {
  spell: Spell
  x: number
  y: number
  onMouseEnter?: () => void
  onMouseLeave?: () => void
}) {
  const e24 = useIs2024()
  const estHeight = 300
  const left = Math.min(x, window.innerWidth - CARD_W - 16)
  const top = y - estHeight - 12 < 0 ? y + 16 : y - estHeight - 12

  const hasMeta = spell.casting_time || spell.range || spell.duration || spell.components

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        position: 'fixed', left, top,
        width: CARD_W, zIndex: 2000, pointerEvents: 'auto',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-gold)',
        borderRadius: 'var(--radius-md)',
        boxShadow: 'var(--shadow-lg)',
        overflow: 'hidden',
      }}
    >
      <div style={{ padding: '10px 14px', background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-gold)' }}>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 15, color: 'var(--gold)', letterSpacing: '0.04em', marginBottom: 2 }}>
          {spell.name}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {levelLabel(spell.level, e24)} {spell.school}
        </div>
      </div>
      {hasMeta && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid var(--border)' }}>
          {([['Casting Time', spell.casting_time], ['Range', spell.range], ['Duration', spell.duration], ['Components', spell.components]] as const).map(([label, val]) => val ? (
            <div key={label} style={{ padding: '6px 12px', borderBottom: '1px solid var(--border-light)', borderRight: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 2 }}>{label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {label === 'Components' && val.length > 60
                  ? val.replace(/\s*\(.*\)/, '') + (val.includes('(') ? ' (…)' : '')
                  : val}
              </div>
            </div>
          ) : null)}
        </div>
      )}
      <div style={{ padding: '10px 14px', maxHeight: 160, overflowY: 'auto' }}>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
          {highlightSpellText(spell.desc)}
        </div>
        {spell.higher_levels && (
          <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic', lineHeight: 1.4 }}>
            <strong>{!e24 ? 'At Higher Levels.' : spell.level === 0 ? 'Cantrip Upgrade.' : 'Using a Higher-Level Spell Slot.'} </strong>{highlightSpellText(spell.higher_levels)}
          </div>
        )}
      </div>
    </div>
  )
}
