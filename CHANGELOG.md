# Changelog

Newest first. The same notes show in the phone after an update. These are for players: new features, changes and fixes. Backend, API and repo changes are in [DEV_CHANGELOG.md](DEV_CHANGELOG.md).

## 9.1.12
- New: ZWRD › a new add-on app that stops time. The clock stands still, and nobody texts, posts or calls. Only you and the characters that you choose can move. You can still text the others: they see everything at once when time moves again, and one tap gets their reaction. The story and the chats know that time is stopped. Get it from the App Store (ZWRD 1.0.0).
- New: Clock Settings › while an app stops time, the clock shows ⏸, and a button lets time move again.
- Change: Phone & add-on apps › opening the phone and switching between add-on apps is much faster. Messages now route directly between apps instead of going out to every app at once, and lorebook reads are cached across apps.
- New: Settings › Debug info › the debug log now lists the active add-on app routing table (subscriptions, service routes and message counts).
- New: Settings › Debug info › 📊 Traffic monitor. It shows the most common requests of the last 1, 5 or 10 minutes and the last 10 requests: between NAIPhone and your apps, and to the AI. It helps you to find an app that is slow or asks too much. The list is only in memory, so it is empty after a restart.
- New: Script settings › Save Traffic Monitor In Story (off at first) saves the counts of the last 5 minutes and the last 50 requests in the story.
- Change: Main release downloads and the GitHub Pages site now leave out 18+ add-on apps by default. On the Pages site, tick "Show 18+ apps" to show them.
- New: Settings › Data Management › Convert Existing Contact Pictures to WebP. Turns existing PNG and JPEG contact pictures into smaller WebP files one at a time, so more pictures fit under the 300 KB limit. It needs the bridge 8.4.43 or newer.
- New: Settings › Chats › Pick group speaker in two steps (off by default). When nobody is named in a group chat, a short first AI call picks who replies next, then the reply runs as that character alone. Group chat reply formatting is also cleaner.
- New: Messenger › 📞 voice calls. In a private chat, tap the phone button at the top to call the character. They can answer, decline or not pick up. On a call, both of you speak: the replies are spoken words, not texts, and the character hears you but does not see you. Tap Hang up to end the call. The character can hang up too. You read the call as text, so it needs no sound.
- New: Messenger › 📞 a call ends by itself when the two of you meet, when you skip time, when you end the scene, or when you switch to another persona. Undo, Redo, Swipe and Rewind work on calls too.
- New: Messenger › Story › Write as prose and Messenger › Director › Picture and summary › Summarize Chat can start from the oldest messages. Set "Start from" or "Summarize from" to Oldest messages. A long chat then goes part by part: the stamp or the summary goes into the chat where the part ends, and the next run goes on from there. For Write as prose, use the range "Since last stamp" to go on.
- New: Home screen › 🔄 update notification. When NAIPhone, one of your apps or the bridge has a newer version, a small notification shows it. Tap Update to install the updates, or ✕ to hide it until the next version. The check runs every 4 hours, or every 5 minutes with a nightly build. It needs the bridge 8.4.37 or newer.
- New: Settings › Updates › 🔄 Check now. One tap looks for new versions of NAIPhone, your apps and the bridge at once, and a message shows the result. Updates that you hid with ✕ show again. It needs the bridge 8.4.38 or newer.
- Change: User Scripts › the **⬇ Latest release** list and the update buttons now follow the adult content switch of NAIPhone, as the App Store does. While adult content is off, they leave out adult-only apps. It needs the bridge 8.4.42 or newer.
- Fixed: User Scripts › the **⬇ Latest release** button now shows on mobile Firefox and after navigating from NovelAI's home or login page without reloading. It needs the bridge 8.4.40 or newer.
- Fixed: Phone › the ⤢ button that makes the phone fill the page is back in the title bar. Pop-ups open over the phone there, and Esc goes back to the window. It needs the bridge 8.4.37 or newer.
- Fixed: Phone › the title bar is slim again, and the screens reach the edges of the window again, without the dark border. It needs the bridge 8.4.37 or newer.
- Fixed: Messenger › the last button at the top of a chat and the location chat row no longer touch the edge of the window.
- New: Settings › Chats › Roleplay › 🎲 Do rolls. All options for the roll of a Do action are now in this section.
- New: 🎲 Do rolls › Base difficulty. Make every roll easier or harder in five steps, for a light story or a harsh one. The section shows the odds for the step that you choose.
- New: 🎲 Do rolls › "The AI rates how hard the action is, and that sets the odds" (off by default). It works together with "Do actions can fail or only partly work". Before the 🎲 roll, the AI picks a difficulty from easy to impossible for your character in this scene. A harder action fails more often, and an action that cannot fail has no roll. It uses one more short generation for each Do action.
- New: Character sheet › Good at and Bad at. List what your character is good or bad at. With the AI rating on, a Do action that fits "Good at" is one step easier, and one that fits "Bad at" is one step harder. The 🎲 message shows it, for example "Normal (good at this): works".
- Change: Messenger › Do actions now know the characters of the chat, in private and group chats. So the text of your action and its difficulty fit the people around you.
- New: Script settings › Texted Photos In Two Steps (off at first). A character who sends a photo writes only a short description of the photo in the reply. Then a second AI call turns the description into the photo prompt, with the full photo rules. So each chat reply sends about 1,000 fewer tokens of instructions. Each photo costs one more generation, and a message with a photo comes a few seconds later.
- New: Texted Photos In Two Steps › old photos. A character can send a photo taken now, or an older photo from their phone, such as a past trip or a party. An old photo does not use where they are, what they wear or how they look today. It can show other people, also for a character set to "Photos: just them".
- Change: Messenger › Context Preview now also shows the notes at the end of the text for the AI: scene card, conditions, texting rules, Hex, crushes and Director notes.
- Fixed: Messenger › with a wardrobe app such as Dressr, the AI sometimes did not know what a character wears right now. For some outfits, this needs adult content on and a known adult character (age 18 or more in the character sheet or the lorebook, or "Treat as adult" ticked on the character sheet).
- Fixed: Roleplay chats › with a wardrobe app such as Dressr, a piece that came off in the chat sometimes stayed on in the app. This happened when the reply also changed the clothes on the scene card. The phone now reads these replies too, with one small AI call each.
- New: Dressr › ↶ Undo now also covers clothes that change in a chat or in the story: a piece that comes off, goes on or is lost. The Closet page names the last change. Several pieces from one message go back with one tap (Dressr 1.15.1).
- Fixed: Dressr › when a character takes off one accessory in a chat, such as a scarf, the hat and the glasses now stay on. When an accessory is lost for good, another one no longer leaves the closet in its place (Dressr 1.15.2).
- Dressr › a character can now wear as many accessories as you like. Before, 6 was the limit, and a seventh took the place of the last one. Saved outfits, sets and base outfits keep all of them too (Dressr 1.16.0).
- New: Dressr › accessory slots. Each accessory now has its own slot, such as Neck, Wrist or Ears. Tap ✏️ on an accessory to choose one, type your own (such as left wrist), or choose None. An accessory takes the place of a worn one with the same slot, unless that one is locked. With None, it goes on next to the others. Your accessories get a slot by their names, and your saved outfits keep all their pieces (Dressr 1.17.0).
- Fixed: Dressr › with "Follow the time and the weather" on, a saved Sleepwear outfit now goes on at night only when the character is at home. Before, a character with no known place, for example with no Mapr, also changed into Sleepwear (Dressr 1.17.2).
- Dressr › "Match outfits to the place" (before: Auto-equip a matching Saved Outfit) is now on in new stories. When a location app such as Mapr gives an outfit hint for the place of a character, a saved outfit of that type goes on. A story that already uses Dressr keeps its setting (Dressr 1.18.0).
- Fixed: Messenger › Story › Write as prose left out the oldest messages of a long chat, although the chat was never stamped. Image prompts no longer count toward the size limit, and the limit is now higher with a 16k or 28k context size. When a chat is still too long, the window says how many messages are left out.
- Fixed: Messenger › in person and in the Location Chat, a character with their own texting rules now speaks normally. Before, their spoken words also got the rules for their texts, such as lowercase, no full stop and your example texts. When you go back to texting, the rules apply again.
- Fixed: Group chats › the AI got a note that told it to write as you, and the others could know about your crushes.
- Fixed: Messenger › a character could answer as if the chat was still at an old point of the story, for example at your first meeting. This also happened after a redo.
- Fixed: Settings › Chats › Roleplay › when you tick two boxes quickly, both now stay ticked.
- Fixed: Location Chat › when you arrive at a place and no room is set for you, the people in its rooms now join the chat. Before, Mapr showed them "With You", but the chat said "nobody here" (needs Mapr 1.0.59).
- Fixed: Streamr › when no room is set for the streamer, the contacts at the same place now count as nearby, so they can join the stream as guests. Before, Streamr put them in another part of the place (Streamr 1.44.2, needs Mapr 1.0.59).
- New: Streamr › 🔊 voice buttons on stream lines and chat messages use the phone's TTS settings and each contact's voice (Streamr 1.45.0, needs NAIPhone 9.1.12 or newer for contact voices).
- New: Streamr › First-Person POV camera option in planners, Director, and Go Live, plus a host-only Body Cam camera angle (Streamr 1.45.0).
- New: Streamr › Not Streaming (off-air) category and a 🎭 Role Play button in the Lobby that starts with Body Cam and Not Streaming and skips stream stats and payouts (Streamr 1.45.0).
- New: Streamr › optional Spiciness color theme in Settings › Display & Chat that tints Streamr screens from cyan (1) to pink (5). Off by default (Streamr 1.45.0).
- Fixed: Messenger › a character with a short name no longer joins a chat by accident. For example, the word "time" brought in the lorebook entry of Tim, and "market" the entry of Mark. Lorebook keys of 3 or 4 letters now need the whole word, also in Scrollr, Lustron and Bloomr.
- Fixed: Messenger › a reply that the AI writes for you now follows your own texting style and emoji settings, not those of the contact.
- Fixed: Messenger › a Director note or beat for the next message now waits when nobody answers your call.
- Fixed: Messenger › in person, the AI now gets its own instructions for speech and no texting instructions. You can edit them in the Instructions manager. If you changed the instruction for the messaging style, that change no longer applies in person.
- Fixed: Messenger › the AI no longer gets rules that do not agree, such as "use emoticons rarely" together with "no emojis, ever". The same goes for photos, actions between asterisks, what a character can see from another place, and Director pacing together with a story arc.
- Fixed: Messenger › Director notes and beats told the AI to follow them "without mentioning it", so a note such as "she mentions the festival" went against itself. Now only the note itself stays secret.
- Fixed: Messenger › with "Actions as blurbs" on, a character who texts you from another place no longer gets an offer to touch you or hand you something.
- Fixed: Messenger › when the chat went on after the story text, the AI no longer gets the story text as "what has happened most recently".
- Change: Messenger › the AI gets less text that it does not need, such as the tags for add-on apps in the lorebook and rules that came twice. Many notes for the AI are now shorter: a character's options to leave, come over, cast a hex or change the scene are one short list, and Director notes and beats for the same message are one note. A typical chat prompt is about 10% shorter.
- Change: Instructions manager › the default thought instructions are shorter and in plain sentences. If you changed them, your version stays.
- Fixed: Character sheet › Crushes: with a low Jealousy trait, the AI no longer gets "a pang of jealousy" together with "not jealous". The same goes for Hex.
- Fixed: Mapr › a visitor in your home no longer thinks that it is their own home (Mapr 1.0.60), and the clothes in their closet are out of reach there (Dressr 1.17.1). If a character lives with you, set your place as their home in Mapr.
- New: Mapr › when a character answers "later" to an invite, Mapr now suggests the meet-up in Planr, at the time that the character names. After your yes in Planr, the meet-up is in your calendar, and the character comes to the place at that time. Without Planr, Mapr keeps the meet-up itself, and the character comes with no question. Turn it off in Mapr › Settings › Schedules & Movement (Mapr 1.0.63, Planr 1.9.0 for the question).
- New: Planr › other apps can suggest plans, such as a later meet-up from Mapr. A suggestion waits under Proposed with ✓ Yes and ✗ No. Your answer goes into the chat of the character as your line, "Sounds good." or "Sorry, another time then.", and the character answers you. Change the two lines in Planr › Settings. "Share plans with other apps" turns suggestions off (Planr 1.9.0, the answer of the character needs NAIPhone 9.1.12).

## 9.1.11
- New: Settings › Data Management › Convert uploaded contact pictures to WebP. A picture that you upload for a contact or for yourself becomes a smaller WebP file, so more pictures fit under the 300 KB limit. It needs the bridge 8.4.27 or newer. Safari cannot make WebP, so there the picture stays as it is.
- New: Settings › Data Management › Keep lorebook data out of the story file (off at first). Each session, the phone reads your contacts, character sheets, Bloomr and Lustron profiles and profile pictures from the "NAIPhone Data" lorebook entry, and the story file keeps only the data that differs. So a story with many profile pictures takes less space. A change that you make in the phone stays in the story file until you press Save to Lorebook.
- New: Settings › Data Management › Auto-save to Lorebook (off at first). Pick 5 to 60 real minutes, and the phone saves to the lorebook by itself when its data changed. It waits while a generation runs. It needs one Save by hand first, for the lorebook permission. If the lorebook data changed outside the phone, the auto-save waits until you Load or Save by hand, so your edits there stay.
- Mapr › Planr plans: Mapr now reads the plans that you make in Planr. Once an hour, and when a plan changes, Mapr asks Planr for the plans of the next 24 hours. A character with a plan leaves in time, stays at the place of the plan, and returns to the usual schedule when the plan is over. The plan needs a place name that Mapr knows. Calls and all-day plans do not move a character. Turn it off in Mapr › Settings › Schedules & Movement (Mapr 1.0.47).
- Mapr › Planr: Mapr now tells Planr the schedule of a character. So a contact with a work shift or a class at the time of a community event can say no. It needs Planr 1.3.0 or newer (Mapr 1.0.48).
- Mapr › Planr: Mapr now gives Planr its list of places and rooms. The plan editor of Planr offers them, and a plan with a picked place always finds that place in Mapr. It needs Planr 1.4.0 or newer (Mapr 1.0.49).
- Mapr › Planr: a host of a plan now goes to the plan also on a sick day. Before, a sick day sent every character home. Other attendees still stay home when they are sick. It needs Planr 1.5.0 or newer (Mapr 1.0.50).
- New: Mapr › Settings › Lorebook Map Data › Live Sync. With it on, Mapr writes each map change to the map data blocks of the Lorebook. A place, district or character stays in the Lorebook entry that holds its section, and Mapr writes only the section that changed. A new place gets a section in your map data entry, or an entry of its own when the Lorebook has several. A removed place leaves the Lorebook too, and a removed character schedule waits for your answer in Settings. NovelAI asks you once for the permission to edit the Lorebook (Mapr 1.0.51).
- New: Mapr › the story now hears only the schedules of the characters in the scene: the people at your place, and the people that the last part of the story names. Before, the schedules of up to 8 characters went into each generation. Turn it off in Mapr › Settings › Story & Other Apps with "Schedules in the story context: only the characters in the scene" (Mapr 1.0.52).
- New: Mapr › the `## mapr:` schedule tags of a character can now sit in more places. Put the line inside the `[CHARACTER]` section of a map data block, or put it in any other Lorebook entry and add `mapr:for=Name`. The character's own entry still works, and it wins when two places set the same tag. Live Sync keeps these lines when it writes a section (Mapr 1.0.53).
- New: Mapr › Settings › "AI roll for empty schedule slots" (off by default). When the schedule of a character has nothing for a time block, the AI picks a place and an activity for this block, and the character goes there. A plan, an override or a timed slot still wins. Each character gets one AI call for each time block (Mapr 1.0.54).
- New: Mapr › Settings › "Max rolls per time slot" (default 3, 0 = no limit). When more characters reach an empty time slot, Mapr picks this many at random for an AI roll. The others stay where they are (Mapr 1.0.55).
- New: Character sheet › Texts out of the blue. Untick "may text you first" and this character no longer starts a chat by themselves. "How often" makes them text you first more or less often than your other contacts, from very rarely to very often.
- Messenger › the chats that the story sees now take less room. A system block goes in as its text alone, with no extra label line above it.
- New: Dressr › the story now hears only about the clothes of the characters in the scene: you, the people that the last part of the story names, and the people at your place in Mapr. Before, every closet went into each generation. Turn it off in Dressr's Options with "Only the characters in the scene" (Dressr 1.9.0).
- New: Dressr › Opts › Live Sync. With it on, Dressr writes each change of a base outfit or a saved outfit to the <<<DRESSR_DATA>>> blocks of the Lorebook. Each character's closet stays in the entry that holds it, and Dressr writes only the closets that changed. A character with no closet in the Lorebook yet gets one. When a closet is gone from Dressr, Opts asks before Dressr removes it from the Lorebook. NovelAI asks you once for the permission to edit the Lorebook (Dressr 1.10.0).
- New: Dressr › dress rules in Dressr Data. A "## dressr:" line in a character's part of a <<<DRESSR_DATA>>> block now sets that character's dress rules, on top of the rules in their own lorebook entry. Export and Live Sync write the rules back. You can also edit them in the Closet under 📏 Dress Rules (Dressr 1.11.0).
- New: Dressr › Opts › 📏 Open Dress Rules: every dress rule as a switch, a choice or a field, for each character. Pick All outfits or one outfit category, such as Pool, and set the underwear, garment, shoe, material, color, modesty, sleep and style rules there. Each tap saves, and Live Sync writes the rules to the Lorebook. The Closet's 📏 Dress Rules has a link to the page (Dressr 1.12.0).
- New: Dressr › Opts › Generate a missing outfit with AI (off by default). When a character goes to a place whose outfit type, such as Pool or Office, has no saved outfit yet, Dressr makes one with ✨ Generate Outfit. With Auto-equip on, the character also puts it on. Each new outfit uses one AI generation, and Dressr makes one at a time (Dressr 1.13.0).
- Fixed: an app's AI request that waited behind other generations could give up while NAIPhone still made the reply later, so that generation went to waste. NAIPhone now tells the app when its request starts, and every app waits for that start (Dressr 1.13.1, Discard 1.1.2, Mapr 1.0.56, Needr 1.3.1, OurSpace 1.12.1, Planr 1.5.1, Streamr 1.43.1).
- Fixed: a deleted contact could still show up in the story, in chats and in the apps, such as in the member list of a group chat, a crush, a relationship or an old post. A deleted contact is now left out everywhere, and comes back with its settings when you add it again. It also no longer texts you through Party Starter or a random ping, and an automatic load from the lorebook no longer brings it back (Dressr 1.13.2).
- Fixed: Phone › two quick actions at the same time no longer erase each other. Before, a tap in a list, a background text or a new group could take back a message or a setting that came a moment earlier.
- Fixed: Phone › Switch Persona no longer puts older messages and settings back.
- Fixed: Phone › Purge Chats Only, deleting your last contact, and a link to a lorebook entry now work also when the phone has many chats.
- Fixed: Phone › a contact with the same name as you no longer deletes your own profile.
- Fixed: Phone › an undo to before the first use of the phone no longer brings the chats back with a warning about damaged data.
- Fixed: Messenger › Redo keeps the old reply until the new one is there. When the new reply fails, the old one stays.
- Fixed: Messenger › a swipe for a new version keeps the right speaker in a group, keeps what they said when the reply has narration, and keeps everything that you did in the chat meanwhile. It also no longer moves the clock or gives Credits.
- Fixed: Messenger › short numbers in brackets and words such as "xo" stay in a text when a contact never uses emojis.
- Fixed: Messenger › a private chat with a member of a very long group starts to type much faster.
- Fixed: Pictures › Adjust Photo and Reshoot on a texted photo keep the people in the photo and their looks. A tag that you remove is gone, and the style tags no longer repeat. In a group, they use the sender of the photo.
- Fixed: Camera › a photo that arrives after you leave the Camera no longer disappears from the story later. It needs the bridge 8.4.34 or newer.
- Fixed: Scrollr › a post or comment that comes in the background no longer erases what you did in Scrollr meanwhile.
- Fixed: Scrollr and Lustron › stricter age rules for comments from strangers. With adult content off, strangers also leave out mature topics.
- Fixed: Clickr › Lucky Mistake, Handpicked Slip and Give A Hand now use the same age check as Bloomr and Lustron: only characters with a known age of 18 or more. When nobody fits, you keep your Credits.
- Fixed: Phone › a fast double tap no longer does the same thing twice. Before, it could take two photos, pay for a Lustron post two times, post a comment twice, delete two comments, write the same text into the story twice, or save two "NAIPhone Data" entries.
- Fixed: Phone › the phone stays where you are. A reply, an app or a setting that finishes late no longer pulls you back to its screen, and no longer opens a phone that you closed.
- Fixed: Phone › the back button no longer opens an old window whose buttons do nothing, or a window that you closed with Save or Close.
- Fixed: Phone › two things that finish at the same moment, such as two photos, two likes or two changes to your Credits, no longer erase each other.
- Fixed: Settings › ticked boxes and typed text stay when you pick a chat color, a style slot or another button that draws the window again. A style slot now keeps its text without Save, and a restored home screen stays after Save Changes.
- Fixed: Settings › You › Upload and Reset of your picture keep the name and text that you typed.
- Fixed: Director, Story arc, Character sheet, Scene card and Edit Contact › the other buttons no longer throw away typed text. Save Changes in Edit Contact now also saves a custom relationship.
- Fixed: Director › a whisper or a beat waits for the next reply that you ask for. A text out of the blue or a failed reply no longer uses it, and Redo plays the same beat again. A hex also counts only replies that arrive.
- Fixed: Messenger › Redo now works on a reply that has narration, and it replaces the narration too.
- Fixed: Story › when "Again" fails for an epilogue or a story passage, the old text stays.
- Fixed: Contacts › Delete on your own "Player" contact keeps your profile. Switch Persona still shows it and brings it back. Purge Contacts also keeps your profile when it is linked to a lorebook entry.
- Fixed: Apps › an app now knows when you leave it or close the phone. So characters can start a stream in Streamr in the background again after you opened Streamr once.
- Fixed: Messenger › a reply under the wrong name, a plan that leaked into the text, and two members of a group with the same first name are now handled better. A line with a colon, a time or a bracket is no longer cut.
- Fixed: Messenger › when no reply comes, the phone now tells you. A second try that worked is no longer thrown away.
- Fixed: Messenger › names with accents or other alphabets, and names such as "Dr. Smith", now stay whole. Voice bubbles show times, numbers and other alphabets correctly.
- Fixed: Messenger › long group chats keep their title and member list when they are part of another chat, and a chat file with a damaged message no longer breaks the contact list.
- Fixed: Scrollr and Lustron › comments no longer stop in the middle, and a stranger no longer takes the name of one of your contacts.
- Fixed: Contacts › a deleted contact no longer posts, comments or texts. A wiped chat no longer says that someone left it.
- Fixed: Contacts › Link Lorebook and Unlink now keep everything of the character, such as the hidden agenda, beats, hex, conditions, past scenes and reference photos.
- Fixed: Phone › deleting one message no longer throws the clock back to a time from days ago. Moving the clock past midnight, New Year and the date setting no longer confuse the apps.
- Fixed: Phone › a time skip of days, a week or a month now moves the clock and the date. The skip stays when you text the same character as another persona.
- Fixed: Phone › an undo in the story now also updates the open chat, and a restored backup keeps your clock.
- Fixed: Outfits › clothes follow the story better. A jacket no longer replaces the shirt, new shoes replace the old ones, "nude heels" are no longer nudity, and one piece that comes off no longer takes everything off.
- Fixed: Outfits › a hat or scarf goes on top of the outfit of the day, pieces that came off stay off, and an undo brings the old clothes back. After a change from a text ends at 4 am, the outfit from the story is back.
- Fixed: Clickr › Random Ping, Party Starter and Give A Hand return your Credits when no message comes. Party Starter now works with 2 contacts, and a very high number of Credits no longer becomes 0.
- Fixed: Messenger › an exported chat now keeps all settings of the character and the photos of every swipe. The import works when you use another persona, finds an edited line in the middle of a chat, and refuses a file that is not a chat.
- Fixed: Messenger › Auto-chat stops when no message comes. A chat that does not exist anymore brings you back to the list, and the typing dots no longer stay after a reload.
- Fixed: Messenger › an attachment brings you back to a chat that you left, and waits when someone else is typing. The amount of a money transfer no longer comes back as the text of the next picture.
- Fixed: Messenger › writing your last message again works only when nobody answered it yet. Before, the answers stayed without your message.
- Fixed: Messenger › "[smiles] hi [waves]" is now a normal message, and an edit can no longer leave an empty bubble. Summaries and the story use the swipe that you see.
- Fixed: Messenger › the unread numbers are right after you delete a message, undo in the story, import a chat or restore a backup. The Location Chat button shows its number too.
- Fixed: Messenger › a time skip can no longer run twice, and its first message no longer goes to another persona.
- Fixed: Messenger › a background message no longer says that you ignored someone when you wrote last. When the phone is closed, the person from the last open chat can text you too.
- Fixed: Settings › backups now include character sheets and the photos of Scrollr and Bloomr. A restore leaves damaged entries out and tells you how many.
- Fixed: Contacts › backups and chat files now keep the outfit reference photo and its strength.
- Fixed: Contacts › deleting a contact also deletes the clothes that the story gave them, and keeps the Camera look of another contact with the same name. The warning now says which chats stay.
- Fixed: Contacts › Edit Contact shows both directions of a relationship when they are not the same, keeps your capital letters, and tells you when the name is empty.
- Fixed: Contacts › a group needs at least one other member. Reset of the group picture keeps the members that you selected.
- Fixed: Contacts › the character sheet no longer writes "blonde hair hair". You can clear a crush with 0, a wrong number gives a message, and Fill from lorebook keeps what you cleared. The label "Append Lorebook Traits" is readable in a narrow window.
- Fixed: Contacts › a gender that you set by hand stays when the Lorebook does not say it.
- Fixed: Camera › the Focus and Through buttons work with two contacts of the same name, and Ann is no longer taken for Anna. Each person in a photo gets their own name and tags.
- Fixed: Camera › a prop is no longer skipped because a longer word contains it.
- Fixed: Scrollr › comments and direct messages no longer come from your own persona. Background posts also come at a low activity rate, and a comment is never empty.
- Fixed: Story › a low Injection Limit no longer removes every chat from the story. A very long paragraph no longer hides the story from your contacts.
- Fixed: Story › the epilogue uses the time that you just typed. After a stamp, the next stamp no longer writes about nothing.
- Fixed: Tempest › characters know the weather and your global context also when the phone clock is off.
- Fixed: Plix › a note for what comes next is used only when the story text arrives, and an undo or a retry uses it again. Plix stays closed when you close the window during an answer.
- Fixed: Camera › Adjust no longer repeats tags, and a tag that you remove is gone from the next photo.
- Fixed: Camera › a retake of an older photo shows the moment of that photo. Before, it showed the newest part of the story, and it failed when the paragraph was gone.
- Fixed: Camera › photos no longer leave the story after 40 new ones, and a photo comes back when you undo and redo its paragraph.
- Fixed: Camera › settings that you change during Coverage or the epilogue snapshot stay.
- Fixed: Pictures › the last picture of the V5 budget is really made with V5. Retakes and pictures of add-on apps now count in the budget, and a cancelled shot does not.
- Fixed: Pictures › Adjust Photo uses your negative tags and the reference strength for texted photos too. The shape button also works for a photo that asks for its own shape.
- Fixed: Pictures › a rating tag such as "rating:everyone" is no longer read as adult content.
- Fixed: Pictures › when you delete messages and then undo in the story, their photos come back too (for a day).
- Fixed: Contacts › the avatar color follows the clothes and the hair in the Lorebook better.
- Fixed: Contacts › conditions with a time limit count each reply once, in every chat. Before, they ended too early when you used more than one chat.
- Fixed: Messenger › chats that you add with Add Chat can no longer make the message to the AI too large. The newest messages stay.
- Fixed: Messenger › in a hardcore chat, a new version of a message uses a retry, and your own messages have no edit pen.
- Fixed: Messenger › the Scene window keeps what a reply changed while it was open, and stays closed when you close it. No scene line stays in the chat.
- Fixed: Hex › a preset is no longer moved by an older slow change, and a number that you type is one change. A hex that you clear by hand starts slowly again.
- Fixed: Hex › the window now tells you when it ignores a text. The sign on the avatar appears and leaves when you close the window.
- Fixed: Director › the page shows how many beats wait. Story arc checks, hidden agendas and time skips work with AI models that think first.
- Fixed: AI answers › the instructions for the AI are clearer in Messenger, Camera, Scrollr, Lustron, Bloomr, Clickr, Director, Plix and the story tools. Their examples are now neutral, so the AI copies less from them.
- Fixed: AI answers › the phone now reads an answer with bold text, bullets or leaked thoughts. Answers also have more room, so fewer of them stop in the middle.
- Fixed: Scrollr › direct messages follow the emoji and message length settings of the character.
- Fixed: Outfits › the AI now knows the gender of the character when it picks the outfit of the day, and a missing top or bottom is no longer filled with a dress.
- Fixed: Plix › several beats that Plix adds at once stay in the right order.
- Fixed: Plix › "Undo my last changes" takes back only what Plix changed. Your own later changes stay.
- Fixed: Scrollr › your comment gets its answer and its inbox message one after the other. You can remove the picture of a post, and Low filters no longer stop normal comments.
- Fixed: Bloomr › an update keeps your like and the matches, goes on when a Lorebook entry is gone, and a heart brings back a deleted contact.
- Fixed: Lustron › Clear asks first, and a post that fails tells you why.
- Fixed: Clickr › Peek A Match lists only the people you can choose, and a match stays until its post is saved.
- Fixed: Clickr › an undo in the story returns the Credits that you spent since then, and a redo spends them again. Credits that you earned stay. Upgrades, Hardcore Gems and purchases in add-on apps stay too, so their price does not come back.
- Fixed: Settings › "Keep lorebook data out of the story file" no longer loses some contact fields when the data entry was missing once.
- Fixed: Settings › a setting that you never changed follows the new standard value of an update.
- Fixed: Outfits › the window of current outfits no longer offers "Only this chat" when no chat is open.
- Fixed: Apps › an app that you remove no longer gives clothes or live streams. A live stream comes back after a reload.
- Fixed: Lustron › age checks now run on creators, comments, the comment picker, peer lists, collaboration polls, collaboration image posts, and background activity. Only contacts with a known age of 18 or more can join or appear.
- Fixed: Clickr › Oopsie image prompts now work properly when the chat is in person.
- Fixed: Snapshots › a snapshot on an older message no longer pulls in the latest chat messages, no longer repeats the transcript, and no longer adds image-bracket instructions that conflict with the snapshot format.
- Fixed: Plix and Director › bold labels such as "**DO:**", "**SAY:**", "**WANTS:**", "**RECAP:**", "**GAP:**", and "**ENDING:**" are now parsed correctly instead of dropping Plix actions or keeping stray asterisks.
- Fixed: Messenger › swiped, retried, or rejected replies no longer change the scene card, the narrative outfit, or cast a hex on you. Only the accepted final reply applies them.
- Fixed: Contacts › Link Lorebook no longer wipes an existing non-empty chat when the old entry has an empty chat, and now keeps unread marks and reply attributions.
- Fixed: Outfits and Camera Cast › putting on a jacket or coat no longer removes the shirt or dress, and new shoes replace old shoes. A manual Camera Cast outfit now takes priority over provider and story outfits, patch outfits keep the outfit of the day, and removed garments leave the positive image prompt.
- Fixed: Story › after you stamp a chat, Write as prose still opens so you can change Range, and Hand off to the story uses the recent messages instead of getting stuck.
- Improved: Phone › opening the phone for the first time after a page reload is now much faster on stories with many contacts, avatars, and reference photos.
- Fixed: Mapr › edits that you make in Mapr stay when you change the Lorebook. Before, one changed line in a map data block set every place and schedule back to the Lorebook text the next time you opened Mapr. Now Mapr reads only the sections that changed (Mapr 1.0.58).
- Fixed: Mapr › Live Sync no longer deletes your own text in the Lorebook. Comments, unknown lines, switched-off uniforms, and schedule lines with a place that is not on the map now stay. When a section changed in Mapr and in the Lorebook, Mapr changes neither side, and you pick the right one in Settings › Lorebook Map Data (Mapr 1.0.58).
- Fixed: Mapr › an AI schedule that fails or comes back empty no longer erases the old schedule (Mapr 1.0.58).
- Fixed: Mapr › a new drinking age, or adult content off, no longer deletes schedule slots. Characters stay home at that time, and the slot comes back when the setting allows the place again (Mapr 1.0.58).
- Fixed: Mapr › a deleted or hidden contact keeps the schedule. Before, Mapr could treat this contact as a minor and change it (Mapr 1.0.58).
- Fixed: Mapr › a name in the map data no longer lands on the wrong contact, such as "Samantha" on "Sam". When two contacts have the same first name, write the full name (Mapr 1.0.58).
- Fixed: Dressr › a character with a locked piece no longer changes into another outfit again and again at the same place when Auto-equip is on. An outfit also shows as worn when a locked piece is on next to it (Dressr 1.13.3).
- Fixed: Dressr › a base piece that you delete stays deleted. Before, Sync Base brought it back (Dressr 1.13.3).
- Fixed: Dressr › after a reload, characters keep every piece that they wear. Before, some pieces changed to plain ones until you opened Dressr (Dressr 1.13.3).
- Fixed: Dressr › a closet can no longer be erased after NovelAI fails to load it once. Reset to Base no longer puts on a dress together with a top and a bottom. A locked piece can no longer be in two slots: unlock it before you change its slot (Dressr 1.13.3).
- Fixed: Dressr › Dressr no longer opens itself again when you leave it while it loads, and its settings always open on the main page. A missing outfit for a place is now also made right after a reload (Dressr 1.13.3).
- Dressr › Dressr opens at once and loads the rest in the background. Before, it showed nothing until all contacts were read (Dressr 1.14.0).
- New: Dressr › search and slot buttons above the Owned Wardrobe list, for a closet with more than 8 pieces. A long list shows 30 pieces at a time (Dressr 1.14.0).
- Dressr › Dressr asks before it deletes a piece or an outfit, and before it restores all prompts. For a piece, it names the saved outfits that use it. Base Outfits (All Contacts) also asks first, can leave everyone's clothes on, and has a ⏹ Stop button (Dressr 1.14.0).
- Fixed: Dressr › text that you typed and did not save yet stays when the screen changes, such as a color on the Dress Rules page or a prompt (Dressr 1.14.0).
- Fixed: Dressr › after Purge All Dressr Data, the Dressr Data in the Lorebook no longer brings everything back on the next open. Tap Parse Dressr Data to load it again (Dressr 1.14.0).
- Dressr › the 🏷️ Re-tag button of a saved outfit is now ✏️ Edit. ➕ Add Clothing tells you when the name is missing (Dressr 1.14.0).
- New: Dressr › ↶ Undo. Take back the last change of clothes, or a deleted piece or outfit. The button is in the green message and on the Closet page, and it goes back up to 10 steps for each character until you reload (Dressr 1.15.0).
- New: Dressr › change the pieces of a saved outfit. Tap ✏️ Edit, then ✏️ Change next to a slot, and choose another piece from the closet. Accessories can have several. When the outfit is worn, the new piece goes on at once (Dressr 1.15.0).
- New: Dressr › Opts › Follow the time and the weather (off by default, no AI). At night at home, a saved Sleepwear outfit goes on, and the earlier clothes come back in the morning. Outdoors in rain, snow or cold, a coat or jacket from the closet goes on. Clothes that you change by hand stay (Dressr 1.15.0).
- New: Dressr › a closet for you. Your own profile is now last in the character list (Dressr 1.15.0).
- New: Dressr › when you delete a saved outfit, you can also delete the pieces that nothing else uses (Dressr 1.15.0).
- Fixed: Messenger › the chats that the story sees now show the time from the phone clock, the same time as each chat bubble. Before, they showed the real time when each message was sent.
- New: Settings › Updates. Choose a primary, a secondary and a tertiary repo for ⬇ Latest release in NovelAI's User Scripts window. The bridge tries them in this order. The first two are filled in, and the third is free for a repo of your choice. It needs the bridge 8.4.30 or newer.
- New: Settings › Look › Fit the window around the on-screen keyboard (off at first). For NovelAI on a phone or tablet: when the keyboard closes, the phone window goes back to its old size and place by itself. It needs the bridge 8.4.33 or newer.
- New: Settings › Memory and model › Phone time in the story. Turn it on, and the story knows the time on the phone clock, plus the date when the date is on. It needs the phone clock. It is off at first.
- New: Streamr › the streamr: tags of a character can now sit in a separate Lorebook entry. Add for=Name to the tags of that entry. One entry can name several characters, and the character's own entry wins when both set the same tag (Streamr 1.42.0).
- New: Streamr › 🏷️ Tags, on the edit page of each channel: every streamr: tag as a switch, a choice or a field. Pick All streams or one stream type, such as gaming. Each tap saves, and ↺ undoes a change.
- New: Streamr › <<<STREAMR_DATA>>> blocks in the Lorebook. A [CHANNEL: Name] section holds the channel's streamr: tags, its symbols, its viewers and its running gags. Streamr reads these blocks when it opens, so a channel gets its viewers with no AI generation. See streamr_lorebook_data_format.md.
- New: Streamr › Settings › 📚 Lorebook Data. "Write Tags menu changes" writes each change in 🏷️ Tags to the Lorebook. The change goes to the entry that holds the tag now, or else to the channel's section in a <<<STREAMR_DATA>>> block. "Live Sync" writes each change of the viewers and the running gags to the blocks. Both are off at first, and NovelAI asks you once for the permission to edit the Lorebook (Streamr 1.43.0).
- Changed: Streamr › the newest chat message is now at the bottom of the chat, like on other streaming sites. To put it at the top again, choose "At the top" for "Newest chat message" in Streamr › Settings › Display & Chat. The choice also sets the order of the chat box on the image (Streamr 1.44.0).
- New: Streamr › in Cinema mode, you can scroll the chat box on the image to read up to 40 messages. The streamer's words no longer cover the box (Streamr 1.44.0).
- Fixed: Streamr › your own stream no longer ends, and no longer shows "persona switch", when the phone is slow to answer. (Streamr 1.44.1).
- Fixed: Streamr › when you rewind, the changes that you made in 🎬 Director, your tip goal, a poll that you opened and the camera angle that you picked now stay. A rewind also returns the credits for the toy remote. (Streamr 1.44.1).
- Fixed: Streamr › a tip goal is celebrated once. Before, the streamer could celebrate a full goal again on each next moment. A tip goal that you edit on your own stream also keeps its place in the goal ladder. (Streamr 1.44.1).
- Fixed: Streamr › the recap of your own stream now counts every tip for the top tipper, and every contact who chatted as a follower. Before, it counted only the last chat lines. Your closet also goes back to how it was before the stream. (Streamr 1.44.1).
- Fixed: Streamr › a missed-stream recap no longer stays on "loading" after a reload. (Streamr 1.44.1).
- Fixed: Streamr › the ✏️ screen of a VTuber now shows the settings from your Streamr Data sections and the 🏷️ Tags menu, and the model prompt follows your changes to the look and the type. The images keep the right people and clothes when you make an image again or change its shape. (Streamr 1.44.1).
- Fixed: Streamr › Live Sync no longer adds a second section for the same channel, no longer loses your viewer list when it writes a gag, and also removes the last gag when you delete it. (Streamr 1.44.1).
- Fixed: Streamr › when you delete or edit a line in Location Chat, the stream no longer uses the old words of the streamer. (Streamr 1.44.1).
- Fixed: Streamr › a hex on a guest now names the guest, also on your own stream. A hex that arrives while Streamr is busy now always happens. When one of two guests with the same first name leaves, the right one leaves. (Streamr 1.44.1).
- Fixed: Streamr › a double tap on a tip menu item no longer charges you twice, and Settings › Save no longer resets the stream setup that you picked in the Lobby. (Streamr 1.44.1).
- New: The App Store shows app updates that came out after your NAIPhone version. It also says when an app needs a newer NAIPhone. It needs the bridge 8.4.31 or newer.
- New: App Store › Install and Update buttons. Tap one, and the bridge puts the newest version of the app into your story for you. For a new app, you choose the account or the story. Update all does every update in one tap, also for NAIPhone itself. The phone closes during the import, so open it again after it. It needs the bridge 8.4.35 or newer. Without it, the App Store shows the steps by hand, as before.
- New: 🔮 on a hexed character's picture at the top of a chat. Tap it for quick controls: − / + on each changed trait and crush, how changes arrive, more time, lift it, or the full Hex screen.
- New: What breaks it. Give a hex a break condition (a kiss, an apology, sunrise) and say whether they know it. When it happens in the chat, the hex ends.
- New: Aftermath. When a hex ends (wears off, is lifted or broken), they're back to themselves but remember how they acted, and for a few replies that shows: embarrassed, angry, relieved, or quietly missing it.
- New: Changes to a running hex can land at once or arrive over 3 or 6 replies, and the character's next reply picks up on the change.
- Changed: Editing a hex while it runs no longer restarts its timer. "Make it last longer" adds time instead.
- Changed: Hexed characters show the change in how they act instead of keeping on saying they feel strange.
- Changed: Hex at 10 (or 1) is much stronger, and hexed characters stay changed when thoughts (⚡) are on.
- New: Ending a conversation. Chat menu › 🚪 End the conversation, or a character can end it themselves (Settings › Roleplay, on by default). A "left the chat" line goes in. If they left, they won't answer until later; if you left, typing brings you back. The bar above the input picks it up later: choose how much time passes, then they text first or you do. Undo puts it back.
- New: 💭 on a character's picture at the top of a chat. Tap it to show their last thought just under the header, and tap again (or ×) to hide it. The lock there keeps them on that thought, the same as in the chat menu. It shows while thoughts (⚡) are on, or when there is a thought to see.
- New: Hex goes to 11. Type 11 in a Hex trait (or 0 at the low end) for "beyond reason": confidence 11 thinks they are a god, temper 11 is pure rage, a crush at 11 is a deranged obsession. It overrides their judgement, and they may break the law over it. The character sheet still goes from 1 to 10.
- New: Settings › Roleplay › "Characters can take a chat in person or back to texting". With it on, a character can turn up where you are and start an in-person scene, or leave and go back to texting, when it fits who they are and what's happening. It's off by default.
- New: Mapr › when a character takes a chat in person, they come to your place on the map and stay up to 2 hours. When they go back to texting, they return to their schedule, or go home. The scene card shows the right place and keeps following Mapr. To turn it off, untick "Move characters when the story or a chat says they moved" in Mapr's settings. It needs Mapr 1.0.57.

## Bridge 8.4.36
- New: Import a .zip with scripts. In NovelAI's User Scripts window, tap Import and pick the zip, such as the zip of a full release. You do not need to unpack it. A list shows each script in the zip with your version, and the ones with an update are already ticked. The bridge itself still updates through Tampermonkey.
- Changed: After an import from a zip or from ⬇ Latest release, new scripts are switched on for you.

## Bridge 8.4.34
- Fixed: Camera › a photo that arrives after you leave the Camera stays in the story. Before, NAIPhone removed it the next time you opened the Camera.

## Bridge 8.4.33
- New: The phone window can fit around the on-screen keyboard. It gets smaller while you type, and goes back to its old size and place when the keyboard closes. Turn it on in Settings › Look.

## Bridge 8.4.32
- New: Streamr › when a new message comes, the chat and the Cinema chat box scroll back to the newest message. It also works after you scrolled away to read older messages.

## Bridge 8.4.31
- New: ⬇ Latest release now lists the newest version of each app, also when an app gets an update of its own between two NAIPhone releases. So you can update one app and leave the rest as it is.
- New: The list says when an app needs a newer NAIPhone than you have. That app is then not ticked.
- Changed: The bridge downloads only the scripts that you tick, after you tap Import.

## Bridge 8.4.30
- New: ⬇ Latest release now looks in up to three repos, in order, and uses the first one that answers. The list comes from the phone, Settings › Updates. The window says which repo the scripts come from.
- New: Once a day, the bridge looks in the same repos for a newer bridge. When it finds one, it shows a small notice with an Install link. Tampermonkey then asks you to confirm.
- Changed: When you install the bridge with this link, Tampermonkey gets the next bridge updates from that repo.

## Bridge 8.4.29
- New: Tampermonkey now updates the bridge by itself when a new NAIPhone release comes out, by default once a day. Install this version once by hand, and the next versions come on their own. To check at once, use "Check for userscript updates" in the Tampermonkey menu.
- New: ⬇ Latest release in NovelAI's User Scripts window. It lists the scripts in the newest NAIPhone release, with the version that you have. Scripts with a newer version are ticked. Tick what you want and tap Import. NAIPhone and NAIPhone Lite cannot both be ticked. The import then works like a batch import: you choose To My Account or To This Story once.

## Bridge 8.4.28
- New: Import several scripts at once. In NovelAI's User Scripts window, tap Import and select all the files, such as NAIPhone and its add-on apps. Choose To My Account or To This Story for the first file, and the bridge uses that choice for the rest. It also confirms Upgrade and Replace when a script already exists. A downgrade still waits for your click.

## Bridge 8.4.27
- New: The bridge turns uploaded contact pictures into WebP when the phone setting above is on.

## 9.1.10
- New: Dominance, from 1 submissive to 10 dominant, on the character sheet and in Hex.
- New: Crushes. On a character's sheet, add who they have a crush on, from 1 (butterflies) to 10 (absolute obsession); they bring it into their replies. In Hex you can raise or lower a crush, give them a new one, or set 0 to take one away.
- Changed: Hex shows the same 1 to 10 values as the character sheet. A character with warmth 4 on their sheet shows 4 in Hex; type 8 and they are at 8. 10 and 1 are as far as Hex goes. Clear a box to put it back. Arousal and Drunk still go from 0 to 10. Your presets and current hexes keep working.
- New: 🛍️ App Store. A home-screen app (also in Settings › Apps) that lists the add-on apps, such as Dressr, Mapr and Streamr. It shows which ones are in this story, which have a newer version, and where to get the rest. Tap Get or Update for the steps and the download link. NovelAI doesn't let a script add another script, so you still import the file yourself.
- New: NAIPhone Lite, a second download: the same phone without Lustron, Scrollr, Clickr and Bloomr. Use one or the other, not both. Lite keeps those apps' saved posts, profiles and credits, so moving back to the full NAIPhone brings them back as they were. Your home-screen layout is kept too.
- New: Hide adult-only apps. While adult content is off, Lustron and any add-on marked adult-only no longer show on the home screen or in the App Store. It's on by default; turn it off under Settings › Home Screen Preferences to see them greyed out with 🔞 as before.
- Changed: Discard › Strip Poker is adult-only. While adult content is off, its row is gone from the game list instead of showing greyed out with 🔞 (Discard 1.1.1).
- Changed: Settings › Sound effects now says it needs the bridge, not the old Story Painter userscript.
- Fixed: Streamr reported itself to the phone as 1.31.0 while the file was 1.32.0.
- Streamr › Hide the camera: stream images now show what the phone, webcam or camera sees, without the phone or camera itself in the picture. A mirror shot still shows the phone. Turn it off in Streamr Settings › Display & Chat (Streamr 1.33.0).
- Fixed: Streamr › a fast double tap no longer does an action twice. ▶ Next, Superchat Send, Go Live, End and Take control now run once, and a Superchat or the remote charges you once. A new tip menu, a new channel gag and your Director edits are no longer lost when a beat runs at the same time. Your own stream pays out its tips once when it ends (Streamr 1.34.0).
- Fixed: Streamr › when the phone does not answer, a stream moment, the Director and a new stream now stop with a message and change nothing. Before, a stream could drop to spiciness 1 or to Just Chatting for good, and every guest left. A failed stream image now keeps the old image, and the moment still counts (Streamr 1.35.0).
- Fixed: Streamr › "End & Purge Stream Data" in ⚙️ Settings now ends a stream like the End button. Your own stream pays out its tips and shows its recap, and the channel stats, the channel gags and Needr learn that the stream ended (Streamr 1.36.0).
- Fixed: Streamr › stream images keep the outfit right. A list with only the top no longer makes a streamer bottomless, a garment stays until a stream moment takes it off, and the outfit no longer lands inside the character's fixed look. Pose tags such as "hands on top of head" no longer count as clothes, and objects such as a "health bar" or a "chocolate bar" stay in the image. A long stream now remembers its newest clothes (Streamr 1.37.0).
- Fixed: Streamr › ↩ Rewind now keeps a mood that you set in 🌡️ and the tiers that you changed in the Menu Editor after the moment. A rewind also brings back a noise reaction that waited for the next moment, the VTuber model's face and the mic state of the last line (Streamr 1.38.0).
- Fixed: Streamr › on your own stream, a saved Lewd choice no longer starts a Lewd stream while adult content is off. The camera that you turn on or pause away from the desk keeps your choice, also after the return. A Hex hit now plays out, a reframe no longer uses up the room lines, and the tip goal checks the right amount. The Room drawer lists every contact and has a search, and its count updates. A failed moment puts your typed text back in the chat box (Streamr 1.39.0).
- Fixed: Streamr › a stranger leaves when the Director makes the stream 1-on-1, and Send Off now sends the stranger away on the next moment. A new Director goal starts at 0 Cr, and a full goal passes only its extra credits to a new tier. The "sub_emojis" tag now shows on the chat lines, and "never_styles: custom" works. A streamer no longer speaks the app's own lines, such as a new goal, and a cut-off image prompt no longer draws a guest twice (Streamr 1.40.0).
- New: Streamr › an empty tip menu now offers "Make a tip menu", and a VTuber model has a Delete button. On your own 1-on-1 stream, your viewer can buy from the tip menu. Buying toy control now counts toward the tip goal. The Director's Encounter and "I am in the room" buttons keep your unsaved Director edits. End & Purge asks for a second tap. A failed Superchat keeps your typed message. The stream shows when chat reacts to the room, and a rewind also removes that reaction from the Location Chat (Streamr 1.41.0).
- New: Dressr › a character can now wear up to 6 accessories at once, such as glasses, a necklace and a watch. Tap Equip on another accessory to put it on next to the others. In the Closet, each accessory has its own row and its own Unequip button. Saved outfits, AI outfits and Dressr Data in the lorebook keep every accessory, and all of them reach the image tags (Dressr 1.4.0).
- New: Dressr › lock a piece so it stays on. In the Closet, tap 🔐 Lock next to a worn piece, on any character. A locked piece stays on through outfit changes, saved outfits, uniforms and story changes, and a piece that would go in its place stays off. Any slot can be locked, such as a bracelet, an ankle monitor or a uniform. Other apps can lock and unlock pieces too. You can unlock your own locks with 🔓 Unlock. To unlock a piece that an app locked, turn on Allow Force Unlock in Dressr's Options (Dressr 1.5.0).
- New: Dressr › a lock now has a keyholder: the character who locked it. Only the keyholder can unlock it, so the character who wears it cannot take it off. When you lock a piece in the Closet, the character you play holds the key. An app can give the key to any other character, such as a contact. Allow Force Unlock in Dressr's Options still unlocks any piece (Dressr 1.6.0).
- New: Dressr › tap 🏷️ Re-tag on a saved outfit to set each slot to 📌 Keep or 🎲 Random. Keep leaves what the character wears in that slot on, such as their own shoes. Random puts on a random piece from their closet for that slot each time the outfit goes on (Dressr 1.7.0).
- New: Dressr › save accessory sets and intimate sets. Put the pieces on, tap 💾 Save Equipped and choose 💍 Accessory Set or 👙 Intimate Set. The Outfits tab lists the sets under their own filters, and putting a set on swaps only those pieces. In an outfit's 🏷️ Re-tag screen, the accessories can wear a saved set or a random set. The intimates can wear a saved set (such as a matching bra and panties), a random set, or a random pair (Dressr 1.8.0).
- Fixed: Messenger › characters in the 📍 Location Chat no longer use emoji, emoticons or kaomoji when they speak. They talk out loud, so the chat now takes any emoji out of their lines, and out of a stream's lines too.
- Messenger › in the 📍 Location Chat, roleplay is always on, and actions always show in their own grey bubble, for every character. Their own Actions as blurbs switch no longer matters there.
- Mapr › Map: a crowded map is now easy to read. Most pins show only their icon and the number of people there, and the pin you tap shows its full name. Pin names no longer repeat the town name, and far fewer lines run between the pins (Mapr 1.0.43).
- Mapr › Map: tap a district above the map to see only that district, zoomed in so its pins spread out. Tap All for the whole map. To move or resize a district, tap 📐 Dist first. Before, a tap on a district name started the move mode (Mapr 1.0.43).
- Mapr › Places: the list now starts right under one row. + Add opens a choice of By Hand, From Lore or Generate with AI. A new search field finds a place by its name, its district, its category or a person who is there. The district, category and other filters open with the Filter button, and one line shows what limits the list (Mapr 1.0.44).
- Mapr › Radar: each person now shows Go To, Chat, Invite, Move and one Setup button. Setup opens Pin, Home/Work, GPS and the daily schedule. People with you come first, then people on the way, then the rest by place. A new search field finds a person by name or by place (Mapr 1.0.44).
- Mapr › the lorebook tools (Parse Map Data, Export Map Data, Sync All) and the schedule tools (Sync to Schedules, Gen All Schedules) are now only in ⚙️ Opts. Gen Layout is now only on the Map (Mapr 1.0.44).
- Mapr › every on/off button now looks the same: ☑ with a color means on, ☐ in gray means off, and the label no longer changes. This covers the place options, the room options, the Places filters, GPS and the two move modes of the Map (Mapr 1.0.45).
- Mapr › clearer names. The ⚙️ Opts tab is now ⚙️ Settings. On the Map, Pin and Dist are now Move Pins and Move Districts, in one row with Manage Districts. On the Radar, Pin is now Hold Here, Gen is now Write Schedule, and ↔️ Move has the same name on the Here screen. In Settings, the tools are now named Send Everyone to Schedule, Write All Schedules and Import World from Lorebook (Mapr 1.0.45).
- Mapr › Restore All Default Prompts, Purge Thumbnails and Remove AI Map (before: Grid) now ask before they delete something. The number settings save as you type, with no Save button. Only the drinking age keeps a button, now named Apply. Places shows Open in green and Closed in red, and button text now sits in the center (Mapr 1.0.45).
- Mapr › Edit Place is shorter. Name, district, category, options, hours and description stay open. Rooms & Areas, Schedules & Clothes, Map Position, Image Tags and Lorebook Link are sections that you open with a tap. Each tag field has a label, the hours take text such as 6am, 8pm or 22, and Delete sits on its own line under Cancel and Save (Mapr 1.0.46).
- Mapr › the Here screen tells you when you look at a place where you are not, with a ↩ My Place button that leads back. The log on Here shows only arrivals and departures of that place, and the Radar has the travel log of the whole world in a closed section (Mapr 1.0.46).
- Mapr › plain words: V5 Scenery Tags are now Image Tags, Sub-Zones are Rooms & Areas, Clothes Source is Changing Spot, and the <<<MAPR_DATA>>> marker is now named a map data block. The Lorebook Link shows the title of the entry, not its ID. Hook Diagnostics is now a closed Developer Info section in Settings (Mapr 1.0.46).
- Mapr › buttons are larger and easier to tap, the smallest text is larger, and each tab now opens at its top (Mapr 1.0.46).
- Fixed: OurSpace › bulletins and wall comments in the background no longer come far more often than Messenger texts or Scrollr posts (OurSpace 1.11.1).
- New: OurSpace › Hide the camera: album photos keep their early-2000s snapshot look, with no phone or camera in the picture. A mirror shot still shows the phone. Turn it off in OurSpace Settings (OurSpace 1.12.0).

## Bridge 8.4.26
- Changed: The Story Painter is built into the bridge. A fresh install is now the script plus one userscript. If you still have the separate "NAIPhone — Story Painter & Sounds" in Tampermonkey, remove it; while both are installed only one runs, so nothing is painted twice.

## 9.1.9
- Streamr › Steady camera: stream images now keep the same room, camera spot and layout from beat to beat. 🔄 Reroll still gives a new look, and the next images keep that look. Three switches in Streamr Settings › Display & Chat turn each part off: the same image seed, camera and place tags from Streamr instead of the AI, and one fixed camera spot and shot size for new streams. Mid stream, the 🎬 Director changes the Camera View Tags, the Background Tags and the new Image Seed field. 🎲 picks a new seed, and an empty field gives a new seed on the next image (Streamr 1.32.0).
- Fixed: Messenger › with Mapr turned off for Messenger under Settings › Apps › Location providers, the 📍 Location Chat button now hides. Before, it showed an empty chat.
- Streamr › Room guests without a map app: with no map app for Streamr, you can put up to 4 contacts in the room with you on your own stream. Pick them on the Go Live screen or in 🧰 Tools › 👥 Room, then move them on or off camera (Streamr 1.29.0).
- Streamr › Location providers: with Mapr turned off for Streamr under Settings › Apps › Location providers, Streamr now ignores Mapr fully. The stream no longer shows in the Location Chat, and you join the streamer with 📍 I am in the room in the Director. On your own stream, the room list empties (Streamr 1.28.0).
- Streamr › Place at stream start: with no map app, the Stream Setup in the Lobby and the Go Live screen have a 📍 Place field and a Public place switch. The stream starts at that place, so strangers and the room follow it from the first moment (Streamr 1.28.0).
- Fixed: Streamr › with Mapr, a stranger no longer leaves and the 🕵️ meter no longer resets when Mapr has no place for the streamer for a moment, such as after a failed check or a deleted place (Streamr 1.28.0).
- Fixed: Streamr › the Lobby channel list shows only your Messenger contacts. Places and other lorebook entries no longer show up as channels (Streamr 1.28.0).
- Fixed: Streamr › with Mapr, the Director no longer shows the Public place switch and 📍 I am in the room when Mapr has no place for the streamer. An 📍 I am in the room from before Mapr started ends when Mapr starts (Streamr 1.28.0).
- Fixed: Streamr › with no map app, a new Background in the Director now moves a From Location stream too, so a stranger stays behind (Streamr 1.28.0).
- New: Mapr › 📥 From Lore lists every entry of a lorebook category that is marked as places. Put type:place in the category name, such as Places [type:place], or in the category's entry header. A type: line in an entry itself still wins. The search also finds entries by their category name (Mapr 1.0.39).
- Fixed: Mapr › buttons that show only an emoji or a symbol, such as ✏️, 🙈, ★ or ◀, now show it in the center of the button (Mapr 1.0.40).
- Fixed: Streamr › buttons that show only an emoji or a symbol, such as ✕, 🌶️ or ✏️, now show it in the center of the button (Streamr 1.29.1).
- New: Dressr › 🩱 Coverage & Exposure. Dressr now knows what each part of the body shows in the clothes a character wears, such as the chest, the back, the thighs or the feet. In the item editor, fix a piece that Dressr reads wrong: pick Not Exposing, Upper Only, Lower Only, Both or Custom, tap a body zone to set it by hand, and add or remove traits. The Closet's Active Snapshot Tags & Coverage section lists the zones, an exposure score and the traits, with a ✏️ Fix button next to each piece that shows the underwear. Other apps can follow these changes with no extra generation (Dressr 1.2.0).
- New: Dressr › your coverage fixes now change the image tags. A trait you add puts its tag in the picture (wet adds wet clothes, torn adds torn clothes). A trait you remove takes its words out of the piece's tags (-sheer turns sheer white blouse into white blouse). A body zone set to exposed adds a tag such as bare shoulders or midriff, as long as no other piece covers it. The item editor shows the tag changes under Coverage & Exposure. Tags for suggestive looks need Adult Content and an adult character (Dressr 1.2.1).
- New: Dressr › trait buttons under Coverage & Exposure. Tap a trait to add it (+), tap again to remove it (−), and a third time to turn it off. The buttons and the text box show the same list, and Enter in the text box applies the traits you type. A trait that Dressr finds in the words shows (auto). Traits for suggestive looks show only with Adult Content and an adult character (Dressr 1.2.2).
- New: Messenger › New Messages at Top, under Settings › Chats. A chat shows the newest message first, so a new message is in view without a scroll. Load Older Messages moves to the bottom. With the bridge, it needs bridge 8.4.24, so the bridge scrolls to the top and not to the bottom.
- Fixed: Age check › adult characters no longer fail the age check for Bloomr, Lustron, Clickr and other adult apps because of a wrong read. The age in the character sheet now wins over the lorebook entry. In a lorebook entry, the check now reads Age("25"), "Sarah. Age: 25", ages in words such as twenty-five, and an Age: line with a birth year, birthday or height. It no longer takes "looks 16 years old" or "drives a 15-year-old car" as the character's age. It also finds the entry after you make it again.
- Streamr › Custom streams: pick ✍️ Custom as the stream type and write what the stream is about. The AI follows your idea for the whole stream, on your own stream too. Turn on 1-on-1 to make it a private stream for one viewer.
- Streamr › Strangers: a stranger can also come as a small group or a crowd. Small things can also happen nearby, such as a stray dog, a fender bender or someone who needs help. Settings set how often each of these happens. With no map app, strangers come to IRL streams too: the Director has a Public place switch, and the Background text says where the stream is.
- Streamr › Location Chat: with no map app, tap 📍 I am in the room in the Director to join the streamer.
- Streamr fixes: a poll closes on its last beat, also on your own stream.
- New: Mapr › ✨ Layout makes a whole map from a short description, such as "a fishing town with a harbor and an old town on the hill". The AI writes the districts and places, and a preview shows the new map first. Then tap Append to add it to your map, Overwrite to replace your map, or Reject to keep your map as it is. The AI makes the map in small steps. If a step fails or the page reloads, the steps that are done stay saved, and ▶ Resume on the Map finishes the rest (Mapr 1.0.37).
- New: Mapr › ✨ Generate Place: with 🏠 Home picked, choose who lives there from your contacts (with search and pages), and add bedrooms with the residents who sleep in each. The AI writes the home and each bedroom to fit its residents, and the new place becomes their home. A generated home is always open (Mapr 1.0.38).
- New: Mapr › 📌 Pin: drag a pin on the map to move it. Tap 📌 Pin first, so a tap on a pin does not move it by mistake. Needs bridge 8.4.24 (Mapr 1.0.37).
- New: OurSpace › Pics: tap 📤 Upload to add your own image to an album, or tap ✏️ on a photo and then 📤 Use My Own Image to put your image in its place. With Edit mode on in Settings, tap ✏️ on another character's OurSpace profile to change their mood, status, song, blurbs and interests by hand (OurSpace 1.10.0).
- Fixed: Needr › a switch of point of view to a contact no longer deletes that contact's needs and change log (Needr 1.2.1).
- Fixed: Needr › an undo in the story no longer takes back many old need changes at once, and it takes back the changes of the undone passage right away (Needr 1.2.1).
- Fixed: Needr › a story release or sleep now lowers the need all the way, as the change log says (Needr 1.2.1).
- Fixed: Needr › with Mapr, a character at a home with no rooms eats three meals a day, and steps in and out of a kitchen no longer feed them again and again (Needr 1.2.1).
- Fixed: Needr › a partner tag can use a name (needr:partner=mara), not only a contact id (Needr 1.2.1).
- Fixed: Needr › a place cleared in Mapr no longer keeps a character awake all night, and a clock that goes back no longer freezes needs (Needr 1.2.1).
- Fixed: Needr › the story reading skips meals and sleep that did not happen ("skipped lunch") and lights that were turned on, and it knows names with accents and two-letter names (Needr 1.2.1).
- Fixed: Needr › a fixed need (needr:fixed=) no longer changes from the story or other apps and shows 🔒 Fixed. A hand change of arousal also stops private time while it holds (Needr 1.2.1).
- Fixed: Needr › the value next to a slider follows the slider, the speed slider no longer jumps, and contacts with no picture show their first letter (Needr 1.2.1).
- New: Settings › 🐞 Debug info shows one text box to copy into a bug report: the NAIPhone and bridge versions, the version of each external app, whether adult content is on, the number of contacts, and each phone hook with the apps behind it and their priorities. The bridge version needs bridge 8.4.25. An app shows its version from Discard 1.1.0, Dressr 1.3.0, Mapr 1.0.42, Needr 1.3.0, OurSpace 1.11.0 and Streamr 1.30.0.
- New: Streamr › a 🎮 Toy switch in the Lobby and the Stream Director turns the remote toy on or off for one stream. Older streams keep the toy on (Streamr 1.31.0, by LazinessInPerson).

## 9.1.8
- New: Switch between texting and an in-person scene from the chat's top bar. The 💬 / 👥 button flips it: in person turns roleplay on for that chat if it was off, and a line in the chat marks the change ("…are together now, in person." / "…Back to texting."). The location app does not flip it back.
- New: The quill is back in the chat's top bar for photos: feather = normal, camera = a photo with the next reply, camera with a line = no photos in this story. Tap to cycle.
- Changed: The Story Arc's example text no longer uses a character name.
- New: Voice messages with your device's voice (by Cable). Settings › Sound has a Voice language list of the languages installed on your device (instead of typing codes like fr-FR), Speed and Pitch sliders, and a ▶ Test button with your own phrase. Each character can have their own voice language, speed and pitch, or always use NovelAI's voice (character settings, under Voice Messages Only). In group chats each message uses its sender's voice. Needs bridge 8.4.23.
- New: A tighter leash on Xialong in chats. Each reply is checked for leaked thinking, image tags written as text, notes about the scene, and names or other people's lines in the message. A broken reply is thrown away and tried once more, with a note saying what went wrong; anything still broken after that is cleaned out. The last thing Xialong reads before replying is now a short reminder of who the character is, to keep it in character and on the story.
- New: Story Arc pace. Each arc has a pace: slow burn (each beat takes at least 30 replies), steady (12) or quick (4). Until a beat's replies are up, the AI only builds toward it with small moments and is told not to let it happen; after that it may happen when the moment feels natural. The arc editor shows how far along the current beat is, and Let it happen now skips the wait. New arcs start on slow burn; arcs made before this keep steady. Plix can change the pace too.
- Fixed: A chat's own arc (Director › Story arc › Arc for this chat only) was saved but never used. It now steers that chat.
- Fixed: Chats could get none of the story text, so characters did not know what was happening in the story. With a small context size (8k, the default with Opus off) the room left for the story was often under 2048 tokens, and it was rounded down to nothing. Chats now get whatever story text fits.
- Changed: Chat replies pay more attention to the story. The last few sentences of the story are repeated right before each reply, and characters who were there or would have heard are told they know what happened and can bring it up. (If you changed the "Story context awareness instruction" yourself, yours is kept.)

## 9.1.7
- Streamr › Go Live: tap 🔴 Go Live to host your own stream on a webcam or your phone, with a VTuber avatar, guests and a tip goal if you want. You say and do things yourself, and the AI writes the viewers, the guests and the chat. Your stream shows in the Location Chat, and your channel grows when the stream ends.
- Streamr › Location Chat: a stream and the Location Chat share the room. At a streamer's place, the Location Chat shows a LIVE pill, and what happens in one reaches the other. Tap 📍 In Room to step into view of the camera or out of it.
- Streamr › Stream screen: the status pills sit on the stream image, and the layout pill switches between Split, Cinema and Chat views. Live chat can show on the image as a box or in random spots on the screen, danmaku style. Settings set the text size of the streamer and of the chat, and the size of the chat box. The dock has two rows, and the other tools are in the 🧰 Tools sheet.
- Streamr › Tip menu and goals: tap 📋 Menu to buy a request at a fixed price, and the streamer does it on camera. A goal ladder is a row of tip goals, each with its own reward. Edit both in the Director or on your own stream.
- Streamr › Camera angles: tap 🎥 Angle to pick the angle of the next stream image, or lock it.
- Streamr › Mood: a streamer's mood carries from moment to moment, and the stream image shows it. With Needr, a stream starts from the character's Needr state and sends its changes back. See and set the mood with 🌡️.
- Streamr › Running gags: tap 📌 Pin to save a moment as an inside joke, and the regulars bring it up in later streams. Edit the gags under 📜 Lore.
- Streamr › Strangers: with Mapr, a phone stream at a café, a park or a bar can draw a stranger who talks with the streamer for a few moments. Call one with 🎲 Encounter in the Director. Settings set how often strangers walk up.
- Streamr › Viewer control: on some streams, viewer tips change what happens for a moment or two. Tap 🎮 to take control yourself, or give control to a VIP on your own stream.
- Streamr › Off camera: in the streamer's room but off camera, you can try to distract the streamer, and chat notices. At a public place, a 🕵️ meter shows how close the people nearby are to noticing.
- Streamr fixes: a stream moment no longer shows an empty chat, and chat messages no longer start with "[sub]" or "[vip]". A custom Superchat amount works without a tap on Apply, and a VTuber's clothes stay correct for the whole stream.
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
