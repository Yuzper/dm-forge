// path: src/components/POIPanel.tsx
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useStore, useStorePick } from '../store/store'
import { useMapContext } from '../context/MapContext'
import { X, PackageOpen, BookOpen, Plus, Landmark, Pin } from 'lucide-react'
import LootTableView from './LootTableView'
import { POI_TYPE_LIST } from '../constants/POITypes'
import RichEditor from './RichEditor'
import LootTableEditor from './LootTableEditor'
import LootResultModal from './LootResultModal'
import type { POIType, LootItem, MasterLootTable } from '../types'
import { parseLootTable, generateLoot } from '../types'
import CombatPanel from './CombatPanel'
import SectionDivider from './SectionDivider'
import { useConfirmDelete } from '../hooks/useConfirmDelete'
import { useModules } from '../modules/useModules'

const POI_TO_ARTICLE_TYPE: Partial<Record<string, string>> = {
  location:  'location',
  character: 'character',
  item:      'item',
  quest:     'quest',
  event:     'event',
}

export default function POIPanel({ readMode }: { readMode?: boolean }) {
  const { selectedPOI, poiPanelOpen, selectPOI, updatePOI, deletePOI, currentMap } = useMapContext()
  // The campaign's whole article index. (This used to read the pane's wiki list,
  // which follows the wiki's type filter and search, so a filtered wiki hid the
  // pin's linked article and loot links.)
  const { allArticles: articles, navigateToArticleByTitle, currentCampaign } = useStorePick(
    'allArticles', 'navigateToArticleByTitle', 'currentCampaign',
  )
  const { isOn } = useModules()
  // Combat pins run the Rules & Combat tracker; pin loot is Random Tables.
  const rulesOn = isOn('rules'), lootOn = isOn('loot-tables')

  const [label, setLabel] = useState('')
  const [poiType, setPoiType] = useState<POIType>('location')
  const [content, setContent] = useState('')
  const [lootTableJson, setLootTableJson] = useState('')
  const [lootTableId, setLootTableId] = useState<number | null>(null)
  const [masterTables, setMasterTables] = useState<MasterLootTable[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const { confirming: confirmDelete, trigger: triggerDelete } = useConfirmDelete()
  const [lootResult, setLootResult] = useState<LootItem[] | null>(null)
  // Item names the loot editor offers, from the index already in memory
  // rather than three article-list queries each time the panel opens.
  const lootSuggestions = useMemo(() => articles
    .filter(a => a.article_type === 'item' || a.article_type === 'artifact' || a.article_type === 'note')
    .map(a => a.title).sort(), [articles])

  useEffect(() => {
    if (!currentCampaign || !lootOn) return
    window.api.getLootTables(currentCampaign.id).then(setMasterTables)
  }, [currentCampaign?.id, lootOn])

  useEffect(() => {
    if (selectedPOI) {
      setLabel(selectedPOI.label)
      setPoiType(selectedPOI.poi_type)
      setContent(selectedPOI.content)
      setLootTableJson(selectedPOI.loot_table || '{"name":"Loot","items":[]}')
      setLootTableId(selectedPOI.loot_table_id ?? null)
      setDirty(false)
      setLootResult(null)
    }
  }, [selectedPOI?.id])

  const save = useCallback(async () => {
    if (!selectedPOI || !dirty) return
    setSaving(true)
    await updatePOI(selectedPOI.id, { label, poi_type: poiType, content, loot_table: lootTableJson, loot_table_id: lootTableId })
    setDirty(false)
    setSaving(false)
  }, [selectedPOI, dirty, label, poiType, content, lootTableJson, lootTableId, updatePOI])

  useEffect(() => {
    if (!dirty) return
    const timer = setTimeout(save, 1500)
    return () => clearTimeout(timer)
  }, [dirty, label, poiType, content, lootTableJson, lootTableId])

  const handleClose = async () => {
    if (dirty && selectedPOI) {
      setSaving(true)
      await updatePOI(selectedPOI.id, { label, poi_type: poiType, content, loot_table: lootTableJson, loot_table_id: lootTableId })
      setSaving(false)
    }
    selectPOI(null)
  }

  const handleGenerateLoot = () => {
    const table = parseLootTable(lootTableJson)
    const masterTable = masterTables.find(t => t.id === lootTableId)
    let masterItems: LootItem[] = []
    if (masterTable) { try { masterItems = JSON.parse(masterTable.items) } catch {} }
    const result = generateLoot([...masterItems, ...table.items])
    setLootResult(result)
  }

  const typeInfo = POI_TYPE_LIST.find(t => t.value === poiType) || POI_TYPE_LIST[0]
  const TypeIcon = typeInfo.icon

  if (!poiPanelOpen || !selectedPOI) return null

  if (selectedPOI.poi_type === 'combat' && rulesOn) {
    return <CombatPanel readMode={readMode} />
  }

  const lootTable = parseLootTable(lootTableJson)
  const masterTable = masterTables.find(t => t.id === lootTableId)
  const hasLootItems = lootTable.items.length > 0 || !!masterTable
  const linkedArticleType = POI_TO_ARTICLE_TYPE[selectedPOI.poi_type]
  const linkedArticle = linkedArticleType
    ? articles.find(a =>
        a.title.toLowerCase() === selectedPOI.label.toLowerCase() &&
        a.article_type === linkedArticleType
      )
    : undefined

  return (
    <div style={{
      width: 'var(--panel-width)',
      background: 'var(--bg-surface)',
      borderLeft: '1px solid var(--border)',
      display: 'flex', flexDirection: 'column',
      flexShrink: 0, animation: 'slideIn 200ms ease', overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '12px 16px', borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', gap: 10,
        flexShrink: 0, background: 'var(--bg-elevated)',
      }}>
        <div style={{ width: 28, height: 28, borderRadius: 4, background: `${typeInfo.color}22`, border: `1px solid ${typeInfo.color}55`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <TypeIcon size={14} color={typeInfo.color} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <input
            value={label}
            onChange={e => { setLabel(e.target.value); setDirty(true) }}
            readOnly={readMode}
            style={{
              background: 'transparent', border: 'none', outline: 'none',
              color: 'var(--text-primary)', fontFamily: 'var(--font-display)',
              fontSize: 15, width: '100%', letterSpacing: '0.02em',
              cursor: readMode ? 'default' : 'text',
            }}
            placeholder="Location name…"
          />
        </div>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          {dirty && !readMode && (
            <button className="btn btn-sm" onClick={save} disabled={saving} style={{ padding: '3px 8px', fontSize: 11 }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
          {!readMode && (
            <button
              className="btn btn-sm btn-danger"
              onClick={() => triggerDelete(async () => { if (selectedPOI) await deletePOI(selectedPOI.id) })}
              style={{ padding: '3px 8px', fontSize: 11, border: confirmDelete ? '1px solid var(--crimson)' : undefined }}
            >
              {confirmDelete ? 'Confirm delete' : 'Delete'}
            </button>
          )}
          <button className="btn btn-ghost btn-icon btn-sm" onClick={handleClose} title="Close" disabled={saving}>
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Type picker — edit mode only */}
      {!readMode && (
        <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {POI_TYPE_LIST.filter(t => t.value !== 'combat' || rulesOn || selectedPOI.poi_type === 'combat').map(t => {
              const Icon = t.icon
              const active = t.value === poiType
              return (
                <button
                  key={t.value}
                  onClick={() => { setPoiType(t.value); setDirty(true) }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 5,
                    padding: '4px 9px', borderRadius: 99,
                    border: `1px solid ${active ? t.color + '88' : 'var(--border-light)'}`,
                    background: active ? t.color + '18' : 'transparent',
                    color: active ? t.color : 'var(--text-muted)',
                    fontSize: 11, fontWeight: 500, cursor: 'pointer',
                    transition: 'all 120ms ease', letterSpacing: '0.03em',
                  }}
                >
                  <Icon size={10} /> {t.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Layer badge — only meaningful on attached wiki maps */}
      {currentMap?.attached ? (
        <div style={{
          padding: '7px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0,
          display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, color: 'var(--text-muted)',
        }}>
          {selectedPOI.layer_id == null ? (
            <>
              <Landmark size={11} style={{ color: 'var(--gold-dim)', flexShrink: 0 }} />
              <span>Place POI — part of {currentMap.article_title ?? 'the location'}, shown on every visit</span>
            </>
          ) : (
            <>
              <Pin size={11} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1 }}>This visit's POI</span>
              {!readMode && (
                <button
                  onClick={() => {
                    updatePOI(selectedPOI.id, { layer_id: null })
                    // Reveal the base layer so the freshly pinned POI doesn't vanish.
                    const s = useStore.getState()
                    if (!s.showBaseLayer) s.toggleBaseLayer()
                  }}
                  title="Move to the place's base layer so it shows on every visit"
                  style={{
                    display: 'flex', alignItems: 'center', gap: 4, background: 'none',
                    border: '1px solid var(--border-light)', borderRadius: 99,
                    padding: '2px 9px', fontSize: 10, color: 'var(--text-muted)',
                    cursor: 'pointer', transition: 'all var(--transition)', flexShrink: 0,
                  }}
                  className="hover-gold-border"
                >
                  <Landmark size={10} /> Pin to place
                </button>
              )}
            </>
          )}
        </div>
      ) : null}

      {/* Scrollable content area */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>

        {/* Rich editor */}
        <div style={{ flexShrink: 0 }}>
          <RichEditor
            key={selectedPOI.id}
            content={selectedPOI.content}
            onChange={v => { setContent(v); setDirty(true) }}
            placeholder="Describe this location… what do the players see? hear? smell?"
            readOnly={readMode}
            expandable
            dropCapId={`poi:${selectedPOI.id}`}
          />
        </div>

        {/* ── Article link ── */}
        {linkedArticleType && currentCampaign && (
          <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
            {linkedArticle ? (
              <button
                className="btn btn-sm"
                style={{ width: '100%', justifyContent: 'center', gap: 6 }}
                onClick={() => navigateToArticleByTitle(selectedPOI.label)}
              >
                <BookOpen size={12} /> Open Article: {linkedArticle.title}
              </button>
            ) : (
              <button
                className="btn btn-sm btn-ghost"
                style={{ width: '100%', justifyContent: 'center', gap: 6 }}
                onClick={async () => {
                  await window.api.createArticle({
                    campaign_id: currentCampaign.id,
                    title: selectedPOI.label,
                    article_type: linkedArticleType as any,
                  })
                  navigateToArticleByTitle(selectedPOI.label)
                }}
              >
                <Plus size={12} /> Create {linkedArticleType} article
              </button>
            )}
          </div>
        )}

        {/* ── Loot section: the Random Tables module's ── */}
        {lootOn && (
          <div style={{ padding: '0 14px 20px' }}>
            <SectionDivider label={lootTable.name || 'Loot'} margin="8px 0 14px" />

            {readMode ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(() => {
                  if (!masterTable) return null
                  let masterItems: LootItem[] = []
                  try { masterItems = JSON.parse(masterTable.items) } catch {}
                  if (masterItems.length === 0) return null
                  return (
                    <LootTableView
                      label={`From ${masterTable.name}`}
                      items={masterItems}
                      tableBadge={masterTable.name}
                      wikiTitles={articles.map(a => a.title)}
                      onItemClick={name => {
                        if (articles.some(a => a.title.toLowerCase() === name.toLowerCase()))
                          navigateToArticleByTitle(name)
                      }}
                    />
                  )
                })()}

                <LootTableView
                  label={masterTable ? 'Extra drops' : (lootTable.name || 'Loot')}
                  items={lootTable.items}
                  wikiTitles={articles.map(a => a.title)}
                  onItemClick={name => {
                    if (articles.some(a => a.title.toLowerCase() === name.toLowerCase()))
                      navigateToArticleByTitle(name)
                  }}
                  emptyMessage="No loot table — switch to Edit to add items"
                />

                {hasLootItems && (
                  <button
                    className="btn btn-sm"
                    onClick={handleGenerateLoot}
                    style={{ alignSelf: 'flex-start', gap: 6 }}
                  >
                    <PackageOpen size={12} /> Generate Loot
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>Base table</div>
                  <select
                    className="input"
                    style={{ fontSize: 12, width: '100%' }}
                    value={lootTableId ?? ''}
                    onChange={e => { setLootTableId(e.target.value ? parseInt(e.target.value) : null); setDirty(true) }}
                  >
                    <option value="">— None (inline items only) —</option>
                    {(['location', 'creature', 'vendor', 'custom'] as const).map(cat => {
                      const group = masterTables.filter(t => t.category === cat)
                      if (group.length === 0) return null
                      const labels: Record<string, string> = {
                        location: 'Location', creature: 'Creature',
                        vendor: 'Vendor', custom: 'Custom',
                      }
                      return (
                        <optgroup key={cat} label={labels[cat]}>
                          {group.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </optgroup>
                      )
                    })}
                  </select>
                </div>

                <LootTableEditor
                  value={lootTable}
                  onChange={t => { setLootTableJson(JSON.stringify(t)); setDirty(true) }}
                  suggestions={lootSuggestions}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ padding: '8px 14px', borderTop: '1px solid var(--border)', flexShrink: 0, display: 'flex', gap: 12, fontSize: 11, color: 'var(--text-muted)' }}>
        <span>x: {selectedPOI.x.toFixed(1)}%</span>
        <span>y: {selectedPOI.y.toFixed(1)}%</span>
        {!dirty && <span style={{ marginLeft: 'auto', color: 'var(--gold-dim)' }}>Saved</span>}
      </div>

      {lootResult && (
        <LootResultModal
          creatureName={label || 'Loot'}
          items={lootResult}
          onClose={() => setLootResult(null)}
          onRegenerate={handleGenerateLoot}
        />
      )}
    </div>
  )
}