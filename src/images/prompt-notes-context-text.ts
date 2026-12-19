// ── Images: prompt notes & context text ─────────────────────────────────────

// Annotates image prompts in transcript text for better AI readability.
// Replaces \uFEFF[ with a labeled prefix so the AI understands it's an image, not a code block.
// 9.1.11: a rating word must end there. "rating:erotic" became "NSFW, rotic".
function resolveRatingTags(s: string): string {
    return s.replace(/rating:(?:explicit|nsfw|r18\+?|e)(?![a-z0-9+])\s*,?\s*/gi, 'NSFW, ')
             .replace(/rating:(?:questionable|r15\+?|q)(?![a-z0-9+])\s*,?\s*/gi, '0.3::NSFW::, ')
             .replace(/rating:(?:sensitive|suggestive)(?![a-z0-9+])\s*,?\s*/gi, '0.1::NSFW::, ')
             .replace(/rating:(?:safe|sfw|general|g|s)(?![a-z0-9+])\s*,?\s*/gi, '')
             .replace(/,\s*,/g, ',')
             .replace(/^\s*,\s*/, '')
             .trim();
}

/** In model reply image blocks, normalize plain NSFW tag to a rating for storage/context.
 *  9.1.11: by its weight, the other way of resolveRatingTags. A weight of 0 or less asks
 *  for no NSFW, so that tag stays as it is. */
function replaceNsfwTagWithRatingE(block: string): string {
    return (block || "")
        .replace(/(-?)(\d*\.?\d+)::NSFW::/gi, (whole, minus, num) => {
            const w = minus ? 0 : Number(num);
            return !(w > 0) ? whole : w < 0.2 ? "rating:sensitive" : w < 0.7 ? "rating:q" : "rating:e";
        })
        .replace(/(^|,\s*)NSFW(\s*,|\s*$)/gi, "$1rating:e$2");
}

function normalizeModelReplyImagePromptRatings(text: string): string {
    let out = text || "";
    out = out.replace(/(\u2997)([\s\S]*?)(\u2998)/g, (_, open, inner, close) =>
        open + replaceNsfwTagWithRatingE(inner) + close
    );
    out = out.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_, open, inner, close) =>
        open + replaceNsfwTagWithRatingE(inner) + close
    );
    out = out.replace(/\uFEFF\[([\s\S]*?)\]/g, (_, inner) =>
        "\uFEFF[" + replaceNsfwTagWithRatingE(inner) + "]"
    );
    return out;
}

function annotateImagePrompts(text: string, speakerName: string): string {
    let annotated = text;
    // Defensive normalization: model may occasionally mutate [] to 【】/⟦⟧ around attachment labels.
    annotated = annotated
        .replace(/【\s*((?:🖼️|📄)\s[^\]】]*?(?:sends|attached) (?:an image|a document)[^】]*)\s*】/g, '[$1]')
        .replace(/⟦\s*((?:🖼️|📄)\s[^\]⟧]*?(?:sends|attached) (?:an image|a document)[^⟧]*)\s*⟧/g, '[$1]');
    // Unwrap content blocks (new ⟦...⟧ + legacy 【...】) for context text.
    annotated = annotated
        .replace(/(\[\s*(?:🖼️|📄)\s[^\]]*?(?:sends|attached) (?:an image|a document) with content described below\s*\])\s*(?:\u27e6([\s\S]*?)\u27e7|\u3010([\s\S]*?)\u3011)/g, (_m, hdr, b1, b2) => `${hdr}\n${b1 ?? b2 ?? ""}`);
    // New format: insert label line before the ⦗⦘⟬⟭ block
    if (annotated.includes('\u2997')) {
        const startIdx = annotated.indexOf('\u2997');
        let endIdx = startIdx, pos = startIdx;
        while (pos < annotated.length) {
            const n27ed = annotated.indexOf('\u27ed', pos);
            const n2998 = annotated.indexOf('\u2998', pos);
            if (n27ed === -1 && n2998 === -1) break;
            if (n2998 !== -1 && (n27ed === -1 || n2998 < n27ed)) { endIdx = n2998 + 1; pos = endIdx; }
            else                                                   { endIdx = n27ed  + 1; pos = endIdx; }
        }
        const block  = annotated.slice(startIdx, endIdx).trim();
        const before = annotated.slice(0, startIdx).trimEnd();
        const after  = annotated.slice(endIdx);
        const label  = `[ 🖼️ ${speakerName} sends an image with tags below ]`;
        annotated = (before ? before + '\n' : '') + label + '\n' + block + after;
    }
    // Document attachment fallback: only annotate if the whole message is a single ⟦...⟧ block.
    // Using ⟦⟧ avoids collisions with group role headers that often use 【...】.
    const _trimmedForDoc = annotated.trim();
    if (/^\u27e6[\s\S]*\u27e7$/.test(_trimmedForDoc) && !annotated.includes(`📄 ${speakerName} sends a document`) && !annotated.includes(`📄 ${speakerName} attached a document`)) {
        const _docBody = _trimmedForDoc.replace(/^\u27e6|\u27e7$/g, '').trim();
        annotated = `[ 📄 ${speakerName} attached a document with content described below ]\n${_docBody}`;
    }
    // Legacy format: \uFEFF[...]
    if (!annotated.includes('\u2997') && !annotated.includes('\u3010') && !annotated.includes('\u27e6')) {
        annotated = annotated
            .replace(/\uFEFF\[([^\]]*)\]/g, (_, inner) =>
                `[🖼️ ${speakerName} sends an image with following tags: ${resolveRatingTags(inner)}]`)
            .replace(/\uFEFF\[([^\]]*$)/g, (_, inner) =>
                `[🖼️ ${speakerName} sends an image with following tags: ${resolveRatingTags(inner)}`);
    }
    return annotated;
}

function isAttachmentPrefixedLine(text: string, speakerName: string): boolean {
    const _name = escapeRegExp(speakerName);
    const _trimmed = (text || "").trim();
    const _re = new RegExp(`^\\[\\s*(?:🖼️\\s${_name}\\s(?:sends an image|attached an image|attached a photo)|📄\\s${_name}\\s(?:sends a document|attached a document))`, "u");
    return _re.test(_trimmed);
}

function annotateImagePromptsAsAttachment(text: string, speakerName: string): string {
    const base = annotateImagePrompts(text, speakerName);
    const sendPhrase = `🖼️ ${speakerName} sends an image`;
    const attachPhrase = `🖼️ ${speakerName} attaches an image`;
    return base.includes(sendPhrase)
        ? base.replace(new RegExp(escapeRegExp(sendPhrase), 'g'), attachPhrase)
        : base;
}

function extractSceneShotPromptBlock(text: string): string {
    if (!text) return "";
    const wrapped = text.match(/^\s*\[\s*(\u2997[\s\S]*?\u2998(?:\s*\u27ec[\s\S]*?\u27ed)*)\s*\]\s*$/);
    if (wrapped && wrapped[1]) return wrapped[1].trim();
    const plain = text.match(/\u2997[\s\S]*?\u2998(?:\s*\u27ec[\s\S]*?\u27ed)*/);
    return plain ? plain[0].trim() : "";
}

function stripSceneShotNoise(text: string): string {
    return _stripThoughtBlocksFromReply(text).replace(/^"+|"+$/g, "").trim();
}

function cleanSceneShotContextText(text: string): string {
    if (!text) return "";
    let out = text;
    out = out.replace(/\n?\[\s*SYSTEM INSTRUCTION\s*\]\n?/g, "\n");
    out = out.replace(/\n?\[\s*(?:GROUP|PRIVATE)\s+CHAT\s+MODE\s*\][\s\S]*?(?=\n\n\[\s*(?:IMAGE|PROFILE|INTERNAL|IN-PERSON|NARRATIVE|END)|\n\n\[[^\]]+\]|$)/gi, "");
    out = out.replace(/\n?\[\s*INTERNAL MONOLOGUE\s*\][\s\S]*?(?=\n\n\[[^\]]+\]|$)/g, "");
    out = out.replace(/\n?\[\s*Social Media Transcript\s*\][\s\S]*?(?=\n\n\[[^\]]+\]|$)/g, "");
    out = out.replace(/\n?\[\s*Instruction:\s*Write the next message[\s\S]*$/gi, "");
    out = out.replace(/\n?\[\s*INSTRUCTION:\s*If (?:generating an image|you include an image prompt)[\s\S]*?\]\s*$/gi, "");
    out = out.replace(/\u27c5\s*THOUGHT\s*:[\s\S]*?\u27c6/gi, "");
    out = out.replace(/\n{3,}/g, "\n\n");
    return out.trim();
}

function toSceneShotContextLine(text: string): string {
    const block = extractSceneShotPromptBlock(text);
    if (!block) return text;
    return `[ A photo depicting current scene: ${block.replace(/[\u2e28\u2e29]/g, "")} ]`;
}

