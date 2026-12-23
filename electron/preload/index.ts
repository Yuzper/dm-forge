// path: electron/preload/index.ts
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('api', {
  // Campaigns
  getCampaigns:    ()              => ipcRenderer.invoke('campaigns:get-all'),
  getCampaign:     (id: number)   => ipcRenderer.invoke('campaigns:get', id),
  getCampaignOverview: (id: number) => ipcRenderer.invoke('campaigns:get-overview', id),
  createCampaign:  (data: any)    => ipcRenderer.invoke('campaigns:create', data),
  updateCampaign:  (id: number, data: any) => ipcRenderer.invoke('campaigns:update', id, data),
  deleteCampaign:  (id: number)   => ipcRenderer.invoke('campaigns:delete', id),

  // Sessions
  getSessions:        (campaignId: number) => ipcRenderer.invoke('sessions:get-all', campaignId),
  getSessionPoiTexts: (campaignId: number) => ipcRenderer.invoke('sessions:get-poi-texts', campaignId),

  // Opens a web link in the user's own browser. Returns false when the URL
  // isn't an http/https/mailto address, which is the main process refusing.
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  createSession:   (data: any)    => ipcRenderer.invoke('sessions:create', data),
  updateSession:   (id: number, data: any) => ipcRenderer.invoke('sessions:update', id, data),
  deleteSession:   (id: number)   => ipcRenderer.invoke('sessions:delete', id),
  promoteSession:  (id: number)   => ipcRenderer.invoke('sessions:promote', id),
  reorderDrafts:   (orders: { id: number; sort_order: number }[]) => ipcRenderer.invoke('sessions:reorder-drafts', orders),

  // Arcs
  getArcs:    (campaignId: number)          => ipcRenderer.invoke('arcs:get-all', campaignId),
  createArc:  (data: any)                   => ipcRenderer.invoke('arcs:create', data),
  updateArc:  (id: number, data: any)       => ipcRenderer.invoke('arcs:update', id, data),
  deleteArc:  (id: number)                  => ipcRenderer.invoke('arcs:delete', id),
  reorderArcs:(orders: { id: number; sort_order: number }[]) => ipcRenderer.invoke('arcs:reorder', orders),

  // Maps
  getMaps:            (sessionId: number)  => ipcRenderer.invoke('maps:get-all', sessionId),
  getMapsForArticle:  (articleId: number)  => ipcRenderer.invoke('maps:get-by-article', articleId),
  createMap:          (data: any)          => ipcRenderer.invoke('maps:create', data),
  updateMap:          (id: number, data: any) => ipcRenderer.invoke('maps:update', id, data),
  reorderMaps:        (orders: { id: number; sort_order: number }[]) => ipcRenderer.invoke('maps:reorder', orders),
  reorderSessionTabs: (sessionId: number, items: { map_id: number; attached: boolean; sort_order: number }[]) =>
                        ipcRenderer.invoke('maps:reorder-tabs', sessionId, items),
  deleteMap:          (id: number)         => ipcRenderer.invoke('maps:delete', id),
  importMapImage:     (sessionId: number)  => ipcRenderer.invoke('maps:import-image', sessionId),
  replaceMapImage:    (...args)            => ipcRenderer.invoke('maps:replace-image', ...args),
  setMapAnimation:    (...args)            => ipcRenderer.invoke('maps:set-animation', ...args),
  saveMapStill:       (...args)            => ipcRenderer.invoke('maps:save-still', ...args),
  discardUpload:      (...args)            => ipcRenderer.invoke('maps:discard-upload', ...args),
  clearMapAnimation:  (...args)            => ipcRenderer.invoke('maps:clear-animation', ...args),
  importMapForArticle:(articleId: number)  => ipcRenderer.invoke('maps:import-for-article', articleId),
  getMapsForCampaign:   (campaignId: number) => ipcRenderer.invoke('maps:get-by-campaign', campaignId),
  importMapForCampaign: (campaignId: number) => ipcRenderer.invoke('maps:import-for-campaign', campaignId),

  // Visit layers & session attachments (article maps used in sessions)
  getAttachableMaps:   (campaignId: number) => ipcRenderer.invoke('maps:get-attachable', campaignId),
  getMapLayers:        (mapId: number)      => ipcRenderer.invoke('maps:get-layers', mapId),
  attachMapToSession:  (sessionId: number, mapId: number, layerId: number | null) =>
                         ipcRenderer.invoke('maps:attach-to-session', sessionId, mapId, layerId),
  detachMapFromSession:(sessionId: number, mapId: number) =>
                         ipcRenderer.invoke('maps:detach-from-session', sessionId, mapId),
  updateMapLayer:      (layerId: number, data: { name?: string }) => ipcRenderer.invoke('maps:update-layer', layerId, data),
  deleteMapLayer:      (layerId: number)    => ipcRenderer.invoke('maps:delete-layer', layerId),

  // POIs
  getPOIs:         (mapId: number) => ipcRenderer.invoke('pois:get-all', mapId),
  createPOI:       (data: any)    => ipcRenderer.invoke('pois:create', data),
  updatePOI:       (id: number, data: any) => ipcRenderer.invoke('pois:update', id, data),
  deletePOI:       (id: number)   => ipcRenderer.invoke('pois:delete', id),
  reorderPOIs:     (orders: { id: number; sort_order: number }[]) => ipcRenderer.invoke('pois:reorder', orders),

  // Drawing layers (kingdom borders, districts…) and the shapes on them
  getShapeLayers:     (mapId: number) => ipcRenderer.invoke('shape-layers:get-all', mapId),
  createShapeLayer:   (mapId: number, name?: string) => ipcRenderer.invoke('shape-layers:create', mapId, name),
  updateShapeLayer:   (id: number, data: any) => ipcRenderer.invoke('shape-layers:update', id, data),
  deleteShapeLayer:   (id: number) => ipcRenderer.invoke('shape-layers:delete', id),
  reorderShapeLayers: (orders: { id: number; sort_order: number }[]) =>
                        ipcRenderer.invoke('shape-layers:reorder', orders),

  getMapShapes:    (mapId: number) => ipcRenderer.invoke('shapes:get-all', mapId),
  createMapShape:  (data: any) => ipcRenderer.invoke('shapes:create', data),
  updateMapShape:  (id: number, data: any) => ipcRenderer.invoke('shapes:update', id, data),
  deleteMapShape:  (id: number) => ipcRenderer.invoke('shapes:delete', id),

  // Articles — full rows
  getArticles:         (filter?: any)  => ipcRenderer.invoke('articles:get-all', filter),
  // Articles — lean rows
  getArticlesList:     (filter?: any)  => ipcRenderer.invoke('articles:get-list', filter),
  getArticle:          (id: number)    => ipcRenderer.invoke('articles:get', id),
  getArticleByTitle:   (title: string, campaignId: number) =>
                         ipcRenderer.invoke('articles:get-by-title', title, campaignId),
  getArticleBacklinks: (title: string, campaignId: number) =>
                         ipcRenderer.invoke('articles:get-backlinks', title, campaignId),
  getArticlesHealth:   (campaignId: number) => ipcRenderer.invoke('articles:health', campaignId),
  getArticleLinkGraph: (campaignId: number) => ipcRenderer.invoke('articles:link-graph', campaignId),
  getCreatureArticles: (campaignId: number) => ipcRenderer.invoke('articles:creatures', campaignId),
  globalSearch:        (campaignId: number, query: string, opts?: { skip?: ('notes' | 'pois')[] }) => ipcRenderer.invoke('search:global', campaignId, query, opts),
  findInPage:          (text: string, opts?: { forward?: boolean; findNext?: boolean }) => ipcRenderer.invoke('find:in-page', text, opts),
  stopFindInPage:      () => ipcRenderer.invoke('find:stop'),
  onFindResult:        (cb: (r: { matches: number; active: number }) => void) =>
                         ipcRenderer.on('find:result', (_e, r) => cb(r)),
  createArticle:       (data: any)     => ipcRenderer.invoke('articles:create', data),
  updateArticle:       (id: number, data: any) => ipcRenderer.invoke('articles:update', id, data),
  deleteArticle:       (id: number)    => ipcRenderer.invoke('articles:delete', id),

  // Combat
  getCombatEncounter:  (poiId: number)       => ipcRenderer.invoke('combat:get-encounter', poiId),
  getCombatCreatures:  (encounterId: number)  => ipcRenderer.invoke('combat:get-creatures', encounterId),
  addCombatCreature: (encounterId: number, articleId: number, maxHp: number, variantData?: any) =>
                                                ipcRenderer.invoke('combat:add-creature', encounterId, articleId, maxHp, variantData),
  saveCombatCreatures: (creatures: any[])     => ipcRenderer.invoke('combat:save-creatures', creatures),
  deleteCombatCreature: (creatureId: number)  => ipcRenderer.invoke('combat:delete-creature', creatureId),
  saveLootResult:      (creatureId: number, lootResult: any[]) => ipcRenderer.invoke('combat:save-loot-result', creatureId, lootResult),
  getLootResults:      (encounterId: number)  => ipcRenderer.invoke('combat:get-loot-results', encounterId),
  openStatBlockWindow: (articleId: number, overrides?: { statblock?: string; name?: string }) =>
                                                ipcRenderer.invoke('statblock:open-window', articleId, overrides),

  // Files
  selectImageFile: () => ipcRenderer.invoke('file:select-image'),
  getImagePath:    (relativePath: string) => ipcRenderer.invoke('file:get-image-path', relativePath),

  // Backup — campaignId scopes the export to one campaign; omit for everything.
  exportBackup: (campaignId?: number | null) => ipcRenderer.invoke('backup:export', campaignId ?? null),
  importBackup: () => ipcRenderer.invoke('backup:import'),

  // Updates
  checkForUpdates:    ()         => ipcRenderer.invoke('updater:check'),
  installUpdate:      ()         => ipcRenderer.invoke('updater:install'),
  onUpdateAvailable:  (cb: (info: { version: string }) => void) =>
                        ipcRenderer.on('updater:available', (_e, info) => cb(info)),
  onUpdateDownloaded: (cb: (info: { version: string }) => void) =>
                        ipcRenderer.on('updater:downloaded', (_e, info) => cb(info)),

  getAppVersion: () => ipcRenderer.invoke('app:get-version'),

  // DM Notes — pages
  getDMNotesPages:    (campaignId: number) =>
                        ipcRenderer.invoke('dm-notes:get-all', campaignId),
  getDMNotePage:      (id: number) =>
                        ipcRenderer.invoke('dm-notes:get', id),
  createDMNotePage:   (campaignId: number, groupId?: number | null) =>
                        ipcRenderer.invoke('dm-notes:create', campaignId, groupId ?? null),
  updateDMNotePage:   (id: number, data: any) =>
                        ipcRenderer.invoke('dm-notes:update', id, data),
  deleteDMNotePage:   (id: number) =>
                        ipcRenderer.invoke('dm-notes:delete', id),
  reorderDMNotePages: (orders: any[]) =>
                        ipcRenderer.invoke('dm-notes:reorder-pages', orders),

  // DM Notes — groups
  getDMNoteGroups:     (campaignId: number) =>
                         ipcRenderer.invoke('dm-notes:get-groups', campaignId),
  createDMNoteGroup:   (campaignId: number, name: string, color: string) =>
                         ipcRenderer.invoke('dm-notes:create-group', campaignId, name, color),
  updateDMNoteGroup:   (id: number, data: any) =>
                         ipcRenderer.invoke('dm-notes:update-group', id, data),
  deleteDMNoteGroup:   (id: number) =>
                         ipcRenderer.invoke('dm-notes:delete-group', id),
  reorderDMNoteGroups: (orders: any[]) =>
                         ipcRenderer.invoke('dm-notes:reorder-groups', orders),
  syncDMSessionNotes:  (campaignId: number) =>
                         ipcRenderer.invoke('dm-notes:sync-session-notes', campaignId),
  listCreatureImages:  () =>
                         ipcRenderer.invoke('creatures:list-images'),

  // Master Loot Tables
  getLootTables:      (campaignId: number) =>
                        ipcRenderer.invoke('loot-tables:get-all', campaignId),
  getLootTable:       (id: number) =>
                        ipcRenderer.invoke('loot-tables:get', id),
  createLootTable:    (data: any) =>
                        ipcRenderer.invoke('loot-tables:create', data),
  updateLootTable:    (id: number, data: any) =>
                        ipcRenderer.invoke('loot-tables:update', id, data),
  deleteLootTable:    (id: number) =>
                        ipcRenderer.invoke('loot-tables:delete', id),
  rollLootTable:      (tableId: number, extraItemsJson: string) =>
                        ipcRenderer.invoke('loot-tables:roll', tableId, extraItemsJson),
  resetDefaultTables: (campaignId: number) =>
                        ipcRenderer.invoke('loot-tables:reset-defaults', campaignId),

  // Progress clocks
  getClocks:           (campaignId: number) => ipcRenderer.invoke('clocks:get-all', campaignId),
  getArticleClocks:    (articleId: number) => ipcRenderer.invoke('clocks:get-for-article', articleId),
  createClock:         (data: any) => ipcRenderer.invoke('clocks:create', data),
  updateClock:         (id: number, data: any) => ipcRenderer.invoke('clocks:update', id, data),
  deleteClock:         (id: number) => ipcRenderer.invoke('clocks:delete', id),

  // Relation Webs
  getRelationWebs:     (...args) => ipcRenderer.invoke('relation-webs:get-all', ...args),
  createRelationWeb:   (...args) => ipcRenderer.invoke('relation-webs:create', ...args),
  updateRelationWeb:   (...args) => ipcRenderer.invoke('relation-webs:update', ...args),
  deleteRelationWeb:   (...args) => ipcRenderer.invoke('relation-webs:delete', ...args),
  getRelationWebData:  (...args) => ipcRenderer.invoke('relation-webs:get-data', ...args),
  createRelationNode:  (...args) => ipcRenderer.invoke('relation-nodes:create', ...args),
  updateRelationNode:  (...args) => ipcRenderer.invoke('relation-nodes:update', ...args),
  deleteRelationNode:  (...args) => ipcRenderer.invoke('relation-nodes:delete', ...args),
  createRelationEdge:  (...args) => ipcRenderer.invoke('relation-edges:create', ...args),
  updateRelationEdge:  (...args) => ipcRenderer.invoke('relation-edges:update', ...args),
  deleteRelationEdge:  (...args) => ipcRenderer.invoke('relation-edges:delete', ...args),
  getArticleRelations: (...args) => ipcRenderer.invoke('relation-edges:get-for-article', ...args),
  getRelationWebForArticle: (articleId: number) => ipcRenderer.invoke('relation-webs:get-for-article', articleId),
  listRelationWebsForArticle: (articleId: number) => ipcRenderer.invoke('relation-webs:list-for-article', articleId),
  listRelationWebsForMember:  (articleId: number) => ipcRenderer.invoke('relation-webs:list-for-member', articleId),
  getRelationBridges:       (webId: number) => ipcRenderer.invoke('relation-webs:get-bridges', webId),
  getRelationGhostBranch:   (webId: number, anchorNodeId: number, depth: number) =>
    ipcRenderer.invoke('relation-webs:get-ghost-branch', webId, anchorNodeId, depth),
  getRelationWebArticles:   (webId: number) => ipcRenderer.invoke('relation-webs:get-linked-articles', webId),
  linkRelationWebArticle:   (webId: number, articleId: number) => ipcRenderer.invoke('relation-webs:link-article', webId, articleId),
  unlinkRelationWebArticle: (webId: number, articleId: number) => ipcRenderer.invoke('relation-webs:unlink-article', webId, articleId),
  getArticleMemberCount:    (articleId: number) => ipcRenderer.invoke('articles:member-count', articleId),
  getArticleAffiliations:   (articleId: number) => ipcRenderer.invoke('articles:get-affiliations', articleId),
  getArticleGeography:      (articleId: number) => ipcRenderer.invoke('articles:get-geography', articleId),

  syncDerivedRelations:   (webId: number)  => ipcRenderer.invoke('relation-webs:sync-derived-relations',   webId),

  // Sound Boards
  getSoundBoards:    (campaignId: number)        => ipcRenderer.invoke('soundboards:get-all', campaignId),
  createSoundBoard:  (data: any)                 => ipcRenderer.invoke('soundboards:create', data),
  updateSoundBoard:  (id: number, data: any)     => ipcRenderer.invoke('soundboards:update', id, data),
  deleteSoundBoard:  (id: number)                => ipcRenderer.invoke('soundboards:delete', id),

  // Sounds
  getSounds:         (boardId: number)           => ipcRenderer.invoke('sounds:get-all', boardId),
  createSound:       (data: any)                 => ipcRenderer.invoke('sounds:create', data),
  updateSound:       (id: number, data: any)     => ipcRenderer.invoke('sounds:update', id, data),
  deleteSound:       (id: number)                => ipcRenderer.invoke('sounds:delete', id),
  reorderSounds:     (orders: { id: number; sort_order: number }[]) =>
                       ipcRenderer.invoke('sounds:reorder', orders),
  selectAudioFile:   ()                          => ipcRenderer.invoke('sounds:select-file'),
  selectAudioFiles:  ()                          => ipcRenderer.invoke('sounds:select-files'),

  // Sound Library (app-wide shelf of sounds, seeded with the bundled ones)
  getSoundLibrary:   ()                          => ipcRenderer.invoke('soundlib:get-all'),
  createLibrarySound:(data: any)                 => ipcRenderer.invoke('soundlib:create', data),
  updateLibrarySound:(id: number, data: any)     => ipcRenderer.invoke('soundlib:update', id, data),
  deleteLibrarySound:(id: number)                => ipcRenderer.invoke('soundlib:delete', id),
  reorderLibrarySounds: (orders: { id: number; sort_order: number }[]) =>
                       ipcRenderer.invoke('soundlib:reorder', orders),

  // Players (player-facing pages)
  getPlayers:   (campaignId: number)         => ipcRenderer.invoke('players:get-all', campaignId),
  createPlayer: (data: any)                  => ipcRenderer.invoke('players:create', data),
  updatePlayer: (id: number, data: any)      => ipcRenderer.invoke('players:update', id, data),
  deletePlayer: (id: number)                 => ipcRenderer.invoke('players:delete', id),

  // Visibility grants (grantee = player id, or null for the whole party)
  getVisibilityGrants: (campaignId: number)  => ipcRenderer.invoke('visibility:get-grants', campaignId),
  getGrantsForEntity:  (entityType: string, entityId: number) =>
                         ipcRenderer.invoke('visibility:get-for-entity', entityType, entityId),
  grantVisibility:     (campaignId: number, entityType: string, entityId: number, grantee: number | null) =>
                         ipcRenderer.invoke('visibility:grant', campaignId, entityType, entityId, grantee),
  revokeVisibility:    (entityType: string, entityId: number, grantee: number | null) =>
                         ipcRenderer.invoke('visibility:revoke', entityType, entityId, grantee),
  setEntityAudience:   (campaignId: number, entityType: string, entityId: number, grantees: (number | null)[]) =>
                         ipcRenderer.invoke('visibility:set-audience', campaignId, entityType, entityId, grantees),

  // Preview-as-player: one player's projected bundle, exactly as the portal gets it
  previewPlayerSite:   (campaignId: number, playerId: number) =>
                         ipcRenderer.invoke('publish:preview', campaignId, playerId),

  // The player portal (portal-server/). The DM token stays in the main process.
  getPortalConfig:     (campaignId: number) => ipcRenderer.invoke('portal:get-config', campaignId),
  setPortalConfig:     (campaignId: number, data: { url: string; token?: string }) =>
                         ipcRenderer.invoke('portal:set-config', campaignId, data),
  portalStatus:        (campaignId: number) => ipcRenderer.invoke('portal:status', campaignId),
  pushToPortal:        (campaignId: number) => ipcRenderer.invoke('portal:push', campaignId),
  resetPortalPassword: (campaignId: number, playerId: number) =>
                         ipcRenderer.invoke('portal:reset-password', campaignId, playerId),
  pullFromPortal:      (campaignId: number) => ipcRenderer.invoke('portal:pull', campaignId),

  // Items the DM has given players, and the players' own notes (read-only copy)
  getInventory:        (campaignId: number) => ipcRenderer.invoke('inventory:get-all', campaignId),
  setItemHolders:      (campaignId: number, articleId: number, playerIds: number[]) =>
                         ipcRenderer.invoke('inventory:set-holders', campaignId, articleId, playerIds),
  updateInventoryItem: (id: number, data: { quantity?: number; attuned?: boolean; note?: string }) =>
                         ipcRenderer.invoke('inventory:update', id, data),
  removeInventoryItem: (id: number) => ipcRenderer.invoke('inventory:remove', id),
  getPlayerNotesForArticle: (articleId: number) => ipcRenderer.invoke('players:notes-for-article', articleId),
  getPlayerBuildForArticle: (articleId: number) => ipcRenderer.invoke('players:build-for-article', articleId),
  setSpellbookExtra:   (playerId: number, extra: number) => ipcRenderer.invoke('players:set-spellbook-extra', playerId, extra),
  addBuildComment:     (campaignId: number, playerId: number, text: string) =>
                         ipcRenderer.invoke('portal:add-comment', campaignId, playerId, text),
  deleteBuildComment:  (campaignId: number, playerId: number, commentId: number) =>
                         ipcRenderer.invoke('portal:delete-comment', campaignId, playerId, commentId),

  // Rules: the campaign's Game Rules, the books' content and the party level
  getGameRules:        (campaignId?: number) => ipcRenderer.invoke('rules:get', campaignId),
  setPartyLevel:       (campaignId: number, level: number | null) => ipcRenderer.invoke('rules:set-party-level', campaignId, level),
  // Game Rules: books on (null = all), spells taken out, custom spells
  setRuleBooks:        (campaignId: number, ids: string[] | null) => ipcRenderer.invoke('rules:set-books', campaignId, ids),
  setSpellRemoved:     (campaignId: number, spellId: string, removed: boolean) => ipcRenderer.invoke('rules:set-spell-removed', campaignId, spellId, removed),
  setSubclassRemoved:  (campaignId: number, subclassId: string, removed: boolean) => ipcRenderer.invoke('rules:set-subclass-removed', campaignId, subclassId, removed),
  saveCustomSpell:     (campaignId: number, spell: any) => ipcRenderer.invoke('rules:save-custom-spell', campaignId, spell),
  deleteCustomSpell:   (campaignId: number, spellId: string) => ipcRenderer.invoke('rules:delete-custom-spell', campaignId, spellId),
  saveHomebrew:        (campaignId: number, kind: string, entry: any) => ipcRenderer.invoke('rules:save-homebrew', campaignId, kind, entry),
  deleteHomebrew:      (campaignId: number, entryId: string) => ipcRenderer.invoke('rules:delete-homebrew', campaignId, entryId),
  getRulings:          (campaignId: number) => ipcRenderer.invoke('rules:get-rulings', campaignId),
  setRulings:          (campaignId: number, rulings: any[]) => ipcRenderer.invoke('rules:set-rulings', campaignId, rulings),

  // Native context menus. The template is data only; the renderer keeps the
  // behaviour and dispatches on the id that comes back (null = dismissed).
  popupMenu:           (template: any[]) => ipcRenderer.invoke('menu:popup', template),

  // The table (VTT) window on the player-facing screen. `vttCast` is the only
  // door state goes through — see src/vtt/castChannel.ts.
  vttListDisplays:     ()                        => ipcRenderer.invoke('vtt:list-displays'),
  vttStatus:           ()                        => ipcRenderer.invoke('vtt:status'),
  vttOpen:             (displayId?: number | null) => ipcRenderer.invoke('vtt:open', displayId ?? null),
  vttClose:            ()                        => ipcRenderer.invoke('vtt:close'),
  vttSetFullscreen:    (on: boolean)             => ipcRenderer.invoke('vtt:set-fullscreen', on),
  vttCast:             (msg: any)                => ipcRenderer.invoke('vtt:cast', msg),
  vttResend:           ()                        => ipcRenderer.invoke('vtt:resend'),
  vttReportSize:       (size: { w: number; h: number }) => ipcRenderer.invoke('vtt:report-size', size),

  // VTT scene import (Dungeon Alchemist / Foundry / Universal VTT) and the
  // sight-blocking walls it brings with it.
  importVTTMap:        (owner: { kind: 'article' | 'session' | 'campaign'; id: number }, resume?: unknown) =>
                         ipcRenderer.invoke('vtt:import-map', owner, resume),
  getWalls:            (mapId: number)           => ipcRenderer.invoke('walls:get-all', mapId),
  createWall:          (data: any)               => ipcRenderer.invoke('walls:create', data),
  updateWall:          (id: number, data: any)   => ipcRenderer.invoke('walls:update', id, data),
  deleteWall:          (id: number)              => ipcRenderer.invoke('walls:delete', id),
  clearWalls:          (mapId: number)           => ipcRenderer.invoke('walls:clear', mapId),
  onVTTMessage:        (cb: (msg: any) => void) => {
                         const h = (_e: any, msg: any) => cb(msg)
                         ipcRenderer.on('vtt:message', h)
                         return () => ipcRenderer.removeListener('vtt:message', h)
                       },
  onVTTStatus:         (cb: (status: any) => void) => {
                         const h = (_e: any, status: any) => cb(status)
                         ipcRenderer.on('vtt:status', h)
                         return () => ipcRenderer.removeListener('vtt:status', h)
                       },
})