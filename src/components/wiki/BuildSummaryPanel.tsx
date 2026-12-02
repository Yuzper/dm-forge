// path: src/components/wiki/BuildSummaryPanel.tsx
// On a player-character page: the character as the player built it in the
// portal, checked by the rules engine. You don't edit it (comment only,
// docs/player-portal-plan.md §8): you see what changed since you last looked,
// leave comments the player sees at once, and can copy the build into this
// page's stat block. Updated by Players → Portal → Sync.
import { useEffect, useMemo, useState } from 'react'
import { Swords, AlertTriangle, ChevronRight, Check, X, Send, Loader2, ClipboardCopy, Minus, Plus, BookOpen } from 'lucide-react'
import { resolve, diffSheets, type Sheet, type CheatEntry } from '../../../shared/rules/engine'
import { ABILITIES, type Build } from '../../../shared/rules/types'
import { useRules } from '../rules/useRules'
import type { PlayerBuildRow, BuildComment, StatBlock } from '../../types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'
const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
const parse = <T,>(json: string | null | undefined, fallback: T): T => { try { return json ? JSON.parse(json) : fallback } catch { return fallback } }

// The build as stat block values. AC, HP dice and anything the build doesn't
// know about are left as they are.
export function statBlockFromSheet(sheet: Sheet): Partial<StatBlock> {
  const entry = (e: CheatEntry) => ({ name: e.name, desc: e.summary + (e.uses ? ` (${e.uses})` : '') })
  const mine = (list: CheatEntry[]) => list.filter(e => e.source !== 'Rules').map(entry)
  const names = (pick: (l: Sheet['spells'][number]) => { name: string }[]) =>
    [...new Set(sheet.spells.flatMap(l => pick(l).map(s => s.name)))]
  const cap = (a: string) => a[0].toUpperCase() + a.slice(1)
  // One class: a dice formula whose average is the build's max HP (rolled HP
  // goes into the bonus), so the sheet doesn't show "50 (5d10+24)". Several
  // classes can't be written as one formula, so the old one is left alone.
  const single = /^(\d+)d(\d+)$/.exec(sheet.hitDice)
  const hpDice = single
    ? (() => { const count = Number(single[1]), die = Number(single[2]); return { count, die, bonus: sheet.hpMax - Math.floor(count * (die + 1) / 2) } })()
    : undefined
  return {
    ...(hpDice ? { hpDice } : {}),
    level: sheet.level,
    classLevels: sheet.classLevels.map(c => ({ cls: c.name, level: c.level })),
    classes: sheet.classLevels.map(c => `${c.name}${c.subclass ? ` (${c.subclass.name})` : ''} ${c.level}`).join(' / '),
    str: sheet.abilities.str.score, dex: sheet.abilities.dex.score, con: sheet.abilities.con.score,
    int: sheet.abilities.int.score, wis: sheet.abilities.wis.score, cha: sheet.abilities.cha.score,
    hp: sheet.hpMax,
    ...(sheet.speed != null ? { speed: `${sheet.speed} ft.` } : {}),
    savingThrows: ABILITIES.filter(a => sheet.savingThrows[a].proficient).map(a => `${cap(a)} ${sign(sheet.savingThrows[a].bonus)}`).join(', '),
    skills: sheet.skills.filter(s => s.proficiency === 'proficient' || s.proficiency === 'expertise').map(s => `${s.name} ${sign(s.bonus)}`).join(', '),
    languages: sheet.proficiencies.languages.join(', '),
    traits: mine(sheet.cheat.other),
    actions: mine(sheet.cheat.action),
    bonusActions: mine(sheet.cheat.bonus),
    reactions: mine(sheet.cheat.reaction),
    cantrips: names(l => l.cantrips),
    // A wizard's prepared spells once marked, otherwise the whole spellbook.
    preparedSpells: names(l => [...(l.prepared ?? l.spells), ...l.always]),
  }
}

export default function BuildSummaryPanel({ articleId, onApplyToSheet }: {
  articleId: number
  onApplyToSheet?: (patch: Partial<StatBlock>) => void
}) {
  const [row, setRow] = useState<PlayerBuildRow | null>(null)
  const [open, setOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)
  const [commentError, setCommentError] = useState('')
  const [confirmApply, setConfirmApply] = useState(false)
  const [applied, setApplied] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api.getPlayerBuildForArticle(articleId).then(r => { if (!cancelled) setRow(r) })
    return () => { cancelled = true }
  }, [articleId, reload])
  const { rules, info } = useRules(row?.campaign_id)

  const build = useMemo(() => parse<Build | null>(row?.build, null), [row?.build])
  const spellbookExtra = row?.spellbook_extra ?? 0
  const sheet = useMemo(() => (build && rules ? resolve(build, rules, { partyLevel: info?.partyLevel, spellbookExtra }) : null), [build, rules, info?.partyLevel, spellbookExtra])
  const reviewed = useMemo(() => {
    const b = parse<Build | null>(row?.reviewed_build, null)
    return b && rules ? resolve(b, rules, { partyLevel: info?.partyLevel, spellbookExtra }) : null
  }, [row?.reviewed_build, rules, info?.partyLevel, spellbookExtra])
  const changes = useMemo(() => (sheet && row?.reviewed_version != null && row.reviewed_version !== row.version && reviewed ? diffSheets(reviewed, sheet) : []), [sheet, reviewed, row])
  const comments = parse<BuildComment[]>(row?.comments, [])

  if (!row || !sheet) return null
  const who = row.display_name || row.username
  const openCount = sheet.choices.filter(c => (c.kind === 'asi' ? c.selected.length === 0 : c.selected.length < c.pick)).length
  const classes = sheet.classLevels.map(c => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass.name})` : ''}`).join(' / ')

  const markReviewed = async () => { await window.api.markBuildReviewed(row.player_id); setReload(r => r + 1) }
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
        const inBook = build?.spells?.[book.classId]?.spells.length ?? 0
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

      {/* Review */}
      <div style={label}>Review</div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
        {row.reviewed_version == null
          ? <span>Not reviewed yet (version {row.version}).</span>
          : row.reviewed_version === row.version
            ? <span style={{ color: MUTED }}><Check size={11} style={{ verticalAlign: -1 }} /> Reviewed at version {row.version}; no changes since.</span>
            : <>
                <div>Changes since you reviewed version {row.reviewed_version} (now {row.version}):</div>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{changes.map((c, i) => <li key={i}>{c.text}</li>)}{changes.length === 0 && <li style={{ color: MUTED }}>Nothing that changes the sheet.</li>}</ul>
              </>}
        {row.reviewed_version !== row.version && (
          <button className="btn btn-sm btn-ghost" onClick={markReviewed} style={{ marginTop: 6 }}><Check size={12} /> Mark reviewed</button>
        )}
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

      {onApplyToSheet && (
        <div style={{ marginTop: 10 }}>
          {confirmApply ? (
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              This replaces the stat block's level, classes, ability scores, max HP, speed, saves, skills, languages,
              actions, bonus actions, reactions, traits and spells with the build's. AC and anything else stay.
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button className="btn btn-sm" onClick={() => { onApplyToSheet(statBlockFromSheet(sheet)); setConfirmApply(false); setApplied(true) }}>Replace</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setConfirmApply(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button className="btn btn-sm btn-ghost" onClick={() => { setConfirmApply(true); setApplied(false) }} disabled={sheet.problems.length > 0}
              title={sheet.problems.length ? 'Fix the rule problems first' : 'Copy the build into this page’s stat block'}>
              <ClipboardCopy size={12} /> Update PC sheet from build
            </button>
          )}
          {applied && <span style={{ fontSize: 11, color: 'var(--gold)', marginLeft: 8 }}>Stat block updated; it saves like any other edit.</span>}
        </div>
      )}

      <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8 }}>
        From the portal, version {row.version}. {who} edits it there; Players → Portal → Sync fetches the latest.
      </div>
    </div>
  )
}
