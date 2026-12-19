// ── Images: props ───────────────────────────────────────────────────────────
// A prop is an object the image model draws inconsistently (a vape, a specific
// phone, a weapon). Any of its words in a photo prompt is swapped for one fixed
// tag string, its Never tags go into the negative, and a prop tied to one
// character ("who") only applies in that character's part of the prompt (or the
// scene when they sent it), beating a general prop with the same word.
// Matches become placeholders first so a prop's own tags ("vape pen") are never
// matched again by the same or another prop.
// Letters of most scripts, but NOT the prompt brackets (\u27e8-\u27ed, \u2997-\u2998).
const PROP_LETTERS = "A-Za-z0-9\u00C0-\u024F\u0370-\u1FFF\u3040-\u9FFF\uAC00-\uD7AF";
interface PropRule { words: string; tags: string; never?: string; who?: string; }

function propWordList(r: PropRule): string[] {
    return String(r.words || "").split(/[,\n]/).map(w => w.trim()).filter(Boolean)
        .sort((a, b) => b.length - a.length);
}
function propWhoMatches(who: string, text: string): boolean {
    const w = who.trim().toLowerCase();
    if (!w) return false;
    const first = w.split(/\s+/)[0];
    const t = text.toLowerCase();
    // No "u" flag and no \p{} classes: NovelAI's script engine rejects some
    // escapes in unicode mode that browsers accept (8.62.1).
    const re = (x: string) => new RegExp("(^|[^" + PROP_LETTERS + "])" + escapeRegExp(x) + "(?![" + PROP_LETTERS + "])");
    return re(w).test(t) || (first.length >= 3 && re(first).test(t));
}
function propRegex(r: PropRule): RegExp {
    const words = propWordList(r).map(escapeRegExp);
    return new RegExp("(^|[^" + PROP_LETTERS + "_\u0001\u0002-])(" + words.join("|") + ")(?![" + PROP_LETTERS + "_-])", "gi");
}
// 8.62.3: a prop belongs to a character, never to the scene. Left in the scene
// part of a prompt it is drawn as an object in the room (and a low camera angle
// makes it enormous). So when the prompt has character parts, every mention is
// taken out of the scene and handed to the character it belongs to. A prop that
// is held ("holding ...") is left out altogether when that character's hands
// are busy (crossed arms, hands in pockets), because it has nowhere to go.
const PROP_HANDS_BUSY = /\b(crossed arms|arms crossed|hands in pockets|hand in pocket|hands behind back|arms behind back|hands on hips|hands tied|bound wrists|arms behind head)\b/i;
function movePropsToCharacters(base: string, rules: PropRule[], chars: string[], names: string[] = []): { base: string; chars: string[]; skipped: string[] } {
    // Character-specific props first, so they win over a general one (8.71.0).
    const usable = rules.filter(r => String(r.tags || "").trim() && propWordList(r).length)
        .sort((a, b) => (String(b.who || "").trim() ? 1 : 0) - (String(a.who || "").trim() ? 1 : 0));
    const out = chars.slice();
    const skipped: string[] = [];
    let b = base;
    const stripTag = (text: string, re: RegExp): { text: string; hit: boolean } => {
        let hit = false;
        const marked = text.replace(re, (_m: string, pre: string) => { hit = true; return pre + "\u0003"; });
        if (!hit) return { text, hit };
        return { hit, text: marked.replace(/[^,\n⦗⟬⟩\u0003]{0,30}\u0003[^,\n⦘⟭]{0,30}/g, "").replace(/\u0003/g, "")
            .replace(/,\s*,/g, ",").replace(/^\s*,\s*/, "").replace(/,\s*(?=$|\n)/g, "") };
    };
    for (const r of usable) {
        const word = propWordList(r).slice(-1)[0];
        const who = (r.who || "").trim();
        // 8.64.0: matched against the character's name as well as their tags
        // (Activation Tags often leave the name out), and a prop for someone who
        // is not in the photo leaves the scene alone for the general prop.
        // A general prop goes to the first person whose hands are free.
        const _free = out.findIndex(c => !PROP_HANDS_BUSY.test(c));
        const target = who ? out.findIndex((c, i) => propWhoMatches(who, (names[i] || "") + " , " + c)) : (_free >= 0 ? _free : 0);
        if (target < 0) continue;
        const inScene = stripTag(b, propRegex(r));
        if (inScene.hit) b = inScene.text;
        const held = /^hold/i.test(String(r.tags).trim());
        // Which character already mentions it? Otherwise the scene's mention goes to the target.
        // Someone else's prop is not theirs to take (8.71.0).
        let owner = out.findIndex((c, i) => propRegex(r).test(c) && (!who || propWhoMatches(who, (names[i] || "") + " , " + c)));
        if (owner < 0 && inScene.hit) { owner = target; out[owner] = out[owner].replace(/[\s,]+$/, "") + ", " + word; }
        if (owner >= 0 && held && PROP_HANDS_BUSY.test(out[owner])) {
            out[owner] = stripTag(out[owner], propRegex(r)).text;
            if (skipped.indexOf(word) < 0) skipped.push(word);
        }
    }
    return { base: b, chars: out, skipped };
}
function applyPropsToCaption(text: string, rules: PropRule[], whoText: string, fired: PropRule[]): string {
    if (!text || !rules.length) return text;
    const usable = rules.filter(r => String(r.tags || "").trim() && propWordList(r).length);
    // Character-specific props first, so they win over a general one.
    const ordered = [
        ...usable.filter(r => (r.who || "").trim() && propWhoMatches(r.who || "", whoText)),
        ...usable.filter(r => !(r.who || "").trim()),
    ];
    const slots: string[] = [];
    const kept: string[] = [];
    let out = text;
    for (const r of ordered) {
        const tags = String(r.tags).trim().replace(/[\s,]+$/, "");
        const firstTag = tags.split(",")[0].trim().toLowerCase();
        // Already applied: its Never tags still go into the negative (8.71.0).
        // 9.1.11: the whole tag, not a part of a word ("cup" in "cupcake"). When the first tag is the
        // prop word itself ("guitar, red body"), only the full list shows that it was applied.
        const _have = out.toLowerCase().split(/[,\n\u2997\u2998\u27ec\u27ed\u27e9]/).map(t => t.trim()).filter(Boolean);
        const _tagList = tags.toLowerCase().split(",").map(t => t.trim()).filter(Boolean);
        const _firstIsWord = propWordList(r).some(w => w.toLowerCase() === firstTag);
        if (firstTag && (_firstIsWord ? _tagList : [firstTag]).every(t => _have.indexOf(t) >= 0) && !(_firstIsWord && _tagList.length < 2)) { fired.push(r); continue; }
        const re = propRegex(r);
        let hit = false;
        out = out.replace(re, (m: string, pre: string, _w: string, off: number, whole: string) => {
            if (hit) return pre + "\u0003";   // a repeat mention: its whole tag is removed below
            hit = true;
            slots.push(tags);
            return pre + "\u0001" + (slots.length - 1) + "\u0001";
        });
        if (hit) fired.push(r);
    }
    if (!slots.length) return text;
    out = out.replace(/[^,\n\u2997\u27ec\u27e9\u0001\u0003]{0,30}\u0003[^,\n\u2998\u27ed\u0001]{0,30}/g, "").replace(/\u0003/g, "");
    // A held prop's tags ("holding ...") replace the whole short tag they were in
    // ("dragging vape"), so no stray verb is left in front. Other props keep it
    // ("playing guitar" stays "playing black electric guitar").
    // 8.71.0: only the verb that does the holding goes ("dragging", "puffing on"),
    // not everything before the word: "leaning against wall and vaping" keeps
    // its pose, and a weight wrapper ("1.2::") survives.
    out = out.replace(/\b(?:holding|holds|hold|dragging|drags|drag|smoking|smokes|puffing(?:\s+on)?|puffs(?:\s+on)?|using|uses|taking a drag from|takes a drag from|hitting|hits|playing|plays)\s+(?:(?:her|his|their|my|your|a|an|the)\s+)?(?=\u0001(\d+)\u0001)/gi, (m: string, i: string) => /^hold/i.test(slots[+i] || "") ? "" : m);
    out = out.replace(/\b(?:(?:her|his|their|my|your|a|an|the)\s+)+(?=\u0001)/gi, "");
    out = out.replace(/\b(?:holding|holds|hold)\s+(?=\u0001(\d+)\u0001)/gi, (m, i) => /^hold/i.test(slots[+i] || "") ? "" : m);
    out = out.replace(/\u0001(\d+)\u0001/g, (_m, i) => slots[+i] || "");
    out = out.replace(/\u0002(\d+)\u0002/g, (_m, i) => kept[+i] || "");
    return out.replace(/,\s*,/g, ",").replace(/,\s*(?=$|\n|[\u27ed\u2998\]])/g, "").replace(/[ \t]{2,}/g, " ");
}
function addPropNegatives(neg: string, fired: PropRule[]): string {
    let out = neg || "";
    for (const r of fired) {
        const have = out.toLowerCase();
        const extra = String(r.never || "").split(",").map(t => t.trim()).filter(t => t && !have.includes(t.toLowerCase()));
        if (extra.length) out = out.trim() ? out.replace(/[\s,]+$/, "") + ", " + extra.join(", ") : extra.join(", ");
    }
    return out;
}

async function openPropsModal(): Promise<void> {
    const prefs0 = await getPrefs();
    const draft: PropRule[] = (Array.isArray(prefs0.imageProps) ? prefs0.imageProps : []).map(r => ({ ...r }));
    let handle: any = null;
    const reopen = async () => { try { await handle?.close(); } catch {} await open(); };
    const small = { fontSize: "0.75em", opacity: "0.7", margin: "6px 0 2px" };
    const field = (label: string, val: string, ph: string, set: (v: string) => void) => [
        api.v1.ui.part.text({ text: label, style: small }),
        api.v1.ui.part.textInput({ initialValue: val, placeholder: ph, onChange: (v: string) => set(v), style: { width: "100%" } }),
    ];
    const open = async () => {
        const blocks: any[] = [];
        draft.forEach((r, i) => {
            blocks.push(api.v1.ui.part.column({ style: { border: "1px solid rgba(128,128,128,0.35)", borderRadius: "8px", padding: "8px", margin: "6px 0" }, content: [
                ...field("Words that mean it (comma separated)", r.words || "", "guitar, electric guitar", v => { r.words = v; }),
                ...field("Tags to use instead, always the same", r.tags || "", "black electric guitar, white pickguard", v => { r.tags = v; }),
                ...field("Never tags (go into the negative)", r.never || "", "acoustic guitar, ukulele", v => { r.never = v; }),
                ...field("Only for (a character's name, blank for anyone)", r.who || "", "Alex", v => { r.who = v; }),
                api.v1.ui.part.button({ text: "Remove", style: { margin: "6px 0 0", fontSize: "0.8em", padding: "4px 10px" }, callback: async () => { draft.splice(i, 1); await reopen(); } }),
            ] }));
        });
        handle = await navModalOpen({
            title: "Props", size: "small",
            content: [
                api.v1.ui.part.text({ text: "Objects the image model draws differently every time. Whenever one of the words shows up in a photo prompt (texts, Camera, snapshots, Lustron, Bloomr), it is swapped for the same tags every time, and the Never tags keep the wrong object out. A prop with a name only applies to that character, and beats a general one.", style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 4px" } }),
                ...blocks,
                api.v1.ui.part.row({ style: { gap: "8px", margin: "6px 0 0" }, content: [
                    api.v1.ui.part.button({ text: "+ Add prop", style: { flex: "1", padding: "6px" }, callback: async () => { draft.push({ words: "", tags: "", never: "", who: "" }); await reopen(); } }),
                    api.v1.ui.part.button({ text: "+ Guitar example", style: { flex: "1", padding: "6px" }, callback: async () => { draft.push({ words: "guitar, electric guitar", tags: "black electric guitar, white pickguard", never: "acoustic guitar, ukulele, bass guitar", who: "" }); await reopen(); } }),
                    api.v1.ui.part.button({ text: "+ Vape example", style: { flex: "1", padding: "6px" }, callback: async () => { draft.push({ words: "vape, vapes, vape pen, vaping, e-cig", tags: "holding small disposable vape, palm-sized flat rectangular vape with rounded corners, mint green and lavender gradient vape", never: "cigarette, holding cigarette, smoking, lit cigarette, cigarette in mouth, bottle, perfume bottle, two objects in hand, lighter, cigar, vape pen, cylindrical, stick in mouth, lollipop, straw, oversized object, holding phone, smartphone, text, logo", who: "" }); await reopen(); } }),
                ] }),
                api.v1.ui.part.button({ text: "Save", style: { width: "100%", padding: "8px", fontWeight: "bold", margin: "10px 0 0" }, callback: async () => {
                    const clean = draft.map(r => ({ words: String(r.words || "").trim().slice(0, 400), tags: String(r.tags || "").trim().slice(0, 600), never: String(r.never || "").trim().slice(0, 400), who: String(r.who || "").trim().slice(0, 80) }))
                        .filter(r => r.words && r.tags);
                    await savePrefs({ ...await getPrefs(), imageProps: clean } as any);
                    api.v1.ui.toast(clean.length ? `${clean.length} prop${clean.length === 1 ? "" : "s"} saved. They apply to new photos.` : "Props cleared.", { type: "success" });
                    try { await handle?.close(); } catch {}
                } }),
            ]
        });
    };
    await open();
}

