# NAIPhone

A phone that lives inside your NovelAI story. Text characters in private and group chats, get photos back, scroll a social feed, run a dating app, and let lore, memory and the story shape every reply. NAIPhone is a NovelAI script (`.naiscript`), plus a Tampermonkey userscript (the bridge) that makes the pictures.

Based on Chat Simulator by Davits1, built on NAIPhone V8 by Myrmex.

## Install

1. **The script.** In NovelAI, open your story's script settings and add `NAIPhone.naiscript` from the latest release.
2. **The bridge.** Install [Tampermonkey](https://www.tampermonkey.net/), then add `bridge/NAIPhone-bridge.user.js`. It draws the images and much of the phone's look.
3. **The story painter.** Also add `bridge/NAIPhone-story-painter.user.js` to Tampermonkey. It puts Camera photos into the story and plays the phone sounds. Without it, Camera photos stay on "Developing" and never appear in the story.
4. **Apps (optional).** Extra apps are separate scripts. Add each one to the same story the same way, for example `apps/discard/NAIPhone-ExtApp-Discard.naiscript` for card games.

Use the built files from the Releases page. The file in `src/` is the annotated source and is too large for NovelAI.

To try the newest code before a release: open the **Actions** tab, click the newest **Build NAIPhone** run, and download **NAIPhone-<version>** under Artifacts. It's a .zip holding the built script, the userscripts and the apps. This is untested work in progress.

## What's in here

| Folder | What it holds |
| --- | --- |
| `src/` | `NAIPhone.naiscript`, the annotated source. Edit this one. |
| `bridge/` | The Tampermonkey userscripts: the bridge (images and the phone's look) and the story painter (Camera photos in the story, phone sounds). |
| `apps/` | Apps that run as their own scripts and plug into the phone. |
| `docs/` | How the external app API works. |
| `tools/` | Build and checks. |
| `dist/` | Build output (not committed). |

## Building

```
npm install
npm run check
```

`npm run check` builds `dist/NAIPhone.naiscript` and runs every release check. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

- Davits1, original Chat Simulator
- Myrmex, NAIPhone V8
- MPotts, NAIPhone (Codex fork)
- Kyras, the external app API and the Discard app port
- Everyone in the Discord who sends bug reports and ideas
