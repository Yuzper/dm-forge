// path: src/components/sidebar/SidebarFooter.tsx
// A slim bar of buttons, replacing the six full-width setting rows the sidebar
// used to end with. The first opens SettingsModal (Backup & restore is its Data
// tab; the footer's own shortcut to it was removed 2026-12-07). The second
// toggles the players' screen (VTT "table") panel, which is its own floating
// widget rather than a settings tab because it is used *during* play. A dot on
// it says the players can see a map right now. The version sits in the tail.
import { useState } from 'react'
import { Settings, PanelLeftClose, ScreenShare } from 'lucide-react'
import { useStore } from '../../store/store'
import { useModules } from '../../modules/useModules'

export default function SidebarFooter({ rail = false, version = '', onCollapse }: {
  /** Rail mode stacks the buttons instead of laying them out in a row. */
  rail?: boolean
  version?: string
  /** Expanded sidebar only — the rail renders its own expand button. */
  onCollapse?: () => void
}) {
  const setSettingsTab = useStore(s => s.setSettingsTab)
  const setTableCastOpen = useStore(s => s.setTableCastOpen)
  const tableCastOpen = useStore(s => s.tableCastOpen)
  const showing = useStore(s => (s.tableStatus.open && s.castMapId != null ? s.castMapName : null))
  // The table panel is the Table module's; isOn also needs Maps for it.
  const tableOn = useModules().isOn('table')

  const buttons = (
    <>
      <FooterButton
        icon={<Settings size={15} />} title="Appearance & settings"
        onClick={() => setSettingsTab('appearance')}
      />
      {tableOn && (
        <FooterButton
          icon={<ScreenShare size={15} />}
          title={showing ? `Players' screen — showing ${showing}` : "Players' screen"}
          active={tableCastOpen}
          dot={showing != null}
          onClick={() => setTableCastOpen(!tableCastOpen)}
        />
      )}
    </>
  )

  if (rail) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        {buttons}
      </div>
    )
  }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 2,
      padding: '6px 8px', borderTop: '1px solid var(--border)', flexShrink: 0,
    }}>
      {onCollapse && (
        <FooterButton icon={<PanelLeftClose size={15} />} title="Collapse sidebar" onClick={onCollapse} />
      )}
      {buttons}
      <div style={{
        marginLeft: 'auto', paddingRight: 4, fontSize: 10, letterSpacing: '0.04em',
        color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        v{version}
      </div>
    </div>
  )
}

function FooterButton({ icon, title, onClick, active = false, dot = false }: {
  icon: React.ReactNode
  title: string
  onClick: () => void
  /** Lit while the thing this opens is on screen. */
  active?: boolean
  /** A small accent dot in the corner: something is live. */
  dot?: boolean
}) {
  const [hovered, setHovered] = useState(false)
  return (
    <button
      onClick={onClick}
      title={title}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative', width: 30, height: 30, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // Open = an accent tint, so it reads as "on" rather than just hovered.
        background: active ? 'color-mix(in srgb, var(--gold) 14%, transparent)' : hovered ? 'var(--bg-hover)' : 'transparent',
        border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
        color: hovered || active ? 'var(--gold)' : 'var(--text-muted)',
        transition: 'background var(--transition), color var(--transition)',
      }}
    >
      {icon}
      {dot && (
        <span style={{
          position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: '50%',
          background: 'var(--gold)', boxShadow: '0 0 0 2px var(--bg-surface)',
        }} />
      )}
    </button>
  )
}
