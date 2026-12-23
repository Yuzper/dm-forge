// path: src/components/wiki/StatBlockLinkBar.tsx
// A character's "fights as" line: use a creature's stat block instead of its
// own — Vorzag uses the Goblin article's Goblin Boss — so an edit to the
// creature reaches the character. The main process swaps the block in wherever
// it's read (electron/main/statblockLinks.ts); this picks the creature and
// variant, says which is in use, and lets it go (keeping a copy to edit).
import { useEffect, useMemo, useState } from 'react'
import { Link2, PawPrint, Unlink } from 'lucide-react'
import { useStorePick } from '../../store/store'
import { parseCreatureVariants, type CreatureVariant } from '../../utils/creatureVariants'
import { parseStatBlock, type StatBlock } from '../../types'

// A creature's variants that have a stat block to use ([] when it has none yet).
function usableVariants(statblock: string, title: string): CreatureVariant[] {
  const raw = (statblock ?? '').trim()
  if (raw === '' || raw === '{}' || raw === '[]') return []
  return parseCreatureVariants({ title, statblock: raw })
}

/** A variant's block as the character will carry it: the variant's CR on it. */
export function variantStatBlock(v: CreatureVariant): StatBlock {
  const sb = parseStatBlock(v.statblockRaw)
  return { ...sb, cr: v.cr || sb.cr || '' }
}

const selectStyle = { height: 28, paddingTop: 0, paddingBottom: 0, fontSize: 12, width: 'auto', maxWidth: 240 } as const

export default function StatBlockLinkBar({ sourceId, variantId, readMode, ownHasData, onLink, onUnlink }: {
  sourceId: number | null
  variantId: string
  readMode: boolean
  /** The character's own block has data: picking a creature replaces it. */
  ownHasData: boolean
  onLink: (sourceId: number, variantId: string, statblock: StatBlock) => void
  /** Stop using it; the character keeps the block as its own, to edit. */
  onUnlink: () => void
}) {
  const { allArticles, navigateToArticleByTitle } = useStorePick('allArticles', 'navigateToArticleByTitle')
  const creatures = useMemo(
    () => allArticles.filter(a => a.article_type === 'creature').sort((a, b) => a.title.localeCompare(b.title)),
    [allArticles])

  // The linked creature, read in full for its variant names.
  const [source, setSource] = useState<{ id: number; title: string; variants: CreatureVariant[] } | null>(null)
  useEffect(() => {
    if (sourceId == null) { setSource(null); return }
    let live = true
    window.api.getArticle(sourceId).then(a => {
      if (live) setSource(a ? { id: a.id, title: a.title, variants: usableVariants(a.statblock, a.title) } : null)
    })
    return () => { live = false }
  }, [sourceId])

  // ── Picker ──
  const [picking, setPicking] = useState(false)
  const [pickId, setPickId] = useState<number | null>(null)
  const [pickVariants, setPickVariants] = useState<CreatureVariant[] | null>(null)
  const [pickVariant, setPickVariant] = useState(0)
  useEffect(() => {
    setPickVariants(null); setPickVariant(0)
    if (pickId == null) return
    let live = true
    window.api.getArticle(pickId).then(a => { if (live) setPickVariants(a ? usableVariants(a.statblock, a.title) : []) })
    return () => { live = false }
  }, [pickId])
  const startPicking = () => {
    setPicking(true)
    setPickId(sourceId ?? creatures[0]?.id ?? null)
  }
  const confirm = () => {
    const v = pickVariants?.[pickVariant]
    if (pickId == null || !v) return
    onLink(pickId, v.id ?? '', variantStatBlock(v))
    setPicking(false)
  }

  if (picking) {
    const chosen = pickVariants?.[pickVariant]
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', marginBottom: 14, border: '1px solid var(--border-gold)', borderRadius: 'var(--radius-md)', background: 'var(--bg-elevated)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
          <PawPrint size={13} color="var(--gold)" />
          Fights as
          {creatures.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>— the wiki has no creatures yet. Add some from the Bestiary.</span>
          ) : (
            <select className="input" style={selectStyle} value={pickId ?? ''} autoFocus
              onChange={e => setPickId(e.target.value ? Number(e.target.value) : null)}>
              {creatures.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
          {pickVariants && pickVariants.length > 1 && (
            <select className="input" style={selectStyle} value={pickVariant} onChange={e => setPickVariant(Number(e.target.value))}>
              {pickVariants.map((v, i) => <option key={`${v.id}-${i}`} value={i}>{v.name}{v.cr ? ` (CR ${v.cr})` : ''}</option>)}
            </select>
          )}
          {pickVariants && pickVariants.length === 1 && pickVariants[0].cr && (
            <span style={{ color: 'var(--text-muted)' }}>CR {pickVariants[0].cr}</span>
          )}
        </div>
        {pickVariants && pickVariants.length === 0 && (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>That creature has no stat block yet.</div>
        )}
        <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-muted)' }}>
          The creature’s stat block is used everywhere this character’s is — combat, the encounter balancer,
          stat block windows — and edits to the creature reach it too.
          {ownHasData && ' Its own stat block is replaced (stop using the creature to get a copy you can edit).'}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary btn-sm" disabled={!chosen} onClick={confirm}><Link2 size={12} /> Use it</button>
          <button className="btn btn-sm" onClick={() => setPicking(false)}>Cancel</button>
        </div>
      </div>
    )
  }

  if (sourceId == null) {
    if (readMode) return null
    return (
      <button className="btn btn-sm" onClick={startPicking} style={{ marginBottom: 14 }}
        title="Use a creature article’s stat block instead of writing one: a goblin chief who fights as a Goblin Boss">
        <PawPrint size={12} /> Use a creature’s stat block…
      </button>
    )
  }

  // Linked: which creature and variant, as the main process resolves it — the
  // stored variant, else the first.
  const found = source?.variants.find(v => (v.id ?? '') === variantId)
  const shown = found ?? source?.variants[0]
  const missing = !!source && !!variantId && !found
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 12px', marginBottom: 14, border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)', fontSize: 12, color: 'var(--text-secondary)' }}>
      <PawPrint size={13} color="var(--gold)" />
      <span>
        Fights as{' '}
        {source ? (
          <button onClick={() => navigateToArticleByTitle(source.title)} className="hover-gold"
            style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--gold)', fontSize: 12, textDecoration: 'underline', textUnderlineOffset: 2 }}>
            {source.title}
          </button>
        ) : '…'}
        {shown && shown.name !== source?.title && <> · {shown.name}</>}
        {shown?.cr && <span style={{ color: 'var(--text-muted)' }}> · CR {shown.cr}</span>}
      </span>
      {missing && <span style={{ color: 'var(--text-muted)' }}>(its chosen variant is gone, so the first stands in)</span>}
      {!readMode && (
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn btn-sm" onClick={startPicking}>Change…</button>
          <button className="btn btn-sm" onClick={onUnlink} title="Keep this stat block as the character’s own, to edit">
            <Unlink size={12} /> Stop using it
          </button>
        </span>
      )}
    </div>
  )
}
