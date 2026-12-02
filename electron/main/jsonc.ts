// path: electron/main/jsonc.ts
// JSON with comments, for the DM's rule packs (electron/main/ipc/rules.ts):
// // line and /* block */ comments are blanked out, strings left untouched,
// before JSON.parse. Blanking rather than deleting keeps JSON.parse's error
// positions pointing at the right place in the DM's file. A leading byte-order
// mark (Notepad can add one) is dropped as well.

export function stripJsonComments(text: string): string {
  const parts: string[] = []
  const n = text.length
  let i = 0
  let from = 0 // start of the text not yet copied
  while (i < n) {
    const c = text[i]
    if (c === '"') {
      // A string: skip to its closing quote, minding escapes.
      i++
      while (i < n && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      i++
    } else if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      const block = text[i + 1] === '*'
      let end: number
      if (block) {
        const close = text.indexOf('*/', i + 2)
        end = close === -1 ? n : close + 2
      } else {
        end = text.indexOf('\n', i)
        if (end === -1) end = n
      }
      parts.push(text.slice(from, i), text.slice(i, end).replace(/[^\r\n]/g, ' '))
      i = from = end
    } else {
      i++
    }
  }
  parts.push(text.slice(from))
  return parts.join('')
}

export function parseJsonc(text: string): unknown {
  return JSON.parse(stripJsonComments(text.replace(/^﻿/, '')))
}
