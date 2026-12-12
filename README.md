# 🛒 Flagship Store

Store IDs and stuff for [Flagship](https://github.com/Techrul/flagship), a launcher for Scratch games.

It lists the games in the Store (every one tested in Flagship) and which of them are **recommended**, plus a tuned
**preset** for some of them. When you add a game from the Store, Flagship applies that preset automatically.
Changes here reach Flagship within minutes. No app update needed.

> [!WARNING]
> **Vibe-coded, like Flagship.** The scripts and workflows here were written by an AI ([Claude](https://claude.ai)) and
> are directed and tested by Techrul, who decides what goes in the Store. See
> [Flagship's README](https://github.com/Techrul/flagship#readme) for what that means.

> [!NOTE]
> The **Store** tab is in Flagship's beta builds now, and arrives for everyone in the next stable release.

## Adding, editing and removing games (owner only for now)

**Add or edit:** **Actions** tab → **Add to Store** → **Run workflow**, then either:
- **paste the line** from Flagship's **Add to Store…** (it has everything: lists, tags, note, and the game's tuned settings), or
- **fill in the fields:** project ID, **Recommended**, **tags**, a short **note**, and the preset
  (**profile**, **FPS**, **interpolation**, **controller support**).

Every form takes the project ID **or the link** straight from your browser (scratch.mit.edu/projects/… or
turbowarp.org/…).

**Editing** a game is the same form with its ID: anything left on *keep* (and empty tags/note) stays as it is, so only
what you change changes. To remove a game's tags or note, type a single `-` in that box.

**Touch** is its own choice (not a tag): *yes* for games that play well on a touchscreen, because they have their
own on-screen buttons or are played by tapping. Flagship shows a badge and a "Works with touch" filter for them. An edited game keeps its place; only games new to the Store (or new to Recommended) go to the
front. For a new game, *keep* means not Recommended.

**Remove:** **Actions** → **Remove from Store** → **Run workflow** with the project ID. Its preset, tags and note go too.

**Staff pick:** **Actions** → **Staff pick** → **Run workflow** with a project ID that's already in the Store and, if you
like, a short message about why you picked it. It's shown as a quote, signed with the name in **Signed**
(“So good, the art alone is worth it” — Techrul); clear that box for no name. It becomes the **Staff pick** at the top of the Store; earlier picks move
to **Past staff picks**. Choose *unpick* to take a game out of the staff picks (it stays in the Store).

About a minute later `store.json` is updated. Only people with write access to this repo (just the owner) can see
the **Run workflow** button, and the workflows also refuse to run for anyone else. Issues are turned off, so nobody
else can add or request anything here.

## Files

| File | What it is | Edited by |
|---|---|---|
| `curation.json` | Every game in the Store (`verified`, the name is historical) and the recommended ones, newest first, with presets, tags, notes and staff picks | The forms, or by hand |
| `store.json` | What Flagship downloads: the lists plus each game's title, author, thumbnail link, Scratch stats, tags, note and preset | Generated, don't edit |
| `scripts/store.mjs` | Checks changes and builds `store.json` | |

`store.json` is rebuilt after every change and **once a day**, to refresh love/view counts and to mark games that
were unshared on Scratch as unavailable (they stay listed until you remove them).

A preset is an optional `profile` (`enhanced` or `vanilla`) plus `settings` changed just for that game, using the
same names as Flagship's settings. Tags are lowercase words and dashes (up to 8), notes are plain text (up to 200
characters). Anything else is rejected, so a typo can't break the Store.

## Privacy

Flagship only **downloads** `store.json` from GitHub. Nothing is sent back: no accounts, no tracking, no stats about
who uses the Store. Game info comes from Scratch's public API, and thumbnails are linked to Scratch, not copied here.

## Credits & license

Games belong to their creators and are shared on Scratch under Scratch's Creative Commons license; the Store only
lists them and links back. Flagship and this Store are not affiliated with the Scratch Team or Scratch Foundation.

The scripts and curation data in this repo are MIT licensed. See [LICENSE](LICENSE).
