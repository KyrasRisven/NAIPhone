// ── Images: prompt toolbar & avatar prompts ─────────────────────────────────
const IMAGE_PROMPT_TOOLBAR_ROW_STYLE = { gap: "4px", margin: "8px 0 0", alignItems: "center" as const, width: "100%" };
const IMAGE_PROMPT_TOOLBAR_BTN_STYLE = {
    padding: "0 4px", height: "24px", minWidth: "0", margin: "0", flex: "1",
    display: "flex", alignItems: "center" as const, justifyContent: "center" as const, textAlign: "center" as const
};
const IMAGE_PROMPT_GUIDE_BTN_STYLE = { ...IMAGE_PROMPT_TOOLBAR_BTN_STYLE };

const IMAGE_PROMPT_FORMAT_GUIDE_TEXT =
    "Recommended image prompt format:\n\n\u2997RATING, SUBJECTS, SCENE, ANGLE, LOCATION\u2998\n\u27ec\u27e8NAME\u27e9, TRAITS, CLOTHES, EXPRESSION, ACTIVITY\u27ed\n\n\u2997...\u2998 \u2014 Base common prompt *\n\u27ec...\u27ed \u2014 Per-character prompt\n\u27e8...\u27e9 \u2014 Character name **\nRATING \u2014 Defines the strength of NSFW tag\n -  rating:safe = rating:s = rating:general\n0.1 rating:sensitive = rating:suggestive\n0.3 rating:questionable = rating:q\n1.0 rating:explicit = rating:e\n\n * Quality/Style tags do append automatically\n** Replaced with Activation Tags on generation";

async function openImagePromptFormatGuideModal(): Promise<void> {
    await navModalOpen({
        title: "Prompt Format Guide",
        size: "small",
        content: [
            api.v1.ui.part.text({
                text: IMAGE_PROMPT_FORMAT_GUIDE_TEXT,
                style: { fontFamily: "monospace", fontSize: "0.88em", whiteSpace: "pre-wrap", lineHeight: "1.5" }
            })
        ]
    });
}

function appendImagePromptBracket(current: string, bracket: string): string {
    const needsNewLine = bracket === "\u2997\u2998" || bracket === "\u27ec\u27ed";
    if (!needsNewLine) return current + bracket;
    const lines = current.split("\n");
    const emptyLine = lines.findIndex(l => l.trim() === "");
    if (emptyLine !== -1) {
        lines[emptyLine] = bracket;
        return lines.join("\n");
    }
    return current + (current ? "\n" : "") + bracket;
}

function buildImagePromptToolbarRow(handlers: {
    onAddBase: () => void | Promise<void>;
    onAddChar: () => void | Promise<void>;
    onAddName: () => void | Promise<void>;
}): UIPart {
    return api.v1.ui.part.row({
        style: IMAGE_PROMPT_TOOLBAR_ROW_STYLE,
        content: [
            api.v1.ui.part.button({ text: "Add \u2997BASE\u2998", style: IMAGE_PROMPT_TOOLBAR_BTN_STYLE, callback: handlers.onAddBase }),
            api.v1.ui.part.button({ text: "Add \u27ecCHAR\u27ed", style: IMAGE_PROMPT_TOOLBAR_BTN_STYLE, callback: handlers.onAddChar }),
            api.v1.ui.part.button({ text: "Add \u27e8NAME\u27e9", style: IMAGE_PROMPT_TOOLBAR_BTN_STYLE, callback: handlers.onAddName }),
            api.v1.ui.part.button({
                iconId: "help-circle",
                text: "Guide",
                style: IMAGE_PROMPT_GUIDE_BTN_STYLE,
                callback: async () => { await openImagePromptFormatGuideModal(); }
            })
        ]
    });
}

const AVATAR_MAIN_SUFFIX = ", || | | |from side|from above|from below||, || | | |close-up|dutch angle|fisheye||, || | | |evening|night, very dark||";
// 8.55.0: no "bare shoulders" roll, no nsfw weight: avatars were coming out as
// undressed women, worst for men whose tags did not say they were men.
const AVATAR_CHAR_SUFFIX = ", || | | | |looking away, looking to the side|winking|uneven eyes||, || | | |arm up|v||";
const AVATAR_SAFE_NEGATIVE = "nsfw, nude, naked, topless, cleavage, underwear, lingerie, bare shoulders";

type LiveAvatarSdPayload = { prompt: string; negative: string; charPrompt: string; charNegative: string };

const _liveAvatarSdByLorebookId: Record<string, LiveAvatarSdPayload> = {};

function buildAvatarSdStrings(fullName: string, negativeTags: string, prefs: UserPrefs, gender?: string, extraLook?: string): LiveAvatarSdPayload {
    const qualityPfx = (prefs.imageQualityTags || "").trim();
    const stylePfx = (prefs.imageStyleTags || "").trim();
    const prefix = [qualityPfx, stylePfx].filter(Boolean).join(", ");
    const g = gender === "male" ? "1boy" : gender === "female" ? "1girl" : "";
    const coreTags = `${g ? "solo, " + g + ", " : ""}0.6::face shot::, portrait, 1.0::selfie::, location, detailed background, -1::simple background::`;
    const prompt = prefix
        ? `${prefix}, ${coreTags}${AVATAR_MAIN_SUFFIX}`
        : `${coreTags}${AVATAR_MAIN_SUFFIX}`;
    const negative = `${prefs.imageNegativeTags || ""}, frame, border, white border, ${AVATAR_SAFE_NEGATIVE}${gender === "male" ? ", 1girl, female, breasts" : gender === "female" ? ", 1boy, male" : ""}`;
    // The character's own tags lead; their gender and (8.55.0) their sheet look
    // follow, so a tag field holding only a name still gives the right person.
    const fn = fullName.trim();
    const hasG = /\b1(girl|boy|other)\b/i.test(fn);
    const look = (extraLook || "").trim();
    const charPrompt = `${[fn, (!hasG && g) ? g : "", look].filter(Boolean).join(", ")}${AVATAR_CHAR_SUFFIX}`;
    const charNegative = negativeTags.trim();
    return { prompt, negative, charPrompt, charNegative };
}

// Gender for an avatar: the contact's setting, else their sheet, else the
// pronouns in their lorebook entry.
async function avatarGenderAndLook(lorebookId: string): Promise<{ gender: string; look: string }> {
    let gender = "", look = "";
    try {
        const st = await getChatState();
        const c = st.contacts.find(x => x.lorebookId === lorebookId);
        gender = normalizeContactGender(c?.gender);
        const sh = await getCharacterSheet(lorebookId);
        if (sh) {
            if (c?.appendLoreTraits !== false) look = sheetCameraLook(sh);
            if (!gender) gender = parseGenderToken((sh.fields || {}).gender);
        }
        if (!gender) gender = inferGenderFromLorebookText(await loreTextFor(lorebookId));
    } catch {}
    return { gender, look };
}

async function syncAvatarSdHiddenUi(lorebookId: string, payload: LiveAvatarSdPayload): Promise<void> {
    try {
        await api.v1.ui.updateParts([
            { id: `nai-avatar-sd-prompt-text-${lorebookId}`, text: payload.prompt },
            { id: `nai-avatar-sd-negative-text-${lorebookId}`, text: payload.negative },
            { id: `nai-avatar-sd-charprompt-text-${lorebookId}`, text: payload.charPrompt },
            { id: `nai-avatar-sd-charnegative-text-${lorebookId}`, text: payload.charNegative },
        ] as any);
    } catch {}
}

async function setLiveAvatarSdDraft(lorebookId: string, fullName: string, negativeTags: string, prefs?: UserPrefs): Promise<LiveAvatarSdPayload> {
    const p = prefs || await getPrefs();
    const _gl = await avatarGenderAndLook(lorebookId);
    const payload = buildAvatarSdStrings(fullName, negativeTags, p, _gl.gender, _gl.look);
    _liveAvatarSdByLorebookId[lorebookId] = payload;
    const cache = await getAppCache();
    if (!cache.live_avatar_sd) cache.live_avatar_sd = {};
    cache.live_avatar_sd[lorebookId] = payload;
    await saveAppCache(cache);
    await syncAvatarSdHiddenUi(lorebookId, payload);
    return payload;
}

