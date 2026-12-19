// ── Camera: point of view ───────────────────────────────────────────────────
//
// Not the same as the Angle toggle's "their POV", which frames a shot as if
// looking at the subject from close to. This names WHOSE eyes the camera is,
// and the important consequence is that the viewer is NOT IN THE PICTURE.
//
// That is what makes two-character scenes shootable. NovelAI blends multiple
// reference photos into one hybrid face, so Gretchen and Elliot together come
// out wrong. Shot through Elliot's eyes, only Gretchen is in frame — one
// reference, one likeness, and the scene still reads as the two of them.
//
// The viewer's ⟬⟭ block is removed after the prompt is written rather than the
// model being asked to leave them out, because a model told "do not include
// Elliot" includes Elliot. Their hands or shoulder may still appear, which is
// correct for a POV shot and is what the instruction asks for.
const CAMERA_EYES_NONE = "";

async function getCameraEyes(): Promise<string> {
    const v = (await getAppCache()).camera_eyes;
    return typeof v === "string" ? v : CAMERA_EYES_NONE;
}

function cameraEyesInstruction(eyes: string): string {
    if (!eyes) return "";
    return `\n\nWHOSE EYES. This photograph is what ${eyes} is seeing. The camera is their eyes, at their head height, `
        + `looking where they are looking.\n`
        + `- ${eyes} is NOT in the picture. Do not write a \u27ec\u27ed block for ${eyes}. Do not describe their face, `
        + `their expression or their clothing.\n`
        + `- Their own hands, arms or the edge of a shoulder MAY appear in the near foreground if the moment calls for `
        + `it \u2014 that is what makes it read as their view.\n`
        + `- Whoever they are looking at should be facing the camera, or turned as the passage describes, and may meet `
        + `their eyes.\n`
        + `- Add "pov" to the scene block.`;
}

// Strips the viewer's own character block, and adds the pov tag if the model
// did not. Runs after every other prompt transform so nothing puts them back.
function applyCameraEyes(prompt: string, eyes: string): string {
    if (!prompt || !eyes) return prompt;

    const lc = eyes.trim().toLowerCase();
    let out = prompt.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, inner) => {
        const nameM = String(inner).match(/^\s*\u27e8([^\u27e9]+)\u27e9/);
        const nm = (nameM ? nameM[1] : String(inner).split(",")[0] || "").trim().toLowerCase();
        if (!nm) return whole;
        // Their block goes; everyone else's stays.
        // 9.1.11: whole words ("Ann" is not "Anna").
        if (nm === lc || nm.indexOf(lc + " ") === 0 || lc.indexOf(nm + " ") === 0) return "";
        return whole;
    });

    // Headcount follows the removal. A shot that still says "2girls" with one
    // character left in it produces a second, invented person — the exact
    // failure this feature exists to avoid.
    const remaining = (out.match(/\u27ec/g) || []).length;
    out = out.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) => {
        let sc = String(inner)
            .replace(/(?<![\w])\d+\s*(?:girls|boys|people|women|men|others)(?![\w])/gi, "")
            .replace(/(?<![\w])(?:multiple (?:girls|boys|people)|group)(?![\w])/gi, "");
        if (remaining === 1 && !/\bsolo\b/i.test(sc)) sc = sc.replace(/[\s,]+$/, "") + ", solo";
        // "pov" on its own is a weak signal. The pairing that actually reads as
        // someone's view is pov + first-person framing + the subject meeting the
        // lens, so all three go in rather than hoping one carries it.
        if (!/\bpov\b/i.test(sc)) sc = sc.replace(/[\s,]+$/, "") + ", pov";
        if (!/first-person/i.test(sc)) sc = sc.replace(/[\s,]+$/, "") + ", first-person view";
        let prev = "";
        while (prev !== sc) { prev = sc; sc = sc.replace(/,\s*,/g, ","); }
        return "\u2997" + sc.replace(/^[\s,]+/, "").replace(/[\s,]+$/, "") + "\u2998";
    });

    // The subject meeting the lens is what turns "a photo of Gretchen" into
    // "Gretchen seen by Elliot". Added to the remaining character blocks unless
    // the prompt already decided they are looking elsewhere.
    if (!/looking away|from behind|back turned/i.test(out)) {
        out = out.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, inner) => {
            const t = String(inner);
            if (/looking at viewer|eye contact/i.test(t)) return whole;
            return "\u27ec" + t.replace(/[\s,]+$/, "") + ", looking at viewer\u27ed";
        });
    }

    // Removing a block leaves a blank line where it was.
    return out
        .split("\n").filter(l => l.trim().length > 0).join("\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
}

// Basic and advanced.
//
// The camera has outgrown one screen. Splitting it lets the controls keep
// growing without every shot becoming a settings exercise.
//
// The division is by how often a control changes, not by how complex it is.
// SUBJECT and MOOD change shot to shot — who is in it, what it feels like, what
// their face is doing. COMPOSITION and SETTING are decisions you make once for a
// sequence and then leave: the angle you are shooting a conversation from, the
// room you are in, which model. Those are the ones that clutter a screen you
// visit twenty times an hour.
async function getCameraAdvanced(): Promise<boolean> {
    return (await getAppCache()).camera_advanced === true;
}

async function setCameraAdvanced(on: boolean): Promise<void> {
    const c = await getAppCache();
    c.camera_advanced = on;
    await saveAppCache(c);
}

