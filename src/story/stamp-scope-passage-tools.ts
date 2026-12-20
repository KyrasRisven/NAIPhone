// ── Story: stamp scope & passage tools ──────────────────────────────────────
// Length of a stamp, in the terms Myrmex asked for: a rough character target
// rather than a paragraph count, because "two or three paragraphs" means very
// different things to different models.
const STAMP_LENGTHS: { label: string; rule: string; tokens: number }[] = [
    { label: "Brief",  rule: "Around 300 characters. One tight paragraph.",     tokens: 260 },
    { label: "Medium", rule: "Around 800 characters. Two paragraphs.",          tokens: 480 },
    { label: "Full",   rule: "Around 2000 characters. Three or four paragraphs.", tokens: 900 }
];

// 8.36.0: which messages "Write as prose" covers. It used to be the last 24 at
// most, even for a chat that had never been stamped. A size budget still applies
// so a very long thread cannot crowd the story out of context.
const STAMP_RANGES: { label: string; take: number }[] = [
    { label: "Since last stamp", take: 0 },
    { label: "Last 24 messages", take: 24 },
    { label: "Last 60 messages", take: 60 },
    { label: "Whole chat",       take: -1 }
];
// 9.1.12: the limit follows Context size: half of it, at about 3.2 characters per token.
// The other half stays for the story. 16000 is the lowest limit.
const STAMP_MIN_CHARS = 16000;
async function stampMaxChars(): Promise<number> {
    return Math.max(STAMP_MIN_CHARS, Math.floor((await resolveContextTokenBudget()) * 0.5 * 3.2));
}

async function stampSettings(): Promise<{ tone: number; length: number; range: number; oldest: boolean }> {
    const c = await getAppCache();
    return {
        tone:   typeof c.stamp_tone === "number" ? c.stamp_tone : 0,
        length: typeof c.stamp_length === "number" ? c.stamp_length : 1,
        range:  typeof c.stamp_range === "number" ? c.stamp_range : 0,
        oldest: c.stamp_oldest === true
    };
}

// What the stamp needs to know about the thread, resolved once so the modal,
// the generator and the writer all agree on which messages are in scope.
type StampScope = {
    threadId: string;
    lastId: string;
    count: number;
    rangeNote: string;
    transcript: string;
    protagName: string;
    otherName: string;
    fromOldest: boolean;   // 9.1.12: starts at the oldest message, and the note goes where it ends
    left: number;          // with fromOldest: newer messages that did not fit
};

async function buildStampScope(contactId: string, opts?: { quiet?: boolean; fallbackTake?: number; allowOldest?: boolean }): Promise<StampScope | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;

    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const history = state.threads[threadId] || [];
    if (history.length === 0) { api.v1.ui.toast("Nothing in this thread yet.", { type: "error" }); return null; }

    const marks = await getStampWatermarks();
    const _set = await stampSettings();
    const _rng = STAMP_RANGES[_set.range % STAMP_RANGES.length];
    // Hand-off goes on from the end of the chat, so it never starts at the oldest message.
    const fromOldest = opts?.allowOldest === true && _set.oldest;
    let fresh: ChatMessage[];
    let _usedFallback = false;
    if (_rng.take === 0) fresh = messagesSinceStamp(history, marks[threadId], history.length);
    else if (_rng.take > 0) fresh = history.slice(-_rng.take);
    else fresh = history.slice();
    if (fresh.length === 0) {
        // 9.1.11: Hand-off falls back to recent messages so stamping never deadlocks it.
        if (opts?.fallbackTake && opts.fallbackTake > 0) {
            fresh = history.slice(-opts.fallbackTake);
            _usedFallback = true;
        } else {
            if (!opts?.quiet) api.v1.ui.toast("Nothing new since the last stamp. Change Range to write earlier messages.", { type: "info" });
            return null;
        }
    }
    // Size budget. 9.1.12: it counts the text that is sent. Before, it counted image
    // prompts too, so a chat with many pictures lost its oldest messages.
    const _total = fresh.length;
    const _sizes = fresh.map(m => { const _len = stampMessageText(m).length; return _len > 0 ? _len + 24 : 0; });
    const _fits = countThatFits(_sizes, await stampMaxChars(), fromOldest);
    const _cut = _total - _fits;
    if (_cut > 0) fresh = fromOldest ? fresh.slice(0, _fits) : fresh.slice(_cut);
    const _since = _usedFallback
        ? `from the last ${opts!.fallbackTake} messages`
        : (_rng.take === 0 ? (marks[threadId] ? "since the last stamp" : "in this chat (never stamped)") : `(range: ${_rng.label.toLowerCase()})`);
    // 9.1.12: says how many are left out. "The whole chat" next to a smaller number looked like an old stamp.
    const rangeNote = _cut > 0
        ? `The ${fromOldest ? "oldest" : "newest"} ${fresh.length} of ${_total} messages ${_since}, without the ${fromOldest ? "newest" : "oldest"} ${_cut} (over the size limit)`
        : `${_total} message${_total === 1 ? "" : "s"} ${_since}`;

    return {
        threadId,
        lastId: fresh[fresh.length - 1].id,
        count: fresh.length,
        rangeNote,
        transcript: await buildThreadTranscript(state, fresh),
        protagName: await resolveDisplayName(state.currentPersonaId),
        otherName: contact.isGroup ? contact.displayName : await resolveDisplayName(contactId),
        fromOldest,
        left: fromOldest ? _cut : 0
    };
}

async function _runStoryPassageGeneration(instructionLines: string[], maxTokens: number): Promise<string> {
    const genP = await getEffectiveGenParams();
    const res = await routedGenerateWithStory(
        [{ role: "user", content: instructionLines.filter(Boolean).join("\n") }],
        { ...genP, max_tokens: maxTokens },
        { suppressScriptHooks: 'self' },
        undefined,
        'background'
    );
    await appendOutputTokenUsage((res?.choices?.[0]?.text || ""), genP.model, "Chat");
    let prose = stripThinkBlocks((res && res.choices && res.choices[0] && res.choices[0].text) || "");
    prose = prose.replace(/^\s*\[[^\]]*\]\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
    if (/<\s*\/?\s*think/i.test(prose)) prose = "";
    return prose;
}


async function openStoryPassagePreviewModal(opts: {
    title: string;
    contactId: string;
    scope: StampScope;
    prose: string;
    permReason: string;
    sysMsg: string;
    doneToast: string;
    regenerate: (scope: StampScope) => Promise<string>;
}): Promise<void> {
    let handle: any = null;
    handle = await navModalOpen({
        title: opts.title,
        size: "small",
        content: [
            api.v1.ui.part.column({
                style: { maxHeight: "52vh", overflowY: "auto", width: "100%", margin: "0 0 10px" },
                content: [api.v1.ui.part.text({ text: opts.prose, style: { fontSize: "0.86em", lineHeight: "1.55", whiteSpace: "pre-wrap", margin: "0" } })]
            }),
            api.v1.ui.part.row({
                style: { gap: "6px", width: "100%" },
                content: [
                    api.v1.ui.part.button({ text: "Discard", style: { flex: "1", padding: "8px", fontSize: "0.82em" }, callback: async () => { handle?.close(); } }),
                    api.v1.ui.part.button({
                        text: "\u21bb Again", style: { flex: "1", padding: "8px", fontSize: "0.82em" },
                        callback: async () => {
                            handle?.close();
                            api.v1.ui.toast("Writing another\u2026", { type: "info" });
                            // 9.1.11: when the new one fails, the old one comes back.
                            let next = "";
                            try { next = await opts.regenerate(opts.scope); } catch (e) { api.v1.error("[Passage] again failed", e); }
                            if (!next) api.v1.ui.toast("Nothing usable came back. Your text is unchanged.", { type: "warning" });
                            await openStoryPassagePreviewModal({ ...opts, prose: next || opts.prose });
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Write it in",
                        style: { flex: "1", padding: "8px", fontSize: "0.82em", fontWeight: "bold" },
                        callback: noDoubleTap(async () => {
                            const ok = await api.v1.permissions.request("documentEdit", opts.permReason);
                            if (!ok) { api.v1.ui.toast("Permission denied.", { type: "error" }); return; }
                            handle?.close();
                            await api.v1.document.append("\n\n" + opts.prose);
                            const _thr = (await getChatState()).threads[opts.scope.threadId] || [];
                            const _isLast = _thr.length > 0 && _thr[_thr.length - 1].id === opts.scope.lastId;
                            // 9.1.12: from the oldest messages, the note goes where the passage ends, not to the end of the chat.
                            const _reached = opts.scope.fromOldest && _thr.some(m => m.id === opts.scope.lastId);
                            const _noteId = await insertSystemMessage(opts.contactId, opts.sysMsg, opts.scope.threadId, _reached ? opts.scope.lastId : "");
                            // 9.1.11: the mark is the note itself, or the next stamp tells only about the note.
                            // With newer messages before the note, the old place stays.
                            await setStampWatermark(opts.scope.threadId, ((_isLast || _reached) && _noteId) || opts.scope.lastId);
                            const _left = opts.scope.left;
                            api.v1.ui.toast(_left > 0
                                ? `${opts.doneToast} ${_left} newer message${_left === 1 ? " is" : "s are"} left. Use the range "Since last stamp" to go on from there.`
                                : opts.doneToast, { type: "success" });
                        })
                    })
                ]
            })
        ]
    });
}

async function openStoryPassageConfigModal(opts: {
    contactId: string;
    title: string;
    subtitle: (scope: StampScope) => string;
    showRange: boolean;
    fallbackTake?: number;
    submitLabel: string;
    workingToast: string;
    errLogTag: string;
    errToast: string;
    generate: (scope: StampScope) => Promise<string>;
    openPreview: (contactId: string, scope: StampScope, prose: string) => Promise<void>;
    reopenSelf: (contactId: string) => Promise<void>;
}): Promise<void> {
    const _stCheck = await getChatState();
    const _cCheck = _stCheck.contacts.find(c => c.lorebookId === opts.contactId);
    if (!_cCheck) return;
    const _tidCheck = getThreadId(_stCheck.currentPersonaId, opts.contactId, !!_cCheck.isGroup);
    if (!(_stCheck.threads[_tidCheck] || []).length) { api.v1.ui.toast("Nothing in this thread yet.", { type: "error" }); return; }
    // 9.1.11: keep the modal open when showRange is true so Range remains reachable after stamping.
    const scope = await buildStampScope(opts.contactId, { quiet: opts.showRange, fallbackTake: opts.fallbackTake, allowOldest: opts.showRange });
    if (!scope && !opts.showRange) return;
    let handle: any = null;
    const row = (label: string, value: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        text: `${label}  \u00b7  ${value}`,
        style: { width: "100%", padding: "8px 10px", margin: "0 0 5px", textAlign: "left", fontSize: "0.84em" },
        callback: cb
    });
    const open = async (): Promise<void> => {
        const st = await stampSettings();
        const tone = EPILOGUE_TONES[st.tone % EPILOGUE_TONES.length];
        const len = STAMP_LENGTHS[st.length % STAMP_LENGTHS.length];
        handle = await navModalOpen({
            title: opts.title, size: "small",
            content: [
                api.v1.ui.part.text({ text: scope ? opts.subtitle(scope) : "Nothing new since the last stamp. Tap Range below to write earlier messages.", style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 10px", lineHeight: "1.45" } }),
                ...(opts.showRange ? [row("\u21E4 Range", STAMP_RANGES[st.range % STAMP_RANGES.length].label, async () => {
                    const c = await getAppCache();
                    c.stamp_range = (st.range + 1) % STAMP_RANGES.length;
                    await saveAppCache(c);
                    handle?.close();
                    await opts.reopenSelf(opts.contactId);
                }), row("\u21C5 Start from", st.oldest ? "Oldest messages" : "Newest messages", async () => {
                    const c = await getAppCache();
                    c.stamp_oldest = !st.oldest;
                    await saveAppCache(c);
                    handle?.close();
                    await opts.reopenSelf(opts.contactId);
                })] : []),
                row("\u25D1 Mood", tone, async () => {
                    const c = await getAppCache();
                    c.stamp_tone = (st.tone + 1) % EPILOGUE_TONES.length;
                    await saveAppCache(c);
                    handle?.close(); await open();
                }),
                row("\u2261 Length", len.label, async () => {
                    const c = await getAppCache();
                    c.stamp_length = (st.length + 1) % STAMP_LENGTHS.length;
                    await saveAppCache(c);
                    handle?.close(); await open();
                }),
                api.v1.ui.part.row({
                    style: { gap: "8px", width: "100%", margin: "10px 0 0" },
                    content: [
                        api.v1.ui.part.button({ text: "Cancel", style: { flex: "1", padding: "9px" }, callback: async () => { handle?.close(); } }),
                        api.v1.ui.part.button({
                            text: opts.submitLabel,
                            disabled: !scope,
                            style: { flex: "2", padding: "9px", fontWeight: "bold", ...(!scope ? { opacity: "0.45" } : {}) },
                            callback: async () => {
                                if (!scope) return;
                                handle?.close();
                                api.v1.ui.toast(opts.workingToast, { type: "info" });
                                let prose = "";
                                try { prose = await opts.generate(scope); }
                                catch (e) {
                                    api.v1.error(opts.errLogTag, e);
                                    api.v1.ui.toast(opts.errToast, { type: "error" });
                                    return;
                                }
                                if (!prose) { api.v1.ui.toast("Nothing usable came back. Try again.", { type: "error" }); return; }
                                await opts.openPreview(opts.contactId, scope, prose);
                            }
                        })
                    ]
                })
            ]
        });
    };
    await open();
}

async function generateStampProse(scope: StampScope): Promise<string> {
    const st = await stampSettings();
    const tone = EPILOGUE_TONES[st.tone % EPILOGUE_TONES.length];
    const len = STAMP_LENGTHS[st.length % STAMP_LENGTHS.length];
    return _runStoryPassageGeneration([
        "[ STAMP TO STORY ]",
        `Below is ${scope.left > 0 ? "the earlier part of an" : "a recent"} exchange of text messages between ${scope.protagName} and ${scope.otherName}.`,
        "",
        "Write a prose passage for the STORY describing what passed between them, so the narrative can carry on with this having happened.",
        "",
        "Rules:",
        "- Match the story's existing voice, tense and point of view exactly. Read the story above to find them.",
        "- NARRATE. Do not reproduce the exchange as a transcript, a script, or a list of messages, and do not use speaker labels.",
        "- Quote a line directly only where the exact wording matters; otherwise report what was said.",
        "- Cover what was decided, felt, agreed or refused \u2014 the things the rest of the story needs to know.",
        "- Invent nothing that the messages do not support.",
        tone === "as the story has been" ? "" : `- The mood is ${tone}. Commit to it.`,
        `- ${len.rule}`,
        "- No heading, no preamble, no commentary, no reasoning, no <think>. Output only the prose.",
        "",
        `Narrate ONLY the exchange below, between ${scope.protagName} and ${scope.otherName}. Ignore any other conversation that appears in the context.`,
        scope.left > 0 ? "The conversation goes on after this part. Stop where the exchange below stops, and do not narrate or hint at later messages." : "",
        "",
        "The exchange:",
        scope.transcript
    ], len.tokens);
}

async function openStampPreview(contactId: string, scope: StampScope, prose: string): Promise<void> {
    await openStoryPassagePreviewModal({
        title: "Write as prose \u2014 preview",
        contactId, scope, prose,
        permReason: "Required to write the stamp into the story.",
        sysMsg: "[ \u270e Stamped to story ]",
        doneToast: "Stamped into the story.",
        regenerate: generateStampProse
    });
}

async function stampChatToStory(contactId: string): Promise<void> {
    await openStoryPassageConfigModal({
        contactId,
        title: "Write as prose",
        subtitle: (scope) => `${scope.rangeNote}, between ${scope.protagName} and ${scope.otherName}.`,
        showRange: true,
        submitLabel: "Write it",
        workingToast: "Writing the stamp\u2026",
        errLogTag: "[Stamp] generation failed",
        errToast: "Could not write the stamp.",
        generate: generateStampProse,
        openPreview: openStampPreview,
        reopenSelf: stampChatToStory
    });
}


