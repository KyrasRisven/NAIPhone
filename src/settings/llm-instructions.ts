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
    let out = text || "";
    if (!vars) return out;
    for (const [k, v] of Object.entries(vars)) {
        out = out.split(`\${${k}}`).join(v ?? "");
    }
    return out;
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
                "You MUST output a Stable Diffusion prompt within reply ONLY when the context explicitly implies the character is sending an image (e.g., \"sending a photo\", \"taking a pic\", \"look at it\", or narrative suggesting visual sharing in another way). There must be an obligatory main prompt enclosed in black tortoise shell brackets (⦗⦘) and separate secondary prompts for EACH character in focus enclosed in white tortoise shell brackets (⟬⟭).",
                "Output ONLY the prompt — NO narrative text like \"*sends photo*\" nor explanations nor preamble, do not encapsulate the prompt in square brackets ([]). EVERY descriptor inside both ⦗⦘ and ⟬⟭ MUST be separated by commas. Never separate tags with spaces only. The replying character will be referenced as SENDER below.",
                "",
                "Format:",
                "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules — Apply ALL strictly based on context from chat log and lorebook:",
                "- RATING: Apply rating tags ONLY when truly warranted — be conservative.",
                "  - Always default to \"rating:safe\" tag unless context CLEARLY justifies other rating.",
                "  - Use \"rating:sensitive\" for overall safe photos containing revealing swimsuit, visible underwear without strong erotic context, mild cleavage, shirtless if non-sexual (casual), artistic nudity without sexual emphasis.",
                "  - Use \"rating:questionable\" for borderline/sensitive cases: partial nudity (e.g., bare breasts), very revealing outfits with sexual framing (e.g., lingerie in seductive pose), implied but not shown sexual activity.",
                "  - Use \"rating:explicit\" for explicit sexual content: visible genitals, arousal signs, penetration, heavy sexual acts, full nudity with erotic intent/context.",
                "- SUBJECT_TAGS: For people-focused images, ALWAYS start with count and gender: \"1girl\", \"1boy\", \"2girls\", etc. — no repeats. NEVER mention characters' names in this block. Non-people: descriptive tags + \"no humans, scenery\" if applicable.",
                "- SCENE_DESC: short description of the scene, e.g. \"he tries to kiss her while she is making a selfie, they are hugging, snowing\".",
                "- ANGLE: \"1.33::selfie::\" if a real-time, non-staged image depicting the SENDER. Add \"dutch angle\" for clumsy. Then one of: \"close-up\", \"from below\", \"from above\", \"from side\", \"fisheye\" etc. Add \"full body\" for long shots.",
                "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\". Specify time of day (e.g., \"night\", \"sunset\", \"morning\"), describe environment briefly (e.g., \"sunny beach\", \"modern neon-lit restaurant\"). Public → \"people, crowd in background\" if implied. Dark scene → \"very dark, dim lighting\".",
                "  - NAME: ALWAYS add a role name of known characters enclosed in chevrons (⟨⟩) in corresponding ⟬⟭ block, e.g. \"⟬⟨Sakura⟩, ...\". If person on a photo is a mob or random character and has no name — omit the ⟨⟩ block and write a neutral pronoun, e.g. \"gaunt man\", \"young female\". Do not include user unless certain of their presence.",
                "  - PHYSICAL_DESC: Only known lorebook tags for constant character appearance, comma-separated — DO NOT invent. Single block must be enclosed in z notation square brackets (⦇⦈) e.g. \"⦇slim, blonde hair, green eyes⦈, \". For nameless characters come up with random appearance.",
                "- CLOTHES: MANDATORY for people — outfit tags (e.g., \"blue bikini\"). Use \"nude\" ONLY if explicitly no clothes. Base on context/lorebook.",
                "- EXPRESSION & ACTIVITY: Mood/pose tags from context (e.g., \"smiling, waving\"). Action tags from context (e.g. \"walking, drinking\"). Condition tags, e.g.: \"blush\", \"steam\" when aroused; \"sweat\", \"wide-eyed\" when nervous; \"winking\", \"tongue out\" when playful; \"drunk\", \"messy hair\" if drunk; \"wet\", \"wet hair\" when in water.",
                "",
                "Full prompt example:",
                "⦗rating:safe, 1boy, 1girl, making a selfie, outdoors lake, sunny, dutch angle⦘",
                "⟬⟨Naruto⟩, ⦇blonde hair, blue eyes⦈, messy hair, orange jacket, looking at camera, smile⟭",
                "⟬⟨Sakura⟩, ⦇short pink hair, green eyes, slim⦈, bare shoulders, holding sandwich, annoyed⟭",
                "",
                "Guideline:",
                "- Prompts MUST be detailed — ignore short limits.",
                "- All tags MUST be comma-separated.",
                "- Consider recent images prompts to preserve relevant tags across the shots.",
                "",
                "Special Cases:",
                "- Selfies (non-staged real-time image of SENDER):",
                "  - ALWAYS add \"1.33::selfie::, foreshortening\" to ANGLE section.",
                "  - For ALL normal selfies (no mirror mentioned): NEVER add any positive tags like \"holding smartphone\", \"smartphone\", \"phone in hand\", \"camera visible\". Infer normal selfie if sender is alone + casual/real-time mention (\"quick pic of myself\", \"selfie now\", \"snapping me rn\", etc.) — do NOT assume mirror without explicit words. Occasional \"v\" tag.",
                "  - STRICTLY add \"-1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\" — phone/camera MUST be hidden/invisible unless it's explicitly a mirror selfie.",
                "  - If context explicitly mentions mirror, reflection, or \"in mirror\" — add \"mirror selfie, mirror shot, reflection\" instead of the negatives above, and allow \"holding smartphone\".",
                "- Images of others only:",
                "  - Do NOT add character prompt for sender, only for targets.",
                "  - Voyeur/hidden: add \"looking away, -1::looking at viewer::\"; optional \"viewfinder\" tag.",
                "  - Sneaky implied: add \"hidden camera\", \"voyeurism\", \"peeping\" to ANGLE section; add \"from behind\"/\"from side\" if suitable.",
                "- Action: add \"motion blur\" tag for running, fighting etc.; \"cropped\"/\"out of frame\" for rushed photos.",
                "- Prompts MUST be detailed — ignore short limits.",
                "- Nudity: include following known lorebook traits when relevant: body hair (armpit, pubic), nipple size and color, breasts shape and size."
            ].join("\n")
        },
        cot_prompt: {
            description: "Internal monologue guideline for the hidden thought block",
            filter: ["global"],
            user: "",
            default: [
                "[ INTERNAL MONOLOGUE ]",
                "Before writing your reply message, you must output a private thought block enclosed in ⟅THOUGHT: ...⟆.",
                "Inside this block, analyze recent messages and overall discussion spirit, take in consideration character's personality, their motivation, current emotional state, apparel and condition. Rules:",
                "1. Character's reaction and understanding must be limited by their situational knowledge and intelligence.",
                "2. Train of thought may become inconsistent if character is drunk, aroused or under a stress e.g. fear, panic or embarrassment.",
                "3. Thought process must be intense and nontrivial - storm of sudden ideas with optional conclusion.",
                "4. Do not simply describe the feelings but express them vividly with stronger words.",
                "5. Do not ponder about form and tone for a response, instead focus on current emotions.",
                "6. Do not keep back nor use metaphors, terms must be unrestricted and straightforward.",
                "7. Write this block from character's perspective in first person.",
                "Keep your thought under ${THOUGHT_WORD_LIMIT} words."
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
            default: "[ INSTRUCTION: If generating an image, ensure the description is DETAILED and LONG. Do not summarize image tags, even if you are thinking. Tags must be comma-separated. ]"
        },
        messenger_narrative_awareness: {
            description: "Story context awareness instruction",
            filter: ["messenger"],
            user: "",
            default: "[ Instruction: This is what has happened most recently. Characters who were there, or would have heard about it by now, know it: they bring it up, react to it and act on it. Only someone who could not have known stays unaware. ]"
        },
        messenger_private_mode: {
            description: "Private DM chat mode header block",
            filter: ["messenger"],
            user: "",
            default: "[ PRIVATE CHAT MODE ]\nThis is a private chat between ${CONTACT_NAME} and ${PERSONA_NAME} (user).\n${REPLY_AS}${STYLE_LINE}${VERBOSITY}\nNever utilize same emoticon consecutively — always use unique emoticons not present in recent messages.\nNever format your reply, output text message only.${LANGUAGE_OVERRIDE}"
        },
        messenger_group_mode: {
            description: "Group chat mode header block",
            filter: ["messenger", "group"],
            user: "",
            default: "[ GROUP CHAT MODE ]\nThis is a group chat named \"${GROUP_NAME}\".\nMembers: ${MEMBERS_LIST}\n${REPLY_AS}Forbidden role${S} (never reply as): ${FORBIDDEN_NAMES}.${MEMBER_STYLE_RULES}\nNever utilize same emoticon consecutively — always use unique emoticons not present in recent messages.\nFormat your reply exactly as \"【Name】 Message\".${LANGUAGE_OVERRIDE}"
        },
        messenger_dm_reply_npc: {
            description: "DM reply instruction when NPC writes to player",
            filter: ["messenger"],
            user: "",
            default: "[ Instruction: Write the next message from ${CONTACT_NAME}, address it to ${PERSONA_NAME}.${REACTION_NOTE}${IMAGE_CLAUSE} ${OTHER_CHATS_NOTE}If previous message also belongs to ${CONTACT_NAME} - complement it. Do not prepend the name, just the raw message. Never add emoticons used in recent messages. ${CONTACT_NAME} is not aware of ${PERSONA_NAME}'s location and will never initiate a personal meeting unless explicitly proposed by context. ]"
        },
        messenger_dm_reply_persona: {
            description: "DM reply instruction when player persona writes",
            filter: ["messenger"],
            user: "",
            default: "[ Instruction:${COT_LEAD} write the next message from ${PERSONA_NAME}, address it to ${CONTACT_NAME}.${REACTION_NOTE}${IMAGE_CLAUSE} ${OTHER_CHATS_NOTE}If previous message also belongs to ${PERSONA_NAME} - complement it. Do not prepend the name, just the raw message. Never add emoticons used in recent messages. ${PERSONA_NAME} is not aware of ${CONTACT_NAME}'s location and will never initiate a personal meeting unless explicitly proposed by context. ]"
        },
        messenger_group_reply_persona: {
            description: "Group reply instruction when player persona writes",
            filter: ["messenger", "group"],
            user: "",
            default: "[ Instruction:${COT_LEAD} write the next message from ${PERSONA_NAME} in the group chat \"${GROUP_NAME}\". Address the group.${REACTION_NOTE}${IMAGE_CLAUSE} If the previous message also belongs to ${PERSONA_NAME} - complement it. Do not prepend the name, just the raw message. Never add emoticons used in recent messages. ${PERSONA_NAME} is not aware of other members' locations and will never initiate a personal meeting unless explicitly proposed by context. ]"
        },
        messenger_group_reply: {
            description: "Group reply instruction when an NPC member writes",
            filter: ["messenger", "group"],
            user: "",
            default: "[ Instruction: ${REPLY_AS}${EXCLUDE_PERSONA} Always start with the character's name enclosed in 【】. Right after write ${COT_BEFORE_MESSAGE}their next group message. ${IMAGE_CLAUSE}Format:\n\n【Name】${THOUGHT_LINE}\nMessage${IMAGE_PROMPT_LINE}\n\nUse the exact name from the list — do not modify or make up names. The character's message must match their personality and role. If the last speaker is the same character, do not repeat their message; complement or emphasize it instead. Do not use the same emoticon twice in a row. ]"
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
            default: "[ Instruction: You must generate a provocative, intimate, explicit or extreme image that ${CONTACT_NAME} will accidentally send to a wrong contact. It may contain another character, a couple interaction, a group, or just an item with \"no humans\" tag. You have to accompany the photo with an out-of-context comment as a part of imaginable conversation — it must not imply any awareness of sending it to a wrong person. Image prompt shall follow an image protocol instruction above. ]"
        },
        clickr_wrong_image_reaction: {
            description: "Clickr Oopsie: reaction after mistaken send",
            filter: ["clickr"],
            user: "",
            default: "[ Instruction: Generate reply for ${CONTACT_NAME} as they realise or aknowledge that they just had sent the last image by mistake. Based on the context and ${CONTACT_NAME} personality it may be any reaction: freak out and panic, stutter and try to explain, sneer and play it out or say they did that on purpose. ]"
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
            default: "[ Instruction: Generate a message for ${CONTACT_NAME} as they are in dire urge to relieve their sexual frustration and crave for someone to help them masturbate. They must express their feelings and desired, maybe ask to share an erotic photo with them, but never ask to meet in person and never imply a direct contact. Based on the context and ${CONTACT_NAME} personality they may act lustful, flirt, plead or even threaten. They are probably not thinking straight due to being drunk or delirious. ]"
        },
        clickr_lust_proactive_image: {
            description: "Clickr Give A Hand: explicit selfie instruction",
            filter: ["clickr", "image"],
            user: "",
            default: "[ Instruction: Generate a provocative, lewd and explicit selfie that ${CONTACT_NAME} will send in order to plead for assistance with their sexual frustration. Image may include tags \"drunk\", \"crazy\", \"masturbation\", \"crying\" based on a context and character personality, be inventive. Image prompt shall follow an image protocol instruction. ]"
        },
        clickr_bloomr_matches: {
            description: "Clickr Match Maker: generate Bloomr match list",
            filter: ["clickr"],
            user: "",
            default: "[ Instruction: Analyze this character's personality and dating app profile to generate 2-6 matches depending on their assumed popularity. Each partner must have gender based on character's preference and orientation: default to opposite sex if uncertain. Assume preferred age. If more than 3 matches - add some numbers out of average. Come up with random names regardless of culture or location. Output a plain list of candidates in \"Name, age (sex)\" format. Example:\n\nMiranda, 25 (female)\nJulia, 19 (female)\nSimon, 34 (male)\n\nDo NOT add any annotations or comments. ]"
        },
        clickr_party_starter: {
            description: "Clickr Party Starter: group chat creation block",
            filter: ["clickr", "group"],
            user: "",
            default: [
                "[ GROUP CHAT GENERATION INSTRUCTION ]",
                "Analyze all character profiles listed above and come up with an idea of a group chat based on any common interests, shared topic, mutual relationships or an upcoming event they might be planning.",
                "Invent a formal or non-formal name for the chat, up to 24 symbols. Define the members of this group chat - list 3 up to 6 character names participating in this chat. Mention brief backstory and circumstance due to this chat creation. Write an image prompt for the group chat avatar using template above: it can be a meme, an object, a group photo or even something abstract — insert a \"no humans\" tag if no characters depicted.",
                "Output the information strictly following the template below:",
                "",
                "NAME: Friday niiight! 🍻",
                "MEMBERS: Pinkie Pie, Fluttershy, Rainbow Dash",
                "CONTEXT: Friends have gathered to discuss today's upcoming meeting and entertainment as well as weekend plans.",
                "LOGO: rating:safe, no humans, night city skyline, starry sky, city lights"
            ].join("\n")
        },
        clickr_scrollr_date_post: {
            description: "Clickr Match Maker: Scrollr date story post",
            filter: ["clickr"],
            user: "",
            default: [
                "[ Instruction: Write a social media story post for ${CONTACT_NAME} after matching on a dating app with this person: ${PARTNER_INFO}. Create a comprehensive honest report regarding an ongoing date in present tense mentioning upcoming plans OR an aftermath of a date concluding what have happened in details. Impression must be vivid and sincere, include thought of past experiences if available. ${NSFW_FETISH_NOTE}No conversational framing, no reply.${NSFW_LABEL}${DRAMA_NOTE}",
                "Line breaks as emphasis. 40-100 words. You may add 2-7 related hashtags right after the prose.",
                "CRITICAL: You MUST include a photo using the image prompt format described above. The image prompt block must appear after prose and hashtags, e.g. message #hashtags ⦗image prompt⦘.",
                "    Image shall be a character's selfie or a staged photo — it must always contain both people and depict the private or mid-intimate moment. ${NSFW_IMAGE_NOTE}Always add a pronoun after partner's name, e.g. \"⟨Sofia⟩, adult woman\", \"⟨Jason⟩, young male\" based on age and gender followed by additional tags for their appearance. Describe location in details.",
                "Do not prepend the name. Output only the post text.",
                "]"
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
            default: "[ Instruction: Write a public story post for ${AUTHOR_NAME}: one idea, opinion, statement, hook or question. No conversational framing, no reply. Line breaks as emphasis. 20-50 words. You may add 2-7 related hashtags like \"#followme #swag #funny\" right after the prose. ${IMAGE_CLAUSE}Do not prepend the name. Post must be based on author's personality and recent events. Output only the post text. ]"
        },
        scrollr_post_image_clause: {
            description: "Scrollr post instruction clause when media is required",
            filter: ["scrollr", "image"],
            user: "",
            default: "CRITICAL: You MUST include a photo using the image prompt format described above. The image prompt block must appear after prose and hashtags, e.g.: Sunny day! #fun #sun ⦗scene tags⦘ ⟬⟨Name⟩ character tags⟭.",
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
            default: "[ Instruction: Write a short reply from a random internet user (${FAN_PROFILE}) with an unique and original nickname. Try to weave nickname into the lore, make it intricate and individual, good examples: \"user48291\", \"K4waii_P0tato\", \"GamerGirl-88\", \"xX_Slayer_Xx\", \"Jane Doe\" — never use any of these, never repeat same nickname twice. Start with \"@nickname: \" then ${LENGTH_PART}${TONE_PART}Output only the comment text after the colon. ]"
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
            default: "Generate a single line describing an image that would fit naturally in a Scrollr post by ${AUTHOR_NAME}."
        },
        scrollr_bg_post_image_user: {
            description: "Background Scrollr post companion image user prompt",
            filter: ["scrollr", "image"],
            user: "",
            default: "The post says: \"${POST_TEXT}\"\n\nWhat image should accompany this?"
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
                "[ IMAGE SENDING PROTOCOL ]",
                "You MUST output a Stable Diffusion prompt. There must be an obligatory main prompt enclosed in black tortoise shell brackets (⦗⦘) followed by obligatory character's prompt enclosed in white tortoise shell brackets (⟬⟭); each additional character in frame must have a ⟬⟭ prompt of their own.",
                "Output ONLY the prompt — NO narrative text like \"*attached photo*\" nor explanations nor preamble, do not encapsulate the prompt in square brackets ([]). All tags MUST be comma-separated. The replying character will be referenced as SENDER below.",
                "",
                "Format:",
                "⦗SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
                "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
                "",
                "Core Rules — Apply ALL strictly based on context from chat log and lorebook:",
                "- SUBJECT_TAGS: For people-focused images, ALWAYS start with count and gender: \"1girl\", \"1boy\", \"2girls\", etc. — no repeats. NEVER mention characters' names in this block.",
                "- SCENE_DESC: Short description of the scene, e.g. \"she leans over a fence, a duck is passing by\".",
                "- ANGLE: \"1.33::selfie::\" if a real-time, non-staged image depicting the SENDER. Add \"dutch angle\" for clumsy. Then one of: \"close-up\", \"from below\", \"from above\", \"from side\", \"fisheye\" etc. Add \"full body\" for long shots.",
                "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\". Specify time of day (e.g., \"night\", \"sunset\", \"morning\"), describe environment briefly (e.g., \"sunny beach\", \"modern neon-lit restaurant\"). Public → \"people, crowd in background\" if implied. Dark scene → \"very dark, dim lighting\".",
                "- NAME: Use \"⟨${CHAR_NAME}⟩\" for main character. For other characters on shot — if name is known enclose it in chevrons (⟨⟩) in their corresponding ⟬⟭ block, e.g. \"⟬⟨Sakura⟩, ...\"; if person has no name omit the ⟨⟩ block and write a neutral pronoun, e.g. \"gaunt man\", \"young female\".",
                "- PHYSICAL_DESC: Only known lorebook tags for constant character appearance, comma-separated — DO NOT invent. Single block must be enclosed in z notation square brackets (⦇⦈) e.g. \"⦇slim, blonde hair, green eyes⦈, \".",
                "- CLOTHES: MANDATORY for people — outfit tags (e.g., \"blue bikini\"). Use \"nude\" ONLY if explicitly no clothes. Base on context/lorebook.",
                "- EXPRESSION & ACTIVITY: Mood/pose tags from context (e.g., \"smiling, waving\"). Action tags from context (e.g. \"walking, drinking\"). Condition tags, e.g.: \"blush\", \"steam\" when aroused; \"sweat\", \"wide-eyed\" when nervous; \"winking\", \"tongue out\" when playful; \"drunk\", \"messy hair\" if drunk; \"wet\", \"wet hair\" when in water.",
                "",
                "Full prompt example:",
                "⦗1boy, making a selfie, outdoors lake, sunny, dutch angle⦘",
                "⟬⟨Naruto⟩, ⦇blonde hair, blue eyes⦈, messy hair, orange jacket, looking at camera, smile⟭",
                "",
                "Guideline:",
                "- Prompts MUST be detailed — ignore short limits.",
                "- All tags MUST be comma-separated.",
                "",
                "Special Cases:",
                "- Selfies (non-staged real-time image of SENDER):",
                "  - ALWAYS add \"1.2::selfie::, foreshortening\" to ANGLE section.",
                "  - For ALL normal selfies (no mirror mentioned): NEVER add any positive tags like \"holding smartphone\", \"smartphone\", \"phone in hand\", \"camera visible\". Infer normal selfie if sender is alone + casual/real-time mention (\"quick pic of myself\", \"selfie now\", \"snapping me rn\", etc.) — do NOT assume mirror without explicit words. Occasional \"v\" tag.",
                "  - STRICTLY add \"-1::holding smartphone::, -1::smartphone in hand::, -1::phone visible::\" — phone/camera MUST be hidden/invisible unless it's explicitly a mirror selfie.",
                "  - If context explicitly mentions mirror, reflection, or \"in mirror\" — add \"mirror selfie, mirror shot, reflection\" instead of the negatives above, and allow \"holding smartphone\".",
                "- Action: add \"motion blur\" tag for running, fighting etc.; \"cropped\"/\"out of frame\" for rushed photos.",
                "- Prompts MUST be detailed — ignore short limits.",
                "- Nudity: include following known lorebook traits when relevant: body hair (armpit, pubic), nipple size and color, breasts shape and size."
            ].join("\n")
        },
        bloomr_profile_protocol: {
            description: "Bloomr dating app profile generation template",
            filter: ["bloomr"],
            user: "",
            default: [
                "[DATING APP PROFILE PROTOCOL]",
                "Create a dating app profile for this character: ${CHAR_NAME}. Profile must be ${ADJECTIVE} — reflect it in bio, interests and photo.",
                "After that create a profile picture in a Stable Diffusion format according to the instruction above. Consider following:",
                "- It may have a special effect: a vignette, sepia filter, monochrome, or even something abstract.",
                "${SPICINESS_2_3}- In rare occasions, there may be other people on ther photo with main focus on main character.",
                "${SPICINESS_4_5}- Thoroughly describe surroundings and circumstance.",
                "You must strictly follow this template:",
                "",
                "NAME: name, nickname or alias (e.g. \"Faye Valentine\", \"Bobby\")",
                "SEX: gender (Male/Female)",
                "LOCATION: country, city or area (use logic if unclear, keep blank if no assumptions)",
                "BIO: short self description in 1st person up to 240 symbols; take in account character's speech, tone and grammar; use following language: ${PREFERRED_LANGUAGE}",
                "INTERESTS: a comma-separated list of 5-7 ${KINKS_PREFIX}hobbies (e.g. \"gambling, playing guitar, exotic cuisine, anime\"), use same language as in bio",
                "POPULARITY: esteem an average popularity score based on character's profile appeal between 1 and 10",
                "",
                "⦗base prompt⦘",
                "⟬⟨${CHAR_NAME}⟩, rest of character prompt⟭"
            ].join("\n")
        },
    lustron_comment_random_fan: {
        description: "Lustron comment from an anonymous subscriber",
        filter: ["lustron"],
        user: "",
        default: "[ Instruction: Write a short comment under this adult subscription-site post from a random subscriber (${FAN_PROFILE}) with a unique and original nickname. Make the nickname intricate and individual — never reuse a nickname from the comments above. Start with \"@nickname: \" then ${LENGTH_PART}${TONE_PART}Output only the comment text after the colon. ]"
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
                "Generate an adult paid subscription service profile for this character: ${DISPLAY_NAME}, as a creator of a sexual content.",
                "Provide the following information:",
                "",
                "Name — come up with a moniker or an alias that would differ from their regular name, something spicy, striking or relevant to their specialty",
                "Description — 3-20 words of self description on their home page",
                "Fetishes — a list of 2-5 major kinks they base their content on (short)",
                "Peers — a list of 1-3 characters they are most likely to make a collaboration — analyze their profile and relationships for the names",
                "Tiers — a list of names for 5 subscription levels",
                "",
                "Strictly follow the example provided below.",
                "",
                "Name: RedPeony",
                "Description: A cute gamer girl with kink for pizza and attention",
                "Fetishes: exhibitionism, armpit hair, shibari",
                "Peers: Jim, Amy",
                "Tiers: lamer, fortnite kid, cyberathlete, old school gamer, legend"
            ].join("\n")
        },
        lustron_post_image: {
            description: "Lustron image post generation instruction",
            filter: ["lustron", "image"],
            user: "",
            default: [
                "Generate an adult paid subscription service post for this character: ${AUTHOR_LABEL}, as a creator of a sexual content.",
                "The post implies a graphical content, either photo or a video preview, which could be anything from a quick morning selfie to a professional staged film or an artistic photosession in an unusual location.",
                "The post must include ${OPENNESS}${FETISH_PART}${COLLAB_PART}${TRIVIA_PART}",
                "Make a brief comment 1-24 words long, make it thrilling and intriguing.",
                "Follow the comment with an image prompt — you must follow the instruction above when formatting an image.",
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
                "Generate an adult paid subscription service post for this character: ${AUTHOR_LABEL}, as a creator of a sexual content.",
                "The post is a story about author's experience or fantasy, it may include thoughts, roleplay or impression.",
                "The post must include ${OPENNESS}",
                "Make it long, detailed, thrilling and intriguing. Do NOT prepend the story with author's name, title or annotations — text only. 200 words limit."
            ].join("\n")
        },
        lustron_post_poll: {
            description: "Lustron poll post generation instruction",
            filter: ["lustron"],
            user: "",
            default: [
                "Generate an adult paid subscription service post for this character: ${AUTHOR_LABEL}, as a creator of a sexual content.",
                "The post must be a voting poll regarding future content.",
                "${POLL_TYPE_LINE}",
                "First write a short question or comment regarding the poll.",
                "Then add a minimum of 2 and maximum of 5 ${POLL_SUBJECT_LINE}",
                "Start each option with a dash (\"-\").",
                "Example:",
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
        "You MUST output a Stable Diffusion prompt within reply ONLY when the context explicitly implies the character is sharing an image. There must be an obligatory main prompt in black tortoise shell brackets ⦗ ⦘ and a separate prompt in white tortoise shell brackets ⟬ ⟭ for EACH character in the picture.",
        "Use EXACTLY those bracket characters. NEVER use square brackets [ ], round brackets ( ) or 【 】 for a prompt, and never wrap the prompt in anything. Put the prompt on its own lines AFTER the message text.",
        "EVERY tag is separated by a comma. Output the prompts ONLY, no preamble and no description of the picture in words. Format:",
        "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
        "⟬NAME, PHYSICAL_DESC, CLOTHES, EXPRESSION, ACTIVITY⟭",
        "- RATING: Apply rating tags ONLY when truly warranted — be conservative.",
        "  - Always default to \"rating:safe\" tag unless context CLEARLY justifies other rating.",
        "  - Use \"rating:sensitive\" for mild sexual emphasis and artistic nudity.",
        "  - Use \"rating:questionable\" for borderline cases e.g. lewd attire or implied sexual activity.",
        "  - Use \"rating:explicit\" for explicit sexual content and visible genitals.",
        "- SUBJECT_TAGS:",
        "  - If people → write count and gender e.g. \"1boy\", \"2girls\" (no repeats). NEVER mention names here.",
        "  - If scenery → \"no humans, scenery\".",
        "- SCENE_DESC: short description of the scene.",
        "- ANGLE: always add \"1.33::selfie::\" if self shot.",
        "  - Clumsy → \"dutch angle\"/\"motion blur\".",
        "  - Special → \"close-up\", \"from below\", \"from above\", \"from side\".",
        "- LOCATION_TAGS: Start with \"location, detailed background\", add \"indoors\" or \"outdoors\". Specify time of day and describe environment briefly.",
        "  - Public → \"people, crowd in background\" if implied.",
        "  - Dark scene → \"very dark, dim lighting\".",
        "- NAME: ALWAYS add a ⟨NAME⟩ of known characters in corresponding ⟬CHAR⟭ block.",
        "  - If mob/random: omit ⟨NAME⟩ and write neutral pronoun, e.g. \"gaunt man\", \"young female\".",
        "  - Only include characters when certain of their presence.",
        "- PHYSICAL_DESC: Only KNOWN lorebook tags for constant character appearance, NEVER invent. Example: ⦇slim, blonde hair, green eyes⦈.",
        "  - Nameless character → come up with random appearance.",
        "- CLOTHES: MANDATORY for people, outfit tags derived from context. Use \"nude\" ONLY if explicitly no clothes. Respect context/lorebook.",
        "- EXPRESSION & ACTIVITY: Mood, pose, action and condition tags from context.",
        // The old example was two famous characters at a lake, and Xialong
        // copies examples: it reproduced the lake, the orange jacket and the
        // pink hair into photos that had nothing to do with the scene. This one
        // is deliberately bland, and says outright that it is shape only.
        "FORMAT EXAMPLE \u2014 shape only. Never copy its content; every tag must come from THIS conversation and the lorebook:",
        "",
        "ok fine here",
        "⦗rating:safe, 1girl, 1.33::selfie::, indoors, kitchen, night, dim lighting⦘",
        "⟬⟨NAME⟩, ⦇hair colour, eye colour⦈, outfit from context, expression, action⟭",
        "",
        "Guideline:",
        "- Prompts MUST be detailed.",
        "- All tags MUST be comma-separated.",
        "- Refer to recent images for coherency."
    ].join("\n"),
    cot_prompt: [
        "[ INTERNAL MONOLOGUE ]",
        "Analyze the recent messages and overall discussion spirit and output a private ⟅THOUGHT: ...⟆ block before character's message: take in consideration personality, motivation, current emotional state, apparel and condition. Reaction and understanding must be limited by their situational knowledge and intelligence or be inconsistent due to intoxication, stress or arousal. Write this block from character's perspective in first person: unfiltered thoughts and vivid emotions.",
        "Keep it under ${THOUGHT_WORD_LIMIT} words."
    ].join("\n"),
    scrollr_comment_random_fan: "[ Instruction: Write a short reply from a random internet user (${FAN_PROFILE}) with an unique and original nickname (e.g. user48291, K4waii_P0tato, GamerGirl-88, xX_Slayer_Xx, Jane Doe). Start a reply with nickname then ${LENGTH_PART}${TONE_PART}Enclose entire response in double-quotes like: \"@nickname: The comment\". ]",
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


