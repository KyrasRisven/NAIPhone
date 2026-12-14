// ============================================================================
// UI: avatar placeholder
// ============================================================================

// ── Avatar SVG placeholder ────────────────────────────────────────────────────
// Generates a circular SVG with an initial letter.
// Font: Georgia → "Times New Roman" → serif — universally available on all platforms.
// overrideColor is a hex string; if absent, hue is derived from the letter code.
function makeAvatarSvg(letter: string, size: number, overrideColor?: string): string {
    let bg: string;
    if (overrideColor) {
        bg = overrideColor;
    } else {
        const rawHue = (letter.charCodeAt(0) * 47) % 290;
        const hue = rawHue + 30;
        bg = `hsl(${hue},38%,36%)`;
    }
    const fs = Math.round(size * 0.46);
    return `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
        `<rect width="${size}" height="${size}" fill="${bg}"/>` +
        `<text x="${size/2}" y="${size/2}" text-anchor="middle" dominant-baseline="central" ` +
        `font-family="Georgia,&quot;Times New Roman&quot;,serif" font-size="${fs}" font-weight="700" fill="white">${letter}</text>` +
        `</svg>`
    )}`;
}

// Resolves avatar background color.
// Priority: manually set contact.avatarColor > lorebook auto-parse.
// This ensures the user's manual color selection always wins.
async function resolveAvatarColor(contact: ChatContact): Promise<string | undefined> {
    if (contact.isGroup) return undefined;
    // Manual override always wins
    if (contact.avatarColor) return contact.avatarColor;
    // Protagonist gets a neutral grey by default (no lorebook to parse)
    if (contact.lorebookId === PROTAGONIST_ID) return "#888888";
    // Fall back to lorebook auto-parse
    try {
        const entries = await getLorebookEntriesBrief();
        const entry = entries.find(e => e.id === contact.lorebookId);
        if (entry && entry.text) {
            const parsed = parseAvatarColor(entry.text);
            if (parsed) return parsed;
        }
    } catch(e) {}
    return undefined;
}

