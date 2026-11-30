// "Your notes": the one thing on the portal a player writes. Backstory, goals,
// a journal — whatever they want their DM to know. The DM reads it on the
// character page in DM Forge after a sync. Portal only.
import { lazy, Suspense, useEffect, useState } from 'react'
import PlayerContent from '../../shared/PlayerContent'
import { getNotes, saveNotes, NotesConflict, type Notes } from './portal'

const NotesEditor = lazy(() => import('./NotesEditor'))

function hasText(doc: any): boolean {
  const walk = (n: any): boolean =>
    (typeof n?.text === 'string' && n.text.trim() !== '') || (Array.isArray(n?.content) && n.content.some(walk))
  return !!doc && walk(doc)
}

export default function NotesSection() {
  const [notes, setNotes] = useState<Notes | null>(null)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<any>(null)        // what the editor opens with
  const [baseVersion, setBaseVersion] = useState(0)    // the version the edit started from
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<{ mine: any; theirs: Notes } | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    getNotes().then(setNotes).catch((e: Error) => setLoadError(e.message))
  }, [])

  const startEdit = () => {
    setDraft(notes?.doc ?? null)
    setBaseVersion(notes?.version ?? 0)
    setError(''); setSaved(false); setConflict(null)
    setEditing(true)
  }

  const save = async (doc: any, version = baseVersion) => {
    setBusy(true); setError('')
    try {
      const n = await saveNotes(doc, version)
      setNotes(n); setEditing(false); setConflict(null); setSaved(true)
    } catch (e: any) {
      if (e instanceof NotesConflict) {
        setConflict({ mine: doc, theirs: e.current })
        setDraft(doc)           // keep what they typed in the editor
      } else {
        setError(e?.message || 'Could not save your notes.')
        setDraft(doc)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="notes">
      <div className="notes-head">
        <span>Your notes</span>
        {!editing && !loadError && notes && (
          <button className="notes-edit" onClick={startEdit}>{hasText(notes.doc) ? 'Edit' : 'Write'}</button>
        )}
      </div>

      {loadError && <div className="login-error" style={{ textAlign: 'left' }}>{loadError}</div>}

      {!editing && notes && (
        hasText(notes.doc)
          ? <PlayerContent json={JSON.stringify(notes.doc)} onWikiLink={() => {}} />
          : <p className="notes-empty">
              Nothing written yet. Your backstory, your goals, what your character is after — anything you
              want your DM to know. Only you and your DM can read this.
            </p>
      )}
      {!editing && saved && <div className="account-ok">Saved. Your DM sees it after their next sync.</div>}

      {editing && (
        <Suspense fallback={<div className="loading">Loading editor…</div>}>
          {/* Keyed on the version so it remounts only when the player takes the
              other device's text; a refused save leaves what they typed alone. */}
          <NotesEditor key={baseVersion} initial={draft} busy={busy}
            onSave={doc => save(doc)} onCancel={() => { setEditing(false); setConflict(null); setError('') }} />
        </Suspense>
      )}

      {error && <div className="login-error" style={{ textAlign: 'left', marginTop: 8 }}>{error}</div>}

      {conflict && (
        <div className="notes-conflict">
          <div>{new NotesConflict(conflict.theirs).message} What should happen?</div>
          <div className="nc-actions">
            <button className="login-btn" disabled={busy} onClick={() => save(conflict.mine, conflict.theirs.version)}>
              Keep what I wrote here
            </button>
            <button className="account-signout" disabled={busy} onClick={() => {
              setNotes(conflict.theirs); setDraft(conflict.theirs.doc); setBaseVersion(conflict.theirs.version); setConflict(null)
            }}>
              Use the other device’s version
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
