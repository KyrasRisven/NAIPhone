// ── NAIPhone Lite: stand-ins for the apps it leaves out ─────────────────────
//
// Only in NAIPhone Lite (tools/join.js --lite). Lite leaves out Lustron,
// Scrollr, Clickr and Bloomr, but keeps their storage and types, so their data
// is still read, tidied and backed up, and comes back with the full script.
// The rest of the script still names a few of their screens and helpers; these
// stand in for them. The places that would open them are hidden in Lite
// (search for NAIPHONE_LITE), so these are a fallback, not something players
// should normally reach.

async function liteAppNotIncluded(appName: string): Promise<void> {
    api.v1.ui.toast(`${appName} isn't in NAIPhone Lite. Use the full NAIPhone script for it.`, { type: "info" });
    await renderPhoneHome();
}

// Screens.
async function renderScrollrWindow(): Promise<void> { await liteAppNotIncluded("Scrollr"); }
async function renderPhoneClickr(): Promise<void> { await liteAppNotIncluded("Clickr"); }
async function renderPhoneBloomr(): Promise<void> { await liteAppNotIncluded("Bloomr"); }
async function renderLustronWindow(): Promise<void> { await liteAppNotIncluded("Lustron"); }
let _bloomrActiveBrowseId: string | null = null;
async function renderBloomrProfileView(_lorebookId: string, _countView: boolean = true): Promise<void> { await liteAppNotIncluded("Bloomr"); }
async function openBloomrMyProfileModal(): Promise<void> { await liteAppNotIncluded("Bloomr"); }
async function openBloomrEditProfileModal(_lorebookId: string): Promise<void> { await liteAppNotIncluded("Bloomr"); }
async function openScrollrCreatePostModal(_text: string = "", _prompt: string = "", _image: ScrollrSharedGalleryImage | null = null): Promise<void> { /* renderScrollrWindow already said why */ }

// Add-on requests (rpc-requests.ts) that reach into Bloomr. A contact the
// phone already has is still found; nothing new comes from Bloomr.
async function ensureContactFromBloomr(state: ChatStorage, contactId: string): Promise<ChatContact | null> {
    return state.contacts.find(c => c.lorebookId === contactId) || null;
}
async function handleBloomrHeartAdoration(_contactId: string): Promise<void> {}
async function generateScrollrDatePostFromBloomrMatch(_lorebookId: string, _match: [string, number | null, number], _partnerLorebookId?: string): Promise<boolean> { return false; }

// Background activity: Lite turns Scrollr and Lustron activity off, so these never run.
async function triggerBackgroundLustronActivity(_probabilityFactor: number): Promise<boolean> { return false; }
function formatBloomrMyProfile(_personaName: string, _p: BloomrMyProfile, _age: number | null): string { return ""; }
async function scrollrTopicForAuthor(_prefs: any, _authorId: string): Promise<string> { return ""; }
function scrollrTopicNeedsAdults(_topic: string): boolean { return false; }
function getRandomHeadEmoji(_usersInternational: boolean, _adultsOnly: boolean = false): string { return "🙂"; }
function extractRandomFanNicknameAndBody(raw: string, fallbackNickname: string = "", known: string[] = []): { nickname: string; body: string } { return { nickname: fallbackNickname, body: String(raw || "").trim() }; }
function normalizeScrollrCommentBody(text: string): string { return String(text || "").trim(); }
