// path: src/components/settings/MapsTableTab.tsx
// Settings > Maps & Screen (renamed from Maps & Table 2026-12-08): fog of war and how the player screen looks. It applies
// to whatever is cast next (and to what is on the table now, since it travels
// with the live calibration).
//
// Not here on purpose: what new pins and regions look like (accent colour at a
// fixed fill strength, see src/utils/mapDefaults.ts), which screen the table
// opens on (always a second display when there is one) and whether the grid shows
// on cast (it keeps whatever it was last set to, see src/utils/castDefaults.ts).
import { useStore } from '../../store/store'
import SwatchPicker from '../SwatchPicker'
import {
  Group, LinkButton, ToggleRow, SubLabel, Hint, SliderRow,
} from './settingsShared'
import { useThrottledCommit } from '../../hooks/useThrottledCommit'
import { castDefaults } from '../../utils/castDefaults'
import { DEFAULT_CALIBRATION, FOG_OPACITY } from '../../vtt/protocol'
import { ShieldCheck, Shield } from 'lucide-react'

/** The little square at the end of a slider row that shows what the value looks like. */
const sample: React.CSSProperties = { width: 46, height: 24, borderRadius: 3, flexShrink: 0, border: '1px solid var(--border)' }

export default function MapsTableTab() {
  const cd = castDefaults.use()
  const calibration = useStore(s => s.tableCalibration)
  const setTableCalibration = useStore(s => s.setTableCalibration)

  const [fogDraft, setFogDraft, flushFog] = useThrottledCommit(
    calibration.fogOpacity, v => setTableCalibration({ fogOpacity: v }))

  // Fog on at cast is the shipped default (castDefaults reads a missing value as on).
  const fogAtDefaults = calibration.fogOpacity === DEFAULT_CALIBRATION.fogOpacity && cd.fogOnCast

  return (
    <div>
      <Group
        title="Fog of war"
        action={!fogAtDefaults
          ? <LinkButton onClick={() => {
              setTableCalibration({ fogOpacity: DEFAULT_CALIBRATION.fogOpacity })
              castDefaults.set({ fogOnCast: true })
            }}>Reset</LinkButton>
          : undefined}
      >
        <ToggleRow
          icon={cd.fogOnCast ? <ShieldCheck size={13} /> : <Shield size={13} />}
          label="Start with fog of war on"
          value={cd.fogOnCast} on="On" off="Off"
          onClick={() => castDefaults.set({ fogOnCast: !cd.fogOnCast })}
          hint="Only affects maps that have walls. On, the players' screen is black until you place the party; off, they see the whole map."
        />

        <div style={{ marginTop: 14 }}>
          <SliderRow
            label="Fog darkness"
            value={fogDraft} min={FOG_OPACITY.min} max={FOG_OPACITY.max} step={FOG_OPACITY.step}
            display={`${Math.round(fogDraft * 100)}%`}
            onChange={setFogDraft} onCommit={flushFog}
            extra={
              <div title="Lit on the left, fogged on the right" style={{
                ...sample,
                background: `linear-gradient(90deg, #6b5d49 50%, color-mix(in srgb, #000 ${Math.round(fogDraft * 100)}%, #6b5d49) 50%)`,
              }} />
            }
          />
        </div>
        <Hint>100% hides everything outside what the party can see. Lower lets a ghost of the map show through.</Hint>
      </Group>

      <Group
        title="Players' screen"
        action={calibration.mapBackdrop !== DEFAULT_CALIBRATION.mapBackdrop
          ? <LinkButton onClick={() => setTableCalibration({ mapBackdrop: DEFAULT_CALIBRATION.mapBackdrop })}>Reset</LinkButton>
          : undefined}
      >
        <SubLabel>Colour around the map</SubLabel>
        <SwatchPicker value={calibration.mapBackdrop} onChange={hex => setTableCalibration({ mapBackdrop: hex })} size={20} gap={5} />
        <Hint>Seen where a map does not fill the screen. Black is the least distracting.</Hint>
      </Group>
    </div>
  )
}
