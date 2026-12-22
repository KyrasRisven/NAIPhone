# Pulse (`💓`)

**Version:** `1.4.3` | **Adult-only external app for NAIPhone**

Pulse tracks arousal, composure, sensitivity, stamina, and chemistry for adult characters during chats, voice calls, and main story scenes. It keeps the pace of intimate scenes consistent across your story.

- [Changelog](PULSE_CHANGELOG.md)
- [Lorebook Data Format](Pulse-Lorebook-Data-Format.md)

## Requirements

Pulse unlocks only when all three checks pass:

1. Turn on **Display Adult Content** in NAIPhone script settings.
2. Set your persona age to 18 or more, or tick **Treat as adult** on your persona sheet.
3. Mark each contact in a scene or chat as 18 or more, or tick **Treat as adult** on that contact sheet.

Chat notes and the `💓` button in Messenger require a NAIPhone version newer than `9.1.11`.

## Features

### Dual-control meters and stimulation ceilings
- Track **Arousal**, **Composure**, **Sensitivity**, **Stamina**, **Drive**, and two brakes: **Distraction** and **Risk**.
- Keep arousal believable with stimulation ceilings:
  - Flirting, teasing, and visual reveals stop at **65%**.
  - Kissing, foreplay, and explicit texting without physical touch stop at **84%**.
  - Arousal from **85% to 100%** and automatic climaxes require active physical stimulation, a running toy, or specific fantasy traits (`hypersensitive`, `remote_sensitive`, or `voice_trigger`).

### Mode-aware scenes
- Run Pulse in Messenger chats, apart sexting, voice calls, Location Chat, in-person chats, and the main story.
- Track privacy separately for each person during apart sexting, so one character can be in public while the other is alone.
- Keep your private actions hidden when a character is texting from another place.

### Climaxes and natural reactions
- Send a clear one-turn `Just happened:` cue to the AI when a climax occurs.
- Post an automatic in-character chat blurb when a climax happens in an active chat.
- Fall back cleanly if the chat is busy, so no message is lost.

### Profiles, pair history, and fantasy traits
- Customize each character's body, dynamic, pacing, poise, voice, sexting style, refractory time, stamina, drive, brakes, vocabulary tone, toy response, and afterglow.
- Track **familiarity**, **tension**, and **learned notes** for each pair of characters.
- Pick up to 6 of 19 fantasy traits, such as `orgasm_lock`, `hypersensitive`, `pain_to_pleasure`, `edge_addict`, `quick_peak`, or `remote_sensitive`.
- See a warning flag next to any trait that contradicts another selected trait.

### Shared sensation links
- Create one-way or two-way links between two adult characters.
- Choose transfer type (`mirror`, `steal`, or `split`), strength, feel (`vague_arousal` or `phantom_touch`), body scope, climax rule, and delay (`instant`, `next_turn`, or timed minutes).
- Review off-screen link hit notices on the **Links** tab.

### Two levels of scene analysis
- **Tier 1 (AI scene analyzer: Off):** Free and instant rule checks. Reads direct sexting, clear flirting, touch, explicit cues, refusals, and climaxes.
- **Tier 2 (AI scene analyzer: Heated only or Always):** Uses 1 extra AI call per turn. Reads literary in-person prose, slow-burn subtext, and indirect cues. Tracks positions, displaced clothes, and marks automatically.

### Extra tools and cues
- Add heat cues to live photos when you enable that setting.
- Receive optional check-in texts from contacts with unresolved tension.
- Review the **Recent changes** log to see what changed each meter.
- Adjust meters manually with `±15` nudges.
- Use the `💓` button in Messenger chats to open a quick overlay.

### Connected apps
Pulse works alone, and connects to these apps when they are in the same story:

- **Dressr:** Reads clothes that come off during a scene.
- **Mapr:** Checks room privacy from each character's location.
- **Needr:** Counts climaxes toward character needs.
- **Streamr:** Pauses Pulse updates during a livestream.
- **Hex:** Lets spells change desire.
- **Vibes:** Connects remote toy stimulation and overstimulation cues.
- **Tether:** Connects chastity locks, restraints, and tension relief from reassurance.

## How to Use

### Setup
1. Add `NAIPhone-ExtApp-Pulse.naiscript` to the same NovelAI story as NAIPhone.
2. Open NAIPhone script settings and enable **Display Adult Content**.
3. Open your phone Settings › **You** › character sheet and confirm age `18+` or **Treat as adult**.
4. Open the `💓` **Pulse** app from the home screen.

### Tabs
- **Scene:** View active scenes, check meters, start or end a scene, read the **Recent changes** log, send preset nudges, and trigger manual actions or climax logs.
- **Profiles:** View and edit adult contact profiles, pair familiarity, tension, learned notes, turn-ons, turn-offs, limits, erogenous zones, and fantasy traits.
- **Links:** Create, edit, or delete shared sensation links, and check unseen off-screen hits.
- **Body:** Edit your active persona's intimate profile, brakes, stamina, refractory setting, and traits.
- **Settings:** Change vocabulary tone, **AI scene analyzer** mode, simulation speed (`0.5x–2.0x`), profile timing, Messenger `💓` button behavior, story/chat/photo cues, unresolved-tension check-in texts, connected apps, lorebook backup, and live-state reset.

### Messenger quick modal
When **💓 button in Messenger chats** is set to **Quick modal** (default), tap `💓` in a chat's status bar to:
- View current meters for you and the contact.
- Apply `±15` nudges or log a climax without leaving the chat.
- Mute or unmute Pulse for that single chat.

### Saving and loading data
Open **Settings** › **Lorebook Backup & Reset** and tap **Save to Lorebook** to write your settings, profiles, persona data, pair data, and links into a disabled `Pulse Data` lorebook entry. Tap **Load from Lorebook** in the same story or a new story to restore them.

Load only updates named fields and never deletes existing items. You can also write inline `## pulse:` tags directly inside a contact's lorebook entry. See [Pulse-Lorebook-Data-Format.md](Pulse-Lorebook-Data-Format.md) for full syntax.

## FAQ

**Why is Pulse locked or why is a contact missing?**
Pulse requires all three adult checks: **Display Adult Content** enabled in NAIPhone, your persona marked `18+` or **Treat as adult**, and every contact in the scene or chat marked `18+` or **Treat as adult**. Any character without confirmation stays hidden.

**Why did arousal stop at 65% or 84%?**
Pulse caps arousal by stimulation level. Flirting and reveals stop at 65%. Kissing, foreplay, and apart explicit texting without physical touch stop at 84%. Reaching 85% to 100% requires active physical stimulation, a running toy, or a qualifying fantasy trait (`hypersensitive`, `remote_sensitive`, or `voice_trigger`).

**Should I leave AI scene analyzer Off or turn it on?**
Leave it **Off** (Tier 1) for fast, free tracking of direct sexting, flirting, explicit lines, refusals, and climaxes. Switch it to **Heated only** or **Always** (Tier 2) if you write literary in-person prose, slow-burn subtext, or want automatic tracking of positions, displaced clothes, and marks. Tier 2 costs 1 extra AI call per turn.

**Why did arousal drop after a kiss or touch?**
Check the **Recent changes** log on the **Scene** tab. A high **Risk** or **Distraction** brake in a public location, a listed turn-off or limit, or a refusal cue can lower arousal even during a positive action.

**What does the warning icon next to a fantasy trait mean?**
It shows that the trait conflicts with another trait you selected. Pulse warns you instead of blocking the selection. If both stay active, the stronger trait wins in the simulation (for example, `no_pleasure` overrides pleasure-raising traits, and `orgasm_lock` overrides `quick_peak`).

**What happens when I Undo, Redo, or Swipe a message?**
Pulse reverses the meter changes and restores any spent nudge when you undo or delete the message that caused them. On a Swipe, the new reply keeps its slot and re-reads the updated text.

**Can I mute Pulse in one chat without turning it off everywhere?**
Yes. Open the `💓` quick modal inside that chat and tap the mute option. Other chats and the main story keep running normally.

**How does the AI know a climax just happened?**
Pulse injects a prominent one-turn `Just happened:` note into the story and chat context. When a climax occurs inside an active chat, Pulse also posts a short in-character blurb to that chat so the AI responds directly.

**Do I need Dressr, Mapr, Vibes, or Tether to use Pulse?**
No. Pulse runs standalone. Each connected app only adds extra details when that app is present in the same story and switched on in **Settings**.

**How do I carry my Pulse profiles into a new story?**
Tap **Save to Lorebook** in **Settings**, copy the disabled `Pulse Data` lorebook entry into the new story, and tap **Load from Lorebook**.
