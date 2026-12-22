# Tether (`⛓️`)

**Version:** `1.2.0` | **Adult-only external app for NAIPhone**

Tether tracks virtual restraints, sensory deprivation gear, locks, timers, connections, consent, and hard limits for adult characters across chats, calls, and the main story.

- [Changelog](TETHER_CHANGELOG.md)
- [Lorebook Data Format](Tether-Lorebook-Data-Format.md)

## Requirements

Tether unlocks only when all three checks pass:

1. Turn on **Display Adult Content** in NAIPhone script settings.
2. Set your persona age to 18 or more, or tick **Treat as adult** on your persona sheet.
3. Mark the wearer and any contact keyholder as 18 or more, or tick **Treat as adult** on their character sheet.

## Features

### Restraints, zones, and live previews
- Equip 22 restraint and sensory-deprivation types across 18 body zones and 8 materials (`leather`, `steel`, `rope`, `silk`, `silicone`, `tape`, `lace`, and `latex`).
- Set tightness (`light`, `snug`, `tight`, `strict`), subtype styles (for example gag, collar, hood, blindfold, ear plug, belt, or wrist cuff options), and concealment (`exposed`, `under_clothes`, or `auto`).
- Preview movement, speech, vision, hearing, and concealment effects before equipping an item.

### Locks and phone-clock timers
- Choose `none`, `keyholder`, `timed`, `timed_keyholder`, or `remote_smart` (Bluetooth or Wi-Fi) lock modes.
- Track countdown timers on the phone clock.
- Optionally unequip gear automatically when unlocked or when its timer reaches zero.

### Connections, postures, and anchors
- Link two equipped restraints on the same wearer with chains, straps, ropes, bars, or clips.
- Use quick connection presets: **Hogtie**, **Frogtie**, **Yoke**, and **Wrists to waist**.
- Set one of 8 postures (`standing`, `kneeling`, `seated`, `lying_back`, `lying_front`, `all_fours`, `bent_over`, `suspended_partial`).
- Anchor a wearer to furniture (including stocks), a wall, a leash, a self-hogtie, or a partner hold.

### Quick Sets and Saved Inventory
- Start quickly with 7 built-in Quick Sets: **Light Tease**, **Collar & Leash**, **Sensory Focus**, **Timed Self-Bondage**, **Full Immobilize**, **Locked Chastity**, and **Total Sensory Deprivation**.
- Create custom sets and save reusable gear items in your inventory.

### Safety, consent, and comfort
- Turn on optional AI contact consent checks before equipping gear on a contact.
- Enforce hard limits at all times. Tether merges limits from Tether profiles and Pulse profiles.
- Detect typed safewords and safe signals even inside muted chats.
- Receive optional comfort check-in reminders every 30 to 180 minutes.
- Use **Struggle** to queue a story beat (loose unlocked gear can slip free) and **Reassure** to reset comfort reminders and ease Pulse tension.
- Use the always-visible **🛑 Release All** button at any time.

### AI Keyholder and phone cues
- Set the AI Keyholder mode to **Off**, **Manual** (tap a button to act), or **Auto** (1 extra AI call after each exchange).
- Add phone-access cues when hands are bound, prompting voice dictation or typo style in chats.
- Show a voice-call warning when a gagged character cannot speak clearly and has no safe signal set.

### Connected apps
Tether works alone, and connects to these apps when they are in the same story:

- **Dressr:** Shows concealment status and coordinates worn outfits.
- **Pulse:** Applies chastity orgasm lock, optional fantasy traits (`edge_addict` and `mind_fog`), auto-release on overstimulation, and tension relief on **Reassure**.
- **Mapr:** Checks location privacy for public-play cues.
- **Vibes:** Can stop running Vibes toys when you tap **Release All**.

## How to Use

### Setup
1. Add `NAIPhone-ExtApp-Tether.naiscript` to the same NovelAI story as NAIPhone.
2. Open NAIPhone script settings and enable **Display Adult Content**.
3. Open your phone Settings › **You** › character sheet and confirm age `18+` or **Treat as adult**.
4. Open the `⛓️` **Tether** app from the home screen.

### Tabs
- **Active:** See worn gear, posture, anchor, active locks, timers, **Struggle**, **Reassure**, **Check in**, and **🛑 Release All**. On an empty screen, pick a starter Quick Set to begin.
- **Gear & Sets:** Equip individual restraints with live effect previews, manage Saved Inventory, edit connections, and build or apply Quick Sets.
- **Profiles:** Set each adult character's owned gear, role (`dom`, `sub`, `switch`, `neutral`), style, wear attitude, reaction, public-play preference, default material, gag style, safeword, safe signal, and hard limits.
- **Settings:** Configure consent checks, comfort reminders, auto-release rules on overstimulation and time skips, **Stop Vibes devices on Release All**, story/chat context, phone-access cues, opt-in Pulse fantasy traits, AI keyholder mode, muted chats, Messenger `⛓️` button behavior, connected apps, **Save Backup** / **Load Backup**, and a context preview.

### Messenger quick modal
When **Messenger status bar button (⛓️)** is set to **Quick modal** (default), tap `⛓️` in a chat's status bar to:
- Check active physical-limit chips for the wearer.
- Tap **+ Wrist Cuffs**, **Unlock**, or **Release All** without leaving the chat.
- Tap **Let keyholder act now** when AI keyholder is active.
- Mute or unmute Tether cues for that single chat.

### Saving and loading data
Open **Settings** › **Integrations & Portable Data** and tap **Save Backup** to write settings, profiles, restraints, connections, and sets into a disabled `Tether Data` lorebook entry. Tap **Load Backup** and confirm to restore them.

Load merges non-destructively and never deletes existing items or triggers contact consent prompts. You can also write inline `## tether:` tags in a character's lorebook entry. See [Tether-Lorebook-Data-Format.md](Tether-Lorebook-Data-Format.md) for full syntax.

## FAQ

**Why is Tether locked or why is a contact missing?**
Tether requires **Display Adult Content** turned on in NAIPhone, your persona marked `18+` or **Treat as adult**, and every wearer or contact keyholder marked `18+` or **Treat as adult**.

**Why did Tether block a restraint or connection?**
Two rules can block an item: either it violates a character's hard limits (which always apply, including limits from Pulse), or another item already occupies the same body zone (for example, a full hood conflicts with a blindfold, and a spreader bar conflicts with thigh cuffs).

**Do safewords still work if a chat is muted?**
Yes. Muting a chat hides normal Tether cues, but safeword and safe-signal detection stay active in every chat.

**What does `🛑 Release All` do?**
It removes all active restraints and clears locks immediately, even if **Allow commands from other apps** is off. If **Stop Vibes devices on Release All** is enabled, it also stops running Vibes toys.

**What happens to worn gear during a time skip?**
If **Auto-release unlocked scene gear on time skip (≥ 2h)** is on, unlocked scene restraints come off automatically. Keep **Keep long-term wearables on time skip** on if you want collars, harnesses, belts, chastity gear, and unlinked thigh cuffs to stay on.

**What is the difference between AI Keyholder Off, Manual, and Auto?**
**Off** disables AI keyholder actions. **Manual** acts only when you tap the button to let the keyholder act. **Auto** runs 1 extra AI call after each exchange to pick one in-character action that respects hard limits.

**Why does a chat mention voice dictation or typos?**
When hands are bound and **Include phone-access cue** is enabled, Tether tells the AI to reflect the restraint by using voice dictation or brief typos in chat messages.

**When can a character slip free using Struggle?**
**Struggle** always queues a story beat. If a restraint is loose and unlocked, the wearer can slip free from it. Tight or locked gear stays on until unlocked or released.

**Do I need Dressr, Pulse, Mapr, or Vibes to use Tether?**
No. Tether works standalone. Connected apps only add extra features when they are in the same story and switched on in **Settings**.

**How do I move my Tether sets and profiles to a new story?**
Tap **Save Backup** in **Settings**, copy the disabled `Tether Data` lorebook entry into the new story, open **Settings** in Tether, tap **Load Backup**, and tap **Confirm Load**.
