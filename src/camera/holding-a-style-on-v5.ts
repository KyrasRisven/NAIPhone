// ── Camera: holding a style on V5 ───────────────────────────────────────────
//
// Two V5 behaviours that a 4.5-era pipeline does not defend against.
//
// EYE CONTACT. Danbooru is overwhelmingly "looking at viewer", so absent any
// instruction V5 returns to it and everyone stares down the lens. The selfie
// rule REMOVES that tag, which is not the same as forbidding it — omission
// leaves the model on its own prior. Negating it is what actually works, the
// same lesson as cinematic lighting under Mood.
//
// STYLE DRIFT. A drawn style is a handful of tags at the front of a caption. As
// a scene gets more complicated the rest of the caption grows around them, they
// carry proportionally less weight, and V5 falls back to its own default, which
// is photoreal 3D. Two defences: weight the style tags so they do not thin out,
// and negate the thing it drifts toward.
// One negative, not three. Stacking near-synonyms in the negative pushes faces
// away from the camera entirely (back-of-head shots).
const CAMERA_EYE_CONTACT_NEGATIVES = ["looking at viewer"];

// What a drawn picture must not become. Kept off the photographic styles, which
// legitimately want some of these.
const CAMERA_REALISM_NEGATIVES = [
    "3d", "3d render", "cgi", "photorealistic", "realistic", "photo",
    "octane render", "unreal engine"
];

function cameraStyleIsDrawn(st: CameraStyle): boolean {
    return st !== "auto" && st !== "realistic" && st !== "cinematic_film" && st !== "cg" && st !== "retro";
}

// Weighted so a growing caption cannot dilute them.
//
// The weight syntax is the one the script already uses elsewhere. 1.3 is enough
// to hold against a long scene block without flattening everything else into
// the style, which is what happens above about 1.5.
function weightStyleTags(tags: string): string {
    const t = (tags || "").trim();
    if (!t) return t;
    // Unweighted. Per-tag 1.3:: emphasis was doubling subjects on V5, and the
    // style line already replaces the global style rather than competing with it.
    return t.split(",").map(x => x.trim()).filter(Boolean).join(", ");
}

