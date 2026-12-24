# External apps (naiphone-ext/1.0)

An external app is its own `.naiscript` in the same story as NAIPhone. It puts an icon on the phone's home screen, draws its screens and pop-ups inside the phone window, can add settings, background activity and story context, and can call back into NAIPhone. Everything goes over NovelAI's script messaging (`api.v1.messaging`). The API was designed and built by Kyras. Host API version `1.19`, wire protocol `naiphone-ext/1.0`, Cross-App Hooks version `1.9`.

The easiest start is to copy Part 1 (the client SDK, `NAIPhoneExternalAppClient`) and Part 2 (the small UI helpers) from `apps/discard/NAIPhone-ExtApp-Discard.naiscript`. They handle the handshake, actions and calls back to the host.

## Lifecycle

1. NAIPhone broadcasts `host:ready` (including `extHooksVersion: "1.9"`) and `naiphone:core:ready` (advertising `capabilities: ["outfit_provider", "clock_bus", "gallery_bus", "location_provider", "bus_switch", "time_hold"]`) at start-up. An app that starts later broadcasts `host:discover` and gets both answers back. Since 9.1.11, NAIPhone also broadcasts both after the player deletes a contact, so an app must read `getContacts` again when they arrive.
2. The app sends `app:register` with its `manifest` (and optional `bus: { subscribe, provides }`, since 1.18). The host answers `app:registered`. The icon now shows on the home screen.
3. Tapping the icon sends `app:open` (reason `launch`, `rerender`, `back`, or `deep_link` with `params`). The app answers with `app:render`.
4. Taps and typing in the app's UI come back as `app:event`.
5. Leaving the app sends `app:leave` with `nextScreen` (empty when the player closed the phone). The status-bar gear sends `app:open-settings`, background ticks send `app:background-tick`, and other host commands send `app:command`.
6. When a read boundary detects that `enable_adult_content` changed, the host broadcasts `host:adult-changed` `{ adultContentEnabled, updatedAt }`. While adult content is off, the host hides context blocks, chat status-bar buttons, and visual tags for any `adultOnly: true` app.

Every `naiphone-ext/1.0` message carries `protocol: "naiphone-ext/1.0"`, `type`, `senderScriptId` and, when addressed, `targetScriptId`. Direct cross-app hook messages prefixed with `naiphone:` are also accepted by the host without requiring the `protocol` field.

## Manifest (`app:register`)

| Field | Meaning |
| --- | --- |
| `appId` | Short id; the phone screen becomes `ext:<appId>`. |
| `label`, `emoji` | Home-screen label and icon. |
| `iconBg`, `iconShadow` | Icon CSS background and shadow. |
| `homePartId` | Part id of the icon (lets the bridge style it). |
| `adultOnly` | Hidden unless adult content is on. |
| `hasSettings`, `settingsSummary` | Adds a row under Settings › Apps. |
| `hasBackgroundActivity`, `backgroundWeight` | Takes a share of NAIPhone's ambient background ticks (`app:background-tick`) for state changes or movements. Unaffected by **Settings › Sounds and alerts › Background Activity**. |
| `playerActivity` | Since 1.15. For direct actions toward the player only (for example, texting an invite or asking for toy play). Adds a row with an on/off toggle, a `25%`–`400%` rate control, and an individual character filter to **Settings › Sounds and alerts › Background Activity**. Accepts `true` or `{ enabled?, weight?, label?, filterTitle?, filterSubtitle?, defaultCharactersIncluded?, adultContactsOnly? }`. `enabled` defaults to `true`, `weight` defaults to `20` (`1`–`100`), `defaultCharactersIncluded` defaults to `true`, and `adultContactsOnly` defaults to `adultOnly === true`. |
| `skipCachedLaunchRender` | Do not redraw the last screen while waiting for the app. |
| `supportsHexHitNow` | The app handles the Hex screen's "hit now" itself. |
| `handlesReplyRewrite` | Since 1.13. The app gets `naiphone:thread:replyRewrite` before a Redo or Swipe, and answers it. |
| `handlesChannelChange` | Since 1.14. Before the first words of a voice call, NAIPhone waits for the app's answer to `naiphone:thread:channelChanged`. |
| `handlesTimeThaw` | Since 1.19. When a time hold ends, NAIPhone sends `naiphone:time:thawCollect` and waits up to 1.5 s for `naiphone:time:thawReport` so all deferred changes combine into one unified reaction. |
| `version` | The app's own version, such as `"1.0.42"` (since 1.8). Settings › Debug info lists it. |

Since API `1.18`, the `app:register` envelope also accepts an optional sibling `bus` object (`{ subscribe?, provides?, replace? }`) to register Bus Switch routes in the same handshake message. See [Bus Switch](#bus-switch-api-118-hooks-19).

## App to host

| Type | What it does |
| --- | --- |
| `app:render` | Draw the app's screen: `root` or `roots`, `windowTitle`, `statusBar` (`showClock`, `showHome`, `showSettings`, `showBars`, `showBattery`, `showLastChat`, `extraLeft`, `extraRight`), `containerStyle`, `bodyStyle`, `imageReferenceContactIds`, `initialDrafts`, `resetDrafts`, `forceOpen`. Since 9.1.11, it draws only while the phone is open on the app or the app starts. With `forceOpen: true`, it also opens a closed phone. |
| `app:update-parts` | Change parts in place (`parts`, `draftPatch`). |
| `app:open-modal` / `app:update-modal` / `app:close-modal` | Pop-ups by `modalId`: `title`, `size`, `content`, `initialDrafts`, `replaceExisting`, `reopenActionId` (used by the ‹ back button). |
| `app:navigate` | Go to another phone screen (`target`, for example `scrollr`). |
| `app:set-context` | Add a block to story or chat context: `slot` (since 1.13, default `"default"`), `header`, `body`, `enabled`, `priority`, `target` (since 1.13: `"story" \| "chat" \| "both"`, default `"story"`), `chatPlacement` (since 1.13: `"system" \| "reply_note"`, default `"system"`), `adultOnly` (since 1.13), and `alwaysInject` (since 1.19: inject into story context even when Story Context Injection is manual). Blocks store under `appId:slot`, so one app can keep a static system block and a dynamic tail block at the same time. Since 1.9, `sections: [{ characterId, body }]` (up to 200) and `sharedBody` scope story text to characters in the scene (the persona, characters whose lorebook keys or first name appear in the last 3000 characters of the story, or characters at the persona's place when Hook D is on). Since 1.13, `threadSections: [{ threadId, body }]` (up to 200) scopes chat text to specific threads. With `sections` or `threadSections`, `sharedBody` carries shared text and `body` acts as the fallback for older hosts. For `adultOnly` blocks, the host skips chat blocks when any thread member fails `isAdult`, and skips story blocks when any non-adult character appears in the last 3000 characters of the story, in the last 3000 characters of the phone history that goes into the same context, or at the persona's location. |
| `app:set-chat-button` (since 1.13) | Put an optional button in the Messenger status bar beside Director and CoT: `appId`, `enabled`, `iconId?`, `emoji?`, `label?`, `active?`, `openMode?` (`"modal"` default or `"app"`), and `adultOnly?`. Tapping sends `app:command` (`command: "chat_status_bar"`, `params: { contactId, threadId, isGroup, memberIds }`) for `"modal"`, or `app:open` (`reason: "deep_link"`, `params: { contactId, threadId, isGroup, memberIds }`) for `"app"`. The host hides `adultOnly` buttons when adult content is off or any thread member fails `isAdult`. |
| `app:set-character-visual-tags` (since 1.13) | Push live-scene image tags per character: `appId`, `adultOnly?`, and `tagsByCharacterId: { [characterId]: { tags, updatedAt } }` (up to 200 characters). The host adds these tags alongside character conditions only on live-scene surfaces (`messenger`, `camera`, and `streamr`, never pinned or historic shots, static portraits, or profile shots). For `adultOnly` tags, the host requires adult content on, an adult persona, and every in-frame character to pass `isAdult` before it adds tags. |
| `app:set-player-activity` (since 1.15) | Sync an app's own player-directed activity settings back to NAIPhone: `{ appId, enabled?, rate?, contactFilter?, reason?: "user_action" \| "sync" }`. NAIPhone ignores `reason: "sync"` when the host already stores saved values for that app. |
| `app:unregister` | Remove the app. Only the script that registered the app can send this. The host also removes the app's context slots, chat button, visual tags, outfit provider, outfits, location provider, and active stream. |
| `rpc:request` | Call a host method (below). Answered by `rpc:response` with the same `requestId`, `ok`, and `result` or `error`. Since 9.1.11, when the host cannot send a result (for example because it is too large), a short answer with `ok: false` and an `error` comes instead. |
| `rpc:progress` (from the host, since 1.10) | Sent for `budgetGenerate`, with the same `requestId` and a `stage`. `"queued"` comes first: the call waits in NAIPhone's line, behind the phone's own generations, other apps' calls and NovelAI's input allowance. `"started"` comes when the call leaves the line. Start your timeout at `"started"`, and allow a long wait (Dressr uses 15 minutes) after `"queued"`. A timeout that also counts the time in line gives up while NAIPhone still runs the call later, so that generation goes to waste. An older host sends no `rpc:progress`, so keep your normal timeout until one comes. |

## UI nodes

Screens and pop-ups are trees of plain objects: `{ kind, id?, style?, content? }` where `kind` is `column`, `row`, `box`, `collapsibleSection`, `text`, `image`, `button`, `textInput`, `multilineTextInput`, `numberInput`, `sliderInput` or `checkboxInput`. Buttons carry an `actionId`; inputs carry a `fieldKey` and optional `changeActionId` / `submitActionId`. Each `app:render` puts a text input back to its `initialValue`, so text that the player typed and did not save is lost. Set `keepTyped: true` on a `textInput` or `multilineTextInput` (since 1.12) to keep it: the typed text stays until you send a different `initialValue`, or `resetDrafts: true`. A host older than 1.12 ignores `keepTyped`. Typed values travel back with every event as `drafts`, keyed by `fieldKey`.

## Cross-App Hooks (`extHooksVersion: "1.9"`)

NAIPhone exposes four additive cross-app hooks so external apps can share clothing state, world time, gallery images, and character locations with core apps and with each other. All hooks are optional; when no provider is registered, core apps behave identically to stock NAIPhone.

### Discovery & Provider Registration

- **Core → Broadcast:** `naiphone:core:ready` `{ coreScriptId, hostVersion, extHooksVersion: "1.9", capabilities: ["outfit_provider", "clock_bus", "gallery_bus", "location_provider", "bus_switch"] }`
- **Provider → Core:** `naiphone:provider:register` `{ scriptId?, providerId, capability: "outfit_provider" | "location_provider", priority?, apiVersion?, handlesItems?, perCharacter? }` (default `priority: 60`). A location provider that sends places for single characters can set `perCharacter: true` (since 9.1.6), so Core treats its `"*"` as the player's place from the start. An outfit provider that takes `removeItem` / `addItem` / `discardItem` commands (a closet app such as Dressr) sets `handlesItems: true`.
- **Core → Provider:** `naiphone:provider:ack` `{ ok: true, coreScriptId, extHooksVersion, providerId, capability, priority }`

---

### Hook A: Effective Outfit Providers (`outfit_provider`)

Lets external wardrobe/outfit apps override or patch what a character is wearing across Messenger, Camera, Scrollr, Lustron, Bloomr, and other external apps.

- **Layered registry:** Snapshots are stored per `(characterId, providerId)` in memory and `api.v1.tempStorage` (`naiphone_outfit_snapshots`). Resolution sorts eligible layers by `priority` descending, then `updatedAt` descending.
- **Modes & composition:** `"override"` replaces base clothing; `"patch"` merges onto lower layers and base clothing by slot (`top`, `bottom`, `full_body`, `footwear`, `accessory`) so a top-only or bottom-only patch preserves complementary garments. `"default"` with empty tags/prose clears that provider's layer.
- **Tiers & gating:** `"everyday" | "dressy" | "cosplay" | "intimate"`. Intimate outfits require `allowIntimate: true`, adult content enabled, and a character age of 18+.
- **Slot coverage validator:** Core validates top/bottom/full-body coverage (respecting intentionally undressed states) and can optionally fill missing slots via LLM (`ensureFullCoverage: true` or `ensureOutfitSlotCoverage`).
- **Clothing removal commands:** Other apps or scripts can ask an outfit provider (such as Dressr) to unequip one or more pieces via `naiphone:outfit:removeItem` (aliases: `naiphone:outfit:unequip`, `dressr:outfit:removeItem`, `dressr:outfit:unequip`). Pieces can be targeted by `slot`/`slots` (exact slot names or garment keywords like `"jacket"`, `"shirt"`, `"bra"`, `"shoes"`), `itemId`/`itemIds`, `itemName`/`piece`/`query`/`tag` text match, or `removeAll: true` / `slot: "all"` (preserves `room_prop` unless `includeProps: true`). With Dressr 1.4.0, `slot: "accessory"` takes off every worn accessory, and an `itemId` or a name takes off only that one. The provider updates its wardrobe, pushes the updated `naiphone:outfit:pushSnapshot` (with `reason: "hook_command"`, or `"user_action"` when `clearExternalOverride: true`), and replies with `naiphone:outfit:removeItemAck` when `requestId` or `expectAck: true` is supplied.
- **Removal through Core:** Send the command with `targetScriptId` set to Core's script ID (or call the `removeOutfitItem` / `unequipOutfitItem` RPC with the same fields) and Core forwards it to the provider named by `targetProviderId`, or else to the highest-priority registered `outfit_provider` that set `handlesItems: true` (a provider that only pushes layers, such as Mapr's uniforms, never gets untargeted commands). Core relays the provider's `removeItemAck` back to you (the RPC reply carries it). If no provider answers within ~450 ms, or the provider reports `ok: false`, Core removes the pieces from its own `narrative_sync` layer instead and acks with `fallback: true`. A plain broadcast goes straight to the providers and Core does not relay it, so a piece is never removed twice.
- **Closets (`naiphone:outfit:pushWardrobe`):** A provider can tell Core what each character owns and where it is: `{ providerId, characterId, here, places: [{ place, label, reachable, items: [{ name, slot, tier, worn }] }], updatedAt }`. `reachable: false` means the character cannot get to that place's clothes right now (they are away), and `here` names where they are. Core keeps the highest-priority provider's closet per character in `api.v1.tempStorage` (`naiphone_wardrobes`), puts a line in Messenger reply prompts listing the clothes they are not wearing, by place and whether they can reach them (intimate pieces only for adult-eligible characters), and returns it from the `getWardrobe` RPC. A push with no items clears it. Dressr sends one place, `home`, which is out of reach while its location check says the character is away, and re-sends it when the location changes.
- **Adding and losing pieces:** `naiphone:outfit:addItem` tells a provider about a piece the story adds: `{ characterId, action, item: { name, v5Tags?, slot?, tier?, suppressTags?, description? }, replaceOutfit?, reason?, requestId?, expectAck? }`, where `action` is `"wear"` (wear it for now; not kept, and dropped when it comes off), `"wear_keep"` (wear it and keep it) or `"keep"` (keep it without putting it on). `replaceOutfit: true` takes everything else off first (`room_prop` stays). `naiphone:outfit:discardItem` takes a piece away for good (destroyed, lost, given away): `{ characterId, itemId? | itemName? | slot?, why?, reason?, requestId?, expectAck? }`. Worn pieces match first, then the rest of the closet. Providers reply with `naiphone:outfit:addItemAck` / `naiphone:outfit:discardItemAck`: `{ requestId, ok, characterId, items: [{ itemId, name, slot, ... }], snapshot?, error? }`. Sent to Core's script ID (or through the `addOutfitItem` / `discardOutfitItem` RPC), Core relays them like removals, with the same ~450 ms timeout. If no provider takes it, Core falls back: `wear` and `wear_keep` go on the `narrative_sync` layer, `keep` fails (no closet to keep it in), and `discardItem` removes the piece from the layer. A confirmed `discardItem` also takes the piece off Core's own layer.
- **Locked pieces (Dressr 1.5.0):** a locked piece (a bracelet, an ankle monitor, a uniform) stays on through every outfit change: saved outfits, uniforms, story changes and resets. Any slot can hold one. `naiphone:outfit:lockItem` (alias `dressr:outfit:lockItem`) locks or unlocks: `{ characterId, itemId? | itemName? (or piece | query | tag) | slot?, locked? (default true), lockReason?, sourceApp?, targetProviderId?, requestId?, expectAck? }`. Send it to the provider (a broadcast, or Dressr's script ID). Core does not relay it. Locking a piece that is not worn puts it on first. A `slot` with no item names every worn piece in that slot, and `slot: "all"` with `locked: false` unlocks everything on the character. Since Dressr 1.6.0 a lock has a keyholder. Send `byCharacterId` or `byCharacterName` for the character who locks or unlocks, and that character holds the key. `keyholderId` or `keyholderName` names another keyholder. The keyholder can be any character: a contact, the persona, or a character Dressr does not list (send `keyholderName` with its id, so Dressr can show the name). Only the keyholder can unlock the piece or lock it again, so the wearer cannot, unless the wearer locked it. `force: true` skips the keyholder check. A lock with no keyholder (from 1.5.0, or a lock that named no character) opens for any script. The reply is `naiphone:outfit:lockItemAck` `{ requestId, ok, characterId, locked, items: [{ itemId, name, slot, locked, keyholder?, blockedBy?, error? }], snapshot?, error? }`, where `blockedBy` is the locked piece that kept it from going on and `error` is "Only <name> has the key" for a lock that stayed. A locked piece changes other commands: `removeItem` leaves it on and lists it in `keptLocked` (with `ok: true` when only locked pieces matched), `discardItem` answers `ok: false`, and `addItem` reports `worn: false` with `blockedBy` when a locked piece is in the way. With the keyholder in `byCharacterId` or `byCharacterName`, or with `force: true`, `removeItem` and `discardItem` unlock the piece and go ahead. Core passes these fields to the provider, and since 9.1.10 it passes `keptLocked` back in the `removeOutfitItem` reply. Core also leaves a kept piece's tags alone on its own layer. `addItem` with `lock: true` locks the piece once it is on, with the same keyholder fields. The player can lock a worn piece on any character in Dressr's Closet, and the current persona holds the key. The player can unlock a piece when the current persona holds its key. Any other lock needs Dressr's **Allow Force Unlock** setting (off by default). The story text names the keyholder, such as "(locked on, Nora has the key)".
- **Whole outfits (uniforms):** `naiphone:outfit:wearOutfit` asks a closet app to dress a character in a named outfit: `{ characterId, outfitName, sourceKey?, category?, mode: "override" | "patch", description?, pieces: [{ name, slot?, v5Tags, proseSummary?, suppressTags?, tier? }], revision?, reason? }`. Give each garment its own piece with a Dressr slot name (`top`, `bottom`, `full_body`, `overwear`, `socks`, `footwear`, `accessory`, ...), so a shirt goes to `top` and pants to `bottom`. A piece with no slot goes by its words, else `full_body` (`override`) or `overwear` (`patch`). The provider finds its saved outfit by `sourceKey`, else by name, and makes it from `pieces` (as closet items) when it has none. When the caller sends a `revision` that differs from the one stored on an outfit it made, the provider rebuilds that outfit from the new pieces. Then it swaps the character into it: `override` replaces what they wear (`room_prop` stays), `patch` only changes the outfit's slots, so underwear, socks and anything else the outfit does not list stay on. With Dressr 1.4.0, a `patch` accessory (a name tag) goes on next to the worn accessories, and the release takes off only that one. A saved outfit keeps its own mode, which the player can change in Dressr. It remembers what they wore before. `naiphone:outfit:releaseOutfit` `{ characterId, outfitName?, sourceKey? }` ends it and puts back what they wore before, if they are still in the outfit. Acks are `naiphone:outfit:wearOutfitAck` `{ requestId, ok, characterId, items, outfitId, outfitName, created, snapshot?, error? }` and `naiphone:outfit:releaseOutfitAck` `{ requestId, ok, characterId, restored }`. Core relays them like `addItem` (to the highest-priority `handlesItems` provider, ~2.5 s timeout) but has no fallback: with no closet app the reply is `ok: false, fallback: true`, and the caller keeps its own layer. Mapr sends each location uniform this way (`sourceKey` `mapr:<locationId>:<role>`, category `uniform`, one piece per slot it defines) when **Send uniforms to the wardrobe app** is on, and pushes its own priority-75 layer only when no closet app takes it. Dressr does not auto-match a location outfit while a character is in a uniform.
- **Story layer (`narrative_sync`):** Core keeps its own layer. By default it sits at priority 40, below Dressr's default 60: the wardrobe app has the final say, Core sends story removals to it as `removeItem`, sends pieces the story puts on as `addItem` with `action: "wear"` (an outfit change with `replaceOutfit` on the first piece), new pieces they keep as `addItem` `keep` / `wear_keep`, and pieces gone for good as `discardItem`, and does not store story outfits for characters the wardrobe (a `handlesItems` provider) has an outfit for. With **Story changes can override the wardrobe app** on, it sits at 75, above Dressr. It is filled from clothing changes in the main story and in roleplay chats, and it can be turned off under **Settings › Apps › Clothing providers (Hook A)**. A provider push or clear with `reason: "user_action"` (or `clearExternalOverride: true`) drops that character's story layer, so manual changes win. After a provider removes everything and its snapshot is empty, Core sets the story layer to undressed (`nude`, tier `intimate`) so prompts do not go back to the lorebook clothing. Layers that come from texting-only chats carry a `dayKey` and are ignored after 4 am of the next day on the phone's clock (tracked date, else the clock's own day count, real time only when the clock is off). When a `naiphone:location:pushSnapshot` moves a character from one known place to a different one (by `locationId`, else `locationName` + `areaName`), Core clears that character's `narrative_sync` layer; a `"*"` snapshot clears everyone's. Re-pushing the same place or clearing a location does not. `getOutfitStack` layers also carry `dayKey` and a short `note` (what caused the change) for the `narrative_sync` layer. The `narrative_sync` layer has no script: Core never queries it or sends it commands.
- **Zone coverage (Dressr 1.2.0):** Dressr reads its worn pieces into 17 body zones (`head_face`, `eyes`, `mouth`, `neck`, `shoulders`, `chest`, `nipples`, `back`, `midriff`, `arms`, `wrists_hands`, `hips_pelvis`, `groin`, `butt`, `thighs`, `lower_legs`, `feet`), with no LLM call. Each zone has a `visibility`: `unknown` (-1), `covered` (0), `partial` (1), `sheer` (2), `intimate_only` (3) or `exposed` (4). The number is the rank, so a higher rank shows more. Each zone also has `topSlot`, `topItemId`, `topItemName` (the outermost piece that sets it; none for bare or unknown zones and for locked underwear) and `fabricFlags` (`sheer`, `wet`, `open`, `lifted`, `tight`, `torn`, `modest`, `collared`, `user_override`). A snapshot (`CharacterCoverageSnapshot`) is `{ characterId, updatedAt, known, confidence ("full" | "partial_story_only" | "overridden" | "none"), intimateAllowed, zones, garmentTraits, underlayers: { top, bottom, topVisible, bottomVisible }, exposureScore (0-100), flags: { isNude, isTopless, isBottomless, isBarefoot, isBraless, isCommando, isBlindfolded, isGagged, hasSheerOuter, hasOpenOuter, externalOverrideActive }, slots, exposingItems }`. `underlayers.top` and `.bottom` are `worn`, `missing`, `exempt` (no underwear expected, such as a swimsuit), `locked` (intimate items are off for that character) or `unknown`. `topVisible` and `bottomVisible` say whether the underwear (or its absence) shows. `garmentTraits` lists cut, material and other trait words such as `high_leg`, `easy_lift`, `lace`, `leather`, `hooded`. With intimate items off for the character, the zones never show bare `groin` or `butt` (and `nipples` where a bra applies), and the five adult-only traits, `isBraless` and `isCommando` are left out. While another provider's `override` outfit is on, `confidence` is `"overridden"`, every zone is `unknown` and `flags.externalOverrideActive` is true. The player can fix how Dressr reads a piece in its item editor (**Coverage & Exposure**), and those fixes win over the word checks.
- **Coverage diffs:** After each snapshot push (after the hook ack), Dressr compares the new coverage with the last one it sent and broadcasts `naiphone:outfit:coverageUpdated` to all scripts when something changed (also once per character after a reload, and to everyone when adult content is turned on or off). The `diff` is `{ hasDiff, isBaseline, reason, sourceApp?, newlyExposed, newlyCovered, traitsAdded, traitsRemoved, underlayerChanges, slotChanges, exposureDelta }`. `newlyExposed` and `newlyCovered` entries are `{ zone, from, to, causedBySlot, causedByItemName? }`. Since Dressr 1.4.0 a character can wear several accessories (up to 6 before Dressr 1.16.0, no limit since). The snapshot's `slots` then holds the second and later ones under `accessory_2`, `accessory_3` and so on, and `slotChanges` lists accessories by item, each with `slot: "accessory"` and `change` `equipped` or `removed` (so the others moving down a key is no change). `topSlot`, `causedBySlot` and `exposingItems` always say `accessory`. `isBaseline` is true on the first look after a reload and on any move to or from unknown (an override starts or ends, the closet empties), and a baseline diff has no zone, trait or underwear alerts. `reason` is the push reason (`user_action`, `hook_command`, `location_match`, `sync`, `adult_toggle`, `clear`), and `sourceApp` is the app whose command caused it, when known. Ask for the current coverage with `naiphone:outfit:queryCoverage`. Dressr advertises this with `supportsCoverageDiff: true` in its `naiphone:provider:register`, and its Hook A push carries a compact `coverageSummary` `{ confidence, exposureScore, flags, garmentTraits, zoneMap }`.
- **Accessory slots (Dressr 1.17.0):** each accessory keeps `slot: "accessory"`, and can also have an `accessorySlot` that says where it is worn: `head`, `hair`, `eyes`, `face`, `ears`, `neck`, `shoulders`, `chest`, `back`, `arms`, `wrist`, `hands`, `finger`, `waist`, `thigh`, `ankle`, `bag`, or any short text that the player or an app typed, such as `left wrist`. Dressr compares the whole text, so `wrist` does not match `left wrist`. An accessory takes the place of a worn one with the same `accessorySlot`. A locked one stays on, and the new one does not go on. `none` means no accessory slot, and these accessories go on next to all others. Ask for the state with `naiphone:outfit:queryAccessories` (alias `dressr:outfit:queryAccessories`), sent to Dressr: `{ requestId, characterId | "*", accessorySlot? | accessorySlots?, includeOwned?, allowIntimate? }`. The answer is `naiphone:outfit:accessoriesResult` `{ requestId, characterId, known, externalOverride?, slots }`, where `slots` is `{ neck: { worn, locked, items: [{ itemId, name, accessorySlot, worn, locked, keyholder?, lockReason?, temporary?, tier, v5Tags, proseSummary }] } }`. Each slot that you ask for has an entry, also when nothing is worn there. With no slot in the request, `slots` holds every slot in use. `includeOwned: true` adds the accessories in the closet that are not worn. `characterId: "*"` gives `byChar`, one such answer for each character. `known: false` means that Dressr has no closet for the character. `externalOverride: true` means that another app's outfit covers Dressr's outfit now. In `addItem` (`item.accessorySlot`) and `wearOutfit` (`pieces[].accessorySlot`), the field sets the accessory slot. Without it, Dressr chooses one by the name. The `addItem` answer lists the pieces that came off in `replaced`. A piece that the closet already has keeps its accessory slot, unless that is None. In `removeItem`, `discardItem` and `lockItem`, `accessorySlot` or `accessorySlots` names the worn accessories there. Send it with no `slot`. The items in the answers, the `slots` of the coverage snapshot and the accessory entries of `slotChanges` also carry `accessorySlot`. Dressr advertises this with `supportsAccessorySlots: true` in its `naiphone:provider:register`.
- **Per-app opt-out:** Users can disable Hook A per app under **Settings › Apps › Clothing providers (Hook A)**.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:outfit:pushSnapshot` | Provider → Core | `{ providerId, characterId, mode, v5Tags, suppressTags?, proseSummary?, slotDetails?, tier?, activeItemIds?, stickyAcrossApps?, updatedAt?, priority?, reason? }` |
| `naiphone:outfit:pushBatch` *(since 1.9)* | Provider → Core | `{ snapshots: [...] }` — array of `pushSnapshot` payloads processed in one pass with one debounced persistence write; unchanged snapshots are skipped |
| `naiphone:outfit:clear` | Provider → Core | `{ characterId \| "__all__", providerId?, reason? }` |
| `naiphone:outfit:query` | Core → Provider | `{ requestId, characterId, appId, allowIntimate, baseSheetOutfit }` (300ms timeout) |
| `naiphone:outfit:result` | Provider → Core | `{ requestId, snapshot }` |
| `naiphone:outfit:invalidated` | Core → Broadcast | `{ characterId, source, providerId, changedProviderId, reason, effectiveProviderId, effectiveMode, effectiveProse, effectiveV5Tags, appliedProviders, updatedAt }` |
| `naiphone:outfit:removeItem` *(aliases: `naiphone:outfit:unequip`, `dressr:outfit:removeItem`, `dressr:outfit:unequip`)* | App / Core → Provider | `{ characterId (or contactId \| characterName), targetProviderId?, requestId?, expectAck?, slot? ("all" \| slot \| keyword), slots?, itemId?, itemIds?, itemName? (or piece \| query \| tag), removeAll?, includeProps?, reason?, clearExternalOverride? }` |
| `naiphone:outfit:removeItemAck` | Provider → Caller (relayed by Core) | `{ requestId, ok, characterId, removed: [{ slot, itemId, name }], keptLocked?, snapshot?, error?, fallback?, providerId? }` |
| `naiphone:outfit:addItem`, `naiphone:outfit:discardItem` | Caller → Provider (or Core, which relays) | see **Adding and losing pieces** |
| `naiphone:outfit:addItemAck`, `naiphone:outfit:discardItemAck` | Provider → Caller (relayed by Core) | `{ requestId, ok, characterId, items, snapshot?, error?, fallback?, providerId? }` |
| `naiphone:outfit:lockItem` *(alias: `dressr:outfit:lockItem`)* | App → Provider | see **Locked pieces** (Dressr 1.5.0) |
| `naiphone:outfit:lockItemAck` | Provider → Caller | `{ requestId, ok, characterId, locked, items, snapshot?, error? }` |
| `naiphone:outfit:wearOutfit`, `naiphone:outfit:releaseOutfit` | Caller → Provider (or Core, which relays) | see **Whole outfits (uniforms)** |
| `naiphone:outfit:wearOutfitAck`, `naiphone:outfit:releaseOutfitAck` | Provider → Caller (relayed by Core) | see **Whole outfits (uniforms)** |
| `naiphone:outfit:pushWardrobe` | Provider → Core | `{ providerId, characterId, here, places, updatedAt }` |
| `naiphone:outfit:coverageUpdated` | Provider → Broadcast | `{ providerId, characterId, reason, snapshot, diff, updatedAt }` (Dressr 1.2.0) |
| `naiphone:outfit:queryCoverage` | App → Provider | `{ requestId, characterId \| "*", allowIntimate? }`. `allowIntimate: false` asks for the locked-underwear view. |
| `naiphone:outfit:coverageResult` | Provider → Caller | `{ requestId, characterId, snapshot }`, or `{ requestId, characterId: "*", snapshotsByChar }` with each character Dressr dresses |
| `naiphone:outfit:queryAccessories` *(alias: `dressr:outfit:queryAccessories`)* | App → Provider | see **Accessory slots** (Dressr 1.17.0) |
| `naiphone:outfit:accessoriesResult` | Provider → Caller | `{ requestId, characterId, known, externalOverride?, slots }`, or `{ requestId, characterId: "*", byChar }` |

---

### Hook B: World Clock Tick Bus (`clock_bus`)

Broadcasts a canonical clock and weather snapshot whenever NAIPhone's virtual clock advances or is set manually, backed by a persisted monotonic `tickSeq` (`naiphone_clock_tick_seq`).

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:clock:getState` | App → Core | `{ requestId? }` — Core replies directly with a `naiphone:clock:tick` (`reason: "sync"`). |
| `naiphone:clock:tick` | Core → Broadcast | `{ tickSeq, prevTimestamp, currTimestamp, deltaMinutes, reason ("manual_advance" \| "auto_activity" \| "weather_rollover" \| "sync"), timeOfDay, weather: { condition, temperature, isOutdoorHazardous }, clock: { enabled, hour, minute, formatted, enableDate, month, day, held }, timeHold: { appId, label, movableIds, startedAt } \| null, requestId? }` |

`currTimestamp` counts minutes and moves forward one day (1440) each phone day, also when date tracking is off (since 9.1.5). Use `Math.floor(currTimestamp / 1440)` as a day number. It can go back when the player sets the clock or the date back, or undoes the story (since 9.1.6, as a `sync` tick), so treat a time far in the future as expired. Since 9.1.11 it also moves forward over New Year (a year counts 365 days), and a switch of the date tracking is a `sync` tick.

### Time hold (since API 1.19)

An app can stop time on the phone with the `holdTime` RPC, and let it move again with `releaseTime`. ZWRD does this. Core advertises it as the capability `"time_hold"`. While time is held:

- The clock does not move, and Core sends no forward `naiphone:clock:tick`. `advanceClock` answers with the time that did not change. The player can still set the clock by hand in Clock Settings.
- Core rolls no background activity, so no `app:background-tick` and no `app:player-activity-tick` comes.
- A character who is not in `movableIds` writes no reply, does not answer a call, and does not answer a Scrollr comment. A message from the player to them stays in the chat with no reply. In a group chat, only members in `movableIds` speak. The player's persona can always act. When `narrateInPerson` is `true` (default), an in-person chat whose target speakers are all frozen runs a third-person narrator blurb describing the action and the frozen characters' total stillness instead of staying silent.
- Redo and Swipe still work.

Only one app can hold time, and only that app can release it. The player can also end a hold in Clock Settings. The hold is only in memory, so save your own state, and call `holdTime` again after `app:registered`. `app:unregister` ends the hold. Core does not tell the AI that time is stopped. Do that with `app:set-context`.

An app with its own timers in real time can subscribe to `naiphone:time:holdChanged` and wait too.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:time:holdChanged` | Core → Broadcast | `{ held, appId, hold: { appId, label, movableIds, startedAt } \| null, reason ("app" \| "player" \| "app_left"), updatedAt }` |
| `naiphone:time:messageHeld` | Core → Broadcast | `{ contactId, threadId, displayName, isGroup, personaId, presentIds, kind ("text" \| "do" \| "narrate"), partial, emitsPassage, updatedAt }` when the player writes to somebody frozen |
| `naiphone:time:thawCollect` | Core → App | `{ requestId, prevHold, updatedAt }` sent on thaw to scripts registered with `handlesTimeThaw: true` |
| `naiphone:time:thawReport` | App → Core | `{ requestId, appId, entries: [{ characterId, summary, severity?, climaxCount? }] }` answering `naiphone:time:thawCollect` |
| `naiphone:time:thawSummary` | Core → Broadcast | `{ byCharacterId, updatedAt }` merged summary of deferred changes reported on thaw |
| `naiphone:time:thawReaction` | Core → Broadcast | `{ targetType: "stream", streamId, characterId, summary, visibleToPlayer, updatedAt }` asking a live stream to react once to all thaw changes |
| `naiphone:time:thawReacted` | Core → Broadcast | `{ contactIds, updatedAt }` after Core triggers the single unified thaw reaction |

---

### Hook C: External Gallery Bus & Scoped Purge (`gallery_bus`)

Lets external apps register generated images into NAIPhone's Gallery index (`naiphone_ext_gallery_v1` in `storyStorage`) and stay in sync when images are deleted or purged.

- `visibility: "gallery"` surfaces the image in the phone's Gallery app; `visibility: "hidden_thumbnail"` tracks it for purge sync without showing it in Gallery.
- Whenever images are deleted or purged (from Gallery, orphan pruning, or `deleteImageRequests` / `unregisterGalleryEntries`), Core broadcasts `naiphone:gallery:purged` so external apps can clear stale image pointers.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:gallery:register` | App → Core | `{ requestId, imageId, sourceApp, characterId?, createdAt?, category?, caption?, promptMeta?, linkedEntityId?, visibility?: "gallery" \| "hidden_thumbnail" }` |
| `naiphone:gallery:registerAck` | Core → App | `{ requestId, ok, galleryEntryId, error }` |
| `naiphone:gallery:unregister` | App → Core | `{ requestId, imageIds, sourceApp?, deleteFromBridge?, includeSources?, excludeSources? }` |
| `naiphone:gallery:unregisterAck` | Core → App | `{ requestId, ok, removedCount, purgedIds, error? }` |
| `naiphone:gallery:purged` | Core → Broadcast | `{ purgedImageIds, scope ("single" \| "scoped_purge" \| "full_purge"), sourceApp }` |

---

### Hook D: Effective Location Providers (`location_provider`)

Lets external map/location apps override or patch where a character (or the global `"*"` scene fallback) currently is across Messenger (chats & snapshots), Camera (when no Camera Set is active), Scrollr, Lustron, and `getRoleplayContextBundle`.

- Cached in memory and `api.v1.tempStorage` (`naiphone_location_snapshots`).
- A character with no snapshot of its own gets the `"*"` snapshot, unless the provider of `"*"` also pushes snapshots for single characters. Then `"*"` counts as the player's place, and a character the provider left out gets no place (`source: "base"`).
- A push with no place fields (`locationName`, `areaName`, `v5Tags`, `proseSummary`, `lightingTags`, `indoorOutdoor`) clears that character's snapshot. A provider with a lower `priority` cannot replace another provider's snapshot. A clear with `providerId` removes only that provider's snapshots. Core uses snapshots only while their provider is registered, and `app:unregister` clears them.
- Modes: `"default" | "override" | "patch"`. In `"override"` mode, conflicting location/lighting tags are stripped from base image captions before applying the provider's tags.
- Per-app opt-out: Users can disable Hook D per app under **Settings › Apps › Location providers (Hook D)**.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:location:pushSnapshot` | Provider → Core | `{ providerId, characterId \| "*", mode, locationId?, locationName?, areaName?, roomName?, districtName?, v5Tags?, suppressTags?, proseSummary?, lightingTags?, indoorOutdoor?: "indoors" \| "outdoors" \| "", suggestedOutfitCategory?, isHome?, placeCategory?, isPublic?, stickyAcrossApps?, updatedAt? }` (`isHome`: true when this place is the character's home, false when it is not; leave it out when unknown. `placeCategory` (since 1.7): the kind of place, such as `"home"`, `"dining"`, `"outdoors"`, `"nightlife"` or `"private"`. `isPublic` (since 1.7): true when strangers can be there, false for a home, a private place or a private room. `getEffectiveLocation` passes both on, also from a `"*"` snapshot. `roomName` and `districtName` (since 1.13): the room inside the place and the district around it. Send `roomName: ""` when you know of no room. `areaName` stays the text for display. Two characters are together when `locationId` is the same and `roomName` is the same or empty for one of them. When one snapshot has no `roomName` field, Core compares `areaName` in its place) |
| `naiphone:location:clear` | Provider → Core | `{ characterId \| "__all__", providerId? }` |
| `naiphone:location:pushBatch` *(since 1.9)* | Provider → Core | `{ snapshots: [...], clears?: [{ characterId, providerId? }] }` — array of `pushSnapshot` payloads and optional clears processed in one pass with one debounced persistence write; unchanged snapshots are skipped |
| `naiphone:location:query` | Core → Provider | `{ requestId, characterId, appId, baseLocation }` (300ms timeout) |
| `naiphone:location:result` | Provider → Core | `{ requestId, snapshot }` |
| `naiphone:location:invalidated` | Core → Broadcast | `{ characterId, source ("provider" \| "base"), providerId, locationId, locationName, suggestedOutfitCategory, isHome?, updatedAt }` |

### Live stream bus (since 9.1.7, hooks 1.6)

A stream app (Streamr) tells Core about its one active stream. When the streamer is at the player's place (the same test as the Location Chat: both have a place from the location provider, and `areLocationsCoLocated` is true), Core and the app share what happens:

- The Location Chat prompt (and a chat in person with the streamer or a guest) gets an `[ ACTIVE LIVESTREAM IN THIS ROOM ]` block.
- The app writes its beats into the Location Chat with `syncStreamToLocationChat`.
- Core sends the Location Chat's new lines to the app as `naiphone:stream:inRoomEvent`.
- Each mirrored line carries `syncMeta: { origin, streamId, beatId }` in the thread. Core never sends such a line back to the app.

Since 9.1.9, none of this happens while the player has Hook D turned off for the stream app: the stream never counts as at the player's place, `naiphone:stream:presence` and `getStreamPresence` say `present: false`, and `syncStreamToLocationChat` answers `not_colocated`. Core sends a fresh presence message when a location provider registers and when that switch changes.

The state is cached in memory and `api.v1.tempStorage` (`naiphone_active_stream_state`). `app:unregister` clears it.

**A stream that the player hosts** (since 9.1.7, hooks 1.7): the app sends `isPlayerHost: true` with `streamerId` set to the persona. Such a stream is wherever the persona is: it counts as present whenever the persona has a place from the location provider (not a travel place), and only while that persona plays. Its context block lists who is on and off camera, the mic state (`micMuted`), a paused camera (`camPaused`) and the VTuber secret (`kayfabe`). It never offers the `⟪STREAM_END⟫` marker. The Location Chat pill reads "🔴 YOU ARE LIVE". `getStreamPresence` for the persona's own id answers before the stream starts too, so the app can offer the room as guests.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:stream:pushState` | App → Core | `{ appId, scriptId, streamId, streamerId, streamerName, vtuberName, vtuberMode ("" \| "full" \| "hybrid"), kayfabe, guestIds, guestNames, category, categoryLabel, isOneOnOne, title, viewers, spiciness, cameraRig, phoneCarryMode, backgroundTags, currentOutfit, goal?, poll?, playerInFrame ("off_camera" \| "on_camera"), unseenBackgroundStart, endedByStreamer, playerEndsStream, syncLocationChat, recentChat (up to 6), recentTips? (the last 8 Superchats as `{ id, authorName, amount, text }`, since Streamr 1.45.1), latestAction, latestSpeech, isPlayerHost?, micMuted?, camPaused?, onCameraNames?, offCameraNames?, remoteGuestNames?, encounter?, mood? }` on each start, beat, edit and end (the last six since 1.7, for a hosted stream. `encounter` (since 1.7): `{ name, vibe, onCamera }` of a stranger with a public IRL stream, or null. The Location Chat block names the stranger. `mood` (since 1.7): `{ arousal?, composure, flags }` of the streamer, 0 to 100, with `arousal` left out on a stream that is not adult, or null. The Location Chat block describes what the room can see, such as "flushed" or "flustered") |
| `naiphone:stream:clear` | App → Core | `{ appId }` when no stream is live |
| `naiphone:stream:presence` | Core → App | `{ appId, streamId, streamerId, present, personaId, personaName, placeName, areaName, locationId?, placeTags?, roomMembers?: [{ id, name }] }` when the player arrives or leaves. For a hosted stream (since 1.7), also when the player moves, when people come or go (`locationId`, `placeTags` and `roomMembers` are set), and when the persona changes (`personaId` differs from `streamerId`: the app should end the stream) |
| `naiphone:stream:inRoomEvent` | Core → App | `{ appId, streamId, events: [{ eventId, threadId, senderId, senderName, isPlayer, isStreamer, kind ("speech" \| "blurb"), text, displayTime, timestamp, presentIds }] }` after a Location Chat line, only while the streamer is at the player's place |
| `naiphone:stream:inRoomRevert` | Core → App | `{ appId, streamId, msgIds }` after a delete, rewind or retry in the Location Chat |
| `naiphone:stream:inRoomEdit` | Core → App | `{ appId, streamId, msgId, text }` after an edit in the Location Chat |
| `naiphone:stream:signOff` | Core → App | `{ appId, streamId, text }` when the streamer's Location Chat reply ends the stream (the `⟪STREAM_END⟫` marker, offered only when `playerEndsStream` is false) |

### Story passages

`naiphone:narrative:passage` (Core → Broadcast, since 9.1.5): `{ source ("story" \| "rp" \| "texting"), text, priorText, characterIds, personaId, timeHeld, movableIds?, updatedAt, msgIds?, contactId?, threadId?, isGroup?, memberIds?, inPerson?, channel?, callId?, nearbyIds?, messages? }`. `nearbyIds` (since 1.13, for a chat in person and for `"story"`) lists the contacts in the player's room who are not in `memberIds`, such as an offline one. Since 1.14 it is also there for a voice call, and lists the people in the room of the player and in the room of the contact, because they can overhear. When a room is not known, everybody at the place counts. An app with an age check must check them too. Core sends one after each story generation (the new text) and after each chat batch (the player's line and the reply, each line labelled `Name: text`). `characterIds` lists the chat's active speakers (empty for story text). Since API 1.13, chat batches also include `msgIds`, `contactId`, `threadId`, `isGroup`, `memberIds` (for `location-chat`, the live co-located members), `inPerson`, and `messages` (all omitted for `"story"`). `messages` is `[{ msgId, senderId, text }]`, the same batch split by message, without the name labels. `senderId` is empty for narration that the player caused. `priorText` is the lines just before, for context only. Image prompt blocks are removed. It is sent whatever the outfit sync settings are. Since API 1.14, chat batches have `channel` (`"text"`, `"call"` or `"in_person"`), and `callId` on a voice call. See [Voice calls](#voice-calls-since-api-114).

`naiphone:thread:messagesRemoved` (Core → Broadcast, since API 1.13): `{ contactId, threadId, personaId, msgIds, reason ("delete" \| "rewind" \| "redo" \| "swipe" \| "wipe"), updatedAt }`. Core sends this whenever chat messages are deleted, rewound, replaced by redo or swipe, or wiped. For redo and swipe, it comes after the new reply exists.

`naiphone:thread:replyRewrite` (Core → App, since API 1.13): `{ requestId, phase ("start" \| "end"), contactId, threadId, msgIds, reason ("redo" \| "swipe"), updatedAt }`. Core sends it only to apps that register with `handlesReplyRewrite: true`. On `"start"`, push your chat context as if `msgIds` were gone, then send `naiphone:thread:replyRewriteReady` with `{ requestId }`. Core waits for the answer, 1 second at most, and then builds the prompt. Do not change your saved state yet, because the old reply stays when the generation fails. On `"end"`, push the context of your real state again. When the new reply exists, `messagesRemoved` arrives as well.

`naiphone:contacts:changed` (Core → Broadcast, since API 1.13): `{ updatedAt }`. Core sends it after a save that adds, removes or renames a contact or group, or changes the members of a group. An app that keeps a copy of `getContacts` should read it again.

`naiphone:persona:changed` (Core → Broadcast, since API 1.19): `{ prevPersonaId, personaId, displayName, isProtagonist, updatedAt }`. Core sends it when the active persona changes.

### Voice calls (since API 1.14)

On a voice call, two people in different places speak with each other in their private chat. `inPerson` is `false` on a call, so an app that does not know calls behaves as it does for a text chat. The player reads the call as text, and NAIPhone plays no sound. So describe a voice or a noise in words, and never assume that the player hears something.

`naiphone:thread:channelChanged` (Core → Broadcast): `{ requestId, contactId, threadId, personaId, memberIds, nearbyIds, previousChannel, channel, callId?, callState? ("ringing" \| "live" \| "ended"), reason?, updatedAt }`. Core sends it when a call rings, becomes live or ends, and when a private chat changes between texting and in person. Undo, Rewind and Delete can cause it too. `reason` comes with the end of a call: `"hangup"`, `"declined"`, `"no_answer"`, `"cancelled"`, `"together"` (the two met), `"time"`, `"skip"`, `"scene_end"` or `"persona"`.

While a call rings, Core waits for each app that registers with `handlesChannelChange: true`. Push your chat context for the call, then send `naiphone:thread:channelChangedReady` with `{ requestId }`. Core waits 1 second at most, and then builds the prompt for the first words. In all other cases Core does not wait, but an answer does no harm. So answer each message.

A call can be live when the app starts. Ask with `getChatChannel` after `host:ready`.

### Scene switches (since 9.1.11, hooks 1.8)

`naiphone:scene:switched` (Core → Broadcast): `{ characterId, personaId, inPerson, updatedAt }`. Core sends it when a character takes their own one-to-one chat in person (`inPerson: true`: they come to the player's place) or goes back to texting (`false`: they leave). It is sent only while a location provider runs and Hook D is on for Messenger, and not for the player's own scene button. A location app should move the character and push the new snapshot. The scene card in Core then follows that snapshot. Mapr does this since 1.0.57.

### Player-directed activity (since API 1.15)

Use `playerActivity` only for proactive outreach aimed at the player (for example, texting an event invite, asking for toy play, or starting a check-in text). Keep ambient state updates and character movements on `hasBackgroundActivity` / `app:background-tick` so turning off an app, lowering its rate, or unchecking characters in **Settings › Sounds and alerts › Background Activity** does not stop world simulation.

- **Registration and `getHostInfo`:** For an app with `playerActivity`, `app:registered` and `getHostInfo` include `playerActivity: { enabled, rate, configured, contactFilter, eligibleContactIds }`. When `configured` is `true`, adopt the host values. When `configured` is `false`, the app may send one `app:set-player-activity` with `reason: "sync"` to import its existing local state. Manual edits inside the app send `reason: "user_action"`.
- **Persistence:** NAIPhone stores per-app values in `UserPrefs.externalPlayerActivity` (not `historyStorage`), so choices survive reloads, `app:unregister`, and story Undo.
- **Host → App updates:** When the player changes the app's toggle, rate, or character filter in **Settings › Sounds and alerts › Background Activity**, NAIPhone sends `host:player-activity-changed` `{ appId, enabled, rate, effectiveWeight, contactFilter, eligibleContactIds, updatedAt }` to that app.
- **Host → App rolls:** When an app wins a roll (and has at least one eligible contact), NAIPhone sends `app:player-activity-tick` `{ appId, probabilityFactor, baseProbabilityFactor, activityRate, adultContentEnabled, personaId, activeChatContactId, eligibleContactIds, context }`. `probabilityFactor` is `baseProbabilityFactor * (activityRate / 100)`. Always pick targets from `eligibleContactIds`.

## Host methods (`rpc:request`)

| Method | Params | Returns |
| --- | --- | --- |
| `getHostInfo` | `appId` (only when the calling script has no registered app) | host, API, and `extHooksVersion`, `capabilities`, current screen, adult setting, `socialEditMode` (the Settings edit mode, since 1.7), persona, clock, theme. Since 1.11 also `lorebookDataInMemory`: true when the player turned on Settings › Data › "Keep lorebook data out of the story file". Then NAIPhone reads its `<<<NAIPHONE_DATA>>>` blocks once per session, and the story storage keeps only the contact, sheet, Bloomr and Lustron data that differs from them. An app with its own lorebook data can follow the same choice. Also `lorebookDataAutoSaveMinutes`: the real minutes between timed Saves of that data to the lorebook, or 0 when the player turned the auto-save off. Every host snapshot (`context` of `app:open` and the other app messages) has the field too. Since 1.8 also `locationProvider: { running, enabledForApp }`: `running` is true while a location provider (Hook D) is registered, and `enabledForApp` is false when the player turned Hook D off for the calling app. The `"location_provider"` entry in `capabilities` says only that the host supports Hook D. With both true, a `source: "base"` answer from `getEffectiveLocation` means that the provider has no place for that character. Ask again before each check, because a provider can register or leave at any time. The `host:ready` snapshot has `running` but no `enabledForApp`, and it can come before the provider registers |
| `getPersona` | | `personaId`, `displayName`, `isProtagonist` |
| `getTtsVoices` | | `defaults` (`browser`, `voice`, `rate`, `pitch`) and non-group `contacts` (`lorebookId`, `displayName`, `rawName`, `fullName`, `charId`, `ttsVoice`, `ttsRate`, `ttsPitch`) (since 1.13) |
| `getContacts` | `includeHidden`, `avatarSize`, `includeAvatars?` | contacts with avatars (omitted when `includeAvatars: false`, default `true`, since 1.18), and `age` when known (since 1.4). Since 1.18 `avatarRaw` is left empty when `avatar` already carries the image. Also `socialEditMode` (since 1.7) |
| `isAdult` | `contactId`, or `contactIds` (up to 200) | `{ contactId, isAdult }`, or `{ results: { id: boolean } }`. `true` for a known age of 18 or more, or when "Treat as adult" (`adultOverride` / `sheet.adult_override: true`) is ticked on the character sheet. The character sheet age wins, and the lorebook entry counts only when the sheet has no age (since host 9.1.9). An unknown age without `adultOverride` gives `false`. Ignores the adult content setting (since 1.4) |
| `resolveDisplayNames` | `ids` | `names` |
| `registerLlmInstructions` | `categoryFilters`, `instructions` | adds the app's prompts to the Instructions manager |
| `getLlmInstruction` / `getLlmInstructions` | `key`, `modelCode`, `vars` / `items` | the user's current text for a prompt |
| `getRoleplayContextBundle` | `participantIds`, `speakerId`, `appId`, `include…` flags (`includeLocations` default `true`), `storyMaxTokens` | lore, story, environment, hex, `locationByContactId`, and relationship context. With the phone clock off, the environment still has the weather and the global context, without a time (9.1.11) |
| `isGenerationBusy` | | `busy` |
| `budgetGenerate` | `messages`, `params`, `waitForIdle`, `logSource` | generated text, through NAIPhone's budget, helpers, and logging. Calls from all apps run one at a time, in order of arrival. Since 1.10 the host sends `rpc:progress` while the call waits and when it starts |
| `resolveImageGenMeta` | `targets` | photo metadata for the bridge |
| `upsertImageRequest` | `msgId`, `prompt`, `aspect`, `forceNewSeed`, `senderContactId`, `sourceApp`, `preciseReferenceContactIds`, `skipLocation` (since 1.4: no location from the location provider), the Hook A/D switches of the calling app apply (since 9.1.6), `purgeIds`, `deleteFromBridge`, `includeSources`, `excludeSources`, … | the stored photo request and `metaExtras` |
| `deleteImageRequests` / `getImageRequestsMeta` | `ids`, `sourceApp`, `deleteFromBridge`, `includeSources`, `excludeSources` / `ids` or `category` | `deleted` / `requests`, `defaultModel` |
| `getClock` / `advanceClock` / `getClockState` | — / `minutes` / — | the phone's clock / full Hook B clock+weather snapshot. `advanceClock` moves 366 days at most per call, refuses a number that is not finite, and returns `{ formatted, clock, held, appliedMinutes }` (since 1.19). |
| `holdTime` / `releaseTime` | `movableIds` (up to 200), `narrateInPerson?` (default `true`) / — | `{ hold }` (since 1.19). Stops time on the phone, or lets it move again. Call `holdTime` again to change `movableIds` or `narrateInPerson`. It fails while another app holds time. See [Time hold](#time-hold-since-api-119) |
| `getClickrBalance` / `adjustClickrBalance` | — / `delta`, `allowNegative` | Clickr credits. A change by an app stays after an undo in the story, so an app that undoes a purchase gives the credits back itself |
| `notifyBanner`, `playCue`, `logTokens` | | notifications, sounds, token log |
| `getRecentThreadMessages` | `contactId`, `limit` | recent chat messages. Since 1.14, a message spoken on a voice call has `callId`, and the line for the start or the end of a call has `call` |
| `getChatChannel` | `contactId` | `{ channel, threadId, callId?, callState?, callSeconds?, nearbyIds }` (since 1.14). `channel` is `"text"`, `"call"` or `"in_person"`. A group gives `"text"`, and the Location Chat gives `"in_person"` |
| `syncStreamToLocationChat` | `streamId`, `beatId`, `streamerId`, `streamerName`, `vtuberName`, `kayfabe`, `systemNotice?`, `action?`, `speech?`, `guestSpeakers?: [{ id, text }]`, `blurbs?: [{ source, text }]` (since 1.6: more narration cards, such as a guest's action), `chatHighlight?`, `closingNotice?` | `{ synced, reason?, added? }`. Writes one stream beat into the Location Chat (`action` as a narration card, `speech` as the streamer's line). The same `beatId` replaces its old lines. No reply, no outfit sync, no clock move. `reason: "not_colocated"` when the streamer is not at the player's place (since 1.5) |
| `removeSyncedThreadMessages` | `contactId` (default `location-chat`), `beatId` or `streamId` | `{ removed }`. Removes the lines that `syncStreamToLocationChat` wrote (since 1.5) |
| `getStreamPresence` | `streamerId` | `{ present, personaId, personaName, placeName, areaName }` (since 1.5). For the persona's own stream also `locationId`, `placeTags` and `roomMembers` (since 1.6) |
| `appendThreadMessages` | `contactId`, `messages: [{ from: "persona" \| "contact", text }]` (up to 6), `triggerReply?`, `replyNote?`, `locationChat?` | `{ added, triggered, contactId }`; adds lines to the private thread (since 1.4). Since 1.17, `locationChat: true` adds them to the Location Chat instead while the character is in it with the player. The lines still go to the private thread when the character is somewhere else or offline, when the Location Chat is hidden or not available, or when an `adultOnly` app has somebody under 18 or without an age in the room. The `contactId` in the answer is the chat that got the lines (`location-chat` or the contact). With no `triggerReply`, no AI reply comes. Since 1.16, `triggerReply: true` asks the character for a reply after the lines, and `replyNote` (600 characters at most) is a note to the AI for that one reply. `triggered` is false when another reply runs, or when the chat fails the adult gate of an `adultOnly` app |
| `sendThreadRoleplay` | `contactId`, `text`, `source?`, `triggerReply?` | `{ msgId, triggered }`; posts a narration blurb to a private, group, or location chat and optionally triggers an AI reply, enforcing the chat adult gate for `adultOnly` apps |
| `ensureContact` | `lorebookId`, `addToContacts` | With `addToContacts: false`, the host makes the record but does not show the character in the contact list (it ignored this before 9.1.11) |
| `getHexState` / `openHexModal` | `contactId`, … | hexes (`getHexState` includes numeric `dials` since 1.13) |
| `getLorebookEntries` | `useCharacterSheets`, `includePictures?` | lorebook entries. Since 1.8 each entry also has `category` (the category id), `categoryName` and `categoryHeader` (the category's entry header), or empty strings when it has no category. Since 1.18 `NAIPhone Data (pictures)` is omitted unless `includePictures: true` |
| `getBloomrState`, `saveBloomrData`, `saveBloomrMyProfiles`, `setBloomrLanguage`, `bloomrAdoreProfile`, `bloomrOpenChat`, `generateScrollrDatePost` | | Bloomr data (Bloomr is built in; these exist for an external Bloomr). Since 1.4 profiles store no `age`: `getBloomrState` fills it, and `saveBloomrData` drops it. |
| `triggerBackgroundActivity` | `probabilityFactor` | runs NAIPhone's background activity |
| `registerOutfitProvider`, `pushOutfitSnapshot`, `clearOutfitSnapshot` | Hook A provider/snapshot fields | Hook A registration / snapshot / clear result |
| `getEffectiveOutfit` / `resolveEffectiveOutfit` | `characterId`, `appId`, `allowIntimate`, `localOverride`, `ignoreProviders`, `allowLiveQuery`, `baseSheetOutfit`, `ensureFullCoverage` | resolved effective outfit + `slotCoverage` |
| `getOutfitStack` | `characterId`, `appId`, `allowIntimate`, `ignoreProviders`, `allowLiveQuery`, `baseSheetOutfit` | `{ characterId, effective, layers }` |
| `removeOutfitItem`, `unequipOutfitItem` | `naiphone:outfit:removeItem` fields | `{ ok, requestId, characterId, removed, snapshot?, error?, fallback?, providerId? }` |
| `addOutfitItem`, `discardOutfitItem` | `naiphone:outfit:addItem` / `discardItem` fields | `{ ok, requestId, characterId, items, snapshot?, error?, fallback?, providerId? }` |
| `wearOutfit`, `releaseOutfit` | `naiphone:outfit:wearOutfit` / `releaseOutfit` fields | the relayed ack (`outfitId`, `outfitName`, `created`, `restored`, `providerId`); fails when no closet app takes it |
| `getWardrobe` | `characterId` | the closet (`pushWardrobe` shape) or `null` |
| `validateOutfitSlots` / `ensureOutfitSlotCoverage` | `tags` / `tags`, `characterId`, `characterName`, `loreText`, `sheetFields`, `styleHint`, `allowUndressed`, `maxTags`, `logSource` | slot coverage report / filled tags + coverage |
| `registerLocationProvider`, `pushLocationSnapshot`, `clearLocationSnapshot` | Hook D provider/snapshot fields | Hook D registration / snapshot / clear result |
| `getEffectiveLocation` / `resolveEffectiveLocation` | `characterId`, `appId`, `localOverride`, `ignoreProviders`, `allowLiveQuery`, `baseLocation` | resolved effective location |
| `registerGalleryEntry` / `unregisterGalleryEntries` | Hook C gallery fields | `{ ok, galleryEntryId, error }` / `{ ok, removedCount, purgedIds }` |

## Bus Switch (API `1.18`, hooks `1.9`)

NAIPhone Core acts as an in-memory packet switch on top of `api.v1.messaging.send(scriptId, payload)` so scripts do not wake every other script on every event. Hosts advertise `"bus_switch"` in `naiphone:core:ready.capabilities`.

- **Bootstrap only:** `host:ready`, `naiphone:core:ready`, and `host:discover` stay broadcasts. Host-to-app replies (`rpc:response`, `app:open`, `app:event`, `app:leave`) go directly via `messaging.send`.
- **Declare routes:** Include `bus: { subscribe, provides, replace? }` on `app:register`, or send `naiphone:bus:routes` directly (useful for standalone scripts with no Home icon).
  - `subscribe`: list of exact topics, `"*"`, or trailing-prefix wildcards such as `"naiphone:outfit:*"` (max 64).
  - `provides`: list of `{ topic, priority?, providerId? }` (default `priority: 60`, max 32).
  - `replace`: set `false` to merge into existing routes; otherwise replaces the script's route entry.
- **Routing rules:**
  - `mode: "event"` delivers to every script whose `subscribe` list matches `topic` (plus `legacy` scripts), skipping the sender unless `excludeSelf: false`. Core preserves the original `senderScriptId`.
  - `mode: "service"` filters to matching `provides` entries (excluding the sender). If `targetProviderId` is set, Core filters to that `providerId` or `scriptId` first, then picks the highest `priority` (tie-break: most recent registration). If no route matches and `requestId` is set, Core replies immediately with `naiphone:bus:noRoute`.
- **Batch snapshots:** Providers may send `naiphone:location:pushBatch` `{ snapshots, clears? }` and `naiphone:outfit:pushBatch` `{ snapshots }` so Core updates in one pass with debounced persistence. Unchanged snapshots are skipped without emitting invalidations.
- **RPC trims:** `getContacts` accepts `includeAvatars: false` (default `true`) and leaves `avatarRaw` empty when `avatar` already carries the image. `getLorebookEntries` omits `NAIPhone Data (pictures)` unless `includePictures: true`.
- **Lifecycle & legacy compatibility:** Any script that sends `app:register` or `naiphone:provider:register` without routes is marked `legacy` and continues receiving switched events automatically. Core removes a script's routes on `app:unregister` when no other registered app shares that script ID. **Settings › Debug info** lists the live route table.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:bus:routes` | App / script → Core | `{ subscribe?: string[], provides?: Array<{ topic, priority?, providerId? }>, replace?: boolean }` |
| `naiphone:bus:routesAck` | Core → App / script | `{ ok: true, coreScriptId, busVersion: 1, subscribeCount, serviceCount }` |
| `naiphone:bus:packet` | App / script → Core | `{ mode: "event" \| "service", topic, payload, targetProviderId?, excludeSelf?: true, requestId? }` |
| `naiphone:bus:noRoute` | Core → Caller | `{ requestId, topic, ok: false, error: "no_route" }` |

```js
// 1. Standalone third-party script registers routes (no Home icon required)
await api.v1.messaging.send(coreScriptId, {
  protocol: "naiphone-ext/1.0",
  type: "naiphone:bus:routes",
  subscribe: ["naiphone:clock:tick", "naiphone:outfit:*"],
  provides: [{ topic: "mycustom:service", priority: 90, providerId: "my-app" }]
});

// 2. Emit an event packet to matching subscribers only
await api.v1.messaging.send(coreScriptId, {
  protocol: "naiphone-ext/1.0",
  type: "naiphone:bus:packet",
  mode: "event",
  topic: "mycustom:updated",
  payload: { value: 42 }
});

// 3. Call a service topic (routed to highest-priority provider; handles noRoute)
await api.v1.messaging.send(coreScriptId, {
  protocol: "naiphone-ext/1.0",
  type: "naiphone:bus:packet",
  mode: "service",
  topic: "mycustom:service",
  requestId: "req_1",
  payload: { action: "run" }
});
```

## Notes

- Image part ids still need to match what the bridge looks for (`nai-`, `discard`, `cards-`, `card-image-`, `streamr`, `ext-` prefixes), or the bridge will not see them.
- Image card meta (the JSON in the `nai-meta-<msgId>` part) can carry 2 more fields since bridge 8.4.21:
  - `keepAlpha: true` keeps the preview as a PNG, so a transparent background stays transparent. Without it, the preview is a JPEG.
  - `referenceImageIds: [msgId, …]` uses earlier generated images (up to 4) from the bridge's cache as character references in place of the contact references. Send `noReferences: false` with it. An image that is not in the cache on this device is skipped.
- The bridge never evicts a cached image whose `msgId` starts with `pin-`. Use the prefix only for images that the app shows again and again, and delete them with `deleteImageRequests` and `deleteFromBridge: true` when the app no longer needs them.
- Since bridge 8.4.26, an inline style can use the keyframes `nai-pace-bar` for a moving knob in a bar: `animation: nai-pace-bar <cycle>s ease-in-out infinite`. The knob needs `position: absolute` and 30% of its track's height. It moves from the top to the bottom and back in one cycle. Without the bridge, the knob stays still.
- An app keeps its own data in its own storage keys.
- Keep apps under 2 MB too; each is its own script.
