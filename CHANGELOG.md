# Changelog

Newest first. The same notes show in the phone after an update. These are for players: new features, changes and fixes. Backend, API and repo changes are in [DEV_CHANGELOG.md](DEV_CHANGELOG.md).

## 9.1.8
- New in Streamr 1.14.0: go live on your own channel. Tap 🔴 Go Live in Streamr, then pick a title (✨ Spark suggests one), a category, a webcam or your phone, a VTuber avatar (with a secret identity if you want), the people in your room who are on camera, guests on a call, a tip goal and a poll. The AI never writes your words or actions: you Say and Do things in the Host Dock, or tap ▶ Let Chat Run, and the AI writes your guests, viewers, tips and chat. Mute the mic or pause the camera, and chat reacts only to what it can hear and see. Your stream shows in the Location Chat with a 🔴 YOU ARE LIVE pill, and the people there know who is on camera and whether the mic is live. A phone stream follows you to a new place. If you leave the desk on a webcam stream, Streamr asks whether to switch to the phone, keep a BRB screen or end the stream. When you end the stream, your channel gains followers and subscribers, and your tips go to your Clickr balance. Undo takes back the last stream moment, its tips and its Location Chat lines.
- New in Streamr 1.15.0: channels remember running gags. Tap 📌 Pin on a stream to save the moment as an inside joke of the channel, and the regulars bring it up in later streams when it fits. After a stream of 4 or more moments, the chat can pick up one new gag by itself. See and edit the gags (pin, edit, delete, add) under 📜 Lore in the Director, the Community roster or Go Live. A setting turns this off.
- New in Streamr 1.16.0: strangers at public streams. With Mapr, a phone stream at a public place (a café, a park, a bar) can draw a stranger: a fan, a passerby, a staff member, an odd local, a heckler or a photobomber. The stranger talks with the streamer for a few moments, chat reacts, and the stream image shows them while they are in view. The kind of place and the time of day decide who walks up, and a bigger channel draws more fans. Tap 🎲 Encounter in the Director to call one, or 👋 Send Off to end one. Tap 🚶 In Frame in the dock to move the stranger out of view or back. When you are in the same room, the stranger's lines show in the Location Chat. Strangers never become contacts, and Undo takes a stranger back. Settings set how often strangers walk up (Off, Low, Normal or High). Needs Mapr 1.0.36.
- New in Streamr 1.18.0: streams get a tip menu and a goal ladder. Tap 📋 Menu while you watch to buy a request at a fixed price, and the streamer does it on camera. Some requests take off a piece of clothing, and Dressr follows the change. A goal ladder is a row of tip goals: when chat fills a tier, the streamer does its reward on the next moment, and the extra credits go to the next tier. Lewd, Private and VIP streams get a menu at the start. Edit the menu and the ladder (or let ✨ Generate write them) under 📋 Menu in the Director or on your own stream. On your own stream, viewers buy from your menu too, and each request waits in the Host Dock until you tap ✓ Done or ✕. ↩ Undo gives back the credits of a menu tip.
- New in Streamr 1.22.0: a cleaner stream screen. The goal, the mood and other status pills now sit on the stream image. Tap the layout pill under the image to switch between Split, Cinema and Chat views. In Cinema view, the streamer's words show on the image and the caption grows to fit them. Settings has a size in pixels for the streamer's text (14 if the value is not a number from 8 to 40), and one for the chat text (12 if the value is not a number from 8 to 40). The dock now has two rows, and every other tool is in the new 🧰 Tools sheet. Live chat can also show on the image, as a box or as see-through comments that scroll across (pick one in Settings or in Tools). In Settings, set the width and height of the chat box, and whether a long message wraps or ends in "…". The Director keeps your unsaved changes when you open one of its tools and come back. The Lobby setup folds into one line, Go Live folds your channel details after your first stream and lets you search your contacts, the tip menu editor uses bigger cards, and Settings sorts into three groups. A VTuber model gets a 💾 Save Prompt button and a ✕ to clear one emotion image. Fix: Send in a Superchat now uses a typed custom amount without a tap on Apply.
- New in Streamr 1.21.0: interactive stream controls. On some streams, viewer tips now change what happens for a beat or two. Tap 🎮 to take control for 4 beats and pick the settings yourself. On your own stream, you can hand control to a VIP of your channel, and chat cheers them on. Undo puts everything back as it was. Fix: a VTuber's real clothes now stay correct for the whole stream.
- New in Streamr 1.20.0: off-camera tease and stealth risk. When you are in the streamer's room and off camera, tap 🔥 Tease, or write a teasing action. The streamer tries to act normal, but chat sees the blush and hears the gasp. The tease costs the streamer composure and adds arousal, and Needr gets the change. On an adult IRL phone stream at a public place, a 🕵️ meter counts while a stranger or a room guest is close by. Tips raise the meter, and a quiet moment lowers it. At 40 the stranger glances over, and at 75 they ask what is going on. A move to a new place resets the meter.
- New in Streamr 1.19.0: camera angles. Tap 🎥 Angle while you watch or host a stream, then pick Close-Up, From Behind, Low Angle, Top-Down, Mirror Shot or Tease Crop. The next stream image uses that angle, and then the camera goes back to Auto. Switch to 🔒 Lock to keep the angle until you pick Auto. The angle costs no extra AI text. A full VTuber shows only an avatar, so the button does not show on a full VTuber stream.
- New in Streamr 1.17.0: a streamer's mood carries from moment to moment. A flustered or excited streamer stays that way until the stream calms them, and the stream image shows the blush, the sweat and marks such as a lipstick kiss until they go away. On an adult stream (adult content on, spice 3 or more) the streamer's arousal counts too. The people in the room see the mood in the Location Chat. See and set the mood with 🌡️ in the Director, or with 🌡️ Mood on your own stream, where the AI never changes how you feel.
- New in Needr 1.2.0: Needr and Streamr share a character's arousal. A stream starts from the character's Needr arousal (a tired character starts less composed), and the stream's changes and releases go back to Needr. ↩ Undo in Streamr takes them back. A background stream of a character with a high arousal leans a little flirtier.
- Fixed: A stream moment sometimes showed no viewer chat at all, when the AI wrote the chat lines in a slightly different form. Chat messages also no longer start with "[sub]" or "[vip]" (Streamr 1.15.0).

## 9.1.7
- New in Streamr 1.13.0: a stream and the Location Chat share the room. When you are at the place of a character who streams, the Location Chat shows a 🔴 LIVE pill, and the characters there know that the stream is on, what chat says and whether you are on camera. Each stream moment shows in the Location Chat, and what you and the others say or do there reaches the stream on the next moment. Tap "📍 In Room" in the stream to step into view of the camera or out of it. A streamer can end the stream in the Location Chat too. Turn it off, or let the live chat react at once, in Streamr's settings.
- New: Story Arc. Give the story an ending and the beats on the way there, in Director › Story arc. The AI only sees the next beat and the ending, so it leans toward them without rushing to the end. Write it yourself or tap ✨ Draft an arc. The ending can be a direction or a must. One story arc steers every chat, and the NovelAI story text too if you switch that on. A chat can also have its own arc on top.
- New: Every few replies (3 to 15, your choice) the phone checks whether the current beat has happened. It can ask you first, move on by itself, or never check. Each check is one very short generation.
- New: Plix 🫧, a home screen app. A little assistant you talk to out of character: tell him what you want more or less of ("this is dragging", "make Vic more jealous", "where is this going?") and he changes the story arc, a chat's arc or pacing, the next reply, or adds a note for whatever comes next. He never writes story or chat text, he lists every change he made, and Undo puts it all back.
- New: Director › Talk to Plix opens him about the chat you are in, out of character.

## 9.1.6
- New in Streamr 1.12.11: a 👚 From Outfit stream type, which plans the stream around what the character wears right now. Every stream now starts in the clothes from Dressr or the story. Clothes that come off or go on during a stream change the character's Dressr closet too, and the closet goes back to how it was when the stream ends (a setting turns this off). The Director can search contacts for guests and pins, and a location stream that plays a game shows the game on a VTuber overlay.
- New: Voice messages can use your browser's voice. Turn on "Read voice messages with the browser's voice" under Settings › Sounds and alerts, and pick a language or voice. Your device then reads voice messages in any language it has a voice for. Needs bridge 8.4.22.
- Fixed: Voice messages no longer skip Greek, Chinese and other alphabets, or read "don't" as "don t". Emoji and text faces such as :) are left out.
- Fixed: With Mapr running, the player's place leaked into other places. A character with no known place got your room in photos, snapshots and replies, and Mapr's postcards and scene photos mixed your place with theirs (Mapr 1.0.35).
- New: Streamr! Watch your characters stream live, with generated stream images, a live chat of viewers and your contacts, tips and Superchats that steer the stream, polls, tip goals, guests, and location streams from where the character is. A character can stream as a VTuber: give them a VTuber avatar with 7 emotions, and the avatar reacts on top of the stream while the real person stays hidden. Add it to the story as a second script (`apps/streamr/`, Streamr 1.12.11).
- Change: Chats know when you are together. When Mapr puts you and a character in the same place, their replies no longer claim they are somewhere else.
- Change: A Mapr invite and the character's answer now show in your chat with them, so later replies know about the meet-up (Mapr 1.0.30).
- Change: The roleplay scene card follows Mapr. When Mapr moves a character (or you), the card shows the new place and whether you are together. A scene card you set by hand stays as it is.
- Fixed: With the scene card set to "in person", replies still read like text messages. Characters now speak out loud in an in-person scene.
- Change: With Mapr running, roleplay is on by default for every chat. The scene card switches between in person and texting from where you and the character are. A contact that you set to roleplay off stays off.
- New: Location Chat. With Mapr running, a 📍 Location Chat button sits under Add Contact. The button shows your place and who is there, and it opens one permanent group chat with everyone at your place. A character who arrives joins the chat, and a character who leaves drops out. Its trash button can wipe the chat or hide the button. Settings › Apps › Location providers shows it again.
- Change: A character counts as an adult only with a known age of 18 or more, from their character sheet or an "Age: N" line in their lorebook entry. A character with no known age is treated like one under 18. In a lorebook entry, lines about the past or about someone else (such as "Her son is 8 years old") do not count. This decides Bloomr, Lustron, Clickr's matchmaker, intimate outfits, and the 18+ parts of Mapr, Dressr and Needr (Mapr 1.0.32, Dressr 1.1.8, Needr 1.1.2).
- Change: Bloomr profiles have no age field. Bloomr shows the age from the character sheet or lorebook entry. When a character cannot join Bloomr or Lustron, a message says why and how to fix it.
- Change: Mapr no longer guesses ages, and Edit Character has no age fields. A character under 18 or with no known age goes to school or work only when you assign one, and is home at night.
- Change: Mapr's Radar, Dressr and Needr mark a character under 18 or with no known age with a 🛡️ shield and "Underage or Age Unknown".
- Change: Lustron posts know what the creator is wearing, from Dressr or their daily outfit.
- Change: Dressr's "Base from Lore" makes up a fitting outfit when the lore does not describe clothes, instead of failing (Dressr 1.1.6).
- Fixed: Undo, redo and retry in the story now move the phone's clock and date back to the time of that point in the story.
- Fixed: A character's own lorebook entry could be left out of a chat when the lorebook text was too long for the prompt. The character in the chat (and the group members and you) now come first, and Memory and other entries are left out first. The message about trimmed lorebook text now names the parts that were cut.
- Fixed: Lorebook keys in chats, Scrollr, Bloomr and Lustron now work more like the story. Regex keys such as /Mik(e|ey)/ match, keys match inside words ("dragon" in "dragons"), and two-letter keys such as "Al" match as whole words.
- Fixed: Chats now bring in the lorebook entries for places and people named at the end of the story, not only those named in the chat.
- Fixed: When you delete a character's lorebook entry and make it again, or replace it from a file, the contact now finds the new entry by its name. Before, the character silently lost their entry in chats and Scrollr.
- Fixed: A character sheet with "Use this sheet instead" ticked but no personality or background text (only stats, looks or the daily outfit) now goes after the lorebook entry. Before, it replaced the whole entry.
- Fixed: Link Lorebook now moves the character sheet to the new entry too.
- Fixed: "Lorebook entries they know" now lists disabled and Always On entries, and the character knows them even when they are off for the story.
- Fixed: with Mapr running, every character's story outfit reset when you moved. Now only a character who moves changes out of their story outfit.
- Fixed: places from a location app that left the phone no longer stay on photos and in chats, and Location Chat now updates when Mapr clears a place.
- Fixed: with Mapr running, photos of scenery or of people the phone does not know showed your room. Now they get no place from Mapr.
- Fixed: chat photos and snapshots now keep a chat's own place (its local context, or a scene card place you set by hand) when Mapr runs.
- Fixed: Camera shots of an earlier moment and snapshots of older messages no longer use the place where people are now. A Camera Retake keeps the place of the first shot.
- Fixed: Mapr's place no longer removes your style tags, the sentence about what people do, or time and weather tags that Mapr has no replacement for.
- Fixed: the Mapr switch for one external app under Settings › Apps › Location providers now works for that app's photos.
- Fixed: with Mapr, a character in another sub-zone of the same place (such as the staff changing room of a cafe) no longer counts as with you, in chats, on the scene card or in Location Chat.
- Fixed: when Mapr stops giving a place (Mapr off for Messenger, places cleared, the app removed), the scene card drops the place and the "in person" state that Mapr set. Before, the chat stayed in person.
- Fixed: a chat with its own local context no longer turns to "in person" from Mapr. Only a scene card you set to in person by hand counts there.
- Fixed: when a roleplay reply moves the scene somewhere else, the prompt no longer also gives Mapr's old place.
- Fixed: replies no longer say a character does not know where you are while Mapr puts you together (chats with roleplay off, and replies as you in Location Chat).
- Fixed: a reply written as you in a one-on-one chat now knows where you are when you are apart.
- Fixed: Location Chat no longer misses a change when many places arrive at once.
- Fixed: when you play as another character, the main character can now join Location Chat. Deleted contacts and contacts set to offline no longer join.
- Fixed: Location Chat now says when you move ("Player moved to Library"), also when the same people come with you. The people you left behind no longer get a "left" line.
- Fixed: background messages no longer go to Location Chat, its messages no longer count on the Messenger badge while it is hidden, and it no longer shows in one-on-one chats as a group text.
- Fixed: replies in Location Chat are spoken out loud, without the texting style.
- Fixed: A Scrollr post could show the app's own instructions instead of a post. Such replies are now thrown away and tried again.
- Fixed: In a short phone window the home screen clock covered your picture and the last row of app names was cut off. The home screen now scrolls.
- Fixed: Mapr's Radar tab had a large empty space at the top, and its invite answers stayed on screen after everyone arrived (Mapr 1.0.30).
- Fixed: Dressr's closet buttons were squeezed into a narrow column, warnings showed in green, the player showed as a character, and covered slots under a dress offered ✨ Gen (Dressr 1.1.6).
- Change: With adult content on, Dressr's generated outfits always include underwear, even under opaque clothes. A look can still go without when that fits it, such as a sleep camisole without a bra or a daring outfit with nothing underneath (Dressr 1.1.7).
- New: Mapr schedule tags for a character. Put a comment line in their lorebook entry, such as `## mapr:likes=corner_cafe mapr:homebody`, and Mapr changes where they spend free time. Tags set favorite, avoided and forbidden places, how strictly they keep their routine, sick-day and day-off chances, home or out habits, staying near home, following or avoiding a person, and going out in any weather. A tag can apply to weekdays, weekends or one time of day only. The full list is in `apps/mapr/Mapr-Lorebook-Data-Format.md` (Mapr 1.0.31).
- New: Mapr's Edit Location window shows the V5 tags of each sub-zone, and you can change them there. Before, you could set them only when you added a sub-zone (Mapr 1.0.31).
- New: Mapr entries and changing rooms. In Edit Location, mark a sub-zone as a public entry, a staff entry (such as a back door) or a changing room, and pick the place's size. A character who arrives first stands in an entry. Staff use the staff entry. If the place has a uniform for them, they walk to the changing room and change, then walk to where they are going. They change back there before they leave. Each move between sub-zones takes 1 to 8 minutes, from the size (Mapr 1.0.31).
- New: Mapr places can serve alcohol. Edit Location has a 🍸 Alcohol toggle next to 18+, and only characters with a known age at or above the local drinking age go there. Set the drinking age in Mapr's Options (21 by default) for another country or a fantasy setting. Bars and clubs count as serving alcohol until you change them (Mapr 1.0.33).
- Change: A new Mapr map no longer keeps its sample districts and places (Town Center, Home, Corner Cafe and the rest) when your lorebook brings its own. On the first load of `<<<MAPR_DATA>>>`, Mapr removes the samples, unless the lorebook data names one of them (Mapr 1.0.34).
- New: Mapr's Options set how often Mapr checks schedules (every 30 game minutes by default, 5 to 240). With many characters, a higher number keeps the phone faster. A new schedule slot still moves characters at once (Mapr 1.0.31).
- Fix: a Mapr scene photo drew clothes on a character who wore nothing in Dressr (such as the empty 'Sleeps Nude' outfit). The photo now shows them nude, at adult venues with adult content on (Dressr 1.1.7, Mapr 1.0.31).
- New: Dressr hard clothing rules for a character. Put a comment line in their lorebook entry, such as `## dressr:no_bra dressr:never_skirts`, and Dressr keeps to it in every outfit it makes. The rules cover underwear, garments (skirts, pants, dresses, crop tops, hoodies, bikinis and more), shoes, materials (leather, fur, wool), colors and patterns, modesty (long sleeves, a hijab or headscarf), and a style. A rule can apply to one outfit category only, such as Pool or Office. Sleep rules set what a character wears to bed: nothing, underwear only, or underwear bottoms only. The story AI never reads these lines. The full list is in `apps/dressr/dressr_lorebook_data_format.md` (Dressr 1.1.7).
- New: Bridge 8.4.21. An app picture can keep a see-through background, a picture can use another generated picture as its reference image, and pictures that an app shows again and again stay saved on your device. Streamr's VTuber models use all three (Streamr 1.12.1).
- New: Keep photos as PNG, under Settings › Pictures. The bridge normally saves photos as JPEG to save space. With this on, new photos stay PNG, with full quality and see-through backgrounds, but each one takes about 10 times the space (bridge 8.4.21).

## 9.1.5
- New: Dressr! A closet manager for your characters: what each one owns and is wearing, saved outfits for different occasions, and try-on photos. Add it to the story as a second script (`apps/dressr/`).
- New: Mapr! A location and travel app. Characters can have schedules (work, school, free time) and travel between places on the phone's clock, and each place can suggest what to wear there. Dressr can switch someone into a matching saved outfit when they arrive, and work and school uniforms become saved outfits in Dressr that characters change into when they arrive and out of when they leave. A uniform can list its pieces slot by slot (shirt, pants, shoes...) and can keep the clothes it does not replace, such as underwear (`apps/mapr/`).
- New: Save closets, outfits, places and schedules in a lorebook entry (<<<DRESSR_DATA>>> and <<<MAPR_DATA>>>), to carry them to another story or let another AI write them.
- New: Save your contacts (with their character sheets and Activation Tags), Bloomr profiles and Lustron creators to a lorebook entry, and load them back: Settings › Data › Lorebook data. The entry is plain text (<<<NAIPHONE_DATA>>>), off for the story AI, so you can carry it to another story or let another AI write it. Loading adds new ones and updates the ones you have, matched by lorebook entry or by name. Format: [docs/naiphone-lorebook-data.md](docs/naiphone-lorebook-data.md).
- New: When the entry changes, the phone loads it the next time it opens. Turn this off with the checkbox under the buttons.
- New: Profile pictures, yours too, are saved with them, in a second entry ("NAIPhone Data (pictures)"), and come back as the same picture.
- New: Choose which apps use outfits and locations from Dressr and Mapr, under Settings › Apps.
- New: Outfits follow the story. When the story or a roleplay chat says someone takes clothes off or changes, their photos follow (one small generation, only when the text mentions clothes). Dressr has the final say for characters it dresses; switch on "Story changes can override the wardrobe app" to let the story win instead. Toggle and a Clear button are under Settings › Apps › Clothing providers.
- New: Texting chats too. When a character texts that they changed ("just got into my pjs", "okay it's on"), their photos and replies follow until 4 am on the phone's clock. Own toggle in the same place.
- New: Story outfits reset when a character goes somewhere else in Mapr.
- New: Characters know their closet. Away from home, they know what they own but can't change into it until they're back. Shows in chat replies and the story.
- New: The story can give and take clothes. Things a character gets to keep (bought, a gift) go in their Dressr closet, things lost for good (ruined, lost, given away) leave it, and borrowed pieces are dropped when they come off.
- New: Optional 👕 button in the phone's top bar (Settings › Apps › Clothing providers): see what everyone in the chat is wearing, which app it comes from, and what NAIPhone changed itself and why, with an undo button.
- Change: Daily outfits and outfit changes from texting now last until 4 am on the phone's clock, so late-night chats still count as the same evening. When you set the clock from evening (6 pm or later) to morning (before noon), the phone's date now moves to the next day. Daily outfits are picked once more after updating.
- Fixed: Some outfits from an outfit app left the character's usual clothes in photos as well.

## 9.1.4

Thanks to LazinessInPerson for the generation helpers and Lustron comments.

- New: generation helpers. When NAIPhone's own output budget (2048 tokens per 4 minutes) runs out, text generation falls back to installed helper scripts (`apps/helper/NAIPhone-Helper.naiscript`), each with its own budget. Applies to plain and story generation and to external apps' requests. Each helper's panel has a Tap to refill button, because NovelAI only returns a script's used tokens after 4 minutes and after its panel is touched; the output-token info shows each helper's state. On by default; turn off with Use Generation Helpers in the script settings
- New: Lustron comments on posts (fans, creator replies, contacts; add, edit, delete, regenerate; per-post settings) and clickable creator profiles, editable in Edit mode or with the Lustron Debug Panel option
- New: the refresh button on Scrollr and Lustron comments opens a picker: follow settings, a random commenter, or a specific contact
- Fixed: leftover `</think>` tags in comments, rewrites and snapshot descriptions
- Fixed: Camera Rewrite and Reshoot continue from the photo's own scene, not the newest photo's
- Fixed: Bloomr overlay images use V5 when it is set
- Fixed: Camera photos stuck on "Developing" and no phone sounds for anyone who installed from GitHub: the Story Painter userscript (`bridge/NAIPhone-story-painter.user.js`) is now in the downloads and the README install steps

## 9.1.3

YOUR SETTINGS NOW SURVIVE UPDATES

- New: NovelAI resets the script settings panel (Display Adult Content, Phone Sounds, token limits and the rest) to its defaults whenever a new version is uploaded, and scripts can't change the panel. NAIPhone now remembers your panel settings and keeps using them after an update until you change that setting in the panel. A toast lists the settings that were kept
- This takes effect from 9.1.3 on, so panel settings need setting once more after installing it
- New: phone settings are also saved into the story, so they come back if you delete the script and add it again

## 9.1.2

SAFETY FIX. Please update. Bridge 8.4.20 recommended

- Fixed: saved data is written the way 9.1.0 wrote it again. After 9.1.1 changed the format, players reported Scrollr stalling and messages vanishing. Data saved by 9.1.1 still loads
- New: a save that would wipe several chats at once is blocked, with a warning to refresh or restore a backup
- Fixed: a failed background reply could start the next one straight away, over and over, freezing the phone until a reload. Background activity now waits at least 15 seconds between tries
- Fixed: unread badges can no longer stop Scrollr, a chat or the contact list from opening
- Changed: characters under 18 can no longer be added to Bloomr or Lustron. The age is read from the character sheet, the Bloomr profile or the lorebook entry ("Age: 16", "16 years old"). Character sheets no longer require an adult age (Kyras)
- New app: OurSpace, an all-ages retro social network. Add its script (`apps/ourspace/`) to the same story to get the icon (Kyras)

## 9.1.1

FIXES + UNREAD BADGES. Merged Kyras's fixes. Bridge 8.4.20 recommended

- Fixed: a message ending in ":)" (or with "me:" / "re:" anywhere in it, like "I'm here :)" or "score: 5") was swallowed and your persona replied instead. me: and re: now only work at the start of a message
- Fixed: "DATA CORRUPTION DETECTED IN STORY STORAGE KEY: contacts_data" coming back every few messages. Nothing can write a broken value to storage now, and a broken contact list repairs itself from the backup, a session snapshot, or your chats and lorebook (Kyras).
- Fixed: "ACTIVITY_VALS is not defined" on some settings pages (Kyras)
- New: red unread counts on the Messenger, Scrollr and Lustron icons and on each chat in the contact list. Existing chats start as read
- New: when you say good night, brb or talk later, the character answers in the same moment instead of jumping ahead to "good morning"
- From Kyras's fork: story passage tools, shared photo adjust, colour picker and one shared window for the contact on/off lists

## 9.1.0

APPS AS SEPARATE SCRIPTS. Card games moved out. Bridge 8.4.20 recommended

- NAIPhone can now host apps that live in their own .naiscript file: a home-screen icon, screens and pop-ups inside the phone, settings under Settings › Apps, background activity and story context. Built by Kyras
- Discard (Hold'em, Blackjack, Durak, Strip Poker) is now NAIPhone-ExtApp-Discard.naiscript. Add it to the story as a second script to keep playing; it keeps using the same saved data, so your progress should carry over. This freed about 300 KB, so NAIPhone has room to grow under NovelAI's 2 MB limit
- Bloomr stays built in. Do not also add the separate Bloomr app from Kyras's 9.3 test build, or you will have two
- Fixed: the gallery's Go to message stopped with an error since 8.90

## 9.0.2

FIX FOR PHOTOS, LUSTRON AND SCROLLR ERRORS. Optional bridge 8.4.19

- Fixed the error when revealing a new Lustron photo, making a Scrollr media post, or sending photos in chats (and Lustron or Scrollr then refusing to open). Shrinking the file in 9.0 had glued a word together in a way NovelAI could not run. Thanks to Kyras for finding it
- New Lustron and Scrollr photos are filed under their app again, so they are backed up and cleaned up with it
- Bridge 8.4.19: pop-ups opened from a narrow phone window no longer hang off the right edge of the screen

## 9.0.1

ACT, AND CHARACTERS WHO HEX YOU

- Act button (roleplay chats, next to Move): their next reply is something they do, posted as a story blurb instead of a text
- *Actions in asterisks* become blurbs when Actions as blurbs is on: whole lines, and ones at the start or end of a message (*leans in* hey). A single *word* mid-sentence stays as emphasis
- Characters can hex you: switch it on in Settings › Chats › Roleplay. Rarely, when it fits who they are, a character casts a hex on you and a pink 🔮 blurb says what changed. Tap 🔮 to see or lift it
- Characters now know about a hex on you, whoever cast it, and it wears off as they reply

## 9.0.0

THE MENU REWORK. Bridge 8.4.18 recommended

- Every pop-up has a ‹ back button that returns to the screen you came from
- Character pages: tap someone's picture in a chat. Identity, Looks and photos, Texting, Roleplay, Right now, What they know, Social apps, Remove. You have one too
- The gear opens one Settings page: You, Chats, Memory and model, Pictures, Look, Apps, Sounds and alerts, Data. Inside an app, that app's settings come first
- The chat menu is now This chat: Situation, What they know, Language, How they text, the Director, Story, Under the hood
- The Director opens to groups: Steer the next reply, Insert into the chat, Photo with the next reply, Plan ahead, Move time, Other people, Picture and summary
- A calmer chat header. Compact view, Scrollr in chats and images on or off are in Settings › Chats
- Nothing you set was reset; only where you find it moved

ROLEPLAY
- Scene card under the chat header: where you are, who is there, what they wear, together or apart. It updates itself as the scene moves
- End scene folds a finished scene into a summary; Past scenes brings one back
- Conditions (drunk, soaked, hurt) on the character sheet, which they act out until they wear off
- Move button: one reply where they start something. Do mode actions can fail or only partly work (switches in Settings › Chats). Do mode goes back to Say after each reply

FIXES
- A long list from a user report: photos lost on retries, photos made twice after reloads, contact backups, Delete everything, Bloomr ages and photos, Lustron views, free access and context, props and outfits, the clock, the status bar, and more
- The script is smaller, to stay under NovelAI's 2 MB limit

## 8.65.0

FIXES FROM YOUR REPORTS

- Contacts: the contact list now keeps a second copy and restores itself if the main one comes back unreadable, instead of everything being lost. If it happens, the console says what the damaged data looked like
- Delete Contact has a new "Delete everything" button: the contact, their chats, Hex spell, character sheet and relationships. Purge Contacts now also clears Hex spells, automatic sheets and leftover photo records, and every purge clears the photo records it orphans
- Hex spells are included in contact backups and come back on import
- Style reference: replacing, removing or switching it off now takes effect on the very next image (it used to keep sending the old one until the home screen was redrawn)
- Lustron: a collab poll won by a contact who is not on Lustron now keeps that person instead of "unnamed male/female"; editing a photo prompt keeps the shape you picked; no more stray </think> in subscriber tiers
- Edit Contact: tags you typed but had not saved no longer vanish when another button redraws the screen

## 8.64.0

SNAPSHOTS SAY WHAT IS HAPPENING

- Snapshots now add one plain sentence about what the person is doing ("She holds it up to her lips with one hand"), which V5 follows better than tags alone. Looks, clothes and place stay as tags. Switch it off under Texting Habits › Allow Roleplay to compare
- Props: a prop set to one character now applies even when their Activation Tags leave their name out, and no longer swallows the general prop when that character is not in the photo

## 8.63.1

Fixed the ⚡ (tags from lorebook) button sitting under the ✕ next to Activation Tags, so it could not be tapped


## 8.63.0

STEADIER SNAPSHOTS

- Clothes stay the same from snapshot to snapshot: the model only says what changed (something came off, they got changed), and the script fills in the rest from their Cast outfit, daily outfit or the last snapshot in that chat
- Each chat remembers where its last snapshot was, so the place doesn't jump around
- No more made-up places: if the story never says where they are, the photo says indoors or outdoors and the lighting, and a character's job or hobbies are no longer taken as the location
- The moment uses the time of the tapped message, and what happens after it is marked as not happened yet

## 8.62.3

PROPS

- Settings › Image Generation › Props: give an object the image model draws differently every time (a guitar, a car, a weapon, a piece of jewellery) one fixed set of tags. Whenever its words show up in a photo prompt (texts, Camera, snapshots, Lustron, Bloomr) they are swapped for those tags, and its Never tags keep the wrong object out. A prop can belong to one character, so each can have their own. Example buttons fill one in. Keep the tags short: the more tags describe an object, the bigger it is drawn A prop always goes with a character, never loose in the scene, and a held prop is left out when their hands are busy (crossed arms, hands in pockets)

## 8.61.0

LONG CHATS, FASTER

- ⏮ Start next to Load Older jumps straight to the first messages of a chat; ⬇ Newer and ⏬ Latest bring you back
- Search (magnifier next to Load Older): find any word or phrase in the whole chat, newest first, and tap a result to jump there. The message is outlined in yellow

## 8.60.0

Snapshot POV moved to the roleplay settings (Texting Habits, under Allow Roleplay). Optional bridge 8.4.16 adds Full page mode (⤢ on the phone window)


Older notes were trimmed to keep the script under the 2 MB limit.
