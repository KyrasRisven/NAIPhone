# Dressr Lorebook Data (`<<<DRESSR_DATA>>>`)

**Target:** Dressr 1.1.0+ (accessory slots: 1.17.0+, auto-match on by default: 1.18.0+).
Stores base wardrobes, saved outfits, sets, coverage/exposure overrides, and `## dressr:` clothing rules.

## Setup & Rules

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<DRESSR_DATA>>>` ... `<<<END_DRESSR_DATA>>>` (comments: `#` or `//`).
- Keys ignore case; spaces and `-` normalize to `_`. Booleans: `true|yes|y|on|1` / `false|no|n|off|0`.
- `tier: intimate`, `category: intimate`, and intimate slots (`intimate_top`, `intimate_bottom`, `lingerie`) are skipped unless both NAIPhone Adult Mode and Dressr's intimate tier toggle are on.
- Deprecated `[WISHLIST_ITEM]`/`[WISHLIST]`/`[WISH]` sections are skipped.

## Sections

### `[CHARACTER: Name]` *(aliases: `[CHAR]`, `[WARDROBE]`)*
- `name` *(aliases: `character`, `char`)* — contact display name.
- `lorebook_entry` *(aliases: `lorebook_id`, `lorebook_entry_id`, `character_id`, `char_id`, `id`)* — exact entry ID/title.
- `sticky_across_apps` *(alias: `sticky`)* — bool.
- `intimate_top_when_unknown` *(alias: `braless_when_unknown`)* — bool.

### `[BASE_ITEM: slot]` *(detached: `[BASE_ITEM: Character / slot]`)*
Also used by `[OUTFIT_ITEM: slot]` *(alias: `[PIECE: slot]`; detached: `[OUTFIT_ITEM: Outfit / slot]` or `[OUTFIT_ITEM: Character / Outfit / slot]`)*.
- `name` *(alias: `title`)*, `slot`, `tier` (`everyday`\|`dressy`\|`cosplay`\|`intimate`), `description` *(alias: `desc`)*.
- `v5_tags` *(aliases: `v5`, `tags`)*, `suppress` *(alias: `suppress_tags`)*, `prose` *(alias: `prose_summary`)*.
- `accessory_slot` — e.g. `head`, `hair`, `eyes`, `face`, `ears`, `neck`, `shoulders`, `chest`, `back`, `arms`, `wrist`, `hands`, `finger`, `waist`, `thigh`, `ankle`, `bag`, custom text, or `none` (wear alongside all others).
- `exposure` *(alias: `exposure_mode`)* — `not_exposing` | `exposes_upper` | `exposes_lower` | `exposes_both` | `custom` (omit for `auto`).
- `coverage` *(aliases: `zones`, `zone_coverage`)* — e.g. `chest=partial, nipples=covered, back=not_covered` (values: `covered`, `partial`, `sheer`, `intimate_only`, `exposed`, `not_covered`).
- `leaves_exposed` — comma list of zones treated as `not_covered`.
- `traits` *(alias: `trait_overrides`)* — comma list; `-` removes (e.g. `easy_lift, -sheer`). Known traits add/strip V5 words.

17 zones: `head_face`, `eyes`, `mouth`, `neck`, `shoulders`, `chest`, `nipples`, `back`, `midriff`, `arms`, `wrists_hands`, `hips_pelvis`, `groin`, `butt`, `thighs`, `lower_legs`, `feet`.

Shorthand `[BASE_OUTFIT]` *(aliases: `[BASE]`, `[BASE_OUTFIT: Character]`)* and lines inside `[OUTFIT]`:
`slot: Name | v5_tags | suppress_tags | prose_summary` (for accessories: `accessory (neck): Pearls | pearl necklace`).

### `[OUTFIT: Name]` *(alias: `[SAVED_OUTFIT]`; detached: `[OUTFIT: Character / Name]`)*
- `name` *(alias: `title`)*, `category` *(alias: `cat`)*, `description` *(alias: `desc`)*, `equipped` *(aliases: `active`, `default`)* (bool).
- `mode` *(aliases: `wear_mode`, `layer_mode`)* — `override` (default, replaces all) | `patch` (only listed slots).
- `keep` *(alias: `keep_slots`)* — slot list staying equipped (`keep: accessory` keeps all accessories).
- `kind` *(alias: `type`)* — `accessory_set` (accessories only) | `intimate_set` (`intimate_top`/`intimate_bottom`/`lingerie` only).
- `accessory_set`, `intimate_set` — saved set name or `random` (intimate requires Adult Mode + adult).
- `random` *(alias: `random_slots`)* — slot list picking random owned pieces.

## Enums & Mapr Auto-Match

- **Slots:** `full_body`, `overwear`, `top`, `bottom`, `socks`, `footwear`, `accessory` (multiple allowed, no cap), `intimate_top`, `intimate_bottom`, `lingerie`, `room_prop`.
- **Tiers:** `everyday`, `dressy`, `cosplay`, `intimate`.
- **Categories:** `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `uniform`, `intimate`.
- **First saved outfit per category is the default.** Mapr hints: `home` (day)→`loungewear`, `home` (22:00–06:59)/`sleep`→`sleepwear`, `work_school`/`work`/`school`→`office`, `dining`/`shopping`/`transit`→`casual`, `outdoors`/`rain`/`winter`→`seasonal`, `recreation`/`gym`→`activewear`, `pool`/`beach`→`pool`, `nightlife`/`party`/`date`→`formal`, `private`/`intimate`→`intimate`. Active Mapr uniforms (priority 75) beat Dressr outfits (priority 60).

## Inline Rules (`## dressr:` / `## dress:`)

Placed in the character's own lorebook entry and/or inside `[CHARACTER]` of `<<<DRESSR_DATA>>>` (both combine). Prefix `<category>.` limits a rule to outfit generation in that category (short names: `swim`=`pool`, `work`=`office`, `sleep`=`sleepwear`, `lounge`/`home`=`loungewear`, `gym`=`activewear`, `school`=`uniform`). Lists use commas, `_` for spaces.

| Group | Rules |
| --- | --- |
| **Underwear** | `no_bra` (`braless`), `no_panties` (`commando`), `no_underwear`, `always_bra`, `always_panties`, `always_underwear`, `never_thongs`, `never_lingerie` |
| **Garments** | `never_skirts`, `never_dresses`, `never_pants`, `never_jeans`, `never_shorts`, `never_hats`, `never_hoodies`, `never_crop_tops`, `never_sleeveless`, `never_short_skirts`, `never_ties`, `never_bikinis` (`always_one_piece`), `never_socks`, `never_stockings`, `always_skirts`, `always_pants`, `always_dresses` |
| **Shoes** | `never_heels`, `never_boots`, `never_sandals`, `always_heels`, `always_flats`, `always_boots`, `always_sneakers`, `barefoot_at_home` |
| **Materials** | `never_leather` (`vegan`), `never_fur`, `never_wool`, `never_silk`, `never_latex` |
| **Color/pattern** | `never_color=...`, `only_colors=...`, `never_prints`, `never_logos` |
| **Modesty** | `modest` (skips pool/sleep/intimate), `always_long_sleeves` (skips pool/sleep/intimate/activewear), `always_hijab`, `always_headscarf` (skips sleep/intimate) |
| **Sleep** *(adult only)* | `sleeps_nude` (`sleeps_naked`), `sleeps_underwear`, `sleeps_bottoms` (`sleeps_topless`, `sleeps_in_panties`), `sleeps_in=...` (prompt only) |
| **Style** *(prompt only)* | `style=...`, `presents=masculine\|feminine\|androgynous`, `colors=...`, or any custom `dressr:` word |

`always_` garment/shoe rules exempt `pool`, `sleepwear`, `intimate`, `activewear`. `never_`, material, and color rules apply everywhere. Signature permanent items (glasses, chokers, scars) belong in `activation_tags`, not Dressr rules.

## Example

```text
## APP IGNORE
<<<DRESSR_DATA>>>
[CHARACTER: Hannah]
lorebook_entry: char_hannah_01
sticky_across_apps: true
## dressr:no_bra dressr:pool.never_bikinis dressr:never_color=pink,yellow

[BASE_OUTFIT]
top: Cream Knit Sweater | cream ribbed knit sweater | | a cream knit sweater
bottom: Dark Denim Jeans | dark-wash denim jeans | | dark-wash jeans
footwear: Canvas Sneakers | white canvas sneakers | | white sneakers
accessory (neck): Silver Pendant | silver pendant necklace

[OUTFIT: Cozy Sunday Lounge]
category: loungewear
mode: override
[OUTFIT_ITEM: top]
name: Heather Hoodie
v5_tags: oversized heather grey pullover hoodie
prose: an oversized grey hoodie
[OUTFIT_ITEM: bottom]
name: Fleece Joggers
v5_tags: charcoal fleece jogger sweatpants
prose: charcoal joggers
<<<END_DRESSR_DATA>>>
```
