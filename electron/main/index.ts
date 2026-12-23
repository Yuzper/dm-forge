// path: electron/main/index.ts
import { app, BrowserWindow } from 'electron'
import { db, initDatabase, sourceColumnAdded } from './db'
import { createWindow, getMainWindow } from './window'
import { buildAppMenu } from './appMenu'
import { registerMenuIPC } from './menu'
import { initUpdater } from './updater'
import { syncTerritoryWeb } from './relationsSync'
import { ensureNodeArticles } from './webArticles'
import { markSrdArticles } from './srdArticles'
import { registerCampaignIPC } from './ipc/campaigns'
import { registerSessionIPC } from './ipc/sessions'
import { registerMapIPC } from './ipc/maps'
import { registerArticleIPC } from './ipc/articles'
import { registerCombatIPC } from './ipc/combat'
import { registerFileIPC } from './ipc/files'
import { registerDMNotesIPC } from './ipc/dmNotes'
import { registerLootTableIPC } from './ipc/lootTables'
import { registerRelationIPC } from './ipc/relations'
import { registerSoundIPC } from './ipc/sounds'
import { registerSearchIPC } from './ipc/search'
import { registerBackupIPC } from './ipc/backup'
import { registerClockIPC } from './ipc/clocks'
import { registerPlayerIPC } from './ipc/players'
import { registerPublishIPC } from './ipc/publish'
import { registerPortalIPC } from './ipc/portal'
import { registerRulesIPC } from './ipc/rules'
import { registerExternalLinkIPC } from './externalLinks'
import { registerVTTIPC } from './vtt'
import { registerVTTImportIPC } from './ipc/vttImport'

function registerIPC(imagesPath: string) {
  registerCampaignIPC()
  registerSessionIPC()
  registerMapIPC(imagesPath)
  registerArticleIPC()
  registerCombatIPC()
  registerFileIPC(imagesPath)
  registerDMNotesIPC()
  registerLootTableIPC()
  registerRelationIPC()
  registerSoundIPC()
  registerSearchIPC()
  registerBackupIPC()
  registerClockIPC()
  registerPlayerIPC()
  registerPublishIPC()
  registerPortalIPC()
  registerRulesIPC()
  registerExternalLinkIPC()
  registerVTTIPC()
  registerVTTImportIPC(imagesPath)
  registerMenuIPC()
}

app.whenReady().then(() => {
  // Before createWindow, so the window is built with the app menu already set.
  buildAppMenu()
  createWindow()
  const mainWindow = getMainWindow()
  if (mainWindow) initUpdater(mainWindow)
  const { imagesPath } = initDatabase()
  registerIPC(imagesPath)
  // Reconcile each campaign's auto territory web on launch (picks up edge-style
  // changes and any out-of-band edits made while the app was closed).
  try {
    for (const c of db.prepare('SELECT id FROM campaigns').all() as { id: number }[]) {
      syncTerritoryWeb(c.id)
    }
  } catch (e) { console.error('territory reconcile on launch failed:', e) }
  // Every web node is an article: older webs held bare labels, which become
  // minor articles here (a no-op once there are none left).
  try { ensureNodeArticles() } catch (e) { console.error('web node articles on launch failed:', e) }
  // The launch that adds articles.source marks the SRD creatures already there.
  if (sourceColumnAdded) {
    try { markSrdArticles() } catch (e) { console.error('marking SRD articles failed:', e) }
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
