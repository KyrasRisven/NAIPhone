# Tonic Lorebook Data Format

**Target:** Tonic `1.3.0+`.

Tonic supports inline `## tonic:` comment tags on character lorebook entries and an optional disabled `<<<TONIC_DATA>>>` block for saving and loading character profiles **and custom items** across stories.

## 1. Inline Tags (`## tonic:`)

Place on lines starting with `##` in a character's own lorebook entry (hidden from the story AI).

| Tag | Values | Default | Effect |
| --- | --- | --- | --- |
| `tonic:alcohol` | `non_drinker` (or `none`), `lightweight`, `normal`, `heavy`, `immune` | `normal` | Sets alcohol gain/decay multiplier (`non_drinker` and `immune` gain `0`). |
| `tonic:sleep` | `light`, `normal`, `heavy` | `normal` | Adjusts sleep depth accumulation (`light` `-10`, `heavy` `+15`). |
| `tonic:sensitivity` | `low`, `normal`, `high` | `normal` | Scales consumable/tonic curve strength (`0.75x`, `1.0x`, `1.3x`). |
| `tonic:limits` | Comma list (e.g. `alcohol,sedatives,aphrodisiacs`) | none | Hard limits blocking matching items. |

### Example

```text
## tonic:alcohol=lightweight tonic:sleep=heavy tonic:sensitivity=high tonic:limits=sedatives
```

## 2. Data Block (`<<<TONIC_DATA>>>`)

Create a disabled lorebook entry (`enabled: false`, `keys: []`, `forceActivation: false`) starting with `## APP IGNORE`. Inside **Tonic › Settings › Lorebook Data**, you can:

- **Export Block / Import Block** via the text box.
- **Save to Lorebook** to create or update the disabled `Tonic Data` lorebook entry directly (uses `lorebookEdit` permission).
- **Load from Lorebook** to reload all `<<<TONIC_DATA>>>` blocks from the Lorebook immediately. Tonic also auto-loads when a `<<<TONIC_DATA>>>` block changes on boot.

### Profile & Custom Item Example

```text
## APP IGNORE
<<<TONIC_DATA>>>
[PROFILE: Mira]
lorebook_id: char_mira
alcohol: lightweight
sleep: heavy
sensitivity: high
limits: sedatives

[ITEM: Moonberry Tea]
id: custom_moonberry_tea
name: Moonberry Tea
emoji: 🫐
tier: fantasy
delivery: consume
price: 45
onset: 10
peak: 60
fade: 30
sleep: 25
tiredness: 15
cue: warm lavender calm and sleepy drifting
visual_tags: relaxed, sleepy
<<<END_TONIC_DATA>>>
```

### Supported `[ITEM: ...]` Keys

- Core: `id`, `name`, `emoji`, `tier` (`grounded | drink | fantasy | intimate`), `delivery` (`consume | drink | topical | aura`), `price`, `onset`, `peak`, `fade`, `zone`, `cue`
- Effects: `intox` (negative values sober up), `sleep`, `tiredness`, `hunger`, `hangover_relief`, `after_effect` (`none | crash | mild_hangover`), `visual_tags`, `adult_visual_tags`
- Optional Pulse (18+): `pulse_scales` (`drive=1.3, focus=0.8`), `pulse_traits`, `pulse_suppress`, `pulse_erogenous`, `pulse_triggers`, `pulse_burst`, `pulse_brake_release` (`focus:15` or `risk:18`), `pulse_stimulus` (`intensity=45, pattern=tease, edgingCap=true, label=...`), `pulse_link` (`true` or `direction=one_way, strength=amplified, resonance=true, climaxMode=mirror, feel=vivid_sensation, note=...`)
