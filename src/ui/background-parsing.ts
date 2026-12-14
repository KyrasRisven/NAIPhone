// ── UI: background parsing ──────────────────────────────────────────────────
function extractSvgFillColor(svgText: string): string | null {
    // Try to extract fill color from SVG: fill='#...' or fill="#..."
    // Decode URL-encoded entities like %23 -> #
    let decoded = "";
    try {
        decoded = decodeURIComponent(svgText);
    } catch {
        decoded = svgText; // fallback if decoding fails
    }
    const match = decoded.match(/fill=['"]([#\w]+)['"]/i);
    return match?.[1] || null;
}

function decodeSvgDataUri(source: string): string | null {
    if (!/^data:image\/svg\+xml/i.test(source)) return null;
    const comma = source.indexOf(',');
    if (comma === -1) return null;
    const payload = source.slice(comma + 1);
    const isBase64 = /;base64,/i.test(source);
    if (!isBase64) {
        try {
            return decodeURIComponent(payload);
        } catch {
            return payload;
        }
    }

    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const map: Record<string, number> = {};
    for (let i = 0; i < chars.length; i++) map[chars[i]] = i;
    const clean = payload.replace(/\s/g, "");
    const bytes: number[] = [];
    for (let i = 0; i < clean.length; i += 4) {
        const a = map[clean[i]] ?? 0;
        const b = map[clean[i + 1]] ?? 0;
        const c = map[clean[i + 2]] ?? 0;
        const d = map[clean[i + 3]] ?? 0;
        bytes.push((a << 2) | (b >> 4));
        if (clean[i + 2] !== "=") bytes.push(((b & 0xf) << 4) | (c >> 2));
        if (clean[i + 3] !== "=") bytes.push(((c & 0x3) << 6) | d);
    }
    return _decodeUtf8Bytes(new Uint8Array(bytes));
}

function buildRepeatedSvgBackgroundImage(source: string, bgColor?: string, fgColor?: string): string {
    const decoded = decodeSvgDataUri(source);
    if (!decoded) return source;

    const svgMatch = decoded.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
    if (!svgMatch) return source;

    const attrs = svgMatch[1] || "";
    const inner = svgMatch[2] || "";
    const viewBox = attrs.match(/\bviewBox=['"]([^'"]+)['"]/i)?.[1]?.trim() || "";
    const widthAttr = attrs.match(/\bwidth=['"]?([0-9.]+)(?:px)?['"]?/i)?.[1] || "";
    const heightAttr = attrs.match(/\bheight=['"]?([0-9.]+)(?:px)?['"]?/i)?.[1] || "";
    const viewBoxParts = viewBox.split(/[\s,]+/).map(Number).filter(n => !Number.isNaN(n));
    const intrinsicWidth = Math.max(1, Number(viewBoxParts[2] || widthAttr || 512));
    const intrinsicHeight = Math.max(1, Number(viewBoxParts[3] || heightAttr || 512));
    const baseTileScale = 512 / Math.max(intrinsicWidth, intrinsicHeight);
    const baseTileWidth = Math.max(1, Math.round(intrinsicWidth * baseTileScale));
    const baseTileHeight = Math.max(1, Math.round(intrinsicHeight * baseTileScale));

    // width/height act as explicit scale controls: 100=1x, 50=0.5x, 200=2x.
    const scaleX = Math.max(0.01, Number(widthAttr || 100) / 100);
    const scaleY = Math.max(0.01, Number(heightAttr || 100) / 100);
    const tileWidth = String(Math.max(1, Math.round(baseTileWidth * scaleX)));
    const tileHeight = String(Math.max(1, Math.round(baseTileHeight * scaleY)));
    const tileViewBox = viewBox || `0 0 ${intrinsicWidth} ${intrinsicHeight}`;

    // Build gradients layer if bgColor and fgColor provided
    let gradientDefsAndRect = "";
    if (bgColor && fgColor) {
        // Top-left to bottom-right (160deg): x1="32.9%" y1="3%" x2="67.1%" y2="97%"
        // Interpolate 50% from bgColor towards fgColor for the gradient start
        const gradientColor = getInterpolatedColor(bgColor, fgColor, 0.5);
        gradientDefsAndRect = `<defs><linearGradient id="chat-bg-gradient" x1="32.9%" y1="3%" x2="67.1%" y2="97%"><stop offset="0%" style="stop-color:${gradientColor}" /><stop offset="100%" style="stop-color:${bgColor}" /></linearGradient></defs><rect width="1200" height="1200" fill="url(#chat-bg-gradient)"/>`;
    }

    const wrapped = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" preserveAspectRatio="xMinYMin slice"><defs><pattern id="chat-bg-tile" patternUnits="userSpaceOnUse" width="${tileWidth}" height="${tileHeight}" viewBox="${tileViewBox}">${inner}</pattern></defs>${gradientDefsAndRect}<rect width="1200" height="1200" fill="url(#chat-bg-tile)"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(wrapped)}`;
}

function parseBackgroundInput(rawInput: string, currentThemeBg: string, currentThemeBorder: string): ParsedBackground {
    const _raw = rawInput.trim();
    if (!_raw) return { bgColor: currentThemeBg, fgColor: currentThemeBorder, pattern: "", error: "Background value is empty." };

    // Try to parse as CSS block with background-color + background-image
    const bgColorMatch = _raw.match(/background-color\s*:\s*([^;]+)\s*;?/i);
    const bgImageMatch = _raw.match(/background-image\s*:\s*url\(\s*(?:(['"])([\s\S]*?)\1|([^)]*))\s*\)\s*;?/i);
    
    const extractedColor = bgColorMatch ? bgColorMatch[1].trim() : null;
    const extractedSource = bgImageMatch ? (bgImageMatch[2] || bgImageMatch[3] || "").trim() : null;

    // Fallback: if no matches, try as raw SVG data
    const source = extractedSource || _raw;
    let fgColor = extractedColor || null;

    // Validate SVG
    const _isSvgDataLike = (v: string) => /^data:image\/svg\+xml/i.test(v);
    const _isSvgHttpLike = (v: string) => /^https?:\/\/[^\s]+\.svg(\?.*)?$/i.test(v);

    if (!_isSvgDataLike(source) && !_isSvgHttpLike(source)) {
        // Check if it's just a hex color
        if (/^#[a-f0-9]{3}([a-f0-9]{3})?$/i.test(source)) {
            return { bgColor: source, fgColor: source, pattern: "", error: undefined };
        }
        return { bgColor: currentThemeBg, fgColor: currentThemeBorder, pattern: "", error: "Invalid format. Use CSS block with background-color + background-image: url(...), or data:image/svg+xml, or #hex color." };
    }

    // Parse SVG data
    if (_isSvgDataLike(source)) {
        try {
            const _decoded = decodeSvgDataUri(source);
            if (!_decoded) throw new Error("missing data payload");
            if (!/<svg[\s>]/i.test(_decoded)) throw new Error("not an svg payload");
            
            // Extract fill color from decoded SVG
            const svgFillColor = extractSvgFillColor(_decoded);
            if (svgFillColor && /^#[a-f0-9]{3}([a-f0-9]{3})?$/i.test(svgFillColor)) {
                fgColor = svgFillColor;
            }
        } catch (e) {
            return { bgColor: currentThemeBg, fgColor: currentThemeBorder, pattern: "", error: `Unable to parse SVG data: ${String(e).slice(0, 60)}` };
        }
    }

    // Determine final colors
    const finalFgColor = fgColor || currentThemeBorder;
    const finalBgColor = extractedColor || (fgColor ? lightenColor(fgColor, 25) : currentThemeBg);

    return { bgColor: finalBgColor, fgColor: finalFgColor, pattern: source, error: undefined };
}

// Centralised UI for all user preferences stored in "user_preferences" storage.
// Opens from both the contact-list screen (⚙️ button) and the chat header (⚙️ in left grid).
// Opens the main ⚙️ Settings modal covering image tags, protagonist name, theme, CoT, presets.
// _forcedActivePreset bypasses preset auto-detection on reopen after a preset slot click.
// 9.1.0: shared (the gallery's Go to message used it from outside Settings,
// where it did not exist).
function clampUiMessageLimit(value: number): number { return Math.max(12, Math.min(128, Math.trunc(value))); }

