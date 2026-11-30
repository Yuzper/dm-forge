import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { Bundle, SiteInfo, PArticle, EncryptedBundle } from './types'
import { bundleFileName, decryptBundle } from './crypto'
import * as portalApi from './portal'
import { setupPwa, canInstall, install, onInstallChange, clearOfflineCopy } from './pwa'
import PlayerContent from '../../shared/PlayerContent'
import GraphView from './GraphView'
import MapView from './MapView'
import StatBlock from './StatBlock'
import { ItemsView, ItemBlock, HeldLine } from './Items'
import NotesSection from './NotesSection'

// The character builder carries the rules data (~700 KB), so it loads only when opened.
const CharacterPage = lazy(() => import('./character/CharacterPage'))
import { colorForType, labelForType } from './articleTypes'

// Two ways in, one app. The static export (GitHub Pages) ships encrypted
// bundles that are unlocked in the browser; the portal server signs the player
// in and hands over their own bundle. site.json says which one this is.
export default function App() {
  const [site, setSite] = useState<SiteInfo | null | undefined>(undefined) // undefined = loading
  const [bundle, setBundle] = useState<Bundle | null>(null)
  const [checking, setChecking] = useState(true)
  const [notice, setNotice] = useState('')
  const portal = site?.mode === 'portal'

  useEffect(() => {
    fetch('site.json').then(r => (r.ok ? r.json() : null)).then(setSite).catch(() => setSite(null))
  }, [])

  // On the portal, a player who signed in before is still signed in (cookie),
  // so try their bundle before showing the login form.
  useEffect(() => {
    if (site === undefined) return
    if (!portal) { setChecking(false); return }
    setupPwa()
    portalApi.loadBundle()
      .then(b => { if (b) setBundle(b) })
      .catch((err: Error) => setNotice(err.message))
      .finally(() => setChecking(false))
  }, [site])

  if (site === undefined || checking) return <div className="login-screen"><div className="loading">Loading…</div></div>

  if (!bundle) {
    const unlock = portal ? unlockPortal : (u: string, p: string) => unlockStatic(site, u, p)
    return <Login site={site} unlock={unlock} onLogin={b => { setNotice(''); setBundle(b) }} notice={notice} />
  }

  const signOut = async () => {
    if (portal) { await portalApi.logout(); await clearOfflineCopy() }
    setBundle(null)
  }
  return <Wiki site={site} bundle={bundle} portal={portal} onLogout={signOut} />
}

// ── Login ─────────────────────────────────────────────────────────────────────

async function unlockStatic(site: SiteInfo | null, username: string, password: string): Promise<Bundle> {
  if (!site?.kdf) throw new Error('Site data is still loading — try again.')
  try {
    const file = await bundleFileName(username)
    const res = await fetch(`data/${file}`)
    if (!res.ok) throw new Error('not found')
    const enc = (await res.json()) as EncryptedBundle
    return JSON.parse(await decryptBundle(enc, password, site.kdf.iterations)) as Bundle
  } catch {
    throw new Error('Incorrect username or password.')
  }
}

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

function Wiki({ site, bundle, portal, onLogout }: {
  site: SiteInfo | null
  bundle: Bundle
  portal: boolean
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
  const [pane, setPane] = useState<'article' | 'graph' | 'map' | 'items' | 'character' | 'account'>('article')
  const hasCharacter = portal && !!bundle.rules?.ruleset
  const hasItems = (bundle.inventory?.length ?? 0) > 0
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
            {portal && (
              <button className={'logout' + (pane === 'account' ? ' on' : '')} title="Account"
                onClick={() => { setPane('account'); if (window.innerWidth <= 700) setSidebarOpen(false) }}>⚙</button>
            )}
            <button className="logout" onClick={onLogout} title="Log out">⏻</button>
            <button className="collapse-btn" onClick={() => setSidebarOpen(false)} title="Hide panel">«</button>
          </div>
        </div>
        <div className="greeting">Welcome, {bundle.player.display_name || bundle.player.username}</div>
        <div className="pane-switch">
          <button className={pane === 'article' ? 'active' : ''} onClick={() => setPane('article')}>Pages</button>
          <button className={pane === 'graph' ? 'active' : ''} onClick={() => setPane('graph')}>Graph</button>
          {hasMap && <button className={pane === 'map' ? 'active' : ''} onClick={() => setPane('map')}>Map</button>}
          {hasItems && <button className={pane === 'items' ? 'active' : ''} onClick={() => { setPane('items'); if (window.innerWidth <= 700) setSidebarOpen(false) }}>Items</button>}
          {hasCharacter && <button className={pane === 'character' ? 'active' : ''} onClick={() => { setPane('character'); if (window.innerWidth <= 700) setSidebarOpen(false) }}>Character</button>}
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
          : pane === 'character'
          ? <Suspense fallback={<div className="character"><div className="loading">Loading the rules…</div></div>}>
              <CharacterPage bundle={bundle} name={(pcId != null ? byId.get(pcId)?.title : null) ?? bundle.player.display_name ?? bundle.player.username} />
            </Suspense>
          : pane === 'graph'
          ? <GraphView bundle={bundle} selectedId={selectedId} onOpen={open} />
          : pane === 'map'
            ? <MapView bundle={bundle} onOpen={open} />
            : selected
              ? <ArticleView article={selected} bundle={bundle} portal={portal} onOpenTitle={openTitle} />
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

function ArticleView({ article, bundle, portal, onOpenTitle }: {
  article: PArticle
  bundle: Bundle
  portal: boolean
  onOpenTitle: (title: string) => void
}) {
  const held = bundle.inventory?.find(i => i.articleId === article.id)
  const ownCharacter = portal && article.id === bundle.player.pc_article_id
  const backlinks = bundle.backlinks[article.id] ?? []
  const c = colorForType(article.article_type)
  const updated = new Date(article.updated_at)
  return (
    <article className="article">
      {article.cover_image
        ? <div className="cover"><img src={article.cover_image} alt="" /></div>
        : <div className="type-bar" style={{ background: c + '55' }} />}
      <div className="article-body">
        <div className="article-head">
          {article.portrait_image && <img className="portrait" src={article.portrait_image} alt="" style={{ borderColor: c + '66' }} />}
          <div>
            <span className="type-pill" style={{ color: c, borderColor: c + '55', background: c + '14' }}>{labelForType(article.article_type)}</span>
            {article.audience === 'you' && <span className="you-pill" title="No other player can see this page">✦ Only you</span>}
            <h1 className="title">{article.title}</h1>
            {!isNaN(updated.getTime()) && (
              <div className="updated">Updated {updated.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
            )}
          </div>
        </div>

        {article.tags.length > 0 && (
          <div className="tags">{article.tags.map(t => <span key={t} className="tag">#{t}</span>)}</div>
        )}

        {((article.infoTracks?.length ?? 0) > 0 || (article.milestones?.length ?? 0) > 0) && (
          <div className="infobox">
            {article.infoTracks?.map(tr => (
              <div key={tr.label} className="info-row"><span className="info-label">{tr.label}</span><span className="info-value">{tr.value}</span></div>
            ))}
            {(article.milestones?.length ?? 0) > 0 && (
              <div className="info-timeline">
                <div className="info-label">Timeline</div>
                {article.milestones!.map((m, i) => (
                  <div key={i} className="info-ms"><span className="ms-label">{m.label || 'Milestone'}</span>{m.date && <span className="ms-date">{m.date}</span>}</div>
                ))}
              </div>
            )}
          </div>
        )}

        <PlayerContent json={article.content} onWikiLink={onOpenTitle} />

        {article.statblock && <StatBlock json={article.statblock} />}

        {(article.itemBlock || held) && (
          <div className="item-on-page">
            {held && <HeldLine held={held} />}
            {article.itemBlock && <ItemBlock block={article.itemBlock} />}
          </div>
        )}

        {ownCharacter && <NotesSection />}

        {backlinks.length > 0 && (
          <div className="backlinks">
            <div className="backlinks-head">Referenced by</div>
            {backlinks.map(b => (
              <button key={b.id} className="backlink" onClick={() => onOpenTitle(b.title)}>{b.title}</button>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

// ── Account (portal only) ─────────────────────────────────────────────────────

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
