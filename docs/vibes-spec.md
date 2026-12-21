# Vibes: remote vibrator controller (spec, draft 2)

Status: design updated (draft 2). Phase 2 exists in code (Vibes 1.0.1). Phase 3 (Vibes 1.1.0) and later do not. Vibes is never mentioned in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`). A standalone `apps/vibes/RELEASE_NOTES.md` is allowed only if Vibes ships as its own separate app release.

Vibes is a new external app for NAIPhone. It simulates app-controlled remote vibrators and intimate toys in-story. It tracks paired virtual devices, concealment and audible risk, battery and wireless range, intensity, patterns, programs, two-way remote control, synced twin toys, and Streamr tip-vibes. When Pulse is installed, Vibes drives Pulse through `naiphone:intimacy:*` and lets Pulse own live physiology and stimulus context. When Pulse is absent, Vibes runs in standalone mode.

## 1. The problem today, goals, and non-goals

Problems in stock NAIPhone and Pulse remote-play scenes:

- Pulse explicitly excludes toy and device control (`docs/pulse-spec.md` section 1). Nothing simulates paired remote toys, battery, concealment, noise, or patterns.
- Players in remote-vibrator scenes must describe every intensity change, pattern shift, pause, and public noise risk by hand. The AI often forgets that a toy is still active or off across replies.
- Two-way remote play (where a contact controls the player's toy, or where twin toys sync between two partners) has no shared state between Messenger, Location Chat, Streamr, and the main story.
- Without a dedicated controller app, nothing translates a toy's physical state into Pulse's `naiphone:intimacy:*` bus (`setStimulus`, `clearStimulus`, `applyEvent`, `setModifier`, and `setLink`).

Goals:

- Pair, equip, and control virtual remote vibrators for adult contacts and the player persona under the 3-check adult gate and full per-persona isolation.
- Support two-way remote control: the player controls a contact's toy, a contact controls the player's toy (with instant disconnect), solo self-control, synced twin toys, and Streamr tip-vibe mode.
- Integrate natively with Pulse through `naiphone:intimacy:*` (`setStimulus`, `clearStimulus`, `applyEvent`, `setModifier`, `setLink`, `query`/`result`, `pushSnapshot`, and `event` milestones), yielding stimulus context ownership and Needr forwarding to Pulse with zero duplication.
- Run cleanly in standalone mode when Pulse is not installed.
- Integrate with Hook A (Dressr concealment, underwear fit, optional outfit/lock sync for exposed or lockable toys), Hook B (phone-clock battery drain, charging, timed programs, and skip/rollback safety), Hook D (Mapr privacy, ambient noise masking, and optional Bluetooth range), Streamr (tip-vibe bursts), a chastity badge, and Host API `1.13` (`app:set-context` chat/story targets with `threadSections` and `sections`, `app:set-chat-button` Messenger Quick Remote Modal, and read-boundary adult gating).

Non-goals (draft 2):

- No real-world hardware, Bluetooth, WebBluetooth, or Buttplug.io device control. Vibes is strictly an in-story phone simulator app.
- No adult-specific code in NAIPhone's public main script (`src/`). Vibes uses only existing external-app API `1.12` and the generic Host API `1.13` changes specified in `docs/pulse-spec.md` section 11.
- No separate chat thread inside Vibes. Remote play enhances Messenger, roleplay chats, Location Chat, Streamr, and the main story.
- No forced consent and no loss of character agency. High vibration never overrides hard limits or boundaries, and the player's global **Stop All** button (and per-device **Disconnect** button) always stop active devices immediately.
- No automatic explicit image generation in 1.0 (optional live-scene visual cue tags belong to phase 4).

## 2. Name, manifest, and isolation

| Field | Value |
| --- | --- |
| `appId` | `vibes` |
| `label`, `emoji` | `Vibes`, `📳` |
| `adultOnly` | `true` |
| `hasSettings` | `true` |
| `hasBackgroundActivity` | `false` in 1.0 (`true` optional in phase 4) |
| `version` | `1.0.0` at first release, `1.0.1` now |
| Storage keys | `vibes_state_v1` in `api.v1.storyStorage` (devices, pairings, programs, settings, per-persona active state, and undo delta records), `vibes_passages_v1` in `api.v1.historyStorage` (story-passage hash list only, last 60) |
| Script file | `apps/vibes/NAIPhone-ExtApp-Vibes.naiscript` |
| Context priority | `47` (immediately after Pulse's `46`) |
| Context slot | `vibes_live` |
| Cross-app prefix | `naiphone:vibes:` (Vibes to Pulse uses Pulse's `naiphone:intimacy:*`) |

Both `apps/vibes/` and `docs/vibes-spec.md` stay in `.git/info/exclude` until Vibes is ready for release. Do not add Vibes to `apps/apps.json` or to any tracked file before release. When released, never mention Vibes in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`). A standalone `apps/vibes/RELEASE_NOTES.md` is allowed only if Vibes ships as its own separate app release.

## 3. Adult gate, agency rule, and persona separation

A character can wear a Vibes device or hold remote access only when all three checks pass:

1. The host reports adult content as on (`getHostInfo` and `adultContentEnabled` in app messages).
2. The host's `isAdult` request returns `true` for the wearer and for any contact controller. An unknown age, or no answer from the host, is not adult.
3. The host's `isAdult` request returns `true` for the player's persona (`getPersona`).

If the persona fails check 3, Vibes displays a lock screen with this exact help message: `"Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Vibes."`

Vibes requests `isAdult` again on each `app:open` and after each persona switch. When Core broadcasts `host:adult-changed` with `adultContentEnabled: false`, Vibes immediately stops every running device, increments `controlEpoch` on every device, sends `naiphone:intimacy:clearStimulus` for each active stimulus, clears its context blocks, hides its chat button, closes the Quick Remote (1.5.1), and locks its open screen. After that, Vibes ignores every tap except **Re-check** and a stop (1.5.1), and a contact's late answer to an Equip has no effect. If a contact later fails `isAdult`, Vibes stops that contact's devices, hides the contact, and emits no context for it.

**Agency rule and instant stop.** Every standalone context block states plainly that vibration creates physical sensation and distraction, never forced consent or loss of free will. Characters keep their boundaries and can pause, refuse, leave the room, or turn the device off in-story. In the UI, the global **Stop All** button is always visible on the home screen and Quick Remote Modal, and it works even during a locked contact-control session or active AI generation. **Stop All** sets `intensity = 0` on every device for the active persona, cancels all programs, Auto-Edge loops, and tip bursts, increments `controlEpoch` and sets `lastManualStopEpoch = controlEpoch`, revokes every non-player remote controller (sets `controllerId = null` whenever `controllerId !== personaId` and `controllerId !== wearerId` so a later `"turns it up"` in a reply or stream tip cannot restart a toy), and sends `clearStimulus` with `reason: "manual_stop"`.

**Contact consent step (accept or refuse).** When `settings.consentCheck` is `true` (default `true`, players can disable it for direct sandbox play) and the player equips a device on a **contact** (never prompted when equipping on the persona), Vibes asks the contact to accept or refuse before `equipped` flips to `true`. If the device's archetype or zone matches any term in the contact's `limits`, Vibes refuses automatically. Otherwise Vibes runs one short `vibes_consent_check` (`budgetGenerate`, registered via `registerLlmInstructions`) using `wear_attitude`, `public_play`, `limits`, and the details below (falling back to a deterministic `wear_attitude` check when AI is off), returning `{ accepted: boolean, reply: string }`. On accept, the toy equips and displays the reply. On refuse, `equipped` remains `false` and Vibes displays the refusal line.

1.7.0: `getConsentDetails` collects these parts at the same time, each with its own time limit. A part that is not there says `not known`, and the question still goes out:

| Variable | Source |
|---|---|
| `CHARACTER` | The text of the contact from `getLorebookEntries` (with the character sheet), without `## app:key=` lines, up to 4000 characters, plus the `note` of the Vibes profile |
| `RELATIONSHIP` | `relationshipLines` of `getRoleplayContextBundle` for the contact and the active persona |
| `LOCATION` | `getEffectiveLocation`: place, area, kind of place, public or private. Only with the Mapr switch on |
| `CLOTHING` | `getOutfitStack` with `allowIntimate`. Only with the Dressr switch on |
| `PULSE_STATE` | A new `naiphone:intimacy:query` (500 ms), or else the last snapshot: `arousal`, `composure`, `sensitivity` from 50, climax states, `brakeReasons`. Only with Pulse connected |
| `ASKER_NAME` | The name of the active persona |
| `DELIVERY` | 1.8.0: spoken out loud when `isPlayerAtPlaceOf` is true (Mapr switch on, same place, same room if both are known), else a text message |

`LIMITS` in the question also has `profileSummary.limits` of Pulse. The automatic refusal still uses only the Vibes limits. The instruction says that arousal and composure never replace consent, limits or free will.

1.8.0: `postConsentReply` adds the words of the contact to a chat with `appendThreadMessages`, with `locationChat: true` (host API 1.17) when the two are together. The host checks the place again and uses the private thread if the contact is not in the Location Chat, the chat is hidden, or somebody there is not a known adult. After a yes, the message goes out only when the toy is on. There is no message without words from the AI (an automatic refusal, no AI answer, or the consent check off), in a chat of `mutedThreads`, or after a switch of the persona. The message triggers no AI reply.

1.8.1: a yes counts for one toy type, one zone and one wearer.
- `equipDevice` compares the three with the values from before the question. If an edit or a Load changed one of them, the toy does not go on.
- A Save or a Load that changes only the type of a worn toy takes it off too when `needsConsent(wearerId)` is true (a contact, with the consent check on).
- The undo delta `equipped` holds `wearerId` and `archetype`. `whyNotBackOn` keeps the toy off when one of them changed, when another toy uses the zone, or when the wearer has 3 toys. An undo never raises the intensity of a toy that is off.

**Full persona separation and switch rule.** All devices, pairings, programs, active tip bursts, stream tracking, pending Pulse undo events, muted threads, and sessions live inside `personas[personaId]`. Only top-level `profiles[contactId]` defaults and global `settings` are shared. When the player switches personas, Vibes **stops** all running motors for the previous persona (`intensity = 0`, clears active programs, Auto-Edge loops, and tip bursts, increments `controlEpoch` and sets `lastManualStopEpoch = controlEpoch`, and sends `clearStimulus` with `reason: "persona_switch"`). Previous-persona devices keep `equipped` and `paired` intact so returning to that persona restores the worn setup at rest.

**Per-chat mute (`mutedThreads`).** Adding a `threadId` to `personas[personaId].mutedThreads` suppresses Vibes context output for that thread, disables Tier 1 and Tier 2 passage scanning for that thread, and displays a muted indicator in the Quick Remote Modal. Muting a thread does not turn off a device that is actively running in another scene or the main story.

**Multi-partner safety (all chats and scenes).** In a group text chat, Location Chat, in-person scene, or multi-character story scene, every member (`memberIds`, live `locationChatMembers`, or characters named in the last 3000 characters of the story or at the persona's Hook D location) must pass `isAdult`. If any underage or unknown-age contact is present, Vibes suppresses all context for that chat or scene, disables the status bar button for that thread, and skips passage updates.

## 4. Devices, placement, audible risk, battery, and wireless range

### 4.1 Device archetypes and body zone rules

| Archetype | Zone ID | Default noise | Concealment and compatibility |
| --- | --- | --- | --- |
| `egg` | `internal` | `whisper` | Fully hidden under clothes. Standard remote egg or bullet. |
| `panty` | `external_groin` | `standard` | Clips or attaches magnetically to underwear. Checks Hook A underwear state when Dressr is active. |
| `wearable_dual` | `internal` | `standard` | C-shaped wearable vibrator. Hidden under fitted or loose bottoms. |
| `plug` | `rear` | `whisper` | Wearable vibrating plug. Compatible with chastity devices. Optional lockable fit. |
| `ring` | `external_groin` | `standard` | Vibrating ring or sleeve worn on a penis. |
| `nipple` | `chest` | `whisper` | Paired vibrating clamps or cups under a top or bra. |
| `chastity_vibe` | `locked_groin` | `standard` | Vibrating attachment for a chastity cage or belt. Pairs with Dressr locked chastity. Defaults `edgingCap: true`. |
| `wand` | `handheld` | `loud` | High-power bedside wand. Not discreet (visible under clothes and includes image tags when synced to Dressr). |
| `twin_sync` | `internal` (editable) | `whisper` | Convenience preset archetype for a synced pair. Any two paired adult devices can sync via `syncWithDeviceId` (section 6.2). |

**Multi-device and zone collision rules.** One wearer may equip at most **3 devices** simultaneously and at most **1 device per `zone`** ID. Equipping a second device in the same zone takes the existing device off, and the notice names it (1.5.3). A device in that zone whose `lockedById` is not the player stays on, and the Equip is refused before the consent check (1.5.3). As a result, `egg` and `wearable_dual` share `internal`, while `plug` (`rear`) and `nipple` (`chest`) stack cleanly with a groin or `chastity_vibe` device. In Pulse, each equipped running device sends its own `stimulusId: "vibes:" + deviceId`, so multiple toys stack cleanly in Pulse's stimulus list.

### 4.2 Device record fields

Each device stored under `personas[personaId].devices[deviceId]` uses these fields:

| Field | Values / type | Purpose |
| --- | --- | --- |
| `deviceId` | string | Unique device ID (used inside Pulse's `stimulusId: "vibes:" + deviceId`) |
| `name` | string | Player-facing name (for example, `"Rose Mini Egg"`) |
| `archetype` | enum (section 4.1) | Sets defaults for zone, noise, concealment, and chastity rules |
| `wearerId` | adult contact ID or `personaId` | Who wears the device |
| `zone` | `internal` \| `external_groin` \| `rear` \| `chest` \| `locked_groin` \| `handheld` | Canonical body zone for collision checks and plain-word labels |
| `paired` | boolean | `true` links the device to the Vibes remote screen. `false` keeps it stored in inventory without active controls or context. |
| `equipped` | boolean | `true` means the wearer currently has the device on. Unequipping (`false`) keeps `paired: true`, sets `intensity = 0`, clears Pulse stimulus, and starts charging. |
| `controllerId` | `personaId` \| contact ID \| `"stream"` \| `null` | Who holds active control. Solo control is `controllerId === wearerId`. |
| `knowsController` | boolean (default `true`) | Whether the wearer knows who holds the remote (shapes `label` and standalone context) |
| `controllerAiOverride` | `"inherit"` \| `"off"` \| `"manual"` \| `"auto"` | Per-device override for `settings.controllerAiMode` |
| `intensity` | integer `0` to `100` | Current motor strength (`0` is off) |
| `pattern` | enum (section 5.1) | Current motor pattern |
| `powerMax` | integer `40` to `100` (default `100`) | Hard ceiling for this motor |
| `noiseProfile` | `"whisper"` \| `"standard"` \| `"loud"` | Base motor loudness |
| `audibleRisk` | `"silent"` \| `"quiet"` \| `"audible"` | Derived loudness sent to Pulse (section 4.3) |
| `edgingCap` | boolean | Passed directly to Pulse `setStimulus.edgingCap` |
| `pushThroughRefractory` | boolean | When `false` (default), Overstim Guard stops or softens during refractory |
| `chastityLockModifier` | boolean (default `false`) | Sends Pulse `setModifier` with `traitsAdd: ["orgasm_lock"]` while locked |
| `warmingGelUntilTs` | number \| `null` | Clock target timestamp for optional `warming gel` modifier (`scaleMods.toyResponse: 1.25`, default `60` phone minutes, editable `15` to `120`) |
| `controlEpoch` | integer | Monotonic counter incremented on every manual override, stop, disconnect, persona switch, adult-off, or newer passage to discard stale AI replies |
| `lastManualStopEpoch` | integer | Set to `controlEpoch` on every manual stop (**Stop All**, **Disconnect**, **Off**, **Tease Cut**, persona switch, or adult-off) so undo never restarts the motor |
| `battery` | number `0` to `100` | Current battery percentage |
| `batteryDrainPerHour` | number (default `12`) | Base battery drain per hour at intensity `50` |
| `connectionMode` | `"wifi"` \| `"bluetooth"` | `"wifi"` works at any distance. `"bluetooth"` checks Hook D co-location |
| `outOfRange` | boolean | `true` when Bluetooth wearer and controller are not co-located |
| `syncWithDeviceId` | string \| `null` | Partner device ID for synced play (works with any two paired adult devices worn by different adults) |
| `syncMode` | `"none"` \| `"mirror"` \| `"haptic_link"` | How paired devices synchronize (section 6.2) |
| `syncConfig` | `{ pairId, strength, anatomyMap, climaxMode }` \| `null` | Persisted link settings mirrored on both paired devices |
| `hookAEnabled` | boolean | Only for exposed or lockable toys (`wand`, `chastity_vibe`, or explicitly exposed `plug`). Concealed archetypes never write to Hook A (default `false`). |
| `inOutfitApp` | boolean | `true` when `addItem` returned `ok: true` (including `fallback: true` on Core's `narrative_sync` layer) |
| `outfitFallback` | boolean | `true` when Core stored the item on `narrative_sync` because no closet app answered |
| `lockedById` | string \| `null` | Keyholder ID for lockable devices (`plug` or `chastity_vibe`) |
| `lowBatteryWarned` | boolean | Prevents repeated low-battery banners |
| `note` | string (up to 120 chars) | Optional short flavor note (for example, `"matte silicone, magnetic clip"`) |
| `activeModifierIds` | string[] | Currently pushed Pulse `modifierId` values owned by this device |
| `lastControlledAt` | number | Timestamp of last control action (resolves multi-device `wearerId` commands) |

### 4.3 Audible risk mapping

Vibes computes `audibleRisk` (`"silent"`, `"quiet"`, or `"audible"`) from motor intensity, `noiseProfile`, Dressr garment coverage, and Hook D ambient noise masking. Vibes sends that exact enum to Pulse in `naiphone:intimacy:setStimulus`.

Base loudness score before modifiers:

- Start with `intensity` scaled by `noiseProfile`: `whisper` × `0.65`, `standard` × `1.0`, `loud` × `1.35`.
- Dressr concealment adjustment (when Hook A coverage is available): thick/layered bottoms or covered zone −10, bare/exposed zone +20, `sheer` or `open` outer layer +10.
- Hook D ambient noise masking (matching Mapr's actual `LOCATION_CATEGORIES` IDs: `home`, `work_school`, `dining`, `shopping`, `outdoors`, `recreation`, `nightlife`, `transit`, `off_map`, `private`), evaluated in strict order (first match wins):
  1. **Quiet venues (+0):** `locationName`/`areaName` matches `/\b(library|study|chapel|clinic|quiet|reading\s+room)\b/i`, or `placeCategory` is `"home"`, `"private"`, `"off_map"`, or empty → `+0`.
  2. **Loud venues (−25):** else `placeCategory` is in `["nightlife", "transit", "outdoors"]`, or `locationName`/`areaName` matches `/\b(bar|club|concert|crowd|street|market|subway|festival|arcade)\b/i` → `−25`.
  3. **Moderate indoor venues (−10):** else (`placeCategory` in `["dining", "shopping", "recreation", "work_school"]`) → `−10`.
- Round the final score (`score = Math.round(rawScore)`) and convert with contiguous thresholds: `score <= 25` is `"silent"`, `score <= 60` is `"quiet"`, and `score > 60` is `"audible"`. When `intensity === 0`, `audibleRisk` is always `"silent"`.

In Pulse (`docs/pulse-spec.md` section 10.1), `"quiet"` (`+15`) and `"audible"` (`+35`) in a `semi_private` or `public` location add to the wearer's **Risk brake**, creating coiled-spring public tension (or extra **Accelerator** pull if the character has `risk_thrill: true`).

### 4.4 Battery, TTL heartbeat, and Hook B clock rules

Battery simulation is on by default (`settings.batterySim: true`). When `settings.batterySim === false`, all drain, recharge, low-battery, and `0%` shutoff checks are skipped. Vibes stores `clockMode: "phone" | "real"` and `lastClockTs: number | null` at the top level of `vibes_state_v1`. On every `naiphone:clock:tick`, Vibes checks `clock.enabled` and handles any `clockMode` flip **first** (converting timestamps below). It compares `currTimestamp` against `lastClockTs` **only** when `clock.enabled === true` (`clockMode === "phone"`), computing `effectiveDelta = (lastClockTs !== null) ? (currTimestamp - lastClockTs) : Math.max(0, deltaMinutes)` and setting `lastClockTs = currTimestamp`. While `clockMode === "real"`, Vibes ignores `currTimestamp` and uses `Math.floor(Date.now() / 60000)` exclusively so a frozen phone timestamp never triggers a fake backward jump. Positive `effectiveDelta` updates every device:

- **Equipped and running (`intensity > 0`):** drains `batteryDrainPerHour * (0.4 + 1.2 * (intensity / 100)) * (effectiveDelta / 60)`. Patterns `burst`, `random`, and `escalate` drain at `1.2×`.
- **Equipped and idle (`intensity === 0`):** standby drain is `1.5%/h`.
- **Unequipped (charging):** restores `+50%/h` up to `100%`.
- **Low-battery warning:** at `battery <= 15%`, Vibes shows a badge in the UI and sets a `low_battery` flag in its status note. It emits a single `notifyBanner` only once when a running device crosses `15%`.
- **Dead battery (`0%`):** Vibes sets `intensity = 0`, increments `controlEpoch`, cancels active programs, Auto-Edge loops, and tip bursts, calls `clearStimulus` with `reason: "battery_dead"`, and emits a single `notifyBanner`: `"<Device name> ran out of battery."`
- **TTL heartbeat refresh:** Pulse expires stimuli after `ttlMinutes` (default `240` phone minutes). When a device stays running with `batterySim: false` (or with long remaining battery) and fewer than 30 minutes remain before its pushed `stimulusExpiresAtTs`, Vibes re-sends `setStimulus` on Hook B tick or `app:open` so Pulse never silently drops an active toy.
- **Phone clock on/off mode conversion:** Vibes stores `clockMode: "phone" | "real"` and `lastClockTs: number | null`. When `clockMode` switches between `"phone"` and `"real"` (detected on tick or `app:open`), Vibes captures `oldNowTs` (`lastClockTs`) and `newNowTs` on the new clock, converts every active target timestamp (`stepEndsAtTs`, `tipBurstEndsAtTs`, `autoEdge.pausedUntilTs`, `commandStopAtTs`, `warmingGelUntilTs`, `stimulusExpiresAtTs`) by preserving remaining minutes (`newTs = newNowTs + Math.max(0, oldTs - oldNowTs)`), and sets `lastClockTs = newNowTs`.
- **Backward clock jump (`effectiveDelta < 0`):** zero negative battery drain or recharge runs. Vibes moves `stepEndsAtTs`, `tipBurstEndsAtTs`, `autoEdge.pausedUntilTs`, `commandStopAtTs`, and `warmingGelUntilTs` back by the same minutes, so the time that is left does not change (1.5.2). Before 1.5.2, a jump of more than 120 minutes cleared them, and a program then had no end.
- **First phone time (1.5.2):** while `lastClockTs` is `null` in phone mode, Vibes sends `naiphone:clock:getState` in `refreshHostContext`. Before the first tick counts, Vibes converts every timestamp from real time to the phone clock.
- **Large forward jump (`effectiveDelta >= 120`):** Vibes stops all running devices, increments `controlEpoch`, clears active Pulse stimuli (`reason: "time_skip"`), cancels active programs, Auto-Edge pauses, and tip bursts, expires `warmingGelUntilTs` and `commandStopAtTs`, caps battery drain at `0%` (or recharges unequipped toys to `100%`), and refreshes `outOfRange`. Pulse's matching large-skip rule (`docs/pulse-spec.md` sections 4.3 and 10.1) clears non-persistent active stimuli before ticking, so hours of stimulation never accumulate regardless of which script receives `naiphone:clock:tick` first.

### 4.5 Wireless range (optional)

Each device defaults to `connectionMode: "wifi"`, which works at any distance over the internet. Players who want proximity tension can switch a device to `connectionMode: "bluetooth"`.

- Bluetooth mode checks whether the wearer and controller share a Hook D `locationId` (using `getEffectiveLocation`, `appId: "vibes"`, `allowLiveQuery: false`). Solo control (`controllerId === wearerId`) and `"stream"` (the wearer's own internet bridge) are always in range (`outOfRange = false`).
- **Unknown place or Hook D unavailable:** if Hook D is unavailable (`locationProvider.running === false` or `enabledForApp === false`) or either character has no `locationId` (`source: "base"`), Bluetooth fails open (`outOfRange = false` with a `"Range unverified"` UI note) so missing Mapr data never blocks remote play.
- If the wearer and a distinct character controller are at different known locations (or when one is traveling), Vibes marks the device `outOfRange: true`, pauses active motor output (`intensity = 0`), increments `controlEpoch`, cancels active programs, and sends `clearStimulus` (`reason: "out_of_range"`).
- When they return to the same location, Vibes clears `outOfRange` and lets the controller resume. Vibes does not auto-restart a paused toy without controller action.

## 5. Intensity, patterns, tactical actions, and auto-modes

### 5.1 Intensity and patterns

Intensity runs from `0` to `100` (clamped by `device.powerMax`). Quick preset buttons cover the full range:

| Preset | Intensity | Plain-word feel |
| --- | --- | --- |
| `Off` | `0` | silent, resting |
| `Tease` | `20` | light fluttering hum |
| `Low` | `40` | steady gentle buzz |
| `Med` | `65` | strong insistent thrum |
| `High` | `85` | heavy intense vibration |
| `Max` | `100` | relentless full power |

Patterns match Pulse's exact `setStimulus.pattern` enum (`docs/pulse-spec.md` section 10.1):

| Pattern | Pulse `patternMult` | Behavior | Pulse composure / focus effect |
| --- | --- | --- | --- |
| `steady` | `1.0` | Constant even vibration | Steady pull, predictable pacing |
| `wave` | `1.05` | Slow swelling rise and fall | Smooth buildup suited to slow edging |
| `pulse` | `1.15` | Rhythmic on/off beats | `−5` composure, `+15` **Focus brake** (`"distracted"`) |
| `escalate` | `1.2` | Gradually climbs toward `powerMax` | Steps `device.intensity` up by `+5` per passage or per 5 phone minutes (clamped to `powerMax` and **Public Stealth**), then re-sends `setStimulus` |
| `random` | `1.25` | Unpredictable speed and rhythm shifts | `−5` composure, `+15` **Focus brake** (`"distracted"`) |
| `burst` | `1.35` | Short high-intensity spikes with pauses | `−5` composure, `+15` **Focus brake** (`"distracted"`) |

### 5.2 Tactical one-shot controls

- **Quick Zap:** sends one brief sharp jolt without changing the resting level. Disabled in the UI (and rejected on `naiphone:vibes:command` with `ok: false`) when `equipped === false`, `paired === false`, `outOfRange === true`, or (`settings.batterySim === true` and `battery <= 0`). Drains `1%` battery per zap when `batterySim === true`. Computes `zapPower = Math.max(device.intensity, Math.round(device.powerMax * 0.75))` (or explicit `command.intensity` if supplied), `delta = clamp(Math.round(8 + (zapPower / 100) * 10), 8, 18)`, and `composureDelta = clamp(-delta - (publicAudible ? 4 : 0), -22, -8)` where `publicAudible` is `true` when `audibleRisk !== "silent"` in a `semi_private` or `public` place. With Pulse connected, Vibes calls `naiphone:intimacy:applyEvent` (`event: "excitation_delta"`, `delta`, `composureDelta`, `reason: "remote zap"`, plus a unique `eventId` pushed onto `pendingPulseEvents` with `wearerId` and `deviceId`). In standalone mode, Vibes sets `sessions[deviceId].pendingZap = true` and clears it after the next matching passage.
- **Tease Cut:** disabled in the UI (and rejected on `naiphone:vibes:command`) when `intensity === 0`. On manual **Tease Cut**, Vibes drops `intensity` to `0` immediately, increments `controlEpoch`, and sets `lastManualStopEpoch = controlEpoch`. When Pulse is connected, Vibes first runs a live `naiphone:intimacy:query` for that `wearerId` (`300 ms` timeout, falling back to cached snapshot only on timeout), then sends `clearStimulus` with `reason: "tease_cut"` (Pulse treats `clearStimulus` at `edge`, `85` to `99`, as a `tease_cut` only when `reason === "tease_cut"`). Only if the fresh queried `arousal` is `70` to `84` (strictly below `85`), Vibes also sends `applyEvent` with `event: "tease_cut"` and pushes `{ eventId, wearerId, deviceId, atTs }` onto `pendingPulseEvents`.
- **Edging Cap:** sets `edgingCap: true` on `setStimulus`. Pulse caps arousal at `94` (`edge`) and blocks stimulus-driven auto-climax, overriding `let_peak` for that stimulus (`docs/pulse-spec.md` section 10.1). `chastity_vibe` devices enable `edgingCap` by default.
- **Overstim Guard / Push Through Refractory:** Pulse's overstimulation rules (`docs/pulse-spec.md` section 4.2) set `overstimulated: true` for `sensitive` characters on any active stimulus above intensity `10` during refractory, and for `short`/`normal`/`long` characters at `intensity >= 60`. With **Overstim Guard** on (default, `pushThroughRefractory === false`), **`climax`** drops to `0` (`stop`) or intensity **`10`** `"whisper"` (`gentle_hold`, staying at or below Pulse's `<= 10` threshold), whereas **`overstimulated`** **always stops immediately to `0`** regardless of `overstimHoldMode`. In both cases, Overstim Guard pauses or cancels any active timed program, Auto-Edge loop, or tip burst so the next tick does not restart the motor during refractory. When the player explicitly toggles `pushThroughRefractory: true` on a device, Vibes keeps running through refractory so overstimulation can occur.

### 5.3 Programs, closed-loop auto-modes, and precedence

All programs advance strictly on `naiphone:clock:tick`, `naiphone:narrative:passage`, and `naiphone:intimacy:event`. Vibes never uses background `setInterval` polling, which keeps NovelAI scripts light and undo-safe. Each program stores `repeat: boolean` (`true` on **Edge & Drop** and **Public Tease**, `false` on **Slow Warmup** and **Merciless**).

**Multi-step tick rule.** When a tick (`0 < effectiveDelta < 120`) passes `stepEndsAtTs`, Vibes advances across elapsed steps in a loop, subtracting each step's `durationMinutes` until `stepEndsAtTs > nowTs`. If `repeat === true`, the loop wraps modulo total program duration. If `repeat === false` and the final step completes, Vibes sets `intensity = 0` and clears `activeProgramId`. Vibes sends only one final `setStimulus` or `clearStimulus` for the landing step.

Built-in programs (players can also create custom step lists):

- **Slow Warmup:** `20` `steady` (10 min) → `40` `wave` (10 min) → `65` `wave` (10 min) → `Off`.
- **Edge & Drop:** `60` `escalate` (5 min, `edgingCap: true`) → `0` pause (2 min) → `75` `pulse` (5 min, `edgingCap: true`) → `0` pause (3 min) → repeat.
- **Public Tease:** `25` `pulse` (8 min) → `0` pause (5 min) → `45` `random` (4 min, capped to `"quiet"`) → `0` pause.
- **Merciless:** `70` `pulse` (5 min) → `85` `random` (5 min) → `100` `burst` (3 min) → `Off`.

Closed-loop auto-modes:

- **Auto-Edge (requires Pulse):** disabled in the UI with `"Requires Pulse"` when `pulseConnected === false`. Configured via `pauseMode` (`"turns"` or `"minutes"`, default `"turns"`), `pauseValue` (`1` to `3` turns or `2` to `15` phone minutes, default `2`), `resumeIntensity` (default `65`, clamped to `powerMax` and **Public Stealth**), and `resumePattern` (`"wave"`, `"escalate"`, or `"pulse"`, default `"escalate"`). Starts at `resumeIntensity` and `resumePattern` with `edgingCap: true`. When Pulse emits `naiphone:intimacy:event` with `kind: "edge_reached"`, Vibes increments `edgesHit`. While `edgesHit < targetEdges`, Vibes triggers an automatic `tease_cut` to `0` (does **not** set `lastManualStopEpoch`) and waits until `pausedTurnsLeft <= 0` or `nowTs >= pausedUntilTs`, then resumes at `resumeIntensity` and `resumePattern` with `edgingCap: true`. On the final edge (`edgesHit >= targetEdges`): if `finishAfterTarget === false`, Vibes triggers the `tease_cut` to `0` and sets `autoEdge.enabled = false` without resuming. If `finishAfterTarget === true`, Vibes **skips the final cut**, sets `edgingCap = false`, re-sends `setStimulus`, and sets `autoEdge.enabled = false` so the wearer can peak. 1.6.0: `autoEdge.edgeCapBefore` keeps the Edge Cap from before Auto-Edge, and `endAutoEdge` restores it at each other end (toggle, stop, tease cut, final cut, climax).
- **Public Stealth:** reads the wearer's current `audibleRisk` and automatically lowers `intensity` to the highest value that stays below `"audible"` for the current Hook D place and Dressr coverage.
- **Streamr Tip-Vibe:** drives short vibration bursts for viewer tips or goal hits (section 9.3).

**Auto-mode precedence (highest wins):**

1. Adult gate off, **Stop All**, **Disconnect**, battery `0%`, or Bluetooth `outOfRange` → forces `0` and cancels programs, Auto-Edge, and tip bursts.
2. **Overstim Guard** (when `pushThroughRefractory === false`) → on `climax`, forces `0` (`stop`) or `10` (`gentle_hold`). On `overstimulated`, always forces `0`. In both cases, cancels/pauses programs, Auto-Edge, and tip bursts.
3. **Public Stealth** → caps output of manual sliders, timed programs, `escalate`, and tip bursts below `"audible"`.
4. **Auto-Edge pause** → holds `0` until the pause ends (overrides programs and tip bursts).
5. **Streamr Tip-Vibe burst** → temporary override until `tipBurstEndsAtTs`. When the burst ends **while the stream is still live**, restores `restoreIntensity` and `restorePattern`. When the stream ends (`naiphone:stream:clear`), stops at `0` (section 9.3).
6. **Timed Program** → sets step targets (moving the manual slider cancels the active timed program).
7. **Manual / Controller AI**.

## 6. Two-way remote control and synced toys

### 6.1 Four controller modes

| Mode | `controllerId` | Who drives the motor |
| --- | --- | --- |
| **Player controls contact** | `personaId` | Player uses Vibes UI, Messenger Quick Remote Modal, programs, or Auto-Edge. |
| **Contact controls player** | contact ID | An adult contact controls the player's worn device. |
| **Solo** | `wearerId` | The wearer (usually the persona) controls their own device directly. |
| **Streamr Tip-Vibe** | `"stream"` | Active Streamr stream triggers scaled bursts on the wearer's device. |

**How contact control works safely.** Because NAIPhone's Messenger generates replies in Core and broadcasts `naiphone:narrative:passage` after display, Vibes never injects raw bracket markers into Messenger replies. Instead, Vibes updates the toy through three clean paths:

1. **Tier 1 natural-language passage scan:** scans both contact-controller lines and player lines (when `controllerId === personaId`, such as `"I turn it up"` or `"I switch it to pulse"`). Step rules: `"turns it up"` / `"higher"` adds `+20` (starts at `40` if currently `0`, clamped to `powerMax`). `"turns it down"` / `"softer"` subtracts `20` (floor `20`, or `0` on `"all the way down"`). `"hits max"` / `"full power"` sets `powerMax`. `"cuts it off"` / `"turns it off"` sets `0` (`reason: "tease_cut"` if edging cues appear, else `"manual_stop"`). Pattern keywords (`steady`, `wave`, `pulse`, `escalate`, `random`, `burst`) switch `pattern` directly. **Multi-toy targeting:** matches by device `name`, `archetype`, or `zone` if named, otherwise targets the wearer's most recently controlled equipped device (`lastControlledAt`), or all equipped devices on plural cues (`"turns them all off"`). **Locked toy guard:** ignores wearer self-removal cues (`"pulls it out"`, `"takes it off"`) when `lockedById` is set and `lockedById !== wearerId` (only the keyholder or a manual player unlock in Vibes removes a locked device). **Removal in story text (1.2.2):** each person takes off only their own toy. `"She"` is the person whom the text named last, also in `priorText`. Spoken words do not count. For a contact, one of the last three sentences must name a toy, because a contact also takes off a coat. `"pulls the egg out"` counts as well as `"pulls it out"`.
2. **Optional Tier 2 `vibes_controller_turn` (`budgetGenerate`):** registered via `registerLlmInstructions` so the player can edit it. Runs when the effective AI mode (`device.controllerAiOverride` if not `"inherit"`, else `settings.controllerAiMode`) is `"auto"` or via the manual button. Reads the contact's `vibes:style` (`tease`, `strict`, `playful`, `cruel`, `gentle`), the latest exchange, Hook D privacy, and cached Pulse telemetry (`arousalBand`, `composure`, `brakeReasons`). Returns compact JSON: `{ intensity, pattern, edgingCap, action: "set" | "zap" | "tease_cut" | "hold", reason }`. **Validation:** `action: "hold"` leaves current settings unchanged (ignoring `intensity` and `pattern`). Out-of-range `intensity` clamps to `0`..`powerMax`, unknown `pattern` falls back to the current pattern, **Public Stealth** and **Overstim Guard** still apply, and `action: "zap"` enforces all **Quick Zap** preconditions.
3. **Manual "Let contact act now" button:** runs `vibes_controller_turn` once immediately and displays a `notifyBanner` describing the change (for example, `"Mira bumped Rose Mini Egg to 75 (pulse)."`).

**Race and cancellation guard.** Tier 2 runs in a **1-deep latest-only queue per device** and follows `rpc:progress` timeouts (`15 minutes` while `"queued"`, `20 seconds` after `"started"`). When Tier 2 runs in `"auto"` mode and succeeds, it **replaces** Tier 1's controller action for that passage instead of stacking. Every manual slider tap, **Off**, **Tease Cut**, **Stop All**, **Disconnect**, persona switch, adult-toggle off, or newer passage increments `device.controlEpoch`. Manual stops also set `lastManualStopEpoch = controlEpoch`. Any `vibes_controller_turn` result whose captured epoch no longer matches `device.controlEpoch` is discarded immediately so a delayed AI call can never turn a stopped toy back on.

Each contact-controlled or stream-controlled device card on the Remote screen and Quick Remote Modal shows a per-device **Disconnect** button. Tapping **Disconnect** revokes `controllerId` (`null`) on that single device, increments `controlEpoch` and sets `lastManualStopEpoch = controlEpoch`, stops its motor (`intensity = 0`), cancels its programs, Auto-Edge, and tip bursts, and sends `clearStimulus` with `reason: "disconnect"`. The global **Stop All** button stops every device for the active persona and revokes every non-player remote controller (section 3).

### 6.2 Synced and linked twin toys

Any two paired adult devices worn by different adult characters can pair with `syncWithDeviceId` (`twin_sync` is a convenience preset archetype, not a restriction):

- **`mirror` mode (default, physical motor sync):** changing `intensity`, `pattern`, or `edgingCap` on either device mirrors the same values to the partner device via parallel `setStimulus` calls. Each paired device independently clamps mirrored intensity to its own `powerMax`, **Public Stealth**, **Overstim Guard**, `battery`, and `outOfRange`, and never runs while unequipped. Does not create a Pulse sensation link, so non-toy touches never bleed across characters. Works with or without Pulse. **Stop All** stops motors and clears `setStimulus` without deleting `syncWithDeviceId` or `syncConfig`.
- **`haptic_link` mode (opt-in fantasy shared-sensation sync, requires Pulse):** registers a two-way shared sensation link in Pulse through `naiphone:intimacy:setLink`:
  - `linkId`: `"vibes_sync:" + pairId`
  - `source`: `"vibes"`
  - `personaId`: active persona ID
  - `fromId`: primary device `wearerId`
  - `toId`: partner device `wearerId`
  - `direction`: `"two_way"`
  - `transfer`: `"mirror"`
  - `strength`: configurable (`0.5` to `1.5`, default `1.0`)
  - `feel`: `"phantom_touch"`
  - `scope`: always `"genitals_only"` (1.6.0: `"custom"` is gone, because Vibes never sent `scopeZones`)
  - `anatomyMap`: `"converted"` (default, editable)
  - `climaxMode`: `"edge_only"` (default) or `"can_climax"`
  - `knowsSource`: `true`
  - `note`: `"synced haptic toys"`
  - **Anti-double-stimulation rule:** in `haptic_link` mode, Vibes sends `setStimulus` **only** for the actively controlled device, never mirroring a second `setStimulus` to the partner device. Pulse propagates the sensation one hop across the link (`docs/pulse-spec.md` section 5.2). Vibes sends `naiphone:intimacy:clearLink` when unlinked, unequipped, or unregistered.
  - **Pulse-offline fallback:** if `syncMode === "haptic_link"` and `pulseConnected` flips to `false`, Vibes automatically falls back to `mirror` motor sync and shows a `"Haptic link paused — mirroring motors (Pulse offline)"` chip. When Pulse reconnects, Vibes drops the mirrored partner stimulus and re-asserts `naiphone:intimacy:setLink` from `device.syncConfig`.

## 7. Pulse integration (`naiphone:intimacy:*`)

Vibes implements every remote-controller contract defined in `docs/pulse-spec.md` sections 4.1, 5.1, 5.2, and 10.1.

### 7.1 Discovery, re-assertion, and disconnect fallback

- Vibes listens for `naiphone:intimacy:ready` (`{ providerId: "pulse", apiVersion }`), sets `pulseConnected = true`, and re-asserts `setStimulus`, `setModifier`, and `setLink` for all active devices of the current persona (matching Pulse's orphan-clear rule in `docs/pulse-spec.md` section 10.1).
- On startup, on `app:open`, and after `naiphone:intimacy:ready`, Vibes sends `naiphone:intimacy:query` with active wearer IDs.
- If `naiphone:intimacy:query` times out (`1500 ms`) or `settings.integrations.pulse === false`, Vibes sets `pulseConnected = false` and switches cleanly to standalone context mode (and `mirror` fallback for any `haptic_link` pair) until Pulse replies again.
- From `naiphone:intimacy:result` and ongoing `naiphone:intimacy:pushSnapshot` broadcasts, Vibes caches:
  - live state: `arousal`, `arousalBand`, `composure`, `sensitivity`, `overstimulated`, `focusBrake`, `riskBrake`, `brakeReasons`, `privacy`, `inRefractory`, `inAfterglow`, `sceneClimaxCount`.
  - `profileSummary`: `toyResponse` (`weak` / `normal` / `strong` / `overwhelming`), `hasOrgasmLock`, `hasNoPleasure`, `riskThrill`, and `erogenousZones`.
  - `pulseMutedThreads`: from `result.mutedThreadIds` (refreshed on `app:open` and `naiphone:intimacy:ready`, and at once when Pulse 1.1.4 sends a `result` without a `requestId` after a mute or unmute).

### 7.2 Sending stimuli (`setStimulus` / `clearStimulus`)

Whenever an equipped, paired device runs (`intensity > 0`) for an adult wearer while Pulse is connected, Vibes sends `naiphone:intimacy:setStimulus`:

```json
{
  "stimulusId": "vibes:dev_rose_egg",
  "source": "vibes",
  "characterId": "char_mira",
  "personaId": "persona_alex",
  "controllerId": "persona_alex",
  "intensity": 65,
  "pattern": "pulse",
  "audibleRisk": "quiet",
  "edgingCap": true,
  "label": "remote egg pulsing medium-high (controlled by Alex, quiet buzz, edge cap)",
  "ttlMinutes": 180
}
```

Rules for `setStimulus`:

- Omit `controllerId` when `device.controllerId` is `"stream"` or `null` (describe it in `label` instead).
- `label` is plain words only (never raw numbers, at most 110 characters). Pulse merges `label` directly into its dynamic `reply_note` block. Include the controller's name when `knowsController === true`, or `"unknown controller"` when `knowsController === false`.
- `ttlMinutes` defaults to `240` (or the estimated minutes until battery hits `0%`, whichever is shorter). Vibes stores `stimulusExpiresAtTs` and sends a TTL heartbeat refresh before expiry (section 4.4).
- Vibes sends `naiphone:intimacy:clearStimulus` (`{ stimulusId, source: "vibes", characterId, personaId, reason }`) with an exact non-tease reason for every non-tease stop: `manual_stop` (**Stop All**), `disconnect` (**Disconnect**), `battery_dead`, `out_of_range`, `persona_switch`, `time_skip`, `adult_off`, `stream_ended`, `overstimulated`, `climax`, `unequip`, `undo`, or `unregister`. Vibes sends `reason: "tease_cut"` **only** for intentional **Tease Cut** taps and **Auto-Edge** cuts, so accidental stops at `edge` never spike sensitivity or unresolved tension in Pulse.

### 7.3 Discrete events and optional modifiers

- **Discrete events (`applyEvent`):** Vibes sends `naiphone:intimacy:applyEvent` with a unique `eventId` stored in `pendingPulseEvents` (for undo attachment, section 9.5):
  - **Quick Zap:** `event: "excitation_delta"`, `delta` (`8` to `18`), `composureDelta` (`-8` to `-22`), `reason: "remote zap"`.
  - **Tease Cut near brink (`70` to `84`):** after the live `naiphone:intimacy:query` check (section 5.2), `event: "tease_cut"`, `reason: "remote cut"`. (At `85` to `99`, `clearStimulus` with `reason: "tease_cut"` already triggers `tease_cut` inside Pulse. Since 1.2.3 this message has an `eventId` for the undo.)
  - **Undo:** `event: "revert"`, `eventId` and `characterId` for each event in the undone entry's `pulseEvents`. Pulse ignores an event without a `characterId`.
- **Optional modifiers (`setModifier` / `clearModifier`):**
  - When `device.chastityLockModifier === true` and the device is locked (`lockedById` set), Vibes sends `setModifier` with `modifierId: "vibes_lock:" + deviceId`, `traitsAdd: ["orgasm_lock"]`, and `note: "vibrating chastity lock"`.
  - When `device.warmingGelUntilTs` is active (`> nowTs`), Vibes sends `setModifier` with `modifierId: "vibes_gel:" + deviceId`, `scaleMods: { toyResponse: 1.25 }`, `note: "warming gel"`, and `ttlMinutes: Math.max(1, warmingGelUntilTs - nowTs)`.
  - Vibes tracks active IDs in `device.activeModifierIds` and calls `clearModifier` when unlocked, expired, unequipped, or unregistered.

### 7.4 Reacting to Pulse events (`naiphone:intimacy:event`)

Because `naiphone:intimacy:event` carries `characterId` and no `deviceId`, Vibes defines the **primary active device** for a wearer as the equipped running device with the highest `intensity` (tie-break: latest `lastControlledAt`).

| Pulse event `kind` | Vibes reaction |
| --- | --- |
| `edge_reached` | Triggers **Auto-Edge** `tease_cut` on every equipped running device on that `characterId` with `autoEdge.enabled === true` (incrementing each device's `edgesHit`), and increments `sessionEdges` once on the primary active device. |
| `climax` | Applies **Overstim Guard** (`0` or `10` in `gentle_hold`, canceling/pausing active programs, Auto-Edge, and tip bursts) to every equipped running device on that `characterId` with `pushThroughRefractory === false`. Increments `sessionClimaxes` once on the primary active device. |
| `overstimulated` | Stops every equipped running device (`0`, canceling/pausing active programs, Auto-Edge, and tip bursts) on that `characterId` with `pushThroughRefractory === false`, and shows an `"Overstimulated — stopped"` badge. |
| `brake_surge` | Refreshes `audibleRisk` on all equipped devices for that `characterId` and surfaces a brief `"Tension broke"` indicator in the Quick Modal. |
| `cooled_down` | Resets active **Auto-Edge** pause counters and refreshes live badges on all equipped devices for that `characterId`. |

### 7.5 Anti-duplication and ownership rules

When Pulse is connected, Vibes obeys four strict rules:

1. **No double scaling:** Vibes sends the raw device `intensity` (`0` to `100`). Vibes never pre-multiplies `intensity` by `profileSummary.toyResponse` or `remote_sensitive`, because Pulse applies those scales internally.
2. **No competing stimulus context:** Vibes never emits a stimulus description block for a wearer that Pulse already tracks, because Pulse merges `setStimulus.label` into its own dynamic `reply_note`.
3. **No Needr double-counting:** Vibes never sends `naiphone:needs:applyEvent` while Pulse is connected. Pulse owns Needr forwarding.
4. **Badges only for profile hints:** Vibes displays `profileSummary.toyResponse`, `hasOrgasmLock`, and `hasNoPleasure` as compact UI chips so the player understands why a device lands harder, stays locked at `edge`, or produces no pleasure.

## 8. Context output (Pulse-connected, standalone, and 9.1.11 fallback)

Vibes uses Host API `1.13` `app:set-context` with `slot: "vibes_live"`, `target: "both"`, and `chatPlacement: "reply_note"`. Because the host ignores `body` whenever `threadSections` is present on API `1.13`, Vibes sends **both**:

- `threadSections: [{ threadId, body }]` for Messenger, Roleplay, and Location Chat threads (scoped per `threadId` so remote play never leaks into unrelated chats).
- `sections: [{ characterId, body }]` for the main story (one section per adult wearer or contact controller, injected only while that character is in the story scene).
- `body`: flat combined fallback text only for hosts older than API `1.9`.
- Never put remote cues in `sharedBody` (leave it empty `""`), because `sharedBody` goes into every chat thread.

**Silent rule.** Vibes emits zero tokens for any chat or scene where no device is equipped and no contact holds an active remote.

### 8.1 Pulse-connected mode (~25 to 45 tokens when needed)

When Pulse is connected, Pulse already owns the wearer's live stimulus line. If a thread is in `pulseMutedThreads` and **not** in Vibes's own `mutedThreads`, Pulse emits nothing for that thread, so Vibes automatically emits its standalone wearer stimulus block (section 8.2) for that thread instead. Otherwise, Vibes emits context in only two cases (with strict precedence so the same device never prints twice in one thread):

- **Contact holds the remote (takes precedence):** a contact holds `controllerId` for the persona's device, so the contact's chat AI knows it holds the remote and what the toy is doing right now (including `"currently off"` when `intensity === 0`). Vibes determines `inPerson` from the latest `naiphone:narrative:passage` for that `threadId` (falling back to Hook D co-location via `getEffectiveLocation` sharing `locationId`, with Location Chat and main story `sections` always treated as in-person). When `inPerson === false` (remote texting from afar), Vibes omits audible room cues (`"quiet buzz"`) that the remote controller cannot hear:
  - Apart: `"[ Remote control: You control Alex's wearable egg. Current setting: medium-high pulse, edge cap on. ]"`
  - In person: `"[ Remote control: You control Alex's wearable egg. Current setting: medium-high pulse, edge cap on (quiet buzz nearby). ]"`
- **Equipped but off (anticipation):** for any worn device at `intensity === 0` that is **not** already covered by a contact-controller note in that thread (for example, `"Mira is wearing a paired remote egg (currently off, battery normal)."`). **1.2.1:** a chat does not get the player's device, on or off, while its contacts are in another place, unless one of them holds the remote. The places from Hook D decide. If they are unknown, `inPerson` of the last passage decides. This rule also applies in standalone mode and in a chat that is muted in Pulse. Location Chat and the main story keep the note.

### 8.2 Standalone mode (Pulse absent, ~55 to 85 tokens per wearer)

When Pulse is not installed, Vibes emits a compact plain-word block that includes the device, controller, setting, noise risk, relevant `## vibes:` tags (`wear_attitude`, `public_play`, `reaction`, `note`), and the agency rule:

```
[ Remote device: Mira (worn) ]
Device: Rose Mini Egg (internal, hidden under clothing). Controlled by Alex.
Setting: strong insistent pulse, edge cap on (quiet buzz; others nearby).
Style: enjoys wearing, flustered reactions, loves slow escalations and sudden pauses.
Limits: public removal, pain.
Note: Physical sensation and distraction never override consent, limits, or free will.
```

Additional conditional lines in standalone mode: when `sessions[deviceId].pendingZap` is `true`, Vibes appends `Event: just hit with a sudden sharp zap.` When `settings.batterySim === true` and `battery <= 15%`, Vibes adds `(battery blinking low)` to the `Device:` line.

### 8.3 Fallback on stock NAIPhone 9.1.11 (API 1.12)

If Vibes runs on an older host without API `1.13`, Vibes continues running without error:

- It sends active standalone or remote-holder notes to the main story using existing `app:set-context` (`sections` and `body`, leaving `sharedBody` empty `""`).
- It displays a status line: `"Main story context active; chat context, status bar button, and full undo require NAIPhone API 1.13."`
- It provides a **Copy remote note** box for pasting into NAIPhone's built-in Director Whisper or Scene Card.

## 9. Cross-app integrations and undo safety

| App / Hook | Direction | Behavior |
| --- | --- | --- |
| Pulse (`naiphone:intimacy:*`) | Two-way | Sends `setStimulus`, `clearStimulus`, `applyEvent`, `setModifier`, `setLink`. Reads `ready`, `result`, `pushSnapshot`, `event`. Yields stimulus context and Needr forwarding. |
| Hook A (Dressr) | Read + optional write | Checks concealment, underwear state (for `panty`), and chastity keywords. Concealed toys never call `addItem`. Optional `addItem`/`removeItem` applies only to exposed or lockable toys (`wand`, `chastity_vibe`, or exposed `plug`). |
| Hook B (Clock) | Read + events | Subscribes to `naiphone:clock:tick` and compares `currTimestamp` to stored `lastClockTs` for battery drain, charging, TTL heartbeat refresh, timed program steps, backward rollbacks, and forward-jump shutoff. |
| Hook D (Mapr) | Read + events | Subscribes to `naiphone:location:invalidated`, then calls `getEffectiveLocation` (`appId: "vibes"`, `allowLiveQuery: false`) for privacy, ambient noise masking, and Bluetooth range. |
| Streamr | Read (direct intercept) | Intercepts `naiphone:stream:pushState` and `naiphone:stream:clear` before standard client filtering for automatic Tip-Vibe mode (see section 9.3). Yields live arousal ownership to Streamr. |
| Chastity badge | Read via Hook A keywords | Detects chastity keywords in Hook A outfit/wardrobe to show a chastity badge (no structured keyholder field exists). Exposes `naiphone:vibes:*` for future commands. |
| Needr | Silent when Pulse on | Never forwards to Needr when Pulse is connected. |
| Deleted contacts | Cleanup | On each context refresh, calls `getContacts({ includeHidden: true })`, prunes IDs with `inContacts: false` or not in the list (excluding persona IDs), and clears matching stimuli. |
| Other apps (`naiphone:vibes:*`) | Two-way bus | Lets Streamr or other apps query paired devices or send gated commands with `commandAck` (section 10.2). |

### 9.1 Hook A (Dressr)

- **No Hook A writes for concealed toys:** both Dressr and Core replace an empty `v5Tags` with the item name, which causes generated Camera and Messenger images to draw hidden vibrators over clothing. Concealed archetypes (`egg`, `panty`, `wearable_dual`, `ring`, `nipple`, `twin_sync`) therefore never call `addItem` and stay strictly in Vibes context and Pulse `setStimulus.label` (while still reading Hook A coverage, underwear, and chastity state).
- **Optional outfit/lock sync (`hookAEnabled: true`):** available only for intentionally exposed or lockable toys (`wand`, `chastity_vibe`, or an explicitly exposed `plug`). The UI warns that enabling Hook A sync adds the item's `v5Tags` (or item name) to outfits and images. Equipping sends `naiphone:outfit:addItem` (`action: "wear"`, `slot: "accessory"`, `tier: "intimate"`, Dressr 1.4.0 multi-accessory support).
- **Core `narrative_sync` fallback and removal:** whenever `addItem` replies `ok: true` — **including when `fallback: true`** (Core placed the item on its own `narrative_sync` layer because no closet app answered) — Vibes sets `inOutfitApp: true` (and `outfitFallback: fallback === true`). On unequip, Vibes **always** sends `removeItem` (`removeOutfitItem`) so the piece clears from Dressr **or** Core's `narrative_sync` layer. Only when `addItem` returns `ok: false` or `blockedBy` does Vibes set `inOutfitApp: false` and show a one-line notice.
- **Changes to a worn toy (1.5.3):** `outfitItemName` holds the name that the outfit has for the toy. When Save or Load changes the name, the keyholder or `hookAEnabled` of a worn toy, `refreshWornOutfitItem` removes the item with the old values and adds it with the new values.
- **Lockable devices:** `plug` and `chastity_vibe` can pass `lock: true` with `keyholderId: lockedById`. Unlock-and-remove uses `removeItem` with `byCharacterId: lockedById` via Core. Unlock-only sends `naiphone:outfit:lockItem` (`locked: false`, `byCharacterId`) directly to Dressr (because Core does not relay `lockItem`).
- **Underwear fit (`panty`):** Vibes reads `queryCoverage` and `naiphone:outfit:coverageUpdated` (ignoring `isBaseline: true`). It warns when `underlayers.bottom` is `"missing"` or `"exempt"` (ignoring `"locked"` and `"unknown"`). If `settings.pantyAutoUnequip` is `true`, stripping underwear mid-scene unequips and stops the `panty` device automatically. Otherwise Vibes warns only.

### 9.2 Hook D (Mapr)

- On `naiphone:location:invalidated` (and before every `setStimulus` update), Vibes reads `getEffectiveLocation` (`appId: "vibes"`, `allowLiveQuery: false`).
- Uses Mapr's `placeCategory` IDs plus `locationName`/`areaName` keyword checks to compute ambient noise masking for `audibleRisk` (section 4.3).
- Uses `locationId` to enforce optional `connectionMode: "bluetooth"` co-location range (section 4.5).

### 9.3 Streamr (Tip-Vibe mode)

- **Client intercept (no Streamr or Core change needed):** Streamr already broadcasts `naiphone:stream:pushState` and `naiphone:stream:clear` via `api.v1.messaging.broadcast` (carrying `targetScriptId: hostScriptId` and `appId: "streamr"`). Vibes's own message handler intercepts `naiphone:stream:pushState` and `naiphone:stream:clear` **before** the standard client's `targetScriptId` and `appId` filters, so automatic Tip-Vibe listening works with zero changes to Streamr or Core. Manual **Small tip**, **Big tip**, and **Goal burst** buttons also work at any time.
- **Deduplication, stream reset, and thresholds:** when `pushState.streamId` differs from `streamState.lastStreamId`, Vibes resets `seenTipKeys = []`, `lastGoalCredits = 0`, and `lastStreamId = pushState.streamId` so a new stream always detects its own goal. Automatic bursts target only equipped paired devices with `controllerId === "stream"` where `wearerId === pushState.streamerId` (or `wearerId` is in `pushState.guestIds`). Vibes reads `recentTips` (Streamr 1.45.1, key `id:<id>`). With an older Streamr it reads the superchats in `recentChat` (key `authorName|amount|text`), which can miss a tip. It keeps the last 20 keys in `streamState.seenTipKeys`, also when no toy has the stream as its remote, and triggers the highest `tipTiers` entry where `amount >= minCredits`. Goal completion uses its own separate `goalBurst` config (`{ intensity, pattern, durationMinutes }`), triggered only when `goal.currentCredits >= goal.targetCredits` and `streamState.lastGoalCredits < goal.targetCredits` (or via the manual **Goal burst** button), never mixed into `tipTiers`.
- **Burst end vs. stream end:** when a single tip or goal burst ends (`nowTs >= tipBurstEndsAtTs`) **while the stream is still live**, Vibes restores `restoreIntensity` and `restorePattern`. While Streamr broadcasts `mood`, Streamr owns live arousal and composure during the stream. When the **stream ends** (`naiphone:stream:clear`), Vibes exits Tip-Vibe mode completely, sets `intensity = 0`, clears `tipBurstEndsAtTs`, `restoreIntensity`, and `restorePattern`, and sends `clearStimulus` (`reason: "stream_ended"`).

### 9.4 Chastity detection

Hook A's `getWardrobe` and `CharacterCoverageSnapshot` do not expose structured `locked` or `keyholderId` fields (Dressr writes `"(locked on, <Name> has the key)"` only in its own story context, not in `effectiveProse`). Vibes therefore detects chastity items by keyword from Hook A outfit/wardrobe solely to display a chastity badge on the persona. The player always picks the controller contact manually (with `naiphone:vibes:command` available for a direct integration later).

### 9.5 Passage scanning and split branch-safe undo

Vibes listens to `naiphone:narrative:passage` and `naiphone:thread:messagesRemoved`. Undo storage is split so an undo never deletes the data needed to roll back:

- **Pending manual events:** UI **Quick Zap** and near-brink **Tease Cut** taps push `{ eventId, wearerId, deviceId, atTs }` onto `personas[personaId].pendingPulseEvents`. The next recorded `appliedStory` or `appliedChat` entry consumes them into `pulseEvents`, dropping unclaimed entries older than `15` minutes. A chat takes only entries whose `wearerId` participates (`characterIds`, `memberIds`, or persona). A story passage takes all of them (1.2.2), because the host sends no character list with story text. In a chat the entry goes to the reply, also when the reply changes no toy (1.2.2). A Redo or Swipe puts the events back for the new reply.
- **Story passages:** `api.v1.historyStorage["vibes_passages_v1"]` stores only the last 60 story-passage hashes (`string[]`). `api.v1.storyStorage["vibes_state_v1"].appliedStory` stores the corresponding `{ personaId, hash, atTs, pulseEvents, deltas }` records (each delta includes `deviceEpoch`). On each story passage, `app:open`, Quick Remote Modal and NovelAI Undo (`onHistoryNavigated`), any entry newer than the last hash still present in `vibes_passages_v1` (and missing from it) was undone.
- **Chat batches:** `storyStorage.appliedChat` stores the last 40 `{ seq, personaId, threadId, msgIds, atTs, pulseEvents, deltas }` records. Since 1.0.1 there is one record for each message (`messages` in the passage), so a Redo of the reply keeps the player's own cue. `seq` (counter `undoSeq`) orders story and chat records, so an undo keeps the effect of a later change. After a Swipe, Vibes asks `getRecentThreadMessages` for the new text. During a Redo or Swipe, `naiphone:thread:replyRewrite` makes Vibes push its context without the old reply. When the host broadcasts `naiphone:thread:messagesRemoved`, Vibes rolls back matching entries strictly inside `personas[entry.personaId]`.
- **Safe rollback (never restarts stopped or inactive-persona toys):** on rollback, Vibes always rolls back battery, counters, clears `sessions[deviceId].pendingZap`, and sends Pulse `applyEvent` (`event: "revert"`) for every event in `pulseEvents`. However, Vibes **never raises intensity after a manual stop** (`device.lastManualStopEpoch > delta.deviceEpoch`) and **never raises intensity or sends `setStimulus` for an inactive persona** (`entry.personaId !== activePersonaId`). Vibes re-sends `setStimulus` only when `entry.personaId === activePersonaId`, no manual stop happened since `delta.deviceEpoch`, and the rolled-back `intensity > 0`. Otherwise it leaves `intensity = 0` and sends `clearStimulus` (`reason: "undo"`) if a stimulus was active.

## 10. Character tags, `<<<VIBES_DATA>>>`, and `naiphone:vibes:*` bus

### 10.1 Lorebook tags (`## vibes:`)

Vibes reads `vibes:` words on `##` comment lines in each character's lorebook entry, matching the convention of Mapr, Dressr, Needr, and Pulse.

```
## vibes:owns=egg,plug vibes:style=tease vibes:wear_attitude=enjoys
## vibes:public_play=thrill vibes:reaction=flustered vibes:note=loves_slow_escalations
```

| Tag | Values | Default | How Vibes uses it |
| --- | --- | --- | --- |
| `owns` | Comma-separated archetypes from section 4.1 | empty | Shown as quick-add chips in **Devices & Pairing** (never auto-equipped) |
| `style` | `tease`, `strict`, `playful`, `cruel`, `gentle` | `tease` | Passed to `vibes_controller_turn` when this contact holds the remote |
| `wear_attitude` | `enjoys`, `neutral`, `shy`, `reluctant` | `neutral` | Included in standalone context and worn-but-off cues |
| `public_play` | `thrill`, `cautious`, `avoids` | `cautious` | Included in standalone context and **Public Stealth** default warning. Flags a conflict warning in UI if opposite Pulse's `profileSummary.riskThrill` (falls back to reading `## pulse:risk_thrill=` from the lorebook when Pulse is absent) |
| `reaction` | `quiet`, `flustered`, `composed`, `vocal` | `flustered` | Included in standalone context (Pulse owns reactions when connected) |
| `limits` | Up to 6 comma-separated hard limits (`_` for spaces, ignores `none`, `n/a`, `-`) | empty | Checked by the contact consent step (section 3) and emitted in standalone context (section 8.2) |
| `note` | Short flavor note, up to 120 chars (`_` for spaces) | empty | Appended to standalone context and `vibes_controller_turn` |

In-app edits always override lorebook tags.

### 10.2 Cross-app Vibes bus (`naiphone:vibes:*`)

Other external apps (such as Streamr) can query paired toys or request safe actions over `naiphone:vibes:*`:

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:vibes:ready` | Vibes → all | `{ providerId: "vibes", apiVersion: "1.0" }` at startup |
| `naiphone:vibes:query` | any app → Vibes | `{ requestId, personaId?, wearerIds? }` |
| `naiphone:vibes:result` | Vibes → caller | `{ requestId, devices }` (adult-gated state: `deviceId`, `name`, `archetype`, `wearerId`, `equipped`, `paired`, `intensity`, `pattern`, `audibleRisk`, `edgingCap`, `battery`, `controllerId`) |
| `naiphone:vibes:command` | any app → Vibes | `{ requestId?, source, personaId?, controllerId?, action: "set" \| "stop" \| "zap" \| "tease_cut", deviceId? \| wearerId, intensity?, pattern?, edgingCap?, ttlMinutes? }` |
| `naiphone:vibes:commandAck` | Vibes → caller | `{ requestId, ok, affectedIds?, error? }` |

Rules for `naiphone:vibes:command`:

- **Authorization:** `action: "stop"` is always allowed. For `"set"`, `"zap"`, and `"tease_cut"`, Vibes requires `settings.allowExternalCommands === true` and either (a) `command.controllerId` matches `device.controllerId` (for example, a contact ID or `"stream"`), or (b) `device.controllerId === null` (unassigned device). When `settings.allowExternalCommands` is `false`, non-stop commands return `ok: false, error: "External commands disabled"`.
- **`set` and `stop` semantics:** `action: "set"` with `intensity: 0` behaves as `"stop"` (`reason: "external_stop"`). Omitting `intensity` on `"set"` preserves the current intensity and updates only supplied `pattern` or `edgingCap`. External `"stop"` clears `commandStopAtTs` and stops the motor without setting `lastManualStopEpoch`.
- **Multi-device resolution:** when `wearerId` is sent without `deviceId` and multiple devices are equipped, `"stop"` stops all equipped devices on that wearer, while `"set"`, `"zap"`, and `"tease_cut"` target the most recently controlled equipped device (`lastControlledAt`).
- **Auto-stop TTL:** when `ttlMinutes` is supplied, Vibes stores `sessions[deviceId].commandStopAtTs = nowTs + ttlMinutes` and stops the device automatically on Hook B tick when reached.
- Vibes enforces the 3-check adult gate, `powerMax`, **Stop All** priority, and **Overstim Guard** on every command.

### 10.3 Lorebook data format (`<<<VIBES_DATA>>>`)

The guide for players, with all fields and values, is `apps/vibes/Vibes-Lorebook-Data-Format.md`. Change both files together.

Matches NAIPhone's standard `## APP IGNORE` INI-style lorebook format (`docs/naiphone-lorebook-data.md`). Records match by `lorebook_id` first and fall back to case-insensitive name, using `__PROTAGONIST__` for the player persona so exports move cleanly between stories. 1.5.1: toys and custom programs match by `device_id` / `program_id` first, then by name and wearer, then by name. One section of an entry never writes over the record of another section. A worn toy whose wearer or zone changes on Load comes off and needs a new Equip with its consent step. 1.6.0: `[SETTINGS]` also has `story_context`, `chat_context`, `chat_status_bar_button` and `integrations` (a list, or `none`). Load changes the app switches with `setIntegration`, as the Settings screen does. Lorebook Save/Load arrives in Vibes `1.1.0` (Phase 3) and stays manual (matching Pulse `1.1.0`).

## 11. Generic host dependency (API 1.13)

Vibes requires zero new main-script changes beyond the generic Host API `1.13` items already specified in `docs/pulse-spec.md` section 11:

1. `app:set-context` slots (`slot`), `target: "story" | "chat" | "both"`, `chatPlacement: "system" | "reply_note"`, and `threadSections` (with `app:unregister` deleting all slots owned by `appId`).
2. Enriched `naiphone:narrative:passage` (with `msgIds`, `contactId`, `threadId`, `isGroup`, live `memberIds`, and `inPerson`) and `naiphone:thread:messagesRemoved`.
3. Read-boundary `enable_adult_content` gating, `host:adult-changed` broadcast on flip, and multi-partner underage gating on both chat and story blocks.
4. `app:set-chat-button` (with `params` and `"deep_link"`), used for the optional `📳` Messenger Quick Remote Modal.
5. `app:set-character-visual-tags` (optional phase 4 only).

## 12. Screens

- **Lock screen (persona fails `isAdult`):** shows `"Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Vibes."`
- **Remote (home):** active paired device cards with wearer badge, live intensity slider, preset buttons (`Off`, `Tease`, `Low`, `Med`, `High`, `Max`), pattern selector (`steady`, `pulse`, `wave`, `random`, `escalate`, `burst`), tactical buttons (**Zap**, **Tease Cut**, **Edge Cap**), compact Pulse telemetry bar (when connected: `arousalBand`, `composure`, `toyResponse`, `orgasm_lock`, `no_pleasure`, and active brake chips), battery icon, `audibleRisk` pill (`silent` / `quiet` / `audible`), controller chip (with **Let contact act now** and per-device **Disconnect** when a contact or stream holds control), and an always-visible global **Stop All** button (1.4.1: gray while no toy runs and nobody else holds a remote). 1.5.0:
  - Only the holder of the remote changes a toy. While `controllerId` is a contact or `stream`, the card controls are disabled, a line names the holder, and **Take remote** comes first. A `null` holder is free: the first control action sets `controllerId` to the player (`pickUpFreeRemote`), so Stop All and Disconnect lock no card.
  - A worn toy with `paired: false` shows as a short card with **Link to app**, in the Remote and in the Quick Remote.
  - With more than one worn toy, a card shows the slider and presets only, and **More** (`dev_card_more`, per toy) shows the patterns and actions. Cards are grouped by wearer, the player first.
  - 1.6.0: a card says why the toy cannot run (`The battery is empty.`, or `apartText` for Bluetooth out of range), and shows **Charge** at 15% or less. A change by hand that Stealth lowers gives a notice, and the badge shows the limit (`Stealth: 44% at most`). **Stop All** is gray while `nothingToStop`.
  - 1.6.0: `handleClockTick` draws an open Remote, Toys or Modes screen again when the phone time moved, with `renderAppIfIdle`.
  - **? Help** (`remote_help`) explains the presets, patterns, Zap, Tease Cut, Edge Cap, Stealth, Noise and Take remote.
  - A manual preset or slider change during a program sets a notice that the program stopped. Tease Cut names a stopped program or Auto-Edge.
- **In-chat Quick Remote Modal:** opened by tapping the optional `📳` Messenger status bar button when set to **Quick modal**. Shows multi-wearer switcher tabs in group chats and Location Chat, an empty state with **"+ Equip / Pair toy for <Name>"** when no toy is worn, compact controls (presets, patterns, **Zap**, **Tease Cut**, **Edge Cap**, per-device **Disconnect**, and global **Stop All**), chips that put a toy of the chosen wearer or of the player on the wearer (1.2.0, with the usual consent check), a **Mute Vibes for this chat** toggle, and **Open full Vibes app ›**. 1.5.0: each wearer tab shows the highest intensity of that person's toys (or `off`), a large group uses the people picker (below), and the labels are **Auto-send**, **Pause Vibes here** and **Message for the chat**. 1.4.1: the waiting roleplay message has one part per toy for intensity and pattern, which describes the end state from the intensity before the first change. 1.6.0: the message waits for its chat (`waitingModalRp` per thread) when the player opens the app or another chat. `restoreModalRp` drops it with a notice when a toy in it changed since (`toySig`). Close by the app, Send and Discard clear it.
- **Toys** (tab id `devices`; called Devices & Pairing before 1.5.0): add, edit, delete, pair/unpair, equip/unequip, charge, or swap devices. Shows quick-add chips from `## vibes:owns`. **New Device** offers the toys of the chosen wearer and the toys of the player (1.2.0): toys by owner (a worn toy names its wearer, a locked worn toy is no option), and `owns` types with no toy yet. Edit archetype, zone, wearer, controller mode, `knowsController`, `controllerAiOverride`, `powerMax`, `noiseProfile`, `batteryDrainPerHour`, `connectionMode` (`wifi` / `bluetooth`), `syncWithDeviceId` / `syncMode` (`mirror` / `haptic_link`), `hookAEnabled` (exposed/lockable toys only, warns that it adds tags/name to outfits and images), `pushThroughRefractory`, `chastityLockModifier` (1.4.1: shown and saved only for `plug` and `chastity_vibe`, as are the keyholder choices), **Warming gel** timer toggle (default `60` phone minutes, editable `15` to `120`), and lockable keyholder. 1.4.1: the form marks the Devices tab and has **‹ Back**. The remote list shows the player, the wearer, the current holder, Stream and Nobody, and **Someone else ▸** opens the full list. The labels use plain words, without internal names such as Hook A or `orgasm_lock`. 1.5.0:
  - A new toy gets the short name of its type (`TOY_SHORT_NAME`), with a number when another toy has that name. The name follows a type change while the field still shows the given name. A new toy never takes the name of another toy.
  - **Stream tips** shows as a holder only while `integrations.streamr` is on (or the toy already has it).
  - **People picker:** with more than 6 people (3 for the remote holder), a list of people shows the chosen and likely people (at most 5) and **All N ▸**, which opens a scroll list in name order (`picker_toggle`, per list key). This list form is used for the wearer, the remote holder, the keyholder, the Profiles contacts and the Quick Remote tabs.
  - 1.5.3: the host writes `initialValue` back into numbers and checkboxes at each redraw. So `keepOpenForms` stores the drafts of an open form at the start of each action, and background code redraws with `renderAppIfIdle`, which skips an open toy form and the open editors in Modes.
  - 1.6.0: `alignRows` gives each row `justifyContent: "flex-start"`, and `txt` has no margin, because NovelAI spreads rows and adds margins to texts.
  - 1.6.0: a tab change parks a changed toy form (`toyFormParked`), and **Continue** (`dev_continue`) on the Toys tab opens it again. **‹ Back** and **Cancel** (`dropForm: true`), Save, a new form and a persona switch drop it.
  - 1.6.0: a quick-add chip shows only while its owner has no toy of that type. `hiddenContactsNote` gives the number of contacts without an adult age, with no names.
  - 1.5.3: a delete or load question closes at every other action and at `app:open`. A notice from a tap is cleared at `app:open`. A notice that the player did not see yet (`keepNotice`) stays until one draw while Vibes is on the screen.
  - 1.5.3: a deleted keyholder opens the lock, and a deleted toy leaves no sync partner, stimulus or modifier.
- **Profiles:** view and edit per-contact `profiles[contactId].overrides` (`owns`, `style`, `wearAttitude`, `publicPlay`, `reaction`, `limits`, `note`), and view `risk_thrill` conflict warnings. 1.4.1: unsaved changes stay in memory per contact (`profileDrafts`) when the player opens another contact or tab, marked with •, until **Save profile** or **Discard changes**. 1.5.0: the **Default** button names the value it gives (lorebook, else the built-in default), and the field headings use plain words. 1.6.0: lines show the lorebook limits and note, a save says which text does not fit (6 limits, 120 characters), and Enter saves (`submitActionId`).
- **Modes:** 1.5.2: only worn, linked toys can be chosen, and the holder rule of the Remote cards applies (`heldBySomeoneElse`), except for Stop and Disable Auto-Edge. Delete of a program stops the toys that run it, and a change starts it again from step 1. Pick or edit step programs (`Slow Warmup`, `Edge & Drop`, `Public Tease`, `Merciless`, or custom, with `repeat` toggle), configure **Auto-Edge** (`pauseMode`, `pauseValue`, `resumeIntensity`, `resumePattern`, `targetEdges`, `finishAfterTarget` — shows `"Requires Pulse"` when Pulse is absent), toggle **Public Stealth**, and see **Streamr Tip-Vibe** superchat `tipTiers` (`minCredits` thresholds, edited only in the `[TIP_TIERS]` data block) and edit the separate `goalBurst` config. 1.4.1: the stream tip section is closed until the player opens it, a toy has `controllerId === "stream"`, or the goal burst editor is open. `finishAfterTarget` and `pauseMode` are two-choice rows. **Load from Lorebook** asks before it writes the data.
- **Settings:**
  - **Contact consent check:** on / off (default `on`).
  - **Battery simulation:** on / off (default `on`).
  - **Overstim Guard:** on / off (default `on`, `overstimHoldMode`: `stop` / `gentle_hold` at intensity `10` on `climax`. `overstimulated` always stops at `0`).
  - **AI contact controller (`vibes_controller_turn`):** `Off` / `Manual button only` / `Auto per exchange` (default `Manual button only`).
  - **Allow external `naiphone:vibes:command`:** on / off (default `on`).
  - **Auto-unequip `panty` when underwear removed:** on / off (default `off`, warn-only).
  - **Messenger status bar button:** `Off` / `Quick modal` / `Open Vibes` (default `Off`, matching Pulse).
  - **Integration switches:** Pulse, Dressr, Mapr, Streamr (all default `on`).
  - **Story / chat context switches** (default `on`) and a collapsible **Preview context** panel. 1.6.0: `contextPreview` shows one text for each story and chat section, and the true reason when it is empty.
  - **Lorebook Save/Load** (`<<<VIBES_DATA>>>`).

## 13. Storage shape and `<<<VIBES_DATA>>>` example

```ts
// api.v1.storyStorage["vibes_state_v1"]
{
  schemaVersion: 2,
  clockMode: "phone" | "real",
  lastClockTs: number | null,                  // last seen Hook B currTimestamp (detects sync rollbacks)
  settings: {
    consentCheck: true,
    batterySim: true,
    overstimGuard: true,
    overstimHoldMode: "stop" | "gentle_hold",  // gentle_hold uses intensity 10
    controllerAiMode: "off" | "manual" | "auto",
    allowExternalCommands: true,
    pantyAutoUnequip: false,
    chatStatusBarButton: "off" | "modal" | "app",
    storyContext: true,
    chatContext: true,
    integrations: { pulse: true, dressr: true, mapr: true, streamr: true }
  },
  profiles: {                                  // static per-contact defaults/overrides
    [contactId]: {
      overrides: { owns?, style?, wearAttitude?, publicPlay?, reaction?, limits?, note? }
    }
  },
  personas: {                                  // full per-persona isolation
    [personaId]: {
      mutedThreads: string[],
      pendingPulseEvents: [{                   // manual Zap / Tease Cut IDs awaiting matching passage/chat (15m TTL)
        eventId: string,
        wearerId: string,
        deviceId: string,
        atTs: number
      }],
      streamState: {
        lastStreamId: number | null,
        seenTipKeys: string[],                 // last 20 "authorName|amount|text" keys
        lastGoalCredits: number
      },
      devices: {
        [deviceId]: {
          deviceId: string,
          name: string,
          archetype: "egg" | "panty" | "wearable_dual" | "plug" | "ring" | "nipple" | "chastity_vibe" | "wand" | "twin_sync",
          wearerId: string,
          ownerId?: string,                    // 1.2.0: missing = the wearer. Stays when another character wears the toy
          zone: "internal" | "external_groin" | "rear" | "chest" | "locked_groin" | "handheld",
          paired: boolean,
          equipped: boolean,
          controllerId: string | null,         // personaId, contactId, "stream", or null
          knowsController: boolean,
          controllerAiOverride: "inherit" | "off" | "manual" | "auto",
          intensity: number,                   // 0 to 100
          pattern: "steady" | "pulse" | "wave" | "random" | "escalate" | "burst",
          powerMax: number,                    // 40 to 100
          noiseProfile: "whisper" | "standard" | "loud",
          audibleRisk: "silent" | "quiet" | "audible",
          edgingCap: boolean,
          pushThroughRefractory: boolean,
          chastityLockModifier: boolean,
          warmingGelUntilTs: number | null,
          controlEpoch: number,
          lastManualStopEpoch: number,
          battery: number,                     // 0 to 100
          batteryDrainPerHour: number,
          connectionMode: "wifi" | "bluetooth",
          outOfRange: boolean,
          syncWithDeviceId: string | null,
          syncMode: "none" | "mirror" | "haptic_link",
          syncConfig: {
            pairId: string,
            strength: number,                  // 0.5 to 1.5
            anatomyMap: "vague" | "converted" | "actual",
            climaxMode: "edge_only" | "can_climax"
          } | null,
          hookAEnabled: boolean,
          inOutfitApp: boolean,
          outfitFallback: boolean,
          lockedById: string | null,
          lowBatteryWarned: boolean,
          note: string,
          activeModifierIds: string[],
          stimulusExpiresAtTs: number | null,
          lastControlledAt: number,
          updatedAt: number
        }
      },
      programs: {
        [programId]: {
          programId: string,
          name: string,
          builtIn: boolean,
          repeat: boolean,
          steps: [{ intensity: number, pattern: string, durationMinutes: number, edgingCap?: boolean, stealthCap?: boolean }]
        }
      },
      sessions: {
        [deviceId]: {
          activeProgramId: string | null,
          stepIndex: number,
          stepEndsAtTs: number | null,
          autoEdge: {
            enabled: boolean,
            targetEdges: number,
            edgesHit: number,
            pauseMode: "turns" | "minutes",
            pauseValue: number,
            resumeIntensity: number,
            resumePattern: "wave" | "escalate" | "pulse",
            pausedUntilTs: number | null,
            pausedTurnsLeft: number,
            finishAfterTarget: boolean,
            edgeCapBefore?: boolean | null       // 1.6.0
          } | null,
          publicStealth: boolean,
          pendingZap: boolean,
          sessionEdges: number,
          sessionClimaxes: number,
          tipBurstEndsAtTs: number | null,
          commandStopAtTs: number | null,
          restoreIntensity: number | null,
          restorePattern: string | null
        }
      },
      tipTiers: [{ id: string, label: string, minCredits: number, intensity: number, pattern: string, durationMinutes: number }],
      goalBurst: { intensity: number, pattern: string, durationMinutes: number }
    }
  },
  appliedStory: [                              // last 60 story passages (deltas live here, never in historyStorage)
    { personaId: string, hash: string, atTs: number, pulseEvents: [{ eventId: string, wearerId: string, deviceId: string, atTs: number }], deltas: [{ target: string, deviceEpoch: number, before: any, after: any }] }
  ],
  appliedChat: [                               // last 40 chat batches (for thread message-removal undo)
    { personaId: string, threadId: string, msgIds: string[], atTs: number, pulseEvents: [{ eventId: string, wearerId: string, deviceId: string, atTs: number }], deltas: [{ target: string, deviceEpoch: number, before: any, after: any }] }
  ]
}

// api.v1.historyStorage["vibes_passages_v1"]
// Story-passage hashes ONLY (follows undo). Never holds deltas or chat batches.
string[]                                       // last 60 hashes
```

Example portable `<<<VIBES_DATA>>>` lorebook entry:

```
## APP IGNORE
<<<VIBES_DATA>>>
[SETTINGS]
consent_check: true
battery_sim: true
overstim_guard: true
overstim_hold_mode: gentle_hold
controller_ai_mode: manual
allow_external_commands: true
panty_auto_unequip: false
story_context: true
chat_context: true
chat_status_bar_button: modal
integrations: pulse, dressr, mapr, streamr

[PROFILE: Mira]
lorebook_id: char_mira
owns: egg, panty
style: tease
wear_attitude: enjoys
public_play: thrill
reaction: flustered
limits: public_removal, pain
note: loves slow escalations and sudden pauses

[DEVICE: Rose Mini Egg]
persona: __PROTAGONIST__
archetype: egg
zone: internal
wearer_lorebook_id: char_mira
controller: __PROTAGONIST__
knows_controller: true
power_max: 100
noise_profile: whisper
battery_drain_per_hour: 12
connection_mode: wifi
edging_cap: true
push_through_refractory: false
hook_a_enabled: false
sync_mode: none
note: matte silicone remote egg

[DEVICE: Partner Ring]
persona: __PROTAGONIST__
archetype: ring
zone: external_groin
wearer_lorebook_id: __PROTAGONIST__
controller: __PROTAGONIST__
knows_controller: true
power_max: 100
noise_profile: standard
connection_mode: wifi
sync_mode: haptic_link
sync_with: Rose Mini Egg
sync_strength: 1.0
sync_anatomy_map: converted
sync_climax_mode: edge_only
note: linked haptic ring

[PROGRAM: Evening Tease]
repeat: false
steps: 25 steady 8m, 55 wave 10m, 80 pulse 5m edge_cap stealth_cap

[TIP_TIERS]
Small tip: 50, 45, pulse, 2m
Big tip: 250, 80, burst, 3m
Whale tip: 500, 95, burst, 4m

[GOAL_BURST]
intensity: 100
pattern: burst
duration: 5m
<<<END_VIBES_DATA>>>
```

## 14. Phases and work list

1. **Phase 1 — Host API 1.13 (generic, shared with Pulse):** reuse the generic host API items specified in `docs/pulse-spec.md` section 14 (`slot`, `target`, `chatPlacement`, `threadSections`, enriched `naiphone:narrative:passage`, `naiphone:thread:messagesRemoved`, read-boundary adult gating with `host:adult-changed`, `app:set-chat-button`, and `app:set-character-visual-tags`).
2. **Phase 2 — Vibes 1.0.0 (standalone core, no Pulse-bus dependency):** copy the client SDK and UI helpers from `apps/discard/`. Build state/storage (`schemaVersion: 2`), 3-check adult gate (plus multi-partner safety), `settings.consentCheck` (`vibes_consent_check` accept/refuse step with offline fallback), device registry (with zone limits, `paired`/`equipped`, and base `audibleRisk` from intensity and `noiseProfile`), manual intensity/patterns/presets (including `escalate` stepping), tactical actions (**Zap**, **Tease Cut**, **Edge Cap**, global **Stop All**, and per-device **Disconnect**), battery and `lastClockTs` Hook B clock rules, standalone context mode (`sections` + `threadSections`, empty `sharedBody`, and 9.1.11 fallback), split story/chat undo with manual-stop and active-persona guards, Quick Remote Modal, and core screens (Remote, Devices, Contact Profile with manual overrides and `limits`, Settings, Lock).
3. **Phase 3 — Vibes 1.1.0 (Pulse 1.1.0 bus, auto-modes, two-way control, and integrations):** requires **Pulse 1.1.0** (`docs/pulse-spec.md` Phase 3) for Pulse features while continuing to run standalone when Pulse is absent. Adds `naiphone:intimacy:*` integration (re-assertion, TTL heartbeat, disconnect fallback, live-queried `tease_cut`, **Overstim Guard**, **Auto-Edge**, `setModifier`, `haptic_link` `setLink`, exact `clearStimulus` reasons, and anti-duplication rules), built-in and custom timed programs, **Public Stealth**, synced twin toys (`mirror` and `haptic_link`), contact controller Tier 1 scan (including self-removal cues) and Tier 2 `vibes_controller_turn` (1-deep queue, `rpc:progress` timeouts, and `controlEpoch` guard), Hook A (concealed read-only, optional outfit/lock sync for exposed/lockable toys with `narrative_sync` fallback removal, underwear fit), Hook D (Mapr real category IDs, ordered noise masking, and Bluetooth range), Streamr Tip-Vibe mode (direct client intercept, `lastStreamId`, `tipTiers` + `goalBurst`, `seenTipKeys`), chastity badge, `## vibes:` lorebook tag auto-parsing, manual portable `<<<VIBES_DATA>>>` Save/Load, and the `naiphone:vibes:*` bus with `commandAck`.
4. **Phase 4 — Vibes 1.2.0 (ambient and visuals):** optional background contact mischief (`hasBackgroundActivity`) where a contact holding the remote can text and turn the device on while adult content is enabled, plus optional live-scene visual cue tags via `app:set-character-visual-tags`.

QuickJS build checklist (since `npm run check` does not cover `apps/`):

- Use no `u` regex flag and no `\p{...}` escapes.
- Keep a space after every keyword (`typeof (x)?.y`, not `typeof(x)?.y`).
- Keep LF line endings.
- Test directly in NovelAI, because the script cannot run locally.

## 15. Decisions

1. `apps/vibes/` and this file are in the repo. Vibes is never mentioned in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`).
2. The app name is **Vibes** (`appId: "vibes"`, emoji `📳`, context priority `47`, slot `vibes_live`).
3. Vibes is strictly an in-story virtual toy simulator with no real-world hardware, WebBluetooth, or Buttplug.io control.
4. Vibes enforces the 3-check adult gate on every wearer and controller, checks multi-partner safety in all chats and scenes, stops motors on persona switch while keeping worn setup intact, and keeps global **Stop All** (revokes all non-player controllers) plus per-device **Disconnect** guarded by `controlEpoch` and `lastManualStopEpoch`.
5. Vibes integrates natively with Pulse's `naiphone:intimacy:*` bus (`setStimulus`, `clearStimulus`, `applyEvent`, `setModifier`, `setLink`, `query`/`result`, `pushSnapshot`, `event`) using Pulse's exact pattern and `audibleRisk` enums, with `gentle_hold` capped at intensity `10` and `reason: "tease_cut"` reserved strictly for intentional cuts.
6. When Pulse is connected, Vibes never pre-scales `intensity` by `toyResponse` or `remote_sensitive`, never emits competing stimulus context blocks, never mirrors `setStimulus` on `haptic_link` pairs, and never forwards to Needr.
7. When Pulse is absent or times out, Vibes runs cleanly in standalone mode with its own plain-word context block (`sections` for story, `threadSections` for chat, empty `sharedBody`) and agency rule.
8. Contact-controlled remote play never injects raw bracket markers into Messenger replies. It uses Tier 1 natural-language parsing, a 1-deep `controlEpoch`-guarded `vibes_controller_turn` (`budgetGenerate`), and a manual **Let contact act now** button.
9. Vibes uses `storyStorage` for delta records (`appliedStory`, `appliedChat`, `pendingPulseEvents`) and `historyStorage` for story-passage hashes only (`vibes_passages_v1`). Rollback never raises intensity after a manual stop or for an inactive persona.
10. Vibes requires zero changes to Streamr, Core, or other apps beyond the generic Host API `1.13` items already defined in `docs/pulse-spec.md` section 11. Automatic Streamr Tip-Vibe listening intercepts `naiphone:stream:pushState` and `clear` before standard client filtering.
11. `<<<VIBES_DATA>>>` uses NAIPhone's standard `## APP IGNORE` INI-style lorebook format with portable `lorebook_id`, name fallback, and `__PROTAGONIST__`.
