# Developer changelog

Newest first. Backend, API, storage, repo and tooling changes that players don't see. Player-facing changes go in [CHANGELOG.md](CHANGELOG.md) and the in-script `updateNote`.

## 9.1.8
- Device voices (Cable): `src/sound-voices.ts` (voice list, cue, drop-down, sliders, test row); `speakVoiceText(text, speaker)`; prefs `ttsRate`/`ttsPitch`; contact `ttsVoice`/`ttsRate`/`ttsPitch` (in the lorebook data block and exports). The cue gains `;r=`/`;p=` inside the id field, which older bridges ignore. Bridge 8.4.23 (Cable's 8.4.22 changes with the version bumped so Tampermonkey updates): applies rate and pitch, and feeds the voice list into the hidden `nai-tts-voices` input. `REQUIRED_BRIDGE_VERSION` unchanged. Ported from his 9.1.7 build onto the split source.
- Xialong leash (`messenger/xialong-leash.ts`), one-to-one chats only: `xialongAnchor` is appended last to the transient instruction (the character's name, the first ~320 characters of their lorebook entry, and a format rule). `xialongReplyProblems` flags thinking, unbracketed tag lines (4+ commas and 2+ tag words), bracketed or OOC notes, and `Name:` or `Name (hh:mm):` lines. On attempt 1 a flagged reply is retried with a note added to the last message; on attempt 2 `scrubXialongReply` cleans it.
- Story arc pace: `StoryArc.pace` (`ArcPace`, `ARC_PACE` minimum replies per beat) and `sinceBeat`. `arcInstructionBlock` has three phases by `arcBeatProgress` (under 50%: distant, nothing decisive; under 100%: build tension, no payoff; ready). `maybeCheckArc` counts `sinceBeat` on every tick and runs the beat check only once progress reaches 1. `sinceBeat` resets when a beat is done or the current beat changes. Old arcs (no `pace`) load as steady and ready. Plix action `pace | slow|steady|quick`.
- `getDirectorData` now returns `arc`. In 9.1.7 it built its result from a fixed list of fields without `arc`, so chat arcs were written by `setDirectorData` but always read back as missing.
- `stickyStoryBudget` (messenger/generation-context.ts) rounded every story budget down to a multiple of 2048, so budgets under 2048 became 0 and `getStoryContextTokens` returned nothing. It now uses a 256-token step below 4096. Also affects Context Preview.
- Chat prompt: a `[ Latest in the story: … ]` line (the last ~700 characters of the story excerpt, cut at a sentence start) goes before the final reply instruction. Default `messenger_narrative_awareness` rewritten from "Take in consideration whether character is aware of this context" to say characters who were there or would have heard know the events.

## 9.1.7

### Hosted streams on the stream bus (hooks 1.7, host API 1.6)
- `ActiveStreamState` gets `isPlayerHost`, `micMuted`, `camPaused`, `onCameraNames`, `offCameraNames` and `remoteGuestNames`.
- `isStreamHereFor` replaces `isStreamerCoLocated` in `getCoLocatedActiveStream`, presence, `syncStreamToLocationChat` and RPC `getStreamPresence`. A hosted stream (`_isHostedStreamId`: the active stream's `isPlayerHost`, or no stream and the persona's own id) is present whenever the persona has a non-travel provider place.
- `streamPresenceFor` builds the presence for the RPC and the hook. A hosted stream adds `locationId`, `placeTags` and `roomMembers` (the Location Chat members). The presence key includes them, so a move or a member change sends a new `naiphone:stream:presence`. A persona switch sends one too.
- `buildHostedStreamContextBlock`: on and off camera, mic live or muted, BRB camera, kayfabe warning, last 6 chat lines, no `⟪STREAM_END⟫`. It applies to the Location Chat and every in-person chat.
- `syncStreamToLocationChat` takes `blurbs: [{ source, text }]`. The Location Chat pill shows "🔴 YOU ARE LIVE (viewers)" with the mic and camera state.

### Apps
- Streamr 1.14.0: `PlayerStreamProfile` per persona in `playerProfiles` (the roster stays in `streamProfiles` under the persona id). New host fields on `ActiveStreamSession` (normalized by `normalizeHostStreamFields`) and on `BeatUndoSnapshot`. `executePlayerHostBeat` (modes start, host, run, reframe) with its own prompt and the labels GUEST_ACTION, GUEST_SPEECH, SUPERCHAT and CONTACT_CHAT (`parseHostBeatExtras`). `parseStreamBeatOutput` takes `maxChat`. `replaceStreamFrameImage` takes `avatarOnly`. `executeStreamBeat` routes a hosted stream to the host beat. Muted plus paused runs a BRB beat with no AI call. `endPlayerHostedStream` pays out `sessionTipsEarned` with `adjustClickrBalance` and updates the profile. Presence moves the phone stream or pauses the webcam (`awayFromDesk`). New view mode "golive".
- Streamr 1.14.0, host stream details: the spot key is the place id plus the sub-zone (`hostSpotKey`), so a move between sub-zones counts as a move, with no "left the room" lines. `hostSpotTags` puts the sub-zone name before the place tags. `awayBannerSeen` hides the desk banner after the BRB choice, and a return to the desk turns the camera back on. `speechMuted` marks a line said with the mic muted, for the subtitle and the next prompt. `hostBudgetGenerate` retries a beat with a smaller `max_tokens` when the output budget is short. A beat with no chat lines logs the raw output.
- Streamr 1.15.0, Channel Lore: `channelLore` in the stored state maps a channel owner ID (contact or persona, the same keys as `streamProfiles`) to at most 8 `ChannelMeme`. `buildChannelLoreBlock` puts up to 4 gags (about 75 tokens) into both beat prompts: no gag within 4 beats of its last use in this stream, trigger-hint matches first, then pinned, then fewer uses. `markChannelLoreUses` counts a use when one chat line has 2 key words of the gag (1 for a one-word gag), and Undo takes the use back. `recordChannelHistory` and `endPlayerHostedStream` queue `queueChannelGagExtraction` for streams of 4+ beats: one 120-token `budgetGenerate` after the end, which waits for `_streamrBusy` before it saves. A full list drops the unpinned gag with the fewest uses (oldest first). Setting `channelLore` (default on). Each beat logs the gags it gets ("Channel lore for beat N").
- Streamr 1.15.0: `parseStreamBeatOutput` reads the chat form `@handle [badge] text` (no "|" marks), and strips a leading `[mod|vip|sub|none]` from the message text. Before this, a hosted beat in that form lost all its chat lines.
- Location snapshots get `placeCategory` and `isPublic` (hooks 1.7). `sanitizeExtLocationSnapshot` keeps them, and `resolveEffectiveLocation` passes them on (also from a "*" snapshot), so `getEffectiveLocation` returns them. Mapr 1.0.36 sends them: `isPublicMaprPlace` is false for the categories home, private and off_map, and for a sub-zone with `isPrivate`. A travel snapshot is transit and public.
- `ActiveStreamState.encounter` ({ name, vibe, onCamera } or null). `buildHostedStreamContextBlock` and `buildActiveStreamContextBlock` add a line about the stranger.
- Streamr 1.16.0, public IRL encounters: `activeEncounter`, `lastEncounterBeat` and `encounterRequested` on `ActiveStreamSession` and `BeatUndoSnapshot`. `prepareEncounterForBeat` runs in both beats (not on a reframe): it ends a stranger whose place differs from the stream's place, and rolls a new one only on a phone stream, camera on, not one-on-one, not a background beat, beat 2 or later, more than 4 beats after the last stranger, at a place with `isPublic`. Setting `irlEncounterRate` (off 0, low 10, normal 20, high 32 percent per beat). The Director's 🎲 skips the roll, the camera and the place checks. `pickEncounterArchetype` weighs the place category, the hour and the audience. The labels ENCOUNTER_NAME, TAGS, VIBE, ACTION, SPEECH, ONCAM and END (`parseEncounterOutput`) are stop labels in `parseStreamBeatOutput`. The stranger ends on ENCOUNTER_END, after 5 moments, on the Director's Send Off, or on a move. `applyEncounterToImagePrompt` adds the stranger's ⟬⟭ block when on camera and removes it when off camera. The stranger's lines go to `syncStreamToLocationChat` as `blurbs` only when the player is in the room. pushState sends `encounter`.
- `ActiveStreamState.mood` ({ arousal?, composure, flags } or null, `_normalizeStreamMood`). `_streamMoodLine` turns it into visible signs ("flushed", "flustered") in both context blocks. The hosted block says that the player sets it.
- Streamr 1.17.0, stream mood: `moodState` (`StreamMoodState`: arousal, composure, flags, bodyProps, needrSynced, adult) on `ActiveStreamSession` and `BeatUndoSnapshot`, plus `needrEvents` on the snapshot. `prepareMoodForBeat` seeds the mood on the first beat (and again when a stream turns adult) and keeps arousal only when adult content is on and spiciness is 3 or more (`edging` and `post_climax` need 4). `buildMoodBlock` ([ CONTINUITY STATE ]) goes into both beat prompts. The labels AROUSAL_DELTA, COMPOSURE_DELTA, MOOD_FLAGS and BODY_PROP_ADD/CLEAR go last, in one [ REQUIRED EXTRA LINES ] block with the ENCOUNTER labels, and are stop labels in `parseStreamBeatOutput`. `applyMoodAfterBeat` clamps each delta to ±30. A new `post_climax` flag drops arousal by 70. A hosted beat takes only the body props, and its RULES tell chat to notice how the host looks (the HARD RULE alone made chat call a flustered host calm). `applyMoodToImagePrompt` adds tier, composure and flag tags to the streamer's ⟬⟭ block, and the body props only off a VTuber frame. pushState sends `mood`. 🌡️ in the Director and 🌡️ Mood in the host dock open `openStreamMoodModal`.
- Streamr 1.17.0, Needr bridge: `ExtClient.broadcastBus` sends with no target. `handleStreamrHook` passes `naiphone:needs:*` to `onNeedrBusMessage` (a cache, outside the hook queue). `seedStreamMood` sends `naiphone:needs:query` with a 500 ms wait (a contact stream only), takes arousal (adult only, `needrSynced`) and sets composure 80 at tiredness 70 or more. `syncMoodToNeedr` sends `naiphone:needs:applyEvent` (`arousal_delta`, `release` with the player in the room, else `solo_release`) with an `eventId`, stored in `lastUndo.needrEvents`. `rewindLastBeat` sends `revert` for each. A stream end of 2 or more beats sends `social`. A hand change of a synced arousal in the Mood modal sends `arousal_delta`. `needrPlannerHint` adds a `moodHint` to `planLocationStream` for a background stream when the arousal level is need or urgent.
- Streamr 1.18.0, tip menu and goal ladder: `tipMenu` (`TipMenuItem`: label, cost, spicinessMin, outfitEffect, arousalBump), `goalLadder` (`GoalLadderStep`) and `pendingRewards` (`StreamRewardRequest`, kind menu or tier) on `ActiveStreamSession`. `goal.ladderStepId` links the goal to its tier. `advanceGoalLadder` runs after every tip path (watch beat, host beat, room reaction, Director save) and rolls the extra credits into the next tier. `BeatUndoSnapshot` keeps `goalLadder` and `pendingRewards`, and `creditsSpent` now covers mode `menu` too. Outfit effects only ask the AI for an OUTFIT change, so the existing closet sync (Hook A) moves Dressr and a rewind moves it back. `applyArousalBump` sends a Needr `arousal_delta` into `lastUndo.needrEvents`. Hosted beats read `MENU_TIP: @handle | n` (only with a menu, not one-on-one), and the request leaves the dock after 4 beats. `generateTipMenu` (about 400 tokens, `Streamr-TipMenu`) falls back to a template menu.
- Streamr 1.22.5: new setting `chatTextSize` (px, `normalizeChatTextPx`: 8 to 40, else 12). `buildChatRowNode(item, size)` scales each old em size by size / 0.78em. The chat box lines use 0.85 of it, the Danmaku lines 0.95 (superchat 1.08).
- Streamr 1.22.4: new settings `chatOverlayWidth` (20 to 100, default 52), `chatOverlayHeight` (10 to 90, default 44), both % of the image through `normalizePercent`, and `chatOverlayLong` (wrap, ellipsis; default wrap). `buildChatOverlay(stream, settings, modelOn, captionOn)` takes the settings. The box lost its 210 px width cap, and shows about one line per 8% of height.
- Streamr 1.22.3: `streamerTextSize` is a px number (`normalizeStreamerTextPx`: 8 to 40, else 14; the 1.22.2 words small, medium and large map to 12, 14 and 17). `textPx(ratio, px)` replaces `scaledEm`. The words use ratio 1, the action and guest lines 0.92. The subtitle strip is at most max(54, 4 × px) high. Settings uses a text field.
- Streamr 1.22.2: `buildCinemaCaption(stream, scale)` is a wrapped column at the bottom of the image (action, words, or the newest host guest line), up to 70% high, flex-end. While it shows, a bottom chat box moves to the top of its side. New setting `streamerTextSize` (small, medium, large, normalized to medium), with `STREAMER_TEXT_SCALE` and `scaledEm` for the caption, the subtitle strip and `buildHostSubtitleNodes`.
- Streamr 1.22.1: the danmaku box in `buildChatOverlay` gets a transparent background (a host box is solid by default), and its lines get opacity 0.68 (superchat 0.85), a transparent background and a soft text shadow in place of the hard 4-way outline.
- Streamr 1.22.0, stream screen layout (section "Watch layout, stage HUD & Tools sheet"): runtime `_watchLayoutMode` (split, cinema, chat), `_toolsSheetOpen`, `_toyStripHidden`, `_pollFoldedKey` and `_hostRequestsOpen`. `buildStageHud` puts the status pills on the image, `buildChatOverlay` the box or danmaku chat, and `buildToolsSheet` the tools (an absolute backdrop and panel inside one root column). `buildStreamVideoStage` and `buildBrbStage` take `extras` and `stageStyle`. `buildHostDock(stream)` lost its poll and angle flags. New settings `chatOverlayMode` (off, box, danmaku) and `chatOverlayCorner`, normalized with defaults off and bottom_left. `extNavModalOpen` takes `reopen` (sent as `reopenActionId` for the host back button), and `openStreamDirectorModal` takes `StreamDirectorDrafts`. The Director hides the vip type and the guest picker on a hosted stream. `_streamrBusyKind` (beat, image, plan) sets the wait text. The reversed chat keeps runs of system and room lines in order. Go Live: `glPicker` (search past 8 contacts, no cap) and `_glIdentityOpen`. The Settings modal is medium with 3 collapsible groups. The VTuber edit screen clears an emotion with `purgeOldStreamImages`.
- Streamr 1.21.0, toy control (section "Toy control"): `activeToy` (`InteractiveToyState`: level 0 to 4, pattern, beatsRemaining, controller tips/player/vip, controllerName) on `ActiveStreamSession` (`normalizeToyFields`) and on `BeatUndoSnapshot`, so `rewindLastBeat` restores it. The toy counts only when `toyAllowed` (adult content and spiciness 4 or more). `prepareToyForBeat` sets the level from the player's tip of this beat (`toyLevelForTip`: 50, 150, 300) or a VIP roll, and adds the `[ TOY ]` line. `applyToyAfterBeat` takes 3 composure per level and sends 2 + 2 per level arousal through `applyArousalBump` (watch beat only), counts the beat down, gives control back to tips at 0, and lets the crowd tip set the next level. `toyTipBetweenBeats` does the same for the room reaction tip. On a hosted beat, the toy never changes the host's mood. `openToyPanel` buys player control (`TOY_CONTROL_COST`, 4 beats) or, on a hosted stream, hands the remote to a vip, mod or power viewer of `streamProfiles`. Fix: `dropAvatarTags` (`AVATAR_TAG_RE`) removes avatar and overlay tags from the OUTFIT line of both beats, and `healAvatarOutfit` cleans `currentOutfit`, `wardrobeHistory` and `lastFullOutfit` at prompt time and before `reconcileOutfitAfterBeat`. With no real tag left, the outfit goes back to `lastFullOutfit`, else to `preStreamOutfit`.
- Streamr 1.20.0, off-camera tease and stealth risk (section "Off-camera tease & stealth risk"): `offCamTease`, `stealthSuspicion`, `stealthLocationId` and `stealthActive` on `ActiveStreamSession` (`normalizeStealthFields`), and the meter fields on `BeatUndoSnapshot`. `offCamTeaseNow` is true for a player in the room, off camera, not the host, not one-on-one, with the 🔥 Tease switch on or a fresh player blurb that matches `TEASE_PLAY_RE` (or `TEASE_ADULT_RE` on an adult stream). The watch beat then adds `[ OFF-CAMERA DISTRACTION ]`, and `applyOffCamTeaseAfterBeat` takes 6 composure, adds the flustered flag and sends +6 arousal through `applyArousalBump` (so the Undo reverts it). The room reaction prompt gets one tease line too. `prepareStealthForBeat` needs adult content, spiciness 3 or more and the phone rig, and reads the place with `resolveStreamPlace`. A new `locationId` resets the meter. The witness is the active encounter, the hosted `roomMembers`, or the stranger that starts this beat. The directive has 3 tiers (`stealthTier`: 40, 75), and a hosted stream never writes the host's answer. `applyStealthAfterBeat` copies the meter to the saved stream plus the "New place" notice, then `bumpStealth` adds min(20, 6 + tip/25) per tip (player superchat, menu and community tip on a watch beat, crowd tip, viewer superchat and menu tip on a hosted beat, and a tip from the room reaction), or takes 5 on a beat with no tip. `noteStealthTier` writes the tier lines. The 🕵️ badge in the stream header shows while someone can notice or the meter is above 0.
- Streamr 1.19.0, camera angles: `CAMERA_ANGLE_PRESETS` (7 presets, `default` is Auto) and `cameraAngleOverride` / `cameraAngleLock` on `ActiveStreamSession` (`normalizeCameraAngleFields`, older streams load as Auto). `applyCameraAngleToImagePrompt` runs after the mood tags in both the watch beat and the hosted beat: it removes angle and gaze tags from every bracket block and puts the preset tags after the subject tags of the base block. A set angle forces a new image, and `consumeCameraAngle` clears a one-beat angle after the image. Picking Auto also clears the lock. `BeatUndoSnapshot.cameraAngleOverride` brings a used angle back on a rewind. A full VTuber (`vtuber=full` tag, or `vtuberMode` full for the player) gets no button and no tags. No prompt text changes, so there are no extra text tokens.
- Needr 1.2.0 (needs API 1.1): `naiphone:needs:applyEvent` runs in `_tickQueue` (`processApplyEvent`): `arousal_delta`, `social`, `release`, `solo_release` (through `applyRelease`) and `revert`. It skips an unknown character, arousal of a character who is not adult-eligible, a held need, and a rise during `noRiseUntilTs`. `_appliedEvents` keeps the before-values of the last 40 events by `eventId` in memory for `revert`, which restores only the needs that the event changed (a clock tick in between keeps its own change). An unknown `revert` takes `delta` away from arousal. Each event logs with its `source` and forces a snapshot push. Spec: docs/needr-spec.md 7.5.
- Streamr 1.13.0: `syncStreamrStoryContext` also calls `pushStreamStateToHost`. `executeStreamBeat` asks `getStreamPresence` first. With `playerInRoom`, the prompt gets PLAYER IN THE ROOM and the unconsumed `inRoomFeed`, and the image rules keep the persona out (off camera) or add the persona's block, subject tag and reference (on camera, not on overlay or full VTuber frames). `mirrorBeatToLocationChat` runs before the beat's save (`lastSyncedBeatId`), and `rewindLastBeat` calls `unmirrorStreamBeat`. `ExtClient.onHook` routes `naiphone:*` messages to `handleStreamrHook`, which runs them one at a time and waits while `_streamrBusy`. Tier 1 (`onInRoomEvents`) adds the feed, a `kind: "room"` chat line, the streamer's action or speech, phone carry and frame changes, and ends `autoEnd` on a player line. Tier 2 (`runRoomReaction`, setting `autoReactInLocationChat`, off) runs one 320-token call for CHAT, VIEWERS_DELTA and COMMUNITY_TIP. `naiphone:outfit:invalidated` for the streamer refreshes `currentOutfit` unless Streamr changed the closet in the last 6 s (`_lastClosetSyncAt`). New settings `syncLocationChat` (on) and `autoReactInLocationChat` (off). `prepareNewLivestream` pushes the state right after the first save, so a first beat that fails still leaves the host aware of the stream. `rewindLastBeat` keeps a room line deleted or edited in the Location Chat after the snapshot. `clearRpcTimer` waits for the id from `api.v1.timers.setTimeout` (a Promise) before `clearTimeout`, which ends the "timerId must be a number" log on every RPC.

### Story arc and Plix
- Story arc: `src/director/story-arc.ts`. Story arc in story storage (`naiphone_story_arc`), chat arcs in the chat's Director data (`arc`). `storyArcInstructionFor` is added to `directorInstructionFor`; `onBeforeContextBuildHook` now wraps the phone-history builder (`_phoneHistoryContextBuild`) and adds a "🧭 Story Arc" temporary lorebook entry when the arc steers the story, even with phone history injection off. Beat checks run after a character's chat reply (`storyArcAfterReply`, from `generateChatReply`) and after a story generation (`storyArcAfterStoryGeneration`, from `onGenerationEndBackgroundHook`), never awaited.
- Plix: `src/plix/plix.ts`, home app "Plix" (added to `HOME_APP_NAMES`, so saved home orders get it at the end). Plix answers in a `SAY:` / `DO: action | args` line protocol; actions are applied by `applyPlixActions`, with a snapshot for one-step undo. State and the one-time note in story storage (`naiphone_plix`).

### Live stream bus (hooks 1.6, host API 1.5)
- New part `src/location/stream-bus.ts`. `naiphone:stream:pushState` / `naiphone:stream:clear` keep one `ActiveStreamState` in memory and in tempStorage (`naiphone_active_stream_state`). `app:unregister` clears it.
- `isStreamerCoLocated` uses the Location Chat test: an own provider snapshot for the streamer, the persona at a provider place (no travel), and `areLocationsCoLocated`. `notifyStreamPresence` sends `naiphone:stream:presence` only on a change, after each `syncLocationChat` and each state push.
- `buildChatGenerationContext` adds `[ ACTIVE LIVESTREAM IN THIS ROOM ]` (`activeStreamBlockForChat`) to the Location Chat, and to a 1-on-1 chat in person with the streamer or a guest. With `playerEndsStream` off, it offers `⟪STREAM_END⟫`. `generateChatReply` strips that marker and sends `naiphone:stream:signOff` when the sender is the streamer.
- `ChatMessage.syncMeta` `{ origin, streamId, beatId }` marks mirrored lines. RPC `syncStreamToLocationChat` writes a beat (notice, action as a blurb with source "<name> · Live", speech, guest lines, highlight, closing notice) and replaces the same `beatId`. It does not reply, queue the outfit sync or move the clock. `removeSyncedThreadMessages` removes by `beatId` or `streamId`. `getStreamPresence` answers for one streamer.
- `emitLocationChatToStreamr` sends `naiphone:stream:inRoomEvent` for the player's Say line, a Do/Narrate blurb (`insertBlurbMessage`) and the reply with its blurb. `deleteLastMessage`, the edit modal Delete and Rewind, and Retry send `inRoomRevert`. Edit Apply sends `inRoomEdit`.
- `syncLocationChat` writes "<name> is live-streaming here" when the player meets a live streamer. The Location Chat header shows `buildLocationChatLivePill`, which opens the app.


## 9.1.6
- Bridge 8.4.21: costume-only precise reference entries (an outfit photo with no character photo) are synced and sent on V5, left out on 4.5. Script: `referenceEntryHasOutfit`, `referenceEntryOutfitApplies`, costume-only entries in `buildPreciseReferencePayload`, and camera focus never falls back to a costume entry. `REQUIRED_BRIDGE_VERSION` is unchanged (8.4.17) (#14).

### Repo
- The main script is now split into about 190 parts, `src/<theme>/<subtheme>.ts`, with the load order in `src/order.txt`. `tools/join.js` joins them into `dist/NAIPhone.full.naiscript`. `npm run build` and `npm run check` join first, and the check fails when `order.txt` and the files in `src/` do not match. `tools/split.js` splits a whole old copy into parts.
- Before the split, code moved to the part whose theme fits it, and the banners got "Theme: subtheme" titles. No code changed: the code lines are the same, only in a new order.
- `tools/check.mjs` finds the repo root with `fileURLToPath`, so it runs on Windows. `.gitattributes` keeps LF endings in `src/`.

### Host API 1.4
- `resolveEffectiveLocation` no longer falls back to the `"*"` snapshot for a character when the provider of `"*"` also has snapshots for single characters (Mapr). Mapr fills `"*"` with the player's place and clears characters it cannot place, so those characters got the player's place in Hook D image tags, snapshots and chat context. A provider that pushes only `"*"` keeps the old fallback.
- Mapr 1.0.35: postcards, the map backdrop and scene photos send `skipLocation: true`, since their prompts hold the place.
- `upsertImageRequest` takes `skipLocation: true`: the request gets no location from the location provider (Hook D). Without it, a prompt with no known character got the global location. Streamr's VTuber avatars use it.
- New RPC `appendThreadMessages` `{ contactId, messages: [{ from: "persona" | "contact", text }] }`: adds up to 6 lines to a private thread through `insertMessageAs`, with no AI reply. Mapr 1.0.30 uses it for invites.
- `getContacts` entries carry `age` from `getContactKnownAge` (character sheet, else lorebook entry).
- New RPC `isAdult` `{ contactId }` → `{ contactId, isAdult }`, or `{ contactIds }` → `{ results }`, from `isContactKnownAdult`. Ignores the adult content setting.
- `isContactKnownAdult` replaces `isBloomrCandidateUnder18` and is the only contact age check (Bloomr, Lustron, Clickr matchmaker, lorebook data import, Hook A intimate outfits, `isAdult`). Adult means a known age (sheet, else `readLoreAge`) and no source under 18. `readLoreAge` takes an "Age: N" label (more than one number: no age, `ambiguous`), else a present-tense phrase, else the first phrase not about the past or another person. `adultBlockedToast` gives the reason and the fix.
- Bloomr profiles store no age: `saveBloomrData` drops it, the Age fields and the template's AGE line are gone, and `getContactKnownAge` supplies it everywhere (including `getBloomrState`). Bloomr browse and the chat context skip profiles of contacts that are not known adults. Lustron checks on the Search Profile pick only. The lorebook data `bloomr` spec has no `age` key.

### Prompts
- Messenger DMs: when the location provider gives the persona and the contact the same `locationId` (not `travel:`), a "together in person" line goes after the transcript.
- Lustron posts get an outfit line from `outfitFor(creatorId, name, undefined, "lustron")`. The creator profile line drops "Featured fetishes" when the list is empty.
- `cleanScrollrText` returns "" when `isScrollrPromptEcho` finds prompt markers, so callers retry or give up.

### Lorebook context
- `capLoreTextToBudget(loreText, model, cap, firstHeaders?)` keeps the blocks named in `firstHeaders` first, then the rest in order, and sends kept blocks in their first order. Messenger passes the contact, the group members and the persona entry. The note names the cut block and up to 3 dropped blocks.
- Key matching (`lorebook-keyword-activation.ts`): `/pattern/flags` keys compile as case-sensitive regexes (flags i, s, m; u is dropped), cached in `_loreKeyRegexCache`. Plain keys of 3+ characters match as substrings. Keys of 1-2 characters match whole words. `lorebookEntryKeysMentionedInText(text, keys, wholeWord?)`: the image tag check passes `wholeWord`. The `\p{L}` u-flag regex is gone.
- Messenger scans `getStoryTailText(8000)` (last 60 sections, no token count) for keys, with the chat history.
- `findLoreEntryForContact(entries, id, name, takenIds)`: by id, else the one entry with the same display name that no contact uses. Used for the DM contact, group members, the persona entry and background Scrollr authors. The contact's stored id does not change.
- `loreEntriesForContext`: a "replace" sheet without any text in personality, notes, habits, smoke, drink, vices, kinks, abilities, fears, motivations, goals or hobbies (`sheetCanReplaceEntry`) is appended to the entry instead.
- `migrateLorebookId` moves the character sheet (`STORAGE_KEY_SHEETS`) when the new id has none.
- Lorebook awareness entries go in whatever their enabled or Always On state. Both pickers list them with `loreAwarenessLabel`.

### Location snapshots
- `upsertLocationSnapshot`: a snapshot with no place fields is a clear in any mode, and the broadcast then says `source: "base"`. A provider with a lower priority does not replace a snapshot from a provider with a higher one. A `"*"` move from a provider that also pushes single characters resets no story outfit (the persona's own snapshot resets the persona).
- `clearLocationSnapshot` with one `characterId` and a `providerId` clears only that provider's snapshot, and any clear runs `scheduleLocationChatSync`.
- `naiphone:location:result`: `characterId` and `providerId` come from the outer message or the query when the snapshot leaves them out. Only a snapshot with a place and a mode other than `"default"` goes in the cache. Both query paths use `clearPendingTimer`.
- `resolveEffectiveLocation` and `hasOwnLocationSnapshot` skip snapshots whose provider is not registered (`_locationSnapshotIsLive`), since the cache comes back from tempStorage before the providers register. `hasOwnLocationSnapshot` also skips `"default"` and empty entries.
- `app:unregister` removes the app's location providers and clears their snapshots.

### Photo locations
- `upsertImgRequest` options: `hookAppId` (the app id for Hook A/D, kept apart from the storage `sourceApp`), `chatContactId` and `resolvedLocation`. The request stores `noLocation`, `chatContactId` and `hookAppId`, so a retry or a new aspect keeps them. The `upsertImageRequest` RPC sets `hookAppId` from the calling script's app.
- Whose place: a new-format prompt with people uses the first known person and no fallback. A prompt with no people uses the sender, else `"*"`. A legacy prompt uses the sender only.
- `resolveEffectiveLocation("*")` returns base for a provider that also pushes single characters, unless `allowPerCharWildcard` (the `getEffectiveLocation` RPC sets it).
- `chatOverridesProviderLocation(contactId)`: local context, or a scene card with `auto === false` and a place in a one-on-one roleplay chat. All Messenger photo calls pass `chatContactId`.
- Camera: `buildCameraPrompt(target, note, reshootOf?, out?)` looks up the place only for `latest` shots with no camera set (focus, then names in the note, then the persona, then `"*"`) and returns it in `out.loc`. The shutter and reshoot pass it as `resolvedLocation`. A retake without it, and a prompt the player changed in the preview, skip the location step.
- `takeSnapshot` looks up the place only for a moment in the last 6 messages with no local context or scene card place, and passes it as `resolvedLocation` (else `skipLocation`).
- `applyLocationToBaseCaption` gets the scene tags without the quality/style prefix. In `override` mode it removes only the groups the provider sends (place, indoors/outdoors, lighting, time/weather), and keeps segments of more than 4 words or with a person or action word.

### Together and in person
- `areLocationsCoLocated(a, b)`: both from a provider, the same `locationId` (not `travel:`), and the same `areaName` when both have one. `syncSceneCardFromLocation`, the Messenger together line and `syncLocationChat` use it. `locationChatPlace` also returns the player's resolved place.
- `SceneCard.locPlace`: the place text the last location copy wrote. When the contact has no live provider place, `syncSceneCardFromLocation` clears `together`, `locKey`, `locPlace`, and `place` when it still equals `locPlace`. A card that was in person also loses the player from `present`.
- `buildChatGenerationContext` syncs the card before the location lines. With local context it does not sync, and `_inPerson` needs `auto === false && together === true`. An automatic card whose place differs from `locPlace` (the AI moved the scene) skips the provider place and together lines, like a card set by hand.
- The "is not aware of … location" sentence is also removed when the together line is in the prompt and in the location chat.
- A DM reply as the persona gets `[ Current location of <persona>: … ]` when apart.
- `_providerPushesPerCharacter` remembers each provider that ever sent a single-character place (`_perCharLocationProviders`), and accepts `perCharacter: true` from `naiphone:provider:register`. `resolveEffectiveLocation` uses it for the `"*"` fallback, so `"*"` sent first after a start does not reach characters.

### Scene card
- `syncSceneCardFromLocation` runs when the chat draws the card and before each roleplay reply. For an automatic card it copies the provider place and together / apart onto the card when `locKey` (`locationId|area|together`) changes. `SceneCard` gets the optional `locKey`. Messenger adds the provider location line unless the card was set by hand (`auto === false`).
- The sync also keeps `present` in step: the player leaves the list when apart and joins it when together. It skips a contact without its own location snapshot (`hasOwnLocationSnapshot`). Otherwise the `"*"` fallback, which holds the player's place, made a new contact look "together" with the player. The Messenger together line uses the same check.
- In-person scenes (`together === true`): `buildChatGenerationContext` adds an `IN-PERSON SCENE` system block after the chat mode block, labels the thread "In-person conversation", drops the "is not aware of … location" sentence from the reply instruction and adds a speak-out-loud line. `generateChatReply` leaves out the texting style rule, and `blurbInstruction(name, inPerson)` says "what they say out loud".
- Roleplay default: `roleplayOn(contact)` replaces every `allowRoleplay === true` check in Messenger. An unset `allowRoleplay` counts as on while `hasLocationProvider()` is true. The contact editor writes `allowRoleplay` only when the player changes it, so an unset value keeps the default. Scrollr and Lustron still read the stored value.

### Location chat
- A permanent group contact with the fixed id `location-chat` (`LOCATION_CHAT_ID`). `syncLocationChat` makes it when it is missing. `isContactShownInList` hides it, so the contact-list button is its only way in. The button shows only while `hasLocationProvider()` is true, and its text gives the place and the names of who is there. `scheduleLocationChatSync` also redraws the contact list, so the button text stays current. The button row has the same context, story hub, save and delete buttons as a contact row. Its trash button opens `confirmHideLocationChat`, with Wipe Conversation (clears the thread, as for other chats) and Hide (sets the new pref `hideLocationChat`). The chat and its messages stay. A checkbox in the Hook D settings window clears the pref.
- `syncLocationChat` sets `memberIds` to the contacts whose own provider snapshot has the player's `locationId` (no travel), plus the persona. It names the group after the place and writes "is here" / "left" system lines straight into the thread, since `insertSystemMessage` redraws. It runs in `renderChatWindow` for that chat, at the start of `generateChatReply`, and 1.5 s after `upsertLocationSnapshot` (`scheduleLocationChatSync`).
- With nobody else there, a sent message gets no reply (`skipAI`) and a toast. The prompt gets an in-person line with the place.
- `_locChatDirty`: `scheduleLocationChatSync` sets it, and a sync asked for while one runs sets it. The running sync runs once more at its end, so no burst of places is lost.
- Members: everyone except the persona (the protagonist can join under another persona), not `inContacts === false`, and not offline by `getEffectiveOnlineState`.
- The app cache key `location_chat_place_key` (`locationId|area`) holds the place of the last sync. On a move the chat gets "<persona> moved to <place>" (or "left <place>") and an "is here" line for each person at the new place, with no "left" lines. `locationChatPlace` also returns `area`.
- The location chat is out of `pickBackgroundMessengerTarget`, out of a DM's `_dmGroups`, and out of `countMessengerUnread` while hidden or without a location provider (new `hideLocationChat` parameter).
- `_inPerson` (generation context) and `_inPersonTx` (reply generation) are always true for the location chat. It gets a group form of the IN-PERSON block and of the out-loud line.

### Clock
- The clock follows undo. Each clock tick (and `rollbackClockToMessage`) writes `{ h, m, d, mo, dy }` to `naiphone_clock_history` in `historyStorage`. The new `onHistoryNavigated` hook reads it back into `virtualClock` (and the date, when date tracking is on), then sends a `sync` tick and redraws the phone. The restore clears the chat state cache first, because the cache can still hold the messages from before the undo, and saving it would write them onto the earlier node. Tested in NovelAI: `historyStorage` keeps one value per generation step, and typed edits share the value of the step before them. The hook gets `{ nodeId, previousNodeId, direction, distance, cause }`.

### Home screen
- The home body scrolls (`overflowY: auto`, `justifyContent: "safe center"`, 40 px top padding) instead of clipping.

### Bridge 8.4.22
- Prefs `ttsBrowser` and `ttsBrowserVoice` (Settings › Sounds and alerts). With `ttsBrowser` on, `speakVoiceText` (`src/sound-cues.ts`) writes `nai-tts:<uuid>|<voice>|<text>` into the hidden part `nai-tts-cue` (`ttsCuePart`, on every phone window) with `updateParts`, instead of `api.v1.tts.speak`. The bridge polls the part every 300 ms and speaks each new uuid with `speechSynthesis`. `<voice>` matches a voice by language code, else by part of its name. The part always renders as `nai-tts:`, so a redraw never speaks again.
- `prepareTtsText` replaces the 3 copies of the voice text filter in `conversation-view.ts`. It removes `*actions*`, text faces, emoji (surrogates, dingbats, ZWJ, VS16) and markdown symbols, instead of keeping only Latin and Cyrillic letters. Based on a player's patch that sent the text to a separate userscript through a toast.

### Bridge 8.4.21
- Card meta `keepAlpha: true`: `previewFromPng` keeps the PNG as the preview (cache and display) instead of `pngToJpeg`, in the generate and download paths. The preview code still builds `data:image/jpeg` URLs; browsers read the real format from the bytes.
- Card meta `referenceImageIds` (up to 4): `buildGeneratedImageReferenceParams` loads those images from the preview cache (`sessionLoad`, PNG first) as director references with caption `character`, in place of the contact references. It runs after the `noReferences` check. A missing image is skipped, with a toast when none is found.
- Pref `keepPngImages` (Settings › Pictures, "Keep photos as PNG"). The script sends it in the hidden part `nai-bridge-keep-png` (`png:on` / `png:off`, from `bridgeKeepPngPart`, on every phone window and the Messenger window). The bridge polls it every 2 s and remembers it in `localStorage` (`naiphone_keep_png_v1`). With it on, `previewFromPng` keeps the PNG on every generate path (photos, download, Bloomr, Bloomr browse, gallery). The reference upload (`refAsJpeg`) and avatar compression stay JPEG.
- Preview data URLs, the hover title and the lightbox label take their type from the bytes (`previewSrc`, `previewExt`: a PNG starts with `iVBORw0KGgo`). Before, every preview was labeled `image/jpeg` and `.jpg`, so a PNG preview saved as a .jpg file.
- `idbEvictOldest` never evicts IDs that start with `pin-` (`PINNED_IMAGE_ID_PREFIX`). Apps delete them with `deleteFromBridge: true`.
- Documented in `docs/external-apps.md` (Notes).

### Apps
- Streamr 1.12.0: character edit screen (VTuber tags written to the character's own entry through `api.v1.lorebook.updateEntry`, with the `lorebookEdit` permission), VTuber model images in storage key `streamr_vtuber_models_v1` (IDs `pin-streamr-vt-…`, `keepAlpha`, the base avatar as `referenceImageIds`), and the model overlay on full VTuber streams (`MODEL_EMOTION` beat line, the streamer left out of the frame prompt and sent with no `senderContactId`).
- Streamr 1.12.1: model images send `skipLocation: true`.
- Streamr 1.12.2: on an overlay stream, `buildVtuberScreenPrompt` writes the frame prompt (no characters, no place): a still background that changes only at the start, on a forced new image, or when the frame is not the still background yet. A Gaming stream gets a game screenshot from the beat's `GAME_SCREEN` line, filtered by `VT_SCREEN_DROP_RE`. The AI writes `IMAGE: NONE`. The frame sends `skipLocation: true` and no references.
- Streamr 1.12.3: an overlay frame sends no `fallbackCharName`. With that name and no `⟬⟭` block, `normalizeRawImagePrompt` added a character block for the streamer, and the host then added the streamer's lore look.
- Streamr 1.12.4: the model overlay has no border (`border`, `outline`, `boxShadow` off on the overlay box and the card), hides the card buttons, and is larger: 52% / 42% / 31% of the stage width for V / S / H (was 46% / 36% / 26%).
- Streamr 1.12.5: `VtuberModel.kayfabe` ("Keep Kayfabe" on the edit screen). The beat sets `_beatKayfabe` for the streamer and the guests. `buildVtuberRules` then drops the lines about the real person (voice gives away, face reveal, hand cam), treats a hybrid as avatar-only, and adds `buildKayfabeRule`. For the streamer, the beat instruction's `CHAR_NAME` becomes the avatar name, and an event line repeats the rule.
- Streamr 1.12.6: a VTuber stream (`vtuberName` set) uses avatar texts for the first `streamerAction` (also the background "just went live" line, under the avatar name) and for the stage status texts (loading, offline, rendering).
- Streamr 1.12.7: `vtuberHidesRealOutfit` (full VTuber, or hybrid with Keep Kayfabe) turns off the real-outfit steps: `applyStreamOutfitToBracketedPrompt`, the undress sync, and `applyStreamOutfitOverrideToFrameMeta` (which, with no `charCaptions`, used to add OUTFIT to the overlay frame's base prompt). `stripClothingFromPrompt` cleans the overlay frame prompt. The beat tells the AI to keep real clothes out of IMAGE.
- Streamr 1.12.8: the start chat line of a VTuber stream names the avatar ("🎭 <avatar> started a VTuber stream in <category>") and no real place, also for a background stream and VIP or private streams. The model card's data boxes (`nai-dl-cfg-`, `nai-auto-view-cfg-`, `nai-flexy-`) are absolute, borderless and transparent, so they no longer draw a dark bar at the top of the avatar.
- Streamr 1.12.9: the loading line ("… & live chat are reacting"), the hex chat message, the tip window title and the "already ended" note use `vtuberName` when it is set.
- Streamr 1.12.11: `fetchHostEffectiveOutfit` (`getEffectiveOutfit`) seeds `currentOutfit`, `wardrobeHistory` and `lastFullOutfit` at every start (`seedStreamOutfit`, also background streams) and stores `preStreamOutfit`. New category `clothing` ("From Outfit") with `planClothingStream` and the prompt `streamr_clothing_plan`. Its plan reuses `locationPlan` (plus `outfitSummary`), and `isPlannedCategory` / `effectiveStreamStyle` replace the `category === "location"` checks, so the game screen, still overlay and camera tags follow the planned style. `planLocationStream` gets the outfit and stores `suggestedOutfitCategory`. Outfit sync: `diffStreamOutfits` + `syncStreamOutfitToCloset` send `removeOutfitItem` / `addOutfitItem` after a beat with a clothing verb, a Director edit or a rewind, and record Dressr's `removed` / `items` in `removedOutfitItems` / `addedOutfitItems`. `redressStreamerInCloset` runs on all 4 end paths. Setting `syncClosetOutfit` (default on). Sync needs a non-base outfit at start and skips a VTuber whose real outfit never shows. Director guest and pin lists get a search above 5 contacts.
- Streamr 1.12.10: every stream frame sends `skipLocation: true`, so Hook D no longer adds the host's place next to the stream's own background tags. The location planner keeps a tracked place: a code rule tells the AI not to move the streamer, and `locName` and the place tags win over the AI's PLACE and BACKGROUND lines.
- Mapr 1.0.30: invite results go to the thread via `appendThreadMessages`; schedule extraction prefers the host `age`; the invite banner clears when every accepted traveler stops traveling; non-map screens use `justifyContent: flex-start`.
- Dressr 1.1.6: contact filter excludes `__PROTAGONIST__` / `__SYSTEM__`; base outfit gets a second "invent an outfit" generation when extraction returns nothing; closet buttons use `CLOSET_BTN_CELL`; status banner colors follow a warning prefix.
- Dressr 1.1.7: `generateOutfitForCharacter` asks for underwear in every adult-mode outfit, and lets the model list deliberately skipped slots in a top-level `noUnderwear` array (sleep camisole, built-in support, one-piece, daring looks). The required set skips those slots, a bra for an unknown gender follows `intimateTopAppliesWhenUnknown`, and plain pieces fill any slot that the fill call leaves empty.
- Dressr 1.1.7: profile dress rules. `parseDressRules` reads `dressr:` / `dress:` words on `##` lines of the character's raw lorebook entry (`getLorebookEntries` with `useCharacterSheets: false`, cached 60 s in `_dressRulesCache`). `enforceDressRules` drops pieces that break a known rule (`no_bra`, `no_panties`, `no_underwear`, `never_<garment>`, `never_color=`, `always_skirts`/`pants`/`dresses`/`heels`), the outfit generator refills those slots once with the rules in the prompt, and `fillDressRuleFallbacks` puts in plain pieces that keep every rule. Base from Lore, the slot fill and `validateCharacterOutfitSlots` skip forbidden slots. Unknown rules go to the model as text. Format: `apps/dressr/dressr_lorebook_data_format.md` section 8.
- Dressr 1.1.7: sleep rules (`sleeps_nude`, `sleeps_underwear`, `sleeps_bottoms`, from `dressSleepRule`) limit `allowedSlots` for Sleepwear in adult mode and override `noUnderwear`. `sleeps_nude` saves one empty override outfit instead of a model call. `loadSavedOutfitForCharacter` now accepts an override outfit with no pieces (it clears every slot but `room_prop`), and `isSavedOutfitCurrentlyEquipped` counts one as worn when nothing is worn.
- Dressr 1.1.7: more rules. `DRESS_NOUN_RE` / `DRESS_NOUN_SLOTS` / `DRESS_NOUN_TEXT` drive every `never_<noun>` rule (garments, materials with a faux exception, `logos`, `prints`, `short_skirts`). `dressRulePieceBreak` takes the category and adds `modest` and `only_colors`. `dressRuleOutfitBreaks` adds the shoe rules (`DRESS_SHOE_RULES`), `always_long_sleeves` and `always_hijab`/`always_headscarf`. `barefoot_at_home` drops footwear and socks from Loungewear and Sleepwear `allowedSlots`. A `category.rule` key goes in `DressRules.scoped`, and `dressRulesFor` merges it for Generate Outfit only.
- Dressr 1.1.7: a worn empty override outfit ("Sleeps Nude") set `equippedBySlot` to `{}`, and `assembleOutfitSnapshot` then sent mode "default". Core skips "default" layers, so other apps (Mapr scene photos) fell back to the lore outfit. The new `wornEmpty` wardrobe flag makes that snapshot an "override" with `nude` (tier intimate, adult content only). `loadSavedOutfitForCharacter` sets it, and a non-empty outfit or `resetWardrobeToDefault` clears it. The state loader copies it, like `storyOnly`.
- Mapr 1.0.31: profile schedule tags. `parseMaprRules` reads `mapr:` words on `##` lines of raw lorebook entries; `rememberMaprRulesFromEntries` keys them by entry id whenever `_loreEntriesCache` refreshes, and `refreshMaprRules` rereads them at most once a minute from the tick (not awaited). `maprRulesFor(cid, block, isWknd)` merges the plain, day-type and block scopes. The tags change `resolveTierADayOverride` (sick and day-off odds), the Tier B `prob`, `pickWeightedDetourCandidate` (never and stays_local filters, likes/avoids multipliers, follows/avoids_person, social scaling, loner, roams), `selectDetourForSlot` (goes_to, liked places, homebody/wanderer splits) and the weather diversion. `maprRulesPrompt` appends them to the rendered `schedule_extract` prompt. `APP_VERSION` was still 1.0.29 in 1.0.30, and now matches the header.
- Mapr 1.0.31: sub-zone tag fields in Edit Location. Draft keys are `loc_sz_tags_<row>`. `openAddEditLocationModal` refills them on every draw, because a removed row shifts the numbers. `handleUiEvent` calls `syncSubZoneTagDrafts` for every `modal:loc_` action, so a redraw keeps typed tags.
- Mapr 1.0.31: sub-zone `entry` (`public` | `staff`) and `isClothesSource`, and location `size` (`LOCATION_SIZES`, minutes for each sub-zone move). Parser, upsert, serializer and state loader copy them. `locHasChangeSpot` (place or any sub-zone is a clothes source) replaces the `isClothesSource` checks in travel, arrival, leaving and the protagonist trip. `handleCharacterArriveAtLocation` (new `instant` param) starts the character in `pickEntrySubZone` and sets presence `innerPath` (steps with `subZoneId`, `activity`, `change`) and `innerElapsed`. The tick runs `advanceInnerPath` before the travel and schedule code, and skips the schedule until the path ends. The change step applies the uniform. `handleCharacterLeaveOldLocation` now returns the walk minutes to the changing room and the exit, and `initiateCharacterTravel` adds them to the ETA. Instant moves (Move window, story text, weather, time jumps) skip the walk.
- Mapr 1.0.31: `settings.scheduleCheckMinutes` (default 30, clamped 5-240) replaces the fixed 30 in `shouldEvalSchedules`. The large-jump limit (`isLargeTimeJump`, 30) does not change.
- Mapr 1.0.31: `generateCoLocatedScenePhoto` swaps the template's `rating:safe` for `rating:questionable` when an outfit tag says nude, naked, topless or bottomless. Core returns those tags only when `allowIntimate` holds (adult venue and adult venues allowed).
- Mapr 1.0.34: `syncMaprDataFromLorebook` calls `clearStarterMap` before it applies Map Data, when `lastMapDataHash` is empty, `starterCleared` is false, the collection has districts or places, and `mapDataNamesStarterMap` finds no starter id, slug or name (own id/name, or any `*Ref` key except `lorebookEntryRef`, `charRef` and `subZoneRef`). The clear sets `starterCleared`, drops links in presence, schedules and the player place, and the player goes to the first `home` place afterwards.
- Mapr 1.0.33: places carry `servesAlcohol` (unset means nightlife only), MAPR_DATA key `alcohol`, and an Edit Location toggle. Setting `drinkingAge` (1-99, default 21). `placeAgeBlock` returns "adult" or "alcohol", and `adultPlaceAllowedFor` uses it. `isOfDrinkingAge` needs the host `age` at or above the setting, plus `isCharAdult` when the setting is 18 or more. Schedule rules apply to adults under the drinking age, and the schedule prompt lists only places the character may enter. Nightlife no longer needs an adult by itself.
- Mapr 1.0.32: `isCharAdult` (host `isAdult`, `_adultById`, no answer means not adult) is the only age check. `adultPlaceAllowedFor` gates nightlife, private and adult-only places for every move. The scene photo needs an adult for intimate outfits. The Radar shows 🛡️ and "Underage or Age Unknown".
- Mapr 1.0.32: no ages in Mapr. Schedule records, Edit Character, export, MAPR_DATA keys and the model output have no age or life stage. `enforceAgeAndHomeScheduleRules` and `applyNonAdultScheduleRules` keep a non-adult to locked school and work, else home, and home at night. The schedule prompt gets "Adult (from NAIPhone)".
- Dressr 1.1.8: `isIntimateAllowed(state, characterId?)` also needs host `isAdult` (`isHostAdult`), per character. The character bar shows 🛡️, and a locked underwear slot says "Underage or Age Unknown" when adult content is on.
- Needr 1.1.2: `isAdultContact` uses only host `isAdult`. The list and character screen show 🛡️ and "Underage or Age Unknown". A failed `isAdult` keeps the last answer, and adult needs leave only on a real "no". `getContacts` uses `includeHidden: true`: hidden contacts keep their needs but are not listed, pushed or put in context. Name matching respects case. Unsaved hand sliders live in `_handDrafts`, so a redraw keeps them. Undo and retry take back a passage's changes (`applied` deltas, branch list `needr_passages_v1` in `historyStorage`, replacing `seenPassages`). The player counts as a partner only when `isAdult` says the persona is an adult. Log entries carry the time of the event.

## 9.1.5

### Lorebook data (`<<<NAIPHONE_DATA>>>`)
- Profile pictures: `npdPicOut` / `npdPicIn` turn a base64 data URL into a `mime byte-count` line plus Z85 lines and back (about 6% shorter than base64, byte-exact, no `atob`). They go to a second entry, `NAIPhone Data (pictures)`, which `npdReadLorebook` reads last. The player profile is written as `lorebook_id: __PROTAGONIST__` and loaded onto `ensurePlayerProfileContact`. `npdParse` now collects value lines in an array, since QuickJS copies the whole string on each `+=`.
- `<<<NAIPHONE_DATA>>>` lorebook blocks (new sub-section "Lorebook data" after `saveLustronData`): `buildNaiphoneLoreData` / `exportNaiphoneLoreData` write the `NAIPhone Data` entry (disabled, no keys, `## APP IGNORE`), and `importNaiphoneLoreData` merges `[CONTACT]`, `[BLOOMR]` and `[LUSTRON]` records by `lorebook_id`, then by name. Field lists are the `NPD_CONTACT` / `NPD_BLOOMR` / `NPD_LUSTRON` specs. Format: [docs/naiphone-lorebook-data.md](docs/naiphone-lorebook-data.md).
- Writes need the `lorebookEdit` permission. `npdLorebookEdit` asks for it before Save, and before Load makes an entry for a contact that has none.
- Export uses `api.v1.lorebook.updateEntry` when it exists, else `removeEntry` + `createEntry` with the same id.
- New app cache keys `npd_hash` (FNV-1a hash of all block bodies, set on save and load) and `npd_auto` (default on). `renderPhoneHome` runs the auto-load once per session when the hash changed.


### Host hooks and API
- New hooks for outfit, location, clock and gallery management from external apps (Hook API 1.5). See [docs/external-apps.md](docs/external-apps.md).
- Story outfit layer: Core keeps its own `narrative_sync` outfit layer. By default it sits at priority 40, below the wardrobe app's 60, and story changes are sent to the wardrobe app as removals. The layer only shows for characters the wardrobe app has no outfit for. "Story changes can override the wardrobe app" moves it to priority 75. Manual changes in the wardrobe app (`reason: "user_action"`) drop the layer. A free regex check runs first, and one small low-temperature generation runs only when new text mentions clothes. A SCENE `wearing:` line in RP is used directly, with no generation. Undo/rewind never re-reads old story text.
- Core handles `naiphone:outfit:removeItem` addressed to it, plus the aliases `naiphone:outfit:unequip`, `dressr:outfit:removeItem` and `dressr:outfit:unequip`. It forwards to the matching or highest-priority outfit provider and relays the `removeItemAck`. If no provider answers within ~450 ms, it falls back to the story layer. New RPCs `removeOutfitItem` / `unequipOutfitItem`.
- New `naiphone:outfit:pushWardrobe`: a provider tells Core what each character owns and whether it is in reach. It feeds chat replies and story context.
- New `naiphone:outfit:addItem` / `discardItem` hooks: Core sends story gains and losses of clothes to the wardrobe app.
- Texting-only chats (roleplay off, groups included) feed the story layer:
  - Messages are labelled by sender.
  - The regex check catches first-person texting phrases.
  - Short replies count ("okay it's on", "done") when an earlier message asked about clothes or named them.
  - The batch buffer timer is cleared with `clearPendingTimer`.
  - The PRIOR CONTEXT block leaves out the batch's own messages.
  - Texting outfits carry a `dayKey` and lapse at 4 am on the phone's clock.
- A location provider moving a character resets that character's story layer. A `"*"` location resets everyone's.
- Fixed: an outfit layer's `suppressTags` now apply even when it has no `v5Tags`.

- Outfit providers can register with `handlesItems: true`. Untargeted `removeItem` / `addItem` / `discardItem` go only to the highest-priority provider that set it, and only those providers' outfits count as "the wardrobe owns this outfit". Before, Mapr (priority 75, uniforms only) took every story clothing command and Dressr never got them. Dressr sets the flag.

- New outfit commands `naiphone:outfit:wearOutfit` / `releaseOutfit` (and `wearOutfit` / `releaseOutfit` RPCs), relayed to the highest-priority `handlesItems` provider with a 2.5 s timeout and no Core fallback. Acks carry `outfitId`, `outfitName`, `created`, `restored`.

- `naiphone:narrative:passage` broadcast: new story text (from the narrative cursor) and each phone chat batch, with `source`, `text`, `priorText`, `characterIds`, `personaId`. Sent whatever the outfit sync settings are: the story cursor now runs with outfit sync off, texting chats are always buffered, and the outfit settings are checked when the batch is read. A SCENE `wearing:` line skips only the outfit read.
- `runSideGeneration`: the narrative outfit extractor and the `budgetGenerate` RPC run one at a time. Without it, Mapr's story-move call and the outfit scan started together after a story generation, and NovelAI refused the second one ("A generation is already in progress").
- Location snapshots take an optional `isHome` (true or false when the provider knows). Core keeps it, passes it on in `location:invalidated`, and returns it from `getEffectiveLocation` for the character's own snapshot (not the `"*"` one). Dressr already reads it before its name guess.

### Phone day
- `phoneDayKey` turns over at 4 am and follows the phone's clock:
  - when date tracking is on, the tracked date;
  - otherwise, a new midnight counter on the clock (`virtualClock.dayIndex`);
  - real time only when the clock is off.
- A clock that is set rather than advanced counts as passing midnight when it goes from 6 pm or later to before noon, and the tracked date moves with it. Crossing 4 am from before 4 am lands on the new day by itself. Moving the clock backwards is assumed to be rare.
- The day key changed, so existing daily outfits are picked once more.
- Clock tick `currTimestamp` now moves one day (1440) per phone day when date tracking is off, from `virtualClock.dayIndex`. Before, it stayed inside one day, so apps that count days by timestamp saw the same day forever. The chat-message clock edit now carries the day count into its tick. Documented in `docs/external-apps.md`.

### Dressr 1.1.5
- `evaluateIntimateExposure`: a worn `full_body` piece now decides cover on its own. It shows the underwear only for reveal words in its name or tags (`FULL_BODY_UPPER_REVEAL_RE` / `FULL_BODY_LOWER_REVEAL_RE`: see-through, sheer, wet, unbuttoned, skirt lift, visible panties and similar). Before, the broad top and bottom word lists ran on dress tags, so "v-neck", "lace trim" or "fitted" put the bra and panties into the image tags. "modest" in the name or tags always covers.
- `COVER_ALL_RE` (modest, conservative, full coverage, full body) in a piece's name or tags always hides the underwear under it, over any reveal word: both pieces under a full-body item, the bra under a top, the panties under a bottom. `MAXI_RE` ("maxi") always hides the panties under a full-body item or a bottom.

### Dressr 1.1.4
Intimate items follow NAIPhone's Adult Content setting, and a character can no longer show as nude while it is off.
- `isIntimateAllowed()` returns `_allowAdult === true`. The `allowIntimateTier` setting stays in the settings shape but is no longer read. The Opts switch became a status line.
- Lorebook import (`applyParsedDressrCharacterToState`), `addItem` and `wearOutfit` always keep intimate pieces and intimate-category outfits. Before, they were dropped while the setting was off.
- While adult content is off, `getLockedUnderwear()` builds plain underwear on the fly for `intimate_top` / `intimate_bottom`: a white bra and white panties (female), grey boxer briefs (male), or plain underwear plus a bra when the closet's unknown-gender switch is on. `assembleOutfitSnapshot` puts these pieces in place of any hidden intimate piece and drops an intimate `lingerie` piece. They are never stored, carry `lockedDefault: true`, never reach `activeItemIds`, and do not raise the tier to `intimate`.
- The closet shows the locked pieces with 🔒 and no Unequip or Gen button. The owned list, the story text and `pushWardrobe` hide intimate pieces.
- `getCharacterGender` falls back to the character's lorebook entry when the contact has no gender: a `Gender:` / `Sex:` line first, else a pronoun count (`noteLoreGenders`, loaded once by `ensureLoreGenders` from `refreshHostData`, and refreshed by each lorebook sync).
- `syncAdultFlagFromPayload` now notices a change to the flag after the first read and resends every outfit and the story text.

### Dressr 1.1.3
- `placePhrase()`: a location label that starts with "On the way" (Mapr trips) reads "on the way to X", not "at On the way to X", in the closet line and the story text.

### Dressr 1.1.2
Fixes from a review against Dressr's intended use.
- Closet screen status lines: the worn saved outfit, a worn uniform with an End Uniform button (`end_worn_uniform`, for a uniform that its app never ends), and "away from home" when the closet is out of reach.
- Release logic moved to `endUniformInWardrobe`, shared by `releaseOutfit` and End Uniform.
- `forgetItemEverywhere` is shared by `discardItem` and the 🗑 button. Before, the button left the item in saved outfits and the uniform's restore list, so it came back.
- Owned items have an edit button (`edit_owned_item`). The Add Clothing modal edits the item in place (`_customDraft.editItemId`). A slot change moves the item in saved outfits and in what is worn.
- Borrowed (`temporary`) pieces show [Borrowed] and a Keep button (`keep_borrowed_item`).
- `wardrobe.storyOnly`: a closet that `addItem` or `wearOutfit` creates for an unknown character snapshots as `patch` with no empty-slot state tags, so the story's piece layers over the lore outfit. Before, "Bob puts on a cap" made Bob nude in a cap. A player change (`user_action` push) or a loaded base outfit clears the flag.
- `location:invalidated` also refreshes the story context, and an unknown location (from the message or from `getEffectiveLocation`) drops the cached place, so "away" no longer sticks.

Fixes from a review of the whole script.
- State:
  - `loadState` shares one in-flight load, so two handlers at startup no longer each change their own copy and erase each other's save.
  - A failed load is no longer cached as an empty state. Saves are blocked until the closet loads, so a read error cannot overwrite the stored closet.
- Hook acks go out right after the outfit snapshot (new `afterSnapshot` argument of `pushOutfitSnapshotForCharacter`), before the wardrobe push, which can wait up to 4.5 s for a location lookup. Before, Core often timed out (~450 ms) and applied a story change a second time.
- Uniforms:
  - `wardrobe.uniform.touchedSlots` records the slots that the wear changed. Release restores only those, and a slot that the uniform emptied only if it is still empty. Uniforms worn before 1.1.1 restore every slot, as before.
  - The name lookup in `wearOutfit` skips outfits with another app's `sourceKey`, so two places with a uniform of the same name no longer share one outfit.
  - A revision rebuild keeps the player's `wearMode`.
  - `discardItem` also removes the piece from saved outfits and from the uniform's `previousEquipped`, so release and saved outfits no longer bring it back.
- `removeItem` and `discardItem` match text by whole words (`textHasPhrase`), so "bra" no longer matches "zebra" or "bracelet".
- `<<<DRESSR_DATA>>>`:
  - Outfit names with "/", "[" or "]" export as `[OUTFIT]` with a `name:` line.
  - Outfits export `source:` and `source_revision:`, and import restores them.
  - Each saved outfit matches at most one block per import, so outfits with the same name no longer merge.
  - A forced re-import edits a piece in place only when no other saved outfit uses it.
  - Character names match by whole words ("Ana" no longer matches "Diana"), and an empty character reference no longer merges into the first character with no lorebook entry.
  - The base-outfit fast path follows the adult-content and dress-over-top-and-bottom rules.
- UI:
  - A silent try-on photo refresh no longer clears another action's busy message.
  - "Save Changes" waits for an AI re-tag, and a re-tag answer no longer writes into a closed or replaced edit draft.
  - Outfit generation keeps the character chosen at the tap.
  - "Sync all base outfits" sets the busy message before its first await, so a double tap runs one scan.
- Story context: `syncDressrStoryContext` waits for the contact list (`ensureContactsLoaded`) and skips wardrobes with no contact. Before, after each reload it wrote raw character ids in place of names until the app was opened.

### Dressr (formerly WishBox) 1.1.0
- Renamed WishBox to Dressr. Everything below changed name:

  | What | Before | Now |
  | --- | --- | --- |
  | Folder | `apps/wishbox/` | `apps/dressr/` |
  | Script id | `naiphone-ext-wishbox` | `naiphone-ext-dressr` |
  | App and provider id | `wishbox` | `dressr` |
  | Storage key | `wishbox_state_v1` | `dressr_state_v1` |
  | Lorebook markers | `<<<WISHBOX_DATA>>>` | `<<<DRESSR_DATA>>>` |
  | Message aliases | `wishbox:outfit:*` | `dressr:outfit:*` |

  Data saved under the WishBox key is not migrated, since WishBox never shipped.
- Removed the gift features:
  - wishlists, checkout, Clickr credits, shipping and delivery, and unboxing;
  - the background tick, the clock-tick handler and `hasBackgroundActivity`;
  - the `wishlist_gen`, `unbox_reaction` and `product_photo` prompts.
- State version 2:
  - wishlisted and refused items are dropped;
  - items in unopened shipments become owned items in their owner's wardrobe;
  - settings keep only known keys.
- `[WISHLIST_ITEM]` / `[WISHLIST]` / `[WISH]` lorebook blocks are skipped and no longer exported.
- Handles `wearOutfit` / `releaseOutfit`: finds the saved outfit by `sourceKey`, else by name, makes it from the pieces if missing (new `uniform` category, `sourceKey` and `wearMode` on saved outfits), swaps the character into it and keeps what they wore in `wardrobe.uniform`. Release restores that only if the uniform is still worn. Location auto-match is skipped while a uniform is worn.
- Saved outfits have a `wearMode`. `patch` outfits change only their own slots (through `equipItemInWardrobe`) and keep the rest. `[OUTFIT]` takes `mode: patch` and exports it, and the outfit editor has a toggle. `wearOutfit` rebuilds an app-made outfit when its `revision` changes (`sourceRevision`).
- Custom Gift became Add Clothing. Its action ids keep the old `custom_gift` / `cg_*` names.

### Mapr 1.0.29
- Private / adult venues follow NAIPhone's adult content setting through `adultVenuesAllowed()` (`_adultContentEnabled`, from `host:ready`, the context sync and background ticks). The `allowPrivateVenues` switch is gone from Opts and its key is no longer read. It stays in `DEFAULT_SETTINGS` so old saves load. The Opts card shows the current state as text. The same check gates the private category, 18+ places, intimate uniforms and the 18+ toggle in the location editor.

### Mapr 1.0.28
- Opts screen: the settings and action buttons sit in cards by purpose (`optsCard`): Schedules & Movement, Travel, Story & Other Apps, Map, Radar & Images, and Lorebook Map Data. The old "World Sync, Districts & Media" card is gone, and its buttons moved into these cards. Two labels now match current behavior: the schedule switch mentions slot starts, and "GM view" covers the Radar and map only.

### Mapr 1.0.27
- GPS Off (`sharingLocation: false`) now hides a character only from the player's screens: Radar, map, Places, Here and scene photos. `buildContextProse` lists the character in "Other known locations" with a "(GPS off: <player> does not know this)" tag, and the Schedules line includes them. Before, GPS Off (with "GM Omniscient Radar" off) left them out of the context, so the AI had no word that they were elsewhere.

### Mapr 1.0.26
Timed slots and override plans:
- Schedule shape: `weekdayTimed` / `weekendTimed` lists of timed slots (`id`, `startMin`, `endMin` in minutes of the day, plus the normal slot fields), and `overrides`: `{ id, name, enabled, replaceDay, rule: { type: weekdays|dates|months|seasons, days, dates ("M-D"), months, seasons }, blocks, timed }`. The normalizer adds empty lists to old records, so no migration step is needed. AI schedule generation keeps both. "Clear slots" clears timed slots but keeps overrides.
- One resolver, `resolveScheduleAt(state, cid, clock, minuteOfDay, dayOffset)`. Order: override timed slot, override block slot, then free time when the override has `replaceDay`, then the day's timed slot, then the block slot (with the old weekday/weekend fallback). `findActiveOverride` picks by rule type: dates, then weekdays, then months, then seasons. Dates, months and seasons match only with the clock date on. Seasons are northern (Mar–May spring). With the date off, the weekday comes from the timestamp, as in `isWeekendFromClock`.
- `getCurrentScheduledSlot` and `getScheduledSlotForBlock` call the resolver. `getCurrentBlockPlan`, `getUpcomingBlockPlans`, `describeSchedulePlans` and `buildUpcomingScheduleForInvite` use `getScheduleSegments` (runs of the same slot, also across midnight), so pins, commitments, invites and the context see exact times. Plans carry `startMin` / `endMin`.
- Detour rolls key on the slot (`slot._key`) instead of the block, so a timed slot rolls once.
- Clock tick: schedules are checked when any slot boundary passes (`scheduleBoundaryCrossed`), not only every 30 minutes.
- Radar: an Overrides tab, a timed-slot list under each slot set, and a note when an override runs today. The slot editor takes `ov:<id>` slot sets, has a custom-times toggle (a block slot switched to custom times is removed from its block), a Clear button, and warns about overlapping timed slots. New override editor (`modal:open_override`, `modal:ov_*`).
- Map Data: timed lines (`09:15-11:00: place | activity`) in `[WEEKDAY]` / `[WEEKEND]` and override sections, and `[SCHEDULE_OVERRIDE: name]` under `[CHARACTER]` with `days`, `dates`, `months`, `seasons`, `whole_day`, `active`. Import replaces the timed lists and overrides of the same name. Export writes both.
- Location delete and sub-zone fixes also cover timed and override slots (`forEachScheduleSlot`).

### Mapr 1.0.25
Schedules and pins:
- Commitments: a slot at the character's `workLocationId` / `schoolLocationId`, or with a work or school word in its activity (`COMMITMENT_WORD_RE`), is a commitment (`isCommitmentSlot`). Other slots are casual.
- Pins store `pinnedAtTs`. `setCharacterPin` (Move window, story moves, Radar pin) ends the pin at the next commitment start if that comes first (`computePinUntilTs`). Invites keep their own cap and now set `pinnedAtTs`.
- `commitmentBreaksPin`: in the clock tick and in Sync, a pin ends when the current block is a commitment that started after `pinnedAtTs` and the character is elsewhere. Sick days keep the pin. Pins from before 1.0.25 count as set 120 minutes before their end.
- Ambient tick: no wandering during a commitment or in the hour before one.
- Story context: a "Schedules" line per listed character (`describeSchedulePlans`): the current commitment (busy, due now, or out sick), the next commitment within 10 hours, and the next casual plan within 5 hours if it comes first.
- The "same spot" group in the context no longer repeats the sub-zone name.
- Saving a schedule slot now refreshes the story context.

### Mapr 1.0.24
Sub-zones:
- Private sub-zones: `isPrivate` on the sub-zone object, `private:` in map data import and export, and a toggle in the location editor. `initiateCharacterTravel` sends non-residents (`isResidentOfLocation`: `residentIds` or the schedule home) to the first open sub-zone through `guestSafeSubZoneId`, unless `opts.allowPrivate` is set. The Move window, invites and story moves set it. Arrival with no sub-zone uses the same rule. The schedule slot editor shows a note when the slot's sub-zone is private for that character.
- Story context: when the player has a sub-zone, people in the same sub-zone are listed apart from people elsewhere at the place ("In the same spot as …" / "Elsewhere at … (not in the same spot)"). The Radar shows "(Same Place)" instead of "(With You)" for another sub-zone.
- Ambient tick: a character who stays at a place has a 30% chance to move to another open sub-zone there. A character never leaves or enters the player's sub-zone this way. The activity prompt names the sub-zone.
- Map drawer: "Here now" groups people by sub-zone and adds "You".

### Mapr 1.0.23
Sub-zones.
- Story moves: Mapr handles `naiphone:narrative:passage`. Gate: a place or sub-zone name in the new text, plus a move word. Then one short `budgetGenerate` call returns `Name => Place > Sub-zone | activity` lines. Characters move through `initiateCharacterTravel` (instant, pinned 2 hours), the player through `travelProtagonistTo` (instant) or a sub-zone change. Queued one at a time. Setting `narrativeMoves` (default on). A returned line counts only when the person's name and the place or sub-zone name sit within three sentences in the new text (`textPlacesPersonNear`), and only the last line per person is used. The player is exempt, since the story often says "you" or "I".
- Move window and schedule slot editor have a sub-zone row (`buildSubZonePickRow`, `modal:move_pick_sub`, `modal:slot_pick_sub`). Both used to take the first sub-zone.
- Who's Here rows have a 📍 button that opens the Move window.
- Here screen: sub-zone buttons at a place the player is not at now travel there (`travel:go` takes `subZoneId`). Before, they did nothing and showed the first one as picked.
- Invites to the player's place start in the player's sub-zone.
- `dedupeSubZoneIds`: sub-zone ids come from names, so same-name sub-zones shared one id. Applied on load, save, Map Data import and generated places.
- `repairSubZoneRefs`: ids of removed sub-zones in presence, travel, schedules and the player's spot fall back to the place's first sub-zone. Runs on load, place save and Map Data import.
- The travel log says "Moved to X at Y" for a move inside one place.

### Mapr 1.0.22
Fixes from a review against Mapr's intended use.
- Weekend from the timestamp when the date is off (was always a weekday). Sick days and detours now change per day too, through the Core timestamp fix.
- Pins more than 12 hours ahead (`PIN_MAX_AHEAD_MINUTES`) are dropped on the next tick: the clock went back.
- During travel, the Hook D snapshot is the trip ("On the way to X", outdoors, `isHome: false`, `locationId: "travel:<id>"`), not the old place.
- Ambient tick: no moves when `autoAdvanceScheduleOnTick` is off or the character is with the player; no wandering into homes or to the player's place; the child "home for the night" move and both weather shelter moves go through `initiateCharacterTravel`, so uniform rules run. The move is saved before the model call, and the activity text goes onto a fresh state afterward (only if the character did not move).
- Sync to Schedules uses `resolveEffectiveSlotWithDetours` and skips pinned characters.
- No home set: a uniform comes off at the next place without one.
- `pruneRemovedContacts`: presence for contacts missing from `getContacts` (checked again with `includeHidden`) is removed after its uniform is released.
- `uniformsToWardrobe` off: held uniforms are released in the wardrobe app (`reclaimWardrobeUniforms`) and Mapr pushes its own layer. `applyUniformForCharacter` also releases a held one first.
- Place delete asks first (`modal:loc_delete_ask`), and people there go to their home.
- Radar shows the pin end time.
- `APP_VERSION` now matches the header (it still said 1.0.20, so the boot log showed the wrong version).

### Mapr 1.0.21
- Location snapshots carry `isHome`: when the character lives somewhere, true only there. When they live nowhere, false at a place with other residents. Otherwise left out.

### Mapr 1.0.20
- Text mentions of WishBox now say Dressr.
- Uniforms go to the closet app through `wearOutfit` (setting `uniformsToWardrobe`, on by default). The presence record keeps `activeUniformHeldBy`. While a closet app holds the uniform, Mapr pushes no layer of its own. Leaving calls `releaseOutfit`.
- Uniforms and custom overrides can list `pieces` per Dressr slot (top, bottom, full_body, overwear, footwear, socks, accessory), in both editors and in `[UNIFORM]` / `[UNIFORM_OVERRIDE]` lines (`top: black polo shirt`). Each goes to Dressr as its own piece, with a `revision` hash. With pieces and no V5 tags, the uniform's tags are the pieces joined. One `buildResolvedUniform` replaces four copies of the resolved shape.
- Sends `naiphone:location:clear` for every character (and `"*"`) with no snapshot when it pushes Hook D, and for ids it pushed before that are gone. Deleted places and Clear All no longer leave stale location tags in Core.
- `loadState` shares the in-flight load, so startup callers no longer build separate state objects (the last save used to win).
- Schedule sync claims the busy flag before its host round-trips, so no second job can start in that gap.
- New place and district ids use `uniqueId`, which checks the id is free. The old random `_10`–`_99` suffix could overwrite an existing place.
- `APP_VERSION` matches the header (it was still 1.0.19).
- `clearScriptTimer` waits for the id: `api.v1.timers.setTimeout` returns a Promise, so clearing it threw "timerId must be a number" and the timer still fired.

## 9.1.4
- Merged LazinessInPerson's pull request #6. Line endings were converted from CRLF to LF, and the helper moved from `src/` to `apps/helper/`. A cast was added in the helper router so `tools/check.mjs` passes.
- Added the Story Painter userscript to the repo (`bridge/NAIPhone-story-painter.user.js`, v1.6.1). It was missing from the repo and the release downloads. The README install steps now include it.
- Bloomr and Lustron image requests now carry the model and generation settings.

## 9.1.3
- Panel values are remembered in `config_memory` (script storage, with a copy in the story). All `api.v1.config.get` calls go through `getConfigValue`.
- `user_preferences` is copied to `user_preferences_backup` in the story and restored from there when script storage is empty.

## 9.1.2
- Storage writes are back to 9.1.0's format. 9.1.1 had stored every value as text and replaced NovelAI's storage functions for all callers. Only `contacts_data` and its backup stay as text. Data saved by 9.1.1 still loads.
- The save guard blocks emptying two or more chats whose contact still exists. It also blocks overwriting a message store that exists but cannot be read.
- A failed background reply no longer re-draws the contact list, which used to roll background activity again. Rolls are at least 15 seconds apart.

## 9.1.1
- `tools/check.mjs` pins TypeScript 5.9 settings, so the check gives the same result after a fresh `npm install`.
- An unreadable contact list is kept under `contacts_data_quarantine` before the list is reset.
- Removed unused code from Kyras's fork.

## 9.1.0
- External app API `naiphone-ext/1.0`, host v1.3 (built by Kyras).
- Discard moved to `apps/discard/` and keeps the `discard_data` storage key.
