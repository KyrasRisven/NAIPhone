// ── Lustron: feed, prices & mix ─────────────────────────────────────────────
async function lustronPersistFeedVisit(creatorId: string): Promise<LustronData> {
    const fresh = await getLustronData();
    const creator = fresh.creators[creatorId];
    if (!creator) return fresh;
    lustronMarkCreatorPostsViewed(creator);
    lustronBumpViewsOnFeedVisit(creator);
    fresh.creators[creatorId] = creator;
    await saveLustronData(fresh);
    return fresh;
}

function lustronPostPrice(type: LustronPostType, spiciness: number): number {
    if (type === "poll") return 0;
    const s = lustronClampSpiciness(spiciness);
    if (type === "image") {
        if (s <= 3) return 100;
        if (s <= 5) return 200;
        if (s <= 7) return 500;
        if (s <= 9) return 700;
        return 1000;
    }
    if (s <= 3) return 100;
    if (s <= 5) return 200;
    if (s <= 7) return 300;
    if (s <= 9) return 400;
    return 500;
}

function lustronClickrPointsToDollarLabel(points: number): string {
    const v = Math.max(0, Math.trunc(Number(points) || 0)) / 100;
    return `$${v.toFixed(2)}`;
}

function lustronUnlockPriceLabel(points: number): string {
    const v = Math.max(0, Math.trunc(Number(points) || 0)) / 100;
    if (v === 0) return "View";   // 8.56.0: free access
    return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

function lustronSpicinessTier(spiciness: number): number {
    const s = lustronClampSpiciness(spiciness);
    if (s <= 3) return 1;
    if (s <= 5) return 2;
    if (s <= 7) return 3;
    if (s <= 9) return 4;
    return 5;
}

function lustronSpicinessLabel(kind: "image" | "story" | "fetish", spiciness: number): string {
    const s = lustronClampSpiciness(spiciness);
    if (kind === "fetish") {
        if (s <= 3) return "A fetish must be light yet sexual.";
        if (s <= 5) return "A fetish must be niche and sexual.";
        if (s <= 7) return "A fetish must be courageous and inappropriate.";
        if (s <= 9) return "A fetish must be borderline and audacious.";
        return "A fetish must be flagrant and extreme.";
    }
    if (kind === "story") {
        if (s <= 3) return "a slightly sexually suggestive and teasing story.";
        if (s <= 5) return "an erotic, sensual or daring story that might mention nudity or intimate details with mild influence of fetishes.";
        if (s <= 7) return "an undisguised sexual story with explicit language, inappropriate details, description of indecent acts or exploitation of fetishes.";
        if (s <= 9) return "a lewd story of explicit acts and events with unfiltered details, heavy sexual focus and borderline fetish exploitation.";
        return "a highly explicit story containing heavily inappropriate sexual content with extreme details and use of fetishes, obscene language and blatant descriptions.";
    }
    if (s <= 3) return "a slightly sexually suggestive and teasing image - e.g. lingerie, partial nudity, artistic nudity.";
    if (s <= 5) return "an erotic, sensual or daring image with partial or full nudity and mild influence of fetishes.";
    if (s <= 7) return "an undisguised sexual image with downright nudity, inappropriate poses, acts or exploitation of fetishes.";
    if (s <= 9) return "a lewd image with explicit content, heavy sexual focus and borderline fetish exploitation.";
    return "a highly explicit image containing heavily inappropriate sexual content with extreme imagery and use of fetishes.";
}

function lustronCountPostsSinceLastPoll(posts: LustronPost[]): number {
    let n = 0;
    for (let i = posts.length - 1; i >= 0; i--) {
        if (posts[i].type === "poll") break;
        n++;
    }
    return n;
}

// 8.39.0: which kinds of post Lustron accounts make, and what they post about.
type LustronMix = { image: boolean; story: boolean; poll: boolean };
async function getLustronMix(): Promise<LustronMix> {
    const m = (await getAppCache() as any).lustron_mix;
    const out: LustronMix = {
        image: !(m && m.image === false),
        story: !(m && m.story === false),
        poll: !(m && m.poll === false)
    };
    if (!out.image && !out.story && !out.poll) out.image = true;
    return out;
}
async function getLustronDirection(): Promise<string> {
    const d = (await getAppCache() as any).lustron_direction;
    return typeof d === "string" ? d.trim().slice(0, 600) : "";
}
function applyLustronMix(picked: LustronPostType, mix: LustronMix): LustronPostType {
    if (mix[picked]) return picked;
    const order: LustronPostType[] = picked === "poll" ? ["image", "story"] : picked === "story" ? ["image", "poll"] : ["story", "poll"];
    for (const t of order) if (mix[t]) return t;
    return "image";
}

function lustronRecalcViewsOnNewPost(creator: LustronCreator, newViews: number): void {
    for (const p of creator.posts) {
        const mult = api.v1.random.int(105, 112) / 100;
        p.views = Math.max(0, Math.round((p.views || 0) * mult));
    }
}

function lustronNormalizePostViewed(post: LustronPost): void {
    if (post.viewed !== true) post.viewed = false;
}

function lustronCountUnviewedPosts(creator: LustronCreator): number {
    return (creator.posts || []).filter(p => p.viewed !== true).length;
}

function lustronMarkCreatorPostsViewed(creator: LustronCreator): void {
    for (const p of creator.posts || []) {
        lustronNormalizePostViewed(p);
        p.viewed = true;
    }
}

function lustronBumpViewsOnFeedVisit(creator: LustronCreator): void {
    for (const p of creator.posts || []) {
        lustronNormalizePostViewed(p);
        p.views = (p.views || 0) + api.v1.random.int(5, 10);
    }
}

function lustronSortCreatorIds(data: LustronData): string[] {
    return Object.keys(data.creators || {}).sort((a, b) => {
        const ta = data.creators[a]?.lastUpdated || 0;
        const tb = data.creators[b]?.lastUpdated || 0;
        return tb - ta;
    });
}

