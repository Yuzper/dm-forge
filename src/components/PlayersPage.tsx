// path: src/components/PlayersPage.tsx
// The campaign's Players page (sidebar row, campaignSubView 'players'): who the
// players are, what they've been given, and where their pages are published.
// It was the Players modal on the hub until the modal outgrew a window.
//
// Cards, top to bottom: the party level the portal builder levels up to (with
// a line pointing at Game Rules; only while Rules & Combat is on), the roster
// (username + starting password + linked player-character article), Given
// items, and Portal (connection, accounts, push and sync).
//
// The whole page belongs to the Player Portal module ('players').
import { useEffect, useState } from 'react'
import { Trash2, Plus, X, Users } from 'lucide-react'
import { useStore } from '../store/store'
import { sameLocation, type Location } from '../store/location'
import SectionHeader from './SectionHeader'
import Card from './SectionCard'
import PlayerSitePreview from './PlayerSitePreview'
import PortalPanel from './PortalPanel'
import InventoryManager from './InventoryManager'
import RulesSection from './rules/RulesSection'
import type { Player, ArticleSummary, PortalPullResult } from '../types'
import { useModules } from '../modules/useModules'
import type { ModuleId } from '../modules/registry'

const MUTED = 'var(--text-muted)'

// What a push leaves out while a module is off (publish.ts applies it). Said up
// front, so nothing disappears from the players' portal without a word.
const LEFT_OUT: { id: ModuleId; line: string }[] = [
  { id: 'maps',     line: 'Maps is off for this campaign, so world maps and their pins aren’t sent to the portal.' },
  { id: 'timeline', line: 'Timeline is off, so dates and milestones on pages aren’t sent.' },
  { id: 'rules',    line: 'Rules & Combat is off, so players get no character builder, stat block, item stats or rulings.' },
]

const PLAYERS_LOCATION: Location = { type: 'campaign', subView: 'players' }

// The card a link asked to land on, read once by the page as it mounts. Not on
// the Location: it's where to scroll on arrival, not where the tab points.
export type PlayersCard = 'given-items'
let landOn: PlayersCard | null = null

/**
 * Opens the Players page for links that live on other pages (an article's
 * audience and "Given to" popovers): reuses a Players tab already open in this
 * pane, else opens one beside the current tab, so the page you came from stays.
 */
export function useOpenPlayersPage(): (card?: PlayersCard) => void {
  const tabs = useStore(s => s.tabs)
  const openTab = useStore(s => s.openTab)
  const selectTab = useStore(s => s.selectTab)
  return (card) => {
    landOn = card ?? null
    const open = tabs.find(t => sameLocation(t.location, PLAYERS_LOCATION))
    if (open) void selectTab(open.id)
    else void openTab(PLAYERS_LOCATION)
  }
}

const ROSTER_COLUMNS = '1.1fr 1fr 1fr 1.1fr auto'

function PlayerRow({ player, pcOptions, onUpdate, onDelete }: {
  player: Player
  pcOptions: ArticleSummary[]
  onUpdate: (id: number, data: Partial<Player>) => void
  onDelete: (id: number) => void
}) {
  const [displayName, setDisplayName] = useState(player.display_name)
  const [username, setUsername] = useState(player.username)
  const [password, setPassword] = useState(player.password)
  const [confirm, setConfirm] = useState(false)

  const commit = (field: keyof Player, value: string | number | null) => {
    if (player[field] !== value) onUpdate(player.id, { [field]: value } as Partial<Player>)
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: ROSTER_COLUMNS, gap: 8, alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
      <input className="input" value={displayName} placeholder="Display name"
        onChange={e => setDisplayName(e.target.value)} onBlur={() => commit('display_name', displayName)} style={{ height: 30, fontSize: 12 }} />
      <input className="input" value={username} placeholder="username"
        onChange={e => setUsername(e.target.value)} onBlur={() => commit('username', username)} style={{ height: 30, fontSize: 12 }} />
      <input className="input" value={password} placeholder="password"
        onChange={e => setPassword(e.target.value)} onBlur={() => commit('password', password)} style={{ height: 30, fontSize: 12 }} />
      <select className="input" value={player.pc_article_id ?? ''}
        onChange={e => commit('pc_article_id', e.target.value ? Number(e.target.value) : null)} style={{ height: 30, fontSize: 12 }}>
        <option value="">— No character —</option>
        {pcOptions.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
      </select>
      {confirm ? (
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="btn btn-sm" style={{ background: 'var(--danger, #c0432f)', color: '#fff' }} onClick={() => onDelete(player.id)}>Delete</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setConfirm(false)}><X size={12} /></button>
        </div>
      ) : (
        <button className="btn btn-sm btn-ghost" title="Remove player" onClick={() => setConfirm(true)}><Trash2 size={13} /></button>
      )}
    </div>
  )
}

export default function PlayersPage({ onBack }: { onBack: () => void }) {
  const players = useStore(s => s.players)
  const allArticles = useStore(s => s.allArticles)
  const loadPlayers = useStore(s => s.loadPlayers)
  const loadAllArticles = useStore(s => s.loadAllArticles)
  const createPlayer = useStore(s => s.createPlayer)
  const updatePlayer = useStore(s => s.updatePlayer)
  const deletePlayer = useStore(s => s.deletePlayer)

  const currentCampaign = useStore(s => s.currentCampaign)
  const { isOn } = useModules()
  const leftOut = LEFT_OUT.filter(l => !isOn(l.id))
  const [newName, setNewName] = useState('')
  const [newUser, setNewUser] = useState('')
  const [newPass, setNewPass] = useState('')
  const [error, setError] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)

  useEffect(() => { loadPlayers(); loadAllArticles() }, [])

  useEffect(() => {
    const card = landOn
    landOn = null
    if (!card) return
    const t = window.setTimeout(() => document.getElementById(`players-${card}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120)
    return () => window.clearTimeout(t)
  }, [])

  // The players' builds and notes are fetched every time this page opens, so
  // their character pages show what they last saved without pressing Sync.
  // Quietly skipped when no portal is set up; a failure only shows a line.
  const [autoPull, setAutoPull] = useState<{ pulling: boolean; result: PortalPullResult | null }>({ pulling: false, result: null })
  useEffect(() => {
    if (!currentCampaign) return
    const id = currentCampaign.id
    let gone = false
    window.api.getPortalConfig(id).then(async cfg => {
      if (gone || !cfg.url || !cfg.hasToken) return
      setAutoPull({ pulling: true, result: null })
      let result: PortalPullResult
      try { result = await window.api.pullFromPortal(id) } catch (err: any) { result = { success: false, error: String(err?.message ?? err) } }
      if (!gone) setAutoPull({ pulling: false, result })
    }).catch(() => { /* no config: nothing to sync */ })
    return () => { gone = true }
  }, [currentCampaign?.id])

  if (!currentCampaign) return null

  const pcOptions = allArticles.filter(a => a.article_type === 'playerCharacter')

  const add = async () => {
    const username = newUser.trim()
    if (!username) { setError('Username is required.'); return }
    if (players.some(p => p.username.toLowerCase() === username.toLowerCase())) {
      setError('That username is already taken.'); return
    }
    await createPlayer({ username, display_name: newName.trim(), password: newPass })
    setNewName(''); setNewUser(''); setNewPass(''); setError('')
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <SectionHeader
          icon={Users}
          title="Players"
          onBack={onBack}
          meta={<>{players.length} player{players.length === 1 ? '' : 's'}</>}
        />
        <div style={{ fontSize: 12, color: MUTED, marginTop: 8, maxWidth: 820, lineHeight: 1.5 }}>
          Who reads your world, and what they get. Each player logs in to the portal and sees only the pages
          you've shared with them, their own character and the items you've given them.
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        <div style={{ maxWidth: 980, margin: '0 auto' }}>

          {/* ── Party level + where the builder's rules come from ── */}
          {isOn('rules') && <RulesSection campaignId={currentCampaign.id} />}

          {/* ── Roster ── */}
          <Card title="Roster" right={<span style={{ fontSize: 11, color: MUTED }}>{players.length} player{players.length === 1 ? '' : 's'}</span>}>
            <div style={{ fontSize: 12, color: MUTED, margin: '2px 0 12px', lineHeight: 1.5 }}>
              Each player logs in to the portal with their username and password. The password here is
              the one their account starts with; they can change it there. Link a player-character
              article to auto-share it (and its stat block) with them.
            </div>

            {players.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: ROSTER_COLUMNS, gap: 8, fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED, paddingBottom: 4 }}>
                <span>Display name</span><span>Username</span><span>Password</span><span>Character</span><span />
              </div>
            )}
            {players.map(p => (
              <PlayerRow key={p.id} player={p} pcOptions={pcOptions} onUpdate={updatePlayer} onDelete={deletePlayer} />
            ))}
            {players.length === 0 && (
              <div style={{ fontSize: 12, color: MUTED, padding: '4px 0 12px' }}>No players yet — add one below.</div>
            )}

            <div style={{ marginTop: 12, marginBottom: 4 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr 1fr auto', gap: 8, alignItems: 'center' }}>
                <input className="input" value={newName} placeholder="Display name" onChange={e => setNewName(e.target.value)} style={{ height: 32 }} />
                <input className="input" value={newUser} placeholder="username" onChange={e => setNewUser(e.target.value)} style={{ height: 32 }} />
                <input className="input" value={newPass} placeholder="password" onChange={e => setNewPass(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') add() }} style={{ height: 32 }} />
                <button className="btn btn-sm" onClick={add}><Plus size={13} /> Add player</button>
              </div>
              {error && <div style={{ fontSize: 11, color: 'var(--danger, #c0432f)', marginTop: 6 }}>{error}</div>}
            </div>
          </Card>

          {/* ── Given items ── */}
          <InventoryManager players={players} />

          {/* ── Portal ── */}
          <Card title="Portal">
            {/* Plain lines, not a list: the Journal design restyles <li> as body text. */}
            {leftOut.length > 0 && (
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', margin: '0 0 10px', lineHeight: 1.5 }}>
                {leftOut.map(l => <div key={l.id}>{l.line}</div>)}
              </div>
            )}
            <PortalPanel campaignId={currentCampaign.id} players={players} onPreview={() => setPreviewOpen(true)} autoPull={autoPull} />
          </Card>

        </div>
      </div>

      {previewOpen && <PlayerSitePreview onClose={() => setPreviewOpen(false)} />}
    </div>
  )
}
