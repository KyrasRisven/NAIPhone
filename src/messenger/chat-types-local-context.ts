// ── Messenger: chat types & local context ───────────────────────────────────
type ChatMessageAttempt = { id: string; text: string; };
type CallEndReason =
    | "hangup" | "declined" | "no_answer" | "cancelled" | "missed"   // a person did it
    | "together" | "skip" | "time" | "persona" | "scene_end";        // the phone did it
type CallLine = {
    id: string;                 // the call
    phase: "start" | "end";
    by: "you" | "them";         // start: who called. end: who ended it
    answered?: boolean;         // start line of an incoming call: the player answered
    reason?: CallEndReason;     // end line only
    seconds?: number;           // end line of an answered call only: the length
};
type ChatMessage = {
    id: string;
    senderId: string;
    senderNameFallback?: string;
    text: string;
    timestamp: number;
    displayTime?: string;
    attempts?: ChatMessageAttempt[]; // alternative generations
    current?: number;               // 0=original, N=attempts[N-1]
    // 8.56.0: a narration blurb (system message shown as a grey card).
    // source labels it: "Narration", "Skip ahead", or a character's name.
    blurb?: { source?: string; hex?: boolean };   // 9.0.1: hex = a hex someone cast (pink)
    // 9.1.11: narration that came with a reply: the id of that reply's message, and
    // who wrote it. A reply that is only narration has its own id here. Redo uses it.
    replyId?: string;
    replyBy?: string;
    // 9.1.7: a line that a stream app mirrored into the Location Chat (see stream-bus). It never goes back
    // to the app, and a stream rewind removes it by beatId.
    syncMeta?: { origin: string; streamId: number; beatId: string };
    // 9.1.12: a summary made from the oldest messages. The next one starts after the last of these.
    sumMark?: boolean;
    // 9.1.12: voice calls (messenger/calls.ts). callId = this message was spoken, and the call it
    // belongs to. call = a system line that starts or ends a call.
    callId?: string;
    call?: CallLine;
};

type ChatContact = {
    lorebookId: string;
    displayName: string;
    charId?: string;       // cleanNameForContext(displayName), cached to avoid per-render calls
    fullName?: string;
    avatarPrompt?: string;
    avatar?: string;
    avatarColor?: string;  // hex color derived from lorebook for placeholder bg
    isGroup?: boolean;
    memberIds?: string[];
    groupMemberOfflineStates?: Record<string, boolean>; // group-only per-member local offline states
    contextVisible?: boolean;
    contactVisible?: boolean;  // default undefined = visible; false = hidden from contacts list
    scrollrActivity?: boolean; // default undefined/true = eligible for background Scrollr posts/comments
    lustronActivity?: boolean; // default undefined/true = eligible for background Lustron posts
    messengerInboxActivity?: boolean; // default undefined/true = eligible for background messenger inbox
    // 9.1.11: how often background activity picks this contact for a message, in percent of
    // the others (ACTIVITY_RATE_STEPS). Missing = 100. Set on the character sheet.
    messengerInboxRate?: number;
    emojiType?: 'eastern' | 'unicode' | 'western' | 'simple' | null;
    emojiFrequency?: number; // -1..3, -1 = Auto
    appendLoreTraits?: boolean; // default true
    isOffline?: boolean; // true = offline (red border, no auto-reply after user message)
    replyVerbosity?: number; // word limit: 4 | 8 | 16 | 24 | 32 (undefined = no limit)
    localContext?: string; // per-chat circumstances block (Context Menu); legacy: persistentContext
    strengthenLocalContext?: boolean; // when true, localContext goes to end of history logs; legacy: strengthenPersistentContext
    replyLanguage?: string;    // preferred language/dialect for this contact's replies
    lorebookAwareness?: string[]; // extra lorebook IDs explicitly exposed to this contact
    chatsAwareness?: string[]; // messenger thread IDs (group lorebookId or DM sorted pair key) exposed in context
    overridePreferableLanguage?: boolean; // group only: use chat language for all members; legacy: disableMembersSettings
    groupMultiReply?: boolean; // group & location chat: allow 1-3 members to reply in the same turn (unset = inherit global default)
    allowRoleplay?: boolean; // unset = on while a location app runs (9.1.6), else off. Read it with roleplayOn().
    enableVoice?: boolean;   // default false — if true, renders char messages as voice bubbles
    ttsVoice?: string;       // 9.1.8 (Cable): "" = phone default, "@novelai" = NovelAI voice, or a language code
    ttsRate?: number;        // 9.1.8 (Cable): this character's voice speed; empty = phone default
    ttsPitch?: number;       // 9.1.8 (Cable): this character's voice pitch; empty = phone default
    inContacts?: boolean;   // false = hidden from contact list (deleted personal chat), lorebook data preserved
    avatarDecryption?: string; // description of protagonist's profile picture
    imageNegativeTags?: string;
    textingStyle?: number;   // 0-4; -1 or absent = use the app-wide default
    textRules?: TextRules;   // 8.53.0: hard texting rules, enforced after generation
    soloPhotos?: boolean;    // 8.54.0: photos they send show only them (no one to blend with)
    narrateActions?: boolean; // 8.56.0: in-person actions come out as narration blurbs
    // Supersedes the global Style Prompt for this contact's images. V5 weights
    // artist styles differently from 4.5, so a style that reads correctly on one
    // character can be far too strong or weak on another — this is the per-
    // contact adjustment that makes a single global style workable.
    styleOverride?: string; // per-contact negative prompt for image generation
    banWords?: string; // comma-separated words forbidden in character replies
    banTags?: string;  // comma-separated image tags to strip from generated prompt
    forceTags?: string; // comma-separated image tags to append to generated prompt
    forceImage?: boolean; // per-chat "require image in reply"; reset to false on script load
    /** "male" | "female" | omitted/empty = undefined */
    gender?: "male" | "female" | "";
};

function getContactLocalContext(contact: ChatContact): string {
    const raw = contact as ChatContact & { persistentContext?: string };
    return String(contact.localContext ?? raw.persistentContext ?? "").trim();
}

function getContactStrengthenLocalContext(contact: ChatContact): boolean {
    const raw = contact as ChatContact & { strengthenPersistentContext?: boolean };
    return contact.strengthenLocalContext === true || raw.strengthenPersistentContext === true;
}

function getContactOverridePreferableLanguage(contact: ChatContact): boolean {
    const raw = contact as ChatContact & { disableMembersSettings?: boolean };
    return contact.overridePreferableLanguage === true || raw.disableMembersSettings === true;
}

function isGroupMultiReplyEnabled(contact: ChatContact | undefined, prefs?: { groupMultiReply?: boolean } | null): boolean {
    if (!contact || !contact.isGroup || isEavesdropThread(contact)) return false;
    if (typeof contact.groupMultiReply === "boolean") return contact.groupMultiReply;
    return prefs?.groupMultiReply === true;
}

function formatLocalContextBlock(text: string): string {
    const t = (text || "").trim();
    return t ? `[ ${t} ]` : "";
}

function estimateContextTokenCount(text: string): number {
    if (!text || !text.trim()) return 0;
    return Math.max(1, Math.round(text.length / 3.5));
}

const CHAT_REPLY_BASE_MAX_TOKENS = 200;

function roundUpToNearest10(n: number): number {
    return Math.ceil(Math.max(0, n) / 10) * 10;
}

/** Extra max_tokens for CoT: ~5 chars/word → 1 token per 3 chars, round up to 10. */
function cotOutputTokenExtraFromThoughtWordLimit(thoughtWordLimit: number): number {
    const estimatedThoughtChars = Math.max(0, thoughtWordLimit) * 5;
    const rawTokens = Math.ceil(estimatedThoughtChars / 3);
    return roundUpToNearest10(rawTokens);
}

type ChatStorage = {
    contacts: ChatContact[];
    threads: Record<string, ChatMessage[]>;
    virtualClock: VirtualClock;
    currentPersonaId: string;
    // Per-thread THOUGHT storage; keyed by threadId so thoughts never leak between contacts
    threadThoughts?: Record<string, { thought: string; sender?: string; msgId?: string }>;
    threadRealism?: Record<string, ThreadRealismState>;
};

type ContactsStorage = {
    contacts: ChatContact[];
    virtualClock: VirtualClock;
    currentPersonaId: string;
    threadThoughts?: Record<string, { thought: string; sender?: string; msgId?: string }>;
};

type MessengerStorage = {
    threads: Record<string, ChatMessage[]>;
    threadRealism?: Record<string, ThreadRealismState>;
};

// Returns the first true letter (any script, incl. CJK/Cyrillic) from a display name.
// Pre-processes with cleanNameForContext to strip leading digits, emoji and symbols.
// Falls back to scanning the raw string if the cleaned result starts with a non-letter.
// Returns the active text for a message (respects attempts/current)
function getActiveMsgText(msg: ChatMessage): string {
    const cur = msg.current ?? 0;
    if (cur > 0 && msg.attempts && msg.attempts[cur - 1]) {
        return msg.attempts[cur - 1].text || "";
    }
    return msg.text;
}

