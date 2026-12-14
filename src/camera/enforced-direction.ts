// ── Camera: enforced direction ──────────────────────────────────────────────
//
// Angle, shot, mood and expression used to be paragraphs of instruction that
// the model was free to ignore, and that grew the prompt until GLM ran out of
// budget. Now they are ONE short direction list in the instruction, and the
// tags themselves are written into the prompt afterwards: at the front of the
// scene block, with any contradicting framing tags taken out.
const CAMERA_PROMPT_MAX_TOKENS = 900;

const CAMERA_ANGLE_TAGS: Record<CameraAngle, string> = {
    auto: "", pov: "pov", over_shoulder: "over the shoulder", behind: "from behind",
    above: "from above", below: "from below", side: "from side, profile"
};

const CAMERA_SHOT_TAGS: Record<CameraShot, string> = {
    auto: "", establishing: "scenery, wide shot", wide: "wide shot", full: "full body",
    cowboy: "cowboy shot", upper: "upper body", close: "close-up, portrait",
    face: "portrait, close-up, face focus", eyes: "eye focus, close-up", hands: "hand focus, close-up",
    overshoulder: "over the shoulder, depth of field", detail: "close-up, still life"
};

// What one setting removes when it is enforced.
const CAMERA_ANGLE_CONFLICTS = ["from above", "from below", "from side", "from behind", "high angle", "low angle", "profile", "pov", "over the shoulder"];
const CAMERA_SHOT_CONFLICTS = ["wide shot", "very wide shot", "full body", "cowboy shot", "upper body", "lower body", "close-up", "portrait", "face focus", "eye focus", "hand focus", "scenery", "extreme close-up", "medium shot", "still life"];

// Short notes for the shot sizes that change WHAT the subject is, which no tag
// can fix after the fact.
const CAMERA_SHOT_NOTE: Partial<Record<CameraShot, string>> = {
    establishing: "the place is the subject; people are small or absent",
    hands: "the hands are the subject; the face is out of frame",
    detail: "one object is the subject, not a person",
    overshoulder: "past one person's shoulder onto the other",
    eyes: "only the eyes fill the frame"
};

function insertCameraSceneTagsFront(prompt: string, tags: string, remove: string[] = []): string {
    if (!prompt) return prompt;
    const want = (tags || "").split(",").map(t => t.trim()).filter(Boolean);
    const rm = new Set(remove.map(x => x.toLowerCase()).filter(x => want.map(w => w.toLowerCase()).indexOf(x) === -1));
    const clean = (inner: string) => inner.split(",").map(t => t.trim())
        .filter(t => t && !rm.has(t.toLowerCase()) && want.map(w => w.toLowerCase()).indexOf(t.toLowerCase()) === -1);
    // Character blocks lose contradicting framing too, but get nothing added.
    let out = rm.size ? prompt.replace(/\u27ec([\s\S]*?)\u27ed/g, (_m, inner) => {
        const parts = String(inner).split(/,(?![^\u2987]*\u2988)/).filter(t => !rm.has(t.trim().toLowerCase()));
        return "\u27ec" + parts.join(",") + "\u27ed";
    }) : prompt;
    if (!want.length && !rm.size) return out;
    if (!out.includes("\u2997")) return want.length ? "\u2997" + want.join(", ") + "\u2998\n" + out : out;
    return out.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) => {
        const rest = clean(String(inner));
        // Keep a leading rating tag first; everything we add goes right after it.
        // Rating and headcount tags lead; everything we add goes right after them.
        const lead: string[] = [];
        while (rest.length && /^(?:rating\s*:.*|\d+\+?\s*(?:girls?|boys?|others?)|solo|no humans|multiple (?:girls|boys))$/i.test(rest[0])) lead.push(rest.shift() as string);
        return "\u2997" + lead.concat(want, rest).join(", ") + "\u2998";
    });
}

function applyCameraFraming(prompt: string, angle: CameraAngle, shot: CameraShot): string {
    let out = prompt;
    // POV is still left to the instruction: forcing "pov" onto a prompt written
    // as two people facing each other produces nonsense.
    if (angle !== "auto" && angle !== "pov") out = insertCameraSceneTagsFront(out, CAMERA_ANGLE_TAGS[angle], CAMERA_ANGLE_CONFLICTS);
    if (shot !== "auto") out = insertCameraSceneTagsFront(out, CAMERA_SHOT_TAGS[shot], CAMERA_SHOT_CONFLICTS);
    return out;
}

