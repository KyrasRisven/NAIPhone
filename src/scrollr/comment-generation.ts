// ── Scrollr: comment generation ─────────────────────────────────────────────

// Author self-reply chance in Scrollr comment generation
// Base 10% + 10% per existing comment, capped at 80%
const AUTHOR_REPLY_BASE_CHANCE           = 10;

const AUTHOR_REPLY_INCREMENT_PER_COMMENT = 10;

const AUTHOR_REPLY_MAX_CHANCE            = 80;

const SCROLLR_AUTHOR_REPLY_CHANCE_DEFAULT = 40;

const SCROLLR_AUTHOR_REPLY_CHANCE_MENTION = 80;

// Generates a new Scrollr post using the full v5 context pipeline.
// forcedAuthorId — if set and valid, uses that contact; otherwise picks randomly.
// forceImage     — instructs the AI to include an image prompt in the post.
//
// Context assembly mirrors generateChatReply: story text + global memory +
// always-on lore + author lorebook entry + persona instruction.
// Generates a random head emoji for anonymous Scrollr fans.
// Gender: 50% man / 35% woman / 15% person.
// Age: 60% adult / 20% elder / 20% child.
// Skin tone: two distributions depending on usersInternational.
function getRandomHeadEmoji(usersInternational: boolean, adultsOnly: boolean = false): string {
    return getRandomFanProfile(usersInternational, adultsOnly).emoji;
}

// 9.1.11: the topic of a stranger's comment on a post by this author. A sexual topic
// needs adult content on and an author with a known age of 18 or more (a player with no
// known age is allowed). Nobody is creepy to an author who is under 18.
async function scrollrTopicForAuthor(prefs: any, authorId: string): Promise<string> {
    const topic = rollScrollrFilterTopic(prefs);
    if (!scrollrTopicNeedsAdults(topic)) return topic;
    const ages = readContactAges(authorId, await loadAdultCheckSources());
    if (ages.under18) return "normal";
    if (topic === "creepy") return topic;
    if ((await getConfigValue("enable_adult_content")) !== true) return "normal";
    return ages.adultOverride || ages.age !== null || authorId === PROTAGONIST_ID ? topic : "normal";
}
// 9.1.11: a comment on one of these topics never comes from a child.
function scrollrTopicNeedsAdults(topic: string): boolean {
    return topic === "sexual" || topic === "perverted" || topic === "creepy";
}

function rollScrollrFilterTopic(prefs: any): string {
    const pool: string[] = Array(prefs?.scrollrFilterAds ?? 10).fill("ads")
        .concat(Array(prefs?.scrollrFilterSexual ?? 2).fill("sexual"))
        .concat(Array(prefs?.scrollrFilterPerverted ?? 0).fill("perverted"))
        .concat(Array(prefs?.scrollrFilterToxic ?? 5).fill("toxic"))
        .concat(Array(prefs?.scrollrFilterHateful ?? 0).fill("hateful"))
        .concat(Array(prefs?.scrollrFilterCreepy ?? 2).fill("creepy"));
    while (pool.length < 50) pool.push("normal");
    return pool[api.v1.random.int(0, pool.length - 1)] || "normal";   // 9.1.11: the filters can add up to more than 50
}

// adultsOnly: no child (9.1.11). Always for Lustron, and for the topics above.
function getRandomFanProfile(usersInternational: boolean, adultsOnly: boolean = false): { emoji: string; data: string } {
    const genderRoll = api.v1.random.int(1, 100);
    let base: string;
    let gender: "male" | "female" | "person";
    if (genderRoll <= 50)      { base = "\u{1F468}"; gender = "male"; }
    else if (genderRoll <= 85) { base = "\u{1F469}"; gender = "female"; }
    else                       { base = "\u{1F9D1}"; gender = "person"; }

    const ageRoll = api.v1.random.int(1, 100);
    let age: string;
    if (ageRoll > 80) {
        age = "elder";
        if (base === "\u{1F468}")      base = "\u{1F474}"; // 👴
        else if (base === "\u{1F469}") base = "\u{1F475}"; // 👵
        else                           base = "\u{1F9D3}"; // 🧓
    } else if (ageRoll > 60 && !adultsOnly) {
        age = "child";
        if (base === "\u{1F469}")      base = "\u{1F467}"; // 👧
        else                           base = "\u{1F466}"; // 👦
    } else {
        // adult — 50% chance to become "young"
        age = api.v1.random.int(1, 100) <= 50 ? (adultsOnly ? "young adult" : "young") : "adult";
    }

    const tones = ["\u{1F3FB}","\u{1F3FC}","\u{1F3FD}","\u{1F3FE}","\u{1F3FF}"];
    const skinRoll = api.v1.random.int(1, 100);
    let skinIdx: number;
    if (usersInternational) {
        if      (skinRoll <= 40) skinIdx = 0;
        else if (skinRoll <= 65) skinIdx = 1;
        else if (skinRoll <= 80) skinIdx = 2;
        else if (skinRoll <= 90) skinIdx = 3;
        else                     skinIdx = 4;
    } else {
        if      (skinRoll <= 70) skinIdx = 0;
        else if (skinRoll <= 88) skinIdx = 1;
        else if (skinRoll <= 95) skinIdx = 2;
        else if (skinRoll <= 98) skinIdx = 3;
        else                     skinIdx = 4;
    }
    const emoji = base + tones[skinIdx];
    const data  = gender === "person" ? `${age}` : `${gender}, ${age}`;
    return { emoji, data };
}

// 9.1.11: known = names that a contact has. "@Anna" at the start is then a mention, and no nickname.
function extractRandomFanNicknameAndBody(raw: string, fallbackNickname: string = "", known: string[] = []): { nickname: string; body: string } {
    let text = (raw || "").trim();
    if (!text) return { nickname: fallbackNickname, body: "" };
    const _first = (text.match(/^@([^\s:,.;!?()\[\]{}"']{2,40})/) || [])[1];
    if (_first && known.some(k => {
        const l = String(k || "").trim().toLowerCase(), f = _first.toLowerCase();
        return !!l && (l === f || l.replace(/\s+/g, "") === f || l.split(/\s+/)[0] === f);
    })) return { nickname: fallbackNickname, body: text };

    const nickColon = text.match(/^\s*(@[^:\s]{2,40})\s*:\s*([\s\S]*)$/);
    if (nickColon) {
        return { nickname: nickColon[1].trim(), body: nickColon[2].trim() };
    }

    const nickWord = text.match(/^\s*(@[^\s,.:;!?()\[\]{}"']{2,40})(?=[\s,.:;!?()\[\]{}"']|$)\s*([\s\S]*)$/);
    if (nickWord) {
        return { nickname: nickWord[1].trim(), body: nickWord[2].trim().replace(/^[:\-\s]+/, "") };
    }

    return { nickname: fallbackNickname, body: text };
}

function normalizeScrollrCommentBody(text: string): string {
    let out = (text || "").trim().replace(/^[-–—\s]+/, "");
    if (!out) return out;

    // 9.1.11: no cut at the last dot any more. It also cut complete comments ("v2.0 is out", a web
    // address, a last emoji). The callers make a comment again that stops in the middle.
    out = out.replace(/[,:;\-–—\/\\]+$/g, "").trim();
    if (/[A-Za-z0-9\u00C0-\u052F]$/.test(out)) out += ".";
    return out;
}

// Generates a comment on the given post.
// Selection logic (priority order):
//   1. Author self-reply (10% base + 10% per existing comment, max 80%)
//   2. scrollrUsersActivity % chance of random fan (public posts only)
//   3. Known contact comment
// Random fans are identified by authorId "public_user_<uuid>"; display name
// stored in ScrollrComment.authorName since they have no lorebook entry.
async function generateScrollrComment(postId: string, forcedAuthorId?: string | null): Promise<void> {
    if (_isGeneratingScrollr) return;
    _isGeneratingScrollr = true;
    _isGeneratingScrollrComment = true;
    _generatingScrollrCommentPostId = postId;
    await renderScrollrWindow();
    try {
        const sState   = await getScrollrState();
        const post     = sState.posts.find(p => p.id === postId);
        if (!post) throw new Error("Post not found: " + postId);

        const chatState  = await getChatState();
        const isPublic   = post.visibility === 'public' || !post.visibility;
        const _availAll  = chatState.contacts.filter(c =>
            !c.isGroup && c.lorebookId !== PROTAGONIST_ID &&
            c.lorebookId !== chatState.currentPersonaId &&
            c.lorebookId !== post.authorId && c.inContacts !== false &&
            canActInTimeHold(c.lorebookId)
        );
        // 8.36.0: not the person who wrote the last comment, unless nobody else is left.
        const _lastCommenterId = post.comments.length ? post.comments[post.comments.length - 1].authorId : "";
        const _availOthers = _availAll.filter(c => c.lorebookId !== _lastCommenterId);
        const available  = _availOthers.length ? _availOthers : _availAll;
        const allEntries = await loreEntriesForContext();

        const mentionTokens = Array.from(new Set(
            (post.text.match(/@([^\s,.:;!?()\[\]{}"']+)/g) || [])
                .map(m => m.slice(1).trim().toLowerCase())
                .filter(Boolean)
        ));

        const _buildAliases = (contact: ChatContact): string[] => {
            const aliases = new Set<string>();
            const addAlias = (v?: string) => {
                const s = (v || '').trim().toLowerCase();
                if (!s) return;
                aliases.add(s);
                const first = s.split(/\s+/)[0] || '';
                if (first) aliases.add(first);
            };
            addAlias(contact.displayName);
            addAlias(contact.charId);
            addAlias(contact.lorebookId);
            const entry = allEntries.find(e => e.id === contact.lorebookId);
            if (entry) {
                addAlias(entry.displayName);
                (entry.keys || []).forEach((k: string) => addAlias(k.replace(/^\/+|\/+$/g, '')));
            }
            return Array.from(aliases);
        };

        const mentionedContact = (post.comments.length === 0 && mentionTokens.length > 0)
            ? available.find(c => {
                const aliases = _buildAliases(c);
                return mentionTokens.some(mt => aliases.includes(mt));
            })
            : null;

        let authorName: string;
        let finalAuthorId: string;
        let isRandomFan = false;
        let isAuthorReply = false;
        let _fanProfile: { emoji: string; data: string } | null = null;

        const _forcedAuthorContact = (forcedAuthorId && forcedAuthorId !== chatState.currentPersonaId)
            ? chatState.contacts.find(c => c.lorebookId === forcedAuthorId && !c.isGroup)
            : null;

        // Prefs needed for both auto-routing and tone generation
        const _scPrefs        = await getPrefs();
        const _usersActPct    = (_scPrefs as any).scrollrUsersActivity ?? 70;
        const _usersIntl      = (_scPrefs as any).scrollrUsersInternational !== false;

        // ── Forced author (used by inline user comments trigger) ─────────────
        if (_forcedAuthorContact) {
            if (!canActInTimeHold(_forcedAuthorContact.lorebookId)) {
                api.v1.ui.toast(`${(await resolveDisplayName(_forcedAuthorContact.lorebookId)) || "They"} is frozen in time.`, { type: "info" });
                return;
            }
            authorName    = await resolveDisplayName(_forcedAuthorContact.lorebookId);
            finalAuthorId = _forcedAuthorContact.lorebookId;
            isRandomFan   = false;
            isAuthorReply = _forcedAuthorContact.lorebookId === post.authorId;
        }
        else if (forcedAuthorId === COMMENT_FORCE_RANDOM && isPublic) {
            if (_timeHold) {
                api.v1.ui.toast("Time is stopped. Nobody else can comment right now.", { type: "info" });
                return;
            }
            authorName = "%random";
            finalAuthorId = "public_user_" + api.v1.uuid();
            isRandomFan = true;
            isAuthorReply = false;
        }
        // ── Mention priority: first comment on @mention must be from mentioned character ──
        else if (mentionedContact) {
            authorName    = await resolveDisplayName(mentionedContact.lorebookId);
            finalAuthorId = mentionedContact.lorebookId;
            isRandomFan   = false;
            isAuthorReply = false;
        } else {
        // ── 1. Primary route: scrollrUsersActivity% chance of random fan (public posts only) ──
        const useRandom = !_timeHold && isPublic && api.v1.random.int(1, 100) <= _usersActPct;
        if (useRandom) {
            authorName    = "%random";
            finalAuthorId = "public_user_" + api.v1.uuid();
            isRandomFan   = true;
        } else {
            // ── 2. Author self-reply chance is scaled down when usersActivity is high ──
            const _selfChanceRaw = Math.min(AUTHOR_REPLY_MAX_CHANCE, AUTHOR_REPLY_BASE_CHANCE + post.comments.length * AUTHOR_REPLY_INCREMENT_PER_COMMENT);
            const _selfChance = Math.max(0, Math.min(100, Math.round(_selfChanceRaw * Math.max(0, (100 - _usersActPct)) / 100)));
            const _authorContact = chatState.contacts.find(c => c.lorebookId === post.authorId && !c.isGroup);
            if (_authorContact && post.authorId !== chatState.currentPersonaId && _lastCommenterId !== post.authorId && canActInTimeHold(post.authorId) && api.v1.random.int(1, 100) <= _selfChance) {
                authorName    = await resolveDisplayName(post.authorId);
                finalAuthorId = post.authorId;
                isAuthorReply = true;
            } else {
                const picked = available.length > 0
                    ? available[api.v1.random.int(0, available.length - 1)]
                    : chatState.contacts.find(c => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== chatState.currentPersonaId && c.lorebookId !== post.authorId && !c.isGroup && c.inContacts !== false && canActInTimeHold(c.lorebookId));
                if (!picked) {
                    api.v1.ui.toast(_timeHold ? "Everyone is frozen in time." : "No contacts available to comment.", { type: "warning" });
                    return;
                }
                authorName    = await resolveDisplayName(picked.lorebookId);
                finalAuthorId = picked.lorebookId;
            }
        }

        } // end mention-priority else

        const prefs      = await getPrefs();
        const personaInstrTemplate  = await getLlmInstructionText("online_persona_prompt") || "";
        const genParams     = await getEffectiveGenParams();
        const maxOut        = Math.min((prefs as any).outputTokenLimit as number || 300, 240);
        const contextTokenLimit = (await getConfigValue("extraction_token_limit") as number) || 4096;
        const commentAuthorContact = chatState.contacts.find(c => c.lorebookId === finalAuthorId);
        const timeCtx = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);
        const scrollrLanguage = (prefs.scrollrLanguage || "").trim();
        const scrollrLanguageBlock = scrollrLanguage ? `\n[ Use following language: ${scrollrLanguage} ]` : "";
        const personaInstr = await buildScrollrPersonaInstruction(
            personaInstrTemplate,
            commentAuthorContact?.emojiType ?? null,
            commentAuthorContact?.emojiFrequency ?? -1,
            commentAuthorContact?.replyVerbosity,
            commentAuthorContact?.allowRoleplay
        );

        const includeAlwaysOn = await getConfigValue("include_always_on") !== false;
        let activeLore = "";
        if (includeAlwaysOn && !isRandomFan) {
            for (const e of allEntries) {
                const anyE = e as any;
                const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
                if (e.id !== finalAuthorId && e.id !== PROTAGONIST_ID && anyE.enabled !== false && isAlwaysOn && (e.text || "").trim()) {
                    activeLore += `[Context: ${e.displayName}]\n${e.text}\n\n`;
                }
            }
        }

        // For random fans: no story/lore/chat context — only the post itself + instruction.
        // For author self-reply or known characters: full context (story + lore + persona instruction).
        let prompt: string;
        const postAuthorName = await resolveDisplayName(post.authorId);
        if (isRandomFan) {
            // Minimal prompt for anonymous internet users — no world lore
            prompt = "";
        } else {
            const _storyRaw  = await getStoryContextTokens(contextTokenLimit, genParams.model);
            // Strip image-generation protocol block — irrelevant and misleading for Scrollr comment generation.
            const _imgProtoIdxOld = _storyRaw.indexOf('[IMAGE SENDING PROTOCOL]');
            const _imgProtoIdxNew = _storyRaw.indexOf('[ IMAGE SENDING PROTOCOL ]');
            const _imgProtoIdx = (_imgProtoIdxOld >= 0 && _imgProtoIdxNew >= 0)
                ? Math.min(_imgProtoIdxOld, _imgProtoIdxNew)
                : Math.max(_imgProtoIdxOld, _imgProtoIdxNew);
            const storyText  = (_imgProtoIdx >= 0 ? _storyRaw.slice(0, _imgProtoIdx) : _storyRaw).trim();
            const authMemory = (await api.v1.memory.get()) || "";
            const fullCtx    = [authMemory, activeLore, storyText].filter(Boolean).join("\n").trim();
            const entry = allEntries.find(e => e.id === finalAuthorId);
            const loreText = entry ? `\n--- Character: ${entry.displayName} ---\n${entry.text}\n` : "";
            prompt = `[ NARRATIVE CONTEXT ]\n${fullCtx}\n[ END CONTEXT ]\n${loreText}\n[ ONLINE PERSONA INSTRUCTION ]\n${personaInstr}`;
        }
        prompt += `${timeCtx}${scrollrLanguageBlock}`;
        const postCtxText = await formatScrollrPostForContext(post, postAuthorName);
        prompt += `\n\n[Context: ${postAuthorName} posted on Scrollr]\n${postCtxText}`;

        if (post.comments.length > 0) {
            prompt += `\n[Recent Comments]`;
            const recent = post.comments.slice(-3);
            for (const c of recent) {
                const cName = c.authorId.startsWith("public_user_") ? (c.authorName || "User") : await resolveDisplayName(c.authorId);
                prompt += `\n${cName}: ${c.text}`;
            }
        }

        const _commentHistoryGlobalCtx = getStrengthenedGlobalContextBlock(prefs);
        if (_commentHistoryGlobalCtx) prompt += `\n\n${_commentHistoryGlobalCtx}`;

        let commentInstr = "";
        if (isRandomFan) {
            // ── Length variant ───────────────────────────────────────────────
            const _lenRoll = api.v1.random.int(1, 100);
            // ── Fan profile (emoji + demographic data for prompt) ─────────────
            const _topic = await scrollrTopicForAuthor(_scPrefs, post.authorId);
            _fanProfile = getRandomFanProfile(_usersIntl, scrollrTopicNeedsAdults(_topic));
            let _lenInstr: string;
            if      (_lenRoll <= 10)  _lenInstr = "a single word";
            else if (_lenRoll <= 30)  _lenInstr = "a couple words";
            else if (_lenRoll <= 60)  _lenInstr = "one sentence";
            else if (_lenRoll <= 90)  _lenInstr = "1-2 sentences";
            else                      _lenInstr = "";

            let _toneInstr: string;
            if (_topic === "ads")       { _toneInstr = "Make it an advertisement."; }
            else if (_topic === "sexual")   { _toneInstr = "Make it sexually suggestive."; }
            else if (_topic === "perverted") { _toneInstr = "Make it lewd and perverted."; }
            else if (_topic === "toxic")    { _toneInstr = "Make it an internet troll."; }
            else if (_topic === "hateful")  { _toneInstr = "Make it non-filtered and very offensive."; }
            else if (_topic === "creepy")   { _toneInstr = "Make it creepy and unsettling."; }
            else {
                // Normal comment — pick tone randomly
                const _normRoll = api.v1.random.int(1, 100);
                if      (_normRoll <= 35) _toneInstr = "";
                else if (_normRoll <= 55) _toneInstr = "Make it humorous.";
                else if (_normRoll <= 65) _toneInstr = "Make it impudent but not offensive.";
                else if (_normRoll <= 75) _toneInstr = "Make it provocative.";
                else if (_normRoll <= 85) _toneInstr = "Make it supportive.";
                else                      _toneInstr = "Make it a crazy fan.";
            }

            const _lenPart = applyInstructionPartFraming(_lenInstr ? `${_lenInstr}.` : "", ["", " "]);
            const _tonePart = applyInstructionPartFraming(_toneInstr, ["", " "]);
            commentInstr = await getLlmInstructionText("scrollr_comment_random_fan", undefined, {
                FAN_PROFILE: _fanProfile.data,
                LENGTH_PART: _lenPart,
                TONE_PART: _tonePart
            });
        } else if (isAuthorReply) {
            commentInstr = await getLlmInstructionText("scrollr_comment_author_reply", undefined, { AUTHOR_NAME: authorName });
        } else if (mentionedContact) {
            commentInstr = await getLlmInstructionText("scrollr_comment_mention_reply", undefined, { AUTHOR_NAME: authorName });
        } else {
            commentInstr = await getLlmInstructionText("scrollr_comment_contact_reply", undefined, { AUTHOR_NAME: authorName });
        }
        const sysPrompt = prompt.trim();
        if (!isRandomFan && enableDebug) {
            await openScrollrDebugContextModal("Scrollr Comment Context", `${sysPrompt}\n\n${commentInstr}`);
        }

        const _normForDedup = (s: string): string =>
            (s || "")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
        const _lastSameAuthorComment = [...post.comments].reverse().find(c => c.authorId === finalAuthorId)?.text || "";
        const _lastSameNorm = _normForDedup(_lastSameAuthorComment);

        let replyText = "";
        let _dupGuardInstruction = "";
        for (let attempt = 1; attempt <= 3; attempt++) {
            const userForAttempt = _dupGuardInstruction ? `${commentInstr}\n${_dupGuardInstruction}` : commentInstr;
            const response = await routedGenerate([{ role: 'system', content: sysPrompt }, { role: 'user', content: userForAttempt }], { ...genParams, max_tokens: maxOut });
            replyText = cleanScrollrText(response.choices[0].text, genParams.model, {
                names: scrollrKnownNames(chatState.contacts),
                self: isRandomFan ? "" : authorName
            });
            await appendOutputTokenUsage(replyText, genParams.model, "Scrollr");
            const _finishReason = String((response?.choices?.[0] as any)?.finish_reason || "").toLowerCase();
            const _candidateBody = isRandomFan
                ? extractRandomFanNicknameAndBody(replyText, authorName === "%random" ? "" : authorName, scrollrKnownNames(chatState.contacts)).body
                : replyText;
            const _isCompletedSentence = /[.!?]["')\]]*\s*$/.test((_candidateBody || "").trim());
            if (_finishReason === "length" && !_isCompletedSentence) {
                _dupGuardInstruction = await getLlmInstructionText("scrollr_comment_finish_sentence");
                replyText = "";
                continue;
            }
            const _newNorm = _normForDedup(replyText);
            if (_lastSameNorm && _newNorm && _newNorm === _lastSameNorm) {
                api.v1.log(`Scrollr: duplicate comment from ${finalAuthorId} on attempt ${attempt}, retrying…`);
                _dupGuardInstruction = await getLlmInstructionText("scrollr_comment_no_duplicate");
                replyText = "";
                continue;
            }
            if (replyText) break;
            if (attempt === 1) api.v1.log("Scrollr: empty comment on attempt 1, retrying…");
        }

        if (!replyText) {
            api.v1.ui.toast("Could not generate comment.", { type: "warning" });
            return;
        }

        const aiTime = chatState.virtualClock.enabled
            ? formatClockTime(chatState.virtualClock)
            : undefined;

        let extractedNickname: string | undefined;
        if (isRandomFan) {
            const parsed = extractRandomFanNicknameAndBody(replyText, authorName === "%random" ? "" : authorName, scrollrKnownNames(chatState.contacts));
            if (parsed.nickname) {
                extractedNickname = parsed.nickname;
                replyText = parsed.body;
            }
        }
        replyText = normalizeScrollrCommentBody(replyText);
        // 9.1.11: the model wrote only a nickname.
        if (!replyText.trim()) { api.v1.ui.toast("Could not generate comment.", { type: "warning" }); return; }

        // Re-fetch current state to avoid overwriting changes made during generation
        // (e.g. manually deleted comments, or the post itself being deleted)
        const freshSState = await getScrollrState();
        const freshPost = freshSState.posts.find(p => p.id === postId);
        if (!freshPost) return; // post was deleted while we were generating — bail silently
        freshPost.comments.push({
            id:          api.v1.uuid(),
            authorId:    finalAuthorId,
            authorName:  extractedNickname,
            userImage:   isRandomFan ? (_fanProfile?.emoji ?? getRandomHeadEmoji(_usersIntl)) : undefined,
            text:        replyText,
            timestamp:   Date.now(),
            displayTime: aiTime
        });
        await saveScrollrState(freshSState);

    } catch (err) {
        api.v1.error("Scrollr generateScrollrComment error:", err);
        api.v1.ui.toast("Failed to generate comment.", { type: "error" });
    } finally {
        _isGeneratingScrollr = false;
        _isGeneratingScrollrComment = false;
        _generatingScrollrCommentPostId = null;
        if (_currentScreen === "scrollr") await renderScrollrWindow();
    }
}


