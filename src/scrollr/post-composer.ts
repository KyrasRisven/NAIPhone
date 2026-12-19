// ── Scrollr: post composer ──────────────────────────────────────────────────
// Opens a lightweight post composer that mirrors the Attachment image flow.
async function openScrollrCreatePostModal(
    initialMessageText: string = "",
    initialImagePrompt: string = "",
    sharedImage: ScrollrSharedGalleryImage | null = null
): Promise<void> {
    let modalHandle: any = null;
    let messageText = initialMessageText;
    let imagePrompt = initialImagePrompt;
    const prefsSnapshot = await getPrefs();
    let selectedVisibility: 'public' | 'private' = (_scrollrComposerDraft?.visibility || prefsSnapshot.scrollrVisibilityPref || 'public') as 'public' | 'private';
    const sharedDisplayPrompt = sharedImage ? ((sharedImage.flexyPrompt || sharedImage.prompt || "").trim()) : "";
    const mismatchFields = sharedImage
        ? [
            {
                key: "quality",
                label: "Quality Prompt",
                imageValue: typeof sharedImage.flexyQuality === "string" ? sharedImage.flexyQuality : null,
                currentValue: prefsSnapshot.imageQualityTags || ""
            },
            {
                key: "style",
                label: "Style Prompt",
                imageValue: typeof sharedImage.flexyStyle === "string" ? sharedImage.flexyStyle : null,
                currentValue: prefsSnapshot.imageStyleTags || ""
            },
            {
                key: "negative",
                label: "Negative Prompt",
                imageValue: typeof sharedImage.flexyNegative === "string" ? sharedImage.flexyNegative : null,
                currentValue: prefsSnapshot.imageNegativeTags || ""
            }
        ].filter((field) => field.imageValue !== null && field.imageValue !== field.currentValue)
        : [];

    const reopenComposer = async (nextMessageText: string, nextImagePrompt: string, nextSharedImage: ScrollrSharedGalleryImage | null, nextVisibility: 'public' | 'private' = selectedVisibility) => {
        _scrollrComposerDraft = { messageText: nextMessageText, imagePrompt: nextImagePrompt, sharedImage: nextSharedImage, visibility: nextVisibility };
        if (modalHandle) await modalHandle.close();
        await openScrollrCreatePostModal(nextMessageText, nextImagePrompt, nextSharedImage);
    };

    const readonlyField = (label: string, value: string): UIPart => api.v1.ui.part.column({
        style: { gap: "2px", width: "100%" },
        content: [
            api.v1.ui.part.text({ text: label, style: { fontSize: "0.8em", opacity: 0.75, margin: "0" } }),
            api.v1.ui.part.box({
                style: { width: "100%", minHeight: "36px", padding: "6px 8px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.04)", margin: "0 0 4px 0" },
                content: [api.v1.ui.part.text({ text: value || " ", style: { margin: "0", whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "monospace", fontSize: "0.72em", opacity: "0.85" } })]
            })
        ]
    });

    const openMismatchModal = async () => {
        if (!sharedImage || mismatchFields.length === 0) return;
        let chooserHandle: any = null;
        chooserHandle = await navModalOpen({
            title: "Choose Generation Parameters",
            size: "small",
            content: [
                ...mismatchFields.map((field) => readonlyField(`Image ${field.label}`, field.imageValue || "")),
                api.v1.ui.part.text({ text: "⇓ ⇓ ⇓", style: { width: "100%", textAlign: "center", margin: "4px 0", opacity: 0.8 } }),
                ...mismatchFields.map((field) => readonlyField(`Current ${field.label}`, field.currentValue || "")),
                api.v1.ui.part.row({
                    style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px" },
                    content: [
                        api.v1.ui.part.button({
                            text: "Keep",
                            callback: async () => { if (chooserHandle) await chooserHandle.close(); }
                        }),
                        api.v1.ui.part.button({
                            text: "Change",
                            style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                            callback: async () => {
                                const nextPrefs = await getPrefs();
                                if (typeof sharedImage.flexyQuality === "string") nextPrefs.imageQualityTags = sharedImage.flexyQuality;
                                if (typeof sharedImage.flexyStyle === "string") nextPrefs.imageStyleTags = sharedImage.flexyStyle;
                                if (typeof sharedImage.flexyNegative === "string") nextPrefs.imageNegativeTags = sharedImage.flexyNegative;
                                await savePrefs(nextPrefs as any);
                                if (chooserHandle) await chooserHandle.close();
                                await reopenComposer(messageText, imagePrompt, sharedImage, selectedVisibility);
                            }
                        })
                    ]
                })
            ]
        });
    };

    const submitPost = noDoubleTap(async () => {
        const body = messageText.trim();
        const promptBody = (sharedImage ? (sharedImage.flexyPrompt || sharedImage.prompt) : imagePrompt).trim();
        if (!body && !promptBody) { api.v1.ui.toast("Post text is empty.", { type: "warning" }); return; }
        const promptBlock = !promptBody
            ? ""
            : (/[\u2997\u27ec]/.test(promptBody) ? promptBody : `\u2997${promptBody}\u2998`);
        const finalText = [body, promptBlock].filter(Boolean).join("\n");
        const sState = await getScrollrState();
        const chatState = await getChatState();
        const timeStr = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
        const newPostId = api.v1.uuid();
        const vis = selectedVisibility;
        await savePrefs({ ...(await getPrefs()), scrollrVisibilityPref: vis });
        sState.posts.push({
            id: newPostId,
            authorId: chatState.currentPersonaId,
            text: finalText,
            timestamp: Date.now(),
            displayTime: timeStr,
            comments: [],
            visibility: vis as any,
            promptHidden: !!sharedImage
        });
        await saveScrollrState(sState);
        await awardClickrPoints(10);
        if (sharedImage) {
            const reqs = await getImageRequests() as Record<string, any> || {};
            const sourceReq = reqs[sharedImage.sourceId] || {};
            const sourceDims = getImageRequestDimensions(sourceReq, sharedImage.aspect || inferAspectFromDimensions(sharedImage.width, sharedImage.height));
            const width = sourceDims.width || sharedImage.width;
            const height = sourceDims.height || sharedImage.height;
            const seed = String(sourceReq.seed || sharedImage.seed || "");
            reqs[newPostId] = {
                prompt: sourceReq.prompt || sharedImage.prompt,
                charCaptions: sourceReq.charCaptions || sharedImage.charCaptions || [],
                negative: sourceReq.negative || sharedImage.negative || "",
                flexyQuality: typeof sourceReq.flexyQuality === "string" ? sourceReq.flexyQuality : sharedImage.flexyQuality,
                flexyStyle: typeof sourceReq.flexyStyle === "string" ? sourceReq.flexyStyle : sharedImage.flexyStyle,
                flexyNegative: typeof sourceReq.flexyNegative === "string" ? sourceReq.flexyNegative : sharedImage.flexyNegative,
                flexyPrompt: typeof sourceReq.flexyPrompt === "string" ? sourceReq.flexyPrompt : (sharedImage.flexyPrompt || sharedImage.prompt),
                seed: seed || null,
                width,
                height,
                status: sourceReq.status || "idle",
                fallback: seed ? { id: sharedImage.sourceId, seed } : undefined
            };
            await saveImageRequests( reqs);
        }
        _scrollrComposerDraft = null;
        if (modalHandle) await modalHandle.close();
        await renderScrollrWindow();
    });

    const composerEmojiCallback = (token: string) => async () => {
        await reopenComposer(appendEmojiWithLeadingSpace(messageText, token), imagePrompt, sharedImage, selectedVisibility);
    };

    const promptThumbMeta = sharedImage ? JSON.stringify({
        msgId: sharedImage.sourceId,
        prompt: sharedImage.prompt,
        negative: sharedImage.negative,
        seed: sharedImage.seed,
        width: sharedImage.width,
        height: sharedImage.height
    }) : "";

    _scrollrComposerDraft = { messageText, imagePrompt, sharedImage, visibility: selectedVisibility };

    modalHandle = await navModalOpen({
        title: "Create Post",
        size: "small",
        content: [
            api.v1.ui.part.row({
                style: { alignItems: "flex-end", gap: "0", marginBottom: "4px" },
                content: [
                    api.v1.ui.part.multilineTextInput({
                        initialValue: messageText,
                        placeholder: "What's on your mind?",
                        onChange: (v) => { messageText = v; _scrollrComposerDraft = { messageText, imagePrompt, sharedImage, visibility: selectedVisibility }; },
                        style: { width: "100%", minHeight: "84px", resize: "none", paddingRight: "28px", marginRight: "-5px", marginBottom: "0" }
                    }),
                    api.v1.ui.part.button({
                        text: "☺",
                        style: { width: "24px", minWidth: "24px", height: "28px", padding: "0 0 4px 0", margin: "0", position: "relative", right: "26px", marginRight: "-20px", background: "transparent", border: "none", fontSize: "1.5em", flexShrink: "0", opacity: "0.7", zIndex: "2" },
                        callback: async () => { await openScrollrEmojiModal(composerEmojiCallback); }
                    })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", justifyContent: "space-between", gap: "8px", margin: "2px 0 4px 0" },
                content: [
                    api.v1.ui.part.text({
                        text: "Would you like to attach a photo?",
                        style: { fontSize: "0.85em", opacity: 0.8, margin: "0", flexGrow: 1 }
                    }),
                    api.v1.ui.part.row({
                        style: { gap: "4px", justifyContent: "flex-end", flexShrink: 0 },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "globe",
                                text: "Public",
                                style: { height: "24px", padding: "0 8px", fontSize: "0.78em", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center", ...(selectedVisibility === 'public' ? { backgroundColor: "var(--loader-color, #6366f1)", color: "var(--background-color, #111)", borderColor: "var(--loader-color, #6366f1)" } : {}) },
                                callback: async () => { selectedVisibility = 'public'; await reopenComposer(messageText, imagePrompt, sharedImage, selectedVisibility); }
                            }),
                            api.v1.ui.part.button({
                                iconId: "lock",
                                text: "Private",
                                style: { height: "24px", padding: "0 8px", fontSize: "0.78em", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center", ...(selectedVisibility === 'private' ? { backgroundColor: "var(--loader-color, #6366f1)", color: "var(--background-color, #111)", borderColor: "var(--loader-color, #6366f1)" } : {}) },
                                callback: async () => { selectedVisibility = 'private'; await reopenComposer(messageText, imagePrompt, sharedImage, selectedVisibility); }
                            })
                        ]
                    })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "stretch", gap: "8px", marginBottom: "0" },
                content: [
                    sharedImage
                        ? api.v1.ui.part.box({
                            style: { width: "100%", height: "90px", minHeight: "90px", maxHeight: "90px", overflowY: "auto", marginTop: "0", marginBottom: "0", padding: "8px 10px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.15)", opacity: "0.65", background: "rgba(0,0,0,0.2)" },
                            content: [api.v1.ui.part.text({ text: sharedDisplayPrompt, style: { margin: "0", whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "monospace", fontSize: "0.6em" } })]
                        })
                        : api.v1.ui.part.multilineTextInput({
                            initialValue: imagePrompt,
                            placeholder: "Describe the image, or paste a \u2997\u2998 prompt, or leave empty",
                            onChange: (v) => { imagePrompt = v; _scrollrComposerDraft = { messageText, imagePrompt, sharedImage, visibility: selectedVisibility }; },
                            style: { width: "100%", minHeight: "90px", resize: "none", marginTop: "0", marginBottom: "0", fontFamily: "monospace", fontSize: "0.75em" }
                        }),
                    sharedImage
                        ? api.v1.ui.part.column({
                            style: { width: "90px", minWidth: "90px", margin: "0", padding: "0", gap: "0", flexShrink: "0" },
                            content: [
                                api.v1.ui.part.box({
                                    id: `nai-share-thumb-${sharedImage.sourceId}`,
                                    style: { position: "relative", width: "90px", height: "90px", minWidth: "90px", borderRadius: "8px", overflow: "hidden", margin: "0", padding: "0", border: "1px solid rgba(255,255,255,0.12)", background: "radial-gradient(ellipse at 15% 15%, rgba(140,170,220,0.28) 0%, transparent 60%), radial-gradient(ellipse at 85% 85%, rgba(80,120,180,0.28) 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, rgba(24,28,40,0.88) 0%, rgba(24,28,40,0.88) 100%)" },
                                    content: [
                                        api.v1.ui.part.box({
                                            id: `nai-share-meta-${sharedImage.sourceId}`,
                                            style: { fontSize: "0", lineHeight: "0", height: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
                                            content: [api.v1.ui.part.text({ text: promptThumbMeta, style: { fontSize: "0" } })]
                                        }),
                                        api.v1.ui.part.button({
                                            text: "",
                                            style: { width: "100%", height: "100%", padding: "0", margin: "0", background: "transparent", border: "none" },
                                            callback: async () => {}
                                        })
                                    ]
                                })
                            ]
                        })
                        : ((imagePrompt || "").trim().length === 0 ? api.v1.ui.part.button({
                            iconId: "plus",
                            text: "",
                            style: { width: "90px", minWidth: "90px", height: "90px", padding: "0", margin: "0", background: "transparent", border: "1px solid rgba(255,255,255,0.2)", fontSize: "64px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: "0" },
                            callback: async () => {
                                _scrollrComposerDraft = { messageText, imagePrompt, sharedImage, visibility: selectedVisibility };
                                if (modalHandle) await modalHandle.close();
                                await renderPhoneGallery();
                            }
                        }) : api.v1.ui.part.box({ style: { display: "none" }, content: [] }))
                ]
            }),
            ...(sharedImage && mismatchFields.length > 0 ? [api.v1.ui.part.button({
                text: "⚠️ Generation parameters mismatch",
                style: { width: "100%", marginTop: "6px", marginBottom: "0", background: "rgba(120,80,0,0.35)", border: "1px solid rgba(255,200,80,0.45)", color: "#ffe29a" },
                callback: async () => { await openMismatchModal(); }
            })] : []),
            ...(!sharedImage ? [buildImagePromptToolbarRow({
                onAddBase: async () => {
                    await reopenComposer(messageText, appendImagePromptBracket(imagePrompt, "\u2997\u2998"), null, selectedVisibility);
                },
                onAddChar: async () => {
                    await reopenComposer(messageText, appendImagePromptBracket(imagePrompt, "\u27ec\u27ed"), null, selectedVisibility);
                },
                onAddName: async () => {
                    const chatState = await getChatState();
                    const personaName = (await resolveDisplayName(chatState.currentPersonaId)).trim();
                    await reopenComposer(messageText, imagePrompt + `\u27e8${personaName}\u27e9`, null, selectedVisibility);
                }
            })] : []),
            api.v1.ui.part.row({
                style: { justifyContent: "flex-end", gap: "8px", alignItems: "center", marginTop: "8px" },
                content: [
                    api.v1.ui.part.button({ text: "❌ Cancel", style: { margin: "0" }, callback: async () => { _scrollrComposerDraft = null; if (modalHandle) await modalHandle.close(); } }),
                    api.v1.ui.part.button({
                        text: "📨 Share",
                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", margin: "0" },
                        callback: submitPost
                    })
                ]
            })
        ]
    });
}

