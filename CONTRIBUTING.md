# Contributing

## The one rule

Edit the parts in `src/`, never a file in `dist/`. The build joins the parts and strips comments and spaces to fit NovelAI's 2 MB script limit, so the built file is not meant to be read or changed.

## Making a change

1. Branch from `main`.
2. Edit the part in `src/` whose theme fits the change (see "Where code goes" below). Leave a short comment on anything a later reader could get wrong, starting with the version number, for example `// 9.1.0: ...`.
3. Run `npm run check`. Every line must pass. It builds both release files, NAIPhone and NAIPhone Lite, and checks for each that:
   - every `.ts` file in `src/` is listed once in `src/order.txt`, and every listed file exists;
   - the release file keeps the header and every top-level name (`tools/minify.js` shortens only names inside functions);
   - the header `version:` matches `SCRIPT_VERSION`;
   - there are no type errors;
   - no `u`-flag regex uses an escape QuickJS rejects;
   - NovelAI's TypeScript step can still read the result;
   - the built file is under 2 MB.

   The release file is shortened, so it is hard to read. To debug, load `dist/NAIPhone.full.naiscript` (the parts joined, comments and all) or run `npm run build:readable` for `dist/NAIPhone.readable.naiscript` (no comments, names as written).
4. Open a pull request. Say what changed for players, in a sentence or two.

## Where code goes

The main script is split into parts: `src/<theme>/<subtheme>.ts`, or `src/<theme>.ts` when the theme needs no subtheme. The theme is the app the code is for (`messenger`, `scrollr`, `lustron`, `camera`, ...) or the shared system (`core`, `storage`, `settings`, `generation`, `images`, `outfits`, ...). The subtheme says what kind of code it is (`storage`, `screen`, `post-generation`, ...).

- `src/order.txt` lists the parts in load order. `npm run join` writes them as one file, `dist/NAIPhone.full.naiscript`, which you can paste into a story to test.
- All parts share one global scope, like the single file they came from. A function or type can go in any part. A top-level `const` or `let` that code reads while the script loads must come earlier in `order.txt` than that code.
- To add a part: create the file, start it with a banner such as `// ── Scrollr: polls ──`, and add its path to `src/order.txt`.
- `node tools/split.js <file>` splits a whole old copy of the script into parts in an empty folder.

## Releasing

Bump all four together: the header `version:` and `updatedAt:`, `SCRIPT_VERSION`, and add a short `NEW in x.y.z:` entry at the top of `updateNote` with a matching entry in `CHANGELOG.md`. Both are for players: new features, additions to existing ones, and fixes, in plain words. Backend, API, storage and repo changes go in `DEV_CHANGELOG.md` instead. The header is in `src/core/header.ts`. `SCRIPT_VERSION` and `updateNote` are in `src/core/constants-storage-keys-update-note.ts`. If the bridge changed, bump its `@version` and `BRIDGE_VERSION`. If the script needs that bridge, also bump `REQUIRED_BRIDGE_VERSION`.

There are two types of release:

| Type | Tag | File | Release text |
|---|---|---|---|
| Full release | `v9.1.11` | `NAIPhone-9.1.11.zip`: both NAIPhone scripts, the bridge and the apps | `RELEASE_NOTES.md` |
| App release | `mapr-v1.0.57` | the `.naiscript` file of that app | `apps/mapr/RELEASE_NOTES.md` |

For an app release, bump the app's header `version:`, the version that it reports to the phone, and its version in `apps/apps.json`. Add its notes to `CHANGELOG.md` under a heading of its own, such as `## Mapr 1.0.57`. Do not bump NAIPhone. If the app does not work with older NAIPhone versions, set `needsNaiphone` in its `apps/apps.json` entry, for example `"needsNaiphone": "9.1.12"`. The bridge and the App Store then warn players who have an older NAIPhone.

Then make the release:

1. Write the release text for the new version in the file from the table. It replaces the text of the last release, and it is the whole text of the GitHub release. The first line must name the version.
2. Run `npm run check`. Commit, and merge into `main`.
3. In the Actions tab, run **Draft release** on `main`, and choose "full release" or the app. It runs the checks again, and creates a draft release with the text and the file.
4. Read the draft on the Releases page. To change it, commit the change and run **Draft release** again.
5. Click **Publish release**. The workflow `pages.yml` then builds the GitHub Pages site again from all releases, with the newest version of each script, and writes the address of that Pages site into the copied bridge. Tampermonkey updates the bridge from there (`@updateURL`, since bridge 8.4.29), and the bridge's "Latest release" button reads the scripts from there. The bridge itself comes only from a full release. `pages.yml` also gives the "Latest" mark on GitHub back to the newest full release.

One-time setup for GitHub Pages: Settings › Pages › Source: "GitHub Actions", and Settings › Environments › github-pages › Deployment branches and tags: add the tag rules `v*` and `*-v*`, because a release runs the workflow on its tag.

A second repo, such as a fork, can hold a backup of the Pages site. The bridge reads it when the main site does not answer. The workflow `backup-site.yml` in the second repo builds the site once an hour from the releases of the main repo, and publishes it when something changed. The second repo needs no releases of its own. Setup in the second repo:

1. Settings › Secrets and variables › Actions › Variables: add `BACKUP_OF` with the value `MPotts93/NAIPhone`.
2. Settings › Pages › Source: "GitHub Actions".
3. In the Actions tab, enable **Backup site** if GitHub shows it as disabled, and run it one time by hand.

In a public repo, GitHub stops the schedule after 60 days with no activity in the repo. Enable the workflow again in the Actions tab then.

## Things that have bitten us

- **QuickJS.** NovelAI runs scripts in QuickJS. Avoid the `u` regex flag and `\p{...}` classes; some escapes that browsers accept, QuickJS rejects.
- **Keywords and brackets.** `typeof(x)?.y` without a space breaks in NovelAI (it becomes `typeof_optionalChain`). The build keeps keyword spaces, and the check catches it.
- **Size.** The built file must stay under 2 MB. Large self-contained features are good candidates for an external app (see `docs/external-apps.md`).
- **Storage.** Prefer `historyStorage` for things that should follow undo, and the app cache for small per-story state. Write a migration if you change a stored shape.

## Apps

New apps go in `apps/<name>/` as their own `.naiscript`, using the external app API. They need no change to the main script.
