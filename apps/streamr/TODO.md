# Streamr TODO

## Host API: give back a Hex turn on rewind

Status: open. This change belongs to the main NAIPhone script, not to Streamr.

### Problem

The Streamr rewind (↩) undoes one beat. Since Streamr 1.8.6, the rewind restores the image, the wardrobe list, the Superchat credits, and the story clock. However, the rewind cannot restore the Hex state of the streamer or the co-host.

Each beat calls `getHexState` with `consume: true` after the generation succeeds. In the host, `hexInstructionFor` (`src/hex/state-instructions.ts`) then changes the Hex in these ways:

- It lowers `left` by 1.
- When `left` reaches 0, it clears the Hex (`dials`, `facts`, `rules`, `vices`, `looks`) and sets `wornOff: true`.
- It moves the creep counter (`creepCount`, `creepStep`).
- When the Hex already wore off, it resets `wornOff` to `false`.

The external app API has no call that undoes these changes. As a result, a rewind can leave a Hex with one turn less, or end a Hex that should still be active.

### Proposed host change

1. In `getHexState`, when `consume: true`, return the Hex state from before the consume step as a new field, for example `prevState`.
   - The value can be the full `HexState` object or an opaque token that the host can read back.
2. Add a new RPC: `restoreHexState`.
   - Parameters: `contactId` and the `prevState` value from step 1.
   - Effect: write that state back with `setHex`.
   - Only accept a state that came from `getHexState`, so that an app cannot set any Hex that it wants.
3. Update `docs/external-apps.md` (the RPC table) and bump the external app API version.

### Streamr change after the host change

- In `executeStreamBeat`, keep the `prevState` of the streamer and of the co-host in the undo snapshot (`BeatUndoSnapshot`), for example as `hexPrev` and `cohostHexPrev`.
- In `rewindLastBeat`, call `restoreHexState` for each saved state.
- If the host is older and has no `restoreHexState`, skip this step without an error.
- Bump the Streamr header `version:` and the boot log line.
