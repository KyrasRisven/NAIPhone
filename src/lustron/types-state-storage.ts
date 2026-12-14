// ============================================================================
// Lustron: types, state & storage
// ============================================================================

const STORAGE_KEY_LUSTRON = "lustron_data";

type LustronPostType = "image" | "story" | "poll";
type LustronPollKind = "collab" | "fetish" | "trivia";

type LustronPost = {
    id: string;
    type: LustronPostType;
    text: string;
    content: any;
    aspect?: "v" | "h" | "s";
    spiciness: number;
    views: number;
    viewed?: boolean;
    price: number;
    unlocked: boolean;
    timestamp: string;
    comments?: LustronComment[];
};


type LustronComment = {
    id: string;
    authorId: string;       // lorebookId, persona id, or "public_user_<uuid>" for anonymous subscribers
    authorName?: string;    // nickname of an anonymous subscriber
    userImage?: string;     // emoji avatar of an anonymous subscriber
    text: string;
    timestamp: number;
    displayTime?: string;
    liked?: boolean;
};

type LustronCreator = {
    name: string;
    description: string;
    fetishes: string[];
    peers: string[];
    tiers: string[];
    spiciness: number;
    fetish: string[];
    collab: string[];
    trivia: string[];
    income: number;
    posts: LustronPost[];
    active?: boolean;
    lastUpdated?: number;
    // What this account posts about (8.39.0). 8.51.0: actually kept: the loader
    // used to drop it, so the per-account box never saved.
    direction?: string;
    // 8.56.0: you see this account's posts without paying (you manage them).
    freeAccess?: boolean;
};

type LustronData = {
    creators: Record<string, LustronCreator>;
};

const LUSTRON_COMMENT_STORE_CAP = 60;          // comments kept per post
const LUSTRON_COMMENT_COLLAPSED_COUNT = 3;     // comments shown before "View all"
// Defaults for Lustron Preferences (same filter scale as Scrollr: Low=10, Medium=5, Strong=2, MAX=0 of 50 slots)
type LustronFanFilters = { ads: number; explicit: number; toxic: number; hateful: number; creepy: number };
const LUSTRON_COMMENT_PREF_DEFAULTS = { usersActivity: 70, ads: 2, explicit: 5, toxic: 2, hateful: 0, creepy: 2 };
const LUSTRON_BG_COMMENT_MAX = 4;              // background activity only comments on posts with fewer comments
const LUSTRON_BG_COMMENT_CHANCE = 40;          // % of background Lustron activity spent on a comment instead of a post
let _lustronCommentDraftMap: Record<string, string> = {};
let _lustronExpandedCommentPosts = new Set<string>();
let _lustronCommentGenPostId: string | null = null;
let _lustronSuppressViewBump = false;

let _lustronActiveCreatorId: string | null = null;
let _lustronLastVisitedCreatorId: string | null = null;
// 8.90.0: the account's own tier names on locked posts ("Tier 2" when it has none).
let _lustronTierNames: string[] = [];
function lustronTierLabel(tier: number): string {
    const n = String(_lustronTierNames[tier - 1] || "").trim();
    return n ? (n.length > 18 ? n.slice(0, 17) + "\u2026" : n) : `Tier ${tier}`;
}
let _lustronFeedCycleIdx = -1;
let _isLustronBusy = false; // lustron profile/post generation; included in anyGenerationInProgress()
let _lustronPendingCreatorId: string | null = null;
let _lustronOpenCreatorId: string | null = null;   // 8.70.0: open Lustron on this creator once
let _lustronDeleteConfirmPostId: string | null = null;
let _lustronLastDebugContext = "";

function lustronNowTimestamp(): string {
    const d = new Date();
    const p = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function lustronNewPostId(): string {
    return `lustron-post-${Date.now()}-${api.v1.random.int(1000, 9999)}`;
}

function lustronClampSpiciness(v: number): number {
    return Math.max(1, Math.min(10, Math.round(Number(v) || 0)));
}

function lustronSpicinessFromStoredPrice(type: LustronPostType, price: number): number {
    if (type === "poll") return 3;
    const p = Math.max(0, Math.trunc(Number(price) || 0));
    if (type === "image") {
        if (p >= 1000) return 10;
        if (p >= 700) return 9;
        if (p >= 500) return 7;
        if (p >= 200) return 5;
        return 3;
    }
    if (p >= 500) return 10;
    if (p >= 400) return 9;
    if (p >= 300) return 7;
    if (p >= 200) return 5;
    return 3;
}

function lustronReadStoredSpiciness(raw: any, type: LustronPostType, price: number): number {
    const n = Number(raw?.spiciness);
    if (raw?.spiciness != null && raw?.spiciness !== "" && Number.isFinite(n)) {
        return lustronClampSpiciness(n);
    }
    return lustronClampSpiciness(lustronSpicinessFromStoredPrice(type, price));
}

function lustronEffectivePostSpiciness(post: LustronPost): number {
    return lustronReadStoredSpiciness(post, post.type, post.price);
}

function lustronNormalizeComment(raw: any): LustronComment | null {
    const text = String(raw?.text ?? "").trim();
    const authorId = String(raw?.authorId ?? "").trim();
    if (!text || !authorId) return null;
    const ts = Number(raw?.timestamp);
    return {
        id: String(raw?.id || api.v1.uuid()),
        authorId,
        authorName: typeof raw?.authorName === "string" && raw.authorName ? raw.authorName : undefined,
        userImage: typeof raw?.userImage === "string" && raw.userImage ? raw.userImage : undefined,
        text,
        timestamp: Number.isFinite(ts) ? ts : Date.now(),
        displayTime: typeof raw?.displayTime === "string" && raw.displayTime ? raw.displayTime : undefined,
        liked: raw?.liked === true ? true : undefined
    };
}

function lustronNormalizePost(raw: any): LustronPost {
    const type: LustronPostType = raw?.type === "story" || raw?.type === "poll" ? raw.type : "image";
    const priceRaw = type === "poll" ? 0 : Math.max(0, Math.trunc(Number(raw?.price) || 0));
    const spiciness = lustronReadStoredSpiciness(raw, type, priceRaw);
    const price = type === "poll" ? 0 : lustronPostPrice(type, spiciness);
    return {
        id: String(raw?.id || lustronNewPostId()),
        type,
        text: String(raw?.text || ""),
        content: raw?.content ?? "",
        aspect: raw?.aspect === "h" || raw?.aspect === "s" ? raw.aspect : (raw?.aspect === "v" ? "v" : undefined),
        spiciness,
        views: Math.max(0, Math.trunc(Number(raw?.views) || 0)),
        viewed: raw?.viewed === true,
        price,
        unlocked: raw?.unlocked === true || type === "poll",
        timestamp: String(raw?.timestamp || ""),
        comments: Array.isArray(raw?.comments)
            ? raw.comments.map(lustronNormalizeComment).filter((c: LustronComment | null): c is LustronComment => !!c).slice(-LUSTRON_COMMENT_STORE_CAP)
            : []
    };
}


function lustronCreatorIsActive(creator: LustronCreator | undefined): boolean {
    return creator?.active !== false;
}

// 9.1.4: keeps the profile fields the editor writes (bio, tiers, tags, collab, direction) instead of dropping unknown ones.
function lustronNormalizeCreator(raw: any): LustronCreator {
    const posts = Array.isArray(raw?.posts) ? raw.posts.map(lustronNormalizePost) : [];
    return {
        name: String(raw?.name || ""),
        description: String(raw?.description || ""),
        fetishes: Array.isArray(raw?.fetishes) ? raw.fetishes.map(String) : [],
        peers: Array.isArray(raw?.peers) ? raw.peers.map(String) : [],
        tiers: Array.isArray(raw?.tiers) ? raw.tiers.map(String) : [],
        spiciness: lustronClampSpiciness(raw?.spiciness ?? 3),
        fetish: Array.isArray(raw?.fetish) ? raw.fetish.map(String) : [],
        collab: Array.isArray(raw?.collab) ? raw.collab.map(String) : [],
        trivia: Array.isArray(raw?.trivia) ? raw.trivia.map(String) : [],
        income: Math.max(0, Math.trunc(Number(raw?.income) || 0)),
        posts,
        active: raw?.active === false ? false : true,
        lastUpdated: typeof raw?.lastUpdated === "number" ? raw.lastUpdated : undefined,
        direction: typeof raw?.direction === "string" ? raw.direction : "",
        freeAccess: raw?.freeAccess === true
    };
}

function lustronCapitalizeFirst(s: string): string {
    const t = (s || "").trim();
    if (!t) return "";
    return t.charAt(0).toUpperCase() + t.slice(1);
}

function lustronHandleFromName(name: string): string {
    return (name || "").trim().replace(/\s+/g, "").toLowerCase();
}

type LustronAspect = "v" | "h" | "s";

function lustronNormalizeAspect(raw: unknown): LustronAspect {
    const a = String(raw || "v").trim().toLowerCase();
    if (a === "h") return "h";
    if (a === "s") return "s";
    return "v";
}

function lustronPickAspect(): LustronAspect {
    const roll = api.v1.random.int(1, 100);
    if (roll <= 45) return "v";
    if (roll <= 75) return "h";
    return "s";
}

function lustronAspectToGen(aspect: LustronAspect | string | undefined): "V" | "S" | "H" {
    const a = lustronNormalizeAspect(aspect);
    if (a === "h") return "H";
    if (a === "s") return "S";
    return "V";
}

function lustronGenToAspect(gen: "V" | "S" | "H"): LustronAspect {
    if (gen === "H") return "h";
    if (gen === "S") return "s";
    return "v";
}

function lustronImagePlaceholderGradient(seedKey: string): string {
    const hue = ((seedKey.charCodeAt(0) * 37 + (seedKey.charCodeAt(1) || 0) * 19) % 360);
    const col1 = `hsl(${hue},28%,88%)`;
    const col2 = `hsl(${(hue + 80) % 360},22%,92%)`;
    const col3 = `hsl(${(hue + 160) % 360},18%,86%)`;
    return `radial-gradient(ellipse at 15% 15%, ${col2} 0%, transparent 60%), radial-gradient(ellipse at 85% 85%, ${col1} 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, ${col3} 0%, ${col3} 100%)`;
}

function lustronPlaceholderBoxStyle(aspect: LustronAspect | string | undefined): Record<string, string> {
    const a = lustronNormalizeAspect(aspect);
    let ar = "832 / 1216";
    if (a === "h") ar = "1216 / 832";
    if (a === "s") ar = "1 / 1";
    return lustronDimsBoxStyleFromRatio(ar);
}

function lustronDimsBoxStyle(width: number, height: number): Record<string, string> {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    if (w > 0 && h > 0) return lustronDimsBoxStyleFromRatio(`${w} / ${h}`);
    return lustronDimsBoxStyleFromRatio("832 / 1216");
}

function lustronDimsBoxStyleFromRatio(ar: string): Record<string, string> {
    return {
        position: "relative",
        width: "100%",
        margin: "0",
        padding: "0",
        border: "none",
        borderRadius: "0",
        overflow: "hidden",
        flexShrink: "0",
        boxSizing: "border-box",
        aspectRatio: ar,
        display: "block"
    };
}

function lustronImageCardBoxStyle(genAspect: "V" | "S" | "H", withGradient: boolean, postId: string, dims?: { width: number; height: number }): Record<string, string> {
    const style = dims && dims.width > 0 && dims.height > 0
        ? lustronDimsBoxStyle(dims.width, dims.height)
        : lustronPlaceholderBoxStyle(lustronGenToAspect(genAspect));
    if (withGradient) style.background = lustronImagePlaceholderGradient(postId);
    return style;
}


function lustronAvatarSpinnerSvg(): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><style>.ndot{animation:nblink 1.2s infinite both;fill:rgba(220,80,100,0.88);}.ndot:nth-child(2){animation-delay:.15s}.ndot:nth-child(3){animation-delay:.30s}.ndot:nth-child(4){animation-delay:.45s}.ndot:nth-child(5){animation-delay:.60s}.ndot:nth-child(6){animation-delay:.75s}.ndot:nth-child(7){animation-delay:.90s}.ndot:nth-child(8){animation-delay:1.05s}@keyframes nblink{0%,80%,100%{opacity:.15}40%{opacity:1}}</style><circle class="ndot" cx="24" cy="6" r="3.5"/><circle class="ndot" cx="36.97" cy="11.03" r="3.5"/><circle class="ndot" cx="42" cy="24" r="3.5"/><circle class="ndot" cx="36.97" cy="36.97" r="3.5"/><circle class="ndot" cx="24" cy="42" r="3.5"/><circle class="ndot" cx="11.03" cy="36.97" r="3.5"/><circle class="ndot" cx="6" cy="24" r="3.5"/><circle class="ndot" cx="11.03" cy="11.03" r="3.5"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildLustronAvatarPendingSlot(pendingId: string): UIPart {
    return api.v1.ui.part.box({
        id: `lustron-avatar-pending-${pendingId}`,
        style: {
            width: "48px", minWidth: "48px", maxWidth: "48px", height: "48px",
            flexShrink: "0", margin: "0", padding: "0", border: "none", background: "transparent",
            display: "flex", alignItems: "center", justifyContent: "center"
        },
        content: [
            api.v1.ui.part.image({
                id: `lustron-avatar-pending-img-${pendingId}`,
                src: lustronAvatarSpinnerSvg(),
                style: {
                    width: "48px", height: "48px", borderRadius: "24px",
                    pointerEvents: "none", display: "block"
                }
            })
        ]
    });
}

function buildLustronAvatarButton(id: string, avatarSrc: string, border: string, onClick: () => void | Promise<void>, subdued = false): UIPart {
    const imgStyle: Record<string, string> = {
        width: "48px", height: "48px", borderRadius: "24px", objectFit: "cover",
        border, boxSizing: "border-box", pointerEvents: "none", display: "block"
    };
    if (subdued) {
        imgStyle.filter = "grayscale(1)";
        imgStyle.opacity = "0.45";
    }
    return api.v1.ui.part.box({
        id: `lustron-avatar-wrap-${id}`,
        style: {
            position: "relative", width: "48px", minWidth: "48px", maxWidth: "48px", height: "48px",
            flexShrink: "0", margin: "0", padding: "0", border: "none", background: "transparent"
        },
        content: [
            api.v1.ui.part.image({
                id: `lustron-avatar-img-${id}`,
                src: avatarSrc,
                style: imgStyle
            }),
            api.v1.ui.part.button({
                id,
                text: "",
                style: {
                    position: "absolute", top: "0", left: "0", width: "48px", height: "48px",
                    borderRadius: "24px", padding: "0", margin: "0", border: "none", background: "transparent", zIndex: "2"
                },
                callback: async () => { await onClick(); }
            })
        ]
    });
}

async function getLustronData(): Promise<LustronData> {
    const raw = _tryParseObjectLikeStorageValue(await guardedStoryStorageGet(STORAGE_KEY_LUSTRON));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { creators: {} };
    const creators = (raw as any).creators;
    if (!creators || typeof creators !== "object" || Array.isArray(creators)) return { creators: {} };
    const normalized: Record<string, LustronCreator> = {};
    for (const [id, creator] of Object.entries(creators)) {
        normalized[id] = lustronNormalizeCreator(creator);
    }
    return { creators: normalized };
}

async function saveLustronData(data: LustronData): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_LUSTRON, { creators: data.creators || {} });
}

