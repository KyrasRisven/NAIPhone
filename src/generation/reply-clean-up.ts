// ── Generation: reply clean-up ──────────────────────────────────────────────
// 9.1.4: also removes unopened </think> tags, empty think pairs and truncated blocks that leaked into comments, Do lines and snapshot text.
// Removes leaked reasoning scaffolding from a model reply. Reasoning models sometimes emit an
// UNOPENED "</think>" (draft text before it), empty "<think></think>" pairs, or a truncated
// "<think>..." block. Well-formed blocks are removed first; of what is left, the real reply is
// whatever follows the LAST unmatched closing tag.
function stripReasoningArtifacts(text: string): string {
    let out = String(text || "")
        .replace(/<(think|thinking|reasoning|redacted_thinking)>[\s\S]*?<\/\1>/gi, "");   // well-formed (incl. empty) blocks
    const closeRe = /<\/(?:think|thinking|reasoning|redacted_thinking)>/gi;
    let lastEnd = -1, m: RegExpExecArray | null;
    while ((m = closeRe.exec(out)) !== null) lastEnd = m.index + m[0].length;
    if (lastEnd !== -1) out = out.slice(lastEnd);
    out = out
        .replace(/<(think|thinking|reasoning|redacted_thinking)>[\s\S]*$/gi, "")   // truncated, never-closed block
        .replace(/<\/?(?:think|thinking|reasoning|redacted_thinking)\s*\/?>/gi, "") // any stray tag
        .replace(/\u27c5\s*THOUGHT\s*:[\s\S]*?(?:\u27c6|$)/gi, "")
        .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "");
    return out.trim();
}

function stripThinkBlocks(text: string): string {
    let out = String(text || "").trim();
    const end = out.lastIndexOf("</think>");
    if (end !== -1) out = out.substring(end + 8).trim();
    else out = out.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").trim();
    return out.replace(/<\/?think>/gi, "").replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "").trim();
}

function _stripThoughtBlocksFromReply(text: string): string {
    let out = String(text || "");
    const endIdx = out.lastIndexOf("</think>");
    if (endIdx !== -1 && !/<think>/i.test(out.slice(0, endIdx))) {
        out = out.slice(endIdx + 8);
    }
    return out
        .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "")
        .replace(/<\/?think>/gi, "")
        .replace(/<\/?redacted_thinking>/gi, "")
        .replace(/⟅\s*THOUGHT\s*:[\s\S]*?(?:⟆|$)/gi, "")
        .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "")
        .trim();
}

