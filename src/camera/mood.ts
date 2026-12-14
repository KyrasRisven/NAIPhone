// ── Camera: mood ────────────────────────────────────────────────────────────
//
// Not lighting — the register of the photograph. Left alone, shots that should
// be plain or grim come back whimsical: staged composition, dramatic rim light,
// a serious moment framed like an album cover.
//
// Part of that is the quality tags on every image ("masterpiece, very
// aesthetic, best quality, detailed"), which pull hard toward the stylised. So
// a mood does not merely omit drama — it says so in the instruction AND pushes
// the opposite way in the negative. Cinematic opts back in deliberately.
//
// The tags below are lighting and colour because that is the vocabulary the
// image model has for mood. What you pick is a tone; what it sends is the light
// that tone arrives in.
type CameraMood =
    "auto" | "ordinary" | "tense" | "intimate" | "bleak" | "melancholy" |
    "menacing" | "warm" | "clinical" | "lonely" | "chaotic" | "cinematic";

const CAMERA_MOOD_ORDER: CameraMood[] = [
    "auto", "ordinary", "tense", "intimate", "bleak", "melancholy",
    "menacing", "warm", "clinical", "lonely", "chaotic", "cinematic"
];

const CAMERA_MOOD_LABEL: Record<CameraMood, string> = {
    auto: "Auto", ordinary: "Matter-of-fact", tense: "Tense", intimate: "Intimate",
    bleak: "Bleak", melancholy: "Melancholy", menacing: "Menacing", warm: "Warm",
    clinical: "Detached", lonely: "Lonely", chaotic: "Chaotic", cinematic: "Cinematic"
};

// Two or three real tags each, placed at the FRONT of the scene block. Long
// lists of invented phrases ("sterile", "disarray") are noise to the image model
// and were landing at the end of the block, where they carry the least weight.
const CAMERA_MOOD_TAGS: Record<CameraMood, string> = {
    auto: "",
    ordinary: "natural lighting, muted color",
    tense: "high contrast, shadow, serious",
    intimate: "soft lighting, warm lighting, depth of field",
    bleak: "desaturated, overcast, muted color",
    melancholy: "muted color, dim lighting",
    menacing: "dark, shadow, backlighting",
    warm: "warm lighting, sunlight",
    clinical: "cold colors, muted color",
    lonely: "dim lighting, muted color, solo focus",
    chaotic: "motion blur, dutch angle",
    cinematic: "cinematic lighting, dramatic lighting, rim lighting"
};

// What each mood should feel like, in words rather than tags. The model chooses
// the light; this tells it what the light is for.
const CAMERA_MOOD_RULE: Record<CameraMood, string> = {
    auto: "",
    ordinary: "plain and unremarkable, the way an ordinary photograph of this would look",
    tense: "tense and uneasy, something about to go wrong",
    intimate: "close and private, a moment not meant for anyone else",
    bleak: "bleak and drained, nothing to soften it",
    melancholy: "quietly sad, subdued rather than dramatic",
    menacing: "threatening, something wrong just outside the frame",
    warm: "warm and easy, genuinely pleasant",
    clinical: "detached and impersonal, observed rather than felt",
    lonely: "lonely, the space around them doing the work",
    chaotic: "disordered and unsettled, too much happening at once",
    cinematic: "heightened and dramatic, deliberately styled"
};

// Pushed into the NEGATIVE for every mood except Auto and Cinematic. Without
// these the quality tags win and the shot comes back styled regardless.
const CAMERA_MOOD_NEGATIVES: string[] = [
    "cinematic lighting", "dramatic lighting", "rim lighting",
    "volumetric light", "lens flare", "god rays"
];

// Added on top for moods that must not read as funny. This is the direct answer
// to serious scenes coming back whimsical.
const CAMERA_WHIMSY_NEGATIVES: string[] = [
    "chibi", "comic", "cartoon", "caricature", "exaggerated expression", "sparkles"
];

function cameraMoodIsPlain(m: CameraMood): boolean {
    return m !== "auto" && m !== "cinematic";
}

function cameraMoodIsSerious(m: CameraMood): boolean {
    return ["tense", "bleak", "melancholy", "menacing", "clinical", "lonely"].indexOf(m) !== -1;
}

async function getCameraMood(): Promise<CameraMood> {
    const v = (await getAppCache()).camera_mood;
    return CAMERA_MOOD_ORDER.indexOf(v as CameraMood) !== -1 ? (v as CameraMood) : "auto";
}


function applyCameraMood(prompt: string, m: CameraMood): string {
    const tags = CAMERA_MOOD_TAGS[m];
    if (!prompt || !tags) return prompt;
    return insertCameraSceneTagsFront(prompt, tags);
}

