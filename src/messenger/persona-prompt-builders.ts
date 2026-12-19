// ── Messenger: persona prompt builders ──────────────────────────────────────
const REPLY_VERBOSITY_PRESETS = [4, 8, 16, 24, 32] as const;

// Builds the final persona prompt by injecting contact-specific texting habits.
// Template placeholders:
//   {, expressive emojis/kaomojis} — resolved by callers:
//     personal chat: casualEmoji = type === null ? ", expressive emojis/kaomojis" : ""
//     group chat:    casualEmoji = "" (always stripped — group prompt handles styles per-member)
//   {STYLE_LINE} — emoji type + frequency + roleplay
//   {VERBOSITY} — word limit line from replyVerbosity
//   Legacy placeholders {1} {2} {char_verbosity} {char_roleplay} cleaned up if present
function buildPersonaVerbosityLine(replyVerbosity?: number): string {
    if (replyVerbosity && replyVerbosity > 0) {
        return `Message must be limited to ${replyVerbosity} words.`;
    }
    return "";
}

function formatLlmVerbosityVar(replyVerbosity?: number): string {
    const line = buildPersonaVerbosityLine(replyVerbosity);
    return line ? `${line} ` : "";
}

function buildPersonaStyleLine(
    emojiType: string | null | undefined,
    emojiFrequency: number | undefined,
    allowRoleplay?: boolean
): string {
    const type = emojiType ?? null;
    const freq = emojiFrequency ?? -1;
    const styleParts: string[] = [];

    if (freq === 0) {
        styleParts.push("Do NOT use any emoticons.");
    } else if (type !== null && freq >= 1) {
        let typeStr = "";
        if      (type === 'simple')  typeStr = "Do not use complex emoticons, instead finish sentences with not a period but simple '))' when friendly, happy, flirting, or passive-aggressive, or '((' when annoyed or very sad; combine multiple parentheses to emphasize expression,";
        else if (type === 'eastern') typeStr = "Use only eastern-style text emoticons (kaomoji)";
        else if (type === 'western') typeStr = "Use only western-style simple text emoticons invented with two symbols like :3, 8D, ;], =(, :P, :*";
        else if (type === 'unicode') typeStr = "Use only unicode emoticons";
        let freqStr = "";
        if      (freq === 1) freqStr = " extremely rarely and only when absolutely appropriate.";
        else if (freq === 2) freqStr = " rarely and only when appropriate.";
        else if (freq === 3) freqStr = " occasionally.";
        if (typeStr) styleParts.push(typeStr + freqStr);
    }

    if (allowRoleplay) {
        styleParts.push("In rare occasions include narrative prose or actions (e.g., *sighs*).");
    }

    return styleParts.join(" ");
}

function buildPersonaPrompt(
    template: string,
    emojiType: string | null | undefined,
    emojiFrequency: number | undefined,
    replyVerbosity?: number,
    allowRoleplay?: boolean,
    casualEmoji: string = "",
    injectStyleLine: boolean = true
): string {
    // {, expressive emojis/kaomojis} — value provided by caller
    let result = template.replace(/\{, expressive emojis\/kaomojis\}/g, casualEmoji);

    const styleLine = buildPersonaStyleLine(emojiType, emojiFrequency, allowRoleplay);
    const verbosityLine = buildPersonaVerbosityLine(replyVerbosity);
    const hasStylePlaceholder = /\{STYLE_LINE\}/.test(result);
    const hasVerbosityPlaceholder = /\{VERBOSITY\}/.test(result);
    result = result.replace(/\{STYLE_LINE\}/g, styleLine);
    result = result.replace(/\{VERBOSITY\}/g, verbosityLine);
    if (injectStyleLine && !hasStylePlaceholder && styleLine) {
        result = result ? `${result}\n${styleLine}` : styleLine;
    }
    if (injectStyleLine && !hasVerbosityPlaceholder && verbosityLine) {
        result = result ? `${result}\n${verbosityLine}` : verbosityLine;
    }

    // Strip legacy placeholders if still present in user-edited templates
    result = result.replace(/\{1\}/g, "").replace(/\{2\}/g, "").replace(/\{char_verbosity\}/g, "").replace(/\{char_roleplay\}/g, "");

    // Clean up leftover double-spaces / orphan dots from removed placeholders
    result = result.replace(/  +/g, ' ').replace(/ \./g, '.').replace(/^\s+|\s+$/gm, s => s.includes('\n') ? '\n' : '');
    return result.trim();
}

// Builds the final messaging-app persona instruction block from reusable pieces.
function buildMessagingPersonaInstruction(
    template: string,
    contextLine: string,
    constraintLine: string,
    emojiType: string | null | undefined,
    emojiFrequency: number | undefined,
    replyVerbosity?: number,
    allowRoleplay?: boolean,
    casualEmoji: string = ""
): string {
    let baseInstruction = buildPersonaPrompt(template, emojiType, emojiFrequency, replyVerbosity, allowRoleplay, casualEmoji, false);
    const ctxEsc = escapeRegExp(contextLine || "Context: Smartphone Messaging App.");
    const conEsc = escapeRegExp(constraintLine || "Constraint: Keep replies short (SMS length).");
    baseInstruction = baseInstruction
        .replace(new RegExp(`^\\s*${ctxEsc}\\s*$`, "gim"), "")
        .replace(new RegExp(`^\\s*${conEsc}\\s*$`, "gim"), "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    const blocks = [
        (contextLine || "Context: Smartphone Messaging App.").trim(),
        baseInstruction,
        (constraintLine || "Constraint: Keep replies short (SMS length).").trim()
    ].filter(Boolean);
    return blocks.join("\n");
}

// Builds the final social-media persona instruction block for Scrollr generation.
async function buildScrollrPersonaInstruction(
    template: string,
    emojiType: string | null | undefined,
    emojiFrequency: number | undefined,
    replyVerbosity?: number,
    allowRoleplay?: boolean
): Promise<string> {
    const contextLine = await getLlmInstructionText("scrollr_context");
    const baseInstruction = buildPersonaPrompt(template, emojiType, emojiFrequency, replyVerbosity, allowRoleplay, "");
    const blocks = [
        contextLine,
        baseInstruction
    ].filter(Boolean);
    return blocks.join("\n");
}

