// path: src/components/wiki/PlayerNotesPanel.tsx
// On a player-character page: what that player wrote about their character in
// the portal (backstory, goals, journal). Read-only here — the player owns it
// and edits it in the portal; DM Forge keeps the copy from the last sync.
//
// Rendered with the same renderer as the player site. The server already strips
// the notes down to plain formatting (no links, no images), so nothing in them
// can reach outside this panel.
import { useEffect, useState } from 'react'
import { PenLine } from 'lucide-react'
import PlayerContent from '../../../shared/PlayerContent'
import type { PlayerNotesRow } from '../../types'

function hasText(json: string): boolean {
  try {
    const walk = (n: any): boolean =>
      (typeof n?.text === 'string' && n.text.trim() !== '') || (Array.isArray(n?.content) && n.content.some(walk))
    return walk(JSON.parse(json))
  } catch {
    return false
  }
}

export default function PlayerNotesPanel({ articleId }: { articleId: number }) {
  const [notes, setNotes] = useState<PlayerNotesRow | null>(null)

  useEffect(() => {
    let cancelled = false
    window.api.getPlayerNotesForArticle(articleId).then(n => { if (!cancelled) setNotes(n) })
    return () => { cancelled = true }
  }, [articleId])

  if (!notes || !hasText(notes.content)) return null
  const who = notes.display_name || notes.username
  const when = notes.updated_at ? new Date(notes.updated_at) : null

  return (
    <div style={{ padding: '0 24px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 14px' }}>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border-light), transparent)' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0 }}>
          <PenLine size={11} /> Written by {who}
        </div>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, var(--border-light), transparent)' }} />
      </div>
      <div className="player-preview-prose" style={{
        padding: '12px 16px', borderLeft: '2px solid var(--gold-dim)', background: 'var(--bg-surface)',
        borderRadius: 'var(--radius-sm)', fontSize: 13, color: 'var(--text-secondary)',
      }}>
        <PlayerContent json={notes.content} onWikiLink={() => {}} />
      </div>
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 6 }}>
        {when && !isNaN(when.getTime()) ? `Last changed ${when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. ` : ''}
        From the portal; {who} edits it there. Players → Portal → Sync to fetch the latest.
      </div>
    </div>
  )
}
