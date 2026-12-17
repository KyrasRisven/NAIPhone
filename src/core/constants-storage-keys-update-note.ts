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

let updateNote = "NEW in 9.1.10: APP STORE\n・🛍️ App Store: a new home-screen app (also in Settings › Apps) that lists the add-on apps, such as Dressr, Mapr and Streamr. It shows which ones are in this story, which have a newer version, and where to get the rest. Tap Get or Update for the steps and the download link.\n・NAIPhone Lite: a second download, the same phone without Lustron, Scrollr, Clickr and Bloomr. Use one or the other. Your posts, profiles and credits in those apps are kept for when you go back to the full NAIPhone.\n・Hex: Dominance (1 submissive to 10 dominant) and Crushes (1 butterflies to 10 absolute obsession), on the character sheet too. Hex now shows the sheet's 1 to 10 values: warmth 4 on the sheet shows 4 in Hex.\n・Hide adult-only apps: while adult content is off, Lustron and adult-only add-ons are hidden from the home screen and the App Store. Turn it off under Settings › Home Screen Preferences.\n・Bridge 8.4.26: the Story Painter is now built into the bridge. If you still have the separate Story Painter userscript in Tampermonkey, remove it.";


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

