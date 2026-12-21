# Pulse 1.4.0 — Live Test Checklist (NovelAI)

Use this checklist after you paste `dist/NAIPhone.naiscript` (or `dist/NAIPhone.full.naiscript`) and `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` into a NovelAI story.

## 1. Setup and Script Load

- [ ] Paste the built NAIPhone script and `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` into the story script settings.
- [ ] Open the browser console and confirm zero QuickJS errors or parse errors during script load.
- [ ] Open the phone home screen and confirm the `💓 Pulse` icon appears when adult content is on.
- [ ] Open **Settings › Debug info** and confirm Pulse reports version `1.4.0` and Host API reports `1.14`.

## 2. Adult Gate and Live Lock Screen

- [ ] Turn `enable_adult_content` off in NAIPhone script settings, trigger a chat render or open Pulse, and confirm Pulse locks immediately.
- [ ] Confirm the Messenger status bar button hides while adult content is off.
- [ ] Confirm Context Preview in Messenger shows zero Pulse blocks while adult content is off.
- [ ] Turn `enable_adult_content` back on and switch to a persona with an unknown age or an age under 18.
- [ ] Open Pulse and confirm the lock screen shows the exact help text: `Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Pulse.`
- [ ] Tick **Treat as adult** on the persona sheet (or set age to 18+) and tap **Re-check** to confirm Pulse unlocks.

## 3. First-Run Onboarding, Collapsible Sections, and UI Layout

- [ ] Open Pulse for the first time with an adult persona and `bodyWords` unset; confirm it stays on the **Scene** tab instead of redirecting to **Body**.
- [ ] Open **Profiles**, pick an adult contact, expand **Fine-tune response** and **Fantasy / Unrealistic**, and toggle a checkbox or chip; confirm both sections stay open across redraws.
- [ ] Open **Continuity & marks** on **Scene** and **More link options** on **Links**; confirm they stay open across taps and pressing **Enter** saves text inputs without requiring a button tap.
- [ ] Type a custom beat nudge, tap **Set** (or press **Enter**), and confirm the text input clears and a **Clear** button appears next to `Queued beat:`.
- [ ] Test `-15` / `+15` buttons for **Arousal** and **Poise** on a partner card and expand **Gas / Brake** to confirm the **Recent changes** log displays entries.
- [ ] Open **💓** Quick Modal and **Suggest profile from lorebook** under a light NovelAI theme and confirm both modals keep a readable dark background.
- [ ] Resize the phone window around `380x600` and confirm nav tabs (`Scene`, `Profiles`, `Links`, `Body`, `Settings`, with active counts) do not wrap unevenly and scroll cleanly.

## 4. Messenger and Roleplay Context Injection (API 1.13)

- [ ] Send a heated message in a 1-on-1 adult chat and open **Context Preview**.
- [ ] Confirm `[ 💓 Pulse profile ]` appears in the system prompt block (`chatPlacement: "system"`).
- [ ] Confirm `[ 💓 Pulse scene ]` appears at the tail of the prompt (`chatPlacement: "reply_note"`).
- [ ] Open a second adult chat that has zero heat and confirm zero Pulse blocks leak from the first chat.
- [ ] Keep **Static profile timing** on `when_heated` and confirm a calm chat emits no static block.
- [ ] Send two consecutive heated replies and confirm the system block stays stable for NovelAI prompt caching.

## 5. Messenger Status Bar Button and Quick Modal

- [ ] In a new story, confirm **Pulse › Settings › 💓 button in Messenger chats** is on `Quick modal`, return to an adult chat, and confirm the `💓` button sits beside Director and CoT.
- [ ] Tap `💓` and confirm the Quick Modal shows partner meters, Gas / Brake balance, pace lock, self-touch, nudges, **Stop / Pull back**, **Log climax**, **Cool down**, **Mute this chat**, and **Open Pulse ›**. Confirm **Log climax** asks for a second tap, and that taps in the modal respond without a delay.
- [ ] Tap **Mute this chat** and confirm Pulse context vanishes from Context Preview for that thread.
- [ ] Tap **Unmute Pulse** in the Quick Modal banner and confirm context returns.
- [ ] Switch **💓 button in Messenger chats** to `Open Pulse` and confirm tapping `💓` opens the full Pulse app directly on that chat scene (`deep_link`).
- [ ] Open a chat with an underage or unknown-age contact and confirm the `💓` button does not render.

## 6. Live AI Simulation Quality

- [ ] Run a **sexting (apart)** scene and confirm replies reflect physical distance, texting style, and phone-screen discretion when privacy is `semi-private` or `public`.
- [ ] Compare a high-poise contact with a low-composure state and confirm tone, sentence length, and hesitations shift clearly.
- [ ] Toggle **Self-touch** to `Hidden` and `Open` during sexting and confirm replies reflect one-hand typing cues.
- [ ] Build high drive under a `public` or `semi-private` privacy toggle, switch to `private` (or lock the door in text), and confirm the brake-release surge shifts the next reply.
- [ ] Confirm **Anti-cliche realism cues** keep reactions physical and varied without repeating stock phrases.
- [ ] Add a hard limit to a contact and verify the AI respects the limit and the agency rule under high arousal.
- [ ] Test at least one fantasy trait (`orgasm_lock`, `no_pleasure`, or `heat_cycle`) and confirm the AI follows the trait description.
- [ ] Send plain sentences containing climax-adjacent words (e.g., `"her hands came up"`, `"she came inside the house"`, `"the climax of the movie"`) and confirm Pulse does not falsely log a climax.

## 7. Multi-Partner Group Chat, Location Chat, and Main Story

- [ ] Run a heated exchange in an all-adult group chat and confirm Pulse tracks multiple participants and caps context output at 4.
- [ ] Add an underage or unknown-age member to a group chat and confirm Pulse suppresses all context and hides the `💓` button.
- [ ] Test inside **Location Chat** (when a location provider such as Mapr is active) and confirm Pulse uses `in_person` mode and live room members.
- [ ] Generate a heated main-story passage and confirm Pulse injects `[ 💓 Pulse ]` into `📱 Phone History (Omniscient)`.
- [ ] Generate a heated main-story passage between two adult NPCs with the persona absent (including quoted dialogue like `"I want you"`) and confirm persona familiarity, tension, and encounter totals do not change.

## 8. Undo, Redo, Swipe, Delete, Rewind, Wipe, and Scene Switch

- [ ] Queue a beat nudge, generate a main-story passage, press NovelAI **Undo**, and confirm Pulse rolls back the meters and restores the nudge.
- [ ] Queue a beat nudge in Messenger, generate a reply, tap **Redo**, and confirm Pulse rolls back the old reply delta and restores the nudge.
- [ ] Trigger Messenger **Redo** and **Swipe** and inspect **Context Preview** / the generated reply to confirm `naiphone:thread:replyRewrite` delivers rolled-back meters to the rewritten prompt while keeping the player's own message.
- [ ] Test Messenger **Swipe**, **Delete**, **Rewind**, and **Wipe Conversation** and confirm each rolls back matching chat deltas without corrupting story undo history.
- [ ] Trigger an in-character scene switch (`naiphone:scene:switched`) between texting and in-person and confirm heat carries across the transition.

## 9. Hook B Clock, Persona Switching, and Reload Persistence

- [ ] Advance the phone clock by 30 minutes and confirm excitation, arousal, and focus brake decay while composure and stamina recover.
- [ ] Advance the phone clock by 2 hours and confirm idle scenes end and transfer unresolved tension.
- [ ] Step the phone clock backward and confirm meters do not gain negative decay.
- [ ] Toggle the phone clock off and back on and confirm active timers keep valid remaining minutes.
- [ ] Switch to a second adult persona and confirm zero meters, scenes, or pair chemistry carry over from the first persona.
- [ ] Reload the browser tab and confirm profiles, pair chemistry, settings, and live scenes persist.
- [ ] Delete a contact from Messenger (which sets `inContacts: false` while preserving data) and re-add them to confirm their Pulse profile and chemistry return; remove a contact completely from the host contact list and confirm it is pruned.

## 10. Tier 2 AI Analyzer and Lorebook Profile Suggestion

- [ ] Open the Instructions Manager and confirm `pulse_analyze` and `pulse_profile_suggest` appear under the `💓` Pulse category filter and respect custom user prompts.
- [ ] Test **Settings › AI scene analyzer (Tier 2)** in `off`, `heated`, and `always` modes.
- [ ] Confirm Tier 2 replaces Tier 1 numeric deltas instead of stacking, preserves passive `selfTouch` ticks, and updates `position`, `displaced`, `bodyCues`, `marks`, and `learnedCandidate`.
- [ ] Confirm Tier 1 climax side effects defer until Tier 2 confirms `climax: true` and fall back to Tier 1 if Tier 2 fails or times out.
- [ ] Trigger two rapid replies on the same scene and confirm any stale Tier 2 result from the first reply is dropped.
- [ ] On an adult contact's **Profile**, tap **Suggest profile from lorebook**, inspect the JSON modal, and confirm saving applies the suggested overrides.

## 11. Shared Sensation Links

- [ ] Tap **Links** in a scene or **Shared links** on a profile, confirm the **Links** tab opens with that character as **To**, confirm **From** and **To** open one name list at a time, add and remove a link, and change `delay` (`instant`, `next_turn`, `5m`–`120m`), `anatomyMap` (`vague`, `converted`, `actual`), and `climaxMode` (`edge_only`, `can_climax`, `force_sync`, `mutual_lock`).
- [ ] Confirm conflict warnings appear when combining `mutual_lock` with `orgasm_lock` or a non-instant delay.
- [ ] Add a `## pulse:link=` tag to a character's lorebook entry, confirm it syncs into Pulse, delete it in the **Links** tab, and reload to confirm `dismissedLoreLinks` keeps it dismissed.
- [ ] Verify `mirror`, `steal`, and `split` transfer scaling and `anatomyMap` wording in **Context Preview**.
- [ ] Queue a `next_turn` or phone-clock-minute delayed echo, confirm it delivers on time, and confirm Undo / Redo / Delete cancels pending echoes from the undone passage.
- [ ] Trigger a link while the receiving contact is off-screen and confirm the hit appears in the **Links** tab and as a calm ambient whisper, flips to `[seen]` when the contact returns on-screen, and reverts to `[new]` on Undo.
- [ ] Confirm links cannot target or propagate to an underage or unknown-age contact.

## 12. Cross-App Integrations

- [ ] **Streamr:** Start an adult Streamr stream (with numeric `mood.arousal`) with an adult contact, send a heated text to that contact, and confirm their Pulse meters do not rise. End the stream, send another heated text, and confirm the meters rise again.
- [ ] **Streamr (non-adult):** Start a non-adult stream (no numeric `mood.arousal`) and confirm Pulse meters still update normally.
- [ ] **Dressr:** Expose intimate zones (`chest`, `nipples`, `groin`, `butt`) and confirm directional drive gain and low-familiarity shy `focusBrake`, while baseline outfit loads and `thighs` alone do not raise drive.
- [ ] **Mapr:** Move between `public`, `semi_private`, and `private` rooms to verify auto-privacy and brake-release surge. Confirm whole-word bath rooms (`spa`, `shower`, `bath`) clear `clearsOnBathe` marks while words like `space` do not. Confirm manual privacy chips stay sticky until room change or scene end.
- [ ] **Needr:** Confirm start-of-scene boosts apply from Needr levels (`want` / `need` / `urgent`), `soloOutlet: "never"` suppresses the organic self-touch urge, passage climaxes do not double-emit Needr `release`, and manual **Log climax** emits `release` (in-person) or `solo_release` (sexting/solo).
- [ ] **Hex:** With active `arousal` / `drunk` dials, open Pulse and confirm persona baseline arousal rises and brakes soften.
- [ ] **Chastity (`integrations.chastity`):** With chastity outfit tags active, confirm the locked-device banner appears on **Body**, surfaces in context, and suppresses the persona organic self-touch urge.
- [ ] **Integration toggles:** Disable individual checkboxes under **Settings › Integrations** (`dressr`, `mapr`, `needr`, `streamr`, `hex`, `chastity`) and confirm each stops reacting.

## 13. Manual `<<<PULSE_DATA>>>` Save/Load and External Intimacy Bus

- [ ] In **Settings**, tap **Save `<<<PULSE_DATA>>>`** and confirm a disabled `Pulse Data` lorebook entry (with `## APP IGNORE`) is created or updated in-place without clobbering surrounding text.
- [ ] In a fresh story, tap **Load `<<<PULSE_DATA>>>`** and confirm settings, persona body, profile overrides, pair familiarity/tension/learned notes, and links restore cleanly (including name fallback when lorebook IDs differ).
- [ ] (With a companion app or dev console broadcast) Verify `naiphone:intimacy:ready`, `query` / `result` (including `profileSummary`), `applyEvent` / `revert`, `setStimulus` / `clearStimulus` (including `edgingCap` and TTL expiry), and `setModifier` / `clearModifier`.
- [ ] Confirm active `Mod: ... ×` and `Stim: ... ×` chips render on **Profile** and **Body** and can be dismissed manually.

## 14. Phase 4: Live-Scene Visual Tags and Background Check-In Texts

- [ ] Build arousal or add lingering marks / displaced clothes in an active `in_person` or `story` scene and confirm live-scene image surfaces (`messenger` chat photo, Roleplay snapshot, `camera` live shot, `streamr` webcam) include Pulse's physical cue tags.
- [ ] Confirm static portraits, avatars, `dressr` try-ons, `bloomr` profiles, and `ourspace` profiles do **not** receive Pulse's live-scene visual tags.
- [ ] Turn off **Settings › Push live-scene visual cue tags (API 1.13+)** (or turn `enable_adult_content` off) and confirm visual tags clear immediately.
- [ ] Start an adult Streamr stream with a heated adult contact and confirm Pulse yields that streamer's visual tags until the stream ends.
- [ ] Open the Instructions Manager and confirm `pulse_checkin` appears under the `💓` Pulse category filter.
- [ ] Enable **Settings › Background lingering-tension check-in texts**, leave a non-muted adult contact idle with `tension >= 45` (or an unseen off-screen link hit), trigger background activity, and confirm the check-in message lands with a banner, vents tension, and respects cooldowns.
- [ ] Confirm background check-in texts do **not** fire when adult content is off, the contact is muted, in an active scene, co-located (Mapr), asleep (Needr), or actively streaming on Streamr.

## 15. Stock NAIPhone 9.1.11 Fallback and NAIPhone Lite

- [ ] (Optional) Test Pulse on stock NAIPhone `9.1.11` (API `1.12`) and confirm the fallback banner and **Copy scene note** box appear while story context still works.
- [ ] (Optional) Test with `dist/NAIPhone-Lite.naiscript` and confirm Pulse registers, renders, and injects chat/story context without missing-module errors.
