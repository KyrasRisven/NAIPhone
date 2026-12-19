// ── Camera: focus & angle ───────────────────────────────────────────────────
//
// NovelAI's own docs are explicit: several character references in one
// generation BLEND rather than being treated as separate characters. The
// payload shows why — every reference's base_caption is only a mode token
// ("character", "style", "character&style") and char_captions is always empty,
// so there is no field in which "this photo is Elena Marsh" could be expressed.
//
// That is not fixable from here, so the answer is to send one photo and pick
// which. Two controls, each doing one job:
//
//   FOCUS  — whose reference photo is sent, and whose face the shot belongs to
//   ANGLE  — how the shot is framed, useful on its own and doubly so here,
//            since an angle that keeps one face in frame makes dropping the
//            other references cost nothing rather than merely sacrifice them
//
// ANGLE HAS TO BE INSTRUCTED, NOT APPENDED. Injecting "pov" into a prompt that
// already reads "two named characters facing each other" produces nonsense;
// model has to frame it that way from the first word.
const CAMERA_FOCUS_BLEND = "__blend__";   // send every reference and accept the hybrid
// Send NO reference photos at all. Two uses: a shot where likeness does not
// matter, and reaching Diffusion V5 in a scene that has referenced characters in
// it — V5 has no Precise Reference, so a shot carrying one is forced back to 4.5.
const CAMERA_FOCUS_NONE  = "__none__";
// Off: no focusing at all. Whoever the prompt names first gets the reference,
// which is what the Camera did before Focus existed. There was no way back to
// this once you cycled away from it.
const CAMERA_FOCUS_AUTO  = "";

type CameraAngle = "auto" | "pov" | "over_shoulder" | "behind" | "above" | "below" | "side";

const CAMERA_ANGLE_ORDER: CameraAngle[] = ["auto", "pov", "over_shoulder", "behind", "above", "below", "side"];

const CAMERA_ANGLE_LABEL: Record<CameraAngle, string> = {
    auto:          "Auto",
    pov:           "Their POV",
    over_shoulder: "Over the shoulder",
    behind:        "From behind",
    above:         "From above",
    below:         "From below",
    side:          "From the side"
};

const CAMERA_ANGLE_RULE: Record<CameraAngle, string> = {
    auto:          "",
    pov:           "Shoot from the focal character's own point of view \u2014 first person, at most their own hands or shoulders in frame. Use tags such as pov, first-person view.",
    over_shoulder: "Shoot past the focal character's shoulder. Use tags such as over the shoulder, from behind, upper body.",
    behind:        "Frame the subject from behind. Use tags such as from behind, facing away.",
    above:         "Shoot from a high angle looking down. Use tags such as from above, high angle.",
    below:         "Shoot from a low angle looking up. Use tags such as from below, low angle.",
    side:          "Shoot in profile from the side. Use tags such as from side, profile."
};

async function getCameraAngle(): Promise<CameraAngle> {
    const a = (await getAppCache()).camera_angle;
    return CAMERA_ANGLE_ORDER.includes(a as CameraAngle) ? (a as CameraAngle) : "auto";
}

// "" = auto (first character named in the prompt). CAMERA_FOCUS_BLEND = send
// them all. Anything else is a canonical character name.
async function getCameraFocus(): Promise<string> {
    const f = _cameraShotSettings.focus !== undefined ? _cameraShotSettings.focus : (await getAppCache()).camera_focus;
    return typeof f === "string" ? f : "";
}

// Resolves the focus setting to a lorebookId, or null for auto/blend/stale.
// A name that no longer matches a contact resolves to null rather than
// throwing, so deleting a character degrades to auto instead of breaking the
// shutter.
async function resolveCameraFocusLorebookId(focus: string): Promise<string | null> {
    if (!focus || focus === CAMERA_FOCUS_BLEND || focus === CAMERA_FOCUS_NONE) return null;
    return cameraLorebookIdForName(focus);
}


// Emitted only when the story has several reference-backed characters, since we
// cannot know who is in the shot until after the prompt exists.
function cameraFocusInstruction(focus: string, referencedNames: string[]): string {
    if (focus === CAMERA_FOCUS_BLEND || referencedNames.length < 2) return "";
    const named = focus && referencedNames.some(n => n.toLowerCase() === focus.toLowerCase());
    const who = named
        ? `\u27e8${focus}\u27e9 is the focal character.`
        : "The character the moment belongs to is the focal character.";
    const tail = "Any other named character with a stored photo is NOT in this shot at all \u2014 no \u27ec\u27ed block and no mention of them anywhere in the prompt. Frame the moment so it works without them, and do not use headcount tags that imply a second person.";
    return `\n\nFOCAL CHARACTER. ${who} Write exactly ONE \u27ec\u27ed block, theirs, and put it first. ${tail} Characters without a stored photo may keep their own blocks as normal.`;
}

// ONE REFERENCE STILL REACHES EVERY CHARACTER BLOCK.
//
// Sending a single photo does not confine it to a single character — the
// reference is not bound to anyone, so with two ⟬⟭ blocks in the prompt the
// model paints the same face onto both and you get twins. Focus without this
// step just makes the blend uniform.
//
// So when focus is active, the OTHER reference-backed characters stop being
// character blocks. They are not deleted from the picture: their descriptors
// move into the scene block with face-hiding tags, which is what the angle
// instruction was asking for anyway. One character block, one reference, one
// face.
//
// Characters WITHOUT a reference photo are left alone. They are described by
// their own char_captions, which V4.5 does separate properly, and folding them
// away would cost detail for no gain.
// Keeps one character's ⟬⟭ block and removes the others'.
//
// The set you pass decides WHO is eligible to be removed, and that differs by
// situation. With reference photos in play it is the referenced characters,
// because the problem being solved is NovelAI blending their faces. Without
// them it is everyone on the roster, because the problem being solved is simply
// who you want in the picture. Same operation, two reasons.
function enforceSingleReferencedCharBlock(
    prompt: string,
    focusName: string,
    referencedNames: Set<string>
): string {
    if (!prompt || referencedNames.size < 2) return prompt;

    const blocks: { whole: string; name: string; body: string }[] = [];
    const re = /\u27ec([\s\S]*?)\u27ed/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt)) !== null) {
        const nm = m[1].match(/\u27e8([^\u27e9]*)\u27e9/);
        blocks.push({ whole: m[0], name: nm ? nm[1].trim() : "", body: m[1] });
    }

    const refBlocks = blocks.filter(b => b.name && referencedNames.has(b.name.toLowerCase()));
    if (refBlocks.length < 2) return prompt;

    const want = (focusName || "").trim().toLowerCase();
    const keep = refBlocks.find(b => b.name.toLowerCase() === want) || refBlocks[0];

    let out = prompt;
    let removed = 0;
    for (const b of refBlocks) {
        if (b === keep) continue;
        removed++;
        out = out.replace(b.whole, "");
    }
    if (removed === 0) return out;

    // Removing a person invalidates any headcount the scene block still claims.
    // A prompt that says 2people with one character in it will invent a second
    // body to satisfy the tag \u2014 the twin problem wearing a hat.
    out = out.replace(/\u2997([\s\S]*?)\u2998/, (_m, inner) => {
        const kept = inner.split(",").map((x: string) => x.trim()).filter((x: string) =>
            x && !/^\d+\s*(people|persons?|girls?|boys?|women|men|others)$/i.test(x));
        // solo is only true if nobody is left at all, referenced or not.
        const remaining = (out.match(/\u27ec/g) || []).length;
        if (remaining <= 1 && !kept.some((x: string) => /^solo$/i.test(x))) kept.unshift("solo");
        return "\u2997" + kept.join(", ") + "\u2998";
    });
    return out.replace(/\n{3,}/g, "\n\n").trim();
}

// Keeps exactly one reference: the focal character's if it is present,
// otherwise the first, which is the one the instruction asked for anyway.
//
// Every parallel array must be cut together: the bridge only honours strength,
// extracted and secondaryStrength when their length matches the image count,
// and silently falls back to defaults otherwise.
// Returning null here is what actually removes the references: the meta then
// carries no preciseReference at all, so the bridge has nothing to attach and
// V5 becomes reachable.
function applyCameraFocusToPayload(pr: any, focus: string, focusLorebookId: string | null): any {
    if (focus === CAMERA_FOCUS_NONE) return null;
    if (!pr || focus === CAMERA_FOCUS_BLEND) return pr;
    const imgs = Array.isArray(pr.images) ? pr.images : [];
    if (imgs.length <= 1) return pr;

    const ids = Array.isArray(pr.lorebookIds) ? pr.lorebookIds : [];
    let k = focusLorebookId ? ids.indexOf(focusLorebookId) : -1;
    if (k < 0) {
        // 9.1.5: costume-only entries are not a face, so never fall back to one
        // while a character reference is there.
        const descs = Array.isArray(pr.descriptions) ? pr.descriptions : [];
        k = imgs.findIndex((_: any, i: number) => descs[i]?.caption?.base_caption !== "costume");
        if (k < 0) k = 0;
    }

    const at = (a: any) => (Array.isArray(a) && a.length > k ? [a[k]] : a);
    return {
        ...pr,
        descriptions:      at(pr.descriptions),
        images:            at(pr.images),
        extracted:         at(pr.extracted),
        secondaryStrength: at(pr.secondaryStrength),
        strength:          at(pr.strength),
        strengthV5:        at(pr.strengthV5),   // 8.71.0: was left at full length, so the bridge fell back to 0..1 strengths
        lorebookIds:       at(pr.lorebookIds),
        cacheSig:          at(pr.cacheSig)
    };
}

