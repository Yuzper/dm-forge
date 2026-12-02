import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { Bundle, SiteInfo, PArticle } from './types'
import * as portalApi from './portal'
import { setupPwa, canInstall, install, onInstallChange, clearOfflineCopy } from './pwa'
import PlayerContent from '../../shared/PlayerContent'
import GraphView from './GraphView'
import MapView from './MapView'
import StatBlock from './StatBlock'
import { ItemsView, ItemBlock, HeldLine } from './Items'
import { RulingsView, rulingsMatch, useRulingsSeen } from './Rulings'
import NotesSection from './NotesSection'

// The character builder carries the rules data (~700 KB), so it loads only when opened.
const CharacterPage = lazy(() => import('./character/CharacterPage'))
import { colorForType, labelForType } from './articleTypes'

// The portal server signs the player in and hands over their own bundle.
// site.json only names the campaign for the login screen. (The static GitHub
// Pages export, with bundles unlocked in the browser, was removed 2026-12-01.)
export default function App() {
  const [site, setSite] = useState<SiteInfo | null | undefined>(undefined) // undefined = loading
  const [bundle, setBundle] = useState<Bundle | null>(null)
  const [checking, setChecking] = useState(true)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    fetch('site.json').then(r => (r.ok ? r.json() : null)).then(setSite).catch(() => setSite(null))
  }, [])

  // A player who signed in before is still signed in (cookie), so try their
  // bundle before showing the login form.
  useEffect(() => {
    if (site === undefined) return
    setupPwa()
    portalApi.loadBundle()
      .then(b => { if (b) setBundle(b) })
      .catch((err: Error) => setNotice(err.message))
      .finally(() => setChecking(false))
  }, [site])

  if (site === undefined || checking) return <div className="login-screen"><div className="loading">Loading…</div></div>

  if (!bundle) {
    return <Login site={site} unlock={unlockPortal} onLogin={b => { setNotice(''); setBundle(b) }} notice={notice} />
  }

  const signOut = async () => {
    await portalApi.logout(); await clearOfflineCopy()
    setBundle(null)
  }
  return <Wiki site={site} bundle={bundle} onLogout={signOut} />
}

// ── Login ─────────────────────────────────────────────────────────────────────

async function unlockPortal(username: string, password: string): Promise<Bundle> {
  await portalApi.login(username, password)
  const bundle = await portalApi.loadBundle()
  if (!bundle) throw new Error('Signed in, but the session didn’t stick. Check that cookies are allowed.')
  return bundle
}

function Login({ site, unlock, onLogin, notice }: {
  site: SiteInfo | null
  unlock: (username: string, password: string) => Promise<Bundle>
  onLogin: (b: Bundle) => void
  notice?: string
}) {
  const [username, setUsername] = useState(localStorage.getItem('lastUser') ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const bundle = await unlock(username.trim(), password)
      localStorage.setItem('lastUser', username.trim())
      onLogin(bundle)
    } catch (err: any) {
      setError(err?.message || 'Incorrect username or password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">{site?.campaign ?? 'Campaign Wiki'}</div>
        <div className="login-sub">Player access</div>
        <input className="field" placeholder="Username" value={username} autoComplete="username"
          onChange={e => setUsername(e.target.value)} autoFocus autoCapitalize="none" autoCorrect="off" />
        <input className="field" type="password" placeholder="Password" value={password} autoComplete="current-password"
          onChange={e => setPassword(e.target.value)} />
        {(error || notice) && <div className="login-error">{error || notice}</div>}
        <button className="login-btn" type="submit" disabled={busy}>{busy ? 'Unlocking…' : 'Enter'}</button>
      </form>
    </div>
  )
}

// ── Wiki ────────────────────────────────────────────────────────────────────────

function Wiki({ site, bundle, onLogout }: {
  site: SiteInfo | null
  bundle: Bundle
  onLogout: () => void
}) {
  const articles = bundle.articles
  const byId = useMemo(() => new Map(articles.map(a => [a.id, a])), [articles])
  const byTitle = useMemo(() => new Map(articles.map(a => [a.title.toLowerCase(), a])), [articles])

  const hasMap = (bundle.maps?.length ?? 0) > 0
  // Land on the player's own character page when it's in their bundle; fall back
  // to the first article otherwise (unlinked player, or PC not shared).
  const pcId = bundle.player.pc_article_id
  const [selectedId, setSelectedId] = useState<number | null>(
    (pcId != null && byId.has(pcId)) ? pcId : (articles[0]?.id ?? null),
  )
  const [search, setSearch] = useState('')
  const [pane, setPane] = useState<'article' | 'graph' | 'map' | 'items' | 'character' | 'rulings' | 'account'>('article')
  const [mapIdx, setMapIdx] = useState(0)
  const hasCharacter = !!bundle.rules?.ruleset
  const rulings = useRulingsSeen(bundle)
  const [typeFilter, setTypeFilter] = useState<string>('all')
  // The "For you" shelf: pages shared with this player alone — dreams, visions,
  // private handouts, their own character.
  const [forYou, setForYou] = useState(false)
  const forYouCount = useMemo(() => articles.filter(a => a.audience === 'you').length, [articles])
  // Default open on desktop, collapsed on phones (so reading starts full-width).
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 700)

  const typesPresent = useMemo(
    () => [...new Set(articles.map(a => a.article_type))].sort((a, b) => a.localeCompare(b)),
    [articles],
  )

  // ── What's new since last login ─────────────────────────────
  // Compare this bundle's {id: hash} against the snapshot from last visit
  // (localStorage, per player). New = newly shared; Updated = the page changed
  // *for this player*; removed pages are silently dropped.
  //
  // The fingerprint is the bundle's content hash, not updated_at: editing a
  // DM-only paragraph bumps updated_at without changing anything the player can
  // see, and flagging that as "Updated" teaches them to ignore the panel.
  //
  // The baseline is only written once the summary has been dismissed. Writing it
  // on mount, as this used to, meant a page refresh silently destroyed the list
  // before it had been read.
  const [changes, setChanges] = useState<{ added: PArticle[]; updated: PArticle[] } | null>(null)
  const [changesDismissed, setChangesDismissed] = useState(false)
  const seenKey = `seen:${bundle.player.username.toLowerCase().trim()}`
  const ran = useRef(false)

  const commitSeen = () => {
    const snap: Record<string, string> = {}
    for (const a of articles) snap[String(a.id)] = a.hash ?? a.updated_at
    try { localStorage.setItem(seenKey, JSON.stringify(snap)) } catch { /* private mode */ }
  }

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    let prev: Record<string, string> = {}
    try { prev = JSON.parse(localStorage.getItem(seenKey) || '{}') } catch { /* private mode */ }
    if (Object.keys(prev).length === 0) { commitSeen(); return } // first visit — baseline only
    const added: PArticle[] = [], updated: PArticle[] = []
    for (const a of articles) {
      const fingerprint = a.hash ?? a.updated_at
      if (!(String(a.id) in prev)) added.push(a)
      else if (prev[String(a.id)] !== fingerprint) updated.push(a)
    }
    if (added.length || updated.length) setChanges({ added, updated })
    else commitSeen()
  }, [])

  const dismissChanges = () => { commitSeen(); setChangesDismissed(true) }

  // Plain text of each article's body, built once and reused, so search reaches
  // the prose and not just titles and tags. Derived from the redacted content
  // already in the bundle — nothing extra is shipped, and a DM-only passage is
  // as unsearchable as it is unreadable.
  const plainText = useMemo(() => {
    const map = new Map<number, string>()
    const walk = (node: any, out: string[]) => {
      if (!node || typeof node !== 'object') return
      if (typeof node.text === 'string') out.push(node.text)
      if (Array.isArray(node.content)) for (const c of node.content) walk(c, out)
    }
    for (const a of articles) {
      const out: string[] = []
      try { walk(JSON.parse(a.content), out) } catch { /* unparseable — title search still works */ }
      map.set(a.id, out.join(' ').toLowerCase())
    }
    return map
  }, [articles])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = typeFilter === 'all' ? articles : articles.filter(a => a.article_type === typeFilter)
    if (forYou) list = list.filter(a => a.audience === 'you')
    if (q) list = list.filter(a =>
      a.title.toLowerCase().includes(q) ||
      a.tags.some(t => t.includes(q)) ||
      (plainText.get(a.id) ?? '').includes(q))
    return [...list].sort((a, b) => a.title.localeCompare(b.title))
  }, [articles, search, typeFilter, forYou, plainText])

  const selected = selectedId != null ? byId.get(selectedId) ?? null : null
  const open = (id: number) => { setSelectedId(id); setPane('article') }
  // Picking an article from the list gets the panel out of the way.
  const openFromList = (id: number) => { open(id); setSidebarOpen(false) }
  const openTitle = (title: string) => {
    const a = byTitle.get(title.toLowerCase())
    if (a) open(a.id)
  }
  // On a phone the panel covers the page, so picking something closes it.
  const closeOnPhone = () => { if (window.innerWidth <= 700) setSidebarOpen(false) }
  const openPane = (p: typeof pane) => { setPane(p); if (p !== 'article' && p !== 'graph') closeOnPhone() }
  const openMap = (i: number) => { setMapIdx(i); setPane('map'); closeOnPhone() }

  // Maps sit at the top of the page list, under their own heading, when no
  // filter would hide them.
  const shownMaps = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!hasMap || typeFilter !== 'all' || forYou) return []
    return (bundle.maps ?? []).map((m, i) => ({ m, i })).filter(({ m }) => !q || m.name.toLowerCase().includes(q))
  }, [bundle.maps, hasMap, search, typeFilter, forYou])

  // The DM's rulings get one row above the maps, under the same filters.
  const showRulings = rulings.rulings.length > 0 && typeFilter === 'all' && !forYou && rulingsMatch(rulings.rulings, search)

  const showChanges = changes && !changesDismissed

  return (
    <div className="app">
      {!sidebarOpen && (
        <button className="sidebar-open-btn" onClick={() => setSidebarOpen(true)} title="Show panel">☰</button>
      )}
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside className={'sidebar' + (sidebarOpen ? '' : ' collapsed')}>
        <div className="side-head">
          <div className="camp-name">{site?.campaign ?? 'Wiki'}</div>
          <div className="side-head-btns">
            <button className={'logout' + (pane === 'account' ? ' on' : '')} title="Account"
              onClick={() => openPane('account')}>⚙</button>
            <button className="logout" onClick={onLogout} title="Log out">⏻</button>
            <button className="collapse-btn" onClick={() => setSidebarOpen(false)} title="Hide panel">«</button>
          </div>
        </div>
        <div className="greeting">Welcome, {bundle.player.display_name || bundle.player.username}</div>
        <div className="pane-switch">
          <button className={pane === 'article' ? 'active' : ''} onClick={() => openPane('article')}>Pages</button>
          <button className={pane === 'graph' ? 'active' : ''} onClick={() => openPane('graph')}>Graph</button>
          <button className={pane === 'items' ? 'active' : ''} onClick={() => openPane('items')}>Items</button>
          {hasCharacter && <button className={pane === 'character' ? 'active' : ''} onClick={() => openPane('character')}>Your build</button>}
        </div>
        <input className="search" placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} />
        {(typesPresent.length > 1 || forYouCount > 0) && (
          <div className="type-filter">
            {forYouCount > 0 && (
              <button className={'tf-chip tf-you' + (forYou ? ' active' : '')} onClick={() => setForYou(!forYou)}
                title="Pages shared with you alone">
                ✦ For you <span className="tf-count">{forYouCount}</span>
              </button>
            )}
            <button className={'tf-chip' + (typeFilter === 'all' ? ' active' : '')} onClick={() => setTypeFilter('all')}>All</button>
            {typesPresent.map(t => {
              const active = typeFilter === t
              const c = colorForType(t)
              return (
                <button key={t} className={'tf-chip' + (active ? ' active' : '')} onClick={() => setTypeFilter(active ? 'all' : t)}
                  style={active ? { color: c, borderColor: c + '99', background: c + '1e' } : undefined}>
                  <span className="tf-dot" style={{ background: c }} /> {labelForType(t)}
                </button>
              )
            })}
          </div>
        )}
        <nav className="article-list">
          {showRulings && <>
            <div className="al-group">From your DM</div>
            <button className={'article-link' + (pane === 'rulings' ? ' active' : '')} onClick={() => openPane('rulings')}>
              <span className="al-dot al-ruling" />
              <span className="al-title">
                Rulings{rulings.unseen > 0 && <span className="al-new" title="Rulings you haven't seen yet"> {rulings.unseen} new</span>}
              </span>
              <span className="al-type">{rulings.rulings.length}</span>
            </button>
          </>}
          {shownMaps.length > 0 && <>
            <div className="al-group">Maps</div>
            {shownMaps.map(({ m, i }) => (
              <button key={`map-${m.id}`} className={'article-link' + (pane === 'map' && mapIdx === i ? ' active' : '')} onClick={() => openMap(i)}>
                <span className="al-dot al-map" />
                <span className="al-title">{m.name}</span>
                <span className="al-type">Map</span>
              </button>
            ))}
          </>}
          {(showRulings || shownMaps.length > 0) && <div className="al-group">Pages</div>}
          {filtered.length === 0 && <div className="empty">No pages.</div>}
          {filtered.map(a => (
            <button key={a.id} className={'article-link' + (a.id === selectedId && pane === 'article' ? ' active' : '')} onClick={() => openFromList(a.id)}>
              <span className="al-dot" style={{ background: colorForType(a.article_type) }} />
              <span className="al-title">{a.title}{a.audience === 'you' && <span className="al-you" title="Shared with you alone"> ✦</span>}</span>
              <span className="al-type" style={{ color: colorForType(a.article_type) }}>{labelForType(a.article_type)}</span>
            </button>
          ))}
        </nav>
        <div className="side-foot">{articles.length} page{articles.length === 1 ? '' : 's'} shared with you</div>
      </aside>

      <main className="content">
        {showChanges && <WhatsNew changes={changes!} onOpen={open} onDismiss={dismissChanges} />}
        {pane === 'account'
          ? <AccountView onLogout={onLogout} showNotes={pcId == null || !byId.has(pcId)} />
          : pane === 'items'
          ? <ItemsView bundle={bundle} onOpen={open} />
          : pane === 'rulings'
          ? <RulingsView rulings={rulings.rulings} seen={rulings.seen} query={search} onSeen={rulings.markSeen} />
          : pane === 'character'
          ? <Suspense fallback={<div className="character"><div className="loading">Loading the rules…</div></div>}>
              <CharacterPage bundle={bundle} name={(pcId != null ? byId.get(pcId)?.title : null) ?? bundle.player.display_name ?? bundle.player.username} />
            </Suspense>
          : pane === 'graph'
          ? <GraphView bundle={bundle} selectedId={selectedId} onOpen={open} />
          : pane === 'map'
            ? <MapView key={mapIdx} bundle={bundle} index={mapIdx} onIndex={setMapIdx} onOpen={open} />
            : selected
              ? <ArticleView article={selected} bundle={bundle} byId={byId} onOpenTitle={openTitle} onOpen={open} />
              : <div className="empty-main">Select a page.</div>}
      </main>
    </div>
  )
}

function WhatsNew({ changes, onOpen, onDismiss }: {
  changes: { added: PArticle[]; updated: PArticle[] }
  onOpen: (id: number) => void
  onDismiss: () => void
}) {
  const chip = (a: PArticle) => (
    <button key={a.id} className="wn-chip" onClick={() => onOpen(a.id)}>{a.title}</button>
  )
  return (
    <div className="whats-new">
      <div className="wn-head">
        <span>Since your last visit</span>
        <button className="wn-close" onClick={onDismiss} title="Dismiss">×</button>
      </div>
      {changes.added.length > 0 && (
        <div className="wn-row"><span className="wn-label wn-new">New</span>{changes.added.map(chip)}</div>
      )}
      {changes.updated.length > 0 && (
        <div className="wn-row"><span className="wn-label wn-upd">Updated</span>{changes.updated.map(chip)}</div>
      )}
    </div>
  )
}

// ── Article ──────────────────────────────────────────────────────────────────────
// Laid out like the article page in DM Forge: the title bar, the banner, the
// text with its stat blocks in the main column, and a side column with the
// portrait, details, timeline, what links here and the tags. On a phone the
// side column splits: portrait and details above the text, links and tags below.

function SectionDivider({ label }: { label: string }) {
  return <div className="sec-div"><span /><b>{label}</b><span /></div>
}

function ArticleView({ article, bundle, byId, onOpenTitle, onOpen }: {
  article: PArticle
  bundle: Bundle
  byId: Map<number, PArticle>
  onOpenTitle: (title: string) => void
  onOpen: (id: number) => void
}) {
  const held = bundle.inventory?.find(i => i.articleId === article.id)
  const ownCharacter = article.id === bundle.player.pc_article_id
  const backlinks = bundle.backlinks[article.id] ?? []
  const c = colorForType(article.article_type)
  const updated = new Date(article.updated_at)
  const tracks = article.infoTracks ?? []
  const milestones = article.milestones ?? []
  const hasTop = !!article.portrait_image || tracks.length > 0 || milestones.length > 0
  return (
    <article className="article">
      <header className="art-bar">
        <h1 className="art-title">{article.title}</h1>
        <div className="art-bar-right">
          {article.audience === 'you' && <span className="you-pill" title="No other player can see this page">✦ Only you</span>}
          <span className="type-pill" style={{ color: c, borderColor: c + '55', background: c + '14' }}>{labelForType(article.article_type)}</span>
        </div>
      </header>
      {article.cover_image
        ? <div className="cover"><img src={article.cover_image} alt="" /></div>
        : <div className="type-bar" style={{ background: c + '55' }} />}

      <div className={'art-cols' + (hasTop ? '' : ' no-top')}>
        <div className="art-main">
          <PlayerContent json={article.content} onWikiLink={onOpenTitle} />

          {article.statblock && <>
            <SectionDivider label="Stat Block" />
            <StatBlock json={article.statblock} />
          </>}

          {(article.itemBlock || held) && <>
            <SectionDivider label="Item Stats" />
            <div className="item-on-page">
              {held && <HeldLine held={held} />}
              {article.itemBlock && <ItemBlock block={article.itemBlock} />}
            </div>
          </>}

          {ownCharacter && <NotesSection />}
        </div>

        {hasTop && (
          <aside className="art-side art-side-top">
            {article.portrait_image && (
              <div className="side-sec side-portrait-sec">
                <div className="side-label">{article.title}</div>
                <img className="side-portrait" src={article.portrait_image} alt="" />
              </div>
            )}
            {tracks.length > 0 && (
              <div className="side-sec">
                <div className="side-label">Details</div>
                <div className="side-pills">
                  {tracks.map(tr => (
                    <span key={tr.label} className="side-pill"><span className="sp-k">{tr.label}: </span>{tr.value}</span>
                  ))}
                </div>
              </div>
            )}
            {milestones.length > 0 && (
              <div className="side-sec">
                <div className="side-label">Timeline</div>
                {milestones.map((m, i) => (
                  <div key={i} className="info-ms"><span className="ms-label">{m.label || 'Milestone'}</span>{m.date && <span className="ms-date">{m.date}</span>}</div>
                ))}
              </div>
            )}
          </aside>
        )}

        <aside className="art-side art-side-bottom">
          {backlinks.length > 0 && (
            <div className="side-sec">
              <div className="side-label">Linked from</div>
              <div className="side-links">
                {backlinks.map(b => {
                  const t = byId.get(b.id)?.article_type
                  const bc = t ? colorForType(t) : 'var(--text-muted)'
                  return (
                    <button key={b.id} className="side-link" onClick={() => (byId.has(b.id) ? onOpen(b.id) : onOpenTitle(b.title))}>
                      <span className="al-dot" style={{ background: bc }} />
                      <span className="side-link-t">{b.title}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {article.tags.length > 0 && (
            <div className="side-sec">
              <div className="side-label">Tags</div>
              <div className="side-tags">{article.tags.map(t => <span key={t} className="tag">#{t}</span>)}</div>
            </div>
          )}
          {!isNaN(updated.getTime()) && (
            <div className="side-sec side-dates">Updated {updated.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
          )}
        </aside>
      </div>
    </article>
  )
}

// ── Account ─────────────────────────────────────────────────────

function AccountView({ onLogout, showNotes }: { onLogout: () => void; showNotes: boolean }) {
  const [me, setMe] = useState<portalApi.Me | null>(null)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [installable, setInstallable] = useState(canInstall())
  const installed = window.matchMedia?.('(display-mode: standalone)').matches ?? false

  useEffect(() => { portalApi.getMe().then(setMe).catch(() => {}) }, [])
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(''); setDone(false)
    if (next.length < 8) { setError('Use at least 8 characters.'); return }
    if (next !== again) { setError('The two new passwords don’t match.'); return }
    setBusy(true)
    try {
      await portalApi.changePassword(current, next)
      setDone(true); setCurrent(''); setNext(''); setAgain('')
      setMe(m => (m ? { ...m, password_set_by: 'player' } : m))
    } catch (err: any) {
      setError(err?.message || 'Could not change your password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="account">
      <h1 className="title">Account</h1>
      {me && (
        <p className="account-line">
          Signed in as <strong>{me.username}</strong>.{' '}
          {me.password_set_by === 'dm' ? 'You’re using the password your DM gave you.' : 'You’ve set your own password.'}
        </p>
      )}

      <form className="account-card" onSubmit={submit}>
        <div className="account-head">Change password</div>
        <input className="field" type="password" placeholder="Current password" autoComplete="current-password"
          value={current} onChange={e => setCurrent(e.target.value)} />
        <input className="field" type="password" placeholder="New password (8 characters or more)" autoComplete="new-password"
          value={next} onChange={e => setNext(e.target.value)} />
        <input className="field" type="password" placeholder="New password again" autoComplete="new-password"
          value={again} onChange={e => setAgain(e.target.value)} />
        {error && <div className="login-error">{error}</div>}
        {done && <div className="account-ok">Password changed. Any other device you were signed in on has been signed out.</div>}
        <button className="login-btn" type="submit" disabled={busy || !current || !next || !again}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </form>

      {/* Notes normally live on the player's character page; without one, here. */}
      {showNotes && <div className="account-card"><NotesSection /></div>}

      <div className="account-card">
        <div className="account-head">This device</div>
        {installed
          ? <p className="account-line">Installed as an app. Your pages open even without a connection.</p>
          : installable
            ? <button className="login-btn" onClick={install}>Install as an app</button>
            : <p className="account-line">To install, open your browser’s menu and choose “Install app” or “Add to Home screen”. Once installed, your pages open even without a connection.</p>}
        <button className="account-signout" onClick={onLogout}>Sign out</button>
      </div>
    </div>
  )
}
