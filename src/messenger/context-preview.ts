// ── Messenger: context preview ──────────────────────────────────────────────
// Uses buildChatGenerationContext and replyNotesFor, the same as generateChatReply.
async function openContextPreviewModal(contactId: string): Promise<void> {
    const ctx = await buildDebugContext(contactId);
    const estimated = estimateContextTokenCount(ctx);
    let previewHandle: any = null;

    const countPrecise = async (): Promise<number> => {
        try {
            const genParamsForTok = await api.v1.generationParameters.get();
            return await countTokens(ctx, genParamsForTok.model);
        } catch {
            return estimated;
        }
    };

    previewHandle = await navModalOpen({
        title: "Context Preview",
        size: "large",
        content: [
            api.v1.ui.part.column({
                style: {
                    flexGrow: "1",
                    flex: "1",
                    minHeight: "0",
                    height: "100%",
                    margin: "0",
                    padding: "0",
                    gap: "8px"
                },
                content: [
                    api.v1.ui.part.box({
                        style: {
                            flexGrow: "1",
                            flex: "1",
                            minHeight: "0",
                            overflowY: "auto",
                            padding: "12px",
                            margin: "0",
                            background: "var(--background)",
                            borderRadius: "8px",
                            border: "1px solid #555"
                        },
                        content: [
                            api.v1.ui.part.text({
                                text: ctx,
                                style: {
                                    fontFamily: "monospace",
                                    fontSize: "0.75em",
                                    lineHeight: "1.4",
                                    whiteSpace: "pre-wrap",
                                    wordBreak: "break-word",
                                    margin: "0"
                                }
                            })
                        ]
                    }),
                    api.v1.ui.part.row({
                        style: { marginTop: "0", marginBottom: "0", justifyContent: "flex-start", alignItems: "center", flexShrink: "0", gap: "8px", flexWrap: "wrap" },
                        content: [
                            api.v1.ui.part.text({
                                id: "context-preview-token-count",
                                text: `Tokens Used: ~${estimated}`,
                                style: { fontSize: "1.0em", opacity: 0.7, width: "180px", minWidth: "180px", margin: "0", flexShrink: "0" }
                            }),
                            api.v1.ui.part.button({
                                text: "Recalculate with high precision",
                                style: {
                                    height: "24px",
                                    margin: "0",
                                    padding: "0 8px",
                                    fontSize: "0.85em",
                                    textAlign: "center",
                                    flexShrink: "0"
                                },
                                callback: async () => {
                                    try {
                                        await api.v1.ui.updateParts([{ id: "context-preview-token-count", text: "Tokens Used: ⌛..." } as any]);
                                        const precise = await countPrecise();
                                        await api.v1.ui.updateParts([{ id: "context-preview-token-count", text: `Tokens Used: ${precise}` } as any]);
                                    } catch {
                                        await api.v1.ui.updateParts([{ id: "context-preview-token-count", text: `Tokens Used: ~${estimated}` } as any]);
                                    }
                                }
                            }),
                            api.v1.ui.part.button({
                                text: "📋 Copy to Clipboard",
                                style: { margin: "0", marginLeft: "auto", flexShrink: "0" },
                                callback: async () => { await copyToClipboard(ctx, "Copied to clipboard.", "Copy failed."); }
                            })
                        ]
                    })
                ]
            })
        ]
    });
}

async function buildDebugContext(contactId: string): Promise<string> {
    const ctx = await buildChatGenerationContext(contactId);
    if (!ctx) return "(contact not found)";
    // 9.1.12: also the notes after the reply instruction, as for a reply that you ask for now.
    // In a group, the speaker is chosen only for a real reply, so the notes are for all members.
    const _st = await getChatState();
    const _pc = _st.contacts.find(c => c.lorebookId === contactId);
    if (_pc) addReplyNotes(ctx.messages, (await replyNotesFor({
        contactId, contact: _pc, currentPersonaId: _st.currentPersonaId, ctx, replaceMsgId: "", userMessage: null,
        instruction: "", personaHint: "", answersPlayer: true, isIdle: false
    })).text);
    if (ctx.useFrozenThought && ctx.frozenThought) {
        ctx.messages.push({ role: 'assistant', content: `⟅THOUGHT: ${ctx.frozenThought}⟆\n` });
    } else if (ctx.enableCoT) {
        const cotState = await getChatState();
        const _previewThought = (cotState.threadThoughts || {})[ctx.threadId];
        const lastThought = _previewThought?.thought;
        const lastThoughtSender = _previewThought?.sender;
        const thoughtLabel = lastThoughtSender ? `${lastThoughtSender}'s recent THOUGHT` : "THOUGHT";
        const thoughtPrefill = lastThought
            ? `⟅${thoughtLabel}: ${lastThought}⟆\n`
            : `⟅${thoughtLabel}: ...⟆\n`;
        ctx.messages.push({ role: 'assistant', content: thoughtPrefill });
    }
    return ctx.messages.map((m, i) =>
        `${'═'.repeat(60)}\n[${i + 1}] role: ${m.role}\n${'─'.repeat(60)}\n${m.content}\n`
    ).join('\n') + formatLlmParamsContextSuffix(ctx.maxOutputTokens);
}

