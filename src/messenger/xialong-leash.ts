// ── Messenger: Xialong leash ────────────────────────────────────────────────
//
// Xialong breaks the texting format more often than GLM: it leaks its thinking,
// writes image tags as plain text, puts names or other people's lines into a
// message, slips into notes about the scene, and drifts out of character.
// For Xialong chat replies:
//   1. a short "who you are" anchor goes at the very end of the prompt, where
//      the model pays most attention;
//   2. each reply is checked; a broken first try is thrown away and retried
//      once with a note naming what went wrong;
//   3. whatever is still broken on the second try is cleaned out.

// The last thing Xialong reads: who it is and what matters for this reply.
async function xialongAnchor(contact: ChatContact, contactName: string, personaName: string, opts?: { inPerson?: boolean; onCall?: boolean; enableCoT?: boolean; extraLines?: boolean; actionOnly?: boolean }): Promise<string> {
    let core = "";
    try {
        const e = (await getLorebookEntriesBrief()).find((x: any) => x.id === contact.lorebookId);
        core = String((e && e.text) || "").replace(/\s+/g, " ").trim().slice(0, 320);
        if (core.length === 320) core = core.replace(/\s+\S*$/, "") + "…";
    } catch { }
    // 9.1.10: a hexed character is not their written self, so repeating that
    // description as the last thing read pulled them back. Point to the hex instead.
    let hexed = false;
    try { hexed = hexIsActive(await getHex(contact.lorebookId)); } catch { }
    const _onCall = opts?.onCall === true;   // 9.1.12
    const _inPerson = opts?.inPerson === true || _onCall;
    const _hasCoT = opts?.enableCoT === true;
    return [
        `[ FINAL CHECK. You are ${contactName}, ${_onCall ? `on a voice call with ${personaName}` : _inPerson ? `speaking face to face with ${personaName}` : `texting ${personaName}`}.`,
        hexed ? `${contactName} is under the HEX described above: play who they are now, at full strength, not their usual self.` : core ? `${contactName}: ${core}` : "",
        `Stay in ${contactName}'s voice and keep everything that has happened in the story and this chat in mind. Follow the direction notes above.`,
        `Output ONLY ${opts?.actionOnly ? "the one action line" : _inPerson ? "what they say out loud" : "the text message itself"}${opts?.extraLines ? ", and an extra line if a note above needs it" : ""}: no name, no time,${_hasCoT ? "" : " no thoughts,"} no notes,${_inPerson ? "" : " no image tags unless sending a picture,"} and nothing from ${personaName}. ]`
    ].filter(Boolean).join("\n");
}

const XIALONG_TAG_WORDS = /\b(?:rating:\w+|\d(?:girl|boy|other)s?|solo|looking at viewer|masterpiece|best quality|upper body|cowboy shot|full body|close-up|selfie|detailed background|indoors|outdoors|1\.\d+::)\b/gi;

// A line that reads like a tag list: four or more commas and at least two tag
// words, so "ok, ok, fine, here, selfie incoming" is still a message.
function looksLikeTagLine(line: string): boolean {
    if ((line.match(/,/g) || []).length < 4) return false;
    return (line.match(XIALONG_TAG_WORDS) || []).length >= 2;
}

// Names of what is wrong with a Xialong reply; empty when it is fine.
function xialongReplyProblems(text: string, otherNames: string[]): string[] {
    const t = String(text || "");
    const out: string[] = [];
    if (/<\/?think>|⟅|⟆|^\s*\(?\s*(?:thinking|thoughts?|reasoning|inner monologue)\s*[:)]/im.test(t) || /\bTHOUGHT\s*:/.test(t)) out.push("it showed its thinking");
    const prose = t.replace(/⦗[\s\S]*?⦘|⟬[\s\S]*?⟭/g, "");
    if (prose.split("\n").some(looksLikeTagLine)) out.push("it wrote image tags as text");
    if (/(?:^|\n)\s*\[\s*(?:instruction|style|ooc|note|system|scene|narrat\w*|context)\b|\(\s*ooc\b|\booc\s*:|\bas an ai\b|\[\s*end\b/i.test(t)) out.push("it wrote notes instead of a message");
    for (const n of otherNames) {
        if (!n || n.length < 2) continue;
        const rx = new RegExp(`(?:^|\\n)\\s*(?:\\*\\*)?${escapeRegExp(n)}(?:\\*\\*)?\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]`, "i");
        if (rx.test(t)) { out.push("it put names in front of lines or wrote someone else's message"); break; }
    }
    return out;
}

// Best-effort clean-up for a second try that is still broken.
function scrubXialongReply(text: string, otherNames: string[]): string {
    let t = String(text || "");
    t = t.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/⟅[\s\S]*?(?:⟆|$)/g, "").replace(/<\/?think>/gi, "");
    // Cut where another speaker's line starts.
    let cut = t.length;
    for (const n of otherNames) {
        if (!n || n.length < 2) continue;
        const m = t.match(new RegExp(`\\n\\s*(?:\\*\\*)?${escapeRegExp(n)}(?:\\*\\*)?\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]`, "i"));
        if (m && m.index !== undefined && m.index > 0) cut = Math.min(cut, m.index);
    }
    t = t.slice(0, cut);
    // Notes in brackets go; the message around them stays.
    t = t.replace(/\[\s*(?:instruction|style|ooc|note|system|scene|narrat\w*|context|end)\b[^\]\n]*\]/gi, "").replace(/\(\s*ooc\b[^)\n]*\)/gi, "");
    // A name (and time) in front of the message.
    for (const n of otherNames) {
        if (!n || n.length < 2) continue;
        t = t.replace(new RegExp(`^\\s*(?:\\*\\*)?${escapeRegExp(n)}(?:\\*\\*)?\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]\\s*`, "i"), "");
    }
    const lines = t.split("\n").filter(l => {
        if (/^\s*\(?\s*(?:thinking|thoughts?|reasoning|inner monologue)\s*[:)]/i.test(l)) return false;
        if (/^\s*\[\s*(?:instruction|style|ooc|note|system|scene|narrat\w*|context|end)\b/i.test(l)) return false;
        if (/^\s*\(\s*ooc\b|^\s*ooc\s*:/i.test(l)) return false;
        if (!/[⦗⦘⟬⟭]/.test(l) && looksLikeTagLine(l)) return false;
        return true;
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
