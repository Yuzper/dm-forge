// path: src/components/campaign/CampaignSettingsPage.tsx
// Campaign settings: the campaign's setup, as opposed to its content. Three
// tabs under one header: General (name, system, description, modules), Game
// Rules (books, spells, Home Brew) and Players (roster, given items, portal).
// Game Rules and Players used to be sidebar rows of their own; they're things
// you set up and come back to now and then, so they live here.
//
// Each tab is its own campaignSubView ('settings' | 'rules' | 'players'), so a
// saved tab, a pin or a link ("Game Rules" on the Party card, an article's
// "Players" link) lands on the right one. Switching tabs patches the location
// rather than adding a back step, like switching DM notes pages.
import { useEffect, useState } from 'react'
import { Settings, SlidersHorizontal, Library, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import SectionHeader from '../SectionHeader'
import Card from '../SectionCard'
import ModulePicker from './ModulePicker'
import ModuleOffPage from '../ModuleOffPage'
import GameRulesPage from '../rules/GameRulesPage'
import PlayersPage from '../PlayersPage'
import { useStorePick } from '../../store/store'
import { useModules } from '../../modules/useModules'
import { parseModules, writeModules, type ModuleId, type ModuleState } from '../../modules/registry'

export type SettingsTab = 'settings' | 'rules' | 'players'

const SYSTEMS = ['D&D 5e 2014', 'D&D 5e 2024', 'Other']

const TABS: { key: SettingsTab; label: string; icon: LucideIcon; module?: ModuleId }[] = [
  { key: 'settings', label: 'General',    icon: SlidersHorizontal },
  { key: 'rules',    label: 'Game Rules', icon: Library, module: 'rules' },
  { key: 'players',  label: 'Players',    icon: Users,   module: 'players' },
]

export default function CampaignSettingsPage({ tab, onBack }: { tab: SettingsTab; onBack: () => void }) {
  const { currentCampaign, setCampaignSubView } = useStorePick('currentCampaign', 'setCampaignSubView')
  const { isOn } = useModules()
  if (!currentCampaign) return null

  // A tab whose module is off stays in the strip while it's the one open, so
  // the placeholder below it has a tab to belong to; otherwise it's hidden.
  const tabs = TABS.filter(t => !t.module || isOn(t.module) || t.key === tab)
  const current = TABS.find(t => t.key === tab) ?? TABS[0]
  const off = current.module && !isOn(current.module) ? current.module : null

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 0', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <SectionHeader icon={Settings} title="Campaign settings" onBack={onBack} meta={currentCampaign.name} />
        <nav style={{ display: 'flex', gap: 2, marginTop: 14 }}>
          {tabs.map(t => {
            const active = t.key === current.key
            return (
              <button
                key={t.key}
                onClick={() => setCampaignSubView(t.key)}
                className={active ? '' : 'hover-bg hover-text'}
                style={{
                  position: 'relative',
                  display: 'flex', alignItems: 'center', gap: 7, height: 32, padding: '0 12px',
                  background: active ? 'var(--gold-glow)' : 'transparent',
                  border: 'none', borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0', cursor: 'pointer',
                  color: active ? 'var(--gold)' : 'var(--text-secondary)',
                  fontFamily: 'var(--font-ui)', fontSize: 12.5, fontWeight: active ? 600 : 500,
                  transition: 'all var(--transition)',
                }}
              >
                <t.icon size={13} /> {t.label}
                {active && (
                  <span style={{ position: 'absolute', left: 6, right: 6, bottom: -1, height: 2, borderRadius: 2, background: 'var(--gold)' }} />
                )}
              </button>
            )
          })}
        </nav>
      </div>

      {off ? <ModuleOffPage moduleId={off} />
        : current.key === 'rules' ? <GameRulesPage />
        : current.key === 'players' ? <PlayersPage />
        : <GeneralTab />}
    </div>
  )
}

// ── General ───────────────────────────────────────────────────────────────────
// The fields of the campaigns list's Edit dialog, saved as you go like the rest
// of the page: the name and description when you leave the field, the system and
// the modules as soon as they change.

function GeneralTab() {
  const { currentCampaign: campaign, updateCampaign } = useStorePick('currentCampaign', 'updateCampaign')
  const [name, setName] = useState(campaign?.name ?? '')
  const [description, setDescription] = useState(campaign?.description ?? '')
  const [error, setError] = useState('')

  // Edited elsewhere (the campaigns list's Edit dialog): take the new values.
  useEffect(() => { setName(campaign?.name ?? '') }, [campaign?.name])
  useEffect(() => { setDescription(campaign?.description ?? '') }, [campaign?.description])

  if (!campaign) return null
  const modules = parseModules(campaign.modules)

  const save = async (patch: Parameters<typeof updateCampaign>[1]) => {
    setError('')
    try { await updateCampaign(campaign.id, patch) } catch { setError('Couldn’t save that change.') }
  }
  const commitName = () => {
    const next = name.trim()
    if (!next) { setName(campaign.name); return }
    if (next !== campaign.name) void save({ name: next })
  }
  const commitDescription = () => {
    if (description !== (campaign.description ?? '')) void save({ description })
  }
  const changeModules = (next: ModuleState) => { void save({ modules: writeModules(campaign.modules, next) }) }

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        {error && <div style={{ fontSize: 12, color: 'var(--danger, #c0432f)', marginBottom: 10 }}>{error}</div>}

        <Card title="Campaign">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 0 6px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 200px', gap: 12 }}>
              <div className="input-group">
                <label className="input-label">Name</label>
                <input className="input" value={name} onChange={e => setName(e.target.value)}
                  onBlur={commitName} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
              </div>
              <div className="input-group">
                <label className="input-label">System</label>
                <select className="input" value={campaign.system || SYSTEMS[0]} onChange={e => void save({ system: e.target.value })}>
                  {SYSTEMS.map(s => <option key={s} value={s}>{s}</option>)}
                  {campaign.system && !SYSTEMS.includes(campaign.system) && <option value={campaign.system}>{campaign.system}</option>}
                </select>
              </div>
            </div>
            <div className="input-group">
              <label className="input-label">Description</label>
              <textarea className="input" rows={3} value={description} placeholder="A brief overview of this campaign…"
                onChange={e => setDescription(e.target.value)} onBlur={commitDescription} />
            </div>
            <ModulePicker value={modules} onChange={changeModules} defaultOpen />
          </div>
        </Card>
      </div>
    </div>
  )
}
