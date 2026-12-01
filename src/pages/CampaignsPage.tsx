// path: src/pages/CampaignsPage.tsx
import { useState, useRef } from 'react'
import { useStorePick } from '../store/store'
import { Plus, Sword, BookOpen, ChevronRight, MoreHorizontal, Trash2, Pencil } from 'lucide-react'
import type { Campaign } from '../types'
import { useMenuClose } from '../hooks/useMenuClose'
import Modal from '../components/Modal'
import EmptyState from '../components/EmptyState'
import { STARTER_MONSTERS as MONSTERS_2014 } from '../data/starter_monsters_2014'
import { STARTER_MONSTERS as MONSTERS_2024 } from '../data/starter_monsters_2024'
import { useContextMenu } from '../hooks/useContextMenu'
import { truncate } from '../utils/contextMenus'
import ModulePicker from '../components/campaign/ModulePicker'
import { parseModules, writeModules, isModuleOn, type ModuleState } from '../modules/registry'

const SYSTEMS = ['D&D 5e 2014', 'D&D 5e 2024', 'Other']

const MONSTER_COUNTS: Record<string, number> = {
  'D&D 5e 2014': MONSTERS_2014.length,
  'D&D 5e 2024': MONSTERS_2024.length,
}

const PLACEHOLDERS = [
  'The Lost Mines of Phandelver…',
  'Curse of Strahd…',
  'Storm King\'s Thunder…',
  'Tomb of Annihilation…',
  'Waterdeep: Dragon Heist…',
  'Baldur\'s Gate: Descent into Avernus…'
]

/**
 * New and Edit share one form. Only a new campaign offers starter monsters,
 * and only there does the system pre-set a module: "Other" unticks Rules &
 * Combat, since stat blocks and spells are 5e content. An existing campaign
 * keeps the modules its DM chose whatever the system says.
 */
function CampaignFormModal({ campaign, onClose }: { campaign?: Campaign; onClose: () => void }) {
  const { createCampaign, updateCampaign } = useStorePick('createCampaign', 'updateCampaign')
  const isNew = !campaign
  const [name, setName] = useState(campaign?.name ?? '')
  const [description, setDescription] = useState(campaign?.description ?? '')
  const [system, setSystem] = useState(campaign?.system ?? 'D&D 5e 2014')
  const [modules, setModules] = useState<ModuleState>(() => parseModules(campaign?.modules))
  const [seedMonsters, setSeedMonsters] = useState(true)
  const [saving, setSaving] = useState(false)
  // Picked once rather than on every render; it shows whenever the name is empty.
  const [placeholder] = useState(() => PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)])

  // Starter monsters are stat-block creatures, so they need Rules & Combat.
  const rulesOn = isModuleOn(modules, 'rules')
  const canSeed = system !== 'Other' && rulesOn

  const changeSystem = (next: string) => {
    if (isNew) {
      setSeedMonsters(next !== 'Other')
      // Only crossing to or from "Other" touches the module; 2014 ↔ 2024 doesn't.
      if ((next === 'Other') !== (system === 'Other')) {
        setModules(m => ({ ...m, rules: next !== 'Other' }))
      }
    }
    setSystem(next)
  }

  const handleSubmit = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      const data = { name: name.trim(), description, system, modules: writeModules(campaign?.modules, modules) }
      if (campaign) await updateCampaign(campaign.id, data)
      else await createCampaign(data, seedMonsters && canSeed)
      onClose()
    } catch {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={isNew ? 'New Campaign' : 'Edit Campaign'}
      onClose={onClose}
      style={{ width: 520 }}
    >
      {/* With the module list open the form can outgrow a short window. Only the
          fields scroll: the title, the buttons and the Journal frame (drawn on
          .modal itself) stay put. The 3px inset keeps focus rings unclipped. */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: 16,
        maxHeight: 'calc(90vh - 170px)', overflowY: 'auto', padding: 3, margin: -3,
      }}>
        <div className="input-group">
          <label className="input-label">Campaign Name</label>
          <input className="input" placeholder={isNew ? placeholder : undefined} value={name} onChange={e => setName(e.target.value)} autoFocus onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
        </div>
        <div className="input-group">
          <label className="input-label">System</label>
          <select className="input" value={system} onChange={e => changeSystem(e.target.value)}>
            {SYSTEMS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="input-group">
          <label className="input-label">Description</label>
          <textarea className="input" placeholder={isNew ? 'A brief overview of this campaign…' : undefined} value={description} onChange={e => setDescription(e.target.value)} rows={3} />
        </div>
        {isNew && (
          <label style={{
            display: 'flex', alignItems: 'center', gap: 10,
            cursor: canSeed ? 'pointer' : 'not-allowed', userSelect: 'none',
            padding: '10px 12px',
            background: seedMonsters && canSeed ? 'var(--bg-active)' : 'var(--bg-elevated)',
            border: `1px solid ${seedMonsters && canSeed ? 'var(--border-gold)' : 'var(--border-light)'}`,
            borderRadius: 'var(--radius-md)',
            transition: 'all 120ms ease',
          }}>
            <input
              type="checkbox"
              checked={seedMonsters && canSeed}
              disabled={!canSeed}
              onChange={e => setSeedMonsters(e.target.checked)}
              style={{ width: 15, height: 15, cursor: canSeed ? 'pointer' : 'not-allowed', flexShrink: 0 }}
            />
            <div>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', fontFamily: 'var(--font-ui)' }}>
                Seed starter monsters
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                {system === 'Other'
                  ? 'Not available for custom systems'
                  : !rulesOn
                    ? 'Needs the Rules & Combat module'
                    : `Adds ${MONSTER_COUNTS[system]} creature articles to your wiki`}
              </div>
            </div>
          </label>
        )}
        <ModulePicker value={modules} onChange={setModules} defaultOpen={!isNew} />
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={handleSubmit} disabled={!name.trim() || saving}>
          {isNew
            ? (saving ? 'Creating…' : 'Create Campaign')
            : (saving ? 'Saving…' : 'Save')}
        </button>
      </div>
    </Modal>
  )
}

function DeleteCampaignModal({ campaign, onClose }: { campaign: Campaign; onClose: () => void }) {
  const { deleteCampaign } = useStorePick('deleteCampaign')
  const [input, setInput] = useState('')
  const [deleting, setDeleting] = useState(false)
  const required = 'DELETE CAMPAIGN'
  const valid = input === required

  const handleSubmit = async () => {
    if (!valid) return
    setDeleting(true)
    await deleteCampaign(campaign.id)
    onClose()
  }

  return (
    <Modal title="Delete Campaign" titleStyle={{ color: 'var(--danger)' }}>
        <p style={{ fontSize: 14, fontFamily: 'var(--font-ui)', color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.6 }}>
          This will permanently delete <strong style={{ color: 'var(--text-primary)' }}>{campaign.name}</strong> and all its sessions, maps, POIs and wiki articles. This cannot be undone.
        </p>
        <div className="input-group">
          <label className="input-label">
            Type <strong style={{ color: 'var(--danger)', letterSpacing: '0.05em' }}>{required}</strong> to confirm
          </label>
          <input
            className="input"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSubmit()}
            placeholder={required}
            autoFocus
            style={{ borderColor: input.length > 0 ? (valid ? 'var(--teal)' : 'var(--crimson-dim)') : undefined }}
          />
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-danger"
            onClick={handleSubmit}
            disabled={!valid || deleting}
            style={{ opacity: valid ? 1 : 0.4 }}
          >
            {deleting ? 'Deleting…' : 'Delete Campaign'}
          </button>
        </div>
    </Modal>
  )
}

function CampaignMenu({ campaign, onEdit, onDelete }: { campaign: Campaign; onEdit: () => void; onDelete: () => void }) {
  const { selectCampaign } = useStorePick('selectCampaign')
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useMenuClose(open, menuRef, setOpen)

  return (
    <div ref={menuRef} style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        title="Options"
        style={{ color: 'var(--text-muted)' }}
      >
        <MoreHorizontal size={15} />
      </button>

      {open && (
        <div style={{
          position: 'absolute', right: 0, top: '100%', marginTop: 4,
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-md)',
          minWidth: 160, zIndex: 50, overflow: 'hidden',
        }}>
          <button onClick={() => { selectCampaign(campaign); setOpen(false) }} className="menu-item">
            <ChevronRight size={13} /> Open
          </button>
          <button onClick={() => { onEdit(); setOpen(false) }} className="menu-item">
            <Pencil size={13} /> Edit
          </button>
          <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
          <button onClick={() => { onDelete(); setOpen(false) }} className="menu-item menu-item-danger">
            <Trash2 size={13} /> Delete
          </button>
        </div>
      )}
    </div>
  )
}

function CampaignCard({ campaign }: { campaign: Campaign }) {
  const { selectCampaign } = useStorePick('selectCampaign')
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const showMenu = useContextMenu()

  return (
    <>
      <div
        className="card card-clickable"
        style={{ padding: '20px 22px', cursor: 'pointer', position: 'relative' }}
        onClick={() => selectCampaign(campaign)}
        // No open-in-tab trio here: a campaign is not a Location. Switching
        // campaigns replaces the whole workspace, so there is exactly one place
        // this can open — and delete keeps its confirm dialog, since losing a
        // campaign is not something an in-memory undo stack should be trusted with.
        onContextMenu={e => showMenu(e, [
          { label: 'Open campaign', click: () => selectCampaign(campaign) },
          { label: 'Edit…', click: () => setEditOpen(true) },
          { type: 'separator' },
          { label: `Delete “${truncate(campaign.name)}”…`, click: () => setDeleteOpen(true) },
        ])}
      >
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="badge badge-gold">{campaign.system}</span>
          <CampaignMenu campaign={campaign} onEdit={() => setEditOpen(true)} onDelete={() => setDeleteOpen(true)} />
        </div>

        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 18, color: 'var(--text-primary)', marginBottom: 8, letterSpacing: '0.03em' }}>
          {campaign.name}
        </h3>

        {campaign.description && (
          <p style={{ fontSize: 13, fontFamily: 'var(--font-ui)', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 16, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {campaign.description}
          </p>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12, color: 'var(--text-muted)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <BookOpen size={12} />
              {campaign.session_count ?? 0} sessions
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--gold)' }}>
            Open <ChevronRight size={13} />
          </div>
        </div>
      </div>

      {editOpen && <CampaignFormModal campaign={campaign} onClose={() => setEditOpen(false)} />}
      {deleteOpen && <DeleteCampaignModal campaign={campaign} onClose={() => setDeleteOpen(false)} />}
    </>
  )
}

export default function CampaignsPage() {
  const { campaigns } = useStorePick('campaigns')
  const [showCreate, setShowCreate] = useState(false)

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{
        padding: '20px 32px 16px',
        borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Sword size={22} color="var(--gold)" />
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 500, letterSpacing: '0.03em', color: 'var(--text-primary)', margin: 0 }}>Your Campaigns</h1>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          <Plus size={15} /> New Campaign
        </button>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '28px 32px' }}>
        {campaigns.length === 0 ? (
          <EmptyState
            style={{ height: '100%' }}
            icon={<Sword size={48} strokeWidth={1} color="var(--border-light)" />}
            title="No campaigns yet"
            description="Create your first campaign to begin your adventure"
            action={<button className="btn btn-primary" onClick={() => setShowCreate(true)}><Plus size={15} /> Create Campaign</button>}
          />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16, alignContent: 'start' }}>
            {campaigns.map(c => <CampaignCard key={c.id} campaign={c} />)}
          </div>
        )}
      </div>

      {showCreate && <CampaignFormModal onClose={() => setShowCreate(false)} />}
    </div>
  )
}