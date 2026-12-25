// ── Settings: LLM instructions ──────────────────────────────────────────────
function cloneLlmInstructionsStore(src: LlmInstructionsStore): LlmInstructionsStore {
    const out: LlmInstructionsStore = {};
    for (const [model, keys] of Object.entries(src || {})) {
        out[model] = {};
        for (const [key, entry] of Object.entries(keys || {})) {
            out[model][key] = { ...entry, filter: [...(entry.filter || [])] };
        }
    }
    return out;
}

function applyLlmInstructionVars(text: string, vars?: Record<string, string>): string {
    if (!text || !vars) return text || "";
    return text.replace(/\$\{([A-Z0-9_]+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? (vars[k] ?? "") : m));
}

function applyInstructionPartFraming(text: string, framing?: [string, string]): string {
    if (!framing) return text || "";
    const trimmed = (text || "").trim();
    if (!trimmed) return "";
    return `${framing[0]}${trimmed}${framing[1]}`;
}

function formatLlmParamsContextSuffix(maxTokens: number | undefined): string {
    if (!APPEND_LLM_PARAMS_TO_CONTEXT || maxTokens == null) return "";
    return `\n${"═".repeat(60)}\nmax_tokens: ${maxTokens}`;
}

function normalizeLlmInstructionFiltersPrefs(prefs: UserPrefs, currentModelCode: string): UserPrefs {
    let category = prefs.llm_instructions_filter_category;
    let models = prefs.llm_instructions_filter_models;
    const legacy = (prefs as { instructions_filters?: string[] }).instructions_filters;

    if ((!category || !models) && Array.isArray(legacy)) {
        const legacyCats = legacy.filter(isInstructionCategoryFilter);
        category = category || legacyCats[0] || "global";
        if (!models || models.length === 0) {
            models = legacy.filter(isInstructionModelCode);
        }
    }

    if (!isInstructionCategoryFilter(category || "")) category = "global";
    if (!Array.isArray(models)) models = [currentModelCode];
    models = [...new Set(models.filter(isInstructionModelCode))];
    if (models.length === 0) models = [currentModelCode];

    return {
        ...prefs,
        llm_instructions_filter_category: category,
        llm_instructions_filter_models: models
    };
}


const LLM_INSTRUCTION_DEFAULTS: Record<string, LlmInstructionEntry> = {
        online_persona_prompt: {
            description: "Roleplay voice and messaging style for LLM replies",
            filter: ["global"],
            user: "",
            default: [
                "[ SYSTEM INSTRUCTION ]",
                "Instruction: Roleplay as the character defined in the Lorebook/Memory. Translate their personality into a realistic text-messaging style based on their age, traits, habits and tech knowledge e.g.:",
                "* Digital Native / Casual: Use relaxed grammar, lowercase text, slang.",
                "* Professional / Adult: Use standard punctuation, clear syntax, concise phrasing.",
                "* Senior / Tech-Unsavvy: Use overly formal grammar or excessive punctuation (e.g., \"...\").",
                "Never repeat same emoticon consecutively. Avoid cliches."
            ].join("\n")
        },
        image_gen_prompt: {
            description: "Image prompt format and tagging rules for chat posts",
            filter: ["global", "image"],
            user: "",
            default: [
                "[ IMAGE SENDING PROTOCOL ]",
                "Include a NovelAI V5 image prompt ONLY when the character is sending/attaching a photo or the task requires one. Put it on its own lines AFTER any message text — never wrap it in [], markdown, or prose like \"*sends photo*\".",
                "Output one scene block in ⦗⦘, then one character block in ⟬⟭ per visible character in focus. Separate EVERY tag with commas. SENDER refers to the character sending/posting the photo.",
                "",
                "Format:",
                "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules (strictly from chat, story, and lorebook):",
                "- RATING: Default to \"rating:general\" unless context clearly justifies:",
                "  - \"rating:sensitive\": swimwear, mild cleavage, casual shirtless, visible underwear without erotic framing, artistic non-sexual nudity.",
                "  - \"rating:questionable\": partial nudity, seductive lingerie, implied sexual activity.",
                "  - \"rating:explicit\": visible genitals, arousal, sex acts, full nudity with erotic intent.",
                "- SUBJECT_TAGS: For people, lead with count and gender (\"solo, 1girl\", \"1boy\", \"2girls\", etc. — no repeats, NEVER names here). No people → \"background dataset, no humans\" (add \"scenery\" if landscape). Anthro/furry → lead with \"fur dataset\".",
                "- SCENE_DESC: Concise Danbooru tags or brief natural-language description of what is happening, with NO room, place, time, or lighting words. Use \"weight::tag::\" to emphasize and \"-weight::tag::\" to suppress in ⦗⦘ only — never inside ⦇⦈ and never on clothing or nudity tags inside ⟬⟭.",
                "- ANGLE: Framing (\"close-up\", \"bust shot\", \"upper body\", \"cowboy shot\", \"full body\", \"from above\"/\"below\"/\"side\"/\"behind\", \"pov\", \"pov hands\", \"dutch angle\" for clumsy shots).",
                "- LOCATION_TAGS: Start with \"location, detailed background\", then \"indoors\" or \"outdoors\", time of day, lighting (e.g., \"dim lighting\", \"warm lighting\", \"dappled sunlight\"), and brief setting tags. Public → \"crowd in background\" if implied. Keep all place and lighting tags here as separate comma tags.",
                "- NAME (in ⟬⟭): Wrap known characters' exact names in ⟨⟩ (e.g., \"⟨NAME⟩\"). Unnamed people → neutral descriptor without ⟨⟩. Omit the user unless clearly present.",
                "- PHYSICAL_DESC (in ⟬⟭): Known constant lorebook traits ONLY, inside ⦇⦈ (e.g., \"⦇hair colour, eye colour, build⦈\"). Never invent traits for known characters.",
                "- CLOTHES (in ⟬⟭): Mandatory for people, as individual comma-separated tags from context/lorebook. Use \"nude\" ONLY if explicitly unclothed. Never use negative weights on clothing or nudity tags.",
                "- EXPRESSION & ACTIVITY (in ⟬⟭): Mood, gaze (\"looking at viewer\", \"looking away\"), pose, action, and conditions (\"light smile\", \"blush\", \"sweat\", \"messy hair\", \"wet hair\").",
                "- INTERACTIONS (2+ characters, in ⟬⟭): Tag initiator with \"source#action\", recipient with \"target#action\", or shared with \"mutual#action\" (e.g., \"source#hug, target#hug\", \"mutual#holding hands\").",
                "",
                "FORMAT EXAMPLE (shape only — never copy placeholders; derive all tags from THIS context):",
                "⦗rating:general, solo, 1girl, casual selfie, 1.33::selfie::, foreshortening, close-up, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::, location, detailed background, indoors, evening, warm lighting, kitchen⦘",
                "⟬⟨NAME⟩, ⦇hair colour, eye colour, build⦈, current outfit tags, light smile, looking at viewer⟭",
                "",
                "Special Cases:",
                "- Normal selfies (no mirror mentioned): ALWAYS include \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\". Never assume a mirror.",
                "- Mirror selfies (mirror/reflection mentioned): Replace the negative phone tags with \"mirror selfie, mirror shot, reflection, holding smartphone\".",
                "- Photos of others only: Omit SENDER's ⟬⟭ block; write ⟬⟭ blocks only for visible subjects.",
                "- Voyeur/sneaky: Add \"looking away, -1::looking at viewer::\" (plus \"hidden camera, voyeurism, from behind\"/\"from side\" if sneaky).",
                "- Motion/rushed: \"motion blur\" for fast action; \"cropped, out of frame\" for rushed shots.",
                "- Readable text (signs, notes, screens): Add \"text\" (and e.g. \"english text\") only when intended; do not add quality or artist tags.",
                "- Nudity (when warranted): Include defined lorebook body traits (body hair, nipple/breast details)."
            ].join("\n")
        },
        // 9.1.12: dedicated two-step Messenger photo rules. Live photos trim location/outfit
        // instructions when Hook D / Hook A (or Cast / Daily Outfit) will inject them.
        messenger_photo_live_prompt: {
            description: "Two-step live photo prompt rules (defers to location/outfit hooks)",
            filter: ["messenger", "image"],
            user: "",
            default: [
                "[ LIVE PHOTO PROTOCOL ]",
                "Output a NovelAI V5 image prompt for this live photo: one scene block in ⦗⦘, then one character block in ⟬⟭ per visible character. Separate EVERY tag with commas.",
                "",
                "Format:",
                "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules (strictly from chat, story, and lorebook):",
                "- RATING: Default to \"rating:general\" unless context clearly justifies:",
                "  - \"rating:sensitive\": swimwear, mild cleavage, casual shirtless, visible underwear without erotic framing, artistic non-sexual nudity.",
                "  - \"rating:questionable\": partial nudity, seductive lingerie, implied sexual activity.",
                "  - \"rating:explicit\": visible genitals, arousal, sex acts, full nudity with erotic intent.",
                "- SUBJECT_TAGS: Lead with count and gender (\"solo, 1girl\", \"1boy\", \"2girls\", etc. — no repeats, NEVER names here). No people → \"background dataset, no humans\" (add \"scenery\" if landscape). Anthro/furry → lead with \"fur dataset\".",
                "- SCENE_DESC: Concise Danbooru tags or brief natural-language description of what is happening, with NO room, place, time, or lighting words. Use \"weight::tag::\" / \"-weight::tag::\" in ⦗⦘ only — never inside ⦇⦈ and never on clothing or nudity tags inside ⟬⟭.",
                "- ANGLE: Framing (\"close-up\", \"bust shot\", \"upper body\", \"cowboy shot\", \"full body\", \"from above\"/\"below\"/\"side\"/\"behind\", \"pov\", \"pov hands\", \"dutch angle\" for clumsy shots).",
                "${LOCATION_RULE}",
                "- NAME (in ⟬⟭): Wrap known characters' exact names in ⟨⟩ (e.g., \"⟨NAME⟩\"). Unnamed people → neutral descriptor without ⟨⟩. Omit the user unless clearly present.",
                "- PHYSICAL_DESC (in ⟬⟭): Known constant lorebook traits ONLY, inside ⦇⦈ (e.g., \"⦇hair colour, eye colour, build⦈\"). Never invent traits for known characters.",
                "${CLOTHES_RULE}",
                "- EXPRESSION & ACTIVITY (in ⟬⟭): Mood, gaze (\"looking at viewer\", \"looking away\"), pose, action, and conditions (\"light smile\", \"blush\", \"sweat\", \"messy hair\", \"wet hair\").",
                "- INTERACTIONS (2+ characters, in ⟬⟭): Tag initiator with \"source#action\", recipient with \"target#action\", or shared with \"mutual#action\" (e.g., \"source#hug, target#hug\", \"mutual#holding hands\").",
                "",
                "FORMAT EXAMPLE (shape only — never copy placeholders; derive all tags from THIS context):",
                "⦗rating:general, solo, 1girl, casual selfie, 1.33::selfie::, foreshortening, close-up, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::, location, detailed background${EXAMPLE_LOC}⦘",
                "⟬⟨NAME⟩, ⦇hair colour, eye colour, build⦈${EXAMPLE_CLOTHES}, light smile, looking at viewer⟭",
                "",
                "Special Cases:",
                "- Normal selfies (no mirror mentioned): ALWAYS include \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\". Never assume a mirror.",
                "- Mirror selfies (mirror/reflection mentioned): Replace the negative phone tags with \"mirror selfie, mirror shot, reflection, holding smartphone\".",
                "- Photos of others only: Omit SENDER's ⟬⟭ block; write ⟬⟭ blocks only for visible subjects.",
                "- Voyeur/sneaky: Add \"looking away, -1::looking at viewer::\" (plus \"hidden camera, voyeurism, from behind\"/\"from side\" if sneaky).",
                "- Motion/rushed: \"motion blur\" for fast action; \"cropped, out of frame\" for rushed shots.",
                "- Readable text (signs, notes, screens): Add \"text\" (and e.g. \"english text\") only when intended; do not add quality or artist tags.",
                "- Nudity (when warranted): Include defined lorebook body traits (body hair, nipple/breast details)."
            ].join("\n")
        },
        messenger_photo_old_prompt: {
            description: "Two-step historic/camera-roll photo prompt rules",
            filter: ["messenger", "image"],
            user: "",
            default: [
                "[ HISTORIC PHOTO PROTOCOL ]",
                "Output a NovelAI V5 image prompt for this older camera-roll photo: one scene block in ⦗⦘, then one character block in ⟬⟭ per visible character. Separate EVERY tag with commas.",
                "",
                "Format:",
                "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules (strictly from the photo description and lorebook — never from live state):",
                "- RATING: Default to \"rating:general\" unless the photo description clearly justifies:",
                "  - \"rating:sensitive\": swimwear, mild cleavage, casual shirtless, visible underwear without erotic framing, artistic non-sexual nudity.",
                "  - \"rating:questionable\": partial nudity, seductive lingerie, implied sexual activity.",
                "  - \"rating:explicit\": visible genitals, arousal, sex acts, full nudity with erotic intent.",
                "- SUBJECT_TAGS: Lead with count and gender (\"solo, 1girl\", \"1boy\", \"2girls\", etc. — no repeats, NEVER names here). No people → \"background dataset, no humans\" (add \"scenery\" if landscape). Anthro/furry → lead with \"fur dataset\".",
                "- SCENE_DESC: Concise Danbooru tags or brief natural-language description of what is happening. Add \"year XXXX\" only when a past year is stated. Use \"weight::tag::\" / \"-weight::tag::\" in ⦗⦘ only — never inside ⦇⦈.",
                "- ANGLE: Default to candid/posed framing (\"upper body\", \"cowboy shot\", \"full body\", \"wide shot\", \"from side\", \"pov\", \"dutch angle\"). Use real-time selfie tags ONLY if the photo description explicitly says selfie.",
                "- LOCATION_TAGS: Start with \"location, detailed background\", then \"indoors\" or \"outdoors\", time of day, lighting, and setting tags strictly from the photo description.",
                "- NAME (in ⟬⟭): Wrap known characters' exact names in ⟨⟩ (e.g., \"⟨NAME⟩\"). Unnamed people → neutral descriptor without ⟨⟩. Omit the user unless clearly present.",
                "- PHYSICAL_DESC (in ⟬⟭): Known constant lorebook traits ONLY, inside ⦇⦈ (e.g., \"⦇hair colour, eye colour, build⦈\"). Never invent traits for known characters.",
                "- CLOTHES (in ⟬⟭): Mandatory for people, strictly from the photo description (never what they wear right now). Use \"nude\" ONLY if explicitly unclothed.",
                "- EXPRESSION & ACTIVITY (in ⟬⟭): Mood, gaze (\"looking at viewer\", \"looking away\"), pose, action, and conditions from the photo description.",
                "- INTERACTIONS (2+ characters, in ⟬⟭): Tag initiator with \"source#action\", recipient with \"target#action\", or shared with \"mutual#action\" (e.g., \"source#hug, target#hug\", \"mutual#holding hands\").",
                "",
                "FORMAT EXAMPLE (shape only — never copy placeholders; derive all tags from THIS photo):",
                "⦗rating:general, solo, 1girl, candid photo, upper body, location, detailed background, outdoors, afternoon, sunlit park, trees⦘",
                "⟬⟨NAME⟩, ⦇hair colour, eye colour, build⦈, outfit from photo description, light smile, looking at viewer⟭",
                "",
                "Special Cases:",
                "- Selfies (ONLY if stated): Normal selfie → \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\". Mirror selfie → \"mirror selfie, mirror shot, reflection, holding smartphone\".",
                "- Photos of others only: Omit SENDER's ⟬⟭ block; write ⟬⟭ blocks only for visible subjects.",
                "- Motion/rushed: \"motion blur\" for fast action; \"cropped, out of frame\" for rushed shots.",
                "- Readable text (signs, notes, screens): Add \"text\" (and e.g. \"english text\") only when intended; do not add quality or artist tags.",
                "- Nudity (when warranted): Include defined lorebook body traits (body hair, nipple/breast details)."
            ].join("\n")
        },
        cot_prompt: {
            description: "Internal monologue guideline for the hidden thought block",
            filter: ["global"],
            user: "",
            default: [
                // 9.1.12: seven numbered rules for a thought of a few dozen words, as prose.
                "## Internal Monologue",
                "Before the reply, write the character's private thought in ⟅THOUGHT: ...⟆, in the first person and under ${THOUGHT_WORD_LIMIT} words.",
                "Base it on the recent messages and on their personality, motives, mood, clothes and condition. They know only what they could know, and understand only what their intelligence allows.",
                "Show their feelings vividly, in plain and direct words, with no metaphors. Think about the feelings, not about how to word the reply. Drink, arousal, fear or panic can make the thoughts jump."
            ].join("\n")
        },
        messenger_context: {
            description: "Messenger app context line for persona block",
            filter: ["messenger"],
            user: "",
            default: "Context: Smartphone Messaging App."
        },
        messenger_sms_constraint: {
            description: "Messenger reply length constraint",
            filter: ["messenger"],
            user: "",
            default: "Constraint: Keep replies short (SMS length)."
        },
        messenger_image_reinforcement: {
            description: "Extra image prompt detail reminder in chat generation",
            filter: ["messenger", "image"],
            user: "",
            default: "[ INSTRUCTION: If you include an image prompt (⦗⦘ / ⟬⟭), keep its tags detailed and comma-separated — do not abbreviate tags to fit the chat text length limit. Keep the text message itself short. ]"
        },
        messenger_narrative_awareness: {
            description: "Story context awareness instruction",
            filter: ["messenger"],
            user: "",
            default: "Characters who were present or would have heard about these events know them and can react to or act on them. Someone who could not have known stays unaware."
        },
        messenger_private_mode: {
            description: "Private DM chat mode header block",
            filter: ["messenger"],
            user: "",
            default: "[ PRIVATE CHAT MODE ]\nThis is a private chat between ${CONTACT_NAME} and ${PERSONA_NAME} (user).\n${REPLY_AS}${STYLE_LINE}${VERBOSITY}\nIf you use emoticons, never repeat the same emoticon consecutively or reuse one from recent messages.\nWrite only the raw message (plus any protocol blocks explicitly requested below, such as thoughts or image prompts).${LANGUAGE_OVERRIDE}"
        },
        // 9.1.12: face to face. These take the place of the texting ones, as on a call. Before, a later
        // block had to override the texting rules, and the prompt held both.
        messenger_in_person_persona: {
            description: "In person: roleplay voice, in place of the messaging style",
            filter: ["messenger"],
            user: "",
            default: "[ Style: In person ]\n[ Instruction: Roleplay as the character defined in the Lorebook/Memory. Translate their personality into the way they speak out loud, face to face, based on their age, traits, habits and mood. Avoid cliches. ]"
        },
        messenger_in_person_context: {
            description: "In person: context line for persona block",
            filter: ["messenger"],
            user: "",
            default: "Context: A conversation face to face."
        },
        messenger_in_person_constraint: {
            description: "In person: reply length constraint",
            filter: ["messenger"],
            user: "",
            default: "Constraint: Keep replies short, as people do when they talk."
        },
        messenger_in_person_mode: {
            description: "In person mode header block",
            filter: ["messenger"],
            user: "",
            default: "[ IN-PERSON SCENE ]\n${CONTACT_NAME} and ${PERSONA_NAME} (user) are together, face to face. They see and hear each other.\n${REPLY_AS}Write what ${SPEAKER} says out loud to ${LISTENER} (plus any protocol blocks explicitly requested below, such as thoughts). ${VERBOSITY}${ACTION_RULE}\nNo texting shorthand (no \"lol\"), no emoji, no emoticons,${PHOTO_RULE} and no mention of typing, phones or messages unless someone picks up a phone.${LANGUAGE_OVERRIDE}"
        },
        messenger_in_person_reply: {
            description: "In person: reply instruction",
            filter: ["messenger"],
            user: "",
            default: "${COT_LEAD}Write what ${SPEAKER} says next to ${LISTENER}, face to face.${REACTION_NOTE}${IMAGE_CLAUSE}${OTHER_CHATS_NOTE} If the last line also belongs to ${SPEAKER}, continue or complement it without repeating it. Do not prepend the name."
        },
        // 9.1.12: a voice call (messenger/calls.ts). These take the place of the texting ones above and below.
        messenger_call_persona: {
            description: "Voice call: roleplay voice, in place of the messaging style",
            filter: ["messenger"],
            user: "",
            default: "[ Style: Voice call ]\n[ Instruction: Roleplay as the character defined in the Lorebook/Memory. Translate their personality into the way they speak out loud on the phone, based on their age, traits, habits and mood. Important: Generate ONE turn ONLY. Exclude name, timestamp and emotion labels from your reply. ]"
        },
        messenger_call_context: {
            description: "Voice call: context line for persona block",
            filter: ["messenger"],
            user: "",
            default: "Context: Voice call on a smartphone."
        },
        messenger_call_constraint: {
            description: "Voice call: reply length constraint",
            filter: ["messenger"],
            user: "",
            default: "Constraint: One turn of speech: one to three short sentences."
        },
        messenger_call_mode: {
            description: "Voice call mode header block",
            filter: ["messenger"],
            user: "",
            default: "[ VOICE CALL ]\n${CONTACT_NAME} and ${PERSONA_NAME} (user) are on a phone call. They are in different places and hear each other live.\n${REPLY_AS}Write only what is said out loud (plus any protocol lines explicitly requested below, such as thoughts). The words must show the mood, because the reader gets only text.\nA sound that the other person can hear may go between asterisks, in four words or fewer, such as *laughs softly* or *a door closes*. Use one at most, and only when it adds something. Never describe a look, a gesture, clothes or anything else that can only be seen.\n${CONTACT_NAME} knows only what can be heard on the call. ${CONTACT_NAME} does not see ${PERSONA_NAME}.\nNo texting shorthand, no emoji, no emoticons, no links, no photos.${LANGUAGE_OVERRIDE}"
        },
        messenger_call_reply_npc: {
            description: "Voice call: reply instruction when NPC speaks",
            filter: ["messenger"],
            user: "",
            default: "Write what ${CONTACT_NAME} says next on the call to ${PERSONA_NAME}.${REACTION_NOTE}${OTHER_CHATS_NOTE}"
        },
        messenger_call_reply_persona: {
            description: "Voice call: reply instruction when player persona speaks",
            filter: ["messenger"],
            user: "",
            default: "${COT_LEAD}Write what ${PERSONA_NAME} says next on the call to ${CONTACT_NAME}.${OTHER_CHATS_NOTE}"
        },
        messenger_group_mode: {
            description: "Group chat mode header block",
            filter: ["messenger", "group"],
            user: "",
            default: "[ GROUP CHAT MODE ]\nThis is a group chat named \"${GROUP_NAME}\".\nMembers: ${MEMBERS_LIST}\n${REPLY_AS}Forbidden role${S} (never reply as): ${FORBIDDEN_NAMES}.${MEMBER_STYLE_RULES}\nIf you use emoticons, never repeat the same emoticon consecutively or reuse one from recent messages.\nFollow the reply format in the final instruction below.${LANGUAGE_OVERRIDE}"
        },
        messenger_dm_reply_npc: {
            description: "DM reply instruction when NPC writes to player",
            filter: ["messenger"],
            user: "",
            default: "Write the next message from ${CONTACT_NAME}, addressed to ${PERSONA_NAME}.${REACTION_NOTE}${IMAGE_CLAUSE}${OTHER_CHATS_NOTE} If the previous message also belongs to ${CONTACT_NAME}, continue or complement it without repeating it. ${CONTACT_NAME} is not aware of ${PERSONA_NAME}'s location and will not initiate an in-person meeting unless the context proposes one."
        },
        messenger_dm_reply_persona: {
            description: "DM reply instruction when player persona writes",
            filter: ["messenger"],
            user: "",
            default: "${COT_LEAD}Write the next message from ${PERSONA_NAME}, addressed to ${CONTACT_NAME}.${REACTION_NOTE}${IMAGE_CLAUSE}${OTHER_CHATS_NOTE} If the previous message also belongs to ${PERSONA_NAME}, continue or complement it without repeating it. ${PERSONA_NAME} is not aware of ${CONTACT_NAME}'s location and will not initiate an in-person meeting unless the context proposes one."
        },
        messenger_group_reply_persona: {
            description: "Group reply instruction when player persona writes",
            filter: ["messenger", "group"],
            user: "",
            default: "${COT_LEAD}Write the next message from ${PERSONA_NAME} in the group chat \"${GROUP_NAME}\", addressed to the group.${REACTION_NOTE}${IMAGE_CLAUSE} If the previous message also belongs to ${PERSONA_NAME}, continue or complement it without repeating it. Do not prepend the name or 【】 brackets, just output the message. ${PERSONA_NAME} is not aware of other members' locations and will not initiate an in-person meeting unless the context proposes one."
        },
        messenger_group_reply_locked: {
            description: "Group reply instruction when one NPC member is already chosen",
            filter: ["messenger", "group"],
            user: "",
            default: "Write the next message from ${SPEAKER} in the group chat \"${GROUP_NAME}\".${IMAGE_CLAUSE} Do not prepend the name or 【】 brackets, just output the message. Match ${SPEAKER}'s personality and role. If the last message also belongs to ${SPEAKER}, complement or emphasize it instead of repeating it."
        },
        messenger_group_reply: {
            description: "Group reply instruction when an NPC member writes",
            filter: ["messenger", "group"],
            user: "",
            default: "${REPLY_AS}${EXCLUDE_PERSONA} Start with the chosen character's exact name from the list enclosed in 【】, then immediately output ${COT_BEFORE_MESSAGE}their next group message.${IMAGE_CLAUSE}\nFormat:\n【Name】${THOUGHT_LINE}Message${IMAGE_PROMPT_LINE}\nMatch the character's personality and role. If the last speaker is the same character, complement or emphasize their previous message instead of repeating it."
        },
        messenger_group_reply_multi: {
            description: "Group reply instruction when multiple NPC members can reply in one turn",
            filter: ["messenger", "group"],
            user: "",
            default: "${REPLY_AS}${EXCLUDE_PERSONA} Write replies from 1 to ${MAX_RESPONDERS} different available characters who would naturally respond right now (do not force everyone to speak if only one or two would). Start each character's reply on a new line with their exact name enclosed in 【】, followed immediately by ${COT_BEFORE_MESSAGE}their message.${IMAGE_CLAUSE}\nFormat:\n【Name 1】${THOUGHT_LINE}Message\n【Name 2】 Message${IMAGE_PROMPT_LINE}\nKeep each reply brief and in character. Never write a line for ${PERSONA_NAME}, and never have the same character reply twice in a row."
        },
        messenger_chat_summarization: {
            description: "Chat transcript summarization rules",
            filter: ["messenger"],
            user: "",
            default: [
                "Context: Content below is a messages transcript of the online chat within a Smartphone Messaging App.",
                "Instruction: Analyze the conversation and provide a summarization.",
                "Rules:",
                "1. Take in consideration the provided records of each participant to better understand their goals and reactions.",
                "2. Do not assume player's intentions and feelings.",
                "3. Mention known circumstances in the beginning, e.g. time of day, weather, location and current wardrobe of the participants.",
                "4. If a file or multiple files were sent during conversation - consider it as an action. Provide a brief description of each plot important media.",
                "5. When summarizing, adhere to a laconic factual presentation briefly mentioning the key events.",
                "6. Fit the summary into the limit of ${SUMMARY_WORD_LIMIT} words.",
                "7. Do not add a header, output only raw description."
            ].join("\n")
        },
        messenger_scene_shot: {
            description: "Scene visualization image prompt instruction",
            filter: ["messenger", "image"],
            user: "",
            default: [
                "[ Instruction: You are an inconspicuous observer of the unfolding events. You must output an image prompt for current scene state — analyze overall context and the recent transcript for perfect depiction of the moment.",
                "",
                "Rules:",
                "- If multiple characters are interacting — include them all.",
                "- Characters are unaware of your presence: they must not pose nor look at the camera; NO selfies.",
                "- Take into account the current actions, apparel and mood of the characters:",
                "    - Consider each character's expression from context and their last message.",
                "    - Consider each character's clothing (or lack of it) from the situation.",
                "- Append \"location, detailed background\" tags.",
                "- All tags must be comma-separated.",
                "",
                "No dialogue, no narration, no markdown, no quotes, no extra text, no comments. Output only one procedural image prompt in format described above. ]"
            ].join("\n")
        },
        clickr_wrong_image: {
            description: "Clickr Oopsie: accidental private image stage",
            filter: ["clickr", "image"],
            user: "",
            default: "[ Instruction: Generate a provocative, intimate, explicit, or embarrassing photo that ${CONTACT_NAME} accidentally sends to the wrong contact. It may depict ${CONTACT_NAME}, another character, a couple, a group, or an object (\"no humans\"). Accompany the photo with a short out-of-context caption as if meant for an imagined conversation — do NOT imply any awareness of sending it to the wrong person. Format the photo using the IMAGE SENDING PROTOCOL above. ]"
        },
        clickr_wrong_image_reaction: {
            description: "Clickr Oopsie: reaction after mistaken send",
            filter: ["clickr"],
            user: "",
            default: "[ Instruction: Write ${CONTACT_NAME}'s immediate text reaction as they realize or acknowledge they just sent the previous photo by mistake. Match ${CONTACT_NAME}'s personality and the context (panic, stuttering excuses, playing it off, or claiming it was intentional). Do NOT include an image prompt. ]"
        },
        clickr_invite_to_group: {
            description: "Clickr Party Starter: invite player to new group",
            filter: ["clickr", "group"],
            user: "",
            default: "[ Instruction: Characters are considering to invite ${PERSONA_NAME} to this chat. Next message must refer to the idea. ]"
        },
        clickr_lust_proactive_message: {
            description: "Clickr Give A Hand: lustful plea messages",
            filter: ["clickr"],
            user: "",
            default: "[ Instruction: Write a message from ${CONTACT_NAME} while overwhelmed by sexual frustration and craving someone to help them get off. Express their feelings and desires clearly; they may ask to trade erotic photos, but must never ask to meet in person or imply physical contact. Match ${CONTACT_NAME}'s personality (flirtatious, pleading, bold, or desperate; they may be tipsy or not thinking straight). ]"
        },
        clickr_lust_proactive_image: {
            description: "Clickr Give A Hand: explicit selfie instruction",
            filter: ["clickr", "image"],
            user: "",
            default: "[ Instruction: Write a short pleading message from ${CONTACT_NAME} accompanied by a provocative, explicit selfie asking for help with their sexual frustration. Include fitting condition/action tags (such as \"drunk\", \"masturbation\", \"blush\", \"sweat\") where appropriate for the character and context. Format the photo using the IMAGE SENDING PROTOCOL above. ]"
        },
        clickr_bloomr_matches: {
            description: "Clickr Match Maker: generate Bloomr match list",
            filter: ["clickr"],
            user: "",
            default: "[ Instruction: Analyze this character's personality and dating app profile and generate 2 to 6 adult matches (every match MUST be age 18 or older), scaled to their popularity. Match gender to the character's stated preferences/orientation (default to opposite sex if unspecified). Pick fitting adult ages; if generating more than 3 matches, vary a couple of ages outside the character's usual range. Invent varied, realistic names. Output ONLY a plain list in \"Name, age (sex)\" format, one per line, with no extra text or annotations.\nExample format:\nAlex, 25 (female)\nSam, 31 (male) ]"
        },
        clickr_party_starter: {
            description: "Clickr Party Starter: group chat creation block",
            filter: ["clickr", "group"],
            user: "",
            default: [
                "[ GROUP CHAT GENERATION INSTRUCTION ]",
                "Analyze the character profiles listed above and invent a plausible group chat based on shared interests, mutual relationships, or a plan/event.",
                "- NAME: A casual or formal group name, up to 24 characters.",
                "- MEMBERS: 3 to 6 exact character names from the profiles above, comma-separated.",
                "- CONTEXT: One or two sentences explaining why the group was created.",
                "- LOGO: A SINGLE line of comma-separated Stable Diffusion tags for the group avatar (no ⦗⦘ or ⟬⟭ brackets; include \"rating:safe\", and add \"no humans\" if no characters appear).",
                "Output ONLY these four labeled lines with no markdown bolding or bullets:",
                "",
                "NAME: Weekend Plans",
                "MEMBERS: NameOne, NameTwo, NameThree",
                "CONTEXT: Friends coordinating plans for Friday night and sharing updates.",
                "LOGO: rating:safe, no humans, night city skyline, starry sky, warm streetlights"
            ].join("\n")
        },
        clickr_scrollr_date_post: {
            description: "Clickr Match Maker: Scrollr date story post",
            filter: ["clickr"],
            user: "",
            default: [
                "[ Instruction: Write a social media story post for ${CONTACT_NAME} after matching on a dating app with: ${PARTNER_INFO}. Write either a vivid present-tense update during the date (mentioning upcoming plans) OR a detailed aftermath of how the date went. Be sincere and in character, referencing past context if relevant. ${NSFW_FETISH_NOTE}No conversational framing, no reply.${NSFW_LABEL}${DRAMA_NOTE}",
                "Use line breaks for emphasis. 40-100 words. You may add 2-7 relevant hashtags right after the prose.",
                "CRITICAL: You MUST include a photo after the prose and hashtags using the IMAGE SENDING PROTOCOL above (⦗...⦘ followed by ⟬...⟭ blocks for both people).",
                "The photo must show both people in a selfie or candid/staged moment fitting the date. ${NSFW_IMAGE_NOTE}For the partner's ⟬⟭ block, put ⟨PartnerName⟩ followed by comma-separated appearance tags (and age/gender descriptor if they have no lorebook entry). Describe the location in detail.",
                "Do not prepend the author's name. Output only the post prose, optional hashtags, and the image prompt block. ]"
            ].join("\n")
        },
        scrollr_context: {
            description: "Scrollr app context line for persona block",
            filter: ["scrollr"],
            user: "",
            default: "Context: Smartphone Social Media App."
        },
        scrollr_post_instruction: {
            description: "Scrollr public post generation task",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Write a public social media post for ${AUTHOR_NAME}: one idea, opinion, statement, hook, or question based on their personality and recent events. No conversational framing, no reply. Use line breaks for emphasis. 20-50 words. You may add 2-7 relevant hashtags right after the prose. ${IMAGE_CLAUSE}Do not prepend the author's name. ]"
        },
        scrollr_post_image_clause: {
            description: "Scrollr post instruction clause when media is required",
            filter: ["scrollr", "image"],
            user: "",
            default: "CRITICAL: You MUST include a photo after the prose and hashtags using the IMAGE SENDING PROTOCOL above, e.g.:\nPost text here #tag1 #tag2\n⦗rating:safe, scene tags, location, detailed background⦘\n⟬⟨Name⟩, ⦇appearance tags⦈, outfit, expression, action⟭\nOutput only the post text, optional hashtags, and the image prompt block.",
            partFraming: ["", " "]
        },
        scrollr_post_text_only_clause: {
            description: "Scrollr post instruction clause for text-only posts",
            filter: ["scrollr", "image"],
            user: "",
            default: "This post is attachment free — Do NOT add image prompt nor any descriptive block.",
            partFraming: ["", " "]
        },
        scrollr_comment_random_fan: {
            description: "Scrollr comment from anonymous internet user",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Write a short public reply from a random internet user (${FAN_PROFILE}). Invent a unique single-word nickname with NO spaces (never reuse a nickname from the comments above). Format the entire output as \"@nickname: <comment>\" — ${LENGTH_PART}${TONE_PART}Output ONLY that single \"@nickname: <comment>\" line with no quotes or preamble. ]"
        },
        scrollr_comment_author_reply: {
            description: "Scrollr comment when post author replies to comments",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Write a short reply from ${AUTHOR_NAME} as the author of this post responding to the comments. 1-2 sentences, complete and grammatically finished. Output only the comment text. ]"
        },
        scrollr_comment_mention_reply: {
            description: "Scrollr comment when post mentions a character via @",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: The post explicitly mentions this character via @mention. Write a short reply from ${AUTHOR_NAME}. 1-2 sentences, complete and grammatically finished. Output only the comment text. ]"
        },
        scrollr_comment_contact_reply: {
            description: "Scrollr comment from a contact on a post",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Write a short reply from ${AUTHOR_NAME} to this post. 1-2 sentences, complete and grammatically finished. Output only the comment text. ]"
        },
        scrollr_comment_finish_sentence: {
            description: "Scrollr comment retry when generation truncated mid-sentence",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Keep it concise and finish with a complete sentence ending in punctuation (. ! ?). ]"
        },
        scrollr_comment_no_duplicate: {
            description: "Scrollr comment retry when duplicate of previous comment",
            filter: ["scrollr"],
            user: "",
            default: "[ Instruction: Do NOT repeat the previous comment verbatim. Write a different reply with clearly different wording. ]"
        },
        scrollr_inbox_dm_reaction: {
            description: "Messenger DM reaction after player comments on Scrollr post",
            filter: ["scrollr", "messenger"],
            user: "",
            default: "[ Instruction: ${PLAYER_NAME} just left a comment under ${AUTHOR_NAME}'s post in Scrollr. Write the next message from ${AUTHOR_NAME} as a reaction. Consider previous interactions as well. ]"
        },
        scrollr_bg_post_system: {
            description: "Background Scrollr post system block",
            filter: ["scrollr"],
            user: "",
            default: "[ SYSTEM INSTRUCTION ]\nYou are ${AUTHOR_NAME}. Write a brief, casual Scrollr post in your own voice. Keep it 1-3 sentences.${TIME_CTX}${GLOBAL_CTX}"
        },
        scrollr_bg_post_user: {
            description: "Background Scrollr post user prompt",
            filter: ["scrollr"],
            user: "",
            default: "Write a natural Scrollr post as this character."
        },
        scrollr_bg_post_image_system: {
            description: "Background Scrollr post companion image system block",
            filter: ["scrollr", "image"],
            user: "",
            default: "Generate ONE line of comma-separated Stable Diffusion image tags (Danbooru style) for a photo accompanying a social media post by ${AUTHOR_NAME}. Include rating:safe (or a higher rating only if warranted), subject count/gender (or \"no humans\"), scene/pose, outfit, and \"location, detailed background\" tags. Output ONLY the comma-separated tags on one line — no sentences, no brackets, no preamble."
        },
        scrollr_bg_post_image_user: {
            description: "Background Scrollr post companion image user prompt",
            filter: ["scrollr", "image"],
            user: "",
            default: "Post by ${AUTHOR_NAME}: \"${POST_TEXT}\"\nWrite the single line of comma-separated image tags for the accompanying photo."
        },
        scrollr_bg_comment_contact: {
            description: "Background Scrollr comment from a contact",
            filter: ["scrollr"],
            user: "",
            default: "[ SYSTEM INSTRUCTION ]\nYou are ${COMMENTER_NAME}. Write a brief, natural Scrollr comment (1 sentence) reacting to this post.${TIME_CTX}"
        },
        scrollr_bg_comment_random_fan: {
            description: "Background Scrollr comment from anonymous user",
            filter: ["scrollr"],
            user: "",
            default: "[ SYSTEM INSTRUCTION ]\nYou are an anonymous Scrollr user. Invent a unique nickname and start with \"@nickname: \". Write one short public reaction in ${TONE} tone.${TIME_CTX}"
        },
        scrollr_bg_comment_user_random: {
            description: "Background Scrollr random-fan comment user prompt",
            filter: ["scrollr"],
            user: "",
            default: "Write a comment as a random internet user."
        },
        scrollr_bg_comment_user_contact: {
            description: "Background Scrollr contact comment user prompt",
            filter: ["scrollr"],
            user: "",
            default: "Write a comment as ${COMMENTER_NAME}."
        },
        bloomr_image_protocol: {
            description: "Bloomr profile image prompt protocol",
            filter: ["bloomr", "image"],
            user: "",
            default: [
                "[ PROFILE PHOTO FORMAT ]",
                "After the profile fields below, include a Stable Diffusion prompt for ${CHAR_NAME}'s dating profile photo: one scene block in black tortoise shell brackets (⦗⦘), followed by one character block in white tortoise shell brackets (⟬⟭) for ${CHAR_NAME} (plus one ⟬⟭ block for any additional person in frame).",
                "Do NOT wrap the image prompt in square brackets ([]), markdown, or prose descriptions. EVERY tag inside ⦗⦘ and ⟬⟭ MUST be separated by commas.",
                "",
                "Format:",
                "⦗SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules — base strictly on the lorebook:",
                "- SUBJECT_TAGS: Start with count and gender (\"1girl\", \"1boy\", etc. — no repeats). NEVER put character names here.",
                "- SCENE_DESC: Short comma-separated description of the scene.",
                "- ANGLE: For a casual selfie, include \"1.33::selfie::, foreshortening\". Add \"dutch angle\" if candid/clumsy, plus framing (\"close-up\", \"upper body\", \"full body\", \"from side\", etc.).",
                "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\", time of day, and brief setting details. Public → \"people, crowd in background\" if implied. Dark scene → \"very dark, dim lighting\".",
                "- NAME (inside ⟬⟭): Use \"⟨${CHAR_NAME}⟩\" for the main character. For any other known character, wrap their name in ⟨⟩; for unnamed people, omit ⟨⟩ and use a neutral descriptor (e.g., \"young man\").",
                "- PHYSICAL_DESC (inside ⟬⟭): Known constant lorebook appearance tags only, enclosed in ⦇⦈, e.g. \"⦇hair colour, eye colour, build⦈\". Do not invent traits.",
                "- CLOTHES (inside ⟬⟭): Mandatory for people. Use fitting outfit tags from the lorebook/context; use \"nude\" ONLY if explicitly unclothed.",
                "- EXPRESSION & ACTIVITY (inside ⟬⟭): Mood, pose, action, and condition tags fitting the profile vibe.",
                "",
                "Special Cases:",
                "- Normal selfies (no mirror mentioned): Include \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\".",
                "- Mirror selfies (mirror/reflection mentioned): Replace those negative phone tags with \"mirror selfie, mirror shot, reflection, holding smartphone\".",
                "- Nudity (only if spiciness warrants it): Include known lorebook body traits if defined (body hair, nipple size/colour, breast size/shape).",
                "",
                "FORMAT EXAMPLE (shape only — derive all tags from THIS character):",
                "⦗1girl, candid outdoor shot, upper body, location, detailed background, outdoors, afternoon, park bench, dappled sunlight⦘",
                "⟬⟨NAME⟩, ⦇hair colour, eye colour, build⦈, casual jacket, jeans, relaxed smile, looking at camera⟭"
            ].join("\n")
        },
        bloomr_profile_protocol: {
            description: "Bloomr dating app profile generation template",
            filter: ["bloomr"],
            user: "",
            default: [
                "[ DATING APP PROFILE PROTOCOL ]",
                "Create a dating app profile for ${CHAR_NAME}. The profile must feel ${ADJECTIVE} — reflect that tone in the bio, interests, and photo.",
                "After the profile fields, add the profile photo prompt using the PROFILE PHOTO FORMAT above. Photo notes:",
                "- Optional visual flair is welcome (vignette, film grain, monochrome, warm lighting, etc.).",
                "${SPICINESS_2_3}- Occasionally another person may appear in the background, keeping ${CHAR_NAME} as the main focus.",
                "${SPICINESS_4_5}- Describe the surroundings and atmosphere in detail.",
                "",
                "Output strictly in this template (no markdown bolding, no extra commentary):",
                "",
                "NAME: name, nickname, or alias",
                "SEX: Male or Female",
                "LOCATION: city, region, or area (leave blank if unclear)",
                "BIO: first-person self-description up to 240 characters matching the character's voice and grammar${PREFERRED_LANGUAGE}",
                "INTERESTS: comma-separated list of 5-7 ${KINKS_PREFIX}hobbies in the same language as the bio",
                "POPULARITY: integer from 1 to 10 estimating their appeal",
                "",
                "⦗base prompt⦘",
                "⟬⟨${CHAR_NAME}⟩, ⦇appearance tags⦈, outfit, expression, activity⟭"
            ].join("\n")
        },
    lustron_comment_random_fan: {
        description: "Lustron comment from an anonymous subscriber",
        filter: ["lustron"],
        user: "",
        default: "[ Instruction: Write a short comment under this adult subscription-site post from a random subscriber (${FAN_PROFILE}). Invent a unique single-word nickname with NO spaces (never reuse a nickname from the comments above). Format the entire output as \"@nickname: <comment>\" — ${LENGTH_PART}${TONE_PART}Output ONLY that single \"@nickname: <comment>\" line with no quotes or preamble. ]"
    },
    lustron_comment_creator_reply: {
        description: "Lustron comment when the creator replies in the thread",
        filter: ["lustron"],
        user: "",
        default: "[ Instruction: Write a short reply from ${AUTHOR_NAME}, the creator of this post, to the comments under it. Stay in character: flirty, teasing, engaging with their subscribers. 1-2 sentences, complete and grammatically finished. Output only the comment text. ]"
    },
    lustron_comment_contact_reply: {
        description: "Lustron comment from another contact on a post",
        filter: ["lustron"],
        user: "",
        default: "[ Instruction: Write a short comment from ${AUTHOR_NAME} reacting to this post by another creator. Stay in character and in their relationship with the author. 1-2 sentences, complete and grammatically finished. Output only the comment text. ]"
    },
        lustron_creator_profile: {
            description: "Lustron creator onboarding profile generation",
            filter: ["lustron"],
            user: "",
            default: [
                "[ Instruction ]",
                "Generate an adult paid-subscription creator profile for ${DISPLAY_NAME}.",
                "Provide these five labeled lines (plain text, no markdown bolding or bullets):",
                "Name: a catchy, spicy creator alias different from their regular name",
                "Description: 3-20 words describing their page",
                "Fetishes: 2-5 short kinks/themes they focus on, comma-separated",
                "Peers: 1-3 exact names of characters from the provided relationships/contacts they would collaborate with (leave empty if none apply)",
                "Tiers: 5 subscription tier names from lowest to highest, comma-separated",
                "",
                "Output ONLY those five lines in \"Key: value\" format."
            ].join("\n")
        },
        lustron_post_image: {
            description: "Lustron image post generation instruction",
            filter: ["lustron", "image"],
            user: "",
            default: [
                "Generate an adult paid-subscription post for ${AUTHOR_LABEL} as an adult content creator.",
                "This post includes visual content (photo or video preview — from a candid selfie to a staged shoot).",
                "The post must include ${OPENNESS}${FETISH_PART}${COLLAB_PART}${TRIVIA_PART}",
                "Write a brief, intriguing caption (1-24 words), followed on new lines by an image prompt using the IMAGE SENDING PROTOCOL above (with rating, ⦗...⦘, and ⟬⟨Real Name⟩, ⦇appearance⦈, ...⟭ — always use each known character's real name inside ⟨⟩, never their Lustron alias/pseudonym).",
                "Output ONLY the caption and image prompt block.",
                "Example:",
                "",
                "${IMAGE_EXAMPLE}"
            ].join("\n")
        },
        lustron_post_story: {
            description: "Lustron story post generation instruction",
            filter: ["lustron"],
            user: "",
            default: [
                "Generate an adult paid-subscription story post for ${AUTHOR_LABEL} as an adult content creator.",
                "Write a vivid first-person story about an experience or fantasy (may include inner thoughts or impressions).",
                "The post must include ${OPENNESS}",
                "Keep it under 200 words. Do NOT prepend the author's name, a title, or annotations, and do NOT include any image prompts or brackets — plain prose only."
            ].join("\n")
        },
        lustron_post_poll: {
            description: "Lustron poll post generation instruction",
            filter: ["lustron"],
            user: "",
            default: [
                "Generate an adult paid-subscription voting poll for ${AUTHOR_LABEL} regarding upcoming content.",
                "${POLL_TYPE_LINE}",
                "First write one short question or intro line for the poll.",
                "Then list 2 to 5 ${POLL_SUBJECT_LINE}, each on its own line starting with a plain hyphen \"- \".",
                "Do NOT include image prompts, numbering, or markdown bullets other than \"- \".",
                "Format example:",
                "",
                "${EXAMPLE}"
            ].join("\n")
        },
};


const LLM_INSTRUCTION_XIALONG_DEFAULT_OVERRIDES: Partial<Record<string, string>> = {
    online_persona_prompt: [
        "[ Style: Chat ]",
        "[ Instruction: Roleplay as the character defined in the Lorebook/Memory. Translate their personality into a realistic text-messaging style based on their age, traits, habits and tech knowledge.",
        "Important: Generate ONE message ONLY. Exclude name, timestamp, emotion and any other addendum from your reply. ]"
    ].join("\n"),
    image_gen_prompt: [
        "[ IMAGE SENDING PROTOCOL ]",
        "Include a NovelAI V5 image prompt ONLY when the character is sharing a photo or the task requires one. Output one scene block in ⦗ ⦘ and one character block in ⟬ ⟭ per visible character.",
        "Use EXACTLY those bracket characters. NEVER use square brackets [ ], round brackets ( ), or 【 】 for a prompt, and never wrap the prompt in anything. Place the prompt on its own lines AFTER any message or post text.",
        "EVERY tag is separated by a comma. Format:",
        "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
        "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
        "- RATING: Default to \"rating:general\" unless context clearly justifies \"rating:sensitive\", \"rating:questionable\", or \"rating:explicit\".",
        "- SUBJECT_TAGS: Lead with count and gender e.g. \"solo, 1boy\", \"2girls\" (no repeats, NO names here). No people → \"background dataset, no humans\". Anthro/furry → lead with \"fur dataset\".",
        "- SCENE_DESC: Concise tags of what is happening, with NO room, place, time, or lighting words. Use \"weight::tag::\" / \"-weight::tag::\" in ⦗⦘ only — never inside ⦇⦈ and never on clothing or nudity tags inside ⟬⟭.",
        "- ANGLE: For a real-time selfie, add \"1.33::selfie::, foreshortening\". Framing → \"close-up\", \"bust shot\", \"upper body\", \"cowboy shot\", \"full body\", \"from below\", \"from above\", \"from side\", \"from behind\", \"pov\", \"pov hands\", \"dutch angle\".",
        "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\", time of day, lighting, and brief setting tags. Public → \"crowd in background\" if implied. Keep all place and lighting tags here.",
        "- NAME: Use ⟨NAME⟩ for known characters inside their ⟬⟭ block. Unnamed → omit ⟨⟩ and use a neutral descriptor.",
        "- PHYSICAL_DESC: KNOWN lorebook appearance tags only, inside ⦇⦈, e.g. ⦇hair colour, eye colour, build⦈. Never invent traits for known characters.",
        "- CLOTHES: Mandatory for people as individual comma-separated tags from context/lorebook. Use \"nude\" ONLY if explicitly unclothed. Never use negative weights on clothing or nudity tags.",
        "- EXPRESSION & ACTIVITY: Mood, gaze (\"looking at viewer\", \"looking away\"), pose, action, and condition tags from context.",
        "- INTERACTIONS (2+ characters, in ⟬⟭): \"source#action\" (initiator), \"target#action\" (recipient), or \"mutual#action\" (shared).",
        "Special Cases:",
        "- Normal selfies (no mirror mentioned): Include \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\".",
        "- Mirror selfies (mirror/reflection mentioned): Replace those negative tags with \"mirror selfie, mirror shot, reflection, holding smartphone\".",
        "- Voyeur/sneaky: Add \"looking away, -1::looking at viewer::\" (and \"hidden camera, voyeurism, peeping\" if sneaky).",
        "- Readable text: Add \"text\" (and e.g. \"english text\") only when intended; do not add quality or artist tags.",
        "- Nudity (when warranted): Include known lorebook body traits if defined (body hair, nipple size/colour, breast size/shape).",
        // The old example was two famous characters at a lake, and Xialong
        // copies examples: it reproduced the lake, the orange jacket and the
        // pink hair into photos that had nothing to do with the scene. This one
        // is deliberately bland, and says outright that it is shape only.
        "FORMAT EXAMPLE \u2014 shape only. Never copy its content; every tag must come from THIS conversation and the lorebook:",
        "",
        "ok fine here",
        "⦗rating:general, solo, 1girl, casual selfie, 1.33::selfie::, foreshortening, close-up, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::, location, detailed background, indoors, night, dim lighting, kitchen⦘",
        "⟬⟨NAME⟩, ⦇hair colour, eye colour⦈, outfit from context, light smile, looking at viewer⟭",
        "",
        "Guideline:",
        "- Prompts MUST be detailed and comma-separated.",
        "- Refer to recent images for coherency."
    ].join("\n"),
    bloomr_image_protocol: [
        "[ PROFILE PHOTO FORMAT ]",
        "After the profile fields below, include a Stable Diffusion prompt for ${CHAR_NAME}'s dating profile photo: one main prompt in ⦗ ⦘ followed by one character prompt in ⟬ ⟭ for ${CHAR_NAME} (plus one ⟬ ⟭ for any additional person in frame).",
        "Use EXACTLY those bracket characters. EVERY tag must be separated by a comma.",
        "Format:",
        "⦗SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
        "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
        "- SUBJECT_TAGS: Count and gender (\"1girl\", \"1boy\", etc.). NO names here.",
        "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\", time of day, and setting.",
        "- NAME: Use ⟨${CHAR_NAME}⟩ for main character; omit ⟨⟩ for unnamed people.",
        "- PHYSICAL_DESC: Known lorebook traits only, enclosed in ⦇⦈.",
        "- Normal selfies: Include \"1.33::selfie::, foreshortening, -1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\".",
        "- Mirror selfies: Use \"mirror selfie, mirror shot, reflection, holding smartphone\" instead.",
        "FORMAT EXAMPLE \u2014 shape only. Never copy its content; derive every tag from THIS character:",
        "⦗1girl, candid outdoor shot, upper body, location, detailed background, outdoors, afternoon, park bench, dappled sunlight⦘",
        "⟬⟨NAME⟩, ⦇hair colour, eye colour, build⦈, outfit from lorebook, expression, looking at camera⟭"
    ].join("\n"),
    cot_prompt: [
        "[ INTERNAL MONOLOGUE ]",
        "Analyze the recent messages and overall discussion spirit and output a private ⟅THOUGHT: ...⟆ block before character's message: take in consideration personality, motivation, current emotional state, apparel and condition. Reaction and understanding must be limited by their situational knowledge and intelligence or be inconsistent due to intoxication, stress or arousal. Write this block from character's perspective in first person: unfiltered thoughts and vivid emotions.",
        "Keep it under ${THOUGHT_WORD_LIMIT} words."
    ].join("\n"),
    scrollr_comment_random_fan: "[ Instruction: Write a short public reply from a random internet user (${FAN_PROFILE}). Invent a unique single-word nickname with NO spaces. Format the entire output as: @nickname: <comment> — ${LENGTH_PART}${TONE_PART}Output ONLY that single line with NO surrounding quotes and no preamble. ]",
    scrollr_post_text_only_clause: "Image prompts and any other attachments are prohibited for this post."
};

function buildDefaultLlmInstructionsStore(): LlmInstructionsStore {
    const catalog = getCombinedLlmInstructionCatalog();
    const glm: Record<string, LlmInstructionEntry> = {};
    for (const key of Object.keys(catalog)) {
        const entry = catalog[key];
        if (entry) glm[key] = { ...entry, filter: [...entry.filter] };
    }
    const xialongBase = cloneLlmInstructionsStore({ "glm-4-6": glm })["glm-4-6"];
    const xialong: Record<string, LlmInstructionEntry> = {};
    for (const [key, entry] of Object.entries(xialongBase)) {
        const overrideDefault = LLM_INSTRUCTION_XIALONG_DEFAULT_OVERRIDES[key] ?? _externalLlmInstructionXialongOverrides[key];
        xialong[key] = overrideDefault ? { ...entry, default: overrideDefault } : entry;
    }
    return { "glm-4-6": glm, "xialong-v1": xialong };
}

function mergeLlmInstructionsStore(existing: LlmInstructionsStore | undefined): LlmInstructionsStore {
    const catalog = getCombinedLlmInstructionCatalog();
    const defaults = buildDefaultLlmInstructionsStore();
    const out = cloneLlmInstructionsStore(defaults);
    for (const [model, keys] of Object.entries(existing || {})) {
        if (!out[model]) out[model] = {};
        for (const [key, entry] of Object.entries(keys || {})) {
            const def = defaults[model]?.[key] || defaults["glm-4-6"]?.[key];
            if (!def) {
                // 9.1.0: an instruction from an external app that has not
                // registered yet this session is kept, not thrown away.
                if (entry && typeof entry === "object" && typeof (entry as any).default === "string") {
                    out[model][key] = {
                        description: String(entry.description || "").slice(0, 64),
                        filter: Array.isArray(entry.filter) ? [...entry.filter] : [],
                        user: typeof entry.user === "string" && entry.user !== (entry as any).default ? entry.user : "",
                        default: (entry as any).default,
                        ...(Array.isArray((entry as any).partFraming) && (entry as any).partFraming.length === 2 ? { partFraming: [String((entry as any).partFraming[0]), String((entry as any).partFraming[1])] as [string, string] } : {})
                    } as any;
                }
                continue;
            }
            out[model][key] = {
                description: (entry.description || def.description || "").slice(0, 64),
                filter: key in catalog ? [...def.filter] : (Array.isArray(entry.filter) && entry.filter.length ? [...entry.filter] : [...def.filter]),
                user: (() => {
                    const u = typeof entry.user === "string" ? entry.user : "";
                    return u === def.default ? "" : u;
                })(),
                default: def.default,
                ...(def.partFraming ? { partFraming: [def.partFraming[0], def.partFraming[1]] as [string, string] } : {})
            };
        }
    }
    return out;
}

async function ensureLlmInstructions(): Promise<LlmInstructionsStore> {
    const prefs = await getPrefs();
    if (_llmInstructionsSynced && prefs.llm_instructions && typeof prefs.llm_instructions === "object") {
        return prefs.llm_instructions;
    }
    const merged = mergeLlmInstructionsStore(prefs.llm_instructions);
    const changed = JSON.stringify(merged) !== JSON.stringify(prefs.llm_instructions || {});
    if (changed) await savePrefs({ ...prefs, llm_instructions: merged });
    _llmInstructionsSynced = true;
    return merged;
}

async function getActiveLlmModelCode(): Promise<string> {
    const prefs = await getPrefs();
    return mapModelDisplayNameToCode(prefs.modelName || "GLM 4.6") || "glm-4-6";
}

async function getLlmInstructionText(
    key: LlmInstructionKey,
    modelCode?: string,
    vars?: Record<string, string>
): Promise<string> {
    await ensureLlmInstructions();
    const prefs = await getPrefs();
    const mc = modelCode || await getActiveLlmModelCode();
    const store = prefs.llm_instructions || buildDefaultLlmInstructionsStore();
    const entry = store[mc]?.[key] || store["glm-4-6"]?.[key];
    if (!entry) return "";
    const catalogDef = LLM_INSTRUCTION_DEFAULTS[key] || _externalLlmInstructionDefaults[key];
    const framing = entry.partFraming ?? catalogDef?.partFraming;
    const raw = (entry.user || "").trim() || entry.default || "";
    return applyInstructionPartFraming(applyLlmInstructionVars(raw, vars), framing);
}

async function setLlmInstructionUser(modelCode: string, key: string, userText: string): Promise<void> {
    const prefs = await getPrefs();
    const store = mergeLlmInstructionsStore(prefs.llm_instructions);
    if (!store[modelCode]?.[key]) return;
    const def = store[modelCode][key].default || "";
    const trimmed = typeof userText === "string" ? userText : "";
    store[modelCode][key].user = trimmed === def ? "" : trimmed;
    await savePrefs({ ...prefs, llm_instructions: store });
}

async function resetLlmInstructionUser(modelCode: string, key: string): Promise<void> {
    await setLlmInstructionUser(modelCode, key, "");
}

function normalizeLlmInstructionFilterModels(models: string[] | undefined, currentModelCode: string): string[] {
    const out = Array.isArray(models) ? [...new Set(models.filter(isInstructionModelCode))] : [];
    if (out.length === 0) out.push(currentModelCode);
    return out;
}


