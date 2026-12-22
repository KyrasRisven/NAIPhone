// ── Clickr: Oopsie context strip ────────────────────────────────────────────
function _stripOopsieContext(
    messages: {role: string; content?: string}[],
    keepTranscript: boolean
): {role: string; content?: string}[] {
    const result = messages.slice(0, -1); // remove last instruction message
    for (let i = result.length - 1; i >= 0; i--) {
        // Remove thought blocks from assistant messages
        if (result[i].role === 'assistant' && (result[i].content || '').includes('⟅THOUGHT:')) {
            const cleaned = (result[i].content || '')
                .replace(/⟅THOUGHT:[\s\S]*?⟆\n?/g, '')
                .trim();
            if (!cleaned) {
                result.splice(i, 1);
                continue;
            }
            result[i] = { ...result[i], content: cleaned };
        }
        if (result[i].role === 'user') {
            const parts = (result[i].content || '').split('\n\n');
            const filtered = parts.filter(p => {
                if (p.startsWith('[ Social Media Transcript ]') || p.startsWith('## Recent Scrollr Posts')) return false;
                if (/^\[ .+?'s Bloomr Dating App Profile \]/.test(p)) return false;
                if (!keepTranscript && (p.startsWith('[ Recent Messages Transcript') || /^## (?:Private SMS|In-Person|Voice Call|Group SMS|In-Person Group) Transcript\b/.test(p))) return false;
                return true;
            });
            const newContent = filtered.join('\n\n').trim();
            if (newContent) {
                result[i] = { ...result[i], content: newContent };
            } else {
                result.splice(i, 1);
            }
        }
    }
    return result;
}

