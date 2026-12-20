# Pulse 1.1.5 — Live Test Checklist (NovelAI)

Use this checklist after you paste `dist/NAIPhone.naiscript` (or `dist/NAIPhone.full.naiscript`) and `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` into a NovelAI story.

## 1. Setup and Script Load

- [ ] Paste the built NAIPhone script and `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` into the story script settings.
- [ ] Open the browser console and confirm zero QuickJS errors or parse errors during script load.
- [ ] Open the phone home screen and confirm the `💓 Pulse` icon appears when adult content is on.
- [ ] Open **Settings › Debug info** and confirm Pulse reports version `1.1.5` and Host API reports `1.13`.

## 2. Adult Gate and Live Lock Screen

- [ ] Turn `enable_adult_content` off in NAIPhone script settings, trigger a chat render or open Pulse, and confirm Pulse locks immediately.
- [ ] Confirm the Messenger status bar button hides while adult content is off.
- [ ] Confirm Context Preview in Messenger shows zero Pulse blocks while adult content is off.
- [ ] Turn `enable_adult_content` back on and switch to a persona with an unknown age or an age under 18.
- [ ] Open Pulse and confirm the lock screen shows the exact help text: `Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Pulse.`
- [ ] Tick **Treat as adult** on the persona sheet (or set age to 18+) and tap **Re-check** to confirm Pulse unlocks.

## 3. First-Run Persona Body and UI Layout

- [ ] Open Pulse for the first time with an adult persona and confirm it opens on the **Body** tab.
- [ ] Select **Your body** (`penis`, `vulva`, or `both`) and confirm the prompt line disappears.
- [ ] Open **Profiles**, pick an adult contact, type into **Turn-ons**, and toggle a chip to confirm `keepTyped` keeps unsaved text across redraws.
- [ ] Expand **Fantasy / Unrealistic** and confirm all 19 trait checkboxes and the 6-trait cap toast work cleanly.
- [ ] Resize the phone window around `380x600` and confirm tabs, meter bars, sliders, and collapsible sections scroll without clipping.

## 4. Messenger and Roleplay Context Injection (API 1.13)

- [ ] Send a heated message in a 1-on-1 adult chat and open **Context Preview**.
- [ ] Confirm `[ 💓 Pulse profile ]` appears in the system prompt block (`chatPlacement: "system"`).
- [ ] Confirm `[ 💓 Pulse scene ]` appears at the tail of the prompt (`chatPlacement: "reply_note"`).
- [ ] Open a second adult chat that has zero heat and confirm zero Pulse blocks leak from the first chat.
- [ ] Keep **Static profile timing** on `when_heated` and confirm a calm chat emits no static block.
- [ ] Send two consecutive heated replies and confirm the system block stays stable for NovelAI prompt caching.

## 5. Messenger Status Bar Button and Quick Modal

- [ ] In **Pulse › Settings**, set **Messenger status bar button** to `Quick modal`, return to an adult chat, and confirm the `💓` button sits beside Director and CoT.
- [ ] Tap `💓` and confirm the Quick Modal shows partner meters, Gas / Brake balance, pace lock, self-touch, nudges, **Stop / Pull back**, **Log climax**, **Cool down**, **Mute this chat**, and **Open Pulse ›**.
- [ ] Tap **Mute this chat** and confirm Pulse context vanishes from Context Preview for that thread.
- [ ] Tap **Unmute Pulse** in the Quick Modal banner and confirm context returns.
- [ ] Switch **Messenger status bar button** to `Open Pulse` and confirm tapping `💓` opens the full Pulse app directly on that chat scene (`deep_link`).
- [ ] Open a chat with an underage or unknown-age contact and confirm the `💓` button does not render.

## 6. Live AI Simulation Quality

- [ ] Run a **sexting (apart)** scene and confirm replies reflect physical distance, texting style, and phone-screen discretion when privacy is `semi-private` or `public`.
- [ ] Compare a high-poise contact with a low-composure state and confirm tone, sentence length, and hesitations shift clearly.
- [ ] Toggle **Self-touch** to `Hidden` and `Open` during sexting and confirm replies reflect one-hand typing cues.
- [ ] Build high drive under a `public` or `semi-private` privacy toggle, switch to `private` (or lock the door in text), and confirm the brake-release surge shifts the next reply.
- [ ] Confirm **Anti-cliche realism cues** keep reactions physical and varied without repeating stock phrases.
- [ ] Add a hard limit to a contact and verify the AI respects the limit and the agency rule under high arousal.
- [ ] Test at least one fantasy trait (`orgasm_lock`, `no_pleasure`, or `heat_cycle`) and confirm the AI follows the trait description.

## 7. Multi-Partner Group Chat, Location Chat, and Main Story

- [ ] Run a heated exchange in an all-adult group chat and confirm Pulse tracks multiple participants and caps context output at 4.
- [ ] Add an underage or unknown-age member to a group chat and confirm Pulse suppresses all context and hides the `💓` button.
- [ ] Test inside **Location Chat** (when a location provider such as Mapr is active) and confirm Pulse uses `in_person` mode and live room members.
- [ ] Generate a heated main-story passage and confirm Pulse injects `[ 💓 Pulse ]` into `📱 Phone History (Omniscient)`.

## 8. Undo, Redo, Swipe, Delete, Rewind, Wipe, and Scene Switch

- [ ] Queue a beat nudge, generate a main-story passage, press NovelAI **Undo**, and confirm Pulse rolls back the meters and restores the nudge.
- [ ] Queue a beat nudge in Messenger, generate a reply, tap **Redo**, and confirm Pulse rolls back the old reply delta and restores the nudge.
- [ ] Test Messenger **Swipe**, **Delete**, **Rewind**, and **Wipe Conversation** and confirm each rolls back matching chat deltas without corrupting story undo history.
- [ ] Trigger an in-character scene switch (`naiphone:scene:switched`) between texting and in-person and confirm heat carries across the transition.

## 9. Hook B Clock, Persona Switching, and Reload Persistence

- [ ] Advance the phone clock by 30 minutes and confirm excitation, arousal, and focus brake decay while composure and stamina recover.
- [ ] Advance the phone clock by 2 hours and confirm idle scenes end and transfer unresolved tension.
- [ ] Step the phone clock backward and confirm meters do not gain negative decay.
- [ ] Toggle the phone clock off and back on and confirm active timers keep valid remaining minutes.
- [ ] Switch to a second adult persona and confirm zero meters, scenes, or pair chemistry carry over from the first persona.
- [ ] Reload the browser tab and confirm profiles, pair chemistry, settings, and live scenes persist.
- [ ] Hide a contact (if applicable) versus deleting a contact and confirm only deleted contacts are pruned.
- [ ] Start an adult Streamr stream with an adult contact, send a heated text to that contact, and confirm their Pulse meters do not rise. End the stream, send another one, and confirm the meters rise again.

## 10. Stock NAIPhone 9.1.11 Fallback and NAIPhone Lite

- [ ] (Optional) Test Pulse on stock NAIPhone `9.1.11` (API `1.12`) and confirm the fallback banner and **Copy scene note** box appear while story context still works.
- [ ] (Optional) Test with `dist/NAIPhone-Lite.naiscript` and confirm Pulse registers, renders, and injects chat/story context without missing-module errors.
