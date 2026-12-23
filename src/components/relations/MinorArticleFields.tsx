// path: src/components/relations/MinorArticleFields.tsx
// The canvas side panel's editor for a node's *minor* article — the stand-in
// every web node gets when nobody linked a real one (electron/main/webArticles.ts).
// Just enough to make a side character count: name, type, gender, and the two
// timeline dates, so they reach search, the timeline and kin terms without the
// DM ever opening the editor. "Make full article" turns it into a normal page.
import { useEffect, useState } from 'react'
import { Feather } from 'lucide-react'
import { useStorePick } from '../../store/store'
import { useModules } from '../../modules/useModules'
import { InWorldDatePicker } from '../InWorldDatePicker'
import { ARTICLE_TYPES, ARTICLE_TRACKS } from '../wiki/wikiConstants'
import { TIMELINE_DATE_FIELDS, DATE_IMPLIES_TRACK, trackDay } from '../../constants/timelineDates'
import type { Article, ArticleType } from '../../types'
import type { DBRelationNode } from './relationsShared'

const labelStyle: React.CSSProperties = {
  fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase',
  letterSpacing: '0.06em', marginBottom: 4,
}
const fieldStyle: React.CSSProperties = { fontSize: 12, padding: '5px 8px' }

export function MinorArticleFields({ node, onChanged, onPromote }: {
  node: DBRelationNode
  /** The article changed: reload the web so names, kin terms and vitality follow. */
  onChanged: () => void
  /** Make it a full article (and open it). */
  onPromote: () => void
}) {
  const { allArticles, currentCampaign, updateArticle } = useStorePick('allArticles', 'currentCampaign', 'updateArticle')
  const timelineOn = useModules().isOn('timeline')
  const articleId = node.article_id!
  const type = (node.article_type || 'character') as ArticleType
  // Kept locally as well, so a second change made before the web reloads
  // builds on the first instead of on the node's stale copy.
  const [tracks, setTracks] = useState<Record<string, string>>({})
  useEffect(() => {
    try { setTracks(JSON.parse(node.tracks || '{}') ?? {}) } catch { setTracks({}) }
  }, [node.tracks, articleId])

  // The name is edited locally and saved on blur / Enter.
  const title = node.article_title || node.label
  const [name, setName] = useState(title)
  useEffect(() => { setName(title) }, [title, articleId])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setError(null) }, [articleId])

  const save = async (data: Partial<Article>) => {
    setError(null)
    try {
      await updateArticle(articleId, data)
      onChanged()
    } catch {
      setError('Couldn’t save that change.')
    }
  }

  const saveName = () => {
    const next = name.trim()
    if (!next || next === title) { setName(title); return }
    const clash = allArticles.some(a => a.id !== articleId && a.title.toLowerCase() === next.toLowerCase())
    if (clash) { setError(`Another article is already called “${next}”.`); return }
    void save({ title: next })
  }

  const setTrack = (key: string, value: string) => {
    const next = { ...tracks, [key]: value }
    const implied = DATE_IMPLIES_TRACK[key]
    if (implied) {
      if (value) next[implied.track] = implied.value
      else if (tracks[implied.track] === implied.value) next[implied.track] = implied.cleared ?? ''
    }
    setTracks(next)
    void save({ tracks: JSON.stringify(next) })
  }

  // The type's start/end pair, kept in order like the editor's Timeline section.
  const dates = TIMELINE_DATE_FIELDS[type] ?? []
  const start = dates.find(f => f.role === 'start'), end = dates.find(f => f.role === 'end')
  const setDate = (key: string, value: string) => {
    const day = trackDay(value)
    if (day != null && start && end) {
      const other = key === start.key ? trackDay(tracks[end.key]) : key === end.key ? trackDay(tracks[start.key]) : null
      if (other != null && key === start.key && day > other) { setError(`${start.label} can’t be after ${end.label.toLowerCase()}.`); return }
      if (other != null && key === end.key && day < other) { setError(`${end.label} can’t be before ${start.label.toLowerCase()}.`); return }
    }
    setTrack(key, value)
  }

  const genders = ARTICLE_TRACKS[type]?.Gender

  return (
    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Feather size={11} color="var(--text-muted)" />
        <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: 1 }}
          title="A minor article stands in for someone or something in a web. It is searchable and on the timeline, but the wiki list hides it until you turn on Minor.">
          Minor article
        </span>
        <button onClick={onPromote}
          title="Show it in the wiki like any other article, and open it"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gold)', fontSize: 11, padding: 0 }}>
          Make full article
        </button>
      </div>

      <div>
        <div style={labelStyle}>Name</div>
        <input className="input" style={fieldStyle} value={name}
          onChange={e => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(title) }} />
      </div>

      <div>
        <div style={labelStyle}>Type</div>
        <select className="input" style={fieldStyle} value={type}
          onChange={e => void save({ article_type: e.target.value as ArticleType })}>
          {ARTICLE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>

      {genders && (
        <div>
          <div style={labelStyle}>Gender</div>
          <select className="input" style={fieldStyle} value={tracks.Gender ?? ''}
            onChange={e => setTrack('Gender', e.target.value)}>
            <option value="">—</option>
            {genders.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
      )}

      {timelineOn && dates.map(f => (
        <div key={f.key}>
          <div style={labelStyle}>{f.label}</div>
          <InWorldDatePicker value={tracks[f.key] || ''} onChange={v => setDate(f.key, v)} label=""
            baseYear={currentCampaign?.timeline_base_year ?? 1507} />
        </div>
      ))}

      {error && <div style={{ fontSize: 10.5, color: 'var(--danger)' }}>{error}</div>}
    </div>
  )
}
