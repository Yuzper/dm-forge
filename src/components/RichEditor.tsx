// path: src/components/RichEditor.tsx
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import type { EditorOptions } from '@tiptap/react'
import { Extension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import TextAlign from '@tiptap/extension-text-align'
import Underline from '@tiptap/extension-underline'
import Highlight from '@tiptap/extension-highlight'
import TextStyle from '@tiptap/extension-text-style'
import { Color } from '@tiptap/extension-color'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import { WikiLink } from './WikiLinkExtension'
import { WikiAutolink } from './WikiAutolinkExtension'
import { SessionLink } from './SessionLinkExtension'
import { SpellLink } from './SpellLinkExtension'
import { SoundLink } from './SoundLinkExtension'
import { WebLink, isUrlOnly, normalizeUrl } from './WebLinkExtension'
import { DmOnly, DmOnlyBlock, DM_ONLY_NODE_TYPES } from './DmOnlyMark'
import { SpellCard } from './SpellCard'
import { useArticleHoverCard } from '../hooks/useArticleHoverCard'
import { useStore, useStorePick } from '../store/store'
import { useSpells } from '../hooks/useSpells'
import type { Spell } from './SpellCard'
import {
  Bold, Italic, UnderlineIcon, Strikethrough,
  Heading1, Heading2, Heading3,
  List, ListOrdered, Quote,
  AlignLeft, AlignCenter, AlignRight,
  Image as ImageIcon, Highlighter, Link2,
  Undo, Redo, Minus, Table2, Palette,
  Paintbrush, RemoveFormatting, EyeOff, CaseUpper,
} from 'lucide-react'
import { useEffect, useRef, useState, useMemo } from 'react'
import { InfoHint } from './InfoHint'
import { useModules } from '../modules/useModules'
import { formatDate } from '../utils/dates'
import { useLegacyDropCapOverride, undecidedDropCapLines, docDropCapLines, DROP_CAP_CHOICES, type DropCapKind } from '../utils/dropCapOverrides'
import SwatchPicker from './SwatchPicker'
import { useContextMenu, useMenuCtx } from '../hooks/useContextMenu'
import { buildArticleMenu, truncate } from '../utils/contextMenus'
import { soundCategoryColor, soundCategoryLabel } from '../constants/soundCategories'
import type { SoundLibraryEntry } from '../types'

// ── Constants ──────────────────────────────────────────────────────────────────

// Marks treated as pure styling by "clear formatting" and the format painter.
// Link marks (wikiLink, sessionLink, spellLink, soundLink) are deliberately absent — they
// are content, and stripping them would silently break links.
const FORMAT_MARKS = ['bold', 'italic', 'underline', 'strike', 'highlight', 'textStyle']

// A lone image/rule carries DM-only as a node attribute rather than a mark, so
// the toolbar button needs its own active check to light up for one.
function isDmOnlyBlockActive(editor: any): boolean {
  const { from, to } = editor.state.selection
  let found = false
  editor.state.doc.nodesBetween(from, to, (node: any) => {
    if (DM_ONLY_NODE_TYPES.includes(node.type.name) && node.attrs?.dmOnly) found = true
  })
  return found
}




// ── Custom Extensions ──────────────────────────────────────────────────────────

// The text's drop cap, in lines (0 = none, null = never chosen), kept on the doc
// node so it saves with the text. See utils/dropCapOverrides.ts.
const DocDropCap = Extension.create({
  name: 'docDropCap',
  addGlobalAttributes() {
    return [{ types: ['doc'], attributes: { dropCap: { default: null, rendered: false } } }]
  },
})

const FontSize = Extension.create({
  name: 'fontSize',
  addOptions() { return { types: ['textStyle'] } },
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        fontSize: {
          default: null,
          parseHTML: (el: HTMLElement) => el.style.fontSize || null,
          renderHTML: (attrs: any) => !attrs.fontSize ? {} : { style: `font-size: ${attrs.fontSize}` },
        },
      },
    }]
  },
  addCommands() {
    return {
      setFontSize: (fontSize: string) => ({ chain }: any) =>
        chain().setMark('textStyle', { fontSize }).run(),
      unsetFontSize: () => ({ chain }: any) =>
        chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    } as any
  },
})

const CustomImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null },
      float: { default: 'none' },
    }
  },
  renderHTML({ HTMLAttributes }) {
    const { width, float, ...attrs } = HTMLAttributes
    const style: string[] = ['max-width: 100%; height: auto']
    if (width) style.push(`width: ${width}`)
    if (float === 'left') style.push('float: left; margin: 4px 16px 8px 0')
    else if (float === 'right') style.push('float: right; margin: 4px 0 8px 16px')
    else style.push('display: block; margin: 8px auto')
    return ['img', { ...attrs, style: style.join('; ') }]
  },
})

// Explains the typed link macros, which have no toolbar buttons of their own
// (only articles get the link button). Shown on the toolbar (i) hover. Spell and
// sound links belong to modules, so they're listed only while those are on.
function linkMacrosInfo(spells: boolean, sounds: boolean): string {
  return [
    'Link as you write — type:',
    '',
    '[[   link a wiki article',
    ...(spells ? ['@@   link a spell'] : []),
    '\\    link a session',
    ...(sounds ? ['%%   link a sound (click to play it)'] : []),
    '',
    'The link button to the left inserts an article link too.',
  ].join('\n')
}

// ── Toolbar Components ─────────────────────────────────────────────────────────

function ToolbarButton({ onClick, active, title, children }: {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; active?: boolean; title: string; children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        width: 28, height: 28,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: active ? 'var(--bg-active)' : 'transparent',
        border: active ? '1px solid var(--border-gold)' : '1px solid transparent',
        borderRadius: 4,
        color: active ? 'var(--gold)' : 'var(--text-secondary)',
        cursor: 'pointer', transition: 'all 120ms ease', flexShrink: 0,
      }}
      onMouseEnter={e => { if (!active) { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-primary)' } }}
      onMouseLeave={e => { if (!active) { (e.currentTarget as HTMLElement).style.background = 'transparent'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)' } }}
    >
      {children}
    </button>
  )
}

/** The DM-only toggle: a labelled pill in the DM-only red (styles: .rte-dm-btn in index.css). */
function DmOnlyButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      className="rte-dm-btn"
      data-active={active ? 'true' : 'false'}
      aria-pressed={active}
      onClick={onClick}
      title={active
        ? 'DM only: this is hidden from players. Click to show it to them again.'
        : 'DM only: hide the selection from players (never sent to the player portal; covers images too)'}
    >
      <EyeOff size={13} />
      DM only
    </button>
  )
}

function ToolbarDivider() {
  return <div style={{ width: 1, height: 18, background: 'var(--border-light)', margin: '0 2px', flexShrink: 0 }} />
}

// ── Color Palette Popover ──────────────────────────────────────────────────────

function ColorPalette({ onSelect, onClear, onClose, currentColor }: {
  onSelect: (color: string) => void
  onClear: () => void
  onClose: () => void
  currentColor?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  return (
    <div ref={ref} style={{
      position: 'absolute', top: 36, left: 0, zIndex: 200,
      background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)',
      borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)',
      padding: 10,
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <SwatchPicker value={currentColor} onChange={onSelect} keepFocus />
      <button
        onMouseDown={e => { e.preventDefault(); onClear() }}
        style={{
          fontSize: 11, color: 'var(--text-muted)',
          background: 'none', border: '1px solid var(--border-light)',
          borderRadius: 3, padding: '3px 8px', cursor: 'pointer', width: '100%',
        }}
        className="hover-text"
      >
        Clear colour
      </button>
    </div>
  )
}

// ── Wiki Link Popovers ─────────────────────────────────────────────────────────

function WikiLinkPopover({ query, coords, onSelect, onClose }: {
  query: string
  coords: { left: number; top: number; bottom: number }
  onSelect: (title: string) => void
  onClose: () => void
}) {
  const { allArticles } = useStorePick('allArticles')
  const ref = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const filtered = allArticles.filter(a =>
    a.title.toLowerCase().includes(query.toLowerCase())
  )

  useEffect(() => { setSelectedIndex(0) }, [query])

  useEffect(() => {
    const el = ref.current?.querySelectorAll('[data-wiki-option]')[selectedIndex] as HTMLElement
    el?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, filtered.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)) }
      else if (e.key === 'Tab') { e.preventDefault(); setSelectedIndex(i => (i + 1) % filtered.length) }
      else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault(); e.stopPropagation()
        onSelect(filtered[selectedIndex].title)
      } else if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [filtered, selectedIndex, onSelect, onClose])

  if (filtered.length === 0 && query === '') return null

  return (
    <div ref={ref} style={{
      position: 'fixed', left: coords.left, top: coords.bottom + 6,
      width: 260, background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: 1000, overflow: 'hidden',
    }}>
      {filtered.length === 0 ? (
        <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>
          No articles match "{query}"
        </div>
      ) : (
        <div style={{ maxHeight: 220, overflowY: 'auto' }}>
          {filtered.map((a, i) => (
            <button
              key={a.id}
              data-wiki-option
              onMouseDown={e => { e.preventDefault(); onSelect(a.title) }}
              onMouseEnter={() => setSelectedIndex(i)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 14px',
                background: i === selectedIndex ? 'var(--bg-hover)' : 'none',
                border: 'none',
                color: i === selectedIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: 13, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
              }}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {a.title}
              </span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                {a.article_type}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Live "as you type" article dropdown (autolink). Unlike the [[ popover this is
// triggered by typing a bare word, so it must NOT hijack Enter (paragraph break):
// Tab accepts the highlighted article, arrows navigate, Esc closes, everything
// else passes through. Contains-match, current article excluded.
function WordSuggestPopover({ matches, coords, onSelect, onClose }: {
  matches: { id: number; title: string; article_type: string }[]
  coords: { left: number; top: number; bottom: number }
  onSelect: (title: string) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  // New match set (each keystroke) → highlight the top entry again.
  useEffect(() => { setSelectedIndex(0) }, [matches])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (matches.length === 0) return
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, matches.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)) }
      else if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onSelect(matches[selectedIndex].title) }
      else if (e.key === 'Escape') { e.preventDefault(); onClose() }
      // Space, letters, etc. fall through so ordinary typing is never interrupted.
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [matches, selectedIndex, onSelect, onClose])

  if (matches.length === 0) return null

  return (
    <div ref={ref} style={{
      position: 'fixed', left: coords.left, top: coords.bottom + 6,
      width: 260, background: 'var(--bg-elevated)', border: '1px solid var(--border-light)',
      borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-md)', zIndex: 1000, overflow: 'hidden',
    }}>
      <div style={{ padding: '4px 10px', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>
        Link article · <kbd style={{ fontSize: 9 }}>Tab</kbd> / <kbd style={{ fontSize: 9 }}>↵</kbd>
      </div>
      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
        {matches.map((a, i) => (
          <button
            key={a.id}
            onMouseDown={e => { e.preventDefault(); onSelect(a.title) }}
            onMouseEnter={() => setSelectedIndex(i)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
              background: i === selectedIndex ? 'var(--bg-hover)' : 'none', border: 'none',
              color: i === selectedIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: 13, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
            }}
          >
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.title}</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>{a.article_type}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function WikiLinkToolbarPopover({ onSelect, onClose }: {
  onSelect: (title: string) => void
  onClose: () => void
}) {
  const { allArticles } = useStorePick('allArticles')
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  const filtered = allArticles.filter(a =>
    a.title.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div ref={ref} style={{
      position: 'absolute', top: 40, left: 0,
      width: 260, background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: 100, overflow: 'hidden',
    }}>
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
        <input
          ref={inputRef}
          className="input"
          style={{ height: 30, fontSize: 12 }}
          placeholder="Search articles…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'Enter' && filtered.length > 0) onSelect(filtered[0].title)
          }}
        />
      </div>
      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
        {filtered.length === 0 ? (
          <div style={{ padding: '12px 14px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
            {search ? `No articles match "${search}"` : 'No articles yet'}
          </div>
        ) : (
          filtered.map(a => (
            <button
              key={a.id}
              onMouseDown={e => { e.preventDefault(); onSelect(a.title) }}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 14px', background: 'none', border: 'none',
                color: 'var(--text-secondary)', fontSize: 13,
                fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
              }}
              className="hover-bg"
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {a.title}
              </span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                {a.article_type}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

// ── Session Link Popover ───────────────────────────────────────────────────────

function SessionLinkPopover({ query, coords, onSelect, onClose }: {
  query: string
  coords: { left: number; top: number; bottom: number }
  onSelect: (sessionId: number, label: string) => void
  onClose: () => void
}) {
  const { sessions } = useStorePick('sessions')
  const ref = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const filtered = sessions.filter(s =>
    `Session ${s.session_number}${s.session_sub ?? ''}: ${s.name}`.toLowerCase().includes(query.toLowerCase())
  )

  useEffect(() => { setSelectedIndex(0) }, [query])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, filtered.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)) }
      else if (e.key === 'Tab') { e.preventDefault(); setSelectedIndex(i => (i + 1) % filtered.length) }
      else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault(); e.stopPropagation()
        const s = filtered[selectedIndex]
        onSelect(s.id, `Session ${s.session_number}${s.session_sub ?? ''}: ${s.name}`)
      } else if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [filtered, selectedIndex, onSelect, onClose])

  if (filtered.length === 0 && query === '') return null

  return (
    <div ref={ref} style={{
      position: 'fixed', left: coords.left, top: coords.bottom + 6,
      width: 280, background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: 1000, overflow: 'hidden',
    }}>
      {filtered.length === 0 ? (
        <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>
          No sessions match "{query}"
        </div>
      ) : (
        <div style={{ maxHeight: 220, overflowY: 'auto' }}>
          {filtered.map((s, i) => (
            <button
              key={s.id}
              onMouseDown={e => { e.preventDefault(); onSelect(s.id, `Session ${s.session_number}${s.session_sub ?? ''}: ${s.name}`) }}
              onMouseEnter={() => setSelectedIndex(i)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 14px',
                background: i === selectedIndex ? 'var(--bg-hover)' : 'none',
                border: 'none',
                color: i === selectedIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: 13, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
              }}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Session {s.session_number}{s.session_sub ?? ''}: {s.name}
              </span>
              {s.date && (
                <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>{formatDate(s.date)}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Spell Popovers & Hover Card ────────────────────────────────────────────────

function SpellLinkPopover({ query, coords, onSelect, onClose }: {
  query: string
  coords: { left: number; top: number; bottom: number }
  onSelect: (spellName: string) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const spells = useSpells()
  const filtered = spells.all.filter(s =>
    s.name.toLowerCase().includes(query.toLowerCase())
  ).slice(0, 8)

  useEffect(() => { setSelectedIndex(0) }, [query])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, filtered.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)) }
      else if (e.key === 'Tab') { e.preventDefault(); setSelectedIndex(i => (i + 1) % filtered.length) }
      else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault(); e.stopPropagation()
        onSelect(filtered[selectedIndex].name)
      } else if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [filtered, selectedIndex, onSelect, onClose])

  if (filtered.length === 0 && query === '') return null

  return (
    <div ref={ref} style={{
      position: 'fixed', left: coords.left, top: coords.bottom + 6,
      width: 300, background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: 1000, overflow: 'hidden',
    }}>
      {filtered.length === 0 ? (
        <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>
          No spells match "{query}"
        </div>
      ) : (
        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
          {filtered.map((s, i) => (
            <button
              key={s.name}
              onMouseDown={e => { e.preventDefault(); onSelect(s.name) }}
              onMouseEnter={() => setSelectedIndex(i)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 14px',
                background: i === selectedIndex ? 'var(--bg-hover)' : 'none',
                border: 'none',
                color: i === selectedIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: 13, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
              }}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.name}
              </span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                {s.level === 0 ? 'Cantrip' : `Lv ${s.level}`} · {s.school}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Sound Link Popover ─────────────────────────────────────────────────────────

function SoundLinkPopover({ query, coords, onSelect, onClose }: {
  query: string
  coords: { left: number; top: number; bottom: number }
  onSelect: (sound: SoundLibraryEntry) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [library, setLibrary] = useState<SoundLibraryEntry[]>([])

  useEffect(() => { window.api.getSoundLibrary().then(setLibrary).catch(() => {}) }, [])

  // Every typed word must appear in the name, so "tav brawl" finds "Tavern Brawl"
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const filtered = library
    .filter(s => { const n = s.name.toLowerCase(); return words.every(w => n.includes(w)) })
    .sort((a, b) => {
      const ap = words[0] && a.name.toLowerCase().startsWith(words[0]) ? 0 : 1
      const bp = words[0] && b.name.toLowerCase().startsWith(words[0]) ? 0 : 1
      return ap - bp || a.name.localeCompare(b.name)
    })
    .slice(0, 8)

  useEffect(() => { setSelectedIndex(0) }, [query])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, filtered.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)) }
      else if (e.key === 'Tab') { e.preventDefault(); setSelectedIndex(i => (i + 1) % filtered.length) }
      else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault(); e.stopPropagation()
        onSelect(filtered[selectedIndex])
      } else if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [filtered, selectedIndex, onSelect, onClose])

  if (filtered.length === 0 && query === '') return null

  return (
    <div ref={ref} style={{
      position: 'fixed', left: coords.left, top: coords.bottom + 6,
      width: 300, background: 'var(--bg-elevated)',
      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: 1000, overflow: 'hidden',
    }}>
      {filtered.length === 0 ? (
        <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>
          No sounds match "{query}"
        </div>
      ) : (
        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
          {filtered.map((s, i) => (
            <button
              key={s.id}
              onMouseDown={e => { e.preventDefault(); onSelect(s) }}
              onMouseEnter={() => setSelectedIndex(i)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 14px',
                background: i === selectedIndex ? 'var(--bg-hover)' : 'none',
                border: 'none',
                color: i === selectedIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: 13, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left',
              }}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.name}
              </span>
              <span style={{ fontSize: 10, color: soundCategoryColor(s.category), flexShrink: 0 }}>
                {soundCategoryLabel(s.category)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Main Editor ────────────────────────────────────────────────────────────────

interface RichEditorProps {
  content: string
  onChange: (json: string) => void
  placeholder?: string
  onWikiLinkClick?: (title: string) => void
  readOnly?: boolean
  expandable?: boolean
  // Title of the article being edited — excluded from autolink suggestions so a
  // page is never suggested as a link to itself.
  excludeTitle?: string
  /** Stable page id, e.g. `article:12`: finds the page's old device-local drop-cap override. */
  dropCapId?: string
  /** Where the text sits: decides the drop cap of a text that never chose one (see dropCapOverrides.ts). */
  dropCapKind?: DropCapKind
}

export default function RichEditor({ content, onChange, placeholder, onWikiLinkClick, readOnly, expandable, excludeTitle, dropCapId, dropCapKind = 'note' }: RichEditorProps) {
  const { navigateToArticleByTitle, navigateToSessionById, requestSoundLink } = useStorePick(
    'navigateToArticleByTitle', 'navigateToSessionById', 'requestSoundLink',
  )
  // Spell and sound links belong to Rules & Combat and Soundboard. Their marks
  // stay registered whatever the modules say (TipTap would load a doc holding an
  // unknown mark as an empty one); a module that's off just can't insert new
  // ones, and existing ones go inert. The listeners below are bound once, so
  // they read the live answer through a ref.
  const { isOn } = useModules()
  const moduleOn = useRef(isOn)
  moduleOn.current = isOn
  // Drop cap: the text's own choice (a doc attribute, read below once the editor
  // exists); a text that never chose keeps the look it had before.
  const appearance = useStore(s => s.appearance)
  const [legacyDropCap, clearLegacyDropCap] = useLegacyDropCapOverride(dropCapId)
  const editorRef = useRef<HTMLDivElement>(null)
  const showMenu = useContextMenu()
  const menuCtx = useMenuCtx()

  const [wikiSearch, setWikiSearch] = useState<{
    query: string; from: number; to: number
    coords: { left: number; top: number; bottom: number }
  } | null>(null)

  const [sessionSearch, setSessionSearch] = useState<{
    query: string; from: number; to: number
    coords: { left: number; top: number; bottom: number }
  } | null>(null)

  const [spellSearch, setSpellSearch] = useState<{
    query: string; from: number; to: number
    coords: { left: number; top: number; bottom: number }
  } | null>(null)

  const [soundSearch, setSoundSearch] = useState<{
    query: string; from: number; to: number
    coords: { left: number; top: number; bottom: number }
  } | null>(null)

  // Live "as you type" article dropdown (contains-match once the word is 4+ chars).
  // Matches are resolved once here (not re-filtered in the popover) so we scan the
  // article list only once per keystroke.
  const [wordSuggest, setWordSuggest] = useState<{
    from: number; to: number
    coords: { left: number; top: number; bottom: number }
    matches: { id: number; title: string; article_type: string }[]
  } | null>(null)

  const [hoveredSpell, setHoveredSpell] = useState<{ spell: Spell; x: number; y: number } | null>(null)
  // The open campaign's spell list; a ref so the hover listener below always sees the current one.
  const spellList = useSpells()
  const spellListRef = useRef(spellList)
  spellListRef.current = spellList
  // Delayed-close timer lets the cursor travel from the link onto the card
  // (so the card stays open long enough to scroll its content).
  const spellHoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelSpellClose = () => { if (spellHoverTimer.current) clearTimeout(spellHoverTimer.current) }
  const scheduleSpellClose = () => { cancelSpellClose(); spellHoverTimer.current = setTimeout(() => setHoveredSpell(null), 150) }

  // Wiki links show a hover preview of the article they point to (items get
  // the item card). Shared with the wiki graph; see useArticleHoverCard.
  const articleHover = useArticleHoverCard()
  const showItemCard = articleHover.showByTitle
  const scheduleItemClose = articleHover.scheduleClose
  const [showToolbarPopover, setShowToolbarPopover] = useState(false)
  const [showColorPalette, setShowColorPalette] = useState(false)
  // Marks held by the format painter between the copy click and the paint click.
  const [copiedMarks, setCopiedMarks] = useState<{ type: string; attrs: Record<string, any> }[] | null>(null)
  const [displayFontSize, setDisplayFontSize] = useState<number | ''>('')

  // useEditor compares its options by reference on every render and calls
  // editor.setOptions when one differs, and this component renders on every
  // transaction. Built inline, the parsed content, the extension list and the
  // editor props were new objects each time, so every keystroke re-parsed the
  // whole document and re-applied the editor's props. Only the first content
  // is used anyway: the editor is created once.
  const parsedContent = useMemo(() => {
    try {
      const parsed = content ? JSON.parse(content) : null
      // An empty text keeps its doc attributes (its drop-cap choice).
      if (!parsed?.content?.length) return { type: 'doc', ...(parsed?.attrs ? { attrs: parsed.attrs } : {}), content: [{ type: 'paragraph' }] }
      return parsed
    }
    catch { return { type: 'doc', content: [{ type: 'paragraph' }] } }
  }, [content])

  const extensions = useMemo(() => [
    StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
    Underline,
    TextStyle,
    Color,
    FontSize,
    Highlight.configure({ multicolor: false }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    CustomImage.configure({ allowBase64: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder: placeholder || 'Begin writing…' }),
    WikiLink,
    WikiAutolink.configure({ excludeTitle: excludeTitle ?? null }),
    SessionLink,
    SpellLink,
    SoundLink,
    WebLink,
    DmOnly,
    DmOnlyBlock,
    DocDropCap,
  ], [placeholder, excludeTitle])

  const editorProps = useMemo((): EditorOptions['editorProps'] => ({
    // Pasting a bare URL is the case this feature exists for, so it links
    // immediately rather than waiting for a space that may never be typed.
    // With text selected, the paste turns that text into the link instead —
    // the usual editor behaviour, and how you label a YouTube link.
    handlePaste: (view, event) => {
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!isUrlOnly(text)) return false
      const href = normalizeUrl(text.trim())
      const { state, dispatch } = view
      const { from, to, empty } = state.selection
      const mark = state.schema.marks.webLink.create({ href })
      const tr = empty
        ? state.tr.insertText(text.trim(), from).addMark(from, from + text.trim().length, mark)
        : state.tr.addMark(from, to, mark)
      dispatch(tr.scrollIntoView())
      event.preventDefault()
      return true
    },
  }), [])

  const editor = useEditor({
    extensions,
    content: parsedContent,
    editable: !readOnly,
    editorProps,
    // Not on every transaction: the toolbar subscribes to what it shows below.
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor }) => {
      onChange(JSON.stringify(editor.getJSON()))
    },
  })

  // The editor state this component's render reads, and nothing else: it
  // re-renders when one of these changes (a cursor moving into bold text, a
  // table, an image), not on every keystroke. Every `editor.isActive` /
  // `getAttributes` read in the JSX below must be covered here, or it would
  // show a stale value until something else re-renders.
  useEditorState({
    editor,
    selector: ({ editor: ed }) => ed && {
      h1: ed.isActive('heading', { level: 1 }), h2: ed.isActive('heading', { level: 2 }), h3: ed.isActive('heading', { level: 3 }),
      bold: ed.isActive('bold'), italic: ed.isActive('italic'), underline: ed.isActive('underline'),
      strike: ed.isActive('strike'), highlight: ed.isActive('highlight'),
      dmOnly: ed.isActive('dmOnly') || isDmOnlyBlockActive(ed),
      bulletList: ed.isActive('bulletList'), orderedList: ed.isActive('orderedList'), blockquote: ed.isActive('blockquote'),
      alignLeft: ed.isActive({ textAlign: 'left' }), alignCenter: ed.isActive({ textAlign: 'center' }), alignRight: ed.isActive({ textAlign: 'right' }),
      table: ed.isActive('table'), image: ed.isActive('image'),
      imageFloat: ed.getAttributes('image').float ?? null, imageWidth: ed.getAttributes('image').width ?? null,
      color: ed.getAttributes('textStyle').color ?? null,
      dropCap: ed.state.doc.attrs.dropCap ?? null,
    },
  })

  // Sync readOnly changes. No update event: switching between reading and editing
  // changes nothing in the text, and TipTap's default (emitUpdate = true) made
  // onChange fire, so pressing Edit saved an untouched page.
  useEffect(() => {
    if (!editor) return
    editor.setEditable(!readOnly, false)
  }, [editor, readOnly])

  // Track the computed font size of the current selection for the toolbar input
  useEffect(() => {
    if (!editor) return
    const update = () => {
      const explicit = editor.getAttributes('textStyle').fontSize
      if (explicit) {
        setDisplayFontSize(parseInt(explicit))
        return
      }
      // Fall back to the computed style of the DOM node at the cursor
      try {
        const { from } = editor.state.selection
        const domInfo = editor.view.domAtPos(from)
        const node = domInfo?.node
        if (node) {
          const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement
          if (el) {
            const size = parseInt(getComputedStyle(el).fontSize)
            if (!isNaN(size)) { setDisplayFontSize(size); return }
          }
        }
      } catch { /* ignore */ }
      setDisplayFontSize('')
    }
    editor.on('selectionUpdate', update)
    editor.on('transaction', update)
    return () => {
      editor.off('selectionUpdate', update)
      editor.off('transaction', update)
    }
  }, [editor])

  // Handle wiki link and session link clicks
  useEffect(() => {
    if (!editorRef.current) return
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement

      const wikiLink = target.closest('[data-wiki-link]') as HTMLElement | null
      if (wikiLink) {
        e.preventDefault(); e.stopPropagation()
        const title = wikiLink.getAttribute('data-wiki-link')
        if (title) {
          if (onWikiLinkClick) onWikiLinkClick(title)
          else navigateToArticleByTitle(title)
        }
        return
      }

      const sessionLink = target.closest('[data-session-link]') as HTMLElement | null
      if (sessionLink) {
        e.preventDefault(); e.stopPropagation()
        const sessionId = parseInt(sessionLink.getAttribute('data-session-id') || '0')
        if (sessionId) navigateToSessionById(sessionId)
        return
      }

      // A sound link is a soundboard shortcut: it plays (or toggles) that sound.
      const soundLink = target.closest('[data-sound-link]') as HTMLElement | null
      if (soundLink) {
        e.preventDefault(); e.stopPropagation()
        const soundId = parseInt(soundLink.getAttribute('data-sound-link') || '0')
        if (soundId && moduleOn.current('soundboard')) requestSoundLink(soundId)
        return
      }

      // A web link leaves the app entirely, so it goes to the system browser.
      // It opens on a plain click even while editing: these are pasted for
      // watching later, and DM Notes is never read-only, so gating it behind
      // Ctrl would mean the feature never worked where it was asked for. The
      // caret still lands where you clicked (ProseMirror handles that on
      // mousedown), and right-click offers Remove link for editing the text.
      // preventDefault is what stops the anchor navigating the app window
      // itself to the site — there is no way back from that.
      const webLink = target.closest('[data-web-link]') as HTMLAnchorElement | null
      if (webLink) {
        e.preventDefault(); e.stopPropagation()
        const href = webLink.getAttribute('href')
        if (href) void window.api.openExternal(href)
      }
    }
    const el = editorRef.current
    el.addEventListener('click', handleClick, true)
    return () => el.removeEventListener('click', handleClick, true)
  }, [onWikiLinkClick, navigateToArticleByTitle, navigateToSessionById, requestSoundLink, readOnly])

  // Right-click a wiki link — or an autolink suggestion — for the same article
  // menu the wiki list and the graph give. Everything else in the editor is left
  // alone so the native cut/copy/paste menu still comes up in prose.
  useEffect(() => {
    const el = editorRef.current
    if (!el || !editor) return
    const onContext = (e: MouseEvent) => {
      const target = e.target as HTMLElement

      // A web link's menu is about the address, not the campaign.
      const webEl = target.closest('[data-web-link]') as HTMLAnchorElement | null
      const href = webEl?.getAttribute('href')
      if (href) {
        showMenu(e, [
          { label: 'Open in browser', click: () => { void window.api.openExternal(href) } },
          { label: 'Copy link address', click: () => { void navigator.clipboard.writeText(href) } },
          ...(readOnly ? [] : [
            { type: 'separator' as const },
            {
              // The way back to plain text, so a mistyped address can be fixed.
              label: 'Remove link',
              click: () => {
                const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
                if (!at) return
                const $pos = editor.state.doc.resolve(at.pos)
                const start = at.pos - $pos.textOffset
                const node = $pos.parent.maybeChild($pos.index())
                if (!node) return
                editor.chain().focus()
                  .setTextSelection({ from: start, to: start + node.nodeSize })
                  .unsetMark('webLink')
                  .run()
              },
            },
          ]),
        ], { target: webEl })
        return
      }

      const linkEl = target.closest('[data-wiki-link]') as HTMLElement | null
      const mentionEl = linkEl ? null : target.closest('[data-wiki-mention]') as HTMLElement | null
      const title = linkEl?.getAttribute('data-wiki-link') ?? mentionEl?.getAttribute('data-wiki-mention')
      if (!title) return

      // A broken link points at nothing openable. Falling through gives the
      // editing menu instead, which is what you want while standing in text.
      const article = useStore.getState().allArticles.find(a => a.title.toLowerCase() === title.toLowerCase())
      if (!article) return

      showMenu(e, () => buildArticleMenu(article, menuCtx, {
        extra: mentionEl ? [{
          label: `Link to “${truncate(title)}”`,
          click: () => {
            const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
            if (at) (editor.commands as any).linkMentionAt(at.pos)
          },
        }] : undefined,
      // This listener sits on the editor root, so currentTarget is the whole
      // document — ring the link itself, not the article you're reading.
      }), { target: linkEl ?? mentionEl })
    }
    el.addEventListener('contextmenu', onContext, true)
    return () => el.removeEventListener('contextmenu', onContext, true)
  }, [editor, showMenu, menuCtx, readOnly])

  // Listen for wiki, session, spell search events from extensions
  useEffect(() => {
    const el = editorRef.current
    if (!el) return

    const onWikiSearch = (e: Event) => {
      const { query, from, to, coords } = (e as CustomEvent).detail
      setWikiSearch({ query, from, to, coords })
      setSessionSearch(null)
    }
    const onWikiClose = () => setWikiSearch(null)

    const onSessionSearch = (e: Event) => {
      const { query, from, to, coords } = (e as CustomEvent).detail
      setSessionSearch({ query, from, to, coords })
      setWikiSearch(null)
    }
    const onSessionClose = () => setSessionSearch(null)

    const onSpellSearch = (e: Event) => {
      if (!moduleOn.current('rules')) return
      const { query, from, to, coords } = (e as CustomEvent).detail
      setSpellSearch({ query, from, to, coords })
      setWikiSearch(null)
      setSessionSearch(null)
    }
    const onSpellClose = () => setSpellSearch(null)

    const onSoundSearch = (e: Event) => {
      if (!moduleOn.current('soundboard')) return
      const { query, from, to, coords } = (e as CustomEvent).detail
      setSoundSearch({ query, from, to, coords })
      setWikiSearch(null)
      setSessionSearch(null)
    }
    const onSoundClose = () => setSoundSearch(null)

    const onWordSuggest = (e: Event) => {
      const { query, from, to, coords } = (e as CustomEvent).detail
      // Resolve the matches once here: filter (contains), prefix-first sort, cap 8.
      // The popover just renders these — no second scan of the article list.
      const q = String(query).toLowerCase()
      const exclude = excludeTitle?.toLowerCase().trim()
      const matches = useStore.getState().allArticles
        .filter(a => { const t = a.title.toLowerCase(); return t.includes(q) && t !== exclude })
        .sort((a, b) => {
          const ap = a.title.toLowerCase().startsWith(q) ? 0 : 1
          const bp = b.title.toLowerCase().startsWith(q) ? 0 : 1
          return ap - bp || a.title.localeCompare(b.title)
        })
        .slice(0, 8)
        .map(a => ({ id: a.id, title: a.title, article_type: a.article_type }))
      setWordSuggest(matches.length ? { from, to, coords, matches } : null)
    }
    const onWordSuggestClose = () => setWordSuggest(null)

    const onMouseOver = (e: MouseEvent) => {
      // Spell links → spell card.
      const spellTarget = (e.target as HTMLElement).closest('[data-spell-link]') as HTMLElement | null
      if (spellTarget && moduleOn.current('rules')) {
        const spellName = spellTarget.getAttribute('data-spell-link')
        const spell = spellName ? spellListRef.current.find(spellName) : null
        if (spell) { cancelSpellClose(); setHoveredSpell({ spell, x: e.clientX, y: e.clientY }) }
      } else {
        scheduleSpellClose()
      }

      // Wiki links that point to an item article → item card.
      const wikiTarget = (e.target as HTMLElement).closest('[data-wiki-link]') as HTMLElement | null
      const title = wikiTarget?.getAttribute('data-wiki-link')
      if (title) showItemCard(title, e.clientX, e.clientY)
      else scheduleItemClose()
    }
    const onMouseOut = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('[data-spell-link]')) scheduleSpellClose()
      if ((e.target as HTMLElement).closest('[data-wiki-link]')) scheduleItemClose()
    }

    el.addEventListener('wikilinkSearch', onWikiSearch)
    el.addEventListener('wikilinkSearchClose', onWikiClose)
    el.addEventListener('sessionlinkSearch', onSessionSearch)
    el.addEventListener('sessionlinkSearchClose', onSessionClose)
    el.addEventListener('spelllinkSearch', onSpellSearch)
    el.addEventListener('spelllinkSearchClose', onSpellClose)
    el.addEventListener('soundlinkSearch', onSoundSearch)
    el.addEventListener('soundlinkSearchClose', onSoundClose)
    el.addEventListener('wikiWordSuggest', onWordSuggest)
    el.addEventListener('wikiWordSuggestClose', onWordSuggestClose)
    el.addEventListener('mouseover', onMouseOver)
    el.addEventListener('mouseout', onMouseOut)
    return () => {
      el.removeEventListener('wikilinkSearch', onWikiSearch)
      el.removeEventListener('wikilinkSearchClose', onWikiClose)
      el.removeEventListener('sessionlinkSearch', onSessionSearch)
      el.removeEventListener('sessionlinkSearchClose', onSessionClose)
      el.removeEventListener('spelllinkSearch', onSpellSearch)
      el.removeEventListener('spelllinkSearchClose', onSpellClose)
      el.removeEventListener('soundlinkSearch', onSoundSearch)
      el.removeEventListener('soundlinkSearchClose', onSoundClose)
      el.removeEventListener('wikiWordSuggest', onWordSuggest)
      el.removeEventListener('wikiWordSuggestClose', onWordSuggestClose)
      el.removeEventListener('mouseover', onMouseOver)
      el.removeEventListener('mouseout', onMouseOut)
    }
  }, [])

  const insertImage = async () => {
    if (!editor) return
    const path = await window.api.selectImageFile()
    if (!path) return
    const fullPath = await window.api.getImagePath(path)
    editor.chain().focus().setImage({ src: fullPath }).run()
  }

  // ── Formatting tools ───────────────────────────────────────────────────────
  // Only these marks count as "formatting" — wiki/session/spell links carry
  // meaning, not style, so clearing or painting never strips them.

  const stripFormatMarks = (chain: ReturnType<NonNullable<typeof editor>['chain']>) => {
    for (const name of FORMAT_MARKS) {
      if (editor?.schema.marks[name]) chain.unsetMark(name)
    }
    return chain
  }

  const clearFormatting = () => {
    if (!editor) return
    stripFormatMarks(editor.chain().focus()).unsetTextAlign().clearNodes().run()
  }

  // Format painter: first click copies the marks under the cursor, the next
  // click paints them onto the current selection.
  const toggleFormatPainter = () => {
    if (!editor) return
    if (copiedMarks) {
      const chain = stripFormatMarks(editor.chain().focus())
      for (const m of copiedMarks) chain.setMark(m.type, m.attrs)
      chain.run()
      setCopiedMarks(null)
      return
    }
    const { state } = editor
    const { from, to, empty } = state.selection
    // For a selection, read the first selected character rather than the
    // boundary — the boundary often sits just outside the formatting.
    const marks = empty
      ? (state.storedMarks ?? state.selection.$from.marks())
      : state.doc.resolve(Math.min(from + 1, to)).marks()
    setCopiedMarks(
      marks
        .filter(m => FORMAT_MARKS.includes(m.type.name))
        .map(m => ({ type: m.type.name, attrs: { ...m.attrs } }))
    )
  }

  const insertWikiLinkInline = (title: string) => {
    if (!editor || !wikiSearch) return
    editor.chain().focus()
      .deleteRange({ from: wikiSearch.from, to: wikiSearch.to })
      .insertContentAt(wikiSearch.from, {
        type: 'text', text: title,
        marks: [{ type: 'wikiLink', attrs: { title } }],
      })
      .run()
    setWikiSearch(null)
  }

  // Accept a live-dropdown suggestion: replace the typed word with a wikiLink.
  const insertWordLink = (title: string) => {
    if (!editor || !wordSuggest) return
    const { from, to } = wordSuggest
    editor.chain().focus()
      .deleteRange({ from, to })
      .insertContentAt(from, {
        type: 'text', text: title,
        marks: [{ type: 'wikiLink', attrs: { title } }],
      })
      .run()
    setWordSuggest(null)
  }

  const insertWikiLinkFromToolbar = (title: string) => {
    if (!editor) return
    editor.chain().focus().insertContent({
      type: 'text', text: title,
      marks: [{ type: 'wikiLink', attrs: { title } }],
    }).run()
    setShowToolbarPopover(false)
  }

  const insertSessionLinkInline = (sessionId: number, label: string) => {
    if (!editor || !sessionSearch) return
    editor.chain().focus()
      .deleteRange({ from: sessionSearch.from, to: sessionSearch.to })
      .insertContentAt(sessionSearch.from, {
        type: 'text', text: label,
        marks: [{ type: 'sessionLink', attrs: { sessionId, label } }],
      })
      .run()
    setSessionSearch(null)
  }

  const insertSpellLink = (spellName: string) => {
    if (!editor || !spellSearch) return
    editor.chain().focus()
      .deleteRange({ from: spellSearch.from, to: spellSearch.to })
      .insertContentAt(spellSearch.from, {
        type: 'text', text: spellName,
        marks: [{ type: 'spellLink', attrs: { spellName } }],
      })
      .run()
    setSpellSearch(null)
  }

  const insertSoundLink = (sound: SoundLibraryEntry) => {
    if (!editor || !soundSearch) return
    editor.chain().focus()
      .deleteRange({ from: soundSearch.from, to: soundSearch.to })
      .insertContentAt(soundSearch.from, {
        type: 'text', text: sound.name,
        marks: [{ type: 'soundLink', attrs: { soundId: sound.id, name: sound.name, category: sound.category } }],
      })
      .run()
    setSoundSearch(null)
  }

  if (!editor) return null

  const currentColor = editor.getAttributes('textStyle').color as string | undefined

  // The text's own drop cap when it chose one, else the look it had before.
  const chosenDropCap = docDropCapLines(editor.state.doc.attrs.dropCap)
  const dropCapLines = chosenDropCap ?? undecidedDropCapLines(appearance, dropCapKind, legacyDropCap)
  const setDropCap = (lines: number) => {
    editor.chain().focus().command(({ tr }) => { tr.setDocAttribute('dropCap', lines); return true }).run()
    clearLegacyDropCap()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: expandable ? 'auto' : '100%' }}>

      {/* ── Toolbar + contextual bars (sticky as one unit) ── */}
      {!readOnly && (
        <div style={{ position: 'sticky', top: 0, zIndex: 10, flexShrink: 0 }}>

          {/* Main toolbar */}
          <div style={{
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2,
            padding: '6px 10px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-surface)',
          }}>
            {/* Undo / Redo */}
            <ToolbarButton onClick={() => editor.chain().focus().undo().run()} title="Undo"><Undo size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().redo().run()} title="Redo"><Redo size={13} /></ToolbarButton>
            <ToolbarDivider />

            {/* Headings */}
            <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} active={editor.isActive('heading', { level: 1 })} title="Heading 1"><Heading1 size={14} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive('heading', { level: 2 })} title="Heading 2"><Heading2 size={14} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={editor.isActive('heading', { level: 3 })} title="Heading 3"><Heading3 size={14} /></ToolbarButton>
            <ToolbarDivider />

            {/* Font size */}
            <input
              type="number"
              title="Font size (10–40)"
              min={10}
              max={40}
              placeholder="px"
              value={displayFontSize}
              onChange={e => {
                const val = parseInt(e.target.value)
                if (!e.target.value) {
                  setDisplayFontSize('')
                  ;(editor.chain().focus() as any).unsetFontSize().run()
                } else if (val >= 10 && val <= 40) {
                  setDisplayFontSize(val)
                  ;(editor.chain().focus() as any).setFontSize(`${val}px`).run()
                }
              }}
              style={{
                width: 48, height: 26, fontSize: 11,
                color: 'var(--text-secondary)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-light)',
                borderRadius: 4, padding: '0 4px',
                flexShrink: 0,
              }}
            />
            <ToolbarDivider />

            {/* Inline formatting */}
            <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="Bold"><Bold size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="Italic"><Italic size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="Underline"><UnderlineIcon size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="Strikethrough"><Strikethrough size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleHighlight().run()} active={editor.isActive('highlight')} title="Highlight"><Highlighter size={13} /></ToolbarButton>

            {/* Text colour */}
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <button
                onClick={() => setShowColorPalette(v => !v)}
                title="Text colour"
                style={{
                  width: 28, height: 28,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 2,
                  background: showColorPalette ? 'var(--bg-active)' : 'transparent',
                  border: showColorPalette ? '1px solid var(--border-gold)' : '1px solid transparent',
                  borderRadius: 4, cursor: 'pointer',
                }}
              >
                <Palette size={12} color={currentColor || 'var(--text-secondary)'} />
                <div style={{
                  width: 14, height: 3, borderRadius: 1,
                  background: currentColor || 'var(--text-muted)',
                }} />
              </button>
              {showColorPalette && (
                <ColorPalette
                  currentColor={currentColor}
                  onSelect={color => {
                    editor.chain().focus().setColor(color).run()
                    setShowColorPalette(false)
                  }}
                  onClear={() => {
                    editor.chain().focus().unsetColor().run()
                    setShowColorPalette(false)
                  }}
                  onClose={() => setShowColorPalette(false)}
                />
              )}
            </div>

            {/* Formatting tools */}
            <ToolbarButton
              onClick={toggleFormatPainter}
              active={!!copiedMarks}
              title={copiedMarks
                ? 'Paint copied formatting onto the selection (click to apply)'
                : 'Copy formatting from the cursor, then select text and click again'}
            >
              <Paintbrush size={13} />
            </ToolbarButton>
            <ToolbarButton onClick={clearFormatting} title="Clear formatting">
              <RemoveFormatting size={13} />
            </ToolbarButton>
            <ToolbarDivider />

            {/* DM-only: labelled and in the DM-only red, so it can't be mistaken for
                styling. Only meaningful when there's a player portal to hide it from;
                the mark itself stays registered either way (see the module notes). */}
            {isOn('players') && (
              <>
                <DmOnlyButton
                  active={editor.isActive('dmOnly') || isDmOnlyBlockActive(editor)}
                  onClick={() => editor.chain().focus().toggleDmOnly().run()}
                />
                <ToolbarDivider />
              </>
            )}

            {/* Lists / blocks */}
            <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="Bullet list"><List size={14} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="Numbered list"><ListOrdered size={14} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')} title="Blockquote"><Quote size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().setHorizontalRule().run()} title="Divider"><Minus size={13} /></ToolbarButton>
            <ToolbarDivider />

            {/* Alignment */}
            <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('left').run()} active={editor.isActive({ textAlign: 'left' })} title="Align left"><AlignLeft size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('center').run()} active={editor.isActive({ textAlign: 'center' })} title="Align center"><AlignCenter size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('right').run()} active={editor.isActive({ textAlign: 'right' })} title="Align right"><AlignRight size={13} /></ToolbarButton>
            <ToolbarButton
              active={dropCapLines > 0}
              title={dropCapLines > 0 ? `Drop cap: ${dropCapLines} lines tall` : 'Drop cap: set the first letter large'}
              onClick={e => {
                showMenu(e, [
                  { label: 'No drop cap', type: 'checkbox', checked: dropCapLines === 0, click: () => setDropCap(0) },
                  ...DROP_CAP_CHOICES.map(n => ({
                    label: `${n} lines tall`, type: 'checkbox' as const, checked: dropCapLines === n, click: () => setDropCap(n),
                  })),
                ])
              }}
            >
              <CaseUpper size={14} />
            </ToolbarButton>
            <ToolbarDivider />

            {/* Table */}
            <ToolbarButton
              onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              active={editor.isActive('table')}
              title="Insert table"
            >
              <Table2 size={13} />
            </ToolbarButton>
            <ToolbarDivider />

            {/* Image + Wiki link */}
            <ToolbarButton onClick={insertImage} title="Insert image"><ImageIcon size={13} /></ToolbarButton>
            <ToolbarButton
              onClick={() => setShowToolbarPopover(v => !v)}
              active={showToolbarPopover}
              title="Insert wiki link"
            >
              <Link2 size={13} />
            </ToolbarButton>

            {showToolbarPopover && (
              <WikiLinkToolbarPopover
                onSelect={insertWikiLinkFromToolbar}
                onClose={() => setShowToolbarPopover(false)}
              />
            )}

            {/* Typed-macro discoverability: the link button only covers articles;
                spells and sessions are typed-only, so surface all three here. */}
            <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 2 }}>
              <InfoHint text={linkMacrosInfo(isOn('rules'), isOn('soundboard'))} size={13} />
            </span>
          </div>

          {/* Contextual — image controls */}
          {editor.isActive('image') && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '4px 10px',
              borderBottom: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
            }}>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 2 }}>Float</span>
              {([
                { label: 'Left',   float: 'left',  icon: AlignLeft },
                { label: 'Center', float: 'none',  icon: AlignCenter },
                { label: 'Right',  float: 'right', icon: AlignRight },
              ] as const).map(({ label, float, icon: Icon }) => {
                const active = (editor.getAttributes('image').float || 'none') === float
                return (
                  <ToolbarButton key={float} onClick={() => editor.chain().focus().updateAttributes('image', { float }).run()} active={active} title={label}>
                    <Icon size={12} />
                  </ToolbarButton>
                )
              })}
              <ToolbarDivider />
              <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 2 }}>Width</span>
              <input
                key={editor.getAttributes('image').width ?? 'none'}
                type="number"
                min={1}
                max={100}
                title="Image width (1–100%)"
                defaultValue={editor.getAttributes('image').width ? parseInt(editor.getAttributes('image').width) : 10}
                placeholder="%"
                onKeyDown={e => {
                  if (e.key !== 'Enter') return
                  const raw = (e.target as HTMLInputElement).value
                  const val = parseInt(raw)
                  const clamped = !raw || isNaN(val) || val < 1 ? 10 : Math.min(val, 100)
                  editor.chain().focus().updateAttributes('image', { width: `${clamped}%` }).run()
                }}
                onBlur={e => {
                  const raw = e.target.value
                  const val = parseInt(raw)
                  const clamped = !raw || isNaN(val) || val < 1 ? 10 : Math.min(val, 100)
                  editor.chain().focus().updateAttributes('image', { width: `${clamped}%` }).run()
                }}
                style={{
                  width: 52, height: 26, fontSize: 11,
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 4, padding: '0 4px',
                  flexShrink: 0,
                }}
              />
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>%</span>
            </div>
          )}

          {/* Contextual — table controls */}
          {editor.isActive('table') && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 2,
              padding: '4px 10px',
              borderBottom: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
            }}>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 2 }}>Row</span>
              <ToolbarButton onClick={() => editor.chain().focus().addRowBefore().run()} title="Add row above"><span style={{ fontSize: 10 }}>↑</span></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} title="Add row below"><span style={{ fontSize: 10 }}>↓</span></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} title="Delete row"><span style={{ fontSize: 10, color: '#e05555' }}>✕</span></ToolbarButton>
              <ToolbarDivider />
              <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 2 }}>Col</span>
              <ToolbarButton onClick={() => editor.chain().focus().addColumnBefore().run()} title="Add column left"><span style={{ fontSize: 10 }}>←</span></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} title="Add column right"><span style={{ fontSize: 10 }}>→</span></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} title="Delete column"><span style={{ fontSize: 10, color: '#e05555' }}>✕</span></ToolbarButton>
              <ToolbarDivider />
              <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} title="Delete table"><span style={{ fontSize: 10, color: '#e05555' }}>✕ Table</span></ToolbarButton>
            </div>
          )}

        </div>
      )}

      {/* ── Editor content ── */}
      <div
        ref={editorRef}
        data-dropcap={dropCapLines > 0 ? 'on' : 'off'}
        style={{
          ...(dropCapLines > 0 ? { '--dropcap-lines': dropCapLines } as React.CSSProperties : {}),
          flex: expandable ? undefined : 1,
          overflow: expandable ? 'visible' : 'auto',
          minHeight: expandable ? 240 : undefined,
          padding: '16px 20px',
        }}
        onClick={() => editor.chain().focus().run()}
      >
        <EditorContent editor={editor} style={{ height: '100%' }} spellCheck />
      </div>

      {/* ── Popovers ── */}
      {wikiSearch && (
        <WikiLinkPopover
          query={wikiSearch.query}
          coords={wikiSearch.coords}
          onSelect={insertWikiLinkInline}
          onClose={() => setWikiSearch(null)}
        />
      )}

      {sessionSearch && (
        <SessionLinkPopover
          query={sessionSearch.query}
          coords={sessionSearch.coords}
          onSelect={insertSessionLinkInline}
          onClose={() => setSessionSearch(null)}
        />
      )}

      {spellSearch && (
        <SpellLinkPopover
          query={spellSearch.query}
          coords={spellSearch.coords}
          onSelect={insertSpellLink}
          onClose={() => setSpellSearch(null)}
        />
      )}

      {soundSearch && (
        <SoundLinkPopover
          query={soundSearch.query}
          coords={soundSearch.coords}
          onSelect={insertSoundLink}
          onClose={() => setSoundSearch(null)}
        />
      )}

      {wordSuggest && !readOnly && (
        <WordSuggestPopover
          matches={wordSuggest.matches}
          coords={wordSuggest.coords}
          onSelect={insertWordLink}
          onClose={() => setWordSuggest(null)}
        />
      )}

      {hoveredSpell && (
        <SpellCard
          spell={hoveredSpell.spell}
          x={hoveredSpell.x}
          y={hoveredSpell.y}
          onMouseEnter={cancelSpellClose}
          onMouseLeave={() => setHoveredSpell(null)}
        />
      )}

      {articleHover.card}
    </div>
  )
}