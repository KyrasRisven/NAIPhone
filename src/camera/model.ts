// ── Camera: model ───────────────────────────────────────────────────────────
//
// Per-shot choice between Diffusion 4.5 and V5, for the Camera only. Photos
// characters text you stay on 4.5 always — those are the ones that most need to
// look like the person, and they are generated without anyone watching.
//
// V5 IS NOT AVAILABLE WHEN A REFERENCE IS IN PLAY. NovelAI has not shipped
// Precise Reference for V5; their own interface quietly falls back to 4.5 when
// one is attached. So a shot containing a reference-backed character is shot on
// 4.5 whatever this says, and the toggle says so rather than lying about it.
// The bridge enforces the same rule independently, because a silent likeness
// loss is worse than a shot that did not use the newer model.
//
// Where V5 earns its place: establishing shots, locations, crowds, anything
// with nobody reference-locked in it. Stronger environments, better with long
// natural-language description.
// CHOOSING V5 DROPS THE REFERENCE PHOTOS. It is not a restriction so much as
// the only way V5 can run: NovelAI has not shipped Precise Reference for it, so
// a request carrying one is either ignored or refused. Rather than block V5
// whenever a referenced character is in frame, the Camera removes the reference
// itself and lets the character block carry the likeness — the ⟨Name⟩ resolves
// to that character's activation tags, plus whatever physical description the
// prompt already holds.
//
// The result looks like the character as WRITTEN, not as photographed. That is a
// real loss and the toggle says so plainly rather than burying it.
type CameraModel = "auto" | "v45" | "v5";

const CAMERA_MODEL_ORDER: CameraModel[] = ["auto", "v45", "v5"];
const CAMERA_MODEL_LABEL: Record<CameraModel, string> = {
    auto: "Follow settings", v45: "Diffusion 4.5", v5: "Diffusion V5"
};
const CAMERA_MODEL_API: Record<CameraModel, string> = {
    auto: "", v45: "nai-diffusion-4-5-full", v5: "nai-diffusion-5-full"
};

// Defaults to "auto", which DEFERS to the app-wide Image Model setting.
//
// It used to default to "v45", and the resolver treats any value here as an
// override — so switching the app-wide setting to V5 did nothing to the Camera
// until this toggle was also flipped. Camera shots quietly stayed on 4.5, with
// their reference photos intact, which looked like V5 producing suspiciously
// perfect likenesses.
async function getCameraModel(): Promise<CameraModel> {
    const v = (await getAppCache()).camera_model;
    return CAMERA_MODEL_ORDER.indexOf(v as CameraModel) !== -1 ? (v as CameraModel) : "auto";
}

