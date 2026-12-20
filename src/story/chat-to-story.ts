// ── Story: chat to story ────────────────────────────────────────────────────
//
// One button, three ways to put a conversation into the story. They differ in
// what comes out the other side, which is what the descriptions say:
//
//   TRANSCRIPT  the messages themselves, as a context block
//   PROSE       the same exchange narrated in the story's voice
//   EPILOGUE    a jump forward, written from the far side of it
//
// Summarize Chat is deliberately NOT here. It writes back into the CHAT, not
// the story, so grouping it under a story button would put the one thing that
// does not write to the story alongside three that do.
async function openStoryHubModal(contact: ChatContact): Promise<void> {
    let handle: any = null;

    const option = (icon: string, title: string, desc: string, cb: () => Promise<void>) =>
        api.v1.ui.part.column({
            style: {
                width: "100%", padding: "10px 12px", margin: "0 0 7px",
                background: "rgba(255,255,255,0.05)", borderRadius: "12px",
                border: "1px solid rgba(255,255,255,0.08)"
            },
            content: [
                api.v1.ui.part.button({
                    text: `${icon}  ${title}`,
                    style: {
                        width: "100%", textAlign: "left", padding: "0", margin: "0 0 3px",
                        border: "none", background: "transparent", color: "white",
                        fontSize: "0.92em", fontWeight: "600"
                    },
                    callback: async () => { handle?.close(); await cb(); }
                }),
                api.v1.ui.part.text({
                    text: desc,
                    style: { fontSize: "0.74em", opacity: "0.6", lineHeight: "1.45", margin: "0" }
                })
            ]
        });

    handle = await navModalOpen({
        title: `Story \u00b7 ${contact.displayName}`,
        size: "small",
        content: [
            option("\u{1F4D1}", "Insert transcript",
                "The messages themselves, as a context block. Pick how many and whether to keep timestamps.",
                async () => { await openInsertTranscriptModal(contact); }),
            option("\u270E", "Write as prose",
                "Narrates the exchange in the story's own voice and appends it. Remembers where it last stamped, so a second run only covers what is new. A long chat can start from its oldest messages and go on part by part.",
                async () => { await stampChatToStory(contact.lorebookId); }),
            option("\u21AA", "Hand off",
                "Picks the story up at the exact moment this conversation leaves off \u2014 no summary, no jump ahead. What happens next.",
                async () => { await handoffToStory(contact.lorebookId); }),
            option("\u23ED", "Epilogue",
                "Skips forward and writes how it landed. You set how far, roughly where it ends up, and the mood. Nothing is written until you approve it.",
                async () => { await openEpilogueModal(); }),
            api.v1.ui.part.button({
                text: "Close",
                style: { width: "100%", padding: "9px", margin: "6px 0 0" },
                callback: async () => { handle?.close(); }
            })
        ]
    });
}

// The transcript option, lifted out of the contact-row button so the hub can
// open it. The body is unchanged.
async function openInsertTranscriptModal(contact: ChatContact): Promise<void> {

                        let _insertMsgCount = 24;
                        let _insertTimestamps = true;
                        let _insertModalHandle: any = null;
                        const _doInsert = noDoubleTap(async () => {
                            const _insState = await getChatState();
                            const _insProtagName = await resolveDisplayName(_insState.currentPersonaId);
                            const _isGroup = contact.isGroup;
                            const _threadId = _isGroup
                                ? contact.lorebookId
                                : getThreadId(_insState.currentPersonaId, contact.lorebookId, false);
                            const _rawMsgs = _insState.threads[_threadId] || [];
                            const _msgs = _rawMsgs.slice(-_insertMsgCount);

                            let _header = "";
                            if (_isGroup) {
                                const _memberNames = await Promise.all(
                                    (contact.memberIds || []).map(async (id: string) => {
                                        const _n = await resolveDisplayName(id);
                                        return id === _insState.currentPersonaId ? `${_n} (user)` : _n;
                                    })
                                );
                                _header = `[ Group SMS Thread: ${contact.displayName} ]\nMembers: ${_memberNames.join(", ")}`;
                            } else {
                                const _partnerName = await resolveDisplayName(contact.lorebookId);
                                _header = `[ Private SMS Thread: ${_insProtagName} & ${_partnerName} ]`;
                            }

                            const _contextLine = "(Context: The following is an objective transcript of recent text messages. Use this to inform the narrative.)";
                            let _lines = `${_header}\n${_contextLine}\n`;
                            for (const _m of _msgs) {
                                if (_m.senderId === SYSTEM_ID) {
                                    // 8.74.0: narration, time skips and summaries are kept as
                                    // what they say; scene-shot prompts are left out.
                                    const _bl = callContextLine(_m) || blurbContextLine(_m);
                                    const _st = String(getActiveMsgText(_m) || "").trim();
                                    if (_bl) _lines += `${_bl}\n`;
                                    else if (_st && !/[\u2997\u27EC\u2E28]/.test(_st) && !/^\{/.test(_st)) _lines += `${_st}\n`;
                                } else {
                                    const _sName = _m.senderNameFallback || await resolveDisplayName(_m.senderId);
                                    const _tStr = (_insertTimestamps && _insState.virtualClock.enabled && _m.displayTime) ? ` (${_m.displayTime})` : "";
                                    const _annotated = annotateImagePrompts(getActiveMsgText(_m) || "", _sName).replace(/(\S)(\uFEFF\[)/g, '$1\n$2');
                                    const _imagePrefixed = isAttachmentPrefixedLine(_annotated, _sName);
                                    _lines += _imagePrefixed
                                        ? `${_sName}${_tStr}:\n${_annotated}\n`
                                        : `${_sName}${_tStr}: ${_annotated}\n`;
                                }
                            }
                            _lines += `[ End of the thread ]`;

                            if (!(await api.v1.permissions.request("documentEdit", "Required to insert the transcript into the story."))) return;
                            await api.v1.document.append(_lines);
                            if (_insertModalHandle) _insertModalHandle.close();
                        });

                        _insertModalHandle = await navModalOpen({
                            title: "Insert To Story",
                            size: "small",
                            content: [
                                api.v1.ui.part.text({ text: "Specify a number of recent messages from this chat to insert into MAIN STORY as an individual context block.", style: { fontSize: "0.85em", marginBottom: "8px" } }),
                                api.v1.ui.part.row({
                                    style: { alignItems: "center", gap: "6px", marginBottom: "8px" },
                                    content: [
                                        api.v1.ui.part.button({
                                            iconId: "info", text: "",
                                            style: { width: "24px", minWidth: "24px", height: "24px", padding: "0", border: "none", background: "transparent", color: "#4aa3df", pointerEvents: "none" },
                                            callback: async () => {}
                                        }),
                                        api.v1.ui.part.text({ text: "If you want a brief retelling and not the thread itself - use Summarize Chat option in Context Menu.", style: { fontSize: "0.78em", color: "#4aa3df" } })
                                    ]
                                }),
                                api.v1.ui.part.sliderInput({
                                    label: "Messages to include",
                                    initialValue: _insertMsgCount,
                                    min: 4, max: 128, step: 4,
                                    onChange: (v) => { _insertMsgCount = v; }
                                }),
                                api.v1.ui.part.checkboxInput({
                                    label: "Include time stamps",
                                    initialValue: true,
                                    onChange: (v) => { _insertTimestamps = v; }
                                }),
                                api.v1.ui.part.row({
                                    style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: "❌ Cancel",
                                            callback: async () => { if (_insertModalHandle) _insertModalHandle.close(); }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "📑 Insert",
                                            callback: async () => { await _doInsert(); }
                                        })
                                    ]
                                })
                            ]
                        });
}

