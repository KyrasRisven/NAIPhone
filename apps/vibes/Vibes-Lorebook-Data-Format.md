# Vibes Lorebook Data Format (`<<<VIBES_DATA>>>`)

Vibes will take its data from the lorebook, with no AI calls. There are two forms:

| Form | What it holds | Read by |
| --- | --- | --- |
| **Profile tags** (`## vibes:`) | The profile of one contact, in the lorebook entry of that contact. | Vibes 1.1.0 and newer |
| **Data block** (`<<<VIBES_DATA>>>`) | Settings, profiles, toys, programs and tip levels, in one entry. | Vibes 1.1.0 and newer |

> **Vibes 1.0.x reads neither form.** Until Vibes 1.1.0 is out, enter the profile on the **Profiles** screen and the toys on the **Devices** screen. You can write tags and blocks now, and Vibes 1.0.x ignores them. Both forms can still change before 1.1.0.

Vibes works only with known adults (18 or older). Tags and blocks do not change this check.

## 1. Profile tags

Write the tags in the lorebook entry of the contact, on lines that start with `##`:

```
## vibes:owns=egg,plug vibes:style=tease vibes:wear_attitude=enjoys
## vibes:public_play=thrill vibes:reaction=flustered
## vibes:limits=public_removal,pain vibes:note=loves_slow_escalations
```

Rules:

- NovelAI does not show a line that starts with `##` to the story AI.
- A line can hold more than one tag, with a space between them.
- A value has no spaces. Write `_` for a space, also in `limits` and `note`.
- Write a list with commas and no spaces: `egg,plug`.
- A change on the **Profiles** screen of Vibes wins over the tag.

## 2. Profile fields

The name is the same in a tag (`vibes:style=strict`) and in the data block (`style: strict`).

| Field | Values | Default | Use |
| --- | --- | --- | --- |
| `owns` | Toy types from section 3 | none | Vibes offers these toys on the **Devices** screen. When you choose a wearer, Vibes offers the toys of the wearer and the toys of your own character (1.2.0). It never puts them on by itself. |
| `style` | `tease`, `strict`, `playful`, `cruel`, `gentle` | `tease` | How the contact behaves with the remote |
| `wear_attitude` | `enjoys`, `neutral`, `shy`, `reluctant` | `neutral` | How the contact feels about a toy |
| `public_play` | `thrill`, `cautious`, `avoids` | `cautious` | How the contact feels about a toy in public |
| `reaction` | `quiet`, `flustered`, `composed`, `vocal` | `flustered` | How the contact shows it |
| `limits` | Up to 6 hard limits | none | The contact refuses a toy that matches a limit. |
| `note` | A short text, up to 120 characters | none | Goes into the story and chat context |

In `limits`, Vibes ignores the words `none`, `n/a` and `-`.

A limit can name a toy type or a zone from section 3, such as `plug` or `rear`.

## 3. Toy types and zones

| Type (`archetype`) | Zone (`zone`) | Noise (`noise_profile`) |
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

The zone and the noise are the defaults of the type. One character can wear 3 toys at most, and one toy in each zone.

## 4. Data block

### Setup

1. Make a new lorebook entry, such as "Vibes Data".
2. Set the entry to disabled, with no keys, so that the story AI does not read it.
3. Start the text with `## APP IGNORE`, so that NAIPhone and its apps do not read the entry as a character.
4. Put the data between `<<<VIBES_DATA>>>` and `<<<END_VIBES_DATA>>>`.

You save and load the block by hand, with buttons in the Vibes settings (1.1.0).

### Form

- A section starts with a header in square brackets, alone on its line. The first word is in capitals: `[PROFILE: Mira]`.
- A field is `key: value` on one line.
- A list has commas: `owns: egg, panty`. Values can have spaces here.
- `lorebook_id` finds the character first. When no contact has this ID, the name counts, in upper or lower case.
- `__PROTAGONIST__` is your own character. It keeps its meaning when you move the block to another story.

### `[SETTINGS]`

| Field | Values | Default |
| --- | --- | --- |
| `consent_check` | `true`, `false`: an adult contact accepts or refuses a toy | `true` |
| `battery_sim` | `true`, `false`: batteries run down with the phone clock | `true` |
| `overstim_guard` | `true`, `false`: the toy stops or softens after a climax (needs Pulse) | `true` |
| `overstim_hold_mode` | `stop`, `gentle_hold` (10%) | `stop` |
| `controller_ai_mode` | `off`, `manual`, `auto`: the AI controls the toy for a contact who holds the remote | `manual` |
| `allow_external_commands` | `true`, `false`: other apps can control toys. They can always stop one. | `true` |
| `panty_auto_unequip` | `true`, `false`: a `panty` toy comes off with the underwear | `false` |
| `visual_tags` | `true`, `false`: add subtle live-scene expression cue tags to generated images (API 1.13, `1.3.0+`) | `true` |
| `background_mischief` | `true`, `false`: let an adult contact holding your remote text you and turn the toy on during background ticks (`1.3.0+`) | `false` |
| `modal_auto_send_rp` | `true`, `false`: automatically send Quick Remote Modal setting changes to Messenger as roleplay narration (`1.3.1+`) | `false` |
| `story_context` | `true`, `false`: tell the story AI about worn toys (`1.6.0+`) | `true` |
| `chat_context` | `true`, `false`: tell chat replies about worn toys (`1.6.0+`) | `true` |
| `chat_status_bar_button` | `off`, `modal` (Quick Remote), `app`: the 📳 button in a Messenger chat (`1.6.0+`) | `off` |
| `integrations` | A list of the apps that Vibes works with: `pulse`, `dressr`, `mapr`, `streamr`, or `none` (`1.6.0+`) | all four |

A missing `story_context`, `chat_context`, `chat_status_bar_button` or `integrations` field changes nothing on Load.

### `[PROFILE: Name]`

The profile of a contact: `lorebook_id` and the fields of section 2.

### `[DEVICE: Name]`

One toy. The name of the toy is in the header, and it can have brackets (1.5.1).

- To add a toy by hand, leave out `device_id`. If you copy a section, delete its `device_id` line.
- Each section is one toy, also when two sections have the same name (1.5.1).
- When Load changes the wearer or the zone of a worn toy, the toy comes off (1.5.1). Equip it again in Vibes.

| Field | Values | Default |
| --- | --- | --- |
| `device_id` | The ID of the toy, which Save writes (1.5.1). Load finds the toy by this ID first. | none, Load finds the toy by its name and wearer, then by its name |
| `persona` | The player character whose remote has this toy | `__PROTAGONIST__` |
| `archetype` | A toy type from section 3 | `egg` |
| `zone` | A zone from section 3 | The zone of the type |
| `wearer_lorebook_id` | The character who wears it | Your character |
| `owner_lorebook_id` | The character who owns it, when another character wears it (1.2.0) | The wearer |
| `controller` | Who holds the remote: an ID, `__PROTAGONIST__`, or `stream` for the tips of a live stream | Your character |
| `knows_controller` | `true`, `false`: the wearer knows who holds the remote | `true` |
| `power_max` | `40` to `100` | `100` |
| `noise_profile` | `whisper`, `standard`, `loud` | The noise of the type |
| `battery_drain_per_hour` | `1` to `60` | `12` |
| `connection_mode` | `wifi` (any distance), `bluetooth` (same place, needs Mapr) | `wifi` |
| `edging_cap` | `true`, `false`: the toy keeps the wearer at the edge | `false`, and `true` for `chastity_vibe` |
| `push_through_refractory` | `true`, `false`: `overstim_guard` does not stop this toy | `false` |
| `hook_a_enabled` | `true`, `false`: the toy shows in the outfit. Only for `wand`, `chastity_vibe` and `plug`. | `false` |
| `keyholder_lorebook_id` | The character who locked the toy (1.2.2). Only this character or you can unlock it. | none, the toy is not locked |
| `chastity_lock_modifier` | `true`, `false`: Pulse gets the trait `orgasm_lock` while the toy is locked (1.2.2) | `false` |
| `controller_ai` | `off`, `manual`, `auto`: replaces `controller_ai_mode` for this toy (1.2.2) | The setting |
| `note` | A short text, up to 120 characters | none |

These fields connect two toys on two different adults:

| Field | Values | Default |
| --- | --- | --- |
| `sync_mode` | `none`, `mirror` (both toys run the same), `haptic_link` (one character also feels the other, needs Pulse) | `none` |
| `sync_with` | The name of the other toy | none |
| `sync_with_id` | The `device_id` of the other toy (1.5.1). It counts before the name. | none |
| `sync_strength` | `0.5` to `1.5` | `1.0` |
| `sync_anatomy_map` | `vague`, `converted`, `actual` | `converted` |
| `sync_climax_mode` | `edge_only`, `can_climax` | `edge_only` |

### `[PROGRAM: Name]`

A list of steps that runs with the phone clock.

| Field | Values |
| --- | --- |
| `program_id` | The ID of the program, which Save writes (1.5.1). Without it, Load finds the program by its name. |
| `repeat` | `true`, `false`: start again after the last step |
| `steps` | Steps with commas between them |

A step is `intensity pattern minutes`, such as `25 steady 8m`:

- The intensity is `0` to `100`. `0` is a pause.
- The minutes are whole, from `1m` to `120m`. Load skips a program with a wrong step and tells you (1.5.2).
- The pattern is `steady`, `pulse`, `wave`, `random`, `escalate` or `burst`.
- Add `edge_cap` to keep the wearer at the edge in this step. The other steps use the Edge Cap button of the toy (1.5.2).
- Add `stealth_cap` to keep the toy quiet in this step.

### `[TIP_TIERS]`

What a tip in a live stream does (needs Streamr). Each line is one level: `Name: lowest tip, intensity, pattern, minutes`.

### `[GOAL_BURST]`

What the toy does when the stream reaches its goal: `intensity`, `pattern` and `duration`.

### Example

```
## APP IGNORE
<<<VIBES_DATA>>>
[SETTINGS]
consent_check: true
battery_sim: true
overstim_guard: true
overstim_hold_mode: gentle_hold
controller_ai_mode: manual
allow_external_commands: true
panty_auto_unequip: false
story_context: true
chat_context: true
chat_status_bar_button: modal
integrations: pulse, dressr, mapr, streamr

[PROFILE: Mira]
lorebook_id: char_mira
owns: egg, panty
style: tease
wear_attitude: enjoys
public_play: thrill
reaction: flustered
limits: public_removal, pain
note: loves slow escalations and sudden pauses

[DEVICE: Rose Mini Egg]
persona: __PROTAGONIST__
archetype: egg
zone: internal
wearer_lorebook_id: char_mira
controller: __PROTAGONIST__
knows_controller: true
power_max: 100
noise_profile: whisper
battery_drain_per_hour: 12
connection_mode: wifi
edging_cap: true
push_through_refractory: false
hook_a_enabled: false
sync_mode: none
note: matte silicone remote egg

[DEVICE: Partner Ring]
persona: __PROTAGONIST__
archetype: ring
zone: external_groin
wearer_lorebook_id: __PROTAGONIST__
controller: __PROTAGONIST__
power_max: 100
noise_profile: standard
sync_mode: haptic_link
sync_with: Rose Mini Egg
sync_strength: 1.0
sync_anatomy_map: converted
sync_climax_mode: edge_only
note: linked haptic ring

[PROGRAM: Evening Tease]
repeat: false
steps: 25 steady 8m, 55 wave 10m, 80 pulse 5m edge_cap stealth_cap

[TIP_TIERS]
Small tip: 50, 45, pulse, 2m
Big tip: 250, 80, burst, 3m
Whale tip: 500, 95, burst, 4m

[GOAL_BURST]
intensity: 100
pattern: burst
duration: 5m
<<<END_VIBES_DATA>>>
```
