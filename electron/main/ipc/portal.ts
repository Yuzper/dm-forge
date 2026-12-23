// path: electron/main/ipc/portal.ts
// The player portal: DM Forge's side of it. Talks to the portal server's DM API
// (tailnet only), never to the player-facing side.
//
// What a push does, in order:
//   1. roster   — accounts for every player; a password travels only for an
//                 account the server doesn't have yet (docs/player-portal-plan.md §4.7)
//   2. images   — only those some bundle references, only when changed
//   3. web app  — the viewer build this DM Forge ships with
//   4. bundles  — one projected bundle per player, built by the same code as
//                 preview-as-player
//   5. notes    — the players' own notes and builds come back down (also on
//                 "Sync"); a newly saved build is written onto the player's
//                 character page (pcSheets.ts)
// The server never decides visibility. It stores what this sends and hands each
// player their own bundle and the images listed in it.
import { app, ipcMain } from 'electron'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import log from 'electron-log'
import { db } from '../db'
import { projectPlayers, viewerDistPath } from './publish'
import { syncPcSheets, type SyncedSheet } from '../pcSheets'

const BUNDLE_FORMAT = 3

// ── Settings ──────────────────────────────────────────────────────────────────
// Kept in their own file in userData, not the campaign database: the token is a
// secret, and the database travels in backups and exports.

interface PortalEntry { url: string; token: string }

const configFile = () => path.join(app.getPath('userData'), 'portal.json')

function readConfig(): Record<string, PortalEntry> {
  try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')) } catch { return {} }
}

function writeConfig(cfg: Record<string, PortalEntry>) {
  fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2), { mode: 0o600 })
}

function campaignRow(campaignId: number): { id: number; uuid: string; name: string } {
  const c = db.prepare('SELECT id, uuid, name FROM campaigns WHERE id = ?').get(campaignId) as any
  if (!c) throw new PortalError('Campaign not found.')
  if (!c.uuid) throw new PortalError('This campaign has no id yet. Restart DM Forge and try again.')
  return c
}

function entryFor(campaignId: number) {
  const campaign = campaignRow(campaignId)
  const entry = readConfig()[campaign.uuid]
  if (!entry?.url || !entry?.token) {
    throw new PortalError('Set the portal address and DM token first.')
  }
  return { campaign, entry }
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

class PortalError extends Error {}

// The DM token goes in every request, so it must never cross the network in
// the clear. tailscale serve gives https; plain http is only for a server on
// this machine (portal-server/dev.py).
function baseUrl(raw: string): URL {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new PortalError('That is not a valid address.') }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new PortalError('Use the https:// address from tailscale serve (plain http only works for localhost).')
  }
  if (!u.pathname.endsWith('/')) u.pathname += '/'
  return u
}

async function call(
  entry: PortalEntry, method: string, route: string,
  body?: unknown, opts: { raw?: boolean; timeoutMs?: number } = {},
): Promise<any> {
  const url = new URL(route, baseUrl(entry.url))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000)
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${entry.token}`,
        ...(body !== undefined && !opts.raw ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.raw ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body: body === undefined ? undefined : opts.raw ? toArrayBuffer(body as Buffer) : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (err: any) {
    throw new PortalError(err?.name === 'AbortError'
      ? `The portal at ${url.host} took too long to answer.`
      : `Couldn't reach the portal at ${url.host}. Is Tailscale connected, and is the server running?`)
  } finally {
    clearTimeout(timer)
  }
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  if (res.status === 401) throw new PortalError('The DM token doesn’t match the one on the server.')
  if (!res.ok) {
    const msg = data?.error || data?.detail || `${res.status} ${res.statusText}`
    throw new PortalError(typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return data
}

// fetch's body types want a plain ArrayBuffer, not a Node Buffer view.
function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

// Every file of the viewer build as relative path → base64.
function readSite(dir: string): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(r)
      else files[r] = fs.readFileSync(path.join(dir, r)).toString('base64')
    }
  }
  walk('')
  return files
}

// Fetch every player's notes and keep a local copy, so they show on the PC page
// without the server (or Tailscale) being reachable. The server already
// sanitised them; this stores them as they came.
async function pullNotes(campaignId: number, entry: PortalEntry) {
  const res = await call(entry, 'GET', 'dm/notes')
  const ours = new Set<number>(
    (db.prepare('SELECT id FROM players WHERE campaign_id = ?').all(campaignId) as { id: number }[]).map(p => p.id))
  const existing = new Map<number, number>(
    (db.prepare('SELECT player_id, version FROM player_notes').all() as { player_id: number; version: number }[])
      .map(r => [r.player_id, r.version]))
  const upsert = db.prepare(`
    INSERT INTO player_notes (player_id, content, version, updated_at, pulled_at)
    VALUES (@player_id, @content, @version, @updated_at, datetime('now'))
    ON CONFLICT(player_id) DO UPDATE SET content = excluded.content, version = excluded.version,
      updated_at = excluded.updated_at, pulled_at = excluded.pulled_at
  `)
  let count = 0, changed = 0
  const tx = db.transaction((rows: any[]) => {
    for (const n of rows) {
      if (!ours.has(n.player_id) || !n.doc) continue
      count++
      if (existing.get(n.player_id) !== n.version) changed++
      upsert.run({ player_id: n.player_id, content: JSON.stringify(n.doc), version: n.version, updated_at: n.updated_at })
    }
  })
  tx(res.notes ?? [])

  // Builds the same way: a local copy for the character page, checked there by
  // the rules engine (so a build that dodged the player app's checks still
  // shows its problems to the DM).
  const builds = await call(entry, 'GET', 'dm/builds')
  const existingBuilds = new Map<number, number>(
    (db.prepare('SELECT player_id, version FROM player_builds').all() as { player_id: number; version: number }[])
      .map(r => [r.player_id, r.version]))
  const upsertBuild = db.prepare(`
    INSERT INTO player_builds (player_id, build, version, updated_at, comments, pulled_at)
    VALUES (@player_id, @build, @version, @updated_at, @comments, datetime('now'))
    ON CONFLICT(player_id) DO UPDATE SET build = excluded.build, version = excluded.version,
      updated_at = excluded.updated_at, comments = excluded.comments, pulled_at = excluded.pulled_at
  `)
  let buildCount = 0, buildsChanged = 0
  db.transaction((rows: any[]) => {
    for (const b of rows) {
      if (!ours.has(b.player_id) || !b.build) continue
      buildCount++
      if (existingBuilds.get(b.player_id) !== b.version) buildsChanged++
      upsertBuild.run({
        player_id: b.player_id, build: JSON.stringify(b.build), version: b.version, updated_at: b.updated_at,
        comments: JSON.stringify(b.comments ?? []),
      })
    }
  })(builds.builds ?? [])

  // Every build saved since the last copy goes onto its player-character page.
  // A failure here mustn't lose the pull that already landed.
  let sheets: SyncedSheet[] = []
  try { sheets = syncPcSheets(campaignId) } catch (err: any) { log.error(`Portal: copying builds to PC pages failed: ${err?.stack ?? err}`) }

  return { notes: count, changed, builds: buildCount, buildsChanged, sheets }
}

const fail = (err: any) => {
  if (!(err instanceof PortalError)) log.error(`Portal: ${err?.stack ?? err}`)
  return { success: false, error: err?.message ?? String(err) }
}

// ── IPC ───────────────────────────────────────────────────────────────────────

export function registerPortalIPC() {
  // The token never goes back to the renderer; it only learns one is saved.
  ipcMain.handle('portal:get-config', (_e, campaignId: number) => {
    try {
      const campaign = campaignRow(campaignId)
      const entry = readConfig()[campaign.uuid]
      return { url: entry?.url ?? '', hasToken: !!entry?.token }
    } catch {
      return { url: '', hasToken: false }
    }
  })

  ipcMain.handle('portal:set-config', (_e, campaignId: number, data: { url: string; token?: string }) => {
    try {
      const campaign = campaignRow(campaignId)
      const url = (data.url ?? '').trim()
      if (url) baseUrl(url) // validate before saving
      const cfg = readConfig()
      const prev = cfg[campaign.uuid]
      const token = data.token?.trim() ? data.token.trim() : prev?.token ?? ''
      if (!url && !token) delete cfg[campaign.uuid]
      else cfg[campaign.uuid] = { url, token }
      writeConfig(cfg)
      return { success: true, url, hasToken: !!token }
    } catch (err: any) {
      return fail(err)
    }
  })

  ipcMain.handle('portal:status', async (_e, campaignId: number) => {
    try {
      const { entry } = entryFor(campaignId)
      return { success: true, status: await call(entry, 'GET', 'dm/status') }
    } catch (err: any) {
      return fail(err)
    }
  })

  // Sets the server's password back to the one DM Forge has for this player
  // and signs them out everywhere. For a forgotten password — the only time a
  // password is sent for an account that already exists.
  ipcMain.handle('portal:reset-password', async (_e, campaignId: number, playerId: number) => {
    try {
      const { entry } = entryFor(campaignId)
      const player = db.prepare('SELECT password FROM players WHERE id = ? AND campaign_id = ?')
        .get(playerId, campaignId) as any
      if (!player) throw new PortalError('Player not found.')
      if (!player.password) throw new PortalError('Type a password for this player first.')
      const status = await call(entry, 'POST', `dm/players/${playerId}/password`, { password: player.password })
      return { success: true, status }
    } catch (err: any) {
      return fail(err)
    }
  })

  // Comments on a player's build: the DM only comments, the player edits.
  // Sent straight to the server (players see them at once), with the local
  // copy updated from the server's answer.
  const saveComments = (playerId: number, comments: unknown) =>
    db.prepare('UPDATE player_builds SET comments = ? WHERE player_id = ?').run(JSON.stringify(comments ?? []), playerId)

  ipcMain.handle('portal:add-comment', async (_e, campaignId: number, playerId: number, text: string) => {
    try {
      const { entry } = entryFor(campaignId)
      const res = await call(entry, 'POST', `dm/builds/${playerId}/comments`, { text })
      saveComments(playerId, res.comments)
      return { success: true, comments: res.comments }
    } catch (err: any) {
      return fail(err)
    }
  })

  ipcMain.handle('portal:delete-comment', async (_e, campaignId: number, playerId: number, commentId: number) => {
    try {
      const { entry } = entryFor(campaignId)
      const res = await call(entry, 'DELETE', `dm/builds/${playerId}/comments/${commentId}`)
      saveComments(playerId, res.comments)
      return { success: true, comments: res.comments }
    } catch (err: any) {
      return fail(err)
    }
  })

  // Players' notes, server → DM Forge. Also runs at the end of every push.
  ipcMain.handle('portal:pull', async (_e, campaignId: number) => {
    try {
      const { entry } = entryFor(campaignId)
      return { success: true, ...(await pullNotes(campaignId, entry)) }
    } catch (err: any) {
      return fail(err)
    }
  })

  ipcMain.handle('portal:push', async (_e, campaignId: number) => {
    try {
      const { campaign, entry } = entryFor(campaignId)
      const players = db.prepare('SELECT * FROM players WHERE campaign_id = ? ORDER BY id').all(campaignId) as any[]
      if (players.length === 0) throw new PortalError('No players defined — add players first.')
      const warnings: string[] = []
      const nameOf = new Map<number, string>(players.map(p => [p.id, p.display_name || p.username]))

      // 1. Roster. Any account the server has, disabled ones included, keeps its
      //    password: a re-added player gets their old login back.
      const before = await call(entry, 'GET', 'dm/status')
      const known = new Set<number>((before.accounts ?? []).map((a: any) => a.player_id))
      const synced = await call(entry, 'PUT', 'dm/players', {
        campaign: { uuid: campaign.uuid, name: campaign.name },
        players: players.map(p => ({
          player_id: p.id,
          username: p.username,
          display_name: p.display_name || '',
          ...(known.has(p.id) ? {} : { password: p.password || '' }),
        })),
      })
      for (const r of synced.results ?? []) {
        if (r.error) warnings.push(`${nameOf.get(r.player_id) ?? r.player_id}: ${r.error}`)
      }
      const active = new Set<number>(
        (synced.accounts ?? []).filter((a: any) => !a.disabled).map((a: any) => a.player_id))

      // 2. Project, for players who have an account.
      const projected = projectPlayers(campaignId, players).filter(p => active.has(p.player.id))
      const union = new Map<string, string>()
      for (const p of projected) for (const [base, src] of p.images) union.set(base, src)

      // 3. Images, skipping any the server already has byte for byte.
      const remote: Record<string, string> = (await call(entry, 'GET', 'dm/images')).images ?? {}
      let uploaded = 0, uploadedBytes = 0
      for (const [name, file] of union) {
        const sha = await sha256File(file)
        if (remote[name] === sha) continue
        const data = await fs.promises.readFile(file)
        await call(entry, 'PUT', `dm/images/${encodeURIComponent(name)}?sha256=${sha}`, data,
          { raw: true, timeoutMs: 180_000 })
        uploaded++; uploadedBytes += data.length
      }

      // 4. The web app, before the bundles, so the new format never meets an
      //    old app that can't read it.
      const site = viewerDistPath()
      if (fs.existsSync(path.join(site, 'index.html'))) {
        await call(entry, 'PUT', 'dm/site', { files: readSite(site) }, { timeoutMs: 120_000 })
      } else {
        warnings.push('The player web app isn’t built — run "npm run build:viewer". Content was sent, but players get the old app (or none).')
      }

      // 5. Bundles — all at once; the server drops anyone left out.
      const result = await call(entry, 'PUT', 'dm/bundles', {
        campaign_uuid: campaign.uuid,
        format: BUNDLE_FORMAT,
        bundles: projected.map(p => ({
          player_id: p.player.id,
          bundle: p.bundle,
          images: [...p.images.keys()],
        })),
      }, { timeoutMs: 120_000 })

      for (const p of projected) {
        if (p.bundle.articles.length === 0) {
          warnings.push(`${nameOf.get(p.player.id)} can see nothing yet — share a page with them or the party.`)
        }
      }

      // 6. While we're connected, bring the players' notes down too. A failure
      //    here doesn't undo a push that already landed.
      let pulled: Awaited<ReturnType<typeof pullNotes>> = { notes: 0, changed: 0, builds: 0, buildsChanged: 0, sheets: [] }
      try { pulled = await pullNotes(campaignId, entry) } catch (err: any) {
        warnings.push(`Pushed, but fetching the players' notes and builds failed: ${err?.message ?? err}`)
      }

      return {
        success: true,
        notes: pulled,
        stats: {
          players: result.stored,
          articles: projected.reduce((n, p) => n + p.bundle.articles.length, 0),
          images: union.size,
          imagesUploaded: uploaded,
          uploadedBytes,
          imagesRemoved: result.images_removed ?? 0,
        },
        warnings,
        status: result,
      }
    } catch (err: any) {
      return fail(err)
    }
  })
}
