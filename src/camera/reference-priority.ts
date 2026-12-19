// ── Camera: reference priority ──────────────────────────────────────────────
//
// THE PROBLEM. A character with a stored reference photo is already pinned:
// the photo IS their face and build. Any physical description the model writes
// on top of that is at best redundant and at worst fighting the photo — and
// since the model is inventing from prose, it takes liberties.
//
// THE SEPARATION ALREADY EXISTS. ⦇…⦈ wraps CONSTANT appearance; everything
// after it is clothes, expression and activity. That split is exactly the one
// worth keeping: the outfit she changed into and the state the story put her in
// SHOULD reach the image, her invented cheekbones should not. So this only ever
// touches ⦇…⦈ and never a single tag outside it.
//
// ONLY CHARACTERS WITH A REFERENCE ARE AFFECTED. For anyone without one, the
// written description is the only thing pinning their appearance, so stripping
// it would leave them generic. Those blocks pass through untouched.
// The tags whose whole job is stopping a single subject being rendered twice.
// NovelAI's stock "heavy" negative preset includes "multiple views"; this script
// sends its own negative, so without these nothing suppresses diptychs.
const SPLIT_PANEL_NEGATIVES = ["multiple views", "split screen", "2koma", "4koma", "comic panel", "border"];

const CAMERA_REF_PRIORITY_DEFAULT = 60;

async function getCameraRefPriority(): Promise<number> {
    const c = await getAppCache();
    const v = typeof c.camera_ref_priority === "number" ? c.camera_ref_priority : CAMERA_REF_PRIORITY_DEFAULT;
    return Math.max(0, Math.min(100, Math.round(v)));
}

// Names (all aliases, lowercased) of contacts that actually have a stored
// reference image. Keyed by name because that is what the prompt gives us.
async function getCameraReferencedNames(): Promise<Set<string>> {
    const out = new Set<string>();
    let store: Record<string, ImageReferenceEntry> = {};
    try { store = await getImageReferencesStore(); } catch (e) { return out; }
    for (const c of await _cameraContacts()) {
        const entry = store[c.lorebookId];
        if (!entry || !entry.image || !String(entry.image).trim()) continue;
        for (const nm of [c.fullName, c.displayName]) {
            const t = (typeof nm === "string" ? nm : "").trim();
            if (t) out.add(t.toLowerCase());
        }
    }
    return out;
}

// 0 leaves the prompt alone. 100 drops ⦇…⦈ for referenced characters entirely.
// In between the traits are kept but down-weighted with NAI's numeric emphasis,
// so they still nudge the image without overriding the photo.
// "photo 60 : traits 40", plus what that setting actually does.
function cameraRefPriorityReadout(p: number): string {
    const n = Math.max(0, Math.min(100, Math.round(p)));
    const what = n <= 0 ? "off, written traits used as written"
        : n >= 100 ? "photo only, written traits dropped"
        : n >= 70 ? "photo leads"
        : n >= 40 ? "balanced"
        : "traits lead";
    return `Photo ${n} : Traits ${100 - n} \u2014 ${what}`;
}

function applyCameraRefPriority(prompt: string, priority: number, referenced: Set<string>): string {
    if (!prompt || priority <= 0 || referenced.size === 0) return prompt;
    const weight = Math.max(0.1, Math.round((1 - 0.7 * (priority / 100)) * 100) / 100);

    return prompt.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, block) => {
        const nameMatch = block.match(/\u27e8([^\u27e9]*)\u27e9/);
        if (!nameMatch) return whole;
        if (!referenced.has(nameMatch[1].trim().toLowerCase())) return whole;
        if (!block.includes("\u2987")) return whole;         // nothing marked as traits

        if (priority >= 100) {
            // Drop the block and the comma it leaves behind.
            return "\u27ec" + block.replace(/\u2987[^\u2988]*\u2988,?\s*/g, "") + "\u27ed";
        }
        return "\u27ec" + block.replace(/\u2987([^\u2988]*)\u2988/g, (_m: string, inner: string) => {
            const body = inner.trim();
            if (!body) return "";
            // Already weighted by hand — do not stack a second multiplier on it.
            if (/^-?[\d.]+::/.test(body)) return "\u2987" + body + "\u2988";
            return "\u2987" + weight + "::" + body + "::\u2988";
        }) + "\u27ed";
    });
}

// What the model is told, before it writes anything. Post-processing is a
// backstop; not inventing the description in the first place is the fix.
function cameraRefPriorityInstruction(priority: number, referencedNames: string[]): string {
    if (priority <= 0 || referencedNames.length === 0) return "";
    const who = referencedNames.join(", ");
    // Written description for anyone whose photo is NOT sent is restored after
    // the fact only if it was written, so ask for it at every setting.
    if (referencedNames.length > 1 && priority >= 50) {
        return `\n\nThese characters have a stored reference photograph: ${who}. Write a brief, accurate \u2987\u2988 for each from their lorebook and the story, inventing nothing. It is removed automatically for whoever's photograph is used in this shot. Put your detail into clothing, expression, posture and activity.`;
    }
    if (priority >= 100) {
        return `\n\nThese characters have a stored reference photograph that fixes their face and build: ${who}. For them, write NO physical description at all \u2014 omit \u2987\u2988 entirely. Describe only their clothing, expression, posture and activity in this moment.`;
    }
    if (priority >= 50) {
        return `\n\nThese characters have a stored reference photograph that fixes their face and build: ${who}. For them, keep \u2987\u2988 to at most two or three tags that the story states outright, and invent nothing. Put your detail into their clothing, expression, posture and activity instead.`;
    }
    return `\n\nThese characters have a stored reference photograph: ${who}. Keep \u2987\u2988 to established appearance only and invent nothing.`;
}

