// ── External apps: RPC requests ─────────────────────────────────────────────
async function handleExternalRpcRequest(fromScriptId: string, data: any): Promise<void> {
    const requestId = String(data.requestId || "");
    const method = String(data.method || "");
    const params = (data.params && typeof data.params === "object") ? data.params : {};
    const tracked = trackTraffic("in", fromScriptId, method, true);
    const reply = async (ok: boolean, result?: any, error?: string) => {
        const sent = await sendToExternalScript(fromScriptId, {
            type: "rpc:response",
            requestId,
            ok,
            result,
            error
        });
        endTraffic(tracked, ok && sent);
        // 9.1.11: a short answer instead, so the app does not wait for its time limit.
        if (!sent && ok) {
            await sendToExternalScript(fromScriptId, {
                type: "rpc:response",
                requestId,
                ok: false,
                error: `NAIPhone could not send the answer of ${method}. It can be too large.`
            });
        }
    };
    try {
        if (method === "getHostInfo") {
            await reply(true, await buildExternalHostSnapshot(sanitizeExtAppId(params.appId || data.appId) || extAppIdForScript(fromScriptId) || ""));
            return;
        }
        if (method === "getPersona") {
            const st = await getChatState();
            const displayName = await resolveDisplayName(st.currentPersonaId);
            await reply(true, {
                personaId: st.currentPersonaId,
                displayName,
                isProtagonist: st.currentPersonaId === PROTAGONIST_ID
            });
            return;
        }
        // 9.1.12 (API 1.13): per-contact TTS voice settings and phone-wide TTS defaults for external apps.
        if (method === "getTtsVoices") {
            const st = await getChatState();
            const prefs = await getPrefs();
            const contacts = [];
            for (const c of st.contacts) {
                if (!c || c.isGroup)
                    continue;
                let disp = "";
                try { disp = await resolveDisplayName(c.lorebookId); } catch {}
                contacts.push({
                    lorebookId: String(c.lorebookId || ""),
                    displayName: String(disp || c.displayName || ""),
                    rawName: String(c.displayName || ""),
                    fullName: String(c.fullName || ""),
                    charId: String(c.charId || ""),
                    ttsVoice: String(c.ttsVoice || ""),
                    ttsRate: c.ttsRate,
                    ttsPitch: c.ttsPitch
                });
            }
            await reply(true, {
                defaults: {
                    browser: prefs.ttsBrowser === true,
                    voice: String(prefs.ttsBrowserVoice || ""),
                    rate: prefs.ttsRate,
                    pitch: prefs.ttsPitch
                },
                contacts
            });
            return;
        }
        if (method === "getContacts") {
            const st = await getChatState();
            const prefs = await getPrefs();
            const snap = await buildExternalHostSnapshot();
            const avSize = Math.max(16, Math.min(256, Math.trunc(Number(params.avatarSize) || 54)));
            const contacts = [];
            const includeAvatars = params.includeAvatars !== false;
            // 9.1.6: the known age (character sheet, else Bloomr profile), so apps do not guess one.
            // Mapr gave a 27-year-old the age 34 when the lore had no age.
            const _ageSources = await loadAdultCheckSources();
            for (const c of st.contacts) {
                if (c.inContacts === false && !params.includeHidden)
                    continue;
                const disp = await resolveDisplayName(c.lorebookId);
                const _ageNum = (await getContactKnownAge(c.lorebookId, _ageSources)) || 0;
                const avatar = includeAvatars
                    ? (c.avatar || makeAvatarSvg(getFirstLetter(disp || "?"), avSize, c.avatarColor))
                    : "";
                contacts.push({
                    lorebookId: c.lorebookId,
                    displayName: disp,
                    // 9.1.7: any known age goes to apps. A cutoff at 200 left long-lived characters with no age.
                    ...(_ageNum > 0 ? { age: _ageNum } : {}),
                    fullName: String(c.fullName || ""),
                    gender: normalizeContactGender(c.gender),
                    isGroup: !!c.isGroup,
                    memberIds: (c.memberIds || []).filter(id => params.includeHidden || !isDeletedContact(st, id)),
                    inContacts: c.inContacts !== false,
                    online: !!(c as any).online,
                    bio: String((c as any).bio || ""),
                    avatar,
                    // 9.1.12: avoid duplicating base64 avatar data when avatar already equals c.avatar.
                    avatarRaw: "",
                    avatarColor: c.avatarColor || "",
                    imageNegativeTags: String(c.imageNegativeTags || ""),
                    emojiType: c.emojiType ?? null,
                    emojiFrequency: c.emojiFrequency ?? -1,
                    replyLanguage: String(c.replyLanguage || "")
                });
            }
            await reply(true, {
                currentPersonaId: st.currentPersonaId,
                currentPersonaDisplayName: await resolveDisplayName(st.currentPersonaId),
                protagonistId: PROTAGONIST_ID,
                systemId: SYSTEM_ID,
                protagonistName: prefs.protagonistName || "Player",
                protagonistDisplayName: await resolveDisplayName(PROTAGONIST_ID),
                clock: snap.clock,
                adultContentEnabled: snap.adultContentEnabled,
                socialEditMode: snap.socialEditMode,
                contacts
            });
            return;
        }
        // 9.1.6: contactId -> { contactId, isAdult }. contactIds -> { results: { id: boolean } }.
        if (method === "isAdult") {
            if (Array.isArray(params.contactIds)) {
                const results: Record<string, boolean> = {};
                const sources = await loadAdultCheckSources();
                for (const raw of params.contactIds.slice(0, 200)) {
                    const id = String(raw || "").trim();
                    if (id) results[id] = await isContactKnownAdult(id, sources);
                }
                await reply(true, { results });
                return;
            }
            const contactId = String(params.contactId || "").trim();
            if (!contactId) { await reply(false, undefined, "Missing contactId"); return; }
            await reply(true, { contactId, isAdult: await isContactKnownAdult(contactId) });
            return;
        }
        if (method === "resolveDisplayNames") {
            const ids = Array.isArray(params.ids) ? params.ids.map((x: any) => String(x || "").trim()).filter(Boolean) : [];
            const names: Record<string, string> = {};
            for (const id of ids) {
                names[id] = (id === "system" || id === SYSTEM_ID) ? "System" : await resolveDisplayName(id);
            }
            await reply(true, { names });
            return;
        }
        if (method === "registerLlmInstructions") {
            const filters = Array.isArray(params.categoryFilters) ? params.categoryFilters : [];
            for (const f of filters) {
                const fid = String(f?.id || "").trim();
                const femoji = String(f?.emoji || "🧩").trim();
                if (fid)
                    _externalInstructionCategoryFilters.set(fid, { id: fid, emoji: femoji });
            }
            const instrMap = (params.instructions && typeof params.instructions === "object") ? params.instructions : {};
            let registered = 0;
            for (const [key, rawDef] of Object.entries(instrMap)) {
                if (!key || !rawDef || typeof rawDef !== "object")
                    continue;
                const d = rawDef as any;
                if (typeof d.default !== "string")
                    continue;
                _llmInstructionsSynced = false;
        _externalLlmInstructionDefaults[key] = {
                    description: String(d.description || key).slice(0, 64),
                    filter: Array.isArray(d.filter) && d.filter.length ? d.filter.map(String) : ["global"],
                    user: "",
                    default: d.default,
                    ...(Array.isArray(d.partFraming) && d.partFraming.length === 2 ? { partFraming: [String(d.partFraming[0]), String(d.partFraming[1])] as [
                            string,
                            string
                        ] } : {})
                };
                if (typeof d.xialongDefault === "string") {
                    _externalLlmInstructionXialongOverrides[key] = d.xialongDefault;
                }
                registered++;
            }
            await ensureLlmInstructions();
            await reply(true, { registered });
            return;
        }
        if (method === "getLlmInstruction") {
            const key = String(params.key || "");
            const modelCode = typeof params.modelCode === "string" && params.modelCode ? params.modelCode : undefined;
            const vars = (params.vars && typeof params.vars === "object") ? params.vars : undefined;
            const text = key ? await getLlmInstructionText(key, modelCode, vars) : "";
            await reply(true, { key, text });
            return;
        }
        if (method === "getLlmInstructions") {
            const items = Array.isArray(params.items) ? params.items : [];
            const texts: Record<string, string> = {};
            for (const item of items) {
                const k = String(item?.key || "");
                if (!k)
                    continue;
                const outKey = String(item?.id || k);
                const mc = typeof item?.modelCode === "string" && item.modelCode ? item.modelCode : undefined;
                const vars = (item?.vars && typeof item.vars === "object") ? item.vars : undefined;
                texts[outKey] = await getLlmInstructionText(k, mc, vars);
            }
            await reply(true, { texts });
            return;
        }
        if (method === "getRoleplayContextBundle") {
            const state = await getChatState();
            const prefs = await getPrefs();
            const participantIds = Array.isArray(params.participantIds) ? params.participantIds.map((x: any) => String(x || "").trim()).filter(Boolean) : [];
            const loreContext = params.includeLore === false ? "" : await collectExternalRoleplayLoreContext(participantIds);
            const environmentContext = params.includeEnvironment === false ? "" : buildPhoneEnvironmentContext(state.virtualClock, prefs).trim();
            const personaPrompt = params.includePersonaPrompt === false ? "" : String(await getLlmInstructionText("online_persona_prompt") || "").trim();
            const bloomrBlocks: string[] = [];
            if (params.includeBloomr !== false) {
                for (const pid of participantIds) {
                    const c = state.contacts.find(x => x.lorebookId === pid);
                    if (c && !c.isGroup) {
                        const b = await buildBloomrProfileContextBlock(c);
                        if (b)
                            bloomrBlocks.push(b);
                    }
                }
            }
            const relationshipLines = params.includeRelationships === false ? [] : await buildRelationshipContextLines(participantIds, await getRelationships());
            const memoryBlocks = params.includeMemory === true ? collectMemoryBlocksForParticipants(participantIds) : [];
            const effectiveGenParams = await getEffectiveGenParams();
            const lookupIds = Array.from(new Set([...participantIds, ...(params.speakerId ? [String(params.speakerId)] : []), state.currentPersonaId]));
            const contactsById: Record<string, any> = {};
            for (const id of lookupIds) {
                if (!id)
                    continue;
                const c = state.contacts.find(x => x.lorebookId === id);
                contactsById[id] = {
                    displayName: (id === "system" || id === SYSTEM_ID) ? "System" : await resolveDisplayName(id),
                    fullName: String(c?.fullName || ""),
                    gender: normalizeContactGender(c?.gender),
                    emojiType: c?.emojiType ?? null,
                    emojiFrequency: c?.emojiFrequency ?? -1,
                    replyLanguage: String(c?.replyLanguage || ""),
                    imageNegativeTags: String(c?.imageNegativeTags || "")
                };
            }
            let storyContext = "";
            if (params.includeStory === true) {
                const maxStoryTok = Math.max(120, Math.min(2400, Math.trunc(Number(params.storyMaxTokens) || 600)));
                try {
                    storyContext = await getStoryContextTokens(maxStoryTok, String(effectiveGenParams.model || ""));
                }
                catch { }
            }
            const hexByContactId: Record<string, any> = {};
            if (params.includeHex === true) {
                for (const pid of participantIds) {
                    if (!pid || pid === PROTAGONIST_ID || pid === SYSTEM_ID)
                        continue;
                    const hx = await getHex(pid);
                    const hActive = hexIsActive(hx);
                    const disp = await resolveDisplayName(pid);
                    const hInstr = await hexInstructionFor(pid, disp, false);
                    hexByContactId[pid] = {
                        active: hActive,
                        readout: hActive ? hexReadout(hx) : "",
                        looks: hexLookTags(hx),
                        looksNoRef: hx.looksNoRef === true,
                        othersNotice: hx.othersNotice === true,
                        awareness: hx.awareness,
                        left: hx.left,
                        instruction: hInstr
                    };
                }
            }
            const locationByContactId: Record<string, ResolvedEffectiveLocation> = {};
            if (params.includeLocations !== false) {
                for (const pid of participantIds) {
                    if (!pid || pid === SYSTEM_ID)
                        continue;
                    const resolvedLoc = await resolveEffectiveLocation(pid, {
                        appId: typeof params.appId === "string" && params.appId.trim() ? params.appId.trim() : "external",
                        allowLiveQuery: false
                    });
                    if (resolvedLoc.source === "provider") {
                        locationByContactId[pid] = resolvedLoc;
                    }
                }
            }
            await reply(true, {
                currentPersonaId: state.currentPersonaId,
                appendLlmParamsToContext: APPEND_LLM_PARAMS_TO_CONTEXT,
                effectiveGenParams,
                loreContext,
                environmentContext,
                personaPrompt,
                storyContext,
                bloomrBlocks,
                relationshipLines,
                ...(params.includeMemory === true ? { memoryBlocks } : {}),
                hexByContactId,
                locationByContactId,
                contactsById
            });
            return;
        }
        if (method === "isGenerationBusy") {
            await reply(true, { busy: anyGenerationInProgress() });
            return;
        }
        if (method === "budgetGenerate") {
            const messages = Array.isArray(params.messages) ? params.messages : [];
            if (!messages.length) {
                await reply(false, undefined, "Missing messages");
                return;
            }
            // 9.1.11: rpc:progress tells the app when its call waits in line ("queued")
            // and when it runs ("started"). An app timeout that counted the time in
            // line gave up while Core still ran the call later, so that AI
            // generation went to waste. The app now counts its timeout from "started".
            const progress = (stage: string) => sendToExternalScript(fromScriptId, { type: "rpc:progress", requestId, stage }).catch(() => { });
            await progress("queued");
            if (params.waitForIdle !== false) {
                const waitStart = Date.now();
                while (anyGenerationInProgress() && Date.now() - waitStart < 120000) {
                    await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 250));
                }
            }
            const baseGen = await getEffectiveGenParams();
            const mergedParams = { ...baseGen, ...(params.params && typeof params.params === "object" ? params.params : {}) };
            const resp = await runSideGeneration(async () => {
                // 9.1.11: the wait for NovelAI's input allowance counts as time in
                // line too. With helper scripts on, a helper may serve the call, so
                // there is no wait here.
                if (!(await isPhoneHelpersEnabled())) {
                    try { await waitForInputAllowance(messages); } catch (e) { }
                }
                await progress("started");
                return routedGenerate(messages, mergedParams);
            });
            const rawText = String(resp?.choices?.[0]?.text || "");
            if (typeof params.logSource === "string" && params.logSource.trim()) {
                await appendOutputTokenUsage(rawText, mergedParams.model, params.logSource.trim());
            }
            const cleanedText = _stripThoughtBlocksFromReply(stripThinkBlocks(rawText));
            await reply(true, {
                text: rawText,
                cleanedText,
                model: mergedParams.model
            });
            return;
        }
        if (method === "resolveImageGenMeta") {
            const prefs = await getPrefs();
            const state = await getChatState();
            const refStore = await getImageReferencesStore();
            const genSettings = _genSettingsCache ? JSON.stringify(_genSettingsCache) : "";
            const rawTargets = Array.isArray(params.targets) ? params.targets : [];
            const targetsOut: Record<string, any> = {};
            for (const t of rawTargets) {
                const key = String(t?.key || "");
                const cids = Array.isArray(t?.contactIds) ? t.contactIds.map((x: any) => String(x || "").trim()).filter(Boolean) : [];
                if (!key)
                    continue;
                const pr = buildPreciseReferencePayload(cids, refStore);
                const resolved = await resolveImageModel(pr);
                const contactsMeta: Record<string, any> = {};
                for (const cid of cids) {
                    const c = state.contacts.find(x => x.lorebookId === cid);
                    const fullName = (c?.fullName || "").trim() || await resolveDisplayName(cid);
                    contactsMeta[cid] = {
                        activationTags: fullName,
                        negativeTags: (c?.imageNegativeTags || "").trim(),
                        gender: normalizeContactGender(c?.gender)
                    };
                }
                targetsOut[key] = {
                    model: resolved.model,
                    ...(resolved.preciseReference ? { preciseReference: resolved.preciseReference } : {}),
                    noReferences: !resolved.preciseReference,
                    contacts: contactsMeta
                };
            }
            await reply(true, {
                qualityTags: (prefs.imageQualityTags || "").trim(),
                styleTags: (prefs.imageStyleTags || "").trim(),
                globalNegativeTags: (prefs.imageNegativeTags || "").trim(),
                genSettings,
                targets: targetsOut
            });
            return;
        }
        if (method === "getClock") {
            const snap = await buildExternalHostSnapshot();
            await reply(true, snap.clock);
            return;
        }
        if (method === "advanceClock") {
            // 9.1.11: advanceClock itself takes a year at most.
            const mins = Math.trunc(Number(params.minutes) || 0);
            if (!Number.isFinite(mins)) { await reply(false, undefined, "minutes must be a finite number"); return; }
            const formatted = mins !== 0 ? await advanceClock(mins) : "";
            const snap = await buildExternalHostSnapshot();
            if (currentWindowId === "chat-sim-main-window" && _currentScreen.startsWith("ext:")) {
                const activeExtId = _currentScreen.slice(4);
                if (!_externalApps.get(activeExtId)?.skipCachedLaunchRender) {
                    await renderCachedExternalAppScreen(activeExtId);
                }
            }
            await reply(true, { formatted, clock: snap.clock, held: !!_timeHold, appliedMinutes: _timeHold ? 0 : mins });
            return;
        }
        // 9.1.12 (API 1.19): clock/time-hold.ts.
        if (method === "holdTime" || method === "releaseTime") {
            const appId = sanitizeExtAppId(params.appId || data.appId) || extAppIdForScript(fromScriptId) || "";
            if (_externalApps.get(appId)?.ownerScriptId !== fromScriptId) { await reply(false, undefined, "Unknown app"); return; }
            const problem = method === "holdTime" ? await holdTime(appId, params.movableIds, params.narrateInPerson !== false) : "";
            if (method === "releaseTime") await releaseTimeHold(appId);
            await reply(!problem, { hold: timeHoldInfo() }, problem || undefined);
            return;
        }
        if (method === "getClickrBalance") {
            const cd = await getClickrData();
            await reply(true, {
                credits: cd.clickrScore,
                totalCredits: cd.clickrScoreTotal,
                hardcoreGems: cd.hardcoreGems
            });
            return;
        }
        if (method === "adjustClickrBalance") {
            const delta = Math.trunc(Number(params.delta) || 0);
            // 9.1.11: one call at a time, so two calls cannot spend the same Credits.
            const _adj = await runInStoreQueue("clickrAdjust", async () => {
                const cd = await getClickrData();
                if (delta < 0 && cd.clickrScore + delta < 0 && params.allowNegative !== true) {
                    return { applied: false, insufficient: true, credits: cd.clickrScore };
                }
                cd.clickrScore = Math.max(0, cd.clickrScore + delta);
                if (delta > 0) cd.clickrScoreTotal += delta;
                await saveClickrData(cd, true);
                return { applied: true, insufficient: false, credits: cd.clickrScore, totalCredits: cd.clickrScoreTotal };
            });
            await reply(true, _adj);
            return;
        }
        if (method === "notifyBanner") {
            const cid = String(params.contactId || PROTAGONIST_ID);
            const label = String(params.label || "Alert");
            await setNewMessageNotice(cid, label);
            if (params.playSound !== false)
                phoneCue("notify");
            await reply(true, { notified: true });
            return;
        }
        if (method === "playCue") {
            const cue = String(params.cue || "notify") as any;
            phoneCue(cue);
            await reply(true, { played: true });
            return;
        }
        if (method === "logTokens") {
            const rawText = String(params.text || "");
            const model = String(params.model || "glm-4-6");
            const source = String(params.source || "ExtApp");
            if (rawText)
                await appendOutputTokenUsage(rawText, model, source);
            await reply(true, { logged: true });
            return;
        }
        if (method === "getRecentThreadMessages") {
            const st = await getChatState();
            const contactId = String(params.contactId || "");
            const contact = st.contacts.find(c => c.lorebookId === contactId);
            if (!contact) {
                await reply(true, { messages: [] });
                return;
            }
            const tid = getThreadId(st.currentPersonaId, contact.lorebookId, !!contact.isGroup);
            const maxCount = Math.max(1, Math.min(50, Math.trunc(Number(params.limit) || 12)));
            const msgs = ((st.threads[tid] || []) as ChatMessage[]).slice(-maxCount);
            const out = [];
            for (const msg of msgs) {
                out.push({
                    id: msg.id,
                    senderId: msg.senderId,
                    senderName: msg.senderId === SYSTEM_ID ? "System" : await resolveDisplayName(msg.senderId),
                    text: getActiveMsgText(msg),
                    timestamp: msg.timestamp || 0,
                    ...(msg.callId ? { callId: msg.callId } : {}),
                    ...(msg.call ? { call: msg.call } : {})
                });
            }
            await reply(true, { threadId: tid, messages: out });
            return;
        }
        // 9.1.12 (API 1.14): texting, a voice call or in person. An app asks this after host:ready.
        if (method === "getChatChannel") {
            const now = await chatChannelForApp(String(params.contactId || ""));
            if (now) await reply(true, now); else await reply(false, undefined, "Unknown contact");
            return;
        }
        // 9.1.6: lets an app record a talk that happened in the app (a Mapr invite and its answer)
        // in the private thread, so the chat and its replies know about it. No AI reply follows.
        // 9.1.7: the live stream bus (stream-bus.ts).
        if (method === "syncStreamToLocationChat") {
            await reply(true, await syncStreamToLocationChat(fromScriptId, params));
            return;
        }
        if (method === "removeSyncedThreadMessages") {
            await reply(true, await removeSyncedThreadMessages(params));
            return;
        }
        if (method === "getStreamPresence") {
            await reply(true, await streamPresenceFor(String(params.streamerId || "").trim(), sanitizeExtAppId(params.appId || data.appId) || extAppIdForScript(fromScriptId) || "streamr"));
            return;
        }
        if (method === "appendThreadMessages") {
            const st = await getChatState();
            const contactId = String(params.contactId || "");
            const contact = st.contacts.find(c => c.lorebookId === contactId && !c.isGroup);
            const list = Array.isArray(params.messages) ? params.messages.slice(0, 6) : [];
            if (!contact || !list.length) { await reply(false, undefined, "Unknown contact or no messages"); return; }
            // 9.1.12 (API 1.17): locationChat puts the lines into the Location Chat while the character
            // is in it with the player. In each other case they go to the private thread, as before.
            const target = params.locationChat === true && await canAppUseLocationChat(fromScriptId, params, contact.lorebookId) ? LOCATION_CHAT_ID : contact.lorebookId;
            let added = 0;
            for (const m of list) {
                const text = String(m?.text || "").trim().slice(0, 1000);
                if (!text) continue;
                const sender = m?.from === "persona" ? st.currentPersonaId : contact.lorebookId;
                await insertMessageAs(target, sender, text);
                added++;
            }
            // 9.1.12 (API 1.16): triggerReply asks the character for a reply after the
            // lines, and replyNote is a note for that one reply only (generateChatReply's
            // transientInstruction). Planr uses it for the player's answer to a plan. No
            // reply starts while another one runs, and an adultOnly app needs the same
            // adult gate as sendThreadRoleplay.
            let triggered = false;
            if (params.triggerReply === true && added > 0 && !isGeneratingChat) {
                const appId = sanitizeExtAppId(params.appId || data.appId) || extAppIdForScript(fromScriptId);
                const manifest = appId ? _externalApps.get(appId) : null;
                let allowed = true;
                if (manifest?.adultOnly === true && target !== LOCATION_CHAT_ID) {
                    const threadId = getThreadId(st.currentPersonaId, contact.lorebookId, false);
                    allowed = (await readAdultContentEnabled()) && (await isExternalChatAllAdult(contact.lorebookId, threadId, [contact.lorebookId], st.currentPersonaId));
                }
                if (allowed) {
                    const note = String(params.replyNote || "").replace(/[\[\]]/g, "").trim().slice(0, 600);
                    void generateChatReply(target, null, false, false, undefined, undefined, note ? `[ ${note} ]` : undefined);
                    triggered = true;
                }
            }
            await reply(true, { added, triggered, contactId: target });
            return;
        }
        if (method === "sendThreadRoleplay") {
            const st = await getChatState();
            const contactId = String(params.contactId || "").trim();
            const contact = st.contacts.find(c => c.lorebookId === contactId);
            const text = String(params.text || "").trim().slice(0, 1000);
            const triggerReply = params.triggerReply !== false;
            if (!contact || !text) { await reply(false, undefined, "Unknown contact or empty message"); return; }
            const appId = extAppIdForScript(fromScriptId) || sanitizeExtAppId(params.appId);
            const manifest = appId ? _externalApps.get(appId) : null;
            const threadId = getThreadId(st.currentPersonaId, contact.lorebookId, !!contact.isGroup);
            const members = contact.isGroup ? (Array.isArray(contact.memberIds) ? contact.memberIds : []) : [contact.lorebookId];
            if (manifest?.adultOnly === true) {
                if (!(await readAdultContentEnabled()) || !(await isExternalChatAllAdult(contact.lorebookId, threadId, members, st.currentPersonaId))) {
                    await reply(false, undefined, "Adult content blocked for this chat");
                    return;
                }
            }
            if (triggerReply && isGeneratingChat) {
                await reply(false, undefined, "A reply is already generating");
                return;
            }
            const source = String(params.source || manifest?.label || "Narration").trim().slice(0, 40) || "Narration";
            const msgId = await insertBlurbMessage(contact.lorebookId, text, source, true, false, false);
            if (!msgId) { await reply(false, undefined, "Failed to insert roleplay message"); return; }
            if (triggerReply) {
                void generateChatReply(contact.lorebookId, null);
            }
            await reply(true, { msgId, triggered: triggerReply });
            return;
        }
        if (method === "upsertImageRequest") {
            const msgId = String(params.msgId || `ext-img-${Date.now()}`);
            const prompt = String(params.prompt || "").trim();
            const aspect = (params.aspect === "S" || params.aspect === "H") ? params.aspect : "V";
            const forceNewSeed = params.forceNewSeed === true;
            if (!prompt) {
                await reply(false, undefined, "Missing prompt");
                return;
            }
            const st = await getChatState();
            const senderContactId = typeof params.senderContactId === "string" ? params.senderContactId.trim() : "";
            const senderContact = senderContactId ? (st.contacts.find(c => c.lorebookId === senderContactId) || null) : null;
            const validCats: ImageRequestCategory[] = ["messenger", "scrollr", "bloomr", "lustron", "various"];
            const sourceApp: ImageRequestCategory = validCats.includes(params.sourceApp) ? params.sourceApp : "various";
            // 9.1.6: the calling app's own id for the Hook A/D switches. The photo is still stored
            // under sourceApp ("various" for an external app).
            let hookAppId = "";
            for (const m of _externalApps.values()) {
                if (m.ownerScriptId === fromScriptId) { hookAppId = m.appId; break; }
            }
            if (!hookAppId) hookAppId = sanitizeExtAppId(params.appId) || "";
            if (!hookAppId && typeof params.sourceApp === "string" && !validCats.includes(params.sourceApp)) {
                hookAppId = sanitizeExtAppId(params.sourceApp) || "";
            }
            const fallbackCharName = typeof params.fallbackCharName === "string" && params.fallbackCharName.trim() ? params.fallbackCharName.trim() : undefined;
            const preciseReferenceContactIds = Array.isArray(params.preciseReferenceContactIds) ? params.preciseReferenceContactIds.map((x: any) => String(x || "").trim()).filter(Boolean) : undefined;
            if (Array.isArray(params.purgeIds) && params.purgeIds.length > 0) {
                const toPurge = params.purgeIds.map((x: any) => String(x || "").trim()).filter((id: string) => !!id && id !== msgId);
                if (toPurge.length > 0) {
                    const purgeFilter: BridgeImagePurgeFilter = {
                        sourceApp: typeof params.sourceApp === "string" && params.sourceApp.trim() ? params.sourceApp.trim() : "external",
                        deleteFromBridge: params.deleteFromBridge === true
                    };
                    if (Array.isArray(params.includeSources)) purgeFilter.includeSources = params.includeSources;
                    if (Array.isArray(params.excludeSources)) purgeFilter.excludeSources = params.excludeSources;
                    await purgeImageRequestIds(toPurge, purgeFilter);
                }
            }
            const req = await upsertImgRequest(msgId, prompt, aspect, forceNewSeed, false, senderContact, {
                sourceApp,
                ...(hookAppId ? { hookAppId } : {}),
                ...(fallbackCharName ? { fallbackCharName } : {}),
                ...(preciseReferenceContactIds ? { preciseReferenceContactIds } : {}),
                ...(params.skipLocation === true ? { skipLocation: true } : {})
            });
            const metaExtras = await imageRequestMetaExtras(req);
            await reply(true, { msgId, request: req, metaExtras });
            return;
        }
        if (method === "deleteImageRequests") {
            const ids = Array.isArray(params.ids) ? params.ids.map((x: any) => String(x || "").trim()).filter(Boolean) : [];
            const purgeFilter: BridgeImagePurgeFilter = {
                sourceApp: typeof params.sourceApp === "string" && params.sourceApp.trim() ? params.sourceApp.trim() : "external",
                deleteFromBridge: params.deleteFromBridge === true
            };
            if (Array.isArray(params.includeSources)) purgeFilter.includeSources = params.includeSources;
            if (Array.isArray(params.excludeSources)) purgeFilter.excludeSources = params.excludeSources;
            const deleted = ids.length > 0 ? await purgeImageRequestIds(ids, purgeFilter) : 0;
            await reply(true, { deleted });
            return;
        }
        if (method === "ensureContact") {
            const lorebookId = String(params.lorebookId || "").trim();
            if (!lorebookId || lorebookId === SYSTEM_ID) {
                await reply(false, undefined, "Missing lorebookId");
                return;
            }
            const st = await getChatState();
            let c = st.contacts.find(x => x.lorebookId === lorebookId) || null;
            let changed = false;
            if (c) {
                if (params.addToContacts !== false && c.inContacts === false) {
                    c.inContacts = true;
                    changed = true;
                }
            }
            else if (lorebookId !== PROTAGONIST_ID) {
                c = await ensureContactFromBloomr(st, lorebookId);
                if (c) {
                    // 9.1.11: an app that asks only for the record does not put them in the list.
                    if (params.addToContacts === false)
                        c.inContacts = false;
                    changed = true;
                }
            }
            if (changed) {
                await saveChatState(st);
            }
            await reply(true, {
                ensured: !!c,
                contactId: lorebookId,
                displayName: await resolveDisplayName(lorebookId),
                inContacts: c ? c.inContacts !== false : false
            });
            return;
        }
        if (method === "getHexState") {
            const contactId = String(params.contactId || "").trim();
            if (!contactId) {
                await reply(false, undefined, "Missing contactId");
                return;
            }
            const hx = await getHex(contactId);
            const active = hexIsActive(hx);
            const name = await resolveDisplayName(contactId);
            const readout = active ? hexReadout(hx) : "";
            const looks = hexLookTags(hx);
            let instruction = await hexInstructionFor(contactId, name, params.consume === true);
            let triggeredRules: string[] = [];
            const triggerText = typeof params.triggerText === "string" ? params.triggerText.trim() : "";
            if (active && triggerText) {
                const st = await getChatState();
                const casterId = hx.casterId || st.currentPersonaId;
                const me = await resolveDisplayName(casterId);
                const rules = hexRuleLines(hx).map(r => r.replace(/\{(?:me|caster)\}/gi, me));
                triggeredRules = hexTriggeredRules(rules, triggerText);
                if (triggeredRules.length > 0) {
                    const trigLine = `TRIGGERED RIGHT NOW by ${me}'s live stream chat message: ${triggeredRules.join(" / ")}. This rule takes effect in this very moment on camera.`;
                    instruction = instruction ? `${instruction}\n[ ${trigLine} ]` : `[ ${trigLine} ]`;
                }
            }
            await reply(true, {
                active,
                dials: active ? { ...(hx.dials || {}) } : {},
                readout,
                looks,
                looksNoRef: hx.looksNoRef === true,
                awareness: hx.awareness,
                othersNotice: hx.othersNotice === true,
                left: hx.left,
                casterId: hx.casterId,
                triggeredRules,
                instruction
            });
            return;
        }
        if (method === "openHexModal") {
            const contactId = String(params.contactId || "").trim();
            if (!contactId || contactId === PROTAGONIST_ID || contactId === SYSTEM_ID) {
                await reply(false, undefined, "Invalid contactId for Hex");
                return;
            }
            const st = await getChatState();
            let c = st.contacts.find(x => x.lorebookId === contactId) || null;
            if (c && c.inContacts === false) {
                c.inContacts = true;
                await saveChatState(st);
            }
            else if (!c) {
                c = await ensureContactFromBloomr(st, contactId);
                if (c)
                    await saveChatState(st);
            }
            if (!c) {
                await reply(false, undefined, "Character not found");
                return;
            }
            void openHexModal(contactId);
            await reply(true, { opened: true });
            return;
        }
        if (method === "getImageRequestsMeta") {
            const defaultModel = (await resolveImageModel(null)).model;
            const categorized = await getImageRequestsByCategory();
            const category = typeof params.category === "string" ? params.category : "";
            const ids = Array.isArray(params.ids) ? params.ids.map((x: any) => String(x || "").trim()).filter(Boolean) : null;
            const sourceMap: Record<string, any> = (category && category in categorized)
                ? (categorized as any)[category] || {}
                : await getImageRequests() || {};
            const out: Record<string, any> = {};
            const keys = ids || Object.keys(sourceMap);
            for (const id of keys) {
                const r = sourceMap[id];
                if (!r)
                    continue;
                let extras: Record<string, any> = {};
                try {
                    extras = await imageRequestMetaExtras(r);
                }
                catch { }
                out[id] = { ...r, ...extras };
            }
            await reply(true, { requests: out, defaultModel });
            return;
        }
        if (method === "getLorebookEntries") {
            const rawEntries = params.useCharacterSheets !== false ? await loreEntriesForContext() : await getLorebookEntriesBrief();
            const includePictures = params.includePictures === true;
            // 9.1.9: each entry also carries its lorebook category (id, name and entry
            // header), so an app such as Mapr can treat a whole category as places.
            const catById: Record<string, any> = {};
            try { for (const c of (await getLorebookCategoriesBrief()) || []) if (c && c.id) catById[String(c.id)] = c; } catch { }
            const entries = (rawEntries || [])
                .filter((e: any) => includePictures || e?.displayName !== NPD_PICS)
                .map((e: any) => ({
                    id: String(e?.id || ""),
                    displayName: String(e?.displayName || ""),
                    text: String(e?.text || ""),
                    keys: Array.isArray(e?.keys) ? [...e.keys] : [],
                    category: String(e?.category || ""),
                    categoryName: String(catById[String(e?.category || "")]?.name || ""),
                    categoryHeader: String(catById[String(e?.category || "")]?.settings?.entryHeader || ""),
                    enabled: e?.enabled !== false,
                    alwaysOn: e?.alwaysOn === true || e?.forceActivation === true || e?.insertionSettings?.alwaysOn === true
                }));
            await reply(true, { entries });
            return;
        }
        if (method === "getBloomrState") {
            const st = await getChatState();
            const prefs = await getPrefs();
            const profiles = await getBloomrData();
            const myProfiles = await getBloomrMyProfiles();
            // 9.1.6: profiles store no age. Send the known one.
            const _bsSources = await loadAdultCheckSources();
            for (const id of Object.keys(profiles)) {
                const a = await getContactKnownAge(id, _bsSources);
                profiles[id] = { ...profiles[id], ...(a ? { age: a } : {}) };
            }
            const adultContentEnabled = (await getConfigValue("enable_adult_content")) === true;
            const defaultImageModel = (await resolveImageModel(null)).model;
            await reply(true, {
                profiles,
                myProfiles,
                bloomrLanguage: String(prefs.bloomrLanguage || "").trim(),
                socialEditMode: (prefs as any).socialEditMode === true,
                adultContentEnabled,
                defaultImageModel,
                currentPersonaId: st.currentPersonaId,
                currentPersonaName: await resolveDisplayName(st.currentPersonaId)
            });
            return;
        }
        if (method === "saveBloomrData") {
            const profiles = (params.profiles && typeof params.profiles === "object" && !Array.isArray(params.profiles)) ? params.profiles : {};
            await saveBloomrData(profiles);
            if (params.pruneOrphans === true) {
                try {
                    await pruneOrphanImageRequests();
                }
                catch { }
            }
            await reply(true, { saved: true, count: Object.keys(profiles).length });
            return;
        }
        if (method === "saveBloomrMyProfiles") {
            const myProfiles = (params.myProfiles && typeof params.myProfiles === "object" && !Array.isArray(params.myProfiles)) ? params.myProfiles : {};
            await guardedStoryStorageSet(STORAGE_KEY_BLOOMR_MINE, myProfiles);
            await reply(true, { saved: true });
            return;
        }
        if (method === "setBloomrLanguage") {
            const language = String(params.language || "").trim();
            const prefs = await getPrefs();
            await savePrefs({ ...prefs, bloomrLanguage: language });
            await reply(true, { saved: true, language });
            return;
        }
        if (method === "bloomrAdoreProfile") {
            const contactId = String(params.contactId || "").trim();
            if (contactId) {
                await handleBloomrHeartAdoration(contactId);
                if (params.triggerReply === true) {
                    await generateChatReply(contactId, null, false, false, undefined, async (cid) => { await setNewMessageNotice(cid); });
                }
            }
            await reply(true, { adored: true });
            return;
        }
        if (method === "bloomrOpenChat") {
            const contactId = String(params.contactId || "").trim();
            const mailState = await getChatState();
            if (!contactId || contactId === mailState.currentPersonaId || contactId === PROTAGONIST_ID) {
                api.v1.ui.toast("That's you.", { type: "info" });
                await reply(true, { opened: false, isSelf: true });
                return;
            }
            const mailContact = mailState.contacts.find(c => c.lorebookId === contactId);
            if (mailContact && (mailContact as any).inContacts === false) {
                (mailContact as any).inContacts = true;
                await saveChatState(mailState);
            }
            if (!mailContact) {
                const allEnts = await api.v1.lorebook.entries();
                const ent = allEnts.find(e => e.id === contactId);
                if (ent) {
                    await ensureContactFromBloomr(mailState, contactId);
                    const mailTid = getThreadId(mailState.currentPersonaId, contactId, false);
                    const mailTr = ensureThreadRealismDefaults(mailState, mailTid);
                    mailTr.realismEnabled = true;
                    await saveChatState(mailState);
                }
            }
            await renderChatWindow(contactId, false);
            await reply(true, { opened: true });
            return;
        }
        if (method === "generateScrollrDatePost") {
            const lorebookId = String(params.lorebookId || "").trim();
            const rawMatch = Array.isArray(params.match) ? params.match : [];
            if (!lorebookId || rawMatch.length < 3) {
                await reply(false, undefined, "Invalid match parameters");
                return;
            }
            const matchTuple: [
                string,
                number | null,
                number
            ] = [String(rawMatch[0] || ""), rawMatch[1] == null ? null : Number(rawMatch[1]) || 25, Number(rawMatch[2]) === 0 ? 0 : Number(rawMatch[2]) === 2 ? 2 : 1];
            const partnerId = typeof params.partnerLorebookId === "string" ? params.partnerLorebookId : undefined;
            const ok = await generateScrollrDatePostFromBloomrMatch(lorebookId, matchTuple, partnerId);
            await reply(true, { ok });
            return;
        }
        if (method === "triggerBackgroundActivity") {
            const factor = Math.max(1, Math.min(10, Number(params.probabilityFactor) || 2));
            triggerBackgroundScrollrActivity(factor).catch(() => { });
            await reply(true, { triggered: true });
            return;
        }
        if (method === "getEffectiveOutfit" || method === "resolveEffectiveOutfit") {
            const characterId = String(params.characterId || "").trim();
            if (!characterId) {
                await reply(false, undefined, "Missing characterId");
                return;
            }
            const resolved = await resolveEffectiveOutfit(characterId, {
                appId: typeof params.appId === "string" ? params.appId : "external",
                allowIntimate: params.allowIntimate === true,
                localOverride: typeof params.localOverride === "string" ? params.localOverride : null,
                ignoreProviders: params.ignoreProviders === true,
                allowLiveQuery: params.allowLiveQuery === true,
                baseSheetOutfit: typeof params.baseSheetOutfit === "string" ? params.baseSheetOutfit : "",
                ensureFullCoverage: params.ensureFullCoverage === true
            });
            await reply(true, resolved);
            return;
        }
        if (method === "validateOutfitSlots") {
            const rawTags = Array.isArray(params.tags) ? params.tags : String(params.tags || "");
            await reply(true, validateOutfitSlotCoverage(rawTags));
            return;
        }
        if (method === "ensureOutfitSlotCoverage") {
            const rawTags = Array.isArray(params.tags) ? params.tags.join(", ") : String(params.tags || "");
            const filled = await fillMissingOutfitSlots(rawTags, {
                characterId: typeof params.characterId === "string" ? params.characterId : undefined,
                characterName: typeof params.characterName === "string" ? params.characterName : undefined,
                loreText: typeof params.loreText === "string" ? params.loreText : undefined,
                sheetFields: params.sheetFields && typeof params.sheetFields === "object" ? params.sheetFields : undefined,
                styleHint: typeof params.styleHint === "string" ? params.styleHint : undefined,
                allowUndressed: params.allowUndressed !== false,
                maxTags: typeof params.maxTags === "number" ? params.maxTags : undefined,
                logSource: typeof params.logSource === "string" ? params.logSource : "ExtApp Outfit"
            });
            await reply(true, filled);
            return;
        }
        if (method === "registerOutfitProvider") {
            const rec = await registerOutfitProvider(fromScriptId, params);
            await reply(!!rec, rec || undefined, rec ? undefined : "Invalid provider registration");
            return;
        }
        if (method === "pushOutfitSnapshot") {
            const snap = await upsertOutfitSnapshot(fromScriptId, params);
            await reply(!!snap, snap || undefined, snap ? undefined : "Invalid outfit snapshot");
            return;
        }
        if (method === "clearOutfitSnapshot") {
            const res = await clearOutfitSnapshot(fromScriptId, params);
            await reply(res.ok, res);
            return;
        }
        if (method === "removeOutfitItem" || method === "unequipOutfitItem") {
            // 9.1.5: same relay as the naiphone:outfit:removeItem message; the RPC reply carries the ack.
            const res = await requestOutfitItemRemoval(params, "");
            await reply(res.ok, res, res.ok ? undefined : (res.error || "Nothing was removed"));
            return;
        }
        if (method === "addOutfitItem" || method === "discardOutfitItem" || method === "wearOutfit" || method === "releaseOutfit") {
            // 9.1.5: same relay as the addItem / discardItem / wearOutfit / releaseOutfit messages.
            const kind: OutfitItemChangeKind = method === "addOutfitItem" ? "add" : method === "discardOutfitItem" ? "discard" : method === "wearOutfit" ? "wear" : "release";
            const res = await requestOutfitItemChange(kind, params, "");
            await reply(res.ok, res, res.ok ? undefined : (res.error || "Nothing changed"));
            return;
        }
        if (method === "getWardrobe") {
            const w = await getWardrobe(String(params.characterId || "").trim());
            await reply(true, w);
            return;
        }
        if (method === "getOutfitStack") {
            const characterId = String(params.characterId || "").trim();
            if (!characterId) {
                await reply(false, undefined, "Missing characterId");
                return;
            }
            const stack = await getOutfitStack(characterId, {
                appId: typeof params.appId === "string" ? params.appId : "external",
                allowIntimate: params.allowIntimate === true,
                ignoreProviders: params.ignoreProviders === true,
                allowLiveQuery: params.allowLiveQuery === true,
                baseSheetOutfit: typeof params.baseSheetOutfit === "string" ? params.baseSheetOutfit : ""
            });
            await reply(true, stack);
            return;
        }
        if (method === "getEffectiveLocation" || method === "resolveEffectiveLocation") {
            const characterId = String(params.characterId || "*").trim();
            const resolved = await resolveEffectiveLocation(characterId, {
                // 9.1.6: the API still returns the "*" place as before.
                allowPerCharWildcard: true,
                appId: typeof params.appId === "string" ? params.appId : "external",
                localOverride: typeof params.localOverride === "string" ? params.localOverride : null,
                ignoreProviders: params.ignoreProviders === true,
                allowLiveQuery: params.allowLiveQuery === true,
                baseLocation: typeof params.baseLocation === "string" ? params.baseLocation : ""
            });
            await reply(true, resolved);
            return;
        }
        if (method === "registerLocationProvider") {
            const rec = await registerLocationProvider(fromScriptId, params);
            await reply(!!rec, rec || undefined, rec ? undefined : "Invalid location provider registration");
            return;
        }
        if (method === "pushLocationSnapshot") {
            const snap = await upsertLocationSnapshot(fromScriptId, params);
            await reply(!!snap, snap || undefined, snap ? undefined : "Invalid location snapshot");
            return;
        }
        if (method === "clearLocationSnapshot") {
            const res = await clearLocationSnapshot(fromScriptId, params);
            await reply(res.ok, res);
            return;
        }
        if (method === "getRelationships") {
            await reply(true, { relationships: await getRelationships() });
            return;
        }
        if (method === "getThreadSummaries") {
            const st = await getChatState();
            const filterIds = Array.isArray(params.contactIds) && params.contactIds.length > 0
                ? new Set(params.contactIds.map((x: any) => String(x || "").trim()).filter(Boolean))
                : null;
            const summaries: Array<{ threadId: string; contactId: string; msgId: string; text: string; timestamp: number }> = [];
            for (const [tid, msgs] of Object.entries(st.threads || {})) {
                if (!Array.isArray(msgs)) continue;
                const pair = resolveDmThreadParticipantIds(tid, st);
                const cid = pair ? (pair.find(id => id !== st.currentPersonaId && id !== PROTAGONIST_ID) || pair[0] || tid) : tid;
                if (filterIds && !filterIds.has(cid) && !filterIds.has(tid)) continue;
                for (const m of msgs) {
                    const txt = String(m?.text || "");
                    if (!txt.startsWith("[ ❗ Summary:")) continue;
                    summaries.push({
                        threadId: tid,
                        contactId: cid,
                        msgId: String(m?.id || ""),
                        text: txt.slice(0, 2000),
                        timestamp: Number((m as any)?.timestamp) || 0
                    });
                }
            }
            await reply(true, { summaries });
            return;
        }
        if (method === "getClockState") {
            const clockState = await handleClockGetState("", params);
            await reply(!!clockState, clockState || undefined, clockState ? undefined : "Failed to read clock state");
            return;
        }
        if (method === "registerGalleryEntry") {
            const res = await registerExternalGalleryEntry("", params);
            await reply(res.ok, res, res.error);
            return;
        }
        if (method === "unregisterGalleryEntries") {
            const res = await unregisterExternalGalleryEntries("", params);
            await reply(res.ok, res);
            return;
        }
        await reply(false, undefined, `Unknown RPC method: ${method}`);
    }
    catch (err: any) {
        await reply(false, undefined, String(err?.message || err || "RPC error"));
    }
}

