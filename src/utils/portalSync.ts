// path: src/utils/portalSync.ts
// Pulls and pushes to the player portal, for every caller in the window.
//
// A pull writes each newly saved build onto its player-character page in the
// database (electron/main/pcSheets.ts). A page already open in an editor holds
// its own copy of the stat block, so after every pull this announces what was
// written, and ArticleEditor takes the same fields (keeping an edit in progress).
import type { PortalPullResult, PortalPushResult, SyncedPcSheet } from '../types'

export const PC_SHEET_SYNCED = 'dmf:pc-sheet-synced'

function announce(sheets: SyncedPcSheet[] | undefined) {
  for (const s of sheets ?? []) window.dispatchEvent(new CustomEvent<SyncedPcSheet>(PC_SHEET_SYNCED, { detail: s }))
}

export async function pullPortal(campaignId: number): Promise<PortalPullResult> {
  const r = await window.api.pullFromPortal(campaignId)
  announce(r.sheets)
  return r
}

export async function pushPortal(campaignId: number): Promise<PortalPushResult> {
  const r = await window.api.pushToPortal(campaignId)
  announce(r.notes?.sheets)
  return r
}
