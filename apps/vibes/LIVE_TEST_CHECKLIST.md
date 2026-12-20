# Vibes 1.1.0 — Live Test Checklist (NovelAI)

Use this checklist after you paste `dist/NAIPhone.naiscript` (or `dist/NAIPhone.full.naiscript`) and `apps/vibes/NAIPhone-ExtApp-Vibes.naiscript` into a NovelAI story. For Pulse bus tests, also paste `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` (`1.1.0`).

## 1. Setup and Script Load

- [ ] Paste the built NAIPhone script and `apps/vibes/NAIPhone-ExtApp-Vibes.naiscript` into the story script settings.
- [ ] Open the browser console and confirm zero QuickJS errors or parse errors during script load.
- [ ] Open the phone home screen and confirm the `📳 Vibes` icon appears when adult content is on.
- [ ] Open **Settings › Debug info** in NAIPhone and confirm Vibes reports version `1.1.0` and Host API reports `1.13`.

## 2. Adult Gate and Live Lock Screen

- [ ] Start a running toy, then turn `enable_adult_content` off in NAIPhone script settings, trigger a chat render or open Vibes, and confirm Vibes locks with `Adult content is turned off in Settings.` and stops running motors.
- [ ] Confirm the Messenger status bar button hides and Context Preview shows zero Vibes blocks while adult content is off.
- [ ] Turn `enable_adult_content` back on and switch to a persona with an unknown age or an age under 18.
- [ ] Open Vibes and confirm the lock screen shows the exact help text: `Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Vibes.`
- [ ] Tick **Treat as adult** on the persona sheet (or set age to 18+) and reopen Vibes to confirm it unlocks.

## 3. Devices, Zones, Consent Check, and Contact Profile

- [ ] Open the **Devices** tab, tap `+ Add toy`, add a toy for an adult contact, and confirm `keepTyped` preserves typed inputs across redraws in the device form and **Profiles** tab.
- [ ] Equip a toy on an adult contact with **Contact consent check (accept/refuse on equip)** enabled and confirm the accept/refuse step runs before equipping.
- [ ] Add a matching hard limit in **Profiles** (for example `egg` or `plug`), try to equip that archetype on the contact, and confirm Vibes refuses automatically without equipping.
- [ ] Turn **Contact consent check (accept/refuse on equip)** off in **Settings** and confirm equipping bypasses the consent prompt.
- [ ] Equip a second toy on the same anatomy zone (for example `wearable_dual` while `egg` is equipped on `internal`) and confirm Vibes automatically unequips the older toy on that zone.
- [ ] Confirm a single wearer cannot have more than 3 toys equipped at once.
- [ ] Test `Pair`/`Unpair`, `Charge`, `Edit`, and `Delete` on device rows, and resize the phone window around `380x600` to confirm tabs, sliders, buttons, and collapsible sections scroll without clipping.

## 4. Remote Controls, Patterns, and Safety Stops

- [ ] On the **Remote** tab, adjust intensity with the slider and preset buttons (`Off`, `Tease`, `Low`, `Med`, `High`, `Max`) and confirm intensity clamps to the `Max Power` value for the device.
- [ ] Switch patterns (`steady`, `pulse`, `wave`, `random`, `escalate`, `burst`) and confirm the audible risk pill updates (`silent`, `quiet`, `audible`) as intensity rises.
- [ ] Tap `Zap` on a paired, equipped toy with battery above `0%` and confirm battery drops by `1%` and `· zap!` appears until the next passage or reply consumes it in standalone mode.
- [ ] Confirm `Tease Cut` is disabled at `0%` intensity and drops a running toy to `0%` when tapped.
- [ ] Toggle `Edge Cap: Off` / `Edge Cap: On` and confirm `· edge cap` appears in the device summary and context line.
- [ ] Hand remote control to a contact and confirm per-device `Disconnect` revokes control and stops that toy, while global `STOP ALL` stops every device and revokes all non-player remote controllers.

## 5. Messenger, Roleplay, and Story Context Injection (API 1.13)

- [ ] With no equipped toy, confirm **Settings › Preview context** shows `(silent — no equipped eligible devices)` and Context Preview shows zero Vibes blocks.
- [ ] Equip and run a toy on an adult contact in standalone mode, open **Context Preview** in that 1-on-1 chat, and confirm `[ Vibes ]` appears at the tail of the prompt (`chatPlacement: "reply_note"`).
- [ ] Open a second unrelated adult chat with no equipped toy and confirm zero Vibes blocks leak from the first chat (`threadSections` scoping).
- [ ] Add a hard limit on the contact in **Profiles** and confirm `Limits:` appears in the `[ Vibes ]` block.
- [ ] Trigger `Zap` before sending a message in standalone mode and confirm `Event: just hit with a sudden sharp zap.` appears in Context Preview, then clears on the reply after that one.
- [ ] Lower a toy battery to `15%` or below and confirm `(battery blinking low)` appears in the context block and a low-battery banner shows in the UI.
- [ ] Confirm that when a contact holds the remote for the player toy in an apart chat, Vibes emits the remote control context without false in-person audible buzz cues.

## 6. Messenger Status Bar Button and Quick Remote Modal

- [ ] In **Vibes › Settings**, set **Messenger status bar button** to `Quick modal`, return to an adult chat, and confirm the `📳` button sits beside Director and CoT.
- [ ] Tap `📳` in a chat with no equipped toy and confirm the empty state shows `No equipped toy in this chat yet.` and `+ Equip / Pair toy for <Name>`.
- [ ] Tap `📳` in a chat with an equipped toy and confirm the Quick Remote Modal shows intensity and pattern controls, `Zap`, `Tease Cut`, `Edge Cap`, `Stealth`, `Disconnect` (when contact-controlled), `STOP ALL`, `Mute chat`, and `Open full Vibes app ›`.
- [ ] Tap `Mute chat` and confirm `[ Vibes ]` disappears from Context Preview for that thread. Tap `Unmute chat` and confirm it returns.
- [ ] Switch **Messenger status bar button** to `Open Vibes` and confirm tapping `📳` opens the full Vibes app directly (`deep_link`).
- [ ] Open a chat with an underage or unknown-age contact and confirm the `📳` button does not render.

## 7. Multi-Partner Group Chat, Location Chat, and Main Story

- [ ] Equip toys on two adult contacts in an all-adult group chat, open the `📳` Quick Modal, and confirm multi-wearer tabs switch between wearers and `[ Vibes ]` reflects equipped members in that thread.
- [ ] Add an underage or unknown-age member to a group chat and confirm Vibes suppresses all context and hides the `📳` button.
- [ ] Test inside **Location Chat** (when Mapr is active) and confirm Vibes uses in-person audible cues and shows room wearers in the Quick Modal.
- [ ] Generate a main-story passage with an active toy and confirm Vibes injects `[ Vibes ]` inside `📱 Phone History (Omniscient)` when **Story context output** is enabled.

## 8. Passage Cues and Branch-Safe Undo (Story and Chat)

- [ ] Set a toy to `escalate`, generate a passage or reply, and confirm intensity steps up by `+5` (clamped to `Max Power` and Public Stealth).
- [ ] Write player-line remote cues such as `"I turn it up"`, `"switch to pulse"`, `"I hit max"`, and `"I turn it off"` and confirm the controlled toy updates accordingly.
- [ ] Test a wearer self-removal line (`"Mira pulls it out"`) on an unlocked toy and confirm it unequips. Repeat on a locked toy (`keyholderId` set to another character) and confirm Vibes ignores the removal.
- [ ] Generate a main-story passage that changes intensity, press NovelAI **Undo**, and confirm Vibes rolls back the intensity change.
- [ ] Test Messenger **Delete**, **Redo**, **Swipe**, **Rewind**, and **Wipe Conversation** and confirm chat deltas roll back cleanly without corrupting story undo history.
- [ ] Press `STOP ALL` (or `Tease Cut`, `Off`, or `Disconnect`), then trigger **Undo** or Messenger **Delete** / **Rewind**, and confirm rollback never raises intensity after a manual stop.

## 9. Hook B Clock, Battery, Persona Switching, and Reload Persistence

- [ ] Advance the phone clock by 30 minutes with a running toy and confirm battery drains (faster on `burst`, `random`, or `escalate`) and `escalate` advances `+5` per 5 clock minutes.
- [ ] Leave an equipped toy at `0%` intensity and an unequipped toy below `100%`, advance the phone clock by 1 hour, and confirm the equipped idle toy drains slightly (`1.5%/h`) while the unequipped toy recharges (`+50%/h`).
- [ ] Drain a running toy to `<= 15%` to confirm the low-battery warning, then down to `0%` to confirm dead-battery shutoff (`intensity` set to `0`, `Zap` disabled).
- [ ] Turn **Battery simulation** off in **Settings** and confirm the readout switches to `🔋 ∞` and battery does not drain.
- [ ] Advance the phone clock by 2 hours (`>= 120` minutes) and confirm running toys auto-stop.
- [ ] Step the phone clock backward and confirm battery never gains negative drain.
- [ ] Switch to a second adult persona and confirm running motors on the first persona stop while keeping `equipped` and `paired` state intact.
- [ ] Reload the browser tab and confirm devices, profiles, settings, and mute flags persist.

## 10. Pulse 1.1.0 Bus, Overstim Guard, Programs, and Auto-Edge

- [ ] With Pulse `1.1.0` loaded, open **Vibes › Settings** and confirm the header reports `Pulse: connected`.
- [ ] Run a toy and confirm Pulse displays the incoming Vibes stimulus without Vibes emitting a competing standalone wearer block in Context Preview.
- [ ] Mute the chat in Pulse only (not Vibes) and confirm Vibes falls back to emitting standalone context for that thread.
- [ ] Tap `Quick Zap` and confirm Pulse arousal rises, then undo the matching passage and confirm Pulse reverts the delta.
- [ ] Enable **Auto-Edge** in the **Programs** tab, let Pulse hit `edge_reached`, and confirm Vibes cuts to `0`, waits the configured pause, and resumes automatically.
- [ ] Set **On climax: Gentle (10)**, verify climax drops intensity to `10`, then trigger `overstimulated` and confirm Vibes always stops to `0`.
- [ ] Start **Slow Warmup** in **Programs**, advance the phone clock across steps, and confirm the step intensity/pattern advances. Move the manual slider and confirm the program cancels.
- [ ] Toggle `Stealth: On` on a device card and confirm intensity stays below `audible` for the current place and outfit coverage.

## 11. Synced Twin Toys and Two-Way AI Control

- [ ] Pair two adult devices on different wearers in `mirror` mode, change intensity on one, and confirm the partner device clamps independently to its own `Max Power`. Confirm `STOP ALL` keeps the sync link intact.
- [ ] Switch the pair to `haptic_link` while Pulse is connected and confirm Pulse registers the two-way link without duplicate stimulus pushes. Turn Pulse integration off and confirm Vibes falls back to `mirror` with the offline chip.
- [ ] Set **AI contact controller** to `Manual`, tap **Let contact act now** on a contact-controlled card, and confirm `vibes_controller_turn` updates the toy and shows a banner.
- [ ] Set **AI contact controller** to `Auto`, send a reply, tap `STOP ALL` before the reply finishes, and confirm any late AI response is discarded (`controlEpoch` guard).

## 12. Dressr, Mapr, Streamr, Lore Tags, Save/Load, and Vibes Bus

- [ ] Equip a concealed toy (`egg`) and confirm Dressr never adds an item to the outfit layer.
- [ ] Enable Hook A sync on an exposed/lockable toy (`wand` or `chastity_vibe`), equip and unequip it, and confirm it adds and removes cleanly (including Core's `narrative_sync` fallback).
- [ ] Equip a `panty` vibe, remove bottom underwear in Dressr, and confirm Vibes warns (or unequips when **Auto-unequip panty** is on).
- [ ] With Mapr active, compare `audibleRisk` in a quiet venue (`library`) versus a loud venue (`nightlife`) and confirm masking drops noise risk in loud places.
- [ ] Switch a toy to `bluetooth`, move the controller to another location, and confirm Vibes pauses the toy with `Out of range`. Move them back and confirm the toy does not auto-restart.
- [ ] Assign a toy's remote to `Stream`, start a Streamr stream, send a Superchat tip, verify burst + restore while live, hit the stream goal for `goalBurst`, and end the stream to confirm stop at `0`.
- [ ] Add `## vibes:owns=egg,panty vibes:public_play=thrill` and `## pulse:risk_thrill=false` to a contact's lorebook entry, open **Profiles**, and confirm the conflict warning appears.
- [ ] Tap **Save `<<<VIBES_DATA>>>`** in **Settings**, confirm the `Vibes Data` lorebook entry is written, then tap **Load `<<<VIBES_DATA>>>`** in a fresh story to verify round-trip import.
- [ ] (Optional) Test stock NAIPhone `9.1.11` (API `1.12`) fallback banner and `Copy remote note` box, and confirm `dist/NAIPhone-Lite.naiscript` loads without errors.
