import { transform } from "sucrase";

const GLUED_KEYWORD_RE = /\b(typeof|return|await|new|delete|void|throw|case|in|of|instanceof|yield|else|do)(_optionalChain|_nullishCoalesce|_asyncOptionalChain|_asyncNullishCoalesce)\b/g;

function unquoteYaml(val) {
    const t = String(val || "").trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
        const inner = t.slice(1, -1);
        if (t.startsWith('"')) {
            return inner
                .replace(/\\n/g, "\n")
                .replace(/\\r/g, "\r")
                .replace(/\\t/g, "\t")
                .replace(/\\"/g, '"')
                .replace(/\\\\/g, "\\");
        }
        return inner.replace(/''/g, "'");
    }
    return t;
}

function coerceConfigDefault(item) {
    if (item.default === undefined) return item;
    if (typeof item.default !== "string") return item;
    if (item.type === "boolean") {
        item.default = item.default.toLowerCase() === "true";
    } else if (item.type === "int" || item.type === "integer") {
        const n = parseInt(item.default, 10);
        if (!Number.isNaN(n)) item.default = n;
    } else if (item.type === "number" || item.type === "float") {
        const n = parseFloat(item.default);
        if (!Number.isNaN(n)) item.default = n;
    }
    return item;
}

/**
 * Parses the NovelAI YAML frontmatter block inside `/*--- ... ---*\/`.
 * Supports top-level scalar fields and the `config:` list including
 * `|-` / `|` multiline block scalars.
 */
export function parseScriptHeader(rawSource) {
    const startIdx = rawSource.indexOf("/*---");
    const endIdx = rawSource.indexOf("---*/");
    if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
        return {
            compatibilityVersion: "naiscript-1.0",
            id: "",
            name: "",
            version: "",
            author: "",
            description: "",
            memoryLimit: 16,
            config: [],
            raw: "",
            bodyStart: 0
        };
    }

    const raw = rawSource.slice(startIdx + 5, endIdx);
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    const header = {
        compatibilityVersion: "naiscript-1.0",
        id: "",
        name: "",
        version: "",
        author: "",
        description: "",
        memoryLimit: 16,
        config: [],
        raw: raw.trim(),
        bodyStart: endIdx + 5
    };

    let inConfig = false;
    let currentItem = null;
    let blockKey = null;
    let blockMode = null;
    let blockIndent = 0;
    let blockLines = [];

    const flushBlock = () => {
        if (!blockKey) return;
        const text = blockMode === "|-"
            ? blockLines.join("\n").replace(/\n+$/, "")
            : blockLines.join("\n") + "\n";
        if (currentItem) {
            currentItem[blockKey] = text;
        } else {
            header[blockKey] = text;
        }
        blockKey = null;
        blockMode = null;
        blockIndent = 0;
        blockLines = [];
    };

    const flushItem = () => {
        flushBlock();
        if (currentItem) {
            header.config.push(coerceConfigDefault(currentItem));
            currentItem = null;
        }
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if (blockKey) {
            const indent = line.length - line.trimStart().length;
            if (trimmed === "") {
                blockLines.push("");
                continue;
            }
            if (blockIndent === 0 && indent > 0) {
                blockIndent = indent;
            }
            if (indent >= blockIndent && blockIndent > 0) {
                blockLines.push(line.slice(blockIndent));
                continue;
            }
            flushBlock();
        }

        if (!trimmed || trimmed.startsWith("#")) continue;

        const indent = line.length - line.trimStart().length;

        if (indent === 0) {
            flushItem();
            inConfig = false;
            const colon = line.indexOf(":");
            if (colon === -1) continue;
            const key = line.slice(0, colon).trim();
            const val = line.slice(colon + 1).trim();
            if (key === "config") {
                inConfig = true;
                continue;
            }
            if (val === "|-" || val === "|") {
                blockKey = key;
                blockMode = val;
                blockIndent = 0;
                blockLines = [];
                continue;
            }
            const parsed = unquoteYaml(val);
            if (key === "memoryLimit" || key === "createdAt" || key === "updatedAt") {
                const n = Number(parsed);
                header[key] = Number.isFinite(n) ? n : parsed;
            } else {
                header[key] = parsed;
            }
            continue;
        }

        if (inConfig) {
            if (trimmed.startsWith("- ")) {
                flushItem();
                currentItem = {};
                const rest = trimmed.slice(2).trim();
                const colon = rest.indexOf(":");
                if (colon !== -1) {
                    const key = rest.slice(0, colon).trim();
                    const val = rest.slice(colon + 1).trim();
                    if (val === "|-" || val === "|") {
                        blockKey = key;
                        blockMode = val;
                        blockIndent = 0;
                        blockLines = [];
                    } else {
                        currentItem[key] = unquoteYaml(val);
                    }
                }
                continue;
            }
            if (currentItem) {
                const colon = trimmed.indexOf(":");
                if (colon === -1) continue;
                const key = trimmed.slice(0, colon).trim();
                const val = trimmed.slice(colon + 1).trim();
                if (val === "|-" || val === "|") {
                    blockKey = key;
                    blockMode = val;
                    blockIndent = 0;
                    blockLines = [];
                } else if (key === "multiline") {
                    currentItem.multiline = val.toLowerCase() === "true";
                } else {
                    currentItem[key] = unquoteYaml(val);
                }
            }
        }
    }

    flushItem();
    return header;
}

/**
 * Strips TypeScript using Sucrase (mirroring NovelAI and tools/check-transpile.js)
 * and checks for glued optional-chain/nullish-coalescing keywords.
 */
export function transpileNaiscript(rawSource, filename = "script.naiscript") {
    const t0 = performance.now();
    const header = parseScriptHeader(rawSource);
    const body = header.bodyStart > 0 ? rawSource.slice(header.bodyStart) : rawSource;
    const warnings = [];

    const out = transform(body, {
        transforms: ["typescript"],
        filePath: filename
    }).code;

    const hits = out.match(GLUED_KEYWORD_RE) || [];
    if (hits.length > 0) {
        const uniq = [...new Set(hits)];
        warnings.push(`Glued keywords detected (${hits.length}): ${uniq.join(", ")}`);
    }

    const transpileMs = Math.round((performance.now() - t0) * 10) / 10;

    return {
        filename,
        header,
        code: out,
        rawSize: Buffer.byteLength(rawSource, "utf8"),
        transpiledSize: Buffer.byteLength(out, "utf8"),
        transpileMs,
        warnings
    };
}
