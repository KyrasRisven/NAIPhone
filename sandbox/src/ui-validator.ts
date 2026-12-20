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
    opts: { strict?: boolean } = {}
): ValidationResult {
    const strict = opts.strict !== false;
    const errors: string[] = [];
    const warnings: string[] = [];
    const stats: ValidationStats = { nodes: 0, callbacks: 0, bytes: 0 };
    const seenIds = new Set<string>();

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
        stats
    };

    if (strict && !result.valid) {
        throw new Error(errors[0]);
    }
    return result;
}
