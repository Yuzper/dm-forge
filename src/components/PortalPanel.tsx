// path: src/components/PortalPanel.tsx
// The Portal half of the Players tab's Publish card: where DM Forge pushes to
// the player portal server, and what each player's account looks like there.
//
// Accounts are created from the usernames and passwords in the rows above. After
// that the server owns the password: a push never sends it again, and a player
// may change it. "Reset password" is the one way to set it from here.
import { useEffect, useState } from 'react'
import { Loader2, RefreshCw, KeyRound, CloudUpload, CloudDownload, Eye, Server, X } from 'lucide-react'
import type { Player, PortalStatus, PortalPushResult, PortalPullResult } from '../types'
import { pullPortal, pushPortal } from '../utils/portalSync'

const MUTED = 'var(--text-muted)'
const DANGER = 'var(--danger, #c0432f)'

function ago(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const t = new Date(iso).getTime()
  if (isNaN(t)) return 'never'
  const mins = Math.round((Date.now() - t) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

// `sheets`: character pages whose stat block was just rewritten from a build.
function notesLine(changed: number, builds = 0, sheets = 0): string {
  const parts = [changed ? `${changed} with new notes` : '', builds ? `${builds} with changed builds` : ''].filter(Boolean)
  const head = parts.length ? `${parts.join(', ')} — see their character pages.` : ''
  const tail = sheets ? `${sheets} character stat block${sheets === 1 ? '' : 's'} updated from the build${sheets === 1 ? '' : 's'}.` : ''
  return [head, tail].filter(Boolean).join(' ')
}

function kb(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export default function PortalPanel({ campaignId, players, onPreview, autoPull }: {
  campaignId: number
  players: Player[]
  onPreview: () => void
  // The sync the Players tab runs when it opens (PlayersPage).
  autoPull?: { pulling: boolean; result: PortalPullResult | null }
}) {
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [configError, setConfigError] = useState('')

  const [status, setStatus] = useState<PortalStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [checking, setChecking] = useState(false)

  const [pushing, setPushing] = useState(false)
  const [pushResult, setPushResult] = useState<PortalPushResult | null>(null)
  const [pulling, setPulling] = useState(false)
  const [pullResult, setPullResult] = useState<PortalPullResult | null>(null)

  const [confirmReset, setConfirmReset] = useState<number | null>(null)
  const [resetting, setResetting] = useState<number | null>(null)
  const [resetNote, setResetNote] = useState<{ playerId: number; ok: boolean; text: string } | null>(null)

  const refresh = async () => {
    setChecking(true); setStatusError('')
    try {
      const r = await window.api.portalStatus(campaignId)
      if (r.success && r.status) setStatus(r.status)
      else { setStatus(null); setStatusError(r.error ?? 'Could not read the portal.') }
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    window.api.getPortalConfig(campaignId).then(cfg => {
      setUrl(cfg.url); setHasToken(cfg.hasToken)
      const ready = !!cfg.url && cfg.hasToken
      setConfigured(ready)
      if (ready) refresh()
    })
  }, [campaignId])

  const save = async () => {
    setConfigError('')
    const r = await window.api.setPortalConfig(campaignId, { url, token })
    if (!r.success) { setConfigError(r.error ?? 'Could not save.'); return }
    setToken(''); setHasToken(!!r.hasToken)
    const ready = !!r.url && !!r.hasToken
    setConfigured(ready)
    if (ready) refresh()
  }

  // Players' notes, server -> DM Forge. Push does this too, at the end.
  const pull = async () => {
    setPulling(true); setPullResult(null); setPushResult(null)
    try {
      setPullResult(await pullPortal(campaignId))
    } finally {
      setPulling(false)
    }
  }

  const push = async () => {
    setPushing(true); setPushResult(null); setPullResult(null)
    try {
      const r = await pushPortal(campaignId)
      setPushResult(r)
      if (r.status) setStatus(r.status)
      if (r.success) setStatusError('')
    } finally {
      setPushing(false)
    }
  }

  const reset = async (playerId: number) => {
    setResetting(playerId); setResetNote(null)
    try {
      const r = await window.api.resetPortalPassword(campaignId, playerId)
      if (r.success && r.status) setStatus(r.status)
      setResetNote({ playerId, ok: r.success, text: r.success ? 'Password reset; they’ve been signed out.' : (r.error ?? 'Reset failed.') })
    } finally {
      setResetting(null); setConfirmReset(null)
    }
  }

  const accountFor = (playerId: number) => status?.accounts.find(a => a.player_id === playerId)

  return (
    <div>
      {/* Connection */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <Server size={12} style={{ color: MUTED, flexShrink: 0 }} />
        <input className="input" value={url} placeholder="https://your-node.your-tailnet.ts.net:9443"
          onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save() }}
          title="The DM address of the portal server (the tailscale serve one, not the address players use)"
          style={{ height: 28, fontSize: 11, flex: 2, minWidth: 220 }} />
        <input className="input" type="password" value={token} autoComplete="off"
          placeholder={hasToken ? 'Token saved — paste to replace' : 'DM token'}
          onChange={e => setToken(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save() }}
          style={{ height: 28, fontSize: 11, flex: 1, minWidth: 150 }} />
        <button className="btn btn-sm btn-ghost" onClick={save}>Save</button>
      </div>
      {configError && <div style={{ fontSize: 11, color: DANGER, marginBottom: 6 }}>{configError}</div>}

      {/* Where it stands */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, color: MUTED, marginBottom: 10, minHeight: 20 }}>
        {!configured
          ? <span>Paste the portal’s DM address and the token from its <code>.env</code>, then Save.</span>
          : checking
            ? <><Loader2 size={12} className="spin" /> Checking the portal…</>
            : statusError
              ? <span style={{ color: DANGER }}>{statusError}</span>
              : status && <span>
                  {status.campaign
                    ? <>Serving <strong style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{status.campaign.name}</strong>. </>
                    : <>Connected; nothing pushed yet. </>}
                  {status.public_url && <>Players open <strong style={{ color: 'var(--text-secondary)', fontWeight: 500, userSelect: 'text' }}>{status.public_url}</strong>. </>}
                  {status.published_at && <>Last push {ago(status.published_at)}.</>}
                </span>}
        {configured && !checking && (
          <button className="btn btn-sm btn-ghost" onClick={refresh} title="Check again" style={{ marginLeft: 'auto', padding: '2px 6px' }}>
            <RefreshCw size={11} />
          </button>
        )}
      </div>

      {/* Accounts */}
      {configured && status && players.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr 1fr auto', gap: 8, fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED, paddingBottom: 4 }}>
            <span>Player</span><span>Portal account</span><span>Last login</span><span />
          </div>
          {players.map(p => {
            const acc = accountFor(p.id)
            const state = !acc
              ? <span style={{ color: MUTED }}>Created on the next push</span>
              : acc.disabled
                ? <span style={{ color: MUTED }}>Disabled</span>
                : acc.password_set_by === 'player'
                  ? <span style={{ color: 'var(--gold)' }} title={`Changed ${ago(acc.password_changed_at)}. The password above no longer works for them.`}>Changed by player</span>
                  : <span>Uses the password above</span>
            const note = resetNote?.playerId === p.id ? resetNote : null
            return (
              <div key={p.id} style={{ borderBottom: '1px solid var(--border)', padding: '5px 0' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr 1fr auto', gap: 8, alignItems: 'center', fontSize: 12 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.display_name || p.username}
                    {acc && acc.username !== p.username && <span style={{ color: MUTED }}> (renamed on next push)</span>}
                  </span>
                  <span style={{ fontSize: 11 }}>{state}</span>
                  <span style={{ fontSize: 11, color: MUTED }}>{acc ? ago(acc.last_login_at) : '—'}</span>
                  {acc && !acc.disabled ? (
                    confirmReset === p.id ? (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button className="btn btn-sm" onClick={() => reset(p.id)} disabled={resetting === p.id || !p.password}
                          style={{ background: DANGER, color: '#fff' }}>
                          {resetting === p.id ? <Loader2 size={12} className="spin" /> : 'Reset'}
                        </button>
                        <button className="btn btn-sm btn-ghost" onClick={() => setConfirmReset(null)}><X size={12} /></button>
                      </div>
                    ) : (
                      <button className="btn btn-sm btn-ghost" onClick={() => { setConfirmReset(p.id); setResetNote(null) }}
                        title="Set their portal password back to the one in the row above and sign them out everywhere">
                        <KeyRound size={12} /> Reset password
                      </button>
                    )
                  ) : <span />}
                </div>
                {confirmReset === p.id && (
                  <div style={{ fontSize: 10.5, color: MUTED, marginTop: 4 }}>
                    {p.password
                      ? <>Their password becomes <strong style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{p.password}</strong> again and every device they’re signed in on is signed out.</>
                      : 'Type a password for them in the row above first.'}
                  </div>
                )}
                {note && <div style={{ fontSize: 10.5, marginTop: 4, color: note.ok ? 'var(--gold)' : DANGER }}>{note.text}</div>}
              </div>
            )
          })}
        </div>
      )}

      {/* Push */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 11, color: MUTED, flex: 1, minWidth: 200 }}>
          {pushResult?.success && pushResult.stats
            ? <span style={{ color: 'var(--gold)' }}>
                Pushed to {pushResult.stats.players} player{pushResult.stats.players === 1 ? '' : 's'}: {pushResult.stats.articles} page{pushResult.stats.articles === 1 ? '' : 's'}, {pushResult.stats.images} image{pushResult.stats.images === 1 ? '' : 's'}
                {pushResult.stats.imagesUploaded > 0 && ` (${pushResult.stats.imagesUploaded} uploaded, ${kb(pushResult.stats.uploadedBytes)})`}.
                {' '}Players see it the next time they open the portal.
                {((pushResult.notes?.changed ?? 0) + (pushResult.notes?.buildsChanged ?? 0) + (pushResult.notes?.sheets?.length ?? 0)) > 0 && ` ${notesLine(pushResult.notes!.changed, pushResult.notes!.buildsChanged, pushResult.notes!.sheets?.length)}`}
              </span>
            : pushResult?.error
              ? <span style={{ color: DANGER }}>{pushResult.error}</span>
              : pullResult?.success
                ? <span style={{ color: 'var(--gold)' }}>
                    {(pullResult.notes || pullResult.builds)
                      ? `Fetched ${pullResult.notes ?? 0} player note${pullResult.notes === 1 ? '' : 's'} and ${pullResult.builds ?? 0} build${pullResult.builds === 1 ? '' : 's'}. ${notesLine(pullResult.changed ?? 0, pullResult.buildsChanged ?? 0, pullResult.sheets?.length) || 'Nothing new.'}`
                      : 'No player has written notes or saved a build yet.'}
                  </span>
                : pullResult?.error
                  ? <span style={{ color: DANGER }}>{pullResult.error}</span>
                  : autoPull?.pulling
                    ? <span><Loader2 size={11} className="spin" style={{ verticalAlign: -1 }} /> Fetching the players’ builds and notes…</span>
                    : autoPull?.result?.success
                      ? <span style={{ color: 'var(--gold)' }}>
                          {(autoPull.result.notes || autoPull.result.builds)
                            ? `Synced when you opened this page: ${autoPull.result.builds ?? 0} build${autoPull.result.builds === 1 ? '' : 's'}, ${autoPull.result.notes ?? 0} note${autoPull.result.notes === 1 ? '' : 's'}. ${notesLine(autoPull.result.changed ?? 0, autoPull.result.buildsChanged ?? 0, autoPull.result.sheets?.length) || 'Nothing new.'}`
                            : 'Synced when you opened this page: no player has saved a build or notes yet.'}
                        </span>
                      : autoPull?.result?.error
                        ? <span>Couldn’t sync when you opened this page ({autoPull.result.error}). Sync tries again.</span>
                        : 'Sends each player only what they may see. Nothing reaches players until you push.'}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-sm btn-ghost" onClick={onPreview} disabled={players.length === 0}
            title="See exactly what one player will get, without pushing">
            <Eye size={13} /> Preview as player
          </button>
          <button className="btn btn-sm btn-ghost" onClick={pull} disabled={pulling || pushing || !configured}
            title="Fetch the players' notes and character builds now (DM Forge also does this about once a minute). New builds go onto their character pages' stat blocks.">
            {pulling ? <Loader2 size={13} className="spin" /> : <CloudDownload size={13} />} Sync
          </button>
          <button className="btn btn-sm" onClick={push} disabled={pushing || !configured || players.length === 0}
            style={configured ? { borderColor: 'var(--gold-dim)', color: 'var(--gold)' } : undefined}>
            {pushing
              ? <><Loader2 size={13} className="spin" /> Pushing…</>
              : <><CloudUpload size={13} /> Push to portal</>}
          </button>
        </div>
      </div>

      {pushResult?.warnings && pushResult.warnings.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 11, color: MUTED }}>
          {pushResult.warnings.map((w, i) => <li key={i}>{w}</li>)}
        </ul>
      )}
    </div>
  )
}
