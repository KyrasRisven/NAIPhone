// ── Camera: cast ────────────────────────────────────────────────────────────
//
// The biggest source of drift between shots: the prompt writer re-describes
// every character's appearance from scratch each time, a little differently.
// A Cast entry fixes it. Its Look goes into the character's ⦇⦈ block word for
// word, Always tags are added to their block, Never tags to the negative.
type CameraCastEntry = { look?: string; always?: string; never?: string; outfit?: string };

// 8.51.0: the Cast reaches every photo (texts, Lustron, Bloomr, story photos),
// not just the Camera, unless switched off. An Outfit replaces whatever
// clothing the prompt writer picks for that character.
async function getCastEverywhere(): Promise<boolean> {
    return (await getAppCache() as any).camera_cast_everywhere !== false;
}
// Swap the clothing in one character's caption for their Cast / provider outfit.
// Left alone when the shot has them undressed: the scene wins over the wardrobe.
// When forceReplaceAll is false (default for partial/patch outfits), only slots
// covered by the incoming outfit replace matching slots in the caption, so a
// top-only or bottom-only outfit preserves the complementary garment.
function applyCastOutfit(prompt: string, negative: string, outfit: string, forceReplaceAll: boolean = false): { prompt: string; negative: string } {
    const want = splitCastTags(outfit);
    if (!want.length) return { prompt, negative };
    const parts = prompt.split(",").map(x => x.trim()).filter(Boolean);
    const lower = prompt.replace(/-\d+(?:\.\d+)?::[^:]*::/g, "").toLowerCase();
    if (UNDRESSED_WORDS.some(w => new RegExp(`\\b${w}\\b`).test(lower))) return { prompt, negative };
    const wantCov = validateOutfitSlotCoverage(want);
    // 9.1.11: match mergeOutfitTagsBySlot so outerwear does not replace tops/dresses and shoes replace old shoes.
    const hasInnerTop = wantCov.matchedTop.some(t => !isOuterwearTag(t));
    const replaceAllClothing = forceReplaceAll || wantCov.isUndressed || wantCov.hasFullBody || (hasInnerTop && wantCov.hasBottom);
    const replaceTop = replaceAllClothing || hasInnerTop;
    const replaceOuter = replaceAllClothing || wantCov.matchedTop.length > 0;
    const replaceShoes = replaceAllClothing || want.some(_isShoeTag);
    const replaceBottom = replaceAllClothing || wantCov.hasBottom;
    const wantSet = new Set(want.map(t => t.toLowerCase()));
    const kept: string[] = [], dropped: string[] = [];
    parts.forEach((p, i) => {
        if (i > 0 && !wantSet.has(p.toLowerCase()) && !/^-\d+(?:\.\d+)?::/.test(p) && (isClothingTag(p) || (replaceShoes && _isShoeTag(p)))) {
            if (replaceAllClothing) {
                dropped.push(p);
                return;
            }
            const pSlot = classifyOutfitTagSlot(p);
            const conflict =
                (pSlot === "full_body" && (replaceTop || replaceBottom)) ||
                (pSlot === "top" && (isOuterwearTag(p) ? replaceOuter : replaceTop)) ||
                (replaceShoes && pSlot !== "full_body" && pSlot !== "top" && pSlot !== "bottom" && _isShoeTag(p)) ||
                (pSlot === "bottom" && replaceBottom);
            if (conflict) {
                dropped.push(p);
                return;
            }
        }
        kept.push(p);
    });
    const outPrompt = [...kept.slice(0, 1), ...want, ...kept.slice(1).filter(x => !wantSet.has(x.toLowerCase()))].join(", ");
    const negs = negative.split(",").map(x => x.trim()).filter(Boolean);
    for (const d of dropped) {
        const c = d.replace(/^[+-]?[\d.]+::|::$/g, "").trim();
        // Never put a tag the outfit asks for into the negative.
        if (c && negs.indexOf(c) === -1 && !want.some(w => w.toLowerCase().indexOf(c.toLowerCase()) !== -1)) negs.push(c);
    }
    return { prompt: outPrompt, negative: negs.join(", ") };
}

async function getCameraCast(): Promise<Record<string, CameraCastEntry>> {
    const v = (await getAppCache() as any).camera_cast;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
async function saveCameraCastEntry(name: string, patch: CameraCastEntry): Promise<void> {
    const key = String(name || "").trim().toLowerCase();
    if (!key) return;
    const c = await getAppCache();
    const cast: Record<string, CameraCastEntry> = ((c as any).camera_cast && typeof (c as any).camera_cast === "object") ? (c as any).camera_cast : {};
    const next: CameraCastEntry = { ...(cast[key] || {}), ...patch };
    for (const k of ["look", "always", "never", "outfit"] as (keyof CameraCastEntry)[]) {
        if (typeof next[k] === "string") (next as any)[k] = (next[k] as string).slice(0, 600);
    }
    cast[key] = next;
    (c as any).camera_cast = cast;
    await saveAppCache(c);
}
async function removeCameraCastEntry(name: string): Promise<void> {
    const key = String(name || "").trim().toLowerCase();
    const c = await getAppCache();
    const cast = (c as any).camera_cast;
    if (cast && typeof cast === "object") { delete cast[key]; await saveAppCache(c); }
}
function cameraCastActive(e: CameraCastEntry | undefined): boolean {
    return !!(e && ((e.look || "").trim() || (e.always || "").trim() || (e.never || "").trim() || (e.outfit || "").trim()));
}
function splitCastTags(t: string | undefined): string[] {
    return String(t || "").split(",").map(x => x.trim()).filter(Boolean);
}

// Applies Look and Always to each named character block.
function applyCameraCast(prompt: string, cast: Record<string, CameraCastEntry>): string {
    if (!prompt || !cast || !Object.keys(cast).length) return prompt;
    return prompt.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole: string, inner: string) => {
        const m = inner.match(/^\s*\u27e8([^\u27e9]+)\u27e9/);
        if (!m) return whole;
        const e = cast[m[1].trim().toLowerCase()];
        if (!cameraCastActive(e)) return whole;
        let body = inner;
        const look = (e!.look || "").trim();
        if (look) {
            if (/\u2987[\s\S]*?\u2988/.test(body)) body = body.replace(/\u2987[\s\S]*?\u2988/, () => "\u2987" + look + "\u2988");
            else body = body.replace(/^(\s*\u27e8[^\u27e9]+\u27e9)\s*,?\s*/, (_m: string, nm: string) => nm + ", \u2987" + look + "\u2988, ");
        }
        const have = body.toLowerCase();
        const add = splitCastTags(e!.always).filter(t => have.indexOf(t.toLowerCase()) === -1);
        if (add.length) body = body.replace(/\s*,?\s*$/, "") + ", " + add.join(", ");
        return "\u27ec" + body + "\u27ed";
    });
}

// 8.40.0: a character with a sheet but no Cast look gets the sheet's appearance.
async function castWithSheetLooks(prompt: string, cast: Record<string, CameraCastEntry>): Promise<Record<string, CameraCastEntry>> {
    let sheets: Record<string, CharacterSheet>;
    try { sheets = await getCharacterSheets(); } catch { return cast; }
    if (!Object.keys(sheets).length) return cast;
    const out: Record<string, CameraCastEntry> = { ...cast };
    const re = /\u27e8([^\u27e9]+)\u27e9/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt || ""))) {
        const nm = m[1].trim();
        const key = nm.toLowerCase();
        if (out[key] && (out[key].look || "").trim()) continue;
        const lb = await cameraLorebookIdForName(nm);
        const sh = lb ? sheets[lb] : null;
        if (!sh || sh.auto === true) continue;
        const look = sheetCameraLook(sh);
        if (look) out[key] = { ...(out[key] || {}), look };
    }
    return out;
}

// Never tags for every cast member named in the prompt.
function cameraCastNegatives(prompt: string, cast: Record<string, CameraCastEntry>): string[] {
    const out: string[] = [];
    const re = /\u27e8([^\u27e9]+)\u27e9/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt || ""))) {
        const e = cast[m[1].trim().toLowerCase()];
        for (const t of splitCastTags(e && e.never)) if (out.indexOf(t) === -1) out.push(t);
    }
    return out;
}

