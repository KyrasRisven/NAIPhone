// ── UI: color helpers ───────────────────────────────────────────────────────
type ParsedBackground = {
    bgColor: string;     // Lightened color for background fill
    fgColor: string;     // Pattern color (from fill= or extracted)
    pattern: string;     // SVG source (data: or https://...)
    error?: string;      // Error message if parsing failed
};

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const s = (hex || "").trim();
    const match = s.match(/^#([a-f0-9]{3}|[a-f0-9]{6})$/i);
    if (match) {
        const h = match[1].length === 3 ? match[1].split('').map(c => c + c).join('') : match[1];
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16)
        };
    }
    const mrgb = s.match(/^rgba?\((\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*\d*\.?\d+)?\)$/i);
    if (!mrgb) return null;
    return {
        r: Math.max(0, Math.min(255, Number(mrgb[1]))),
        g: Math.max(0, Math.min(255, Number(mrgb[2]))),
        b: Math.max(0, Math.min(255, Number(mrgb[3])))
    };
}

function rgbToHex(r: number, g: number, b: number, lower = false): string {
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0');
    const out = "#" + toHex(r) + toHex(g) + toHex(b);
    return lower ? out.toLowerCase() : out.toUpperCase();
}

function rgbToHsl01(r: number, g: number, b: number): { h: number; s: number; l: number } {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
    let h = 0;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    return { h, s, l };
}

function hsl01ToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
    const hn = ((h % 360) + 360) % 360;
    const sn = Math.max(0, Math.min(1, s));
    const ln = Math.max(0, Math.min(1, l));
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const hp = hn / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r1 = 0, g1 = 0, b1 = 0;
    if (hp < 1) { r1 = c; g1 = x; }
    else if (hp < 2) { r1 = x; g1 = c; }
    else if (hp < 3) { g1 = c; b1 = x; }
    else if (hp < 4) { g1 = x; b1 = c; }
    else if (hp < 5) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    const m = ln - c / 2;
    return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

function lightenColor(hex: string, percent: number = 25): string {
    return getInterpolatedColor(hex, "#FFFFFF", percent / 100);
}


function getInterpolatedColor(hex1: string, hex2: string, factor: number): string {
    const rgb1 = hexToRgb(hex1);
    const rgb2 = hexToRgb(hex2);
    if (!rgb1 || !rgb2) return hex1;
    const t = Math.max(0, Math.min(1, factor));
    return rgbToHex(
        Math.round(rgb1.r * (1 - t) + rgb2.r * t),
        Math.round(rgb1.g * (1 - t) + rgb2.g * t),
        Math.round(rgb1.b * (1 - t) + rgb2.b * t)
    );
}

// Seeded pseudo-random number generator for deterministic star placement
// Uses hour and a seed index to generate consistent positions
function seededRandom(seed: number): number {
    const x = Math.sin(seed) * 10000;
    return x - Math.floor(x);
}

function mixHexColors(from: string, to: string, t: number): string {
    return getInterpolatedColor(from, to, t).toLowerCase();
}

function getMessageCountBadgeColor(messageCount: number): string {
    const WHITE = "#ffffff";
    const YELLOW = "#facc15";
    const ORANGE = "#f97316";
    const RED = "#ef4444";
    if (messageCount <= 99) return WHITE;
    if (messageCount <= 149) return mixHexColors(WHITE, YELLOW, (messageCount - 100) / 49);
    if (messageCount <= 249) return mixHexColors(YELLOW, ORANGE, (messageCount - 150) / 99);
    if (messageCount <= 500) return mixHexColors(ORANGE, RED, (messageCount - 250) / 250);
    return RED;
}

function getContrastTextColor(background: string, fallback: string = "#FFFFFF"): string {
    const rgb = hexToRgb(background);
    if (!rgb) return fallback;
    const toLinear = (channel: number) => {
        const value = channel / 255;
        return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
    return luminance > 0.45 ? "#111111" : "#F5F5F5";
}

function withAlpha(color: string, alpha: number): string {
    const rgb = hexToRgb(color);
    if (!rgb) return color;
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

