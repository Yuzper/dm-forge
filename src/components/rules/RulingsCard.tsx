// path: src/components/rules/RulingsCard.tsx
// Previous rulings: the calls the DM has made at the table (how a spell works,
// what counts as cover, a house rule), kept as a bullet list on the Rulings
// page (RulingsPage) so the next ruling can match the last. Saved per campaign
// (campaigns.rulings, electron/main/ipc/rules.ts) on every change, and sent to
// every player with the next portal push (viewer/src/Rulings.tsx).
import { useEffect, useRef, useState } from 'react'
import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import Card from '../SectionCard'
import type { Ruling } from '../../types'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'
// The filter shows once the list is long enough to need it.
const FILTER_FROM = 6

const dayText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function RulingsCard({ campaignId }: { campaignId: number }) {
  const [rulings, setRulings] = useState<Ruling[] | null>(null)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [error, setError] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const scrollToEnd = useRef(false)

  useEffect(() => {
    let cancelled = false
    setRulings(null)
    window.api.getRulings(campaignId)
      .then(r => { if (!cancelled) setRulings(r) })
      .catch(() => { if (!cancelled) { setRulings([]); setError('Couldn’t read the rulings.') } })
    return () => { cancelled = true }
  }, [campaignId])

  // A new ruling lands at the end of the list: bring it into view.
  useEffect(() => {
    if (scrollToEnd.current && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    scrollToEnd.current = false
  }, [rulings])

  // Shown at once; the database follows. If the save fails, show what's stored.
  const save = (next: Ruling[]) => {
    setRulings(next)
    setError('')
    window.api.setRulings(campaignId, next).catch(() => {
      setError('Couldn’t save that change.')
      window.api.getRulings(campaignId).then(setRulings).catch(() => {})
    })
  }

  const list = rulings ?? []
  const add = () => {
    const text = draft.trim()
    if (!text) return
    scrollToEnd.current = true
    setFilter('')
    save([...list, { id: crypto.randomUUID(), text, at: new Date().toISOString() }])
    setDraft('')
  }
  const commitEdit = () => {
    if (!editing) return
    const text = editing.text.trim()
    const was = list.find(r => r.id === editing.id)
    setEditing(null)
    if (!was || text === was.text) return
    save(text ? list.map(r => (r.id === was.id ? { ...r, text } : r)) : list.filter(r => r.id !== was.id))
  }
  const remove = (id: string) => save(list.filter(r => r.id !== id))

  const q = filter.trim().toLowerCase()
  const shown = q ? list.filter(r => r.text.toLowerCase().includes(q)) : list

  return (
    <Card title="Previous rulings" right={<>
      {list.length >= FILTER_FROM && (
        <div style={{ position: 'relative', width: 180 }}>
          <Search size={11} style={{ position: 'absolute', left: 8, top: 7, color: MUTED }} />
          <input className="input" placeholder="Filter rulings…" value={filter} onChange={e => setFilter(e.target.value)}
            style={{ height: 25, fontSize: 11.5, paddingLeft: 24 }} />
        </div>
      )}
      {rulings && <span style={{ fontSize: 11, color: MUTED }}>{list.length === 1 ? '1 ruling' : `${list.length} rulings`}</span>}
    </>}>
      {rulings === null ? (
        <div style={{ fontSize: 12, color: MUTED }}>Loading…</div>
      ) : (
        <>
          {list.length === 0 && (
            <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, marginBottom: 8 }}>
              Nothing ruled yet. When you make a call at the table (how a spell works, what counts as cover, a house rule),
              note it here so the next ruling matches it.
            </div>
          )}
          {list.length > 0 && q && shown.length === 0 && (
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>No rulings match “{filter.trim()}”.</div>
          )}
          {shown.length > 0 && (
            <div ref={listRef} style={{ maxHeight: 360, overflowY: 'auto', margin: '0 -4px 8px', padding: '0 4px' }}>
              {shown.map(r => (
                <div key={r.id} className="ruling-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 9, padding: '4px 0' }}>
                  <span style={{ width: 5, height: 5, borderRadius: 99, background: 'var(--gold)', marginTop: 8, flexShrink: 0 }} />
                  {editing?.id === r.id ? (
                    <textarea className="input" autoFocus value={editing.text}
                      onChange={e => setEditing({ id: r.id, text: e.target.value })}
                      onFocus={e => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                      onBlur={commitEdit}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEdit() }
                        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(null) }
                      }}
                      rows={Math.min(6, Math.max(1, Math.ceil(editing.text.length / 90)))}
                      style={{ flex: 1, fontSize: 13, lineHeight: 1.5, padding: '3px 7px', resize: 'vertical', minHeight: 0 }} />
                  ) : (
                    <div onDoubleClick={() => setEditing({ id: r.id, text: r.text })} title="Double-click to edit"
                      style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      {r.text}
                    </div>
                  )}
                  <span title={new Date(r.at).toLocaleString()} style={{ fontSize: 11, color: MUTED, whiteSpace: 'nowrap', marginTop: 2 }}>{dayText(r.at)}</span>
                  <span className="ruling-actions" style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                    <button className="btn btn-sm btn-ghost" title="Edit" onClick={() => setEditing({ id: r.id, text: r.text })} style={{ padding: '2px 5px' }}><Pencil size={11} /></button>
                    <button className="btn btn-sm btn-ghost hover-danger" title="Delete this ruling" onClick={() => remove(r.id)} style={{ padding: '2px 5px' }}><Trash2 size={11} /></button>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input" value={draft} onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
              placeholder="Add a ruling, e.g. Drinking a potion takes a bonus action"
              style={{ flex: 1, height: 30, fontSize: 12.5 }} />
            <button className="btn btn-sm" onClick={add} disabled={!draft.trim()}><Plus size={12} /> Add</button>
          </div>
          <div style={{ fontSize: 11, color: MUTED, marginTop: 6 }}>
            Players see every ruling in the portal, under Rulings, after your next push. New ones are marked for them.
          </div>
          {error && <div style={{ fontSize: 11.5, color: DANGER, marginTop: 6 }}>{error}</div>}
        </>
      )}
    </Card>
  )
}
