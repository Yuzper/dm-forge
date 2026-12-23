// path: src/components/rules/RulingsPage.tsx
// Previous rulings as a page of their own (sidebar row, campaignSubView
// 'rulings'). They used to head Game Rules; Game Rules moved into Campaign
// settings, and the rulings are the part you reach for mid-session, so they kept
// a row one click away. The list itself is RulingsCard.
import { Gavel } from 'lucide-react'
import SectionHeader from '../SectionHeader'
import RulingsCard from './RulingsCard'
import { useStore } from '../../store/store'

export default function RulingsPage({ onBack }: { onBack: () => void }) {
  const campaign = useStore(s => s.currentCampaign)
  if (!campaign) return null
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '20px 32px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <SectionHeader icon={Gavel} title="Rulings" onBack={onBack} />
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8, maxWidth: 820, lineHeight: 1.5 }}>
          The calls you've made at the table, so the next one can match the last.
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        <div style={{ maxWidth: 980, margin: '0 auto' }}>
          <RulingsCard campaignId={campaign.id} />
        </div>
      </div>
    </div>
  )
}
