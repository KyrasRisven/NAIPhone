// ── Camera: camera type ─────────────────────────────────────────────────────

// WHO or WHAT is taking the picture. A few tags at the front of the scene block
// plus one line of direction.
type CameraType = "auto" | "selfie" | "candid" | "cctv" | "polaroid" | "paparazzi" | "dashcam" | "film";
const CAMERA_TYPE_ORDER: CameraType[] = ["auto", "selfie", "candid", "cctv", "polaroid", "paparazzi", "dashcam", "film"];
const CAMERA_TYPE_LABEL: Record<CameraType, string> = {
    auto: "Normal", selfie: "Phone selfie", candid: "Friend's candid", cctv: "Security camera",
    polaroid: "Polaroid", paparazzi: "Long lens", dashcam: "Dashcam", film: "Disposable film"
};
const CAMERA_TYPE_TAGS: Record<CameraType, string> = {
    auto: "", selfie: "selfie", candid: "",
    cctv: "from above, fisheye, film grain, scanlines, timestamp",
    polaroid: "polaroid, white border, film grain",
    paparazzi: "blurry foreground, depth of field",
    dashcam: "fisheye, timestamp, wide shot",
    film: "film grain, chromatic aberration, flash"
};
const CAMERA_TYPE_NOTE: Record<CameraType, string> = {
    auto: "",
    selfie: "a selfie taken by the focal character on their own phone, arm's length, their face and shoulders in frame",
    candid: "a candid snapped by a friend standing nearby; the subject is mid-action and not posing",
    cctv: "a frame from a fixed security camera high in a corner; nobody is aware of it; small figures, wide view of the room",
    polaroid: "an instant-film print; casual, slightly washed out, framed like a keepsake",
    paparazzi: "shot from far away through a long lens; the subject does not know; something out of focus intrudes in the foreground",
    dashcam: "a frame from a vehicle's dashboard camera looking out through the windscreen",
    film: "a disposable-camera snapshot with a harsh direct flash and a dark background"
};

async function getCameraType(): Promise<CameraType> {
    const v = (await getAppCache() as any).camera_type;
    return CAMERA_TYPE_ORDER.indexOf(v) !== -1 ? v : "auto";
}

function applyCameraType(prompt: string, t: CameraType): string {
    const tags = CAMERA_TYPE_TAGS[t];
    return tags ? insertCameraSceneTagsFront(prompt, tags) : prompt;
}

