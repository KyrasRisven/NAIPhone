// ── Scrollr: post generation ────────────────────────────────────────────────

// Opens a simple debug modal with the exact generation context/prompt.
async function openScrollrDebugContextModal(title: string, context: string): Promise<void> {
    let tokenCount = 0;
    try {
        const genParams = await api.v1.generationParameters.get();
        tokenCount = await countTokens(context, genParams.model);
    } catch {
        // Fallback estimate when tokenizer/model is unavailable.
        tokenCount = Math.round(context.split(/\s+/).filter(Boolean).length * 2.0);
    }

    await navModalOpen({
        title,
        size: "large",
        content: [
            api.v1.ui.part.text({
                text: context,
                style: {
                    fontFamily: "monospace",
                    fontSize: "0.8em",
                    whiteSpace: "pre-wrap",
                    lineHeight: "1.35",
                    maxHeight: "60vh",
                    overflowY: "auto",
                    border: "1px solid #333",
                    borderRadius: "6px",
                    padding: "10px"
                }
            }),
            api.v1.ui.part.row({
                style: { justifyContent: "space-between", alignItems: "center", marginTop: "8px" },
                content: [
                    api.v1.ui.part.text({
                        text: `Tokens Used: ${tokenCount}`,
                        style: { fontSize: "1.0em", opacity: 0.7 }
                    }),
                    api.v1.ui.part.button({
                        text: "📋 Copy to Clipboard",
                        callback: async () => { await copyToClipboard(context, "Copied to clipboard.", "Copy failed."); }
                    })
                ]
            })
        ]
    });
}

async function generateScrollrPost(forcedAuthorId?: string | null, forceImage: boolean = false): Promise<void> {
    if (_isGeneratingScrollr) return;
    _isGeneratingScrollr = true;
    _isGeneratingScrollrPost = true;
    await renderScrollrWindow();
    try {
        api.v1.ui.toast("Generating post…", { type: "info" });

        const chatState  = await getChatState();
        if (forcedAuthorId && !canActInTimeHold(forcedAuthorId)) {
            api.v1.ui.toast(`${(await resolveDisplayName(forcedAuthorId)) || "They"} is frozen in time.`, { type: "info" });
            return;
        }
        const allEntries = await loreEntriesForContext();
        const available  = chatState.contacts.filter(c => !c.isGroup && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== chatState.currentPersonaId && c.inContacts !== false && canActInTimeHold(c.lorebookId));
        if (available.length === 0) {
            api.v1.ui.toast(_timeHold ? "Everyone is frozen in time." : "No contacts to post as.", { type: "warning" });
            return;
        }

        const postAuthorId = (forcedAuthorId && available.find(c => c.lorebookId === forcedAuthorId))
            ? forcedAuthorId
            : available[api.v1.random.int(0, available.length - 1)].lorebookId;

        const authorName    = await resolveDisplayName(postAuthorId);
        const authorContact = chatState.contacts.find(c => c.lorebookId === postAuthorId);
        const authorEntry   = allEntries.find(e => e.id === postAuthorId);

        const prefs         = await getPrefs();
        const personaInstrTemplate  = (await getLlmInstructionText("online_persona_prompt")) || "";
        const personaInstr = await buildScrollrPersonaInstruction(
            personaInstrTemplate,
            authorContact?.emojiType ?? null,
            authorContact?.emojiFrequency ?? -1,
            undefined,
            authorContact?.allowRoleplay
        );
        const imageGenInstr = forceImage
            ? ((await getLlmInstructionText("image_gen_prompt")) || "")
            : "";
        const genParams     = await getEffectiveGenParams();
        const extrLimit     = ((await getConfigValue("extraction_token_limit")) as number) || 4096;
        let   maxOut        = ((prefs as any).outputTokenLimit as number) || 300;
        if (forceImage) maxOut = Math.max(maxOut, 450);

        // ── Token budget from opus_available (Opus Mode boolean) ───────────────
        // Opus Mode true = 28672 tokens, false = 8192 (Tablet tier). Reserve 2048 overhead.
        let tokenBudget = (await resolveContextTokenBudget()) - 2048;

        // ── 1. Author lorebook ────────────────────────────────────────────────
        let loreBlocks = "";
        const addedLoreIds = new Set<string>();
        if (authorEntry) {
            loreBlocks += `--- Character: ${authorEntry.displayName} ---\n${authorEntry.text}\n\n`;
            addedLoreIds.add(postAuthorId);
            tokenBudget -= await countTokens(loreBlocks, genParams.model);
        }

        // ── 2. Related lorebooks: search other entries' keys inside author's text ──
        const authorText = authorEntry?.text || "";
        for (const e of allEntries) {
            if (addedLoreIds.has(e.id) || e.id === PROTAGONIST_ID) continue;
            const anyE = e as any;
            if (anyE.enabled === false) continue;
            const keys = normalizeLorebookActivationKeys(e.keys);
            if (!lorebookEntryKeysMentionedInText(authorText, keys)) continue;
            if (!(e.text || "").trim()) continue;
            const block = `--- Character: ${e.displayName} ---\n${e.text}\n\n`;
            const tokCount = await countTokens(block, genParams.model);
            if (tokenBudget - tokCount > 512) {
                loreBlocks += block;
                addedLoreIds.add(e.id);
                tokenBudget -= tokCount;
            }
        }

        // ── 3. Group-chat co-members' lorebooks ──────────────────────────────
        const authorGroups = (await withoutDeletedContacts(chatState)).contacts.filter(c =>
            c.isGroup && c.memberIds?.includes(postAuthorId)
        );
        for (const grp of authorGroups) {
            for (const memberId of (grp.memberIds || [])) {
                if (addedLoreIds.has(memberId) || memberId === PROTAGONIST_ID) continue;
                const me = allEntries.find(e => e.id === memberId);
                if (me && (me.text || "").trim()) {
                    const block = `--- Character: ${me.displayName} ---\n${me.text}\n\n`;
                    const tokCount = await countTokens(block, genParams.model);
                    if (tokenBudget - tokCount > 512) {
                        loreBlocks += block;
                        addedLoreIds.add(memberId);
                        tokenBudget -= tokCount;
                    }
                }
            }
        }

        // ── 4. Always-on lore ─────────────────────────────────────────────────
        const includeAlwaysOn = await getConfigValue("include_always_on") !== false;
        if (includeAlwaysOn) {
            for (const e of allEntries) {
                if (addedLoreIds.has(e.id)) continue;
                const anyE = e as any;
                const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
                if (anyE.enabled !== false && isAlwaysOn && (e.text || "").trim()) {
                    const block = `[Context: ${e.displayName}]\n${e.text}\n\n`;
                    const tokCount = await countTokens(block, genParams.model);
                    if (tokenBudget - tokCount > 512) {
                        loreBlocks += block;
                        addedLoreIds.add(e.id);
                        tokenBudget -= tokCount;
                    }
                }
            }
        }

        // ── 5. System instruction block ───────────────────────────────────────
        const chatLanguage  = (authorContact?.replyLanguage || "").trim();
        const scrollrLanguage = (prefs.scrollrLanguage || "").trim();
        const effectiveLang = chatLanguage || scrollrLanguage;
        const languageInstr = effectiveLang
            ? `\nYou must use the following language, including its grammar features, pronunciation style, and overall cultural flavour: ${effectiveLang}.`
            : "";
        const timeContext = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);
        let scrollrLocationBlock = "";
        try {
            const _rlScr = await resolveEffectiveLocation(postAuthorId, { appId: "scrollr", allowLiveQuery: false });
            if (_rlScr.source === "provider") {
                const _sum = formatLocationContextSummary(_rlScr);
                if (_sum) scrollrLocationBlock = `\n[ Current location of ${authorName}: ${_sum} ]`;
            }
        } catch {}
        const reinforcement = forceImage
            ? `\n\n${await getLlmInstructionText("messenger_image_reinforcement")}`
            : "";
        const systemInstr = `${personaInstr}${languageInstr}${forceImage && imageGenInstr ? "\n" + imageGenInstr : ""}${timeContext}${scrollrLocationBlock}${reinforcement}`;

        // ── 6. Story context (up to 35% of remaining budget, capped at extrLimit) ─
        const storyBudget = Math.min(extrLimit, Math.floor(tokenBudget * 0.35));
        const storyText   = storyBudget > 0 ? await getStoryContextTokens(storyBudget, genParams.model) : "";
        if (storyText) {
            tokenBudget -= await countTokens(storyText, genParams.model);
        }

        // ── 7. Chat threads the author participates in ─────────────────────────
        // Collect all threads where postAuthorId is a member (personal + group).
        // Split remaining token budget evenly across visible threads.
        type ThreadSlice = { header: string; msgs: any[] };
        const threadSlices: ThreadSlice[] = [];

        // Personal threads
        const personalContacts = chatState.contacts.filter(c =>
            !c.isGroup && c.lorebookId !== postAuthorId && c.contextVisible !== false && !isDeletedContact(chatState, c.lorebookId)
        );
        for (const other of personalContacts) {
            const tid = getThreadId(postAuthorId, other.lorebookId, false);
            const msgs = chatState.threads[tid] || [];
            if (msgs.length === 0) continue;
            const otherName = await resolveDisplayName(other.lorebookId);
            threadSlices.push({
                header: `[ Private SMS Thread: ${authorName} & ${otherName} ]`,
                msgs
            });
        }
        // Group threads
        for (const grp of authorGroups) {
            if (grp.contextVisible === false) continue;
            const msgs = chatState.threads[grp.lorebookId] || [];
            if (msgs.length === 0) continue;
            const memberNames = await Promise.all(
                (grp.memberIds || []).map((id: string) => resolveDisplayName(id))
            );
            const _memberLine = memberNames
                .map((n, i) => (grp.memberIds || [])[i] === chatState.currentPersonaId ? `${n} (user)` : n)
                .join(", ");
            threadSlices.push({
                header: `[ Group SMS Thread: ${grp.displayName} ]\nMembers: ${_memberLine}`,
                msgs
            });
        }

        const relatedThreadsBudget = Math.max(0, Math.floor(tokenBudget * 0.40));
        let chatContext = "";
        if (threadSlices.length > 0 && relatedThreadsBudget > 256) {
            const tokensPerThread = Math.floor(Math.round(relatedThreadsBudget / threadSlices.length / 100) * 100);
            const charsPerThread  = tokensPerThread * 4; // ~4 chars/token

            for (const slice of threadSlices) {
                let fragment = "";
                let chars    = 0;
                // Walk backwards from most recent message
                for (let i = slice.msgs.length - 1; i >= 0; i--) {
                    const m    = slice.msgs[i];
                    const mTxt = getActiveMsgText(m).trim();
                    const line = m.senderId === SYSTEM_ID
                        ? `${callContextLine(m) || mTxt}\n`
                        : `${m.senderNameFallback || await resolveDisplayName(m.senderId)}: ${mTxt}\n`;
                    if (chars + line.length > charsPerThread) break;
                    fragment = line + fragment;
                    chars += line.length;
                }
                if (fragment) {
                    chatContext += `\n${slice.header}\n${fragment}`;
                }
            }
        }

        // ── 7. Social media transcript (up to 15% of remaining budget) ────────
        const scrollrBudget = Math.max(0, Math.floor(tokenBudget * 0.15));
        const scrollrFocusContact = authorContact || ({ lorebookId: postAuthorId, displayName: authorName, isGroup: false } as ChatContact);
        const scrollrContext = await buildScrollrContextBlockForChat(
            scrollrFocusContact,
            chatState.currentPersonaId,
            genParams.model,
            scrollrBudget,
            true
        );

        const narrativeAwarenessInstr = await getLlmInstructionText("messenger_narrative_awareness");
        const imageClause = forceImage
            ? await getLlmInstructionText("scrollr_post_image_clause")
            : await getLlmInstructionText("scrollr_post_text_only_clause");
        const postInstruction = await getLlmInstructionText("scrollr_post_instruction", undefined, {
            AUTHOR_NAME: authorName,
            IMAGE_CLAUSE: imageClause
        });

        // ── 9. Assemble final prompt ──────────────────────────────────────────
        const _historyGlobalCtx = getStrengthenedGlobalContextBlock(prefs);
        const sysParts = [
            loreBlocks.trim(),
            systemInstr,
            storyText ? `[ NARRATIVE CONTEXT ]\nThe following is the recent story text. The characters are aware of these events:\n---\n${storyText}\n---\n[ END CONTEXT ]\n\n${narrativeAwarenessInstr}` : "",
            scrollrContext,
            chatContext.trim(),
            _historyGlobalCtx
        ].filter(Boolean);
        const sysPrompt = sysParts.join("\n\n");
        const prompt = `${sysPrompt}\n\n${postInstruction}`;
        // Always show post generation context preview before requesting generation.
        if (enableDebug) {
            await openScrollrDebugContextModal("Scrollr Post Context", prompt);
        }

        // ── 10. Generate ──────────────────────────────────────────────────────
        let replyText = "";
        for (let attempt = 1; attempt <= 2; attempt++) {
            const response = await routedGenerate([{ role: "system", content: sysPrompt }, { role: "user", content: postInstruction }], { ...genParams, max_tokens: maxOut });
            await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Scrollr");
            replyText = cleanScrollrText(response.choices[0].text, genParams.model, { names: scrollrKnownNames(chatState.contacts) });
            if (replyText) break;
            if (attempt === 1) api.v1.log("Scrollr: empty post on attempt 1, retrying…");
        }

        // Reassemble into canonical order: prose → hashtags → image prompt (media posts only)
        if (replyText && forceImage) {
            replyText = reassembleScrollrPostWithPrompt(replyText);
        }

        if (!replyText) {
            api.v1.ui.toast("Could not generate post.", { type: "warning" });
            return;
        }

        const aiTime = chatState.virtualClock.enabled
            ? formatClockTime(chatState.virtualClock)
            : undefined;

        const newPost: ScrollrPost = {
            id:          api.v1.uuid(),
            authorId:    postAuthorId,
            text:        replyText,
            timestamp:   Date.now(),
            displayTime: aiTime,
            comments:    [],
            visibility:  "public"
        };

        const sState = await getScrollrState();
        sState.posts.push(newPost);
        await saveScrollrState(sState);

    } catch (err) {
        api.v1.error("Scrollr generateScrollrPost error:", err);
        api.v1.ui.toast("Failed to generate post.", { type: "error" });
    } finally {
        _isGeneratingScrollr = false;
        _isGeneratingScrollrPost = false;
        if (_currentScreen === "scrollr") await renderScrollrWindow();
    }
}








