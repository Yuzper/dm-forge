// The Character page (portal only): the player's build, resolved by the rules
// engine, as a paper-sheet summary and an action cheat sheet; the guided
// level-up once the DM raises the party level; and the full form for entering
// or correcting a character. Loaded on demand — the rules data is several
// hundred KB an edition, and only this page needs its campaign's one; the
// service worker keeps it for offline use after.
import { useEffect, useMemo, useState } from 'react'
import { loadRuleset } from '../../../rulesets'
import { loadRules, resolve, previewLevels, diffSheets, normalizeBuild, type HeldItem, type SheetChange } from '../../../shared/rules/engine'
import { emptyBuild, type Build, type RulesetBundle } from '../../../shared/rules/types'
import { getBuild, saveBuild, BuildConflict, type SavedBuild } from '../portal'
import type { Bundle } from '../types'
import { SheetView, CheatSheet, Timeline, WriteOnSheet } from './SheetView'
import { BuildForm } from './BuildForm'
import { LevelUp } from './LevelUp'
import { RulesContext } from './info'
import { choiceDone } from './BuildForm'

type Mode = 'view' | 'edit' | 'levelup'

// The campaign's ruleset (2014 or 2024) is fetched first.
export default function CharacterPage({ bundle, name }: { bundle: Bundle; name: string }) {
  const id = bundle.rules?.ruleset
  const [base, setBase] = useState<RulesetBundle | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let gone = false
    setBase(undefined); setFailed(false)
    loadRuleset(id).then(b => { if (!gone) setBase(b) }, () => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [id])
  const say = (text: string) => <div className="character"><h1 className="title">Your build</h1><p className="items-sub">{text}</p></div>
  if (failed) return say('The rules couldn’t be loaded. Check your connection and open this page again.')
  if (base === undefined) return <div className="character"><div className="loading">Loading…</div></div>
  if (!base) return say('This campaign has no rules for the character builder.')
  return <Character key={base.ruleset.id} base={base} bundle={bundle} name={name} />
}

function Character({ base, bundle, name }: { base: RulesetBundle; bundle: Bundle; name: string }) {
  const cfg = bundle.rules
  const rules = useMemo(() => loadRules(base, cfg?.packs ?? [], { sourcesOff: cfg?.sourcesOff ?? [], removedSpells: cfg?.removedSpells ?? [], removedSubclasses: cfg?.removedSubclasses ?? [] }), [base, cfg])
  const partyLevel = cfg?.partyLevel ?? null
  const spellbookExtra = cfg?.spellbookExtra ?? 0

  const [saved, setSaved] = useState<SavedBuild | null>(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<Mode>('view')
  const [draft, setDraft] = useState<Build | null>(null)        // the full form's working copy
  const [baseVersion, setBaseVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<{ theirs: SavedBuild; mine: Build } | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [summary, setSummary] = useState<SheetChange[] | null>(null)

  useEffect(() => { getBuild().then(setSaved).catch((e: Error) => setLoadError(e.message)) }, [])

  // The items the DM gave this player, for the cheat sheet.
  const items: HeldItem[] = useMemo(() => {
    const byId = new Map(bundle.articles.map(a => [a.id, a]))
    return (bundle.inventory ?? []).flatMap(h => {
      const a = byId.get(h.articleId)
      return a?.itemBlock ? [{ name: a.title, properties: a.itemBlock.properties }] : []
    })
  }, [bundle])

  const stored = (saved?.build as Build | null) ?? null
  // Made under the other edition, before the campaign changed over: its choices
  // don't exist in these rules, so the character is entered again.
  const otherEdition = !!stored?.ruleset && stored.ruleset !== base.ruleset.id
  const savedBuild = otherEdition ? null : stored
  const savedSheet = useMemo(() => (savedBuild ? resolve(savedBuild, rules, { partyLevel, items, spellbookExtra }) : null), [savedBuild, rules, partyLevel, items, spellbookExtra])
  const current: Build | null = mode === 'edit' ? draft : savedBuild
  const sheet = useMemo(() => (current ? resolve(current, rules, { partyLevel, items, spellbookExtra }) : null), [current, rules, partyLevel, items, spellbookExtra])
  const preview = useMemo(() => (savedSheet ? previewLevels(savedSheet, rules, 3) : []), [savedSheet, rules])

  if (loadError) return <div className="character"><h1 className="title">Your build</h1><div className="login-error">{loadError}</div></div>
  if (!saved) return <div className="character"><div className="loading">Loading…</div></div>

  const persist = async (next: Build, version: number): Promise<SavedBuild | null> => {
    setBusy(true); setError('')
    try {
      const s = await saveBuild(next, version)
      setSaved(s); setConflict(null)
      return s
    } catch (e: any) {
      if (e instanceof BuildConflict) setConflict({ theirs: e.current, mine: next })
      else setError(e?.message || 'Could not save your character.')
      return null
    } finally {
      setBusy(false)
    }
  }

  const startEdit = () => {
    // A build saved before spells were picked level by level is shared out over
    // its levels here, and saved that way.
    const blank = emptyBuild(base.ruleset.id)
    if (otherEdition && stored) Object.assign(blank, { abilities: { ...stored.abilities }, ...(stored.requests ? { requests: stored.requests } : {}) })
    setDraft(normalizeBuild(structuredClone(savedBuild ?? blank), rules))
    setBaseVersion(saved.version)
    setError(''); setConflict(null); setJustSaved(false); setSummary(null)
    setMode('edit')
  }
  const saveEdit = async (version = baseVersion) => {
    if (!draft) return
    if (await persist(draft, version)) { setDraft(null); setMode('view'); setJustSaved(true) }
  }
  const finishLevelUp = async (next: Build, version = saved.version) => {
    const before = savedSheet
    const s = await persist(next, version)
    if (!s) return
    const after = resolve(next, rules, { partyLevel, items, spellbookExtra })
    setSummary(diffSheets(before, after))
    setMode('view')
    // The summary sits at the top; the button that got us here was at the bottom.
    document.querySelector('.content')?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const canLevelUp = !!savedSheet && savedSheet.complete && partyLevel != null && savedSheet.level < partyLevel
  const levelUpBlocked = !!savedSheet && !savedSheet.complete && partyLevel != null && savedSheet.level < partyLevel
  const comments = saved.comments ?? []

  const openChoices = sheet?.choices.filter(c => !choiceDone(c) && c.key !== 'species').length ?? 0

  return (
    <RulesContext.Provider value={rules}>
    <div className="character">
      <div className="ch-top">
        <h1 className="title">{name}</h1>
        {mode === 'view' && (
          <div className="ch-actions">
            {canLevelUp && <button className="login-btn ne-save" onClick={() => { setSummary(null); setJustSaved(false); setError(''); setMode('levelup') }}>Level up to {savedSheet!.level + 1}</button>}
            <button className="notes-edit" onClick={startEdit}>{savedBuild ? 'Edit character' : 'Enter your character'}</button>
          </div>
        )}
        {mode === 'edit' && (
          <div className="ch-actions">
            <button className="login-btn ne-save" disabled={busy} onClick={() => saveEdit()}>{busy ? 'Saving…' : 'Save'}</button>
            <button className="account-signout" disabled={busy} onClick={() => { setDraft(null); setMode('view'); setConflict(null); setError('') }}>Cancel</button>
          </div>
        )}
      </div>

      {comments.length > 0 && mode !== 'edit' && (
        <div className="dm-comments">
          <div className="sh-head">From your DM</div>
          {comments.map(c => (
            <div key={c.id} className="dm-comment">
              <div>{c.text}</div>
              <div className="bf-count">{new Date(c.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · about version {c.build_version}</div>
            </div>
          ))}
        </div>
      )}

      {summary && mode === 'view' && <WriteOnSheet changes={summary} onDone={() => setSummary(null)} />}
      {levelUpBlocked && mode === 'view' && (
        <div className="ch-status">Your DM has opened level {savedSheet!.level + 1}. Finish the choices below first, then you can level up.</div>
      )}

      {/* Problems stay in view while scrolling, so a pick that breaks a rule
          further down the form is seen where it's made. */}
      {sheet && mode !== 'levelup' && (
        <div className={'ch-status' + (sheet.problems.length ? ' bad ch-sticky' : sheet.complete ? ' good' : '')}>
          {sheet.problems.length > 0
            ? <>Not allowed by the rules yet:<ul>{sheet.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></>
            : sheet.complete
              ? 'Complete — everything checks out.'
              : `Not finished: ${openChoices ? `${openChoices} choice${openChoices === 1 ? '' : 's'} still to make` : 'pick your spells, species and background'}. You can save and come back.`}
        </div>
      )}
      {/* Only a pack-wide problem skips a pack; the rest load as written. */}
      {rules.packProblems.length > 0 && (
        <div className="ch-status">{rules.packs.length < (cfg?.packs?.length ?? 0)
          ? "Some of your DM's extra rules couldn't be loaded, so they're missing here. Your DM can see why in DM Forge."
          : "A few of your DM's extra rules have mistakes, so some choices may not work as expected. Your DM can see them in DM Forge."}</div>
      )}
      {justSaved && mode === 'view' && <div className="account-ok">Saved. Your DM sees it after their next sync.</div>}
      {error && <div className="login-error" style={{ textAlign: 'left' }}>{error}</div>}
      {conflict && (
        <div className="notes-conflict">
          <div>Your character was changed on another device since you started. What should happen?</div>
          <div className="nc-actions">
            <button className="login-btn" disabled={busy} onClick={() => (mode === 'levelup' ? finishLevelUp(conflict.mine, conflict.theirs.version) : saveEdit(conflict.theirs.version))}>Keep what I have here</button>
            <button className="account-signout" disabled={busy} onClick={() => { setSaved(conflict.theirs); setDraft(null); setMode('view'); setConflict(null) }}>Use the other device’s version</button>
          </div>
        </div>
      )}

      {otherEdition && mode === 'view' && (
        <div className="ch-status">Your saved character was made with the other edition's rules. This campaign now plays D&D 5e {base.ruleset.edition ?? '2014'}, so enter it again; the ability scores you rolled are kept.</div>
      )}
      {!current && mode === 'view' && (
        <p className="items-sub">
          Enter your character as it is on your paper sheet: species, background, the ability scores you rolled,
          and each level with the choices you made. You'll get a summary and a printable action cheat sheet.
        </p>
      )}

      {mode === 'levelup' && savedBuild && (
        <LevelUp base={savedBuild} rules={rules} partyLevel={partyLevel} items={items} spellbookExtra={spellbookExtra} busy={busy}
          onFinish={next => finishLevelUp(next)} onCancel={() => { setMode('view'); setConflict(null); setError('') }} />
      )}
      {mode === 'edit' && draft && sheet && <BuildForm build={draft} onChange={setDraft} rules={rules} sheet={sheet} partyLevel={partyLevel} />}
      {mode === 'view' && sheet && sheet.level > 0 && <>
        <CheatSheet sheet={sheet} name={name} />
        <SheetView sheet={sheet} />
        <Timeline sheet={sheet} preview={preview} />
      </>}

      {/* The SRD is CC-BY-4.0: the attribution has to be shown with it. */}
      <p className="ch-attr">{base.ruleset.attribution}</p>
    </div>
    </RulesContext.Provider>
  )
}
