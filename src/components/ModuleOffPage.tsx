// path: src/components/ModuleOffPage.tsx
// What a tab shows when it points at a section whose module is off for this
// campaign: a persisted tab, a pinned item, the back stack. The tab is kept
// rather than dropped, so turning the module back on restores the layout too.
import { useState } from 'react'
import { moduleDef, enablePatch, type ModuleId } from '../modules/registry'
import { useSetModules } from '../modules/useModules'
import EmptyState from './EmptyState'

export default function ModuleOffPage({ moduleId }: { moduleId: ModuleId }) {
  const def = moduleDef(moduleId)
  const setModules = useSetModules()
  const [busy, setBusy] = useState(false)
  const Icon = def.icon

  const turnOn = async () => {
    setBusy(true)
    try { await setModules(enablePatch(moduleId)) } finally { setBusy(false) }
  }

  return (
    <EmptyState
      style={{ flex: 1 }}
      icon={<Icon size={48} strokeWidth={1} color="var(--border-light)" />}
      title={`${def.label} is off for this campaign`}
      description="Turning it back on brings everything back. Nothing was deleted."
      action={
        <button className="btn btn-primary" onClick={turnOn} disabled={busy}>
          Turn on {def.label}
        </button>
      }
    />
  )
}
