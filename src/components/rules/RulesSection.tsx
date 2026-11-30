// path: src/components/rules/RulesSection.tsx
// The Rules part of the Portal tab: the party level that unlocks level-ups in
// the portal's builder, and the DM's private rule packs with anything wrong
// in them. Packs are JSON files in userData/rule-packs; this checks them with
// the same engine the players' builder uses.
import { useEffect, useState } from 'react'
import { BookOpen, FolderOpen, RefreshCw, AlertTriangle, Check } from 'lucide-react'
import { useRules } from './useRules'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'

export default function RulesSection({ campaignId }: { campaignId: number }) {
  const [refresh, setRefresh] = useState(0)
  const { rules, info, loading } = useRules(campaignId, refresh)
  const [level, setLevel] = useState('')

  useEffect(() => { if (info) setLevel(info.partyLevelSet && info.partyLevel ? String(info.partyLevel) : '') }, [info])

  const saveLevel = async () => {
    const n = level.trim() ? Number(level) : null
    await window.api.setPartyLevel(campaignId, n && n >= 1 && n <= 20 ? n : null)
    setRefresh(r => r + 1)
  }

  if (!info) return null
  if (!info.ruleset) {
    return (
      <div style={{ fontSize: 11, color: MUTED, marginBottom: 12 }}>
        <BookOpen size={12} style={{ verticalAlign: -2 }} /> The character builder needs a D&D 5e (2014) campaign; this campaign's system has no rules data yet.
      </div>
    )
  }

  const parseErrors = info.files.filter(f => f.error)
  const problems = [...parseErrors.map(f => `${f.file}: ${f.error}`), ...(rules?.packProblems ?? [])]

  return (
    <div style={{ marginBottom: 14, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: MUTED }}>
        <BookOpen size={12} style={{ flexShrink: 0 }} />
        <span>Party level</span>
        <input className="input" value={level} inputMode="numeric" placeholder={info.partyLevel ? String(info.partyLevel) : '—'}
          onChange={e => setLevel(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
          onBlur={saveLevel} onKeyDown={e => { if (e.key === 'Enter') saveLevel() }}
          title="Players can build their characters up to this level. Empty = the highest level on your player-character stat blocks."
          style={{ height: 26, width: 44, fontSize: 12, textAlign: 'center' }} />
        <span>{info.partyLevelSet ? 'set by you' : info.partyLevel ? `from the character sheets (type to set it)` : 'not set'}</span>
        <span style={{ marginLeft: 'auto' }} />
        <button className="btn btn-sm btn-ghost" onClick={() => window.api.openRulePacksFolder()} title={info.dir}>
          <FolderOpen size={12} /> Rule packs
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => setRefresh(r => r + 1)} title="Check the packs again" style={{ padding: '2px 6px' }}>
          <RefreshCw size={11} className={loading ? 'spin' : undefined} />
        </button>
      </div>

      <div style={{ fontSize: 11, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>
        {info.files.length === 0
          ? 'No rule packs yet. Non-SRD subclasses, species, feats and backgrounds go in a pack (JSON) in that folder.'
          : <>Packs: {info.files.filter(f => !f.error).map(f => <strong key={f.file} style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{f.name || f.id} </strong>)}
              {problems.length === 0
                ? <span style={{ color: 'var(--gold)' }}><Check size={11} style={{ verticalAlign: -1 }} /> no problems</span>
                : null}
            </>}
      </div>
      {problems.length > 0 && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 11, color: DANGER, maxHeight: 120, overflowY: 'auto' }}>
          {problems.slice(0, 30).map((p, i) => <li key={i}><AlertTriangle size={10} style={{ verticalAlign: -1 }} /> {p}</li>)}
          {problems.length > 30 && <li>…and {problems.length - 30} more</li>}
        </ul>
      )}
    </div>
  )
}
