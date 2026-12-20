// ── Hex: how traits combine ─────────────────────────────────────────────────
//
// 9.1.10. Each trait has its own line, but two traits at their ends together
// read differently from either alone: a big crush on someone looks nothing
// alike in a submissive and a dominant character, and jealousy is a blow-up
// in a volatile one but a quiet sulk in a patient one. These add one line for
// such a pair. Traits in the middle add nothing.
//
// Used by the sheet's crushes (crushBlockFor), the sheet when it stands in for
// the lorebook entry (compileCharacterSheet), and Hex (hexInstructionFor).

type HexTraits = Partial<Record<SheetStatId, number>>;
const _hi = (v: number | undefined) => typeof v === "number" && v >= 8;
const _lo = (v: number | undefined) => typeof v === "number" && v <= 3;

// Their 1-10 traits: the sheet's, moved by a hex when given (frac = how far a
// creeping hex has got). A trait on neither stays out.
function hexTraitsNow(sh: CharacterSheet | null | undefined, h?: HexState | null, frac = 1): HexTraits {
    const t: HexTraits = {};
    for (const id of SHEET_STAT_IDS) {
        const base = sh && typeof (sh.stats as any)[id] === "number" ? (sh.stats as any)[id] as number : null;
        const target = h ? h.dials[id] || 0 : 0;
        const shift = target ? (Math.round(target * frac) || (target > 0 ? 1 : -1)) : 0;
        if (shift) t[id] = hexStatShown(base, shift);
        else if (base !== null) t[id] = base;
    }
    return t;
}

// How a crush of this level shows, given their traits. Each is a sentence.
function crushBlendWords(level: number, t: HexTraits): string[] {
    const out: string[] = [];
    if (level < 3) return out;
    const obsessed = level >= 9;
    // 9.1.10: at 11 (Hex only) dominance decides what they would do for, or to get, them.
    if (level >= 11 && _lo(t.dominance)) out.push("Being submissive, there is nothing they would not do for them, the law included, and they abase themselves completely to be wanted.");
    else if (level >= 11 && _hi(t.dominance)) out.push("Being dominant, they set out to make them theirs, and will scheme, threaten rivals or break the law to do it.");
    // Dominance, from smitten up.
    if (level >= 5 && level < 11 && _lo(t.dominance)) out.push(obsessed
        ? "Being submissive, it comes out as devotion: they want to belong to them, hang on their every word, need their approval and reassurance, and are anxious about displeasing them or being set aside."
        : "Being submissive, it comes out as wanting to please: they look to them, defer to them, light up at praise and worry about disappointing them.");
    // Dominant but timid: the pull is there and they can't act on it, so the
    // confidence line below says it, not the pursuing one.
    const timidDom = _lo(t.confidence) && _hi(t.dominance);
    if (level >= 5 && level < 11 && _hi(t.dominance) && !timidDom) out.push(obsessed
        ? "Being dominant, it comes out as possessiveness: they think of them as theirs, pursue them openly, want to be the one in charge of them, and are "
            // 9.1.12: not jealous when that trait is low, as the jealousy line below says.
            + (_lo(t.jealousy) ? "protective of them." : "jealous and protective of anyone else near them.")
        : "Being dominant, it comes out as pursuit: they make the first move, take the lead with them, and are protective of them.");
    // Confidence, and confidence against dominance.
    if (timidDom) out.push(obsessed
        ? "Dominant but timid, it is a possessive pull they can't act on: they think of them as theirs and want to take charge, but can't work up the nerve, and are frustrated with themselves for it."
        : "They want to take charge with them but can't work up the nerve, and are frustrated with themselves for it.");
    else if (_hi(t.confidence) && _lo(t.dominance)) out.push("They are bratty about it: they tease and push their buttons to get a reaction, hoping they will take charge.");
    else if (_lo(t.confidence)) out.push("They are too shy to say it: they stammer, overthink every text, and never quite get it out.");
    else if (_hi(t.confidence)) out.push("They flirt openly and assume the feeling is mutual.");
    // Jealousy.
    if (_hi(t.jealousy)) out.push(obsessed
        ? "Their jealousy makes it watchful: they want to know where they are, who they are with and who they are texting."
        : "They get jealous when they mention or spend time with someone else.");
    else if (_lo(t.jealousy)) out.push("They are trusting and easygoing about it, and not jealous over them.");
    // Honesty.
    if (_hi(t.honesty)) out.push(_lo(t.confidence) ? "However shy they are, they can't keep it to themselves for long: it keeps slipping out." : "They can't keep it to themselves: it slips out, or they just say it.");
    else if (_lo(t.honesty)) out.push("They hide it behind teasing or act like they don't care.");
    // Warmth.
    if (_lo(t.warmth)) out.push("Their coldness makes it come out sideways: short with them, teasing, almost mean, the way people are with someone they like and can't admit to.");
    return out;
}

// Pairs of traits on their own. changed = the traits a hex moved; with it,
// only pairs that include a changed trait are given.
function traitBlendLines(t: HexTraits, changed?: string[]): string[] {
    const pairs: { a: SheetStatId; b: SheetStatId; line: string | null }[] = [
        { a: "jealousy", b: "temper", line: _hi(t.jealousy) && _hi(t.temper) ? "Jealous and volatile: jealousy turns into blow-ups, with accusations, sharp messages and storming off."
            : _hi(t.jealousy) && _lo(t.temper) ? "Jealous but patient: jealousy simmers quietly. They say it's fine, then let it slip in pointed little comments." : null },
        { a: "confidence", b: "intellect", line: _hi(t.confidence) && _lo(t.intellect) ? "Cocky but dim: confidently wrong, stating nonsense as fact and doubling down when corrected."
            : _lo(t.confidence) && _hi(t.intellect) ? "Brilliant but timid: they know the answer and hesitate to say it, hedge, apologise, and let others take the credit." : null },
        { a: "warmth", b: "honesty", line: _hi(t.warmth) && _lo(t.honesty) ? "Warm but dishonest: kind white lies, saying what people want to hear to spare their feelings."
            : _lo(t.warmth) && _hi(t.honesty) ? "Cold and honest: brutally blunt, saying exactly what they think with no cushioning." : null },
        { a: "dominance", b: "temper", line: _hi(t.dominance) && _hi(t.temper) ? "Dominant and volatile: domineering and bossy, giving orders and snapping when they aren't followed."
            : _hi(t.dominance) && _lo(t.temper) ? "Dominant and patient: calm, quiet authority. They never raise their voice and don't need to." : null }
    ];
    return pairs.filter(p => p.line && (!changed || changed.indexOf(p.a) !== -1 || changed.indexOf(p.b) !== -1)).map(p => p.line as string);
}

// Drink pushes the rest further. drunk = the hex's Drunk dial (0-10).
function drunkBlendLine(drunk: number, t: HexTraits, hasCrush: boolean): string {
    if (drunk < 5) return "";
    const bits: string[] = [];
    if (hasCrush) bits.push("a crush slips out");
    if (typeof t.temper === "number" && t.temper >= 6) bits.push("their temper gets shorter");
    if (_lo(t.honesty)) bits.push("their lies get sloppy and easy to catch");
    else bits.push("they say more than they mean to");
    if (_lo(t.confidence)) bits.push("their shyness loosens");
    return `Drink pushes all of this further: ${bits.join(", ")}. Whatever they feel shows more openly than it would sober.`;
}
