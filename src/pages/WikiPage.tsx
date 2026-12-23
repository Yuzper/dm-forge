// path: src/pages/WikiPage.tsx
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, memo } from 'react'
import { useStore, useStorePick } from '../store/store'
import {
  BookOpen, Plus, Tag, X, Calendar, Network, AlertTriangle, ArrowDownUp, History, PawPrint, Feather, Library,
} from 'lucide-react'
import type { ArticleSummary, ArticleType, WikiHealth } from '../types'
import { ARTICLE_TYPES, parseTags } from '../components/wiki/wikiConstants'
import {
  ViewSwitchButton, WikiSearchBox, WikiTypeFilters, ToolbarDivider,
  toolbarPillStyle, pillCountStyle,
} from '../components/wiki/WikiToolbar'
import SectionHeader from '../components/SectionHeader'
import { ArticleEditor } from '../components/wiki/ArticleEditor'
import WikiGraphView from '../components/wiki/WikiGraphView'
import { useExcludedTypes, TypeVisibilityMenu } from '../components/wiki/TypeVisibilityMenu'
import { useLocalPref } from '../hooks/useLocalPref'
import { InfoHint } from '../components/InfoHint'
import Modal from '../components/Modal'
import BestiaryView from '../components/wiki/BestiaryView'
import { bestiaryFor } from '../data/monsters'
import { useModules } from '../modules/useModules'
import { useArticleContextMenu, useMenuCtx } from '../hooks/useContextMenu'
import { timeAgo, formatDate } from '../utils/dates'

// ─── Wiki health ───────────────────────────────────────────────────────────────

// Explains how each group is derived — kept in sync with the `articles:health`
// backend rules (electron/main/ipc/articles.ts). The 100-char figure is that
// handler's stub threshold; "No connections" mirrors the wiki graph's "unlinked".
export const HEALTH_INFO = [
  'How this list is built:',
  '',
  '• Empty or short — under 100 characters of text and no structured content (statblock, quest steps, item details, etc.).',
  '',
  "• No connections — no [[links]] or track references to or from another article. Creatures brought in from the SRD and minor articles are left out: they're reference until something links them.",
  '',
  "• Broken links — [[links]] pointing to an article that doesn't exist yet.",
].join('\n')

type AttentionGroup = 'stub' | 'orphan' | 'broken'

/**
 * One card in attention mode. Stubs and orphans resolve to a real article, so
 * they render as the ordinary card with a reason badge; a broken link has no
 * article behind it, so it renders as a ghost that opens the article citing it.
 */
interface AttentionEntry {
  key: string
  group: AttentionGroup
  reason: string
  title: string
  article_type: string
  /** The article to open — the entry itself, or the first source of a broken link. */
  openId: number
  ghost?: boolean
  sources?: string[]
}

function buildAttentionEntries(health: WikiHealth): AttentionEntry[] {
  return [
    ...health.stubs.map(s => ({
      key: `stub-${s.id}`, group: 'stub' as const, reason: s.textLen === 0 ? 'empty' : 'short',
      title: s.title, article_type: s.article_type, openId: s.id,
    })),
    ...health.orphans.map(o => ({
      key: `orphan-${o.id}`, group: 'orphan' as const, reason: 'unlinked',
      title: o.title, article_type: o.article_type, openId: o.id,
    })),
    ...health.broken.map(b => ({
      key: `broken-${b.title}`, group: 'broken' as const,
      reason: `in ${b.sources.length} article${b.sources.length !== 1 ? 's' : ''}`,
      title: b.title, article_type: 'other', openId: b.sources[0].id,
      ghost: true, sources: b.sources.map(s => s.title),
    })),
  ]
}

const ATTENTION_GROUPS: { value: AttentionGroup | 'all'; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'stub', label: 'Empty or short' },
  { value: 'orphan', label: 'No connections' },
  { value: 'broken', label: 'Broken links' },
]

// ─── Create Modal ──────────────────────────────────────────────────────────────

function CreateArticleModal({ onClose, initialType, initialTitle, onPickFromBestiary }: {
  onClose: () => void; initialType?: ArticleType; initialTitle?: string
  /** Swap this dialog for the Bestiary view, searching for the typed title. */
  onPickFromBestiary?: (title: string) => void
}) {
  const { createArticle, currentCampaign } = useStorePick('createArticle', 'currentCampaign')
  // The bestiary makes creatures with stat blocks, which belong to Rules & Combat.
  const rulesOn = useModules().isOn('rules')
  const bestiary = onPickFromBestiary && rulesOn ? bestiaryFor(currentCampaign?.system) : null
  const [title, setTitle] = useState(initialTitle ?? '')
  const [type, setType] = useState<ArticleType>(initialType || 'location')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async () => {
    if (!title.trim()) return
    setSaving(true); setError('')
    try {
      await createArticle({ title: title.trim(), article_type: type })
      onClose()
    } catch { setSaving(false); setError('Failed — title may already exist.') }
  }

  const PLACEHOLDERS = ['Neverwinter…', 'Waterdeep…', 'Gandalf the Grey…', 'Gerome the Gnome…']
  const randomPlaceholder = PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)]

  return (
    <Modal title="New Article" onClose={onClose}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="input-group">
            <label className="input-label">Title</label>
            <input className="input" placeholder={randomPlaceholder} value={title}
              onChange={e => setTitle(e.target.value)} autoFocus
              onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
            {error && <div style={{ fontSize: 12, color: '#e05555', marginTop: 4 }}>{error}</div>}
          </div>
          <div className="input-group">
            <label className="input-label">Type</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {ARTICLE_TYPES.map(t => {
                const Icon = t.icon
                const active = t.value === type
                return (
                  <button key={t.value} onClick={() => setType(t.value)} style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 99,
                    border: `1px solid ${active ? t.color : 'var(--border-light)'}`,
                    background: active ? `${t.color}18` : 'transparent',
                    color: active ? t.color : 'var(--text-muted)',
                    fontSize: 12, cursor: 'pointer', transition: 'all 120ms ease',
                  }}>
                    <Icon size={12} /> {t.label}
                  </button>
                )
              })}
            </div>
            {type === 'creature' && bestiary && (
              <button onClick={() => onPickFromBestiary!(title.trim())}
                style={{ alignSelf: 'flex-start', marginTop: 8, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--gold)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
                or pick from the SRD bestiary…
              </button>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={!title.trim() || saving}>
            {saving ? 'Creating…' : 'Create Article'}
          </button>
        </div>
    </Modal>
  )
}

// ─── Article Card ──────────────────────────────────────────────────────────────

// A broken [[link]] has no article to card up, so it gets its own tile: the
// missing title, and a click that opens the article pointing at it.
function GhostCard({ entry, onOpen }: { entry: AttentionEntry; onOpen: () => void }) {
  return (
    <div className="card card-clickable" style={{ padding: 0, cursor: 'pointer', overflow: 'hidden', borderStyle: 'dashed' }}
      onClick={onOpen} title={`Referenced in: ${entry.sources?.join(', ')}`}>
      <div style={{ height: 6, background: 'rgba(224,85,85,0.35)', flexShrink: 0 }} />
      <div style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '2px 8px', borderRadius: 99, border: '1px solid var(--danger-border)', background: 'var(--danger-bg)', fontSize: 10, color: 'var(--danger)', fontWeight: 600 }}>
            <AlertTriangle size={9} /> Missing
          </div>
          <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)' }}>{entry.reason}</span>
        </div>
        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 15, color: 'var(--danger)', marginBottom: 8, letterSpacing: '0.02em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          [[{entry.title}]]
        </h3>
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Linked from {entry.sources?.[0]}{(entry.sources?.length ?? 0) > 1 ? ` +${entry.sources!.length - 1}` : ''}
        </div>
      </div>
    </div>
  )
}

type ArticleCardProps = {
  article: ArticleSummary
  /** Must be stable across renders (see useStableOpen), or the memo is defeated. */
  onOpen: (a: ArticleSummary) => void
  reason?: string
  /** The type-coloured strip along the top of the card. */
  colorBar?: boolean
  /** Show the tag chips (the wiki's "search tags" field toggle). */
  showTags: boolean
}

// Every list fetch returns fresh objects for the same articles, and the page
// re-renders as each piece of data lands (list, full list, health). Comparing
// only what the card actually shows lets those passes skip all 147 cards.
function sameCard(a: ArticleCardProps, b: ArticleCardProps): boolean {
  const x = a.article, y = b.article
  return x.id === y.id && x.title === y.title && x.article_type === y.article_type
    && x.tags === y.tags && x.cover_image === y.cover_image && x.updated_at === y.updated_at && x.minor === y.minor && x.source === y.source
    && a.onOpen === b.onOpen && a.reason === b.reason && a.colorBar === b.colorBar && a.showTags === b.showTags
}

const ArticleCard = memo(function ArticleCard({ article, onOpen, reason, colorBar = true, showTags }: ArticleCardProps) {
  const typeInfo = ARTICLE_TYPES.find(t => t.value === article.article_type) || ARTICLE_TYPES[ARTICLE_TYPES.length - 1]
  const Icon = typeInfo.icon
  const tags = parseTags(article.tags)
  const deleteArticle = useStore(s => s.deleteArticle)
  const articleMenu = useArticleContextMenu()
  const menuCtx = useMenuCtx()

  return (
    <div className="card card-clickable" style={{ padding: 0, cursor: 'pointer', overflow: 'hidden' }} onClick={() => onOpen(article)}
      // Middle-click opens in a background tab, exactly like a browser link.
      onAuxClick={e => { if (e.button === 1) { e.preventDefault(); menuCtx.goTab({ type: 'article', articleId: article.id }, true) } }}
      onContextMenu={articleMenu(article, { onDelete: () => void deleteArticle(article.id) })}>
      {article.cover_image ? (
        <div style={{ height: 100, overflow: 'hidden', flexShrink: 0 }}>
          <img src={`file://${article.cover_image}`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      ) : colorBar ? (
        <div style={{ height: 6, background: `${typeInfo.color}44`, flexShrink: 0 }} />
      ) : null}
      <div style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '2px 8px', borderRadius: 99, border: `1px solid ${typeInfo.color}55`, background: `${typeInfo.color}12`, fontSize: 10, color: typeInfo.color, fontWeight: 600 }}>
            <Icon size={9} /> {typeInfo.label}
          </div>
          {!!article.minor && (
            <div title="A minor article: it stands in for someone in a web"
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 99, border: '1px solid var(--border-light)', fontSize: 10, color: 'var(--text-muted)' }}>
              <Feather size={9} /> Minor
            </div>
          )}
          {article.source === 'srd' && (
            <div title="Brought in from the SRD (System Reference Document 5.1)"
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 99, border: '1px solid var(--border-light)', fontSize: 10, color: 'var(--text-muted)' }}>
              <Library size={9} /> SRD
            </div>
          )}
          {reason && (
            <div style={{ marginLeft: 'auto', padding: '2px 8px', borderRadius: 99, border: '1px solid var(--danger-border)', background: 'var(--danger-bg)', fontSize: 10, color: 'var(--danger)' }}>
              {reason}
            </div>
          )}
        </div>
        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 15, color: 'var(--text-primary)', marginBottom: 8, letterSpacing: '0.02em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {article.title}
        </h3>
        {tags.length > 0 && showTags && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
            {tags.slice(0, 3).map(tag => (
              <span key={tag} style={{ fontSize: 10, padding: '1px 6px', borderRadius: 99, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)', color: 'var(--text-muted)' }}>
                #{tag}
              </span>
            ))}
            {tags.length > 3 && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>+{tags.length - 3}</span>}
          </div>
        )}
        <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
          <Calendar size={10} />
          Updated {formatDate(article.updated_at)}
        </div>
      </div>
    </div>
  )
}, sameCard)
// ─── Article List View ─────────────────────────────────────────────────────────

/** Cards rendered per batch in the wiki grid. */
const CARD_PAGE = 50

function ArticleListView({ onOpen: onOpenProp, onSwitchToGraph, onOpenBestiary }: {
  onOpen: (a: ArticleSummary) => void; onSwitchToGraph: () => void
  /** Switch to the Bestiary view, its search set to this. */
  onOpenBestiary: (search: string) => void
}) {
  // The parent passes a fresh closure each render; cards need a stable one to
  // stay memoised, so route calls through a ref to whatever is current.
  const onOpenRef = useRef(onOpenProp)
  onOpenRef.current = onOpenProp
  const onOpen = useCallback((a: ArticleSummary) => onOpenRef.current(a), [])
  // The grid's own scroll box; the "load more" sentinel is watched against it.
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const {
    articles, allArticles, currentCampaign, wikiFilter, wikiSearch, wikiTagFilter, wikiSearchFields, wikiShowTags, setWikiShowTags,
    loadArticles, loadAllArticles, setWikiFilter, setWikiSearch, setWikiTagFilter, setWikiSearchFields,
    setView, setCampaignSubView, wikiAttentionRequested, setWikiAttentionRequested,
  } = useStorePick(
    'articles', 'allArticles', 'currentCampaign', 'wikiFilter', 'wikiSearch', 'wikiTagFilter',
    'wikiSearchFields', 'wikiShowTags', 'setWikiShowTags', 'loadArticles', 'loadAllArticles', 'setWikiFilter',
    'setWikiSearch', 'setWikiTagFilter', 'setWikiSearchFields', 'setView', 'setCampaignSubView',
    'wikiAttentionRequested', 'setWikiAttentionRequested',
  )
  const [showCreate, setShowCreate] = useState(false)
  // The Bestiary view: every creature with its stat blocks, part of Rules & Combat.
  const rulesOn = useModules().isOn('rules')
  // Hide whole article types from the list (shared control; nothing hidden by default).
  const { excluded, toggle: toggleExcluded, clear: clearExcluded } = useExcludedTypes('wiki-list-excluded-types', () => new Set())

  // Display preferences — how the type row reports itself, and how the grid is
  // ordered. Sort defaults to the backend's own order so nothing moves until asked.
  const [showTypeCounts, setShowTypeCounts] = useLocalPref('wiki-list-type-counts', true)
  const [showCardBar, setShowCardBar] = useLocalPref('wiki-list-card-bar', true)
  const [sort, setSort] = useLocalPref<'az' | 'recent'>('wiki-list-sort', 'az')
  // Minor articles (stand-ins for web nodes) stay out of the grid unless asked
  // for — or unless a search or tag is looking for something specific.
  const [showMinor, setShowMinor] = useLocalPref('wiki-list-show-minor', false)
  const hideMinor = !showMinor && !wikiSearch.trim() && !wikiTagFilter
  // SRD articles (the creatures the app brought in) show unless the DM wants
  // only what they wrote; a search or tag still finds them, as with Minor.
  const [showSrd, setShowSrd] = useLocalPref('wiki-list-show-srd', true)
  const hideSrd = !showSrd && !wikiSearch.trim() && !wikiTagFilter
  const isHidden = useCallback((a: ArticleSummary) =>
    excluded.has(a.article_type) || (hideMinor && !!a.minor) || (hideSrd && a.source === 'srd'),
    [excluded, hideMinor, hideSrd])
  const minorCount = useMemo(() => allArticles.filter(a => a.minor && !excluded.has(a.article_type)).length,
    [allArticles, excluded])
  const srdCount = useMemo(() => allArticles.filter(a => a.source === 'srd' && !excluded.has(a.article_type)).length,
    [allArticles, excluded])

  // Maintenance mode: the grid becomes the list of articles that need work.
  const [health, setHealth] = useState<WikiHealth | null>(null)
  const [attention, setAttention] = useState(false)
  const [attnGroup, setAttnGroup] = useState<AttentionGroup | 'all'>('all')

  useEffect(() => { loadArticles(); loadAllArticles() }, [currentCampaign?.id])
  useEffect(() => {
    if (!currentCampaign) { setHealth(null); return }
    let cancelled = false
    window.api.getArticlesHealth(currentCampaign.id).then(h => { if (!cancelled) setHealth(h) })
    return () => { cancelled = true }
  }, [currentCampaign?.id, allArticles.length])
  // A hidden type can't remain the active filter.
  useEffect(() => {
    if (wikiFilter !== 'all' && excluded.has(wikiFilter)) setWikiFilter('all')
  }, [excluded, wikiFilter])

  const visibleArticles = useMemo(() => {
    const kept = articles.filter(a => !isHidden(a))
    if (sort === 'recent') {
      return [...kept].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    }
    return kept
  }, [articles, isHidden, sort])

  // Render the grid in pages of CARD_PAGE: the first batch on open, the next
  // whenever the bottom comes into view. A different list (filter, search,
  // tag, sort, hidden types, campaign) starts again at one page; a refetch of
  // the same list keeps what is already shown.
  const listKey = [currentCampaign?.id, wikiFilter, wikiSearch, wikiTagFilter, sort, [...excluded].sort().join(','), hideMinor, hideSrd].join('|')
  const [cardLimit, setCardLimit] = useState(CARD_PAGE)
  const [limitKey, setLimitKey] = useState(listKey)
  if (limitKey !== listKey) { setLimitKey(listKey); setCardLimit(CARD_PAGE) }
  // A new list starts at the top — left scrolled down, its sentinel would be
  // in view at once and pull in the second page straight away.
  useLayoutEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0 }, [listKey])
  const shownArticles = useMemo(() => visibleArticles.slice(0, cardLimit), [visibleArticles, cardLimit])
  const hasMore = visibleArticles.length > cardLimit

  // Re-created after every page so the initial callback re-checks: on a tall
  // window the sentinel can still be in view after a page lands, and an
  // observer only fires on changes.
  useEffect(() => {
    const root = scrollRef.current, target = sentinelRef.current
    if (!hasMore || !root || !target) return
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setCardLimit(n => n + CARD_PAGE)
    }, { root, rootMargin: '0px 0px 300px 0px' })
    io.observe(target)
    return () => io.disconnect()
  }, [hasMore, cardLimit, attention])

  // Counts describe the whole wiki, not the filtered slice — a pill reading
  // "Quest 9" must keep saying 9 once you click it.
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 }
    for (const a of allArticles) {
      if (isHidden(a)) continue
      counts[a.article_type] = (counts[a.article_type] ?? 0) + 1
      counts.all++
    }
    return counts
  }, [allArticles, isHidden])

  // The four most recently touched articles, for picking up where you left off.
  const resumeItems = useMemo(() =>
    [...allArticles]
      .filter(a => !isHidden(a))
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 4),
    [allArticles, isHidden])

  const attentionEntries = useMemo(() => health ? buildAttentionEntries(health) : [], [health])
  const shownEntries = useMemo(
    () => attnGroup === 'all' ? attentionEntries : attentionEntries.filter(e => e.group === attnGroup),
    [attentionEntries, attnGroup])
  const byId = useMemo(() => new Map(allArticles.map(a => [a.id, a])), [allArticles])

  // Arriving from the hub's "needs attention" link.
  useEffect(() => {
    if (!wikiAttentionRequested) return
    setAttention(true); setAttnGroup('all'); setWikiAttentionRequested(false)
  }, [wikiAttentionRequested])

  // Nothing wrong with the wiki → the chip has nothing to say, so it goes away.
  // Only once the health check has answered: before that the list is empty too.
  useEffect(() => {
    if (attention && health && attentionEntries.length === 0) setAttention(false)
  }, [attention, health, attentionEntries.length])

  const allTags = useMemo(() => {
    const tagSet = new Set<string>()
    visibleArticles.forEach(a => { parseTags(a.tags).forEach(t => tagSet.add(t)) })
    if (wikiTagFilter) tagSet.add(wikiTagFilter)
    return [...tagSet].sort()
  }, [visibleArticles, wikiTagFilter])

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{ marginBottom: 14 }}>
          <SectionHeader
            icon={BookOpen}
            title="Campaign Wiki"
            onBack={() => { setView('campaign'); setCampaignSubView('hub') }}
            meta={<>
              {attention
                ? `${shownEntries.length} need${shownEntries.length !== 1 ? '' : 's'} attention`
                : `${visibleArticles.length} article${visibleArticles.length !== 1 ? 's' : ''}`}
              {!attention && articles.length > visibleArticles.length ? ` · ${articles.length - visibleArticles.length} hidden` : ''}
            </>}
            actions={<>
              <ViewSwitchButton icon={Network} label="Graph view" onClick={onSwitchToGraph}
                title="See every article and its [[links]] as a network" />
              {rulesOn && (
                <ViewSwitchButton icon={PawPrint} label="Bestiary" onClick={() => onOpenBestiary('')}
                  title="Every creature in the wiki with its stat blocks, and the SRD ones you can add" />
              )}
              <button className="btn btn-primary" onClick={() => setShowCreate(true)}><Plus size={15} /> New Article</button>
            </>}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <WikiSearchBox
            verb="Search"
            value={wikiSearch} onChange={setWikiSearch}
            fields={wikiSearchFields} onFieldsChange={setWikiSearchFields}
            matchCount={visibleArticles.length}
            extras={allTags.length > 0 && (
              <button onClick={() => setWikiShowTags(!wikiShowTags)}
                title={wikiShowTags ? 'Hide the tag cloud' : 'Browse every tag in the wiki'}
                style={{
                  display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, lineHeight: 1.4,
                  padding: '1px 8px', borderRadius: 99, cursor: 'pointer', transition: 'all 120ms ease',
                  border: `1px solid ${wikiShowTags ? 'var(--gold-dim)' : 'var(--border-light)'}`,
                  background: wikiShowTags ? 'var(--gold-glow)' : 'transparent',
                  color: wikiShowTags ? 'var(--gold)' : 'var(--text-muted)',
                }}>
                <Tag size={10} /> {wikiShowTags ? 'Hide tags' : 'Show tags'}
              </button>
            )}
            below={<>
              {/* Order means nothing in the attention list, which sorts by problem. */}
              {!attention && (
                <button
                  onClick={() => setSort(sort === 'az' ? 'recent' : 'az')}
                  title="Switch between alphabetical and most-recently-updated order"
                  style={toolbarPillStyle(sort === 'recent')}>
                  <ArrowDownUp size={11} /> {sort === 'recent' ? 'Recently updated' : 'A – Z'}
                </button>
              )}
              <TypeVisibilityMenu excluded={excluded} onToggle={toggleExcluded} onClear={clearExcluded} align="left"
                display={[
                  { key: 'counts', label: 'Count on each type', on: showTypeCounts, onToggle: () => setShowTypeCounts(!showTypeCounts) },
                  { key: 'cardbar', label: 'Colour bar on cards', on: showCardBar, onToggle: () => setShowCardBar(!showCardBar) },
                ]} />
            </>}
          />
          <ToolbarDivider />
          {attention ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: '1 1 0' }}>
              {ATTENTION_GROUPS.map(g => {
                const count = g.value === 'all'
                  ? attentionEntries.length
                  : attentionEntries.filter(e => e.group === g.value).length
                if (count === 0 && g.value !== 'all') return null
                const active = attnGroup === g.value
                return (
                  <button key={g.value} onClick={() => setAttnGroup(g.value)} style={toolbarPillStyle(active, 'var(--danger)')}>
                    {g.label} <span style={{ fontSize: 10, color: active ? 'var(--danger)' : 'var(--text-muted)' }}>{count}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <WikiTypeFilters excluded={excluded} value={wikiFilter} onChange={setWikiFilter} grow
              counts={showTypeCounts ? typeCounts : undefined} />
          )}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
            {!attention && srdCount > 0 && (
              <button
                onClick={() => setShowSrd(!showSrd)}
                title={showSrd
                  ? 'Hide the articles brought in from the SRD — see only what you wrote. Searching still finds them.'
                  : 'Show the articles brought in from the SRD'}
                style={toolbarPillStyle(showSrd)}>
                <Library size={11} /> SRD
                <span style={pillCountStyle()}>{srdCount}</span>
              </button>
            )}
            {!attention && minorCount > 0 && (
              <button
                onClick={() => setShowMinor(!showMinor)}
                title={showMinor
                  ? 'Hide minor articles — the stand-ins for people and things in webs'
                  : 'Show minor articles — the stand-ins for people and things in webs. Searching always finds them.'}
                style={toolbarPillStyle(showMinor)}>
                <Feather size={11} /> Minor
                <span style={pillCountStyle()}>{minorCount}</span>
              </button>
            )}
            {attentionEntries.length > 0 && (
              <button
                onClick={() => { setAttention(a => !a); setAttnGroup('all') }}
                title="Show only the articles that need work"
                style={toolbarPillStyle(attention, 'var(--danger)')}>
                <AlertTriangle size={11} /> Needs attention
                <span style={pillCountStyle('var(--danger)')}>{attentionEntries.length}</span>
              </button>
            )}
            {attention && <InfoHint text={HEALTH_INFO} />}
          </div>
        </div>

        {allTags.length > 0 && wikiShowTags && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
            {allTags.map(tag => {
              const active = wikiTagFilter === tag
              return (
                <button key={tag} onClick={() => setWikiTagFilter(active ? null : tag)}
                  style={{ padding: '2px 10px', borderRadius: 99, fontSize: 11, border: `1px solid ${active ? 'var(--gold-dim)' : 'var(--border-light)'}`, background: active ? 'var(--gold-glow)' : 'transparent', color: active ? 'var(--gold)' : 'var(--text-muted)', cursor: 'pointer', transition: 'all 120ms ease' }}>
                  #{tag}
                </button>
              )
            })}
            {wikiTagFilter && (
              <button onClick={() => setWikiTagFilter(null)}
                style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 99, fontSize: 11, border: '1px solid var(--border-light)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', transition: 'all 120ms ease', marginLeft: 2 }}>
                <X size={10} /> Clear
              </button>
            )}
          </div>
        )}
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflow: 'auto', padding: '24px 32px' }}>
        {attention ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14, alignContent: 'start' }}>
            {shownEntries.map(e => {
              const article = byId.get(e.openId)
              if (e.ghost || !article) return <GhostCard key={e.key} entry={e} onOpen={() => onOpen({ id: e.openId } as ArticleSummary)} />
              return <ArticleCard key={e.key} article={article} reason={e.reason} colorBar={showCardBar} showTags={wikiSearchFields.tags} onOpen={onOpen} />
            })}
          </div>
        ) : visibleArticles.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 300, gap: 12, color: 'var(--text-muted)' }}>
            <BookOpen size={40} strokeWidth={1} color="var(--border-light)" />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontFamily: 'var(--font-display)', color: 'var(--text-secondary)', marginBottom: 4 }}>
                {articles.length > 0 ? 'All matching articles are hidden'
                  : wikiSearch ? 'No articles match your search' : 'No articles yet'}
              </div>
              <div style={{ fontSize: 13 }}>
                {articles.length > 0 && excluded.size > 0 ? 'Adjust “Hide types” to show them again'
                  : articles.length > 0 ? `Turn on ${[hideMinor && articles.some(a => a.minor) && '“Minor”', hideSrd && articles.some(a => a.source === 'srd') && '“SRD”'].filter(Boolean).join(' or ')} to show them`
                  : wikiSearch ? 'Try a different search term or filter' : 'Create your first article to start building your wiki'}
              </div>
            </div>
            {!wikiSearch && articles.length === 0 && <button className="btn btn-primary" onClick={() => setShowCreate(true)}><Plus size={14} /> Create Article</button>}
          </div>
        ) : (
          <>
            {/* Where you left off. Only worth showing once the wiki is big
                enough that finding the last thing you touched is a chore. */}
            {resumeItems.length > 0 && allArticles.length > 8 && !wikiSearch && !wikiTagFilter && wikiFilter === 'all' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  <History size={11} /> Jump back in
                </span>
                {resumeItems.map(a => {
                  const color = ARTICLE_TYPES.find(t => t.value === a.article_type)?.color ?? 'var(--text-muted)'
                  return (
                    <button key={a.id} onClick={() => onOpen(a)}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 11px', borderRadius: 99, border: '1px solid var(--border-light)', background: 'var(--bg-surface)', cursor: 'pointer', fontSize: 12, color: 'var(--text-primary)', transition: 'all 120ms ease' }}
                      className="hover-gold-border">
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0 }} />
                      {a.title}
                      <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{timeAgo(a.updated_at)}</span>
                    </button>
                  )
                })}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14, alignContent: 'start' }}>
              {shownArticles.map(a => <ArticleCard key={a.id} article={a} colorBar={showCardBar} showTags={wikiSearchFields.tags} onOpen={onOpen} />)}
            </div>
            {hasMore && (
              <div ref={sentinelRef} style={{ padding: '18px 0 4px', textAlign: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
                Showing {shownArticles.length} of {visibleArticles.length} — scroll for more
              </div>
            )}
          </>
        )}
      </div>

      {showCreate && (
        <CreateArticleModal
          onClose={() => setShowCreate(false)}
          initialType={wikiFilter !== 'all' ? wikiFilter : undefined}
          onPickFromBestiary={t => { setShowCreate(false); onOpenBestiary(t) }}
        />
      )}
    </div>
  )
}

// ─── Wiki Page ─────────────────────────────────────────────────────────────────

type WikiMode = 'list' | 'graph' | 'bestiary'

export default function WikiPage() {
  const { currentArticle, currentCampaign, selectArticle, openArticle, setView, wikiGraphFocusId, setWikiGraphFocusId } = useStorePick(
    'currentArticle', 'currentCampaign', 'selectArticle', 'openArticle', 'setView', 'wikiGraphFocusId',
    'setWikiGraphFocusId',
  )
  const [mode, setMode] = useState<WikiMode>(() => {
    const saved = localStorage.getItem('wiki-view-mode')
    return saved === 'graph' || saved === 'bestiary' ? saved : 'list'
  })
  // The Bestiary belongs to Rules & Combat: with that off, a saved bestiary
  // mode shows the list instead.
  const rulesOn = useModules().isOn('rules')
  // Title to pre-fill when a broken-link (ghost) node is clicked in the graph.
  const [ghostCreateTitle, setGhostCreateTitle] = useState<string | null>(null)
  const switchMode = (m: WikiMode) => {
    localStorage.setItem('wiki-view-mode', m)
    setMode(m)
  }
  // The Bestiary's search on arrival, and a key that starts it afresh with it
  // (the New Article dialog's "pick from the SRD" hands over what was typed).
  const [bestiaryEntry, setBestiaryEntry] = useState({ search: '', key: 0 })
  // The Bestiary's New Creature button: the New Article dialog, set to Creature.
  const [createCreature, setCreateCreature] = useState(false)
  const openBestiary = (search: string) => {
    setBestiaryEntry(e => ({ search, key: e.key + 1 }))
    switchMode('bestiary')
  }

  // Global search hand-off (Ctrl+Enter): jump to the graph focused on an
  // article. Doesn't persist the mode switch — it's a jump, not a preference.
  const [graphFocus, setGraphFocus] = useState<number | null>(null)
  useEffect(() => {
    if (wikiGraphFocusId == null) return
    setGraphFocus(wikiGraphFocusId)
    setWikiGraphFocusId(null)
    selectArticle(null)
    setMode('graph')
  }, [wikiGraphFocusId, setWikiGraphFocusId, selectArticle])

  if (!currentCampaign) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, color: 'var(--text-muted)' }}>
        <BookOpen size={40} strokeWidth={1} color="var(--border-light)" />
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontFamily: 'var(--font-display)', color: 'var(--text-secondary)', marginBottom: 4 }}>No campaign selected</div>
          <div style={{ fontSize: 13 }}>Open a campaign first to access its wiki</div>
        </div>
      </div>
    )
  }

  if (currentArticle) {
    return (
      <ArticleEditor
        key={currentArticle.id}
        article={currentArticle}
        backLabel={mode === 'graph' ? 'Back to Graph' : mode === 'bestiary' && rulesOn ? 'Back to Bestiary' : 'Back to Wiki'}
        // Navigate, don't just clear currentArticle: the tab's location must
        // move to the list too, or it keeps its title and switching away and
        // back restores the old article.
        onBack={() => setView('wiki')}
      />
    )
  }

  if (mode === 'graph') {
    return (
      <>
        <WikiGraphView
          onSwitchToList={() => switchMode('list')}
          onCreateArticle={(title) => setGhostCreateTitle(title)}
          initialFocusId={graphFocus}
        />
        {ghostCreateTitle !== null && (
          <CreateArticleModal initialTitle={ghostCreateTitle} onClose={() => setGhostCreateTitle(null)}
            onPickFromBestiary={t => { setGhostCreateTitle(null); openBestiary(t) }} />
        )}
      </>
    )
  }

  if (mode === 'bestiary' && rulesOn) {
    return (
      <>
        <BestiaryView key={bestiaryEntry.key} initialSearch={bestiaryEntry.search}
          onSwitchToList={() => switchMode('list')} onNewCreature={() => setCreateCreature(true)} />
        {createCreature && (
          <CreateArticleModal initialType="creature" onClose={() => setCreateCreature(false)}
            onPickFromBestiary={t => { setCreateCreature(false); openBestiary(t) }} />
        )}
      </>
    )
  }

  return <ArticleListView onOpen={(a) => openArticle(a.id)} onSwitchToGraph={() => switchMode('graph')} onOpenBestiary={openBestiary} />
}
