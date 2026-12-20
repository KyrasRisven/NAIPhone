# Pulse: intimate simulation engine (spec, draft 3)

Status: design decided (draft 3). Nothing here exists in code yet. This file and `apps/pulse/` stay private in `.git/info/exclude` until Pulse is ready for release. When released, Pulse is never mentioned in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`). A standalone `apps/pulse/RELEASE_NOTES.md` is allowed only if Pulse ships as its own separate app release.

Pulse is a new external app for NAIPhone. It tracks short-term sexual physiology, intimate character profiles, pair chemistry, lingering physical marks, and active scene continuity (positions, displaced clothing, body cues, self-touch, and privacy risk). It feeds compact cues into Messenger chats, in-person roleplay, Location Chat, and the main story. As a result, lewd interactions stay paced, character-specific, and sexually charged instead of rushing or repeating generic lines.

## 1. The problem today, goals, and non-goals

Problems in stock NAIPhone lewd chats:

- No scene-scale physiology or pacing exists. The AI often jumps from flirting to climax in two replies, or it loops generic lines with no stamina, refractory period, or afterglow.
- Characters share one erotica voice. NAIPhone stores no structured turn-ons, erogenous zones, vocalization style, sexting style, or pacing profile.
- Sexting (apart) and in-person scenes (together) blur together. The AI often loses phone-screen tension, physical distance, or public interruption risk.
- Nothing tracks displaced clothing (pulled aside, unzipped, hiked up), physical positions, lingering marks, or body cues between replies.
- External app context (`app:set-context`) reaches only the main story (`src/story/context-injection.ts`). It does not reach Messenger replies or roleplay notes.

Goals:

- Model short-term sexual response using a dual-control model (Accelerator / excitation against Focus and Risk brakes) that drives arousal, composure, sensitivity, stamina, climax count, refractory period, and afterglow for adult contacts and the player persona.
- Give each contact a distinct intimate profile (dynamic, pacing, poise, voice, sexting style, vocabulary tone, drive and brake traits, turn-ons, erogenous zones, turn-offs, limits, refractory length, and afterglow style).
- Support opt-in unrealistic and fantasy physiology values, composable traits, and one-way or two-way shared sensation links (including body-mismatch mapping).
- Separate **Sexting (apart)** from **In-person (together)** escalation, cadence, self-touch, and privacy risk.
- Track live scene continuity (stage, position, displaced garments, body cues, self-touch, lingering marks), multi-partner group scenes, and pair chemistry (familiarity, unresolved tension, and learned preferences).
- Offer an optional shortcut button in the Messenger status bar for quick in-chat Pulse controls and a per-chat mute toggle.
- Connect cleanly to Dressr (Hook A coverage diffs), Mapr (Hook D locations), Needr (arousal and release sync without double-counting), Hex (dial reads), and Streamr (arousal ownership during live streams).
- Feed compact, prompt-cache-friendly context into Messenger, roleplay chats, Location Chat, and the main story through generic host API `1.13` changes (shared with Recallr and Planr). Keep a story-only fallback on stock NAIPhone 9.1.11.

Non-goals (draft 3):

- No adult-specific code in the public main script (`src/`). Any host change is generic external-app infrastructure.
- No separate chat thread inside Pulse. Pulse enhances NAIPhone's own Messenger, roleplay chats, Location Chat, and main story.
- No forced consent and no loss of character agency. High arousal or low composure never overrides a character's personality, relationship, or boundaries.
- No automatic explicit image generation in 1.0 (live-scene visual cue tags for every image surface that shows the current scene belong to phase 4).
- No toy or device hardware control.

## 2. Name, manifest, and isolation

| Field | Value |
| --- | --- |
| `appId` | `pulse` |
| `label`, `emoji` | `Pulse`, `💓` |
| `adultOnly` | `true` |
| `hasSettings` | `true` |
| `hasBackgroundActivity` | `false` in 1.0 (`true` optional in phase 4) |
| `version` | `1.0.0` at first release |
| Storage keys | `pulse_state_v1` in `api.v1.storyStorage` (profiles, pair chemistry, settings, per-persona physiology/links/scenes, and undo delta records), `pulse_passages_v1` in `api.v1.historyStorage` (story-passage hash list only, last 60) |
| Script file | `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` |
| Context priority | `46` |
| Cross-app prefix | `naiphone:intimacy:` (neutral, so a rename does not break other apps) |

Both `apps/pulse/` and `docs/pulse-spec.md` stay in `.git/info/exclude` until Pulse is ready for release. Do not add Pulse to `apps/apps.json` or to any tracked file before release. When released, never mention Pulse in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`). A standalone `apps/pulse/RELEASE_NOTES.md` is allowed only if Pulse ships as its own separate app release.

## 3. Adult gate, agency rule, and persona separation

A contact can enter Pulse simulation only when all three checks pass:

1. The host reports adult content as on (`getHostInfo` and `adultContentEnabled` in app messages).
2. The host's `isAdult` request returns `true` for the contact (known age 18 or older, or `adultOverride`). An unknown age, or no answer from the host, is not adult.
3. The host's `isAdult` request returns `true` for the player's persona (`getPersona`).

If the persona fails check 3, Pulse displays a lock screen with this exact help message: `"Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Pulse."`

Pulse requests `isAdult` again on each `app:open` and after each persona switch. Because NovelAI's `api.v1.config` provides no instant change callback, Core checks `enable_adult_content` at every read boundary (context build, chat render, status bar build, image request, `app:open` / `app:command`, and background tick). While off, Core suppresses `app:set-context`, `app:set-chat-button`, and `app:set-character-visual-tags` for any `adultOnly: true` app. Whenever a read boundary detects that the value flipped, Core broadcasts `host:adult-changed` `{ adultContentEnabled }` so Pulse locks its open screen immediately. If a contact later fails the age check, Pulse keeps the stored record but hides the contact and emits no context for it.

**Agency rule.** Every static context block states plainly that arousal and composure color physical reactions and urges, never consent or free will. Characters keep their boundaries and can tease, stall, deflect, or refuse.

**Full persona separation.** Every persona has its own `body` settings, `physiology` map (storing both contacts **and** `physiology[personaId]` for the persona itself), `links`, `dismissedLoreLinks`, and `scenes[sceneKey]` inside `personas[personaId]`, plus pair chemistry under `contactId|personaId`. Only static `profiles[contactId]` stays top-level. When the player switches personas, Pulse switches cleanly and shares zero live state or chemistry between personas.

**Multi-partner safety (all chats and scenes).** In a group text chat, Location Chat, in-person scene, or multi-character story scene, every member (`memberIds`, live `locationChatMembers`, or characters named in the last 3000 characters of the story / at the persona's Hook D location) must pass `isAdult`. If any underage or unknown-age contact is present, Pulse suppresses **all** Pulse context for that chat or scene (including the static profile block with `turnOns`, `erogenous`, and `limits`), disables the status bar button for that thread, skips scene updates, **never** fires outgoing shared-sensation link echoes from it, and **never** renders incoming `recentLinkEcho` inside it. In API `1.13`, Core applies the same check for both chat blocks and `"story"` blocks from `adultOnly: true` apps.

## 4. Scene physiology model

Pulse tracks four visible meters (0 to 100) for every adult contact **and** for the persona itself under `personas[personaId].physiology[entityId]` (where `entityId` is either a `contactId` or `personaId`). Using one unified record means shared sensation links, stimuli, modifiers, marks, and dual-control run through one code path for both contacts and the persona. Because physiology is stored per `(personaId, entityId)`, each character keeps one physical body across DM, group chat, Location Chat, and the main story for that persona.

| Meter | Range | Arousal bands / role |
| --- | --- | --- |
| `arousal` | 0 to 100 | Arousal bands: `calm` (0 to 19), `warmed` (20 to 39), `aroused` (40 to 64), `high` (65 to 84), `edge` (85 to 99), `peak` (100) |
| `composure` | 0 to 100 | Self-control and guard. Starts at the profile's `poise` baseline: `low` 45, `mid` 65, `high` 85 |
| `sensitivity` | 0 to 100 | Starts at 20. Rises during sustained foreplay and teasing, so later arousal gains land harder. Spikes to 90–100 after climax |
| `stamina` | 0 to 100 | Drains during active physical scenes and climaxes (−20 to −30 per climax). Below 30, breath and posture cues show fatigue |

**Arousal band** (`calm` through `peak`) and **scene stage** (section 7) are two distinct concepts.

**Heated definitions.**

- **Heated passage / turn:** A passage for a character where Tier 1 or Tier 2 yields net positive `excitation` (`> 0`), a climax occurs, `selfTouch !== "none"`, or an active stimulus (`intensity > 0`) ticks. (High resting `arousal` alone does not count a mundane text as heated.)
- **Heated scene:** An active scene where at least one participant has `arousal >= 20`, `tension >= 40`, an active stimulus, `selfTouch !== "none"`, or a queued `nudge`.

The interplay between `arousal` and `composure` creates distinct charged states:

- **High arousal + high composure:** restrained tension, controlled teasing, quiet breathing, and deliberate slow-burn pacing.
- **High arousal + low composure:** flustered, breathless, unfiltered reactions, shorter messages, typos, and urgent vocal cues.

### 4.1 Dual-control dynamics (Accelerator and Brakes)

Beneath the four visible meters, Pulse models three dual-control drivers on `personas[personaId].physiology[entityId]`:

| Driver | Range | What moves it | Base values | Profile scale tag |
| --- | --- | --- | --- | --- |
| **Accelerator** (`excitation`) | 0 to 100 | Flirting, touch, explicit escalation, `turnOns`, `erogenous` matches, Dressr exposure diffs, and Needr `arousal` / `intimacy` | starts at `0` | `drive`: `none` 0.0×, `low` 0.7×, `mid` 1.0×, `high` 1.35×, `extreme` 2.0× |
| **Focus brake** (`focusBrake`) | 0 to 100 | Self-consciousness, distraction, rushing, Needr `tiredness`/`hunger`, `turnOffs`, or `overstimulated`. Softens with `familiarity`, steady pacing, reassurance, and warmth | Needr `need`: +15, `urgent`: +30; `overstimulated`: +50; rushing/awkwardness/turn-off: +15 to +30; `familiarity < 20`: +15; `familiarity >= 60`: −10 | `focus`: `immune` 0.0×, `low` 0.6×, `mid` 1.0×, `high` 1.4× |
| **Risk brake** (`riskBrake`) | 0 to 100 | Interruption risk from Hook D (`semi_private` / `public`), low `familiarity`, or near-limit caution. When `risk_thrill` is `true`, public or semi-private risk adds to `excitation` alongside lower caution | `private`: 0, `semi_private`: 45 (`20` + `+10` exc with `risk_thrill`), `public`: 75 (`40` + `+15` exc with `risk_thrill`); `familiarity < 20`: +20; `familiarity >= 60`: −10 | `risk`: `immune` 0.0×, `low` 0.5×, `mid` 1.0×, `high` 1.5× |

Pulse also keeps up to 3 plain-word `brakeReasons` (for example, `"thin walls"`, `"rushing"`, `"self-conscious"`, or `"tired"`).

Exact formulas:

- **Scales:** `pacing` is `glacier` 0.35×, `slow_burn` 0.7×, `steady` 1.0×, `eager` 1.35×, `instant` 2.0×. `stamina` drain is `low` 1.5×, `normal` 1.0×, `high` 0.5×, `endless` 0.0× (stays at `100`). `toy_response` scales `setStimulus` excitation gain: `weak` 0.5×, `normal` 1.0×, `strong` 1.4×, `overwhelming` 1.85×. Global `speed` runs from `0.5` to `2.0` (default `1.0`).
- **Excitation update (undamped by brakes):**
  - Positive (`rawExcGain > 0`): `excitation = clamp(excitation + round(rawExcGain * driveScale * speed), 0, 100)`.
  - Negative cooling (`rawExcGain < 0`): `coolMult = 1 + 0.5 * (brakeLoad / 100)`, `excitation = clamp(excitation + round(rawExcGain * coolMult * speed), 0, 100)`. Active brakes speed up cooling instead of shrinking it.
- **Brake damping:** `brakeLoad = max(focusBrake, riskBrake)`, `damp = 1 - 0.75 * (brakeLoad / 100)`.
- **Arousal update:**
  - Positive (`rawExcGain > 0`): `arousalGain = round(rawExcGain * driveScale * pacingScale * (1 + sensitivity / 200) * damp * speed)`.
  - Negative cooling (`rawExcGain < 0`): `arousalDrop = round(rawExcGain * coolMult * speed)`.
- **Composure update:** On positive arousal gain, `composureDrop = round(arousalGain * 0.65)`, halved while `brakeLoad >= 50` (holding guard tightly). Under `no_pleasure`, `arousalGain` stays `0`, while social or embarrassment composure changes from Tier 2 still apply normally.
- **Coiled-spring tension:** While `excitation >= 55` and `brakeLoad >= 50`, pair `tension` rises by `+2` per heated passage and `composure` holds tighter.
- **Brake-release surge:** Triggers when `excitation >= 55`, `prevBrakeLoad - newBrakeLoad >= 25`, and `newBrakeLoad <= 30`. Pulse computes `surge = clamp(round((excitation - 40) * 0.45 * pacingScale), 10, 25)`, adds `surge` to `arousal` (capped by pace lock), drops `composure` by `round(surge * 0.8)`, sets `justSurged: true` for one reply, and broadcasts `naiphone:intimacy:event` (`brake_surge`).
- **Pace lock effects:**
  - `build_slow`: caps `arousal` at `94`, blocks auto-climax, and adds `+2` `sensitivity` per heated passage near the cap.
  - `natural` (default): caps `arousal` at `100`.
  - `let_peak`: multiplies positive arousal gains above `65` by `1.25×` and reduces `focusBrake` by `10` during `escalation` or `peak`.
- **Trait precedence and layers:** Active `erogenous` zones, `traits`, and trigger words include any active external modifier layers (`setModifier`, section 10.1). `no_pleasure` keeps `excitation`, `arousal`, and `sensitivity` at `0` while keeping `dynamic`, `voice`, `sexting`, `position`, `displaced`, `familiarity`, and `learned` active. `orgasm_lock` caps `arousal` at `94` (`edge`) and overrides `let_peak`, `quick_peak`, and `refractory=cascade` until removed.

UI labels and prompt text always use plain language ("drive", "pull", "focus brake", and "risk brake"). They never expose clinical codes (`SES`, `SIS1`, or `SIS2`).

### 4.2 Climax, refractory, overstimulation, afterglow, and lingering marks

All timers use target timestamps (`refractoryUntilTs`, `afterglowUntilTs`, `expiresAtTs`) on the active clock (Hook B minutes, or real-time minutes when the phone clock is off). UI displays remaining minutes as `max(0, untilTs - nowTs)`.

When a climax occurs, Pulse increments `sceneClimaxCount` on the participant's scene entry (`scene.byParticipant[entityId]`), increments `totalClimaxCount` on the physiology record, sets `sensitivity` to `90–100`, drains `stamina` by 20–30 (scaled by `stamina`), sets `afterglowUntilTs = nowTs + afterglowDuration` (15 to 30 minutes), and applies the `refractory` profile.

A climax triggers in three ways:

1. **Detected** in a passage (Tier 1 or Tier 2).
2. **Tapped** manually (**Log climax**). **1.3.2:** the button asks for a second tap ("Tap again: log climax"), on the Scene screen and in the Quick modal, because a climax cannot be undone and also reaches Needr and the links.
3. **Auto-climax** when `arousal` reaches the character's **climax threshold** (`100` by default, or `88` with `quick_peak`) during an active `escalation`, `peak`, or `mutual_play` stage (or under an active `setStimulus` with `edgingCap !== true`), provided no blocker applies (`build_slow`, `orgasm_lock`, `no_pleasure`, `numbed`, unmet `hard_to_peak`, or unmet `mutual_lock`). Auto-climax injects a `"just peaked"` cue for the next reply and emits `naiphone:intimacy:event` (`climax`).

| `refractory` | `arousal` drop | `refractoryUntilTs` offset | Overstimulation rule |
| --- | --- | --- | --- |
| `none` | −15 | +0 min | never becomes `overstimulated` (even with an active stimulus) |
| `short` | −35 | +5 min | `overstimulated: true` during refractory only when pushed hard (stimulus `intensity >= 60` or explicit sustained stimulation) |
| `normal` | −65 | +15 min | same as `short` |
| `long` | −85 | +35 min | same as `short` |
| `sensitive` | −55 | +20 min | `overstimulated: true` on **any** escalation passage or active stimulus (`intensity > 10`) during refractory |
| `cascade` | −10 | +0 min | `+15` sensitivity per climax; chains climaxes until stamina drops below `15` or stimulation stops (no refractory overstimulation) |

**`heat_cycle` during refractory.** Even when `heat_cycle` holds a baseline `arousal` floor of `45`, `arousal` may dip below `45` during `refractoryUntilTs`, then climbs back toward `45` at `+30/h` once refractory expires.

**Overstimulation clearing rule.** `overstimulated` clears when:

- `nowTs >= refractoryUntilTs` and no stimulus above intensity `10` is active, or
- 15 minutes pass with no escalation passage and no active stimulus, or
- the player taps **Cool down**, ends the scene, or clears the character's state.

**Lingering marks and aftermath (`marks[]`).** Optional short-lived physical traces stored on `physiology[entityId]` (up to 4 items: `{ id, text, kind: "mark" | "aftermath", expiresAtTs, clearsOnBathe? }`):

- `mark` (for example, `"faint hickey on collarbone"`): fades after 24 to 48 phone hours.
- `aftermath` (for example, `"sore and flushed"`, `"messy hair"`): clears after 2 phone hours, when Hook D `areaName` or `locationName` matches the whole-word regex `/\b(bath|bathroom|shower|tub|spa|hot\s+spring|onsen)\b/i` (no `u` flag, so `"spa"` never matches `"space"`), or on manual clear.
- Creation paths: Tier 2 `pulse_analyze` (`marksAdd`), optional light `aftermath` added on climax, and manual editing on the **Scene** screen.

**Persona body settings.** At first open, Pulse asks **Your body** (`penis`, `vulva`, or `both`) and never guesses it from the lorebook. `personas[personaId].body` stores `bodyWords`, optional Dual-Control profile fields (`poise`, `pacing`, `drive`, `focusBrakeSens`, `riskBrakeSens`, `riskThrill`, `toyResponse`, defaulting to `mid` / `steady` / `normal` / `false`), plus `refractory`, `staminaPref`, `traits`, and `fantasyNote`. All live persona meters live in `personas[personaId].physiology[personaId]`.

### 4.3 Clock decay and clock anomalies (Hook B)

Pulse listens to `naiphone:clock:tick` and compares `currTimestamp` against its stored `lastClockTs` (the host never sends a negative `deltaMinutes` and sends `reason: "sync"` with `deltaMinutes: 0` on undo or clock rollback). On each tick, Pulse computes `effectiveDelta = (lastClockTs !== null) ? (currTimestamp - lastClockTs) : Math.max(0, deltaMinutes)`, then sets `lastClockTs = currTimestamp`, and updates meters by positive `effectiveDelta`:

- `excitation`: −20/h while awake in a scene, or −30/h when idle or apart.
- `arousal`: −15/h while awake and apart, or −25/h after 30 idle minutes.
- `focusBrake`: −25/h toward the current Needr fatigue floor (`0` if Needr is absent or fresh).
- `riskBrake`: recomputed from current Hook D privacy and `familiarity` (never decays below the current room's privacy baseline).
- `composure`: +20/h toward `poise` baseline.
- `sensitivity`: −15/h toward baseline `20`.
- `stamina`: +25/h while resting, or +40/h while asleep.
- `refractoryUntilTs`, `afterglowUntilTs`, `marks[].expiresAtTs`, and `stimuli[].expiresAt` expire when `nowTs >= untilTs`.
- `offscreenLinkHits` older than 48 phone hours (or 24 real hours when the phone clock is off) expire on clock tick.

Clock edge cases:

- **Phone clock off and mode conversion:** Pulse stores `clockMode: "phone" | "real"` and `lastClockTs: number | null` at the top level of `pulse_state_v1`. When the phone clock turns on or off (detected on tick or `app:open`), Pulse falls back to real-time minutes (`Math.floor(Date.now() / 60000)`), resets `lastClockTs` to the new `nowTs`, and converts every active timestamp (`refractoryUntilTs`, `afterglowUntilTs`, `marks[].expiresAtTs`, `stimuli[].expiresAt`, `modifiers[].expiresAt`, `links[].expiresAt`, `pendingLinkEchoes[].deliverAtTs`, `recentLinkEcho.atTs`, `offscreenLinkHits[].atTs`, `lastPassageTs`, `lastUpdatedTs`) by preserving remaining minutes relative to `nowTs`: `newTs = newNowTs + (oldTs - oldNowTs)`.
- **Backward clock jump (`effectiveDelta < 0`):** Zero negative decay runs. Pulse checks each timestamp against its **per-kind maximum valid lifetime** (`120` min for refractory/afterglow, `720` min for `stimuli` and `pendingLinkEchoes`, `2880` min for `marks`) and resets or clamps only values past that limit, so a small backward clock adjustment never clears a valid 4-hour stimulus or delayed echo. Any `offscreenLinkHits` created ahead of the rolled-back clock are dropped.
- **Large forward jump (`effectiveDelta >= 120`):** Pulse clears all non-persistent active external stimuli first (skipping multi-hour stimulus tick accumulation regardless of tick order across scripts), then ends all idle scenes (applying per-participant tension transfer per section 7.6), resets `excitation` and `arousal` to `0`, restores `composure` to baseline and `stamina` to `100`, clears `overstimulated`, expires old `marks`, and applies daily `tension` decay (−10 per full 1440 minutes).

## 5. Intimate character profiles and lorebook tags

Pulse reads `pulse:` words on `##` comment lines in each character's lorebook entry, matching the convention of Mapr, Dressr, and Needr.

```
## pulse:dynamic=tease pulse:pacing=slow_burn pulse:poise=high pulse:voice=quiet
## pulse:sexting=flustered pulse:refractory=normal pulse:afterglow=cuddly
## pulse:drive=high pulse:focus=mid pulse:risk=high pulse:risk_thrill=false
## pulse:turn_ons=praise,eye_contact,neck_kisses pulse:erogenous=neck,ears,inner_thighs
## pulse:turn_offs=rushing
```

Omit `pulse:limits` when a character has no limits. The parser ignores placeholder values `none`, `n/a`, and `-`.

| Tag | Values | Default |
| --- | --- | --- |
| `body` | `penis`, `vulva`, `both` (optional; never auto-guessed) | unset |
| `dynamic` | `lead`, `responsive`, `switch`, `brat`, `shy`, `tease` | `responsive` |
| `pacing` | `glacier`, `slow_burn`, `steady`, `eager`, `instant` | `steady` |
| `poise` | `low`, `mid`, `high` | `mid` |
| `voice` | `quiet`, `expressive`, `talkative`, `blunt` | `expressive` |
| `sexting` | `teasing`, `explicit`, `flustered`, `visual`, `reluctant` | `teasing` |
| `vocab` | `inherit`, `sensual`, `natural`, `crude` | `inherit` |
| `refractory` | `none`, `short`, `normal`, `long`, `sensitive`, `cascade` | `normal` |
| `stamina` | `low`, `normal`, `high`, `endless` | `normal` |
| `toy_response` | `weak`, `normal`, `strong`, `overwhelming` | `normal` |
| `afterglow` | `cuddly`, `playful`, `quiet`, `embarrassed`, `hungry` | `cuddly` |
| `drive` | `none`, `low`, `mid`, `high`, `extreme` | `mid` |
| `focus` | `immune`, `low`, `mid`, `high` | `mid` |
| `risk` | `immune`, `low`, `mid`, `high` | `mid` |
| `risk_thrill` | `true`, `false` | `false` |
| `turn_ons` | Up to 6 comma-separated terms (`_` for spaces) | empty |
| `erogenous` | Up to 5 comma-separated body zones (`_` for spaces) | empty |
| `turn_offs` | Up to 6 comma-separated terms (`_` for spaces) | empty |
| `limits` | Up to 6 comma-separated hard limits (`_` for spaces) | empty |
| `traits` | Up to 6 comma-separated fantasy trait names (section 5.1) | empty |
| `link` | `<target>,<direction>,<strength>,<feel>,<climaxMode>[,<key=val>...]` (section 5.2; up to 4 per entry) | empty |
| `note` | Optional custom physiology or fantasy note, up to 160 chars (`_` for spaces) | empty |
| `anatomy` | Optional short free text (in-app editor only) | empty |

In-app edits always override lorebook tags. A **Suggest profile from lorebook** button runs one `budgetGenerate` call using `getRoleplayContextBundle` and opens an editable draft. Pulse never saves suggested fields until the player taps **Save**.

### 5.1 Unrealistic and fantasy traits (`traits`)

All unrealistic and fantasy values stay opt-in. Default characters remain grounded. A character can combine up to 6 traits from this table:

| Trait | Effect |
| --- | --- |
| `orgasm_lock` | Caps `arousal` at `94` (`edge`), blocks automatic and detected climaxes, adds `+3` `sensitivity` per heated turn near the cap, builds `tension` fast, and tells the AI that the character stays locked at the brink |
| `no_pleasure` | Locks `excitation`, `arousal`, and `sensitivity` at `0` and blocks climax. Keeps `dynamic`, `voice`, `sexting`, `position`, `displaced`, `familiarity`, `learned`, and social composure changes active, so the character reacts from personality, curiosity, or emotional motive instead of physical pleasure |
| `numbed` | Halves `sensitivity` gains and caps `arousal` at `45` (`aroused` ceiling). Sensations arrive dull and distant |
| `hypersensitive` | Starts `sensitivity` at `70` (floor `60`), doubles sensitivity gain, sharpens `composure` drops, and triggers `overstimulated` faster |
| `pain_to_pleasure` | Routes rough or mild-pain cues into **Accelerator** (`+excitation`) instead of **Focus brake** |
| `heat_cycle` | Holds baseline `arousal` floor at `45` and `excitation` floor at `50`, lowers `poise` baseline by `20`, stops idle cooling below the floor (may dip during refractory, section 4.2), and gives only brief relief after climax until removed |
| `energy_drain` | Each climax or high-arousal exchange restores `+15` `stamina` instead of draining it |
| `pheromone_aura` | In-person co-location adds `+10` `excitation` per heated turn and softens `focusBrake` by `10` for other adult participants in the same scene |
| `touch_starved` | Triples `excitation` from light physical contact and foreplay, and doubles `afterglow` duration |
| `voice_trigger` | Matching any `turnOns` word (or any trigger word added by `setModifier`) in a passage triggers an immediate `+20` `excitation` spike and `−15` `composure` drop |
| `mind_fog` | At `arousal >= 60`, drops `composure` at `1.5×` rate and shifts speech and texting cues toward short, hazy, dazed lines (still respecting hard limits and the agency rule) |
| `quick_peak` | Lowers the climax threshold to `arousal >= 88` unless held by `orgasm_lock` or `build_slow` |
| `hard_to_peak` | Requires `sensitivity >= 75` and `brakeLoad <= 30` to climax |
| `edge_addict` | Holding at `arousalBand === "edge"` raises `sensitivity` by `+3` per heated turn and softens `focusBrake` by `10` |
| `post_peak_collapse` | Climax drains extra `stamina` (`−35` to `−45`) and drops `composure` to near `0` briefly |
| `fabric_sensitive` | Tight or lacy clothes (Dressr `tight` / `lace`) or active movement adds a gentle passive `excitation` trickle (`+4/h` or `+2` per active turn) |
| `visible_tell` | Physical arousal signs show even while `composure` is high, adding `+15` to **Risk brake** in `semi_private` or `public` spaces |
| `remote_sensitive` | Remote stimulation (`setStimulus`) and sexting land at `1.25×` `excitation` weight |
| `no_pain_brake` | Rough cues do not raise `focusBrake` (without adding `excitation` like `pain_to_pleasure`) |

Example fantasy lorebook tags:

```
## pulse:refractory=none pulse:stamina=endless pulse:traits=energy_drain,pheromone_aura
## pulse:note=skin_warms_and_glows_faintly_near_peak
```

Conflict checks (shown as warnings in Contact Profile, matching Needr's conflict style):

- `no_pleasure` overrides `heat_cycle`, `hypersensitive`, `numbed`, `pain_to_pleasure`, `touch_starved`, `fabric_sensitive`, `edge_addict`, and `quick_peak` and flags a warning when paired with them.
- `orgasm_lock` overrides `let_peak`, `quick_peak`, and `refractory=cascade` for climax permission.
- `numbed` conflicts with `hypersensitive` and flags a warning (`numbed` wins).
- `hard_to_peak` conflicts with `quick_peak` and flags a warning (`hard_to_peak` wins).
- `pain_to_pleasure` overrides `no_pain_brake` and flags a warning when paired with it.

### 5.2 Shared sensation links

A shared sensation link connects two adult characters (two contacts, or a contact and the persona) so what one feels transmits to the other. Links live per persona under `personas[personaId].links` and can be created in-app, through `## pulse:link=` lorebook tags, through `<<<PULSE_DATA>>>`, or from another app via `naiphone:intimacy:setLink` (section 10.1).

Example lorebook tag:

```
## pulse:link=player,two_way,amplified,phantom_touch,can_climax,anatomy=converted,bleed=mood_bleed,delay=30m
```

- `target` accepts `player`, a contact ID, or a unique first name.
- `direction` accepts `out` (alias `one_way`: entry owner → `target`), `in` (`target` → entry owner), or `two_way` (both directions).
- Optional comma-separated modifiers: `anatomy=`, `transfer=`, `scope=`, `zones=` (use `+` between custom zones, such as `zones=neck+chest+inner_thighs`, with `_` for spaces), `bleed=`, `polarity=`, `when=`, `delay=`, `resonance=`, and `knows=` (`true` / `false`).
- If the player deletes a lorebook-imported link in-app, Pulse adds its key to `personas[personaId].dismissedLoreLinks` so it does not reappear on reload.

| Field | Values | Default | Effect |
| --- | --- | --- | --- |
| `fromId`, `toId` | adult contact ID or persona ID | required | Source and receiver endpoints |
| `direction` | `one_way` (`out` / `in`), `two_way` | `one_way` | `one_way` transmits `fromId` → `toId` only. `two_way` transmits in both directions |
| `transfer` | `mirror`, `steal`, `split` | `mirror` | `mirror`: source feels normal, receiver also feels `strength ×`. `steal`: source feels only `0.15×` and redirects the sensation into receiver (on `two_way`, each feels the other's direct touch instead of their own). `split`: divides sensation `0.6×` to both |
| `strength` | `dulled` (0.5×), `equal` (1.0×), `amplified` (1.5×), or number `0.25` to `2.0` | `equal` | Multiplies transmitted `excitation` and `composure` jolt |
| `feel` | `phantom_touch`, `vague_arousal` | `vague_arousal` | `phantom_touch`: ghostly physical contact matching the source (sharper `composure` jolt and public startle). `vague_arousal`: ambient, unfocused rush of heat and yearning without distinct touch |
| `scope` | `full_body`, `erogenous_only`, `genitals_only`, `custom` | `full_body` | Limits which touches transmit and tells the AI where on the receiver's body the sensation lands (`custom` uses `scopeZones`, up to 5 zones) |
| `climaxMode` | `edge_only`, `can_climax`, `force_sync`, `mutual_lock` | `edge_only` | `edge_only`: caps transmitted `arousal` at `94` (`edge`); source climax sends `+15` `sensitivity` and a composure jolt without triggering receiver climax by itself. `can_climax`: transmitted arousal can reach receiver threshold, and source climax while receiver `arousal >= 75` (no `orgasm_lock` or `build_slow`) triggers receiver climax. `force_sync`: source climax immediately drags receiver over regardless of receiver arousal (still respects `orgasm_lock` and `no_pleasure`). `mutual_lock` (`two_way` only): neither endpoint can climax until both reach `edge` (`>= 85`), then both peak together |
| `anatomyMap` | `vague`, `converted`, `actual` | `vague` | Applies when `fromId` and `toId` have different `bodyWords` (`penis` vs. `vulva`). `vague`: shared body parts use the link's `feel` setting, while mismatched genital stimulation transmits as unfocused `vague_arousal` heat. `converted`: mismatched genital stimulation translates directly onto the receiver's own anatomy (for example, vaginal thrusting feels like direct stroking up and down a linked partner's penis, and vice versa). `actual`: the receiver feels the exact phantom sensations of the source's anatomy despite not having those parts (adds a brief startled `composure` jolt on first exposure). **Special cases:** if either side has `body` unset, Pulse still emits the `anatomyMap` instruction for the AI to apply from lore; same `body` (`penis`/`penis`, `vulva`/`vulva`, `both`/`both`) transmits matched; `penis`/`vulva` → `both` transmits matched; `both` → `penis`/`vulva` transmits shared parts matched and uses `anatomyMap` only for the anatomy the receiver lacks |
| `bleed` | `physical_only`, `mood_bleed`, `thought_flash` | `physical_only` | `mood_bleed`: receiver also feels the source's emotional state (from `composure` and `dynamic`). `thought_flash`: leaks brief fragmented impressions at `arousal >= 70` or climax |
| `polarity` | `normal`, `pain_to_pleasure`, `pleasure_to_ache` | `normal` | `pain_to_pleasure`: rough or pain cues on the source transmit as `+excitation` on the receiver. `pleasure_to_ache`: source pleasure transmits as frustrated aching sensitivity and longing without relief |
| `resonance` | `true`, `false` | `false` | `two_way` only. Adds a safe bounded `+25%` mutual excitation bonus when both endpoints receive direct stimulation in the same passage or scene (zero recursion) |
| `activeWhen` (`when`) | `always`, `same_place`, `high_only` | `always` | `same_place`: active only when both characters share a Hook D `locationId`. `high_only`: transmits only once source `arousal >= 50` or `edge` |
| `delay` | `instant`, `next_turn`, or phone-clock minutes `1` to `720` (presets: `5m`, `15m`, `30m`, `60m`, `120m`) | `instant` | `instant`: delivers in the same passage or tick. `next_turn`: queues for the receiver's next passage or reply. Phone-clock minutes queue in `pendingLinkEchoes[]` with `deliverAtTs = nowTs + delayMinutes` on Hook B's clock (real-time minutes fallback when phone clock is off) |
| `knowsSource` (`knows`) | `true`, `false` | `true` | Whether the receiver knows who caused the sensation or feels it as unexplained |
| `note` | Optional short text, up to 120 chars | empty | Flavor note for context (for example, `"linked twin rings"`) |

Transmission rules:

- **What transmits:** Direct `excitation` gains, `composure` jolts, sustained `setStimulus` ticks (so a remote vibe on person A is felt by person B), and climax spikes.
- **Receiver autonomy:** Transmitted sensation still passes through the receiver's own `drive`, `focusBrake`, `riskBrake`, and `no_pleasure` checks.
- **Single-hop loop prevention:** Direct stimulation on a source propagates one hop to linked receivers (`propagated: true`). Echoes never re-propagate along outgoing links during the same passage or tick. This prevents infinite feedback loops on `two_way` links or chains while still allowing mutual buildup (and safe `resonance`) when both partners receive direct input.
- **Link conflict checks:** `mutual_lock` and `resonance: true` apply only to `two_way` links and are ignored with a warning on `one_way`. `mutual_lock` also requires `delay: "instant"` (warns in UI and ignores non-instant lag for the climax unlock check). If either endpoint of a `mutual_lock` link has `orgasm_lock`, `no_pleasure`, or `numbed` (including via `setModifier`), Pulse flags a conflict warning and degrades `mutual_lock` to `edge_only` until the blocking trait is removed.
- **Delayed delivery and edge cases (`pendingLinkEchoes[]`, capped at 40):**
  - Time-delayed echoes (`deliverAtTs !== null`) deliver on `naiphone:clock:tick`, `naiphone:narrative:passage`, or `app:open` when `nowTs >= deliverAtTs` and emit `naiphone:intimacy:event` (`link_echo_delivered`).
  - `next_turn` echoes (`deliverAtTs === null`) deliver **only** on the next `naiphone:narrative:passage` involving `toId` and emit `naiphone:intimacy:event` (`link_echo_delivered`). If no passage involving `toId` arrives within 60 phone minutes (or 60 real minutes when the phone clock is off), Pulse expires the echo.
  - Undoing a story passage or removing chat messages cancels matching pending echoes (by `sourcePassageHash` or `sourceMsgIds`).
  - Deleting a link or contact clears its pending echoes.
  - Backward clock jumps cancel echoes created ahead of the rolled-back clock. Large forward jumps (`deltaMinutes >= 120`) drop stale echoes that expired more than 60 minutes before the new `nowTs` so overnight skips never dump a backlog of old touches.
- **Adult gate and suppression:** A link activates only when adult content is on and both `fromId` and `toId` pass `isAdult`. A suppressed chat or scene (section 3) never fires outgoing link echoes and never renders incoming `recentLinkEcho`.
- **Off-screen hit memory (`offscreenLinkHits[]`, capped at last 5 per contact):** Applies to contacts (`entityId !== personaId`; the player sees hits on their own persona directly in Pulse and banners). When a link echo (instant or delayed) lands on a contact who is **not** in the active passage or scene, Pulse saves it under `personas[personaId].physiology[entityId].offscreenLinkHits` (expiring after 48 phone hours, or 24 real hours when the phone clock is off). Consecutive hits from the **same `linkId` at the same `place` within 15 minutes** coalesce into one updated entry keeping the highest severity reached (for example, `"sustained phantom touch building to edge"` or `"pushed to climax"`). Each entry stores `id`, `linkId`, `atTs`, `displayTime` (formatted phone-clock time), `place` (Hook D `locationName` plus optional `areaName` when available), `wasPublic`, `fromId`, `knowsSource`, `summary` (plain-word `feel`, `anatomyMap`, `strength`, `bleed`, `polarity`, and whether it hit `edge` or `climax`), `seen` (starts `false`), and optional `sourcePassageHash` / `sourceMsgIds` for joint undo. On the contact's next adult-eligible chat or story scene, Pulse injects up to the 3 newest unseen hits (naming the source only when `knowsSource` is `true`). Once a passage involving that contact arrives, those injected hits flip to `seen: true` (restored to `false` if that reply is undone or redone). Suppressed chats or scenes (section 3) omit the hits and keep `seen: false`.
- **Joint undo:** Receiver deltas and saved off-screen hits record inside the same `appliedStory` or `appliedChat` entry as the source passage, so undo and redo roll back both characters together.

## 6. Pair chemistry and history

Pulse stores one pair record for each `contactId|personaId` key:

| Field | Range / cap | Meaning |
| --- | --- | --- |
| `familiarity` | 0 to 100 | Rises by `+2` per heated exchange (capped `+10` per phone day per pair) and `+8` per completed encounter (`counted === true`). Shifts tone from nervous novelty toward learned rhythm and softens brakes (`>= 60` gives `−10`; `< 20` adds `+20` risk / `+15` focus) |
| `tension` | 0 to 100 | Unresolved sexual tension. Rises when a heated scene ends without release (or partially after solo sexting), or during coiled-spring tension. Decays −10 per phone day on Hook B |
| `learned` | Up to 8 notes | Short facts about what works for this pair (for example, "loses poise when the neck is kissed"). Editable and deletable by the player |
| `totals` | counters | `encounters`, `sextingSessions`, and `lastIntimateTs` |

When `tension >= 40` outside an active scene, Pulse emits a brief lingering-tension cue in the next chat or meeting (for example, "still distracted by the unresolved tension from earlier").

**Scope note.** Draft 3 tracks pair chemistry only for `contactId|personaId`. In group scenes, two contacts without a pair record use their own profiles and the shared scene state.

## 7. Mode-aware scene engine

In API `1.13`, `naiphone:narrative:passage` carries `contactId`, `threadId`, `isGroup`, `memberIds` (live room members for Location Chat), `msgIds`, and `inPerson`. Pulse selects the mode as follows:

- `source === "story"` → `"story"` (`sceneKey = "story"`, uses the same stage list as `in_person`: `tension` → `foreplay` → `escalation` → `peak` → `afterglow`). Pulse finds active adult contacts by matching passage text against contact names and lorebook keys, plus co-located Hook D contacts (capped at 4).
- `inPerson === true` (Location Chat or Scene Card `together === true`) → `"in_person"` (`sceneKey = threadId`).
- Otherwise → `"sexting"` (`sceneKey = threadId`). Pulse never treats `source === "rp"` alone as in-person.

**Scene-mode switch (`naiphone:scene:switched`).** Pulse listens to NAIPhone's `naiphone:scene:switched` `{ characterId, personaId, inPerson }` (Hooks 1.8). Because this message carries no `threadId`, Pulse matches the one-to-one scene where `isGroup === false` and `contactId === characterId`. When a heated `sexting` chat moves in person (`inPerson: true`), Pulse transitions the scene to `in_person` while keeping `arousal` and `excitation`, refreshes Hook D privacy, and runs the brake-release surge check if they just met in a private room. When they part ways (`inPerson: false`), the scene transitions back to `sexting` and clears `position` / `selfTouch` continuity.

**Per-chat mute.** Any thread in `personas[personaId].mutedThreads` skips all Pulse tracking, context output, link echoes, and status bar button rendering for that persona.

### 7.1 Sexting mode (apart)

Scene stages: `banter` → `flirting` → `suggestive` → `explicit_tease` → `mutual_play` → `wind_down`.

Sexting cues respond to `arousal`, `composure`, and the contact's `sexting` style:

- At low composure, replies shorten, drop capitals, hesitate, or include small typos.
- At high poise, replies stay deliberate, teasing, and composed even as arousal climbs.
- When privacy is `semi_private` or `public`, prompts add phone-screen discretion cues (hiding the screen, delayed replies, biting back reactions).
- Active `brakeReasons` shape texting naturally, and clearing a brake triggers the brake-release surge (section 4.1).
- **Self-touch (`selfTouch`: `"none"` | `"hidden"` | `"open"`).** Tracks whether the character is touching themselves while texting:
  - `hidden`: touching themselves without telling the other person yet. Adds a distracted, one-hand typing cue (shorter bursts, pauses, typos, biting back admissions) and raises **Risk brake** if others are nearby.
  - `open`: openly touching themselves or mutual play. Adds a one-hand texting cue, keeps hand continuity across turns, and applies a steady additive tick (`+6` `excitation` base, scaled by `drive` and `speed`, and `+2` `sensitivity`) separate from Tier 1 / Tier 2 passage deltas so Tier 2 replacement never wipes it.
- **Organic urge.** When `arousal >= 55`, `composure <= 45`, and `privacy === "private"` (`riskBrake <= 35`), Pulse cues that the character feels the urge to touch themselves. Pulse skips this urge when blocked by `limits`, a locked chastity device (Hook A), or Needr `soloOutlet === "never"`.

### 7.2 In-person mode (together and Location Chat)

Scene stages: `tension` → `foreplay` → `escalation` → `peak` → `afterglow`.

Per-participant fields under `scene.byParticipant[entityId]`:

| Field | Cap | Purpose |
| --- | --- | --- |
| `position` | 120 chars | Short factual physical position |
| `displaced` | Up to 6 items | Garments still worn but shifted (for example, "shirt pushed up", "skirt hiked"). Removed garments belong to Dressr |
| `bodyCues` | Up to 4 items | Short observable cues (for example, "flushed chest", "ragged breath", "trembling") |
| `selfTouch` | `none` \| `hidden` \| `open` | Tracks whether the character uses their own hand during an encounter (to boost their own pleasure, assist with `hard_to_peak`, tease, or stay busy during a multi-partner scene). Applies the same additive tick (`+6` `excitation` base and `+2` `sensitivity`) separate from Tier 1 / Tier 2 text deltas, keeps hand continuity across turns, and resets to `"none"` on climax, cool down, or scene end. Skipped if blocked by `limits`, a locked chastity device, or Needr `soloOutlet === "never"` |
| `privacy` | `private` \| `semi_private` \| `public` | Per-participant privacy so in `sexting` (apart) each person's `riskBrake` reflects their own location. Co-located `in_person` and `story` participants share the same resolved room privacy |
| `heatedTurns` | integer | Heated passages logged for this participant in the current scene (resets on scene start/end) |
| `sceneClimaxCount` | integer | Per-participant climaxes in this scene (resets on scene start/end) |
| `peakArousal` | 0 to 100 | Per-participant highest arousal reached in this scene |
| `counted` | boolean | Whether this participant's scene already counted toward `pair.totals` |

**Privacy rule (from Hook D).** Mapr sends `naiphone:location:invalidated`, and Pulse then calls `getEffectiveLocation` (`appId: "pulse"`, `allowLiveQuery: false`) for the persona and each tracked contact:

- `public`: `isPublic === true`, or an outside character (not in `participantIds`) shares the same `locationId` and sub-zone.
- `semi_private`: `isPublic === false` and (an outside character is at the same `locationId` in a different sub-zone, or `placeCategory` is set and is neither `"home"` nor `"private"`, or manual override).
- `private`: `isPublic === false` and (`placeCategory` is `"home"`, `"private"`, or empty) and no outside character is at the same `locationId` (or manual override).

When `privacy` is `semi_private` or `public`, prompts emphasize hushed voices, listening for footsteps, hidden touches, and keeping composure around others.

### 7.3 One-shot beat nudges, Stop / Pull back, and reply delay

The player can queue one beat nudge for a scene from Pulse or the in-chat Quick Modal:

- Presets: **Hold back / Edge**, **Lose composure**, **Take the lead**, **Tease slower**, **Keep quiet / Hidden**, **Ease brakes / Reassure**, **Touch self / Assist**, and **Shift to afterglow**.
- Custom note: free text up to 140 characters.

**Stop / Pull back.** A dedicated one-tap button in the Quick Modal and Scene screen queues a respectful wind-down / aftercare beat, clears active stimuli and `selfTouch`, and cools `excitation` and `arousal` smoothly without an abrupt cut.

**Ease brakes / Reassure** softens active soft brakes for that beat and never overrides hard limits. **Touch self / Assist** cues the character to touch themselves (discreetly or openly) to raise their own pleasure or tease, still respecting `limits`, locked devices, and the agency rule. Pulse consumes the queued nudge after the next matching passage arrives, saves it in `appliedChat` as `usedNudge`, and restores it if the player redoes or deletes that reply.

**Reply delay.** `naiphone:narrative:passage` arrives *after* the AI reply finishes. Thus, an in-text action (such as locking a door) triggers its brake-release surge starting on the *following* reply. For same-turn effect, use the Quick Modal (`💓` button) before sending.

### 7.4 Multi-partner scenes (1.0)

Pulse supports multi-partner scenes in 1.0 across group chats, Location Chat, and multi-character story scenes:

- Each scene stores `participantIds` (all adult-eligible contacts active in that scene), shared `mode`, `stage`, `paceLock`, `nudge`, and per-participant `byParticipant[entityId]` (including `privacy`, `heatedTurns`, `sceneClimaxCount`, `peakArousal`, and `counted` so one partner climaxing never cancels another partner's unresolved tension and sexting partners keep separate privacy).
- Context output caps active participants at 4 per reply (most recently active first) to bound token cost.
- Multi-partner safety (section 3) suppresses all Pulse context if any member of the chat or in-person room fails `isAdult`.

### 7.5 Anti-cliché realism cues

A setting (default on) appends one short craft line that matches the active `vocab` (`sensual`, `natural`, or `crude`) and `voice`. It directs the AI to anchor reactions in concrete physical detail (breath, heat, weight, grip, eye contact, and pauses), avoid repetitive stock erotica phrases, and match the current stage and composure.

### 7.6 Scene start and end lifecycle

- **Start:** A scene activates **only** on an active trigger: a passage hitting Tier 1 or Tier 2 for an adult contact, a manual tap or nudge in Pulse, or `naiphone:scene:switched` from an active heated chat. Standing `arousal >= 20` alone (including `heat_cycle`'s baseline floor) never auto-starts a scene. Starting a scene initializes each participant's `heatedTurns = 0`, `sceneClimaxCount = 0`, `peakArousal = currentArousal`, `selfTouch = "none"`, and `counted = false`.
- **Counted:** Per participant, once `peakArousal >= 40` and `heatedTurns >= 2` (or `sceneClimaxCount >= 1`), `counted` flips to `true` and Pulse increments `pair.totals.encounters` (for `in_person` / `story`) or `pair.totals.sextingSessions` (for `sexting`), adds `+8` `familiarity`, and sets `pair.totals.lastIntimateTs = nowTs`.
- **End:** A scene ends after 60 phone minutes (or 2 real hours when the phone clock is off) with no passage and no active stimulus, or when the player taps **End scene** / **Cool down**. On end, for each participant:
  - If `peakArousal >= 45` and `sceneClimaxCount === 0`, Pulse adds `round((peakArousal - 30) * 0.5)` to `pair.tension` (capped at 100).
  - If `mode === "sexting"` (apart), `peakArousal >= 45`, and `sceneClimaxCount >= 1`, a solo release only partially relieves longing to meet in person: Pulse adds `round((peakArousal - 30) * 0.25)` to `pair.tension` (capped at 100).
  - `excitation` and `arousal` drop to the character's resting floor (`0`, or `50` / `45` under `heat_cycle`), so a finished scene cannot immediately restart and recount.
  - `heatedTurns` resets to `0`, `sceneClimaxCount` resets to `0`, `peakArousal` resets to `0`, `selfTouch` resets to `"none"`, and `overstimulated` clears.

## 8. Passage detection, AI analyzer, and undo safety

Pulse listens to `naiphone:narrative:passage` and runs a two-tier pipeline.

### 8.1 Tier 1: zero-cost heuristic (always on)

Fixed word and pattern lists scan each passage with these numeric defaults:

| Cue | Default change (before profile scales) |
| --- | --- |
| Teasing / flirting | `+6` `excitation` |
| Touch / foreplay | `+10` `excitation`, `+3` `sensitivity` |
| Explicit escalation | `+15` `excitation`, `+5` `sensitivity` |
| `turnOns` / `erogenous` match | `+8` `excitation`, `−8` `focusBrake` per term (capped `+16` / `−15` per passage; `+20` `excitation`, `−15` `composure` with `voice_trigger`) |
| Denial / edging | `+6` `excitation`, `+6` `sensitivity` |
| Brake trigger (rushing, awkwardness, `turnOffs`, interruption) | `+20` `focusBrake` (or `+20` `riskBrake` for interruption), `−8` `excitation` |
| Brake release (locking door, privacy, reassurance, gentle pacing) | `−25` `focusBrake` (reassurance/pacing) or `−30` `riskBrake` (privacy/lock) |
| Self-touch start / stop | sets `selfTouch` to `"open"` or `"hidden"`, clears on stop or climax |
| Wind-down / stop | `−15` `excitation`, `−10` `arousal` |
| Climax | sets `pendingClimax: true` if Tier 2 is queued (commits once Tier 2 confirms `climax: true`, or as fallback if Tier 2 is `Off`, fails, or times out) |

Pulse clamps Tier 1 changes per passage (at most `+20` `excitation` unless climax, and `[-20, 20]` on brakes).

**Group-passage attribution.** In group chats, Location Chat, and multi-character `"story"` passages, each `Name: text` line applies cues at `1.0×` to its speaker (if adult contact) and to any other adult participant named in that line (by display name or lorebook key). A line naming no specific partner applies at `1.0×` to the active speaker or last-addressed contact and at `0.5×` ambient weight to other active adult participants in the same `in_person` or `story` scene. Both Tier 1 and Tier 2 also update `physiology[personaId]` (using `personas[personaId].body` scales) whenever the adult persona participates in a heated passage. When Tier 2 runs, its explicit per-`characterId` array overrides Tier 1 attribution.

**Tier 1 stage mapping (Pulse 1.0.0).** Overridden whenever Tier 2 runs in `1.1.0`:

- `in_person` / `story`: `tension` (`arousal < 35`), `foreplay` (`35–59` or touch cue), `escalation` (`60–84` or explicit cue), `peak` (`>= 85` or climax), `afterglow` (active `afterglowUntilTs` and `arousal < 50`).
- `sexting`: `banter` (`arousal < 20`), `flirting` (`20–34`), `suggestive` (`35–54`), `explicit_tease` (`55–74`), `mutual_play` (`>= 75` or `selfTouch === "open"`), `wind_down` (active `afterglowUntilTs` and `arousal < 50`, or wind-down cue).

### 8.2 Tier 2: optional AI scene analyzer (`budgetGenerate`)

Setting values:

- `Off`: Tier 1 only.
- `Heated only` (default): runs when any participant has `arousal >= 30` or Tier 1 matched, at most once every two exchanges.
- `Always`: runs on every non-empty passage involving adult contacts.

**Tier 1 + Tier 2 interaction, climax guard, and race guard.** Tier 1 applies non-climax changes immediately so live UI stays snappy. When Tier 2 is queued for a passage, Tier 1 sets `pendingClimax: true` and defers all climax side effects (`naiphone:intimacy:event`, Needr `applyEvent`, refractory drop, `sceneClimaxCount++`) until Tier 2 confirms `climax: true` (or as fallback if Tier 2 fails or times out). Tier 2 runs serialized per `sceneKey` in a 1-deep "latest only" queue; if a newer passage arrives for the same `sceneKey` while Tier 2 is waiting or running, Pulse drops the stale Tier 2 result. If Tier 2 returns a valid result for the current passage, Tier 2 **replaces** Tier 1's numeric deltas (never stacks on top of Tier 1, and never wipes the separate `selfTouch` passive tick). If Tier 2 fails or times out, Tier 1 stays.

Clamps for Tier 2 per character: `excitationDelta` in `[-25, 25]`, `focusBrakeDelta` and `riskBrakeDelta` in `[-30, 30]`, `staminaDelta` in `[-25, 10]`. Arousal and composure derive from the Dual-Control formulas (section 4.1).

The analyzer prompt (`pulse_analyze`, registered via `registerLlmInstructions`) returns compact multi-character JSON:

```json
{
  "stage": "foreplay",
  "characters": [
    {
      "characterId": "char_mira",
      "excitationDelta": 10,
      "focusBrakeDelta": -4,
      "riskBrakeDelta": 0,
      "staminaDelta": -3,
      "brakeReasons": ["thin walls"],
      "position": "sitting on the edge of the bed",
      "displacedAdd": ["sweater pushed up"],
      "displacedClear": [],
      "bodyCues": ["flushed cheeks", "short breath"],
      "marksAdd": [],
      "selfTouch": "none",
      "climax": false,
      "learnedCandidate": ""
    }
  ]
}
```

Each optional `marksAdd` item has `{ text, kind: "mark" | "aftermath", clearsOnBathe?: true }`.

Pulse also registers `pulse_profile_suggest` so the player can customize both prompts in the Instructions manager.

### 8.3 Branch-safe undo (story and chat)

Undo storage is split so an undo never deletes the data needed to roll back:

- **Rollback math:** For numeric meters (`excitation`, `arousal`, `composure`, `sensitivity`, `stamina`, `focusBrake`, `riskBrake`, `familiarity`, `tension`), undo **subtracts the recorded delta** (`clamp(current - delta, 0, 100)`) so intervening clock decay or external ticks stay intact. For discrete state (`stage`, `position`, `displaced`, `bodyCues`, `marks`, `selfTouch`, `refractoryUntilTs`, `afterglowUntilTs`, `overstimulated`, `sceneClimaxCount`, `offscreenLinkHits`, `usedNudge`), undo restores the saved `before` snapshot.
- **Story passages:** `api.v1.historyStorage["pulse_passages_v1"]` stores **only** the last 60 story-passage hashes (`string[]`). `api.v1.storyStorage["pulse_state_v1"].appliedStory` stores the corresponding `{ personaId, hash, deltas, eventId?, usedNudge? }` records. On each story passage and `app:open`, any entry in `appliedStory` newer than the last hash still present in `pulse_passages_v1` (and missing from it) was undone: Pulse rolls back its `deltas` strictly inside `personas[entry.personaId]`, restores `usedNudge` if present, and sends `revert` to Needr for each link release of that passage (since 1.1.6, see below).
- **Chat batches:** Chat batches never enter `pulse_passages_v1`, because a story undo does not remove chat messages. `storyStorage.appliedChat` stores the last 40 `{ personaId, threadId, msgIds, deltas, eventId?, usedNudge? }` records. When the host broadcasts `naiphone:thread:messagesRemoved` (`{ contactId, threadId, msgIds, reason }`), Pulse rolls back matching entries strictly inside `personas[entry.personaId]`, restores `usedNudge` when `reason === "redo"` or a reply is deleted, reads the player's message again when it stays in the chat (the next reply then joins it), and sends `revert` to Needr for each link release that the rest of the batch no longer causes.
- **Releases in Needr (since 1.1.6):** The undo record notes the `eventId` of each release that Pulse sent to Needr: a `climax` or `solo_climax` event of another app, and an instant link climax of an off-screen character. The undo sends `naiphone:needs:applyEvent` with `event: "revert"` and the same `eventId`. The preview of a Redo sends nothing. Needr keeps the values for `revert` in memory only, so after a reload of the page Needr ignores it. A manual **Log climax** and a delayed echo have no undo in Pulse, so their releases stay.

## 9. Context output and prompt caching

Pulse splits its output into two compact blocks so NovelAI prompt caching stays effective:

1. **Static profile and pair block** (~50 to 70 tokens per contact). Sent with `chatPlacement: "system"` so it sits in the fixed top portion of chat prompts. Holds `dynamic`, `pacing`, `sexting` (included via `threadSections` only for texting/DM threads), `voice`, `vocab`, plain-word drive and brake tendencies (never clinical acronyms), `turnOns`, `erogenous`, `turnOffs`, `limits`, `afterglow`, `familiarity`, `learned` notes, any active fantasy `traits` or `fantasyNote`, and the agency rule (written once here, never repeated in the tail block).
2. **Dynamic live-scene block** (~70 to 105 tokens per contact). Sent with `chatPlacement: "reply_note"` using `threadSections` (strictly scoped to each `threadId`, never leaking across unrelated chats) for Messenger/RP, and in `app:set-context` `sections` for the main story. Uses plain words only (never raw numbers).

Total budget: roughly 120 to 175 tokens for one active character, plus 80 to 100 tokens per additional active group participant (capped at 4).

**Three-tier silence rule & static profile timing.** To prevent horny drift in ordinary chats:

- **Full intimate mode (static profile block + dynamic scene block):** Emits only when genuinely heated (`arousal >= 20`, `afterglowUntilTs` active, an active stimulus, `selfTouch !== "none"`, `recentLinkEcho` active within 15 minutes, or `nudge` non-empty). Players may switch **Static profile timing** to `Always` in Settings to send the static block at all times.
- **Active stimulus without a scene (1.1.3):** A stimulus with `intensity > 0` that is not expired always emits the full block, and no scene is necessary. It does not create a scene record.
  - Wearer is a contact: the block goes to the DM of the contact, each group with the contact as a member, Location Chat when the contact is there, and the main story (as `sections`, so only while the contact is in the story scene).
  - Wearer is the player: the block goes only to the chats of contacts in the same room, Location Chat, and the main story.
  - Places from Mapr decide between `in person` and `apart` when no scene is active.
  - The adult gate, muted threads, and the `storyContext` / `chatContext` settings still apply.
- **Brief ambient whisper (tail `reply_note` ONLY, ~15 to 25 tokens, NO static profile block):** When a chat is calm (none of the full-mode triggers apply), Pulse emits at most one short tail line when applicable:
  - unseen `offscreenLinkHits` (up to 3 hits, flips `seen: true` after 1 reply),
  - visible `marks` (only in `in_person` or `story`, never over `sexting` apart),
  - lingering `tension >= 40` (emitted **once** on the first reply of a new session or after 4+ phone hours apart, tracked via `pair.lastTensionCueTs`, never repeated on every mundane message for days).
- **Silent:** Everything else emits zero text.

Whenever **any** full dynamic block is emitted (including in the main story or the 9.1.11 fallback), Pulse always emits the static block (or appends the agency rule directly) so the agency rule is never dropped.

**Dynamic block priority trim order** (if stacked lines exceed ~110 tokens per character): keep `Mood` / `Stage`, `Beat` (nudge), `Drive & brakes`, `Stimulus` / `Shared sensation` / `Earlier link hits`, `Position` / `Displaced` / `Self-touch`, `Marks`, then trim `Realism` and `Cues` first.

When a character has unseen `offscreenLinkHits`, Pulse includes up to the 3 newest hits in one compact line: `Earlier link hits: 11:15 AM at Larkfield Cafe (public), hit with amplified phantom touch from Alex; 1:40 PM at Office, pushed to the brink (edge only).`

Example sexting dynamic block (~75 tokens):

```
[ Intimate state: Mira (sexting, apart) ]
Mood: aroused, composure cracking. Stage: explicit tease.
Drive & brakes: strong pull, risk brake on (others nearby) — holds back, hides screen.
Sexting: flustered bursts, pauses, shorter texts when pushed; apart for now.
Beat: hold back, keep teasing instead of finishing yet.
```

Example in-person dynamic block (~95 tokens):

```
[ Intimate state: Mira (in person) ]
Mood: heavily aroused, low composure, sensitive. Stage: escalation (build slow, hold near edge).
Drive & brakes: risk brake just dropped (alone now) — built-up tension breaks fast.
Position: pinned lightly against the kitchen counter.
Displaced: cardigan off one shoulder; skirt hiked up.
Shared sensation: linked to Alex (amplified phantom touch, converted, mood bleed, delayed echo, can climax).
Cues: flushed neck, shaky exhale, tight grip.
```

## 10. Cross-app integrations

| App / Hook | Direction | Behavior |
| --- | --- | --- |
| Hook A (Dressr) | Read + events | Subscribe to `naiphone:outfit:coverageUpdated` and call `queryCoverage`. Ignore diffs where `isBaseline === true`. Trigger zones are `chest`, `nipples`, `groin`, and `butt` (not `thighs`, which ordinary shorts trigger), plus intimate flags (`isTopless`, `isBottomless`, `isNude`, `isBraless`, `isCommando`, `hasSheerOuter`, `lifted`, `open`). Each newly exposed zone adds `+10` `excitation`; each intimate flag adds `+8` `excitation` (combined cap `+20` per snapshot). **Direction:** when a contact exposes, the persona's drive rises (and a `shy` contact at `familiarity < 40` gets `+20` `focusBrake` `"self-conscious"`). When the persona exposes, co-located adult contacts' drive rises. Removed garments clear matching items from `displaced` |
| Hook B (Clock) | Read + events | Subscribe to `naiphone:clock:tick` for decay, timestamp expiration, stamina recovery, marks expiry, and daily tension decay (section 4.3) |
| Hook D (Mapr) | Read + events | Subscribe to `naiphone:location:invalidated`, then call `getEffectiveLocation` (`appId: "pulse"`, `allowLiveQuery: false`) to derive `privacy` (`private`, `semi_private`, or `public`, section 7.2) and clear `clearsOnBathe` aftermath marks when `areaName` or `locationName` matches `/\b(bath|bathroom|shower|tub|spa|hot\s+spring|onsen)\b/i`. `semi_private` and `public` press **Risk brake** (or **Accelerator** when `risk_thrill` is `true`) |
| Scene switch | Read | Subscribe to `naiphone:scene:switched` (Hooks 1.8) to transition scenes between `sexting` and `in_person` while preserving heat (section 7) |
| Deleted contacts | Cleanup | When `host:ready` arrives after a contact deletion, call `getContacts({ includeHidden: true })` (so hidden contacts are never treated as deleted). Prune confirmed-deleted IDs (excluding any persona ID) from `profiles`, `pairs`, `personas[*].physiology`, `personas[*].scenes`, `personas[*].links`, `personas[*].pendingLinkEchoes`, `stimuli`, `modifiers`, and `offscreenLinkHits` |
| Needr | Bidirectional (deduped) | Subscribe to `naiphone:needs:pushSnapshot`. On scene start, Needr `arousal` adds `+8` (`want`), `+16` (`need`), or `+25` (`urgent`) `excitation`, and `intimacy` at `need`/`urgent` with a partner adds `+10` `excitation` and `−10` `focusBrake`; high `tiredness`/`hunger` nudges **Focus brake** (section 4.1). Because Needr already scans `naiphone:narrative:passage`, Pulse **never** forwards passage-detected climaxes or arousal shifts to Needr. Pulse sends `naiphone:needs:applyEvent` **only** for: (1) manual **Log climax** taps (`release` with `withPartner: true` when in an active `in_person` or `story` scene with a partner; `solo_release` when in `sexting`, alone, or outside an in-person scene), (2) inbound third-party `naiphone:intimacy:*` events from apps that do not already notify Needr (skipping Streamr), or (3) link-triggered climaxes (`force_sync`, `can_climax`, or delayed echo) on a contact who was **not** in the source passage (`solo_release`, unless co-located in an active in-person scene with a partner) |
| Streamr | Yield ownership | While Streamr broadcasts an active adult stream (`naiphone:stream:pushState` with `mood.arousal`, marked for Core with `targetScriptId`), Streamr owns the streamer's live arousal and composure. Pulse pauses passage-driven updates for that streamer until `naiphone:stream:clear`, `endedByStreamer: true`, or a state without `mood.arousal` or with another streamer |
| Hex | Read only | Call `getHexState` with `consume: false` (never `consume: true`). Read numeric `dials` (API `1.13`, falling back to `readout` text on older hosts). `arousal` dial (`1–10`) adds `dial * 3` to the `excitation` floor (up to `+30`) and `dial * 2` to the `arousal` floor; `drunk` dial (`1–10`) softens `focusBrake` and `riskBrake` by `−(dial * 3)` (up to `−30`) without overriding hard limits or the agency rule |
| Chastity device | Read via Hook A | Check the persona's Hook A outfit/wardrobe for a locked chastity device and reflect it in a short persona block after the contact blocks, for `in_person` and `story` scenes only (a contact who is apart does not see it) |
| Other apps | Two-way bus | Full `naiphone:intimacy:*` protocol for events, ongoing stimuli, modifiers, links, snapshots, and milestones (section 10.1) |

### 10.1 Cross-app intimacy bus (`naiphone:intimacy:*`)

Other external apps (such as a remote vibrator controller, a Streamr tip-vibe, a body-mod app, or a status effect from a game app) communicate with Pulse through a neutral, two-way protocol.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:intimacy:ready` | Pulse → all | `{ providerId: "pulse", apiVersion: "1.0" }` at startup |
| `naiphone:intimacy:query` | any app → Pulse | `{ requestId, characterIds? }` |
| `naiphone:intimacy:result` | Pulse → caller | `{ requestId, snapshots, mutedThreadIds }` (adult-gated live state plus `profileSummary`: `{ toyResponse, hasOrgasmLock, hasNoPleasure, riskThrill, erogenousZones, limits, painToPleasure }`, active persona's `mutedThreadIds`, no explicit prose). **1.1.4:** after a mute or unmute, Pulse sends it to all with an empty `requestId` and empty `snapshots` |
| `naiphone:intimacy:pushSnapshot` | Pulse → all | `{ providerId: "pulse", characterId, arousal, arousalBand, stage, composure, sensitivity, overstimulated, excitation, focusBrake, riskBrake, brakeReasons, privacy, mode, sceneClimaxCount, inRefractory, inAfterglow, profileSummary, updatedAt }` (broadcast when arousal band, stage, brake status, or major state changes) |
| `naiphone:intimacy:event` | Pulse → all | `{ providerId: "pulse", characterId, kind: "edge_reached" \| "climax" \| "overstimulated" \| "brake_surge" \| "link_echo_delivered" \| "cooled_down", arousal, arousalBand, stage, updatedAt }`. **1.1.4:** `applyEvent` and the phone clock also send `edge_reached`, `climax`, `overstimulated` and `brake_surge`. Before, only a passage did |
| `naiphone:intimacy:applyEvent` | any app → Pulse | `{ characterId, personaId?, source, event, delta?, composureDelta?, brakeKind?, reason?, withPartner?, eventId? }` |
| `naiphone:intimacy:setStimulus` | any app → Pulse | `{ stimulusId, source, characterId, personaId?, controllerId?, intensity, pattern, audibleRisk?, edgingCap?, label, ttlMinutes? }` |
| `naiphone:intimacy:clearStimulus` | any app → Pulse | `{ stimulusId, source, characterId, personaId?, reason? }` |
| `naiphone:intimacy:setModifier` | any app → Pulse | `{ modifierId, source, characterId, personaId?, traitsAdd?, traitsSuppress?, erogenousAdd?, triggerWordsAdd?, scaleMods?, note?, ttlMinutes? }` |
| `naiphone:intimacy:clearModifier` | any app → Pulse | `{ modifierId, source, characterId, personaId? }` |
| `naiphone:intimacy:setLink` | any app → Pulse | `{ linkId, source, personaId?, fromId, toId, direction, transfer?, strength, feel, scope?, scopeZones?, climaxMode, anatomyMap?, bleed?, polarity?, resonance?, activeWhen?, delay?, knowsSource?, note?, ttlMinutes? }` |
| `naiphone:intimacy:clearLink` | any app → Pulse | `{ linkId, source, personaId? }` |

**Profile summary (`profileSummary`).** Since 1.1.6 it has two more fields, so that other apps can respect the hard limits. `limits` (`string[]`) holds the effective hard limits: the list that the player typed in Pulse, or else the `pulse:limits` tag. It is empty when there are none, and for the persona. `painToPleasure` (`boolean`) is `true` when the effective traits, with the modifiers, have `pain_to_pleasure`. A change of the limits alone sends no `pushSnapshot`, so an app that needs the current limits sends a `query`.

**Discrete events (`applyEvent`).** Supported `event` values:

- `excitation_delta` and `arousal_delta`: shift the Accelerator or arousal. Since 1.1.6 an optional `composureDelta` (clamped to `-40` to `40`) also shifts `composure`, on top of the drop that the arousal gain causes. A `revert` takes back both.
- `brake_delta` and `brake_release`: add or drop a `focus` or `risk` brake. The optional `reason` of a `brake_delta` becomes a brake reason chip. Since 1.1.6 Pulse ignores the `reason` of a `brake_release`, because it is not a reason for a brake. Dropping a heavy brake while `excitation >= 55` triggers a brake-release surge (section 4.1).
- `tease_cut`: deliberate sudden stop near the brink. Spikes `sensitivity` and unresolved `tension` instead of simply cooling off. Since 1.1.5 a `revert` takes it back.
- `climax` and `solo_climax`: log a release, start refractory and afterglow, and forward once to Needr if `source` does not already notify Needr.
- `revert`: undo a prior event by `eventId` (Pulse keeps the last 40 inbound events in memory for undo). Since 1.1.6 Pulse notes the whole change of an event once, with the rollback math of section 8.3. So a `revert` also takes back the release in Needr, and it brings back the climax count, refractory, afterglow, marks, overstimulation, brake reasons, and `tension`. The revert of an event that is not the newest one for that character keeps the current brake reasons, and the surge and peak flags.

**Sustained stimulation (`setStimulus` / `clearStimulus`).** For ongoing effects that span multiple messages and clock ticks:

- `intensity` runs from 0 to 100. `pattern` is `"steady"`, `"pulse"`, `"wave"`, `"random"`, `"escalate"`, or `"burst"`. `audibleRisk` is `"silent"`, `"quiet"`, or `"audible"`.
- Each stimulus stores an `expiresAt` timestamp (default 4 phone hours or 2 real hours, configurable via `ttlMinutes`). Pulse clears expired stimuli automatically on tick/open, and clears all stimuli from a script when that script unregisters.
- On each passage and per 10 phone-clock minutes on Hook B tick (when `effectiveDelta < 120`; on `effectiveDelta >= 120` Pulse clears active external stimuli first per section 4.3 so hours of stimulation never accumulate), active stimuli apply `rawExcGain = round((intensity / 100) * 14 * patternMult)` (where `patternMult` is `steady: 1.0`, `wave: 1.05`, `pulse: 1.15`, `escalate: 1.2`, `random: 1.25`, `burst: 1.35`, then multiplied by `toy_response` scale). Unpredictable patterns (`pulse`, `random`, and `burst`) also apply `−5` `composure` and `+15` `focusBrake` (`"distracted"`).
- When privacy is `semi_private` or `public`, `audibleRisk` adds to **Risk brake** (`silent: +0`, `quiet: +15`, `audible: +35`) to create coiled-spring public tension.
- Active stimuli during `refractoryUntilTs` follow the unified overstimulation rule in section 4.2 (`none` never; `sensitive` at `intensity > 10`; `short`/`normal`/`long` at `intensity >= 60`).
- When `edgingCap` is `true`, that stimulus caps `arousal` at `94` (`edge`) and blocks stimulus-driven auto-climax (overriding `let_peak` for that stimulus).
- Calling `clearStimulus` with `reason === "tease_cut"` while `arousalBand === "edge"` (85 to 99) counts as a `tease_cut`. Since 1.1.5 an optional `eventId` in this message lets `applyEvent` with `event: "revert"` take it back. Any other reason (such as `manual_stop`, `disconnect`, `battery_dead`, `out_of_range`, `persona_switch`, `time_skip`, `adult_off`, `stream_ended`, `overstimulated`, `climax`, `unequip`, `undo`, or `unregister`) clears the stimulus cleanly without raising sensitivity or tension.
- Pulse merges each active stimulus `label` (up to 110 characters, cut at the end of a word) directly into its dynamic `reply_note` block, so external apps do not emit competing context blocks.

**Layered external modifiers (`setModifier` / `clearModifier`).** Lets body-modification, chastity, hypnosis, or status-effect apps layer traits, zones, trigger words, or scale multipliers onto a character without overwriting the player's saved profile:

- `erogenousAdd` and `triggerWordsAdd` feed directly into Tier 1 passage scanning.
- `scaleMods` (`drive`, `focus`, `risk`, `sensitivity`, `toyResponse`, each clamped `0.25×` to `2.5×`) multiply the character's base scales.
- `note` (up to 120 chars; at most 2 active external notes per character) appends concisely to the context block.
- Optional `ttlMinutes` sets an `expiresAt` timestamp for temporary buffs or potions. Omitting `ttlMinutes` keeps an equipment or body-mod layer active until `clearModifier` or source script unregister.

**Guardrails.** Pulse enforces the 3-check adult gate on every inbound message that adds or changes state (and on both `fromId` and `toId` for `setLink`). Since 1.1.6 `clearStimulus`, `clearModifier`, and `clearLink` also work while the gate is closed, because they only remove state. The `tease_cut` effect of a `clearStimulus` still needs the open gate. Pulse defaults any omitted `personaId` to the currently active persona (`getPersona`), ignores unknown or non-adult characters, clamps per-event deltas, modifier multipliers, and link `strength` (`0.25×` to `2.0×`), clears a script's active stimuli, modifiers, and links on unregister or expiry, clears orphaned external stimuli on reload when their source script does not re-assert after startup discovery, lets the player manually remove (`×`) any external modifier, stimulus, or link chip in the UI, and never lets an external message override hard limits or the agency rule.

## 11. Generic host changes (API 1.13 — build first)

Today (NAIPhone 9.1.11, API `1.12`), `app:set-context` feeds only `src/story/context-injection.ts` (the main story). Build five small, generic host changes in API `1.13` first, before Pulse 1.0. None of them contain adult-specific logic in `src/`, and other apps (such as Recallr and Planr) can reuse them:

1. **Chat targets and `threadSections` in `app:set-context`:**
   - Optional `slot?: string` (default `"default"`). Key stored blocks by `appId + ":" + slot` so one app can maintain a static cached block and a dynamic tail block at the same time. Update `app:unregister` to iterate and delete **all** slots owned by `appId` (plus its chat button and visual tags).
   - Optional `target?: "story" | "chat" | "both"` (default `"story"`).
   - Optional `chatPlacement?: "system" | "reply_note"` (default `"system"`).
   - Optional `threadSections?: [{ threadId: string, body: string }]` (used for `target: "chat" | "both"` so chat-specific blocks stay scoped to their own `threadId` and never leak through `sharedBody`).
   - In `src/messenger/generation-context.ts`: include matching `chatPlacement: "system"` blocks in `systemBlocks`.
   - In `src/messenger/reply-notes.ts` (`replyNotesFor`): append matching `chatPlacement: "reply_note"` blocks at the tail.
2. **Enriched `naiphone:narrative:passage` and `naiphone:thread:messagesRemoved`:**
   - Add `msgIds`, `contactId`, `threadId`, `isGroup`, `memberIds` (for `LOCATION_CHAT_ID`, populate from live co-located room members `locationChatMembers`), and `inPerson` (`boolean` for chat batches, omitted for `"story"`) to `naiphone:narrative:passage`.
   - Broadcast `naiphone:thread:messagesRemoved` (`{ contactId, threadId, msgIds, reason }`) when the player deletes messages, swipes an alternative reply, or redoes a turn.
3. **Adult-content gating at read boundaries:**
   - Check `enable_adult_content` at every read boundary (context build, chat render, status bar build, image request, `app:open` / `app:command`, and background tick). While off, omit `app:set-context`, `app:set-chat-button`, and `app:set-character-visual-tags` for any `adultOnly: true` app.
   - Broadcast `host:adult-changed` `{ adultContentEnabled: boolean }` whenever a read boundary detects that the config value flipped.
   - Skip `adultOnly: true` chat blocks when any thread member fails `isAdult`, and skip `adultOnly: true` story blocks/sections when any non-adult character appears in the last 3000 characters of the story or at the persona's Hook D location.
4. **Messenger status bar button (`app:set-chat-button`):**
   - Payload: `{ appId, enabled, iconId?, emoji?, label?, active?, openMode?: "modal" | "app" }` (default `"modal"`).
   - Core renders enabled external buttons inside `src/messenger/conversation-view.ts` (`buildPhoneStatusBar` `extraLeft`, beside Director and CoT), hides them for `adultOnly: true` apps when adult content is off or when a thread member fails `isAdult`, and removes them on `app:unregister`.
   - When tapped, Core calls `sendExternalAppCommand(appId, "chat_status_bar", { contactId, threadId, isGroup, memberIds })` (fields arrive inside `params`) when `openMode === "modal"`, or calls `launchExternalPhoneApp(appId, "deep_link", { contactId, threadId, isGroup, memberIds })` when `openMode === "app"` (adding `"deep_link"` to the `reason` union).
5. **Hex dials on `getHexState` and live-scene visual tags (`app:set-character-visual-tags`):**
   - Add `dials` (`Record<string, number>`) to the `getHexState` RPC reply so external apps do not have to parse `readout` text.
   - Add `app:set-character-visual-tags`: `{ appId, adultOnly?, tagsByCharacterId: { [characterId]: { tags: string, updatedAt: number } } }`. Core applies these tags alongside `getConditions()` in `src/images/request-create-update.ts` **only** for live-scene surfaces (`messenger` chat photos, Roleplay snapshots, `camera` live shots, `streamr` live webcam, and live story painter shots), never static portraits, avatars, `dressr` try-ons, `bloomr` profiles, or `ourspace` profiles. Core enforces `adultOnly` and `isAdult` on each character before appending tags.

### Fallback on stock NAIPhone 9.1.11

If Pulse runs on an older host without API `1.13`, Pulse still runs without error:

- It injects live scene state into the main story through the existing `app:set-context` (`sections` and `sharedBody`).
- It still tracks story passages and displays a status line: "Main story context active; chat context, status bar button, and full undo require NAIPhone API 1.13."
- It provides a **Copy scene note** box for pasting into NAIPhone's built-in Director Whisper or Scene Card.

## 12. Screens

- **Suppression / silent status banner:** At the top of **Scene**, **In-chat quick modal**, and **Preview context**, whenever Pulse is suppressed or silent, show one plain status line naming the exact reason: `Adult content off`, `Persona fails age check` (with help text), `Thread has underage or unknown-age member`, `Thread muted` (with one-tap **Unmute**), or `Calm (below warmed threshold)`.
- **Lock screen (persona fails `isAdult`):** Shows `"Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Pulse."`
- **Scene (home):** Active partner cards with four bars (`arousal`, `composure`, `sensitivity`, `stamina`), one compact **Gas / Brake balance line** under the bars (tap to expand or clear active brake chips), mode/stage/privacy badges, pace lock selector (`build_slow` / `natural` / `let_peak`), per-participant **Self-touch** toggle (`Off` / `Hidden` / `Open`), position/displaced/body-cue/marks editors, one-shot beat nudge buttons plus custom text box, quick buttons (**Stop / Pull back**, **Log climax**, **Links**, **Cool down**, **End scene**, **Clear scene**) with one line that says what each end button does, and a collapsible **Preview context** debug panel showing the exact static + dynamic blocks and approximate token count. When no scene is hot, lists adult contacts sorted by `tension` and recent activity. A group scene tab shows the name of the group. **+ New scene** lists every adult contact. **1.3.2:** a calm chat shows a plain line ("Calm: Pulse adds nothing to this chat until arousal reaches 20%."), not a banner, and the expanded **Gas / Brake** line and the pace lock and self-touch rows each carry one short line that explains them.
- **In-chat quick modal:** Opened by tapping the optional `💓` Messenger status bar button when set to **Quick modal**. Shows active partner meter bars, the compact **Gas / Brake balance line**, pace lock toggle, **Self-touch** toggle (`Off` / `Hidden` / `Open`), one-shot beat nudge buttons, **Stop / Pull back**, quick **Log climax** (two taps) / **Cool down**, a **Mute Pulse for this chat** toggle, and an **Open full Pulse app ›** button. **1.3.2:** only the first open forces a host sync (`getHostInfo`, `getContacts`, `isAdult`). A tap inside the modal redraws it with the 8-second sync limit, so a tap does not wait for three host calls.
- **Contact Profile & Chemistry:** View and edit all profile fields (including optional `body`, plain-language **Drive**, **Focus brake**, **Risk brake**, **Risk thrill**, and **Toy response**), `turnOns`, `erogenous`, `turnOffs`, `limits`, `anatomy`, `familiarity` and `tension` bars, `learned` pair notes, and **Suggest profile from lorebook**. Includes a collapsible **Fantasy / Unrealistic** section (collapsed by default) for `stamina`, expanded `refractory` / `drive` / `focus` / `risk` / `pacing` values, `traits` checkboxes, and `fantasyNote`. Shows active external modifier and stimulus layers (`setModifier`, `setStimulus`) as chips naming their source app with a manual **Remove (`×`)** button so players can clear orphaned layers, and displays warnings when lorebook tags or traits conflict.
- **Shared Sensation Links:** The **Links** tab. **1.3.2:** the links modal is gone. **Links** on the Scene screen and **Shared links** on a profile open the tab with that character as **To**. **From** and **To** are one button each, and a tap opens the name list for that side only. A new link card shows Direction, Feel and Strength and a summary line. Delay, Climax mode, Anatomy map and the rest sit under **More link options**, each with one line that explains it. Typed delay, zones and note apply on any tap or Enter. Add, edit, or remove links (`from`, `to`, `one_way` / `two_way`, `transfer`, `strength`, `feel`, `scope` / `scopeZones`, `climaxMode`, `anatomyMap`, `bleed`, `polarity`, `resonance`, `activeWhen`, `delay` with `Instant` / `Next turn` / phone-clock presets `5m`, `15m`, `30m`, `60m`, `120m` or custom minutes, `knowsSource`, `note`). Shows external-app links (`setLink`) as chips naming their source app with a manual **Remove (`×`)** button, and lets the player view or clear saved `offscreenLinkHits` (time, place, summary, and seen/unseen badge).
- **Persona Body:** Choose **Your body** (`penis`, `vulva`, or `both`), edit persona Dual-Control profile fields (`poise`, `pacing`, `drive`, `focusBrakeSens`, `riskBrakeSens`, `riskThrill`, `toyResponse`) and stamina/refractory preference, open the collapsible **Fantasy / Unrealistic** section (for `traits` and `fantasyNote`), and view active persona meters and chastity status.
- **Settings:** Global vocabulary tone (`sensual` / `natural` / `crude`), simulation speed slider, AI analyzer mode (`Off` / `Heated only` / `Always`), **Static profile timing** (`When heated` / `Always`), anti-cliché realism toggle, **💓 button in Messenger chats** (`Off` / `Quick modal` / `Open Pulse`, default `Quick modal` since 1.3.2. A story that stored `Off` keeps it), integration switches (Dressr, Mapr, Needr, Streamr, Hex), story/chat context switches, and Lorebook Save/Load (`<<<PULSE_DATA>>>`, `1.1.0`).

## 13. Storage shape and `<<<PULSE_DATA>>>` lorebook format

```ts
// api.v1.storyStorage["pulse_state_v1"]
{
  schemaVersion: 3,
  clockMode: "phone" | "real",            // used to convert timestamps when clock toggles
  lastClockTs: number | null,             // last seen Hook B currTimestamp (detects sync rollbacks)
  settings: {
    vocab: "sensual" | "natural" | "crude",
    speed: number,                        // 0.5 to 2.0, default 1.0
    analyzer: "off" | "heated" | "always",
    staticProfileTiming: "when_heated" | "always",
    antiCliche: true,
    storyContext: true,
    chatContext: true,
    chatStatusBarButton: "off" | "modal" | "app",
    integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true }
  },
  profiles: {                             // static per-contact defaults/overrides
    [contactId]: {
      overrides: {
        body?, dynamic?, pacing?, poise?, voice?, sexting?, vocab?,
        refractory?, stamina?, toyResponse?, afterglow?, drive?, focusBrakeSens?, riskBrakeSens?, riskThrill?,
        turnOns?, erogenous?, turnOffs?, limits?, traits?, fantasyNote?, anatomy?
      }
    }
  },
  pairs: {                                // scoped per persona
    ["contactId|personaId"]: {
      familiarity: number,
      dailyFamGain: { dayKey: number, gained: number },
      tension: number,
      lastTensionCueTs: number | null,
      learned: string[],                  // up to 8
      totals: { encounters: number, sextingSessions: number, lastIntimateTs: number | null }
    }
  },
  personas: {                             // full per-persona isolation
    [personaId]: {
      mutedThreads: string[],
      body: {
        bodyWords: "penis" | "vulva" | "both" | null,
        poise?: "low" | "mid" | "high",
        pacing?: "glacier" | "slow_burn" | "steady" | "eager" | "instant",
        drive?: "none" | "low" | "mid" | "high" | "extreme",
        focusBrakeSens?: "immune" | "low" | "mid" | "high",
        riskBrakeSens?: "immune" | "low" | "mid" | "high",
        riskThrill?: boolean,
        toyResponse?: "weak" | "normal" | "strong" | "overwhelming",
        refractory?: "none" | "short" | "normal" | "long" | "sensitive" | "cascade",
        staminaPref?: "low" | "normal" | "high" | "endless",
        traits?: string[],                // up to 6
        fantasyNote?: string              // up to 160 chars
      },
      physiology: {                       // holds both contacts AND personaId
        [entityId]: {
          arousal: number,
          composure: number,
          sensitivity: number,
          stamina: number,
          excitation: number,             // Accelerator (0 to 100)
          focusBrake: number,             // Focus brake (0 to 100)
          riskBrake: number,              // Risk brake (0 to 100)
          brakeReasons: string[],         // up to 3 plain-word reasons
          justSurged: boolean,
          totalClimaxCount: number,
          overstimulated: boolean,
          refractoryUntilTs: number | null,
          afterglowUntilTs: number | null,
          marks: [{                       // up to 4 lingering marks/aftermath
            id: string,
            text: string,
            kind: "mark" | "aftermath",
            expiresAtTs: number,
            clearsOnBathe?: boolean
          }],
          stimuli: [{
            stimulusId: string,
            source: string,
            controllerId?: string,
            intensity: number,
            pattern: "steady" | "pulse" | "wave" | "random" | "escalate" | "burst",
            audibleRisk?: "silent" | "quiet" | "audible",
            edgingCap?: boolean,
            label: string,
            expiresAt: number,
            updatedAt: number
          }],
          modifiers: [{                   // non-destructive layers from external apps
            modifierId: string,
            source: string,
            traitsAdd?: string[],
            traitsSuppress?: string[],
            erogenousAdd?: string[],
            triggerWordsAdd?: string[],
            scaleMods?: Record<string, number>,
            note?: string,
            expiresAt?: number | null,
            updatedAt: number
          }],
          recentLinkEcho?: {              // expires after 15 minutes
            atTs: number,
            fromId: string,
            feel: "phantom_touch" | "vague_arousal",
            anatomyMap: "vague" | "converted" | "actual",
            strength: number,
            climaxMode: "edge_only" | "can_climax" | "force_sync" | "mutual_lock",
            bleed: "physical_only" | "mood_bleed" | "thought_flash",
            polarity: "normal" | "pain_to_pleasure" | "pleasure_to_ache",
            scope: "full_body" | "erogenous_only" | "genitals_only" | "custom",
            scopeZones?: string[],        // up to 5 when scope === "custom"
            delayed?: boolean,
            knowsSource: boolean,
            note?: string
          } | null,
          offscreenLinkHits: [{           // capped at last 5 per character; expires after 48 phone h / 24 real h
            id: string,
            linkId: string,
            atTs: number,
            displayTime: string,
            place: string,
            wasPublic: boolean,
            fromId: string,
            knowsSource: boolean,
            summary: string,
            seen: boolean,
            sourcePassageHash?: string,
            sourceMsgIds?: string[]
          }],
          lastUpdatedTs: number
        }
      },
      links: [{                           // shared sensation links scoped per persona
        linkId: string,
        source: "player" | "lorebook" | string,
        fromId: string,
        toId: string,
        direction: "one_way" | "two_way",
        transfer: "mirror" | "steal" | "split",
        strength: number,                 // 0.25 to 2.0
        feel: "phantom_touch" | "vague_arousal",
        scope: "full_body" | "erogenous_only" | "genitals_only" | "custom",
        scopeZones?: string[],            // up to 5 when scope === "custom"
        climaxMode: "edge_only" | "can_climax" | "force_sync" | "mutual_lock",
        anatomyMap: "vague" | "converted" | "actual",
        bleed: "physical_only" | "mood_bleed" | "thought_flash",
        polarity: "normal" | "pain_to_pleasure" | "pleasure_to_ache",
        resonance: boolean,               // two_way only
        activeWhen: "always" | "same_place" | "high_only",
        delay: "instant" | "next_turn" | number,  // phone-clock minutes 1 to 720
        knowsSource: boolean,
        note?: string,
        expiresAt?: number | null,
        updatedAt: number
      }],
      pendingLinkEchoes: [{               // capped at 40; driven by Hook B clock
        id: string,
        linkId: string,
        fromId: string,
        toId: string,
        deliverAtTs: number | null,       // null means next_turn
        createdAtTs: number,
        sourcePassageHash?: string,
        sourceMsgIds?: string[],
        payload: {
          rawExcGain: number,
          composureJolt: number,
          feel: "phantom_touch" | "vague_arousal",
          anatomyMap: "vague" | "converted" | "actual",
          bleed: "physical_only" | "mood_bleed" | "thought_flash",
          polarity: "normal" | "pain_to_pleasure" | "pleasure_to_ache",
          scope: "full_body" | "erogenous_only" | "genitals_only" | "custom",
          scopeZones?: string[],          // up to 5 when scope === "custom"
          climax: boolean
        }
      }],
      dismissedLoreLinks: string[],
      scenes: {
        [sceneKey]: {                     // threadId (chat) or "story"
          contactId: string,              // DM contactId (empty for "story" or group)
          isGroup: boolean,
          participantIds: string[],
          mode: "sexting" | "in_person" | "story",
          stage: string,
          paceLock: "build_slow" | "natural" | "let_peak",
          nudge: string,
          lastPassageTs: number,
          byParticipant: {
            [entityId]: {
              privacy: "private" | "semi_private" | "public",
              position: string,
              displaced: string[],        // up to 6
              bodyCues: string[],         // up to 4
              selfTouch: "none" | "hidden" | "open",
              heatedTurns: number,
              sceneClimaxCount: number,
              peakArousal: number,
              counted: boolean
            }
          }
        }
      }
    }
  },
  appliedStory: [                         // last 60 story passages (deltas live here, never in historyStorage)
    { personaId: string, hash: string, atTs: number, eventId?: string, usedNudge?: string, deltas: [{ target: string, kind: "delta" | "snapshot", delta?: number, before?: any, after?: any }] }
  ],
  appliedChat: [                          // last 40 chat batches (for thread message-removal undo)
    { personaId: string, threadId: string, msgIds: string[], atTs: number, eventId?: string, usedNudge?: string, deltas: [{ target: string, kind: "delta" | "snapshot", delta?: number, before?: any, after?: any }] }
  ]
}

// api.v1.historyStorage["pulse_passages_v1"]
// Story-passage hashes ONLY (follows undo). Never holds deltas or chat batches.
string[]                                  // last 60 hashes
```

**Lorebook data format (`<<<PULSE_DATA>>>`).** Matches NAIPhone's standard `## APP IGNORE` INI-style lorebook format (`docs/naiphone-lorebook-data.md`). Load matches by `lorebook_id` first and falls back to case-insensitive name so setups move cleanly between stories. In `1.1.0` (Phase 3), Lorebook Save/Load stays manual (it does not use `lorebookDataInMemory` or auto-save until a later phase):

```
## APP IGNORE
<<<PULSE_DATA>>>
[SETTINGS]
vocab: natural
speed: 1.0
static_profile_timing: when_heated

[PROFILE: Nyx]
lorebook_id: char_nyx
body: vulva
dynamic: tease
pacing: eager
refractory: none
stamina: endless
drive: extreme
focus: immune
risk: low
traits: energy_drain, pheromone_aura
note: skin warms and glows faintly near peak

[PERSONA: Alex]
lorebook_id: persona_alex
body: penis
refractory: short
stamina: high
traits: remote_sensitive
note: sensitized twin ring

[PAIR: Nyx | Alex]
familiarity: 65
tension: 40
learned:
  loses poise when the neck is kissed

[LINK: Alex -> Nyx]
direction: two_way
transfer: mirror
strength: amplified
feel: phantom_touch
scope: erogenous_only
climax_mode: mutual_lock
anatomy_map: converted
bleed: mood_bleed
polarity: normal
resonance: true
active_when: always
delay: instant
knows_source: true
note: linked twin rings
<<<END_PULSE_DATA>>>
```

## 14. Phases and work list

1. **Phase 1 — Host API 1.13 (generic, build first):** Add `slot`, `target`, `chatPlacement`, and `threadSections` to `app:set-context` (updating `app:unregister` to delete all slots per `appId`), wire chat blocks into `src/messenger/generation-context.ts` and `src/messenger/reply-notes.ts`, enrich `naiphone:narrative:passage` (including live `memberIds` for `LOCATION_CHAT_ID`), broadcast `naiphone:thread:messagesRemoved`, perform read-boundary `enable_adult_content` gating plus `host:adult-changed` on flip, apply multi-partner underage gating to both chat and story blocks, add `app:set-chat-button` (with `params` and `"deep_link"`), add `dials` to `getHexState`, and add `app:set-character-visual-tags`. Run `npm run check` and confirm the build stays well within NAIPhone's 2 MB main-script size budget (~4–6 KB expected).
2. **Phase 2 — Pulse 1.0.0 (initial release):** Copy the client SDK and UI helpers from `apps/discard/`. Build state/storage (`schemaVersion: 3`), the 3-check adult gate (plus all-chat/story multi-partner safety), persona body settings, unified per-persona `physiology` (contacts and persona) and `scenes` (with per-participant counters and per-participant `privacy`, manual privacy toggle until Phase 3 adds Hook D), dual-control formulas and clock handling, `## pulse:` profile tags (excluding `link` until Phase 3), pair chemistry, `marks`, `naiphone:scene:switched`, Tier 1 heuristic detection with split story/chat undo, Scene / Quick Modal / Profile / Persona / Settings / Lock screens (Links screen arrives in Phase 3), **Stop / Pull back**, per-chat mute, **Preview context**, opt-in Messenger status bar button, and live story/chat context output.
3. **Phase 3 — Pulse 1.1.0 (integrations, links, and AI analyzer):** Add Tier 2 multi-character `pulse_analyze` (with 1-deep latest-only stale guard and climax deferral), `pulse_profile_suggest`, Dressr Hook A directional coverage diff handling, Mapr Hook D `naiphone:location:invalidated` + `getEffectiveLocation` auto-privacy and whole-word bath clearing, Needr deduplicated sync, Streamr arousal ownership yield, Hex dial reads, chastity device reads (Hook A), **Shared Sensation Links** (`links`, `pendingLinkEchoes`, `offscreenLinkHits`, `anatomyMap`, `## pulse:link=`, Links screen, `setLink` / `clearLink`, single-hop propagation), the two-way `naiphone:intimacy:*` cross-app bus (with `profileSummary`, stimulus TTL expiry, and layered `setModifier` / `clearModifier`), and standard INI `<<<PULSE_DATA>>>` lorebook Save/Load.
4. **Phase 4 — Pulse 1.2.0 (visuals and ambient):** Push live-scene physical cue tags through `app:set-character-visual-tags` to every image surface that shows the current live scene (`messenger` chat photos, Roleplay snapshots, `camera` live shots, `streamr` live webcam, and live story painter shots), never static portraits or profiles. Add optional background lingering-tension check-in texts (`hasBackgroundActivity`).

QuickJS build checklist (since `npm run check` does not cover `apps/`):

- Use no `u` regex flag and no `\p{...}` escapes.
- Keep a space after every keyword (`typeof (x)?.y`, not `typeof(x)?.y`).
- Keep LF line endings.
- Test directly in NovelAI, because the script cannot run locally.

## 15. Decisions

1. Pulse stays private in `.git/info/exclude` (`apps/pulse/` and `docs/pulse-spec.md`) until ready for release. Pulse is **never** mentioned in NAIPhone's main public-facing release notes (`RELEASE_NOTES.md`, `CHANGELOG.md`, or `updateNote`). A standalone `apps/pulse/RELEASE_NOTES.md` is allowed only for a separate app release.
2. The app name is **Pulse** (`appId: "pulse"`, emoji `💓`).
3. Pulse enforces the 3-check adult gate (adult setting on, contact 18+, persona 18+) on every chat and scene (including group text chats and main story). Core checks `enable_adult_content` at every read boundary and broadcasts `host:adult-changed` on flip.
4. Full per-persona isolation with unified physiology: `personas[personaId].physiology[entityId]` holds live state for both contacts and the persona itself.
5. Every static context block states the agency rule once: arousal never overrides consent or free will. **Static profile timing** defaults to `When heated` to prevent horny drift.
6. Physiology uses four visible meters (`arousal`, `composure`, `sensitivity`, `stamina`) driven by the dual-control model (`excitation`, `focusBrake`, `riskBrake`) with separate positive and cooling formulas and plain language in UI and prompts (`drive`, `focus`, `risk`, `risk_thrill`).
7. Arousal band (`calm` to `peak`) and scene stage (`banter`..`wind_down` / `tension`..`afterglow`) are distinct fields, and `sceneClimaxCount` / `peakArousal` / `counted` are tracked per participant.
8. Undo splits story hashes (`historyStorage`) from delta records (`storyStorage.appliedStory` and `storyStorage.appliedChat`), matching Needr.
9. Sexting (apart) and in-person (together) use distinct stages, cues, and privacy rules derived from `naiphone:location:invalidated` + `getEffectiveLocation`, transitioning cleanly on `naiphone:scene:switched`.
10. Displaced clothing stays in Pulse while removed clothing stays in Dressr. Exposure diffs use directional drive rules and exclude `thighs`.
11. Pulse yields live arousal ownership to Streamr during active adult streams and never double-counts passage climaxes with Needr.
12. Build generic Host API `1.13` changes first (`app:set-context` chat targets + `threadSections`, enriched passages, `messagesRemoved`, read-boundary adult gating + `host:adult-changed`, `app:set-chat-button`, Hex `dials`, `app:set-character-visual-tags`), with zero adult code in `src/`.
13. Track multi-partner and group scenes in Pulse 1.0, capped at 4 active participants per reply.
14. Phase 4 live-scene visual cue tags apply to every image surface that shows the current live scene, never static portraits or profiles.
15. Pulse exposes the neutral two-way cross-app bus (`naiphone:intimacy:*`) with discrete events, sustained stimuli (with TTL expiry), layered external modifiers (`setModifier` / `clearModifier`), `profileSummary`, snapshots, and milestones.
16. Pulse supports opt-in unrealistic and fantasy physiology values (`refractory=none`/`cascade`, `stamina=endless`, `toy_response`, `drive=none`/`extreme`, `focus`/`risk=immune`, `pacing=glacier`/`instant`, and composable `traits` including `remote_sensitive` and vibe/body-mod traits) while keeping default characters grounded.
17. Pulse supports one-way and two-way shared sensation links (`section 5.2`, `## pulse:link=`, and `setLink` / `clearLink`) with `transfer` (`mirror` / `steal` / `split`), `strength`, `feel` (`phantom_touch` / `vague_arousal`), `scope` / `scopeZones`, `climaxMode` (`edge_only` / `can_climax` / `force_sync` / `mutual_lock`), `anatomyMap` (`vague` / `converted` / `actual`), `bleed`, `polarity`, safe `resonance`, `activeWhen`, phone-clock-linked `delay` (`pendingLinkEchoes[]`), off-screen hit memory (`offscreenLinkHits[]`, last 5 per character with time, Hook D place, and summary), `knowsSource`, `dismissedLoreLinks`, single-hop loop prevention, both-endpoint adult gating, suppression-aware propagation, and joint undo.
18. Pulse tracks explicit `selfTouch` (`none` / `hidden` / `open`) per participant with an additive tick separate from Tier 1 / Tier 2 deltas, one-hand texting cues, organic urge prompts, a **Touch self / Assist** nudge, and partial unresolved-tension relief for solo sexting climaxes.
19. `<<<PULSE_DATA>>>` uses NAIPhone's standard `## APP IGNORE` INI-style lorebook format (matching by `lorebook_id` first, then case-insensitive name).
