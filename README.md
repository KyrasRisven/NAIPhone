# NAIPhone

A phone that lives inside your NovelAI story. Text characters in private and group chats, get photos back, scroll a social feed, run a dating app, and let lore, memory and the story shape every reply. NAIPhone is a NovelAI script (`.naiscript`), plus a Tampermonkey userscript (the bridge) that makes the pictures.

Based on Chat Simulator by Davits1, built on NAIPhone V8 by Myrmex.

## Install

1. **The script.** In NovelAI, open your story's script settings and add `NAIPhone.naiscript` from the latest release.
   - Want a smaller phone? `NAIPhone-Lite.naiscript` is the same phone without Lustron, Scrollr, Clickr and Bloomr. Add one or the other, not both. Your saved posts, profiles and credits in those apps are kept if you switch.
2. **The bridge.** Install [Tampermonkey](https://www.tampermonkey.net/), then add `NAIPhone-bridge.user.js` from the latest release. Since bridge 8.4.29, Tampermonkey updates the bridge by itself when a new release comes out, and NovelAI's User Scripts window gets a **⬇ Latest release** button that imports the newest version of the script and of each app. Since bridge 8.4.36, the **Import** button there also takes the release .zip, so you do not need to unpack it. Since bridge 8.4.30, the phone's Settings › Updates page sets which repos it looks in. Since bridge 8.4.37, the phone's home screen shows a notification when there is an update. It draws the images, puts Camera photos into the story, plays the phone sounds, and does much of the phone's look.
   - Had the separate **Story Painter** userscript from before bridge 8.4.26? It's built into the bridge now, so remove it from Tampermonkey.
3. **Apps (optional).** Extra apps are separate scripts. The phone's 🛍️ App Store lists them and says which ones need an update. Since bridge 8.4.35, its Install and Update buttons do the import for you. To do it by hand, add each one to the same story the same way, then switch it on with the dot next to its name, for example `apps/discard/NAIPhone-ExtApp-Discard.naiscript` for card games.

Use the built files from the Releases page. The file in `src/` is the annotated source and is too large for NovelAI.

To try the newest code before a release: open the **Actions** tab, click the newest **Build NAIPhone** run, and download **NAIPhone-<version>** under Artifacts. It's a .zip holding the built script, the userscripts and the apps. This is untested work in progress.

## What's in here

| Folder | What it holds |
| --- | --- |
| `src/` | `NAIPhone.naiscript`, the annotated source. Edit this one. |
| `bridge/` | The Tampermonkey userscript (the bridge): images, Camera photos in the story, phone sounds, and the phone's look. |
| `apps/` | Apps that run as their own scripts and plug into the phone. |
| `docs/` | How the external app API works. |
| `tools/` | Build and checks. |
| `dist/` | Build output (not committed). |

## Building

```
npm install
npm run check
```

`npm run check` builds `dist/NAIPhone.naiscript` and `dist/NAIPhone-Lite.naiscript` and runs every release check. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

- Davits1, original Chat Simulator
- Myrmex, NAIPhone V8
- MPotts, NAIPhone (Codex fork)
- Kyras, the external app API and the Discard app port
- Everyone in the Discord who sends bug reports and ideas
