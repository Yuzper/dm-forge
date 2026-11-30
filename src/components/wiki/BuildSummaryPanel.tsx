// path: src/components/wiki/BuildSummaryPanel.tsx
// On a player-character page: the character as the player built it in the
// portal, checked by the rules engine. Read-only — you comment, the player
// edits (docs/player-portal-plan.md §8). Updated by Players → Portal → Sync.
import { useEffect, useMemo, useState } from 'react'
import { Swords, AlertTriangle, ChevronRight } from 'lucide-react'
import { resolve } from '../../../shared/rules/engine'
import type { Build } from '../../../shared/rules/types'
import { useRules } from '../rules/useRules'
import type { PlayerBuildRow } from '../../types'

const MUTED = 'var(--text-muted)'
const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))

export default function BuildSummaryPanel({ articleId }: { articleId: number }) {
  const [row, setRow] = useState<PlayerBuildRow | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let cancelled = false
    window.api.getPlayerBuildForArticle(articleId).then(r => { if (!cancelled) setRow(r) })
    return () => { cancelled = true }
  }, [articleId])
  const { rules, info } = useRules(row?.campaign_id)

  const sheet = useMemo(() => {
    if (!row || !rules) return null
    try { return resolve(JSON.parse(row.build) as Build, rules, { partyLevel: info?.partyLevel }) } catch { return null }
  }, [row, rules, info?.partyLevel])

  if (!row || !sheet) return null
  const who = row.display_name || row.username
  const open_ = sheet.choices.filter(c => (c.kind === 'asi' ? c.selected.length === 0 : c.selected.length < c.pick)).length
  const classes = sheet.classLevels.map(c => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass.name})` : ''}`).join(' / ')
  const col = (title: string, entries: { name: string; uses?: string }[]) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: 4 }}>{title}</div>
      {entries.length === 0 ? <div style={{ color: MUTED }}>—</div> : entries.map((e, i) => (
        <div key={i} style={{ padding: '1px 0' }}>{e.name}{e.uses ? <span style={{ color: MUTED }}> · {e.uses}</span> : null}</div>
      ))}
    </div>
  )

  return (
    <div style={{ padding: '0 24px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 12px' }}>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border-light), transparent)' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: MUTED, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          <Swords size={11} /> {who}'s build
        </div>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, var(--border-light), transparent)' }} />
      </div>

      <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>
        Level {sheet.level} {classes}
        <span style={{ color: MUTED }}> · {sheet.species?.name ?? 'no species'} · {sheet.background?.name ?? 'no background'}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12, color: 'var(--text-secondary)', margin: '6px 0' }}>
        {Object.entries(sheet.abilities).map(([a, v]) => (
          <span key={a}><span style={{ color: MUTED, textTransform: 'uppercase', fontSize: 10 }}>{a}</span> {v.score} ({sign(v.mod)})</span>
        ))}
        <span><span style={{ color: MUTED, fontSize: 10 }}>HP MAX</span> {sheet.hpMax}</span>
        <span><span style={{ color: MUTED, fontSize: 10 }}>PROF</span> {sign(sheet.profBonus)}</span>
      </div>

      {sheet.problems.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--danger, #c0432f)', margin: '6px 0' }}>
          <AlertTriangle size={11} style={{ verticalAlign: -1 }} /> Breaks the rules:
          <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{sheet.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
      {sheet.problems.length === 0 && (open_ > 0 || !sheet.complete) && (
        <div style={{ fontSize: 11.5, color: 'var(--gold)', margin: '6px 0' }}>Not finished: {open_ > 0 ? `${open_} choice${open_ === 1 ? '' : 's'} still open` : 'spells or details still to pick'}.</div>
      )}
      {(JSON.parse(row.build) as Build).requests && (
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', margin: '6px 0', fontStyle: 'italic' }}>
          Asks you: “{(JSON.parse(row.build) as Build).requests}”
        </div>
      )}

      <button onClick={() => setOpen(o => !o)} style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', padding: 0, margin: '6px 0', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 12 }}>
        <ChevronRight size={12} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 120ms ease' }} /> Actions and features
      </button>
      {open && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, padding: '8px 0' }}>
            {col(`Action${sheet.cheat.attacks > 1 ? ` (${sheet.cheat.attacks} attacks)` : ''}`, sheet.cheat.action.filter(e => e.source !== 'Rules' || e.name === 'Attack' || e.name === 'Cast a Spell'))}
            {col('Bonus action', [...sheet.cheat.bonus.filter(e => e.source !== 'Rules'), ...sheet.cheat.bonusSpells.map(s => ({ name: s.name, uses: 'spell' }))])}
            {col('Reaction', [...sheet.cheat.reaction.filter(e => e.source !== 'Rules'), ...sheet.cheat.reactionSpells.map(s => ({ name: s.name, uses: 'spell' }))])}
            {col('Other', sheet.cheat.other)}
          </div>
          <div style={{ color: MUTED, fontSize: 11, marginTop: 4 }}>
            Features: {sheet.features.map(f => f.chosen?.length ? `${f.name} (${f.chosen.join(', ')})` : f.name).join(' · ')}
          </div>
        </div>
      )}
      <div style={{ fontSize: 10.5, color: MUTED, marginTop: 6 }}>
        From the portal, version {row.version}. {who} edits it there; Players → Portal → Sync fetches the latest.
      </div>
    </div>
  )
}
