// ── Outfits: slot coverage check ────────────────────────────────────────────
// Classifies outfit tags/prose into top, bottom, and full-body slots so
// incomplete outfits (blank clothing, top-only, or bottom-only) can be caught
// and filled without disturbing full-body garments or intentionally undressed
// scenes. Multi-word compounds are evaluated before single-word fallbacks to
// avoid collisions like "dress shirt", "dress pants", "dress shoes", or
// "bikini top".

const OUTFIT_NON_CLOTHING_PHRASES_RE = /\b(?:on\s+top|from\s+top|top\s+of|top-down|top\s+hat|high[\s-]?tops?|hi[\s-]?tops?|dress\s+shoes?|dress\s+boots?|dress\s+socks?|head\s*dress|hair\s*dress(?:er|ing)?|sitting\s+on\s+(?:own\s+)?heels|head\s+over\s+heels|cropped(?:\s+(?:legs|arms|torso|head|frame|shot))?|upper\s+body|lower\s+body|bottom\s+lip|bottom\s+of|rock\s+bottom|at\s+the\s+bottom|bottom\s+(?:left|right)|nude\s+(?:lipstick|makeup|nails?|polish|heels?|pumps?|shoes?|tone|shade|colou?r)|naked\s+eye|follow\s+suit|card\s+suit|suits?\s+(?:her|him|them|the|any|every|a\b)|crop\s+of)\b/gi;

const OUTFIT_UNDRESSED_FULL_RE = /\b(?:nude|naked|completely\s+nude|completely\s+naked|fully\s+nude|fully\s+naked|unclothed|undressed|undressing|in\s+the\s+nude|birthday\s+suit|wrapped\s+in\s+(?:a\s+)?towel|towel\s+only|only\s+(?:a\s+)?towel|bath\s+towel\s+only|naked\s+(?:apron|shirt|hoodie|sweater|coat|jacket|ribbon|overalls|towel))\b/i;
const OUTFIT_TOPLESS_RE = /\b(?:topless|bare\s+chest|bare\s+breasts?|shirtless|no\s+shirt|no\s+top|without\s+(?:a\s+)?(?:shirt|top))\b/i;
const OUTFIT_BOTTOMLESS_RE = /\b(?:bottomless|no\s+pants|no\s+underwear|no\s+panties|no\s+bottoms?|pantless|pantsless|without\s+(?:pants|bottoms?|skirt|shorts))\b/i;

const OUTFIT_FOOTWEAR_ACCESSORY_RE = /\b(?:shoes?|boots?|sneakers?|heels?|sandals?|loafers?|flats?|slippers?|pumps?|oxfords?|clogs?|flip[\s-]?flops?|socks?|stockings?|thighhighs?|pantyhose|knee\s+socks?|garter\s+belt|thigh\s+strap|gloves?|mittens?|scarf|scarves|necktie|bow\s*tie|hat|cap|beanie|beret|helmet|swim\s+cap|glasses|sunglasses|earrings?|necklace|choker|bracelet|watch|belt|bag|backpack|purse|handbag|hair\s+ribbon|hairpin|headband|ribbon|collar|anklet|ring|brooch|apron|cloak|cape)\b/i;

const OUTFIT_COMPOUND_TOP_RE = /\b(?:dress\s+shirt|button[\s-]?(?:down|up)(?:\s+shirt)?|polo\s+shirt|t[\s-]?shirt|tee\s+shirt|tank\s*top|crop\s*top|tube\s+top|halter\s*top|bikini\s+top|swim(?:suit)?\s+top|p[ay]jama\s+top|track\s+jacket|suit\s+jacket|denim\s+jacket|leather\s+jacket|bomber\s+jacket|varsity\s+jacket|school\s+blazer|sailor\s+shirt|uniform\s+(?:shirt|blouse|jacket|top)|sweater\s+vest|knit\s+vest|denim\s+vest|(?:off[\s-]?shoulder|long[\s-]?sleeve|short[\s-]?sleeve|sleeveless|mesh|lace|knit|peplum|wrap|sheer|ribbed)\s+top|sports?\s+bra|push[\s-]?up\s+bra|lace\s+bra|bikini\s+bra|chest\s+wrap|sarashi)\b/i;

const OUTFIT_COMPOUND_BOTTOM_RE = /\b(?:dress\s+(?:pants|trousers|slacks|shorts)|suit\s+(?:pants|trousers|skirt)|uniform\s+(?:skirt|pants|shorts)|school\s+skirt|(?:pleated|plaid|pencil|mini|maxi|midi|denim|wrap|a-line|high[\s-]?waisted|tennis|leather)\s+skirt|bikini\s+bottoms?|swim(?:suit)?\s+bottoms?|swim(?:ming)?\s+trunks?|(?:board|boxing|gym|bike|biker|cycling|denim|dolphin|cargo|p[ay]jama|lounge|boy|boxer|running|athletic|jean)\s+shorts?|hot\s*pants|(?:cargo|sweat|track|yoga|lounge|p[ay]jama|capri|leather|corduroy|chino|khaki|wide[\s-]?leg|dress)\s*pants|boxer\s+briefs?|(?:thong|lace|cotton|silk|bikini)\s+panties|bell[\s-]?bottoms?|(?:skinny|blue|ripped|denim|high[\s-]?waisted|baggy|black|dark|light|faded)\s+jeans|(?:athletic|yoga|compression)\s+tights)\b/i;

const OUTFIT_COMPOUND_FULL_BODY_RE = /\b(?:shirt\s+dress|sweater\s+dress|sun\s*dress|summer\s+dress|cocktail\s+dress|evening\s+(?:dress|gown)|ball\s+gown|wedding\s+dress|bridal\s+gown|slip\s+dress|wrap\s+dress|(?:maxi|midi|mini|bodycon|china|chinese|maid|apron|pinafore|jumper|suspender|coat|trench\s+coat|santa|tunic)\s+dress|(?:maid|miko|shrine\s+maiden|school|sailor|nurse|police|military|gym|pe|cheerleader)\s+(?:outfit|uniform)|sailor\s+fuku|serafuku|(?:office|business|three[\s-]?piece|two[\s-]?piece|skirt|pant|track|sweat|jump|play|body|cat|wet|dive|plug|mech|boiler|flight|bunny|reverse\s+bunny|tailored|pinstripe|power|dark|black|navy|grey|gray|white)\s*suit|suit\s+and\s+tie|suit\s+of\s+armor|(?:power|plate|full)\s+armou?r|(?:one[\s-]?piece|school|competition|sling)\s+swimsuit|sukumizu|(?:bikini|lingerie|underwear|matching|p[ay]jama)\s+(?:set|outfit)|(?:denim|bib)\s+overalls|bath\s*robe|morning\s+robe|dressing\s+gown|night\s*gown|baby\s*doll|teddy\s+lingerie|nun\s+habit|(?:martial\s+arts|karate|judo)\s+gi)\b/i;

const OUTFIT_SINGLE_FULL_BODY_RE = /\b(?:dress|dresses|sundress|gown|gowns|jumpsuit|jumpsuits|romper|rompers|overalls|dungarees|coveralls|onesie|onesies|kigurumi|bodysuit|bodysuits|leotard|leotards|unitard|unitards|catsuit|catsuits|wetsuit|wetsuits|swimsuit|swimsuits|monokini|sukumizu|bikini|bikinis|kimono|yukata|hanfu|qipao|cheongsam|ao\s+dai|sari|saree|dirndl|kaftan|caftan|robe|robes|bathrobe|nightgown|negligee|chemise|toga|cassock|pajamas|pyjamas|pjs|sleepwear|loungewear|uniform|uniforms|tuxedo|tuxedos|tracksuit|tracksuits|pantsuit|pinafore|sarafan|lingerie|armou?r)\b/i;

const OUTFIT_SINGLE_TOP_RE = /\b(?:shirt|shirts|t-shirt|t-shirts|tshirt|tshirts|tee|tees|blouse|blouses|top|tops|tanktop|tanktops|camisole|camisoles|cami|sweater|sweaters|pullover|pullovers|jumper|jumpers|cardigan|cardigans|hoodie|hoodies|sweatshirt|sweatshirts|turtleneck|turtlenecks|polo|polos|henley|henleys|tunic|tunics|jersey|jerseys|croptop|halter|halterneck|corset|corsets|bustier|bustiers|bodice|bra|bras|bralette|bralettes|bandeau|vest|vests|waistcoat|waistcoats|blazer|blazers|jacket|jackets|coat|coats|overcoat|trenchcoat|parka|windbreaker|anorak|flannel|peacoat|bolero|shrug|capelet|kurta|haori)\b/i;

const OUTFIT_SINGLE_BOTTOM_RE = /\b(?:pants|trousers|jeans|slacks|chinos|khakis|shorts|skirt|skirts|miniskirt|miniskirts|microskirt|maxiskirt|midiskirt|leggings|jeggings|sweatpants|joggers|cargos|culottes|capris|breeches|knickers|panties|underpants|underwear|briefs|boxers|thong|g-string|loincloth|sarong|kilt|kilts|hakama|skort|skorts|bloomers|buruma|petticoat|hotpants)\b/i;

function _cleanTagForSlotScan(raw: string): string {
    return String(raw || "")
        .replace(/^[+-]?\d+(?:\.\d+)?::|::$/g, "")
        .replace(/[_]+/g, " ")
        .replace(/[()\[\]{}]/g, " ")
        .replace(OUTFIT_NON_CLOTHING_PHRASES_RE, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function classifyOutfitTagSlot(tag: string): OutfitSlotKind {
    const cleaned = _cleanTagForSlotScan(tag);
    if (!cleaned) return "other";
    if (OUTFIT_COMPOUND_TOP_RE.test(cleaned)) return "top";
    if (OUTFIT_COMPOUND_BOTTOM_RE.test(cleaned)) return "bottom";
    if (OUTFIT_COMPOUND_FULL_BODY_RE.test(cleaned)) return "full_body";
    if (/^suits?$/i.test(cleaned)) return "full_body";
    if (OUTFIT_SINGLE_FULL_BODY_RE.test(cleaned)) return "full_body";
    if (OUTFIT_SINGLE_TOP_RE.test(cleaned)) return "top";
    if (OUTFIT_SINGLE_BOTTOM_RE.test(cleaned)) return "bottom";
    if (OUTFIT_FOOTWEAR_ACCESSORY_RE.test(cleaned)) return "footwear";
    return "other";
}

function _splitOutfitClauses(raw: string | string[]): string[] {
    const chunks = Array.isArray(raw)
        ? raw.map(x => String(x || ""))
        : String(raw || "").split(/[,;\n]+/);
    const out: string[] = [];
    for (const chunk of chunks) {
        const trimmed = chunk.trim();
        if (!trimmed) continue;
        // Split natural-language clauses ("white shirt and jeans with boots")
        // while keeping intact compound tags like "suit and tie".
        const subParts = /\bsuit\s+and\s+tie\b/i.test(trimmed)
            ? [trimmed]
            : trimmed.split(/\s+(?:and|with|over|under|paired\s+with|tucked\s+into)\s+/i);
        for (const sp of subParts) {
            const s = sp.trim();
            if (s) out.push(s);
        }
    }
    return out;
}

/**
 * Validates whether an outfit string or tag list covers top and bottom slots
 * (either a full-body garment, or at least one top AND one bottom garment).
 * Intentionally undressed/topless/bottomless states are respected.
 */
function validateOutfitSlotCoverage(rawOutfit: string | string[]): OutfitSlotCoverageResult {
    const rawStr = Array.isArray(rawOutfit) ? rawOutfit.join(", ") : String(rawOutfit || "");
    const cleanedWhole = _cleanTagForSlotScan(rawStr);
    const isFullUndressed = !!cleanedWhole && OUTFIT_UNDRESSED_FULL_RE.test(cleanedWhole);
    const topExempt = isFullUndressed || (!!cleanedWhole && OUTFIT_TOPLESS_RE.test(cleanedWhole));
    const bottomExempt = isFullUndressed || (!!cleanedWhole && OUTFIT_BOTTOMLESS_RE.test(cleanedWhole));

    const matchedTop: string[] = [];
    const matchedBottom: string[] = [];
    const matchedFullBody: string[] = [];

    const clauses = _splitOutfitClauses(rawOutfit);
    for (const clause of clauses) {
        const cleaned = _cleanTagForSlotScan(clause);
        if (!cleaned) continue;
        // A single prose clause might still mention multiple garments (e.g., "red hoodie blue jeans").
        // Check compound patterns first, stripping matched spans so "dress shirt" does not also trigger "dress".
        let work = cleaned;
        let hitCompoundTop = false;
        let hitCompoundBottom = false;
        let hitCompoundFull = false;

        if (OUTFIT_COMPOUND_TOP_RE.test(work)) {
            hitCompoundTop = true;
            if (matchedTop.indexOf(clause) === -1) matchedTop.push(clause);
            work = work.replace(new RegExp(OUTFIT_COMPOUND_TOP_RE.source, "gi"), " ");
        }
        if (OUTFIT_COMPOUND_BOTTOM_RE.test(work)) {
            hitCompoundBottom = true;
            if (matchedBottom.indexOf(clause) === -1) matchedBottom.push(clause);
            work = work.replace(new RegExp(OUTFIT_COMPOUND_BOTTOM_RE.source, "gi"), " ");
        }
        if (OUTFIT_COMPOUND_FULL_BODY_RE.test(work)) {
            hitCompoundFull = true;
            if (matchedFullBody.indexOf(clause) === -1) matchedFullBody.push(clause);
            work = work.replace(new RegExp(OUTFIT_COMPOUND_FULL_BODY_RE.source, "gi"), " ");
        }

        if (!hitCompoundFull && (/^suits?$/i.test(work.trim()) || OUTFIT_SINGLE_FULL_BODY_RE.test(work))) {
            if (matchedFullBody.indexOf(clause) === -1) matchedFullBody.push(clause);
            work = work.replace(new RegExp(OUTFIT_SINGLE_FULL_BODY_RE.source, "gi"), " ");
        }
        if (!hitCompoundTop && OUTFIT_SINGLE_TOP_RE.test(work)) {
            if (matchedTop.indexOf(clause) === -1) matchedTop.push(clause);
        }
        if (!hitCompoundBottom && OUTFIT_SINGLE_BOTTOM_RE.test(work)) {
            if (matchedBottom.indexOf(clause) === -1) matchedBottom.push(clause);
        }
    }

    const hasFullBody = matchedFullBody.length > 0;
    const hasTop = hasFullBody || matchedTop.length > 0;
    const hasBottom = hasFullBody || matchedBottom.length > 0;

    const missingSlots: ("top" | "bottom")[] = [];
    if (!hasTop && !topExempt) missingSlots.push("top");
    if (!hasBottom && !bottomExempt) missingSlots.push("bottom");

    return {
        valid: missingSlots.length === 0,
        hasTop,
        hasBottom,
        hasFullBody,
        isUndressed: isFullUndressed || (topExempt && bottomExempt),
        missingSlots,
        matchedTop,
        matchedBottom,
        matchedFullBody
    };
}

// 9.1.11: worn over a shirt or a dress, so it does not take the place of one.
const OUTFIT_OUTERWEAR_RE = /\b(?:(?:track|suit|denim|leather|bomber|varsity|uniform|puffer|trench)\s+)?(?:jackets?|coats?|blazers?|cardigans?|parkas?|windbreakers?|anoraks?|overcoats?|trenchcoats?|raincoats?|peacoats?|boleros?|capelets?|haori)\b/gi;

function isOuterwearTag(tag: string): boolean {
    const clean = _cleanTagForSlotScan(tag);
    const rest = clean.replace(OUTFIT_OUTERWEAR_RE, " ");
    return rest !== clean && !OUTFIT_COMPOUND_TOP_RE.test(rest) && !OUTFIT_SINGLE_TOP_RE.test(rest);
}

function _isShoeTag(tag: string): boolean {
    return /\b(?:shoes?|sneakers?|boots?|heels?|sandals?|loafers?|flats|slippers?|pumps?|oxfords?|clogs?|flip[\s-]?flops?|footwear)\b/i.test(tag) && !/\b(?:socks?|dress)\b(?!\s+(?:shoe|boot))/i.test(tag);
}

/**
 * Merges incoming outfit tags onto base outfit tags by slot so a top-only or
 * bottom-only patch replaces only conflicting slots while preserving the
 * complementary slot (and full-body / full-coverage replaces all base garment
 * slots cleanly).
 */
function mergeOutfitTagsBySlot(
    baseTags: string[],
    incomingTags: string[]
): { merged: string[]; suppressedBase: string[] } {
    if (!incomingTags.length) return { merged: baseTags.slice(), suppressedBase: [] };
    const incCov = validateOutfitSlotCoverage(incomingTags);
    // 9.1.11: a jacket alone replaces only another jacket. New shoes replace the old shoes.
    const replaceTop = incCov.isUndressed || incCov.hasFullBody || incCov.matchedTop.some(t => !isOuterwearTag(t));
    const replaceOuter = replaceTop || incCov.matchedTop.length > 0;
    const replaceShoes = incCov.isUndressed || incomingTags.some(_isShoeTag);
    const replaceBottom = incCov.isUndressed || incCov.hasFullBody || incCov.hasBottom;
    const incomingLower = new Set(incomingTags.map(t => t.trim().toLowerCase()));

    const keptBase: string[] = [];
    const suppressedBase: string[] = [];
    for (const tag of baseTags) {
        const lc = tag.trim().toLowerCase();
        if (!lc || incomingLower.has(lc)) continue;
        const slot = classifyOutfitTagSlot(tag);
        const drop =
            (slot === "full_body" && (replaceTop || replaceBottom)) ||
            (slot === "top" && (isOuterwearTag(tag) ? replaceOuter : replaceTop)) ||
            (replaceShoes && slot !== "full_body" && slot !== "top" && slot !== "bottom" && _isShoeTag(tag)) ||
            (slot === "bottom" && replaceBottom);
        if (drop) {
            const cleanSup = tag.replace(/^[+-]?\d+(?:\.\d+)?::|::$/g, "").trim();
            if (cleanSup && !incomingTags.some(w => w.toLowerCase().indexOf(cleanSup.toLowerCase()) !== -1)) {
                suppressedBase.push(cleanSup);
            }
        } else {
            keptBase.push(tag);
        }
    }

    const merged: string[] = [];
    const seen = new Set<string>();
    for (const t of [...incomingTags, ...keptBase]) {
        const k = t.trim().toLowerCase();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        merged.push(t.trim());
    }
    return { merged, suppressedBase: Array.from(new Set(suppressedBase)) };
}

/**
 * Targeted generation pass for incomplete outfits. Preserves all existing tags
 * and asks the LLM strictly for the missing slot(s) (top, bottom, or a full
 * outfit if both are absent) informed by the character's Lorebook and sheet.
 */
async function fillMissingOutfitSlots(
    existingTagsRaw: string,
    opts?: EnsureOutfitCoverageOptions
): Promise<EnsureOutfitCoverageResult> {
    const existingList = String(existingTagsRaw || "")
        .split(",")
        .map(t => t.trim())
        .filter(Boolean);
    const existingJoined = existingList.join(", ");
    const initialCoverage = validateOutfitSlotCoverage(existingJoined);

    if (initialCoverage.valid || (opts?.allowUndressed !== false && initialCoverage.isUndressed)) {
        return { tags: existingJoined, coverage: initialCoverage, filled: false, addedTags: [] };
    }

    const cid = String(opts?.characterId || "").trim();
    let charName = String(opts?.characterName || "").trim();
    let loreText = String(opts?.loreText || "").trim();
    let sheetFields: Record<string, string> = opts?.sheetFields ? { ...opts.sheetFields } : {};
    let genderHint = "";

    try {
        if (cid) {
            if (!charName || !genderHint) {
                const st = await getChatState();
                const c = st.contacts.find(x => x.lorebookId === cid);
                if (c) {
                    if (!charName) charName = String(c.displayName || "").trim();
                    genderHint = normalizeContactGender(c.gender);
                }
            }
            if (!Object.keys(sheetFields).length) {
                const sh = await getCharacterSheet(cid);
                if (sh && sh.fields) sheetFields = { ...sh.fields };
            }
            if (!loreText) {
                loreText = (await loreTextFor(cid)).trim();
            }
        }
    } catch { }

    if (!charName) charName = "the character";
    const profileBits = [
        sheetFields.gender || genderHint ? `Gender: ${sheetFields.gender || genderHint}` : "",
        sheetFields.age ? `Age: ${sheetFields.age}` : "",
        sheetFields.occupation ? `Occupation: ${sheetFields.occupation}` : "",
        sheetFields.personality ? `Personality: ${sheetFields.personality.slice(0, 260)}` : "",
        opts?.styleHint ? `Clothing style: ${opts.styleHint.slice(0, 320)}` : (sheetFields.clothing ? `Clothing style: ${sheetFields.clothing.slice(0, 320)}` : "")
    ].filter(Boolean).join("\n");

    const missingTop = initialCoverage.missingSlots.indexOf("top") !== -1;
    const missingBottom = initialCoverage.missingSlots.indexOf("bottom") !== -1;

    let slotTask = "";
    if (missingTop && missingBottom) {
        slotTask = `Generate a complete, cohesive everyday outfit for ${charName}: either an upper-body garment PLUS a lower-body garment, OR a full-body garment (such as a dress, jumpsuit, uniform, or suit), plus optional footwear. Output 3 to 5 concise, comma-separated Danbooru-style clothing tags with colours.`;
    } else if (missingTop) {
        slotTask = `${charName}'s current outfit tags are missing an UPPER-BODY garment (top). Existing tags: ${existingJoined}. Output ONLY 1 to 2 comma-separated Danbooru-style upper-body clothing tags with colours (e.g. "white blouse" or "grey hoodie") that naturally match the existing bottom. Do NOT output a dress, jumpsuit, or other full-body garment, and do NOT repeat existing tags.`;
    } else {
        slotTask = `${charName}'s current outfit tags are missing a LOWER-BODY garment (bottom). Existing tags: ${existingJoined}. Output ONLY 1 to 2 comma-separated Danbooru-style lower-body clothing tags with colours (e.g. "dark blue jeans" or "black pleated skirt") that naturally match the existing top. Do NOT output a dress, jumpsuit, or other full-body garment, and do NOT repeat existing tags.`;
    }

    const prompt = [
        `Complete ${charName}'s clothing slots so they are properly dressed.`,
        slotTask,
        `Rules: lower-case tags only, include colours, no hair/eyes/body/pose/expression tags, no sentences, no preamble. Output ONLY the comma-separated clothing tags on one line.`,
        profileBits ? `\nPROFILE:\n${profileBits}` : "",
        loreText ? `\nLOREBOOK EXCERPT:\n${loreText.slice(0, 3000)}` : ""
    ].filter(Boolean).join("\n");

    try {
        const gp = await getEffectiveGenParams();
        const res = await routedGenerate([{ role: "user", content: prompt }], { ...gp, max_tokens: 240, temperature: 0.55 });
        const rawOut = String(res?.choices?.[0]?.text || "");
        try { await appendOutputTokenUsage(rawOut, String(gp.model || ""), opts?.logSource || "Outfit slot fill"); } catch { }

        const _cleanLines = stripReasoningArtifacts(rawOut).split("\n").map(x => x.trim()).filter(Boolean);
        let line = _cleanLines.find(x => !/:\s*$/.test(x)) || _cleanLines[0] || "";
        line = line
            .replace(/^\s*(?:outfit|clothing|clothes|tags?|top|bottom|missing\s+slots?)\s*:\s*/i, "")
            .replace(/^["'\-*\u2022\s]+|["'\s.]+$/g, "");

        const existingLower = new Set(existingList.map(t => t.toLowerCase()));
        const candidateTags = line
            .split(",")
            .map(t => t.trim().replace(/^["']|["'.]$/g, ""))
            .filter(t => t && t.length < 60 && !existingLower.has(t.toLowerCase()));

        // Keep only tags that actually help fill the missing slot(s) or footwear/accessories when both were missing
        const addedTags: string[] = [];
        for (const tag of candidateTags) {
            const slot = classifyOutfitTagSlot(tag);
            if (missingTop && missingBottom) {
                if (slot !== "other") addedTags.push(tag);
            } else if (missingTop && slot === "top") {
                addedTags.push(tag);
            } else if (missingBottom && slot === "bottom") {
                addedTags.push(tag);
            }
        }
        // Fallback: if strict slot filter rejected everything but candidateTags has a valid coverage item, keep up to 2
        if (!addedTags.length && candidateTags.length) {
            const probe = validateOutfitSlotCoverage([...existingList, ...candidateTags]);
            if (probe.missingSlots.length < initialCoverage.missingSlots.length) {
                addedTags.push(...candidateTags.slice(0, missingTop && missingBottom ? 5 : 2));
            }
        }

        if (!addedTags.length) {
            return { tags: existingJoined, coverage: initialCoverage, filled: false, addedTags: [] };
        }

        const cap = typeof opts?.maxTags === "number" && opts.maxTags > 0 ? opts.maxTags : 16;
        const mergedList = [...existingList, ...addedTags].slice(0, cap);
        const mergedStr = mergedList.join(", ");
        const finalCoverage = validateOutfitSlotCoverage(mergedStr);
        api.v1.log(`[OutfitValidator] filled missing [${initialCoverage.missingSlots.join(", ")}] for ${charName}: +${addedTags.join(", ")}`);
        return { tags: mergedStr, coverage: finalCoverage, filled: true, addedTags };
    } catch (e) {
        api.v1.error("[OutfitValidator] targeted slot fill failed:", e);
        return { tags: existingJoined, coverage: initialCoverage, filled: false, addedTags: [] };
    }
}

const CLOTHING_WORDS = ["shirt", "t-shirt", "tshirt", "top", "tanktop", "blouse", "sweater", "hoodie", "jacket", "coat", "cardigan", "vest", "dress", "skirt", "miniskirt", "jeans", "pants", "trousers", "shorts", "leggings", "tights", "pantyhose", "stockings", "thighhighs", "socks", "shoes", "boots", "sneakers", "heels", "sandals", "bra", "panties", "underwear", "lingerie", "bikini", "swimsuit", "uniform", "suit", "gown", "robe", "kimono", "overalls", "jumpsuit", "apron", "corset", "camisole", "sweatshirt", "tracksuit", "romper", "pajamas", "outfit", "clothes", "attire", "sundress", "polo", "turtleneck", "crop", "denim"];

// 8.71.0: "completely" and "towel" alone matched "completely soaked" or
// "holding towel", which skipped the outfit. Only phrases that mean undressed.
const UNDRESSED_WORDS = ["naked", "nude", "topless", "bottomless", "undressing", "undressed", "completely nude", "completely naked", "wrapped in towel", "towel only", "only towel"];

// Pose and framing phrases that contain a clothing word but are not clothes.
const NOT_CLOTHING_RE = /\b(?:on|from) top\b|\btop of\b|\bsitting on (?:own )?heels\b|\bhead over heels\b|\bcropped(?:\s+(?:legs|arms|torso|head|frame|shot))?$|\bupper body\b|\btop-down\b/i;

function isClothingTag(tag: string): boolean {
    if (NOT_CLOTHING_RE.test(tag)) return false;
    const slot = classifyOutfitTagSlot(tag);
    if (slot === "top" || slot === "bottom" || slot === "full_body" || slot === "footwear") return true;
    const cleaned = _cleanTagForSlotScan(tag);
    if (!cleaned) return false;
    const words = cleaned.toLowerCase().split(/\s+/).filter(Boolean);
    return words.some(x => CLOTHING_WORDS.indexOf(x) !== -1);
}

