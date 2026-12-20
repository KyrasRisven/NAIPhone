// ── Messenger: context blocks for groups, Scrollr & Bloomr ──────────────────
// Builds the [ Private SMS Thread: X & Y ] sections for each group member's private thread,
// followed by the [Group thread: Name (Members: ...)] header.
// Used in both buildDebugContext and generateChatReply to ensure the group AI
// sees the full context identical to what the injection puts into main story.
async function buildGroupPrivateThreadsBlock(
    contact: ChatContact,
    state: any,
    currentPersonaId: string,
    showTimeInContext: boolean,
    tokenBudget: number,
    model: string
): Promise<string> {
    if (!contact.isGroup || !contact.memberIds) return "";

    const pid = currentPersonaId;
    let block = "";

    // ── Per-thread token budget allocation ────────────────────────────────────
    // Distribute tokenBudget equally across eligible threads.
    // Each thread gets (tokenBudget / threadCount) tokens, minus a header reserve.
    const HEADER_RESERVE = 64;

    // Collect eligible members (contextVisible !== false, non-self)
    const eligibleMembers = contact.memberIds.filter((id: string) => {
        if (id === pid) return false;
        const mc = state.contacts.find((c: any) => c.lorebookId === id);
        return !mc || mc.contextVisible !== false;
    });

    // Collect thread entries with raw messages
    type ThreadEntry = { memberId: string; rawMsgs: any[] };
    const threadEntries: ThreadEntry[] = eligibleMembers
        .map((memberId: string) => {
            const pThreadId  = getThreadId(pid, memberId, false);
            // 9.1.11: only the chats of this persona. It took the main character's chat when there was none.
            return { memberId, rawMsgs: state.threads[pThreadId] || [] };
        })
        .filter(e => e.rawMsgs.length > 0);

    const perThreadBudget = threadEntries.length > 0
        ? Math.floor(tokenBudget / threadEntries.length)
        : 0;
    const perThreadContentBudget = Math.max(0, perThreadBudget - HEADER_RESERVE);

    // Part 1 — Private threads with each eligible member
    for (const { memberId, rawMsgs } of threadEntries) {
        const memberContact = state.contacts.find((c: any) => c.lorebookId === memberId);
        if (memberContact && memberContact.contextVisible === false) continue;

        const memberName  = await resolveContextName(memberId);
        const protagName  = await resolveContextName(pid);

        // Walk messages from newest to oldest until token budget exhausted
        const selectedLines: string[] = [];
        let usedTokens = 0;
        for (let i = rawMsgs.length - 1; i >= 0; i--) {
            const m = rawMsgs[i];
            let line: string;
            if (m.senderId === SYSTEM_ID) {
                line = callContextLine(m) || getActiveMsgText(m);
            } else {
                const mname = m.senderNameFallback ? cleanNameForContext(m.senderNameFallback) || m.senderNameFallback : await resolveContextName(m.senderId);
                const timeInfo = (showTimeInContext && state.virtualClock.enabled && m.displayTime) ? ` (${m.displayTime})` : "";
                line = `${mname}${timeInfo}: ${getActiveMsgText(m)}`;
            }
            const t = await countTokens(line + "\n", model);
            if (usedTokens + t > perThreadContentBudget && selectedLines.length > 0) break;
            selectedLines.unshift(line);
            usedTokens += t;
        }
        if (selectedLines.length === 0) continue;
        const _lead = callLeadLine(rawMsgs[rawMsgs.length - selectedLines.length]);
        if (_lead) selectedLines.unshift(_lead);

        block += `\n[ Private SMS Thread: ${protagName} & ${memberName} ]\n`;
        for (const line of selectedLines) {
            block += line + "\n";
        }
    }

    // Part 2 — Group thread header with member list
    const memberNames = await Promise.all(
        (contact.memberIds || []).map(async (id: string) => {
            const name = await resolveContextName(id);
            return id === pid ? `${name} (user)` : name;
        }),
    );
    block += `\n[ Group SMS Thread: ${contact.displayName} ]\nMembers: ${memberNames.join(', ')}\n`;

    return block;
}

async function formatScrollrPostTranscriptBlock(
    post: ScrollrPost,
    showTimeInContext: boolean,
    reqs?: Record<string, any>,
    resolveName?: (id: string) => Promise<string>
): Promise<string> {
    const resolvedReqs = (reqs && typeof reqs === "object") ? reqs : (await getImageRequests() as Record<string, any> || {});
    const postAuthor = resolveName ? await resolveName(post.authorId) : await resolveContextName(post.authorId);
    const postTime = (showTimeInContext && post.displayTime) ? ` (${post.displayTime})` : "";

    const inlinePromptMatch = (post.text || "").match(/\u2997[\s\S]*?\u2998(?:\s*\u27ec[\s\S]*?\u27ed)*/);
    const req = resolvedReqs[post.id] || {};
    const reqPrompt = (typeof req.flexyPrompt === "string" && req.flexyPrompt.trim())
        ? req.flexyPrompt.trim()
        : (typeof req.prompt === "string" && req.prompt.trim() ? `\u2997${req.prompt.trim()}\u2998` : "");
    const promptBlock = inlinePromptMatch ? inlinePromptMatch[0].trim() : reqPrompt;

    const visibleText = (post.text || "")
        .replace(/\u2997[\s\S]*?\u2998/g, "")
        .replace(/\u27ec[\s\S]*?\u27ed/g, "")
        .trim();

    const lines: string[] = [];
    lines.push("[ Start Post ]");
    lines.push(`${postAuthor}${postTime}: ${visibleText || "(image post)"}`);
    if (promptBlock) {
        lines.push(annotateImagePromptsAsAttachment(promptBlock, postAuthor));
    }

    const comments = post.comments || [];
    if (comments.length > 0) {
        lines.push("[ Comments ]");
        for (const c of comments) {
            const cName = c.authorId?.startsWith("public_user_")
                ? (c.authorName || "Public User")
                : (resolveName ? await resolveName(c.authorId) : await resolveContextName(c.authorId));
            const cTime = (showTimeInContext && c.displayTime) ? ` (${c.displayTime})` : "";
            lines.push(`${cName}${cTime}: ${c.text || ""}`);
        }
    }
    lines.push("[ End Post ]");
    return lines.join("\n");
}

async function buildScrollrContextBlockForChat(
    contact: ChatContact,
    currentPersonaId: string,
    model: string,
    tokenLimit: number,
    showTimeInContext: boolean,
    excludedPostId?: string
): Promise<string> {
    if (NAIPHONE_LITE) return ""; // Lite has no Scrollr or Bloomr
    const prefs = await getPrefs();
    if (prefs.scrollrVisibility === false) return "";
    if (tokenLimit <= 0) return "";

    const sState = await getScrollrState();
    const imageReqs = await getImageRequests() as Record<string, any> || {};
    const allPosts = (await scrollrPostsWithoutDeleted(sState.posts || []))
        .filter(p => !excludedPostId || p.id !== excludedPostId)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (allPosts.length === 0) return "";

    const nameCache = new Map<string, string>();
    const resolveNameCached = async (id: string): Promise<string> => {
        if (!id) return "Unknown";
        if (nameCache.has(id)) return nameCache.get(id)!;
        const name = await resolveContextName(id);
        nameCache.set(id, name);
        return name;
    };

    const focusIds = new Set<string>();
    if (contact.isGroup) {
        for (const mid of (contact.memberIds || [])) focusIds.add(mid);
    } else {
        focusIds.add(contact.lorebookId);
    }

    const authorPosts: ScrollrPost[] = [];
    const commenterPosts: ScrollrPost[] = [];
    const otherPosts: ScrollrPost[] = [];
    for (const p of allPosts) {
        if (focusIds.has(p.authorId)) {
            authorPosts.push(p);
            continue;
        }
        const hasFocusCommenter = (p.comments || []).some((c: any) => focusIds.has(c.authorId));
        if (hasFocusCommenter) {
            commenterPosts.push(p);
        } else {
            otherPosts.push(p);
        }
    }
    const prioritized = [...authorPosts, ...commenterPosts, ...otherPosts];

    const selectedPosts: Array<{ post: ScrollrPost; block: string }> = [];
    let usedTokens = 0;
    for (const post of prioritized) {
        if (usedTokens >= tokenLimit) break;
        const postBlock = await formatScrollrPostTranscriptBlock(post, showTimeInContext, imageReqs, resolveNameCached);
        const postTokens = await countTokens(postBlock, model);
        if (usedTokens + postTokens > tokenLimit) continue;
        selectedPosts.push({ post, block: postBlock });
        usedTokens += postTokens;
    }

    if (selectedPosts.length === 0) return "";

    selectedPosts.sort((a, b) => (a.post.timestamp || 0) - (b.post.timestamp || 0));
    const lines: string[] = ["[ Social Media Transcript ]"];
    for (const item of selectedPosts) {
        lines.push(item.block);
    }
    return lines.join("\n\n");
}

async function buildScrollrKeywordScanText(
    contact: ChatContact,
    excludedPostId?: string
): Promise<string> {
    if (NAIPHONE_LITE) return ""; // Lite has no Scrollr or Bloomr
    const prefs = await getPrefs();
    if (prefs.scrollrVisibility === false) return "";

    const sState = await getScrollrState();
    const allPosts = (await scrollrPostsWithoutDeleted(sState.posts || []))
        .filter(p => !excludedPostId || p.id !== excludedPostId)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (allPosts.length === 0) return "";

    const focusIds = new Set<string>();
    if (contact.isGroup) {
        for (const mid of (contact.memberIds || [])) focusIds.add(mid);
    } else {
        focusIds.add(contact.lorebookId);
    }

    const authorPosts: ScrollrPost[] = [];
    const commenterPosts: ScrollrPost[] = [];
    for (const p of allPosts) {
        if (focusIds.has(p.authorId)) {
            authorPosts.push(p);
            continue;
        }
        const hasFocusCommenter = (p.comments || []).some((c: any) => focusIds.has(c.authorId));
        if (hasFocusCommenter) commenterPosts.push(p);
    }

    const parts: string[] = [];
    for (const post of [...authorPosts, ...commenterPosts]) {
        const text = String(post.text || "").trim();
        if (text) parts.push(text);
        for (const c of (post.comments || [])) {
            const ct = String(c.text || "").trim();
            if (ct) parts.push(ct);
        }
    }
    return parts.join("\n\n");
}

async function buildBloomrProfileContextBlock(contact: ChatContact): Promise<string> {
    if (NAIPHONE_LITE) return ""; // Lite has no Scrollr or Bloomr
    if (contact.isGroup) return "";

    const bloomrData = await getBloomrData();
    const profile = bloomrData[contact.lorebookId];
    if (!profile || typeof profile !== "object") return "";

    const charName = await resolveContextName(contact.lorebookId);
    const name = String(profile.name || "").trim();
    if (!(await isContactKnownAdult(contact.lorebookId))) return "";
    const ageNum = (await getContactKnownAge(contact.lorebookId)) ?? NaN;
    const location = String(profile.location || "").trim();
    const bio = String(profile.bio || "").trim();
    const interestsRaw = Array.isArray(profile.interests)
        ? profile.interests
        : String(profile.interests || "").split(",");
    const interests = interestsRaw
        .map((s: any) => String(s || "").trim())
        .filter(Boolean)
        .map((s: string) => s.charAt(0).toUpperCase() + s.slice(1));

    const identityParts: string[] = [];
    if (name) identityParts.push(name);
    if (Number.isFinite(ageNum) && ageNum > 0) {
        identityParts.push(location ? `${ageNum} (${location})` : String(ageNum));
    } else if (location) {
        identityParts.push(location);
    }

    const lines: string[] = [`[ ${charName}'s Bloomr Dating App Profile ]`];
    if (identityParts.length > 0) lines.push(identityParts.join(", "));
    if (bio) lines.push(`„${bio}“`);
    if (interests.length > 0) lines.push(`Interests: ${interests.join(", ")}`);

    // Original image prompt (flexyPrompt), not the resolved generation caption.
    const imageId = typeof profile.imageId === "string" ? profile.imageId.trim() : "";
    if (imageId) {
        const imageReqs = (await getImageRequests() as Record<string, any>) || {};
        const req = imageReqs[imageId];
        const flexyPrompt = (typeof req?.flexyPrompt === "string" && req.flexyPrompt.trim())
            ? req.flexyPrompt.trim()
            : "";
        if (flexyPrompt) lines.push(`Profile picture: ${flexyPrompt}`);
    }

    return lines.join("\n");
}

