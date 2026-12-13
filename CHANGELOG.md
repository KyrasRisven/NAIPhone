# Changelog

Newest first. The same notes show in the phone after an update.

## 9.1.5
- New: Wishbox! An all-in-one gift system and outfit manager for characters. Characters make wishlists and you can buy them items anonymously or with your name on it, and if they accept the gift they will add it to their closet. Also has an outfit system that integrates with the other new app:
- New: Mapr! A location and travel management app. Characters can have schedules including work, school, and free time. Characters will travel to locations based on their schedule and each location has an outfit hint that tells the character what to wear at that location. Synced with the NaiPhone clock.
- Feature: Only want the locations or outfits in some apps? You can toggle which apps listen to the new outfit and location hooks in the settings.
- Feature: Wishbox - Save/Load from a special lorebook entry a <<WISHBOX_DATA>> entry that stores characters gift lists and outfits for easy transport or for generating in an external AI.
- Feature: Mapr - Like above <<MAPR_DATA>> saves places and schedules for easy transport or for letting an external AI generate them.
- Backend: New hooks for outfit management, location management, clock management, and gallery management from external apps.
- Feature: Outfits follow the story. When the story or a roleplay chat says someone takes clothes off or changes, Core keeps a `narrative_sync` outfit layer so photos follow. By default the wardrobe app has the final say: the layer sits below it (priority 40), story changes are sent to the wardrobe app as removals, and the layer only shows for characters the wardrobe has no outfit for. "Story changes can override the wardrobe app" puts it above (priority 75). A free regex check runs first; one small low-temperature generation runs only when the new text mentions clothes. A SCENE `wearing:` line in RP is used directly with no generation. Undo/rewind never re-reads old story text. Manual changes in Wishbox (`reason: "user_action"`) drop the story layer. Toggle and a Clear button are under Settings › Apps › Clothing providers (Hook A).
- Backend: Core handles `naiphone:outfit:removeItem` (and the `unequip` / `wishbox:*` aliases) addressed to it: it forwards to the matching or highest-priority outfit provider, relays the `removeItemAck`, and falls back to the story layer after ~450 ms. New RPCs `removeOutfitItem` / `unequipOutfitItem`.
- Feature: texting-only chats (roleplay off, groups included) also feed the story outfit layer. Messages are labelled by sender so "I" means the right person, the regex check also catches first-person texting phrases ("im in my pjs", "just got changed"), and the extractor ignores plans, other days and photos. Background texts count too. Clothes from texting carry a `dayKey` and lapse at 4 am on the phone's clock (not midnight, since a lot of texting happens around then). A character's story outfit layer also resets when a location provider (Mapr) moves them to a different place; a `"*"` location resets everyone's. Own toggle under Clothing providers (Hook A).
- Change: the phone's day (`phoneDayKey`, used by daily outfits and texting outfits) turns over at 4 am and always follows the phone's clock: the tracked date when date tracking is on, else a new midnight counter on the clock (`virtualClock.dayIndex`), real time only when the clock is off. A clock that is set rather than advanced (time skip, editing a message's time, the clock settings) counts as passing midnight when it goes from 6 pm or later to before noon, and moves the tracked date with it; crossing 4 am from before 4 am lands on the new day by itself. Moving the clock backwards is assumed to be rare. Existing daily outfits are picked once more after updating, because the day key changed.
- Feature: Characters know their closet. Wishbox tells NAIPhone what clothes each character owns and whether they can get to them: away from home, they know what is in their closet but that they cannot change into it until they are back. Shows in chat replies and the story context.
- Feature: The story can give and take clothes. New things a character puts on, gets to keep (bought, a gift) or loses for good (ruined, lost, given away) go to Wishbox: borrowed pieces are worn and dropped when they come off, kept pieces go in the closet, lost ones leave it. Apps can do the same with the new `naiphone:outfit:addItem` / `discardItem` hooks (Wishbox 1.0.21).
- Feature: optional 👕 button in the phone's top bar (Settings › Apps › Clothing providers, off by default). It shows what the people in the open chat (or everyone with an outfit) are wearing as the current app sees it, which outfit app it comes from, and any change NAIPhone made itself (story, roleplay or texting), with what caused it, how long it lasts, and an undo button.
- Fixed: an outfit layer's `suppressTags` now apply even when it has no `v5Tags`.

## 9.1.4

From LazinessInPerson's pull request #6, cleaned up for merging (line endings, file location, one type fix; see below).

- New: generation helpers. When NAIPhone's own output budget (2048 tokens per 4 minutes) runs out, text generation falls back to installed helper scripts (`apps/helper/NAIPhone-Helper.naiscript`), each with its own budget. Applies to plain and story generation and to external apps' requests. Each helper's panel has a Tap to refill button, because NovelAI only returns a script's used tokens after 4 minutes and after its panel is touched; the output-token info shows each helper's state. On by default; turn off with Use Generation Helpers in the script settings
- New: Lustron comments on posts (fans, creator replies, contacts; add, edit, delete, regenerate; per-post settings) and clickable creator profiles, editable in Edit mode or with the Lustron Debug Panel option
- New: the refresh button on Scrollr and Lustron comments opens a picker: follow settings, a random commenter, or a specific contact
- Fixed: leftover `</think>` tags in comments, rewrites and snapshot descriptions
- Fixed: Camera Rewrite and Reshoot continue from the photo's own scene, not the newest photo's
- Fixed: Bloomr and Lustron image requests carry the model and generation settings, so Bloomr overlay images use V5 when set
- Repo: added the Story Painter userscript (`bridge/NAIPhone-story-painter.user.js`, v1.6.1). It was never in the repo or the release downloads, so anyone who installed from GitHub had Camera photos stuck on "Developing" and no phone sounds. README install steps now include it
- Cleanup when merging: line endings converted from Windows (CRLF) to Unix (LF), the helper moved from `src/` to `apps/helper/`, and a cast added in the helper router so `tools/check.mjs` passes

## 9.1.3

YOUR SETTINGS NOW SURVIVE UPDATES

- New: NovelAI resets the script settings panel (Display Adult Content, Phone Sounds, token limits and the rest) to its defaults whenever a new version is uploaded, and scripts can't change the panel. NAIPhone now remembers every panel value (`config_memory`, in script storage with a copy in the story). When a new version starts and a panel value has changed since the last version, the previous choice is used until that setting is changed in the panel. A toast lists the settings that were kept. All `api.v1.config.get` calls go through `getConfigValue`
- This takes effect from 9.1.3 on, so panel settings need setting once more after installing it
- New: phone settings (`user_preferences`) are copied into the story (`user_preferences_backup`) and restored from there if script storage is empty, for example after deleting and re-adding the script

## 9.1.2

SAFETY FIX. Please update. Bridge 8.4.20 recommended

- Fixed: saved data is written the way 9.1.0 wrote it again. 9.1.1 turned every saved value into text and replaced NovelAI's storage functions for all callers; after that, players reported Scrollr stalling and messages vanishing. Only the contact list (and its backup) stays as text, since that is the key that was getting corrupted. Data saved by 9.1.1 still loads
- New: a save that would empty two or more chats whose contact still exists, or overwrite a message store that exists but cannot be read, is blocked with a warning
- Fixed: a failed background reply re-drew the contact list, which rolled for background activity again, so failures could chain until a reload. Background rolls are now at least 15 seconds apart
- Unread badges only write when something new was seen, and a failure in them can no longer stop Scrollr, a chat or the contact list from opening
- Changed: characters under 18 can no longer be added to Bloomr or Lustron. The age is read from the character sheet, the Bloomr profile or the lorebook entry ("Age: 16", "16 years old"). Character sheets no longer require an adult age (Kyras)
- New app: OurSpace (`apps/ourspace/`), an all-ages retro social network that runs as its own script (Kyras)

## 9.1.1

FIXES + UNREAD BADGES. Merged Kyras's fixes. Bridge 8.4.20 recommended

- Fixed: a message ending in ":)" (or with "me:" / "re:" anywhere in it, like "I'm here :)" or "score: 5") was swallowed and your persona replied instead. me: and re: now only work at the start of a message
- Fixed: "DATA CORRUPTION DETECTED IN STORY STORAGE KEY: contacts_data" coming back every few messages. Nothing can write a broken value to storage now, and a broken contact list repairs itself from the backup, a session snapshot, or your chats and lorebook (Kyras). If none of those work, the unreadable value is kept under contacts_data_quarantine before the list is reset
- Fixed: "ACTIVITY_VALS is not defined" on some settings pages (Kyras)
- New: red unread counts on the Messenger, Scrollr and Lustron icons and on each chat in the contact list. Existing chats start as read
- New: when you say good night, brb or talk later, the character answers in the same moment instead of jumping ahead to "good morning"
- From Kyras's fork: story passage tools, shared photo adjust, colour picker, one shared window for the contact on/off lists, and removal of unused code
- Repo: tools/check.mjs now pins TypeScript 5.9 settings, so the check gives the same result after a fresh npm install

## 9.1.0

APPS AS SEPARATE SCRIPTS. Card games moved out. Bridge 8.4.20 recommended

- NAIPhone can now host apps that live in their own .naiscript file: a home-screen icon, screens and pop-ups inside the phone, settings under Settings › Apps, background activity and story context. Built by Kyras (external app API naiphone-ext/1.0, host v1.3)
- Discard (Hold'em, Blackjack, Durak, Strip Poker) is now NAIPhone-ExtApp-Discard.naiscript. Add it to the story as a second script to keep playing; it keeps using the same saved data (discard_data), so your progress should carry over. This freed about 300 KB, so NAIPhone has room to grow under NovelAI's 2 MB limit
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
