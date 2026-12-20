# Dressr Lorebook Data Format (`<<<DRESSR_DATA>>>`)

**Target Version:** NAIPhone ExtApp — Dressr `v1.1.0+`

The `<<<DRESSR_DATA>>>` system lets you store canonical **base outfits** and **saved situational outfits** directly inside your NovelAI Lorebook. Dressr parses these blocks deterministically with **0 AI calls**, while keeping them completely invisible to the story AI.

## 1. Quick Setup (AI-Invisible Storage)

1. Create a new Lorebook entry (for example, `Dressr Data — Cast`).
2. Set the entry to **Disabled** (`Enabled: Off`), leave **Activation Keys** empty, and keep **Force Activation: Off**.
3. Start the entry with `## APP IGNORE` and wrap your definitions inside `<<<DRESSR_DATA>>>` and `<<<END_DRESSR_DATA>>>`.

> **Tip:** You can also place `<<<DRESSR_DATA>>>` blocks inside individual character Lorebook entries. Dressr automatically strips `<<<DRESSR_DATA>>> ... <<<END_DRESSR_DATA>>>` before sending any Lorebook text to an LLM.

## 2. How Dressr Uses `<<<DRESSR_DATA>>>`

| Trigger | Behavior |
| ----- | ----- |
| **App Open (Auto-Parse)** | When **Auto-parse `<<<DRESSR_DATA>>>` on open** is enabled (default `On`), Dressr hashes all `<<<DRESSR_DATA>>>` blocks in the Lorebook. If the hash has changed since the last sync, it imports new items automatically with 0 AI calls. |
| **📦 Parse Dressr Data (No AI)** | Available in **👔 Outfits** and **⚙️ Opts**. Forces a full re-parse and updates existing matching base items and saved outfits. |
| **📤 Export Data** | Available in **👔 Outfits** and **⚙️ Opts**. Serializes either **All Characters** or the **Selected Character Only** into a ready-to-paste `<<<DRESSR_DATA>>>` block. |
| **Live Sync** | Toggle in **⚙️ Opts** (default `Off`, Dressr 1.10.0). Dressr writes each change of a base outfit or saved outfit to the character's section in the Lorebook, and only the sections that changed. A character with no section gets one in your Dressr Data entry, or a new disabled entry `Dressr Data: <name>` when the Lorebook has several Dressr Data entries or none. Live Sync leaves out `equipped: true` lines. When a character's closet is gone, **⚙️ Opts** asks before the section goes. **📝 Write all closets** rewrites every section in Dressr's form. |
| **📖 Base from Lore / Sync Base** | Checks `<<<DRESSR_DATA>>>` for the character's base items first (0 AI). Falls back to traditional AI extraction if none are found. |
| **Ignore `<<<DRESSR_DATA>>>`** | Toggle in **⚙️ Opts** (default `Off`). When enabled, suppresses auto-parse and forces **Base from Lore** to use traditional AI extraction. |
| **⚠️ Danger Zone — Purge All Dressr Data** | Collapsed at the bottom of **⚙️ Opts** (requires a second confirmation modal). Clears all outfits, closet items, wardrobes, and the stored `<<<DRESSR_DATA>>>` hash so you can cleanly re-parse from the Lorebook on demand. |

## 3. Syntax & Structure Rules

* **Comments:** Lines starting with `#` or `//` are ignored.
* **Section Headers:** Written in square brackets, e.g. `[CHARACTER: Alice]` or `[OUTFIT_ITEM: top]`.
* **Key-Value Pairs:** Written as `key: value`. Keys are case-insensitive and normalize spaces/hyphens to underscores (e.g. `v5_tags` and `v5-tags` are equivalent).
* **Booleans:** `true`, `yes`, `y`, `on`, `1` vs. `false`, `no`, `n`, `off`, `0`.
* **Adult / Intimate Gating:** Items with `tier: intimate`, intimate slots (`intimate_top`, `intimate_bottom`, `lingerie`), or `category: intimate` are skipped unless both **NAIPhone Adult Mode** and Dressr's **Enable Intimate / Lingerie tier** setting are turned on.

## 4. Reference: Sections & Fields

### `[CHARACTER: Name]`

*Aliases:* `[CHAR: Name]`, `[WARDROBE: Name]`

Opens a character scope. All subsequent `[BASE_ITEM]`, `[BASE_OUTFIT]`, and `[OUTFIT]` blocks belong to this character until the next `[CHARACTER]` header.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `character`, `char` | String | Character display name (matched against NAIPhone Contacts). |
| `lorebook_entry` | `lorebook_id`, `lorebook_entry_id`, `character_id`, `char_id`, `id` | String | Exact Lorebook entry ID or title for unambiguous matching. |
| `sticky_across_apps` | `sticky` | Bool | Sets whether this character's Dressr outfit persists across Camera, Messenger, Streamr, etc. |
| `intimate_top_when_unknown` | `braless_when_unknown` | Bool | For characters with unknown gender, controls whether an empty `intimate_top` emits `braless`. |

### `[BASE_ITEM: slot]`

*Detached form:* `[BASE_ITEM: Character / slot]`

Defines a single canonical base wardrobe piece (marked `isBaseItem: true`). If the character has no wearable items equipped yet, imported base items are equipped automatically.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `title` | String | Display name of the garment. |
| `slot` | — | Slot | Clothing slot (optional if specified in the header). |
| `tier` | — | Tier | `everyday`, `dressy`, `cosplay`, or `intimate` (defaults to `everyday`, or `intimate` for intimate slots). |
| `description` | `desc` | String | Short description of the piece. |
| `v5_tags` | `v5`, `tags` | String | Comma-separated NovelAI V5 clothing tags. |
| `suppress` | `suppress_tags` | String | Comma-separated base garment tags to suppress (auto-inferred by slot if omitted). |
| `prose` | `prose_summary` | String | Natural English phrase for story context (defaults to `name`). |
| `exposure` | `exposure_mode` | Exposure | How the piece shows the underwear: `not_exposing`, `exposes_upper`, `exposes_lower`, `exposes_both`, or `custom`. Leave it out for `auto` (Dressr reads the name and tags). Since Dressr 1.2.0. |
| `coverage` | `zones`, `zone_coverage` | Zone list | Fixes for single body zones, such as `chest=partial, nipples=covered, back=not_covered`. A value is `covered`, `partial`, `sheer`, `intimate_only`, `exposed`, or `not_covered` (the piece does not cover that zone). Since Dressr 1.2.0. |
| `leaves_exposed` | — | Zone list | Zones this piece does not cover, such as `back, butt`. The same as `zone=not_covered` in `coverage`. |
| `traits` | `trait_overrides` | Trait list | Garment traits to add or remove (`-` removes), such as `easy_lift, -sheer`. `-sheer` also stops the piece from reading as see-through. Since Dressr 1.2.0. Since 1.2.1, a known trait adds its image tag (`wet` adds `wet clothes`), and a removed one takes its words out of `v5_tags` (`-sheer` turns `sheer white blouse` into `white blouse`). |

The zones are `head_face`, `eyes`, `mouth`, `neck`, `shoulders`, `chest`, `nipples`, `back`, `midriff`, `arms`, `wrists_hands`, `hips_pelvis`, `groin`, `butt`, `thighs`, `lower_legs`, and `feet`. The player sets the same fixes in the item editor, under **🩱 Coverage & Exposure**. The export writes these lines only for pieces that have a fix.

```
[BASE_ITEM: top]
name: Fitted Sweater
v5_tags: fitted cream sweater, tight
exposure: not_exposing
```

#### Shorthand Alternative: `[BASE_OUTFIT]`

*Aliases:* `[BASE]`, `[BASE_OUTFIT: Character]`

Instead of separate `[BASE_ITEM]` blocks, you can list slots one per line using pipe-delimited shorthand:

```
slot: Name | v5_tags | suppress_tags | prose_summary
```

*(Only `Name` is required; `v5_tags`, `suppress_tags`, and `prose_summary` are optional.)*

### `[OUTFIT: Name]`

*Aliases:* `[SAVED_OUTFIT: Name]` | *Detached form:* `[OUTFIT: Character / Name]`

Defines a named outfit saved to the character's **👔 Outfits** tab. Matching an existing outfit name updates it when force-parsed.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `title` | String | Outfit title (optional if specified in the header). |
| `category` | `cat` | Category | Outfit category (see Section 5). Defaults to `casual`. |
| `description` | `desc` | String | Short description of the look. |
| `equipped` | `active`, `default` | Bool | If `true`, Dressr automatically equips this outfit after parsing. |
| `mode` | `wear_mode`, `layer_mode` | `override` \| `patch` | `override` (default) takes off everything worn first. `patch` changes only the slots this outfit lists, so underwear and other unlisted pieces stay on. |
| `keep` | `keep_slots` | Slot list | Slots whose worn pieces stay on when the outfit goes on, such as `keep: footwear, socks`. A piece of the outfit that would take a kept piece off stays off. `keep: accessory` keeps every worn accessory. |
| `kind` | `type` | `accessory_set` \| `intimate_set` | Makes this block a saved set instead of an outfit (Dressr 1.8.0). An accessory set holds only accessories, and an intimate set holds only `intimate_top`, `intimate_bottom` and `lingerie` pieces. Other pieces in the block are left out. Worn alone, a set replaces what is worn in its group and changes nothing else. |
| `accessory_set` | | Set name \| `random` | For an outfit: wear this saved accessory set, or a random one, in place of the outfit's own accessories. The set may come later in the data. |
| `intimate_set` | | Set name \| `random` | For an outfit: wear this saved intimate set (a matching bra and panties, say), or a random one, in place of the outfit's own intimate pieces. Needs Adult Content on and an adult character. Otherwise the outfit's own pieces apply. |
| `random` | `random_slots` | Slot list | Slots that get a random piece from the character's closet each time the outfit goes on, such as `random: top, accessory`. Borrowed pieces are never picked, and intimate pieces only with Adult Content on. `accessory` adds one accessory that is not on yet. |

An outfit piece in a `keep` or `random` slot stays in the outfit, but it is not worn. An outfit may have only `keep` and `random` lines and no pieces.

Inside an `[OUTFIT]` block, you can define its pieces either with **shorthand slot lines** (`top: Name | v5_tags | suppress | prose`) or with full **`[OUTFIT_ITEM: slot]`** sub-blocks.

### `[OUTFIT_ITEM: slot]`

*Aliases:* `[PIECE: slot]` | *Detached forms:* `[OUTFIT_ITEM: Outfit / slot]` or `[OUTFIT_ITEM: Character / Outfit / slot]`

Defines a single garment piece belonging to the current (or referenced) `[OUTFIT]`. Supports the same fields as `[BASE_ITEM]`: `name`, `slot`, `tier`, `description`, `v5_tags`, `suppress`, `prose`, `exposure`, `coverage`, `leaves_exposed`, and `traits`.

### `[WISHLIST_ITEM]` (removed)

Dressr 1.1.0 dropped wishlists and gifts; it only manages closets now. `[WISHLIST_ITEM]` / `[WISHLIST]` / `[WISH]` blocks in older data are skipped when parsing and no longer exported, so they can stay in the Lorebook or be deleted.

## 5. Valid Enumerations

* **Slots:** `full_body`, `overwear`, `top`, `bottom`, `socks`, `footwear`, `accessory`, `intimate_top`, `intimate_bottom`, `lingerie`, `room_prop`
* **Several accessories:** a character can wear several `accessory` pieces at once (since Dressr 1.4.0, with no limit since 1.16.0, before: 6). Give each accessory its own line in `[BASE_OUTFIT]` or `[OUTFIT]` (`accessory: Glasses | round glasses`, then `accessory: Necklace | silver necklace`), or its own `[BASE_ITEM: accessory]` or `[OUTFIT_ITEM: accessory]` block. Every other slot still holds one piece.
* **Accessory slots:** since Dressr 1.17.0, an accessory can name the place where it is worn. An accessory takes the place of a worn one with the same accessory slot. In a line, write it in parentheses: `accessory (neck): Pearls | pearl necklace`. In a `[BASE_ITEM: accessory]` or `[OUTFIT_ITEM: accessory]` block, add the line `accessory_slot: neck`. Known names are `head`, `hair`, `eyes`, `face`, `ears`, `neck`, `shoulders`, `chest`, `back`, `arms`, `wrist`, `hands`, `finger`, `waist`, `thigh`, `ankle` and `bag`. Any other short text also works, such as `left wrist`. Write `none` for an accessory that goes on next to all others. Without an accessory slot, Dressr chooses one by the name of a new piece, and a piece that it already has keeps its own.
* **Tiers:** `everyday`, `dressy`, `cosplay`, `intimate`
* **Outfit Categories:** `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `uniform`, `intimate`

## 6. Mapr Auto-Match Tips

With **Match outfits to the place** on in Dressr **⚙️ Opts** (default `On` since Dressr 1.18.0), Dressr listens for the outfit hint (`suggestedOutfitCategory`) that a location app such as Mapr sends on Hook D for the place of a character. A saved `[OUTFIT]` whose `category` matches the hint then goes on. Dressr picks one that the character did not wear lately, and changes nothing when the clothes already match. A location uniform or an outfit from another app stays on.

With **Generate a missing outfit with AI** on (Dressr 1.13.0, default `Off`), a character who arrives at a place whose category has no saved outfit gets one from ✨ Generate Outfit. The place name goes to the model as a note. One generation runs at a time. With Match outfits to the place on, the new outfit goes on if the character is still at a place of that category. Each new outfit uses one AI generation, and a failed one waits 30 minutes before the same character and category try again. A character in a uniform, or in an outfit from another app, gets no new outfit.

### Category Mapping Reference

| Mapr Venue / Hint (`outfit_hint`) | Matched Dressr `[OUTFIT]` `category` |
| ----- | ----- |
| `home` (daytime), `lounge` | `loungewear` |
| `home` (night, 22:00–06:59), `sleep`, `pajamas` | `sleepwear` |
| `work_school`, `work`, `business`, `school` | `office` |
| `dining`, `shopping`, `transit`, `casual` | `casual` |
| `outdoors`, `outdoor`, `winter`, `rain` | `seasonal` |
| `recreation`, `gym`, `athletic`, `sport` | `activewear` |
| `pool`, `beach`, `swim`, `swimwear` | `pool` |
| `nightlife`, `dressy`, `party`, `date` | `formal` |
| `private`, `intimate` *(requires Adult Mode + Intimate tier)* | `intimate` |

### Best Practices for Mapr + Dressr

* **Define one outfit per core category:** Giving each character a saved `[OUTFIT]` for `casual`, `loungewear`, `sleepwear`, and `office` covers the vast majority of daily Mapr schedule transitions automatically.
* **Order matters:** Dressr equips the **first** saved outfit matching the category. Place your preferred default outfit for a category above alternate looks of the same category in your `<<<DRESSR_DATA>>>` block.
* **Uniforms always win:** If a Mapr location has an active Staff, Student, or Everyone uniform (priority 75), Dressr will not override it on arrival. Once the character leaves and removes the uniform, Dressr's outfit layer (priority 60) resumes cleanly.
* **Pair with `<<<MAPR_DATA>>>`:** You can set `outfit_hint: pool` or `outfit_hint: activewear` on any `[LOCATION]` in `<<<MAPR_DATA>>>` to trigger a specific Dressr `[OUTFIT]` category on arrival.

## 7. Complete Example

```
## APP IGNORE
<<<DRESSR_DATA>>>
# Paste into a DISABLED Lorebook entry (Enabled: Off, no keys, Force Activation: Off)

[CHARACTER: Hannah]
lorebook_entry: char_hannah_01
sticky_across_apps: true

[BASE_ITEM: top]
name: Cream Knit Sweater
v5_tags: cream oversized ribbed knit sweater
prose: a cream knit sweater

[BASE_ITEM: bottom]
name: Dark Denim Jeans
v5_tags: dark-wash high-waisted denim jeans
prose: dark-wash denim jeans

[BASE_ITEM: footwear]
name: Canvas Sneakers
v5_tags: worn white canvas low-top sneakers
prose: white canvas sneakers

[OUTFIT: Cozy Sunday Lounge]
category: loungewear
description: Relaxed at-home outfit for rainy weekends.
equipped: true

[OUTFIT_ITEM: top]
name: Oversized Heather Hoodie
v5_tags: oversized heather grey cotton pullover hoodie
prose: an oversized grey hoodie

[OUTFIT_ITEM: bottom]
name: Soft Fleece Joggers
v5_tags: charcoal cuffed fleece jogger sweatpants
prose: charcoal fleece joggers

[OUTFIT_ITEM: socks]
name: Fuzzy Crew Socks
v5_tags: thick cream fuzzy knit crew socks
prose: thick fuzzy crew socks

<<<END_DRESSR_DATA>>>
```

## 8. Profile Dress Rules (`## dressr:`)

Dressr reads hard clothing rules from a character's **own lorebook entry** (the entry that the contact links to), and from the character's part of a `<<<DRESSR_DATA>>>` block in any entry (Dressr 1.11.0+, see "Rules in Dressr Data and in the Closet"). The rules of both places apply together. Write each rule on a NovelAI comment line, which starts with `##`. The story AI never reads a comment line, so the rules do not change the story.

```text
## dressr:no_bra dressr:never_skirts
## dressr:never_color=pink,yellow dressr:never_leather
## dressr:pool.never_bikinis dressr:office.always_skirts
```

* One line can hold several rules. Separate them with spaces.
* `dress:` works the same as `dressr:`.
* Words are not case-sensitive. A singular noun works too: `never_skirt` is `never_skirts`. For garments, `no_` is the same as `never_`: `no_skirts` is `never_skirts`.
* A value list uses commas, and `_` stands for a space: `never_color=hot_pink,lime_green`.

### What a rule does

Dressr follows the rules each time it generates pieces: ✨ Generate Outfit, Base from Lore, and the per-slot ✨ Gen. Pieces made earlier do not change.

1. Dressr sends every rule to the model as a hard rule.
2. Dressr checks the pieces that come back. A piece that breaks a known rule is taken out, and Dressr asks the model once more for that slot.
3. If the new piece still breaks a rule, Dressr uses a plain piece that keeps every rule.

Word checks look at each piece's name and tags. A piece with an unclear name can pass a check. So the model prompt does most of the work, and the code check catches the rest.

### Rules for one category

Put a category and a dot before a rule to limit it to ✨ Generate Outfit in that category:

```text
## dressr:pool.never_bikinis dressr:office.always_skirts dressr:casual.no_bra
```

* Categories: `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `uniform`, `intimate`.
* Short names also work: `swim` (pool), `work` (office), `sleep` (sleepwear), `lounge` and `home` (loungewear), `gym` (activewear), `school` (uniform).
* A rule with no category applies everywhere. Base from Lore and the per-slot ✨ Gen use only the rules with no category.

### Underwear rules

| Rule | Effect |
| --- | --- |
| `no_bra` (also `braless`) | Never a bra. `intimate_top` stays empty. A bikini top for swimming is allowed. |
| `no_panties` (also `commando`) | Never underwear bottoms. `intimate_bottom` stays empty. A bikini bottom is allowed. |
| `no_underwear` | Both of the above. |
| `always_bra`, `always_panties`, `always_underwear` | The piece is always made, even when the model wants to leave it out. A one-piece swimsuit or bodysuit still needs no underwear. |
| `never_thongs` | No thongs or G-strings. |
| `never_lingerie` | No teddies, garters, corsets, bustiers or babydolls. |

### Garment rules

| Rule | Effect |
| --- | --- |
| `never_skirts`, `never_dresses`, `never_pants`, `never_jeans`, `never_shorts`, `never_hats`, `never_hoodies` | No piece of that kind. |
| `never_crop_tops` | No crop tops or cropped pieces. |
| `never_sleeveless` | No sleeveless tops, tank tops, camisoles, tube tops or halters. |
| `never_short_skirts` | No mini skirts or short dresses. |
| `never_ties` | No neckties or bow ties. A hair tie is fine. |
| `never_bikinis` (also `always_one_piece`) | No bikinis or tankinis. A Pool outfit gets a one-piece swimsuit. "Bikini panties" as underwear are fine. |
| `never_socks` | The `socks` slot stays empty. |
| `never_stockings` | No stockings, tights, pantyhose, thigh-highs or fishnets. |
| `always_skirts` | The bottom is a skirt, or the outfit is a dress. |
| `always_pants` | The bottom is pants, jeans or leggings. |
| `always_dresses` | The outfit is one `full_body` dress. |

### Shoe rules

| Rule | Effect |
| --- | --- |
| `never_heels`, `never_boots`, `never_sandals` | No shoes of that kind. `never_sandals` also covers flip-flops and slides. |
| `always_heels`, `always_flats`, `always_boots` | Any shoes are of that kind. `always_flats` means any shoes but heels. |
| `always_sneakers` | Any shoes are sneakers. This rule also applies to Activewear outfits. |
| `barefoot_at_home` | Loungewear and Sleepwear outfits have no shoes, slippers or socks. |

### Material rules

| Rule | Effect |
| --- | --- |
| `never_leather` (also `vegan`) | No leather, suede or nubuck. Faux or vegan leather is fine. |
| `never_fur` | No real fur or shearling. Faux fur is fine. |
| `never_wool` | No wool, cashmere, merino, mohair, angora or tweed. |
| `never_silk`, `never_latex` | No piece of that material. |

### Color and pattern rules

| Rule | Effect |
| --- | --- |
| `never_color=pink,yellow` | No piece names these colors. |
| `only_colors=black,grey,purple` | Every color word on a piece must be on the list. `grey` also allows charcoal. A piece with no color word passes the code check, so the model gets this rule as well. |
| `never_prints` | Solid colors only: no florals, plaids, stripes, polka dots, camo or other patterns. |
| `never_logos` | No logos, graphic tees or band tees. |

### Modesty rules

| Rule | Effect |
| --- | --- |
| `modest` | No low necklines, cleavage, mini skirts, short shorts, or sheer, cropped, backless or cut-out pieces. |
| `always_long_sleeves` | The top or dress has long sleeves, or a long-sleeved layer goes in `overwear`. |
| `always_hijab`, `always_headscarf` | The `accessory` slot holds a hijab or a headscarf. |

* `modest` does not apply to Pool, Sleepwear and Intimate outfits.
* `always_long_sleeves` does not apply to Pool, Sleepwear, Intimate and Activewear outfits.
* `always_hijab` and `always_headscarf` apply to every outfit but Sleepwear and Intimate. A Pool outfit can use a `pool.` rule to change this.

### Sleep rules

These rules apply only to Sleepwear outfits, and only when adult content is on. With adult content off, Sleepwear outfits stay normal.

| Rule | Effect |
| --- | --- |
| `sleeps_nude` (also `sleeps_naked`) | Dressr makes no pieces. It saves one empty Sleepwear outfit, "Sleeps Nude", and wearing it takes everything off. |
| `sleeps_underwear` | The Sleepwear outfit is underwear only: a bra and underwear bottoms. |
| `sleeps_bottoms` (also `sleeps_topless`, `sleeps_in_panties`) | The Sleepwear outfit is one underwear bottom and nothing else. |
| `sleeps_in=oversized_tee` | The model gets this as a hard rule for Sleepwear outfits. No code check. |

* When a character has more than one sleep rule, `sleeps_nude` wins, then `sleeps_bottoms`.
* The underwear rules still apply. For example, `sleeps_underwear` with `no_bra` gives underwear bottoms only, and `sleeps_bottoms` with `no_panties` means nude.
* Mapr can put the "Sleeps Nude" outfit on at a bedroom, the same as any other Sleepwear outfit.

### Exemptions in short

The `always_` garment and shoe rules do not apply to Pool, Sleepwear, Intimate and Activewear outfits. The `never_` rules, the material rules and the color rules apply to every outfit.

### Style rules (passed to the model only)

| Rule | Effect |
| --- | --- |
| `style=dark_academia` | The model dresses the character in this style. |
| `presents=masculine` | The model dresses the character in a masculine (or `feminine`, `androgynous`) way. |
| `colors=black,navy` | The model prefers these colors. |

Any other `dressr:` word also goes to the model as a hard rule in plain words, with `_` read as a space. Dressr does not check these in code.

### Signature items belong in appearance tags

Do not use a rule for an item that a character always has, such as glasses, a choker, a scarf or a hair clip. Put the item in the character's appearance tags instead. Reasons:

* Appearance tags reach every image, even when the character wears an outfit made before the rule.
* Appearance tags stay when an outfit changes, so the item never comes off by mistake.

`always_hijab` and `always_headscarf` are the exception, because they change how the rest of the outfit looks and Dressr checks them in code. A character who keeps a head covering on in every scene can also have it in the appearance tags.

### Rules in Dressr Data and in the Closet

Dressr 1.11.0 also keeps rules of its own for each character. They apply on top of the rules in the character's own lorebook entry.

* In a `<<<DRESSR_DATA>>>` block, put the `## dressr:` lines in the character's part, after `[CHARACTER: Name]`. The import reads every such line of that character.
* In the Closet, open **📏 Dress Rules**, type the rules without the `dressr:` prefix (`no_bra never_skirts pool.never_bikinis`) and tap **💾 Save Rules**.
* Export and Live Sync write these rules as one `## dressr:` line under `[CHARACTER: Name]`.
* A character's part with no `## dressr:` lines keeps the rules that Dressr has. To remove every rule, clear the field in the Closet.
* **⚙️ Opts › 📏 Open Dress Rules** (Dressr 1.12.0) shows every rule of this page as a switch, a choice or a field, for the selected character. Pick **All outfits** or one outfit category at the top: a category's rules get that category's prefix, such as `pool.never_heels`. Words that the page has no control for go in **Other rules**. The page also lists the rules of the character's own lorebook entry, which you edit in that entry. The page writes aliases in their main form: `braless` becomes `no_bra`, and `no_underwear` becomes `no_bra` and `no_panties`.

```text
[CHARACTER: Ann]
lorebook_entry: ann
## dressr:no_bra dressr:pool.never_bikinis dressr:never_color=pink,yellow
```

### Other apps

The `## app:rule` form is open to other apps. An app reads only the lines that use its own prefix, so `## mapr:...` lines do not affect Dressr.
