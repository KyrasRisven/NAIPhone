# Apps

Each folder is an app that runs as its own NovelAI script and plugs into NAIPhone through the external app API (`docs/external-apps.md`). Add the app's `.naiscript` to the same story as NAIPhone and its icon appears on the phone's home screen.

| App | What it is |
| --- | --- |
| `discard/` | Card games: Texas Hold'em, Blackjack, Durak and Strip Poker, with character dialogue and portraits. Moved out of the main script in 9.1.0. By Kyras, from the original built-in version. |
| `helper/` | Generation helper: not an app with an icon. Each copy lends NAIPhone its own output-token budget when NAIPhone's runs out. To add several, import it more than once and give each copy its own `id:` line and `PHONE_HELPER_NUMBER`. Tap a helper's panel to let it refill. Turn helpers off with Use Generation Helpers in NAIPhone's script settings. By LazinessInPerson. |
| `ourspace/` | Social Media: An all-ages social media platform with profiles, pictures, and comment systems. |
| `dressr/` | Closet and Outfit Manager: what each character owns and wears, saved outfits for different occasions, and try-on photos.
| `mapr/` | Locations: Characters can exist in locations, have schedules, move around, and reject your invites because they're busy (hopefully they won't).
| `planr/` | Calendar: plans, birthdays and deadlines on the phone's clock, with reminders. Reads birthdays from the lorebook, and tells the story about the plans that come soon. |
| `zwrd/` | Time stop: the phone clock stands still, and only you and the characters you choose can move. Uses the time hold of the app API (`holdTime`), so it needs NAIPhone 9.1.12. |
Bloomr is built into the main script. Kyras's separate Bloomr app is a test build; do not add it alongside the built-in one.

## The App Store list

`apps.json` lists these apps for the phone's 🛍️ App Store screen: id, name, icon, version, file and a one-line description. The build copies it into NAIPhone. When you change an app's version, change it in `apps.json` too; `node tools/check.mjs` fails when they differ. A new app needs a new entry here to show in the store. Set `"adultOnly": true` on an adult-only app, so the store can hide it while adult content is off.
