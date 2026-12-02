# Sharing with Players

How to share a curated, per-player view of your campaign wiki and world map. Players
sign in to the **player portal** with a username and password you give them, and see
**only** what you shared with them.

Your DM database never leaves your machine. DM Forge works out each player's view on
your computer and pushes only that to the portal server; the server never decides what
anyone may see. Setting up the server is covered in
[portal-server/README.md](portal-server/README.md); the design is in
[docs/player-portal-plan.md](docs/player-portal-plan.md) and
[docs/player-pages-plan.md](docs/player-pages-plan.md).

> The older **static site** export (encrypted bundles in a folder, pushed to GitHub
> Pages) was removed on 2026-12-01. A site published that way stays online until you
> delete it from its host.

---

## 1. Add your players

Open **Players** in the sidebar (between Sessions and Game Rules). You can also get
there from any article's **"Visible to"** pill → **"Manage players…"**, or an item's
**"Given to"** pill → **"Quantity, attunement, notes…"**.

In the **Roster** card, for each player set:
- **Display name**: shown as a greeting
- **Username** + **password**: the password their portal account *starts* with. They
  can change it on the portal; after that, the password here no longer works for them
  and **Reset password** in the Portal card is how you set it back.
- **Character** *(optional)*: link their player-character article to auto-share it and
  its stat block with them

The **Party** card above it holds the party level, which caps how far players can level
their characters in the portal's builder.

## 2. Choose what each player sees

- **Per page:** the **"Visible to"** pill in an article's header → *Whole party* or
  specific players. Pages are hidden by default until you share them.
- **Per field:** the small **eye icon** on each info-box track row, date field and
  timeline milestone → *Everyone* / *DM only* / *Some players*. The icon stays faint
  when a field is on its default and lights up when it isn't, so anything you've
  restricted reads at a glance. **Date fields and `Status` default to DM-only.**
- **Inside a page:** select text and hit the **eye-off** button in the editor toolbar to
  mark it **DM-only**. It is stripped from what players get, so one page serves both
  audiences. The selection doesn't have to be text: an **image** inside it is flagged
  too, and shows a dashed red ring. Click an image on its own and hit the same button to
  hide just that image.
- **World map:** a pin or region carries its own **"Visible to"** control in its editor.
  Left alone it reads *Follows page*: it appears for anyone who can see the article it
  links to. Override it to share a pin whose page stays hidden (the party sees a labelled
  marker they can't open), or to hide a pin whose page is shared. Pin loot/encounter
  data is never sent.
- **Items:** give special items to players in the **Given items** card (or an item's
  **"Given to"** pill). A player who holds an item also gets its page and item stats.

## 3. Preview as a player

In the **Portal** card, click **Preview as player** and pick someone. This runs the same
projection a push sends and renders it, without sending anything. You see their page
list, their info-box fields, their tags and their redacted text exactly as they will.

Check here before pushing. Every redaction rule in the app is only as good as your
ability to confirm it, and this is the one place that shows you the result rather than
the intent.

## 4. Push to the portal

The first time, paste the portal's **DM address** and the **DM token** from the
server's `.env` into the Portal card and press **Save**
(see [portal-server/README.md](portal-server/README.md#connect-dm-forge)).

Then press **Push to portal**. A push sends, in order: player accounts (a password
travels only for an account the server doesn't have yet), the images some player's
pages reference, the player web app this DM Forge ships with, and one bundle per player.
It ends by fetching the players' own notes and character builds.

Nothing reaches players until you push. Pages you stop sharing disappear on the next
push, with no announcement.

**Sync** fetches the players' notes and builds without pushing. The Players page also
does this by itself every time it opens.

---

## Updating later

Push again. On each player's next visit the portal shows a **"Since your last visit"**
summary of newly shared and changed pages.

"Updated" means the page changed *for that player*: it's keyed to a hash of what they
actually receive, so editing a DM-only paragraph doesn't nag them about a page that
looks identical from where they're standing.

If you change the player web app itself (anything under `viewer/` or `shared/`) while
running from source, run `npm run build:viewer` before pushing. Otherwise the push
uploads the previous build. A packaged DM Forge (`npm run package`) bundles the app
automatically.

---

## Good to know

- **Each player gets only their own bundle and images.** The server hands a signed-in
  player their bundle and serves an image only to players whose pages reference it.
- **The server is not the authority.** It stores what DM Forge sends; all visibility
  decisions happen on your machine, from the grants you set.
- **What is *not* sent, ever:** unshared pages, DM-only marked text and images,
  DM-only fields, `Status` (unless you set it to Everyone), loot tables, combat
  encounters, other players' stat blocks, session/battle maps, DM notes, your hand-typed
  tags, and the labels behind session links.
