// path: src/constants/hints.tsx
import type { ReactNode } from 'react'
import type { ModuleId } from '../modules/registry'
import { useModules } from '../modules/useModules'
import { keybindings, formatChord, type BindingId } from '../utils/keybindings'

// Small inline keycap for rendering link sigils / shortcuts inside hint items.
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd style={{
      fontFamily: 'var(--font-mono, monospace)', fontSize: 11,
      background: 'var(--bg-surface)', border: '1px solid var(--border)',
      borderRadius: 4, padding: '0 5px', color: 'var(--gold)', fontWeight: 600,
      whiteSpace: 'nowrap',
    }}>
      {children}
    </kbd>
  )
}

/** The keycap for a remappable shortcut, as it is currently bound. */
function Shortcut({ id }: { id: BindingId }) {
  const { chords } = keybindings.use()
  return <Kbd>{formatChord(chords[id])}</Kbd>
}

/**
 * Shown on the (i) beside every VTT import button. The question it exists to
 * answer is "which of Dungeon Alchemist's exports do I pick?", so it names
 * both and says what each one costs you.
 */
export const VTT_IMPORT_HINT =
  'Import a map from Dungeon Alchemist, Foundry VTT or anything that writes Universal VTT. Both formats work: a .dd2vtt / .uvtt file carries its own picture, while a Foundry scene .json needs you to pick the image too. Either way the walls come across for fog of war, and the grid is calibrated for the table automatically.'

// ── Hints that follow the campaign's modules ──────────────────────────────────
// A line about a module shows only while that module is on, so a trimmed
// campaign isn't told about maps, spells or sounds it doesn't have.

/** A hint line that applies only with `needs` on (and `without` off). */
export interface GatedItem { needs?: ModuleId[]; without?: ModuleId[]; item: ReactNode }
export type HintItem = ReactNode | GatedItem

const needs = (ids: ModuleId | ModuleId[], item: ReactNode): GatedItem =>
  ({ needs: Array.isArray(ids) ? ids : [ids], item })
const without = (id: ModuleId, item: ReactNode, alsoNeeds: ModuleId[] = []): GatedItem =>
  ({ without: [id], needs: alsoNeeds, item })

export function isGated(i: HintItem): i is GatedItem {
  return !!i && typeof i === 'object' && 'item' in i && ('needs' in i || 'without' in i)
}

/** The lines of a hint that apply to a campaign with these modules. */
export function hintLines(hint: Hint, isOn: (id: ModuleId) => boolean): ReactNode[] {
  return hint.items.flatMap(i => !isGated(i) ? [i]
    : (i.needs ?? []).every(isOn) && !(i.without ?? []).some(isOn) ? [i.item] : [])
}

export function hintTitle(hint: Hint, isOn: (id: ModuleId) => boolean): string {
  return hint.titleWithout && !isOn(hint.titleWithout.module) ? hint.titleWithout.title : hint.title
}

const joinList = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`

/** What the search palette covers in this campaign. */
function SearchScope() {
  const { isOn } = useModules()
  return <>{joinList(['articles', 'sessions', ...(isOn('dm-notes') ? ['DM notes'] : []), ...(isOn('maps') ? ['map pins'] : [])])}</>
}

/** The DM Notes line about links, naming only the sigils that work in this campaign. */
function NotesLinks() {
  const { isOn } = useModules()
  return (
    <>
      Notes support the same <Kbd>[[</Kbd>{isOn('rules') && <> <Kbd>@@</Kbd></>} <Kbd>\\</Kbd> links as articles
      {isOn('soundboard') && <> (and <Kbd>%%</Kbd> for a clickable sound)</>} — plus the autolink dropdown (type a capitalised name) and click-to-link underlines.
    </>
  )
}

/** The sections an article grows under its text, by type, for the modules that are on. */
function ArticleSections() {
  const { isOn } = useModules()
  const rules = isOn('rules'), loot = isOn('loot-tables')
  const rows = [
    ['Characters', [rules && 'stat block', loot && 'loot table']],
    ['Creatures', [rules && 'stat block', rules && 'variants (goblin, sorcerer goblin, archer goblin…)', loot && 'loot table']],
    ['Locations', [isOn('maps') && 'can hold multiple maps']],
    ['Items', [rules && 'item stat block']],
    ['Quests', ['objectives and rewards']],
  ] as const
  return (
    <>
      The sections under the article text depend on its type:
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
        {rows.map(([type, parts]) => {
          const shown = parts.filter(Boolean) as string[]
          return shown.length > 0 && (
            <span key={type} style={{ lineHeight: 1.4 }}>
              <span style={{ color: 'var(--gold)', opacity: 0.5 }}>· </span>{type} — {shown.join(', ')}
            </span>
          )
        })}
      </span>
    </>
  )
}

/** The panels in an article's right-hand column, for the modules that are on. */
function ArticleColumn() {
  const { isOn } = useModules()
  const names = ['Details', ...(isOn('timeline') ? ['Timeline'] : []), ...(isOn('relations') ? ['Webs', 'Connections'] : []), 'Linked From', 'Tags']
  return <>The column to the right shows the article's overview: <strong>{names.join(', ')}</strong>.</>
}

export interface Hint {
  title: string
  /** A different title while the module it names is off. */
  titleWithout?: { module: ModuleId; title: string }
  items: HintItem[]
}

// Hints keyed by context. Pages/panels set the active context via
// store.setHintContext(); the floating HintsWidget renders the match.
export const HINTS: Record<string, Hint> = {
  // The map hub, and the classic layout it falls back to: Maps is always on here.
  'campaign-hub': {
    title: 'Make this hub yours',
    items: [
      <>Use <strong>Customise</strong> (top right) to show or hide the world map and dashboard panels.</>,
      <><strong>Active quests</strong> lists the quests in play. On the map hub they're grouped by place, and clicking a place finds it on the map.</>,
      needs('clocks', <><strong>Ticking clocks</strong> can be advanced right here on the hub.</>),
      <>After adding a world map, you can press <strong>Edit</strong> to add Points of Interest (POIs) and link sessions and wiki articles that are related to that area.</>,
      <>POI's on the world map are clickable to show the linked articles and session, which are also clickable.</>,
      <>Press <Shortcut id="search" /> anywhere to search the whole campaign: <SearchScope />.</>,
      <>Press <Shortcut id="find" /> to find and highlight a word on the current page.</>,
    ],
  },

  // The hub of a campaign with Maps off (CodexHub).
  'codex-hub': {
    title: 'Your campaign at a glance',
    items: [
      <>Each chapter is an article type. Click one to open the wiki at that type, or click a title to open that article.</>,
      <><strong>In play</strong> shows your last session and the next one you're preparing.</>,
      <><strong>Needs attention</strong> opens the wiki on articles that are empty or short, unconnected, or linked to but not written yet.</>,
      <>Use <strong>Customise</strong> (top right) to show or hide the side panels.</>,
      <>Want a world map here instead? Edit the campaign from <strong>All campaigns</strong> and turn on Maps.</>,
    ],
  },

  'session': {
    title: 'Maps, pins & encounters',
    titleWithout: { module: 'maps', title: 'Scenes & notes' },
    items: [
      needs('maps', <>Import one or multiple session maps to get started.</>),
      needs('maps', <>No map needed? Hit <strong>New Scene</strong> for a mapless text page — a tab that's just a rich-text editor. Handy for read-aloud boxed text, social/roleplay encounters, puzzles, or handouts. Scenes reorder, rename, move between sessions and delete just like maps.</>),
      without('maps', <>Hit <strong>New Scene</strong> for a page of its own: read-aloud boxed text, a social encounter, a puzzle or a handout. Drag the tabs to reorder them; scenes can be renamed, moved to another session or deleted.</>),
      <><strong>Notes</strong> (top right) keeps running notes while you play.</>,
      needs('maps', <>Enter <strong>Edit</strong> to add Points of Interest (POIs) to the map.</>),
      needs('maps', <>Drag map tabs to reorder them; click a POI to open its location panel. Within these POI's you can link to articles, sessions or spells if needed.</>),
      needs(['maps', 'rules'], <>Changing the POI type to <strong>Combat</strong> will add a <strong>Combatant</strong> tab where you can manage a combat encounter.</>),
      needs('maps', <>If you need to move a map to another session, enter <strong>Edit</strong> and click options for that map to move it to another session and all its POI's travel with it.</>),
    ],
  },

  'combat-tracker': {
    title: 'Running an encounter',
    items: [
      <>Add a creature with average or rolled HP — rows auto-sort by initiative.</>,
      <>Type initiative, click AC to override, and toggle the box to deal damage or heal.</>,
      <>Track limited-use resources per creature.</>,
      needs('loot-tables', <>Roll a creature's loot from its stat block.</>),
      <>Clicking the <Kbd>Stats</Kbd> button on a creature opens its stat block in a movable widget. Multiple different stat blocks can be opened at once.</>,
    ],
  },

  'wiki-article-read': {
    title: 'Reading vs. editing',
    items: [
      <>Articles open read-only — click <strong>Edit</strong> (top right) to make changes.</>,
      <>Changes save on their own when you hit Save or leave the article.</>,
      <>Press <Shortcut id="find" /> to highlight a word on a page.</>,
      <>Press <Shortcut id="search" /> to search the whole campaign.</>,
    ],
  },

  'wiki-linking': {
    title: 'Link as you write',
    items: [
      <>Type <Kbd>[[</Kbd> to link a wiki article</>,
      needs('rules', <>Type <Kbd>@@</Kbd> to link a spell</>),
      <>Type <Kbd>\\</Kbd> to link a session</>,
      needs('soundboard', <>Type <Kbd>%%</Kbd> to link a sound — clicking it plays it on the soundboard</>),
      <>Or just write: start a <strong>capitalised</strong> name and a dropdown suggests matching articles — <Kbd>Tab</Kbd> or <Kbd>Enter</Kbd> to link. Names already written that match an article get a dotted underline; click it (or press <Kbd>Ctrl+Shift+L</Kbd>) to link.</>,
      <ArticleSections />,
      <ArticleColumn />,
      <><Kbd>Details:</Kbd> (Vitality, Attitude…). Set their statuses for the given article, when setting a track value it will be added as a tag for that article.</>,
      <>Some Details fields — <strong>Location</strong>, <strong>Faction</strong>, <strong>Religion</strong>, <strong>Leader</strong>, <strong>Allies</strong> and friends — don't have a fixed list. They offer the articles you've already written, grouped under headings like <em>“Location articles”</em>, so the choices grow as the wiki does. Nothing to configure: create a Faction article and every Faction picker in the campaign offers it. <strong>Custom…</strong> is always there for anything you haven't written up yet.</>,
      needs('timeline', <><Kbd>Timeline:</Kbd> (Birth, Events, Dates, Deaths, Destructions etc) You can add whatever events relevant for this article on the timeline from here and define what they are.</>),
      needs('relations', <><Kbd>Webs:</Kbd> Create a web related to this article. Example uses are a faction or religion article and you want to create a web for its hierachy.</>),
      needs('relations', <><Kbd>Connections:</Kbd> This article's links in every web it's part of (family trees, hierarchies, networks), grouped by web. They update automatically as you draw edges in <strong>Webs</strong>.</>),
      <><Kbd>Linked From:</Kbd> This shows articles that link to the current article.</>,
      <><Kbd>Tags:</Kbd> The tags are used to categorize and filter articles in search. Custom tags can also be added at the bottom of the tracks menu.</>,
    ],
  },

  'wiki-graph': {
    title: 'Reading the graph',
    items: [
      <>Click a node to open its article; dashed nodes are broken <Kbd>[[links]]</Kbd> — click one to create that article.</>,
      <>Double-click a node to focus its neighborhood; use the depth stepper to widen it, or press <Kbd>Esc</Kbd> to clear.</>,
      <>Hover a node to trace every connection it has, including broken links and suggestions.</>,
      <>Turn on <strong>Recency</strong> to color nodes by how long since they were last edited — handy for finding stale corners.</>,
      <><strong>Suggestions</strong> surfaces article titles mentioned in prose but not yet linked. </>,
      <><strong>Hide types</strong> drops whole categories from the layout.</>,
    ],
  },

  'timeline': {
    title: 'Getting around the timeline',
    items: [
      <>Hit <strong>Add event</strong> (top right) to create an event and place it on a day.</>,
      <>Give an article an in-world date and it shows up here automatically: one lane per article, people on the left, places and events on the right.</>,
      <>Zoom with the <strong>− / +</strong> control or <strong>Ctrl + scroll</strong>; long empty stretches fold away so both ends stay readable.</>,
      <>Hover a shield for dates and a summary; <strong>Filter</strong> and <strong>Calendar</strong> (eras colour the spine) shape the view.</>,
    ],
  },

  'relations': {
    title: 'Mapping relationships',
    items: [
      <>Webs map any kind of relationship in the world: bloodlines, chains of command, alliances, trade, quest steps.</>,
      <>Pick a <strong>template</strong> when creating a web. <strong>Family tree</strong> adds union nodes, <strong>Hierarchy</strong> adds editable rank tiers, <strong>Flow</strong> tidies left→right for quest steps or cause &amp; effect, and <strong>Network</strong> is a free canvas for everything else.</>,
      <>Edges you draw here appear automatically under <strong>Connections</strong> on each linked article.</>,
      <>Drag from any of a node's four dots to connect two nodes.</>,
      <>Hold <Kbd>Shift</Kbd> (or <Kbd>Ctrl+Shift</Kbd>) and drag on empty canvas to rubber-band select several nodes at once — or switch the toolbar from <strong>Pan</strong> to <strong>Select</strong> to make plain dragging do it.</>,
      <><Kbd>Ctrl+click</Kbd> a node to add it to (or drop it from) the selection. Dragging any selected node moves the whole group, and <Kbd>Del</Kbd> removes them all.</>,
    ],
  },

  'loot-tables': {
    title: 'How random tables work',
    items: [
      <>Tables are grouped by category in the sidebar — hit + on a category to add one there.</>,
      <>Give each item a drop chance %; tables save as you edit.</>,
      needs(['rules', 'maps'], <>Attach a table to a creature's stat block, then roll it from the combat tracker.</>),
      without('maps', <>Attach a table to a creature's stat block to roll its loot from there.</>, ['rules']),
      <><strong>Reset defaults</strong> restores the built-in tables if you need them back.</>,
      <><Kbd>Creature tables</Kbd> are intended to provide a standard loot table for various creature types.</>,
      <><Kbd>Vendor tables</Kbd> are intended to provide a standard loot table for various vendor types.</>,
      <><Kbd>Location tables</Kbd> are intended to provide a standard loot table for various location types.</>,
      <><Kbd>Custom tables</Kbd> are intended for unique loot scenarios not covered by the built-in options.</>
    ],
  },

  'dmnotes': {
    title: 'Organise your notes',
    items: [
      <>Drag pages to reorder them, or drop them into a folder.</>,
      <NotesLinks />,
      <>Press <Shortcut id="find" /> to highlight a word in the open note; <Shortcut id="search" /> searches all notes, articles, and sessions at once.</>,
    ],
  },

  'soundboard': {
    title: 'Building a soundboard',
    items: [
      <>The <strong>Sound Library</strong> holds every sound — the bundled starters plus anything you import. Import into a column to add it.</>,
      <>Custom boards pull their sounds from the library: <em>Add Sounds</em> on a board, or <em>Add to soundboard</em> on a library row.</>,
      <>Link a board to a session so it auto-loads when you open that session.</>,
      <>Search filters the library, a board, or the widget's pads by name.</>,
    ],
  },
}
