# Tether Lorebook Data Format (`<<<TETHER_DATA>>>`)

Tether can read character profiles and store portable restraint data as plain text in the lorebook, with no AI calls. It follows the same `## APP IGNORE` INI-style convention as NAIPhone (`docs/naiphone-lorebook-data.md`), Vibes (`<<<VIBES_DATA>>>`), and Pulse (`<<<PULSE_DATA>>>`).

There are two lorebook forms:

| Form | What it holds | Read by |
| --- | --- | --- |
| **Inline character tags** (`## tether:` / `## pulse:`) | One character's profile defaults, limits, and safeword on their own lorebook entry. | Tether `1.0.0` and newer |
| **Data block** (`<<<TETHER_DATA>>>`) | Settings, profiles, restraints, connections, and custom Quick Sets in one or more dedicated entries. | Tether `1.1.0` and newer (Phase 3) |

> **Current status:** Tether `1.0.x` reads inline `## tether:` and `## pulse:` tags only. Manual **Save** / **Load** for `<<<TETHER_DATA>>>` arrives in Tether `1.1.0` (Phase 3). The format follows draft 11 of `docs/tether-spec.md` and may still be refined before `1.1.0`.

Tether enforces the 3-check adult gate on every wearer, keyholder, and active persona (adult content enabled, wearer/contact keyholder `isAdult === true`, and active persona `isAdult === true`). Tags and data blocks never bypass this check.

## 1. Entry framing, LLM stripping, and Save vs. Load

### Setup (keeping the entry away from the story AI)

1. Create a lorebook entry, such as `Tether Data`.
2. Turn the entry off (`Enabled: Off`).
3. Leave its keys empty.
4. Keep **Force Activation** off.
5. Start the text with `## APP IGNORE` so NAIPhone and other apps skip the entry as a character.
6. Wrap each data block between `<<<TETHER_DATA>>>` and `<<<END_TETHER_DATA>>>`. One entry may hold more than one block.

**LLM stripping:** Every `<<<TETHER_DATA>>>` ... `<<<END_TETHER_DATA>>>` block is stripped before lorebook text is sent to any LLM. Tether's own inline `## tether:` / `## pulse:` tag parser also skips `## APP IGNORE` entries and any lines inside `<<<...>>>` ... `<<<END_...>>>` blocks so exported data never double-parses as character tags.

### Save vs. Load behavior (Tether `1.1.0`)

Lorebook Save/Load lives in Tether **Settings** and stays manual (no automatic background save):

| Action | Behavior |
| --- | --- |
| **Save** | Exports settings, profiles, restraints, connections, and Quick Sets using portable `lorebook_id` / `wearer_lorebook_id` / `__PROTAGONIST__` identifiers and sets `## APP IGNORE` (entry disabled, no keys, Force Activation off). Writes `equipped: true|false` explicitly on every `[RESTRAINT]` and writes **remaining minutes** as `timer_minutes` on timed locks. |
| **Load** | Scans all lorebook entries ordered by entry ID (a later block wins for the same record) and merges every `<<<TETHER_DATA>>>` block into Tether in deterministic section order (section 3). Never deletes omitted records, never prompts for contact consent, and validates worn gear, locks, timers, and connections (section 6). |

## 2. Syntax, normalization, and value types

### Comments and key/value syntax

- Lines starting with `#` or `//` (after trimming leading whitespace) are comments and are ignored.
- Blank lines are ignored.
- A section header sits alone on its line in square brackets: `[SETTINGS]`, `[PROFILE: <Name>]`, `[RESTRAINT: <Name>]`, `[CONNECTION: <Name>]`, or `[SET: <Name>]`.
- Field lines use `key: value`.
- **Key normalization:** keys are normalized by lowercasing and replacing spaces and `-` with `_`. For example, `Lock Mode`, `lock-mode`, and `lock_mode` all map to `lock_mode`.
- Unknown keys are ignored silently.

### Value types

| Type | Accepted form and rules |
| --- | --- |
| **Boolean** | Truthy: `true`, `yes`, `y`, `on`, `1`. Falsy: `false`, `no`, `n`, `off`, `0` (case-insensitive). |
| **Comma list** | Items separated by `,`, with whitespace trimmed around each item. Empty items are ignored. On `limits`, `none`, `n/a`, and `-` are also ignored, duplicates are removed case-insensitively, and the list is capped at **6** terms. |
| **`owns` grammar** | Comma-separated `archetype[:subtype][@material]` tokens (optional whitespace is allowed after commas in data blocks). Strictly parsed with `/^([a-z_]+)(?::([a-z_]+))?(?:@([a-z_]+))?$/` after trimming and lowercasing, keeping `:subtype` distinct from `@material` (so `gag:tape` never collides with `@tape`). Unknown `archetype` drops that item; invalid `:subtype` (or a subtype on an archetype that takes none) drops only `:subtype`; invalid `@material` drops only `@material`. Precedence: `:subtype` > `gag_style` > archetype default, and `@material` > `material` > archetype default. Deduplicated by `archetype|subtype|material` and capped at **24** items per character. |
| **Number** | Plain digits (for example, `60`, `120`, `1440`). `comfort_interval_minutes` accepts `30` to `180`. `timer_minutes` (and `[SET]` `timer=<minutes>`) accepts any positive number of minutes with **no hard upper cap** (hours, days, or longer are allowed). |
| **Text / string** | Plain text on the line after `:`. Normal spaces are kept in data blocks (unlike inline `## tether:` tags, where `_` represents spaces). Field length caps apply: `safeword` ≤ 24 chars, `safe_signal` ≤ 40 chars, `accessory_slot` ≤ 24 chars, `key_location` ≤ 80 chars, `note` ≤ 120 chars. |
| **Enum** | Lowercase allow-list token (section 5). Invalid enum values are ignored. |

## 3. Character & persona matching, load order, and merge rules

### Character and persona matching

- **Match priority:** Tether matches characters by `lorebook_id` (on `[PROFILE]`) or `wearer_lorebook_id` (on `[RESTRAINT]` and `[CONNECTION]`) first. If no contact matches by ID, it falls back to a **case-insensitive name match** (for `[PROFILE]`, the `<Name>` in the header).
- **`keyholder` resolution:** On `[RESTRAINT]` and `[CONNECTION]`, `keyholder` accepts a contact `lorebook_id`, `__PROTAGONIST__`, or a contact name (case-insensitive). On `[SET]` items, `keyholder=` instead uses a role token (`player`, `wearer`, or `contact`).
- **`__PROTAGONIST__`:** Always resolves to the currently active persona ID, keeping exported entries portable across stories.
- **Default `persona:`:** On `[RESTRAINT]`, `[SET]`, and `[CONNECTION]`, omitting `persona:` defaults it to `__PROTAGONIST__`.

### Deterministic load order

1. Entries are scanned in ascending **entry ID** order; when multiple blocks define the same record, the **later block wins**.
2. Across all scanned blocks, sections load in this fixed order:

```
[SETTINGS] → [PROFILE] → [RESTRAINT] → [CONNECTION] → [SET]
```

Loading `[PROFILE]` before `[RESTRAINT]` ensures each character's `limits` are in place before worn gear is validated. Loading `[RESTRAINT]` before `[CONNECTION]` ensures both endpoints exist and have been validated as worn before links are created.

### Non-destructive merge rules

- **Omitted fields keep their existing values** in Tether.
- **Load never deletes** records that are absent from the block.
- On `[PROFILE]`, loaded values act as Tether profile overrides (they win over inline `## tether:` tags; an explicit empty `owns:` or `limits:` overrides the inline tag to empty).
- On `[RESTRAINT]`, if `equipped:` is omitted, a **new** restraint loads with `equipped: false`, while an **existing** restraint keeps its current equipped state.
- Any `[CONNECTION]` whose `from` or `to` does not match a restraint on that wearer — or whose endpoints are not both worn after load — is skipped with a notice.

## 4. Sections

### 4.1 `[SETTINGS]`

Global settings stored in `tether_state_v1.settings`.

| Field | Type / values | Default | Purpose |
| --- | --- | --- | --- |
| `consent_check` | boolean | `true` | Ask adult contacts to accept/refuse restriction changes. Hard limits stay on even when `false`. |
| `enforce_phone_cue` | boolean | `true` | Emit `phoneAccess` cues (`clumsy` / `impossible`) in context. |
| `comfort_reminders` | boolean | `true` | Enable comfort check-in banners for qualifying gear, `immobilized`, or `suspended_partial`. |
| `comfort_interval_minutes` | number (`30`–`180`) | `60` | Minutes between comfort check-in reminders. |
| `auto_release_on_time_skip` | boolean | `true` | Auto-release **unlocked** scene gear on forward phone-clock skips of `>= 120` minutes (never releases locked gear or real-time breaks). |
| `persist_wearables_on_skip` | boolean | `true` | Keep unlocked long-term wearables (`collar`, `harness`, `belt_anchor`, `chastity_belt`, `chastity_cage`, unlinked `thigh_cuffs`) on time skip. |
| `auto_drop_on_unlock` | boolean | `false` | Unequip gear automatically when its `timed` lock expires (when `false`, it unlocks in place). |
| `auto_release_on_overstim` | boolean | `false` | Auto-loosen `tightness` one step or remove `gag` / `blindfold` on Pulse `overstimulated`. |
| `stop_vibes_on_release_all` | boolean | `false` | Stop active Vibes devices on affected wearers when **Release All** runs. |
| `fantasy_traits` | boolean | `false` | Enable opt-in Pulse fantasy traits (`edge_addict`, `mind_fog`). |
| `keyholder_ai_mode` | `off` \| `manual` \| `auto` | `manual` | Controls Tier 2 `tether_keyholder_turn` execution. |
| `allow_external_commands` | boolean | `true` | Allow other apps to send non-release `naiphone:tether:command` requests (`release` is always allowed). |
| `chat_status_bar_button` | `off` \| `modal` \| `app` | `off` | Optional `⛓️` Messenger status bar button behavior. |
| `story_context` | boolean | `true` | Emit `tether_live` context to the main story. |
| `chat_context` | boolean | `true` | Emit `tether_live` context to Messenger, Roleplay, and Location Chat threads. |

> **Note on integration toggles:** `tether_state_v1.settings.integrations` (`pulse`, `dressr`, `mapr`, `vibes`, `teasr`, all default `true`) is configured in the Settings screen. The draft 11 `<<<TETHER_DATA>>>` spec example explicitly lists the first eight keys above and does not define dedicated lorebook keys for `integrations.*`.

### 4.2 `[PROFILE: <Name>]`

One character's Tether profile overrides. Use `lorebook_id: __PROTAGONIST__` for the player persona's profile, or a contact's `lorebook_id` (falling back to case-insensitive `<Name>`).

| Field | Type / values | Default | Purpose |
| --- | --- | --- | --- |
| `lorebook_id` | string or `__PROTAGONIST__` | name fallback | Matches the character's lorebook entry ID first. |
| `owns` | `archetype[:subtype][@material]` comma list (max 24) | empty | Quick-add chips shown in **Gear & Sets** (never auto-equipped). |
| `role` | `dom` \| `sub` \| `switch` \| `neutral` | `neutral` | Hints default keyholder vs. wearer role in UI and contributes to `isReceptive`. |
| `style` | `strict` \| `tease` \| `gentle` \| `playful` \| `cruel` | `tease` | Passed to `tether_keyholder_turn` when acting as keyholder. |
| `wear_attitude` | `enjoys` \| `neutral` \| `shy` \| `reluctant` | `neutral` | Drives offline consent rules, `isReceptive` / Pulse tighten reactions, and standalone context. |
| `reaction` | `quiet` \| `flustered` \| `composed` \| `vocal` \| `bratty` | `flustered` | Shown in standalone context, consent prompt, and `tether_keyholder_turn`. `bratty` does not trigger `reluctant` brakes. |
| `public_play` | `thrill` \| `cautious` \| `avoids` | `cautious` | `avoids` refuses exposed gear in `semi_private` / `public` Hook D venues; flags a warning if opposite Pulse's `riskThrill`. |
| `material` | material enum (section 5.3) | empty | Default material when `owns` omits `@material` (empty uses archetype default). |
| `gag_style` | `ball` \| `ring` \| `bit` \| `dildo` \| `cloth` \| `tape` | `ball` | Default `gagStyle` when `owns` omits `:subtype`. |
| `safeword` | text (up to 24 chars) | empty | Emitted in context and watched by Tier 1 safeword banner only when set. Ignores `none`, `n/a`, `-`. |
| `safe_signal` | text (up to 40 chars) | `three short hums` (when `safeword` is set) | Non-verbal signal checked while `speechState !== "clear"`. Explicit `none`, `n/a`, or `-` disables it (`""`). |
| `limits` | comma list (max 6) | empty | Hard limits checked before every restriction-adding change (with alias rules, section 6). Ignores `none`, `n/a`, `-`. |
| `note` | text (up to 120 chars) | empty | Flavor note included in standalone context and `tether_keyholder_turn`. Ignores `none`, `n/a`, `-`. |

### 4.3 `[RESTRAINT: <Name>]`

One restraint definition under `personas[personaId].restraints`. The player-facing restraint name is `<Name>` from the header.

| Field | Type / values | Default | Purpose |
| --- | --- | --- | --- |
| `persona` | persona ID or `__PROTAGONIST__` | `__PROTAGONIST__` | Persona whose inventory owns this restraint. |
| `archetype` | archetype enum (section 5.1) | required | Determines zone, derived constraints, and default tags. |
| `zone` | zone enum (section 5.1) | archetype's zone | Canonical zone ID used for collision checks. |
| `wearer_lorebook_id` | contact ID, `__PROTAGONIST__`, or name | required | Who wears this restraint. |
| `material` | material enum (section 5.3) | archetype default | Shapes flavor text, `v5Tags`, and comfort checks. |
| `equipped` | boolean | `false` (new) / keep (existing) | Whether the piece should be worn after validation (section 6). Save always writes this field. |
| `tightness` | `light` \| `snug` \| `tight` \| `strict` | `snug` | Affects escape/slip checks, limits, comfort checks, and Pulse modifiers. |
| `hand_position` | `front` \| `behind_back` \| `overhead` \| `spread` | `front` | For `wrist_cuffs`: drives `handsState` and `phoneAccess`. |
| `self_link` | `unlinked` \| `short` \| `long` | `short` (`unlinked` for `thigh_cuffs`) | For paired limb cuffs (`wrist_cuffs`, `ankle_cuffs`, `elbow_cuffs`, `knee_cuffs`, `thigh_cuffs`). Independent of `connections[]`. |
| `vision_level` | `blackout` \| `partial` | `partial` for `lace`, else `blackout` | For `blindfold` / `hood`: drives `sightState`. |
| `hearing_level` | `muffled` \| `blocked` | `muffled` | For `ear_plugs`: drives `hearingState`. |
| `gag_style` | `ball` \| `ring` \| `bit` \| `dildo` \| `cloth` \| `tape` | `ball` | For `gag`: drives `speechState` (`ring`/`bit` → `slurred`; others → `muffled`) and default `v5Tags`. |
| `collar_style` | `standard` \| `posture` | `standard` | For `collar`: `posture` forces chin up and adds `mobility: "stiff"`. |
| `belt_style` | `belt` \| `corset` | `belt` | For `belt_anchor`: `corset` restricts bending/breathing depth and adds `mobility: "stiff"`. |
| `hood_style` | `full_hood` \| `open_harness` | `full_hood` | For `hood`: `open_harness` stacks cleanly with `blindfold`, `gag`, and `ear_plugs`. |
| `hood_covers_mouth` | boolean | `false` | For `hood` (`full_hood`): covers `mouth` and conflicts with `gag`. |
| `hood_covers_ears` | boolean | `false` | For `hood` (`full_hood`): muffles `ears` and conflicts with `ear_plugs`. |
| `leash_attached` | boolean | `false` | For `collar`: enables **Tug Leash** and `leash` anchor. |
| `orgasm_lock_modifier` | boolean | `true` | For `chastity_belt` / `chastity_cage`: adds Pulse `orgasm_lock` while locked. |
| `concealment` | `exposed` \| `under_clothes` \| `auto` | `auto` (concealable) / `exposed` (non-concealable) | Controls Hook A visibility; `under_clothes` blocks Dressr writes. |
| `lock_mode` | `none` \| `keyholder` \| `timed` \| `timed_keyholder` \| `remote_smart` | `none` | Lock rule (ignored unless worn after load; section 6). |
| `keyholder` | contact ID, `__PROTAGONIST__`, or name | none | Who holds the key (no effect while `lock_mode: none`). |
| `knows_keyholder` | boolean | `true` | Whether the wearer knows who holds the key (hides name and `key_location` from wearer context when `false`). |
| `key_location` | text (up to 80 chars) | empty | Optional flavor location for physical keys (for example, `on Alex's keyring`). |
| `timer_minutes` | positive number (no hard cap) | none | Duration in minutes for `timed` / `timed_keyholder` (required; see downgrade rules in section 6). Save writes remaining minutes. |
| `connection_mode` | `wifi` \| `bluetooth` | `wifi` | Used only by `remote_smart` locks (`bluetooth` checks Hook D range). |
| `hook_a_enabled` | boolean | `false` | Sync to Dressr/Hook A while `effectiveConcealed === false`. |
| `accessory_slot` | text (up to 24 chars) | empty | Optional override for Dressr `1.17.0` `item.accessorySlot` (`""` uses canonical mapping; `"none"` wears alongside other accessories). |
| `v5_tags` | text | archetype default | Custom Hook A image tags pushed when `hook_a_enabled: true`. |
| `note` | text (up to 120 chars) | empty | Optional flavor note. |

Runtime/derived fields are **not** stored as portable lorebook fields: `effectiveConcealed`, `lockedSinceTs`, `pausedLockedElapsedMin`, `unlockAtTs`, `timerDurationMin`, `pausedRemainingMin`, `timerReady`, `outOfRange`, `inOutfitApp`, `outfitItemId`, `replacedItems`, `outfitFallback`, `equippedAtTs`, `lastControlledAt`, and `updatedAt`.

### 4.4 `[CONNECTION: <Name>]`

Links two **equipped** restraints worn by the same adult (`personas[personaId].connections[]`). Connections never create extra Hook A accessory entries.

| Field | Type / values | Default | Purpose |
| --- | --- | --- | --- |
| `persona` | persona ID or `__PROTAGONIST__` | `__PROTAGONIST__` | Persona whose scene owns this connection. |
| `wearer_lorebook_id` | contact ID, `__PROTAGONIST__`, or name | required | Wearer of both restraints. |
| `from` | restraint name | required | Name of the first restraint on `wearer_lorebook_id`. |
| `to` | restraint name | required | Name of the second restraint on `wearer_lorebook_id`. |
| `link_type` | `chain` \| `strap` \| `rope` \| `bar` \| `clip` | required | Physical connector type (`bar` creates rigid spacing / yoke). |
| `slack` | `none` \| `short` \| `long` | required | Tightness/freedom of the link. |
| `locked` | boolean | `false` | Whether the connector itself is locked. |
| `keyholder` | contact ID, `__PROTAGONIST__`, or name | none | Who holds the lock on this connection. |
| `note` | text (up to 120 chars) | empty | Optional flavor note. |

### 4.5 `[SET: <Name>]`

Defines a custom Quick Set (`personas[personaId].sets`).

| Field | Type / values | Default | Purpose |
| --- | --- | --- | --- |
| `persona` | persona ID or `__PROTAGONIST__` | `__PROTAGONIST__` | Persona whose Quick Sets include this preset. |
| `items` | comma-separated item specs | required | Each entry starts with an `archetype`, followed by item tokens in any order (see table below). |
| `default_connections` | comma-separated specs | none | Format: `<fromArchetype>-><toArchetype> <linkType> <slack>` (for example, `wrist_cuffs->ankle_cuffs chain short`). |
| `default_posture` | posture enum (section 5.10) | none | Posture applied with the set (for example, `kneeling`). |
| `default_anchor_kind` | `furniture` \| `wall` \| `leash` \| `self_hogtie` \| `partner_hold` | none | Optional anchor type applied with the set. |
| `default_anchor_label` | text | none | Display label for the anchor (for example, `bedpost` or `wooden stocks / pillory`). |
| `default_anchor_slack` | `none` \| `short` \| `long` | none | Slack of the default anchor. |

#### `[SET]` item tokens

Each comma-separated entry in `items:` begins with an **`archetype`**, followed by zero or more space-separated tokens **in any order**:

| Token | Maps to | Notes |
| --- | --- | --- |
| `<archetype>` | `archetype` | **Required first token** (one of the 22 archetypes in section 5.1). |
| `<material>` | `material` | Any of the 8 supported materials (section 5.3). |
| `<tightness>` | `tightness` | `light`, `snug`, `tight`, or `strict`. |
| `<handPosition>` | `handPosition` | `front`, `behind_back`, `overhead`, or `spread` (for `wrist_cuffs`). |
| `<subtype>` | subtype field | Valid subtype for that archetype: `gagStyle`, `collarStyle`, `beltStyle`, `hoodStyle`, `visionLevel`, or `hearingLevel` (section 5.2). |
| `<lockMode>` | `lockMode` | `none`, `keyholder`, `timed`, `timed_keyholder`, or `remote_smart`. |
| `optional` | `optional: true` | Shows an off-by-default toggle on the Quick Set sheet before applying. |
| `or=<archetype>` | `altArchetype` | Alternative archetype choice on the Quick Set sheet (for example, `chastity_cage steel or=chastity_belt`). |
| `keyholder=player\|wearer\|contact` | `keyholder` | Role preset for the Quick Set sheet (`player` = active persona, `wearer` = wearer, `contact` = prompts for an adult contact). Defaults to whoever applies the set. |
| `timer=<minutes>` | `timerMinutes` | Positive countdown duration in minutes (no hard upper cap) for `timed` / `timed_keyholder`. |
| `self_link=<unlinked\|short\|long>` | `selfLink` | Self-link state for paired limb cuffs. |
| `concealment=<exposed\|under_clothes\|auto>` | `concealment` | Concealment override. |
| `leash` | `leashAttached: true` | Attaches a leash to a `collar`. |
| `covers_mouth` | `hoodCoversMouth: true` | On `hood` (`full_hood`), covers `mouth` and conflicts with `gag`. |
| `covers_ears` | `hoodCoversEars: true` | On `hood` (`full_hood`), muffles `ears` and conflicts with `ear_plugs`. |
| `orgasm_lock=<true\|false>` | `orgasmLockModifier` | Controls whether a locked `chastity_belt` / `chastity_cage` adds Pulse `orgasm_lock`. |
| `accessory_slot=<tag>` | `accessorySlot` | Dressr `1.17.0` `accessorySlot` override (use `none` to wear alongside other accessories). |

> **Single `tape` rule on `gag`:** On a `gag` item, a single bare `tape` token sets **both** `material: "tape"` and `gagStyle: "tape"` unless another explicit material or `gagStyle` token is also present (for example, `gag tape snug` → tape material + tape gag; `gag silicone tape snug` → silicone material + tape gag; `gag cloth tape snug` → tape material + cloth gag).

## 5. Reference tables

### 5.1 Archetypes (22) and zones (18)

| Archetype | Zone ID | Default material | Concealable (`auto`) | Dressr `1.17.0` slot / `accessorySlot` | Default Hook A `v5Tags` |
| --- | --- | --- | --- | --- | --- |
| `wrist_cuffs` | `wrists` | `leather` | Gloves/gauntlets (sleeves never cover wrists) | `accessorySlot: "wrist"` | `leather wrist cuffs, bound wrists` |
| `ankle_cuffs` | `ankles` | `leather` | Long pants/boots | `accessorySlot: "ankle"` | `leather ankle cuffs` |
| `collar` | `neck` | `leather` | High collar/scarf | `accessorySlot: "neck"` | `leather collar, O-ring collar` |
| `blindfold` | `eyes` | `silk` | Face/masquerade mask | `accessorySlot: "eyes"` | `silk blindfold, blindfolded` |
| `gag` | `mouth` | `silicone` | Face mask/bandana | `accessorySlot: "mouth"` (custom) | `ball gag, gagged` |
| `harness` | `torso` | `leather` | Under shirt/jacket | `accessorySlot: "torso"` (custom) | `leather body harness` |
| `spreader_bar` | `thighs` | `steel` | No (always exposed) | `accessorySlot: "thigh"` | `spreader bar, restrained legs` |
| `thigh_cuffs` | `thighs` | `leather` | Under skirt/loose pants | `accessorySlot: "thigh"` | `leather thigh cuffs` |
| `mitts` | `hands` | `leather` | Mittens/large gloves | `accessorySlot: "hands"` | `bondage mittens, padded mitts` |
| `hood` | `head` | `leather` | No (always exposed) | `accessorySlot: "head"` | `leather hood, full hood` |
| `belt_anchor` | `waist` | `leather` | Under shirt/coat | `accessorySlot: "waist"` | `leather waist belt, D-ring belt` |
| `chastity_belt` | `groin` | `steel` | Under pants/skirt | `accessorySlot: "groin"` (custom) | `chastity belt, locked chastity belt` |
| `chastity_cage` | `groin` | `steel` | Under underwear/pants | `accessorySlot: "groin"` (custom) | `chastity cage, locked chastity cage` |
| `armbinder` | `arms` | `leather` | No (always exposed) | `accessorySlot: "arms"` | `armbinder, arms bound behind back` |
| `elbow_cuffs` | `arms` | `leather` | Loose sleeves/jacket | `accessorySlot: "arms"` | `elbow cuffs, bound elbows` |
| `straightjacket` | `upper_body` | `leather` | No (always exposed) | `accessorySlot: "upper body"` (custom) | `straitjacket, bound arms` |
| `sleep_sack` | `full_body` | `latex` | No (always exposed) | `accessorySlot: "full body"` (custom) | `bondage sleep sack, cocooned` |
| `ear_plugs` | `ears` | `silicone` | Hair/hat/headphones (`true` in `auto`) | `accessorySlot: "earplugs"` (custom) | `earplugs, sensory headphones` |
| `ballet_boots` | `feet` | `leather` | No (always exposed) | `slot: "footwear"` | `ballet boots, extreme locking heels` |
| `crotch_rope` | `groin` | `rope` | Under pants/skirt | `accessorySlot: "groin"` (custom) | `crotch rope, shibari` |
| `knee_cuffs` | `knees` | `leather` | Long skirt/loose pants | `accessorySlot: "knees"` (custom) | `knee cuffs, bound knees` |
| `clamps` | `chest` | `steel` | Under bra/top | `accessorySlot: "nipples"` (custom) | `nipple clamps` |

The 18 canonical zone IDs are: `wrists`, `ankles`, `neck`, `eyes`, `mouth`, `ears`, `head`, `torso`, `chest`, `arms`, `hands`, `waist`, `groin`, `thighs`, `knees`, `feet`, `upper_body`, `full_body`.

**Zone & compound collision rules (no total restraint cap):** A wearer can hold at most **1 restraint per zone**, subject to:

- `hood` (`full_hood`) conflicts with `blindfold`, with `gag` (when `hood_covers_mouth: true`), and with `ear_plugs` (when `hood_covers_ears: true`). `open_harness` stacks cleanly with all three.
- `armbinder` and `elbow_cuffs` share `arms`; `armbinder` also conflicts with `wrist_cuffs` (`elbow_cuffs` stacks with `wrist_cuffs`).
- `straightjacket` (`upper_body`) conflicts with `armbinder`, `elbow_cuffs`, `wrist_cuffs`, and `harness`.
- `sleep_sack` (`full_body`) conflicts with `straightjacket`, `armbinder`, `spreader_bar`, `ballet_boots`, and outer limb cuffs; it may enclose concealed under-layers (`chastity_belt`, `chastity_cage`, `crotch_rope`, `clamps`, `harness`, `belt_anchor`) and pairs with `collar`, `hood`, `blindfold`, `gag`, and `ear_plugs`.
- `thigh_cuffs` and `spreader_bar` share `thighs`.
- `chastity_belt`, `chastity_cage`, and `crotch_rope` share `groin`.

### 5.2 Valid subtypes

Only these 7 archetypes accept a `:subtype` in `owns:` (and corresponding subtype fields in `[RESTRAINT]` / `[SET]`):

| Archetype | Valid subtypes | `[RESTRAINT]` field | Default |
| --- | --- | --- | --- |
| `gag` | `ball`, `ring`, `bit`, `dildo`, `cloth`, `tape` | `gag_style` | `ball` |
| `collar` | `standard`, `posture` | `collar_style` | `standard` |
| `belt_anchor` | `belt`, `corset` | `belt_style` | `belt` |
| `hood` | `full_hood`, `open_harness` | `hood_style` | `full_hood` |
| `blindfold` | `blackout`, `partial` | `vision_level` | `partial` for `lace`, else `blackout` |
| `ear_plugs` | `muffled`, `blocked` | `hearing_level` | `muffled` |
| `wrist_cuffs` | `front`, `behind_back`, `overhead`, `spread` | `hand_position` | `front` |

### 5.3 Materials

| Value | Notes |
| --- | --- |
| `leather`, `steel`, `rope`, `silk`, `silicone`, `tape`, `lace`, `latex` | All 8 materials work on any archetype (`lace` changes `blindfold` default `vision_level` to `partial`). |

### 5.4 Tightness

| Value | Effect |
| --- | --- |
| `light` | Light fit; easiest slip check (`handsState: free`, or `bound_front` with `silk`/`rope`); `ballet_boots` at `light` gives `mobility: "stiff"`. |
| `snug` | Default fit. |
| `tight` | Blocks `collar` under `neck_pressure`/`choking`; triggers `shy` refusal; adds comfort checks on `posture` collar / `corset`. |
| `strict` | Matches `pain` limit; triggers `shy` and `reluctant` refusal; enables comfort checks on `collar`, `chastity_belt`, `chastity_cage`, and `belt_anchor`. |

### 5.5 `self_link`

Applies to paired limb cuffs (`wrist_cuffs`, `ankle_cuffs`, `elbow_cuffs`, `knee_cuffs`, `thigh_cuffs`). Independent of `connections[]`.

| Value | Default for | Effect |
| --- | --- | --- |
| `unlinked` | `thigh_cuffs` | Cuffs worn separately (`wrist_cuffs` → `cuffed_unlinked`). |
| `short` | `wrist_cuffs`, `ankle_cuffs`, `elbow_cuffs`, `knee_cuffs` | Paired closely together. |
| `long` | — | Paired with slack between the cuffs. |

### 5.6 Concealment

| Value | Behavior |
| --- | --- |
| `auto` | Default for concealable archetypes. Reads Dressr's 17-zone coverage live (`covered` / `partial` → hidden; `sheer` / `intimate_only` / `exposed` → visible). Own gear never hides itself. |
| `exposed` | Default for `spreader_bar`, `hood`, `armbinder`, `straightjacket`, `sleep_sack`, and `ballet_boots`. Always treated as visible (writes to Hook A if `hook_a_enabled: true`). |
| `under_clothes` | Always hidden; blocks Hook A writes so hidden gear never renders over clothing. |

### 5.7 Lock modes (and `connection_mode`)

| Lock mode | Behavior |
| --- | --- |
| `none` | Unlocked; wearer or player can adjust or remove freely (subject to `handsState`). |
| `keyholder` | Locked until `keyholder` unlocks it (or manual UI unlock / **Release All**). |
| `timed` | Self-releasing countdown (`timer_minutes`, no hard cap). Uses synthetic Dressr keyholder `tether_timer` when synced without a distinct keyholder. |
| `timed_keyholder` | Locked until **both** the countdown (`timer_minutes`) expires **and** `keyholder` approves unlock (or manual UI unlock / **Release All**). |
| `remote_smart` | Controlled remotely by `keyholder` over `connection_mode`: `wifi` (default, any distance) or `bluetooth` (checks Hook D co-location; fails open when Hook D is unavailable). |

### 5.8 Link types (`connections[]` / `default_connections`)

| Value | Typical use |
| --- | --- |
| `chain` | Metal chain between cuffs, collar, belt, or clamps. |
| `strap` | Leather/nylon strap (for example, `thigh_cuffs` ↔ `chastity_belt` stabilizer). |
| `rope` | Rope tether/tie between cuffs or zones. |
| `bar` | Rigid spacer bar (`hobbled` on legs; `bound_spread` on wrists; yoke on `wrist_cuffs` ↔ `collar`). |
| `clip` | Short clip link (for example, stabilizing `thigh_cuffs` ↔ `chastity_belt` or clamps). |

### 5.9 Slack (`connections[]` and anchors)

| Value | Effect |
| --- | --- |
| `none` | Fixed tight / zero slack (`anchor` → `immobilized`, except `leash`/`partner_hold` → `tethered_tight`). |
| `short` | Short reach (`anchor` → `tethered_tight`; hogtie/frogtie on `wrist_cuffs` ↔ `ankle_cuffs`). |
| `long` | Extended reach (`anchor` → `tethered`; hunched shuffle on `wrist_cuffs` ↔ `ankle_cuffs`). |

### 5.10 Postures and anchor kinds

| Posture (`default_posture`) | Anchor kind (`default_anchor_kind`) |
| --- | --- |
| `standing` (default / reset on **Release All**) | `furniture` (includes built-in `"wooden stocks / pillory"`) |
| `kneeling` | `wall` |
| `seated` | `leash` (attached to `collar` with `leash_attached: true`) |
| `lying_back` | `self_hogtie` |
| `lying_front` | `partner_hold` |
| `all_fours` | — |
| `bent_over` | — |
| `suspended_partial` | — |

## 6. Validation rules on Load

### Loaded `[RESTRAINT]` checks

1. **`equipped` resolution:** `equipped: true|false` sets the requested worn state. If omitted, a **new** restraint loads as `equipped: false`, and an **existing** restraint keeps its current state.
2. **Pre-equip checks (no consent step):** Before marking a loaded restraint worn, Tether runs:
   - The **3-check adult gate** (host adult content on, active persona `isAdult === true`, wearer and contact keyholder `isAdult === true`).
   - The **limits check** (always on, using the union of Tether `limits`, `## pulse:limits=`, and Pulse `profileSummary.limits`).
   - The **zone and compound collision rules** (section 5.1).
   - **No contact consent step** runs during Load, because the player is restoring their own data.
3. **Failure handling:** If any check fails, the restraint still loads into inventory as **not worn** (`equipped: false`) with a one-line notice.
4. **Limits alias precedence:** Limits are normalized (lowercase, `_` and `-` to space, collapsed whitespace). When a limit matches an alias key below, Tether evaluates **only** that alias rule instead of raw whole-word zone/archetype matching (so `neck_pressure` allows a `light`/`snug` standard collar):

| Limit alias | Blocks |
| --- | --- |
| `neck_pressure` / `choking` | `collar` (`posture`), `collar` at `tight`/`strict`, `collar` connections with `slack: none`/`short` or `link_type: bar`, `collar` anchors with `slack: none`/`short`, and leash tugs. |
| `pain` | `clamps`, `strict` tightness. |
| `chastity` / `denial` | `chastity_belt`, `chastity_cage`, `orgasm_lock`. |
| `sensory_deprivation` | `blindfold`, `hood` (`full_hood`), `ear_plugs`. |
| `immobilization` | `sleep_sack`, `straightjacket`, `armbinder`, `anchor` (`slack: none`), and any state producing `mobility: "immobilized"`. |
| `hogtie` | `wrist_cuffs` ↔ `ankle_cuffs` (`none` / `short`) connection. |

### Lock and `timer_minutes` downgrade rules

- Lock fields take effect **only on a restraint that ends up worn (`equipped: true`)** after validation. Any unequip (or failed equip validation) triggers the standard lock reset (`lockMode: "none"`, timestamps/timers cleared, `timerReady: false`, `outOfRange: false`).
- A loaded lock starts fresh at the **current clock time** (`lockedSinceTs = nowTs`, and `unlockAtTs = nowTs + timer_minutes` for timed locks).
- `timed` and `timed_keyholder` **require** a positive `timer_minutes: <minutes>`:

| Loaded `lock_mode` | Missing or invalid `timer_minutes` downgrades to |
| --- | --- |
| `timed` | `none` |
| `timed_keyholder` | `keyholder` |

### Loaded `[CONNECTION]` checks

- Both `from` and `to` must match restraints on the same `wearer_lorebook_id`.
- **Both restraints must be worn (`equipped === true`) after the `[RESTRAINT]` pass.** Otherwise Tether skips the connection with a notice.
- The **limits check** also runs on each connection; if a connection violates a wearer's hard limit, it is skipped with a notice.

## 7. Inline character tags (`## tether:` and `## pulse:`)

For lightweight per-character defaults without creating a separate `<<<TETHER_DATA>>>` entry, put `##` comment lines directly on the character's lorebook entry (NovelAI hides `##` lines from the story AI):

```
## tether:owns=collar@steel,wrist_cuffs@leather,blindfold:partial@lace,gag:dildo@silicone
## tether:role=sub tether:style=tease tether:wear_attitude=enjoys tether:reaction=flustered
## tether:public_play=thrill tether:material=leather tether:gag_style=ball tether:safeword=red
## tether:safe_signal=three_short_hums
## tether:limits=neck_pressure,pain tether:note=loves_silk_blindfolds
```

- Multiple tags may share one `##` line separated by spaces; values contain no spaces (use `_` for spaces, including in `safeword`, `safe_signal`, `limits`, and `note`).
- Lists use commas with no spaces (`neck_pressure,pain`).
- Multiple `## tether:` lines merge top-to-bottom (`owns` and `limits` append and deduplicate within caps; scalar tags use last-valid-value wins).
- Unknown namespaces, unknown keys, and invalid enum values are ignored silently.
- Profile fields edited in Tether's UI (or loaded from `[PROFILE]`) are stored in `overrides` and **always win** over inline tags.

| Inline tag | Purpose |
| --- | --- |
| `tether:owns` | Comma list of `archetype[:subtype][@material]` (max 24). |
| `tether:role`, `tether:style`, `tether:wear_attitude`, `tether:reaction`, `tether:public_play`, `tether:material`, `tether:gag_style` | Same allowed values and defaults as `[PROFILE]` (section 4.2). |
| `tether:safeword`, `tether:safe_signal` | `_` becomes space; same length caps, `none`/`n/a`/`-` handling, and default `"three short hums"` rule as `[PROFILE]`. |
| `tether:limits`, `tether:note` | `_` becomes space; same caps (`6` terms / `120` chars) and ignored placeholders as `[PROFILE]`. |

**Cross-namespace `## pulse:` tags read by Tether:**

| Tag | How Tether reads it |
| --- | --- |
| `pulse:traits` | Reads only `pain_to_pleasure` from the comma list (fallback when Pulse `< 1.1.6` or offline). |
| `pulse:risk_thrill` | Reads `true`/`yes`/`1` vs. `false`/`no`/`0` for the `public_play` conflict warning when Pulse is offline. |
| `pulse:limits` | Parsed identically to `tether:limits` and **unioned** into Tether's limits check (never overwrites Tether's own `limits`). |

See `docs/tether-spec.md` (Section 10.1) for the full parser specification and `apps/pulse/Pulse-Lorebook-Data-Format.md` for all `## pulse:` tags.

## 8. Complete example

```
## APP IGNORE
<<<TETHER_DATA>>>
# Keep this entry disabled, with no keys and Force Activation off.

[SETTINGS]
consent_check: true
enforce_phone_cue: true
comfort_reminders: true
comfort_interval_minutes: 60
auto_release_on_time_skip: true
persist_wearables_on_skip: true
auto_drop_on_unlock: false
auto_release_on_overstim: false
stop_vibes_on_release_all: false
fantasy_traits: false
keyholder_ai_mode: manual
allow_external_commands: true
chat_status_bar_button: off
story_context: true
chat_context: true

[PROFILE: Mira]
lorebook_id: char_mira
owns: collar@steel, wrist_cuffs@leather, blindfold:partial@lace, gag:dildo@silicone
role: sub
style: tease
wear_attitude: enjoys
reaction: flustered
public_play: thrill
material: leather
gag_style: ball
safeword: red
safe_signal: three short hums
limits: neck_pressure, pain
note: loves silk blindfolds and soft leather cuffs

[RESTRAINT: Black Leather Wrist Cuffs]
persona: __PROTAGONIST__
archetype: wrist_cuffs
zone: wrists
wearer_lorebook_id: char_mira
material: leather
equipped: true
tightness: snug
hand_position: behind_back
self_link: short
concealment: auto
lock_mode: timed_keyholder
keyholder: __PROTAGONIST__
knows_keyholder: true
key_location: on __PROTAGONIST__'s keyring
timer_minutes: 45
hook_a_enabled: true
v5_tags: black leather wrist cuffs, bound wrists
note: fleece-lined cuffs with small brass padlock

[RESTRAINT: Leather Thigh Cuffs]
persona: __PROTAGONIST__
archetype: thigh_cuffs
zone: thighs
wearer_lorebook_id: char_mira
material: leather
equipped: true
tightness: snug
self_link: unlinked

[RESTRAINT: Steel Chastity Belt]
persona: __PROTAGONIST__
archetype: chastity_belt
zone: groin
wearer_lorebook_id: char_mira
material: steel
equipped: true
tightness: snug
concealment: auto
orgasm_lock_modifier: true
lock_mode: keyholder
keyholder: __PROTAGONIST__

[CONNECTION: Thigh Cuffs to Belt]
persona: __PROTAGONIST__
wearer_lorebook_id: char_mira
from: Leather Thigh Cuffs
to: Steel Chastity Belt
link_type: strap
slack: short
locked: true
keyholder: __PROTAGONIST__
note: stabilizing straps (walking unaffected)

[SET: Evening Sensory Focus]
persona: __PROTAGONIST__
items: blindfold silk snug, gag tape snug, wrist_cuffs leather snug behind_back timed keyholder=wearer timer=20, collar leather snug leash optional
default_connections: wrist_cuffs->collar strap long
default_posture: kneeling
default_anchor_kind: furniture
default_anchor_label: bedpost
default_anchor_slack: short
<<<END_TETHER_DATA>>>
```
