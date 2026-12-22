# Tether Lorebook Data (`<<<TETHER_DATA>>>`)

**Target:** Tether 1.1.0+ (inline tags: 1.0.0+). **3-check adult gate always applies** (adult content on, active persona `isAdult`, wearer & contact keyholder `isAdult`).

## Setup, Syntax & Load Order

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<TETHER_DATA>>>` ... `<<<END_TETHER_DATA>>>` (multiple blocks allowed; comments: `#` or `//`).
- Keys ignore case; spaces and `-` normalize to `_`. Unknown keys silently ignored.
- Booleans: `true|yes|y|on|1` / `false|no|n|off|0`.
- Matching: `lorebook_id` / `wearer_lorebook_id` first, then case-insensitive name. Use `__PROTAGONIST__` for player persona. Omitted `persona:` defaults to `__PROTAGONIST__`.
- Load order (ascending entry ID; later block wins): `[SETTINGS]` → `[PROFILE]` → `[RESTRAINT]` → `[CONNECTION]` → `[SET]`.
- Non-destructive merge: omitted fields keep existing values; never deletes; never prompts for contact consent on Load.

## Sections

### `[SETTINGS]`
- `consent_check` (bool, `true`), `enforce_phone_cue` (bool, `true`), `comfort_reminders` (bool, `true`), `comfort_interval_minutes` (`30–180`, default `60`).
- `auto_release_on_time_skip` (bool, `true`), `persist_wearables_on_skip` (bool, `true`), `auto_drop_on_unlock` (bool, `false`), `auto_release_on_overstim` (bool, `false`), `stop_vibes_on_release_all` (bool, `false`), `fantasy_traits` (bool, `false`).
- `keyholder_ai_mode` (`off`\|`manual`\|`auto`, default `manual`), `allow_external_commands` (bool, `true`), `chat_status_bar_button` (`off`\|`modal`\|`app`, default `off`), `story_context` (bool, `true`), `chat_context` (bool, `true`).

### `[PROFILE: Name]`
- `lorebook_id` (or `__PROTAGONIST__`).
- `owns`: comma list of `archetype[:subtype][@material]` (max 24; strict regex; `:subtype` > `gag_style` > default; `@material` > `material` > default).
- `role`: `dom` \| `sub` \| `switch` \| `neutral` (default `neutral`).
- `style`: `strict` \| `tease` (default) \| `gentle` \| `playful` \| `cruel`.
- `wear_attitude`: `enjoys` \| `neutral` (default) \| `shy` \| `reluctant`.
- `reaction`: `quiet` \| `flustered` (default) \| `composed` \| `vocal` \| `bratty`.
- `public_play`: `thrill` \| `cautious` (default) \| `avoids`.
- `material`: default material enum (below). `gag_style`: default gag subtype (`ball`).
- `safeword` (<=24 chars), `safe_signal` (<=40 chars; default `three short hums` when safeword set; explicit `none`/`n/a`/`-` clears).
- `limits` (comma list, max 6; `none`/`n/a`/`-` ignored), `note` (<=120 chars).

### `[RESTRAINT: Name]`
- Required: `archetype`, `wearer_lorebook_id`. Optional: `persona`, `zone` (defaults to archetype zone), `material` (defaults to archetype default), `equipped` (bool; new defaults `false`, existing keeps state).
- Fit/style: `tightness` (`light`\|`snug`\|`tight`\|`strict`), `hand_position` (`front`\|`behind_back`\|`overhead`\|`spread`), `self_link` (`unlinked`\|`short`\|`long`), `vision_level` (`blackout`\|`partial`), `hearing_level` (`muffled`\|`blocked`), `gag_style` (`ball`\|`ring`\|`bit`\|`dildo`\|`cloth`\|`tape`), `collar_style` (`standard`\|`posture`), `belt_style` (`belt`\|`corset`), `hood_style` (`full_hood`\|`open_harness`), `hood_covers_mouth` (bool), `hood_covers_ears` (bool), `leash_attached` (bool), `orgasm_lock_modifier` (bool, `true`).
- Visibility/Dressr: `concealment` (`exposed`\|`under_clothes`\|`auto`), `hook_a_enabled` (bool, `false`), `accessory_slot` (<=24 chars; `none` stacks), `v5_tags`, `note` (<=120 chars).
- Locks (only active when worn after validation; Save writes remaining `timer_minutes`): `lock_mode` (`none`\|`keyholder`\|`timed`\|`timed_keyholder`\|`remote_smart`), `keyholder` (ID, `__PROTAGONIST__`, or name), `knows_keyholder` (bool, `true`), `key_location` (<=80 chars), `timer_minutes` (positive number, no upper cap; missing/invalid downgrades `timed`→`none` and `timed_keyholder`→`keyholder`), `connection_mode` (`wifi`\|`bluetooth`).

### `[CONNECTION: Name]`
Links two **equipped** restraints on the same wearer (skipped if either endpoint is missing/unworn or breaks limits):
- `persona`, `wearer_lorebook_id` *(req)*, `from` *(req)*, `to` *(req)*, `link_type` (`chain`\|`strap`\|`rope`\|`bar`\|`clip`), `slack` (`none`\|`short`\|`long`), `locked` (bool, `false`), `keyholder`, `note` (<=120 chars).

### `[SET: Name]`
- `persona`, `items` *(req; comma-separated specs starting with `<archetype>` followed by tokens in any order)*.
- Item tokens: `<material>`, `<tightness>`, `<handPosition>`, `<subtype>`, `<lockMode>`, `optional`, `or=<archetype>`, `keyholder=player|wearer|contact`, `timer=<minutes>`, `self_link=<unlinked|short|long>`, `concealment=<exposed|under_clothes|auto>`, `leash`, `covers_mouth`, `covers_ears`, `orgasm_lock=<true|false>`, `accessory_slot=<tag>`. (On `gag`, single bare `tape` sets both `material: tape` and `gagStyle: tape`.)
- Optional: `default_connections` (`<fromArch>-><toArch> <linkType> <slack>`, comma list), `default_posture`, `default_anchor_kind`, `default_anchor_label`, `default_anchor_slack`.

## Reference Enums

- **Materials (8):** `leather`, `steel`, `rope`, `silk`, `silicone`, `tape`, `lace`, `latex`.
- **Archetypes (22) & Zones (18):**
  - `wrist_cuffs` (`wrists`, leather), `ankle_cuffs` (`ankles`, leather), `collar` (`neck`, leather), `blindfold` (`eyes`, silk), `gag` (`mouth`, silicone), `harness` (`torso`, leather), `spreader_bar` (`thighs`, steel, exposed), `thigh_cuffs` (`thighs`, leather), `mitts` (`hands`, leather), `hood` (`head`, leather, exposed), `belt_anchor` (`waist`, leather), `chastity_belt` (`groin`, steel), `chastity_cage` (`groin`, steel), `armbinder` (`arms`, leather, exposed), `elbow_cuffs` (`arms`, leather), `straightjacket` (`upper_body`, leather, exposed), `sleep_sack` (`full_body`, latex, exposed), `ear_plugs` (`ears`, silicone), `ballet_boots` (`feet`, leather, exposed), `crotch_rope` (`groin`, rope), `knee_cuffs` (`knees`, leather), `clamps` (`chest`, steel).
- **Valid `:subtype` (7 archetypes):** `gag` (`ball`, `ring`, `bit`, `dildo`, `cloth`, `tape`), `collar` (`standard`, `posture`), `belt_anchor` (`belt`, `corset`), `hood` (`full_hood`, `open_harness`), `blindfold` (`blackout`, `partial`), `ear_plugs` (`muffled`, `blocked`), `wrist_cuffs` (`front`, `behind_back`, `overhead`, `spread`).
- **Postures (8):** `standing`, `kneeling`, `seated`, `lying_back`, `lying_front`, `all_fours`, `bent_over`, `suspended_partial`.
- **Anchor kinds (5):** `furniture`, `wall`, `leash`, `self_hogtie`, `partner_hold`.
- **Key collisions (max 1 per zone):** `hood` (`full_hood`) vs `blindfold`, `gag` (if `hood_covers_mouth`), `ear_plugs` (if `hood_covers_ears`); `armbinder` vs `elbow_cuffs`/`wrist_cuffs`; `straightjacket` vs `armbinder`/`elbow_cuffs`/`wrist_cuffs`/`harness`; `sleep_sack` vs `straightjacket`/`armbinder`/`spreader_bar`/`ballet_boots`/outer limb cuffs (encloses groin/chest/torso/waist under-layers); `thigh_cuffs` vs `spreader_bar`; `chastity_belt`/`chastity_cage`/`crotch_rope` share `groin`.
- **Limit aliases (always enforced, union of Tether + `## pulse:limits=` + Pulse):** `neck_pressure`/`choking`, `pain` (`clamps`, `strict`), `chastity`/`denial` (`chastity_belt`, `chastity_cage`, `orgasm_lock`), `sensory_deprivation` (`blindfold`, `full_hood`, `ear_plugs`), `immobilization` (`sleep_sack`, `straightjacket`, `armbinder`, `anchor slack: none`), `hogtie` (`wrist_cuffs`↔`ankle_cuffs` `none`/`short`).

## Inline Tags (`## tether:` & cross-namespace `## pulse:`)

In character's own entry (skipped in `## APP IGNORE` and `<<<...>>>`). `_` becomes space; comma lists with no spaces; UI/`[PROFILE]` overrides win.
- `tether:owns`, `tether:role`, `tether:style`, `tether:wear_attitude`, `tether:reaction`, `tether:public_play`, `tether:material`, `tether:gag_style`, `tether:safeword`, `tether:safe_signal`, `tether:limits`, `tether:note`.
- Cross-namespace `## pulse:` tags read by Tether: `pulse:traits` (reads `pain_to_pleasure` fallback), `pulse:risk_thrill`, `pulse:limits` (unioned into limits).

## Example

```text
## APP IGNORE
<<<TETHER_DATA>>>
[SETTINGS]
consent_check: true
enforce_phone_cue: true
comfort_reminders: true
keyholder_ai_mode: manual

[PROFILE: Mira]
lorebook_id: char_mira
owns: collar@steel, wrist_cuffs@leather, blindfold:partial@lace
role: sub
style: tease
wear_attitude: enjoys
safeword: red
limits: neck_pressure, pain

[RESTRAINT: Black Leather Wrist Cuffs]
persona: __PROTAGONIST__
archetype: wrist_cuffs
wearer_lorebook_id: char_mira
material: leather
equipped: true
tightness: snug
hand_position: behind_back
self_link: short
lock_mode: timed_keyholder
keyholder: __PROTAGONIST__
timer_minutes: 45
hook_a_enabled: true

[RESTRAINT: Leather Thigh Cuffs]
persona: __PROTAGONIST__
archetype: thigh_cuffs
wearer_lorebook_id: char_mira
equipped: true
self_link: unlinked

[CONNECTION: Wrist to Thigh]
persona: __PROTAGONIST__
wearer_lorebook_id: char_mira
from: Black Leather Wrist Cuffs
to: Leather Thigh Cuffs
link_type: strap
slack: short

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
