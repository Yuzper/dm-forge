// path: src/components/campaign/ModulePicker.tsx
// Which optional modules a campaign uses, in the new- and edit-campaign dialog.
// A form control, so the per-module choices are native checkboxes and the
// presets are ChoiceTiles (docs/ui-conventions.md). What "off" means is in
// src/modules/registry.ts: hidden, never deleted.
import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { MODULES, isModuleOn, allModules, moduleDef, type ModuleState } from '../../modules/registry'
import { ChoiceTiles } from '../settings/settingsShared'

type Preset = 'all' | 'nomaps' | 'core' | 'custom'

const PRESETS: { key: Preset; label: string; hint: string }[] = [
  { key: 'all',    label: 'Everything',      hint: 'Every module on' },
  { key: 'nomaps', label: 'No maps',         hint: "Every module but Maps and Players' screen, for theatre-of-the-mind play. The hub becomes the wiki-first Codex." },
  { key: 'core',   label: 'Wiki & Sessions', hint: 'Every module off: just the wiki and your sessions' },
]

const PRESET_STATE: Record<Exclude<Preset, 'custom'>, ModuleState> = {
  all: allModules(true),
  nomaps: { ...allModules(true), maps: false, table: false },
  core: allModules(false),
}

/** The preset whose modules are exactly the ones on here, else 'custom'. */
function presetOf(value: ModuleState): Preset {
  const match = (Object.keys(PRESET_STATE) as Exclude<Preset, 'custom'>[]).find(p =>
    MODULES.every(m => isModuleOn(value, m.id) === isModuleOn(PRESET_STATE[p], m.id)))
  return match ?? 'custom'
}

export default function ModulePicker({ value, onChange, defaultOpen = false }: {
  value: ModuleState
  onChange: (next: ModuleState) => void
  /** Show the per-module list straight away rather than behind "Customise". */
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const onCount = MODULES.filter(m => isModuleOn(value, m.id)).length
  const preset = presetOf(value)
  const summary = preset === 'custom' ? `${onCount} of ${MODULES.length} modules on. ` : ''

  return (
    <div className="input-group">
      <div className="input-label">Modules</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <ChoiceTiles<Preset>
          options={PRESETS}
          value={preset}
          width={128}
          onChange={p => { if (p !== 'custom') onChange({ ...PRESET_STATE[p] }) }}
        />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Customise
        </button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {summary}Wiki and Sessions are always on. Turning a module off hides it; nothing is deleted.
      </div>

      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
          {MODULES.map(m => {
            const on = isModuleOn(value, m.id)
            // A module whose requirement is off shows as off and can't be ticked;
            // its own choice is kept, so it comes back with the requirement.
            const missing = (m.requires ?? []).filter(r => !isModuleOn(value, r))
            const blocked = missing.length > 0
            const Icon = m.icon
            return (
              <label key={m.id} style={{
                display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 9px',
                border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
                cursor: blocked ? 'not-allowed' : 'pointer', userSelect: 'none',
              }}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={blocked}
                  onChange={e => onChange({ ...value, [m.id]: e.target.checked })}
                  style={{ width: 14, height: 14, marginTop: 1, flexShrink: 0 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5,
                    color: blocked ? 'var(--text-muted)' : 'var(--text-primary)',
                  }}>
                    <Icon size={12} color={on ? 'var(--gold)' : 'var(--text-muted)'} style={{ flexShrink: 0 }} />
                    {m.label}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.35, marginTop: 2 }}>
                    {blocked ? `Needs ${missing.map(r => moduleDef(r).label).join(' and ')}.` : m.description}
                  </div>
                </div>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}
