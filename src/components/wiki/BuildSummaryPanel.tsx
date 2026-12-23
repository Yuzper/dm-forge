// path: src/components/wiki/BuildSummaryPanel.tsx
// On a player-character page: the character as the player built it in the
// portal, checked by the rules engine. You don't edit it, and there is nothing
// to approve: the builder only offers legal options, and every save of a
// finished build is written onto this page's stat block when DM Forge next
// syncs (electron/main/pcSheets.ts). Here you see where it stands, leave comments the player sees
// at once, and allow extra wizard spellbook places.
import { useEffect, useMemo, useState } from 'react'
import { Swords, AlertTriangle, ChevronRight, Check, X, Send, Loader2, Minus, Plus, BookOpen } from 'lucide-react'
import { resolve, choiceDone } from '../../../shared/rules/engine'
import type { Build } from '../../../shared/rules/types'
import { useRules } from '../rules/useRules'
import { PC_SHEET_SYNCED } from '../../utils/portalSync'
import type { PlayerBuildRow, BuildComment, SyncedPcSheet } from '../../types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'
const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const parse = <T,>(json: string | null | undefined, fallback: T): T => { try { return json ? JSON.parse(json) : fallback } catch { return fallback } }

export default function BuildSummaryPanel({ articleId }: { articleId: number }) {
  const [row, setRow] = useState<PlayerBuildRow | null>(null)
  const [open, setOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)
  const [commentError, setCommentError] = useState('')

  useEffect(() => {
    let cancelled = false
    window.api.getPlayerBuildForArticle(articleId).then(r => { if (!cancelled) setRow(r) })
    return () => { cancelled = true }
  }, [articleId, reload])
  // A sync just wrote a newer build onto this page: show that one.
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<SyncedPcSheet>).detail.articleId === articleId) setReload(r => r + 1) }
    window.addEventListener(PC_SHEET_SYNCED, on)
    return () => window.removeEventListener(PC_SHEET_SYNCED, on)
  }, [articleId])
  const { rules, info } = useRules(row?.campaign_id)

  const build = useMemo(() => parse<Build | null>(row?.build, null), [row?.build])
  const spellbookExtra = row?.spellbook_extra ?? 0
  const sheet = useMemo(() => (build && rules ? resolve(build, rules, { partyLevel: info?.partyLevel, spellbookExtra }) : null), [build, rules, info?.partyLevel, spellbookExtra])
  const comments = parse<BuildComment[]>(row?.comments, [])

  if (!row || !sheet) return null
  const who = row.display_name || row.username
  // A spell swap at a level is optional, so it doesn't count as open.
  const openCount = sheet.choices.filter(c => !choiceDone(c)).length
  const classes = sheet.classLevels.map(c => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass.name})` : ''}`).join(' / ')

  // A wizard's spellbook: 6 + 2 per level, plus the places you allow for spells
  // copied from scrolls or other books found in play.
  const book = sheet.spellcasting.find(sc => sc.mode === 'spellbook')
  const setExtra = async (n: number) => {
    const v = await window.api.setSpellbookExtra(row.player_id, Math.max(0, n))
    setRow(r => (r ? { ...r, spellbook_extra: v } : r))
  }
  const send = async () => {
    if (!comment.trim()) return
    setSending(true); setCommentError('')
    const r = await window.api.addBuildComment(row.campaign_id, row.player_id, comment.trim())
    setSending(false)
    if (r.success) { setComment(''); setReload(x => x + 1) } else setCommentError(r.error ?? 'Could not send the comment.')
  }
  const remove = async (id: number) => {
    const r = await window.api.deleteBuildComment(row.campaign_id, row.player_id, id)
    if (r.success) setReload(x => x + 1); else setCommentError(r.error ?? 'Could not remove the comment.')
  }

  const col = (title: string, entries: { name: string; uses?: string }[]) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: 4 }}>{title}</div>
      {entries.length === 0 ? <div style={{ color: MUTED }}>—</div> : entries.map((e, i) => (
        <div key={i} style={{ padding: '1px 0' }}>{e.name}{e.uses ? <span style={{ color: MUTED }}> · {e.uses}</span> : null}</div>
      ))}
    </div>
  )
  const label: React.CSSProperties = { fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED, margin: '12px 0 4px' }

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
        <div style={{ fontSize: 11.5, color: DANGER, margin: '6px 0' }}>
          <AlertTriangle size={11} style={{ verticalAlign: -1 }} /> Breaks the rules:
          <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{sheet.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
      {sheet.problems.length === 0 && !sheet.complete && (
        <div style={{ fontSize: 11.5, color: 'var(--gold)', margin: '6px 0' }}>Not finished: {openCount > 0 ? `${openCount} choice${openCount === 1 ? '' : 's'} still open` : 'spells or details still to pick'}.</div>
      )}
      {build?.requests && (
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', margin: '6px 0', fontStyle: 'italic' }}>Asks you: “{build.requests}”</div>
      )}

      {book && (() => {
        // From the resolved sheet: builds now pick spells level by level.
        const inBook = sheet.spells.find(l => l.spellbook && l.source === book.className)?.spells.length ?? 0
        const fromLevels = (book.spellsAllowed ?? 0) - spellbookExtra
        return <>
          <div style={label}><BookOpen size={10} style={{ verticalAlign: -1 }} /> {book.className} spellbook</div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
            <span>{inBook} of {book.spellsAllowed} places used: {fromLevels} from levels +</span>
            <button className="btn btn-sm btn-ghost" style={{ padding: '0 4px' }} disabled={spellbookExtra === 0}
              title="One fewer copied spell" onClick={() => setExtra(spellbookExtra - 1)}><Minus size={11} /></button>
            <span style={{ minWidth: 14, textAlign: 'center', color: 'var(--text-primary)', fontWeight: 600 }}>{spellbookExtra}</span>
            <button className="btn btn-sm btn-ghost" style={{ padding: '0 4px' }}
              title="Allow one more copied spell" onClick={() => setExtra(spellbookExtra + 1)}><Plus size={11} /></button>
            <span>copied from scrolls or other books</span>
          </div>
          <div style={{ fontSize: 10.5, color: MUTED, marginTop: 2 }}>
            Allow a place for each spell {who} copies into their book in play. They see it after your next push to the portal.
          </div>
        </>
      })()}

      {/* The stat block above: written from every save, no approval step. */}
      <div style={{ fontSize: 11.5, color: MUTED, margin: '6px 0' }}>
        {row.synced_version === row.version
          ? <><Check size={11} style={{ verticalAlign: -1, color: 'var(--gold)' }} /> The stat block above has this build (version {row.version}). AC and anything the build doesn’t cover stay as you set them.</>
          : !sheet.complete
            ? <>Not on the stat block yet: it’s written there once {who} finishes the build. Until then the stat block keeps what it has.</>
            : <>Not on the stat block yet; the next sync writes it there.</>}
      </div>

      {/* Comments: the DM only comments; the player changes the build. */}
      <div style={label}>Comments for {who}</div>
      {comments.map(c => (
        <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: 'var(--text-secondary)', padding: '3px 0' }}>
          <span style={{ flex: 1 }}>{c.text} <span style={{ color: MUTED, fontSize: 10.5 }}>· version {c.build_version}</span></span>
          <button className="btn btn-sm btn-ghost" style={{ padding: '0 4px' }} title="Remove (the player stops seeing it)" onClick={() => remove(c.id)}><X size={11} /></button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
        <input className="input" value={comment} placeholder={`Comment for ${who} (they see it on their Character page)`}
          onChange={e => setComment(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') send() }}
          style={{ height: 28, fontSize: 12, flex: 1 }} />
        <button className="btn btn-sm" onClick={send} disabled={sending || !comment.trim()}>
          {sending ? <Loader2 size={12} className="spin" /> : <Send size={12} />} Send
        </button>
      </div>
      {commentError && <div style={{ fontSize: 11, color: DANGER, marginTop: 4 }}>{commentError}</div>}

      <button onClick={() => setOpen(o => !o)} style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', padding: 0, margin: '12px 0 6px', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 12 }}>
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

      <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8 }}>
        From the portal, version {row.version}. {who} edits it there; DM Forge fetches each save about once a minute while it’s open (or press Sync in Campaign settings, under Players).
      </div>
    </div>
  )
}
