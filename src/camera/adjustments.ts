// ── Camera: adjustments ─────────────────────────────────────────────────────
//
// WHY A TAG EDITOR AND NOT A BETTER CRITIQUE PROMPT. Telling the model "make her
// hair red" rewrites the ⦇…⦈ traits block — and ⦇…⦈ is exactly the text that a
// reference photo overrules and that the reference-priority slider deliberately
// down-weights or deletes. The instruction lands, the picture ignores it.
//
// So a change has to be put where it survives:
//   • positive tags go OUTSIDE ⦇…⦈, as current-state tags, which are never
//     weighted down by reference priority
//   • the thing being replaced goes in the NEGATIVE, because adding "red hair"
//     without removing "brown hair" just asks for both
//   • and when the photograph still wins, reference strength is the last resort
//
// That last one is genuinely last: it is the only control here that weakens the
// character's likeness, so it stays at its stored value unless you move it.
type CameraTagAdd = {
    target: string;   // "" = the scene block; otherwise a ⟨Name⟩ to attach to
    tag: string;
    weight: number;   // 1 = plain; anything else emits NAI's w::tag:: emphasis
};

type CameraAdjust = {
    addTags: CameraTagAdd[];
    negTags: string[];
    refStrength?: number;   // 0..1; undefined leaves the stored strength alone
};

function sanitizeCameraAdjust(raw: any): CameraAdjust | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const addTags: CameraTagAdd[] = [];
    if (Array.isArray(raw.addTags)) {
        for (const t of raw.addTags) {
            const tag = typeof t?.tag === "string" ? t.tag.trim() : "";
            if (!tag) continue;
            const w = typeof t?.weight === "number" && Number.isFinite(t.weight) ? t.weight : 1;
            addTags.push({
                target: typeof t?.target === "string" ? t.target.trim() : "",
                tag,
                weight: Math.max(0.1, Math.min(2, Math.round(w * 100) / 100))
            });
        }
    }
    const negTags = Array.isArray(raw.negTags)
        ? raw.negTags.filter((x: any) => typeof x === "string" && x.trim()).map((x: string) => x.trim())
        : [];
    const rs = typeof raw.refStrength === "number" && Number.isFinite(raw.refStrength)
        ? Math.max(0, Math.min(5, Math.round(raw.refStrength * 100) / 100))
        : undefined;
    if (addTags.length === 0 && negTags.length === 0 && rs === undefined) return undefined;
    return { addTags, negTags, refStrength: rs };
}

function emptyCameraAdjust(): CameraAdjust {
    return { addTags: [], negTags: [], refStrength: undefined };
}

function formatWeightedTag(t: CameraTagAdd): string {
    if (Math.abs(t.weight - 1) < 0.005) return t.tag;
    const w = String(Math.round(t.weight * 100) / 100);
    return `${w}::${t.tag}::`;
}

// The ⟨Name⟩s the prompt actually contains — the only valid tag targets, since
// attaching a tag to a character who is not in the shot does nothing.
function cameraPromptCharNames(prompt: string): string[] {
    const out: string[] = [];
    const re = /\u27ec([\s\S]*?)\u27ed/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt || "")) !== null) {
        const nm = m[1].match(/\u27e8([^\u27e9]*)\u27e9/);
        const name = nm ? nm[1].trim() : "";
        if (name && !out.some(x => x.toLowerCase() === name.toLowerCase())) out.push(name);
    }
    return out;
}

// 9.1.11: the other way: takes out the tags that applyCameraAdjustToPrompt put in. Only
// the last copy of each tag goes, so a tag that the prompt had before stays.
function removeCameraAdjustFromPrompt(prompt: string, adjust?: CameraAdjust): string {
    if (!prompt || !adjust || adjust.addTags.length === 0) return prompt;
    const without = (inner: string, tag: string): string => {
        const re = new RegExp("(^|,)\\s*" + escapeRegExp(tag) + "\\s*(?=,|$)", "g");
        let at = -1, len = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(inner)) !== null) { at = m.index; len = m[0].length; }
        return at < 0 ? inner : inner.slice(0, at) + inner.slice(at + len);
    };
    let out = prompt;
    for (const t of adjust.addTags.slice().reverse()) {
        const tag = formatWeightedTag(t);
        if (!t.target) {
            out = out.includes("\u2998")
                ? out.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) => "\u2997" + without(inner, tag) + "\u2998")
                : without(out, tag);
            continue;
        }
        out = out.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, block) => {
            const nm = block.match(/\u27e8([^\u27e9]*)\u27e9/);
            return nm && nm[1].trim().toLowerCase() === t.target.toLowerCase() ? "\u27ec" + without(block, tag) + "\u27ed" : whole;
        });
    }
    return out;
}

// Appends tags at the END of their block, which is what keeps them outside
// ⦇…⦈ — the traits wrapper always closes before the current-state tags do.
function applyCameraAdjustToPrompt(prompt: string, adjust?: CameraAdjust): string {
    if (!prompt || !adjust || adjust.addTags.length === 0) return prompt;
    let out = prompt;

    const sceneTags = adjust.addTags.filter(t => !t.target).map(formatWeightedTag);
    if (sceneTags.length > 0) {
        if (out.includes("\u2998")) {
            out = out.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) =>
                "\u2997" + inner.replace(/[\s,]+$/, "") + ", " + sceneTags.join(", ") + "\u2998");
        } else {
            out = out.trimEnd() + ", " + sceneTags.join(", ");
        }
    }

    for (const name of cameraPromptCharNames(out)) {
        const mine = adjust.addTags
            .filter(t => t.target && t.target.toLowerCase() === name.toLowerCase())
            .map(formatWeightedTag);
        if (mine.length === 0) continue;
        out = out.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, block) => {
            const nm = block.match(/\u27e8([^\u27e9]*)\u27e9/);
            if (!nm || nm[1].trim().toLowerCase() !== name.toLowerCase()) return whole;
            return "\u27ec" + block.replace(/[\s,]+$/, "") + ", " + mine.join(", ") + "\u27ed";
        });
    }
    return out;
}

// Overrides director_reference_strength_values for THIS shot only. The bridge
// uses pr.strength when its length matches the image count, so the override has
// to be written across every entry or it is silently ignored.
function applyCameraRefStrength(pr: any, refStrength?: number): any {
    if (!pr || refStrength === undefined) return pr;
    const imgs = Array.isArray(pr.images) ? pr.images : [];
    if (imgs.length === 0) return pr;
    // shotStrength tells the bridge these numbers are this shot's own. Without
    // it the bridge replaces them with the contact's saved Strength, which is
    // why the Adjust panel's reference strength never had any effect.
    // 4.5 stops at 1; V5 takes the full value (up to 5).
    return { ...pr, strength: imgs.map(() => Math.min(1, refStrength)), strengthV5: imgs.map(() => Math.min(5, refStrength)), shotStrength: true };
}

