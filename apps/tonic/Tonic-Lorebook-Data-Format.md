# Tonic Lorebook Data Format

**Target:** Tonic `1.0.0+`.

Tonic supports inline `## tonic:` comment tags on character lorebook entries and an optional disabled `<<<TONIC_DATA>>>` block for saving and loading character profiles across stories.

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

Create a disabled lorebook entry (`enabled: false`, `keys: []`, `forceActivation: false`) starting with `## APP IGNORE`. Export or import directly inside **Tonic › Settings › Lorebook Data**.

```text
## APP IGNORE
<<<TONIC_DATA>>>
[PROFILE: Mira]
lorebook_id: char_mira
alcohol: lightweight
sleep: heavy
sensitivity: high
limits: sedatives
<<<END_TONIC_DATA>>>
```
