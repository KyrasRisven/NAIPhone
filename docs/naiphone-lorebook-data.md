# NAIPhone Lorebook Data (`<<<NAIPHONE_DATA>>>`)

**Target:** NAIPhone 9.1.5+ (auto-save / story-file slimming: 9.1.11+).
Stores contacts, character sheets, hex stats, Bloomr profiles, and Lustron creators. Profile pictures go in a separate `NAIPhone Data (pictures)` entry.

## Setup & Syntax

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<NAIPHONE_DATA>>>` ... `<<<END_NAIPHONE_DATA>>>` (multiple blocks allowed per entry).
- Comments: lines starting with `#` or `//`.
- Sections: `[CONTACT: Name]`, `[BLOOMR: Name]`, `[LUSTRON: Name]`. Every section accepts `lorebook_id` (alias: `id`); header name is used if `name` is omitted.
- Key/value: `key: value`. Keys ignore case, spaces, `_`, and `-`.
- Multiline text: `key:` followed by lines indented by 2 spaces (blank lines preserved).
- Lists: `a, b, c` on one line, or `key:` with one indented item per line (needed if items contain commas).
- Booleans: `true|yes|on|1` / `false|no|off|0`.

## Merge & Validation Rules

- Match by `lorebook_id` first, then case-insensitive `name`. Later block (higher entry ID) wins.
- Omitted fields keep existing values; never write accidental empty `key:` (clears field; never clears `name`). Never deletes records.
- `[CONTACT]` needs a lorebook entry; if missing, Load creates one from `lore` + `keys` (skips contact if `lore` is absent).
- `[BLOOMR]` / `[LUSTRON]` require an existing contact or lorebook entry **and** known age >= 18 (unless `sheet.adult_override: true`).
- Player profile uses `lorebook_id: __PROTAGONIST__` (Save writes only `avatarDecryption` and `avatar`).
- Unknown keys are silently ignored.

## `[CONTACT: Name]`

| Field | Type / Values | Notes |
| --- | --- | --- |
| `name` | text | Display name in contact list. |
| `activation_tags` | text | Fixed visual traits only (comma list). Existing IP: `character name, series, traits`. OC: traits only. No clothes/poses/moods. |
| `gender` | `male` \| `female` | Omit if unknown. |
| `avatar` | picture | Z85 (`image/png <bytes>` + 1000-char lines), `data:` URL, or `https://` URL. |
| `avatarPrompt` | text | Comma list of image tags for avatar only. |
| `avatarColor` | text | CSS color placeholder (e.g. `#c0392b`, `hsl(0,70%,45%)`). |
| `avatarDecryption` | text | 1–2 sentences describing the avatar to other characters. |
| `imageNegativeTags`, `forceTags`, `banTags` | text | Comma lists of image tags. |
| `styleOverride` | text | Art-style tags replacing global style. |
| `banWords` | text | Comma list of words character never texts. |
| `replyLanguage` | text | Language/dialect (e.g. `German`, `Scottish English`). |
| `localContext` | text | Current situation between player and character (supports multiline). |
| `strengthenLocalContext` | bool | `true` moves `localContext` to end of chat history. |
| `emojiType` | `unicode` \| `western` \| `eastern` \| `simple` | Emoji style. |
| `emojiFrequency` | `-1` \| `0` \| `1` \| `2` \| `3` | Auto, never, extremely rarely, rarely, sometimes. |
| `replyVerbosity` | `4` \| `8` \| `16` \| `24` \| `32` | Word limit: Reserved, Laconic, Casual, Chatty, Verbose. Omit for no limit. |
| `textingStyle` | `-1` \| `0` \| `1` \| `2` \| `3` \| `4` | Default, Barely literate, Sloppy, Casual, Careful, Immaculate. |
| `textRules` | JSON (one line) | Keys: `emoji` (`auto`\|`never`), `caps` (`auto`\|`lower`\|`sentence`), `exclaim` (`auto`\|`never`), `endPeriod` (`auto`\|`drop`), `examples` (`\n`-separated), `notes`. |
| `inContacts`, `contactVisible`, `contextVisible` | bool | Contact list / AI context visibility. |
| `isOffline`, `allowRoleplay`, `narrateActions`, `enableVoice`, `soloPhotos` | bool | Behavior flags. |
| `appendLoreTraits` | bool | `false` omits sheet appearance tags from images. |
| `scrollrActivity`, `lustronActivity`, `messengerInboxActivity` | bool | `false` disables autonomous posts/texts. |
| `messengerInboxRate` | `25` \| `50` \| `100` \| `200` \| `400` | Relative frequency of texting first (other numbers → `100`). |
| `lorebookAwareness` | list | IDs of other lorebook entries character knows about. |
| `chatsAwareness` | list | IDs of chats character knows (Save-only; AI should omit). |
| `keys` | list | Lorebook keys (used only when creating a missing entry). |
| `lore` | text | Lorebook text (used only when creating a missing entry). |

## Character Sheet (`sheet.<field>`) & Stats (`stat.<id>`)

Inside `[CONTACT]`. Part after `sheet.` ignores case, `_`, and `-`. If an auto sheet exists, Load replaces it with a manual sheet.

| Field | Value / AI Context & Image Effect |
| --- | --- |
| `sheet.full_name` | Full name (AI line 1). |
| `sheet.gender` | One word; `female`/`woman`/`male`/`man` sets image gender (AI line 1). |
| `sheet.age` | Digits; age check for Bloomr/Lustron/adult apps (AI line 1 as `N years old`). |
| `sheet.occupation` | Job/role (AI line 1). |
| `sheet.height`, `sheet.weight` | Value with unit (`168 cm`, `58 kg`). |
| `sheet.build`, `sheet.hair_color`, `sheet.eye_color`, `sheet.skin_tone` | Base word(s) only, without `build`/`hair`/`eyes`/`skin` (auto-appended for AI and image tags). |
| `sheet.hair_style` | Style; text before first comma goes into image tags. |
| `sheet.marks` | Comma list of visible marks (each becomes an image tag). |
| `sheet.clothing` | Usual clothing style (1–2 sentences; guides daily outfits). |
| `sheet.personality`, `sheet.habits`, `sheet.smoke`, `sheet.drink`, `sheet.vices` | Personality & habits (`smoke`/`drink` accept `no`). |
| `sheet.kinks` | Used only when adult content is on. |
| `sheet.abilities`, `sheet.fears`, `sheet.motivations`, `sheet.goals`, `sheet.hobbies`, `sheet.notes` | Backstory/traits (`notes` supports multiline). |
| `sheet.good_at`, `sheet.bad_at` | Comma lists (modify Do roll difficulty by 1 step). |
| `sheet.replace` | bool (default `false`): AI reads sheet instead of lorebook prose. |
| `sheet.daily_outfit` | bool (default `true`): daily outfit generation follows `sheet.clothing`. |
| `sheet.adult_override` | bool (default `false`): treat as adult (ageless/unknown age). |
| `sheet.crushes` | JSON (one line): `{"<lorebook_id>": 1..10}` (`__PROTAGONIST__` allowed, max 12; replaces full list). |

**Stats (`stat.<id>`, integer `1`–`10`; 1–3 low, 4–7 mid, 8–10 high):**
- `stat.warmth` (cold ↔ openly fond)
- `stat.temper` (patient ↔ quick to snap)
- `stat.confidence` (timid ↔ cocky)
- `stat.dominance` (submissive ↔ dominant)
- `stat.jealousy` (secure ↔ possessive)
- `stat.honesty` (evasive ↔ compulsively honest)
- `stat.intellect` (slow ↔ brilliant)

## `[BLOOMR: Name]`

| Field | Type | Notes |
| --- | --- | --- |
| `name` | text | Display name/alias. |
| `age` | number | Digits (Load skips < 18). |
| `sex` | `Male` \| `Female` | Sex. |
| `location` | text | City/area. |
| `bio` | text | First-person, ~240 chars max. |
| `interests` | list | 5–7 hobbies. |
| `popularity` | number | Whole number view count (~2–1200 typical). |
| `spiciness` | `1`–`5` | Plain (1) to lewd (5). |
| `image` | text | Photo prompt (new/changed triggers new photo; omit to keep). |

## `[LUSTRON: Name]`

| Field | Type | Notes |
| --- | --- | --- |
| `name` | text | Account alias. |
| `description` | text | 3–20 words. |
| `direction` | text | Posting focus, < 600 chars. |
| `fetishes` | list | 2–5 short content themes. |
| `tiers` | list | Subscription tiers, lowest first (usually 5; indent one/line if commas). |
| `peers` | list | Contact names or lorebook IDs. |
| `collab`, `fetish`, `trivia` | list | Poll-won items (AI should omit). |
| `spiciness` | `1`–`10` | Tame (1) to explicit (10). |
| `income` | number | Whole number >= 0. |
| `active`, `freeAccess` | bool | Posting active / free player access. |

## Example

```text
## APP IGNORE
<<<NAIPHONE_DATA>>>
[CONTACT: Mira]
lorebook_id: 6f1c2a9e-0000-4000-8000-000000000001
activation_tags: long red hair, green eyes
gender: female
replyVerbosity: 24
allowRoleplay: true
sheet.age: 27
sheet.occupation: florist
sheet.personality:
  Warm and teasing.
  Hates being late.
sheet.crushes: {"__PROTAGONIST__": 4}
stat.warmth: 8
keys: Mira
lore:
  Mira is a florist in the old town.

[BLOOMR: Mira]
lorebook_id: 6f1c2a9e-0000-4000-8000-000000000001
age: 27
sex: female
location: Old town
interests: flowers, jazz, hiking
bio: Looking for someone who can keep a plant alive.

[LUSTRON: Mira]
lorebook_id: 6f1c2a9e-0000-4000-8000-000000000001
description: Flowers and more.
spiciness: 3
tiers:
  Tier 1: behind the scenes
  Tier 2: weekly sets
<<<END_NAIPHONE_DATA>>>
```
