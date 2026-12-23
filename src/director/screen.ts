// ── Director: screen ────────────────────────────────────────────────────────
async function openDirectorModal(contactId: string, peek: boolean = false): Promise<void> {
    await migrateDirectorScenario(contactId);
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    const d = await getDirectorData(contactId);
    // 9.1.11: text that was typed and not saved when a button opened this window again.
    const _kept = _directorDraft && _directorDraft.id === contactId ? _directorDraft : null;
    _directorDraft = null;
    let whisperDraft = _kept ? _kept.whisper : d.whisper;
    let beatsDraft = _kept ? _kept.beats : String((d as any).beats || "");
    let skipCustomDraft = _kept ? _kept.skip : "";
    let goalDraft = _kept ? _kept.goal : String((d as any).goal || "");
    const stanceDraft: Record<string, string> = { ...(_kept ? _kept.stance : (d as any).stance || {}) };
    let secretDraft = d.secret;
    let handle: any = null;
    const close = async () => { try { if (handle) await handle.close(); } catch {} };
    const reopen = async (pk: boolean = peek) => {
        await close();
        _directorDraft = { id: contactId, whisper: whisperDraft, beats: beatsDraft, skip: skipCustomDraft, goal: goalDraft, stance: { ...stanceDraft } };
        await openDirectorModal(contactId, pk);
    };
    const head = (t: string) => api.v1.ui.part.text({ text: t, style: { fontWeight: "700", fontSize: "0.82em", letterSpacing: "0.04em", margin: "10px 0 2px", opacity: "0.85" } });
    const note = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.74em", opacity: "0.7", margin: "0 0 4px" } });
    const btn = (text: string, callback: () => Promise<void>) => api.v1.ui.part.button({ text, style: { width: "100%", margin: "2px 0" }, callback });
    const busy = () => anyGenerationInProgress();

    const content: any[] = [];
    // 9.0 draft 5: each section remembers where it starts, so the Director can
    // open to a page of groups and show one group at a time.
    const _dirMarks: Array<{ name: string; at: number }> = [];
    const _dirMark = (name: string) => { _dirMarks.push({ name, at: content.length }); };

    // ── Hex shortcut
    if (!contact.isGroup) {
        const _hx = await getHex(contactId);
        content.push(btn(hexIsActive(_hx) ? `\ud83d\udd2e Hex: ${await hexReadoutFor(contactId, _hx)}` : `\ud83d\udd2e Hex ${contact.displayName}`, async () => { await close(); await openHexModal(contactId); }));
    } else {
        for (const _mid of (contact.memberIds || [])) {
            if (_mid === state.currentPersonaId) continue;
            const _mc = state.contacts.find(c => c.lorebookId === _mid);
            if (!_mc) continue;
            const _hx = await getHex(_mid);
            content.push(btn(`\ud83d\udd2e Hex ${_mc.displayName}${hexIsActive(_hx) ? ": " + await hexReadoutFor(_mid, _hx) : ""}`, async () => { await close(); await openHexModal(_mid); }));
        }
    }

    // ── Whisper
    _dirMark("WHISPER");
    content.push(head("WHISPER"));
    content.push(note("A private note that shapes the next reply only. It never appears in the chat."));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: whisperDraft,
        placeholder: "e.g. she's about to confess something / he gets defensive here",
        onChange: (v: string) => { whisperDraft = v; },
        style: { width: "100%", minHeight: "60px", resize: "none" }
    }));
    content.push(btn("Whisper, then reply now", async () => {
        if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        if (!whisperDraft.trim()) { api.v1.ui.toast("Write a whisper first.", { type: "info" }); return; }
        await setDirectorData(contactId, { whisper: whisperDraft.trim() });
        await close();
        await generateChatReply(contactId, null);
    }));
    content.push(btn("Whisper, then redo the last message", async () => {
        if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        if (!whisperDraft.trim()) { api.v1.ui.toast("Write a whisper first.", { type: "info" }); return; }
        await setDirectorData(contactId, { whisper: whisperDraft.trim() });
        await close();
        if (!(await directorRedoLast(contactId))) api.v1.ui.toast("Nothing to redo here. The whisper is saved for the next reply.", { type: "info" });
    }));
    content.push(btn("Save for the next reply", async () => {
        await setDirectorData(contactId, { whisper: whisperDraft.trim() });
        api.v1.ui.toast(whisperDraft.trim() ? "Whisper set for the next reply" : "Whisper cleared", { type: "info" });
        await close();
    }));
    if (d.lastWhisper && !d.whisper) {
        content.push(btn("Reuse last whisper", async () => { whisperDraft = d.lastWhisper; await setDirectorData(contactId, { whisper: d.lastWhisper }); await reopen(); }));
    }

    // ── Beats
    const _beatCount = String((d as any).beats || "").split("\n").filter(x => x.trim()).length;
    _dirMark("BEATS");
    content.push(head("BEATS"));
    content.push(note("Things that should happen, one per line. Each reply plays the next one in order, including during auto-chat."));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: beatsDraft,
        placeholder: "she brings up Friday\nhe dodges the question\nshe calls him on it",
        onChange: (v: string) => { beatsDraft = v; },
        style: { width: "100%", minHeight: "70px", resize: "none" }
    }));
    content.push(btn(_beatCount ? `Save beats (${_beatCount} queued)` : "Save beats", async () => {
        await setDirectorData(contactId, { beats: beatsDraft.split("\n").map(x => x.trim()).filter(Boolean).join("\n") } as any);
        api.v1.ui.toast("Beats saved", { type: "info" });
        await reopen();
    }));

    // ── Something happens
    _dirMark("SOMETHING HAPPENS");
    content.push(head("SOMETHING HAPPENS"));
    content.push(note("The next message brings an interruption or surprise that fits the moment."));
    content.push(btn("⚡ Something happens", async () => {
        if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        await close();
        await generateChatReply(contactId, null, false, false, undefined, undefined, DIRECTOR_TWIST_INSTRUCTION);
    }));

    // ── Skip ahead
    _dirMark("SKIP AHEAD");
    content.push(head("SKIP AHEAD"));
    content.push(note("Jumps the chat forward. Older messages are replaced by a summary, so the story can actually move on."));
    content.push(btn(`Jump: ${TIME_SKIP_SPANS[_timeSkipSpanIdx].label}  (tap to change)`, async () => {
        _timeSkipSpanIdx = (_timeSkipSpanIdx + 1) % TIME_SKIP_SPANS.length;
        await reopen();
    }));
    const runSkip = (mode: "passes" | "head" | "custom") => async () => {
        if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        if (mode === "custom" && !skipCustomDraft.trim()) { api.v1.ui.toast("Write what happened first.", { type: "info" }); return; }
        await close();
        api.v1.ui.toast("Skipping ahead\u2026", { type: "info" });
        try {
            await performChatTimeSkip(contactId, _timeSkipSpanIdx, mode, skipCustomDraft);
        } catch (e) {
            api.v1.error("[Director] time skip failed", e);
            api.v1.ui.toast("The skip did not work. Nothing was changed; try again.", { type: "warning" });
        }
    };
    content.push(btn("Skip: time simply passes", runSkip("passes")));
    content.push(btn("Skip: it came to a head", runSkip("head")));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: skipCustomDraft,
        placeholder: "Or say what happened in the gap, in plain words\u2026",
        onChange: (v: string) => { skipCustomDraft = v; },
        style: { width: "100%", minHeight: "50px", resize: "none" }
    }));
    content.push(btn("Skip: what I wrote happened", runSkip("custom")));
    const _lastSkip = await getChatTimeSkip(contactId);
    if (_lastSkip) {
        content.push(note(`Last skip: ${_lastSkip.label || ""}. The model sees a summary of everything before it.`));
        content.push(btn("Show the model the full history again", async () => { const _ss = await getChatState();
            await setChatTimeSkip(contactId, getThreadId(_ss.currentPersonaId, contactId, !!_ss.contacts.find(x => x.lorebookId === contactId)?.isGroup), null);
            await reopen(); }));
    }

    // ── Pacing
    _dirMark("PACING");
    content.push(head("PACING"));
    const _pacingNow = String((d as any).pacing || "");
    content.push(btn(`Pacing: ${DIRECTOR_PACING_LABEL[_pacingNow]}  (tap to change)`, async () => {
        const order = ["", "steady", "push"];
        await setDirectorData(contactId, { pacing: order[(order.indexOf(_pacingNow) + 1) % order.length] } as any);
        await reopen();
    }));
    content.push(btn("\ud83d\udd25 Bring it to a head now", async () => {
        if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        await close();
        await generateChatReply(contactId, null, false, false, undefined, undefined, DIRECTOR_CLIMAX_INSTRUCTION);
    }));

    // ── Premise (lives in the Context Menu since 8.27.1)
    _dirMark("PREMISE");
    content.push(head("PREMISE"));
    content.push(note("Premise cards moved to the Context Menu, with the rest of this chat's standing setup."));
    content.push(btn("Open Context Menu", async () => { await close(); await openThisChat(contactId, "situation"); }));

    // ── Listen in
    if (isEavesdropThread(contact)) {
        _dirMark("LET THEM TALK");
        content.push(head("LET THEM TALK"));
        content.push(note("They text each other; you only watch. A whisper or scenario above steers where it goes."));
        const run = (n: number) => async () => {
            if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
            if (whisperDraft.trim()) await setDirectorData(contactId, { whisper: whisperDraft.trim() });
            await close();
            await eavesdropAdvance(contactId, n);
            await redrawChatIfOpen(contactId);
        };
        content.push(btn("Next message", run(1)));
        content.push(btn("Next 3 messages", run(3)));
        content.push(btn("Next 6 messages", run(6)));

        const dx = d as any;
        const _members = ((contact.memberIds || []) as string[]).slice(0, 2);
        const _names: Record<string, string> = {};
        for (const mid of _members) _names[mid] = (state.contacts.find(c => c.lorebookId === mid) || {} as any).displayName || "Them";
        _dirMark("THIS CONVERSATION");
        content.push(head("THIS CONVERSATION"));
        content.push(note("Standing direction for this thread. It applies to every message until you change it."));
        content.push(api.v1.ui.part.multilineTextInput({
            initialValue: goalDraft,
            placeholder: "Where it is heading, e.g. they end up planning to confront me together",
            onChange: (v: string) => { goalDraft = v; },
            style: { width: "100%", minHeight: "50px", resize: "none" }
        }));
        for (const mid of _members) {
            content.push(api.v1.ui.part.textInput({
                initialValue: String(stanceDraft[mid] || ""),
                placeholder: `What ${_names[mid]} wants here (optional)`,
                onChange: (v: string) => { stanceDraft[mid] = v; },
                style: { width: "100%", margin: "2px 0" }
            }));
        }
        content.push(btn("Save direction", async () => {
            const cleaned: Record<string, string> = {};
            for (const mid of _members) if (String(stanceDraft[mid] || "").trim()) cleaned[mid] = String(stanceDraft[mid]).trim();
            await setDirectorData(contactId, { goal: goalDraft.trim(), stance: cleaned } as any);
            api.v1.ui.toast("Direction saved", { type: "info" });
            await reopen();
        }));
        content.push(btn(`Their secret agendas: ${dx.guardSecrets ? "kept out of this chat" : "they can talk about them here"}`, async () => {
            await setDirectorData(contactId, { guardSecrets: !dx.guardSecrets } as any);
            await reopen();
        }));
        content.push(btn(`Afterwards: ${dx.noCarry ? "stays between them" : "colours their chats with me"}`, async () => {
            await setDirectorData(contactId, { noCarry: !dx.noCarry } as any);
            await reopen();
        }));
        for (const mid of _members) {
            const other = _names[_members.find(x => x !== mid) || ""] || "someone";
            content.push(btn(`Have ${_names[mid]} text me after this`, async () => {
                if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
                const digest = await eavesdropThreadDigest(contactId, 8);
                await close();
                await renderChatWindow(mid, false);
                await generateChatReply(mid, null, false, false, undefined, undefined,
                    `[ ${_names[mid]} texts first, right after this private exchange with ${other}, which the other person has NOT seen:\n${digest.slice(0, 1000)}\n${_names[mid]} is prompted by it. Depending on who they are they may hint at it, probe, cover for it, lie, or let something slip. They do not paste or summarise the exchange. ]`);
            }));
        }
    } else if (!contact.isGroup) {
        _dirMark("LISTEN IN");
        content.push(head("LISTEN IN"));
        content.push(note(`Open a private thread between ${contact.displayName} and someone else. You are not in it.`));
        // Every contact, in its own scrolling picker. The inline list used to
        // stop at twelve, which silently hid the rest in a long contact list.
        const others = state.contacts
            .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== contactId
                && c.lorebookId !== state.currentPersonaId && c.lorebookId !== PROTAGONIST_ID)
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
        if (!others.length) {
            content.push(note("Add another contact first."));
        } else {
            content.push(btn(`Choose who ${contact.displayName} texts\u2026 (${others.length})`, async () => {
                let pickHandle: any = null;
                const existingWith = new Set<string>();
                for (const t of state.contacts) {
                    if (isEavesdropThread(t) && (t.memberIds || []).indexOf(contactId) !== -1) {
                        for (const m of (t.memberIds || [])) if (m !== contactId) existingWith.add(m);
                    }
                }
                pickHandle = await navModalOpen({
                    title: `${contact.displayName} texts\u2026`,
                    size: "small",
                    content: [
                        api.v1.ui.part.text({ text: "\u2713 marks a thread that already exists.", style: { fontSize: "0.76em", opacity: "0.7", margin: "0 0 6px" } }),
                        ...others.map(o => api.v1.ui.part.button({
                            text: (existingWith.has(o.lorebookId) ? "\u2713 " : "") + o.displayName,
                            style: { width: "100%", margin: "1px 0" },
                            callback: async () => {
                                if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
                                const tid = await openOrCreateEavesdropThread(contactId, o.lorebookId);
                                try { await pickHandle?.close(); } catch {}
                                await close();
                                const st = await getChatState();
                                if (!(st.threads[tid] || []).length) await eavesdropAdvance(tid, 2);
                                await renderChatWindow(tid, false);
                            }
                        }))
                    ]
                });
            }));
        }

        // ── Play as
        if (contactId !== state.currentPersonaId) {
            _dirMark("PLAY AS");
            content.push(head("PLAY AS"));
            content.push(note(`Take over ${contact.displayName}'s phone: you text as them from now on. Switch back from the persona menu.`));
            content.push(btn(`Play as ${contact.displayName}`, async () => {
                await endAllOpenCalls("persona");   // 9.1.12
                const st = await getChatState();
                const prev = st.currentPersonaId;
                st.currentPersonaId = contactId;
                if (prev !== contactId) await clearRecentChatsOnPersonaChange();
                migrateLegacyContactRealism(st);
                pruneAllEmptyThreadRealism(st);
                await saveChatState(st);
                if (prev !== contactId) void broadcastPersonaChanged(prev, st);
                void noteAllChannels();
                await close();
                api.v1.ui.toast(`You are now ${contact.displayName}`, { type: "info" });
                await renderChatWindow(null, false);
            }));
        }
    }

    // ── Secret
    if (!contact.isGroup) {
        _dirMark("SECRET AGENDA");
        content.push(head("SECRET AGENDA"));
        if (!d.secret) {
            content.push(note("Give this contact something they want from you and something they are hiding. You will not be shown it unless you peek."));
            content.push(btn("Generate a secret (hidden from me)", async () => {
                if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
                try {
                    api.v1.ui.toast("Writing a secret…", { type: "info" });
                    const sec = await generateContactSecret(contact);
                    if (!sec) throw new Error("empty");
                    await setDirectorData(contactId, { secret: sec });
                    api.v1.ui.toast("They have a secret now.", { type: "info" });
                    await reopen(false);
                } catch (e) { api.v1.ui.toast("Could not write a secret. Try again.", { type: "warning" }); }
            }));
            content.push(btn("Write it myself", async () => { await setDirectorData(contactId, { secret: " " }); await reopen(true); }));
        } else if (!peek) {
            content.push(note("This contact has a hidden agenda. It is steering their replies."));
            content.push(btn("👁 Peek / edit", async () => { await reopen(true); }));
            content.push(btn("New secret (hidden from me)", async () => {
                if (busy()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
                try {
                    const sec = await generateContactSecret(contact);
                    if (!sec) throw new Error("empty");
                    await setDirectorData(contactId, { secret: sec });
                    api.v1.ui.toast("New secret set.", { type: "info" });
                } catch (e) { api.v1.ui.toast("Could not write a secret. Try again.", { type: "warning" }); }
            }));
            content.push(btn("Remove secret", async () => { await setDirectorData(contactId, { secret: "" }); await reopen(false); }));
        } else {
            content.push(api.v1.ui.part.multilineTextInput({
                initialValue: d.secret.trim(),
                placeholder: "Wants: …\nHiding: …",
                onChange: (v: string) => { secretDraft = v; },
                style: { width: "100%", minHeight: "70px", resize: "none" }
            }));
            content.push(btn("Save secret", async () => { await setDirectorData(contactId, { secret: secretDraft.trim() }); await reopen(false); }));
            content.push(btn("Hide again", async () => { if (!d.secret.trim()) await setDirectorData(contactId, { secret: "" }); await reopen(false); }));
        }
    }

    const _dirGroupOf: Record<string, string> = {
        "WHISPER": "steer", "SOMETHING HAPPENS": "steer",
        "BEATS": "plan", "PACING": "plan", "THIS CONVERSATION": "plan",
        "SKIP AHEAD": "time",
        "LET THEM TALK": "people", "LISTEN IN": "people", "PLAY AS": "people", "SECRET AGENDA": "people"
        // PREMISE: premises live in This chat \u203a Situation now.
    };
    const _firstMark = _dirMarks.length ? _dirMarks[0].at : content.length;
    let _shown: any[];
    if (_directorGroup) {
        _shown = [];
        _dirMarks.forEach((m, i) => {
            const end = i + 1 < _dirMarks.length ? _dirMarks[i + 1].at : content.length;
            if (_dirGroupOf[m.name] === _directorGroup) _shown.push(...content.slice(m.at, end));
        });
    } else {
        const _has = (g: string) => _dirMarks.some(m => _dirGroupOf[m.name] === g);
        const _go = (g: string) => async () => { await close(); _directorGroup = g; await openDirectorModal(contactId, peek); };
        const _row = (icon: string, title: string, line: string, cb: () => Promise<void>) => api.v1.ui.part.button({
            text: `${icon}  ${title}  \u203a\n${line}`,
            style: { width: "100%", padding: "8px 10px", margin: "3px 0", textAlign: "left", whiteSpace: "pre-line", lineHeight: "1.35", fontSize: "0.86em", display: "block" },
            callback: cb
        });
        const _dd: any = d;
        const _beatCount = String(_dd.beats || "").split("\n").filter(x => x.trim()).length;   // 9.1.11: beats is one text, a line each
        const _j = (xs: string[]) => xs.filter(Boolean).join(" \u00b7 ");
        _shown = [
            ...content.slice(0, _firstMark),   // Hex shortcuts
            ...(_has("steer") ? [_row("\u{1F92B}", "Steer the next reply", _j([_dd.whisper ? "whisper waiting" : "", "whisper, something happens"]), _go("steer"))] : []),
            _row("\u2712\uFE0F", "Insert into the chat", "a [context] or {instruction} block", async () => { await close(); await openThisChat(contactId, "inserts"); }),
            await (async () => {
                // 9.0: was the camera icon in the chat header.
                const _ac = await getAppCache();
                const _on = !!(_ac.chat_sim_force_image || {})[contactId];
                const _blocked = (await getPrefs()).enableChatImages === false;
                return _row("\u{1F4F7}", `Photo with the next reply: ${_blocked ? "images are off" : _on ? "on" : "off"}`,
                    _blocked ? "switch images on in Settings \u203a Chats" : "their next reply includes a photo", async () => {
                        if (_blocked) { await close(); await openSettingsSection("chats", () => {}); return; }
                        const c2 = await getAppCache();
                        if (!c2.chat_sim_force_image) c2.chat_sim_force_image = {};
                        c2.chat_sim_force_image[contactId] = !_on;
                        await saveAppCache(c2);
                        await renderChatWindow(contactId, false);
                        await close(); await openDirectorModal(contactId, peek);
                    });
            })(),
            ...(_has("plan") ? [_row("\u{1F5FA}\uFE0F", "Plan ahead", _j([_beatCount ? `${_beatCount} beat${_beatCount === 1 ? "" : "s"} waiting` : "", "beats, pacing, where it is heading"]), _go("plan"))] : []),
            await (async () => {
                const _sa = await getArc("story");
                const _ca = await getArc(contactId);
                const _beat = (a: StoryArc | null) => a && arcIsActive(a) ? (arcCurrentBeat(a) || { text: "all beats done" }).text : "";
                return _row("\u{1F9ED}", "Story arc", _j([_beat(_ca) ? `this chat: ${_beat(_ca)}` : "", _beat(_sa) ? `story: ${_beat(_sa)}` : "", !_beat(_sa) && !_beat(_ca) ? "an ending and the beats on the way" : ""]),
                    async () => { await close(); await openArcPicker(contactId); });
            })(),
            _row("\u{1FAE7}", "Talk to Plix", "out of character: say how this chat feels", async () => { await close(); await openPlix(contactId); }),
            ...(_has("time") ? [_row("\u23ED\uFE0F", "Move time", "skip ahead", _go("time"))] : []),
            ...(_has("people") ? [_row("\u{1F465}", "Other people", _j([_dd.secret ? "secret set" : "", "secret agenda, play as, listen in, let them talk"]), _go("people"))] : []),
            _row("\u{1F4F8}", "Picture and summary", "visualize the scene, summarize the chat", async () => { await close(); await openThisChat(contactId, "generate"); }),
        ];
    }
    const _dirGroupAtOpen = _directorGroup;
    const _dirTitles: Record<string, string> = { steer: "Steer the next reply", plan: "Plan ahead", time: "Move time", people: "Other people" };
    handle = await navModalOpen({ title: _directorGroup ? `Director \u00b7 ${_dirTitles[_directorGroup] || ""}` : "Director", size: "small", content: _shown },
        () => { _directorGroup = _dirGroupAtOpen; return openDirectorModal(contactId, peek); });
}
let _directorGroup: string | null = null;
let _directorDraft: { id: string; whisper: string; beats: string; skip: string; goal: string; stance: Record<string, string> } | null = null;
async function openDirectorHome(contactId: string): Promise<void> { _directorGroup = null; await openDirectorModal(contactId); }


// Story arc or this chat's own arc.
async function openArcPicker(contactId: string): Promise<void> {
    const s = await getChatState();
    const name = (s.contacts.find(c => c.lorebookId === contactId) || {} as any).displayName || "this chat";
    let h: any = null;
    const back = () => openDirectorHome(contactId);
    h = await navModalOpen({
        title: "\u{1F9ED} Story arc", size: "small", content: [
            api.v1.ui.part.text({ text: "The story arc steers every chat (and the story text, if you choose). A chat arc steers only this chat, on top of it.", style: { fontSize: "0.76em", opacity: "0.7", margin: "0 0 6px" } }),
            api.v1.ui.part.button({ text: "Story arc", style: { width: "100%", margin: "2px 0" }, callback: async () => { try { await h?.close(); } catch { } await openStoryArcModal("story", back); } }),
            api.v1.ui.part.button({ text: `Arc for ${name} only`, style: { width: "100%", margin: "2px 0" }, callback: async () => { try { await h?.close(); } catch { } await openStoryArcModal(contactId, back); } })
        ]
    }, back);
}
