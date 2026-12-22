# Mapr Lorebook Data (`<<<MAPR_DATA>>>`)

**Target:** Mapr 1.0.14+ (incremental read / conflict resolution: 1.0.58+).
Stores world name, districts, locations, sub-zones, uniforms, character assignments, daily schedules, overrides, and `## mapr:` tags.

## Setup & Rules

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<MAPR_DATA>>>` ... `<<<END_MAPR_DATA>>>` (comments: `#` or `//`).
- Multi-entry supported; merge order: districts → locations/sub-zones/uniforms/overrides → characters/schedules.
- Starter samples (`town_center`, `residential_quarter`, `parkside`, `protagonist_home`, `corner_cafe`, `central_park`) are auto-removed on first load unless named/referenced in your blocks.
- Mapr ignores `age`, `age_group`, `life_stage`, `stage`, `age_locked`, `has_job`, `part_time_job`, `has_work` — NAIPhone's `isAdult` decides. Non-adults stay home `21:00–07:59`, never visit `private`/`adult` venues, and only attend `school`/`work` when assigned and locked. Alcohol venues require age >= Local Drinking Age (default `21`).
- Narrative categories with `type:place`, `type:location`, or `[location]` in name/header are detected by Pull Single Location.

## Sections

### `[WORLD]`
- `name` — Town/setting title.

### `[DISTRICT: <id>]` (ID auto-slugged from `name` if omitted)
- `name` *(required)*, `description`, `color` (hex, e.g. `#0ea5e9`).
- `bounds` — `x, y, w, h` (`x`/`y`: `0–90`, `w`/`h`: `12–95`; also accepts separate `x`, `y`, `w`, `h`).

### `[LOCATION: <id>]` (ID auto-slugged from `name` if omitted)
- `name` *(required)*.
- `lorebook_entry` *(aliases: `lorebook_id`, `lore_entry`, `linked_entry`, `lorebook_entry_id`)* — UUID or exact title.
- `district` — District ID or exact name (omit for off-map standalone).
- `coords` — `x, y` (`x`: `4–96`, `y`: `6–94`; also accepts separate `x`, `y`).
- `hidden_on_map`, `off_map` — bool; `off_map_distance` — number (default `50`).
- `category` — `home` | `work_school` | `dining` | `shopping` | `outdoors` | `recreation` | `nightlife` | `transit` | `off_map` | `private`.
- `role` — `general` | `home` | `school` | `workplace`.
- `indoor` — bool (default `true`).
- `adult` — bool (auto `true` for `category: private`).
- `alcohol` *(alias: `serves_alcohol`)* — bool (default `true` only for `nightlife`).
- `clothes_source` — bool (`true` = change on arrival; `false` = stop home first).
- `size` — `small` (1m) | `medium` (2m, default) | `large` (4m) | `huge` (8m) walk per sub-zone move.
- `hours` — `open-close` 24h (e.g. `7-21`, `0-24`, `24h`, `8am-5pm`; or separate `open`/`close`).
- `outfit_hint` — `casual` | `loungewear` | `office` | `activewear` | `outdoor` | `formal` | `pool` | `sleepwear` | `intimate`.
- `favorite` — bool; `description` (1–3 sentences); `prose` (short spatial phrase).
- `residents`, `workers`, `students` — comma-separated contact names.
- `v5_base`, `v5_day`, `v5_night`, `v5_weather_in`, `v5_weather_out` — V5 scenery tags.

### `[SUBZONE: <location_id> / <subzone_id>]`
(Omit `<location_id> /` directly beneath a `[LOCATION]`.)
- `name` *(required)*, `indoor` (bool, inherits parent), `private` (bool, default `false` — residents only for schedules/wandering).
- `entry` — `public` | `staff` (arrival/departure point).
- `clothes_source` — bool (changing room; also marks parent as clothes source).
- `prose`, `v5_tags`.

### `[UNIFORM: <location_id> / <role>]`
(Omit `<location_id> /` directly beneath a `[LOCATION]`.)
- `<role>` — `all` (`everyone`) | `staff` | `students`.
- `enabled` (bool, default `true`), `name`.
- `mode` — `override` (replaces all) | `patch` (only listed slots).
- `tier` — `everyday` | `dressy` | `cosplay` | `intimate`.
- `v5_tags` (no hair/face/body tags), `prose`, `suppress` (comma list).
- Piece slots (one garment each, sent to Dressr): `top`, `bottom`, `full_body`, `overwear`, `footwear`, `socks`, `accessory` *(aliases: `shirt`, `pants`, `skirt`, `dress`, `jacket`, `apron`, `shoes`)*.

### `[UNIFORM_OVERRIDE: <location_id> / <character>]`
- `<character>` — Whole-word contact name, unique first name, lorebook ID, or `protagonist`.
- `mode` — `none` | `custom` | `staff` | `students` | `all` | `default` (clears).
- If `mode: custom`: also accepts `name`, `layer_mode` (`override`\|`patch`), `tier`, `v5_tags`, `prose`, `suppress`, and piece slots above.

### `[CHARACTER: <name or contact_id>]` *(aliases: `[CHAR]`, `[SCHEDULE]`)*
- `name`, `lorebook_entry` *(aliases: `lorebook_id`, `character_id`, `contact_id`, `char_id`, `id`)*.
- `home`, `work`, `school` — location ID/name (`none`/`auto` to clear).
- `home_locked`, `work_locked`, `school_locked` — bool (default `true` when assigned).
- `goes_to_school` *(aliases: `attends_school`, `university`, `in_school`)* — bool (adult dual school+work).
- `night_classes` *(aliases: `night_school`, `evening_classes`)* — bool (`false`: school day / work late_afternoon; `true`: work day / school evening).
- `lore_home_hint`, `lore_work_school_hint` — optional short notes.

### `[WEEKDAY]` / `[WEEKEND]` & Timed Slots
Place beneath `[CHARACTER]` (or use `[WEEKDAY: <char>]`, `[WEEKEND: <char>]`, or inline `weekday_<block>:` / `weekend_<block>:`).

| Block | Hours | Aliases |
| --- | --- | --- |
| `early_morning` | `05:00–07:59` | `early`, `dawn` |
| `morning` | `08:00–11:59` | — |
| `midday` | `12:00–13:59` | `noon`, `lunch` |
| `afternoon` | `14:00–15:59` | — |
| `late_afternoon` | `16:00–17:59` | `after_school`, `afterschool`, `late_aft` |
| `evening` | `18:00–20:59` | — |
| `night` | `21:00–23:59` | — |
| `late_night` | `00:00–04:59` | `late`, `overnight`, `midnight` |

- Slot syntax: `<block>: <location> [/ <subzone>] | <activity> [| <probability>] [| <detour_list>]`
  (Alt: `<block>: <location> | <subzone> | <activity> | <probability> [| <detour_list>]`).
- `<probability>`: `0.05`–`1.0` or `5%`–`100%` (default `0.9`).
- `<detour_list>`: `;`- or `,`-separated `<location> [/ <subzone>][: <activity>]`.
- Timed slots: `09:15-11:00: corner_cafe / counter | Working | 0.8` (24h or 12h; end < start wraps midnight; beats overlapping block; earlier start wins ties).

### `[SCHEDULE_OVERRIDE: <name>]`
Under `[CHARACTER]`. Priority: `dates` > `days` > `months` > `seasons`.
- Rule (use one): `days:` (`Tue, Thu`), `dates:` (`12-24, 12-25`), `months:` (`Jun, Jul` or `6, 7`), `seasons:` (`spring`, `summer`, `autumn`/`fall`, `winter`). Date/month/season need clock date on.
- `whole_day: yes` (unset times become free time), `active: no` (disable without deleting), plus block/timed slot lines.

## Inline Tags (`## mapr:`)

Placement precedence: 1) `mapr:for=Name` on line (comma list, `_` for spaces), 2) inside `[CHARACTER]` section (before next `[CHARACTER]`/`[LOCATION]`/`[DISTRICT]`/`[WORLD]`), 3) below a `mapr:for=` line, 4) single-`[CHARACTER]` entry (except contact's own entry outside section), 5) character's own entry. Lists union; own entry wins scalar conflicts.

Scope prefix: `<weekday|weekend|block>.<tag>` (time block > day type > plain). Pairs replacing on higher specificity: `homebody`/`wanderer`, `stays_local`/`roams`, `loner`/`social`.

| Group | Tags |
| --- | --- |
| **Places** | `likes=...` (3× weight), `avoids=...` (⅓ weight), `never=...` (never detour/free-time; skips schedule except home/work/school), `likes_category=...`, `avoids_category=...`, `goes_to=...` (adds detour category; short names like `bars`, `cafes`, `parks`, `shops`, `gym` work). |
| **Routine** | `routine=strict` (`punctual`), `routine=loose` (`spontaneous`, ×0.7 chance), `reliability=0.75` (`0–1` or `%`), `workaholic`. |
| **Day** | `sick_chance=5` (`never_sick` = `0`), `day_off_chance=10` (percent). |
| **Free time** | `homebody`, `wanderer`, `stays_local`, `roams`. |
| **People** | `follows=Name`, `avoids_person=Name`, `social=high`\|`low`, `loner`. |
| **Weather/time** | `ignores_weather`, `night_owl`, `early_bird`, `sleeps_in` (LLM schedule rules only). |

Unknown `mapr:` words pass to the schedule LLM as hard rules.

## Example

```text
## APP IGNORE
<<<MAPR_DATA>>>
[WORLD]
name: Wooden-Framed Town

[DISTRICT: town_center]
name: Town Center
color: #0ea5e9
bounds: 20, 22, 52, 46

[LOCATION: rabbit_house]
name: Rabbit House
lorebook_entry: Rabbit House
district: town_center
category: dining
role: workplace
indoor: true
clothes_source: true
size: small
coords: 44, 42
hours: 7-21
outfit_hint: casual
description: Cozy cafe by day, quiet bar by night.
prose: Rabbit House cafe in Town Center
workers: Chino Kafuu
v5_base: European cafe interior, oak counter, warm lighting

[SUBZONE: cafe_floor]
name: Cafe Floor
indoor: true
entry: public
prose: the main cafe floor
v5_tags: wooden tables, coffee cups

[UNIFORM: staff]
name: Cafe Uniform
mode: override
tier: everyday
v5_tags: black vest, white blouse, white apron
prose: wearing the cafe uniform

[CHARACTER: Chino Kafuu]
## mapr:homebody mapr:weekend.likes=rabbit_house
home: rabbit_house
work: rabbit_house
[WEEKDAY]
morning: rabbit_house / cafe_floor | Brewing coffee | 0.9
16:00-18:00: rabbit_house / cafe_floor | Afternoon shift | 0.85
[SCHEDULE_OVERRIDE: Holiday]
dates: 12-25
whole_day: yes
morning: rabbit_house | Celebrating indoors
<<<END_MAPR_DATA>>>
```
