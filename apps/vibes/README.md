# Vibes (`📳`)

**Version:** `1.8.1` | **Adult-only external app for NAIPhone**

Vibes controls virtual remote toys for adult characters. Pair toys, ask for consent, adjust intensity and patterns, run timed programs, and sync twin toys across chats, calls, and the main story.

- [Changelog](VIBES_CHANGELOG.md)
- [Lorebook Data Format](Vibes-Lorebook-Data-Format.md)

## Requirements

Vibes unlocks only when all three checks pass:

1. Turn on **Display Adult Content** in NAIPhone script settings.
2. Set your persona age to 18 or more, or tick **Treat as adult** on your persona sheet.
3. Mark each wearer, owner, and remote holder as 18 or more, or tick **Treat as adult** on their character sheet.

## Features

### Toys, zones, battery, and range
- Create and pair 9 toy types: `egg`, `panty`, `wearable_dual`, `plug`, `ring`, `nipple`, `chastity_vibe`, `wand`, and `twin_sync`.
- Equip up to 3 toys per character, with at most 1 toy per body zone.
- Track noise levels (`whisper`, `standard`, and `loud`), battery drain, and charging.
- Switch between **Wi-Fi** (remote from anywhere) and **Bluetooth** (requires staying in range, checked with Mapr when installed).

### Live remote controls
- Set intensity from **0% to 100%** with 6 patterns: `steady`, `pulse`, `wave`, `random`, `escalate`, and `burst`.
- Use quick buttons:
  - **Zap:** Send a short, sharp spike of intensity.
  - **Tease Cut:** Drop power right away and stop active programs or Auto-Edge.
  - **Edge Cap:** Hold arousal below climax.
  - **Public Stealth:** Cap noise and power for public settings.
  - **Take remote:** Take control back from a contact.
  - **Stop All:** Shut down every running toy immediately.

### Programs, Auto-Edge, and synced twin toys
- Build multi-step timed **Programs** on the phone clock with per-step intensity, pattern, duration (`1m–120m`), optional Edge Cap, optional Stealth Cap, and repeat.
- Run **Auto-Edge** to pulse and pause near climax automatically (requires Edge Cap).
- Link two toys on two different adults using **mirror** or **haptic_link** sync modes.

### Consent, AI control, and background mischief
- Ask a contact for consent before equipping a toy. The AI uses Pulse, Mapr, and Dressr context and posts the answer to Location Chat or Messenger.
- Choose how the AI acts when a contact holds a remote: **Never**, **When I ask** (adds a **Let contact act now** button), or **Each reply** (1 extra AI call per exchange).
- Enable optional background mischief so a contact with a remote can text you and adjust the toy on their own at random times.

### Context, pictures, calls, and Overstim Guard
- Add worn-toy cues to the main story, chat replies, and live scene pictures (such as a flushed face or bitten lip).
- Warn or reflect audibility on voice calls when a loud toy is running.
- Enable **Overstim Guard** (with Pulse) to **Stop (0)** or drop to **Gentle (10)** after a climax. You can override this per toy to keep going after a climax.

### Connected apps
Vibes works alone, and connects to these apps when they are in the same story:

- **Pulse:** Drives arousal, climax reactions, Overstim Guard, and chastity lock modifiers.
- **Dressr:** Optionally removes a panty vibe when underwear comes off.
- **Mapr:** Checks Bluetooth range and public-place noise risk.
- **Streamr:** Triggers toy bursts from tip tiers and goal bursts.
- **Tether:** Stops running Vibes toys when Tether runs **Release All** (when enabled in Tether).

## How to Use

### Setup
1. Add `NAIPhone-ExtApp-Vibes.naiscript` to the same NovelAI story as NAIPhone.
2. Open NAIPhone script settings and enable **Display Adult Content**.
3. Open your phone Settings › **You** › character sheet and confirm age `18+` or **Treat as adult**.
4. Open the `📳` **Vibes** app from the home screen. Tap **? Help** inside the app for a quick reference.

### Tabs
- **Remote:** Control worn toys in real time with intensity sliders, patterns, **Zap**, **Tease Cut**, **Edge Cap**, **Public Stealth**, **Take remote**, **Let contact act now**, and **Stop All**.
- **Toys:** Add, edit, pair, equip, unequip, charge, and configure sync links or per-toy AI and Overstim Guard overrides.
- **Modes:** Create and run multi-step timed **Programs**, toggle **Auto-Edge**, and edit Streamr **Tip Tiers** and **Goal Burst** settings.
- **Profiles:** Set each adult character's owned toys, style, wear attitude, public-play preference, reaction, hard limits, and notes.
- **Settings:** Configure consent checks, battery drain, Overstim Guard (`Stop (0)` or `Gentle (10)`), Dressr panty auto-unequip, AI remote control mode, background mischief, Messenger `📳` button behavior, Quick Remote auto-send, story/chat/picture cues, connected apps, **Save to Lorebook** / **Load from Lorebook**, and a context preview.

### Messenger quick remote
When **The 📳 button in a Messenger chat opens** is set to **Quick Remote** (default), tap `📳` in a chat's status bar to:
- Change intensity, pattern, Edge Cap, Public Stealth, Zap, Tease Cut, or Stop All without leaving the chat.
- With **Send each Quick Remote change to the chat at once** off, Vibes combines changes into one clean message per chat and keeps unsent drafts if you switch chats.
- With that setting on, each tap sends right away and closes Quick Remote so the contact replies immediately.

### Saving and loading data
Open **Settings** › **Data & Diagnostics** and tap **Save to Lorebook** to write settings, profiles, toys, programs, tip tiers, and goal burst into a disabled `Vibes Data` lorebook entry. Tap **Load from Lorebook** and confirm to restore them.

Load overwrites matching settings, toys, and profiles while leaving your other toys alone. You can also write inline `## vibes:` tags in a contact's lorebook entry. See [Vibes-Lorebook-Data-Format.md](Vibes-Lorebook-Data-Format.md) for full syntax.

## FAQ

**Why is Vibes locked or why is a contact missing?**
Vibes requires **Display Adult Content** enabled in NAIPhone, your persona marked `18+` or **Treat as adult**, and every wearer, owner, or remote holder marked `18+` or **Treat as adult**.

**Why did a contact refuse to wear a toy?**
When **Ask a contact before a toy goes on them** is on, the AI decides using that contact's profile, hard limits, and current Pulse, Mapr, and Dressr context. They can say no if it breaks a limit or feels wrong for the moment.

**What is the difference between Wi-Fi and Bluetooth mode?**
**Wi-Fi** toys work from anywhere. **Bluetooth** toys require the controller and wearer to stay in range (checked using Mapr when installed).

**What do Zap, Tease Cut, Edge Cap, and Public Stealth do?**
**Zap** sends a brief spike of power. **Tease Cut** drops power to zero and stops active programs or Auto-Edge. **Edge Cap** stops arousal from passing into climax. **Public Stealth** limits power and noise for public places.

**What does Overstim Guard do after a climax?**
With Pulse connected, Overstim Guard either stops the toy (**Stop (0)**) or drops it to a soft setting (**Gentle (10)**) after a climax. To ignore this on one specific toy, open **Toys** › edit that toy › tick **Keep going after a climax**.

**How does AI remote control work?**
Set it to **Never** to stay in full control, **When I ask** to trigger moves with **Let contact act now**, or **Each reply** to let the contact adjust the toy automatically after each exchange.

**Why did Quick Remote hold my message instead of sending it?**
By default, Quick Remote collects multiple taps into one short message for that chat and keeps your draft if you switch chats. Turn on **Send each Quick Remote change to the chat at once** in **Settings** if you want instant sending after every tap.

**Do public places and voice calls react to loud toys?**
Yes. Toys with `standard` or `loud` noise profiles raise notice risk in public (checked with Mapr) and can be heard during voice calls unless **Public Stealth** keeps power down.

**How do Streamr tip tiers and goal bursts work?**
When Streamr is in the same story and turned on in **Settings**, matching tips trigger the intensity, pattern, and duration you set in **Modes**. Goal bursts fire when a stream hits its goal.

**How do I carry my Vibes toys and programs to a new story?**
Tap **Save to Lorebook** in **Settings**, copy the disabled `Vibes Data` lorebook entry into the new story, open **Settings** in Vibes, tap **Load from Lorebook**, and tap **Load now**.
