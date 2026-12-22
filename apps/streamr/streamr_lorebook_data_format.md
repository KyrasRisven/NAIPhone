# Streamr Lorebook Data (`<<<STREAMR_DATA>>>`)

**Target:** Streamr 1.43.0+.
Stores channel symbols, viewer rosters, running gags, and `## streamr:` behavior/VTuber tags.

## Setup & Data Block Form

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<STREAMR_DATA>>>` ... `<<<END_STREAMR_DATA>>>` (comments: `#`).
- Section: `[CHANNEL: Name]` *(aliases: `[CHARACTER]`, `[STREAMER]`)* — entry name, unique first name, entry ID, or `__PROTAGONIST__` for main persona.
- `symbols: a | b | c` — 3 channel symbols.
- `viewer: @handle | tier | badge | symbol_num | persona | typing_style` (max 30). `tier`: `power`\|`regular`. `badge`: `mod`\|`vip`\|`sub`\|`none`. `symbol_num`: `1`\|`2`\|`3`\|`-`.
- `gag: text (<=90 chars) | keywords | origin | [pinned]` (max 8).
- Avoid `|` inside fields (replaced with space on write). Omitting all `viewer:` lines keeps existing roster; same for `gag:`.

## Inline Tags (`## streamr:`)

Two mixable forms on `##` lines: `## streamr:never_lewd streamr:schedule=evening,night` or `## streamr: never_lewd schedule=evening,night`.
- Flags accept bare name or `=true|=yes|=false|=no`.
- Values with spaces use quotes (`greeting="hi chat!"`) or underscores (`games=stardew_valley`; `_` becomes space outside quotes).
- Precedence across entries: 1) character's own entry, 2) `[CHANNEL]` section, 3) separate entry using `for=Name1,Name2`.
- Scopes (`<scope>.<tag>`, later wins): `weekday.`/`weekend.` → `morning.`(5–11)/`afternoon.`(12–16)/`evening.`(17–21)/`night.`(22–4) → planned style → stream type (`chatting.`, `gaming.`, `irl.`, `asmr.`, `cosplay.`, `fitness.`, `story.`, `lewd.`, `location.`, `clothing.`, `private.`, `vip.`) → `bg.` → `guest.`.

| Group | Tags & Values |
| --- | --- |
| **1. Going live** | `never_streams` (flag, code), `never_background` (flag, code), `bg_chance` (`never`\|`low`\|`normal`\|`high`\|`0–100`), `schedule` (`morning,afternoon,evening,night`), `days` (`weekday,weekend,mon–sun`), `declines` (`rarely`\|`sometimes`\|`often`), `declines_when` (list), `streams_from` (`home_only`\|`home`\|`anywhere`\|place words), `never_streams_from` (place words\|`home`). |
| **2. Type & content** | `styles`, `never_styles` (stream types; `custom` blocks both custom types), `favorite_style`, `games`, `topics`, `avoid_topics`, `stage_persona`, `title_style`, `greeting`, `signoff`, `catchphrase`, `language`. |
| **3. Limits** | `max_spiciness` (`1–5`, <4 blocks Lewd), `min_spiciness` (`1–5`, needs adult content), `never_lewd` (flag, caps spice <=2), `lewd_private_only` (flag, public <=3), `never_undresses` (flag), `never_shows_face` (flag), `hard_limits` (list). Spiciness >2 requires known age >=18. |
| **4. Length** | `duration` (`min` or `min-max`, `5–720`), `overstays` (`never`\|`sometimes`\|`often`), `early_end` (`never`\|`pressing_only`\|`easily`), `ends_on_harassment` (flag). |
| **5. Guests** | Guest entry: `joins_streams` (`always`\|`often`\|`sometimes`\|`never`), `guest_stays` (`short`\|`normal`\|`long`), `noise` (text). Streamer entry: `invites_guests` (`open`\|`picky`\|`never`), `wants_from_guests` (list: `humor`, `banter`, `chemistry`, `intimacy`, `encounter`, `showing_off`, `support`, `collab`, `drama`, `teaching`, `background`), `affection_focus` (`player`\|`chat`\|`guest`), `max_guests` (`0–3`), `streams_with` (names), `never_streams_with` (names). `encounter` & `affection_focus` require adult content on, spiciness >=4, and known age >=18 for all involved (+ player if `affection_focus=player`). |
| **6. Audience & chat** | `audience` (`tiny` 5–40 \| `small` 40–250 \| `medium` 250–1500 \| `large` 1500–9000 \| `huge` 9000–60000 \| `min-max`), `fanbase` (text), `chat_mood` (`wholesome`\|`supportive`\|`chaotic`\|`toxic`\|`thirsty`), `mods` (`strict`\|`normal`\|`lax`), `crowd_tips` (`low` 40% \| `normal` \| `high` 200%), `handle` (text), `sub_emojis` (up to 3 emojis). |
| **7. Camera & setup** | `camera` (`webcam`\|`phone`), `phone_hold` (`carrying`\|`set_down`), `aspect` (`16:9`\|`9:16`\|`1:1`), `setup` (image tags), `room` (home background image tags). |
| **8. Polls, goals, Hex** | `polls` / `goals` (`never`\|`rare`\|`normal`\|`often`), `goal_ideas` (list), `hex_reaction` (`hides`\|`panics`\|`embraces`\|`plays_along`). |
| **9. VTuber** | `vtuber` (`full`\|`hybrid`), `vtuber_name` (text), `avatar` (image tags), `avatar_style` (`live2d`\|`3d`\|`pngtuber`), `avatar_outfits` (list, first is default), `avatar_lore` (text), `face_reveal` (`never`\|`teased`\|`planned`), `hand_cam` (flag). Works with `guest.` scope too. |

Full behavioral notes: [streamr_lorebook_tags.md](streamr_lorebook_tags.md).

## Example

```text
## APP IGNORE
<<<STREAMR_DATA>>>
[CHANNEL: Chloe Park]
## streamr: schedule=evening,night games=stardew_valley audience=small never_lewd
## streamr: chat_mood=wholesome mods=normal greeting="hi chat!"
symbols: 💖 | ⭐ | 🌙
viewer: @pixel_panda | power | mod | 1 | Loves cozy games and dares Chloe to play horror. | lowercase, emojis
viewer: @quietfox | regular | none | - | Shy lurker who types once an hour. | short lines
gag: Chat calls the cat "the manager" | cat, pet | Stream #3 | pinned
<<<END_STREAMR_DATA>>>
```
