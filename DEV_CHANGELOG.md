# Developer changelog

Newest first. Backend, API, storage, repo and tooling changes that players don't see. Player-facing changes go in [CHANGELOG.md](CHANGELOG.md) and the in-script `updateNote`.

## 9.1.5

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

### Phone day
- `phoneDayKey` turns over at 4 am and follows the phone's clock:
  - when date tracking is on, the tracked date;
  - otherwise, a new midnight counter on the clock (`virtualClock.dayIndex`);
  - real time only when the clock is off.
- A clock that is set rather than advanced counts as passing midnight when it goes from 6 pm or later to before noon, and the tracked date moves with it. Crossing 4 am from before 4 am lands on the new day by itself. Moving the clock backwards is assumed to be rare.
- The day key changed, so existing daily outfits are picked once more.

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
- Custom Gift became Add Clothing. Its action ids keep the old `custom_gift` / `cg_*` names.

### Mapr 1.0.20
- Text mentions of WishBox now say Dressr.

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
