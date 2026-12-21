# Tether Changelog

Newest first. These notes are for players: new features, changes and fixes in the Tether app. The NAIPhone changelog does not list Tether.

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
