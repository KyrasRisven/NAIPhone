# Vibes 1.3.0 — Live Test Checklist (NovelAI)

Use this checklist after you paste `dist/NAIPhone.naiscript` (or `dist/NAIPhone.full.naiscript`) and `apps/vibes/NAIPhone-ExtApp-Vibes.naiscript` into a NovelAI story. For Pulse bus tests, also paste `apps/pulse/NAIPhone-ExtApp-Pulse.naiscript` (`1.1.0+`).

## 1. Setup and Script Load

- [x] Paste the built NAIPhone script and `apps/vibes/NAIPhone-ExtApp-Vibes.naiscript` into the story script settings.
- [x] Open the browser console and confirm zero QuickJS errors or parse errors during script load.
- [x] Open the phone home screen and confirm the `📳 Vibes` icon appears when adult content is on.
- [x] Open **Settings › Debug info** in NAIPhone and confirm Vibes reports version `1.1.0` and Host API reports `1.13`.

## 2. Adult Gate and Live Lock Screen

- [ ] Start a running toy, then turn `enable_adult_content` off in NAIPhone script settings, trigger a chat render or open Vibes, and confirm Vibes locks with `Adult content is turned off in Settings.` and stops running motors.
  - **Partly.** The toys stop and Vibes is locked. The icon also goes away, so the lock text did not show on the screen.
- [x] Confirm the Messenger status bar button hides and Context Preview shows zero Vibes blocks while adult content is off.
- [x] Turn `enable_adult_content` back on and switch to a persona with an unknown age or an age under 18.
- [x] Open Vibes and confirm the lock screen shows the exact help text: `Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Vibes.`
- [x] Tick **Treat as adult** on the persona sheet (or set age to 18+) and tap **Re-check** on the Vibes lock screen to confirm it unlocks.

## 3. Devices, Zones, Consent Check, and Contact Profile

- [x] Open the **Devices** tab, tap `+ Add toy`, add a toy for an adult contact, and confirm `keepTyped` preserves typed text fields (`Name`, `Note`, and `Hard limits` in **Profiles**) across redraws.
  - **Pass.** But each tap on a chip closes **Advanced & Integrations** (fault 1).
- [x] On **New Device**, confirm **Wearer**, **Archetype**, and **Noise profile** use tap-chip pickers instead of raw text boxes, and selecting `Chastity Vibe`, `Vibrating Plug`, or `Handheld Wand` immediately reveals **Hook A** / **Keyholder** inside **Advanced & Integrations** before saving.
- [x] In **Profiles**, confirm **Style**, **Wear attitude**, **Public play**, and **Reaction** use tap-chip pickers (with a `Default` chip), and saving displays a green `Profile saved.` banner.
  - **Pass.** The banner is at the top of the page and the **Save profile** button is at the bottom, so you do not see the banner.
- [x] Equip a toy on an adult contact with **Contact consent check (accept/refuse on equip)** enabled and confirm the accept/refuse step runs before equipping.
- [x] Add a matching hard limit in **Profiles** (for example `egg` or `plug`), try to equip that archetype on the contact, and confirm Vibes refuses automatically without equipping.
- [x] Turn **Contact consent check (accept/refuse on equip)** off in **Settings** and confirm equipping bypasses the consent prompt.
- [x] Equip a second toy on the same anatomy zone (for example `wearable_dual` while `egg` is equipped on `internal`) and confirm Vibes automatically unequips the older toy on that zone.
- [x] Confirm a single wearer cannot have more than 3 toys equipped at once.
- [x] Test `Pair`/`Unpair`, `Charge`, `Edit`, and 2-step `Delete` (`Delete` then `Confirm delete?` or `Cancel`) on device rows, and resize the phone window around `380x600` to confirm all 5 tabs (`Remote`, `Devices`, `Modes`, `Profiles`, `Settings`), sliders, buttons, and collapsible sections fit and scroll without clipping.

## 4. Remote Controls, Patterns, and Safety Stops

- [x] On the empty **Remote** tab (no equipped toys), confirm an **Open Devices** button appears along with quick `Equip` buttons for stored devices.
- [x] On the **Remote** tab, adjust intensity with the slider and preset buttons (`Off`, `Tease`, `Low`, `Med`, `High`, `Max`) and confirm intensity clamps to the `Max Power` value for the device. Set `Max Power` below `100` (for example `60`), tap `Max`, and confirm only `Max` highlights.
- [x] Switch patterns (`steady`, `pulse`, `wave`, `random`, `escalate`, `burst`) and confirm the audible risk text updates (`silent`, `quiet`, `audible`) with its own color separate from the battery readout (low battery turns coral red even when `silent`).
- [x] Tap `Zap` on a paired, equipped toy with battery above `0%` and confirm battery drops by `1%` and `· zap!` appears until the next passage or reply consumes it in standalone mode.
- [x] Confirm `Tease Cut` is visibly dimmed and disabled at `0%` intensity and drops a running toy to `0%` when tapped. Confirm the slider, preset buttons, and pattern buttons all dim and disable together when a toy is `Out of range` or at `0%` battery.
- [x] Toggle `Edge Cap: Off` / `Edge Cap: On` and confirm `· edge cap` appears in the device summary and context line.
- [x] Hand remote control to a contact and confirm per-device `Disconnect` revokes control and stops that toy, while global `STOP ALL` stops every device and revokes all non-player remote controllers.

## 5. Messenger, Roleplay, and Story Context Injection (API 1.13)

- [x] With no equipped toy, confirm **Settings › Preview context** shows `(silent — no equipped eligible devices)` and Context Preview shows zero Vibes blocks.
- [x] Equip and run a toy on an adult contact in standalone mode, open **Context Preview** in that 1-on-1 chat, and confirm `[ Vibes ]` appears at the tail of the prompt (`chatPlacement: "reply_note"`).
- [x] Open a second unrelated adult chat with no equipped toy and confirm zero Vibes blocks leak from the first chat (`threadSections` scoping).
- [x] Add a hard limit on the contact in **Profiles** and confirm `Limits:` appears in the `[ Vibes ]` block.
- [x] Trigger `Zap` before sending a message in standalone mode and confirm `Event: just hit with a sudden sharp zap.` appears in Context Preview, then clears on the reply after that one.
- [x] Lower a toy battery to `15%` or below and confirm `(battery blinking low)` appears in the context block and a low-battery banner shows in the UI.
- [x] Confirm that when a contact holds the remote for the player toy in an apart chat, Vibes emits the remote control context without false in-person audible buzz cues.

## 6. Messenger Status Bar Button and Quick Remote Modal

- [x] In **Vibes › Settings**, set **Messenger status bar button** to `Quick modal`, return to an adult chat, and confirm the `📳` button sits beside Director and CoT.
- [x] Tap `📳` in a chat with no equipped toy and confirm the empty state shows `No equipped toy in this chat yet.` and `+ Equip / Pair toy for <Name>`.
- [ ] Tap `📳` in a chat with an equipped toy and confirm the Quick Remote Modal shows intensity and pattern controls, `Zap`, `Tease Cut`, `Edge Cap: Off`/`On`, `Stealth: Off`/`On`, `Disconnect` (when contact-controlled), `STOP ALL`, `Mute chat`, and `Open full Vibes app ›`. Confirm the modal uses a dark theme-safe background and wraps footer buttons cleanly on light and dark NovelAI themes.
  - **Failed.** The controls work. On a light theme, the number above the slider is dark on dark (fault 2).
- [x] Tap `Mute chat` and confirm `[ Vibes ]` disappears from Context Preview for that thread. Tap `Unmute chat` and confirm it returns.
- [x] Switch **Messenger status bar button** to `Open Vibes` and confirm tapping `📳` opens the full Vibes app directly (`deep_link`).
- [x] Open a chat with an underage or unknown-age contact and confirm the `📳` button does not render.

## 7. Multi-Partner Group Chat, Location Chat, and Main Story

- [ ] Equip toys on two adult contacts in an all-adult group chat, open the `📳` Quick Modal, and confirm multi-wearer tabs switch between wearers and `[ Vibes ]` reflects equipped members in that thread.
  - **Failed.** It works, but a new group gets no Vibes text until you open Vibes (fault 3).
- [x] Add an underage or unknown-age member to a group chat and confirm Vibes suppresses all context and hides the `📳` button.
- [x] Test inside **Location Chat** (when Mapr is active) and confirm Vibes uses in-person audible cues and shows room wearers in the Quick Modal.
- [x] Generate a main-story passage with an active toy and confirm Vibes injects `[ Vibes ]` inside `📱 Phone History (Omniscient)` when **Story context output** is enabled.

## 8. Passage Cues and Branch-Safe Undo (Story and Chat)

- [x] Set a toy to `escalate`, generate a passage or reply, and confirm intensity steps up by `+5` (clamped to `Max Power` and Public Stealth).
- [ ] Write player-line remote cues such as `"I turn it up"`, `"switch to pulse"`, `"I hit max"`, and `"I turn it off"` and confirm the controlled toy updates accordingly.
  - **Partly.** The first three cues work. `"I turn it off"` was tested only in 1.0.1.
- [ ] Test a wearer self-removal line (`"Mira pulls it out"`) on an unlocked toy and confirm it unequips. Repeat on a locked toy (`keyholderId` set to another character) and confirm Vibes ignores the removal.
  - **Failed.** The player's own line works, locked and unlocked. Story text about a contact removes the toy of the player (fault 4).
- [x] Generate a main-story passage that changes intensity, press NovelAI **Undo**, and confirm Vibes rolls back the intensity change.
- [x] Test Messenger **Delete**, **Redo**, **Swipe**, **Rewind**, and **Wipe Conversation** and confirm chat deltas roll back cleanly without corrupting story undo history.
- [x] Press `STOP ALL` (or `Tease Cut`, `Off`, or `Disconnect`), then trigger **Undo** or Messenger **Delete** / **Rewind**, and confirm rollback never raises intensity after a manual stop.

## 9. Hook B Clock, Battery, Persona Switching, and Reload Persistence

- [x] Advance the phone clock by 30 minutes with a running toy and confirm battery drains (faster on `burst`, `random`, or `escalate`) and `escalate` advances `+5` per 5 clock minutes.
- [x] Leave an equipped toy at `0%` intensity and an unequipped toy below `100%`, advance the phone clock by 1 hour, and confirm the equipped idle toy drains slightly (`1.5%/h`) while the unequipped toy recharges (`+50%/h`).
- [x] Drain a running toy to `<= 15%` to confirm the low-battery warning, then down to `0%` to confirm dead-battery shutoff (`intensity` set to `0`, `Zap` disabled).
- [x] Turn **Battery simulation** off in **Settings** and confirm the readout switches to `🔋 ∞` and battery does not drain.
- [x] Advance the phone clock by 2 hours (`>= 120` minutes) and confirm running toys auto-stop.
- [x] Step the phone clock backward and confirm battery never gains negative drain.
- [x] Switch to a second adult persona and confirm running motors on the first persona stop while keeping `equipped` and `paired` state intact.
- [x] Reload the browser tab and confirm devices, profiles, settings, and mute flags persist.

## 10. Pulse 1.1.0+ Bus, Overstim Guard, Programs, and Auto-Edge

- [x] With Pulse `1.1.0+` loaded, open **Vibes › Settings** and confirm the header reports `Pulse: connected`.
- [x] Run a toy and confirm Pulse displays the incoming Vibes stimulus without Vibes emitting a competing standalone wearer block in Context Preview.
  - **Pass.** But without a scene in Pulse, no app describes the toy in a chat (fault 5).
- [ ] Mute the chat in Pulse only (not Vibes) and confirm Vibes falls back to emitting standalone context for that thread.
  - **Failed.** Vibes sees the mute only after you open Vibes (fault 6).
- [ ] Tap `Zap` and confirm Pulse arousal rises, then undo the matching passage and confirm Pulse reverts the delta.
  - **Failed.** The arousal rises, but the undo does not lower it (fault 7).
- [x] Enable **Auto-Edge** in the **Modes** tab (`Programs & Auto-Modes`), adjust `Edges -/+`, `Pause -/+`, `Resume -5/+5`, and resume pattern (`wave`, `escalate`, `pulse`), let Pulse hit `edge_reached`, and confirm Vibes cuts to `0`, waits the configured pause, and resumes automatically.
  - **Pass.** Only chat or story text sends `edge_reached`. A zap or the phone clock does not (fault 8, in Pulse).
- [x] Set **On climax: Gentle (10)**, verify climax drops intensity to `10`, then trigger `overstimulated` and confirm Vibes always stops to `0`. Uncheck **Overstim Guard** in **Settings** and confirm both `On climax` buttons dim and disable.
- [x] Start **Slow Warmup** in **Modes**, advance the phone clock across steps, and confirm the step intensity and pattern advance. Move the manual slider and confirm the program cancels.
- [ ] Create a custom program in **Modes**, test 2-step deletion (`Delete` then `Confirm delete?` or `Cancel`), and open **Edit goal burst** to verify intensity, duration, and pattern save cleanly.
  - **Failed.** The program works. In the goal burst editor, a tap on a pattern resets the typed numbers (fault 9).
- [x] Toggle `Stealth: On` on a device card and confirm intensity stays below `audible` for the current place and outfit coverage.

## 11. Synced Twin Toys and Two-Way AI Control

- [x] Open **Advanced & Integrations** on the Device Form, pair two adult devices on different wearers in `mirror` mode, change intensity on one, and confirm the partner device clamps independently to its own `Max Power`. Confirm `STOP ALL` keeps the sync link intact.
- [x] Switch the pair to `haptic_link` while Pulse is connected, adjust link strength, scope, anatomy map, and climax mode inside **Advanced & Integrations**, and confirm Pulse registers the two-way link without duplicate stimulus pushes. Turn Pulse integration off and confirm Vibes falls back to `mirror` with the offline chip.
- [ ] Set **AI contact controller** to `Manual`, tap **Let contact act now** on a contact-controlled card, and confirm `vibes_controller_turn` updates the toy and shows a banner.
  - **Partly.** The contact changes the toy. The banner was not seen.
- [x] Set **AI contact controller** to `Auto`, send a reply, tap `STOP ALL` before the reply finishes, and confirm any late AI response is discarded (`controlEpoch` guard).

## 12. Dressr, Mapr, Streamr, Lore Tags, Save/Load, and Vibes Bus

- [x] Equip a concealed toy (`egg`) and confirm Dressr never adds an item to the outfit layer.
- [ ] Enable Hook A sync inside **Advanced & Integrations** on an exposed or lockable toy (`wand` or `chastity_vibe`), equip and unequip it, and confirm it adds and removes cleanly (including Core's `narrative_sync` fallback).
  - **Partly.** Tested with `chastity_vibe` and Dressr. The `narrative_sync` fallback was not tested.
- [x] Equip a `panty` vibe, remove bottom underwear in Dressr, and confirm Vibes warns (or unequips when **Auto-unequip panty** is on).
- [x] With Mapr active, compare `audibleRisk` in a quiet venue (`library`) versus a loud venue (`nightlife`) and confirm masking drops noise risk in loud places.
- [x] Switch a toy to `bluetooth`, move the controller to another location, and confirm Vibes pauses the toy with `Out of range`. Move them back and confirm the toy does not auto-restart.
- [ ] Assign a toy's remote to `Stream`, start a Streamr stream, send a Superchat tip, verify burst + restore while live, hit the stream goal for `goalBurst`, and end the stream to confirm stop at `0`.
  - **Failed.** The goal burst and the stop at the end work. The card buttons `Small tip` and `Goal burst` work. A real Superchat of 50 did nothing (fault 10). Tested with a copy of Streamr that makes no pictures.
- [x] Add `## vibes:owns=egg,panty vibes:public_play=thrill` and `## pulse:risk_thrill=false` to a contact's lorebook entry, open **Profiles**, and confirm the conflict warning appears.
- [ ] Open **Settings › Integrations** and confirm only `pulse`, `dressr`, `mapr`, and `streamr` appear. Switch NovelAI to a light theme and confirm checkboxes, inputs, and `Preview context` remain readable.
  - **Failed.** The integrations list, the checkboxes, and the text fields are correct. On a light theme, the open sections **Preview context** and **Advanced & Integrations** are not readable (fault 2).
- [ ] Tap **Save `<<<VIBES_DATA>>>`** in **Settings**, confirm the `Vibes Data` lorebook entry is written with a green confirmation banner, then tap **Load `<<<VIBES_DATA>>>`** in a fresh story to verify round-trip import.
  - **Failed.** Save fails until you give the permission by hand (fault 11). Then Save and Load work, but the keyholder is lost (fault 12). Load was tested in the same story, not in a fresh story.
- [ ] (Optional) Test stock NAIPhone `9.1.11` (API `1.12`) fallback banner and `Copy remote note` box, and confirm `dist/NAIPhone-Lite.naiscript` loads without errors.
  - **Not tested.**

## 13. Ambient Background Mischief and Visual Cue Tags (Phase 4)

- [x] Confirm **Settings › Live-scene visual cue tags (API 1.13)** defaults to on and **Background contact mischief** defaults to off.
- [x] Run a toy in standalone mode at high intensity (`70%+`), generate a live Messenger or Camera image, and confirm expression tags (such as `blush` or `biting lip`) apply without drawing hidden hardware over clothes. *(Camera prompt preview checked without full image generation)*
- [x] Stop the toy (or uncheck **Live-scene visual cue tags** or turn `enable_adult_content` off) and confirm Vibes clears its visual tags immediately.
- [x] With Pulse `1.1.0+` connected, run a toy at `65%+` with `Edge Cap: On` and confirm Vibes sends only non-duplicate reaction cues (`biting lip`, `restrained expression`).
- [ ] Enable **Background contact mischief** in **Settings**, equip a toy on your persona with an adult contact holding the remote, allow a background tick to fire, and confirm the contact sends one teasing text and updates the toy (respecting **Public Stealth**, **Overstim Guard**, muted chats, and cooldowns).
- [ ] Confirm tapping `STOP ALL` or `Disconnect` while a background mischief reply is generating aborts both the text and the motor change.

## Results of the live test (2026-12-20)

NAIPhone 9.1.11 (API 1.13), Vibes 1.1.0, Pulse 1.1.1, Dressr 1.15.2, Mapr 1.0.59, Streamr 1.45.0. A ticked box is a pass. An open box has a note.

### Faults

All 12 faults are fixed in Vibes 1.2.2, Pulse 1.1.4, Streamr 1.45.1 and NAIPhone 9.1.12. The second live test is at the end of this file.

1. **Device form:** a tap on a chip closes **Advanced & Integrations**, also when the chip is inside that section.
2. **Light theme:** the sections **Preview context** and **Advanced & Integrations** show pale text on a pale background when they are open. The number above the slider is dark on dark.
3. **New group chat:** Vibes sends no text for it until you open Vibes, because the contact list in Vibes is old.
4. **Self-removal in the story:** "Claire ... She pulls it out" removes the toy of the player. Claire's toy stays equipped.
5. **Pulse without a scene:** Vibes leaves a running toy to Pulse, and Pulse writes nothing without a scene. The AI does not know about the toy.
6. **Mute in Pulse:** Vibes sees a mute or unmute only after you open Vibes. Until then, no app or both apps describe the toy.
7. **Undo of a zap:** the arousal in Pulse stays up.
   - Story: the host sends no character list with story text, so Vibes does not tie the zap of a contact's toy to the passage.
   - Chat: Vibes drops the zap when the reply changes no toy.
8. **Edge in Pulse:** a zap or the phone clock can take a wearer to the edge without an `edge_reached` event, so Auto-Edge does not react.
9. **Goal burst editor:** a tap on a pattern resets the typed numbers.
10. **Superchat:** Streamr writes the tip first and then up to six viewer lines, but it sends only the last six lines. Thus Vibes often does not get the tip.
11. **Save `<<<VIBES_DATA>>>`:** Vibes never asks for the permission **Modify Lorebook Entries**, so Save fails.
12. **Load `<<<VIBES_DATA>>>`:** the data block has no field for the keyholder, so a loaded toy is unlocked.

### Small points

- The badge "Overstimulated — stopped" stays when the toy runs again.
- Pulse cuts the label of the toy in the middle of a word.
- An undo sets the old pattern again, also when the user chose another pattern by hand after the cue.
- The conflict warning also shows for a contact without a `pulse:risk_thrill` tag, because Pulse sends `false` as its default.

## Second live test (2026-12-20)

NAIPhone 9.1.12 in development, Vibes 1.2.2, Pulse 1.1.4, Streamr 1.45.1 (a copy that makes no pictures). Only the 12 faults.

1. **Device form:** pass. **Advanced & Integrations** stays open after a tap on a chip, and the typed name stays.
2. **Light theme:** pass, without a light theme. The color check found one text with a theme color: the number above the slider. It is on gray now, and a dark test color was readable.
3. **New group chat:** pass. The group gets the text of Vibes and Pulse at once.
4. **Self-removal in the story:** pass. Claire's egg came off, the plug of the player stayed, and Undo put the egg back.
5. **Pulse without a scene:** pass in a new group chat.
6. **Mute in Pulse:** pass with the button on the scene card.
7. **Undo of a zap:** pass. Story: 93% to 48%. Chat with Rewind: 63% to 47%.
8. **Edge in Pulse:** pass with zaps (Auto-Edge 1/3). The phone clock was tested only in the local test.
9. **Goal burst editor:** pass.
10. **Superchat:** pass. A tip of 50 ran the small burst, with seven viewer lines after the tip.
11. **Save:** pass. The story had the permission already, so the question for it was tested only in the local test.
12. **Load:** pass. The keyholder came back.

## Third live test (2026-12-20)

NAIPhone 9.1.11 (external app API 1.13, hooks 1.8), Vibes 1.3.0, Pulse 1.2.0, `Larkfield.lorebook`. Fresh Storyteller story, adult content on, protagonist age set to 24.

- **13.1 Settings defaults:** pass. **Live-scene visual cue tags (API 1.13)** defaulted to on and **Background contact mischief** defaulted to off.
- **13.2 Standalone visual cue tags:** pass. With Pulse off and Rose Mini Egg at 85% steady, Vibes injected the active context block (78 tokens) and Camera prompt preview showed reaction cues with no Vibes or Pulse errors. No full image was generated.
- **13.3 Stop All and tag clear:** pass. `STOP ALL` cleared intensity to 0% and removed the remote holder. Toggling **Live-scene visual cue tags** off and back on logged no errors.
- **13.4 Pulse-connected cues:** pass. With Pulse connected, Rose Mini Egg at 70% steady and `Edge Cap: On` injected both Pulse and Vibes blocks with no duplicate cues in **Preview context** or Camera prompt preview.
- **13.5 and 13.6 Background contact mischief:** not triggered. Across two minimal story generations (at 70% and at 0%), the random background tick did not roll.

### Fault found and fixed

- **Let contact act now stayed stuck on `Asking Nora to act on Rose Mini Egg...`:** `drainControllerQueue` never redrew the screen or modal after `budgetGenerate` returned, and it dropped empty answers, `hold`, stale `controlEpoch`, and RPC errors without changing `statusNotice`. Vibes also sent `max_tokens: 120` in `drainControllerQueue`, `requestContactConsent`, and `handleBackgroundTick`, which a thinking model can spend before answering. Fixed by redrawing on every outcome (using `app:update-modal` for the quick modal), setting a clear `statusNotice` on every branch, raising `max_tokens` to 450 and the timeout to 30 seconds, and redrawing after background mischief updates.
