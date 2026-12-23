// path: src/pages/CampaignDetailPage.tsx
import { useState, useEffect } from 'react'
import { useStore, useStorePick } from '../store/store'
import { Map } from 'lucide-react'
import HubWorldMap from '../components/campaign/HubWorldMap'
import MapHubView from '../components/campaign/MapHub'
import SessionsView from '../components/campaign/SessionsView'
import CodexHub from '../components/campaign/CodexHub'
import CampaignSettingsPage from '../components/campaign/CampaignSettingsPage'
import RulingsPage from '../components/rules/RulingsPage'
import ModuleOffPage from '../components/ModuleOffPage'
import {
  type HubPanelKey, HUB_PANEL_DEFAULTS, loadHubPanels, saveHubPanels, effectiveHubPanels,
  HubSettingsMenu, ActiveQuestsPanel, ClocksPanel,
} from '../components/campaign/HubPanels'
import { countLabel, NAV_ITEMS } from '../constants/sections'
import { useModules } from '../modules/useModules'
import { useSidebarNav } from '../components/sidebar/sidebarShared'
import type { CampaignOverview } from '../types'

// ── Nav Dock Card ─────────────────────────────────────────────────────────────

function NavDockCard({ icon, title, stat, onClick, accent }: {
  icon: React.ReactNode; title: string; stat?: string; onClick: () => void; accent: string
}) {
  const [hovered, setHovered] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        padding: '11px 8px 9px',
        background: hovered ? 'var(--bg-elevated)' : 'var(--bg-surface)',
        // color-mix rather than appending hex alpha, so `accent` can be a CSS
        // variable (appending "66" to var(--gold) was invalid and dropped).
        border: `1px solid ${hovered ? `color-mix(in srgb, ${accent} 40%, transparent)` : 'var(--border)'}`,
        borderRadius: 'var(--radius-md)',
        cursor: 'pointer',
        transition: 'all 140ms ease',
        boxShadow: hovered ? `0 0 16px color-mix(in srgb, ${accent} 7%, transparent)` : 'none',
        minWidth: 0,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div style={{
        width: 32, height: 32, borderRadius: 'var(--radius-sm)',
        background: `color-mix(in srgb, ${accent} 9.4%, transparent)`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: accent,
        opacity: hovered ? 1 : 0.75,
        transition: 'opacity 140ms ease',
        flexShrink: 0,
      }}>
        {icon}
      </div>
      <div style={{ fontSize: 11, color: hovered ? 'var(--text-primary)' : 'var(--text-secondary)', transition: 'color 140ms ease', whiteSpace: 'nowrap' }}>
        {title}
      </div>
      {stat && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{stat}</div>
      )}
    </button>
  )
}

// ── Hub layout preference ──────────────────────────────────────────────────────
// 'map' = full-bleed map hub, 'classic' = the original panel grid. Stored per
// campaign in localStorage alongside the hub panel preferences.

export type HubLayout = 'map' | 'classic'

function loadHubLayout(campaignId: number): HubLayout {
  return localStorage.getItem(`hub-layout-${campaignId}`) === 'classic' ? 'classic' : 'map'
}

function saveHubLayout(campaignId: number, layout: HubLayout) {
  localStorage.setItem(`hub-layout-${campaignId}`, layout)
}

// ── Campaign Detail Page ───────────────────────────────────────────────────────

export default function CampaignDetailPage() {
  const { currentCampaign, sessions } = useStorePick('currentCampaign', 'sessions')
  const { campaignSubView: subView, setCampaignSubView: setSubView } = useStorePick(
    'campaignSubView', 'setCampaignSubView',
  )
  const setHintContext = useStore(s => s.setHintContext)
  const { isOn } = useModules()
  const mapsOn = isOn('maps')
  useEffect(() => {
    setHintContext(subView === 'hub' ? (mapsOn ? 'campaign-hub' : 'codex-hub') : null)
    return () => setHintContext(null)
  }, [subView, mapsOn, setHintContext])
  // The sidebar's own list, so Rulings (and whatever a module adds there) land
  // in the dock too.
  const nav = useSidebarNav()
  const [overview, setOverview] = useState<CampaignOverview | null>(null)
  const dockStat = (key: string): string | undefined => {
    const plural = (n: number, word: string) => (n > 0 ? `${n} ${word}${n !== 1 ? 's' : ''}` : undefined)
    if (key === 'sessions') return plural(sessions.length, 'session')
    const section = NAV_ITEMS.find(i => i.view === key)
    return section ? countLabel(section, overview) : undefined
  }
  // null while loading — avoids flashing the classic layout before switching to the map hub
  const [hasMap, setHasMap] = useState<boolean | null>(null)
  const [hubLayout, setHubLayout] = useState<HubLayout>(() =>
    currentCampaign ? loadHubLayout(currentCampaign.id) : 'map'
  )
  const [storedPanels, setHubPanels] = useState<Record<HubPanelKey, boolean>>(() =>
    currentCampaign ? loadHubPanels(currentCampaign.id) : { ...HUB_PANEL_DEFAULTS }
  )
  // What the hub actually shows: the DM's Customise choices, minus panels whose
  // module is off. The choice itself is kept, so the panel returns with it.
  const { panels: hubPanels, hidden: hiddenPanels } = effectiveHubPanels(storedPanels, isOn)

  useEffect(() => {
    if (currentCampaign) {
      setHubPanels(loadHubPanels(currentCampaign.id))
      setHubLayout(loadHubLayout(currentCampaign.id))
    }
  }, [currentCampaign?.id])

  const switchLayout = (layout: HubLayout) => {
    if (!currentCampaign) return
    saveHubLayout(currentCampaign.id, layout)
    setHubLayout(layout)
  }

  const togglePanel = (key: HubPanelKey, value: boolean) => {
    if (!currentCampaign) return
    setHubPanels(prev => {
      const next = { ...prev, [key]: value }
      saveHubPanels(currentCampaign.id, next)
      return next
    })
  }

  useEffect(() => {
    if (!currentCampaign) return
    setHasMap(null)
    window.api.getCampaignOverview(currentCampaign.id).then(o => {
      setOverview(o)
      setHasMap(o.worldMaps > 0)
    })
  }, [currentCampaign?.id])

  if (!currentCampaign) return null

  if (subView === 'sessions') {
    return <SessionsView onBack={() => setSubView('hub')} />
  }

  // Campaign settings is one page; General, Game Rules and Players are its tabs.
  // A tab whose module is off shows the placeholder inside the page.
  if (subView === 'settings' || subView === 'rules' || subView === 'players') {
    return <CampaignSettingsPage tab={subView} onBack={() => setSubView('hub')} />
  }

  // Rulings belong to Rules & Combat; a tab left on them after the module was
  // turned off shows the placeholder, like a section.
  if (subView === 'rulings') {
    return isOn('rules') ? <RulingsPage onBack={() => setSubView('hub')} /> : <ModuleOffPage moduleId="rules" />
  }

  // Without Maps the campaign's front page is its wiki.
  if (!mapsOn) {
    return <CodexHub panels={hubPanels} hidden={hiddenPanels} onTogglePanel={togglePanel} overview={overview} />
  }

  // Map-first hub: the world map fills the view with panels floating above it.
  // Falls back to the classic grid when the campaign has no map, the map panel
  // is off, or the user prefers the classic layout.
  const wantsMapHub = hubPanels.worldMap && hubLayout === 'map'
  if (wantsMapHub && hasMap === null) return null
  if (wantsMapHub && hasMap) {
    return (
      <MapHubView
        panels={hubPanels}
        onHasMapsChange={setHasMap}
        onSwitchLayout={() => switchLayout('classic')}
        overview={overview}
      />
    )
  }

  const showRightPanels = hubPanels.activeQuests || hubPanels.clocks
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{ padding: '28px 40px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span className="badge badge-gold">{currentCampaign.system}</span>
            </div>
            <h1 style={{ fontSize: 28, letterSpacing: '0.04em' }}>{currentCampaign.name}</h1>
          </div>
          <div style={{ paddingTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            {hasMap && hubPanels.worldMap && (
              <button
                onClick={() => switchLayout('map')}
                title="Switch to the map-focused hub"
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 99, fontSize: 11, background: 'transparent', border: '1px solid var(--border-light)', color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 120ms ease' }}
                className="hover-gold-border"
              >
                <Map size={11} /> Map view
              </button>
            )}
            <HubSettingsMenu panels={hubPanels} hidden={hiddenPanels} onChange={togglePanel} />
          </div>
        </div>
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 36px 20px' }}>

        {/* Top row: map left, panels right */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: hubPanels.worldMap && showRightPanels ? '1fr 290px' : '1fr',
          gap: 16,
          marginBottom: 16,
          alignItems: 'start',
        }}>
          {hubPanels.worldMap && <HubWorldMap onHasMapsChange={setHasMap} />}
          {showRightPanels && (
            <div style={{
              display: 'flex', flexDirection: 'column', gap: 12,
              maxHeight: hubPanels.worldMap ? 520 : undefined,
              overflowY: 'auto',
              paddingRight: 2,
            }}>
              {hubPanels.activeQuests && <ActiveQuestsPanel />}
              {hubPanels.clocks && <ClocksPanel />}
            </div>
          )}
        </div>
      </div>

      {/* Nav dock */}
      <div style={{ flexShrink: 0, borderTop: '1px solid var(--border)', padding: '14px 36px 16px', display: 'flex', gap: 10 }}>
        {nav.map(({ key, label, icon: Icon, onClick }) => {
          return (
            <NavDockCard
              key={key} icon={<Icon size={16} />} title={label} accent="var(--gold)"
              stat={dockStat(key)}
              onClick={onClick}
            />
          )
        })}
      </div>
    </div>
  )
}
