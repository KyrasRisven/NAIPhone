// ============================================================================
// Core: constants, storage keys & update note
// ============================================================================

const PROTAGONIST_ID = "__PROTAGONIST__";
const SYSTEM_ID      = "__SYSTEM__";

// Default persona when currentPersonaId is missing: explicit __PROTAGONIST__ contact, else first personal contact.
function pickDefaultPersonaId(contacts: ChatContact[]): string {
    const list = contacts || [];
    const protag = list.find(c => c.lorebookId === PROTAGONIST_ID && c.inContacts !== false);
    if (protag) return PROTAGONIST_ID;
    const firstPersonal = list.find(c => !c.isGroup && c.inContacts !== false);
    if (firstPersonal) return firstPersonal.lorebookId;
    const any = list.find(c => c.inContacts !== false) || list[0];
    return any ? any.lorebookId : PROTAGONIST_ID;
}
const STORAGE_KEY_DATA  = "messenger_data";
const STORAGE_KEY_CONTACTS = "contacts_data";
const STORAGE_KEY_DATA_TEMP_LAST_GOOD = "messenger_data_last_good";
// 8.65.0: a second copy of the contact list, kept in the story. If the main
// copy ever comes back unreadable it is restored from this instead of being lost.
const STORAGE_KEY_CONTACTS_BACKUP = "contacts_data_backup";
const STORAGE_KEY_CACHE = "app_cache";
const STORAGE_KEY_IMAGE = "image_requests";
const STORAGE_KEY_CLICKR = "clickr_data";
const STORAGE_KEY_CLOCK_TICK_SEQ = "naiphone_clock_tick_seq";
const STORAGE_KEY_OUTFIT_SNAPSHOTS_TEMP = "naiphone_outfit_snapshots";
const STORAGE_KEY_LOCATION_SNAPSHOTS_TEMP = "naiphone_location_snapshots";
const STORAGE_KEY_EXT_GALLERY = "naiphone_ext_gallery_v1";
const EXT_HOOKS_VERSION = "1.7";  // 9.1.7: 1.6 adds the live stream bus (naiphone:stream:*), and 1.7 adds streams that the player hosts
const SCRIPT_VERSION = "9.1.10";
/** 9.1.10: true in NAIPhone Lite, which leaves out Lustron, Scrollr, Clickr and Bloomr. tools/join.js sets it. */
const NAIPHONE_LITE: boolean = /*@NAIPHONE_LITE*/false;
/** When true, append generation params (e.g. max_tokens) to LLM context blocks and debug previews */
const APPEND_LLM_PARAMS_TO_CONTEXT = false;

let updateNote = "NEW in 9.1.10: APP STORE AND NO CAMERA IN STREAM IMAGES\n・🛍️ App Store: a new home-screen app (also in Settings › Apps) that lists the add-on apps, such as Dressr, Mapr and Streamr. It shows which ones are in this story, which have a newer version, and where to get the rest. Tap Get or Update for the steps and the download link.\n・NAIPhone Lite: a second download, the same phone without Lustron, Scrollr, Clickr and Bloomr. Use one or the other. Your posts, profiles and credits in those apps are kept for when you go back to the full NAIPhone.\n・Hex: Dominance (1 submissive to 10 dominant) and Crushes (1 butterflies to 10 absolute obsession), on the character sheet too. Hex now shows the sheet's 1 to 10 values: warmth 4 on the sheet shows 4 in Hex.\n・Hide adult-only apps: while adult content is off, Lustron and adult-only add-ons are hidden from the home screen and the App Store. Turn it off under Settings › Home Screen Preferences.\n・Streamr › Hide the camera: stream images now show what the phone, webcam or camera sees, without the phone or camera itself in the picture. A mirror shot still shows the phone. Turn it off in Streamr Settings › Display & Chat (Streamr 1.33.0).\n・New: Dressr › a character can now wear up to 6 accessories at once, such as glasses, a necklace and a watch. Tap Equip on another accessory to put it on next to the others. In the Closet, each accessory has its own row and its own Unequip button. Saved outfits, AI outfits and Dressr Data in the lorebook keep every accessory, and all of them reach the image tags (Dressr 1.4.0).\n・New: Dressr › lock a piece so it stays on. In the Closet, tap 🔐 Lock next to a worn piece, on any character. A locked piece stays on through outfit changes, saved outfits, uniforms and story changes, and a piece that would go in its place stays off. Any slot can be locked, such as a bracelet, an ankle monitor or a uniform. Other apps can lock and unlock pieces too. You can unlock your own locks with 🔓 Unlock. To unlock a piece that an app locked, turn on Allow Force Unlock in Dressr's Options (Dressr 1.5.0).\n・New: Dressr › a lock now has a keyholder: the character who locked it. Only the keyholder can unlock it, so the character who wears it cannot take it off. When you lock a piece in the Closet, the character you play holds the key. An app can give the key to any other character, such as a contact. Allow Force Unlock in Dressr's Options still unlocks any piece (Dressr 1.6.0).\n・New: Dressr › tap 🏷️ Re-tag on a saved outfit to set each slot to 📌 Keep or 🎲 Random. Keep leaves what the character wears in that slot on, such as their own shoes. Random puts on a random piece from their closet for that slot each time the outfit goes on (Dressr 1.7.0).\n・New: Dressr › save accessory sets and intimate sets. Put the pieces on, tap 💾 Save Equipped and choose 💍 Accessory Set or 👙 Intimate Set. The Outfits tab lists the sets under their own filters, and putting a set on swaps only those pieces. In an outfit's 🏷️ Re-tag screen, the accessories can wear a saved set or a random set. The intimates can wear a saved set (such as a matching bra and panties), a random set, or a random pair (Dressr 1.8.0).\n・Fixed: Messenger › characters in the 📍 Location Chat no longer use emoji, emoticons or kaomoji when they speak. They talk out loud, so the chat now takes any emoji out of their lines, and out of a stream's lines too.\n・Messenger › in the 📍 Location Chat, roleplay is always on, and actions always show in their own grey bubble, for every character. Their own Actions as blurbs switch no longer matters there.\n・Mapr › Map: a crowded map is now easy to read. Most pins show only their icon and the number of people there, and the pin you tap shows its full name. Pin names no longer repeat the town name, and far fewer lines run between the pins (Mapr 1.0.43).\n・Mapr › Map: tap a district above the map to see only that district, zoomed in so its pins spread out. Tap All for the whole map. To move or resize a district, tap 📐 Dist first. Before, a tap on a district name started the move mode (Mapr 1.0.43).\n・Mapr › Places: the list now starts right under one row. + Add opens a choice of By Hand, From Lore or Generate with AI. A new search field finds a place by its name, its district, its category or a person who is there. The district, category and other filters open with the Filter button, and one line shows what limits the list (Mapr 1.0.44).\n・Mapr › Radar: each person now shows Go To, Chat, Invite, Move and one Setup button. Setup opens Pin, Home/Work, GPS and the daily schedule. People with you come first, then people on the way, then the rest by place. A new search field finds a person by name or by place (Mapr 1.0.44).\n・Mapr › the lorebook tools (Parse Map Data, Export Map Data, Sync All) and the schedule tools (Sync to Schedules, Gen All Schedules) are now only in ⚙️ Opts. Gen Layout is now only on the Map (Mapr 1.0.44).\n・Mapr › every on/off button now looks the same: ☑ with a color means on, ☐ in gray means off, and the label no longer changes. This covers the place options, the room options, the Places filters, GPS and the two move modes of the Map (Mapr 1.0.45).\n・Mapr › clearer names. The ⚙️ Opts tab is now ⚙️ Settings. On the Map, Pin and Dist are now Move Pins and Move Districts, in one row with Manage Districts. On the Radar, Pin is now Hold Here, Gen is now Write Schedule, and ↔️ Move has the same name on the Here screen. In Settings, the tools are now named Send Everyone to Schedule, Write All Schedules and Import World from Lorebook (Mapr 1.0.45).\n・Mapr › Restore All Default Prompts, Purge Thumbnails and Remove AI Map (before: Grid) now ask before they delete something. The number settings save as you type, with no Save button. Only the drinking age keeps a button, now named Apply. Places shows Open in green and Closed in red, and button text now sits in the center (Mapr 1.0.45).\n・Mapr › Edit Place is shorter. Name, district, category, options, hours and description stay open. Rooms & Areas, Schedules & Clothes, Map Position, Image Tags and Lorebook Link are sections that you open with a tap. Each tag field has a label, the hours take text such as 6am, 8pm or 22, and Delete sits on its own line under Cancel and Save (Mapr 1.0.46).\n・Mapr › the Here screen tells you when you look at a place where you are not, with a ↩ My Place button that leads back. The log on Here shows only arrivals and departures of that place, and the Radar has the travel log of the whole world in a closed section (Mapr 1.0.46).\n・Mapr › plain words: V5 Scenery Tags are now Image Tags, Sub-Zones are Rooms & Areas, Clothes Source is Changing Spot, and the <<<MAPR_DATA>>> marker is now named a map data block. The Lorebook Link shows the title of the entry, not its ID. Hook Diagnostics is now a closed Developer Info section in Settings (Mapr 1.0.46).\n・Mapr › buttons are larger and easier to tap, the smallest text is larger, and each tab now opens at its top (Mapr 1.0.46).\n・Fixed: OurSpace › bulletins and wall comments in the background no longer come far more often than Messenger texts or Scrollr posts (OurSpace 1.11.1).\n・Fixed: Streamr › a fast double tap no longer does an action twice. ▶ Next, Superchat Send, Go Live, End and Take control now run once, and a Superchat or the remote charges you once. A new tip menu, a new channel gag and your Director edits are no longer lost when a beat runs at the same time. Your own stream pays out its tips once when it ends (Streamr 1.34.0).\n・Bridge 8.4.26: the Story Painter is now built into the bridge. If you still have the separate Story Painter userscript in Tampermonkey, remove it.";


async function isSpeedOverSafetyEnabled(): Promise<boolean> {
    try {
        return (await getConfigValue("speed_over_safety")) === true;
    } catch {
        return false;
    }
}

function compareScriptVersions(a: string, b: string): number {
    const _parse = (v: string): number[] => (v || "")
        .split(".")
        .map(x => parseInt((x || "").replace(/[^\d].*$/g, ""), 10))
        .map(n => isNaN(n) ? 0 : n);
    const aa = _parse(a);
    const bb = _parse(b);
    const len = Math.max(aa.length, bb.length, 3);
    for (let i = 0; i < len; i++) {
        const av = aa[i] || 0;
        const bv = bb[i] || 0;
        if (av > bv) return 1;
        if (av < bv) return -1;
    }
    return 0;
}

