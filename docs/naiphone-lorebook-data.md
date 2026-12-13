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
- Load skips Bloomr profiles and Lustron creators under 18. The age comes from the Bloomr `age`, the character sheet or the lorebook entry.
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

### `[CONTACT: Name]`

| Field | Type | Meaning |
| ----- | ----- | ----- |
| `name` | text | Name in the contact list. |
| `activation_tags` | text | Activation Tags for pictures (name, series, visual traits). |
| `gender` | text | `male`, `female` or empty. |
| `avatar` | picture | Profile picture. Save writes it to the pictures entry (section 6). |
| `avatarPrompt`, `avatarColor`, `avatarDecryption` | text | Profile picture prompt, placeholder color, and what others see on the picture. |
| `imageNegativeTags`, `styleOverride` | text | Per-contact negative tags and style for pictures. |
| `forceTags`, `banTags`, `banWords` | text | Picture tags to add, picture tags to remove, and words the character never writes. All are comma lists in one line. |
| `replyLanguage`, `localContext` | text | Reply language, and the circumstances of the chat. |
| `emojiType` | text | `eastern`, `unicode`, `western` or `simple`. |
| `emojiFrequency`, `replyVerbosity`, `textingStyle` | number | Emoji use (-1 is Auto), word limit, and texting style (0 to 4). |
| `inContacts`, `contactVisible`, `contextVisible`, `isOffline` | true/false | Shown in the contact list, visible, in context, offline. |
| `allowRoleplay`, `narrateActions`, `enableVoice`, `soloPhotos`, `appendLoreTraits`, `strengthenLocalContext` | true/false | Chat options from the character page. |
| `scrollrActivity`, `lustronActivity`, `messengerInboxActivity` | true/false | Background activity in each app. |
| `lorebookAwareness`, `chatsAwareness` | list | Extra lorebook entry ids and chat ids that the character knows. |
| `textRules` | JSON | Texting rules, for example `{"caps":"lower","emoji":"never"}`. |
| `sheet.<field>` | text | One field of the character sheet, for example `sheet.age`, `sheet.hair_color`, `sheet.personality`. The field names are in the sheet editor: fullName, gender, age, occupation, height, weight, build, hairColor, hairStyle, eyeColor, skinTone, marks, clothing, personality, habits, smoke, drink, vices, kinks, abilities, fears, motivations, goals, hobbies, notes. |
| `stat.<id>` | number 1-10 | A sheet stat: `warmth`, `temper`, `confidence`, `jealousy`, `honesty`, `intellect`. |
| `sheet.replace`, `sheet.daily_outfit` | true/false | The sheet replaces the lorebook entry, and the character gets a new outfit each day. |
| `keys` | list | Keys of the lorebook entry. Load uses this field only when it makes the entry. |
| `lore` | text | Text of the lorebook entry. Load uses this field only when it makes the entry. |

Save leaves out group chats. For your own profile, Save writes only `avatarDecryption` and the picture, with `lorebook_id: __PROTAGONIST__`. Load puts them on your profile, whatever its name.

### `[BLOOMR: Name]`

| Field | Type | Meaning |
| ----- | ----- | ----- |
| `name`, `sex`, `location`, `bio` | text | Profile text. |
| `age` | number | Age. Under 18 is skipped. |
| `interests` | list | Interests. |
| `popularity`, `spiciness` | number | Popularity score and spiciness (1 to 5). |
| `image` | text | Photo prompt. |

### `[LUSTRON: Name]`

| Field | Type | Meaning |
| ----- | ----- | ----- |
| `name`, `description`, `direction` | text | Creator name, bio, and what the account posts about. |
| `spiciness`, `income` | number | Spiciness and income. |
| `active`, `freeAccess` | true/false | Account is active, and you see its posts without paying. |
| `fetishes`, `fetish`, `peers`, `tiers`, `collab`, `trivia` | list | The lists from the creator profile. Tiers usually have commas, so put one tier on each line. |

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
activation_tags: mira (oc), long red hair, green eyes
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
