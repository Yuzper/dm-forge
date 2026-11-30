// The Character page (portal only): the player's build, resolved by the rules
// engine, as a paper-sheet summary and an action cheat sheet; plus the form to
// enter or change it. Loaded on demand — the rules data is ~700 KB and only
// this page needs it; the service worker keeps it for offline use after that.
import { useEffect, useMemo, useState } from 'react'
import base from '../../../rulesets/dnd2014'
import { loadRules, resolve, type HeldItem } from '../../../shared/rules/engine'
import { emptyBuild, type Build } from '../../../shared/rules/types'
import { getBuild, saveBuild, BuildConflict, type SavedBuild } from '../portal'
import type { Bundle } from '../types'
import { SheetView, CheatSheet } from './SheetView'
import { BuildForm } from './BuildForm'

export default function CharacterPage({ bundle, name }: { bundle: Bundle; name: string }) {
  const cfg = bundle.rules
  const rules = useMemo(() => loadRules(base, cfg?.packs ?? []), [cfg])
  const partyLevel = cfg?.partyLevel ?? null

  const [saved, setSaved] = useState<SavedBuild | null>(null)
  const [loadError, setLoadError] = useState('')
  const [draft, setDraft] = useState<Build | null>(null)        // non-null while editing
  const [baseVersion, setBaseVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<SavedBuild | null>(null)
  const [justSaved, setJustSaved] = useState(false)

  useEffect(() => { getBuild().then(setSaved).catch((e: Error) => setLoadError(e.message)) }, [])

  // The items the DM gave this player, for the cheat sheet.
  const items: HeldItem[] = useMemo(() => {
    const byId = new Map(bundle.articles.map(a => [a.id, a]))
    return (bundle.inventory ?? []).flatMap(h => {
      const a = byId.get(h.articleId)
      return a?.itemBlock ? [{ name: a.title, properties: a.itemBlock.properties }] : []
    })
  }, [bundle])

  const current: Build | null = draft ?? (saved?.build as Build | null) ?? null
  const sheet = useMemo(() => (current ? resolve(current, rules, { partyLevel, items }) : null), [current, rules, partyLevel, items])

  if (!cfg?.ruleset || cfg.ruleset !== base.ruleset.id) {
    return <div className="character"><h1 className="title">Character</h1><p className="items-sub">This campaign has no rules for the character builder.</p></div>
  }
  if (loadError) return <div className="character"><h1 className="title">Character</h1><div className="login-error">{loadError}</div></div>
  if (!saved) return <div className="character"><div className="loading">Loading…</div></div>

  const startEdit = () => {
    setDraft(structuredClone((saved.build as Build | null) ?? emptyBuild(base.ruleset.id)))
    setBaseVersion(saved.version)
    setError(''); setConflict(null); setJustSaved(false)
  }
  const save = async (version = baseVersion) => {
    if (!draft) return
    setBusy(true); setError('')
    try {
      const s = await saveBuild(draft, version)
      setSaved(s); setDraft(null); setConflict(null); setJustSaved(true)
    } catch (e: any) {
      if (e instanceof BuildConflict) setConflict(e.current)
      else setError(e?.message || 'Could not save your character.')
    } finally {
      setBusy(false)
    }
  }

  const openChoices = sheet?.choices.filter(c => (c.kind === 'asi'
    ? !(c.selected.length === 2 || (c.selected.length === 1 && c.selected[0].startsWith('feat:')))
    : c.selected.length < c.pick) && c.key !== 'species').length ?? 0

  return (
    <div className="character">
      <div className="ch-top">
        <h1 className="title">{name}</h1>
        {!draft
          ? <button className="notes-edit" onClick={startEdit}>{saved.build ? 'Edit character' : 'Enter your character'}</button>
          : <div className="ch-actions">
              <button className="login-btn ne-save" disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>
              <button className="account-signout" disabled={busy} onClick={() => { setDraft(null); setConflict(null); setError('') }}>Cancel</button>
            </div>}
      </div>

      {sheet && (
        <div className={'ch-status' + (sheet.problems.length ? ' bad' : sheet.complete ? ' good' : '')}>
          {sheet.problems.length > 0
            ? <>Not allowed by the rules yet:<ul>{sheet.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></>
            : sheet.complete
              ? 'Complete — everything checks out.'
              : `Not finished: ${openChoices ? `${openChoices} choice${openChoices === 1 ? '' : 's'} still to make` : 'pick your spells, species and background'}. You can save and come back.`}
        </div>
      )}
      {rules.packProblems.length > 0 && (
        <div className="ch-status">Some of your DM's extra rules have problems and were skipped. They've been told in DM Forge.</div>
      )}
      {justSaved && !draft && <div className="account-ok">Saved. Your DM sees it after their next sync.</div>}
      {error && <div className="login-error" style={{ textAlign: 'left' }}>{error}</div>}
      {conflict && (
        <div className="notes-conflict">
          <div>Your character was changed on another device since you started editing. What should happen?</div>
          <div className="nc-actions">
            <button className="login-btn" disabled={busy} onClick={() => save(conflict.version)}>Keep what I have here</button>
            <button className="account-signout" disabled={busy} onClick={() => { setSaved(conflict); setDraft(null); setConflict(null) }}>Use the other device’s version</button>
          </div>
        </div>
      )}

      {!current && (
        <p className="items-sub">
          Enter your character as it is on your paper sheet: species, background, the ability scores you rolled,
          and each level with the choices you made. You'll get a summary and a printable action cheat sheet.
        </p>
      )}

      {draft && sheet && <BuildForm build={draft} onChange={setDraft} rules={rules} sheet={sheet} partyLevel={partyLevel} />}
      {!draft && sheet && sheet.level > 0 && <>
        <CheatSheet sheet={sheet} name={name} />
        <SheetView sheet={sheet} />
      </>}

      {/* SRD 5.1 is CC-BY-4.0: the attribution has to be shown with it. */}
      <p className="ch-attr">{base.ruleset.attribution}</p>
    </div>
  )
}
