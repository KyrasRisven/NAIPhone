# Script Analysis Guide

This guide lists eleven lenses for auditing NAIPhone scripts, including external apps under `apps/` and host features under `src/`. Use it to find bugs, clarity gaps, safety leaks, and maintenance risks before release.

**Related guides:** [external-apps.md](external-apps.md) (wire protocol, hooks, and host RPCs), [extapp-spec-checklist.md](extapp-spec-checklist.md) (schema and cross-app contract checks), [testing-in-novelai.md](testing-in-novelai.md) (local sandbox and live NovelAI testing), and [CONTRIBUTING.md](../CONTRIBUTING.md) (host layout and release rules).

## How to Run an Audit

1. Choose the lenses that match the script. Skip lenses that do not apply (for example, skip the adult gate if the script handles no adult content). Apply Lens 11 to external apps and to any host `src/` change that touches `src/external-apps/`.
2. Read the live source code directly. Do not rely only on specs or older reports.
3. Group every finding into one of five tiers:
   - **Tier 0 — Safety, Privacy, and Data Loss:** Adult-gate leaks, cross-persona leaks, permanent data corruption, or window crashes.
   - **Tier 1 — Functional Bugs:** Broken controls, lost state, silent failures, or wrong behavior.
   - **Tier 2 — Usefulness and Clarity:** Confusing mental models, weak first-run paths, dead settings, or missing explanations.
   - **Tier 3 — Visibility and Workflow:** Hidden active state, missing shortcuts, missing counts, or extra taps.
   - **Tier 4 — Polish and Consistency:** Density, font-size drift, repeated generic labels, or internal jargon in player-facing text.
4. Record the file path, line range, root cause, and concrete fix for each finding in a fix plan.
5. Verify fixes through all four stages below:
   1. **Static checks:** Run `npm run check` for host `src/` changes (it builds both NAIPhone and NAIPhone Lite under 2 MB and validates `apps/apps.json`). For external apps under `apps/`, run `node tools/check-transpile.js <file>`, `node tools/regex-lint.mjs <file>`, an LF line-ending check, and a `< 2 MB` size check. Apps have no TypeScript check (see Lens 9).
   2. **Local QuickJS-WASM sandbox (`sandbox/`):** Run `npm run sandbox` (or `node sandbox/server.mjs`) for interactive UI, theme, and bridge checks. Run `node sandbox/test-smoke.mjs` for automated QuickJS-WASM smoke verification. See [testing-in-novelai.md](testing-in-novelai.md) for setup and first-load steps.
   3. **Headless test processor:** Run the script's headless test suite if one exists. If the script has no headless test suite, build a headless processor before closing the audit:
      - **Node `vm` headless processor:** Follow `apps/tether/tether-headless-test.mjs`, `apps/pulse/pulse-headless-test.mjs`, or `apps/vibes/vibes-headless-test.mjs`. Transpile the `.naiscript` with Sucrase, mock `api.v1` and the NAIPhone host, validate UI node schemas and static QuickJS rules, and test state transitions, undo/redo, clock jumps, adult gates, persona switches, and cross-app messages.
      - **Headless QuickJS-WASM sandbox processor:** Follow `sandbox/test-smoke.mjs` and `apps/tether/tether-sandbox-test.mjs`. Boot `dist/NAIPhone.full.naiscript` plus the external app inside `quickjs-emscripten` using `sandbox/transpile.mjs` and `sandbox/src/ui-validator.ts`. Verify QuickJS execution, strict UI tree validation, heap usage under `memoryLimit`, lorebook import, and real cross-worker messaging.
   4. **Live NovelAI smoke test:** Test real LLM output, token budgets, bridge image generation, and live NovelAI React DOM and theme contrast in a fresh story.

---

## 1. UI and Interaction Mechanics

Check how screens, inputs, buttons, and modals behave inside the NAIPhone window.

- **Phone viewport (`380x600`) layout:** Keep the navigation bar pinned above the scrolled content area. Put `whiteSpace: "nowrap"` on tab buttons so short labels do not wrap unevenly. Keep tap targets large enough for comfortable clicks.
- **Strict UI schema validation:** Check for duplicate UI `id` values, bare primitives or nested arrays inside `content`, non-string `text`/`id`/`title`/`placeholder`/`label`/`src`/`alt` values, non-primitive `style` values, unknown input fields, and oversized window trees. Any of these causes NovelAI to reject the whole window.
- **Light and dark theme readability:** Set explicit background, surface, text, and font styles on both full screens and modals. White text on a transparent modal becomes unreadable in a light NovelAI theme.
- **Collapsible section state:** Do not pass `initialCollapsed: true` to a collapsible section that triggers a full redraw on click. Store open/closed state in a map so the section stays open across taps.
- **Text input lifecycle:**
  - Put a visible label above every text input. Placeholders disappear once the field contains text.
  - The host already defaults `textInput`, `multilineTextInput`, `numberInput`, and `sliderInput` to `immediate: false` (while `checkboxInput` defaults to `immediate: true`). Audit app-side UI wrappers to make sure text inputs do not set `immediate: true` or run heavy `onChange` writes, and that `sliderInput` and `numberInput` set `immediate: true` only when live updates are intentional.
  - Wire `submitActionId` (external app wire descriptor) or `onSubmit` (host `api.v1.ui.part` and local wrappers) on every single-line input when any hint tells the player to press Enter to save. Do not promise Enter-to-save on `multilineTextInput`, because Enter inserts a newline.
  - With `keepTyped: true`, the host restores its cached draft whenever the new `initialValue` matches the previous one. Rotate `fieldKey` or pass `resetDrafts: true` after submit when an input must clear back to empty. Also scope `fieldKey` per record or pass `resetDrafts: true` when switching between records that share the same `initialValue`.
- **Modal lifecycle:**
  - Pick the right modal `size` (`small`, `medium`, or `large`) so core controls do not overflow.
  - Avoid duplicate buttons in the top banner and footer. Make sure every button redraws the modal instead of the hidden screen behind it.
  - Do not block background screen redraws with any local modal-open flag. Closing a modal via the host `×` button sends no event back to the script.
  - If an app uses a bounded callback ring, pin active callback IDs (for example, via a pinned-ID set like `_vuiPinnedIds`) so long sessions do not evict live buttons.
- **Action safety:**
  - Require two-tap confirmation for destructive or irreversible actions (delete, reset, end, clear, or permanent state logs).
  - Clear any armed confirmation automatically when the player taps a different button.
  - Let the player target one character in multi-partner scenes instead of firing on every participant at once.
- **Conflicting options:** Show inline warning flags next to contradicting checkboxes that name the conflicting option. Avoid hard-blocking combinations when external apps can layer temporary modifiers.
- **Handoff and selection state:** Test opening the app from an active chat, a calm chat with no stored scene yet, and an ended scene. Confirm the selected target never vanishes or falls back silently to the wrong character.

---

## 2. Usefulness, Onboarding, and Clarity

Check whether a player understands the app and gets value without reading a long spec.

- **First-run path:** Do not force new users onto a low-impact setup screen before the core loop. Surface high-value features (such as an optional Messenger status bar shortcut) in a dismissible quick-start card.
- **Mental-model load:** Count how many meters, drivers, tags, and toggles the player must track at once. Flag overlapping numbers or knobs that mean almost the same thing in plain language.
- **Explainability:** Keep a short "Recent changes" log (last 6 to 8 plain lines) showing why a value moved, stalled, or hit a cap.
- **UI-to-prompt honesty:** Verify that every editable field either changes AI context, affects simulation logic, or states clearly which feature uses it. Remove or wire dead inputs.
- **Manual correction levers:** Provide quick manual nudges (such as `-15` / `+15` buttons or sliders) so players can fix missed automated detection in one tap.
- **Essentials vs fine-tuning:** Keep the highest-impact controls at the top of edit screens. Move secondary knobs into a collapsible section, and provide one-tap presets for multi-field setups.
- **Plain player-facing copy:** Keep internal codes, raw storage tags, and snake_case identifiers out of buttons, banners, and toasts. Use distinct, section-specific save button labels instead of repeating bare `"Save"`.

---

## 3. Prompt Quality and Token Cost

Check what the script actually sends to the AI model and how much context space it uses.

- **Prompt cache stability:** Put slow-changing profile blocks in the stable system slot and fast-changing live state in the trailing reply note. Confirm unchanged static blocks do not churn each turn.
- **Plain-language cues:** Translate internal enum values and trait IDs into short, concrete effect phrases so the model applies them reliably.
- **Medium awareness:** Verify that cues match the channel: typing habits for texting, voice and pauses for calls, physical detail for in-person chats and Location Chat, and narrative cues for the main story.
- **Voice call text-only cues:** On voice calls, describe voices and background noises in words. Never assume NAIPhone plays audible sound.
- **Conflict with core prompts:** Check whether injected instructions duplicate or contradict NAIPhone system prompts or sibling apps.
- **Token budget scaling:** Measure approximate token size for single-character and maximum-size group scenes. Check whether cold-start settings omit useful character personality cues too early.
- **Host API version fallbacks:** Provide a plain `body` fallback alongside `sections` or `threadSections` when targeting older hosts. Gate newer API calls on the reported host API version.

---

## 4. Simulation Math and Pacing Balance

Check how numeric models behave across normal and extreme play sessions.

- **Turn-by-turn pacing curves:** Trace 5-to-20-turn scenes across slow, default, and fast presets to confirm meters climb, hold, and recover smoothly.
- **Floor and ceiling traps:** Check interactions between caps, floors, brakes, and multipliers that can pin a value permanently or make a feature unreachable.
- **Runaway loops:** Verify that linked effects, passive ticks, and chained bonuses stay strictly bounded (single-hop or capped) with zero recursion.
- **Clock decay balance:** Check hourly decay and recovery rates against typical idle gaps, sleep intervals, and overnight jumps.

---

## 5. Detection Accuracy and LLM Output Parsing

Check how reliably the script reads player passages, AI prose, and structured LLM responses.

- **False positives:** Test plain everyday sentences, idioms, and metaphorical wording that accidentally match keyword lists.
- **Negation and refusal:** Check how heuristics handle phrases like `"do not touch me"`, `"not yet"`, or backing away.
- **False negatives:** Test subtle, slow-burn, or poetic passages that score zero under regex heuristics.
- **Quoted dialogue and speaker attribution:** Confirm quotes from another character and scenes without the persona do not credit the wrong participant or change pair history.
- **Structured LLM output parsing:** Verify parsers tolerate markdown formatting (such as `**TAG:**`), missing delimiters or chevrons, truncated replies, and empty output when reasoning exhausts `max_tokens`.
- **Tier handoff:** Confirm optional AI analyzer passes replace (never stack with) heuristic deltas, defer side effects cleanly, drop stale results, and fall back safely on timeout or error.
- **Async race and epoch guards:** Confirm slow analyzer passes and `budgetGenerate` calls check an epoch or generation counter before writing state. Late responses must not overwrite a manual stop, persona switch, adult-off toggle, or story undo.

---

## 6. Undo, Redo, Swipe, Delete, and Clock Edge Cases

Check state integrity across history edits, rewrites, reloads, and clock changes.

- **Split storage:** Keep story-passage hashes in `historyStorage` (so they follow NovelAI undo) and delta records in `storyStorage` (so they survive reload and never bloat undo snapshots).
- **Full rollback:** Verify that Story Undo, Messenger Redo, Swipe, Delete, Rewind, and Wipe restore all derived state, queued actions, cached effects, and external side effects together. External writes such as Hook A outfits and Clickr credits (`adjustClickrBalance`) do not roll back automatically on story Undo, so document or revert them explicitly.
- **Pre-commit swipe and retry safety:** Confirm swipes, retries, and rejected replies do not mutate persistent state or emit external bus writes before final commit.
- **Rewrite and channel timing:** For `handlesReplyRewrite`, confirm rewritten prompts exclude the replaced reply while keeping the player's own message, and send `replyRewriteReady` within the host's 1-second wait window before any slow analyzer call. For `handlesChannelChange` (API 1.14), send `channelChangedReady` within 1 second when a call rings, and query `getChatChannel` on startup because a call may already be live.
- **Clock anomalies:** Maintain a timestamp inventory covering every stored `*Ts` field. Test toggling the phone clock on and off (convert both countdown targets and elapsed-time baselines such as `*SinceTs` and `lastCheckTs`), advancing warning baselines so banners do not loop every tick, small backward clock adjustments (no negative decay), large forward jumps (`>= 120` min cleanup), and browser reloads before the first clock tick.

---

## 7. Cross-App Integration Behavior

Check how the script behaves alongside other NAIPhone external apps.

- **Ownership handoff:** Verify which app owns shared state (such as clothing, location, stream presence, or status meters) when two apps are active together, and confirm both apps do not fight over the same field.
- **Cross-app contract accuracy:** Verify outbound payload field names, units, multiplier vs additive polarity, and stored external handles (such as `outfitItemId` returned by `addItem`) against [external-apps.md](external-apps.md) and peer specs. See Lens 11 for exact NAIPhone host and hook contracts.
- **Deduplication:** Check that shared events emit once per cause and are not duplicated by replay, Redo, or peer listeners.
- **Stale caches and orphaned layers:** Confirm expired modifiers, stimuli, and links drop on clock ticks. Give players a manual dismiss button (`×`) for orphaned external layers.
- **Per-integration toggles:** Test disabling each connected-app toggle (including Hook A and Hook D opt-outs) and confirm the script stops reacting to that app cleanly.
- **Broadcast scoping:** Verify that cross-app messages respect per-chat mutes, adult gates, and replay-suppression guards during Redo or Swipe.

---

## 8. Adult Gate, Persona Isolation, and Multi-Partner Safety

For any script that handles adult or persona-scoped data, audit every read and output boundary.

- **Host-level `adultOnly` declarations:** Verify adult apps set `adultOnly: true` on their manifest, `app:set-context`, `app:set-chat-button`, and `app:set-character-visual-tags` (and `adultContactsOnly: true` on `playerActivity`).
- **Three-check adult gate:** Confirm host adult content is enabled, the persona passes `isAdult`, and every target contact passes `isAdult`. Unknown age or a failed host lookup must count as not adult.
- **Immediate lock on flip:** Check that toggling adult content off clears contexts, hides status bar buttons, closes open modals, and shows a lock screen with exact instructions.
- **Multi-partner and `nearbyIds` suppression:** Verify that a single underage or unknown-age member in a group chat, Location Chat, voice call, multi-character story, or `nearbyIds` (in-room non-members and voice-call overhearers) suppresses all adult context, visual tags, outgoing links, incoming echoes, and background messages.
- **Per-persona isolation (including external stores):** Switch between two personas and confirm zero live state leaks across personas. Dressr (Hook A), Mapr (Hook D), and Core's `narrative_sync` are keyed by `characterId`, not `personaId`. On persona switch, clear Persona A's pushed items, modifiers, and active timers, then re-assert Persona B's state.
- **Deleted, pruned, and renamed contacts:** Confirm soft-deleted contacts (`inContacts: false`) stay hidden while keeping saved data, and fully removed contacts are pruned cleanly. Clean up foreign-key references (`keyholderId`, `controllerId`, `fromId`/`toId`) when a referenced contact is deleted or fails `isAdult`. Reload `getContacts` on `naiphone:contacts:changed` and post-delete `host:ready`.

---

## 9. Storage Growth, IPC Load, Host Rules, and QuickJS Limits

Check runtime stability and repository rules inside NovelAI's sandbox.

- **Bounded storage:** Verify that every log, history ring, and pending-event queue enforces a strict maximum length and expires stale entries.
- **Storage migrations, `lorebookDataInMemory` (API 1.11), and first-load timing:** Write a migration whenever a stored shape changes. Handle contact ID re-keying without overwriting non-empty target threads with empty ones. Guard against opening an app before NAIPhone finishes importing lorebook contacts on first start.
- **Memory budget:** Review declared `memoryLimit` and avoid cloning huge state trees on every turn or keypress.
- **IPC frequency and `budgetGenerate` timeouts:** Count host RPCs and broadcasts per turn, per keystroke, and per modal tap. Collapse redundant host-data refresh RPCs inside rapid UI redraws. For `budgetGenerate`, start your timeout at `rpc:progress` `stage: "started"`, not when queueing the call.
- **Host-script rules (`src/` only):**
  - Keep NAIPhone Lite parity: update `src/lite/stubs.ts` and `LITE_LEAVES_OUT` / `LITE_KEEPS` in `tools/join.js` when changing omitted apps.
  - Check `src/order.txt` load order for temporal dead zone (TDZ) hazards on top-level `const` and `let`.
  - Read config via `getConfigValue`, not raw `api.v1.config.get`.
  - Keep release metadata in sync: header `version:` and `updatedAt:`, `SCRIPT_VERSION`, `updateNote`, `CHANGELOG.md`, `apps/apps.json` (including `needsNaiphone`), and bridge versions.
- **QuickJS and build compliance:**
  - Prefer no `u` regex flag in new code. A `u`-flag regex must not hold an escape that QuickJS rejects. `tools/regex-lint.mjs` checks these escapes, and `npm run check` fails on them. The main script has `u`-flag regexes, and they pass this check.
  - `tools/regex-lint.mjs` always exits with code `0`. Read its last line, which must say `0 risky`. It does not flag `\p{...}`, so search for `\p{` yourself and use none.
  - Always keep a space after keywords (`typeof (x)?.y`, not `typeof(x)?.y`).
  - LF line endings only (zero `\r\n`).
  - Stay under 2 MB for both host builds (NAIPhone and NAIPhone Lite) and for every external app.
  - Run `npm run check` for host `src/` changes (and `apps/apps.json` validation). For external apps under `apps/`, run `node tools/check-transpile.js <file>`, `node tools/regex-lint.mjs <file>`, an LF check, and a size check.
  - Apps have no TypeScript check. `npx tsc` cannot read a `.naiscript` file, and the app tests use only Sucrase. The apps also do not pass tsc: Mapr gives over 600 errors with the filters of `tools/check.mjs`. So for apps, `check-transpile.js` is the gate.
  - To use tsc on one app change, compare the error count before and after the change:
    1. Remove the header, up to and including `---*/`, and save the rest as a `.ts` file.
    2. Run `node node_modules/typescript/bin/tsc --noEmit --target es2020 --lib es2020 --skipLibCheck --strict false --noImplicitAny false <file>.ts`.
    3. Count the `error TS` lines. A higher count after the change points to a new error.

---

## 10. Code Structure, Local Sandbox, and Headless Test Coverage

Check maintainability and automated test confidence before release.

- **Dead code and unused helpers:** Find fields that are written but never read, helpers that are defined but never called, and obsolete migration paths.
- **Duplicated logic:** Spot UI builders or engine formulas copied across multiple screens or modals where behavior can drift.
- **Silent errors:** Review empty `catch {}` blocks to make sure failures do not corrupt state or leave the player stuck without feedback.
- **Local sandbox verification:** Run the script inside the local QuickJS-WASM sandbox (`npm run sandbox` or `node sandbox/test-smoke.mjs`) to verify boot, Sucrase transpilation, strict UI validation, QuickJS heap usage, lorebook loading, and cross-worker messaging.
- **Headless test processor:** Build a headless test processor if the script lacks one, and add regression tests for every Tier 0 and Tier 1 bug found:
  - Use a Node `vm` mock-host processor (modeled on `apps/tether/tether-headless-test.mjs` or `apps/pulse/pulse-headless-test.mjs`) for fast coverage of logic, UI rules, undo/redo, clock anomalies, adult gates, persona switches, and cross-app messages.
  - Use a QuickJS-WASM sandbox processor (modeled on `sandbox/test-smoke.mjs` and `apps/tether/tether-sandbox-test.mjs`) to execute the real transpiled script with `sandbox/transpile.mjs` and `sandbox/src/ui-validator.ts` inside `quickjs-emscripten`.
- **Live NovelAI checklist:** List every behavior that cannot be tested locally (real LLM generation quality, real token and allowance refills, bridge image generation, live NovelAI React DOM and theme contrast, Enter key submission, scroll behavior, and account-level script limits) so it is verified in a fresh NovelAI story.

---

## 11. External App API and Hook Contracts

Audit every external app (and host code in `src/external-apps/`) against the live contract in [external-apps.md](external-apps.md) (`naiphone-ext/1.0`, Host API `1.16`, Cross-App Hooks `1.8`).

- **Handshake, discovery, and envelopes:**
  - Handle both startup `host:ready` / `naiphone:core:ready` and late-start `host:discover`.
  - Send `protocol: "naiphone-ext/1.0"`, `type`, `senderScriptId`, and `targetScriptId` (when addressed) on protocol messages. Direct cross-app hook messages use the `naiphone:` prefix without requiring `protocol`.
  - Verify `app:register` manifest fields (`appId`, `version`, `adultOnly`, `hasSettings`, `hasBackgroundActivity`, `playerActivity`, `handlesReplyRewrite`, `handlesChannelChange`, `skipCachedLaunchRender`, `supportsHexHitNow`) match actual app behavior.
  - Handle `app:unregister` cleanly (only the registering script can unregister).
- **Screen, modal, and RPC lifecycle:**
  - `app:render` (since `9.1.11`) draws only while the phone is open on `ext:<appId>` or launching. Pass `forceOpen: true` only when intentionally opening a closed phone.
  - Handle all `app:open` reasons (`launch`, `rerender`, `back`, and `deep_link` with `params`), `app:leave` (empty `nextScreen` means the phone closed), `app:open-settings`, and `app:command`.
  - Manage pop-ups with `app:open-modal`, `app:update-modal`, and `app:close-modal` using a stable `modalId`, `replaceExisting` when swapping views, and `reopenActionId` for the `‹` back button.
  - Handle `rpc:response` failures (`ok: false` with `error`, including oversized-result errors since `9.1.11`). For `budgetGenerate`, handle `rpc:progress` (`"queued"` then `"started"`) and keep a normal fallback timeout for hosts older than API `1.10`.
- **Context slots, chat buttons, and visual tags (API `1.13`):**
  - `app:set-context`: use `slot` (stored under `appId:slot`), `target` (`"story" | "chat" | "both"`), `chatPlacement` (`"system" | "reply_note"`), `adultOnly`, `sections` (up to `200`), `threadSections` (up to `200`), `sharedBody`, and a plain `body` fallback for older hosts.
  - `app:set-chat-button`: wire `openMode` (`"modal"` sends `app:command` with `command: "chat_status_bar"`, `"app"` sends `app:open` with `reason: "deep_link"`, both carrying `{ contactId, threadId, isGroup, memberIds }`) and `adultOnly`.
  - `app:set-character-visual-tags`: send tags for up to `200` people per message, with at most `300` letters of tags for each person, set `adultOnly` when needed, and assume tags apply only on live-scene surfaces (`messenger`, `camera`, `streamr`).
- **Player-directed activity (`playerActivity`, API `1.15`):**
  - Keep ambient simulation on `hasBackgroundActivity` / `app:background-tick`. Use `playerActivity` / `app:player-activity-tick` only for proactive outreach toward the player.
  - Always pick outreach targets from `eligibleContactIds`, handle `host:player-activity-changed`, and send `app:set-player-activity` with `reason: "sync"` only when `configured` is `false` (use `reason: "user_action"` for manual edits).
- **Hook A (`outfit_provider`):**
  - Register with `handlesItems: true` only if the app handles `removeItem`, `addItem`, and `discardItem`.
  - Honor layer modes (`"override"`, `"patch"`, `"default"` clear) and `narrative_sync` priority (`40` default, `75` when story changes override wardrobe). Pushing or clearing with `reason: "user_action"` or `clearExternalOverride: true` drops the story layer.
  - Address `removeItem`, `addItem`, and `discardItem` (~`450 ms` relay), plus `wearOutfit` and `releaseOutfit` (~`2.5 s` relay, no Core fallback), to Core (`targetScriptId` set to Core or Core RPC). Do not broadcast commands that Core also relays, or a piece can be processed twice. Send `lockItem` directly to the provider because Core does not relay it.
  - Handle Dressr `1.5.0`/`1.6.0` locks (`keptLocked`, `blockedBy`, `byCharacterId`/`keyholderId`, `force: true`, and synthetic keyholders for solo timed locks because `keyholderId === wearerId` allows self-unlock). Ignore `isBaseline: true` in Dressr `1.2.0` 17-zone coverage diffs, and match Dressr `1.17.0` `accessorySlot` strings exactly.
- **Hook B (`clock_bus`):**
  - Sync on startup with `naiphone:clock:getState` and consume `naiphone:clock:tick` (`tickSeq`, `currTimestamp`, `deltaMinutes`, `reason`).
  - Use `Math.floor(currTimestamp / 1440)` as the day number (`365`-day year rollover). Expect backward jumps on `"sync"` ticks (manual edits or story Undo) by expiring far-future timestamps. Keep `advanceClock` values finite and `<= 366` days.
- **Hook C (`gallery_bus`) and bridge image contracts:**
  - Register generated images via `naiphone:gallery:register` (`visibility: "gallery" | "hidden_thumbnail"`) and clear local image pointers on `naiphone:gallery:purged`.
  - Use an image part ID prefix that the bridge recognizes (`nai-`, `discard`, `cards-`, `card-image-`, `streamr`, `ext-`).
  - `pin-` is a `msgId` prefix, not a part ID prefix. The bridge never removes an image with a `pin-` `msgId` from its cache. Use it only for an image that the app shows again and again. Delete such an image with `deleteImageRequests` and `deleteFromBridge: true` when the app no longer needs it.
  - Check `keepAlpha`, `referenceImageIds` (up to `4`, paired with `noReferences: false`), and graceful fallback when the bridge is absent (such as `nai-pace-bar` animations).
- **Hook D (`location_provider`) and scene switches:**
  - Set `perCharacter: true` when pushing per-character snapshots so `"*"` represents the player's place and omitted characters fall back to `source: "base"`. Ignore `null -> firstLocationId` initial baseline syncs as travel events.
  - Match co-location rules (`locationId` plus matching or empty `roomName`, falling back to `areaName`). Re-query `getHostInfo().locationProvider` (`{ running, enabledForApp }`) before location checks because providers can register or leave at any time.
  - Handle `naiphone:scene:switched` (hooks `1.8`) when a location app tracks character movement.
- **Live stream bus (hooks `1.6` / `1.7`):**
  - Keep `beatId` idempotent in `syncStreamToLocationChat`, never echo `syncMeta` lines back to the app, and clean up via `removeSyncedThreadMessages` and `naiphone:stream:clear`.
  - For player-hosted streams (`isPlayerHost: true`), end the stream when `personaId` differs from `streamerId`. Respect Hook D opt-out (forces `present: false` and `reason: "not_colocated"`).
- **Narrative, thread, voice call, and key RPC contracts:**
  - In `naiphone:narrative:passage`, treat `priorText` as context only (do not re-score it as new text). Read `messages`, `channel` (`"text" | "call" | "in_person"`), `callId`, and `nearbyIds`.
  - Handle `naiphone:thread:messagesRemoved` (arrives after the new reply on `redo` or `swipe`), `naiphone:thread:replyRewrite` (do not mutate saved state on `"start"`, reply with `replyRewriteReady` within `1 s`), and `naiphone:thread:channelChanged` (reply with `channelChangedReady` within `1 s` on `"ringing"`, query `getChatChannel` on startup).
  - Verify RPC limits and semantics: `isAdult` (up to `200` IDs, ignores `enable_adult_content`, sheet age beats lorebook, unknown age without `adultOverride` returns `false`), `appendThreadMessages` (up to `6` messages, `replyNote` max `600` characters, check returned `triggered`), `ensureContact` (`addToContacts: false`), and `getLorebookEntries` (`category` fields).
  - Gate newer API calls on reported `hostApiVersion`, and set `needsNaiphone` in `apps/apps.json` when an app requires a newer host version.
