// path: src/components/SectionCard.tsx
// The titled card the full-page settings-like sections (Game Rules, Players)
// stack their parts in: a small uppercase title, optional controls on the
// right, and the body below a rule.
import type { ReactNode } from 'react'

export default function SectionCard({ title, right, children, id }: {
  title: string
  right?: ReactNode
  children: ReactNode
  id?: string
}) {
  return (
    <section id={id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', marginBottom: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{title}</span>
        <span style={{ flex: 1 }} />
        {right}
      </div>
      <div style={{ padding: '10px 14px' }}>{children}</div>
    </section>
  )
}
