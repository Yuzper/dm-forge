// Talking to the portal server (portal-server/app/player_app.py). Only used when
// site.json says mode: 'portal'; the static export never calls any of this.
// The session is an HttpOnly cookie, so nothing here ever sees a token.
import type { Bundle } from './types'

export class PortalError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { credentials: 'same-origin', ...init })
  } catch {
    throw new PortalError('You’re offline, and there’s no saved copy on this device yet.', 0)
  }
}

async function failure(res: Response, fallback: string): Promise<PortalError> {
  let msg = fallback
  try {
    const data = await res.json()
    msg = data?.error || data?.detail || fallback
  } catch { /* not JSON */ }
  return new PortalError(msg, res.status)
}

const postJson = (path: string, body: unknown) => request(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// The signed-in player's bundle; null when not signed in. Offline, the service
// worker answers with the copy from the last visit.
export async function loadBundle(): Promise<Bundle | null> {
  const res = await request('api/me/bundle')
  if (res.status === 401) return null
  if (!res.ok) throw await failure(res, 'Could not load your pages.')
  return res.json()
}

export async function login(username: string, password: string): Promise<void> {
  const res = await postJson('api/login', { username, password })
  if (!res.ok) throw await failure(res, 'Incorrect username or password.')
}

export async function logout(): Promise<void> {
  try { await request('api/logout', { method: 'POST' }) } catch { /* offline: forget locally anyway */ }
}

export interface Me {
  username: string
  display_name: string
  password_set_by: 'dm' | 'player'
}

export async function getMe(): Promise<Me | null> {
  const res = await request('api/me')
  if (!res.ok) return null
  return res.json()
}

export async function changePassword(current: string, next: string): Promise<void> {
  const res = await postJson('api/me/password', { current, new: next })
  if (!res.ok) throw await failure(res, 'Could not change your password.')
}

// ── The player's own notes ──────────────────────────────────────────────────

export interface Notes {
  doc: any | null       // TipTap JSON, or null when nothing has been written
  version: number
  updated_at: string | null
}

export class NotesConflict extends Error {
  constructor(readonly current: Notes) {
    super('Your notes were changed on another device since you started editing.')
  }
}

export async function getNotes(): Promise<Notes> {
  const res = await request('api/me/notes')
  if (!res.ok) throw await failure(res, 'Could not load your notes.')
  return res.json()
}

// `version` is the one the edit started from; the server refuses the save if
// another device has saved since, and hands back what's there now.
export async function saveNotes(doc: unknown, version: number): Promise<Notes> {
  let res: Response
  try {
    res = await fetch('api/me/notes', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc, version }),
    })
  } catch {
    throw new PortalError('You’re offline. Notes can only be saved with a connection — keep this page open and try again.', 0)
  }
  if (res.status === 409) {
    const data = await res.json()
    throw new NotesConflict(data.current)
  }
  if (!res.ok) throw await failure(res, 'Could not save your notes.')
  return res.json()
}

// ── The player's character build ────────────────────────────────────────────

export interface SavedBuild {
  build: any | null     // shared/rules Build, or null before the first save
  version: number
  updated_at: string | null
  comments?: { id: number; build_version: number; text: string; created_at: string }[]   // from the DM
}

export class BuildConflict extends Error {
  constructor(readonly current: SavedBuild) {
    super('Your character was changed on another device since you started editing.')
  }
}

export async function getBuild(): Promise<SavedBuild> {
  const res = await request('api/me/build')
  if (!res.ok) throw await failure(res, 'Could not load your character.')
  return res.json()
}

export async function saveBuild(build: unknown, version: number): Promise<SavedBuild> {
  let res: Response
  try {
    res = await fetch('api/me/build', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ build, version }),
    })
  } catch {
    throw new PortalError('You’re offline. Your character can only be saved with a connection — keep this page open and try again.', 0)
  }
  if (res.status === 409) throw new BuildConflict((await res.json()).current)
  if (!res.ok) throw await failure(res, 'Could not save your character.')
  return res.json()
}
