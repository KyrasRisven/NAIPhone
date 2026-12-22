# Needr Lorebook Tags (`## needr:`)

**Target:** Needr 1.2.1+.
Needr uses inline `##` comment tags directly on each character's own lorebook entry (no `<<<NEEDR_DATA>>>` block).

## Rules

- Place on lines starting with `##` in the character's lorebook entry (hidden from the story AI).
- Multiple tags may share one line separated by spaces, e.g. `## needr:appetite=high needr:sleep=night_owl`.
- Keys are case-insensitive; values are lowercased.
- For scalar tags, the first value wins (duplicate conflicting values emit a warning). `partner` and `fixed` accept comma lists across one or multiple lines.
- Numeric scales (`> 0`): values `> 5` are divided by `100` (e.g. `120` → `1.2`).
- Needr also inspects `## mapr:` tags on the same entry to warn about conflicts (`social=high` vs `mapr:loner`/`social=low`; `social=low` vs `mapr:social=high`; `sleep=night_owl` vs `mapr:early_bird`; `sleep=early_bird` vs `mapr:night_owl`/`sleeps_in`; `partner` vs `mapr:avoids_person`).

## Tags

| Tag | Values | Effect |
| --- | --- | --- |
| `needr:appetite` | `low` (0.6×) \| `high` (1.5×) \| number > 0 | Hunger rise multiplier. |
| `needr:social` | `low` (0.5×) \| `high` (1.5×) \| number > 0 | Social need rise multiplier. |
| `needr:romance` | `low` (0.5×) \| `high` (1.5×) \| number > 0 | Intimacy need rise multiplier. |
| `needr:drive` | `low` (0.5×) \| `high` (1.5×) \| number > 0 | Arousal rise multiplier. |
| `needr:sleep` | `night_owl` (+120m shift) \| `early_bird` (-60m shift) \| `light` (0.75× recovery) \| `heavy` (1.25× recovery) | Sleep schedule shift or recovery speed. |
| `needr:relief` | `weak` (-40, 60m pause) \| `normal` (-80, 120m) \| `strong` (-100, 240m) \| `total` (-100, 480m) \| `0–100` | Arousal drop and no-rise pause on release. |
| `needr:solo` | `never` (0%) \| `low` (10%) \| `normal` (25%) \| `high` (50%) \| `0–100` | Solo release chance. |
| `needr:solo_content` | `none` (-0) \| `some` (-10, 6h slow) \| `most` (-30, 6h slow) \| `full` (-50) | Intimacy drop on solo release (warns if `solo=never`). |
| `needr:partner` | Comma list: `anyone`, `player`, contact ID, full name (`_` for spaces), or unique first name | Who counts as a partner for intimacy/private arousal. |
| `needr:fixed` | Comma list of need names (`hunger`, `social`, `tiredness`, `intimacy`, `arousal`) | Pins listed need(s) at `0` (never rises or changes). |

## Example

```text
## needr:appetite=high needr:social=low needr:sleep=night_owl
## needr:romance=1.2 needr:drive=high needr:relief=strong
## needr:solo=low needr:solo_content=some needr:partner=player,mara_vance
## needr:fixed=hunger
```
