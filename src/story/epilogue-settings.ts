// ── Story: epilogue settings ────────────────────────────────────────────────
//
// Jump forward and see how it landed. Writing "Epilogue: two months later" into
// the document by hand works, but it hands the outcome entirely to the model \u2014
// this lets you say roughly where it should end up, and in what key, without
// writing the thing yourself.
//
// GENERATED TO A PREVIEW, NOT STRAIGHT INTO THE STORY. An epilogue is usually a
// question ("what if this goes all the way?") rather than a commitment, and
// appending each attempt into the manuscript makes trying three of them a chore
// of deleting two.
//
// THE DIRECTION IS AN OUTCOME, NOT A PLAN. The single most important line in the
// instruction: treat what you asked for as something that HAS happened, already
// settled, and write from the far side of it. Given a direction as a goal the
// model narrates the journey toward it and never arrives.
const EPILOGUE_SKIPS = [
    "a few days later", "a week later", "a month later", "two months later",
    "six months later", "a year later", "five years later", "much later"
];

const EPILOGUE_TONES = [
    "as the story has been", "matter-of-fact", "tender", "bleak", "ominous",
    "bittersweet", "triumphant", "ironic", "clinical", "quietly funny"
];

// Longer forms are written in parts (8.29.1): one request cannot carry a
// chapter, and a model asked for ten paragraphs at once rushes the last five.
// Each part is shown the parts before it and told where in the arc it sits.
const EPILOGUE_LENGTHS: { label: string; rule: string; tokens: number; parts?: number }[] = [
    { label: "a paragraph", rule: "ONE paragraph. Five or six sentences at most.", tokens: 320 },
    { label: "a short scene", rule: "Two or three paragraphs.", tokens: 700 },
    { label: "a full scene", rule: "Four to six paragraphs.", tokens: 1200 },
    { label: "a long scene (2 parts)", rule: "Three or four full paragraphs for this part.", tokens: 950, parts: 2 },
    { label: "a chapter (4 parts)", rule: "Three or four full paragraphs for this part.", tokens: 950, parts: 4 }
];

// What KIND of ending it is. "Slice of life" is the granular, full-circle one.
const EPILOGUE_KINDS: { label: string; rules: string[] }[] = [
    {
        label: "The outcome",
        rules: [
            "- Open at the new moment. No recap of the intervening time beyond what a sentence can carry.",
            "- No moral, no summary, no closing thesis. End on an image or an action, not a conclusion."
        ]
    },
    {
        label: "Slice of life",
        rules: [
            "- This is an ordinary stretch of an ordinary day in the life they have now. Nothing dramatic happens. What changed shows through routine, habit and small exchanges, never through announcement.",
            "- Be granular. Name the specific objects, food, rooms, weather, light, sounds and small physical actions. Prefer one exact detail to three general ones. Let moments take the space they need; do not summarise or hurry.",
            "- Come full circle. Bring back several specific things from the story, especially from its early part: an object, a place, a phrase someone used, a habit, an unresolved small thing. Show each as time has changed it. Echo, never explain the echo.",
            "- Every character who mattered is accounted for by what they are doing now, shown in passing. No one gets a paragraph of biography.",
            "- Dialogue is everyday and unforced: the things people say to each other when nothing is at stake any more.",
            "- No moral, no reflection on how far they have come, no closing thesis. End on a small concrete action or image that rhymes with how the story began."
        ]
    },
    {
        label: "Where they are now",
        rules: [
            "- Move from one character to the next. Each gets a short, concrete scene of their present life, in a specific place doing a specific thing.",
            "- Let the scenes touch: something in one is glimpsed or mentioned in another.",
            "- No summary of careers or years. Show a moment and let it imply the rest.",
            "- End with the character the story belonged to, on an image or an action."
        ]
    }
];

function epiloguePartBrief(kindLabel: string, part: number, total: number): string {
    if (total <= 1) return "";
    const first = part === 0, last = part === total - 1;
    if (kindLabel === "Slice of life") {
        if (first) return "This is the OPENING part. Establish the place, the hour and the texture of the day in close detail. Arrive slowly. Introduce who is here. Do not conclude anything.";
        if (last) return "This is the FINAL part. The day winds down. Land the last of the callbacks, then end on a small concrete action or image that rhymes with how the story began. This is the ending.";
        return "This is a MIDDLE part. Stay inside the same day. Follow the routines and small exchanges, and let the callbacks to the earlier story surface naturally. Do not wrap up and do not end the day.";
    }
    if (first) return "This is the OPENING part. Establish the new situation concretely. Do not conclude anything.";
    if (last) return "This is the FINAL part. Bring it to rest and end on an image or an action. This is the ending.";
    return "This is a MIDDLE part. Deepen what the opening set up. Do not wrap up.";
}

async function epilogueSettings(): Promise<{ skip: string; custom: string; direction: string; tone: number; length: number; heading: boolean; kind: number; threads: string; snapshot: string }> {
    const c = await getAppCache();
    return {
        snapshot: typeof (c as any).epi_snapshot === "string" ? (c as any).epi_snapshot : "",
        kind: typeof (c as any).epi_kind === "number" ? (c as any).epi_kind : 0,
        threads: typeof (c as any).epi_threads === "string" ? (c as any).epi_threads : "",
        skip: typeof c.epi_skip === "string" ? c.epi_skip : EPILOGUE_SKIPS[3],
        custom: typeof c.epi_custom === "string" ? c.epi_custom : "",
        direction: typeof c.epi_direction === "string" ? c.epi_direction : "",
        tone: typeof c.epi_tone === "number" ? c.epi_tone : 0,
        length: typeof c.epi_length === "number" ? c.epi_length : 1,
        heading: c.epi_heading !== false
    };
}

