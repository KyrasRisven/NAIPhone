# Mapr Lorebook Data Format (`<<<MAPR_DATA>>>`)

Store deterministic world geography, districts, classifications, uniforms, map coordinates, character assignments, daily schedules, and per-slot detour options directly in NovelAI Lorebooks so **Mapr v1.0.14+** parses them with **zero AI calls** while keeping them **completely invisible to the regular story AI**.

---

## 1. Keeping Data Invisible to the Regular AI

* **Disable the Lorebook entry** (**Enabled: Off**, **Activation Keys: empty**, **Force Activation: Off**). NovelAI never sends disabled entries to the story AI, while Mapr's `getLorebookEntries` call still reads them.
* **Start the entry with `## APP IGNORE`** so other NAIPhone apps and Mapr's LLM scanners skip it.
* **Wrap all structured data inside `<<<MAPR_DATA>>>` and `<<<END_MAPR_DATA>>>`.** As a safety net, Mapr strips this block before sending any Lorebook text to an LLM if an entry is accidentally left enabled.
* **Single or Multi-Entry:** Keep an entire world in one disabled entry (e.g., `[Mapr] World Atlas`) or split districts, locations, and character schedules across multiple disabled entries. Mapr merges all blocks in order (districts → locations/sub-zones/uniforms/overrides → characters/schedules).
* Lines starting with `#` or `//` inside the block are ignored as comments.
* **Starter map (v1.0.34+):** A new Mapr map starts with sample districts (`town_center`, `residential_quarter`, `parkside`) and sample places (`protagonist_home`, `corner_cafe`, `central_park`). On the first Map Data load, Mapr removes all six when your blocks define their own districts or places and name none of the samples. A sample counts as named when a block uses its ID or name, as its own ID or name or in a reference such as `district`, `home` or a schedule slot (a slot `home` names the sample `Home`). To keep the samples, name one of them.

---

## 2. Linking Regular Lorebook Entries (`lorebook_entry`)

Add `lorebook_entry` inside any `[LOCATION]` or `[CHARACTER]` block to link it to a normal narrative Lorebook entry (accepts either the **exact Lorebook entry UUID/ID** or the **entry's exact title**, e.g., `Rabbit House` or `[Location] Rabbit House`):

* **Manual Add (`+ Add` modal):** Enter a **Linked Lorebook Entry (ID or Title)** or matching **Location Name** and tap **⚡ Map Data** (or tap **✔️ Save Place** when creating a new place). Mapr scans the Lorebook for a linked `<<<MAPR_DATA>>>` block and imports it directly with **0 AI calls**.
* **Pull Single Location (`📥 From Lore`):** Entries linked to a `<<<MAPR_DATA>>>` block show a **`⚡ Map Data`** badge and import directly with **0 AI calls**. Since Mapr 1.0.39 (NAIPhone 9.1.9), the list also shows every entry of a lorebook category with `type:place` (or `type:location`, `[location]`) in its name or its entry header, such as a category named `Places [type:place]`. A `type:` line in the entry itself still wins.
* **Sync All (`📖 Sync All`) & Gen All Schedules:** Imports all `<<<MAPR_DATA>>>` blocks first and skips any locations or characters already covered before calling the LLM.
* **Parse & Export:** Use **📦 Parse Map Data (No AI)** in **Places** or **Opts** to sync on demand (or keep **Auto-parse on open** enabled in **Opts**), and use **📤 Export Map Data** to generate a ready-to-paste `<<<MAPR_DATA>>>` block from your current Mapr world.
* **Read on open (v1.0.58+):** When Mapr opens, it reads only the sections that changed in the Lorebook since the last read. All other places and schedules keep the edits that you made in Mapr. A changed comment does not count. **📦 Parse Map Data** still reads every section.
* **Both sides changed (v1.0.58+):** When a section changed in the Lorebook and the same thing changed in Mapr, Mapr changes neither side. **Settings › Lorebook Map Data** then lists these sections, and you pick **Use the map** or **Use the Lorebook**. After an update from an older version, Mapr does not know which things you edited in Mapr. So it asks once for each section that you change.
* **Generate Layout (v1.0.37+):** Tap **✨ Layout** on the **Map** (or **🗺️ Gen Layout** in **Places**) and describe a town. The AI writes `[WORLD]`, `[DISTRICT]`, `[LOCATION]` and `[SUBZONE]` sections in this format, and Mapr shows a preview map. Then pick **Append**, **Overwrite** or **Reject**. The new places count as your own places, like places you make with **+ Add**. To keep a generated map in the Lorebook, use **📤 Export Map Data**.

---

## 3. Section Reference

### `[WORLD]` *(optional)*
* `name` — Town or setting title shown on the Map toolbar.

### `[DISTRICT: <id>]` *(ID auto-slugged from `name` if omitted)*
* `name` — District display name *(required)*.
* `description` — Short neighborhood atmosphere.
* `color` — Hex accent color (e.g., `#0ea5e9`).
* `bounds` — `x, y, w, h` normalized map rectangle (`x`/`y`: `0–90`, `w`/`h`: `12–95`; also accepts separate `x`, `y`, `w`, `h` lines).

### `[LOCATION: <id>]` *(ID auto-slugged from `name` if omitted)*
* **Linking & Map Placement**
  * `name` — Location name *(required)*.
  * `lorebook_entry` — Linked narrative Lorebook entry UUID or title *(aliases: `lorebook_id`, `lore_entry`, `linked_entry`, `lorebook_entry_id`)*.
  * `district` — District ID or exact district name (omit for standalone off-map locations).
  * `coords` — `x, y` normalized 2D pin coordinates (`x`: `4–96`, `y`: `6–94`; also accepts separate `x` / `y` lines).
  * `hidden_on_map` — `true` / `false` (hides the map pin while keeping the place in **Places**).
  * `off_map` — `true` / `false` (hides pin from map; travel time uses `off_map_distance`).
  * `off_map_distance` — Implied distance in map units (default `50`).
* **Classifications & Behavior**
  * `category` — `home` | `work_school` | `dining` | `shopping` | `outdoors` | `recreation` | `nightlife` | `transit` | `off_map` | `private`.
  * `role` — `general` | `home` | `school` | `workplace` (`school` marks the venue as a school for student schedules).
  * `indoor` — `true` / `false` (default `true`).
  * `adult` — `true` / `false` (automatically `true` for `category: private`; respects Adult Mode + Private Venues gating).
  * `alcohol` — `true` / `false` *(alias: `serves_alcohol`)*. A place that serves alcohol lets in only characters with a known age at or above the **Local Drinking Age** in **⚙️ Opts** (default `21`). Without this key, only `nightlife` serves alcohol (since Mapr 1.0.33).
  * `clothes_source` — `true` / `false` (`true` = characters travel straight here and change on arrival; `false` = characters stop at home to change into uniform beforehand). A sub-zone with `clothes_source: true` also makes the place a clothes source (v1.0.31+).
  * `size` — `small` | `medium` | `large` | `huge` (default `medium`, v1.0.31+). This sets the walk time for each sub-zone move: 1, 2, 4 or 8 minutes.
  * `hours` — `open-close` in 24h format (e.g., `7-21`, `0-24`, `24h`, or `8am-5pm`; also accepts `open` / `close`).
  * `outfit_hint` — Suggested outfit category (`casual`, `loungewear`, `office`, `activewear`, `outdoor`, `formal`, `pool`, `sleepwear`, `intimate`).
  * `favorite` — `true` / `false`.
* **Lore, Character Links & V5 Scenery**
  * `description` — Grounded 1–3 sentence description.
  * `prose` — Concise spatial phrase for story context.
  * `residents`, `workers`, `students` — Comma-separated contact names (auto-linked to character schedules unless user-locked).
  * `v5_base`, `v5_day`, `v5_night`, `v5_weather_in`, `v5_weather_out` — Attribute-bound NovelAI Diffusion V5 scenery, lighting, and weather tags.

### `[SUBZONE: <location_id> / <subzone_id>]`
*(Omit `<location_id> /` immediately below a `[LOCATION]` to attach to that location automatically.)*
* `name` — Sub-zone name *(required)*.
* `indoor` — `true` / `false` (inherits parent location if omitted).
* `private` — `true` / `false` (default `false`). A private sub-zone, such as a bedroom, takes only the residents of the location. Schedules and wandering send anyone else to an open sub-zone. Moves you make yourself (the Move window, invites, story text) can still go there.
* `entry` — `public` | `staff` (v1.0.31+). A character who comes from another place first stands in an entry. People who work at the place, residents, and anyone with a staff uniform or their own uniform override there use a `staff` entry (such as a back door) when there is one. Everyone else uses a `public` entry. They leave through the same kind of entry.
* `clothes_source` — `true` / `false` (default `false`, v1.0.31+). This sub-zone is a changing room. A character who needs the place's uniform walks here from the entry, changes, then walks to the target sub-zone. On the way out, they change back here.
* `prose` — Short natural-prose spot phrase.
* `v5_tags` — Attribute-bound V5 tags for this specific sub-zone.

Each sub-zone move takes the place's `size` minutes. Moves you make yourself (the Move window, story text) and big time jumps skip the walk.

### `[UNIFORM: <location_id> / <role>]`
*(Omit `<location_id> /` immediately below a `[LOCATION]` to attach automatically.)*
* `<role>` — `all` (or `everyone`), `staff`, or `students`.
* `enabled` — `true` / `false` (default `true`).
* `name` — Uniform display name.
* `mode` — `override` (everything worn comes off, then the uniform goes on) or `patch` (only the uniform's slots change; underwear, socks and anything it does not list stay on).
* `tier` — `everyday` | `dressy` | `cosplay` | `intimate`.
* `v5_tags` — Attribute-bound V5 outfit tags (no hair/face/body tags).
* `prose` — Natural-prose clothing phrase (e.g., `wearing a dark green barista apron over a white shirt`).
* `suppress` — Optional comma-separated garment tags to suppress (auto-inferred in `override` mode if omitted).
* `top`, `bottom`, `full_body`, `overwear`, `footwear`, `socks`, `accessory` — Optional, one garment per slot (aliases: `shirt`, `pants`, `skirt`, `dress`, `jacket`, `apron`, `shoes`). Dressr gets each as its own closet piece. With pieces and no `v5_tags`, the uniform's tags are the pieces joined.

### `[UNIFORM_OVERRIDE: <location_id> / <character>]`
*(Omit `<location_id> /` immediately below a `[LOCATION]` to attach automatically.)*
* `<character>` — Contact display name, first name, lorebook ID, or `protagonist`. A name matches by whole words (v1.0.58+): `Sam` fits `Sam Reed`, and `Samantha` does not. A first name that two contacts share matches nobody, so write the full name.
* `mode` — `none` (exempt), `custom`, `staff`, `students`, `all`, or `default` (clears override).
* When `mode: custom`, also accepts `name`, `layer_mode` (`override` | `patch`), `tier`, `v5_tags`, `prose`, `suppress`, and the per-slot piece lines above.

---

## 4. Characters, Dual Work/School & Schedules

### `[CHARACTER: <name or contact_id>]` *(aliases: `[CHAR: ...]`, `[SCHEDULE: ...]`)*
* `name` — Character display name *(auto-filled from header argument if omitted)*.
* `lorebook_entry` — Exact character Lorebook entry UUID or title *(aliases: `lorebook_id`, `character_id`, `contact_id`, `char_id`, `id`)*.
* **Age (v1.0.32+):** Mapr reads no age. NAIPhone's `isAdult` answer (from the character sheet or lorebook entry) decides. The old keys `age`, `age_group`, `life_stage`, `stage`, `age_locked` and `has_job` (`part_time_job`, `has_work`) are skipped.
  * An **adult** follows the school and work rules below.
  * A **non-adult** (under 18, or no known age) goes to `school` and `work` only when they are assigned and locked. Without them, the character stays home on weekday mornings, middays and afternoons. A non-adult is home from `21:00` to `07:59` and never goes to private or adult-only places. A character under the Local Drinking Age, or with no known age, never goes to a place that serves alcohol.
  * **Stored slots stay (v1.0.58+).** A slot at a place that the Local Drinking Age or the adult content setting blocks stays in the schedule. The character spends that time at home, and the slot counts again when the setting allows the place.
* `home` / `work` / `school` — Location ID or exact location name *(use `none` or `auto` to clear)*.
* `home_locked` / `work_locked` / `school_locked` — `true` / `false` (default `true` when assigned).
* **Dual School & Work Flags (v1.0.12+)**
  * A non-adult with both `school` and `work` goes to school in `morning`/`midday`/`afternoon` and works in `late_afternoon`.
  * `goes_to_school` — `true` / `false` *(aliases: `attends_school`, `university`, `in_school`)*. For adults attending college/university alongside a job.
  * `night_classes` — `true` / `false` *(aliases: `night_school`, `evening_classes`)*. When `goes_to_school: true`:
    * `false` (Day Classes): School in `morning`/`midday`/`afternoon`, Work in `late_afternoon`.
    * `true` (Night Classes): Work in `morning`/`midday`/`afternoon` (wrapping up end-of-shift in `late_afternoon`), School in `evening`.
* `lore_home_hint` / `lore_work_school_hint` — Optional short reference notes displayed in Radar.

### `[WEEKDAY]` and `[WEEKEND]` Schedule Blocks
Place `[WEEKDAY]` and/or `[WEEKEND]` directly beneath a `[CHARACTER]` section (or use detached headers `[WEEKDAY: <character>]` / `[WEEKEND: <character>]`, or inline keys `weekday_<block>:` / `weekend_<block>:` inside `[CHARACTER]`).

#### Time Blocks (v1.0.13+)
| Block Key | Hours | Aliases | Typical Use |
| :--- | :--- | :--- | :--- |
| `early_morning` | `05:00–07:59` | `early`, `dawn` | Waking up, breakfast, getting ready |
| `morning` | `08:00–11:59` | — | Morning classes or work shift |
| `midday` | `12:00–13:59` | `noon`, `lunch` | Lunch break, midday classes/shift |
| `afternoon` | `14:00–15:59` | — | Afternoon classes or main work shift |
| `late_afternoon` | `16:00–17:59` | `after_school`, `afterschool`, `late_aft` | After-school clubs/activities/part-time shifts for students; end-of-shift wrap-up for full-time workers |
| `evening` | `18:00–20:59` | — | Dinner, socializing, adult night classes |
| `night` | `21:00–23:59` | — | Winding down, nightlife (adults), home (non-adults) |
| `late_night` | `00:00–04:59` | `late`, `overnight`, `midnight` | Sleeping at home |

#### Schedule Slot Syntax (v1.0.14+ — Probability & Detour Options)
Each line inside `[WEEKDAY]` or `[WEEKEND]` uses pipe-delimited fields:

```text
<block>: <location> [/ <subzone>] | <activity> [| <probability>] [| <detour_list>]
```

*(You can also pass `<subzone>` as a separate 2nd pipe column instead of `/ <subzone>`: `<block>: <location> | <subzone> | <activity> | <probability> [| <detour_list>]`.)*

* **`<location>`** — Location ID or exact location name. Append `/ <subzone>` (ID or exact name) to target a specific sub-zone.
* **`<activity>`** — Short natural present-participle status phrase.
* **`<probability>`** *(optional, default `0.9`)* — Decimal `0.05`–`1.0` or percentage `5%`–`100%` representing the chance the character follows this scheduled slot when the block is evaluated.
* **`<detour_list>`** *(optional)* — Semicolon- or comma-separated fallback destinations used if the probability roll misses. Each entry has the format:
  ```text
  <location> [/ <subzone>][: <custom detour activity>]
  ```
  * Multiple options can be listed (e.g., `fleur_de_lapin:Visiting Syaro; ama_usa_an / tea_room:Having tea with Chiya`).
  * Mapr filters detour options for open hours, weather safety, and age rules, then picks among valid options weighted by social gravity (friends already present) and proximity.
  * If omitted (or if none of the listed detour options are open), Mapr automatically chooses a realistic context-aware detour (stopping at a nearby open cafe/shop instead of going straight home, lingering longer at their current spot, or heading home early).

#### Timed Slots (v1.0.26+)
A line that starts with a time range sets a slot with exact start and end times. It uses the same fields as a block line:

```text
09:15-11:00: corner_cafe / counter | Working the morning rush
9:30pm-1am: night_club | Dancing | 0.8
```

* Times can be 24-hour (`21:30`) or 12-hour (`9:30 pm`). An end before the start runs past midnight.
* Where a timed slot overlaps a block, the timed slot wins. If two timed slots overlap, the one that starts earlier in the day wins.

#### `[SCHEDULE_OVERRIDE: <name>]` (v1.0.26+)
Place under a `[CHARACTER]` section. An override replaces the weekday or weekend schedule on the days it matches. Use one rule key:

* `days:` — days of the week, e.g. `Tue, Thu`.
* `dates:` — month-day pairs, e.g. `12-24, 12-25`. Needs the clock date setting on.
* `months:` — e.g. `Jun, Jul, Aug` or `6, 7, 8`. Needs the clock date setting on.
* `seasons:` — `spring` (Mar–May), `summer` (Jun–Aug), `autumn` or `fall` (Sep–Nov), `winter` (Dec–Feb). Needs the clock date setting on.

Other keys:

* `whole_day: yes` — times the override leaves unset are free time. Without it, those times follow the normal schedule.
* `active: no` — keep the override but do not use it.
* Block lines and timed lines, as in `[WEEKDAY]`.

When several overrides match a day, dates win, then days of the week, then months, then seasons. On import, an override replaces an existing override with the same name.

```text
[SCHEDULE_OVERRIDE: Summer Break]
seasons: summer
whole_day: yes
morning: home | Sleeping in
10:00-16:00: beach | Swimming with friends
evening: home | Having dinner
```

#### How Runtime Evaluation Works (v1.0.14+)
* **30-Minute Clock Interval:** `processClockTick` evaluates schedules, probabilities, and detours **once every 30 in-game minutes**, and (v1.0.26+) as soon as any slot starts or ends (in-flight travel ETAs still update on every tick).
* **Tier A — Whole-Day Overrides:** Rolled once per in-game calendar day on weekdays (configurable via **Weekday Sick-Day Chance** in **⚙️ Opts**, default `3%`). Characters who roll a **Sick Day (`🤒 Sick`)** stay home resting across daytime commitment blocks and skip ambient wandering; full-time adult workers also have a small chance of a **Personal Day Off (`🌴 Off`)**.
* **Tier B — Per-Block Detours:** Rolled once per `(day, timeBlock)` against `probability` and locked for that block so characters never flip-flop mid-block. Active detours show a `🔀 Detour` badge on Radar cards and can also be edited per slot in **Radar › Daily Schedule › Edit**.
* **AI Roll for Empty Slots (v1.0.54+, off by default):** Turn on **AI roll for empty schedule slots** in **⚙️ Settings**. When no plan, override, timed slot or block covers the time, Mapr asks the AI once for this character, day and block. The AI picks a place from a list (home, the current place, open places that the tags allow, and only the own work or school place), a room and an activity, and the character goes there. A weekend block with no entry still borrows the weekday block, so it gets no roll. A character with no schedule and a character on a sick day get no roll. The roll never goes into the map data. Edit the prompt in **Overridable LLM Prompts** › **Empty Schedule Slot (AI Roll)**.
* **Max Rolls per Time Slot (v1.0.55+, default 3):** When more characters reach an empty time slot, Mapr picks this many at random for a roll. The others stay where they are. Each roll of this day and block counts, also a roll that failed. `0` means no limit.

### Profile Schedule Tags (`## mapr:`, v1.0.31+)

Mapr reads schedule tags from a character's **own lorebook entry**, from a map data block, or from any other entry that names the character (see "Where a tag line can sit"). Write each tag on a NovelAI comment line, which starts with `##`. The story AI never reads a comment line, so the tags do not change the story. Dressr reads `## dressr:` lines in the same way, and each app reads only its own prefix.

```text
## mapr:likes=corner_cafe,central_park mapr:avoids_category=nightlife
## mapr:routine=strict mapr:weekend.wanderer mapr:evening.goes_to=nightlife
```

* One line can hold several tags. Separate them with spaces.
* Words are not case-sensitive. A value list uses commas, and `_` stands for a space.
* A place is a location ID or the exact location name: `likes=corner_cafe` and `likes=Corner_Cafe` both work.
* A person is a contact name, a first name or a lorebook ID.

#### Where a tag line can sit (v1.0.53+)

Mapr finds the character of a tag line with these rules, in this order:

1. **`mapr:for=Name` on the line.** The tags of the line are for this character, in any entry. A comma list names more characters: `mapr:for=Maya,Harper`. Use `_` for a space in a name: `mapr:for=Maya_Castellano`.
2. **Inside a `[CHARACTER]` section of a map data block.** The tags are for the character of this section. The section starts at the `[CHARACTER: name]` line and ends at the next `[CHARACTER]`, `[LOCATION]`, `[DISTRICT]` or `[WORLD]` line.
3. **Below a `mapr:for=` line.** A tag line with no `for=` takes the names of the last `mapr:for=` line above it in the same entry.
4. **An entry with one `[CHARACTER]` section.** A tag line anywhere in this entry is for this character, also above the section or below the block. The own entry of a contact is an exception: there, a tag line outside the section is for that contact.
5. **The character's own entry.** A tag line there is for this character, as before.

```text
## APP IGNORE
<<<MAPR_DATA>>>
[CHARACTER: Maya]
## mapr:likes=corner_cafe mapr:weekend.wanderer
[WEEKDAY]
morning: town_university | Morning classes

[CHARACTER: Harper]
## mapr:homebody mapr:avoids_category=nightlife
<<<END_MAPR_DATA>>>
## mapr:for=Lily mapr:early_bird
## mapr:for=Maya,Harper mapr:never=bars
```

* In a block with several characters, put the tag line **below** the `[CHARACTER: name]` line. A line above this line is a part of the section before it.
* When two places set the same tag for a character, the character's own entry wins. Place lists and people lists add up.
* A `mapr:for=` name that matches nobody gives no tags. Mapr writes this name to the script log.
* The entry can stay disabled. A disabled entry still counts.
* **Live Sync** keeps a `## mapr:` line when it writes a section again. The line then sits below the first line of the section.
* Each tag changes the random choices of Tier A and Tier B. The tags also go to the schedule LLM as hard rules, so a new ✨ schedule follows them too.
* Mapr rereads the tags at most once a minute. A block that already started keeps its choice, so a new tag shows from the next block.

#### Place tags

| Tag | Effect |
| --- | --- |
| `likes=...` | These places get three times the weight in detours and free time. A liked place joins the choices whatever its category. |
| `avoids=...` | These places get one-third of the weight. |
| `never=...` | Mapr never picks these places or categories for a detour or free time (`never=bars` works). A `never` place in the schedule itself is skipped, unless it is home, work or school. |
| `likes_category=...`, `avoids_category=...` | The same as `likes` and `avoids`, for a whole category. |
| `goes_to=...` | Adds a category to the detour choices. Detours use dining, shopping, recreation and outdoors by default. The age rules still keep non-adults out of private places, and characters under the drinking age out of places that serve alcohol. |

Categories: `home`, `work_school`, `dining`, `shopping`, `outdoors`, `recreation`, `nightlife`, `transit`, `off_map`, `private`. Short names also work, such as `bars`, `cafes`, `parks`, `shops` and `gym`.

#### Routine tags

| Tag | Effect |
| --- | --- |
| `routine=strict` (also `punctual`) | Every slot follows the schedule. Bad weather can still divert the character. |
| `routine=loose` (also `spontaneous`) | Each slot's chance drops to 70% of its value, so the character takes more detours. |
| `reliability=0.75` | Every slot uses this exact chance (`0`–`1`, or a percent such as `75`). |
| `workaholic` | Work and school slots always happen, and the character takes no personal days off. |

#### Day tags

| Tag | Effect |
| --- | --- |
| `sick_chance=5` (also `never_sick` for `0`) | The character's own sick-day chance, in percent. Without it, the **⚙️ Opts** setting applies. |
| `day_off_chance=10` | The character's own chance of a personal day off, in percent. |

#### Free-time tags

| Tag | Effect |
| --- | --- |
| `homebody` | A skipped slot sends the character home most of the time, and home slots almost never get skipped. |
| `wanderer` | A skipped slot sends the character to a public place most of the time, and home slots get skipped more often. |
| `stays_local` | Detours stay in the home district. When that district has no open place, they stay in the current district. No place there means no detour. |
| `roams` | Far places are as likely as near ones. |

#### People tags

| Tag | Effect |
| --- | --- |
| `follows=Mira` | Places where that person is get a large weight. |
| `avoids_person=Jonah` | Places where that person is get almost no weight. |
| `social=high` / `social=low` | Friends at a place pull twice as much, or half as much. |
| `loner` | People at a place push the character away instead of pulling them in. |

#### Weather and time tags

| Tag | Effect |
| --- | --- |
| `ignores_weather` | Bad weather does not divert this character from outdoor places. |
| `night_owl`, `early_bird`, `sleeps_in` | Schedule LLM only. Free time moves later or earlier, and `sleeps_in` keeps weekend mornings at home. |

Any other `mapr:` word goes to the schedule LLM as a hard rule in plain words.

#### Tags for some times only

Put a day type or a time block and a dot before a tag:

```text
## mapr:weekend.likes=central_park mapr:evening.goes_to=nightlife mapr:weekday.routine=strict
```

* Day types: `weekday`, `weekend`.
* Time blocks: the block names above, plus their short names (`dawn`, `lunch`, `after_school`, `late`).
* The most specific tag wins: a time block beats a day type, and a day type beats no prefix. Place and people lists add up instead.
* `homebody`/`wanderer`, `stays_local`/`roams` and `loner`/`social` are pairs. A more specific tag of a pair replaces the other one.

---

## 5. Complete Example Entry (*Is the Order a Rabbit?*)

```text
## APP IGNORE
<<<MAPR_DATA>>>
[WORLD]
name: Wooden-Framed Town

[DISTRICT: town_center]
name: Town Center
description: Cobblestone lanes, half-timbered cafes, and neighborhood shops.
color: #0ea5e9
bounds: 20, 22, 52, 46

[DISTRICT: school_hill]
name: School Hill
description: Tree-lined avenues leading up to the local schools and town university.
color: #8b5cf6
bounds: 54, 10, 40, 40

[LOCATION: rabbit_house]
name: Rabbit House
lorebook_entry: Rabbit House
district: town_center
category: dining
role: workplace
indoor: true
clothes_source: true
coords: 44, 42
hours: 7-21
outfit_hint: casual
description: A cozy European-style cafe by day and quiet bar by night, with upstairs living quarters.
prose: Rabbit House cafe in Town Center
residents: Chino Kafuu, Cocoa Hoto
workers: Chino Kafuu, Cocoa Hoto, Rize Tedeza
v5_base: half-timbered European cafe interior, warm oak counter, glass coffee syphons, checkered floor
v5_day: warm morning sunlight through leaded glass windows
v5_night: warm amber pendant lights, quiet evening bar counter

[SUBZONE: cafe_floor]
name: Cafe Floor
indoor: true
prose: the main cafe floor of Rabbit House
v5_tags: cafe seating area, wooden tables, porcelain coffee cups, chalkboard menu

[SUBZONE: upstairs_rooms]
name: Upstairs Rooms
indoor: true
prose: the upstairs living quarters at Rabbit House
v5_tags: cozy wooden bedroom interior, curtained dormer window, plush rabbit pillows

[UNIFORM: staff]
name: Rabbit House Uniform
mode: override
tier: everyday
v5_tags: black vest over white collared blouse, burgundy ribbon tie, black pleated skirt, white waist apron
prose: wearing the Rabbit House cafe uniform

[LOCATION: fleur_de_lapin]
name: Fleur de Lapin
district: town_center
category: dining
role: workplace
indoor: true
clothes_source: true
coords: 58, 48
hours: 9-20
outfit_hint: casual
description: A bright herbal tea cafe known for floral teas and delicate sweets.
prose: Fleur de Lapin tea shop in Town Center
v5_base: sunlit herbal tea shop interior, pastel floral wallpaper, glass teapot display, white bistro tables

[LOCATION: ama_usa_an]
name: Ama Usa An
district: town_center
category: dining
role: workplace
indoor: true
clothes_source: true
coords: 32, 52
hours: 10-20
outfit_hint: casual
description: A traditional Japanese-style sweets cafe serving wagashi and matcha.
prose: Ama Usa An in Town Center
v5_base: traditional Japanese wooden sweets cafe interior, shoji screens, tatami seating, matcha tea set

[SUBZONE: tea_room]
name: Tea Room
indoor: true
prose: the quiet tea room inside Ama Usa An
v5_tags: low wooden tea table, zabuton cushions, ceramic matcha bowls, hanging scroll

[LOCATION: local_middle_school]
name: Town Middle School
district: school_hill
category: work_school
role: school
indoor: true
clothes_source: false
coords: 66, 26
hours: 7-17
outfit_hint: office
description: A quiet local middle school overlooking the canal.
prose: Town Middle School on School Hill
students: Chino Kafuu
v5_base: sunlit Japanese middle school classroom, wooden desks, green chalkboard, tall corridor windows

[UNIFORM: students]
name: Middle School Uniform
mode: override
tier: everyday
v5_tags: navy blue sailor uniform, white collar with ribbon, pleated navy skirt, loafers
prose: wearing her middle school sailor uniform

[LOCATION: local_high_school]
name: Town High School
district: school_hill
category: work_school
role: school
indoor: true
clothes_source: false
coords: 78, 22
hours: 7-18
outfit_hint: office
description: A brick-and-timber high school with active afternoon clubs.
prose: Town High School on School Hill
students: Cocoa Hoto
v5_base: bright high school classroom interior, sunlit windows, wooden desks, courtyard view

[LOCATION: town_university]
name: Town University
district: school_hill
category: work_school
role: school
indoor: true
clothes_source: false
coords: 84, 38
hours: 7-22
outfit_hint: casual
description: A local university offering both daytime lectures and evening classes.
prose: Town University on School Hill
students: Rize Tedeza
v5_base: university lecture hall interior, tiered wooden desks, warm brick walls, tall arched windows

[CHARACTER: Chino Kafuu]
home: rabbit_house
school: local_middle_school
work: rabbit_house
lore_home_hint: Lives upstairs above Rabbit House
lore_work_school_hint: Attends middle school and helps run Rabbit House after school

[WEEKDAY]
early_morning: rabbit_house / upstairs_rooms | Getting ready for school | 0.95
morning: local_middle_school | Attending morning classes | 0.95
midday: local_middle_school | Having lunch with Maya and Megu | 0.9
afternoon: local_middle_school | Finishing afternoon classes | 0.95
late_afternoon: rabbit_house / cafe_floor | Brewing coffee and helping at the counter | 0.85 | fleur_de_lapin:Stopping by Fleur de Lapin with friends; ama_usa_an / tea_room:Having sweets with Chiya
evening: rabbit_house / upstairs_rooms | Doing homework and relaxing with Tippy | 0.85 | ama_usa_an:Visiting Chiya after dinner
night: rabbit_house / upstairs_rooms | Winding down in her room | 0.95
late_night: rabbit_house / upstairs_rooms | Sleeping | 0.98

[WEEKEND]
early_morning: rabbit_house / upstairs_rooms | Sleeping in a little | 0.9
morning: rabbit_house / cafe_floor | Opening the cafe and roasting beans | 0.85
midday: rabbit_house / cafe_floor | Serving lunch rush customers | 0.85
afternoon: rabbit_house / cafe_floor | Practicing latte art at the counter | 0.8 | fleur_de_lapin:Sampling herbal tea at Fleur de Lapin; ama_usa_an / tea_room:Relaxing with matcha and wagashi
late_afternoon: rabbit_house / cafe_floor | Wrapping up afternoon cafe orders | 0.8 | fleur_de_lapin:Chatting with Syaro
evening: rabbit_house / upstairs_rooms | Eating dinner upstairs | 0.9
night: rabbit_house / upstairs_rooms | Reading and solving puzzles | 0.95
late_night: rabbit_house / upstairs_rooms | Sleeping | 0.98

[CHARACTER: Cocoa Hoto]
home: rabbit_house
school: local_high_school
work: rabbit_house

[WEEKDAY]
early_morning: rabbit_house / upstairs_rooms | Waking up and getting dressed for school | 0.9
morning: local_high_school | Attending high school classes | 0.95
midday: local_high_school | Eating lunch with Chiya | 0.9
afternoon: local_high_school | Finishing afternoon classes | 0.95
late_afternoon: rabbit_house / cafe_floor | Working her after-school cafe shift | 0.8 | ama_usa_an / tea_room:Stopping by Ama Usa An with Chiya; fleur_de_lapin:Dropping in on Syaro
evening: rabbit_house / upstairs_rooms | Baking bread and chatting with Chino | 0.85
night: rabbit_house / upstairs_rooms | Winding down for bed | 0.9
late_night: rabbit_house / upstairs_rooms | Sleeping | 0.95

[CHARACTER: Rize Tedeza]
home: rabbit_house
work: rabbit_house
school: town_university
goes_to_school: true
night_classes: true

[WEEKDAY]
early_morning: rabbit_house / upstairs_rooms | Morning calisthenics and breakfast | 0.95
morning: rabbit_house / cafe_floor | Working the morning cafe shift | 0.95
midday: rabbit_house / cafe_floor | Handling the midday coffee rush | 0.9
afternoon: rabbit_house / cafe_floor | Managing cafe inventory and orders | 0.9
late_afternoon: rabbit_house / cafe_floor | Wrapping up end of shift before class | 0.85 | fleur_de_lapin:Grabbing a quick tea break with Syaro
evening: town_university | Attending evening university lectures | 0.95
night: rabbit_house / upstairs_rooms | Reviewing lecture notes | 0.9
late_night: rabbit_house / upstairs_rooms | Sleeping | 0.95
<<<END_MAPR_DATA>>>
```

---

## 6. Live Sync (v1.0.51+)

Turn on **Settings › Lorebook Map Data › Live Sync**, and Mapr writes each map change to the map data blocks of the Lorebook. NovelAI asks once for the permission **Modify Lorebook Entries**.

* **One section for each thing.** A thing is the `[WORLD]` name, a `[DISTRICT]`, a `[LOCATION]` with its rooms and uniforms, or a `[CHARACTER]` with its schedule. A thing stays in the entry that holds its section.
* **Only the changed section.** Mapr writes the section of a thing again when the thing changes in Mapr. All other sections, the comments above the first section, and the text outside the block stay as they are.
* **The form that Mapr writes.** A written section has the line order of **📤 Export Map Data**. Default values go (`size: medium`, a probability of `0.9`), and `hours: 24h` becomes `hours: 0-24`. `## mapr:` tag lines (v1.0.53+) stay.
* **Lines that stay (v1.0.58+).** A written section keeps the lines that the map cannot hold: comments, lines with a key that Mapr does not know, schedule lines, `home`, `work` and `school` with a place that is not on the map, a `[UNIFORM]` with `enabled: false`, and a `[UNIFORM_OVERRIDE]` for a name that is no contact.
* **New things.** With one map data entry, a new thing gets a section in this entry. With several map data entries, a new place or character gets a disabled entry of its own, `Mapr Data: <name>`, in the category that most map data entries use. With no map data entry, Mapr makes one entry for the whole map.
* **Removed things.** When you delete a place or a district in Mapr, its section leaves the Lorebook. An entry that held nothing else goes too. More than 3 removed places at once, and each removed character schedule, wait for your answer in **Settings** (**Remove from Lorebook** or **Keep in Lorebook**).
* **First pass.** When you turn Live Sync on, Mapr only records what the map holds, and it adds the things that the Lorebook does not have. After that, Mapr writes a section when its thing changes. **📝 Write the whole map to the Lorebook now** writes every section at once.
* **What Mapr leaves alone.** A section of a thing that is not on the map stays as it is (for example an adult place while adult content is off). So does a sub-section that names its own place or character, such as `[SUBZONE: place / room]` or `[WEEKDAY: name]`.
* **People.** A name in `residents`, `workers` or `students` that is no contact of the phone stays in the line.
* **Your own edits (v1.0.58+).** Mapr never writes over a section that you changed by hand and that Mapr did not read yet. It reads the section the next time you open Mapr. When you changed the same thing in Mapr too, you choose the right side in **Settings**. Only **📝 Write the whole map to the Lorebook now** replaces such a section.
* **🗑️ Clear All Map Data** turns Live Sync off, so the Lorebook keeps its map data.
