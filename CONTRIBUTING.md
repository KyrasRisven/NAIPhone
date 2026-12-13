# Contributing

## The one rule

Edit `src/NAIPhone.naiscript`, never the built file. The build strips comments and spaces to fit NovelAI's 2 MB script limit, so the built file is not meant to be read or changed.

## Making a change

1. Branch from `main`.
2. Edit `src/NAIPhone.naiscript`. Leave a short comment on anything a later reader could get wrong, starting with the version number, for example `// 9.1.0: ...`.
3. Run `npm run check`. Every line must pass. It checks that:
   - the built file is the same program as the source (token by token);
   - the header `version:` matches `SCRIPT_VERSION`;
   - there are no type errors;
   - no `u`-flag regex uses an escape QuickJS rejects;
   - NovelAI's TypeScript step can still read the result;
   - the built file is under 2 MB.
4. Open a pull request. Say what changed for players, in a sentence or two.

## Releasing

Bump all four together: the header `version:` and `updatedAt:`, `SCRIPT_VERSION`, and add a short `NEW in x.y.z:` entry at the top of `updateNote` with a matching entry in `CHANGELOG.md`. Both are for players: new features, additions to existing ones, and fixes, in plain words. Backend, API, storage and repo changes go in `DEV_CHANGELOG.md` instead. Then `npm run check`, and attach `dist/NAIPhone.naiscript` (renamed `NAIPhone-vX.Y.Z.naiscript`) to a GitHub release. If the bridge changed, bump its `@version` and `BRIDGE_VERSION`. If the script needs that bridge, also bump `REQUIRED_BRIDGE_VERSION`.

## Things that have bitten us

- **QuickJS.** NovelAI runs scripts in QuickJS. Avoid the `u` regex flag and `\p{...}` classes; some escapes that browsers accept, QuickJS rejects.
- **Keywords and brackets.** `typeof(x)?.y` without a space breaks in NovelAI (it becomes `typeof_optionalChain`). The build keeps keyword spaces, and the check catches it.
- **Size.** The built file must stay under 2 MB. Large self-contained features are good candidates for an external app (see `docs/external-apps.md`).
- **Storage.** Prefer `historyStorage` for things that should follow undo, and the app cache for small per-story state. Write a migration if you change a stored shape.

## Apps

New apps go in `apps/<name>/` as their own `.naiscript`, using the external app API. They need no change to the main script.
