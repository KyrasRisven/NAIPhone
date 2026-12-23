// ── Background: activity roll ───────────────────────────────────────────────
async function pickBackgroundMessengerTarget(): Promise<{ contactId: string; isGroup: boolean } | null> {
    const state = await getChatState();
    const cache = await getAppCache();
    const recentChats = Array.isArray(cache.recentChats) ? cache.recentChats.filter(Boolean) : [];
    const personaId = state.currentPersonaId;
    const relationships = await getRelationships();
    const activeScreenId = getActiveChatScreenContactId();

    // 9.1.6: not the location chat. Its members are only the people at the player's place, and a
    // background message there could come from nobody (only the player is in it).
    const groupPool = state.contacts.filter(c => c.isGroup && c.inContacts !== false && c.lorebookId !== LOCATION_CHAT_ID
        // 9.1.11: somebody must be there to write: not only deleted contacts.
        && !isEndedListenIn(state, c) && (c.memberIds || []).some(id => id !== personaId && !isDeletedContact(state, id)));
    const isEligiblePersonal = (c: ChatContact) =>
        !c.isGroup &&
        c.lorebookId !== PROTAGONIST_ID &&
        c.lorebookId !== personaId &&
        c.inContacts !== false &&
        isMessengerInboxEligible(c);
    const personalContacts = state.contacts.filter(isEligiblePersonal);

    const emptyThreadIds = new Set<string>();
    const relationshipIds = new Set<string>();
    for (const c of personalContacts) {
        const tid = getThreadId(personaId, c.lorebookId, false);
        const thread = state.threads[tid] || [];
        const hasContent = thread.some(m => (getActiveMsgText(m) || "").trim().length > 0);
        if (!hasContent) emptyThreadIds.add(c.lorebookId);
        if (hasRelationshipWithPersona(c.lorebookId, personaId, relationships)) {
            relationshipIds.add(c.lorebookId);
        }
    }

    // 9.1.11: tickets per contact (2 each, 2 more for a relationship, an empty thread or a
    // recent chat), then times the contact's rate from the character sheet (25..400 %).
    // Before, this was a list with one entry per ticket and a uniform pick.
    const tickets = new Map<string, number>();
    const addTickets = (id: string) => { tickets.set(id, (tickets.get(id) || 0) + 2); };

    for (const c of personalContacts) addTickets(c.lorebookId);
    for (const c of personalContacts) {
        if (relationshipIds.has(c.lorebookId)) addTickets(c.lorebookId);
    }
    for (const c of personalContacts) {
        if (emptyThreadIds.has(c.lorebookId)) addTickets(c.lorebookId);
    }
    for (const id of recentChats) {
        if (personalContacts.some(c => c.lorebookId === id)) addTickets(id);
    }

    // The tickets hold only personal contacts, so an open group chat removes nobody here.
    // 9.1.11: in a closed phone no chat is open.
    if (activeScreenId && !isPhoneWindowClosed()) tickets.delete(activeScreenId);

    if (groupPool.length > 0 && api.v1.random.int(1, 100) <= 25) {
        const g = groupPool[api.v1.random.int(0, groupPool.length - 1)];
        return { contactId: g.lorebookId, isGroup: true };
    }

    const pool: { id: string; w: number }[] = [];
    let total = 0;
    for (const c of personalContacts) {
        const n = tickets.get(c.lorebookId) || 0;
        if (!n) continue;
        const w = n * messengerInboxRateOf(c);
        pool.push({ id: c.lorebookId, w });
        total += w;
    }
    if (!total) return null;
    let roll = api.v1.random.int(1, total);
    for (const p of pool) {
        roll -= p.w;
        if (roll <= 0) return { contactId: p.id, isGroup: false };
    }
    return { contactId: pool[pool.length - 1].id, isGroup: false };
}

async function triggerBackgroundMessengerActivity(probabilityFactor: number): Promise<void> {
    const prefs = await getPrefs();
    if ((prefs as any).messengerActivity === false) return;
    if (anyGenerationInProgress()) return;

    const rate = normalizeActivityRate((prefs as any).messengerActivityRate);
    const effectiveFactor = probabilityFactor * (rate / 100);
    const triggerChance = Math.min(100, 5 * effectiveFactor);
    if (api.v1.random.int(1, 100) > triggerChance) return;

    const target = await pickBackgroundMessengerTarget();
    if (!target) return;

    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === target.contactId);
    if (!contact) return;

    const prefsForName = await getPrefs();
    const personaName =
        state.contacts.find(c => c.lorebookId === state.currentPersonaId)?.displayName ||
        prefsForName.protagonistName ||
        "Player";

    let contextOptions: ChatContextBuildOptions = { backgroundActivity: true };
    let _pingNote: string | undefined = undefined;
    if (!target.isGroup) {
        const threadId = getThreadId(state.currentPersonaId, target.contactId, false);
        const append = buildMessengerIdleTranscriptAppend(state, threadId, personaName);
        if (append) contextOptions.appendTranscriptEntry = append;
        // 8.51.0: your Bloomr profile can be why they text. Always for someone
        // who has never texted you; now and then otherwise.
        try {
            const _mine = NAIPHONE_LITE ? null : await getBloomrMyProfile(state.currentPersonaId);
            const _thr = state.threads[threadId] || [];
            if (_mine && (_thr.length === 0 || api.v1.random.int(1, 100) <= 35)) {
                _pingNote = `${formatBloomrMyProfile(personaName, _mine, await getContactKnownAge(state.currentPersonaId))}\n[ ${contact.displayName} has seen ${personaName}'s Bloomr profile above. Let something in it be why they are texting now (a match, something in the bio, an interest they share or tease about), in their own way. ]`;
            }
        } catch {}
    }

    await generateChatReply(
        target.contactId,
        null,
        false,
        false,
        undefined,
        async (cid) => { phoneCue("notify"); await setNewMessageNotice(cid); },   // 8.71.0: only when a message actually came
        _pingNote,
        false,
        false,
        false,
        contextOptions
    );
}

// Background method to probabilistically generate Scrollr posts and comments without UI feedback
// 9.1.2: at most one background roll every 15 seconds. A background reply that
// failed re-drew the contact list, and drawing the contact list rolls for
// background activity again, so a failing generation could start the next one
// straight away, over and over, until the page was reloaded.
let _lastBackgroundRollAt = 0;
const BACKGROUND_ROLL_MIN_GAP_MS = 15000;

async function triggerBackgroundScrollrActivity(probabilityFactor: number): Promise<void> {
    if (_timeHold) return;   // 9.1.12: time is stopped (clock/time-hold.ts)
    const _rollNow = Date.now();
    if (_rollNow - _lastBackgroundRollAt < BACKGROUND_ROLL_MIN_GAP_MS) return;
    _lastBackgroundRollAt = _rollNow;
    const prefs = await getPrefs();
    const adultContentEnabled = await readAdultContentEnabled();
    const scrollrOn = !NAIPHONE_LITE && (prefs as any).enableScrollrActivity !== false;
    const messengerOn = (prefs as any).messengerActivity !== false;
    const lustronOn = !NAIPHONE_LITE && adultContentEnabled && (prefs as any).enableLustronActivity !== false;
    const extBgList = getBackgroundEligibleExternalApps(adultContentEnabled);
    const extPlayerList = await getPlayerActivityEligibleExternalApps(adultContentEnabled, prefs);
    if (!scrollrOn && !messengerOn && !lustronOn && extBgList.length === 0 && extPlayerList.length === 0) return;

    if (anyGenerationInProgress()) return;
    if (inputAllowanceLow()) return;   // 8.50.0: keep the allowance for your own chats

    const scrollrRate = scrollrOn ? normalizeActivityRate((prefs as any).scrollrActivityRate) : 0;
    const messengerRate = messengerOn ? normalizeActivityRate((prefs as any).messengerActivityRate) : 0;
    const lustronRate = lustronOn ? normalizeActivityRate((prefs as any).lustronActivityRate) : 0;
    const builtinTotal = scrollrRate + messengerRate + lustronRate;
    const extBgTotal = extBgList.reduce((acc, x) => acc + x.weight, 0);
    const extPlayerTotal = extPlayerList.reduce((acc, x) => acc + x.weight, 0);
    const totalWeight = builtinTotal + extBgTotal + extPlayerTotal;
    if (totalWeight <= 0) return;

    const branchRoll = api.v1.random.int(1, totalWeight);
    if (extBgTotal > 0 && branchRoll > builtinTotal && branchRoll <= builtinTotal + extBgTotal) {
        let cursor = builtinTotal;
        for (const item of extBgList) {
            cursor += item.weight;
            if (branchRoll <= cursor) {
                await dispatchExternalAppBackgroundTick(item.appId, probabilityFactor, adultContentEnabled);
                return;
            }
        }
    }
    if (extPlayerTotal > 0 && branchRoll > builtinTotal + extBgTotal) {
        let cursor = builtinTotal + extBgTotal;
        for (const item of extPlayerList) {
            cursor += item.weight;
            if (branchRoll <= cursor) {
                await dispatchExternalAppPlayerActivityTick(item.appId, probabilityFactor, item.rate, item.eligibleContactIds, adultContentEnabled);
                return;
            }
        }
    }
    if (branchRoll <= messengerRate) {
        await triggerBackgroundMessengerActivity(probabilityFactor);
        return;
    }
    if (branchRoll <= messengerRate + scrollrRate) {
        if (!scrollrOn) {
            if (lustronOn) {
                const lustronOk = await triggerBackgroundLustronActivity(probabilityFactor);
                if (!lustronOk) await triggerBackgroundMessengerActivity(probabilityFactor);
            } else await triggerBackgroundMessengerActivity(probabilityFactor);
            return;
        }
    } else {
        if (lustronOn) {
            const lustronOk = await triggerBackgroundLustronActivity(probabilityFactor);
            if (!lustronOk) {
                const subWeight = (scrollrOn ? scrollrRate : 0) + (messengerOn ? messengerRate : 0);
                if (subWeight > 0) {
                    const subRoll = api.v1.random.int(1, subWeight);
                    if (subRoll <= messengerRate) await triggerBackgroundMessengerActivity(probabilityFactor);
                    else if (scrollrOn) { /* fall through to scrollr below */ }
                    else await triggerBackgroundMessengerActivity(probabilityFactor);
                }
            } else {
                return;
            }
        } else {
            if (!scrollrOn) {
                await triggerBackgroundMessengerActivity(probabilityFactor);
                return;
            }
        }
    }

    if (!scrollrOn) return;

    const adjustedFactor = probabilityFactor * (scrollrRate / 100);

    // 9.1.11: with decimals, or a chance below 1 % never comes.
    const roll = api.v1.random.int(1, 10000) / 100;
    const chanceA = Math.min(100, (1 * adjustedFactor));

    if (roll <= chanceA) {
        await asOtherGeneration(_triggerBackgroundPost);
    } else if (roll <= chanceA + Math.min(100, (4 * adjustedFactor))) {
        await asOtherGeneration(_triggerBackgroundComment);
    }
}

async function _triggerBackgroundPost(): Promise<void> {
    try {
        const chatState = await getChatState();
        const allContacts = chatState.contacts;
        
        // Determine post author
        let authorId: string | null = null;
        // 8.71.0: it lives in the app cache; the old read always found nothing.
        const lastConversation = (String((await getAppCache()).lastConversation || "").trim()) || null;
        
        if (lastConversation && lastConversation !== "group") {
            // It's a personal chat - 40% chance it's that character, 60% random
            const lastContact = allContacts.find(c => c.lorebookId === lastConversation);
            if (api.v1.random.int(1, 100) <= 40 && lastContact && isScrollrBackgroundActivityEligible(lastContact)) {
                authorId = lastConversation;
            } else {
                const randomContacts = allContacts.filter(c => !c.isGroup && c.lorebookId !== chatState.currentPersonaId && c.lorebookId !== PROTAGONIST_ID && isScrollrBackgroundActivityEligible(c));
                if (randomContacts.length > 0) {
                    authorId = randomContacts[api.v1.random.int(0, randomContacts.length - 1)].lorebookId;
                }
            }
        } else {
            // lastConversation is empty or points to group - select random character
            const randomContacts = allContacts.filter(c => !c.isGroup && c.lorebookId !== chatState.currentPersonaId && c.lorebookId !== PROTAGONIST_ID && isScrollrBackgroundActivityEligible(c));
            if (randomContacts.length > 0) {
                authorId = randomContacts[api.v1.random.int(0, randomContacts.length - 1)].lorebookId;
            }
        }
        
        if (!authorId) return;

        // Fetch author details
        const allEntries = await loreEntriesForContext();
        const authorEntry = findLoreEntryForContact(allEntries, authorId, allContacts.find(c => c.lorebookId === authorId)?.displayName, new Set(allContacts.map(c => c.lorebookId)));
        if (!authorEntry) return;

        const authorName = authorEntry.displayName || "Unknown";
        const loreText = `--- Character: ${authorName} ---\n${authorEntry.text}\n`;
        const prefs = await getPrefs();
        const genParams = await getEffectiveGenParams();
        const maxOut = Math.min((prefs as any).outputTokenLimit || 300, 200);
        const timeCtx = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);
        let _bgLocSuffix = "";
        try {
            const _rlBg = await resolveEffectiveLocation(authorId, { appId: "scrollr", allowLiveQuery: false });
            if (_rlBg.source === "provider") {
                const _sum = formatLocationContextSummary(_rlBg);
                if (_sum) _bgLocSuffix = `\n[ Current location of ${authorName}: ${_sum} ]`;
            }
        } catch {}
        const _bgPostHistoryGlobalCtx = getStrengthenedGlobalContextBlock(prefs);
        const _bgPostGlobalSuffix = _bgPostHistoryGlobalCtx ? `\n\n${_bgPostHistoryGlobalCtx}` : "";
        const systemBlock = `${loreText}\n${await getLlmInstructionText("scrollr_bg_post_system", undefined, {
            AUTHOR_NAME: authorName,
            TIME_CTX: timeCtx + _bgLocSuffix,
            GLOBAL_CTX: _bgPostGlobalSuffix
        })}`;
        
        const messages: Message[] = [
            { role: 'system', content: systemBlock },
            { role: 'user', content: await getLlmInstructionText("scrollr_bg_post_user") }
        ];

        const response = await routedGenerate(messages, { ...genParams, max_tokens: maxOut });
        await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Scrollr");
        let postText = cleanScrollrText(response.choices[0].text || "", genParams.model, { names: scrollrKnownNames(chatState.contacts) });
        
        if (!postText) return;

        // Determine if post includes image (40% chance)
        let imagePrompt = "";
        if (api.v1.random.int(1, 100) <= 40 && (prefs as any).enableChatImages !== false) {
            const imageMessages: Message[] = [
                { role: 'system', content: `${loreText}\n${await getLlmInstructionText("scrollr_bg_post_image_system", undefined, { AUTHOR_NAME: authorName })}` },
                { role: 'user', content: await getLlmInstructionText("scrollr_bg_post_image_user", undefined, { POST_TEXT: postText }) }
            ];
            const imgResponse = await routedGenerate(imageMessages, { ...genParams, max_tokens: 240 });
            await appendOutputTokenUsage((imgResponse?.choices?.[0]?.text || ""), genParams.model, "Scrollr");
            imagePrompt = (imgResponse.choices[0].text || "").trim();
        }

        // Normalize generated image prompt into an inline block that Scrollr renderer/Bridge can consume.
        const _normalizedImgPrompt = stripReasoningArtifacts(imagePrompt)
            .replace(/^"|"$/g, "")
            .trim();
        const _imgBlock = _normalizedImgPrompt
            ? (_normalizedImgPrompt.includes('\u2997')
                ? (extractFullPromptBlock(_normalizedImgPrompt)?.full || _normalizedImgPrompt)
                : `\u2997${_normalizedImgPrompt}\u2998`)
            : "";
        const _postTextWithPrompt = _imgBlock ? `${postText}\n${_imgBlock}` : postText;

        // Create post
        const timeInfo = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
        const newPost: ScrollrPost = {
            id: api.v1.uuid(),
            authorId: authorId,
            text: _postTextWithPrompt,
            generatedImagePrompt: imagePrompt || undefined,
            timestamp: Date.now(),
            displayTime: timeInfo,
            comments: []
        };
        
        // 9.1.11: read now, not before the generation. The old copy erased what the
        // player did in Scrollr while the post was written.
        const scrollrState = await getScrollrState();
        scrollrState.posts.unshift(newPost);
        await saveScrollrState(scrollrState);
    } catch (e) {
        // Silently fail - no UI feedback
    }
}

async function _triggerBackgroundComment(): Promise<void> {
    try {
        const chatState = await getChatState();
        const scrollrState = await getScrollrState();
        const prefs = await getPrefs();
        
        // Find posts with < 4 comments
        const postsWithSpace = scrollrState.posts.filter(p => p.comments.length < 4);
        
        let targetPost: ScrollrPost | null = null;
        
        if (postsWithSpace.length > 0) {
            // Select random post with space
            targetPost = postsWithSpace[api.v1.random.int(0, postsWithSpace.length - 1)];
        } else {
            // No posts with space - try probabilistic selection from all posts
            const commentingPosts = scrollrState.posts.filter(p => p.comments.length > 0);
            if (commentingPosts.length === 0) return;
            
            for (const post of commentingPosts) {
                const count = post.comments.length;
                // Probability: (100 - count²) / 2, minimum 3%
                const baseProbability = Math.floor((100 - (count * count)) / 2);
                const finalProbability = Math.max(3, baseProbability);
                
                if (api.v1.random.int(1, 100) <= finalProbability) {
                    targetPost = post;
                    break;
                }
            }
        }
        
        if (!targetPost) return;

        // Pick commenter by users activity preference: random fan for public posts, otherwise known contact.
        const isPublic = targetPost.visibility === 'public' || !targetPost.visibility;
        const usersActPct = (prefs as any).scrollrUsersActivity ?? 70;
        const usersIntl = (prefs as any).scrollrUsersInternational !== false;

        const allContacts = chatState.contacts;
        const _bgAll = allContacts.filter(c =>
            !c.isGroup && c.lorebookId !== targetPost.authorId &&
            c.lorebookId !== chatState.currentPersonaId && c.lorebookId !== PROTAGONIST_ID && c.inContacts !== false &&
            isScrollrBackgroundActivityEligible(c)
        );
        // 8.36.0: not the last commenter again, unless nobody else is left.
        const _bgLast = targetPost.comments.length ? targetPost.comments[targetPost.comments.length - 1].authorId : "";
        const _bgOthers = _bgAll.filter(c => c.lorebookId !== _bgLast);
        const potentialCommenters = _bgOthers.length ? _bgOthers : _bgAll;

        const useRandomFan = isPublic && api.v1.random.int(1, 100) <= usersActPct;
        let isRandomFan = false;
        let commenterContact: ChatContact | null = null;
        let commenterName = "";
        let finalAuthorId = "";

        if (useRandomFan) {
            commenterName = "%random";
            finalAuthorId = "public_user_" + api.v1.uuid();
            isRandomFan = true;
        } else {
            if (potentialCommenters.length === 0) return;
            commenterContact = potentialCommenters[api.v1.random.int(0, potentialCommenters.length - 1)];
            commenterName = await resolveDisplayName(commenterContact.lorebookId);
            finalAuthorId = commenterContact.lorebookId;
        }

        const postAuthorName = await resolveDisplayName(targetPost.authorId);

        // Fetch commenter details for character comments.
        const allEntries = await loreEntriesForContext();
        const commenterEntry = commenterContact ? allEntries.find(e => e.id === commenterContact!.lorebookId) : null;
        if (!isRandomFan && !commenterEntry) return;

        const loreText = commenterEntry ? `--- Character: ${commenterName} ---\n${commenterEntry.text}\n` : "";
        const genParams = await getEffectiveGenParams();
        const maxOut = Math.min((prefs as any).outputTokenLimit || 300, 150);
        const timeCtx = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);
        const _bgCommentHistoryGlobalCtx = getStrengthenedGlobalContextBlock(prefs);
        
        const postCtxText = await formatScrollrPostForContext(targetPost, postAuthorName);
        let systemBlock = `${loreText}\n${await getLlmInstructionText("scrollr_bg_comment_contact", undefined, {
            COMMENTER_NAME: commenterName,
            TIME_CTX: timeCtx
        })}`;
        let _fanAdultsOnly = false;
        if (isRandomFan) {
            const topic = await scrollrTopicForAuthor(prefs, targetPost.authorId);
            _fanAdultsOnly = scrollrTopicNeedsAdults(topic);
            let tone = "normal internet reaction";
            if (topic === "ads") tone = "advertisement-like";
            else if (topic === "sexual") tone = "sexually suggestive";
            else if (topic === "perverted") tone = "lewd and perverted";
            else if (topic === "toxic") tone = "trolling";
            else if (topic === "hateful") tone = "offensive";
            else if (topic === "creepy") tone = "creepy and unsettling";
            systemBlock = await getLlmInstructionText("scrollr_bg_comment_random_fan", undefined, {
                TONE: tone,
                TIME_CTX: timeCtx
            });
        }
        
        const _bgCommentGlobalSuffix = _bgCommentHistoryGlobalCtx ? `\n\n${_bgCommentHistoryGlobalCtx}` : "";
        const userPrompt = isRandomFan
            ? await getLlmInstructionText("scrollr_bg_comment_user_random")
            : await getLlmInstructionText("scrollr_bg_comment_user_contact", undefined, { COMMENTER_NAME: commenterName });
        const messages: Message[] = [
            { role: 'system', content: systemBlock },
            { role: 'user', content: `Post by ${postAuthorName}:\n"${postCtxText}"${_bgCommentGlobalSuffix}\n\n${userPrompt}` }
        ];

        const response = await routedGenerate(messages, { ...genParams, max_tokens: maxOut });
        let commentText = cleanScrollrText(response.choices[0].text || "", genParams.model, {
            names: scrollrKnownNames(chatState.contacts),
            self: isRandomFan ? "" : commenterName
        });
        await appendOutputTokenUsage(commentText, genParams.model, "Scrollr");
        
        if (!commentText) return;

        // Add comment to post
        const timeInfo = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
        let extractedNickname: string | undefined = undefined;
        if (isRandomFan) {
            const parsed = extractRandomFanNicknameAndBody(commentText, commenterName === "%random" ? "" : commenterName, scrollrKnownNames(chatState.contacts));
            if (parsed.nickname) {
                extractedNickname = parsed.nickname;
                commentText = parsed.body;
            }
        }
        commentText = normalizeScrollrCommentBody(commentText);
        if (!commentText.trim()) return;   // 9.1.11: only a nickname
        // 9.1.11: read again, as in _triggerBackgroundPost. The post can be gone by now.
        const freshScrollr = await getScrollrState();
        const freshPost = freshScrollr.posts.find(p => p.id === targetPost!.id);
        if (!freshPost) return;
        freshPost.comments.push({
            id: api.v1.uuid(),
            authorId: finalAuthorId,
            authorName: extractedNickname,
            userImage: isRandomFan ? getRandomHeadEmoji(usersIntl, _fanAdultsOnly) : undefined,
            text: commentText,
            timestamp: Date.now(),
            displayTime: timeInfo
        });
        
        await saveScrollrState(freshScrollr);
    } catch (e) {
        // Silently fail - no UI feedback
    }
}

