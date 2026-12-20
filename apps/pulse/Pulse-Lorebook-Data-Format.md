# Pulse Lorebook Data Format (`<<<PULSE_DATA>>>`)

Pulse can take its profiles from the lorebook, with no AI calls. There are two forms:

| Form | What it holds | Read by |
| --- | --- | --- |
| **Profile tags** (`## pulse:`) | The profile of one contact, in the lorebook entry of that contact. | Pulse 1.0.0 and newer. Link tags need 1.1.0. |
| **Data block** (`<<<PULSE_DATA>>>`) | Settings, profiles, your character, pairs and links, in one entry. | Pulse 1.1.0 and newer |

Pulse works only with known adults (18 or older). Tags and blocks do not change this check.

## 1. Profile tags

Write the tags in the lorebook entry of the contact, on lines that start with `##`:

```
## pulse:dynamic=tease pulse:pacing=slow_burn pulse:poise=high pulse:voice=quiet
## pulse:sexting=flustered pulse:refractory=normal pulse:afterglow=cuddly
## pulse:drive=high pulse:focus=mid pulse:risk=high pulse:risk_thrill=false
## pulse:turn_ons=praise,eye_contact,neck_kisses pulse:erogenous=neck,ears
## pulse:turn_offs=rushing
```

Rules:

- A line can hold more than one tag, with a space between them.
- A value has no spaces. Write `_` for a space, also in `note`.
- Write a list with commas and no spaces: `neck,ears`.
- Pulse ignores a tag with an unknown name or value.
- When a tag comes twice, the last one counts.
- A change on the **Profiles** screen of Pulse wins over the tag.
- The tags are for contacts. Set your own character on the **Body** screen.

### Link tag (Pulse 1.1.0 and newer)

A link tag makes a shared sensation link from the entry of a contact. Write each link on its own line, up to 4 in one entry:

```
## pulse:link=player,two_way,equal,phantom_touch,edge_only
## pulse:link=Nyx,out,0.5,vague_arousal,can_climax,scope=custom,zones=neck+ears,delay=10m
```

The values have this order, with a comma between them and no spaces:

1. The other character: `player` for your own character, a lorebook ID, or a first name that only one contact has.
2. The direction: `out` or `one_way` (from this contact to the other), `in` (from the other to this contact), or `two_way`.
3. `strength`, `feel` and `climax_mode`, with the values of `[LINK]` in section 4. You can leave them out from the end.
4. More settings as `key=value`, after the first five values: `transfer`, `scope`, `zones` (with `+` between the zones), `anatomy`, `bleed`, `polarity`, `resonance`, `when`, `delay` and `knows`. They are the fields `transfer` to `knows_source` of `[LINK]`.

Pulse reads a link tag one time. To change the link later, remove it on the **Links** screen and make a new one there, or load a data block. A link that you removed in Pulse does not come back from its tag.

## 2. Profile fields

The name is the same in a tag (`pulse:pacing=eager`) and in the data block (`pacing: eager`).

| Field | Values | Default |
| --- | --- | --- |
| `body` | `penis`, `vulva`, `both` | not set |
| `dynamic` | `lead`, `responsive`, `switch`, `brat`, `shy`, `tease` | `responsive` |
| `pacing` | `glacier`, `slow_burn`, `steady`, `eager`, `instant` | `steady` |
| `poise` | `low`, `mid`, `high` | `mid` |
| `voice` | `quiet`, `expressive`, `talkative`, `blunt` | `expressive` |
| `sexting` | `teasing`, `explicit`, `flustered`, `visual`, `reluctant` | `teasing` |
| `refractory` | `none`, `short`, `normal`, `long`, `sensitive`, `cascade` | `normal` |
| `stamina` | `low`, `normal`, `high`, `endless` | `normal` |
| `drive` | `none`, `low`, `mid`, `high`, `extreme` | `mid` |
| `focus` | `immune`, `low`, `mid`, `high`: how easily distraction slows them | `mid` |
| `risk` | `immune`, `low`, `mid`, `high`: how strongly the risk of being seen slows them | `mid` |
| `traits` | Up to 6 trait names (section 3) | none |
| `note` | A short text, up to 160 characters | none |
| `risk_thrill` | `true`, `false`: risk slows them less | `false` |
| `vocab` | `inherit`, `sensual`, `natural`, `crude`. `inherit` takes the value of the Pulse settings. | `inherit` |
| `toy_response` | `weak`, `normal`, `strong`, `overwhelming` | `normal` |
| `afterglow` | `cuddly`, `playful`, `quiet`, `embarrassed`, `hungry` | `cuddly` |
| `turn_ons` | Up to 6 terms | none |
| `erogenous` | Up to 5 body zones | none |
| `turn_offs` | Up to 6 terms | none |
| `limits` | Up to 6 hard limits. Leave the tag out when there are none. | none |

In `turn_ons`, `erogenous`, `turn_offs` and `limits`, Pulse ignores the words `none`, `n/a` and `-`. In the block, the terms of a list can have spaces.

## 3. Traits

Traits are for fantasy characters. Without this field, a character has no traits.

| Trait | Effect |
| --- | --- |
| `orgasm_lock` | Arousal stops at 94, and no climax is possible. |
| `no_pleasure` | Excitation, arousal and sensitivity stay at 0. |
| `numbed` | Sensitivity rises half as fast, and arousal stops at 45. |
| `hypersensitive` | Sensitivity does not go below 60, and overstimulation comes sooner. |
| `pain_to_pleasure` | Rough play raises the drive, not the focus brake. |
| `heat_cycle` | Arousal does not go below 45, excitation does not go below 50, and poise is 20 lower. |
| `energy_drain` | A climax gives 15 stamina back. |
| `pheromone_aura` | Other adults in the same scene feel more drive and less focus brake. |
| `touch_starved` | Light touch gives three times the drive, and the afterglow lasts twice as long. |
| `voice_trigger` | A word from `turn_ons` gives a strong drive, and composure falls. |
| `mind_fog` | At high arousal, composure falls 1.5 times as fast. |
| `quick_peak` | A climax comes sooner, at 88. |
| `hard_to_peak` | A climax needs a sensitivity of 75 or more and low brakes. |
| `edge_addict` | Time at the edge raises sensitivity and lowers the focus brake. |
| `post_peak_collapse` | A climax takes more stamina, and composure falls sharply. |
| `fabric_sensitive` | Clothes give a small drive on active turns. |
| `visible_tell` | The signs show early. The risk brake is 15 higher when the place is not private. |
| `remote_sensitive` | Sexting and remote touch count 1.25 times. |
| `no_pain_brake` | Rough play does not raise the focus brake. |

Some traits do not fit together. The **Profiles** screen shows a warning, and the first one wins:

- `no_pleasure` over the traits that raise pleasure
- `orgasm_lock` over `quick_peak` and `refractory=cascade`
- `numbed` over `hypersensitive`
- `hard_to_peak` over `quick_peak`
- `pain_to_pleasure` over `no_pain_brake`

## 4. Data block (Pulse 1.1.0 and newer)

### Setup

1. Make a new lorebook entry, such as "Pulse Data".
2. Set the entry to disabled, with no keys, so that the story AI does not read it.
3. Start the text with `## APP IGNORE`, so that NAIPhone and its apps do not read the entry as a character.
4. Put the data between `<<<PULSE_DATA>>>` and `<<<END_PULSE_DATA>>>`.

The Pulse settings have a button to save and a button to load:

- **Save** writes all data into the first entry that holds a block. It replaces the block and keeps the other text of the entry. With no such entry, Pulse makes a disabled one with the name "Pulse Data". NovelAI asks you for permission the first time.
- **Load** reads one block from each lorebook entry. It changes only the fields that the block names, and it deletes nothing.

### Form

- A section starts with a header in square brackets, alone on its line. The first word is in capitals: `[PROFILE: Nyx]`.
- A field is `key: value` on one line, with no spaces before the key.
- A list has commas: `traits: energy_drain, pheromone_aura`. Values can have spaces here.
- `lorebook_id` finds the character first. When no contact has this ID, the name in the header counts. The name must be the full display name. Leave `lorebook_id` out when you write a block by hand.

### `[SETTINGS]`

| Field | Values |
| --- | --- |
| `vocab` | `sensual`, `natural`, `crude` |
| `speed` | A number from `0.5` to `2.0` |
| `static_profile_timing` | `when_heated`, `always` |
| `analyzer` | `off`, `heated`, `always` |
| `visual_tags` | `true`, `false` |
| `background_check_ins` | `true`, `false` |

### `[PROFILE: Name]`

The profile of a contact. Section 2 shows the fields. A value from the block counts as a change in Pulse, so it wins over a tag.

### `[PERSONA: Name]`

Your own character, with the values of section 2: `body`, `pacing`, `poise`, `drive`, `focus`, `risk`, `risk_thrill`, `toy_response`, `refractory`, `stamina`, `traits` and `note`.

### `[PAIR: Contact | Your character]`

| Field | Values |
| --- | --- |
| `familiarity` | `0` to `100` |
| `tension` | `0` to `100` |
| `learned` | Up to 8 short notes. Write each note on its own line below `learned:`, with two spaces before it. |

### `[LINK: From -> To]`

A shared sensation link: what the first character feels also reaches the second one. Both must be known adults.

| Field | Values | Default |
| --- | --- | --- |
| `direction` | `one_way`, `two_way` | `one_way` |
| `transfer` | `mirror`, `steal`, `split` | `mirror` |
| `strength` | `dulled`, `equal`, `amplified`, or a number from `0.25` to `2.0` | `equal` |
| `feel` | `phantom_touch`, `vague_arousal` | `vague_arousal` |
| `scope` | `full_body`, `erogenous_only`, `genitals_only`, `custom` | `full_body` |
| `zones` | Up to 5 body zones, for `scope: custom` | none |
| `climax_mode` | `edge_only`, `can_climax`, `force_sync`, `mutual_lock` | `edge_only` |
| `anatomy_map` | `vague`, `converted`, `actual` | `vague` |
| `bleed` | `physical_only`, `mood_bleed`, `thought_flash` | `physical_only` |
| `polarity` | `normal`, `pain_to_pleasure`, `pleasure_to_ache` | `normal` |
| `resonance` | `true`, `false` | `false` |
| `active_when` | `always`, `same_place`, `high_only` | `always` |
| `delay` | `instant`, `next_turn`, or minutes from `1m` to `720m` | `instant` |
| `knows_source` | `true`, `false`: they know where the feeling comes from | `true` |
| `note` | A short text, up to 120 characters | none |

`from_id` and `to_id` are the lorebook IDs of the two characters. **Save** writes them. Leave them out when you write a link by hand.

A link with the same two characters and the same direction as an existing link changes that link. It does not make a second one.

### Example

```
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
note: skin warms and glows faintly near the peak

[PERSONA: Alex]
body: penis
refractory: short
stamina: high
traits: remote_sensitive

[PAIR: Nyx | Alex]
familiarity: 65
tension: 40
learned:
  loses poise when the neck is kissed

[LINK: Alex -> Nyx]
direction: two_way
strength: amplified
feel: phantom_touch
scope: erogenous_only
climax_mode: mutual_lock
anatomy_map: converted
bleed: mood_bleed
resonance: true
note: linked twin rings
<<<END_PULSE_DATA>>>
```
