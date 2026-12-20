// ── Messenger: texting rules ────────────────────────────────────────────────
// 8.53.0: Texting rules. Models (GLM, Xialong) drift back to their own habits:
// emojis, capitals, exclamation marks. Descriptions alone do not hold, so:
//  1. Mechanical rules are ENFORCED on the finished reply (and on their old
//     messages in context, so the model does not copy its own drift).
//  2. Example texts are shown last in the prompt; models copy examples far
//     better than they follow descriptions.
//  3. A lorebook that says "never uses emojis" or "types in lowercase" turns
//     the matching rule on by itself.
type TextRules = {
    emoji?: "auto" | "never";
    caps?: "auto" | "lower" | "sentence";
    exclaim?: "auto" | "never";
    endPeriod?: "auto" | "drop";
    examples?: string;   // one example text per line
    notes?: string;      // anything else about how they text
};
function textRulesFromLore(lore: string): TextRules {
    const t = String(lore || "").toLowerCase();
    const r: TextRules = {};
    if (/\b(never|rarely ever|doesn'?t|does not|don'?t|won'?t|refuses to|hates|avoids|no)\s+(uses?\s+|using\s+|sends?\s+|sending\s+)?(any\s+)?(emojis?|emoticons?|emoji)\b/.test(t)
        || /\bemoji-?free\b|\bwithout (any )?emojis?\b/.test(t)) r.emoji = "never";
    if (/\b(all|only|always|types? (in|using)|texts? (in|using)) lower-?case\b|\bnever capitali[sz]es?\b|\bno capital letters\b/.test(t)) r.caps = "lower";
    if (/\b(never|doesn'?t|does not|no) (uses? )?exclamation (marks?|points?)\b/.test(t)) r.exclaim = "never";
    return r;
}
// Settings win; the lorebook fills in anything left on Auto. emojiFrequency 0
// ("no emoticons" in the character settings) counts as Never too.
function effectiveTextRules(contact: ChatContact | null | undefined, lore: string): TextRules {
    const own: TextRules = (contact && contact.textRules) || {};
    const fromLore = textRulesFromLore(lore);
    const pick = <K extends keyof TextRules>(k: K, auto: any) => (own[k] && own[k] !== auto ? own[k] : (fromLore[k] || own[k] || auto));
    const r: TextRules = {
        emoji: pick("emoji", "auto"), caps: pick("caps", "auto"), exclaim: pick("exclaim", "auto"), endPeriod: pick("endPeriod", "auto"),
        examples: String(own.examples || "").trim(), notes: String(own.notes || "").trim()
    };
    if (contact && contact.emojiFrequency === 0) r.emoji = "never";
    return r;
}
function textRulesActive(r: TextRules | null | undefined): boolean {
    return !!r && (r.emoji === "never" || (!!r.caps && r.caps !== "auto") || r.exclaim === "never" || r.endPeriod === "drop" || !!r.examples || !!r.notes);
}
const EMOJI_RE = /(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{3030}\u{303D}\u{3297}\u{3299}](?:\u{FE0F})?(?:\u{200D}[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}](?:\u{FE0F})?)*)|\u{FE0F}|\u{200D}/gu;
// 9.1.11: "8" and "x" start a face only in forms that are not normal text. "83",
// "8/3", "8p", "(around 8)", "x3", "xp" and "xo" were taken out of messages.
const EMOTICON_RE = /(^|\s)(?:[:;=]-?[)(\]\[DPpOo3*/\\|]{1,3}|8-[)(D]+|[xX]-?D+|xP+|<3+|\^_*\^|[(\uFF08](?=[^()]*[<>^;=_])[^()\sA-Za-z0-9\u0080-\uFFFF]{2,8}[)\uFF09]|T_T|;_;|:'\()(?=\s|$|[.,!?])/g;
// Bracketed faces like (｡♥‿♥｡) or (╯°□°)╯: brackets holding symbols, not words.
const KAOMOJI_RE = /[(（][^()（）\n]{1,16}[)）][^\s\w.,!?]{0,3}/g;
// 8.71.0: a word in brackets is kept even when it has a curly apostrophe or is
// not in Latin letters ("(I’m)", "(да)", "(はい)"); only symbol faces go.
// 9.1.11: more scripts, each on its own: a face such as (ಠ益ಠ) mixes single
// letters of several scripts, a word has two or more letters of one script.
const KAOMOJI_WORD_RE = /[a-zA-Z]{2,}|\d{2,}|[A-Za-z][\u2019'][A-Za-z]|[\u00C0-\u024F\u0400-\u04FF\u3041-\u3096\u4E00-\u9FFF\uAC00-\uD7AF]{2,}|[\u0370-\u03FF\u1F00-\u1FFF]{2,}|[\u0530-\u058F]{2,}|[\u0590-\u05FF]{2,}|[\u0600-\u06FF\u0750-\u077F]{2,}|[\u0900-\u097F]{2,}|[\u0980-\u09FF]{2,}|[\u0B80-\u0BFF]{2,}|[\u0E00-\u0E7F]{2,}|[\u10A0-\u10FF]{2,}|[\u30A1-\u30FC]{2,}/;
// 9.1.11: a number or a price in brackets: (£5), (1–2), (50%), (5 €).
const BRACKET_NUMBER_RE = /^[(\uFF08]\s*[^\w\s()]{0,2}\d[\d.,:/\s\u2013\u2014-]*[^\w\s()]?[A-Za-z]?\s*[)\uFF09]/;
function stripKaomoji(x: string): string {
    return x.replace(KAOMOJI_RE, (m: string) => (KAOMOJI_WORD_RE.test(m) || BRACKET_NUMBER_RE.test(m) || !/[^\x00-\x7F]|[\^_;]/.test(m)) ? m : "");
}
// 9.1.10: take out each sentence of a prompt that is about emoticons, emoji or kaomoji. The
// default templates say "use unique emoticons" and "do not use the same emoticon twice", and
// those lines tell the model that emoticons are normal. The Location Chat is speech out loud.
// Run it on a template before its variables go in, so a rule such as "Do NOT use any emoticons." stays.
function dropEmojiSentences(text: string): string {
    return String(text || "").replace(/[^.!\n\[\]]*\b(?:emoticons?|emojis?|kaomojis?)\b[^.!\n\]]*[.!]/gi, "")
        .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}
// 9.1.12: how often they use emoticons. 0 when their texting rules or their lorebook say never, so the
// prompt does not also say "use emoticons rarely".
async function emojiFrequencyFor(c: ChatContact | null | undefined): Promise<number> {
    const own = c?.emojiFrequency ?? -1;
    if (!c || own === 0 || c.isGroup) return own;
    return effectiveTextRules(c, await loreTextFor(c.lorebookId)).emoji === "never" ? 0 : own;
}
// 9.1.12: true when this writer may put an action between asterisks (*sighs*). With "Actions as blurbs" on,
// a character's action goes on its own line instead (blurbInstruction). The prompt asked for both.
function asteriskActions(c: ChatContact | null | undefined, asPersona = false): boolean {
    return roleplayOn(c) && (asPersona || c?.narrateActions !== true);
}
// Apply the mechanical rules to message text only, never to image prompts.
function enforceTextRules(text: string, r: TextRules | null | undefined): string {
    if (!text || !r) return text;
    if (!(r.emoji === "never" || r.caps === "lower" || r.caps === "sentence" || r.exclaim === "never" || r.endPeriod === "drop")) return text;
    const parts = text.split(/(\u2997[\s\S]*?\u2998|\u27ec[\s\S]*?\u27ed|\u27ea[\s\S]*?\u27eb|\[\s*Narration[^\]]*\]|\uFEFF\[[^\]]*\]|\*[^*\n]+\*)/);
    for (let i = 0; i < parts.length; i += 2) {
        let x = parts[i];
        if (!x) continue;
        if (r.emoji === "never") {
            x = stripKaomoji(x.replace(EMOJI_RE, "")).replace(EMOTICON_RE, "$1");
        }
        if (r.exclaim === "never") x = x.replace(/\?!+|!+\?/g, "?").replace(/\.?!+/g, ".");
        if (r.caps === "lower") x = x.toLowerCase();
        else if (r.caps === "sentence") x = x.replace(/(^|[.!?]\s+|\n)([a-z])/g, (_m, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, "I");
        if (r.endPeriod === "drop") x = x.replace(/(?<!\.)\.(?=[ \t]*(\n|$))/g, "");
        parts[i] = x;
    }
    return parts.join("").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
// 8.55.0: read a lorebook entry and write image tags for the Activation Tags
// field: their name first, then gender, look and usual clothes. Whatever was
// already in the field is kept at the front.
async function tagsFromLorebook(lorebookId: string, name: string, current: string): Promise<string> {
    const lore = (await loreTextFor(lorebookId)).trim();
    if (!lore) { api.v1.ui.toast("They have no lorebook text to read.", { type: "warning" }); return ""; }
    api.v1.ui.toast(`Reading ${name}'s lorebook\u2026`, { type: "info" });
    const prompt = `Below is the lorebook entry for ${name}. Write image-generation tags (Danbooru style) for how ${name} looks, as ONE comma-separated line, in this order: ${name}, 1boy or 1girl or 1other, age look (e.g. adult, mature male), hair colour and length/style, eye colour, skin, build, face and body details, distinctive marks, usual clothing. Use only what the entry says or clearly implies; skip anything it does not cover. Lower-case tags except the name. No personality, no sentences. Output only the line.\n\nENTRY:\n${lore.slice(0, 6000)}`;
    try {
        const gp = await getEffectiveGenParams();
        const res = await routedGenerate([{ role: "user", content: prompt }], { ...gp, max_tokens: 420, temperature: 0.4 });
        try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(gp.model || ""), "Tags from lorebook"); } catch {}   // 8.71.0
        const _tagLines = stripReasoningArtifacts(String(res?.choices?.[0]?.text || "")).split("\n").map(x => x.trim()).filter(Boolean);
        let line = _tagLines.find(x => x.includes(",") && !/:\s*$/.test(x)) || _tagLines.find(x => !/:\s*$/.test(x)) || _tagLines[0] || "";
        line = line.replace(/^(tags?\s*:\s*)/i, "").replace(/^["']|["'.]$/g, "");
        const got = line.split(",").map(x => x.trim()).filter(x => x && x.length < 50);
        if (got.length < 2) { api.v1.ui.toast("Could not write tags. Try again.", { type: "warning" }); return ""; }
        const keep = String(current || "").split(",").map(x => x.trim()).filter(Boolean);
        const have = new Set(keep.map(x => x.toLowerCase()));
        const mergedTags = [...keep, ...got.filter(x => !have.has(x.toLowerCase()))];
        const _tagClothCov = validateOutfitSlotCoverage(mergedTags);
        if (!_tagClothCov.valid && !_tagClothCov.isUndressed) {
            const _existingCloth = mergedTags.filter(t => classifyOutfitTagSlot(t) !== "other").join(", ");
            const _filled = await fillMissingOutfitSlots(_existingCloth, {
                characterId: lorebookId,
                characterName: name,
                loreText: lore,
                logSource: "Tags from lorebook"
            });
            if (_filled.filled && _filled.addedTags.length) {
                const mergedLower = new Set(mergedTags.map(t => t.toLowerCase()));
                for (const t of _filled.addedTags) {
                    if (!mergedLower.has(t.toLowerCase())) {
                        mergedTags.push(t);
                        mergedLower.add(t.toLowerCase());
                    }
                }
            }
        }
        const out = mergedTags.slice(0, 30).join(", ");
        api.v1.ui.toast("Tags written. Edit them freely.", { type: "success" });
        return out;
    } catch (e) {
        api.v1.error("[Tags] could not read the lorebook", e);
        api.v1.ui.toast("Could not write tags (details in the console).", { type: "error" });
        return "";
    }
}


// 8.54.0: "Photos: just them". Characters without a way to keep two references
// apart blend in shared photos, so this keeps a character's photos to
// themselves: other people's caption blocks go, group counts become solo.
const SOLO_COUNT_TAG_RE = /^(\d+\s*(girls?|boys?|others?|women|men|people)|multiple (girls|boys|others|people)|group( photo| shot)?|couple|duo|trio|crowd|everyone|hetero|yuri|yaoi|friends)$/i;
const SOLO_NEGATIVE = "multiple girls, multiple boys, 2girls, 2boys, group, crowd, other people";

// The block that goes last in the prompt, where models listen most.
function textRulesInstruction(name: string, r: TextRules): string {
    if (!textRulesActive(r)) return "";
    const lines: string[] = [];
    if (r.emoji === "never") lines.push("No emojis, emoticons or kaomoji. Ever. Not even one.");
    if (r.caps === "lower") lines.push("Everything in lowercase. No capital letters at all, not even \"I\" or names.");
    if (r.caps === "sentence") lines.push("Normal capitalisation: capital at the start of each sentence, \"I\" capitalised.");
    if (r.exclaim === "never") lines.push("No exclamation marks.");
    if (r.endPeriod === "drop") lines.push("No full stop at the end of a message.");
    if (r.notes) lines.push(r.notes);
    let out = `[ HOW ${name.toUpperCase()} TEXTS. These rules beat your own habits and anything the earlier messages did:\n${lines.map(l => "- " + l).join("\n")}`;
    const ex = (r.examples || "").split("\n").map(x => x.trim()).filter(Boolean).slice(0, 8);
    if (ex.length) out += `\nReal texts from ${name}. Match their length, capitalisation, punctuation, slang and emoji use exactly (the content will differ):\n${ex.map(e => "> " + e).join("\n")}`;
    return out + " ]";
}
async function openTextRulesModal(contactId: string): Promise<void> {
    const st0 = await getChatState();
    const c0 = st0.contacts.find(x => x.lorebookId === contactId);
    if (!c0) return;
    const name = c0.displayName || "They";
    const draft: TextRules = { emoji: "auto", caps: "auto", exclaim: "auto", endPeriod: "auto", examples: "", notes: "", ...(c0.textRules || {}) };
    const lore = await loreTextFor(contactId);
    const fromLore = textRulesFromLore(lore);
    let handle: any = null;
    const reopen = async () => { try { await handle?.close(); } catch {} await open(); };
    const cycle = (label: string, key: keyof TextRules, opts: [string, string][]) => {
        const cur = String(draft[key] || opts[0][0]);
        const idx = Math.max(0, opts.findIndex(o => o[0] === cur));
        const loreNote = cur === "auto" && (fromLore as any)[key] ? " (lorebook: on)" : "";
        return api.v1.ui.part.button({
            text: `${label}: ${opts[idx][1]}${loreNote}  \u203a`,
            style: { width: "100%", margin: "2px 0", fontSize: "0.84em", textAlign: "left" },
            callback: async () => { (draft as any)[key] = opts[(idx + 1) % opts.length][0]; await reopen(); }
        });
    };
    const open = async () => {
        handle = await navModalOpen({
            title: `How ${name} texts`, size: "small",
            content: [
                api.v1.ui.part.text({ text: "Rules here are enforced on every reply after it is written, so the model cannot slip. Auto follows their lorebook if it says something like \"never uses emojis\".", style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 6px", lineHeight: "1.4" } }),
                cycle("Emojis", "emoji", [["auto", "Auto"], ["never", "Never (removed)"]]),
                cycle("Capitals", "caps", [["auto", "Auto"], ["lower", "all lowercase"], ["sentence", "Normal sentence case"]]),
                cycle("Exclamation marks", "exclaim", [["auto", "Auto"], ["never", "Never"]]),
                cycle("Full stop at the end", "endPeriod", [["auto", "Auto"], ["drop", "Drop it"]]),
                api.v1.ui.part.text({ text: "Example texts, one per line. The strongest lever: the model copies these.", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }),
                api.v1.ui.part.multilineTextInput({ initialValue: draft.examples || "", placeholder: "fine.\nsure. whatever you want\nwhy are you like this", onChange: (v: string) => { draft.examples = v; }, style: { width: "100%", minHeight: "90px", resize: "none", margin: "0" } }),
                api.v1.ui.part.text({ text: "Anything else about how they text", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }),
                api.v1.ui.part.multilineTextInput({ initialValue: draft.notes || "", placeholder: "dry, one-line answers; never asks questions back", onChange: (v: string) => { draft.notes = v; }, style: { width: "100%", minHeight: "50px", resize: "none", margin: "0" } }),
                api.v1.ui.part.button({ text: "\u2728 Write examples from their lorebook", style: { width: "100%", margin: "8px 0 0", fontSize: "0.84em" }, callback: async () => {
                    if (!lore.trim()) { api.v1.ui.toast("They have no lorebook text to read.", { type: "warning" }); return; }
                    api.v1.ui.toast(`Reading how ${name} texts\u2026`, { type: "info" });
                    try {
                        const gp = await getEffectiveGenParams();
                        const _ruleHints: string[] = [];
                        if (draft.emoji === "never") _ruleHints.push("no emojis, emoticons, or kaomoji");
                        if (draft.caps === "lower") _ruleHints.push("all lowercase");
                        else if (draft.caps === "sentence") _ruleHints.push("normal sentence capitalization");
                        if (draft.exclaim === "never") _ruleHints.push("no exclamation marks");
                        if (draft.endPeriod === "drop") _ruleHints.push("no trailing periods");
                        if ((draft.notes || "").trim()) _ruleHints.push(String(draft.notes).trim());
                        const _ruleLine = _ruleHints.length ? `\nFollow these rules strictly: ${_ruleHints.join("; ")}.` : "";
                        const prompt = `Below is the lorebook entry for ${name}. Write 6 short example text messages ${name} would send, on different everyday topics, that show exactly how they type: capitalisation, punctuation, slang, length, emoji use (none if the entry says so).${_ruleLine}\nOne message per line, no names, no quotes, no numbering. Output only the 6 lines.\n\nENTRY:\n${lore.slice(0, 5000)}`;
                        const res = await routedGenerate([{ role: "user", content: prompt }], { ...gp, max_tokens: 600 });
                        try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(gp.model || ""), "Texting rules"); } catch {}   // 8.71.0
                        const txt = stripReasoningArtifacts(String(res?.choices?.[0]?.text || ""));
                        const ex = txt.split("\n")
                            .map(x => x.replace(/^\s*(\d+[.)]|[-*>\u2022])\s*/, "").replace(/^["\u201c]|["\u201d]$/g, "").trim())
                            .filter(x => x && x.length < 220 && !/:\s*$/.test(x))
                            .slice(0, 6);
                        if (!ex.length) { api.v1.ui.toast("Could not write examples. Try again.", { type: "warning" }); return; }
                        draft.examples = ex.join("\n");
                        await reopen();
                    } catch (e) { api.v1.error("[Texting] examples failed", e); api.v1.ui.toast("Could not write examples (details in the console).", { type: "error" }); }
                } }),
                api.v1.ui.part.row({ style: { gap: "8px", margin: "12px 0 0" }, content: [
                    api.v1.ui.part.button({ text: "Clear", style: { flex: "1", padding: "8px" }, callback: async () => {
                        const st = await getChatState(); const c = st.contacts.find(x => x.lorebookId === contactId);
                        if (c) { c.textRules = undefined; await saveChatState(st); }
                        try { await handle?.close(); } catch {}
                    } }),
                    api.v1.ui.part.button({ text: "Save", style: { flex: "2", padding: "8px", fontWeight: "bold" }, callback: async () => {
                        const st = await getChatState(); const c = st.contacts.find(x => x.lorebookId === contactId);
                        if (c) {
                            c.textRules = { ...draft, examples: String(draft.examples || "").slice(0, 2000), notes: String(draft.notes || "").slice(0, 600) };
                            await saveChatState(st);
                        }
                        api.v1.ui.toast("Texting rules saved.", { type: "success" });
                        try { await handle?.close(); } catch {}
                    } })
                ] })
            ]
        });
    };
    await open();
}


function textingStyleInstruction(level: number): string {
    const rule = TEXTING_STYLE_RULE[Math.max(0, Math.min(4, level))];
    if (!rule) return "";
    return `[ Texting style: ${rule} This governs HOW they type, never what they say or how intelligent they are. `
        + `Someone who texts sloppily can still be sharp, and someone who texts formally can still be foolish. `
        + `Do not apply it to narration, to thoughts, or to anything inside asterisks. ]`;
}

