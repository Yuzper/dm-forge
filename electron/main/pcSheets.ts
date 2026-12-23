// path: electron/main/pcSheets.ts
// A player's saved build goes straight onto their player-character page.
//
// The builder only offers legal options, so there is nothing for the DM to
// approve: every pull from the portal (Sync, the end of a push, the Players page
// opening, the background sync) ends here, and each build saved since the last
// copy is resolved by the rules engine and, once it's a finished character
// (the engine's `complete`), written into the page's stat block.
// player_builds.synced_version / synced_article_id remember what was copied
// where, so a build is copied once per save, and again if the player is linked
// to a different page.
import { db } from './db'
import { loadRules, resolve, type Rules } from '../../shared/rules/engine'
import { statBlockFromSheet, type PcStatBlockPatch } from '../../shared/rules/statBlock'
import type { Build, RulesetBundle } from '../../shared/rules/types'
import base2014 from '../../rulesets/dnd2014'
import base2024 from '../../rulesets/dnd2024'
import { bundleRulesFor } from './ipc/rules'

const BASES: RulesetBundle[] = [base2014, base2024]

export interface SyncedSheet { articleId: number; title: string; player: string; version: number; patch: PcStatBlockPatch }

interface Pending {
  player_id: number; player: string; spellbook_extra: number | null
  article_id: number; title: string; statblock: string | null
  build: string; version: number
}

export function syncPcSheets(campaignId: number): SyncedSheet[] {
  const pending = db.prepare(`
    SELECT p.id AS player_id, COALESCE(NULLIF(p.display_name, ''), p.username) AS player, p.spellbook_extra,
           a.id AS article_id, a.title, a.statblock, b.build, b.version
    FROM players p
    JOIN player_builds b ON b.player_id = p.id
    JOIN articles a ON a.id = p.pc_article_id AND a.campaign_id = p.campaign_id AND a.article_type = 'playerCharacter'
    WHERE p.campaign_id = ?
      AND (b.synced_version IS NOT b.version OR b.synced_article_id IS NOT p.pc_article_id)
  `).all(campaignId) as Pending[]
  if (pending.length === 0) return []

  // The campaign's rules exactly as the Build panel on the page sees them.
  const ctx = bundleRulesFor(campaignId)
  const base = BASES.find(b => b.ruleset.id === ctx?.ruleset)
  if (!ctx || !base) return []
  const rules: Rules = loadRules(base, ctx.packs, { sourcesOff: ctx.sourcesOff, removedSpells: ctx.removedSpells, removedSubclasses: ctx.removedSubclasses })

  const writeSheet = db.prepare(`UPDATE articles SET statblock = ?, updated_at = datetime('now') WHERE id = ?`)
  const markSynced = db.prepare('UPDATE player_builds SET synced_version = ?, synced_article_id = ? WHERE player_id = ?')
  const out: SyncedSheet[] = []
  db.transaction(() => {
    for (const p of pending) {
      let build: Build | null = null
      try { build = JSON.parse(p.build) } catch { /* unreadable: leave the page alone */ }
      if (!build || !Array.isArray(build.levels) || build.levels.length === 0) continue
      // Made under the other edition, before the campaign changed over.
      if (build.ruleset && build.ruleset !== base.ruleset.id) continue
      let patch: PcStatBlockPatch
      try {
        const sheet = resolve(build, rules, { partyLevel: ctx.partyLevel, spellbookExtra: p.spellbook_extra ?? 0 })
        // Only a finished character goes on the page: a half-entered build (or a
        // level-up left midway) would replace a whole hand-made stat block with
        // a partial one. It stays pending and is written once it's finished.
        if (!sheet.complete) continue
        patch = statBlockFromSheet(sheet)
      } catch {
        continue // the engine choked on it; the page keeps what it had
      }
      let current: Record<string, unknown> = {}
      try { const v = JSON.parse(p.statblock || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) current = v } catch { /* empty page */ }
      writeSheet.run(JSON.stringify({ ...current, ...patch }), p.article_id)
      markSynced.run(p.version, p.article_id, p.player_id)
      out.push({ articleId: p.article_id, title: p.title, player: p.player, version: p.version, patch })
    }
  })()
  return out
}
