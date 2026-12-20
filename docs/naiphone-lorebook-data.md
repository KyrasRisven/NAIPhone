# NAIPhone Lorebook Data Format (`<<<NAIPHONE_DATA>>>`)

**Target version:** NAIPhone 9.1.5 and later.

NAIPhone can keep your contacts, Bloomr profiles and Lustron creators as plain text in a lorebook entry. NAIPhone reads and writes this text itself, with no AI calls. Mapr (`<<<MAPR_DATA>>>`) and Dressr (`<<<DRESSR_DATA>>>`) use the same idea.

Use the entry for these jobs:

- Move contacts and profiles to another story.
- Keep a copy of them in the lorebook.
- Let a player or another AI write contacts and profiles by hand.

## 1. Buttons

The buttons are in **Settings › Data › Data Management**, under "Lorebook data".

| Control | What it does |
| ----- | ----- |
| **Save to Lorebook** | Writes all contacts, Bloomr profiles and Lustron creators to an entry with the title `NAIPhone Data`. If that entry exists, NAIPhone replaces its text. Otherwise, NAIPhone makes a new entry, turned off, with no keys. Profile pictures go to a second entry, `NAIPhone Data (pictures)`. See section 6. |
| **Load from Lorebook** | Reads every `<<<NAIPHONE_DATA>>>` block in the lorebook and merges it into the phone. |
| (permission) | The first Save, and a Load that makes a lorebook entry, ask NovelAI for the "Modify Lorebook Entries" permission. Without it, Save stops and Load skips contacts that need a new entry. |
| **Load changed lorebook data when the phone opens** | On by default. The first time the phone opens in a session, NAIPhone loads the blocks if their text changed since the last save or load. A hash of the text tells NAIPhone if the text changed. |
| **Keep lorebook data out of the story file** | Off by default (9.1.11 and later). With it on, the story file does not keep a value that equals the value in the blocks. Each session, NAIPhone reads the blocks and fills those values in. A value that you change in the phone differs from the block, so the story file keeps it until the next Save. Only text, lists and pictures leave the story file. Names, numbers and true-or-false fields stay. Keep the entries while this is on: a value that the blocks lose shows as empty until the block has it again. Turn the option off, and the full data goes back into the story file. |
| **Auto-save to Lorebook** | Off by default (9.1.11 and later). Set an interval from 5 to 60 real minutes, in steps of 5. At each interval, NAIPhone runs Save to Lorebook by itself, with no message. It skips the save when the entries already hold the same text, and waits while a generation, a Save or a Load runs. It never asks for the permission: press Save to Lorebook once by hand. If the blocks changed outside the phone since the last Save or Load, the auto-save waits until you Load or Save by hand. It works with **Keep lorebook data out of the story file** on or off. |

## 2. Keep the entry away from the story AI

1. Turn the entry off (`Enabled: Off`).
2. Leave its keys empty.
3. Keep **Force Activation** off.
4. Start the text with `## APP IGNORE`, so other NAIPhone apps skip the entry.

**Save to Lorebook** sets all four of these for you.

## 3. How Load merges

- A record matches an existing contact or profile by `lorebook_id`.
- Without a `lorebook_id` match, a record matches by name. The match ignores upper and lower case.
- A field that the block leaves out keeps its value in the phone. A field in the block replaces the value in the phone.
- Load never deletes a contact or a profile.
- A contact needs a lorebook entry. If the story has no entry with that id or name, Load makes one from the `lore` and `keys` fields. Without `lore`, Load skips the contact.
- A Bloomr profile or Lustron creator needs a contact or a lorebook entry in this story. Otherwise, Load skips it.
- Load skips Bloomr profiles and Lustron creators without a known age of 18 or more, unless `sheet.adult_override: true` is set. The age comes from the character sheet or the lorebook entry.
- A new or changed Bloomr `image` prompt takes a new photo.
- If several blocks name the same record, the later block wins. Blocks are read in the order of their entry ids.

## 4. Syntax

- The data sits between `<<<NAIPHONE_DATA>>>` and `<<<END_NAIPHONE_DATA>>>`. One entry can hold more than one block.
- A line that starts with `#` or `//` is a comment.
- A section header in square brackets starts a record: `[CONTACT: Name]`, `[BLOOMR: Name]` or `[LUSTRON: Name]`.
- A field is `key: value`. Keys ignore case, spaces, `_` and `-`. As a result, `activation_tags`, `Activation Tags` and `activationtags` are the same key.
- **Text on several lines:** write `key:` and put the lines under it, each indented by 2 spaces. Empty lines inside the text are kept.
- **Lists:** write `a, b, c` on one line. If an item has a comma in it, write `key:` and put one item on each indented line under it.
- **True or false:** `true`, `yes`, `on`, `1` or `false`, `no`, `off`, `0`.

## 5. Fields

Every section can have `lorebook_id` (alias `id`), the id of the character's lorebook entry. The name in the header is used when the section has no `name` field.

### 5.1 Rules for an AI that writes this block

- Write only the fields that you know. A field that the block leaves out keeps its value in the phone, so an empty guess is worse than no field.
- Never write `key:` with nothing after it by accident. For a text field, an empty value clears the value in the phone. Load never clears `name`.
- Copy `lorebook_id` from the lorebook entry when you know it. Otherwise, leave it out and give the exact entry name in the header.
- Use the value forms in the tables below: numbers as digits, true or false as `true` or `false`, lists as comma lists.
- Keep the field names in English, as the tables show them. Values can use any language.
- Do not invent fields. Load ignores a key that it does not know, without a warning.

### 5.2 `[CONTACT: Name]`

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

### 5.3 Character sheet fields (`sheet.<field>` and `stat.<id>`)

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

### 5.4 `[BLOOMR: Name]`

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

### 5.5 `[LUSTRON: Name]`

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

## 6. Profile pictures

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

## 7. Example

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
