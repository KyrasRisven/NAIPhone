// ── Lustron: comments ───────────────────────────────────────────────────────
// Comment threads under Lustron posts, modelled on Scrollr's:
//   • subscribers (anonymous "random fans"), the creator replying to their own
//     thread, and other contacts can comment, each with their own instruction;
//   • you can comment yourself (emoji picker, edit, like, delete) and the creator
//     may answer — more often when you @mention them;
//   • the refresh button asks for one AI comment on demand;
//   • background Lustron activity can add comments as well as posts.
// Comments live on LustronPost.comments, so they are saved, backed up and deleted
// together with the post.

/** Lustron comment preferences (Settings → Lustron Preferences), with defaults for anything unset. */
function lustronReadCommentPrefs(prefs: any): { usersPct: number; intl: boolean; filters: LustronFanFilters } {
    const D = LUSTRON_COMMENT_PREF_DEFAULTS;
    const num = (v: any, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
    return {
        usersPct: Math.max(0, Math.min(100, num(prefs?.lustronUsersActivity, D.usersActivity))),
        intl: prefs?.lustronUsersInternational !== false,
        filters: {
            ads: num(prefs?.lustronFilterAds, D.ads),
            explicit: num(prefs?.lustronFilterExplicit, D.explicit),
            toxic: num(prefs?.lustronFilterToxic, D.toxic),
            hateful: num(prefs?.lustronFilterHateful, D.hateful),
            creepy: num(prefs?.lustronFilterCreepy, D.creepy)
        }
    };
}

/**
 * Pick a comment length / tone for an anonymous subscriber. Same scheme as Scrollr: a
 * 50-slot pool where each filter level (Low=10, Medium=5, Strong=2, MAX=0) is how many
 * slots that kind of comment gets; the remaining slots are ordinary reactions.
 */
function lustronPickFanStyle(filters: LustronFanFilters): { lenInstr: string; toneInstr: string } {
    const lenRoll = api.v1.random.int(1, 100);
    let lenInstr = "";
    if (lenRoll <= 10) lenInstr = "a single word";
    else if (lenRoll <= 30) lenInstr = "a couple words";
    else if (lenRoll <= 60) lenInstr = "one sentence";
    else if (lenRoll <= 90) lenInstr = "1-2 sentences";

    const pool: string[] = [];
    const add = (kind: string, n: number) => { for (let i = 0; i < Math.max(0, Math.floor(n)); i++) pool.push(kind); };
    add("ads", filters.ads);
    add("explicit", filters.explicit);
    add("toxic", filters.toxic);
    add("hateful", filters.hateful);
    add("creepy", filters.creepy);
    while (pool.length < 50) pool.push("normal");

    const topic = pool[api.v1.random.int(0, pool.length - 1)];
    if (topic === "ads") return { lenInstr, toneInstr: "Make it an advertisement." };
    if (topic === "explicit") return { lenInstr, toneInstr: "Make it a very explicit, lewd reaction." };
    if (topic === "toxic") return { lenInstr, toneInstr: "Make it an internet troll." };
    if (topic === "hateful") return { lenInstr, toneInstr: "Make it non-filtered and very offensive." };
    if (topic === "creepy") return { lenInstr, toneInstr: "Make it creepy and unsettling." };

    // Ordinary reaction — [weight, instruction]. Lustron subscribers are mostly admirers.
    const normal: Array<[number, string]> = [
        [30, ""],
        [20, "Make it flirty and thirsty."],
        [15, "Make it humorous."],
        [15, "Make it a devoted fan who wants more."],
        [10, "Make it ask for a specific kind of future content."],
        [10, "Make it a complaint about the price or the paywall."]
    ];
    let roll = api.v1.random.int(1, normal.reduce((s, t) => s + t[0], 0));
    for (const [w, text] of normal) {
        if (roll <= w) return { lenInstr, toneInstr: text };
        roll -= w;
    }
    return { lenInstr, toneInstr: "" };
}

/** Plain-text view of a post for prompts: body, plus image scene or poll options. */
function lustronPostContextText(post: LustronPost): string {
    const body = (post.text || "").trim();
    if (post.type === "poll" && post.content && typeof post.content === "object") {
        const keys = Object.keys(post.content).filter(k => k !== "type" && /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
        const opts = keys.map(k => {
            const entry = post.content[k];
            const label = Array.isArray(entry) ? entry[0] : entry;
            return `- ${lustronPollOptionDisplayLabel(String(label ?? ""))}`;
        });
        return [body, opts.length ? `Poll options:\n${opts.join("\n")}` : ""].filter(Boolean).join("\n");
    }
    if (post.type === "image") {
        const scene = typeof post.content === "string"
            ? post.content.replace(/[⦗⦘⟬⟭⦇⦈⟨⟩]/g, "").replace(/\s+/g, " ").trim()
            : "";
        return [body, scene ? `[Attached image: ${scene.slice(0, 400)}]` : "[Attached image]"].filter(Boolean).join("\n");
    }
    return body.slice(0, 900);
}

/** Read-modify-write on one post's comment list, against fresh storage. Returns false if the post is gone. */
async function lustronMutatePostComments(creatorId: string, postId: string, mutate: (comments: LustronComment[]) => void): Promise<boolean> {
    const fresh = await getLustronData();
    const post = fresh.creators[creatorId]?.posts?.find(p => p.id === postId);
    if (!post) return false;
    post.comments = post.comments || [];
    mutate(post.comments);
    if (post.comments.length > LUSTRON_COMMENT_STORE_CAP) post.comments = post.comments.slice(-LUSTRON_COMMENT_STORE_CAP);
    await saveLustronData(fresh);
    return true;
}

/** Re-render the Lustron window without counting it as another visit (no view-count bump). */
async function lustronRerender(): Promise<void> {
    if (_currentScreen !== "lustron") return;
    _lustronSuppressViewBump = true;
    await renderLustronWindow();
}

/**
 * Generates one comment under a post and stores it. Chooses who writes it unless
 * forcedAuthorId is given: an anonymous subscriber most of the time, otherwise the
 * creator (once there is a thread) or another contact. Returns true if one was added.
 * Callers own the busy flag (see lustronRunCommentGeneration).
 */
// 9.1.4: Lustron post comments: fan, creator-reply and contact commenters, with per-post comment settings.
async function generateLustronComment(creatorId: string, postId: string, forcedAuthorId?: string | null): Promise<boolean> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    const post = creator?.posts?.find(p => p.id === postId);
    if (!creator || !post) return false;
    const comments = post.comments || [];

    const chatState = await getChatState();
    const adultSources = await loadAdultCheckSources();
    // 9.1.11: Lustron requires a known age of 18+ for creators and commenters.
    if (!isContactKnownAdultSync(creatorId, adultSources)) return false;
    const prefs = await getPrefs();
    const personaId = chatState.currentPersonaId;
    const { usersPct, intl: usersIntl, filters: fanFilters } = lustronReadCommentPrefs(prefs);
    const creatorContact = chatState.contacts.find(c => c.lorebookId === creatorId && !c.isGroup) || null;
    const otherContacts = chatState.contacts.filter(c =>
        !c.isGroup && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== personaId &&
        c.lorebookId !== creatorId && c.inContacts !== false && isLustronBackgroundActivityEligible(c) &&
        isContactKnownAdultSync(c.lorebookId, adultSources)
    );

    // ── Who comments ─────────────────────────────────────────────────────────
    type Role = "fan" | "creator" | "contact";
    let role: Role = "fan";
    let finalAuthorId = "public_user_" + api.v1.uuid();
    const forcedContact = (forcedAuthorId && forcedAuthorId !== COMMENT_FORCE_RANDOM && forcedAuthorId !== personaId)
        ? chatState.contacts.find(c => c.lorebookId === forcedAuthorId && !c.isGroup)
        : null;
    if (forcedContact) {
        if (!isContactKnownAdultSync(forcedContact.lorebookId, adultSources)) {
            await adultBlockedToast("Lustron", forcedContact.lorebookId, forcedContact.displayName, adultSources);
            return false;
        }
        role = forcedContact.lorebookId === creatorId ? "creator" : "contact";
        finalAuthorId = forcedContact.lorebookId;
    } else if (forcedAuthorId === COMMENT_FORCE_RANDOM) {
        // explicit choice of an anonymous subscriber: role stays "fan", whatever Users Activity says
    } else if (api.v1.random.int(1, 100) > usersPct) {
        // Not an anonymous subscriber. As in Scrollr, the creator answering their own thread is
        // scaled down when users are very active, so subscribers don't drown the creator out.
        const selfRaw = Math.min(AUTHOR_REPLY_MAX_CHANCE, AUTHOR_REPLY_BASE_CHANCE + comments.length * AUTHOR_REPLY_INCREMENT_PER_COMMENT);
        const selfChance = Math.max(0, Math.min(100, Math.round(selfRaw * Math.max(0, 100 - usersPct) / 100)));
        if (creatorContact && comments.length > 0 && api.v1.random.int(1, 100) <= selfChance) {
            role = "creator";
            finalAuthorId = creatorId;
        } else if (otherContacts.length > 0) {
            role = "contact";
            finalAuthorId = otherContacts[api.v1.random.int(0, otherContacts.length - 1)].lorebookId;
        } else if (usersPct <= 0) {
            return false;   // anonymous users are switched off and nobody else is available
        }
    }
    const isFan = role === "fan";
    const authorName = isFan ? "%random" : await resolveDisplayName(finalAuthorId);

    // ── Context ──────────────────────────────────────────────────────────────
    const genParams = await getEffectiveGenParams();
    const maxOut = Math.min(Number((prefs as any).outputTokenLimit) || 300, 240);
    const timeCtx = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);
    const language = ((prefs as any).lustronLanguage || "").trim();
    const languageBlock = language ? `\n[ Use following language: ${language} ]` : "";
    const realName = (creatorContact?.displayName || "").trim() || await resolveDisplayName(creatorId);
    const pseudonym = (creator.name || "").trim();
    const creatorLabel = pseudonym && pseudonym.toLowerCase() !== realName.toLowerCase() ? `${realName} (${pseudonym})` : realName;
    const postCtx = lustronPostContextText(post);

    const profileLine = [
        `Creator: ${pseudonym || realName}`,
        creator.description ? `Bio: ${creator.description}` : "",
        (creator.fetishes || []).length ? `Content: ${(creator.fetishes || []).join(", ")}` : ""
    ].filter(Boolean).join(" | ");

    let prompt = "";
    if (!isFan) {
        const lore = await lustronCollectLoreSection(finalAuthorId, `${realName}\n${profileLine}\n${postCtx}`);
        if (lore) prompt += lore + "\n\n";
    }
    prompt += `[ Platform: Lustron — an adult paid-subscription platform where creators post sexual content ]\n[ ${profileLine} ]`;
    prompt += `${timeCtx}${languageBlock}`;
    prompt += `\n\n[Context: ${creatorLabel} posted on Lustron]\n${postCtx}`;

    if (comments.length > 0) {
        prompt += `\n[Recent Comments]`;
        for (const c of comments.slice(-3)) {
            const cName = c.authorId.startsWith("public_user_") ? (c.authorName || "User") : await resolveDisplayName(c.authorId);
            prompt += `\n${cName}: ${c.text}`;
        }
    }

    const globalCtx = getStrengthenedGlobalContextBlock(prefs);
    if (globalCtx) prompt += `\n\n${globalCtx}`;

    let fanProfile: { emoji: string; data: string } | null = null;
    let commentInstr = "";
    if (role === "fan") {
        const style = lustronPickFanStyle(fanFilters);
        fanProfile = getRandomFanProfile(usersIntl, true);   // 9.1.11: adults only
        commentInstr = await getLlmInstructionText("lustron_comment_random_fan", undefined, {
            FAN_PROFILE: fanProfile.data,
            LENGTH_PART: applyInstructionPartFraming(style.lenInstr ? `${style.lenInstr}.` : "", ["", " "]),
            TONE_PART: applyInstructionPartFraming(style.toneInstr, ["", " "])
        });
    } else if (role === "creator") {
        commentInstr = await getLlmInstructionText("lustron_comment_creator_reply", undefined, { AUTHOR_NAME: authorName });
    } else {
        commentInstr = await getLlmInstructionText("lustron_comment_contact_reply", undefined, { AUTHOR_NAME: authorName });
    }
    const sysPrompt = prompt.trim();

    // ── Generate (retry on cut-off sentence / verbatim repeat) ───────────────
    const norm = (s: string) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
    const lastSame = norm([...comments].reverse().find(c => c.authorId === finalAuthorId)?.text || "");
    let replyText = "";
    let guard = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
        const userForAttempt = guard ? `${commentInstr}\n${guard}` : commentInstr;
        const response = await routedGenerate([{ role: "system", content: sysPrompt }, { role: "user", content: userForAttempt }], { ...genParams, max_tokens: maxOut });
        replyText = cleanScrollrText(response?.choices?.[0]?.text || "", genParams.model);
        await appendOutputTokenUsage(replyText, genParams.model, "Lustron");
        const finishReason = String((response?.choices?.[0] as any)?.finish_reason || "").toLowerCase();
        const candidate = isFan ? extractRandomFanNicknameAndBody(replyText, "", scrollrKnownNames(chatState.contacts)).body : replyText;
        const complete = /[.!?]["')\]]*\s*$/.test((candidate || "").trim());
        if (finishReason === "length" && !complete) {
            guard = await getLlmInstructionText("scrollr_comment_finish_sentence");
            replyText = "";
            continue;
        }
        if (lastSame && norm(replyText) === lastSame) {
            guard = await getLlmInstructionText("scrollr_comment_no_duplicate");
            replyText = "";
            continue;
        }
        if (replyText) break;
    }
    if (!replyText) return false;

    let nickname: string | undefined;
    if (isFan) {
        const parsed = extractRandomFanNicknameAndBody(replyText, "", scrollrKnownNames(chatState.contacts));
        if (parsed.nickname) { nickname = parsed.nickname; replyText = parsed.body; }
    }
    replyText = normalizeScrollrCommentBody(replyText);
    if (!replyText) return false;

    const timeInfo = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
    return await lustronMutatePostComments(creatorId, postId, arr => {
        arr.push({
            id: api.v1.uuid(),
            authorId: finalAuthorId,
            authorName: nickname,
            userImage: isFan ? (fanProfile?.emoji ?? getRandomHeadEmoji(usersIntl)) : undefined,
            text: replyText,
            timestamp: Date.now(),
            displayTime: timeInfo
        });
    });
}

/** User-triggered generation: guards the busy flag, shows progress, and reports failures. */
async function lustronRunCommentGeneration(creatorId: string, postId: string, forcedAuthorId?: string | null, silent = false): Promise<void> {
    if (anyGenerationInProgress()) {
        if (!silent) api.v1.ui.toast("Another generation is in progress.", { type: "warning" });
        return;
    }
    _isLustronBusy = true;
    _lustronCommentGenPostId = postId;
    await lustronRerender();
    try {
        const ok = await generateLustronComment(creatorId, postId, forcedAuthorId);
        if (!ok && !silent) api.v1.ui.toast("Could not generate comment.", { type: "warning" });
    } catch (e) {
        api.v1.error("Lustron generateLustronComment error:", e);
        if (!silent) api.v1.ui.toast("Failed to generate comment.", { type: "error" });
    } finally {
        _isLustronBusy = false;
        _lustronCommentGenPostId = null;
        await lustronRerender();
    }
}

/** Posts the player's own comment, then maybe lets the creator answer (more likely when @mentioned). */
async function lustronSubmitUserComment(creatorId: string, postId: string): Promise<void> {
    const text = (_lustronCommentDraftMap[postId] || "").trim();
    if (!text) return;
    delete _lustronCommentDraftMap[postId];

    const chatState = await getChatState();
    const timeInfo = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
    const ok = await lustronMutatePostComments(creatorId, postId, arr => {
        arr.push({ id: api.v1.uuid(), authorId: chatState.currentPersonaId, text, timestamp: Date.now(), displayTime: timeInfo });
    });
    await lustronRerender();
    if (!ok) return;

    const creatorContact = chatState.contacts.find(c => c.lorebookId === creatorId && !c.isGroup);
    if (!creatorContact || creatorId === chatState.currentPersonaId) return;

    const data = await getLustronData();
    const aliases = new Set<string>();
    const addAlias = (v?: string) => {
        const s = (v || "").trim().toLowerCase();
        if (!s) return;
        aliases.add(s);
        const first = s.split(/\s+/)[0] || "";
        if (first) aliases.add(first);
    };
    addAlias(data.creators[creatorId]?.name);
    addAlias(creatorContact.displayName);
    addAlias(creatorContact.charId);
    addAlias(creatorContact.lorebookId);
    const mentions = (text.match(/@([^\s,.:;!?()\[\]{}"']+)/g) || []).map(m => m.slice(1).trim().toLowerCase()).filter(Boolean);
    const mentioned = mentions.some(m => aliases.has(m));
    const chance = mentioned ? SCROLLR_AUTHOR_REPLY_CHANCE_MENTION : SCROLLR_AUTHOR_REPLY_CHANCE_DEFAULT;
    if (api.v1.random.int(1, 100) <= chance) {
        lustronRunCommentGeneration(creatorId, postId, creatorId, true)
            .catch(e => api.v1.error("Lustron creator reply error:", e));
    }
}

async function openLustronEditCommentModal(creatorId: string, postId: string, commentId: string, current: string): Promise<void> {
    let edited = current;
    let handle: any = null;
    const reopen = async () => {
        handle = await api.v1.ui.modal.open({
            title: "Edit Comment",
            size: "small",
            content: [
                api.v1.ui.part.row({
                    style: { position: "relative", alignItems: "stretch", gap: "0" },
                    content: [
                        api.v1.ui.part.multilineTextInput({
                            initialValue: edited,
                            onChange: (v) => { edited = v; },
                            style: { width: "100%", minHeight: "110px", marginTop: "0", marginBottom: "0", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word", paddingRight: "30px" }
                        }),
                        api.v1.ui.part.button({
                            iconId: "smile",
                            text: "",
                            style: { width: "22px", minWidth: "22px", height: "22px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: 0.5, position: "absolute", right: "4px", top: "6px", zIndex: "2" },
                            callback: async () => {
                                await openScrollrEmojiModal((token) => async () => {
                                    edited = appendEmojiWithLeadingSpace(edited, token);
                                    if (handle) handle.close();
                                    await reopen();
                                });
                            }
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px" },
                    content: [
                        api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (handle) handle.close(); } }),
                        api.v1.ui.part.button({
                            text: "✔️ Apply",
                            style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                            callback: async () => {
                                const next = edited.trim();
                                if (next) {
                                    await lustronMutatePostComments(creatorId, postId, arr => {
                                        const c = arr.find(x => x.id === commentId);
                                        if (c) c.text = next;
                                    });
                                }
                                if (handle) handle.close();
                                await lustronRerender();
                            }
                        })
                    ]
                })
            ]
        });
    };
    await reopen();
}

/** The comment thread + input row shown under a Lustron post. */
async function buildLustronCommentSection(post: LustronPost, creatorId: string, chatState: ChatStorage): Promise<UIPart> {
    const comments = post.comments || [];
    const expanded = _lustronExpandedCommentPosts.has(post.id);
    const startIdx = expanded ? 0 : Math.max(0, comments.length - LUSTRON_COMMENT_COLLAPSED_COUNT);
    const ink = "rgb(160 60 60)";
    const line = "rgba(180,80,90,0.45)";
    const generating = _lustronCommentGenPostId === post.id;
    const busy = anyGenerationInProgress();
    const rows: UIPart[] = [];

    const toggleBtn = (label: string, open: boolean): UIPart => api.v1.ui.part.button({
        id: `lustron-comments-toggle-${post.id}`,
        text: label,
        style: { padding: "0", margin: "0 0 2px", border: "none", background: "transparent", color: "#888", fontSize: "0.72em", textAlign: "left", justifyContent: "flex-start" },
        callback: async () => {
            if (open) _lustronExpandedCommentPosts.add(post.id); else _lustronExpandedCommentPosts.delete(post.id);
            await lustronRerender();
        }
    });
    if (startIdx > 0) rows.push(toggleBtn(`View all ${comments.length} comments`, true));
    else if (expanded && comments.length > LUSTRON_COMMENT_COLLAPSED_COUNT) rows.push(toggleBtn("Show fewer comments", false));

    for (let i = startIdx; i < comments.length; i++) {
        const c = comments[i];
        const isFan = c.authorId.startsWith("public_user_");
        const isPlayer = c.authorId === chatState.currentPersonaId;
        const cName = isFan ? (c.authorName || "Subscriber") : await resolveDisplayName(c.authorId);
        const cContact = chatState.contacts.find(ct => ct.lorebookId === c.authorId);
        const cColor = cContact ? await resolveAvatarColor(cContact) : undefined;
        const cAvatar = cContact?.avatar || makeAvatarSvg(getFirstLetter(cName), 24, cColor);
        const liked = c.liked === true;
        const showName = () => { api.v1.ui.toast(`User name: ${cName}`, { autoClose: 2, type: "info" }); };

        const avatarPart: UIPart = isFan
            ? api.v1.ui.part.button({
                text: c.userImage || "👤",
                style: {
                    width: "24px", minWidth: "24px", height: "24px", borderRadius: "12px 0px", padding: "0", margin: "0", border: "none",
                    background: `hsl(${(c.authorId.charCodeAt(c.authorId.length - 1) * 67 + c.authorId.charCodeAt(0) * 31) % 360},40%,35%)`,
                    fontSize: "15px", display: "flex", alignItems: "center", justifyContent: "center"
                },
                callback: async () => { showName(); }
            })
            : api.v1.ui.part.box({
                style: { position: "relative", width: "24px", height: "24px", minWidth: "24px", margin: "0", padding: "0", border: "none", borderRadius: "12px 0px" },
                content: [
                    api.v1.ui.part.image({ src: cAvatar, style: { width: "24px", height: "24px", borderRadius: "12px 0px 12px 0px", objectFit: "cover" } }),
                    api.v1.ui.part.button({
                        text: "",
                        style: { position: "absolute", top: "0", left: "0", width: "24px", minWidth: "24px", height: "24px", padding: "0", margin: "0", border: "none", background: "transparent" },
                        callback: async () => { showName(); }
                    })
                ]
            });

        const iconBtn = (iconId: IconId, color: string, extra: Record<string, string>, cb: () => Promise<void>): UIPart => api.v1.ui.part.button({
            iconId, text: "",
            style: { width: "12px", minWidth: "12px", height: "12px", padding: "0", margin: "0", background: "transparent", border: "none", color, ...extra },
            callback: cb
        });

        const actions: UIPart[] = [
            iconBtn("heart", liked ? "rgb(200,50,100)" : "#b9a0a4",
                liked ? { filter: "drop-shadow(0 0 4px rgba(200,50,100,0.9))" } : {},
                async () => {
                    await lustronMutatePostComments(creatorId, post.id, arr => {
                        const t = arr.find(x => x.id === c.id);
                        if (t) t.liked = t.liked === true ? undefined : true;
                    });
                    await lustronRerender();
                })
        ];
        if (isPlayer) {
            actions.push(iconBtn("pen-tool", "#b9a0a4", {}, async () => { await openLustronEditCommentModal(creatorId, post.id, c.id, c.text || ""); }));
        } else if (!isFan) {
            actions.push(iconBtn("mail", "#b9a0a4", {}, async () => { await renderChatWindow(c.authorId, false); }));
        }
        actions.push(iconBtn("flag", "#cc3344", {}, async () => {
            await lustronMutatePostComments(creatorId, post.id, arr => {
                const idx = arr.findIndex(x => x.id === c.id);
                if (idx >= 0) arr.splice(idx, 1);
            });
            await lustronRerender();
        }));

        rows.push(api.v1.ui.part.row({
            id: `lustron-comment-${post.id}-${c.id}`,
            style: {
                alignItems: "flex-start", gap: "6px", margin: "2px 0", padding: "3px 5px", width: "100%", boxSizing: "border-box" as const,
                background: "rgba(255,255,255,0.7)", borderRadius: "6px", border: `1px solid ${line}`
            },
            content: [
                avatarPart,
                api.v1.ui.part.column({
                    style: { flexGrow: "1", minWidth: "0", margin: "0", padding: "0", gap: "0" },
                    content: [api.v1.ui.part.text({
                        text: c.text,
                        style: { margin: "0", whiteSpace: "pre-wrap", wordBreak: "break-word", color: ink, fontSize: "0.82em", lineHeight: "1.25" }
                    })]
                }),
                api.v1.ui.part.column({
                    style: { alignItems: "center", gap: "3px", flexShrink: "0", margin: "0", padding: "0" },
                    content: actions
                })
            ]
        }));
    }

    const submit = async () => { await lustronSubmitUserComment(creatorId, post.id); };
    const inputRow = api.v1.ui.part.row({
        id: `lustron-comment-input-row-${post.id}`,
        style: { alignItems: "center", gap: "0", padding: "0", margin: "2px 0 0", width: "100%", boxSizing: "border-box" as const },
        content: [
            api.v1.ui.part.textInput({
                placeholder: "Add a comment…",
                initialValue: _lustronCommentDraftMap[post.id] || "",
                onChange: (v) => { _lustronCommentDraftMap[post.id] = v; },
                style: {
                    flexGrow: "1", minWidth: "0", height: "28px", minHeight: "28px", fontSize: "0.82em", margin: "0",
                    padding: "0px 24px 2px 10px", borderRadius: "14px", background: "#ffffff", color: ink, border: `1px solid ${line}`
                },
                onSubmit: submit
            }),
            api.v1.ui.part.button({
                text: "☺",
                style: {
                    width: "24px", minWidth: "24px", height: "28px", padding: "0 0 4px 0", margin: "0", position: "relative",
                    right: "26px", marginRight: "-20px", background: "transparent", border: "none", fontSize: "1.5em", color: ink
                },
                callback: async () => {
                    await openScrollrEmojiModal((token: string) => async () => {
                        _lustronCommentDraftMap[post.id] = appendEmojiWithLeadingSpace(_lustronCommentDraftMap[post.id] || "", token);
                        await lustronRerender();
                    });
                }
            }),
            api.v1.ui.part.button({
                iconId: "send", text: "",
                style: { width: "24px", minWidth: "24px", height: "26px", padding: "0", margin: "0", background: "transparent", border: "none", color: "#DC143C", flexShrink: "0" },
                callback: submit
            }),
            api.v1.ui.part.button({
                id: `lustron-comment-refresh-${post.id}`,
                iconId: "refresh", text: "",
                disabled: busy,
                style: {
                    width: "18px", minWidth: "18px", height: "26px", padding: "0", margin: "0", background: "transparent", border: "none",
                    color: ink, flexShrink: "0", opacity: generating ? "0.9" : (busy ? "0.25" : "0.7")
                },
                callback: async () => {
                    await openCommentSourcePicker({
                        authorId: creatorId,
                        authorTag: "Creator",
                        allowRandom: true,
                        usersActivity: lustronReadCommentPrefs(await getPrefs()).usersPct,
                        adultsOnly: true,
                        onPick: async (forced) => { await lustronRunCommentGeneration(creatorId, post.id, forced); }
                    });
                }
            })
        ]
    });

    return api.v1.ui.part.column({
        id: `lustron-comments-${post.id}`,
        style: {
            margin: "0", padding: "4px 6px 6px", width: "100%", boxSizing: "border-box" as const, gap: "0",
            borderTop: `1px solid ${line}`, background: "rgba(255,255,255,0.35)"
        },
        content: [...rows, inputRow]
    });
}

