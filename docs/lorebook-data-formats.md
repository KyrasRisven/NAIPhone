# Lorebook Data Formats

This file joins the three lorebook data formats in one place. Each part is a copy of its source file, with each heading one level lower. The first chapter is not a copy. It shows where each app searches for `##` tag lines, such as `## mapr:`.

| Block | App | Source file |
|---|---|---|
| `<<<NAIPHONE_DATA>>>` | NAIPhone | `docs/naiphone-lorebook-data.md` |
| `<<<MAPR_DATA>>>` | Mapr | `apps/mapr/Mapr-Lorebook-Data-Format.md` |
| `<<<DRESSR_DATA>>>` | Dressr | `apps/dressr/dressr_lorebook_data_format.md` |

If a source file changes, copy the change here too.

---

## Where `##` Tag Lines Are Searched

A line that starts with `##` is a NovelAI comment, so the story AI never reads it. Each app reads only the words with its own prefix, such as `mapr:` or `dressr:`. A tag line always works in the **own entry** of the character, which is the entry that the contact links to. Some apps also search in other places:

| App | Own entry | Data block | Other entry with `for=Name` | When two places set the same tag |
|---|---|---|---|---|
| Mapr (`## mapr:`) | Yes | Yes, in the `[CHARACTER: Name]` section of a `<<<MAPR_DATA>>>` block (1.0.53+) | Yes, `mapr:for=Name` (1.0.53+) | The own entry wins. Place lists and people lists add up. |
| Dressr (`## dressr:`) | Yes | Yes, in the `[CHARACTER: Name]` part of a `<<<DRESSR_DATA>>>` block (1.11.0+) | No | All rules apply together. |
| Streamr (`## streamr:`) | Yes | Yes, in the `[CHANNEL: Name]` section of a `<<<STREAMR_DATA>>>` block (1.43.0+) | Yes, `streamr:for=Name` (1.42.0+) | The own entry wins, then the data block, then the other entry. A change in the 🏷️ Tags menu wins over all three. |
| Planr (`## planr:`) | Yes | No | No | Only one place. The first tag in the entry counts. |
| Needr (`## needr:`) | Yes | No | No | Only one place. |

These rules are the same for all the apps:

- A disabled entry still counts. The character's entry or the data entry can stay off.
- The data block can sit in any entry.
- In a data block, put the tag line **below** the header of the character, such as `[CHARACTER: Maya]`.
- Write the prefix in lower case.

These rules differ:

- **`for=` in Mapr** counts for its line and for the tag lines below it in the same entry, until the next `mapr:for=` line. One entry can thus hold lines for several characters.
- **`for=` in Streamr** counts for the whole entry. Every `streamr:` tag outside a data block goes to all the named characters. Use one entry for each set of tags.
- **A name in `for=`** is an entry ID, a full name, or a first name that only one character has. A comma list names more characters. Use `_` for a space: `for=Maya_Castellano`.
- **Dressr** copies the rules of a data block when it imports the block (**Auto-parse on open** or **📦 Parse Dressr Data**). Mapr and Streamr read the tag lines straight from the Lorebook.
- **Dressr** reads every `## dressr:` line of the own entry as a rule for that character, also inside a data block. Do not put the data of another character in that entry.
- **`## APP IGNORE`** at the start of an entry stops only Planr from a search for tags. The other apps still read the tag lines there.

One separate entry for Mapr and Streamr, with no change to the characters' own entries:

```text
## APP IGNORE
## mapr:for=Maya mapr:likes=corner_cafe mapr:weekend.wanderer
## mapr:for=Harper mapr:homebody
## streamr:for=Maya,Harper streamr:never_lewd
```

The same character in data blocks:

```text
## APP IGNORE
<<<MAPR_DATA>>>
[CHARACTER: Maya]
## mapr:likes=corner_cafe mapr:weekend.wanderer
<<<END_MAPR_DATA>>>
<<<DRESSR_DATA>>>
[CHARACTER: Maya]
## dressr:never_skirts dressr:pool.never_bikinis
<<<END_DRESSR_DATA>>>
<<<STREAMR_DATA>>>
[CHANNEL: Maya]
## streamr:schedule=evening,night
<<<END_STREAMR_DATA>>>
```

The tags themselves are in these places:

- Mapr: "Profile Schedule Tags" in this file.
- Dressr: "Profile Dress Rules" in this file.
- Streamr: `apps/streamr/streamr_lorebook_tags.md`.

---

## NAIPhone Lorebook Data Format (`<<<NAIPHONE_DATA>>>`)

**Target version:** NAIPhone 9.1.5 and later.

NAIPhone can keep your contacts, Bloomr profiles and Lustron creators as plain text in a lorebook entry. NAIPhone reads and writes this text itself, with no AI calls. Mapr (`<<<MAPR_DATA>>>`) and Dressr (`<<<DRESSR_DATA>>>`) use the same idea.

Use the entry for these jobs:

- Move contacts and profiles to another story.
- Keep a copy of them in the lorebook.
- Let a player or another AI write contacts and profiles by hand.

### 1. Buttons

The buttons are in **Settings › Data › Data Management**, under "Lorebook data".

| Control | What it does |
| ----- | ----- |
| **Save to Lorebook** | Writes all contacts, Bloomr profiles and Lustron creators to an entry with the title `NAIPhone Data`. If that entry exists, NAIPhone replaces its text. Otherwise, NAIPhone makes a new entry, turned off, with no keys. Profile pictures go to a second entry, `NAIPhone Data (pictures)`. See section 6. |
| **Load from Lorebook** | Reads every `<<<NAIPHONE_DATA>>>` block in the lorebook and merges it into the phone. |
| (permission) | The first Save, and a Load that makes a lorebook entry, ask NovelAI for the "Modify Lorebook Entries" permission. Without it, Save stops and Load skips contacts that need a new entry. |
| **Load changed lorebook data when the phone opens** | On by default. The first time the phone opens in a session, NAIPhone loads the blocks if their text changed since the last save or load. A hash of the text tells NAIPhone if the text changed. |
| **Keep lorebook data out of the story file** | Off by default (9.1.11 and later). With it on, the story file does not keep a value that equals the value in the blocks. Each session, NAIPhone reads the blocks and fills those values in. A value that you change in the phone differs from the block, so the story file keeps it until the next Save. Only text, lists and pictures leave the story file. Names, numbers and true-or-false fields stay. Keep the entries while this is on: a value that the blocks lose shows as empty until the block has it again. Turn the option off, and the full data goes back into the story file. |
| **Auto-save to Lorebook** | Off by default (9.1.11 and later). Set an interval from 5 to 60 real minutes, in steps of 5. At each interval, NAIPhone runs Save to Lorebook by itself, with no message. It skips the save when the entries already hold the same text, and waits while a generation, a Save or a Load runs. It never asks for the permission: press Save to Lorebook once by hand. If the blocks changed outside the phone since the last Save or Load, the auto-save waits until you Load or Save by hand. It works with **Keep lorebook data out of the story file** on or off. |

### 2. Keep the entry away from the story AI

1. Turn the entry off (`Enabled: Off`).
2. Leave its keys empty.
3. Keep **Force Activation** off.
4. Start the text with `## APP IGNORE`, so other NAIPhone apps skip the entry.

**Save to Lorebook** sets all four of these for you.

### 3. How Load merges

- A record matches an existing contact or profile by `lorebook_id`.
- Without a `lorebook_id` match, a record matches by name. The match ignores upper and lower case.
- A field that the block leaves out keeps its value in the phone. A field in the block replaces the value in the phone.
- Load never deletes a contact or a profile.
- A contact needs a lorebook entry. If the story has no entry with that id or name, Load makes one from the `lore` and `keys` fields. Without `lore`, Load skips the contact.
- A Bloomr profile or Lustron creator needs a contact or a lorebook entry in this story. Otherwise, Load skips it.
- Load skips Bloomr profiles and Lustron creators without a known age of 18 or more, unless `sheet.adult_override: true` is set. The age comes from the character sheet or the lorebook entry.
- A new or changed Bloomr `image` prompt takes a new photo.
- If several blocks name the same record, the later block wins. Blocks are read in the order of their entry ids.

### 4. Syntax

- The data sits between `<<<NAIPHONE_DATA>>>` and `<<<END_NAIPHONE_DATA>>>`. One entry can hold more than one block.
- A line that starts with `#` or `//` is a comment.
- A section header in square brackets starts a record: `[CONTACT: Name]`, `[BLOOMR: Name]` or `[LUSTRON: Name]`.
- A field is `key: value`. Keys ignore case, spaces, `_` and `-`. As a result, `activation_tags`, `Activation Tags` and `activationtags` are the same key.
- **Text on several lines:** write `key:` and put the lines under it, each indented by 2 spaces. Empty lines inside the text are kept.
- **Lists:** write `a, b, c` on one line. If an item has a comma in it, write `key:` and put one item on each indented line under it.
- **True or false:** `true`, `yes`, `on`, `1` or `false`, `no`, `off`, `0`.

### 5. Fields

Every section can have `lorebook_id` (alias `id`), the id of the character's lorebook entry. The name in the header is used when the section has no `name` field.

#### 5.1 Rules for an AI that writes this block

- Write only the fields that you know. A field that the block leaves out keeps its value in the phone, so an empty guess is worse than no field.
- Never write `key:` with nothing after it by accident. For a text field, an empty value clears the value in the phone. Load never clears `name`.
- Copy `lorebook_id` from the lorebook entry when you know it. Otherwise, leave it out and give the exact entry name in the header.
- Use the value forms in the tables below: numbers as digits, true or false as `true` or `false`, lists as comma lists.
- Keep the field names in English, as the tables show them. Values can use any language.
- Do not invent fields. Load ignores a key that it does not know, without a warning.

#### 5.2 `[CONTACT: Name]`

| Field | Type | What to write |
| ----- | ----- | ----- |
| `name` | text | The name in the contact list, as the player sees it. Example: `Mira`. |
| `activation_tags` | text | Image tags for pictures of this character, as a comma list of fixed visual traits. If the character comes from an existing series, game or other work, put the character name and the source first, in image-tag form. Example: `asuka langley soryu, neon genesis evangelion, long red hair, blue eyes`. Otherwise, leave out the name and the source, and write only appearance tags. Example: `long red hair, green eyes, freckles`. Do not put clothes, poses or moods here. |
| `gender` | text | `male` or `female`. Leave the field out when you do not know. |
| `avatar` | picture | The profile picture. Save writes this field to the pictures entry (section 6). Do not write it by hand except as a `data:` URL or an `https://` address. |
| `avatarPrompt` | text | Image tags for the profile picture only, as a comma list. Example: `selfie, smiling, flower shop, soft light`. |
| `avatarColor` | text | The background color of the letter placeholder, as a CSS color. Example: `#c0392b` or `hsl(0,70%,45%)`. |
| `avatarDecryption` | text | One or two sentences that tell other characters what the profile picture shows. Example: `A selfie in front of a flower stall, red hair tied up.` |
| `imageNegativeTags` | text | Image tags to keep out of this character's pictures, as a comma list. Example: `glasses, short hair`. |
| `styleOverride` | text | Art-style tags that replace the global style for this character's pictures. Leave the field out to use the global style. |
| `forceTags` | text | Image tags that every picture of this character gets, as a comma list. |
| `banTags` | text | Image tags that NAIPhone removes from this character's pictures, as a comma list. |
| `banWords` | text | Words that this character never writes in a text, as a comma list. |
| `replyLanguage` | text | The language or dialect of this character's texts. Example: `German` or `Scottish English`. |
| `localContext` | text | The present situation between the player and this character, for the chat AI. Example: `They met last week at the market. Mira does not know the player's job yet.` Use several lines if needed. |
| `strengthenLocalContext` | true/false | `true` puts `localContext` at the end of the chat history, so the chat AI follows it more strongly. |
| `emojiType` | text | The kind of emoji: `unicode` (😀), `western` (`:3`, `;]`), `eastern` (`(^_^)`) or `simple` (`))` and `((` at the end of a sentence). |
| `emojiFrequency` | number | `-1` Auto, `0` never, `1` extremely rarely, `2` rarely, `3` sometimes. |
| `replyVerbosity` | number | The word limit of one text: `4` Reserved, `8` Laconic, `16` Casual, `24` Chatty or `32` Verbose. Other numbers do not match a button. Leave the field out for no limit. |
| `textingStyle` | number | The spelling and care of the texts: `0` Barely literate, `1` Sloppy, `2` Casual, `3` Careful, `4` Immaculate. `-1` uses the default of the phone. |
| `textRules` | JSON | Strict texting rules on one line. Keys: `emoji` (`auto` or `never`), `caps` (`auto`, `lower` or `sentence`), `exclaim` (`auto` or `never`), `endPeriod` (`auto` or `drop`), `examples` (example texts, one per line, with `\n` between them) and `notes` (free text). Example: `{"caps":"lower","endPeriod":"drop"}`. |
| `inContacts` | true/false | `false` hides the private chat from the contact list. The lorebook entry stays. |
| `contactVisible` | true/false | `false` hides the contact from the contact list. |
| `contextVisible` | true/false | `false` keeps this chat out of the AI context of the story and of other chats. This field is the eye button in the contact list. |
| `isOffline` | true/false | `true` marks the character as offline. An offline character does not answer by itself. |
| `allowRoleplay` | true/false | `true` lets the character write actions in asterisks, such as `*sighs*`. |
| `narrateActions` | true/false | `true` shows in-person actions as story cards, not as texts. |
| `enableVoice` | true/false | `true` shows the character's texts as voice messages. |
| `soloPhotos` | true/false | `true` makes photos from this character show only this character. |
| `appendLoreTraits` | true/false | `false` stops NAIPhone from adding the appearance fields of the character sheet to pictures. |
| `scrollrActivity`, `lustronActivity`, `messengerInboxActivity` | true/false | `false` stops this character from posting in Scrollr, posting in Lustron, or starting chats by itself. |
| `messengerInboxRate` | number | How often this character starts a chat by itself, compared with the other contacts: `25` very rarely, `50` rarely, `100` normal, `200` often, `400` very often. Other numbers count as `100`. It matters only while `messengerInboxActivity` is not `false`. |
| `lorebookAwareness` | list | Ids of other lorebook entries that this character knows about. |
| `chatsAwareness` | list | Ids of chats that this character knows about. Save writes these ids. An AI should leave this field out. |
| `keys` | list | The keys of the lorebook entry. Load uses this field only when it makes the entry. |
| `lore` | text | The text of the lorebook entry, on indented lines. Load uses this field only when it makes the entry. Write it like any NovelAI character entry. |

Save leaves out group chats. For your own profile, Save writes only `avatarDecryption` and the picture, with `lorebook_id: __PROTAGONIST__`. Load puts them on your profile, whatever its name.

#### 5.3 Character sheet fields (`sheet.<field>` and `stat.<id>`)

A contact section can also hold the character sheet: the form in **Character page › Character sheet**. Each sheet field is one line that starts with `sheet.`. The part after the dot ignores case, `_` and `-`, so `sheet.hairColor` and `sheet.hair_color` are the same field.

The character sheet also shows two contact fields from the table above: `messengerInboxActivity` ("may text you first") and `messengerInboxRate` ("how often"). Write them as contact fields, without `sheet.`.

NAIPhone uses the sheet in these places:

- **Pictures:** the appearance fields become image tags. For example, `sheet.hair_color: red` becomes the tag `red hair`. For this reason, write short tag-like phrases in the appearance fields, not full sentences.
- **Outfits:** daily outfits and outfit fixes read `age`, `gender`, `occupation`, `personality` and `clothing`.
- **Age checks:** an age under 18 or an unknown age keeps the character out of Bloomr, Lustron and adult content, unless `sheet.adult_override: true` ("Treat as adult") is set.
- **Hex:** the stats give the starting point of each dial.
- **AI context:** with `sheet.replace: true`, the phone's AI calls (texts, posts, profiles) see the sheet in place of the lorebook text. Without it, the AI reads the lorebook text and not the sheet text.

When `sheet.replace` is `true`, NAIPhone builds the text for the AI from the fields. The labels in the last column show how each field appears in that text.

| Field | What to write | Example | Shows to the AI as |
| ----- | ----- | ----- | ----- |
| `sheet.full_name` | The full name. | `Mira Hollis` | The first line. |
| `sheet.gender` | One word. `female`, `woman`, `male` or `man` also set the gender of pictures. | `female` | First line. |
| `sheet.age` | The age in years, as digits. | `27` | First line, as "27 years old". |
| `sheet.occupation` | The job or the role. | `florist` | First line. |
| `sheet.height` | The height with its unit. | `168 cm` | "Appearance:" |
| `sheet.weight` | The weight with its unit, or a word. | `58 kg` | "Appearance:" |
| `sheet.build` | One or two words, without the word "build". | `slim` | "Appearance:", as "slim build". Picture tag "slim build". |
| `sheet.hair_color` | The color only, without the word "hair". | `red` | "Appearance:", as "red hair". Picture tag "red hair". |
| `sheet.hair_style` | The style. Only the part before the first comma goes into pictures. | `long, usually in a braid` | "Appearance:", in parentheses after the hair color. |
| `sheet.eye_color` | The color only, without the word "eyes". | `green` | "Appearance:", as "green eyes". Picture tag "green eyes". |
| `sheet.skin_tone` | The tone only, without the word "skin". | `fair` | "Appearance:", as "fair skin". Picture tag "fair skin". |
| `sheet.marks` | Visible marks as a comma list. Each item becomes a picture tag. | `freckles, nose piercing` | "Appearance:" |
| `sheet.clothing` | The usual clothing style, in one or two sentences. Daily outfits follow this style. | `Practical and colorful: sundresses, aprons, canvas sneakers.` | "Usually wears:" |
| `sheet.personality` | The overall personality, in a few sentences. | `Warm and teasing. Hates being late.` | "Personality:" |
| `sheet.habits` | Habits, as a short list or sentence. | `hums while she works` | "Habits:" |
| `sheet.smoke` | How much and what the character smokes, or `no`. | `no` | "Smokes:" |
| `sheet.drink` | How much and what the character drinks, or `no`. | `wine on weekends` | "Drinks:" |
| `sheet.vices` | Vices and quirks. | `sugar, doomscrolling` | "Vices and quirks:" |
| `sheet.kinks` | Kinks. The phone shows and uses this field only with adult content on. | | "Kinks:" |
| `sheet.abilities` | Skills and special abilities. | `knows every plant by its Latin name` | "Abilities:" |
| `sheet.good_at` | What the character is good at, as a comma list. When you play this character, an action that fits is one step easier in Do rolls (with the AI rating on). | `picking locks, climbing` | "Good at:" |
| `sheet.bad_at` | What the character is bad at, as a comma list. An action that fits is one step harder in Do rolls. | `lying, swimming` | "Bad at:" |
| `sheet.fears` | Fears. | `deep water` | "Fears:" |
| `sheet.motivations` | What drives the character. | `wants her shop to outlast her` | "Motivations:" |
| `sheet.goals` | Concrete goals. | `open a second shop` | "Goals:" |
| `sheet.hobbies` | Hobbies and interests. | `jazz, hiking` | "Hobbies:" |
| `sheet.notes` | Anything else: backstory, relationships. Use several lines if needed. | | Added as its own paragraph. |
| `sheet.replace` | `true` makes the AI read the sheet in place of the lorebook text. | `false` | |
| `sheet.daily_outfit` | `true` gives the character a new outfit each phone day, in the style of `sheet.clothing`. | `true` | |
| `sheet.adult_override` | `true` ticks "Treat as adult", for adult characters with an unknown, ageless or non-standard age. | `false` | |
| `sheet.crushes` | The crushes of the character, as JSON on one line. See below. | `{"__PROTAGONIST__": 4}` | With the name of each person and a description of the feeling. |

The stats are whole numbers from 1 to 10. Load ignores other values. A value of 3 or lower uses the "low" description, 8 or higher uses the "high" description, and 4 to 7 means "between the two".

| Stat | 1 (low) | 10 (high) |
| ----- | ----- | ----- |
| `stat.warmth` | cold, distant and curt | warm, affectionate and openly fond |
| `stat.temper` | patient and almost impossible to rile | volatile, irritable and quick to snap |
| `stat.confidence` | timid and hesitant | cocky and sure of themselves |
| `stat.dominance` | submissive: defers to others and follows | dominant: takes charge and leads |
| `stat.jealousy` | secure and unbothered by rivals | possessive and quick to jealousy |
| `stat.honesty` | evasive and lies easily | compulsively honest |
| `stat.intellect` | slow and easily confused | brilliant and quick |

In `sheet.crushes`, each key is the `lorebook_id` of the other person, and each value is a whole number from 1 (butterflies) to 10 (absolute obsession). Use `__PROTAGONIST__` for the player. A character can have up to 12 crushes. Load ignores other values. The line replaces the full list of crushes, so write all of them.

If a story already has a sheet for the character, Load changes only the sheet fields in the block. If the character has only an automatic sheet, Load replaces that sheet with a manual sheet.

#### 5.4 `[BLOOMR: Name]`

| Field | Type | What to write |
| ----- | ----- | ----- |
| `name` | text | The name, nickname or alias on the dating profile. Example: `Mira`. |
| `age` | number | The age in years, as digits. Load skips an age under 18. |
| `sex` | text | `Male` or `Female`. |
| `location` | text | The country, city or area. Example: `Old town, Edinburgh`. |
| `bio` | text | A short self-description in the first person, in the character's own voice, up to about 240 characters. |
| `interests` | list | 5 to 7 hobbies, as a comma list. Example: `flowers, jazz, hiking, baking, thrift shops`. |
| `popularity` | number | The view count on the profile, a whole number. Generated profiles use about 2 to 1200. |
| `spiciness` | number | How daring the profile is, from `1` (plain) to `5` (lewd). It sets the tone of a new photo. |
| `image` | text | The image prompt of the profile photo. A new or changed prompt makes a new photo. Leave the field out to keep the present photo. Save writes the prompt in NAIPhone's own format, so copy it from a saved block. |

#### 5.5 `[LUSTRON: Name]`

| Field | Type | What to write |
| ----- | ----- | ----- |
| `name` | text | The account name, usually an alias. Example: `PetalNoir`. |
| `description` | text | The self-description on the account page, 3 to 20 words. |
| `direction` | text | What this account posts about, for the post AI. Example: `only outdoor shoots, always with her dog`. Keep it under 600 characters. |
| `fetishes` | list | The content tags: 2 to 5 short themes that the posts can show. |
| `tiers` | list | The names of the subscription tiers, lowest first. Usually 5 names. Put one tier on each line if a name has a comma. |
| `peers` | list | Other characters that this creator could work with. Use contact names or lorebook ids. |
| `collab` | list | Partners from won collab polls, as lorebook ids, or `unnamed male` or `unnamed female`. An AI should leave this field out. |
| `fetish`, `trivia` | list | Themes and facts from won polls. An AI should leave these fields out. |
| `spiciness` | number | Where the posts start, from `1` (tame) to `10` (explicit). |
| `income` | number | The money that the account earned, a whole number of 0 or more. |
| `active` | true/false | `false` stops the account from posting. |
| `freeAccess` | true/false | `true` lets the player see this account's posts without paying. |

Posts stay in the phone. The block does not hold them.

### 6. Profile pictures

Save writes every profile picture to a second entry, `NAIPhone Data (pictures)`. That entry uses the same block markers and `[CONTACT: Name]` sections, with `lorebook_id` and one field, `avatar`. The separate entry keeps the main entry short and easy to read. Load reads the pictures entry after all other entries, so the contacts exist by then. If no contact has a picture, Save removes the pictures entry, so old pictures do not come back.

The `avatar` value is the picture file itself, written as text:

- The first line is the file type and the size in bytes, for example `image/png 23817`.
- The next lines hold the bytes in Z85, 1000 characters to a line. Z85 uses 5 characters for 4 bytes. Base64, the usual way to write a picture as text, uses about 5.33 characters for 4 bytes. As a result, the text is about 6% shorter than base64.
- Load turns the text back into the same picture, byte for byte. If the text is cut short or has a wrong character, Load skips the picture and keeps the one that the phone has.

You can also write `avatar: data:image/png;base64,...` or an `https://` address by hand. Load uses such a value as it is.

```
[CONTACT: Mira]
lorebook_id: 6f1c2a9e-0000-4000-8000-000000000001
avatar:
  image/png 23817
  nm=QNz.92Pz/PV8aT50L&...
```

### 7. Example

```
## APP IGNORE
<<<NAIPHONE_DATA>>>
# Keep this entry disabled, with no keys.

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
stat.warmth: 8
keys: Mira
lore:
  Mira is a florist in the old town.

  She lives above her shop.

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
  Tier 1: behind the scenes, sketches
  Tier 2: weekly sets, requests
<<<END_NAIPHONE_DATA>>>
```

---

## Mapr Lorebook Data Format (`<<<MAPR_DATA>>>`)

Store deterministic world geography, districts, classifications, uniforms, map coordinates, character assignments, daily schedules, and per-slot detour options directly in NovelAI Lorebooks so **Mapr v1.0.14+** parses them with **zero AI calls** while keeping them **completely invisible to the regular story AI**.

---

### 1. Keeping Data Invisible to the Regular AI

* **Disable the Lorebook entry** (**Enabled: Off**, **Activation Keys: empty**, **Force Activation: Off**). NovelAI never sends disabled entries to the story AI, while Mapr's `getLorebookEntries` call still reads them.
* **Start the entry with `## APP IGNORE`** so other NAIPhone apps and Mapr's LLM scanners skip it.
* **Wrap all structured data inside `<<<MAPR_DATA>>>` and `<<<END_MAPR_DATA>>>`.** As a safety net, Mapr strips this block before sending any Lorebook text to an LLM if an entry is accidentally left enabled.
* **Single or Multi-Entry:** Keep an entire world in one disabled entry (e.g., `[Mapr] World Atlas`) or split districts, locations, and character schedules across multiple disabled entries. Mapr merges all blocks in order (districts → locations/sub-zones/uniforms/overrides → characters/schedules).
* Lines starting with `#` or `//` inside the block are ignored as comments.
* **Starter map (v1.0.34+):** A new Mapr map starts with sample districts (`town_center`, `residential_quarter`, `parkside`) and sample places (`protagonist_home`, `corner_cafe`, `central_park`). On the first Map Data load, Mapr removes all six when your blocks define their own districts or places and name none of the samples. A sample counts as named when a block uses its ID or name, as its own ID or name or in a reference such as `district`, `home` or a schedule slot (a slot `home` names the sample `Home`). To keep the samples, name one of them.

---

### 2. Linking Regular Lorebook Entries (`lorebook_entry`)

Add `lorebook_entry` inside any `[LOCATION]` or `[CHARACTER]` block to link it to a normal narrative Lorebook entry (accepts either the **exact Lorebook entry UUID/ID** or the **entry's exact title**, e.g., `Rabbit House` or `[Location] Rabbit House`):

* **Manual Add (`+ Add` modal):** Enter a **Linked Lorebook Entry (ID or Title)** or matching **Location Name** and tap **⚡ Map Data** (or tap **✔️ Save Place** when creating a new place). Mapr scans the Lorebook for a linked `<<<MAPR_DATA>>>` block and imports it directly with **0 AI calls**.
* **Pull Single Location (`📥 From Lore`):** Entries linked to a `<<<MAPR_DATA>>>` block show a **`⚡ Map Data`** badge and import directly with **0 AI calls**. Since Mapr 1.0.39 (NAIPhone 9.1.9), the list also shows every entry of a lorebook category with `type:place` (or `type:location`, `[location]`) in its name or its entry header, such as a category named `Places [type:place]`. A `type:` line in the entry itself still wins.
* **Sync All (`📖 Sync All`) & Gen All Schedules:** Imports all `<<<MAPR_DATA>>>` blocks first and skips any locations or characters already covered before calling the LLM.
* **Parse & Export:** Use **📦 Parse Map Data (No AI)** in **Places** or **Opts** to sync on demand (or keep **Auto-parse on open** enabled in **Opts**), and use **📤 Export Map Data** to generate a ready-to-paste `<<<MAPR_DATA>>>` block from your current Mapr world.
* **Read on open (v1.0.58+):** When Mapr opens, it reads only the sections that changed in the Lorebook since the last read. All other places and schedules keep the edits that you made in Mapr. A changed comment does not count. **📦 Parse Map Data** still reads every section.
* **Both sides changed (v1.0.58+):** When a section changed in the Lorebook and the same thing changed in Mapr, Mapr changes neither side. **Settings › Lorebook Map Data** then lists these sections, and you pick **Use the map** or **Use the Lorebook**. After an update from an older version, Mapr does not know which things you edited in Mapr. So it asks once for each section that you change.
* **Generate Layout (v1.0.37+):** Tap **✨ Layout** on the **Map** (or **🗺️ Gen Layout** in **Places**) and describe a town. The AI writes `[WORLD]`, `[DISTRICT]`, `[LOCATION]` and `[SUBZONE]` sections in this format, and Mapr shows a preview map. Then pick **Append**, **Overwrite** or **Reject**. The new places count as your own places, like places you make with **+ Add**. To keep a generated map in the Lorebook, use **📤 Export Map Data**.

---

### 3. Section Reference

#### `[WORLD]` *(optional)*
* `name` — Town or setting title shown on the Map toolbar.

#### `[DISTRICT: <id>]` *(ID auto-slugged from `name` if omitted)*
* `name` — District display name *(required)*.
* `description` — Short neighborhood atmosphere.
* `color` — Hex accent color (e.g., `#0ea5e9`).
* `bounds` — `x, y, w, h` normalized map rectangle (`x`/`y`: `0–90`, `w`/`h`: `12–95`; also accepts separate `x`, `y`, `w`, `h` lines).

#### `[LOCATION: <id>]` *(ID auto-slugged from `name` if omitted)*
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

#### `[SUBZONE: <location_id> / <subzone_id>]`
*(Omit `<location_id> /` immediately below a `[LOCATION]` to attach to that location automatically.)*
* `name` — Sub-zone name *(required)*.
* `indoor` — `true` / `false` (inherits parent location if omitted).
* `private` — `true` / `false` (default `false`). A private sub-zone, such as a bedroom, takes only the residents of the location. Schedules and wandering send anyone else to an open sub-zone. Moves you make yourself (the Move window, invites, story text) can still go there.
* `entry` — `public` | `staff` (v1.0.31+). A character who comes from another place first stands in an entry. People who work at the place, residents, and anyone with a staff uniform or their own uniform override there use a `staff` entry (such as a back door) when there is one. Everyone else uses a `public` entry. They leave through the same kind of entry.
* `clothes_source` — `true` / `false` (default `false`, v1.0.31+). This sub-zone is a changing room. A character who needs the place's uniform walks here from the entry, changes, then walks to the target sub-zone. On the way out, they change back here.
* `prose` — Short natural-prose spot phrase.
* `v5_tags` — Attribute-bound V5 tags for this specific sub-zone.

Each sub-zone move takes the place's `size` minutes. Moves you make yourself (the Move window, story text) and big time jumps skip the walk.

#### `[UNIFORM: <location_id> / <role>]`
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

#### `[UNIFORM_OVERRIDE: <location_id> / <character>]`
*(Omit `<location_id> /` immediately below a `[LOCATION]` to attach automatically.)*
* `<character>` — Contact display name, first name, lorebook ID, or `protagonist`. A name matches by whole words (v1.0.58+): `Sam` fits `Sam Reed`, and `Samantha` does not. A first name that two contacts share matches nobody, so write the full name.
* `mode` — `none` (exempt), `custom`, `staff`, `students`, `all`, or `default` (clears override).
* When `mode: custom`, also accepts `name`, `layer_mode` (`override` | `patch`), `tier`, `v5_tags`, `prose`, `suppress`, and the per-slot piece lines above.

---

### 4. Characters, Dual Work/School & Schedules

#### `[CHARACTER: <name or contact_id>]` *(aliases: `[CHAR: ...]`, `[SCHEDULE: ...]`)*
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

#### `[WEEKDAY]` and `[WEEKEND]` Schedule Blocks
Place `[WEEKDAY]` and/or `[WEEKEND]` directly beneath a `[CHARACTER]` section (or use detached headers `[WEEKDAY: <character>]` / `[WEEKEND: <character>]`, or inline keys `weekday_<block>:` / `weekend_<block>:` inside `[CHARACTER]`).

##### Time Blocks (v1.0.13+)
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

##### Schedule Slot Syntax (v1.0.14+ — Probability & Detour Options)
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

##### Timed Slots (v1.0.26+)
A line that starts with a time range sets a slot with exact start and end times. It uses the same fields as a block line:

```text
09:15-11:00: corner_cafe / counter | Working the morning rush
9:30pm-1am: night_club | Dancing | 0.8
```

* Times can be 24-hour (`21:30`) or 12-hour (`9:30 pm`). An end before the start runs past midnight.
* Where a timed slot overlaps a block, the timed slot wins. If two timed slots overlap, the one that starts earlier in the day wins.

##### `[SCHEDULE_OVERRIDE: <name>]` (v1.0.26+)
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

##### How Runtime Evaluation Works (v1.0.14+)
* **30-Minute Clock Interval:** `processClockTick` evaluates schedules, probabilities, and detours **once every 30 in-game minutes**, and (v1.0.26+) as soon as any slot starts or ends (in-flight travel ETAs still update on every tick).
* **Tier A — Whole-Day Overrides:** Rolled once per in-game calendar day on weekdays (configurable via **Weekday Sick-Day Chance** in **⚙️ Opts**, default `3%`). Characters who roll a **Sick Day (`🤒 Sick`)** stay home resting across daytime commitment blocks and skip ambient wandering; full-time adult workers also have a small chance of a **Personal Day Off (`🌴 Off`)**.
* **Tier B — Per-Block Detours:** Rolled once per `(day, timeBlock)` against `probability` and locked for that block so characters never flip-flop mid-block. Active detours show a `🔀 Detour` badge on Radar cards and can also be edited per slot in **Radar › Daily Schedule › Edit**.
* **AI Roll for Empty Slots (v1.0.54+, off by default):** Turn on **AI roll for empty schedule slots** in **⚙️ Settings**. When no plan, override, timed slot or block covers the time, Mapr asks the AI once for this character, day and block. The AI picks a place from a list (home, the current place, open places that the tags allow, and only the own work or school place), a room and an activity, and the character goes there. A weekend block with no entry still borrows the weekday block, so it gets no roll. A character with no schedule and a character on a sick day get no roll. The roll never goes into the map data. Edit the prompt in **Overridable LLM Prompts** › **Empty Schedule Slot (AI Roll)**.
* **Max Rolls per Time Slot (v1.0.55+, default 3):** When more characters reach an empty time slot, Mapr picks this many at random for a roll. The others stay where they are. Each roll of this day and block counts, also a roll that failed. `0` means no limit.

#### Profile Schedule Tags (`## mapr:`, v1.0.31+)

Mapr reads schedule tags from a character's **own lorebook entry**, from a map data block, or from any other entry that names the character (see "Where a tag line can sit"). Write each tag on a NovelAI comment line, which starts with `##`. The story AI never reads a comment line, so the tags do not change the story. Dressr reads `## dressr:` lines in the same way, and each app reads only its own prefix.

```text
## mapr:likes=corner_cafe,central_park mapr:avoids_category=nightlife
## mapr:routine=strict mapr:weekend.wanderer mapr:evening.goes_to=nightlife
```

* One line can hold several tags. Separate them with spaces.
* Words are not case-sensitive. A value list uses commas, and `_` stands for a space.
* A place is a location ID or the exact location name: `likes=corner_cafe` and `likes=Corner_Cafe` both work.
* A person is a contact name, a first name or a lorebook ID.

##### Where a tag line can sit (v1.0.53+)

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

##### Place tags

| Tag | Effect |
| --- | --- |
| `likes=...` | These places get three times the weight in detours and free time. A liked place joins the choices whatever its category. |
| `avoids=...` | These places get one-third of the weight. |
| `never=...` | Mapr never picks these places or categories for a detour or free time (`never=bars` works). A `never` place in the schedule itself is skipped, unless it is home, work or school. |
| `likes_category=...`, `avoids_category=...` | The same as `likes` and `avoids`, for a whole category. |
| `goes_to=...` | Adds a category to the detour choices. Detours use dining, shopping, recreation and outdoors by default. The age rules still keep non-adults out of private places, and characters under the drinking age out of places that serve alcohol. |

Categories: `home`, `work_school`, `dining`, `shopping`, `outdoors`, `recreation`, `nightlife`, `transit`, `off_map`, `private`. Short names also work, such as `bars`, `cafes`, `parks`, `shops` and `gym`.

##### Routine tags

| Tag | Effect |
| --- | --- |
| `routine=strict` (also `punctual`) | Every slot follows the schedule. Bad weather can still divert the character. |
| `routine=loose` (also `spontaneous`) | Each slot's chance drops to 70% of its value, so the character takes more detours. |
| `reliability=0.75` | Every slot uses this exact chance (`0`–`1`, or a percent such as `75`). |
| `workaholic` | Work and school slots always happen, and the character takes no personal days off. |

##### Day tags

| Tag | Effect |
| --- | --- |
| `sick_chance=5` (also `never_sick` for `0`) | The character's own sick-day chance, in percent. Without it, the **⚙️ Opts** setting applies. |
| `day_off_chance=10` | The character's own chance of a personal day off, in percent. |

##### Free-time tags

| Tag | Effect |
| --- | --- |
| `homebody` | A skipped slot sends the character home most of the time, and home slots almost never get skipped. |
| `wanderer` | A skipped slot sends the character to a public place most of the time, and home slots get skipped more often. |
| `stays_local` | Detours stay in the home district. When that district has no open place, they stay in the current district. No place there means no detour. |
| `roams` | Far places are as likely as near ones. |

##### People tags

| Tag | Effect |
| --- | --- |
| `follows=Mira` | Places where that person is get a large weight. |
| `avoids_person=Jonah` | Places where that person is get almost no weight. |
| `social=high` / `social=low` | Friends at a place pull twice as much, or half as much. |
| `loner` | People at a place push the character away instead of pulling them in. |

##### Weather and time tags

| Tag | Effect |
| --- | --- |
| `ignores_weather` | Bad weather does not divert this character from outdoor places. |
| `night_owl`, `early_bird`, `sleeps_in` | Schedule LLM only. Free time moves later or earlier, and `sleeps_in` keeps weekend mornings at home. |

Any other `mapr:` word goes to the schedule LLM as a hard rule in plain words.

##### Tags for some times only

Put a day type or a time block and a dot before a tag:

```text
## mapr:weekend.likes=central_park mapr:evening.goes_to=nightlife mapr:weekday.routine=strict
```

* Day types: `weekday`, `weekend`.
* Time blocks: the block names above, plus their short names (`dawn`, `lunch`, `after_school`, `late`).
* The most specific tag wins: a time block beats a day type, and a day type beats no prefix. Place and people lists add up instead.
* `homebody`/`wanderer`, `stays_local`/`roams` and `loner`/`social` are pairs. A more specific tag of a pair replaces the other one.

---

### 5. Complete Example Entry (*Is the Order a Rabbit?*)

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

### 6. Live Sync (v1.0.51+)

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

---

## Dressr Lorebook Data Format (`<<<DRESSR_DATA>>>`)

**Target Version:** NAIPhone ExtApp — Dressr `v1.1.0+`

The `<<<DRESSR_DATA>>>` system lets you store canonical **base outfits** and **saved situational outfits** directly inside your NovelAI Lorebook. Dressr parses these blocks deterministically with **0 AI calls**, while keeping them completely invisible to the story AI.

### 1. Quick Setup (AI-Invisible Storage)

1. Create a new Lorebook entry (for example, `Dressr Data — Cast`).
2. Set the entry to **Disabled** (`Enabled: Off`), leave **Activation Keys** empty, and keep **Force Activation: Off**.
3. Start the entry with `## APP IGNORE` and wrap your definitions inside `<<<DRESSR_DATA>>>` and `<<<END_DRESSR_DATA>>>`.

> **Tip:** You can also place `<<<DRESSR_DATA>>>` blocks inside individual character Lorebook entries. Dressr automatically strips `<<<DRESSR_DATA>>> ... <<<END_DRESSR_DATA>>>` before sending any Lorebook text to an LLM.

### 2. How Dressr Uses `<<<DRESSR_DATA>>>`

| Trigger | Behavior |
| ----- | ----- |
| **App Open (Auto-Parse)** | When **Auto-parse `<<<DRESSR_DATA>>>` on open** is enabled (default `On`), Dressr hashes all `<<<DRESSR_DATA>>>` blocks in the Lorebook. If the hash has changed since the last sync, it imports new items automatically with 0 AI calls. |
| **📦 Parse Dressr Data (No AI)** | Available in **👔 Outfits** and **⚙️ Opts**. Forces a full re-parse and updates existing matching base items and saved outfits. |
| **📤 Export Data** | Available in **👔 Outfits** and **⚙️ Opts**. Serializes either **All Characters** or the **Selected Character Only** into a ready-to-paste `<<<DRESSR_DATA>>>` block. |
| **Live Sync** | Toggle in **⚙️ Opts** (default `Off`, Dressr 1.10.0). Dressr writes each change of a base outfit or saved outfit to the character's section in the Lorebook, and only the sections that changed. A character with no section gets one in your Dressr Data entry, or a new disabled entry `Dressr Data: <name>` when the Lorebook has several Dressr Data entries or none. Live Sync leaves out `equipped: true` lines. When a character's closet is gone, **⚙️ Opts** asks before the section goes. **📝 Write all closets** rewrites every section in Dressr's form. |
| **📖 Base from Lore / Sync Base** | Checks `<<<DRESSR_DATA>>>` for the character's base items first (0 AI). Falls back to traditional AI extraction if none are found. |
| **Ignore `<<<DRESSR_DATA>>>`** | Toggle in **⚙️ Opts** (default `Off`). When enabled, suppresses auto-parse and forces **Base from Lore** to use traditional AI extraction. |
| **⚠️ Danger Zone — Purge All Dressr Data** | Collapsed at the bottom of **⚙️ Opts** (requires a second confirmation modal). Clears all outfits, closet items, wardrobes, and the stored `<<<DRESSR_DATA>>>` hash so you can cleanly re-parse from the Lorebook on demand. |

### 3. Syntax & Structure Rules

* **Comments:** Lines starting with `#` or `//` are ignored.
* **Section Headers:** Written in square brackets, e.g. `[CHARACTER: Alice]` or `[OUTFIT_ITEM: top]`.
* **Key-Value Pairs:** Written as `key: value`. Keys are case-insensitive and normalize spaces/hyphens to underscores (e.g. `v5_tags` and `v5-tags` are equivalent).
* **Booleans:** `true`, `yes`, `y`, `on`, `1` vs. `false`, `no`, `n`, `off`, `0`.
* **Adult / Intimate Gating:** Items with `tier: intimate`, intimate slots (`intimate_top`, `intimate_bottom`, `lingerie`), or `category: intimate` are skipped unless both **NAIPhone Adult Mode** and Dressr's **Enable Intimate / Lingerie tier** setting are turned on.

### 4. Reference: Sections & Fields

#### `[CHARACTER: Name]`

*Aliases:* `[CHAR: Name]`, `[WARDROBE: Name]`

Opens a character scope. All subsequent `[BASE_ITEM]`, `[BASE_OUTFIT]`, and `[OUTFIT]` blocks belong to this character until the next `[CHARACTER]` header.

| Field | Aliases | Type | Description |
| ----- | ----- | ----- | ----- |
| `name` | `character`, `char` | String | Character display name (matched against NAIPhone Contacts). |
| `lorebook_entry` | `lorebook_id`, `lorebook_entry_id`, `character_id`, `char_id`, `id` | String | Exact Lorebook entry ID or title for unambiguous matching. |
| `sticky_across_apps` | `sticky` | Bool | Sets whether this character's Dressr outfit persists across Camera, Messenger, Streamr, etc. |
| `intimate_top_when_unknown` | `braless_when_unknown` | Bool | For characters with unknown gender, controls whether an empty `intimate_top` emits `braless`. |

#### `[BASE_ITEM: slot]`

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

##### Shorthand Alternative: `[BASE_OUTFIT]`

*Aliases:* `[BASE]`, `[BASE_OUTFIT: Character]`

Instead of separate `[BASE_ITEM]` blocks, you can list slots one per line using pipe-delimited shorthand:

```
slot: Name | v5_tags | suppress_tags | prose_summary
```

*(Only `Name` is required; `v5_tags`, `suppress_tags`, and `prose_summary` are optional.)*

#### `[OUTFIT: Name]`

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

#### `[OUTFIT_ITEM: slot]`

*Aliases:* `[PIECE: slot]` | *Detached forms:* `[OUTFIT_ITEM: Outfit / slot]` or `[OUTFIT_ITEM: Character / Outfit / slot]`

Defines a single garment piece belonging to the current (or referenced) `[OUTFIT]`. Supports the same fields as `[BASE_ITEM]`: `name`, `slot`, `tier`, `description`, `v5_tags`, `suppress`, `prose`, `exposure`, `coverage`, `leaves_exposed`, and `traits`.

#### `[WISHLIST_ITEM]` (removed)

Dressr 1.1.0 dropped wishlists and gifts; it only manages closets now. `[WISHLIST_ITEM]` / `[WISHLIST]` / `[WISH]` blocks in older data are skipped when parsing and no longer exported, so they can stay in the Lorebook or be deleted.

### 5. Valid Enumerations

* **Slots:** `full_body`, `overwear`, `top`, `bottom`, `socks`, `footwear`, `accessory`, `intimate_top`, `intimate_bottom`, `lingerie`, `room_prop`
* **Several accessories:** a character can wear several `accessory` pieces at once (since Dressr 1.4.0, with no limit since 1.16.0, before: 6). Give each accessory its own line in `[BASE_OUTFIT]` or `[OUTFIT]` (`accessory: Glasses | round glasses`, then `accessory: Necklace | silver necklace`), or its own `[BASE_ITEM: accessory]` or `[OUTFIT_ITEM: accessory]` block. Every other slot still holds one piece.
* **Accessory slots:** since Dressr 1.17.0, an accessory can name the place where it is worn. An accessory takes the place of a worn one with the same accessory slot. In a line, write it in parentheses: `accessory (neck): Pearls | pearl necklace`. In a `[BASE_ITEM: accessory]` or `[OUTFIT_ITEM: accessory]` block, add the line `accessory_slot: neck`. Known names are `head`, `hair`, `eyes`, `face`, `ears`, `neck`, `shoulders`, `chest`, `back`, `arms`, `wrist`, `hands`, `finger`, `waist`, `thigh`, `ankle` and `bag`. Any other short text also works, such as `left wrist`. Write `none` for an accessory that goes on next to all others. Without an accessory slot, Dressr chooses one by the name of a new piece, and a piece that it already has keeps its own.
* **Tiers:** `everyday`, `dressy`, `cosplay`, `intimate`
* **Outfit Categories:** `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `uniform`, `intimate`

### 6. Mapr Auto-Match Tips

With **Match outfits to the place** on in Dressr **⚙️ Opts** (default `On` since Dressr 1.18.0), Dressr listens for the outfit hint (`suggestedOutfitCategory`) that a location app such as Mapr sends on Hook D for the place of a character. A saved `[OUTFIT]` whose `category` matches the hint then goes on. Dressr picks one that the character did not wear lately, and changes nothing when the clothes already match. A location uniform or an outfit from another app stays on.

With **Generate a missing outfit with AI** on (Dressr 1.13.0, default `Off`), a character who arrives at a place whose category has no saved outfit gets one from ✨ Generate Outfit. The place name goes to the model as a note. One generation runs at a time. With Match outfits to the place on, the new outfit goes on if the character is still at a place of that category. Each new outfit uses one AI generation, and a failed one waits 30 minutes before the same character and category try again. A character in a uniform, or in an outfit from another app, gets no new outfit.

#### Category Mapping Reference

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

#### Best Practices for Mapr + Dressr

* **Define one outfit per core category:** Giving each character a saved `[OUTFIT]` for `casual`, `loungewear`, `sleepwear`, and `office` covers the vast majority of daily Mapr schedule transitions automatically.
* **Order matters:** Dressr equips the **first** saved outfit matching the category. Place your preferred default outfit for a category above alternate looks of the same category in your `<<<DRESSR_DATA>>>` block.
* **Uniforms always win:** If a Mapr location has an active Staff, Student, or Everyone uniform (priority 75), Dressr will not override it on arrival. Once the character leaves and removes the uniform, Dressr's outfit layer (priority 60) resumes cleanly.
* **Pair with `<<<MAPR_DATA>>>`:** You can set `outfit_hint: pool` or `outfit_hint: activewear` on any `[LOCATION]` in `<<<MAPR_DATA>>>` to trigger a specific Dressr `[OUTFIT]` category on arrival.

### 7. Complete Example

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

### 8. Profile Dress Rules (`## dressr:`)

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

#### What a rule does

Dressr follows the rules each time it generates pieces: ✨ Generate Outfit, Base from Lore, and the per-slot ✨ Gen. Pieces made earlier do not change.

1. Dressr sends every rule to the model as a hard rule.
2. Dressr checks the pieces that come back. A piece that breaks a known rule is taken out, and Dressr asks the model once more for that slot.
3. If the new piece still breaks a rule, Dressr uses a plain piece that keeps every rule.

Word checks look at each piece's name and tags. A piece with an unclear name can pass a check. So the model prompt does most of the work, and the code check catches the rest.

#### Rules for one category

Put a category and a dot before a rule to limit it to ✨ Generate Outfit in that category:

```text
## dressr:pool.never_bikinis dressr:office.always_skirts dressr:casual.no_bra
```

* Categories: `casual`, `loungewear`, `office`, `formal`, `activewear`, `pool`, `sleepwear`, `seasonal`, `cosplay`, `uniform`, `intimate`.
* Short names also work: `swim` (pool), `work` (office), `sleep` (sleepwear), `lounge` and `home` (loungewear), `gym` (activewear), `school` (uniform).
* A rule with no category applies everywhere. Base from Lore and the per-slot ✨ Gen use only the rules with no category.

#### Underwear rules

| Rule | Effect |
| --- | --- |
| `no_bra` (also `braless`) | Never a bra. `intimate_top` stays empty. A bikini top for swimming is allowed. |
| `no_panties` (also `commando`) | Never underwear bottoms. `intimate_bottom` stays empty. A bikini bottom is allowed. |
| `no_underwear` | Both of the above. |
| `always_bra`, `always_panties`, `always_underwear` | The piece is always made, even when the model wants to leave it out. A one-piece swimsuit or bodysuit still needs no underwear. |
| `never_thongs` | No thongs or G-strings. |
| `never_lingerie` | No teddies, garters, corsets, bustiers or babydolls. |

#### Garment rules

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

#### Shoe rules

| Rule | Effect |
| --- | --- |
| `never_heels`, `never_boots`, `never_sandals` | No shoes of that kind. `never_sandals` also covers flip-flops and slides. |
| `always_heels`, `always_flats`, `always_boots` | Any shoes are of that kind. `always_flats` means any shoes but heels. |
| `always_sneakers` | Any shoes are sneakers. This rule also applies to Activewear outfits. |
| `barefoot_at_home` | Loungewear and Sleepwear outfits have no shoes, slippers or socks. |

#### Material rules

| Rule | Effect |
| --- | --- |
| `never_leather` (also `vegan`) | No leather, suede or nubuck. Faux or vegan leather is fine. |
| `never_fur` | No real fur or shearling. Faux fur is fine. |
| `never_wool` | No wool, cashmere, merino, mohair, angora or tweed. |
| `never_silk`, `never_latex` | No piece of that material. |

#### Color and pattern rules

| Rule | Effect |
| --- | --- |
| `never_color=pink,yellow` | No piece names these colors. |
| `only_colors=black,grey,purple` | Every color word on a piece must be on the list. `grey` also allows charcoal. A piece with no color word passes the code check, so the model gets this rule as well. |
| `never_prints` | Solid colors only: no florals, plaids, stripes, polka dots, camo or other patterns. |
| `never_logos` | No logos, graphic tees or band tees. |

#### Modesty rules

| Rule | Effect |
| --- | --- |
| `modest` | No low necklines, cleavage, mini skirts, short shorts, or sheer, cropped, backless or cut-out pieces. |
| `always_long_sleeves` | The top or dress has long sleeves, or a long-sleeved layer goes in `overwear`. |
| `always_hijab`, `always_headscarf` | The `accessory` slot holds a hijab or a headscarf. |

* `modest` does not apply to Pool, Sleepwear and Intimate outfits.
* `always_long_sleeves` does not apply to Pool, Sleepwear, Intimate and Activewear outfits.
* `always_hijab` and `always_headscarf` apply to every outfit but Sleepwear and Intimate. A Pool outfit can use a `pool.` rule to change this.

#### Sleep rules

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

#### Exemptions in short

The `always_` garment and shoe rules do not apply to Pool, Sleepwear, Intimate and Activewear outfits. The `never_` rules, the material rules and the color rules apply to every outfit.

#### Style rules (passed to the model only)

| Rule | Effect |
| --- | --- |
| `style=dark_academia` | The model dresses the character in this style. |
| `presents=masculine` | The model dresses the character in a masculine (or `feminine`, `androgynous`) way. |
| `colors=black,navy` | The model prefers these colors. |

Any other `dressr:` word also goes to the model as a hard rule in plain words, with `_` read as a space. Dressr does not check these in code.

#### Signature items belong in appearance tags

Do not use a rule for an item that a character always has, such as glasses, a choker, a scarf or a hair clip. Put the item in the character's appearance tags instead. Reasons:

* Appearance tags reach every image, even when the character wears an outfit made before the rule.
* Appearance tags stay when an outfit changes, so the item never comes off by mistake.

`always_hijab` and `always_headscarf` are the exception, because they change how the rest of the outfit looks and Dressr checks them in code. A character who keeps a head covering on in every scene can also have it in the appearance tags.

#### Rules in Dressr Data and in the Closet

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

#### Other apps

The `## app:rule` form is open to other apps. An app reads only the lines that use its own prefix, so `## mapr:...` lines do not affect Dressr.
