// path: src/components/ItemHoldersControl.tsx
// "Given to" control on item pages: which players hold this item. Sits next to
// AudienceControl in the article header. Holding an item is separate from being
// allowed to see its page, but it implies it: the owner always gets the page and
// its item block (DM-only text stays hidden as usual). Quantity, attunement and
// the note to the player are edited on the Players tab of Campaign settings.
import { useEffect, useRef, useState } from 'react'
import { Gift, Check, UserCog } from 'lucide-react'
import { useStore } from '../store/store'
import { useOpenPlayersPage } from './PlayersPage'
import DropdownPortal from './DropdownPortal'

export default function ItemHoldersControl({ articleId }: { articleId: number }) {
  const players = useStore(s => s.players)
  const currentCampaign = useStore(s => s.currentCampaign)
  const openPlayersPage = useOpenPlayersPage()
  const [holders, setHolders] = useState<number[]>([])
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!currentCampaign) return
    let cancelled = false
    window.api.getInventory(currentCampaign.id).then(rows => {
      if (!cancelled) setHolders(rows.filter(r => r.article_id === articleId).map(r => r.player_id))
    })
    return () => { cancelled = true }
  }, [articleId, currentCampaign?.id, open])

  const toggle = async (playerId: number) => {
    if (!currentCampaign) return
    const next = holders.includes(playerId) ? holders.filter(id => id !== playerId) : [...holders, playerId]
    const rows = await window.api.setItemHolders(currentCampaign.id, articleId, next)
    setHolders(rows.map(r => r.player_id))
  }

  const nameFor = (id: number) => {
    const p = players.find(pl => pl.id === id)
    return p ? (p.display_name || p.username) : 'Unknown'
  }
  const label = holders.length === 0 ? 'Not given'
    : holders.length === 1 ? nameFor(holders[0])
    : `${holders.length} players`
  const given = holders.length > 0

  const rowStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
    padding: '7px 11px', background: 'transparent', border: 'none',
    color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', textAlign: 'left',
  }

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => setOpen(o => !o)}
        title="Give this item to players. It shows in their portal inventory, with its page."
        style={{
          display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 99,
          fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 120ms ease',
          background: given ? 'rgba(200,168,75,0.12)' : 'transparent',
          border: `1px solid ${given ? 'var(--gold-dim)' : 'var(--border-light)'}`,
          color: given ? 'var(--gold)' : 'var(--text-muted)',
        }}
        className="hover-gold-border"
      >
        <Gift size={11} /> {label}
      </button>

      {open && (
        <DropdownPortal anchor={btnRef.current} align="right" minWidth={220} onClose={() => setOpen(false)}>
          <div style={{ padding: '7px 11px 5px', fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            Given to
          </div>
          {players.length === 0 ? (
            <div style={{ padding: '7px 11px', fontSize: 11, color: 'var(--text-muted)' }}>No players yet.</div>
          ) : players.map(p => {
            const on = holders.includes(p.id)
            return (
              <button key={p.id} onClick={() => toggle(p.id)} style={rowStyle} className="hover-bg">
                <span style={{
                  width: 14, height: 14, flexShrink: 0, borderRadius: 3,
                  border: `1px solid ${on ? 'var(--gold)' : 'var(--border-light)'}`,
                  background: on ? 'var(--gold)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {on && <Check size={10} color="var(--bg-base)" />}
                </span>
                <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {p.display_name || p.username}
                </span>
              </button>
            )
          })}
          <div style={{ padding: '4px 11px 6px', fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45, maxWidth: 240 }}>
            Holders also see this page and its item stats. They get it on your next push.
          </div>
          <div style={{ height: 1, background: 'var(--border)', margin: '3px 0' }} />
          <button
            onClick={() => { setOpen(false); openPlayersPage('given-items') }}
            style={{ ...rowStyle, color: 'var(--text-muted)' }}
            className="hover-bg"
          >
            <UserCog size={13} /> <span>Quantity, attunement, notes…</span>
          </button>
        </DropdownPortal>
      )}
    </>
  )
}
