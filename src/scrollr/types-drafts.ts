// ============================================================================
// Scrollr: types & drafts
// ============================================================================
//
// Scrollr is a social-media feed simulator (Twitter / Instagram analogue)
// accessible from the Home screen as a second app alongside Messenger.
//
// Architecture overview:
//   Storage  — separate historyStorage key "chat_sim_scrollr_data_v1" so
//               Scrollr data is fully isolated from the chat state.
//   State    — ScrollrStorage { posts: ScrollrPost[] }.
//               Posts hold: author, text, timestamp, comments, visibility,
//               imageData (user-uploaded thumbnail), promptHidden flag,
//               isArchived flag.
//   Comments — ScrollrComment; random-fan comments carry authorName for
//               display since their IDs are ephemeral ("public_user_<uuid>").
//   Rendering — renderScrollrWindow() opens the main phone window with a
//               feed + write-post footer + pagination controls.
//   Generation — generateScrollrPost() and generateScrollrComment() reuse
//               the same context/lorebook pipeline as Messenger, but write
//               to ScrollrStorage instead of ChatStorage.
//   Image gen — posts inherit the v5 ⦗⦘ / ⟬⟭ image-prompt format; the
//               same TM Bridge that injects images in Messenger bubbles also
//               injects them into Scrollr post cards because post IDs are
//               stored in the same STORAGE_KEY_IMAGE key.
//   Isolation — no Scrollr symbol is imported by Messenger code; the only
//               coupling point is renderScrollrWindow() called from renderPhoneHome().

// ── Types ─────────────────────────────────────────────────────────────────────

type ScrollrComment = {
    id:          string;
    authorId:    string;
    authorName?: string;   // set for random fans ("public_user_*") whose IDs are ephemeral
    userImage?:  string;   // emoji head for random fans
    text:        string;
    timestamp:   number;
    displayTime?: string;
};

type ScrollrPost = {
    id:           string;
    authorId:     string;
    text:         string;
    timestamp:    number;
    displayTime?: string;
    comments:     ScrollrComment[];
    visibility?:  'public' | 'private';  // undefined → treated as 'public' (legacy compat)
    isArchived?:  boolean;
    imageData?:   string;                // user-uploaded preview (data-URL, ≤500 KB)
    generatedImagePrompt?: string;       // prompt used to generate AI image
    promptHidden?: boolean;              // collapse the SD prompt block in the UI
};

type ScrollrStorage = {
    posts: ScrollrPost[];
};

type ScrollrGalleryItem = {
    threadId?: string;   // 8.71.0: so Go to message can page to it
    msgId: string;
    contactId: string;
    timestamp: number;
    seed: string;
    prompt: string;
    negative: string;
    width: number;
    height: number;
    charCaptions: { charPrompt: string; charNegative: string }[];
};

type ScrollrSharedGalleryImage = {
    sourceId: string;
    contactId: string;
    prompt: string;
    flexyPrompt?: string;
    negative: string;
    flexyQuality?: string;
    flexyStyle?: string;
    flexyNegative?: string;
    charCaptions: { charPrompt: string; charNegative: string }[];
    seed: string;
    width: number;
    height: number;
    aspect: 'V'|'S'|'H';
};

type ScrollrComposerDraft = {
    messageText: string;
    imagePrompt: string;
    sharedImage: ScrollrSharedGalleryImage | null;
    visibility?: 'public' | 'private';
};

const SCROLLR_KAOMOJIS = [
    "o(≧∀≦)o",
    "(*/ω＼*)",
    "(¬_¬)",
    "(；￣Д￣)",
    "(╬ Ò﹏Ó)",
    "(￣ω￣)",
    "(-_-)zzz",
    "(づ￣ ³￣)づ",
    "(〜￣△￣)〜",
    "ヽ(°〇°)ﾉ",
    "(ﾉ◕ヮ◕)ﾉ",
    "¯\\_(ツ)_/¯",
    "( •̀ᴗ•́ )و",
    "(ʘ‿ʘ)",
    "♡(◡‿◡✿)",
    "(╥_╥)",
];

let _scrollrComposerDraft: ScrollrComposerDraft | null = null;
let _commentDraftMap: Record<string, string> = {};

function inferAspectFromDimensions(width: number, height: number): 'V'|'S'|'H' {
    return dimensionsToAspect(width, height);
}

function stripScrollrMentionPrefix(text: string): string {
    // 9.1.11: only "@name:" at the start. Before, it took all text up to the last colon.
    return text.replace(/^@[^\s:]{1,40}:\s*/, '').trimStart();
}

async function formatScrollrPostForContext(post: ScrollrPost, authorName: string): Promise<string> {
    const reqs = await getImageRequests() as Record<string, any> || {};
    const inlinePromptMatch = (post.text || "").match(/\u2997[\s\S]*?\u2998(?:\s*\u27ec[\s\S]*?\u27ed)*/);
    const req = reqs[post.id] || {};
    const reqPrompt = (typeof req.flexyPrompt === "string" && req.flexyPrompt.trim())
        ? req.flexyPrompt.trim()
        : (typeof req.prompt === "string" && req.prompt.trim() ? `\u2997${req.prompt.trim()}\u2998` : "");
    const promptBlock = inlinePromptMatch ? inlinePromptMatch[0].trim() : reqPrompt;

    const visibleText = (post.text || "")
        .replace(/\u2997[\s\S]*?\u2998/g, "")
        .replace(/\u27ec[\s\S]*?\u27ed/g, "")
        .trim();

    const parts = [`"${visibleText || "(image post)"}"`];
    if (promptBlock) {
        parts.push(annotateImagePromptsAsAttachment(promptBlock, authorName));
    }
    return parts.join("\n");
}

async function buildScrollrSharedGalleryImage(item: ScrollrGalleryItem): Promise<ScrollrSharedGalleryImage | null> {
    const reqs = await getImageRequests() as Record<string, any> || {};
    const req = reqs[item.msgId] || {};
    const dims = getImageRequestDimensions(req, inferAspectFromDimensions(item.width || 768, item.height || 1024));
    const width = dims.width || item.width || 768;
    const height = dims.height || item.height || 1024;
    const prompt = (req.prompt || item.prompt || "").trim();
    const seed = String(req.seed || item.seed || "");
    if (!prompt || !seed) return null;
    return {
        sourceId: item.msgId,
        contactId: item.contactId || "",
        prompt,
        flexyPrompt: typeof req.flexyPrompt === "string" ? req.flexyPrompt : undefined,
        negative: req.negative || item.negative || "",
        flexyQuality: typeof req.flexyQuality === "string" ? req.flexyQuality : undefined,
        flexyStyle: typeof req.flexyStyle === "string" ? req.flexyStyle : undefined,
        flexyNegative: typeof req.flexyNegative === "string" ? req.flexyNegative : undefined,
        charCaptions: req.charCaptions || item.charCaptions || [],
        seed,
        width,
        height,
        aspect: dims.aspect
    };
}

