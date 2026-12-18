# Streamr Lorebook Data Format (`<<<STREAMR_DATA>>>`)

**Target version:** NAIPhone external app Streamr 1.43.0 or newer.

A `<<<STREAMR_DATA>>>` block keeps Streamr's channel data in the Lorebook as plain text. Streamr reads the blocks with no AI call. The same block form works in Dressr (`<<<DRESSR_DATA>>>`) and Mapr (`<<<MAPR_DATA>>>`).

## 1. Setup

1. Make a new Lorebook entry, for example `Streamr Data: Cast`.
2. Turn the entry off (Enabled: off), and give it no activation keys. The story AI then never reads the entry.
3. Start the entry with `## APP IGNORE`. Put the sections between `<<<STREAMR_DATA>>>` and `<<<END_STREAMR_DATA>>>`.

A block can also sit inside a character's own entry. Streamr leaves the block out of the lore that it sends to its own AI calls. However, the story AI reads an enabled entry with its block, so a disabled entry is the better place.

## 2. What Streamr does with the blocks

| When | What happens |
|---|---|
| Streamr opens | With "Read <<<STREAMR_DATA>>> blocks" on (the default), Streamr reads the blocks when they changed since the last read. A section's viewers replace the channel's roster, and its gags replace the channel lore. A section with no viewer lines leaves the roster as it is, and the same goes for the gag lines. |
| 📥 Read the Lorebook now | Reads every block again, also with no change. |
| Each stream | The `## streamr:` lines of a section are tags of that character (see [streamr_lorebook_tags.md](streamr_lorebook_tags.md)). The tags work also with "Read <<<STREAMR_DATA>>> blocks" off. |
| Live Sync | With "Live Sync" on, Streamr writes the roster and lore lines of a channel a few seconds after they change. A new roster, an edit in the roster screen and a new gag all count. A channel with no section gets one. |
| Tags menu | With "Write Tags menu changes" on, Streamr writes each tag change. See [streamr_lorebook_tags.md](streamr_lorebook_tags.md). |
| 📝 Write all channels now | Writes the roster and lore lines of every channel, also with Live Sync off. |

The options and buttons are in ⚙️ Settings › 📚 Lorebook Data. NovelAI asks once for the permission to edit the Lorebook.

- A channel with no section goes into your Streamr Data entry, if the Lorebook has exactly one entry with a `<<<STREAMR_DATA>>>` block.
- If the Lorebook has no such entry or several, the channel gets a new disabled entry `Streamr Data: <name>`.
- Streamr never removes a section. A write changes only the roster and lore lines and the tags that changed. Comments and other lines stay.
- A second section of the same channel loses its roster and lore lines at the next write. Its tags and comments stay.

## 3. Form

```
## APP IGNORE
<<<STREAMR_DATA>>>
[CHANNEL: Chloe Park]
## streamr: schedule=evening,night games=stardew_valley
symbols: 💖 | ⭐ | 🌙
viewer: @pixel_panda | power | mod | 1 | Loves cozy games and dares Chloe to play horror. | all lowercase, many emojis
viewer: @quietfox | regular | none | - | A shy lurker who types once an hour. | short lines
gag: Chat calls the cat "the manager" | cat, pet | Stream #3 | pinned
<<<END_STREAMR_DATA>>>
```

- `[CHANNEL: Name]` starts a section. `[CHARACTER: Name]` and `[STREAMER: Name]` work the same way.
  - The name is an entry name, a first name that only one entry has, or an entry ID.
  - The player's own channel uses the name of the persona's entry. The main persona has no entry, so its channel is `[CHANNEL: __PROTAGONIST__]`.
- `## streamr:` lines hold the channel's tags, in the same form as in a character's entry.
- Other lines that start with `#` are comments.
- `symbols: a | b | c`: the three symbols of the channel.
- `viewer:` has six fields, separated by `|`:
  1. Handle.
  2. Tier: `power` or `regular`.
  3. Badge: `mod`, `vip`, `sub` or `none`.
  4. Symbol: `1`, `2` or `3` for one of the three symbols, or `-` for none.
  5. Persona: what the viewer is like and what they want.
  6. Typing style.
  
  Up to 30 viewers count. A roster from the Lorebook counts with fewer than 30 viewers, and Streamr makes no new roster over it.
- `gag:` has up to four fields, separated by `|`:
  1. The gag, in one line (at most 90 characters).
  2. Words that fit the gag.
  3. Where the gag started, such as `Stream #3`.
  4. `pinned`, for a gag that never drops out of a full list.
  
  Up to 8 gags count. Streamr keeps the use counts of a gag whose text stays the same.
- A `|` inside a field is not possible. Streamr writes a space in its place.
