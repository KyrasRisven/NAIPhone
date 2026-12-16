// ── Reply clean-up (shared) ─────────────────────────────────────────────────
// Started in Scrollr; the Camera and background activity use it too, so it is
// in the core and stays in NAIPhone Lite.

/** Canonical Scrollr post layout: prose → hashtags → repaired ⦗⦘ + ⟬⟭ block(s). */
function reassembleScrollrPostWithPrompt(text: string): string {
    const repaired = repairImagePromptBrackets((text || "").trim());
    const block = extractFullPromptBlock(repaired);
    if (!block) return repaired;
    const noPrompt = (repaired.slice(0, block.start) + repaired.slice(block.end)).replace(/\s+$/u, "");
    const hashMatch = noPrompt.match(/(?:\s+#[^\s#]+)+$/u);
    const hashPart = hashMatch ? hashMatch[0].trim() : "";
    const prose = hashPart
        ? noPrompt.slice(0, hashMatch!.index!).replace(/\s+$/u, "")
        : noPrompt;
    const parts: string[] = [prose];
    if (hashPart) parts.push(hashPart);
    if (block.full) parts.push(block.full.trim());
    return parts.filter(Boolean).join("\n\n");
}

// Strips instruction leakage and meta-commentary from a raw Scrollr AI response.
// Scrollr generation does not inject CoT / THOUGHT instructions (unlike Messenger).
// 8.36.0: Scrollr had far thinner clean-up than chats. Thought blocks were only
// removed for Xialong, repeated lines stayed, and the model often carried on as
// several people ("Mia: ...\nJake: ...\nMia: ..."), which reads as someone replying
// to themselves. opts.names lists known people, so a later line opening with
// one of their names ends the text; opts.self strips the author's own label.
function scrollrKnownNames(contacts: ChatContact[]): string[] {
    const out: string[] = [];
    for (const c of contacts || []) {
        for (const nm of [c.displayName, (c as any).fullName]) {
            const t = (typeof nm === "string" ? nm : "").trim();
            if (t && out.indexOf(t) === -1) out.push(t);
            const first = t.split(/\s+/)[0];
            if (first && first.length >= 3 && out.indexOf(first) === -1) out.push(first);
        }
    }
    return out;
}

function cleanScrollrText(text: string, modelCode?: string, opts?: { names?: string[]; self?: string }): string {
    let result = formatRawModelReply(text || "", modelCode || "").trim();
    result = _stripThoughtBlocksFromReply(stripThinkBlocks(stripReasoningArtifacts(result)));
    const _esc = escapeRegExp;
    if (opts && opts.self) {
        result = result.replace(new RegExp("^\\s*@?" + _esc(opts.self.trim()) + "\\s*:\\s*", "i"), "");
    }
    if (opts && Array.isArray(opts.names) && opts.names.length) {
        const nameAlt = opts.names.filter(Boolean).map(_esc).join("|");
        const lines = result.split("\n");
        const labelRe = new RegExp("^\\s*@?(?:" + nameAlt + ")\\s*:", "i");
        let firstSeen = false;
        for (let i = 0; i < lines.length; i++) {
            if (!lines[i].trim()) continue;
            if (!firstSeen) { firstSeen = true; continue; }
            if (labelRe.test(lines[i])) { result = lines.slice(0, i).join("\n").trim(); break; }
        }
    }
    // Repeated lines: keep the first.
    {
        const seen = new Set<string>();
        const kept: string[] = [];
        for (const ln of result.split("\n")) {
            const k = ln.trim().toLowerCase().replace(/\s+/g, " ");
            if (k.length >= 8 && seen.has(k)) continue;
            if (k.length >= 8) seen.add(k);
            kept.push(ln);
        }
        result = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    // The whole text written twice.
    {
        const half = Math.floor(result.length / 2);
        const a = result.slice(0, half).trim(), b = result.slice(half).trim();
        if (a.length >= 20 && a === b) result = a;
    }

    result = result
        .replace(/^\s*\[Instruction:[\s\S]*?(?:\]|$)/gi, "")
        .replace(/^\s*(?:Comment|Post):\s*/i, "")
        .trim();

    const cutoffMatch = result.match(/\n\n\[|\n\n---|^\s*\[Narrative|^\s*\[Character/i);
    if (cutoffMatch && cutoffMatch.index !== undefined) {
        result = result.substring(0, cutoffMatch.index).trim();
    }

    // Discard suspected leaked raw analysis — very long text heavy with markdown headers
    if (result.length > 350 && (result.startsWith("**") || (result.match(/\*\*[^*]{1,30}\*\*/g) || []).length >= 3)) return "";
    // 9.1.6: some models (GLM 4.6 seen) repeat the prompt back as the post ("--- Character: Mira ---",
    // "[ SYSTEM INSTRUCTION ]", "Instruction: Roleplay as ..."). A post never holds these markers, so the
    // whole reply counts as empty and the callers retry or give up.
    if (isScrollrPromptEcho(result)) return "";

    return result.trim();
}

// 9.1.6: true when a reply holds two or more prompt markers, or starts with one.
function isScrollrPromptEcho(text: string): boolean {
    const t = String(text || "");
    if (!t) return false;
    const markers = [
        /^\s*---\s*Character\s*:/im,
        /\[\s*SYSTEM INSTRUCTION\s*\]/i,
        /^\s*Instruction\s*:\s*Roleplay as/im,
        /\[\s*Current (?:Phone Time|location of)\b/i,
        /\[\s*(?:IMAGE SENDING PROTOCOL|Private SMS Thread)\b/i,
        /defined in the Lorebook\/Memory/i,
        /Context\s*:\s*Smartphone Social Media App/i
    ];
    let hits = 0;
    for (const re of markers) if (re.test(t)) hits++;
    return hits >= 2 || /^\s*(?:---\s*Character\s*:|\[\s*SYSTEM INSTRUCTION)/i.test(t);
}


