import { getActiveNodeMobileProfile, MobileProfile } from "./mobile-env";

export const VALID_PART_TYPES = new Set([
    "box",
    "button",
    "checkboxInput",
    "collapsibleSection",
    "column",
    "image",
    "multilineTextInput",
    "numberInput",
    "row",
    "sliderInput",
    "text",
    "textInput"
]);

export const VALID_EXT_TYPES = new Set([
    "toolbarButton",
    "contextMenuButton",
    "toolboxOption",
    "scriptPanel"
]);

const STRING_KEYS = new Set([
    "text",
    "id",
    "title",
    "iconId",
    "placeholder",
    "src",
    "label",
    "alt"
]);

export type ValidationStats = {
    nodes: number;
    callbacks: number;
    bytes: number;
};

export type ValidationResult = {
    valid: boolean;
    errors: string[];
    warnings: string[];
    mobileIssues: string[];
    stats: ValidationStats;
};

function isCbMarker(v: any): boolean {
    return !!v && typeof v === "object" && typeof v.__naiCb === "string";
}

function isNumMarker(v: any): boolean {
    return !!v && typeof v === "object" && typeof v.__naiNum === "string";
}

function formatNumericKeysError(path: string, numericKeys: string[]): string {
    const shown = numericKeys.slice(0, 12).join(", ");
    const suffix = numericKeys.length > 12 ? `, ... (+${numericKeys.length - 12} more)` : "";
    return `${path} has unexpected keys: ${shown}${suffix}`;
}

export function validateUiTree(
    kind: "window" | "modal" | "register" | "updateParts",
    payload: any,
    opts: { strict?: boolean; mobile?: MobileProfile | null; mobileAuditOnly?: boolean } = {}
): ValidationResult {
    const strict = opts.strict !== false;
    const mobile = opts.mobile !== undefined ? opts.mobile : getActiveNodeMobileProfile();
    const env = (globalThis as any)?.process?.env;
    const auditOnly = opts.mobileAuditOnly ?? (env?.NAI_SANDBOX_MOBILE_AUDIT === "1");
    const errors: string[] = [];
    const warnings: string[] = [];
    const mobileIssues: string[] = [];
    const stats: ValidationStats = { nodes: 0, callbacks: 0, bytes: 0 };
    const seenIds = new Set<string>();

    const parsePx = (v: any): number | null => {
        if (typeof v !== "string" && typeof v !== "number") return null;
        const m = /^(\d+(?:\.\d+)?)px$/.exec(String(v).trim());
        return m ? Number(m[1]) : null;
    };

    const parseFontPx = (v: any): number | null => {
        if (v === undefined || v === null || v === "") return null;
        const s = String(v).trim();
        const px = /^(\d+(?:\.\d+)?)px$/i.exec(s);
        if (px) return Number(px[1]);
        const em = /^(\d+(?:\.\d+)?)(?:em|rem)$/i.exec(s);
        if (em) return Number(em[1]) * 16;
        return null;
    };

    const parseHorizontalPad = (style: Record<string, any> | undefined): number => {
        if (!style) return 0;
        let total = 0;
        const pl = parsePx(style.paddingLeft);
        const pr = parsePx(style.paddingRight);
        if (pl !== null) total += pl;
        if (pr !== null) total += pr;
        if (pl === null && pr === null && style.padding !== undefined) {
            const parts = String(style.padding).trim().split(/\s+/).map(parsePx);
            if (parts.length === 1 && parts[0] !== null) total = parts[0] * 2;
            else if ((parts.length === 2 || parts.length === 3) && parts[1] !== null) total = parts[1] * 2;
            else if (parts.length >= 4 && parts[1] !== null && parts[3] !== null) total = parts[1] + parts[3];
        }
        return total;
    };

    const recordMobile = (msg: string, hard = true) => {
        if (mobileIssues.length < 100) mobileIssues.push(msg);
        warnings.push(msg);
        if (hard && !auditOnly) pushError(msg);
    };

    try {
        stats.bytes = JSON.stringify(payload).length;
    } catch {
        stats.bytes = 0;
    }

    const pushError = (msg: string) => {
        if (errors.length < 40) errors.push(msg);
    };

    const validateStyle = (style: any, path: string) => {
        if (style === undefined || style === null) return;
        if (typeof style !== "object" || Array.isArray(style)) {
            pushError(`${path}: style must be a plain object`);
            return;
        }
        const keys = Object.keys(style);
        const numericKeys = keys.filter((k) => /^\d+$/.test(k));
        if (numericKeys.length) {
            pushError(formatNumericKeysError(`${path}.style`, numericKeys));
        }
        for (const k of keys) {
            const v = style[k];
            if (v !== null && v !== undefined && typeof v === "object") {
                pushError(`${path}.style.${k}: style value must be a string or number, got ${Array.isArray(v) ? "array" : "object"}`);
            }
        }
    };

    const validatePart = (node: any, path: string, checkDupIds: boolean) => {
        if (node === null || node === undefined || typeof node !== "object" || Array.isArray(node)) {
            pushError(`${path}: expected UI part object, got ${node === null ? "null" : Array.isArray(node) ? "array" : typeof node}`);
            return;
        }

        const keys = Object.keys(node);
        const numericKeys = keys.filter((k) => /^\d+$/.test(k));
        if (numericKeys.length) {
            pushError(formatNumericKeysError(path, numericKeys));
        }

        if (kind !== "updateParts") {
            if (typeof node.type !== "string" || !VALID_PART_TYPES.has(node.type)) {
                pushError(`${path}: invalid UI part type "${String(node.type)}"`);
            }
        } else if (node.type !== undefined && (typeof node.type !== "string" || !VALID_PART_TYPES.has(node.type))) {
            pushError(`${path}: invalid UI part type "${String(node.type)}"`);
        }

        stats.nodes++;

        if (checkDupIds && typeof node.id === "string" && node.id) {
            if (seenIds.has(node.id)) {
                pushError(`${path}: duplicate id "${node.id}" (options has unexpected keys: 0, 1)`);
            } else {
                seenIds.add(node.id);
            }
        }

        if (mobile?.mobile) {
            const st = node.style && typeof node.style === "object" && !Array.isArray(node.style) ? node.style : null;
            if (st) {
                for (const k of ["width", "minWidth"]) {
                    const px = parsePx(st[k]);
                    if (px !== null && px > mobile.viewportWidth) {
                        recordMobile(`mobile: ${path}.style.${k} (${px}px) exceeds viewport (${mobile.viewportWidth}px)`);
                    }
                }
            }
            if (node.type === "row" && st && String(st.flexWrap || "").toLowerCase() === "nowrap" && Array.isArray(node.content) && node.content.length > 0) {
                let sum = parseHorizontalPad(st);
                const gapPx = parsePx(st.gap) || 0;
                sum += gapPx * Math.max(0, node.content.length - 1);
                for (const child of node.content) {
                    const cst = child && typeof child === "object" && child.style && typeof child.style === "object" ? child.style : null;
                    const cw = cst ? (parsePx(cst.minWidth) ?? parsePx(cst.width) ?? 0) : 0;
                    sum += cw;
                }
                if (sum > mobile.viewportWidth) {
                    recordMobile(`mobile: ${path} nowrap row (${sum}px) overflows viewport (${mobile.viewportWidth}px)`);
                }
            }
            if (mobile.minInputFontPx >= 16 && (node.type === "textInput" || node.type === "multilineTextInput" || node.type === "numberInput")) {
                const effPx = st ? parseFontPx(st.fontSize) : null;
                const resolvedPx = effPx !== null ? effPx : 14.08;
                if (resolvedPx < mobile.minInputFontPx) {
                    recordMobile(`mobile: ${path} (${node.type}) effective font-size (${resolvedPx}px) < ${mobile.minInputFontPx}px triggers iOS Safari auto-zoom`);
                }
            }
        }

        for (const k of keys) {
            const v = node[k];
            if (isCbMarker(v)) {
                stats.callbacks++;
                continue;
            }
            if (k === "style") {
                validateStyle(v, path);
                continue;
            }
            if (STRING_KEYS.has(k) && v !== undefined && v !== null && typeof v !== "string") {
                pushError(`${path}.${k}: expected string, got ${Array.isArray(v) ? "array" : typeof v}`);
                continue;
            }
            if (k === "content" && v !== undefined && v !== null) {
                if (!Array.isArray(v)) {
                    pushError(`${path}.content: expected array, got ${typeof v}`);
                } else {
                    for (let i = 0; i < v.length; i++) {
                        validatePart(v[i], `${path}.content[${i}]`, checkDupIds);
                    }
                }
            }
            if (isNumMarker(v) && k !== "initialValue" && k !== "min" && k !== "max" && k !== "step") {
                warnings.push(`${path}.${k}: non-finite number (${v.__naiNum})`);
            }
        }
    };

    if (kind === "window" || kind === "modal") {
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            pushError(`options must be an object`);
        } else {
            const keys = Object.keys(payload);
            const numericKeys = keys.filter((k) => /^\d+$/.test(k));
            if (numericKeys.length) {
                pushError(formatNumericKeysError("options", numericKeys));
            }
            if (payload.title !== undefined && typeof payload.title !== "string") {
                pushError(`options.title: expected string, got ${typeof payload.title}`);
            }
            if (mobile?.mobile) {
                if (kind === "window" && Number(payload.defaultWidth) > mobile.viewportWidth) {
                    recordMobile(`mobile: window defaultWidth (${payload.defaultWidth}px) exceeds ${mobile.label} viewport (${mobile.viewportWidth}px)`);
                }
                if (kind === "modal" && payload.size === "large" && mobile.viewportWidth <= 420) {
                    recordMobile(`mobile: modal size "large" on narrow ${mobile.label} viewport (${mobile.viewportWidth}px)`, false);
                }
            }
            if (payload.content !== undefined) {
                if (!Array.isArray(payload.content)) {
                    pushError(`options.content: expected array, got ${typeof payload.content}`);
                } else {
                    for (let i = 0; i < payload.content.length; i++) {
                        validatePart(payload.content[i], `options.content[${i}]`, true);
                    }
                }
            }
        }
    } else if (kind === "register") {
        if (!Array.isArray(payload)) {
            pushError(`ui.register expects an array of extensions`);
        } else {
            for (let i = 0; i < payload.length; i++) {
                const ext = payload[i];
                const p = `extensions[${i}]`;
                if (!ext || typeof ext !== "object") {
                    pushError(`${p}: expected object`);
                    continue;
                }
                if (typeof ext.type !== "string" || !VALID_EXT_TYPES.has(ext.type)) {
                    pushError(`${p}: invalid extension type "${String(ext.type)}"`);
                }
                if (isCbMarker(ext.callback)) stats.callbacks++;
                if (Array.isArray(ext.content)) {
                    for (let j = 0; j < ext.content.length; j++) {
                        validatePart(ext.content[j], `${p}.content[${j}]`, true);
                    }
                }
            }
        }
    } else if (kind === "updateParts") {
        if (!Array.isArray(payload)) {
            pushError(`ui.updateParts expects an array`);
        } else {
            for (let i = 0; i < payload.length; i++) {
                const item = payload[i];
                const p = `parts[${i}]`;
                if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id) {
                    pushError(`${p}: updateParts entry must have a string id`);
                    continue;
                }
                validatePart(item, p, false);
            }
        }
    }

    const result: ValidationResult = {
        valid: errors.length === 0,
        errors,
        warnings,
        mobileIssues,
        stats
    };

    if (strict && !result.valid) {
        throw new Error(errors[0]);
    }
    return result;
}
