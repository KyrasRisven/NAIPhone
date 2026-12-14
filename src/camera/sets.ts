// ── Camera: sets ────────────────────────────────────────────────────────────
//
// THE PROBLEM. Every shot writes its own ⦗⦘ block from scratch, so the same
// scene comes back as a different room with different light each time.
//
// TWO ANSWERS, because they fail in opposite directions:
//
//   A SET is a named bundle of scene tags, injected verbatim into every shot
//   until switched off. Guarantees consistency; will happily insist on the
//   rooftop three chapters after she has left it.
//
//   CONTINUITY shows the model the previous shot's ⦗⦘ block and asks it to keep
//   the same place and light UNLESS the story has clearly moved. Needs no
//   management and follows scene changes; can drift.
//
// A set wins where both apply — it is an explicit instruction and continuity is
// a hint, and sending both would ask the model to reconcile them.
//
// WHAT NEITHER DOES. These pin the TAGS, not the pixels. The same tags with a
// different seed give you the same KIND of place, not the same place.
const STORAGE_KEY_CAMERA_SETS = "camera_sets";
const CAMERA_MAX_SETS = 12;

type CameraSet = {
    id: string;
    name: string;
    tags: string[];
    // Written description, for a set that has no shot to harvest from.
    //
    // The tag builder works by ticking scene vocabulary off a previous shot,
    // which is useless the first time you go somewhere — there is nothing to
    // tick. This lets you simply say what the place is, and it goes to the
    // prompt writer as prose rather than as tags, which is what V5 wants
    // anyway: it reads a described room far better than a list of nouns.
    description?: string;
    createdAt: number;
};

// Tags worth offering when building a set from a shot. Everything here is
// scene-level; character, pose and framing tags are deliberately absent so the
// builder pre-ticks only what should persist between shots.
const CAMERA_SET_VOCAB = [
    // place
    "indoors", "outdoors", "city", "cityscape", "street", "alley", "rooftop", "forest", "woods",
    "beach", "bedroom", "bathroom", "kitchen", "living room", "office", "cafe", "restaurant",
    "bar", "classroom", "school", "hospital", "church", "park", "garden", "desert", "mountain",
    "ocean", "sea", "lake", "river", "bridge", "train", "car", "bus", "apartment", "house",
    "hallway", "corridor", "staircase", "elevator", "warehouse", "library", "bookstore", "shop",
    "market", "castle", "ruins", "cave", "field", "snow", "rooftop", "balcony", "courtyard",
    "subway", "station", "airport", "hotel", "studio", "gym", "pool", "basement", "attic",
    // time, weather, light
    "day", "night", "evening", "morning", "afternoon", "sunset", "sunrise", "dusk", "dawn",
    "noon", "midnight", "rain", "raining", "snowing", "fog", "mist", "cloudy", "sunny", "storm",
    "overcast", "wet", "puddle", "lighting", "backlighting", "rim light", "candlelight",
    "neon", "city lights", "moonlight", "sunlight", "lamplight", "firelight", "shadow",
    "dark", "bright", "dappled", "golden hour", "fluorescent", "spotlight", "silhouette",
    // scene furniture
    "detailed background", "scenery", "landscape", "skyline", "crowd", "traffic"
];

function looksLikeSceneTag(tag: string): boolean {
    const t = tag.trim().toLowerCase();
    if (!t) return false;
    return CAMERA_SET_VOCAB.some(v => t === v || t.includes(v));
}

function sanitizeCameraSet(raw: any): CameraSet | null {
    if (!raw || typeof raw !== "object") return null;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const tags = Array.isArray(raw.tags)
        ? raw.tags.filter((t: any) => typeof t === "string" && t.trim()).map((t: string) => t.trim())
        : [];
    const description = typeof raw.description === "string" ? raw.description.trim() : "";
    // A set is valid with tags OR a description. Requiring tags would delete a
    // described set the moment it was reloaded — and this rebuilds the object
    // field by field, so anything not named here is dropped on the next save.
    if (!id || !name || (tags.length === 0 && !description)) return null;
    return {
        id, name, tags,
        ...(description ? { description } : {}),
        createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now()
    };
}

async function getCameraSets(): Promise<CameraSet[]> {
    const raw = await guardedStoryStorageGet(STORAGE_KEY_CAMERA_SETS);
    if (!Array.isArray(raw)) return [];
    const out: CameraSet[] = [];
    for (const r of raw) { const s = sanitizeCameraSet(r); if (s) out.push(s); }
    return out;
}

async function saveCameraSets(list: CameraSet[]): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_CAMERA_SETS, list.slice(-CAMERA_MAX_SETS));
}

async function getActiveCameraSet(): Promise<CameraSet | null> {
    const id = (await getAppCache()).camera_set_id;
    if (!id || typeof id !== "string") return null;
    return (await getCameraSets()).find(s => s.id === id) || null;
}

// Injected into the ⦗⦘ block, skipping anything the model already wrote so a
// set cannot double a tag it happened to choose on its own.
function applyCameraSetToPrompt(prompt: string, set: CameraSet | null): string {
    // A description-only set adds nothing here on purpose: its work was done in
    // the instruction, where the prompt writer could compose for it.
    if (!prompt || !set || set.tags.length === 0) return prompt;
    const add = (inner: string) => {
        const have = inner.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
        const fresh = set.tags.filter(t => !have.includes(t.trim().toLowerCase()));
        if (fresh.length === 0) return inner;
        return inner.replace(/[\s,]+$/, "") + ", " + fresh.join(", ");
    };
    if (prompt.includes("\u2998")) {
        return prompt.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) => "\u2997" + add(inner) + "\u2998");
    }
    return prompt.trimEnd() + ", " + set.tags.join(", ");
}

function cameraSetInstruction(set: CameraSet | null): string {
    if (!set) return "";
    const desc = (set.description || "").trim();
    if (!set.tags.length && !desc) return "";

    // Told up front as well as appended afterwards: a shot composed for a
    // sunlit kitchen and then handed "night, neon" fights itself.
    const parts = ["\n\nSETTING. This scene takes place here, and the shot must be composed for it."];
    if (desc) {
        // Prose first. A described room gives the prompt writer something to
        // compose FOR; a tag list only tells it what to append.
        parts.push(`The place: ${desc}`);
        parts.push("Write the \u2997\u2998 block so it describes THIS place \u2014 pick the tags that render it, and add "
                 + "whatever detail the description implies that the story has not already given you.");
    }
    if (set.tags.length) {
        parts.push(`Always include these: ${set.tags.join(", ")}. Put them in the \u2997\u2998 block.`);
    }
    parts.push("Do not contradict the setting with a different location, time of day or light.");
    return parts.join(" ");
}

