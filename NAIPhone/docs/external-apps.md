# External apps (naiphone-ext/1.0)

An external app is its own `.naiscript` in the same story as NAIPhone. It puts an icon on the phone's home screen, draws its screens and pop-ups inside the phone window, can add settings, background activity and story context, and can call back into NAIPhone. Everything goes over NovelAI's script messaging (`api.v1.messaging`). The API was designed and built by Kyras. Host API version 1.3, wire protocol `naiphone-ext/1.0`.

The easiest start is to copy Part 1 (the client SDK, `NAIPhoneExternalAppClient`) and Part 2 (the small UI helpers) from `apps/discard/NAIPhone-ExtApp-Discard.naiscript`. They handle the handshake, actions and calls back to the host.

## Lifecycle

1. NAIPhone broadcasts `host:ready` at start-up. An app that starts later broadcasts `host:discover` and gets the same answer.
2. The app sends `app:register` with its manifest. The host answers `app:registered`. The icon now shows on the home screen.
3. Tapping the icon sends `app:open` (reason `launch`, `rerender` or a deep link with `params`). The app answers with `app:render`.
4. Taps and typing in the app's UI come back as `app:event`.
5. Leaving the app sends `app:leave`. The status-bar gear sends `app:open-settings`, background ticks send `app:background-tick`, and other host commands send `app:command`.

Every message carries `protocol: "naiphone-ext/1.0"`, `type`, `senderScriptId` and, when addressed, `targetScriptId`.

## Manifest (`app:register`)

| Field | Meaning |
| --- | --- |
| `appId` | Short id; the phone screen becomes `ext:<appId>`. |
| `label`, `emoji` | Home-screen label and icon. |
| `iconBg`, `iconShadow` | Icon CSS background and shadow. |
| `homePartId` | Part id of the icon (lets the bridge style it). |
| `adultOnly` | Hidden unless adult content is on. |
| `hasSettings`, `settingsSummary` | Adds a row under Settings › Apps. |
| `hasBackgroundActivity`, `backgroundWeight` | Takes a share of NAIPhone's background activity rolls. |
| `skipCachedLaunchRender` | Do not redraw the last screen while waiting for the app. |
| `supportsHexHitNow` | The app handles the Hex screen's "hit now" itself. |

## App to host

| Type | What it does |
| --- | --- |
| `app:render` | Draw the app's screen: `root` or `roots`, `windowTitle`, `statusBar` (`showClock`, `showHome`, `showSettings`, `showBars`, `showBattery`, `showLastChat`, `extraLeft`, `extraRight`), `containerStyle`, `bodyStyle`, `imageReferenceContactIds`, `initialDrafts`, `resetDrafts`, `forceOpen`. |
| `app:update-parts` | Change parts in place (`parts`, `draftPatch`). |
| `app:open-modal` / `app:update-modal` / `app:close-modal` | Pop-ups by `modalId`: `title`, `size`, `content`, `initialDrafts`, `replaceExisting`, `reopenActionId` (used by the ‹ back button). |
| `app:navigate` | Go to another phone screen (`target`, for example `scrollr`). |
| `app:set-context` | Add a block to the story context: `header`, `body`, `enabled`, `priority`. |
| `app:unregister` | Remove the app. |
| `rpc:request` | Call a host method (below). Answered by `rpc:response` with the same `requestId`, `ok`, and `result` or `error`. |

## UI nodes

Screens and pop-ups are trees of plain objects: `{ kind, id?, style?, content? }` where `kind` is `column`, `row`, `box`, `collapsibleSection`, `text`, `image`, `button`, `textInput`, `multilineTextInput`, `numberInput`, `sliderInput` or `checkboxInput`. Buttons carry an `actionId`; inputs carry a `fieldKey` and optional `changeActionId` / `submitActionId`. Typed values travel back with every event as `drafts`, keyed by `fieldKey`.

## Host methods (`rpc:request`)

| Method | Params | Returns |
| --- | --- | --- |
| `getHostInfo` | | host and API version, current screen, adult setting, persona, clock, theme |
| `getPersona` | | `personaId`, `displayName`, `isProtagonist` |
| `getContacts` | `includeHidden`, `avatarSize` | contacts with avatars |
| `resolveDisplayNames` | `ids` | `names` |
| `registerLlmInstructions` | `categoryFilters`, `instructions` | adds the app's prompts to the Instructions manager |
| `getLlmInstruction` / `getLlmInstructions` | `key`, `modelCode`, `vars` / `items` | the user's current text for a prompt |
| `getRoleplayContextBundle` | `participantIds`, `speakerId`, `include…` flags, `storyMaxTokens` | lore, story, environment, hex and relationship context |
| `isGenerationBusy` | | `busy` |
| `budgetGenerate` | `messages`, `params`, `waitForIdle`, `logSource` | generated text, through NAIPhone's budget and logging |
| `resolveImageGenMeta` | `targets` | photo metadata for the bridge |
| `upsertImageRequest` | `msgId`, `prompt`, `aspect`, `forceNewSeed`, `senderContactId`, `sourceApp`, `preciseReferenceContactIds`, … | the stored photo request |
| `deleteImageRequests` / `getImageRequestsMeta` | `ids` / `ids` or `category` | |
| `getClock` / `advanceClock` | — / `minutes` | the phone's clock |
| `getClickrBalance` / `adjustClickrBalance` | — / `delta`, `allowNegative` | Clickr credits |
| `notifyBanner`, `playCue`, `logTokens` | | notifications, sounds, token log |
| `getRecentThreadMessages` | `contactId`, `limit` | recent chat messages |
| `ensureContact` | `lorebookId`, `addToContacts` | |
| `getHexState` / `openHexModal` | `contactId`, … | hexes |
| `getLorebookEntries` | `useCharacterSheets` | lorebook entries |
| `getBloomrState`, `saveBloomrData`, `saveBloomrMyProfiles`, `setBloomrLanguage`, `bloomrAdoreProfile`, `bloomrOpenChat`, `generateScrollrDatePost` | | Bloomr data (Bloomr is built in; these exist for an external Bloomr) |
| `triggerBackgroundActivity` | `probabilityFactor` | runs NAIPhone's background activity |

## Notes

- Image part ids still need to match what the bridge looks for (`nai-`, `discard`, `cards-`, `card-image-`, `streamr`, `ext-` prefixes), or the bridge will not see them.
- An app keeps its own data in its own storage keys.
- Keep apps under 2 MB too; each is its own script.
