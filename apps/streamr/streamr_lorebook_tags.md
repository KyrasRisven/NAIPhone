# Streamr lorebook tags

Streamr reads `streamr:` tags from a character's own lorebook entry, or from a separate entry that names the character (see "Tags in a separate entry"). The first version of this list (for Streamr 1.9.7) was a proposal. This version describes what Streamr 1.12.11 does with each tag. Streamr builds every part of the proposal since 1.10.0.

## Decisions

These answers apply to the whole list:

1. `never_streams` does not hide the character. The Lobby shows the line "Name never starts a stream on their own." The Live button stays disabled, unless the Settings option "I decide when a stream ends" is on.
2. Code tags also go to the AI prompt, so the AI knows the reason for each limit.
3. For guests, the guest's own entry decides whether they join a stream. The streamer's entry decides whether guests are welcome, and what the streamer wants from guests (see `wants_from_guests`).
4. The Settings option "Use streamr: tags from lorebook entries" turns all lorebook tags off. It is on by default.
5. The debug log lists every unknown tag, every unknown scope, and every value that a tag does not accept. The player sees no message.

## Tag format

- A tag sits on a line that starts with `##`. NovelAI treats such a line as a comment, so the story AI never reads it.
- Two forms work, and they can mix:
  - Inline, like Dressr and Mapr: `## streamr:never_lewd streamr:schedule=evening,night`
  - Prefix once: `## streamr: never_lewd schedule=evening,night`
- `name` alone is a flag. A flag also accepts `=true`, `=yes`, `=false`, or `=no`.
- `name=value` holds one value or a comma list.
- A value with spaces uses quotes (`greeting="hi chat!"`) or underscores (`games=stardew_valley`). The app turns underscores into spaces, except inside quotes.
- A `scope.` prefix limits a tag to one scope: `lewd.max_spiciness=3`. A scoped value replaces the plain value inside that scope.
- Tag names are not case sensitive.

## Tags in a separate entry

The tags can sit in a separate lorebook entry instead of the character's own entry (since Streamr 1.42.0).

- Add `for=Name` to the tags of the separate entry: `## streamr: for=Chloe schedule=night games=minecraft`
- `for=` takes an entry name, a first name that only one entry has, or an entry ID. A comma list gives the same tags to more characters: `for=Chloe,Maya`.
- A name with spaces uses quotes or underscores: `for="Chloe Park"` or `for=Chloe_Park`.
- When the character's own entry and a separate entry set the same tag, the character's own entry wins.
- A separate entry is never a character of its own. It can stay disabled, because a disabled entry still counts.
- With debug on, the log names each `for=` value that matches no single character entry.
- The VTuber edit screen saves to the entry that holds the VTuber tags now. With no VTuber tags yet, it saves to a separate entry that names only this character, if one exists. Else it saves to the character's own entry.

## Tags in Streamr Data and the Tags menu

Since Streamr 1.43.0, a `## streamr:` line can also sit in a character's `[CHANNEL: Name]` section of a `<<<STREAMR_DATA>>>` block. [streamr_lorebook_data_format.md](streamr_lorebook_data_format.md) describes these blocks.

- When more than one place sets the same tag, the first place in this list wins:
  1. The character's own entry.
  2. The character's `[CHANNEL]` section.
  3. A separate entry with `for=`.
- The 🏷️ Tags button on the character's ✏️ page opens the Tags menu. The menu shows every tag as a switch, a choice or a field, for all streams or for one scope. Next to each tag, the menu shows where its value comes from.
- A change in the Tags menu saves in Streamr at once, and it wins over the Lorebook.
- With "Write Tags menu changes to the ## streamr: tags in the Lorebook" on in ⚙️ Settings › 📚 Lorebook Data, Streamr writes each change to the Lorebook a few seconds later:
  - It goes to the place that holds the tag now: the own entry, a separate entry that names only this character, or the `[CHANNEL]` section.
  - A tag that no place holds yet goes into the character's `[CHANNEL]` section. A character with no section gets one.
  - A separate entry that names more than one character never changes. So "Not set" cannot remove a tag that comes from such an entry. Set the tag to another value, or use "Off" for a flag.
- With the option off, the changes stay in Streamr. The ↺ button next to a tag drops its change.

## How the app reads the tags

- With "Use streamr: tags from lorebook entries" off in Settings, the app ignores every tag.
- The app reads all lorebook entries through the host, and it keeps the result for 60 seconds. An entry without `streamr:` in its text has no tags. A disabled entry still counts, the same as in Dressr and Mapr.
- After a failed read, the app keeps the last good tags (or none) for 60 seconds, so a slow host does not stall each read.
- With debug on, the app reads the entries again at each stream start. Then it writes each character's tags and each warning to the script log (decision 5).
- A value that a tag does not accept counts as "not set". For a tag that takes one value, only the first value counts.

## How a tag takes effect

Each tag below has one of these kinds:

| Kind | Meaning |
|---|---|
| Code | The app enforces the tag. The AI cannot overrule it. The AI prompt also gets the rule (decision 2). |
| Prompt | The app adds the tag to the AI prompt as a rule in plain words. |
| Both | The app enforces part of the tag and also tells the AI. |

The beat prompt gets the streamer's prompt rules as a "STREAMER PROFILE" block, and the guests' rules as a "GUEST PROFILE" block.

## Scopes

| Scope | Applies when |
|---|---|
| `chatting.`, `gaming.`, `irl.`, `asmr.`, `cosplay.`, `fitness.`, `story.`, `lewd.`, `location.`, `clothing.` | The stream uses that type. On a Location or From Outfit (`clothing`) stream, the scope of its planned style also counts on each beat. |
| `private.`, `vip.` | The stream is a 1-on-1 stream of that type. |
| `bg.` | The location planner checks a background stream, or a background stream runs before the player watches it. |
| `guest.` | The character is a guest on someone else's stream. |
| `morning.`, `afternoon.`, `evening.`, `night.` | The phone clock is in that part of the day: morning 5–11, afternoon 12–16, evening 17–21, night 22–4. |
| `weekday.`, `weekend.` | The phone date is Monday to Friday, or Saturday and Sunday. |

The app merges the scopes in this order, and a later scope wins: day type, part of day, planned style, stream type, `bg.`, `guest.`. The Lobby rows, the Director, and the Poll button use the same time scopes as a beat (since 1.11.2).

The phone clock has no weekday, so the app works it out:

- Clock on with date tracking: the clock's month and day in the current real year.
- Clock on without date tracking: the phone day count, where day 0 is a Monday.
- Clock off: the real date and hour.

## 1. Going live

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `never_streams` | flag | Code | Background streams skip the character. The Lobby shows the line under their name. The Live button stays disabled, unless "I decide when a stream ends" is on (decision 1). |
| `never_background` | flag | Code | Background streams skip the character. Only the player can start their streams. |
| `bg_chance` | `never`, `low`, `normal`, `high`, or 0–100 | Code | The weight of this character in the background pick: `never` 0, `low` 25, `normal` 50, `high` 100. Without the tag, the weight is 50. |
| `schedule` | `morning`, `afternoon`, `evening`, `night` (list) | Code | Background streams start only in these parts of the day. |
| `days` | `weekday`, `weekend`, or `mon`–`sun` (list) | Code | Background streams start only on these days. |
| `declines` | `rarely`, `sometimes`, `often` | Prompt | How easily the character refuses to go live. Only background checks use it. |
| `declines_when` | text list, such as `at_work,with_family` | Prompt | Situations where the character never goes live. Only background checks use it. |
| `streams_from` | `home_only`, `home`, `anywhere`, or place words (list) | Both | Background streams start only from these places. The app compares each place word with the location's name, description, and tags. `home_only` and `home` use the location app's home flag. The planner also gets the list. |
| `never_streams_from` | place words, or `home` (list) | Both | The character declines at these places. |

`streams_from` and `never_streams_from` decide a background stream in code, with no AI call, when a location app tracks the character. Without a tracked place, only the planner prompt gets them.

## 2. Stream type and content

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `styles` | stream types (list) | Both | The allowed stream types. The `location` and `clothing` types always stay allowed, but the planner picks only from the allowed styles. |
| `never_styles` | stream types (list) | Both | Stream types that the character never uses. `custom` blocks both custom types (public and private, since Streamr 1.40.0). |
| `favorite_style` | one stream type | Prompt | The planner prefers this style when it fits the place. |
| `games` | text list | Prompt | Games that the character plays. The planner and the beat prompt get the list. |
| `topics` | text list | Prompt | Topics the character likes to talk about. |
| `avoid_topics` | text list | Prompt | Topics the character changes the subject away from. |
| `stage_persona` | text | Prompt | How the character acts on stream, such as `"bubbly idol voice"`. |
| `title_style` | text | Prompt | How the character names streams. Only the first beat gets it. |
| `greeting` | text | Prompt | The character's usual opening line. Only the first beat gets it. |
| `signoff` | text | Prompt | The character's usual goodbye line. Beats near the planned stop get it. |
| `catchphrase` | text list | Prompt | Lines the character says now and then. |
| `language` | text | Prompt | The main language of the streamer and chat. |

A blocked stream type has these effects:

- **Lobby:** the type chips apply to every row, so they stay visible. A row whose tags block the chosen type shows the line "Name never does Lewd streams" (or similar), and its Live button is disabled.
- **Director:** the type list hides the blocked types, except the current type.
- **Location planner:** the planner only gets the allowed styles. If no style is left, it gets `chatting`.

## 3. Content limits

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `max_spiciness` | 1–5 | Code | The stream spiciness never goes above this value. A value below 4 also blocks the Lewd type, which needs spiciness 4. A message says when the tags change the spiciness that you picked. |
| `min_spiciness` | 1–5 | Code | The stream spiciness never goes below this value. It needs adult content, and it never goes above the other limits. |
| `never_lewd` | flag | Code | The Lewd type is blocked, and spiciness stays at 2 or less. |
| `lewd_private_only` | flag | Code | The Lewd type is blocked. On public streams, spiciness stays at 3 or less. Private and VIP streams have no such limit. |
| `never_undresses` | flag | Both | The app ignores an outfit change that newly shows an undressed tag (such as `topless` or `nude`). The AI gets the rule. |
| `never_shows_face` | flag | Both | The image rules ask for `head out of frame, face out of frame`. The AI gets the rule. A VTuber uses `vtuber` (section 9) in place of this tag, and the face tags drop. |
| `hard_limits` | text list | Prompt | Things the character never does on stream, whatever chat asks. |

The app applies the spiciness limits at the stream start, on each beat, and when you save in the Director. With adult content off, spiciness stays at 1. Above spiciness 2, the streamer and every guest also need a known age of 18 or more from the host's age check (since 1.11.1). The tags cannot override this age check. With debug on, the log says when the tags change the spiciness.

## 4. Length and sign-off

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `duration` | minutes or a range, such as `45-120` | Code | The planned length, from 5 to 720 minutes. On a Location stream, the planner result stays inside this range. On other streams, the app picks a random length in this range. |
| `overstays` | `never`, `sometimes`, `often` | Prompt | How likely the character stays past the planned stop. Beats near the planned stop get it. |
| `early_end` | `never`, `pressing_only`, `easily` | Both | How easily the character ends a stream early. `never` drops the early sign-off rule. `easily` also allows rudeness, a bad mood, or a sudden problem as a reason. |
| `ends_on_harassment` | flag | Prompt | Harassment always makes the character end the stream. The early sign-off rule gets it. |

When "I decide when a stream ends" is on, the streamer never ends a stream, so `early_end`, `ends_on_harassment`, and `signoff` have no effect.

## 5. Guests

The "Entry" column says whose lorebook entry the app reads (decision 3). Since 1.11.2, `max_guests`, `invites_guests=never` and `never_streams_with` also limit the guests that you pick in the Director.

| Tag | Values | Entry | Kind | Effect |
|---|---|---|---|---|
| `joins_streams` | `always`, `often`, `sometimes`, `never` | Guest | Both | How the character answers a guest check. `always` and `never` skip the AI call. `often` and `sometimes` go to the guest check prompt. |
| `guest_stays` | `short`, `normal`, `long` | Guest | Prompt | How long the character stays as a guest before they leave. |
| `noise` | text | Guest | Code | The background noise this character makes when they stay off stream nearby. It replaces the noise that the AI picks. |
| `invites_guests` | `open`, `picky`, `never` | Streamer | Both | Whether the streamer welcomes guests. `never` makes every nearby contact stay out, with no AI call. `open` and `picky` go to the guest check prompt. |
| `wants_from_guests` | list, see below | Streamer | Prompt | What the streamer wants from guests on camera. The guest check and every beat with guests get it. |
| `affection_focus` | `player`, `chat`, `guest` | Streamer | Prompt | Where the streamer's affectionate and intimate words go while a guest is on camera. `player` makes the streamer talk to the player (the viewer) in an intimate way, also while the act with the guest goes on. Without the tag, the prompt says `guest` when `wants_from_guests` has `intimacy`, and nothing otherwise. |
| `max_guests` | 0–3 | Streamer | Code | The guest limit on this character's streams. |
| `streams_with` | contact names (list) | Streamer | Prompt | Contacts the streamer likes as guests. The guest check gets the list. |
| `never_streams_with` | contact names (list) | Streamer | Code | These contacts never become guests on this streamer's streams. A name matches the full name or the first name. |

Values for `wants_from_guests` (a list, so a streamer can want several):

| Value | What the streamer wants from a guest |
|---|---|
| `humor` | Jokes, bits, and a laugh for chat. |
| `banter` | Quick teasing back and forth. |
| `chemistry` | Visible friendship or flirting that chat can enjoy. |
| `intimacy` | Real closeness with the guest: affection, romance, and physical intimacy that the streamer means. The streamer's feelings go to the guest. The spiciness limits still apply. |
| `encounter` | An adult encounter with the guest on stream, with no romance implied. The guest is a partner for the act, and the streamer's affection and talk can stay with the viewer or chat (see `affection_focus`). It needs the adult gates below. |
| `showing_off` | A guest who makes the streamer look good, or whom the streamer shows off to chat. |
| `support` | Help with the stream: reading chat, running the game, holding the camera. |
| `collab` | A partner for the activity, such as co-op games, a workout, or cooking together. |
| `drama` | Arguments, rivalry, and tension for views. |
| `teaching` | A guest who explains or learns something on camera. |
| `background` | A quiet presence: the guest stays in frame but rarely talks. |

`encounter` and `affection_focus` need all of these gates:

1. The adult content setting is on.
2. The stream spiciness is 4 or more, the same as the Lewd type.
3. The host's age check passes for every character involved. Streamr uses the standard host RPC `isAdult` with `contactIds` (one call for all of them). That RPC runs the main script's own age check (`isContactKnownAdult`).
   - On a beat, the check covers the streamer and every guest on camera.
   - With `affection_focus=player`, it also covers the player's persona, because the intimate words go to the player.
   - In a guest check, it covers the streamer and that guest.
   - The host returns `true` only for a known age of 18 or more, from the character sheet or the lorebook entry ("Age: N"). An unknown age returns `false`, so it fails the gate.
   - The RPC ignores the adult content setting, so gate 1 stays a separate check.

When a gate fails, the app drops these values for that beat. Once per stream and reason, a message tells the player why, for example "Kai has no known age of 18 or more". With debug on, the log also has the reason. The app checks the gates again on each beat, because guests can join or leave.

With a `guest.` scope, the guest's own entry can also set how they act on someone else's stream, for example `guest.stage_persona="shy, lets the host talk"`.

## 6. Audience and chat

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `audience` | `tiny` (5–40), `small` (40–250), `medium` (250–1,500), `large` (1,500–9,000), `huge` (9,000–60,000), or a range such as `50-300` | Code | The stream starts in the lower half of the range. After that, the viewer count stays between half the low end and 1.5 times the high end. Private and VIP streams keep 1 viewer. |
| `fanbase` | text | Prompt | Who watches, such as `"cozy gamers"`. The viewer roster prompt and the beat prompt get it. |
| `chat_mood` | `wholesome`, `supportive`, `chaotic`, `toxic`, `thirsty` | Prompt | The usual tone of live chat. Public streams only. |
| `mods` | `strict`, `normal`, `lax` | Prompt | How chat moderators react to rude messages. Public streams only. |
| `crowd_tips` | `low`, `normal`, `high` | Code | The crowd tips toward a goal: `low` gives 40%, `high` gives 200%. |
| `handle` | text | Code | A fixed channel handle in place of the generated one. The app adds `@` and turns spaces into underscores. The Lobby shows it too. |
| `sub_emojis` | emoji list | Code | Up to 3 emojis that replace the channel's generated symbols when the app builds the viewer roster. |

## 7. Camera and setup

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `camera` | `webcam`, `phone` | Code | The start camera for streams that the location planner does not set. A webcam always sits on a desk. |
| `phone_hold` | `carrying`, `set_down` | Code | The start phone mode for streams that the location planner does not set. |
| `aspect` | `16:9`, `9:16`, `1:1` | Code | The image shape. It counts until you tap an image shape in the Lobby, and a message says when it sets the shape. Background streams always use it. |
| `setup` | image tags | Prompt | The image rules ask for these tags on every frame, such as `cat ear headphones, ring light`. |
| `room` | image tags | Code | The background tags for streams from home: every stream type except Location, and a Location stream when the location app says that the character is at home. |

## 8. Polls, goals, and Hex

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `polls` | `never`, `rare`, `normal`, `often` | Both | How often the streamer can open a chat poll on their own (see below). `never` also blocks the Poll button. |
| `goals` | `never`, `rare`, `normal`, `often` | Both | How often the streamer can set a tip goal on their own (see below). `never` also removes the tip goal when you save in the Director. |
| `goal_ideas` | text list | Prompt | Ideas for the goal generator in the Director, and for the streamer's own goals. |
| `hex_reaction` | `hides`, `panics`, `embraces`, `plays_along` | Prompt | How the character acts when a Hex hits them live. Beats with an active Hex get it. |

**Streamer polls and goals (1.9.9).** On some beats, the beat prompt offers the streamer a poll or a tip goal. The AI decides whether the streamer uses the offer. When the streamer uses it, the model writes one of these lines:

- `NEW_POLL: question | option | option` (2 to 4 options)
- `NEW_GOAL: reward | credits` (100 to 5,000 credits)

The chance of an offer on each beat:

| Tag value | Poll offer | Goal offer |
|---|---|---|
| `never` | 0% | 0% |
| `rare` | 4% | 6% |
| no tag, or `normal` | 10% | 15% |
| `often` | 25% | 35% |

These rules limit the offers:

- Only public streams get offers.
- A poll needs no open poll. The first beat and the poll-result beat get no poll offer.
- A goal needs no goal, or a goal that chat already reached.
- A streamer poll works like a player poll. It closes by itself after 4 beats.

## 9. VTuber

A VTuber streams as an animated avatar. Chat sees the avatar, not the real person. These tags go in the streamer's own entry. A guest's entry can use them with the `guest.` scope, for a guest who joins as an avatar.

| Tag | Values | Kind | Effect |
|---|---|---|---|
| `vtuber` | `full`, `hybrid` | Both | `full`: the stream only ever shows the avatar, and the app sends no reference image of the real character. `hybrid`: the avatar is normal, but the streamer can switch to a real camera. A hybrid stream keeps the reference image. Without this tag, the streamer shows their real self. |
| `vtuber_name` | text | Both | The avatar's name. The stream header, the Lobby, the default stream title, and the streamer's poll and goal messages use it. The planner and the beat prompt use it for titles, and the prompt tells chat to use it. The lore still uses the real name. |
| `avatar` | image tags | Prompt | How the avatar looks, such as `fox ears, silver hair, shrine maiden outfit`. The image rules ask for these tags in place of the real look. |
| `avatar_style` | `live2d`, `3d`, `pngtuber` | Prompt | The kind of avatar. The image rules ask for the frame tags `virtual youtuber, <style>, stream overlay`. The default style is `live2d`. |
| `avatar_outfits` | text list | Both | Named avatar outfits, such as `default,swimsuit,new_year`. The Director has a button for each outfit, and the first one is the default. The prompt says which outfit the avatar wears. The OUTFIT line still lists the real clothes. |
| `avatar_lore` | text | Prompt | The avatar's story, such as `"a 500-year-old fox spirit"`. The streamer stays in this role on stream. |
| `face_reveal` | `never`, `teased`, `planned` | Prompt | `never`: the real face never shows. `teased`: the streamer jokes about a reveal but never does it. `planned`: a reveal can happen as a stream event. |
| `hand_cam` | flag | Both | A real camera shows only the hands. On a full VTuber stream, the image rules ask for a small hand cam inset. |

**How a VTuber stream changes:**

- **Images:** the frame shows the stream screen: the avatar with overlay tags. A full VTuber sends no reference image of the real character. A guest with `guest.vtuber=full` sends no reference image either. On a full VTuber stream, no guest sends a reference image.
- **Outfits and Hex:** the prompt says that a real clothing change or a Hex does not show on the avatar. The streamer's voice and reactions can still give it away.
- **Location streams:** away from home, the planner tells a full VTuber to use an avatar phone app or an audio-only stream over a still avatar image. A background check can also decline.
- **Guests:**
  - A guest with a `guest.vtuber` tag gets the VTuber rules in the guest profile. The guest check says that the guest joins as their avatar.
  - On a full VTuber stream, a guest without a `guest.vtuber` tag stays off camera. Chat only hears their voice. The image has no character block for that guest, and the subject tags do not count them.
- **Early sign-off:** a leak of the streamer's real face, name, or address counts as a pressing reason to end the stream.
- **Lobby:** the Lobby shows the avatar name, and a smaller line "VTuber · real name".

**Edit screen and model (1.12.0):**

- The ✏️ button on a Lobby row opens the character's edit screen. The VTuber choice (Off, Full, Hybrid) and the fields below it read and write the tags of this section in the character's own lorebook entry. A save replaces the old VTuber tags with one `## streamr:` line and keeps all other tags, also scoped ones such as `guest.vtuber`. Streamr asks for the lorebook permission on the first save.
- The model section makes a base avatar and 7 emotion images (happy, sad, angry, scared, surprised, disgusted, smug) at 832 x 1216, the best portrait size with no Anlas cost. The prompt fills itself from `avatar`, `avatar_style`, and the name, and every model image gets `transparent background`. Streamr keeps the model images in its own storage, not in the lorebook.
- **Reference image:** the emotion images use the base avatar as their reference image. This needs bridge 8.4.21 or later, and the base avatar on the same device.
- **Overlay model:** on a full VTuber stream, the model shows on top of the stream image at the bottom right. Streamr writes the stream image itself, with no character and no place: a still background for most streams, or a screenshot of the game on a Gaming stream. The still background changes only at the start or when you ask for a new image. Each beat, the AI picks the model's emotion, and the model changes also when Auto-Cam is on Hold, because that needs no image generation. An emotion with no image shows the base avatar. A hybrid VTuber does not use the overlay.
- **Keep Kayfabe:** the story and the chat treat the avatar as the only person there is. They never name or describe the human behind it: no real name, body, hands, clothes, or room. The rules about a face reveal and a hand cam stay out, and a hybrid VTuber stays on the avatar. This works for the streamer and for a VTuber guest. The setting lives on the edit screen, not in the lorebook.
- **Real clothes:** a full VTuber's real clothes (the tracked OUTFIT) never go into the stream image. The same holds for a hybrid VTuber with Keep Kayfabe. The avatar wears its own look or avatar outfit, and an overlay stream image has no clothing tags at all.
