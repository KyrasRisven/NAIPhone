// ── Contacts: character sheet ───────────────────────────────────────────────
//
// A structured sheet per character, like a tabletop character sheet. Its
// fields are used directly: appearance becomes the Camera look, the stats are
// Hex's starting points. "Use instead of the lorebook entry" makes the compiled
// sheet stand in for that character's entry wherever the app builds context;
// unticked, the lorebook entry is what the model reads and the sheet only
// feeds those features. Stored per story.
const STORAGE_KEY_SHEETS = "chat_sim_character_sheets";
// 9.1.10: dominance (1 submissive … 10 dominant).
type SheetStatId = "warmth" | "temper" | "confidence" | "dominance" | "jealousy" | "honesty" | "intellect";
const SHEET_STAT_IDS: SheetStatId[] = ["warmth", "temper", "confidence", "dominance", "jealousy", "honesty", "intellect"];
type CharacterSheet = {
    replace?: boolean;
    // 8.42.0: made automatically from the lorebook for Hex. Until you save the
    // sheet yourself it only feeds Hex (not the Camera, never replaces the entry).
    auto?: boolean;
    fields: Record<string, string>;
    stats: Partial<Record<SheetStatId, number>>;
    // 8.52.0: a new outfit every day, in the style of the clothing field.
    dailyOutfit?: boolean;
    // Manual-only adult eligibility flag for ageless, unknown, or non-standard ages.
    adultOverride?: boolean;
    // 9.1.10: who they have a crush on, by lorebook id: 1 butterflies … 10 absolute obsession.
    crushes?: Record<string, number>;
};

// 9.1.10: crushes, on the sheet (how they normally feel) and in Hex (a change).
const CRUSH_MAX = 12;
// t = their traits. 9.1.12: a jealousy trait at either end has its own sentence (crushBlendWords), so
// the "pang of jealousy" went against a low one ("not jealous over them") and repeated a high one.
function crushWords(level: number, t: HexTraits): string {
    if (level >= 11) return "a deranged obsession: nothing else matters, and they would lie, steal, stalk or break the law to have them or keep them";
    if (level <= 2) return "butterflies: a little flutter around them, a bit flustered, notices them more than they let on";
    if (level <= 4) return "a real crush: thinks about them often, looks for reasons to talk to them, a little shy about it";
    if (level <= 6) return "smitten: hard to hide, easily flustered by them" + (_lo(t.jealousy) || _hi(t.jealousy) ? "" : ", a pang of jealousy when they mention someone else");
    if (level <= 8) return "infatuated: thinks about them constantly, plans around them and reads into every word they say";
    if (level <= 9) return "consumed: can hardly think about anything else; everything comes back to them";
    return "absolute obsession: they are the centre of their world, and every thought circles back to them";
}
function cleanCrushes(raw: any, allowZero = false, max = 10): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const id of Object.keys(raw).slice(0, CRUSH_MAX)) {
        const n = Math.round(Number(raw[id]));
        if (id && Number.isFinite(n) && n >= (allowZero ? 0 : 1) && n <= max) out[id] = n;
    }
    return out;
}
// The other people a crush can be on: contacts (you included), not groups.
function crushCandidates(state: ChatStorage, selfId: string): ChatContact[] {
    return state.contacts
        .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== selfId && c.lorebookId !== SYSTEM_ID)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
async function openCrushPicker(title: string, selfId: string, taken: string[], onPick: (id: string) => Promise<void>): Promise<void> {
    const state = await getChatState();
    const people = crushCandidates(state, selfId).filter(c => taken.indexOf(c.lorebookId) === -1);
    let pick: any = null;
    pick = await navModalOpen({
        title, size: "small",
        content: people.length ? people.map(o => api.v1.ui.part.button({
            text: o.displayName + (o.lorebookId === state.currentPersonaId ? " (you)" : ""),
            style: { width: "100%", margin: "1px 0" },
            callback: async () => { try { await pick?.close(); } catch {} await onPick(o.lorebookId); }
        })) : [api.v1.ui.part.text({ text: "Nobody else to pick.", style: { fontSize: "0.8em", opacity: "0.7" } })]
    });
}
// A character's usual crushes for the model, when no hex is changing them
// (a hex lists them itself). Empty when the sheet has none.
async function crushBlockFor(contactId: string, name: string): Promise<string> {
    let sh: CharacterSheet | null = null;
    try { sh = await getCharacterSheet(contactId); } catch {}
    const cr = cleanCrushes(sh?.crushes);
    if (!Object.keys(cr).length) return "";
    try { if (hexIsActive(await getHex(contactId))) return ""; } catch {}
    const _st = await getChatState();
    const known = new Set(_st.contacts.map(c => c.lorebookId).filter(id => !isDeletedContact(_st, id)));
    const bits: string[] = [];
    // 9.1.10: how each crush shows depends on their other traits (src/hex/blends.ts).
    const traits = hexTraitsNow(sh);
    for (const id of Object.keys(cr)) if (known.has(id)) {
        const style = crushBlendWords(cr[id], traits).join(" ");
        bits.push(`on ${await resolveDisplayName(id)} (${cr[id]}/10: ${crushWords(cr[id], traits)}${style ? ". " + style.replace(/\.$/, "") : ""})`);
    }
    if (!bits.length) return "";
    return `[ ${name} has a crush ${bits.join("; ")}. Let it show now and then, not in every message. They still decide for themselves what to do about it. ]`;
}
const SHEET_SECTIONS: { title: string; fields: { key: string; label: string; multi?: boolean; ph?: string }[] }[] = [
    { title: "Basic information", fields: [
        { key: "fullName", label: "Full name" },
        { key: "gender", label: "Gender" },
        { key: "age", label: "Age" },
        { key: "occupation", label: "Occupation" }
    ] },
    { title: "Physical appearance", fields: [
        { key: "height", label: "Height" },
        { key: "weight", label: "Weight" },
        { key: "build", label: "Build" },
        { key: "hairColor", label: "Hair colour" },
        { key: "hairStyle", label: "Hair style" },
        { key: "eyeColor", label: "Eye colour" },
        { key: "skinTone", label: "Skin tone" },
        { key: "marks", label: "Distinguishing marks", ph: "tattoos, scars, piercings" },
        { key: "clothing", label: "Usual clothing style", multi: true }
    ] },
    { title: "Personality", fields: [
        { key: "personality", label: "Overall personality", multi: true },
        { key: "habits", label: "Habits" },
        { key: "smoke", label: "Smokes" },
        { key: "drink", label: "Drinks" },
        { key: "vices", label: "Vices & quirks", ph: "gambling, nail biting, sugar, doomscrolling" },
        { key: "kinks", label: "Kinks / fetishes", ph: "only shown with adult content on" },
        { key: "abilities", label: "Abilities" },
        // 9.1.12: the two lists for Do rolls (rateActionDifficulty in src/roleplay/switches.ts).
        { key: "goodAt", label: "Good at", ph: "picking locks, climbing, reading people" },
        { key: "badAt", label: "Bad at", ph: "lying, swimming, staying calm" },
        { key: "fears", label: "Fears" },
        { key: "motivations", label: "Motivations" },
        { key: "goals", label: "Goals" },
        { key: "hobbies", label: "Hobbies / interests" },
        { key: "notes", label: "Anything else", multi: true, ph: "backstory, relationships, quirks" }
    ] }
];

async function getCharacterSheets(): Promise<Record<string, CharacterSheet>> {
    const v = await guardedStoryStorageGet(STORAGE_KEY_SHEETS);
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, CharacterSheet> : {};
}
async function getCharacterSheet(lorebookId: string): Promise<CharacterSheet | null> {
    const all = await getCharacterSheets();
    const sh = all[lorebookId];
    return sh && typeof sh === "object"
        ? {
            replace: sh.replace === true,
            auto: sh.auto === true,
            adultOverride: sh.adultOverride === true,
            fields: sh.fields || {},
            stats: sh.stats || {},
            dailyOutfit: sh.dailyOutfit === true,
            crushes: cleanCrushes(sh.crushes)
        }
        : null;
}
async function saveCharacterSheet(lorebookId: string, sheet: CharacterSheet | null): Promise<void> {
    const all = await getCharacterSheets();
    if (sheet) all[lorebookId] = sheet; else delete all[lorebookId];
    await guardedStoryStorageSet(STORAGE_KEY_SHEETS, all);
}
function sheetHasContent(sh: CharacterSheet | null | undefined): boolean {
    if (!sh) return false;
    return sh.dailyOutfit === true
        || sh.adultOverride === true
        || Object.values(sh.fields || {}).some(v => String(v || "").trim())
        || Object.values(sh.stats || {}).some(v => typeof v === "number")
        || Object.keys(cleanCrushes(sh.crushes)).length > 0;
}
function sheetStatWords(id: SheetStatId, v: number): string {
    const d = HEX_DIALS.find(x => x.id === id);
    if (!d) return "";
    if (v <= 3) return d.low;
    if (v >= 8) return d.high;
    return `between ${d.lowShort} and ${d.highShort}`;
}

// The sheet as compact text for the model (used when it replaces the entry).
function compileCharacterSheet(sh: CharacterSheet, fallbackName: string): string {
    const f = (k: string) => String((sh.fields || {})[k] || "").trim();
    const out: string[] = [];
    const name = f("fullName") || fallbackName;
    const idBits = [f("age") ? `${f("age")} years old` : "", f("gender"), f("occupation")].filter(Boolean);
    out.push(`${name}${idBits.length ? ": " + idBits.join(", ") : ""}.`);
    const looks = [
        f("height"), f("weight"), f("build") ? sheetWithWord(f("build"), "build") : "",
        f("hairColor") || f("hairStyle") ? `${f("hairColor") ? sheetWithWord(f("hairColor"), "hair") : "hair"}${f("hairStyle") ? " (" + f("hairStyle") + ")" : ""}` : "",
        f("eyeColor") ? sheetWithWord(f("eyeColor"), "eyes") : "", f("skinTone") ? sheetWithWord(f("skinTone"), "skin") : "", f("marks")
    ].filter(Boolean);
    if (looks.length) out.push(`Appearance: ${looks.join(", ")}.`);
    if (f("clothing")) out.push(`Usually wears: ${f("clothing")}.`);
    if (f("personality")) out.push(`Personality: ${f("personality")}`);
    const stats = SHEET_STAT_IDS.filter(id => typeof (sh.stats || {})[id] === "number")
        .map(id => `${id} ${sh.stats[id]}/10 (${sheetStatWords(id, sh.stats[id] as number)})`);
    if (stats.length) out.push(`Temperament: ${stats.join("; ")}.`);
    // 9.1.10: pairs of traits that read differently together (src/hex/blends.ts).
    for (const line of traitBlendLines(hexTraitsNow(sh))) out.push(line);
    const misc: [string, string][] = [["Habits", "habits"], ["Smokes", "smoke"], ["Drinks", "drink"], ["Vices and quirks", "vices"], ["Kinks", "kinks"], ["Abilities", "abilities"], ["Good at", "goodAt"], ["Bad at", "badAt"], ["Fears", "fears"], ["Motivations", "motivations"], ["Goals", "goals"], ["Hobbies", "hobbies"]];
    for (const [label, k] of misc) if (f(k)) out.push(`${label}: ${f(k)}.`);
    if (f("notes")) out.push(f("notes"));
    return out.join("\n").replace(/\.\./g, ".");
}

// 9.1.11: "blonde hair" in the field gave "blonde hair hair".
function sheetWithWord(value: string, word: string): string {
    return new RegExp(`\\b${word.replace(/s$/, "")}(?:s|ed)?\\b`, "i").test(value) ? value : `${value} ${word}`;
}

// Image tags from the appearance fields (Camera look when no Cast look is set).
function sheetCameraLook(sh: CharacterSheet): string {
    const f = (k: string) => String((sh.fields || {})[k] || "").trim();
    const age = parseInt(f("age"), 10);
    const g = f("gender").toLowerCase();
    const fem = /^(f|w|girl|female|woman)/.test(g), masc = /^(m|boy|male|man)/.test(g);
    const tags: string[] = [];
    if (age >= 40) tags.push(fem ? "mature female" : masc ? "mature male" : "mature");
    if (f("hairColor")) tags.push(sheetWithWord(f("hairColor").toLowerCase(), "hair"));
    if (f("hairStyle")) tags.push(f("hairStyle").split(/[,;]/)[0].trim().toLowerCase().replace(/^(usually|often|mostly|normally|occasionally|sometimes)\s+(a\s+|an\s+)?/, "").replace(/\s+pulled back$/, ""));
    if (f("eyeColor")) tags.push(sheetWithWord(f("eyeColor").toLowerCase(), "eyes"));
    if (f("skinTone")) tags.push(sheetWithWord(f("skinTone").toLowerCase(), "skin"));
    if (f("build")) tags.push(sheetWithWord(f("build").toLowerCase(), "build"));
    if (f("marks")) tags.push(...f("marks").split(/[,;]/).map(x => x.trim().toLowerCase()).filter(Boolean));
    return tags.join(", ");
}

// Lorebook entries for building context, with "replace" sheets swapped in.
// Read-only: never pass these back to the lorebook.
async function loreEntriesForContext(): Promise<any[]> {
    const entries = await api.v1.lorebook.entries();
    let sheets: Record<string, CharacterSheet>;
    try { sheets = await getCharacterSheets(); } catch { return entries; }
    const ids = Object.keys(sheets).filter(id => sheets[id] && sheets[id].replace === true && sheets[id].auto !== true && sheetHasContent(sheets[id]));
    if (!ids.length) return entries;
    return (entries || []).map((e: any) => {
        if (!e || ids.indexOf(e.id) === -1) return e;
        const compiled = compileCharacterSheet(sheets[e.id], String(e.displayName || ""));
        // 9.1.6: a sheet with no personality or background text (only stats, looks
        // or the daily outfit) goes after the entry. It used to replace the whole
        // entry, and the character lost their personality and backstory.
        if (!sheetCanReplaceEntry(sheets[e.id]) && String(e.text || "").trim()) return { ...e, text: `${e.text}\n${compiled}` };
        return { ...e, text: compiled };
    });
}

// True when the sheet says who the character is, not only how they look.
// 9.1.12: goodAt and badAt do not count. Two short lists must not replace a whole entry.
function sheetCanReplaceEntry(sh: CharacterSheet): boolean {
    const f = sh.fields || {};
    return ["personality", "notes", "habits", "smoke", "drink", "vices", "kinks", "abilities", "fears", "motivations", "goals", "hobbies"]
        .some(k => String((f as any)[k] || "").trim());
}

// 9.1.6: finds a contact's lorebook entry. A lorebook entry that is deleted and
// made again, or replaced from a file, gets a new id. The contact kept the old id,
// so every prompt silently lost the character. When the id is gone, use the one
// entry with the same name that no other contact uses.
function findLoreEntryForContact(allEntries: any[], id: string, name?: string, takenIds?: Set<string>): any | undefined {
    const byId = (allEntries || []).find(e => e && e.id === id);
    if (byId) return byId;
    const want = String(name || "").trim().toLowerCase();
    if (!want) return undefined;
    const hits = (allEntries || []).filter(e => e && String(e.displayName || "").trim().toLowerCase() === want && !(takenIds && takenIds.has(e.id)));
    return hits.length === 1 ? hits[0] : undefined;
}

// 9.1.9: ages in words ("twenty-five", "Age: early thirties") become digits.
// Only 10 to 99 and the decades ("thirties" -> 30). One to nine stay words, so
// "Age: 25, one sister" still has one number.
const AGE_WORDS_RE = /\b(twent|thirt|fort|fourt|fift|sixt|sevent|eight|ninet)(?:y|ies)\b(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b)?|\b(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/gi;
const AGE_WORD_VALUES: Record<string, number> = {
    twent: 20, thirt: 30, fort: 40, fourt: 40, fift: 50, sixt: 60, sevent: 70, eight: 80, ninet: 90,
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
function ageWordsToDigits(s: string): string {
    return String(s || "").replace(AGE_WORDS_RE, (_m: string, tens?: string, unit?: string, teen?: string) => {
        // "eight" is both a tens stem (eighty) and a unit (eighty-eight).
        if (teen) return String(AGE_WORD_VALUES[teen.toLowerCase()]);
        const u = unit ? (unit.toLowerCase() === "eight" ? 8 : AGE_WORD_VALUES[unit.toLowerCase()] || 0) : 0;
        return String(AGE_WORD_VALUES[String(tens).toLowerCase()] + u);
    });
}

// Unified adult (18+) age parser used across Character Sheets, Bloomr profiles, and Match Maker.
function parseAdultAgeInput(
    raw: unknown,
    opts?: { defaultAge?: number; maxAge?: number; extractDigits?: boolean }
): { empty: boolean; under18: boolean; valid: boolean; age: number } {
    const str = String(raw ?? "").trim();
    const def = opts?.defaultAge ?? 0;
    if (!str) return { empty: true, under18: false, valid: true, age: def };
    const token = opts?.extractDigits ? ((ageWordsToDigits(str).match(/\d+/) || [""])[0]) : str;
    const n = parseInt(token, 10);
    if (!Number.isFinite(n) || n <= 0) {
        return { empty: false, under18: false, valid: false, age: def };
    }
    if (n < 18) {
        return { empty: false, under18: true, valid: false, age: def };
    }
    const clamped = typeof opts?.maxAge === "number" ? Math.min(opts.maxAge, n) : n;
    return { empty: false, under18: false, valid: true, age: clamped };
}

// 9.1.6: the only contact age check (isContactKnownAdult) and age (getContactKnownAge).
// 9.1.9: the age comes from the character sheet. Only with no sheet age does the
// lorebook entry count. Adult means a known age of 18 or more. An unknown age is not adult.
// contacts (optional) lets the check find a recreated lorebook entry by name.
type AdultCheckSources = { sheets: Record<string, any>; entries: any[]; contacts?: Array<{ lorebookId: string; displayName?: string }> };

async function loadAdultCheckSources(): Promise<AdultCheckSources> {
    const src: AdultCheckSources = { sheets: {}, entries: [] };
    try { src.sheets = (await getCharacterSheets()) || {}; } catch { }
    try { src.entries = (await api.v1.lorebook.entries()) || []; } catch { }
    try { src.contacts = ((await getChatState()).contacts || []).map((c: any) => ({ lorebookId: String(c?.lorebookId || ""), displayName: String(c?.displayName || "") })); } catch { }
    return src;
}

// 9.1.6: the character's current age in a lorebook entry. An "Age: N" label wins
// (more than one number in it: no age, ambiguous). Else a present-tense phrase
// ("is 25 years old", "a 25-year-old"), else the first other phrase. Phrases about
// the past ("When she was 14") or another person ("Her son is 8") are skipped.
// 9.1.9: a label may also follow ". " "!" "?" ("Sarah. Age: 25"), and "(" is a separator
// (W++: Age("25")). "-" is a separator only before a space or digit, so "Age-gap: 10" is no label.
const LORE_AGE_LABEL = /(?:^|[\n,|;(\[{.!?])[ \t>*#_\-]*age[ \t*_]*(?:[:=]|-(?=[ \t\d])|(\())[ \t*_"']*([^\n;|]+)/gi;
// 9.1.9: years, dates, heights and weights on the "Age:" line are not ages
// ("Age: 25 (born 1999)", "Age: 25, 5'6\""). They go only when a number stays.
const LORE_AGE_NOT_AGE = /\b(?:19|20)\d\d\b|\b\d{1,2}\s*\/\s*\d{1,2}(?:\s*\/\s*\d{2,4})?|\b\d+\s*'\s*\d*\s*(?:"|'')?|\b\d+(?:\.\d+)?\s*(?:cm|mm|ft|feet|foot|inch(?:es)?|kgs?|lbs?|pounds?)\b|\b\d+(?:\.\d+)?m\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?\s+\d{1,2}(?:st|nd|rd|th)?\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\b/gi;
// 9.1.9: how the character looks or acts is not their age ("She looks 16 years old").
const LORE_AGE_LOOKS = /\b(?:looks?|looking|appears?|appearing|seems?|seeming|resembles?|pass(?:es)?\s+(?:as|for)|passing\s+(?:as|for)|mistaken\s+(?:as|for)|mistakes?\s+\w+\s+(?:as|for)|(?:acts?|dresses?|behaves?)\s+(?:like|as)|(?:younger|older)\s+than|claims?\s+to\s+be|pretends?\s+to\s+be)\b/i;
// 9.1.7: any number of digits, so "1000 years old" is read.
const LORE_AGE_PHRASE = /\b(\d+)\s*-?\s*(?:years?|yrs?)[\s-]*old\b|\b(\d+)\s*(?:y\/o|yo)\b|\baged\s+(\d+)\b/gi;
const LORE_AGE_PAST = /\b(?:was|were|when|while|until|since|after|before|turned|used to|had|back then|as a (?:child|kid|teen))\b/i;
// 9.1.9: "a"/"an" left out. "a 25-year-old" counts only after a NOW word or at the start
// of a clause, so "She drives a 15-year-old Honda" is not her age.
const LORE_AGE_NOW = /(?:\b(?:is|am|are|now|currently|today)\b|'s\b)(?:\s+(?:actually|really|just|only|still|already|now|currently|basically|technically))*\s*$/i;
const LORE_AGE_ARTICLE = /\b(?:a|an)\s*$/i;
const LORE_AGE_OTHER_WORD = "(?:sons?|daughters?|kids?|child|children|bab(?:y|ies)|brothers?|sisters?|siblings?|twins?|cousins?|nieces?|nephews?|mother|father|mom|mum|dad|parents?|grand[a-z]*|step[a-z]*|husband|wife|boyfriend|girlfriend|partner|fianc[a-z]*|friends?|roommates?|neighbou?rs?|pets?|dogs?|cats?|pupp(?:y|ies)|kittens?)";
const LORE_AGE_OTHER_BEFORE = new RegExp(`\\b${LORE_AGE_OTHER_WORD}\\b`, "i");
const LORE_AGE_OTHER_AFTER = new RegExp(`^[\\s-]*(?:[a-z]+[\\s-]+){0,2}${LORE_AGE_OTHER_WORD}\\b`, "i");

function readLoreAge(text: string): { age: string | null; ambiguous: boolean } {
    if (!text) return { age: null, ambiguous: false };
    text = ageWordsToDigits(text);
    // The label starts a line or follows "," "|" ";" "(" so "Son's age: 8" is not one.
    // 9.1.9: every label is tried, so an earlier "Looks: ageless, age-defying" does not hide "Age: 25".
    for (const label of text.matchAll(LORE_AGE_LABEL)) {
        // W++: the value ends at ")".
        const raw = label[1] ? label[2].split(")")[0] : label[2];
        // The value runs over commas until a new "Word:" label ("Age: 25, Job: chef").
        const parts = raw.split(",");
        let value = parts[0];
        for (let k = 1; k < parts.length && !/^\s*[a-z][a-z ]{0,20}:/i.test(parts[k]); k++) value += "," + parts[k];
        if (!/\d/.test(value)) continue;
        const kept = value.replace(LORE_AGE_NOT_AGE, " ");
        if (/\d/.test(kept)) value = kept;
        const nums = value.match(/\d+/g) || [];
        if (nums.length > 1) return { age: null, ambiguous: true };
        return { age: nums[0], ambiguous: false };
    }
    let fallback: string | null = null;
    for (const m of text.matchAll(LORE_AGE_PHRASE)) {
        const at = m.index || 0;
        // lead: the sentence part before the number, back to the last ".", "!", "?" or line break.
        const before = text.slice(0, at);
        const start = Math.max(before.lastIndexOf("."), before.lastIndexOf("!"), before.lastIndexOf("?"), before.lastIndexOf("\n")) + 1;
        const lead = before.slice(start);
        // clause: the lead back to the last comma, ";" or ":".
        const clause = lead.slice(Math.max(lead.lastIndexOf(","), lead.lastIndexOf(";"), lead.lastIndexOf(":")) + 1);
        // scope: where a person word counts. The lead after the last "and"/"but"/"while",
        // or the last clause if it starts with she/he/they/I, whichever is shorter.
        let scope = lead.split(/\b(?:and|but|while)\b/i).pop() || "";
        if (/^\s*(?:she|he|they|i)\b/i.test(clause) && clause.length < scope.length) scope = clause;
        const after = text.slice(at + m[0].length, at + m[0].length + 40);
        const n = m[1] || m[2] || m[3];
        if (LORE_AGE_OTHER_BEFORE.test(scope) || LORE_AGE_OTHER_AFTER.test(after) || /\b(?:has|have|with|of)\b/i.test(scope)) continue;
        if (LORE_AGE_LOOKS.test(scope)) continue;
        if (LORE_AGE_ARTICLE.test(lead)) {
            // "a 25-year-old": hers after "is a" or at the start of a clause ("Sarah, a 25-year-old nurse").
            // After any other word it is a thing she has or does ("drives a 15-year-old car").
            if (LORE_AGE_NOW.test(lead.replace(LORE_AGE_ARTICLE, "")) || !clause.replace(LORE_AGE_ARTICLE, "").trim()) return { age: n, ambiguous: false };
            continue;
        }
        if (LORE_AGE_NOW.test(lead)) return { age: n, ambiguous: false };
        if (LORE_AGE_PAST.test(lead) || /\b(?:at|by|from)\s*$/i.test(lead)) continue;
        if (fallback === null) fallback = n;
    }
    return { age: fallback, ambiguous: false };
}

// age: the sheet age, else the lorebook age. under18: that age is under 18. from: its source.
// 9.1.9: the sheet wins. Before, a lorebook number under 18 ("looks 16 years old", "a
// 15-year-old car") blocked a character whose sheet said 25, and the toast fix did not help.
function readContactAges(contactId: string, src: AdultCheckSources): {
    age: number | null;
    under18: boolean;
    adultOverride: boolean;
    loreAmbiguous: boolean;
    from: "sheet" | "lore" | null;
} {
    const id = String(contactId || "").trim();
    const out = {
        age: null as number | null,
        under18: false,
        adultOverride: false,
        loreAmbiguous: false,
        from: null as "sheet" | "lore" | null
    };
    if (!id || id === SYSTEM_ID) return out;
    const sheet: any = (src.sheets || {})[id] || null;
    // 9.1.9: a recreated lorebook entry has a new id. Find it by name, as the prompts do.
    const contacts = src.contacts || [];
    const entry: any = findLoreEntryForContact(
        src.entries || [],
        id,
        contacts.find(c => c.lorebookId === id)?.displayName,
        new Set(contacts.map(c => c.lorebookId))
    ) || null;
    const lore = readLoreAge(String(entry?.text || ""));
    if (sheet?.adultOverride === true) {
        let numericAge: number | null = null;
        for (const a of [sheet?.fields?.age, lore.age]) {
            if (a == null || String(a).trim() === "") continue;
            const r = parseAdultAgeInput(a, { extractDigits: true });
            if (!r.empty && r.valid) {
                numericAge = r.age;
                break;
            }
        }
        return {
            age: numericAge,
            under18: false,
            adultOverride: true,
            loreAmbiguous: false,
            from: "sheet"
        };
    }
    for (const [a, from] of [[sheet?.fields?.age, "sheet"], [lore.age, "lore"]] as Array<[unknown, "sheet" | "lore"]>) {
        if (a == null || String(a).trim() === "") continue;
        // 9.1.7: no upper limit on the age (it was clamped to 200, which apps then read as no age).
        const r = parseAdultAgeInput(a, { extractDigits: true });
        if (r.under18) {
            const n = parseInt((ageWordsToDigits(String(a)).match(/\d+/) || [""])[0], 10);
            return { ...out, under18: true, age: n > 0 ? n : null, from };
        }
        if (!r.empty && r.valid) return { ...out, age: r.age, from };
        // A sheet age with no number ("unknown") falls through to the lorebook.
    }
    out.loreAmbiguous = lore.ambiguous;
    return out;
}

async function getContactKnownAge(contactId: string, sources?: AdultCheckSources): Promise<number | null> {
    return readContactAges(contactId, sources || await loadAdultCheckSources()).age;
}

async function isContactKnownAdult(contactId: string, sources?: AdultCheckSources): Promise<boolean> {
    const r = readContactAges(contactId, sources || await loadAdultCheckSources());
    if (r.adultOverride) return true;
    // under18 covers every age below 18 (parseAdultAgeInput).
    return !r.under18 && r.age !== null;
}

// 9.1.11: sync adult check when AdultCheckSources are already loaded.
function isContactKnownAdultSync(contactId: string, sources: AdultCheckSources): boolean {
    const r = readContactAges(contactId, sources);
    return r.adultOverride || (!r.under18 && r.age !== null);
}

// The toast when the age check refuses a contact, with the reason and the fix.
async function adultBlockedToast(app: string, contactId: string, name: string, sources?: AdultCheckSources): Promise<void> {
    const r = readContactAges(contactId, sources || await loadAdultCheckSources());
    const who = name || "This character";
    const overrideNote = `For adult characters with an unknown, ageless, or non-standard age, tick "Treat as adult" on their character sheet.`;
    const how = `Enter the age in their character sheet, or write "Age: N" on its own line in their lorebook entry. ${overrideNote}`;
    // 9.1.9: name the source. A lorebook misread has a fix: the sheet age wins.
    const why = r.under18 && r.from === "lore"
        ? `${who} is under 18 by their lorebook entry, and ${app} is for adults only. If that is a wrong read of the entry, enter their age in their character sheet. ${overrideNote}`
        : r.under18
        ? `${who} is under 18 by their character sheet, and ${app} is for adults only. ${overrideNote}`
        : r.age === null && r.loreAmbiguous
            ? `${who}'s lorebook "Age:" line has more than one number, so ${app} cannot tell their age. ${how}`
            : r.age === null
                ? `${who} has no known age, and ${app} needs an age of 18 or more. ${how}`
                : `${who} cannot use ${app}. ${app} needs a known age of 18 or more. ${overrideNote}`;
    api.v1.ui.toast(why, { type: "warning" });
}

// Unified gender token parser ("female" | "male" | "") avoiding "ftm"/"mtf" partial collisions.
function parseGenderToken(raw: unknown): "male" | "female" | "" {
    const s = String(raw ?? "").trim().toLowerCase();
    if (!s) return "";
    if (s === "f" || s === "w" || /\b(female|woman|girl)\b/.test(s)) return "female";
    if (s === "m" || /\b(male|man|boy)\b/.test(s)) return "male";
    return "";
}

async function loreTextFor(lorebookId: string): Promise<string> {
    try {
        const ents = await api.v1.lorebook.entries();
        const e = (ents || []).find((x: any) => x && x.id === lorebookId);
        return String(e?.text || "");
    } catch { return ""; }
}

async function fillCharacterSheetFromLore(lorebookId: string, name: string, quiet = false): Promise<CharacterSheet | null> {
    let loreText = "";
    try {
        const ents = await api.v1.lorebook.entries();
        const e = (ents || []).find((x: any) => x && x.id === lorebookId);
        loreText = String(e?.text || "").trim();
    } catch {}
    if (!loreText) { if (!quiet) api.v1.ui.toast("This character has no lorebook text to read.", { type: "warning" }); return null; }
    const _fillAdult = (await getConfigValue("enable_adult_content")) === true;
    const keys = SHEET_SECTIONS.flatMap(sec => sec.fields.map(x => x.key)).filter(k => k !== "kinks" || _fillAdult);
    const prompt = `Fill in a character sheet for ${name} using ONLY what their lorebook entry says or clearly implies. Leave a field out (or blank) if unknown — do NOT invent an age or other details.\nFor clothing, write a single-line comma-separated list of outfit tags covering top and bottom (or a full-body garment) when described.\nWrite each field on ONE line as KEY: value (no markdown bolding, no bullets, no multi-line values), using these exact keys:\n${keys.join(", ")}\nThen rate their usual temperament from 1 to 10 on these lines: ${SHEET_STAT_IDS.map(x => x.toUpperCase()).join(", ")} (warmth 1=cold..10=affectionate; temper 1=patient..10=volatile; confidence 1=timid..10=cocky; dominance 1=submissive..10=dominant; jealousy 1=secure..10=possessive; honesty 1=liar..10=can't lie; intellect 1=dim..10=brilliant).\nOutput ONLY the KEY: value lines.\n\n<<<LOREBOOK ENTRY>>>\n${loreText.slice(0, 6000)}\n<<<END LOREBOOK ENTRY>>>`;
    try {
        const gp = await getEffectiveGenParams();
        const res = await routedGenerate([{ role: "user", content: prompt }], { ...gp, max_tokens: 1400 });
        const text = stripReasoningArtifacts(String(res?.choices?.[0]?.text || ""));
        await appendOutputTokenUsage(text, gp.model, "Character sheet");
        const sh: CharacterSheet = { replace: false, fields: {}, stats: {} };
        const normKey = (s: string) => s.replace(/[\s_-]/g, "").toLowerCase();
        for (const line of text.split("\n")) {
            const m = line.replace(/\*\*/g, "").match(/^\s*(?:[-*\u2022]|\d+[.)])?\s*([A-Za-z][A-Za-z\s_-]*?)\s*:\s*(.*)$/);
            if (!m) continue;
            const k = m[1], v = m[2].trim();
            if (!v || /^(unknown|n\/a|none|-|not\s+(?:specified|mentioned|known|applicable|given)|unspecified)$/i.test(v)) continue;
            const nk = normKey(k);
            const fk = keys.find(x => normKey(x) === nk);
            if (fk) { sh.fields[fk] = v.slice(0, 1200); continue; }
            const st = SHEET_STAT_IDS.find(x => x === nk);
            if (st) { const n = parseInt(v, 10); if (n >= 1 && n <= 10) sh.stats[st] = n; }
        }
        if (parseAdultAgeInput(sh.fields.age, { extractDigits: true }).under18) delete sh.fields.age;
        if (sheetHasContent(sh)) {
            const _clothCov = validateOutfitSlotCoverage(sh.fields.clothing || "");
            if (!_clothCov.valid && !_clothCov.isUndressed) {
                const _filled = await fillMissingOutfitSlots(sh.fields.clothing || "", {
                    characterId: lorebookId,
                    characterName: name,
                    loreText,
                    sheetFields: sh.fields,
                    logSource: "Character sheet"
                });
                if (_filled.filled && _filled.tags) {
                    sh.fields.clothing = _filled.tags.slice(0, 1200);
                }
            }
        }
        return sheetHasContent(sh) ? sh : null;
    } catch (e) {
        api.v1.error("[Sheet] fill failed", e);
        return null;
    }
}


// 8.42.0: Hex reads the lorebook for you. The first time Hex opens on someone
// with no sheet, their entry is read once and an automatic sheet is saved
// (stats and vices for Hex). Tried once per character; "Re-read" redoes it.
async function ensureAutoSheetForHex(lorebookId: string, name: string, force = false): Promise<CharacterSheet | null> {
    const have = await getCharacterSheet(lorebookId);
    if (have && !force) return have;
    const c = await getAppCache();
    const tried: Record<string, number> = (c as any).sheet_auto_tried || {};
    if (!force && tried[lorebookId]) return have;
    tried[lorebookId] = Date.now();
    (c as any).sheet_auto_tried = tried;
    await saveAppCache(c);
    api.v1.ui.toast(`Reading ${name}'s lorebook for Hex (once)…`, { type: "info" });
    const filled = await fillCharacterSheetFromLore(lorebookId, name, true);
    if (!filled) return have;
    if (have && !have.auto) {
        // A sheet you wrote: only fill its empty fields.
        const merged: CharacterSheet = {
            ...have,
            fields: { ...filled.fields, ...Object.fromEntries(Object.entries(have.fields || {}).filter(([, v]) => String(v || "").trim())) },
            stats: { ...filled.stats, ...(have.stats || {}) },
            crushes: have.crushes || {}
        };
        await saveCharacterSheet(lorebookId, merged);
        return merged;
    }
    const auto: CharacterSheet = { ...filled, auto: true, replace: false };
    await saveCharacterSheet(lorebookId, auto);
    return auto;
}

// 9.1.11: the words for a messengerInboxRate step on the character sheet.
function messengerInboxRateLabel(rate: number): string {
    if (rate <= 25) return "Very rarely (a quarter as often as normal)";
    if (rate <= 50) return "Rarely (half as often as normal)";
    if (rate <= 100) return "Normal";
    if (rate <= 200) return "Often (twice as often as normal)";
    return "Very often (four times as often as normal)";
}

// 8.70.0: part = "who" shows the personality side and the stats (Identity on the
// character page); "looks" shows appearance and clothing; no part shows it all.
const SHEET_LOOK_SECTIONS = ["Physical appearance"];
async function openCharacterSheetModal(lorebookId: string, name: string, parentReopen?: () => Promise<void>, part?: "who" | "looks",
    keep?: { sheet: CharacterSheet; inbox: { on: boolean; rate: number } }): Promise<void> {
    const existing = await getCharacterSheet(lorebookId);
    const draft: CharacterSheet = keep?.sheet || existing || { replace: false, adultOverride: false, fields: {}, stats: {} };
    let handle: any = null;
    const _badNumbers: Record<string, boolean> = {};   // 9.1.11: fields with text that is no number from 1 to 10
    const reopen = async () => { try { await handle?.close(); } catch {} await openCharacterSheetModal(lorebookId, name, parentReopen, part); };
    // 9.1.11: opens it again with what is typed and not saved yet.
    const reopenTyped = async () => { try { await handle?.close(); } catch {} await openCharacterSheetModal(lorebookId, name, parentReopen, part, { sheet: draft, inbox: { ...inboxDraft } }); };
    // 9.1.11: texts out of the blue. The two values live on the contact (messengerInboxActivity,
    // messengerInboxRate), not in the sheet: the Messenger filter in Settings › Background Activity shows the
    // same toggle, and a sheet with no other content is deleted on Save. Not for you or a group.
    const _inboxState = part === "looks" ? null : await getChatState();
    const _inboxContact = _inboxState && lorebookId !== PROTAGONIST_ID && lorebookId !== _inboxState.currentPersonaId
        ? _inboxState.contacts.find(c => c.lorebookId === lorebookId && !c.isGroup) : undefined;
    const inboxDraft = { on: _inboxContact?.messengerInboxActivity !== false, rate: normalizeActivityRate(_inboxContact?.messengerInboxRate) };
    const _inboxStart = inboxDraft.on + ":" + inboxDraft.rate;
    if (keep) Object.assign(inboxDraft, keep.inbox);
    // Writes onto a fresh copy of the state, and only after a change, so a reply that arrives
    // while the sheet is open is not lost.
    const saveInboxDraft = async () => {
        if (!_inboxContact || inboxDraft.on + ":" + inboxDraft.rate === _inboxStart) return;
        const fresh = await getChatState();
        const c = fresh.contacts.find(x => x.lorebookId === lorebookId && !x.isGroup);
        if (!c) return;
        if (inboxDraft.on) delete c.messengerInboxActivity; else c.messengerInboxActivity = false;
        if (inboxDraft.rate === 100) delete c.messengerInboxRate; else c.messengerInboxRate = inboxDraft.rate;
        await saveChatState(fresh);
    };
    const content: UIPart[] = [
        api.v1.ui.part.text({
            text: "Appearance becomes this character's Camera look (unless the Camera Cast sets one), and the stats are where Hex starts from. Leave anything blank.",
            style: { fontSize: "0.76em", opacity: "0.72", margin: "0 0 8px", lineHeight: "1.45" }
        }),
        api.v1.ui.part.checkboxInput({
            label: "Use this sheet instead of the lorebook entry",
            initialValue: draft.replace === true,
            onChange: (v: boolean) => { draft.replace = v; }
        }),
        api.v1.ui.part.text({
            text: "Ticked: the model reads the sheet in place of their lorebook entry (shorter, saves context; the entry itself is not changed). A sheet with no personality or background text is added after the entry instead. Unticked: the lorebook entry is used as now and the sheet only feeds the Camera and Hex.",
            style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 8px", lineHeight: "1.4" }
        }),
        api.v1.ui.part.button({
            text: `Conditions (${(await getConditions(lorebookId)).length}): drunk, soaked, hurt\u2026  \u203a`,
            style: { width: "100%", padding: "6px", margin: "0 0 6px", fontSize: "0.85em", textAlign: "left" },
            callback: async () => { try { await handle?.close(); } catch {} await openConditionsModal(lorebookId, name, reopenTyped); }
        }),
        api.v1.ui.part.button({
            text: "✨ Fill from lorebook",
            style: { width: "100%", padding: "6px", margin: "0 0 6px", fontSize: "0.85em" },
            // 9.1.11: one at a time. The open sheet is the base, so what you cleared or unticked stays so.
            callback: noDoubleTap(async () => {
                let _closed = false;
                try { handle?.closed?.then?.(() => { _closed = true; }); } catch { }
                api.v1.ui.toast(`Reading ${name}'s lorebook entry…`, { type: "info" });
                const filled = await fillCharacterSheetFromLore(lorebookId, name);
                if (!filled) { api.v1.ui.toast("Could not fill the sheet. Details in the console.", { type: "warning" }); return; }
                if (_closed) { api.v1.ui.toast("The sheet was closed, so nothing was filled in.", { type: "info" }); return; }
                const merged: CharacterSheet = {
                    replace: draft.replace === true,
                    adultOverride: draft.adultOverride === true,
                    // Only empty fields are filled; nothing you wrote is replaced.
                    fields: { ...filled.fields, ...Object.fromEntries(Object.entries(draft.fields).filter(([, v]) => String(v || "").trim())) },
                    stats: { ...filled.stats, ...draft.stats },
                    dailyOutfit: draft.dailyOutfit === true,
                    crushes: { ...(draft.crushes || {}) }
                };
                await saveCharacterSheet(lorebookId, merged);
                await saveInboxDraft();
                await reopen();
            })
        })
    ];
    const _sheetAdult = (await getConfigValue("enable_adult_content")) === true;
    for (const sec of SHEET_SECTIONS) {
        const _isLook = SHEET_LOOK_SECTIONS.indexOf(sec.title) !== -1 || sec.fields.some(f => f.key === "clothing");
        if (part === "who" && _isLook) continue;
        if (part === "looks" && !_isLook) continue;
        content.push(api.v1.ui.part.text({ text: sec.title, style: { fontSize: "0.82em", fontWeight: "bold", margin: "10px 0 2px" } }));
        for (const fd of sec.fields) {
            if (fd.key === "kinks" && !_sheetAdult) continue;
            content.push(api.v1.ui.part.text({ text: fd.label, style: { fontSize: "0.72em", opacity: "0.65", margin: "4px 0 1px" } }));
            content.push(fd.multi
                ? api.v1.ui.part.multilineTextInput({ initialValue: draft.fields[fd.key] || "", placeholder: fd.ph || "", onChange: (v: string) => { draft.fields[fd.key] = v; }, style: { width: "100%", minHeight: "60px", resize: "none", margin: "0" } })
                : api.v1.ui.part.textInput({ initialValue: draft.fields[fd.key] || "", placeholder: fd.ph || "", onChange: (v: string) => { draft.fields[fd.key] = v; }, style: { width: "100%", margin: "0", padding: "5px 8px" } }));
            if (fd.key === "age") {
                content.push(api.v1.ui.part.checkboxInput({
                    label: "Treat as adult",
                    initialValue: draft.adultOverride === true,
                    onChange: (v: boolean) => { draft.adultOverride = v; }
                }));
                content.push(api.v1.ui.part.text({
                    text: "For adult characters whose age is unknown, ageless, or not a standard human number.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 4px", lineHeight: "1.4" }
                }));
            }
            if (fd.key === "badAt") {
                content.push(api.v1.ui.part.text({
                    text: "When you play this character, these two lists change the odds of Do rolls. An action they are good at is one step easier, and an action they are bad at is one step harder. It needs \"The AI rates how hard the action is\" in Settings › Chats › Roleplay › Do rolls.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 4px", lineHeight: "1.4" }
                }));
            }
            if (fd.key === "clothing") {
                // 8.52.0: daily outfits live here, next to the style they follow.
                content.push(api.v1.ui.part.checkboxInput({
                    label: "New outfit every day, in this style",
                    initialValue: draft.dailyOutfit === true,
                    onChange: (v: boolean) => { draft.dailyOutfit = v; }
                }));
                content.push(api.v1.ui.part.text({
                    text: "Each new phone day they get a fresh outfit that fits the style above (or their lorebook, if it is blank), never a recent repeat. Every photo uses it and the chat knows what they have on. An Outfit in the Camera Cast still wins.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 4px", lineHeight: "1.4" }
                }));
                if (existing?.dailyOutfit) {
                    const _today = (await getDailyOutfits())[lorebookId];
                    const _isToday = !!_today && _today.day === await phoneDayKey();
                    content.push(api.v1.ui.part.row({
                        style: { gap: "6px", alignItems: "center", margin: "0 0 4px" },
                        content: [
                            api.v1.ui.part.text({ text: _isToday ? `Today: ${_today.tags}` : "Today: picked with their next photo or reply", style: { fontSize: "0.74em", opacity: "0.75", flex: "1", margin: "0" } }),
                            api.v1.ui.part.button({ text: "New one now", style: { padding: "4px 8px", fontSize: "0.74em", margin: "0" }, callback: async () => {
                                api.v1.ui.toast("Picking an outfit\u2026", { type: "info" });
                                const t = await ensureDailyOutfit(lorebookId, name, true, draft.fields.clothing);
                                if (t) await reopenTyped(); else api.v1.ui.toast("Could not pick one. Describe their style above.", { type: "warning" });
                            } })
                        ]
                    }));
                }
            }
        }
    }
    if (part !== "looks") content.push(api.v1.ui.part.text({ text: "Stats (1 to 10, blank = not set)", style: { fontSize: "0.82em", fontWeight: "bold", margin: "10px 0 2px" } }));
    for (const id of (part === "looks" ? [] : SHEET_STAT_IDS)) {
        const d = HEX_DIALS.find(x => x.id === id)!;
        content.push(api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "2px 0" },
            content: [
                api.v1.ui.part.text({ text: `${d.label}`, style: { fontSize: "0.82em", width: "80px", margin: "0" } }),
                api.v1.ui.part.text({ text: `${d.lowShort} ↔ ${d.highShort}`, style: { fontSize: "0.7em", opacity: "0.55", flex: "1", margin: "0" } }),
                api.v1.ui.part.textInput({
                    initialValue: typeof draft.stats[id] === "number" ? String(draft.stats[id]) : "",
                    placeholder: "-",
                    onChange: (v: string) => {
                        const n = parseInt(v, 10);
                        delete _badNumbers[d.label];
                        if (!v.trim()) delete draft.stats[id];
                        else if (n >= 1 && n <= 10) draft.stats[id] = n;
                        else _badNumbers[d.label] = true;
                    },
                    style: { width: "52px", margin: "0", padding: "4px 6px", textAlign: "center" }
                })
            ]
        }));
    }
    // 9.1.10: crushes. Adding one saves the sheet so far, so the new row can show.
    if (part !== "looks") {
        content.push(api.v1.ui.part.text({ text: "Crushes (1 butterflies \u2026 10 absolute obsession, blank = none)", style: { fontSize: "0.82em", fontWeight: "bold", margin: "10px 0 2px" } }));
        if (!draft.crushes) draft.crushes = {};
        for (const cid of Object.keys(draft.crushes)) {
            const _crushName = await resolveDisplayName(cid);
            content.push(api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "2px 0" },
                content: [
                    api.v1.ui.part.text({ text: _crushName, style: { fontSize: "0.82em", flex: "1", margin: "0" } }),
                    api.v1.ui.part.textInput({
                        initialValue: String(draft.crushes[cid]),
                        placeholder: "-",
                        onChange: (v: string) => {
                            const n = parseInt(v, 10);
                            delete _badNumbers[_crushName];
                            if (!v.trim() || n === 0) delete draft.crushes![cid];
                            else if (n >= 1 && n <= 10) draft.crushes![cid] = n;
                            else _badNumbers[_crushName] = true;
                        },
                        style: { width: "52px", margin: "0", padding: "4px 6px", textAlign: "center" }
                    })
                ]
            }));
        }
        if (Object.keys(draft.crushes).length < CRUSH_MAX) content.push(api.v1.ui.part.button({
            text: "+ Add a crush", style: { width: "100%", padding: "5px", margin: "2px 0 0", fontSize: "0.82em" },
            callback: async () => {
                await openCrushPicker(`Who does ${name} have a crush on?`, lorebookId, Object.keys(draft.crushes || {}), async (id) => {
                    draft.crushes = { ...(draft.crushes || {}), [id]: 3 };
                    draft.auto = false;
                    await saveCharacterSheet(lorebookId, draft);
                    await saveInboxDraft();
                    api.v1.ui.toast("Crush added (level 3). The sheet is saved.", { type: "info" });
                    await reopen();
                });
            }
        }));
    }
    if (_inboxContact) {
        content.push(api.v1.ui.part.text({ text: "Texts out of the blue", style: { fontSize: "0.82em", fontWeight: "bold", margin: "10px 0 2px" } }));
        content.push(api.v1.ui.part.checkboxInput({
            label: `${name} may text you first`,
            initialValue: inboxDraft.on,
            onChange: (v: boolean) => { inboxDraft.on = v; }
        }));
        const _rateReadout = "sheet-inbox-rate-readout";
        content.push(api.v1.ui.part.sliderInput({
            label: "How often",
            initialValue: Math.max(0, ACTIVITY_RATE_STEPS.indexOf(inboxDraft.rate)),
            min: 0, max: ACTIVITY_RATE_STEPS.length - 1, step: 1,
            style: { width: "100%", margin: "2px 0 0" },
            onChange: (v: number) => {
                const i = Math.max(0, Math.min(ACTIVITY_RATE_STEPS.length - 1, Math.round(Number(v) || 0)));
                inboxDraft.rate = ACTIVITY_RATE_STEPS[i];
                void api.v1.ui.updateParts([{ id: _rateReadout, text: messengerInboxRateLabel(inboxDraft.rate) } as any]);
            }
        }));
        content.push(api.v1.ui.part.text({ id: _rateReadout, text: messengerInboxRateLabel(inboxDraft.rate), style: { fontSize: "0.75em", opacity: "0.75", margin: "0 0 2px" } }));
        content.push(api.v1.ui.part.text({
            text: "Ticked: from time to time, background activity lets them start a chat by themselves. \"How often\" compares them with your other contacts and matters only while the box is ticked. The filter button next to Messenger in Settings › Background Activity shows the same box.",
            style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 4px", lineHeight: "1.4" }
        }));
    }
    content.push(api.v1.ui.part.row({
        style: { gap: "8px", margin: "12px 0 0" },
        content: [
            api.v1.ui.part.button({ text: "Delete sheet", style: { padding: "8px 10px", fontSize: "0.82em" },
                callback: async () => { await saveCharacterSheet(lorebookId, null); try { await handle?.close(); } catch {} if (parentReopen) await parentReopen(); } }),
            api.v1.ui.part.button({ text: "Save", style: { flex: "1", padding: "8px", fontWeight: "bold" },
                callback: async () => {
                    if (Object.keys(_badNumbers).length) { api.v1.ui.toast(`Use a number from 1 to 10, or leave it blank: ${Object.keys(_badNumbers).join(", ")}.`, { type: "warning" }); return; }
                    draft.auto = false;
                    await saveCharacterSheet(lorebookId, sheetHasContent(draft) ? draft : null);
                    await saveInboxDraft();
                    // 9.1.6: a sheet with no personality or background text goes after the entry (loreEntriesForContext).
                    api.v1.ui.toast(!draft.replace ? "Sheet saved." : sheetCanReplaceEntry(draft) ? "Sheet saved. It now stands in for the lorebook entry." : "Sheet saved. It has no personality or background text, so it goes after the lorebook entry.", { type: "success" });
                    try { await handle?.close(); } catch {}
                    if (parentReopen) await parentReopen();
                } })
        ]
    }));
    handle = await navModalOpen({ title: part === "who" ? `${name}: personality and stats` : part === "looks" ? `${name}: appearance and clothing` : `${name}: character sheet`, size: "medium", content });
}

async function buildAppendLorePreciseReferenceRow(
    characterId: string,
    appendValue: boolean,
    onAppendChange: (val: boolean) => void | Promise<void>,
    onPreciseRefParentReopen?: () => Promise<void>
): Promise<UIPart> {
    const refs = await getImageReferencesStore();
    const ref = refs[characterId];
    const border = preciseReferenceButtonBorder(ref);
    const _sheetHas = sheetHasContent(await getCharacterSheet(characterId));
    return api.v1.ui.part.row({
        // 9.1.11: in a narrow window the two buttons go to the next line, and the label stays whole.
        style: { alignItems: "center", gap: "8px", margin: "4px 0 0", width: "100%", flexWrap: "wrap" },
        content: [
            api.v1.ui.part.checkboxInput({
                label: "Append Lorebook Traits",
                initialValue: appendValue,
                style: { background: "transparent", border: "none", flexGrow: "1", margin: "0", minWidth: "210px" },
                onChange: async (val) => { await onAppendChange(val); }
            }),
            api.v1.ui.part.button({
                iconId: "image",
                text: "Precise Reference",
                style: {
                    margin: "0", padding: "4px 8px", flexShrink: "0",
                    border: border || "1px solid transparent",
                    borderRadius: "4px", fontSize: "0.85em"
                },
                callback: async () => {
                    await openPreciseReferenceModal(characterId, onPreciseRefParentReopen);
                }
            }),
            api.v1.ui.part.button({
                iconId: "file-text",
                text: "Sheet",
                style: {
                    margin: "0", padding: "4px 8px", flexShrink: "0",
                    border: _sheetHas ? "1px solid rgba(120,200,255,0.8)" : "1px solid transparent",
                    borderRadius: "4px", fontSize: "0.85em"
                },
                callback: async () => {
                    const st = await getChatState();
                    const c = st.contacts.find(x => x.lorebookId === characterId);
                    await openCharacterSheetModal(characterId, c?.displayName || characterId, onPreciseRefParentReopen);
                }
            })
        ]
    });
}

