// ── Messenger: texting style ────────────────────────────────────────────────
//
// Models write immaculate prose by default, which is wrong for SMS. Almost
// nobody texts in complete sentences with correct apostrophes.
//
// A five-point scale rather than a switch, because the interesting settings are
// the middle ones — a character who texts carefully but not formally reads very
// differently from one who is sloppy on purpose.
//
// Per contact, with -1 meaning "use the app-wide default". Same shape as the
// Camera's Model toggle: set a house style once, override the people who differ.
const TEXTING_STYLE_DEFAULT = -1;

const TEXTING_STYLE_LABEL: string[] = [
    "Barely literate", "Sloppy", "Casual", "Careful", "Immaculate"
];

const TEXTING_STYLE_RULE: string[] = [
    // 0
    "Texts like someone who cannot be bothered. No capital letters at all. Almost no punctuation. "
    + "Heavy shorthand: u, ur, r, k, ye, nah, idk, wyd, tbh, lmao. Words run together or get cut short. "
    + "Frequent typos left uncorrected. Often just one or two words.",
    // 1
    "Texts sloppily. Mostly lowercase, apostrophes usually missing (dont, im, thats, cant). "
    + "Light shorthand: idk, tbh, ngl, lol. Sentences often clipped or unfinished. Occasional typo left alone. "
    + "Punctuation only where it changes meaning.",
    // 2
    "Texts naturally. Sentence case is inconsistent, contractions are normal, some apostrophes go missing. "
    + "Occasional lowercase start. Short messages. Rare typo. No formal punctuation \u2014 dashes and ellipses "
    + "over semicolons, and full stops are often dropped at the end.",
    // 3
    "Texts carefully but not formally. Proper spelling and capitalisation, contractions used normally, "
    + "punctuation correct but relaxed. No slang shorthand. Still clearly a text message, not an email.",
    // 4
    "Texts with immaculate grammar. Complete sentences, correct punctuation and capitalisation throughout, "
    + "no abbreviations, no slang. Writes a text the way they would write a letter."
];

async function getGlobalTextingStyle(): Promise<number> {
    const v = await getConfigValue("texting_style");
    const n = typeof v === "number" ? Math.trunc(v) : 2;
    return Math.max(0, Math.min(4, n));
}

// The level actually in force for a contact, resolving "use the default".
async function resolveTextingStyle(contact: ChatContact | null | undefined): Promise<number> {
    const own = contact && typeof contact.textingStyle === "number" ? Math.trunc(contact.textingStyle) : TEXTING_STYLE_DEFAULT;
    if (own >= 0 && own <= 4) return own;
    return await getGlobalTextingStyle();
}

