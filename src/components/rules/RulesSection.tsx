// path: src/components/rules/RulesSection.tsx
// The Party card at the top of the Players tab (Campaign settings): the party level that unlocks
// level-ups in the portal's builder, and a line pointing at the campaign's Game
// Rules, where its books, spells and Home Brew are managed.
import { useEffect, useState } from 'react'
import { BookOpen, Library, AlertTriangle } from 'lucide-react'
import { useRules } from './useRules'
import { useStore } from '../../store/store'
import Card from '../SectionCard'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'

export default function RulesSection({ campaignId }: { campaignId: number }) {
  const [refresh, setRefresh] = useState(0)
  const { rules, info } = useRules(campaignId, String(refresh))
  const [level, setLevel] = useState('')
  const setView = useStore(s => s.setView)
  const setCampaignSubView = useStore(s => s.setCampaignSubView)

  useEffect(() => { if (info) setLevel(info.partyLevelSet && info.partyLevel ? String(info.partyLevel) : '') }, [info])

  const saveLevel = async () => {
    const n = level.trim() ? Number(level) : null
    await window.api.setPartyLevel(campaignId, n && n >= 1 && n <= 20 ? n : null)
    setRefresh(r => r + 1)
  }

  // A same-height stand-in while loading, so the cards below don't jump (the
  // page may have just scrolled to one of them).
  if (!info) return <Card title="Party"><div style={{ minHeight: 44 }} /></Card>
  if (!info.ruleset) {
    return (
      <Card title="Party">
        <div style={{ fontSize: 11, color: MUTED }}>
          <BookOpen size={12} style={{ verticalAlign: -2 }} /> The character builder needs a D&D 5e campaign (2014 or 2024); this campaign's system has no rules data.
        </div>
      </Card>
    )
  }

  const problems = (info.bookError ? 1 : 0) + (rules?.packProblems.length ?? 0)
  const booksOn = (rules?.sources ?? []).filter(b => b.on && b.id !== 'SRD' && b.id !== 'CUSTOM')
  // A campaign with every book on would list a paragraph of titles; name the
  // first few and leave the rest to the tooltip and the Game Rules tab.
  const bookNames = booksOn.map(b => b.name)
  const booksText = bookNames.length <= 4 ? bookNames.join(', ') : `${bookNames.slice(0, 3).join(', ')} and ${bookNames.length - 3} more books`
  const homeBrew = info.state.customSpells.length
  const openGameRules = () => { setView('campaign'); setCampaignSubView('rules') }

  return (
    <Card title="Party">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: MUTED }}>
        <BookOpen size={12} style={{ flexShrink: 0 }} />
        <span>Party level</span>
        <input className="input" value={level} inputMode="numeric" placeholder={info.partyLevel ? String(info.partyLevel) : '—'}
          onChange={e => setLevel(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
          onBlur={saveLevel} onKeyDown={e => { if (e.key === 'Enter') saveLevel() }}
          title="Players can build their characters up to this level. Empty = the highest level on your player-character stat blocks."
          style={{ height: 26, width: 44, fontSize: 12, textAlign: 'center' }} />
        <span>
          {info.partyLevelSet ? 'set by you' : info.partyLevel ? `from the character sheets (type to set it)` : 'not set'}
          {' · '}players can level up to this in the portal's character builder
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>
        <Library size={12} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0 }} title={bookNames.length > 4 ? bookNames.join('\n') : undefined}>
          The builder uses this campaign's Game Rules: the SRD{booksText ? ` + ${booksText}` : ''}
          {homeBrew ? `, ${homeBrew} home brew spell${homeBrew === 1 ? '' : 's'}` : ''}.
          {problems > 0 && <span style={{ color: DANGER, whiteSpace: 'nowrap' }}> <AlertTriangle size={10} style={{ verticalAlign: -1 }} /> {problems} problem{problems === 1 ? '' : 's'} in Game Rules</span>}
        </span>
        <button className="btn btn-sm btn-ghost" onClick={openGameRules} style={{ flexShrink: 0 }}>Game Rules</button>
      </div>
    </Card>
  )
}
