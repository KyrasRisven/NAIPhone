# Vibes Lorebook Data (`<<<VIBES_DATA>>>`)

**Target:** Vibes 1.1.0+ (1.6.0+ for context/integration settings). **Known adults (18+) only** — tags and blocks never bypass the age gate.

## Inline Tags (`## vibes:`)

In a contact's own lorebook entry on `##` lines. Multiple tags per line separated by spaces; `_` for spaces in values; comma lists with no spaces. UI/block overrides win over tags.

```text
## vibes:owns=egg,plug vibes:style=tease vibes:wear_attitude=enjoys
## vibes:public_play=thrill vibes:reaction=flustered vibes:limits=public_removal,pain
```

## Profile Fields (Tags & `[PROFILE: Name]`)

| Field | Values | Default |
| --- | --- | --- |
| `owns` | Archetypes below (quick-add chips; never auto-equipped) | none |
| `style` | `tease`, `strict`, `playful`, `cruel`, `gentle` | `tease` |
| `wear_attitude` | `enjoys`, `neutral`, `shy`, `reluctant` | `neutral` |
| `public_play` | `thrill`, `cautious`, `avoids` | `cautious` |
| `reaction` | `quiet`, `flustered`, `composed`, `vocal` | `flustered` |
| `limits` | Up to 6 terms (archetypes, zones, or text; `none`/`n/a`/`-` ignored) | none |
| `note` | Text, up to 120 chars | none |

## Toy Types, Zones & Default Noise

Max 3 worn toys per character, max 1 per zone.

| `archetype` | `zone` | `noise_profile` |
| --- | --- | --- |
| `egg` | `internal` | `whisper` |
| `panty` | `external_groin` | `standard` |
| `wearable_dual` | `internal` | `standard` |
| `plug` | `rear` | `whisper` |
| `ring` | `external_groin` | `standard` |
| `nipple` | `chest` | `whisper` |
| `chastity_vibe` | `locked_groin` | `standard` |
| `wand` | `handheld` | `loud` |
| `twin_sync` | `internal` | `whisper` |

## Data Block (`<<<VIBES_DATA>>>` ... `<<<END_VIBES_DATA>>>`)

Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`. Match by `lorebook_id` first, then case-insensitive name. Use `__PROTAGONIST__` for player character.

### `[SETTINGS]`
- `consent_check` (bool, `true`), `battery_sim` (bool, `true`), `overstim_guard` (bool, `true`), `overstim_hold_mode` (`stop`\|`gentle_hold`).
- `controller_ai_mode` (`off`\|`manual`\|`auto`), `allow_external_commands` (bool, `true`), `panty_auto_unequip` (bool, `false`).
- `visual_tags` (bool, `true`), `background_mischief` (bool, `false`), `modal_auto_send_rp` (bool, `false`).
- `story_context` (bool, `true`), `chat_context` (bool, `true`), `chat_status_bar_button` (`off`\|`modal`\|`app`).
- `integrations` — comma list from `pulse`, `dressr`, `mapr`, `streamr`, or `none`.

### `[PROFILE: Name]`
`lorebook_id` + profile fields above.

### `[DEVICE: Name]`
Omit `device_id` when authoring by hand. Changing wearer/zone of a worn device unequips it on Load.
- `device_id` (Save-written), `persona` (default `__PROTAGONIST__`), `archetype` (default `egg`), `zone`, `noise_profile`.
- `wearer_lorebook_id` (default player), `owner_lorebook_id` (default wearer), `controller` (ID, `__PROTAGONIST__`, or `stream`), `knows_controller` (bool, `true`).
- `power_max` (`40–100`, default `100`), `battery_drain_per_hour` (`1–60`, default `12`), `connection_mode` (`wifi`\|`bluetooth`).
- `edging_cap` (bool; default `true` for `chastity_vibe`, else `false`), `push_through_refractory` (bool, `false`), `hook_a_enabled` (bool, `false`; only `wand`/`chastity_vibe`/`plug`).
- `keyholder_lorebook_id`, `chastity_lock_modifier` (bool, `false`; adds Pulse `orgasm_lock` while locked), `controller_ai` (`off`\|`manual`\|`auto`), `note` (<=120 chars).
- Sync (two different adults): `sync_mode` (`none`\|`mirror`\|`haptic_link`), `sync_with`, `sync_with_id`, `sync_strength` (`0.5–1.5`, default `1.0`), `sync_anatomy_map` (`vague`\|`converted`\|`actual`), `sync_climax_mode` (`edge_only`\|`can_climax`).

### `[PROGRAM: Name]`
- `program_id` (Save-written), `repeat` (bool).
- `steps`: comma-separated `<intensity 0–100> <pattern> <1m–120m> [edge_cap] [stealth_cap]`.
  Patterns: `steady`, `pulse`, `wave`, `random`, `escalate`, `burst`.

### `[TIP_TIERS]` & `[GOAL_BURST]`
- `[TIP_TIERS]`: `Name: min_tip, intensity, pattern, minutes` (one per line; requires Streamr).
- `[GOAL_BURST]`: `intensity`, `pattern`, `duration`.

## Example

```text
## APP IGNORE
<<<VIBES_DATA>>>
[SETTINGS]
consent_check: true
battery_sim: true
overstim_guard: true
overstim_hold_mode: gentle_hold
controller_ai_mode: manual
allow_external_commands: true
story_context: true
chat_context: true
integrations: pulse, dressr, mapr, streamr

[PROFILE: Mira]
lorebook_id: char_mira
owns: egg, panty
style: tease
wear_attitude: enjoys
public_play: thrill
reaction: flustered
limits: public_removal, pain

[DEVICE: Rose Mini Egg]
persona: __PROTAGONIST__
archetype: egg
zone: internal
wearer_lorebook_id: char_mira
controller: __PROTAGONIST__
power_max: 100
connection_mode: wifi
edging_cap: true

[PROGRAM: Evening Tease]
repeat: false
steps: 25 steady 8m, 55 wave 10m, 80 pulse 5m edge_cap stealth_cap

[TIP_TIERS]
Small tip: 50, 45, pulse, 2m
Big tip: 250, 80, burst, 3m

[GOAL_BURST]
intensity: 100
pattern: burst
duration: 5m
<<<END_VIBES_DATA>>>
```
