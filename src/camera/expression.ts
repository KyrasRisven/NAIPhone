// ── Camera: expression ──────────────────────────────────────────────────────
//
// Expression is instructed AND enforced. Instructed so the rest of the shot is
// composed to suit it — a scene written for "laughing" and then handed "crying"
// as a tag fights itself. Enforced because expression is exactly the kind of
// small detail a model drops when the prose implies something else.
//
// It lands at the END of the focal character's block, which is what keeps it
// outside ⦇…⦈ and therefore safe from reference priority.
type CameraExpression =
    "auto" | "neutral" | "smile" | "grin" | "smug" | "laugh" | "sad" | "cry" |
    "angry" | "scared" | "surprised" | "tired" | "flustered" | "bored" | "other";

const CAMERA_EXPRESSION_ORDER: CameraExpression[] = [
    "auto", "neutral", "smile", "grin", "smug", "laugh", "sad",
    "cry", "angry", "scared", "surprised", "tired", "flustered", "bored", "other"
];

const CAMERA_EXPRESSION_LABEL: Record<CameraExpression, string> = {
    auto: "Auto", neutral: "Neutral", smile: "Smiling", grin: "Grinning",
    smug: "Smug", laugh: "Laughing", sad: "Sad", cry: "Crying", angry: "Angry",
    scared: "Afraid", surprised: "Surprised", tired: "Exhausted",
    flustered: "Flustered", bored: "Bored", other: "Other\u2026"
};

// Danbooru tags, since those are what the image model was trained on.
const CAMERA_EXPRESSION_TAGS: Record<CameraExpression, string> = {
    auto: "", neutral: "expressionless", smile: "smile", grin: "grin",
    // "smug" is a strong, well-trained danbooru tag; the half-lidded eyes are
    // what separate it from a plain grin.
    smug: "smug, smirk, half-closed eyes",
    laugh: "laughing, open mouth", sad: "sad, frown", cry: "crying, tears",
    angry: "angry, furrowed brow", scared: "scared, wide-eyed",
    surprised: "surprised, open mouth", tired: "tired, half-closed eyes",
    flustered: "blush, embarrassed",
    bored: "bored, half-closed eyes",
    other: ""   // supplied by the user; see getCameraExpression
};

async function getCameraExpressionKey(): Promise<CameraExpression> {
    const v = (await getAppCache()).camera_expression;
    return CAMERA_EXPRESSION_ORDER.includes(v as CameraExpression) ? (v as CameraExpression) : "auto";
}

async function getCameraExpressionCustom(): Promise<string> {
    const v = (await getAppCache()).camera_expression_custom;
    return typeof v === "string" ? v.trim() : "";
}

async function persistCameraExpressionCustom(v: string): Promise<void> {
    const c = await getAppCache();
    c.camera_expression_custom = v;
    await saveAppCache(c);
}

async function getCameraExpression(): Promise<string> {
    const key = await getCameraExpressionKey();
    // The preset list is danbooru tags the image model knows. "Other" trades
    // that guarantee for reach — whatever is typed goes through as written.
    return key === "other" ? await getCameraExpressionCustom() : CAMERA_EXPRESSION_TAGS[key];
}


function applyCameraExpression(prompt: string, expr: string, focusName: string): string {
    if (!prompt || !expr) return prompt;
    const tags = expr.split(",").map(x => x.trim()).filter(Boolean);
    if (tags.length === 0) return prompt;

    // Focus sentinels ("__blend__", "__none__") are not names. Passing them
    // through matched no block, and the expression was silently dropped.
    const f = (focusName || "").trim();
    const want = (f === CAMERA_FOCUS_BLEND || f === CAMERA_FOCUS_NONE) ? "" : f.toLowerCase();
    const wantLc = tags.map(t => t.toLowerCase());
    // Every preset expression tag that is NOT the one asked for. A model that
    // wrote "smile" keeps fighting a requested "crying" unless "smile" goes.
    const conflicting = new Set<string>();
    for (const v of Object.values(CAMERA_EXPRESSION_TAGS)) {
        for (const t of String(v).split(",")) {
            const lc = t.trim().toLowerCase();
            if (lc && wantLc.indexOf(lc) === -1) conflicting.add(lc);
        }
    }
    const blocks = prompt.match(/\u27ec[\s\S]*?\u27ed/g) || [];
    if (blocks.length === 0) return prompt;
    let targetIdx = 0;
    if (want) {
        const hit = blocks.findIndex(b => {
            const nm = b.match(/\u27e8([^\u27e9]*)\u27e9/);
            return !!nm && nm[1].trim().toLowerCase() === want;
        });
        // A focus naming someone not in this shot falls back to the first block
        // rather than dropping the expression.
        if (hit !== -1) targetIdx = hit;
    }
    let idx = -1;
    // The scene block applies to everyone, so a contradicting expression there
    // goes too.
    const scened = prompt.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) =>
        "\u2997" + String(inner).split(",").filter(t => !conflicting.has(t.trim().toLowerCase())).join(",").replace(/^\s+/, "") + "\u2998");
    return scened.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, block) => {
        idx++;
        if (idx !== targetIdx) return whole;
        // Leave ⦇…⦈ alone; only tags outside it are expression candidates.
        const kept = String(block).split(/,(?![^\u2987]*\u2988)/)
            .filter(t => !conflicting.has(t.trim().toLowerCase()));
        const lower = kept.join(",").toLowerCase();
        const add = tags.filter(t => !lower.includes(t.toLowerCase()));
        return "\u27ec" + kept.join(",").replace(/[\s,]+$/, "") + (add.length ? ", " + add.join(", ") : "") + "\u27ed";
    });
}

