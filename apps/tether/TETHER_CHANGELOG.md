# Tether Changelog

Newest first. These notes are for players: new features, changes and fixes in the Tether app. The NAIPhone changelog does not list Tether.

## 1.2.0 (Usefulness & Clarity — Tiers 4–5)

### New & Improved
- **Quick-start empty Active tab:** When nobody wears gear, **Active** shows wearer choices and starter Quick Sets, and keeps **Release All** compact.
- **Posture and Clear Anchor on Active:** Each wearer card now includes a collapsible **Posture** row and a **Clear Anchor** button when anchored. Actions apply only to that card's wearer.
- **Queued story cues & concealment badges:** Wearer cards show any queued one-turn story cue with a **Clear** button (including after a release). Restraint cards show **Hidden under clothes** or **Visible**.
- **Struggle & Reassure clarity:** Wearer cards include a one-line helper describing **Struggle** and **Reassure**. **Struggle** dims when slipping free is not possible.
- **Quick Modal upgrades:** Shows active physical-limit chips, adds a **+ Wrist Cuffs** / **Remove Wrist Cuffs** toggle (with two-tap confirm when locked), and offers starter Quick Set shortcuts when empty.
- **Muted chats in the full app:** **Active** lists muted chats with a **Manage** link. **Settings** lets you unmute them.
- **Live effect previews:** The equip form previews derived physical limits and concealment before you equip (without changing saved state). **Connections Editor** previews link effects and adds one-tap presets (**Hogtie**, **Frogtie**, **Yoke**, and **Wrists to waist**).
- **Quick Sets & anchor presets:** **Quick Sets** opens by default when the wearer has no gear, shows piece counts and summaries, and hides **Keyholder role** when no selected item needs a keyholder. Furniture preset buttons use capitals and show slack, and the stocks preset sets posture to **Bent over**.
- **Profiles clarity & reset:** Adds one-line hints under traits, marks local overrides with **(edited)**, hides **Keyholder style** and **Pulse limits** on the player persona, adds a two-tap **Reset overrides to lorebook** button, and syncs Pulse when **Role**, **Wear attitude**, or **Public play** changes.
- **Keyholder AI & Settings wording:** **Active** shows `Default (<mode>)` for Keyholder AI. Both **Active** and **Settings** note that **Auto** runs an extra AI call after each exchange. **Auto-drop gear when timed lock expires** is now **Auto-unequip gear when unlocked** with clear one-line notes under key toggles.

## 1.1.1 (UI/UX Fix Plan — Tiers 0–3)

### Fixes
- **Edit preserves note and image tags:** Opening and closing **More options** before an edit no longer clears the saved note or custom image tags.
- **Safer swaps:** A swap stays on the right wearer after a wearer switch, checks hard limits and consent before it removes old gear, and handles compound items that conflict with multiple worn pieces.
- **Inventory re-equip:** Re-equipping a saved restraint keeps the newly equipped piece instead of deleting it, and shows a swap prompt when a zone is occupied.
- **Quick Modal safety and controls:** Removing a locked blindfold or gag asks for a second tap. The modal uses a medium size, shows plain status labels and the total **Release All (N)** count, adds **Unlock** (with two-tap confirm when needed) and **Let keyholder act now**, clears stale notices on open, and opens **Active** when the wearer has gear.
- **Cleared inputs and kept form choices:** Saved or cancelled inputs reset cleanly. Switching gear types keeps shared options (tightness, lock, keyholder, timer, and note) and resets type-specific options. Changing material or type clears only automatic names, not custom names.
- **Unlocked key location:** Unlocked restraints no longer show an old `Key kept:` location.
- **Dressr sync:** Editing a restraint name, type, image tags, slot, or lock actor updates Dressr correctly. Unlocking with **autoDropOnUnlock** removes the dropped piece from Dressr instead of only unlocking it.
- **Edit card placement:** Opening **Edit** places the **Edit Restraint** card at the top of **Gear & Sets** and resets scroll for each piece.
- **Keyboard submit and copy:** Pressing Enter submits utility text fields (**Add time**, custom set name, connection note, anchor label, and profile fields). Backup notices, **Saved Inventory** rows, and **Preview context** show plain names instead of raw IDs or markers. The **Gear & Sets** tab gets extra width on narrow screens.
