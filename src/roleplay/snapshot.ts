// ============================================================================
// Roleplay: snapshot
// 8.58.0: SNAPSHOT (roleplay chats). A photo of the scene through one
// character's eyes, showing only the other one, stamped into the chat. With a
// single person in frame, their Precise Reference has nothing to blend with.
// Which way it looks is set per chat: through your eyes (shows them) or
// through theirs (shows you).
// ============================================================================
type SnapshotPov = "me" | "them";
async function getSnapshotPov(contactId: string): Promise<SnapshotPov> {
    const m = (await getAppCache() as any).snapshot_pov;
    return m && m[contactId] === "them" ? "them" : "me";
}
// 8.64.0: snapshots can add one plain sentence saying what the person is doing,
// which V5 follows better than tags for who-does-what-with-which-hand.
async function getSnapshotSentence(): Promise<boolean> {
    return (await getAppCache() as any).snapshot_sentence !== false;
}
async function setSnapshotSentence(on: boolean): Promise<void> {
    const c = await getAppCache();
    (c as any).snapshot_sentence = on;
    await saveAppCache(c);
}
async function setSnapshotPov(contactId: string, pov: SnapshotPov): Promise<void> {
    const c = await getAppCache();
    const m = ((c as any).snapshot_pov && typeof (c as any).snapshot_pov === "object") ? (c as any).snapshot_pov : {};
    m[contactId] = pov;
    (c as any).snapshot_pov = m;
    await saveAppCache(c);
}
// 8.59.0: atMsgId pins the snapshot to one message: the photo shows THAT
// moment, worked out from what comes before and after it, and goes into the
// chat right after it.
async function snapshotMomentBlock(contactId: string, atMsgId: string): Promise<string> {
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === contactId);
    if (!c) return "";
    const hist = st.threads[getThreadId(st.currentPersonaId, contactId, !!c.isGroup)] || [];
    const idx = hist.findIndex(m => m.id === atMsgId);
    if (idx < 0) return "";
    const lines: string[] = [];
    for (let i = Math.max(0, idx - 20); i <= Math.min(hist.length - 1, idx + 2); i++) {
        const m = hist[i];
        let line = "";
        if (m.senderId === SYSTEM_ID) {
            // 8.71.0: every card shown as a blurb counts, so tapping the camera on
            // one always marks THIS MOMENT.
            const _bi = blurbInfoFor(m);
            if (_bi) line = `${_bi.label || "Narration"}: ${String(_bi.text || m.text || "").trim()}`;
            else if (i === idx) line = `Narration: ${String(m.text || "").trim()}`;
            else continue;
        } else {
            const nm = m.senderNameFallback || await resolveDisplayName(m.senderId);
            line = `${nm}: ${String(getActiveMsgText(m) || "").replace(/\u2997[\s\S]*?\u2998|\u27ec[\s\S]*?\u27ed/g, "[photo]").trim()}`;
        }
        if (line.length > 420) line = line.slice(0, 420) + "\u2026";
        lines.push(i === idx ? `\u25b6 ${line}   \u25c0 THIS MOMENT` : i > idx ? `  (later, has NOT happened yet) ${line}` : `  ${line}`);
    }
    return lines.join("\n");
}

// 9.1.11: includeImageProtocol=false omits [ IMAGE SENDING PROTOCOL ] for text snapshots; stripTranscript=true removes chat transcript for pinned moments.
async function buildSceneShotGenerationContext(contactId: string, includeImageProtocol: boolean = true, stripTranscript: boolean = false): Promise<{ messages: Message[]; params: GenerationParams } | null> {
    const baseCtx = await buildChatGenerationContext(contactId, true, !includeImageProtocol, includeImageProtocol);
    if (!baseCtx) return null;

    const cleanedMessages = baseCtx.messages
        .map((m) => {
            const original = m.content || "";
            const cleaned = cleanSceneShotContextText(original);
            const content = cleaned.trim().length > 0 || !original.trim().length ? cleaned : original;
            return { role: m.role, content };
        })
        .filter((m) => (m.content || "").trim().length > 0) as Message[];

    if (includeImageProtocol) {
        const _imgProto = (await getLlmInstructionText("image_gen_prompt")) || "";
        if (_imgProto && !cleanedMessages.some(m => (m.content || "").includes("[ IMAGE SENDING PROTOCOL ]"))) {
            const sysIdx = cleanedMessages.findIndex(m => m.role === "system");
            if (sysIdx >= 0) cleanedMessages[sysIdx] = { ...cleanedMessages[sysIdx], content: `${cleanedMessages[sysIdx].content}\n\n${_imgProto}` };
            else cleanedMessages.unshift({ role: "system", content: _imgProto });
        }
    }

    for (let i = cleanedMessages.length - 1; i >= 0; i--) {
        if (cleanedMessages[i].role === 'user') {
            cleanedMessages.splice(i, 1);
            break;
        }
    }
    if (stripTranscript) {
        for (let i = cleanedMessages.length - 1; i >= 0; i--) {
            if (cleanedMessages[i].role !== 'user') continue;
            const text = String(cleanedMessages[i].content || "");
            if (!/\[\s*Recent Messages Transcript\b|^## (?:Private SMS|In-Person|Voice Call|Group SMS|In-Person Group) Transcript\b/m.test(text)) continue;
            const kept = text.split("\n\n").filter(p => !/\[\s*Recent Messages Transcript\b|^## (?:Private SMS|In-Person|Voice Call|Group SMS|In-Person Group) Transcript\b/.test(p)).join("\n\n").trim();
            if (kept) cleanedMessages[i] = { ...cleanedMessages[i], content: kept };
            else cleanedMessages.splice(i, 1);
            break;
        }
    }

    cleanedMessages.push({
        role: 'user',
        content: await getLlmInstructionText("messenger_scene_shot")
    });

    const params: GenerationParams = {
        ...baseCtx.chatParams,
        max_tokens: 700,
    };

    return { messages: cleanedMessages, params };
}

// 8.63.0: each snapshot remembers where it was and what the person wore, so
// the next one at a later message starts from that instead of starting over.
type SnapMemo = { ts: number; place: string; clothes: string; who: string };

async function getSnapMemos(threadId: string): Promise<SnapMemo[]> {
    const m = (await getAppCache() as any).snapshot_memo;
    const list = m && typeof m === "object" ? m[threadId] : null;
    return Array.isArray(list) ? list : [];
}

async function saveSnapMemo(threadId: string, memo: SnapMemo): Promise<void> {
    const c = await getAppCache();
    const all = ((c as any).snapshot_memo && typeof (c as any).snapshot_memo === "object") ? (c as any).snapshot_memo : {};
    const list: SnapMemo[] = (Array.isArray(all[threadId]) ? all[threadId] : []).filter((x: SnapMemo) => !(x.ts === memo.ts && x.who === memo.who));
    list.push(memo);
    list.sort((a, b) => a.ts - b.ts);
    all[threadId] = list.slice(-40);
    (c as any).snapshot_memo = all;
    await saveAppCache(c);
}

function snapSheetLine(f: Record<string, string>, keys: [string, string][]): string {
    return keys.map(([k, label]) => String(f[k] || "").trim() ? `${label}: ${String(f[k]).trim().slice(0, 160)}` : "").filter(Boolean).join("; ");
}

async function takeSnapshot(contactId: string, atMsgId?: string): Promise<void> {
    if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat || _isSkippingTime) {
        api.v1.ui.toast("Wait until the current generation is finished.", { type: "info" });
        return;
    }
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return;
    const pov = await getSnapshotPov(contactId);
    const meId = state.currentPersonaId;
    const meC = state.contacts.find(c => c.lorebookId === meId);
    const meName = meC?.displayName || await resolveDisplayName(meId);
    const viewerName = pov === "me" ? meName : contact.displayName;
    const subject: ChatContact = pov === "me" ? contact : (meC || { lorebookId: meId, displayName: meName } as ChatContact);
    const subjectName = subject.displayName;
    isGeneratingSceneShot = true;
    await renderChatWindow(contactId, false);
    try {
        const _moment = atMsgId ? await snapshotMomentBlock(contactId, atMsgId) : "";
        const ctx = await buildSceneShotGenerationContext(contactId, false, !!_moment);
        if (!ctx) { api.v1.ui.toast("Could not read the scene.", { type: "error" }); return; }
        // ── 8.63.0: known facts, so the model describes the moment instead of
        // inventing it. Clothes come from the script, not from the model, unless
        // the story says they changed.
        const _tid = getThreadId(state.currentPersonaId, contactId, false);
        const _hist = state.threads[_tid] || [];
        const _atMsg = atMsgId ? _hist.find(m => m.id === atMsgId) : _hist[_hist.length - 1];
        const _atTs = Number(_atMsg?.timestamp) || Date.now();
        let _memo: SnapMemo | null = (await getSnapMemos(_tid)).filter(x => x.who === subjectName && x.ts <= _atTs).pop() || null;
        // 8.66.0: for a moment near the end of the chat, the scene card is the
        // truth about place and clothes. Older moments keep the snapshot memory.
        const _sceneNow = await getSceneCard(_tid);
        const _atIdx = _atMsg ? _hist.indexOf(_atMsg) : _hist.length - 1;
        const _cardApplies = sceneCardHasContent(_sceneNow) && _atIdx >= _hist.length - 6;
        if (_cardApplies) {
            const _cw = subject.lorebookId === contactId ? _sceneNow.wearing.trim() : "";
            _memo = { ts: _atTs, who: subjectName,
                place: [_sceneNow.place.trim(), _sceneNow.also.trim()].filter(Boolean).join(", ") || _memo?.place || "",
                clothes: _cw || _memo?.clothes || "" };
        }
        let _providerSnapPlace = "";
        // 9.1.6: the location app knows only where people are now. A moment more than 6 messages
        // back keeps its snapshot memory, the same rule as the scene card above. A chat with its own
        // place (local context, a scene card place) keeps that place too.
        const _isRecentMoment = !atMsgId || _atIdx >= _hist.length - 6;
        const _chatOwnPlace = (_cardApplies && !!_sceneNow.place.trim()) || !!getContactLocalContext(contact).trim();
        let _snapLoc: ResolvedEffectiveLocation | null = null;
        if (_isRecentMoment && !_chatOwnPlace && subject.lorebookId) {
            try {
                const _rlSnap = await resolveEffectiveLocation(subject.lorebookId, {
                    appId: "messenger",
                    allowLiveQuery: false
                });
                if (_rlSnap.source === "provider") {
                    _snapLoc = _rlSnap;
                    const _sum = formatLocationContextSummary(_rlSnap);
                    const _tags = buildLocationV5TagList(_rlSnap).join(", ");
                    _providerSnapPlace = _tags && _sum && _sum.toLowerCase() !== _tags.toLowerCase()
                        ? `${_sum} (${_tags})`
                        : (_tags || _sum);
                    if (_providerSnapPlace) {
                        _memo = {
                            ts: _atTs,
                            who: subjectName,
                            place: _tags || _sum,
                            clothes: _memo?.clothes || ""
                        };
                    }
                }
            } catch {}
        }
        const _sheet = subject.lorebookId ? await getCharacterSheet(subject.lorebookId) : null;
        const _f = (_sheet?.fields || {}) as Record<string, string>;
        let _castWear = "";
        try {
            const _castAll = (await getCastEverywhere()) ? await getCameraCast() : {};
            _castWear = await outfitFor(subject.lorebookId, subjectName, _castAll[subjectName.toLowerCase()], "messenger");
        } catch {}
        // What they are wearing going in: the last snapshot's clothes in this chat,
        // else a set outfit (Cast / daily), else nothing fixed (only a style).
        const _baseClothes = (_memo?.clothes || _castWear || "").trim();
        const _style = String(_f.clothing || "").trim().slice(0, 240);
        const _looks = snapSheetLine(_f, [["hairColor", "hair colour"], ["hairStyle", "hair style"], ["eyeColor", "eyes"], ["build", "build"], ["skinTone", "skin"], ["marks", "marks"]]);
        const _when = String(_atMsg?.displayTime || "").trim();
        const _facts = [
            _when ? `Time of the moment: ${_when}.` : "",
            _memo?.place ? ((_cardApplies || !!_providerSnapPlace) ? `They are at: ${_providerSnapPlace || _memo.place}. Write PLACE as image tags for that place, or SAME.` : `The last snapshot in this chat was taken at: ${_memo.place}. They are still there unless the story says they moved.`) : "",
            _baseClothes ? `${subjectName} is wearing: ${_baseClothes}. This stays the same unless the story says something came off, was changed or got ruined.`
                : _style ? `${subjectName} has no fixed outfit yet. Their usual style: ${_style}. Pick one outfit in that style (with colours) unless the story says what they wear.` : "",
            _looks ? `${subjectName}'s looks: ${_looks}.` : "",
        ].filter(Boolean).join("\n");
        const _useSentence = await getSnapshotSentence();
        const povRule = `[ SNAPSHOT TASK. Describe a point-of-view photo through ${viewerName}'s eyes, ${_moment ? "at the moment marked ▶ below (NOT the latest message; lines marked 'later' have not happened yet)" : "right now in this scene"}. Only ${subjectName} is in the photo; ${viewerName} is the camera.\n`
            + `Use ONLY what the story says or clearly implies. Never make up a place, an event or an object. A character's job, hobbies or lorebook entry say who they are, not where they are now. Short lines are fine: fewer tags beat invented ones.\n`
            + `Answer with exactly ${_useSentence ? "four" : "three"} lines, nothing else:\n`
            + `PLACE: comma-separated image tags (Danbooru style) for where they are and the lighting (2 to 8 tags). If the story never says where, write only indoors or outdoors plus the lighting. Write SAME if they are still where the last snapshot was\n`
            + `CLOTHES: ${_baseClothes ? "SAME if they still wear exactly what is given below; otherwise comma-separated image tags for the FULL current outfit (each with its colour, omitting anything removed), or nude if completely unclothed" : "comma-separated image tags for their full current outfit (each with its colour), or nude if completely unclothed"}\n`
            + `LOOK: comma-separated image tags for everything else about ${subjectName} at that moment, NO clothing: hair, marks, mess or wetness, pose, what they are doing or holding, expression, where they look, camera angle (5 to 18 tags)\n`
            + (_useSentence ? `ACTION: ONE plain English sentence, 25 words at most, saying what ${subjectName} is doing at that moment: with which hand, to what, and where things are. Start with She, He or They. No names, no clothing, nothing the story does not say. If they are simply standing or sitting there, say just that\n` : "")
            + (_useSentence ? `No names. Use Danbooru tags on the first three lines and plain English only on ACTION. ]` : `No names, no sentences. ]`)
            + (_facts ? `\n[ KNOWN FACTS ]\n${_facts}` : "")
            + (_moment ? `\n[ THE MOMENT ]\n${_moment}` : "");
        const _base = ctx.messages.slice(0, -1);
        // With a marked moment, the moment block is the transcript that matters;
        // the full latest transcript only pulls the photo toward the present.
        if (!_moment && !_base.some(m => m.role === "user")) {
            const _full = await buildChatGenerationContext(contactId, true, true, false);
            const _tx = _full ? _full.messages.find(m => m.role === "user" && (/Recent Messages Transcript|^## (?:Private SMS|In-Person|Voice Call|Group SMS|In-Person Group) Transcript\b/m.test(String(m.content || "")) || /\n[^\n]+: /.test(String(m.content || "")))) : null;
            if (_tx) _base.push({ role: "user", content: cleanSceneShotContextText(String(_tx.content || "")) } as Message);
        }
        _base.push({ role: "user", content: povRule } as Message);
        // A description, not a story: keep it steady.
        const _params = { ...ctx.params, max_tokens: 1400, temperature: Math.min(Number((ctx.params as any).temperature ?? 1), 0.5) } as GenerationParams;
        api.v1.ui.toast(`Snapshot through ${viewerName}'s eyes…`, { type: "info" });
        const _tagsOf = (t: string) => t.replace(/[.。]+$/, "").split(/,|;/).map(x => x.trim().replace(/^["'\-*•\s]+|["'*\s]+$/g, "").trim()).filter(x => x && x.length < 60 && !/^(scene|look|place|clothes)\s*:/i.test(x));
        const _isSame = (t: string) => /^\s*\**\s*(same|unchanged|no change|as above|as given)\b/i.test(t);
        let prompt: string | null = null;
        let _lastRaw = "";
        let _placeUsed = "", _clothesUsed = "", _actionUsed = "";
        for (let _try = 0; _try < 2 && !prompt; _try++) {
            try {
                const res = await routedGenerate(_base, _params);
                try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(_params.model || ""), "Snapshot"); } catch {}   // 8.71.0
                const rawText = String(res?.choices?.[0]?.text || "");
                _lastRaw = rawText;
                const raw = stripReasoningArtifacts(formatRawModelReply(rawText.trim(), resolveModelCodeForFormatting(String(_params.model || ""))));
                const pick = (lbl: string) => { const m = raw.match(new RegExp("^\\s*(?:[-*]\\s*)?(?:\\*\\*)?" + lbl + "(?:\\*\\*)?\\s*[:\\-]\\s*([^\\n]*)", "im")); return m ? m[1].replace(/^\*\*\s*/, "").trim() : null; };
                let placeRaw = pick("PLACE") ?? pick("SCENE");
                let clothesRaw = pick("CLOTHES") ?? pick("CLOTHING");
                let lookRaw = pick("LOOK");
                let actionRaw = _useSentence ? (pick("ACTION") || "") : "";
                if (_useSentence && !actionRaw) {
                    // Unlabelled: a last line that reads as a sentence.
                    const _ls = raw.split("\n").map(x => x.trim()).filter(Boolean);
                    const _last = _ls[_ls.length - 1] || "";
                    if (/^(she|he|they)\b/i.test(_last) && _last.split(/\s+/).length >= 3) actionRaw = _last;
                }
                // Models sometimes leave the labels off: take the lines in order.
                if (lookRaw === null) {
                    const lines = raw.split("\n").map(x => x.trim()).filter(x => x && x !== actionRaw && !/^(she|he|they)\b/i.test(x) && (x.indexOf(",") !== -1 || _isSame(x)));
                    if (lines.length >= 3) { placeRaw = lines[0]; clothesRaw = lines[1]; lookRaw = lines.slice(2).join(", "); }
                    else if (lines.length === 2) { placeRaw = lines[0]; lookRaw = lines[1]; }
                    else if (lines.length === 1) { lookRaw = lines[0]; }
                }
                const _dropCount = (t: string) => !/^(solo|1girl|1boy|1other|\d+(girls?|boys?)|pov)$/i.test(t);
                let place = placeRaw && !_isSame(placeRaw) ? _tagsOf(placeRaw).filter(_dropCount) : (_memo?.place ? _tagsOf(_memo.place) : []);
                let clothes = clothesRaw && !_isSame(clothesRaw) ? _tagsOf(clothesRaw).filter(_dropCount) : _tagsOf(_baseClothes);
                // Clothing the model slipped into LOOK moves to CLOTHES (or is dropped
                // when the clothes are fixed), so the outfit can't drift through it.
                let look = lookRaw ? _tagsOf(lookRaw).filter(_dropCount) : [];
                const _lookClothes = look.filter(t => isClothingTag(t));
                look = look.filter(t => !isClothingTag(t));
                if (!clothes.length && _lookClothes.length) clothes = _lookClothes;
                if (look.length + clothes.length >= 3) {
                    const g = subject.gender === "male" ? "1boy" : subject.gender === "female" ? "1girl" : "";
                    _placeUsed = place.join(", "); _clothesUsed = clothes.join(", ");
                    // "hoodie removed" would get a hoodie drawn: what is off is left
                    // out of the photo (it is still remembered as partly undressed).
                    clothes = clothes.filter(t => !/\b(removed|taken off|pulled off|off)\b|^no\s/i.test(t));
                    prompt = `⦗${["pov", "solo", ...(g ? [g] : []), ...place].join(", ")}⦘\n⟬⟨${subjectName}⟩, ${[...clothes, ...look].join(", ")}⟭`;
                    _actionUsed = actionRaw.replace(/<[^>]*>/g, "").replace(/[\u2997\u2998\u27ec\u27ed\u27e8\u27e9\u2e28\u2e29\[\]*"]/g, "").replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "");
                    if (_actionUsed.length > 220 || _actionUsed.split(" ").length < 3) _actionUsed = "";
                }
            } catch (e2) { _lastRaw = `(error) ${(e2 as Error).message || e2}`; }
        }
        if (!prompt) {
            api.v1.error(`[Snapshot] no usable description. The model returned: ${_lastRaw ? JSON.stringify(_lastRaw.slice(0, 800)) : "(nothing)"}`);
            api.v1.ui.toast("Snapshot failed: the model did not describe the moment (details in the console).", { type: "error" });
            return;
        }
        // Remember where and what, for the next snapshot. Being undressed is a
        // moment, not an outfit: then only the place is carried forward.
        try {
            const _undressed = UNDRESSED_WORDS.some(w => new RegExp(`\\b${w}\\b`, "i").test(_clothesUsed)) || /\bremoved\b|\boff\b/i.test(_clothesUsed);
            await saveSnapMemo(_tid, { ts: _atTs, who: subjectName, place: _placeUsed || _memo?.place || "", clothes: _undressed ? (_memo?.clothes || _castWear || "") : (_clothesUsed || _baseClothes) });
        } catch {}
        // Make sure nobody else is in it, whatever the model wrote.
        prompt = soloImagePrompt(prompt, subject, [viewerName]);
        // The sentence goes in after the solo clean-up, inside their part.
        if (_actionUsed) prompt = prompt.replace(/\u27ed\s*$/, `, \u2e28${_actionUsed}.\u2e29\u27ed`);
        api.v1.log(`[Snapshot] prompt: ${prompt}`);
        prompt = prompt.replace(/\u2997([\s\S]*?)\u2998/, (_m: string, inner: string) => /\bpov\b/i.test(inner) ? _m : `\u2997pov, ${inner}\u2998`);
        let msgId: string | null = null;
        if (atMsgId) {
            // Right after the message it shows, not at the end of the chat.
            const st2 = await getChatState();
            const tid2 = _tid;   // 9.1.11: the chat from the start, also after a switch of persona
            const h2 = st2.threads[tid2] || [];
            const at = h2.findIndex(m => m.id === atMsgId);
            if (at >= 0) {
                msgId = api.v1.uuid();
                h2.splice(at + 1, 0, { id: msgId, senderId: SYSTEM_ID, text: `[ ${prompt} ]`, timestamp: (h2[at].timestamp || Date.now()) + 1, displayTime: h2[at].displayTime });
                st2.threads[tid2] = h2;
                await saveChatState(st2);
            }
        }
        if (!msgId) msgId = await insertSystemMessage(contactId, `[ ${prompt} ]`, _tid);
        // 9.1.6: the photo uses the place the prompt was written for, or none.
        if (msgId) await upsertImgRequest(msgId, prompt, "V", false, false, subject, {
            cfgRescale: 0.5,
            chatContactId: contactId,
            ...(!_isRecentMoment ? { skipLiveVisualTags: true } : {}),
            ...(_snapLoc ? { resolvedLocation: _snapLoc } : { skipLocation: true })
        });
    } catch (e) {
        api.v1.ui.toast(`Snapshot failed: ${(e as Error).message || e}`, { type: "error" });
    } finally {
        isGeneratingSceneShot = false;
        await redrawChatIfOpen(contactId);
    }
}

async function generateSceneShotPrompt(
    contactId: string,
    prebuiltContext?: { messages: Message[]; params: GenerationParams }
): Promise<string | null> {
    const context = prebuiltContext || await buildSceneShotGenerationContext(contactId);
    if (!context) throw new Error("Could not build scene shot context.");
    const hasRecentTranscript = context.messages.some((m) =>
        m.role === 'user' && /\[\s*Recent Messages Transcript\b|^## (?:Private SMS|In-Person|Voice Call|Group SMS|In-Person Group) Transcript\b/m.test(m.content || "")
    );
    if (!hasRecentTranscript) {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === contactId);
        if (!contact) throw new Error("Scene context is missing and contact was not found.");
        const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
        const history = state.threads[threadId] || [];
        if (history.length === 0) throw new Error("Scene context is missing [ Recent Messages Transcript ] (thread is empty).");

        const lastMsg = history[history.length - 1];
        let fallbackLine = "";
        if (lastMsg.senderId === SYSTEM_ID) {
            fallbackLine = toSceneShotContextLine(getActiveMsgText(lastMsg));
        } else {
            const speakerName = lastMsg.senderNameFallback
                ? cleanNameForContext(lastMsg.senderNameFallback) || lastMsg.senderNameFallback
                : await resolveContextName(lastMsg.senderId);
            const timeInfo = formatContextTimeSuffix(await shouldDisplayTimeInContext(), lastMsg);
            fallbackLine = `${speakerName}${timeInfo}: ${getActiveMsgText(lastMsg)}`;
        }

        const insertAt = Math.max(0, context.messages.length - 1);
        context.messages.splice(insertAt, 0, {
            role: 'user',
            content: `[ Recent Messages Transcript ]\n${fallbackLine}`
        });
    }
    const response = await routedGenerate(context.messages, context.params);
    await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), context.params.model, "Chat");
    let raw = formatRawModelReply(
        ((response && response.choices && response.choices[0] && response.choices[0].text) || "").trim(),
        resolveModelCodeForFormatting(String(context.params?.model || ""))
    );
    raw = stripSceneShotNoise(raw);
    if (!raw) throw new Error("Model returned an empty response.");
    const block = extractSceneShotPromptBlock(raw) || extractSceneShotPromptBlock(`⦗${raw}⦘`);
    if (!block) throw new Error("No ⦗⦘ prompt block found in model output.");
    // Guard: ⦗⦘ scene bracket content must not be empty (model output "⦗⦘")
    const _sceneInner = block.match(/\u2997([^\u2998]*)\u2998/);
    if (!_sceneInner || !_sceneInner[1].trim()) throw new Error("Model returned an empty ⦗⦘ prompt block.");
    return block;
}

