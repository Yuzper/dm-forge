// path: src/components/rules/SubclassesCard.tsx
// Game Rules > Subclasses: every subclass of the books that are on, a class at
// a time, with a tick box to take single ones out of this campaign (the Sword
// Coast Bladesinging next to Tasha's). Home Brew ones are on their own card.
import { useMemo, useState } from 'react'
import Card from '../SectionCard'
import { useGameRules } from '../../store/gameRules'
import { sourceIds, type Rules } from '../../../shared/rules/engine'
import { usedBy } from '../../../shared/rules/homebrew'
import type { SubclassDef } from '../../../shared/rules/types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'

export default function SubclassesCard({ rules, removed, builds }: {
  rules: Rules; removed: string[]; builds: { player: string; build: string }[]
}) {
  const setSubclassRemoved = useGameRules(s => s.setSubclassRemoved)
  const [picked, setPicked] = useState<string | null>(null)

  const byClass = useMemo(() => {
    const out = new Map<string, SubclassDef[]>()
    for (const s of rules.subclasses.values()) {
      if (s.id.startsWith('custom:')) continue
      out.set(s.class, [...(out.get(s.class) ?? []), s])
    }
    const name = (id: string) => rules.classes.get(id)?.name ?? id
    return [...out].map(([id, list]) => ({ id, name: name(id), list: list.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rules])

  const out = new Set(removed)
  const total = byClass.reduce((n, c) => n + c.list.length, 0)
  const takenOut = byClass.reduce((n, c) => n + c.list.filter(s => out.has(s.id)).length, 0)
  const shown = byClass.find(c => c.id === picked) ?? byClass[0]
  if (!shown) return null

  return (
    <Card title="Subclasses" right={<span style={{ fontSize: 11, color: MUTED }}>{total - takenOut} in play · {takenOut} taken out</span>}>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 10, lineHeight: 1.5 }}>
        Untick one to take it out of this campaign; the rest of its book stays. Subclasses from books that are off aren’t listed.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {byClass.map(c => {
          const gone = c.list.filter(s => out.has(s.id)).length
          const on = c.id === shown.id
          return (
            <button key={c.id} className={on ? '' : 'hover-bg'} aria-pressed={on} onClick={() => setPicked(c.id)}
              style={{ height: 26, padding: '0 10px', fontSize: 11.5, cursor: 'pointer', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
                background: on ? 'color-mix(in srgb, var(--gold) 16%, transparent)' : 'transparent', color: on ? 'var(--gold)' : 'var(--text-secondary)' }}>
              {c.name} <span style={{ color: MUTED }}>{gone ? `${c.list.length - gone} of ${c.list.length}` : c.list.length}</span>
            </button>
          )
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '2px 16px' }}>
        {shown.list.map(s => {
          const isOut = out.has(s.id)
          const players = usedBy(builds, s.id)
          const books = sourceIds(s.source)
          return (
            <label key={s.id} title={isOut ? 'Put it back' : 'Take it out of this campaign'}
              style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '3px 0', fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={!isOut} onChange={() => setSubclassRemoved(s.id, !isOut)} style={{ alignSelf: 'center' }} />
              <span style={{ color: isOut ? MUTED : 'var(--text-primary)', textDecoration: isOut ? 'line-through' : undefined }}>{s.name}</span>
              <span style={{ fontSize: 11, color: MUTED }}>{books.length ? books.join(' / ') : 'SRD'}</span>
              {players.length > 0 && <span style={{ fontSize: 11, color: isOut ? DANGER : 'var(--gold)' }}>used by {players.join(', ')}</span>}
            </label>
          )
        })}
      </div>
    </Card>
  )
}
