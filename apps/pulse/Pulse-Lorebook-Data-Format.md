# Pulse Lorebook Data (`<<<PULSE_DATA>>>`)

**Target:** Pulse 1.1.0+ (profile tags: 1.0.0+). **Known adults (18+) only** — tags and blocks never bypass the age gate.

## Inline Tags (`## pulse:`)

In a contact's own lorebook entry, on lines starting with `##`:
- Multiple tags per line separated by spaces; no spaces in values (`_` becomes space, including `note`).
- Lists: comma-separated, no spaces (`neck,ears`). Unknown tags/values ignored; last duplicate wins.
- Pulse UI/data-block edits win over inline tags. Tags apply to contacts only (set player on `[PERSONA]` or UI).

**Link tag** (up to 4 per entry, one per line):
```text
## pulse:link=<target>,<direction>[,<strength>[,<feel>[,<climax_mode>]]][,key=value...]
```
- `<target>`: `player`, lorebook ID, or unique first name.
- `<direction>`: `out` (`one_way`), `in`, or `two_way`.
- Optional `key=value` extras: `transfer`, `scope`, `zones` (`+`-separated), `anatomy`, `bleed`, `polarity`, `resonance`, `when`, `delay`, `knows`.
- Read once (removing a link in Pulse prevents re-adding from its tag).

## Profile Fields (Tags & `[PROFILE]` / `[PERSONA]`)

| Field | Values | Default |
| --- | --- | --- |
| `body` | `penis`, `vulva`, `both` | unset |
| `dynamic` | `lead`, `responsive`, `switch`, `brat`, `shy`, `tease` | `responsive` |
| `pacing` | `glacier`, `slow_burn`, `steady`, `eager`, `instant` | `steady` |
| `poise` | `low`, `mid`, `high` | `mid` |
| `voice` | `quiet`, `expressive`, `talkative`, `blunt` | `expressive` |
| `sexting` | `teasing`, `explicit`, `flustered`, `visual`, `reluctant` | `teasing` |
| `refractory` | `none`, `short`, `normal`, `long`, `sensitive`, `cascade` | `normal` |
| `stamina` | `low`, `normal`, `high`, `endless` | `normal` |
| `drive` | `none`, `low`, `mid`, `high`, `extreme` | `mid` |
| `focus` | `immune`, `low`, `mid`, `high` (distraction brake) | `mid` |
| `risk` | `immune`, `low`, `mid`, `high` (exposure brake) | `mid` |
| `risk_thrill` | `true`, `false` | `false` |
| `vocab` | `inherit`, `sensual`, `natural`, `crude` | `inherit` |
| `toy_response` | `weak`, `normal`, `strong`, `overwhelming` | `normal` |
| `afterglow` | `cuddly`, `playful`, `quiet`, `embarrassed`, `hungry` | `cuddly` |
| `traits` | Up to 6 traits (see below) | none |
| `turn_ons`, `turn_offs`, `limits` | Up to 6 terms each (`none`, `n/a`, `-` ignored) | none |
| `erogenous` | Up to 5 body zones (`none`, `n/a`, `-` ignored) | none |
| `note` | Text, up to 160 chars | none |

**Traits (19):** `orgasm_lock`, `no_pleasure`, `numbed`, `hypersensitive`, `pain_to_pleasure`, `heat_cycle`, `energy_drain`, `pheromone_aura`, `touch_starved`, `voice_trigger`, `mind_fog`, `quick_peak`, `hard_to_peak`, `edge_addict`, `post_peak_collapse`, `fabric_sensitive`, `visible_tell`, `remote_sensitive`, `no_pain_brake`.

Trait precedence on conflict: `no_pleasure` > pleasure-raising traits; `orgasm_lock` > `quick_peak`/`refractory=cascade`; `numbed` > `hypersensitive`; `hard_to_peak` > `quick_peak`; `pain_to_pleasure` > `no_pain_brake`.

## Data Block (`<<<PULSE_DATA>>>` ... `<<<END_PULSE_DATA>>>`)

Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`. Load updates only named fields and never deletes. Sections use uppercase headers; fields are `key: value` (spaces allowed in lists inside blocks); `lorebook_id` matches before full display name.

- **`[SETTINGS]`**: `vocab` (`sensual`\|`natural`\|`crude`), `speed` (`0.5–2.0`), `static_profile_timing` (`when_heated`\|`always`), `analyzer` (`off`\|`heated`\|`always`), `visual_tags` (bool), `background_check_ins` (bool).
- **`[PROFILE: Name]`**: `lorebook_id` + any profile field above.
- **`[PERSONA: Name]`**: `body`, `pacing`, `poise`, `drive`, `focus`, `risk`, `risk_thrill`, `toy_response`, `refractory`, `stamina`, `traits`, `note`.
- **`[PAIR: Contact | Your character]`**: `familiarity` (`0–100`), `tension` (`0–100`), `learned:` (up to 8 notes, indented 2 spaces, one per line).
- **`[LINK: From -> To]`** (both known adults; optional Save-written `from_id`, `to_id`):
  - `direction`: `one_way` (default) \| `two_way`
  - `transfer`: `mirror` (default) \| `steal` \| `split`
  - `strength`: `dulled` \| `equal` (default) \| `amplified` \| `0.25–2.0`
  - `feel`: `vague_arousal` (default) \| `phantom_touch`
  - `scope`: `full_body` (default) \| `erogenous_only` \| `genitals_only` \| `custom`
  - `zones`: up to 5 body zones (for `scope: custom`)
  - `climax_mode`: `edge_only` (default) \| `can_climax` \| `force_sync` \| `mutual_lock`
  - `anatomy_map`: `vague` (default) \| `converted` \| `actual`
  - `bleed`: `physical_only` (default) \| `mood_bleed` \| `thought_flash`
  - `polarity`: `normal` (default) \| `pain_to_pleasure` \| `pleasure_to_ache`
  - `resonance`: `false` (default) \| `true`
  - `active_when`: `always` (default) \| `same_place` \| `high_only`
  - `delay`: `instant` (default) \| `next_turn` \| `1m`–`720m`
  - `knows_source`: `true` (default) \| `false`
  - `note`: up to 120 chars

## Example

```text
## APP IGNORE
<<<PULSE_DATA>>>
[SETTINGS]
vocab: natural
speed: 1.0
static_profile_timing: when_heated
analyzer: heated

[PROFILE: Nyx]
body: vulva
dynamic: tease
pacing: eager
refractory: none
stamina: endless
drive: extreme
focus: immune
risk: low
traits: energy_drain, pheromone_aura
note: skin warms near peak

[PERSONA: Alex]
body: penis
refractory: short
stamina: high
traits: remote_sensitive

[PAIR: Nyx | Alex]
familiarity: 65
tension: 40
learned:
  loses poise when neck is kissed

[LINK: Alex -> Nyx]
direction: two_way
strength: amplified
feel: phantom_touch
scope: erogenous_only
climax_mode: mutual_lock
anatomy_map: converted
bleed: mood_bleed
resonance: true
<<<END_PULSE_DATA>>>
```
