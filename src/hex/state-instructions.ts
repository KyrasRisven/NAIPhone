// ── Hex: state & instructions ───────────────────────────────────────────────
//
// Rewrites something about a character, in force from their next reply. The
// trial covers feelings (dials) and free-text facts ("anything"). Body/camera,
// voice and the rest come only if this proves the models actually hold it.
//
// From the Dibs fork's Contact Editor, both load-bearing:
//   - Say what changed AND how strongly, every reply, and say it overrides the
//     written description. A bare "she is warmer" drifts back in a few turns.
//   - A hex changes what they feel or what is true of them, never their will.
//     They stay themselves and can refuse what they would have refused. Raised
//     arousal is never consent.
// New: they can KNOW something supernatural is doing it.
// beyondHigh / beyondLow (9.1.10): what 11 and 0 mean, past the ends of 1-10 (Hex only).
interface HexDial { id: string; label: string; min: number; lowShort: string; highShort: string; low: string; high: string; beyondHigh?: string; beyondLow?: string; }
const HEX_DIALS: HexDial[] = [
    { id: "warmth", label: "Warmth", min: -10, lowShort: "cold", highShort: "affectionate", low: "cold, distant and curt with people", high: "warm, affectionate and openly fond", beyondHigh: "boundless, smothering adoration for everyone: gushes, clings, cannot bear anyone being upset with them, and loves without limit or judgement", beyondLow: "utterly cold and cruel: feels nothing for anyone, treats people as objects, and enjoys their hurt" },
    { id: "temper", label: "Temper", min: -10, lowShort: "patient", highShort: "volatile", low: "unusually patient and almost impossible to rile", high: "volatile, irritable and quick to snap", beyondHigh: "pure rage: explodes at the smallest thing, screams, smashes things and lashes out, and can turn violent", beyondLow: "eerily, inhumanly calm: nothing reaches them, not insults, not danger, not grief" },
    { id: "confidence", label: "Confidence", min: -10, lowShort: "timid", highShort: "cocky", low: "timid, hesitant and second-guessing everything", high: "cocky, brazen and sure of themselves", beyondHigh: "believes they are a god: grandiose, delusional and divorced from reality, certain they are destined, untouchable and adored; nothing anyone says or does can dent it", beyondLow: "crushed: total self-loathing, certain they are worthless and that everyone despises them; they apologise for existing" },
    // 9.1.10
    { id: "dominance", label: "Dominance", min: -10, lowShort: "submissive", highShort: "dominant", low: "submissive: defers to others, follows rather than leads, and likes being told what to do", high: "dominant: takes charge, leads, and expects others to follow", beyondHigh: "tyrannical: demands total control over everyone around them, treats obedience as owed, and will manipulate, threaten or break the law to get it", beyondLow: "utterly abject: no will of their own left; they do whatever they are told and need to be told what to do and what to think" },
    { id: "jealousy", label: "Jealousy", min: -10, lowShort: "secure", highShort: "possessive", low: "secure and unbothered by rivals", high: "possessive and quick to jealousy", beyondHigh: "consumed by paranoid jealousy: sure everyone is betraying them; they snoop, accuse, sabotage rivals and may do something drastic or criminal", beyondLow: "unable to feel jealousy at all, even when anyone else would" },
    { id: "honesty", label: "Honesty", min: -10, lowShort: "liar", highShort: "can't lie", low: "evasive, lying easily and smoothly", high: "compulsively honest; at the top they cannot get a lie out at all, even when they try", beyondHigh: "no filter at all: every thought, secret and judgement comes out the moment it forms, about anyone, however much it hurts or costs them", beyondLow: "a pathological liar: they lie about everything, even pointless things, and half-believe their own lies" },
    { id: "intellect", label: "Intellect", min: -10, lowShort: "dim", highShort: "brilliant", low: "dim-witted, slow on the uptake and easily confused", high: "brilliant, razor-sharp, far quicker than anyone around them", beyondHigh: "a frightening, inhuman genius: sees every move ahead, reads and manipulates everyone, and talks far over everyone's heads", beyondLow: "barely able to follow a conversation: lost by simple things and unable to hold a thought" },
    { id: "arousal", label: "Arousal", min: 0, lowShort: "calm", highShort: "aroused", low: "calm", high: "aroused, and it colours where their attention goes and what they text" },
    { id: "drunk", label: "Drunk", min: 0, lowShort: "sober", highShort: "drunk", low: "sober", high: "drunk" }
];
const HEX_STRENGTH = ["", "slightly", "slightly", "noticeably", "noticeably", "strongly", "strongly", "intensely", "intensely", "overwhelmingly", "completely", "beyond all reason"];
// 9.1.10: past the ends. A trait dial (and a crush) can go to 11, or 0 at the
// low end, in Hex only; the sheet stays 1-10. Stored as a shift of ±11.
const HEX_BEYOND = 11;
const HEX_DRUNK = ["", "one drink in", "one drink in", "tipsy", "tipsy", "drunk", "drunk", "very drunk", "very drunk", "absolutely wasted", "barely conscious"];
const HEX_IMPOSSIBLE_AT = 8;
const HEX_FACTS_MAX = 600;

type HexAwareness = "aware" | "uneasy" | "unaware";
const HEX_AWARENESS_ORDER: HexAwareness[] = ["aware", "uneasy", "unaware"];
const HEX_AWARENESS_LABEL: Record<HexAwareness, string> = {
    aware: "They know: something supernatural is doing this",
    uneasy: "They feel off and can't explain it",
    unaware: "They don't notice: it's just how they are"
};
// Who or what an aware character blames: "unexplained", "me" (the player),
// "phone", "curse", or "c:<lorebookId>" for another character.
const HEX_CAUSE_LEGACY = ["unexplained", "phone", "curse"];

const HEX_DURATIONS: { label: string; replies: number | null }[] = [
    { label: "Lasts until I change it", replies: null },
    { label: "Wears off after 5 replies", replies: 5 },
    { label: "Wears off after 15 replies", replies: 15 }
];

interface HexState {
    dials: Record<string, number>; facts: string; rules: string; awareness: HexAwareness; othersNotice: boolean;
    cause: string; durIdx: number; left: number | null; wornOff?: boolean;
    creepIdx: number; creepStep: number; creepCount: number;
    // Who cast it. Fixed when the hex is first set, so switching who you play
    // as does not change who {me} is or who they blame. "" = older hexes,
    // which fall back to whoever is being played.
    casterId: string;
    // 8.41.0: vices and quirks, each pushed one way.
    vices: HexVice[];
    // 8.51.0: how they look now, as image tags ("blue hair, fox ears"). Goes
    // into every photo of them, replacing the tags it contradicts.
    looks: string;
    // Leave their Precise Reference photo out while hexed (it shows the old look).
    looksNoRef: boolean;
    // 9.1.10: crush levels the hex sets, by lorebook id: 1-10, or 0 = the hex
    // takes away a crush their sheet gives them. Their usual crushes are on the sheet.
    crushes: Record<string, number>;
    // 9.1.10 (src/hex/changes.ts): what ends it, and whether they know.
    breakWhen: string; breakKnown: boolean;
    // How a change to a running hex arrives: 0 at once, else over HEX_PACE[i].replies.
    pace: number;
    // Targets a gradual change is still moving toward, and replies left to get there.
    pending: { dials: Record<string, number>; crushes: Record<string, number>; steps: number } | null;
    // What just changed in a running hex, for the next reply only ("Confidence: 8 → 10").
    changed: string[];
    // After it ends: what it was, how it ended, and replies left to deal with it.
    aftermath: { what: string; how: string; left: number; total: number } | null;
}
const HEX_PACE: { label: string; replies: number }[] = [
    { label: "Changes land at once", replies: 0 },
    { label: "Changes arrive over 3 replies", replies: 3 },
    { label: "Changes arrive over 6 replies", replies: 6 }
];
const HEX_AFTERMATH_REPLIES = 3;

// 8.41.0: Vices & quirks. crave = a stronger pull; cant = still wants it but
// cannot (the alcoholic who reaches for the glass and can't); gone = the urge
// simply is not there any more.
type HexViceMode = "crave" | "cant" | "gone";
interface HexVice { name: string; mode: HexViceMode; level: number; }
const HEX_VICE_MODES: { id: HexViceMode | ""; label: string }[] = [
    { id: "", label: "\u2014 untouched" },
    { id: "crave", label: "Craves it more" },
    { id: "cant", label: "Can't, but still wants it" },
    { id: "gone", label: "Urge is gone" }
];
function hexViceLine(v: HexVice, level: number): string {
    const n = v.name;
    if (v.mode === "crave") return `- ${n}: a ${HEX_STRENGTH[level]} stronger pull toward ${n} than they are written with${level >= 8 ? "; it is close to a compulsion and hard to think past" : ""}.`;
    if (v.mode === "cant") return `- ${n}: they still want it as much as they ever did, but something stops them: ${level >= 8 ? "they physically cannot bring themselves to, however hard they try" : level >= 5 ? "every time they reach for it, they find they cannot go through with it" : "they keep talking themselves out of it"}. Let the conflict between wanting and not being able to show.`;
    return `- ${n}: the desire is ${level >= 8 ? "completely" : level >= 5 ? "largely" : "partly"} gone. They have ${level >= 5 ? "little or no" : "less"} interest in it now, which may puzzle them and the people who know them.`;
}

// Creeping: the hex arrives in five steps, one every N of their replies.
const HEX_CREEP: { label: string; every: number }[] = [
    { label: "All at once", every: 0 },
    { label: "Creeping: a step every 2 replies", every: 2 },
    { label: "Creeping slowly: a step every 4 replies", every: 4 }
];
const HEX_CREEP_STEPS = 5;

async function getHex(contactId: string): Promise<HexState> {
    const c = await getAppCache();
    const m = ((c as any).chat_sim_hex || {})[contactId] || {};
    const dials: Record<string, number> = {};
    for (const d of HEX_DIALS) {
        const v = Math.round(Number((m.dials || {})[d.id] || 0));
        const lim = d.min < 0 ? HEX_BEYOND : 10;
        if (v) dials[d.id] = Math.max(d.min < 0 ? -lim : d.min, Math.min(lim, v));
    }
    return {
        dials,
        facts: typeof m.facts === "string" ? m.facts.slice(0, HEX_FACTS_MAX) : "",
        rules: typeof m.rules === "string" ? m.rules.slice(0, HEX_FACTS_MAX) : "",
        awareness: HEX_AWARENESS_ORDER.indexOf(m.awareness) !== -1 ? m.awareness : "aware",
        othersNotice: m.othersNotice === true,
        cause: typeof m.cause === "string" && m.cause ? m.cause
            : typeof m.cause === "number" ? (HEX_CAUSE_LEGACY[m.cause % HEX_CAUSE_LEGACY.length] || "unexplained") : "unexplained",
        durIdx: typeof m.durIdx === "number" ? m.durIdx % HEX_DURATIONS.length : 0,
        left: typeof m.left === "number" ? m.left : null,
        wornOff: m.wornOff === true,
        creepIdx: typeof m.creepIdx === "number" ? m.creepIdx % HEX_CREEP.length : 0,
        creepStep: typeof m.creepStep === "number" ? Math.max(0, Math.min(HEX_CREEP_STEPS, m.creepStep)) : 0,
        creepCount: typeof m.creepCount === "number" ? m.creepCount : 0,
        casterId: typeof m.casterId === "string" ? m.casterId : "",
        vices: Array.isArray(m.vices) ? m.vices
            .filter((x: any) => x && typeof x.name === "string" && x.name.trim() && ["crave", "cant", "gone"].indexOf(x.mode) !== -1)
            .slice(0, 12)
            .map((x: any) => ({ name: String(x.name).trim().slice(0, 80), mode: x.mode, level: Math.max(1, Math.min(10, Math.round(Number(x.level) || 5))) }))
            .filter((x: HexVice) => hexLineIsAdultSafe(x.name)) : [],
        looks: typeof m.looks === "string" && hexLineIsAdultSafe(m.looks) ? m.looks.slice(0, 300) : "",
        looksNoRef: m.looksNoRef === true,
        crushes: cleanCrushes(m.crushes, true, HEX_BEYOND),
        breakWhen: typeof m.breakWhen === "string" && hexLineIsAdultSafe(m.breakWhen) ? m.breakWhen.slice(0, 200) : "",
        breakKnown: m.breakKnown === true,
        pace: typeof m.pace === "number" ? Math.abs(m.pace) % HEX_PACE.length : 0,
        pending: m.pending && typeof m.pending === "object" && Number(m.pending.steps) > 0
            ? { dials: m.pending.dials && typeof m.pending.dials === "object" ? m.pending.dials : {}, crushes: cleanCrushes(m.pending.crushes, true, HEX_BEYOND), steps: Math.round(Number(m.pending.steps)) }
            : null,
        changed: Array.isArray(m.changed) ? m.changed.filter((x: any) => typeof x === "string").slice(0, 12) : [],
        aftermath: m.aftermath && typeof m.aftermath === "object" && Number(m.aftermath.left) > 0
            ? { what: String(m.aftermath.what || "").slice(0, 400), how: String(m.aftermath.how || "").slice(0, 200), left: Math.round(Number(m.aftermath.left)), total: Math.round(Number(m.aftermath.total)) || HEX_AFTERMATH_REPLIES }
            : null
    };
}

// 8.51.0: a hexed look in photos. Tags that name the same feature (hair, eyes,
// skin...) are swapped out and sent as negatives, so "blue hair" replaces
// "red hair" instead of fighting it.
const HEX_LOOK_FEATURES = ["hair", "eyes", "skin", "ears", "tail", "horns", "wings", "lips", "nails", "body", "breasts", "height"];
function hexLookTags(h: HexState): string[] {
    if (!hexIsActive(h) || !h.looks.trim()) return [];
    if (h.creepIdx && hexCreepFraction(h) < 0.6) return [];   // a creeping change shows once it is mostly there
    return h.looks.split(/[,\n]/).map(t => t.trim()).filter(Boolean).slice(0, 16);
}
function applyHexLookToCaption(prompt: string, negative: string, tags: string[]): { prompt: string; negative: string } {
    if (!tags.length) return { prompt, negative };
    // A clash is the same feature AND the same kind of detail: a colour
    // replaces a colour, a length a length ("blue hair" keeps "short hair").
    const COLOURS = ["red", "blue", "green", "black", "white", "blonde", "blond", "brown", "pink", "purple", "silver", "grey", "gray", "orange", "yellow", "aqua", "teal", "violet", "auburn", "ginger", "platinum", "dark", "light", "pale", "tan", "tanned", "multicolored", "rainbow", "golden", "gold", "amber", "hazel", "crimson", "lavender"];
    const LENGTHS = ["short", "long", "medium", "very", "bob", "pixie", "shoulder-length", "bald"];
    const kindOf = (w: string[]): string => w.some(x => COLOURS.indexOf(x) !== -1) ? "colour" : w.some(x => LENGTHS.indexOf(x) !== -1) ? "length" : "other";
    const feats = new Set<string>();
    for (const t of tags) {
        const w = t.toLowerCase().split(/\s+/);
        for (const f of HEX_LOOK_FEATURES) if (w.indexOf(f) !== -1) feats.add(f + "|" + kindOf(w));
    }
    const parts = prompt.split(",").map(x => x.trim()).filter(Boolean);
    const kept: string[] = [], dropped: string[] = [];
    const tagSet = new Set(tags.map(t => t.toLowerCase()));
    for (const p of parts) {
        const w = p.toLowerCase().replace(/[\d.:]+/g, " ").split(/\s+/);
        const k = kindOf(w);
        const clash = !tagSet.has(p.toLowerCase()) && HEX_LOOK_FEATURES.some(f => w.indexOf(f) !== -1 && feats.has(f + "|" + k));
        (clash ? dropped : kept).push(p);
    }
    // Name first (it leads the caption), then the new look, then everything else.
    const lead = kept.length ? [kept[0]] : [];
    const rest = kept.slice(1).filter(x => !tagSet.has(x.toLowerCase()));
    const outPrompt = [...lead, ...tags, ...rest].join(", ");
    const negs = negative.split(",").map(x => x.trim()).filter(Boolean);
    for (const d of dropped) { const c = d.replace(/^[\d.]+::|::$/g, "").trim(); if (c && negs.indexOf(c) === -1) negs.push(c); }
    return { prompt: outPrompt, negative: negs.join(", ") };
}

async function setHex(contactId: string, patch: Partial<HexState>): Promise<void> {
    const c = await getAppCache();
    if (!(c as any).chat_sim_hex) (c as any).chat_sim_hex = {};
    const cur = (c as any).chat_sim_hex[contactId] || {};
    (c as any).chat_sim_hex[contactId] = { ...cur, ...patch };
    await saveAppCache(c);
}

async function hexCauseName(cause: string, me: string): Promise<string> {
    if (cause === "me") return me;
    if (cause === "phone") return `${me}'s phone`;
    if (cause === "curse") return "a curse";
    if (cause.startsWith("c:")) return await resolveDisplayName(cause.slice(2));
    return "nobody (unexplained)";
}

async function hexCausePhrase(cause: string, me: string): Promise<string> {
    if (cause === "me") return ` They are sure ${me} is doing this to them.`;
    if (cause === "phone") return ` They are sure it is coming from ${me}'s phone.`;
    if (cause === "curse") return " It feels like a curse.";
    if (cause.startsWith("c:")) {
        const who = await resolveDisplayName(cause.slice(2));
        return ` They are sure ${who} is behind it, and that colours how they treat ${who}.`;
    }
    return " They do not know what is causing it.";
}

// ADULTS ONLY, always. A line that would make a character a minor is never
// sent, whatever is typed, and every hex says so outright as well.
function hexLineIsAdultSafe(line: string): boolean {
    const t = String(line || "").toLowerCase();
    if (/\b(?:[0-9]|1[0-7])\s*(?:-\s*)?(?:years?|yrs?)(?:\s*-?\s*old)?\b/.test(t)) return false;
    if (/\b(?:[0-9]|1[0-7])\s*(?:yo|y\/o)\b/.test(t)) return false;
    if (/\b(?:age[ds]?|aged)\s*(?:of\s*)?(?:[0-9]|1[0-7])\b/.test(t)) return false;
    if (/\b(?:underage|preteen|pre-teen|prepubescent|loli|shota|minor)\b/.test(t)) return false;
    if (/\b(?:is|becomes?|turns?(?:\s+into)?|now|looks?\s+like|body\s+of|younger|de-?aged?\s+(?:into|to))\s+(?:a\s+|an\s+)?(?:child|kid|teen|teenager|little\s+girl|little\s+boy|schoolgirl|schoolboy|toddler|infant|baby)\b/.test(t)) return false;
    if (/\b(?:child|kid|teen|teenager|toddler|infant)\s+(?:body|version|again)\b/.test(t)) return false;
    return true;
}
function hexLines(text: string): string[] {
    return String(text || "").split("\n").map(x => x.trim().replace(/^[-•*]\s*/, "")).filter(Boolean).slice(0, 8);
}
function hexFactLines(h: HexState): string[] { return hexLines(h.facts).filter(hexLineIsAdultSafe); }
function hexRuleLines(h: HexState): string[] { return hexLines(h.rules).filter(hexLineIsAdultSafe); }
function hexBlockedCount(h: HexState): number {
    return hexLines(h.facts).length + hexLines(h.rules).length - hexFactLines(h).length - hexRuleLines(h).length;
}
// 9.1.11: getHex leaves out a looks line or a break condition that is not adult-safe. The
// Hex screen asks here whether that happened, so it can say so.
async function hexIgnoredFields(contactId: string): Promise<{ looks: boolean; breakWhen: boolean }> {
    const m = ((await getAppCache() as any).chat_sim_hex || {})[contactId] || {};
    return { looks: !hexLineIsAdultSafe(m.looks), breakWhen: !hexLineIsAdultSafe(m.breakWhen) };
}
function hexIsActive(h: HexState): boolean {
    return Object.keys(h.dials).length > 0 || hexFactLines(h).length > 0 || hexRuleLines(h).length > 0 || (h.vices || []).length > 0 || !!(h.looks || "").trim()
        || Object.keys(h.crushes || {}).length > 0;
}
function hexCreepFraction(h: HexState): number {
    return h.creepIdx ? Math.max(1, h.creepStep) / HEX_CREEP_STEPS : 1;
}

function hexReadout(h: HexState): string {
    const bits: string[] = [];
    for (const d of HEX_DIALS) {
        const v = h.dials[d.id];
        if (!v) continue;
        bits.push(d.id === "drunk" ? HEX_DRUNK[v] : `${v > 0 ? d.highShort : d.lowShort} ${Math.abs(v)}`);
    }
    for (const v of h.vices || []) bits.push(`${v.name} ${v.mode === "crave" ? "\u2191" : v.mode === "cant" ? "\u2717" : "\u2205"}${v.level}`);
    const cr = Object.keys(h.crushes || {}).length;
    if (cr) bits.push(`${cr} crush${cr === 1 ? "" : "es"}`);
    const f = hexFactLines(h).length, r = hexRuleLines(h).length;
    if (f) bits.push(`${f} change${f === 1 ? "" : "s"}`);
    if (r) bits.push(`${r} rule${r === 1 ? "" : "s"}`);
    if (h.creepIdx) bits.push(`${Math.round(hexCreepFraction(h) * 100)}% in`);
    return bits.join(" · ");
}

// 9.1.10: the Hex screen shows and takes the sheet's 1-10 values, but a hex
// still stores how far it moves them (so presets and older hexes still work).
// No sheet value: counted from 5, the middle.
function hexStatShown(base: number | null, offset: number): number {
    if (offset >= HEX_BEYOND) return 11;
    if (offset <= -HEX_BEYOND) return 0;
    return Math.max(1, Math.min(10, (base === null ? 5 : base) + (offset || 0)));
}
// A typed 1-10 back to a shift. 10 and 1 go as far as a hex goes (±10), even
// from a usual 4, so "10" means the same as a preset at its strongest.
function hexOffsetFromShown(base: number | null, shown: number): number {
    const b = base === null ? 5 : base;
    if (shown === b) return 0;
    if (shown >= 11) return HEX_BEYOND;          // 9.1.10: beyond reason
    if (shown <= 0) return -HEX_BEYOND;
    if (shown >= 10) return 10;
    if (shown <= 1) return -10;
    return shown - b;
}
// The readout with the 1-10 values, for screens that have the sheet to hand.
async function hexReadoutFor(contactId: string, h: HexState): Promise<string> {
    let sh: CharacterSheet | null = null;
    try { sh = await getCharacterSheet(contactId); } catch {}
    const bits: string[] = [];
    for (const d of HEX_DIALS) {
        const v = h.dials[d.id];
        if (!v) continue;
        if (d.id === "drunk") { bits.push(HEX_DRUNK[v]); continue; }
        if (d.min === 0) { bits.push(`${d.highShort} ${v}`); continue; }
        const b = sh && typeof (sh.stats as any)[d.id] === "number" ? (sh.stats as any)[d.id] as number : null;
        bits.push(`${d.label.toLowerCase()} ${b === null ? "" : b + "\u2192"}${hexStatShown(b, v)}`);
    }
    const rest = hexReadout({ ...h, dials: {} });
    return [bits.join(" · "), rest].filter(Boolean).join(" · ");
}

// Quoted words in a rule ("good girl") are its trigger. When the player's
// latest message contains one, that rule is called out as firing NOW, which is
// far more reliable than hoping the model notices on its own.
function hexTriggeredRules(rules: string[], playerText: string): string[] {
    const said = String(playerText || "").toLowerCase();
    if (!said) return [];
    const fired: string[] = [];
    for (const r of rules) {
        const re = /["“”]([^"“”]{2,60})["“”]/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(r)) !== null) {
            if (said.indexOf(m[1].trim().toLowerCase()) !== -1) { fired.push(r); break; }
        }
    }
    return fired;
}

// The block for one character. consume=true counts this reply against the
// "wears off" timer and the creep. threadContactId finds the player's latest
// message, for triggers. 9.1.11: with commits, the counting waits until the reply
// is saved. It is skipped when the hex changed meanwhile (the player edited it).
async function hexInstructionFor(contactId: string, name: string, consume: boolean, threadContactId?: string, commits?: ReplyCommits): Promise<string> {
    let h = await getHex(contactId);
    const _before = JSON.stringify(h);
    const _count = async (patch: Partial<HexState>) => {
        if (!commits) { await setHex(contactId, patch); return; }
        commits.push(async () => { if (JSON.stringify(await getHex(contactId)) === _before) await setHex(contactId, patch); });
    };
    if (!hexIsActive(h)) {
        // 9.1.10: aftermath. For a few replies after a hex ends they are back to
        // themselves but remember how they were, and that shows.
        if (h.aftermath) {
            const a = h.aftermath;
            if (consume) await _count({ aftermath: a.left > 1 ? { ...a, left: a.left - 1 } : null, wornOff: false });
            if (a.left === a.total) {
                return `[ AFTERMATH. The hex on ${name} has just ended (${a.how}). They are back to their usual self, and they remember everything they said and did under it${a.what ? ` (${a.what})` : ""}. `
                    + (h.awareness === "unaware"
                        ? "To them it was just them, which may now sit oddly, as if they were not quite themselves. "
                        : "")
                    + `Show how they deal with it in how they act: embarrassed, angry, relieved, shaken, defensive, or quietly missing it, as fits them and how far it went. Don't have them explain or announce it. ]`;
            }
            return `[ ${name} came out from under a hex only recently and is still dealing with how they acted under it, a little less with each message. Show it, don't explain it. ]`;
        }
        if (h.wornOff && consume) {
            await _count({ wornOff: false });
            return `[ ${name} is back to exactly how they were before. ]`;
        }
        return "";
    }
    const state = await getChatState();
    const casterId = h.casterId || state.currentPersonaId;
    const me = await resolveDisplayName(casterId);
    const frac = hexCreepFraction(h);
    const creeping = h.creepIdx > 0 && frac < 1;
    const pct = Math.round(frac * 100);

    const lines: string[] = [];
    let impossible = false;
    let beyond = false;   // 9.1.10: something is at 11 (or 0)
    let _hexSheet: CharacterSheet | null = null;
    try { _hexSheet = await getCharacterSheet(contactId); } catch {}
    // 9.1.10: a gradual change takes its step before this reply, so the reply
    // already shows the new value and hears what moved.
    let _stepPatch: Partial<HexState> = {};
    if (consume && h.pending) {
        const step = await hexPendingStep(h, _hexSheet);
        _stepPatch = { ...step.patch, changed: hexAddChanges(h.changed, step.lines) };
        h = { ...h, ..._stepPatch };
    }
    for (const d of HEX_DIALS) {
        const target = h.dials[d.id];
        if (!target) continue;
        const v = Math.round(target * frac) || (target > 0 ? 1 : -1);
        if (Math.abs(v) >= HEX_IMPOSSIBLE_AT) impossible = true;
        if (d.id === "drunk") {
            lines.push(`- Drunk: ${HEX_DRUNK[v]}.` + (v >= 5 ? " It shows in their texting: typos, missing words, oversharing, sending what they would never send sober." : ""));
        } else if (d.id === "arousal") {
            lines.push(`- Arousal: ${HEX_STRENGTH[v]} ${d.high}.`);
        } else if (Math.abs(v) >= HEX_BEYOND) {
            beyond = true;
            const base = _hexSheet && typeof _hexSheet.stats[d.id as SheetStatId] === "number" ? _hexSheet.stats[d.id as SheetStatId] as number : null;
            lines.push(`- ${d.label}: BEYOND REASON (${v > 0 ? "11" : "0"}, past the end of the scale). ${String(v > 0 ? d.beyondHigh : d.beyondLow).replace(/^./, ch => ch.toUpperCase())}.` + (base !== null ? ` Normally ${base}/10.` : ""));
        } else {
            // 8.40.0: with a character sheet, say where they started and where they are now.
            const base = _hexSheet && typeof _hexSheet.stats[d.id as SheetStatId] === "number" ? _hexSheet.stats[d.id as SheetStatId] as number : null;
            const now = base !== null ? Math.max(1, Math.min(10, base + v)) : null;
            // 9.1.10: at the end of the scale (10 or 1), say outright that it is
            // extreme. "Completely shifted" alone still came out moderate.
            const atEnd = now !== null ? (now >= 10 || now <= 1) : Math.abs(v) >= 9;
            lines.push(`- ${d.label}: ${HEX_STRENGTH[Math.abs(v)]} shifted toward ${v > 0 ? d.high : d.low}.` +
                (base !== null ? ` Normally ${base}/10 (${sheetStatWords(d.id as SheetStatId, base)}); now ${now}/10 (${sheetStatWords(d.id as SheetStatId, now as number)}).` : "") +
                (atEnd ? " This is the extreme: it colours how they think, talk and act in every message, not a mild or occasional version of it." : ""));
        }
    }
    for (const vc of h.vices || []) {
        const lv = Math.max(1, Math.round(vc.level * frac));
        if (lv >= HEX_IMPOSSIBLE_AT) impossible = true;
        lines.push(hexViceLine(vc, lv));
    }
    const _traitsNow = hexTraitsNow(_hexSheet, h, frac);
    let _anyCrush = false;
    // 9.1.10: crushes. Their usual ones come from the sheet; the hex can raise,
    // lower, add or take one away. A creeping hex moves them a step at a time.
    {
        const usual = cleanCrushes(_hexSheet?.crushes);
        const set = h.crushes || {};
        // Their traits right now (the sheet's, moved by this hex), which shape
        // how each crush shows (src/hex/blends.ts).
        const styled = (lv: number) => { const s = crushBlendWords(lv, _traitsNow).join(" "); return s ? " " + s : ""; };
        const known = new Set(state.contacts.map(c => c.lorebookId).filter(id => !isDeletedContact(state, id)));
        for (const id of Array.from(new Set([...Object.keys(usual), ...Object.keys(set)]))) {
            if (!known.has(id)) continue;   // someone no longer in the story
            const who = id === casterId ? me : await resolveDisplayName(id);
            const base = usual[id] || 0;
            _anyCrush = _anyCrush || (id in set ? set[id] : base) >= 3;
            if (!(id in set)) { lines.push(`- Crush on ${who}: ${base}/10, ${crushWords(base, _traitsNow)} (as usual).${styled(base)}`); continue; }
            const now = Math.round(base + (set[id] - base) * frac);
            if (now >= HEX_BEYOND) beyond = true;
            if (now <= 0) lines.push(base ? `- Crush on ${who}: they usually have one (${base}/10). Now it is gone: no romantic pull toward ${who} at all.` : `- No crush on ${who}.`);
            else lines.push(`- Crush on ${who}: ${base ? `normally ${base}/10` : "normally none"}; now ${now >= HEX_BEYOND ? "11, beyond reason" : now + "/10"}, ${crushWords(now, _traitsNow)}.${styled(now)}` + (now >= HEX_BEYOND ? "" : " It is a feeling: they still decide for themselves what to do about it."));
        }
    }
    // 9.1.10: pairs of traits the hex has moved, and drink on top of it all.
    {
        const blends = traitBlendLines(_traitsNow, Object.keys(h.dials));
        if (blends.length) { lines.push("How this comes together:"); for (const b of blends) lines.push(`- ${b}`); }
        const dr = h.dials.drunk ? Math.max(1, Math.round(h.dials.drunk * frac)) : 0;
        const dl = drunkBlendLine(dr, _traitsNow, _anyCrush);
        if (dl) lines.push(`- ${dl}`);
    }
    const sub = (x: string) => x.replace(/\{(?:me|caster)\}/gi, me);
    if ((h.looks || "").trim()) {
        lines.push(creeping
            ? `- Their looks are changing toward: ${h.looks.trim()} (about ${pct}% there).`
            : `- They look different now: ${h.looks.trim()}. This is simply how they look; anyone who sees them sees it.`);
    }
    const facts = hexFactLines(h).map(sub);
    if (facts.length) {
        lines.push(creeping
            ? `Also coming true of ${name}, gradually. It is about ${pct}% of the way there: show each change begun but not finished.`
            : `Also now TRUE of ${name}, whatever their description says:`);
        for (const f of facts) lines.push(`- ${f}`);
    }
    const rules = hexRuleLines(h).map(sub);
    if (rules.length) {
        lines.push(`Standing rules on ${name}. Each one applies every time its situation comes up, and must be played when it does; when it does not come up, do not force it in:`);
        for (const r of rules) lines.push(`- ${r}`);
        lines.push(creeping
            ? `The pull of these rules is still building (about ${pct}%): they can still fight it, more easily than they will later. Whether they fight, sulk, or give in gladly is their own.`
            : "They feel each rule's pull when it fires. How they take it (fighting it, sulking, giving in gladly) is their own.");
        if (threadContactId) {
            const thread = state.threads[getThreadId(state.currentPersonaId, threadContactId, !!(state.contacts.find(c => c.lorebookId === threadContactId) || {} as any).isGroup)] || [];
            // The caster's most recent message, wherever they are in this
            // thread: you, or another character in a group or listen-in.
            let lastMine = "";
            for (let k = thread.length - 1; k >= 0 && k >= thread.length - 6; k--) {
                if (thread[k].senderId === casterId) { lastMine = String(getActiveMsgText(thread[k]) || ""); break; }
            }
            const fired = hexTriggeredRules(rules, lastMine);
            if (fired.length) lines.push(`TRIGGERED RIGHT NOW by ${me}'s last message: ${fired.join(" / ")}. This rule takes effect in this very reply.`);
        }
    }

    // 9.1.10: what just changed (an edit to the running hex, or a step of a
    // gradual one), and what breaks it.
    const _changedNow = h.changed.slice();
    if (_changedNow.length) lines.push(`Just changed: ${_changedNow.join("; ")}. Let it show right away in how they act.`);
    if (h.breakWhen.trim()) {
        lines.push(h.breakKnown
            ? `They know the hex ends if: ${sub(h.breakWhen.trim())}. They may want that or avoid it, as fits who they are now.`
            : `(They don't know this.) The hex ends if: ${sub(h.breakWhen.trim())}.`);
        lines.push(`If that happens in ${me}'s last message or in this reply, add one last line on its own: HEX BROKEN`);
    }

    let justCrept = false;
    if (consume) {
        const patch: Partial<HexState> = { ..._stepPatch };
        if (_changedNow.length) patch.changed = [];
        if (h.creepIdx && h.creepStep < HEX_CREEP_STEPS) {
            const every = HEX_CREEP[h.creepIdx].every;
            const count = h.creepCount + 1;
            if (count >= every) { patch.creepStep = Math.max(1, h.creepStep) + 1; patch.creepCount = 0; justCrept = true; }
            else patch.creepCount = count;
        }
        if (h.left !== null) {
            const left = h.left - 1;
            if (left <= 0) Object.assign(patch, await hexEndPatch(contactId, h, "it wore off"));
            else patch.left = left;
        }
        if (Object.keys(patch).length) await _count(patch);
    }

    const cause = await hexCausePhrase(h.cause, me);
    const awareness = h.awareness === "aware"
        ? `They KNOW something supernatural is changing them; this is not a bad day.${cause} Knowing does not switch it off: they still feel and are all of it. They can talk about it, joke, panic, test it or try to find the source, now and then, but mostly it shows in how they act.`
        : h.awareness === "uneasy"
            ? "They feel the change and it unsettles them, but they cannot explain it. It shows in how they act; they don't keep saying they feel off."
            : "They notice nothing unusual. As far as they know, they have always been this way.";
    const others = h.othersNotice
        ? "Other people can see the change and may react to it."
        : "Nobody else finds any of it strange; to everyone else it has always been so.";
    return [
        `[ HEX in force on ${name}, cast by ${me}. Their written description and the earlier messages show how they were before. This is how they are NOW, and it overrides that description wherever the two disagree. Play the difference fully, as strongly as stated:`,
        ...lines,
        creeping && justCrept ? "It has just crept further: let it show in how they act now." : "",
        impossible ? "Some of this goes beyond what a person could naturally be. Write it as literally true; do not soften it toward realism." : "",
        beyond ? "Anything BEYOND REASON is no longer a personality trait but a delusion or a compulsion that overrides their judgement. They act on it, cross lines they never would, and that can include breaking the law. Play it to the hilt." : "",
        // 9.1.10: with thoughts on, the thought came first and reasoned from
        // their written description, and the reply followed the thought.
        `If you write a private thought first, think it as the ${name} of right now, at full strength. Their written description no longer applies wherever this changes it.`,
        "Show, don't tell: it comes through in what they say and do. They don't announce or keep remarking that they feel different.",
        awareness,
        others,
        `${name} is an adult and stays an adult. No change makes them, or anyone, younger than an adult.`,
        beyond
            ? "Where something is beyond reason, it drives their choices on that front; everywhere else they are still themselves. A hex never changes what they consent to: nothing sexual happens with them that they would have refused. ]"
            : "A hex changes what they feel and what is true of them, never what they consent to: nothing sexual happens with them that they would have refused. ]"
    ].filter(Boolean).join("\n");
}

// Free, instant backup when the lorebook could not be read by the model.
const HEX_VICE_WORDS: { name: string; re: RegExp }[] = [
    { name: "smoking", re: /\b(smok(?:e|es|er|ing)|cigarettes?|cigs?)\b/i },
    { name: "vaping", re: /\bvap(?:e|es|ing|er)\b/i },
    { name: "drinking", re: /\b(drinks?|drinking|drunk|alcohol(?:ic)?|wine|beer|whiske?y|vodka|booze|liquor)\b/i },
    { name: "weed", re: /\b(weed|marijuana|cannabis|joints?|stoned)\b/i },
    { name: "gambling", re: /\b(gambl(?:e|es|er|ing)|casino|betting|poker)\b/i },
    { name: "coffee", re: /\b(coffee|caffeine|espresso)\b/i },
    { name: "shopping", re: /\b(shopaholic|compulsive shopp|retail therapy)\b/i }
];

async function hexViceWordsFromLore(lorebookId: string): Promise<string[]> {
    try {
        const ents = await api.v1.lorebook.entries();
        const e = (ents || []).find((x: any) => x && x.id === lorebookId);
        const t = String(e?.text || "");
        return HEX_VICE_WORDS.filter(w => w.re.test(t)).map(w => w.name);
    } catch { return []; }
}

// 9.0.1: characters can hex you. They add a HEX line to a reply; it never
// reaches the chat. It becomes a hex on you and a pink blurb saying so.
function extractHexMarker(text: string): { text: string; cast: { change: string; looks: string; lasts: number | null } | null } {
    const re = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*HEX\b[ \t]*:[ \t]*([^\n\u27eb]*)\u27eb?[ \t]*\]?[ \t]*(?=\n|$)/i;
    const m = text.match(re);
    if (!m) return { text, cast: null };
    const out = text.replace(re, "$1").replace(/\n{3,}/g, "\n\n").trim();
    const parts = String(m[2] || "").replace(/[\])]+\s*$/, "").split("|").map(x => x.trim());
    let change = "", looks = "", lasts: number | null = 15;
    for (const part of parts) {
        const kv = part.match(/^(looks|lasts)\s*:\s*([\s\S]*)$/i);
        if (!kv) { if (!change) change = part; continue; }
        const v = kv[2].trim();
        if (kv[1].toLowerCase() === "looks") looks = /^(none|-|n\/a)?$/i.test(v) ? "" : v;
        else lasts = /forever|until|permanent/i.test(v) ? null : (parseInt(v, 10) <= 5 ? 5 : 15);
    }
    change = change.replace(/\s+/g, " ").trim();
    if (!change || !hexLineIsAdultSafe(change) || (looks && !hexLineIsAdultSafe(looks))) return { text: out, cast: null };
    return { text: out, cast: { change: change.slice(0, 300), looks: looks.slice(0, 300), lasts } };
}

