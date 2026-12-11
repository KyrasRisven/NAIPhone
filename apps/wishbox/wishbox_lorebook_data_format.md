# WishBox Lorebook Data Format (`<<<WISHBOX_DATA>>>`)

**Target Version:** NAIPhone ExtApp — WishBox `v1.0.14+`

The `<<<WISHBOX_DATA>>>` system lets you store canonical **base outfits**, **saved situational outfits**, and **default wishlists** directly inside your NovelAI Lorebook. WishBox parses these blocks deterministically with **0 AI calls**, while keeping them completely invisible to the story AI.

## 1. Quick Setup (AI-Invisible Storage)

1. Create a new Lorebook entry (for example, `WishBox Data — Cast`).
2. Set the entry to **Disabled** (`Enabled: Off`), leave **Activation Keys** empty, and keep **Force Activation: Off**.
3. Start the entry with `## APP IGNORE` and wrap your definitions inside `<<<WISHBOX_DATA>>>` and `<<<END_WISHBOX_DATA>>>`.

> **Tip:** You can also place `<<<WISHBOX_DATA>>>` blocks inside individual character Lorebook entries. WishBox automatically strips `<<<WISHBOX_DATA>>> ... <<<END_WISHBOX_DATA>>>` before sending any Lorebook text to an LLM.

## 2. How WishBox Uses `<<<WISHBOX_DATA>>>`

| Trigger | Behavior |
| ----- | ----- |
| **App Open (Auto-Parse)** | When **Auto-parse `<<<WISHBOX_DATA>>>` on open** is enabled (default `On`), WishBox hashes all `<<<WISHBOX_DATA>>>` blocks in the Lorebook. If the hash has changed since the last sync, it imports new items automatically with 0 AI calls. |
| **📦 Parse WishBox Data (No AI)** | Available in **🛍️ Lists**, **👔 Outfits**, and **⚙️ Opts**. Forces a full re-parse and updates existing matching base items and saved outfits. |
| **📤 Export Data** | Available in **🛍️ Lists**, **👔 Outfits**, and **⚙️ Opts**. Serializes either **All Characters** or the **Selected Character Only** into a ready-to-paste `<<<WISHBOX_DATA>>>` block. |
| **📖 Base from Lore / Sync Base** | Checks `<<<WISHBOX_DATA>>>` for the character's base items first (0 AI). Falls back to traditional AI extraction if none are found. |
| **✨ Generate Wishlist** | Checks `<<<WISHBOX_DATA>>>` for unadded default wishlist items first (0 AI). Falls back to AI curation once all defined wishlist items are already present (or if none exist). |
| **Ignore `<<<WISHBOX_DATA>>>`** | Toggle in **⚙️ Opts** (default `Off`). When enabled, suppresses auto-parse and forces **Base from Lore** and **Generate Wishlist** to use traditional AI generations. |
| **⚠️ Danger Zone — Purge All WishBox Data** | Collapsed at the bottom of **⚙️ Opts** (requires a second confirmation modal). Clears all outfits, items, wishlists, wardrobes, shipments, and the stored `<<<WISHBOX_DATA>>>` hash so you can cleanly re-parse from the Lorebook on demand. |

## 3. Syntax & Structure Rules

* **Comments:** Lines starting with `#` or `//` are ignored.
* **Section Headers:** Written in square brackets, e.g. `[CHARACTER: Alice]` or `[OUTFIT_ITEM: top]`.
* **Key-Value Pairs:** Written as `key: value`. Keys are case-insensitive and normalize spaces/hyphens to underscores (e.g. `v5_tags` and `v5-tags` are equivalent).
* **Booleans:** `true`, `yes`, `y`, `on`, `1` vs. `false`, `no`, `n`, `off`, `0`.
* **Adult / Intimate Gating:** Items with `tier: intimate`, intimate slots (`intimate_top`, `intimate_bottom`, `lingerie`), or `category: intimate` are skipped unless both **NAIPhone Adult Mode** and WishBox's **Enable Intimate / Lingerie tier** setting are turned on.

## 4. Reference: Sections & Fields

### `[CHARACTER: Name]`

*Aliases:* `[CHAR: Name]`, `[WARDROBE: Name]`

Opens a character scope. All subsequent `[BASE_ITEM]`, `[BASE_OUTFIT]`, `[OUTFIT]`, and `[WISHLIST_ITEM]` blocks belong to this character until the next `[CHARACTER]` header.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `character`, `char` | String | Character display name (matched against NAIPhone Contacts). |
| `lorebook_entry` | `lorebook_id`, `lorebook_entry_id`, `character_id`, `char_id`, `id` | String | Exact Lorebook entry ID or title for unambiguous matching. |
| `sticky_across_apps` | `sticky` | Bool | Sets whether this character's WishBox outfit persists across Camera, Messenger, Streamr, etc. |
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
| `equipped` | `active`, `default` | Bool | If `true`, WishBox automatically equips this outfit after parsing. |

Inside an `[OUTFIT]` block, you can define its pieces either with **shorthand slot lines** (`top: Name | v5_tags | suppress | prose`) or with full **`[OUTFIT_ITEM: slot]`** sub-blocks.

### `[OUTFIT_ITEM: slot]`

*Aliases:* `[PIECE: slot]` | *Detached forms:* `[OUTFIT_ITEM: Outfit / slot]` or `[OUTFIT_ITEM: Character / Outfit / slot]`

Defines a single garment piece belonging to the current (or referenced) `[OUTFIT]`. Supports the same fields as `[BASE_ITEM]`: `name`, `slot`, `tier`, `description`, `v5_tags`, `suppress`, and `prose`.

### `[WISHLIST_ITEM]`

*Aliases:* `[WISHLIST]`, `[WISH]` | *Detached form:* `[WISHLIST_ITEM: Character]`

Defines a default wishlist item for the character. Deduplicated automatically by `name + slot` so re-parsing never creates duplicates.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `title` | String | Item name (required). |
| `slot` | — | Slot | Clothing slot or `room_prop` (defaults to `accessory`). |
| `tier` | — | Tier | `everyday`, `dressy`, `cosplay`, or `intimate`. |
| `price` | `price_credits`, `credits`, `cost` | Number | Price in Clickr credits (`0–5000`; defaults to the tier's default price). |
| `description` | `desc` | String | 1–2 sentence description shown on the wishlist card. |
| `v5_tags` | `v5`, `tags` | String | Comma-separated NovelAI V5 tags. |
| `suppress` | `suppress_tags` | String | Comma-separated conflicting base tags. |
| `prose` | `prose_summary` | String | Natural English phrase for story context. |

## 5. Valid Enumerations

* **Slots:** `full_body`, `overwear`, `top`, `bottom`, `socks`, `footwear`, `accessory`, `intimate_top`, `intimate_bottom`, `lingerie`, `room_prop`
* **Tiers:** `everyday`, `dressy`, `cosplay`, `intimate`
* **Outfit Categories:** `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `intimate`

## 6. Mapr Auto-Match Tips

When **Auto-equip matching Saved Outfit on Mapr location arrival** is enabled in WishBox **⚙️ Opts**, WishBox listens for Mapr's Hook D `suggestedOutfitCategory` whenever a character arrives at a location and automatically equips their first saved `[OUTFIT]` whose `category` matches (as long as no higher-priority Mapr location uniform is active).

### Category Mapping Reference

| Mapr Venue / Hint (`outfit_hint`) | Matched WishBox `[OUTFIT]` `category` |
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

### Best Practices for Mapr + WishBox

* **Define one outfit per core category:** Giving each character a saved `[OUTFIT]` for `casual`, `loungewear`, `sleepwear`, and `office` covers the vast majority of daily Mapr schedule transitions automatically.
* **Order matters:** WishBox equips the **first** saved outfit matching the category. Place your preferred default outfit for a category above alternate looks of the same category in your `<<<WISHBOX_DATA>>>` block.
* **Uniforms always win:** If a Mapr location has an active Staff, Student, or Everyone uniform (priority 75), WishBox will not override it on arrival. Once the character leaves and removes the uniform, WishBox's outfit layer (priority 60) resumes cleanly.
* **Pair with `<<<MAPR_DATA>>>`:** You can set `outfit_hint: pool` or `outfit_hint: activewear` on any `[LOCATION]` in `<<<MAPR_DATA>>>` to trigger a specific WishBox `[OUTFIT]` category on arrival.

## 7. Complete Example

```
## APP IGNORE
<<<WISHBOX_DATA>>>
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

[WISHLIST_ITEM]
name: Emerald Velvet Cocktail Dress
slot: full_body
tier: dressy
price: 320
description: A fitted emerald green velvet midi dress with a subtle side slit.
v5_tags: emerald green velvet midi dress, subtle side slit
prose: an emerald velvet cocktail dress

[WISHLIST_ITEM]
name: Ceramic Cat Mug Set
slot: room_prop
tier: everyday
price: 95
description: A pair of hand-painted pastel ceramic mugs with tiny cat ears.
v5_tags: pastel ceramic cat-shaped mug
prose: a pair of pastel ceramic cat mugs
<<<END_WISHBOX_DATA>>>
```