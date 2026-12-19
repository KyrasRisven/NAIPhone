// ── Camera: shot size ───────────────────────────────────────────────────────
//
// Distinct from angle on purpose: angle is where the camera stands, shot size
// is how much of the subject it takes in. They compose freely — a close-up from
// below is a different picture from a wide shot from below — so they are two
// controls rather than one combined list of every pairing.
type CameraShot =
    | "auto" | "establishing" | "wide" | "full" | "cowboy" | "upper"
    | "close" | "face" | "eyes" | "hands" | "overshoulder" | "detail";

const CAMERA_SHOT_ORDER: CameraShot[] = [
    "auto", "establishing", "wide", "full", "cowboy", "upper",
    "close", "face", "eyes", "hands", "overshoulder", "detail"
];

const CAMERA_SHOT_LABEL: Record<CameraShot, string> = {
    auto:         "Auto",
    establishing: "Establishing",
    wide:         "Wide shot",
    full:         "Full body",
    cowboy:       "Cowboy shot",
    upper:        "Medium (upper body)",
    close:        "Close-up",
    face:         "Face",
    eyes:         "Eyes only",
    hands:        "Hands",
    overshoulder: "Over the shoulder",
    detail:       "Detail"
};

const CAMERA_SHOT_RULE: Record<CameraShot, string> = {
    auto:   "",
    establishing: "Frame the PLACE, not the people. The setting is the subject; anyone present is incidental and small. "
                + "Use tags such as scenery, landscape, wide shot, detailed background, no humans if nobody matters.",
    wide:   "Frame this wide, with the setting doing most of the work and the figures small in it. Use tags such as wide shot, scenery, detailed background.",
    full:   "Frame the subject head to foot. Use the tag full body.",
    cowboy: "Frame the subject from mid-thigh up. Use the tag cowboy shot.",
    upper:  "Frame the subject from the waist up. Use the tag upper body.",
    close:  "Frame tightly on the subject's head and shoulders. Use tags such as close-up, portrait.",
    face:   "Fill the frame with the subject's face. Use tags such as face focus, close-up, portrait.",
    eyes:   "Fill the frame with the subject's eyes alone. Use tags such as eye focus, close-up, extreme close-up.",
    hands:  "Frame the subject's hands and what they are doing. The face is out of frame or incidental. "
          + "Use tags such as hand focus, close-up, out of frame.",
    overshoulder: "Frame past one person's shoulder onto the other, the near figure large, dark and out of focus in "
                + "the foreground. Use tags such as over the shoulder, from behind, depth of field.",
    detail: "Frame one small significant thing in the scene closely \u2014 an object, a mark, a piece of clothing \u2014 "
          + "not a person. Use tags such as extreme close-up, object focus, still life."
};

async function getCameraShot(): Promise<CameraShot> {
    const v = _cameraShotSettings.shot || (await getAppCache()).camera_shot;
    return CAMERA_SHOT_ORDER.includes(v as CameraShot) ? (v as CameraShot) : "auto";
}


