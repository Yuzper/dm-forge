// path: src/components/PaneView.tsx
// One pane: its tab strip plus the page its active tab points at. Rendered once
// when unsplit, twice side by side when split.
import { Fragment } from 'react'
import { useStorePick } from '../store/store'
import { PaneProvider } from '../context/PaneContext'
import type { PaneId } from '../store/paneRegistry'
import TabStrip from './TabStrip'
import CampaignsPage from '../pages/CampaignsPage'
import CampaignDetailPage from '../pages/CampaignDetailPage'
import SessionPage from '../pages/SessionPage'
import WikiPage from '../pages/WikiPage'
import DMNotesPage from '../pages/DMNotesPage'
import LootTablesPage from '../pages/LootTablesPage'
import RelationsPage from '../pages/RelationsPage'
import TimelinePage from '../pages/TimelinePage'
import SoundboardPage from '../pages/SoundboardPage'
import ModuleOffPage from './ModuleOffPage'
import { moduleForView } from '../modules/registry'
import { useModules } from '../modules/useModules'

function PaneBody({ paneId }: { paneId: PaneId }) {
  const { view, activeTabId, paneIds, activePaneId, focusPane } = useStorePick(
    'view', 'activeTabId', 'paneIds', 'activePaneId', 'focusPane',
  )
  const { isOn } = useModules()
  const split = paneIds.length > 1
  const focused = activePaneId === paneId
  const viewModule = moduleForView(view)
  const moduleOff = viewModule && !isOn(viewModule) ? viewModule : null

  return (
    <div
      data-pane-id={paneId}
      // Capture so a click anywhere in the pane claims focus before the click's
      // own handler runs — the sidebar and Ctrl+T must act on the pane you just
      // clicked into, not the one you left.
      onPointerDownCapture={() => { if (split) focusPane(paneId) }}
      style={{
        flex: 1, minWidth: 0, overflow: 'hidden',
        display: 'flex', flexDirection: 'column',
        // Only mark focus while split; a lone pane is always "the" pane.
        //
        // Three signals rather than one, because this decides where Ctrl+T, the
        // sidebar and every "open in this pane" lands — and a 2px line at the
        // very top edge, next to the window chrome, was easy to miss:
        //   · a thicker gold bar along the top of the focused pane
        //   · a gold-tinted ring around the whole of it, so the boundary reads
        //     even when the top edge is off the eye's path
        //   · the unfocused pane recedes — but only slightly, since the point
        //     of a split is that you can still read the other side
        //
        // Deliberately no background here: the parchment / stone / wood textures
        // are painted on the App root and the panes are transparent over them,
        // so tinting one pane would give the two sides different textures.
        // Opacity recedes it without touching what shows through.
        boxShadow: !split ? 'none'
          : focused
            ? 'inset 0 3px 0 var(--gold), inset 0 0 0 1px var(--border-gold)'
            : 'inset 0 0 0 1px var(--border)',
        opacity: split && !focused ? 0.88 : 1,
        transition: 'opacity 120ms, box-shadow 120ms',
      }}
    >
      <TabStrip paneId={paneId} />
      {/* Keyed by tab: two tabs of the same kind (two relation webs, two
          timelines) are separate pages, so the subtree must remount on a
          switch. Without this they share the page's local state and the
          second tab's contents leak into the first. A Fragment key remounts
          without adding a DOM node, so page layout is untouched. */}
      <Fragment key={activeTabId ?? 'no-tab'}>
        {/* A section whose module is off for this campaign shows a placeholder
            in place of its page; the tab itself stays. */}
        {moduleOff ? <ModuleOffPage moduleId={moduleOff} /> : <>
          {view === 'campaigns'   && <CampaignsPage />}
          {view === 'campaign'    && <CampaignDetailPage />}
          {view === 'session'     && <SessionPage />}
          {view === 'wiki'        && <WikiPage />}
          {view === 'dm-notes'    && <DMNotesPage />}
          {view === 'loot-tables' && <LootTablesPage />}
          {view === 'relations'   && <RelationsPage />}
          {view === 'timeline'    && <TimelinePage />}
          {view === 'soundboard'  && <SoundboardPage />}
        </>}
      </Fragment>
    </div>
  )
}

export default function PaneView({ paneId }: { paneId: PaneId }) {
  return (
    <PaneProvider paneId={paneId}>
      <PaneBody paneId={paneId} />
    </PaneProvider>
  )
}
