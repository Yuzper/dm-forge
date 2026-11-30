// The rich-text editor for a player's notes. Loaded on demand (React.lazy), so
// reading the portal never downloads the editor.
//
// Plain formatting only — the server keeps exactly this set (portal-server/
// app/notes.py), so there's no point offering links or images it would drop.
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

export default function NotesEditor({ initial, busy, onSave, onCancel }: {
  initial: any | null
  busy: boolean
  onSave: (doc: any) => void
  onCancel: () => void
}) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, codeBlock: false })],
    content: initial ?? '',
    autofocus: 'end',
  })
  if (!editor) return null

  const btn = (label: string, title: string, active: boolean, run: () => void) => (
    <button type="button" title={title} className={'ne-btn' + (active ? ' on' : '')}
      onMouseDown={e => { e.preventDefault(); run() }}>{label}</button>
  )

  return (
    <div className="notes-editor">
      <div className="ne-toolbar">
        {btn('B', 'Bold', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
        {btn('I', 'Italic', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
        {btn('S', 'Strikethrough', editor.isActive('strike'), () => editor.chain().focus().toggleStrike().run())}
        <span className="ne-sep" />
        {btn('H2', 'Heading', editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
        {btn('H3', 'Small heading', editor.isActive('heading', { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
        <span className="ne-sep" />
        {btn('•', 'Bulleted list', editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run())}
        {btn('1.', 'Numbered list', editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run())}
        {btn('❝', 'Quote', editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run())}
      </div>
      <EditorContent editor={editor} className="ne-content prose" />
      <div className="ne-actions">
        <button className="login-btn ne-save" disabled={busy} onClick={() => onSave(editor.getJSON())}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button className="account-signout" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
