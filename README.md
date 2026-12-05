# 🛒 Flagship Store

Store IDs and stuff for [Flagship](https://github.com/Techrul/flagship), a launcher for Scratch games.

It lists **verified** games (tested in Flagship and known to work well) and **recommended** games, plus a tuned
**preset** for some of them. When you add a game from the Store, Flagship applies that preset automatically.
Changes here reach Flagship within minutes. No app update needed.

> [!WARNING]
> **Vibe-coded, like Flagship.** The scripts and workflows here were written by an AI ([Claude](https://claude.ai)) and
> are directed and tested by Techrul, who decides what goes in the Store. See
> [Flagship's README](https://github.com/Techrul/flagship#readme) for what that means.

> [!NOTE]
> The Store tab in Flagship isn't built yet. This repo is its data, set up first.

## Adding a game (owner only)

1. **Actions** tab → **Add to Store** → **Run workflow**.
2. Paste the line from Flagship's **Add to Store…** (once that exists), *or* type the project ID and tick
   **Verified** / **Recommended**. Tick **Remove** to take a game out.
3. **Run workflow**. About a minute later the game is in `store.json`.

Only people with write access to this repo (just the owner) can see the **Run workflow** button, and the
workflow also refuses to run for anyone else. Issues are turned off, so nobody else can add or request anything here.

## Files

| File | What it is | Edited by |
|---|---|---|
| `curation.json` | The verified and recommended lists (newest first) and the presets | The **Add to Store** form, or by hand |
| `store.json` | What Flagship downloads: the lists plus each game's title, author, thumbnail link and Scratch stats | Generated, don't edit |
| `scripts/store.mjs` | Checks changes and builds `store.json` | |

`store.json` is rebuilt after every change and **once a day**, to refresh love/view counts and to mark games that
were unshared on Scratch as unavailable (they stay listed until you remove them).

A preset is an optional `profile` (`enhanced` or `vanilla`) plus `settings` changed just for that game, using the
same names as Flagship's settings. Anything else is rejected, so a typo can't break the Store.

## Privacy

Flagship only **downloads** `store.json` from GitHub. Nothing is sent back: no accounts, no tracking, no stats about
who uses the Store. Game info comes from Scratch's public API, and thumbnails are linked to Scratch, not copied here.

## Credits & license

Games belong to their creators and are shared on Scratch under Scratch's Creative Commons license; the Store only
lists them and links back. Flagship and this Store are not affiliated with the Scratch Team or Scratch Foundation.

The scripts and curation data in this repo are MIT licensed. See [LICENSE](LICENSE).
